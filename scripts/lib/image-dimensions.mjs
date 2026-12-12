// Read the intrinsic size from local preview headers. Both the gallery
// and the step-by-step guides need it before the browser loads the image.
import { readFileSync } from "node:fs";

export function imageSize(buf) {
  if (buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") {
    const chunk = buf.toString("latin1", 12, 16);
    if (chunk === "VP8X") return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    if (chunk === "VP8 ") return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    if (chunk === "VP8L") { const b = buf.readUInt32LE(21); return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }; }
  }
  if (buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    for (let o = 2; o + 9 < buf.length;) {
      if (buf[o] !== 0xff) break;
      const mk = buf[o + 1], len = buf.readUInt16BE(o + 2);
      if (mk >= 0xc0 && mk <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mk)) return { w: buf.readUInt16BE(o + 7), h: buf.readUInt16BE(o + 5) };
      o += 2 + len;
    }
  }
  return null;
}

const cache = new Map();
export function imageDimensions(file) {
  if (cache.has(file)) return cache.get(file);
  const buf = readFileSync(file);
  let size = imageSize(buf);
  if (buf.toString("latin1", 0, 3) === "GIF") {
    size = { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
  } else if (file.endsWith(".svg")) {
    const svg = buf.toString("utf8", 0, 4096).match(/<svg\s[^>]*>/)?.[0] || "";
    size = { w: Number(svg.match(/\swidth="(\d+)"/)?.[1]), h: Number(svg.match(/\sheight="(\d+)"/)?.[1]) };
  }
  if (!size || !(size.w > 0 && size.h > 0)) throw new Error("Missing intrinsic image size for " + file);
  const attrs = `width="${size.w}" height="${size.h}"`;
  cache.set(file, attrs);
  return attrs;
}
