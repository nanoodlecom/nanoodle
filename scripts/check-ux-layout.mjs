#!/usr/bin/env node
// Pins the 🧩 UX auto-layout section of index.html — the deterministic
// layered engine (Sugiyama-style barycenter ordering + feasibility
// projection) that Describe changes runs on the edited cards before the
// browser paints them. The layered engine is also the crossing refiner's fallback.
//
// The section is lifted out of index.html as text and run in a vm sandbox,
// so we exercise the exact shipped code — no browser, no network.
//
// Invariants pinned:
//   1. UNPILE — a piled-up chain comes back arranged: zero card overlaps and
//      every wire flowing left → right.
//   2. STABLE — arranging an already-arranged graph keeps it valid
//      (zero overlaps, left → right flow).
//   3. DEGENERATE — <2 nodes and >600 nodes are no-ops; the hook never throws.
//   4. DETERMINISM — the same graph gives the same positions twice.
//   5. FINITE — every written position is a finite number.
//   6. REFINEMENT — the crossing refiner improves a real gallery graph,
//      handles a skip mesh requiring coordinated moves, and keeps a straight chain.
//      scripts/check-layout-limits.mjs covers size limits, large graphs and card sizes.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { refineLayout } from "../vendor/layout/refine-layout.mjs";
import { arrangeParticleLayout } from "../vendor/layout/particle-layout.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function liftSection(src) {
  const a = src.indexOf("/* UX-LAYOUT-BEGIN */");
  const b = src.indexOf("/* UX-LAYOUT-END */");
  if (a < 0 || b < 0 || b <= a) throw new Error("UX-LAYOUT markers not found in index.html");
  return src.slice(a, b);
}

function buildSandbox() {
  const sandbox = {};
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  return sandbox;
}

const card = (height) => ({ offsetHeight: height, offsetWidth: 300, style: {}, querySelectorAll: () => [] });

function messyChain() {
  const types = ["text", "llm", "image", "vision", "edit", "join", "tts", "decide", "music", "endpoint"];
  const nodes = [], links = [];
  let prev = null;
  for (let i = 0; i < 10; i++) {
    const id = "n" + (i + 1);
    nodes.push({ id, type: types[i], x: 500 + ((i * 137) % 80) - 40, y: 300 + ((i * 89) % 70) - 35,
                 el: card(150 + ((i * 211) % 700)) });
    if (prev) links.push({ id: "l" + i, from: { node: prev, port: "out" }, to: { node: id, port: "in" } });
    prev = id;
  }
  return { v: 1, nodes, links };
}

function assertArranged(sandbox, g, label, failures) {
  const lg = sandbox.window.__uxToLayoutGraph(g);
  let overlaps = 0;
  for (let i = 0; i < lg.nodes.length; i++) for (let j = i + 1; j < lg.nodes.length; j++) {
    const a = lg.nodes[i], b = lg.nodes[j];
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (ox > 0 && oy > 0) overlaps++;
  }
  if (overlaps) failures.push(`${label}: ${overlaps} overlapping card pairs after arrange`);
  const byId = Object.fromEntries(lg.nodes.map((n) => [n.id, n]));
  for (const l of lg.links) {
    const a = byId[l.from], b = byId[l.to];
    if (!(b.x + b.w / 2 > a.x + a.w / 2)) failures.push(`${label}: wire ${l.from}→${l.to} does not flow right`);
  }
  for (const n of g.nodes) {
    if (!isFinite(n.x) || !isFinite(n.y)) failures.push(`${label}: non-finite position on ${n.id}`);
  }
}

async function run() {
  const failures = [];
  const src = readFileSync(join(ROOT, "index.html"), "utf8");
  const section = liftSection(src);

  // 1 + 4 + 5: unpile, determinism, finite.
  const runs = [];
  for (let k = 0; k < 2; k++) {
    const sandbox = buildSandbox();
    vm.runInContext(section, sandbox);
    const g = messyChain();
    const ok = (await sandbox.window.loadUxLayout())(g);
    if (ok !== true) failures.push(`run ${k}: the hook did not arrange a messy chain`);
    assertArranged(sandbox, g, `run ${k}`, failures);
    runs.push(JSON.stringify(g.nodes.map((n) => [n.id, n.x, n.y])));
  }
  if (runs[0] !== runs[1]) failures.push("arrange is not deterministic across runs");

  // Patchling can add several long prompts before the cards have any room between them.
  {
    const sandbox = buildSandbox();
    vm.runInContext(section, sandbox);
    const arrange = await sandbox.window.loadUxLayout();
    for (const linked of [true, false]) {
      const g = messyChain();
      if (!linked) g.links = [];
      for (const n of g.nodes) Object.assign(n.el, {offsetWidth: 680, offsetHeight: 2700});
      const label = linked ? "wide chain" : "tall stack";
      if (!arrange(g)) failures.push(`${label}: measured card sizes should justify the expansion`);
      assertArranged(sandbox, g, label, failures);
    }
    const g = messyChain(), before = JSON.stringify(g);
    sandbox.window.UXPick.arrangePositions = () => Object.fromEntries(g.nodes.map((n, i) => [n.id, [i * 1e6, i * 1e6]]));
    if (arrange(g) || before !== JSON.stringify(g)) failures.push("Unexplained expansion must still be rejected");
  }

  // 2: stability — a second arrange of the arranged graph stays valid.
  {
    const sandbox = buildSandbox();
    vm.runInContext(section, sandbox);
    const g = messyChain();
    (await sandbox.window.loadUxLayout())(g);
    const ok = (await sandbox.window.loadUxLayout())(g);
    if (ok !== true) failures.push("second arrange: should still arrange");
    assertArranged(sandbox, g, "second arrange", failures);
  }

  // 3: degenerate graphs are no-ops and never throw.
  {
    const sandbox = buildSandbox();
    vm.runInContext(section, sandbox);
    const one = { v: 1, nodes: [{ id: "a", type: "text", x: 5, y: 6, el: card(200) }], links: [] };
    if ((await sandbox.window.loadUxLayout())(one) !== false) failures.push("single node: should be a no-op");
    if (one.nodes[0].x !== 5 || one.nodes[0].y !== 6) failures.push("single node: position changed");
    if ((await sandbox.window.loadUxLayout())(null) !== false) failures.push("null graph: should be a no-op");
    if ((await sandbox.window.loadUxLayout())({}) !== false) failures.push("empty graph: should be a no-op");
    const big = { v: 1, nodes: [], links: [] };
    for (let i = 0; i < 601; i++) big.nodes.push({ id: "b" + i, type: "text", x: i, y: i, el: card(200) });
    if ((await sandbox.window.loadUxLayout())(big) !== false) failures.push("601 nodes: should be a no-op (cap)");
  }

  {
    const sandbox = buildSandbox();
    vm.runInContext(section, sandbox);
    const engine = sandbox.window.UXPick;
    const {nodes, links} = JSON.parse(readFileSync(join(ROOT, "scripts/fixtures/layout-cards.json"), "utf8"))["carve-a-pumpkin"];   // cards measured in Chromium
    const input = {nodes: nodes.map(([id, type, x, y, w, h]) => ({id, type, x, y, w, h})), links: links.map(([from, to, fy, ty], i) => ({id: "l" + i, from, to, fy, ty}))};
    const base = engine.arrangePositions(input);
    const candidate = refineLayout(input, engine, base);
    const before = engine.layoutMetrics(input, base);
    const after = engine.layoutMetrics(input, candidate);
    if (after.edge_crossings >= before.edge_crossings) failures.push("The refiner did not reduce crossings for Carve a pumpkin");
    if (after.overlap_pairs || after.backward_edges) failures.push("The refiner produced an invalid layout");
    if (input.nodes.some(({id}) => candidate[id][0] !== base[id][0])) failures.push("The refiner moved a card across columns");
    const chain = sandbox.window.__uxToLayoutGraph(messyChain());
    const chainBase = engine.arrangePositions(chain);
    if (refineLayout(chain, engine, chainBase) !== chainBase) failures.push("The refiner should keep a crossing-free layout");

    const fixture = JSON.parse(readFileSync(join(ROOT, "scripts/fixtures/particle-crossing-mesh.json"), "utf8"));
    const mesh = {nodes: fixture.nodes, links: fixture.links.map(([from, to], i) => ({id: `l${i}`, from, to}))};
    const meshBase = engine.arrangePositions(mesh);
    const meshResult = refineLayout(mesh, engine, meshBase);
    const meshBefore = engine.layoutMetrics(mesh, meshBase);
    const meshAfter = engine.layoutMetrics(mesh, meshResult);
    if (meshBefore.edge_crossings !== 11 || meshAfter.edge_crossings > 8) {
      failures.push("The refiner did not resolve the coordinated skip-mesh crossings");
    }
    if (meshAfter.overlap_pairs || meshAfter.backward_edges || mesh.nodes.some(({id}) => meshResult[id][0] !== meshBase[id][0])) {
      failures.push("The refiner's skip-mesh changes violated layout geometry");
    }

    // Same generated runtime and weights as the original coordinated ranker (02542a01).
    const source = readFileSync(join(ROOT, "vendor/layout/particle-layout.mjs"));
    if (source.length > 80 * 1024 || createHash("sha256").update(source).digest("hex") !== "515b09ca89791bd6df1f26479c977027e103d0c022024433968d9aecd8f5a4bb") {
      failures.push("The pinned ParticleGAN layout package changed");
    }
    // Exercise the editor's lazy imports with the real modules and measured card sizes.
    let downloads = 0, rankedWidth;
    const editor = buildSandbox();
    editor.refineLayout = refineLayout;
    editor.loadRanker = async () => {
      downloads++;
      return {arrangeParticleLayout(graph, ...args) {
        rankedWidth = graph.nodes[0].w;
        return arrangeParticleLayout(graph, ...args);
      }};
    };
    vm.runInContext(section.replace('import("./vendor/layout/refine-layout.mjs")', "Promise.resolve({refineLayout})")
      .replace('import("./vendor/layout/particle-layout.mjs")', "loadRanker()"), editor);
    const measured = {nodes: mesh.nodes.map((n, i) => ({...n, el: {...card(n.h + (i ? 0 : 320)), offsetWidth: i ? n.w : 560}})),
      links: mesh.links.map(({from, to}) => ({from: {node: from}, to: {node: to}}))};
    await editor.loadUxLayout();
    await editor.loadUxLayout({...measured, nodes: measured.nodes.slice(0, 3)});
    await editor.loadUxLayout({...measured, links: [...measured.links, ...measured.links]});
    editor.geoOn = () => false;
    await editor.loadUxLayout(measured);
    editor.geoOn = () => true;
    if (downloads) failures.push("The editor fetched the ranker when disabled or outside its limits");
    if (!(await editor.loadUxLayout(measured))(measured) || downloads !== 1 || rankedWidth !== 560)
      failures.push("The editor did not pass the enlarged card to the ranker");
    assertArranged(editor, measured, "ranked editor", failures);

    // Widening one source lets the ranked order remove another crossing. Widening its neighbour
    // instead favours the plain search. Either way the editor must keep its original safety bounds.
    for (const wide of [0, 1]) {
      const graph = {...mesh, nodes: mesh.nodes.map((n, i) => i === wide ? {...n, w: 560, h: n.h + 320} : n)};
      const base = engine.arrangePositions(graph), plain = refineLayout(graph, engine, base);
      const ranked = refineLayout(graph, engine, base, arrangeParticleLayout), result = engine.layoutMetrics(graph, ranked);
      const crossings = engine.layoutMetrics(graph, plain).edge_crossings;
      if (result.edge_crossings > crossings || (!wide && result.edge_crossings >= crossings)) failures.push("Missed the better order on enlarged source " + wide);
      if (result.overlap_pairs || result.backward_edges || result.bounds_height > engine.layoutMetrics(graph, base).bounds_height + .51 ||
          graph.nodes.some(n => ranked[n.id][0] !== base[n.id][0])) failures.push("The ranked layout broke card or wire constraints");
      const failed = refineLayout(graph, engine, base, () => { throw Error("ranker unavailable"); });
      if (JSON.stringify(failed) !== JSON.stringify(plain)) failures.push("A failed ranker lost the geometry fallback");
    }
  }

  return failures;
}

run().then((failures) => {
  if (failures.length) {
    process.stderr.write("✗ the UX auto-layout hook is broken:\n\n- " + failures.join("\n- ") + "\n");
    process.exit(1);
  }
  process.stdout.write("✓ UX auto-layout holds (layered fallback, validity, deterministic layout and crossing reduction).\n");
}).catch((e) => {
  process.stderr.write("✗ check-ux-layout harness error: " + (e && e.stack ? e.stack : e) + "\n");
  process.exit(1);
});
