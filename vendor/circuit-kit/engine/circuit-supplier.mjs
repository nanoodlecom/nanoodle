// The supplier's own drawings (JLCEDA/EasyEDA), for a part of which the kit has none. Only the Node edition asks for them, on the computer of the person who
// runs it, and none of them is in this kit: their notice speaks of use in JLCEDA and EasyEDA. The browser edition does not have this file in it.
import { around, join } from "./circuit-geometry.mjs";

const SOURCE = "https://easyeda.com", MODELS = "https://modules.easyeda.com", DAY = 864e5;

/** The supplier's record of one part, symbol and footprint, or null when it has none. ask: a question that is kept and goes out one after the other. */
export async function recordOf(c, { ask }) {
  const { body } = await ask(`${SOURCE}/api/products/${encodeURIComponent(c)}/components?version=6.5.46`, 60 * DAY, { shy: true });
  const r = body?.result;
  return body?.success && r?.packageDetail?.dataStr?.shape ? r : null;
}

/** What goes along with the files of a board on which such parts are. parts: their C numbers. */
export const creditOf = (parts) => `The drawings of ${parts.join(", ")} (pads, pin names, 3D body) came from the JLCEDA/EasyEDA Official Library, https://lceda.cn/ and https://easyeda.com, and the rights to them are there. The drawings of all other parts are our own or open ones.`;

/** The record as the checks use it, or null when it has no pads. The same form as our own drawings have: circuit-drawings.mjs. */
export async function drawingOf(record, { store, online, fetch, body: wanted }) {
  const d = readSupplierFootprint(record); if (!d.pads.length) return null;
  let body = null; if (wanted) try { body = await supplierModel(record, d.pads, (id) => modelText(id, { store, online, fetch })); } catch { /* then its name says how large it is */ }
  return { ...d, supplier: true, joined: readSwitchContacts(record), arrows: [3, 12].map((layer) => arrowsIn(record, layer)), body: body && body.tall > 0.1 ? body : sizeFromName(record) }; // the lettering, else the notes in the drawing
}

/** A 3D model of the supplier as OBJ text. */
async function modelText(id, { store, online, fetch }) {
  const kept = await store.get("models", id).catch(() => null);
  if (kept) return kept;
  if (!online) throw Error("offline");
  const r = await fetch(`${MODELS}/3dmodel/${id}`, { signal: AbortSignal.timeout(12000), redirect: "error" });
  if (!r.ok || Number(r.headers.get("content-length") || 0) > 8e6) throw Error("no model");
  const text = await r.text();
  if (text.length > 8e6) throw Error("model too large");
  await store.set("models", id, text).catch(() => {});
  return text;
}

const MIL10 = 0.254; // EasyEDA draws in units of 10 mil, y downwards

/** Pads and pin names out of an EasyEDA record: { pads: [{ n, x, y, w, h, hole }], pins: { "1": "G" }, package } in mm, y up. */
function readSupplierFootprint(record) {
  const d = record.packageDetail.dataStr;
  const ox = Number(d.head?.x) || 0, oy = Number(d.head?.y) || 0;
  const pads = [];
  for (const s of d.shape) {
    if (typeof s !== "string" || !s.startsWith("PAD~")) continue;
    const f = s.split("~");
    const [x, y, w, h] = f.slice(2, 6).map(Number);
    const turn = ((Number(f[11]) || 0) % 180 + 180) % 180;
    const side = Math.abs(turn - 90) < 1;
    pads.push({ n: String(f[8] ?? "").trim(), x: (x - ox) * MIL10, y: -(y - oy) * MIL10, w: (side ? h : w) * MIL10, h: (side ? w : h) * MIL10, hole: (Number(f[9]) || 0) * 2 * MIL10 });
  }
  const pins = {};
  for (const s of record.dataStr?.shape || []) {
    if (typeof s !== "string" || !s.startsWith("P~")) continue;
    const seg = s.split("^^").map((x) => x.split("~"));
    const name = seg[3]?.[4], num = seg[4]?.[4];
    if (num) pins[num.trim()] = (name || "").trim();
  }
  return { pads, pins, package: d.head?.c_para?.package || record.packageDetail.title || "" };
}

/** Pins that a switch joins inside, read from the lines of the supplier's symbol. → [["1","2"],["3","4"]] or null when the drawing does not say. */
function readSwitchContacts(record) {
  const nodes = [], pins = [];
  const near = (a, b) => Math.abs(a[0] - b[0]) < 0.6 && Math.abs(a[1] - b[1]) < 0.6;
  for (const s of record.dataStr?.shape || []) {
    if (typeof s !== "string") continue;
    if (s.startsWith("PL~")) { const v = s.split("~")[1].trim().split(/[\s,]+/).map(Number), pts = []; for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]); nodes.push(pts); }
    if (s.startsWith("P~")) {
      const seg = s.split("^^"), num = seg[4]?.split("~")[4], m = /M\s*([-\d.]+)[ ,]+([-\d.]+)\s*([hvHV])\s*([-\d.]+)/.exec(seg[2] || "");
      if (!num || !m) return null;
      const x = Number(m[1]), y = Number(m[2]), d = Number(m[4]);
      pins.push({ num, pts: [[x, y], m[3] === "h" ? [x + d, y] : m[3] === "H" ? [d, y] : m[3] === "v" ? [x, y + d] : [x, d]] });
    }
  }
  if (pins.length < 3) return null;
  const groups = pins.map((p) => ({ nums: [p.num], pts: [...p.pts] }));
  for (const line of nodes) {
    const touched = groups.filter((g) => line.some((q) => g.pts.some((r) => near(q, r))));
    if (!touched.length) continue;
    const [first, ...rest] = touched;
    first.pts.push(...line);
    for (const g of rest) { first.nums.push(...g.nums); first.pts.push(...g.pts); groups.splice(groups.indexOf(g), 1); }
  }
  return groups.length > 1 && groups.length < pins.length ? groups.map((g) => g.nums.sort()) : null;
}

/** Triangles and arrows on one layer of the supplier's drawing: where they lie and where they point. */
function arrowsIn(record, layer) {
  const d = record.packageDetail.dataStr, ox = Number(d.head?.x) || 0, oy = Number(d.head?.y) || 0, out = [];
  for (const s of d.shape) {
    if (typeof s !== "string" || !s.startsWith(`SOLIDREGION~${layer}~`)) continue;
    const p = [...s.split("~")[3].matchAll(/(-?[\d.]+)[ ,]+(-?[\d.]+)/g)].map((m) => ({ x: (Number(m[1]) - ox) * MIL10, y: -(Number(m[2]) - oy) * MIL10 }));
    if (p.length !== 3 && p.length !== 7) continue;
    const b = around(p), on = (k) => p.filter((q) => Math.abs(q[k[0]] - b[k]) < 0.05);
    // the tip stands alone on its side, half way across, and two corners lie on the side behind it
    const tip = [["x0", "x1", -1, 0], ["x1", "x0", 1, 0], ["y0", "y1", 0, -1], ["y1", "y0", 0, 1]].find(([k, back]) => { const o = k[0] === "x" ? "y" : "x"; return on(k).length === 1 && on(back).length === 2 && Math.abs(on(k)[0][o] - (b[`${o}0`] + b[`${o}1`]) / 2) < 0.1; });
    if (tip) out.push({ to: [tip[2], tip[3]], x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
  }
  return out;
}

/** How large a 3D model is: [[lowest, highest] in x, y and z], or null when there is nothing in it. */
function sizeOfModel(text) {
  const b = [[Infinity, -Infinity], [Infinity, -Infinity], [Infinity, -Infinity]];
  for (const m of text.matchAll(/^v\s+(\S+)\s+(\S+)\s+(\S+)/gm)) for (let k = 0; k < 3; k++) { const n = Number(m[k + 1]); b[k][0] = Math.min(b[k][0], n); b[k][1] = Math.max(b[k][1], n); }
  return Number.isFinite(b[0][0]) ? b : null;
}
/** What the supplier's drawing says of its 3D model. → { uuid, c_rotation, c_origin } or null */
function modelOf(record) {
  for (const s of record?.packageDetail?.dataStr?.shape || []) {
    if (typeof s !== "string" || !s.startsWith("SVGNODE~")) continue;
    let a; try { a = JSON.parse(s.slice(8)).attrs; } catch { continue; }
    if (/^[0-9a-f]{32}$/.test(a?.uuid)) return a;
  }
  return null;
}
/** The supplier's 3D model and how it lies on the supplier's drawing: { text, middle, at, turn, w, h, tall, below }, all in mm. Height 0 is the top of the board. */
async function supplierModel(record, pads, textOf) {
  const d = record?.packageDetail?.dataStr, a = modelOf(record);
  if (a) {
    const text = await textOf(a.uuid), b = sizeOfModel(text); if (!b) return null;
    const turned = Number(String(a.c_rotation || "0,0,0").split(",")[2]) || 0, [ox, oy] = String(a.c_origin || "").split(",").map(Number), side = Math.abs(turned % 180) === 90;
    const size = { w: b[0][1] - b[0][0], h: b[1][1] - b[1][0] };
    const w = side ? size.h : size.w, h = side ? size.w : size.h;
    // The place written in the drawing is wrong for some parts. It counts when the body then covers every pad; otherwise the body goes in the middle of the pads.
    let at = Number.isFinite(ox) && Number.isFinite(oy) ? { x: (ox - Number(d.head?.x || 0)) * MIL10, y: -(oy - Number(d.head?.y || 0)) * MIL10 } : null;
    if (pads.length && !(at && pads.every((p) => Math.abs(p.x - at.x) < w / 2 + 0.6 && Math.abs(p.y - at.y) < h / 2 + 0.6))) {
      const q = join(pads.map((p) => ({ x0: p.x - p.w / 2, x1: p.x + p.w / 2, y0: p.y - p.h / 2, y1: p.y + p.h / 2 })));
      at = { x: (q.x0 + q.x1) / 2, y: (q.y0 + q.y1) / 2 };
    }
    return {
      text, middle: { x: (b[0][0] + b[0][1]) / 2, y: (b[1][0] + b[1][1]) / 2 }, turn: turned,
      at: at || { x: 0, y: 0 },
      w, h, tall: b[2][1], below: Math.max(0, -b[2][0]),
    };
  }
  return null;
}
/** Body size out of the supplier's package name, such as LED-SMD_4P-L5.0-W5.0-TL or ..-H1.6. */
function sizeFromName(record) {
  const name = String(record?.packageDetail?.title || record?.dataStr?.head?.c_para?.package || ""), n = (k) => Number(new RegExp(`[-_]${k}(\\d+(?:\\.\\d+)?)`).exec(name)?.[1]) || 0;
  return n("L") && n("W") ? { w: n("L"), h: n("W"), tall: n("H") || 1.6, guess: true } : null;
}
