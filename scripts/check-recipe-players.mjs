#!/usr/bin/env node
// Local and dependency-free. Add --source ../awesome-noodles/evidence to
// compare the hosted files with the reviewed originals as well.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Script } from 'node:vm';
import { playerSlugs, syncPlayers } from './sync-recipe-players.mjs';

const { values } = parseArgs({ options: { source: { type: 'string' } } });
const base = fileURLToPath(new URL('../examples/library/play/', import.meta.url));
const read = path => readFileSync(join(base, path), 'utf8');
const checked = syncPlayers({ check: true, source: values.source });
const expected = [...checked, 'play.css', ...playerSlugs].sort();
const entries = readdirSync(base, { recursive: true, withFileTypes: true });
for (const entry of entries) assert(entry.isFile() || entry.isDirectory(), entry.name);
assert.deepEqual(readdirSync(base, { recursive: true }).sort(), expected, 'Unreviewed file in recipe players');

const headers = readFileSync(new URL('../_headers', import.meta.url), 'utf8');
const policy = headers.match(/^\/examples\/\*\r?\n[ \t]+Content-Security-Policy: (.+)$/m)?.[1];
assert(policy, 'Missing /examples/* policy');
for (const directive of [
  "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:", "media-src 'self' blob: data:", "connect-src 'self'",
  "base-uri 'none'", "form-action 'none'", "object-src 'none'",
]) assert(policy.split(/;\s*/).includes(directive), `Review /examples/* policy for ${directive}`);

const index = read('index.html');
const launches = [...index.matchAll(/class="launch" href="\/examples\/library\/play\/([\w-]+)\/"/g)];
assert.deepEqual(launches.map(m => m[1]).sort(), [...playerSlugs].sort());
assert.doesNotMatch(index, /<script\b|<(?!a\b)[^>]+\bsrc="https?:/i);
assert.doesNotMatch(read('play.css'), /@import|url\(/i);

// Byte pins are the trust boundary. These checks call attention to accidental
// network, persistence or markup changes during review of a new pin. The two
// fixed SVG templates below contain only clock geometry or built-in icons.
const staticHTML = {
  'clock-check': 'el(id).innerHTML = clock(key, index, hour, minute)',
  'read-my-lips': `key.innerHTML='<svg aria-hidden="true" viewBox="0 0 50 40">'+mouths[i]+'</svg>';`,
};
for (const slug of playerSlugs) {
  assert.match(slug, /^[a-z0-9-]+$/);
  assert(index.includes(`href="/examples/library/#${slug}"`), slug);
  assert(index.includes(`href="https://github.com/nanoodlecom/awesome-noodles/tree/main/evidence/${slug}"`), slug);
  const html = read(join(slug, 'index.html'));
  assert.match(html, /<meta name="viewport"[^>]*width=device-width/i, slug);
  assert.doesNotMatch(html.replaceAll('http://www.w3.org/2000/svg', ''), /https?:|["']\/\/|@import\b/i, slug);
  assert.doesNotMatch(html, /<(?:base|iframe|object|embed|link|script\s+src)\b|\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|Worker|localStorage|sessionStorage|indexedDB|cookie|postMessage|eval|outerHTML|insertAdjacentHTML)\b|new\s+Function\b|document\.write/i, slug);
  const templates = html.split('\n').filter(line => /\.innerHTML\s*=/.test(line)).map(s => s.trim());
  assert.deepEqual(templates, staticHTML[slug] ? [staticHTML[slug]] : [], slug);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)];
  assert.equal(scripts.length, 1, slug);
  new Script(scripts[0][1], { filename: slug }); // Parse without executing.
}
console.log(`Verified ${playerSlugs.length} recipe players and ${checked.length - playerSlugs.length - 1} local media files${values.source ? ' against source' : ''}.`);
