// Runs case code in a worker inside a locked frame that has the kit and nothing else: no files, no network.
// Only numbers and names come back, and they are checked again outside. Bundled by scripts/build.mjs into web/case-page.js.
import { makeKit } from "../case-kit.mjs";
import { geometry } from "../geometry.mjs";
import { toBase64 } from "../bytes.mjs";
import { fileBytes, refusedSoFar, serve } from "./serve.mjs";

const freeze = (o) => { if (o && typeof o === "object") { Object.values(o).forEach(freeze); Object.freeze(o); } return o; };
const where = (e) => { const m = /case\.js:(\d+)(?::(\d+))?/.exec(e && e.stack || ""); return m ? " (case.js line " + m[1] + ")" : ""; };
const run = async (code, board) => {
  const m = await geometry(await fileBytes("manifold.wasm"));
  let seed = 7; Math.random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; // the same code gives the same case
  const logs = [], say = (...a) => { if (logs.length < 30) logs.push(a.map((x) => typeof x === "string" ? x : JSON.stringify(x)).join(" ").slice(0, 300)); };
  const made = makeKit(m, freeze(board));
  const fail = (e, stage) => ({ stage, logs, error: String(e && e.message || e).slice(0, 1500) + where(e) });
  let out;
  try {
    const module = { exports: {} };
    (0, eval)("(function(module,exports,console){" + code + "\n})\n//# sourceURL=case.js")(module, module.exports, { log: say, warn: say, error: say, info: say });
    const fn = typeof module.exports === "function" ? module.exports : module.exports.default || module.exports.build;
    if (typeof fn !== "function") return { stage: "shape", logs, error: "the code must set module.exports = function (kit, board) { ... return { parts: [...] } }" };
    out = await fn(made.kit, board);
  } catch (e) { return fail(e, "run"); }
  if (!out || !Array.isArray(out.parts) || !out.parts.length) return { stage: "shape", logs, error: "the function must return { parts: [ ... ] } with at least one part" };
  if (out.boardAt) { try { made.kit.boardAt = out.boardAt; } catch (e) { return fail(e, "run"); } }
  const plain = (v) => { try { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); } catch { return null; } };
  const parts = [];
  for (const [i, p] of out.parts.entries()) {
    const label = "parts[" + i + "]" + (p && p.name ? " (" + p.name + ")" : "");
    if (!p || typeof p !== "object") return { stage: "shape", logs, error: label + " is not an object" };
    let s = p.solid;
    try {
      if (Array.isArray(s)) s = made.kit.union(s);
      if (!(s instanceof m.Manifold)) return { stage: "shape", logs, error: label + ".solid is not a solid made by the kit" };
      if (s.status() !== "NoError") return { stage: "shape", logs, error: label + ".solid is broken: " + s.status() };
      if (s.isEmpty()) return { stage: "shape", logs, error: label + ".solid is empty: everything was cut away" };
      const { solid, ...rest } = p, g = s.getMesh(), n = g.vertProperties.length / g.numProp;
      let pos = g.vertProperties; if (g.numProp > 3) { pos = new Float32Array(n * 3); for (let k = 0; k < n; k++) for (let c = 0; c < 3; c++) pos[k * 3 + c] = g.vertProperties[k * g.numProp + c]; }
      const tri = new Uint32Array(g.triVerts);
      if (g.mergeFromVert && g.mergeFromVert.length) { const to = new Map(); g.mergeFromVert.forEach((f, k) => to.set(f, g.mergeToVert[k])); for (let k = 0; k < tri.length; k++) { let v = tri[k]; while (to.has(v)) v = to.get(v); tri[k] = v; } }
      parts.push({ ...plain(rest), pos: toBase64(pos), tri: toBase64(tri) });
    } catch (e) { return fail(Error(label + ".solid: " + (e && e.message || e)), "shape"); }
  }
  return { stage: "done", logs, parts, boardAt: made.boardAt(), onPurpose: plain(out.onPurpose), lights: plain(out.lights) };
};
const runCase = (code, board) => run(code, board).catch((e) => ({ stage: "run", logs: [], error: String(e && e.message || e).slice(0, 1500) })).then((r) => ({ ...r, refused: refusedSoFar() }));
serve({ runCase });
