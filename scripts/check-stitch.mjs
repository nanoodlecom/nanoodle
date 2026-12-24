#!/usr/bin/env node
// The Stitch card, offline: what vendor/stitch draws, what counts as a link, and that the editor and the player both know the card.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { engine, job, linkIn, linesFor, sew } from "../vendor/stitch/stitch.mjs";
import { loadEngine } from "./play-engine.mjs";

const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const source = read("vendor/stitch/stitch.mjs"), editor = read("index.html"), player = read("play.html"), S = engine();
let n = 0; const ok = (v, what) => { assert.ok(v, what); n++; };

// ---- the drawing -----------------------------------------------------------------------
ok(!/Math\.random|Date\.|performance\./.test(source), "no hidden randomness");
const bytes = (p) => Buffer.from(p.data.buffer), same = (a, b) => bytes(a).equals(bytes(b));
const disc = { width: 300, height: 300, data: Uint8Array.from({ length: 90000 }, (_, p) => Math.hypot(p % 300 - 150, (p / 300 | 0) - 150) < 100 ? 255 : 0) };
const weave = (a, b) => ({ width: 64, height: 64, data: Uint8Array.from({ length: 64 * 64 * 4 }, (_, i) => i % 4 === 3 ? 255 : ((i >> 2) % 64 >> 2) + (i >> 10) & 1 ? a[i % 4] : b[i % 4]) });
const red = weave([170, 60, 60], [140, 45, 50]), sand = weave([220, 205, 165], [200, 185, 145]);
const at = (p, x, y) => [0, 1, 2].map((c) => p.data[(y * p.width + x) * 4 + c]);
for (const finish of S.FINISHES) {
  const o = { mask: disc, finish, width: 400, height: 300, seed: 5, clothColor: "#c03030", backgroundColor: "#203050" }, a = S.draw(o);
  ok(a.width === 400 && a.data.length === 400 * 300 * 4 && a.data.every((v, i) => i % 4 < 3 || v === 255), finish + ": the asked size, opaque");
  ok(same(a, S.draw(o)), finish + ": the same options give the same picture");
  ok(!same(a, S.draw({ ...o, seed: 6 })), finish + ": another seed gives another");
  const [r, , b] = at(a, 200, 150), [r2, , b2] = at(a, 8, 8);
  ok(r > b + 40 && b2 > r2 + 15, finish + ": cloth inside the shape, background outside");
}
ok(!same(S.draw({ mask: disc, width: 256, height: 256 }), S.draw({ mask: disc, width: 256, height: 256, swell: 6 })), "lettering can be drawn heavier");
for (const [o, what] of [[{ mask: disc, finish: "glue" }, "unknown finish"], [{ mask: disc, width: 9000 }, "too large"], [{}, "nothing to draw"], [{ qr: "x".repeat(700) }, "link too long"], [{ qr: "x".repeat(300), width: 256, height: 256 }, "too small for the link"], [{ qr: "" }, "empty link"]]) { assert.throws(() => S.draw(o), RangeError, what); n++; }

// ---- a logo becomes a shape --------------------------------------------------------------
const picture = (f) => { const d = new Uint8Array(200 * 200 * 4); for (let p = 0; p < 40000; p++) d.set(f(p % 200, p / 200 | 0), p * 4); return d; };
const inside = (x, y) => Math.hypot(x - 100, y - 100) < 50, cut = (f) => S.maskFromPicture(picture(f), 200, 200);
const logo = cut((x, y) => inside(x, y) ? [200, 0, 0, 255] : [255, 255, 255, 255]);
ok(logo.ok && logo.mask.data[100 * 200 + 100] === 1 && logo.mask.data[0] === 0, "a logo on white is cut out");
ok(cut((x, y) => inside(x, y) ? [240, 210, 90, 255] : [20, 30, 60, 255]).ok, "and one on a dark ground");
ok(cut((x, y) => [0, 0, 0, inside(x, y) ? 255 : 0]).how === "transparent", "and one with a see-through ground");
let z = 7; const noise = () => (z = z * 1103515245 + 12345 >>> 0) >>> 24;
const why = (f) => job(S, { shape: { data: picture(f), width: 200, height: 200 }, width: 128, height: 128 }).why;
ok(why(() => [noise(), noise(), noise(), 255]) === "photo", "a busy picture is refused as a photo");
ok(why(() => [255, 255, 255, 255]) === "empty", "a blank one as empty");
for (const w of ["photo", "empty", "full"]) ok(new RegExp(`^  ${w}: "[^"]{40,}`, "m").test(source), "with words for: " + w);
{ // an emoji among black letters: a yellow face with brown eyes
  const m = S.maskFromWords(picture((x, y) => Math.hypot(x - 60, y - 90) < 8 || Math.hypot(x - 100, y - 90) < 8 ? [80, 40, 10, 255] : Math.hypot(x - 80, y - 100) < 50 ? [255, 205, 50, 255] : x > 150 && x < 180 && y > 50 && y < 150 ? [0, 0, 0, 255] : [0, 0, 0, 0]), 200, 200).data;
  ok(m[100 * 200 + 80] === 1 && m[90 * 200 + 60] === 0 && m[100 * 200 + 165] === 1 && m[0] === 0, "the face keeps its eyes, and black letters stay whole");
}

// ---- QR codes: read back from the drawn pixels, with no help from the writer ----------------
function readQr(p, layout) {
  const { size, cell, x: ox, y: oy } = layout, g = (x, y) => { const [r, gr, b] = at(p, ox + x * cell + (cell >> 1), oy + y * cell + (cell >> 1)); return r * .299 + gr * .587 + b * .114 < 128 ? 1 : 0; };
  let format = 0; for (let i = 0; i < 8; i++) format |= g(size - 1 - i, 8) << i; for (let i = 8; i < 15; i++) format |= g(8, size - 15 + i) << i;
  format ^= 0x5412; const mask = format >> 10 & 7, level = "MLHQ"[format >> 13], v = (size - 17) / 4;
  const fixed = (x, y) => x === 6 || y === 6 || x < 9 && y < 9 || x > size - 9 && y < 9 || x < 9 && y > size - 9 || v > 6 && (x > size - 12 && y < 6 || y > size - 12 && x < 6);
  // alignment squares: found in the picture, as a dark middle in a light ring in a dark ring, where the version puts them
  const k = v < 2 ? 0 : (v / 7 | 0) + 2, step = v < 2 ? 0 : Math.ceil((v * 4 + 4) / (k * 2 - 2)) * 2, places = k ? [6, ...Array.from({ length: k - 1 }, (_, i) => v * 4 + 10 - step * (k - 2 - i))] : [];
  const squares = places.flatMap((x) => places.map((y) => [x, y])).filter(([x, y]) => !(x < 9 && y < 9 || x < 9 && y > size - 9 || x > size - 9 && y < 9));
  const flip = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => ((x / 3 | 0) + (y / 2 | 0)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2][mask];
  const words = []; let bits = 0, c = 0;
  for (let right = size - 1; right > 0; right -= 2) { if (right === 6) right = 5; for (let i = 0; i < size; i++) for (const x of [right, right - 1]) { const y = (right + 1 & 2) === 0 ? size - 1 - i : i; if (fixed(x, y) || squares.some(([a, b]) => Math.abs(a - x) < 3 && Math.abs(b - y) < 3)) continue; c = c << 1 | g(x, y) ^ (flip(x, y) === 0 ? 1 : 0); if (++bits % 8 === 0) { words.push(c); c = 0; } } }
  // the standard's table for the versions tested here: [error words in a block, blocks]
  const [ec, blocks] = { "3H": [22, 2], "3Q": [18, 2], "3M": [26, 1], "4Q": [26, 2], "4M": [18, 2], "5M": [24, 2], "10M": [26, 5], "17M": [28, 11] }[v + level] || assert.fail("no table for version " + v + level);
  const all = words.length, short = blocks - all % blocks, len = (all / blocks | 0) - ec, parts = Array.from({ length: blocks }, () => []); let q = 0;
  for (let i = 0; i <= len; i++) for (let b = 0; b < blocks; b++) if (i < len || b >= short) parts[b].push(words[q++]);
  const data = parts.flat(), tail = Array.from({ length: blocks }, () => []); for (let i = 0; i < ec; i++) for (let b = 0; b < blocks; b++) tail[b].push(words[q++]);
  const mul = (a, b) => { let r = 0; for (; b; b >>= 1, a = a << 1 ^ (a > 127 ? 0x11d : 0)) if (b & 1) r ^= a; return r; };
  parts.forEach((part, b) => { for (let i = 0, x = 1; i < ec; i++, x = mul(x, 2)) assert.equal([...part, ...tail[b]].reduce((s, w) => mul(s, x) ^ w, 0), 0, "error words fit the data"); });
  const bit = data.map((w) => w.toString(2).padStart(8, "0")).join(""), wide = v < 10 ? 8 : 16, count = parseInt(bit.slice(4, 4 + wide), 2);
  assert.equal(bit.slice(0, 4), "0100"); return { text: new TextDecoder().decode(Uint8Array.from({ length: count }, (_, i) => parseInt(bit.slice(4 + wide + i * 8, 12 + wide + i * 8), 2))), version: v };
}
const links = ["https://nanoodle.com", "https://example.org/table/17?guest=ada", "https://example.com/events/2027/spring-market/stalls/42/menu", "https://example.com/" + "long-path/".repeat(18) + "?q=café", "https://example.com/" + "a".repeat(480)], versions = new Set();
for (const [i, link] of links.entries()) {
  const p = S.draw({ qr: link, finish: S.FINISHES[i % 3], cloth: i % 2 ? sand : red, background: i % 2 ? red : sand }), got = readQr(p, p.qr.layout);
  ok(got.text === link, "the drawn code says " + link.slice(0, 60)); versions.add(got.version);
  ok(p.qr.ok && p.qr.dark < 45 && p.qr.light > 210 && p.qr.swapped === !!(i % 2), `strong contrast, dark on light: ${p.qr.dark | 0} and ${p.qr.light | 0}`);
  const mean = (c) => { let s = 0, k = 0; for (let y = 0; y < 1024; y += 5) for (let x = 0; x < 1024; x += 5) { const v = at(p, x, y); if (v[0] + v[1] + v[2] < 240) { s += v[c]; k++; } } return s / k; };
  ok(mean(0) > mean(2) + 12, "and the dark cloth is still red");
}
ok(versions.size >= 4, "small and large codes: versions " + [...versions].join(", "));
{ // cloths of one tone would not scan as they are, and a spoiled code is noticed
  const gray = S.draw({ qr: links[0], clothColor: "#808080", backgroundColor: "#858585", width: 512, height: 512 });
  ok(gray.qr.ok && gray.qr.contrast > 150, "two grays are moved apart until the code reads");
  const L = gray.qr.layout; for (let y = 0; y < L.cell * 3; y++) for (let x = 0; x < L.cell * 3; x++) gray.data.fill(128, ((L.y + 10 * L.cell + y) * 512 + L.x + 10 * L.cell + x) * 4, ((L.y + 10 * L.cell + y) * 512 + L.x + 10 * L.cell + x) * 4 + 3);
  ok(!S.qrCheck(gray.data, 512, 512, L).ok, "a spoiled code is noticed");
}

// ---- words or a link ------------------------------------------------------------------------
for (const [text, link] of [["nanoodle.com", "https://nanoodle.com"], [" https://a.example/b?c=d \n", "https://a.example/b?c=d"], ["HTTP://EXAMPLE.COM", "HTTP://EXAMPLE.COM"], ["Example.com/Menu", "https://Example.com/Menu"], ["www.example.museum", "https://www.example.museum"], ["cafe.example/today", "https://cafe.example/today"], ["example.co.uk", "https://example.co.uk"], ["http://localhost:8080", "http://localhost:8080"]]) { assert.equal(linkIn(text), link); n++; }
for (const text of ["", null, "Jo & Sam", "St.Ives", "Dr.No", "Mr.Smith", "me@home.com", "v1.2", "3.14/2", "e.g.", "...", "see nanoodle.com", "https://a.example/b c", "https://"]) { assert.equal(linkIn(text), null, String(text)); n++; }
const lines = (s) => linesFor(s, (x) => [...x].length * 60, 116);
assert.deepEqual(lines("Merry Christmas"), ["Merry", "Christmas"]); assert.deepEqual(lines("Jo"), ["Jo"]); assert.deepEqual(lines(" a\r\n\n b  c \n"), ["a", "b c"]);
ok(Math.max(...lines("Grandma Ines and her three hens live here").map((s) => s.length)) <= 14, "long text is split into even lines");
ok(lines("ご自由にお取りください").length > 1 && lines("ご自由にお取りください").join("") === "ご自由にお取りください", "a script without spaces is split too, with nothing lost");
for (const s of ["", " \n ", null]) { assert.throws(() => lines(s), /Type some words or a link/); n++; }
assert.throws(() => lines("x".repeat(121)), /too much to sew/); assert.throws(() => lines("a\nb\nc\nd\ne\nf\ng"), /too much to sew/); n += 5;

// ---- registered everywhere ------------------------------------------------------------------
ok(typeof sew === "function" && editor.split("vendor/stitch/stitch.mjs").length === 2, "the editor names the module once, inside the card's run");
ok(/\n  stitch: \{\n    em:"[^"]+", title:"Stitch"/.test(editor) && /\n    stitch: \{\n      em:"[^"]+", title:"Stitch"/.test(player) && /stitch:'Stitch'/.test(read("share-card.mjs")) && JSON.parse(read("brand/nanoodle-v1.2.0/icons.json")).nodes.stitch, "in the editor, the player, link previews and the icons");
ok([editor, player].every((h) => h.includes('stitch:"text finish clothColor backgroundColor"')), "both accept the same wires");
const spoken = [...source.matchAll(/"([A-Z][^"\n]{20,}\.)"/g)].map((m) => m[1]).filter((s) => !/^(Give a|Nothing to put|The picture is too small)/.test(s)); // the rest cannot reach the card
ok(spoken.length === 9, "found the card's messages: " + spoken.length);
for (const s of [...spoken, "Couldn’t load Stitch. Check your connection and run it again.", "Words or a link", "Finish", "Patch", "Thread", "Inlay", "Cloth color", "Background color"]) {
  ok(editor.split("\n    " + JSON.stringify(s) + ":").length === 6, "the editor says it in five more languages: " + s);
  ok(["es", "fr", "de", "pt", "ja"].every((l) => new RegExp("\\b" + l + ':"').test(player.split("\n  " + JSON.stringify(s) + ":{")[1]?.split("\n")[0] || "")), "and the player: " + s);
}
{ // the script that a preview or a downloaded app holds
  const at = player.indexOf("function packStitch("), pack = vm.runInNewContext("(" + player.slice(at, player.indexOf("\n}", at) + 2) + ")"), script = pack(source);
  ok(!/^(import|export)\b/m.test(script) && !/<\/script|<!--/i.test(script), "it is a plain script");
  const window = {}; vm.runInNewContext(script, { window, URL, Set }); ok(typeof window.NoodleStitch.sew === "function", "and it runs");
  // The worker gets engine() and job() as source, so neither may use anything outside itself.
  const posted = []; const worker = vm.createContext({ TextEncoder, postMessage: (m) => posted.push(m) });
  vm.runInContext(`const S=(${engine})(),job=${job};postMessage(job(S,{qr:"https://nanoodle.com",width:300,height:300}))`, worker);
  ok(posted[0].data.length === 360000 && posted[0].unread === false, "the drawing needs nothing from the page");
}
{ // the app: what it asks for and what it lets people change
  const app = loadEngine(), graph = (...wires) => app.materialize({ v: 1, nodes: [{ id: "u", type: "upload", x: 0, y: 0, fields: {} }, { id: "t", type: "text", x: 0, y: 0, fields: {} }, { id: "s", type: "stitch", x: 0, y: 0, fields: {} }], links: wires.map(([node, from, port], i) => ({ id: "l" + i, from: { node, port: from }, to: { node: "s", port } })) });
  const asks = (g) => [...app.deriveInputs(g)].filter((i) => i.nodeId === "s").map((i) => i.label), label = (g) => app.deriveInputs(g).find((i) => i.nodeId === "u").label, sets = (g) => [...app.deriveSettings(g)].filter((i) => i.nodeId === "s").map((i) => i.field).join();
  assert.deepEqual(asks(graph()), ["Words or a link"]); assert.deepEqual(asks(graph(["t", "text", "text"])), []); assert.deepEqual(asks(graph(["u", "image", "image"])), []); n += 3;
  assert.deepEqual([label(graph(["u", "image", "image"])), label(graph(["u", "image", "cloth"])), label(graph(["u", "image", "background"]))], ["Shape", "Cloth", "Background"]); n++;
  ok(sets(graph()) === "finish,clothColor,backgroundColor" && sets(graph(["u", "image", "cloth"])) === "finish,backgroundColor", "a wired cloth hides its color");
  ok(app.runRequirements(graph()).local === true, "it needs no key");
}
console.log(`✓ check-stitch: ${n} checks`);
