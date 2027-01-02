#!/usr/bin/env node
/**
 * The sound steps in the real editor and the real player: Transcribe, Soundtrack, Trim audio, Extract audio,
 * Remix audio, and a voice sample for Speech.
 * Each graph runs four times in one page, twice with the built-in senders and twice with the bundled library, and the
 * check looks at what is sent and what comes back. The pages are served with their security policy from _headers,
 * which stops things a plain server allows, such as fetching a data: link. Skipped when no browser is found. No key
 * and no paid call: every reply is written here.
 */
import { terminalNodeCheck } from "./play-engine.mjs";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import vm from "node:vm";
import { inAllLanguages } from "./lib/editor-i18n.mjs";

const ROOT = resolve(import.meta.dirname, "..");
let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ sound-steps: " + m); } };

// Every sentence these steps show is translated.
for (const s of ["transcribing…",
  "Couldn’t check the transcription (HTTP {status}). Run this step again: it checks the same job, so you won’t pay twice.",
  "The transcription is still running on NanoGPT. Run this step again to check the same job. You won’t pay twice.",
  "The public link must start with https://", "no audio — wire an audio clip in, or paste a public link",
  "This model needs a hosted track. Wire one from a Music step, or pick another model.",
  "Qwen Audio 4 ASR detects the language automatically. Set language to auto.",
  "Qwen Audio 4 ASR needs at least 1 second of audio.",
  "Qwen Audio 4 ASR needs at least {minimum} seconds of audio.",
  "Qwen Audio 4 ASR cannot fit this recording into its upload limits. Trim the audio or choose another model.",
  "Text with times", "Subtitles (SRT)", "Text with speakers", "This model can’t return that output. Choose Text or another model.",
  "This file’s link doesn’t work any more. It may have expired. If you saved a copy, add it with an upload step.",
  "The browser couldn’t download this file. The site it is on may not allow that. Save the file and add it with an upload step.",
  "The browser couldn’t download this sound. The site it is on may not allow that. Save the sound and add it with an Audio input step.",
  "This audio is too large to send (about 4 MB at most). Shorten it with a Trim audio step.", "These pictures are too large to send (about 4 MB at most). Use fewer or smaller pictures.",
  "This video is too large to send (about 4 MB at most). Make it smaller with a Trim video step.",
  "This video is too large to send (about 4 MB at most). Make it smaller with a Trim video step, or send pictures from a Video → frames step.",
  "Found no sound in this video that the browser can read. If a video step made it, check that step’s audio option.",
  "Render 3D is set to Still image. Set its Output to Video to use its video.",
  "The model sent no times, so this is the plain text.", "The model sent no speaker names, so this is the plain text.",
]) for (const page of ["index.html", "play.html"]) {
  const src = readFileSync(join(ROOT, page), "utf8");
  ok(src.includes(JSON.stringify(s)) && (page === "index.html" ? inAllLanguages(s) : src.includes(JSON.stringify(s) + ":{es:")), `${page}: missing or not translated: ${s}`);
}

// Where a model is offered. Mureka's song tools read a source track, so they belong to Remix. No step can write a podcast's turns.
const PLACES = [["mureka/v8/song/remix", "text+audio->audio", "audio_processing", "media_processing", "remix"], ["mureka/v8/generate/track", "text+audio->audio", "audio_processing", "media_processing", "remix"],
  ["mureka/api/song/edit", "text+audio->audio", "audio_processing", "media_processing", "remix"], ["mureka/api/generate/podcast", "text->audio", "audio_generation", "podcast_generation", ""],
  ["mureka/api/generate/song", "text->audio", "audio_music", "text_to_music", "music"], ["t/isolate", "audio->audio", "audio_processing", "noise_reduction", ""], ["t/cover", "text+audio->music", "audio_music", "music_cover", "remix"]]
  .map(([id, modality, category, verb, place]) => ({ place, row: { id, category, architecture: { modality }, capabilities: { [verb]: true } } }));
const play = readFileSync(join(ROOT, "play.html"), "utf8"), at = play.indexOf("function modelSuits(type, m){"), suits = vm.runInNewContext("(" + play.slice(at, play.indexOf("\n  }\n", at) + 4) + ")");
for (const { place, row } of PLACES) ok(["remix", "music"].filter((type) => suits(type, row)).join() === place, `the player offers ${row.id} on ${place || "neither Music nor Remix"}`);

// A request that is too large names what fills it. Trim audio is only offered for sound.
for (const file of ["index.html", "play.html"]) {
  const page = readFileSync(join(ROOT, file), "utf8"), from = page.indexOf("function mediaTooLargeError(payload){"), large = vm.runInNewContext("const t = (s) => s; (" + page.slice(from, page.indexOf("\n", page.indexOf("Trim video step.\"));", from))) + "})");
  const say = (...kinds) => large(JSON.stringify(kinds.map((kind, i) => ({ url: `data:${kind}/x;base64,` + "A".repeat(900 - i) })))).message;
  ok(/^This video .*Trim video step\.$/.test(say("video", "audio")) && /^This audio .*Trim audio/.test(say("audio", "image")) && /^These pictures/.test(say("image", "image", "audio")), file + " names what makes a request too large");
}

// Words of a language that is written without spaces, put together to lines.
for (const file of ["index.html", "play.html"]) {
  const page = readFileSync(join(ROOT, file), "utf8"), at = page.indexOf("const transcriptWords = "), read = vm.runInNewContext("(() => {" + page.slice(at, page.indexOf("// The reply in the form the step asks for.", at)) + "return transcriptLines; })()");
  const line = (...words) => read({ words: words.map((word, i) => ({ word, start: i * .4, end: i * .4 + .3 })) }).map((l) => l.text).join("|");
  const got = [line("你好", "，", "世界"), line("東京", "、", "大阪", "です", "。", "はい"), line("Hello", ",", "you", "two", ".", "Bye")];
  ok(got.join("/") === "你好，世界/東京、大阪です。|はい/Hello, you two.|Bye", `${file}: words become lines: ${got.join("/")}`);
}

// A busy media element may never report a duration. A short WAV still has its own length.
const shortWave = readFileSync(join(ROOT, "guide/train-cut.wav"));
const inlineWave = "data:audio/wav;base64," + shortWave.toString("base64");
for (const file of ["index.html", "play.html"]) {
  const page = readFileSync(join(ROOT, file), "utf8");
  const duration = page.match(/^( *)async function soundSeconds\(url\)\{[^]*?^\1\}/m)[0];
  const voice = page.match(/^( *)async function voiceSampleValue\([^]*?^\1\}/m)[0];
  const sample = vm.runInNewContext([duration, voice, "voiceSampleValue"].join("\n"), {
    atob, URL, VOICE_SAMPLE_SECS: 30, PICTURE_ROOM: 1000000, resolveContentMedia: url => url,
    cleanVoiceMediaSeconds: () => null, fetch: () => ({ blob: () => new Blob([shortWave]) }),
    urlToDataUrl: url => url === "blob:cut" ? inlineWave : url,
    trimAudioToWavUrl: () => "data:audio/wav;base64,converted",
  });
  for (const source of [inlineWave, "blob:cut"]) {
    const sent = await sample({}, {}, source, "Speech");
    ok(sent === shortWave.toString("base64"), file + " keeps the short " + source.split(":")[0] + " WAV intact without a media element");
  }
}

// What Trim and Extract audio write for each step that takes sound. A new step that works in the browser belongs in the last row.
for (const file of ["index.html", "play.html"]) {
  const page = readFileSync(join(ROOT, file), "utf8"), from = page.indexOf("function withSoundUse("), use = vm.runInNewContext("(" + /[^]*?\n *\}\n/.exec(page.slice(from))[0] + ")");
  const sound = (...types) => use({ id: "cut", fields: {} }, types.map((type) => ({ from: { node: "cut" }, to: { node: type.replace("?", ""), port: /\?/.test(type) ? "runIf" : "audio" } })), (type) => ({ type })).fields.sound;
  for (const [want, ...types] of [["speech", "transcribe", "llm", "lipsync"], ["fit", "game"], ["full", "endpoint", "remix", "trim", "soundtrack", "mixaudio", "vlettering"]])
    for (const type of types) ok(sound(type) === want, `${file}: a sound cut for ${type} is ${sound(type)}, not ${want}`);
  ok(sound() === "full" && sound("transcribe", "soundtrack") === "full" && sound("transcribe", "llm") === "speech", `${file}: a cut that anything but a speech step uses keeps its sound`);
  ok(sound("llm?") === "full" && sound("lipsync", "image?") === "speech" && sound("soundtrack", "transcribe?") === "full" && sound("game?") === "full", `${file}: a step that only waits for the cut (Run only if) doesn't count`);
}

// The CLI reads word times from a finished Elevenlabs job even though its model lists only JSON.
const hides = terminalNodeCheck(play);
for (const other of [[], [{ type:"transitionvideo" }]]) {
  ok(!hides({ type:"lettering" }, ...other), "a local title card keeps the terminal button");
  for (const output of ["text", "times", "srt", "speakers"])
    ok(!hides({ type:"transcribe", fields:{ model:"Elevenlabs-STT", output } }, ...other), "Elevenlabs-STT keeps the terminal button for " + output);
}
ok(!hides({ type:"transcribe", fields:{ model:"whisper-1", output:"srt" } }), "Whisper subtitles keep the terminal button");

const chrome = process.env.NANOODLE_CHROME && existsSync(process.env.NANOODLE_CHROME) ? process.env.NANOODLE_CHROME :
  ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => existsSync(p));
if (!chrome) console.log("⊘ sound-steps: no Chrome, so only the texts were checked");
else await browser();
console.log(failed ? `✗ check-sound-steps: ${failed} failed` : `✓ check-sound-steps: ${passed} checks`);
process.exit(failed ? 1 : 0);

// Runs in the page before anything else: canned NanoGPT replies, and every request kept for a look.
function stub() {
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "offline-key"); localStorage.setItem("njs_engine", "0");
  const stt = (id, params = {}, caps = {}) => ({ id, name: id, object: "model", category: "audio_stt", capabilities: { speech_to_text: true, ...caps }, architecture: { modality: "audio->text", input_modalities: ["audio"], output_modalities: ["text"] }, pricing: { per_minute: 0.06, currency: "USD" }, supported_parameters: params });
  const speaks = (id, params = {}) => ({ id, name: id, object: "model", category: "audio_tts", capabilities: { text_to_speech: true }, architecture: { modality: "text->audio" }, pricing: { per_thousand_chars: 0.01, currency: "USD" }, supported_parameters: params });
  const remix = (id, params = {}) => ({ id, name: id, object: "model", capabilities: { audio_to_music: true }, architecture: { modality: "text+audio->audio", input_modalities: ["text", "audio"], output_modalities: ["audio"] }, pricing: { per_generation: 0.01, currency: "USD" }, supported_parameters: params });
  const lists = {
    "/api/v1/models": [{ id: "t/chat", name: "chat", capabilities: { audio_input: true }, architecture: { input_modalities: ["text", "audio"], output_modalities: ["text"] }, pricing: { prompt: 1, completion: 1 } },
      { id: "t/eyes", name: "eyes", capabilities: { video_input: true, vision: true }, architecture: { input_modalities: ["text", "image", "video"], output_modalities: ["text"] }, pricing: { prompt: 1, completion: 1 } }],
    "/api/v1/image-models": [], "/api/v1/video-models": [],
    "/api/v1/audio-models": [{ id: "t/voice", name: "voice", object: "model", category: "audio_tts", capabilities: { text_to_speech: true }, architecture: { modality: "text->audio" }, pricing: { per_thousand_chars: 0.01, currency: "USD" }, supported_parameters: {} }, speaks("voxtral-mini-tts-3-0", { voices: ["amy", "bob"] }), speaks("t/clone", { voices: ["amy"], reference_audio_url: { type: "string", format: "uri" } }), speaks("f5-tts"), stt("t/plain"), stt("t/job"), stt("t/fail"), remix("t/remix"),
      stt("t/lines", { response_formats: ["json", "text", "verbose_json"], timestamp_granularities: ["segment", "word"] }), stt("t/talkers", { response_formats: ["json", "verbose_json"], timestamp_granularities: ["word"] }, { diarization: true }), stt("Elevenlabs-STT", { response_formats: ["json"], timestamp_granularities: [] }, { diarization: true, word_timestamps: true }), stt("Elevenlabs-Scribe-V2", { response_formats: ["json"], timestamp_granularities: [] }, { word_timestamps: true }),
      remix("minimax/music-cover"), remix("t/modes", { music_mode: ["text", "cover", "repaint", "extend"], audio_url: { type: "string", format: "HTTP(S) URL or UUID" }, strength: { min: 0, max: 1, step: 0.01 }, repainting_start: { min: -300, max: 300 }, repainting_end: { min: 0, max: 300 } })],
  };
  const real = window.fetch, json = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", ...headers } });
  const sound48 = () => new Response(Uint8Array.from(atob(P.stereo.split(",")[1]), (c) => c.charCodeAt(0)), { headers: { "Content-Type": "audio/wav" } });
  window.sends = []; let jobs = 0; const checks = {};
  window.fetch = async (input, opt = {}) => {
    const u = new URL(String(input.url || input), location.href), method = opt.method || "GET";
    if (u.origin === location.origin || /^(blob|data):/.test(u.protocol)) return real(input, opt);
    if (u.hostname === "media.example.test") { sends.push({ path: "download " + u.pathname }); if (/\.wav$/.test(u.pathname)) return sound48(); if (/dead/.test(u.pathname)) return new Response("<h1>Not found</h1>", { status: 404, headers: { "Content-Type": "text/html" } }); if (/page/.test(u.pathname)) return new Response("<h1>Sign in to listen</h1>", { headers: { "Content-Type": "text/html" } }); throw new TypeError("Failed to fetch"); }
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Failed to fetch");
    if (method === "GET") return json({ data: lists[u.pathname] || [] });
    if (!/transcri|chat\/completions|audio\/speech/.test(u.pathname)) return json({});
    const form = opt.body instanceof FormData, body = form ? Object.fromEntries(opt.body) : JSON.parse(opt.body), file = body.file;
    const inside = form ? "" : body.ref_audio?.slice(0, 60) || opt.body.match(/data:audio\/wav;base64,[\w+/]{60}/)?.[0] || (/"format":"wav"/.test(opt.body) ? opt.body.match(/UklGR[\w+/]{55}/)?.[0] : ""), heard = await wavOf(file || inside && "data:audio/wav;base64," + inside.slice(-60));   // the rate and channels of the sound that goes out
    if (file) body.file = { type: file.type, name: file.name, bytes: file.size };
    sends.push({ path: u.pathname, form, body, heard, chars: form ? 0 : opt.body.length });
    if (body.model === "t/voice") return sound48();
    if (/chat/.test(u.pathname)) return json({ choices: [{ message: { content: "a picture" } }] });
    if (/speech/.test(u.pathname)) { for (const k in body) if (String(body[k]).length > 999) body[k] = body[k].slice(0, 21) + "…"; return json({ url: "https://media.example.test/made.wav", cost: 0 }); }
    if (u.pathname === "/api/transcribe/status") {   // the first check waits, the second is refused, the third has the text
      const n = checks[body.runId] = (checks[body.runId] || 0) + 1;
      if (/^who/.test(body.runId)) return json({ status: "completed", transcription: "Hello everyone. Hi there!", metadata: { language: "eng", words: [["Hello", 0.5, 0.9, 0], ["everyone.", 1, 1.5, 0], ["Hi", 2, 2.3, 1], ["there!", 2.4, 3, 1]].map(([text, start, end, who]) => ({ text, start, end, type: "word", speaker_id: body.diarize === true ? "speaker_" + who : null })) } });   // as Elevenlabs-STT answered on 2026-12-25
      if (/^fail/.test(body.runId)) return json({ data: { status: "FAILED", error: "no speech found" } });
      return n === 1 ? json({ data: { status: "IN_PROGRESS" } }, 200, { "X-Poll-After": "4" }) : n === 2 ? json({ error: "not now" }, 401)
        : json({ status: "completed", transcription: "words from the job", metadata: { chargedDuration: 2, language: "en" } });
    }
    if (/refused|dead|page/.test(body.file_url)) return json({ error: { message: "could not open the link" } }, 400);
    if (/^(t\/(job|fail)|Elevenlabs-STT)$/.test(body.model)) return json({ status: "pending", run_id: (body.model.startsWith("t/") ? body.model.slice(2) : "who") + ++jobs, request_id: "x" }, 202);
    if (body.model === "t/lines") return json({ text: "Hello there. Bye.", segments: [{ id: 0, start: 0.5, end: 1.24, text: " Hello there." }, { id: 1, start: 3661, end: 3662.5, text: " Bye." }], duration: 3663 });
    if (body.language === "nospeakers") return json({ text: "who knows", words: [{ word: "who", start: 0, end: 1 }, { word: "knows", start: 1, end: 2 }], duration: 2 });
    if (body.model === "t/talkers") return json({ text: "Hi. Hey, you two.", words: [["Hi.", 0, 0.4, "speaker_1"], ["Hey", 1, 1.2, "speaker_0"], [",", 1.2, 1.2, "speaker_0"], ["you", 1.3, 1.5, "speaker_0"], ["two.", 1.5, 1.9, "speaker_0"]].flatMap(([text, start, end, speaker_id]) => [{ text, start, end, speaker_id, type: "word" }, { text: " ", start: end, end, speaker_id, type: "spacing" }]), duration: 2 });
    return json({ text: "plain words", language: "en", duration: 2 });
  };
  const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms >= 900 && ms <= 6000 ? 20 : ms, ...a);   // no waiting between status checks

  // On repeat runs, withhold metadata only for the one-second Trim → Speech sample.
  // Its WAV header is enough, even if the browser's metadata request times out.
  const src = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src");
  Object.defineProperty(HTMLMediaElement.prototype, "src", { ...src, set(url) {
    if (this.muted && this.preload === "metadata" && url === window.slowCut?.()) return;
    src.set.call(this, url);
  } });

  window.sound = () => window.P = { song: "https://media.example.test/song.wav", long: "https://media.example.test/three-hours.mp3", refused: "https://media.example.test/refused.wav", dead: "https://media.example.test/dead.mp3", page: "https://media.example.test/page.mp3", blocked: "https://media.example.test/blocked.mp3", clip: location.origin + "/scripts/fixtures/clipA.mp4", picture: "https://media.example.test/picture.png", hidden: "https://media.example.test/hidden.mp4", big: "data:video/mp4;base64," + "A".repeat(5e6), webm: "data:audio/webm;codecs=opus;base64," + btoa("a recording"), stereo: wav(2, 48000, 2), minute: wav(41, 24000, 2), tune: wav(35, 44100, 2) };
  window.wavOf = async (u) => {
    const v = new DataView(u instanceof Blob ? await u.arrayBuffer() : /^data:/.test(u || "") ? Uint8Array.from(atob(u.split(",")[1]), (c) => c.charCodeAt(0)).buffer : /^blob:/.test(u || "") ? await (await real(u)).arrayBuffer() : new ArrayBuffer(0));
    if (v.byteLength < 44 || v.getUint32(0) !== 0x52494646) return "";
    const rate = v.getUint32(24, true), ch = v.getUint16(22, true); return [rate, ch, Math.round(v.getUint32(40, true) / 2 / ch / rate * 1000) / 1000].join(" ");
  };
  const wav = (secs, rate, channels) => {
    const b = new Uint8Array(44 + secs * rate * channels * 2), v = new DataView(b.buffer), str = (o, t) => [...t].forEach((c, i) => b[o + i] = c.charCodeAt(0));
    str(0, "RIFF"); v.setUint32(4, b.length - 8, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels, true); v.setUint32(24, rate, true); v.setUint32(28, rate * channels * 2, true); v.setUint16(32, channels * 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, b.length - 44, true);
    for (let i = 0; i < secs * rate; i++) for (let c = 0; c < channels; c++) v.setInt16(44 + (i * channels + c) * 2, c ? 0 : 8000 * Math.sin(i / 9), true);   // sound on the left only
    let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    return "data:audio/wav;base64," + btoa(s);
  };
  window.record = async () => {   // what a browser's recorder makes: WebM, with no length written in it
    const ac = new AudioContext(), to = ac.createMediaStreamDestination(), tone = ac.createOscillator(), rec = new MediaRecorder(to.stream, { mimeType: "audio/webm" }), parts = [];
    tone.connect(to); tone.start(); rec.ondataavailable = (e) => parts.push(e.data);
    await new Promise((done) => { rec.onstop = done; rec.start(); later(() => rec.stop(), 1200); });
    P.memo = await new Promise((done) => { const f = new FileReader(); f.onload = () => done(f.result); f.readAsDataURL(new Blob(parts, { type: "audio/webm" })); });
  };
  window.graphs = (cases) => {   // one graph with every case, its inputs side by side
    const nodes = [], links = [];
    cases.forEach(([id, type, fields, wires], i) => {
      nodes.push({ id, type, x: 900, y: 500 * i, fields });
      Object.entries(wires).forEach(([port, name], j) => {
        const [other, out] = name.split(":"), from = out ? other : id + "_" + port;   // "step:port" is another step of this graph
        if (out) return links.push({ id: "l_" + from + id, from: { node: other, port: out }, to: { node: id, port } });
        const link = /^https?:/.test(P[name]);   // an upload step keeps no links, so a text step hands them over
        nodes.push({ id: from, type: link ? "text" : { audio: "aupload", video: "vupload" }[port], x: 300 * j, y: 500 * i, fields: { [link ? "text" : port]: P[name] } });
        links.push({ id: "l_" + from, from: { node: from, port: link ? "text" : port }, to: { node: id, port } });
      });
    });
    return { v: 1, nodes, links };
  };
  // Which engine ran: the library's own runners are counted.
  window.useLibrary = () => { const E = window.NanoodleEngine; window.byLibrary = 0; for (const k of Object.keys(E.RUNNERS)) { const f = E.RUNNERS[k]; E.RUNNERS[k] = function (...a) { window.byLibrary++; return f.apply(this, a); }; } localStorage.removeItem("njs_engine"); };
}

async function browser() {
  const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4" };
  const headers = readFileSync(join(ROOT, "_headers"), "utf8"), policy = (path) => headers.split(`\n${path}\n  Content-Security-Policy: `)[1]?.split("\n")[0];
  ok(["/", "/play.html"].every((path) => /connect-src 'self' blob:/.test(policy(path)) && !/connect-src[^;]* data:/.test(policy(path))), "_headers gives both pages a policy that stops fetching a data: link");
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname, file = resolve(ROOT, "." + (path === "/" ? "/index.html" : path));
    if (!file.startsWith(ROOT + sep) || path === "/sw.js") return res.writeHead(404).end();
    try { const body = readFileSync(file); res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", ...(policy(path) ? { "Content-Security-Policy": policy(path) } : {}) }).end(body); } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = "http://localhost:" + server.address().port, profile = mkdtempSync(join(tmpdir(), "nanoodle-sound-"));
  const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--password-store=basic", "--use-mock-keychain", "--window-size=1366,900", "--autoplay-policy=no-user-gesture-required",
    "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  let socket;
  try {
    const port = await new Promise((yes, no) => {
      let log = ""; const timer = setTimeout(() => no(new Error("Chrome did not start")), 60000);
      proc.once("error", no); proc.once("exit", () => no(new Error("Chrome exited: " + log.slice(-500))));
      proc.stderr.on("data", (d) => { log += d; const m = log.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/); if (m) { clearTimeout(timer); yes(m[1]); } });
    });
    socket = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page").webSocketDebuggerUrl);
    await new Promise((yes, no) => { socket.addEventListener("open", yes); socket.addEventListener("error", no); });
    let seq = 0; const waiting = new Map();
    const send = (method, params = {}) => new Promise((r) => { waiting.set(++seq, r); socket.send(JSON.stringify({ id: seq, method, params })); });
    socket.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
      if (m.method === "Page.javascriptDialogOpening") send("Page.handleJavaScriptDialog", { accept: true });   // the editor asks before it is left
    });
    const run = async (expression) => {
      const { result: r, error } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (error || r.exceptionDetails) throw new Error((error?.message || r.exceptionDetails.exception?.description || r.exceptionDetails.text) + "\n" + expression.slice(0, 400));
      return r.result.value;
    };
    const until = async (expression, ms = 60000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 60))) if (await run(expression).catch(() => false)) return; throw new Error("Timed out: " + expression); };
    await send("Runtime.enable"); await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `(${stub})();` });
    const open = async (path, ready) => { await send("Page.navigate", { url: origin + path }); await until(`(${ready}) && (typeof appWorkspaceReady === "undefined" || appWorkspaceReady)`); await run("sound(), record()"); };

    // id, type, fields, wires. The id is also the language, so a request can be told from the others.
    const hear = (id, model, audio = "stereo", more = {}) => [id, "transcribe", { model, language: id, ...more }, { audio }];
    const CASES = [
      hear("plain", "t/plain"), hear("job", "t/job"), hear("fail", "t/fail"),
      ["cut", "trim", { start: 0, length: 1 }, { audio: "stereo" }], hear("cutjob", "t/job", "cut:audio"),
      hear("linked", "t/plain", "long"), hear("linkjob", "t/job", "long"), hear("refused", "t/plain", "refused"), hear("dead", "t/plain", "dead"), hear("page", "t/plain", "page"),
      ["spoken", "tts", { model: "t/voice", prompt: "spoken" }, {}], hear("echo", "t/plain", "spoken:audio"), hear("recorded", "t/plain", "webm"),
      ["pasted", "transcribe", { model: "t/plain", language: "pasted", url: "https://media.example.test/pasted.mp3" }, {}],
      ["badlink", "transcribe", { model: "t/plain", language: "badlink", url: "http://media.example.test/a.mp3" }, {}],
      hear("times", "t/lines", "stereo", { output: "times" }), hear("srt", "t/lines", "long", { output: "srt" }), hear("textonly", "t/lines", "stereo", { output: "text" }),
      hear("speakers", "t/talkers", "stereo", { output: "speakers" }), hear("wordsrt", "t/talkers", "long", { output: "srt" }), hear("nospeakers", "t/talkers", "stereo", { output: "speakers" }), hear("gated", "Elevenlabs-Scribe-V2", "stereo", { output: "srt" }),
      hear("jobspeakers", "Elevenlabs-STT", "stereo", { output: "speakers" }), hear("jobtimes", "Elevenlabs-STT", "stereo", { output: "times" }), hear("jobsrt", "Elevenlabs-STT", "stereo", { output: "srt" }), hear("jobplain", "Elevenlabs-STT"),
      // Trim and Extract audio: heard by a person, sent whole, too large to send whole, and wired into a speech step ("cut").
      ["heard", "trim", { start: 0.5, length: 1 }, { audio: "stereo" }], ["heardcut", "trim", { start: 0, length: 0.5 }, { audio: "heard:audio" }],
      ["short", "trim", { start: 0, length: 1 }, { audio: "stereo" }], ["short2", "remix", { model: "t/remix", prompt: "short2" }, { audio: "short:audio" }],
      ["large", "trim", { start: 0, length: 40 }, { audio: "minute" }], ["large2", "remix", { model: "t/remix", prompt: "large2" }, { audio: "large:audio" }],
      ["bed", "trim", { start: 0, length: 40 }, { audio: "minute" }], ["mixed", "mixaudio", {}, { audio: "bed:audio" }],
      // One cut for everybody: each step gets the best that it can use. 30 seconds for a cover go out at 44.1 kHz.
      ["tuned", "trim", { start: 0, length: 30 }, { audio: "tune" }], ["laid", "mixaudio", {}, { audio: "tuned:audio" }], hear("read", "t/plain", "tuned:audio"), ["covered", "remix", { model: "t/remix", prompt: "covered" }, { audio: "tuned:audio" }], ["listened", "llm", { model: "t/chat", prompt: "listened" }, { audio: "tuned:audio" }],
      ["whole", "remix", { model: "t/remix", prompt: "whole" }, { audio: "tune" }],   // the same length into a step that works in the browser
      ["pulled", "extractaudio", { start: 0, length: "" }, { video: "clip" }], ["pulled2", "extractaudio", { start: 0, length: "" }, { video: "clip" }], hear("said", "t/plain", "pulled2:audio"),
      // A model that lists audio_url and modes ("cover" is out of range on purpose), and one that lists nothing ("short2").
      ["cover", "remix", { model: "t/modes", prompt: "cover", strength: 7, repainting_start: 5 }, { audio: "song" }], ["patch", "remix", { model: "t/modes", prompt: "patch", music_mode: "repaint", repainting_start: 5, repainting_end: 9 }, { audio: "song" }],
      // A sound that fits, with a text that doesn't fit beside it and with one that does.
      ["overfull", "remix", { model: "t/remix", prompt: "overfull " + "x".repeat(3.2e6) }, { audio: "minute" }], ["nearly", "remix", { model: "t/remix", prompt: "nearly " + "x".repeat(2e6) }, { audio: "minute" }],
      ["scored", "soundtrack", {}, { video: "clip", audio: "song" }],
      ["mute", "soundtrack", {}, { video: "clip", audio: "blocked" }], ["gone", "soundtrack", {}, { video: "clip", audio: "dead" }],
      // What went wrong, and something that helps: a file the browser can't download, a video too large to send, no sound, a 3D picture used as a video.
      ["stills", "vframes", { frames: 1 }, { video: "hidden" }], ["joined", "combine", {}, { vid1: "hidden", vid2: "clip" }], ["resized", "resize", { mode: "fit", width: 9, height: 9 }, { image: "picture" }],
      ["watched", "llm", { model: "t/eyes", prompt: "watched" }, { video: "big" }], ["silent", "extractaudio", { start: 0, length: "" }, { video: "big" }],
      ["heardfar", "llm", { model: "t/chat", prompt: "heardfar" }, { audio: "blocked" }],
      ["render", "render3d", { mode: "image" }, { model: "picture" }], ["used", "llm", { model: "t/eyes", prompt: "used" }, { video: "render:video" }],
      ["both", "llm", { model: "t/eyes", prompt: "both" }, { img1: "render:image", video: "render:video" }],
      // A voice to copy: sent whole, cut from a minute, recorded as WebM, trimmed, none, and by link for models that open it themselves.
      ...[["mine", "stereo"], ["minute1", "minute"], ["memo", "memo"], ["bit", "cut:audio"], ["preset", ""]].map(([id, audio]) => [id, "tts", { model: "voxtral-mini-tts-3-0", voice: "amy", prompt: id }, audio ? { audio } : {}]),
      ["cloned", "tts", { model: "t/clone", voice: "amy", prompt: "cloned" }, { audio: "song" }], ["f5", "tts", { model: "f5-tts", prompt: "f5" }, { audio: "song" }],
      // An optional sample that was left out: the voice picked on the card is used.
      ["none", "aupload", { optional: "true" }, {}], ["words", "text", { text: "empty" }, {}], ["empty", "tts", { model: "t/clone", voice: "amy" }, { audio: "none:audio", prompt: "words:text" }],
      ["nocopy", "tts", { model: "t/voice", voice: "amy", prompt: "nocopy" }, { audio: "none:audio" }],   // nothing to copy, so it doesn't matter that this model can't
    ];
    // Stopped before anything is paid, each with what to do. The text comes from a paid step, which must not run either.
    // The last one gets its model's name from a Text step.
    const REFUSED = [["afile", { model: "t/clone", voice: "amy" }, "stereo", /only takes a voice sample by public link/], ["nosample", { model: "f5-tts" }, "", /needs a voice sample/], ["novoice", { model: "t/voice" }, "stereo", /voice sample/], ["named", { model: "t/voice" }, "stereo", /only takes a voice sample by public link/, { model: "name:text" }],
      ["nolink", { model: "t/modes" }, "stereo", /needs a hosted track/, {}, "remix"], ["cutlink", { model: "minimax/music-cover" }, "cutdown:audio", /needs a hosted track/, {}, "remix"]];
    const refusals = [["name", "text", { text: "t/clone" }, {}], ["cutdown", "trim", { start: 0, length: 1 }, { audio: "stereo" }], ...REFUSED.flatMap(([id, fields, audio, , more, type = "tts"]) => [["say" + id, "llm", { model: "t/chat", prompt: id }, {}], [id, type, fields, { prompt: "say" + id + ":text", ...(audio ? { audio } : {}), ...more }]])];
    const check = (where, round, sends, view) => {
      const say = (id) => ` (${where}, run ${round}: ${JSON.stringify(sends.filter((s) => s.body?.language === id))} ${JSON.stringify(view[id]).slice(0, 400)})`;
      const of = (id) => sends.filter((s) => s.body?.language === id);
      ok(of("plain").length === 1 && of("plain")[0].form && of("plain")[0].body.file.bytes === 384044 && view.plain.text === "plain words", "a local clip is uploaded as it is" + say("plain"));
      // The second status check is refused, so the first run fails. The next run asks for the same job and gets the text.
      const first = round % 2 === 1;
      for (const id of ["job", "cutjob", "linkjob"]) {
        ok(of(id).length === (first ? 1 : 0), "a job is submitted once and picked up by the next run" + say(id));
        ok(first ? /HTTP 401/.test(view[id].error) && /won’t pay twice/.test(view[id].error) : view[id].text === "words from the job", "a job ends in its text, or says that a new run costs nothing" + say(id));
      }
      ok(of("fail").length === 1 && /no speech found/.test(view.fail.error), "a failed job shows the reason, and a new run starts a new job" + say("fail"));
      for (const [id, file] of [["linked", "three-hours"], ["pasted", "pasted"]]) ok(of(id).length === 1 && !of(id)[0].form && of(id)[0].body.file_url === `https://media.example.test/${file}.mp3` && view[id].text === "plain words", "a link is sent as a link" + say(id));
      ok(sends.filter((s) => s.body?.model === "t/voice" && s.body.input !== "nocopy").length === 1 && of("echo").length === 1 && of("echo")[0].body.file.bytes === 384044 && view.echo.text === "plain words", "a Speech step's clip is uploaded" + say("echo"));
      ok(of("recorded").length === 1 && of("recorded")[0].body.file.type === "audio/webm" && of("recorded")[0].body.file.name === "audio.webm" && view.recorded.text === "plain words", "a recording keeps its type" + say("recorded"));
      ok(!sends.some((s) => /download .*(three-hours|pasted)/.test(s.path)), "a link that NanoGPT opens is not downloaded here" + say("linked"));
      ok(of("refused").map((s) => s.form).join() === "false,true" && view.refused.text === "plain words", "a link NanoGPT can't open is uploaded instead" + say("refused"));
      for (const id of ["dead", "page"]) ok(of(id).length === 1 && /could not open the link/.test(view[id].error), "a web page is not uploaded as audio, and NanoGPT's reason is shown" + say(id));
      ok(!of("badlink").length && /The public link must start with https:/.test(view.badlink.error), "a pasted link that isn't https stops before anything is sent" + say("badlink"));
      const asked = (id) => { const { file, file_url, model, language, ...rest } = of(id)[0]?.body || {}; return JSON.stringify(rest); };
      const said = (id, text, request) => ok(of(id).length === 1 && view[id].text === text && asked(id) === JSON.stringify(request), `${id}: the output and the request` + say(id));
      said("textonly", "Hello there. Bye.", {});
      said("times", "[0:00] Hello there.\n[1:01:01] Bye.", { response_format: "verbose_json", "timestamp_granularities[]": "segment" });
      said("srt", "1\n00:00:00,500 --> 00:00:01,240\nHello there.\n\n2\n01:01:01,000 --> 01:01:02,500\nBye.\n", { response_format: "verbose_json", timestamp_granularities: ["segment"] });
      said("speakers", "Speaker 1: Hi.\nSpeaker 2: Hey, you two.", { response_format: "verbose_json", "timestamp_granularities[]": "word", diarize: "true" });
      said("wordsrt", "1\n00:00:00,000 --> 00:00:00,400\nHi.\n\n2\n00:00:01,000 --> 00:00:01,900\nHey, you two.\n", { response_format: "verbose_json", timestamp_granularities: ["word"] });
      said("jobspeakers", "Speaker 1: Hello everyone.\nSpeaker 2: Hi there!", { diarize: "true" });
      // Its catalog entry lists only json, but its finished job has the times of every word.
      said("jobtimes", "[0:00] Hello everyone.\n[0:02] Hi there!", {});
      said("jobsrt", "1\n00:00:00,500 --> 00:00:01,500\nHello everyone.\n\n2\n00:00:02,000 --> 00:00:03,000\nHi there!\n", {});
      said("jobplain", "Hello everyone. Hi there!", {});
      ok(view.nospeakers.text === "who knows" && (where === "player" || /no speaker names/.test(view.nospeakers.notes)), "a paid reply without speakers gives its text and says so" + say("nospeakers"));
      // The editor's card goes back to Text as soon as the model is known. An app keeps what it was given, so the run stops.
      if (where === "editor") said("gated", "plain words", {}); else ok(!of("gated").length && /can’t return that output/.test(view.gated.error), "an output the model doesn't list stops before anything is sent" + say("gated"));
      // "rate channels seconds", from the WAV header.
      const wavs = { heard: "48000 2 1", heardcut: "48000 2 0.5", cut: "48000 2 1", short: "48000 2 1", large: "24000 2 40", bed: "24000 2 40", tuned: "44100 2 30" };
      for (const id in wavs) ok(view[id].wav === wavs[id], `${id} is written as ${wavs[id]}` + say(id));
      ok(/^(44100|48000) 1 1(\.0\d*)?$/.test(view.pulled.wav), "Extract audio keeps the video's sound as it is" + say("pulled"));
      const large = sends.find((s) => s.body?.input === "large2"); ok(large && large.chars < 4.4 * 1024 * 1024, `a long clip is sent small enough (${large?.chars})`);
      const went = (id, want) => { const found = sends.filter((s) => s.body && (s.body.language === id || s.body.input === id || JSON.stringify(s.body.messages || "").includes(`"${id}"`))).map((s) => s.heard); ok(found.length && found.every((f) => f === want), `${id} goes out as ${want}, not ${found} (${where}, run ${round})`); };
      went("read", "16000 1 30"); went("said", "16000 1 1"); if (round % 2) went("cutjob", "16000 1 1"); went("covered", "44100 1 30"); went("listened", "16000 1 30"); went("large2", "24000 1 40"); went("whole", "44100 1 35"); went("short2", "48000 2 1");
      went("bit", "48000 2 1");
      if (where === "editor") ok(/mono at 44\.1 kHz/.test(view.covered.notes) && !view.short2.notes, "a smaller copy of a sound is mentioned" + say("covered"));
      const remix = (id, body) => { const s = sends.filter((x) => x.body?.input === id); ok(s.length === 1 && JSON.stringify(Object.entries(s[0].body).sort()) === JSON.stringify(Object.entries({ input: id, ...body }).sort()), `${id} is sent under the catalog's names (${where}, run ${round}: ${JSON.stringify(s)} ${JSON.stringify(view[id])})`); };
      const audio_url = "https://media.example.test/song.wav";
      remix("cover", { model: "t/modes", audio_url, music_mode: "cover", strength: 1 });
      remix("patch", { model: "t/modes", audio_url, music_mode: "repaint", repainting_start: 5, repainting_end: 9 });
      remix("short2", { model: "t/remix", audio: "data:audio/wav;base64…" });
      ok(!sends.some((s) => /^overfull/.test(s.body?.input)) && /too large to send/.test(view.overfull.error), "a sound and a text that are too large together are not sent" + say("overfull"));
      ok(sends.filter((s) => /^nearly/.test(s.body?.input) && s.chars < 4.4 * 1024 * 1024).length === 1 && view.nearly.audio, "and still go out when they fit" + say("nearly"));
      ok(/^(blob|data):/.test(view.scored.video), "a linked song that downloads becomes the soundtrack" + say("scored"));
      if (where === "editor") ok(/couldn’t download this file/.test(view.stills.error) && /couldn’t download this file/.test(view.joined.error), "a video the browser can't download isn't blamed on NanoGPT" + say("stills") + say("joined"));
      ok(!/nano-gpt/i.test(view.stills.error + view.joined.error) && view.stills.error && view.joined.error, "a blocked video never blames NanoGPT" + say("stills") + say("joined"));
      ok(/couldn’t download this file/.test(view.resized.error), "a picture the browser can't download says so" + say("resized"));
      ok(/video is too large/.test(view.watched.error) && !/Trim audio/.test(view.watched.error), "a video too large for a chat model isn't sent to Trim audio" + say("watched"));
      ok(/no sound/.test(view.silent.error), "a video without sound" + say("silent"));
      ok(/couldn’t download this file/.test(view.heardfar.error), "a song that a chat model can't be given says so in plain words" + say("heardfar"));
      const chats = sends.filter((s) => /chat/.test(s.path)).map((s) => JSON.stringify(s.body));
      ok(/set to Still image/.test(view.used.error) && !chats.some((c) => c.includes('"used"')), "a 3D picture wired as a video stops before anything is sent" + say("used"));
      ok(chats.filter((c) => !c.includes('"listened"')).length === 1 && chats.some((c) => c.includes('"both"') && /image_url/.test(c) && !/video/.test(c)) &&  view.both.text === "a picture", "a 3D step whose picture is wired too still runs" + say("both"));
      const spoken = (id, want, size) => { const { path, body: { input, ...rest } = {}, chars } = sends.find((s) => s.body?.input === id) || {}; ok(/speech/.test(path) && JSON.stringify(Object.entries(rest).sort()) === JSON.stringify(Object.entries(want).sort()) && (!size || Math.abs(chars - size) < 200) && view[id].audio, `${id}: the voice sample (${where}, run ${round}: ${chars} ${JSON.stringify(rest)} ${view[id].error})`); };
      const model = "voxtral-mini-tts-3-0", ref_audio = "UklGR";
      for (const s of sends) if (s.body?.ref_audio) s.body.ref_audio = s.body.ref_audio.slice(0, 5);   // "RIFF" in base64, with no "data:" in front
      spoken("mine", { model, ref_audio }, 512060); spoken("minute1", { model, ref_audio }, 1920060); spoken("memo", { model, ref_audio }); spoken("bit", { model, ref_audio }, 256060); spoken("preset", { model, voice: "amy" });
      spoken("cloned", { model: "t/clone", reference_audio_url: audio_url }); spoken("f5", { model: "f5-tts", ref_audio_url: audio_url }); spoken("empty", { model: "t/clone", voice: "amy" }); spoken("nocopy", { model: "t/voice" });
      ok(/couldn’t download this sound.*Save the sound and add it/.test(view.mute.error), "a song that doesn't download says what to do" + say("mute"));
      ok(/link doesn’t work any more.*HTTP 404/.test(view.gone.error), "a song whose link has expired isn't blamed on its site" + say("gone"));
    };
    const results = async (where, start, look, refuse) => {
      for (let round = 1; round <= 4; round++) {
        if (round === 3) { await until("!!window.NanoodleEngine"); await run("useLibrary(), 0"); }
        for (const [id, , , why] of REFUSED) {
          const said = await run(refuse(id)), sent = JSON.parse(await run("JSON.stringify(sends.splice(0))"));
          ok(why.test(said) && !sent.length, `${id}: refused before the text is paid for (${where}, run ${round}: ${said} ${JSON.stringify(sent)})`);
        }
        const cut = where === "editor" ? 'byId("cut")' : 'app.byId("cut")';
        await run(`window.slowCut = () => ${round % 2 === 0} && ${cut}?.out?.audio; ${start}`);
        ok(await run(`localStorage.getItem("ngpt_key") === "offline-key"`), `a refused status check keeps the key (${where}, run ${round})`);
        check(where, round, JSON.parse(await run("JSON.stringify(sends.splice(0))")), JSON.parse(await run(look)));
      }
    };
    const ids = JSON.stringify(CASES.map((c) => c[0])), graph = JSON.stringify(CASES);

    await open("/", "typeof catalogs !== 'undefined' && ['chat','audio'].every((k) => catalogs[k]?.length) && !!loadNjsEngine()");
    const places = await run(`${JSON.stringify(PLACES)}.map(({ row }) => { const m = normAudio(row); return ["remix", "music"].filter((k) => m[k]).join(); })`);
    PLACES.forEach(({ place, row }, i) => ok(places[i] === place, `the editor offers ${row.id} on ${place || "neither Music nor Remix"}, not on ${places[i] || "neither"}`));
    const still = `NODE_TYPES.render3d.run = async () => ({ image: "data:image/png;base64,iVBORw0KGgo=" }), 0`;
    await run(`applyGraphData(graphs(${JSON.stringify([...CASES, ...refusals])})), ${still}`);
    await results("editor", `runGroup(${ids}, undefined, true).then(() => 0)`,
      `Promise.all(${ids}.map(async (id) => { const n = byId(id), el = n.el; return [id, { ...n.out, wav: await wavOf(n.out.audio), notes: [...el.querySelectorAll(".result .fhint")].map((x) => x.textContent).join(" "), error: el.dataset.status === "done" ? "" : el.querySelector(".err")?.textContent || "status " + el.dataset.status }]; })).then((v) => JSON.stringify(Object.fromEntries(v)))`,
      (id) => `runGroup(["${id}"]).then(() => byId("${id}").el.querySelector(".err")?.textContent || "")`);
    // The voice can be picked until the sample's input holds something, on the card and in the app's form.
    const picker = () => run(`(() => { const pick = byId("empty").el.querySelector('[data-pfsel="voice"]'), drawn = document.querySelector("#wires").innerHTML; redraw(); return [pick.disabled, pick.parentElement.querySelector("[data-samplenote]")?.textContent, drawn === document.querySelector("#wires").innerHTML ? "" : "wires left behind"].join(); })()`);
    const locked = [await picker()]; for (const audio of ["P.stereo", '""']) { await run(`byId("none").fields.audio = ${audio}, save(), 0`); locked.push(await picker()); }
    ok(locked.join("|") === "false,,|true,The voice sample is used instead.,|false,,", `the card locks the voice only while a sample replaces it (${locked.join("|")})`);
    const noted = await run(`(() => { byId("none").fields.audio = P.stereo; const t = addNode("text", 0, 0, { text: "ben" }); connect(t.id, "text", "empty", "voice"); redraw(); const note = byId("empty").el.querySelector("[data-samplenote]"), seen = !!note?.offsetParent; graph.links.filter((l) => l.from.node === t.id).forEach((l) => removeLink(l.id)); byId("none").fields.audio = ""; save(); return seen; })()`);
    ok(noted, "and says so beside a voice that comes over a wire");

    await open("/play.html", "!!window.NoodleApp?.runGraph");
    await run(`window.app = NoodleApp.materialize(graphs(${graph})), window.small = NoodleApp.materialize(graphs(${JSON.stringify(refusals)})), NoodleApp.${still}`);
    await results("player", `window.seen = {}, NoodleApp.runGraph(app, { onStatus: (id, status, message) => { if (status === "error") seen[id] = message; } }).then(() => 0)`,
      `Promise.all(${ids}.map(async (id) => [id, { ...app.byId(id).out, wav: await wavOf(app.byId(id).out.audio), error: seen[id] || "" }])).then((v) => JSON.stringify(Object.fromEntries(v)))`,
      (id) => `NoodleApp.runGraph(small, { seeds: ["${id}"] }).then(() => "ran", (e) => e.message)`);
    await run(`window.NOODLE_GRAPH = graphs(${JSON.stringify(CASES.filter(([id]) => /^(none|words|empty)$/.test(id)))}), document.body.insertAdjacentHTML("beforeend", ["inputs", "status", "outputs"].map((id) => '<section id="app-' + id + '"></section>').join("")), NoodleApp.mount(), 0`);
    const asked = (link) => run(`(() => { const box = document.querySelector("#app-inputs [data-link]"), voice = [...document.querySelectorAll("#app-inputs .field")].find((f) => f.querySelector("label")?.textContent.trim() === "Voice"); box.value = "${link}"; box.dispatchEvent(new Event("change")); return voice ? !voice.hidden : "no field"; })()`);
    const shown = [await asked(""), await asked("https://media.example.test/me.wav"), await asked("")];
    ok(shown.join() === "true,false,true", `the app asks for a voice only without a sample (${shown})`);
  } catch (e) { ok(false, e.message); }
  finally { socket?.close(); proc.kill("SIGKILL"); server.close(); await new Promise((r) => proc.exitCode != null || proc.signalCode ? r() : proc.once("exit", r)); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); }
}
