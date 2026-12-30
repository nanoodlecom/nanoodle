#!/usr/bin/env node
// Compare the ranked gallery with the reviews, saved runs and guides. No browser or network.
import assert from 'node:assert/strict';
import { briefs, recordedCards as cards } from './lib/workflow-catalog.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chart, compareRows, csvText, esc, scoreRow } from './lib/ranking.mjs';
import { readView, selectRecipes, terms, viewQuery } from '../examples/library/ranking/ranking.js';

const file = path => new URL('../' + path, import.meta.url);
const read = path => readFileSync(file(path), 'utf8');
execFileSync(process.execPath, [fileURLToPath(file('scripts/sync-gallery-ranking.mjs')), '--check']);
const reviews = JSON.parse(read('scripts/evidence/2026-12-27/ratings.json'));
const utilityReviews = JSON.parse(read('scripts/evidence/2026-12-27/utility/reviews.json'));
const samples = JSON.parse(read('examples/gallery/samples.json'));
const gallery = read('examples/gallery/index.html');
const html = read('examples/gallery/ranking/index.html');
const csv = read('examples/gallery/ranking/ranking.csv');
const report = 'scripts/evidence/2026-12-27/README.md';
for (const link of [report, 'scripts/evidence/2026-12-27/utility/README.md']) {
  assert(html.includes('href="https://github.com/nanoodlecom/nanoodle/blob/main/' + link + '"') && existsSync(file(link)), link);
}
assert(html.includes('href="ranking.csv" download'));
assert(html.includes('src="/examples/library/ranking/ranking.js"'));
assert.equal(reviews.filter(r => r.retired).length, 12);

// Original positions, instructions and direct links survive curation.
const full = reviews.map(scoreRow).sort(compareRows);
const original = read(report);
const history = [['Rank', 'Example', 'Score out of 40', 'Fun', 'Use', 'Idea', 'Works', 'Why', 'Saved example', 'Guide', 'ID', 'Decision']];
for (const [i, row] of full.entries()) {
  const { slug, title, score, values, reason, retired } = row;
  const guide = 'https://nanoodle.com/guide/examples/' + slug;
  const result = retired ? guide + '#result' : 'https://nanoodle.com/examples/gallery/#' + slug;
  if (retired) {
    const saved = JSON.parse(read('examples/gallery/' + slug + '/archive.json'));
    assert.equal(saved.card.title, title);
    assert.equal(saved.reason, reason);
    assert(!Object.hasOwn(cards, slug), slug);
  }
  const line = [i + 1, '[' + title + '](' + result + ')', score, ...values, reason];
  assert(original.includes('| ' + line.join(' | ') + ' |'), slug + ' original review');
  history.push([i + 1, title, score, ...values, reason, result, guide, slug, retired ? 'Archived' : 'Kept']);
}
assert.equal(read('scripts/evidence/2026-12-27/ranking.csv'), csvText(history));
assert(gallery.replaceAll('&amp;', '&').includes('href="/examples/gallery/ranking/?sort=utility&order=desc"'));
assert(read('sitemap.xml').includes('<loc>https://nanoodle.com/examples/gallery/ranking/</loc>'));

// The eight newer retirements had live ranking links. Verify the saved result for each.
const previous = reviews.filter(row => !row.retired);
assert.deepEqual(utilityReviews.map(r => r.slug).sort(), previous.map(r => r.slug).sort());
const archived = utilityReviews.filter(r => r.retired);
assert.equal(archived.length, 8);
assert.equal(html.match(/class="archived-result"/g)?.length, archived.length);
for (const { slug } of archived) {
  const guide = 'guide/examples/' + slug;
  assert(html.includes('<a class="archived-result" id="' + slug + '" href="/' + guide + '#result">'), slug);
  assert(read(guide + '.html').includes('id="result"'), slug);
  assert(!Object.hasOwn(cards, slug) && !html.includes('<li id="' + slug + '"'), slug);
  assert.equal(JSON.parse(read('examples/gallery/' + slug + '/archive.json')).card.title,
    previous.find(row => row.slug === slug).title);
}

// Recompute the three retained averages from the frozen reviews and utility from the new pair.
const rescored = utilityReviews.map(row => {
  const prior = previous.find(r => r.slug === row.slug);
  const [fun, , originality, results] = prior.ratings[0].map((n, i) => (n + prior.ratings[1][i]) / 2);
  const utility = (row.ratings[0] + row.ratings[1]) / 2;
  const score = fun + utility + 3 * Math.max(fun, utility) + 2 * originality + 3 * results;
  return { ...row, title: prior.title, fun, utility, originality, results, score, text: terms([row.goal, prior.title, row.slug].join(' ')) };
});
const byScore = (a, b) => a.score - b.score || a.results - b.results || a.originality - b.originality ||
  Math.max(a.fun, a.utility) - Math.max(b.fun, b.utility) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
const columns = ['Rank', 'Example', 'Score out of 40', 'Fun', 'Use', 'Idea', 'Works', 'Why', 'Saved example', 'Guide', 'ID', 'Goal'];
const decisions = [[...columns, 'Use A', 'Use B', 'Decision']];
for (const [i, row] of rescored.sort((a, b) => a.utility - b.utility || byScore(a, b)).entries()) {
  const guide = 'https://nanoodle.com/guide/examples/' + row.slug;
  const result = row.retired ? guide + '#result' : 'https://nanoodle.com/examples/gallery/#' + row.slug;
  decisions.push([i + 1, row.title, row.score, row.fun, row.utility, row.originality, row.results, row.reason,
    result, guide, row.slug, row.goal, ...row.ratings, row.retired ? 'Archived' : 'Kept']);
}
assert.equal(read('scripts/evidence/2026-12-27/utility/ranking.csv'), csvText(decisions));

const expected = rescored.filter(row => !row.retired).sort(byScore);
const rows = [...html.matchAll(/<li id="([a-z0-9-]+)"[^>]*data-rank="(\d+)" data-score="([\d.]+)">([\s\S]*?)<\/li>/g)];
assert.equal(rows.length, 24);
assert.deepEqual(rows.map(match => match[1]).sort(), samples.map(row => row.slug).sort());
const lines = [columns];
for (const [i, [, slug, rank, score, body]] of rows.entries()) {
  const item = expected[i];
  item.rank = i + 1;
  assert.equal(slug, item.slug);
  assert.equal(+rank, item.rank);
  assert.equal(+score, item.score);
  const values = [item.fun, item.utility, item.originality, item.results];
  assert.deepEqual([...body.matchAll(/<meter [^>]*value="([\d.]+)">/g)].map(m => +m[1]), values, slug);
  assert(body.includes('<h2>' + esc(item.goal) + ' <span class="sample-title">' + esc(cards[slug].title) + '</span></h2>'), slug);
  assert(body.includes('<p>' + esc(item.reason) + '</p>'), slug);
  assert(body.includes('src="/' + cards[slug].thumb + '"') && existsSync(file(cards[slug].thumb)), slug);
  const result = '/examples/gallery/#' + slug, guide = '/guide/examples/' + slug;
  const target = briefs[slug] ? result + '--recorded' : result;
  assert(gallery.includes('id="' + target.split('#')[1] + '"'));
  assert(body.includes('href="#' + slug + '"') && body.includes('href="' + target + '"') && body.includes('href="' + guide + '"'), slug);
  assert(gallery.includes('<section id="' + slug + '"') && existsSync(file(guide.slice(1) + '.html')), slug);
  lines.push([item.rank, item.title, item.score, ...values, item.reason, 'https://nanoodle.com' + result, 'https://nanoodle.com' + guide, slug, item.goal]);
}
assert.equal(csv, csvText(lines));
assert.equal(csvText([['A "quote", here', 3.5]]), '"A ""quote"", here",3.5\n');
const mid = rows.length / 2;
assert(html.includes('Median <b>' + (expected[mid - 1].score + expected[mid].score) / 2 + '</b>'));
assert(chart([{ rank: 1, score: 10 }, { rank: 2, score: 11.5 }]).includes('Median <b>10.75</b>'));
assert.throws(() => scoreRow({ ratings: [[0, 0, 1, 2], [0, 0, 1, 5]] }));
const tied = ['z', 'a'].map(slug => scoreRow({ slug, ratings: [[4, 2, 3, 3], [2, 4, 3, 4]] }));
assert.equal(tied[0].score, 31.5);
assert.equal(tied.sort(compareRows)[0].slug, 'a');

// Exercise the shared controller on both extremes and on a saved search.
for (const metric of ['score', 'fun', 'utility', 'originality', 'results']) {
  const low = selectRecipes(expected, readView(new URLSearchParams({ sort: metric })));
  assert.equal(low.length, expected.length);
  assert(low.every((r, i) => i === 0 || low[i - 1][metric] <= r[metric]));
  const high = selectRecipes(expected, readView(new URLSearchParams({ sort: metric, order: 'desc' })));
  assert.deepEqual(high, low.reverse());
}
for (const q of [expected.at(-1).title, expected.at(-1).goal]) {
  const view = readView(new URLSearchParams({ q, sort: 'utility', order: 'desc' }));
  assert.deepEqual(readView(new URLSearchParams(viewQuery(view))), view);
  assert(selectRecipes(expected, view).includes(expected.at(-1)));
}
console.log('Gallery ranking verified for ' + rows.length + ' saved examples, ' + rescored.length + ' utility reviews and ' + full.length + ' original reviews');
