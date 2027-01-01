/** Enumerate the actual int8 ParticleGAN syllables for a conditional scorer. */
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const root = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const { particles } = await import(pathToFileURL(resolve(root, "src/voice/network.mjs")));
const { VOICE } = await import(pathToFileURL(resolve(process.argv[2])));
const data = VOICE.accents, n = data?.syllables, size = data?.mean.length;
if (![15, 27].includes(size) || !Number.isInteger(n) || n < 2 || data.gain.length !== 16 * n)
  throw new Error("Expected connected syllables for four speakers.");
const play = particles(data);
const rows = Array.from({ length: 16 }, (_, label) => {
  const table = play(label * n, n, label);
  return Array.from({ length: n }, (_, i) => Array.from(table.subarray(i * size, i * size + 15)));
});
process.stdout.write(JSON.stringify(rows));
