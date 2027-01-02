// The solder paste: what the stencil leaves open over the flat pads. The one place where that is decided.
//
// tscircuit opens 70 % of a pad's length and of its width, half of its area, and names no source. The makers ask for more:
//   Whole pads. Texas Instruments draws the stencil, 0.125 mm thick, beside the pads. SOIC-8, ne555.pdf (SLFS022K) pages 29 and 30: pads and openings 1.55 x 0.6.
//     TSSOP, msp430g2553.pdf pages 79 and 80: both 1.5 x 0.45. ST draws "Pad + solder paste" as one shape for the microphone, imp34dt05.pdf page 15. Knowles draws both for a microphone
//     with the same numbers, SPG08P4HM4H-1 Rev D page 8.
//   Large pads of a case with more pins, lm1117.pdf (SNOS412Q): strips of 0.2 mm divide them into windows, and no other pad of these cases is divided.
//     SOT-223 pages 45, 46: 2.15 x 3.25 in 2 x 2, 77 % open. TO-252 pages 42, 43: 5.7 x 5.5 in 4 x 4, 66 %. WSON-8 pages 39, 40: 2.2 x 3.0 in 2 x 2, 78 %.
//     The much larger tab of a TO-263, pages 36, 37, has smaller windows, 32 of 1.09 x 1.09, and 60 %: no part of our table has one, and this file opens more there.
//     JLCPCB divides them too: "SOT252, SOT223 and other high-power transistors", jlcpcb.com/help/article/opening-process-standard-of-stencil
//   An LED that lies on one large and one small pad. Cree's 2835, J Series 2835 (CLJ-DS8 Rev 4) page 23: both pads open to 80 % of each side, undivided.
// A sheet of ours that says nothing about paste gets the same rule. JLCPCB's advice is this as well: "Start with the component maker's land pattern and stencil
// drawing", and not one percentage for every pad (jlcpcb.com/blog/solder-paste-layer-how-to-create-and-optimize-it).
// When JLCPCB places the parts, it makes the stencil by its own rules (jlcpcb.com/help/article/smt-stencil-data-prepared-for-smt-orders).
// So this layer counts where somebody orders a stencil alone, or goes to another factory.
import { around, padShape, r3, turn } from "./circuit-geometry.mjs";

/** cell: a pad with both sides longer than this is large. It is divided into cells no longer than this, which gives the number of windows that Texas Instruments
 *  draws for SOT-223, TO-252 and WSON-8. Their whole pads have a short side of 1.3 at most. strip: the steel between two windows. led: the share of each side under an LED on two unequal pads. */
export const PASTE = { cell: 1.7, strip: 0.2, led: 0.8 };

/** The part of an outline that lies in a box. */
function cut(points, b) {
  for (const [k, edge, more] of [["x", b.x0, true], ["x", b.x1, false], ["y", b.y0, true], ["y", b.y1, false]]) {
    const out = [], inOf = (p) => (more ? p[k] >= edge : p[k] <= edge);
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length], j = k === "x" ? "y" : "x", t = (edge - p[k]) / (q[k] - p[k]);
      if (inOf(p)) out.push(p);
      if (inOf(p) !== inOf(q)) out.push({ [k]: edge, [j]: p[j] + t * (q[j] - p[j]) });
    });
    points = out;
  }
  return points;
}
const areaOf = (pts) => Math.abs(pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p.x * q.y - q.x * p.y; }, 0)) / 2;
/** The outline of a pad in its own frame: middle at 0, not turned. */
function outline(s) {
  if (s.points) return s.points.map((p) => ({ x: p.x - s.x, y: p.y - s.y }));
  const r = s.round || 0, X = s.w / 2 - r, Y = s.h / 2 - r, arc = r ? [0, 15, 30, 45, 60, 75, 90] : [0];
  return [[X, Y, 0], [-X, Y, 90], [-X, -Y, 180], [X, -Y, 270]].flatMap(([x, y, a]) => arc.map((d) => { const p = turn({ x: r, y: 0 }, a + d); return { x: x + p.x, y: y + p.y }; }));
}

const large = (s) => Math.min(s.w, s.h) > PASTE.cell;
/** What the stencil opens over one flat pad. all: the flat pads of its part. */
export function openings(pad, all = [pad]) {
  const s = padShape(pad), base = { type: "pcb_solder_paste", layer: pad.layer, pcb_component_id: pad.pcb_component_id, pcb_smtpad_id: pad.pcb_smtpad_id };
  const two = all.length === 2 && all.map(padShape), uneven = two && two.some(large) && Math.abs(two[0].w * two[0].h - two[1].w * two[1].h) > 0.1;
  if (two || !large(s)) {
    const k = uneven ? PASTE.led : 1, out = { ...base, shape: pad.shape };
    if (pad.points) out.points = pad.points.map((p) => ({ x: r3(s.x + k * (p.x - s.x)), y: r3(s.y + k * (p.y - s.y)) }));
    else Object.assign(out, { x: pad.x, y: pad.y });
    if (pad.ccw_rotation !== undefined) out.ccw_rotation = pad.ccw_rotation;
    for (const [name, v] of Object.entries({ width: pad.width, height: pad.height, radius: pad.radius, corner_radius: pad.corner_radius ?? pad.rect_border_radius })) if (v) out[name] = r3(k * v);
    return [out];
  }
  const nx = Math.ceil(s.w / PASTE.cell), ny = Math.ceil(s.h / PASTE.cell), width = s.w / nx - PASTE.strip, height = s.h / ny - PASTE.strip, edge = outline(s), plain = !s.points && !s.round, out = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const c = { x: ((i + 0.5) / nx - 0.5) * s.w, y: ((j + 0.5) / ny - 0.5) * s.h }, put = (p) => { const q = turn(p, s.deg || 0); return { x: r3(s.x + q.x), y: r3(s.y + q.y) }; };
    const win = { x0: c.x - width / 2, y0: c.y - height / 2, x1: c.x + width / 2, y1: c.y + height / 2 }, points = cut(edge, win), area = areaOf(points);
    if (area < 0.3 * width * height) continue; // a corner of a round pad that is too small to print
    out.push(plain || area > 0.999 * width * height ? { ...base, shape: s.deg ? "rotated_rect" : "rect", ...put(c), width: r3(width), height: r3(height), ...(s.deg && { ccw_rotation: s.deg }) } : { ...base, shape: "polygon", points: points.map(put) });
  }
  return out;
}

/** Circuit JSON with these openings in the place of those that tscircuit made by its 70 %. A pad without paste stays without, and an opening that a pattern or the code gives itself stays as it is. */
export function pasteLayer(json) {
  const made = new Map(), pads = new Map(json.filter((e) => e.type === "pcb_smtpad").map((p) => [p.pcb_smtpad_id, p]));
  for (const e of json) if (e.type === "pcb_solder_paste" && pads.has(e.pcb_smtpad_id)) made.set(e.pcb_smtpad_id, [...(made.get(e.pcb_smtpad_id) || []), e]);
  const byDefault = (pad, [o, ...more]) => { if (more.length) return false; const p = padShape(pad), b = o.points ? around(o.points) : { x0: 0, y0: 0, x1: o.width ?? 2 * o.radius, y1: o.height ?? 2 * o.radius }; return [(b.x1 - b.x0) / p.w, (b.y1 - b.y0) / p.h].every((k) => Math.abs(k - 0.7) < 0.01); };
  const mates = (pad) => [...pads.values()].filter((p) => p === pad || (pad.pcb_component_id && p.pcb_component_id === pad.pcb_component_id));
  return json.flatMap((e) => { const pad = e.type === "pcb_solder_paste" && pads.get(e.pcb_smtpad_id); return pad && byDefault(pad, made.get(e.pcb_smtpad_id)) ? openings(pad, mates(pad)) : [e]; });
}
