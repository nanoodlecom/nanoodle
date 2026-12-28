#!/usr/bin/env node
/**
 * Texture maker pictures in an app. A shared graph holds the recipe and not the picture, so the app frame asks the
 * builder around it, which draws it on this device. Offline and without a browser: the real sharing, run engine and
 * drawing code of index.html and play.html, with a stand-in for the network's module. smoke-app-inputs.mjs does the
 * same in Chromium with the real one.
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { editorSource, editorVM } from "./lib/editor-vm.mjs";
import { loadEngine } from "./play-engine.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ texture-player: " + m); } };
const example = JSON.parse(readFileSync(new URL("../examples/gallery/stitched-holiday-cards/graph.json", import.meta.url), "utf8"));
const settle = async () => { for (let i = 0; i < 20; i++) await null; };

// ---- the builder: from a recipe to a picture ----------------------------------------------
const source = readFileSync(new URL("../vendor/texture/recipe.mjs", import.meta.url), "utf8");
const text = (page, name) => page.match(new RegExp("\n(?:async )?function " + name + "\\([\\s\\S]*?\n\\}"))?.[0];
for (const name of ["textureRecipe", "textureEnlarge", "drawTexture"])
  ok(text(source, name) && text(source, name) === text(editorSource, name), `vendor/texture/recipe.mjs and index.html have the same ${name}(). Copy the editor's, with what it calls`);
const rendered = [], loads = []; let disposed = 0, broken = "";
const canvas = () => ({ width: 0, height: 0, getContext: () => ({ drawImage() {} }), toDataURL(type, q) { return `data:${type};base64,${this.width}x${this.height}q${q}`; } });
const module = { dispose() { disposed++; }, render: async (options) => { if (broken === "render") throw new Error("no graphics"); rendered.push(options); return Object.assign(canvas(), { width: options.size, height: options.size }); } };
const { recipePicture, drawTexture } = vm.runInNewContext(source.replace(/\bimport\(/g, "load(").replace("export async", "async") + ";({ recipePicture, drawTexture })", {
  TextEncoder, document: { createElement: canvas }, load: async (url) => { loads.push(url); if (broken === "import") throw new Error("offline"); return module; } });
const red = { v: 1, a: 50, b: -1, mix: 0.5, seed: 1, size: 256 };
{
  const [one, two] = await Promise.all([recipePicture(red), recipePicture({ ...red, extra: 1 })]);
  ok(one === "data:image/jpeg;base64,512x512q0.9" && one === two && rendered.length === 1, "a close-up is kept at 512 px as a JPEG, and two cards with one recipe share a drawing");
  ok(await recipePicture(red) === one && rendered.length === 1, "the next mount and an export use the same drawing");
  ok(disposed === 1, "the worker ends after the last drawing");
  ok(await recipePicture({ ...red, b: 906, mix: 0.3, size: 512 }) === one && JSON.stringify(rendered[1]) === '{"blend":[50,906,0.3],"seed":1,"size":512}', "a blend is drawn as the editor draws it");
  const asked = loads.length;
  ok((await Promise.all([undefined, null, {}, { ...red, a: -1 }, { ...red, v: 99 }].map(recipePicture))).every((p) => p === null) && loads.length === asked, "a bad recipe loads nothing");
  for (broken of ["import", "render"]) ok(await recipePicture({ ...red, seed: 7 }).catch((e) => e) instanceof Error, `the caller hears of it when the ${broken} fails`);
  ok(loads.some((u) => u.includes("?retry=")), "a failed download is asked for again under a new address");
  broken = ""; ok(await recipePicture({ ...red, seed: 7 }) === one, "a failure is not remembered");
}
{ // every version of the recipe that the editor can read, drawn the same way
  const block = editorSource.slice(editorSource.indexOf("\nconst textureCanvas"), editorSource.indexOf("\n// A shared or imported workflow carries the recipe"));
  const editor = vm.runInNewContext(block + ";({ textureRecipe, drawTexture })", { document: { createElement: canvas }, window: {}, navigator: {} });
  for (const recipe of [red, { ...red, b: 906 }, { v: 2, a: 50, b: 906, pattern: 0.2, surface: 0.9, wear: 2, seed: 3, size: 512 }, { v: 3, a: 491, b: 520, pattern: 0.2, surface: 0.9, wear: 2, seed: 3, size: 256 }]) {
    const read = editor.textureRecipe(recipe), from = rendered.length, picture = await recipePicture({ ...recipe, seed: 9 });
    ok(!!read === !!picture, "the editor and the player read the same recipes: " + JSON.stringify(recipe));
    if (!read) continue;
    await editor.drawTexture(module, read); await drawTexture(module, read);
    ok(JSON.stringify(rendered[from + 1]) === JSON.stringify(rendered[from + 2]), "and ask for the same picture: " + JSON.stringify(recipe));
    ok((rendered[from + 1].net ?? 1) === (recipe.v === 3 ? 2 : 1), "drawn by the network it was made with: " + JSON.stringify(rendered[from + 1]));
  }
}

// ---- the app: a shared graph run by its recipient --------------------------------------------
const shared = editorVM(["shareableGraph"], { NODE_TYPES: {} }, editorSource.match(/const UPLOAD_FIELD = [^\n]+/)[0]).shareableGraph;
const PIC = "data:image/jpeg;base64,DRAWN";
const graph = shared({ v: 1, nodes: [{ id: "t", type: "upload", fields: { image: "data:image/jpeg;base64,PRIVATE", texture: red } }, { id: "p", type: "text", fields: { text: "hello" } }], links: [] });
ok(!JSON.stringify(graph).includes("PRIVATE") && graph.nodes[0].fields.texture, "a share link has the recipe and no picture");
let ctx; const asked = [];
const app = loadEngine((c) => { ctx = c; }, { prepareRuntime: (code) => {
  const at = code.indexOf("  function deriveInputs(graph){");
  return code.slice(0, at) + "globalThis.__rt = { putTexture, askTexture, needsTexture, fieldHtml, open(g){ STATE = { graph:materialize(g), inputs:[], settings:[] }; return STATE.graph; }, stop(){ ABORT.abort(); }, start(){ ABORT = new AbortController(); } };\n" + code.slice(at);
} });
const rt = ctx.__rt; Object.assign(ctx, { AbortController, parent: { postMessage: (m) => asked.push(m) } });
const run = async (g) => { const log = {}; await app.runGraph(app.materialize({ nodes: g.nodes, links: [] }), { onStatus: (id, kind, msg) => { log[id] = kind + ": " + msg; }, onResult: (n) => { log[n.id] = n.out; } }).catch((e) => { log.threw = e.name; }); return log; };
{
  let live = rt.open(graph);
  ok(!rt.needsTexture(live.byId("t")) && /no image/.test((await run(live)).t) && !asked.length, "an app outside the builder asks nobody");
  ctx.NOODLE_PREVIEW_MOUNT = 4;
  const [input] = app.deriveInputs(live);
  ok(/Drawing the texture…/.test(rt.fieldHtml(input, 0, "in")), "the empty input says that the picture is being drawn");
  const pending = run(live); await settle();
  ok(JSON.stringify(asked) === '[{"mount":4,"type":"__texture__","nodeId":"t"}]', "the app asks the builder once: " + JSON.stringify(asked));
  rt.putTexture({ nodeId: "other", url: "x" }); rt.putTexture({ nodeId: "t", url: PIC });
  ok((await pending).t.image === PIC, "Run waits for the picture, then uses it");
  ok(live.byId("t").fields.image === PIC && !rt.needsTexture(live.byId("t")) && (await run(live)).t.image === PIC && asked.length === 1, "the next Run has it already");

  live = rt.open(graph);
  let again = run(live); await settle(); rt.putTexture({ nodeId: "t", url: "" });
  ok(/^error: Couldn’t draw the texture\. Press Run to try again, or choose an image\.$/.test((await again).t), "a failure says what to do");
  again = run(live); await settle(); rt.putTexture({ nodeId: "t", url: PIC });
  ok(asked.length === 3 && (await again).t.image === PIC, "the next Run asks again");

  live = rt.open(graph); again = run(live); await settle();
  live.byId("t").fields.image = "data:image/jpeg;base64,MINE"; rt.putTexture({ nodeId: "t", url: PIC });
  ok((await again).t.image.endsWith("MINE") && live.byId("t").fields.image.endsWith("MINE"), "the visitor's own picture wins over a late drawing");

  live = rt.open(graph); rt.start(); again = run(live); await settle(); rt.stop();
  ok((await again).threw === "AbortError", "Stop ends the wait");
}
{ // the gallery example that had no pictures as an app
  const live = rt.open(shared(structuredClone(example.graph || example))), waiting = live.nodes.filter(rt.needsTexture);
  ok(waiting.length === 2, "both cloths of the holiday cards are drawn");
  for (const n of waiting) ok(await recipePicture(n.fields.texture), "its recipe can be drawn: " + n.name);
}

{ // A QR app's Image inputs use the player's verified files, even when two drawings start together.
  const asked = [], handed = [], ready = new Set(), pending = new Map();
  Object.assign(module, {
    isReady: net => ready.has(net),
    expect(bytes, stop, net){ pending.set(net, bytes); },
    async load({ net }){ handed.push(new TextDecoder().decode(await pending.get(net))); ready.add(net); },
    dispose(){ ready.clear(); pending.clear(); }
  });
  const cloth = { v:3, a:535, b:-1, pattern:.5, surface:.5, wear:1, seed:555, size:256 };
  const weights = async net => {
    asked.push(net);
    if(asked.length === 1) throw new Error("offline");
    return "file " + net;
  };
  ok(await recipePicture(cloth, { weights }).catch(e => e.message) === "offline", "a failed load reaches the input");
  const pictures = await Promise.all([cloth, { ...cloth, seed:556 }, { ...red, seed:557 }].map(r => recipePicture(r, { weights })));
  ok(pictures.every(Boolean) && asked.join() === "2,2,1", "retry once and share the second file between two recipes");
  ok(handed.sort().join() === "file 1,file 2", "hand each file to its worker once");
  ok(await recipePicture(cloth, { weights }) === pictures[0] && asked.length === 3, "a finished drawing needs no weights");
}
console.log(failed ? `✗ check-texture-player: ${failed} failed` : `✓ check-texture-player: ${passed} checks`);
process.exit(failed ? 1 : 0);
