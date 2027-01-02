#!/usr/bin/env node
// Offline browser checks. Evaluate the selected site's real quote paths and
// both bundles. The only chat response is an in-memory Program fixture.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { editorForSite } from "./lib/editor-runtime.mjs";
import { probeSite } from "./lib/probe-site.mjs";
import { calls, catalog, loadEngine, recordingFetch } from "./play-engine.mjs";

const site = probeSite();
const read = path => readFileSync(join(site, path), "utf8");
const { editorVM, editorSource } = editorForSite(site);
const model = "google/gemini-4-helium";
catalog.chat = [{ id: model, capabilities: { vision: true, reasoning: true },
  reasoning_efforts: ["low", "medium", "high"], pricing: { prompt: 3, completion: 15 } }];
catalog.image = [{ id: "image", supported_parameters: { max_output_images: 6 } },
  { id: "fixed", supported_parameters: { fixed_image_count: 4, max_output_images: 4 } },
  { id: "layers", supported_parameters: { max_output_images: 6 } }];
const board = {
  format: "nanoodle-circuit/1", status: "passed", board: {}, code: "x",
  parts: [{ ref: "U1", what: "Seeed Studio XIAO RP2040", plugsInto: ["J1"] },
    { ref: "J1", what: "socket" }, { ref: "D1", what: "LED" }],
  nets: [{ name: "LAMP", pins: ["J1.D0", "D1.cathode"] }],
};
const reply = "```python\nimport board\nprint('hello')\n```";
const pasted = /What that text says of its checks was believed and not checked again/;
function engine(code, filename) {
  const window = {};
  vm.runInNewContext(code, { window, URL, TextEncoder, TextDecoder, structuredClone, crypto,
    AbortController, AbortSignal, setTimeout, clearTimeout, atob, btoa, performance }, { filename });
  assert.equal(typeof window.NanoodleEngine?.checkCircuitInput, "function", filename + " cannot check a pasted circuit");
  return window.NanoodleEngine;
}
const vendor = engine(read("vendor/njs-engine.js"), "vendor/njs-engine.js");
const embedded = engine(read("play.html").match(/<script id="njs-engine"[^>]*>([\s\S]*?)<\/script>/)[1], "play.html#njs-engine");
const app = loadEngine(ctx => {
  Object.assign(ctx, { NanoodleEngine: embedded, AbortController, AbortSignal, URLSearchParams, structuredClone });
  ctx.fetch = async (url, options) => {
    const response = await recordingFetch(url, options);
    if (/\/chat\/completions/.test(url)) {
      response.json = async () => ({ choices: [{ message: { content: reply } }] });
      response.text = async () => JSON.stringify(await response.json());
    }
    return response;
  };
}, { site, prepareRuntime: code => code.replace("return { mount, runGraph,", "return { mount, runGraph," +
  "async quote(graph){STATE={graph}; const n=graph.byId('v'); return [await nodeUnitUsdPlay(n), await nodeUnitUsdPlay({...n,most:true})];},") });

const graph = { nodes: [], links: [] }, byId = id => graph.nodes.find(n => n.id === id);
const catalogs = { image: catalog.image.map(({ id, supported_parameters: p }) =>
  ({ id, fixedCount: p.fixed_image_count, maxOut: p.max_output_images })) };
const constants = ["catItem", "optNode", "HARDWARE_ROUNDS", "PICTURE_STEP", "COUNT_SETTINGS", "splitsLayers", "EDIT_IMG_RE", "NJS_TYPES"]
  .map(name => editorSource.match(new RegExp("^const " + name + " = .+$", "m"))[0]).join("\n");
const editorCalls = [];
const editor = editorVM(["nodeUnitUsd", "effectiveModelFields", "wiredFieldValue", "normChat", "chatUnitUsd", "chatRate",
  "chatPromptCap", "picturesAsked", "writtenText", "sureText", "hardwareGraphTokens", "hardwarePictureCount", "hardwareTokens",
  "hardwareBoardProblem", "hardwareError", "boardSource", "runGameNode", "njsRunFor",
  "runGroup", "malformedNodeRecordError", "ancestors"], {
  graph, byId, catalogs, t: String, EST: {}, NODE_TYPES: Object.fromEntries(["circuit", "case", "program"].map(type => [type, { modelKind: "chat" }])),
  CTX: {}, seedRuns: new Set(), seedCtl: new Map(), liveAborts: new Set(), AbortController, runAbort: null,
  invalidWireMessage: () => "", unconditionalInputConflict: () => "", pendingVideoPort: () => false,
  leftEmpty: () => false, refusedWire: () => "", plannedModel: n => n, lockRunIds() {}, unlockRunIds() {}, updateRunButtons() {},
  setStatus(n, status, message) { if (status === "error") n.error = message; },
  window: { NanoodleEngine: vendor }, loadNjsEngine: async () => vendor, njsCatalogs: async () => catalog,
  njsOn: () => true, getKey: () => "fixture", pendingMediaJobs: () => ({ video: new Map(), audio: new Map() }),
  njsCtx: () => ({ runNode: fn => fn(), chat: async (_messages, _model, opts) => { editorCalls.push(opts); return reply; } }),
  mdl: n => n.fields.model, VIDEO_EXTRA_PORTS: {}, fitForLibrary() {}, dimDefs: () => [], applyDimFields() {}, assertRunCredential() {},
}, constants);
catalogs.chat = catalog.chat.map(editor.normChat);

function workflow(type, { fields, wires, pictures, via = "images", other = false } = {}) {
  const nodes = [], links = [];
  const add = (id, type, fields) => nodes.push({ id, type, fields, x: 0, y: 0 });
  const wire = (node, port, to) => links.push({ id: "l" + links.length, from: { node, port }, to: { node: "v", port: to } });
  const inputs = { ...(type !== "circuit" && { circuit: JSON.stringify(board) }), ...wires };
  for (const [port, text] of Object.entries(inputs)) {
    add("src-" + port, "text", { text });
    wire("src-" + port, "text", port);
  }
  if (pictures) {
    add("pics", "image", { model: "image", prompt: "reference", variations: 4, ...pictures });
    wire("pics", via, "image");
  }
  add("v", type, { model, prompt: "write a test", ...fields });
  if (other) add("other", "llm", { model, prompt: "unrelated" });
  return { v: 1, nodes, links };
}

// Expected USD values are independent of either page. A reference adds 1100 input
// tokens to the plan, first design/change and each comparison, or to each Program request.
let quotes = 0;
async function quote(type, options, usual, most) {
  const data = workflow(type, options);
  Object.assign(graph, data);
  const n = byId("v");
  const results = { editor: [editor.nodeUnitUsd(n), editor.nodeUnitUsd({ ...n, most: true })],
    player: Array.from(await app.quote(app.materialize(data))) };
  for (const [surface, result] of Object.entries(results))
    assert.deepEqual(result, [usual, most], surface + " " + type + " " + JSON.stringify(options));
  quotes++;
}
for (const type of ["circuit", "case", "program"]) {
  const program = type === "program";
  const base = program ? [.0852, .366] : [.3279, .6849];
  for (const pictures of [{}, { model: "fixed", variations: 2 }])
    await quote(type, { pictures }, ...(program ? [.0951, .4155] : [.3675, .7443]));
  await quote(type, { pictures: { model: "layers" } }, ...(program ? [.4086, 1.983] : [1.6215, 2.6253]));
  await quote(type, { pictures: {}, via: "image" }, ...base);
  await quote(type, { fields: { rounds: "bad", reasoningEffort: "  " } }, ...base);
  await quote(type, { fields: { rounds: "4" }, wires: { rounds: "0" } }, ...(program ? [.0852, .0852] : [.1929, .1929]));
  await quote(type, { fields: { reasoningEffort: "low" }, wires: { reasoningEffort: "high" } },
    ...(program ? [.2352, .876] : [1.3404, 2.5974]));
}
await quote("circuit", { fields: { rounds: "0" }, wires: { circuit: " " } }, .1929, .1929);
await quote("circuit", { fields: { rounds: "0" }, wires: { circuit: JSON.stringify(board) }, pictures: { variations: 2 } }, .1653, .1653);

const failed = JSON.stringify({ ...board, status: "failed", failed: ["routing"] });
for (const [circuit, reason] of [["not a circuit", /not a circuit/], [failed, /not finished/],
  [JSON.stringify({ ...board, failed: ["routing"] }), /not finished/],
  [JSON.stringify({ ...board, nets: [] }), /no module/]]) {
  const data = workflow("program", { wires: { circuit }, other: true });
  Object.assign(graph, data);
  await editor.runGroup(["v", "other"]);
  assert.match(byId("v").error, reason);
  assert.match(byId("other").error, reason, "the editor must stop the unrelated request before it runs");
  calls.length = 0;
  await assert.rejects(app.runGraph(app.materialize(data)), reason);
  assert.equal(calls.filter(c => c.body).length, 0, "another step spent money before the board was checked");
}
for (const type of ["case", "circuit"]) {
  Object.assign(graph, workflow(type, { wires: { circuit: failed } }));
  const problem = editor.hardwareBoardProblem(byId("v"), graph.links, byId, vendor);
  if (type === "case") assert.match(problem, /not finished/);
  else assert.equal(problem, "", "a Circuit can repair a failed board");
}
const program = workflow("program", { fields: { rounds: "0", reasoningEffort: "low" }, wires: { reasoningEffort: "high" } });
calls.length = 0;
const playerGraph = app.materialize(program);
await app.runGraph(playerGraph);
assert.match(playerGraph.byId("v").out?.report, pasted);
assert.deepEqual(calls.filter(c => /\/chat\/completions/.test(c.url)).map(c => c.body.reasoning_effort), ["high"]);
for (const from of ["text", "circuit"]) for (const delegated of [false, true]) {
  Object.assign(graph, workflow("program", { fields: { rounds: "0" } }));
  byId("src-circuit").type = from;
  graph.links[0].from.port = from === "text" ? "text" : "circuit";
  const n = byId("v"), inp = { circuit: JSON.stringify(board) };
  editor.boardSource(n, inp, graph.links, byId);
  editorCalls.length = 0;
  const result = delegated ? await editor.njsRunFor(n.type, n, inp, n)(graph.links) : await editor.runGameNode(n, inp, {});
  assert.equal(editorCalls.length, 1);
  assert.equal(pasted.test(result.report), from === "text", "editor board source, delegated=" + delegated);
}
console.log("✓ Hardware — " + quotes + " editor and player quotes, early board checks and Program disclosures");
