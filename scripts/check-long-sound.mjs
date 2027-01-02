#!/usr/bin/env node
/**
 * Long recordings into Transcribe: what is too large or too long for one request goes in parts, cut where it is quiet, as Opus where the
 * model was tried with it and else as WAV. The texts and times come back in one piece. A text that is too long for a Speech model goes in
 * parts too, and the sounds are joined. A part that is paid for is never bought twice.
 * Runs the real editor and the real player in Chrome with made-up sound and canned replies. Skipped without a browser. No key, no request
 * leaves this computer.
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as tools from "../vendor/media-tools/media-tools.mjs";
import { chrome, withPage } from "./lib/chrome-page.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ long-sound: " + m); } };

// ---- quiet places, and what is paid for ------------------------------------------------
{
  const loud = (n, from, to) => Float32Array.from({ length: n }, (_, i) => i >= from && i < to ? 0 : i % 2 ? .3 : -.3);
  const at = (from, to) => tools.quietPlace(loud(16000, from, to), 16000);
  ok(at(3200, 9600) >= 3200 && at(3200, 9600) <= 9600, "a cut goes to the quiet place");
  ok(tools.quietPlace(new Float32Array(16000), 16000) === 8000, "and to the middle when all of it is quiet");
  const kept = new Map(), log = []; let broken = true, stop = new AbortController();
  const go = (signal) => tools.inParts({ kept, key: "k", count: 3, signal, send: async (i) => { log.push(i); await 0; if (i === 1 && broken) throw new Error("HTTP 500"); return i; }, finish: (all) => all.join("") }).catch((e) => e.message);
  const said = [await go()]; broken = false; said.push(await go(), await go());
  ok(/HTTP 500 Part 2 of 3 failed/.test(said[0]) && said[1] === "012" && log.join("") === "01" + "12" + "012", `a failed part is sent again and the paid one is not (${said}, ${log})`);
  log.length = 0; let answer; const wait = new Promise((r) => { answer = r; });
  const slow = (signal) => tools.inParts({ kept, key: "s", count: 2, signal, send: async (i) => { log.push(i); if (!i) await wait; return i; }, finish: (all) => all.join("") }).catch((e) => e.name);
  const first = slow(stop.signal); stop.abort(); const second = slow(); answer();
  ok(await first === "AbortError" && await second === "01" && log.join("") === "01", `Stop keeps the answer that is on its way (${log})`);
  // An MP3 that says how much silence its encoder added is as long as its sound, and one that doesn't is as long as its frames.
  const said110 = tools.longSound(taggedMp3(110).buffer), bare = tools.longSound(taggedMp3(110).slice(1044).buffer), frame = 1152 / 44100, late = (said110.part(60, 1).offset - bare.part(60, 1).offset + frame) % frame;
  ok(said110.seconds === 110 && Math.abs(bare.seconds - 4212 * 1152 / 44100) < 1e-6 && Math.abs(late - 1105 / 44100) < 1e-6, `the silence of an encoder is left out where the file tells it (${said110.seconds}, ${bare.seconds}, ${late})`);
}

// A saved workflow can still run when the catalog is missing. Both senders must keep the exact model's rules.
let asrBlock;
for (const page of ["index.html", "play.html"]) {
  const src = readFileSync(new URL("../" + page, import.meta.url), "utf8"), id = "qwen-audio-4-asr";
  const block = src.slice(src.lastIndexOf('const QWEN_ASR = "'), src.lastIndexOf("const transcriptWords = "));
  const lines = block.split("\n").map(line => line.trim()).join("\n").trim();
  if (asrBlock) ok(lines === asrBlock, "the editor and player use the same transcription rules and upload planner");
  asrBlock = lines;
  const run = vm.runInNewContext(block + "\n({ transcriptRequest, transcriptAcceptsLink, transcriptParts, transcribeInParts, transcriptForm, transcriptUsd })",
    { t: s => s, loadMediaTools: async () => tools, Blob, FormData });
  const price = { per_second: 0.00003, per_minute: 0.0018, reservation: "ceil(verified_input_audio_seconds)" };
  const refuses = (language, output, message) => { try { run.transcriptRequest(id, language, output); } catch (e) { return e.message.includes(message); } };
  ok(!run.transcriptAcceptsLink(id) && run.transcriptAcceptsLink("whisper-1"), page + " keeps Qwen upload-only without a model list");
  ok(["", " ", " AuTO "].every(lang => run.transcriptRequest(id, lang).language === "auto") && refuses("en", "text", "automatically"), page + " canonicalizes only automatic language detection");
  for (const output of ["times", "srt", "speakers"]) ok(refuses("auto", output, "Choose Text"), page + " rejects Qwen " + output);
  const parts = run.transcriptParts(id, null, "audio/wav", 301044, 301);
  ok(!run.transcriptParts(id, null, "audio/wav", 300044, 300) && parts.count === 4 && !parts.ogg, page + " counts the seconds even in a small file");
  const tighter = { max_request_body_mb: .25, min_duration_seconds: 3 };
  ok(run.transcriptParts(id, tighter, "audio/wav", 320044, 10).count === 2, page + " observes a smaller multipart limit");
  const short = new Blob([longFile(2)], { type: "audio/wav" });
  const error = await run.transcribeInParts(short, id, tighter, {}, null, {}).then(() => "", e => e.message);
  ok(/at least 3 seconds/.test(error), page + " observes a higher minimum duration");
  const full = new Blob([longFile(300, 4000)], { type: "application/octet-stream" });
  const direct = await run.transcribeInParts(full, id, null, {}, null, {});
  const form = run.transcriptForm(full, run.transcriptRequest(id, ""));
  ok(!direct && form.get("file").type === "audio/wav" && form.get("file").size === full.size && !form.has("file_url"), page + " uploads five minutes of PCM without trusting the MIME label");
  ok(run.transcriptUsd(price, 301, parts.count) === 304 * price.per_second && run.transcriptUsd(price, 1.01) === 2 * price.per_second, page + " reserves whole seconds per part");
  const proportional = { per_minute:60, rounding:"proportional", minimum_billable_seconds:10, maximum_billable_seconds:180 };
  ok(run.transcriptUsd(proportional, 1.2) === 10 && run.transcriptUsd(proportional, 60.25) === 60.25 &&
    run.transcriptUsd(proportional, 181) === 180, page + " respects both proportional price bounds");
  ok(run.transcriptUsd(proportional, 1.2, 1, true) === 1.2 &&
    run.transcriptUsd({ per_minute:60, reservation:price.reservation }, 1.2) === 2, page + " uses reported seconds and handles a per-minute reservation");
  ok(run.transcriptUsd(price, 1.01, 1, true) === 1.01 * price.per_second && run.transcriptUsd({ per_minute: 60 }, 1.01) === 1.01, page + " preserves charged durations and other pricing");
}

if (!chrome) console.log("⊘ long-sound: no Chrome, so only the arithmetic was checked");
else await withPage(stub, browser, { "https://media.example.test/long.wav": { body: longFile(), headers: { "Access-Control-Allow-Origin": "*" } } });
console.log(failed ? `✗ check-long-sound: ${failed} failed` : `✓ check-long-sound: ${passed} checks`);
process.exit(failed ? 1 : 0);

// An MP3 of silence at 320 kbps that plays exactly so many seconds. Its first frame tells what the encoder added around them.
function taggedMp3(seconds) {
  const sound = seconds * 44100, count = Math.ceil((sound + 1105) / 1152), out = new Uint8Array((count + 1) * 1044), after = count * 1152 - sound - 576;
  for (let i = 0; i <= count; i++) out.set([0xff, 0xfb, 0xe0, 0xc4], i * 1044);
  out.set([73, 110, 102, 111, 0, 0, 0, 1, 0, 0, count >> 8, count & 255, 76, 65, 77, 69], 21);   // "Info", the number of frames, "LAME"
  out.set([576 >> 4, (576 & 15) << 4 | after >> 8, after & 255], 21 + 12 + 21);
  return out;
}
// By default, 130 seconds of 16 kHz mono WAV: over the 3.5 MB of one upload.
function longFile(seconds = 130, rate = 16000) {
  const b = Buffer.alloc(44 + seconds * rate * 2); b.write("RIFF"); b.writeUInt32LE(b.length - 8, 4); b.write("WAVEfmt ", 8); [[16, 16], [rate * 2, 28], [rate, 24]].forEach(([v, at]) => b.writeUInt32LE(v, at)); [[1, 20], [1, 22], [2, 32], [16, 34]].forEach(([v, at]) => b.writeUInt16LE(v, at)); b.write("data", 36); b.writeUInt32LE(b.length - 44, 40);
  return b;
}
// Runs in every page first: made-up sound, canned replies, and a note of every request that would have left this computer.
function stub() {
  const noList = location.search === "?no-audio-list";
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "offline-key"); localStorage.setItem("njs_engine", "0");
  const model = (id, category, params, pricing) => ({ id, name: id, object: "model", category, capabilities: category === "audio_stt" ? { speech_to_text: true } : { text_to_speech: true }, architecture: { modality: category === "audio_stt" ? "audio->text" : "text->audio" }, pricing: { currency: "USD", ...pricing }, supported_parameters: params });
  const hears = (id, params = {}) => model(id, "audio_stt", params, { per_minute: 0.6 });
  const talkers = hears("t/talkers", { response_formats: ["json", "verbose_json"], timestamp_granularities: ["word"] }); talkers.capabilities.diarization = true;
  const audio = [hears("t/wav"), talkers, hears("t/short", { max_duration_seconds: 3.3 }), hears("t/job"), hears("t/timed", { response_formats: ["json", "verbose_json"], timestamp_granularities: ["segment"] }),
    hears("nvidia/parakeet-tdt-0.6b-v3"), hears("qwen/qwen3-asr-0.6b", { max_duration_seconds: 50, supported_formats: ["MP3", "WAV", "FLAC", "OGG"] }), hears("meta/muse-voice-transcribe-1.0", { max_duration_seconds: 720, supported_formats: ["WAV"] }),
    ...["wav", "mp3", "mixed", "link", "later", "broken", "voice-design"].map((id) => model("say/" + id, "audio_tts", { max_chars: 40, voices: ["amy", "bob"] }, { per_generation: 1, per_thousand_chars: 100 }))];
  // The relevant parameters of the NanoGPT audio row on 2027-01-02.
  audio.push(model("qwen-audio-4-asr", "audio_stt", { min_duration_seconds: 1, max_duration_seconds: 300, max_file_size_mb: 4, max_request_body_mb: 4,
    supports_remote_url: false, supported_formats: ["WAV"], supported_languages: ["auto"], response_formats: ["json"], timestamp_granularities: [] },
    { per_minute: 0.0018, per_second: 0.00003, reservation: "ceil(verified_input_audio_seconds)" }));
  const real = window.real = window.fetch, json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
  const samples = async (blob) => (await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer()));
  const loud = (x, from, to) => { let most = 0; for (let i = Math.max(0, from); i < Math.min(to, x.length); i++) most = Math.max(most, Math.abs(x[i])); return most; };
  window.sends = []; window.broken = {}; window.hold = null; let jobs = 0;
  window.fetch = async (input, opt = {}) => {
    const u = new URL(String(input.url || input), location.href);
    if (u.origin === location.origin || u.protocol === "blob:") return real(input, opt);
    if (u.protocol === "data:") throw new TypeError("Refused by the site’s policy");
    if (u.href === "https://media.example.test/long.wav") return real(input, opt);
    if (u.hostname === "media.example.test") return new Response(Uint8Array.from(atob(P.brief.split(",")[1]), (c) => c.charCodeAt(0)), { headers: { "Content-Type": "audio/wav" } });
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Failed to fetch");
    if (u.pathname === "/api/tts/status") { const runId = u.searchParams.get("runId"); sends.push({ status: runId }); return broken[runId]-- > 0 ? json({ error: "not now" }, 401) : json({ status: "completed", audioUrl: "https://media.example.test/" + runId + ".wav" }); }
    if ((opt.method || "GET") === "GET") return json({ data: !noList && u.pathname === "/api/v1/audio-models" ? audio : [] });
    if (u.pathname === "/api/transcribe/status") { const { runId } = JSON.parse(opt.body); sends.push({ status: runId }); return broken[runId]-- > 0 ? json({ error: "not now" }, 401) : json({ status: "completed", transcription: "job " + runId, metadata: { chargedDuration: 1 } }); }
    if (u.pathname === "/api/v1/audio/speech") {
      const body = JSON.parse(opt.body), nth = sends.filter((s) => s.model === body.model && !s.failed).length + 1, note = { ...body }; sends.push(note);
      if (broken[body.model] === nth) { broken[body.model] = 0; note.failed = true; return json({ error: { message: "part refused" } }, 503); }
      if (/link/.test(body.model)) return json({ url: "https://far.example.test/" + nth + ".mp3", cost: 0 });
      if (/later/.test(body.model)) { const runId = "v" + ++jobs; if (nth === 2) broken[runId] = 1; return json({ status: "pending", runId, cost: 0 }, 202); }
      return /mp3/.test(body.model) || /mixed/.test(body.model) && nth === 1 ? real("/demo-narration.mp3") : new Response(await (await real(URL.createObjectURL(new Blob([Uint8Array.from(atob(P.brief.split(",")[1]), (c) => c.charCodeAt(0))])))).arrayBuffer(), { headers: { "Content-Type": "audio/wav" } });
    }
    if (!/transcriptions$/.test(u.pathname)) return json({});
    if (typeof opt.body === "string") { sends.push(JSON.parse(opt.body)); return json({ error: { message: "could not open the link" } }, 400); }
    if (opt.body.get("model") === "qwen-audio-4-asr") {
      const { file, ...body } = Object.fromEntries(opt.body), h = new DataView(await file.slice(0, 44).arrayBuffer());
      const seconds = h.getUint32(40, true) / h.getUint32(28, true);
      // Compare samples throughout each low-rate part with the original changing tone and silent gaps in talk().
      let match;
      if (seconds > 10) {
        const from = sends.filter(x => x.seconds > 10).reduce((sum, x) => sum + x.seconds, 0), got = new Int16Array(await file.arrayBuffer(), 44);
        let ab = 0, aa = 0, bb = 0;
        for (let i = 0; i < got.length; i += 157) {
          const at = (from + i / 16000) * 600, want = at >= 600 && at < 300 * 600 && at % 600 < 360 ? 9000 * Math.sin(at * (.1 + .002 * Math.floor(at / 600))) : 0;
          ab += got[i] * want; aa += got[i] ** 2; bb += want ** 2;
        }
        match = ab / Math.sqrt(aa * bb);
      }
      sends.push({ ...body, type: file.type, name: file.name, pcm: h.getUint16(20, true), rate: h.getUint32(24, true), seconds, bytes: file.size, match,
        bodyBytes: (await new Response(opt.body).arrayBuffer()).byteLength });
      return json({ text: "ok", duration: seconds });
    }
    const { file, ...body } = Object.fromEntries(opt.body), sound = await samples(file), x = sound.getChannelData(0), note = { ...body, name: file.name, type: file.type, bytes: file.size, seconds: sound.duration, mono: sound.numberOfChannels === 1, edge: Math.max(loud(x, 0, 160), loud(x, x.length - 160, x.length)), heard: loud(x, 0, x.length) };
    const nth = sends.filter((s) => s.language === body.language && !s.failed).length + 1; sends.push(note);
    if (window.hold) await window.hold;
    if (broken[body.language] === nth) { broken[body.language] = 0; note.failed = true; return json({ error: { message: "part refused" } }, 503); }
    if (body.model === "t/job") { const run_id = "j" + ++jobs; if (nth === 2) broken[run_id] = 1; return json({ status: "pending", run_id }, 202); }
    if (body.model === "t/talkers" && nth === 2) return json({ duration: sound.duration });   // nobody speaks in the second part
    if (body.model === "t/talkers") return json({ text: "Hi.", duration: sound.duration, segments: [{ start: 0, end: 1, text: "Hi.", speaker: "a" }] });
    return json({ text: `text ${nth}.`, duration: sound.duration, ...(body.response_format ? { segments: [{ start: 0.5, end: 1, text: ` begins ${nth}` }, { start: sound.duration - 1, end: sound.duration, text: ` ends ${nth}` }] } : {}) });
  };
  const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms >= 900 && ms <= 6000 ? 20 : ms, ...a);   // no waiting between status checks
  // Somebody talking: a tone for six tenths of every second, then nothing. The first and the last second have no tone.
  window.talk = (secs, rate) => {
    const b = new Uint8Array(44 + secs * rate * 2), v = new DataView(b.buffer), str = (o, t) => [...t].forEach((c, i) => b[o + i] = c.charCodeAt(0));
    str(0, "RIFF"); v.setUint32(4, b.length - 8, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, b.length - 44, true);
    for (let i = rate; i < (secs - 1) * rate; i++) if (i % rate < rate * .6) v.setInt16(44 + i * 2, 9000 * Math.sin(i * (.1 + .002 * Math.floor(i / rate))), true);
    let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    return "data:audio/wav;base64," + btoa(s);
  };
  window.dataUrl = (blob) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
  window.sounds = async () => {
    const mp3 = await (await real("/demo-narration.mp3")).blob();
    // Measure the current demo independently of the engine. The late trim
    // needs at least 1,020 seconds, even with a short narration.
    const seconds = (await samples(mp3)).duration;
    const long = new Blob(Array(Math.ceil(1025 / seconds)).fill(mp3), { type: "audio/mpeg" });
    window.P = { talk: talk(130, 16000), brief: talk(5, 16000), mp3: await dataUrl(new Blob([mp3], { type: "audio/mpeg" })), hour: await dataUrl(long) };
    return seconds;
  };
  window.graphOf = (cases) => {
    const nodes = Object.keys(P).map((id, i) => ({ id, type: "aupload", x: 0, y: 400 * i, fields: { audio: P[id] } })), links = [];
    cases.forEach(([id, type, fields, from], i) => {
      nodes.push({ id, type, x: 900, y: 500 * i, fields }); if (from) links.push({ id: "l_" + id, from: { node: from, port: "audio" }, to: { node: id, port: "audio" } });
    });
    return { v: 1, nodes, links };
  };
}

async function browser({ run, open, until }) {
  // Before either surface can cache a model list, exercise the same graph, including a language wire.
  for (const [where, path, ready] of [["player", "/play.html", "!!window.NoodleApp?.runGraph"], ["editor", "/", "typeof catalogs !== 'undefined' && !!loadNjsEngine()"]]) {
    await open(path + "?no-audio-list", ready);
    await run("window.P = { brief:talk(5,16000) }, 0");
    await qwenAsr(run, where + " without a model list");
  }
  const TEXT = "This is the first sentence. This is the second one. And here is the third, the last.", PARTS = ["This is the first sentence.", "This is the second one.", "And here is the third, the last."];
  const hear = (id, model, from = "talk", more = {}) => [id, "transcribe", { model, language: id, ...more }, from];
  const CASES = [
    hear("wav", "t/wav"), hear("ogg", "qwen/qwen3-asr-0.6b"), hear("srt", "t/timed", "talk", { output: "srt" }), hear("broken", "t/wav"), hear("jobs", "t/job"), hear("silent", "t/talkers", "talk", { output: "speakers" }),
    hear("short", "t/short"), hear("small", "t/wav", "brief"), hear("kind", "meta/muse-voice-transcribe-1.0", "mp3"),
    ["cut", "trim", { start: 1000, length: 20 }, "hour"], hear("late", "t/wav", "cut"), ["most", "trim", { start: 0, length: 120 }, "hour"], hear("cutlong", "t/wav", "most"),
    ...["wav", "mp3", "mixed", "link", "later", "broken", "voice-design"].map((id) => ["say" + id, "tts", { model: "say/" + id, voice: "bob", prompt: TEXT }]),
    ["saybook", "tts", { model: "say/wav", voice: "amy", prompt: "A sentence of thirty letters. ".repeat(41) }], ["sayshort", "tts", { model: "say/wav", voice: "amy", prompt: "Short enough." }],
  ];
  const ids = JSON.stringify(CASES.map((c) => c[0]));
  const check = (where, round, sends, view) => {
    const of = (id) => sends.filter((s) => s.language === id), say = (id) => ` (${where}, run ${round}: ${JSON.stringify(of(id))} ${JSON.stringify(view[id])})`;
    const whole = (id, count, seconds, type) => { const list = of(id); ok(list.length === count && Math.abs(list.reduce((sum, s) => sum + s.seconds, 0) - seconds) < .05 && list.every((s) => s.type === type && s.mono && s.edge < .01 && s.heard > .1 && s.bytes < 3.5 * 1024 * 1024), `${id}: ${count} parts of ${seconds} seconds as ${type}, cut in silence` + say(id)); };
    whole("wav", 2, 130, "audio/wav"); ok(view.wav.text === "text 1. text 2.", "the texts are joined" + say("wav"));
    whole("ogg", 3, 130, "audio/ogg"); ok(of("ogg").every((s) => s.name === "audio.ogg" && s.bytes < 4000 * s.seconds && s.seconds <= 50), "Opus is small, has its ending and keeps to the model's limit" + say("ogg"));
    const srt = view.srt.text?.split("\n\n") || [], half = of("srt")[0]?.seconds || 0, stamp = (s) => `00:0${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, "0").replace(".", ",")}`;
    ok(srt.length === 4 && srt[0].startsWith("1\n00:00:00,500 --> ") && srt[2] === `3\n${stamp(half + .5)} --> ${stamp(half + 1)}\nbegins 2` && srt[3].includes("--> 00:02:10,000"), `the times go on over the parts (${half})` + say("srt"));
    // The second part is refused in the odd runs. The next run sends that part only.
    const odd = round % 2 === 1;
    ok(odd ? of("broken").length === 2 && /Part 2 of 2 failed/.test(view.broken.error) : of("broken").length === 1 && of("broken")[0].seconds < 70 && /^text \d\. text \d\.$/.test(view.broken.text), "a paid part is not sent again" + say("broken"));
    ok(odd ? of("jobs").length === 2 && /won’t pay twice/.test(view.jobs.error) : of("jobs").length === 0 && /^job j\d+ job j\d+$/.test(view.jobs.text), "an accepted job of a part is asked for again, not sent again" + say("jobs"));
    ok(of("silent").length === 2 && /^\[Part 1, from 0:00\]\nSpeaker 1: Hi\.\n\n\[Part 2, from 1:0\d\]\n$/.test(view.silent.text), "a part without any words costs the others nothing" + say("silent"));
    ok(!of("short").length && /too long for this model: 3 minutes, and at most 1 /.test(view.short.error), "too many parts: nothing is sent" + say("short"));
    ok(of("small").length === 1 && of("small")[0].bytes === 160044 && view.small.text === "text 1.", "a short clip goes as it is" + say("small"));
    ok(of("kind").length === 1 && of("kind")[0].type === "audio/wav" && of("kind")[0].name === "audio.wav" && view.kind.text === "text 1.", "a model that takes only WAV gets WAV" + say("kind"));
    ok(Math.abs(view.cut.seconds - 20) < .01 && view.cut.heard > .02 && of("late").length === 1 && Math.abs(of("late")[0].seconds - 20) < .01, "Trim audio cuts out of a long file" + say("late"));
    ok(Math.abs(view.most.seconds - 120) < .01 && of("cutlong").length === 2 && Math.abs(of("cutlong")[0].seconds + of("cutlong")[1].seconds - 120) < .05, "a cut that is too long for one request goes in parts" + say("cutlong"));
    // Speech: one request for each part, with the same voice, and one sound.
    const said = (id) => sends.filter((s) => s.model === "say/" + id && s.voice === "bob"), told = (id) => ` (${where}, run ${round}: ${JSON.stringify(said(id))} ${JSON.stringify(view["say" + id])})`;
    const spoken = (id, seconds) => ok(JSON.stringify(said(id).map((s) => s.input)) === JSON.stringify(PARTS) && Math.abs(view["say" + id].seconds - seconds) < .2 && view["say" + id].heard > .1, `Speech, ${id}: three parts, ${seconds} seconds in all` + told(id));
    ok(odd ? said("broken").length === 2 && /Part 2 of 3 failed/.test(view.saybroken.error) : said("broken").map((s) => s.input).join("|") === PARTS.slice(1).join("|") && Math.abs(view.saybroken.seconds - 15) < .1, "a part that is paid for is not bought again" + told("broken"));
    spoken("wav", 15); spoken("mp3", 3 * tale); spoken("mixed", tale + 10);
    ok(said("link").length === 1 && view.saylink.audio === "https://far.example.test/1.mp3" && (where === "player" || /only the first 27 of 84 characters/.test(view.saylink.notes)), "sounds that can’t be read here are not joined, and no more of them are bought" + told("link"));
    ok(odd ? said("later").length === 2 && /HTTP 401.*Part 2 of 3 failed/.test(view.saylater.error) : said("later").length === 1 && Math.abs(view.saylater.seconds - 15) < .1, "a job that was accepted is asked for again" + told("later"));
    ok(said("voice-design").length === 1 && said("voice-design")[0].input === "This is the first sentence. This is the", "a model that makes up a voice gets one request" + told("voice-design"));
    ok(!sends.some((s) => /thirty/.test(s.input)) && /too long for this model: 1229 characters, and at most about 1199 /.test(view.saybook.error) && sends.filter((s) => s.input === "Short enough.").length === 1, "too many parts: nothing is sent" + JSON.stringify(view.saybook));
  };
  const facts = `async (out, error, notes) => { const o = { text: out.text, error, notes: notes || "" }; if (/^https/.test(out.audio)) o.audio = out.audio; else if (out.audio) { const s = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await (await real(out.audio)).arrayBuffer()), x = s.getChannelData(0); o.seconds = s.duration; o.heard = 0; for (const v of x) if (v > o.heard) o.heard = v; } return o; }`;
  const rounds = async (where, start, look) => {
    for (let round = 1; round <= 4; round++) {
      if (round === 3) { await until("!!window.NanoodleEngine"); await run(`localStorage.removeItem("njs_engine")`); }
      if (round % 2) await run(`broken.broken = broken["say/broken"] = 2, 0`);
      await run(start);
      check(where, round, JSON.parse(await run("JSON.stringify(sends.splice(0))")), JSON.parse(await run(look)));
    }
  };

  // ---- a piece of a file is the same sound as in the whole file
  await open("/play.html", "!!window.NoodleApp?.runGraph && !!window.NanoodleEngine");
  const tale = await run("sounds()");
  const slices = await run(`(async () => {
    const M = await import("/vendor/media-tools/media-tools.mjs"), mp4 = NanoodleEngine.MP4CAT, out = [];
    for (const [file, at] of [["/demo-narration.mp3", 11.3], ["/examples/gallery/local-edits/seasons.mp4", 7.7], [URL.createObjectURL(new Blob([NanoodleEngine.dataUrlBytes(P.talk).bytes])), 63.21]]) {
      const bytes = await (await fetch(file)).arrayBuffer(), long = M.longSound(bytes.slice(0), mp4), whole = (await new OfflineAudioContext(1, 1, 16000).decodeAudioData(bytes.slice(0)));
      const mono = whole.numberOfChannels === 1 ? whole.getChannelData(0) : whole.getChannelData(0).map((v, i) => (v + whole.getChannelData(1)[i]) / 2);
      const cut = new Int16Array(await (await M.cutLongSound(long, at, 2, 16000, 1)).arrayBuffer(), 44); let best = 0;
      for (let lag = -16; lag <= 16; lag++) {   // a thousandth of a second: an encoder's own silence would be 25 of them
         let ab = 0, aa = 0, bb = 0; for (let i = 0; i < 32000; i += 4) { const a = cut[i] / 32768, b = mono[Math.round(at * 16000) + i + lag] || 0; ab += a * b; aa += a * a; bb += b * b; } best = Math.max(best, ab / Math.sqrt(aa * bb)); }
      out.push([Math.abs(long.seconds - whole.duration) < .1, cut.length, +best.toFixed(3)]);
    }
    const open = (u8) => { try { return M.longSound(u8.buffer, mp4); } catch (e) { return e.message; } };
    const film = new Uint8Array(3.1e7); film.set([0x1a, 0x45, 0xdf, 0xa3]); film.set(new TextEncoder().encode("V_VP9"), 300);   // a recording of the screen has no length either
    return [out, open(new Uint8Array(3.1e7)), open(film)];
  })()`);
  ok(slices[0].every(([same, length, like]) => same && length === 32000 && like > .98), `a piece of an MP3, an MP4 and a WAV sounds like the whole file (${JSON.stringify(slices[0])})`);
  ok(/too long to open in this format/.test(slices[1]) && slices[2] === null, `an unknown format that is too long is refused, but not a large video (${slices.slice(1)})`);

  // ---- the player
  await qwenAsr(run, "player");
  await run(`window.facts = ${facts}, window.app = NoodleApp.materialize(graphOf(${JSON.stringify(CASES)})), 0`);
  await rounds("player", `window.seen = {}, NoodleApp.runGraph(app, { onStatus: (id, status, message) => { if (status === "error") seen[id] = message; } }).then(() => 0)`,
    `Promise.all(${ids}.map(async (id) => [id, await facts(app.byId(id).out || {}, seen[id] || "")])).then((v) => JSON.stringify(Object.fromEntries(v)))`);

  // Two runs at the same time are two takes, so each buys its own parts.
  const takes = await run(`(async () => { sends.length = 0; const two = [0, 1].map(() => NoodleApp.materialize(graphOf(${JSON.stringify(CASES.filter(([id]) => id === "saywav"))})));
    await Promise.all(two.map((app, lane) => NoodleApp.runGraph(app, { lane }))); return [sends.splice(0).length, new Set(two.map((app) => app.byId("saywav").out.audio)).size].join(); })()`);
  ok(takes === "6,2", `two runs of one app send all parts twice (${takes})`);

  // ---- the editor
  await open("/", "typeof catalogs !== 'undefined' && !!catalogs.audio?.length && !!loadNjsEngine()"); await run("sounds()");
  await qwenAsr(run, "editor");
  await until('!!soundFacts(byId("long_in").fields.audio, refreshRunEstimate)');
  const forecast = await run('workflowCost([byId("long")])');
  ok(forecast.more === 3 && forecast.estimate && !forecast.exact && Math.abs(forecast.usd - 304 * .00003) < 1e-9,
    "the four quiet cuts reserve whole seconds per request and stay an estimate: " + JSON.stringify(forecast));
  await run(`window.facts = ${facts}, applyGraphData(graphOf(${JSON.stringify(CASES)})), 0`);
  // Before the run: the parts and the price on the card, and the requests in the estimate.
  await until(`/3 parts/.test(byId("ogg").el.querySelector(".partnote")?.textContent) && /parts/.test(byId("cutlong").el.querySelector(".partnote")?.textContent)`, 20000);
  const notes = JSON.parse(await run(`JSON.stringify(Object.fromEntries(${ids}.map((id) => [id, byId(id).el.querySelector(".partnote")?.textContent || ""])))`));
  ok(notes.ogg === "This recording goes in 3 parts, one paid request each. All together: ~$1.30." && /2 parts/.test(notes.wav) && /in 2 parts.*~\$1\.20\.$/.test(notes.cutlong) && /too long/.test(notes.short) && !notes.small && !notes.kind && !notes.late, "the card tells the parts and the price: " + JSON.stringify(notes));
  const book = JSON.parse(await run(`JSON.stringify(["saywav", "saybook", "sayshort", "sayvoice-design"].map((id) => [byId(id).el.querySelector(".partnote")?.textContent || "", nodeUnitUsd(byId(id)).toFixed(2)]))`));
  ok(book[0].join() === "This text goes in 3 parts, one paid request each. All together: ~$11.20.,11.20" && /too long for this model/.test(book[1][0]) && !book[2][0] && !book[3][0], "the card tells how many requests a text takes, and what they cost: " + JSON.stringify(book));
  const usd = await run(`["ogg", "small", "late"].map((id) => nodeUnitUsd(byId(id)).toFixed(3)).join()`);
  ok(usd === "1.300,0.050,0.200", `the price goes by the length of the recording (${usd})`);
  await rounds("editor", `runGroup(${ids}, undefined, true).then(() => 0)`,
    `Promise.all(${ids}.map(async (id) => { const n = byId(id), done = n.el.dataset.status === "done"; return [id, await facts(done ? n.out : {}, done ? "" : n.el.querySelector(".err")?.textContent || "", [...n.el.querySelectorAll(".result .fhint")].map((x) => x.textContent).join(" "))]; })).then((v) => JSON.stringify(Object.fromEntries(v)))`);

  // ---- Stop while the second part is on its way: its answer is kept, and the next run sends what is left
  await run(`(async () => { sends.length = 0; let go; window.hold = null; const run = runGroup(["ogg"], undefined, true); while (sends.length < 1) await new Promise((r) => setTimeout(r, 5)); window.hold = new Promise((r) => { go = r; }); while (sends.length < 2) await new Promise((r) => setTimeout(r, 5)); stopNodeRun("ogg"); await run; go(); window.hold = null; })()`);
  const stopped = await run(`sends.length`); await run(`runGroup(["ogg"]).then(() => 0)`);
  const after = JSON.parse(await run(`JSON.stringify([sends.length, sends.reduce((sum, s) => sum + s.seconds, 0), byId("ogg").out.text])`));
  ok(stopped === 2 && after[0] === 3 && Math.abs(after[1] - 130) < .05 && after[2] === "text 1. text 2. text 3.", `Stop loses no part (${stopped}, ${after})`);
  // ---- what the cards of a fresh page say before any sound was looked at
  const wire = (a, out, b, to) => ({ id: "l_" + a + b, from: { node: a, port: out }, to: { node: b, port: to } }), step = (id, type, fields) => ({ id, type, x: 0, y: 0, fields });
  const fresh = async (nodes, links) => { await open("/", "typeof catalogs !== 'undefined' && !!catalogs.audio?.length && !!loadNjsEngine()"); await run(`applyGraphData(${JSON.stringify({ v: 1, nodes, links })}), refreshRunEstimate(), 0`); };
  const noted = (id) => run(`byId("${id}").el.querySelector(".partnote")?.textContent || ""`), more = () => run(`(({ more, perhaps }) => more + "+" + perhaps)(workflowCost())`);
  await fresh([step("cut", "extractaudio", { start: 0, length: 300 }), step("ogg", "transcribe", { model: "nvidia/parakeet-tdt-0.6b-v3" })], [wire("cut", "audio", "ogg", "audio")]);
  await until("OPUS_WORKS !== null", 20000);
  ok(await noted("ogg") === "" && await more() === "0+0", "300 seconds go in one Opus file, and the card knows that before a sound was looked at: " + await noted("ogg"));
  // The length of a whole video's sound is read from the video. A link goes out in one request, or in parts if NanoGPT can't open it.
  await fresh([step("video", "vupload", { video: "" }), step("cut", "extractaudio", { start: 1, length: "" }), step("whole", "transcribe", { model: "t/wav" }), step("song", "aupload", { url: "https://media.example.test/long.wav" }), step("linked", "transcribe", { model: "t/wav", language: "linked" })],
    [wire("video", "video", "cut", "video"), wire("cut", "audio", "whole", "audio"), wire("song", "audio", "linked", "audio")]);
  await run(`(async () => { byId("video").fields.video = URL.createObjectURL(await (await real("/examples/gallery/local-edits/seasons.mp4")).blob()); byId("song").el.querySelector("[data-showlink]").click(); refreshRunEstimate(); })()`);
  await until(`/parts/.test(byId("linked").el.querySelector(".partnote")?.textContent) && nodeUnitUsd(byId("whole")) < .2`, 20000);
  const usd14 = await run(`nodeUnitUsd(byId("whole")).toFixed(2)`);
  ok(usd14 === "0.14", `the price goes by the 14 seconds that are left of the video (${usd14})`);
  ok(await noted("linked") === "NanoGPT opens this link itself, in one request. If it can’t, the recording goes in up to 2 parts, one paid request each. All together: ~$1.30." && await more() === "0+1" && /up to 3 requests/.test(await run(`$("runest").textContent`)), `a link says what happens if it can't be opened: ${await noted("linked")} ${await more()} ${await run(`$("runest").textContent`)}`);
  await run(`sends.length = 0, runGroup(["linked"]).then(() => 0)`);
  const tried = JSON.parse(await run(`JSON.stringify(sends.map((s) => s.file_url || Math.round(s.seconds)))`));
  ok(tried.length === 3 && tried[0] === "https://media.example.test/long.wav" && tried[1] + tried[2] === 130, `and then that happens (${tried})`);
  // A cut is priced for the seconds the run makes: 130 seconds in all, a length or start below zero, and one that comes over a wire.
  const CUTS = [["minus", { length: -1 }, 30], ["early", { start: -3, length: 200 }, 130], ["fifty", { length: "50" }, 50], ["wired", { length: 30, say: "50" }, 50], ["tail", { start: 0, length: 200, say: "120", at: "start" }, 10]];
  const cuts = CUTS.map(([id, { say, at = "length", ...fields }]) => [[step(id, "trim", { start: 0, ...fields }), step("hear_" + id, "transcribe", { model: "t/wav" }), ...(say ? [step("say_" + id, "text", { text: say })] : [])],
    [wire("long", "audio", id, "audio"), wire(id, "audio", "hear_" + id, "audio"), ...(say ? [wire("say_" + id, "text", id, at)] : [])]]);
  const LONG = [step("long", "aupload", { audio: "" })], all = (i) => cuts.flatMap((c) => c[i]), names = JSON.stringify(CUTS.map(([id]) => id));
  await fresh([...LONG, ...all(0)], all(1));
  await run(`byId("long").fields.audio = talk(130, 16000), refreshRunEstimate(), 0`); await until(`soundFacts(byId("long").fields.audio, () => {})`, 20000);
  const priced = JSON.parse(await run(`JSON.stringify(${names}.map((id) => +(nodeUnitUsd(byId("hear_" + id)) * 100).toFixed(1)))`)), made = JSON.parse(await run(`runGroup(${names}).then(() => Promise.all(${names}.map((id) => soundSeconds(byId(id).out.audio)))).then(JSON.stringify)`));
  ok(CUTS.every(([, , seconds], i) => priced[i] === seconds && Math.abs(made[i] - seconds) < .01), `the price goes by the seconds that are cut: ${priced} priced, ${made} made`);
  for (const [i, [id, , seconds]] of CUTS.entries()) {
    await open("/play.html", "!!window.NoodleApp?.mount");
    await run(`{ document.body.innerHTML = '<div class="run-row"><button id="app-run">Run</button></div><div id="app-inputs"></div><div id="app-status"></div><div id="app-output"></div>'; window.NOODLE_GRAPH = ${JSON.stringify({ v: 1, nodes: [...LONG, ...cuts[i][0]], links: cuts[i][1] })}; NOODLE_GRAPH.nodes[0].fields.audio = talk(130, 16000); NoodleApp.mount(); }`);
    await until(`document.querySelector("#app-runcost")?.textContent.includes("$${(seconds / 100).toFixed(2)}")`, 5000).catch(async () => ok(false, `an app prices ${id} for ${seconds} seconds, not ${await run(`document.querySelector("#app-runcost")?.textContent`)}`));
  }
  // An MP3 of exactly the length that goes in one request goes in one, as the card says, however long its last frame is.
  const EXACT = { v: 1, nodes: [step("long", "aupload", { audio: "" }), step("exact", "transcribe", { model: "t/wav" })], links: [wire("long", "audio", "exact", "audio")] };
  const mp3 = `(${taggedMp3}), url = await dataUrl(new Blob([make(110)], { type: "audio/mpeg" }))`;
  const inApp = await run(`(async () => { const make = ${mp3}, app = NoodleApp.materialize(${JSON.stringify(EXACT)}); app.byId("long").fields.audio = url; sends.length = 0; await NoodleApp.runGraph(app, {}); return sends.map((s) => +s.seconds.toFixed(3)).join(); })()`);
  await fresh(EXACT.nodes, EXACT.links);
  const onCard = await run(`(async () => { const make = ${mp3}; byId("long").fields.audio = url; while (!soundFacts(url, () => {})) await new Promise((r) => setTimeout(r, 60)); const told = sendsInParts(byId("exact")); await runGroup(["exact"]); return [told.count, sends.map((s) => +s.seconds.toFixed(3)).join()].join(" "); })()`);
  ok(inApp === "110" && onCard === "1 110", `110 seconds are one request, on the card and in the run (${onCard}, app: ${inApp})`);
  // A file of ten minutes or less is read without the media tools.
  const plain = await run(`(async () => { const was = loadMediaTools, rate = 48000, b = new Uint8Array(44 + 70 * rate * 2), v = new DataView(b.buffer); loadMediaTools = () => Promise.reject(new Error("no tools"));
    [[0, 0x52494646], [8, 0x57415645], [12, 0x666d7420], [36, 0x64617461]].forEach(([at, word]) => v.setUint32(at, word)); [[4, b.length - 8], [16, 16], [24, rate], [28, rate * 2], [40, b.length - 44]].forEach(([at, n]) => v.setUint32(at, n, true)); [[20, 1], [22, 1], [32, 2], [34, 16]].forEach(([at, n]) => v.setUint16(at, n, true));
    try { return (await (await real(await bytesToWavUrl(b.buffer, 0, 5, 16000, "unread"))).blob()).size; } catch (e) { return e.message; } finally { loadMediaTools = was; } })()`);
  ok(plain === 44 + 5 * 32000, `a file of 6.7 MB is cut without the tools (${plain})`);
}

// Observe the actual browser multipart messages. The stub runs with the site's content policy and no API key.
async function qwenAsr(run, where) {
  const make = async () => {
    const model = "qwen-audio-4-asr", nodes = [], links = [];
    const step = (id, type, fields) => nodes.push({ id, type, x: 800 * (type === "transcribe"), y: 360 * nodes.length, fields });
    const wire = (from, port, node, target) => links.push({ id: "l" + links.length, from: { node: from, port }, to: { node, port: target } });
    const hear = (id, audio, fields = {}) => {
      step(id, "transcribe", { model, ...fields });
      if (audio) { step(id + "_in", "aupload", { audio }); wire(id + "_in", "audio", id, "audio"); }
    };
    // IEEE float WAV and a short lossless recording (1.25 s of silence, 16 kHz mono FLAC).
    const wav = Uint8Array.from(atob(talk(3, 16000).split(",")[1]), c => c.charCodeAt(0)), v = new DataView(wav.buffer);
    wav.fill(0, 44); v.setUint16(20, 3, true); v.setUint32(28, 64000, true); v.setUint16(32, 4, true); v.setUint16(34, 32, true);
    hear("float", await dataUrl(new Blob([wav], { type: "audio/wav" })));
    hear("flac", "data:audio/flac;base64,ZkxhQwAAACJAAEAAAAALAAANA+gA8AAATiBOCik6W2OPCrosT+LDQY0OhAAALg0AAABMYXZmNjAuMTYuMTAwAQAAABUAAABlbmNvZGVyPUxhdmY2MC4xNi4xMDD/+OUIACwAAAB7S//4dQgBDh8XAAAAlao=");
    hear("linked", "", { url: "https://media.example.test/source.wav", language: " AUTO " });
    hear("wired", talk(1, 8000), { language: "en" });
    step("lang", "text", { text: "auto" }); wire("lang", "text", "wired", "language");
    hear("long", talk(301, 600));   // 361,244 bytes, below the old 400 kB bypass
    hear("short", talk(0.9, 16000));
    hear("manual", talk(2, 8000), { language: "en" });
    hear("timed", talk(2, 8000), { output: "srt" });
    return { v: 1, nodes, links };
  };
  const result = await run(`(async () => {
    const graph = await (${make})(), errors = {};
    sends.length = 0;
    // Known bad settings refuse the entire run before other steps can charge.
    for (const group of ["manual", "timed", "audio"]) {
      const include = id => (id.match(/^(manual|timed)(?:_in)?$/)?.[1] || "audio") === group;
      const data = { ...graph, nodes: graph.nodes.filter(n => include(n.id)), links: graph.links.filter(l => include(l.to.node)) };
      const ids = data.nodes.filter(n => n.type === "transcribe").map(n => n.id);
      if (window.NoodleApp) {
        const app = NoodleApp.materialize(data);
        try {
          await NoodleApp.runGraph(app, { onStatus: (id, status, message) => { if (status === "error") errors[id] = message; } });
        } catch (e) {
          if (group === "audio") throw e;
          errors[group] = e.message;
        }
      } else {
        applyGraphData(data); await runGroup(ids, undefined, true);
        for (const id of ids) if (byId(id).el.dataset.status === "error") errors[id] = byId(id).el.querySelector(".err")?.textContent;
      }
    }
    return { errors, sent: sends.splice(0) };
  })()`);
  const { sent, errors } = result, note = " (" + where + "): " + JSON.stringify(result);
  ok(sent.length === 8 && sent.every(x => x.name === "audio.wav" && x.type === "audio/wav" && x.pcm === 1 && x.language === "auto" && !x.file_url &&
    x.seconds >= 1 && x.seconds <= 300 && x.bytes <= 3.5 * 1024 ** 2 && x.bodyBytes <= 4 * 1024 ** 2), "Qwen gets only PCM WAV uploads within the request limits" + note);
  ok([1.25, 1.5, 5].every(seconds => sent.some(x => x.seconds === seconds && x.rate === 16000)), "FLAC and float WAV are converted and the link is uploaded" + note);
  ok(sent.some(x => x.seconds === 1 && x.rate === 8000), "a wire overrides the saved language and a one-second PCM file stays intact" + note);
  const parts = sent.filter(x => x.seconds > 10);
  ok(parts.length === 4 && Math.abs(parts.reduce((sum, x) => sum + x.seconds, 0) - 301) < .001, "a small recording longer than five minutes goes in parts" + note);
  ok(parts.length === 4 && parts.every(x => x.rate === 16000 && x.match > .98), "all parts preserve the sound at the original pitch and position" + note);
  ok(/at least 1 second/.test(errors.short) && /automatically/.test(errors.manual) && /Choose Text/.test(errors.timed), "short audio, manual language and timestamps are refused before posting" + note);
}
