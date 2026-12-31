#!/usr/bin/env node
/**
 * Overlay video: one video over another, on the visitor's own device (vendor/media-tools).
 * First the arithmetic: where the upper one goes, which of its pictures shows at a moment, and how a WebM is read. Then the real editor,
 * the real player and a downloaded app run it in Chrome over both engines. Every picture of the test clips carries its own number in
 * black and white blocks, so the check reads back which picture of each clip shows when, and that neither lags. That part is
 * skipped when no browser is found. No key, no request leaves this computer.
 */
import { terminalNodeCheck } from "./play-engine.mjs";
import { readFileSync } from "node:fs";
import * as tools from "../vendor/media-tools/media-tools.mjs";
import { chrome, withPage } from "./lib/chrome-page.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ overlay-video: " + m); } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}\n    got:  ${JSON.stringify(a)}\n    want: ${JSON.stringify(b)}`);
const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8"), player = read("play.html");

// ---- where the upper one goes --------------------------------------------------------------
const wide = { width: 1920, height: 1080 }, where = (fields, below = wide, top = wide) => { const p = tools.overlayPlan(below, top, fields); return [p.x, p.y, p.w, p.h].join(); };
same([where(), where({ scale: 100 })], ["1344,756,576,324", "0,0,1920,1080"], "small in the bottom right corner, or all of it");
same(["top left", "top", "top right", "left", "middle", "right", "bottom left", "bottom", "bottom right"].map((place) => where({ place, scale: 50 })),
  ["0,0,960,540", "480,0,960,540", "960,0,960,540", "0,270,960,540", "480,270,960,540", "960,270,960,540", "0,540,960,540", "480,540,960,540", "960,540,960,540"], "nine places");
same([where({ scale: 50, x: 25 }), where({ scale: 50, x: "0", y: "50" }), where({ scale: 50, x: 300, y: -4 })], ["240,540,960,540", "0,270,960,540", "960,0,960,540"], "a number replaces that half of the place, and it stays in the frame");
same([where({ scale: 50, place: "middle" }, wide, { width: 1080, height: 1920 }), where({ scale: 25 }, { width: 720, height: 1280 })], ["480,-313,960,1707", "540,1179,180,101"], "a tall one keeps its shape");
const landscape = { width: 1280, height: 720 }, portrait = { width: 720, height: 1280 };
const placePortrait = (fitInside, scale = 50) => where({ scale, fitInside }, landscape, portrait);
same([undefined, false, "false", true, "true"].map((fit) => placePortrait(fit)), ["640,-418,640,1138", "640,-418,640,1138", "640,-418,640,1138", "875,0,405,720", "875,0,405,720"], "old cards keep the width, Fit inside keeps the whole portrait in view");
same(placePortrait(true, 30), placePortrait(false, 30), "a picture which fits does not grow");
same(where({ scale: 400, fitInside: true, x: 0, y: 25 }, portrait, landscape), "0,219,720,405", "a wide picture respects the other edge and exact position");
const square = { width: 64, height: 64 };
same(where({ scale: 30, x: 70, y: "70", fitInside: true }, square, square), "32,32,19,19", "70% of 45 pixels rounds up from 31.5 on both axes");
const hundred = { width: 100, height: 100 };
same(["0x20", " 1e1 ", "25px", "", false, [10]].map(x => where({ x, scale: 50 }, hundred, hundred)),
  ["16,50,50,50", "5,50,50,50", ...Array(4).fill("50,50,50,50")], "only complete numbers override the saved place");

// ---- what shows when ---------------------------------------------------------------------
const moments = (ending) => [0, .99, 1, 2.5, 3, 4.25, 9].map((t) => { const m = tools.overlayMoment(t, { start: 1, ending, seconds: 2 }); return m == null ? null : +m.toFixed(3); });
same([moments("stay"), moments("loop"), moments("leave"), moments("")], [[null, null, 0, 1.5, 2, 2, 2], [null, null, 0, 1.5, 0, 1.25, 0], [null, null, 0, 1.5, null, null, null], [null, null, 0, 1.5, 2, 2, 2]], "it starts late, and at its end it stays, starts again or goes");
const times = (...a) => tools.overlayTimes(...a).map(([from, to]) => from.toFixed(2) + "-" + to.toFixed(2)).join(" ");
same([times([0, .1, .2], .3, 10), times([0, .1], .2, 20), times([0, .5, .6], .7, 10)], ["0.00-0.10 0.10-0.20 0.20-0.30", "0.00-0.05 0.05-0.10 0.10-0.15 0.15-0.20", "0.00-0.10 0.10-0.20 0.20-0.30 0.30-0.40 0.40-0.50 0.50-0.60 0.60-0.70"],
  "a picture for each one below, more when the upper one moves faster");

// ---- reading a WebM ----------------------------------------------------------------------
const clip = (name) => readFileSync(new URL("./fixtures/" + name, import.meta.url)), webm = (name) => { const r = tools.readWebm(new Uint8Array(clip(name))); return r && [r.config.codec, r.width, r.height, r.track.samples.length, r.clear?.samples.length ?? 0, +r.fps.toFixed(1), +r.seconds.toFixed(1)]; };
same([webm("overlay-top-vp9.webm"), webm("overlay-top-vp8.webm"), webm("overlay-below.mp4")], [["vp09.00.10.08", 160, 90, 15, 15, 25, .6], ["vp8", 160, 90, 6, 6, 10, .6], null], "VP9 and VP8 with a see-through picture beside each one, and no other file");
for (let cut = 40; cut < 1400; cut += 97) tools.readWebm(new Uint8Array(clip("overlay-top-vp8.webm")).slice(0, cut));   // a file that breaks off must not throw or hang

// ---- known where a step has to be known ----------------------------------------------------
const hidesNode = terminalNodeCheck(player);
ok(!hidesNode({ type:"overlayvideo" }), "Overlay video keeps the terminal button on its own");
ok(!hidesNode({ type:"overlayvideo" }, { type:"transitionvideo" }), "Overlay video also works alongside a transition");
ok(read("guide/run-headless.html").includes("<strong>Overlay video</strong>") && /QR code, .*Overlay video/.test(read("guide/graph-format.html")), "and the guides say so");

const files = {};
if (chrome) await withPage(() => {
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("njs_engine", "0");
  const real = window.fetch; window.asked = [];
  window.fetch = (u, o) => { u = String(u?.url || u); if (/^(data|blob):/.test(u) || u.startsWith(location.origin)) return real(u, o); if (o?.method === "POST") window.asked.push(u); return Promise.reject(new TypeError("offline")); };
}, browser, files);
console.log(failed ? `✗ check-overlay-video: ${failed} failed` : `✓ check-overlay-video: ${passed} checks${chrome ? "" : " (no browser)"}`);
process.exit(failed ? 1 : 0);

async function browser({ run, open, until, web }) {
  const data = (name) => `data:video/${name.endsWith("webm") ? "webm" : "mp4"};base64,` + clip(name).toString("base64");
  // The lower clip has 36 pictures, 30 a second, and a tone from 0.5 to 0.7 s. The upper ones have a clear left half with green hiding in it and a half clear
  // stripe: 15 pictures, 25 a second, with a tone from 0.1 to 0.25 s, and 6 pictures, 10 a second, without sound.
  const below = clip("overlay-below.mp4"), silent = Buffer.from(below), turned = Buffer.from(below), vp9 = data("overlay-top-vp9.webm"), vp8 = data("overlay-top-vp8.webm");
  silent.write("free", silent.lastIndexOf("trak"), "latin1");   // the sound track goes
  [0, 65536, 0, -65536, 0].forEach((n, i) => turned.writeInt32BE(n, turned.indexOf("tkhd") + 44 + 4 * i));   // filmed upright
  const mp4 = (b) => "data:video/mp4;base64," + b.toString("base64"), LOWER = mp4(below);
  // The same clip with a pause of `seconds` before its sound: an empty edit in front of the other one, in the room of the note behind the tracks.
  const later = (seconds) => {
    const list = below.lastIndexOf("elst"), note = below.indexOf("udta") - 4, end = below.indexOf("mdat") - 4, pause = Buffer.alloc(12), free = Buffer.alloc(end - note - 12);
    pause.writeUInt32BE(seconds * below.readUInt32BE(below.indexOf("mvhd") + 16)); pause.writeInt32BE(-1, 4); pause.writeInt32BE(65536, 8);
    free.writeUInt32BE(free.length); free.write("free", 4, "latin1");
    const all = Buffer.concat([below.subarray(0, list + 12), pause, below.subarray(list + 12, note), free, below.subarray(end)]);
    for (const box of [list, below.lastIndexOf("edts"), below.lastIndexOf("trak")]) all.writeUInt32BE(all.readUInt32BE(box - 4) + 12, box - 4);
    all.writeUInt32BE(2, list + 8); all.writeUInt32BE(note + 12 - 32, 32); return mp4(all);
  };
  // One picture a second, so that each stays on screen for a long time.
  const still = Buffer.from(silent); still.write("free", still.indexOf("edts"), "latin1"); still.writeUInt32BE(still.readUInt32BE(still.indexOf("mdhd") + 16) / 30, still.indexOf("mdhd") + 16);
  const kit = `(() => {
    // Every picture of an MP4: [seconds, number of the lower picture, number of the upper one or null], and the colors at some points of some pictures.
    window.look = async (src, { low, top, points = [] }) => {
      const u8 = new Uint8Array(await (await fetch(src)).arrayBuffer()), { tracks } = NanoodleEngine.MP4CAT.parseMp4(u8), film = tracks.find((t) => t.kind === "video"), cfg = film.codecCfg.subarray(8), rows = [], colors = [];
      const shot = (f) => { const c = new OffscreenCanvas(f.displayWidth, f.displayHeight), g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(f, 0, 0); return g; };
      const number = (g, [x, y, w, h]) => { let n = 0; for (let b = 0; b < 8; b++) { const v = g.getImageData(x + Math.floor((b + .5) * w / 8), y + (h >> 1), 1, 1).data; if (Math.max(...v.slice(0, 3)) - Math.min(...v.slice(0, 3)) > 60) return null; if (v[1] > 128) n |= 1 << b; } return n; };
      const d = new VideoDecoder({ error: console.error, output(f) { const g = shot(f), i = rows.length; rows.push([+(f.timestamp / 1e6).toFixed(3), number(g, low), top ? number(g, top) : null]); for (const [at, x, y] of points) if (at === i) colors.push([...g.getImageData(x, y, 1, 1).data].slice(0, 3)); f.close(); } });
      d.configure({ codec: "avc1." + [...cfg.subarray(1, 4)].map((n) => n.toString(16).padStart(2, "0")).join(""), description: cfg }); let at = 0;
      for (const s of film.samples) { d.decode(new EncodedVideoChunk({ type: s.sync ? "key" : "delta", timestamp: Math.round((at + s.cts) / film.timescale * 1e6), data: u8.subarray(s.offset, s.offset + s.size) })); at += s.dur; }
      await d.flush(); return { rows, colors, size: film.width + "x" + film.height, seconds: +(at / film.timescale).toFixed(2), sound: tracks.some((t) => t.kind === "audio") };
    };
    // When it is loud, in steps of 50 ms.
    window.heard = async (src) => { const b = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await (await fetch(src)).arrayBuffer()), d = b.getChannelData(0), on = [];
      for (let i = 0; i * 2400 < d.length; i++) { let s = 0; for (const v of d.subarray(i * 2400 + 600, i * 2400 + 1800)) s += v * v; if (Math.sqrt(s / 1200) > .01) on.push(i * 50); } return on.join(); };
  })()`;
  // What has to show: the lower picture at that time, and the upper one that is due.
  const due = (rows, fields, clip, lowRate = 30) => rows.every(([t, low, top], i) => {
    const mid = (t + (rows[i + 1]?.[0] ?? 1.2)) / 2, from = mid - (fields.start || 0), n = Math.floor(from * clip.rate + 1e-6);
    const want = from < 0 || (from >= clip.count / clip.rate && fields.ending === "leave") ? null : fields.ending === "loop" ? n % clip.count : Math.min(n, clip.count - 1);
    return low === Math.floor(mid * lowRate) && top === want;
  });
  const VP9 = { rate: 25, count: 15 }, VP8 = { rate: 10, count: 6 };
  const near = (a, b, d = 14) => a.every((v, i) => Math.abs(v - b[i]) <= d);

  await open("/", "typeof loadNjsEngine === 'function' && !!graph.nodes.length");
  await run(kit); await run(`Promise.all([loadNjsEngine(), loadMediaTools()]).then(([e, m]) => { window.NanoodleEngine = e; window.M = m; })`);
  // A portrait with a red band that disappears entirely at half the width of the landscape.
  const tall = await run(`(async () => {
    const clip = await M.animateFrames({ width: 180, height: 320, fps: 10, seconds: .3 }, g => {
      g.fillStyle = "#1464dc"; g.fillRect(0, 0, 180, 320); g.fillStyle = "#e42832"; g.fillRect(0, 0, 180, 96);
    }, { mp4: NanoodleEngine.MP4CAT, recipe: "portrait", pictures: [] });
    return urlToDataUrl(clip);
  })()`);
  const CASES = { corner: [LOWER, vp9, { scale: 50 }], again: [LOWER, vp9, { scale: 50, place: "bottom right", start: ".3", ending: "loop", sound: "both" }], gone: [mp4(silent), vp8, { scale: 50, x: 100, y: 100, place: "top left", start: .2, ending: "leave", sound: "top" }],
    crop: [mp4(silent), tall, { scale: 50 }], fit: [mp4(silent), tall, { scale: 50, fitInside: true }],
    upright: [mp4(turned), vp9, { scale: 100, place: "bottom" }], late: [LOWER, vp9, { start: 5 }] };
  const nodes = [], links = [];
  for (const [id, [a, b, fields]] of Object.entries(CASES)) {
    nodes.push({ id: id + "A", type: "vupload", x: 0, y: 0, fields: { video: a } }, { id: id + "B", type: "vupload", x: 0, y: 300, fields: { video: b } }, { id, type: "overlayvideo", x: 400, y: 0, fields });
    links.push({ id: id + 1, from: { node: id + "A", port: "video" }, to: { node: id, port: "video" } }, { id: id + 2, from: { node: id + "B", port: "video" }, to: { node: id, port: "top" } });
  }
  // The size comes from a step that writes "50%", and the start from a number.
  nodes.push({ id: "half", type: "text", x: 0, y: 0, fields: { text: "50%" } }, { id: "wired", type: "overlayvideo", x: 0, y: 0, fields: { scale: 10 } });
  links.push({ id: "w1", from: { node: "cornerA", port: "video" }, to: { node: "wired", port: "video" } }, { id: "w2", from: { node: "cornerB", port: "video" }, to: { node: "wired", port: "top" } }, { id: "w3", from: { node: "half", port: "text" }, to: { node: "wired", port: "scale" } });
  const GRAPH = JSON.stringify({ v: 1, nodes, links }), ids = JSON.stringify([...Object.keys(CASES), "wired"]), first = {};
  const L = [0, 0, 320, 45], T = [240, 90, 80, 22];   // where the numbers stand
  const judge = async (name, surface) => {   // got: { id: { out, error } }
    const src = (id) => `got.${id}.out.video`, see = (id, how) => run(`look(${src(id)}, ${JSON.stringify(how)})`);
    const corner = await see("corner", { low: L, top: T, points: [[3, 200, 120], [3, 280, 118], [3, 280, 129], [30, 100, 100]] });
    ok(corner.rows.length === 36 && due(corner.rows, {}, VP9), `${name}: at every moment the right picture of both, and the last one stays: ${JSON.stringify(corner.rows)}`);
    same([corner.size, corner.seconds, corner.sound], ["320x180", 1.2, true], name + ": as large and as long as the video below");
    ok(near(corner.colors[0], [40, 90, 160]) && near(corner.colors[1], [200, 60, 40]) && near(corner.colors[2], [120, 75, 100]) && near(corner.colors[3], [40, 90, 160]), `${name}: clear parts show what is below, half clear ones mix, and colors stay: ${JSON.stringify(corner.colors)}`);
    same(await run(`heard(${src("corner")})`), "500,550,600,650", name + ": the sound of the video below, at its time");
    const again = await see("again", { low: L, top: T });
    ok(due(again.rows, { start: .3, ending: "loop" }, VP9), `${name}: it starts at 0.3 s and starts again at 0.9 s: ${JSON.stringify(again.rows)}`);
    same(await run(`heard(${src("again")})`), "400,450,500,550,600,650,1000,1050,1100", name + ": both sounds, the upper one with its pictures");
    const gone = await see("gone", { low: L, top: T });
    ok(due(gone.rows, { start: .2, ending: "leave" }, VP8), `${name}: VP8 at 10 pictures a second, gone at its end: ${JSON.stringify(gone.rows)}`);
    same(gone.sound, false, name + ": no sound where neither has one");
    const upright = await see("upright", { low: L, top: [90, 219, 90, 24], points: [[3, 170, 100], [3, 60, 290]] });
    ok(upright.size === "180x320" && upright.rows.every(([t, , top], i) => top === Math.min(14, Math.floor(((t + (upright.rows[i + 1]?.[0] ?? 1.2)) / 2) * 25))), `${name}: over a video filmed upright: ${upright.size} ${JSON.stringify(upright.rows)}`);
    ok(near(upright.colors[1], [40, 90, 160]), `${name}: which shows through the clear half: ${JSON.stringify(upright.colors)}`);
    const points = [[0, 280, 24], [0, 184, 120]], crop = await see("crop", { low: L, points }), fit = await see("fit", { low: L, points });
    ok(crop.colors.every(c => near(c, [20, 100, 220])) && near(fit.colors[0], [228, 40, 50]) && near(fit.colors[1], [40, 90, 160]), name + ": Fit inside restores the red band and exposes the background beside the narrower portrait");
    same(await run(`got.late.error`), "The video on top starts after the other one has ended. Set an earlier start.", name + ": a start past the end");
    same([await run(`got.wired.out.video === got.corner.out.video`), await run(`got.corner.out.video`)], [true, first[surface] ??= await run(`got.corner.out.video`)], name + ": a wired 50% is the typed one, and the file is the same every time");
  };

  // The preview must be correct before any step runs. Change the actual checkbox in each form.
  const demo = JSON.stringify({ v: 1, nodes: nodes.filter(n => n.id.startsWith("crop")), links: links.filter(l => l.to.node === "crop") });
  const preview = async (name) => {
    await until(`panel.querySelector("canvas") && panel.textContent.includes("Top 104 px")`, 10000);
    ok(await run(`!toggleFit.checked && panel.offsetHeight > 0 && panel.textContent.includes("160 × 284 px")`), name + ": the old width shows its crop with no extra controls opened");
    await run("toggleFit.click()");
    await until(`panel.textContent.includes("Fully visible")`, 10000);
    ok(await run(`panel.textContent.includes("101 × 180 px") && (() => {
      const c = panel.querySelector("canvas"), p = c.getContext("2d").getImageData(c.width * .9, c.height * .15, 1, 1).data;
      return p[0] > 180 && p[2] < 90;
    })()`), name + ": the red band is in view before Run");
  };
  await run(`applyGraphData(${demo}); window.panel = byId("crop").el.querySelector("[data-overlay-preview]"); window.toggleFit = byId("crop").el.querySelector('[data-f="fitInside"]'); 0`);
  await preview("editor");
  ok(await run(`serializeGraph().nodes.find(n => n.id==="crop").fields.fitInside`), "Fit inside survives saving");
  await run(`toggleFit.click(); { const place = byId("crop").el.querySelector('[data-f="place"]'); place.value = "middle"; place.dispatchEvent(new Event("change", {bubbles:true})); }`);
  await until(`panel.textContent.includes("Top 52 px") && panel.textContent.includes("Bottom 52 px")`, 10000);
  await run(`removeLink("crop2"); 0`); await until(`panel.hidden && !panel.querySelector("canvas")`, 10000);
  const remote = "https://media.example/never-load-this-preview.mp4";
  await run(`M.overlayPreview(panel, String)([${JSON.stringify(LOWER)}, "${remote}"], {})`);
  for (const engine of ["0", "1"]) {
    await run(`localStorage.setItem("njs_engine", "${engine}"); applyGraphData(${GRAPH}), 0`);
    await until(`byId("wired").el.querySelector("[data-overlay-preview]").textContent.includes("160 × 90 px")`, 10000);
    for (let round = 1; round < 5; round++) {
      await run(`runGroup(${ids}, undefined, true).then(() => 0)`);
      await run(`window.got = Object.fromEntries(${ids}.map((id) => { const n = byId(id); return [id, { out: n.out, error: n.el.dataset.status === "done" ? "" : n.el.querySelector(".result")?.innerText.replace(/^⚠ /, "") }]; })), 0`);
      if (round === 1 || round === 4) await judge(`editor, engine ${engine}, run ${round}`, "editor"); else same(await run(`got.corner.out.video`), first.editor, `editor, engine ${engine}, run ${round}: the same file`);
    }
  }
  { // the card
    await run(`applyGraphData({ v: 1, nodes: [], links: [] }); window.o = addNode("overlayvideo", 0, 0).id; window.card = byId(o); 0`);
    const place = () => run(`[card.el.querySelector('[data-f="place"]').closest("div").offsetParent !== null, card.el.querySelector('[data-f="x"]').placeholder, card.el.querySelector('[data-f="y"]').placeholder]`);
    const put = (f, v) => run(`{ const i = card.el.querySelector('[data-f="${f}"]'); i.value = "${v}"; for (const e of ["input", "change"]) i.dispatchEvent(new Event(e, { bubbles: true })); } 0`);
    same(await place(), [true, "100", "100"], "a new card names a place, and the empty numbers show what it means");
    await put("place", "top"); same(await place(), [true, "50", "0"], "they follow it");
    await put("x", 10); same((await place())[0], true, "one number leaves the other half to the place");
    await put("y", 20); same((await place())[0], false, "with both the place says nothing any more");
    ok(await run(`card.el.innerText.includes("Free, on your device.")`), "the card says that it is free");
    const wires = ["x", "y"].map((port) => ({ id: port, from: { node: "t" + port, port: "text" }, to: { node: "c", port } })), wiredCard = JSON.stringify({ v: 1, nodes: [{ id: "tx", type: "text", x: 0, y: 0, fields: { text: "10" } }, { id: "ty", type: "text", x: 0, y: 200, fields: { text: "20" } }, { id: "c", type: "overlayvideo", x: 400, y: 0, fields: { place: "top" } }], links: wires });
    await run(`applyGraphData(${wiredCard}); card = byId("c"); 0`); same((await place())[0], false, "nor when both numbers come by wire, right after loading");
    await run(`removeLink("y"); 0`); same((await place())[0], true, "without one of the wires the place counts again");
    await run(`applyGraphData({ v: 1, nodes: [], links: [] }); o = addNode("overlayvideo", 0, 0).id; 0`);
    await run(`runGroup([o]).then(() => 0)`); ok((await run(`document.body.innerText`)).includes("Connect the video below."), "without a video it says what is missing");
    await run(`window.v = addNode("vupload", 0, 0, { video: ${JSON.stringify(LOWER)} }).id; connect(v, "video", o, "video"); runGroup([o]).then(() => 0)`); ok((await run(`document.body.innerText`)).includes("Connect the video on top."), "and the second one");
  }
  { // A long still picture, a sound that begins late, and settings that change nothing.
    const over = (a, b, fields, more = "") => `M.overlayVideo(${JSON.stringify(a)}, ${JSON.stringify(b)}, ${JSON.stringify(fields)}, { mp4: NanoodleEngine.MP4CAT${more} })`;
    // Every picture takes 5 ms here and a second on the clock, so the reader rests for far more than 20 seconds while nobody needs its next one.
    const calm = await run(`(async () => { const now = performance.now, a = new AbortController(); let ahead = 0, done = 0, back = false; performance.now = () => now.call(performance) + ahead;
      try { const r = await look(await ${over(mp4(still), vp8, { scale: 50, ending: "loop" }, `, signal: a.signal, progress: (k) => { for (const t = now.call(performance) + 5; now.call(performance) < t;); ahead += 1000; if (k < done) { back = true; a.abort(); } done = k; }`)}, ${JSON.stringify({ low: L, top: T })}); return { ...r, back }; }
      catch (e) { return { back, rows: [], error: e.message }; } finally { performance.now = now; } })()`);
    ok(!calm.back && calm.seconds === 36 && calm.rows.length === 360 && calm.rows.every(([t, low, top]) => low === Math.floor(t + .02) && top === Math.floor((t + .02) * 10) % 6), `pictures that stay for long don't make it start over: ${JSON.stringify([calm.back, calm.error, calm.seconds, calm.rows.length])}`);
    same(await run(`(async () => [await heard(await ${over(later(.4), vp9, {})}), await heard(await ${over(LOWER, later(.3), { sound: "top" })}), await heard(await M.trimVideo(${JSON.stringify(later(.4))}, { start: .2, length: .9, size: "keep" }, { mp4: NanoodleEngine.MP4CAT }))])()`), ["900,950,1000,1050", "800,850,900,950", "700,750,800,850"], "a sound that begins later than the pictures keeps that pause");
    same(await run(`(async () => { const all = [await ${over(LOWER, vp9, { x: 10, y: 20, place: "top left" })}, await ${over(LOWER, vp9, { x: "10", y: 20, place: "bottom right", scale: "30" })}, await ${over(LOWER, vp9, { x: 10, place: "top left" })}]; return [all[0] === all[1], all[0] === all[2]]; })()`), [true, false], "with both numbers, another place makes no new file");
  }
  { // The slow way: the browser's own player looks up every picture. And Stop.
    const over = (fields, more = "") => `M.overlayVideo(${JSON.stringify(LOWER)}, ${JSON.stringify(vp8)}, ${JSON.stringify(fields)}, { mp4: NanoodleEngine.MP4CAT${more} })`;
    await run(`window.can = VideoDecoder.isConfigSupported; VideoDecoder.isConfigSupported = async () => ({ supported: false }); 0`);
    const slow = await run(`${over({ scale: 50, start: .24 })}.then((src) => look(src, ${JSON.stringify({ low: L, top: T, points: [[20, 200, 120], [20, 280, 120]] })}))`);
    ok(slow.rows.length === 36 && due(slow.rows, { start: .24 }, VP8), `where the decoder can't open a file, the player finds the same pictures: ${JSON.stringify(slow.rows)}`);
    ok(near(slow.colors[0], [40, 90, 160]) && near(slow.colors[1], [200, 60, 40]), "and clear parts stay clear: " + JSON.stringify(slow.colors));
    await run(`VideoDecoder.isConfigSupported = can; 0`);
    same(await run(`(async () => { const a = new AbortController(), seen = [], p = ${over({ scale: 51 }, `, signal: a.signal, progress: (k) => { seen.push(k); a.abort(); }`)}; return [await p.then(() => "finished", (e) => e.name), seen.length < 9, await ${over({ scale: 51 })}.then((s) => s.slice(0, 5))]; })()`), ["AbortError", true, "blob:"], "Stop ends it, and the next run makes it");
    same(await run(`M.overlayVideo(${JSON.stringify(LOWER)}, "data:video/mp4;base64,AAAA", {}, { mp4: NanoodleEngine.MP4CAT }).catch((e) => e.message)`), "Couldn’t read one of the videos. Use an MP4 file.", "a file that is no video");
    same(await run(`(async () => { const was = VideoEncoder; delete window.VideoEncoder; try { return await ${over({})}; } catch (e) { return e.message; } finally { window.VideoEncoder = was; } })()`), "This browser can’t lay one video over another. Use a current version of Chrome, Edge or Safari.", "a browser without the encoder");
  }
  same(await run("asked"), [], "the editor sent nothing");
  ok(!web.includes(remote), "no extra download for a public link");

  await open("/play.html", "!!window.NoodleApp?.mount");
  const packed = await run(`packMediaTools(${JSON.stringify(read("vendor/media-tools/media-tools.mjs"))})`).catch(() => null) ?? pack();
  function pack() { const at = player.indexOf("function packMediaTools("); return new Function("return (" + player.slice(at, player.indexOf("\n}", at) + 2) + ")")()(read("vendor/media-tools/media-tools.mjs")); }
  const engine = await run(`document.getElementById("njs-engine").textContent`), runtime = await run(`[...document.scripts].map((s) => s.text).find((t) => t.includes("window.NoodleApp = (function") && !t.includes("function bundle("))`);
  const body = (more) => `<!doctype html><html><head><meta charset="utf-8"><title>t</title><script>window.NOODLE_GRAPH = ${GRAPH}</script></head><body><button id="app-run">Run</button><div id="app-status"></div><div id="app-output"></div>` + [engine, more, runtime].map((s) => `<script>\n${s.replace(/<\/script/gi, "<\\/script")}\n</script>`).join("") + "</body></html>";
  Object.assign(files, { "/app.html": { body: body("") }, "/downloads/app.html": { body: body(packed) } });
  for (const [name, path] of [["player", "/app.html"], ["downloaded app", "/downloads/app.html"]]) {
    await open(path, "!!window.NoodleApp?.runGraph"); await run(kit);
    for (const engine of ["0", "1"]) for (let round = 1; round < 5; round++) {
      await run(`(async () => { localStorage.setItem("njs_engine", "${engine}"); const g = NoodleApp.materialize(NOODLE_GRAPH), out = {}, bad = {}; await NoodleApp.runGraph(g, { onStatus: (id, s, m) => { if (s === "error") bad[id] = m; }, onResult: (n) => { out[n.id] = n.out; } }).catch(() => {}); window.got = Object.fromEntries(${ids}.map((id) => [id, { out: out[id], error: bad[id] || "" }])); })()`);
      if (round === 1) await judge(`${name}, engine ${engine}`, name); else same(await run(`got.corner.out?.video`), first[name], `${name}, engine ${engine}, run ${round}: the same file`);
    }
    same(await run("asked"), [], name + " sent nothing");
    const offered = (fields, wired) => run(`NoodleApp.deriveSettings(NoodleApp.materialize(${JSON.stringify({ v: 1, nodes: [{ id: "n", type: "text", x: 0, y: 0, fields: { text: "10" } }, { id: "c", type: "overlayvideo", x: 0, y: 0, fields }], links: wired.map((port) => ({ id: port, from: { node: "n", port: "text" }, to: { node: "c", port } })) })})).map((s) => s.field).filter((f) => /^(place|x|y)$/.test(f)).join()`);
    same([await offered({}, []), await offered({ x: 5 }, []), await offered({ x: 5, y: 5 }, []), await offered({}, ["x"]), await offered({}, ["x", "y"]), await offered({ x: 5 }, ["y"])], ["place", "place,x", "x,y", "place", "", "x"], name + ": the form offers a place only while it does something");
    await run(`window.NOODLE_GRAPH = ${demo}; document.body.insertAdjacentHTML("afterbegin", '<div id="app-inputs"></div>');
      NoodleApp.mount();
      window.panel = document.querySelector("[data-overlay-preview]"); window.toggleFit = panel.closest(".field").querySelector('input[type="checkbox"]'); 0`);
    await preview(name);
  }
}
