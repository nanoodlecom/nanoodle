// What a plug, a socket or a terminal can carry, and the side where its cable goes in.
import { around, box, boardOutline, hit, isPad, join, mod360, padShape, turn } from "./circuit-geometry.mjs";

export const PIN_AMPS = 3; // a 2.54 mm pin or socket

export const isHeader = (c) => c.ftype === "simple_pin_header";
/** A plug, a socket or a terminal, by the letter of its name or by the supplier's words. */
export const isConnector = (c, text = "") => isHeader(c) || /^(J|X|CN|CONN|USB|P)\d*$/i.test(c.ref) || /connector|header|terminal|socket|receptacle|jack/i.test(text);

/** What one pin of a connector carries: { amps, whole }. whole: that is for all its pins together. null when nobody says. */
export function ampsOf(c, i) {
  const text = i?.part?.description || "", said = Number(/(?:^|\s)([\d.]+)A(?=\s|$)/.exec(text)?.[1]) || null;
  if (i?.drawing?.own?.amps) return { amps: i.drawing.own.amps };
  if (isHeader(c)) { const pitch = Number(/_p([\d.]+)/.exec(c.footprint || "")?.[1]) || 2.54; return { amps: pitch < 2.4 ? 1 : Math.min(PIN_AMPS, said || PIN_AMPS) }; }
  return said ? { amps: said, whole: /\b(usb|type-?c|jack)\b/i.test(`${text} ${i.part.mfr}`) } : null;
}

const LYING = /right.?angle|side.?entry|horizontal|弯插|卧贴/i, STANDING = /\b(vertical|top.?entry|straight)\b/i;
/**
 * The side where the cable goes in, in the drawing of the part: [dx, dy], "up", or null when it is not known. Our own drawings say it. In the supplier's:
 * 1. Terminals are printed with one arrow for each pin that points from the wire into the terminal.
 * 2. The body of a lying connector reaches out on the side of its mouth.
 * 3. A lying one that is soldered flat has its row of pins at the back and its two feet at the front.
 */
export function opensTo(i) {
  if (i?.drawing?.own) return i.drawing.opens;
  const pads = i?.drawing?.pads, text = `${i?.part?.description || ""} ${i?.part?.package || ""}`;
  if (!pads?.length) return null;
  const pins = pads.filter((p) => p.hole);
  if (/terminal/i.test(text) && pins.length > 1) for (const arrows of i.drawing.arrows) {
    const [dx, dy] = arrows[0]?.to || [];
    // one beside each pin, all alike, on the outer side of the pins
    if (arrows.length === pins.length && arrows.every((a) => a.to[0] === dx && a.to[1] === dy && pins.some((p) => Math.abs(dx ? p.y - a.y : p.x - a.x) < 0.8 && (p.x - a.x) * dx + (p.y - a.y) * dy > 0.5))) return [-dx + 0, -dy + 0];
  }
  if (!LYING.test(text) || STANDING.test(text)) return null;
  const all = join(pads.map((p) => box(p.x, p.y, p.w, p.h)));
  if (i.body && !i.body.guess) {
    const b = box(i.body.at.x, i.body.at.y, i.body.w, i.body.h), out = [[[1, 0], b.x1 - all.x1, all.x0 - b.x0], [[-1, 0], all.x0 - b.x0, b.x1 - all.x1], [[0, 1], b.y1 - all.y1, all.y0 - b.y0], [[0, -1], all.y0 - b.y0, b.y1 - all.y1]].sort((p, q) => q[1] - p[1])[0];
    if (out[1] - out[2] > 1.5) return out[0];
  }
  const feet = pads.filter((p) => p.w * p.h > 1.3 * Math.min(...pads.map((q) => q.w * q.h))), row = pads.filter((p) => !feet.includes(p));
  if (!/wire.?to.?board/i.test(text) || feet.length !== 2 || row.length < 2 || pads.some((p) => p.hole)) return null;
  const up = row.every((p) => Math.abs(p.y - row[0].y) < 0.1) ? row[0].y - feet[0].y : 0, right = row.every((p) => Math.abs(p.x - row[0].x) < 0.1) ? row[0].x - feet[0].x : 0;
  return Math.abs(up) > 1 ? [0, -Math.sign(up)] : Math.abs(right) > 1 ? [-Math.sign(right), 0] : null;
}

/** Where the mouth of a connector lies on the board: { dir, x, y, wide, from: how far from the part's place }, or null when it is not known. */
export function mouthOf(json, c, i) {
  const way = opensTo(i);
  if (!Array.isArray(way) || !c.pcb || c.pcb.layer === "bottom") return null;
  const o = i.overlay?.fits ? i.overlay : null, rot = (o?.turn || 0) + c.pcb.rotation, t = turn({ x: way[0], y: way[1] }, rot), dir = [Math.round(t.x) + 0, Math.round(t.y) + 0];
  if (Math.abs(dir[0]) + Math.abs(dir[1]) !== 1) return null; // set at an angle
  const boxes = json.filter((e) => isPad(e) && e.pcb_component_id === c.pcb.pcb_component_id).map((e) => padShape(e).box);
  if (i.body) { const at = turn(i.body.at || { x: 0, y: 0 }, rot), s = o ? turn(o.shift, c.pcb.rotation) : { x: 0, y: 0 }, flat = mod360(rot) % 180 === 0; boxes.push(box(c.pcb.center.x + s.x + at.x, c.pcb.center.y + s.y + at.y, flat ? i.body.w : i.body.h, flat ? i.body.h : i.body.w)); }
  const b = join(boxes), x = dir[0] ? (dir[0] > 0 ? b.x1 : b.x0) : (b.x0 + b.x1) / 2, y = dir[1] ? (dir[1] > 0 ? b.y1 : b.y0) : (b.y0 + b.y1) / 2;
  const place = c.pcb.footprint_origin || c.pcb.center;
  return { dir, x, y, box: b, wide: dir[0] ? b.y1 - b.y0 : b.x1 - b.x0, from: (x - place.x) * dir[0] + (y - place.y) * dir[1] };
}

/** How far it is from a point to the last edge of the board on a straight way. 0 when the point is outside. */
function toEdge(outline, p, [dx, dy]) {
  let far = 0;
  outline.forEach((a, k) => {
    const b = outline[(k + 1) % outline.length], ex = b.x - a.x, ey = b.y - a.y, det = ex * dy - ey * dx;
    if (Math.abs(det) < 1e-9) return;
    const t = (ex * (a.y - p.y) - ey * (a.x - p.x)) / det, s = (dx * (a.y - p.y) - dy * (a.x - p.x)) / det;
    if (s > -1e-6 && s < 1 + 1e-6 && t > far) far = t;
  });
  return far;
}

const SIDES = { "1,0": "right", "-1,0": "left", "0,1": "top", "0,-1": "bottom" }, EDGE = 3, HAND = 12;
/** Connectors into which no plug and no wire gets, because they open into the board. → { faults, unknown: refs of lying ones whose side is not known } */
export function checkMouths(json, net, info, modules) {
  const faults = [], unknown = [], edge = boardOutline(json.find((e) => e.type === "pcb_board"));
  const room = (c) => { const i = info.get(c), m = i && mouthOf(json, c, i); if (m) return m.box; const b = json.filter((e) => isPad(e) && e.pcb_component_id === c.pcb?.pcb_component_id).map((e) => padShape(e).box); return b.length ? join(b) : null; };
  for (const c of net.comps) {
    const i = info.get(c), text = i?.part?.description || "";
    if (!c.pcb || !isConnector(c, text)) continue;
    const m = i && mouthOf(json, c, i);
    if (!m) { if (i?.part && opensTo(i) === null && (LYING.test(`${text} ${i.part.package}`) || /screw terminal/i.test(text))) unknown.push(c.ref); continue; }
    const gap = toEdge(edge, m, m.dir);
    if (gap <= EDGE) continue;
    const long = Math.min(gap, HAND), way = m.dir[0] ? box(m.x + (m.dir[0] * long) / 2, m.y, long, m.wide - 0.4) : box(m.x, m.y + (m.dir[1] * long) / 2, m.wide - 0.4, long);
    const far = (b) => (m.dir[0] ? (m.dir[0] > 0 ? b.x0 - m.x : m.x - b.x1) : m.dir[1] > 0 ? b.y0 - m.y : m.y - b.y1);
    const stands = [...net.comps.filter((o) => o !== c).map((o) => ({ ref: o.ref, b: room(o) })), ...modules.filter((u) => u.place).map((u) => ({ ref: u.ref, b: u.place.box }))].filter((o) => o.b && hit(o.b, way)).sort((p, q) => far(p.b) - far(q.b));
    if (!stands.length && gap <= HAND) continue;
    const best = [[1, 0], [-1, 0], [0, 1], [0, -1]].map((d) => ({ d, gap: toEdge(edge, c.pcb.center, d) })).sort((p, q) => p.gap - q.gap)[0];
    const angle = mod360(c.pcb.rotation + ((Math.atan2(best.d[1], best.d[0]) - Math.atan2(m.dir[1], m.dir[0])) * 180) / Math.PI);
    const same = angle === mod360(c.pcb.rotation);
    faults.push(`${c.ref} opens to the ${SIDES[m.dir]}, into the board: ${stands.length ? `${stands[0].ref} stands ${Math.max(0, far(stands[0].b)).toFixed(1)} mm in front of it` : `the edge there is ${gap.toFixed(0)} mm away`}, so no plug or wire gets in. ${same ? "Move it until its opening is at that edge" : `Turn it to the nearest edge, the ${SIDES[best.d]} one, with pcbRotation={${angle}}`}. The opening is ${m.from.toFixed(1)} mm from its pcbX, pcbY`);
  }
  return { faults, unknown };
}
