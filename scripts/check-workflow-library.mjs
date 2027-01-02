#!/usr/bin/env node
// Cross-check the independent routes people use to reach a workflow. No network.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { runInNewContext } from 'node:vm';
import { root, read, json, allAlternates, alternates, samples, cards, briefs, articles, libraryWorkflows, fieldWorkflows, otherWorkflows } from './lib/workflow-catalog.mjs';
import { parseExamples } from './check-example-models.mjs';
import { inAllLanguages } from './lib/editor-i18n.mjs';
import { announced, workshop, starters, tutorials, handsOn, libraryInputPhotos } from './lib/example-browser.mjs';
import { workflowFixtures, additionalDownloads } from './lib/workflow-tutorial.mjs';
import { playerSlugs } from './sync-recipe-players.mjs';
import { loadEngine } from './play-engine.mjs';

// The two SVG tutorials compare actual complexity, including shading that
// survived tracing. Count the exported paths and distinct literal colours.
for (const [file, paths, colours, gradients] of [
  ['dragon.svg', 122, 27, 5],
  ['alternates/camp-badge/vec-image.svg', 16, 8, 0],
]) {
  const svg = read('gallery/sketch-to-svg/' + file);
  assert.equal((svg.match(/<path\b/g) || []).length, paths, file);
  assert.equal(new Set(Array.from(svg.matchAll(/\bfill="(#[\da-f]+)"/gi), m => m[1].toLowerCase())).size, colours, file);
  assert.equal((svg.match(/<(?:linear|radial)Gradient\b/g) || []).length, gradients, file);
  assert.doesNotMatch(svg, /<image\b/i);
}
const site = 'https://nanoodle.com';
const html = read('../index.html');
const examples = parseExamples(html);
const links = JSON.parse(html.match(/const EXAMPLE_LINKS = (\{[\s\S]*?\n\});/)[1].replace(/,\n\}$/, '\n}'));
const sources = json('field-notes/media/sources.json');
const media = new Set();
const sha = value => createHash('sha256').update(value).digest('hex');
const base = join(root, '..');
for (const script of ['sync-examples', 'sync-workflow-pages', 'sync-gallery-samples', 'sync-guide-examples']) {
  execFileSync(process.execPath, ['scripts/' + script + '.mjs', '--check'], { cwd: base, stdio: 'inherit' });
}
// Keep source URLs usable by scripts. Only editable workflows should open
// as projects, and two different examples need distinct download names.
const downloads = new Map();
const pages = [
  'examples/library/index.html', 'examples/gallery/index.html', 'guide/field-notes/index.html',
  'examples/iron-verdict/index.html', 'examples/motion/moon-scout/index.html',
  'examples/motion/toast-flip/index.html', 'grimpack-v2/v2/index.html',
  'guide/graph-format.html', 'guide/last-crossing.html',
  ...readdirSync(join(base, 'guide/examples')).filter(f => f.endsWith('.html')).map(f => 'guide/examples/' + f),
];
for (const page of pages) {
  const source = readFileSync(join(base, page), 'utf8');
  for (const [, href, filename] of source.matchAll(/<a\b[^>]*\bhref="([^"]+\.json)" download(?:="([^"]+)")?/g)) {
    const url = new URL(href, site + '/' + page);
    if (url.origin !== site) continue;
    const data = JSON.parse(readFileSync(join(base, url.pathname), 'utf8'));
    if (!Array.isArray(data.nodes)) {
      assert(!filename?.endsWith('.noodle'), 'Non-workflow download ' + href);
      continue;
    }
    assert.match(filename || '', /^[\w-]+\.noodle$/, page + ' download ' + href);
    assert.equal(downloads.get(filename) ?? url.pathname, url.pathname, filename + ' names different workflows');
    downloads.set(filename, url.pathname);
  }
}
assert(downloads.size >= libraryWorkflows.length, 'Missing workflow downloads');
console.log('Checked', downloads.size, 'distinct .noodle downloads');

function checkGraph({ slug, graph, copy, kind, file }) {
  const id = (kind || 'example') + '/' + slug;
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  assert.equal(nodes.size, graph.nodes.length, id + ' duplicate node ID');
  assert(nodes.has(copy.first) && nodes.get(copy.first).type !== 'comment', id + ' invalid first step');
  for (const value of [copy.title, copy.desc || copy.task, copy.check]) {
    assert(value?.trim() && !/TODO|undefined|^U[0-9A-F]{8}$/.test(value), id + ' incomplete guide');
  }
  if (file && copy.sha256) assert.equal(sha(read(file)), copy.sha256, id + ' inconsistent digest');
  const ids = new Set(), edges = new Map();
  for (const l of graph.links) {
    assert(l.id && !ids.has(l.id), id + ' duplicate wire ID');
    ids.add(l.id);
    assert(nodes.has(l.from.node) && nodes.has(l.to.node) && l.from.port && l.to.port, id + ' broken wire ' + l.id);
    if (!edges.has(l.from.node)) edges.set(l.from.node, []);
    edges.get(l.from.node).push(l.to.node);
  }
  const seen = new Set(), visiting = new Set();
  function visit(node) {
    assert(!visiting.has(node), id + ' cycle through ' + node);
    if (seen.has(node)) return;
    visiting.add(node);
    for (const to of edges.get(node) || []) visit(to);
    visiting.delete(node);
    seen.add(node);
  }
  if (kind === 'field' && copy.referenceAudio) {
    const name = copy.referenceAudio, source = sources[name];
    assert.match(name, /^\d{2}-[a-z0-9-]+\.mp3$/);
    assert.equal(source.article, slug);
    const tracks = graph.nodes.flatMap(n => n.fields.modelOpts?.reference_audios || []);
    assert.deepEqual(tracks, [source.url], slug + ' must preview the recording used by the video step');
    const bytes = readFileSync(join(root, 'field-notes/media', name));
    assert.equal(bytes.length, source.bytes);
    assert.equal(sha(bytes), source.sha256);
    media.add(name);
  }
  if (kind === 'field' && copy.samplePdf) {
    const name = copy.samplePdf, source = sources[name];
    const file = readFileSync(join(root, 'field-notes/media', name));
    assert.match(source.url, /^https:\/\/media\.nanoodle\.com\/subnano\/[a-z0-9-]+\/[a-z0-9-]+\.pdf$/);
    assert.equal(source.article, slug);
    assert.equal(sha(file), source.sha256);
    assert.equal(file.length, source.bytes);
    const record = links[sha(JSON.stringify(graph))];
    assert.equal(record.samplePdf, 'data:application/pdf;name=' + name + ';base64,' + file.toString('base64'));
    media.add(name);
  }
  for (const n of nodes.values()) {
    visit(n.id);
    assert(Number.isFinite(n.x) && Number.isFinite(n.y), id + ' missing node position ' + n.id);
    const input = n.type === 'model3d' && n.fields.sample ? 'sample'
      : { upload: 'image', aupload: 'audio', vupload: 'video', mupload: 'model' }[n.type];
    if (kind !== 'field' || !input) continue;
    const match = /^examples\/field-notes\/media\/(\d{2}-[a-z0-9-]+\.(?:mp4|mp3|wav|png|jpg|webp|glb))$/.exec(n.fields[input]);
    assert(match, id + ' missing or non-local ' + input);
    const filename = match[1], source = sources[filename];
    assert.equal(source?.article, slug, id + ' unreviewed media ' + filename);
    assert.match(source.url, /^https:\/\/media\.nanoodle\.com\/subnano\/[a-z0-9._/-]+$/i, id + ' public source ' + filename);
    const bytes = readFileSync(join(base, n.fields[input]));
    assert.equal(bytes.length, source.bytes, filename);
    assert.equal(sha(bytes), source.sha256, filename);
    if (input === 'sample') {
      assert.match(filename, /\.glb$/);
      assert.equal(bytes.readUInt32LE(0), 0x46546c67, 'GLB signature');
      assert.equal(bytes.readUInt32LE(8), bytes.length, 'GLB length');
    }
    media.add(filename);
  }
}
for (const card of examples) {
  assert(!/^U[0-9A-F]{8}$/.test(card.em), card.slug + ' broken emoji');
  checkGraph({ slug: card.slug, graph: card.graph, copy: card });
}
for (const x of otherWorkflows) checkGraph(x);

// Exercise the same normalization, form and results builders that recipients
// use. The catalog is the independent expectation for the cost guidance.
const engine = loadEngine();
const { deriveTitle: titleFor, exampleBrief } = runInNewContext(read('../app-title.js') + '\n({ deriveTitle, exampleBrief })');
const note = { type: 'comment', name: 'Start here', fields: { text: 'An ordinary note' } };
const text = { type: 'text', fields: { text: 'A short story.' } };
assert.equal(titleFor({ nodes: [note, text] }), 'A short story');
note.fields.text = 'The title\n\nAn explanation\n\nA last tip';
assert.equal(titleFor({ nodes: [note] }), 'AI Workflow');
assert.equal(titleFor({ nodes: [note, text] }), 'The title');
for (const [task, check, expected] of [
  ['x'.repeat(180), 'A last tip', 180],
  ['x'.repeat(181), 'A last tip', 0],
  ['x'.repeat(360), 'Start with Scene brief.', 360],
  ['x'.repeat(361), 'Start with Scene brief.', 0],
  ['Two\nlines', 'Start with Scene brief.', 0],
]) {
  note.fields.text = 'The title\n\n' + task + '\n\n' + check;
  assert.equal(exampleBrief({ nodes: [note, text] }).task.length, expected, check);
}
note.name = 'Planning';
assert.equal(titleFor({ nodes: [note, text] }), 'A short story');
let forms = 0, editorOnly = 0;
for (const { slug, kind, graph, copy } of [...examples, ...otherWorkflows]) {
  const id = (kind || 'example') + '/' + slug;
  const player = engine.materialize(graph);
  if (!kind || ['library','field','alternate'].includes(kind)) {
    const title = slug === 'slice-3d' ? 'Sprite stack' : (kind ? copy : cards[slug]).title;
    assert.equal(titleFor(graph), title, id + ' title');
    if (kind === 'library') assert.equal(exampleBrief(graph)?.task, copy.task, id + ' app tagline');
  }
  const blocked = graph.nodes.some(n => n.type === 'model3d');
  const local = !!copy?.practice || slug === 'slice-3d' || (kind === 'field' && slug === 'grimpack-v2');
  const endpoint = slug === 'custom-endpoint';
  for (const n of player.nodes) assert.equal(!!n.unknown, n.type === 'model3d', id + ' ' + n.type);
  assert.deepEqual({ ...engine.runRequirements(player) },
    { blocked, local, endpoint, models: !blocked && !local && !endpoint }, id + ' run guidance');
  if (blocked) { editorOnly++; continue; }
  const inputs = engine.deriveInputs(player);
  const results = engine.deriveOutputs(player);
  assert(inputs.length && inputs.every(x => x.label && x.title && x.kind && x.field), id + ' input controls');
  assert(results.length && results.every(n => engine.primaryOutputPort(n).name), id + ' result ports');
  assert(Array.isArray(engine.deriveSettings(player)), id + ' settings');
  forms++;
}
function requirements(...types) {
  const nodes = types.map((type, i) => ({ id: 'n' + i, type }));
  return { ...engine.runRequirements(engine.materialize({ nodes, links: [] })) };
}
const neutral = { blocked: false, local: false, endpoint: false, models: false };
assert.deepEqual(requirements(), neutral);
assert.deepEqual(requirements('comment'), neutral);
assert.deepEqual(requirements('text', 'future-step'), { ...neutral, blocked: true });
assert.deepEqual(requirements('audio'), { ...neutral, models: true });
assert.deepEqual(requirements('decide-branch', 'endpoint'), { ...neutral, models: true, endpoint: true });
console.log(`Verified ${forms} shared app forms and ${editorOnly} editor-only workflows`);
const expected = [...media].sort();
assert.deepEqual(expected, Object.keys(sources).sort());
assert.deepEqual(expected, readdirSync(join(root, 'field-notes/media')).filter(x => x !== 'sources.json').sort());
assert.deepEqual(readdirSync(join(root, 'field-notes')).sort(), ['catalog.json', 'media', ...fieldWorkflows.map(x => x.slug + '.json')].sort());

const practiceFiles = json('practice/sources.json');
const seenPractice = new Set();
const localTypes = new Set(['vupload','aupload','combine','soundtrack','trim','vframes','extractaudio','comment']);
for (const { slug, graph, copy } of libraryWorkflows.filter(c => c.copy.practice)) {
  assert(graph.nodes.every(n => localTypes.has(n.type)), slug + ' must run without a model');
  assert(articles.some(x => x.slug === copy.practice.story), slug + ' needs a field note');
  const inputs = graph.nodes.filter(n => n.type.endsWith('upload')).map(n => n.id);
  assert.deepEqual(Object.keys(copy.practice.files).sort(), inputs.sort(), slug + ' files');
  for (const url of Object.values(copy.practice.files)) {
    const name = url.split('/').at(-1), source = practiceFiles[name];
    const bytes = readFileSync(join(root, 'practice', name));
    assert.equal(url, source?.url, name);
    assert.equal(sha(bytes), source.sha256, name);
    assert.equal(bytes.length, source.bytes, name);
    seenPractice.add(name);
  }
}
assert.deepEqual([...seenPractice].sort(), Object.keys(practiceFiles).sort());
assert.deepEqual(readdirSync(join(root, 'practice')).sort(), [...seenPractice, 'sources.json'].sort());
const slugs = new Set(), urls = new Set();
const fieldPage = read('../guide/field-notes/index.html');
const libraryPage = read('library/index.html');
for (const x of fieldWorkflows) {
  if (x.copy.workflowOnly === true) {
    assert(!articles.some(a => a.slug === x.slug), 'Standalone workflow listed as an article');
    assert(!fieldPage.includes('id="' + x.slug + '"'), 'Unpublished story in the field notes');
  }
  if (x.slug === 'grimpack-v2') {
    const stack = x.graph.nodes.find(n => n.type === 'slice-3d');
    assert.deepEqual([stack.fields.frames, stack.fields.slices, stack.fields.palette], [12, 120, 36]);
    const views = x.graph.nodes.filter(n => n.type === 'sprite-stack-render');
    assert.deepEqual(views.map(n => n.fields.yaw), [66, 144]);
    assert(views.every(v => x.graph.links.some(l => l.from.node === stack.id &&
      l.from.port === 'sheet' && l.to.node === v.id && l.to.port === 'sheet')));
  }
}
for (const x of [...libraryWorkflows, ...articles]) {
  const { slug, copy, kind, href } = x;
  const key = kind + '/' + slug;
  assert(!slugs.has(key), 'duplicate ' + key);
  slugs.add(key);
  const page = kind === 'field' ? fieldPage : libraryPage;
  assert.equal(page.split('id="' + slug + '"').length, 2, key + ' missing or duplicate anchor');
  if (href) assert(page.includes('href="' + href + '"'), 'missing editor link ' + key);
  if (kind === 'library') {
    const card = page.split('id="' + slug + '"')[1].split('</article>')[0];
    const link = 'https://github.com/nanoodlecom/awesome-noodles/blob/main/recipes/' + slug + '.md#check-the-result';
    assert.equal(card.includes(link), !copy.practice, key + ' worked example link');
    const results = 'https://github.com/nanoodlecom/awesome-noodles/blob/main/evidence/' + slug + '/README.md';
    assert.equal(card.includes(results), !!copy.measured, key + ' saved results');
    if (copy.worked) {
      const text = unescapeCopy(card);
      assert(text.includes(copy.worked.observation) && text.includes(copy.worked.try), key + ' missing worked example');
    }
    continue;
  }
  assert.match(copy.url, /^https:\/\/subnano\.ai\/@nano_maxi\/[a-z0-9-]+$/);
  assert(!urls.has(copy.url), 'duplicate ' + copy.url);
  urls.add(copy.url);
  assert(copy.edit?.trim() && copy.change?.trim(), key + ' needs first edit and version information');
  assert(page.includes('href="' + copy.url + '"'), 'missing article ' + slug);
  if (copy.samplePdf) assert(page.includes('href="/examples/field-notes/media/' + copy.samplePdf + '"'));
  for (const url of Object.values(copy.resources || {})) assert(page.includes('href="' + url + '"'));
  if (copy.thumb) assert(existsSync(join(base, copy.thumb)), slug + ' missing image');
  if (slug === 'grimpack-v2') {
    assert.equal(copy.game, 'https://nanoodle.com/grimpack-v2/');
    assert(page.includes('href="' + copy.game + '"'));
  }
  if (slug === 'grimpack') {
    assert.equal(copy.game, 'https://media.nanoodle.com/games/grimpack/play/index.html');
    assert(page.includes('href="' + copy.game + '"'));
    assert.match(x.graph.license, /MIT License[\s\S]*Mikkel Garcia/);
  }
  if (x.file) continue;
  if (copy.variants) {
    for (const id of copy.variants) {
      const item = allAlternates.find(x => x.slug === id);
      assert(item, id);
      const path = alternates.includes(item) ? '/examples/gallery/' : '/guide/examples/' + item.sample.slug;
      assert(page.includes('href="' + path + '#' + id + '"'), id + ' saved variation');
    }
  } else if (href.startsWith('/#example=')) assert(Object.hasOwn(cards, href.split('=')[1]), href);
  else if (href.startsWith('/#library=')) assert(slugs.has('library/' + href.split('=')[1]), href);
  else assert.fail('Unknown article target ' + href);
}
for (const entry of json('../updates.json').filter(u => u.workflow)) {
  const u = new URL(entry.workflow);
  if (u.origin === site && u.hash.startsWith('#library=')) assert(slugs.has('library/' + u.hash.slice(9)), entry.text);
}
for (const page of [fieldPage, libraryPage]) {
  for (const [, url] of page.matchAll(/(?:href|src)="(\/[^"]+)"/g)) {
    const { pathname } = new URL(url, site);
    assert(existsSync(join(base, pathname.endsWith('/') ? pathname + 'index.html' : pathname)) ||
      existsSync(join(base, pathname + '.html')), 'broken path ' + pathname);
  }
}
// Compare decompressed bytes so different zlib versions cannot mask stale links.
const gallery = read('gallery/index.html');
// The picker must list the union of active examples exactly once, even
// though a gallery result can also have an Awesome Noodles recipe.
const browser = JSON.parse(html.match(/const EXAMPLE_BROWSER = (\[[\s\S]*?\n\]);/)[1]);
const active = [...examples, ...articles.filter(a => a.file), ...workshop, ...starters, ...libraryWorkflows, ...tutorials, ...announced];
assert.deepEqual(browser.map(x => x.slug).sort(), [...new Set(active.map(x => x.slug))].sort());
// Read each download independently of the runner list, including the extra
// cases and legacy fields shipped with the conditional tutorial.
const fixtures = workflowFixtures();
const fixtureNames = new Set(fixtures.map(f => f.slug));
assert.equal(fixtureNames.size, fixtures.length, 'runner fixture names must be unique');
const inspected = [...fixtures, ...additionalDownloads(fixtures)];
for (const path of new Set(downloads.values())) {
  const graph = json('..' + path);
  assert(inspected.some(row => isDeepStrictEqual(row.graph, graph)), path + ' missing from CLI inspection');
}
// Example literals come from a VM with its own object prototypes.
for (const { slug, graph } of structuredClone(active)) {
  assert(fixtures.some(row => isDeepStrictEqual(row.graph, graph)), slug + ' missing from runner checks');
}
for (const { file } of [...workshop, ...announced, ...tutorials, ...starters]) {
  const download = json('../' + file);
  const matches = fixtures.filter(f => isDeepStrictEqual(f.graph, download));
  assert.equal(matches.length, 1, file + ' must appear once in runner checks, found ' + matches.map(f => f.slug));
}
for (const slug of ['greeting', 'fox-view', 'crossing-cover', 'workshop/goblin-moves',
  'announced/song-to-music-video', 'tutorial/choose-a-writer', 'gallery/sketch-to-svg/starter']) {
  assert(fixtureNames.has(slug), 'missing runner name ' + slug);
}
assert.deepEqual(browser.slice(0, 3).map(e => e.slug),
  ['one-photo-whole-campaign', 'pdf-to-particle-title', 'pip-radio'], 'review the leading projects together');
assert.deepEqual([...new Set(browser.map(e => e.kind === 'field' ? e.slug : e.related).filter(Boolean))].sort(),
  articles.map(a => a.slug).sort(), 'keep every Subnano workflow article reachable from Examples');
assert.deepEqual(browser.filter(e => e.interactive).map(e => e.slug).sort(), [...playerSlugs, ...Object.keys(handsOn)].sort());
const topics = new Set([...html.matchAll(/<button type="button" data-topic="([^"]+)"/g)].map(m => m[1]));
for (const card of browser) {
  const { kind, slug, related, movie, captions } = card;
  const row = active.find(x => x.slug === slug);
  assert.equal(kind, row.kind || 'example', slug + ' must open the right source');
  const shown = kind === 'example' ? { ...row, ...card } : card;
  for (const label of [shown.title, shown.task || shown.desc]) {
    assert(inAllLanguages(label), slug + ' missing an Examples translation for ' + label);
  }
  assert.equal(!!card.library || kind === 'library', libraryWorkflows.some(x => x.slug === slug), slug);
  assert(card.topics.length && card.topics.every(tag => topics.has(tag)), slug + ' missing filter');
  if (card.interactive) {
    assert.equal(card.interactive, handsOn[slug] || 'examples/library/play/' + slug + '/');
    assert(shown.thumb && !card.photoset && !card.audio && (!movie || card.demo === card.interactive), slug);
    const [path, anchor] = card.interactive.split('#');
    assert.match(path, /^examples\/(?:[\w-]+\/)+$/, slug + ' must open a published player or the gallery sandbox');
    const page = read('../' + path + 'index.html');
    if (anchor) assert(page.includes('id="' + anchor + '"') || page.includes('data-design="' + anchor + '"'), slug);
  }
  for (const [src, label] of card.photoset || []) {
    assert(shown.thumb && !movie && !card.audio && existsSync(join(base, src)), src);
    assert(inAllLanguages(label), slug + ' missing image label ' + label);
    if (src.endsWith('.svg')) {
      const svg = read('../' + src);
      assert.match(svg, /width="198mm" height="220mm"/);
      assert.doesNotMatch(svg, /<(?!\/?(?:svg|title|rect|g|text|line)\b)|\son\w+\s*=|href|url\(/i);
    }
  }
  if (card.table) {
    assert(libraryInputPhotos(slug) && inAllLanguages(card.table.title), slug);
    const source = row.graph.nodes.find(n => n.name === card.table.title);
    assert.equal(card.table.rows.map(r => r.join(r.length === 2 ? ': ' : ' | ')).join('\n'), source.fields.text.trim());
  }
  if (card.audio) {
    assert(shown.thumb && !movie && card.audio.lines.length > 1, slug);
    assert.match(card.audio.src, /^examples\/gallery\/[\w-]+\/[\w-]+\.mp3$/);
    assert(readFileSync(join(base, card.audio.src)).length > 0, slug);
    let last = -1;
    for (const [time, line] of card.audio.lines) {
      assert(Number.isFinite(time) && time >= 0 && time > last && line.trim(), slug + ' transcript');
      last = time;
    }
  }
  if (kind === 'starter') assert.equal(card.thumb, cards[card.full].thumb);
  const variations = kind === 'example' ? alternates.filter(v => v.sample.slug === slug) : [];
  assert.equal(related, articles.find(a => a.copy.open === '/#' + kind + '=' + slug
    || variations.some(v => a.copy.variants?.includes(v.slug)))?.slug);
  if (kind !== 'example') {
    assert(card.title && card.task, slug);
    assert.deepEqual(card.types, [...new Set(row.graph.nodes.filter(n => n.type !== 'comment').map(n => n.type))]);
    const record = links[sha(JSON.stringify(row.graph))];
    assert.equal(record.slug, row.full || slug);
    if (kind === 'library' && libraryInputPhotos(slug)) {
      assert.deepEqual(record.photos, { [row.copy.first]:card.photoset[0][0] }, slug + ' wrong sample input');
      assert.equal(record.photos[row.copy.first], card.thumb);
    }
    if (['workshop', 'starter', 'tutorial'].includes(kind)) {
      checkGraph(row);
      assert.equal(record.exampleFile, row.file);
      if (kind !== 'starter') assert.equal(record.check, row.copy.check);
      else assert.equal(record.kind, 'starter');
    } else if (kind === 'archive') {
      checkGraph(row);
      assert.equal('examples/gallery/' + record.unlisted, row.file);
      assert.equal(record.check, row.copy.check);
    } else assert.equal(record.kind, kind);
  }
  if (movie) {
    assert.match(readFileSync(join(base, movie)).subarray(4, 8).toString(), /^ftyp$/);
    for (const lang of captions || []) assert.match(read('../' + movie.replace(/\.mp4$/, '.' + lang + '.vtt')), /^WEBVTT/);
  }
}
assert.deepEqual(Object.values(links).filter(e => e.exampleFile).map(e => e.exampleFile).sort(),
  [...workshop, ...starters, ...tutorials].map(e => e.file).sort(), 'only reviewed files may be fetched');
// A named library link must still identify a single verified file. Never
// accept a replaced graph for the current slug, even when its guide survives.
const prior = json('../scripts/fixtures/previous-library.json');
assert.deepEqual(libraryPage.match(/id="wf-archive"[^>]+data-retired="([^"]+)"/)[1].split(' '),
  Object.keys(prior).filter(slug => prior[slug].archived), 'preserve every retired card bookmark');
for (const [slug, row] of Object.entries(prior)) {
  const named = Object.entries(links).filter(([, r]) => r.kind === 'library' && r.slug === slug);
  assert.equal(named.length, 1, slug + ' ambiguous named download');
  const graph = json('library/' + slug + '.json');
  assert.equal(named[0][0], sha(JSON.stringify(graph)), slug + ' unexpected download');
  assert.equal(named[0][0] === row.digest, !!row.archived, slug + ' wrong library version');
  assert.equal(libraryPage.includes('id="' + slug + '"'), !row.archived, slug + ' listing');
  const guide = links[row.digest];
  assert(guide.previous && guide.slug === slug && guide.first === row.first, slug + ' lost earlier guide');
  assert.deepEqual(guide.worked, row.worked, slug + ' changed earlier result');
  if (row.archived) {
    const ids = graph.nodes.map(n => [n.id, n.type]);
    assert.equal(sha(JSON.stringify([ids, graph.links])), row.wiring, slug + ' archived connections');
  }
}
for (const { slug, graph, copy } of fieldWorkflows) {
  if (copy.workflowOnly !== true) continue;
  const record = links[sha(JSON.stringify(graph))];
  assert.equal(record?.kind, 'field', slug + ' missing from the editor');
  assert.equal(record.slug, slug);
  assert.equal(record.article, undefined, slug + ' should have no article link');
}
function unescapeCopy(text) {
  return text.replaceAll('&quot;', '"').replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
}
for (const s of samples) {
  const guide = read('../guide/examples/' + s.slug + '.html');
  const card = examples.find(x => x.slug === s.slug);
  const recipe = libraryWorkflows.find(x => x.slug === s.slug)?.copy;
  const input = card.graph.nodes.find(n => n.id === card.first);
  const name = input.name?.trim() || (input.type === 'slice-3d' ? 'Slice 3D' : '');
  const directions = unescapeCopy(guide.split('<ol class="input-list">')[1]?.split('</ol>')[0] || '');
  assert(name && directions.includes('<strong>' + name + '</strong>'), s.slug + ' incomplete box name');
  assert(directions.includes('<strong>Outline</strong>') && !/Start with |<strong>Overview<\/strong>/.test(directions),
    s.slug + ' obsolete viewer directions');
  assert.equal(card.edit, cards[s.slug].edit, s.slug + ' first edit');
  assert.deepEqual(Array.from(card.also || []), cards[s.slug].also || [], s.slug + ' related steps');
  assert.equal(JSON.stringify(card.worked), JSON.stringify(briefs[s.slug] ? undefined : recipe?.worked), s.slug + ' earlier run');
  if (briefs[s.slug] && recipe)
    assert.deepEqual(links[sha(JSON.stringify(json('gallery/' + s.workflow)))].worked, recipe.worked, s.slug + ' missing recipe review');
  for (const page of [guide, gallery]) {
    assert(unescapeCopy(page).includes(card.edit), s.slug + ' missing first edit');
    for (const a of s.alternates || []) {
      const split = page.split('id="' + s.slug + '--' + a.id + '"')[1];
      const link = split?.match(/href="https:\/\/nanoodle\.com\/#g=([^"]+)"/)?.[1];
      assert(link, a.id + ' missing alternate share link');
      const { copy } = alternates.find(x => x.alt.id === a.id);
      const instructions = unescapeCopy(split.split('href="https://nanoodle.com/#g=')[0]);
      assert(instructions.includes(copy.edit), a.id + ' missing edit');
      if (a.workflowNote) assert(instructions.includes(a.workflowNote), a.id + ' missing version note');
      for (const file of [a.graph, a.workflow]) {
        const record = links[sha(JSON.stringify(json('gallery/' + file)))];
        const expected = { slug: s.slug, title: a.title, edit: copy.edit };
        const brief = briefs[s.slug];
        assert.deepEqual(record, brief ? { ...brief.recordedCard, ...expected, thumb: 'examples/gallery/' + a.preview } : expected,
          file + ' wrong instruction');
      }
      assert.equal(sha(gunzipSync(Buffer.from(link, 'base64url'))), a.workflowSha256, a.id);
      assert(split.includes(a.graph) && split.includes(a.workflow), a.id + ' missing original or working file');
    }
  }
}
console.log(`Verified ${examples.length} cards, ${libraryWorkflows.length} library workflows, ${articles.length} articles, ${alternates.length} variations and ${media.size} sample files`);
