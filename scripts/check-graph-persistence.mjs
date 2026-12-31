#!/usr/bin/env node
// Behavioural test for graph persistence & share-payload integrity in index.html.
//
// The editor's whole memory of "your workflow" is one JSON blob: serializeGraph()
// writes it (to localStorage, to a downloaded file, and packed into a #g=/#a= share
// link) and applyGraphData() reads it back on reload, on a shared link, and on undo.
// If that round-trip drops a node prop, mis-migrates a legacy graph, clobbers the
// autosave on a bad payload, or corrupts a >64KB packed link, the user silently loses
// work they can't get back. None of that is catchable without exercising the real code,
// so we lift the SHIPPED functions out of index.html as text and run them in node:vm
// against DOM stubs — the check breaks the moment the persistence code drifts.
//
// 100% offline: no browser, no network, no API keys. DOM/UI touchpoints are stubbed.
//
// Invariants pinned:
//   1. Round-trip idempotence — applyGraphData(serializeGraph()) reproduces the same
//      modern multi-node graph (node whitelist id,type,x,y,fields,w,sizes,name; links; view).
//   2. Legacy migrations — audio→tts alias; unsupported nodes retained with authored data and
//      connections; music/tts header "text" port → inline "prompt"; nid/lid counters
//      rebuilt above the max existing id (a node added after load can't collide).
//   3. Autosave-wipe protection — a throwing/malformed payload must NOT leave the stored
//      'noodle_graph' overwritten by the empty graph applyGraphData resets to on entry.
//   4. Packing round-trip — a >64KB media-bearing graph survives gzip+bytesToB64url and
//      back byte-exact (the 0x8000 chunking path), and the uncompressed #j= fallback
//      decodes when CompressionStream is absent.

import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = readFileSync(join(ROOT, "index.html"), "utf8");

const failures = [];
const fail = (m) => failures.push(m);
const ok = (c, m) => { if (!c) fail(m); };

/* ---- string/template/comment-aware `{ … }` matcher (from check-share-link) ---- */
function matchBrace(src, openIdx) {
  let depth = 0; const tmpl = []; let mode = "code";
  for (let i = openIdx; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (mode === "code") {
      if (c === "/" && n === "/") { mode = "line"; i++; }
      else if (c === "/" && n === "*") { mode = "block"; i++; }
      else if (c === "'") mode = "sq";
      else if (c === '"') mode = "dq";
      else if (c === "`") mode = "tpl";
      else if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (tmpl.length && depth === tmpl[tmpl.length - 1]) { tmpl.pop(); mode = "tpl"; }
        else if (depth === 0) return i;
      }
    } else if (mode === "line") { if (c === "\n") mode = "code"; }
    else if (mode === "block") { if (c === "*" && n === "/") { mode = "code"; i++; } }
    else if (mode === "sq") { if (c === "\\") i++; else if (c === "'") mode = "code"; }
    else if (mode === "dq") { if (c === "\\") i++; else if (c === '"') mode = "code"; }
    else if (mode === "tpl") {
      if (c === "\\") i++;
      else if (c === "`") mode = "code";
      else if (c === "$" && n === "{") { mode = "code"; tmpl.push(depth); depth++; i++; }
    }
  }
  throw new Error("unbalanced braces from index " + openIdx);
}

// pull `[async] function <name>(…) { … }` out as text (keeps the async keyword).
function extractFn(src, name) {
  const re = new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\(");
  const m = re.exec(src);
  if (!m) throw new Error(`function ${name}() not found in index.html`);
  const open = src.indexOf("{", m.index);
  return src.slice(m.index, matchBrace(src, open) + 1);
}

// pull a single top-level `const NAME = … ;` line out as text.
function extractConst(src, name) {
  const re = new RegExp("const " + name + " = [^\\n]*;");
  const m = re.exec(src);
  if (!m) throw new Error(`const ${name} not found in index.html`);
  return m[0];
}

// The real set of NODE_TYPES keys, including the editor's comment card.
function nodeTypeKeys(src) {
  const start = src.indexOf("const NODE_TYPES = {");
  if (start === -1) throw new Error("NODE_TYPES registry not found");
  const open = src.indexOf("{", start);
  let depth = 0; const tmpl = []; let mode = "code"; const keys = new Set();
  for (let i = open; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (mode === "code") {
      if (c === "/" && n === "/") { mode = "line"; i++; }
      else if (c === "/" && n === "*") { mode = "block"; i++; }
      else if (c === "'") mode = "sq";
      else if (c === '"') mode = "dq";
      else if (c === "`") mode = "tpl";
      else if (c === "{") depth++;
      else if (c === "}") { depth--; if (tmpl.length && depth === tmpl[tmpl.length - 1]) { tmpl.pop(); mode = "tpl"; } else if (depth === 0) break; }
      else if (depth === 1) { const m = src.slice(i).match(/^\n\s*(\w+):\s*\{/); if (m) keys.add(m[1]); }
    } else if (mode === "line") { if (c === "\n") mode = "code"; }
    else if (mode === "block") { if (c === "*" && n === "/") { mode = "code"; i++; } }
    else if (mode === "sq") { if (c === "\\") i++; else if (c === "'") mode = "code"; }
    else if (mode === "dq") { if (c === "\\") i++; else if (c === '"') mode = "code"; }
    else if (mode === "tpl") { if (c === "\\") i++; else if (c === "`") mode = "code"; else if (c === "$" && n === "{") { mode = "code"; tmpl.push(depth); depth++; i++; } }
  }
  return keys;
}

// ---- assemble the shipped persistence code into one runnable bundle ----------
const TYPE_KEYS = nodeTypeKeys(SRC);
// sanity: a broken extraction (empty / missing core types) must fail loudly, not silently pass
ok(TYPE_KEYS.size >= 20, `NODE_TYPES extraction looks broken (only ${TYPE_KEYS.size} keys)`);
for (const t of ["text", "llm", "music", "tts", "image"])
  ok(TYPE_KEYS.has(t), `NODE_TYPES extraction missing core type "${t}"`);
if (failures.length) { emit(); process.exit(1); }

const bundle = [
  extractConst(SRC, "UPLOAD_FIELD"),
  extractConst(SRC, "SAFE_MEDIA_RE"),
  extractFn(SRC, "serializeGraph"),
  extractFn(SRC, "shareableGraph"),
  extractFn(SRC, "stripInjectedMedia"),
  extractFn(SRC, "allocateLinkId"),
  extractFn(SRC, "malformedNodeRecordError"),
  extractFn(SRC, "graphPayloadOk"),
  "let buildingPorts = false;", extractFn(SRC, "buildPortsTogether"),
  extractFn(SRC, "migrateTransition"),
  extractFn(SRC, "restoreGraphLinks"),
  extractFn(SRC, "safeVideoSelector"),
  extractFn(SRC, "safeVideoFields"),
  extractFn(SRC, "applyGraphData"),
  extractFn(SRC, "unsupportedNodeMessage"),
  extractFn(SRC, "runAll"),
  extractFn(SRC, "runGroup"),
  "let saveT=null;",
  extractFn(SRC, "save"),
  extractFn(SRC, "load"),
  extractFn(SRC, "loadFromHash"),
  extractFn(SRC, "bytesToB64url"),
  extractFn(SRC, "b64urlToBytes"),
  extractFn(SRC, "gzip"),
  extractFn(SRC, "gunzip"),
  extractFn(SRC, "buildShareUrl"),
  "const byId = (id)=> graph.nodes.find(n=>n.id===id);",
  ";globalThis.__P = { serializeGraph, applyGraphData, save, load, loadFromHash, " +
    "bytesToB64url, b64urlToBytes, gzip, gunzip, buildShareUrl, shareableGraph, runAll, runGroup };",
].join("\n");

// ---- a context: real primitives, stubbed DOM/UI, a Map-backed localStorage ----
const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const NODE_TYPES = {};
for (const k of TYPE_KEYS) NODE_TYPES[k] = {};
NODE_TYPES.vedit.modelKind = "video";
const notices = [];

const ctx = {
  console, JSON, Math, parseInt, String, Object, Set, Array, Uint8Array, Error,
  TextEncoder, TextDecoder, Blob, Response,
  CompressionStream, DecompressionStream, btoa, atob,
  NODE_TYPES, localStorage,
  // graph state (applyGraphData reassigns graph/nid/lid/selected as free vars → ctx props)
  graph: { nodes: [], links: [] }, nid: 1, lid: 1, selected: null,
  panX: 0, panY: 0, scale: 1,
  undoStack: [],
  location: { origin: "https://nanoodle.example", pathname: "/", search: "", hash: "" },
  history: { replaceState() {} },
  window: { resetDescribeVersions() {} },
  pendingAppId: null,
  // DOM / UI touchpoints — no-ops (persistence logic doesn't depend on their effects)
  world: { innerHTML: "", style: { transform: "", setProperty() {} } },
  applyWorld() {}, buildNodeEl() {}, redraw() {}, refreshPortFills() {}, refreshAllPrices() {},
  recompactImageLinks() {}, refreshImageInputs() {}, recompactVideoLinks() {}, refreshVideoInputs() {}, refreshDocumentInput() {},
  recompactRefLinks() {}, refreshRefInputs() {}, updateNodePrice() {},
  refreshRunEstimate() {}, refreshPromptCaps() {}, syncUndoBtn() {}, flash() {},
  toast(message, kind) { notices.push({ message, kind }); },
  appHandoffSig() { return ""; },
  refreshAppButton() { return false; }, layoutBar() {},   // save() live-refreshes the ✨ Open↔Update label (UI touchpoint, stubbed like refreshRunEstimate)
  t: (s) => s,
  // save() debounces via setTimeout(…,250); run it synchronously so the write lands before we assert
  setTimeout: (fn) => { fn(); return 0; }, clearTimeout() {},
  setPendingApp(id) { ctx.pendingAppId = id || null; },
};
vm.createContext(ctx);
new vm.Script(bundle, { filename: "index.html#graph-persistence" }).runInContext(ctx);
const P = ctx.__P;

// keep only the persisted node-identity props serializeGraph is contracted to preserve
const WL = ["id", "type", "x", "y", "fields", "w", "sizes", "name"];
const pickNodes = (g) => (g.nodes || []).map((n) => { const o = {}; for (const k of WL) if (k in n) o[k] = n[k]; return o; });
const norm = (g) => JSON.stringify({ nodes: pickNodes(g), links: g.links, view: g.view });

// ===========================================================================
// 1) ROUND-TRIP IDEMPOTENCE
// ===========================================================================
{
  const data1 = {
    v: 1,
    nodes: [
      { id: "n1", type: "text", x: 10, y: 20, fields: { text: "hello" }, w: 200, sizes: {} },
      { id: "n2", type: "llm", x: 100, y: 50, fields: { model: "glm-5.2", prompt: "", system: "be brief" }, w: 260, sizes: { a: 1 }, name: "My LLM" },
      { id: "n3", type: "image", x: 300, y: 80, fields: { model: "nano-banana", prompt: "a cat" }, w: 240, sizes: {} },
    ],
    // two links (distinct order) so the round-trip pins link *ordering*, not just contents —
    // serializeGraph passes graph.links through as-is and applyGraphData's filter is stable,
    // so a reorder is a real regression a single-link fixture can't see.
    links: [
      { id: "l1", from: { node: "n1", port: "text" }, to: { node: "n2", port: "prompt" } },
      { id: "l2", from: { node: "n3", port: "image" }, to: { node: "n2", port: "image" } },
    ],
    nid: 4, lid: 3, view: { panX: 5, panY: 6, scale: 1.5 },
  };
  ctx.graph = { nodes: [], links: [] };
  P.applyGraphData(data1);
  const s2 = P.serializeGraph();
  // first load must preserve the modern graph verbatim (no dropped node/link/view data)
  ok(norm(data1) === norm(s2), "round-trip 1: serializeGraph(applyGraphData(g)) dropped node/link/view data\n    in : " + norm(data1) + "\n    out: " + norm(s2));
  // and it must be stable: applying the serialized form again reproduces it exactly
  P.applyGraphData(s2);
  const s3 = P.serializeGraph();
  ok(norm(s2) === norm(s3), "round-trip 2: not idempotent on the second cycle\n    a: " + norm(s2) + "\n    b: " + norm(s3));
  // n.out is intentionally dropped from the serialized form
  ok(!("out" in (s2.nodes[0] || {})), "serializeGraph must not persist n.out (runtime output)");
}

// The editor reads the job controls as text while building the card. A
// malformed selector must not stop the rest of a saved graph from opening.
{
  const valid = { mode:"video-edit", task:"edit", variant:"standard", other:{toString:"keep"} };
  const bad = { mode:{toString:"edit", keep:1}, task:[{toString:"edit"}] };
  const nodes = [bad, valid].map((modelOpts,i)=>({ id:"v"+i, type:"vedit", x:0, y:i*100, fields:{modelOpts} }));
  const before = JSON.stringify(nodes);
  const build = ctx.buildNodeEl, seen = [];
  ctx.buildNodeEl = n=>seen.push(String(n.fields.modelOpts.mode),String(n.fields.modelOpts.task));
  try { P.applyGraphData({v:1,nodes,links:[]}); } finally { ctx.buildNodeEl = build; }
  ok(seen.join("|")==="[object Object]|[object Object]|video-edit|edit", "open video cards with malformed and valid selectors");
  ok(JSON.stringify(nodes)===before, "opening the graph changed its input JSON");
  const [first,second] = P.serializeGraph().nodes;
  ok(first.fields.modelOpts.mode.keep===1 && Array.isArray(first.fields.modelOpts.task), "keep selector type and other fields");
  ok(JSON.stringify(second.fields.modelOpts)===JSON.stringify(valid), "valid video settings must round-trip unchanged");
}

// ===========================================================================
// 2) LEGACY MIGRATIONS
// ===========================================================================
{
  for (const [type,fit,key] of [["particlemorph","auto","morphFit"],["inktransition","contain","fit"]]) {
    const older = { nodes:[{ id:"n1", type, name:"Reveal", x:0, y:0, fields:{ fit, hold:0 } }], links:[] };
    const unnamed = { ...older, nodes:[{...older.nodes[0], name:"  "}] };
    P.applyGraphData(unnamed);
    const migrated = P.serializeGraph();
    P.applyGraphData(migrated);
    const expected = type==="particlemorph" ? "Particle morph" : "Ink transition";
    ok(P.serializeGraph().nodes[0].name===expected, type+" keeps its implicit output key after save and reload");
    P.applyGraphData(older);
    const next = P.serializeGraph();
    const film = next.nodes[0];
    ok(film.type==="transitionimage" && film.fields.effect===type && film.name==="Reveal", type+" keeps its effect and name");
    ok(film.fields[key]===fit && film.fields.hold===0 && older.nodes[0].fields.fit===fit, type+" keeps its framing and explicit zero without changing the original");
    P.applyGraphData(next);
    ok(norm(P.serializeGraph())===norm(next), type+" is only migrated once");
    const source = { id:"n2", type:"text", x:-240, y:0, fields:{text:fit} };
    const link = { id:"l1", from:{node:"n2",port:"text"}, to:{node:"n1",port:"fit"} };
    P.applyGraphData({...older, nodes:[...older.nodes,source], links:[link]});
    const wired = P.serializeGraph();
    ok(wired.links[0]?.to.port===key && link.to.port==="fit", type+" migrates the right picture-fit wire without editing the source");
    P.applyGraphData(wired);
    ok(norm(P.serializeGraph())===norm(wired), type+" keeps the picture-fit wire through a second reload");
  }
  const futureNode = {
    id: "n5", type: "constructor", x: 0, y: 0,
    fields: { image: "https://fixture.invalid/future-image", custom: { mode: "opaque" } },
    futureMetadata: { version: 2 },
  };
  const futureWire = { id: "l3", from: { node: "n1", port: "text" }, to: { node: "n5", port: "in" } };
  const legacy = {
    nodes: [
      { id: "n2", type: "audio", x: 0, y: 0, fields: { text: "sing" } },   // ALIAS audio→tts
      futureNode,                                                        // unsupported → inert card
      { id: "n7", type: "music", x: 0, y: 0, fields: {} },                 // music: header text→prompt
      { id: "n1", type: "text", x: 0, y: 0, fields: { text: "hi" } },
    ],
    links: [
      { id: "l1", from: { node: "n1", port: "text" }, to: { node: "n7", port: "text" } }, // music text→prompt
      { id: "l2", from: { node: "n1", port: "text" }, to: { node: "n2", port: "text" } }, // tts text→prompt
      futureWire,
      { id: "l9", from: { node: "n1", port: "text" }, to: { node: "n1", port: "x" } },    // both survive → keep
    ],
    nid: 0, lid: 0,
  };
  ctx.graph = { nodes: [], links: [] };
  P.applyGraphData(legacy);
  const g = ctx.graph;
  const byId = (id) => g.nodes.find((n) => n.id === id);

  ok(g.nodes.length === 4 && byId("n5")?._unsupportedNode, "unsupported authored type must get an inert card");
  ok(byId("n2") && byId("n2").type === "tts", "legacy 'audio' node must be aliased to 'tts'");
  ok(g.links.length === 4, `expected all 4 links to survive, got ${g.links.length}`);
  P.save();
  const saved = JSON.parse(store.get("noodle_graph"));
  ok(JSON.stringify(saved.nodes.find(n => n.id === "n5")) === JSON.stringify(futureNode),
     "autosave must preserve the unsupported node type, fields and additional properties");
  ok(JSON.stringify(saved.links.find(l => l.id === "l3")) === JSON.stringify(futureWire),
     "autosave must preserve the unsupported node's connections");
  const sharedNode = P.shareableGraph().nodes.find(n => n.id === "n5");
  ok(sharedNode.type === futureNode.type && sharedNode.x === futureNode.x && sharedNode.y === futureNode.y
     && Object.keys(sharedNode.fields).length === 0 && !("futureMetadata" in sharedNode),
     "share packing must preserve the unsupported node's identity and placement while excluding opaque data");
  const startNotices = notices.length;
  P.runAll();
  await P.runGroup(["n7"]);
  const runNotices = notices.slice(startNotices);
  ok(runNotices.length === 2 && runNotices.every(({ message, kind }) => kind === "err" &&
     /Unsupported node type "constructor" \(node n5\).*version of nanoodle/.test(message)),
     "Run and branch Play must both stop before auth or execution and name the unsupported node");
  const l1 = g.links.find((l) => l.id === "l1"), l2 = g.links.find((l) => l.id === "l2");
  ok(l1 && l1.to.port === "prompt", "music node's header 'text' link must migrate to the 'prompt' port");
  ok(l2 && l2.to.port === "prompt", "tts (ex-audio) node's 'text' link must migrate to the 'prompt' port");
  // counters must clear the highest EXISTING id so a fresh node/link can't collide
  ok(ctx.nid === 8, `nid must rebuild above max node id (n7 → expected 8, got ${ctx.nid})`);
  ok(ctx.lid === 10, `lid must rebuild above max link id (l9 → expected 10, got ${ctx.lid})`);
}

// Imported wire IDs must round trip as unique strings without changing endpoints or order.
{
  const max = Number.MAX_SAFE_INTEGER;
  const links = [undefined, "l1", "repeated", "repeated", 17, " ", `l${max}`].map((id, i) => ({
    ...(id === undefined ? {} : {id}),
    from: {node: "n1", port: "text"},
    to: {node: "n2", port: `input${i}`},
  }));
  const graph = {nodes: [
    {id: "n1", type: "text", fields: {}}, {id: "n2", type: "llm", fields: {}},
  ], links, lid: max};
  const importBefore = JSON.stringify(graph);
  const endpoints = links.map(l => [l.from, l.to]);
  P.applyGraphData(graph);
  const saved = JSON.parse(JSON.stringify(P.serializeGraph()));
  const ids = saved.links.map(l => l.id);
  ok(ids.join(",") === `l2,l1,repeated,l3,l4,l5,l${max}`, "repair reserves all authored strings and wraps the counter without collisions");
  ok(ctx.lid === 6, `next repaired wire counter is 6, got ${ctx.lid}`);
  ok(JSON.stringify(saved.links.map(l => [l.from, l.to])) === JSON.stringify(endpoints), "repair preserves every endpoint and the link order");
  ok(JSON.stringify(graph) === importBefore, "repair leaves the imported source records untouched");
  P.applyGraphData(saved);
  ok(JSON.stringify(P.serializeGraph().links) === JSON.stringify(saved.links), "reloading never reassigns repaired IDs");
  P.applyGraphData(graph);
  ok(JSON.stringify(P.serializeGraph().links) === JSON.stringify(saved.links), "repair is deterministic on repeated import");
  P.applyGraphData({...graph, lid: max + 1});
  ok(JSON.stringify(P.serializeGraph().links) === JSON.stringify(saved.links), "an unsafe saved counter cannot break wire repair");
}

// ===========================================================================
// 3) AUTOSAVE-WIPE PROTECTION
//    A malformed node must fail before applying a new canvas or saving its state.
// ===========================================================================
{
  const good = { v: 1, nodes: [{ id: "n1", type: "text", x: 0, y: 0, fields: { text: "keep me" }, w: 200, sizes: {} }], links: [], nid: 2, lid: 1 };
  const goodJson = JSON.stringify(good);
  const b64 = (s) => P.bytesToB64url(new TextEncoder().encode(s));

  // A malformed node cannot partially replace the mounted workflow or its saved copy.
  P.applyGraphData(good);
  const previousCanvas = ctx.graph;
  for (const [invalid, message] of [[null, "must be an object"], [{ type: "text" }, "invalid id"], [{ id: "bad" }, "invalid type"]]) {
    const malformed = { ...good, nodes: [...good.nodes, invalid] };
    let error;
    try { P.applyGraphData(malformed); } catch (e) { error = e; }
    ok(error?.code === "invalid-node-record" && error.message.includes("node at position 2") && error.message.includes(message), "direct apply identifies the malformed node record");
    ok(ctx.graph === previousCanvas, "direct apply keeps the live canvas on node validation failure");

    const invalidJson = JSON.stringify(malformed);
    store.set("noodle_graph", invalidJson);
    ok(!P.load() && ctx.graph === previousCanvas && store.get("noodle_graph") === invalidJson, "persisted malformed graph is preserved for recovery without mounting it");

    store.set("noodle_graph", goodJson);
    ctx.location.hash = "#j=" + b64(invalidJson);
    ok(!(await P.loadFromHash()) && ctx.graph === previousCanvas && store.get("noodle_graph") === goodJson, "malformed shared graph preserves the canvas and its saved copy");
    ok(notices.at(-1)?.message.includes("node at position 2"), "share rejection surfaces the malformed node position");
  }

  // A malformed node list also leaves the existing autosave in place.
  store.clear(); store.set("noodle_graph", goodJson);
  ctx.location.hash = "#j=" + b64(JSON.stringify({ nodes: 5 }));
  let ret;
  try { ret = await P.loadFromHash(); } catch (e) { fail("loadFromHash threw instead of returning false on a bad payload: " + e.message); ret = null; }
  ok(ret === false, "loadFromHash must report failure (false) on a malformed payload");
  ok(store.get("noodle_graph") === goodJson, "AUTOSAVE WIPE: a malformed share link overwrote the saved graph with an empty/partial one");

  // positive control: a WELL-FORMED payload DOES run save() (proves the negative test can catch a regression)
  const fresh = { v: 1, nodes: [{ id: "n1", type: "text", x: 1, y: 2, fields: { text: "new" }, w: 200, sizes: {} }, { id: "n2", type: "llm", x: 3, y: 4, fields: {}, w: 260, sizes: {} }], links: [], nid: 3, lid: 1 };
  store.clear(); store.set("noodle_graph", goodJson);
  ctx.location.hash = "#j=" + b64(JSON.stringify(fresh));
  const ret2 = await P.loadFromHash();
  ok(ret2 === true, "loadFromHash must succeed on a valid #j= payload");
  const saved = store.get("noodle_graph");
  ok(saved && saved !== goodJson, "a valid share link must autosave the new graph (save() should have run)");
  try { ok(saved && JSON.parse(saved).nodes.length === 2, "the autosaved graph must be the newly-applied one (2 nodes)"); } catch (_) { fail("autosaved graph is not valid JSON after a share link"); }
}

// An old public 3D stub must stay detached across the autosave it creates.
// A private handoff still needs its legacy node-ID fallback.
{
  const modelFile = { name: "model.ply", size: 118 };
  const graph = { nodes: [{ id: "n1", type: "mupload", fields: { model: "", modelFile } }], links: [] };
  const json = JSON.stringify(graph);
  const pack = value => P.bytesToB64url(new TextEncoder().encode(value));
  for (const [hash, detached] of [
    ["#j=" + pack(json), true],
    ["#g=" + P.bytesToB64url(await P.gzip(json)), true],
    ["#ga=u" + pack(JSON.stringify({ graph })), false],
  ]) {
    ctx.location.hash = hash;
    ok(await P.loadFromHash(), "3D workflow must load via " + hash.split("=")[0]);
    const saved = JSON.parse(store.get("noodle_graph"))?.nodes[0]?.fields?.modelFile;
    ok(saved?.name === modelFile.name && saved.size === modelFile.size &&
      (detached ? saved.key === null : !Object.hasOwn(saved, "key")),
    "3D file metadata must reflect whether the workflow came from a public link");
  }
}

// ===========================================================================
// 4) PACKING ROUND-TRIP (compressed #g= + uncompressed #j= fallback)
// ===========================================================================
{
  // direct primitive check: >64KB byte array survives the 0x8000-chunked base64 round-trip byte-exact
  const N = 100003;
  const arr = new Uint8Array(N);
  for (let i = 0; i < N; i++) arr[i] = (i * 37 + 11) & 0xff;
  const back = P.b64urlToBytes(P.bytesToB64url(arr));
  let byteExact = back.length === N;
  for (let i = 0; byteExact && i < N; i++) if (back[i] !== arr[i]) byteExact = false;
  ok(byteExact, "bytesToB64url/b64urlToBytes corrupted a >64KB byte array (0x8000 chunk boundary)");

  // a media-bearing graph big enough to exceed 64KB (text field is NOT blanked by shareableGraph)
  const big = "x".repeat(70000);
  ctx.graph = {
    nodes: [
      { id: "n1", type: "text", x: 0, y: 0, fields: { text: big }, w: 200, sizes: {} },
      { id: "n2", type: "upload", x: 0, y: 0, fields: { image: "data:image/png;base64,AAAA" }, w: 200, sizes: {} },
    ],
    links: [],
  };
  ctx.nid = 3; ctx.lid = 1; ctx.pendingAppId = null;
  const want = JSON.stringify(P.shareableGraph());        // exactly what buildShareUrl packs
  ok(want.length > 65536, "fixture is not >64KB — chunking path not exercised");

  // (a) CompressionStream present → #g= (gzipped); decode via gunzip must byte-match
  ctx.CompressionStream = CompressionStream;
  const urlG = await P.buildShareUrl();
  ok(urlG.includes("#g="), "with CompressionStream present, buildShareUrl should emit a gzipped #g= link, got: " + urlG.slice(0, 40));
  const payloadG = urlG.split("#g=")[1];
  const jsonG = await P.gunzip(P.b64urlToBytes(payloadG));
  ok(jsonG === want, "compressed #g= share link did not round-trip byte-exact through gzip/gunzip");

  // (b) CompressionStream absent → gzip() returns null → #j= (uncompressed) fallback
  ctx.CompressionStream = undefined;
  const urlJ = await P.buildShareUrl();
  ok(urlJ.includes("#j="), "with CompressionStream absent, buildShareUrl should fall back to an uncompressed #j= link, got: " + urlJ.slice(0, 40));
  const payloadJ = urlJ.split("#j=")[1];
  const jsonJ = new TextDecoder().decode(P.b64urlToBytes(payloadJ));
  ok(jsonJ === want, "uncompressed #j= fallback did not decode back to the original graph");
  ctx.CompressionStream = CompressionStream;
}

function emit() {
  if (failures.length) process.stderr.write("✗ graph persistence / share-payload integrity broke:\n\n- " + failures.join("\n- ") + "\n");
}
if (failures.length) { emit(); process.exit(1); }
process.stdout.write("✓ graph persistence holds: legacy migrations intact, unsupported nodes retained and blocked from running, autosave protected, >64KB pack round-trips (gzip + #j= fallback).\n");
