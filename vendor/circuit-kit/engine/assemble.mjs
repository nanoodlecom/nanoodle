// The case with its board inside, as one GLB.
import { boardSolids } from "./case-kit.mjs";
import { glb } from "./case-mesh.mjs";
import { concat, fromUtf8, glbFile } from "./bytes.mjs";

function readGlb(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 28 || v.getUint32(0, true) !== 0x46546c67) return null;
  const length = v.getUint32(12, true), at = 20 + length;
  return { json: JSON.parse(fromUtf8(b.subarray(20, at))), bin: b.length > at + 8 ? b.subarray(at + 8, at + 8 + v.getUint32(at, true)) : new Uint8Array(0) };
}
function writeGlb(json, bin) {
  json.buffers = [{ byteLength: Math.ceil(bin.length / 4) * 4 }];
  return glbFile(json, bin);
}

/** How large a GLB is, from the corners that its accessors state. Turns are left out: a board file from this kit has none. */
function sizeOf({ json }) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const visit = (index, at, by) => {
    const n = json.nodes[index], t = (n.translation || [0, 0, 0]).map((v, k) => at[k] + v * by[k]), s = (n.scale || [1, 1, 1]).map((v, k) => v * by[k]);
    for (const p of json.meshes?.[n.mesh]?.primitives || []) { const a = json.accessors[p.attributes.POSITION]; for (let k = 0; k < 3; k++) for (const v of [a.min?.[k], a.max?.[k]]) if (Number.isFinite(v)) { lo[k] = Math.min(lo[k], t[k] + v * s[k]); hi[k] = Math.max(hi[k], t[k] + v * s[k]); } }
    for (const c of n.children || []) visit(c, t, s);
  };
  for (const n of json.scenes?.[json.scene || 0]?.nodes || []) visit(n, [0, 0, 0], [1, 1, 1]);
  return hi.map((v, k) => v - lo[k]);
}

/** Put the scene of `add` into the case node of `to`, which has millimetres with z up. Every index in it moves up by what `to` already has. */
function merge(to, add, node) {
  const a = to.json, b = structuredClone(add.json), up = Object.fromEntries(["accessors", "bufferViews", "images", "materials", "meshes", "nodes", "samplers", "textures"].map((k) => [k, (a[k] ||= []).length]));
  const start = Math.ceil(to.bin.length / 4) * 4;
  for (const v of b.bufferViews || []) { v.buffer = 0; v.byteOffset = (v.byteOffset || 0) + start; }
  for (const x of b.accessors || []) if (x.bufferView !== undefined) x.bufferView += up.bufferViews;
  for (const i of b.images || []) if (i.bufferView !== undefined) i.bufferView += up.bufferViews;
  for (const t of b.textures || []) { if (t.source !== undefined) t.source += up.images; if (t.sampler !== undefined) t.sampler += up.samplers; }
  const paint = (o) => { for (const [k, v] of Object.entries(o || {})) if (v && typeof v === "object") { if (/Texture$/.test(k) && Number.isInteger(v.index)) v.index += up.textures; paint(v); } };
  for (const m of b.materials || []) paint(m);
  for (const m of b.meshes || []) for (const p of m.primitives) { for (const k of Object.keys(p.attributes)) p.attributes[k] += up.accessors; if (p.indices !== undefined) p.indices += up.accessors; if (p.material !== undefined) p.material += up.materials; }
  for (const n of b.nodes || []) { if (n.mesh !== undefined) n.mesh += up.meshes; if (n.children) n.children = n.children.map((c) => c + up.nodes); }
  for (const k of Object.keys(up)) { a[k].push(...(b[k] || [])); if (!a[k].length) delete a[k]; }
  const used = [...new Set([...(a.extensionsUsed || []), ...(b.extensionsUsed || [])])]; if (used.length) a.extensionsUsed = used;
  a.nodes.push({ ...node, children: (b.scenes[b.scene || 0].nodes || []).map((n) => n + up.nodes) });
  a.nodes[0].children.push(a.nodes.length - 1);
  return { json: a, bin: concat([to.bin, new Uint8Array(start - to.bin.length), add.bin]) };
}

const NOT_THIS_BOARD = "The wired 3D model is not this board, so the board is drawn as plain blocks.";

/** mesh: the GLB of the board as the Circuit step drew it. Without it, or with something else, the board is drawn as plain blocks. byHand: the names of what is plugged into it. */
export async function assemble(made, { mesh, byHand, host }) {
  // The case is paid for by now. A file that is broken inside only costs the drawing of its board.
  try { return await draw(made, { mesh, byHand, host }); } catch (e) { if (!mesh) throw e; return { ...(await draw(made, { byHand, host })), note: NOT_THIS_BOARD }; }
}

async function draw({ parts, board, boardAt, boardExplode = [0, 0, 0], order }, { mesh, byHand = [], host }) {
  let drawn = null, note = "";
  if (mesh) {
    try {
      drawn = readGlb(mesh);
      const [x, , z] = sizeOf(drawn), near = (a, b) => Math.abs(a - b) < 20; // parts may stand over the edge
      if (!(near(x, board.width) && near(z, board.height))) drawn = null;
    } catch { drawn = null; }
    if (!drawn) note = NOT_THIS_BOARD;
  }
  const M = await host.geometry();
  const { plate, on } = boardSolids(M, board), block = (name, solid, color) => { const g = solid.translate(boardAt).getMesh(); return { name, color, opacity: 1, explode: boardExplode, bought: true, pos: g.vertProperties, tri: g.triVerts }; };
  const all = parts.map((p) => ({ ...p, bought: !p.printed, pos: p.positions, tri: p.indices }));
  if (!drawn) all.push(block("board", plate, "#1f6b45"));
  // What is plugged in by hand is not in the drawing of the board.
  on.forEach((t) => { if (!drawn || byHand.includes(t.ref)) all.push(block(t.ref, t.solid, "#30343a")); });
  const out = glb(all, { boardAt, thickness: board.thickness, extras: { ...(order && { order }), boardExplode } });
  if (!drawn) return { glb: out, note };
  const to = readGlb(out), [x, y, z] = boardAt;
  const { json, bin } = merge(to, drawn, { name: "board", rotation: to.json.nodes[0].rotation, translation: [x, y, z - board.thickness / 2], extras: { explode: boardExplode, printed: false } });
  return { glb: writeGlb(json, bin), note };
}
