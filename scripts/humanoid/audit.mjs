#!/usr/bin/env node
// Verify the arrays the browser actually decodes, then skin every vertex of
// the example character at every key in the same player used by Game.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const site = resolve(import.meta.dirname, "../..");
const src = resolve(process.env.NANOODLE_JS || join(site, "../nanoodle-js"), "src");
const get = (name) => import(pathToFileURL(join(src, name + ".mjs")));
const { stageKit } = await get("stage-kit");
const { mul } = await get("gltf-scene");
const { HUMANOID_V1 } = await get("page-assets/humanoid/net");
const { MOVE_LIST, moveOptions } = await get("humanoid/catalog");
const { FRAMES, generate } = await get("humanoid/generate");
const { modelFile } = await get("humanoid/file");
const { addMoves } = await get("humanoid/motions");
const [run, sample = join(site, "examples/humanoid/bracken-skeleton.glb")] = process.argv.slice(2);
const rig = readFileSync(sample);
// This is a geometry audit. For textured rigs the player can set src on a
// placeholder in Node without decoding images or making network requests.
globalThis.Image ??= class {
  set src(_value) {}
};
const kit = (() => {
  globalThis.window = {};
  stageKit();
  const { kit3d } = globalThis.window;
  delete globalThis.window;
  return kit3d;
})();
const metadata = JSON.parse(readFileSync(join(site, "vendor/humanoid/results.json")));
const digest = (data) => createHash("sha256").update(data).digest("hex");
const round = (n) => +n.toPrecision(6);
const network = {};
for (const { group, sha256 } of metadata) {
  const { data, labels, takes } = HUMANOID_V1[group],
    raw = Buffer.from(data, "base64");
  assert.equal(digest(raw), sha256);
  const expected = labels.length * takes * FRAMES * 54;
  const row = (network[group] = { bytes: raw.length });
  if (!run) continue;
  // numpy.save writes these C order float32 arrays in the version 1 format.
  const f = readFileSync(join(run, group + "-served.npy"));
  assert.equal(f.toString("ascii", 1, 6), "NUMPY");
  assert.equal(f.readUInt16LE(6), 1);
  const start = 10 + f.readUInt16LE(8),
    h = f.toString("ascii", 10, start);
  assert.match(h, /'descr': '<f4'/);
  assert.match(h, /'fortran_order': False/);
  assert.equal(f.length, start + 4 * expected);
  let index = 0,
    max = 0,
    sum = 0;
  for (const label of labels) {
    for (let take = 1; take <= takes; take++) {
      for (const v of generate(label, take)) {
        const distance = Math.abs(v - f.readFloatLE(start + 4 * index++));
        max = Math.max(max, distance);
        sum += distance;
      }
    }
  }
  assert.equal(index, expected);
  assert.ok(max < 1e-5, group + " JS and exported inference diverged by " + max);
  Object.assign(row, { values: index, meanDifference: round(sum / index), maxDifference: round(max) });
}

function floor(model, pose) {
  let low = Infinity;
  const bones = model.skins.map((s) => s.joints.map((i, k) => mul(pose[i], s.inverse[k])));
  for (const { node, pos, joints, weights } of model.parts) {
    const b = bones[model.nodes[node].skin];
    for (let j = 0, k = 0; j < pos.length; j += 3, k += 4) {
      let y = 0;
      for (let i = k; i < k + 4; i++)
        if (weights[i]) {
          const m = b[joints[i]];
          y += weights[i] * (m[1] * pos[j] + m[5] * pos[j + 1] + m[9] * pos[j + 2] + m[13]);
        }
      low = Math.min(low, y);
    }
  }
  return low / model.size[1];
}
const motions = new Map();
let poses = 0,
  bytes;
for (let take = 1; take <= 8; take++) {
  const file = modelFile(rig, true);
  const { bytes: buffer, names } = addMoves(file, moveOptions({ take }));
  if (take === 1) bytes = buffer.length;
  const model = kit.model(buffer);
  assert.deepEqual(names, MOVE_LIST);
  for (const c of model.clips.slice(0, MOVE_LIST.length)) {
    const { name, tracks, seconds, loop } = c;
    assert.equal(tracks.length, 20);
    const stats = motions.get(name) ?? { name, loop, minFloor: Infinity, maxFloor: -Infinity, maxAngle: 0, unique: new Set() };
    const hash = createHash("sha256");
    for (const { times, values, w, path } of tracks) {
      assert.equal(times.length, FRAMES);
      assert.ok(values.every(Number.isFinite));
      hash.update(values);
      if (loop) assert.deepEqual(values.slice(-w), values.slice(0, w));
      if (path !== "rotation") continue;
      for (let j = 4; j < values.length; j += 4) {
        let dot = 0;
        for (let k = 0; k < 4; k++) dot += values[j + k] * values[j + k - 4];
        stats.maxAngle = Math.max(stats.maxAngle, (Math.acos(Math.min(1, Math.abs(dot))) * 360) / Math.PI);
      }
    }
    stats.unique.add(hash.digest("hex"));
    for (let i = 0; i < FRAMES; i++) {
      const bottom = floor(model, kit.pose(model, { clip: name, time: (seconds * i) / (FRAMES - 1), loop: false }));
      assert.ok(Number.isFinite(bottom));
      stats.minFloor = Math.min(stats.minFloor, bottom);
      stats.maxFloor = Math.max(stats.maxFloor, bottom);
      poses++;
    }
    motions.set(name, stats);
  }
}
const clips = [...motions.values()].map(({ name, loop, minFloor, maxFloor, maxAngle, unique }) => {
  assert.equal(unique.size, 8, name);
  return { name, loop, minFloor: round(minFloor), maxFloor: round(maxFloor), maxAngle: round(maxAngle), takes: unique.size };
});
console.log(JSON.stringify({ network, rigSha256: digest(rig), firstGLBBytes: bytes, poses, clips }, null, 2));
