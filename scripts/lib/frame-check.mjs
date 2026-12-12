import assert from 'node:assert/strict';

// fast.mp4 is 60 frames of solid gray in one second. Adjacent frames
// differ by at least 80 levels, enough to distinguish the final picture
// from either of its neighbors even after YUV and JPEG conversion.
export const fastFields = { frames:7, dir:'end', gap:0.1 };
export const fastIndices = [59,53,47,41,35,29,23];

export function checkFramePixels(title, file, values, indices) {
  assert.equal(values?.length, indices.length, title + ' frame count');
  for (const [i, index] of indices.entries()) {
    const expected = file === 'fast' ? 24 + 16 * ((index * 5) % 13) : 20 + 3 * index;
    const tolerance = file === 'fast' ? 4 : 2;
    assert.ok(Math.abs(values[i] - expected) <= tolerance,
      `${title} frame ${i + 1} should come from source picture ${index} (red ${expected}, saw ${values[i]})`);
  }
}

export async function verifyLinkedFrames(page, { native = false } = {}) {
  const path = '/scripts/fixtures/rotoscope/fast.mp4';
  const requests = [];
  const count = request => {
    if (new URL(request.url()).pathname === path) requests.push(request.method());
  };
  page.on('request', count);
  try {
    const values = await page.evaluate(async ({ path, fields, native }) => {
      const original = Object.getOwnPropertyDescriptor(window, 'VideoDecoder');
      if (native) Object.defineProperty(window, 'VideoDecoder', { configurable:true, value:undefined });
      try {
        const out = await NODE_TYPES.vframes.run({ id:'frames', fields }, { video:path });
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext('2d');
        const values = [];
        for (const src of Object.values(out)) {
          const image = new Image();
          image.src = src;
          await image.decode();
          ctx.drawImage(image, 0, 0, 1, 1);
          values.push(ctx.getImageData(0, 0, 1, 1).data[0]);
        }
        return values;
      } finally {
        if (native && original) Object.defineProperty(window, 'VideoDecoder', original);
        else if (native) delete window.VideoDecoder;
      }
    }, { path, fields:fastFields, native });
    checkFramePixels(native ? 'Native seek' : 'Linked MP4', 'fast', values, fastIndices);
    assert.deepEqual(requests, ['GET'], 'the editor should fetch a linked clip only once');
  } finally {
    page.off('request', count);
  }
}
