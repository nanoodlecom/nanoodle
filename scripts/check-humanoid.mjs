#!/usr/bin/env node
// Compare the real price paths and selection logic. No catalog or API request.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { HUMANOID_V1 } from "../vendor/humanoid/net.mjs";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { inAllLanguages } from "./lib/editor-i18n.mjs";

const js = process.env.NANOODLE_JS ?? fileURLToPath(new URL("../../nanoodle-js", import.meta.url));
const catalog = resolve(js, "src/humanoid/catalog.mjs");
const packs = existsSync(catalog) ? (await import(pathToFileURL(catalog))).MOVE_PACKS : null;

// Budget the decoded payload. Keep the training receipt and the actual
// model in sync, including when there is no sibling SDK installed.
const here = (path) => new URL("../" + path, import.meta.url);
const receipt = JSON.parse(readFileSync(here("vendor/humanoid/results.json"), "utf8"));
const digest = (data) => createHash("sha256").update(data).digest("hex");
const budget = { travel: 108608, action: 265280, gesture: 144256 };
assert.deepEqual(Object.keys(HUMANOID_V1).sort(), Object.keys(budget).sort());
for (const [group, bytes] of Object.entries(budget)) {
  const net = HUMANOID_V1[group];
  const raw = Buffer.from(net.data, "base64");
  const record = receipt.find((row) => row.group === group);
  assert.equal(net.takes, 8);
  assert.equal(raw.length, bytes, group);
  assert.equal(record.payload, raw.length);
  assert.equal(digest(raw), record.sha256, group);
}
if (packs) {
  const { weights } = await import(pathToFileURL(resolve(js, "src/humanoid/compact/weights.mjs")));
  const raw = Buffer.from(weights.weights, "base64");
  assert.equal(raw.length, 171144);
  assert.equal(digest(raw), weights.sha256);
  const curve = readFileSync(resolve(js, "src/humanoid/curve.mjs"));
  assert.ok(curve.length < 4096);
  assert.equal(digest(curve), "837929f9ef5b7a19defee398ac23e41435c458ad8b54fd48a92b8bf2b5abac13");
  assert.deepEqual(readFileSync(resolve(js, "src/page-assets/humanoid/net.mjs")), readFileSync(here("vendor/humanoid/net.mjs")));
}

// The public starter needs no login or provider step. The link ships
// as graph data so visitors can upload their own GLB on the first card.
const news = JSON.parse(readFileSync(here("updates.json"), "utf8"));
const item = news.find((entry) => entry.media?.src === "updates-media/local-skeleton-moveset.mp4");
const link = new URL(item.workflow);
assert.equal(link.origin, "https://nanoodle.com");
assert.equal(link.hash.slice(0, 3), "#g=");
const graph = JSON.parse(gunzipSync(Buffer.from(link.hash.slice(3), "base64url")));
assert.deepEqual(graph.nodes.map((n) => n.type), ["mupload", "localskeleton", "moveset"]);
const [source, fit, moves] = graph.nodes;
assert.equal(source.fields.url, "https://nanoodle.com/examples/humanoid/bracken.glb");
assert.deepEqual(moves.fields, { moves: "All", take: "1", speed: "1" });
assert.deepEqual(graph.links.map(({ from, to }) => [from.node, from.port, to.node, to.port]), [
  [source.id, "model", fit.id, "mesh"],
  [fit.id, "model", moves.id, "mesh"],
]);
assert.ok(existsSync(here("examples/humanoid/bracken.webp")));
console.log("Humanoid · trained weights and local starter graph verified");

for (const play of [false, true]) {
  const page = play ? "play.html" : "index.html";
  const src = readFileSync(new URL("../" + page, import.meta.url), "utf8");
  const lift = (name) => {
    const match = new RegExp("^([ \\t]*)(?:async )?function " + name + "\\([^\\n]*\\{[\\s\\S]*?^\\1\\}", "m").exec(src);
    assert.ok(match, page + " " + name);
    return match[0];
  };
  const ctx = vm.createContext({
    _num: Number,
    STATE: null, // An isolated quote has no running player graph or wired settings.
    applyVideoQuotePricing: (_, pricing) => pricing,
    rawCatItem: async () => ({ pricing: { prompt: 2, completion: 7 } }),
    catItem: () => ({ promptUsd1M: 2, completionUsd1M: 7 }),
    effectiveModelFields: (n) => n.fields,
    effectiveModelFieldsPlay: (n) => n.fields,
    NODE_TYPES: { skeleton: { modelKind: "chat" }, localskeleton: {}, moveset: {} },
  });
  if (play) vm.runInContext(src.match(/^\s*const SETTING_MODEL_KIND = \{[\s\S]*?^  \};/m)[0], ctx);
  if (!play) {
    const tab = { id: "w1", name: "Sketch → story" };
    const memory = {
      graph, readWorkspaces: () => ({ active: tab.id, tabs: [tab] }),
      wsT: s => s, WS_INDEX_KEY: "tabs", wsSnapshotKey: () => ({}),
      writeWorkspaces: () => {}, uniqueWorkspaceName: s => s,
    };
    const name = vm.runInNewContext(lift("purposeName") + "\n(" + lift("noteFreshWorkspaceName") + ")", memory);
    name(null, true);
    assert.equal(tab.name, "Moveset");
    tab.name = "My project";
    name(null, true);
    assert.equal(tab.name, "My project");
    tab.name = "Sketch → story";
    name();
    assert.equal(tab.name, "Sketch → story");

  }
  {
    // Use the complete offline bundle first, then the older module cache.
    // Neither failure may turn into a provider request or an API key hint.
    assert.match(src, /RUNNERS\.localskeleton\(n,inp,\{[^}]*patchling:loadFitPatchling/);
    const load = lift("loadFitPatchling").replace('import("./vendor/patchling-app.js")', "loadBundle()");
    const direct = {}, packed = { generateDiff() {}, smartapply() {} };
    let loads = 0, fallbacks = 0;
    const host = {
      loadMotionPatchling: async () => { fallbacks++; return direct; },
      loadBundle: async () => { loads++; host.window.NoodlePatchling = packed; },
      window: {},
      t: (message) => message,
    };
    const loader = play ? lift("loadPatchlingPack").replace('import("./vendor/patchling/index.js")', "loadMotionPatchling()") : "";
    const fetchPatchling = vm.runInNewContext(loader + "\n(" + load + ")", host);
    assert.equal(await fetchPatchling(), packed);
    assert.equal(loads, 1);
    assert.equal(fallbacks, 0);
    if (play) {
      assert.equal(await fetchPatchling(), packed);
      assert.equal(loads, 1, "a self-contained player never imports scripts");
    }
    host.window = {};
    host.loadBundle = async () => { throw new TypeError("Failed to fetch dynamically imported module"); };
    assert.equal(await fetchPatchling(), direct);
    assert.equal(fallbacks, 1);
    host.loadMotionPatchling = host.loadBundle;
    await assert.rejects(fetchPatchling(), (error) => {
      if (play) return /Couldn’t load the repair tool/.test(error.message);
      assert.match(error.message, /Local Skeleton.+Patchling.+Reload/);
      assert.ok(inAllLanguages(error.message), "translate the offline fitter error");
      return true;
    });
  }
  const estimate = play ? "nodeUnitUsdPlay" : "nodeUnitUsd";
  vm.runInContext(
    [
      lift("chatRate"), lift("chatPromptCap"), lift("chatUnitUsd"),
      lift(estimate),
      lift("isPaidNanoType"),
      src.slice(
        src.indexOf("const CHARACTER_PACKS ="),
        src.indexOf("const STEP_NEEDS =", src.indexOf("const CHARACTER_PACKS =")),
      ),
    ].join("\n"),
    ctx,
  );
  assert.equal(ctx.isPaidNanoType("skeleton"), true);
  assert.equal(ctx.isPaidNanoType("localskeleton"), false);
  assert.equal(ctx.isPaidNanoType("moveset"), false);
  const quote = (type, prompt) => ctx[estimate]({ type, fields: { model: "fit", prompt } });
  assert.equal(await quote("skeleton", ""), (1000 * 2 + 150 * 7) / 1e6);
  assert.equal(await quote("skeleton", "Face +Z."), (1002 * 2 + 150 * 7) / 1e6);
  assert.equal(await quote("localskeleton", ""), null);
  assert.equal(await quote("moveset", ""), null);
  assert.equal(ctx.characterSelection("").size, 24);
  assert.equal(ctx.characterSelection("Walk, missing"), null);
  assert.deepEqual([...ctx.characterSelection("walk, Jump, WALK")], ["Walk", "Jump"]);
  const picks = new Map();
  assert.equal(ctx.characterSelection("All, Kick@7, Walk@3, walk@3", 1, picks).size, 24);
  assert.deepEqual([...picks], [["Kick","7"], ["Walk","3"]]);
  assert.deepEqual([...ctx.characterSelection("Kick@7, Jump, Kick", "")], ["Kick","Jump"]);
  for (const bad of ["Walk@0","Walk@1.0","Travel@2","Kick@2, kick@4","Kick @3","Kick@ 3","Kick@@3"]) {
    assert.equal(ctx.characterSelection(bad, 1), null);
  }
  assert.equal(ctx.characterSelection("All, Walk@3", "0"), null);
  // A bad saved selection must stop a workflow before a paid Skeleton fit.
  // A definite Text wire replaces the saved value, including a stale one.
  Object.assign(ctx, {
    STEP_NEEDS: {}, optNode: () => false, t: s => s,
    leftEmpty: () => false, sureText: wire => wire.value,
  });
  const check = vm.runInContext("(" + lift("missingInput") + ")", ctx);
  const problem = (fields, wires = {}, type = "moveset") => check(
    { id: "m", type, fields },
    Object.entries(wires).map(([port, value]) => ({ from: { node: "a" }, to: { node: "m", port }, value })),
    () => ({ type: "text" }),
  );
  for (const take of [-1, 9, "1.5", "bad", false, [], ["2"]]) {
    assert.ok(problem({ take }), page + " rejected take " + JSON.stringify(take));
    assert.equal(problem({ take }, { take: "2" }), "");
  }
  for (const take of [0, "0", " 8 ", 1, "", null]) assert.equal(problem({ take }), "");
  for (const fields of [{ speed: [] }, { speed: [1] }, { moves: [] }, { moves: ["Walk"] }]) {
    assert.ok(problem(fields), page + " rejected " + JSON.stringify(fields));
  }
  assert.ok(problem({ take: "2" }, { take: "-1" }));
  assert.ok(problem({ take: "-1" }, { take: null }), "blank optional Text keeps the saved take");
  assert.equal(problem({ take: "-1" }, { take: "" }), "", "blank Text clears the saved take");
  assert.ok(problem({ prompt: ["lower wrists"] }, {}, "skeleton"));
  assert.equal(problem({ prompt: "lower wrists" }, {}, "localskeleton"), "");
  for (const [name, members] of Object.entries(packs ?? {})) {
    assert.deepEqual([...ctx.characterSelection(name)], members, page + " " + name);
  }
  console.log(page + " · one Skeleton estimate, local Moveset and 24 named clips" + (packs ? " in JS catalog order" : ""));
}

// The two playable graph examples should agree, including the score that
// reaches the canvas. The Game playtest only inspects the state object.
function gamePrompt(name) {
  const url = new URL("../examples/humanoid/" + name + ".noodle-graph.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")).nodes.find((n) => n.type === "game").fields.prompt;
}
const idea = gamePrompt("goblin-game");
assert.equal(gamePrompt("generate-goblin"), idea);
assert.match(idea, /from:p\.previous,blend:Math\.min\(1,\(p\.fade\|\|0\)\/\.13\)/);
// The overview camera sits beyond the forest's fog limit. A distant
// map with the default fog renders a blank canvas in the Game inspector.
const views = [];
const map = idea.slice(idea.indexOf("ctx.drawImage", idea.indexOf('In show("map")')), idea.indexOf('In show("cast")'));
vm.runInNewContext(map, {
  ctx: { drawImage(image) { views.push(image); } },
  view: { draw: (scene) => scene },
  air: { fog: { near: 6, far: 14 } },
  land: "land",
  pod: "pod",
});
assert.equal(views[0].fog, null);
assert.equal(views[0].things.length, 4);
const text = [];
const clips = ["Idle", "Run", "Walk", "Flinch", "Jump", "Punch", "Kick"].map((name) => ({ name, seconds: 0.6, travel: [0, 0, name === "Run" ? 0.8 : 0.6] }));
const pad = vm.runInNewContext(
  [
    idea.slice(idea.indexOf("const s={"), idea.indexOf("let prev=null;")),
    idea.slice(idea.indexOf("const duration="), idea.indexOf("\nAfter drawWorld")),
    idea.match(/^function drawHUD\(\)\{[\s\S]*?^\}/m)[0],
    "({s,keys,start,update,drawHUD,speed,canvas:ctx.canvas,tests:" + idea.slice(idea.indexOf("\n[\n {name:"), idea.lastIndexOf("\n]") + 2) + "})",
  ].join("\n"),
  {
    hero: { clips, size: [1, 1.7, 1] },
    window: { addEventListener() {} },
    ctx: { canvas: { width: 960, height: 540 }, save() {}, beginPath() {}, roundRect() {}, fill() {}, restore() {}, fillText(t) { text.push(t); } },
  },
);
assert.ok(Math.abs(pad.speed("Run") - 2) < 1e-6);
assert.ok(Math.abs(pad.speed("Walk") - 1.15) < 1e-6);
pad.start();
const player = pad.s.player;
pad.keys.ArrowRight = true;
pad.update(0.05);
assert.equal(player.clip, "Run");
assert.equal(player.previous.clip, "Idle");
const time = player.previous.time;
pad.update(0.05);
assert.equal(player.previous.time, time);
pad.update(0.05);
pad.update(0.05);
assert.equal(player.previous, null);
assert.ok(Math.abs(player.x - 0.4) < 1e-6);
pad.keys.Space = true;
const steps = new Set();
const scores = new Set();
for (let frame = 0; frame < 750 && pad.s.scene === "play"; frame++) {
  pad.drawHUD();
  assert.equal(text.at(-1), "Seeds " + player.seeds + " / 3");
  scores.add(player.seeds);
  const previousX = player.x;
  pad.update(0.02);
  steps.add(player.clip);
  if (player.clip === "Punch" || player.clip === "Kick") assert.equal(player.x, previousX);
}
assert.equal(pad.s.scene, "won");
assert.deepEqual([...scores], [0, 1, 2, 3]);
assert.deepEqual([...steps], ["Run", "Punch", "Kick"]);
pad.start();
pad.drawHUD();
assert.equal(text.at(-1), "Seeds 0 / 3");
assert.equal(player.previous, null);
pad.keys.Space = false;
for (let frame = 0; frame < 80 && player.clip !== "Flinch"; frame++) pad.update(0.02);
assert.equal(player.clip, "Flinch");
pad.keys.ArrowRight = false;
for (let frame = 0; frame < 800 && pad.s.scene === "play"; frame++) pad.update(0.02);
assert.equal(pad.s.scene, "lost");
console.log("Moss Gate · stride, transitions, planted attacks, reaction, score, win, restart and timeout");

// Exercise the exact six checks sent to Game. A release advances one
// extra frame. A run can already have wrapped once by that time.
for (const test of pad.tests) {
  pad.start();
  pad.s.scene = "title";
  const state = () => structuredClone(pad.s);
  const before = state();
  function tick(held, frames = 1) {
    for (const k of Object.keys(pad.keys)) delete pad.keys[k];
    for (const k of held) pad.keys[k] = true;
    if (held.includes("Enter") && pad.s.scene !== "play") pad.start();
    for (let i = 0; i < frames && pad.s.scene === "play"; i++) pad.update(1/60);
  }
  if (typeof test.steps === "function") {
    for (let i = 0; i < 10 * test.seconds; i++) {
      const keys = test.steps(state(), i);
      if (!keys) break;
      tick(keys, 6);
    }
  } else for (const [keys, ms] of test.steps) {
    if (keys === "tap") tick([ms]);
    else tick(keys === "wait" ? [] : keys.split("+"), Math.round(ms * 0.06));
    tick([]);
  }
  assert.equal(test.check(before, state()), true, test.name);
}
// A bare canvas defaults to 300 × 150. A movement test can still
// win there while the character and touch buttons are off screen.
assert.ok(idea.includes('<canvas id="game" width="960" height="540"></canvas>'));
assert.ok(idea.includes("width:min(100vw,177.7777vh)"));
pad.canvas.width = 300;
pad.canvas.height = 150;
assert.match(pad.tests[0].check({}, pad.s), /width=960/);
console.log("Moss Gate · all six game checks");
