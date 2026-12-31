/** Probe the exact JS decoder used in the worker, without an audio device. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const engine = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const { articulator, particles } = await import(pathToFileURL(resolve(engine, "src/voice/network.mjs")));
const { VOICE } = await import(pathToFileURL(resolve(process.argv[2])));
const size = Number(process.argv[3]);
const x = new Float32Array(Uint8Array.from(readFileSync(0)).buffer);
if (!x.length || !size || x.length % size) throw new Error("Expected a matrix of phone features");

for (const key of ["pulses", "fricatives", "delivery"]) {
  const out = particles(VOICE[key])();
  process.stdout.write(Buffer.from(out.buffer, out.byteOffset, out.byteLength));
}
const y = articulator(VOICE.filter)(x, size);
process.stdout.write(Buffer.from(y.buffer, y.byteOffset, y.byteLength));
