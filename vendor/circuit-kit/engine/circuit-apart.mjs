// Do the nets keep apart? Every piece of copper against every piece of another net, with its true shape and width, and every via hole against every other hole.
// The rules of the library look for a wire's neighbours only as far as half of its own width reaches. Two wide wires can touch there without a word.
import { around, edgeDistance, grow, hit, inside, isPad, padShape, ringPoints } from "./circuit-geometry.mjs";
import { FACTORY } from "./circuit-rules.mjs";

/** Whose copper is this? Each answers with a net of the netlist, or null. */
export function owners(json, netlist) {
  const of = (t) => json.filter((e) => e.type === t), byPin = new Map(netlist.pins.map((p) => [p.id, p.net || p.mates.find((m) => m.net)?.net || null])); // mates: joined inside the part, such as the pads below a module
  const ports = new Map(of("pcb_port").map((p) => [p.pcb_port_id, p.source_port_id])), sources = new Map(of("source_trace").map((t) => [t.source_trace_id, t])), traces = new Map(of("pcb_trace").map((t) => [t.pcb_trace_id, t]));
  const bySource = new Map(of("source_net").map((e) => [e.source_net_id, netlist.nets.find((n) => n.names.includes(e.name)) || null]));
  const pad = (e) => byPin.get(ports.get(e.pcb_port_id)) || null;
  const trace = (t) => { const s = sources.get(t?.source_trace_id); return (s ? (s.connected_source_port_ids || []).map((id) => byPin.get(id)).find(Boolean) || (s.connected_source_net_ids || []).map((id) => bySource.get(id)).find(Boolean) : bySource.get(t?.connection_name)) || null; };
  const under = of("pcb_smtpad").map((e) => ({ e, s: padShape(e) }));
  return {
    pad, trace, pour: (e) => bySource.get(e.source_net_id) || null,
    via: (v) => trace(traces.get(v.pcb_trace_id)) || bySource.get(v.source_net_id) || pad(under.find(({ s }) => gapOf({ at: [v], r: 0 }, shapeOf(s)).gap <= 0)?.e || {}), // the last: a via that came with the drawing of a part, in its pad
  };
}

// A shape is a point, a line or a closed ring, and a radius around it: { at: [{ x, y }, ...], r }.
export function shapeOf(s) {
  if (s.points) return { at: s.points, r: 0 };
  const r = Math.min(s.round || 0, s.w / 2, s.h / 2), a = ((s.deg || 0) * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a), hw = s.w / 2 - r, hh = s.h / 2 - r, at = (i, j) => ({ x: s.x + i * hw * c - j * hh * n, y: s.y + i * hw * n + j * hh * c });
  return { at: hw < 1e-6 && hh < 1e-6 ? [{ x: s.x, y: s.y }] : hw < 1e-6 ? [at(0, -1), at(0, 1)] : hh < 1e-6 ? [at(-1, 0), at(1, 0)] : [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], r };
}
const sidesOf = ({ at }) => (at.length === 1 ? [[at[0], at[0]]] : at.length === 2 ? [at] : at.map((p, i) => [p, at[(i + 1) % at.length]]));
const nearest = (p, [a, b]) => { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0; return { x: a.x + t * dx, y: a.y + t * dy }; };
const turnOf = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const cross = ([a, b], [c, d]) => turnOf(a, b, c) * turnOf(a, b, d) < 0 && turnOf(c, d, a) * turnOf(c, d, b) < 0;
/** How far two shapes are from each other, in mm, and where. Below 0: they overlap. */
export function gapOf(p, q) {
  let best = { d: Infinity };
  for (const s of sidesOf(p)) for (const t of sidesOf(q)) {
    if (cross(s, t)) return { gap: -p.r - q.r, x: (s[0].x + s[1].x) / 2, y: (s[0].y + s[1].y) / 2 };
    for (const [a, o] of [[s[0], t], [s[1], t], [t[0], s], [t[1], s]]) { const b = nearest(a, o), d = Math.hypot(a.x - b.x, a.y - b.y); if (d < best.d) best = { d, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  }
  if ((q.at.length > 2 && inside(q.at, p.at[0])) || (p.at.length > 2 && inside(p.at, q.at[0]))) return { gap: -p.r - q.r, x: p.at[0].x, y: p.at[0].y };
  return { gap: best.d - p.r - q.r, x: best.x, y: best.y };
}
/** Where a wire ends on a pad: in its middle. A pad of a free shape may have its middle beside its copper, then where it is deepest. deep: how far that is from its edge. */
export function middleOf(s) {
  if (!s.points) return { x: s.x, y: s.y, deep: Math.min(s.w, s.h) / 2 };
  const at = (x, y) => ({ x, y, deep: inside(s.points, { x, y }) ? Math.round(edgeDistance(s.points, { x, y }) * 1000) / 1000 : -1 }); let best = at((s.box.x0 + s.box.x1) / 2, (s.box.y0 + s.box.y1) / 2); if (best.deep >= 0.1) return best;
  for (let y = Math.ceil(s.box.y0 * 20); y <= s.box.y1 * 20; y++) for (let x = Math.ceil(s.box.x0 * 20); x <= s.box.x1 * 20; x++) { const p = at(x / 20, y / 20); if (p.deep > best.deep) best = p; }
  return best;
}
const boxOf = (s) => grow(around(s.at), s.r);

const CELL = 1.5, TOLD = 1e-3; // mm. TOLD: what rounding may take
/** Calls f for each two things whose boxes come within gap of each other, once. */
function pairs(things, gap, f) {
  const cells = new Map();
  things.forEach((t, i) => {
    const b = grow(t.box, gap / 2), seen = new Set();
    for (let y = Math.floor(b.y0 / CELL); y <= Math.floor(b.y1 / CELL); y++) for (let x = Math.floor(b.x0 / CELL); x <= Math.floor(b.x1 / CELL); x++) {
      const k = `${x},${y}`, here = cells.get(k); if (!here) { cells.set(k, [i]); continue; }
      for (const j of here) if (!seen.has(j)) { seen.add(j); if (hit(b, grow(things[j].box, gap / 2))) f(things[j], t); }
      here.push(i);
    }
  });
}

/** Nets that come too near to each other, and vias that are drilled too near to another hole. → lines for the report */
export function tooNear(json, netlist) {
  const own = owners(json, netlist), things = [], areas = [], drills = [], both = [0, 1], sideOf = (layer) => (layer === "bottom" ? 1 : 0), name = (t) => t.net?.name || (t.ref ? `a free pin of ${t.ref}` : "a via without a net");
  const refs = new Map(netlist.comps.map((c) => [c.pcb?.pcb_component_id, c.ref])), add = (shape, more) => things.push({ ...shape, box: boxOf(shape), ...more });
  for (const e of json) {
    if (isPad(e)) {
      const s = padShape(e); if (!s.points && !Number.isFinite(s.w)) continue; // an odd hole. The library judges those
      add(shapeOf(s), { net: own.pad(e), sides: s.side === "both" ? both : [sideOf(s.side)], what: "pad", ref: refs.get(e.pcb_component_id) });
      if (s.hole) drills.push({ ...shapeOf({ ...s.hole, round: Math.min(s.hole.w, s.hole.h) / 2 }), what: "pin" });
    } else if (e.type === "pcb_hole") { const w = e.hole_diameter ?? e.hole_width, h = e.hole_diameter ?? e.hole_height; drills.push({ ...shapeOf({ x: e.x, y: e.y, w, h, deg: e.ccw_rotation || 0, round: Math.min(w, h) / 2 }), what: "hole" }); }
    else if (e.type === "pcb_via") { add({ at: [e], r: e.outer_diameter / 2 }, { net: own.via(e), sides: both, what: "via" }); drills.push({ at: [e], r: e.hole_diameter / 2, what: "via" }); }
    else if (e.type === "pcb_trace") {
      const net = own.trace(e); if (!net) continue; // copper that came with a part
      e.route.forEach((p, i) => { const q = e.route[i - 1]; if (q?.route_type === "wire" && p.route_type === "wire" && p.layer === q.layer) add({ at: [q, p], r: q.width / 2 }, { net, sides: [sideOf(p.layer)], what: "wire" }); });
    } else if (e.type === "pcb_copper_pour" && e.brep_shape) {
      const rings = [e.brep_shape.outer_ring, ...(e.brep_shape.inner_rings || [])].map((r) => ringPoints(r.vertices)), area = { net: own.pour(e), side: sideOf(e.layer), rings }; areas.push(area);
      for (const r of rings) r.forEach((p, i) => add({ at: [p, r[(i + 1) % r.length]], r: 0 }, { net: area.net, sides: [area.side], what: "area" }));
    }
  }
  const worst = new Map(), say = (a, b, g) => { const key = [name(a), name(b)].sort().join(" and "), w = worst.get(key); if (!w || g.gap < w.gap) worst.set(key, { ...g, what: [a.what, b.what].sort().join(" to ") }); };
  pairs(things, FACTORY.COPPER_GAP, (a, b) => {
    if (a.net === b.net && a.net) return;
    if ((a.what === "pad" && b.what === "pad") || (!a.net && !b.net) || !a.sides.some((s) => b.sides.includes(s))) return; // pads to each other: the places of the parts are judged elsewhere
    const g = gapOf(a, b); if (g.gap < FACTORY.COPPER_GAP - TOLD) say(a, b, g);
  });
  for (const t of things) if (t.what !== "area") for (const a of areas) if (a.net !== t.net && t.sides.includes(a.side) && a.rings.filter((r) => inside(r, t.at[0])).length % 2) say(t, { net: a.net, what: "area" }, { gap: -t.r, x: t.at[0].x, y: t.at[0].y }); // in the middle of it, far from its edges
  const at = (g) => `at pcbX=${g.x.toFixed(2)} pcbY=${g.y.toFixed(2)}`, out = [...worst].map(([key, g]) => (g.gap <= 0 ? `${key} touch ${at(g)} (${g.what}): a short` : `${key} come within ${g.gap.toFixed(3)} mm of each other ${at(g)} (${g.what}). The factory needs ${FACTORY.COPPER_GAP} mm`));
  for (const d of drills) d.box = boxOf(d);
  pairs(drills, FACTORY.VIA_TO_VIA, (a, b) => {
    if (a.what !== "via" && b.what !== "via") return;
    const g = gapOf(a, b); if (g.gap < FACTORY.VIA_TO_VIA - TOLD && Math.hypot(a.at[0].x - b.at[0].x, a.at[0].y - b.at[0].y) > 0.01) out.push(`a via is drilled ${g.gap.toFixed(3)} mm from ${a.what === "via" && b.what === "via" ? "another via" : a.what === "pin" || b.what === "pin" ? "the hole of a pin" : "a hole"} ${at(g)}. The factory needs ${FACTORY.VIA_TO_VIA} mm between two holes: move one of them, or leave one out`);
  });
  return out;
}

/** A large pad below a chip, between its other pads. It carries the heat away, through vias, and a factory makes those like any other. In the pad of a pin the solder would run down the hole. pads: all of the board */
const COOLING = 1.2; // mm, the least side of such a pad
export function coolingPad(pad, pads) {
  const s = padShape(pad); if (pad.type !== "pcb_smtpad" || s.points || !(Math.min(s.w, s.h) >= COOLING)) return false;
  const rest = pads.filter((p) => p !== pad && p.pcb_component_id === pad.pcb_component_id).map(padShape); if (rest.length < 4) return false;
  const b = around(rest); return s.x > b.x0 + 0.5 && s.x < b.x1 - 0.5 && s.y > b.y0 + 0.5 && s.y < b.y1 - 0.5;
}
/** Does a via lie wholly in such a pad? */
export function isCooling(via, pad, pads) {
  const s = padShape(pad), r = via.outer_diameter / 2; if (Math.abs(via.x - s.x) + Math.abs(via.y - s.y) > s.w + s.h || !coolingPad(pad, pads)) return false;
  return Array.from({ length: 8 }, (_, i) => ({ x: via.x + r * Math.cos((i * Math.PI) / 4), y: via.y + r * Math.sin((i * Math.PI) / 4) })).every((p) => gapOf({ at: [p], r: 0 }, shapeOf(s)).gap <= TOLD);
}

/** How long a wire may be. The library gives a capacitor at a supply pin 1 mm by itself, from the middle of one pad to the middle of the other, where no capacitor fits. 5 mm is what an engineer would ask for. */
export const longest = (t) => (t.max_length === 1 ? 5 : t.max_length);
/** Wires that may only be so long, such as those of a crystal, where the pins already stand further apart. No router can help there. → lines for the report */
export function tooFar(json, netlist) {
  const at = new Map(json.filter((e) => e.type === "pcb_port").map((p) => [p.source_port_id, p])), pins = new Map(netlist.pins.map((p) => [p.id, p]));
  return json.flatMap((t) => {
    if (t.type !== "source_trace" || typeof t.max_length !== "number" || t.connected_source_port_ids?.length !== 2) return [];
    const [a, b] = t.connected_source_port_ids.map((id) => at.get(id)), [p, q] = t.connected_source_port_ids.map((id) => pins.get(id)), d = a && b && p && q ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    return d > longest(t) ? [`${p.at} and ${q.at} are ${d.toFixed(1)} mm apart, and the wire between them may be ${longest(t)} mm long at most: move ${[p, q].sort((a, b) => a.comp.pins.length - b.comp.pins.length)[0].comp.ref} at least ${(d - longest(t) + 0.5).toFixed(1)} mm closer to ${[p, q].sort((a, b) => b.comp.pins.length - a.comp.pins.length)[0].comp.ref}`] : [];
  });
}

/** The head of the screw in each hole that no part brings. M3: a hole of 3.2 mm and a head of 5.5 to 6 mm. Only the lacquer would be between it and a wire. */
export const screwHeads = (json) => json.flatMap((e) => (e.type === "pcb_hole" && !e.pcb_component_id && e.hole_diameter >= 2 && e.hole_diameter <= 5.5 ? [{ x: e.x, y: e.y, hole: e.hole_diameter / 2, r: 0.9 * e.hole_diameter + 0.1 }] : []));

/** Wires below the head of a screw, where the net has no copper area of its own. → lines for the person */
export function underScrews(json, netlist) {
  const own = owners(json, netlist), pours = json.filter((e) => e.type === "pcb_copper_pour" && e.brep_shape), out = new Map();
  for (const h of screwHeads(json)) for (const t of json) if (t.type === "pcb_trace") {
    const net = own.trace(t); if (!net || pours.some((p) => own.pour(p) === net && gapOf({ at: [h], r: h.r }, { at: p.brep_shape.outer_ring.vertices, r: 0 }).gap <= 0)) continue;
    if (t.route.some((p, i) => { const q = t.route[i - 1]; return q?.route_type === "wire" && p.route_type === "wire" && q.layer === p.layer && gapOf({ at: [q, p], r: q.width / 2 }, { at: [h], r: h.r }).gap < 0; })) { const k = `pcbX=${h.x} pcbY=${h.y}`; if (!out.has(k)) out.set(k, new Set()); out.get(k).add(net.name); }
  }
  return [...out].map(([at, nets]) => `${[...nets].join(", ")} run${nets.size > 1 ? "" : "s"} under the head of the screw at ${at}: use a plastic screw or a plastic washer there`);
}

/** Where a later try of the router went below the width that the code asks for, in words. The short pieces at pads are left out: there the pad sets the width. */
export function thinner(json) {
  const least = json.find((e) => e.type === "pcb_board").min_trace_width || 0; let long = 0, thin = Infinity;
  for (const t of json) if (t.type === "pcb_trace") t.route.forEach((p, i) => { const q = t.route[i - 1]; if (q?.route_type !== "wire" || p.route_type !== "wire" || q.layer !== p.layer || q.width > least - 0.005) return; long += Math.hypot(p.x - q.x, p.y - q.y); thin = Math.min(thin, q.width); });
  return long > 5 ? [`${Math.round(long)} mm of the wires are thinner than the ${least} mm that the code asks for, down to ${Math.round(thin * 100) / 100} mm: wider ones did not fit. The factory makes them, and they carry signals well`] : [];
}
