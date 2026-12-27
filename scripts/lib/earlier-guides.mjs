// Keep the earlier workflow and its own instructions together. A new card
// can have the same slug even if it demonstrates an entirely different task.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { allAlternates, beforeRunning, json, libraryWorkflows, allSamples, archiveBySlug, read as readExample } from './workflow-catalog.mjs';

export const earlierNotice = 'Earlier version. The current recipe may use different prompts or settings.';
// The first group predates per-release links. Never send its readers to
// the replacement's run notes, even if both versions have the same slug.
const firstRecipes = 'cede783da813f2be2a6d402c8eb4ede7b64b8da5';
const secondRecipes = 'e73ce98c117c35d652573e73276ebc6b01e70530';
export const previousLibrary = json('../scripts/fixtures/previous-library.json');
for (const saved of Object.values(previousLibrary)) {
  saved.recipeRef ??= firstRecipes;
  assert([firstRecipes, secondRecipes].includes(saved.recipeRef), 'Unknown earlier recipe release');
}
for (const [ref, archived, replaced] of [[firstRecipes, 16, 11], [secondRecipes, 50, 13]]) {
  const rows = Object.values(previousLibrary).filter(saved => saved.recipeRef === ref);
  assert.equal(rows.filter(saved => saved.archived).length, archived, ref + ' unlisted downloads');
  assert.equal(rows.filter(saved => !saved.archived).length, replaced, ref + ' replaced downloads');
}
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const ids = graph => graph.nodes.map(n => [n.id, n.type]);
function checkWiring(slug, graph, file) {
  const saved = previousLibrary[slug];
  assert.equal(sha(JSON.stringify([ids(graph), graph.links])), saved.wiring, file + ' review earlier steps and connections');
  for (const id of [saved.first, ...(saved.also || [])]) assert(graph.nodes.some(n => n.id === id), file + ' missing ' + id);
}

export const previousGallery = new Map();
for (const [slug, saved] of Object.entries(json('../scripts/fixtures/previous-gallery.json'))) {
  const sample = allSamples.find(s => s.slug === slug);
  for (const row of [saved, ...(saved.alternates || [])]) {
    const name = row.id ? slug + '--' + row.id : slug;
    const current = row.id ? sample?.alternates?.find(a => a.id === row.id) : sample;
    assert(current && current.workflow !== row.workflow, name + ' needs a distinct current download');
    assert.equal(row.workflow, slug + (row.id ? '/alternates/' + row.id : '') + '/workflow.json');
    const file = 'gallery/' + row.workflow;
    const bytes = readExample(file);
    assert.equal(sha(bytes), row.sha256, file + ' earlier download changed');
    const { task, first, also, check } = saved.card;
    const { title, edit } = row.id ? row : saved.card;
    const copy = { title, task, first, also, edit, check, caution: earlierNotice };
    // An archived gallery can have a newer result than this download.
    // The original image and video comparisons used entirely different scenes.
    if (archiveBySlug.has(slug)) {
      copy.thumb = row.id ? 'examples/gallery/' + current.preview : saved.card.thumb;
      assert(copy.thumb.startsWith('examples/gallery/' + slug + '/') && !copy.thumb.includes('..'), name);
      assert(readExample(copy.thumb.slice('examples/'.length)).length, name + ' missing earlier preview');
    }
    assert(!previousGallery.has(name), name + ' duplicate earlier guide');
    const graph = JSON.parse(bytes);
    const entry = { slug: name, file, graph, copy, earlier: true };
    // The sale poster was also distributed as a library recipe. Recognize
    // both downloads with one guide only when the exact graph and edits agree.
    const shared = previousLibrary[name];
    if (shared && shared.digest === sha(JSON.stringify(graph))) {
      assert(!shared.archived, name + ' shared recipe should have a current edition');
      for (const field of ['first', 'also', 'edit']) assert.deepEqual(copy[field], shared[field], name + ' old ' + field);
      Object.assign(copy, { guide: true, worked: shared.worked, caution: beforeRunning(shared) });
      Object.assign(entry, { previous: true, recipeRef: shared.recipeRef, earlierNotice });
    }
    previousGallery.set(name, entry);
  }
}

// Compare the actual published downloads and instructions against the
// retained digests. This checkout includes both new archives and replacements.
export function previousLibraryGuides(dir) {
  const read = name => readFileSync(join(dir, 'library', name + '.json'));
  const catalog = Object.assign({}, ...Object.values(JSON.parse(read('catalog'))));
  const cases = [];
  for (const [slug, saved] of Object.entries(previousLibrary)) {
    if (saved.recipeRef !== secondRecipes) continue;
    const file = join(dir, 'library', slug + '.json');
    const bytes = read(slug), graph = JSON.parse(bytes), copy = catalog[slug];
    assert.equal(sha(bytes), copy.sha256, file + ' changed bytes');
    assert.equal(sha(JSON.stringify(graph)), saved.digest, file + ' changed graph');
    checkWiring(slug, graph, file);
    for (const key of ['first', 'also', 'edit', 'revision', 'caution', 'worked']) {
      assert.deepEqual(saved[key], copy[key], slug + ' previous ' + key);
    }
    cases.push({ slug, file, graph, copy, earlier: true, previous: true, earlierNotice,
      archived: !!saved.archived, recipeRef: secondRecipes });
  }
  return cases;
}

// Test the earlier release separately. Its graphs can predate the worked
// examples and have different first steps or cost warnings.
export function earlierGuides(dir, cards) {
  const published = json('../scripts/fixtures/earlier-guides.json');
  const read = name => JSON.parse(readFileSync(join(dir, name), 'utf8'));
  const previous = Object.assign({}, ...Object.values(read('library/catalog.json')));
  const cases = [];
  function add(x, file, expected) {
    const graph = read(file);
    const digest = sha(JSON.stringify(graph));
    assert.equal(digest, expected, file + ' is not the earlier file');
    // Inline editor cards are parsed in a separate JavaScript context.
    if (x.previous) {
      checkWiring(x.slug, graph, file);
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
    const saved = previousLibrary[slug];
    const { first, also, edit, worked } = saved || current.copy;
    const copy = { ...old, first, also, edit: row.edit || edit, worked };
    add({ ...current, slug, copy, previous: !!saved, recipeRef: saved?.recipeRef, earlierNotice },
      'library/' + slug + '.json', row.digest);
  }
  for (const [slug, digest] of Object.entries(published.gallery)) {
    const alternate = allAlternates.find(x => x.slug === slug);
    const archived = archiveBySlug.get(slug);
    const x = previousGallery.get(slug) || alternate || cards.find(c => c.slug === slug) ||
      (archived && { slug, copy: archived.card, graph: json('gallery/' + archived.sample.workflow) });
    assert(x, slug + ' needs a current or archived walkthrough');
    const file = x.file || 'gallery/' + allSamples.find(s => s.slug === slug).workflow;
    add(x, file, digest);
  }
  assert.equal(cases.length, 113, 'previously published files');
  return [...cases, ...previousGallery.values()];
}
