// Compare Pip's two actual lip vertices, driven from the baked GLB on
// Game's speech clock, to USC-TIMIT electromagnetic articulography.
// Analyze uncut recordings, with no fitted offset, timestamp warping or
// hand correction. Both recordings and numeric tracks stay on this machine.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const src = pathToFileURL(resolve(process.env.NANOODLE_JS || "../nanoodle-js", "src")).href;
const { faceFile } = await import(src + "/face/file.mjs");
const { performanceOf } = await import(src + "/face/timing.mjs");
const { lipSettings } = await import(src + "/face/settings.mjs");
const { readRig } = await import(src + "/face/rig.mjs");
const { bakeSpeech } = await import(src + "/face/sync.mjs");
const { stageKit } = await import(src + "/stage-kit.mjs");
globalThis.Image ??= class {};
globalThis.window = {};
stageKit();
const kit = window.kit3d;
delete globalThis.window;
const folder = resolve(process.argv[2] || "face-runs"),
  split = process.argv[3] || "dev";
assert.ok(["test", "dev"].includes(split));
const model = readFileSync(resolve(process.argv[4] || resolve(folder, "pip-rig.glb")));
const root = resolve(folder, "motion", split, "blocks");
function floats(key) {
  const x = readFileSync(resolve(root, key));
  return new Float32Array(x.buffer, x.byteOffset, x.byteLength / 4);
}
const file = faceFile(model),
  rig = readRig(file);
function sensor(name) {
  const [id] = rig.bindings.find(([i]) => file.nodes.get(i).node.name === name);
  const { p, positions } = file.nodes.get(id).parts[0];
  const col = [];
  for (let k = 0; k < positions.length; k += 3) if (Math.abs(positions[k]) < 1e-5) col.push(k);
  assert.equal(col.length, 5);
  col.sort((a, b) => positions[a + 1] - positions[b + 1]);
  const y = col[2] + 1,
    offsets = p.targets.map((t) => file.accessor(t.POSITION, ["VEC3"]).data[y]);
  return (pose) => pose.morph.get(id).reduce((a, w, j) => a + w * offsets[j], positions[y]);
}
const upper = sensor("UpperLip"),
  lower = sensor("LowerLip");
function sample(line, n) {
  const f = faceFile(model);
  const { bytes } = bakeSpeech(f, readRig(f), line);
  const character = kit.model(bytes);
  return Float64Array.from({ length: n }, (_, i) => {
    const pose = kit.pose(character, { speech: i / 100 });
    return upper(pose) - lower(pose);
  });
}
const mean = (a) => a.reduce((b, c) => b + c, 0) / a.length;
const rounded = (x) => +x.toFixed(5);
function pearson(x, y, mask) {
  let a = 0,
    b = 0,
    aa = 0,
    bb = 0,
    ab = 0,
    n = 0;
  for (let j = 0; j < x.length; j++)
    if (mask[j]) {
      const u = x[j],
        v = y[j];
      a += u;
      b += v;
      aa += u * u;
      bb += v * v;
      ab += u * v;
      n++;
    }
  const q = (n * ab - a * b) / Math.sqrt(Math.max(1e-12, (n * aa - a * a) * (n * bb - b * b)));
  assert.ok(Number.isFinite(q) && n > 100);
  return q;
}

const results = [];
for (const [key, dialogue] of JSON.parse(readFileSync(resolve(root, "index.json")))) {
  const pcm = floats(key + ".pcm"),
    reference = floats(key + ".ref");
  const n = reference.length;
  assert.equal(n, Math.ceil(pcm.length / 160));
  const levels = Float64Array.from({ length: n }, (_, i) => {
    let power = 0;
    for (let k = Math.max(0, i * 160 - 200); k < Math.min(pcm.length, i * 160 + 200); k++) power += pcm[k] ** 2;
    return Math.sqrt(power / 400);
  });
  const full = Array.from(reference, Number.isFinite);
  const threshold = levels.toSorted()[Math.floor(n * 0.95)] * 0.1;
  const kept = full.map((v, i) => v && levels.subarray(Math.max(0, i - 8), i + 9).some((l) => l >= threshold));
  const score = (x) => [pearson(x, reference, kept), pearson(x, reference, full)];
  const rms = levels.map((_, i) => mean(levels.subarray(Math.max(0, i - 3), i + 4)));
  const row = {
    speaker: key.split("-")[0],
    active: kept.filter(Boolean).length,
    frames: full.filter(Boolean).length,
    missing: n - full.filter(Boolean).length,
    measurements: { rms: score(rms) },
  };
  for (const [name, text] of [
    ["audio", ""],
    ["guided", dialogue],
  ]) {
    const line = performanceOf(rig, pcm, lipSettings({ dialogue: text, blink: false }));
    const original = performanceOf(
      rig,
      pcm,
      lipSettings({ cues: JSON.stringify(line.performance), blink: false }),
      null,
      () => undefined,
    );
    assert.deepEqual(original.performance.mouthCues, line.performance.mouthCues);
    row.measurements[name + "WithoutOpening"] = score(sample(original, n));
    row.measurements[name] = score(sample(line, n));
  }
  results.push(row);
  if (results.length % 4 === 0) console.log(split, results.length);
}
function summary(rows) {
  const total = (k) => rows.reduce((s, r) => s + r[k], 0);
  const scores = {};
  for (const k of Object.keys(rows[0].measurements)) {
    const average = (i) => rounded(mean(rows.map((r) => r.measurements[k][i])));
    scores[k] = { active: average(0), all: average(1) };
  }
  return { recordings: rows.length, active: total("active"), frames: total("frames"), missing: total("missing"), scores };
}
const out = {
  split,
  source: "USC-TIMIT EMA, five sentences per recording. Dev 301–380. Test 381–460.",
  metric:
    "Mean within-recording Pearson r at 100 Hz with no time shift. Pip vertical vertex separation vs 3D lip sensor distance. Active includes +/-80 ms around RMS above 10% of the 95th percentile.",
  average: summary(results),
  speakers: {},
};
for (const name of new Set(results.map((r) => r.speaker)))
  out.speakers[name] = summary(results.filter((r) => r.speaker === name));
console.log(JSON.stringify(out.average));
writeFileSync(resolve(folder, "opening-" + split + ".json"), JSON.stringify(out, null, 2) + "\n");
