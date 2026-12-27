#!/usr/bin/env node
// Offline measurement for the gallery review. Run from a checkout with
// the previous version in its local Git history. No model or network calls.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

async function measure(data, recipes, engine, seeds) {
  const totals = { steps: 0, first: 0, top3: 0, adds: 0, shown: 0, menuFirst: 0, menuTop3: 0 };
  for (const source of sources) {
    // Exclude all paths, takes and build orders of this example from both lookups.
    const different = row => family(row.source) !== family(source);
    const tables = buildFrequencyTables(data.filter(different));
    if (engine !== mount) delete tables.repeatedStarts;
    const other = recipes.recipes.filter(r => r.slug !== family(source));
    fixtures.set('recipes.json', { ...recipes, recipes: other, exampleCount: other.length });
    fixtures.set('frequency-tables.json', tables);

    const snapshots = [];
    const steps = bakeGraph(fileURLToPath(new URL(source, base)), seeds, graph => snapshots.push(graph));
    if (seeds[0] === 1) assert.deepEqual(steps, current.filter(x => x.source === source), source);
    const { n, top1, top3 } = evaluateFrequency(tables, steps);
    totals.steps += n;
    totals.first += Math.round(n * top1);
    totals.top3 += Math.round(n * top3);

    // The menu depends on the canvas as well as the last action. Recreate
    // the editor with no selection or saved preferences for each build order.
    let api, graph;
    for (const step of steps) {
      const add = step.nextAction.startsWith('add:');
      if (add) graph = snapshots.shift();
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
    assert.equal(snapshots.length, 0);
  }
  return totals;
}

const original = read('gallery-synth.json', true).examples;
const [oldRecipes, newRecipes] = [read('recipes.json', true), read('recipes.json')];
// Both previous releases use the same editor modules. Load the pinned
// code from local history so the comparison includes its confidence rules.
const tmp = mkdtempSync(join(tmpdir(), 'gallery-review-'));
try {
  const tree = previous + ':vendor/next-action';
  const git = args => execFileSync('git', args, { cwd: base, maxBuffer: 16 * 1024 * 1024 });
  for (const name of git(['ls-tree', '--name-only', tree]).toString().trim().split('\n')) {
    if (name.endsWith('.mjs') || name === 'schema.json') {
      writeFileSync(join(tmp, name), git(['show', tree + '/' + name]));
    }
  }
  const { mount: oldMount } = await import(pathToFileURL(join(tmp, 'editor-surface.mjs')));
  for (const seeds of [[1, 2, 3, 5, 8, 13], [17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61]]) {
    console.log('Build seeds', seeds.join(', '));
    console.table({
      before: await measure(original, oldRecipes, oldMount, seeds),
      trimmed: await measure(current, newRecipes, oldMount, seeds),
      revised: await measure(current, newRecipes, mount, seeds),
    });
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
