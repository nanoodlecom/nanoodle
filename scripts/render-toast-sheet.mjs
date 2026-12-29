#!/usr/bin/env node
// Export the 24 poses from Toast Flip's Slice 3D output as transparent tiles.
// Usage: NANOODLE_JS=../nanoodle-js node scripts/render-toast-sheet.mjs poses.png
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const sdk = name => import(pathToFileURL(resolve(process.env.NANOODLE_JS || '../nanoodle-js', 'src', name + '.mjs')));
const { readStackApng } = await sdk('sprite-sequence');
const { decodeSpriteBytes } = await sdk('sprite-image');
const { softwareView } = await sdk('sprite-projection');
const { encodePngRgba } = await sdk('image-ops');
const graph = JSON.parse(readFileSync(new URL('../examples/teaching/toast-flip.json', import.meta.url)));
const fields = id => graph.nodes.find(n => n.id === id).fields;
const stack = readStackApng(readFileSync(process.argv[2]));
const size = fields('poses').resolution, columns = 6;
assert.equal(stack.length, 24);
assert.equal(stack.height, size);
assert.equal(stack.width, size * fields('poses').slices);
const width = size * columns, height = size * stack.length / columns;
const atlas = new Uint8ClampedArray(width * height * 4);
const camera = fields('pixels');
for (let i = 0; i < stack.length; i++) {
  const layers = await decodeSpriteBytes(stack.png(i));
  // Render at native pixel density. The movie adds room to rotate the
  // stack, but the front view fits exactly inside the original square.
  const frame = softwareView(layers, { ...camera, scale: 1 })(camera.yaw);
  const left = (frame.width - size) / 2, top = (frame.height - size) / 2;
  const x = i % columns * size, y = Math.floor(i / columns) * size;
  for (let row = 0; row < size; row++) {
    const start = ((top + row) * frame.width + left) * 4;
    atlas.set(frame.data.subarray(start, start + size * 4), ((y + row) * width + x) * 4);
  }
}
const out = new URL('../examples/motion/toast-flip/poses.png', import.meta.url);
writeFileSync(out, await encodePngRgba(width, height, atlas));
