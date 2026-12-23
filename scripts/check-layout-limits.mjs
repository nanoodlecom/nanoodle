#!/usr/bin/env node
// Pins vendor/layout/refine-layout.mjs, the crossing refiner behind Describe changes.
//
//   1. LARGE GRAPHS: three public workflows above the old 16-card, 24-wire limit stay at or below
//      their crossing counts, with no overlaps, no backward wires, no added height and no card
//      leaving its column. Results are repeatable.
//   2. LIMITS: 64 cards and 96 wires are refined; 65 cards or 97 wires come back untouched.
//   3. SAFE INPUT: the caller's positions are not edited, and a layout with a backward wire,
//      no crossing or a single wire comes back as the same object.
//   4. SMALL: plain geometry, at most 24 KB, no imports and no packed weights.
//   5. CARD SIZES: every size and socket is read from the card itself, so model settings, languages
//      and long notes cannot make it wrong; a card whose picture is still loading keeps its old height.
//
// Offline, no browser: sections 1 to 3 use cards measured in Chromium with the model lists loaded
// (scripts/fixtures/layout-cards.json, 2026-12-22).

import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { refineLayout, MAX_NODES, MAX_LINKS } from "../vendor/layout/refine-layout.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];
const ok = (condition, message) => { if (!condition) failures.push(message); };

const html = readFileSync(join(ROOT, "index.html"), "utf8");
const start = html.indexOf("/* UX-LAYOUT-BEGIN */"), end = html.indexOf("/* UX-LAYOUT-END */");
if (start < 0 || end <= start) throw new Error("UX-LAYOUT markers not found in index.html");
const sandbox = {};
sandbox.window = sandbox;
vm.createContext(sandbox);
// vm cannot import a file, so the editor's request for the refiner is answered here. Left to fail, it would be caught and
// the step would arrange without it.
const block = html.slice(start, end), request = 'import("./vendor/layout/refine-layout.mjs")';
ok(block.includes(request), "the editor no longer imports the refiner");
sandbox.refineLayout = refineLayout;
vm.runInContext(block.replace(request, "Promise.resolve({refineLayout})"), sandbox);
const engine = sandbox.window.UXPick;
const cards = JSON.parse(readFileSync(join(ROOT, "scripts/fixtures/layout-cards.json"), "utf8"));
const load = (name) => ({
  nodes: cards[name].nodes.map(([id, type, x, y, w, h]) => ({id, type, x, y, w, h})),
  links: cards[name].links.map(([from, to, fy, ty], i) => ({id: "l" + i, from, to, fy, ty})),
});
const crossings = (graph, positions) => engine.layoutMetrics(graph, positions).edge_crossings;

// 1. `after` is a ceiling.
for (const [name, before, after] of [
  ["blend-check", 33, 6],
  ["gear-check", 24, 4],
  ["ishihara-check", 34, 4],
]) {
  const graph = load(name);
  ok(graph.nodes.length > 16 && graph.links.length > 24, `${name}: no longer above the old limits`);
  const baseline = engine.arrangePositions(graph);
  const frozen = JSON.stringify(baseline);
  const positions = refineLayout(graph, engine, baseline);
  const metrics = engine.layoutMetrics(graph, positions);
  ok(JSON.stringify(baseline) === frozen, `${name}: the caller's positions were edited`);
  ok(crossings(graph, baseline) === before, `${name}: layered layout has ${crossings(graph, baseline)} crossings, expected ${before}`);
  ok(metrics.edge_crossings <= after, `${name}: refined layout has ${metrics.edge_crossings} crossings, expected at most ${after}`);
  ok(!metrics.overlap_pairs && !metrics.backward_edges, `${name}: overlap or backward wire after refinement`);
  ok(metrics.bounds_height <= engine.layoutMetrics(graph, baseline).bounds_height + 0.6, `${name}: the refined layout is taller`);
  ok(graph.nodes.every(({id}) => positions[id][0] === baseline[id][0]), `${name}: a card left its column`);
  ok(JSON.stringify(refineLayout(graph, engine, baseline)) === JSON.stringify(positions), `${name}: not deterministic`);
}

// 2. Two far-away cards joined by repeated wires, plus loose cards, pad a real graph to an exact size.
function padded(nodeCount, linkCount) {
  const graph = load("blend-check");
  const baseline = {...engine.arrangePositions(graph)};
  for (let i = 0; graph.nodes.length < nodeCount; i++) {
    const id = "pad" + i;
    graph.nodes.push({id, type: "text", x: 0, y: 0, w: 260, h: 120});
    baseline[id] = [50000 + i * 400, 0];
  }
  for (let i = 0; graph.links.length < linkCount; i++) graph.links.push({id: "padlink" + i, from: "pad0", to: "pad1"});
  return {graph, baseline};
}
ok(MAX_NODES === 64 && MAX_LINKS === 96, "the size limits changed");
for (const [nodes, links, refined] of [[64, 96, true], [65, 96, false], [64, 97, false]]) {
  const {graph, baseline} = padded(nodes, links);
  ok(graph.nodes.length === nodes && graph.links.length === links, "padding built the wrong size");
  const positions = refineLayout(graph, engine, baseline);
  ok((positions !== baseline) === refined, `${nodes} cards and ${links} wires should ${refined ? "be refined" : "stay untouched"}`);
  if (refined) ok(crossings(graph, positions) < crossings(graph, baseline), "the largest allowed graph lost no crossings");
}

// 3. Inputs the refiner must hand back as they are.
{
  const graph = load("blend-check");
  const backward = {...engine.arrangePositions(graph)};
  const {from, to} = graph.links[0];
  [backward[from], backward[to]] = [backward[to], backward[from]];
  ok(refineLayout(graph, engine, backward) === backward, "a layout with a backward wire should stay untouched");
  const chain = {nodes: ["a", "b", "c"].map((id, i) => ({id, x: i * 400, y: 0, w: 260, h: 120})),
    links: [{id: "l0", from: "a", to: "b"}, {id: "l1", from: "b", to: "c"}]};
  const flat = {a: [0, 0], b: [400, 0], c: [800, 0]};
  ok(refineLayout(chain, engine, flat) === flat, "a crossing-free layout should stay untouched");
  const one = {nodes: chain.nodes, links: chain.links.slice(0, 1)};
  ok(refineLayout(one, engine, flat) === flat, "a single wire should stay untouched");
}

// 4. Loaded on demand, so it must stay small and self-contained.
{
  const source = readFileSync(join(ROOT, "vendor/layout/refine-layout.mjs"), "utf8");
  ok(Buffer.byteLength(source) <= 24 * 1024, "refine-layout.mjs is larger than 24 KB");
  ok(!/^\s*import\b|\bimport\s*\(/m.test(source), "refine-layout.mjs should not import anything");
  ok(!/\bbias\b|\blatents\b/.test(source), "refine-layout.mjs should not carry model weights");
}

// 5. A fake canvas with the only parts of a card element that the layout reads.
{
  const {__uxToLayoutGraph: convert} = sandbox.window;
  const el = (height, {ports = {}, media = []} = {}) => {
    const card = {isConnected: true, offsetHeight: height, offsetWidth: 333, clientTop: 0, style: {}};
    const sockets = Object.entries(ports).map(([key, y]) => ({offsetHeight: 10, offsetTop: y - 5, offsetParent: card,
      dataset: {dir: key.split(" ")[0], port: key.split(" ")[1]}}));
    card.querySelectorAll = (selector) => selector === ".port" ? sockets : media;
    return card;
  };
  const wire = (from, to) => ({from: {node: from.split(".")[0], port: from.split(".")[1]}, to: {node: to.split(".")[0], port: to.split(".")[1]}});
  const loading = {tagName: "IMG", complete: false};
  const {nodes: [a, b], links: [link]} = convert({nodes: [
    {id: "a", type: "llm", x: 1, y: 2, el: el(912, {ports: {"out text": 88}})},
    {id: "b", type: "upload", x: 0, y: 0, el: el(80, {media: [loading], ports: {"in image": 60}})},
  ], links: [wire("a.text", "b.image"), wire("a.text", "gone.image")]}, new Map([["b upload", 400], ["a llm", 9999]]));
  ok(a.h === 912 && a.w === 333, "a card should have its measured size, however tall its settings make it");
  ok(b.h === 400, "a card with a loading picture should keep the height it had");
  ok(link.fy === 88 && link.ty === 60, "wires should attach at their sockets, not at the middle of the card");

  // The whole step: two tall cards in one column end up clear of each other, on the page too.
  const arrange = await sandbox.window.loadUxLayout();
  const graph = {nodes: [["a", 700], ["b", 1100], ["c", 200]].map(([id, h]) => ({id, type: "text", x: 0, y: 0, el: el(h)})), links: [wire("a.text", "c.a"), wire("b.text", "c.b")]};
  ok(arrange(graph) === true, "the step did not arrange a canvas");
  const [p, q] = graph.nodes.slice(0, 2).sort((m, n) => m.y - n.y);
  ok(q.y - p.y >= p.el.offsetHeight, "the step ignored the measured heights");
  ok(graph.nodes.every((n) => n.el.style.left === n.x + "px" && n.el.style.top === n.y + "px"), "the cards on the page did not follow");
  const hidden = {nodes: graph.nodes.map((n) => ({...n, x: 7, y: 7, el: el(0)})), links: graph.links};
  ok(arrange(hidden) === false && hidden.nodes.every((n) => n.x === 7 && n.y === 7), "cards that cannot be measured should stay where they are");

  // What the step puts on the canvas is the refined layout, not only the layered one.
  const measured = load("blend-check");
  const canvas = {links: measured.links.map((l, i) => wire(`${l.from}.o${i}`, `${l.to}.i${i}`)), nodes: measured.nodes.map((n) => {
    const ports = {};
    measured.links.forEach((l, i) => { if (l.from === n.id) ports["out o" + i] = l.fy; if (l.to === n.id) ports["in i" + i] = l.ty; });
    const card = el(n.h, {ports});
    card.offsetWidth = n.w;
    return {id: n.id, type: n.type, x: n.x, y: n.y, el: card};
  })};
  ok(arrange(canvas) === true, "the step did not arrange the large graph");
  const wired = {nodes: measured.nodes.filter((n) => n.type !== "comment"), links: measured.links};   // notes are seated apart
  const layered = crossings(wired, engine.arrangePositions(wired));
  const left = crossings(wired, Object.fromEntries(canvas.nodes.map((n) => [n.id, [n.x, n.y]])));
  ok(left < layered / 2, `the arranged canvas has ${left} wire crossings, the layered layout ${layered}: the refiner's result was dropped`);
}

if (failures.length) {
  process.stderr.write("✗ the layout refiner's limits are broken:\n\n- " + failures.join("\n- ") + "\n");
  process.exit(1);
}
process.stdout.write("✓ Layout refiner holds (large graphs, 64-card and 96-wire limits, untouched inputs, small module, card sizes).\n");
