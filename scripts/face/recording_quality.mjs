// Run under recording_quality.py on the deterministic dev-clean sample.
// Return only aggregate counts per recording, with no names, audio or words.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const sdk = pathToFileURL(resolve(process.env.NANOODLE_JS || "../nanoodle-js", "src")).href;
const { features, logits, acousticPath } = await import(sdk + "/face/acoustic.mjs");
const { alignPath, pronounce } = await import(sdk + "/face/align.mjs");
const work = process.argv[2] + "/";
const list = JSON.parse(readFileSync(work + "index.json"));
const k = Number(process.argv[3]);
const workers = Number(process.argv[4]);
const rows = [];
const gain = 10 ** (-24 / 20);
// Count each matching M/B/P onset at most once within 60 ms.
const stat = (a, b) => {
  let speech = 0,
    match = 0;
  const actual = [],
    pred = [];
  assert.equal(b.length, a.length);
  for (let i = 0; i < a.length; i++) {
    if (a[i]) {
      speech++;
      match += +(a[i] === b[i]);
    }
    if (a[i] === 1 && a[i - 1] !== 1) actual.push(i);
    if (b[i] === 1 && b[i - 1] !== 1) pred.push(i);
  }
  let hits = 0,
    i = 0,
    j = 0;
  while (i < actual.length && j < pred.length) {
    const delta = pred[j] - actual[i];
    if (delta < -6) j++;
    else if (delta > 6) i++;
    else {
      hits++;
      i++;
      j++;
    }
  }
  return [speech, match, actual.length, pred.length, hits];
};
function variants(pcm, id) {
  // Fixed white noise at a nominal 20 dB signal-to-noise ratio over the whole clip.
  let seed = 442 + 173 * id;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647 - 0.5) * Math.sqrt(12);
  };
  const rms = Math.sqrt(pcm.reduce((s, x) => s + x * x, 0) / pcm.length);
  const float = pcm.map((v) => v * gain),
    quiet16 = float.map((v) => Math.round(v * 32768) / 32768);
  return {
    original: pcm,
    float,
    quiet16,
    restored: quiet16.map((v) => v / gain),
    noise20: pcm.map((v) => v + rms * 0.1 * rnd()),
  };
}
for (const [id, text, n] of list) {
  if (id % workers !== k) continue;
  const b = readFileSync(work + id + ".s16");
  const pcm = Float32Array.from({ length: b.length / 2 }, (_, i) => b.readInt16LE(2 * i) / 32768);
  const truth = readFileSync(work + id + ".u8");
  assert.equal(truth.length, n);
  const phones = pronounce(text);
  const r = { id, n, scores: {} };
  for (const [key, samples] of Object.entries(variants(pcm, id))) {
    const { x, levels } = features(samples);
    const y = logits(x);
    r.scores[key] = [stat(truth, acousticPath(y, levels)), stat(truth, alignPath(y, levels, phones))];
  }
  rows.push(r);
}
process.stdout.write(JSON.stringify(rows));
