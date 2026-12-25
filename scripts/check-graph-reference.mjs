#!/usr/bin/env node
// The guide is a list of editor operations, including purely local ones.
// Keep it exhaustive, and distinguish model calls from custom network calls.
import assert from 'node:assert/strict';
import { nodeKinds } from './check-example-models.mjs';
import { read } from './lib/workflow-catalog.mjs';
import { siteTypes } from './lib/brand-icons.mjs';

const source = read('../index.html');
const types = nodeKinds(source);
const guide = read('../guide/graph-format.html');
const portTypes = [...source.matchAll(/--(\w+)-port:var\(--nano-color-\1-port,/g)].map(m => m[1]);
assert(portTypes.length, 'Missing editor port tokens');
const styles = read('../guide/guide.css');
const key = guide.split('class="wire-key"')[1]?.split('</ul>')[0] || '';
const demos = [...key.matchAll(/href="https:\/\/branding\.nanoodle\.com\/noodles\/\?type=(\w+)"/g)].map(m => m[1]);
// The brand guide has no page for these types yet, so they are shown without a link.
const unlinked = [...key.matchAll(/<span data-type="(\w+)">/g)].map(m => m[1]);
assert.deepEqual([...unlinked].sort(), Object.keys(siteTypes).sort(), 'Only types that the brand kit lacks go without a link');
assert.deepEqual([...demos, ...unlinked].sort(), portTypes.sort(), 'One example per editor wire type');
for (const type of unlinked) assert(styles.includes(`[data-type="${type}"]{ --wire:var(--nano-color-${type}-port`), type + ' wire color');
for (const type of demos) {
  assert(key.includes(`<code>${type}</code>`), 'Label the wire without relying on its color');
  assert(styles.includes(`a[href$="?type=${type}"]{ --wire:var(--nano-color-${type}-port)`), type + ' wire color');
}
assert(guide.includes('id="ports-and-wires"') && read('../guide/index.html').includes('/guide/graph-format#ports-and-wires'));

const table = guide.split('aria-labelledby="node-types"')[1]?.split('</table>')[0];
assert(table);
const rows = [...table.matchAll(/<tr>(<td>.*?)<\/tr>/gs)].map(([, row]) => {
  const cells = [...row.matchAll(/<td>(.*?)<\/td>/gs)].map(([, cell]) => cell.replace(/<[^>]+>/g, '').trim());
  assert(cells.length === 6 && cells.every(Boolean), 'Missing node details in ' + row);
  return cells;
});
assert.deepEqual(rows.map(r => r[0]).sort(), Object.keys(types).sort(), 'List each editor operation once');
for (const [id, title, runs] of rows) {
  assert.equal(title, types[id].title, id + ' editor name');
  const expected = types[id].kind ? 'NanoGPT' : id === 'endpoint' ? 'your URL' : 'local';
  assert.equal(runs.split(' (')[0], expected, id + ' execution or cost');
}
console.log(`✓ Graph format guide matches all ${rows.length} editor operations`);
