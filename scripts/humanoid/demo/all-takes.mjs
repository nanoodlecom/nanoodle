#!/usr/bin/env node
// Export the full game catalog for a fresh Skeleton rig. This uses only
// the same network and retargeter as the editor. Check that every track in
// the combined GLB plays exactly as it does in the separate takes.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const [input, dest] = process.argv.slice(2);
if (!input || !dest) throw Error("Pass the Skeleton GLB and an output folder.");
const src = resolve(process.env.NANOODLE_JS || join(import.meta.dirname, "../../../../nanoodle-js"), "src");
const get = (name) => import(pathToFileURL(join(src, name + ".mjs")));
const { stageKit } = await get("stage-kit");
const { MOVE_LIST, moveOptions } = await get("humanoid/catalog");
const { modelFile } = await get("humanoid/file");
const { addMoves } = await get("humanoid/motions");
const source = readFileSync(input);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
globalThis.Image ??= class {
  set src(_value) {}
};
globalThis.window = {};
stageKit();
const { kit3d: player } = globalThis.window;
delete globalThis.window;
const file = modelFile(source, true);
if (file.g.animations?.length) throw Error("Start with a fresh Skeleton output without clips.");
const all = "All-Takes.glb",
  clips = [],
  takes = [],
  expected = [];
const { bytes: combined } = addMoves(file, moveOptions({ take: 0 }));
mkdirSync(dest, { recursive: true });
for (let take = 1; take <= 8; take++) {
  const settings = moveOptions({ take });
  const { bytes, names } = addMoves(modelFile(source, true), settings);
  assert.deepEqual(names, MOVE_LIST);
  const one = player.model(bytes),
    name = `Take-${take}.glb`;
  const group = file.g.animations.slice((take - 1) * MOVE_LIST.length, take * MOVE_LIST.length);
  for (const [i, clip] of one.clips.entries()) {
    const { name: combinedName, extras } = group[i];
    assert.equal(combinedName, take === 1 ? clip.name : `${clip.name} ${take}`);
    const stride = extras.travel || [0, 0, 0],
      seconds = +clip.seconds.toFixed(4);
    const velocity = stride.map((x) => +(x / seconds).toFixed(6));
    clips.push({
      take,
      name: clip.name,
      combinedName,
      seconds,
      loop: clip.loop,
      stride: stride.map((x) => +x.toFixed(6)),
      velocity,
    });
    expected.push({ ...clip, name: combinedName });
  }
  takes.push({ take, file: name, sha256: digest(bytes) });
  writeFileSync(join(dest, name), bytes);
}
const model = player.model(combined);
assert.equal(new Set(model.clips.map((c) => c.name)).size, 192);
assert.deepEqual(model.clips, expected);
for (const c of model.clips) {
  const matrices = player.pose(model, { clip: c.name, time: c.seconds * 0.53 });
  assert.ok(matrices.every((m) => m.every(Number.isFinite)));
}
writeFileSync(join(dest, all), combined);
const catalog = {
  rigSha256: digest(source),
  height: file.g.skins[0].extras.height,
  combined: { file: all, sha256: digest(combined) },
  takes,
  clips,
};
writeFileSync(join(dest, "catalog.json"), JSON.stringify(catalog, null, 2) + "\n");
console.log(model.clips.length, "verified clips in", all, combined.length, "bytes");
