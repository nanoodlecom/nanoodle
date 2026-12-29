// Compare the shipped inference modules with the offline exporter, before retargeting.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
const sdk = resolve(process.env.NANOODLE_JS || "../nanoodle-js", "src");
const src = pathToFileURL(sdk).href;
const { generate, contextualGesture } = await import(src + "/face/generate.mjs");
const { GENERATORS } = await import(src + "/page-assets/face/gestures.mjs");
const { logits } = await import(src + "/face/acoustic.mjs");
const { decodeLayers, convolve } = await import(src + "/face/temporal.mjs");
const { OPENING } = await import(src + "/page-assets/face/opening.mjs");
const root = resolve(process.argv[2] || "face-runs");
const read = (name) => JSON.parse(readFileSync(resolve(root, name + ".json"), "utf8"));
for (const file of ["acoustic", "words", "gestures", "opening"]) {
  const deployed = readFileSync(resolve(sdk, "page-assets", "face", file + ".mjs"));
  assert.equal(createHash("sha256").update(deployed).digest("hex"), read(file).sha256, file);
}
const ref = Object.values(read("gesture-reference")).flat();
let pose = 0;
for (let i = 1; i <= 8; i++) {
  const poses = generate(i);
  let head = 0;
  for (const model of GENERATORS)
    for (const key of model.labels) {
      for (const [index, name] of model.axes.entries()) {
        pose = Math.max(pose, Math.abs(poses[key][name] - ref[head][i - 1][index]));
      }
      head++;
    }
  assert.equal(head, 18);
}
const cases = read("prosody-reference");
let context = 0;
for (const {
  labels: [key],
  axes,
} of GENERATORS) {
  if (!cases[key]) continue;
  const { x, y } = cases[key];
  for (const [i, [, a, b, rounded, spread]] of x.entries()) {
    const actual = contextualGesture(
      key,
      0.09 * (a + 1),
      Math.exp(b / 0.48) - 0.015,
      rounded ? "oh" : spread ? "ee" : "rest",
    );
    for (const [j, axis] of axes.entries()) context = Math.max(context, Math.abs(actual[axis] - y[i][j]));
  }
}
assert.ok(context < 1e-6);
const data = execFileSync(process.env.FACE_PY || "python", [
  "-c",
  [
    "import numpy as np, sys",
    "with np.load(sys.argv[1]) as a:",
    "    sys.stdout.buffer.write(np.concatenate([a['x'].ravel(),a['logits'].ravel()]).astype('<f4').tobytes())",
  ].join("\n"),
  resolve(root, "speech-reference.npz"),
]);
const floats = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4);
const size = floats.length / (24 + 13),
  boundary = size * 24;
assert.equal(size, 400);
const speech = Math.max(...logits(floats.slice(0, boundary)).map((v, i) => Math.abs(v - floats[i + boundary])));
const curve = readFileSync(resolve(root, "opening-reference.f32"));
const measured = new Float32Array(curve.buffer, curve.byteOffset, curve.byteLength / 4);
const channels = OPENING.names.length + 1;
assert.equal(measured.length, 256 * (channels + 1));
const outputs = convolve(measured.subarray(0, 256 * channels), channels, decodeLayers(OPENING.layers));
const opening = Math.max(...outputs.map((v, i) => Math.abs(v - measured[256 * channels + i])));
console.log("Max absolute error", { pose, context, speech, opening });
assert.ok(pose < 1e-6 && speech < 1e-5 && opening < 1e-6);
