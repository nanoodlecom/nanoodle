#!/usr/bin/env node
// Offline: the listed model is the called model. The three Seedance gallery
// flows pin Seedance 1.0 Lite in every runnable listing (graph.json,
// workflow.json, and the editor's embedded copy) after Seedance 1.5 Pro was
// retired upstream. samples.json's models list labels the listed graph (the
// check-example-results invariant); the sampled run's provenance — the model
// that actually produced the saved media and reported cost — lives in
// run.json, the media credits, and the workflow note's disclosure.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseExamples } from './check-example-models.mjs';
const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8');
const samples = JSON.parse(read('examples/gallery/samples.json'));
const examples = parseExamples(read('index.html'));
for (const slug of ['blockout-to-shot', 'same-shot-three-looks', 'product-photo-to-hero-ad']) {
  const sample = samples.find(s => s.slug === slug);
  const original = read(`examples/gallery/${slug}/graph.json`);
  assert.equal(createHash('sha256').update(original).digest('hex'), sample.graphSha256);
  // The models list labels the listed graph: the called model, not the retired one.
  assert.ok(sample.models.includes('seedance-lite-video'));
  assert.ok(!sample.models.includes('bytedance-seedance-v1.5-pro'));
  assert.match(sample.workflowNote, /pins catalog-supported Seedance 1\.0 Lite/);
  assert.match(sample.workflowNote, /since-retired Seedance 1\.5 Pro/);
  assert.match(sample.workflowNote, /has not been sampled/);
  const graph = JSON.parse(original);
  const workflow = JSON.parse(read('examples/gallery/'+sample.workflow));
  assert.deepEqual(graph.nodes, workflow.nodes);
  assert.deepEqual(graph.links, workflow.links);
  for (const doc of [graph, examples.find(e => e.slug === slug).graph]) {
    const videos = doc.nodes.filter(n => n.type === 'ivideo');
    assert.equal(videos.length, 1);
    const f = videos[0].fields;
    assert.equal(f.model, 'seedance-lite-video');
    assert.equal(f.resolution, '720p');
    assert.equal(f.duration, '5');
    assert.equal(JSON.stringify(f.modelOpts), '{}');
  }
}
console.log('✓ Seedance gallery: every listing pins Seedance 1.0 Lite (the called model); sampled-run provenance disclosed in the note; replacement unsampled');
