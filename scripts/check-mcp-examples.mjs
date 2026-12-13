#!/usr/bin/env node
// Offline by default. --live reads only public pages and graph downloads.
// Never follow an arbitrary link, run a graph or contact a payment endpoint.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { iron, read } from './lib/workflow-catalog.mjs';
import { mcpWorkflows } from './lib/mcp-workflows.mjs';

const index = read('../index.html').match(/const EXAMPLE_LINKS = (\{[\s\S]*?\n\});/)[1];
const guides = JSON.parse(index.replace(/,\n\}$/, '\n}'));
const digest = graph => createHash('sha256').update(JSON.stringify(graph)).digest('hex');
const entries = new Map([['character-sprites', iron.graph]]);
for (const { file, graph } of mcpWorkflows) entries.set(file.split('/').at(-1).slice(0, -5), graph);

const nano = [...entries.keys()].filter(name => !name.startsWith('near-'));
const near = ['idea-to-3d-model', 'mix-the-references', 'neon-shrine-duel', 'photo-to-video', 'sing'];
const publicFile = async url => {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200, url);
  return response.text();
};
const live = process.argv.includes('--live');
let checked = 0;
for (const [network, slugs] of Object.entries({ nano, near })) {
  const origin = 'https://' + network + '.nanoodle.com';
  const html = live ? await publicFile(origin + '/') : '';
  const links = [...html.matchAll(/href="https:\/\/nanoodle\.com\/#g=([\w-]+)"/g)];
  const paths = [...html.matchAll(/href="(\/(?:graph|examples)\/([\w-]+)\.json)"/g)];
  if (live) {
    assert.equal(links.length, slugs.length, network + ' editor links');
    assert.deepEqual(paths.map(m => m[2]).sort(), [...slugs].sort(), network + ' downloads');
  }
  for (const slug of slugs) {
    const special = network === 'near' && slug === 'idea-to-3d-model';
    const graph = entries.get((special ? 'near-' : '') + slug);
    const key = digest(graph);
    const record = guides[key];
    const name = network + '/' + slug;
    assert.equal(record?.slug, slug, name + ' missing from the editor');
    assert.equal(record.kind, undefined, name + ' cannot stand in for a named download');
    if (live) {
      const path = '/' + (special ? 'examples' : 'graph') + '/' + slug + '.json';
      const i = paths.findIndex(m => m[1] === path);
      assert.ok(i >= 0, name + ' missing JSON link');
      const json = gunzipSync(Buffer.from(links[i][1], 'base64url'), { maxOutputLength: 250000 });
      assert.equal(digest(JSON.parse(json)), key, name + ' editor link changed');
      assert.equal(digest(JSON.parse(await publicFile(origin + path))), key, name + ' download changed');
    }
    checked++;
  }
}
console.log(`Verified ${checked} ${live ? 'live' : 'reviewed'} MCP workflows (${entries.size} distinct files)`);
