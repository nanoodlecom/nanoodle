#!/usr/bin/env node
// Both the editor and the exported single-file app need these functions
// before any optional model catalog or engine script has loaded.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { checkedSite } from './lib/probe-site.mjs';

export const sharedFiles = ['./lib/video-reference.js', './lib/wired-settings.js', './lib/run-only-if.js', './lib/image-settings.js', './lib/resize-preview.js', './lib/voice-browser.js', './lib/game-network-preview.js', './lib/hardware.js'];
const main = resolve(process.argv[1] || '') === fileURLToPath(import.meta.url);
const site = main ? checkedSite() : resolve(import.meta.dirname, '..');
const source = sharedFiles.map(file=> readFileSync(join(site, 'scripts', file), 'utf8')).join('');
assert(!/`|\$\{|<\/script/i.test(source), 'These helpers live inside the exported app template');
export function videoBlock(file) {
  const code = '/* === VIDEO-REFERENCE-BEGIN === */\n' + source + '/* === VIDEO-REFERENCE-END === */';
  return file === 'play.html' ? code.replace(/^(?=.)/gm, '  ') : code;
}
if (main) {
  for (const file of ['index.html', 'play.html']) {
    const path = join(site, file);
    const html = readFileSync(path, 'utf8');
    const marker = /^ *\/\* === VIDEO-REFERENCE-BEGIN === \*\/[\s\S]*?\/\* === VIDEO-REFERENCE-END === \*\/$/gm;
    assert.equal(html.match(marker)?.length, 1, file + ' needs one block for the shared helpers');
    const next = html.replace(marker, () => videoBlock(file));
    if (next === html) continue;
    assert(!process.argv.includes('--check'), file + ' needs node scripts/sync-video-reference.mjs');
    writeFileSync(path, next);
  }
}
