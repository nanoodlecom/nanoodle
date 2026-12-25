/**
 * Small wired branches for the editor: next / forward / backward / between. No imports.
 * One autoregressive network answers forward and backward, count tables answer between and next; which of them
 * is on comes with the data. Neither is a GAN. Reads node types, ports and wires only.
 * It looks at the pipeline being worked on (everything wired to the anchor) and at cards with no wires. Other
 * pipelines on the canvas are other work: they reach neither the net nor the rows.
 * Data: scripts/bake-branch-data.mjs. Scores: scripts/eval-branch.mjs. Tests: scripts/check-branch-engine.mjs, check-branch-model.mjs.
 *
 * A TEMPLATE is a flat int array for up to four new nodes in topological order:
 *   type[4] (-1 none) | A->slot[4] | slot i->slot j [6] | existing output->slot[4 x groups] | slot->B[4]
 * Everything after type is a wire count, 0 to MAX_WIRES. Ports are chosen in buildBranch.
 */
export const MODES = ["next", "forward", "backward", "between"];
export const SLOTS = 4;
export const MAX_WIRES = 9;
export const MAX_ROWS = { next: 3, forward: 2, backward: 2, between: 3 };
const pair = (i, j) => (j * (j - 1)) / 2 + i;
const memo = (f) => { const m = new Map(); return (k) => { let v = m.get(k); if (v === undefined) m.set(k, (v = f(k))); return v; }; };
/** "text:prompt image:img" -> pairs */
const words = memo((s) => (s ? s.split(" ").map((w) => w.split(":")) : []));
const base = memo((p) => p.replace(/\d+$/, ""));
/** Declared inputs "img#" (img1, img2...) and "image*" (image, image2...) are numbered families. */
const many = memo((name) => /[#*]$/.test(name)), stem = memo((name) => name.replace(/[#*]$/, ""));
const declares = (q, port) => stem(q[0]) === (many(q[0]) ? base(port) : port);
const typeOf = (n) => (n.type === "decide-branch" ? "decide" : n.type);
export const layout = (spec) => { const g = spec.groups.length; return { a: 4, p: 8, e: 14, b: 14 + 4 * g, size: 18 + 4 * g, groups: g }; };

const outsOf = (n, spec) => n.outputs || spec.outs[typeOf(n)] || [];
function outKind(n, port, spec) {
  const o = outsOf(n, spec).find((q) => q[0] === port);
  if (o) return o[1];
  if (/^(frame|picture)\d+$/.test(port)) return "image";
  if (port === "yes" || port === "no") return "text";
  return typeOf(n) === "endpoint" && spec.kinds.includes(port) ? port : null;
}
/** Kind of an input port, from its declaration. */
function inKind(n, port, spec) {
  const d = (spec.ins[typeOf(n)] || []).find((q) => declares(q, port));
  return d ? d[1] : null;
}
function reach(start, next) {
  const seen = new Set(start), todo = [...start];
  while (todo.length) for (const m of next(todo.pop()) || []) if (!seen.has(m)) { seen.add(m); todo.push(m); }
  return seen;
}

/** Everything the encoder, decoder and validator read from a graph. null = this query has no answer. */
export function readState(graph, query, spec) {
  const nodes = (graph.nodes || []).filter((n) => n && n.type !== "comment"), by = new Map(nodes.map((n) => [n.id, n]));
  const links = (graph.links || []).filter((l) => by.has(l.from.node) && by.has(l.to.node));
  const c = { spec, nodes, by, links, query, mode: query.mode, up: new Map(), down: new Map(), inUsed: new Set(), outUsed: new Set(), a: null, b: null, port: null, kind: null };
  const down = (id) => c.down.get(id), add = (m, k, v) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(v); };
  for (const l of links) {
    add(c.down, l.from.node, l.to.node); add(c.up, l.to.node, l.from.node);
    c.inUsed.add(l.to.node + "\0" + l.to.port); c.outUsed.add(l.from.node + "\0" + l.from.port);
  }
  if (query.mode === "forward") {
    c.a = by.get(query.from.node); c.port = query.from.port;
    if (!c.a || !(c.kind = outKind(c.a, c.port, spec))) return null;
  } else if (query.mode === "backward") {
    c.a = by.get(query.to.node); c.port = query.to.port;
    if (!c.a || !(c.kind = query.to.kind || inKind(c.a, c.port, spec)) || c.inUsed.has(c.a.id + "\0" + c.port)) return null;
  } else if (query.mode === "between") {
    let a = by.get(query.a), b = by.get(query.b);
    if (!a || !b || a === b) return null;
    const back = reach([b.id], down).has(a.id), ahead = reach([a.id], down).has(b.id);
    if (back || (!ahead && a.x > b.x)) [a, b] = [b, a];
    c.a = a; c.b = b;
  } else c.a = by.get(query.selectedId) || nodes[nodes.length - 1] || null;
  for (const n of [c.a, c.b]) if (n && !spec.types.includes(typeOf(n))) return null;
  // the pipeline being worked on: every card wired to the anchor (and to b), however indirectly, with its distance in wires
  c.hops = new Map([c.a, c.b].filter(Boolean).map((n) => [n.id, 0]));
  for (const [id, d] of c.hops) for (const m of [...(c.up.get(id) || []), ...(c.down.get(id) || [])]) if (!c.hops.has(m)) c.hops.set(m, d + 1);
  // what the suggestions look at: that pipeline and the cards nothing is wired to yet. Other pipelines are other work.
  c.seen = nodes.filter((n) => c.hops.has(n.id) || (!c.up.has(n.id) && !c.down.has(n.id)));
  c.seenIds = new Set(c.seen.map((n) => n.id));
  // sources that would close a loop: whatever already depends on the node we feed
  c.after = c.mode === "between" ? reach([c.b.id], down) : c.mode === "backward" ? reach([c.a.id], down) : new Set();
  // outputs on offer to a new card, from those cards only, newest first
  c.pool = [];
  for (let i = c.seen.length - 1; i >= 0; i--) {
    const n = c.seen[i];
    if (c.after.has(n.id) || (c.mode === "between" && n === c.a)) continue;
    for (const [p, k] of outsOf(n, spec)) if (!(c.mode === "forward" && n === c.a && p === c.port)) c.pool.push({ node: n.id, port: p, kind: k, used: c.outUsed.has(n.id + "\0" + p) });
  }
  // Nearest first: fewest wires away, then loose cards, still newest first among equals.
  const far = (id) => c.hops.get(id) ?? 1e6;
  c.pool.sort((p, q) => far(p.node) - far(q.node));
  return c;
}

const firstFree = (c, n) => {
  const d = (c.spec.ins[typeOf(n)] || []).filter((q) => !q[2].includes("x") && slotPort(c, n, q));
  return (d.find((q) => q[2].includes("r")) || d[0] || [])[1];
};
/** The free live port for a declared input of an existing node, or null. Sockets not known to be open count as closed. */
function slotPort(c, n, [name, , flags]) {
  const used = (p) => c.inUsed.has(n.id + "\0" + p), live = Array.isArray(n.inputs) ? (p) => n.inputs.includes(p) : null;
  if (!many(name)) return used(name) || (live ? !live(name) : flags.includes("g")) ? null : name;
  const at = (i) => (name.endsWith("*") && i === 1 ? stem(name) : stem(name) + i);
  if (!live && flags.includes("g") && !used(at(1))) return null;
  for (let i = 1; i <= 16; i++) if (!used(at(i))) return !live || live(at(i)) ? at(i) : null;
  return null;
}

/** State -> input vector, or null when the query has no answer. */
export function encodeState(graph, query, spec) { const c = readState(graph, query, spec); return c && encode(c); }
function encode(c) {
  const { spec } = c, { codes } = spec, d = codes[0].length, k = spec.kinds.length, x = new Float32Array(inputSize(spec)); let o = 0;
  const code = (list) => {
    const known = list.map((n) => spec.types.indexOf(typeOf(n))).filter((i) => i >= 0);
    for (const i of known) for (let j = 0; j < d; j++) x[o + j] += codes[i][j] / known.length;
    o += d;
  };
  const kind = (q) => { const i = spec.kinds.indexOf(q); if (i >= 0) x[o + i] = 1; o += k; };
  const get = (ids) => [...(ids || [])].map((i) => c.by.get(i));
  const A = c.a, up1 = A ? get(c.up.get(A.id)) : [], up2 = get(new Set(up1.flatMap((n) => [...(c.up.get(n.id) || [])])));
  const idle = (n) => !(c.down.get(n.id) || new Set()).size, outs = A ? outsOf(A, spec) : [];
  x[MODES.indexOf(c.mode)] = 1; o = MODES.length;
  code(A ? [A] : []);
  kind(c.kind || (outs.find((q) => !c.outUsed.has(A.id + "\0" + q[0])) || outs[0] || [])[1]);
  code(c.b ? [c.b] : []); kind(c.b && firstFree(c, c.b));
  code(up1); code(up2); code(A && c.mode !== "backward" ? get(c.down.get(A.id)) : up1);
  for (const n of c.seen) if (n !== A && n !== c.b && idle(n)) { const i = spec.kinds.indexOf((outsOf(n, spec)[0] || [])[1]); if (i >= 0) x[o + i] = Math.min(1, x[o + i] + 0.25); }
  o += k;
  code(c.mode === "next" ? c.seen.slice(-1) : []);
  x[o++] = Math.min(c.seen.length, 32) / 16; x[o++] = Math.min(c.links.filter((l) => c.seenIds.has(l.to.node)).length, 48) / 24;
  return x;
}
export const inputSize = (spec) => MODES.length + 6 * spec.codes[0].length + 3 * spec.kinds.length + 2;

/** Template -> concrete branch with real ports, or null when a wire has nowhere to go. */
export function buildBranch(t, c) {
  const { spec } = c, L = layout(spec), nodes = [], links = [], used = [], outs = [], taken = new Set();
  const choose = (src, kinds, dst, free) => {
    for (const key of [src + ">" + dst, "*>" + dst]) for (const [k, p] of words(spec.ports[key] || "")) if (kinds.includes(k)) { const d = spec.ins[dst].find((q) => q[1] === k && stem(q[0]) === p), port = d && free(d); if (port) return { kind: k, port }; }
    for (const d of spec.ins[dst]) if (kinds.includes(d[1]) && !d[2].includes("x")) { const port = free(d); if (port) return { kind: d[1], port }; }
    return null;
  };
  const freeNew = (j) => ([name]) => {
    if (!many(name)) return used[j].has(name) ? null : name;
    for (let i = 1; i <= 16; i++) { const p = name.endsWith("*") && i === 1 ? name.slice(0, -1) : name.slice(0, -1) + i; if (!used[j].has(p)) return p; }
    return null;
  };
  const fromNew = (i, kind) => {
    if (nodes[i].type === "vframes") { const n = ++outs[i]; if (n > 1) nodes[i].fields = { frames: n }; return "frame" + n; }
    if (nodes[i].type === "render3d" && kind === "video") nodes[i].fields = { mode: "video" };
    return spec.outs[nodes[i].type].find((q) => q[1] === kind)[0];
  };
  const kindsOf = (type) => (spec.outs[type] || []).map((q) => q[1]);
  const aType = c.a && typeOf(c.a), aOuts = c.a ? outsOf(c.a, spec) : [];
  const fromA = (kind) => {
    if (c.mode === "forward") return c.port;
    const own = aOuts.filter((q) => q[1] === kind), key = (q) => c.a.id + "\0" + q[0];
    const q = own.find((o) => !c.outUsed.has(key(o)) && !taken.has(key(o))) || own[0]; taken.add(key(q)); return q[0];
  };
  for (let j = 0; j < SLOTS && t[j] >= 0; j++) {
    const type = spec.types[t[j]]; nodes.push({ type }); used.push(new Set()); outs.push(0);
    const wire = (src, kinds, end) => {
      const w = choose(src, kinds, type, freeNew(j)); if (!w) return false;
      const from = end(w.kind); if (!from) return false;
      used[j].add(w.port); links.push({ from, to: { new: j, port: w.port } }); return true;
    };
    for (let n = t[L.a + j]; n > 0; n--) if (c.mode === "backward" || !c.a || !wire(aType, c.mode === "forward" ? [c.kind] : aOuts.map((q) => q[1]), (k) => ({ node: c.a.id, port: fromA(k) }))) return null;
    for (let i = 0; i < j; i++) for (let n = t[L.p + pair(i, j)]; n > 0; n--) if (!wire(nodes[i].type, kindsOf(nodes[i].type), (k) => ({ new: i, port: fromNew(i, k) }))) return null;
    for (let g = 0; g < L.groups; g++) for (let n = t[L.e + j * L.groups + g]; n > 0; n--) {
      const at = (o) => o.node + "\0" + o.port, have = c.pool.filter((o) => spec.groups[g].includes(o.kind));
      const here = (o) => links.some((l) => l.to.new === j && l.from.node === o.node && l.from.port === o.port);
      const take = (list) => list.length && wire("~", [...new Set(list.map((o) => o.kind))], (k) => {
        const fit = list.filter((o) => o.kind === k), o = fit.find((q) => !q.used && !taken.has(at(q))) || fit.find((q) => !taken.has(at(q))) || fit[0];
        taken.add(at(o)); return { node: o.node, port: o.port };
      });
      // the anchor's own pipeline first, even an output that already feeds something; only then a loose card
      if (!take(have.filter((o) => c.hops.has(o.node) && !here(o))) && !take(have)) return null;
    }
    for (let n = t[L.b + j]; n > 0; n--) {
      if (c.mode === "backward") { if (!kindsOf(type).includes(c.kind)) return null; links.push({ from: { new: j, port: fromNew(j, c.kind) }, to: { node: c.a.id, port: c.port } }); }
      else if (c.mode === "between") {
        const w = choose(type, kindsOf(type), typeOf(c.b), (d) => { const p = slotPort(c, c.b, d); return p && !taken.has("in\0" + p) ? p : null; });
        if (!w) return null;
        taken.add("in\0" + w.port); links.push({ from: { new: j, port: fromNew(j, w.kind) }, to: { node: c.b.id, port: w.port } });
      } else return null;
    }
  }
  return describe({ nodes, links }, c);
}
/** Adds key, typed wires, sorted types and final kind to a concrete branch. */
export function describe(b, c) {
  const type = (e) => (e.new === undefined ? null : b.nodes[e.new].type);
  b.edges = b.links.map(({ from: f, to }) => {
    const mine = f.node !== undefined && c.a && f.node === c.a.id && (c.mode === "between" || (c.mode === "forward" && f.port === c.port));
    return (type(f) || (mine ? "@" : "~" + outKind(c.by.get(f.node), f.port, c.spec))) + ">" + (type(to) ? type(to) + "." + base(to.port) : c.mode === "backward" ? "$" : "$." + base(to.port));
  }).sort();
  b.types = b.nodes.map((n) => n.type).sort();
  b.key = c.mode === "next" ? b.types[0] : b.edges.join("|");
  const last = b.nodes.filter((n, i) => !b.links.some((l) => l.from.new === i)).pop();
  b.finalKind = last ? (c.spec.outs[last.type][0] || [null, null])[1] : null;
  return b;
}

/** Checks a concrete branch against the graph as it is now. */
export function validateBranch(b, graph, query, spec) {
  const c = query ? readState(graph, query, spec) : graph, bad = (reason) => ({ ok: false, reason });
  if (!c) return bad("stale query");
  spec = c.spec; const n = b.nodes.length;
  if (!n || n > SLOTS || b.nodes.some((q) => !spec.ins[q.type])) return bad("unknown type");
  if (c.mode === "next") return n === 1 && !b.links.length ? { ok: true, reason: "" } : bad("next adds one node");
  const seen = new Set(), got = b.nodes.map(() => new Set()), up = b.nodes.map(() => new Set()), down = b.nodes.map(() => new Set()), fromA = new Set(), toB = new Set(), target = c.mode === "between" ? c.b : c.a;
  for (const { from: f, to } of b.links) {
    const src = f.new === undefined ? c.by.get(f.node) : b.nodes[f.new], dst = to.new === undefined ? c.by.get(to.node) : b.nodes[to.new];
    if (!src || !dst) return bad("missing node");
    const ko = outKind(src, f.port, spec), at = (to.new === undefined ? to.node : "new" + to.new) + "\0" + to.port;
    const decl = spec.ins[typeOf(dst)].filter((q) => declares(q, to.port));
    if (!ko || !decl.length) return bad("unknown port");
    if (!decl.some((q) => q[1] === ko)) return bad("wrong kind");
    if (seen.has(at) || c.inUsed.has(at)) return bad("input already wired");
    seen.add(at); if (to.new !== undefined) for (const q of decl) got[to.new].add(q[0]);
    if (to.new === undefined) {
      if (dst !== target || c.mode === "forward" || f.new === undefined) return bad("wire into an existing node");
      if (c.mode === "backward" ? to.port !== c.port : !decl.some((q) => q[1] === ko && slotOpen(c, dst, q, to.port))) return bad("socket unavailable");
      toB.add(f.new);
    } else if (f.new === undefined) { if (c.after.has(f.node)) return bad("loop"); if (src === c.a && (c.mode === "between" || f.port === c.port)) fromA.add(to.new); }
    else { if (f.new >= to.new) return bad("loop"); up[to.new].add(f.new); down[f.new].add(to.new); }
  }
  const main = reach(fromA, (i) => down[i]), good = reach(c.mode === "forward" ? main : toB, (i) => up[i]);
  if (c.mode !== "backward" && !main.size) return bad("does not start at the anchor");
  if (c.mode !== "forward" && !toB.size) return bad("does not reach the target");
  if (c.mode === "between" && ![...toB].some((i) => main.has(i))) return bad("no path");
  for (let j = 0; j < n; j++) {
    if (!good.has(j)) return bad("unconnected node");
    const d = spec.ins[b.nodes[j].type], has = (q) => got[j].has(q[0]), one = d.filter((q) => q[2].includes("o"));
    if (d.some((q) => q[2].includes("r") && !has(q)) || (one.length && !one.some(has))) return bad("required input empty");
  }
  return { ok: true, reason: "" };
}
/** Several wires may land on one numbered family, so accept any open number up to the first gap plus the wires already placed. */
function slotOpen(c, n, d, port) { return Array.isArray(n.inputs) ? n.inputs.includes(port) : d[2].includes("g") ? !!slotPort(c, n, d) : true; }

function readBranch(t, c) {
  let b = buildBranch(t, c); if (!b) return null;
  const extra = repeats(b), lean = { nodes: b.nodes, links: b.links.filter((l) => !extra.includes(l)) };
  if (extra.length && validateBranch(lean, c).ok) b = describe(lean, c);   // leave the pointless wire out where it is optional
  return validateBranch(b, c).ok ? b : null;
}

// ---- rows that would be silly ----------------------------------------------------
/** Cards already on the canvas that nothing uses and that can be wired without closing a loop. */
const unused = (c, type) => c.seen.filter((n) => typeOf(n) === type && !c.down.has(n.id) && !c.after.has(n.id));
/**
 * The branch adds a card that an unused one could replace: every input it needs is free there, or
 * already has that wire (dragging out of the same output again is a wish for a second one).
 * An unused Text only stands in where any text will do, such as Join. For a prompt box, the example authors mostly
 * wrote a new one.
 */
function duplicates(b, c) {
  const { ins } = c.spec, decl = ({ to }) => ins[to.node ? typeOf(c.by.get(to.node)) : b.nodes[to.new].type].find((q) => declares(q, to.port));
  const same = (n, { from, to }) => c.mode !== "forward" && c.links.some((l) => l.to.node === n.id && base(l.to.port) === base(to.port) && l.from.node === from.node && l.from.port === from.port);
  return b.nodes.some(({ type }, j) => {
    if (type === "text" && !b.links.every((l) => l.from.new !== j || decl(l)[2].includes("r"))) return false;
    // a new input card is pointless beside any unused output of its kind
    if (!ins[type].length && type !== "text" && c.pool.some((o) => o.kind === c.spec.outs[type][0][1] && !c.down.has(o.node) && o.node !== c.a?.id)) return true;
    const into = b.links.filter((l) => l.to.new === j);
    return unused(c, type).some((n) => n !== c.a && n !== c.b && into.every((l) => slotPort(c, n, decl(l)) || same(n, l)));
  });
}
/** Wires that bring one output into the same new card again. First and last frame of a video may match: that is a loop. */
function repeats(b) {
  const seen = new Set();
  return b.links.filter(({ from: f, to }) => { const k = [f.new ?? f.node, f.port, to.new].join("\0"), twice = to.new !== undefined && to.port !== "endframe" && seen.has(k); seen.add(k); return twice; });
}
/** next: a card of this type has no wires yet, and something on the canvas fits it. */
function waiting(c, type) {
  const open = (n) => (c.spec.ins[typeOf(n)] || []).filter((q) => !q[2].includes("x") && slotPort(c, n, q)).map((q) => q[1]);
  return unused(c, type).some((n) => !c.up.has(n.id) && c.seen.some((m) => m !== n && (outsOf(n, c.spec).some((o) => open(m).includes(o[1])) || c.pool.some((o) => o.node === m.id && !o.used && open(n).includes(o.kind)))));
}

// ---- networks ----------------------------------------------------------------
export function checksum(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return (h >>> 0).toString(16).padStart(8, "0"); }
/** base64 little-endian half floats */
function numbers(b64) {
  const s = atob(b64), out = new Float32Array(s.length / 2);
  for (let i = 0; i < out.length; i++) {
    const h = s.charCodeAt(2 * i) | (s.charCodeAt(2 * i + 1) << 8), e = (h >> 10) & 31, m = h & 1023;
    out[i] = (h & 0x8000 ? -1 : 1) * (e ? (1 + m / 1024) * 2 ** (e - 15) : m * 2 ** -24);
  }
  return out;
}
/** Adds a dense layer's inputs x to its outputs y[from..to), skipping zeros. */
function dense({ n, m, W }, x, y, from = 0, to = m) { for (let i = 0; i < x.length; i++) { const v = x[i]; if (v) for (let o = from, w = from * n + i; o < to; o++, w += n) y[o] += W[w] * v; } return y; }
export function loadNet(net) {
  if (net.format !== "ar-branch-v1") throw new Error("unknown branch net " + net.format);
  if (checksum(net.layers.map((l) => l.W + l.b).join("")) !== net.check) throw new Error("branch weights failed their checksum");
  return { width: net.width, layers: net.layers.map((l) => { const r = { n: l.in, m: l.out, W: numbers(l.W), b: numbers(l.b) }; if (r.W.length !== r.n * r.m || r.b.length !== r.m) throw new Error("branch weights have the wrong size"); return r; }) };
}
function softmax(y, from, to) {
  let hi = -Infinity, s = 0; for (let i = from; i < to; i++) hi = Math.max(hi, y[i]);
  const p = []; for (let i = from; i < to; i++) s += p[i - from] = Math.exp(y[i] - hi);
  return p.map((v) => v / s);
}
/** The order in which the net decides a template: [slot, step, template index]. Step 0 is the type. */
function decisions(spec, mode) {
  const L = layout(spec), r = [];
  for (let j = 0; j < (mode === "next" ? 1 : SLOTS); j++) {
    r.push([j, 0, j]); if (mode === "next") break;
    if (mode !== "backward") r.push([j, 1, L.a + j]);
    for (let i = 0; i < j; i++) r.push([j, 2 + i, L.p + pair(i, j)]);
    for (let g = 0; g < L.groups; g++) r.push([j, 5 + g, L.e + j * L.groups + g]);
    if (mode !== "forward") r.push([j, 5 + L.groups, L.b + j]);
  }
  return r;
}
/**
 * Net input = [state x | slot one-hot 4 | step one-hot 6+groups | 4 x type one-hot | counts].
 * Output = [types + stop | counts 0..MAX_WIRES]. Beam search returns the most likely templates.
 */
export function beam(net, x, spec, mode, width = net.width) {
  const L = layout(spec), T = spec.types.length, [first, last] = net.layers, h0 = dense(first, x, first.b.slice()), D = x.length, steps = 6 + L.groups;
  const best = (a, b) => b.lp - a.lp;
  let live = [{ t: empty(spec), lp: 0, done: false }];
  for (const [slot, step, at] of decisions(spec, mode)) {
    const next = []; let floor = -Infinity;
    // cut back to `width` as the list grows; what falls below the cut can no longer make it (the sort keeps ties in order)
    const offer = (s) => { if (next.push(s) === 2 * width) { next.sort(best); next.length = width; floor = next[width - 1].lp; } };
    for (const s of live) {
      if (s.done) { if (s.lp > floor) offer(s); continue; }
      const h = h0.slice(), put = (i, v) => { for (let o = 0, w = D + i; o < first.m; o++, w += first.n) h[o] += first.W[w] * v; };
      put(slot, 1); put(SLOTS + step, 1);
      for (let j = 0; j < SLOTS; j++) if (s.t[j] >= 0) put(SLOTS + steps + j * T + s.t[j], 1);
      for (let i = L.a; i < L.size; i++) if (s.t[i]) put(SLOTS + steps + SLOTS * T + i - L.a, s.t[i]);
      for (let o = 0; o < h.length; o++) if (h[o] < 0) h[o] *= 0.2;
      const range = step ? [T + 1, T + 2 + MAX_WIRES] : [0, T + 1], p = softmax(dense(last, h, last.b.slice(), ...range), ...range);
      if (!step && !slot) { const s0 = 1 - p[T]; p.pop(); for (let i = 0; i < T; i++) p[i] /= s0; }
      for (let i = 0; i < p.length; i++) {
        const lp = p[i] > 1e-4 ? s.lp + Math.log(p[i]) : -Infinity; if (lp <= floor) continue;
        const done = !step && i === T, t = done ? s.t : s.t.slice(); if (!done) t[at] = i; offer({ t, lp, done });
      }
    }
    live = next.sort(best).slice(0, width);
  }
  return live.map((s) => [s.t, Math.exp(s.lp)]);
}

// ---- rows --------------------------------------------------------------------
function overlap(a, b) { let i = 0, j = 0, n = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { n++; i++; j++; } else if (a[i] < b[j]) i++; else j++; } return n; }
const f1 = (a, b) => (a.length + b.length ? (2 * overlap(a, b)) / (a.length + b.length) : 0);
/** Shorter versions of a template: keep one new node and what feeds it (backward: drop the earliest nodes). */
function shorter(t, spec, mode) {
  const L = layout(spec), n = t.slice(0, SLOTS).filter((v) => v >= 0).length, out = [];
  if (mode === "between") return out;
  for (let k = 0; k < n - (mode === "forward" ? 1 : 0); k++) {
    let keep = [];
    if (mode === "forward") { const s = new Set([k]); for (let j = k; j >= 0; j--) if (s.has(j)) for (let i = 0; i < j; i++) if (t[L.p + pair(i, j)]) s.add(i); keep = [...s].sort((a, b) => a - b); }
    else if (k) for (let j = k; j < n; j++) keep.push(j);
    if (!keep.length || keep.length === n) continue;
    const r = empty(spec);
    keep.forEach((j, q) => {
      r[q] = t[j]; r[L.a + q] = t[L.a + j]; r[L.b + q] = t[L.b + j];
      for (let g = 0; g < L.groups; g++) r[L.e + q * L.groups + g] = t[L.e + j * L.groups + g];
      keep.slice(0, q).forEach((i, p) => { r[L.p + pair(p, q)] = t[L.p + pair(i, j)]; });
    });
    out.push(r);
  }
  return out;
}
/** Weighted templates -> legal branches merged by key, with everything chooseRows needs. */
export function rankBranches(list, c, pool = 48) {
  const by = new Map(), seen = new Map(); let total = 0, valid = 0;
  const read = (t) => { const k = t.join(); if (!seen.has(k)) seen.set(k, readBranch(t, c)); return seen.get(k); };
  for (const [t, w] of list) {
    total += w; const b = read(t); if (!b) continue;
    valid += w; const e = by.get(b.key); if (e) e.w += w; else by.set(b.key, { b, t, w });
  }
  const real = [...by.values()].sort((p, q) => q.w - p.w || (p.b.key < q.b.key ? -1 : 1)), top = real.slice(0, pool), mass = top.reduce((s, e) => s + e.w, 0) || 1;
  const cand = top.slice(), have = new Set(top.map((e) => e.b.key));
  for (const e of top) for (const t of shorter(e.t, c.spec, c.mode)) { const b = read(t); if (b && !have.has(b.key)) { have.add(b.key); cand.push({ b, t, w: by.get(b.key)?.w || 0 }); } }
  // words -> small numbers once, so the pairwise overlaps below compare numbers
  const ids = new Map(), id = (w) => { if (!ids.has(w)) ids.set(w, ids.size); return ids.get(w); }, num = (list) => Uint16Array.from(list, id).sort();
  const T = cand.map((p) => num(p.b.types)), E = c.mode === "between" ? T : cand.map((p) => num(p.b.edges));
  const gain = cand.map((_, i) => top.map((_, k) => f1(E[i], E[k])));
  // a silly row is never shown, but still counts in `top`, so the confidence of the others stays honest
  const sure = cand.map(({ b }, i) => (repeats(b).length || duplicates(b, c) ? -1 : top.reduce((s, q, k) => s + (q.w * overlap(T[i], T[k])) / T[i].length, 0) / mass));
  return { cand, gain, sure, valid, p: top.map((e) => e.w / mass), validShare: total ? valid / total : 0 };
}
/**
 * The one row picker, whatever the source. Greedily adds the row that most raises the expected best-of-n F1 (wires;
 * node types for between), among branches whose expected share of matching nodes is at least `min`. A shorter version
 * of a likely branch competes with the full one, so an unsure ending drops off.
 */
export function chooseRows({ cand, gain, sure, valid, p }, { rows, min = 0 }) {
  const best = p.map(() => 0), used = new Set(), out = [];
  while (out.length < rows) {
    let at = -1, hi = 1e-9;
    for (let i = 0; i < cand.length; i++) {
      if (sure[i] < min || used.has(i)) continue;
      let g = (1e-6 * cand[i].w) / (valid || 1); for (let k = 0; k < p.length; k++) if (gain[i][k] > best[k]) g += (gain[i][k] - best[k]) * p[k];
      if (g > hi) { hi = g; at = i; }
    }
    if (at < 0) break;
    used.add(at); gain[at].forEach((v, k) => { if (v > best[k]) best[k] = v; });
    out.push({ ...cand[at].b, share: cand[at].w / (valid || 1), confidence: sure[at] });
  }
  return out;
}

// ---- engine ------------------------------------------------------------------
const empty = (spec) => new Array(layout(spec).size).fill(0).fill(-1, 0, SLOTS);
export const single = (type, spec) => { const t = empty(spec); t[0] = type; return t; };
/** Weighted templates -> share per first type, best first. */
function typeVotes(list, spec) {
  const w = new Map(); for (const [t, v] of list) w.set(t[0], (w.get(t[0]) || 0) + v);
  const sum = [...w.values()].reduce((a, b) => a + b, 0) || 1;
  return [...w].sort((p, q) => q[1] - p[1] || p[0] - q[0]).map(([i, v]) => ({ type: spec.types[i], share: v / sum }));
}
const pairs = (flat) => { const r = []; for (let i = 0; flat && i < flat.length; i += 2) r.push([flat[i], flat[i + 1]]); return r; };
function tableList({ tables, bank, spec }, c) {
  const tab = tables[c.mode];
  if (c.mode === "next") {
    const last = c.seen.length ? typeOf(c.seen[c.seen.length - 1]) : "^", w = new Map(pairs(tab["*"]));
    for (const [i, v] of pairs(tab[last])) w.set(i, (w.get(i) || 0) + v);
    return [...w].map(([i, v]) => [single(i, spec), v]);
  }
  const b = typeOf(c.b), all = bank.split(" ");
  return pairs(tab[typeOf(c.a) + "|" + b] || tab["*|" + b] || tab["*|*"]).map(([i, w]) => [unpackTemplate(all[i], spec), w]);
}
/**
 * data: { spec, bank, tables, sources, thresholds, net }. sources[mode] is "off", "table", "autoregressive" or
 * "autoregressive+table" (equal parts). Under a quarter of legal answers from the net counts as no answer.
 */
export function createBranchEngine(data, opts = {}) {
  const { spec } = data, cache = new Map(), warn = (e) => (opts.warn || console.warn)("next-action: " + e.message), none = { source: "off", rows: [], votes: [], shown: 0, validShare: 0 };
  let net = null;
  try { if (data.net) net = loadNet(data.net); } catch (e) { warn(e); }
  const list = (name, c) => (name === "table" ? tableList(data, c) : beam(net, encode(c), spec, c.mode));
  /** Everything before the threshold: votes for next, ranked candidates for chooseRows otherwise. null = no answer. */
  function weigh(graph, query) {
    const m = query.mode, source = data.sources[m] || "off", parts = source.split("+");
    if (source === "off" || (!net && source !== "table")) return null;
    const c = readState(graph, query, spec); if (!c) return null;
    const l = parts.length < 2 ? list(source, c) : parts.flatMap((name) => { const q = list(name, c), s = q.reduce((a, p) => a + p[1], 0) || 1; return q.map(([t, w]) => [t, w / parts.length / s]); });
    if (m === "next") return { source, votes: typeVotes(l, spec).filter((v) => !waiting(c, v.type)) };
    const ranked = rankBranches(l, c);
    return source !== "table" && ranked.validShare < 0.25 ? null : { source, ranked };
  }
  function compute(graph, query) {
    const m = query.mode, min = data.thresholds[m];
    try {
      const w = weigh(graph, query); if (!w) return none;
      if (w.votes) return { source: w.source, rows: [], votes: w.votes, shown: w.votes.slice(0, MAX_ROWS.next).filter((v) => v.share >= min).length, validShare: 1 };
      return { source: w.source, rows: chooseRows(w.ranked, { min, rows: MAX_ROWS[m] }), votes: [], shown: 0, validShare: w.ranked.validShare };
    } catch (e) { warn(e); return none; }
  }
  const id = (g, q) => JSON.stringify([q, (g.nodes || []).map((n) => [n.id, n.type, n.inputs, n.outputs, q.mode === "between" ? n.x : 0]), (g.links || []).map((l) => [l.from.node, l.from.port, l.to.node, l.to.port])]);
  const keep = (k, r) => { cache.delete(k); cache.set(k, r); if (cache.size > 16) cache.delete(cache.keys().next().value); return r; };
  const later = opts.idle || ((f) => (typeof requestIdleCallback === "function" ? requestIdleCallback(f, { timeout: 500 }) : setTimeout(f, 0)));
  return {
    weigh,
    compute: (g, q) => { const k = id(g, q); return keep(k, cache.get(k) || compute(g, q)); },
    prepare(g, q) { const k = id(g, q); if (!cache.has(k)) later(() => { if (!cache.has(k)) keep(k, compute(g, q)); }); },
    peek: (g, q) => cache.get(id(g, q)) || null,
    validate: (branch, g, q) => validateBranch(branch, g, q, spec),
  };
}
/** Stored template (packTemplate in the bake script): each entry is one character, its value plus 48, so any number of node types fits. */
export const unpackTemplate = (s, spec) => empty(spec).map((_, i) => (i < s.length ? s.charCodeAt(i) - 48 : 0));
