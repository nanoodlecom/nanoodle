// Build a complete offline game with an authored response in place of a paid
// Game call. The fitted face, Lip Sync 3D and the playtests all run for real.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const sdk = process.env.NANOODLE_JS ? pathToFileURL(resolve(process.env.NANOODLE_JS, "src")).href
  : new URL("../../../nanoodle-js/src", import.meta.url).href;
const { make } = await import(sdk + "/makers.mjs");
const { RUNNERS } = await import(sdk + "/nodes.mjs");
const { openGameHost } = await import(sdk + "/game-host.mjs");
const { unpackGame } = await import(sdk + "/game-kit.mjs");
const read = (file) => readFileSync(new URL(file, import.meta.url));
const script = read("star-catcher.html").toString();
const step = JSON.parse(read("../../examples/face/pip-dialogue.json")).nodes;
const settings = (type) => step.find(n => n.type === type).fields;
const out = resolve(process.argv[2] || "face-runs");
mkdirSync(out, { recursive: true });
const write = (file, data) => writeFileSync(resolve(out, file), data);
const bytes = url => Buffer.from(url.split(",")[1], "base64");
let mesh = "data:model/gltf-binary;base64," + read("../../examples/face/pip-rig.glb").toString("base64");
let calls = 0;
const local = {
  open: (three, size) => openGameHost({ three, size, step: "Star Catcher" }),
  progress: console.log, live() {},
  file: async key => { assert.equal(key, "mesh"); return mesh; },
  chat: async () => assert.fail("Preparing dialogue should be local"),
};
const lip = await make({ type: "lipsync3d", ...settings("lipsync3d"), ports: ["mesh"] }, local);
assert.equal(JSON.parse(lip.controls).dialogue, true);
assert.ok(lip.model && !lip.audio && !lip.cues);
mesh = lip.model;
const { network: voice } = await RUNNERS.voicenet(step.find(n => n.type === "voicenet"));
assert.equal(JSON.parse(voice).kind, "voice");
const game = await make({ type: "game", prompt: settings("game").prompt, model: "replay", rounds: 0,
  ports: ["mesh"], networks: { voice }, sees: true }, {
  ...local,
  async chat(messages) {
    assert.equal(++calls, 1);
    const prompt = JSON.stringify(messages);
    assert.match(prompt, /kitNetwork\.voice\(hero\)/);
    assert.match(prompt, /different lines that respond to gameplay/);
    assert.doesNotMatch(prompt, /data:(image|model|audio)|nanoodleFace|mouthCues|base64|\.currentTime/);
    return script;
  },
});
const full = bytes(game.game), { html, art } = unpackGame(full.toString());
assert.equal(art.model, mesh);
assert.equal(art.audio, undefined);
assert.equal(art.voice, undefined);
assert.match(full.toString(), /<script id="nanoodle-files-networks">/);
assert.doesNotMatch(html, /CMUdict|speechSynthesis/);
write("star-catcher.html", full);
write("star-catcher.txt", game.report + "\n");
for (const key of ["image", "map", "cast"]) if (game[key]) write("star-catcher-" + key + ".jpg", bytes(game[key]));
console.log(game.report);
assert.equal(calls, 1);
assert.ok(game.report.startsWith("finished"));
assert.match(game.report, /ok\s+each Game dialogue character speaks/);
assert.match(game.report, /ok\s+a playtest triggers spoken dialogue with kitNetwork\.voice/);
