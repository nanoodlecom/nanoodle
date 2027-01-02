// Small 2D helpers shared by the checks and the drawings. All lengths in mm, y up.
export const box = (x, y, w, h) => ({ x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 });
export const grow = (b, d) => ({ x0: b.x0 - d, y0: b.y0 - d, x1: b.x1 + d, y1: b.y1 + d });
export const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
export const overlapArea = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
export const around = (pts) => pts.reduce((b, p) => ({ x0: Math.min(b.x0, p.x), y0: Math.min(b.y0, p.y), x1: Math.max(b.x1, p.x), y1: Math.max(b.y1, p.y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
export const join = (boxes) => around(boxes.flatMap((b) => [{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y1 }]));
export const turn = (p, deg, o = { x: 0, y: 0 }) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), x = p.x - o.x, y = p.y - o.y; return { x: o.x + x * c - y * s, y: o.y + x * s + y * c }; };
export const turnedBox = (x, y, w, h, deg) => around([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const p = turn({ x: (i * w) / 2, y: (j * h) / 2 }, deg || 0); return { x: x + p.x, y: y + p.y }; }));
export const mod360 = (a) => ((Math.round(a * 100) / 100) % 360 + 360) % 360;
export const r3 = (n) => Math.round(n * 1000) / 1000 + 0;

export function inside(poly, p) {
  let odd = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
  }
  return odd;
}
export function edgeDistance(poly, p) {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j], b = poly[i], dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  }
  return best;
}
/** Drops the points of a line that change it by less than eps. */
export function simplify(pts, eps) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const mid = pts.length >> 1; keep[mid] = 1; // a closed line has no base to measure from, so split it once
  const todo = [[0, mid], [mid, pts.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop(), A = pts[a], B = pts[b], L = Math.hypot(B.x - A.x, B.y - A.y);
    let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) { const P = pts[i], d = L < 1e-9 ? Math.hypot(P.x - A.x, P.y - A.y) : Math.abs((B.x - A.x) * (A.y - P.y) - (A.x - P.x) * (B.y - A.y)) / L; if (d > far) { far = d; at = i; } }
    if (far > eps) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** The board edge as points, whether the code gave width and height or an outline. */
export function boardOutline(board) {
  if (board.outline?.length > 2) {
    const o = board.outline.map((p) => ({ x: p.x, y: p.y }));
    while (o.length > 3 && Math.hypot(o[0].x - o.at(-1).x, o[0].y - o.at(-1).y) < 1e-6) o.pop();
    return o;
  }
  const { x, y } = board.center, w = board.width / 2, h = board.height / 2;
  return [{ x: x - w, y: y - h }, { x: x + w, y: y - h }, { x: x + w, y: y + h }, { x: x - w, y: y + h }];
}

/** A pad or plated hole: where its copper is, whatever its shape. */
export function padShape(e) {
  if (e.type === "pcb_smtpad") {
    if (e.shape === "polygon") { const b = around(e.points); return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, w: b.x1 - b.x0, h: b.y1 - b.y0, box: b, points: e.points, side: e.layer }; }
    const w = e.width ?? 2 * e.radius, h = e.height ?? 2 * e.radius, deg = e.ccw_rotation || 0;
    return { x: e.x, y: e.y, w, h, deg, box: turnedBox(e.x, e.y, w, h, deg), round: e.shape === "circle" || /pill/.test(e.shape) ? Math.min(w, h) / 2 : Math.min(e.corner_radius ?? e.rect_border_radius ?? 0, w / 2, h / 2), side: e.layer };
  }
  const rect = /rect_pad/.test(e.shape || "");
  const w = rect ? e.rect_pad_width : e.outer_width ?? e.outer_diameter, h = rect ? e.rect_pad_height : e.outer_height ?? e.outer_diameter;
  const deg = (rect ? e.rect_ccw_rotation : e.ccw_rotation) || 0;
  const hw = e.hole_width ?? e.hole_diameter, hh = e.hole_height ?? e.hole_diameter;
  return { x: e.x, y: e.y, w, h, deg, box: turnedBox(e.x, e.y, w, h, deg), round: rect ? Math.min(e.rect_border_radius || 0, w / 2, h / 2) : Math.min(w, h) / 2, hole: { x: e.x + (e.hole_offset_x || 0), y: e.y + (e.hole_offset_y || 0), w: hw, h: hh, deg: e.hole_ccw_rotation ?? e.ccw_rotation ?? 0 }, side: "both" };
}
export const isPad = (e) => e.type === "pcb_smtpad" || e.type === "pcb_plated_hole";

/** A ring of a copper area as points: corners, some of them followed by an arc ("bulge"). */
export function ringPoints(vertices) {
  const out = [];
  vertices.forEach((v, i) => {
    out.push({ x: v.x, y: v.y });
    if (!v.bulge) return;
    const n = vertices[(i + 1) % vertices.length], a = 4 * Math.atan(v.bulge), d = Math.hypot(n.x - v.x, n.y - v.y);
    if (d < 1e-6) return;
    const r = d / 2 / Math.sin(a / 2), m = { x: (v.x + n.x) / 2, y: (v.y + n.y) / 2 }, k = (r * Math.cos(a / 2)) / d;
    const o = { x: m.x - (n.y - v.y) * k, y: m.y + (n.x - v.x) * k }, s = Math.atan2(v.y - o.y, v.x - o.x), steps = Math.max(2, Math.ceil(Math.abs(a) / 0.3));
    for (let j = 1; j < steps; j++) out.push({ x: o.x + Math.abs(r) * Math.cos(s + (a * j) / steps), y: o.y + Math.abs(r) * Math.sin(s + (a * j) / steps) });
  });
  return out;
}
