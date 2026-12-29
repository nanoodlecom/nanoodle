// Fit an existing, animated Build 3D model. Keep its authored clip intact.
// Run with --local for a fresh Patchling edit from a local vision model,
// or replay the checked-in diff offline.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const here = dirname(fileURLToPath(import.meta.url));
const sdk = resolve(process.env.NANOODLE_JS || resolve(here, "../../../nanoodle-js"));
const src = pathToFileURL(resolve(sdk, "src")).href;
const { make } = await import(src + "/makers.mjs");
const { faceFile } = await import(src + "/face/file.mjs");
const { openGameHost } = await import(src + "/game-host.mjs");
const patchling = await import(src + "/patchling/index.js");
const { stageKit } = await import(src + "/stage-kit.mjs");
const out = resolve(process.argv[2] || "face-runs");
const local = process.argv.includes("--local");
const line = "Pop quiz! Can you spot the blue moon? I'll make the toast!";
const raw = readFileSync(resolve(here, "../../examples/motion/toast-flip/kickflip.glb"));
const before = faceFile(raw);
const inputs = {
  mesh: "data:model/gltf-binary;base64," + raw.toString("base64"),
  audio: "data:audio/wav;base64," + readFileSync(resolve(out, "toast.wav")).toString("base64"),
};
let calls = 0;
const host = {
  file: async (key) => inputs[key],
  open: (three, size) => openGameHost({ three, size, step: "Toast Flip" }),
  progress: console.log,
  live: () => {},
  patchling: async () => patchling,
  chat: async (messages) => {
    const text = JSON.stringify(messages);
    assert.equal(++calls, 1);
    assert.ok(text.includes("Toaster_eyes") && text.includes("data:image/"));
    assert.doesNotMatch(text, /data:model|window\.sculpture|bufferViews|data:audio/);
    if (!local) return readFileSync(resolve(here, "toast-fit.diff"), "utf8");
    const res = await fetch("http://127.0.0.1:18221/v1/chat/completions", {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "qwen-local", temperature: 0, max_tokens: 600, messages }),
    });
    const data = await res.json(),
      diff = data.choices?.[0].message.content;
    assert.ok(diff, data.error?.message || "No local answer");
    writeFileSync(resolve(out, "toast-fit.diff"), diff);
    return diff;
  },
};
const decoded = (value) => Buffer.from(value.split(",")[1], "base64");
function save(name, result) {
  console.log(result.report);
  for (const [k, ext] of Object.entries({
    model: ".glb",
    sheet: ".jpg",
    image: ".png",
    controls: ".controls.json",
    cues: ".cues.json",
    report: ".txt",
  })) {
    const value = result[k];
    if (value) writeFileSync(resolve(out, name + ext), value.startsWith("data:") ? decoded(value) : value + "\n");
  }
}
const fitted = await make(
  {
    type: "facerig",
    ports: ["mesh"],
    sees: true,
    model: "local",
    prompt:
      "Rig just the red toaster. Keep the slice of bread and its Kickflip clip intact. Keep the measured eyes and the three numbers for the detached smile exactly, with anchor null. Do not bend the body.",
  },
  host,
);
save("toast-rig", fitted);
inputs.mesh = fitted.model;
const speech = await make({ type: "lipsync3d", ports: ["mesh", "audio"], dialogue: line }, host);
save("toast-speech", speech);
assert.equal(calls, 1);
assert.equal(inputs.audio, speech.audio);
const bytes = decoded(speech.model),
  after = faceFile(bytes);
const api = JSON.parse(speech.controls);
assert.equal(api.seconds, 6);
assert.deepEqual(after.g.animations[0], before.g.animations[0]);
assert.equal(after.g.animations.length, 2);
assert.equal(after.g.animations[0].name, "Kickflip");
assert.equal(after.g.animations[1].name, "Speech");
assert.ok(api.gestures.includes("wink") && api.gestures.includes("mbp"));
const mouth = before.g.nodes.length;
const controls = after.g.asset.extras.nanoodleFace.bindings;
assert.deepEqual(
  controls.map(([id]) => id).sort((a, b) => a - b),
  [3, mouth],
);
// The surface and the eyes are siblings. A reader that applies morph
// weights recursively must never send the toaster's smile into its eyes.
assert.equal(after.g.nodes[mouth].mesh, before.g.nodes[1].mesh);
assert.deepEqual(after.g.nodes[1].children, [mouth, ...before.g.nodes[1].children]);
assert.equal(after.g.nodes[mouth].children, undefined);
// The first 720 vertices of the dark primitive belong to other parts of
// the machine. All of its other primitives must also be completely still.
let moved = 0,
  checked = 0;
for (const [index, part] of after.nodes.get(mouth).parts.entries()) {
  const fork = part.p.targets.flatMap((t) => Object.values(t).map((id) => after.accessor(id, ["VEC3"]).data));
  for (let v = 0; v < part.positions.length / 3; v++) {
    const touched = fork.some((a) => a[3 * v] || a[3 * v + 1] || a[3 * v + 2]);
    if (touched) {
      assert.ok(index === 7 && v >= 720, "Housing moved");
      moved++;
    }
    checked++;
  }
}
assert.equal(moved, 204);
const eye = after.nodes.get(3);
for (const part of eye.parts)
  for (const [i, target] of part.p.targets.entries()) {
    const data = after.accessor(target.POSITION, ["VEC3"]).data;
    let changes = 0;
    for (let j = 0; j < data.length; j += 3)
      if (data[j] || data[j + 1] || data[j + 2]) {
        assert.equal(part.positions[j] > 0, eye.mesh.extras.targetNames[i] === "blinkLeft");
        changes++;
      }
    assert.ok(changes > 0);
  }
globalThis.window = {};
globalThis.Image ??= class {};
stageKit();
const kit = window.kit3d,
  model = kit.model(bytes),
  original = kit.model(raw);
const cued = JSON.parse(speech.cues).mouthCues.find((c) => c.value === "aa" || c.value === "oh" || c.value === "ee");
assert.ok(cued);
for (const time of [0, 0.24, 0.47, 0.68, 1.2, 1.6]) {
  const base = { clip: "Kickflip", time };
  const acting = kit.pose(model, { ...base, speech: (cued.start + cued.end) / 2 }),
    rest = kit.pose(original, base);
  for (let i = 0; i < before.g.nodes.length; i++) assert.deepEqual(acting[i], rest[i]);
  assert.deepEqual(acting[mouth], rest[1]);
  assert.ok(acting.morph.get(mouth).some((v) => v > 0));
}
console.log({ moved, checked, bytes: bytes.length, channels: after.g.animations[0].channels.length });
