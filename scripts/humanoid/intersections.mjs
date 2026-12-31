// Offline measurements in the Game player, in units of standing height.
// Include a face when all three vertices have at least half their skin
// weight on the same group. A shared boundary stays outside the test.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const src = resolve(process.env.NANOODLE_JS || join(import.meta.dirname, "../../../nanoodle-js"), "src");
const { stageKit } = await import(pathToFileURL(join(src, "stage-kit.mjs")));
const { mul } = await import(pathToFileURL(join(src, "gltf-scene.mjs")));
globalThis.Image ??= class {
  set src(_s) {}
};
globalThis.window = {};
stageKit();
const kit = window.kit3d;
delete globalThis.window;

export function intersections(file, groups, pairs, substeps = "2", name) {
  const divisions = Number(substeps);
  if (!Number.isInteger(divisions) || divisions < 1 || divisions > 64) throw Error("Choose 1 to 64 samples per key interval.");
  const intervals = 31 * divisions;
  if (!file) throw Error("Pass a Moveset GLB.");
  const actor = kit.model(readFileSync(file));
  const height = actor.size[1];
  assert.ok(actor.json.skins?.[0]?.extras?.nanoodleHumanoid === 1 && height > 0, "Expected a fitted humanoid.");
  assert.ok(actor.clips.length, "Expected animation clips.");
  const clips = name ? actor.clips.filter((c) => c.name === name) : actor.clips;
  if (!clips.length) throw Error("No clip called " + name + ".");
  const groupIds = new Map(groups.flatMap((names, i) => names.map((name) => [name, i])));
  const vertices = groups.map(() => []),
    faces = groups.map(() => []);
  for (const { node, pos, weights, joints, idx } of actor.parts) {
    const skin = actor.nodes[node].skin;
    const roles = actor.skins[skin].joints.map((id) => groupIds.get(actor.nodes[id].name));
    const owners = new Int32Array(pos.length / 3).fill(-1),
      ids = new Int32Array(owners.length);
    const sums = new Float64Array(groups.length);
    for (let v = 0; v < owners.length; v++) {
      sums.fill(0);
      for (let k = 4 * v; k < 4 * v + 4; k++) {
        const role = roles[joints[k]];
        if (role !== undefined) sums[role] += weights[k];
      }
      const group = sums.findIndex((w) => w >= 0.5);
      if (group < 0) continue;
      owners[v] = group;
      ids[v] = 3 * vertices[group].length;
      const bind = [];
      for (let k = 4 * v; k < 4 * v + 4; k++) if (weights[k]) bind.push({ j: joints[k], w: weights[k] });
      vertices[group].push({ skin, x: pos[3 * v], y: pos[3 * v + 1], z: pos[3 * v + 2], bind });
    }
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i],
        b = idx[i + 1],
        c = idx[i + 2],
        owner = owners[a];
      if (owner >= 0 && owner === owners[b] && owner === owners[c]) faces[owner].push([ids[a], ids[b], ids[c]]);
    }
  }
  for (const [i, group] of faces.entries()) assert.ok(group.length, "No faces for " + groups[i].join(", "));
  const points = vertices.map((v) => new Float64Array(v.length * 3));
  function skinAt(pose) {
    const matrices = actor.skins.map((s) => s.joints.map((id, k) => mul(pose[id], s.inverse[k])));
    for (let g = 0; g < vertices.length; g++) {
      const out = points[g];
      let i = 0;
      for (const { skin, x, y, z, bind } of vertices[g]) {
        const bones = matrices[skin];
        let X = 0,
          Y = 0,
          Z = 0;
        for (const { j, w } of bind) {
          const a = bones[j];
          X += w * (a[0] * x + a[4] * y + a[8] * z + a[12]);
          Y += w * (a[1] * x + a[5] * y + a[9] * z + a[13]);
          Z += w * (a[2] * x + a[6] * y + a[10] * z + a[14]);
        }
        out[i++] = X / height;
        out[i++] = Y / height;
        out[i++] = Z / height;
      }
    }
  }
  skinAt(kit.pose(actor, {}));
  const trees = faces.map((f, i) => tree(f, points[i]));
  const rows = [];
  let frames = 0;
  for (const clip of clips) {
    const records = pairs.map(([a, b]) => ({
      name: clip.name,
      ...(pairs.length > 1 ? { pair: [a, b] } : {}),
      frames: 0,
      maxPairs: 0,
      sample: 0,
    }));
    for (let i = 0; i <= intervals; i++) {
      skinAt(kit.pose(actor, { clip: clip.name, time: (clip.seconds * i) / intervals, loop: false }));
      frames++;
      for (let j = 0; j < trees.length; j++) refit(trees[j], points[j]);
      for (const [id, [a, b]] of pairs.entries()) {
        const count = hits(trees[a], trees[b], points[a], points[b]);
        if (!count) continue;
        const row = records[id];
        row.frames++;
        if (count > row.maxPairs) {
          row.maxPairs = count;
          row.sample = i;
        }
      }
    }
    rows.push(...records.filter((r) => r.frames));
  }
  return {
    frames,
    ...(divisions !== 2 || name ? { divisions, clip: name } : {}),
    ...(pairs.length > 1 ? { groups, pairs } : {}),
    vertices: vertices.map((v) => v.length),
    triangles: faces.map((f) => f.length),
    crossingClips: new Set(rows.map((r) => r.name)).size,
    rows,
  };
}
// Split the faces around the widest axis once in the rest pose. Refit the
// bounding boxes to the actual deformed vertices at each sampled time.
function tree(faces, bind) {
  if (faces.length <= 6) return { faces };
  const means = faces.map((f) => [0, 1, 2].map((j) => f.reduce((s, v) => s + bind[v + j], 0) / 3));
  const spread = [0, 1, 2].map(
    (j) => means.reduce((a, v) => Math.max(a, v[j]), -Infinity) - means.reduce((a, v) => Math.min(a, v[j]), Infinity),
  );
  const axis = spread.indexOf(Math.max(...spread));
  const sorted = Array.from(faces.keys())
    .sort((a, b) => means[a][axis] - means[b][axis])
    .map((i) => faces[i]);
  const k = sorted.length >> 1;
  return { children: [tree(sorted.slice(0, k), bind), tree(sorted.slice(k), bind)] };
}
function refit(b, x) {
  let X = Infinity,
    Y = X,
    Z = X,
    A = -X,
    B = -X,
    C = -X;
  if (b.faces) {
    for (const tri of b.faces)
      for (const k of tri) {
        X = Math.min(X, x[k]);
        Y = Math.min(Y, x[k + 1]);
        Z = Math.min(Z, x[k + 2]);
        A = Math.max(A, x[k]);
        B = Math.max(B, x[k + 1]);
        C = Math.max(C, x[k + 2]);
      }
  } else
    for (const child of b.children) {
      refit(child, x);
      X = Math.min(X, child.x);
      Y = Math.min(Y, child.y);
      Z = Math.min(Z, child.z);
      A = Math.max(A, child.a);
      B = Math.max(B, child.b);
      C = Math.max(C, child.c);
    }
  b.x = X;
  b.y = Y;
  b.z = Z;
  b.a = A;
  b.b = B;
  b.c = C;
}

// Möller–Trumbore segment against a triangle. Exclude coplanar points,
// edge contacts and endpoints. Use offsets to avoid allocating vectors
// for every candidate face pair on a dense reconstruction.
function hits(a, b, u, v) {
  if (a.x > b.a || a.a < b.x || a.y > b.b || a.b < b.y || a.z > b.c || a.c < b.z) return 0;
  if (a.children) return hits(a.children[0], b, u, v) + hits(a.children[1], b, u, v);
  if (b.children) return hits(a, b.children[0], u, v) + hits(a, b.children[1], u, v);
  let n = 0;
  for (const f of a.faces) for (const g of b.faces) if (crosses(f, u, g, v) || crosses(g, v, f, u)) n++;
  return n;
}
function crosses(edge, points, face, triangle) {
  const a = face[0],
    b = face[1],
    c = face[2];
  const x = triangle[a],
    y = triangle[a + 1],
    z = triangle[a + 2];
  const ux = triangle[b] - x,
    uy = triangle[b + 1] - y,
    uz = triangle[b + 2] - z;
  const vx = triangle[c] - x,
    vy = triangle[c + 1] - y,
    vz = triangle[c + 2] - z;
  for (let i = 0; i < 3; i++) {
    const j = edge[i],
      k = edge[(i + 1) % 3];
    const dx = points[k] - points[j],
      dy = points[k + 1] - points[j + 1],
      dz = points[k + 2] - points[j + 2];
    const hx = dy * vz - dz * vy,
      hy = dz * vx - dx * vz,
      hz = dx * vy - dy * vx;
    const det = ux * hx + uy * hy + uz * hz;
    if (Math.abs(det) < 1e-16) continue;
    const tx = points[j] - x,
      ty = points[j + 1] - y,
      tz = points[j + 2] - z;
    const beta = (tx * hx + ty * hy + tz * hz) / det;
    if (beta <= 0 || beta >= 1) continue;
    const qx = ty * uz - tz * uy,
      qy = tz * ux - tx * uz,
      qz = tx * uy - ty * ux;
    const gamma = (dx * qx + dy * qy + dz * qz) / det;
    if (gamma <= 0 || beta + gamma >= 1) continue;
    const at = (vx * qx + vy * qy + vz * qz) / det;
    if (at > 1e-7 && at < 1 - 1e-7) return true;
  }
  return false;
}
