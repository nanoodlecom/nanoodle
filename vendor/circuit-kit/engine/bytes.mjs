// Bytes without Buffer, which a browser does not have.
const text = new TextEncoder(), from = new TextDecoder();
export const utf8 = (s) => text.encode(s);
export const fromUtf8 = (b) => from.decode(b);
export const bytesOf = (v) => (typeof v === "string" ? utf8(v) : v instanceof Uint8Array ? v : new Uint8Array(v.buffer, v.byteOffset, v.byteLength));

export function toBase64(bytes) {
  const b = bytesOf(bytes), parts = [];
  for (let i = 0; i < b.length; i += 24576) parts.push(btoa(String.fromCharCode.apply(null, b.subarray(i, i + 24576)))); // a multiple of 3, so that the pieces join
  return parts.join("");
}
export function fromBase64(s) {
  const raw = atob(s), out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
export function concat(list) {
  const out = new Uint8Array(list.reduce((n, b) => n + b.length, 0));
  let at = 0; for (const b of list) { out.set(b, at); at += b.length; }
  return out;
}
/** Filled up to a multiple of 4, as GLB files want it. */
export function padded(bytes, fill = 0) {
  const b = bytesOf(bytes), out = new Uint8Array(Math.ceil(b.length / 4) * 4).fill(fill);
  out.set(b); return out;
}
/** A GLB file from its two halves. */
export function glbFile(json, bin) {
  const head = padded(utf8(JSON.stringify(json)), 0x20), body = padded(bin), out = new Uint8Array(28 + head.length + body.length), v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, out.length, true);
  v.setUint32(12, head.length, true); v.setUint32(16, 0x4e4f534a, true); out.set(head, 20);
  v.setUint32(20 + head.length, body.length, true); v.setUint32(24 + head.length, 0x004e4942, true); out.set(body, 28 + head.length);
  return out;
}
