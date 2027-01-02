// Meshes as plain arrays: { pos: Float32Array (x, y, z ...), tri: Uint32Array }. STL and GLB files, smooth normals, and a depth map.

import { bytesOf, concat, glbFile, utf8 } from "./bytes.mjs";

const sub = (p, a, b) => [p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Per triangle: unit normal, area, centre. */
export function faces({ pos, tri }) {
  const n = tri.length / 3, normal = new Float32Array(3 * n), area = new Float64Array(n);
  for (let t = 0; t < n; t++) {
    const a = tri[3 * t], c = cross(sub(pos, tri[3 * t + 1], a), sub(pos, tri[3 * t + 2], a)), l = Math.hypot(...c);
    area[t] = l / 2;
    if (l > 0) for (let k = 0; k < 3; k++) normal[3 * t + k] = c[k] / l;
  }
  return { n, normal, area };
}

export function bounds({ pos }) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) { const k = i % 3; if (pos[i] < min[k]) min[k] = pos[i]; if (pos[i] > max[k]) max[k] = pos[i]; }
  return { min, max, size: max.map((v, k) => v - min[k]) };
}

export function stl(mesh, title) {
  const { n, normal } = faces(mesh), out = new Uint8Array(84 + 50 * n), v = new DataView(out.buffer);
  out.set(utf8(("nanoodle case part, mm: " + title).replace(/[^ -~]/g, "?").slice(0, 79)));
  v.setUint32(80, n, true);
  for (let t = 0, o = 84; t < n; t++, o += 50) {
    for (let k = 0; k < 3; k++) v.setFloat32(o + 4 * k, normal[3 * t + k], true);
    for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) v.setFloat32(o + 12 + 12 * c + 4 * k, mesh.pos[3 * mesh.tri[3 * t + c] + k], true);
  }
  return out;
}

/** One vertex per corner; corners share a normal when their faces meet at less than `crease` degrees. */
export function shaded(mesh, crease = 32) {
  const { n, normal, area } = faces(mesh), limit = Math.cos((crease * Math.PI) / 180), around = Array.from({ length: mesh.pos.length / 3 }, () => []);
  for (let t = 0; t < n; t++) for (let c = 0; c < 3; c++) around[mesh.tri[3 * t + c]].push(t);
  const pos = [], nor = [], idx = new Uint32Array(3 * n), seen = new Map();
  for (let t = 0; t < n; t++) for (let c = 0; c < 3; c++) {
    const v = mesh.tri[3 * t + c]; let x = 0, y = 0, z = 0;
    for (const u of around[v]) {
      if (normal[3 * u] * normal[3 * t] + normal[3 * u + 1] * normal[3 * t + 1] + normal[3 * u + 2] * normal[3 * t + 2] < limit) continue;
      x += normal[3 * u] * area[u]; y += normal[3 * u + 1] * area[u]; z += normal[3 * u + 2] * area[u];
    }
    let l = Math.hypot(x, y, z); if (!(l > 1e-12)) { x = normal[3 * t]; y = normal[3 * t + 1]; z = normal[3 * t + 2]; l = Math.hypot(x, y, z); if (!l) { z = 1; l = 1; } }
    x /= l; y /= l; z /= l;
    const key = `${v}/${Math.round(x * 500)}/${Math.round(y * 500)}/${Math.round(z * 500)}`;
    let i = seen.get(key);
    if (i === undefined) { i = pos.length / 3; seen.set(key, i); pos.push(mesh.pos[3 * v], mesh.pos[3 * v + 1], mesh.pos[3 * v + 2]); nor.push(x, y, z); }
    idx[3 * t + c] = i;
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx };
}

/** parts: [{ name, color, opacity, explode, pos, tri }]. Millimetres, like the circuit's board.glb, and turned the same way:
 *  (x, y, z) of the case becomes (-x, z, y) in the file. Each part is one node under "case"; its place is in case millimetres with z up. */
export function glb(parts, { boardAt, thickness, extras = {} }) {
  const chunks = []; let at = 0;
  const json = {
    asset: { version: "2.0", generator: "nanoodle case engine" }, scene: 0, scenes: [{ name: "Scene", nodes: [0] }],
    nodes: [{ name: "case", rotation: [0, Math.SQRT1_2, Math.SQRT1_2, 0], children: [], extras: { unit: "mm", up: "z", boardAt, boardGlbTranslation: [-boardAt[0], boardAt[2] - thickness / 2, boardAt[1]], ...extras } }],
    meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }],
  };
  const put = (arr, type, target, minMax) => {
    const b = bytesOf(arr);
    json.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: b.length, target }); chunks.push(b); at += b.length;
    json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: type === "SCALAR" ? 5125 : 5126, count: type === "SCALAR" ? arr.length : arr.length / 3, type, ...minMax });
    return json.accessors.length - 1;
  };
  const linear = (hex, i) => { const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255; return +(c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).toFixed(5); };
  for (const p of parts) {
    const s = shaded(p), b = bounds({ pos: s.pos });
    const position = put(s.pos, "VEC3", 34962, { min: b.min, max: b.max }), normal = put(s.nor, "VEC3", 34962), indices = put(s.idx, "SCALAR", 34963);
    json.materials.push({ name: p.name, pbrMetallicRoughness: { baseColorFactor: [linear(p.color, 0), linear(p.color, 1), linear(p.color, 2), p.opacity], metallicFactor: 0, roughnessFactor: 0.7 }, ...(p.opacity < 1 ? { alphaMode: "BLEND", doubleSided: true } : {}) });
    json.meshes.push({ name: p.name, primitives: [{ attributes: { POSITION: position, NORMAL: normal }, indices, material: json.materials.length - 1 }] });
    json.nodes[0].children.push(json.nodes.length);
    json.nodes.push({ name: p.name, mesh: json.meshes.length - 1, extras: { explode: p.explode, printed: !p.bought } });
  }
  json.buffers[0].byteLength = at;
  return glbFile(json, concat(chunks));
}

// --- what lies in the way along a direction

export function basis(dir) {
  const l = Math.hypot(...dir), d = dir.map((v) => v / l), a = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let u = cross(a, d); const m = Math.hypot(...u); u = u.map((v) => v / m);
  return { d, u, v: cross(d, u) };
}
const dot = (a, p, i) => a[0] * p[i] + a[1] * p[i + 1] + a[2] * p[i + 2];

export function gridFor(meshes, b, px = 0.1) {
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const { pos } of meshes) for (let i = 0; i < pos.length; i += 3) { const u = dot(b.u, pos, i), v = dot(b.v, pos, i); if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
  px = Math.max(px, Math.max(u1 - u0, v1 - v0) / 1400);
  // an odd start keeps pixel centres off the round numbers on which walls stand
  return { u0: u0 - 0.53127 * px, v0: v0 - 0.47313 * px, px, nu: Math.ceil((u1 - u0) / px) + 2, nv: Math.ceil((v1 - v0) / px) + 2 };
}

/** For every pixel the first and the last place along b.d where the mesh is met. */
export function depth(mesh, b, g) {
  const { pos, tri } = mesh, near = new Float32Array(g.nu * g.nv).fill(Infinity), far = new Float32Array(g.nu * g.nv).fill(-Infinity);
  const n = pos.length / 3, U = new Float64Array(n), V = new Float64Array(n), D = new Float64Array(n);
  for (let i = 0; i < n; i++) { U[i] = (dot(b.u, pos, 3 * i) - g.u0) / g.px; V[i] = (dot(b.v, pos, 3 * i) - g.v0) / g.px; D[i] = dot(b.d, pos, 3 * i); }
  for (let t = 0; t < tri.length; t += 3) {
    const i = tri[t], j = tri[t + 1], k = tri[t + 2], det = (U[j] - U[i]) * (V[k] - V[i]) - (U[k] - U[i]) * (V[j] - V[i]);
    if (Math.abs(det) < 1e-9) continue;
    const y0 = Math.max(0, Math.ceil(Math.min(V[i], V[j], V[k]))), y1 = Math.min(g.nv - 1, Math.floor(Math.max(V[i], V[j], V[k])));
    const du = ((D[j] - D[i]) * (V[k] - V[i]) - (D[k] - D[i]) * (V[j] - V[i])) / det, dv = ((D[k] - D[i]) * (U[j] - U[i]) - (D[j] - D[i]) * (U[k] - U[i])) / det;
    for (let y = y0; y <= y1; y++) {
      let a = -Infinity, c = Infinity; // the stretch of this row inside the triangle
      for (const [p, q] of [[i, j], [j, k], [k, i]]) {
        const dy = V[q] - V[p], s = det > 0 ? 1 : -1;
        if (Math.abs(dy) < 1e-12) { if (s * ((U[q] - U[p]) * (y - V[p])) < 0) { a = Infinity; } continue; }
        const x = U[p] + ((y - V[p]) * (U[q] - U[p])) / dy;
        if (s * dy < 0) a = Math.max(a, x); else c = Math.min(c, x);
      }
      for (let x = Math.max(0, Math.ceil(a)), e = Math.min(g.nu - 1, Math.floor(c)); x <= e; x++) {
        const z = D[i] + (x - U[i]) * du + (y - V[i]) * dv, o = y * g.nu + x;
        if (z < near[o]) near[o] = z; if (z > far[o]) far[o] = z;
      }
    }
  }
  return { near, far };
}

/** Moving `a` along d without end: where does it run into `b`? → null, or { area, width, at, far } in mm. */
export function runsInto(a, b, base, g, slack = 0.03) {
  const hit = new Uint16Array(g.nu * g.nv); let count = 0, su = 0, sv = 0, first = Infinity, top = -Infinity;
  for (let o = 0; o < hit.length; o++) if (b.far[o] > a.near[o] + slack) { hit[o] = 1; count++; su += o % g.nu; sv += Math.floor(o / g.nu); if (a.near[o] < first) first = a.near[o]; if (b.far[o] > top) top = b.far[o]; }
  const area = count * g.px * g.px;
  if (area < 0.5) return null;
  // the widest spot: how many steps from the rim to the middle
  let most = 0, where = -1;
  for (let y = 1; y < g.nv - 1; y++) for (let x = 1; x < g.nu - 1; x++) { const o = y * g.nu + x; if (hit[o]) hit[o] = 1 + Math.min(hit[o - 1], hit[o - g.nu], hit[o - g.nu - 1], hit[o - g.nu + 1]); }
  for (let y = g.nv - 2; y > 0; y--) for (let x = g.nu - 2; x > 0; x--) { const o = y * g.nu + x; if (hit[o]) { hit[o] = Math.min(hit[o], 1 + Math.min(hit[o + 1], hit[o + g.nu], hit[o + g.nu + 1], hit[o + g.nu - 1])); if (hit[o] > most) { most = hit[o]; where = o; } } }
  if (where < 0) { where = Math.round(sv / count) * g.nu + Math.round(su / count); most = 1; }
  const u = g.u0 + (where % g.nu) * g.px, v = g.v0 + Math.floor(where / g.nu) * g.px, d = Number.isFinite(b.far[where]) ? b.far[where] : top;
  return { area, width: (2 * most - 1) * g.px, at: [0, 1, 2].map((k) => base.u[k] * u + base.v[k] * v + base.d[k] * d) };
}
