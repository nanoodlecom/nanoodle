/** Test alternate takes using the game player, deduplicating repeated choices. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { PHONES } from "../../vendor/face/phones.mjs";

const engine = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const load = f => import(pathToFileURL(resolve(engine, "src/voice", f + ".mjs")));
const { voicePlanner } = await load("plan");
const { vocalFilter } = await load("wave");
const { pulseBank } = await load("network");
const { voiceSettings } = await load("settings");
const { VOICE } = await import(pathToFileURL(resolve(process.argv[2])));
const raw = readFileSync(0);
const { texts, policies, delivery } = JSON.parse(raw);
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const model = hash(readFileSync(resolve(process.argv[2])));
const weights = { ...VOICE };
const bank = pulseBank(weights), plan = voicePlanner(weights, PHONES, bank);
const render = vocalFilter(weights, bank);
const slots = weights.delivery.gain.length / weights.profiles.length;
const rows = [], chosen = [], audio = [];
for (const [actor, speaker] of weights.profiles.entries()) {
  const settings = voiceSettings({ speaker, delivery });
  for (const [line, text] of texts.entries()) {
    const seen = new Map();
    let original;
    const select = policy => {
      weights.alternates = policy;
      const options = [1, 2, 3, 4].map(take => {
        const score = plan(text, settings, 1, take);
        if (!original) original = score;
        assert.equal(score.speaker, actor);
        assert.deepEqual(score.timbre, original.timbre);
        assert.deepEqual(score.words.map(w => w.sounds), original.words.map(w => w.sounds));
        const ids = score.segments.map(s => s.row);
        assert.ok(ids.length && ids.every(row => Math.floor(row / slots) === actor));
        const key = ids.join("/");
        if (seen.has(key)) {
          const index = seen.get(key);
          assert.equal(rows[index].seconds, score.duration);
          return index;
        }
        const wave = render(score);
        assert.ok(wave.length && wave.every(Number.isFinite));
        assert.ok(Math.abs(wave.length / 16000 - score.duration) < .00501);
        const pcm = Buffer.alloc(2 * wave.length);
        wave.forEach((x, i) => pcm.writeInt16LE(Math.round(32767 * x), i * 2));
        const vowels = score.mouthCues.filter(c => /^[aeiou]/.test(PHONES.phones[c.id]));
        const times = vowels.map(c => (c.start + c.end) / 2);
        const row = rows.length;
        seen.set(key, row);
        rows.push({ actor, line, ids, times, seconds: score.duration, samples: wave.length });
        audio.push(pcm);
        return row;
      });
      assert.equal(new Set(options).size, 4);
      return options;
    };
    const picks = policies.map(select);
    assert.ok(picks.every(ids => ids[0] === picks[0][0]));
    chosen.push(picks);
  }
}
process.stdout.write(JSON.stringify({ rows, chosen, slots, model, config: hash(raw) }) + "\n");
process.stdout.write(Buffer.concat(audio));
