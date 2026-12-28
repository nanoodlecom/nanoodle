#!/usr/bin/env node
// Compare both gallery snapshots with the same editor and the same build
// orders. No generation, saved preferences, selection, or network access.
// --one-per-workflow gives each example one order per seed set.
// --after-text scores just the choice immediately after one Text input.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { modelSuggestions, synthOrders } from '../../../bake-next-action.mjs';
import { nodeKinds } from '../../../check-example-models.mjs';
import { mount } from '../../../../vendor/next-action/editor-surface.mjs';
import { buildFrequencyTables } from '../../../../vendor/next-action/frequency.mjs';
import { buildPortSuggestTables } from '../../../../vendor/next-action/port-suggest.mjs';

const root = new URL('../../../../', import.meta.url);
const previous = '55f8f66539c935cea82a7a81c70a38cd3d752171';
const corpus = 'vendor/next-action/corpus/';
const file = path => readFileSync(new URL(path, root), 'utf8');
const src = file('index.html');
const kinds = nodeKinds(src);
const nodeTypes = Object.keys(kinds);
const afterText = process.argv.includes('--after-text');

function snapshot(before) {
  const read = path => JSON.parse(before
    ? execFileSync('git', ['show', previous + ':' + path], { cwd: root, maxBuffer: 16 * 1024 * 1024 })
    : file(path));
  const samples = read('examples/gallery/samples.json');
  const recipes = read(corpus + 'recipes.json');
  const steps = read(corpus + 'gallery-synth.json').examples;
  assert.deepEqual(recipes.recipes.map(r => r.slug).sort(), samples.map(s => s.slug).sort());
  assert.deepEqual(buildFrequencyTables(steps), read(corpus + 'frequency-tables.json'));
  const graphs = new Map(samples.map(s => [s.slug, read('examples/gallery/' + s.workflow)]));
  return { graphs, recipes, steps };
}

const before = snapshot(true), after = snapshot(false);
assert.equal(before.graphs.size, 32);
assert.equal(after.graphs.size, 24);
for (const [slug, graph] of after.graphs) assert.deepEqual(graph, before.graphs.get(slug), slug);

// Replay the actual empty-query Add menu, including its recent-type lift.
// Capture the order passed to Suggested, ignoring the other menu sections.
function section(start, end) {
  const a = src.indexOf(start), b = src.indexOf(end, a);
  assert(a >= 0 && b > a, start);
  return src.slice(a, b);
}
globalThis.window = {};
const render = runInNewContext([
  section('function nextActionHints()', 'function modelHintId()'),
  section('function addHintMap()', 'function nodeRow('),
  section('function renderAddList(q)', 'function moveAddSel('),
  'let graph, shown;',
  'function suggestedRows(order) { shown = order; return ""; }',
  'g => { graph = g; shown = []; renderAddList(""); return shown; }',
].join('\n'), {
  window, NODE_TYPES: kinds, addRecent: [], ADD_GROUPS: [], ADD_STARTERS: [],
  addBranches: [], branchGroup: () => '', esc: String, nodeRow: () => '',
  $: () => ({ querySelector: selector => selector === '.addhint' ? {} : null }),
});

// Each holdout removes every variation in the same workflow family.
const fixtures = new Map([['anti-slop.json', JSON.parse(file(corpus + 'anti-slop.json'))]]);
globalThis.requestIdleCallback = fn => queueMicrotask(fn);
globalThis.fetch = async url => {
  const name = url.pathname.split('/').at(-1);
  assert.equal(url.protocol, 'file:');
  assert(fixtures.has(name), name);
  return { ok: true, json: async () => fixtures.get(name) };
};
function useGallery({ graphs, recipes, steps }, hidden) {
  const active = [...graphs.keys()].filter(s => s !== hidden).sort().map(s => graphs.get(s));
  const matches = recipes.recipes.filter(r => r.slug !== hidden);
  fixtures.set('recipes.json', { ...recipes, recipes: matches, exampleCount: matches.length });
  fixtures.set('frequency-tables.json', buildFrequencyTables(steps.filter(s => s.source.split('/')[2] !== hidden)));
  fixtures.set('port-suggest.json', buildPortSuggestTables(active));
  fixtures.set('model-suggest.json', modelSuggestions(active));
}

// Keep every task node, including 3D, uploads and games outside the legacy
// frequency vocabulary. The editor decides which actions it can remember.
function builds(seeds) {
  return [...after.graphs].map(([slug, graph]) => {
    const nodes = graph.nodes.filter(n => n.type !== 'comment');
    assert(nodes.every(n => kinds[n.type]), slug);
    const byId = new Map(nodes.map(n => [n.id, n]));
    const orders = synthOrders(nodes, graph.links, seeds);
    assert(orders.length, slug);
    return { slug, byId, orders, links: graph.links };
  });
}

async function measure(gallery, runs, holdOut) {
  const totals = { orders: 0, adds: 0, shown: 0, first: 0, top3: 0 };
  if (!holdOut) useGallery(gallery);
  for (const { slug, byId, orders, links } of runs) {
    if (holdOut) useGallery(gallery, slug);
    for (const order of orders) {
      const graph = { nodes: [], links: [] };
      const api = await mount({ nodeTypes, getGraph: () => graph });
      assert(await api.branches.ready);
      totals.orders++;
      for (const id of order) {
        const node = byId.get(id);
        const choices = render(graph);
        if (!afterText || (graph.nodes.length === 1 && graph.nodes[0].type === 'text')) {
          totals.adds++;
          if (choices.length) totals.shown++;
          if (choices[0] === node.type) totals.first++;
          if (choices.slice(0, 3).includes(node.type)) totals.top3++;
        }
        const action = 'add:' + node.type;
        // Simulate menu feedback within this order only, as if clicked.
        api.noteChoice(action, choices.map(t => 'add:' + t));
        graph.nodes.push(node);
        api.record(action);
        if (node.fields?.model && kinds[node.type].kind) api.record('set:model');
        for (const edge of links.filter(l => l.to.node === id)) {
          assert(graph.nodes.some(n => n.id === edge.from.node));
          graph.links.push(edge);
          api.record('wire');
        }
      }
      assert.equal(graph.links.length, links.length);
    }
  }
  return totals;
}

// Deduplicate identical node orders within each workflow and seed set.
// Linear workflows have just one valid order and appear in both sets.
const sets = process.argv.includes('--one-per-workflow')
  ? [[99], [20261227]]
  : [[1, 2, 3, 5, 8, 13], [17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61]];
if (afterText) console.log('Only the addition after an opening Text input is scored.');
for (const seeds of sets) {
  const runs = builds(seeds);
  console.log(runs.length, 'workflows. Seeds', seeds.join(', '));
  for (const holdOut of [false, true]) {
    console.log(holdOut ? 'Hide the workflow and all variations' : 'Use all recipes');
    console.table({ before: await measure(before, runs, holdOut), after: await measure(after, runs, holdOut) });
  }
}
