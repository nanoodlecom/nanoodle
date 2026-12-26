// Keep the earlier workflow and its own instructions together. A new card
// can have the same slug even if it demonstrates an entirely different task.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { alternates, beforeRunning, json, libraryWorkflows, samples, read as readExample } from './workflow-catalog.mjs';

export const earlierNotice = 'Earlier version. The current recipe may use different prompts or settings.';
export const previousGallery = new Map();
for (const [slug, saved] of Object.entries(json('../scripts/fixtures/previous-gallery.json'))) {
  const sample = samples.find(s => s.slug === slug);
  for (const row of [saved, ...(saved.alternates || [])]) {
    const name = row.id ? slug + '--' + row.id : slug;
    const current = row.id ? sample?.alternates?.find(a => a.id === row.id) : sample;
    assert(current && current.workflow !== row.workflow, name + ' needs a distinct current download');
    assert.equal(row.workflow, slug + (row.id ? '/alternates/' + row.id : '') + '/workflow.json');
    const file = 'gallery/' + row.workflow;
    const bytes = readExample(file);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), row.sha256, file + ' earlier download changed');
    const { task, first, also, check } = saved.card;
    const { title, edit } = row.id ? row : saved.card;
    const copy = { title, task, first, also, edit, check, caution: earlierNotice };
    assert(!previousGallery.has(name), name + ' duplicate earlier guide');
    previousGallery.set(name, { slug: name, file, graph: JSON.parse(bytes), copy, earlier: true });
  }
}
assert.equal(previousGallery.size, 5, 'Keep all earlier gallery downloads and their instructions');

// Test older public files from the pinned checkout against the last matching
// workflow, including the release before the five downloads retained above.
export function earlierGuides(dir, cards) {
  const published = json('../scripts/fixtures/earlier-guides.json');
  const read = name => JSON.parse(readFileSync(join(dir, name), 'utf8'));
  const previous = Object.assign({}, ...Object.values(read('library/catalog.json')));
  const retired = json('../scripts/fixtures/previous-library.json');
  const cases = [];
  function add(x, file, expected) {
    const graph = read(file);
    const digest = createHash('sha256').update(JSON.stringify(graph)).digest('hex');
    assert.equal(digest, expected, file + ' is not the earlier file');
    // Inline editor cards are parsed in a separate JavaScript context.
    const ids = g => g.nodes.map(n => [n.id, n.type]);
    if (x.previous) {
      // Compare with the last compatible version, never the replacement.
      const wiring = createHash('sha256').update(JSON.stringify([ids(graph), graph.links])).digest('hex');
      assert.equal(wiring, retired[x.slug].wiring, file + ' review earlier steps and connections');
      for (const id of [x.copy.first, ...(x.copy.also || [])]) assert(ids(graph).some(([n]) => n === id), file + ' missing ' + id);
    } else {
      const current = structuredClone(x.graph);
      assert.deepEqual(graph.links, current.links, file + ' review changed connections');
      assert.deepEqual(ids(graph), ids(current), file + ' review changed steps');
    }
    cases.push({ ...x, graph, earlier: true, file: join(dir, file) });
  }
  for (const [slug, row] of Object.entries(published.library)) {
    const current = libraryWorkflows.find(x => x.slug === slug);
    const old = previous[slug];
    assert.equal(old.first, row.first, slug + ' earlier opening instruction');
    assert.equal(beforeRunning(old), beforeRunning(row), slug + ' earlier warning');
    const { first, also, edit, worked } = retired[slug] || current.copy;
    const copy = { ...old, first, also, edit: row.edit || edit, worked };
    add({ ...current, slug, copy, previous: !!retired[slug], earlierNotice },
      'library/' + slug + '.json', row.digest);
  }
  for (const [slug, digest] of Object.entries(published.gallery)) {
    const alternate = alternates.find(x => x.slug === slug);
    const x = previousGallery.get(slug) || alternate || cards.find(c => c.slug === slug);
    const file = x.file || 'gallery/' + samples.find(s => s.slug === slug).workflow;
    add(x, file, digest);
  }
  assert.equal(cases.length, 113, 'previously published files');
  return [...cases, ...previousGallery.values()];
}
