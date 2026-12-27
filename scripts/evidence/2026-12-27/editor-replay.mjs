#!/usr/bin/env node
// Offline measurement for the gallery review. Run from a checkout with
// the previous version in its local Git history. No model or network calls.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bakeGraph } from '../../bake-next-action.mjs';
import { nodeKinds } from '../../check-example-models.mjs';
import { mount } from '../../../vendor/next-action/editor-surface.mjs';
import { buildFrequencyTables, evaluateFrequency } from '../../../vendor/next-action/frequency.mjs';

const base = new URL('../../../', import.meta.url);
const dir = 'vendor/next-action/corpus/';
const previous = 'c12ceb6dc1a45c995a0fa102b8e6018e832c6bc8';
const firstAdjustment = 'b0b7685ae81611b4cd81dfc5efb3fdabb23a1f0c';
const firstSets = [[1, 2, 3, 5, 8, 13], [17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61]];
const nodeTypes = Object.keys(nodeKinds(readFileSync(new URL('index.html', base), 'utf8')));
function read(file, old = false) {
  if (!old) return JSON.parse(readFileSync(new URL(dir + file, base)));
  return JSON.parse(execFileSync('git', ['show', previous + ':' + dir + file],
    { cwd: base, maxBuffer: 16 * 1024 * 1024 }));
}
const current = read('gallery-synth.json').examples;
const sources = [...new Set(current.map(x => x.source))];
const family = path => path.split('/')[2];

// Supply the same local lookup tables the editor loads. Only the gallery
// frequency tables and recipe suggestions vary in this comparison.
globalThis.window = {};
globalThis.requestIdleCallback = fn => queueMicrotask(fn);
const fixtures = new Map(['model-suggest.json', 'port-suggest.json', 'anti-slop.json'].map(f => [f, read(f)]));
globalThis.fetch = async url => {
  const file = url.pathname.split('/').at(-1);
  assert.equal(url.protocol, 'file:');
  assert(fixtures.has(file));
  return { ok: true, json: async () => fixtures.get(file) };
};

// Different seeds can generate the exact same node order. bakeGraph keeps
// the first occurrence. Remove all orders used in earlier sets together.
function replayOrders(seeds, earlier = []) {
  const runs = [];
  for (const source of sources) {
    const path = fileURLToPath(new URL(source, base));
    const old = bakeGraph(path, earlier);
    const snapshots = [];
    const all = bakeGraph(path, [...earlier, ...seeds], graph => snapshots.push(graph));
    assert.deepEqual(all.slice(0, old.length), old);
    const steps = all.slice(old.length);
    if (!steps.length) continue;
    if (seeds === firstSets[0]) assert.deepEqual(steps, current.filter(x => x.source === source), source);
    runs.push({ source, steps, snapshots: snapshots.slice(old.filter(s => s.nextAction.startsWith('add:')).length) });
  }
  return runs;
}

async function measure(data, recipes, engine, runs, { holdOut = true, originalRules = false } = {}) {
  const totals = { steps: 0, first: 0, top3: 0, adds: 0, shown: 0, menuFirst: 0, menuTop3: 0 };
  for (const { source, steps, snapshots } of runs) {
    // In holdout mode, exclude all variants of this workflow from both lookups.
    const different = row => !holdOut || family(row.source) !== family(source);
    const tables = buildFrequencyTables(data.filter(different));
    if (originalRules) delete tables.repeatedStarts;
    const other = recipes.recipes.filter(r => !holdOut || r.slug !== family(source));
    fixtures.set('recipes.json', { ...recipes, recipes: other, exampleCount: other.length });
    fixtures.set('frequency-tables.json', tables);

    const { n, top1, top3 } = evaluateFrequency(tables, steps);
    totals.steps += n;
    totals.first += Math.round(n * top1);
    totals.top3 += Math.round(n * top3);

    // The menu depends on the canvas as well as the last action. Recreate
    // the editor with no selection or saved preferences for each build order.
    let api, graph, index = 0;
    for (const step of steps) {
      const add = step.nextAction.startsWith('add:');
      if (add) graph = snapshots[index++];
      if (!step.history.length) {
        api = await engine({ nodeTypes, getGraph: () => graph });
        assert(await api.branches.ready);
      } else {
        api.record(step.history.at(-1));
      }
      if (!add) continue;
      const choices = (api.peek()?.adds || []).map(a => a.action);
      totals.adds++;
      if (choices.length) totals.shown++;
      if (choices[0] === step.nextAction) totals.menuFirst++;
      if (choices.slice(0, 3).includes(step.nextAction)) totals.menuTop3++;
    }
    assert.equal(snapshots.length, index);
  }
  return totals;
}

const original = read('gallery-synth.json', true).examples;
const [oldRecipes, newRecipes] = [read('recipes.json', true), read('recipes.json')];
// Load each pinned editor from local history, including its confidence rules.
const tmp = mkdtempSync(join(tmpdir(), 'gallery-review-'));
async function loadEditor(revision) {
  const dest = join(tmp, revision);
  mkdirSync(dest);
  const tree = revision + ':vendor/next-action';
  const git = args => execFileSync('git', args, { cwd: base, maxBuffer: 16 * 1024 * 1024 });
  for (const name of git(['ls-tree', '--name-only', tree]).toString().trim().split('\n')) {
    if (name.endsWith('.mjs') || name === 'schema.json') {
      writeFileSync(join(dest, name), git(['show', tree + '/' + name]));
    }
  }
  return (await import(pathToFileURL(join(dest, 'editor-surface.mjs')))).mount;
}
try {
  const oldMount = await loadEditor(previous);
  if (process.argv.includes('--extra')) {
    const firstMount = await loadEditor(firstAdjustment);
    const earlier = firstSets.flat();
    for (const start of [20261227, 101]) {
      const seeds = Array.from({ length: 48 }, (_, i) => start + i);
      const runs = replayOrders(seeds, earlier);
      earlier.push(...seeds);
      const orders = runs.reduce((n, r) => n + r.steps.filter(s => !s.history.length).length, 0);
      console.log('First seed', start, 'new orders', orders, 'examples', new Set(runs.map(r => family(r.source))).size);
      for (const holdOut of [false, true]) {
        console.log(holdOut ? 'Hide the workflow' : 'Use all recipes');
        console.table({
          before: await measure(original, oldRecipes, oldMount, runs, { holdOut, originalRules: true }),
          firstAdjustment: await measure(current, newRecipes, firstMount, runs, { holdOut }),
          revised: await measure(current, newRecipes, mount, runs, { holdOut }),
        });
      }
    }
  } else {
    for (const seeds of firstSets) {
      const runs = replayOrders(seeds);
      console.log('Build seeds', seeds.join(', '));
      console.table({
        before: await measure(original, oldRecipes, oldMount, runs, { originalRules: true }),
        trimmed: await measure(current, newRecipes, oldMount, runs, { originalRules: true }),
        revised: await measure(current, newRecipes, mount, runs),
      });
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
