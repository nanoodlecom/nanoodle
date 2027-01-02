// Draws the bare board from Circuit JSON the way it would look on the table: solder mask, gold pads, white lettering.
import { padShape, isPad, boardOutline, around, r3, ringPoints } from "./circuit-geometry.mjs";
import { textStrokes } from "./circuit-silk.mjs";

const MASKS = {
  green: { mask: "#0b5d37", copper: "#16774a", ink: "#f4f6f1" },
  black: { mask: "#1b1d20", copper: "#2b2e33", ink: "#f4f6f1" },
  blue: { mask: "#123f86", copper: "#2156a8", ink: "#f4f6f1" },
  red: { mask: "#9c1f22", copper: "#b93438", ink: "#f4f6f1" },
  white: { mask: "#eceee9", copper: "#dcdfd8", ink: "#24272b" },
  yellow: { mask: "#c79a16", copper: "#d9ae33", ink: "#24272b" },
  purple: { mask: "#4b2a7b", copper: "#603c96", ink: "#f4f6f1" },
};

/** note: a line of text under the board, for a picture that shows less than a finished board. */
export function boardSvg(json, { side = "top", pixelsPerMm = 16, note = null } = {}) {
  const board = json.find((e) => e.type === "pcb_board");
  const edge = boardOutline(board), b = around(edge), pad = 2;
  const c = MASKS[String(board.solder_mask_color || "green").toLowerCase()] || MASKS.green;
  const W = b.x1 - b.x0 + 2 * pad, H = b.y1 - b.y0 + 2 * pad;
  const flip = side === "bottom" ? -1 : 1;
  const X = (x) => r3(flip > 0 ? x - b.x0 + pad : b.x1 - x + pad), Y = (y) => r3(b.y1 - y + pad);
  const path = (pts, close = true) => "M" + pts.map((p) => `${X(p.x)} ${Y(p.y)}`).join("L") + (close ? "Z" : "");
  const on = (layer) => layer === side;
  const shape = (x, y, w, h, deg, round, attrs) => `<rect x="${r3(-w / 2)}" y="${r3(-h / 2)}" width="${r3(w)}" height="${r3(h)}" rx="${r3(round || 0)}" transform="translate(${X(x)} ${Y(y)})${deg ? ` rotate(${r3(-deg * flip)})` : ""}" ${attrs}/>`;

  const copper = [], gold = [], ink = [], holes = [], vias = [];
  for (const e of json) {
    if (e.type === "pcb_trace") {
      let run = [];
      const flush = () => { if (run.length > 1) copper.push(`<path d="${path(run, false)}" stroke-width="${r3(run[0].width)}"/>`); run = []; };
      for (const p of e.route) {
        if (p.route_type !== "wire" || !on(p.layer)) { flush(); continue; }
        if (run.length && run.at(-1).width !== p.width) { const last = run.at(-1); flush(); run = [{ ...last, width: p.width }]; }
        run.push(p);
      }
      flush();
    } else if (e.type === "pcb_copper_pour" && on(e.layer)) {
      if (e.brep_shape) { const ring = (r) => path(ringPoints(r.vertices)); copper.push(`<path d="${ring(e.brep_shape.outer_ring)}${(e.brep_shape.inner_rings || []).map(ring).join("")}" fill="${c.copper}" fill-rule="evenodd" stroke="none"/>`); }
      else if (e.points) copper.push(`<path d="${path(e.points)}" fill="${c.copper}" stroke="none"/>`);
      else if (e.width) copper.push(shape(e.center.x, e.center.y, e.width, e.height, e.rotation || 0, 0, `fill="${c.copper}" stroke="none"`));
    } else if (e.type === "pcb_via") {
      vias.push(`<circle cx="${X(e.x)}" cy="${Y(e.y)}" r="${r3(e.outer_diameter / 2)}" fill="${c.copper}"/><circle cx="${X(e.x)}" cy="${Y(e.y)}" r="${r3(e.hole_diameter / 2)}" fill="#000" fill-opacity=".28"/>`);
    } else if (isPad(e)) {
      const s = padShape(e);
      if (s.side !== "both" && !on(s.side)) continue;
      gold.push(s.points ? `<path d="${path(s.points)}"/>` : shape(s.x, s.y, s.w, s.h, s.deg, s.round, ""));
      if (s.hole) holes.push(shape(s.hole.x, s.hole.y, s.hole.w, s.hole.h, s.hole.deg, Math.min(s.hole.w, s.hole.h) / 2, ""));
    } else if (e.type === "pcb_hole") {
      const w = e.hole_diameter ?? e.hole_width, h = e.hole_diameter ?? e.hole_height;
      holes.push(shape(e.x, e.y, w, h, e.ccw_rotation || 0, Math.min(w, h) / 2, ""));
    } else if (e.type === "pcb_silkscreen_text" && on(e.layer)) {
      const t = textStrokes(e);
      if (t.lines.length) ink.push(`<path d="${t.lines.map(([p, q]) => `M${X(p.x)} ${Y(p.y)}L${X(q.x)} ${Y(q.y)}`).join("")}" stroke-width="${r3(t.width)}"/>`);
    } else if (e.type === "pcb_silkscreen_path" && on(e.layer)) ink.push(`<path d="${path(e.route, false)}" stroke-width="${r3(e.stroke_width || 0.12)}"/>`);
    else if (e.type === "pcb_silkscreen_line" && on(e.layer)) ink.push(`<path d="${path([{ x: e.x1, y: e.y1 }, { x: e.x2, y: e.y2 }], false)}" stroke-width="${r3(e.stroke_width || 0.12)}"/>`);
    else if (e.type === "pcb_silkscreen_circle" && on(e.layer)) ink.push(`<circle cx="${X(e.center.x)}" cy="${Y(e.center.y)}" r="${r3(e.radius)}" stroke-width="${r3(e.stroke_width || 0.12)}"${e.is_filled ? ` fill="${c.ink}"` : ""}/>`);
    else if (e.type === "pcb_silkscreen_rect" && on(e.layer)) ink.push(shape(e.center.x, e.center.y, e.width, e.height, e.ccw_rotation || 0, 0, `stroke-width="${r3(e.stroke_width || 0.12)}"${e.is_filled ? ` fill="${c.ink}"` : ""}`));
  }
  const edgePath = path(edge), tall = note ? Math.max(1.6, Math.min(3, (W - 2 * pad) / (0.55 * note.length))) : 0, below = note ? r3(1.6 * tall) : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r3(W)} ${r3(H + below)}" width="${Math.round(W * pixelsPerMm)}" height="${Math.round((H + below) * pixelsPerMm)}" role="img" aria-label="Circuit board, ${side} side, ${r3(board.width)} by ${r3(board.height)} mm${note ? `. ${note}` : ""}">
<defs><clipPath id="edge-${side}"><path d="${edgePath}"/></clipPath><linearGradient id="gold-${side}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3d98b"/><stop offset=".55" stop-color="#d9b24c"/><stop offset="1" stop-color="#c79a35"/></linearGradient>
<mask id="drill-${side}" maskUnits="userSpaceOnUse" x="0" y="0" width="${r3(W)}" height="${r3(H)}"><rect width="${r3(W)}" height="${r3(H)}" fill="#fff"/><g fill="#000">${holes.join("")}</g></mask></defs>
<g mask="url(#drill-${side})"><path d="${edgePath}" fill="${c.mask}"/>
<g clip-path="url(#edge-${side})"><g fill="none" stroke="${c.copper}" stroke-linecap="round" stroke-linejoin="round">${copper.join("")}</g>
<g>${vias.join("")}</g>
<g fill="none" stroke="${c.ink}" stroke-linecap="round" stroke-linejoin="round">${ink.join("")}</g>
<g fill="url(#gold-${side})" stroke="#8a6a1f" stroke-opacity=".45" stroke-width=".04">${gold.join("")}</g></g>
<path d="${edgePath}" fill="none" stroke="#000" stroke-opacity=".25" stroke-width=".2"/></g>
<g fill="none" stroke="#000" stroke-opacity=".35" stroke-width=".06">${holes.join("")}</g>${note ? `\n<text x="${r3(W / 2)}" y="${r3(H + 0.7 * tall)}" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="600" font-size="${r3(tall)}" fill="#b3261e">${note}</text>` : ""}
</svg>\n`;
}
