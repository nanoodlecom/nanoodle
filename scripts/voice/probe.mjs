/** Probe the exact JS decoder used in the worker, without an audio device. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const engine = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const { articulator, particles, pulseBank } = await import(pathToFileURL(resolve(engine, "src/voice/network.mjs")));
const { VOICE } = await import(pathToFileURL(resolve(process.argv[2])));
const size = Number(process.argv[3]);
const x = new Float32Array(Uint8Array.from(readFileSync(0)).buffer);
if (!x.length || !size || x.length % size) throw new Error("Expected a matrix of phone features");

const profiles = pulseBank(VOICE);
for (const key of ["pulses", "fricatives", "delivery"]) {
  const net = VOICE[key], infer = particles(net);
  const count = key === "delivery" ? net.gain.length / VOICE.profiles.length : net.gain.length;
  for (let speaker = 0; speaker < VOICE.profiles.length; speaker++) {
    const out = infer(key === "delivery" ? speaker * count : 0, count, speaker);
    process.stdout.write(Buffer.from(out.buffer, out.byteOffset, out.byteLength));
    if (key === "pulses") {
      const { hz, timbre } = profiles(speaker);
      process.stdout.write(Buffer.from(Float32Array.of(hz, ...timbre).buffer));
    }
  }
}
if (VOICE.accents) {
  const infer = particles(VOICE.accents);
  for (let label = 0; label < 4 * VOICE.profiles.length; label++) {
    const count = VOICE.accents.syllables || 5;
    const output = infer(label * count, count, label);
    process.stdout.write(Buffer.from(output.buffer, output.byteOffset, output.byteLength));
  }
}
if (VOICE.phonation) {
  const infer = particles(VOICE.phonation);
  for (let s = 0; s < VOICE.profiles.length; s++) {
    const output = infer(0, VOICE.phonation.gain.length, s);
    process.stdout.write(Buffer.from(output.buffer, output.byteOffset, output.byteLength));
  }
}
const y = articulator(VOICE.filter)(x, size);
process.stdout.write(Buffer.from(y.buffer, y.byteOffset, y.byteLength));
