// A pair of independent 0–4 reviews, always in Fun, Utility, Originality, Results order.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

export function scoreRow(row) {
  const { ratings, slug } = row;
  const valid = Array.isArray(ratings) && ratings.length === 2 && ratings.every(r =>
    Array.isArray(r) && r.length === 4 && r.every(n => Number.isInteger(n) && n >= 0 && n <= 4));
  assert(valid, 'Expected two sets of four 0–4 ratings for ' + slug);
  const values = ratings[0].map((n, i) => (n + ratings[1][i]) / 2);
  const [fun, utility, originality, results] = values;
  const best = Math.max(fun, utility);
  const score = 4 * best + Math.min(fun, utility) + 2 * originality + 3 * results;
  return { ...row, values, score, best };
}

// Low scores first. Break ties on results, originality, the stronger of fun and utility, then ID.
export const compareRows = (a, b) => a.score - b.score || a.values[3] - b.values[3] || a.values[2] - b.values[2] ||
  a.best - b.best || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

export function csvText(rows) {
  return rows.map(row => row.map(v => typeof v === 'number' ? v : '"' + v.replaceAll('"', '""') + '"').join(',')).join('\n') + '\n';
}

// Shared offline HTML and CSV rendering. No disk reads when importing the scoring functions.
export const esc = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const base = '/examples/library/ranking/';
const dir = new URL('../..' + base, import.meta.url);
const integrity = file => 'sha256-' + createHash('sha256').update(readFileSync(new URL(file, dir))).digest('base64');
const columns = ['Fun', 'Utility', 'Originality', 'Results'];

export function chart(ranked) {
  const middle = Math.floor(ranked.length / 2);
  const median = (ranked[middle].score + ranked[Math.floor((ranked.length - 1) / 2)].score) / 2;
  const step = Math.max(3, Math.round(330 / ranked.length));
  // One stroke per recipe. Keep all marks on a common 0–40 scale.
  const bars = ranked.map(r => 'M' + ((r.rank - 0.5) * step) + ' 80v-' + r.score * 2).join('');
  return `<figure aria-label="Range of scores out of 40">
    <svg viewBox="0 0 ${ranked.length * step} 81" aria-hidden="true">
      <defs><linearGradient id="spectrum"><stop stop-color="#ffa873"/><stop offset=".47" stop-color="#a39aff"/><stop offset="1" stop-color="#54e4dc"/></linearGradient></defs>
      <path d="${bars}" fill="none" stroke="url(#spectrum)" stroke-width="${Math.round(2 * step / 3)}"/>
    </svg>
    <figcaption><span>Lowest <b>${ranked[0].score}</b></span><span>Median <b>${median}</b></span><span>Highest <b>${ranked.at(-1).score}</b></span></figcaption>
  </figure>`;
}

export function rankingRow(row, links, { tag = '', alias = '', preview = '' } = {}) {
  const { slug, rank, title, category, status, reason, values, score } = row;
  return `<li id="${slug}" data-status="${status}" data-category="${esc(category)}"${alias ? ` data-alias="${esc(alias)}"` : ''} data-rank="${rank}" data-score="${score}">
  <a class="rank" href="#${slug}" aria-label="Rank ${rank}, link to ${esc(title)}">#${rank}</a>${preview}
  <h2>${esc(title)}${tag ? ' ' + tag : ''}</h2>
  <p>${esc(reason)}</p>
  <dl>${values.map((n, i) => `<div><dt>${columns[i]}</dt><dd>${n}<meter aria-hidden="true" max="4" value="${n}"></meter></dd></div>`).join('')}</dl>
  <strong class="score">${score}<small> / 40</small></strong>
  <div class="links">${links.map(([href, label]) => `<a href="${href}" aria-label="${label === 'Try it' ? 'Try it without a key' : label.replace(' ↗', '')} · ${esc(title)}">${label}</a>`).join(' ')}</div>
</li>`;
}

export function rankingHead(title, description, site) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0b0d12">
<title>${esc(title)} · Nanoodle</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}">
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
  <a class="logo" href="/"><span><span class="nano">nano</span>odle</span></a>`;
}

export function controls({ search, filters = '', total, unit, heading }) {
  return `<div id="tools" hidden>
  <label class="search"><span class="sr">${esc(search)}</span><input id="query" type="search" autocomplete="off" maxlength="128" placeholder="${esc(search)}"></label>
${filters}  <div class="sort">
    <label><span class="sr">Sort by</span><select id="metric"><option value="score">Score</option>${columns.map(c => `<option value="${c.toLowerCase()}">${c}</option>`).join('')}</select></label>
    <div id="order" role="group" aria-label="Sort order">
      <button type="button" value="asc" aria-label="Lowest first">Lowest<span> first</span></button>
      <button type="button" value="desc" aria-label="Highest first">Highest<span> first</span></button>
    </div>
  </div>
</div>
<div class="result">
  <span role="status" id="count">${total} ${unit}</span>
  <button type="button" id="reset" hidden>Reset</button>
  <span class="spacer"></span><span>Ratings out of 4 · Score out of 40</span>
</div>
<div class="head" aria-hidden="true">
  <span>Rank</span><span>${esc(heading)}</span>
  <div>${columns.map(c => `<span>${c}</span>`).join('')}</div><span>Score</span>
</div>`;
}

export function syncRanking(folder, html, csv, script) {
  for (const [name, text] of [['index.html', html], ['ranking.csv', csv]]) {
    const file = new URL(name, folder);
    if (existsSync(file) && readFileSync(file, 'utf8') === text) continue;
    assert(!process.argv.includes('--check'), file.pathname + ' is stale. Run node scripts/' + script);
    mkdirSync(folder, { recursive: true });
    writeFileSync(file, text);
  }
}
