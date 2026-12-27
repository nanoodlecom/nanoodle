#!/usr/bin/env node
// The report covers every reviewed example. This page includes only those still in the gallery.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mediaLabels, sampleType } from './lib/gallery-editorial.mjs';
import { imageDimensions } from './lib/image-dimensions.mjs';
import { chart, compareRows, controls, csvText, rankingHead, rankingRow, scoreRow, syncRanking } from './lib/ranking.mjs';

const file = path => new URL('../' + path, import.meta.url);
const json = path => JSON.parse(readFileSync(file(path), 'utf8'));
const reviewed = '2026-12-27';
const reviews = json('scripts/evidence/' + reviewed + '/ratings.json');
const samples = json('examples/gallery/samples.json');
const cards = json('examples/cards.json');
const report = 'https://github.com/nanoodlecom/nanoodle/blob/main/scripts/evidence/' + reviewed + '/README.md';
const site = 'https://nanoodle.com';

assert.equal(reviews.length, 44, 'Review all original gallery entries');
assert.equal(new Set(reviews.map(row => row.slug)).size, reviews.length, 'Duplicate gallery review');
for (const { slug, title, retired, reason } of reviews) {
  assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.equal(typeof retired, 'boolean', slug);
  assert(title?.trim() && reason?.trim(), 'Incomplete gallery review for ' + slug);
  if (!retired || cards[slug]) assert.equal(title, cards[slug]?.title, 'Check the reviewed title for ' + slug);
}
const active = reviews.map(scoreRow).filter(row => !row.retired);
assert.deepEqual(active.map(row => row.slug).sort(), samples.map(s => s.slug).sort(),
  'The active ranking must match examples/gallery/samples.json');
const ranked = active.sort(compareRows).map((row, i) => ({
  ...row, rank: i + 1, status: 'kept',
  result: '/examples/gallery/#' + row.slug, guide: '/guide/examples/' + row.slug,
}));

function example(row) {
  const { slug, result, guide } = row;
  const sample = samples.find(s => s.slug === slug);
  const { thumb, task } = cards[slug];
  assert(thumb.startsWith('examples/gallery/' + slug + '/') && /^[a-zA-Z0-9_/-]+\.(webp|png|jpg|svg)$/.test(thumb),
    'Expected the local preview image for ' + slug);
  const size = imageDimensions(fileURLToPath(file(thumb)));
  const preview = `\n  <img class="preview" src="/${thumb}" alt="" ${size} loading="lazy" decoding="async">`;
  const category = mediaLabels[sampleType(sample)];
  const alias = [sample.title, task].join(' ');
  return rankingRow({ ...row, category }, [[result, 'View result'], [guide, 'Step-by-step guide']], { preview, alias });
}

const csv = csvText([
  ['Rank', 'Example', 'Score out of 40', 'Fun', 'Use', 'Idea', 'Works', 'Why', 'Saved example', 'Guide', 'ID'],
  ...ranked.map(r => [r.rank, r.title, r.score, ...r.values, r.reason, site + r.result, site + r.guide, r.slug]),
]);
const description = `Compare the ${ranked.length} saved gallery examples by fun, utility, originality and results. Open a saved result or follow its guide to make an edit.`;
const html = `${rankingHead('Gallery rankings', description, site + '/examples/gallery/ranking/')}
  <a class="ghost" href="/examples/gallery/">← Saved examples</a>
</header>
<main class="gallery-ranking">
<div class="intro">
  <div>
    <div class="byline">Saved examples · <time datetime="${reviewed}">27 December 2026</time></div>
    <h1>Gallery <span class="grad">rankings</span></h1>
    <p><strong>Rank #1 is the weakest.</strong> Two model-assisted reviews scored all ${reviews.length} examples. We retired ${reviews.length - ranked.length} and kept ${ranked.length}.</p>
    <div class="sources"><a href="${report}">All ${reviews.length} reviews ↗</a><a href="ranking.csv" download="gallery-ranking.csv">Download CSV ↓</a></div>
  </div>
  ${chart(ranked)}
</div>
${controls({ search: 'Find by title or output type', total: ranked.length, unit: 'examples', heading: 'Gallery example' })}
<ol id="examples" role="list">
${ranked.map(example).join('\n')}
</ol>
<p id="empty" hidden>Try a different name or reset the search to see every example.</p>
</main>
<footer><a href="#top">Back to top ↑</a><span class="spacer"></span><a href="/examples/gallery/">Saved examples</a> · <a href="${report}">Scoring method</a></footer>
</div>
</body>
</html>
`;
syncRanking(file('examples/gallery/ranking/'), html, csv, 'sync-gallery-ranking.mjs');
