#!/usr/bin/env node
// Build both editions offline from the frozen review and the 13 rechecks.
// Original positions stay fixed. Only the active edition includes the new scores.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
const esc = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const integrity = file => 'sha256-' + createHash('sha256').update(readFileSync(new URL(file, dir))).digest('base64');
const columns = ['Fun', 'Utility', 'Originality', 'Results'];

function rate({ slug, title, category, ratings, reason }, ref) {
  const values = ratings[0].map((v, j) => (v + ratings[1][j]) / 2);
  const [fun, utility, originality, results] = values;
  const best = Math.max(fun, utility);
  const score = 4 * best + Math.min(fun, utility) + 2 * originality + 3 * results;
  const link = repo + '/blob/' + ref + '/recipes/' + slug + '.md';
  const status = retired.includes(slug) ? 'retired' : revised.has(slug) ? 'updated' : 'kept';
  return { slug, title, category, values, score, best, reason, link, status };
}

// Match the review's ascending tie breaks: results, originality, stronger of fun and utility, then ID.
const compare = (a, b) => a.score - b.score || a.values[3] - b.values[3] || a.values[2] - b.values[2] ||
  a.best - b.best || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
const originals = rows.map((row, i) => ({ ...rate(row, original), rank: i + 1 }));
assert.deepEqual([...originals].sort(compare), originals, 'Keep the original order');
const active = rows.flatMap((row, i) => retired.includes(row.slug) ? [] :
  [{ ...rate(revised.get(row.slug) || row, 'main'), before: originals[i] }])
  .sort(compare).map((row, i) => ({ ...row, rank: i + 1 }));

// Preserve GitHub's column names and quoting for both downloads.
function download(ranked, current) {
  return [
    ['Rank', 'Recipe', 'Category', 'Score out of 40', 'Fun', 'Use', 'Idea', 'Works', 'Why',
      current ? 'Current recipe' : 'Original recipe', 'ID', ...(current ? ['Original rank', 'Original score'] : [])],
    ...ranked.map(r => [r.rank, r.title, r.category, r.score, ...r.values, r.reason, r.link, r.slug,
      ...(current ? [r.before.rank, r.before.score] : [])]),
  ].map(row => row.map(v => typeof v === 'number' ? v : '"' + v.replaceAll('"', '""') + '"').join(',')).join('\n') + '\n';
}

function chart(ranked) {
  const middle = ranked[Math.floor(ranked.length / 2)];
  // One stroke per recipe. Keep all marks on a common 0–40 scale.
  const bars = ranked.map(r => 'M' + (r.rank * 3 - 1.5) + ' 80v-' + r.score * 2).join('');
  return `<figure aria-label="Range of scores out of 40">
    <svg viewBox="0 0 ${ranked.length * 3} 81" aria-hidden="true">
      <defs><linearGradient id="spectrum"><stop stop-color="#ffa873"/><stop offset=".47" stop-color="#a39aff"/><stop offset="1" stop-color="#54e4dc"/></linearGradient></defs>
      <path d="${bars}" fill="none" stroke="url(#spectrum)" stroke-width="2"/>
    </svg>
    <figcaption><span>Lowest <b>${ranked[0].score}</b></span><span>Median <b>${middle.score}</b></span><span>Highest <b>${ranked.at(-1).score}</b></span></figcaption>
  </figure>`;
}

function recipe({ rank, slug, title, category, values, score, reason, link, status, before }) {
  let tag = '', alias = '';
  if (status === 'retired') tag = '<span class="tag">Retired</span>';
  if (status === 'updated') {
    const other = before || revised.get(slug);
    alias = ` data-alias="${esc(other.title + ' ' + other.category)}"`;
    const label = before ? `Updated · ${before.score} → ${score}` : 'Updated';
    const description = before ? `Updated from ${before.score} to ${score}. Read the original review` : 'Updated. Read the new review';
    tag = `<a class="tag" href="${base}${before ? '' : 'current/'}#${slug}" aria-label="${description} of ${esc(title)}">${label}</a>`;
  }
  const library = status === 'retired' ? ['/#library=' + slug, 'Archived graph'] : ['/examples/library/#' + slug, 'In library'];
  const links = [[link, before ? 'Current recipe ↗' : 'Original recipe ↗'], library];
  if (playerSlugs.includes(slug)) links.unshift(['/examples/library/play/' + slug + '/', 'Try it']);
  if (status === 'updated' || priorTrials.includes(slug)) links.push([evidence + slug + '/README.md', 'Trial results ↗']);
  return `<li id="${slug}" data-status="${status}" data-category="${esc(category)}"${alias} data-rank="${rank}" data-score="${score}">
  <a class="rank" href="#${slug}" aria-label="Rank ${rank}, link to ${esc(title)}">#${rank}</a>
  <h2>${esc(title)}${tag ? ' ' + tag : ''}</h2>
  <p>${esc(reason)}</p>
  <dl>${values.map((n, i) => `<div><dt>${columns[i]}</dt><dd>${n}<meter aria-hidden="true" max="4" value="${n}"></meter></dd></div>`).join('')}</dl>
  <strong class="score">${score}<small> / 40</small></strong>
  <div class="links">${links.map(([href, label]) => `<a href="${href}" aria-label="${label === 'Try it' ? 'Try it without a key' : label.replace(' ↗', '')} · ${esc(title)}">${label}</a>`).join(' ')}</div>
</li>`;
}

function page(ranked, current) {
  const site = 'https://nanoodle.com' + base + (current ? 'current/' : '');
  const edition = current ? 'Current' : 'Original';
  const intro = current
    ? `We carried over ${ranked.length - rechecks.length} scores. Two model-assisted reviewers rechecked <a href="${evidence}${reviewed}/second-pass/current.md">all ${rechecks.length} updates</a>. See <a href="${repo}/blob/main/experiments/model-checks/README.md">why we retired ${retired.length} of the original ${originals.length}</a>.`
    : `Two model-assisted reviews scored all ${ranked.length} recipes before we updated ${updated.length} and retired ${retired.length}.`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${edition} recipe rankings · Awesome Noodles · Nanoodle</title>
<meta name="description" content="Compare ${ranked.length} ${edition.toLowerCase()} Awesome Noodles recipes by fun, utility, originality and results. See which recipes changed and try the measured examples.">
<meta property="og:title" content="${edition} recipe rankings · Awesome Noodles">
<meta property="og:url" content="${site}">
<meta property="og:image" content="https://nanoodle.com/brand/nanoodle-v1.2.0/gallery-social.jpg">
<meta property="og:image:alt" content="Nanoodle examples. See what each step makes. Five wires cross between input and output symbols.">
<link rel="canonical" href="${site}">
<link rel="icon" href="/favicon.ico">
<link rel="stylesheet" href="/guide/guide.css">
<link rel="stylesheet" href="${base}ranking.css" integrity="${integrity('ranking.css')}">
<script type="module" src="${base}ranking.js" integrity="${integrity('ranking.js')}"></script>
</head>
<body>
<div class="wrap" id="top">
<header>
  <a class="logo" href="/"><span><span class="nano">nano</span>odle</span></a>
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
<div id="tools" hidden>
  <label class="search"><span class="sr">Find a recipe or topic</span><input id="query" type="search" autocomplete="off" maxlength="128" placeholder="Find a recipe or topic"></label>
  <div role="group" aria-label="Recipe status" id="filters">
    <button type="button" value="all">All <span>${ranked.length}</span></button>
    <button type="button" value="updated">Updated <span>${updated.length}</span></button>${current ? '' : `
    <button type="button" value="retired">Retired <span>${retired.length}</span></button>`}
  </div>
  <div class="sort">
    <label><span class="sr">Sort by</span><select id="metric"><option value="score">Score</option>${columns.map(c => `<option value="${c.toLowerCase()}">${c}</option>`).join('')}</select></label>
    <div id="order" role="group" aria-label="Sort order">
      <button type="button" value="asc" aria-label="Lowest first">Lowest<span> first</span></button>
      <button type="button" value="desc" aria-label="Highest first">Highest<span> first</span></button>
    </div>
  </div>
</div>
<div class="result">
  <span role="status" id="count">${ranked.length} recipes</span>
  <button type="button" id="reset" hidden>Reset</button>
  <span class="spacer"></span><span>Ratings out of 4 · Score out of 40</span>
</div>
<div class="head" aria-hidden="true">
  <span>Rank</span><span>${edition} recipe</span>
  <div>${columns.map(c => `<span>${c}</span>`).join('')}</div><span>Score</span>
</div>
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
  for (const [name, text] of [['index.html', page(ranked, current)], ['ranking.csv', download(ranked, current)]]) {
    const file = new URL(name, folder);
    if (existsSync(file) && readFileSync(file, 'utf8') === text) continue;
    assert(!process.argv.includes('--check'), file.pathname + ' is stale. Run node scripts/sync-recipe-ranking.mjs');
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, text);
  }
}
