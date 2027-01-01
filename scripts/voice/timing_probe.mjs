/** Export phone boundaries only, using the game's own learned phrase selection. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PHONES } from "../../vendor/face/phones.mjs";

const root = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const load = key => import(pathToFileURL(resolve(root, "src/voice", key + ".mjs")));
const { voicePlanner } = await load("plan");
const { voiceSettings } = await load("settings");
const { VOICE } = await import(pathToFileURL(resolve(process.argv[2])));
if (VOICE.rhythm) throw new Error("Use the uncorrected timing model for calibration");
const plan = voicePlanner(VOICE, PHONES);
const weak = new Set(VOICE.weak.split(" "));
const input = JSON.parse(readFileSync(0, "utf8"));
const settings = VOICE.profiles.map(speaker => voiceSettings({ speaker, delivery: "natural" }));
for (const [id, text] of input) {
  const { words, mouthCues: cues } = plan(text, settings[id]);
  let i = 0;
  const phones = [];
  for (const { word, sounds } of words) {
    for (const [index, [phone, stress]] of sounds.entries()) {
      while (cues[i]?.id === 0) i++;
      const cue = cues[i];
      if (cue?.id !== phone) throw new Error("Misaligned voice");
      phones.push([phone, Math.round(1e6 * (cue.end - cue.start)), Number(weak.has(word)),
        Number(stress === 1), Number(!index), Number(index === sounds.length - 1),
        cues[i - 1].id, cues[i + 1].id]);
      i++;
    }
  }
  process.stdout.write(JSON.stringify(phones) + "\n");
}
