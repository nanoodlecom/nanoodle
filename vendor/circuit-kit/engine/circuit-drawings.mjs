// The kit's own drawings of parts: pads, pin names, outline and a simple 3D body. drawings/parts.mjs says what each was made from, and scripts/drawings.mjs
// writes them into web/drawings.json. There they lie as the factory counts their turn, so what has to be turned to lie on a board is what cpl.csv has to say.
import { box, grow, join, r3 } from "./circuit-geometry.mjs";

const PRINT = 0.2, CLEAR = 0.15; // the width of a printed line, a little more than the thinnest the factory makes, and how far it stays from a pad

/** web/drawings.json → { parts: C number → drawing, sizes: [{ words, sizes: { "0805": drawing } }], unsettled: C number → why nobody knows how the factory turns it,
 *  table: C number of every part in the table of the contract → { other: numbers that do the same job, twin: [number, name] on the same pads, not settled } } */
export function readPack(text) {
  const { parts, sizes, unsettled = {}, table = {} } = JSON.parse(text);
  return { parts: new Map(Object.entries(parts)), sizes, unsettled: new Map(Object.entries(unsettled)), table: new Map(Object.entries(table)) };
}

/** The drawing as the checks use it. What a supplier's record gives looks the same: circuit-parts.mjs. */
const open = (d) => {
  const [x0, y0, x1, y1] = d.body, at = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  return { own: d, pads: d.pads.map(([n, x, y, w, h, hole = 0]) => ({ n: String(n), x, y, w, h, hole })), pins: d.pins || Object.fromEntries(d.pads.map(([n]) => [n, String(n)])), package: d.name, joined: d.joined || null, opens: d.opens || null,
    body: { at, w: x1 - x0, h: y1 - y0, tall: d.tall, below: d.below, turn: 0, middle: { x: 0, y: 0 }, text: d.shape ? bodyText(d.shape, at) : null } };
};

/** Our drawing of one part, or null. A plain resistor or ceramic capacitor is known by its size, every other part by its number. part: what the parts search says of it. */
export function ownDrawing(pack, c, part) {
  if (pack.parts.has(c)) return open(pack.parts.get(c));
  const kind = part && pack.sizes.find((k) => String(part.description).includes(k.words)), d = kind && Object.hasOwn(kind.sizes, part.package) ? kind.sizes[part.package] : null;
  return d ? open(d) : null;
}

/** The outline of a body, without what would come too close to a pad. It stays open at the mouth of a connector, which belongs at the edge of the board. */
function outline([x0, y0, x1, y1], pads, opens) {
  const [dx, dy] = Array.isArray(opens) ? opens : [0, 0], o = (mouth) => (mouth ? -0.4 : CLEAR + PRINT / 2), [l, b, r, t] = [x0 - o(dx < 0), y0 - o(dy < 0), x1 + o(dx > 0), y1 + o(dy > 0)], bare = pads.map((p) => grow(box(p.x, p.y, p.w, p.h), CLEAR + PRINT / 2)), out = [];
  for (const [from, to, mouth] of [[[l, t], [r, t], dy > 0], [[r, t], [r, b], dx > 0], [[r, b], [l, b], dy < 0], [[l, b], [l, t], dx < 0]]) {
    if (mouth) continue;
    const k = from[0] === to[0] ? 1 : 0, low = Math.min(from[k], to[k]), high = Math.max(from[k], to[k]), line = from[1 - k];
    let free = [[low, high]];
    for (const a of bare) { const [p, q, u, v] = k ? [a.y0, a.y1, a.x0, a.x1] : [a.x0, a.x1, a.y0, a.y1]; if (line > u && line < v) free = free.flatMap(([i, j]) => [[i, Math.min(j, p)], [Math.max(i, q), j]].filter(([i, j]) => j - i > 0)); }
    for (const [i, j] of free) if (j - i > 0.4) out.push(k ? [[line, i], [line, j]] : [[i, line], [j, line]]);
  }
  return out;
}

/** A drawing as Circuit JSON, for footprint="jlcpcb:C...": pads, outline, marks, and the room that the part needs. */
export function footprintOf({ own: d, pads }) {
  const out = [], names = Object.values(d.pins || {}), id = (kind) => `${kind}_${out.length}`, line = (...pts) => out.push({ type: "pcb_silkscreen_path", pcb_silkscreen_path_id: id("line"), pcb_component_id: "", layer: "top", stroke_width: PRINT, route: pts.map(([x, y]) => ({ x: r3(x), y: r3(y) })) });
  for (const p of pads) {
    const name = d.pins?.[p.n], hints = [`pin${p.n}`, ...(name && !/^\d+$/.test(name) && names.filter((n) => n === name).length === 1 ? [name] : [])];
    if (!p.hole) out.push({ type: "pcb_smtpad", pcb_smtpad_id: id("pad"), layer: "top", shape: "rect", x: p.x, y: p.y, width: p.w, height: p.h, port_hints: hints });
    else if (p.n === "1") out.push({ type: "pcb_plated_hole", pcb_plated_hole_id: id("hole"), shape: "circular_hole_with_rect_pad", hole_shape: "circle", pad_shape: "rect", x: p.x, y: p.y, hole_diameter: p.hole, rect_pad_width: p.w, rect_pad_height: p.h, hole_offset_x: 0, hole_offset_y: 0, layers: ["top", "bottom"], port_hints: hints });
    else out.push({ type: "pcb_plated_hole", pcb_plated_hole_id: id("hole"), shape: "circle", x: p.x, y: p.y, hole_diameter: p.hole, outer_diameter: p.w, layers: ["top", "bottom"], port_hints: hints });
  }
  const [x0, y0, x1, y1] = d.body;
  const ring = ([x, y], radius, pen) => out.push({ type: "pcb_silkscreen_circle", pcb_silkscreen_circle_id: id("ring"), pcb_component_id: "", layer: "top", center: { x, y }, radius, stroke_width: pen });
  if (d.ring) ring([(x0 + x1) / 2, (y0 + y1) / 2], d.ring / 2, PRINT);
  if (!d.round) for (const l of outline(d.body, pads, d.opens)) line(...l);
  if (d.plus) { const [x, y] = d.plus; line([x - 0.6, y], [x + 0.6, y]); line([x, y - 0.6], [x, y + 0.6]); }
  if (d.bar) line([d.bar[0], d.bar[1]], [d.bar[2], d.bar[3]]);
  if (d.dot) ring(d.dot, 0.125, 0.25); // a pen as wide as the circle fills it
  const room = grow(join([...pads.map((p) => box(p.x, p.y, p.w, p.h)), { x0, y0, x1, y1 }]), 0.25);
  out.push({ type: "pcb_courtyard_rect", pcb_courtyard_rect_id: id("room"), pcb_component_id: "", layer: "top", center: { x: (room.x0 + room.x1) / 2, y: (room.y0 + room.y1) / 2 }, width: r3(room.x1 - room.x0), height: r3(room.y1 - room.y0) });
  return out;
}

const PAINT = { black: [0.13, 0.13, 0.14], white: [0.93, 0.93, 0.9], cream: [0.9, 0.87, 0.78], green: [0.2, 0.5, 0.3], metal: [0.75, 0.75, 0.76], light: [0.95, 0.85, 0.45] };
/** Boxes and discs as the text of an OBJ model. The middle of the body lies at 0, 0 and the top of the board at height 0. */
export function bodyText(shape, at = { x: 0, y: 0 }) {
  const v = [], f = [], used = new Set();
  for (const [paint, z0, z1, form, a, b, c, d] of shape) {
    const ring = form === "round" ? Array.from({ length: 32 }, (_, i) => [a + (c / 2) * Math.cos((i * Math.PI) / 16), b + (c / 2) * Math.sin((i * Math.PI) / 16)]) : [[a, b], [c, b], [c, d], [a, d]], n = ring.length, s = v.length + 1;
    for (const z of [z0, z1]) for (const [x, y] of ring) v.push(`v ${(x - at.x).toFixed(4)} ${(y - at.y).toFixed(4)} ${z}`);
    used.add(paint); f.push(`usemtl ${paint}`);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; f.push(`f ${s + i} ${s + j} ${s + n + j}`, `f ${s + i} ${s + n + j} ${s + n + i}`); }
    for (let i = 1; i < n - 1; i++) f.push(`f ${s} ${s + i + 1} ${s + i}`, `f ${s + n} ${s + n + i} ${s + n + i + 1}`);
  }
  return `${[...used].map((name) => { const [r, g, b] = PAINT[name]; return `newmtl ${name}\nKa ${r} ${g} ${b}\nKd ${r} ${g} ${b}\nKs 0 0 0\nd 1\nendmtl\n`; }).join("")}${v.join("\n")}\n${f.join("\n")}\n`;
}
