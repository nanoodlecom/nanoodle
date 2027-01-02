#!/usr/bin/env node
// No requests, browser or SDK checkout. Verify both page estimators and
// deliberately break the provider declarations and all four quotations.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { audioPrices, checkAudioTerms } from "./executors/audio-prices.mjs";
import { differences } from "./executors/contract.mjs";
import { checkPrices, pagePrices } from "./executors/estimates.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const { audio } = JSON.parse(readFileSync(new URL("./executors/model-index.json", import.meta.url)));
const asr = "qwen-audio-4-asr", tts = "qwen-audio-4-tts";
const { cases, inventory } = audioPrices();
const scribe = "elevenlabs/scribe-v3", voxtral = "mistralai/voxtral-small-24b-2507";
const kotoba = "kotoba-technologies/kotoba-tts/v2/tts/ws", sky = "mureka-ai/skyaudio";
const voices = Object.keys(audio).filter(id => audio[id].capabilities?.text_to_speech);
assert.equal(voices.length, 54);
assert.deepEqual(inventory.models, [scribe, "microsoft/mai-transcribe-2.5", voxtral, asr,
  "qwen/qwen3-asr-0.6b", "qwen/qwen3-asr-1.7b", ...voices].sort());
assert.equal(Object.keys(inventory.probes).length, 219);
assert.equal(cases.length, 219);
for (const id of voices) {
  for (const key of ["saved-text", "long-wire", "short-wire"]) {
    assert.ok(inventory.probes["audio/" + id + "#" + key], id + " " + key);
  }
}
const price = (key, model = "") => cases.find(c => c.id.endsWith(model + "#" + key)).expected;
assert.deepEqual(price("wired-past-cap"), { usd: 0.40004, basis: "catalog" });
assert.deepEqual(price("override-single"), { usd: 0.00004, basis: "catalog" });
assert.deepEqual(price("1.2s"), { usd: 0.00006, basis: "catalog" });
assert.deepEqual(price("300.1s"), { usd: 0.00912, basis: "guess" });

assert.deepEqual(price("1.2s", voxtral), { usd: 0.00011, basis: "catalog" });
assert.deepEqual(price("1s", scribe), { usd: 10 / 6000, basis: "catalog" });
assert.deepEqual(price("60.25s", scribe), { usd: 60.25 / 6000, basis: "catalog" });

assert.deepEqual(price("wired-duration", sky), { usd: 0.02, basis: "guess" });
assert.deepEqual(price("wired-default", sky), { usd: 0.0125, basis: "guess" });
assert.deepEqual(price("long-wire", "qwen-audio-3.1-tts-flash"), { usd: null, basis: null });
assert.deepEqual(price("short-wire", "minimax/voice-design"), { usd: 3.1, basis: "catalog" });
assert.deepEqual(price("long-wire", "qwen3-tts/voice-design"), { usd: 0.05, basis: "catalog" });
assert.deepEqual(price("short-wire", "qwen3-tts/voice-design"), { usd: 0.00005, basis: "catalog" });
for (const [key, amount] of [["mixed-utf8", 0.000204], ["at-byte-limit", 0.306],
  ["past-byte-limit", 0.3060765], ["wired-bytes", 0.306102], ["byte-space", 0.3060765]]) {
  assert.ok(Math.abs(price(key, kotoba).usd - amount) < 1e-12, key);
}

const failures = [];
const check = (path, expected, actual) => differences(path, expected, actual, failures);
checkAudioTerms(audio, check);
assert.deepEqual(failures, []);
for (const [id, mutate, path] of [
  [kotoba, m => { m.pricing.per_thousand_utf8_bytes *= 2; }, "pricing.per_thousand_utf8_bytes"],
  [kotoba, m => { m.supported_parameters.max_input_bytes = 3000; }, "supported_parameters.max_input_bytes"],
  [sky, m => { m.supported_parameters.duration.default = 10; }, "supported_parameters.duration.default"],
  [scribe, m => { m.pricing.minimum_billable_seconds = 1; }, "pricing.minimum_billable_seconds"],
  [voxtral, m => { m.pricing.rounding = "proportional"; }, "pricing.rounding"],
  [tts, m => { m.supported_parameters.max_chars = 4000; }, "supported_parameters.max_chars"],
  [tts, m => { m.supported_parameters.voices.reverse(); }, "supported_parameters.voices"],
  [tts, m => { m.supported_parameters.pitch.default = 1.5; }, "supported_parameters.pitch.default"],
  [tts, m => { delete m.supported_parameters.character_weighting; }, "supported_parameters.character_weighting"],
  [tts, m => { m.pricing.per_thousand_chars *= 10; }, "pricing.per_thousand_chars"],
  [asr, m => { m.pricing.reservation = "verified_input_audio_seconds"; }, "pricing.reservation"],
  [asr, m => { m.pricing.billing_increment_seconds = 5; }, "pricing.billing_increment_seconds"],
  [asr, m => { m.supported_parameters.supports_remote_url = true; }, "supported_parameters.supports_remote_url"],
  [asr, m => { m.supported_parameters.min_duration_seconds = 2; }, "supported_parameters.min_duration_seconds"],
  [asr, m => { m.supported_parameters.options.response_format.default = "text"; }, "supported_parameters.options.response_format.default"],
]) {
  const changed = structuredClone(audio[id]);
  mutate(changed);
  checkAudioTerms({ ...audio, [id]: changed }, check, audio);
  assert.deepEqual(failures.splice(0).map(row => row.path), ["audio." + id + "." + path]);
}
for (const id of inventory.models) {
  const { [id]: row, ...without } = audio;
  checkAudioTerms({ ...without, replacement: row }, check, audio);
  assert.deepEqual(failures.splice(0).map(row => row.path), ["audio." + id, "audio.replacement"].sort());
  assert.throws(() => audioPrices(without), /Review weighted speech/);
  assert.throws(() => audioPrices({ ...audio, replacement: row }), /Review weighted speech/);
}

for (const name of ["editor", "player"]) {
  const results = await pagePrices(root, name, cases);
  checkPrices(name, cases, results, check);
  assert.deepEqual(failures, []);
}
for (const name of ["editor", "player", "js", "py"]) {
  const library = name === "js" || name === "py";
  const wrong = cases.map(({ expected }) => ({ ...(library ? expected : {}), usd: expected.usd / 2 }));
  assert.equal(checkPrices(name, cases, wrong, check).fail, cases.length);
  assert.deepEqual(failures.splice(0).map(row => row.path), cases.map(c => name + "." + c.id + ".usd"));
}
console.log("Verified " + cases.length + " independent audio prices per page, changed terms and common errors on four surfaces.");
