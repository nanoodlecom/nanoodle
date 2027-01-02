#!/usr/bin/env node
/**
 * Everything the branch engine (vendor/next-action/branch.mjs) is built from.
 *
 *   node scripts/bake-branch-data.mjs --rebuild [--work DIR]   all of the below, in order: states, training, scores, ship
 *   node scripts/bake-branch-data.mjs --states DIR   states, encoded rows and per-fold tables for training
 *   node scripts/bake-branch-data.mjs --ship NET.json --data DIR --eval EVAL.json   branch-data.mjs and fixtures/branch-expect.json
 *   node scripts/bake-branch-data.mjs --corpus GRAPHS.jsonl   rewrite scripts/fixtures/branch-corpus.json
 *
 * The fixture holds node types, ports, wires, family and split. No prompts, names, models or positions.
 * Every hidden section is deleted, with its wires and all that depends on it, before anything is counted.
 * Output is deterministic: random build orders are seeded from the graph's own content.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { isMainThread } from "node:worker_threads";
import vm from "node:vm";
import { MAX_WIRES, MODES, SLOTS, beam, createBranchEngine, describe, encodeState, inputSize, layout, loadNet, readState, single } from "../vendor/next-action/branch.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const FIXTURE = join(ROOT, "scripts/fixtures/branch-corpus.json");
export const EXPECT = join(ROOT, "scripts/fixtures/branch-expect.json");   // answers the checks repeat, written by --ship
export const sha = (s) => createHash("sha256").update(s).digest("hex");
export const foldOf = (family) => Number(BigInt("0x" + sha("plan5" + family)) % 5n);
const KINDS = ["text", "image", "video", "audio", "model3d"];
// Steps that no training graph has. The engine passes over a card whose type it does not know, and the ordinary rows still
// serve it. Adding "game" made the net larger, taught it nothing and pushed "forward" below its 60% bar (2026-12-25).
// Take a step out of this list once the corpus has pipelines with it.
const UNSEEN = new Set(["collisionnet", "effectsnet", "steeringnet", "skeleton", "localskeleton", "moveset", "game", "spellforge", "livingworlds", "artdirector", "draw2d", "build3d", "trainnet", "circuit", "case", "program", "animated", "facerig", "lipsync3d", "voicenet", "animate2d", "motiondirector", "particles", "transitionimage", "transitionvideo", "dupload", "split", "compare", "splitsong", "videosound", "overlayvideo"]);
const base = (p) => p.replace(/\d+$/, "");
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// ---- ports, read from the live NODE_TYPES in index.html -------------------------
const CONFIG = new Set(["model", "url", "mode", "sep", "clip"]);            // text settings a branch must not fill by default
const OPTIONAL = new Set(["inpaint.image", "inpaint.mask", "slice-3d.paletteImage", "qr.image", "qr.material", "qr.background", "lettering.material", "lettering.background", "vlettering.video", "vlettering.background", "vlettering.audio", "vlettering.material", "model3d.image", "endpoint.text", "endpoint.image", "endpoint.audio", "endpoint.video"]);
const ONE_OF = new Set(["cleanvoice.audio", "cleanvoice.video"]);           // at least one must be wired
/** Input rows are [name, kind, flags]: r required, o one of these, g needs a capable model, x a setting. "img#" = img1, img2...; "image*" = image, image2... */
export function readPorts(html = readFileSync(join(ROOT, "index.html"), "utf8"), said = {}) {
  const cut = (head) => { const s = html.indexOf(head), e = html.indexOf("\n};", s); if (s < 0 || e < 0) throw new Error("index.html no longer has " + head); return html.slice(s + head.length - 1, e + 2); };
  const known = { framePorts: () => [{ name: "frame1", type: "image" }], endpointOutPort: () => ({ name: "text", type: "text" }), model3dOutputPorts: () => [{ name: "model", type: "model3d" }], modelFieldHTML: () => "", slicePresetValues: () => ({}), decideMode: (f) => f.mode || "yesno", DECIDE_MODES: [], SIZES: [], Object, Array, String, Number, Math, JSON, parseInt, parseFloat, RegExp, Boolean };
  const env = new Proxy({}, { has: (_, k) => typeof k === "string", get: (_, k) => (k === Symbol.unscopables ? undefined : k in known ? known[k] : () => "") });
  const T = vm.runInNewContext(`(function(env){ with(env){ return (${cut("const NODE_TYPES = {")}); } })`)(env);
  const AUDIO = vm.runInNewContext("(" + cut("const AUDIO_PARAMS = {") + ")");
  const ins = {}, outs = {};
  for (const [k, t] of Object.entries(T)) {
    if (t.note || UNSEEN.has(k)) continue;
    const rows = (t.inputs || []).map((p) => { const id = k + "." + p.name; return [p.name, p.type, ONE_OF.has(id) ? "o" : OPTIONAL.has(id) ? "" : "r"]; });
    if (t.imageInputs === "vision") rows.push(["img#", "image", "g"]); else if (t.imageInputs) rows.push(["image*", "image", "r"]);
    if (t.videoInputs) rows.push(["vid#", "video", "r"]);
    if (t.audioInputs) rows.push(["audio*", "audio", "r"]);
    if (t.meshInputs) rows.push(["mesh*", "model3d", "r"]);
    if (t.audioInput) rows.push(["audio", "audio", "g"]);
    if (t.videoInput) rows.push(["video", "video", "g"]);
    if (t.refInputs) rows.push(["ref#", "image", "g"]);
    if (t.endFrame) rows.push(["endframe", "image", "g"]);
    if (t.charInput) rows.push(["image", "image", "g"]);
    if (t.backgroundInput) rows.push(["background", "image", "g"]);
    if (t.keyframeInput) rows.push(["keyframe", "image", "g"]);
    if (k === "model3d") rows.push(["model", "model3d", "g"]);
    if (k !== "text" && k !== "choice") {
      let body = ""; try { body = t.body({ id: "n1", type: k, fields: {} }) || ""; } catch { /* a stub could not draw this card */ }
      const re = k === "endpoint" ? /<(?:textarea|input|select)\b[^>]*\bdata-(?:f|pf)="([^"]+)"/g : /<textarea\b[^>]*\bdata-(?:f|pf)="([^"]+)"/g;
      const f = [...body.matchAll(re)].map((m) => m[1]).filter((n) => n !== "extraJson" && !(k === "endpoint" && ["auth", "size"].includes(n)));
      if (AUDIO[k]) f.push("prompt", ...AUDIO[k].filter((q) => q.type === "textarea").map((q) => q.id));
      if (t.modelKind) f.push("model");
      for (const n of [...new Set(f)].sort((a, b) => (b === "prompt") - (a === "prompt"))) rows.push([n, "text", CONFIG.has(n) ? "x" : ""]);
    }
    ins[k] = rows; outs[k] = (typeof t.outputs === "function" ? t.outputs({ type: k, fields: {} }) : t.outputs).map((p) => [p.name, p.type]);
  }
  // An input that most example cards leave empty is not one a new card needs, such as a port added after they were made.
  const graphs = usableCorpus({ ins, outs }).graphs.filter((g) => g.split !== "test");
  said.demoted = [];
  for (const [type, rows] of Object.entries(ins)) for (const row of rows.filter((r) => r[2] === "r")) {
    const [name] = row, on = (port) => (/[#*]$/.test(name) ? base(port) === name.slice(0, -1) : port === name);
    let cards = 0, wired = 0;
    for (const g of graphs) g.types.forEach((t, i) => { if ((t === "decide-branch" ? "decide" : t) !== type) return; cards++; wired += g.wires.some((w) => w[2] === i && on(w[3])); });
    if (2 * wired < cards) { row[2] = ""; said.demoted.push(`${type}.${name} (${wired} of ${cards})`); }
  }
  return { types: Object.keys(ins), kinds: KINDS, ins, outs };
}

// ---- corpus ---------------------------------------------------------------------
function writeCorpus(from) {
  const graphs = readFileSync(from, "utf8").trim().split("\n").map((l) => JSON.parse(l)).map((r) => {
    const keep = r.nodes.filter((n) => n.type !== "comment"), at = new Map(keep.map((n, i) => [n.id, i]));
    const wires = r.links.filter((l) => at.has(l.from.node) && at.has(l.to.node)).map((l) => [at.get(l.from.node), l.from.port, at.get(l.to.node), l.to.port]);
    wires.sort((a, b) => a[2] - b[2] || byText(a[3], b[3]) || a[0] - b[0] || byText(a[1], b[1]));
    return { family: r.family, split: r.split, types: keep.map((n) => n.type), wires };
  }).filter((g) => g.types.length);
  const text = graphs.map((g) => JSON.stringify(g)).sort();
  writeFileSync(FIXTURE, `{"note":"Public nanoodle example graphs (MIT). Wires are [from node, output, to node, input].","graphs":[\n${text.join(",\n")}\n]}\n`);
  return graphs.length;
}
export const readCorpus = () => JSON.parse(readFileSync(FIXTURE, "utf8")).graphs;
/**
 * The example graphs as today's ports allow. A card of a type that is gone, or fed through a port that is gone, goes
 * the way of a hidden section: with its wires and everything that depends on it. So a removed or renamed thing costs
 * examples, not the rebuild.
 */
export function usableCorpus({ ins, outs }, graphs = readCorpus()) {
  const typeOf = (t) => (t === "decide-branch" ? "decide" : t), dropped = { cards: 0, wires: 0 };
  // some cards grow outputs that the type does not list
  const grows = (t, p) => (t === "vframes" && /^frame\d+$/.test(p)) || (t === "decide" && (p === "yes" || p === "no")) || (t === "endpoint" && KINDS.includes(p));
  const has = (from, p, to, q) => (outs[from].some((o) => o[0] === p) || grows(from, p)) && ins[to].some((i) => (/[#*]$/.test(i[0]) ? base(q) === i[0].slice(0, -1) : q === i[0]));
  const kept = graphs.map((g) => {
    const gone = new Set();
    g.types.forEach((t, i) => { if (!ins[typeOf(t)]) gone.add(i); });
    for (const [a, p, b, q] of g.wires) if (ins[typeOf(g.types[a])] && ins[typeOf(g.types[b])] && !has(typeOf(g.types[a]), p, typeOf(g.types[b]), q)) gone.add(b);
    for (let n = -1; n !== gone.size;) { n = gone.size; for (const [a, , b] of g.wires) if (gone.has(a)) gone.add(b); }
    if (!gone.size) return g;
    const at = new Map(g.types.map((_, i) => i).filter((i) => !gone.has(i)).map((i, j) => [i, j])), wires = g.wires.filter((w) => at.has(w[0]) && at.has(w[2]));
    dropped.cards += gone.size; dropped.wires += g.wires.length - wires.length;
    return { ...g, types: g.types.filter((_, i) => at.has(i)), wires: wires.map(([a, p, b, q]) => [at.get(a), p, at.get(b), q]) };
  }).filter((g) => g.types.length);
  return { graphs: kept, dropped };
}
/** What a rebuild had to give up, for the person running it. */
export function portNotes() {
  const said = {}, { dropped } = usableCorpus(readPorts(undefined, said));
  return `${dropped.cards} example cards and ${dropped.wires} wires dropped (their type or port is gone); inputs made optional because under half the examples wire them: ${said.demoted.join(", ") || "none"}`;
}

// ---- states ---------------------------------------------------------------------
function random(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function parse(g, ports) {
  const n = g.types.length, type = g.types.map((t) => (t === "decide-branch" ? "decide" : t)), up = g.types.map(() => new Set()), down = g.types.map(() => new Set());
  const kind = (i, p) => (ports.outs[type[i]].find((q) => q[0] === p) || [0, /^frame\d+$/.test(p) ? "image" : p === "yes" || p === "no" ? "text" : p])[1];
  const wires = g.wires.map(([a, p, b, q]) => { up[b].add(a); down[a].add(b); return { a, p, b, q, k: kind(a, p) }; });
  const near = (next, from) => { const s = new Set(), todo = [...from]; while (todo.length) for (const m of next[todo.pop()]) if (!s.has(m)) { s.add(m); todo.push(m); } return s; };
  return { g, n, type, wires, up, down, anc: type.map((_, i) => near(up, [i])), desc: type.map((_, i) => near(down, [i])) };
}
function buildOrder(G, rnd) {
  const left = G.up.map((s) => s.size), ready = [], out = [];
  left.forEach((v, i) => { if (!v) ready.push(i); });
  while (ready.length) { const v = ready.splice(Math.floor(rnd() * ready.length), 1)[0]; out.push(v); for (const w of [...G.down[v]].sort((a, b) => a - b)) if (!--left[w]) ready.push(w); }
  return out;
}
/** First consumer v, the ancestors it is missing, then downstream while at most four nodes are new. */
function grow(G, have, v) {
  const missing = (w, more) => [w, ...G.anc[w]].filter((i) => !have.has(i) && !more.has(i)), B = new Set(missing(v, new Set()));
  if (B.size > SLOTS) return null;
  for (let front = v; ;) {
    let best = null;
    for (const w of [...G.down[front]].sort((a, b) => a - b)) { if (have.has(w) || B.has(w)) continue; const add = missing(w, B); if (B.size + add.length <= SLOTS && (!best || add.length < best[1].length)) best = [w, add]; }
    if (!best) return B;
    best[1].forEach((i) => B.add(i)); front = best[0];
  }
}
/** The canvas a person would see: `keep` in build order, plus the wires among those nodes. */
export function canvas(g, keep, query) {
  const s = new Set(keep), links = g.wires.filter(([a, p, b, q]) => s.has(a) && s.has(b)).map(([a, p, b, q]) => ({ from: { node: "n" + a, port: p }, to: { node: "n" + b, port: q } }));
  const open = (query.mode === "between" ? query.b : query.to?.node), nodes = keep.map((i) => {
    const node = { id: "n" + i, type: g.types[i] };
    // frame count is known only from wires that are still there
    if (node.type === "vframes") node.outputs = [...new Set(["frame1", ...links.filter((l) => l.from.node === node.id).map((l) => l.from.port), ...(query.from?.node === node.id ? [query.from.port] : [])])].sort((a, b) => a.slice(5) - b.slice(5)).map((p) => [p, "image"]);
    if (node.id === open) node.inputs = "all";
    return node;
  });
  return { nodes, links };
}
/** `graph` with whole other example graphs placed beside it, unwired to it and older than its own cards: a busy canvas. */
export function beside(graph, others) {
  const nodes = [], links = [];
  others.forEach((g, j) => {
    const o = canvas(g, g.types.map((_, i) => i), { mode: "next" }), id = (n) => "x" + j + n;
    for (const n of o.nodes) nodes.push({ ...n, id: id(n.id), x: 5000 + 900 * j });
    for (const l of o.links) links.push({ from: { node: id(l.from.node), port: l.from.port }, to: { node: id(l.to.node), port: l.to.port } });
  });
  return { nodes: [...nodes, ...graph.nodes], links: [...links, ...graph.links] };
}
/** `count` graphs of other families, the same ones every time for state number `i`. */
export function unrelated(graphs, i, count, family) {
  const out = [];
  for (let q = 0; out.length < count; q++) { const g = graphs[(i * 7 + q * 13 + 5) % graphs.length]; if (g.family !== family) out.push(g); }
  return out;
}
/** `inputs: "all"` in a stored state means every declared socket is open; the live editor passes the enabled ones. */
export function openSockets(graph, ports) {
  return { links: graph.links, nodes: graph.nodes.map((n) => (n.inputs === "all" ? { ...n, inputs: ports.ins[n.type === "decide-branch" ? "decide" : n.type].flatMap(([name]) => (/[#*]$/.test(name) ? Array.from({ length: 16 }, (_, i) => (name.endsWith("*") && !i ? name.slice(0, -1) : name.slice(0, -1) + (i + 1))) : [name])) } : n)) };
}
/** Authored nodes H -> { template, branch } as seen from the canvas. */
function authored(G, H, have, q, spec) {
  const L = layout(spec), t = new Array(L.size).fill(0).fill(-1, 0, SLOTS), slot = new Map(), left = new Set(H), links = [];
  const inn = (i) => G.wires.filter((w) => w.b === i), over = [];
  const pair = (i, j) => (j * (j - 1)) / 2 + i, isA = (w) => q.a === w.a && (q.mode === "between" || (q.mode === "forward" && w.p === q.port));
  while (left.size) {
    const rank = [...left].filter((i) => inn(i).every((w) => !left.has(w.a))).map((i) => [spec.types.indexOf(G.type[i]), inn(i).map((w) => (slot.has(w.a) ? "s" + slot.get(w.a) : isA(w) ? "@" : "~" + w.k) + w.q).sort().join(), i]);
    rank.sort((a, b) => a[0] - b[0] || byText(a[1], b[1]) || a[2] - b[2]);
    const [ty, , i] = rank[0], j = slot.size; left.delete(i); t[j] = ty;
    for (const w of inn(i)) {
      const at = slot.has(w.a) ? L.p + pair(slot.get(w.a), j) : isA(w) ? L.a + j : L.e + j * L.groups + spec.groups.findIndex((g) => g.includes(w.k));
      t[at]++; links.push({ from: slot.has(w.a) ? { new: slot.get(w.a), port: w.p } : { node: "n" + w.a, port: w.p }, to: { new: j, port: w.q } });
    }
    slot.set(i, j);
  }
  for (const w of G.wires) if (slot.has(w.a) && ((q.mode === "backward" && w.b === q.a && w.q === q.port) || (q.mode === "between" && w.b === q.b))) { t[L.b + slot.get(w.a)]++; links.push({ from: { new: slot.get(w.a), port: w.p }, to: { node: "n" + w.b, port: w.q } }); }
  for (let i = L.a; i < L.size; i++) if (t[i] > MAX_WIRES) { over.push(t[i]); t[i] = MAX_WIRES; }
  return { t, branch: { nodes: t.slice(0, SLOTS).filter((v) => v >= 0).map((v) => ({ type: spec.types[v] })), links }, over: over.length > 0 };
}
/** All states of one graph. A state is { mode, keep, query, variant, truth }. Equal canvases are kept once unless `repeats`. */
export function graphStates(g, spec, { repeats = false } = {}) {
  const G = parse(g, spec), seed = parseInt(sha(JSON.stringify([g.types, g.wires])).slice(0, 8), 16), rnd = random(seed), out = [], had = new Set(), skipped = { forward: 0, backward: 0, between: 0 };
  const orders = [0, 1, 2].map(() => buildOrder(G, rnd));
  const put = (mode, variant, keep, query, truths, q) => {
    const id = JSON.stringify([query, [...keep].sort((a, b) => a - b)]); if (mode !== "next" && !repeats && had.has(id)) return; had.add(id);
    out.push({ mode, variant, keep, query, q, truths });
  };
  orders.forEach((o, rep) => {
    for (let i = 0; i < o.length; i++) {
      const have = new Set(o.slice(0, i)), ready = [...Array(G.n).keys()].filter((v) => !have.has(v) && [...G.up[v]].every((u) => have.has(u)));
      put("next", "order" + rep, o.slice(0, i), { mode: "next", selectedId: null }, [new Set([o[i]])], { ready: [...new Set(ready.map((v) => spec.types.indexOf(G.type[v])))].sort((a, b) => a - b) });
    }
  });
  for (let u = 0; u < G.n; u++) for (const port of [...new Set(G.wires.filter((w) => w.a === u).map((w) => w.p))].sort(byText)) {
    const eat = [...new Set(G.wires.filter((w) => w.a === u && w.p === port).map((w) => w.b))].sort((a, b) => a - b);
    for (const o of orders) {
      const at = o.indexOf(u) + 1, last = Math.max(...eat.map((v) => o.indexOf(v))), cuts = [at];
      if (last > at) cuts.push(at + 1 + Math.floor(rnd() * (last - at)));     // the same drag, made later in the build
      cuts.forEach((cut, i) => {
        const keep = o.slice(0, cut), have = new Set(keep), truths = eat.filter((v) => !have.has(v)).map((v) => grow(G, have, v)).filter((B) => B || (skipped.forward++, false));
        if (truths.length) put("forward", i ? "later" : "fresh", keep, { mode: "forward", from: { node: "n" + u, port } }, truths, { mode: "forward", a: u, port });
      });
    }
  }
  for (const w of G.wires) {
    const chain = new Set([w.a, ...G.anc[w.a]]), query = { mode: "backward", to: { node: "n" + w.b, port: w.q, kind: w.k } }, q = { mode: "backward", a: w.b, port: w.q };
    const add = (keep, variant) => {
      const have = new Set(keep), H = new Set([...chain].filter((i) => !have.has(i)));
      if (H.size > SLOTS) { skipped.backward++; return; }
      put("backward", variant, [...keep, w.b], query, [H], q);
    };
    const gone = new Set([...chain, ...[...chain].flatMap((i) => [...G.desc[i]])]);
    add(orders[0].filter((i) => !gone.has(i)), "bare");
    for (const o of orders) { const end = o.indexOf(w.a); add(o.slice(0, end), "shared"); add(o.slice(0, Math.floor(rnd() * (end + 1))), "early"); }
  }
  for (let a = 0; a < G.n; a++) for (const b of [...G.desc[a]].sort((x, y) => x - y)) {
    const mid = new Set([...G.desc[a]].filter((i) => G.anc[b].has(i))); if (!mid.size) continue;
    if (mid.size > 3) { skipped.between++; continue; }
    const gone = new Set([...mid].flatMap((i) => [i, ...G.desc[i]])); gone.delete(b);
    const o = orders[0].filter((i) => !gone.has(i)), query = { mode: "between", a: "n" + a, b: "n" + b }, q = { mode: "between", a, b };
    put("between", "all", o, query, [mid], q);
    put("between", "lean", o.filter((i) => i === b || G.anc[b].has(i)), query, [mid], q);
  }
  return { skipped, states: out.map(({ q, truths, ...s }) => {
    const have = new Set(s.keep);
    const list = truths.map((H) => (s.mode === "next" ? { t: single(spec.types.indexOf(G.type[[...H][0]]), spec), branch: { nodes: [{ type: G.type[[...H][0]] }], links: [] } } : authored(G, H, have, q, spec)));
    return { ...s, ...(q.ready ? { ready: q.ready } : {}), truth: list };
  }) };
}
/**
 * A hand-written template, for checks that must not depend on what a net learned. `types` are the new cards in build
 * order; `from` lists cards wired from the anchor, `chain` [i, j] wires between new cards, `uses` [card, kind] wires
 * from cards already on the canvas, `into` cards wired to the target.
 */
export function template(spec, types, { from = [], chain = [], uses = [], into = [] } = {}) {
  const L = layout(spec), t = single(0, spec);
  types.forEach((type, j) => { t[j] = spec.types.indexOf(type); });
  for (const j of from) t[L.a + j]++;
  for (const [i, j] of chain) t[L.p + (j * (j - 1)) / 2 + i]++;
  for (const [j, kind] of uses) t[L.e + j * L.groups + spec.groups.findIndex((g) => g.includes(kind))]++;
  for (const j of into) t[L.b + j]++;
  return t;
}
/** Stored state -> { graph, query } for the engine. */
export const openState = (s, g, spec) => ({ query: s.query, graph: openSockets(canvas(g, s.keep, s.query), spec) });

// ---- type codes, port counts and tables -------------------------------------------
/** Eigenvectors of a symmetric matrix by cyclic Jacobi rotation, largest eigenvalue first. */
function eigen(M) {
  const n = M.length, A = M.map((r) => r.slice()), V = M.map((_, i) => M.map((_, j) => +(i === j)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      off += A[p][q] ** 2; if (Math.abs(A[p][q]) < 1e-14) continue;
      const h = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = (h < 0 ? -1 : 1) / (Math.abs(h) + Math.sqrt(h * h + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const x = A[k][p], y = A[k][q]; A[k][p] = c * x - s * y; A[k][q] = s * x + c * y; }
      for (let k = 0; k < n; k++) { const x = A[p][k], y = A[q][k]; A[p][k] = c * x - s * y; A[q][k] = s * x + c * y; }
      for (let k = 0; k < n; k++) { const x = V[k][p], y = V[k][q]; V[k][p] = c * x - s * y; V[k][q] = s * x + c * y; }
    }
    if (off < 1e-22) break;
  }
  return A.map((r, i) => [r[i], V.map((v) => v[i])]).sort((a, b) => b[0] - a[0]).map(([, v]) => { const top = v.reduce((m, x) => (Math.abs(x) > Math.abs(m) + 1e-9 ? x : m), 0); return v.map((x) => (top < 0 ? -x : x)); });
}
const unit = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
const round = (x, d = 5) => Number(x.toFixed(d));
export function typeCodes(graphs, ports, d = 8) {
  const ix = new Map(), T = ports.types, cell = new Map(), add = (t, f) => { if (!ix.has(f)) ix.set(f, ix.size); const k = T.indexOf(t) + "," + ix.get(f); cell.set(k, (cell.get(k) || 0) + 1); };
  for (const t of T) { for (const [, k] of ports.outs[t]) add(t, "k:" + k); }
  for (const g of graphs) { const G = parse(g, ports); for (const w of G.wires) { add(G.type[w.b], "i:" + G.type[w.a] + "." + base(w.q)); add(G.type[w.a], "o:" + G.type[w.b] + "." + base(w.q)); } }
  const rows = T.map((_, i) => { const r = new Array(ix.size).fill(0); for (const [k, v] of cell) { const [a, b] = k.split(",").map(Number); if (a === i) r[b] = v; } const s = r.reduce((a, b) => a + b, 0) || 1; return r.map((v) => Math.sqrt(v / s)); });
  const vec = eigen(rows.map((a) => rows.map((b) => a.reduce((s, v, i) => s + v * b[i], 0)))).slice(0, d);
  let codes = T.map((_, i) => unit(vec.map((v) => v[i])));
  const close = () => { let m = Infinity; codes.forEach((a, i) => codes.forEach((b, j) => { if (i < j) m = Math.min(m, Math.hypot(...a.map((v, k) => v - b[k]))); })); return m; };
  const rnd = random(19), gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const nudge = T.map(() => unit(Array.from({ length: d }, gauss)));
  for (let k = 0; k < 6 && close() < 0.35; k++) codes = codes.map((v, i) => unit(v.map((x, j) => x + 0.5 * nudge[i][j])));
  return codes.map((v) => v.map((x) => round(x)));
}
/** Which port a wire usually takes, most common first, counted once per family: { "image>edit": "image:image" }. */
export function portCounts(graphs, ports) {
  const size = new Map(), m = new Map(); for (const g of graphs) size.set(g.family, (size.get(g.family) || 0) + g.wires.length);
  for (const g of graphs) { const G = parse(g, ports); for (const w of G.wires) for (const s of [G.type[w.a], "*"]) { const k = s + ">" + G.type[w.b], p = w.k + ":" + base(w.q); if (!m.has(k)) m.set(k, new Map()); m.get(k).set(p, (m.get(k).get(p) || 0) + 1 / size.get(g.family)); } }
  return Object.fromEntries([...m].sort((a, b) => byText(a[0], b[0])).map(([k, v]) => [k, [...v].sort((a, b) => b[1] - a[1] || byText(a[0], b[0])).map(([p]) => p).join(" ")]));
}
/** Wires from other existing outputs are counted as text and as everything else. One count for both lost over 5% of authored branches. */
export const GROUPS = [["text"], ["image", "video", "audio", "model3d"]];
export const makeSpec = (ports, trainGraphs, groups = GROUPS) => ({ ...ports, groups, codes: typeCodes(trainGraphs, ports), ports: portCounts(trainGraphs, ports) });
/** Family-weighted counts of stored branches, backing off from the anchor type to its kind. */
export function makeTables(states, spec) {
  const bank = spec.types.map((_, i) => single(i, spec)), at = new Map(), tab = { next: {}, forward: {}, backward: {}, between: {} }, size = new Map();
  const index = (t) => { const k = t.join(); if (!at.has(k)) { at.set(k, bank.length); bank.push(t); } return at.get(k); };
  const bump = (m, k, i, w) => { m[k] ||= new Map(); m[k].set(i, (m[k].get(i) || 0) + w); };
  for (const s of states) size.set(s.mode + s.family, (size.get(s.mode + s.family) || 0) + 1);
  for (const s of states) {
    const w = 1 / size.get(s.mode + s.family);
    for (const { t } of s.truth) {
      if (s.mode === "next") { bump(tab.next, s.last, t[0], 1 / 3); bump(tab.next, "*", t[0], 1 / 3); continue; }
      const i = index(t), keys = s.mode === "between" ? [s.key, "*|" + s.key.split("|")[1], "*|*"] : [s.key, "*|" + s.key.split("|")[1]];
      for (const k of keys) bump(tab[s.mode], k, i, w);
    }
  }
  for (const m of MODES) for (const k of Object.keys(tab[m]).sort()) {
    const all = [...tab[m][k]].sort((a, b) => b[1] - a[1] || a[0] - b[0]), sum = m === "next" && k === "*" ? all.reduce((s, q) => s + q[1], 0) : 1;
    tab[m][k] = all.map(([i, w]) => [i, round(w / sum)]);
  }
  return { bank, tables: tab };
}
/** Every state of the wanted splits, with its table key and authored branches. */
export function allStates(graphs, spec, opts) {
  const out = [], skipped = { forward: 0, backward: 0, between: 0 };
  graphs.forEach((g, i) => {
    const r = graphStates(g, spec, opts); for (const k in skipped) skipped[k] += r.skipped[k];
    for (const s of r.states) {
      const { graph, query } = openState(s, g, spec), c = readState(graph, query, spec); if (!c) throw new Error("unreadable state");
      const type = (n) => (n.type === "decide-branch" ? "decide" : n.type), extra = s.mode === "next" ? { last: c.nodes.length ? type(c.nodes[c.nodes.length - 1]) : "^" } : { key: type(c.a) + "|" + (c.b ? type(c.b) : c.kind) };
      out.push({ g: i, family: g.family, ...extra, ...s, truth: s.truth.map((q) => { const b = describe(structuredClone(q.branch), c); return { t: q.t, types: b.types, edges: b.edges, ...(q.over ? { over: true } : {}), links: q.branch.links, nodes: q.branch.nodes }; }) });
    }
  });
  return { states: out, skipped };
}

// ---- files ------------------------------------------------------------------------
const f32 = (rows, n) => { const b = Buffer.alloc(rows.length * n * 4); rows.forEach((r, i) => { for (let j = 0; j < n; j++) b.writeFloatLE(r[j], 4 * (i * n + j)); }); return b; };
function writeStates(dir) {
  mkdirSync(dir, { recursive: true });
  const ports = readPorts(), graphs = usableCorpus(ports).graphs, dev = graphs.filter((g) => g.split !== "test"), hash = {};
  const save = (name, data) => { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), data); hash[name] = sha(data); };
  const plain = { ...ports, groups: GROUPS, codes: ports.types.map(() => [0]), ports: {} };
  const { states, skipped } = allStates(dev, plain);
  save("graphs.dev.json", JSON.stringify(dev)); save("states.dev.jsonl", states.map((s) => JSON.stringify(s)).join("\n") + "\n");
  const held = graphs.filter((g) => g.split === "test"), test = allStates(held, plain);
  save("test/graphs.json", JSON.stringify(held)); save("test/states.jsonl", test.states.map((s) => JSON.stringify(s)).join("\n") + "\n");   // written, never scored here
  const rows = states.flatMap((s, i) => s.truth.map((q) => ({ i, s, t: q.t, w: 1 / s.truth.length }))), L = layout(plain), inputs = (spec) => { const x = states.map((s) => { const o = openState(s, dev[s.g], spec); return encodeState(o.graph, o.query, spec); }); return f32(rows.map((r) => x[r.i]), inputSize(spec)); };
  save("rows.json", JSON.stringify({ rows: rows.length, types: ports.types, kinds: KINDS, groups: GROUPS, modes: MODES, template: L, families: rows.map((r) => r.s.family), state: rows.map((r) => r.i), mode: rows.map((r) => MODES.indexOf(r.s.mode)), fold: rows.map((r) => foldOf(r.s.family)), weight: rows.map((r) => round(r.w)) }));
  save("templates.i8", Buffer.from(Int8Array.from(rows.flatMap((r) => r.t)).buffer));
  for (const fold of [0, 1, 2, 3, 4, "final"]) {
    const train = dev.filter((g) => foldOf(g.family) !== fold), spec = makeSpec(ports, train), d = `fold-${fold}/`;
    save(d + "x.code.f32", inputs(spec));
    save(d + "data.json", JSON.stringify({ spec, ...makeTables(states.filter((s) => foldOf(s.family) !== fold), spec), inputSize: inputSize(spec), trainRows: rows.filter((r) => foldOf(r.s.family) !== fold).length }));
  }
  const count = (list) => Object.fromEntries(MODES.map((m) => { const q = list.filter((s) => s.mode === m); return [m, { states: q.length, families: new Set(q.map((s) => s.family)).size, targets: q.reduce((n, s) => n + s.truth.length, 0) }]; }));
  const report = { corpus: sha(readFileSync(FIXTURE)), development: count(states), test: count(test.states), skippedOverFourNodes: skipped, sha256: hash };
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(report, null, 1)); return report;
}
/** One character per entry, its value plus 48 ("/" is no node), trailing zeros dropped. unpackTemplate reads it. */
export const packTemplate = (t) => t.map((v) => String.fromCharCode(48 + v)).join("").replace(/0+$/, (z, at) => (at < SLOTS ? z.slice(0, SLOTS - at) : ""));
// ---- the bar a mode has to clear --------------------------------------------------
export const BESIDE = [0, 1, 3];   // unrelated graphs on the canvas when a mode is scored
export const FLOOR = 0.6;          // share of added cards the author also added, below which a mode stays off
export const AIM = 0.62;           // what a threshold is picked for, on the folds that do not score it
export const SELDOM = 0.05;        // a mode with rows in fewer menus than this is not worth loading

/**
 * What ships. Thresholds and scores are not typed here: scripts/eval-branch.mjs measures them and --ship copies them in.
 */
export const SHIP = {
  note: "One small autoregressive network and two count tables. No ParticleGAN network. menusWithRows and nodePrecision are what a menu shows, scored out of fold.",
  trainer: "scripts/train-branch-net.py", threads: 1,
  development: "Example-graph families, 5-fold cross-validation split by family, thresholds picked on the other folds. The test split was read once, for an earlier build; it has not checked this file.",
  between: 8,                                                                 // branches kept per entry of the between table
  modes: {
    next: { source: "table" }, forward: { source: "autoregressive" },
    backward: { source: "autoregressive" }, between: { source: "table" },
  },
};
/** What a set of scores was measured on. --ship refuses figures that no longer match. */
export const evalInputs = () => ({ corpus: sha(readFileSync(FIXTURE)), ports: sha(JSON.stringify(readPorts())), engine: sha(readFileSync(join(ROOT, "vendor/next-action/branch.mjs"))) });
/** Counted tables and a net in the shape createBranchEngine reads. */
export function engineData({ spec, bank, tables }, { net, sources, thresholds }) {
  const flat = (tab, f) => Object.fromEntries(Object.entries(tab).map(([k, l]) => [k, l.flatMap(f)])), cut = Object.fromEntries(Object.entries(tables.between).map(([k, l]) => [k, l.slice(0, SHIP.between)]));
  const kept = [...new Set(Object.values(cut).flat().map((q) => q[0]))].sort((a, b) => a - b), to = new Map(kept.map((v, i) => [v, i])), { parity, ...weights } = net || {};
  return { spec, bank: kept.map((i) => packTemplate(bank[i])).join(" "), tables: { next: sources.next === "off" ? {} : flat(tables.next, (q) => q), between: flat(cut, ([i, w]) => [to.get(i), w]) }, sources, thresholds, net: net ? weights : null };
}
/** The shipped module. Without a net: count tables only, for the modes that have one, and no thresholds. */
export function shipData(net, evaluation = null) {
  const ports = readPorts(), graphs = usableCorpus(ports).graphs.filter((g) => g.split !== "test"), spec = makeSpec(ports, graphs), { states } = allStates(graphs, spec), all = makeTables(states, spec);
  if (net && net.fold !== "final") throw new Error("the network was not trained on all development families");
  if (net) judged(net, evaluation);
  const found = (m) => evaluation?.modes[m], off = (m) => !!evaluation && found(m).threshold === null;
  const sources = Object.fromEntries(MODES.map((m) => [m, off(m) ? "off" : net || m === "between" ? SHIP.modes[m].source : m === "next" ? "table" : "off"]));
  const thresholds = Object.fromEntries(MODES.map((m) => [m, found(m)?.threshold ?? 1]));
  const { between, modes, ...about } = SHIP;
  // the figures at the worst of the three canvases, and each of them
  const record = (m) => {
    const at = Object.values(found(m).beside), worst = (k) => Math.min(...at.map((q) => q[k]));
    return { source: sources[m], threshold: thresholds[m], menusWithRows: worst("menusWithRows"), nodePrecision: worst("nodePrecision"), beside: found(m).beside };
  };
  const meta = { made: "scripts/bake-branch-data.mjs", corpus: sha(readFileSync(FIXTURE)), ...about, ...(evaluation ? { families: evaluation.families, seeds: evaluation.seeds, modes: Object.fromEntries(MODES.map((m) => [m, record(m)])) } : {}) };
  return { meta, ...engineData({ spec, ...all }, { net, sources, thresholds }) };
}
/** Refuses scores that are stale or belong to another build, and any mode switched on that they do not allow. */
export function judged(net, evaluation) {
  if (!evaluation) throw new Error("no scores: run scripts/eval-branch.mjs on the fold networks and pass --eval");
  for (const [k, v] of Object.entries(evalInputs())) if (evaluation[k] !== v) throw new Error(`the scores were measured with another ${k}; run --rebuild`);
  if (evaluation.torch !== net.torch || evaluation.steps !== net.steps) throw new Error("the scored fold networks were trained differently from this one");
  for (const m of MODES) {
    const r = evaluation.modes[m];
    if (r.threshold === null) continue;
    if (Object.keys(r.beside).join() !== BESIDE.join()) throw new Error(`refusing to ship ${m}: it was not scored beside ${BESIDE.join(", ")} other graphs`);
    for (const [b, q] of Object.entries(r.beside)) if (!(q.nodePrecision >= FLOOR && q.menusWithRows >= SELDOM)) throw new Error(`refusing to ship ${m}: beside ${b} other graphs ${(100 * q.nodePrecision).toFixed(1)}% right cards in ${(100 * q.menusWithRows).toFixed(1)}% of menus, under ${100 * FLOOR}% or ${100 * SELDOM}%. Raise its threshold or switch it off.`);
  }
}

// ---- what the checks repeat --------------------------------------------------------
const node = (id, type, x) => ({ id, type, x }), wire = (a, p, b, q) => ({ from: { node: a, port: p }, to: { node: b, port: q } });
const film = { nodes: [node("t", "text", 0), node("i", "image", 300), node("v", "ivideo", 600)], links: [wire("t", "text", "i", "prompt")] };
const talk = { nodes: [node("t", "text", 0), node("i", "image", 300), node("s", "tts", 300)], links: [wire("t", "text", "s", "prompt")] };
/** Small canvases whose answers are recorded at each ship, so a change of code alone cannot move them unseen. */
export const CASES = {
  "next, empty canvas": [{ nodes: [], links: [] }, { mode: "next", selectedId: null }],
  "forward from one prompt": [{ nodes: [node("t", "text", 0)], links: [] }, { mode: "forward", from: { node: "t" } }],
  "forward from speech beside an image": [talk, { mode: "forward", from: { node: "s" } }],
  "backward from a video's image": [{ nodes: [film.nodes[0], film.nodes[2]], links: [] }, { mode: "backward", to: { node: "v", port: "image" } }],
  "backward from an image prompt": [{ nodes: [node("i", "image", 0)], links: [] }, { mode: "backward", to: { node: "i", port: "prompt" } }],
  "between text and video": [{ nodes: [film.nodes[0], film.nodes[2]], links: [] }, { mode: "between", a: "t", b: "v" }],
  "between text and video, beside a finished image": [film, { mode: "between", a: "t", b: "v" }],
};
export function answers(data) {
  const engine = createBranchEngine(data);
  // a forward case drags the node's first output, whatever it is called today
  const named = (graph, q) => (q.from ? { ...q, from: { ...q.from, port: data.spec.outs[graph.nodes.find((n) => n.id === q.from.node).type]?.[0]?.[0] } } : q);
  return Object.fromEntries(Object.entries(CASES).map(([name, [graph, asked]]) => { const query = named(graph, asked), r = engine.compute(graph, query); return [name, query.mode === "next" ? r.votes.slice(0, 3).map((v) => v.type).join(" ") + " shown " + r.shown : r.rows.map((b) => b.key).join(" + ")]; }));
}
/** The trainer's probe rows as canvases, each with the authored answer and the probability PyTorch gave it. */
function parityRows(net, spec, dir) {
  const rows = JSON.parse(readFileSync(join(dir, "rows.json"))), graphs = JSON.parse(readFileSync(join(dir, "graphs.dev.json"))), states = readFileSync(join(dir, "states.dev.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const templates = new Int8Array(readFileSync(join(dir, "templates.i8"))), size = templates.length / rows.rows, loaded = loadNet(net), out = [];
  for (const [r, loss] of net.parity) {
    const s = states[rows.state[r]], t = [...templates.slice(r * size, (r + 1) * size)], { graph, query } = openState(s, graphs[s.g], spec);
    // a very unlikely answer is out of the search's reach, which says nothing about agreement
    if (out.length < 12 && beam(loaded, encodeState(graph, query, spec), spec, s.mode, 2000).some((q) => q[0].join() === t.join())) out.push({ graph, query, t: packTemplate(t), p: round(Math.exp(-loss), 6) });
  }
  if (out.length < 8) throw new Error("only " + out.length + " of the trainer's probe rows can be searched for; raise the probe count in the trainer");
  return out;
}
/** Writes branch-data.mjs and the fixture the checks read, from one trained net and its scores. */
export function ship({ net, data: dir, evaluation, out = join(ROOT, "vendor/next-action/branch-data.mjs"), expect = EXPECT }) {
  const data = shipData(net, evaluation), text = `/** Generated by scripts/bake-branch-data.mjs --ship. Do not edit. ${data.meta.note} */\nexport default ${JSON.stringify(data).replace(/([[,:]-?)0\./g, "$1.")};\n`;
  const fixture = `{"note":"Generated by scripts/bake-branch-data.mjs --ship, for the branch checks. Do not edit.","net":"${net.check}",\n"golden":${JSON.stringify(answers(data), null, 1)},\n"parity":[\n${parityRows(net, data.spec, dir).map((q) => JSON.stringify(q)).join(",\n")}\n]}\n`;
  writeFileSync(out, text); writeFileSync(expect, fixture);
  return `${text.length} bytes, sha256 ${sha(text)} -> ${out}`;
}

/** The whole rebuild: states, five fold nets and the final one side by side, scores, ship. */
async function rebuild(work) {
  const run = promisify(execFile), python = process.env.PYTHON || "python3", data = join(work, "data"), nets = join(work, "nets"), began = Date.now();
  const step = (text) => console.log(`[${String(Math.round((Date.now() - began) / 1000)).padStart(3)} s] ${text}`);
  step("states -> " + data);
  writeStates(data);
  console.log(portNotes());
  step(`training 6 nets with ${python} (about a minute each, side by side)`);
  await Promise.all([0, 1, 2, 3, 4, "final"].map((fold) => run(python, [join(ROOT, "scripts/train-branch-net.py"), "--data", data, "--out", nets, "--folds", String(fold)])));
  step("scoring every development state on nets that did not see its family");
  const { evaluate, table } = await import("./eval-branch.mjs"), evaluation = await evaluate({ data, nets });
  writeFileSync(join(work, "eval.json"), JSON.stringify(evaluation, null, 1) + "\n");
  console.log(table(evaluation.modes));
  step(ship({ net: JSON.parse(readFileSync(join(nets, "seed-0/fold-final.json"))), data, evaluation }));
  step("done; now run node scripts/check-branch-engine.mjs, check-branch-model.mjs and check-branch-menus.mjs");
}

if (isMainThread && process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const arg = (k) => { const i = process.argv.indexOf("--" + k); return i < 0 ? null : process.argv[i + 1]; };
  if (arg("corpus")) console.log(writeCorpus(arg("corpus")), "graphs ->", FIXTURE);
  if (arg("states")) console.log(JSON.stringify(writeStates(resolve(arg("states"))), null, 1));
  if (arg("ship")) {
    const json = (p) => JSON.parse(readFileSync(p)), need = (k) => { if (!arg(k)) throw new Error("--ship also needs --" + k); return resolve(arg(k)); };
    console.log(ship({ net: json(arg("ship")), data: need("data"), evaluation: json(need("eval")), out: arg("out") ? resolve(arg("out")) : undefined, expect: arg("expect") ? resolve(arg("expect")) : undefined }));
  }
  // not awaited: the evaluator imports this module, which has to finish loading first
  if (process.argv.includes("--rebuild")) rebuild(arg("work") ? resolve(arg("work")) : mkdtempSync(join(tmpdir(), "nanoodle-branch-"))).catch((e) => { console.error(e.stderr || e); process.exitCode = 1; });
}
