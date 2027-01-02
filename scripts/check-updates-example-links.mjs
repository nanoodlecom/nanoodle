#!/usr/bin/env node
// A link from Updates must resolve to its original titled result. Retired
// results and variations move to their own guides at the same fragment.
// Whatever Updates offers to open must also have a card in Examples.
import { archivedGallery, briefs } from './lib/workflow-catalog.mjs';
import { workshop } from './lib/example-browser.mjs';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const read = f => readFileSync(join(ROOT, f), 'utf8');
const updates = JSON.parse(read('updates.json'));
const samples = JSON.parse(read('examples/gallery/samples.json'));
const reruns = JSON.parse(read('examples/gallery/reruns.json'));
const previous = JSON.parse(read('scripts/fixtures/previous-gallery.json'));
const gallery = read('examples/gallery/index.html');
const cards = JSON.parse(read('examples/cards.json'));
const galleryScript = read('examples/gallery/gallery.js');
const editor = read('index.html');

// id → { title, kind } for every gallery example and alternate run.
const targets = new Map();
for (const s of samples) {
  targets.set(s.slug, { title: cards[s.slug].title, kind: 'section' });
  if (briefs[s.slug]) targets.set(s.slug + '--recorded', {
    slug: s.slug, title: briefs[s.slug].recordedCard.title, kind: 'recorded',
  });
  if (reruns[s.slug]) targets.set(s.slug + '--previous', { title: previous[s.slug].card.title, kind: 'previous', slug: s.slug });
  for (const a of s.alternates || []) targets.set(s.slug + '--' + a.id, { title: a.title, kind: 'alternate', slug: s.slug });
}
for (const {sample, card} of archivedGallery) {
  const {slug} = sample;
  targets.set(slug, { title: card.title, kind: 'archive', slug });
  if (reruns[slug]) targets.set(slug + '--previous', {
    title: previous[slug].card.title, kind: 'archive', slug, fragment: 'previous',
  });
  for (const a of sample.alternates || []) targets.set(slug + '--' + a.id, { title: a.title, kind: 'archive', slug });
}
// Exercise the actual hash handler for all saved bookmarks, including
// variations that never appeared in Updates. Unknown hashes must stay put.
const location = {};
const redirects = [...gallery.matchAll(/<a class="archive-link" id="([^"]+)" href="([^"]+)"/g)]
  .map(([, id, href]) => ({ id, getAttribute: name => name === 'href' ? href : null }));
const { archived, revealFragment } = runInNewContext(
  galleryScript.slice(0, galleryScript.indexOf("addEventListener('hashchange'")) +
    '\n({ archived, revealFragment })',
  { location, document: {
    getElementById: () => null,
    querySelectorAll: selector => selector === 'a.archive-link' ? redirects : [],
  } },
);
const retired = [...targets].filter(([, t]) => t.kind === 'archive').map(([id]) => id);
assert.equal(redirects.length, retired.length);
assert.deepEqual([...archived.keys()].sort(), retired.sort(), 'gallery archive redirects changed');
for (const id of [...targets.keys(), '%', 'missing', 'sing--missing', '']) {
  const redirects = [];
  location.hash = '#' + id;
  location.replace = path => redirects.push(path);
  revealFragment();
  const t = targets.get(id);
  const expected = t?.kind === 'archive'
    ? ['/guide/examples/' + t.slug + '#' + (t.fragment || (t.slug === id ? 'result' : id))] : [];
  assert.deepEqual(redirects, expected, 'unexpected redirect for #' + id);
}
const decode = v => v.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const sectionTag = id => `<section id="${id}"[^>]*>`;

let links = 0;
const errs = [];
updates.forEach((e, i) => {
  if (e.examples === undefined) return;
  const where = `updates.json #${i} (${e.date} "${e.text.slice(0, 50)}…")`;
  const seen = new Set();
  for (const x of e.examples) {
    links++;
    if (seen.has(x.id)) errs.push(`${where}: duplicate link ${x.id}`);
    seen.add(x.id);
    const t = targets.get(x.id);
    if (!t) { errs.push(`${where}: ${x.id} is not a gallery example or alternate`); continue; }
    if (x.title !== t.title) errs.push(`${where}: ${x.id} title "${x.title}" ≠ gallery title "${t.title}"`);
    if (t.kind === 'archive') {
      const guide = read('guide/examples/' + t.slug + '.html');
      const target = t.fragment || (t.slug === x.id ? 'result' : x.id);
      if (!guide.includes('id="' + target + '"') ||
          !decode(guide).includes(t.title) || gallery.includes('<section id="' + x.id + '"') ||
          gallery.includes('href="#' + x.id + '"'))
        errs.push(where + ': archived result ' + x.id + ' missing or still listed');
      continue;
    }
    const className = t.kind === 'recorded' ? 'run-details recorded' : t.kind === 'previous' ? 'run-details' : 'alternate';
    const tag = t.kind === 'section' ? new RegExp(sectionTag(x.id))
      : new RegExp(`<details class="${className}" id="${x.id}">`);
    if (!tag.test(gallery)) errs.push(`${where}: examples/gallery/index.html has no ${t.kind} with id ${x.id} (run node scripts/sync-gallery-samples.mjs)`);
    if (t.kind === 'section') {
      const h = gallery.match(new RegExp(`${sectionTag(x.id)}(?:(?!</section>).)*?<h2[^>]*>(.*?)</h2>`, 's'));
      if (!h || decode(h[1]) !== t.title) errs.push(`${where}: gallery section ${x.id} heading does not read "${t.title}"`);
    } else {
      const prefix = t.kind === 'alternate' ? 'Another run: ' : '';
      const b = gallery.match(new RegExp(tag.source + `[^]*?<b>${prefix}(.*?)</b>`));
      if (!b || decode(b[1]) !== t.title) errs.push(`${where}: gallery ${t.kind} ${x.id} has the wrong title`);
      // An alternate must sit inside its own example's section.
      const sec = gallery.search(new RegExp(sectionTag(t.slug))), alt = gallery.indexOf(`id="${x.id}"`);
      const next = gallery.indexOf('<section id=', sec + 1);
      if (!(sec >= 0 && alt > sec && (next < 0 || alt < next))) errs.push(`${where}: alternate ${x.id} is not inside section ${t.slug}`);
    }
  }
});

// Announcements that must link, with exactly these targets (newest-first text prefixes).
const REQUIRED = [
  ['See which image model lost a duck', ['image-model-arena', 'photo-to-video', 'same-shot-three-looks']],
  ['🔁 Same workflow, different input:', ['song-to-music-video--owl-lighthouse-lullaby', 'composer-watches-your-film--domino-chain-bell', 'sketch-to-svg--camp-badge']],
  ['🎤 New example: Song in, music video out.', ['song-to-music-video']],
  ['🎻 New example: A composer that watches your film.', ['composer-watches-your-film']],
  ['🐉 New example: Prompt to an editable SVG sticker.', ['sketch-to-svg--recorded']],
  ['New gallery example: Mix the references', ['mix-the-references']],
  ['New gallery example: Same shot, three looks', ['same-shot-three-looks--previous']],
  ['New Examples card: Neon shrine duel', ['neon-shrine-duel']],
  ['New Examples card: Character sprites', ['character-sprites']],
  ['Gallery first-click punch — image model arena is Light Rail', ['image-model-arena--previous']],
  ['Gallery first-click punch — talking avatar is a Hongyadong', ['talking-avatar']],
  ['Talking avatar gallery example now first-click Runs', ['talking-avatar']],
  ['Examples shelf cut to five useful workflows', ['character-sprites', 'image-model-arena--previous', 'photo-to-video--previous', 'sing', 'talking-avatar']],
];
for (const [prefix, ids] of REQUIRED) {
  const hits = updates.filter(e => e.text.startsWith(prefix));
  if (hits.length !== 1) { errs.push(`expected one Updates entry starting "${prefix}", found ${hits.length}`); continue; }
  const got = (hits[0].examples || []).map(x => x.id);
  try { assert.deepEqual(got, ids); } catch { errs.push(`"${prefix}" links [${got.join(', ')}], expected [${ids.join(', ')}]`); }
}
// Any entry naming an alternate run ("second run", "another run") must link alternates only.
updates.forEach((e, i) => {
  if (!/\b(second|another) run\b/i.test(e.text)) return;
  const ex = e.examples || [];
  if (!ex.length || ex.some(x => !x.id.includes('--'))) errs.push(`updates.json #${i}: mentions an alternate run but does not link only alternates`);
});

// The editor renders the link exactly as examples/gallery/#<id>, and the gallery opens
// a closed alternate <details> when its hash arrives.
if (!editor.includes('a.href = "examples/gallery/#" + x.id;')) errs.push('index.html: Updates renderer no longer links examples/gallery/#<id>');
if (!gallery.includes('<script src="gallery.js" defer></script>') ||
    !galleryScript.includes("addEventListener('hashchange', revealFragment)") ||
    !galleryScript.includes('if (element instanceof HTMLDetailsElement) element.open = true')) {
  errs.push('examples/gallery/: missing the hash opener for alternate runs');
}

// A reader who meets an example in Updates looks for it in Examples as well. Match each
// link to a card: by name, by the page the card opens, or by the steps of a shared graph.
// Only a gallery example that was archived on purpose may be missing.
const browser = JSON.parse(editor.match(/const EXAMPLE_BROWSER = (\[[\s\S]*?\n\]);/)[1]);
const shelf = new Set(browser.map(card => card.slug));
const pages = browser.flatMap(card => [card.demo, card.interactive]).filter(Boolean).map(page => page.split('#')[0]);
const steps = graph => JSON.stringify(graph.nodes.filter(n => n.type !== 'comment').map(n => [n.type, n.fields]));
const graphs = new Map(workshop.map(row => [steps(row.graph), row.slug]));
// One shared workflow that became two cards.
const split = new Map([['Two new video steps turn one picture into another.', ['particle-morph', 'ink-transition']]]);
const onShelf = id => shelf.has(id.split('--')[0]) || targets.get(id)?.kind === 'archive';
function inExamples(link) {
  const url = new URL(link), [kind, value] = url.hash.slice(1).split(/=(.*)/s), path = url.pathname.slice(1);
  if (kind === 'g') return shelf.has(graphs.get(steps(JSON.parse(gunzipSync(Buffer.from(value, 'base64url'))))));
  if (['example', 'library', 'field'].includes(kind)) return onShelf(value);
  if (path.startsWith('guide/examples/')) return onShelf(path.split('/')[2]);
  return path === 'examples/gallery/' || pages.some(page => path.startsWith(page));
}
const offers = /^https:\/\/nanoodle\.com\/(?:(?:guide\/)?examples\/|#(?:g|example|library|field)=)/;
assert(editor.includes('const UPD_TRY_RE = ' + offers + ';'), 'the editor and this check disagree on what opens an example');
let offered = 0;
updates.forEach((e, i) => {
  const where = `updates.json #${i} (${e.date} "${e.text.slice(0, 50)}…")`;
  for (const x of e.examples || []) if (!onShelf(x.id)) errs.push(`${where}: ${x.id} has no card in Examples`);
  const apart = [...split].find(([text]) => e.text.startsWith(text))?.[1];
  for (const link of [e.workflow, ...(e.text.match(/https:\/\/\S+/g) || [])].filter(u => offers.test(u))) {
    offered++;
    if (apart ? !apart.every(slug => shelf.has(slug)) : !inExamples(link.replace(/[.,)。]+$/, '')))
      errs.push(`${where}: ${link.slice(0, 80)} has no card in Examples. Add it to examples/workshop.json and run node scripts/sync-examples.mjs`);
  }
});
assert(offered >= 18, 'lost the links from Updates to examples');

if (errs.length) { console.error('✗ Updates example links:\n  ' + errs.join('\n  ')); process.exit(1); }
console.log(`✓ Updates example links: ${links} links across ${updates.filter(e => e.examples).length} entries resolve to saved results, ${offered} more links have a card in Examples`);
