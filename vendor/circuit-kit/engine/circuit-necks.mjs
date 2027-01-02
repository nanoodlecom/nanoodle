// Necks: lines from one edge of the board to another that many wires have to cross. Where more have to than can, no router helps, and that is known before one starts.
import { around, boardOutline, edgeDistance, grow, inside, isPad, padShape, simplify } from "./circuit-geometry.mjs";
import { gapOf, shapeOf } from "./circuit-apart.mjs";
import { FACTORY } from "./circuit-rules.mjs";

const EACH = FACTORY.WIRE + FACTORY.COPPER_GAP; // what the thinnest wire takes, with its distance to the next
const EASY = 0.3, SHARE = 0.75; // EASY: the same for our own router, which works in steps of 0.1 mm. SHARE: of all wires, so many have to find a place on one side of the board, or it takes luck
const TURNS = 12, STEP = 1, FINE = 0.05; // directions of the lines, and mm between them
const LOOK = 0.25; // where fewer wires than this share of what fits on an empty board want through, nobody looks closer

/** What stands still on the board: pads with their nets, and holes. */
function readBoard(json, netlist) {
  const edge = simplify(boardOutline(json.find((e) => e.type === "pcb_board")), 0.02), port = new Map(json.filter((e) => e.type === "pcb_port").map((p) => [p.pcb_port_id, p.source_port_id])), net = new Map(netlist.nets.filter((n) => n.pins.length > 1).flatMap((n) => n.pins.map((p) => [p.id, n]))), things = [], pads = [];
  const refs = new Map(netlist.comps.map((c) => [c.pcb?.pcb_component_id, c.ref]));
  const add = (shape, more) => things.push({ shape, box: grow(around(shape.at), shape.r + more.gap), ...more });
  for (const e of json) {
    if (isPad(e)) { const s = padShape(e), n = net.get(port.get(e.pcb_port_id)) || null; if (!s.points && !Number.isFinite(s.w)) continue; const shape = shapeOf(s); add(shape, { net: n, gap: FACTORY.COPPER_GAP, sides: s.side === "both" ? [0, 1] : [s.side === "bottom" ? 1 : 0], name: refs.get(e.pcb_component_id) || "a pad" }); if (n) pads.push({ net: n, x: s.x, y: s.y }); }
    else if (e.type === "pcb_hole") { const w = e.hole_diameter ?? e.hole_width, h = e.hole_diameter ?? e.hole_height; add(shapeOf({ x: e.x, y: e.y, w, h, deg: e.ccw_rotation || 0, round: Math.min(w, h) / 2 }), { net: null, gap: FACTORY.HOLE_GAP, sides: [0, 1], name: `the hole at pcbX=${e.x} pcbY=${e.y}` }); }
    else if (e.type === "pcb_cutout") { const c = e.center || e, s = e.points ? { points: e.points } : e.radius ? { x: c.x, y: c.y, w: 2 * e.radius, h: 2 * e.radius, round: e.radius } : { x: c.x, y: c.y, w: e.width, h: e.height, deg: e.rotation || 0 }; add(shapeOf(s), { net: null, gap: FACTORY.EDGE_GAP, sides: [0, 1], name: "a cutout" }); }
  }
  return { edge, things, pads };
}

/** The stretches of a line that lie on the board: [{ a, b, left: point → on which side of it }] */
function chords({ edge }, o, [dx, dy]) {
  const at = [];
  for (let i = 0; i < edge.length; i++) { const p = edge[i], q = edge[(i + 1) % edge.length], s = (p.x - o.x) * dy - (p.y - o.y) * dx, t = (q.x - o.x) * dy - (q.y - o.y) * dx; if (s > 0 !== t > 0) { const k = s / (s - t), x = p.x + k * (q.x - p.x), y = p.y + k * (q.y - p.y); at.push({ x, y, i, t: (x - o.x) * dx + (y - o.y) * dy }); } }
  at.sort((p, q) => p.t - q.t); const out = [];
  for (let k = 0; k + 1 < at.length; k += 2) {
    const a = at[k], b = at[k + 1];
    if (at.length === 2) { out.push({ a, b, left: (p) => (p.x - o.x) * dy - (p.y - o.y) * dx > 0 }); continue; }
    const ring = [a]; for (let i = (a.i + 1) % edge.length; ; i = (i + 1) % edge.length) { ring.push(edge[i]); if (i === b.i) break; } // the board on one side of this stretch
    ring.push(b); out.push({ a, b, left: (p) => inside(ring, p) });
  }
  return out;
}

/** What wants through such a stretch, and how many thin wires fit at most. null: room enough at a glance. */
function count(board, { a, b, left }) {
  const long = b.t - a.t, roomy = 2 * Math.floor((long - 2 * FACTORY.EDGE_GAP + FACTORY.COPPER_GAP) / EACH + 1e-6), on = new Map(); if (LOOK * roomy > board.nets) return null;
  for (const p of board.pads) { const s = left(p) ? 1 : 2; on.set(p.net, (on.get(p.net) || 0) | s); }
  const want = new Set([...on].filter(([, s]) => s === 3).map(([n]) => n)); if (want.size < LOOK * roomy) return null;
  const line = { at: [a, b], r: 0 }, box = around([a, b]), near = board.things.filter((t) => t.box.x0 < box.x1 && t.box.x1 > box.x0 && t.box.y0 < box.y1 && t.box.y1 > box.y0 && gapOf(line, t.shape).gap < t.gap);
  for (const t of near) if (t.net && gapOf(line, t.shape).gap <= 0) want.delete(t.net); // its own pad brings it across
  const ux = (b.x - a.x) / long, uy = (b.y - a.y) / long, names = new Set(); let fit = 0, free = [0, 0];
  for (const side of [0, 1]) {
    const here = near.filter((t) => t.sides.includes(side)); let run = 0; const end = () => { if (run >= FACTORY.WIRE) fit += Math.floor((run + FACTORY.COPPER_GAP) / EACH + 1e-6); free[side] += run; run = 0; };
    for (let d = FACTORY.EDGE_GAP + FINE / 2; d < long - FACTORY.EDGE_GAP; d += FINE) { const p = { at: [{ x: a.x + ux * d, y: a.y + uy * d }], r: 0 }, t = here.find((t) => gapOf(p, t.shape).gap < t.gap); if (t) { names.add(t.name); end(); } else run += FINE; }
    end();
  }
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, a, b, long, want: [...want], fit, free: Math.max(...free), names: [...names] };
}
const directions = Array.from({ length: TURNS }, (_, i) => { const a = (i * Math.PI) / TURNS; return [Math.round(Math.cos(a) * 1e6) / 1e6, Math.round(Math.sin(a) * 1e6) / 1e6]; });

/** The line that the fewest of its wires can cross, when that is fewer than have to. → null, or the neck */
export function shutNeck(json, netlist) {
  const board = readBoard(json, netlist), b = around(board.edge), mid = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 }, half = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2; let worst = null; board.nets = new Set(board.pads.map((p) => p.net)).size;
  for (const [dx, dy] of directions) for (let k = -half; k <= half; k += STEP) for (const c of chords(board, { x: mid.x - dy * k, y: mid.y + dx * k }, [dx, dy])) { const n = count(board, c); if (n && n.want.length > n.fit && (!worst || n.want.length - n.fit > worst.want.length - worst.fit || (n.want.length - n.fit === worst.want.length - worst.fit && n.long < worst.long))) worst = n; }
  return worst;
}

const CROWDED = 0.4; // from this share on a neck is what a person has to hear of
/** The neck of the board around a place where wires still cross, and not one that parts or holes make. → null, or the one that is fullest. It may have room for all in theory */
export function neckAt(json, netlist, { x, y }) {
  const board = readBoard(json, netlist); let worst = null; board.nets = new Set(board.pads.map((p) => p.net)).size;
  for (const [dx, dy] of directions) for (const c of chords(board, { x, y }, [dx, dy])) if (c.a.t <= 0 && c.b.t >= 0) { const n = count(board, c); if (n && n.free > n.long / 2 && n.want.length >= CROWDED * n.fit && (!worst || n.want.length / n.fit > worst.want.length / worst.fit)) worst = n; }
  return worst && edgeDistance(board.edge, worst) > 0.1 ? worst : null;
}

const mm = (v) => String(Math.round(v * 10) / 10 + 0);
/** A neck in words, with the width that it needs. */
export function sayNeck(n) {
  const taken = n.long - 2 * FACTORY.EDGE_GAP - n.free, need = Math.ceil(2 * (SHARE * n.want.length * EASY + 0.6 + Math.max(0, taken))) / 2, wide = Math.max(need, n.want.length > n.fit ? 0 : Math.ceil(2.4 * n.long) / 2), names = n.want.slice(0, 6).map((w) => w.name).join(", ");
  return `too narrow around pcbX=${mm(n.x)} pcbY=${mm(n.y)}: the board is ${mm(n.long)} mm wide there, from pcbX=${mm(n.a.x)} pcbY=${mm(n.a.y)} to pcbX=${mm(n.b.x)} pcbY=${mm(n.b.y)}${taken > 0.3 && n.names.length ? `, and ${n.names.slice(0, 3).join(", ")} take${n.names.length > 1 ? "" : "s"} ${mm(taken)} mm of that` : ""}. ${n.want.length} wires have to get through (${names}${n.want.length > 6 ? " and others" : ""}), and at most ${n.fit} thin ones fit there, both sides of the board together${n.want.length > n.fit ? "" : ", so close to each other that no way was found"}. Make the board at least ${mm(wide)} mm wide there, or bring the parts that share these wires to the same side of it`;
}
