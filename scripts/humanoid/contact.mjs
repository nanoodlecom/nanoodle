#!/usr/bin/env node
// Measure horizontal shoe drift during contact in the Game player. With
// one GLB, compare a stationary actor with one following extras.travel.
// With two, compare two retargeters using each export's own travel.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";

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
const [file, comparison] = process.argv.slice(2);
if (!file) throw Error("Pass a Moveset GLB and optionally a second export for the same rig and clips.");
const actor = kit.model(readFileSync(file));
const H = actor.size[1];
assert.ok(actor.json.skins?.[0]?.extras?.nanoodleHumanoid === 1 && H > 0, "Expected a fitted humanoid.");
// A point belongs to a foot if at least half the skin weight is on that foot or its toe.
const soles = [[], []];
for (const { node, pos, weights, joints } of actor.parts) {
  const skin = actor.nodes[node].skin;
  for (let v = 0; v < pos.length / 3; v++) {
    const sum = [0, 0],
      bind = [];
    for (let k = v * 4; k < v * 4 + 4; k++) {
      if (!weights[k]) continue;
      const name = actor.nodes[actor.skins[skin].joints[joints[k]]].name;
      if (name === "LeftFoot" || name === "LeftToes") sum[0] += weights[k];
      if (name === "RightFoot" || name === "RightToes") sum[1] += weights[k];
      bind.push([joints[k], weights[k]]);
    }
    if (Math.max(...sum) < 0.5) continue;
    soles[sum[0] > sum[1] ? 0 : 1].push({ skin, x: pos[3 * v], y: pos[3 * v + 1], z: pos[3 * v + 2], bind });
  }
}
assert.ok(soles.every((s) => s.length));
function points(pose) {
  const b = actor.skins.map((s) => s.joints.map((i, k) => mul(pose[i], s.inverse[k])));
  return soles.map((vertices) => {
    const xyz = new Float64Array(vertices.length * 3);
    let k = 0;
    for (const { skin, x, y, z, bind } of vertices) {
      for (const [j, w] of bind) {
        const a = b[skin][j];
        for (let q = 0; q < 3; q++) xyz[k + q] += (w * (a[q] * x + a[q + 4] * y + a[q + 8] * z + a[q + 12])) / H;
      }
      k += 3;
    }
    return xyz;
  });
}
const other = comparison ? kit.model(readFileSync(comparison)) : actor;
assert.equal(actor.clips.length, other.clips.length);
assert.equal(actor.parts.length, other.parts.length);
assert.ok(isDeepStrictEqual(actor.json.nodes, other.json.nodes), "Node lists differ.");
assert.ok(isDeepStrictEqual(actor.json.skins, other.json.skins), "Skeletons differ.");
assert.equal(actor.size[1], other.size[1]);
for (const [i, p] of actor.parts.entries())
  for (const field of ["pos", "joints", "weights"])
    assert.ok(isDeepStrictEqual(p[field], other.parts[i][field]), "Expected the same geometry and weights.");
// Check the keys and the midpoint of every interval between keys.
const N = 62;
const rows = [];
const actors = [actor, other];
const mean = (v) => v.reduce((sum, n) => sum + n, 0) / v.length;
for (const [index, clip] of actor.clips.entries()) {
  const cc = [clip, other.clips[index]];
  assert.deepEqual(
    cc.map((c) => c.name),
    [clip.name, clip.name],
  );
  assert.equal(cc[1].seconds, clip.seconds);
  assert.equal(!!clip.travel, !!cc[1].travel, "Travel flags changed for " + clip.name);
  if (!clip.travel) continue;
  const stride = cc.map((c, t) => (!t && !comparison ? [0, 0, 0] : c.travel.map((x) => x / H)));
  const skinned = (f) => {
    const how = { clip: clip.name, time: (f * clip.seconds) / N, loop: false };
    if (comparison) return actors.map((m) => points(kit.pose(m, how)));
    const sample = points(kit.pose(actor, how));
    return [sample, sample];
  };
  const detected = [[], []],
    common = [[], []],
    close = [[], []],
    peaks = [[], []];
  let last = skinned(0);
  for (let i = 1; i <= N; i++) {
    const now = skinned(i);
    for (let j = 0; j < 2; j++) {
      const gap = (t, k) => Math.max(Math.abs(last[t][j][k + 1]), Math.abs(now[t][j][k + 1]));
      const speed = (t, k) =>
        Math.hypot(...[0, 2].map((d) => (now[t][j][k + d] - last[t][j][k + d]) * N + stride[t][d])) / clip.seconds;
      const best = [Infinity, Infinity, Infinity],
        indexes = [null, null, null];
      for (let k = 0; k < last[0][j].length; k += 3) {
        const a = gap(0, k),
          b = gap(1, k);
        for (let t = 0; t < 3; t++) {
          const g = t === 0 ? a : t === 1 ? b : Math.max(a, b);
          if (g < best[t]) {
            best[t] = g;
            indexes[t] = k;
          }
        }
      }
      for (let t = 0; t < 2; t++) {
        peaks[t].push(best[t]);
        if (best[t] <= 0.01) detected[t].push(speed(t, indexes[t]));
        // Same side, vertex, time interval and contact tolerance on BOTH exports.
        if (best[2] <= 0.005) common[t].push(speed(t, indexes[2]));
        if (best[2] <= 0.0025) close[t].push(speed(t, indexes[2]));
      }
    }
    last = now;
  }
  assert.ok(close[0].length > 0 && common[0].length > 0, "No matching shoe contact for " + clip.name);
  rows.push({
    name: clip.name,
    near: detected.map((a) => a.length),
    speed: detected.map(mean),
    shared: common[0].length,
    sharedSpeed: common.map(mean),
    tight: close[0].length,
    tightSpeed: close.map(mean),
    peak: peaks.map((a) => Math.max(...a)),
  });
}
assert.ok(rows.length, "Choose at least one clip with travel, such as Walk.");
const summary = {};
for (const [key, counts, measure] of [
  ["near", "near", "speed"],
  ["same", "shared", "sharedSpeed"],
  ["tight", "tight", "tightSpeed"],
]) {
  const stats = [0, 1].map((t) => {
    let n = 0,
      v = 0;
    for (const r of rows) {
      const w = Array.isArray(r[counts]) ? r[counts][t] : r[counts];
      v += r[measure][t] * w;
      n += w;
    }
    return { contacts: n, mean: v / n };
  });
  summary[key] = {
    before: stats[0],
    after: stats[1],
    reduction: stats[0].mean ? 1 - stats[1].mean / stats[0].mean : null,
    improved: rows.filter((r) => r[measure][1] < r[measure][0]).length,
    total: rows.length,
  };
}
console.log(
  JSON.stringify(
    {
      mode: comparison ? "two exports" : "stationary vs stride",
      units: "body heights per second",
      height: H,
      points: soles.map((s) => s.length),
      intervals: N,
      summary,
      rows,
    },
    (_, v) => (typeof v === "number" ? +v.toFixed(7) : v),
    2,
  ),
);
