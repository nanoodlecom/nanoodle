#!/usr/bin/env node
// The guide is a list of editor operations, including purely local ones.
// Keep it exhaustive, and distinguish model calls from custom network calls.
import assert from 'node:assert/strict';
import { nodeKinds } from './check-example-models.mjs';
import { read } from './lib/workflow-catalog.mjs';

const source = read('../index.html');
const types = nodeKinds(source);
const guide = read('../guide/graph-format.html');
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
