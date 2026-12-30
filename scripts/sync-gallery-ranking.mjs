#!/usr/bin/env node
// The original ratings stay frozen. Only utility changes in this round.
import assert from 'node:assert/strict';
import { briefs, recordedCards as cards } from './lib/workflow-catalog.mjs';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mediaLabels, sampleType } from './lib/gallery-editorial.mjs';
import { imageDimensions } from './lib/image-dimensions.mjs';
import { chart, compareRows, controls, csvText, esc, rankingHead, rankingRow, scoreRow, syncRanking } from './lib/ranking.mjs';

const file = path => new URL('../' + path, import.meta.url);
const json = path => JSON.parse(readFileSync(file(path), 'utf8'));
const reviewed = '2026-12-27';
const reviews = json('scripts/evidence/' + reviewed + '/ratings.json');
const utility = json('scripts/evidence/' + reviewed + '/utility/reviews.json');
const samples = json('examples/gallery/samples.json');
const reports = 'https://github.com/nanoodlecom/nanoodle/blob/main/scripts/evidence/' + reviewed + '/';
const site = 'https://nanoodle.com';

assert.equal(reviews.length, 44, 'Review all original gallery entries');
assert.equal(new Set(reviews.map(row => row.slug)).size, reviews.length, 'Duplicate gallery review');
for (const { slug, title, retired, reason } of reviews) {
  assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.equal(typeof retired, 'boolean', slug);
  assert(title?.trim() && reason?.trim(), 'Incomplete gallery review for ' + slug);
  if (cards[slug]) assert.equal(title, cards[slug].title, 'Check the reviewed title for ' + slug);
}
const previous = reviews.map(scoreRow).filter(row => !row.retired);
assert.deepEqual(utility.map(r => r.slug).sort(), previous.map(r => r.slug).sort(),
  'Recheck each previously listed example exactly once');
const rescored = utility.map(({ slug, ratings, reason, retired, goal }) => {
  const prior = previous.find(row => row.slug === slug);
  assert.equal(typeof retired, 'boolean', slug);
  assert(reason?.trim() && goal?.trim(), 'Missing task or utility review for ' + slug);
  assert(Array.isArray(ratings) && ratings.length === 2, 'Expected two utility ratings for ' + slug);
  const revised = prior.ratings.map(([fun, , idea, works], i) => [fun, ratings[i], idea, works]);
  const guide = '/guide/examples/' + slug;
  const result = retired ? guide + '#result' : '/examples/gallery/#' + slug;
  return scoreRow({ slug, title: prior.title, ratings: revised, reason, retired, goal, guide, result });
});
const active = rescored.filter(row => !row.retired);
assert.deepEqual(active.map(row => row.slug).sort(), samples.map(s => s.slug).sort(),
  'The active ranking must match examples/gallery/samples.json');
const ranked = active.sort(compareRows).map((row, i) => ({ ...row, rank: i + 1, status: 'kept' }));

function example(row) {
  const { slug, result, guide } = row;
  const sample = samples.find(s => s.slug === slug);
  const { thumb, task } = cards[slug];
  assert(thumb.startsWith('examples/gallery/' + slug + '/') && /^[a-zA-Z0-9_/-]+\.(webp|png|jpg|svg)$/.test(thumb),
    'Expected the local preview image for ' + slug);
  const size = imageDimensions(fileURLToPath(file(thumb)));
  const preview = `\n  <img class="preview" src="/${thumb}" alt="" ${size} loading="lazy" decoding="async">`;
  const category = mediaLabels[sampleType(sample)];
  const alias = [row.title, sample.title, task].join(' ');
  const tag = `<span class="sample-title">${esc(row.title)}</span>`;
  const target = briefs[slug] ? result + '--recorded' : result;
  return rankingRow({ ...row, category, title: row.goal }, [[target, 'View result'], [guide, 'Step-by-step guide']], { preview, alias, tag });
}

// Show a saved-result link only when a visitor follows a former ranking bookmark.
const redirects = rescored.filter(row => row.retired).map(({ slug, result }) =>
  `<a class="archived-result" id="${slug}" href="${result}">Open this archived example’s saved result</a>`);
const columns = ['Rank', 'Example', 'Score out of 40', 'Fun', 'Use', 'Idea', 'Works', 'Why', 'Saved example', 'Guide', 'ID', 'Goal'];
const fields = (r, i) => [i + 1, r.title, r.score, ...r.values, r.reason, site + r.result, site + r.guide, r.slug, r.goal];
const csv = csvText([columns, ...ranked.map(fields)]);
// The full review ranks all 32 by utility first. The gallery ranks active examples by total.
const byUtility = [...rescored].sort((a, b) => a.values[1] - b.values[1] || compareRows(a, b));
const reviewCsv = csvText([
  [...columns, 'Use A', 'Use B', 'Decision'],
  ...byUtility.map((r, i) => [...fields(r, i), r.ratings[0][1], r.ratings[1][1], r.retired ? 'Archived' : 'Kept']),
]);
const description = `Compare the ${ranked.length} saved gallery examples by fun, utility, originality and results. Open a saved result or follow its guide to make an edit.`;
const html = `${rankingHead('Gallery rankings', description, site + '/examples/gallery/ranking/')}
  <a class="ghost" href="/examples/gallery/">← Saved examples</a>
</header>
<main class="gallery-ranking">
${redirects.join('\n')}
<div class="intro">
  <div>
    <div class="byline">Saved examples · <time datetime="${reviewed}">27 December 2026</time></div>
    <h1>Gallery <span class="grad">rankings</span></h1>
    <p><strong>Rank #1 is the weakest overall.</strong> Two reviewers reassessed utility for ${utility.length} examples. We kept ${ranked.length} and carried over their other three ratings.</p>
    <div class="sources"><a href="${reports}utility/README.md">All ${utility.length} utility reviews ↗</a><a href="ranking.csv" download="gallery-ranking.csv">Download CSV ↓</a></div>
  </div>
  ${chart(ranked)}
</div>
${controls({ search: 'Find a task, title or output type', total: ranked.length, unit: 'examples', heading: 'Task and example' })}
<ol id="examples" role="list">
${ranked.map(example).join('\n')}
</ol>
<p id="empty" hidden>Try another task or reset the search to see every example.</p>
</main>
<footer><a href="#top">Back to top ↑</a><span class="spacer"></span><a href="/examples/gallery/">Saved examples</a> · <a href="${reports}README.md">Original ${reviews.length} reviews</a></footer>
</div>
</body>
</html>
`;
syncRanking(file('examples/gallery/ranking/'), html, csv, 'sync-gallery-ranking.mjs');
const reviewFile = file('scripts/evidence/' + reviewed + '/utility/ranking.csv');
if (!existsSync(reviewFile) || readFileSync(reviewFile, 'utf8') !== reviewCsv) {
  assert(!process.argv.includes('--check'), 'Utility review CSV is stale. Run node scripts/sync-gallery-ranking.mjs');
  writeFileSync(reviewFile, reviewCsv);
}
