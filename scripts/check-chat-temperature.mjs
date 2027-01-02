#!/usr/bin/env node
// Exercise the selected site's actual editor and player against one offline
// chat catalog. Check each sender independently so a shared mistake fails too.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { editorForSite } from "./lib/editor-runtime.mjs";
import { probeSite } from "./lib/probe-site.mjs";
import { loadEngine, calls, catalog, recordingFetch } from "./play-engine.mjs";

const site = probeSite();
const { editorSource, editorVM } = editorForSite(site);
const read = path => readFileSync(join(site, path), "utf8");
const declared = (temperature, extra) => ({
  status: "declared", scope: "automatic_routes", supported_parameters: ["temperature"],
  constraints: { temperature }, ...extra,
});
const cap = declared({ maximum: 1 });
const locked = "openai/gpt-5-mini", carbon = "google/gemini-4-carbon";
const ignored = {
  absent: undefined, partial: { ...cap, status: "partial" }, unknown: { ...cap, status: "unknown" },
  provider: { ...cap, scope: "provider" }, routeOnly: { ...cap, constraints: {}, providers: [cap] },
  omitted: { ...cap, supported_parameters: ["top_p"] }, invalid: { ...cap, supported_parameters: ["temperature", 1] },
  empty: declared({}), array: declared([]), reversed: declared({ minimum: 1.2, maximum: 1 }),
  low: declared({ minimum: -1, maximum: 1 }), high: declared({ minimum: 1, maximum: 3 }),
  null: declared({ minimum: null, maximum: 1 }), string: declared({ maximum: "1" }), boolean: declared({ maximum: true }),
};
catalog.chat = Object.entries({
  limited: cap, full: declared({ minimum: 0, maximum: 2 }), floor: declared({ minimum: 1.1 }),
  fraction: declared({ minimum: 0.25, maximum: 0.75 }), fixed: declared({ minimum: 0, maximum: 0 }),
  [locked]: cap, [carbon]: cap, ...ignored,
}).map(([id, sampling_parameters]) => ({
  id, sampling_parameters, capabilities: { reasoning: true }, reasoning_efforts: ["low", "medium"],
  temperatureRange: { min: 0, max: 0.25 }, // a raw row cannot supply a normalized field
}));

// Watch inputs to the real SDK too. A newer SDK could mask a regression
// in what the site forwards to an older cached copy.
let delegated;
function engine(source) {
  const window = {};
  vm.runInNewContext(source, { window, fetch: recordingFetch, URL, TextEncoder, TextDecoder, atob, btoa, performance, AbortController, setTimeout, clearTimeout });
  const e = window.NanoodleEngine;
  return { ...e, RUNNERS: { ...e.RUNNERS, llm(n, ...args) {
    delegated = { ...n.fields };
    return e.RUNNERS.llm(n, ...args);
  } } };
}
const vendor = engine(read("vendor/njs-engine.js"));
const embedded = engine(read("play.html").match(/<script id="njs-engine"[^>]*>([\s\S]*?)<\/script>/)[1]);
const graph = { nodes: [], links: [] };
const catalogs = { chat: [] };
const globals = {
  graph, byId: id => graph.nodes.find(n => n.id === id), catalogs,
  NODE_TYPES: { llm: { modelKind: "chat", inputs: [] } }, VIDEO_EXTRA_PORTS: {},
  modelDrifted: () => false, optNode: () => false, collectImageInputs: () => [],
  dimDefs: () => [], applyDimFields() {}, dropOldImageOpts() {},
  t: String, esc: String, translateTree() {}, optsHTML: () => "",
  window: { NanoodleEngine: vendor }, njsOn: () => true, njsCatalogs: async () => catalog,
  pendingMediaJobs: () => ({ video: new Map(), audio: new Map() }), assertRunCredential() {},
  getKey: () => "fixture", withLocale: x => x, runSignal() {}, authHeaders: () => ({}), accrue() {}, setNodeProgress() {},
  fetch: recordingFetch, contentFetchForEngine: recordingFetch,
};
const constants = ["TEMP_LOCKED", "tempLocked", "REASONING_EFFORTS_FALLBACK", "DIM_NODES", "VIDEO_OPT_NODES",
  "NJS_TYPES", "catItem", "NANOGPT", "CHAT_ENDPOINT"].map(key =>
  editorSource.match(new RegExp("^const " + key + " += .*", "m"))[0]).join("\n");
const run = editorSource.slice(editorSource.indexOf("const NODE_TYPES = {"))
  .match(/\n  llm: \{[\s\S]*?(async run\(n, inp, ctx\)\{[\s\S]*?\n    \})/)[1];
const chat = editorSource.match(/  async genChat\(messages, model, opts\)\{[\s\S]*?\n  \},/)[0];
const editor = editorVM([
  "chatRate", "chatPromptCap", "chatUnitUsd", "normChat", "catalogEntry",
  "refreshLlmOpts", "reasoningEffortOpts", "pickReasoningEffort", "settingKit", "fitLlmFields", "fitModelFields",
  "quietWire", "wiredFieldValue", "wiredSettings", "withKnownSettings", "effectiveModelFields",
  "modelSupportsImages", "modelSupportsAudio", "modelSupportsVideo", "llmOpts", "njsRunFor", "njsCtx", "fitForLibrary",
], globals, [
  constants, editorSource.match(/^const mdl = [\s\S]*?return n\.fields\.model; \};/m)[0],
  read("scripts/lib/wired-settings.js"), "const CATALOG = { chat: { norm:normChat } };",
  "globalThis.send = n => ({" + run + "}).run(n, {}, {" + chat + "});",
].join("\n"));

function workflow(model, temperature, wires = {}) {
  const fields = { model, temperature, prompt: "Hello", maxTokens: "123", reasoningEffort: "medium" };
  const nodes = [{ id: "ask", type: "llm", fields }], links = [];
  for (const [port, text] of Object.entries(wires)) {
    nodes.unshift({ id: port, type: "text", fields: { text } });
    links.push({ id: "wire-" + port, from: { node: port, port: "text" }, to: { node: "ask", port } });
  }
  return { v: 1, nodes, links };
}

function slider(n) {
  const box = { querySelectorAll: () => [] };
  n.el = { querySelector: () => box };
  editor.refreshLlmOpts(n);
  const input = box.innerHTML.match(/<input [^>]*data-lf="temperature"[^>]*>/)?.[0];
  if (!input) return null;
  return ["min", "max", "value", "step"].map(key => input.match(new RegExp(key + '="([^"]+)"'))[1]);
}
const card = workflow("limited", "1.8").nodes[0];
assert.deepEqual(slider(card), ["0", "2", "1.8", "0.1"], "editor before catalog arrives");
catalogs.chat = catalog.chat.map(m => editor.catalogEntry("chat", m));
assert.deepEqual(slider(card), ["0", "1", "1", "0.1"], "editor after catalog arrives");
for (const [model, expected] of [["fraction", ["0.25", "0.75", "0.75", "any"]], ["full", ["0", "2", "1.8", "0.1"]]]) {
  card.fields.model = model;
  assert.deepEqual(slider(card), expected, "editor switch to " + model);
  assert.equal(card.fields.temperature, "1.8");
}
Object.assign(graph, workflow("full", "1.8", { model: " limited " }));
assert.deepEqual(slider(graph.nodes.at(-1)), ["0", "1", "1", "0.1"], "editor wired model");
Object.assign(graph, workflow(locked, "1.8"));
assert.equal(slider(graph.nodes[0]), null);

const cases = [
  // Typed model, saved value, expected request, wires.
  ["limited", 1.8, 1], ["limited", 0, 0], ["limited", -1, 0], ["limited", "bad", 0.8],
  ["full", "1.8", 1, { model: " limited " }], ["limited", "1.8", 1.8, { model: "full" }],
  ["full", 0.2, 1, { temperature: "1.8", model: "limited" }], ["limited", 1.8, 0, { temperature: "0" }],
  ["fraction", "", 0.75], ["fraction", " ", 0.75], ["fraction", 0.7, 0.25, { temperature: "-2" }],
  ["fixed", 1, 0], ["floor", undefined, 1.1], ["floor", 5, 2],
  ["absent", 5, 5], ["absent", 1, 2, { temperature: "5" }],
  ["limited", 1.8, 0.8, { model: locked }], [locked, 1.8, 1.8], [carbon, 1.8, undefined],
  ...Object.keys(ignored).map(id => [id, 1.8, 1.8]),
];

for (const library of [false, true]) {
  let sandbox;
  const app = loadEngine(ctx => {
    sandbox = ctx;
    ctx.URLSearchParams = URLSearchParams;
    ctx.NanoodleEngine = embedded;
    ctx.localStorage.getItem = key => key === "ngpt_key" ? "fixture" : key === "njs_engine" ? String(+library) : null;
  }, { site, prepareRuntime: code => code.replace("return { mount, runGraph,",
    "return { showTemp(graph){ STATE = {graph, settings:deriveSettings(graph)}; refreshTempRows(); }, mount, runGraph,") });
  for (const [typed, saved, want, wires] of cases) {
    const model = wires?.model?.trim() ?? typed;
    for (const surface of ["editor", "player"]) {
      const label = [surface, library ? "SDK" : "built-in", typed, saved, JSON.stringify(wires)].join(" ");
      calls.length = 0;
      delegated = null;
      Object.assign(graph, workflow(typed, saved, wires));
      const node = graph.nodes.at(-1);
      if (surface === "editor") {
        const rn = { ...node, fields: editor.effectiveModelFields(node) };
        if (library) await editor.njsRunFor("llm", rn, {}, node)();
        else await globals.send(rn);
      } else {
        await app.runGraph(app.materialize(graph));
      }
      const bodies = calls.filter(c => c.body).map(c => c.body);
      assert.equal(bodies.length, 1, label);
      assert.equal(!!delegated, library, label);
      assert.equal(bodies[0].model, model, label);
      assert.equal(bodies[0].temperature, want, label);
      assert.equal(bodies[0].max_tokens, 123, label);
      if (model !== carbon) assert.equal(bodies[0].reasoning_effort, "medium", label);
      if (library && model === "limited") assert.equal(+delegated.temperature, want, label + " before SDK");
      assert.equal(node.fields.temperature, saved, label + " leaves saved temperature alone");
    }
  }

  // Use the player form's real setting definitions and asynchronous refresh.
  const row = {}, input = { closest: () => row };
  sandbox.document = { getElementById: () => input };
  const g = app.materialize(workflow("full", "1.8", { model: " limited " }));
  for (const [model, expected] of [[" limited ", [0, 1, 1, "0.1"]], ["fraction", [0.25, 0.75, 0.75, "any"]],
    [locked, null], ["full", [0, 2, 1.8, "0.1"]]]) {
    g.byId("model").fields.text = model;
    app.showTemp(g);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(row.hidden ? null : [+input.min, +input.max, +input.value, input.step], expected, "player switch to " + model);
    assert.equal(g.byId("ask").fields.temperature, "1.8");
  }
}
// The editor and SDK can load their catalogs independently. Match the
// SDK's final model when available. Keep the card's limits on a fetch miss.
for (const [chat, want] of [
  [[], 1],
  [[{ id: "limited", sampling_parameters: declared({ maximum: 0.75 }) }], 0.75],
  [[{ id: "limited", sampling_parameters: ignored.partial }], 1.8],
]) {
  const node = workflow("limited", 1.8).nodes[0];
  globals.njsCatalogs = async () => ({ ...catalog, chat });
  calls.length = 0;
  await editor.njsRunFor("llm", node, {}, node)();
  assert.equal(+delegated.temperature, want, "editor uses latest raw row before delegating");
  assert.deepEqual(calls.map(c => c.body?.temperature), [want]);
  assert.equal(node.fields.temperature, 1.8);
}
console.log("ok chat temperature controls and " + (4 * cases.length + 3) + " offline sends across editor, player and SDK delegation");
