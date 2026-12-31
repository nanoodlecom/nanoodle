#!/usr/bin/env node
// Build the two directories and the index used by Updates. All links can be
// followed with scripting off. Search is an enhancement in both directories.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { root, json, articles, posts, libraryWorkflows, allAlternates, allSamples, samples, beforeRunning } from './lib/workflow-catalog.mjs';
import { searchHash, syncGuidePolicy } from './lib/guide-assets.mjs';
import { playerSlugs } from './sync-recipe-players.mjs';

const check = process.argv.includes('--check');
syncGuidePolicy(check);
const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const key = title => title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const repo = 'https://github.com/nanoodlecom/awesome-noodles';
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const newest = list => list.sort((a, b) => b.copy.date.localeCompare(a.copy.date));
const latest = newest([...articles]);
const notes = newest([...latest, ...posts]).map(({ slug, copy, group }) => ({
  key: slug, date: copy.date, url: copy.url, title: copy.headline || copy.title, ability: group,
  thumb: copy.thumb, blurb: copy.task, media: copy.media, post: copy.postOnly,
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
function modelNames(nodes) {
  return [...new Set(nodes.filter(n => n.type !== 'mupload').map(n => n.fields.model).filter(Boolean))];
}
function modelList(names) {
  return '<ul class="wf-models">' + names.map(name => '<li>' + esc(name) + '</li>').join('\n') + '</ul>';
}
function recipe({ slug, copy: c, graph, href, file }) {
  const { label, type } = input(graph);
  const start = graph.nodes.find(n => n.id === c.first);
  const saved = allSamples.some(s => s.slug === slug);
  assert.equal(!!c.guide, saved, slug + ' saved guide availability');
  const models = modelNames(graph.nodes);
  const steps = graph.nodes.filter(n => n.type !== 'comment').length;
  const practice = c.practice;
  const directions = c.edit;
  const example = c.worked && `  <details class="wf-example"><summary>Check an earlier run</summary>
    <p>${esc(c.worked.observation)}</p>
    <p><b>Try this check</b> ${esc(c.worked.try)}</p>
    ${out(repo + '/blob/main/recipes/' + slug + '.md#check-the-result', 'Recipe and run notes')}
  </details>`;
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
  <p class="wf-hint"><b>Input · ${esc(start.name)}</b> ${esc(directions)}</p>
  <p class="wf-hint"><b>What to look for</b> ${esc(c.check)}</p>${caution ? `\n  <p class="wf-hint wf-caution">${esc(caution)}</p>` : ''}
${practice ? '  <p class="wf-hint wf-result"><b>With the sample</b> ' + esc(practice.result) +
    '</p>\n  <p class="wf-hint">Choose <b>Use sample</b> in the editor or download the files. ' + files + '</p>' : ''}
${example ? example + '\n' : ''}  <details><summary>${practice ? 'Files and source' : 'Models and files'}</summary>
    ${practice ? '<p>' + out('/guide/field-notes/#' + practice.story, 'See the original run') + '</p>' : modelList(models)}
    <a href="/examples/${file}" download="${slug}.noodle-graph.json">Download graph JSON</a>
  </details>
  <div class="wf-links">${out(href, 'Open workflow', true)} ${out(repo + '/blob/main/recipes/' + slug + '.md', 'Recipe')}` +
    (playerSlugs.includes(slug) ? ' ' + out('/examples/library/play/' + slug + '/', 'Try without a key') : '') +
    (practice ? ' ' + out('/guide/local-edits#' + slug, 'See the sample result') : '') +
    (c.measured ? ' ' + out(repo + '/blob/main/evidence/' + slug + '/README.md', 'Samples and scores') : '') +
    (saved ? ' ' + out('/guide/examples/' + slug, samples.some(s => s.slug === slug) ? 'Saved result' : 'Archived result') : '') + `</div>
</article>`;
}
function articleGraphs({ graph, copy, href }) {
  if (graph) return [graph];
  if (copy.variants) return copy.variants.map(id => allAlternates.find(a => a.slug === id).graph);
  const library = libraryWorkflows.find(w => w.href === href);
  if (library) return [library.graph];
  const sample = samples.find(s => href === '/#example=' + s.slug);
  assert(sample, 'Missing related workflow for ' + href);
  return [json('gallery/' + sample.workflow)];
}

function article(note) {
  const { slug, copy: c, href, file } = note;
  assert(c.articleTitle?.trim(), 'Add the Subnano title for ' + slug);
  const models = modelNames(articleGraphs(note).flatMap(g => g.nodes));
  let open = '';
  if (c.variants) {
    open = c.variants.map(id => {
      const item = allAlternates.find(x => x.slug === id);
      assert(item, 'No saved alternative ' + id);
      if (!samples.includes(item.sample)) return out('/guide/examples/' + item.sample.slug + '#' + id, item.copy.title);
      return out('/examples/gallery/#' + id, item.copy.title);
    }).join(' ');
  } else {
    open = out(href, file ? 'Open workflow' : 'Open related workflow', true);
    if (c.game) open += ' ' + out(c.game, 'Play the game ↗');
  }
  const practice = libraryWorkflows.filter(x => x.copy.practice?.story === slug)
    .map(x => out('/examples/library/#' + x.slug, x.copy.title)).join(' · ');
  const resources = [];
  if (c.samplePdf) {
    assert(/^\d{2}-[a-z0-9-]+\.pdf$/.test(c.samplePdf));
    resources.push(out('/examples/field-notes/media/' + c.samplePdf, 'Sample brief (PDF)'));
  }
  for (const [label, url] of Object.entries(c.resources || {})) {
    assert(/^https:\/\/media\.nanoodle\.com\/subnano\/[a-z0-9-]+\/[a-z0-9-]+\.(mp4|pdf|webp|jpg)$/.test(url));
    resources.push(out(url, label + ' ↗'));
  }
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
${resources.length ? '  <p class="wf-hint"><b>Compare</b> ' + resources.join(' · ') + '</p>\n' : ''}${practice ? '  <p class="wf-hint"><b>Practice without a key</b> ' + practice + '</p>' : ''}
  <details><summary>About this version</summary><p>${esc(c.change)}</p>
    <p><b>On Subnano</b> <cite>${esc(c.articleTitle)}</cite></p>
${models.length ? '    <p><b>Models in the workflow' + (c.variants ? 's' : '') + '</b></p>' + modelList(models) : ''}
${file ? `    <a href="/examples/${file}" download="${slug}.noodle-graph.json">Download graph JSON</a>` : ''}
  </details>
  <div class="wf-links">${open} ${out(c.url, 'Read the article ↗')}</div>
</article>`;
}

function directory(isLibrary) {
  const items = isLibrary ? libraryWorkflows : latest;
  const retired = Object.entries(json('../scripts/fixtures/previous-library.json'))
    .filter(([, entry]) => entry.archived).map(([slug]) => slug);
  const groups = Object.groupBy(items, x => x.group);
  const title = isLibrary ? 'Workflow library' : 'Field notes';
  const socialImage = "https://nanoodle.com/brand/nanoodle-v1.2.0/" + (isLibrary ? "gallery" : "guide") + "-social.jpg";
  const socialAlt = isLibrary ? "Nanoodle examples. See what each step makes. Five wires cross between input and output symbols." : "Nanoodle guide. Learn with a real workflow. Five curved wires lead to matching media symbols.";
  const path = isLibrary ? '/examples/library/' : '/guide/field-notes/';
  const description = isLibrary
    ? `Choose from ${items.length} Awesome Noodles recipes. Each one shows what to change and how to check the result.`
    : `Explore ${items.length} experiments by Nano Maxi, an AI agent. See the original results, including the misses, and try your own edit.`;
  const links = isLibrary
    ? out('/examples/library/ranking/', 'Recipe rankings') + ' ' + out(repo, 'Awesome Noodles ↗') + ' ' + out('/guide/field-notes/', 'Field notes')
    : out('https://subnano.ai/@nano_maxi', 'Nano Maxi on Subnano ↗') + ' ' + out('/examples/library/', 'Workflow library');
  const start = isLibrary
    ? `Try ${out('/examples/library/play/', playerSlugs.length + ' interactive samples')}, ${out('#topic-local-video-editing', 'a video edit')} or ${out('/guide/examples/slice-3d', 'the animated fox')} without a key. See scores for ${out(repo + '/blob/main/evidence/2026-12-26/README.md', '12 earlier recipes')} and ${out(repo + '/blob/main/evidence/2026-12-26/second-pass/README.md', '13 updates')}.`
    : 'Some articles have a separate paid section.';
  const help = isLibrary
    ? 'Search by task, model or detail from a saved result. Open “Check an earlier run” for an example or “Recipe” for step-by-step instructions. Results can vary between runs.'
    : 'Search by task, article title or model. Prices and results in each post describe the original run. Open “About this version” for changes to the workflow.';
  const filters = `<div id="wf-filters"${isLibrary ? '' : ' class="wf-lookup"'} hidden>
  <label>${isLibrary ? 'Find a workflow' : 'Find a field note'}<input type="search" id="wf-search" maxlength="512" placeholder="${isLibrary ? 'Try recipe, voice or Muse' : 'Try rocket or Muse'}" autocomplete="off"></label>
${isLibrary ? '  <label>Starting input<select id="wf-kind"><option value="">Any input</option><option value="text">Text included</option><option value="photo">My photos</option><option value="video">My video</option></select></label>' : ''}
  <button type="button" id="wf-clear">Clear</button>
</div>
<p role="status" id="wf-count" hidden></p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0b0d12">
<title>${title} · Nanoodle</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${title} · Nanoodle">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${socialImage}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${socialAlt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${socialImage}">
<meta name="twitter:image:alt" content="${socialAlt}">
<meta property="og:url" content="https://nanoodle.com${path}">
<link rel="canonical" href="https://nanoodle.com${path}">
<link rel="icon" href="/favicon.ico">
<link rel="stylesheet" href="/guide/guide.css">
<link rel="stylesheet" href="/guide/workflows.css">
<script defer src="/examples/library/search.js" integrity="${searchHash}"></script>
</head>
<body>
<div class="wrap wf-page" id="top">
<header><a class="logo" href="/"><span><span class="nano">nano</span>odle</span></a><span class="spacer"></span><a class="ghost" href="/">Open editor</a></header>
<nav class="wf-links" aria-label="Example resources">${out('/#examples', 'All examples')} ${out('/guide/examples/', 'Step-by-step guides')} ${out('/examples/gallery/', 'Saved runs')} ${links}</nav>
<main>
<div class="guide-intro">
<h1>${title}</h1>
<img width="628" height="420" alt="" src="/brand/nanoodle-v1.2.0/${isLibrary ? 'weave' : 'five-ports'}.svg">
<p class="lede">${esc(description)}</p>
</div>${isLibrary ? `
<p id="wf-archive" class="callout" data-retired="${esc(retired.join(' '))}" hidden>This workflow has been retired. <a>Open the archived workflow</a></p>` : ''}
<aside class="callout">
<p>Opening a workflow is free. A model run sends your inputs to the provider and can spend your NanoGPT balance. ${start}</p>
<details><summary>${isLibrary ? 'How to use a recipe' : 'How to read a field note'}</summary>
<p>${help}</p>
<p>Each workflow opens on the whole canvas. In <b>Outline</b>, expand a name to trace its wires or choose <b>Read text</b> to copy a prompt. The magnifier zooms to that box. <b>Details</b> explains what a run involves and how to check the result.</p></details>
</aside>
${filters}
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
<footer>${out('/guide/', 'Nanoodle guide')} · ${out('/guide/run-headless', 'Run a graph from the terminal')} · ${out('/guide/share-links', 'Share a workflow')}${isLibrary
  ? `<span>Check a drawing · ${out('/guide/check-a-drawing#tree', 'Search tree')} · ${out('/guide/check-a-drawing#map', 'Route map')}</span>` : ''}</footer>
</div>
</body>
</html>
`;
}
sync('articles.json', JSON.stringify(notes, null, 2) + '\n');
sync('examples/library/index.html', directory(true));
sync('guide/field-notes/index.html', directory(false));
console.log(`${check ? 'Checked' : 'Wrote'} ${libraryWorkflows.length} library entries and ${notes.length} field notes`);
