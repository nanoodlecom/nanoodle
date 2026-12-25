#!/usr/bin/env node
/** Branch engine (vendor/next-action/branch.mjs) and its data builder: ports, leaks, legality, round trip, silly rows, pipeline scope, quiet failure. */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as B from "../vendor/next-action/branch.mjs";
import * as K from "./bake-branch-data.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const assert = (ok, msg) => { if (!ok) { console.error("✗ branch-engine: " + msg); process.exit(1); } };
let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, any = (a) => a[Math.floor(rnd() * a.length)];
const ports = K.readPorts(), corpus = K.usableCorpus(ports).graphs, dev = corpus.filter((g) => g.split !== "test"), spec = K.makeSpec(ports, dev), typeOf = (t) => (t === "decide-branch" ? "decide" : t);
if (process.argv[2] === "--hash") { console.log(K.sha(JSON.stringify([spec, K.allStates(dev, spec).states]))); process.exit(0); }

// --- fixture: structure only, every wire legal in the live editor ---
for (const g of K.readCorpus()) assert(Object.keys(g).sort().join() === "family,split,types,wires", "fixture has extra fields");
{
  // what the ports no longer allow is dropped with everything downstream, and nothing else is
  const g = { family: "f", split: "train", types: ["text", "tts", "lipsync", "soundtrack", "brand-new", "image"], wires: [[0, "text", 1, "prompt"], [1, "no-such-output", 2, "audio"], [2, ports.outs.lipsync[0][0], 3, "video"], [4, "x", 5, "prompt"]] };
  const kept = K.usableCorpus(ports, [g]);
  assert(kept.graphs[0].types.join() === "text,tts" && kept.graphs[0].wires.length === 1 && kept.dropped.cards === 4 && kept.dropped.wires === 3, "dropping what the ports no longer allow: " + JSON.stringify(kept));
}
const src = readFileSync(join(ROOT, "vendor/next-action/branch.mjs"), "utf8");
assert(!/from\s+["']|import\s*\(|node:[a-z]+["']/.test(src), "branch.mjs must not import anything");

// --- determinism: two fresh processes agree with each other ---
const again = () => execFileSync(process.execPath, [fileURLToPath(import.meta.url), "--hash"], { encoding: "utf8" }).trim();
assert(again() === again(), "two processes extracted different states");

// --- leak: rewriting everything hidden leaves the canvas and the encoded bytes alone ---
const { states } = K.allStates(dev, spec), bytes = (x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength).toString("base64");
function rewriteHidden(g, s) {
  const seenNodes = new Set(s.keep), target = s.mode === "backward" ? s.query.to : null, cut = ([, , b, q]) => target && "n" + b === target.node && q === target.port;
  const types = g.types.map((t, i) => (seenNodes.has(i) ? t : any(ports.types))), extra = Array.from({ length: 3 }, () => types.push(any(ports.types)) - 1), out = (i) => (ports.outs[typeOf(types[i])][0] || ["text"])[0];
  const wires = g.wires.filter((w) => seenNodes.has(w[0]) && seenNodes.has(w[2]) && !cut(w));
  const hidden = [...types.keys()].filter((i) => !seenNodes.has(i));
  for (const h of hidden) { wires.push([any([...seenNodes, ...extra]), "text", h, "prompt"], [h, out(h), any(extra), "x" + h]); if (rnd() < 0.5 && s.keep.length) { const b = any(s.keep); if (!wires.some((w) => w[2] === b && w[3] === "zz" + h)) wires.push([h, out(h), b, "zz" + h]); } }
  if (target) wires.push([any(hidden), "text", +target.node.slice(1), target.port]);
  return { ...g, types, wires };
}
let leaks = 0, rewritten = 0; const used = {};
states.forEach((s, i) => {
  if (i % 4) return;
  const a = K.openState(s, dev[s.g], spec), b = K.openState(s, rewriteHidden(dev[s.g], s), spec); rewritten++; used[s.mode] = (used[s.mode] || 0) + 1;
  if (bytes(B.encodeState(a.graph, a.query, spec)) !== bytes(B.encodeState(b.graph, b.query, spec)) || JSON.stringify(a.graph) !== JSON.stringify(b.graph)) leaks++;
  for (const t of s.truth) for (const n of t.links.flatMap((l) => [l.from.node, l.to.node])) if (n && !a.graph.nodes.some((q) => q.id === n)) leaks++;
});
assert(leaks === 0, `${leaks} of ${rewritten} states changed when only hidden nodes changed`);
assert(Object.keys(used).length === 4, "leak test missed a mode");
// what is hidden really is gone: nothing downstream of a hidden node is still on the canvas (the node being fed excepted)
for (const s of states) { const keep = new Set(s.keep), fed = s.query.b || s.query.to?.node; for (const [a, , b] of dev[s.g].wires) if (keep.has(b) && !keep.has(a)) assert("n" + b === fed, "a node that depends on the hidden section was left in"); }

// --- round trip: authored branch -> template -> decoder -> validator, ports aside ---
assert(B.inputSize(spec) === 69, "the encoder has 69 inputs");
// A branch the author wired to another pipeline is out of reach by design, so it is counted apart.
const size = B.inputSize(spec), trip = {}, apart = {}, legalBranch = (t, graph, query) => { const c = B.readState(graph, query, spec), b = B.buildBranch(t, c); return b && B.validateBranch(b, c).ok ? b : null; };
for (const s of states) {
  const { graph, query } = K.openState(s, dev[s.g], spec), x = B.encodeState(graph, query, spec); assert(x.length === size && x.every(Number.isFinite), "encoder length");
  if (s.mode !== "next") for (const t of s.truth) {
    const seen = B.readState(graph, query, spec).seenIds;
    if (t.links.some((l) => l.from.node !== undefined && !seen.has(l.from.node))) { apart[s.mode] = (apart[s.mode] || 0) + 1; continue; }
    const b = legalBranch(t.t, graph, query), plain = (e) => e.map((q) => q.replace(/\.[^.]*$/, "").replace(/~(image|video|audio|model3d)/, "~media")).sort().join("|");
    const r = (trip[s.mode] ||= [0, 0]); r[1]++; r[0] += !!b && b.types.join() === t.types.join() && plain(b.edges) === plain(t.edges);
  }
}
for (const m of B.MODES.slice(1)) assert(trip[m][0] / trip[m][1] >= 0.95, `${m}: only ${trip[m]} authored branches survive`);
for (const t of states.slice(-50).flatMap((s) => s.truth.map((q) => q.t))) assert(B.unpackTemplate(K.packTemplate(t), spec).join() === t.join(), "packed template changed");
{
  // any number of node types: every index there is, and far more than there are, in every slot and as a count of nodes
  const many = { ...spec, types: Array.from({ length: 120 }, (_, i) => "t" + i) };
  for (let i = 0; i < many.types.length; i++) for (const t of [B.single(i, many), B.single(i, many).map((v, j) => (j < B.SLOTS ? many.types.length - 1 - i : j % 10))])
    assert(B.unpackTemplate(K.packTemplate(t), many).join() === t.join(), `a template with type ${i} of ${many.types.length} changed when packed`);
}

// --- 4,000 random templates per mode, checked without the engine's own validator ---
function problem(b, graph, query) {
  const by = new Map(graph.nodes.map((n) => [n.id, n])), end = (e) => (e.new === undefined ? by.get(e.node) : b.nodes[e.new]), id = (e) => e.node ?? "new" + e.new, taken = new Set(graph.links.map((l) => l.to.node + "." + l.to.port)), adj = new Map();
  const inKinds = (n, p) => ports.ins[typeOf(n.type)].filter(([q]) => (/[#*]$/.test(q) ? new RegExp(`^${q.slice(0, -1)}${q.endsWith("*") ? "([2-9]|1\\d)?" : "[1-9]\\d?"}$`).test(p) : q === p)).map((q) => q[1]);
  const outKind = (n, p) => (n.outputs || ports.outs[typeOf(n.type)]).find((q) => q[0] === p)?.[1] || (n.type === "vframes" && /^frame\d+$/.test(p) ? "image" : p === "yes" || p === "no" ? "text" : null);
  for (const l of [...graph.links, ...b.links]) { const f = id(l.from); if (!adj.has(f)) adj.set(f, []); adj.get(f).push(id(l.to)); }
  for (const l of b.links) {
    const f = end(l.from), t = end(l.to), at = id(l.to) + "." + l.to.port; if (!f || !t) return "missing node";
    if (!inKinds(t, l.to.port).includes(outKind(f, l.from.port))) return "kinds differ";
    if (taken.has(at)) return "input used twice"; taken.add(at);
    if (l.to.node && Array.isArray(t.inputs) && !t.inputs.includes(l.to.port)) return "socket closed";
  }
  const state = new Map(), loop = (n) => { if (state.get(n) === 1) return true; if (state.has(n)) return false; state.set(n, 1); for (const m of adj.get(n) || []) if (loop(m)) return true; state.set(n, 2); return false; };
  if ([...adj.keys()].some(loop)) return "loop";
  if (query.mode !== "next" && b.nodes.some((_, i) => !b.links.some((l) => l.from.new === i || l.to.new === i))) return "orphan node";
  const goes = (from) => { const s = new Set([from]), todo = [from]; while (todo.length) for (const m of adj.get(todo.pop()) || []) if (!s.has(m)) { s.add(m); todo.push(m); } return s; };
  if (query.mode === "forward" && !b.links.some((l) => l.from.node === query.from.node && l.from.port === query.from.port)) return "does not leave the anchor";
  if (query.mode === "backward" && !b.links.some((l) => l.to.node === query.to.node && l.to.port === query.to.port)) return "does not fill the input";
  if (query.mode === "between" && !b.nodes.some((_, i) => (goes(query.a).has("new" + i) && goes("new" + i).has(query.b)))) return "no path between";
  return null;
}
const legal = {}, L = B.layout(spec), T = spec.types.length;
for (const mode of B.MODES.slice(1)) {
  const pool = states.filter((s) => s.mode === mode); legal[mode] = 0;
  for (let k = 0; k < 4000; k++) {
    const s = any(pool), { graph, query } = K.openState(s, dev[s.g], spec), t = B.single(Math.floor(rnd() * T), spec), n = 1 + Math.floor(rnd() * (k % 2 ? 4 : 3));
    for (let j = 0; j < n; j++) t[j] = Math.floor(rnd() * T);
    for (let i = L.a; i < L.size; i++) t[i] = rnd() < (k % 2 ? 0.3 : 0.12) ? 1 + (k % 2 && Math.floor(rnd() * 3)) : 0;
    if (k % 2 === 0) { if (mode !== "backward") t[L.a] = 1; if (mode !== "forward") t[L.b + n - 1] = 1; for (let j = 1; j < n; j++) t[L.p + (j * (j - 1)) / 2 + j - 1] = 1; }
    if (mode === "backward") t.fill(0, L.a, L.a + 4); if (mode === "forward") t.fill(0, L.b);
    const b = legalBranch(t, graph, query); if (!b) continue;
    legal[mode]++; const bad = problem(b, graph, query); assert(!bad, `${mode}: random output became an illegal branch (${bad})`);
  }
  assert(legal[mode] > 40, `${mode}: too few random outputs were legal to test anything (${legal[mode]})`);
}

// --- engine: table, network and mix through one interface; broken data stays quiet ---
const f16 = (n) => Buffer.from(Uint16Array.from({ length: n }, () => (rnd() < 0.5 ? 0x8000 : 0) | ((10 + Math.floor(rnd() * 4)) << 10) | Math.floor(rnd() * 1024)).buffer).toString("base64"), layer = (n, m) => ({ in: n, out: m, W: f16(n * m), b: f16(m) });
const layers = [layer(size + 4 + 6 + L.groups + 4 * T + L.size - 4, 24), layer(24, T + 2 + B.MAX_WIRES)], net = { format: "ar-branch-v1", width: 32, layers, check: B.checksum(layers.map((l) => l.W + l.b).join("")) }, table = K.shipData(null);
assert(table.net === null && table.sources.forward === "off" && table.sources.between === "table", "without a network only the tables answer");
const graph = { nodes: [{ id: "a", type: "text", x: 0 }, { id: "b", type: "image", x: 300 }, { id: "c", type: "lipsync", x: 900 }, { id: "d", type: "llm", x: 900, inputs: ["prompt", "system"] }], links: [{ from: { node: "a", port: "text" }, to: { node: "b", port: "prompt" } }] };
const queries = [{ mode: "next", selectedId: null }, { mode: "forward", from: { node: "b", port: "image" } }, { mode: "backward", to: { node: "c", port: "audio" } }, { mode: "between", a: "b", b: "d" }];
const every = (source) => Object.fromEntries(B.MODES.map((m) => [m, source])), quiet = { next: 0, forward: 0, backward: 0, between: 0 };
for (const source of ["table", "autoregressive", "autoregressive+table"]) {
  const e = B.createBranchEngine({ ...table, net, thresholds: quiet, sources: source === "autoregressive" ? every(source) : { next: source, between: source } });
  for (const q of queries) {
    const r = e.compute(graph, q); if (r.source === "off") { assert(source !== "table" || !["next", "between"].includes(q.mode), "the table has nothing for " + q.mode); continue; }
    assert(r.source === source, `source label ${r.source}, wanted ${source}`); assert(r.rows.length <= B.MAX_ROWS[q.mode], "too many rows");
    assert(new Set(r.rows.map((b) => b.key)).size === r.rows.length, "repeated row"); for (const b of r.rows) { const bad = problem(b, graph, q); assert(!bad && e.validate(b, graph, q).ok, `${source} ${q.mode}: ${bad}`); }
    if (q.mode === "next") { const sum = r.votes.reduce((s, v) => s + v.share, 0); assert(sum < 1 + 1e-6 && sum > 0.5 && r.shown <= 3, "votes do not add up"); }
    else if (source === "table") assert(r.rows.length > 0, "the table has nothing for " + q.mode);
  }
}
// --- one illegal branch per rule, each refused for its own reason ---
const N = (...types) => types.map((type) => ({ type })), W = (...l) => l.map((q) => { const [a, p, b, r] = q.split(" "); const end = (e, port) => (/^\d$/.test(e) ? { new: +e, port } : { node: e, port }); return { from: end(a, p), to: end(b, r) }; });
for (const [reason, q, nodes, links] of [
  ["wrong kind", 1, N("tts"), W("b image 0 prompt")], ["unknown port", 1, N("edit"), W("b image 0 nothing")], ["missing node", 1, N("edit"), W("zz image 0 image")], ["unknown type", 1, N("brand-new"), W("b image 0 image")],
  ["input already wired", 1, N("edit"), W("b image 0 image", "a text 0 prompt", "a text 0 prompt")], ["loop", 1, N("edit", "edit"), W("b image 0 image", "0 image 1 image", "1 image 0 image2")],
  ["unconnected node", 1, N("edit", "text"), W("b image 0 image")], ["does not start at the anchor", 1, N("text", "image"), W("0 text 1 prompt")], ["required input empty", 1, N("lipsync"), W("b image 0 image")],
  ["wire into an existing node", 1, N("vision"), W("b image 0 image", "0 text d prompt")], ["does not reach the target", 2, N("music"), W("a text 0 prompt")], ["socket unavailable", 2, N("upload"), W("0 image c image")],
  ["does not start at the anchor", 3, N("text"), W("0 text d prompt")], ["no path", 3, N("vision", "text"), W("b image 0 image", "1 text d prompt")], ["socket unavailable", 3, N("edit"), W("b image 0 image", "0 image d img1")], ["next adds one node", 0, N("text", "llm"), []],
]) { const r = B.validateBranch({ nodes, links }, graph, queries[q], spec); assert(!r.ok, "accepted an illegal branch: " + reason); assert(r.reason === reason, `refused for "${r.reason}", wanted "${reason}"`); }
const made = (data, warn = []) => [B.createBranchEngine(data, { warn: (m) => warn.push(m) }), warn];
const shippedNet = (await import("../vendor/next-action/branch-data.mjs")).default;
// the shipped net and tables with every mode on and no thresholds, whatever the last scores switched off
const loud = { ...shippedNet, thresholds: quiet, sources: { next: "autoregressive", forward: "autoregressive", backward: "autoregressive", between: "table" } };
let [e, warned] = made({ ...loud, net: { ...shippedNet.net, check: "00000000" } });
assert(warned.length === 1 && !B.MODES.slice(0, 3).some((m, i) => e.compute(graph, queries[i]).source !== "off"), "a bad checksum must warn once and show nothing");
assert(e.compute(graph, queries[3]).rows.length > 0, "the between table must work without the network");
[e] = made(loud);
assert(e.compute({ nodes: [{ id: "a", type: "brand-new" }], links: [] }, { mode: "forward", from: { node: "a", port: "text" } }).rows.length === 0, "unknown type");
assert(e.compute(graph, { mode: "forward", from: { node: "gone", port: "text" } }).source === "off" && e.compute({ nodes: [], links: [] }, queries[0]).votes.length > 0, "missing anchor or empty canvas");
const ghost = { ...graph, links: [...graph.links, { from: { node: "x", port: "audio" }, to: { node: "c", port: "audio" } }] }, said = (g, q) => { const r = e.compute(g, q); return JSON.stringify([r.rows.map((b) => b.key), r.votes.map((v) => v.type)]); };
assert(queries.every((q) => said(ghost, q) === said(graph, q)) && queries.some((q) => said(graph, q) !== JSON.stringify([[], []])), "a wire from a missing node is ignored");
const swapped = e.compute(graph, { mode: "between", a: "d", b: "b" }); assert(swapped.rows.every((b) => b.links.some((l) => l.from.node === "b") && b.links.some((l) => l.to.node === "d")), "between did not run left to right");
assert(e.compute(graph, queries[3]).rows.length > 0 && e.compute(graph, queries[3]).rows.every((b) => b.links.every((l) => l.to.node !== "d" || ["prompt", "system"].includes(l.to.port))), "a closed socket was used");
let job = null; const lazy = B.createBranchEngine(loud, { idle: (f) => { job = f; } }); assert(lazy.peek(graph, queries[1]) === null, "peek must not compute"); lazy.prepare(graph, queries[1]); assert(lazy.peek(graph, queries[1]) === null, "prepare must wait for idle"); job(); assert(lazy.peek(graph, queries[1]).rows.length > 0, "prepared rows are missing");

// --- no silly rows: an unused card is not added again, one output does not enter the same new card twice ---
const at = (list) => list.split(" ").map((s, i) => { const [id, type] = s.split(":"); return { id, type, x: 300 * i }; }), wires = (list) => (list ? list.split(" ") : []).map((s) => { const [from, to] = s.split(">"), [node, port] = to.split("."), [a, p] = from.split("."); return { from: { node: a, port: p }, to: { node, port } }; });
const canvas = (nodes, links = "") => ({ nodes: at(nodes), links: wires(links) }), from = (node, port) => ({ mode: "forward", from: { node, port } }), to = (node, port) => ({ mode: "backward", to: { node, port } });
/** The row a written template gives, or null when it is illegal or silly. */
const row = (g, q, template) => B.chooseRows(B.rankBranches([[K.template(shippedNet.spec, ...template), 1]], B.readState(g, q, shippedNet.spec)), { rows: 1 })[0] || null;
const adds = (g, q, template) => row(g, q, template)?.types.join() === template[0].join();
for (const [why, plain, spare, q, template] of [
  ["an empty Render 3D is waiting", canvas("u:mupload"), canvas("u:mupload r:render3d"), from("u", "model"), [["render3d"], { from: [0] }]],
  ["the unused photo fits Inpaint", canvas("n:inpaint"), canvas("u:upload n:inpaint"), to("n", "image"), [["upload"], { into: [0] }]],
  ["the pipeline's own unused image beats a new Image input", canvas("p:text s:tts x:lipsync", `p.text>s.prompt s.${ports.outs.tts[0][0]}>x.audio`), canvas("p:text s:tts x:lipsync i:image", `p.text>s.prompt s.${ports.outs.tts[0][0]}>x.audio p.text>i.prompt`), to("x", "image"), [["upload"], { into: [0] }]],
  ["an unused Text fits Join", canvas("a:text j:join", "a.text>j.a"), canvas("a:text b:text j:join", "a.text>j.a"), to("j", "b"), [["text"], { into: [0] }]],
  ["the finished Speech only needs a wire", canvas("t:text x:lipsync"), canvas("t:text s:tts x:lipsync", "t.text>s.prompt"), { mode: "between", a: "t", b: "x" }, [["tts"], { from: [0], into: [0] }]],
]) { assert(adds(plain, q, template), `the check for "${why}" has no row to remove`); assert(!adds(spare, q, template), why); }
assert(adds(canvas("a:text i:image"), to("i", "prompt"), [["text"], { into: [0] }]), "a prompt box may still get its own Text");
{
  const ix = (t) => shippedNet.spec.types.indexOf(t), [votes] = made({ ...shippedNet, thresholds: quiet, sources: { next: "table" }, tables: { next: { "*": [ix("inpaint"), 1, ix("text"), 1] }, between: {} } });
  const vote = (g) => votes.compute(g, { mode: "next", selectedId: null }).votes.map((v) => v.type);
  assert(vote(canvas("u:upload e:edit", "u.image>e.image")).includes("inpaint") && !vote(canvas("u:upload n:inpaint")).includes("inpaint"), "next offered a second empty Inpaint");
  assert(vote(canvas("a:text b:text")).includes("text"), "a second Text with nothing to feed is fine");
}

// --- wiring: the anchor's own pipeline first, even an output already in use; loose cards next; never another pipeline ---
{
  const say = ports.outs.tts[0][0], mine = "t:text i:image s:tts", own = "t.text>i.prompt t.text>s.prompt", other = "u:text j:image", its = "u.text>j.prompt", talk = [["lipsync"], { from: [0], uses: [[0, "image"]] }];
  const picture = (g, q) => row(g, q, talk)?.links.find((l) => l.to.port === "image").from.node;
  for (const [why, nodes, links] of [["nothing uses either image", "", ""], ["its own image already feeds Vision", " v:vision", " i.image>v.image"]])
    for (const [order, g] of [["older", canvas(`${other} ${mine}${nodes}`, `${its} ${own}${links}`)], ["newer", canvas(`${mine}${nodes} ${other}`, `${own}${links} ${its}`)]]) {
      assert(picture(g, from("s", say)) === "i", `${why}, the other pipeline ${order}: the row took ${picture(g, from("s", say))}`);
      const [open] = made(loud); for (const b of open.compute(g, from("s", say)).rows) assert(!b.links.some((l) => ["u", "j"].includes(l.from.node)), "the shipped net wired the other pipeline: " + b.key);
    }
  const speech = "t:text s:tts", spoken = "t.text>s.prompt";
  assert(!row(canvas(`${speech} u:text j:image`, `${spoken} ${its}`), from("s", say), talk), "another pipeline's unused image was taken");
  assert(picture(canvas(`j:upload ${mine.replace("i:image", "i:image k:upload")}`, `${own}`), from("s", say)) === "i", "a pipeline's image comes before a loose card");
  assert(picture(canvas(`${speech} k:upload u:text j:image`, `${spoken} ${its}`), from("s", say)) === "k", "a loose card is on offer, another pipeline is not");
  // a Resize of the picture is one wire further from the speech than the picture itself
  assert(picture(canvas(`${mine} r:resize`, `${own} i.image>r.image`), from("s", say)) === "r", "unused first within a pipeline");
  assert(picture(canvas(`${mine} r:resize v:vision`, `${own} i.image>r.image r.image>v.image`), from("s", say)) === "i", "then nearest first");
}

// --- scope: other pipelines change neither what the net sees nor one row, in any state of the example graphs ---
{
  const tidy = dev.filter((g) => g.types.length > 1 && g.types.every((_, i) => g.wires.some((w) => w[0] === i || w[2] === i)));
  const [open] = made(loud), said = (g, q) => { const r = open.compute(g, q); return JSON.stringify([r.rows, r.votes]); };
  let rows = 0, moved = 0, first = "";
  states.forEach((s, i) => {
    if (!s.keep.length) return;                                   // an empty canvas has no pipeline of its own
    const o = K.openState(s, dev[s.g], spec), busy = K.beside(o.graph, K.unrelated(tidy, i, 1 + (i % 3), s.family));
    assert(bytes(B.encodeState(o.graph, o.query, spec)) === bytes(B.encodeState(busy, o.query, spec)), `state ${i}: another pipeline changed what the net sees`);
    if (i % 3) return;
    const alone = said(o.graph, o.query); rows += open.compute(o.graph, o.query).rows.length;
    if (said(busy, o.query) !== alone) { moved++; first ||= `state ${i} (${s.mode})`; }
  });
  assert(!moved, `other pipelines changed the rows or votes of ${moved} states, first ${first}`);
  assert(rows > 1500, "too few rows to test the scope on: " + rows);
  // small canvases, where one extra output on offer shows: every socket of a lone card, beside a Text to Image pair
  const pairGraph = K.canvas({ types: ["text", "image"], wires: [[0, "text", 1, "prompt"]] }, [0, 1], { mode: "next" }), [shown] = made(shippedNet);
  for (const type of spec.types) {
    const lone = K.openSockets({ nodes: [{ id: "a", type, x: 9000, inputs: "all" }], links: [] }, spec), busy = { nodes: [...pairGraph.nodes, ...lone.nodes], links: pairGraph.links };
    const sockets = [...spec.outs[type].map(([port]) => ({ mode: "forward", from: { node: "a", port } })), ...spec.ins[type].filter((q) => !q[2].includes("x")).map(([name, kind]) => ({ mode: "backward", to: { node: "a", port: name.replace(/#$/, "1").replace(/\*$/, ""), kind } }))];
    for (const q of sockets) for (const [which, e] of [["every mode on", open], ["as shipped", shown]]) assert(JSON.stringify(e.compute(lone, q).rows) === JSON.stringify(e.compute(busy, q).rows), `a lone ${type}, ${q.mode} ${(q.from || q.to).port}, ${which}: an unrelated pair changed the rows`);
  }
}

// --- the shipped thresholds give only legal rows, and there are some ---
{
  let rows = 0; const [ship] = made(shippedNet), twice = (b) => { const seen = new Set(); return b.links.some((l) => { if (l.to.new === undefined || l.to.port === "endframe") return false; const k = JSON.stringify([l.from, l.to.new]), had = seen.has(k); seen.add(k); return had; }); };
  states.forEach((s, i) => { if (i % 5) return; const o = K.openState(s, dev[s.g], spec); for (const b of ship.compute(o.graph, o.query).rows) { rows++; const bad = problem(b, o.graph, o.query) || (twice(b) && "one output enters a card twice"); assert(!bad, `state ${i}: ${bad}`); } });
  assert(rows > 200, "too few rows to test: " + rows);
}

// --- shipped data matches the live ports ---
// The Game step is not in the training graphs. On the canvas it must not silence the other cards.
{
  const text = { id: "a", type: "text" }, llm = { id: "b", type: "llm" }, wire = (f, t, port) => ({ from: { node: f, port: "text" }, to: { node: t, port } });
  const game = { nodes: [text, llm, { id: "c", type: "game" }], links: [wire("a", "b", "prompt"), wire("b", "c", "prompt")] };
  assert(B.encodeState(game, { mode: "forward", from: { node: "b", port: "text" } }, shippedNet.spec)?.every(Number.isFinite), "a Game step on the canvas silences the branches of other cards");
  assert(B.encodeState(game, { mode: "forward", from: { node: "c", port: "image" } }, shippedNet.spec) === null, "the net answers for a step it never saw");
}
for (const k of ["types", "kinds", "ins", "outs"]) assert(JSON.stringify(shippedNet.spec[k]) === JSON.stringify(ports[k]), `branch-data.mjs ${k} no longer match NODE_TYPES; run node scripts/bake-branch-data.mjs --rebuild`);
console.log(`✓ branch-engine: ${states.length} states, ${rewritten} leak rewrites, round trip ${B.MODES.slice(1).map((m) => m + " " + ((100 * trip[m][0]) / trip[m][1]).toFixed(1) + "%").join(", ")}, legal random templates ${JSON.stringify(legal)}, wired to another pipeline by their author and so out of reach ${JSON.stringify(apart)}`);
