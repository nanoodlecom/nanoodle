#!/usr/bin/env node
// Exercise the task finder and verify the shortcuts without making model calls.
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { galleryStarters, displayedSamples, json, read } from './lib/workflow-catalog.mjs';
import { modelCount, sources, tasks } from './lib/gallery-tasks.mjs';
import { sampleType } from './lib/gallery-editorial.mjs';
import { rankTasks } from '../examples/gallery/task-search.js';

const html = read('gallery/index.html');
const entries = html.match(/<li data-type="[^"]+"[^>]*>.*?<\/li>/g);
const rows = displayedSamples.map(sample => {
  const { slug } = sample;
  const { goal, from, material, result, terms } = tasks[slug];
  assert(from.every(source => Object.hasOwn(sources, source)), slug);
  const entry = entries.find(line => line.includes('href="#' + slug + '"'));
  assert(entry?.includes('<strong>' + goal + '</strong>'), slug);
  assert(entry.includes('data-from="' + from.join(' ') + '"'), slug);
  const search = entry.match(/data-search="([^"]+)"/)[1];
  return { slug, goal, terms, outcome: material + ' → ' + result, type: sampleType(sample), from: from.join(' '), search };
});
assert.equal(rows.length, 24);
assert.deepEqual(Object.keys(tasks).sort(), rows.map(r => r.slug).sort());
const jobs = (q, from, output) => rankTasks(rows, { q, from, output }).map(({ row }) => row.slug);
for (const row of rows) {
  assert.equal(jobs(row.goal)[0], row.slug, row.goal);
  for (const input of row.from.split(' ')) assert(jobs('', input, row.type).includes(row.slug));
}
assert.deepEqual(jobs('', 'video'), ['add-snow-to-a-clip', 'tiny-world-film']);
assert.deepEqual(jobs('', 'model', 'model3d'), ['mesh-diet']);
assert.deepEqual(jobs('mesh diet', '', 'audio'), []);
assert.deepEqual(jobs('ZZ-Unlisted-ZZ'), []);
assert(rankTasks(rows, { q: 'GLB triangle count skeleton' })[0].partial);
assert.equal(rankTasks(rows, { q: 'GLB triangle count' })[0].partial, false);
assert.deepEqual(jobs('  MESH  Diet '), ['mesh-diet']);
assert.equal(jobs('Foley', 'video')[0], 'tiny-world-film');
assert.equal(jobs('SVG', 'image')[0], 'sketch-to-svg');
assert.equal(jobs('fix scratches')[0], 'restore-the-photo');
assert.equal(jobs('sleeve')[0], 'sketch-to-svg');
assert.equal(jobs('aperture')[0], 'one-prompt-looping-gif');
assert.equal(jobs('lamp')[0], 'idea-to-3d-model');
assert.equal(jobs('bounce')[0], 'blockout-to-shot');
assert.equal(jobs('laundromat')[0], 'day-to-night');
assert.equal(jobs('text to GIF')[0], 'one-prompt-looping-gif');
assert.equal(jobs('windmill', 'text', 'game')[0], 'build-a-3d-game');
assert.equal(jobs('Hyper3D Lowpoly')[0], 'mesh-diet');
assert.equal(jobs('3D', 'image', 'model3d').length, 2);
assert.deepEqual(jobs(''), displayedSamples.map(s => s.slug), 'search changed the default order');

// These steps deliberately bypass setup. A valid wire to the wrong port
// (e.g. swapping the two endpoints) still changes what the starter does.
const connections = {
  'add-snow-to-a-clip': 'plain>fx.video p-fx>fx.prompt',
  'bilingual-tea-poster': 'event>details.a when>details.b details>lines.a venue>lines.b design>assemble.a lines>assemble.b assemble>poster.prompt',
  'creator-ad': 'script>voice.prompt photo>ad.image voice>ad.audio',
  'day-to-night': 'day>clip.image night>clip.endframe p-move>clip.prompt',
  'mesh-diet': 'src>diet.model',
  'photo-to-game-ready-mesh': 'src>mesh.image',
  'photo-to-video': 'photo>n3.image n8>n3.prompt',
  'radio-play': 'cast>combine.a dialogue>combine.b combine>voice.prompt',
  'sketch-to-svg': 'src>vec.image',
  'tiny-world-film': 'silent>n5.video cues>n5.prompt',
};
const outputs = { text: 'text', join: 'text', upload: 'image', vupload: 'video', mupload: 'model', tts: 'audio' };
let before = 0, after = 0;
assert.deepEqual(galleryStarters.map(s => s.slug).sort(), Object.keys(connections).sort());
for (const { slug, file, graph, copy } of galleryStarters) {
  const sample = displayedSamples.find(s => s.slug === slug);
  const full = json('gallery/' + sample.workflow);
  const panel = html.split('<section id="' + slug + '"')[1].split('</section>')[0];
  const href = panel.match(/class="button starter-open" href="https:\/\/nanoodle\.com\/#g=([\w-]+)"/)[1];
  assert.equal(gunzipSync(Buffer.from(href, 'base64url')).toString(), read(file), slug + ' download differs from editor');
  assert(panel.includes('href="' + slug + '/starter.json" download'), slug);
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const wires = graph.links.map(({ from, to }) => {
    assert.equal(from.port, outputs[nodes.get(from.node).type], slug + ' source port');
    return from.node + '>' + to.node + '.' + to.port;
  });
  assert.deepEqual(wires.sort(), connections[slug].split(' ').sort(), slug);
  assert.equal(graph.nodes.find(n => n.type === 'comment').fields.text, [copy.title, copy.task, copy.check].join('\n\n'), slug);
  for (const id of [copy.first, ...(copy.also || [])]) {
    const { type, fields } = nodes.get(id);
    assert(['upload', 'vupload', 'mupload', 'text'].includes(type), slug + ' first edit');
    if (type !== 'text') assert.equal(fields[outputs[type]], '', slug + ' should start with an empty upload');
  }
  for (const node of graph.nodes.filter(n => n.fields.model)) {
    assert(full.nodes.some(n => n.type === node.type && n.fields.model === node.fields.model), slug + ' changed model');
  }
  const steps = modelCount(graph);
  assert.equal(steps, slug === 'creator-ad' ? 2 : 1, slug);
  assert(panel.includes(steps + ' model step' + (steps === 1 ? '' : 's') + ' instead of ' + modelCount(full)));
  before += modelCount(full);
  after += steps;
}
assert.deepEqual([before, after], [30, 11]);
console.log('✓ 24 task links, 10 portable starters, 30 → 11 configured model steps');
