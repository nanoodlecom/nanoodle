// Printable parts around a circuit board, from code that a model wrote.
import { normalBoard } from "./case-board.mjs";
import { boardSolids } from "./case-kit.mjs";
import { runCase } from "./case-run.mjs";
import { checkCase, LIMITS } from "./case-checks.mjs";
import { stl, glb, bounds } from "./case-mesh.mjs";
import { faultsInCase } from "./syntax.mjs";
import { fromBase64 } from "./bytes.mjs";

const KNOWN = ["name", "solid", "color", "opacity", "print", "explode", "snap", "pieces", "bought"];
const MOST = 400_000; // triangles in one part

/** Where the code cannot even be read, say so with the line. Reading does not run it. */
function parses(code) {
  if (/^\s*(export\s|import\s)/m.test(code) && !/module\.exports/.test(code)) return "no import or export here: set module.exports = function (kit, board) { ... }";
  const [e] = faultsInCase(code);
  return e ? `${e.text}${e.line ? ` (case.js line ${e.line}: ${e.near})` : ""}` : null;
}

/** What came back from the page is only trusted after this. */
function readParts(list) {
  const wrong = [], parts = [], names = new Set(), turn = (v) => Array.isArray(v) && v.length === 3 && v.every((c) => typeof c === "number" && Number.isFinite(c) && Math.abs(c) < 1e4);
  if (!Array.isArray(list) || list.length > 40) return { wrong: ["parts must be a list of at most 40"], parts };
  for (const [i, p] of list.entries()) {
    const at = `parts[${i}]`, name = typeof p?.name === "string" ? p.name.trim() : "";
    if (!/^[A-Za-z0-9][\w .-]{0,39}$/.test(name)) { wrong.push(`${at}.name must be 1 to 40 letters, digits, spaces or dashes`); continue; }
    const file = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (names.has(file) || file === "case" || file === "board") wrong.push(`the name "${name}" is ${names.has(file) ? "used twice" : "taken by the engine"}`);
    names.add(file);
    const extra = Object.keys(p).filter((k) => !KNOWN.includes(k) && k !== "pos" && k !== "tri");
    if (extra.length) wrong.push(`"${name}" has ${extra.map((k) => `"${k.slice(0, 30)}"`).join(", ")}, which means nothing here. A part has ${KNOWN.join(", ")}`);
    if (!/^#[0-9a-f]{6}$/i.test(p.color || "")) wrong.push(`"${name}" needs color: "#rrggbb"`);
    if (p.opacity !== undefined && !(typeof p.opacity === "number" && p.opacity > 0 && p.opacity <= 1)) wrong.push(`the opacity of "${name}" must be more than 0 and at most 1`);
    if (!turn(p.explode)) wrong.push(`"${name}" needs explode: [x, y, z], how far it moves when the case is taken apart, [0, 0, 0] for the one part that stays`);
    if (!p.bought && !turn(p.print?.rotate)) wrong.push(`"${name}" needs print: { rotate: [x, y, z] }, the turn in degrees from its place in the case to how it lies on the print bed, [0, 0, 0] for none`);
    if (p.pieces !== undefined && !(Number.isInteger(p.pieces) && p.pieces > 0)) wrong.push(`pieces of "${name}" must be a whole number`);
    const snap = p.snap === true ? 0.35 : p.snap || 0;
    if (!(typeof snap === "number" && snap >= 0 && snap <= LIMITS.snap)) wrong.push(`snap of "${name}" is how far plastic must give in mm, at most ${LIMITS.snap}`);
    let pos, tri;
    try { const raw = (s, T) => { const b = fromBase64(String(s)); return new T(b.buffer, 0, Math.floor(b.length / 4)); }; pos = raw(p.pos, Float32Array); tri = raw(p.tri, Uint32Array); } catch { wrong.push(`the shape of "${name}" did not arrive`); continue; }
    if (tri.length > 3 * MOST) { wrong.push(`"${name}" has ${tri.length / 3} triangles, at most ${MOST} can be checked. Use a larger detail in kit.warp, or fewer small pieces`); continue; }
    if (!tri.length || pos.length % 3 || tri.length % 3 || tri.some((v) => v >= pos.length / 3) || pos.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e4)) { wrong.push(`the shape of "${name}" is not a mesh`); continue; }
    parts.push({ name, file, color: String(p.color).toLowerCase(), opacity: p.opacity ?? 1, explode: turn(p.explode) ? p.explode : [0, 0, 0], print: { rotate: turn(p.print?.rotate) ? p.print.rotate : [0, 0, 0], supports: p.print?.supports === true }, snap, pieces: p.pieces || 1, bought: p.bought === true, pos, tri });
  }
  return { wrong, parts };
}

/** Build printable parts around a board. See CONTRACT-case.md for what the code may do.
 *  parts (optional): the circuit's list of parts; its words help to tell which component takes a plug. */
export async function buildCase(code, { board: raw, parts: circuitParts, host, timeoutMs }) {
  const t0 = performance.now(), times = {}, board = normalBoard(raw, circuitParts), M = await host.geometry(), lap = (k) => { times[k] = Math.round(performance.now() - t0); };
  const stop = (why, logs = []) => finish({ ok: false, checks: { runs: { ok: false, why } }, parts: [], boardAt: [0, 0, 0], files: {} }, logs, [], []);
  const finish = (r, logs, facts, notes) => {
    r.report = report(r, facts, notes, logs); r.times = times; r.board = board; lap("all");
    return r;
  };
  if (typeof code !== "string" || !code.trim()) return stop("there is no code");
  const syntax = parses(code);
  if (syntax) return stop(syntax);
  const ran = await runCase(host, code, board, { timeoutMs }); lap("run");
  const logs = (Array.isArray(ran.logs) ? ran.logs : []).slice(0, 30).map((l) => String(l).slice(0, 300));
  if (ran.refused?.length) logs.push(`refused: the code asked for ${ran.refused.length} address${ran.refused.length > 1 ? "es" : ""}, case code can reach nothing`);
  if (ran.stage !== "done") return stop(String(ran.error).slice(0, 1700), logs);
  const { wrong, parts } = readParts(ran.parts), boardAt = Array.isArray(ran.boardAt) && ran.boardAt.length === 3 && ran.boardAt.every(Number.isFinite) ? ran.boardAt : [0, 0, 0];
  if (wrong.length) return stop(wrong.slice(0, 8).join(". ") + ".", logs);
  const onPurpose = ran.onPurpose && typeof ran.onPurpose === "object" ? ran.onPurpose : {};
  const c = checkCase(M, parts, { board, boardAt, onPurpose, lights: ran.lights }); lap("checks");
  const known = new Set([...board.plugs.map((p) => p.ref), ...board.holes.map((_, i) => `hole ${i + 1}`), ...board.components.map((p) => p.ref)]);
  for (const k of Object.keys(onPurpose).slice(0, 20)) if (!known.has(k)) c.notes.push(`onPurpose names "${k.slice(0, 40)}", which is neither a part nor a hole of the board`);
  const checks = { runs: { ok: true, why: `${parts.length} part${parts.length > 1 ? "s" : ""}, board at [${boardAt.join(", ")}]` }, ...c.checks }, ok = Object.values(checks).every((k) => k.ok), files = {};
  for (const p of parts) if (!p.bought && p.lying) files[`${p.file}.stl`] = stl({ pos: p.lying.pos, tri: p.lying.tri }, p.name);
  files["case.glb"] = glb(parts, { boardAt, thickness: board.thickness, extras: c.order ? { order: c.order, boardExplode: c.boardExplode } : {} });
  return finish({
    ok, checks, boardAt, files, whole: [0, 1, 2].map((k) => +(c.whole.max[k] - c.whole.min[k]).toFixed(1)), order: c.order, boardExplode: c.boardExplode, screws: c.screws,
    parts: parts.map((p) => { const b = bounds(p); return {
      name: p.name, color: p.color, opacity: p.opacity, explode: p.explode, size: b.size.map((v) => +v.toFixed(2)), volumeCm3: +((p.volume || 0) / 1000).toFixed(2),
      stl: p.bought ? null : `${p.file}.stl`, printed: !p.bought, print: p.print, printSize: p.printSize?.map((v) => +v.toFixed(2)), overhangMm2: p.overhang === undefined ? undefined : Math.round(p.overhang), thinnestMm: p.thinnest < 50 ? +p.thinnest.toFixed(2) : undefined,
      positions: p.pos, indices: p.tri,
    }; }),
  }, logs, c.facts, [...board.notes, ...c.notes]);
}

function report({ ok, checks, order, boardAt }, facts, notes, logs) {
  const all = Object.entries(checks), of = (state) => all.filter(([, c]) => c.ok === state), bad = of(false), open = of(null), line = ([k, c]) => `${c.ok ? "ok    " : c.ok === null ? "OPEN  " : "FAILED"} ${k}: ${c.why}`;
  return [
    ok ? `CASE: all ${all.length} checks hold. This is geometry on a screen, nothing was printed.` : bad.length ? `CASE: ${bad.length} of ${all.length} checks failed.` : `CASE: nothing failed, but ${open.length} of ${all.length} checks could not be made. This is not a pass.`,
    ...bad.map(line), ...open.map(line), ...of(true).map(line),
    ...(facts.length ? ["", "measured (assembled case, mm, z up):", ...facts.map((f) => "- " + f), `- board top face centre at [${boardAt.join(", ")}]`] : []),
    ...(order?.length > 1 ? [`- put together in this order: ${[...order].reverse().join(", ")}`] : []),
    ...(notes.length ? ["", "notes:", ...notes.map((n) => "- " + n)] : []),
    ...(logs.length ? ["", "console:", ...logs.map((l) => "- " + l)] : []),
  ].join("\n") + "\n";
}

/** Throws when no case can be made around this board, whatever its code says. */
export async function checkBoard(raw, parts, host) {
  const M = await host.geometry(), { plate } = boardSolids(M, normalBoard(raw, parts));
  if (!(plate.volume() > 0)) throw Error("the board has no area");
}

/** The board as case code sees it, for the prompt of the model that writes the code: with the box each component fills and the places for plugs. */
export function describeBoard(board, parts) {
  const { notes, ...b } = normalBoard(board, parts);
  const line = (o) => Object.entries(o).map(([k, v]) => `  ${JSON.stringify(k)}: ${Array.isArray(v) && v.length && typeof v[0] === "object" && !Array.isArray(v[0]) ? `[\n${v.map((q) => "    " + JSON.stringify(q)).join(",\n")}\n  ]` : JSON.stringify(v)}`).join(",\n");
  return `{\n${line(b)}\n}`;
}
