/** Give the training renderer one real browser plan and its rendered output. */
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";


const engine = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const load = f => import(pathToFileURL(resolve(engine, "src/voice", f + ".mjs")));
const { particles, pulseBank } = await load("network");
const { voicePlanner } = await load("plan");
const { voiceSettings } = await load("settings");
const { vocalFilter } = await load("wave");
const moduleURL = pathToFileURL(resolve(process.argv[2]));
const { VOICE } = await import(moduleURL);
const { PHONES } = await import(VOICE.filter.latent ? new URL("./phones.mjs", moduleURL) : "../../vendor/face/phones.mjs");

const bank = pulseBank(VOICE), plan = voicePlanner(VOICE, PHONES, bank);
const render = vocalFilter(VOICE, bank);
for (const speaker of VOICE.profiles) {
  const phrase = plan("Did you get the key?", voiceSettings({ speaker }));
  if (phrase.segments.length !== 1) throw Error("Expected one segment.");
  const { times, frames } = phrase.segments[0], samples = render(phrase);
  const write = x => process.stdout.write(Buffer.from(x.buffer, x.byteOffset, x.byteLength));
  write(new Float64Array([phrase.speaker, phrase.hz, times.length, samples.length]));
  write(new Uint32Array([phrase.key ?? 0]));
  write(new Float32Array(bank(phrase.speaker).timbre));
  write(times);
  write(frames);
  write(samples);
  if (VOICE.phonation && !VOICE.phonation.periods) write(particles(VOICE.phonation)(0, VOICE.phonation.gain.length, phrase.speaker));
}
