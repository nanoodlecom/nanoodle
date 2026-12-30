#!/usr/bin/env node
// Offline: supported rerun pins must not rewrite the evidence from original runs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { allSamples, openWorkflow } from './lib/workflow-catalog.mjs';
import { createHash } from 'node:crypto';
import { parseExamples } from './check-example-models.mjs';
import { previousGallery } from './lib/earlier-guides.mjs';
const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8');
const sha = data => createHash('sha256').update(data).digest('hex');
const examples = parseExamples(read('index.html'));
const looks = 'same-shot-three-looks';

function checkLite(graph) {
  const videos = graph.nodes.filter(n => n.type === 'ivideo');
  assert.equal(videos.length, 1);
  const f = videos[0].fields;
  assert.equal(f.model, 'seedance-lite-video');
  assert.equal(f.resolution, '720p');
  assert.equal(f.duration, '5');
  assert.deepEqual(f.modelOpts, {});
}

function checkPrint(graph) {
  const active = graph.nodes.filter(n => !['text', 'comment'].includes(n.type));
  assert.deepEqual(Array.from(active, n => [n.id, n.type]).sort(), [
    ['n2', 'image'], ['n3', 'edit'], ['n4', 'edit'], ['n5', 'composite'],
  ], 'the print requires one generation, two edits and a local composite');
  const print = active.find(n => n.id === 'n5');
  assert.equal(print.fields.layout, 'row');
  assert(!print.fields.model, 'the composite must run locally');
  for (const node of active.filter(n => n !== print)) assert.equal(node.fields.model, 'meta/muse-image-2');
  const wires = graph.links.filter(l => l.from.port === 'image' || l.to.port.startsWith('image'));
  assert.deepEqual(Array.from(wires, l => [l.from.node, l.from.port, l.to.node, l.to.port]).sort(), [
    ['n2', 'image', 'n3', 'image'], ['n2', 'image', 'n5', 'image'],
    ['n3', 'image', 'n4', 'image'], ['n3', 'image', 'n5', 'image2'],
    ['n4', 'image', 'n5', 'image3'],
  ], 'each edit must use the previous result and the composite must show all three in order');
}

function checkBlockout(graph) {
  const nodes = graph.nodes.filter(n => n.type !== 'comment');
  assert.deepEqual(nodes.map(n => [n.id, n.type]).sort(), [
    ['blockout', 'image'], ['idea', 'text'], ['look', 'edit'], ['motion', 'text'],
    ['palette', 'text'], ['shot', 'ivideo'],
  ], 'blockout uses three direct prompts and exactly three paid steps');
  for (const n of nodes.filter(n => n.type === 'text')) assert(n.fields.text.trim(), n.id);
  assert.deepEqual(graph.links.map(({ from, to }) => [from.node, from.port, to.node, to.port]).sort(), [
    ['blockout', 'image', 'look', 'image'],
    ['idea', 'text', 'blockout', 'prompt'],
    ['look', 'image', 'shot', 'image'],
    ['motion', 'text', 'shot', 'prompt'],
    ['palette', 'text', 'look', 'prompt'],
  ], 'paint the blockout and animate the painted result');
  for (const id of ['blockout', 'look']) {
    const { model, size } = nodes.find(n => n.id === id).fields;
    assert.equal(model, 'meta/muse-image-2');
    assert.equal(size, '16:9');
  }
  const shot = nodes.find(n => n.id === 'shot').fields;
  assert.equal(shot.model, 'tbc/mischief-1');
  assert.equal(shot.duration, '3');
  assert.equal(shot.resolution, '480p');
  assert.deepEqual(shot.modelOpts, {});
  assert.deepEqual(shot.loras, []);
}

for (const slug of ['blockout-to-shot', 'same-shot-three-looks', 'product-photo-to-hero-ad']) {
  const sample = allSamples.find(s => s.slug === slug);
  const original = read('examples/gallery/' + slug + '/graph.json');
  assert.equal(sha(original), sample.graphSha256);
  const pro = JSON.parse(original).nodes.filter(n => n.type === 'ivideo');
  assert.equal(pro.length, 1);
  assert.equal(pro[0].fields.model, 'bytedance-seedance-v1.5-pro');
  assert.ok(sample.models.includes('bytedance-seedance-v1.5-pro'));
  const current = read('examples/gallery/' + sample.workflow);
  assert.equal(sha(current), sample.workflowSha256);
  const graph = JSON.parse(current);
  const editor = examples.find(e => e.slug === slug);

  if (slug === 'product-photo-to-hero-ad') {
    assert.equal(editor, undefined, 'archived ad is still on the shelf');
    const page = read('guide/examples/' + slug + '.html');
    const link = page.match(/<a class="primary" href="https:\/\/nanoodle\.com\/#g=([\w-]+)"/);
    assert(link, 'missing archived ad workflow link');
    assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(link[1], 'base64url'))), graph);
    assert.match(sample.workflowNote, /replacement has not been sampled/);
    checkLite(graph);
    continue;
  }

  const active = openWorkflow(sample);
  const bytes = read('examples/gallery/' + active.workflow);
  assert.equal(sha(bytes), active.workflowSha256);
  const editable = JSON.parse(bytes);
  assert.deepEqual(structuredClone(editor.graph), editable, slug + ' editor and download disagree');
  // Keep the sampled Pro clip and each retired Lite download intact.
  const clip = sample.outputs.find(o => o.kind === 'video');
  assert.equal(clip.src, slug + (slug === looks ? '/ambient.mp4' : '/shot.mp4'));
  assert.equal(sha(readFileSync(new URL('../examples/gallery/' + clip.src, import.meta.url))), clip.sha256);
  const previous = previousGallery.get(slug);
  assert.equal(previous.file, 'gallery/' + slug + '/workflow.json');
  checkLite(previous.graph);
  if (slug === looks) {
    checkPrint(graph);
  } else {
    assert.equal(sample.workflow, slug + '/2026-12-26/workflow.json');
    assert.doesNotMatch(sample.workflowNote, /replacement has not been sampled/);
    checkBlockout(graph);
    checkBlockout(editable);
  }
}
console.log('✓ Three original Pro runs, two archived Lite workflows, one unlisted Lite download, the print and the new blockout shot');
