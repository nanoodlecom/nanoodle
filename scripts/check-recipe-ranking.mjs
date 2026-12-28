#!/usr/bin/env node
// Verify both editorial snapshots and their published destinations offline.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readView, selectRecipes, terms, viewQuery } from '../examples/library/ranking/ranking.js';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const { rows, reviewed, original, retired, updated, priorTrials } = JSON.parse(read('scripts/fixtures/recipe-ranking.json'));
const rechecks = JSON.parse(read('scripts/fixtures/recipe-rechecks.json'));
assert.equal(reviewed, '2026-12-26');
assert.equal(original, 'e73ce98c117c35d652573e73276ebc6b01e70530');
assert.equal(rows.length, 161);
assert.equal(new Set(rows.map(r => r.slug)).size, 161);
assert.deepEqual([retired.length, updated.length, priorTrials.length], [50, 13, 12]);
assert.equal(new Set([...retired, ...updated, ...priorTrials]).size, 75);
assert.deepEqual(rechecks.map(r => r.slug).sort(), [...updated].sort());
for (const slug of [...retired, ...updated, ...priorTrials]) assert(rows.some(r => r.slug === slug), slug);
for (const { slug, title, category, reason, ratings } of [...rows, ...rechecks]) {
  assert.match(slug, /^[a-z0-9-]+$/);
  assert(title && category && reason?.length > 40, slug);
  assert.deepEqual(ratings.map(r => r.length), [4, 4]);
  assert(ratings.flat().every(n => Number.isInteger(n) && n >= 0 && n <= 4), slug);
}
execFileSync(process.execPath, [fileURLToPath(new URL('sync-recipe-ranking.mjs', import.meta.url)), '--check']);
const library = read('examples/library/index.html');
const history = JSON.parse(read('scripts/fixtures/previous-library.json'));
const catalog = Object.assign({}, ...Object.values(JSON.parse(read('examples/library/catalog.json'))));
const base = '/examples/library/ranking/';
const repo = 'https://github.com/nanoodlecom/awesome-noodles/blob/';
assert(library.includes('href="' + base + '"'), 'Run node scripts/sync-workflow-pages.mjs');
assert.equal(library.match(/href="\/examples\/library\/play\/"/g)?.length, 1);
for (const path of ['', 'second-pass/']) {
  assert(library.includes('href="' + repo + 'main/evidence/2026-12-26/' + path + 'README.md"'));
}
const playable = [
  'caption-the-clip', 'clock-check', 'contour-check', 'float-check', 'kanizsa-check', 'knight-check',
  'lens-check', 'life-check', 'morse-check', 'read-my-lips', 'reframe-the-clip',
];
const playerLinks = page => [...page.matchAll(/href="\/examples\/library\/play\/([a-z0-9-]+)\/"/g)].map(m => m[1]).sort();
assert.deepEqual(playerLinks(library), playable);

function verifyEdition(current, originals = []) {
  const path = base + (current ? 'current/' : '');
  const html = read('.' + path + 'index.html');
  const csv = read('.' + path + 'ranking.csv');
  // Pin the exact CSVs produced in awesome-noodles, including original ranks and tie breaks.
  const digest = current ? '180b819277e55dc1e2d8e642fa2d9e60ae8ddd9f061afd10ca700d268b084b13' : 'b53c4cf6e1539505e8db78a4773dfc6b11a179b2c41f14736cc4fb47dcd3582d';
  assert.equal(createHash('sha256').update(csv).digest('hex'), digest, path);
  assert.deepEqual(playerLinks(html), playable);
  assert(html.includes('href="ranking.csv" download'));
  assert(html.includes('/evidence/2026-12-26/ranking/README.md#reading-the-scores'));
  assert(html.includes('href="' + path + '" aria-current="page"'));
  assert(html.includes('href="' + base + (current ? '' : 'current/') + '"'));
  assert.equal(html.includes('value="retired"'), !current);
  if (current) {
    assert(html.includes('98 scores') && html.includes('rechecked'));
    assert(html.includes('/evidence/2026-12-26/second-pass/current.md'));
    assert(html.includes('/experiments/model-checks/README.md'));
    assert.deepEqual(html.match(/data-retired="([^"]+)"/)[1].split(' '), retired);
  }
  const entries = [...html.matchAll(/<li id="([^"]+)" data-status="([^"]+)"[^>]*data-rank="(\d+)" data-score="([\d.]+)">([\s\S]*?)<\/li>/g)];
  assert.equal(entries.length, current ? 111 : 161);
  if (current) assert.deepEqual(entries.map(m => m[1]).sort(), Object.keys(catalog).sort());
  return entries.map(([, slug, status, rank, score, body], i) => {
    const first = rows.find(r => r.slug === slug);
    const now = rechecks.find(r => r.slug === slug) || first;
    const { title, ratings } = current ? now : first;
    if (current) assert.equal(title, catalog[slug].title, slug);
    else assert.equal(slug, rows[i].slug);
    assert.equal(+rank, i + 1);
    assert.equal(status, retired.includes(slug) ? 'retired' : updated.includes(slug) ? 'updated' : 'kept', slug);
    assert(body.includes('href="#' + slug + '"'));
    assert(body.includes('href="' + repo + (current ? 'main' : original) + '/recipes/' + slug + '.md"'));
    assert.equal(library.includes('<article id="' + slug + '"'), status !== 'retired', slug);
    if (playable.includes(slug)) {
      const target = 'href="/examples/library/play/' + slug + '/"';
      assert(body.includes(target), slug);
      assert(library.split('<article id="' + slug + '"')[1].split('</article>')[0].includes(target), slug);
    }
    assert(body.includes('href="' + (status === 'retired' ? '/#library=' : '/examples/library/#') + slug + '"'));
    if (status !== 'kept') {
      assert.equal(history[slug].recipeRef, original, slug);
      assert.equal(!!history[slug].archived, status === 'retired', slug);
    }
    if (status === 'updated') {
      assert(body.includes('href="' + base + (current ? '' : 'current/') + '#' + slug + '"'), slug);
      if (current) assert(body.includes(originals.find(r => r.slug === slug).score + ' → ' + score), slug);
    }
    assert.equal(body.includes('href="' + repo + 'main/evidence/' + slug + '/README.md"'),
      status === 'updated' || priorTrials.includes(slug), slug);
    const values = [...body.matchAll(/<meter [^>]* value="([\d.]+)">/g)].map(match => +match[1]);
    assert.deepEqual(values, ratings[0].map((n, k) => (n + ratings[1][k]) / 2), slug);
    const [fun, utility, originality, results] = values;
    assert.equal(+score, fun + utility + 3 * Math.max(fun, utility) + 2 * originality + 3 * results, slug);
    return { slug, status, rank: +rank, score: +score, fun, utility, originality, results,
      text: terms([first.title, now.title, first.category, now.category, slug].join(' ')) };
  });
}

const originalItems = verifyEdition(false);
const activeItems = verifyEdition(true, originalItems);
assert.equal(activeItems.filter(r => r.status === 'kept').length, 98);
// Exercise the same URL parser, search and sort functions the page imports.
for (const items of [originalItems, activeItems]) {
  const current = items === activeItems;
  const view = query => readView(new URLSearchParams(query), current);
  const select = query => selectRecipes(items, view(query));
  assert.deepEqual(select('sort=bad&order=up&status=no'), items);
  assert.equal(select('status=retired').length, current ? 111 : 50);
  assert.equal(select('status=updated').length, 13);
  assert.equal(select('status=updated&sort=results&order=desc&q=CHECK+barCODE')[0].slug, 'barcode-check');
  for (const title of ['scanner read', 'shelf label']) assert.equal(select('q=' + title)[0].slug, 'barcode-check');
  const saved = 'sort=fun&order=desc&status=updated&q=clock';
  assert.equal(viewQuery(view(saved), !current), saved);
  assert.equal(viewQuery(view('status=retired'), true), '');
  if (!current) {
    assert.equal(select('status=retired&q=barcode').length, 0);
    assert.equal(select('q=raised-dot+word')[0].slug, 'braille-check');
    assert.equal(select('order=desc')[0].slug, 'anamorphosis-check');
  }
  for (const metric of ['score', 'fun', 'utility', 'originality', 'results']) {
    const low = select('sort=' + metric);
    assert.equal(low.length, items.length);
    assert(low.every((item, i) => !i || low[i - 1][metric] <= item[metric]));
    assert.deepEqual(select('sort=' + metric + '&order=desc'), low.reverse());
  }
}
console.log('Recipe rankings verified · 161 originals, 111 current, 13 rechecks, 25 measured recipes, 11 players');
