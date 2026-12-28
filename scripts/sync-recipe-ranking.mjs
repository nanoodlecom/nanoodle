#!/usr/bin/env node
// Build both editions offline from the frozen review and the 13 rechecks.
// Original positions stay fixed. Only the active edition includes the new scores.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chart, compareRows, controls, csvText, esc, rankingHead, rankingRow, scoreRow, syncRanking } from './lib/ranking.mjs';
import { playerSlugs } from './sync-recipe-players.mjs';

const dir = new URL('../examples/library/ranking/', import.meta.url);
const fixture = name => JSON.parse(readFileSync(new URL('fixtures/' + name, import.meta.url), 'utf8'));
const { reviewed, original, rows, retired, updated, priorTrials } = fixture('recipe-ranking.json');
const rechecks = fixture('recipe-rechecks.json');
assert.deepEqual(rechecks.map(r => r.slug).sort(), [...updated].sort(), 'One recheck per updated recipe');
const revised = new Map(rechecks.map(r => [r.slug, r]));
const repo = 'https://github.com/nanoodlecom/awesome-noodles';
const evidence = repo + '/blob/main/evidence/';
const method = evidence + reviewed + '/ranking/README.md#reading-the-scores';
const base = '/examples/library/ranking/';
const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(reviewed));

function rate(row, ref) {
  const { slug } = row;
  const link = repo + '/blob/' + ref + '/recipes/' + slug + '.md';
  const status = retired.includes(slug) ? 'retired' : revised.has(slug) ? 'updated' : 'kept';
  return { ...scoreRow(row), link, status };
}

const originals = rows.map((row, i) => ({ ...rate(row, original), rank: i + 1 }));
assert.deepEqual([...originals].sort(compareRows), originals, 'Keep the original order');
const active = rows.flatMap((row, i) => retired.includes(row.slug) ? [] :
  [{ ...rate(revised.get(row.slug) || row, 'main'), before: originals[i] }])
  .sort(compareRows).map((row, i) => ({ ...row, rank: i + 1 }));

// Preserve GitHub's column names and quoting for both downloads.
function download(ranked, current) {
  return csvText([
    ['Rank', 'Recipe', 'Category', 'Score out of 40', 'Fun', 'Use', 'Idea', 'Works', 'Why',
      current ? 'Current recipe' : 'Original recipe', 'ID', ...(current ? ['Original rank', 'Original score'] : [])],
    ...ranked.map(r => [r.rank, r.title, r.category, r.score, ...r.values, r.reason, r.link, r.slug,
      ...(current ? [r.before.rank, r.before.score] : [])]),
  ]);
}

function recipe(row) {
  const { slug, title, score, link, status, before } = row;
  let tag = '', alias = '';
  if (status === 'retired') tag = '<span class="tag">Retired</span>';
  if (status === 'updated') {
    const other = before || revised.get(slug);
    alias = other.title + ' ' + other.category;
    const label = before ? `Updated · ${before.score} → ${score}` : 'Updated';
    const description = before ? `Updated from ${before.score} to ${score}. Read the original review` : 'Updated. Read the new review';
    tag = `<a class="tag" href="${base}${before ? '' : 'current/'}#${slug}" aria-label="${description} of ${esc(title)}">${label}</a>`;
  }
  const library = status === 'retired' ? ['/#library=' + slug, 'Archived graph'] : ['/examples/library/#' + slug, 'In library'];
  const links = [[link, before ? 'Current recipe ↗' : 'Original recipe ↗'], library];
  if (playerSlugs.includes(slug)) links.unshift(['/examples/library/play/' + slug + '/', 'Try it']);
  if (status === 'updated' || priorTrials.includes(slug)) links.push([evidence + slug + '/README.md', 'Trial results ↗']);
  return rankingRow(row, links, { tag, alias });
}

function page(ranked, current) {
  const site = 'https://nanoodle.com' + base + (current ? 'current/' : '');
  const edition = current ? 'Current' : 'Original';
  const intro = current
    ? `We carried over ${ranked.length - rechecks.length} scores. Two model-assisted reviewers rechecked <a href="${evidence}${reviewed}/second-pass/current.md">all ${rechecks.length} updates</a>. See <a href="${repo}/blob/main/experiments/model-checks/README.md">why we retired ${retired.length} of the original ${originals.length}</a>.`
    : `Two model-assisted reviews scored all ${ranked.length} recipes before we updated ${updated.length} and retired ${retired.length}.`;
  const title = `${edition} recipe rankings · Awesome Noodles`;
  const description = `Compare ${ranked.length} ${edition.toLowerCase()} Awesome Noodles recipes by fun, utility, originality and results. See which recipes changed and try the measured examples.`;
  const filters = `  <div role="group" aria-label="Recipe status" id="filters">
    <button type="button" value="all">All <span>${ranked.length}</span></button>
    <button type="button" value="updated">Updated <span>${updated.length}</span></button>${current ? '' : `
    <button type="button" value="retired">Retired <span>${retired.length}</span></button>`}
  </div>
`;
  return `${rankingHead(title, description, site)}
  <nav id="editions" aria-label="Ranking edition">
    <a href="${base}"${current ? '' : ' aria-current="page"'}>Original <b>${originals.length}</b></a>
    <a href="${base}current/"${current ? ' aria-current="page"' : ''}>Current <b>${active.length}</b></a>
  </nav>
  <a class="ghost" href="/examples/library/">← Workflow library</a>
</header>
<main>
<div class="intro">
  <div>
    <div class="byline">Awesome Noodles · <time datetime="${reviewed}">${date}</time></div>
    <h1>Recipe <span class="grad">rankings</span></h1>
    <p><strong>Rank #1 is the weakest.</strong> ${intro}</p>
    <div class="sources"><a href="${method}">How we scored ↗</a><a href="ranking.csv" download="${edition.toLowerCase()}-ranking.csv">Download CSV ↓</a></div>
  </div>
  ${chart(ranked)}
</div>
${controls({ search: 'Find a recipe or topic', filters, total: ranked.length, unit: 'recipes', heading: edition + ' recipe' })}
<ol id="recipes" role="list"${current ? ` data-retired="${retired.join(' ')}"` : ''}>
${ranked.map(recipe).join('\n')}
</ol>
<p id="empty" hidden>Try a different name or reset the filters to see every recipe.</p>
</main>
<footer><a href="#top">Back to top ↑</a><span class="spacer"></span><a href="/examples/library/">Workflow library</a> · <a href="${method}">Scoring method</a></footer>
</div>
</body>
</html>
`;
}

for (const [current, ranked] of [[false, originals], [true, active]]) {
  const folder = current ? new URL('current/', dir) : dir;
  syncRanking(folder, page(ranked, current), download(ranked, current), 'sync-recipe-ranking.mjs');
}
