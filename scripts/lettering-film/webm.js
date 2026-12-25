// The pictures of a WebM (VP8 or VP9), as the browser's decoder wants them. The file is a tree of [name, size, content]. Reading it
// flat, from one name to the next, also works for a recording that was never finished and so doesn't know its sizes.
const OPEN = new Set([0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0xe0, 0x1f43b675, 0xa0]); // Segment, Info, Tracks, TrackEntry, Video, Cluster, BlockGroup

// Gives { config, width, height, seconds, samples: [{ pts, offset, size, sync }], late } with times in microseconds, or throws.
// late: how many seconds after the first picture the sound begins.
export function readWebm(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), tracks = [], samples = [];
  if (bytes.length < 64 || v.getUint32(0) !== 0x1a45dfa3) throw new Error('not a WebM');
  const number = (at, size) => { let n = 0; for (let i = 0; i < size; i++) n = n * 256 + bytes[at + i]; return n; };
  let scale = 1e6, length = 0, cluster = 0, video = null, sound = null;
  for (let at = 0; at + 2 <= bytes.length;) {
    const a = Math.clz32(bytes[at]) - 23, id = number(at, a); at += a;
    if (a > 4 || at >= bytes.length) break;
    const b = Math.clz32(bytes[at]) - 23;
    if (b > 8 || at + b > bytes.length) break;
    let size = bytes[at] & (0xff >> b), endless = size === 0xff >> b;
    for (let i = 1; i < b; i++) { size = size * 256 + bytes[at + i]; endless &&= bytes[at + i] === 0xff; }
    at += b;
    if (id === 0xae) tracks.push({});
    if (OPEN.has(id)) continue;
    if (endless || at + size > bytes.length) break; // cut off: what came before still counts
    const track = tracks.at(-1), text = () => String.fromCharCode(...bytes.subarray(at, at + size));
    if (id === 0x2ad7b1) scale = number(at, size);
    else if (id === 0x4489) length = size === 4 ? v.getFloat32(at) : size === 8 ? v.getFloat64(at) : 0;
    else if (id === 0xd7) track.number = number(at, size);
    else if (id === 0x83) track.kind = number(at, size);
    else if (id === 0x86) track.codec = text();
    else if (id === 0xb0) track.width = number(at, size);
    else if (id === 0xba) track.height = number(at, size);
    else if (id === 0x53c0) track.clear = number(at, size); // see-through parts
    else if (id === 0x6d80) track.packed = true;
    else if (id === 0xe7) cluster = number(at, size);
    else if (id === 0xfb && samples.length) samples.at(-1).sync = false; // this block leans on another one
    else if (id === 0xa3 || id === 0xa1) {
      video ??= tracks.find((t) => t.kind === 1);
      const n = Math.clz32(bytes[at]) - 23, whose = number(at, n) - 2 ** (7 * n), flags = bytes[at + n + 2];
      if (n > 8 || size < n + 3) break;
      if (sound == null && tracks.some((t) => t.kind === 2 && t.number === whose)) sound = ((cluster + v.getInt16(at + n)) * scale) / 1000;
      if (whose === video?.number) {
        if (flags & 6) throw new Error('laced');
        samples.push({ pts: ((cluster + v.getInt16(at + n)) * scale) / 1000, offset: at + n + 3, size: size - n - 3, sync: id === 0xa1 || !!(flags & 0x80) });
      }
    }
    at += size;
  }
  const codec = { V_VP8: 'vp8', V_VP9: 'vp09.00.10.08' }[video?.codec];
  if (!codec || video.packed || video.clear || !video.width || !video.height || samples.length < 2 || !samples[0].sync) throw new Error('not a WebM to read here');
  const first = samples[0].pts, last = samples.at(-1).pts, step = (last - first) / (samples.length - 1);
  return { config: { codec }, width: video.width, height: video.height, samples, start: first, late: sound == null ? 0 : (sound - first) / 1e6, seconds: Math.max((length * scale) / 1000 - first, last - first + step) / 1e6 };
}
