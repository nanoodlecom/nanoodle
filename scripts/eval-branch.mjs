#!/usr/bin/env node
/**
 * How good are the branch rows? Every development state, answered by a net and tables that never saw its family.
 *
 *   node scripts/eval-branch.mjs --data DATA --nets NETS [--out NETS/eval.json]
 *
 * DATA comes from bake-branch-data.mjs --states, NETS/seed-S/fold-0..4.json from the trainer. The test split is not read.
 * Each state is asked alone and beside 1 and 3 unrelated example graphs, and the rows go through the editor's own
 * branchRows, so the figures are what a menu shows (models aside: no catalog, so none is missing here).
 * Thresholds are picked on four folds, aiming a fixed margin above the floor, and scored on the fifth: the fold that is
 * scored has no say in its threshold or in the margin. A mode whose scored folds miss 60% right cards alone or beside
 * other graphs, or that would seldom show a row, is switched off.
 * Output is deterministic. bake-branch-data.mjs --ship takes thresholds and figures from it.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import * as B from "../vendor/next-action/branch.mjs";
import * as K from "./bake-branch-data.mjs";
import { editorSource, editorVM } from "./lib/editor-vm.mjs";

const { AIM, BESIDE, FLOOR, SELDOM } = K;
const GRID = Array.from({ length: 40 }, (_, i) => i / 40), FOLDS = [0, 1, 2, 3, 4];
/** Per state and threshold: what the menu shows as [has rows, cards, right]. */
const W = 3;

/**
 * The editor's own row filter, run on rows the engine already chose: everything in index.html from branchTyped to
 * branchText, so a new rule there counts here without a change. The example graphs hold types and wires, not words. A
 * card with no wire into a text field is taken as filled in by hand, each with words of its own, except the input a
 * backward state is filling.
 */
export function menuFilter() {
  const env = { window: {}, geoOn: () => true, t: (s) => s, graph: { nodes: [], links: [] } };
  env.byId = (id) => env.graph.nodes.find((n) => n.id === id);
  env.NODE_TYPES = new Proxy({}, { get: (_, k) => ({ title: k }) });   // one title per type, so "reads the same" means the same
  const from = editorSource.indexOf("\nconst branchTyped"), to = editorSource.indexOf("\nfunction branchRow(");
  if (from < 0 || to < from) throw new Error("the branch rows moved in index.html: menuFilter() looks for branchTyped and branchRow");
  editorVM([], env, editorSource.slice(from, to));
  Object.assign(env, { branchGraph: () => ({}), branchModels: () => [] });
  return (rows, graph, query) => {
    env.graph = { ...graph, nodes: graph.nodes.map((n) => ({ y: 0, ...n, fields: new Proxy({}, { get: (_, port) => (query.to?.node === n.id && query.to.port === port ? "" : "words of " + n.id) }) })) };
    env.window.__nextAction = { branches: { compute: () => ({ rows }) } };
    // branchRows shows nothing when it fails, which would score as an empty menu
    return env.branchRows(query, true).map((r) => r.branch);
  };
}
const shared = (a, b) => { const left = b.slice(); return a.filter((x) => { const i = left.indexOf(x); if (i < 0) return false; left.splice(i, 1); return true; }).length; };

function score(data, nets) {
  const { fold, beside } = workerData, graphs = JSON.parse(readFileSync(join(data, "graphs.dev.json"))), meta = JSON.parse(readFileSync(join(data, `fold-${fold}/data.json`)));
  const states = readFileSync(join(data, "states.dev.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)), menu = menuFilter(), spec = meta.spec;
  const sources = Object.fromEntries(B.MODES.map((m) => [m, K.SHIP.modes[m].source])), thresholds = Object.fromEntries(B.MODES.map((m) => [m, 0]));
  const engines = nets.map((files) => B.createBranchEngine(K.engineData(meta, { net: JSON.parse(readFileSync(files[fold])), sources, thresholds }), { warn: (m) => { throw new Error(m); } }));
  const index = [], values = [];
  states.forEach((s, i) => {
    // an empty canvas keeps the editor's first-card rows, so no vote is shown there
    if (K.foldOf(s.family) !== fold || (s.mode === "next" && !s.keep.length)) return;
    const open = K.openState(s, graphs[s.g], spec), graph = K.beside(open.graph, K.unrelated(graphs, i, beside, s.family)), v = new Float64Array(GRID.length * W);
    for (const engine of engines) {
      const w = engine.weigh(graph, open.query); if (!w) continue;
      let last = null, row = null;
      GRID.forEach((min, g) => {
        const rows = w.votes ? w.votes.slice(0, B.MAX_ROWS.next).filter((q) => q.share >= min) : B.chooseRows(w.ranked, { min, rows: B.MAX_ROWS[s.mode] });
        const id = rows.map((r) => r.key || r.type).join(" ");
        if (id !== last) {   // thresholds that choose the same rows share one answer
          last = id;
          if (w.votes) {
            const ready = s.ready.map((t) => spec.types[t]);
            row = [+!!rows.length, rows.length, rows.filter((q) => ready.includes(q.type)).length];
          } else {
            const shown = menu(rows, graph, open.query);
            row = [+!!shown.length, shown.reduce((a, b) => a + b.types.length, 0), shown.reduce((a, b) => a + Math.max(...s.truth.map((t) => shared(b.types, t.types))), 0)];
          }
        }
        for (let q = 0; q < W; q++) v[g * W + q] += row[q] / engines.length;
      });
    }
    index.push(i); values.push(v);
  });
  return { fold, beside, index, values, modes: index.map((i) => states[i].mode), families: index.map((i) => states[i].family) };
}

/** Family-averaged figures of the states that pass, each at the threshold index `at(state)`. A threshold of -1 shows nothing. */
function figures(list, at) {
  const by = new Map();
  for (const s of list) {
    const g = at(s), v = by.get(s.family) || by.set(s.family, new Array(W + 1).fill(0)).get(s.family);
    if (g >= 0) for (let q = 0; q < W; q++) v[q] += s.v[g * W + q];
    v[W]++;
  }
  const sum = new Array(W).fill(0); for (const v of by.values()) for (let q = 0; q < W; q++) sum[q] += v[q] / v[W] / by.size;
  const share = (a, b) => (b ? Number((a / b).toFixed(4)) : 0);
  return { menusWithRows: share(sum[0], 1), nodePrecision: share(sum[2], sum[1]) };
}
/** The threshold index whose menus reach `aim` at every setting and have rows most often; -1 when none does. */
function pick(settings, aim) {
  let best = -1, most = 0;
  GRID.forEach((_, g) => {
    const f = settings.map((list) => figures(list, () => g)), have = f.reduce((a, q) => a + q.menusWithRows, 0);
    if (f.every((q) => q.nodePrecision >= aim) && have > most + 1e-9) { best = g; most = have; }
  });
  return best;
}
/** Nested: each fold is scored at the threshold the other four picked; the shipped one is picked on all five. */
function judge(settings) {
  const ship = pick(settings, AIM), own = FOLDS.map((k) => pick(settings.map((list) => list.filter((s) => s.fold !== k)), AIM));
  const nested = settings.map((list) => figures(list, (s) => own[s.fold]));
  if (ship >= 0 && nested.every((q) => q.nodePrecision >= FLOOR && q.menusWithRows >= SELDOM)) return { threshold: GRID[ship], foldThresholds: own.map((g) => (g < 0 ? null : GRID[g])), beside: Object.fromEntries(BESIDE.map((b, i) => [b, nested[i]])) };
  // off: what it would have scored is kept beside the verdict, so the reason can be read
  return { threshold: null, missed: Object.fromEntries(BESIDE.map((b, i) => [b, nested[i]])), beside: Object.fromEntries(BESIDE.map((b) => [b, { menusWithRows: 0, nodePrecision: 0 }])) };
}

export async function evaluate({ data, nets }) {
  const seeds = readdirSync(nets).filter((d) => /^seed-\d+$/.test(d)).sort(), files = seeds.map((d) => FOLDS.map((k) => join(nets, d, `fold-${k}.json`)));
  if (!seeds.length || !files.flat().every(existsSync)) throw new Error(`${nets} needs seed-S/fold-0.json to fold-4.json from the trainer`);
  const jobs = FOLDS.flatMap((fold) => BESIDE.map((beside) => ({ fold, beside }))), parts = [];
  const run = async () => {
    for (let job; (job = jobs.shift());) parts.push(await new Promise((done, fail) => { const w = new Worker(new URL(import.meta.url), { workerData: { ...job, data, files } }); w.on("message", done); w.on("error", fail); }));
  };
  await Promise.all(Array.from({ length: Math.min(jobs.length, availableParallelism()) }, run));
  parts.sort((a, b) => a.beside - b.beside || a.fold - b.fold);
  const all = parts.flatMap((p) => p.index.map((i, j) => ({ i, v: p.values[j], mode: p.modes[j], family: p.families[j], fold: p.fold, beside: p.beside }))).sort((a, b) => a.i - b.i);
  const modes = {};
  for (const m of B.MODES) {
    const settings = BESIDE.map((b) => all.filter((s) => s.mode === m && s.beside === b));
    modes[m] = judge(settings);
  }
  const first = JSON.parse(readFileSync(files[0][0]));
  return { made: "scripts/eval-branch.mjs", ...K.evalInputs(), torch: first.torch, steps: first.steps, seeds: seeds.length, families: new Set(all.map((s) => s.family)).size, floor: FLOOR, aim: AIM, modes };
}
export const table = (modes) => B.MODES.map((m) => {
  const r = modes[m];
  return `${m.padEnd(9)} ${r.threshold === null ? "off " : r.threshold.toFixed(3)}  ` + BESIDE.map((b) => `+${b}: rows ${(100 * r.beside[b].menusWithRows).toFixed(1).padStart(5)}% right ${(100 * r.beside[b].nodePrecision).toFixed(1).padStart(5)}%`).join("   ");
}).join("\n");

if (!isMainThread) parentPort.postMessage(score(workerData.data, workerData.files));
else if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const arg = (k) => { const i = process.argv.indexOf("--" + k); return i < 0 ? null : process.argv[i + 1]; };
  if (!arg("data") || !arg("nets")) { console.error("usage: node " + fileURLToPath(import.meta.url) + " --data DATA --nets NETS [--out FILE]"); process.exit(2); }
  const result = await evaluate({ data: resolve(arg("data")), nets: resolve(arg("nets")) }), out = resolve(arg("out") || join(arg("nets"), "eval.json"));
  writeFileSync(out, JSON.stringify(result, null, 1) + "\n");
  console.log(table(result.modes) + "\n-> " + out);
}
