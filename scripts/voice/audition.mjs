/** Render lines using the same JavaScript and trained weights as an exported game. */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({ options: {
  out: { type: "string" },
  lines: { type: "string", default: fileURLToPath(new URL("./development.json", import.meta.url)) },
  model: { type: "string", default: fileURLToPath(new URL("../../vendor/face/voice.mjs", import.meta.url)) },
  phones: { type: "string", default: fileURLToPath(new URL("../../vendor/face/phones.mjs", import.meta.url)) },
  speaker: { type: "string" },
  delivery: { type: "string" },
  vary: { type: "string", default: "all" },
  pace: { type: "string" },
  take: { type: "string", default: "1" },
} });
if (!options.out) throw new Error("Supply a new folder with --out. Choose a voice with --speaker bright, warm, clear or deep.");

const engine = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const load = name => import(pathToFileURL(resolve(engine, "src/voice", name)));
const { pulseBank } = await load("network.mjs");
const { voicePlanner } = await load("plan.mjs");
const { vocalFilter } = await load("wave.mjs");
const { voiceSettings } = await load("settings.mjs");
const { VOICE } = await import(pathToFileURL(resolve(options.model)));
const { PHONES } = await import(pathToFileURL(resolve(options.phones)));

// PCM in a conventional little-endian, mono RIFF file.
function wav(samples, hz) {
  const bytes = samples.length * 2;
  const buffer = Buffer.alloc(44 + bytes);
  buffer.write("RIFF");
  buffer.writeUInt32LE(36 + bytes, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(hz, 24);
  buffer.writeUInt32LE(2 * hz, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(bytes, 40);
  for (let j = 0; j < samples.length; j++) buffer.writeInt16LE(Math.round(samples[j] * 32767), 44 + j * 2);
  return buffer;
}

const lines = JSON.parse(readFileSync(options.lines, "utf8"));
if (!Array.isArray(lines) || !lines.length || lines.some(s => typeof s !== "string" || s.length > 320)) {
  throw new Error("Supply a JSON list of English lines, at most 320 characters each.");
}
// The controls keep real generators, learned particles and the same text.
// Only the indicated generator(s) receive the requested speaker label.
const settings = voiceSettings(options);
const vary = options.vary;
const controls = ["all", "pulses", "fricatives", "delivery", "other", "none"];
if (!controls.includes(vary)) throw new Error("Use --vary with one of " + controls.join(", ") + ".");
const enabled = group => vary === "all" || vary === group || (vary === "other" && group !== "pulses");
const normal = pulseBank(VOICE);
const profile = VOICE.profiles.indexOf(settings.speaker);
const bank = vary === "all" ? normal : () => normal(enabled("pulses") ? profile : 0);
const inputs = enabled("delivery") ? settings : { ...settings, speaker: VOICE.profiles[0] };
const air = enabled("fricatives") ? profile : 0;
const plan = voicePlanner(VOICE, PHONES, bank);
const render = vocalFilter(VOICE, bank);
const model = createHash("sha256").update(readFileSync(options.model)).digest("hex");
if (!/^[1234]$/.test(options.take)) throw Error("Choose --take 1, 2, 3 or 4.");
const out = resolve(options.out);
mkdirSync(out, { recursive: true });
const items = lines.map((text, i) => {
  const phrase = plan(text.trim(), inputs, 1, Number(options.take));
  const { spoken, segments } = phrase;
  // Once the pulse bank is fixed, this index selects only the air source.
  const y = render(phrase.speaker === air ? phrase : { ...phrase, speaker: air });
  if (!y.length || !y.every(Number.isFinite) || !y.some(v => Math.abs(v) > 0.01))
    throw new Error("Missing or invalid speech for line " + (i + 1));
  const file = String(i + 1).padStart(3, "0") + ".wav";
  writeFileSync(resolve(out, file), wav(y, VOICE.hz));
  const rows = segments.map(s => s.row);
  return { text, spoken, file, samples: y.length, rows };
});
const spelling = createHash("sha256").update(readFileSync(options.phones)).digest("hex");
const manifest = { model, spelling, settings, vary, take: Number(options.take), hz: VOICE.hz, items };
writeFileSync(resolve(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(settings.speaker, items.length, "lines", out);
