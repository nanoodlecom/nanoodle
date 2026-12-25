#!/usr/bin/env node
/**
 * The free media steps (vendor/media-tools): Composite images, Mix audio, and the Soundtrack step that keeps a video's own sound.
 * First the parts that are plain arithmetic, and that every surface knows the steps. Then the real editor, the real player and
 * a downloaded app run them in Chrome. That part is skipped when no browser is found. No key, no request leaves this computer.
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as tools from "../vendor/media-tools/media-tools.mjs";
import { chrome, withPage } from "./lib/chrome-page.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";
import { loadEngine } from "./play-engine.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ media-tools: " + m); } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}\n    got:  ${JSON.stringify(a)}\n    want: ${JSON.stringify(b)}`);
const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const source = read("vendor/media-tools/media-tools.mjs"), editor = read("index.html"), player = read("play.html");

// ---- where pictures go ----------------------------------------------------------------
const plan = (sizes, fields) => { const p = tools.compositePlan(sizes.map(([w, h]) => ({ w, h })), fields); return [p.width, p.height, ...p.places.map((r) => [r.x, r.y, r.w, r.h].join())]; };
const two = [[400, 200], [100, 100]];
same(plan(two, {}), [400, 600, "0,0,400,200", "0,200,400,400"], "without a layout, one under the other as wide as the widest (the libraries' default)");
same(plan(two, { layout: "over", gap: "10" }), [400, 610, "0,0,400,200", "0,210,400,400"], "with a gap between them");
same(plan(two, { layout: "row", gap: 5 }), [605, 200, "0,0,400,200", "405,0,200,200"], "side by side, as tall as the tallest");
same(plan([...two, [50, 200]], { layout: "grid", gap: 4 }), [804, 404, "0,0,400,200", "504,0,200,200", "175,204,50,200"], "a grid of cells as large as the largest");
same(plan(two, { layout: "layer" }), [400, 200, "0,0,400,200", "150,50,100,100"], "on top: half of what fits, in the middle");
same(plan(two, { layout: "layer", scale: 100, x: 100, y: 0 }), [400, 200, "0,0,400,200", "200,0,200,200"], "100% is as large as fits, and 100% across ends at the right edge");
same(plan([[300, 300], [300, 300], [300, 300]], { layout: "layer", scale: "100", x: "0", y: "100" }), [300, 300, "0,0,300,300", "0,0,300,300", "0,0,300,300"], "layers of one size land exactly on each other");

// ---- when sounds play, and how loud -----------------------------------------------------
const mix = (fields, ...sounds) => tools.mixPlan(sounds.map(([port, seconds]) => ({ port, seconds })), fields);
same(mix({}, ["audio", 3], ["audio2", 5]), { seconds: 5, parts: [{ at: 0, gain: 1 }, { at: 0, gain: 1 }] }, "together, at full volume, until the longest ends");
same(mix({ volume2: "25", start: 2 }, ["audio", 4], ["audio2", 5]), { seconds: 6, parts: [{ at: 2, gain: 1 }, { at: 0, gain: .25 }] }, "a voice that starts later over quieter music");
same(mix({ mode: "sequence", start2: 9, volume3: 0 }, ["audio", 3], ["audio2", 5], ["audio3", 1]), { seconds: 9, parts: [{ at: 0, gain: 1 }, { at: 3, gain: 1 }, { at: 8, gain: 0 }] }, "one after another ignores the start times");
same(mix({ volume3: 50 }, ["audio", 1], ["audio3", 1]).parts[1].gain, .5, "a volume belongs to its socket, also when one is left open");

// ---- registered everywhere --------------------------------------------------------------
const STEPS = { composite: "Composite images", mixaudio: "Mix audio" };
const icons = JSON.parse(read("brand/nanoodle-v1.2.0/icons.json")).nodes, card = read("share-card.mjs"), guide = read("guide/graph-format.html");
for (const [type, title] of Object.entries(STEPS)) {
  const entry = new RegExp(`\\n {2,4}${type}: \\{\\n {4,6}em:"[^"]+", title:"${title}"`);
  ok(entry.test(editor) && entry.test(player) && icons[type]?.label === title && card.includes(`${type}:'${title}'`) && guide.includes(`<td><code>${type}</code></td><td>${title}</td>`), type + " is known to the editor, the player, the icons, the link preview and the guide");
}
const fieldsOf = (html) => html.match(/combine:"dedup", .*/)[0];
same(fieldsOf(editor), fieldsOf(player), "both accept the same wires");
const spoken = [...source.matchAll(/new Error\("([^"]+)"/g)].map((m) => m[1]);
ok(spoken.length >= 5, "found the messages: " + spoken.length);
for (const s of spoken) {
  ok(inAllLanguages(s), "the editor says it in five more languages: " + s);
  ok(["es", "fr", "de", "pt", "ja"].every((l) => new RegExp("\\b" + l + ':"').test(player.split("\n  " + JSON.stringify(s) + ":{")[1]?.split("\n")[0] || "")), "and the player: " + s);
}
const at = player.indexOf("function packMediaTools("), pack = vm.runInNewContext("(" + player.slice(at, player.indexOf("\n}", at) + 2) + ")"), packed = pack(source), window = {};
vm.runInNewContext(packed, { window });
ok(!/^(import|export)\b/m.test(packed) && !packed.includes("import.meta"), "an app holds it as a plain script");
same(Object.keys(window.NoodleMediaTools), Object.keys(tools).sort((a, b) => source.indexOf("function " + a + "(") - source.indexOf("function " + b + "(")), "with every function the steps call");
{ // what an app lets people change
  const app = loadEngine(), N = (id, type, fields = {}) => ({ id, type, x: 0, y: 0, fields }), L = (from, port, to, socket) => ({ id: from + to + socket, from: { node: from, port }, to: { node: to, port: socket } });
  const graph = (fields) => app.materialize({ v: 1, nodes: [N("a", "upload"), N("b", "upload"), N("c", "composite", fields)], links: [L("a", "image", "c", "image"), L("b", "image", "c", "image2")] });
  const sets = (g) => app.deriveSettings(g).map((s) => s.field).join(), asks = (g) => app.deriveInputs(g).map((i) => i.label).join();
  same([sets(graph({ layout: "layer" })), sets(graph({}))], ["layout,scale,x,y,background", "layout,background"], "position only where it counts");
  same([asks(graph({ layout: "layer" })), asks(graph({ layout: "row" }))], ["Background,Image 2", "Image,Image 2"], "an app asks for the pictures by their part");
  ok(app.runRequirements(graph({})).local === true, "and it needs no key");
  const sound = app.materialize({ v: 1, nodes: [N("a", "aupload"), N("b", "aupload"), N("v", "vupload"), N("m", "mixaudio"), N("s", "soundtrack", { keepSound: true }), N("o", "soundtrack")], links: [L("a", "audio", "m", "audio"), L("b", "audio", "m", "audio2"), L("m", "audio", "s", "audio"), L("v", "video", "s", "video"), L("s", "video", "o", "video"), L("m", "audio", "o", "audio")] });
  same(sets(sound), "mode,volume,volume2,loop,keepSound,videoVolume,audioVolume,loop,keepSound", "a volume for every sound that is there");
}

// ---- in a browser -------------------------------------------------------------------------
if (!chrome) console.log("⊘ media-tools: no Chrome, so the steps themselves were not run");
else try { await withPage(stub, browser, FILES()); } catch (e) { ok(false, e.message); }
console.log(failed ? `✗ check-media-tools: ${failed} failed` : `✓ check-media-tools: ${passed} checks${chrome ? "" : " (no browser)"}`);
process.exit(failed ? 1 : 0);

function FILES() { return globalThis.files = {}; }

// Runs in every page first: made-up media, and a note of every request that would have left this computer.
function stub() {
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en");
  const real = window.fetch; window.asked = [];
  window.fetch = (input, opt) => {
    const u = new URL(String(input.url || input), location.href);
    if (u.hostname === "localhost" || /^(blob|data):$/.test(u.protocol)) return real(input, opt);
    if (!/^\/(api|v1)\/[\w-]*models/.test(u.pathname.replace("/api/v1", "/api"))) window.asked.push(u.href);
    return Promise.reject(new TypeError("Failed to fetch"));
  };
  const canvas = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d")); return c.toDataURL("image/png"); };
  window.media = {
    blue: () => canvas(400, 200, (x) => { x.fillStyle = "#0000ff"; x.fillRect(0, 0, 400, 200); }),
    ring: () => canvas(100, 100, (x) => { x.fillStyle = "#ff0000"; x.fillRect(0, 0, 100, 100); x.clearRect(25, 25, 50, 50); }),   // a red frame with a see-through middle
  };
  const wav = (seconds, hz) => {   // a steady tone, half of full scale
    const rate = 16000, n = Math.round(seconds * rate), v = new DataView(new ArrayBuffer(44 + n * 2)); let s = "";
    [0x52494646, 36 + n * 2, 0x57415645, 0x666d7420, 16, 0x00010001, rate, rate * 2, 0x00100002, 0x64617461, n * 2].forEach((x, i) => v.setUint32(i * 4, x, !(i === 0 || i === 2 || i === 3 || i === 9)));
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, 16384 * Math.sin(2 * Math.PI * hz * i / rate), true);
    const b = new Uint8Array(v.buffer); for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
    return "data:audio/wav;base64," + btoa(s);
  };
  Object.assign(window.media, { low: () => wav(2, 440), high: () => wav(1, 1000), silent: () => window.clips.silent, pumpkin: () => window.clips.pumpkin });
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

async function browser({ run, until, open }) {
  const CASES = {
    logo: ["composite", { layout: "layer", scale: "50", x: "100", y: "0" }, { image: "image:blue", image2: "image:ring" }],
    stack: ["composite", { background: "dark", gap: 10 }, { image: "image:blue", image2: "image:ring" }],
    alone: ["composite", { layout: "row" }, { image: "image:blue" }],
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
  const ids = JSON.stringify(Object.keys(CASES));
  const look = async (where, shown) => {   // shown: how a page hands over { id:{ out, error } }
    await run(`(async () => { window.got = await (${shown})(); })()`);
    if (process.env.DEBUG_TOOLS) console.log(where, await run(`JSON.stringify(got).replace(/data:[^"]{60,}/g, "data")`));
    const error = (id) => run(`got[${JSON.stringify(id)}].error || ""`), color = (id, ...points) => run(`colors(got.${id}.out.image, ...${JSON.stringify(points)}).then((r) => r)`);
    same(await color("logo", [310, 10], [350, 50], [10, 10]), ["400x200", "255,0,0,255", "0,0,255,255", "0,0,255,255"], where + ": a logo in the corner, and the background shows through its hole");
    same(await color("stack", [10, 205], [200, 410], [10, 300]), ["400x610", "24,26,32,255", "24,26,32,255", "255,0,0,255"], where + ": one under the other, empty parts dark");
    same(await error("alone"), "Connect at least two pictures.", where + ": one picture is not enough");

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
    const [own, kept] = [await run("rms(clips.pumpkin)"), await run("rms(got.real.out.video)")];
    ok(own > 0.005 && Math.abs(kept / own - 1) < 0.15, `${where}: a real clip's sound is still there (${own} then ${kept})`);
  };

  const clips = `(async () => { window.clips = { silent: await clip("/examples/practice/2-loop-pixelcut.mp4"), pumpkin: await clip("/examples/gallery/carve-a-pumpkin/carve-a-pumpkin.mp4") }; })()`;
  await open("/", "typeof catalogs !== 'undefined' && !!byId && !!graph.nodes.length");
  await run(clips);
  for (const engine of ["0", "1"]) {
    await run(`localStorage.setItem("ngpt_key", "offline-key"); localStorage.setItem("njs_engine", "${engine}"); applyGraphData(graphOf(${JSON.stringify(CASES)})), 0`);
    for (let round = 1; round < 3; round++) {
      await run(`runGroup(${ids}).then(() => 0)`);
      await look(`editor, engine ${engine}, run ${round}`, `async () => Object.fromEntries(${ids}.map((id) => { const n = byId(id); return [id, { out: n.out, error: n.el.dataset.status === "done" ? "" : n.el.querySelector(".result")?.innerText.replace(/^⚠ /, "") }]; }))`);
    }
  }
  { // the card
    const ports = () => run(`[...byId(window.fresh).el.querySelectorAll('.port[data-dir="in"]')].map((p) => p.dataset.port).join()`);
    await run(`applyGraphData({ v: 1, nodes: [], links: [] }); window.fresh = addNode("composite", 0, 0).id; for (const k of ["a", "b", "c"]) window[k] = addNode("upload", 0, 0, { image: media.blue() }).id; 0`);
    same([await ports(), await run(`byId(fresh).fields.layout + byId(fresh).el.querySelector("[data-gap]").hidden + byId(fresh).el.querySelector("[data-layer]").hidden`)], ["image,image2", "layertruefalse"], "a new card shows two sockets and lays one picture on the other");
    await run(`connect(a, "image", fresh, "image"); connect(b, "image", fresh, "image2"); connect(c, "image", fresh, "image3"); 0`);
    same(await ports(), "image,image2,image3,image4", "sockets grow with the wires");
    await run(`removeLink(graph.links.find((l) => l.to.port === "image2").id), 0`);
    same([await ports(), await run(`graph.links.map((l) => l.to.port).sort().join()`)], ["image,image2,image3", "image,image2"], "and close up again");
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
  const page = (graph) => `<!doctype html><html><head><title>t</title><script>window.NOODLE_GRAPH = ${JSON.stringify(graph).replace(/</g, "\\u003c")}</script></head><body><button id="app-run">Run</button><div id="app-status"></div><div id="app-output"></div>`;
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
    for (let round = 1; round < 5; round++) await look(`${where}, run ${round}`, seen);
    same(await run("asked"), [], where + " sent nothing");
  }
}
