#!/usr/bin/env node
// The QR code card, offline: the code writer against known codes, the tones, one small drawing by the network, and
// that the editor and the player both know the card. scripts/smoke-qr.mjs draws whole codes in a browser.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { networkOf, LOOKS, MATERIALS, NOTES, PLACES, QUIET, code, contents, finish, qr, readBack, shortfall, sideOf, squaresFor, tint, tones } from "../vendor/qr/qr.mjs";
import { scanPreview } from "../vendor/qr/preview.mjs";
import * as texture from "../vendor/texture/texture.mjs";
import { loadEngine } from "./play-engine.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";

const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const source = read("vendor/qr/qr.mjs"), editor = read("index.html"), player = read("play.html");
let n = 0; const ok = (v, what) => { assert.ok(v, what); n++; };

// ---- what goes in --------------------------------------------------------------------------
for (const [typed, held] of [["nanoodle.com", "https://nanoodle.com"], [" https://a.co/x?y=1#z ", "https://a.co/x?y=1#z"], ["WIFI:T:WPA;S:Home;P:secret;;", "WIFI:T:WPA;S:Home;P:secret;;"], ["nano:nano_1abc?amount=1", "nano:nano_1abc?amount=1"], ["me@home.com", "me@home.com"], ["Table 4", "Table 4"]]) { assert.equal(contents(typed), held); n++; }
for (const none of ["", "  \n", null, undefined]) { assert.throws(() => contents(none), /Type a link/); n++; }

// ---- the code writer ------------------------------------------------------------------------
// Every size and level the card can reach was read back with zxing-cpp when these sums were taken. Same text, same squares.
const SUMS = [
  [1, 3, "H", "133f87d19c86"],
  [25, 3, "Q", "d642d5697dec"],
  [33, 3, "M", "c1df86fc52fb"],
  [43, 4, "Q", "2d6d34f9de16"],
  [47, 4, "M", "5f10c13a6534"],
  [63, 5, "M", "3aca5ea208ea"],
  [85, 6, "M", "516cdad810a1"],
  [107, 7, "M", "68562b4ebc31"],
  [123, 8, "M", "64a4083c6d2d"],
  [153, 9, "M", "02941c0cab64"],
  [181, 10, "M", "d5f7a8036834"],
  [214, 11, "M", "91e210e27a4b"],
  [252, 12, "M", "114c7a37250b"],
  [288, 13, "M", "e75f4e785ba8"],
  [332, 14, "M", "5dc22b3b9d08"],
  [363, 15, "M", "e43d51692ed8"],
  [413, 16, "M", "2b82881c4fb5"],
  [451, 17, "M", "6aaa7b3f9fb0"],
  [505, 18, "M", "b2b4701cabeb"],
  [561, 19, "M", "00975b8bec6b"],
  [625, 20, "M", "8e324e6ea3fa"],
];
for (const [bytes, version, level, sum] of SUMS) {
  const c = qr("https://nanoodle.com/".padEnd(bytes, "aZ9-").slice(0, bytes));
  assert.deepEqual([c.version, c.level, createHash("sha256").update(c.modules).digest("hex").slice(0, 12)], [version, level, sum]); n++;
}
assert.throws(() => qr("x".repeat(667)), /too long/); ok(qr("x".repeat(666)).version === 20, "666 bytes fit");
const link = qr("https://nanoodle.com"), squares = squaresFor(link), side = link.size + 2 * QUIET;
ok(squares.length === side * side && squares.slice(0, side * QUIET).every((v) => !v) && squares[QUIET * side + QUIET] === 1, "four empty squares all round");

// ---- tones -----------------------------------------------------------------------------------
const cell = 9, W = side * cell, paint = (tone) => { const d = new Uint8ClampedArray(W * W * 4).fill(255); for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const i = (y / cell | 0) * side + (x / cell | 0), v = tone(i, squares[i], x, y); for (let c = 0; c < 3; c++) d[(y * W + x) * 4 + c] = Array.isArray(v) ? v[c] : v; } return d; };
const good = paint((i, on) => on ? 60 : 210);
ok(readBack(good, W, squares, cell, 0, 0).ok, "a clear code reads"); ok(shortfall(tones(good, W, side, cell, 0, 0), squares).every((v) => v === 0), "and asks for nothing more");
const lost = new Set([...squares.keys()].filter((i) => squares[i] && i % 11 === 0)), bad = paint((i, on) => on && !lost.has(i) ? 60 : [220, 205, 190]);
ok(!readBack(bad, W, squares, cell, 0, 0).ok, "one with dark squares missing is refused");
const short = shortfall(tones(bad, W, side, cell, 0, 0), squares); ok([...short.keys()].every((i) => (short[i] > .1) === lost.has(i)), "and exactly those are asked for again");
tint(bad, W, squares, cell, 0, 0); ok(readBack(bad, W, squares, cell, 0, 0).ok, "tinting them is enough");
{ const [i] = lost, p = ((i / side | 0) * cell * W + (cell >> 1) * W + i % side * cell + (cell >> 1)) * 4; ok(bad[p] > bad[p + 1] && bad[p + 1] > bad[p + 2] && bad[p] < 110, "and a tinted square keeps its hue"); }
ok(!readBack(paint((i, on) => on ? 120 : 160), W, squares, cell, 0, 0).ok, "too little contrast is refused");

// ---- any two sides ---------------------------------------------------------------------------
{ // without the network: colors and pictures only
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), flat = (c, b) => finish(null, W, squares, cell, 0, 0, [{ color: rgb(b) }, { color: rgb(c) }]);
  const at = (d, i) => { const p = (((i / side | 0) + .5 | 0) * cell * W + (cell >> 1) * W + i % side * cell + (cell >> 1)) * 4; return [...d.slice(p, p + 3)]; }, dark = squares.indexOf(1), light = (d) => (.299 * d[0] + .587 * d[1] + .114 * d[2]) / 255;
  const brand = flat("#103a5e", "#fff3b0"); ok(brand.read.ok && !brand.inverted && brand.moved === 0, "two colors far apart stay as chosen");
  assert.deepEqual([at(brand.d, dark), at(brand.d, 0)], [rgb("#103a5e"), rgb("#fff3b0")]); n++;
  const near = flat("#ff8800", "#ff9900"), [a, b] = [at(near.d, dark), at(near.d, 0)]; ok(near.read.ok && near.moved > .08 && light(b) - light(a) > .4, "two close ones are moved apart until they scan"); ok(a[0] > a[1] && a[1] > a[2] && b[0] > b[2], "and keep their hue");
  const same = flat("#777777", "#777777"); ok(same.read.ok && light(at(same.d, dark)) < light(at(same.d, 0)), "even the same color twice, with a dark code");
  const night = flat("#ffd23f", "#101820"); ok(night.read.ok && night.inverted, "light on dark is drawn as chosen, and known for it"); assert.deepEqual(at(night.d, dark), rgb("#ffd23f")); n++;
  let refused = 0; for (let k = 0; k < 40; k++) { const c = () => [k * 37 % 256, k * 91 % 256, k * 53 % 256], b = () => [k * 113 % 256, k * 29 % 256, k * 71 % 256]; if (!finish(null, W, squares, cell, 0, 0, [{ color: b() }, { color: c() }]).read.ok) refused++; } ok(refused === 0, "forty pairs of colors all read back: " + refused);
  // A picture with everything from black to white in it.
  const photo = new Uint8ClampedArray(W * W * 4).fill(255); for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const p = (y * W + x) * 4; photo[p] = 255 * x / W; photo[p + 1] = 255 * y / W; photo[p + 2] = (x * y / 97 | 0) % 256; }
  for (const [name, sides] of [["behind the code", [{ pixels: photo }, { color: rgb("#0b2545") }]], ["as the code", [{ color: rgb("#ffffff") }, { pixels: photo }]], ["on both sides", [{ pixels: photo }, { pixels: photo }]]]) ok(finish(null, W, squares, cell, 0, 0, sides).read.ok, "a picture " + name + " reads back");
}
assert.deepEqual(sideOf(1, { look: "snow" }), { end: LOOKS.snow.dark, color: null }); assert.deepEqual(sideOf(0, { look: "plain" }), { color: [255, 255, 255] }); assert.deepEqual(sideOf(0, { look: "snow", backTexture: "brick", backColor: "#0a0b0c" }), { end: MATERIALS.brick[0], color: [10, 11, 12] });
for (const look of ["constructor", "nosuch"]) assert.deepEqual([sideOf(1, { look }).end, sideOf(0, { look }).end], [LOOKS.snow.dark, LOOKS.snow.light], look + ": an unknown look is snow");
{ let asked; await code({ text: "hello", look: "constructor", texture: () => ({ render: ({ grow }) => { asked = [grow.dark, grow.light]; throw new Error("enough"); } }) }).catch(() => {}); assert.deepEqual(asked, [LOOKS.snow.dark, LOOKS.snow.light]); n += 5; }
for (const name of ["constructor", "nosuch"]) assert.deepEqual([sideOf(0, { look: "plain", backTexture: name }), sideOf(1, { look: "plain", codeTexture: name, codeColor: "#102080" }), sideOf(0, { look: "marble", backTexture: name }).end],
  [{ color: [255, 255, 255] }, { color: [16, 32, 128] }, LOOKS.marble.light], name + ": an unknown texture leaves the look as it is");
assert.deepEqual(sideOf(1, { codeTexture: { v: 1, a: 5, b: 9, mix: .4, seed: 1, size: 512 }, codeColor: "red" }), { end: { a: 5, b: 9, pattern: .4, surface: .4, wear: undefined }, color: null }); assert.deepEqual(sideOf(1, { codeTexture: "nope" }).end, LOOKS.snow.dark); n += 5;

// ---- the network draws both materials ---------------------------------------------------------
const w = await texture.decodeWeights(JSON.parse(read("vendor/texture/texture-net.json")));
const draw = (dark, light, sq, c, size) => { const g = texture.generateJS(w, texture.code(w, { particle: light }), 1, size / 16, size / 16, undefined, 1, dark < 0 ? null : texture.growing(w, { dark, squares: sq, cell: c }, size)); let s; while (!(s = g.next()).done); return s.value; };
const four = Float32Array.of(1, 0, 0, 1);
for (const [name, look] of Object.entries(LOOKS)) if (look) {
  ok(look.dark < texture.PARTICLES && look.light < texture.PARTICLES, name + " names two rows");
  const L = tones(draw(look.dark, look.light, four, 48, 96), 96, 2, 48, 0, 0, .2);
  ok(Math.max(L[0], L[3]) + .3 < Math.min(L[1], L[2]), `${name}: dark squares dark, light ones light (${[...L].map((v) => v.toFixed(2))})`);
}
const alone = Buffer.from(draw(-1, 273, null, 0, 64)), all = (v) => Buffer.from(draw(361, 273, new Float32Array(16).fill(v), 16, 64));
ok(alone.equals(all(0)), "with no dark squares it is the light material, to the byte"); ok(!alone.equals(all(1)), "and with only dark ones it is not");
{ const dark = Buffer.from(draw(-1, 361, null, 0, 64)), grown = all(1); let far = 0; dark.forEach((v, i) => { far = Math.max(far, Math.abs(v - grown[i])); }); ok(far <= 2, "but the dark material, within rounding: " + far); }

{ // one side as a mix, or worn
  const run = (dark) => { const g = texture.generateJS(w, texture.code(w, { particle: 273 }), 1, 6, 6, undefined, 1, texture.growing(w, { dark, squares: four, cell: 48 }, 96)); let v; while (!(v = g.next()).done); return Buffer.from(v.value); };
  ok(run(361).equals(run({ a: 361, b: -1 })), "one material is the same however it is written");
  ok(!run(361).equals(run({ a: 361, b: 709, pattern: .5, surface: 1 })), "a mix is not"); ok(!run(361).equals(run({ a: 361, b: -1, wear: 3 })), "nor a worn one");
}

// ---- registered everywhere ----------------------------------------------------------------------
ok(typeof code === "function" && editor.split("vendor/qr/qr.mjs").length === 2, "the editor names the module once, inside the card's run");
ok(/\n  qr: \{\n    em:"[^"]+", title:"QR code"/.test(editor) && /\n    qr: \{\n      em:"[^"]+", title:"QR code"/.test(player) && /qr:'QR code'/.test(read("share-card.mjs")) && JSON.parse(read("brand/nanoodle-v1.2.0/icons.json")).nodes.qr, "in the editor, the player, the share card and the icons");
ok([editor, player].every((h) => h.includes('qr:"text look place"')), "both accept the same wires");
const options = (html, key) => [...html.matchAll(/\[\["[^\n]*?\]\]/g)].map((m) => { try { return JSON.parse(m[0]); } catch { return []; } }).filter((l) => l[0]?.[0] === key);
for (const [key, names] of [["snow", Object.keys(LOOKS)], ["bottom right", [...PLACES]]]) for (const html of [editor, player]) { assert.deepEqual(options(html, key).map((l) => l.map((o) => o[0])), [names]); n++; }
{ // beside a texture made with network 2: the named side gives way to its like there, and an older texture goes in as a picture
  const W2 = await texture.decodeWeights(JSON.parse(read("vendor/texture/texture-net-2.json"))), mean = (w, row) => { const g = texture.generateJS(w, texture.code(w, { particle: row }), 1, 8, 8); let s; while (!(s = g.next()).done); return [0, 1, 2].map((c) => { let v = 0; for (let i = c; i < s.value.length; i += 4) v += s.value[i]; return v / (s.value.length / 4); }); };
  for (const [name, [one, , two]] of Object.entries(MATERIALS)) { const a = mean(w, one), b = mean(W2, two), light = (c) => (.299 * c[0] + .587 * c[1] + .114 * c[2]) / 255; ok(two >= 0 && two < texture.PARTICLES && Math.abs(light(a) - light(b)) < .13 && Math.hypot(...a.map((v, c) => v - b[c])) < 75, `${name} looks alike in both networks (${a.map(Math.round)} and ${b.map(Math.round)})`); }
  const made = { v: 3, a: 491, b: -1, pattern: .5, surface: .5, wear: 1, seed: 1, size: 512 }, older = { v: 2, a: 5, b: 9, pattern: .2, surface: .9, wear: 2, seed: 1, size: 512 };
  assert.deepEqual([networkOf({ codeTexture: made }), networkOf({ backTexture: made }), networkOf({ codeTexture: older }), networkOf({ look: "snow" }), networkOf()], [2, 2, 1, 1, 1]); assert.equal(sideOf(1, { codeTexture: made }).net, 2); n += 2;
  const asks = async (fields) => { const seen = []; globalThis.document = { createElement: () => ({ getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(1024 * 1024 * 4) }) }) }) };
    await code({ text: "hello", look: "snow", ...fields, texture: () => ({ render: async (o) => { seen.push(o); if (o.grow) throw new Error("enough"); return document.createElement(); } }) }).catch((e) => { if (e.message !== "enough") throw e; }); delete globalThis.document; return seen; };
  const [one] = await asks({ codeTexture: made }); ok(one.net === 2 && one.grow.dark.a === 491 && one.grow.light === MATERIALS.snow[2], "a named background comes from network 2 beside a texture of network 2");
  const [first, both] = await asks({ codeTexture: made, backTexture: older }); ok(first.net === undefined && first.mix.a === 5 && first.wear === 2 && both.net === 2 && both.grow.light < texture.PARTICLES, "a texture of network 1 is drawn by its own network first");
  const [old] = await asks({ codeTexture: older }); ok(old.net === 1 && old.grow.light === LOOKS.snow.light, "without one, all stays with network 1");
  // The editor can ask for the weights in parallel with the module, after the actual picture inputs are known.
  const card = editor.match(/\n  qr: \{\n    em:"[^"]+", title:"QR code"[\s\S]*?\n  \},/)[0];
  const run = vm.runInNewContext("({" + card.replace(/\bimport\(/g, "load(") + "}).qr.run", {
    load: async () => ({ networkOf, code: ({ texture }) => texture() }), loadTextureModule: async net => net,
    t: String, byId() {}, runSignal() {}, urlToDataUrl() {}, textureRedraws: 0, textureMaker: true
  });
  const prefetch = async (fields, inputs) => (await run({ fields }, inputs)).image;
  assert.equal(await prefetch({ codeTexture: made }, { material: "ink" }), 1);
  assert.equal(await prefetch({ backTexture: made }, { background: "paper" }), 1);
  assert.equal(await prefetch({ codeTexture: made }, { image: "sheet", background: "paper" }), 2);
  assert.equal(await prefetch({ codeTexture: made, backTexture: made }, { material: "ink" }), 2);
  n += 4;
}
const spoken = [...source.matchAll(/^  \w+: "([A-Z][^"\n]{20,}\.)"/gm)].map((m) => m[1]); ok(spoken.length === 7, "found the card's messages: " + spoken.length);
ok(Object.values(NOTES).every((s) => spoken.includes(s) && inAllLanguages(s)), "two of them notes, in six languages");
for (const s of [...spoken.filter((s) => !Object.values(NOTES).includes(s)), "Couldn’t load the QR code maker. Check your connection and run it again.", "Link or text", "Look", "Place on the picture", ...options(editor, "snow")[0].map((o) => o[1]), ...options(editor, "bottom right")[0].map((o) => o[1])]) {
  ok(inAllLanguages(s), "the editor says it in five more languages: " + s);
  ok(["es", "fr", "de", "pt", "ja"].every((l) => new RegExp("\\b" + l + ':"').test(player.split("\n  " + JSON.stringify(s) + ":{")[1]?.split("\n")[0] || "")), "and the player: " + s);
}
{ // the materials, their colors and what each look is made of
  const list = JSON.parse(editor.match(/const QR_TEXTURES = (.*);/)[1]), looks = vm.runInNewContext("(" + editor.match(/const QR_LOOKS = (.*);/)[1] + ")"), app = JSON.parse(player.match(/const QR_TEXTURES = (.*?\]\]);/)[1]);
  assert.deepEqual(list.slice(1).map(([k, , c]) => [k, c]), Object.entries(MATERIALS).map(([k, [, c]]) => [k, c])); assert.deepEqual(app, list.map((m) => m.slice(0, 2))); n += 2;
  for (const [look, pair] of Object.entries(LOOKS)) ok(pair ? MATERIALS[looks[look][0]][0] === pair.dark && MATERIALS[looks[look][1]][0] === pair.light : looks[look].join() === "plain,plain", look + " is made of the materials it shows");
  for (const s of [...list.map((m) => m[1]), "Code", "Background", "Custom", "Your texture", "More textures…", "Use the usual color", "Color", "Texture"]) ok(inAllLanguages(s), "in six languages: " + s);
  for (const s of [...list.map((m) => m[1]), "Code texture", "Code color", "Background texture", "Background color"]) ok(player.includes("\n  " + JSON.stringify(s) + ":{es:"), "and the player: " + s);
}
{ // A failed scan, a successful scan and an unsupported browser are three different outcomes.
  const canvas = {}, held = contents("nanoodle.com");
  const detect = async ({ formats = ["qr_code"], read = [] }) => {
    globalThis.BarcodeDetector = class {
      static async getSupportedFormats() { return formats; }
      constructor({ formats }) { assert.deepEqual(formats, ["qr_code"]); }
      async detect(input) { assert.equal(input, canvas); if (read instanceof Error) throw read; return read; }
    };
    try { return await scanPreview(canvas, held); }
    finally { delete globalThis.BarcodeDetector; }
  };
  assert.equal(await detect({ formats: ["code_128"] }), null);
  assert.equal(await detect({ read: new Error("Disabled") }), null);
  assert.equal(await detect({}), false);
  assert.equal(await detect({ read: [{ rawValue: "nanoodle.com" }] }), false);
  assert.equal(await detect({ read: [{ rawValue: held }] }), true);
  n += 5;
}
{ // Same local UI in the editor and the player. A downloaded app can open the shelf without a URL.
  const preview = read("vendor/qr/preview.mjs"), sheet = readFileSync(new URL("../vendor/qr/shelf.webp", import.meta.url));
  const load = player.indexOf("async function loadQrPreview("), packAt = player.indexOf("function packQr(");
  const ui = await vm.runInNewContext("(" + player.slice(load, player.indexOf("\n}", load) + 2) + ")()", {
    loadRotoscopePlayerScript: read, fetch: async () => new Response(sheet), btoa
  });
  const pack = vm.runInNewContext("(" + player.slice(packAt, player.indexOf("\n}", packAt) + 2) + ")");
  const script = pack([source, read("vendor/texture/texture.mjs")], ui);
  ok(script.includes("data:image/webp;base64," + sheet.toString("base64")) && !script.includes("import.meta"), "swatches embedded offline");
  const window = {};
  vm.runInNewContext(script, { window, DecompressionStream, AbortController, Blob, URL });
  ok(typeof window.NoodleQr.mountPreview === "function", "the packed QR preview mounts without a worker");
  const words = new Set([...preview.matchAll(/\b(?:t|report)\("([^"\n]+)"/g)].map(m => m[1]));
  for (const s of words) ok(inAllLanguages(s) && player.includes("\n  " + JSON.stringify(s) + ":{es:"), "localized preview in both apps: " + s);
}
{ // the script that a preview or a downloaded app holds
  const at = player.indexOf("function packQr("), pack = vm.runInNewContext("(" + player.slice(at, player.indexOf("\n}", at) + 2) + ")"), script = pack([source, read("vendor/texture/texture.mjs"), '{"weights":1}']);
  ok(!/^(import|export)\b/m.test(script), "it is a plain script"); ok(!script.includes("import.meta"), "nothing in it asks for a module's own address");
  const window = {}, blobs = [], workers = []; class Worker { constructor(...a) { workers.push(a); } postMessage() {} }
  vm.runInNewContext(script, { window, Worker, DecompressionStream, AbortController, URL: Object.assign(function (...a) { return new URL(...a); }, { createObjectURL: (b) => { blobs.push(b); return "blob:x"; } }), TextEncoder, Blob });
  ok(typeof window.NoodleQr.code === "function" && typeof (await window.NoodleQr.texture()).render === "function", "and it runs");
  // A sandboxed app can't start a module worker from a blob, so the worker has to run as a plain script too.
  (await window.NoodleQr.texture()).load().catch(() => {});
  ok(workers.length === 1 && workers[0][0] === "blob:x" && workers[0][1].name && workers[0][1].type !== "module", "its worker is a plain script");
  const out = [], heard = (...keys) => new Promise((done) => { const look = () => { const m = out.find((m) => keys.some((k) => m[k])); m ? done(m) : setTimeout(look, 10); }; look(); });
  const scope = { WorkerGlobalScope: { [Symbol.hasInstance]: () => true }, name: workers[0][1].name, postMessage: (m) => out.push(m), setTimeout, performance, MessageChannel, TextDecoder, TextEncoder, DecompressionStream, Response, Blob, atob, btoa, URL, DOMException, console, fetch: async () => { throw new Error("offline"); } };
  scope.self = scope; vm.runInNewContext(await blobs[0].text(), scope);
  scope.onmessage({ data: { load: "x", net: 1, path: "js", bytes: new TextEncoder().encode(read("vendor/texture/texture-net.json")).buffer } });
  ok(!(await heard("ready", "failed")).failed, "which starts with the weights it is handed: " + JSON.stringify(out[0]));
  scope.onmessage({ data: { id: 1, net: 1, size: 32, seed: 1, wear: 1, grow: { dark: LOOKS.snow.dark, light: LOOKS.snow.light, squares: Float32Array.of(1, 0, 0, 1), cell: 16 } } });
  const drawn = await heard("pixels", "error"); ok(drawn.pixels?.length === 32 * 32 * 4, "and draws: " + drawn.error);
}
{ // Exports keep the editable looks and every branch. A recipe is fixed unless a picture can replace it.
  const at = player.indexOf("function qrExportNetworks(");
  const nets = vm.runInNewContext("(" + player.slice(at, player.indexOf("\n}", at) + 2) + ")");
  const ink = { v: 3 }, old = { v: 2 }, qr = fields => ({ id: "q", fields });
  const plan = (fields, ...ports) => [...nets([qr(fields)], ports.map(port => ({ to:{ node:"q", port } })))].sort();
  assert.deepEqual(plan({ look:"plain" }), [1]);
  assert.deepEqual(plan({ codeTexture:ink, backTexture:"snow" }, "image"), [2]);
  assert.deepEqual(plan({ backTexture:ink }, "material"), [2]);
  assert.deepEqual(plan({ codeTexture:ink, backTexture:old }), [1, 2]);
  assert.deepEqual(plan({ backTexture:ink }, "background"), [1, 2]);
  assert.deepEqual(plan({ codeTexture:ink, backTexture:ink }, "material"), [2]);
  assert.deepEqual(plan({ codeTexture:ink, backTexture:ink }, "material", "background"), [1, 2]);
  assert.deepEqual([...nets([qr({ codeTexture:ink }), { id:"other", fields:{ look:"walnut" } }])].sort(), [1, 2]);
  for(const [id, node] of [[2, "2"], ["2", 2]]){
    const code = { id, fields:{ codeTexture:ink } };
    assert.deepEqual([...nets([code], [{ to:{ node, port:"material" } }])].sort(), [1, 2]);
  }
  n += 10;
}
{ // The player only trusts its two pinned files, even when the app asks for an unexpected network.
  const at = player.indexOf("function playerTextureWeights("), weights = vm.runInNewContext("(" + player.slice(at, player.indexOf("\n}", at) + 2) + ")", {
    loadRotoscopePlayerScript: (path, integrity) => ({ path, integrity })
  });
  for (const net of [1, 2]) {
    const { path, integrity } = weights(net);
    assert.equal(path, "./vendor/texture/" + texture.NETS[net].file);
    assert.equal(integrity, "sha256-" + createHash("sha256").update(read(path)).digest("base64")); n += 2;
  }
  for (const bad of [0, 3, "2", "https://example.com/other.json"]) { assert.throws(() => weights(bad), /Network must be/); n++; }
}
{ // A preview asks only at render time. A broken download is retryable. Stop releases one of two waiters immediately.
  const at = player.indexOf("function packQr("), pack = vm.runInNewContext("(" + player.slice(at, player.indexOf("\n}", at) + 2) + ")");
  const requests = [], loads = [];
  const window = { NOODLE_PREVIEW_MOUNT: 7, parent: { postMessage: ({ type, net, mount }, origin, [port]) => {
    assert.equal(type, "__qr_weights__"); assert.equal(mount, 7); requests.push({ net, port });
  } } };
  class Worker {
    postMessage(m) { if (m.load) { loads.push([m.net, m.bytes.byteLength]); this.onmessage({ data: { ready: m.net } }); } }
  }
  vm.runInNewContext(pack([source, read("vendor/texture/texture.mjs")]), {
    window, Worker, DecompressionStream, AbortController, DOMException, MessageChannel, ArrayBuffer, Blob, URL, setTimeout, clearTimeout
  });
  const t = await window.NoodleQr.texture();
  assert.equal(requests.length, 0);
  const failed = t.load({ net: 2 });
  requests[0].port.postMessage(null);
  await assert.rejects(failed, /Check your connection/);
  const stop = new AbortController(), interrupted = t.render({ net: 2, signal: stop.signal }), other = t.load({ net: 2 });
  stop.abort();
  await assert.rejects(interrupted, { name:"AbortError" });
  assert.deepEqual(requests.map(r => r.net), [2, 2]);
  requests[1].port.postMessage(new ArrayBuffer(16));
  await other; await t.load({ net: 2 });
  assert.equal(requests.length, 2); assert.deepEqual(loads, [[2, 16]]);
  await assert.rejects(t.render({ signal: stop.signal }), { name:"AbortError" });
  assert.equal(requests.length, 2);
  for (const r of requests) r.port.close();
  n += 8;
}
{ // the app: what it asks for and what it lets people change
  const app = loadEngine(), graph = (...wires) => app.materialize({ v: 1, nodes: [{ id: "u", type: "upload", x: 0, y: 0, fields: {} }, { id: "t", type: "text", x: 0, y: 0, fields: {} }, { id: "q", type: "qr", x: 0, y: 0, fields: {} }], links: wires.map(([from, port, to], i) => ({ id: "l" + i, from: { node: from, port }, to: { node: "q", port: to } })) });
  const asks = (g) => [...app.deriveInputs(g)].filter((i) => i.nodeId === "q").map((i) => i.label), sets = (g) => [...app.deriveSettings(g)].filter((i) => i.nodeId === "q").map((i) => i.field).join();
  assert.deepEqual(asks(graph()), ["Link or text"]); assert.deepEqual(asks(graph(["t", "text", "text"])), []); n += 2;
  ok(app.deriveInputs(graph(["u", "image", "image"])).find((i) => i.nodeId === "u").label === "Picture", "a wired picture is asked for by its part");
  assert.deepEqual([sets(graph()), sets(graph(["u", "image", "image"]))], ["look", "look,place"]); n++;
  const made = (fields) => { const g = graph(); Object.assign(g.nodes.find((x) => x.id === "q").fields, fields); return sets(g); };
  assert.deepEqual([made({ codeColor: "#112233" }), made({ codeTexture: "brick", backTexture: "plain", backColor: "#ffffff" }), made({ codeTexture: { v: 1, a: 5, b: -1, mix: .5, seed: 1, size: 256 } })], ["look,codeColor", "codeTexture,backTexture,backColor", "look"]); n++;
  ok(app.deriveInputs(graph(["u", "image", "background"])).find((i) => i.nodeId === "u").label === "Background", "and so is one behind the code");
  ok(app.runRequirements(graph()).local === true, "it needs no key");
}
console.log(`✓ check-qr: ${n} checks`);
