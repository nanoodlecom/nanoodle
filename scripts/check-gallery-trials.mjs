#!/usr/bin/env node
// Check the published comparisons without calling any models. Frame and
// landmark scoring live alongside the media and need OpenCV or SciPy.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { allSamples, reruns } from './lib/workflow-catalog.mjs';

const dir = fileURLToPath(new URL('evidence/2026-12-26/', import.meta.url));
const load = name => JSON.parse(readFileSync(join(dir, name), 'utf8'));
function verify(name, expected) {
  const bytes = readFileSync(join(dir, name));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, name);
}

for (const filename of ['README.md', 'second-pass/README.md', ...Object.keys(reruns).map(slug => slug + '/README.md')]) {
  const path = join(dir, filename);
  const links = readFileSync(path, 'utf8').matchAll(/\]\(([^)]+)\)/g);
  for (const [, href] of links) {
    if (href.startsWith('https://')) continue;
    assert(statSync(resolve(dirname(path), href)).isFile(), filename + ' links ' + href);
  }
}

// Keep the evidence for a selected trial even if the comparison leaves
// the shelf. The first capture and the selected rerun use separate files.
for (const [slug, run] of Object.entries(reruns)) {
  const sample = allSamples.find(row => row.slug === slug);
  assert.equal(sample.workflowSha256, run.workflowSha256, slug + ' selected graph');
  verify('../../../examples/gallery/' + sample.workflow, run.workflowSha256);
  for (const input of Object.values(run.uploads || {})) verify('../../../examples/gallery/' + input.src, input.sha256);
  for (const output of run.outputs) verify('../../../examples/gallery/' + output.src, output.sha256);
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
assert.equal(chosen.graph, reruns[train].workflowSha256);
assert.deepEqual([chosen.video, chosen.first_image], reruns[train].outputs.map(o => o.sha256));
assert.deepEqual([control.passed, chosen.passed], [3, 5]);

// The second pass includes a shared still and a reused dry video. Keep
// the original control and the selected edit separate for cost accounting.
const second = load('second-pass/runs.json');
const snow = 'add-snow-to-a-clip', robot = 'blockout-to-shot', ads = 'one-photo-whole-campaign';
const balloons = 'grok-heygen-minimax-video-arena', gif = 'one-prompt-looping-gif';
assert.deepEqual(Object.keys(second).sort(), [snow, robot, ads, balloons, gif].sort());
const money = value => Math.round(value * 1e9);
let total = 0, cases = 0, steps = 0;
for (const [slug, { trials, selected, workflowSha256, totalUsd }] of Object.entries(second)) {
  const current = reruns[slug];
  assert.equal(workflowSha256, current.workflowSha256, slug);
  const path = allSamples.find(row => row.slug === slug).workflow;
  const graph = load('../../../examples/gallery/' + path);
  const trial = trials.find(t => t.name === selected);
  assert.equal(new Set(trials.map(t => t.name)).size, trials.length);
  assert.equal(trials.length, slug === ads ? 4 : 3, slug);
  cases += trials.length;
  for (const take of trials) {
    verify(take.workflow, take.sha256);
    const run = load(take.workflow);
    const ids = g => g.nodes.filter(n => n.fields?.model).map(n => [n.id, n.fields.model]);
    assert.deepEqual(take.models.map(m => [m.id, m.model]), ids(run), take.name);
    assert.equal(money(take.costUsd), take.models.reduce((amt, m) => amt + money(m.costUsd), 0), take.name);
    steps += take.models.length;
    for (const item of take.outputs) {
      if (item.file) verify(item.file, item.sha256);
      else {
        assert.equal(slug, ads);
        assert.match(item.awesomeFile, /^(?:tea-plain|tea-ink|soap-fresh)-(?:post|poster|banner)\.webp$/);
        assert.match(item.sha256, /^[0-9a-f]{64}$/);
      }
    }
  }
  assert.equal(money(totalUsd), trials.reduce((cost, t) => cost + money(t.costUsd), 0));
  total += money(totalUsd);
  let outputs = trial.outputs, price = trial.costUsd;
  if (slug === snow) {
    const dry = trials.find(t => t.name === 'first-flakes');
    const control = load(dry.workflow);
    const edit = load(trial.workflow);
    const prompt = g => g.nodes.find(n => n.id === 'p-fx').fields;
    assert.notEqual(prompt(control).text, prompt(edit).text);
    prompt(control).text = prompt(edit).text;
    assert.deepEqual(control, graph);
    outputs = [...dry.outputs.slice(0, 2), ...outputs];
    price += dry.models.filter(m => m.id !== 'fx').reduce((amt, m) => amt + m.costUsd, 0);
    for (const [control, result] of [[dry.outputs[1], outputs[2]], trials.at(-1).outputs.slice(1)]) {
      const { medianSpotsByThird, downward, upward } = result.measurements;
      assert.equal(medianSpotsByThird.length, 3);
      assert(medianSpotsByThird.every((n, i) => n > control.measurements.medianSpotsByThird[i]));
      assert(downward > upward);
    }
  } else if (slug === ads) {
    const selectedGraph = load(trial.workflow);
    const executable = g => g.nodes.filter(n => n.type !== 'comment');
    assert.deepEqual(executable(selectedGraph), executable(graph));
    assert.deepEqual(selectedGraph.links, graph.links);
    assert.equal(trial.inputSha256, current.uploads.src.sha256);
  } else {
    assert.equal(trial.sha256, workflowSha256);
  }
  assert.deepEqual(outputs.map(o => o.sha256), current.outputs.map(o => o.sha256), slug);
  assert.equal(money(price), money(current.costUsd), slug);
}
assert.deepEqual([cases, steps, total], [16, 41, money(2.5305)]);
for (const take of load(robot + '/scoreboard.json').runs) {
  const trial = second[robot].trials.find(t => t.name === take.run);
  assert.equal(take.graph_sha256, trial.sha256);
  assert.equal(take.metrics.sha256, trial.outputs.at(-1).sha256);
  assert.equal(take.points, Object.values(take.observed).filter(Boolean).length);
}
for (const slug of [gif, balloons]) {
  for (const trial of second[slug].trials.slice(1)) {
    for (const { measurements: m } of trial.outputs) {
      if (slug === gif) {
        assert.equal(m.frames, 7);
        assert.deepEqual(m.delayMs, Array(7).fill(150));
        assert(m.stationary && m.doubled && m.gentleJoin);
        assert.equal(m.animalPixels[0] + m.animalPixels.at(-1), 0);
      } else {
        // Bench slats can also cross the red pixel threshold. Keep raw
        // counts in the table and check the opening pair by eye.
        assert(m.roseAtLeastQuarter && m.stayedWithinEight && m.correctEnd);
        assert.equal(m.heldFrames, m.frames);
      }
    }
  }
}
console.log('✓ Gallery trials match the saved files, linked reports and selected runs');
