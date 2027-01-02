// Writes the wires of our own router into the Circuit JSON, as the routers of tscircuit would, and cuts the copper areas around them.
import { inside, isPad, padShape, ringPoints, simplify } from "./circuit-geometry.mjs";
import { middleOf } from "./circuit-apart.mjs";
import { FACTORY } from "./circuit-rules.mjs";

const AREA_GAP = 0.2, NARROWEST = 0.2; // mm between a copper area and a wire of another net, and the least width that an area keeps
const SIDES = ["top", "bottom"];

/** json: a board without wires. found: what findWires says. → the same board with its copper. json stays as it is. */
export function addCopper(json, netlist, found, { geometry, via }) {
  const traces = [], vias = [], first = json.find((e) => e.type === "pcb_board"), sources = json.filter((e) => e.type === "source_trace"), portOf = new Map(json.filter((e) => e.type === "pcb_port").map((p) => [p.pcb_port_id, p.source_port_id])), count = new Map(), used = new Map();
  // Each wire carries the name of a connection in the code. One that starts at a pad which has one takes that, and the others one that is joined by then.
  const wires = found.wires.map((w) => {
    const ids = new Set(w.net.pins.map((p) => p.id)), nets = json.filter((e) => e.type === "source_net" && w.net.names.includes(e.name)).map((e) => e.source_net_id), at = w.ends.map((e) => portOf.get(e?.pcb_port_id));
    const own = sources.filter((t) => (t.connected_source_port_ids || []).some((id) => ids.has(id)) || (t.connected_source_net_ids || []).some((id) => nets.includes(id)));
    return { ...w, nets, own, source: own.find((t) => (t.connected_source_port_ids || []).some((id) => at.includes(id))) };
  }).sort((a, b) => !a.source - !b.source);
  for (const { net, nets, own, points, ends, source: said } of wires) {
    const source = said || used.get(net) || own[0], k = count.get(net) || 0, pcb_trace_id = `wire_${nets[0] || source?.source_trace_id}_${k}`, at = ends.map((e) => e?.pcb_port_id); count.set(net, k + 1); if (said) used.set(net, said);
    const route = points.map((p, i) => {
      if (!p.via) return { route_type: "wire", x: p.x, y: p.y, width: p.width, layer: SIDES[p.side] };
      const from_layer = SIDES[points[i - 1].side], to_layer = SIDES[points[i + 1].side];
      vias.push({ type: "pcb_via", pcb_via_id: `${pcb_trace_id}_via_${i}`, pcb_trace_id, x: p.x, y: p.y, hole_diameter: via.hole, outer_diameter: via.outer, layers: SIDES, from_layer, to_layer, subcircuit_id: first.subcircuit_id, ...(source?.subcircuit_connectivity_map_key ? { subcircuit_connectivity_map_key: source.subcircuit_connectivity_map_key } : {}) });
      return { route_type: "via", x: p.x, y: p.y, from_layer, to_layer, via_diameter: via.outer, via_hole_diameter: via.hole };
    });
    if (at[0]) route[0].start_pcb_port_id = at[0]; if (at[1]) route.at(-1).end_pcb_port_id = at[1]; // on a pad of a free shape the library does not find this out
    traces.push({ type: "pcb_trace", pcb_trace_id, connection_name: nets[0] || source?.source_trace_id, connectsTo: at.filter(Boolean), route, subcircuit_id: first.subcircuit_id, ...(source ? { source_trace_id: source.source_trace_id } : {}) });
  }
  // A pad that lies in its copper area needs no wire. The rules of the library look for one all the same where another pin of the net is joined inside its part, so each gets a short one on its own copper.
  // These come first: of all wires with the name of a connection the library looks at the first, and a wire between two areas only borrows its name.
  for (const e of json) if (isPad(e)) {
    const id = portOf.get(e.pcb_port_id), n = netlist.nets.find((n) => n.pins.some((p) => p.id === id)), t = n && sources.find((t) => t.connected_source_net_ids?.length && t.connected_source_port_ids?.length === 1 && t.connected_source_port_ids[0] === id); if (!t || n.pins.length < 2 || traces.some((w) => w.connectsTo.includes(e.pcb_port_id)) || json.some((w) => w.type === "pcb_trace" && w.source_trace_id === t.source_trace_id)) continue;
    const s = padShape(e), layer = s.side === "both" ? "top" : s.side, to = middleOf(s), width = Math.max(FACTORY.WIRE, Math.min(0.3, to.deep));
    traces.unshift({ type: "pcb_trace", pcb_trace_id: `wire_on_${e.pcb_port_id}`, connection_name: t.connected_source_net_ids[0], connectsTo: [e.pcb_port_id], route: [{ route_type: "wire", x: to.x, y: to.y, width, layer, start_pcb_port_id: e.pcb_port_id }, { route_type: "wire", x: to.x + width / 2, y: to.y, width, layer }], subcircuit_id: first.subcircuit_id, source_trace_id: t.source_trace_id });
  }
  const areas = json.filter((e) => e.type === "pcb_copper_pour").flatMap((e) => (e.brep_shape ? cut(e, json, netlist, found.wires, { geometry, via }) : [e]));
  // A via that the code drew by itself joins the two sides like any other, and as part of a wire every check sees that.
  for (const v of json) if (v.type === "pcb_via" && v.source_net_id && !v.pcb_trace_id) {
    const on = (layer) => areas.some((a) => a.layer === layer && a.source_net_id === v.source_net_id && a.brep_shape && inside(a.brep_shape.outer_ring.vertices, v) && !a.brep_shape.inner_rings.some((r) => inside(r.vertices, v))) || traces.some((t) => t.connection_name === v.source_net_id && t.route.some((p) => (p.layer === layer || p.route_type === "via") && Math.hypot(p.x - v.x, p.y - v.y) < v.outer_diameter / 2));
    if (!SIDES.every(on)) continue;
    const name = json.find((e) => e.type === "source_net" && e.source_net_id === v.source_net_id)?.name, t = used.get(netlist.nets.find((n) => n.names.includes(name))) || sources.find((t) => (t.connected_source_net_ids || []).includes(v.source_net_id)), width = Math.max(v.hole_diameter, 0.2), route = SIDES.map((layer) => ({ route_type: "wire", x: v.x, y: v.y, width, layer })); route.splice(1, 0, { route_type: "via", x: v.x, y: v.y, from_layer: "top", to_layer: "bottom", via_diameter: v.outer_diameter, via_hole_diameter: v.hole_diameter });
    traces.push({ type: "pcb_trace", pcb_trace_id: `wire_through_${v.pcb_via_id}`, connection_name: v.source_net_id, connectsTo: [], route, subcircuit_id: first.subcircuit_id, ...(t ? { source_trace_id: t.source_trace_id } : {}) });
  }
  return [...json.filter((e) => e.type !== "pcb_copper_pour"), ...traces, ...vias, ...areas];
}

/** A copper area without the strips that belong to the wires of others. Pieces that nothing of its own net touches are left out. */
function cut(area, json, netlist, wires, { geometry: { CrossSection }, via }) {
  const names = new Set(json.filter((e) => e.type === "source_net" && e.source_net_id === area.source_net_id).map((e) => e.name)), net = netlist.nets.find((n) => n.names.some((k) => names.has(k))), netPins = new Set(net?.pins.map((p) => p.id)), side = SIDES.indexOf(area.layer);
  const ownTraces = new Set(json.filter((e) => e.type === "source_trace" && ((e.connected_source_port_ids || []).some((id) => netPins.has(id)) || (e.connected_source_net_ids || []).includes(area.source_net_id))).map((t) => t.source_trace_id));
  const round = (r) => CrossSection.circle(r * 1.0087, 24), strips = [], own = [];
  for (const { net: n, points } of wires) {
    const mine = n === net;
    points.forEach((p, i) => {
      const q = points[i + 1]; if (mine) { if (p.via || p.side === side) own.push(p); return; }
      if (p.via) strips.push(round(via.outer / 2 + AREA_GAP).translate([p.x, p.y]));
      else if (p.side === side && q && !q.via) { const c = round(p.width / 2 + AREA_GAP); strips.push(CrossSection.hull([c.translate([p.x, p.y]), c.translate([q.x, q.y])])); }
    });
  }
  const list = (r) => ringPoints(r.vertices).map((p) => [p.x, p.y]), { outer_ring, inner_rings = [] } = area.brep_shape;
  let shape = CrossSection.evenOdd([outer_ring, ...inner_rings].map(list));
  if (strips.length) shape = shape.subtract(CrossSection.union(strips));
  shape = shape.offset(-NARROWEST / 2, "Round", 2, 16).offset(NARROWEST / 2 - 0.002, "Round", 2, 16); // no slivers
  const sourceOf = new Map(json.filter((e) => e.type === "pcb_port").map((p) => [p.pcb_port_id, p.source_port_id]));
  for (const e of json) if (isPad(e) && netPins.has(sourceOf.get(e.pcb_port_id))) { const s = padShape(e); if (s.side === "both" || s.side === area.layer) for (const i of [-0.4, 0, 0.4]) for (const j of [-0.4, 0, 0.4]) own.push({ x: s.x + i * (s.box.x1 - s.box.x0), y: s.y + j * (s.box.y1 - s.box.y0) }); }
  for (const t of json) if (t.type === "pcb_trace" && ownTraces.has(t.source_trace_id)) for (const p of t.route) if (p.route_type === "via" || p.layer === area.layer) own.push(p); // what the code drew itself
  const within = ([outer, ...inner], p) => { const ring = (r) => inside(r.map(([x, y]) => ({ x, y })), p); return ring(outer) && !inner.some(ring); };
  const pieces = shape.decompose().map((s) => s.toPolygons()).filter((rings) => own.some((p) => within(rings, p))).map((rings) => rings.map((r) => simplify(r.map(([x, y]) => ({ x, y })), 0.004)).filter((r) => r.length > 2));
  pieces.sort((a, b) => b.length - a.length || b[0].length - a[0].length);
  return pieces.map(([outer, ...inner], i) => ({ ...area, pcb_copper_pour_id: i ? `${area.pcb_copper_pour_id}_${i}` : area.pcb_copper_pour_id, brep_shape: { outer_ring: { vertices: outer }, inner_rings: inner.map((vertices) => ({ vertices })) } }));
}
