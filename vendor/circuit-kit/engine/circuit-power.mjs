// Supplies of more than 1 A: do they reach their plugs through connectors and copper that can carry them?
import { voltsOf } from "./circuit-netlist.mjs";
import { ampsOf, isConnector, isHeader, PIN_AMPS } from "./circuit-connectors.mjs";
import { around, boardOutline, isPad, padShape, ringPoints } from "./circuit-geometry.mjs";

export const FROM_AMPS = 1;
const WARMER = 20, THICK = 0.035; // °C, and mm of copper: the usual 1 oz, which both outer sides have
/** Width in mm of a copper strip on the outside of a board that gets 20 °C warmer. IPC-2221: I = 0.048 · ΔT^0.44 · A^0.725, A in square mils. */
export const widthFor = (amps) => ((amps / (0.048 * WARMER ** 0.44)) ** (1 / 0.725) * 0.0254 ** 2) / THICK;
const VIA_WALL = 0.02; // mm of copper in a hole

const PITCH = 0.25, AXIS = (Math.PI / 8) * PITCH, SLANT = AXIS / Math.SQRT2; // what one step between cells carries, in mm of width, so that a cut in any direction counts as long as it is
const EDGES = 0.16; // the cells lose this much of the width of a trace at its two edges: with it, 0.2 to 4 mm come out right within 0.05 mm or 5 %, at any angle
/** The copper of one net as cells of 0.25 mm on two sides. A cell that is half covered carries half. */
function copperOf(json, net, edge) {
  const b = around(edge), W = Math.ceil((b.x1 - b.x0) / PITCH) + 3, H = Math.ceil((b.y1 - b.y0) / PITCH) + 3, x0 = b.x0 - PITCH, y0 = b.y0 - PITCH;
  const cover = { top: new Float32Array(W * H), bottom: new Float32Array(W * H) }, through = new Map(); // through: cell → what the hole there carries
  const ids = new Set(net.pins.map((p) => p.id)), netIds = new Set(json.filter((e) => e.type === "source_net" && net.names.includes(e.name)).map((e) => e.source_net_id));
  const ports = new Map(json.filter((e) => e.type === "pcb_port").map((p) => [p.pcb_port_id, p.source_port_id])), traces = new Map(json.filter((e) => e.type === "source_trace").map((t) => [t.source_trace_id, t]));
  const cell = (x, y) => Math.round((y - y0) / PITCH) * W + Math.round((x - x0) / PITCH), paint = (side, k, v) => { if (v > cover[side][k]) cover[side][k] = Math.min(1, v); };
  const line = (side, p, q, r) => { // with round ends
    const X0 = Math.max(0, Math.floor((Math.min(p.x, q.x) - r - x0) / PITCH)), X1 = Math.min(W - 1, Math.ceil((Math.max(p.x, q.x) + r - x0) / PITCH)), Y0 = Math.max(0, Math.floor((Math.min(p.y, q.y) - r - y0) / PITCH)), Y1 = Math.min(H - 1, Math.ceil((Math.max(p.y, q.y) + r - y0) / PITCH));
    const dx = q.x - p.x, dy = q.y - p.y, l = dx * dx + dy * dy;
    for (let j = Y0; j <= Y1; j++) for (let i = X0; i <= X1; i++) { const x = x0 + i * PITCH, y = y0 + j * PITCH, t = l ? Math.max(0, Math.min(1, ((x - p.x) * dx + (y - p.y) * dy) / l)) : 0; paint(side, j * W + i, 0.5 + (r - Math.hypot(x - p.x - t * dx, y - p.y - t * dy)) / PITCH); }
  };
  const area = (side, rings) => { // the part of each cell that lies inside, from four lines across it
    const LINES = 4, row = new Float32Array(W), box = around(rings[0]);
    for (let j = Math.max(0, Math.floor((box.y0 - y0) / PITCH)); j <= Math.min(H - 1, Math.ceil((box.y1 - y0) / PITCH)); j++) {
      row.fill(0);
      for (let n = 0; n < LINES; n++) {
        const y = y0 + (j - 0.5 + (n + 0.5) / LINES) * PITCH, at = [];
        for (const r of rings) for (let k = 0, m = r.length - 1; k < r.length; m = k++) if (r[k].y > y !== r[m].y > y) at.push((((r[m].x - r[k].x) * (y - r[k].y)) / (r[m].y - r[k].y) + r[k].x - x0) / PITCH + 0.5);
        at.sort((p, q) => p - q);
        for (let k = 0; k + 1 < at.length; k += 2) { const a = Math.max(0, at[k]), z = Math.min(W, at[k + 1]); for (let i = Math.floor(a); i < z; i++) row[i] += (Math.min(z, i + 1) - Math.max(a, i)) / LINES; }
      }
      for (let i = 0; i < W; i++) if (row[i]) paint(side, j * W + i, row[i]);
    }
  };
  const pads = new Map(); // pin → cells
  for (const e of json) if (isPad(e) && ids.has(ports.get(e.pcb_port_id))) {
    const s = padShape(e), sides = s.side === "both" ? ["top", "bottom"] : [s.side], cells = [];
    const ring = s.points || [{ x: s.box.x0, y: s.box.y0 }, { x: s.box.x1, y: s.box.y0 }, { x: s.box.x1, y: s.box.y1 }, { x: s.box.x0, y: s.box.y1 }];
    for (const side of sides) area(side, [ring]);
    for (let y = s.box.y0 + PITCH / 2; y <= s.box.y1; y += PITCH / 2) for (let x = s.box.x0 + PITCH / 2; x <= s.box.x1; x += PITCH / 2) for (const side of sides) cells.push([side, cell(x, y)]);
    if (s.side === "both") for (const [, k] of cells) through.set(k, 1e3); // the pin itself is metal
    const pin = ports.get(e.pcb_port_id); pads.set(pin, [...(pads.get(pin) || []), ...cells]);
  }
  const onPad = (p, side) => [...pads.values()].some((cells) => cells.some(([s, k]) => s === side && k === cell(p.x, p.y)));
  const hole = (v) => { const r = (v.outer_diameter ?? 0.6) / 2, d = v.hole_diameter ?? 0.3, k = cell(v.x, v.y); for (const side of ["top", "bottom"]) line(side, v, v, r); through.set(k, Math.max(through.get(k) || 0, (Math.PI * d * VIA_WALL) / THICK)); };
  for (const t of json.filter((e) => e.type === "pcb_trace")) {
    const st = traces.get(t.source_trace_id);
    if (!(st ? (st.connected_source_port_ids || []).some((id) => ids.has(id)) || (st.connected_source_net_ids || []).some((id) => netIds.has(id)) : netIds.has(t.connection_name) || (t.connectsTo || []).some((id) => ids.has(ports.get(id))) || t.route.some((p) => p.layer && onPad(p, p.layer)))) continue;
    t.route.forEach((p, i) => {
      if (p.route_type === "via") { hole({ ...p, outer_diameter: p.outer_diameter ?? p.via_diameter, hole_diameter: p.hole_diameter ?? p.via_hole_diameter }); return; }
      const q = t.route[i - 1];
      if (q?.route_type === "wire" && q.layer === p.layer) line(p.layer, q, p, (Math.min(p.width, q.width) + EDGES) / 2);
    });
  }
  for (const e of json) if (e.type === "pcb_copper_pour" && netIds.has(e.source_net_id) && e.brep_shape) area(e.layer, [e.brep_shape.outer_ring, ...(e.brep_shape.inner_rings || [])].map((r) => ringPoints(r.vertices)));
  for (const e of json) if (e.type === "pcb_via" && (netIds.has(e.source_net_id) || (!e.source_net_id && ["top", "bottom"].some((s) => cover[s][cell(e.x, e.y)] > 0.5)))) hole(e);
  return { W, H, x0, y0, cover, through, pads };
}

const STEPS = (W) => [1, -1, W, -W, W + 1, -W - 1, W - 1, -W + 1], BACK = [1, 0, 3, 2, 5, 4, 7, 6, 8], TINY = 1e-4;
/** What each cell can pass on to its 8 neighbours and, as the ninth, through the board. Cells of the bottom come after those of the top. */
function graphOf(c) {
  if (c.can) return c;
  const N = c.W * c.H, can = new Float32Array(2 * N * 9), steps = STEPS(c.W);
  [c.cover.top, c.cover.bottom].forEach((cover, s) => { for (let k = 0; k < N; k++) if (cover[k]) for (let d = 0; d < 8; d++) { const v = k + steps[d]; if (v >= 0 && v < N) can[(s * N + k) * 9 + d] = (d < 4 ? AXIS : SLANT) * Math.min(cover[k], cover[v]); } });
  for (const [k, v] of c.through) can[k * 9 + 8] = can[(N + k) * 9 + 8] = v;
  return Object.assign(c, { can });
}

/**
 * How much copper joins some pins with others: the width in mm of the narrowest cut between them, over both sides and every way round.
 * It is found as a flow (Dinic): cells pass on what they carry, and no more than the narrowest cut comes through. Stops at `enough`.
 * → { width, at: a place on that cut, behind(cells): do these lie on the far side of it, so that they get no more than this either? }
 */
function joined(c, from, to, enough) {
  const N = c.W * c.H, { can } = graphOf(c), left = can.slice(), level = new Int32Array(2 * N), next = new Uint8Array(2 * N), queue = new Int32Array(2 * N), steps = STEPS(c.W);
  const node = ([side, k]) => (side === "bottom" ? N : 0) + k, start = [...new Set(from.map(node))], goal = new Uint8Array(2 * N); for (const q of to) goal[node(q)] = 1;
  if (start.some((u) => goal[u])) return { width: Infinity };
  const over = (u, d) => (d === 8 ? (u >= N ? u - N : u + N) : u + steps[d]);
  let sum = 0;
  for (;;) {
    level.fill(-1); next.fill(0); let head = 0, tail = 0, last = Infinity; // last: how far the goal is
    for (const u of start) { level[u] = 0; queue[tail++] = u; }
    while (head < tail) {
      const u = queue[head++], l = level[u] + 1; if (l > last) break;
      if (goal[u]) { last = level[u]; continue; }
      for (let d = 0, e = u * 9; d < 9; d++, e++) if (left[e] > TINY) { const v = over(u, d); if (level[v] < 0) { level[v] = l; queue[tail++] = v; } }
    }
    if (last === Infinity) { // the cut: ways that lead out of what was reached, all of them full. Its middle is where copper is missing
      let x = 0, y = 0, n = 0;
      for (let q = 0; q < tail; q++) { const u = queue[q]; for (let d = 0; d < 9; d++) if (can[u * 9 + d] > TINY && level[over(u, d)] < 0) { const k = u % N; x += k % c.W; y += Math.floor(k / c.W); n++; } }
      return { width: sum, at: n ? { x: c.x0 + (x / n) * PITCH, y: c.y0 + (y / n) * PITCH } : null, behind: (cells) => cells.every((q) => level[node(q)] < 0) };
    }
    const path = [];
    for (const s of start) for (;;) { // one way from the start to the goal, each step one level further
      path.length = 0; let u = s;
      while (!goal[u]) {
        let d = next[u]; while (d < 9 && !(left[u * 9 + d] > TINY && level[over(u, d)] === level[u] + 1)) d++;
        next[u] = d;
        if (d < 9) { path.push(u * 9 + d); u = over(u, d); continue; }
        if (!path.length) break;
        u = Math.floor(path.pop() / 9); next[u]++;
      }
      if (!goal[u]) break;
      let least = Infinity; for (const e of path) least = Math.min(least, left[e]);
      for (const e of path) { const a = Math.floor(e / 9), d = e % 9; left[e] -= least; left[over(a, d) * 9 + BACK[d]] += least; }
      sum += least; if (sum >= enough) return { width: sum };
    }
  }
}

const mm = (v) => (v < 0.995 ? v.toFixed(2) : v.toFixed(1)), A = (v) => `${Number(v.toFixed(1))} A`, mA = (v) => (v === undefined ? undefined : v / 1000);
const SLACK = 0.9; // the cells see a width to about 10 %
const passes = (c) => /diode|inductor|fuse|mosfet|transistor|switch/.test(c.ftype || "") && c.ftype !== "simple_led";

const STRONG = /terminal|jack|usb|type-?c|xt\d0|batter/i;
/** The connectors on a net, and which of them bring the supply in. Two checks ask that. */
export function plugsOn({ info, modules, ratings = {} }) {
  const text = (c) => info.get(c)?.part?.description || "", rated = (c) => mA((ratings[info.get(c)?.c] || ratings[c.ref])?.mA), by = (n, c) => n.pins.filter((p) => p.comp === c);
  const plugs = (n) => [...new Set(n.pins.map((p) => p.comp))].filter((c) => isConnector(c, text(c)));
  const carries = (c, n) => { const a = ampsOf(c, info.get(c)); return a ? a.amps * (a.whole ? 1 : Math.max(1, by(n, c).length)) : 0; };
  // A plug that only carries this supply and ground brings it in. One with a rating is a load.
  const inlets = (n) => plugs(n).filter((c) => rated(c) === undefined && !modules.some((m) => m.plugsInto?.includes(c.ref)) && c.pins.every((p) => !p.net || p.net === n || p.net.ground))
    .sort((a, b) => STRONG.test(text(b)) - STRONG.test(text(a)) || carries(b, n) - carries(a, n));
  return { text, rated, by, plugs, carries, inlets };
}

/**
 * Every supply that gives more than 1 A, by what the code says of it or of its plugs. Where the code says of neither, the check is open: most
 * boards with a motor or a strip of lights need more. wires: is the copper there? Connectors and what the code draws are judged without it.
 * needs: a Map that gets, for each net, how wide its copper has to be and between which parts: { width, refs }. The router keeps to it.
 */
export function checkHighCurrent(json, net, info, modules, ratings = {}, { wires = true, needs } = {}) {
  const faults = [], notes = [], unknown = [], small = [], edge = boardOutline(json.find((e) => e.type === "pcb_board")), ground = net.nets.find((n) => n.ground);
  const cells = new Map(), copper = (n) => { if (!cells.has(n)) cells.set(n, copperOf(json, n, edge)); return cells.get(n); };
  const { text, rated, by, plugs, carries, inlets } = plugsOn({ info, modules, ratings });
  const kind = (c) => (isHeader(c) ? "pin header" : /terminal/i.test(text(c)) ? "terminal" : "connector");

  for (const n of net.nets.filter((n) => !n.ground)) {
    let gives = Math.max(0, ...[...n.names, n.name].map((k) => mA(ratings[k]?.mA) || 0));
    if (gives && gives <= FROM_AMPS) small.push(`${n.name} ${A(gives)}`);
    if (!gives) { // the code does not say. Then the plugs say it, or nobody does
      const [into] = inlets(n), brought = into && STRONG.test(text(into));
      if (!(n.supply || brought) || (!into && modules.some((m) => m.known && m.plugsInto?.some((ref) => n.pins.some((p) => p.comp.ref === ref))))) continue; // no supply, or one that comes out of a module: a plain USB port's 500 mA, which the check "current" counts
      const out = plugs(n).filter((c) => c !== into && !modules.some((m) => m.known && m.plugsInto?.includes(c.ref))), silent = out.filter((c) => rated(c) === undefined).map((c) => c.ref);
      gives = out.reduce((s, c) => s + (rated(c) || 0), 0);
      if (silent.length) unknown.push(`nobody says how much ${silent.slice(0, 8).join(", ")}${silent.length > 8 ? " and others" : ""} ${silent.length > 1 ? "take" : "takes"} from ${n.name}, nor how much ${n.name} gives. More than ${FROM_AMPS} A needs wide copper and a strong connector. The code can say it: export const ratings = { ${n.name}: { mA: 2000 }, ${silent[0]}: { mA: 300 } }`);
    }
    if (gives <= FROM_AMPS) continue;
    // Where the supply comes in: at a plug, or through a fuse or the like from a plug on the net before.
    const chain = [{ net: n }]; let inlet = inlets(n)[0];
    for (let at = n; !inlet && chain.length < 4;) {
      const way = [...new Set(at.pins.map((p) => p.comp))].filter(passes).flatMap((c) => c.pins.filter((p) => p.net && p.net !== at && !p.net.ground && !chain.some((q) => q.net === p.net)).map((p) => ({ c, up: p.net }))).sort((a, b) => inlets(b.up).length - inlets(a.up).length)[0];
      if (!way) break;
      chain[chain.length - 1].from = way.c; chain.push({ net: way.up }); at = way.up; inlet = inlets(at)[0];
    }
    const module = !inlet && modules.find((m) => m.plugsInto?.some((ref) => n.pins.some((p) => p.comp.ref === ref)) && m.topMark === "USB");
    const maker = !inlet && !module && [...new Set(n.pins.filter((p) => p.comp.ftype === "simple_chip" && p.labels.some((l) => /^(V?OUT\d*|SW|LX)$/i.test(l))).map((p) => p.comp))][0];
    if (inlet) chain.at(-1).from = inlet; else if (module) chain.splice(1), chain[0].from = net.comps.find((c) => module.plugsInto.includes(c.ref) && by(n, c).length); else if (maker) chain.splice(1), chain[0].from = maker;
    else { unknown.push(`${n.name} gives ${A(gives)}, and the engine cannot tell where it comes in. Give it a terminal or a socket with only ${n.name} and GND`); continue; }

    const loads = plugs(n).filter((c) => c !== inlet && !chain.some((q) => q.from === c) && !modules.some((m) => m.known && m.plugsInto?.includes(c.ref)));
    // What a plug may draw: what the code says, else as much as its pins carry.
    const draw = (c) => Math.min(gives, rated(c) ?? (carries(c, n) || PIN_AMPS));
    for (const c of [inlet, ...loads].filter(Boolean)) {
      const own = c === inlet, needs = own ? gives : rated(c), on = own ? chain.at(-1).net : n, a = ampsOf(c, info.get(c));
      if (needs === undefined) continue;
      if (!a) { unknown.push(`${c.ref} carries ${A(needs)}, and neither the supplier's list nor the engine says what it can take`); continue; }
      const can = Math.min(carries(c, on), ground && by(ground, c).length ? carries(c, ground) : Infinity), pins = by(on, c).length;
      if (can < needs - 1e-6) faults.push(`${c.ref} ${own ? `brings in ${A(needs)} for ${n.name}` : `gives ${A(needs)}`} through ${pins > 1 ? `${pins} pins` : "one pin"}, and ${isHeader(c) ? `a 2.54 mm pin takes ${A(a.amps)} at most` : `this ${kind(c)} takes ${A(a.amps)}${a.whole || pins < 2 ? "" : " a pin"} at most`}. Use a screw terminal that carries it, such as C8465 (10 A)${isHeader(c) ? ", or share the current between more pins" : ""}`);
    }

    // The copper: from the inlet to each plug, and back on the ground.
    const legs = [...chain.map((q, k) => ({ on: q.net, from: q.from, to: k ? [{ c: chain[k - 1].from, amps: gives }] : loads.map((c) => ({ c, amps: draw(c) })) }))];
    if (inlet && ground && by(ground, inlet).length) legs.push({ on: ground, from: inlet, back: true, to: loads.filter((c) => by(ground, c).length).map((c) => ({ c, amps: draw(c) })) });
    for (const { on, from, to, back } of legs) {
      if (!from || !to.length) continue;
      const total = Math.min(gives, to.reduce((s, t) => s + t.amps, 0)), need = widthFor(total), what = back ? `the way back of ${n.name} on ${on.name}` : on.name, ids = new Set(json.filter((e) => e.type === "source_net" && on.names.includes(e.name)).map((e) => e.source_net_id));
      const poured = json.some((e) => e.type === "pcb_copper_pour" && ids.has(e.source_net_id)), drawn = Math.max(0, ...json.filter((e) => e.type === "source_net" && ids.has(e.source_net_id)).map((e) => e.trace_width || 0));
      const help = `Draw a copper area for it that covers ${from.ref} and ${to.map((t) => t.c.ref).join(", ")}: <copperpour layer="${on.ground ? "bottom" : "top"}" connectsTo="net.${on.names[0] || on.name}"${on.ground ? "" : " outline={[{ x, y }, ...]}"} />`;
      if (!wires) {
        if (needs) needs.set(on, { width: Math.max(need, needs.get(on)?.width || 0), refs: new Set([...(needs.get(on)?.refs || []), from.ref, ...to.map((t) => t.c.ref)]) });
        const byHand = json.some((e) => e.type === "pcb_trace");
        if (!poured && !byHand && drawn < SLACK * need) faults.push(`${what} carries ${A(total)} from ${from.ref}, and that takes copper ${mm(need)} mm wide (IPC-2221, 20 °C warmer). The code draws ${drawn ? `traces of ${mm(drawn)} mm` : "ordinary traces"}. ${help}`);
        continue;
      }
      const c = copper(on), cellsOf = (q) => by(on, q).flatMap((p) => c.pads.get(p.id) || []), source = cellsOf(from);
      const near = to.map((t) => ({ ...t, cells: cellsOf(t.c) })).filter((t) => t.cells.length && source.length);
      const way = (list, amps) => { const least = widthFor(amps), enough = SLACK * least, r = joined(c, source, list.flatMap((t) => t.cells), enough); return r.width >= enough ? null : { ...r, least, amps }; };
      const thin = []; // one cut can stand before several plugs
      for (const t of [...near].sort((p, q) => q.amps - p.amps)) {
        const known = thin.find((q) => q.amps === t.amps && q.r.behind(t.cells)); if (known) { known.plugs.push(t.c); continue; }
        const r = way([t], t.amps); if (r) thin.push({ r, amps: t.amps, plugs: [t.c] });
      }
      for (const { r, amps, plugs } of thin.slice(0, 3)) {
        const all = plugs.map((c) => c.ref).sort((p, q) => p.localeCompare(q, "en", { numeric: true })).join(", "), one = plugs.length === 1;
        faults.push(`${what} reaches ${all} from ${from.ref} ${r.width < 0.05 ? "through no copper that counts" : `through copper ${mm(r.width)} mm wide${r.at ? `, narrowest near pcbX=${r.at.x.toFixed(0)} pcbY=${r.at.y.toFixed(0)}` : ""}`}. ${one ? "It" : "Each of them"} ${plugs.some((c) => rated(c) === undefined) && amps < gives ? "can give" : "carries"} up to ${A(amps)}, and that takes ${mm(r.least)} mm (IPC-2221, 20 °C warmer). ${help}${plugs.some((c) => rated(c) === undefined) ? `. Where less flows, and you know how much, ratings can say it: ${plugs.find((c) => rated(c) === undefined).ref}: { mA: 300 }` : ""}`);
      }
      if (thin.length) continue;
      // Together they draw more than each alone: all of them, then the ones further out behind those nearer by.
      const place = (q) => q.pcb?.center || { x: 0, y: 0 }, order = [...near].sort((p, q) => Math.hypot(place(p.c).x - place(from).x, place(p.c).y - place(from).y) - Math.hypot(place(q.c).x - place(from).x, place(q.c).y - place(from).y));
      for (let k = 0; k + 1 < order.length; k++) {
        const rest = order.slice(k), amps = Math.min(gives, rest.reduce((s, t) => s + t.amps, 0)), r = way(rest, amps);
        if (r) { faults.push(`${what} brings ${A(amps)} from ${from.ref} to ${rest.map((t) => t.c.ref).join(", ")} through copper ${mm(r.width)} mm wide${r.at ? `, narrowest near pcbX=${r.at.x.toFixed(0)} pcbY=${r.at.y.toFixed(0)}` : ""}, and that takes ${mm(r.least)} mm (IPC-2221, 20 °C warmer). ${help}`); break; }
      }
    }
    notes.push(`${n.name}: ${A(gives)} from ${chain.at(-1).from.ref}${loads.length ? ` to ${loads.map((c) => `${c.ref} (${A(draw(c))})`).join(", ")}` : ", no plug takes it on"}`);
  }
  if (faults.length) return { ok: false, why: [...new Set(faults)].slice(0, 8).map((f) => `- ${f}`).join("\n") + (unknown.length ? `\nnot checked:\n${unknown.map((u) => `- ${u}`).join("\n")}` : "") };
  if (unknown.length) return { ok: null, why: `not checked: ${unknown.join("; ")}` };
  return { ok: true, why: notes.length ? `${notes.join("; ")}. ${wires ? "Connectors and copper carry it, by IPC-2221 for 20 °C of warming" : "The connectors carry it. The width of the copper is measured when the wires are there"}` : `no supply gives more than ${FROM_AMPS} A${small.length ? `, by what the code says (${small.join(", ")})` : ""}` };
}
