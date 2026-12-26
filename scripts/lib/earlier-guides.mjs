// Use the public JSON from the earlier revision as test data only.
// The current editor must open the old graph without substituting the new one.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { alternates, beforeRunning, json, libraryWorkflows, samples } from './workflow-catalog.mjs';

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
    add({ ...current, slug, copy, previous: !!retired[slug], earlierNotice: 'Earlier version. The current recipe may use different prompts or settings.' },
      'library/' + slug + '.json', row.digest);
  }
  for (const [slug, digest] of Object.entries(published.gallery)) {
    const alternate = alternates.find(x => x.slug === slug);
    const x = alternate || cards.find(c => c.slug === slug);
    const file = alternate?.file || 'gallery/' + samples.find(s => s.slug === slug).workflow;
    add(x, file, digest);
  }
  assert.equal(cases.length, 113, 'previously published files');
  return cases;
}
