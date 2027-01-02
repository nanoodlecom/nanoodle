// The kit's own router, for boards with two sides. It works on a grid of 0.1 mm, where each place knows how much room there is, so a wire that
// it lays keeps the distances by construction. Wires may cross at first. Each crossing makes its place dearer, and the wires there are laid
// again until nobody crosses any more ("negotiated congestion", McMurchie and Ebeling, PathFinder, 1995).
// A net with a copper area needs no wires of its own there: each pad gets a short piece and a via down to the area.
// No time and no chance is in it: the same board always gets the same wires.
import { FACTORY } from "./circuit-rules.mjs";
import { around, boardOutline, isPad, padShape, ringPoints } from "./circuit-geometry.mjs";
import { coolingPad, gapOf, middleOf, owners, screwHeads } from "./circuit-apart.mjs";

const G = 100; // one step of the grid, in µm. All lengths in here are whole µm
const um = (mm) => Math.round(mm * 1000);
const NOBODY = -1, POUR_GAP = 200, NECK = 120; // POUR_GAP: what a copper area leaves around wires of others. NECK: half the width of copper that an area keeps where it counts as joined, and a little more
const FAR = 30000;

/** How far a point is from a shape, in µm. Below 0 inside. Only with roots, which every browser works out to the same last digit. */
const toSegment = (x, y, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l)) : 0, u = x - a.x - t * dx, v = y - a.y - t * dy; return Math.sqrt(u * u + v * v); };
const within = (ring, x, y) => { let odd = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) odd = !odd; } return odd; };
function shapeOf({ x, y, w, h, deg = 0, round = 0, points }) {
  if (points) { const ring = points.map((p) => ({ x: p.x * 1000, y: p.y * 1000 })); return (px, py) => { let d = Infinity; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) d = Math.min(d, toSegment(px, py, ring[j], ring[i])); return within(ring, px, py) ? -d : d; }; }
  const quarter = ((Math.round(deg * 1e6) / 1e6) % 360 + 360) % 360, a = (quarter * Math.PI) / 180, snap = (v) => Math.round(v * 1e9) / 1e9, c = snap(Math.cos(a)), s = snap(Math.sin(a));
  const X = x * 1000, Y = y * 1000, r = round * 1000, hw = w * 500 - r, hh = h * 500 - r;
  return (px, py) => { const u = px - X, v = py - Y, dx = Math.abs(u * c + v * s) - hw, dy = Math.abs(v * c - u * s) - hh, ox = Math.max(dx, 0), oy = Math.max(dy, 0); return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(dx, dy), 0) - r; };
}
const line = (a, b) => { const p = { x: a.x * 1000, y: a.y * 1000 }, q = { x: b.x * 1000, y: b.y * 1000 }; return (x, y) => toSegment(x, y, p, q); };
/** Only what is round for the checks is round here. A pad with rounded corners counts as square. */
const roundOf = (e, s) => (/^(circle|oval|pill|rotated_pill)$/.test(e.shape || "") ? Math.min(s.w, s.h) / 2 : 0);

/** The board as the router sees it: what is in the way, whose it is, and how far to stay from it. */
function readBoard(json, netlist, { need = new Map(), via, gap, least }) {
  const board = json.find((e) => e.type === "pcb_board"), edge = boardOutline(board), things = [], drills = [], of = (t) => json.filter((e) => e.type === t);
  const nets = netlist.nets.filter((n) => n.pins.length > 1).map((n, id) => ({ id, n, name: n.name, pads: [], fixed: [], pours: [] })), byNet = new Map(nets.map((n) => [n.n, n])), own = owners(json, netlist);
  const byPin = new Map(nets.flatMap((n) => n.n.pins.map((p) => [p.id, n]))), ports = new Map(of("pcb_port").map((p) => [p.pcb_port_id, p.source_port_id])), heads = screwHeads(json), cooling = [];
  for (const n of nets) n.sources = of("source_net").filter((e) => n.n.names.includes(e.name));
  const refs = new Map(netlist.comps.map((c) => [c.pcb?.pcb_component_id, c.ref])), smt = of("pcb_smtpad");
  for (const e of json) {
    if (isPad(e)) {
      const s = padShape(e), n = byPin.get(ports.get(e.pcb_port_id)), sides = s.side === "both" ? [0, 1] : [s.side === "bottom" ? 1 : 0], r = s.points ? 0 : roundOf(e, s);
      if (!Number.isFinite(s.w) && e.pad_outline) Object.assign(s, { points: e.pad_outline.map((p) => ({ x: p.x + e.x, y: p.y + e.y })), box: around(e.pad_outline.map((p) => ({ x: p.x + e.x, y: p.y + e.y }))) });
      const dist = shapeOf({ ...s, round: r }); things.push({ dist, box: s.box, sides, net: n ? n.id : NOBODY, gap, pad: s.side !== "both" });
      if (n) n.pads.push({ e, ...middleOf(s), odd: !!s.points, dist, box: s.box, sides, ref: refs.get(e.pcb_component_id) });
      if (byNet.has(own.pad(e)) && coolingPad(e, smt)) cooling.push({ e, s, net: byNet.get(own.pad(e)), side: sides[0] });
      if (s.hole) { const hole = shapeOf({ ...s.hole, round: Math.min(s.hole.w, s.hole.h) / 2 }), box = { x0: s.hole.x - s.hole.w / 2, y0: s.hole.y - s.hole.h / 2, x1: s.hole.x + s.hole.w / 2, y1: s.hole.y + s.hole.h / 2 }; things.push({ dist: hole, box, sides: [0, 1], net: n ? n.id : NOBODY, gap: um(FACTORY.DRILL_GAP) + 10 }); drills.push({ dist: hole, box, gap: um(FACTORY.VIA_TO_HOLE) }); }
    } else if (e.type === "pcb_hole") {
      const w = e.hole_diameter ?? e.hole_width, h = e.hole_diameter ?? e.hole_height, dist = shapeOf({ x: e.x, y: e.y, w, h, deg: e.ccw_rotation || 0, round: /square|rect/.test(e.hole_shape || "") ? 0 : Math.min(w, h) / 2 }), m = Math.max(w, h) / (e.ccw_rotation ? 1.4 : 2);
      const box = { x0: e.x - m, y0: e.y - m, x1: e.x + m, y1: e.y + m }; things.push({ dist, box, sides: [0, 1], net: NOBODY, gap: um(FACTORY.HOLE_GAP) + 10 }); drills.push({ dist, box, gap: um(FACTORY.VIA_TO_VIA) });
    } else if (e.type === "pcb_cutout" || e.type === "pcb_keepout") {
      const c = e.center || e, s = e.points ? { points: e.points } : e.radius ? { x: c.x, y: c.y, w: 2 * e.radius, h: 2 * e.radius, round: e.radius } : { x: c.x, y: c.y, w: e.width, h: e.height, deg: e.rotation || 0 }, m = e.points ? 0 : Math.max(s.w, s.h) * 0.71;
      if (e.allow_traces) continue;
      const box = e.points ? around(e.points) : { x0: c.x - m, y0: c.y - m, x1: c.x + m, y1: c.y + m };
      things.push({ dist: shapeOf(s), box, sides: e.layers ? e.layers.flatMap((l) => (l === "top" ? [0] : l === "bottom" ? [1] : [])) : [0, 1], net: NOBODY, gap: um(FACTORY.EDGE_GAP) + 10 });
    } else if (e.type === "pcb_trace") { // what the code drew itself
      const n = byNet.get(own.trace(e));
      e.route.forEach((p, i) => {
        const q = e.route[i - 1]; if (p.route_type === "via") return;
        if (q?.route_type !== "wire" || q.layer !== p.layer) return;
        const r = q.width / 2, d = line(q, p), box = { x0: Math.min(p.x, q.x) - r, y0: Math.min(p.y, q.y) - r, x1: Math.max(p.x, q.x) + r, y1: Math.max(p.y, q.y) + r }, side = p.layer === "bottom" ? 1 : 0;
        things.push({ dist: (x, y) => d(x, y) - r * 1000, box, sides: [side], net: n ? n.id : NOBODY, gap }); n?.fixed.push({ a: q, b: p, side, width: q.width });
      });
    } else if (e.type === "pcb_via") {
      const n = byNet.get(own.via(e)), r = e.outer_diameter / 2, box = { x0: e.x - r, y0: e.y - r, x1: e.x + r, y1: e.y + r };
      things.push({ dist: shapeOf({ x: e.x, y: e.y, w: 2 * r, h: 2 * r, round: r }), box, sides: [0, 1], net: n ? n.id : NOBODY, gap }); drills.push({ dist: shapeOf({ x: e.x, y: e.y, w: e.hole_diameter, h: e.hole_diameter, round: e.hole_diameter / 2 }), box, gap: um(FACTORY.VIA_TO_VIA) });
      n?.fixed.push({ a: e, b: e, side: 0, through: true, alone: !e.pcb_trace_id });
    } else if (e.type === "pcb_copper_pour" && e.brep_shape) byNet.get(own.pour(e))?.pours.push({ e, side: e.layer === "bottom" ? 1 : 0, rings: [e.brep_shape.outer_ring, ...(e.brep_shape.inner_rings || [])].map((r) => ringPoints(r.vertices)) });
  }
  for (const n of nets) { // how wide: as the code says, and never less than its current takes. Between pads that stand close a wire may be as thin as the board allows. Half of each, in µm
    const half = (v) => Math.ceil(v * 50 - 1e-6) * 10, current = need.get(n.n), drawn = new Set(of("pcb_trace").map((t) => t.source_trace_id));
    const asked = Math.max(board.nominal_trace_width || 0, least, ...n.sources.map((e) => e.trace_width || 0), ...of("source_trace").filter((t) => t.min_trace_thickness && !drawn.has(t.source_trace_id) && byNet.get(own.trace(t)) === n).map((t) => t.min_trace_thickness));
    n.flat = of("source_trace").some((t) => t.max_via_count === 0 && byNet.get(own.trace(t)) === n); // the wires of a crystal
    n.least = half(least); n.aim = Math.max(n.least, half(asked)); n.heavy = !!current; // need: the parts that the current runs between, which get thick wires where no copper area joins them
    if (current) { n.strong = current.refs; n.strongWidth = (2 * half(current.width)) / 1000; }
  }
  return { board, edge, things, drills, heads, cooling, nets, gap, via: { half: um(via.outer) / 2, hole: um(via.hole) / 2 } };
}

const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]], STEP = [10, 14, 10, 14, 10, 14, 10, 14], BEND = [0, 2, 9]; // the cost of a way, 100 for a mm
const VIA_COST = 280, DEARER = 1.35, UNDER_HEAD = 8; // a via is worth 2.8 mm. Through the copper area of another net a wire costs more, and much more under the head of a screw
const COOL_STEP = 1.2; // mm between two vias in a pad that carries heat
const VIA_LIKE = 60, PRESS = { first: 4, more: 1.5, most: 20, again: 0.5, beside: 5 * G }, PATIENCE = 6; // how dear a crossing is: in the first round, how that grows, and how much a place keeps each time. So far beside it too, or the two wires only cross a little further on. PATIENCE: so many rounds without a better one
const BUCKETS = 1 << 16, PULL = 1.3; // PULL: how hard the search runs towards its goal. 1 finds the best way, and a little more finds nearly as good ones much sooner

/**
 * json: a board without wires. netlist: as readNetlist gives it. need: net → mm, where the current asks for a width.
 * avoid: how much dearer a wire is through a copper area that carries a large current. It would make that narrower. dearer: the same for any other area.
 * least: no wire is thinner. Without it: what the code says for the board.
 * pause: awaited now and then, so that whoever waits can stop this. → { ok, wires, open, full, steps }
 * wires: [{ net, points: [{ x, y, side, width } | { x, y, via: true }], ends }] in mm. open: pads that no wire reached. full: places where wires still cross.
 */
export async function findWires(json, netlist, { need, via = { hole: 0.3, outer: 0.6 }, gap = 0.15, least = Math.max(0.2, json.find((e) => e.type === "pcb_board").min_trace_width || 0), rounds = 60, effort = 2e7, seed = 1, avoid = 5, dearer = DEARER, pause = async () => {} } = {}) {
  const TIGHT = um(FACTORY.COPPER_GAP) + 15, WISH = um(gap) + 10 - TIGHT, EASY = WISH + 100; // pads: TIGHT is the least. Less than WISH more than that is dear
  const B = readBoard(json, netlist, { need, via, gap: TIGHT, least }), { nets } = B, between = um(gap);
  const widest = Math.max(B.via.half, ...nets.map((n) => n.aim)), R = widest + 400; // as far as anything matters
  const b = around(B.edge), M = Math.ceil((widest + POUR_GAP + NECK + widest) / G) + 3, X0 = Math.floor((b.x0 * 1000) / G) - M, Y0 = Math.floor((b.y0 * 1000) / G) - M, W = Math.ceil((b.x1 * 1000) / G) + M - X0 + 1, H = Math.ceil((b.y1 * 1000) / G) + M - Y0 + 1, N = W * H;
  const px = (i) => (X0 + (i % W)) * G, py = (i) => (Y0 + Math.floor(i / W)) * G, rows = (box, d, f) => { // every cell of a box that is d larger
    const i0 = Math.max(0, Math.floor((box.x0 * 1000 - d) / G) - X0), i1 = Math.min(W - 1, Math.ceil((box.x1 * 1000 + d) / G) - X0), j0 = Math.max(0, Math.floor((box.y0 * 1000 - d) / G) - Y0), j1 = Math.min(H - 1, Math.ceil((box.y1 * 1000 + d) / G) - Y0);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * W + i, (X0 + i) * G, (Y0 + j) * G);
  };

  // How wide a wire may be here: half of it, for everybody, and for the one net whose own thing stands in the way.
  const first = new Int16Array(2 * N).fill(-FAR), owner = new Int16Array(2 * N).fill(NOBODY), second = new Int16Array(2 * N).fill(FAR);
  const fill = (rings, f) => { // cells inside, row after row
    const box = around(rings[0]);
    for (let j = Math.max(0, Math.ceil((box.y0 * 1000) / G) - Y0); j <= Math.min(H - 1, Math.floor((box.y1 * 1000) / G) - Y0); j++) {
      const y = ((Y0 + j) * G + 0.01) / 1000, at = [];
      for (const r of rings) for (let k = 0, m = r.length - 1; k < r.length; m = k++) if (r[k].y > y !== r[m].y > y) at.push(((r[m].x - r[k].x) * (y - r[k].y)) / (r[m].y - r[k].y) + r[k].x);
      at.sort((p, q) => p - q);
      for (let k = 0; k + 1 < at.length; k += 2) for (let i = Math.ceil((at[k] * 1000) / G) - X0; i <= Math.floor((at[k + 1] * 1000) / G) - X0; i++) f(j * W + i);
    }
  };
  fill([B.edge], (i) => { first[i] = first[N + i] = FAR; });
  const limit = (c, v, net) => { if (v < first[c]) { if (owner[c] !== net) second[c] = first[c]; first[c] = v; owner[c] = net; } else if (net !== owner[c] && v < second[c]) second[c] = v; };
  B.edge.forEach((p, i) => { const q = B.edge[(i + 1) % B.edge.length], d = line(p, q), box = around([p, q]); rows(box, R, (c, x, y) => { const v = Math.floor(d(x, y)) - um(FACTORY.EDGE_GAP) - 10; if (v < R) { limit(c, v, NOBODY); limit(N + c, v, NOBODY); } }); });
  for (const t of B.things) rows(t.box, R + t.gap, (c, x, y) => { const v = Math.max(-FAR, Math.floor(t.dist(x, y)) - t.gap); if (v < R) for (const s of t.sides) limit(s * N + c, v, t.net); });
  const BESIDE = 100, noVia = new Uint8Array(N); // too near to a pad, whoever it belongs to, or to another hole. BESIDE: so much board between a via and a pad, or the solder runs down the hole
  for (const t of B.things) if (t.pad) rows(t.box, B.via.half + BESIDE, (c, x, y) => { if (t.dist(x, y) < B.via.half + BESIDE) noVia[c] = 1; });
  for (const t of B.drills) rows(t.box, B.via.hole + t.gap, (c, x, y) => { if (t.dist(x, y) < B.via.hole + t.gap) noVia[c] = 1; });
  const head = new Uint8Array(N), slim = Math.min(...nets.map((n) => n.aim)) + 10; for (const h of B.heads) rows({ x0: h.x - h.r, y0: h.y - h.r, x1: h.x + h.r, y1: h.y + h.r }, widest, (c, x, y) => { const dx = x - h.x * 1000, dy = y - h.y * 1000, d = Math.sqrt(dx * dx + dy * dy) - h.r * 1000; if (d < slim) head[c] = 1; if (d < B.via.half) noVia[c] = 1; });
  // Copper areas: whose is this place, a little inside the area.
  const poured = new Int16Array(2 * N).fill(NOBODY);
  for (const n of nets) for (const p of n.pours) {
    fill(p.rings, (c) => { poured[p.side * N + c] = n.id; });
    for (const r of p.rings) r.forEach((q, i) => { const o = r[(i + 1) % r.length], d = line(q, o); rows(around([q, o]), NECK, (c, x, y) => { if (d(x, y) < NECK && poured[p.side * N + c] === n.id) poured[p.side * N + c] = NOBODY; }); });
  }

  // Where wires are, as each width sees it: how many nets are too near for a wire of this half width.
  const halves = [...new Set([...nets.flatMap((n) => [n.least, n.aim, n.strong ? n.strongWidth * 500 : n.least]), B.via.half, POUR_GAP + NECK - between])].sort((p, q) => p - q), K = halves.length, VIA = halves.indexOf(B.via.half), AREA = halves.indexOf(POUR_GAP + NECK - between);
  for (const n of nets) { n.kAim = halves.indexOf(n.aim); n.kLeast = halves.indexOf(n.least); n.kStrong = halves.indexOf(n.strong ? n.strongWidth * 500 : n.least); n.edges = []; n.lost = []; n.painted = null; }
  const taken = halves.map(() => new Uint8Array(2 * N)), stamp = new Int32Array(2 * N); let stamps = 0;
  const disc = (r) => { const out = [], m = Math.ceil(r / G); for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) if (Math.sqrt(i * i + j * j) * G < r - 0.5) out.push(j * W + i); return Int32Array.from(out); };
  const discs = new Map(), discOf = (a, k) => { const key = a * 100 + k; if (!discs.has(key)) discs.set(key, disc(Math.max(halves[a] + between + halves[k], a === VIA && k === VIA ? 2 * B.via.hole + um(FACTORY.VIA_TO_VIA) : 0))); return discs.get(key); };
  const posOf = (c) => (c >= N ? c - N : c);
  const lay = (n) => { // puts the wires of a net on the board
    n.painted = halves.map((_, k) => {
      const mine = ++stamps, out = [], t = taken[k];
      const put = (c, d) => { for (let i = 0; i < d.length; i++) { const q = c + d[i]; if (stamp[q] !== mine) { stamp[q] = mine; out.push(q); t[q]++; } } };
      for (const e of n.edges) for (let i = 0; i < e.cells.length; i++) { const c = e.cells[i]; if (i && posOf(e.cells[i - 1]) === posOf(c)) { put(c, discOf(VIA, k)); put(e.cells[i - 1], discOf(VIA, k)); } else put(c, discOf(e.wide[i], k)); }
      return Int32Array.from(out);
    });
  };
  const lift = (n) => { n.painted?.forEach((list, k) => { const t = taken[k]; for (let i = 0; i < list.length; i++) t[list[i]]--; }); n.painted = null; };

  const room = (c, n) => (owner[c] === n.id ? second[c] : first[c]);
  // What each place is to a net, in one byte: how much room it has for a wire, whose copper area it is in, and whether a via fits. The search looks at nothing else that stands still.
  const FITS = 128, TIERS = 8, dear = new Float32Array(FITS);
  const placesOf = (n, least) => {
    const out = new Uint8Array(2 * N);
    for (let c = 0; c < 2 * N; c++) {
      const r = owner[c] === n.id ? second[c] : first[c]; if (r < least) continue;
      const wide = r >= n.aim, spare = r - (wide ? n.aim : least), p = poured[c];
      out[c] = (wide ? 4 : 1) + (spare < WISH ? 0 : spare < EASY ? 1 : 2) + TIERS * (head[posOf(c)] && !n.pours.length ? 3 : p === NOBODY || p === n.id ? 0 : nets[p].heavy ? 2 : 1);
    }
    if (!n.flat) for (let i = 0; i < N; i++) if (!noVia[i] && out[i] && out[N + i] && room(i, n) >= B.via.half && room(N + i, n) >= B.via.half) out[i] |= FITS;
    return out;
  };
  for (let k = 0; k < FITS; k++) { const t = k % TIERS; dear[k] = ((t && t < 4 ? 1.5 : 1) + [2, 0.15, 0][(t - 1) % 3]) * [1, dearer, avoid, UNDER_HEAD][Math.min(3, Math.floor(k / TIERS))]; }
  const isVia = (e, i) => i > 0 && posOf(e.cells[i - 1]) === posOf(e.cells[i]);
  /** The places of a wire that are in the way of others. Its own net is lifted. */
  const crossings = (e) => { const out = []; for (let i = 0; i < e.cells.length; i++) { const c = e.cells[i]; if (taken[e.wide[i]][c] || (isVia(e, i) && (taken[VIA][c] || taken[VIA][e.cells[i - 1]]))) out.push(c); } return out; };

  // --- the search: from one piece of a net to the nearest other piece
  const cost = new Int32Array(2 * N), seen = new Int32Array(2 * N), came = new Uint8Array(2 * N), past = new Float32Array(2 * N); let run = 0, steps = 0; // past: how often this place was fought over
  const heap = new Int32Array(BUCKETS).fill(-1); let next = new Int32Array(1 << 20), cellAt = new Int32Array(1 << 20), entries = 0;
  const around8 = DIRS.map(([i, j]) => j * W + i), START = 9, THROUGH = 8;
  const item = new Int32Array(2 * N), itemRun = new Int32Array(2 * N); let marks = 0; // which pad, wire or area of this net is here
  const at = (c) => (itemRun[c] === marks ? item[c] : 0), mark = (c, id) => { itemRun[c] = marks; item[c] = id; };
  const ownHoles = new Int32Array(N); let holeRun = 0;

  /** from: lists of cells to start at. goal(item) → is this where it may end? boxes: around what it looks for. press: how dear another net's wire is, Infinity for a wall */
  function search(n, from, goal, boxes, press, thick) {
    const pull = press === Infinity ? 1 : PULL;
    run++; entries = 0;
    const wide = taken[n.kAim], thin = taken[thick ? n.kStrong : n.kLeast], vias = taken[VIA], most = BUCKETS / 2, place = thick ? (n.strongPlaces ||= placesOf(n, n.strongWidth * 500)) : (n.places ||= placesOf(n, n.least));
    const few = boxes.length <= 80 && boxes.filter((a, k) => !boxes.some((b, l) => a !== b && b.i0 <= a.i0 && b.i1 >= a.i1 && b.j0 <= a.j0 && b.j1 >= a.j1 && (b.sides | a.sides) === b.sides && (l < k || b.i0 < a.i0 || b.i1 > a.i1 || b.j0 < a.j0 || b.j1 > a.j1 || b.sides !== a.sides)));
    const guess = (c) => { // at least as dear as this is the rest of the way
      if (!few) return 0;
      const p = posOf(c), j = (p / W) | 0, i = p - j * W, other = c >= N ? 1 : 2; let d = 1e9;
      for (let k = 0; k < few.length; k++) { const o = few[k], x = i < o.i0 ? o.i0 - i : i > o.i1 ? i - o.i1 : 0, y = j < o.j0 ? o.j0 - j : j > o.j1 ? j - o.j1 : 0, g = (x > y ? 10 * x + 4 * y : 10 * y + 4 * x) + (o.sides === other ? VIA_COST : 0); if (g < d) d = g; }
      return Math.round(d * pull);
    };
    let low = Infinity, left = 0, end = -1;
    const push = (c, f) => { if (entries === next.length) { const a = new Int32Array(2 * entries), z = new Int32Array(2 * entries); a.set(next); z.set(cellAt); next = a; cellAt = z; } const k = f & (BUCKETS - 1); next[entries] = heap[k]; cellAt[entries] = c; heap[k] = entries++; left++; if (f < low) low = f; };
    for (const cells of from) for (const c of cells) { if (seen[c] === run) continue; seen[c] = run; cost[c] = 0; came[c] = START; push(c, guess(c)); }
    while (left) {
      const k = low & (BUCKETS - 1), e = heap[k]; if (e < 0) { low++; continue; }
      heap[k] = next[e]; left--;
      const c = cellAt[e], g = cost[c]; if (seen[c] !== run || g < 0) continue; // done before
      if (g + guess(c) !== low) continue; // a better way was found since
      cost[c] = -g - 1; steps++; // closed
      if (came[c] !== START && at(c) && goal(at(c))) { end = c; break; }
      const was = came[c], side = c >= N ? 1 : 0;
      for (let d = 0; d < 8; d++) {
        let turn = 0; if (was < 8) { const q = Math.abs(was - d), t = q > 4 ? 8 - q : q; if (t > 2) continue; turn = BEND[t]; }
        const q = c + around8[d]; if (seen[q] === run && cost[q] < 0) continue;
        const what = place[q] & 127; if (!what) continue;
        let much = dear[what] + past[q];
        if (thin[q]) { if (press === Infinity) continue; much *= 1 + press * thin[q]; } else if (wide[q] && (what & 7) > 3) much += 0.5; // no room for its full width
        const v = g + Math.min(most, Math.round(STEP[d] * much)) + turn;
        if (seen[q] !== run || v < cost[q]) { seen[q] = run; cost[q] = v; came[q] = d; push(q, v + guess(q)); }
      }
      const q = side ? c - N : c + N, i = posOf(c); // to the other side
      if (was !== THROUGH && place[i] & FITS && ownHoles[i] !== holeRun && !(seen[q] === run && cost[q] < 0)) {
        const others = vias[c] + vias[q]; if (others && press === Infinity) continue;
        const v = g + Math.min(most, Math.round((thick ? 20 * VIA_COST : VIA_COST) + (others ? VIA_LIKE * (1 + past[c] + past[q]) * press * others : 0)));
        if (seen[q] !== run || v < cost[q]) { seen[q] = run; cost[q] = v; came[q] = THROUGH; push(q, v + guess(q)); }
      }
    }
    heap.fill(-1);
    if (end < 0) return null;
    const cells = [end]; for (let c = end; came[c] !== START;) { c = came[c] === THROUGH ? (c >= N ? c - N : c + N) : c - around8[came[c]]; cells.push(c); }
    return cells.reverse();
  }
  /** Wide where there is room, thin where there is not. A short wide piece between two thin ones stays thin. */
  function widths(n, cells, thin = n.kLeast) {
    const wide = Math.max(thin, n.kAim), out = Uint8Array.from(cells, (c) => (room(c, n) >= halves[wide] && !taken[wide][c] ? wide : thin));
    for (let i = 0; i < out.length;) { let j = i; while (j < out.length && out[j] === out[i]) j++; if (out[i] === wide && wide !== thin && j - i < 8 && i && j < out.length) out.fill(thin, i, j); i = j; }
    return out;
  }

  // --- a net: its pads, the wires between them, and its copper areas
  const cellOf = (x, y) => (Math.round((y * 1000) / G) - Y0) * W + Math.round((x * 1000) / G) - X0;
  for (const n of nets) {
    n.items = n.pads.map((p) => {
      const cells = [], mid = cellOf(p.x, p.y);
      rows(p.box, 0, (c, x, y) => { if (p.dist(x, y) <= -60) for (const s of p.sides) cells.push(s * N + c); });
      if (!cells.length) for (const s of p.sides) cells.push(s * N + mid);
      return { pad: p, cells, strong: n.strong?.has(p.ref) };
    });
    for (const f of n.fixed) { // a wire that the code drew
      const dx = f.b.x - f.a.x, dy = f.b.y - f.a.y, l = Math.max(1, Math.ceil((Math.sqrt(dx * dx + dy * dy) * 1000) / G)), cells = new Set();
      for (let i = 0; i <= l; i++) { const c = cellOf(f.a.x + (dx * i) / l, f.a.y + (dy * i) / l); for (const s of f.through ? [0, 1] : [f.side]) cells.add(s * N + c); }
      if (!f.alone || [...cells].some((c) => poured[c] === n.id)) n.items.push({ fixed: f, cells: [...cells], strong: !!n.strong && f.width >= n.strongWidth }); // a via that joins nothing needs no wire
    }
  }
  const boxOf = (cells) => { let i0 = 1e9, j0 = 1e9, i1 = -1, j1 = -1, sides = 0; for (const c of cells) { const p = posOf(c), j = (p / W) | 0, i = p - j * W; sides |= c >= N ? 2 : 1; if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; } return { i0, j0, i1, j1, sides }; };
  const discHoles = disc(2 * B.via.hole + um(FACTORY.VIA_TO_VIA)), flood = new Int32Array(2 * N), side4 = [1, -1, W, -W];

  /** Which pads, wires and copper areas of a net hang together. The net is lifted. */
  function groups(n) {
    marks++; holeRun++;
    const up = [0], ids = new Map(), byId = new Map(), areas = new Map(), inArea = (c) => poured[c] === n.id && !taken[AREA][c];
    const find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, join = (p, q) => { up[find(p)] = find(q); };
    const areaAt = (c) => { // the whole area around this place, once
      if (at(c) && areas.has(item[c])) return item[c];
      const id = up.length, free = taken[AREA]; up.push(id); let n0 = 0, n1 = 1; flood[0] = c; mark(c, id);
      while (n0 < n1) { const q = flood[n0++]; for (let k = 0; k < 4; k++) { const o = q + side4[k]; if (poured[o] === n.id && !free[o] && !(itemRun[o] === marks && item[o] === id)) { itemRun[o] = marks; item[o] = id; flood[n1++] = o; } } }
      const cells = flood.slice(0, n1); areas.set(id, { id, cells, box: boxOf(cells) }); return id;
    };
    const add = (t) => { // a pad or a wire, with what it lies on and what it was laid to
      const id = up.length; up.push(id); ids.set(t, id); byId.set(id, t); t.box ||= boxOf(t.cells);
      for (const c of t.cells) if (n.pours.length && inArea(c)) join(id, areaAt(c)); else { if (at(c)) join(id, item[c]); mark(c, id); }
      for (const o of t.ends || []) if (ids.has(o)) join(id, ids.get(o));
      if (t.ends) for (let i = 1; i < t.cells.length; i++) if (isVia(t, i)) for (const o of discHoles) ownHoles[posOf(t.cells[i]) + o] = holeRun;
    };
    const pieces = () => { const out = new Map(); for (const [id, t] of byId) { const r = find(id); if (!out.has(r)) out.set(r, { r, list: [], areas: [] }); out.get(r).list.push(t); } for (const a of areas.values()) out.get(find(a.id))?.areas.push(a); return [...out.values()]; };
    return { add, find, pieces, inArea, thingAt: (c) => byId.get(item[c]) || "area" };
  }
  /** Of the pieces that a search did not get out of: those that got nowhere, and not those that were only looking for them. dead: piece → how far it came */
  const stranded = (pieces, dead) => { const all = [...dead.values()], most = Math.max(Math.min(...all), Math.max(...all) / 8); return pieces.filter((p) => dead.get(p.r) <= most); };
  /** Lays wires until all these pads and wires hang together. thick: wires that the current asks for. → the pieces that nothing can reach */
  function connect(n, things, edges, press, thick) {
    const g = groups(n), dead = new Map(); for (const t of things) g.add(t);
    for (;;) {
      const pieces = g.pieces(), open = pieces.filter((p) => !dead.has(p.r)); if (pieces.length < 2 || !open.length) return dead.size ? stranded(pieces, dead) : [];
      const sizeOf = (p) => p.list.reduce((s, t) => s + t.cells.length, 0) + p.areas.reduce((s, a) => s + a.cells.length, 0), from = open.map((p) => ({ p, size: sizeOf(p) })).reduce((p, q) => (q.size < p.size ? q : p)).p;
      const before = steps, way = search(n, [...from.list, ...from.areas].map((t) => t.cells), (id) => g.find(id) !== from.r, pieces.flatMap((p) => (p === from ? [] : [...p.list, ...p.areas].map((t) => t.box))), press, thick);
      if (!way) { dead.set(from.r, steps - before); continue; }
      const e = { cells: Int32Array.from(way), ends: [way[0], way.at(-1)].map(g.thingAt), wide: widths(n, way, thick ? n.kStrong : n.kLeast), strong: thick };
      g.add(e); edges.push(e); dead.clear();
    }
  }
  /** Takes out the wires that cross others, joins what is left, and lays the net again. With press = Infinity nothing of others is crossed. */
  function mend(n, press, { fresh = false } = {}) {
    lift(n);
    let edges = fresh ? [] : n.edges.filter((e) => !crossings(e).length);
    for (let before = -1; before !== edges.length;) { before = edges.length; const all = new Set([...n.items, ...edges]); edges = edges.filter((e) => e.ends.every((t, i) => (t === "area" ? poured[e.cells[i ? e.cells.length - 1 : 0]] === n.id && !taken[AREA][e.cells[i ? e.cells.length - 1 : 0]] : all.has(t)))); }
    if (n.strong) connect(n, [...n.items, ...edges].filter((t) => t.strong), edges, press, true);
    n.lost = connect(n, [...n.items, ...edges], edges, press, false); n.edges = edges; lay(n);
  }
  const sizeOf = (n) => n.edges.reduce((s, e) => { let l = 0; for (let i = 1; i < e.cells.length; i++) { const c = e.cells[i], d = Math.abs(c - e.cells[i - 1]), p = poured[c]; l += d === N ? VIA_COST : (d === 1 || d === W ? 10 : 14) * (e.wide[i] === n.kAim ? 1 : 1.3) * (head[posOf(c)] && !n.pours.length ? UNDER_HEAD : p === NOBODY || p === n.id ? 1 : nets[p].heavy ? avoid : dearer); } return s + l; }, 0);
  /** Is a net in one piece? One with a copper area can be cut by the wires of others. */
  const whole = (n) => { const g = groups(n); for (const t of [...n.items, ...n.edges]) g.add(t); return g.pieces().length < 2; };

  // --- all nets together
  let dice = seed; const roll = () => { dice ^= dice << 13; dice ^= dice >>> 17; dice ^= dice << 5; return (dice >>> 0) / 4294967296; };
  const spread = (n) => { const q = around(n.pads.map((p) => ({ x: p.x, y: p.y }))); return q.x1 - q.x0 + q.y1 - q.y0; };
  const order = nets.filter((n) => n.pads.length > 1).sort((p, q) => q.heavy - p.heavy || q.flat - p.flat || (p.pours.length > 0) - (q.pours.length > 0) || spread(p) - spread(q) || p.id - q.id);
  const lifted = (n, f) => { lift(n); try { return f(n); } finally { lay(n); } }, torn = (n) => n.pours.length > 0 && !lifted(n, whole);
  const wrong = () => order.filter((n) => n.lost.length || lifted(n, () => n.edges.some((e) => crossings(e).length)) || torn(n));
  const beside = disc(PRESS.beside);
  let press = PRESS.first, round = 0, list = order, last = performance.now(), best = Infinity, since = 0; const rest = async () => { if (performance.now() - last > 40) { await pause(); last = performance.now(); } }, log = [];
  for (; round < rounds && list.length && steps < effort; round++) {
    for (const n of list) { mend(n, press); await rest(); }
    list = wrong(); log.push(list.length); since = list.length < best ? 0 : since + 1; best = Math.min(best, list.length);
    if (list.some((n) => n.lost.length)) break; // a pad that is walled in, even where wires may cross. No other round helps
    for (const n of list) lifted(n, () => { for (const e of n.edges) { const mine = ++stamps; for (const c of crossings(e)) for (const o of beside) if (stamp[c + o] !== mine) { stamp[c + o] = mine; past[c + o] += PRESS.again; } } });
    press = Math.min(PRESS.most, press * PRESS.more);
    if (since >= PATIENCE && list.length) { list = [...order]; since = 0; } // a quarrel that does not end: the others have to make room as well
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(roll() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    await rest();
  }
  const ok = !list.length;
  if (ok) for (let k = 0; k < 2; k++) for (const n of [...order].sort((p, q) => sizeOf(q) - sizeOf(p) || p.id - q.id)) { // now each net once more, with all others in their places: shorter, and wide where there is room
    const was = n.edges, size = sizeOf(n); past.fill(0); mend(n, Infinity, { fresh: true }); await rest();
    if (n.lost.length || sizeOf(n) >= size || order.some(torn)) { lift(n); n.edges = was; n.lost = []; for (const e of was) e.wide = widths(n, e.cells, e.strong ? n.kStrong : n.kLeast); lay(n); }
  }

  // --- the wires in mm
  const at3 = (c) => ({ x: px(posOf(c)) / 1000, y: py(posOf(c)) / 1000, side: c >= N ? 1 : 0 }), wires = [], full = [], ends = []; // ends: the last pieces to the middle of a pad, which are in no grid
  for (const n of order) lifted(n, () => { for (const e of n.edges) {
    const points = [];
    for (let i = 0; i < e.cells.length; i++) { const p = at3(e.cells[i]); if (isVia(e, i)) points.push({ ...p, via: true }); points.push({ ...p, width: (2 * Math.min(halves[e.wide[i]], i + 1 < e.cells.length && !isVia(e, i + 1) ? halves[e.wide[i + 1]] : 1e9)) / 1000 }); }
    for (const [k, t] of e.ends.entries()) if (t.pad) { // to the middle of the pad, no wider than there is room
      const p = k ? points.at(-1) : points[0], q = t.pad, l = Math.max(1, Math.ceil(((Math.abs(q.x - p.x) + Math.abs(q.y - p.y)) * 1000) / (G / 2))), on = Array.from({ length: l + 1 }, (_, i) => ({ x: p.x + ((q.x - p.x) * i) / l, y: p.y + ((q.y - p.y) * i) / l })), cells = on.map((o) => p.side * N + cellOf(o.x, o.y));
      if (Math.abs(q.x - p.x) + Math.abs(q.y - p.y) < 1e-6 || (q.odd && on.some((o) => q.dist(o.x * 1000, o.y * 1000) > 0))) continue; // round a corner: the wire is on the pad already
      const near = ends.filter((o) => o.net !== n && o.side === p.side), fits = (half) => cells.every((c) => room(c, n) >= half) && near.every((o) => gapOf({ at: [p, q], r: half / 1000 }, o).gap >= between / 1000 - 1e-6); // and no wider than the pad, beside which others may end as well
      let w = halves.length - 1; while (w >= 0 && !(2 * halves[w] <= p.width * 1000 && halves[w] <= Math.max(n.least, q.deep * 1000) && fits(halves[w]) && cells.every((c) => !taken[w][c]))) w--;
      if (w < 0) continue;
      const stub = { x: q.x, y: q.y, side: p.side, width: halves[w] / 500 }; ends.push({ at: [{ x: p.x, y: p.y }, q], r: halves[w] / 1000, net: n, side: p.side }); if (k) { points.push(stub); p.width = stub.width; } else points.unshift(stub);
    }
    wires.push({ net: n.n, points: straight(points), ends: e.ends.map((t) => t.pad?.e || null) });
    if (!ok) for (const c of crossings(e)) full.push({ ...at3(c), net: n.n });
  } });
  // A large pad below a part carries its heat. It gets vias down to the area of its net on the other side, and so do the pads beside it that the drawing splits it into.
  const drilled = wires.flatMap((w) => w.points.filter((p) => p.via));
  if (ok) for (const { e, s, net: n, side } of B.cooling) lifted(n, () => {
    const d = (2 * B.via.half) / 1000, across = (v) => { const k = Math.floor((v - d) / COOL_STEP + 1e-6) + 1; return Array.from({ length: k }, (_, i) => (i - (k - 1) / 2) * COOL_STEP); }, a = ((s.deg || 0) * Math.PI) / 180, other = (1 - side) * N;
    for (const u of across(s.w)) for (const v of across(s.h)) {
      const x = um(s.x + u * Math.cos(a) - v * Math.sin(a)) / 1000, y = um(s.y + u * Math.sin(a) + v * Math.cos(a)) / 1000, c = cellOf(x, y), X = x * 1000, Y = y * 1000;
      if (poured[other + c] !== n.id || taken[AREA][other + c] || room(other + c, n) < B.via.half || taken[VIA][other + c] || B.drills.some((h) => h.dist(X, Y) < B.via.hole + h.gap) || drilled.some((p) => Math.hypot(p.x - x, p.y - y) * 1000 < 2 * B.via.hole + um(FACTORY.VIA_TO_VIA))) continue;
      const on = { x, y, width: n.least / 500 }; drilled.push(on); wires.push({ net: n.n, points: [{ ...on, side }, { x, y, side: 1 - side, via: true }, { ...on, side: 1 - side }], ends: [e, null] });
    }
  });
  return { ok, wires, steps, rounds: round, log, cells: N, full, open: list.flatMap((n) => n.lost.map((p) => ({ net: n.n, pads: p.list.flatMap((t) => (t.pad ? [t.pad] : [])) }))) };
}

/** Leaves out the points that lie on a straight line between their neighbours and change nothing. */
function straight(points) {
  return points.filter((p, i) => { const a = points[i - 1], b = points[i + 1]; return !a || !b || p.via || a.via || b.via || a.width !== p.width || Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) > 1e-9 || (p.x - a.x) * (b.x - p.x) + (p.y - a.y) * (b.y - p.y) < 0; });
}
