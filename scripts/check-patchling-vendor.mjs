#!/usr/bin/env node
// The vendored Patchling copy is complete, ships nothing unused, and parses in the browsers Nanoodle supports.
// Upstream loads its prompts with a JSON import attribute. Older Safari and Firefox reject the whole module graph for it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), dir = join(root, 'vendor/patchling');
const reached = new Set(), queue = [join(dir, 'index.js')];
while (queue.length) {
  const file = queue.pop();
  if (reached.has(file)) continue;
  reached.add(file);
  const name = relative(dir, file), code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [line, from] of code.matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s+['"]([^'"]+)['"][^;\n]*;/gm)) {
    assert(!/\b(?:with|assert)\s*\{/.test(line), `${name} uses an import attribute, which older browsers cannot parse`);
    assert(from.startsWith('.'), `${name} imports ${from}, which a browser cannot resolve`);
    assert(from.endsWith('.js'), `${name} imports ${from}, which is not a JavaScript module`);
    queue.push(resolve(dirname(file), from));
  }
}
const shipped = readdirSync(dir, { recursive: true }).filter(name => name.endsWith('.js')).map(name => join(dir, name));
assert.deepEqual(shipped.filter(file => !reached.has(file)).map(file => relative(dir, file)), [], 'modules that index.js no longer reaches');

const api = await import(join(dir, 'index.js'));
for (const name of ['buildEnvironment', 'generateDiff', 'smartapply', 'parseDiffPerFile', 'callLlmForApply']) assert.equal(typeof api[name], 'function', name);
// Someone opening a shared app never edits it, so opening one must not depend on Patchling.
const play = readFileSync(join(root, 'play.html'), 'utf8');
assert(!/^\s*import\b[^(]*?from\s*["'][^"']*patchling/m.test(play), 'play.html loads Patchling only for an edit');
// Exercise the embedded SDK itself, without a host-provided Patchling loader.
// A local page can resolve its sibling vendor directory. An exported app has only the pack.
const engine = new Function('window', readFileSync(join(root, 'vendor/njs-engine.js'), 'utf8'));
const pack = new Function('window', readFileSync(join(root, 'vendor/patchling-app.js'), 'utf8'));
for (const packed of [false, true]) {
  const host = packed ? {} : { location: pathToFileURL(join(root, 'play.html')) };
  engine(host);
  if (packed) pack(host);
  const node = { fields: { model: 'offline', prompt: 'Orbit' } };
  const chat = async () => ['```diff', '--- a/motion.json', '+++ b/motion.json', '@@ -2 +2 @@',
    '-  "path": "drift",', '+  "path": "orbit",', '```'].join('\n');
  const { text } = await host.NanoodleEngine.RUNNERS.motiondirector(node, {}, { chat });
  assert.equal(JSON.parse(text).path, 'orbit', packed ? 'packed Patchling' : 'vendored Patchling');
}
console.log(`✓ patchling vendor: ${reached.size} modules, all reached, no import attributes, loaded on demand`);
