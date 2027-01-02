// One PNG sheet of a case: whole from the front and the side, cut in half, and taken apart.
import { boardSolids } from "./case-kit.mjs";
import { shaded, bounds } from "./case-mesh.mjs";
import { fromBase64, toBase64 } from "./bytes.mjs";

const BOARD = "#1f6b45", THING = "#30343a";

/** parts as buildCase returns them. board, boardAt and boardExplode (also from buildCase) show the board in its place. */
export async function renderViews(host, parts, { board, boardAt = [0, 0, 0], boardExplode, title, width = 1800, height = 1360 } = {}) {
  if (!parts?.length) throw Error("renderViews: there are no parts to draw");
  const M = await host.geometry();
  const items = parts.map((p) => ({ name: p.name, color: p.color, opacity: p.opacity ?? 1, shift: p.explode || [0, 0, 0], pos: p.positions, tri: p.indices, label: true }));
  if (board) {
    const { plate, on } = boardSolids(M, board), mesh = (s) => { const g = s.translate(boardAt).getMesh(); return { pos: g.vertProperties, tri: g.triVerts }; };
    const shift = boardExplode || [0, 0, Math.max(0, ...parts.map((p) => p.explode?.[2] || 0)) / 2];
    items.push({ name: "board", color: BOARD, opacity: 1, shift, label: true, ...mesh(plate) });
    for (const t of on) items.push({ name: t.ref, color: THING, opacity: 1, shift, ...mesh(t.solid) });
  }
  const all = items.map((p) => bounds(p)), lo = [0, 1, 2].map((k) => Math.min(...all.map((b) => b.min[k]))), hi = [0, 1, 2].map((k) => Math.max(...all.map((b) => b.max[k])));
  items.forEach((p, i) => { p.hidden = items.some((o, j) => j !== i && o.opacity === 1 && [0, 1, 2].every((k) => all[j].min[k] <= all[i].min[k] && all[j].max[k] >= all[i].max[k])); });
  // cut through the first connector, so that its opening shows
  const plug = board?.plugs?.[0], cutX = !!(plug && plug.faces[1]), k = cutX ? 0 : 1, at = plug ? (cutX ? plug.x + boardAt[0] : plug.y + boardAt[1]) + 0.01 : (lo[k] + hi[k]) / 2 + 0.01;
  const normal = cutX ? [-1, 0, 0] : [0, 1, 0]; // what is kept lies behind the cut as seen from +x or from -y
  const cut = (p) => {
    const s = new M.Manifold(new M.Mesh({ numProp: 3, vertProperties: p.pos, triVerts: p.tri })).trimByPlane(normal, cutX ? -at : at);
    if (s.isEmpty()) return null;
    const g = s.getMesh(), face = [], rest = [];
    for (let t = 0; t < g.triVerts.length; t += 3) { const v = [...g.triVerts.slice(t, t + 3)]; (v.every((i) => Math.abs(g.vertProperties[3 * i + k] - at) < 2e-3) ? face : rest).push(...v); }
    return [{ pos: g.vertProperties, tri: new Uint32Array(rest) }, { pos: g.vertProperties, tri: new Uint32Array(face) }];
  };
  const pack = (m) => { if (!m || !m.tri.length) return null; const s = shaded(m); return { pos: toBase64(s.pos), nor: toBase64(s.nor), idx: toBase64(s.idx) }; };
  const scene = items.map((p) => { const c = cut(p); return { name: p.name, color: p.color, opacity: p.opacity, shift: p.shift, label: !!p.label, hidden: p.hidden, whole: pack(p), half: pack(c?.[0]), face: pack(c?.[1]) }; });
  const side = plug && (plug.faces[0] || plug.faces[1] > 0) ? (plug.faces[0] ? (plug.faces[0] > 0 ? [90, "+x"] : [-90, "-x"]) : [180, "+y"]) : [90, "+x"];
  const size = hi.map((v, i) => v - lo[i]), s1 = (v) => v.toFixed(1).replace(/\.0$/, "");
  const panels = [
    { title: "From the front", note: `${size.map(s1).join(" x ")} mm`, turn: 28, lift: 20, mode: "whole" },
    { title: `From the side (${side[1]})`, note: "", turn: side[0], lift: 0, mode: "whole" },
    { title: "Cut in half", note: `at ${cutX ? "x" : "y"} = ${s1(at)}, seen from ${cutX ? "+x" : "-y"}`, turn: cutX ? 90 : 0, lift: 9, mode: "half" },
    { title: "Taken apart", note: "", turn: 28, lift: 16, mode: "apart" },
  ];
  const page = await host.page("views");
  try { return fromBase64(await Promise.race([page.call("drawViews", { scene, panels, title: title || "", width, height }), page.lost.then((why) => { throw Error(why); })])); } finally { await page.close(); }
}
