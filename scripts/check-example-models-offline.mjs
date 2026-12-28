#!/usr/bin/env node
// Exercise the real audit with capability fixtures; no network or generation calls.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const audit = new URL('./check-example-models.mjs', import.meta.url).href;
const workflows = new URL('./lib/workflow-catalog.mjs', import.meta.url).href;
const starter = JSON.parse(readFileSync(new URL('../noodle-graph.json', import.meta.url), 'utf8'));
const starterId = starter.nodes.find(n => n.type === 'llm').fields.model;

// The same independent provider fixture drives the real browser. Read it from
// disk inside each process to keep the command below OS argument length limits.
const fixture = new URL('./fixtures/example-catalogs.json', import.meta.url).href;
function run(mode) {
  const program = `
    const mode = ${JSON.stringify(mode)};
    const catalogs = JSON.parse((await import('node:fs')).readFileSync(new URL(${JSON.stringify(fixture)}), 'utf8'));
    globalThis.fetch = async (url, options) => {
      if (!String(url).startsWith('https://nano-gpt.com/api/v1/')) throw new Error('unexpected endpoint');
      if (!(options?.signal instanceof AbortSignal)) throw new Error('catalog fetch has no timeout signal');
      if (mode === 'unavailable') throw new Error('fixture catalog outage');
      if (mode === 'http-error') return { ok: false, status: 503 };
      const kind = /\\/3d-models/.test(String(url)) ? 'model3d' : (/\\/(image|video|audio|decision)-models/.exec(url)?.[1] || 'chat');
      let data = catalogs[kind].filter(m => mode !== 'missing-starter' || m.id !== ${JSON.stringify(starterId)});
      if (mode === 'shrunk-gif-sheet' && kind === 'image') {
        for (const m of data.filter(m => m.supported_parameters?.gif)) {
          m.supported_parameters.gif.frame_sheet.max_edge = 3600;
        }
      }
      if (mode === 'bad-size' && kind === 'image') data.find(m => m.id === 'meta/muse-image-2').supported_parameters.resolutions = ['1:1', '3:4'];
      if (mode === 'bad-duration' && kind === 'video') {
        const { duration } = data.find(m => m.id === 'tbc/mischief-1').supported_parameters.parameters;
        duration.options = duration.options.filter(o => String(o.value) !== '3');
      }
      if (mode === 'missing-edit' && kind === 'image') data.find(m => m.id === 'meta/muse-image-2').capabilities.image_to_image = false;
      if (mode === 'missing-contender' && kind === 'image') data = data.filter(m => m.id !== 'xai/grok-imagine-image/v2.0/text-to-image');
      if (mode === 'bad-avatar' && kind === 'video') data.find(m => m.id === 'longcat-avatar-1.5').capabilities.audio_input = false;
      if (mode === 'bad-voice' && kind === 'audio') data.find(m => m.id === 'Minimax-Speech-2.8-HD').supported_parameters.voices = ['Lively_Girl'];
      if (mode === 'bad-vision' && kind === 'chat') data.find(m => m.id === 'google/gemini-3.8-flash').capabilities.vision = false;
      if (mode === 'missing-mcp-song' && kind === 'audio') data = data.filter(m => m.id !== 'mureka-ai/mureka-v9.5/generate-song');
      if (mode === 'missing-field-song' && kind === 'audio') data = data.filter(m => m.id !== 'minimax/music-3');
      if (mode === 'missing-splat' && kind === 'model3d') data = data.filter(m => m.id !== 'speridlabs/idol');
      if (mode === 'missing-archived') data = data.filter(m => ![
        'qwen-image-2.1/edit', 'kwaivgi/kling-image-o3', 'heygen/heygen-video-1', 'wan-22-animate',
      ].includes(m.id));
      if (mode === 'missing-shared') data = data.filter(m => ![
        'bria/rmbg-3', 'gemini-3.1-flash-tts-preview', 'elorian/glimpse', 'blackforestlabs/flux-3/klein/edit-image',
      ].includes(m.id));
      if (mode === 'missing-writer' && kind === 'chat') data = data.filter(m => m.id !== 'openai/gpt-5-mini');
      if (mode === 'bad-judge' && kind === 'decision') data.forEach(m => m.decision_input = { available: false });
      if (mode === 'missing-frame' && kind === 'video') delete data.find(m => m.id === 'lightricks/ltx-2.3/fast').capabilities.start_end_frames;
      if (mode === 'missing-background' && kind === 'video') delete data.find(m => m.id === 'video-background-remover-pro').supported_parameters.parameters.background_image;
      if (mode === 'empty') data = [];
      if (mode === 'malformed') data = {};
      return { ok: true, json: async () => ({ data }) };
    };
    const { main } = await import(${JSON.stringify(audit)});
    if (mode === 'missing-gallery-starters') {
      // Change only the shorter input workflows in this process. The full
      // examples can use the same models and must keep passing independently.
      const { galleryStarters } = await import(${JSON.stringify(workflows)});
      for (const { graph } of galleryStarters) {
        for (const n of graph.nodes) if (n.fields?.model) n.fields.model = 'removed-starter-model';
      }
    }
    process.exitCode = await main();
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', program], { encoding: 'utf8', timeout: 10000 });
  assert.ifError(result.error);
  return { status: result.status, output: result.stdout + result.stderr };
}

const good = run('live');
assert.equal(good.status, 0, good.output);
assert.match(good.output, /homepage starter \d+ pins/, 'success must include the homepage audit');
console.log('✓ starter, gallery, library, field notes and alternate audit succeeds with the current bounded GIF contract');
const retired = run('missing-archived');
assert.equal(retired.status, 0, retired.output);
console.log('✓ retired comparisons and edits do not require current model listings');
const shared = run('missing-shared');
assert.equal(shared.status, 1, shared.output);
for (const reason of [
  /✗ subject-anywhere: edit node cut .*gone from the image catalog/,
  /✗ talking-photo: tts node voice .*gone from the audio catalog/,
  /✗ composer-watches-your-film: llm node composer .*gone from the chat catalog/,
  /MCP mix-the-references\.json: edit node mix .*gone from the image catalog/,
]) assert.match(shared.output, reason);
assert.doesNotMatch(shared.output, /composer-watches-your-film--domino-chain-bell/);
console.log('✓ shared library and MCP workflows still require their models after a card retires');
const starters = run('missing-gallery-starters');
assert.equal(starters.status, 1, starters.output);
const missing = [...starters.output.matchAll(/✗ Starter ([\w-]+): \w+ node (\w+) \(removed-starter-model\).*gone from/g)];
assert.deepEqual(missing.map(([, slug, node]) => slug + '.' + node).sort(), [
  'add-snow-to-a-clip.fx', 'bilingual-tea-poster.poster', 'creator-ad.ad', 'creator-ad.voice',
  'day-to-night.clip', 'mesh-diet.diet', 'photo-to-game-ready-mesh.mesh', 'photo-to-video.n3',
  'radio-play.voice', 'sketch-to-svg.vec', 'tiny-world-film.n5',
].sort(), starters.output);
console.log('✓ all 11 paid steps in the ten gallery starters are checked separately');

for (const [mode, reason] of [
  ['missing-starter', /homepage starter \(noodle-graph\.json\).*gone from the chat catalog/],
  ['bad-judge', /adetailer-finisher:.*does not support decide/],
  ['bad-judge', /choose-a-writer: decide-branch node n2.*does not support decide/],
  ['missing-writer', /choose-a-writer: llm node n6.*gone from the chat catalog/],
  ['missing-frame', /goldfish-loop:.*endframe/],
  ['missing-mcp-song', /MCP sing\.json: music node n4 .*gone from the audio catalog/],
  ['missing-field-song', /✗ sing: music node n4 .*gone from the audio catalog/],
  ['missing-splat', /✗ photo-to-3d-splat: model3d node splat .*gone from the model3d catalog/],
  ['missing-background', /fox-beach:.*background/],
  ['bad-size', /photo-to-video:.*unsupported size/],
  ['bad-duration', /photo-to-video: ivideo node n3.*unsupported duration/],
  ['missing-edit', /same-shot-three-looks: edit node n4.*does not support edit/],
  ['missing-contender', /MCP image-model-arena\.json: image node n5.*gone from the image catalog/],
  ['bad-avatar', /MCP talking-avatar\.json: lipsync node n4 .*does not support lipsync/],
  ['bad-voice', /MCP talking-avatar\.json: tts node n3 .*unsupported voice/],
  ['bad-vision', /storyboard-relay:.*does not support llm \(vision\)/],
  ['shrunk-gif-sheet', /one-prompt-looping-gif:.*unsupported GIF frame sheet/],
]) {
  const result = run(mode);
  assert.equal(result.status, 1, result.output);
  assert.match(result.output, reason);
  console.log(`✓ ${mode} fails with the affected workflow`);
}
for (const mode of ['unavailable', 'http-error', 'empty', 'malformed']) {
  const result = run(mode);
  assert.equal(result.status, 2, result.output);
  assert.doesNotMatch(result.output, /check-example-models: OK/);
  assert.match(result.output, /INCONCLUSIVE/);
  console.log(`✓ ${mode} catalog cannot certify a successful audit`);
}
console.log('check-example-models-offline: OK');
