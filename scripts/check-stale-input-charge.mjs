#!/usr/bin/env node
// When an upstream node FAILS mid-run, its previous output is stale — a downstream node must NOT
// execute on it (that would charge real money for a doomed/outdated input and show a "done" child
// under an "error" parent). The editor's runGroup poisons dependents: a failed (or cyclic) node
// taints its whole downstream subtree, which is shown "skipped" and never run. This extracts the
// REAL runGroup() from index.html and drives it with stubbed leaf helpers + spy run()s, asserting
// the downstream paid call never fires on failure — and still fires normally on success.
// Offline node:vm, same extraction technique as check-quickadd.mjs. No network, no API spend.
import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { runRules, videoRules } from "./lib/editor-vm.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = readFileSync(join(ROOT, "index.html"), "utf8");

function extractAsyncFn(src, name) {
  const start = src.indexOf("async function " + name + "(");
  if (start === -1) throw new Error(`async function ${name}() not found in index.html`);
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error(`could not brace-match ${name}()`);
}
function extractFn(src, name) {
  const start = src.indexOf("function " + name + "(");
  if (start === -1) throw new Error(`function ${name}() not found in index.html`);
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error(`could not brace-match ${name}()`);
}
const runGroupSrc = ["quietWire", "modelVideoPort", "pendingVideoPort", "videoExtraPorts", "withVideoJob", "missingVideoInput", "voiceSampleProblem", "refusedWire", "cardProblem", "stepProblem", "takesNoPrompt", "misplacedModel", "passesFilter", "missingModel3dFile", "plannedModel", "wiredFieldValue", "effectiveModelFields", "withEffectiveModel"]
  .map(name => extractFn(SRC, name)).join("\n") + "\n" + videoRules + runRules + "\n" + extractAsyncFn(SRC, "runGroup");
const malformedNodeRecordErrorSrc = extractFn(SRC, "malformedNodeRecordError");
const declaresWireOutputSrc = extractFn(SRC, "declaresWireOutput");
const declaresWireInputSrc = extractFn(SRC, "declaresWireInput");
const invalidWireMessageSrc = extractFn(SRC, "invalidWireMessage");
const inputConflictSrc = ["stillRenderMessage", "competingInputMessage", "guaranteedWireOutput", "unconditionalInputConflict"]
  .map(name => extractFn(SRC, name)).join("\n");
const wireInputFieldsSrc = SRC.match(/^const WIRE_INPUT_FIELDS = \{[\s\S]*?^};/m)[0];
const isPaidNanoTypeSrc = extractFn(SRC, "isPaidNanoType");
const assertRunCredentialSrc = extractFn(SRC, "assertRunCredential");
const paidOutputCredentialsSrc = SRC.match(/^const paidOutputCredentials = new WeakMap\(\);/m)[0];
const ancestorsSrc = extractFn(SRC, "ancestors");
const topoOrderSrc = extractFn(SRC, "topoOrder");
const groupBusySrc = extractFn(SRC, "groupBusy");
const playBusySrc = extractFn(SRC, "playBusy");
const updateRunButtonsSrc = extractFn(SRC, "updateRunButtons");
const dropWorkHolderSrc = extractFn(SRC, "dropWorkHolder");
const stopSeedRunSrc = extractFn(SRC, "stopSeedRun");
const isInputKindSrc = extractFn(SRC, "isInputKind");
const INPUT_KINDSSrc = (() => {
  const m = SRC.match(/const\s+INPUT_KINDS\s*=\s*\{[^}]*\}/);
  if (!m) throw new Error("const INPUT_KINDS not found in index.html");
  return m[0] + ";";
})();

const elStub = () => {
  const run = { disabled: false, textContent: "▶", title: "", classList: { toggle() {} }, setAttribute() {} };
  return {
    dataset: {},
    querySelector: (sel) => {
      if (typeof sel === "string" && sel.includes("data-act=run")) return run;
      return { classList: { add() {} }, set innerHTML(_v) {} };
    },
    _run: run,
  };
};

// Build a linear chain of `len` nodes (n0 -> n1 -> ... wired image->image). n0's run is a spy that
// optionally throws; every node records run-count + would-be paid call. order/ancestors cover all.
function makeWorld(len, failFirst) {
  const nodes = {}, ids = [];
  for (let i = 0; i < len; i++) {
    const id = "n" + i; ids.push(id);
    nodes[id] = { id, type: i === 0 ? "img" : "edit", fields: { prompt: "brighter" }, out: i === 0 ? { image: "STALE_PRIOR_RUN" } : {}, el: elStub() };
  }
  const runs = {}, paid = [];
  const NODE_TYPES = {
    img: { inputs: [], async run(n) { runs[n.id] = (runs[n.id] || 0) + 1; if (failFirst) throw new Error("nano-gpt 500 — transient"); return { image: "FRESH_" + n.id }; } },
    edit: { inputs: [{ name: "image", type: "image" }], async run(n, inp) {
      runs[n.id] = (runs[n.id] || 0) + 1;
      if (!inp.image) throw new Error("no image input");
      paid.push(n.id + "<=" + inp.image);   // a real genImage charge would happen here
      return { image: "EDITED_" + n.id };
    } },
  };
  const links = ids.slice(1).map((id, i) => ({ id: "l" + i, from: { node: ids[i], port: "image" }, to: { node: id, port: "image" } }));
  return { nodes, ids, runs, paid, NODE_TYPES, links };
}

function bindWorld(world, opts = {}) {
  const runningNodes = world.runningNodes || new Set();
  const seedRuns = world.seedRuns || new Set();
  const seedCtl = world.seedCtl || new Map();
  const nodeWork = world.nodeWork || new Map();
  const runLockCount = world.runLockCount || new Map();
  const liveAborts = world.liveAborts || new Set();
  world.runningNodes = runningNodes;
  world.seedRuns = seedRuns;
  world.seedCtl = seedCtl;
  world.nodeWork = nodeWork;
  world.runLockCount = runLockCount;
  world.liveAborts = liveAborts;
  const ctx = {
    ensureAuth: () => true, optNode: (n) => n.fields?.optional === true, modelDrifted: () => false,
    getKey: () => (opts.signedOut ? null : "k"),          // signed out → runGroup must fall back to DEMO_CTX
    DEMO_CTX: { demo: true },
    openDemoPop: (mode) => { world.demoPopOpened = true; world.demoPopMode = mode; },
    markDemoResult: (n) => { (world.demoBadged ||= []).push(n.id); },
    setNodeProgress: () => {},
    demoRunLabel: () => "loading sample…",
    // demoMode is the single free-sample chokepoint: exact starter, same-shape field edit, or wall.
    demoMode: () => (opts.customGraph ? null : (opts.shapeEdit ? "shape" : "exact")),
    demoStarterSig: "STARTER",
    appHandoffSig: () => (opts.customGraph ? "OTHER" : "STARTER"),
    componentOf: (id) => {
      const seen = new Set([id]), stack = [id];
      while (stack.length) {
        const n = stack.pop();
        for (const l of world.links) {
          if (l.from.node === n && !seen.has(l.to.node)) { seen.add(l.to.node); stack.push(l.to.node); }
          if (l.to.node === n && !seen.has(l.from.node)) { seen.add(l.from.node); stack.push(l.from.node); }
        }
      }
      return seen;
    },
    runningNodes, seedRuns, seedCtl, nodeWork, runLockCount, liveAborts,
    lockRunIds: (ids) => { for (const id of ids) { runningNodes.add(id); runLockCount.set(id, (runLockCount.get(id) || 0) + 1); } },
    unlockRunIds: (ids) => {
      for (const id of ids) {
        const n = (runLockCount.get(id) || 1) - 1;
        if (n <= 0) { runLockCount.delete(id); runningNodes.delete(id); }
        else runLockCount.set(id, n);
      }
    },
    runAbort: null, AbortController, LATE_FILES: new WeakMap(),
    t: (s) => s,
    $: (id) => {
      world.dom = world.dom || {};
      if (!world.dom[id]) {
        world.dom[id] = {
          hidden: false, textContent: "", title: "", disabled: false,
          classList: { toggle() {}, add() {}, remove() {} },
        };
      }
      return world.dom[id];
    },
    paintRunLive: () => {}, currentResult: () => false, stoppedSeeds: new Set(),
    refreshRunEstimate: () => {},
    flash: () => {},
    setStatus: (n, s, message) => { n.el.dataset.status = s; n._st = s; n._message = message; },
    setStopped: (n) => { n.el.dataset.status = "idle"; n._st = "stopped"; },
    setSkipped: (n) => { n.el.dataset.status = "skip"; n._st = "skip"; },
    byId: (id) => world.nodes[id],
    NODE_TYPES: Object.fromEntries(Object.entries(world.NODE_TYPES).map(([type, spec]) =>
      [type, { outputs: [{ name: "image", type: "image" }], ...spec }])),
    AUDIO_PARAMS: {},
    graph: { links: world.links, nodes: Object.values(world.nodes) },
    catalogs: {}, catItem: () => null,   // no catalog here, so no wire can be judged
    imgSpec: (n) => ({ re: n.type === "edit" ? /^image\d*$/ : /never/, capable: true, cap: 1 }), VID_PORT_RE: /^vid\d+$/,
    nodeSig: opts.nodeSig || (() => 0), showResult: () => {}, rerenderNode: () => {}, CTX: {},
    // prompt-length caps (PROMPT LENGTH CAPS): identity here — this harness is about stale inputs
    // reaching a paid call, not about how long the prompt that reaches it is.
    withPromptBudget: (rn) => rn, withFittedPrompt: (rn) => ({ rn, trimmed: null }), announcePromptFit: () => {},
    friendlyRunError: (e) => e?.message || String(e),   // identity here — the real mapper is UX-only
    console,
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  new vm.Script(
    wireInputFieldsSrc + "\n" + declaresWireOutputSrc + "\n" + declaresWireInputSrc + "\n" + invalidWireMessageSrc + "\n" +
    inputConflictSrc + "\n" + malformedNodeRecordErrorSrc + "\n" +
    isPaidNanoTypeSrc + "\n" + assertRunCredentialSrc + "\n" + paidOutputCredentialsSrc + "\n" + ancestorsSrc + "\n" + topoOrderSrc + "\n" +
    groupBusySrc + "\n" + playBusySrc + "\n" + extractFn(SRC, "nodeAction") + "\n" + extractFn(SRC, "refreshNodeAction") + "\n" + updateRunButtonsSrc + "\n" +
    dropWorkHolderSrc + "\n" + stopSeedRunSrc + "\n" + runGroupSrc +
    "\nglobalThis.runGroup = runGroup;" +
    "\nglobalThis.groupBusy = groupBusy;" +
    "\nglobalThis.playBusy = playBusy;" +
    "\nglobalThis.updateRunButtons = updateRunButtons;" +
    "\nglobalThis.stopSeedRun = stopSeedRun;",
  ).runInContext(ctx);
  return ctx;
}

async function run(world, seed, opts = {}) {
  const ctx = bindWorld(world, opts);
  ctx.__p = ctx.runGroup([seed]);
  await ctx.__p;
  return ctx;
}

let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log("  ✗ " + m); } else console.log("  ✓ " + m); };

for(const held of [true, false]){
  const w = makeWorld(2, false);
  w.nodes.n0.type = "image";
  const began = Promise.withResolvers(), release = Promise.withResolvers();
  const paid = [];
  w.NODE_TYPES.image = { inputs: [], async run(_node, _inp, ctx) {
    const owner = ctx.getRunCredential();
    paid.push(["source", owner]);
    if(owner === "first"){
      began.resolve();
      if(held) await release.promise;
    }
    return {image:owner + " result"};
  } };
  w.NODE_TYPES.edit.run = async (_node, inp, ctx) => {
    paid.push(["consumer", ctx.getRunCredential(), inp.image]);
    return {image:inp.image};
  };
  let key = "first";
  const ctx = bindWorld(w);
  ctx.getKey = () => key;
  const firstRun = ctx.runGroup([held ? "n1" : "n0"]);
  await began.promise;
  if(!held) await firstRun;
  key = "second";
  release.resolve();
  if(held){
    await firstRun;
    ok(paid.length === 1 && w.nodes.n0.out.image === "STALE_PRIOR_RUN" && w.nodes.n1._st === "skip",
      "replacing a key mid-run prevents old result publication and downstream debit");
    ok(w.nodes.n0._message.includes("account changed"), "the old account's run receives a clear key change message");
  }
  await ctx.runGroup(["n1"]);
  ok(JSON.stringify(paid) === JSON.stringify([["source","first"],["source","second"],["consumer","second","second result"]]),
    "a new account executes its own ancestors and never forwards the old account's cached output");
  await ctx.runGroup(["n1"]);
  ok(paid.filter(([node]) => node === "source").length === 2,
    "a repeat with the same key continues to reuse a succeeded ancestor");
}

{
  const w = makeWorld(2, false);
  w.links[0].from.port = "obsoletePort";
  await run(w, "n1");
  ok(Object.keys(w.runs).length === 0 && w.paid.length === 0, "an undeclared output stops the editor before either node runs");
  ok(w.nodes.n1._st === "error" && w.nodes.n1._message.includes('Node "n0" has no output port "obsoletePort"'),
    "the editor identifies the bad source port on the selected node");
}

{
  const w = makeWorld(3, false);
  w.links[0].to.node = "n2";
  await run(w, "n2");
  ok(Object.keys(w.runs).length === 0 && w.paid.length === 0, "competing wires stop the editor before any source or consumer runs");
  ok(w.nodes.n2._st === "error" && w.nodes.n2._message.includes('competing wires for input "image"'),
    "the editor identifies the competing input on the selected node");
}

// A wire into a port the model lacks stops the run before anything is paid, ancestors included. When an earlier
// step names the model, only the card that can't use the wire is left unpaid.
{
  const MODELS = { moving: { caps: {}, params: {}, needs: ["video"], v2v: true }, plain: { caps: {}, params: {} }, pictures: { caps: {}, params: { reference_images: { max: 3 } } }, reader: { caps: {} }, watcher: { caps: { video: true } } };
  const wiredRun = async ({ typed, source, named, kind = "tvideo", port = "ref1", own, extra }) => {   // own: the picture in an optional Image input on the port "image"
    const w = makeWorld(1, false), paid = w.paid;
    w.nodes = Object.fromEntries([
      ["pic", "image"], ["other", "note"], ...(source ? [["pick", source]] : []), ["clip", kind],
    ].map(([id, type]) => [id, { id, type, fields: {}, out: {}, el: elStub() }]));
    w.nodes.clip.fields = { model: typed, duration: "20" };
    if (kind === "edit") w.nodes.clip.fields.prompt = "mix";
    if (own != null) Object.assign(w.nodes.other, { type: "upload", fields: { image: own, optional: true } });
    if (source === "choice") w.nodes.pick.fields = { options: named, selected: named };
    const sent = [];
    w.NODE_TYPES = {
      note: { inputs: [], async run() { return {}; } },
      upload: { inputs: [], outputs: [{ name: "image", type: "image" }], async run(n) { return { image: n.fields.image }; } },
      image: { inputs: [], modelKind: "image", async run() { paid.push("pic"); return { image: "PICTURE" }; } },
      choice: { inputs: [], outputs: [{ name: "text", type: "text" }], async run(n) { return { text: n.fields.selected }; } },
      llm: { inputs: [], outputs: [{ name: "text", type: "text" }], modelKind: "chat", async run() { paid.push("pick"); return { text: named }; } },
      vedit: { inputs: [], title: "Video edit", modelKind: "video", modelFilter: "v2v" },
      tvideo: { inputs: [], refInputs: true, modelKind: "video", modelFilter: "t2v", async run(rn, inp) { paid.push("clip"); sent.push({ ...rn.fields, ...inp }); return { image: "CLIP" }; } },
      edit: { inputs: [], imageInputs: { multi: true }, modelKind: "image", async run(rn, inp) { paid.push("clip"); sent.push({ ...rn.fields, ...inp }); return { image: "EDITED" }; } },
      reader: { inputs: [], videoInput: true, modelKind: "chat", async run(rn, inp) { paid.push("clip"); sent.push({ ...rn.fields, ...inp }); return { image: "TEXT" }; } },
    };
    w.links = [{ id: "a", from: { node: "pic", port: "image" }, to: { node: "clip", port } },
      ...(extra ? [{ id: "x", from: { node: "pic", port: "image" }, to: { node: "clip", port: extra } }] : []),
      ...(own != null ? [{ id: "o", from: { node: "other", port: "image" }, to: { node: "clip", port: "image" } }] : []),
      ...(source ? [{ id: "b", from: { node: "pick", port: "text" }, to: { node: "clip", port: "model" } }] : [])];
    const ctx = bindWorld(w);
    Object.assign(ctx, {
      catalogs: { video: [{ id: "listed" }] }, catItem: (k, id) => MODELS[id] || null, REF_PORT_RE: /^ref\d*$/, IMG_PORT_RE: /^img\d*$/,
      optNode: (n) => n.fields.optional === true, portIdx: (p) => +(p.match(/\d+$/) || [1])[0], liveNodeLabel: (n) => ({ name: n.id }), modelLabel: (n) => n.fields.model,
      modelSupportsVideo: (n) => !!MODELS[n.fields.model]?.caps.video, declaresWireInput: () => true,
      fitModelFields: (n, model) => ({ ...n.fields, model, duration: "5" }), refreshPickedModel() {},
    });
    await ctx.runGroup(["clip"]);
    return { paid, sent, status: w.nodes.clip._st, message: w.nodes.clip._message || "" };
  };
  const steps = (r) => r.paid.join(",");

  let r = await wiredRun({ typed: "plain" });
  ok(steps(r) === "" && r.status === "error" && /clip: nanoodle can’t send “ref 1” to plain/.test(r.message), "a leftover reference wire stops before its paid picture: " + r.message);
  const misplaced = /clip: This model needs a video\. Use it on the Video edit step\./;
  r = await wiredRun({ typed: "moving", port: "prompt" });
  ok(steps(r) === "" && r.status === "error" && misplaced.test(r.message), "a model that this step can't feed stops before the step in front of it is paid: " + r.message);
  r = await wiredRun({ typed: "plain", source: "llm", named: "moving", port: "prompt" });
  ok(!r.paid.includes("clip") && misplaced.test(r.message), "and before its own request, when an earlier step named the model: " + r.message);
  r = await wiredRun({ typed: "pictures", source: "choice", named: "plain" });
  ok(steps(r) === "" && /can’t send “ref 1” to plain/.test(r.message), "a Choice that picks a model without the port stops before the paid picture");
  r = await wiredRun({ typed: "plain", source: "choice", named: "pictures" });
  ok(steps(r) === "pic,clip" && r.sent[0].ref1 === "PICTURE" && r.sent[0].model === "pictures" && r.sent[0].duration === "5",
    "a Choice that picks a model with the port sends the picture, with settings fitted to that model: " + JSON.stringify(r.sent));
  r = await wiredRun({ typed: "pictures", source: "llm", named: " plain " });
  ok(!r.paid.includes("clip") && r.status === "error" && /can’t send “ref 1” to plain/.test(r.message), "a model named during the run is checked before that card's own request");
  r = await wiredRun({ typed: "plain", source: "llm", named: "pictures" });
  ok(r.paid.includes("clip") && r.sent[0].ref1 === "PICTURE", "and a model named during the run can use the port the typed one lacks");
  r = await wiredRun({ typed: "reader", kind: "reader", port: "video" });
  ok(steps(r) === "" && r.status === "error" && /can’t send “video” to reader/.test(r.message), "a clip wired to a model that can't watch video is not sent as text only");
  r = await wiredRun({ typed: "watcher", kind: "reader", port: "video" });
  ok(steps(r) === "pic,clip" && r.sent[0].video === "PICTURE", "a model that watches video gets the clip");
  r = await wiredRun({ typed: "plain", kind: "edit", port: "image2", own: "OWN" });
  ok(steps(r) === "" && /picture limit for plain is 1\. Remove the wire to “image 2”/.test(r.message), "an Edit picture over the model's limit stops before anything is paid: " + r.message);
  for (const source of [undefined, "llm"]) {
    r = await wiredRun({ typed: source ? "pictures" : "plain", source, named: "plain", kind: "edit", port: "image10", extra: "image3", own: "OWN" });
    ok((source ? r.paid.includes("pick") : !r.paid.length) && !r.sent.length && /picture limit for plain is 1.*“image 3”/.test(r.message),
      "Edit names the first excess picture by port number before sending: " + r.message);
  }
  r = await wiredRun({ typed: "plain", kind: "edit", port: "image2", own: "" });
  ok(steps(r) === "pic,clip" && r.sent[0].image2 === "PICTURE", "an empty optional input takes no place of that limit: " + r.message);
  r = await wiredRun({ typed: "plain", kind: "edit", port: "image" });
  ok(steps(r) === "pic,clip" && r.sent[0].image === "PICTURE", "an Edit picture within the limit is sent");
}

// Render 3D and Slice 3D call their file input "model" too. It is not a model choice: the file's address,
// which can be a signed one, must never be written into the card and saved with the workflow.
for (const type of ["render3d", "slice-3d"]) {
  const w = makeWorld(1, false), file = "https://cdn.example.test/private/out.glb?X-Signature=abc123", got = [];
  w.nodes = Object.fromEntries([["mesh", "model3d"], ["view", type]].map(([id, t]) => [id, { id, type: t, fields: t === type ? { size: "9" } : {}, out: {}, el: elStub() }]));
  w.NODE_TYPES = {
    model3d: { inputs: [], outputs: [{ name: "model", type: "model3d" }], modelKind: "model3d", async run() { return { model: file }; } },
    [type]: { inputs: [{ name: "model", type: "model3d" }], async run(rn, inp) { got.push({ fields: { ...rn.fields }, ...inp }); return { image: "SHOT" }; } },
  };
  w.links = [{ id: "a", from: { node: "mesh", port: "model" }, to: { node: "view", port: "model" } }];
  const fields = w.nodes.view.fields, ctx = bindWorld(w);
  ctx.fitModelFields = (n, model) => ({ ...n.fields, model });
  ctx.refreshPickedModel = () => {};
  await ctx.runGroup(["view"]);
  ok(w.nodes.view._st === "done" && got[0]?.model === file, type + " gets the 3D file");
  ok(w.nodes.view.fields === fields && JSON.stringify(fields) === '{"size":"9"}' && !("model" in got[0].fields),
    type + " keeps its own settings, without the file's address: " + JSON.stringify(w.nodes.view.fields));
}

for (const [endpoint, edit, expected] of [
  ["from", { node:"absent" }, "missing source node"],
  ["to", { port:"iamge" }, 'no input port "iamge"'],
  ["to", { node:"absent" }, "missing target node"],
]) {
  const w = makeWorld(2, false);
  Object.assign(w.links[0][endpoint], edit);
  const seed = edit.node === "absent" && endpoint === "to" ? "n0" : "n1";
  await run(w, seed);
  ok(Object.keys(w.runs).length === 0 && w.paid.length === 0, "a malformed wire blocks the selected editor run before node work");
  ok(w.nodes[seed]._st === "error" && w.nodes[seed]._message.includes(expected), "editor diagnoses " + expected);
}

// 1) Upstream failure → direct dependent is skipped, never charged.
{
  const w = makeWorld(2, true);
  await run(w, "n1");
  ok(!w.runs.n1, `dependent never executed on a failed upstream (run count=${w.runs.n1 || 0})`);
  ok(w.paid.length === 0, `zero paid calls on stale input (got ${w.paid.length})`);
  ok(w.nodes.n1._st === "skip", `dependent shown 'skip', not 'done' (status=${w.nodes.n1._st})`);
  ok(w.nodes.n0._st === "error", `failed node shown 'error' (status=${w.nodes.n0._st})`);
}

// 2) Failure poison is TRANSITIVE: a 3-node chain skips the whole downstream subtree.
{
  const w = makeWorld(3, true);
  await run(w, "n2");
  ok(!w.runs.n1 && !w.runs.n2, `entire downstream subtree skipped (n1=${w.runs.n1 || 0}, n2=${w.runs.n2 || 0})`);
  ok(w.paid.length === 0, `no paid call anywhere downstream of the failure (got ${w.paid.length})`);
}

// 3) Control: a HEALTHY graph still runs every node and consumes FRESH output (no over-blocking).
{
  const w = makeWorld(2, false);
  await run(w, "n1");
  ok(w.runs.n1 === 1, `dependent runs normally when upstream succeeds (run count=${w.runs.n1})`);
  ok(w.paid[0] === "n1<=FRESH_n0", `dependent consumed FRESH upstream output, not stale (got ${w.paid[0]})`);
  ok(w.nodes.n1._sig !== undefined, `real run minted a seed-cache signature (sig=${w.nodes.n1._sig})`);
}

// 4) Signed out → the run still happens, but as a SAMPLE: DEMO_CTX reaches every run(), the
//    sample pill opens, results get badged, and NO seed-cache signature is minted (the first
//    real run after sign-in must regenerate, not "skip" onto a canned result).
{
  const w = makeWorld(2, false);
  const seen = [];
  const origRun = w.NODE_TYPES.edit.run;
  w.NODE_TYPES.edit.run = async (n, inp, c) => { seen.push(c && c.demo === true); return origRun(n, inp, c); };
  await run(w, "n1", { signedOut: true });
  ok(seen.length === 1 && seen[0] === true, `signed-out run executed against DEMO_CTX (saw demo=${seen[0]})`);
  ok(w.demoPopOpened === true, "sample pill (openDemoPop) surfaced on a signed-out run");
  ok((w.demoBadged || []).includes("n1"), `sample results are badged (badged=${JSON.stringify(w.demoBadged || [])})`);
  ok(w.nodes.n1._sig === undefined, `demo run minted NO seed-cache signature (sig=${w.nodes.n1._sig})`);
  ok(w.demoPopMode === "exact", `sample pill shown in exact mode for the unedited starter (mode=${w.demoPopMode})`);
}

// 5) Signed out on a TOPOLOGY-changed / non-starter graph → NO fake result: the sample can't
//    honestly represent a different graph, so runGroup opens the pill in wall mode and runs NOTHING.
{
  const w = makeWorld(2, false);
  await run(w, "n1", { signedOut: true, customGraph: true });
  ok(!w.runs.n1 && !w.paid.length, `topology-changed signed-out graph ran no node and charged nothing (runs=${w.runs.n1 || 0}, paid=${w.paid.length})`);
  ok(w.demoPopOpened === true && w.demoPopMode === null, `sign-in pill surfaced in wall mode (opened=${w.demoPopOpened}, mode=${w.demoPopMode})`);
  ok(!(w.demoBadged || []).length, `no sample badge on a graph we refused to fake (badged=${JSON.stringify(w.demoBadged || [])})`);
}

{
  const w = makeWorld(1, false);
  w.nodes.n0.type = "model3d";
  w.NODE_TYPES.model3d = w.NODE_TYPES.img;
  await run(w, "n0", { signedOut: true, customGraph: true });
  ok(!w.runs.n0 && w.demoPopOpened && w.demoPopMode === null,
    "the signed-out editor asks for a key before starting a paid 3D model");
}

// 5b) Signed out on the starter SHAPE with field tweaks → still free-samples (canned results),
//     but the pill uses "shape" mode so the UI can warn that edits aren't reflected yet.
{
  const w = makeWorld(2, false);
  const seen = [];
  const origRun = w.NODE_TYPES.edit.run;
  w.NODE_TYPES.edit.run = async (n, inp, c) => { seen.push(c && c.demo === true); return origRun(n, inp, c); };
  await run(w, "n1", { signedOut: true, shapeEdit: true });
  ok(seen.length === 1 && seen[0] === true, `shape-edit signed-out run still uses DEMO_CTX (saw demo=${seen[0]})`);
  ok(w.demoPopMode === "shape", `sample pill shown in shape mode for light field edits (mode=${w.demoPopMode})`);
  ok((w.demoBadged || []).includes("n1"), `shape-edit sample results are still badged`);
}

// 6) Retry reuse: after a downstream failure the user re-runs (or per-node Runs the failed node).
//    Succeeded UPSTREAM nodes — even ones with no visible seed (LLM, video) — that still hold their
//    output at an unchanged signature must be REUSED, not re-executed and re-charged. Only the missing
//    result is made. Here n0,n1 already succeeded (out + _sig
//    present); n2 is the retried target. n1 is a PAID edit node, so a reuse miss would re-charge it.
{
  const w = makeWorld(3, false);
  const ctx = bindWorld(w);
  await ctx.runGroup(["n1"]);                           // n0 and n1 succeeded under the same real-run context
  delete w.runs.n0; delete w.runs.n1; w.paid.length = 0;
  await ctx.runGroup(["n2"]);                           // Run targeting only n2 (per-node retry on the failed node)
  ok(!w.runs.n0 && !w.runs.n1, `succeeded upstream REUSED, not re-executed on retry (n0=${w.runs.n0 || 0}, n1=${w.runs.n1 || 0})`);
  ok(w.runs.n2 === 1, `the explicitly targeted (retried) node re-executes (run count=${w.runs.n2})`);
  ok(w.paid.length === 1 && w.paid[0] === "n2<=EDITED_n1", `only the target charged, on the REUSED upstream output (paid=${JSON.stringify(w.paid)})`);
  ok(w.nodes.n1._st === "done", `reused upstream node shown 'done' (status=${w.nodes.n1._st})`);
}

// 7) A completed target is just as reusable as an intermediate. Start with a
// real success so both the signature and the owner of the paid output match.
{
  const w = makeWorld(2, false);
  const ctx = bindWorld(w);
  await ctx.runGroup(["n1"]);
  const out = w.nodes.n1.out;
  await ctx.runGroup(["n1"]);
  ok(w.runs.n0 === 1 && w.runs.n1 === 1 && w.paid.length === 1 && w.nodes.n1.out === out,
    "an unchanged target reuses the whole branch, including the final paid result");
  await ctx.runGroup(["n1"], undefined, true);
  ok(w.runs.n0 === 2 && w.runs.n1 === 2 && w.paid.length === 2 && w.nodes.n1.out !== out,
    "an explicit full run refreshes the whole branch once");
}

// Even identical intermediate outputs must not cause a fresh run to skip a
// request. A failure must be retried, not replaced with an older success.
{
  const w = makeWorld(3, false);
  const ctx = bindWorld(w);
  const edit = ctx.NODE_TYPES.edit.run;
  await ctx.runGroup(["n2"], undefined, true);
  ctx.NODE_TYPES.edit.run = (n, inp) => {
    if (n.id === "n1") throw new Error("interrupted");
    return edit(n, inp);
  };
  await ctx.runGroup(["n2"], undefined, true);
  ok(w.runs.n0 === 2 && w.nodes.n1._st === "error" && w.nodes.n2._st === "skip" && w.runs.n2 === 1,
    "fresh rerun reached the failing intermediate despite an identical input, and skipped its consumer");
  ctx.NODE_TYPES.edit.run = edit;
  await ctx.runGroup(["n2"]);
  ok(w.runs.n0 === 2 && w.runs.n1 === 2 && w.runs.n2 === 1 && w.nodes.n2._st === "done",
    "retry repeats the failed step, then reuses the consumer when its actual input is identical");
  await ctx.runGroup(["n2"], undefined, true);
  ok(w.runs.n0 === 3 && w.runs.n1 === 3 && w.runs.n2 === 2, "a fresh run repeats the whole chain once");
}

// 8) Parallel sibling Plays: A→B, A→C. Play on B must NOT claim C. Both branches
//    run; shared paid A executes once (in-flight wait / reuse — never double-charged).
{
  let aGo;
  const aHold = new Promise((r) => { aGo = r; });
  let aBegan;
  const aBeganP = new Promise((r) => { aBegan = r; });
  const nodes = {
    nA: { id: "nA", type: "img", fields: {}, out: {}, el: elStub() },
    nB: { id: "nB", type: "edit", fields: { prompt: "brighter" }, out: {}, el: elStub() },
    nC: { id: "nC", type: "edit", fields: { prompt: "brighter" }, out: {}, el: elStub() },
  };
  const runs = {}, paid = [];
  const NODE_TYPES = {
    img: { inputs: [], async run(n) {
      runs[n.id] = (runs[n.id] || 0) + 1;
      paid.push(n.id);
      aBegan();
      await aHold;
      return { image: "FRESH_A" };
    } },
    edit: { inputs: [{ name: "image", type: "image" }], async run(n, inp) {
      runs[n.id] = (runs[n.id] || 0) + 1;
      paid.push(n.id + "<=" + inp.image);
      return { image: "EDITED_" + n.id };
    } },
  };
  const links = [
    { id: "l1", from: { node: "nA", port: "image" }, to: { node: "nB", port: "image" } },
    { id: "l2", from: { node: "nA", port: "image" }, to: { node: "nC", port: "image" } },
  ];
  const w = { nodes, ids: ["nA", "nB", "nC"], runs, paid, NODE_TYPES, links };
  const ctx = bindWorld(w);
  const pB = ctx.runGroup(["nB"]);
  await aBeganP;                                    // A is in-flight for B
  ok(w.seedRuns.has("nB") && !w.seedRuns.has("nC"),
    `Play on B must mark only B as a live seed, not sibling C (seeds=${[...w.seedRuns]})`);
  ok(!w.runningNodes.has("nC"),
    `Play on B must NOT lock sibling C (running=${[...w.runningNodes]})`);
  ok(w.runningNodes.has("nA"), "shared ancestor A is in runningNodes while B waits");
  ok(!ctx.playBusy("nC"), "C's Play is not playBusy — a joinable ancestor must not block it");
  ok(!ctx.groupBusy(ctx.ancestors(["nC"])),
    "groupBusy(ancestors(C)) must be false while A runs for B (joinable ancestor ≠ dead Play)");
  ok(!w.nodes.nC.el._run.disabled, "C's Play button stays enabled while A is in flight for B");
  ok(w.nodes.nC.el._run.textContent === "▶", `C's Play stays ▶, not Stop (got ${w.nodes.nC.el._run.textContent})`);
  const pC = ctx.runGroup(["nC"]);                  // start C while A (and B's wait) are live
  ok(w.seedRuns.has("nB") && w.seedRuns.has("nC"),
    `B and C can be in flight at once (seeds=${[...w.seedRuns]})`);
  ok(!w.nodes.nC.el._run.disabled && w.nodes.nC.el._run.textContent === "■",
    "pressing C joins A: C's button becomes ■ Stop, still enabled");
  aGo();
  await Promise.all([pB, pC]);
  ok(w.runs.nA === 1, `shared upstream A must run once, not twice (nA=${w.runs.nA || 0})`);
  ok(w.runs.nB === 1 && w.runs.nC === 1, `both sibling branches execute (nB=${w.runs.nB || 0}, nC=${w.runs.nC || 0})`);
  ok(w.paid.filter((x) => x === "nA").length === 1, `paid A charged once (paid=${JSON.stringify(w.paid)})`);
  ok(w.nodes.nB.out.image === "EDITED_nB" && w.nodes.nC.out.image === "EDITED_nC",
    "both siblings produced output from the shared A result");
}

// A new sibling must use the edited upstream prompt even when its older request is still in flight.
{
  const w = makeWorld(3, false);
  w.links[1].from.node = "n0";
  w.nodes.n0.fields.prompt = "older prompt";
  const began = Promise.withResolvers(), release = Promise.withResolvers();
  const upstream = [];
  w.NODE_TYPES.img.run = async n => {
    const prompt = n.fields.prompt;
    upstream.push(prompt);
    if (prompt === "older prompt") { began.resolve(); await release.promise; }
    return {image:prompt};
  };
  const ctx = bindWorld(w, {nodeSig:(n, inp) => JSON.stringify([n.type,n.fields,inp])});
  const first = ctx.runGroup(["n1"]);
  await began.promise;
  w.nodes.n0.fields.prompt = "edited prompt";
  const second = ctx.runGroup(["n2"]);
  release.resolve();
  await Promise.all([first,second]);
  ok(JSON.stringify(upstream) === JSON.stringify(["older prompt","edited prompt"]),
    "edited sibling starts another upstream request");
  ok(JSON.stringify(w.paid) === JSON.stringify(["n1<=older prompt","n2<=edited prompt"]),
    "each sibling pays for its own upstream input");
}

// 9) Stop on B does not abort C. Shared A already finished; C is mid-run.
{
  let releaseC;
  const cHold = new Promise((r) => { releaseC = r; });
  const nodes = {
    nA: { id: "nA", type: "img", fields: {}, out: { image: "PRIOR_A" }, el: elStub(), _sig: 0 },
    nB: { id: "nB", type: "edit", fields: { prompt: "brighter" }, out: {}, el: elStub() },
    nC: { id: "nC", type: "edit", fields: { prompt: "brighter" }, out: {}, el: elStub() },
  };
  const runs = {}, paid = [];
  const NODE_TYPES = {
    img: { inputs: [], async run(n) { runs[n.id] = (runs[n.id] || 0) + 1; return { image: "FRESH_A" }; } },
    edit: { inputs: [{ name: "image", type: "image" }], async run(n, inp) {
      runs[n.id] = (runs[n.id] || 0) + 1;
      paid.push(n.id + "<=" + inp.image);
      if (n.id === "nC") await cHold;
      return { image: "EDITED_" + n.id };
    } },
  };
  const links = [
    { id: "l1", from: { node: "nA", port: "image" }, to: { node: "nB", port: "image" } },
    { id: "l2", from: { node: "nA", port: "image" }, to: { node: "nC", port: "image" } },
  ];
  const w = { nodes, ids: ["nA", "nB", "nC"], runs, paid, NODE_TYPES, links };
  const ctx = bindWorld(w);
  const pB = ctx.runGroup(["nB"]);
  const pC = ctx.runGroup(["nC"]);
  // Wait until C is inside its run (hold) and B has likely finished (A reused, B is instant).
  await pB;
  ok(w.seedRuns.has("nC") && !w.seedRuns.has("nB"), "B finished; C still the live seed");
  const ctlC = w.seedCtl.get("nC");
  const ctlB = [...w.liveAborts].find((c) => c !== ctlC);
  if (ctlB && !ctlB.signal.aborted) ctlB.abort();   // Stop on B after B finished is a no-op; abort leftover if any
  // Stop B's controller must not be C's.
  ok(ctlC && !ctlC.signal.aborted, "C's controller must still be live after B stopped");
  releaseC();
  await pC;
  ok(w.runs.nC === 1, `C still completed after Stop on B (nC=${w.runs.nC || 0})`);
  ok(!w.runs.nA, `succeeded A still reused, not re-charged (nA=${w.runs.nA || 0})`);
}

// 10) Stop on B after C has joined: A keeps going (not a second charge), then C runs.
{
  let aGo;
  const aHold = new Promise((r) => { aGo = r; });
  let aBegan;
  const aBeganP = new Promise((r) => { aBegan = r; });
  const nodes = {
    nA: { id: "nA", type: "img", fields: {}, out: {}, el: elStub() },
    nB: { id: "nB", type: "edit", fields: { prompt: "brighter" }, out: {}, el: elStub() },
    nC: { id: "nC", type: "edit", fields: { prompt: "brighter" }, out: {}, el: elStub() },
  };
  const runs = {}, paid = [];
  const NODE_TYPES = {
    img: { inputs: [], async run(n) {
      runs[n.id] = (runs[n.id] || 0) + 1;
      paid.push(n.id);
      aBegan();
      const sig = n._runCtl && n._runCtl.signal;
      await new Promise((res, rej) => {
        if (sig && sig.aborted) return rej(Object.assign(new Error("aborted"), { name: "AbortError" }));
        const onAbort = () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }));
        if (sig) sig.addEventListener("abort", onAbort);
        aHold.then(() => { if (sig) sig.removeEventListener("abort", onAbort); res(); }, rej);
      });
      return { image: "FRESH_A" };
    } },
    edit: { inputs: [{ name: "image", type: "image" }], async run(n, inp) {
      runs[n.id] = (runs[n.id] || 0) + 1;
      paid.push(n.id + "<=" + inp.image);
      return { image: "EDITED_" + n.id };
    } },
  };
  const links = [
    { id: "l1", from: { node: "nA", port: "image" }, to: { node: "nB", port: "image" } },
    { id: "l2", from: { node: "nA", port: "image" }, to: { node: "nC", port: "image" } },
  ];
  const w = { nodes, ids: ["nA", "nB", "nC"], runs, paid, NODE_TYPES, links };
  const ctx = bindWorld(w);
  const pB = ctx.runGroup(["nB"]);
  await aBeganP;
  const pC = ctx.runGroup(["nC"]);                  // C joins in-flight A
  await Promise.resolve();
  ctx.stopSeedRun("nB");                            // Stop B; C already holds A
  aGo();
  await Promise.all([pB, pC]);
  ok(w.runs.nA === 1, `Stop B after C joined must not cancel/re-run A (nA=${w.runs.nA || 0})`);
  ok(!w.runs.nB, `stopped seed B must not run after C joined (nB=${w.runs.nB || 0})`);
  ok(w.runs.nC === 1, `C still runs after Stop on B (nC=${w.runs.nC || 0})`);
  ok(w.nodes.nA._st === "done", `A must finish done, not stopped, when C still holds it (st=${w.nodes.nA._st})`);
  ok(w.nodes.nC.out.image === "EDITED_nC", "C produced output from the shared A result after Stop on B");
  ok(w.paid.filter((x) => x === "nA").length === 1, `A still charged once (paid=${JSON.stringify(w.paid)})`);
}

// 11) Stop on B with no joiner may cancel in-flight A.
{
  let aBegan;
  const aBeganP = new Promise((r) => { aBegan = r; });
  const nodes = {
    nA: { id: "nA", type: "img", fields: {}, out: {}, el: elStub() },
    nB: { id: "nB", type: "edit", fields: { prompt: "brighter" }, out: {}, el: elStub() },
  };
  const runs = {};
  const NODE_TYPES = {
    img: { inputs: [], async run(n) {
      runs[n.id] = (runs[n.id] || 0) + 1;
      aBegan();
      const sig = n._runCtl && n._runCtl.signal;
      await new Promise((res, rej) => {
        if (sig && sig.aborted) return rej(Object.assign(new Error("aborted"), { name: "AbortError" }));
        const onAbort = () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }));
        if (sig) sig.addEventListener("abort", onAbort);
      });
      return { image: "FRESH_A" };
    } },
    edit: { inputs: [{ name: "image", type: "image" }], async run(n, inp) {
      runs[n.id] = (runs[n.id] || 0) + 1;
      return { image: "EDITED_" + n.id };
    } },
  };
  const links = [{ id: "l1", from: { node: "nA", port: "image" }, to: { node: "nB", port: "image" } }];
  const w = { nodes, ids: ["nA", "nB"], runs, paid: [], NODE_TYPES, links };
  const ctx = bindWorld(w);
  const pB = ctx.runGroup(["nB"]);
  await aBeganP;
  ctx.stopSeedRun("nB");
  await pB;
  ok(w.nodes.nA._st === "stopped", `Stop B with no joiner may cancel A (st=${w.nodes.nA._st})`);
  ok(!w.runs.nB, `B must not run after Stop cancelled A (nB=${w.runs.nB || 0})`);
}

// 12) In-flight join after a failed re-run must not treat leftover .out as success.
//     A→B, A→C. A still holds STALE_PRIOR from a previous success. Play B starts A;
//     Play C joins that in-flight work. A throws. C must skip — not bill on STALE_PRIOR
//     (the join path used to see leftover n.out and mark A done).
{
  let aGo;
  const aHold = new Promise((r) => { aGo = r; });
  let aBegan;
  const aBeganP = new Promise((r) => { aBegan = r; });
  const nodes = {
    nA: { id: "nA", type: "img", fields: {}, out: {}, el: elStub() },
    nB: { id: "nB", type: "edit", fields: { prompt: "brighter" }, out: {}, el: elStub() },
    nC: { id: "nC", type: "edit", fields: { prompt: "brighter" }, out: {}, el: elStub() },
  };
  const runs = {}, paid = [];
  const NODE_TYPES = {
    img: { inputs: [], async run(n) {
      runs[n.id] = (runs[n.id] || 0) + 1;
      if (runs[n.id] === 1) return { image: "STALE_PRIOR" };
      aBegan();
      await aHold;
      throw new Error("nano-gpt 500 — transient");
    } },
    edit: { inputs: [{ name: "image", type: "image" }], async run(n, inp) {
      runs[n.id] = (runs[n.id] || 0) + 1;
      paid.push(n.id + "<=" + inp.image);
      return { image: "EDITED_" + n.id };
    } },
  };
  const links = [
    { id: "l1", from: { node: "nA", port: "image" }, to: { node: "nB", port: "image" } },
    { id: "l2", from: { node: "nA", port: "image" }, to: { node: "nC", port: "image" } },
  ];
  const w = { nodes, ids: ["nA", "nB", "nC"], runs, paid, NODE_TYPES, links };
  const ctx = bindWorld(w);
  await ctx.runGroup(["nA"]);   // a valid previous success, same request and same owner
  const pB = ctx.runGroup(["nB"], undefined, true);
  await aBeganP;
  const pC = ctx.runGroup(["nC"]);
  await new Promise(r=>setImmediate(r));
  ok(!paid.length, "the joining branch waits instead of reading the old success");
  aGo();
  await Promise.all([pB, pC]);
  ok(w.runs.nA === 2, `shared A reran once and failed (nA=${w.runs.nA || 0})`);
  ok(!w.runs.nB && !w.runs.nC, `neither sibling billed on leftover A out (nB=${w.runs.nB || 0}, nC=${w.runs.nC || 0})`);
  ok(w.paid.length === 0, `zero paid calls on stale input after joined failure (paid=${JSON.stringify(w.paid)})`);
  ok(w.nodes.nA._st === "error", `failed A shown error (st=${w.nodes.nA._st})`);
  ok(w.nodes.nB._st === "skip" && w.nodes.nC._st === "skip",
    `both siblings skipped, not done (B=${w.nodes.nB._st}, C=${w.nodes.nC._st})`);
}

// 13) Input / source kinds have no Play control — generate nodes with empty inputs still do.
{
  const ikCtx = { NODE_TYPES: { text: { group: "Inputs" }, upload: { group: "Inputs" }, aupload: { group: "Inputs" },
    vupload: { group: "Inputs" }, choice: { group: "Inputs" }, comment: { note: true },
    image: { group: "Image", inputs: [] }, llm: { group: "Text", inputs: [] }, join: { group: "Text" } } };
  ikCtx.globalThis = ikCtx;
  vm.createContext(ikCtx);
  new vm.Script(INPUT_KINDSSrc + "\n" + isInputKindSrc + "\nglobalThis.isInputKind = isInputKind;").runInContext(ikCtx);
  for (const k of ["text", "upload", "aupload", "vupload", "choice", "comment"]) {
    ok(ikCtx.isInputKind(k) === true, `isInputKind(${k}) is a source/input — no Play`);
  }
  ok(ikCtx.isInputKind("image") === false, "isInputKind(image) is a generate node even with empty inputs — keep Play");
  ok(ikCtx.isInputKind("llm") === false, "isInputKind(llm) is a generate node even with empty inputs — keep Play");
  ok(ikCtx.isInputKind("join") === false, "isInputKind(join) is a processor — keep Play");
  ok(SRC.includes("hidePlay") && SRC.includes("isInputKind(n.type)") && SRC.includes('data-act="run"'),
    "editor Play button is gated on isInputKind / hidePlay");
}

// Stopping an ancestor's own work (rather than the leaf's Play) must poison
// every downstream step too. Exercise both an abort-aware runner and a runner
// whose response races Stop and still resolves. Old output must never be used.
for (const resolvesAfterStop of [false, true]) {
  const w = makeWorld(3, false);
  let began, release;
  const started = new Promise(r => { began = r; });
  const hold = new Promise(r => { release = r; });
  w.NODE_TYPES.img.run = async n => {
    began();
    await hold;
    if (!resolvesAfterStop) throw Object.assign(new Error("aborted"), { name:"AbortError" });
    return { image:"RESPONSE_AFTER_STOP" };
  };
  const ctx = bindWorld(w);
  const pending = ctx.runGroup(["n2"]);
  await started;
  w.nodeWork.get("n0").ctl.abort();
  release();
  await pending;
  ok(w.nodes.n0._st === "stopped", "ancestor stays stopped after its work aborts");
  ok(w.nodes.n0.out.image === "STALE_PRIOR_RUN", "a late cancelled result cannot replace the prior output");
  ok(w.paid.length === 0, `cancelled upstream never starts a paid dependent (late success=${resolvesAfterStop}, paid=${JSON.stringify(w.paid)})`);
  ok(w.nodes.n1._st === "skip" && w.nodes.n2._st === "skip", "cancellation skips dependents transitively");
  ok(!w.nodeWork.size && !w.runningNodes.size && !w.seedRuns.size, "cancelled work releases promises and run locks");
}

if (fail) { console.error(`\n✗ stale-input-charge: ${fail} assertion(s) failed.`); process.exit(1); }
console.log("\n✓ stale-input-charge: failed/cyclic upstream poisons dependents — no stale-input charge; retries keep successful steps and repeat only failed or changed requests; sibling Plays stay enabled while a shared ancestor is in flight and join it without double-charging A; Stop on B after C joined keeps A alive; a joined sibling does not bill on leftover .out when the shared run fails; input kinds have no Play; healthy graphs unaffected.");
