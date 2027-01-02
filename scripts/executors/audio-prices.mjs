// Independently priced request rules from the public audio list. The
// probes receive only reviewed local models and generated text or PCM bytes.
import { readFileSync } from "node:fs";
import { caseDigest } from "./inventory.mjs";
import { silence } from "./video-prices.mjs";

const speech = "qwen-audio-4-tts", transcript = "qwen-audio-4-asr";
// Published USD rates. These examples do not derive either the
// billable duration or the rate from an executor's estimate.
const bySecond = new Map([
  ["mistralai/voxtral-small-24b-2507", 0.000055],
  ["qwen/qwen3-asr-0.6b", 0.00000333],
  ["qwen/qwen3-asr-1.7b", 0.0000075],
]);
const scribe = "elevenlabs/scribe-v3", mai = "microsoft/mai-transcribe-2.5";
const bytes = "kotoba-technologies/kotoba-tts/v2/tts/ws", timed = "mureka-ai/skyaudio", tokens = "qwen-audio-3.1-tts-flash";
const reviewed = () => JSON.parse(readFileSync(new URL("./model-index.json", import.meta.url))).audio;

// Report changes to the reviewed rows as failures even if all executors
// agree. A new model advertising one of these rules also needs its own probes.
function contracts(audio) {
  return Object.fromEntries(Object.entries(audio).filter(([id, row]) =>
    row.capabilities?.text_to_speech || id === speech || id === transcript || row.supported_parameters?.character_weighting != null ||
    (row.capabilities?.speech_to_text && [row.pricing?.reservation, row.pricing?.rounding,
      row.pricing?.billing_increment_seconds].some(value => value != null))));
}

export function checkAudioTerms(audio, check, baseline = reviewed()) {
  if (audio) check("audio", contracts(baseline), contracts(audio));
}

export function audioPrices(audio = reviewed()) {
  const models = contracts(audio);
  const say = { id: speech, ...models[speech] }, read = { id: transcript, ...models[transcript] };
  const sp = say.supported_parameters, rec = read.supported_parameters;
  if (Object.keys(models).length !== 60 || !say.capabilities?.text_to_speech ||
      Object.keys(models).some(id => id !== speech && models[id].supported_parameters?.character_weighting != null) ||
      sp?.character_weighting !== "Han characters count twice. Other Unicode code points count once." ||
      sp.max_chars !== 20000 || say.pricing?.currency !== "USD" || say.pricing.per_thousand_chars !== 0.02 ||
      !read.capabilities?.speech_to_text || rec?.min_duration_seconds !== 1 || rec.max_duration_seconds !== 300 ||
      rec.supports_remote_url !== false || read.pricing?.currency !== "USD" ||
      read.pricing.reservation !== "ceil(verified_input_audio_seconds)" || read.pricing.billing_increment_seconds !== 1 ||
      read.pricing.per_second !== 0.00003 || read.pricing.per_minute !== 0.0018) {
    throw new Error("Review weighted speech and transcription reservations against the public audio terms");
  }
  const cases = [];
  function example(name, model, type, fields, source, port, usd, basis = "catalog") {
    const node = { id: "v", type, fields: { model: model.id, ...fields } };
    const nodes = [node], links = [];
    if (source) {
      nodes.unshift({ id: "source", ...source });
      links.push({ id: "wire", from: { node: "source", port: port === "audio" ? port : "text" }, to: { node: "v", port } });
    }
    cases.push({ id: "audio/" + model.id + "#" + name, catalogs: { audio: [model] },
      graph: { nodes, links }, expected: { usd, basis } });
  }

  const mixed = "汉".repeat(9999) + "😀𠀀A";
  const speak = (name, prompt, units, { wired, input } = {}) =>
    example(name, say, "tts", { prompt, ...(input == null ? {} : { extraJson: JSON.stringify({ input }) }) },
      wired == null ? null : { type: "text", fields: { text: wired } }, "prompt", units * 2 / 100000);
  speak("han", "汉", 2);
  speak("astral", "😀𠀀", 3);
  speak("combining", "e\u0301汉", 4);
  speak("trimmed", "  汉  ", 2);
  speak("at-cap", "汉".repeat(10000), 20000);
  speak("past-cap", "汉".repeat(10001), 20002);
  speak("one-scalar", "😀".repeat(20000), 20000);
  speak("wired-past-cap", "A", 20002, { wired: mixed });
  speak("wired-short", mixed, 2, { wired: "汉" });
  speak("override-single", mixed, 2, { input: "hi" });
  speak("override-split", "A", 20002, { input: mixed });
  // The separating space is trimmed from the requests. Charging for the
  // whole prompt would overstate the quote even with the correct weights.
  speak("boundary-space", "汉".repeat(9000) + " " + "汉".repeat(1001), 20002);

  // Probe each TTS row on a long saved prompt, a long incoming wire over
  // a short saved prompt and the reverse. All text is ASCII here so a
  // thousand bytes, code points and UTF-16 units give the same count.
  const voices = Object.entries(models).filter(([, row]) => row.capabilities?.text_to_speech);
  const plain = "x".repeat(1000), text = text => ({ type: "text", fields: { text } });
  if (voices.length !== 54) throw new Error("Review weighted speech and the list of speech models");
  for (const [id, row] of voices) {
    const model = { id, ...row }, p = row.pricing, sp = row.supported_parameters;
    const quote = length => {
      if (p?.currency === "USD") {
        if (id === bytes && p.per_thousand_utf8_bytes === 0.0255 && sp?.max_input_bytes === 12000) {
          return length * 0.0255 / 1000;
        }
        if (id === timed && p.per_second === 0.0025 && p.minimum === 0.0025 && sp?.duration?.default === 5) {
          return 0.0125;
        }
        if (id === tokens && p.unit === "per_million_tokens" && p.usage_source === "provider_task_finished") {
          return null; // usage is first known in the response
        }
        if (![bytes, timed, tokens].includes(id) &&
            Object.keys(p).every(k => ["currency", "per_thousand_chars", "per_generation"].includes(k))) {
          const rate = p.per_thousand_chars ?? 0, fee = p.per_generation ?? 0;
          if (Number.isFinite(rate) && Number.isFinite(fee) && rate >= 0 && fee >= 0 && rate + fee > 0) {
            return fee + length * rate / 1000;
          }
        }
      }
      throw new Error("Review weighted speech and the pricing rule for " + id);
    };
    for (const [name, prompt, wired] of [
      ["saved-text", plain], ["long-wire", "A", plain], ["short-wire", plain, "A"],
    ]) {
      const usd = quote((wired ?? prompt).length);
      example(name, model, "tts", { prompt }, wired ? text(wired) : null, "prompt", usd, usd === null ? null : "catalog");
    }
  }

  // Count UTF-8 independently. Four thousand three-byte characters fill
  // one request exactly. A space at a split is absent from both requests.
  const full = "字".repeat(4000);
  for (const [name, prompt, count, wired] of [
    ["mixed-utf8", "日😀A", 8],
    ["trim-utf8", "  界  ", 3],
    ["at-byte-limit", full, 12000],
    ["past-byte-limit", full + "字", 12003],
    ["wired-bytes", "A", 12004, full + "😀"],
    ["byte-space", "字".repeat(3999) + " " + "字字", 12003],
  ]) {
    example(name, { id: bytes, ...models[bytes] }, "tts", { prompt }, wired ? text(wired) : null, "prompt",
      count * 0.0255 / 1000);
  }
  // A runtime settings wire makes these SDK amounts guesses. Use an
  // override above the default so the SDK's conservative maximum and
  // the pages' forecast of the exact supplied duration match.
  for (const [name, settings, seconds] of [
    ["wired-default", { input: "hello" }, 5], ["wired-duration", { input: "hello", duration: 8 }, 8],
  ]) {
    example(name, { id: timed, ...models[timed] }, "tts", { prompt: "A", extraJson: '{"duration":44}' },
      text(JSON.stringify(settings)), "extraJson", seconds * 0.0025, "guess");
  }

  function recording(model, seconds, usd, basis) {
    // Low sample rates keep even the five-minute edge below 400 kB.
    const rate = seconds >= 300 ? 1000 : 8000;
    const file = silence(seconds, rate);
    example(String(seconds) + "s", model, "transcribe", {},
      { type: "aupload", fields: { audio: file } }, "audio", usd, basis);
    cases.at(-1).recording = { seconds, bytes: 44 + Math.round(seconds * rate), type: "audio/wav" };
  }
  const secondsAndCeilings = [[1, 1], [1.00025, 2], [1.2, 2], [2, 2], [2.9995, 3]];
  for (const [seconds, units, basis] of [...secondsAndCeilings, [300, 300], [300.1, 4 * 76, "guess"]]) {
    recording(read, seconds, units * 3 / 100000, basis);
  }
  for (const id of [...bySecond.keys(), scribe, mai]) {
    const model = { id, ...models[id] }, p = model.pricing;
    if (!model.capabilities?.speech_to_text || p?.currency !== "USD" ||
        (bySecond.has(id) ? p.rounding !== "ceil" || p.billing_increment_seconds !== 1 || p.per_second !== bySecond.get(id)
          : p.rounding !== "proportional" || (id === scribe
            ? p.per_minute !== 0.01 || p.minimum_billable_seconds !== 10 || p.maximum_billable_seconds !== 3600
            : p.per_second !== 1 / 36000 || p.minimum_billable_seconds !== 0))) {
      throw new Error("Review weighted speech and transcription rounding for " + id);
    }
    if (bySecond.has(id)) {
      for (const [seconds, billed] of [...secondsAndCeilings, [60.25, 61]]) {
        recording(model, seconds, billed * bySecond.get(id));
      }
    } else if (id === scribe) {
      for (const [seconds, billed] of [[1, 10], [9.99975, 10], [10, 10], [10.00025, 10.00025], [60, 60], [60.25, 60.25]]) {
        recording(model, seconds, billed / 6000);
      }
    } else {
      for (const seconds of [1, 1.00025, 1.2, 2, 2.9995, 60.25]) recording(model, seconds, seconds / 36000);
    }
  }
  const inventory = { models: Object.keys(models).sort(), terms: caseDigest(models),
    probes: Object.fromEntries(cases.map(({ id, graph, expected }) => [id, caseDigest({ graph, expected })])) };
  return { cases, inventory };
}
