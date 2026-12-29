// A numeric test on one CC0 static face. Vertex landmarks are specific
// to the verified fixture from capture.py. They are never used during fit.
// No images, speech, source meshes or person-specific animation are exported.
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const here = dirname(fileURLToPath(import.meta.url));
const src = pathToFileURL(resolve(process.env.NANOODLE_JS || resolve(here, "../../../nanoodle-js"), "src")).href;
const { faceFile } = await import(src + "/face/file.mjs");
const { checkedPlan, proposal } = await import(src + "/face/fit.mjs");
const { rigFace } = await import(src + "/face/rig.mjs");
const { retarget, generate } = await import(src + "/face/generate.mjs");
const { faceInterface } = await import(src + "/face/sync.mjs");
const file = faceFile(readFileSync(process.argv[2] || "face-runs/native.glb"));
const source = structuredClone(file.g.meshes);
const plan = checkedPlan(JSON.stringify({ fit: proposal(file) }), file);
assert.deepEqual(plan.keys, [0]);
const { rig, bytes } = rigFace(file, plan);
assert.equal(rig.profile, "capture");
const after = faceFile(bytes);
assert.deepEqual(after.g.meshes, source);
const [id, keys] = rig.bindings[0],
  item = after.nodes.get(id),
  { p, positions } = item.parts[0];
const names = item.mesh.extras.targetNames;
assert.equal(names.length, 52);
assert.equal(positions.length, 6191 * 3);
const offsets = p.targets.map((t) => after.accessor(t.POSITION, ["VEC3"]).data);
const api = faceInterface(rig);
for (const name of [
  "blinkLeft",
  "blinkRight",
  "jawOpen",
  "mouthStretch",
  "mouthPress",
  "mouthPucker",
  "lipBite",
  "upperLipRaise",
  "smile",
  "frown",
  "browUp",
  "browDown",
])
  assert.ok(api.controls.includes(name), name);
assert.equal(keys[names.indexOf("mouthClose")], null);
assert.equal(keys[names.indexOf("mouthFunnel")], null);
assert.equal(keys[names.indexOf("mouthPucker")], "mouthPucker");
assert.equal(keys[names.indexOf("tongueOut")], null);
const at = (pose, v, k) => {
  const j = 3 * v + k;
  return keys.reduce((out, key, i) => out + offsets[i][j] * (pose[key] || 0), positions[j]);
};
const gap = (pose) => at(pose, 63, 1) - at(pose, 60, 1);
const corner = (pose) => at(pose, 1696, 0);
const eye = (pose) => [at(pose, 304, 1), at(pose, 3326, 1)];
const base = gap({}),
  next = gap({ jawOpen: 1 });
const rows = [];
for (let i = 1; i <= 8; i++) {
  const poses = retarget(rig, generate(i));
  const { aa, ih, ou, mbp, blink, wink } = poses;
  const [left, right] = eye({});
  assert.ok(gap(aa) > gap(ih) && gap(ih) > gap(mbp));
  assert.ok(gap(aa) < next && gap(mbp) >= -0.02 && gap(mbp) < base);
  assert.ok(corner(ih) > corner({}) && corner(ou) < corner({}));
  assert.ok(eye(blink)[0] < left - 0.6 && eye(blink)[1] < right - 0.6);
  assert.ok(eye(wink)[0] < left - 0.6 && Math.abs(eye(wink)[1] - right) < 0.2);
  rows.push({ aa: gap(aa), ih: gap(ih), mbp: gap(mbp), spread: corner(ih) - corner({}), round: corner(ou) - corner({}) });
}
const range = (k) => [Math.min, Math.max].map((f) => +f(...rows.map((row) => row[k])).toFixed(5));
console.log({
  targetCount: names.length,
  bound: keys.filter(Boolean).length,
  controls: api.controls.length,
  gestures: api.gestures.length,
  rest: base,
  fullJaw: next,
  ranges: Object.fromEntries(Object.keys(rows[0]).map((k) => [k, range(k)])),
});
