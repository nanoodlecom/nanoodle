#!/usr/bin/env node
// Exercise the bundler on a tiny nested source tree, even without a sibling checkout.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { runInNewContext } from 'node:vm';

const generator = readFileSync(new URL('./gen-js-engine.mjs', import.meta.url), 'utf8');
const start = generator.indexOf('function moduleKey(');
const stop = generator.indexOf('const modules = collect(', start);
assert(start > 0 && stop > start);
const files = new Map([
  ['src/index.mjs', 'export { scene, sites } from "./fx/card.mjs";\nexport { name } from "./plan.mjs";'],
  ['src/plan.mjs', 'export const name = "root";'],
  ['src/fx/card.mjs', [
    'import { name as local } from "./plan.mjs";',
    'import options from "../settings.mjs";',
    'import { name as root } from "../plan.mjs";',
    'export const scene = [local, options.color, root];',
    'export function* sites() { yield local; yield root; }',
  ].join('\n')],
  ['src/fx/plan.mjs', 'export const name = "nested";'],
  ['src/settings.mjs', 'export default { color: "red" };'],
]);
const { collect, classicScript } = runInNewContext(
  generator.slice(start, stop) + '\n({ collect, classicScript })',
  { posix, join: posix.join, existsSync: f => files.has(f), readFileSync: f => files.get(f) },
);
const modules = collect('src', 'index.mjs');
assert.equal(modules.size, files.size);
const output = runInNewContext(classicScript(modules, 'index.mjs', 'test', entry => 'return ' + entry + ';'));
assert.equal(output.name, 'root');
assert.deepEqual([...output.scene], ['nested', 'red', 'root']);
assert.deepEqual([...output.sites()], ['nested', 'root']);
files.set('src/fx/plan.mjs', 'export { name } from "../../other.mjs";');
assert.throws(() => collect('src', 'index.mjs'), /import outside bundle/);
console.log('✓ Nested imports, aliases, default imports and re-exports resolve from the importing file');
