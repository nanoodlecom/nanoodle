#!/usr/bin/env node
// Offline take selection in export.py. Raw little-endian float32
// windows arrive on stdin. Nothing from this search ships in the player.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const site = resolve(import.meta.dirname, "../..");
const src = resolve(process.env.NANOODLE_JS || join(site, "../nanoodle-js"), "src");
const get = (name) => import(pathToFileURL(join(src, name + ".mjs")));
const { modelFile } = await get("humanoid/file");
const { readRig } = await get("humanoid/rig");
const { retarget } = await get("humanoid/retarget");
const { clipSpec, MOVE_LIST } = await get("humanoid/catalog");
const { stageKit } = await get("stage-kit");
const { FRAMES } = await get("humanoid/generate");
const { NAMES } = await get("humanoid/fit");

const name = process.argv[2];
if (!MOVE_LIST.includes(name)) throw Error("Expected one catalog label.");
globalThis.Image ??= class {
  set src(_s) {}
};
globalThis.window = {};
stageKit();
const kit = window.kit3d;
function load(file) {
  const bytes = readFileSync(file);
  return { rig: readRig(modelFile(bytes, true)), model: kit.model(bytes) };
}
// Game poses the actual retargeted tracks. Check the ankle and toe
// separation on X, attack reach on Z and lift on Y relative to the height of each character.
const bone = (name) => {
  const i = NAMES.indexOf(name);
  if (i < 0) throw Error("Missing " + name);
  return i;
};
const leftFoot = bone("LeftFoot");
const leftToes = bone("LeftToes");
const rightHand = bone("RightHand");
const rightFoot = bone("RightFoot");
const rightToes = bone("RightToes");
const hips = bone("Hips");
const times = Float32Array.from({ length: FRAMES }, (_, i) => i);
const { loop } = clipSpec(name);
const dot = (a, b) => a.reduce((d, v, i) => d + v * b[i], 0);
const delta = (a, b) => [a[12] - b[12], a[13] - b[13], a[14] - b[14]];

function check(vectors, { rig, model }) {
  const { height, ids } = rig;
  if (!vectors.every(Number.isFinite)) return false;
  const { positions, rotations, stride } = retarget(vectors, rig, name, loop);
  if (stride) {
    const length = name === "Sidestep" ? stride[0] : name === "Backpedal" ? -stride[2] : stride[2];
    if (length / height < 0.09) return false;
  }
  const tracks = [{ node: ids[0], path: "translation", times, w: 3, values: positions }];
  for (const [i, values] of rotations.entries()) {
    for (let j = 4; j < values.length; j += 4) {
      const cosine = dot(values.subarray(j - 4, j), values.subarray(j, j + 4));
      if (!(Math.abs(cosine) >= Math.cos((36 * Math.PI) / 360))) return false;
    }
    tracks.push({ node: ids[i], path: "rotation", times, w: 4, values });
  }
  model.clips = [{ name, seconds: FRAMES - 1, tracks }];
  let previous,
    velocity,
    low = Infinity,
    high = -Infinity,
    foot = -Infinity,
    hand = -Infinity;
  for (let i = 0; i < FRAMES; i++) {
    const world = kit.pose(model, { clip: name, time: i, loop: false });
    const joint = (i) => world[ids[i]];
    if (
      !(
        joint(leftFoot)[12] - joint(rightFoot)[12] >= height * 0.05 && joint(leftToes)[12] - joint(rightToes)[12] >= height * 0.04
      )
    )
      return false;
    low = Math.min(low, joint(hips)[13]);
    high = Math.max(high, joint(hips)[13]);
    hand = Math.max(hand, joint(rightHand)[14]);
    foot = Math.max(foot, joint(leftFoot)[13], joint(rightFoot)[13]);
    if (previous) {
      const change = ids.map((id) => delta(world[id], previous[id]));
      if (
        velocity &&
        change.some(([x, y, z], j) => Math.hypot(x - velocity[j][0], y - velocity[j][1], z - velocity[j][2]) > height * 0.06)
      )
        return false;
      velocity = change;
    }
    previous = world;
  }
  if (name === "Jump") return high - low >= height * 0.1;
  if (name === "Kick") return foot >= height * 0.3;
  if (name === "Punch" || name === "Jab") return hand >= height * 0.24;
  return true;
}
const data = readFileSync(0),
  width = FRAMES * 54;
if (data.length % (4 * width)) throw Error("Expected whole candidate sequences.");
const values = new Float32Array(Uint8Array.from(data).buffer);
const ok = new Array(values.length / width).fill(true);
for (const file of [join(site, "examples/humanoid/bracken-skeleton.glb"), ...process.argv.slice(3)]) {
  if (!ok.some(Boolean)) break;
  const current = load(file);
  for (let i = 0; i < ok.length; i++) if (ok[i]) ok[i] = check(values.subarray(i * width, (i + 1) * width), current);
}
process.stdout.write(JSON.stringify(ok));
