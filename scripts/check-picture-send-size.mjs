#!/usr/bin/env node
/**
 * Pictures inside the send limit. A request over about 4.4 MB is refused, so a step makes its pictures fit first: all of
 * them together, keeping every pixel where it can, and it says so on the result when it could not. The sounds of a video
 * step share that room and never cost a picture its detail. An avatar never cuts its audio to a guessed length.
 * The first part runs the shared code of index.html and play.html on made-up pictures. The second part runs the real
 * editor and the real player in Chrome, each graph twice on the built-in senders and twice on the bundled library, and
 * looks at what they send, then stops a run or changes the account in the middle of the fitting. It is skipped when no browser is found. No key, no paid call: every reply is written here.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { inAllLanguages } from "./lib/editor-i18n.mjs";
import { videoRules } from "./lib/editor-vm.mjs";

const ROOT = resolve(import.meta.dirname, "..");
let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ picture-send-size: " + m); } };
const LIMIT = 4.4 * 1024 * 1024;

// ---- the shared code ----------------------------------------------------------------------
const blocks = ["index.html", "play.html"].map((page) => {
  const html = readFileSync(join(ROOT, page), "utf8"), i = html.indexOf("const PICTURE_ROOM = "), j = html.indexOf("// The pictures this step will really send", i);
  if (i < 0 || j < 0) { ok(false, page + " has no picture fitting"); return null; }
  return html.slice(i, j).split("\n").map((l) => l.trim()).join("\n");
});
if (blocks.every(Boolean)) {
  ok(blocks[0] === blocks[1], "the editor and the player share one copy");
  for (const [, s] of blocks[0].matchAll(/"((?:Pictures? sent|Used the first|This audio|These files)[^"]*)"/g)) ok(inAllLanguages(s), "not in all five languages: " + s);
  await shared();
  await sharedSounds();
}

// How the sounds of a step share the room with its pictures: a rate in mono for each, or 0 for as it is.
async function sharedSounds() {
  const code = ["index.html", "play.html"].map((page) => { const html = readFileSync(join(ROOT, page), "utf8"), i = html.indexOf("// The ways to send a sound of so many seconds"), j = html.indexOf("// Encode an AudioBuffer as a 16-bit", i); return i < 0 ? "" : html.slice(i, j).split("\n").map((l) => l.trim()).join("\n"); });
  ok(code[0] && code[0] === code[1], "both pages share the sounds the same way");
  if (!code[0]) return;
  const ROOM = LIMIT - 128 * 1024, share = new Function("PICTURE_ROOM", "SHARP_ROOM", "TRIM_CHARS_PER_SEC", "PICTURE_PORTS", "isLocalMedia", "textWeight", "urlToDataUrl", "sentPictures", code[0] + "\nreturn sharedSoundRoom;")
    (ROOM, 400000, 16000 * 8 / 3, { tvideo: /^ref\d*$/ }, (u) => /^data:/.test(u), () => 0, async (u) => u, (n, inp) => Object.keys(inp).filter((k) => /^ref\d/.test(k)).map((k) => ({ url: inp[k] })));
  const wav = (seconds, rate = 44100, channels = 2) => ({ seconds, rate, channels, full: Math.round(seconds * rate * channels * 8 / 3) + 82 }), file = (chars, seconds) => ({ seconds, rate: 48000, channels: 2, full: chars });
  const ask = async (sounds, pictures = [], more = {}) => {
    const inp = { ...more }; sounds.forEach((s, i) => { s.port = "refaudio" + (i + 1); inp[s.port] = "data:audio/wav;"; }); pictures.forEach((chars, i) => { inp["ref" + (i + 1)] = "data:image/png;".padEnd(chars, "A"); });
    const rates = await share({ type: "tvideo", fields: {} }, inp, sounds), used = sounds.reduce((sum, s, i) => sum + (rates[i] ? s.seconds * rates[i] * 8 / 3 : s.full), 0);
    return [rates.join(), Math.round(ROOM - used)];
  };
  const same = async (what, want, ...a) => { const [got, left] = await ask(...a); ok(got === want, `${what}: ${got}, not ${want}`); return left; };
  await same("a sound that fits stays as it is", "0", [wav(15)]);
  await same("30 s for a cover is 44.1 kHz", "44100", [wav(30)]);
  await same("two cuts share the room", "24000,44100", [wav(22), wav(22)]);
  ok(await same("two that only fit alone are made smaller", "44100,44100", [wav(15), wav(15)]) >= 0, "and then they fit together");
  // What one cut and a picture sent before, they still send: the picture has every byte, and only what it leaves goes to the sound.
  ok(await same("a large picture keeps its room", "24000", [wav(30)], [2.1e6]) >= 2.1e6, "the picture fits as it is");
  await same("a picture that must shrink anyway gets all but 16 kHz", "16000", [wav(30)], [9e6]);
  await same("a sound that fits stays whole beside a large picture", "0", [wav(15)], [9e6]);
  await same("unless it leaves next to nothing for the picture", "16000", [wav(18.9)], [9e6]);
  await same("a clip on another wire takes its room first", "16000", [wav(30)], [], { refvideo1: "data:video/mp4;".padEnd(3e6, "A") });
  await same("an MP3 is never made larger", "0,16000", [file(1e6, 60), wav(60)]);
  await same("a sound that can't get small enough is left to the sender", "0", [wav(400)]);
  await same("so is one without a known length", "0", [file(6e6, null)]);
}

async function shared() {
  // A made-up picture is "data:image/png;WIDTHxHEIGHT;OPAQUE,…". Its size as JPEG or WebP is pixels × quality × density.
  const picture = (w, h, chars, clear = 0) => `data:image/png;${w}x${h};${clear},`.padEnd(chars, "A");
  const track = "data:audio/mpeg;base64,".padEnd(3e6, "A"); let downloads = 0;
  const make = ({ density = 1, canvasMax = Infinity } = {}) => {
    class Image { set src(u) { const m = u.match(/;(\d+)x(\d+);(\d)/); queueMicrotask(() => { if (!m) return this.onerror(); [this.naturalWidth, this.naturalHeight, this.clear] = m.slice(1).map(Number); this.onload(); }); } }
    const canvas = () => {
      let drawn = null, dot = false; const c = { width: 0, height: 0 }, works = () => c.width * c.height <= canvasMax;
      const cx = { fillRect() { dot = works(); }, clearRect() { dot = false; }, drawImage(img) { if (works()) drawn = img; }, getImageData: (x, y, w) => ({ data: w === 1 ? [0, 0, 0, dot ? 255 : 0] : [0, 0, 0, drawn && !drawn.clear ? 255 : 0] }) };
      c.getContext = () => cx;
      c.toDataURL = (type, q) => type === "image/webp" && Math.max(c.width, c.height) > 16383 ? "data:," : drawn ? `data:${type};${c.width}x${c.height};${drawn.clear},`.padEnd(Math.round(c.width * c.height * q * density), "A") : `data:${type};blank,`;
      return c;
    };
    const canvasHasAlpha = (cx, w, h) => cx.getImageData(0, 0, w, h).data[3] < 255;
    return new Function("MEDIA_INLINE_MAX", "Image", "document", "canvasHasAlpha", "t", "urlToDataUrl", "chatModelCan", "fullPicture", "modelPictureLimit", "portIdx",
      videoRules + blocks[0] + "\nconst sentPictures = wiredPictures;\nreturn { PICTURE_ROOM, encodePicture, fitPictures, withFittedPictures, fitPortrait, fitForLibrary, notePictures, noteTrim, keepSentNotes, SENT_NOTES };")
      (LIMIT, Image, { createElement: canvas }, canvasHasAlpha, (s) => s, async (u) => /^https/.test(u) ? (downloads++, track) : u, () => true, async (u) => u, async () => null, (k) => +(k.match(/\d+$/) || [1])[0]);
  };
  const total = (list) => list.reduce((n, p) => n + p.url.length, 0);
  const { PICTURE_ROOM, fitPictures, withFittedPictures, fitPortrait, fitForLibrary, keepSentNotes, SENT_NOTES } = make();
  const small = picture(900, 900, 5e5), link = "https://cdn.example.test/a.png";
  ok((await fitPictures([small, link], PICTURE_ROOM)).every((p, i) => p.url === [small, link][i] && !p.w), "what fits keeps its bytes, and a link is left alone");
  let [p] = await fitPictures([picture(2000, 1500, 9e6)], PICTURE_ROOM);
  ok(p.w === 2000 && p.h === 1500 && /^data:image\/jpeg/.test(p.url), "an opaque picture becomes a JPEG with all its pixels");
  [p] = await fitPictures([picture(2000, 1500, 9e6, 1)], PICTURE_ROOM);
  ok(p.w === 2000 && /^data:image\/webp/.test(p.url), "a see-through picture keeps its transparency and its pixels");
  [p] = await fitPictures([picture(4000, 3000, 3e7)], PICTURE_ROOM);
  ok(p.w < 4000 && p.w > 2000 && Math.abs(p.w / p.h - 4 / 3) < 0.01 && p.url.length <= PICTURE_ROOM, `a picture that must shrink shrinks only as far as needed (${p.w} × ${p.h})`);
  const set = [picture(3000, 2000, 2e7), small, picture(2000, 2000, 1e7), picture(1500, 1000, 4e6)], fitted = await fitPictures(set, PICTURE_ROOM);
  ok(total(fitted) <= PICTURE_ROOM && total(fitted) > PICTURE_ROOM * 0.8 && fitted[1].url === small, "a set is fitted together: the small one is untouched and the room is used");
  ok(await fitPictures([picture(3000, 2000, 2e7)], 1000) === null, "no picture is shrunk to nothing");
  [p] = await make({ canvasMax: 5e6 }).fitPictures([picture(4000, 3000, 3e7)], PICTURE_ROOM);
  ok(p.w * p.h <= 5e6 && /jpeg;\d+x/.test(p.url), "a canvas over the browser's limit never sends a blank picture");

  [p] = await fitPictures([picture(17000, 300, 9e6, 1)], PICTURE_ROOM);
  ok(p.w === 16383 && /^data:image\/webp/.test(p.url), "a side too long for WebP is shortened, and never sent as an empty picture: " + p.url.slice(0, 40));

  // A chat model gets a linked track as bytes, so it counts. The link itself goes on: the sender downloads it and checks the reply.
  const chat = { type: "llm", fields: { model: "m" } }, song = "https://cdn.example.test/a.mp3";
  ok((await withFittedPictures(chat, { img1: small.slice(0, 1e5), audio: song })).audio === song && !downloads, "a small picture beside a linked track costs no extra download");
  let sent = await withFittedPictures(chat, { img1: picture(2000, 1500, 3e6), audio: song });
  ok(sent.audio === song && downloads === 1 && sent.img1.length + track.length <= PICTURE_ROOM, "a picture makes room for a linked track, and the link is passed on");
  const list = [picture(2000, 1500, 9e6), picture(1500, 1500, 9e6)], pair = [...list];
  sent = await withFittedPictures({ type: "edit", fields: {} }, { image: list, image2: small });
  ok(sent.image.length === 2 && sent.image.join("").length + sent.image2.length <= PICTURE_ROOM && list.every((u, i) => u === pair[i]), "a list of pictures in one port is fitted with the others, and its owner keeps the originals");

  const audio = track, n = { type: "lipsync", fields: { prompt: "hi" } };
  const portrait = await fitPortrait(n, picture(1400, 1400, 6e6), audio);
  ok(portrait.length + audio.length <= PICTURE_ROOM && /jpeg;/.test(portrait), "an avatar's portrait makes room for its audio");
  const refusal = await fitPortrait(n, picture(1400, 1400, 6e6), audio.padEnd(5e6, "A")).catch((e) => e.message);
  ok(/^This audio is too large to send\. .*Trim audio step to keep 95 seconds or less/.test(refusal), "too much audio is refused with a length that fits: " + refusal);
  // A "too large" answer from the provider is final: the bundled library must not send a shorter sound by itself.
  const page = {};
  new Function("window", readFileSync(join(ROOT, "vendor/njs-engine.js"), "utf8"))(page);
  let posts = 0;
  const ctx = { video: async () => { posts++; throw Object.assign(new Error("Request Entity Too Large"), { status: 413 }); } };
  fitForLibrary(ctx, n);
  const e = await page.NanoodleEngine.RUNNERS.lipsync({ ...n, fields: { ...n.fields, model: "m" } }, { image: portrait, audio }, ctx).catch((x) => x);
  ok(posts === 1 && e.message === "Request Entity Too Large", `a size refusal is final for the library: ${posts} request(s), ${e.message}`);
  const out = {}; n._sent = { pictures: "", audio: "x" }; keepSentNotes(n, out);
  ok(SENT_NOTES.get(out)?.join() === "x", "only real notes are kept with a result");
}

// ---- the editor and the player ----------------------------------------------------------
const chrome = process.env.NANOODLE_CHROMIUM || process.env.NANOODLE_CHROME ||
  ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => existsSync(p));
if (!chrome) console.log("⊘ picture-send-size: no Chrome, so only the shared code was checked");
else await browser();
console.log(failed ? `✗ check-picture-send-size: ${failed} failed` : `✓ check-picture-send-size: ${passed} checks${chrome ? "" : " (shared code only)"}`);
process.exit(failed ? 1 : 0);

// Runs in the page before anything else: canned NanoGPT replies, and every paid request kept for a look.
function stub() {
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "offline-key"); localStorage.setItem("njs_engine", "0");
  const video = (id, caps, params = {}, more = {}) => ({ id, name: id, object: "model", capabilities: { video_generation: true, ...caps }, pricing: { currency: "USD", per_second: 0.01 }, supported_parameters: { parameters: params }, ...more });
  const avatar = (id) => video(id, { image_to_video: true, audio_input: true }, {}, { architecture: { modality: "image+audio->video", input_modalities: ["image", "audio"], output_modalities: ["video"] }, tags: ["avatar"], category: "Avatars" });
  const lists = {
    "/api/v1/models": [{ id: "t/chat", name: "chat", capabilities: { vision: true }, architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] }, pricing: { prompt: 1, completion: 1 } }].flatMap((m) => [m, { ...m, id: "t/slow", name: "slow" }, { ...m, id: "t/hear", name: "hear", capabilities: { vision: true, audio_input: true }, architecture: { input_modalities: ["text", "image", "audio"], output_modalities: ["text"] } }]),
    "/api/v1/image-models": [{ id: "t/edit", name: "edit", capabilities: { image_generation: true, image_to_image: true, inpainting: true }, architecture: { input_modalities: ["text", "image"], output_modalities: ["image"] }, pricing: { per_image: 0.01 }, supported_parameters: { max_input_images: 4 } }].flatMap((m) => [m, { ...m, id: "t/pair", name: "pair" }]),
    "/api/v1/3d-models": [{ id: "t/views", name: "views", architecture: { input_modalities: ["image", "text"], output_modalities: ["3d"] }, pricing: { per_run: 0.1 }, supported_parameters: { parameters: { images: { type: "array", minItems: 2, maxItems: 4 }, style_image: { type: "text" } } } },
      { id: "tripo3d/segment", name: "segment", architecture: { input_modalities: ["3d"], output_modalities: ["3d"] }, pricing: { per_run: 0.1 }, supported_parameters: { parameters: {} } }],
    "/api/v1/video-models": [video("t/frames", { image_to_video: true, text_to_video: true, start_end_frames: true }, { last_image: { type: "string", label: "End frame" } }),
      video("t/refs", { image_to_video: true, text_to_video: true }, { reference_images: { type: "array", label: "Reference images", maxItems: 4 } }), avatar("t/avatar"), avatar("t/avatar-30s"),
      video("t/voices", { text_to_video: true }, { reference_images: { type: "array", label: "Reference images", maxItems: 4 }, reference_audios: { type: "array", label: "Reference audio", maxItems: 3 } }),
      video("t/change", { video_to_video: true }, { reference_images: { type: "array", label: "Reference images", maxItems: 4 } }, { architecture: { modality: "text+image+video->video", input_modalities: ["text", "image", "video"], output_modalities: ["video"] } })],
  };
  const real = window.fetch, json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
  window.posts = [];
  window.fetch = async (input, opt = {}) => {
    const u = new URL(String(input.url || input), location.href);
    if (u.origin === location.origin || /^(blob|data):/.test(u.protocol)) return real(input, opt);
    if (u.href === window.P?.gone) return new Response("<html>Access denied</html>", { status: 403, headers: { "Content-Type": "text/html" } });
    if (u.href === window.P?.track) { const b = new Uint8Array(24e5); b.set([73, 68, 51, 3]); return new Response(b, { headers: { "Content-Type": "application/octet-stream" } }); }   // an MP3 under a generic type
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Failed to fetch");
    if ((opt.method || "GET") === "GET") return u.pathname.startsWith("/api/video/status") ? json({ data: { status: "COMPLETED", output: { kind: window.shapes?.has(u.searchParams.get("requestId")) ? "3d" : "", video: { url: location.origin + "/clip.mp4" } } } }) : json({ data: lists[u.pathname] || [] });
    if (!/generate-video|images\/|chat\/completions/.test(u.pathname)) return json({});
    const body = JSON.parse(opt.body); body.size_ = opt.body.length; window.posts.push(body);
    if (body.model === "t/avatar-30s" && body.audioDataUrl === window.P.speech) return json({ error: { code: "INVALID_AUDIO_DURATION", message: "Audio duration must be up to 30 seconds" } }, 400);
    if (body.model === "t/pair") return json({ data: [P.big, P.other].map((x) => ({ b64_json: x.split(",")[1] })), cost: 0 });
    if (body.model === "t/slow") await new Promise((r) => { window.release = r; });
    if (body.model_url || body.model === "t/views") (window.shapes ||= new Set()).add("r" + window.posts.length);
    if (/generate-video/.test(u.pathname)) return json({ runId: "r" + window.posts.length, status: "pending", cost: 0 });
    return /chat/.test(u.pathname) ? json({ choices: [{ message: { content: "ok" } }], usage: {} }) : json({ data: [{ b64_json: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" }], cost: 0 });
  };
  const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms >= 2000 && ms <= 6000 ? 20 : ms, ...a);   // no waiting between polls

  // Something that happens while a picture is being fitted.
  const encode = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function (...a) { const f = window.onFit; if (f && a[0] !== "image/png") { window.onFit = null; f(); } return encode.apply(this, a); };

  // Noise is the worst case for a PNG: a picture of modest size is over the limit, which keeps this quick.
  const draw = (w, h, clear, type = "image/png", q) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"), d = x.createImageData(w, h); let s = w + h;
    for (let j = 0; j < d.data.length; j++) d.data[j] = j % 4 === 3 ? (clear && j / 4 % w < w / 8 ? 0 : 255) : (s = (s * 1103515245 + 12345) & 0x7fffffff) >> 16 & 127;
    x.putImageData(d, 0, 0); return c.toDataURL(type, q);
  };
  const spot = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.fillRect(0, 0, w, h); x.fillStyle = "#fff"; x.fillRect(w / 4, h / 4, w / 3, h / 3); return c.toDataURL("image/png"); };
  const tone = (secs, rate) => {
    const b = new Uint8Array(44 + secs * rate * 2), v = new DataView(b.buffer), str = (o, t) => [...t].forEach((c, i) => b[o + i] = c.charCodeAt(0));
    str(0, "RIFF"); v.setUint32(4, b.length - 8, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, b.length - 44, true);
    for (let i = 0; i < secs * rate; i++) v.setInt16(44 + i * 2, 8000 * Math.sin(i / 9), true);
    let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    return "data:audio/wav;base64," + btoa(s);
  };
  window.pictures = () => window.P = { gone: "https://media.example.test/gone", track: "https://media.example.test/track", mesh: "data:model/gltf-binary;base64," + "AAAA".repeat(1115e3), wide: draw(17000, 120, true), clip: "data:video/mp4;base64," + "AAAA".repeat(3e5), big: draw(1600, 1000), other: draw(1500, 1100), clear: draw(1300, 1200, true), small: draw(300, 200), huge: draw(2600, 1800, false, "image/jpeg", 0.98), mask: spot(400, 250), speech: tone(90, 8000), long: tone(120, 24000), tune: tone(50, 44100) };
  window.graphs = (cases) => {   // one graph with every case, its inputs side by side
    const nodes = [], links = [];
    cases.forEach(([id, type, fields, wires], i) => {
      nodes.push({ id, type, x: 900, y: 500 * i, fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, k === "mask" ? P[v] : v])) });
      Object.entries(wires).forEach(([port, name], j) => {
        const [other, out] = name.split(":"), kind = /^(audio|video|model)$/.test(port) ? port : "image", from = out ? other : id + "_" + port;   // "step:port" is another step of this graph
        if (out) return links.push({ id: "l_" + id + port, from: { node: other, port: out }, to: { node: id, port } });
        const link = /^https:/.test(P[name]);   // an upload step keeps no links, so a text step hands them over
        if (link) nodes.push({ id: from, type: "text", x: 300 * j, y: 500 * i, fields: { text: P[name] } });
        else nodes.push({ id: from, type: { audio: "aupload", video: "vupload", image: "upload", model: "mupload" }[kind], x: 300 * j, y: 500 * i, fields: { [kind]: P[name] } });
        links.push({ id: "l_" + from, from: { node: from, port: link ? "text" : kind }, to: { node: id, port } });
      });
    });
    return { v: 1, nodes, links };
  };
  const media = async (u) => {
    if (typeof u !== "string" || !/^data:image/.test(u)) return { kind: String(u).slice(0, 14), chars: String(u).length, rate: /^data:audio\/wav/.test(u) ? new DataView(Uint8Array.from(atob(u.split(",")[1].slice(0, 60)), (c) => c.charCodeAt(0)).buffer).getUint32(24, true) : undefined, same: Object.keys(P).find((k) => P[k] === u) };
    const i = new Image(); await new Promise((r, no) => { i.onload = r; i.onerror = no; i.src = u; });
    const c = document.createElement("canvas"); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext("2d"); x.drawImage(i, 0, 0);
    return { kind: u.slice(5, u.indexOf(";")), size: i.naturalWidth + " × " + i.naturalHeight, clear: x.getImageData(2, 2, 1, 1).data[3] < 255, chars: u.length, same: Object.keys(P).find((k) => P[k] === u) };
  };
  window.sent = async () => Promise.all(window.posts.splice(0).map(async (b) => {
    const found = []; const walk = async (v) => { if (typeof v === "string") { if (/^data:/.test(v)) found.push(await media(v)); } else if (v && typeof v === "object") for (const k in v) await walk(v[k]); };
    await walk(b); return { text: JSON.stringify(b, (k, v) => typeof v === "string" && v.length > 300 ? "" : v), chars: b.size_, media: found };
  }));
  // Which engine ran: the library's own runners are counted.
  window.useLibrary = () => { const E = window.NanoodleEngine; window.byLibrary = 0; for (const k of Object.keys(E.RUNNERS)) { const f = E.RUNNERS[k]; E.RUNNERS[k] = function (...a) { window.byLibrary++; return f.apply(this, a); }; } localStorage.removeItem("njs_engine"); };
}

async function browser() {
  const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp" };
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname, file = resolve(ROOT, "." + (path === "/" ? "/index.html" : path));
    if (!file.startsWith(ROOT + sep) || path === "/sw.js") return res.writeHead(404).end();
    try { const body = readFileSync(file); res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream" }).end(body); } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = "http://localhost:" + server.address().port, profile = mkdtempSync(join(tmpdir(), "nanoodle-picture-size-"));
  const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--password-store=basic", "--use-mock-keychain", "--window-size=1366,900",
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
    const until = async (expression, ms = 90000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 60))) if (await run(expression).catch(() => false)) return; throw new Error("Timed out: " + expression); };
    await send("Runtime.enable"); await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `(${stub})();` });
    const open = async (path, ready) => { await send("Page.navigate", { url: origin + path }); await until(`(${ready}) && (typeof appWorkspaceReady === "undefined" || appWorkspaceReady)`); await run("pictures(), 0"); };

    // id, type, fields, wires. The id is also the prompt, so a request can be told from the others.
    const CASES = [
      ["one", "edit", { model: "t/edit", prompt: "one" }, { image: "big" }],
      ["glass", "edit", { model: "t/edit", prompt: "glass" }, { image: "clear" }],
      ["set", "edit", { model: "t/edit", prompt: "set" }, { image: "big", image2: "small", image3: "other", image4: "clear" }],
      ["tiny", "edit", { model: "t/edit", prompt: "tiny" }, { image: "small" }],
      ["paint", "inpaint", { model: "t/edit", prompt: "paint", mask: "mask" }, { image: "big" }],
      ["look", "vision", { model: "t/chat", q: "look" }, { image: "big" }],
      ["chat", "llm", { model: "t/chat", prompt: "chat" }, { img1: "big", img2: "other" }],
      ["wide", "edit", { model: "t/edit", prompt: "wide" }, { image: "wide" }],
      ["pair", "edit", { model: "t/pair", prompt: "pair" }, { image: "small" }],
      ["list", "edit", { model: "t/edit", prompt: "list" }, { image: "pair:images" }],
      ["gone", "llm", { model: "t/hear", prompt: "gone" }, { img1: "small", audio: "gone" }],
      ["hear", "llm", { model: "t/hear", prompt: "hear" }, { img1: "big", audio: "track" }],
      ["frames", "ivideo", { model: "t/frames", prompt: "frames" }, { image: "huge", endframe: "huge" }],
      ["refs", "tvideo", { model: "t/refs", prompt: "refs" }, { ref1: "big", ref2: "other", ref3: "clear" }],
      ["change", "vedit", { model: "t/change", prompt: "change" }, { video: "clip", ref1: "big", ref2: "other" }],
      ["talk", "lipsync", { model: "t/avatar", prompt: "talk" }, { image: "big", audio: "speech" }],
      ["short", "lipsync", { model: "t/avatar-30s", prompt: "short" }, { image: "small", audio: "speech" }],
      ["song", "lipsync", { model: "t/avatar", prompt: "song" }, { image: "small", audio: "long" }],
      // Two cuts that are too long for full sound, and one next to a picture. Each used to take the whole request for itself.
      ["cut1", "trim", { start: 0, length: 40 }, { audio: "tune" }], ["cut2", "trim", { start: 5, length: 40 }, { audio: "tune" }],
      ["duet", "tvideo", { model: "t/voices", prompt: "duet" }, { refaudio1: "cut1:audio", refaudio2: "cut2:audio" }],
      ["solo", "tvideo", { model: "t/voices", prompt: "solo" }, { refaudio1: "cut1:audio", ref1: "other" }],
    ];
    // Only the editor runs 3D steps. The picture is left over from another model: this one takes a 3D file only.
    const EDITOR = [...CASES, ["mesh", "model3d", { model: "tripo3d/segment" }, { image: "big", model: "mesh" }], ["views", "model3d", { model: "t/views", prompt: "views" }, { image: "big", image2: "other", reference: "small" }]];
    const check = (where, posts, view, library) => {
      const of = (id) => posts.filter((p) => p.text.includes(`"${id}"`)), pics = (p) => p.media.filter((m) => m.size), note = (id) => view[id].notes.join(" | ");
      const say = (id) => ` (${where}: ${JSON.stringify(of(id).map((p) => [p.chars, p.media]))} ${JSON.stringify(view[id])})`;
      const once = (id, count, sizes) => { const p = of(id); ok(p.length === 1 && p[0].chars <= LIMIT && pics(p[0]).length === count && !view[id].error, `${id} is sent once, inside the limit, with every picture` + say(id));
        if (sizes) ok(p[0] && pics(p[0]).map((m) => m.size).join() === sizes && !note(id), `${id} keeps every pixel, so it has no note` + say(id)); return p[0] ? pics(p[0]) : []; };
      const [one] = once("one", 1, "1600 × 1000"); ok(one?.kind === "image/jpeg", "an opaque PNG is sent as JPEG" + say("one"));
      const [glass] = once("glass", 1, "1300 × 1200"); ok(glass?.clear && /webp|png/.test(glass.kind), "a see-through picture stays see-through" + say("glass"));
      const set = once("set", 4, "1600 × 1000,300 × 200,1500 × 1100,1300 × 1200"); ok(set[1]?.same === "small" && set[3]?.clear, "a small picture in a set keeps its bytes, in its place" + say("set"));
      ok(once("tiny", 1)[0]?.same === "small" && !note("tiny"), "a small picture keeps its bytes" + say("tiny"));
      const paint = once("paint", 2); ok(paint[0]?.size === "1600 × 1000" && paint[1]?.size === paint[0].size, "a mask matches the picture that is sent" + say("paint"));
      once("look", 1, "1600 × 1000"); once("chat", 2, "1600 × 1000,1500 × 1100"); once("refs", 3, "1600 × 1000,1500 × 1100,1300 × 1200"); once("change", 2, "1600 × 1000,1500 × 1100");
      const [wide] = once("wide", 1); ok(wide?.size === "16383 × 116" && wide.clear && note("wide") === "Picture sent at 16383 × 116 to fit the size limit.", "a see-through picture too long for WebP arrives, as long as WebP can be" + say("wide"));
      once("list", 2, "1600 × 1000,1500 × 1100");
      ok(of("gone").length === 0 && /403/.test(view.gone.error), "a refused audio link stops before a paid request" + say("gone"));
      const [hear] = of("hear"); ok(once("hear", 1).length === 1 && (!library || hear?.text.includes('"format":"mp3"')), "a picture makes room for a linked track, whose format comes from its bytes" + say("hear"));
      if (view.views) once("views", 3, "1600 × 1000,1500 × 1100,300 × 200");
      if (view.mesh) ok(posts.filter((p) => p.text.includes("tripo3d/segment") && !pics(p).length).length === 1 && !note("mesh"), "a picture a 3D step won't send takes no room and has no note" + say("mesh"));
      const frames = once("frames", 2);
      ok(frames.every((m) => parseInt(m.size) > 1000 && parseInt(m.size) < 2600) && note("frames") === `Pictures sent at ${frames.map((m) => m.size).join(", ")} to fit the size limit.`, "frames that had to shrink say so on the result" + say("frames"));
      const talk = of("talk"); ok(talk.length === 1 && talk[0].chars <= LIMIT && talk[0].media.some((m) => m.same === "speech") && pics(talk[0])[0]?.size === "1600 × 1000" && !note("talk"), "an avatar gets all 90 s of audio, and the portrait makes room" + say("talk"));
      const short = of("short"); ok(short.length === 2 && !short[1].media.some((m) => m.same === "speech") && note("short") === "Used the first 30 s of 90 s of audio.", "a model's own audio limit is met, and the result says so" + say("short"));
      const rates = (id) => of(id).flatMap((p) => p.media.map((m) => m.rate).filter(Boolean)).join();
      const duet = of("duet"); ok(duet.length === 1 && duet[0].chars <= LIMIT && rates("duet") === "16000,24000" && note("duet") === "Sound sent in mono at 16 / 24 kHz to fit the size limit.", "two cuts share one request" + say("duet"));
      const solo = of("solo"); ok(solo.length === 1 && solo[0].chars <= LIMIT && pics(solo[0])[0]?.size === "1500 × 1100" && /^(16000|24000)$/.test(rates("solo")) && /^Sound sent in mono at (16|24) kHz/.test(note("solo")), "a cut leaves the picture its detail" + say("solo"));
      ok(of("song").length === 0 && /This audio is too large to send\. Use the Trim audio step to keep \d+ seconds or less/.test(view.song.error), "audio that can't fit stops before a paid request" + say("song"));
    };
    const results = async (where, start, look) => {
      for (let round = 0; round < 4; round++) {
        if (round === 2) { await until("!!window.NanoodleEngine"); await run("useLibrary(), 0"); }
        await run(start); const view = JSON.parse(await run(look)), posts = JSON.parse(await run("sent().then(JSON.stringify)"));
        check(`${where}, run ${round + 1}`, posts, view, round > 1);
      }
      ok(await run("window.byLibrary") > 10, where + ": the later runs used the bundled library");
    };

    await open("/", "typeof catalogs !== 'undefined' && ['chat','image','video'].every((k) => catalogs[k]?.length) && !!loadNjsEngine()");
    await run(`applyGraphData(graphs(${JSON.stringify([...EDITOR, ["wait", "llm", { model: "t/slow", prompt: "wait" }, {}]])})), 0`);
    await results("editor", `runGroup(${JSON.stringify(EDITOR.map((c) => c[0]))}, undefined, true).then(() => 0)`,
      `JSON.stringify(Object.fromEntries(${JSON.stringify(EDITOR.map((c) => c[0]))}.map((id) => { const el = byId(id).el; return [id, { notes: [...el.querySelectorAll(".result .fhint")].map((x) => x.textContent), error: el.dataset.status === "done" ? "" : el.querySelector(".err")?.textContent || "status " + el.dataset.status }]; })))`);
    // Loading a cut as media can take too long on a busy computer. Its length is in the file as well.
    {
      const [sent, said] = await run(`(async () => { const real = cleanVoiceMediaSeconds; cleanVoiceMediaSeconds = async () => null; posts.length = 0; await runGroup(["duet"], undefined, true); cleanVoiceMediaSeconds = real; return [posts.length, byId("duet").el.querySelector(".result").innerText]; })()`);
      ok(sent === 1 && /Sound sent in mono at 16 \/ 24 kHz/.test(said), `two cuts share one request when no media loads in time (${sent} sent, ${said.slice(0, 200)})`);
    }
    // Stop, or another account, while the pictures are fitted. Another Play is under way: its signal must not stand in for the stopped one.
    for (const engine of ["0", "1"]) for (const [what, act] of [["Stop", "stopNodeRun('one')"], ["another account", "localStorage.setItem('ngpt_key', 'other-key')"]]) {
      await run(`localStorage.setItem("ngpt_key", "offline-key"); localStorage.setItem("njs_engine", "${engine}"); posts.length = 0; release = null; window.waiting = runGroup(["wait"], undefined, true); 0`); await until("!!release");
      const [count, status] = await run(`(async () => { window.onFit = () => ${act}; await runGroup(["one"], undefined, true); return [posts.length - 1, byId("one").el.dataset.status + " " + byId("one").el.innerText]; })()`);
      ok(count === 0 && (what === "Stop" ? /stopped/ : /account changed/).test(status) && !await run("!!window.onFit"), `editor, njs_engine ${engine}: ${what} during the fitting means nothing is sent (${count} sent, ${status.slice(-200)})`);
      await run("release(), waiting.then(() => 0)");
    }

    // The player's engine, mounted on a bare app page.
    await open("/play.html", "!!window.NoodleApp?.mount");
    const mount = (cases) => run(`{ document.body.innerHTML = '<button id="app-run">Run</button><div id="app-status"></div><div id="app-output"></div>'; window.NOODLE_GRAPH = graphs(${JSON.stringify(cases)}); NoodleApp.mount(); }`);
    const play = `(async () => { document.querySelector("#app-output").innerHTML = ""; const b = document.querySelector("#app-run"); b.click(); while (b.classList.contains("stop") || /Stop/.test(b.textContent)) await new Promise((r) => setTimeout(r, 50)); })()`;
    await mount(CASES);
    await results("player", play, `JSON.stringify(Object.fromEntries(${JSON.stringify(CASES.map((c) => c[0]))}.map((id) => { const card = document.querySelector('#app-output [data-node="' + id + '"]'); return [id, { notes: [...card?.querySelectorAll(".sentnote") || []].map((x) => x.textContent), error: card ? "" : "no result: " + document.body.innerText.slice(0, 900) }]; })))`);
    await open("/play.html", "!!window.NoodleApp?.mount"); await mount([CASES[0]]);
    for (const engine of ["0", "1"]) {
      await run(`localStorage.setItem("ngpt_key", "offline-key"); localStorage.setItem("njs_engine", "${engine}"); posts.length = 0; window.onFit = () => localStorage.setItem("ngpt_key", "other-key"); 0`); await run(play);
      const [count, status] = await run("[posts.length, document.body.innerText.slice(0, 400)]");
      ok(count === 0 && /account changed/.test(status), `player, njs_engine ${engine}: another account during the fitting means nothing is sent (${count} sent, ${status})`);
    }
  } catch (e) { ok(false, e.message); }
  finally { socket?.close(); proc.kill("SIGKILL"); server.close(); await new Promise((r) => proc.exitCode != null || proc.signalCode ? r() : proc.once("exit", r)); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); }
}
