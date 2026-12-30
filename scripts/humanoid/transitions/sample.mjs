#!/usr/bin/env node
// Generate the training and validation examples from ordinary Skeleton outputs.
// No patch requests or game generation. The validation character is separate.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [dest, first, second, test] = process.argv.slice(2);
if (!dest || !first || !second || !test)
  throw Error("Pass an output directory, two training rigs and a third rig for validation.");
const src = resolve(process.env.NANOODLE_JS || join(import.meta.dirname, "../../../../nanoodle-js"), "src");
const get = (name) => import(pathToFileURL(join(src, name + ".mjs")));
const { stageKit } = await get("stage-kit");
const { modelFile } = await get("humanoid/file");
const { readRig } = await get("humanoid/rig");
const { moveOptions } = await get("humanoid/catalog");
const { addMoves } = await get("humanoid/motions");

globalThis.Image = class {};
globalThis.window = {};
stageKit();
mkdirSync(dest, { recursive: true });
for (const [index, file] of [first, second, test].entries()) {
  const source = readFileSync(file);
  const rig = readRig(modelFile(source, true));
  if (rig.bounds.arms.some((a) => a.length !== 4)) throw Error("Use a complete standing character with both forearms.");
  for (let take = 1; take <= 8; take++) {
    const { bytes } = addMoves(modelFile(source, true), moveOptions({ take }));
    const model = window.kit3d.model(bytes);
    const moves = model.clips
      .filter((c) => c.moveset)
      .map((c) => {
        const tracks = rig.ids.map((id) => c.tracks.find((t) => t.node === id && t.path === "rotation"));
        if (!tracks.every((t) => t?.values.length === 128)) throw Error("Expected 32 poses per joint.");
        return { name: c.name, seconds: c.seconds, loop: c.loop, rotation: tracks.map((t) => Array.from(t.values)) };
      });
    if (moves.length !== 24) throw Error("Provide a fresh rig from Skeleton without added clips.");
    const example = { offsets: rig.offsets, shape: rig.bounds, moves };
    writeFileSync(join(dest, `rig-${index + 1}-${take}.json`), JSON.stringify(example));
  }
}
