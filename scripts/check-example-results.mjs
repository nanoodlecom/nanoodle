#!/usr/bin/env node
// Every featured workflow needs a useful pipeline and an inspectable saved result.
// Check provenance as well as links: changing a prompt must not relabel an old output.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { gunzipSync, gzipSync } from 'node:zlib';
import vm from 'node:vm';
import { nodeKinds, parseExamples } from './check-example-models.mjs';
import { editorLookup } from './check-example-alternates.mjs';
import { previousGallery } from './lib/earlier-guides.mjs';
import { loadEngine, recordingFetch } from './play-engine.mjs';
import { allSamples, archivedGallery, briefs, samples } from './lib/workflow-catalog.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const idx = readFileSync(join(ROOT, 'index.html'), 'utf8');
const examples = parseExamples(idx);
const kinds = nodeKinds(idx);
const gallery = readFileSync(join(ROOT, 'examples/gallery/index.html'), 'utf8');
const bySlug = new Map(allSamples.map(s => [s.slug, s]));
assert.equal(bySlug.size, allSamples.length, 'duplicate saved sample');
const localOnlyMatch = idx.match(/const LOCAL_ONLY_EXAMPLE_SLUGS = new Set\(\[([^\]]*)\]\)/);
assert.ok(localOnlyMatch, 'LOCAL_ONLY_EXAMPLE_SLUGS missing — teaching cards need an explicit list');
const LOCAL_ONLY = new Set([...localOnlyMatch[1].matchAll(/"([^"]+)"/g)].map(m => m[1]));
assert.deepEqual([...LOCAL_ONLY].sort(), ['custom-endpoint', 'foxglove', 'moon-scout', 'product-shot-to-3d', 'toast-flip'], 'teaching-only cards changed');
// #574 had to edit both lists when culling choice-model. sync-examples.mjs
// treats a card in only one list as extra (or refuses to sync it), so a stale
// slug here hides See result in the editor while --check still walks it.
const syncSrc = readFileSync(join(ROOT, 'scripts/sync-examples.mjs'), 'utf8');
const syncOnlyMatch = syncSrc.match(/const LOCAL_ONLY_EXAMPLE_SLUGS = new Set\(\[([^\]]*)\]\)/);
assert.ok(syncOnlyMatch, 'sync-examples.mjs LOCAL_ONLY_EXAMPLE_SLUGS missing');
const SYNC_ONLY = new Set([...syncOnlyMatch[1].matchAll(/"([^"]+)"/g)].map(m => m[1]));
assert.deepEqual([...SYNC_ONLY].sort(), [...LOCAL_ONLY].sort(),
  'index.html and sync-examples.mjs LOCAL_ONLY_EXAMPLE_SLUGS must stay lockstep');

const slugs = new Set(examples.map(e => e.slug));
assert.equal(slugs.size, examples.length, 'duplicate example card');
const curated = examples.filter(e => !LOCAL_ONLY.has(e.slug));
const curatedSlugs = new Set(curated.map(e => e.slug));
assert.deepEqual([...curatedSlugs].sort(), [
  'character-sprites', 'storyboard-relay', 'tiny-world-film', 'sketch-to-svg', 'creator-ad', 'one-prompt-looping-gif',
  'radio-play', 'add-snow-to-a-clip', 'bilingual-tea-poster', 'stitched-holiday-cards',
  'build-a-3d-game', 'idea-to-playable-game', 'day-to-night', 'same-shot-three-looks',
  'blockout-to-shot', 'idea-to-3d-model', 'photo-to-video', 'edit-with-references',
  'one-photo-whole-campaign', 'photo-to-game-ready-mesh', 'mesh-diet', 'photo-to-editable-layers',
  'slice-3d', 'restore-the-photo',
].sort(),
  'curated shelf changed: review the workflow and its saved evidence before featuring it');
assert.deepEqual(archivedGallery.map(row => row.sample.slug).sort(), [
  'story-to-shot', 'neon-shrine-duel', 'sing', 'logo-pile', 'talking-avatar', 'product-photo-to-hero-ad',
  'flux3-seedream-ideogram-arena', 'three-references-one-clip', 'color-to-manga', 'song-to-music-video',
  'orbit-the-character', 'photo-to-3d-splat', 'seamless-loop',
  'image-model-arena', 'carve-a-pumpkin', 'swap-the-character', 'talking-photo', 'mix-the-references',
  'composer-watches-your-film', 'subject-anywhere', 'grok-heygen-minimax-video-arena',
].sort(), 'review the saved runs before changing the archive');
assert.deepEqual(samples.map(s => s.slug).sort(), [...curatedSlugs].sort());
assert.deepEqual([...gallery.matchAll(/<section id="([^"]+)"/g)].map(m => m[1]).sort(), [...curatedSlugs].sort());
for (const s of LOCAL_ONLY) assert.ok(slugs.has(s), `teaching slug ${s} is not an EXAMPLES card`);

const fn = idx.slice(idx.indexOf('function openExamples()'), idx.indexOf('function closeExamples()'));
const resultExpr = fn.match(/const result=([^;]+);/)?.[1];
const thumbExpr = fn.match(/const thumb=([^;]+);/)?.[1];
assert.ok(resultExpr && thumbExpr, 'example links and thumbnails must be inspectable');
assert.ok(fn.includes('LOCAL_ONLY_EXAMPLE_SLUGS.has(ex.slug)'), 'openExamples must consult LOCAL_ONLY_EXAMPLE_SLUGS');
assert.ok(/const see=result\?/.test(fn) || /const see=result \?/.test(fn) || fn.includes('const see=result?'), 'openExamples must gate See result on truthy result');
assert.match(fn, /const opens=sample\|\|result\|\|ex\.movie\|\|ex\.photoset\?\.\[0\]\[0\];\s*const previewWrap=opens\s*\?/, 'preview links require a result, a verified video or a picture');
const file = relative => {
  assert.match(relative, /^[\w/-]+\.[\w]+$/, `invalid sample path: ${relative}`);
  assert.ok(!relative.includes('..'), `sample path escapes site: ${relative}`);
  const path = join(ROOT, relative);
  assert.ok(existsSync(path), `missing asset: ${relative}`);
  return readFileSync(path);
};
const semanticGraph = graph => ({
  nodes: graph.nodes.filter(n => n.type !== 'comment').map(n => ({id:n.id, type:n.type, fields:n.fields})),
  links: graph.links,
});

// Check the editor's digest lookup separately for each generation. A bicycle
// poster and a duck parade can share a slug and even the same first node.
const editorCopy = editorLookup(idx);
const { gallery: earlier, teaching } = JSON.parse(file('scripts/fixtures/earlier-guides.json'));
for (const [slug, entry] of Object.entries(teaching)) {
  const card = examples.find(ex => ex.slug === slug);
  assert.equal(card.previousKey, checkArchiveCopy(slug, entry.digest, entry), slug + ' previous tab');
  assert.equal(card.sourceKey, checkArchiveCopy(slug, card.graph, card), slug + ' new tab');
}
function checkArchiveCopy(slug, graphOrKey, expected, path) {
  // Only the digest remains here for files from the earliest release.
  const graph = typeof graphOrKey === 'string' ? undefined : graphOrKey;
  const key = graph ? createHash('sha256').update(JSON.stringify(graph)).digest('hex') : graphOrKey;
  const copy = editorCopy(key, graph);
  assert.equal(copy?.slug, slug, slug + ' missing archived editor guide');
  assert.equal(copy.unlisted, path, slug + ' incorrect named download');
  assert.equal(copy.title, expected.title, slug + ' incorrect guide title');
  assert.equal(copy.edit, expected.edit, slug + ' incorrect edit instructions');
  const controls = [copy.first, ...(copy.also || [])];
  assert.deepEqual(controls, [expected.first, ...(expected.also || [])], slug + ' incorrect controls');
  if (graph) for (const id of controls) assert(graph.nodes.some(n => n.id === id), slug + ' missing control ' + id);
  return key;
}

// Unlisted workflows still open from their guides. Exercise the actual published
// link so comparing it with the download below catches a stale or swapped preset.
const archivedExamples = archivedGallery.map(({ sample: { slug }, card }) => {
  const page = file('guide/examples/' + slug + '.html').toString('utf8');
  const links = [...page.matchAll(/<a class="primary" href="https:\/\/nanoodle\.com\/#g=([\w-]+)"/g)];
  assert.equal(links.length, 1, slug + ': expected one primary Open workflow link');
  const graph = JSON.parse(gunzipSync(Buffer.from(links[0][1], 'base64url')));
  return { ...card, slug, graph };
});
// Both cameras should get the same first clip, whether the visitor animates
// the toaster again or starts from the saved take without a model request.
function checkToastFlip({ graph, demo, thumb }) {
  const page = file(demo + 'index.html').toString();
  assert(page.includes('href="/#example=toast-flip"'));
  const link = page.match(/href="\/#g=([\w-]+)"/);
  assert(link, 'missing free workflow link');
  const free = JSON.parse(file(demo + 'film-the-flip.json'));
  assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(link[1], 'base64url'))), free, 'stale free workflow link');
  for (const media of [thumb, demo + 'arcade.webp', demo + 'studio.mp4', demo + 'arcade.mp4', demo + 'poses.png']) {
    assert(page.includes('"' + media.slice(demo.length) + '"'));
    file(media);
  }
  const node = (g, id) => g.nodes.find(n => n.id === id);
  const wires = g => g.links.map(({ from, to }) => from.node + '.' + from.port + ' → ' + to.node + '.' + to.port).sort();
  const outputs = input => [input + '.model → film.model', input + '.model → poses.model', 'poses.sheet → pixels.sheet'];
  assert.deepEqual(wires(graph), ['pace.text → flip.duration', 'toaster.model → flip.mesh', ...outputs('flip')].sort());
  // Azimuth is a number field on the camera, not a socket. A choice
  // connected to a nonexistent socket used to have no effect.
  assert.deepEqual(wires(free), outputs('toaster').sort());
  assert.deepEqual(free.nodes.map(n => n.type).sort(),
    ['comment', 'mupload', 'render3d', 'slice-3d', 'sprite-stack-render']);
  assert.equal(node(free, 'film').fields.azimuth, 24);
  assert.match(node(free, 'start').fields.text, /Studio cam.*Azimuth/);
  for (const id of ['film', 'poses', 'pixels']) assert.deepEqual(node(free, id).fields, node(graph, id).fields);
  const flip = node(graph, 'flip').fields;
  const url = 'https://nanoodle.com/';
  assert.equal(node(graph, 'toaster').fields.url, url + demo + 'studio.glb');
  assert.equal(flip.sample, demo + 'studio-flip.glb');
  assert.equal(node(free, 'toaster').fields.url, url + flip.sample);
  assert.equal(flip.loop, true);
  assert.equal(flip.rounds, 0);
  assert.equal(flip.duration, node(graph, 'film').fields.duration);
  assert.equal(node(graph, 'poses').fields.frames, 24);
  assert.equal(node(graph, 'pace').fields.options, '2.4\n1.2\n0.8');
  const model = file(flip.sample);
  const gltf = JSON.parse(model.subarray(20, 20 + model.readUInt32LE(12)));
  assert.equal(gltf.animations[0].name, flip.clip);
  assert.equal(gltf.animations[0].extras.loop, true);
  assert(page.includes('href="studio.glb"') && page.includes('href="studio-flip.glb"'));
  assert(page.includes(flip.prompt), 'demo must show the prompt in the workflow');
  const sheet = file(demo + 'poses.png');
  const tile = node(graph, 'poses').fields.resolution;
  assert.equal(sheet.readUInt32BE(16), 6 * tile);
  assert.equal(sheet.readUInt32BE(20), 4 * tile);
  assert.equal(sheet[25], 6, 'sprite sheet needs RGBA transparency');
}
for (const ex of [...examples, ...archivedExamples]) {
  const listed = slugs.has(ex.slug);
  const result = listed && vm.runInNewContext(resultExpr, { ex, encodeURIComponent, LOCAL_ONLY_EXAMPLE_SLUGS: LOCAL_ONLY });
  if (LOCAL_ONLY.has(ex.slug)) {
    if (ex.slug === 'toast-flip') {
      assert.equal(result, 'examples/motion/toast-flip/');
      checkToastFlip(structuredClone(ex));
    } else if (ex.slug === 'foxglove') {
      assert.equal(result, 'examples/atelier/');
      assert.equal(ex.thumb, result + 'samples/thunder-gate.webp');
      file(ex.thumb);
      const page = file(result + 'index.html').toString();
      assert(page.includes('href="/#example=foxglove"'));
      assert(page.includes('href="foxglove/"'));
      file(result + 'foxglove/index.html');
    } else if (ex.slug === 'moon-scout') {
      assert.equal(result, 'examples/motion/moon-scout/');
      assert.equal(ex.thumb, result + 'scene.webp');
      file(ex.thumb);
      const page = file(result + 'index.html').toString();
      assert(page.includes('href="/#example=moon-scout"'));
      const full = page.match(/href="\/#g=([\w-]+)"/);
      assert(full, 'missing free voice-only workflow');
      assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(full[1], 'base64url'))),
        JSON.parse(file('examples/face/pip-radio.json')));
      for (const part of ['workflow/', 'studio/']) {
        assert(page.includes('href="' + part + '"'));
        file(result + part + 'index.html');
      }
    } else assert.equal(result, '', `${ex.slug}: teaching-only card must hide See result`);
    const models = ex.graph.nodes.filter(n => kinds[n.type]?.kind);
    if (ex.slug === 'moon-scout') {
      assert.deepEqual(Array.from(models, n => n.type), ['image', 'build3d', 'facerig', 'tts', 'game']);
    } else if (ex.slug === 'foxglove') {
      assert.deepEqual(Array.from(models, n => n.type), ['artdirector', 'build3d']);
    } else assert.ok(models.length < 2, `${ex.slug}: teaching card should not look like a multi-model shelf workflow`);
    const choice = ex.graph.nodes.find(n => n.type === 'choice');
    assert.ok(choice, `${ex.slug}: teaching card needs a Choice node`);
    // Choice can retarget a URL, select a model or set the duration of a clip.
    // Never "join the pick into the prompt" — that hides the field-port lesson.
    const ep = ex.graph.nodes.find(n => n.type === 'endpoint');
    const modelTarget = ex.graph.nodes.find(n => kinds[n.type]?.kind);
    if (ep) {
      assert.ok(ex.graph.links.some(l => l.from.node === choice.id && l.to.node === ep.id && l.to.port === 'url'),
        `${ex.slug}: Choice must wire into endpoint.url so the path picker retargets the POST`);
      // #569: Path options are URL segments (/post, /anything) joined onto the
      // typed host. A leftover Path→mode wire painted "⚡ from Path" while mode
      // stayed json — a non-driving chip that taught the wrong port.
      assert.ok(!ex.graph.links.some(l => l.to.node === ep.id && l.to.port === 'mode'),
        `${ex.slug}: Path must not wire into endpoint.mode — /post and /anything are path segments, not modes`);
      assert.equal(ep.fields.mode, 'json', `${ex.slug}: typed mode stays json; Path only retargets the URL`);
      const pathOpts = String(choice.fields.options || '').split('\n').map(s => s.trim()).filter(Boolean);
      assert.deepEqual(pathOpts, ['/post', '/anything'],
        `${ex.slug}: Path options must stay URL path segments (not mode names)`);
      // Receipt is the json/chat body. Dropping both wires posts `{}` and the
      // $0 echo no longer proves the POST landed. text covers json mode; prompt
      // covers chat via endpointPrompt.
      const receipt = ex.graph.nodes.find(n => n.type === 'text' && n.name === 'Receipt');
      assert.ok(receipt, `${ex.slug}: teaching card needs a Receipt text node`);
      assert.ok(String(receipt.fields?.text || '').trim(), `${ex.slug}: Receipt must carry a non-empty echo body`);
      assert.ok(ex.graph.links.some(l => l.from.node === receipt.id && l.to.node === ep.id && l.to.port === 'text'),
        `${ex.slug}: Receipt must wire into endpoint.text so json mode POSTs the echo body`);
      assert.ok(ex.graph.links.some(l => l.from.node === receipt.id && l.to.node === ep.id && l.to.port === 'prompt'),
        `${ex.slug}: Receipt must wire into endpoint.prompt so chat mode still sends the echo`);
    } else if (ex.slug === 'toast-flip') {
      assert.equal(modelTarget?.type, 'animated');
      assert.ok(ex.graph.links.some(l => l.from.node === choice.id && l.from.port === 'text' &&
        l.to.node === modelTarget.id && l.to.port === 'duration'), 'Choice must set the time for one flip');
    } else if (ex.slug === 'moon-scout') {
      const { nodes, links } = structuredClone(ex.graph);
      const node = id => nodes.find(n => n.id === id);
      assert.deepEqual(structuredClone(ex.graph), JSON.parse(file('examples/teaching/moon-scout.json')));
      assert.deepEqual(nodes.map(n => n.type), ['comment', 'image', 'text', 'build3d', 'facerig', 'text', 'tts', 'choice', 'lipsync3d', 'game']);
      assert.equal(ex.first, 'line');
      assert.equal(node('portrait').fields.model, 'meta/muse-image-2');
      assert.match(node('portrait').fields.prompt, /pirate/);
      assert.match(node('instructions').fields.text, /reference portrait/);
      assert.equal(node('draw').fields.prompt, undefined);
      for (const id of ['draw', 'rig', 'game'])
        assert.equal(node(id).fields.model, 'google/gemini-4-helium');
      assert.equal(choice.fields.selected, 'neutral');
      assert(choice.fields.options.split('\n').includes('worried'));
      assert.match(node('line').fields.text, /Arrr!.*Captain Pip/);
      assert.equal(node('sync').fields.dialogue, undefined);
      assert.equal(node('voice').fields.prompt, undefined);
      assert.deepEqual(links.map(({from,to}) => from.node+'.'+from.port+'>'+to.node+'.'+to.port).sort(),
        ['draw.model>rig.mesh', 'instructions.text>draw.prompt', 'line.text>sync.dialogue', 'line.text>voice.prompt',
          'mood.text>sync.expression', 'portrait.image>draw.image',
          'rig.model>sync.mesh', 'sync.audio>game.audio', 'sync.model>game.mesh', 'voice.audio>sync.audio']);
    } else if (ex.slug === 'foxglove') {
      const graph = structuredClone(ex.graph);
      assert.deepEqual(graph, JSON.parse(file('examples/teaching/foxglove.json')));
      assert.deepEqual(graph.nodes.map(n=>n.type), ['comment','choice','artdirector','spellforge','build3d','livingworlds']);
      assert.equal(choice.fields.selected, 'sakura');
      const fox = graph.nodes.find(n=>n.type==='build3d');
      assert.equal(fox.fields.model, 'google/gemini-4-helium');
      assert.equal(fox.fields.rounds, 0);
      assert.equal(graph.nodes.find(n=>n.type==='artdirector').fields.model, 'google/gemini-4-helium');
      assert.deepEqual(graph.links.map(({from,to})=>from.node+'.'+from.port+'>'+to.node+'.'+to.port).sort(),
        ['biome.text>world.biome', 'design.plan>spell.plan', 'spell.image>fox.image', 'spell.image>world.image']);
    } else if (modelTarget) {
      assert.ok(ex.graph.links.some(l => l.from.node === choice.id && l.to.node === modelTarget.id && l.to.port === 'model'),
        `${ex.slug}: Choice must wire into the model field so the pick drives the paid call`);
      assert.ok(!ex.graph.links.some(l => l.from.node === choice.id && l.to.port === 'prompt'),
        `${ex.slug}: Choice must not feed the prompt — that is not a model-port demo`);
    } else {
      assert.fail(`${ex.slug}: teaching card needs endpoint.url or Choice→model`);
    }
    continue;
  }
  file(listed ? vm.runInNewContext(thumbExpr, { ex, encodeURIComponent, LOCAL_ONLY_EXAMPLE_SLUGS: LOCAL_ONLY }) : ex.thumb);
  const models = ex.graph.nodes.filter(n => kinds[n.type]?.kind);
  const isSpriteStack = ex.slug === 'slice-3d';
  if (!isSpriteStack) assert.ok(models.length >= 2, `${ex.slug}: a single model call belongs in the editor, not the workflow shelf`);
  const canReach = (from, target, seen = new Set()) => {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return ex.graph.links.filter(l => l.from.node === from).some(l => canReach(l.to.node, target, seen));
  };
  const dependent = models.some(a => models.some(b => a !== b && canReach(a.id, b.id)));
  if (isSpriteStack) {
    assert.equal(models.length, 0, 'The bundled Fox sample must run entirely locally');
    const [source, slice, render] = ex.graph.nodes;
    assert.deepEqual([source.type, slice.type, render.type], ['mupload', 'slice-3d', 'sprite-stack-render']);
    assert.ok(file(source.fields.model).subarray(0, 4).equals(Buffer.from('glTF')), 'Include the Fox GLB in the site');
    assert.equal(slice.fields.clip, 'Walk');
    assert.equal(slice.fields.frames, 12);
    assert.equal(render.fields.turntable, false, 'The motion must come from the clip');
    const wires = Array.from(ex.graph.links, l => [l.from.node, l.from.port, l.to.node, l.to.port]);
    assert.deepEqual(wires, [[source.id, 'model', slice.id, 'model'], [slice.id, 'sheet', render.id, 'sheet']]);
  } else if (ex.slug === 'one-photo-whole-campaign') {
    // The three ads vary the layout while keeping the product and brief fixed.
    assert.ok(!dependent && models.length === 3 && models.every(n => n.type === 'edit'),
      'campaign needs three parallel photo edits');
    assert.deepEqual(new Set(models.map(n => n.fields.size)), new Set(['1:1', '16:9', '2:3']),
      'campaign needs a banner, square post and portrait poster');
    const photos = ex.graph.nodes.filter(n => n.type === 'upload');
    assert.deepEqual(Array.from(photos, n => n.name), ['Product photo']);
    const saved = JSON.parse(file('examples/gallery/reruns.json'))[ex.slug]?.uploads?.[photos[0].id];
    assert.ok(saved?.src && ex.photos?.[photos[0].id] === 'examples/gallery/' + saved.src,
      'Use sample must load the current campaign photo');
    const brief = ex.graph.nodes.filter(n => n.type === 'text');
    assert.ok(brief.length === 3 && brief.every(n => n.fields.text?.trim()),
      'campaign needs editable set design, props and copy');
    for (const edit of models) {
      const input = port => ex.graph.links.find(l => l.to.node === edit.id && l.to.port === port)?.from;
      const photo = input('image'), prompt = input('prompt');
      assert.ok(photo?.node === photos[0].id && photo.port === 'image', 'every ad needs the original photo');
      assert.ok(prompt?.port === 'text' && brief.every(n => canReach(n.id, prompt.node)),
        'every ad prompt needs the same set design, props and copy');
    }
  } else if (!dependent || ex.slug === 'one-prompt-looping-gif') {
    const arenaWidth = {
      'image-model-arena': 4, 'flux3-seedream-ideogram-arena': 5,
      'grok-heygen-minimax-video-arena': 3, 'one-prompt-looping-gif': 2,
    };
    assert.ok(ex.slug in arenaWidth, 'independent calls need a meaningful comparison');
    assert.equal(models.length, arenaWidth[ex.slug]);
    assert.equal(new Set(models.map(n => n.fields.model)).size, arenaWidth[ex.slug], 'arena must compare different models');
    const sources = models.map(n => ex.graph.links.find(l => l.to.node === n.id && l.to.port === 'prompt')?.from.node);
    assert.ok(sources.every(Boolean) && new Set(sources).size === 1, 'arena must compare the same brief');
    if (ex.slug === 'one-prompt-looping-gif') {
      const idea = ex.graph.nodes.find(n => n.id === sources[0]);
      assert.ok(!dependent && idea?.type === 'text' && idea.fields.text?.trim(),
        'both GIFs must use the same editable prompt directly');
      assert.ok(models.every(n => n.type === 'image' && n.fields.modelOpts?.output_format === 'gif'),
        'both GIF models must output animations');
    }
  }
  const sample = bySlug.get(ex.slug);
  assert.ok(sample?.outputs?.length, `${ex.slug}: cover art is not a workflow result`);
  for (const output of sample.outputs) {
    const bytes = file('examples/gallery/' + output.src);
    if (output.sha256) {
      assert.equal(createHash('sha256').update(bytes).digest('hex'), output.sha256,
        `${ex.slug}: saved output changed without updating its provenance: ${output.src}`);
    }
  }
  for (const input of sample.inputs) if (input.src) file('examples/gallery/' + input.src);
  const original = file('examples/gallery/' + ex.slug + '/graph.json');
  const current = file('examples/gallery/' + sample.workflow);
  for (const [bytes, hash] of [[original, sample.graphSha256], [current, sample.workflowSha256]]) {
    assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, `${ex.slug}: graph hash drift`);
  }
  const originalGraph = JSON.parse(original), currentGraph = JSON.parse(current);
  for (const input of sample.inputs.filter(i => i.text)) {
    assert.ok(originalGraph.nodes.some(n => [n.fields?.text, n.fields?.prompt].includes(input.text)), `${ex.slug}: displayed input does not match the sampled graph`);
  }
  assert.deepEqual(sample.models, [...new Set(originalGraph.nodes.filter(n => n.type !== 'mupload').map(n => n.fields?.model).filter(Boolean))], `${ex.slug}: sampled models mislabeled`);
  const brief = briefs[ex.slug];
  assert.equal(ex.brief, brief?.name);
  if (brief) {
    const bytes = file('examples/gallery/' + brief.workflow);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), brief.workflowSha256, ex.slug + ' brief hash');
    const graph = JSON.parse(bytes);
    assert.deepEqual(structuredClone(ex.graph), graph, ex.slug + ' brief download differs from Open workflow');
    assert.equal(ex.sourceKey, checkArchiveCopy(ex.slug, graph, ex), ex.slug + ' new tab');
    assert.equal(ex.previousKey, checkArchiveCopy(ex.slug, currentGraph, brief.recordedCard), ex.slug + ' previous tab');
    // This revision changes the direction while keeping every input ID,
    // wire, paid model and request setting from the recorded workflow.
    const settings = g => g.nodes.map(({ id, type, fields }) => {
      const { text, system, sample, ...options } = fields;
      return { id, type, options };
    });
    assert.deepEqual(settings(graph), settings(currentGraph), ex.slug + ' changed the recipe');
    assert.deepEqual(graph.links, currentGraph.links);
    assert(!graph.nodes.some(n => n.fields.sample), ex.slug + ' attached a result from another prompt');
    assert.notEqual(graph.nodes.find(n => n.id === ex.first).fields.text,
      currentGraph.nodes.find(n => n.id === ex.first).fields.text, ex.slug + ' needs a new brief');
    const block = gallery.split('<section id="' + ex.slug + '"')[1].split('</section>')[0];
    const [intro, recorded] = block.split('id="' + ex.slug + '--recorded"');
    assert(intro.includes('Design reference') && recorded.includes('Saved sample'));
    const opened = html => gunzipSync(Buffer.from(html.match(/class="button primary" href="https:\/\/nanoodle\.com\/#g=([\w-]+)"/)[1], 'base64url'));
    assert(bytes.equals(opened(intro)) && current.equals(opened(recorded)), ex.slug + ' swapped links');
    assert(intro.includes('href="' + brief.workflow + '" download'));
    assert(recorded.includes('href="' + sample.workflow + '" download'));
    assert(brief.art.length && brief.art[0].kind !== 'file');
    const guide = file('guide/examples/' + ex.slug + '.html').toString();
    for (const art of brief.art) {
      assert(art.src.startsWith(brief.workflow.slice(0, -'workflow.json'.length)));
      const asset = file('examples/gallery/' + art.src);
      assert.equal(createHash('sha256').update(asset).digest('hex'), art.sha256, art.src);
      if (art.preview === 'icon')
        assert.deepEqual([asset.readUInt32BE(16), asset.readUInt32BE(20)], [32, 32], 'player icon must be a 32 px PNG');
      assert(intro.includes('href="' + art.src + '" download') && guide.includes('href="/examples/gallery/' + art.src + '" download'), art.src);
      if (art.open) {
        const href = 'href="https://nanoodle.com/#g=' + gzipSync(asset).toString('base64url') + '"';
        assert(intro.includes(href) && guide.includes(href), 'camera share and download differ');
        const study = JSON.parse(asset);
        assert.deepEqual(study.nodes.map(n => n.type).sort(), ['comment', 'mupload', 'render3d', 'render3d'], 'camera study must run locally');
        const lamp = study.nodes.find(n => n.type === 'mupload');
        const model = brief.art.find(o => o.src.endsWith('.glb'));
        assert.equal(lamp.fields.url, 'https://nanoodle.com/examples/gallery/' + model.src);
        const cameras = study.nodes.filter(n => n.type === 'render3d');
        assert.notEqual(cameras[0].fields.azimuth, cameras[1].fields.azimuth);
        assert.deepEqual(study.links.map(({ from, to }) => [from.node, from.port, to.node, to.port]).sort(),
          cameras.map(n => [lamp.id, 'model', n.id, 'model']).sort());
      }
    }
  } else assert.equal(JSON.stringify(semanticGraph(ex.graph)), JSON.stringify(semanticGraph(currentGraph)), `${ex.slug}: download differs from the Open workflow`);
  if (JSON.stringify(semanticGraph(originalGraph)) !== JSON.stringify(semanticGraph(currentGraph))) {
    assert.ok(sample.workflowNote, `${ex.slug}: changed workflow must explain how it differs from the saved run`);
  }
  if (!listed) {
    const prior = previousGallery.get(ex.slug);
    checkArchiveCopy(ex.slug, currentGraph, ex, sample.workflow);
    checkArchiveCopy(ex.slug, originalGraph, prior?.copy || ex);
    if (prior) checkArchiveCopy(ex.slug, prior.graph, prior.copy);
    if (earlier[ex.slug]) checkArchiveCopy(ex.slug, earlier[ex.slug], prior?.copy || ex);
    continue;
  }
  if (ex.slug === 'character-sprites') {
    assert.equal(result, 'examples/iron-verdict/');
    file(result + 'index.html');
    file(result + 'game.js');
    continue;
  }
  assert.equal(result, 'examples/gallery/#' + ex.slug);
}

// Exercise the actual Sing graph: the musical references must influence the
// writing, and both generated style branches must reach a supported music field.
// This catches the former flattening and a cosmetic negative_prompt connection.
const sing = structuredClone(archivedExamples.find(e => e.slug === 'sing').graph);
const idea = 'A song about waiting for the last ferry.';
const bands = 'Björk, DJ Shadow';
sing.nodes.find(n => n.name === 'Song idea').fields.text = idea;
sing.nodes.find(n => n.name === 'Preferred bands').fields.text = bands;
const replies = [
  '[Verse]\nThe last ferry carries your name.\n[Chorus]\nWait for me.',
  'Slow swung breaks, dub bass and an intimate vocal; spare verses open into a wide chorus.',
  'four-on-the-floor drums, bright brass stabs, belted vocals',
];
for (const useLibrary of [false, true]) {
  const chat = [], music = [], errors = [], delegated = [];
  let sandbox;
  const engine = loadEngine(ctx => {
    sandbox = ctx;
    ctx.URLSearchParams = URLSearchParams;
    ctx.fetch = async (url, options = {}) => {
      if (/\/chat\/completions$/.test(String(url))) {
        const body = JSON.parse(options.body);
        chat.push(body);
        assert.ok(chat.length <= replies.length, 'Sing has an unexpected text call');
        return new Response(JSON.stringify({choices:[{message:{content:replies[chat.length - 1]}}]}),
          {headers:{'content-type':'application/json'}});
      }
      if (/\/audio\/speech$/.test(String(url))) {
        music.push(JSON.parse(options.body));
        return new Response(new Uint8Array([1, 2, 3]), {headers:{'content-type':'audio/mpeg'}});
      }
      return recordingFetch(url, options);
    };
    ctx.localStorage = ctx.sessionStorage = {
      getItem: key => key === 'ngpt_key' ? 'test-api-key' : key === 'njs_engine' ? (useLibrary ? '1' : '0') : null,
      setItem() {}, removeItem() {},
    };
  });
  if (useLibrary) {
    const window = {};
    new Function('window', readFileSync(join(ROOT, 'vendor/njs-engine.js'), 'utf8'))(window);
    const library = window.NanoodleEngine;
    sandbox.NanoodleEngine = { ...library, RUNNERS: Object.fromEntries(
      Object.entries(library.RUNNERS).map(([type, run]) => [type, (...args) => {
        delegated.push(type);
        return run(...args);
      }]),
    ) };
  }
  await engine.runGraph(engine.materialize(sing), {
    onStatus: (id, kind, message) => { if (kind === 'error') errors.push({id, message}); },
  });
  assert.deepEqual(errors, [], 'Sing failed before producing a song');
  assert.deepEqual(delegated.filter(type => type === 'llm' || type === 'music'),
    useLibrary ? ['llm', 'llm', 'llm', 'music'] : [], 'exercise the selected engine');
  assert.equal(chat.length, 3, 'Sing must write lyrics, arrange them and identify musical clashes');
  const prompt = call => call.messages.filter(m => m.role === 'user').map(m => m.content).join('\n');
  for (const i of [0, 1]) {
    assert.ok(prompt(chat[i]).includes(idea), 'the song idea must reach lyrics and arrangement');
    assert.ok(prompt(chat[i]).includes(bands), 'musical references must reach lyrics and arrangement');
  }
  assert.ok(prompt(chat[1]).includes(replies[0]), 'arrange the actual generated lyrics');
  assert.ok(prompt(chat[2]).includes(replies[1]), 'derive exclusions from the actual arrangement');
  assert.equal(music.length, 1);
  assert.equal(music[0].lyrics, replies[0], 'send the generated lyrics to the music model');
  assert.ok(!('input' in music[0]), 'MiniMax Music 3 uses explicit prompt, not the TTS input field');
  const direction = music[0].prompt;
  assert.ok(direction.includes(replies[1]) && direction.includes(replies[2]),
    'arrangement and avoid-list must both reach the supported music prompt');
  assert.ok(!music[0].negative_prompt, 'keep musical exclusions in the supported style prompt');
}
const generated = spawnSync(process.execPath, ['scripts/sync-gallery-samples.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
assert.ifError(generated.error);
assert.equal(generated.status, 0, generated.stdout + generated.stderr);
console.log(`✓ ${curated.length} curated workflows, ${LOCAL_ONLY.size} lessons and ${archivedExamples.length} unlisted guides: useful stages, reachable results, matching inputs and preserved sample provenance`);
