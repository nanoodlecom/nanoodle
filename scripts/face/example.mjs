// Reproduce Pip and Moon Scout offline. The build is a supplied sculpture,
// the face placement is a recorded model edit and the game has authored code.
// All three run through the SDK's real execution and preview paths.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const sdk = resolve(process.env.NANOODLE_JS || resolve(here, "../../../nanoodle-js"));
const src = pathToFileURL(resolve(sdk, "src")).href;
const { make } = await import(src + "/makers.mjs");
const { openGameHost } = await import(src + "/game-host.mjs");
const { unpackGame } = await import(src + "/game-kit.mjs");
const patchling = await import(src + "/patchling/index.js");
const out = resolve(process.argv[2] || "face-runs");
mkdirSync(out, { recursive: true });
const path = (file) => resolve(out, file);
const source = (file) => readFileSync(resolve(here, file), "utf8");
const url = (file, mime) => "data:" + mime + ";base64," + readFileSync(path(file)).toString("base64");
const decoded = (value) => Buffer.from(value.split(",")[1], "base64");
const write = (file, data) => writeFileSync(path(file), data);
const line = "Hey, pilot! I'm Pip. My map blew away! Can you find the blue moon before we run out of fuel?";
const game = source("moon-scout.html");
const print = console.log;
if (!process.argv.includes("--skip-build")) {
  execFileSync(process.execPath, [resolve(here, "build.mjs"), out], {
    env: { ...process.env, NANOODLE_JS: sdk },
    stdio: "inherit",
  });
}
const inputs = { mesh: url("pip.glb", "model/gltf-binary") };
const counts = { placement: 0, game: 0 };
const host = {
  file: async (key) => inputs[key],
  open: (three, size) => openGameHost({ three, size, step: "Pip" }),
  progress: print,
  live: () => {},
  patchling: async () => patchling,
  chat: async (messages) => {
    assert.equal(++counts.placement, 1);
    const text = JSON.stringify(messages);
    assert.ok(text.includes("Mouth") && text.includes("data:image/"));
    assert.doesNotMatch(text, /data:model|window\.sculpture|bufferViews/);
    return source("pip-fit.diff");
  },
};
function save(name, result) {
  print(result.report);
  for (const [key, ext] of Object.entries({
    model: ".glb",
    sheet: ".jpg",
    image: ".png",
    controls: ".controls.json",
    cues: ".cues.json",
    report: ".txt",
  })) {
    const value = result[key];
    if (value) write(name + ext, value.startsWith("data:") ? decoded(value) : value + "\n");
  }
}
const rig = await make(
  {
    type: "facerig",
    sees: true,
    model: "replay",
    ports: ["mesh"],
    prompt:
      "Fit Pip, an alien pilot with a teal face. Keep every separate part including the eye groups. Preserve the idle animation.",
  },
  host,
);
save("pip-rig", rig);
assert.equal(JSON.parse(rig.controls).controls.length, 13);
assert.equal(JSON.parse(rig.controls).gestures.length, 18);
assert.equal(counts.placement, 1);
if (!process.argv.includes("--rig-only")) {
  inputs.mesh = rig.model;
  inputs.audio = url("pip.wav", "audio/wav");
  const edits = source("../../examples/face/pip-cues.json");
  const options = [
    ["pip-auto", {}],
    ["pip-guided", { dialogue: line }],
    ["pip-speech", { cues: edits }],
  ];
  for (const [name, settings] of options) {
    const result = await make({ type: "lipsync3d", ports: ["mesh", "audio"], ...settings }, host);
    assert.equal(result.audio, inputs.audio);
    assert.equal(JSON.parse(result.controls).clip, "Speech");
    assert.equal(JSON.parse(result.controls).seconds, 7.95);
    save(name, result);
    if (name === "pip-speech") inputs.mesh = result.model;
  }
  assert.equal(counts.placement, 1);
  const result = await make(
    {
      type: "game",
      ports: ["mesh", "audio"],
      model: "replay",
      prompt: "Play the Moon Scout radio mission.",
      sees: true,
      rounds: 0,
    },
    {
      ...host,
      chat: async (messages) => {
        assert.equal(++counts.game, 1);
        const request = JSON.stringify(messages);
        assert.ok(
          request.includes("jawOpen") && request.includes("wink") && request.includes("speech: voice.currentTime"),
        );
        assert.doesNotMatch(
          request,
          /data:(image|model|audio)|base64|Antenna|Eye\.L|mouthCues|nanoodleFace|window\.sculpture|rightBrow|GENERATORS/,
        );
        assert.ok(!request.includes(line));
        return game;
      },
    },
  );
  const html = decoded(result.game);
  const { art } = unpackGame(html.toString("utf8"));
  assert.ok(art.audio === inputs.audio && art.model === inputs.mesh);
  write("moon-scout.html", html);
  write("game.txt", result.report + "\n");
  for (const key of ["image", "map", "cast"]) if (result[key]) write("game-" + key + ".jpg", decoded(result[key]));
  print(result.report);
  assert.equal(counts.game, 1);
  assert.ok(result.report.startsWith("finished"));
}
