/** Exact served delivery and identity coordinates for training the acoustic filter. */
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
const engine = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const { pulseBank, particles } = await import(pathToFileURL(resolve(engine, "src/voice/network.mjs")));
const { VOICE } = await import(pathToFileURL(resolve(process.argv[2])));
const delivery = particles(VOICE.delivery), bank = pulseBank(VOICE);
const n = VOICE.delivery.gain.length / VOICE.profiles.length, width = VOICE.delivery.mean.length;
if (!Number.isInteger(n) || ![19, 20].includes(width)) throw new Error("Need complete 19- or 20-axis takes");
const label = process.argv[3] ?? "natural";
const mode = (VOICE.delivery.direction?.labels ?? ["natural"]).indexOf(label);
if (mode < 0) throw new Error("Unknown delivery cue for this voice");
const rows = VOICE.profiles.map((_, i) => {
  const all = delivery(i * n, n, i, mode);
  return {
    timbre: Array.from(bank(i).timbre),
    takes: Array.from({ length: n }, (_, j) => Array.from(all.subarray(j * width, (j + 1) * width))),
  };
});
writeFileSync(1, JSON.stringify(rows));
