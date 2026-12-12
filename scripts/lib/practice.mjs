// Public article inputs and expected results for the five local edits.
import assert from 'node:assert/strict';
import { libraryWorkflows } from './workflow-catalog.mjs';

const checks = {
  'join-two-shots': ['combine', 'video', 10.20833, 245, 'train', 140],
  'score-three-scenes': ['final', 'video', 15.04167, 361, 'seasons', 175],
  'loop-a-soundtrack': ['mix', 'video', 5.16667, 124, 'rain', 53],
  'inspect-four-frames': ['frames', 'images', 4],
  'save-a-sound-bite': ['short', 'audio', 3],
};
export const edits = libraryWorkflows.filter(w => w.copy.practice).map(w => {
  const [sink, kind, expected, frames, preview, posterFrame] = checks[w.slug];
  const paths = Object.fromEntries(Object.entries(w.copy.practice.files).map(([id, url]) =>
    [id, 'examples/practice/' + url.split('/').at(-1)]));
  assert(w.graph.nodes.every(n => ['vupload','aupload','combine','soundtrack','trim','vframes','extractaudio','comment'].includes(n.type)));
  return { ...w, paths, sink, kind, expected, frames, preview, posterFrame };
});
assert.deepEqual(Object.keys(checks).sort(), edits.map(w => w.slug).sort());

// Rerun each sample with a small change. Discard one boundary frame per
// cut only when dedup is on. Leave "how many frames" at four so the
// shorter interval must drop the unused fourth picture on its own.
export const changes = {
  'join-two-shots': { set: { 'combine.dedup': true }, expected:244/24, frames:244 },
  'score-three-scenes': { set: { 'combine.dedup': false }, expected:363/24, frames:363 },
  'loop-a-soundtrack': { set: { 'mix.loop': false } },
  'inspect-four-frames': { set: { 'frames.dir':'end', 'frames.stride':'60',
    'frames.startSec':'2.5', 'frames.endSec':'7.5' }, expected:3 },
  'save-a-sound-bite': { set: { 'short.start':'1.6', 'short.length':'4.4' }, expected:4.4 },
};
assert.deepEqual(Object.keys(changes).sort(), edits.map(w => w.slug).sort());
