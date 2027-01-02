#!/usr/bin/env node
// Keep new pages on the shared brand. Rendered colors, fonts, controls
// and narrow layouts are checked by the pages section of smoke-brand.mjs.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { playerSlugs } from './sync-recipe-players.mjs';

const base = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
// These are playable or embeddable artifacts with their own art direction.
// Check the surrounding gallery, workshop and game information pages below.
const artwork = new Set([
  'examples/atelier/foxglove/index.html',
  'examples/gallery/build-a-3d-game/game.html',
  'examples/gallery/idea-to-playable-game/game.html',
  'examples/game-networks/index.html',
  'grimpack-v2/index.html',
]);
const standalone = new Set([
  ...playerSlugs.map(slug => 'examples/library/play/' + slug + '/index.html'),
  'examples/face/starport-radio/compare/index.html',
]);
const excluded = ['node_modules', 'vendor', 'docs', 'scripts', 'proof', 'growth', 'shareassets',
  'worktrees', 'face-runs', 'texture-runs'];
const files = globSync('**/*.html', { cwd:base, exclude:excluded.map(dir => dir + '/**') });
let pages = 0;
for (const path of files) {
  const file = path.replaceAll('\\', '/');
  if (artwork.has(file)) continue;
  const html = read(file);
  if (file === 'index.html' || file === 'play.html') {
    assert.match(html, /href="\/brand\/[^"]+\/identity\.css"/, file);
    continue;
  }
  assert.match(html, /<meta name="theme-color" content="#0b0d12"/, file + ' needs the Nanoodle canvas color');
  if (standalone.has(file) || file === 'workspace-recovery.html') {
    // These documents deliberately work without external styles and fonts.
    assert.match(html, /<a [^>]*href="\/"[^>]*>\s*<svg/, file + ' needs the inline connector');
    assert.match(html, /(?:--nano-color-canvas|background):\s*#0b0d12/, file);
  } else {
    assert.match(html, /<link rel="stylesheet" href="\/(brand\/(pages|welcome)|guide\/guide)\.css"/,
      file + ' needs /brand/pages.css or a stylesheet that imports it');
    assert.match(html, /<a [^>]*class="[^"]*\b(logo|gallery-brand)\b[^"]*"[^>]*href="\/(?:\?lang=[a-z]+)?"/,
      file + ' needs a Nanoodle home link');
    assert.ok(html.includes('<span class="nano">nano</span>odle') || html.includes('/assets/wordmark-gradient.svg"'),
      file + ' needs the two-tone wordmark');
  }
  pages++;
}
assert.match(read('guide/guide.css'), /@import url\("\/brand\/pages\.css"\)/);
assert.match(read('brand/welcome.css'), /@import url\("\.\/pages\.css"\)/);
console.log(`Checked the shared Nanoodle brand across ${pages} public pages, including ${standalone.size} standalone activities.`);
