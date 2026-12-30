// These are public downloads, independent of the current editor recipes.
// An unchanged slug can now open a different task. Match the hosted graph
// against its own generation of the gallery before choosing instructions.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { earlierNotice, previousGallery } from './earlier-guides.mjs';
import { archiveBySlug, recordedCards as cards, json, libraryWorkflows, samples } from './workflow-catalog.mjs';

const dir = '../scripts/fixtures/mcp/';
const files = readdirSync(new URL('../fixtures/mcp/', import.meta.url)).filter(f => f.endsWith('.json')).sort();
const steps = g => g.nodes.map(n => [n.id, n.type]).sort(([a], [b]) => a.localeCompare(b));
export const mcpWorkflows = files.map(name => {
  const file = dir + name;
  const graph = json(file);
  const slug = name.replace(/^near-/, '').slice(0, -5);
  const library = libraryWorkflows.find(x => x.slug === slug);
  const prior = previousGallery.get(slug);
  const archived = archiveBySlug.get(slug);
  const copy = prior?.copy || cards[slug] || archived?.card || library?.copy;
  const sample = samples.find(s => s.slug === slug) || archived?.sample;
  const source = prior?.graph || (sample ? json('gallery/' + sample.workflow) : library?.graph);
  assert(copy && source, name + ' needs a reviewed example');
  assert.deepEqual(steps(graph), steps(source), name + ' changed steps');
  assert.deepEqual(graph.links, source.links, name + ' changed connections');
  const { title, task, first, also, check } = copy;
  // The hosted reply starts with two empty text boxes. Its writers and
  // judge differ from the library version. Do not attach a saved result.
  const reply = slug === 'humanize-comment';
  const edit = reply
    ? 'In Draft, try “I’ll bring the samples on Friday.” In Context, try “Can you bring them this week?” Set the tone in Guidance.'
    : copy.edit;
  const caution = earlierNotice;
  // Without any x/y positions the original reply opens in a single stack.
  // Other examples keep their authored coordinates and use normal collision handling.
  let layout;
  if (graph.nodes.some(n => !Number.isFinite(n.x) || !Number.isFinite(n.y))) {
    assert(graph.nodes.every(n => n.x == null && n.y == null), name + ' has a partial layout');
    layout = source.nodes.map(({ id, x, y }) => {
      assert(Number.isFinite(x) && Number.isFinite(y), name + ' missing placement for ' + id);
      return [id, x, y];
    });
  }
  return { slug, kind: 'mcp', file, graph, blankInputs: reply ? ['draft', 'context'] : [], copy: { title, task, first, also, edit, check, caution, layout },
    href: '/#g=' + gzipSync(JSON.stringify(graph)).toString('base64url') };
});
assert.equal(mcpWorkflows.length, 11, 'Review additions and keep old public links working');
