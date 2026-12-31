#!/usr/bin/env node
/**
 * The free media steps (vendor/media-tools): Composite images, Mask, Mix audio, Trim video, Overlay video (more in check-overlay-video), and the Soundtrack step that keeps a video's own sound.
 * First the parts that are plain arithmetic, and that every surface knows the steps. Then the real editor, the real player and
 * a downloaded app run them in Chrome, and so does the closed frame that holds an app on nanoodle.com/play, under the site's own
 * headers. That part is skipped when no browser is found. No key, no request leaves this computer.
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as tools from "../vendor/media-tools/media-tools.mjs";
import { nodes as icons } from "./lib/brand-icons.mjs";
import { chrome, withPage } from "./lib/chrome-page.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";
import { loadEngine } from "./play-engine.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ media-tools: " + m); } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}\n    got:  ${JSON.stringify(a)}\n    want: ${JSON.stringify(b)}`);
const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const source = read("vendor/media-tools/media-tools.mjs"), editor = read("index.html"), player = read("play.html");

// Overlap is rounded once on the same 30 fps clock as the executors.
{
  same(tools.transitionTiming(3, 3, 1), { overlap: 30, start: 60, frames: 150 }, "a five-second transition");
  same(tools.transitionTiming(2 / 30, 1, 10), { overlap: 1, start: 1, frames: 31 }, "even short clips keep both ends");
  same(tools.transitionTiming(1, 2 / 30, 10), { overlap: 1, start: 29, frames: 31 }, "the other clip can be shorter");
  let message;
  try { tools.transitionTiming(1 / 30, 2, 1); } catch (error) { message = error.message; }
  ok(message?.includes("at least two frames"), "reject a one-frame clip");
  for (const effect of [false, 0, ["wipeleft"], "fade"]) {
    const why = await tools.transitionVideo("a", "b", { effect }).catch(error => error.message);
    same(why, "Choose Crossfade or a wipe direction.", "a named transition effect is required");
  }
  for (const duration of [true, [1], 0, 11]) {
    const why = await tools.transitionVideo("a", "b", { duration }).catch(error => error.message);
    same(why, "Set the overlap from 0.1 to 10 seconds.", "a numeric overlap is required");
  }
}

// Header and first two parameter sets from a Firefox export. Video → frames
// needs a valid decoder configuration even when the player can work without it.
{
  const description = vm.runInNewContext(source.replace(/^export /gm, "") + "\nencoderDescription");
  const bytes = text => Uint8Array.from(Buffer.from(text, "hex"));
  const sps = "6742c034d9005005ba10000003001001e84800f1832480", pps = "68cb8cb2";
  const picture = bytes("00000017" + sps + "00000004" + pps + "000000026580");
  const repeated = bytes("0142c0340301001867" + sps + "01000568" + pps);
  const expected = bytes("0142c034ffe10017" + sps + "010004" + pps);
  same([...description(repeated, picture)], [...expected], "both parameter sets match the first picture");
  ok(description(expected, picture) === expected, "keep a correct encoder record untouched");
  for (const input of [picture.slice(0, 31), picture.with(9, 1), picture.with(34, 0), picture.slice(27)])
    ok(description(repeated, input) === repeated, "leave unconfirmed or incomplete parameter sets alone");
}

// A busy browser can skip the last few presentation callbacks before a trim ends.
// The encoder uses the next timestamp for each duration, and the supplied end for the final frame.
{
  const play = vm.runInNewContext(source.replace(/^export /gm, "") + "\nplayFrames", { performance, setTimeout });
  const video = {
    requestVideoFrameCallback(next) { this.next = next; },
    play() { for (const mediaTime of [0.7, 1.2, 2.08, 2.28]) this.next(0, { mediaTime }); },
    pause() {},
  };
  const frames = [];
  await play(video, { start:0.701, end:2.201 }, (_, from, to) => frames.push({from, to}), () => 0);
  same(frames.map(f => f.from), [0.7, 1.2, 2.08], "playback stops before the first frame beyond the trim endpoint");
  same(frames.at(-1).to, 2.201, "a dropped callback never shortens the selected video range");
}

// A paused video can report loadeddata or seeked while drawImage still has
// nothing (or the old frame). Deliver each real picture one task later.
{
  const draws = [];
  const video = {
    videoWidth: 320, videoHeight: 180, duration: 1, style: {}, isConnected: false,
    requestVideoFrameCallback(fn) { this.next = fn; return 1; },
    cancelVideoFrameCallback() { this.next = null; },
    show(mediaTime) { this.picture = mediaTime; this.next?.(0, { mediaTime }); },
    set src(_) { this.picture = null; setTimeout(() => this.show(0)); this.onloadeddata(); },
    set currentTime(t) { this.onseeked(); setTimeout(() => this.show(t)); },
    load() {}, removeAttribute() {}, remove() { this.isConnected = false; }
  };
  const canvas = { getContext: () => ({ drawImage: v => draws.push(v.isConnected ? v.picture : null) }) };
  const document = { createElement: tag => tag === "video" ? video : canvas, body: { append(v) { v.isConnected = true; } } };
  const still = vm.runInNewContext(source.replace(/^export /gm, "") + "\noverlayStill", { document, performance, setTimeout, clearTimeout });
  await still("blob:first", 0);
  await still("blob:later", .5);
  same(draws, [0, .5], "overlay previews wait for the first picture and skip the previous picture after a seek");
  ok(!video.isConnected, "the preview releases its hidden video after drawing");
}

// ---- where pictures go ----------------------------------------------------------------
const plan = (sizes, fields) => { const p = tools.compositePlan(sizes.map(([w, h]) => ({ w, h })), fields); return [p.width, p.height, ...p.places.map((r) => [r.x, r.y, r.w, r.h].join())]; };
same(plan([[100, 100], [100, 100]], { layout: "layer", x2: "0x20", y2: "25px", y: 80, scale2: [20] }),
  [100, 100, "0,0,100,100", "16,40,50,50"], "a malformed layer value inherits the shared setting like the CLIs");
const two = [[400, 200], [100, 100]];
same(plan(two, {}), [400, 600, "0,0,400,200", "0,200,400,400"], "without a layout, one under the other as wide as the widest (the libraries' default)");
same(plan(two, { layout: "over", gap: "10" }), [400, 610, "0,0,400,200", "0,210,400,400"], "with a gap between them");
same(plan(two, { layout: "row", gap: 5 }), [605, 200, "0,0,400,200", "405,0,200,200"], "side by side, as tall as the tallest");
same(plan([...two, [50, 200]], { layout: "grid", gap: 4 }), [804, 404, "0,0,400,200", "504,0,200,200", "175,204,50,200"], "a grid of cells as large as the largest");
same(plan(two, { layout: "layer" }), [400, 200, "0,0,400,200", "150,50,100,100"], "on top: half of what fits, in the middle");
same(plan(two, { layout: "layer", scale: 100, x: 100, y: 0 }), [400, 200, "0,0,400,200", "200,0,200,200"], "100% is as large as fits, and 100% across ends at the right edge");
same(plan([[300, 300], [300, 300], [300, 300]], { layout: "layer", scale: "100", x: "0", y: "100" }), [300, 300, "0,0,300,300", "0,0,300,300", "0,0,300,300"], "layers of one size land exactly on each other");

{
  const plate = { w: 400, h: 200 }, sticker = { w: 80, h: 80 };
  const fields = { layout: "layer", x: "0", y: 0, scale: 25, x3: "100", y3: "100", scale3: 50, z3: 1, z2: 2 };
  const { places, order } = tools.compositePlan([plate, sticker, sticker], fields);
  same(places.slice(1), [{ x: 0, y: 0, w: 50, h: 50 }, { x: 300, y: 100, w: 100, h: 100 }], "equal-sized stickers can move and scale independently, including legacy defaults");
  same(order, [0, 2, 1], "drawing order can change without swapping sockets");
  same(tools.compositePlan([plate, { ...sticker, slot: 3 }], fields).places[1], places[2], "a blank optional socket never shifts a later sticker's position");
}

// ---- where a mask is white -----------------------------------------------------------------
{
  const white = (rows, fields, ink = [255, 255, 255]) => {   // rows of 0-9: how solid each pixel is
    const w = rows[0].length, data = rows.flatMap((r) => [...r].flatMap((c) => [...ink, Math.round(c * 255 / 9)]));
    try { const on = tools.maskOf(data, w, rows.length, fields); return rows.map((_, y) => [...on.slice(y * w, y * w + w)].join("")); } catch (e) { return e.message; }
  };
  const dot = ["00000", "00000", "00900", "00000", "00000"];
  same(white(["0459"]), ["0011"], "white from half solid on");
  same([white(["0459"], { level: 100 }), white(["0459"], { level: "10" }), white(["0459"], { invert: true })], [["0001"], ["0111"], ["1100"]], "the cut-off moves it, and it can be swapped");
  same(white(dot, { grow: 1 }), ["00000", "00100", "01110", "00100", "00000"], "it grows by a pixel all round");
  same(white(dot, { grow: 2 }), ["00100", "01110", "11111", "01110", "00100"], "and stays round");
  same(white(dot, { grow: 1, invert: true }), ["11111", "11111", "11111", "11111", "11111"], "swapped first, then grown");
  same(white(dot, { grow: -1, invert: "true" }), ["11111", "11011", "10001", "11011", "11111"], "less than nothing narrows it, and the edge of the picture takes nothing away");
  same([white(["99"], { from: "brightness" }, [200, 200, 200]), white(["90"], { from: "brightness" }, [200, 200, 200]), white(["99"], { from: "brightness", invert: true }, [255, 0, 0])], [["11"], ["10"], ["11"]], "brightness: grey, see-through and red");
  same([white(["99"]), white(["00"]), white(dot, { grow: -1 })], ["This picture has no see-through parts. Connect a cutout, or go by brightness instead.", "Nothing is white in this mask. Change the cut-off, or swap black and white.", "Nothing is white in this mask. Change the cut-off, or swap black and white."], "what can't work says so");
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, w = 37, h = 23, on = Array.from({ length: w * h }, () => rnd() < 0.02), data = on.flatMap((v) => [0, 0, 0, v ? 255 : 0]);
  for (const r of [3, 8]) ok(tools.maskOf(data, w, h, { grow: r }).every((v, i) => v === +on.some((o, j) => o && (i % w - j % w) ** 2 + ((i / w | 0) - (j / w | 0)) ** 2 <= r * r)), `${r} pixels in every direction`);
}

// ---- when sounds play, and how loud -----------------------------------------------------
const mix = (fields, ...sounds) => tools.mixPlan(sounds.map(([port, seconds]) => ({ port, seconds })), fields);
same(mix({}, ["audio", 3], ["audio2", 5]), { seconds: 5, parts: [{ at: 0, gain: 1 }, { at: 0, gain: 1 }] }, "together, at full volume, until the longest ends");
same(mix({ volume2: "25", start: 2 }, ["audio", 4], ["audio2", 5]), { seconds: 6, parts: [{ at: 2, gain: 1 }, { at: 0, gain: .25 }] }, "a voice that starts later over quieter music");
same(mix({ mode: "sequence", start2: 9, volume3: 0 }, ["audio", 3], ["audio2", 5], ["audio3", 1]), { seconds: 9, parts: [{ at: 0, gain: 1 }, { at: 3, gain: 1 }, { at: 8, gain: 0 }] }, "one after another ignores the start times");
same(mix({ volume3: 50 }, ["audio", 1], ["audio3", 1]).parts[1].gain, .5, "a volume belongs to its socket, also when one is left open");

// ---- how small a video has to be ---------------------------------------------------------
const small = (width, height, seconds, more) => { const p = tools.trimPlan({ width, height, seconds, ...more }); return [p.width + "x" + p.height, p.fps, p.bitrate * seconds / 8 <= 2.8e6]; };
same([small(1920, 1080, 4, { fps: 60 }), small(1920, 1080, 8), small(1080, 1920, 30), small(832, 480, 5, { fps: 24 }), small(1920, 1080, 90, { sound: 5e5 })],
  [["1920x1080", 30, true], ["1280x720", 30, true], ["360x640", 30, true], ["832x480", 24, true], ["360x202", 30, true]], "a longer part gets a smaller picture, and fits");
same([small(1000, 563, 60, { size: "keep", fps: 60 }).slice(0, 2), small(1080, 1920, 60, { size: "1280" }).slice(0, 2), small(640, 360, 60, { size: 1280 }).slice(0, 2)], [["1000x564", 60], ["720x1280", 30], ["640x360", 30]], "or the size that was asked for, never larger than the video");
ok((() => { try { small(1920, 1080, 600); } catch (e) { return /too long to fit in 3 MB/.test(e.message); } })(), "ten minutes don't fit in 3 MB");

// ---- registered everywhere --------------------------------------------------------------
const STEPS = { mask: "Mask", composite: "Composite images", mixaudio: "Mix audio", trimvideo: "Trim video", overlayvideo: "Overlay video" };
const card = read("share-card.mjs"), guide = read("guide/graph-format.html");
for (const [type, title] of Object.entries(STEPS)) {
  const entry = new RegExp(`\\n {2,4}${type}: \\{\\n {4,6}em:"[^"]+", title:"${title}"`);
  ok(entry.test(editor) && entry.test(player) && icons[type]?.label === title && card.includes(`${type}:'${title}'`) && guide.includes(`<td><code>${type}</code></td><td>${title}</td>`), type + " is known to the editor, the player, the icons, the link preview and the guide");
}
const fieldsOf = (html) => html.match(/combine:"dedup", .*/)[0];
same(fieldsOf(editor), fieldsOf(player), "both accept the same wires");
const spoken = [...source.matchAll(/(?:new Error\(|said\(|, |^const [A-Z_]+ = )"([^"]+ [^"]+\.)"/gm)].map((m) => m[1]);
ok(spoken.length >= 20, "found the messages: " + spoken.length);
for (const s of spoken) {
  ok(inAllLanguages(s), "the editor says it in five more languages: " + s);
  ok(["es", "fr", "de", "pt", "ja"].every((l) => new RegExp("\\b" + l + ':"').test(player.split("\n  " + JSON.stringify(s) + ":{")[1]?.split("\n")[0] || "")), "and the player: " + s);
}
const at = player.indexOf("function packMediaTools("), pack = vm.runInNewContext("(" + player.slice(at, player.indexOf("\n}", at) + 2) + ")"), packed = pack(source), window = {};
vm.runInNewContext(packed, { window });
ok(!/^(import|export)\b/m.test(packed) && !packed.includes("import.meta"), "an app holds it as a plain script");
same(Object.keys(window.NoodleMediaTools), Object.keys(tools).sort((a, b) => source.indexOf("function " + a + "(") - source.indexOf("function " + b + "(")), "with every function the steps call");
{ // an app is a sandboxed page or a file, so it can't fetch the tools later: every step that may cut a long sound brings them
  const packs = new Function("return " + player.match(/const MEDIA_TOOL_STEPS = ([^;]+);/)[1])();
  for (const type of ["mask", "composite", "mixaudio", "soundtrack", "trimvideo", "overlayvideo", "trim", "extractaudio", "transcribe", "tts", "lipsync", "remix", "tvideo", "ivideo", "vedit", "endpoint", "videosound", "transitionimage", "transitionvideo", "particlemorph", "inktransition"]) ok(packs.test(type), `an app with ${type} holds the media tools`);
  ok(!packs.test("image") && !packs.test("text"), "and other apps stay small");
}
{ // what an app lets people change
  const app = loadEngine(), N = (id, type, fields = {}) => ({ id, type, x: 0, y: 0, fields }), L = (from, port, to, socket) => ({ id: from + to + socket, from: { node: from, port }, to: { node: to, port: socket } });
  const graph = (fields) => app.materialize({ v: 1, nodes: [N("a", "upload"), N("b", "upload"), N("c", "composite", fields)], links: [L("a", "image", "c", "image"), L("b", "image", "c", "image2")] });
  const sets = (g) => app.deriveSettings(g).map((s) => s.field).join(), asks = (g) => app.deriveInputs(g).map((i) => i.label).join();
  same(sets(graph({})), "layout,scale,x,y,background", "size and position can be set (the form shows them where they count, see below)");
  same([asks(graph({ layout: "layer" })), asks(graph({ layout: "row" }))], ["Background,Image 2", "Image,Image 2"], "an app asks for the pictures by their part");
  ok(app.runRequirements(graph({})).local === true, "and it needs no key");
  const many = graph({ layout: "layer", x: 0, y: 10, scale: 75 });
  many.links.push(L("b", "image", "c", "image3"));
  same(sets(many), "layout,scale2,x2,y2,z2,scale3,x3,y3,z3,background", "an app gives each layer its own controls");
  same(app.deriveSettings(many).filter(s => /^(scale|x|y)\d$/.test(s.field)).map(s => s.def), [75, 0, 10, 75, 0, 10], "the form inherits the same placement as a run");
  const sound = app.materialize({ v: 1, nodes: [N("a", "aupload"), N("b", "aupload"), N("v", "vupload"), N("m", "mixaudio"), N("s", "soundtrack", { keepSound: true }), N("o", "soundtrack")], links: [L("a", "audio", "m", "audio"), L("b", "audio", "m", "audio2"), L("m", "audio", "s", "audio"), L("v", "video", "s", "video"), L("s", "video", "o", "video"), L("m", "audio", "o", "audio")] });
  same(sets(app.materialize({ v: 1, nodes: [N("a", "upload"), N("m", "mask")], links: [L("a", "image", "m", "image")] })), "from,level,grow,invert", "a mask's settings");
  same(sets(sound), "mode,volume,volume2,loop,keepSound,videoVolume,audioVolume,loop,keepSound,videoVolume,audioVolume", "a volume for every sound that is there");
}

// ---- in a browser -------------------------------------------------------------------------
if (!chrome) console.log("⊘ media-tools: no Chrome, so the steps themselves were not run");
else try { await withPage(stub, browser, FILES()); } catch (e) { ok(false, e.message); }
console.log(failed ? `✗ check-media-tools: ${failed} failed` : `✓ check-media-tools: ${passed} checks${chrome ? "" : " (no browser)"}`);
process.exit(failed ? 1 : 0);

function FILES() { return globalThis.files = {}; }

// Runs in every page first: made-up media, and a note of every request that would have left this computer.
function stub() {
  const real = window.fetch; window.asked = []; window.painted = [];
  if (window.top !== window) { const wait = window.setTimeout; window.setTimeout = (f, ms, ...more) => wait(f, ms === 5000 ? 50 : ms, ...more); }   // an app's frame: only the wait between two looks at a job is shorter
  else { localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "offline-key"); }
  if (window.top === window) window.fetch = (input, opt) => {
    const u = new URL(String(input.url || input), location.href);
    if (/^localhost$|\.example$/.test(u.hostname) || /^(blob|data):$/.test(u.protocol)) return real(input, opt);
    const json = (o) => Promise.resolve(new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } }));
    if (/\/chat\/completions$/.test(u.pathname)) { window.asked.push(opt.body.length); return json({ choices: [{ message: { content: "seen" } }] }); }
    if (/\/images\/generations$/.test(u.pathname)) { window.painted.push(JSON.parse(opt.body)); return json({ data: [{ b64_json: window.media.blue().split(",")[1] }] }); }
    if (/\/models$/.test(u.pathname)) return json({ data: [{ id: "t/watch", name: "Watch", capabilities: { video_input: true }, architecture: { input_modalities: ["text", "video"], output_modalities: ["text"] } }] });
    if (/\/generate-video$/.test(u.pathname)) return json({ runId: "film", status: "pending", cost: 0.1 });
    if (/\/video\/status$/.test(u.pathname)) return json({ data: { status: "COMPLETED", output: { video: { url: "https://cdn.example/film.mp4" } } } });
    if (!/models|check-balance/.test(u.pathname)) window.asked.push(u.href);
    return Promise.reject(new TypeError("Failed to fetch"));
  };
  const canvas = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d")); return c.toDataURL("image/png"); };
  window.media = {
    blue: () => canvas(400, 200, (x) => { x.fillStyle = "#0000ff"; x.fillRect(0, 0, 400, 200); }),
    redSticker: () => canvas(80, 80, (x) => { x.fillStyle = "red"; x.fillRect(0, 0, 80, 80); }),
    greenSticker: () => canvas(80, 80, (x) => { x.fillStyle = "lime"; x.fillRect(0, 0, 80, 80); }),
    ring: () => canvas(100, 100, (x) => { x.fillStyle = "#ff0000"; x.fillRect(0, 0, 100, 100); x.clearRect(25, 25, 50, 50); }),   // a red frame with a see-through middle
  };
  const wav = (seconds, hz) => {   // a steady tone, half of full scale
    const rate = 16000, n = Math.round(seconds * rate), v = new DataView(new ArrayBuffer(44 + n * 2)); let s = "";
    [0x52494646, 36 + n * 2, 0x57415645, 0x666d7420, 16, 0x00010001, rate, rate * 2, 0x00100002, 0x64617461, n * 2].forEach((x, i) => v.setUint32(i * 4, x, !(i === 0 || i === 2 || i === 3 || i === 9)));
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, 16384 * Math.sin(2 * Math.PI * hz * i / rate), true);
    const b = new Uint8Array(v.buffer); for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    return "data:audio/wav;base64," + btoa(s);
  };
  Object.assign(window.media, { low: () => wav(2, 440), high: () => wav(1, 1000), silent: () => window.clips.silent, pumpkin: () => window.clips.pumpkin, large: () => window.clips.large });
  window.clip = (path) => real(path).then((r) => r.blob()).then((b) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }));
  // The length of a sound or video, its channels, and how loud a tone is in some windows of it (0.5 = half of full scale).
  window.tones = async (url, ...windows) => {
    const s = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await (await real(url)).arrayBuffer()), x = s.getChannelData(0);
    return [s.duration, s.numberOfChannels, ...windows.map(([hz, from, to]) => {
      let re = 0, im = 0, n = 0; for (let i = Math.round(from * 48000); i < Math.min(x.length, to * 48000); i++, n++) { re += x[i] * Math.cos(2 * Math.PI * hz * i / 48000); im += x[i] * Math.sin(2 * Math.PI * hz * i / 48000); }
      return +(2 * Math.hypot(re, im) / n).toFixed(2);
    })];
  };
  window.rms = async (url) => { const x = (await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await (await real(url)).arrayBuffer())).getChannelData(0); let s = 0; for (const v of x) s += v * v; return Math.sqrt(s / x.length); };
  window.shape = (url) => new Promise((r, no) => { const v = document.createElement("video"); v.onloadedmetadata = () => r(v.videoWidth + "x" + v.videoHeight); v.onerror = no; v.src = url; });
  window.seconds = (url) => new Promise((r, no) => { const v = document.createElement("video"); v.onloadedmetadata = () => r(+v.duration.toFixed(1)); v.onerror = no; v.src = url; });
  // The size of a picture and the colors at some points of it.
  window.colors = async (url, ...points) => {
    const i = new Image(); await new Promise((r, no) => { i.onload = r; i.onerror = no; i.src = url; });
    const c = document.createElement("canvas"); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext("2d"); x.drawImage(i, 0, 0);
    return [i.naturalWidth + "x" + i.naturalHeight, ...points.map(([a, b]) => [...x.getImageData(a, b, 1, 1).data].join())];
  };
  // One graph with every case: { id:[type, fields, { port:"kind:name" }] }. Upload steps hold the made-up media.
  window.graphOf = (cases) => {
    const nodes = [], links = []; let y = 0;
    for (const [id, [type, fields, wires]] of Object.entries(cases)) {
      nodes.push({ id, type, x: 900, y, fields });
      Object.entries(wires).forEach(([port, from], i) => {
        const [kind, name] = from.split(":"), up = id + "_" + port, held = window.media[name];
        if (!held) return links.push({ id: "l_" + up, from: { node: name, port: kind }, to: { node: id, port } });   // another case of this graph
        nodes.push({ id: up, type: { image: "upload", audio: "aupload", video: "vupload" }[kind], x: 400, y: y + i * 60, fields: { [kind]: held() } });
        links.push({ id: "l_" + up, from: { node: up, port: kind }, to: { node: id, port } });
      });
      y += 600;
    }
    return { v: 1, nodes, links };
  };
}

async function browser({ run, until, open, web, framed }) {
  const CASES = {
    logo: ["composite", { layout: "layer", scale: "50", x: "100", y: "0" }, { image: "image:blue", image2: "image:ring" }],
    stickers: ["composite", { layout: "layer", x2: 0, y2: 0, scale2: 25, x3: 100, y3: 100, scale3: 50 }, { image3: "image:greenSticker", image: "image:blue", image2: "image:redSticker" }],
    front: ["composite", { layout: "layer", z2: 2, z3: 1 }, { image: "image:blue", image2: "image:redSticker", image3: "image:greenSticker" }],
    stack: ["composite", { background: "dark", gap: 10 }, { image: "image:blue", image2: "image:ring" }],
    alone: ["composite", { layout: "row" }, { image: "image:blue" }],
    around: ["mask", { invert: true, grow: 5 }, { image: "image:ring" }],
    nohole: ["mask", {}, { image: "image:blue" }],
    painted: ["inpaint", { model: "t/paint", prompt: "a window" }, { image: "image:ring", mask: "image:around" }],
    // These read the mask under another name, two of them with the colors the other way round. The rest is left over from another model.
    painted45: ["inpaint", { model: "ideogram/v4.5/edit", prompt: "a window", size: "1024x1024", modelOpts: { quality: "low" } }, { image: "image:ring", mask: "image:around" }],
    painted46: ["inpaint", { model: "ideogram/v4.6", prompt: "a window", size: "square", modelOpts: { background: "transparent" } }, { image: "image:ring", mask: "image:around" }],
    paintedfibo: ["inpaint", { model: "bria/fibo-2", prompt: "a window", aspect: "16:9", modelOpts: { fibo2_mode: "inspire" } }, { image: "image:ring", mask: "image:around" }],
    voice: ["mixaudio", { volume2: "50", start: 0.5 }, { audio: "audio:high", audio2: "audio:low" }],
    line: ["mixaudio", { mode: "sequence", volume: 40 }, { audio: "audio:high", audio2: "audio:low" }],
    loud: ["mixaudio", { volume: 300 }, { audio: "audio:low" }],
    nothing: ["mixaudio", {}, {}],
    first: ["soundtrack", { loop: true }, { video: "video:silent", audio: "audio:low" }],
    both: ["soundtrack", { keepSound: true, videoVolume: 50, audioVolume: 80 }, { video: "video:first", audio: "audio:high" }],
    again: ["soundtrack", {}, { video: "video:first", audio: "audio:high" }],
    quiet: ["soundtrack", { keepSound: true, loop: true }, { video: "video:silent", audio: "audio:high" }],
    real: ["soundtrack", { keepSound: true, audioVolume: "0" }, { video: "video:pumpkin", audio: "audio:high" }],
  };
  // a real clip of 6 MB with sound. The cases that need every frame run once more below, without the decoder
  Object.assign(CASES, {
    small: ["trimvideo", {}, { video: "video:large" }],
    part: ["trimvideo", { start: "1.4", length: 2, size: "640" }, { video: "video:first" }],
    whole: ["trimvideo", { size: "keep" }, { video: "video:pumpkin" }],
    late: ["trimvideo", { start: 30 }, { video: "video:pumpkin" }],
    watch: ["llm", { model: "t/watch", prompt: "What happens?" }, { video: "video:small" }],
    refused: ["llm", { model: "t/watch", prompt: "What happens?" }, { video: "video:large" }],
  });
  const ids = JSON.stringify(Object.keys(CASES)), first = {};
  const look = async (where, shown) => {   // shown: how a page hands over { id:{ out, error } }
    await run(`(async () => { window.got = await (${shown})(); })()`);
    if (process.env.DEBUG_TOOLS) console.log(where, await run(`JSON.stringify(got).replace(/data:[^"]{60,}/g, "data")`));
    const error = (id) => run(`got[${JSON.stringify(id)}].error || ""`), color = (id, ...points) => run(`colors(got.${id}.out.image, ...${JSON.stringify(points)}).then((r) => r)`);
    same(await color("logo", [310, 10], [350, 50], [10, 10]), ["400x200", "255,0,0,255", "0,0,255,255", "0,0,255,255"], where + ": a logo in the corner, and the background shows through its hole");
    same(await color("stickers", [49, 49], [50, 50], [299, 99], [300, 100], [399, 199]),
      ["400x200", "255,0,0,255", "0,0,255,255", "0,0,255,255", "0,255,0,255", "0,255,0,255"], where + ": two stickers land in opposite corners at different sizes");
    same(await color("front", [200, 100]), ["400x200", "255,0,0,255"], where + ": the second socket can draw in front of the third");
    same(await color("stack", [10, 205], [200, 410], [10, 300]), ["400x610", "24,26,32,255", "24,26,32,255", "255,0,0,255"], where + ": one under the other, empty parts dark");
    same(await error("alone"), "Connect at least two pictures.", where + ": one picture is not enough");
    const black = "0,0,0,255", white = "255,255,255,255", hole = ["100x100", white, white, black, black];
    same(await color("around", [50, 50], [21, 50], [19, 50], [2, 2]), hole, where + ": a mask of the hole, five pixels wider");
    same(await error("nohole"), "This picture has no see-through parts. Connect a cutout, or go by brightness instead.", where + ": a picture without a hole");
    const sent = (model, key) => run(`colors(painted.find((b) => b.model === "${model}")?.${key}, [50, 50], [21, 50], [19, 50], [2, 2])`), turned = ["100x100", black, black, white, white];
    same([await error("painted"), await run(`painted.length`), await sent("t/paint", "maskDataUrl")], ["", 4, hole], where + ": Inpaint sends it as the mask");
    same([await sent("ideogram/v4.5/edit", "mask_url"), await sent("ideogram/v4.6", "mask_url"), await sent("bria/fibo-2", "mask_url")], [turned, turned, hole], where + ": and turns it round for a model that repaints the black part");
    same(await run(`JSON.stringify(painted.filter((b) => b.mask_url).map(({ mask_url, imageDataUrl, ...b }) => Object.entries(b).sort().join(" ")).sort())`), JSON.stringify(["fibo2_masked_edit,true fibo2_mode,edit model,bria/fibo-2", "model,ideogram/v4.5/edit", "model,ideogram/v4.6"].map((b, i) => b + " n,1 prompt,a window" + (i === 1 ? " quality,low" : "") + " response_format,b64_json size,auto")), where + ": with the size and the settings that go with a mask");
    await run("painted.length = 0");

    const near = (got, want, m) => ok(got.length === want.length && got.every((v, i) => Math.abs(v - want[i]) < 0.06), `${where}: ${m}\n    got:  ${JSON.stringify(got)}\n    want: ${JSON.stringify(want)}`);
    const tones = (id, kind, ...windows) => run(`tones(got.${id}.out.${kind}, ...${JSON.stringify(windows)})`);
    near(await tones("voice", "audio", [1000, 0, .45], [1000, .6, 1.4], [1000, 1.6, 2], [440, .1, 1.9]), [2, 1, 0, .5, 0, .25], "a voice over quieter music");
    near(await tones("line", "audio", [1000, .1, .9], [440, .1, .9], [440, 1.1, 2.9], [1000, 1.1, 2.9]), [3, 1, .2, 0, .5, 0], "one sound after another");
    near(await tones("loud", "audio", [440, .1, 1.9]), [2, 1, 1], "too loud is turned down, not cut off");
    same(await error("nothing"), "Connect at least one sound.", where + ": nothing to mix");
    near((await tones("both", "video", [440, .1, .9], [1000, .1, .9], [440, 1.2, 4.8], [1000, 1.2, 4.8])).slice(2), [.25, .4, .25, 0], "the video keeps its own sound under the new one");
    near((await tones("again", "video", [440, .1, 4.8], [1000, .1, .9])).slice(2), [0, .5], "and without the switch the new sound replaces it, as before");
    near((await tones("quiet", "video", [1000, .1, 4.8])).slice(2), [.5], "a silent video simply gets the new sound, repeated");
    same([await run("seconds(got.both.out.video)"), await run("seconds(got.quiet.out.video)")], [5.2, 5.2], where + ": the videos keep their length");
    const video = async (id) => [await run(`shape(got.${id}.out.video)`), await run(`seconds(got.${id}.out.video)`)];
    const bytes = await run("fetch(got.small.out.video).then((r) => r.arrayBuffer()).then((b) => b.byteLength)");
    ok(bytes > 1e6 && bytes <= 3e6, `${where}: a clip of 6 MB is made to fit (${bytes})`);
    same(await video("small"), ["832x480", 5.2], where + ": with its size and length");
    // Encoding it again would give other bytes, and a paid step would not find the job it already paid for.
    const page = where.replace(/, .*/, ""), address = await run("got.small.out.video");
    same(address, first[page] ??= address, where + ": and it is the same file every time");
    const [before, after] = [await run("rms(clips.large)"), await run("rms(got.small.out.video)")];
    ok(before > 0.005 && Math.abs(after / before - 1) < 0.05, `${where}: and its sound (${before} then ${after})`);
    same(await video("part"), ["480x480", 2], where + ": two seconds of a clip");
    near((await tones("part", "video", [440, .1, 1.8], [1000, .1, 1.8])).slice(2), [.5, 0], "with the sound of those seconds");
    ok(await run(`got.whole.out.video === clips.pumpkin`), where + ": a clip with nothing to change is passed on as it is");
    same(await error("late"), "The start is after the end of this video.", where + ": a start past the end");
    const posts = await run("asked.splice(0)");
    ok(posts.length === 1 && posts[0] > bytes && posts[0] < 4.4 * 1024 * 1024, `${where}: a model gets the small one: ${JSON.stringify(posts)} ${await error("watch")}`);
    same(await error("refused"), "This video is too large to send (about 4 MB at most). Make it smaller with a Trim video step, or send pictures from a Video → frames step.", where + ": without the step nothing is sent, and it says what to do");
    const [own, kept] = [await run("rms(clips.pumpkin)"), await run("rms(got.real.out.video)")];
    ok(own > 0.005 && Math.abs(kept / own - 1) < 0.15, `${where}: a real clip's sound is still there (${own} then ${kept})`);
  };

  const clips = `(async () => { window.clips = { silent: await clip("/examples/practice/2-loop-pixelcut.mp4"), pumpkin: await clip("/examples/gallery/carve-a-pumpkin/carve-a-pumpkin.mp4"), large: await clip("/examples/gallery/neon-shrine-duel/Animated_clip.mp4") }; })()`;
  await open("/", "typeof catalogs !== 'undefined' && !!byId && !!graph.nodes.length");
  await run(clips);
  for (const engine of ["0", "1"]) {
    await run(`localStorage.setItem("ngpt_key", "offline-key"); localStorage.setItem("njs_engine", "${engine}"); applyGraphData(graphOf(${JSON.stringify(CASES)})), 0`);
    for (let round = 1; round < 3; round++) {
      await run(`runGroup(${ids}, undefined, true).then(() => 0)`);
      await look(`editor, engine ${engine}, run ${round}`, `async () => Object.fromEntries(${ids}.map((id) => { const n = byId(id); return [id, { out: n.out, error: n.el.dataset.status === "done" ? "" : n.el.querySelector(".result")?.innerText.replace(/^⚠ /, "") }]; }))`);
    }
  }
  { // the card
    const ports = () => run(`[...byId(window.fresh).el.querySelectorAll('.port[data-dir="in"]')].map((p) => p.dataset.port).join()`);
    await run(`applyGraphData({ v: 1, nodes: [], links: [] }); window.fresh = addNode("composite", 0, 0).id; for (const k of ["a", "b", "c"]) window[k] = addNode("upload", 0, 0, { image: media.blue() }).id; 0`);
    same([await ports(), await run(`byId(fresh).fields.layout + byId(fresh).el.querySelector("[data-gap]").hidden + byId(fresh).el.querySelector("[data-layer]").hidden`)], ["image,image2", "layertruefalse"], "a new card shows two sockets and lays one picture on the other");
    await run(`connect(a, "image", fresh, "image"); connect(b, "image", fresh, "image2"); connect(c, "image", fresh, "image3"); 0`);
    same(await ports(), "image,image2,image3,image4", "sockets grow with the wires");
    await run(`byId(b).fields.image = media.redSticker(); byId(c).fields.image = media.greenSticker(); save();
      window.layer = s => byId(fresh).el.querySelector("[data-layer] "+s);
      window.adjust = (i, axis, value) => {
        layer('[data-pick="'+i+'"]').click();
        const input = layer('[data-axis="'+axis+'"]'); input.value = value; input.dispatchEvent(new Event("input", { bubbles: true }));
      }; 0`);
    await until(`!layer("[data-stage]").hidden && byId(fresh).el.querySelectorAll("[data-stack] img").length === 3`);
    const pixel = () => run(`colors(layer("canvas").toDataURL(), [200, 100], [0, 0], [399, 199])`);
    const red = "255,0,0,255", green = "0,255,0,255", blue = "0,0,255,255";
    same(await pixel(), ["400x200", green, blue, blue], "the last sticker starts on top");
    await run(`layer('[data-slot="2"] [data-move="1"]').click()`);
    same(await pixel(), ["400x200", red, blue, blue], "the preview follows a change in order");
    await run(`adjust(2,"x",0); adjust(2,"y",0); adjust(2,"scale",25); adjust(3,"x",100); adjust(3,"y",100); adjust(3,"scale",60)`);
    same(await pixel(), ["400x200", blue, red, green], "the preview shows both stickers before Run");
    await run(`runGroup([fresh]).then(()=>0)`);
    same(await run(`byId(fresh).out.image === layer("canvas").toDataURL()`), true, "a full-sized preview matches the final PNG");
    await run(`removeLink(graph.links.find((l) => l.to.port === "image2").id), 0`);
    same([await ports(), await run(`graph.links.map((l) => l.to.port).sort().join()`)], ["image,image2,image3", "image,image2"], "and close up again");
    same(await run(`[byId(fresh).fields.x2, byId(fresh).fields.y2, byId(fresh).fields.scale2, "x3" in byId(fresh).fields]`), ["100", "100", "60", false], "the surviving sticker keeps its placement when its socket moves up");
  }
  { // Mix audio's volumes stay with their sound
    await run(`applyGraphData({ v: 1, nodes: [], links: [] }); window.fresh = addNode("mixaudio", 0, 0, { volume: 11, volume2: 22, start2: 2, volume3: 33 }).id; for (const k of ["a", "b", "c"]) { window[k] = addNode("aupload", 0, 0, { audio: media.high() }).id; connect(window[k], "audio", fresh, { a: "audio", b: "audio2", c: "audio3" }[k]); } 0`);
    const rows = () => run(`[...byId(fresh).el.querySelectorAll("[data-tracks] input")].map((i) => i.dataset.f + "=" + i.value).join() + " " + [...byId(fresh).el.querySelectorAll('.port[data-dir="in"]')].map((p) => p.dataset.port).join()`);
    same(await rows(), "volume=11,start=0,volume2=22,start2=2,volume3=33,start3=0 audio,audio2,audio3,audio4", "a volume and a start for every wired sound");
    await run(`removeNode(a), 0`);
    same([await rows(), await run("JSON.stringify(byId(fresh).fields)")], ["volume=22,start=2,volume2=33,start2=0 audio,audio2,audio3", '{"volume":22,"start":2,"volume2":33}'], "take one away and the others keep theirs");
    await run(`{ const i = byId(fresh).el.querySelector('[data-f="volume2"]'); i.value = "44"; i.dispatchEvent(new Event("input", { bubbles: true })); const m = byId(fresh).el.querySelector('[data-f="mode"]'); m.value = "sequence"; m.dispatchEvent(new Event("change", { bubbles: true })); } 0`);
    same([await rows(), await run("byId(fresh).fields.mode + byId(fresh).fields.volume2")], ["volume=22,volume2=44 audio,audio2,audio3", "sequence44"], "typed values are kept, and start times only show when they count");
  }
  same(await run("asked"), [], "the editor sent nothing");

  await open("/play.html", "!!window.NoodleApp?.mount");
  const page = (graph) => `<!doctype html><html><head><meta charset="utf-8"><title>t</title><script>window.NOODLE_GRAPH = ${JSON.stringify(graph).replace(/</g, "\\u003c")}</script></head><body><button id="app-run">Run</button><div id="app-status"></div><div id="app-output"></div>`;
  await run(clips);
  const graph = await run(`graphOf(${JSON.stringify(CASES)})`), engine = await run(`document.getElementById("njs-engine").textContent`);
  const runtime = await run(`[...document.scripts].map((s) => s.text).find((t) => t.includes("window.NoodleApp = (function") && !t.includes("function bundle("))`);
  // The runtime alone, then with the packed tools in a page that can't reach vendor/, as in a downloaded app.
  const seen = `async () => { const g = NoodleApp.materialize(NOODLE_GRAPH), out = {}, bad = {}; await NoodleApp.runGraph(g, { onStatus: (id, s, m) => { if (s === "error") bad[id] = m; }, onResult: (n) => { out[n.id] = n.out; } }).catch((e) => { bad.run = e.message; }); return Object.fromEntries(${ids}.map((id) => [id, { out: out[id], error: bad[id] || bad.run }])); }`;
  const files = globalThis.files, body = (tools) => page(graph) + [engine, tools, runtime].map((s) => `<script>\n${String(s || "").replace(/<\/script/gi, "<\\/script")}\n</script>`).join("") + "</body></html>";
  files["/app.html"] = { body: body("") };
  files["/downloads/app.html"] = { body: body(packed) };
  for (const [where, path] of [["player", "/app.html"], ["downloaded app", "/downloads/app.html"]]) {
    await open(path, "!!window.NoodleApp?.runGraph"); await run(clips);
    for (const engine of ["0", "1"]) for (let round = 1; round < 3; round++) { await run(`localStorage.setItem("njs_engine", "${engine}"), 0`); await look(`${where}, engine ${engine}, run ${round}`, seen); }
    same(await run("asked"), [], where + " sent nothing else");
  }
  // The downloaded app has only its own packed scripts and the local inputs.
  await run(`window.NOODLE_GRAPH = graphOf(${JSON.stringify({ front: CASES.front })});
    document.body.insertAdjacentHTML("afterbegin", '<div id="app-inputs"></div>'); NoodleApp.mount();
    document.querySelector("details.opt").open = true;
    window.layers = document.querySelector("[data-layer-preview]");
    window.knob = key => document.getElementById("set_" + NoodleApp.deriveSettings(NoodleApp.materialize(NOODLE_GRAPH)).findIndex(s => s.field === key)); 0`);
  await until(`!layers.hidden && layers.querySelectorAll("img").length === 3`);
  const middle = () => run(`colors(layers.querySelector("canvas").toDataURL(), [200, 100])`);
  same(await middle(), ["400x200", "255,0,0,255"], "a downloaded app previews the saved layer order");
  await run(`knob("z2").value = "1"; knob("z2").dispatchEvent(new Event("change", { bubbles: true }))`);
  await until(`layers.querySelector("span").textContent === "Image 3"`);
  same([await run(`knob("z3").value`), await middle()], ["2", ["400x200", "0,255,0,255"]], "a change in the app moves the other sticker to the front");
  same(await run("asked"), [], "the preview opened nothing outside the app");
  // Which frames a part holds, and the way round for a video the decoder can't open: one that gets lighter every second, filmed sideways.
  const trim = (fields) => run(`(async () => {
    const mp4 = NanoodleEngine.MP4CAT, out = await NoodleMediaTools.trimVideo(window.ramp, ${JSON.stringify(fields)}, { mp4 }), v = document.createElement("video"); v.muted = true; v.src = out; await new Promise((r) => v.onloadeddata = r);
    const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true }), light = []; c.width = v.videoWidth; c.height = v.videoHeight;
    for (const t of [.05, .55, 1.05]) { await new Promise((r) => { v.requestVideoFrameCallback(r); v.onseeked = () => setTimeout(r, 1000); v.currentTime = t; }); g.drawImage(v, 0, 0); light.push(Math.round(g.getImageData(c.width / 2, c.height / 2, 1, 1).data[0] / 25)); }
    return [c.width + "x" + c.height, +v.duration.toFixed(1), light.join(), g.getImageData(4, 4, 1, 1).data[1] > 128 ? "marked top left" : g.getImageData(c.width - 4, 4, 1, 1).data[1] > 128 ? "marked top right" : "elsewhere"];
  })()`);
  await run(`(async () => {   // 3 s, 20 pictures a second, one step lighter every half second, a green mark top left
    const { writer } = NanoodleEngine.MP4CAT, chunks = []; let description; const c = new OffscreenCanvas(320, 180), g = c.getContext("2d");
    const e = new VideoEncoder({ error: console.error, output(k, m) { description ||= m.decoderConfig?.description && new Uint8Array(m.decoderConfig.description); const b = new Uint8Array(k.byteLength); k.copyTo(b); chunks.push({ b, sync: k.type === "key" }); } });
    e.configure({ codec: "avc1.42E034", width: 320, height: 180, framerate: 20, bitrate: 1e6, avc: { format: "avc" } });
    for (let i = 0; i < 60; i++) { const l = 25 * (1 + Math.floor(i / 10)); g.fillStyle = "rgb(" + [l, l, l] + ")"; g.fillRect(0, 0, 320, 180); g.fillStyle = "#00ff00"; g.fillRect(0, 0, 40, 40); const f = new VideoFrame(c, { timestamp: i * 5e4 }); e.encode(f, { keyFrame: i % 30 === 0 }); f.close(); }
    await e.flush(); e.close();
    const { box, fullbox, u16, u32 } = writer, entry = box("avc1", new Uint8Array(6), u16(1), new Uint8Array(16), u16(320), u16(180), u32(0x480000), u32(0x480000), u32(0), u16(1), new Uint8Array(32), u16(24), u16(0xffff), box("avcC", description));
    const file = writer.writeMp4(chunks.map((k) => k.b), [{ kind: "video", width: 320, height: 180, timescale: 20, stsdRaw: fullbox("stsd", 0, 0, u32(1), entry), samples: chunks.map((k, i) => ({ bufIdx: i, offset: 0, size: k.b.length, dur: 1, cts: 0, sync: k.sync })) }]);
    window.flat = file.slice(); window.ramp = URL.createObjectURL(new Blob([file]));
    window.turn = () => { const s = String.fromCharCode(...flat.subarray(-4000)), at = flat.length - Math.min(4000, flat.length) + s.indexOf("tkhd") + 4 + 40, v = new DataView(flat.buffer); [0, 65536, 0, -65536, 0].forEach((n, i) => v.setInt32(at + 4 * i, n)); window.ramp = URL.createObjectURL(new Blob([flat])); };
  })()`);
  const part = { start: 0.7, length: 1.5, size: "keep" };
  same(await trim(part), ["320x180", 1.5, "2,3,4", "marked top left"], "a part begins between two key frames with the right picture");
  // Clips of one color, with pictures that last as long as `ticks` says (20 to a second).
  await run(`window.film = async (width, height, rgb, ticks) => {
    const { writer } = NanoodleEngine.MP4CAT, chunks = [], c = new OffscreenCanvas(width, height), g = c.getContext("2d"); let description, at = 0;
    const e = new VideoEncoder({ error: console.error, output(k, m) { description ||= m.decoderConfig?.description && new Uint8Array(m.decoderConfig.description); const b = new Uint8Array(k.byteLength); k.copyTo(b); chunks.push({ b, sync: k.type === "key" }); } });
    e.configure({ codec: "avc1.42E034", width, height, framerate: 20, bitrate: 4e6, avc: { format: "avc" } });
    g.fillStyle = "rgb(" + rgb + ")"; g.fillRect(0, 0, width, height);
    for (const [i, n] of ticks.entries()) { const f = new VideoFrame(c, { timestamp: at * 5e4 }); e.encode(f, { keyFrame: i % 30 === 0 }); f.close(); at += n; }
    await e.flush(); e.close();
    const { box, fullbox, u16, u32 } = writer, entry = box("avc1", new Uint8Array(6), u16(1), new Uint8Array(16), u16(width), u16(height), u32(0x480000), u32(0x480000), u32(0), u16(1), new Uint8Array(32), u16(24), u16(0xffff), box("avcC", description));
    return URL.createObjectURL(new Blob([writer.writeMp4(chunks.map((k) => k.b), [{ kind: "video", width, height, timescale: 20, stsdRaw: fullbox("stsd", 0, 0, u32(1), entry), samples: chunks.map((k, i) => ({ bufIdx: i, offset: 0, size: k.b.length, dur: ticks[i], cts: 0, sync: k.sync })) }])]));
  }; window.shown = async (src) => {
    const v = document.createElement("video"), c = document.createElement("canvas"), g = c.getContext("2d"); v.muted = true; v.src = src; await new Promise((r) => v.onloadeddata = r);
    await new Promise((r) => { v.requestVideoFrameCallback(r); v.onseeked = () => setTimeout(r, 1000); v.currentTime = .1; }); c.width = v.videoWidth; c.height = v.videoHeight; g.drawImage(v, 0, 0); return [...g.getImageData(c.width >> 1, c.height >> 1, 1, 1).data].slice(0, 3);
  }; 0`);
  same(await run(`(async () => {
    const src = await film(320, 180, [90, 90, 90], Array.from({ length: 60 }, (_, i) => i % 4 ? 1 : 5)), out = await NoodleMediaTools.trimVideo(src, { length: 5, size: "keep" }, { mp4: NanoodleEngine.MP4CAT });
    return NanoodleEngine.MP4CAT.parseMp4(new Uint8Array(await (await fetch(out)).arrayBuffer())).tracks.find((t) => t.kind === "video").samples.length;
  })()`), 49, "a clip with pictures at uneven times keeps every one");
  { // Keep the original tone at 0.5–0.7 s but shorten its picture track to 0.2 s.
    const fixture = readFileSync(new URL("./fixtures/overlay-below.mp4", import.meta.url)).toString("base64");
    same(await run(`(async () => {
      const mp4 = NanoodleEngine.MP4CAT, bytes = Uint8Array.from(atob("${fixture}"), c => c.charCodeAt(0));
      const { tracks } = mp4.parseMp4(bytes);
      for (const t of tracks) {
        if (t.kind === "video") t.samples = t.samples.slice(0, 6);
        for (const s of t.samples) s.bufIdx = 0;
      }
      const clip = URL.createObjectURL(new Blob([mp4.writer.writeMp4([bytes], tracks)], { type: "video/mp4" }));
      const out = await NoodleMediaTools.transitionVideo(clip, clip, { duration: 0.4 }, { mp4 });
      const result = await (await fetch(out)).arrayBuffer(), video = document.createElement("video");
      await new Promise((ok, fail) => { video.onloadedmetadata = ok; video.onerror = fail; video.src = clip; });
      const frameCount = Math.round(video.duration * 30);
      const film = mp4.parseMp4(new Uint8Array(result)).tracks.find(t => t.kind === "video");
      const sound = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(result);
      URL.revokeObjectURL(clip); URL.revokeObjectURL(out);
      return [film.samples.length - 2 * frameCount, sound.getChannelData(0).slice(26400, 31200).some(n => Math.abs(n) > .01)];
    })()`), [-12, true], "Transition video holds the last picture while the rest of the sound plays");
  }
  for (const size of ["480x854", "854x480"]) {   // one red picture in H.264 that doesn't say how its colors are meant
    const clip = "data:video/mp4;base64," + readFileSync(new URL(`./fixtures/no-color-names-${size}.mp4`, import.meta.url)).toString("base64");
    const [was, now] = await run(`(async () => { const src = ${JSON.stringify(clip)}; return [await shown(src), await shown(await NoodleMediaTools.trimVideo(src, { length: .6, size: "320" }, { mp4: NanoodleEngine.MP4CAT }))]; })()`);
    ok(was.every((level, i) => Math.abs(level - now[i]) < 7), `a clip of ${size} that names no colors keeps the one it is shown in (${was} then ${now})`);
  }
  await run("turn(), 0");
  same(await trim(part), ["180x320", 1.5, "2,3,4", "marked top right"], "a video filmed sideways is turned");
  same(await run(`(async () => {
    const make = (url, fields, signal) => NoodleMediaTools.trimVideo(url, fields, { mp4: NanoodleEngine.MP4CAT, signal }).catch((e) => e.name), fields = { start: 0.5, size: "keep" }, a = new AbortController();
    const digest = crypto.subtle.digest.bind(crypto.subtle); let asked = 0, go; const all = new Promise((r) => { go = r; });
    crypto.subtle.digest = async (...x) => { const h = await digest(...x); if (++asked === 3) { go(); setTimeout(() => a.abort()); } await all; return h; };   // stopped as soon as all three want the part
    const stopped = make(ramp, fields, a.signal), both = [make(ramp, fields), make(URL.createObjectURL(new Blob([flat])), { ...fields, start: "0.50" })];
    const [one, two] = await Promise.all(both); delete crypto.subtle.digest;
    return [await stopped, one === two, one === await make(ramp, fields), one === await make(ramp, { ...fields, start: 0.6 })];
  })()`), ["AbortError", true, true, false], "the same part of the same video is made once, also when several runs want it and one of them is stopped");
  part.start = 0.701;   // not made yet
  await run(`window.can = VideoDecoder.isConfigSupported; VideoDecoder.isConfigSupported = async () => ({ supported: false }); 0`);
  same(await trim(part), ["180x320", 1.5, "2,3,4", "marked top right"], "and the same by playing it, where the decoder can't open the file");
  same(await run(`(async () => { const was = VideoEncoder; delete window.VideoEncoder; try { return await NoodleMediaTools.trimVideo(ramp, {}, { mp4: NanoodleEngine.MP4CAT }); } catch (e) { return e.message; } finally { window.VideoEncoder = was; } })()`), "This browser can’t trim videos. Use a current version of Chrome, Edge or Safari.", "a browser without WebCodecs says so");
  same(await run(`(async () => { const a = new AbortController(), p = NoodleMediaTools.trimVideo(ramp, { size: "keep", start: 1 }, { mp4: NanoodleEngine.MP4CAT, signal: a.signal }); setTimeout(() => a.abort(), 200); return p.then(() => "finished", (e) => e.name); })()`), "AbortError", "Stop ends it");
  await onPlay();

  // An app on nanoodle.com/play sits in a frame that may not reach other sites. The page around it reads finished videos and linked files.
  async function onPlay() {
    const at = "https://cdn.example/", open_ = { "Access-Control-Allow-Origin": "*" }, bytes = async (name) => Buffer.from((await run(`media.${name}()`)).split(",")[1], "base64");
    await run(clips);
    Object.assign(globalThis.files, {
      [at + "film.mp4"]: { body: await bytes("pumpkin"), headers: open_ }, [at + "song.wav"]: { body: await bytes("high"), headers: open_ }, [at + "picture.png"]: { body: await bytes("blue"), headers: open_ }, [at + "closed.wav"]: { body: await bytes("high") },
      "/play": { body: player, headers: { "Content-Type": "text/html", "Content-Security-Policy": read("_headers").match(/\n\/play\n  Content-Security-Policy: (.*)/)[1] } },
    });
    const app = await run(`graphOf(${JSON.stringify({
      film: ["tvideo", { model: "t/film", prompt: "a cat" }, {}], reel: ["vupload", {}, {}], song: ["aupload", {}, {}], shut: ["aupload", {}, {}], picture: ["upload", {}, {}],
      cut: ["trimvideo", { length: 2 }, { video: "video:film" }], piece: ["trimvideo", { length: 1 }, { video: "video:reel" }], own: ["soundtrack", { keepSound: true }, { video: "video:film", audio: "audio:song" }],
      two: ["combine", {}, { vid1: "video:film", vid2: "video:reel" }], short: ["trim", { length: 0.5 }, { audio: "audio:song" }], mix: ["mixaudio", {}, { audio: "audio:song" }], none: ["mixaudio", {}, { audio: "audio:shut" }],
      bare: ["soundtrack", { keepSound: "true" }, { video: "video:cut", audio: "audio:song" }], plain: ["soundtrack", {}, { video: "video:cut", audio: "audio:song" }], stack: ["composite", { layout: "row" }, { image: "image:picture", image2: "image:paint" }], paint: ["edit", { model: "t/paint", prompt: "red" }, { image: "image:picture" }],
    })})`);
    await run(`localStorage.setItem("noodle_welcome_seen", "1"); localStorage.setItem("noodle_make_cta_shown", "1"); localStorage.setItem("noodle_apps", ${JSON.stringify(JSON.stringify([{ id: "a", title: "a", imported: false, ranOnce: true, armed: false, graph: app, updated: 1 }]))}); localStorage.setItem("noodle_app_state", '{"id":"a","v":1}')`);
    await open("/play", `!!document.getElementById("appframe")?.hasAttribute("srcdoc")`);
    await framed.until(`window.top !== window && !!document.querySelector("#app-run") && !!document.querySelector(".opt-count")`);
    web.length = 0;
    same(await framed.run(`fetch("${at}film.mp4").then(() => "read", (e) => e.name)`), "TypeError", "/play: the frame itself may not read another site");
    const ask = (url) => framed.run(`new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = (e) => r(!!e.data.blob); parent.postMessage({ type: "__file__", mount: NOODLE_PREVIEW_MOUNT, url: "${url}" }, "*", [c.port2]); })`);
    same([await ask("https://192.168.1.4/film.mp4"), await ask("http://cdn.example/film.mp4"), web.length], [false, false, 0], "/play: and the page around it opens no private address for it");
    await framed.run(`{ const typed = ${JSON.stringify({ reel: "film.mp4", song: "song.wav", shut: "closed.wav", picture: "picture.png" })}; for (const n of NOODLE_GRAPH.nodes) if (typed[n.id]) n.fields.url = "${at}" + typed[n.id]; } 0`);
    await framed.run(`(async () => { window.got = await (${seen.replaceAll(ids, "Object.keys(out).concat(Object.keys(bad))")})(); })()`);
    const error = (id) => framed.run(`got.${id}.error || ""`), wrong = await framed.run(`Object.entries(got).filter(([id, r]) => r.error && id !== "none").map(([id, r]) => id + ": " + r.error)`);
    same(wrong, [], "/play: every step works there on a finished video and on linked files");
    same([await framed.run(`seconds(got.cut.out.video)`), await framed.run(`seconds(got.piece.out.video)`), await framed.run(`seconds(got.own.out.video)`)], [2, 1, 5.2], "/play: videos are cut, and get a sound");
    same([(await framed.run(`tones(got.own.out.video, [1000, .1, .9])`))[2] > .3, (await framed.run(`tones(got.short.out.audio)`))[0]], [true, .5], "/play: linked sounds are read too");
    same(await error("none"), "Couldn’t download one of the sounds. Save it to your device and add it with an Audio input.", "/play: and one its site keeps closed is explained");
    ok(await run(`painted.length === 1 && painted[0].imageDataUrl.startsWith("data:image/")`), "/play: a model gets a linked picture as in the editor: " + await run(`String(painted[0]?.imageDataUrl).slice(0, 60)`));
    // the form follows its own switches
    const rows = () => framed.run(`(() => { const d = document.querySelector("details.opt"); d.open = true; return [...d.querySelectorAll(".setgroup")].filter((g) => /^(Composite|Soundtrack)/.test(g.innerText.trim())).map((g) => [...g.querySelectorAll("label")].filter((l) => l.checkVisibility()).length); })()`), count = () => framed.run(`+document.querySelector(".opt-count").textContent`), was = await count();
    same(await rows(), [4, 4, 2, 2], "/play: volumes show where the sound is kept, and no position for pictures side by side");
    await framed.run(`{ const g = [...document.querySelectorAll(".setgroup")], of = (t) => g.filter((x) => x.innerText.trim().startsWith(t)), s = of("Composite")[0].querySelector("select"), c = of("Soundtrack")[2].querySelectorAll("input[type=checkbox]")[1]; s.value = "layer"; s.dispatchEvent(new Event("change", { bubbles: true })); c.click(); } 0`);
    same([await rows(), await count() - was], [[4, 4, 4, 5], 5], "/play: choosing layers or keeping the sound brings its settings along");
  }
}
