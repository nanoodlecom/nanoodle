#!/usr/bin/env node
// The Stitch card, offline: what vendor/stitch draws, how words split into lines, and that the editor and the player both know the card.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { engine, job, linesFor, sew } from "../vendor/stitch/stitch.mjs";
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
for (const [o, what] of [[{ mask: disc, finish: "glue" }, "unknown finish"], [{ mask: disc, width: 9000 }, "too large"], [{}, "nothing to draw"]]) { assert.throws(() => S.draw(o), RangeError, what); n++; }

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

// ---- words become lines --------------------------------------------------------------------
const lines = (s) => linesFor(s, (x) => [...x].length * 60, 116);
assert.deepEqual(lines("Merry Christmas"), ["Merry", "Christmas"]); assert.deepEqual(lines("Jo"), ["Jo"]); assert.deepEqual(lines("nanoodle.com"), ["nanoodle.com"]); assert.deepEqual(lines(" a\r\n\n b  c \n"), ["a", "b c"]);
ok(Math.max(...lines("Grandma Ines and her three hens live here").map((s) => s.length)) <= 14, "long text is split into even lines");
ok(lines("ご自由にお取りください").length > 1 && lines("ご自由にお取りください").join("") === "ご自由にお取りください", "a script without spaces is split too, with nothing lost");
for (const s of ["", " \n ", null]) { assert.throws(() => lines(s), /Type some words, or/); n++; }
assert.throws(() => lines("x".repeat(121)), /too much to sew/); assert.throws(() => lines("a\nb\nc\nd\ne\nf\ng"), /too much to sew/); n += 6;

// ---- registered everywhere ------------------------------------------------------------------
ok(typeof sew === "function" && editor.split("vendor/stitch/stitch.mjs").length === 2, "the editor names the module once, inside the card's run");
ok(/\n  stitch: \{\n    em:"[^"]+", title:"Stitch"/.test(editor) && /\n    stitch: \{\n      em:"[^"]+", title:"Stitch"/.test(player) && /stitch:'Stitch'/.test(read("share-card.mjs")) && JSON.parse(read("brand/nanoodle-v1.2.0/icons.json")).nodes.stitch, "in the editor, the player, link previews and the icons");
ok([editor, player].every((h) => h.includes('stitch:"text finish clothColor backgroundColor"')), "both accept the same wires");
const spoken = [...source.matchAll(/"([A-Z][^"\n]{20,}\.)"/g)].map((m) => m[1]).filter((s) => !/^(Give a)/.test(s)); // the rest cannot reach the card
ok(spoken.length === 7, "found the card's messages: " + spoken.length);
for (const s of [...spoken, "Couldn’t load Stitch. Check your connection and run it again.", "Words to sew", "Finish", "Patch", "Thread", "Inlay", "Cloth color", "Background color"]) {
  ok(editor.split("\n    " + JSON.stringify(s) + ":").length === 6, "the editor says it in five more languages: " + s);
  ok(["es", "fr", "de", "pt", "ja"].every((l) => new RegExp("\\b" + l + ':"').test(player.split("\n  " + JSON.stringify(s) + ":{")[1]?.split("\n")[0] || "")), "and the player: " + s);
}
{ // the script that a preview or a downloaded app holds
  const at = player.indexOf("function packStitch("), pack = vm.runInNewContext("(" + player.slice(at, player.indexOf("\n}", at) + 2) + ")"), script = pack(source);
  ok(!/^(import|export)\b/m.test(script) && !/<\/script|<!--/i.test(script), "it is a plain script");
  const window = {}; vm.runInNewContext(script, { window, URL, Set }); ok(typeof window.NoodleStitch.sew === "function", "and it runs");
  // The worker gets engine() and job() as source, so neither may use anything outside itself.
  const posted = []; const worker = vm.createContext({ postMessage: (m) => posted.push(m) });
  vm.runInContext(`const S=(${engine})(),job=${job};postMessage(job(S,{words:{data:new Uint8Array(40000).fill(255),width:100,height:100},width:300,height:300}))`, worker);
  ok(posted[0].data.length === 360000, "the drawing needs nothing from the page");
}
{ // the app: what it asks for and what it lets people change
  const app = loadEngine(), graph = (...wires) => app.materialize({ v: 1, nodes: [{ id: "u", type: "upload", x: 0, y: 0, fields: {} }, { id: "t", type: "text", x: 0, y: 0, fields: {} }, { id: "s", type: "stitch", x: 0, y: 0, fields: {} }], links: wires.map(([node, from, port], i) => ({ id: "l" + i, from: { node, port: from }, to: { node: "s", port } })) });
  const asks = (g) => [...app.deriveInputs(g)].filter((i) => i.nodeId === "s").map((i) => i.label), label = (g) => app.deriveInputs(g).find((i) => i.nodeId === "u").label, sets = (g) => [...app.deriveSettings(g)].filter((i) => i.nodeId === "s").map((i) => i.field).join();
  assert.deepEqual(asks(graph()), ["Words to sew"]); assert.deepEqual(asks(graph(["t", "text", "text"])), []); assert.deepEqual(asks(graph(["u", "image", "image"])), []); n += 3;
  assert.deepEqual([label(graph(["u", "image", "image"])), label(graph(["u", "image", "cloth"])), label(graph(["u", "image", "background"]))], ["Shape", "Cloth", "Background"]); n++;
  ok(sets(graph()) === "finish,clothColor,backgroundColor" && sets(graph(["u", "image", "cloth"])) === "finish,backgroundColor", "a wired cloth hides its color");
  ok(app.runRequirements(graph()).local === true, "it needs no key");
}
console.log(`✓ check-stitch: ${n} checks`);
