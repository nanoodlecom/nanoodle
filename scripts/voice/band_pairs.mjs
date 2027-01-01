/** Render paired training lines with the game synth and recorded timing.
 * Node 24 reads the half-precision alignment. Only training and development
 * utterances are used. No recording, reference timing or pitch reaches the game.
 */
import { readFileSync, openSync, closeSync, writeFileSync, readSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

const [directory, file, dest, limit] = process.argv.slice(2);
const engine = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const load = name => import(pathToFileURL(resolve(engine, "src/voice", name + ".mjs")));
const { pulseBank } = await load("network");
const { vocalFilter } = await load("wave");
const { VOICE } = await import(pathToFileURL(resolve(file)));
const raw = readFileSync(resolve(directory, "index.json"));
const index = JSON.parse(raw);
const digest = x => createHash("sha256").update(x).digest("hex");
const width = VOICE.frequencies + 10, hop = 80;
assert.equal(index.width, width + 3 * hop);
assert.equal(VOICE.hz, 16000);
assert.equal(VOICE.profiles.length, 4);
assert.equal(VOICE.subband, undefined);
assert.ok(VOICE.phonation?.periods);
const bank = pulseBank(VOICE);
// Channel zero of each aligned row contains smoothed reference Hz. Override
// the pitch controls to reproduce it before applying the ParticleGAN periods.
const profile = VOICE.profiles.map((_, i) => {
  const { timbre } = bank(i);
  assert.ok(timbre.every((v, k) => Math.abs(v - index.timbre[i][k]) < 1e-5));
  return timbre;
});
const tuning = profile.map((_, i) => ({
  ...VOICE.tuning?.[i], pitchScale: 1, smoothing: 0.1, localPitch: 0, pitchTurn: 0,
}));
const render = vocalFilter({ ...VOICE, tuning }, bank);
const summary = { voice: digest(readFileSync(file)), alignment: digest(raw), width, profile };
mkdirSync(dest);
for (const split of ["dev", "train"]) {
  const input = openSync(resolve(directory, split + ".bin"), "r");
  const output = openSync(resolve(dest, split + ".bin"), "wx");
  const check = createHash("sha256");
  const rows = summary[split] = index[split].slice(0, limit ? Number(limit) : undefined);
  let seen = 0;
  try {
    for (const [speaker, count] of rows) {
      const encoded = new Float16Array(index.width * count);
      const view = new Uint8Array(encoded.buffer);
      assert.equal(readSync(input, view), view.byteLength);
      const frames = new Float32Array(width * count);
      const { hz, timbre } = bank(speaker);
      for (let t = 0; t < count; t++) {
        const j = t * index.width;
        frames[t * width] = 12 * Math.log2(encoded[j] / (hz * 0.918));
        frames.set(encoded.subarray(j + 1, j + width), t * width + 1);
      }
      const times = Float64Array.from({ length: count }, (_, j) => j / 200);
      const plan = { speaker, hz, timbre, duration: (count - 0.01) / 200, segments: [{ times, frames }] };
      const wave = render(plan);
      assert.equal(wave.length, count * hop);
      // Undo the final soft-clip. The new filter acts before normalization.
      // Rescale internally by the actual RMS again when extracting features.
      for (let i = 0; i < wave.length; i++) {
        wave[i] = Math.atanh(Math.max(-0.999999, Math.min(0.999999, wave[i])));
      }
      assert.ok(wave.every(Number.isFinite));
      writeFileSync(output, wave);
      check.update(wave);
      if (++seen % 250 === 0) console.log(split, seen, rows.length);
    }
    if (!limit) assert.equal(readSync(input, Buffer.alloc(1)), 0);
  } finally {
    closeSync(input);
    closeSync(output);
  }
  summary[split + "SHA"] = check.digest("hex");
  console.log(split, seen, summary[split + "SHA"].slice(0, 16));
}
writeFileSync(resolve(dest, "index.json"), JSON.stringify(summary) + "\n", {flag: "wx"});
