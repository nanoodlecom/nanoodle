// Public article inputs and expected results for the five local edits.
import assert from 'node:assert/strict';
import { libraryWorkflows } from './workflow-catalog.mjs';

const checks = {
  'join-two-shots': ['combine', 'video', 10.20833, 245],
  'score-three-scenes': ['final', 'video', 15.04167, 361],
  'loop-a-soundtrack': ['mix', 'video', 5.16667, 124],
  'inspect-four-frames': ['frames', 'images', 4],
  'save-a-sound-bite': ['short', 'audio', 3],
};
export const edits = libraryWorkflows.filter(w => w.copy.practice).map(w => {
  const [sink, kind, expected, frames] = checks[w.slug];
  const paths = Object.fromEntries(Object.entries(w.copy.practice.files).map(([id, url]) =>
    [id, 'examples/practice/' + url.split('/').at(-1)]));
  assert(w.graph.nodes.every(n => ['vupload','aupload','combine','soundtrack','trim','vframes','extractaudio','comment'].includes(n.type)));
  return { ...w, paths, sink, kind, expected, frames };
});
assert.deepEqual(Object.keys(checks).sort(), edits.map(w => w.slug).sort());
