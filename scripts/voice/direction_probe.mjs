/** Inspect a delivery with all four takes while the text, particle and speaker stay fixed. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [model, input, output] = process.argv.slice(2);
if (!output) throw new Error("Use direction_probe.mjs MODEL_DIR LINES.json OUT.json");
const root = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const load = (base, path) => import(pathToFileURL(resolve(base, path + ".mjs")));
const { voicePlanner } = await load(root, "src/voice/plan");
const { voiceSettings } = await load(root, "src/voice/settings");
const { VOICE } = await load(model, "voice");
const { PHONES } = await load(model, "phones");
const plan = voicePlanner(VOICE, PHONES);
const lines = JSON.parse(readFileSync(input));
const digest = file => createHash("sha256").update(readFileSync(file)).digest("hex");
const results = {
  voice: digest(resolve(model, "voice.mjs")),
  phones: digest(resolve(model, "phones.mjs")),
  lines: digest(input),
  pairs: 0, faster: 0, distinct: 0, bySpeaker: {},
};
const rows = p => p.segments.map(segment => segment.row);
const phones = p => p.words.map(word => word.sounds.map(([id]) => id));

for (const speaker of VOICE.profiles) {
  const delivery = VOICE.delivery.direction.labels.map(value => voiceSettings({ speaker, delivery: value }));
  const count = { pairs: 0, faster: 0, distinct: 0 };
  for (const text of lines) for (let take = 1; take <= 4; take++) {
    const [a, b, c] = delivery.map(input => plan(text, input, 1, take));
    for (const p of [b, c]) {
      assert.equal(p.key, a.key);
      assert.equal(p.hz, a.hz);
      assert.deepEqual(p.timbre, a.timbre);
      assert.deepEqual(phones(p), phones(a));
      assert.deepEqual(rows(p), rows(a));
      assert(p.duration > 0 && Number.isFinite(p.duration));
      assert(p.mouthCues.length && p.mouthCues.every(cue => cue.start < cue.end && cue.end <= p.duration + 1e-6));
    }
    count.pairs++;
    if (b.duration < c.duration) count.faster++;
    if (new Set([a.duration, b.duration, c.duration]).size === 3) count.distinct++;
  }
  results.bySpeaker[speaker] = count;
  for (const key of Object.keys(count)) results[key] += count[key];
}
writeFileSync(output, JSON.stringify(results, null, 2) + "\n");
console.log(results);
