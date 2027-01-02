#!/usr/bin/env node
// Run the site's actual preflights with an unrelated writer. Nothing is trained:
// the editor stops before scheduling and the player has recording runners only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { editorForSite } from "./lib/editor-runtime.mjs";
import { probeSite } from "./lib/probe-site.mjs";
import { calls, catalog, loadEngine } from "./play-engine.mjs";

const site = probeSite();
const read = path => readFileSync(join(site, path), "utf8");
const { editorVM, editorSource } = editorForSite(site);
function engine(code, filename) {
  const window = {};
  vm.runInNewContext(code, { window, URL, TextEncoder, TextDecoder, structuredClone, crypto,
    AbortController, AbortSignal, setTimeout, clearTimeout, atob, btoa, performance }, { filename });
  assert.equal(typeof window.NanoodleEngine?.checkTrainedInputs, "function", filename + " cannot check saved networks");
  return window.NanoodleEngine;
}
const vendor = engine(read("vendor/njs-engine.js"), "vendor/njs-engine.js");
const embedded = engine(read("play.html").match(/<script id="njs-engine"[^>]*>([\s\S]*?)<\/script>/)[1], "play.html#njs-engine");
const model = "mock/chat", inputs = [];
catalog.chat = [{ id: model, capabilities: {}, pricing: { prompt: 1, completion: 1 } }];
embedded.RUNNERS.trainnet = embedded.RUNNERS.game = async (n, inp) => {
  inputs.push([n.id, inp]);
  throw new Error("Stopped before training or making a game");
};
const app = loadEngine(ctx => Object.assign(ctx, {
  NanoodleEngine: embedded, AbortController, AbortSignal, URLSearchParams, structuredClone,
}), { site });

const graph = {}, byId = id => graph.nodes.find(n => n.id === id);
const constants = ["TRAINED_PORT_RE", "optNode"].map(name => editorSource.match(new RegExp("^const " + name + " = .+$", "m"))[0]).join("\n");
const scheduled = new Error("Stopped before scheduling");
const editor = editorVM(["runGroup", "malformedNodeRecordError", "ancestors", "declaresWireInput", "writtenText", "sureText",
  "plannedTrainedInputs", "trainedInputProblem"], {
  graph, byId, t: String, NODE_TYPES: { game: { inputs: [] } },
  CTX: {}, seedRuns: new Set(), seedCtl: new Map(), liveAborts: new Set(), AbortController, runAbort: null,
  invalidWireMessage: () => "", unconditionalInputConflict: () => "", pendingVideoPort: () => false,
  leftEmpty: () => false, refusedWire: () => "", plannedModel: n => n, lockRunIds() {}, unlockRunIds() {}, updateRunButtons() {},
  setStatus(n, status, message) { if (status === "error") n.error = message; },
  loadNjsEngine: async () => vendor, getKey: () => "fixture", topoOrder() { throw scheduled; },
}, constants);
assert.equal(editor.declaresWireInput({ type: "game" }, "trained20"), true, "imported slot should still be addressable");

// A small saved network with zero weights. A game needs the weights, while an edit also needs source.
const zero = size => Buffer.alloc(size).toString("base64");
const layer = (size, bytes) => ({ data: zero(size), scale: zero(bytes), bias: zero(bytes) });
const network = {
  nanoodle: "trained-network", version: 1, title: "Tide", summary: "One floor tile", use: "Draw a path",
  values: ["height"], colors: ["#124", "#fda"], frames: 1, seconds: 1, loop: false, size: 32, wrap: [false, false],
  smooth: true, traits: [{ name: "lift", about: "An amount" }], widths: [4, 4, 4, 4], code: 4, rows: 8,
  layers: [layer(256, 256), layer(144, 16), layer(144, 16), layer(144, 16), layer(36, 4)],
  particles: { data: zero(32), scale: zero(32) }, known: zero(8),
};
const weights = JSON.stringify(network), saved = JSON.stringify({ ...network, source: "fixture" });
const page = ports => vendor.gamePage("<!doctype html><body>Game</body>", {
  networks: Object.fromEntries(ports.map(port => [port, saved])),
});
const full = page(["trained", "trained2", "trained3", "trained4"]);
const gaps = page(["trained", "trained2", "trained5", "trained20"]);
const malformed = /not a network from Train Network/, limit = /A game takes at most 4 trained networks\./;
let count = 0;
async function check(port, { text = saved, game, pageWire, extra = [], training, pending, skip, gated, pendingPage } = {}, reason) {
  const type = port === "network" ? "trainnet" : "game";
  const data = { v: 1, nodes: [
    { id: "writer", type: "llm", fields: { model, prompt: "Unrelated" } },
    { id: "source", type: training ? "trainnet" : "text", fields: training
      ? { model, prompt: "Test", ...(training === "skip" && { onError: "skip" }) } : { text, optional: true } },
    { id: "target", type, fields: { model, prompt: "Test", ...(game && { game }), ...(skip && { onError: "skip" }) } },
  ], links: [] };
  const wire = (node, output, input, target = "target") => data.links.push({
    id: "l" + data.links.length, from: { node, port: output }, to: { node: target, port: input },
  });
  for (const input of [port, ...extra]) wire("source", training ? "network" : "text", input);
  if (pending) wire("writer", "text", "text", "source");
  if (gated) wire("writer", "text", "runIf");
  if (pageWire !== undefined) {
    data.nodes.push({ id: "page", type: "text", fields: { text: pageWire, optional: true } });
    if (pendingPage) wire("writer", "text", "text", "page");
    wire("page", "text", "game");
  }
  Object.assign(graph, structuredClone(data));
  const run = editor.runGroup(["writer", "target"]);
  calls.length = inputs.length = 0;
  const play = () => app.runGraph(app.materialize(data));
  if (reason) {
    await run;
    assert.match(byId("target").error, reason);
    assert.match(byId("writer").error, reason, "editor scheduled an unrelated writer");
    await assert.rejects(play(), reason);
    assert.equal(calls.filter(c => c.body).length, 0, "player sent a request before checking the network");
    assert.equal(inputs.length, 0);
  } else {
    await assert.rejects(run, e => e === scheduled);
    await play();
    assert.equal(calls.filter(c => /\/chat\/completions/.test(c.url)).length, 1);
    assert.equal(inputs[0]?.[0], training ? "source" : "target");
    if (text && !pending && !training) assert.equal(inputs[0][1][port], text, "player lost the network on " + port);
  }
  count++;
}

for (const text of ["bad", "   ", JSON.stringify({ ...network, rows: 1 })]) {
  await check("trained2", { text }, malformed);
  await check("network", { text }, malformed);
}
await check("network", { text: weights }, malformed);
await check("network");
await check("trained", { text: weights });
await check("trained5", { game: full }, limit);
await check("trained3", { game: gaps }, limit);
await check("trained3", { game: gaps, training: true }, limit);
await check("trained5", { extra: ["trained", "trained2", "trained3", "trained4"] }, limit);
await check("trained3", { pageWire: "data:text/html;base64," + Buffer.from(gaps).toString("base64") }, limit);
await check("trained3", { game: gaps, pageWire: "" }, limit);
await check("trained3", { game: gaps, pageWire: full });
await check("trained20", { game: gaps });
await check("trained2", { game: full });
await check("trained3", { game: gaps, text: "" });
await check("trained3", { game: gaps, skip: true });
await check("trained3", { game: gaps, training: "skip" });
await check("trained3", { game: gaps, gated: true });
await check("trained3", { game: gaps, pageWire: "", pendingPage: true });
await check("trained", { text: "stale", pending: true });
await check("network", { text: "stale", pending: true });
console.log("✓ trained networks: " + count + " editor and player preflights, no training or inference");
