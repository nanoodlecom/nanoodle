#!/usr/bin/env node
/**
 * WebM clips, which can have transparent parts. Video to frames reads a time range from one by seeking, in the editor and in apps,
 * with the built-in senders and with the bundled library. A step that turns every clip into an MP4 warns on its card before the run.
 * Real browser, no key, no request leaves this computer. Skipped when no browser is found.
 */
import { chrome, withPage } from "./lib/chrome-page.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ webm-clips: " + m); } };

// 3 seconds, 10 pictures a second. The left half is transparent; the right half is red and a little brighter in every picture.
const CLEAR = "data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAqHEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggEiTbuMU6uEHFO7a1Osggpx7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjAuMTYuMTAwV0GNTGF2ZjYwLjE2LjEwMESJiECncAAAAAAAFlSua8WuAQAAAAAAADzXgQFzxYjhLCGk8yrObpyBACK1nIN1bmSIgQCGhVZfVlA5g4EBI+ODhAX14QDgjbCBoLqBWpqBAlPAgQESVMNnQIBzc6BjwIBnyJpFo4dFTkNPREVSRIeNTGF2ZjYwLjE2LjEwMHNz2mPAi2PFiOEsIaTzKs5uZ8ilRaOHRU5DT0RFUkSHmExhdmM2MC4zMS4xMDIgbGlidnB4LXZwOWfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDMuMDAwMDAwMDAwAB9DtnVIw+eBAKDpobGBAAAAgkmDQgAJ8AWWADgkHBhCAAAwYAAAZz///zjWf////3Ix/////3UIOoqZRS54daGzprHugQGlrIJJg0IACfAFlgA4JBwYQgAAMGAAAGc///9fEWE72oXD//+4TYI1Qr421RSwoMWhpYEAZACGAECSnABJQAADYAAAID//1Sn/9/Z//f2fy53onVCN0AB1oZimlu6BAaWRhgBAkpwASUAAAyAAAFn5huD7gZygxKGkgQDIAIYAQJKcAErAAANgAAAgP//M5//zdv/8bf+HW9E6oRugdaGYppbugQGlkYYAQJKcAErAAAMgAABZ+Ybg+4GcoMWhpYEBLACGAECSnABJwAADYAAAID//0TP/9xB//cQfxG3onVCN0AB1oZimlu6BAaWRhgBAkpwAScAAAyAAAFn5huD7gZygxaGlgQGQAIYAQJKcAEigAANgAAAgP//bzf/7dn//Lu/u3JqMVKkQAHWhmKaW7oEBpZGGAECSnABIoAADIAAAWfmG4PuBnKDFoaWBAfQAhgBAkpwAR4AAA2AAACA//+OL//0hv/+aP/oBvROqEboAdaGYppbugQGlkYYAQJKcAEeAAAMgAABZ+Ybg+4GcoMWhpYECWACGAECSnABG4AADYAAAID//56n//hAf/8ID/Z7eidUI3QB1oZimlu6BAaWRhgBAkpwARuAAAyAAAFn5huD7gZygxaGlgQK8AIYAQJKcAEZAAANgAAAgP//rF///Ep//5y3/SkmoxUqRAHWhmKaW7oEBpZGGAECSnABGQAADIAAAWfmG4PuBnKDFoaWBAyAAhgBAkpwARcAAA2AAACA//+3F//9Vf//06P/AJNRipUiAdaGYppbugQGlkYYAQJKcAEXAAAMgAABZ+Ybg+4GcoMahpoEDhACGAECSnABFQAADYAAAID//8QT//4gn//xBP/w/+0TqhG6AdaGYppbugQGlkYYAQJKcAEVAAAMgAABZ+Ybg+4GcoMGhoYED6ACGAMCSnABCgAADYAAAf7i///Cx2NgnyCJbQtHkgHWhmKaW7oEBpZGGAMCSnABCgAADIAAAWfmG4PuBnKDGoaaBBEwAhgBAkpwAROAAA2AAACA///Lkf/+XI//8uR/8tu9E6oRugHWhmKaW7oEBpZGGAECSnABE4AADIAAAWfmG4PuBnKDGoaaBBLAAhgBAkpwARGAAA2AAACA///Vf///Vf///Vf//VRiOrxvPgHWhmKaW7oEBpZGGAECSnABEYAADIAAAWfmG4PuBnKDGoaaBBRQAhgBAkpwARAAAA2AAACA///gS///gS///gS//gBJqMVKkQHWhmKaW7oEBpZGGAECSnABEAAADIAAAWfmG4PuBnKDGoaaBBXgAhgBAkpwAQ6AAA2AAACA///m2f//m2f//m2f/zSe0TqhG6HWhmKaW7oEBpZGGAECSnABDoAADIAAAWfmG4PuBnKDHoaeBBdwAhgBAkpwAQ0AAA2AAACA///v3///37///79//98mI6vG8+AB1oZimlu6BAaWRhgBAkpwAQ0AAAyAAAFn5huD7gZygx6GngQZAAIYAQJKcAEMAAANgAAAgP//9ab//+tN///Wm//qlVrlReeQAdaGYppbugQGlkYYAQJKcAEMAAAMgAABZ+Ybg+4GcoMehp4EGpACGAECSnABCwAADYAAAID///gl///wS///4Jf/74SajFSpEAHWhmKaW7oEBpZGGAECSnABCwAADIAAAWfmG4PuBnKDHoaeBBwgAhgBAkpwAQoAAA2AAACA///9Fn//+iz///RZ//yfvROqEboB1oZimlu6BAaWRhgBAkpwAQoAAAyAAAFn5huD7gZygyqGqgQdsAIYAQJKcAEJAAANgAAAgP///4bz///+G8////hvP//w3ZNRipUiAdaGYppbugQGlkYYAQJKcAEJAAAMgAABZ+Ybg+4GcoMyhrIEH0ACGAMCSnABAIAADYAAAID////lBV////lBV////lBV///KCatcqLzyAdaGYppbugQGlkYYAwJKcAEAgAAMgAABZ+Ybg+4GcoMuhq4EINACGAECSnABCAAADYAAAID///+VYf///lWH///5Vh//+VW9onVCN0AB1oZimlu6BAaWRhgBAkpwAQgAAAyAAAFn5huD7gZygy6GrgQiYAIYAQJKcAEHgAANgAAAgP///5yg///+coP///nKD//5ybeidUI3QAHWhmKaW7oEBpZGGAECSnABB4AADIAAAWfmG4PuBnKDLoauBCPwAhgBAkpwAQcAAA2AAACA////nKD///5yg///+coP//nJt6J1QjdAAdaGYppbugQGlkYYAQJKcAEHAAAMgAABZ+Ybg+4GcoMuhq4EJYACGAECSnABBgAADYAAAID///+qZv///1TN///+qZv//qmKtcqLzyAB1oZimlu6BAaWRhgBAkpwAQYAAAyAAAFn5huD7gZygy6GrgQnEAIYAQJKcAEFgAANgAAAgP///7IJ////ZBP///7IJ//+yBk1GKlSIAHWhmKaW7oEBpZGGAECSnABBYAADIAAAWfmG4PuBnKDLoauBCigAhgBAkpwAQSAAA2AAACA////v/J///9/5P///v/J//9/33onVCN0AdaGYppbugQGlkYYAQJKcAEEgAAMgAABZ+Ybg+4GcoMuhq4EKjACGAECSnABBAAADYAAAID////F8X///8Xxf///xfF//+L3q1yovPIB1oZimlu6BAaWRhgBAkpwAQQAAAyAAAFn5huD7gZygy6GrgQrwAIYAQJKcAEDgAANgAAAgP///8v0////y/T////L9P//5fmTUYqVIgHWhmKaW7oEBpZGGAECSnABA4AADIAAAWfmG4PuBnKDLoauBC1QAhgBAkpwAQOAAA2AAACA////y/T////L9P///8v0///l+ZNRipUiAdaGYppbugQGlkYYAQJKcAEDgAAMgAABZ+Ybg+4GcHFO7a5G7j7OBALeK94EB8YIBqPCBAw==";
const node = (id, type, fields) => ({ id, type, x: 0, y: 0, fields }), graph = (from, type, fields = {}, port = "video") => ({ v: 1, nodes: [from, node("f", type, fields)], links: [{ id: "l", from: { node: "s", port: "video" }, to: { node: "f", port } }] });
const file = (video) => node("s", "vupload", { video }), frames = (fields, video = CLEAR) => graph(file(video), "vframes", fields);
const LARGE = "These frames are larger than 64 MB together. Take fewer frames or use a smaller video.";
const LOST = "This step makes an MP4: transparent parts of a WebM are lost.";

function stub() {
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en");
  const remover = (id, background) => ({ id, name: id, object: "model", category: "", capabilities: { video_generation: true, video_to_video: true }, architecture: { modality: "video->video", input_modalities: ["video"], output_modalities: ["video"] }, pricing: { per_second: 0.01, currency: "USD" },
    supported_parameters: { parameters: { output_format: { type: "select", default: background ? "" : "mp4", options: ["", "mp4", "webm"].slice(background ? 0 : 1).map((value) => ({ value, label: value || "Auto" })) }, ...(background ? { background: { type: "select", default: "transparent", options: [{ value: "transparent" }, { value: "white" }] } } : {}) }, defaults: background ? { output_format: "", background: "transparent" } : { output_format: "mp4" } } });
  const real = window.fetch, json = (o) => new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json" } });
  window.fetch = async (input, opt = {}) => {
    const u = new URL(String(input.url || input), location.href);
    if (u.origin === location.origin || /^(blob|data):/.test(u.protocol)) return real(input, opt);
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Failed to fetch");
    return json({ data: u.pathname === "/api/v1/video-models" ? [remover("t/cutout"), remover("t/auto", true)] : [] });
  };
  // Every PNG takes 14 MB, and without WebP a PNG comes instead, as in Safari.
  const drawn = HTMLCanvasElement.prototype.toDataURL;
  window.heavy = (webp) => { HTMLCanvasElement.prototype.toDataURL = webp == null ? drawn : function (type, q) { const url = drawn.call(this, type === "image/webp" && !webp ? "image/png" : type, q); return url.startsWith("data:image/png") ? url + " ".repeat(14 << 20) : url; }; };
  // How bright the red is in each picture, and its file type with the opacity of the left half, which is transparent in the clip.
  const kinds = async (out) => { const r = []; for (let i = 1; out?.["frame" + i]; i++) { const p = new Image(); p.src = out["frame" + i]; await p.decode(); const c = document.createElement("canvas"); c.width = p.width; c.height = p.height; const x = c.getContext("2d"); x.drawImage(p, 0, 0); r.push(p.src.slice(11, 14) + x.getImageData(p.width * .2 | 0, p.height / 2 | 0, 1, 1).data[3]); } return [...new Set(r)].join(); };
  const seen = async (out) => { const r = []; for (let i = 1; out?.["frame" + i]; i++) { const p = new Image(); p.src = out["frame" + i]; await p.decode(); const c = document.createElement("canvas"); c.width = p.width; c.height = p.height; const x = c.getContext("2d"); x.drawImage(p, 0, 0); const [red, green] = x.getImageData(p.width * .8 | 0, p.height / 2 | 0, 1, 1).data; r.push(red + green); } return r; };
  window.inEditor = async (g) => { applyGraphData(g); await runGroup(["f"]); const n = byId("f"); return { note: n.el.dataset.status === "error" ? n.el.querySelector(".result").textContent : "", seen: await seen(n.out), kinds: await kinds(n.out) }; };
  window.inPlayer = async (g) => { const live = NoodleApp.materialize(g); let note = ""; await NoodleApp.runGraph(live, { seeds: ["f"], onStatus: (id, s, m) => { if (id === "f" && s === "error") note = m; } }).catch((e) => { note = e.message; }); return { note, seen: await seen(live.byId("f").out), kinds: await kinds(live.byId("f").out) }; };
  window.warning = async (g) => { applyGraphData(g); await new Promise((r) => setTimeout(r, 60)); return byId("f").el.querySelector(".clearlost")?.textContent || ""; };
  // A clip recorded in the page: 1.2 seconds that get brighter. Such a file does not say how long it is, and claims to be transparent.
  window.record = async () => {
    const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d", { alpha: false }), rec = new MediaRecorder(c.captureStream(20), { mimeType: "video/webm" }), parts = [], began = performance.now();
    rec.ondataavailable = (e) => parts.push(e.data); rec.start();
    const paint = setInterval(() => { x.fillStyle = `rgb(${40 + (performance.now() - began) / 1200 * 200 | 0},0,0)`; x.fillRect(0, 0, 64, 64); }, 40);
    await new Promise((r) => setTimeout(r, 1200)); clearInterval(paint); await new Promise((r) => { rec.onstop = r; rec.stop(); });
    return new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(new Blob(parts, { type: "video/webm" })); });
  };
}

const near = (got, want) => got.length === want.length && got.every((v, i) => Math.abs(v - want[i]) < 14), rising = (l) => l.length > 1 && l.every((v, i) => !i || v > l[i - 1] + 5);
async function reads(where, call, recorded) {
  const r = (g) => call(g), show = (x) => where + ": " + JSON.stringify(x);
  // Every picture is a step brighter than the one before it, so the numbers tell which ones came out.
  let got = await r(frames({ frames: 3, gap: 1, dir: "start", startSec: 0.55 })); const [first, second, third] = got.seen;
  ok(!got.note && got.seen.length === 3 && rising(got.seen), "a range is read from a WebM. " + show(got));
  ok(got.kinds === "png0", "its clear parts stay clear. " + show(got));
  got = await r(frames({ frames: 9, gap: 1, dir: "start", startSec: 0.55, endSec: 1.9 })); ok(near(got.seen, [first, second]), "and ends where it should. " + show(got));
  got = await r(frames({ frames: 3, gap: 1, dir: "end", startSec: 0.5, endSec: 2.55 })); ok(near(got.seen, [third, second, first]), "from the end it runs backwards. " + show(got));
  got = await r(frames({ frames: 1, startSec: 9 })); ok(/No video frames in the requested range/.test(got.note), "past the end there is nothing. " + show(got));
  for (const fields of [{ frames: 2, stride: 10 }, { frames: 2, gap: 0, startSec: 0 }]) { got = await r(frames(fields)); ok(/Only an H\.264 MP4 can be counted frame by frame.*set a gap in seconds/.test(got.note) && !got.seen.length, "pictures can't be counted, and it says what to do. " + show(got)); }
  got = await r(frames({ frames: 3, gap: 0.3, dir: "start", startSec: 0.2 }, recorded)); ok(!got.note && rising(got.seen) && got.seen.length === 3 && got.kinds === "jpe255", "a clip recorded in a browser. " + show(got));
  // Without a range the clear parts stay clear too, and a time before the first picture gives the first one again.
  got = await r(frames({ frames: 5, gap: 1, dir: "end" })); ok(!got.note && got.seen.length === 5 && rising(got.seen.slice(0, 3).reverse()) && got.seen[4] === got.seen[3] && got.kinds === "png0", "pictures by their time. " + show(got));
  got = await r(frames({ frames: 1 })); ok(got.seen.length === 1 && got.kinds === "png0", "the last picture. " + show(got));
  // Large PNG frames: a WebP takes less room. A browser that writes no WebP stops with what to do, as black parts would be wrong.
  for (const range of [{}, { startSec: 0 }]) for (const webp of [true, false]) {
    await call(null, webp); got = await r(frames({ frames: 5, gap: 0.5, dir: "start", ...range })); await call(null);
    ok(webp ? !got.note && got.kinds === "web0" && got.seen.length === 5 : got.note.endsWith(LARGE) && !got.seen.length, `large frames, ${webp ? "" : "no "}WebP, ${JSON.stringify(range)}. ` + show(got));
  }
}

if (!chrome) { console.log("⊘ webm-clips: no Chrome, nothing checked"); process.exit(0); }
try {
  await withPage(stub, async ({ run, open }) => {
    await open("/", "typeof catalogs !== 'undefined' && catalogs.video?.length === 2");
    const recorded = await run("record()");
    const calls = (name) => (g, webp) => run(g ? `${name}(${JSON.stringify(g)})` : `heavy(${webp}), 0`);
    await reads("editor", calls("inEditor"), recorded);

    const warns = async (g, want, what) => { const said = await run(`warning(${JSON.stringify(g)})`); ok(want ? said === "⚠ " + LOST : !said, `${what}: ${said || "no warning"}`); };
    const cutout = (model, modelOpts) => graph(node("s", "vedit", { model, modelOpts }), "combine", {}, "vid1");
    for (const [type, port] of [["combine", "vid2"], ["soundtrack"], ["trimvideo"], ["overlayvideo", "video"], ["transitionvideo", "video"], ["transitionvideo", "video2"], ["vlettering"]]) await warns(graph(file(CLEAR), type, {}, port), true, "a transparent clip into " + type);
    await warns(graph(file(CLEAR), "vframes"), false, "frames are no MP4");
    await warns(graph(file(CLEAR), "overlayvideo", {}, "top"), false, "over another video the clear parts count");
    ok(atob(recorded.split(",")[1]).includes("\x53\xC0\x81\x01"), "the recording claims transparency");
    await warns(graph(file(recorded), "combine", {}, "vid1"), false, "a recording without any");
    await warns(graph(node("s", "vupload", { url: "https://media.example.test/a.webm?x=1" }), "combine", {}, "vid1"), true, "a link to a WebM");
    await warns(graph(node("s", "vupload", { url: "https://media.example.test/a.mp4" }), "combine", {}, "vid1"), false, "a link to an MP4");
    await warns(cutout("t/cutout", {}), false, "a model that makes an MP4");
    await warns(cutout("t/cutout", { output_format: "webm" }), true, "the same one set to WebM, before it has run");
    await warns(cutout("t/auto", {}), true, "one that picks WebM for a transparent background");
    await warns(cutout("t/auto", { background: "white" }), false, "the same one with a white background");
    ok(await run(`warning(${JSON.stringify(cutout("t/cutout", { output_format: "webm" }))}).then(() => { removeLink("l"); return !byId("f").el.querySelector(".clearlost"); })`), "without the wire the warning goes");
    ok(inAllLanguages(LOST) && inAllLanguages(LARGE), "a text is not in all five languages");

    await open("/play.html", "!!window.NoodleApp && !!window.NanoodleEngine");
    for (const engine of ["built-in", "library"]) { await run(`localStorage.${engine === "library" ? 'removeItem("njs_engine")' : 'setItem("njs_engine", "0")'}, 0`); await reads("app, " + engine, calls("inPlayer"), recorded); }
  });
} catch (e) { ok(false, e.stack); }
console.log(failed ? `✗ check-webm-clips: ${failed} failed` : `✓ check-webm-clips: ${passed} checks`);
process.exit(failed ? 1 : 0);
