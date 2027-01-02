// Scripted replies for the two workshop examples with motion writers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { knightBow } from '../fixtures/knight-bow.mjs';
import { BALL } from '../fixtures/small-craft.mjs';

const knight = 'workshop/animate-a-knight';
const sprite = 'workshop/direct-a-sprite';

// As in smoke-motion, edit the expanded motion plan. This example asks
// for a figure eight and two afterimages while keeping size and travel.
const flight = [
  '--- a/motion.json', '+++ b/motion.json', '@@ -2 +2 @@',
  '-  "path": "drift",', '+  "path": "figure8",',
  '@@ -9,2 +9,2 @@', '-  "trail": 0,', '-  "effect": "none",',
  '+  "trail": 2,', '+  "effect": "fireflies",',
].join('\n');

export function workshopWriter(slug, graph) {
  if (slug !== knight && slug !== sprite) return null;
  if (slug === sprite) {
    // Animate 2D can render a built-in sprite and path if a wire is lost.
    const inputs = graph.links.filter(l => l.to.node === 'film').map(({ from, to }) =>
      from.node + '.' + from.port + ' -> ' + to.port);
    assert.deepEqual(inputs.sort(), ['art.layout -> layout', 'art.sheet -> image', 'director.text -> plan']);
  }
  // Draw 2D and Motion Director can run in either order on the same model.
  const waiting = graph.nodes.filter(n => ['animated', 'motiondirector', 'draw2d'].includes(n.type));
  return (messages, model) => {
    const text = messages.flatMap(m => m.content).map(p => typeof p === 'string' ? p : p.text).join('\n');
    const index = waiting.findIndex(n => text.includes(n.fields.prompt));
    assert(index >= 0, 'unexpected workshop writer request');
    const [node] = waiting.splice(index, 1);
    assert.equal(model, node.fields.model);
    if (node.type === 'draw2d') {
      assert(text.includes('window.drawing'));
      return '```js\n' + BALL + '\n```';
    }
    assert(text.includes('motion.json'));
    if (node.type === 'motiondirector') return flight;
    for (const part of ['body', 'head', 'plume', 'cloak', 'armR', 'armL']) assert(text.includes(part), 'missing knight part ' + part);
    return knightBow();
  };
}

export function checkWorkshopMotion(slug, calls, result) {
  if (slug === knight) {
    assert.equal(calls.models.length, 1);
    const model = Buffer.from(result.nodes.bow.out.model.split(',')[1], 'base64');
    const sample = readFileSync(new URL('../../examples/motion/animated-knight.glb', import.meta.url));
    assert(model.equals(sample), 'the scripted bow differs from the published knight');
  }
  if (slug === sprite) {
    assert.equal(calls.models.length, 2);
    const { art, director, film } = result.nodes;
    assert(art.out.sheet.startsWith('data:image/png;'));
    assert.deepEqual(JSON.parse(art.out.layout), { cell: [64, 64], clips: { bounce: { row: 0, frames: 4, seconds: 0.5 } } });
    const { path, size, travel, trail, effect } = JSON.parse(director.out.text);
    assert.deepEqual({ path, size, travel, trail, effect }, { path: 'figure8', size: 30, travel: 27, trail: 2, effect: 'fireflies' });
    assert(film.out.video.startsWith('data:video/mp4;'));
    const mp4 = Buffer.from(film.out.video.split(',')[1], 'base64');
    assert.equal(mp4.toString('ascii', 4, 8), 'ftyp');
  }
}
