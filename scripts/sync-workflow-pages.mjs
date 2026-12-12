#!/usr/bin/env node
// Build the two directories and the index used by Updates. All links can be
// followed with scripting off. Only the library has an optional search box.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { root, articles, libraryWorkflows, alternates, samples, beforeRunning } from './lib/workflow-catalog.mjs';
const check = process.argv.includes('--check');
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const key = title => title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const repo = 'https://github.com/nanoodlecom/awesome-noodles';
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const latest = [...articles].sort((a, b) => b.copy.date.localeCompare(a.copy.date));
const notes = latest.map(({ slug, copy, group }) => ({
  key: slug, date: copy.date, url: copy.url, title: copy.title, ability: group,
  thumb: copy.thumb, blurb: copy.task, media: copy.media,
}));
function sync(path, body) {
  const file = join(root, '..', path);
  if (existsSync(file) && readFileSync(file, 'utf8') === body) return;
  assert(!check, path + ' has changed. Run node scripts/sync-workflow-pages.mjs');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
}
function input(graph) {
  const uploads = graph.nodes.filter(n => n.type.endsWith('upload'));
  if (!uploads.length) return { label: 'Text included', type: 'text' };
  const clips = uploads.filter(n => n.type === 'vupload').length;
  if (clips) {
    const sound = uploads.some(n => n.type === 'aupload') ? ' + audio' : '';
    return { label: (clips === 1 ? '1 video' : clips + ' videos') + sound, type: 'video' };
  }
  return { label: uploads.length > 1 ? `Bring ${uploads.length} images` : 'Bring a photo', type: 'photo' };
}
const out = (href, label, primary = false) =>
  `<a${primary ? ' class="wf-open"' : ''} href="${esc(href)}">${esc(label)}</a>`;
function recipe({ slug, copy: c, graph, href, file }) {
  const { label, type } = input(graph);
  const start = graph.nodes.find(n => n.id === c.first);
  const saved = samples.some(s => s.slug === slug);
  assert.equal(!!c.guide, saved, slug + ' saved guide availability');
  const models = [...new Set(graph.nodes.filter(n => n.type !== 'mupload').map(n => n.fields.model).filter(Boolean))];
  const steps = graph.nodes.filter(n => n.type !== 'comment').length;
  const practice = c.practice;
  const directions = c.edit;
  const caution = beforeRunning(c);
  const files = practice && Object.entries(practice.files).map(([id, link]) => {
    const node = graph.nodes.find(n => n.id === id);
    assert(node && /^https:\/\/media\.nanoodle\.com\/subnano\/[a-z0-9/-]+[\w.-]+$/.test(link), slug + ' practice file');
    const name = link.split('/').at(-1);
    assert(/^[a-z0-9-]+\.(mp3|mp4)$/.test(name));
    return `<a href="/examples/practice/${name}" download>${esc(node.name)}</a>`;
  }).join(' · ');
  return `<article id="${slug}" class="wf-card" data-input="${type}">
  <div class="wf-meta"><span>${label}</span><span>${practice ? 'Local · no key' : steps + ' steps'}</span></div>
  <h3>${esc(c.title)}</h3>
  <p>${esc(c.task)}</p>
  <p class="wf-hint"><b>Start with ${esc(start.name)}</b> ${esc(directions)}</p>
  <p class="wf-hint"><b>What to look for</b> ${esc(c.check)}</p>${caution ? `\n  <p class="wf-hint wf-caution">${esc(caution)}</p>` : ''}
${practice ? '  <p class="wf-hint wf-result"><b>With the sample</b> ' + esc(practice.result) +
    '</p>\n  <p class="wf-hint">Choose <b>Use sample</b> in the editor or download the files. ' + files + '</p>' : ''}
  <details><summary>${practice ? 'Files and source' : 'Models and files'}</summary><p class="wf-models">${practice ? out('/guide/field-notes/#' + practice.story, 'See the original run') : models.map(esc).join(' · ')}</p>
    <a href="/examples/${file}" download="${slug}.noodle-graph.json">Download graph JSON</a>
  </details>
  <div class="wf-links">${out(href, 'Open workflow', true)} ${out(repo + '/blob/main/recipes/' + slug + '.md', 'Recipe')}` +
    (practice ? ' ' + out('/guide/local-edits#' + slug, 'See the sample result') : '') + (saved ? ' ' + out('/guide/examples/' + slug, 'Saved result') : '') + `</div>
</article>`;
}
function article({ slug, copy: c, href, file }) {
  let open = '';
  if (c.variants) {
    open = c.variants.map(id => {
      const item = alternates.find(x => x.slug === id);
      assert(item, 'No saved alternative ' + id);
      return out('/examples/gallery/#' + id, item.copy.title);
    }).join(' ');
  } else {
    open = out(href, file ? 'Open workflow' : 'Open related workflow', true);
    if (c.game) open += ' ' + out(c.game, 'Play the game ↗');
  }
  const practice = libraryWorkflows.filter(x => x.copy.practice?.story === slug)
    .map(x => out('/examples/library/#' + x.slug, x.copy.title)).join(' · ');
  if (c.referenceAudio) assert(/^\d{2}-[a-z0-9-]+\.mp3$/.test(c.referenceAudio), slug);
  const reference = c.referenceAudio
    ? `  <p class="wf-hint"><b>Listen first</b> This recording goes into the video step.</p>
  <audio controls preload="none" aria-label="Saved sound for ${esc(c.title)}" src="/examples/field-notes/media/${c.referenceAudio}"></audio>
` : '';
  const media = c.thumb ? `<img loading="lazy" decoding="async" alt="" width="112" height="112" src="/${esc(c.thumb)}">` : '';
  return `<article id="${slug}" class="wf-card">
  <div class="wf-note">${media}<div>
    <time datetime="${c.date}">${date.format(new Date(c.date))}</time>
    <h3>${esc(c.title)}</h3>
  </div></div>
  <p>${esc(c.task)}</p>
${reference}  <p class="wf-hint"><b>Try</b> ${esc(c.edit)}</p>
  <p class="wf-hint"><b>What to look for</b> ${esc(c.check)}</p>
${practice ? '  <p class="wf-hint"><b>Practice without a key</b> ' + practice + '</p>' : ''}
  <details><summary>About this version</summary><p>${esc(c.change)}</p>
${file ? `    <a href="/examples/${file}" download="${slug}.noodle-graph.json">Download graph JSON</a>` : ''}
  </details>
  <div class="wf-links">${open} ${out(c.url, 'Read the article ↗')}</div>
</article>`;
}

function directory(isLibrary) {
  const items = isLibrary ? libraryWorkflows : latest;
  const groups = Object.groupBy(items, x => x.group);
  const title = isLibrary ? 'Workflow library' : 'Field notes';
  const path = isLibrary ? '/examples/library/' : '/guide/field-notes/';
  const description = isLibrary
    ? `Find a task in ${items.length} editable workflows from Awesome Noodles. Each recipe shows the inputs, the first change to try and a way to check the result.`
    : `Explore ${items.length} experiments by Nano Maxi, an AI agent. See the original results and try the workflows, including the ones that missed the brief.`;
  const links = isLibrary
    ? out(repo, 'Awesome Noodles ↗') + ' ' + out('/guide/field-notes/', 'Field notes')
    : out('https://subnano.ai/@nano_maxi', 'Nano Maxi on Subnano ↗') + ' ' + out('/examples/library/', 'Workflow library');
  const start = isLibrary
    ? `<b>First time here?</b> Try ${out('#topic-local-video-editing', 'editing a saved video')} or ${out('/guide/examples/slice-3d', 'animating the fox')} without a key.`
    : `<b>Reading a run</b> The dates, prices and results belong to the original articles. Open “About this version” for changes to the models, prompts and inputs. Some articles include a separate paid section.`;
  const filters = `<div id="wf-filters" hidden>
  <label>Find a workflow<input type="search" id="wf-search" placeholder="Try recipe, voice or Muse" autocomplete="off"></label>
  <label>Starting input<select id="wf-kind"><option value="">Any input</option><option value="text">Text included</option><option value="photo">My photos</option><option value="video">My video</option></select></label>
  <button type="button" id="wf-clear">Clear</button>
</div>
<p role="status" id="wf-count" hidden></p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Nanoodle</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${title} · Nanoodle">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="https://nanoodle.com/og-card.png">
<meta property="og:url" content="https://nanoodle.com${path}">
<link rel="canonical" href="https://nanoodle.com${path}">
<link rel="icon" href="/favicon.ico">
<link rel="stylesheet" href="/guide/guide.css">
<link rel="stylesheet" href="/guide/workflows.css">
${isLibrary ? '<script src="/examples/library/search.js" defer></script>' : ''}
</head>
<body>
<div class="wrap wf-page" id="top">
<header><a class="logo" href="/"><span><span class="nano">nano</span>odle</span></a><span class="spacer"></span><a class="ghost" href="/">Open editor</a></header>
<nav class="wf-links" aria-label="Example resources">${out('/guide/examples/', 'Step-by-step guides')} ${out('/examples/gallery/', 'Saved runs')} ${links}</nav>
<main>
<h1>${title}</h1>
<p class="lede">${esc(description)}</p>
<aside class="callout"><p>${start} Opening a workflow is free. Running a model sends inputs to the provider and can spend NanoGPT balance. Review the cost before you run.</p>
<p>In the editor, select the first step. Use <b>Connections</b> to follow a wire and <b>Read text</b> to see a long prompt.</p></aside>
${isLibrary ? filters : ''}
<nav class="wf-jumps" aria-label="Browse by subject">
${Object.entries(groups).map(([g, entries]) => `<a href="#topic-${key(g)}">${esc(g)} <span>${entries.length}</span></a>`).join('\n')}
</nav>
${Object.entries(groups).map(([g, entries]) => `<section id="topic-${key(g)}">
<div class="wf-heading"><h2>${esc(g)}</h2>${out('#top', 'Back to top ↑')}</div>
<div class="wf-grid">
${entries.map(isLibrary ? recipe : article).join('\n')}
</div>
</section>`).join('\n')}
</main>
<footer>${out('/guide/', 'Nanoodle guide')} · ${out('/guide/run-headless', 'Run a graph from the terminal')} · ${out('/guide/share-links', 'Share a workflow')}</footer>
</div>
</body>
</html>
`;
}
sync('articles.json', JSON.stringify(notes, null, 2) + '\n');
sync('examples/library/index.html', directory(true));
sync('guide/field-notes/index.html', directory(false));
console.log(`${check ? 'Checked' : 'Wrote'} ${libraryWorkflows.length} library entries and ${notes.length} field notes`);
