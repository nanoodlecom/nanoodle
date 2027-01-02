// Every check on the finished Circuit JSON. Each returns { ok, why }: ok is true, false, or null for "not checked".
import { drc, symbols } from "../vendor/libs.mjs";
import { voltsOf, isGroundName, isSupplyName, poles } from "./circuit-netlist.mjs";
import { padShape, isPad, boardOutline, around, turn, inside, edgeDistance, box, grow, hit, join, turnedBox, ringPoints } from "./circuit-geometry.mjs";
import { chipSize, layOver, NOT_HERE, TAKE_ANOTHER } from "./circuit-parts.mjs";
import { checkMouths, isConnector, isHeader } from "./circuit-connectors.mjs";
import { plugsOn } from "./circuit-power.mjs";
import { FACTORY } from "./circuit-rules.mjs";
import { isCooling, longest, tooFar, thinner, tooNear, underScrews } from "./circuit-apart.mjs";

const list = (items, max = 8) => items.slice(0, max).map((s) => `- ${s}`).join("\n") + (items.length > max ? `\n- and ${items.length - max} more` : "");
const verdict = (faults, good) => (faults.length ? { ok: false, why: list(faults) } : { ok: true, why: good });
const named = (json, text) => String(text).replace(/\b(pcb_component|source_component|pcb_port|source_port|source_trace|source_net)_\d+\b/g, (id) => {
  const e = json.find((x) => x[`${id.replace(/_\d+$/, "")}_id`] === id && x.type === id.replace(/_\d+$/, ""));
  const comp = e && json.find((x) => x.type === "source_component" && x.source_component_id === (e.source_component_id || json.find((p) => p.type === "source_port" && p.source_port_id === e.source_port_id)?.source_component_id));
  if (e?.type === "source_trace") return `"${e.display_name || id}"`;
  return e?.type === "source_net" ? `net.${e.name}` : comp ? comp.name : id;
});

/** Errors the evaluator left in the JSON: unknown pins, parts it could not make, footprints it could not draw. */
export function checkEvaluator(json) {
  const later = /^(pcb_autorouting_error|pcb_trace_missing_error|unknown_error_finding_part)$/;
  const errors = json.filter((e) => /_error$/.test(e.type) && !later.test(e.type));
  const ignored = json.filter((e) => e.type === "source_property_ignored_warning");
  const say = (e) => named(json, String(e.message).split(/\s*Details:|\n/)[0].replace(/ This is a bug in @tscircuit\/core/, "")).slice(0, 400);
  const lines = [...new Set(errors.map(say))], causes = lines.filter((l) => !/Could not find port for selector.*(no ports|found, but)/.test(l) || lines.length === 1);
  const odd = json.filter((e) => /^source_(component|net)$/.test(e.type) && e.name && !/^[A-Za-z][\w.+-]{0,39}$/.test(e.name)).map((e) => `the name ${JSON.stringify(e.name).slice(0, 80)} must start with a letter and hold only letters, digits and _`);
  return verdict([...(causes.length ? causes : lines), ...new Set(ignored.map(say)), ...odd], "no errors from the evaluator");
}

const courtesy = (m) => m.replace(/\s+/g, " ").slice(0, 320);
/** wires: false before the copper is laid. Then only the places of the parts are judged. */
export async function runLibraryRules(json, { wires = true } = {}) {
  const large = json.filter((e) => e.type === "pcb_smtpad"), cooling = new Map(json.flatMap((v) => { const p = v.type === "pcb_via" && large.find((p) => isCooling(v, p, large)); return p ? [[v, p]] : []; })); // vias in a large pad below a chip are there on purpose
  const copy = structuredClone(json.filter((e) => !cooling.has(e) || e.pcb_trace_id || e.source_net_id)), b = copy.find((e) => e.type === "pcb_board");
  // Judge by what the factory can make (0.1 mm between copper), not by the wider gaps that the code asks the router to aim at.
  for (const k of ["min_trace_to_pad_edge_clearance", "min_pad_edge_to_pad_edge_clearance", "min_via_edge_to_pad_edge_clearance"]) b[k] = FACTORY.COPPER_GAP;
  b.min_trace_to_hole_edge_clearance = FACTORY.HOLE_GAP;
  b.min_board_edge_clearance = FACTORY.EDGE_GAP;
  for (const t of copy) if (t.type === "source_trace" && t.max_length) t.max_length = longest(t);
  const errors = [], broken = [];
  for (const k of wires ? ["runAllPlacementChecks", "runAllRoutingChecks"] : ["runAllPlacementChecks"]) {
    try { errors.push(...(await drc[k](copy))); } catch (e) { broken.push(`${k}: ${e.message}`); }
  }
  if (wires) for (const k of ["checkViasOffBoard", "checkPcbTraceSelfShorts"]) { try { errors.push(...drc[k](copy)); } catch (e) { broken.push(`${k}: ${e.message}`); } }
  const meant = new Set([...cooling].map(([v, p]) => `via_in_pad_${v.pcb_via_id}_${p.pcb_smtpad_id}`));
  return { errors: errors.filter((e) => /_error$/.test(e.type) && !meant.has(e.pcb_placement_error_id)), broken };
}
const isUnrouted = (e) => /not_connected|missing/.test(e.type) || /not connected|missing|contiguous|disconnected|dangling|has no pcb|does not have/i.test(e.message);

export function checkRouted(json, net, rules) {
  const faults = [];
  for (const e of json.filter((e) => e.type === "pcb_autorouting_error" || e.type === "pcb_trace_missing_error")) faults.push(`the router gave up: ${courtesy(named(json, e.message))}`);
  const copper = json.filter((e) => e.type === "pcb_trace").length;
  const wanted = net.nets.filter((n) => n.pins.length > 1);
  if (wanted.length && !copper) faults.push("there is no copper trace on the board at all");
  // Our own look at the copper: does metal really join all pins of each net?
  for (const n of wanted) { const islands = copperIslands(json, n); if (islands.length > 1) faults.push(`net ${n.name} is in ${islands.length} separate pieces of copper: ${islands.map((i) => `{${i.join(" ")}}`).join(" and ")}`); }
  if (!faults.length) for (const e of rules.errors.filter(isUnrouted)) faults.push(courtesy(named(json, e.message)));
  return { ...verdict([...new Set(faults)], `${wanted.length} nets, all joined by copper`), count: new Set(faults).size };
}

/** Groups the pins of one net by the copper that joins them. */
function copperIslands(json, net) {
  const ids = new Set(net.pins.map((p) => p.id)), label = new Map(net.pins.map((p) => [p.id, p.at]));
  const portOf = new Map(json.filter((e) => e.type === "pcb_port").map((p) => [p.pcb_port_id, p.source_port_id]));
  const bits = []; // { side: Set, test(point, side) }
  for (const e of json) if (isPad(e) && ids.has(portOf.get(e.pcb_port_id))) { const s = padShape(e); bits.push({ pin: portOf.get(e.pcb_port_id), sides: s.side === "both" ? ["top", "bottom"] : [s.side], box: s.box }); }
  const own = bits.length, netIds = new Set(json.filter((e) => e.type === "source_net" && net.names.includes(e.name)).map((e) => e.source_net_id));
  const up = bits.map((_, i) => i), find = (i) => (up[i] === i ? i : (up[i] = find(up[i]))), link = (a, b) => { up[find(a)] = find(b); };
  const touch = (i, p, side, r) => { const b = bits[i]; return b.sides.includes(side) && (b.box ? p.x > b.box.x0 - r && p.x < b.box.x1 + r && p.y > b.box.y0 - r && p.y < b.box.y1 + r : b.line.some(([q, s, w]) => s === side && Math.hypot(q.x - p.x, q.y - p.y) < w + r)); };
  const sourceTraces = new Map(json.filter((e) => e.type === "source_trace").map((t) => [t.source_trace_id, t]));
  for (const t of json.filter((e) => e.type === "pcb_trace")) {
    const st = sourceTraces.get(t.source_trace_id), near = t.route.some((p) => bits.slice(0, own).some((_, i) => touch(i, p, p.layer || p.from_layer, 0)));
    const mine = st ? [...(st.connected_source_port_ids || [])].some((id) => ids.has(id)) || (st.connected_source_net_ids || []).some((id) => netIds.has(id)) : near;
    if (!mine) continue;
    const line = []; // a point every 0.2 mm
    t.route.forEach((p, i) => {
      if (p.route_type === "via") { line.push([p, p.from_layer, 0.15], [p, p.to_layer, 0.15]); return; }
      const q = t.route[i - 1];
      if (q?.route_type === "wire" && q.layer === p.layer) { const n = Math.ceil(Math.hypot(p.x - q.x, p.y - q.y) / 0.2); for (let k = 1; k < n; k++) line.push([{ x: q.x + ((p.x - q.x) * k) / n, y: q.y + ((p.y - q.y) * k) / n }, p.layer, p.width / 2]); }
      if (p.layer) line.push([p, p.layer, (p.width || 0.2) / 2]);
    });
    const at = bits.push({ sides: ["top", "bottom"], line }) - 1;
    up.push(at);
    for (let i = 0; i < at; i++) if (line.some(([p, s, w]) => touch(i, p, s, w * 0.9))) link(i, at);
  }
  for (const pour of json.filter((e) => e.type === "pcb_copper_pour" && netIds.has(e.source_net_id) && e.brep_shape)) {
    const outer = pour.brep_shape.outer_ring.vertices, holes = (pour.brep_shape.inner_rings || []).map((r) => r.vertices);
    const over = (p) => inside(outer, p) && !holes.some((h) => inside(h, p));
    const edges = [outer, ...holes];
    const at = bits.push({ sides: [pour.layer], line: [] }) - 1; up.push(at);
    for (let i = 0; i < at; i++) {
      const b = bits[i]; if (!b.sides.includes(pour.layer)) continue;
      const spots = b.box ? [[b.box.x0, b.box.y0], [b.box.x1, b.box.y0], [b.box.x0, b.box.y1], [b.box.x1, b.box.y1], [(b.box.x0 + b.box.x1) / 2, (b.box.y0 + b.box.y1) / 2], [b.box.x0, (b.box.y0 + b.box.y1) / 2], [b.box.x1, (b.box.y0 + b.box.y1) / 2], [(b.box.x0 + b.box.x1) / 2, b.box.y0], [(b.box.x0 + b.box.x1) / 2, b.box.y1]].map(([x, y]) => ({ x, y })) : b.line.filter((l) => l[1] === pour.layer).map((l) => l[0]);
      if (spots.some((p) => over(p) || edges.some((r) => edgeDistance(r, p) < 0.05))) link(i, at);
    }
  }
  const groups = new Map();
  for (let i = 0; i < own; i++) { const g = find(i); if (!groups.has(g)) groups.set(g, new Set()); groups.get(g).add(label.get(bits[i].pin)); }
  const sets = [...groups.values()].map((s) => [...s]);
  const padded = new Set(bits.slice(0, own).map((b) => b.pin));
  for (const p of net.pins) if (!padded.has(p.id)) sets.push([`${p.at} (no pad)`]);
  return sets;
}

export function checkDesignRules(json, net, rules, { wires = true } = {}) {
  const faults = [], board = json.find((e) => e.type === "pcb_board"), edge = boardOutline(board);
  const b = around(edge), w = b.x1 - b.x0, h = b.y1 - b.y0;
  if (w < 10 || h < 10) faults.push(`the board is ${w.toFixed(1)} x ${h.toFixed(1)} mm. The factory places parts on boards of at least 10 x 10 mm`);
  if (w > 400 || h > 400) faults.push(`the board is ${w.toFixed(1)} x ${h.toFixed(1)} mm, larger than the factory takes`);
  const pads = json.filter(isPad).map((e) => ({ e, s: padShape(e) }));
  const refOf = (e) => net.comps.find((c) => c.pcb?.pcb_component_id === e.pcb_component_id)?.ref || "a pad";
  for (const c of net.comps) {
    if (!c.pcb) { faults.push(`${c.ref} has no place on the board: give it a footprint, pcbX and pcbY`); continue; }
    const mine = pads.filter((p) => p.e.pcb_component_id === c.pcb.pcb_component_id);
    if (!mine.length) { faults.push(`${c.ref} has no pads: its footprint was not drawn`); continue; }
    const out = mine.flatMap(({ s }) => [[s.box.x0, s.box.y0], [s.box.x1, s.box.y0], [s.box.x0, s.box.y1], [s.box.x1, s.box.y1]].map(([x, y]) => ({ x, y }))).filter((p) => !inside(edge, p));
    if (out.length) faults.push(`${c.ref} hangs over the board edge: move it from pcbX=${c.pcb.center.x} pcbY=${c.pcb.center.y} towards the middle`);
    if (c.pcb.layer === "bottom" && !c.pcb.do_not_place) faults.push(`${c.ref} is on the bottom. Keep every part that the factory places on the top: one side costs less, and the turn of bottom parts is not checked here`);
  }
  for (const e of json) {
    if (e.type === "pcb_via" && (e.hole_diameter < FACTORY.VIA_HOLE - 1e-3 || e.outer_diameter < e.hole_diameter + FACTORY.VIA_RING - 1e-3)) { faults.push(`vias have ${e.hole_diameter} mm holes in ${e.outer_diameter} mm pads: set minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm" on the board`); break; }
  }
  const thin = !wires ? Infinity : Math.min(...json.filter((e) => e.type === "pcb_trace").flatMap((t) => t.route.map((p) => p.width).filter(Boolean)));
  if (thin < FACTORY.WIRE - 1e-3) faults.push(`the thinnest trace is ${thin.toFixed(2)} mm: set minTraceWidth="0.2mm" on the board`);
  for (const e of json.filter((e) => e.type === "pcb_hole")) {
    const d = e.hole_diameter ?? Math.max(e.hole_width, e.hole_height), p = { x: e.x, y: e.y };
    if (!inside(edge, p) || edgeDistance(edge, p) < d / 2 + 0.99) faults.push(`the hole at pcbX=${e.x} pcbY=${e.y} leaves less than 1 mm of board at the edge`);
    const near = pads.find((p) => (!e.pcb_component_id || p.e.pcb_component_id !== e.pcb_component_id) && hit(box(e.x, e.y, d + 0.5, d + 0.5), p.s.box));
    if (near) faults.push(`the hole at pcbX=${e.x} pcbY=${e.y} cuts into ${refOf(near.e)}`);
  }
  // Copper areas keep away from unplated holes too, not only traces do. The drill may wander.
  const near = new Map();
  for (const pour of json.filter((e) => e.type === "pcb_copper_pour" && e.brep_shape)) {
    const rings = [pour.brep_shape.outer_ring, ...(pour.brep_shape.inner_rings || [])].map((r) => ringPoints(r.vertices));
    for (const h of json.filter((e) => e.type === "pcb_hole")) {
      const gap = Math.min(...rings.map((r) => edgeDistance(r, h))) - (h.hole_diameter ?? Math.max(h.hole_width, h.hole_height)) / 2;
      if (gap < FACTORY.HOLE_GAP - 1e-3) near.set(`${pour.layer}`, [...(near.get(pour.layer) || []), { h, gap }]);
    }
  }
  for (const [layer, list] of near) faults.push(`the copper area on the ${layer} comes within ${Math.min(...list.map((n) => n.gap)).toFixed(3)} mm of ${list.length > 1 ? `${list.length} unplated holes, the first at` : "the unplated hole at"} pcbX=${list[0].h.x} pcbY=${list[0].h.y}. The factory asks for ${FACTORY.HOLE_GAP} mm: add cutoutMargin="0.3mm" to the copperpour`);
  // The body of a connector may reach over the edge, that is where its plug comes in. Its pads may not, see above.
  const reachesOut = (e) => /extends outside board/.test(e.message) && /^(J|X|CN|USB|P)\d*$/i.test(net.comps.find((c) => c.pcb?.pcb_component_id === e.pcb_component_id)?.ref || "");
  const yard = (ref) => { const id = net.comps.find((c) => c.ref === ref)?.pcb?.pcb_component_id, all = json.filter((e) => /^pcb_courtyard_/.test(e.type) && e.pcb_component_id === id).map((e) => (e.outline ? around(e.outline) : e.width ? turnedBox(e.center.x, e.center.y, e.width, e.height, e.ccw_rotation || 0) : null)).filter(Boolean); return id && all.length ? join(all) : null; };
  const apart = (m) => { // two parts on each other: how far is enough?
    const [, a, b] = /^(?:Courtyard of )?(\S+) overlaps (?:with courtyard of )?([^\s:]+)(?::|$)/.exec(m) || [], p = a && yard(a), q = b && yard(b), x = p && q && Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0), y = p && q && Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
    return x > 0 && y > 0 ? `${a} and ${b} lie on each other. Move one of them away from the other by ${(Math.min(x, y) + 0.05).toFixed(1)} mm in ${x < y ? "x" : "y"}, or by ${(Math.max(x, y) + 0.05).toFixed(1)} mm in ${x < y ? "y" : "x"}` : m;
  };
  faults.push(...tooFar(json, net), ...tooNear(json, net));
  for (const e of rules.errors.filter((e) => !isUnrouted(e) && !reachesOut(e))) faults.push(apart(courtesy(named(json, e.message.replace(/^PCB trace (?=is |uses )/, `the wire ${e.source_trace_id} `)))));
  for (const t of rules.broken) faults.push(`a rule could not be run: ${t}`);
  return verdict([...new Set(faults)], wires ? ["clearances, overlaps, board edge, holes and trace widths are within what the factory makes", ...thinner(json), ...underScrews(json, net)].join(". ") : "parts, holes and board edge keep the distances that the factory asks for. The wires are not looked at yet");
}

/** Pins that are wired, and the drawing has no pad for them: the code numbers the part in another way than the drawing. No router can help there, so it is said before any wire. */
function padless(net, json) {
  const pads = json.filter(isPad), port = new Map(json.filter((e) => e.type === "pcb_port").map((p) => [p.pcb_port_id, p.source_port_id])), met = new Set(pads.map((e) => port.get(e.pcb_port_id))), idle = new Set(net.pins.filter((p) => !p.net && !p.unused && !p.mates.some((m) => m.net)).map((p) => p.id));
  return net.comps.flatMap((c) => {
    const own = pads.filter((e) => c.pcb && e.pcb_component_id === c.pcb.pcb_component_id), none = c.pins.filter((p) => p.net && p.net.pins.length > 1 && !met.has(p.id)); if (!own.length || !none.length) return [];
    const free = own.filter((e) => !e.pcb_port_id || idle.has(port.get(e.pcb_port_id))).map((e) => (e.port_hints || []).filter((h) => !/^unnamed/.test(h))).filter((h) => h.length).slice(0, 12), label = (h) => h.find((s) => /^[A-Za-z]\w*$/.test(s) && !/^pin\d+$/.test(s)), key = (h) => h.find((s) => /^pin\d+$/.test(s));
    return [`${c.ref}: ${none.map((p) => p.label || `pin${p.n}`).join(", ")} ${none.length > 1 ? "have" : "has"} no pad in its drawing, so no wire can get there.${free.length ? ` These pads have no wire: ${free.map((h) => h.join(" = ")).join("; ")}.${free.every(key) ? ` Write these in place of the others: pinLabels={{ ${free.map((h) => `${key(h)}: "${label(h) || key(h)}"`).join(", ")} }}` : ""}` : " Take the footprint of this very part, or another part"}`];
  });
}

export function checkPins(net, json = []) {
  const loose = net.pins.filter((p) => !p.net && !p.unused && !p.mates.some((m) => m.net));
  const both = net.pins.filter((p) => p.net && p.unused);
  // Marked as free from end to end: it is on the board, it is counted, and it does nothing. A socket may only hold its module.
  const dead = net.comps.filter((c) => c.pins.length && c.pins.every((p) => !p.net && p.unused) && !isConnector(c) && !/test_point|fiducial/.test(c.ftype || ""));
  const byPart = new Map();
  for (const p of loose) { if (!byPart.has(p.comp)) byPart.set(p.comp, []); byPart.get(p.comp).push(p); }
  const name = (p) => p.label || `pin${p.n}`;
  // tscircuit now and then joins GND3 to GND2. The code is right then, and only other names help.
  const mixed = new Map(loose.filter((p) => json.some((t) => t.type === "source_trace" && String(t.display_name).startsWith(`.${p.comp.ref} > .${name(p)} to `) && !t.connected_source_port_ids.includes(p.id))).map((p) => [p, p.comp]));
  for (const [p, c] of mixed) { const rest = byPart.get(c).filter((q) => q !== p); if (rest.length) byPart.set(c, rest); else byPart.delete(c); }
  return verdict([
    ...padless(net, json),
    ...[...new Set(mixed.values())].map((c) => `${c.ref}: the evaluator joined ${[...mixed.keys()].filter((p) => p.comp === c).map(name).join(", ")} to another pin with a similar name. Give these pins names that end in different letters, such as G_A, G_B, G_C`),
    ...[...byPart].map(([c, ps]) => `${c.ref}: ${ps.map(name).join(", ")} ${ps.length > 1 ? "are" : "is"} not connected. Wire ${ps.length > 1 ? "them" : "it"}, or mark what is meant to stay free: pinAttributes={{ ${ps.slice(0, 3).map((p) => `${name(p)}: { doNotConnect: true }`).join(", ")}${ps.length > 3 ? ", ..." : ""} }}`),
    ...both.map((p) => `${p.at} is marked doNotConnect but is wired to ${p.net.name}`),
    ...(dead.length ? [`${dead.map((c) => c.ref).join(", ")}: every pin is marked doNotConnect, so ${dead.length > 1 ? "these parts are on the board and do" : "this part is on the board and does"} nothing. Wire ${dead.length > 1 ? "them" : "it"}`] : []),
  ], "every pin is wired or marked as free");
}

export function checkNets(net) {
  const faults = [];
  for (const n of net.nets) {
    const ends = new Set(n.pins.map((p) => p));
    if (n.pins.length === 0) faults.push(`net.${n.name} has no pin at all`);
    else if (ends.size === 1) faults.push(`net.${n.name} has only one pin, ${n.pins[0].at}. Is the name spelled the same everywhere?`);
  }
  for (const c of net.comps) {
    const wired = c.pins.filter((p) => p.net);
    if (c.pins.length === 2 && wired.length === 2 && wired[0].net === wired[1].net) faults.push(`both pins of ${c.ref} are on ${wired[0].net.name}, so it does nothing`);
    const off = isSwitching(c) && neverOn(c); if (off) faults.push(off);
  }
  return verdict(faults, `${net.nets.length} nets, each with at least two pins`);
}

/** A transistor whose gate or base hangs only on the resistor that keeps it off. → what is wrong, or null */
function neverOn(c) {
  const gate = c.pins.find((p) => role(p, /^(gate|base|g|b)$/i)), isP = c.source.channel_type === "p" || /pnp/i.test(c.source.transistor_type || "");
  if (!gate?.net || c.source.mosfet_mode === "depletion") return null; // that kind is on by itself
  const seen = new Set([gate.net]), todo = [gate.net];
  while (todo.length) {
    const n = todo.pop();
    if (n.ground ? isP : n.supply && !isP) return null; // always on. That may be meant
    if (n.ground || n.supply) continue;
    for (const p of n.pins) if (p.comp !== c) {
      if (p.comp.ftype === "simple_resistor") { const far = p.comp.pins.find((q) => q !== p)?.net; if (far && !seen.has(far)) { seen.add(far); todo.push(far); } } else if (p.comp.ftype !== "simple_capacitor") return null;
    }
  }
  return `${c.ref} never switches on: nothing drives its ${gate.label || "gate"}, which hangs only on ${[...seen].filter((n) => n.ground || n.supply).map((n) => n.name).join(" and ") || "a resistor"}. Wire it to the pin that controls it`;
}

export function checkSupply(net) {
  const faults = [];
  const kinds = (n) => {
    const names = [...n.names, ...n.pins.filter((p) => !/resistor|capacitor|led|diode/.test(p.comp.ftype)).map((p) => p.label)].filter(Boolean);
    return { ground: names.filter(isGroundName), supply: names.filter(isSupplyName) };
  };
  for (const n of net.nets) {
    const k = kinds(n);
    if (k.ground.length && k.supply.length) faults.push(`supply and ground are joined: ${n.pins.map((p) => p.at).join(", ")} are all on one net (${[...new Set([...k.supply, ...k.ground])].join(" = ")})`);
    const volts = [...new Set(k.supply.map(voltsOf).filter((v) => v !== null))];
    if (volts.length > 1 && !k.ground.length) faults.push(`two supplies are joined: ${[...new Set(k.supply)].join(" = ")} (${n.pins.map((p) => p.at).join(", ")})`);
  }
  const ground = net.nets.filter((n) => kinds(n).ground.length);
  if (!ground.length) faults.push("no net is called GND. Name the common return net.GND");
  if (ground.length > 1) faults.push(`there are ${ground.length} grounds that never meet: ${ground.map((n) => n.name).join(", ")}`);
  return verdict(faults, "supply and ground are separate, and there is one ground");
}

const ohms = (c) => Number(c.source.resistance);
const isSwitching = (c) => /mosfet|transistor/.test(c.ftype || "");
const role = (p, re) => [p.name, ...p.labels].some((l) => re.test(l));
/** Parts that current can run through, as one step: [from pin, to pin, { ohms, drop }]. */
function steps(c, leds) {
  const [a, b] = c.pins;
  if (c.ftype === "simple_resistor") return [[a, b, { ohms: ohms(c) }], [b, a, { ohms: ohms(c) }]];
  if (/inductor|fuse/.test(c.ftype)) return [[a, b, {}], [b, a, {}]];
  if (/push_button|switch/.test(c.ftype)) return c.pins.flatMap((x) => c.pins.filter((y) => y !== x).map((y) => [x, y, {}]));
  if (/simple_(led|diode)/.test(c.ftype)) { const k = c.pins.find((p) => role(p, /^(cathode|k|neg|-)$/i)), an = c.pins.find((p) => role(p, /^(anode|a|pos|\+)$/i)); return k && an && k !== an ? [[an, k, { drop: leds.get(c)?.drop ?? 0.5 }]] : []; }
  if (isSwitching(c)) { const x = c.pins.find((p) => role(p, /^(drain|collector)$/i)), y = c.pins.find((p) => role(p, /^(source|emitter)$/i)); return x && y ? [[x, y, {}], [y, x, {}]] : []; }
  return [];
}

/** What the code says about its parts: export const ratings = { C2969844: { supply: [1.6, 3.6] }, C7371920: { volts: [2.8, 3.4], mA: 60 }, V12: { mA: 2000 } } */
export function readRatings(raw) {
  const ratings = {}, num = (v) => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1e5, pair = (v) => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && n >= 0 && n < 100) && v[0] <= v[1];
  const shape = `- ratings must look like this: export const ratings = { C2969844: { supply: [1.6, 3.6], mA: 0.7 } }. supply and volts are [lowest, highest] in V, mA is a number`;
  if (raw === null || raw === undefined) return { ratings };
  if (typeof raw !== "object" || Array.isArray(raw)) return { ratings, wrong: shape };
  for (const [k, v] of Object.entries(raw).slice(0, 200)) {
    if (!v || typeof v !== "object" || Object.entries(v).some(([n, x]) => (n === "mA" ? !num(x) : n === "supply" || n === "volts" ? !pair(x) : n !== "from"))) return { ratings: {}, wrong: `${shape}. Wrong at ${JSON.stringify(k).slice(0, 60)}` };
    ratings[k] = v;
  }
  return { ratings };
}

/** What a LED does with its current, from the supplier's list or, better, from the datasheet by way of the code's ratings. */
function ledFacts(c, info, ratings) {
  const i = info.get(c), own = ratings[i?.c] || ratings[c.ref] || TAKES[i?.c] || {}, text = i?.part?.description || "";
  const range = /(?:^|\s)([\d.]+)V~([\d.]+)V(?:\s|$)/.exec(text), one = /(?:^|\s)([\d.]+)V(?:\s|$)/.exec(text), color = String(c.source.color || "").toLowerCase();
  const guess = one ? Number(one[1]) : /red|orange|yellow|amber|infra/.test(color) ? 2 : 3;
  const [low, high] = own.volts || (range ? [Number(range[1]), Number(range[2])] : [guess - 0.3, guess + 0.3]);
  const said = Math.max(0, ...[...text.matchAll(/(?:^|\s)([\d.]+)mA\b/g)].map((m) => Number(m[1])));
  // Some lists give the current of the test, 5 mA, and not the most the LED takes. 20 mA is usual for small ones.
  return { low: Math.min(low, 4), high: Math.min(high, 4.2), at: own.mA || said || 20, most: own.mA || Math.max(said, 20), drop: Math.min((low + high) / 2, 4) };
}
/** LED volts at a current. The list gives them at full current; with less current they fall to about two thirds (read off the curves in several sheets). */
const fallsTo = (volts, at, mA) => volts * (mA < at ? 0.65 + (0.35 * mA) / at : 1);
/** The current in mA that settles through these LEDs, diodes and ohms. */
function settles(supply, ohm, lights, fixed, side) {
  let lo = 0, hi = 1e5;
  for (let k = 0; k < 60; k++) { const mA = (lo + hi) / 2; if ((mA / 1000) * ohm + fixed + lights.reduce((n, l) => n + fallsTo(l[side], l.at, mA), 0) > supply) hi = mA; else lo = mA; }
  return lo;
}
const SWAY = 0.05; // a USB port may give 5 % more or less than 5 V, and most other supplies as well

/** → { ok, why, loads: Map(net name → Map(way → mA)) }. loads is what checkCurrent adds up. */
export function checkLeds(net, info, modules, ratings = {}) {
  const leds = new Map(net.comps.filter((c) => c.ftype === "simple_led").map((c) => [c, ledFacts(c, info, ratings)])), loads = new Map();
  const faults = [], notes = [], unsure = [];
  const io = modules.find((m) => m.ioVolts)?.ioVolts ?? 3.3;
  const socketOf = new Set(modules.flatMap((m) => m.plugsInto || []));
  const endOf = (n) => { // what a net is held at, if anything
    if (n.ground) return { volts: 0, what: n.name };
    const named = [...n.names, ...n.pins.map((p) => p.label)].map(voltsOf).find((v) => v !== null && v > 0);
    if (named !== undefined) return { volts: named, what: n.name };
    if (n.supply) return { volts: null, drive: null, what: n.name };
    const driver = n.pins.find((p) => /chip|header|connector/.test(p.comp.ftype || ""));
    if (!driver) return null;
    // top: an output of another chip is never higher than what the chip itself gets
    const top = Math.max(0, ...driver.comp.pins.filter((p) => p.net).flatMap((p) => [...p.net.names, ...p.labels]).map((l) => voltsOf(l) || 0)) || null;
    return { volts: null, drive: socketOf.has(driver.comp.ref) || /^(GP?IO|D|P|IO)\d+/i.test(driver.label) ? io : null, top, what: driver.at, comp: driver.comp };
  };
  const edges = net.comps.flatMap((c) => steps(c, leds).map(([a, b, v]) => ({ c, a: a.net, b: b.net, ...v }))).filter((e) => e.a && e.b && e.a !== e.b);
  const walk = (start, down, skip) => {
    const ends = [], go = (n, ohm, drop, seen, parts) => {
      const e = endOf(n);
      if (e) { ends.push({ ...e, net: n, ohm, drop, parts }); if (e.volts !== null || e.comp) return; }
      for (const s of edges) { const [from, to] = down ? [s.a, s.b] : [s.b, s.a]; if (s.c !== skip && from === n && !seen.has(to)) go(to, ohm + (s.ohms || 0), drop + (s.drop || 0), new Set([...seen, to]), [...parts, s.c]); }
    };
    go(start, 0, 0, new Set([start]), []);
    return ends;
  };
  for (const [c, led] of leds) {
    const own = steps(c, leds)[0];
    if (own?.slice(0, 2).some((p) => !p.net && p.unused)) { faults.push(`${c.ref} stays dark: its ${own[0].net ? "cathode" : "anode"} is marked doNotConnect. Wire it`); continue; }
    if (!own || !own[0].net || !own[1].net) continue; // the pin check speaks about that
    const above = walk(own[0].net, false, c), below = walk(own[1].net, true, c);
    const driver = [...above, ...below].map((e) => e.comp).find((x) => x && /LED Driver|Constant Current/i.test(info.get(x)?.part?.description || ""));
    if (driver) { notes.push(`${c.ref}: current set by ${driver.ref}`); continue; }
    if (!above.length || !below.length) {
      const back = walk(own[1].net, false, c), forth = walk(own[0].net, true, c);
      faults.push(back.length && forth.length ? `${c.ref} is the wrong way round: its anode leads to ${forth[0].what} and its cathode to ${back[0].what}. Swap anode and cathode` : `${c.ref} has no way from a supply through it to ground`);
      continue;
    }
    const high = Math.max(...above.map((e) => e.volts ?? e.drive ?? -1)), low = Math.min(...below.map((e) => e.volts ?? (e.drive ? 0 : 99)));
    if (high === 0 && below.some((e) => e.volts > 0)) { faults.push(`${c.ref} is the wrong way round: its anode is on ground and its cathode on ${below.find((e) => e.volts > 0).what}. Swap anode and cathode`); continue; }
    let worst = null;
    for (const a of above) for (const b of below) {
      if (a.what === b.what) continue;
      const ohm = a.ohm + b.ohm, va = a.volts ?? a.drive ?? a.top ?? null, vb = b.volts ?? (b.comp ? 0 : null), loose = [a, b].some((e) => e.comp && !e.drive); // loose: one end is the output of a chip, so this is the most that can flow
      if (va !== null && vb !== null && va <= vb) continue;
      const pin = [a, b].find((e) => e.drive), chain = [led, ...[...a.parts, ...b.parts].map((p) => leds.get(p)).filter(Boolean)], fixed = 0.3 * [...a.parts, ...b.parts].filter((p) => p.ftype === "simple_diode").length;
      // most: the supply at its upper end and the LED that needs the least. least: the other way round
      const volts = va === null || vb === null ? null : va - vb, sway = pin ? 0 : SWAY;
      const most = ohm === 0 ? Infinity : volts === null ? null : settles(volts * (1 + sway), ohm, chain, fixed, "low"), least = ohm === 0 || volts === null ? most : settles(volts * (1 - sway), ohm, chain, fixed, "high");
      const way = { ohm, most, least, volts, chain, a, b, pin, loose };
      if (!worst || (most ?? 0) > (worst.most ?? 0)) worst = way;
    }
    if (!worst) { unsure.push(`${c.ref}: no path from a supply to ground was found`); continue; }
    if (worst.ohm < 1) { faults.push(`nothing limits the current through ${c.ref} between ${worst.a.what} and ${worst.b.what}. Put a resistor in series with it, one for each LED or each chain of LEDs`); continue; }
    if (worst.most === null) { const end = [worst.a, worst.b].find((e) => e.volts === null); unsure.push(`the current through ${c.ref} (${Math.round(worst.ohm)} Ω in series): ${end.comp ? `nobody says what voltage ${end.what} gives` : `the name of ${end.what} does not say its voltage. Call the net by it, such as V5`}`); continue; }
    const { most, least } = worst, limit = worst.pin ? 12 : led.most, need = worst.chain.reduce((n, l) => n + fallsTo(l.high, l.at, 1), 0);
    const aim = worst.pin ? 8 : 0.8 * Math.min(led.most, 20), ohmsFor = (worst.volts * (1 + (worst.pin ? 0 : SWAY)) - worst.chain.reduce((n, l) => n + fallsTo(l.low, l.at, aim), 0)) / (aim / 1000);
    if (least < 0.5 && !worst.loose) faults.push(`${c.ref} stays dark: its supply gives ${worst.volts} V, and the LEDs in that chain need more than ${need.toFixed(1)} V`);
    else if (most > limit) faults.push(`${c.ref} gets up to ${most.toFixed(0)} mA, more than ${worst.pin ? `the 12 mA a controller pin should give (${worst.pin.what})` : `the ${led.most} mA it takes at most`}. Use ${Math.ceil(ohmsFor)} Ω or more`);
    else notes.push(`${c.ref} ${worst.loose ? "at most" : `${least.toFixed(0)} to`} ${most.toFixed(0)} mA of ${led.most}`);
    const key = [...worst.a.parts, ...worst.b.parts].filter((x) => x.ftype === "simple_resistor").map((x) => x.ref).sort().join("+"), at = worst.a.net.name;
    if (!loads.has(at)) loads.set(at, new Map());
    loads.get(at).set(key, Math.max(most, loads.get(at).get(key) || 0)); // LEDs in one chain share their current
    for (const r of [...worst.a.parts, ...worst.b.parts].filter((x) => x.ftype === "simple_resistor")) {
      const watts = (most / 1000) ** 2 * ohms(r), can = { "0402": 0.063, "0603": 0.1, "0805": 0.125, 1206: 0.25, 1210: 0.5, 2010: 0.75, 2512: 1 }[chipSize(footprintName(r)) || "0603"];
      if (watts > can) faults.push(`${r.ref} turns ${watts.toFixed(2)} W into heat, its size takes ${can} W. Use a larger size or split the resistance`);
    }
  }
  for (const c of net.comps) { // colour LEDs drawn as a chip
    const text = info.get(c)?.part?.description || "";
    if (c.ftype !== "simple_chip" || !/RGB LED|LED Indication|Common (Anode|Cathode)/i.test(text) || /Built-in IC|800Kbit/i.test(text)) continue;
    if (c.pins.some((p) => /^(DIN|DI|DOUT|DO|SDI|SDO)$/i.test(p.label || info.get(c)?.drawing?.pins[p.n] || ""))) { notes.push(`${c.ref} sets its own current`); continue; }
    for (const p of c.pins.filter((p) => p.net && !p.net.ground && !p.net.supply && !p.net.pins.some((q) => q.comp.ftype === "simple_resistor"))) faults.push(`nothing limits the current at ${p.at}: each colour of ${c.ref} needs its own resistor`);
  }
  if (faults.length) return { ok: false, why: list(faults, 12), loads };
  if (unsure.length) return { ok: null, why: `not checked: ${unsure.join("; ")}`, loads };
  return { ok: true, why: shorten(notes) || "no LEDs on the board", loads };
}
/** "D1 15 to 20 mA of 60, D2 15 to 20 mA of 60" → "D1, D2 15 to 20 mA of 60" */
function shorten(notes) {
  const same = new Map();
  for (const n of notes) { const [, ref, rest] = /^(\S+?)(:? .*)$/s.exec(n) || [, n, ""]; same.set(rest, [...(same.get(rest) || []), ref]); }
  return [...same].map(([rest, refs]) => refs.join(", ") + rest).join("; ");
}

// What a few parts of the contract take, so that the code need not say it. From the makers' sheets.
const TAKES = {
  C6186: { supply: [4.6, 12], from: "by its sheet" }, // AMS1117-3.3: 3.3 V + 1.3 V dropout; 15 V destroys it
  C52917433: { supply: [3.3, 5.3], mA: 36, from: "by its sheet" }, // WS2812B-V6: 12 mA for each of three colours
  C2969844: { supply: [1.6, 3.6], mA: 1, from: "by its sheet" }, // IMP34DT05, page 3: 0.65 mA at 1.8 V
  ...Object.fromEntries(["C92206", "C2678753"].map((c) => [c, { supply: [2.3, 5.5], mA: 10, from: "by its sheet" }])), // PCA9685, NXP rev. 4, table 14: without what its outputs give
  C7371920: { volts: [2.8, 3.4], mA: 60, from: "by its sheet" }, // XL-2835YWC-02, page 3
};
const SUPPLY_PIN = /^(?:[ADPI]?V(?:CC|DD|IN|BAT|SYS|MOT|M|S|BUS|LED|DDA|DDIO|CCIO|CCA|CCB)\d*|V\+|\+V|VDDIO|AVDD|DVDD|PVDD)$/i;
const SPEAKS = /^(DOUT|DO|SDO|MISO|OUT\d*|DATA|SDATA|SD|TXD?|INT\d*|IRQ|RO)$/i; // pins that a chip drives
const isPlug = (c, text) => isConnector(c, text) || /^(H|TP)\d*$/i.test(c.ref) || /switch|button/i.test(text);

/** The highest voltage that reaches a net through resistors, coils, fuses and diodes. No current flows, so nothing drops. */
function reaches(start, all) {
  const seen = new Set([start]), todo = [start]; let best = null;
  while (todo.length) {
    const n = todo.pop();
    if (n.ground) continue;
    const v = [...n.names, ...n.pins.map((p) => p.label)].map(voltsOf).filter((x) => x !== null && x > 0);
    if (v.length) { const m = Math.max(...v); if (!best || m > best.volts) best = { volts: m, what: n.name }; continue; }
    for (const e of all) if (e.b === n && !seen.has(e.a)) { seen.add(e.a); todo.push(e.a); }
  }
  return best;
}

/** Does each chip get a supply voltage that it can take? The limits come from the code (export const ratings), which takes them from the datasheet. And is no electrolytic capacitor the wrong way round? */
export function checkVoltages(net, info, modules, ratings = {}) {
  const faults = [], unknown = [], notes = [];
  const ways = net.comps.filter((c) => /resistor|inductor|fuse|diode/.test(c.ftype || "") && c.ftype !== "simple_led").flatMap((c) => steps(c, new Map()).map(([a, b]) => ({ a: a.net, b: b.net }))).filter((e) => e.a && e.b && e.a !== e.b);
  const io = new Map(modules.filter((m) => m.ioVolts).flatMap((m) => (m.plugsInto || []).map((ref) => [ref, m])));
  for (const c of net.comps) {
    const i = info.get(c), text = i?.part?.description || "";
    if (c.ftype !== "simple_chip" || isPlug(c, text)) continue;
    const own = ratings[i?.c] || ratings[c.ref], takes = own?.supply || TAKES[i?.c]?.supply, name = `${c.ref}${i?.part ? ` (${i.part.mfr})` : ""}`;
    const pins = c.pins.filter((p) => p.net && !p.net.ground && p.labels.some((l) => SUPPLY_PIN.test(l) || (voltsOf(l) || 0) > 0));
    if (!pins.length) { if (c.pins.some((p) => p.net?.ground)) unknown.push(`supply voltage of ${name}: no pin of it is named like a supply (VDD, VCC, VIN)`); continue; }
    let top = 0;
    for (const p of pins) {
      const at = reaches(p.net, ways);
      if (!at) { unknown.push(`supply voltage of ${name}: ${p.net.name} at ${p.at} has no voltage in its name`); continue; }
      top = Math.max(top, at.volts);
      if (!takes) { unknown.push(`supply voltage of ${name}: ${p.at} gets ${at.volts} V from ${at.what}. Take the range from its datasheet and add it to the code: export const ratings = { ${i?.c || c.ref}: { supply: [lowest, highest] } }`); break; }
      const say = `${p.at} gets ${at.volts} V from ${at.what}`;
      if (at.volts > takes[1] + 1e-6) faults.push(`${name}: ${say} and takes ${takes[1]} V at most. It would be destroyed. Wire it to a lower supply`);
      else if (at.volts < takes[0] - 1e-6) faults.push(`${name}: ${say} and needs ${takes[0]} V or more`);
      else notes.push(`${say} and takes ${takes[0]} to ${takes[1]} V (${own ? "as the code says" : TAKES[i.c].from})`);
    }
    // A chip on 5 V that speaks to a 3.3 V controller pushes its 5 V into the controller.
    for (const p of c.pins) {
      if (!p.net || p.net.ground || !p.labels.some((l) => SPEAKS.test(l)) || !top) continue;
      const q = p.net.pins.find((q) => io.has(q.comp.ref)), m = q && io.get(q.comp.ref);
      if (m && top > m.ioVolts + 0.35) faults.push(`${p.at} speaks with up to ${top} V to ${q.at}, and the pins of ${m.ref} take ${m.ioVolts} V. Supply ${c.ref} with ${m.ioVolts} V, or put a level shifter between them`);
    }
  }
  for (const c of net.comps) {
    const i = info.get(c), two = poles(c, i?.drawing); if (!two?.plus.net || !two.minus.net) continue;
    const at = (p) => (p.net.ground ? { volts: 0, what: p.net.name } : reaches(p.net, ways)), plus = at(two.plus), minus = at(two.minus);
    if (plus && minus && plus.volts < minus.volts) faults.push(`${c.ref}${i?.part ? ` (${i.part.mfr})` : ""} is the wrong way round: its + (pin ${two.plus.n}) is on ${two.plus.net.name} and its - (pin ${two.minus.n}) on ${two.minus.net.name}. It would burst. Swap the two nets`);
    else if (plus && minus) notes.push(`${c.ref} has its + on ${two.plus.net.name} and its - on ${two.minus.net.name}`);
  }
  if (faults.length) return { ok: false, why: list(faults) + (unknown.length ? `\nnot checked:\n${list(unknown)}` : "") };
  if (unknown.length) return { ok: null, why: `not checked:\n${list(unknown)}` };
  return { ok: true, why: notes.join("; ") || "no chip with a supply pin on the board" };
}

const PLAIN = 500; // mA: what a plain USB port gives
/** Adds up what hangs on each supply, and compares it with what the supply gives. What nobody says is open, never a pass. */
export function checkCurrent(net, info, modules, loads, ratings = {}) {
  const faults = [], notes = [], unknown = [], asked = [], unfed = [], { inlets } = plugsOn({ info, modules, ratings });
  const usb = modules.find((m) => m.topMark === "USB" && m.known);
  for (const n of net.nets.filter((n) => n.supply || loads.has(n.name))) {
    const volts = [...n.names, ...n.pins.map((p) => p.label)].map(voltsOf).find((v) => v > 0);
    const [into] = n.supply ? inlets(n) : [];
    if (!volts && !loads.has(n.name) && !into) continue; // a filtered supply behind a resistor: its current is counted where it comes from
    const ways = loads.get(n.name), lights = ways ? [...ways.values()].reduce((a, b) => a + b, 0) : 0, items = [], open = [];
    if (lights) items.push(`LEDs ${lights.toFixed(0)}`);
    let sum = lights; const passes = [];
    for (const c of new Set(n.pins.map((p) => p.comp))) {
      const i = info.get(c), own = ratings[i?.c] || ratings[c.ref] || TAKES[i?.c];
      if (/resistor|capacitor|led|test_point/.test(c.ftype || "") || (usb?.plugsInto || []).includes(c.ref) || c === into) continue;
      if (c.ftype === "simple_chip" && (!(n.supply || volts) || n.pins.some((p) => p.comp === c && p.labels.some((l) => /^(V?OUT\d*|SW|LX|TAB)$/i.test(l))))) continue; // it gives here, and takes at its supply pin
      if (own?.mA) { sum += own.mA; items.push(`${c.ref} ${own.mA}`); } else if (/diode|inductor|fuse/.test(c.ftype || "")) passes.push(c.ref); else if (!/push_button|switch/.test(c.ftype || "")) open.push(c.ref);
    }
    const fromUsb = usb && volts === 5 && n.pins.some((p) => usb.plugsInto.includes(p.comp.ref)), gives = ratings[n.name]?.mA || (fromUsb ? PLAIN : 0);
    if (fromUsb) { sum += usb.ownMa; items.push(`${usb.ref} itself ${usb.ownMa}`); }
    if (!items.length && !open.length) continue;
    asked.push(...open); if (!gives && sum > PLAIN) unfed.push(n.name);
    const say = `${n.name}: ${items.length ? `up to ${sum.toFixed(0)} mA (${items.join(", ")})` : "nothing is known to draw from it"}${open.length ? `, without ${open.join(", ")}, whose current the code does not say` : ""}${passes.length ? `, and what flows on through ${passes.join(", ")} is not in it` : ""}`;
    if (gives && sum > gives) faults.push(`${say}. ${fromUsb && !ratings[n.name] ? "A plain USB port gives 500 mA" : `It gives ${gives} mA`}. Keep every part, and give larger resistors to the LEDs, or a supply of its own to what draws most${fromUsb ? `, or say what the charger gives: export const ratings = { ${n.name}: { mA: 1500 } }` : ""}`);
    else if (gives) (open.length ? unknown : notes).push(`${say} of ${gives}`);
    else (open.length || sum > PLAIN ? unknown : notes).push(`${say}. ${into ? into.ref : "What feeds it"} has to bring that much`);
  }
  if (faults.length) return { ok: false, why: list(faults) };
  if (unknown.length) return { ok: null, why: `not checked: ${unknown.join("; ")}. ${asked.length ? `Take the current from the datasheet and add it to the code: export const ratings = { ${asked[0]}: { mA: 120 } }` : `Say what the supply gives: export const ratings = { ${unfed[0]}: { mA: 2000 } }`}` };
  return { ok: true, why: notes.join("; ") || "no part that is known to draw a current hangs on a supply" };
}

export const footprintName = (c) => c.footprint || "";
const mm = (n) => `${n.toFixed(2)} mm`;

const sameJob = (p) => ` The table has C${p.lcsc} ${p.mfr} for the same job, ${p.stock} in stock. Its pads and pins are others: copy its row.`;
/** The smallest order that a factory takes. */
export const BOARDS = 5;
/** Number, stock, value and rating of every part the factory places. info: comp → { c, part, at, error, hints, need, instead }
 *  A part of the contract's table that has run out is no fault of the code, unless the table has another one for the job: nobody can repair it there. */
export function checkParts(net, info) {
  const faults = [], unknown = [], tight = [], wait = [];
  for (const c of net.comps) {
    const i = info.get(c);
    if (!i?.placed) continue;
    const hints = i.hints?.length ? ` In stock and close: ${i.hints.map((p) => `C${p.lcsc} ${p.mfr} (${p.package})`).join("; ")}.` : "";
    if (i.error) { unknown.push(`${c.ref}: ${i.error}`); continue; }
    if (!i.c) { faults.push(`${c.ref} has no part number. Add supplierPartNumbers={{ jlcpcb: ["C..."] }}, or doNotPlace if the person solders it.${hints}`); continue; }
    if (i.instead && !i.instead.other) wait.push(`${c.ref}: ${i.c} ${i.part ? `${i.part.mfr} has ${i.part.stock} in stock` : "is not in the parts search"} (seen ${new Date(i.at).toISOString().slice(0, 10)}), and ${BOARDS} boards need ${i.need}. Wait until the factory has it again.${i.instead.twin ? ` Or ask somebody with an account there to look at ${i.instead.twin.join(" ")} in the preview of an order, without paying: it lies on the same pads and is better stocked, and nobody has settled how the factory turns it` : ""}`);
    if (!i.part) { if (!i.instead || i.instead.other) faults.push(`${c.ref}: ${i.c} is not in the parts search.${i.instead ? sameJob(i.instead.other) : hints}`); continue; }
    if (i.part.stock < i.need) { if (!i.instead || i.instead.other) faults.push(`${c.ref}: ${i.c} ${i.part.mfr} has ${i.part.stock} in stock, too few.${i.instead ? sameJob(i.instead.other) : hints}`); }
    else if (i.part.stock < 20 * i.need) tight.push(`${i.c} (${i.part.stock} left)`);
    const text = i.part.description || "";
    const scale = { m: 1e-3, k: 1e3, M: 1e6, p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, μ: 1e-6 };
    const value = (re) => { const m = re.exec(text); return m ? Number(m[1]) * (scale[m[2]] || 1) : null; };
    if (c.ftype === "simple_resistor") { const v = value(/(?:^|\s)([\d.]+)\s*([mkM])?Ω/); if (v !== null && Math.abs(v - ohms(c)) > 0.02 * ohms(c)) faults.push(`${c.ref} is ${ohms(c)} Ω in the code, but ${i.c} is ${v} Ω`); }
    if (c.ftype === "simple_capacitor") {
      const v = value(/(?:^|\s)([\d.]+)\s*([pnuµμm])F/), want = Number(c.source.capacitance), rated = /(?:^|\s)([\d.]+)V(?:\s|$)/.exec(text)?.[1];
      if (v !== null && Math.abs(v - want) > 0.05 * want) faults.push(`${c.ref} is ${want * 1e6} µF in the code, but ${i.c} is ${v * 1e6} µF`);
      const volts = Math.max(0, ...c.pins.map((p) => p.net).filter(Boolean).flatMap((n) => [...n.names, ...n.pins.map((p) => p.label)]).map((x) => voltsOf(x) || 0));
      if (rated && volts && Number(rated) < volts * 1.2) faults.push(`${c.ref}: ${i.c} takes ${rated} V and sits on ${volts} V. Use one for at least ${Math.ceil(volts * 1.5)} V`);
    }
  }
  const later = wait.length ? `too few in stock, and the table has nothing else for the job. No change of the code helps, so leave these parts as they are:\n${list(wait)}` : "";
  if (faults.length) return { ok: false, why: [list(faults), unknown.length && `not checked:\n${list(unknown)}`, later].filter(Boolean).join("\n") };
  if (unknown.length || later) return { ok: null, why: [unknown.length && `not checked: the parts search was not reached.\n${list(unknown)}`, later].filter(Boolean).join("\n") };
  const placed = [...info.values()].filter((i) => i.placed), day = placed.length ? new Date(Math.min(...placed.map((i) => i.at))).toISOString().slice(0, 16).replace("T", " ") : "";
  return { ok: true, why: `${placed.length} parts exist and are in stock (seen ${day} UTC)${tight.length ? `. Few left: ${[...new Set(tight)].join(", ")}` : ""}` };
}

/** Our pads of one part as they lie at pcbRotation 0. */
export function localPads(json, c) {
  const portPin = new Map(c.pins.map((p) => [p.id, p])), port = new Map(json.filter((e) => e.type === "pcb_port").map((p) => [p.pcb_port_id, p.source_port_id]));
  const flip = c.pcb.layer === "bottom" ? -1 : 1;
  return json.filter((e) => isPad(e) && e.pcb_component_id === c.pcb.pcb_component_id).map((e) => {
    const s = padShape(e), p = turn(s, -c.pcb.rotation, c.pcb.center), q = Math.abs((((s.deg || 0) - c.pcb.rotation) % 180 + 180) % 180 - 90) < 1;
    const pin = portPin.get(port.get(e.pcb_port_id)), number = pin?.n ?? (e.port_hints || []).find((h) => /^\d+$/.test(h));
    return { n: number === undefined ? "" : String(number), x: (p.x - c.pcb.center.x) * flip, y: p.y - c.pcb.center.y, w: q ? s.h : s.w, h: q ? s.w : s.h };
  });
}

/** Does the chosen part lie on the pads that were drawn? Also finds the turn that cpl.csv needs. */
export function checkFootprints(json, net, info) {
  const faults = [], unknown = [], loose = [];
  let compared = 0;
  for (const c of net.comps) {
    const i = info.get(c);
    if (!i?.placed || !i.part || !c.pcb) continue;
    const ours = chipSize(footprintName(c)), theirs = chipSize(i.part.package);
    if (ours && theirs && ours !== theirs) { faults.push(`${c.ref}: the footprint is ${ours}, but ${i.c} ${i.part.mfr} is ${theirs}`); continue; }
    if (i.footprintError) { unknown.push(`${c.ref} (${i.footprintError})`); continue; }
    if (!i.drawing) { loose.push(c.ref); continue; }
    const m = layOver(localPads(json, c), i.drawing.pads);
    i.overlay = m;
    compared++;
    if (m.fits) continue;
    const twoWay = c.pins.length === 2 && !/led|diode/.test(c.ftype);
    if (m.renumbered && (twoWay || /pin_header/.test(c.ftype))) { m.fits = true; continue; }
    const use = `Use footprint="jlcpcb:${i.c}" to draw the pads of that part`;
    if (m.mirrored) faults.push(`${c.ref}: the pads are the mirror image of ${i.c} ${i.part.mfr}. ${use}`);
    else if (m.renumbered) faults.push(`${c.ref}: the pads fit ${i.c} ${i.part.mfr}, but are numbered differently. ${use}`);
    else if (m.counts[0] !== m.counts[1]) faults.push(`${c.ref}: ${m.counts[0]} pads are drawn, ${i.c} ${i.part.mfr} (${i.part.package}) has ${m.counts[1]}. ${use}`);
    else faults.push(`${c.ref}: the pads lie up to ${mm(m.err)} beside those of ${i.c} ${i.part.mfr} (${i.part.package})${m.missing.length ? `, pins ${m.missing.slice(0, 6).join(", ")} miss their pads` : ""}. ${use}`);
  }
  if (faults.length) return { ok: false, why: list(faults) + (unknown.length ? `\nnot checked: ${unknown.join(", ")}` : "") };
  if (unknown.length) return { ok: null, why: `not checked: there is no drawing of the part to compare with for ${unknown.join(", ")}${unknown.some((t) => t.includes(NOT_HERE)) ? `. ${TAKE_ANOTHER}. A resistor or ceramic capacitor: 0402, 0603, 0805 or 1206` : ""}` };
  const missing = [...info.values()].some((i) => i.placed && !i.part);
  if (missing) return { ok: null, why: "not checked: see the part numbers first" };
  return { ok: true, why: `${compared} footprints lie on the pads that their part needs${loose.length ? `; nobody has a drawing of ${loose.join(", ")}, compared by the name of the size only` : ""}` };
}

const FUNCTION = [[/^(a|anode|\+|pos|positive)$/i, "anode"], [/^(k|c|cathode|-|neg|negative)$/i, "cathode"]], FET = [[/^(g|gate)$/i, "gate"], [/^(s|source)$/i, "source"], [/^(d|drain)$/i, "drain"]], BJT = [[/^(b|base)$/i, "base"], [/^(c|collector)$/i, "collector"], [/^(e|emitter)$/i, "emitter"]];
const words = (c) => (/led|diode/.test(c.ftype) ? FUNCTION : /mosfet/.test(c.ftype) ? FET : /transistor/.test(c.ftype) ? BJT : null);
const meaning = (table, s) => (table ? table.find(([re]) => re.test(String(s).trim()))?.[1] || null : String(s).toUpperCase().replace(/[^A-Z0-9+-]/g, "") || null);

/** Does each pin do what its name in the code says? Compared with the pin names in the drawing of the part. */
export function checkPinNames(net, info) {
  const faults = [], unknown = [], unnamed = [];
  let compared = 0;
  for (const c of net.comps) {
    const i = info.get(c);
    if (!i?.placed || !i.part || /resistor|inductor|pin_header/.test(c.ftype) || (c.ftype === "simple_capacitor" && !i.drawing && !(i.footprintError && poles(c)))) continue;
    if (i.footprintError) { unknown.push(c.ref); continue; }
    if (!i.drawing) { if (c.ftype !== "simple_capacitor") unnamed.push(c.ref); continue; }
    if (/push_button|switch/.test(c.ftype)) {
      const groups = i.drawing.joined;
      if (!groups) { unnamed.push(c.ref); continue; }
      compared++;
      const pin = (n) => c.pins.find((p) => String(p.n) === n), nets = groups.map((g) => new Set(g.map(pin).filter((p) => p?.net).map((p) => p.net)));
      const label = groups.map((g) => g.join("+")).join(" and ");
      if (nets.some((s) => s.size > 1)) faults.push(`${c.ref}: inside ${i.c} pins ${label} are joined, and the button connects the two pairs. The code puts two different nets on one pair, so they are joined all the time. Wire one net to ${groups[0][0]} and the other to ${groups[1][0]}`);
      else if (nets.filter((s) => s.size).length < 2 && c.pins.some((p) => p.net)) faults.push(`${c.ref}: only one side of the button is wired. Its sides are pins ${label}`);
      continue;
    }
    const table = words(c), theirs = new Map(Object.entries(i.drawing.pins).map(([n, s]) => [n, meaning(table, s)]).filter(([, s]) => s && !/^\d+$/.test(s)));
    if (table && theirs.size < 2) { unnamed.push(c.ref); continue; }
    if (!theirs.size) continue;
    const wrong = [];
    for (const p of c.pins) {
      const mine = meaning(table, p.label) || p.labels.map((l) => meaning(table, l)).find(Boolean), real = theirs.get(String(p.n));
      if (!mine || !real || mine === real) continue;
      if ([...theirs.values()].includes(mine)) wrong.push(`pin ${p.n} is ${real}, not ${mine}`);
    }
    compared++;
    if (wrong.length) faults.push(`${c.ref} (${i.c} ${i.part.mfr}): ${wrong.slice(0, 4).join("; ")}. Write pinLabels={{ ${[...theirs].filter(([n]) => /^\d+$/.test(n)).slice(0, 12).map(([n, s]) => `pin${n}: ${JSON.stringify(s)}`).join(", ")} }}`);
  }
  if (faults.length) return { ok: false, why: list(faults) };
  if (unknown.length) return { ok: null, why: `not checked: there is no drawing of the part that names the pins of ${unknown.join(", ")}` };
  if ([...info.values()].some((i) => i.placed && !i.part)) return { ok: null, why: "not checked: see the part numbers first" };
  return { ok: true, why: `${compared} parts have the pins that their drawing names${unnamed.length ? `. The drawing does not name them for ${unnamed.join(", ")}: compare with the datasheet` : ""}` };
}

/** Does the symbol in the schematic point the way the part is wired? Some tscircuit symbols go by pin number and ignore the names. */
export function checkSymbols(json, net) {
  const faults = [];
  for (const c of net.comps) {
    const table = words(c), drawn = table && json.find((e) => e.type === "schematic_component" && e.source_component_id === c.id), symbol = drawn && symbols[drawn.symbol_name];
    if (!symbol?.ports) continue;
    for (const port of json.filter((e) => e.type === "schematic_port" && e.schematic_component_id === drawn.schematic_component_id)) {
      const pin = c.pins.find((p) => p.id === port.source_port_id), mine = pin && (meaning(table, pin.label) || pin.labels.map((l) => meaning(table, l)).find(Boolean));
      const near = symbol.ports.map((q) => ({ q, d: Math.hypot(port.center.x - drawn.center.x - (q.x - symbol.center.x), port.center.y - drawn.center.y - (q.y - symbol.center.y)) })).sort((a, b) => a.d - b.d)[0];
      const shown = near.q.labels.map((l) => meaning(table, l)).find(Boolean);
      if (mine && shown && mine !== shown && near.d < 0.3) { faults.push(`${c.ref} is drawn the wrong way round: the wire of its ${mine} ends at the ${shown} of the symbol.${c.source.schottky || /schottky/.test(drawn.symbol_name) ? " Leave out schottky: that symbol ignores the pin names" : " Give the pins their plain names in pinLabels, such as anode and cathode"}`); break; }
    }
  }
  return faults;
}

/** Modules that the person plugs in: do they fit their sockets, and can hands, light and cables reach what they must? */
export function checkPlugIns(json, net, info, modules, plugIn) {
  if (plugIn !== null && !Array.isArray(plugIn)) return { ok: false, why: "- plugIn must be a list: export const plugIn = [{ ref, what, plugsInto: [...] }]" };
  const faults = modules.filter((m) => m.problem).map((m) => m.problem);
  for (const m of modules) {
    if (!m.ref || !m.what) faults.push("each entry of plugIn needs ref and what");
    if (net.comps.some((c) => c.ref === m.ref)) faults.push(`${m.ref} is the name of a part on the board and of a plug-in module. Give the module a name of its own`);
    if (m.place) for (const c of net.comps) if (/led|push_button|switch/.test(c.ftype) && c.pcb && hit(grow(m.place.box, -0.5), box(c.pcb.center.x, c.pcb.center.y, 1, 1))) faults.push(`${c.ref} lies under ${m.ref}, where ${/led/.test(c.ftype) ? "its light is hidden" : "no finger reaches it"}${m.known || (m.w && m.h) ? "" : `. ${m.ref} is taken as ${m.place.box.x1 - m.place.box.x0} x ${m.place.box.y1 - m.place.box.y0} mm, because plugIn does not say its w and h`}`);
  }
  const sockets = net.comps.filter((c) => c.source.gender === "female" && !modules.some((m) => m.plugsInto?.includes(c.ref)));
  if (sockets.length) faults.push(`nothing plugs into ${sockets.map((c) => c.ref).join(", ")}. Say what does: export const plugIn = [{ ref: "U1", what: "...", plugsInto: [${sockets.map((c) => `"${c.ref}"`).join(", ")}] }]`);
  const mouths = checkMouths(json, net, info, modules), fits = modules.filter((m) => !m.problem).map((m) => (m.known ? `${m.ref} fits its sockets, pin 1 and USB end are clear` : `${m.ref} has its place`));
  const undrawn = mouths.unknown.filter((ref) => [...info].some(([c, i]) => c.ref === ref && i.footprintError)); // the drawing might have said it
  if (undrawn.length && !faults.length && !mouths.faults.length) return { ok: null, why: `not checked: there is no drawing that says on which side ${undrawn.join(", ")} open${undrawn.length > 1 ? "" : "s"}. Look at the picture: the opening belongs at the board edge` };
  return verdict([...faults, ...mouths.faults], [fits.join("; ") || "nothing is plugged in by hand", ...(mouths.unknown.length ? [`The engine does not know on which side ${mouths.unknown.join(", ")} open${mouths.unknown.length > 1 ? "" : "s"}: look at the picture, the opening belongs at the board edge`] : [])].join(". "));
}

/** Things on two wires that work either way round, so that nobody can plug them in wrongly. */
const EITHER_WAY = /\b(motor|pump|valve|solenoid|relay coil|speaker|piezo|heater|heating|thermistor|ntc|lamp|reed|push ?button|switch|button)\b/i;
/** Is it known what goes on each socket and each row of pins that a person fits, and in which order its pins are? */
export function checkModulePins(net, modules) {
  const open = [], known = [], names = (refs) => refs.map((ref) => net.comps.find((c) => c.ref === ref)).filter(Boolean).map((c) => `${c.ref} has ${c.pins.map((p) => p.label || p.n).join(", ")}`).join("; ");
  for (const m of modules) {
    if (m.problem || !m.plugsInto?.length) continue;
    const pins = m.plugsInto.flatMap((ref) => net.comps.find((c) => c.ref === ref)?.pins || []);
    if (m.known) known.push(`the engine knows the pins of ${m.ref}`);
    else if (pins.length === 2 && EITHER_WAY.test(m.what)) known.push(`${m.ref} works either way round`);
    else open.push(`${m.ref} (${m.what}): the engine does not know this part or the order of its pins. ${names(m.plugsInto)}. Compare that with the drawing of the part that will be bought. Instead of it, take a module that the engine knows, or a chip from the parts table or the parts search that the factory places`);
  }
  const bare = net.comps.filter((c) => isHeader(c) && c.pcb?.do_not_place && c.source.gender !== "female" && !modules.some((m) => m.plugsInto?.includes(c.ref)));
  for (const c of bare) open.push(`nobody says what goes on ${c.ref} (${c.pins.map((p) => p.label || p.n).join(", ")}). Say it, with the name under which it is sold: export const plugIn = [{ ref: "M1", what: "...", mfr: "...", plugsInto: ["${c.ref}"] }]`);
  if (open.length) return { ok: null, why: `not checked:\n${list(open)}` };
  return { ok: true, why: known.length ? known.join("; ") : "nothing is fitted by hand whose pins could be mixed up" };
}

/** How many parts of each kind are on the board, by what the code calls them: { LED: 12, resistor: 16 }. What is plugged in is not in it. */
export function countParts(net) {
  const KINDS = { simple_resistor: "resistor", simple_capacitor: "capacitor", simple_inductor: "inductor", simple_led: "LED", simple_diode: "diode", simple_mosfet: "transistor", simple_transistor: "transistor", simple_push_button: "button", simple_switch: "switch", simple_pin_header: "connector", simple_crystal: "crystal", simple_fuse: "fuse", simple_potentiometer: "potentiometer" }, counts = {};
  for (const c of net.comps) {
    const has = (re) => c.pins.some((p) => p.labels.some((l) => re.test(l))); // a colour LED with a data line is written as a chip
    const kind = KINDS[c.ftype] || (isConnector(c) ? "connector" : has(/^(DIN|DI|SDI)$/i) && has(/^(DOUT|DO|SDO)$/i) && c.pins.length <= 6 ? "LED" : "chip");
    counts[kind] = (counts[kind] || 0) + 1;
  }
  return counts;
}
