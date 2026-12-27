#!/usr/bin/env node
// Run the actual directory scripts against their matching markup in Chromium.
// The only source of pages is this checkout and git. Never contact a provider.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = new URL('../../../../', import.meta.url);
const previous = '55f8f66539c935cea82a7a81c70a38cd3d752171';
const subset = process.argv.includes('--final') ? 'search-independent.json'
  : process.argv.includes('--sentences') ? 'search-sentences.json' : 'search-holdout.json';
const queries = JSON.parse(readFileSync(new URL(subset, import.meta.url)));
const cases = Object.entries(queries).flatMap(([slug, phrases]) => phrases.map(q => ({ slug, q })));
assert.equal(new Set(cases.map(c => c.q)).size, 48);
const negatives = JSON.parse(readFileSync(new URL('search-unsupported.json', import.meta.url)));
assert.equal(new Set(negatives).size, 12);
if (process.argv.includes('--final')) cases.push(...negatives.map(q => ({ q, slug: null })));
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT
  ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : 'playwright');
const browser = await chromium.launch({ executablePath: process.env.NANOODLE_CHROMIUM });

async function run(earlier) {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const base = 'https://nanoodle.com/examples/gallery/';
  await page.route('**/*', route => {
    const name = route.request().url().slice(base.length) || 'index.html';
    if (!['index.html', 'gallery.js', 'task-search.js'].includes(name)) return route.abort();
    const path = 'examples/gallery/' + name;
    const body = earlier
      ? execFileSync('git', ['show', previous + ':' + path], { cwd: root, maxBuffer: 4 * 1024 * 1024 })
      : readFileSync(new URL(path, root));
    return route.fulfill({ body, contentType: name.endsWith('.js') ? 'text/javascript' : 'text/html' });
  });
  await page.goto(base);
  const ids = await page.locator('.directory-list li a').evaluateAll(links => links.map(a => a.hash.slice(1)));
  assert.equal(ids.length, earlier ? 32 : 24);
  if (!earlier) assert.deepEqual(ids.sort(), Object.keys(queries).sort());
  const ranks = await page.evaluate(cases => {
    const input = document.getElementById('workflow-search');
    if (input.closest('details')) input.closest('details').open = true;
    return cases.map(({ slug, q }) => {
      input.value = q;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const found = Array.from(document.querySelectorAll('.directory-list li:not([hidden]) a'), a => a.hash.slice(1));
      return slug ? found.indexOf(slug) + 1 : found.length;
    });
  }, cases);
  assert.deepEqual(errors, []);
  await page.close();
  return ranks;
}

try {
  const before = await run(true), after = await run(false);
  const count = ranks => ({
    first: ranks.filter(r => r === 1).length,
    top3: ranks.filter(r => r && r <= 3).length,
    found: ranks.filter(Boolean).length,
    total: ranks.length,
  });
  console.table({ before: count(before.slice(0, 48)), after: count(after.slice(0, 48)) });
  if (cases.length > 48) {
    const correct = ranks => ranks.slice(48).filter(n => !n).length;
    console.log('Unsupported jobs with no results (out of 12)', { before: correct(before), after: correct(after) });
  }
  if (process.argv.includes('--all')) {
    for (const [i, item] of cases.entries()) console.log(JSON.stringify({ ...item, before: before[i], after: after[i] }));
  } else {
    for (const [i, { slug, q }] of cases.entries()) {
      if (slug && after[i] !== 1) console.log(q, '→', slug, after[i] || 'missing');
      if (!slug && after[i]) console.log(q, '→', after[i], 'unwanted results');
    }
  }
} finally {
  await browser.close();
}
