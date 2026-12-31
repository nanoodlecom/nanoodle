// Exercise the actual inline player with the published Bracken skeleton.
// A pose transition should move the skinned body and carry the speaking
// mouth along with the head. Speech alone must never move any bones.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createContext, runInContext } from "node:vm";

const sdk = process.env.NANOODLE_JS ? pathToFileURL(resolve(process.env.NANOODLE_JS, "src")).href
  : new URL("../../../nanoodle-js/src", import.meta.url).href;
const { modelFile } = await import(sdk + "/humanoid/file.mjs");
const { addMoves } = await import(sdk + "/humanoid/motions.mjs");
const { moveOptions } = await import(sdk + "/humanoid/catalog.mjs");
const { faceFile } = await import(sdk + "/face/file.mjs");
const { checkedPlan, proposal } = await import(sdk + "/face/fit.mjs");
const { rigFace } = await import(sdk + "/face/rig.mjs");
const { gamePage } = await import(sdk + "/game-kit.mjs");
const { voiceSettings } = await import(sdk + "/voice/settings.mjs");

const mesh = readFileSync(new URL("../../examples/humanoid/bracken-skeleton.glb", import.meta.url));
const moves = addMoves(modelFile(mesh, true), moveOptions({ moves: "Walk, Run", take: 1 }));
const file = faceFile(moves.bytes);
const { bytes } = rigFace(file, checkedPlan(JSON.stringify({ fit: proposal(file) }), file));
const art = { model: "data:model/gltf-binary;base64," + Buffer.from(bytes).toString("base64") };
const html = gamePage("<canvas></canvas>", { art, networks: { voice: JSON.stringify(voiceSettings()) } });
let now = 0;
const window = { performance: { now: () => now } };
const context = createContext({ window, atob, TextDecoder });
for (const [, script] of html.matchAll(/<script id="nanoodle-(?:files|3d|files-networks)">([\s\S]*?)<\/script>/g))
  runInContext(script, context);

const k = window.kit3d, hero = k.model(window.art.model);
assert.ok(hero.clips.some(c => c.moveset && c.name === "Run"));
const head = hero.json.nodes.findIndex(n => n.name === "Head");
const mouth = hero.json.asset.extras.nanoodleFace.bindings.find(([, keys]) => keys.includes("jawOpen"));
assert.ok(hero.json.nodes[head].children.includes(mouth[0]));
const jaw = mouth[1].indexOf("jawOpen");
const speech = window.kitNetwork.voice(hero);
speech.say("Ready, go!");
let changed = false;
const start = k.pose(hero, { clip: "Walk" });
for (now = 0; now <= 1000; now += 25) {
  const options = { clip: "Run", time: now / 1000, from: { clip: "Walk", time: 0.4 }, blend: Math.min(1, now / 400) };
  const quiet = k.pose(hero, options), speaking = k.pose(hero, { ...options, speech });
  for (const id of hero.skins[0].joints) assert.deepEqual(speaking[id], quiet[id]);
  const id = mouth[0];
  if (now === 150) assert.notDeepEqual(speaking[id], start[id]);
  for (const weights of speaking.morph.values()) assert.ok(weights.every(Number.isFinite));
  if (now < 400 && speaking.morph.get(id)[jaw] > quiet.morph.get(id)[jaw] + 0.05) changed = true;
}
assert.ok(changed, "the mouth should move during the Walk → Run transition");
speech.stop();
assert.equal(speech.active, false);
assert.deepEqual(k.pose(hero, { speech }), k.pose(hero, {}));
