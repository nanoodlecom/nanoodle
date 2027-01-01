#!/usr/bin/env node
// Render saved workflow outputs. No network, credentials, or model calls.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { imageDimensions } from './lib/image-dimensions.mjs';
import { galleryFilename } from './lib/workflow-download.mjs';
import { briefFiles } from './lib/brief-files.mjs';
import { recordingNotes } from './lib/recording-notes.mjs';
import { alternateEditorial, alternateEdits, editorial, mediaLabels as types, leadKind, sampleType } from './lib/gallery-editorial.mjs';
import { modelCount, sources, tasks } from './lib/gallery-tasks.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../examples/gallery');
import { displayedSamples as samples, cards, recordedCards, briefs, galleryStarters, archivedGallery, reruns } from './lib/workflow-catalog.mjs';
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
// Preserve the generated text, including Markdown hard-break spaces, without
// introducing trailing whitespace into generated HTML source.
const textHtml = s => esc(s).replace(/[ \t]+$/gm, ws => [...ws].map(c => c === ' ' ? '&#32;' : '&#9;').join(''));
const local = file => {
  if (!/^[\w/-]+\.[\w]+$/.test(file) || file.includes('..') || !existsSync(join(root, file))) {
    throw Error('Missing/invalid sample asset: ' + file);
  }
  return esc(file);
};
const checkedGraph = (file, hash) => {
  const bytes = readFileSync(join(root, local(file)));
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw Error('Graph changed: ' + file);
  return bytes;
};

const port = (type, label = types[type]) => `<span class="port-label" data-type="${esc(type)}">${esc(label)}</span>`;
const cost = s => `${s.costExact ? '' : 'at least '}$${Number(s.costUsd.toFixed(5))}`;
const openLink = graph => 'https://nanoodle.com/#g=' + gzipSync(graph).toString('base64url');
const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const date = s => `<time datetime="${esc(s.date)}">${dateFormat.format(new Date(s.date))}</time>`;

function outputLabel(output) {
  const [title, ...technical] = output.label.replace(/^\d+\. /, '').split(' · ');
  return { title, technical: technical.join(' · ') };
}

function renderOutput(s, o, { square = false, portrait = false, leadCaption } = {}) {
  const src = local(o.src);
  const { title, technical } = leadCaption || outputLabel(o);
  const name = esc(o.alt || title + ' — ' + s.title);
  const download = `<a class="download" href="${src}" download aria-label="Download ${esc(title)}">Download <span aria-hidden="true">↓</span></a>`;
  const metadata = technical ? `<small>${esc(technical)}</small>` : '';
  const { track, notes = '' } = ['video', 'audio'].includes(o.kind) ? recordingNotes(o) : {};
  const caption = `<figcaption><span><strong>${esc(title)}</strong>${metadata}</span>${download}${notes}</figcaption>`;
  if (o.kind === 'text') {
    const text = textHtml(readFileSync(join(root, src), 'utf8'));
    return `<figure class="text-output"><details><summary>${esc(title)}</summary><blockquote>${text}</blockquote></details><figcaption class="text-meta">${metadata}${download}</figcaption></figure>`;
  }

  let media;
  if (o.kind === 'video') {
    const posterPath = o.src.replace(/\.mp4$/, '-poster.webp');
    const poster = local(posterPath !== o.src && existsSync(join(root, posterPath)) ? posterPath : s.preview);
    media = `<video controls playsinline${o.loop ? ' loop' : ''} preload="none" poster="${poster}" ${imageDimensions(join(root, poster))} aria-label="${name}"><source src="${src}" type="video/mp4">${track}</video>`;
  } else if (o.kind === 'audio') {
    media = `<div class="audio-player">${port('audio', 'Saved audio')}<audio controls preload="none" aria-label="${name}"><source src="${src}" type="audio/mpeg">${track}</audio></div>`;
  } else if (o.kind === 'image') {
    const stillPath = o.src.replace(/\.gif$/, '-still.webp');
    const still = stillPath !== o.src && existsSync(join(root, stillPath)) ? local(stillPath) : '';
    const animated = still ? ` data-animated-src="${src}" data-still-src="${still}"` : '';
    media = `<a href="${src}" aria-label="Open full-size image: ${name}"><img src="${still || src}"${animated} alt="${name}" ${imageDimensions(join(root, still || src))} loading="lazy"></a>`;
  } else if (o.kind === 'game') {
    // A model wrote it: the frame has no origin of its own to reach, and _headers gives the file the same sandbox.
    const poster = local(o.src.replace(/\.html$/, '.jpg'));
    media = `<div class="playable"${s.slug === 'build-a-3d-game' ? ' data-requires-webgl' : ''}>
<img src="${poster}" alt="${name}" ${imageDimensions(join(root, poster))} loading="lazy">
<button type="button" hidden>Play the game</button>
<template><iframe src="${src}" title="${name}" sandbox="allow-scripts" allow="fullscreen"></iframe></template>
<p role="status"></p>
</div>`;
  } else {
    throw Error('Unsupported sample output: ' + o.kind);
  }
  return `<figure class="output media-${o.kind}${square ? ' media-square' : ''}${portrait ? ' media-portrait' : ''}">${media}${caption}</figure>`;
}

function renderOutputGrid(s, outputs, className = '') {
  return `<div class="output-grid ${className}">${outputs.map(o => renderOutput(s, o)).join('\n')}</div>`;
}

function renderInputs(inputs) {
  return inputs.map(i => i.src
    ? `<figure class="input-media"><a href="${local(i.src)}"><img src="${local(i.src)}" alt="${esc(i.label)}" ${imageDimensions(join(root, i.src))} loading="lazy"></a><figcaption>${esc(i.label)}</figcaption></figure>`
    : `<div class="text-input"><h4>${esc(i.label)}</h4><p>${esc(i.text)}</p></div>`).join('\n');
}

function renderRunDetails(s, label, inputs = s.inputs) {
  const models = s.models.map(model => `<li><code>${esc(model)}</code></li>`).join('');
  const note = s.workflowNote ? `<p class="technical">${esc(s.workflowNote)}</p>` : '';
  return `<details class="run-details">
<summary>${esc(label)}</summary>
<div class="run-detail-body">
${inputs.length ? `<div class="inputs">${renderInputs(inputs)}</div>` : ''}
<div class="run-models">${models ? `<h4>Models in this run</h4><ul>${models}</ul>` : '<p>All nodes run locally.</p>'}${note}</div>
</div>
</details>`;
}

function renderEarlier(s) {
  const old = s.original;
  if (!old) return '';
  return `<details class="run-details" id="${esc(s.slug)}--previous">
<summary>Earlier run · <b>${esc(s.previousTitle)}</b> · ${date(old)} · ${cost(old)}</summary>
<div class="alternate-body">
${renderOutputGrid(old, old.outputs)}
${renderRunDetails({ ...old, workflowNote: null }, 'Earlier inputs and models')}
</div></details>`;
}

function renderAlternate(s, a) {
  checkedGraph(a.graph, a.graphSha256);
  const graph = checkedGraph(a.workflow, a.workflowSha256);
  checkedGraph(a.sourceGraph, a.sourceGraphSha256);
  return `<details class="alternate" id="${esc(s.slug + '--' + a.id)}"><summary><img src="${local(a.preview)}" alt="" ${imageDimensions(join(root, a.preview))} loading="lazy"><b>Another run: ${esc(a.title)}</b></summary>
<div class="alternate-body">
<p class="technical">${date(a)} · Saved run <strong>${cost(a)}</strong></p>
<p class="alternate-note">${esc(alternateEditorial[a.id] || a.note)}</p>
<p class="sample-edit"><strong>First edit</strong> ${esc(alternateEdits[a.id])}</p>
<p class="technical alternate-review">${esc(a.review)}</p>
${renderOutputGrid(a, a.outputs)}
${renderRunDetails(a, 'Inputs for this version')}
<div class="actions"><a class="button primary" href="${openLink(graph)}">Open this version <span aria-hidden="true">↗</span></a><a class="button secondary" href="${local(a.workflow)}" download="${galleryFilename(a.workflow)}">Download this version</a><a class="button quiet" href="${local(a.graph)}">Original graph</a><a class="button quiet" href="${local(a.sourceRun)}">Run record</a></div>
</div></details>`;
}

function partitionOutputs(s, copy) {
  if (!s.outputs?.length) throw Error('Sample has no saved output: ' + s.slug);
  const kind = leadKind(s);
  const featured = copy.compare
    ? s.outputs.filter(o => o.kind === (copy.type === 'video' ? 'video' : kind))
    : [copy.lead === undefined ? s.outputs.find(o => o.kind !== 'text') || s.outputs[0] : s.outputs[copy.lead]];
  if (!featured.length || featured.includes(undefined)) throw Error('Invalid lead output: ' + s.slug);
  return [featured, s.outputs.filter(o => !featured.includes(o))];
}

function renderStarter(slug, workflow) {
  const starter = galleryStarters.find(s => s.slug === slug);
  if (!starter) return '';
  const { copy, graph, href, inputs } = starter;
  const practice = inputs.map(i => `<a href="${local(i.src)}" download>${esc(i.label)}</a> for <strong>${esc(i.name)}</strong>`);
  const steps = modelCount(graph);
  return `<aside class="task-starter" aria-labelledby="${slug}-starter">
<p class="technical">Starter · ${steps} model step${steps === 1 ? '' : 's'} instead of ${modelCount(JSON.parse(workflow))}</p>
<h3 id="${slug}-starter">${esc(copy.title)}</h3>
<p>${esc(copy.edit)}</p>${practice.length ? `<p>Or download the ${practice.join(' and the ')}.</p>` : ''}
<div class="actions"><a class="button starter-open" href="https://nanoodle.com${esc(href)}">Open starter <span aria-hidden="true">↗</span></a><a class="button quiet" href="${local(slug + '/starter.json')}" download="${galleryFilename(slug + '/starter.json')}">Download starter</a></div>
</aside>`;
}

function renderAssets(slug, asset) {
  const link = (file, label) => `<a class="button secondary" href="${local(file)}" download>${label} <span aria-hidden="true">↓</span></a>`;
  if (slug === 'build-a-3d-game') return link(asset, 'Knight GLB') + link(slug + '/windmill.glb', 'Windmill GLB');
  if (slug === 'slice-3d') return link(asset, 'Fox GLB') + link(slug + '/walk.png', 'Slice sheet') +
    link(slug + '/layout.json', 'Sheet layout') + `<a class="button quiet" href="${local(slug + '/credits.txt')}">Fox credits</a>`;
  if (slug === 'photo-to-editable-layers') return `<button type="button" class="button secondary" id="download-layers" hidden>Download layered SVG <span aria-hidden="true">↓</span></button>` +
    link(slug + '/layers.json', 'Layer positions') +
    '<span role="status" id="layer-status" hidden>Four movable PNG layers in one Inkscape file.</span>';
  return asset ? link(asset, 'Download GLB') : '';
}

// A reference is an independently made target. It never borrows a price,
// review, output or model attribution from a different set of prompts.
function renderBrief(s, brief) {
  const card = cards[s.slug];
  const workflow = checkedGraph(brief.workflow, brief.workflowSha256);
  const prompts = JSON.parse(workflow).nodes.filter(n => n.type === 'text')
    .map(n => ({ label: n.name, text: n.fields.text }));
  const media = brief.art.filter(o => o.kind !== 'file');
  const sample = { title: card.title, preview: card.thumb.slice('examples/gallery/'.length) };
  const compare = media.length > 1;
  const billing = s.slug === 'one-prompt-looping-gif' ? 'Both GIFs are billed. The total can be unknown until the calls finish.' : 'Review the estimate before running.';
  return `<div class="sample-top brief${compare ? ' brief-pair' : ''}">
<header class="sample-intro">
<div class="sample-meta">${port(sampleType(s))}<span>Design brief · ${esc(brief.name)}</span></div>
<h2 id="${s.slug}-title">${esc(card.title)}</h2>
<p class="sample-summary">${esc(card.task)}</p>
<div class="actions">
<a class="button primary" href="${openLink(workflow)}">Open workflow <span aria-hidden="true">↗</span></a>
<a class="button secondary" href="/guide/examples/${s.slug}">Step-by-step guide</a>
</div>
<p class="technical sample-cost">Free to open. Run uses your NanoGPT balance. ${billing}</p>
</header>
<div class="brief-media">
${compare ? renderOutputGrid(sample, media, 'comparisons') : renderOutput(sample, media[0], { square: sampleType(s) === 'model3d' })}
<p><strong>Design reference</strong> · ${esc(brief.made)} A model run will produce its own version.</p>
${briefFiles(brief, { root, local, esc })}
</div>
<div class="brief-start">
<p class="sample-edit"><strong>First edit</strong> ${esc(card.edit)}</p>
</div>
</div>
<div class="sample-notes">
<div><h3>How it runs</h3><p>${esc(brief.how)}</p></div>
<div><h3>What to look for</h3><p>${esc(card.check)}</p></div>
</div>
<details class="run-details"><summary>Read the ${prompts.length === 1 ? 'prompt' : 'prompts'}</summary>
<div class="run-detail-body"><div class="inputs">${renderInputs(prompts)}</div></div></details>
${renderStarter(s.slug, workflow)}
<div class="actions sample-files"><a class="button quiet" href="${local(brief.workflow)}" download="${galleryFilename(brief.workflow)}">Download workflow</a><a class="button quiet back-link" href="#workflow-index">All workflows <span aria-hidden="true">↑</span></a></div>
<details class="run-details recorded" id="${s.slug}--recorded">
<summary>Recorded run · <b>${esc(recordedCards[s.slug].title)}</b> · ${cost(s)}</summary>`;
}

const sections = samples.map(s => {
  const copy = editorial[s.slug], card = recordedCards[s.slug], brief = briefs[s.slug];
  checkedGraph(s.slug + '/graph.json', s.graphSha256);
  const workflow = checkedGraph(s.workflow, s.workflowSha256);
  const [featured, supporting] = partitionOutputs(s, copy);
  const input = copy.pairInput ? s.inputs[0] : null;
  const related = copy.related && samples.find(other => other.slug === copy.related);
  const downloads = [
    `<a class="button secondary" href="${local(s.workflow)}" download="${galleryFilename(s.workflow)}">Download workflow</a>`,
    s.workflow === s.slug + '/graph.json' ? '' :
      `<a class="button quiet" href="${local(s.slug + '/graph.json')}" download="${galleryFilename(s.slug + '/graph.json')}">Original sampled graph</a>`,
  ].join('');
  return `<section id="${esc(s.slug)}" class="sample" aria-labelledby="${esc(s.slug)}-title" tabindex="-1">${brief ? "\n" + renderBrief(s, brief) : ""}
<div class="sample-top${featured.length > 1 ? ' sample-top-wide' : ''}">
<header class="sample-intro">
<div class="sample-meta">${port(sampleType(s))}<span>Saved sample</span>${date(s)}</div>
<h2 id="${esc(s.slug)}${brief ? '-recorded' : ''}-title"${copy.indexTitle ? ' class="long-title"' : ''}>${esc(card.title)}</h2>
<p class="sample-summary">${esc(card.task)}</p>
${brief ? '' : renderStarter(s.slug, workflow)}
<p class="sample-edit"><strong>${galleryStarters.some(t => t.slug === s.slug) ? 'First edit in the full workflow' : 'First edit'}</strong> ${esc(card.edit)}</p>
<div class="actions">
<a class="button primary" href="${openLink(workflow)}">${brief ? 'Open recorded version' : 'Open workflow'} <span aria-hidden="true">↗</span></a>
<a class="button secondary" href="/guide/examples/${esc(s.slug)}${brief ? '#result' : ''}">Step-by-step guide</a>${s.evidence ? `
<a class="button quiet" href="${esc(s.evidence)}">Compare trials and scores</a>` : ''}
${renderAssets(s.slug, copy.asset)}
</div>
<p class="technical sample-cost">Saved run <strong>${cost(s)}</strong> <span>·</span> ${s.models.length ? 'Live prices vary' : 'Local processing'}</p>
</header>
${input ? `<div class="media-pair">${renderOutput(s, featured[0], { square: true, leadCaption: copy.leadCaption })}${renderInputs([{ ...input, label: 'Source photo' }])}</div>`
  : featured.length > 1 ? renderOutputGrid(s, featured, 'comparisons') : renderOutput(s, featured[0], { portrait: copy.portrait })}
</div>
<div class="sample-notes">
<div><h3>How it runs</h3><p>${esc(copy.workflow)}</p></div>
${copy.review ? `<div><h3>What to look for</h3><p>${esc(copy.review)}</p>${related ? `<a class="related-link" href="#${esc(related.slug)}">Compare with ${esc(cards[related.slug].title)} <span aria-hidden="true">↗</span></a>` : ''}</div>` : ''}
</div>
${supporting.length ? `<div class="other-outputs"><h3>More from this run</h3>${renderOutputGrid(s, supporting)}</div>` : ''}${s.answer ? `
<details class="run-details"><summary>Which pictures passed?</summary><p>${esc(s.answer)}</p></details>` : ''}
${renderRunDetails(s, 'Inputs and run details', input ? s.inputs.slice(1) : s.inputs)}${s.original ? "\n" + renderEarlier(s) : ""}
<div class="actions sample-files">${downloads}<a class="button quiet back-link" href="#workflow-index">All workflows <span aria-hidden="true">↑</span></a></div>${brief ? '\n</details>' : ''}
${(s.alternates || []).map(a => renderAlternate(s, a)).join('\n')}
</section>`;
}).join('\n');

const mark = briefs['sketch-to-svg'];
const flat = local(mark.art.find(o => o.src.endsWith('.png')).src);
const sleeve = local(cards['sketch-to-svg'].thumb.slice('examples/gallery/'.length));
const hero = `<div class="hero">
<div class="hero-copy">
<p class="eyebrow">Workflow gallery</p>
<h1>What do you<br>want to <span>make?</span></h1>
<p class="lead">Launch a product in three formats, prototype a lamp in 3D or light a film set at dusk. See the brief, the result and the steps behind it.</p>
<div class="actions"><a class="button primary" href="#workflow-index">Browse ${samples.length} tasks <span aria-hidden="true">↓</span></a><a class="button secondary" href="#sketch-to-svg">Design a mark</a><a class="button quiet" href="/examples/gallery/ranking/?sort=utility&order=desc">See rankings</a></div>
<p class="billing">Open for free. Running models uses your NanoGPT balance. <a href="#slice-3d">Animate the fox</a> locally without a key.</p>
</div>
<figure class="hero-feature">
<figcaption><span>${port('image', 'Design reference')}</span><strong>${esc(cards['sketch-to-svg'].title)}</strong></figcaption>
<a class="hero-frames" href="#sketch-to-svg" aria-label="Explore the Southbound record sleeve">
<span class="hero-frame"><img src="${flat}" alt="A black swift crossing a red sun" ${imageDimensions(join(root, flat))} fetchpriority="high"><span>${port('image', 'Flat artwork')}</span></span>
<span class="hero-connector" aria-hidden="true"></span>
<span class="hero-frame"><img src="${sleeve}" alt="The mark on the Southbound sleeve and record" ${imageDimensions(join(root, sleeve))}><span>${port('image', 'Sleeve mockup')}</span></span>
</a>
</figure>
</div>`;

const searchTypes = Object.entries(types).filter(([type]) => samples.some(s => sampleType(s) === type));
const directory = `<nav class="directory" id="workflow-index" aria-label="All workflows" tabindex="-1">
<div class="directory-tools" hidden>
<label>Find a task <input type="search" id="workflow-search" placeholder="Task or model" maxlength="150"></label>
<label>I have <select id="workflow-input"><option value="">Any input</option>${Object.entries(sources).map(([type, label]) => `<option value="${type}">${label}</option>`).join('')}</select></label>
<label>I want <select id="workflow-type"><option value="">Any output</option>${searchTypes.map(([type, label]) => `<option value="${type}">${label}</option>`).join('')}</select></label>
<button class="button secondary" id="workflow-clear" type="button">Reset</button>
</div>
<p class="directory-status" aria-live="polite" hidden></p>
<ul class="directory-list">${samples.map(s => {
  const copy = editorial[s.slug];
  const { goal, from, material, result, terms } = tasks[s.slug];
  const starter = galleryStarters.find(t => t.slug === s.slug);
  const thumb = briefs[s.slug] ? cards[s.slug].thumb.slice('examples/gallery/'.length) : s.preview;
  const keywords = [s.slug, s.title, briefs[s.slug]?.name, recordedCards[s.slug].title, cards[s.slug].title, cards[s.slug].task, cards[s.slug].edit, copy?.summary, starter?.copy.title,
    ...from.map(input => sources[input]), types[sampleType(s)], ...s.inputs.map(i => i.label), ...s.models].filter(Boolean).join(' ');
  return `<li data-type="${esc(sampleType(s))}" data-from="${from.join(' ')}" data-terms="${esc(terms)}" data-search="${esc(keywords)}"><a href="#${esc(s.slug)}"><img src="${local(thumb)}" alt="" ${imageDimensions(join(root, thumb))} loading="lazy"><span><strong>${esc(goal)}</strong>${port(sampleType(s), material + ' → ' + result)}</span></a></li>`;
}).join('\n')}</ul>
<div class="actions"><a class="button quiet" href="/guide/examples/">Workflow guides</a><a class="button quiet" href="/examples/library/">Full library</a><a class="button quiet" href="/guide/field-notes/">Field notes</a><a class="button quiet" href="../iron-verdict/">Play Iron Verdict <span aria-hidden="true">↗</span></a></div>
</nav>`;

// Only a bookmarked fragment exposes one of these links. The script uses the
// same href for navigation as a visitor with scripting disabled.
const moved = archivedGallery.flatMap(({ sample: { slug, alternates } }) => {
  const link = (id, target) => `<a class="archive-link" id="${esc(id)}" href="/guide/examples/${esc(slug)}#${esc(target)}">View this archived result in its guide <span aria-hidden="true">↗</span></a>`;
  return [link(slug, 'result'), ...(reruns[slug] ? [link(slug + '--previous', 'previous')] : []),
    ...(alternates || []).map(a => link(slug + '--' + a.id, slug + '--' + a.id))];
}).join('\n');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Workflow gallery · nanoodle</title>
<meta name="description" content="Find a workflow for your photo, clip, model or text. Inspect saved results, download the files and start with your own material in nanoodle.">
<meta property="og:type" content="website">
<meta property="og:site_name" content="nanoodle">
<meta property="og:title" content="Workflow gallery · nanoodle">
<meta property="og:description" content="See a saved result, inspect its inputs and open the workflow to try your own edit.">
<meta property="og:url" content="https://nanoodle.com/examples/gallery/">
<meta property="og:image" content="https://nanoodle.com/brand/nanoodle-v1.2.0/gallery-social.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Nanoodle examples. See what each step makes. Five wires cross between input and output symbols.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="https://nanoodle.com/brand/nanoodle-v1.2.0/gallery-social.jpg">
<meta name="twitter:image:alt" content="Nanoodle examples. See what each step makes. Five wires cross between input and output symbols.">
<meta name="theme-color" content="#0b0d12">
<link rel="canonical" href="https://nanoodle.com/examples/gallery/">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="stylesheet" href="/brand/pages.css">
<link rel="stylesheet" href="gallery.css">
<link rel="stylesheet" href="recording.css">
<script src="gallery.js" defer></script>
<script type="module" src="task-search.js"></script>
<script src="recording.js" defer></script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
<div class="site-bar page-bar">
<a class="gallery-brand" href="/" aria-label="nanoodle home"><img src="/favicon-32.png" width="32" height="32" alt=""><img src="/brand/nanoodle-v1.0.0/assets/wordmark-gradient.svg" width="102" height="18" alt=""></a>
<nav aria-label="Site"><a class="button quiet" href="/guide/examples/">Workflow guides</a><a class="button secondary" href="/#examples">All examples <span aria-hidden="true">↗</span></a></nav>
</div>
</header>
<main id="main" tabindex="-1">
${moved}
${hero}
${directory}
<div class="samples">
${sections}
</div>
</main>
<footer class="site-footer"><div><p>Editor languages · <a href="/es/">Español</a> · <a href="/fr/">Français</a> · <a href="/de/">Deutsch</a> · <a href="/pt/">Português</a> · <a href="/ja/">日本語</a></p><nav aria-label="Gallery resources"><a href="samples.json">Sample details</a><a href="https://github.com/nanoodlecom/awesome-noodles">awesome-noodles</a><a href="https://branding.nanoodle.com/">Brand guidelines</a></nav></div></footer>
</body>
</html>
`;

const target = join(root, 'index.html');
// Node 20 vs 22 gzip streams differ; normalize #g= payloads to the sha of the
// decoded graph JSON so --check stays green across the CI matrix.
const normalizeShareLinks = (s) => s.replace(/#g=[A-Za-z0-9_-]+/g, (m) => {
  try {
    const json = gunzipSync(Buffer.from(m.slice(3), 'base64url')).toString('utf8');
    return '#g=sha256:' + createHash('sha256').update(json).digest('hex');
  } catch {
    return m;
  }
});
if (process.argv.includes('--check')) {
  const onDisk = existsSync(target) ? readFileSync(target, 'utf8') : '';
  if (normalizeShareLinks(onDisk) !== normalizeShareLinks(html)) throw Error('Sample page stale: run node scripts/sync-gallery-samples.mjs');
} else writeFileSync(target, html);
console.log(`Verified ${samples.length} saved runs${process.argv.includes('--check') ? '' : '; rendered gallery page'}`);
