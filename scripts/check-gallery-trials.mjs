#!/usr/bin/env node
// Check the published comparisons without calling any models. Frame and
// landmark scoring live alongside the media and need OpenCV or SciPy.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reruns, samples } from './lib/workflow-catalog.mjs';

const dir = fileURLToPath(new URL('evidence/2026-12-26/', import.meta.url));
const load = name => JSON.parse(readFileSync(join(dir, name), 'utf8'));
function verify(name, expected) {
  const bytes = readFileSync(join(dir, name));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, name);
}

for (const filename of ['README.md', ...Object.keys(reruns).map(slug => slug + '/README.md')]) {
  const path = join(dir, filename);
  const links = readFileSync(path, 'utf8').matchAll(/\]\(([^)]+)\)/g);
  for (const [, href] of links) {
    if (href.startsWith('https://')) continue;
    assert(statSync(resolve(dirname(path), href)).isFile(), filename + ' links ' + href);
  }
}

const arena = 'image-model-arena';
const { rounds, selected } = load(arena + '/evidence.json');
const scores = {};
for (const [name, { models }] of Object.entries(rounds)) {
  assert.equal(models.length, 4);
  for (const [i, model] of models.entries()) {
    verify(arena + '/' + model.src, model.sha256);
    assert.equal(model.checks.length, 5);
    assert.equal(model.points, model.checks.filter(Boolean).length);
    if (name === selected) assert.equal(reruns[arena].outputs[i].sha256, model.sha256);
  }
  scores[name] = models.filter(m => m.points === 5).length;
}
assert.deepEqual(scores, { short: 2, slots: 2, pair: 3, fresh: 2 });
assert.equal(selected, 'pair');

const train = 'photo-to-video';
const checks = load(train + '/checks.json');
assert.equal(checks.length, 7);
for (const row of checks) {
  verify(train + '/' + row.workflow, row.graph);
  verify(train + '/' + row.file, row.video);
  assert.equal(row.passed + row.missed.length, 5);
}
const chosen = checks.find(r => r.take === 'train-b');
const control = checks.find(r => r.take === 'train-fixed');
assert.equal(chosen.first_image, control.first_image);
assert.equal(chosen.graph, samples.find(s => s.slug === train).workflowSha256);
assert.deepEqual([chosen.video, chosen.first_image], reruns[train].outputs.map(o => o.sha256));
assert.deepEqual([control.passed, chosen.passed], [3, 5]);
console.log('✓ Gallery trials match the saved files, linked reports and selected runs');
