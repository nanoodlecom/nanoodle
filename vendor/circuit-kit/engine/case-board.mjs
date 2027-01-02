// The board as the case needs it: one plain object with every field filled in, and the places where a plug goes in.
// Board frame: mm, origin = board centre on the top face, x right, y up as seen from above, z up.

const USB = /\busb|type-?c\b/i;
const SOCKET = /\b(type-?c|jack|barrel|dc power|receptacle|socket|hdmi|jst|screw terminal|terminal block|connectors?|qwiic|stemma)\b/i;
const MODULE = /\b(xiao|pico|qt ?py|feather|itsybitsy|trinkey|pro ?micro|super ?mini|dev ?(board|kit|module)|nodemcu|wemos|lolin|arduino|teensy|stamp)\b/i;
const UPRIGHT = /\b(pin ?headers?|sockets? for pins|pin ?row|pinrow\d*|female header|test ?point|vertical)\b/i;
const SIDES = { "+x": [1, 0], "-x": [-1, 0], "+y": [0, 1], "-y": [0, -1], right: [1, 0], left: [-1, 0], top: [0, 1], bottom: [0, -1], up: [0, 1], down: [0, -1] };
export const PLUG = { w: 12, h: 7, long: 25 };

const n = (v, d) => (Number.isFinite(+v) && v !== null && v !== "" ? +v : d);

/** Distance from (x, y) to the outline along a direction, Infinity when the ray never meets it. */
function toEdge(outline, x, y, [dx, dy]) {
  let best = -Infinity;
  for (let i = 0; i < outline.length; i++) {
    const [ax, ay] = outline[i], [bx, by] = outline[(i + 1) % outline.length];
    const ex = bx - ax, ey = by - ay, det = ex * dy - ey * dx;
    if (Math.abs(det) < 1e-9) continue;
    const t = (ex * (ay - y) - ey * (ax - x)) / det, s = (dx * (ay - y) - dy * (ax - x)) / det;
    if (s >= -1e-6 && s <= 1 + 1e-6 && t > best) best = t;
  }
  return best === -Infinity ? Infinity : best;
}

/** Where a component lies: its w x h, turned by rotation, as a box along x, y and z. */
function boxOf(c, thickness) {
  const a = (c.rotation * Math.PI) / 180, p = Math.abs(Math.cos(a)), q = Math.abs(Math.sin(a)), r = (v) => +v.toFixed(3) + 0;
  const x = (c.w * p + c.h * q) / 2, y = (c.w * q + c.h * p) / 2, z = c.side === "top" ? [0, c.tall] : [-thickness - c.tall, -thickness];
  return { min: [r(c.x - x), r(c.y - y), r(z[0])], max: [r(c.x + x), r(c.y + y), r(z[1])] };
}

/** board as in BRIEF.md, parts = the circuit's list of parts (optional, only its words are used). */
export function normalBoard(board, parts = []) {
  if (!board || typeof board !== "object") throw Error("buildCase needs a board: { width, height, thickness, outline, holes, components }");
  const notes = [];
  const raw = Array.isArray(board.outline) && board.outline.length > 2 ? board.outline.map((p) => (Array.isArray(p) ? [+p[0], +p[1]] : [+p.x, +p.y])) : null;
  const width = n(board.width, raw ? Math.max(...raw.map((p) => p[0])) - Math.min(...raw.map((p) => p[0])) : NaN);
  const height = n(board.height, raw ? Math.max(...raw.map((p) => p[1])) - Math.min(...raw.map((p) => p[1])) : NaN);
  if (!(width > 0 && height > 0)) throw Error("the board has no width and height");
  const outline = raw || [[-width / 2, -height / 2], [width / 2, -height / 2], [width / 2, height / 2], [-width / 2, height / 2]];
  const area = outline.reduce((a, p, i) => { const q = outline[(i + 1) % outline.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
  if (area < 0) outline.reverse();
  const thickness = n(board.thickness, 1.6);
  const join = (...a) => a.filter((s) => typeof s === "string" && s).join(" "), of = (ref) => parts.find((p) => p?.ref === ref) || {}, words = new Map();
  const small = (board.holes || []).filter((h) => n(h.d, 0) < 1.8).length;
  if (small) notes.push(`${small} board hole${small > 1 ? "s" : ""} narrower than 1.8 mm left out: too small for a screw`);
  const holes = (board.holes || []).filter((h) => n(h.d, 0) >= 1.8).map((h) => ({ x: +h.x, y: +h.y, d: +h.d }));
  const components = (board.components || []).map((c) => {
    let tall = n(c.tall, NaN);
    if (!(tall > 0)) { tall = 3; notes.push(`height of ${c.ref} unknown, 3 mm assumed`); }
    const p = of(c.ref), about = join(c.what, p.what, p.value, p.mfr, p.package, p.description); // the long text is only read here
    words.set(c.ref, about);
    const legs = /\b(through.?hole|tht|plugin|dip-?\d+|pin ?headers?|sockets? for pins)\b/i.test(about) && !(c.pluggedInto || []).length ? 2 : 0; // pins and solder on the far side
    const out = {
      ref: String(c.ref), what: join(c.what || p.what, p.value), x: n(c.x, 0), y: n(c.y, 0), rotation: n(c.rotation, 0),
      side: c.side === "bottom" ? "bottom" : "top", w: Math.max(0.1, n(c.w, 1)), h: Math.max(0.1, n(c.h, 1)), tall, under: Math.max(0, n(c.under, legs)),
    };
    out.box = boxOf(out, thickness);
    for (const k of ["faces", "connector", "plugEnd"]) if (c[k] !== undefined) out[k] = c[k];
    return out;
  });
  const plugs = [], taken = new Set((board.components || []).flatMap((c) => c.pluggedInto || [])); // a socket with a module in it takes no cable
  for (const c of components) {
    const text = words.get(c.ref), module = MODULE.test(text), named = /^(J|USB|CN|CONN|X|P)\d*$/i.test(c.ref);
    const wanted = c.connector ?? (c.faces != null || module || (!UPRIGHT.test(text) && (named || SOCKET.test(text))));
    if (!wanted || taken.has(c.ref) || c.faces === "up" || c.faces === false) continue;
    let faces = Array.isArray(c.faces) ? c.faces : SIDES[c.faces];
    const [lx, ly] = [0, 1].map((k) => c.box.max[k] - c.box.min[k]); // as it lies
    const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].map((d) => ({ d, gap: toEdge(outline, c.x, c.y, d) - (d[0] ? lx : ly) / 2 }));
    const gapOf = (f) => sides.find((q) => q.d[0] === Math.sign(f[0]) && q.d[1] === Math.sign(f[1]))?.gap ?? 0;
    const near = [...sides].sort((a, b) => a.gap - b.gap)[0];
    if (!faces && module) { // drawn with its USB end up, then turned with the part; a module at the edge has that end at the edge
      const a = (c.rotation * Math.PI) / 180, f = [Math.round(-Math.sin(a)), Math.round(Math.cos(a))];
      faces = Math.abs(f[0]) + Math.abs(f[1]) === 1 && !(!c.plugEnd && gapOf(f) > 2 && gapOf([-f[0], -f[1]]) <= 2) ? f : near.d;
    }
    if (!faces) { if (!(near.gap <= 2)) continue; faces = near.d; } // stands in the middle of the board: its cable goes up
    const gap = gapOf(faces), mid = module || USB.test(text) ? c.tall - Math.min(c.tall, 3.2) / 2 : c.tall / 2;
    const z = c.side === "top" ? mid : -thickness - mid, low = z - PLUG.h / 2 < 0 && z + PLUG.h / 2 > -thickness; // would the plug meet the board's edge?
    const along = (faces[0] ? lx : ly) / 2 + (low ? Math.max(0, gap) : 0);
    plugs.push({
      ref: c.ref, usb: module || USB.test(text) || /^USB/i.test(c.ref), faces: [Math.sign(faces[0]) + 0, Math.sign(faces[1]) + 0],
      x: +(c.x + faces[0] * along).toFixed(4), y: +(c.y + faces[1] * along).toFixed(4), z: +z.toFixed(4),
    });
    if (low && gap > 0.8) notes.push(`the mouth of ${c.ref} sits ${gap.toFixed(1)} mm inside the board's edge, a plug may stop at the edge before it is fully in`);
  }
  return { width, height, thickness, outline, holes, components, plugs, notes };
}
