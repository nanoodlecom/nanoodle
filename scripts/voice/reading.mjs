/** One deterministic candidate in the same engine and PCM format as audition.mjs. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PHONES } from "../../vendor/face/phones.mjs";

const engine = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const load = name => import(pathToFileURL(resolve(engine, "src/voice", name + ".mjs")));
const { voicePlanner } = await load("plan");
const { vocalFilter } = await load("wave");
const { pulseBank } = await load("network");
const { voiceSettings } = await load("settings");
const { VOICE } = await import(pathToFileURL(resolve(process.argv[2])));
const { texts, parameters, delivery, tuning, alignment, cues, observe, lines, pace, pronunciations, take, alternates, logTakes } = JSON.parse(readFileSync(0, "utf8"));
const model = { ...VOICE, alternates: alternates ?? VOICE.alternates, tuning: tuning ?? VOICE.tuning, performance: { ...VOICE.performance, ...parameters } };
const bank = pulseBank(model);
const choices = [];
const count = (category, index, rows) => choices.push([category, index, rows]);
const plan = voicePlanner(model, PHONES, bank, observe ? count : undefined);
const render = vocalFilter(model, bank);
const entries = [], chunks = [];
for (const speaker of model.profiles) {
  const config = voiceSettings({ speaker, delivery, pace, pronunciations });
  for (const [index, reference] of texts.entries()) {
    const line = lines?.[index];
    const text = line ? line.text : reference;
    const settings = line ? voiceSettings({ speaker, delivery, pace: line.pace, pronunciations: line.pronunciations }) : config;
    if (observe) choices.length = 0;
    const before = performance.now();
    const score = plan(text, settings, 1, line?.take ?? take), audio = render(score);
    const ms = performance.now() - before;
    if (!audio.length || !audio.every(Number.isFinite) || !score.words.length) throw new Error("Invalid audio");
    if (Math.abs(audio.length / model.hz - score.duration) > 0.00501) throw new Error("The voice lost sync.");
    const pcm = Buffer.alloc(audio.length * 2);
    for (let k = 0; k < audio.length; k++) pcm.writeInt16LE(Math.round(audio[k] * 32767), k * 2);
    chunks.push(pcm);
    const row = [audio.length, ms];
    if (alignment) {
      let cursor = 0;
      row.push(score.words.flatMap(({ sounds, word }, i) => sounds.map(([id, stress]) => {
        while (score.mouthCues[cursor]?.id === 0) cursor++;
        const cue = score.mouthCues[cursor++];
        if (cue?.id !== id) throw new Error("Mouth and pronunciation disagree");
        return [id, i, stress, word, cue.start, cue.end];
      })));
    }
    if (cues) {
      const words = score.words.map(({ index: offset, word, start, end, sounds }, index) => ({
        text: score.spoken.slice(offset, offset + word.length), index, start, end,
        phones: sounds.map(([id, stress]) => ({ phone: PHONES.phones[id], stress })),
      }));
      const mouth = score.mouthCues.map(({ id, value, start, end }) =>
        ({ phone: PHONES.phones[id], viseme: value, start, end }));
      row.push({ speaker, duration: score.duration, spoken: score.spoken, words, mouth });
    }
    if (logTakes) row.push(score.segments.map(s => s.row));
    if (observe) row.push(choices.slice());
    entries.push(row);
  }
}
process.stdout.write(JSON.stringify(entries) + "\n");
process.stdout.write(Buffer.concat(chunks));
