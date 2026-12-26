#!/usr/bin/env node
// Offline: supported rerun pins must not rewrite the evidence from original runs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseExamples } from './check-example-models.mjs';
const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8');
const sha = data => createHash('sha256').update(data).digest('hex');
const samples = JSON.parse(read('examples/gallery/samples.json'));
const examples = parseExamples(read('index.html'));
const looks = 'same-shot-three-looks';

function checkLite(graph) {
  const videos = graph.nodes.filter(n => n.type === 'ivideo');
  assert.equal(videos.length, 1);
  const f = videos[0].fields;
  assert.equal(f.model, 'seedance-lite-video');
  assert.equal(f.resolution, '720p');
  assert.equal(f.duration, '5');
  assert.equal(JSON.stringify(f.modelOpts), '{}');
}

function checkPrint(graph) {
  // Array.from normalizes the editor's vm arrays before strict comparisons.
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

for (const slug of ['blockout-to-shot', 'same-shot-three-looks', 'product-photo-to-hero-ad']) {
  const sample = samples.find(s => s.slug === slug);
  const original = read(`examples/gallery/${slug}/graph.json`);
  assert.equal(sha(original), sample.graphSha256);
  assert.ok(JSON.parse(original).nodes.some(n => n.fields?.model === 'bytedance-seedance-v1.5-pro'));
  assert.ok(sample.models.includes('bytedance-seedance-v1.5-pro'));
  const current = read('examples/gallery/' + sample.workflow);
  assert.equal(sha(current), sample.workflowSha256);
  const graphs = [JSON.parse(current), examples.find(e => e.slug === slug).graph];
  if (slug === looks) {
    // Keep both the sampled Pro clip and the previous Lite rerun intact.
    const clip = sample.outputs.find(o => o.kind === 'video');
    assert.equal(clip.src, looks + '/ambient.mp4');
    assert.equal(sha(readFileSync(new URL('../examples/gallery/' + clip.src, import.meta.url))), clip.sha256);
    const previous = JSON.parse(read('scripts/fixtures/previous-gallery.json'))[looks];
    const archive = read('examples/gallery/' + previous.workflow);
    assert.equal(sha(archive), previous.sha256);
    checkLite(JSON.parse(archive));
    graphs.forEach(checkPrint);
  } else {
    assert.match(sample.workflowNote, /replacement has not been sampled/);
    graphs.forEach(checkLite);
  }
}
console.log('✓ Preserved three Seedance originals, two current Lite workflows, the previous Lite download and the new three-image print');
