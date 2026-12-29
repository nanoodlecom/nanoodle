#!/usr/bin/env node
// The two Lettering cards, offline: what vendor/lettering draws, how words split into lines, and that the editor and the player both know the cards.
import { inAllLanguages } from "./lib/editor-i18n.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";
import { engine, job, letter, linesFor, spotFor } from "../vendor/lettering/lettering.mjs";
import * as card from "../vendor/lettering/card.mjs";
import { borrowedLetters, previewField, previewWords } from "../vendor/lettering/picker.mjs";
import { loadEngine } from "./play-engine.mjs";

const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const source = read("vendor/lettering/lettering.mjs"), editor = read("index.html"), player = read("play.html"), S = engine();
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

{ // ---- X and Y -----------------------------------------------------------------------------
  for (const [x, y] of [[], ["", ""], [50, "50"], [null, undefined], ["left", {}]]) ok(spotFor(x, y) === null, "no spot, or the middle: " + [x, y]);
  assert.deepEqual([spotFor(0, 100), spotFor("30", ""), spotFor(-20, "140%")], [{ x: 0, y: 1, w: .4, h: .4 }, { x: .3, y: .5, w: .4, h: .8 }, { x: 0, y: 1, w: .4, h: .4 }]); n++;
  assert.deepEqual([spotFor(50, 60, 2048, 512), spotFor(60, 50, 512, 1024)].map((s) => [s.w, s.h].map((v) => +v.toFixed(3))), [[.95, .6], [.6, .9]]); n++; // the same margin on all sides of a picture that is no square
  // Where the letters are: what differs from the plain cloth behind them. A wide word in a square picture.
  const wide = { width: 200, height: 50, data: new Uint8Array(10000).fill(255) }, box = (x, y) => {
    const p = S.draw({ mask: wide, finish: "inlay", width: 400, height: 400, background: { width: 4, height: 4, data: new Uint8Array(64).fill(255) }, clothColor: "#000000", spot: spotFor(x, y) }), b = [400, 400, 0, 0];
    for (let i = 0; i < 160000; i++) if (p.data[i * 4] < 128) { const u = i % 400, v = i / 400 | 0; b[0] = Math.min(b[0], u); b[1] = Math.min(b[1], v); b[2] = Math.max(b[2], u + 1); b[3] = Math.max(b[3], v + 1); }
    return { x: (b[0] + b[2]) / 8, y: (b[1] + b[3]) / 8, wide: b[2] - b[0], in: b[0] >= 38 && b[1] >= 38 && b[2] <= 362 && b[3] <= 362 };
  }, near = (a, b) => Math.abs(a - b) < 1.2;
  for (const [x, y] of [[50, 50], [50, 30], [35, 50], [30, 70], [65, 20], [70, 80]]) { const b = box(x, y); ok(near(b.x, x) && near(b.y, y) && b.in, `the middle of the word is at ${x}, ${y}: ${JSON.stringify(b)}`); }
  for (const [x, y] of [[0, 0], [100, 100], [0, 100], [100, 0], [50, 0]]) { const b = box(x, y); ok(b.in && b.wide > 155 && Math.sign(b.x - 50) === Math.sign(x - 50) && Math.sign(b.y - 50) === Math.sign(y - 50), `at an edge the whole word is still in the picture: ${JSON.stringify(b)}`); }
}

// ---- letters become a shape ---------------------------------------------------------------
const picture = (f) => { const d = new Uint8Array(200 * 200 * 4); for (let p = 0; p < 40000; p++) d.set(f(p % 200, p / 200 | 0), p * 4); return d; };
{ // an emoji among black letters: a yellow face with brown eyes
  const m = S.maskFromWords(picture((x, y) => Math.hypot(x - 60, y - 90) < 8 || Math.hypot(x - 100, y - 90) < 8 ? [80, 40, 10, 255] : Math.hypot(x - 80, y - 100) < 50 ? [255, 205, 50, 255] : x > 150 && x < 180 && y > 50 && y < 150 ? [0, 0, 0, 255] : [0, 0, 0, 0]), 200, 200).data;
  ok(m[100 * 200 + 80] === 1 && m[90 * 200 + 60] === 0 && m[100 * 200 + 165] === 1 && m[0] === 0, "the face keeps its eyes, and black letters stay whole");
}

// ---- words become lines --------------------------------------------------------------------
const lines = (s) => linesFor(s, (x) => [...x].length * 60, 116);
assert.deepEqual(lines("Merry Christmas"), ["Merry", "Christmas"]); assert.deepEqual(lines("Jo"), ["Jo"]); assert.deepEqual(lines("nanoodle.com"), ["nanoodle.com"]); assert.deepEqual(lines(" a\r\n\n b  c \n"), ["a", "b c"]);
ok(Math.max(...lines("Grandma Ines and her three hens live here").map((s) => s.length)) <= 14, "long text is split into even lines");
ok(lines("ご自由にお取りください").length > 1 && lines("ご自由にお取りください").join("") === "ご自由にお取りください", "a script without spaces is split too, with nothing lost");
assert.deepEqual([12, 4, 1, .3].map((ratio) => linesFor("Merry Christmas everyone", (x) => x.length * 60, 116, ratio).length), [1, 2, 3, 3]); n++; // a wide picture takes longer lines
for (const s of ["", " \n ", null]) { assert.throws(() => lines(s), /Type some words first/); n++; }
assert.throws(() => lines("x".repeat(121)), /too many letters/); assert.throws(() => lines("a\nb\nc\nd\ne\nf\ng"), /too many letters/); n += 6;

// ---- registered everywhere ------------------------------------------------------------------
ok(typeof letter === "function" && editor.split("vendor/lettering/lettering.mjs").length === 1 && editor.split('loadLettering("lettering")').length === 3 && editor.split('loadLettering("film")').length === 2, "the editor loads the modules through one loader");
ok(/\n  lettering: \{\n    em:"[^"]+", title:"Lettering"/.test(editor) && /\n    lettering: \{\n      em:"[^"]+", title:"Lettering"/.test(player) && /lettering:'Lettering'/.test(read("share-card.mjs")) && JSON.parse(read("brand/nanoodle-v1.2.0/icons.json")).nodes.lettering, "in the editor, the player, link previews and the icons");
ok([editor, player].every((h) => h.includes('lettering:"text font finish x y color backgroundColor backing shape"')), "both accept the same wires");
// Each font has its files, and the editor, the player and the drawing offer the same ones.
const fonts = [...source.matchAll(/^  (\w+): \[[\d.]+, ("[^\]]+")\],$/gm)].map((m) => [m[1], JSON.parse("[" + m[2] + "]")]), offered = JSON.stringify(fonts.map(([k]) => [k, k[0].toUpperCase() + k.slice(1)]));
ok(fonts.length === 8 && editor.includes(offered) && player.includes(offered), "the same eight fonts everywhere");
for (const [k, files] of fonts) ok(files.every((f) => existsSync(new URL("../vendor/lettering/" + f, import.meta.url))), k + " has its files");
// Character maps differ even within the Latin Extended subset. Combining marks on words are normalized before drawing.
for (const [key] of fonts) { assert.deepEqual(borrowedLetters(key, "A < B · Cafe\u0301 日🌲日"), ["日", "🌲"], key); n++; }
assert.deepEqual(borrowedLetters("rounded", "Łódź"), ["ź"]);
assert.deepEqual(borrowedLetters("varsity", "Łódź"), ["Ł", "ź"]);
assert.deepEqual(borrowedLetters("serif", "Łódź"), []);
assert.equal(await previewWords("  Dawn\n sky  ", true, () => assert.fail("plain words need no film")), "Dawn sky");
assert.equal(await previewWords("[0:05] Dawn\n[0:09] sky", true, () => import("../vendor/lettering/film.mjs")), "Dawn sky");
const wiredWords = (answer, result) => previewField({id:"s", fields:{text:"own"}}, "text", [{to:{node:"s",port:"text"}}], null, () => answer, result);
assert.deepEqual([wiredWords("wired"),wiredWords(null),wiredWords(""),wiredWords(undefined),wiredWords(undefined,()=>"ready")], ["wired","own","",undefined,"ready"]); n += 6;
const spoken = [...source.matchAll(/"([A-Z][^"\n]{20,}\.)"/g)].map((m) => m[1]).filter((s) => !/^(Give a)/.test(s)); // the rest cannot reach the card
ok(spoken.length === 4, "found the card's messages: " + spoken.length);
for (const s of [...spoken, "Sample text", "Sample until the connected words are ready", "Preview unavailable", "From another font · {letters}", "Uses the finish’s font", "Couldn’t load Lettering. Check your connection and run it again.", "Words", "Font", ...JSON.parse(offered).map(([, l]) => l), "Finish", "Patch", "Thread", "Inlay", "Letter color", "Background", "Color", "See-through", "Background color", "Shape", "Like the background", "Square"]) {
  ok(inAllLanguages(s), "the editor says it in five more languages: " + s);
  ok(["es", "fr", "de", "pt", "ja"].every((l) => new RegExp("\\b" + l + ':"').test(player.split("\n  " + JSON.stringify(s) + ":{")[1]?.split("\n")[0] || "")), "and the player: " + s);
}
{ // the script that a preview or a downloaded app holds
  const at = player.indexOf("function packLettering("), pack = vm.runInNewContext("(" + player.slice(at, player.indexOf("\n}", at) + 2) + ")"), script = pack(source, { "fonts/a.woff2": "data:," });
  ok(!/^(import|export)\b|import\.meta/m.test(script) && !/<\/script|<!--/i.test(script), "it is a plain script");
  const window = {}; vm.runInNewContext(script, { window, URL, Set }); ok(typeof window.NoodleLettering.letter === "function", "and it runs");
  const withPicker = pack(source, {}, read("vendor/lettering/picker.mjs"), "data:image/webp;base64,AA", { patch:"data:image/webp;base64,BA" });
  vm.runInNewContext(withPicker, { window, URL, Set });
  const ui = window.NoodleLettering.picker;
  ok(typeof ui.pickFont === "function" && typeof ui.clothChoices === "function" && ui.shelf.endsWith(",AA") && ui.previews.patch.endsWith(",BA"), "a downloaded copy carries both pickers and the video previews");
  // The worker gets engine() and job() as source, so neither may use anything outside itself.
  const posted = []; const worker = vm.createContext({ postMessage: (m) => posted.push(m) });
  vm.runInContext(`const S=(${engine})(),job=${job};postMessage(job(S,{words:{data:new Uint8Array(40000).fill(255),width:100,height:100},width:300,height:300}))`, worker);
  ok(posted[0].data.length === 360000, "the drawing needs nothing from the page");
}
{ // the app: what it asks for and what it lets people change
  const app = loadEngine(), graph = (...wires) => app.materialize({ v: 1, nodes: [{ id: "u", type: "upload", x: 0, y: 0, fields: {} }, { id: "t", type: "text", x: 0, y: 0, fields: {} }, { id: "s", type: "lettering", x: 0, y: 0, fields: {} }], links: wires.map(([node, from, port], i) => ({ id: "l" + i, from: { node, port: from }, to: { node: "s", port } })) });
  const asks = (g) => [...app.deriveInputs(g)].filter((i) => i.nodeId === "s").map((i) => i.label), label = (g) => app.deriveInputs(g).find((i) => i.nodeId === "u").label, sets = (g) => [...app.deriveSettings(g)].filter((i) => i.nodeId === "s").map((i) => i.field).join();
  assert.deepEqual(asks(graph()), ["Words"]); assert.deepEqual(asks(graph(["t", "text", "text"])), []); n += 2;
  assert.deepEqual([label(graph(["u", "image", "material"])), label(graph(["u", "image", "background"]))], ["Material", "Background"]); n++;
  ok(sets(graph()) === "font,finish,x,y,color,backing,backgroundColor" && sets(graph(["u", "image", "material"])) === "font,finish,x,y,backing,backgroundColor", "a wired material hides its color");
  ok(sets(graph(["u", "image", "background"])) === "font,finish,x,y,color,shape", "a wired background takes the place of its color and can lend its shape");
  const shown = (...wires) => [...app.deriveSettings(graph(...wires))].filter((i) => i.nodeId === "s" && /^[xy]$/.test(i.field)).map((i) => i.when && [...i.when].join(" is "));
  assert.deepEqual([shown(), shown(["u", "image", "background"])], [["backing is color", "backing is color"], [null, null]]); n++; // a see-through picture is no larger than its words
  ok(sets(graph(["t", "text", "x"])) === "font,finish,y,color,backing,backgroundColor", "and a wired X is not asked for");
  ok(app.runRequirements(graph()).local === true, "it needs no key");
}

// ==== Video lettering ==========================================================================
const film = read("vendor/lettering/film.mjs"), shared = read("vendor/lettering/card.mjs"), key = (s) => s.toLowerCase().replace(/[^a-z]/g, "");
ok(/\n  vlettering: \{\n    em:"[^"]+", title:"Video lettering"/.test(editor) && /\n    vlettering: \{\n      em:"[^"]+", title:"Video lettering"/.test(player) && /vlettering:'Video lettering'/.test(read("share-card.mjs")) && JSON.parse(read("brand/nanoodle-v1.2.0/icons.json")).nodes.vlettering, "in the editor, the player, link previews and the icons");
const [wires, playerWires] = [editor, player].map((h) => h.match(/\bvlettering:"(text [a-zA-Z ]+)"/)[1]);
ok(wires === playerWires && wires === "text font finish color backgroundColor size place x y start ending aspect duration", "both accept the same wires");
// The card, its app and the drawing agree on every choice.
const body = editor.slice(editor.indexOf("\n  vlettering: {"), editor.indexOf("\n  },", editor.indexOf("\n  vlettering: {"))), rows = player.slice(player.indexOf('vlettering:[{ f:"finish"'), player.indexOf('def:"#101522"'));
const listed = (s) => s && JSON.stringify(JSON.parse(s).map((o) => [o].flat()).map(([v, l = v]) => [v, l]));
for (const f of ["font", "size", "place", "start", "ending", "aspect"]) {
  const mine = body.match(new RegExp(`data-f="${f}">\\$\\{optsHTML\\((\\[\\[.*?\\]\\]),`))?.[1], app = listed(rows.match(new RegExp(`f:"${f}",[^\\n]*options:(\\[.*?\\]), def:`))?.[1]);
  ok(mine && mine === app, f + ": the card and an app offer the same: " + mine + " / " + app);
}
const shelf = eval(editor.match(/const VIDEO_FINISHES = (\[[\s\S]*?\n\]);/)[1]).flatMap((g) => g[1]), files = readdirSync(new URL("../vendor/lettering/film/", import.meta.url)).filter((f) => f.endsWith(".json") && f !== "notices.json").map((f) => f.slice(0, -5)).sort();
assert.deepEqual(shelf.map(([k]) => k).filter((k) => !S.FINISHES.includes(k)).sort(), files, "every finish on the card is drawn in cloth or has its file, and no file is left over"); assert.deepEqual([...card.LIVING].sort(), files, "and the check before a run knows the same ones"); n += 2;
ok(listed(rows.match(/f:"finish",[^\n]*options:(\[.*?\]), def:/)[1]) === JSON.stringify(shelf.filter(([k]) => S.FINISHES.includes(k))), "an app's own settings offer the finishes that need no file");
for (const [k, label] of shelf) ok(card.finishKey(label) === k && card.finishKey(k) === k, label + " on a wire is " + k);
{ // Each selectable finish has an animated WebP with a finite number of frames and infinite playback.
  const dir = new URL("../vendor/lettering/film/previews/", import.meta.url);
  assert.deepEqual(readdirSync(dir).sort(), shelf.map(([k]) => k + ".webp").sort()); n++;
  for (const [key] of shelf) {
    const data = readFileSync(new URL(key + ".webp", dir));
    ok(data.toString("ascii", 0, 4) === "RIFF" && data.readUInt32LE(4) + 8 === data.length && data.toString("ascii", 8, 16) === "WEBPVP8X", key + " WebP");
    const w = 1 + data.readUIntLE(24, 3), h = 1 + data.readUIntLE(27, 3);
    let loops, frames = 0, duration = 0;
    for (let i = 12; i < data.length;) {
      const tag = data.toString("ascii", i, i + 4), length = data.readUInt32LE(i + 4);
      assert.ok(i + 8 + length <= data.length, key + " complete " + tag);
      if (tag === "ANIM") loops = data.readUInt16LE(i + 12);
      if (tag === "ANMF") { frames++; duration += data.readUIntLE(i + 20, 3); }
      i += 8 + length + length % 2;
    }
    ok(w * 9 === h * 16 && loops === 0 && frames > 1 && duration > 0, key + " has a looping 16:9 preview");
  }
}
ok(card.finishKey() === "patch" && card.finishKey(" Northern Lights ") === "aurora", "nothing is Patch, and a name may be written freely");
{ // translations
  const said = [...film.matchAll(/new Error\("([^"]+)"\)/g), ...shared.matchAll(/"([A-Z][^"\n]{20,}\.)"/g)].map((m) => m[1]).filter((s) => /[ ’]/.test(s) && /\.$/.test(s)), looks = [...body.matchAll(/<(?:label|summary)>([^<]+)</g)].map((m) => m[1]);
  ok(said.length > 5 && looks.length === 14, "found what the card says: " + [said.length, looks]);
  const options = [...body.matchAll(/\[\["[^\n]*?\]\]/g)].flatMap((m) => JSON.parse(m[0])).map(([, l]) => l).filter((l) => !/^\d+:\d+$/.test(l));
  for (const s of new Set([...said, ...looks, ...options, ...shelf.map(([, l]) => l), "Video lettering", "Animate previews"])) {
    ok(inAllLanguages(s), "the editor says it in five more languages: " + s);
    if (s !== "Video settings") ok(["es", "fr", "de", "pt", "ja"].every((l) => new RegExp("\\b" + l + ':"').test(player.split("\n  " + JSON.stringify(s) + ":{")[1]?.split("\n")[0] || "")), "and the player: " + s);
  }
}
{ // what a download holds
  const own = (name) => { const at = player.indexOf("function " + name + "("), line = player.slice(at, player.indexOf("\n", at)); return line.endsWith("}") ? line : player.slice(at, player.indexOf("\n}", at) + 2); };
  const { packFilm, fontNotice, filmNotice } = vm.runInNewContext(["packFilm", "fontNotice", "filmNotice"].map(own).join("\n") + "\n({ packFilm, fontNotice, filmNotice })");
  const ofl = read("vendor/lettering/fonts/OFL.txt"), notices = JSON.parse(read("vendor/lettering/film/notices.json"));
  const script = fontNotice(ofl) + packFilm(film, shared, { neon: read("vendor/lettering/film/neon.json") });
  ok(!/^(import|export)\b|import\.meta/m.test(script) && !/<\/script|<!--/i.test(script), "it is a plain script");
  const window = {}; vm.runInNewContext(script, { window, URL, Set, document: { baseURI: "file:///app.html" } });
  assert.deepEqual(Object.keys(window.NoodleFilm).sort(), ["blocked", "film", "pagesFrom", "ready", "run"]); n++;
  // Fonts travel with their copyright lines and the license. A cut-down font brings its own, and the license once.
  ok(/loadLetteringPack\(graph\)\{[\s\S]{0,900}?fontNotice\(await loadRotoscopePlayerScript\("\.\/vendor\/lettering\/fonts\/OFL\.txt"\)\)/.test(player), "a download with Lettering carries the notices of its fonts");
  for (const name of ["Fredoka", "Graduate", "Alfa Slab", "Abril", "Pacifico", "Rye", "Pirata", "Righteous"]) ok(new RegExp("^Copyright.*" + name, "m").test(ofl), "the notice names " + name);
  const text = filmNotice(notices, ["neon", "marquee"]);
  ok(text.split("SIL OPEN FONT LICENSE Version 1.1").length === 2 && /The Tilt Project Authors/.test(text) && /vernon adams/.test(text) && text.split("renamed copy of").length === 3 && /OTHER DEALINGS IN THE FONT SOFTWARE\./.test(text) && /ParticleGAN[^]*Permission is hereby granted, free of charge/.test(text), "two finishes: two copyright notices, one whole license, and the network's");
  ok(!fontNotice("a */ b").slice(2, -3).includes("*/"), "a notice can't end its own comment");
  for (const f of files) { const own = JSON.parse(read(`vendor/lettering/film/${f}.json`)), at = own.face.family; ok(own.name === f && own.cast.body && Buffer.from(own.colours, "base64").length === 384 && Buffer.from(own.face.font, "base64").subarray(0, 4).toString("latin1") === "wOF2" && notices.finishes[f]?.includes(`"${at}", a cut-down and renamed copy of `) && /Copyright/.test(notices.finishes[f]), f + ": its font has a notice: " + at); }
}
{ // before anything is sent: whatever can be known to go wrong. Node has no WebGL.
  const graph = (finish, ...from) => ({ nodes: [{ id: "pic", type: "image", fields: {} }, { id: "v", type: "vlettering", fields: { finish, text: "Hi" } }, ...from], links: from.map((s) => ({ from: { node: s.id, port: "text" }, to: { node: "v", port: s.into || "finish" } })) }), ids = new Set(["pic", "v", "c"]);
  const asked = [], tools = { film: { pagesFrom: (s) => s.replace(/\[.*?\]/g, "").trim() ? [1] : [], ready: async (o) => { asked.push(o); } } }, says = async (g, only = ids, load = async () => tools) => { const r = await card.blocked(g, only, load); assert.ok(!r || r.id === "v"); return r && r.message; };
  const choice = (options, selected) => ({ id: "c", type: "choice", fields: { options, selected } }), GL = "This finish needs WebGL, which is off here. Patch, Thread and Inlay work without it.", WHO = "This finish isn’t known. Pick another one.", WORDS = "Type some words first.";
  for (const f of [undefined, "", "patch", "thread", "Inlay"]) ok(await says(graph(f)) === null, "cloth needs no WebGL: " + f);
  for (const f of ["neon", "Northern lights", "Candy cane"]) ok(await says(graph(f)) === GL, f + " does");
  for (const f of ["sparrow", "Marbles"]) ok(await says(graph(f)) === WHO, f + " isn't a finish");
  ok(await says(graph("neon"), new Set(["pic"])) === null, "a card that doesn't run stops nothing");
  ok(await says(graph("patch", choice("Neon\nPatch", "Neon"))) === GL && await says(graph("neon", choice("Neon\nPatch", "Patch"))) === null && await says(graph("neon", choice("Patch\nNeon", "gone"))) === null, "a Choice decides; one whose pick is gone brings its first option");
  ok(await says(graph("neon", { id: "c", type: "text", fields: { text: "patch" } })) === null && await says(graph("patch", { id: "c", type: "text", fields: { text: "Koi" } })) === GL && await says(graph("patch", { id: "c", type: "text", fields: { text: "Kio" } })) === WHO, "a name typed in a Text card counts");
  ok(await says(graph("neon", { id: "c", type: "llm", fields: {} })) === null, "what another step will answer isn't known yet");
  // Words: its own, a Text card's, or not known yet
  const wordless = (text, ...from) => { const g = graph("patch", ...from.map((s) => ({ ...s, into: "text" }))); g.nodes[1].fields.text = text; return g; };
  ok(await says(wordless("")) === WORDS && await says(wordless(" \n ")) === WORDS && await says(wordless("[0:03]")) === WORDS && await says(wordless(undefined)) === WORDS, "no words, no run");
  ok(await says(wordless("Hi", { id: "c", type: "text", fields: { text: "" } })) === WORDS && await says(wordless("", { id: "c", type: "text", fields: { text: "Hi" } })) === null && await says(wordless("", { id: "c", type: "llm", fields: {} })) === null, "a wire brings them");
  // What a film needs is loaded here, so a failure is said here
  asked.length = 0; await says(graph("thread")); assert.deepEqual(asked.map((o) => ({ ...o })), [{ finish: "thread", font: undefined, text: "Hi", audio: false, duration: undefined }]);
  { // the length is only asked about when nothing connected sets it
    const long = (port) => { const g = graph("patch", ...(port ? [{ id: "c", type: "vupload", into: port, fields: {} }] : [])); g.nodes[1].fields.duration = "5"; return g; };
    asked.length = 0; for (const port of [null, "video", "audio", "background"]) await says(long(port)); assert.deepEqual(asked.map((o) => [o.duration, o.audio]), [["5", false], [null, false], [null, true], ["5", false]]); n++;
  }
  { // a Text or Choice card that is itself given its value isn't known either
    const fed = (type, fields, into) => { const g = wordless("", { id: "c", type, fields }); g.links[0].to.port = into; g.nodes.push({ id: "a", type: "llm", fields: {} }); g.links.push({ from: { node: "a", port: "text" }, to: { node: "c", port: "text" } }); return g; };
    ok(await says(fed("text", { text: "" }, "text")) === null, "words that an answer replaces"); assert.deepEqual(card.finishFiles(fed("choice", { options: "Neon" }, "finish")), card.LIVING); n++;
  }
  ok(await says(graph("patch"), ids, async () => { throw new Error("Couldn’t load Lettering."); }) === "Couldn’t load Lettering." && await says(graph("patch"), ids, async () => ({ film: { ...tools.film, ready: async () => { throw new Error("This browser can’t save this video."); } } })) === "This browser can’t save this video.", "a failed download or a browser that can't save stops the run");
  assert.deepEqual([...card.finishFiles(graph("patch", choice("Neon\n Candy cane \n\nPatch\nSparrow", "Patch")))], ["neon", "candycane"]); assert.deepEqual([...card.finishFiles(graph("koi"))], ["koi"]); assert.deepEqual([...card.finishFiles(graph())], []); n += 4;
  for (const type of ["text", "llm"]) assert.deepEqual(card.finishFiles(graph("koi", { id: "c", type, fields: { text: "neon" } })), card.LIVING, "any name can arrive, so the app carries every finish"); n += 2;
}
{ // clips as phones and browsers write them
  const { turnsOf } = await import("./lettering-film/media.js"), { readWebm } = await import("./lettering-film/webm.js");
  const u32 = (...v) => v.flatMap((x) => [x >>> 24 & 255, x >>> 16 & 255, x >>> 8 & 255, x & 255]), box = (kind, body) => [...u32(body.length + 8), ...Buffer.from(kind), ...body];
  const track = (kind, m) => box("trak", [...box("tkhd", [...u32(...Array(10).fill(0)), ...u32(...m.map((x) => x * 65536)), ...u32(1280 << 16, 720 << 16)]), ...box("mdia", box("hdlr", [...u32(0, 0), ...Buffer.from(kind), ...u32(0, 0, 0)]))]);
  const plain = [1, 0, 0, 0, 1, 0, 0, 0, 1], clip = (m) => new Uint8Array([...box("ftyp", u32(0)), ...box("moov", [...track("soun", plain), ...track("vide", m)])]);
  assert.deepEqual([plain, [0, 1, 0, -1, 0, 0, 720, 0, 1], [-1, 0, 0, 0, -1, 0, 0, 0, 1], [0, -1, 0, 1, 0, 0, 0, 0, 1]].map((m) => turnsOf(clip(m))), [0, 1, 2, 3]);
  for (const m of [[-1, 0, 0, 0, 1, 0, 0, 0, 1], [2, 0, 0, 0, 1, 0, 0, 0, 1]]) assert.throws(() => turnsOf(clip(m)), "mirrored or stretched: the browser's player shows it");
  assert.throws(() => turnsOf(new Uint8Array(90)));
  const el = (id, body, endless) => [...id, ...(endless ? [0x01, 255, 255, 255, 255, 255, 255, 255] : [0x40 | body.length >> 8, body.length & 255]), ...body], block = (time, key) => el([0xa3], [0x81, time >> 8, time & 255, key ? 0x80 : 0, 9, 9, 9, 9]);
  const film = (codec, extra = [], endless) => new Uint8Array([...el([0x1a, 0x45, 0xdf, 0xa3], Array(30).fill(0)), ...el([0x18, 0x53, 0x80, 0x67], [...el([0x16, 0x54, 0xae, 0x6b], el([0xae], [...el([0xd7], [1]), ...el([0x83], [1]), ...el([0x86], [...Buffer.from(codec)]), ...extra, ...el([0xe0], [...el([0xb0], [2, 128]), ...el([0xba], [1, 104])])])), ...el([0x1f, 0x43, 0xb6, 0x75], [...el([0xe7], [3, 232]), ...block(0, true), ...block(40), ...block(80), ...el([0xa0], [...el([0xa1], [0x81, 0, 120, 0, 9]), ...el([0xfb], [1])])], endless)], endless)]);
  for (const endless of [false, true]) { const w = readWebm(film("V_VP9", [], endless)); assert.deepEqual([w.width, w.height, w.config.codec, w.start, w.samples.map((s) => [s.pts, s.size, s.sync]), +w.seconds.toFixed(3)], [640, 360, "vp09.00.10.08", 1e6, [[1e6, 4, true], [1.04e6, 4, false], [1.08e6, 4, false], [1.12e6, 1, false]], .16]); }
  for (const bad of [film("V_AV1"), film("V_VP9", el([0x6d, 0x80], [0])), new Uint8Array(100)]) assert.throws(() => readWebm(bad));
  n += 9;
}
{ // a pause before the sound of an MP4, and which files say that they have sound
  const { pauseOf, sounds } = await import("./lettering-film/media.js"), u32 = (...v) => v.flatMap((x) => [x >>> 24 & 255, x >>> 16 & 255, x >>> 8 & 255, x & 255]), box = (kind, body) => [...u32(body.length + 8), ...Buffer.from(kind), ...body];
  const film = (kind, ...edits) => new Uint8Array(box("moov", [...box("mvhd", u32(0, 0, 0, 600, 0)), ...box("trak", [...(edits.length ? box("edts", box("elst", u32(0, edits.length, ...edits.flat()))) : []), ...box("mdia", box("hdlr", [...u32(0, 0), ...Buffer.from(kind), ...u32(0, 0, 0)]))])]));
  assert.deepEqual([film("soun"), film("soun", [600, 0, 65536]), film("soun", [900, 0xffffffff, 65536], [600, 0, 65536]), film("vide", [900, 0xffffffff, 65536])].map(pauseOf), [0, 0, 1.5, 0]);
  assert.deepEqual([film("soun"), film("vide"), new Uint8Array(40)].map(sounds), [true, false, true]); n += 2;
}
{ // Arabic and Hebrew stand from the right and are read, and arrive, in order; Latin words among them keep theirs
  const { bothWays } = await import("./lettering-film/cast/letters.js"), stand = (row) => { const { marks } = bothWays(row, (t) => t.length); return [marks.map((m) => m.text).join("|"), marks.toSorted((a, b) => a.x - b.x).map((m) => m.text).join("|")]; };
  assert.deepEqual(stand("אב גד הו"), ["אב|גד|הו", "הו|גד|אב"]); assert.deepEqual(stand("אב Hi 24 גד"), ["אב|H|i|2|4|גד", "גד|H|i|2|4|אב"]); assert.deepEqual(stand("Hi אב גד ok"), ["H|i|אב|גד|o|k", "H|i|גד|אב|o|k"]); n += 3;
}
{ // words: lyrics files, times out of order, an arrow that is no time, and scripts without spaces
  const { pagesFrom } = await import("../vendor/lettering/film.mjs"), P = (s) => pagesFrom(s).map((p) => [p.rows.join("/"), p.from, p.to]);
  assert.deepEqual(P("[ti:Song]\n[00:12.00]Hello\n[00:15.50]There\n[00:18.00]"), [["Hello", 12, undefined], ["There", 15.5, 18]]);
  assert.deepEqual(P("Monday --> Friday"), [["Monday --> Friday", undefined, undefined]]);
  assert.deepEqual(P("[0:10] Second\n[0:05] First"), [["First", 5, undefined], ["Second", 10, undefined]]);
  assert.deepEqual(P("[0:05] First\n\nThen"), [["First", 5, undefined], ["Then", 8, undefined]]);
  assert.deepEqual(P("1\n00:00:01,000 --> 00:00:02,500\nHello"), [["Hello", 1, 2.5]]);
  const text = "昨日の夜、港を出た最後のフェリーは、霧の中へゆっくりと消えていきました。".repeat(4), long = P(text); ok(long.length === 4 && long.map((p) => p[0]).join("") === text, "a long Japanese text goes on over pages and loses nothing: " + long.length); n += 5;
}
{ // the bundle is made from the source beside it
  const { status, stderr } = spawnSync(process.execPath, [new URL("./gen-lettering-film.mjs", import.meta.url).pathname, "--check"], { encoding: "utf8" }); ok(status === 0, stderr);
}
{ // the card's own run: local copies are given back, a clip takes the place of a background, and a song must be readable
  const calls = [], freed = [], deps = { film: { film: async (o) => { calls.push(o); o.progress(.256); return { video: "blob:v", poster: "blob:p", sound: true, extra: 1 }; } } }, steps = [];
  const io = { localize: async (url) => { if (url === "gone") throw new Error("gone"); return { src: "blob:" + url, revoke: () => freed.push(url) }; }, progress: (m) => steps.push(m) };
  const out = await card.run({ fields: { text: "Hi", start: "there", finish: "neon" } }, { video: "clip", background: "wall", audio: "song" }, io, deps);
  assert.deepEqual(out, { video: "blob:v", poster: "blob:p", sound: true }); assert.deepEqual(freed, ["clip", "song"]); assert.deepEqual(steps, ["26%"]);
  ok(calls[0].video === "blob:clip" && calls[0].background === null && calls[0].start === "there" && calls[0].text === "Hi" && calls[0].size === "medium" && calls[0].crop === false, "the fields go through as they are, with the size the card shows"); n += 3;
  await card.run({ fields: { text: "Hi", aspect: "9:16", finish: "neon" } }, { background: "wall" }, io, deps); ok(calls.pop().crop === true, "a chosen shape crops what is behind the words"); freed.pop(); steps.pop();
  await assert.rejects(card.run({ fields: {} }, { background: "wall", audio: "https://cdn.example/song.mp3" }, { ...io, localize: async (url) => { if (/^https/.test(url)) throw new TypeError("Failed to fetch"); return { src: url, revoke: () => freed.push(url) }; } }, deps), /can’t be read in the browser/);
  await assert.rejects(card.run({ fields: {} }, { video: "gone" }, io, deps), /^Error: gone$/); ok(freed.at(-1) === "wall" && calls.length === 1, "and the copies are given back when it stops"); n += 2;
}
{ // the app: what it asks for and what it lets people change
  const app = loadEngine(), graph = (...links) => app.materialize({ v: 1, nodes: [["u", "upload"], ["w", "vupload"], ["v", "vlettering"]].map(([id, type]) => ({ id, type, x: 0, y: 0, fields: {} })), links: links.map(([f, p, t], i) => ({ id: "l" + i, from: { node: f, port: p }, to: { node: "v", port: t } })) });
  const sets = (g) => [...app.deriveSettings(g)].filter((i) => i.nodeId === "v").map((i) => i.field).join();
  assert.deepEqual([...app.deriveInputs(graph())].filter((i) => i.nodeId === "v").map((i) => i.label), ["Words"]); n++;
  ok(sets(graph()) === "finish,font,place,ending,size,start,x,y,aspect,duration,color,backgroundColor", "in the order of the card: " + sets(graph()));
  ok(sets(graph(["w", "video", "video"])) === "finish,font,place,ending,size,start,x,y,aspect,color" && sets(graph(["u", "image", "background"])) === "finish,font,place,ending,size,start,x,y,aspect,duration,color", "a clip or a picture behind the words settles the rest");
  ok(app.runRequirements(graph()).local === true, "it needs no key");
}
{ // X and Y from a wire: one number, "30%" or 30. A percentage is still no length.
  const { fillWiredSettings, isSettingPort } = vm.runInNewContext(read("scripts/lib/wired-settings.js") + "\n({ fillWiredSettings, isSettingPort })", { t: (s) => s, showWhenOK: () => true, videoMode: () => null }), kit = { base: () => [], known: true, it: null, elsewhere: () => false };
  const read1 = (type, port, text) => { const fields = { x: "7", start: "7" }, { bad } = fillWiredSettings(type, fields, { [port]: text }, kit); return bad[port] || fields[port]; };
  for (const type of ["lettering", "vlettering"]) {
    ok(isSettingPort(type, "x") && isSettingPort(type, "y") && !isSettingPort(type, "place"), type + " has two settings a wire can fill");
    assert.deepEqual(["30%", " 72.5\n", "**40 %**", "140", "-5", ""].map((s) => read1(type, "x", s)), ["30", "72.5", "40", "100", "0", ""]); n++;
    for (const s of ["30, 70", "left"]) ok(read1(type, "y", s) === `Top to bottom (%) got “${s}” from its wire. Use one number from 0 to 100.`, "no place: " + s);
  }
  ok(/Use one number/.test(read1("trim", "start", "30%")) && read1("trim", "start", "30") === "30", "a percentage is no moment");
}
console.log(`✓ check-lettering: ${n} checks`);
