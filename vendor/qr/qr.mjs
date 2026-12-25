// QR codes grown out of two materials, or plain black on white. No dependencies besides vendor/texture, no upload, no key.
//
//   import { code } from "./vendor/qr/qr.mjs";
//   const url = await code({ text: "https://nanoodle.com", look: "snow" });               // a 1024 px JPEG data URL
//   const poster = await code({ text, look: "marble", picture, place: "bottom right" });  // the code set on a picture
//
// The Texture maker's network draws both materials in one go, told square by square which one to use, so hedges throw
// shadows on the snow between them. Squares it got wrong are asked for again, harder, and the last few are tinted.
// Shadows and veins that a scanner would trip over are softened, and the finished picture is read back square by square.
// README.md has the measurements.

const { min, max, abs, floor, ceil } = Math;
export const SIZE = 1024, QUIET = 4;
// Rows of the network's table. If the weights are ever trained again, these need choosing again (see README.md).
export const LOOKS = Object.freeze({
  snow: { dark: 361, light: 273 }, lawn: { dark: 300, light: 893 }, marble: { dark: 887, light: 793 },
  walnut: { dark: 985, light: 1015 }, velvet: { dark: 594, light: 990 }, cotton: { dark: 1023, light: 990 }, plain: null,
});
export const PLACES = Object.freeze(["bottom right", "bottom left", "top right", "top left", "center"]);
const WHY = {
  empty: "Type a link or some text for the QR code.",
  long: "That’s too long for a QR code. Use a shorter link.",
  picture: "Couldn’t read the picture for the QR code.",
  small: "The picture is too small for this QR code. Use a larger picture or a shorter link.",
  faint: "This QR code would not scan. Choose another look or use a shorter link.",
};

// ---------------------------------------------------------------- what goes in
// A bare domain gets its https://. Everything else goes in as it is: a nano: address, Wi-Fi details, plain words.
const ENDINGS = new Set("com org net edu gov info biz io ai app dev co me tv gg xyz shop store site online cafe page link bio art studio agency cloud tech club uk us ca au nz ie de fr es pt it nl be ch at dk se no fi pl cz gr eu jp kr cn in br mx ar cl za".split(" "));
function linkIn(text) {
  const s = String(text ?? "").trim();
  if (/^https?:\/\/[^\s/?#]+\S*$/i.test(s)) { try { new URL(s); return s; } catch { return null; } }
  const m = /^((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+([a-z]{2,}))(?::\d+)?([/?#]\S*)?$/i.exec(s);
  return m && !/[a-z]\.[A-Z][a-z]/.test(m[1]) && (ENDINGS.has(m[2].toLowerCase()) || /^www\./i.test(s) || (m[3] && m[1] === m[1].toLowerCase())) ? "https://" + s : null;
}
export function contents(text) {
  const s = String(text ?? "").trim(); if (!s) throw new Error(WHY.empty);
  return linkIn(s) || s;
}

// ---------------------------------------------------------------- the code
/* Byte mode, versions 1 to 20, levels M, Q and H. Derived from the "QR Code generator library" by Project Nayuki, rewritten and trimmed.
 * Copyright (c) Project Nayuki. (MIT License) https://www.nayuki.io/page/qr-code-generator-library
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the
 * "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to
 * the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions
 * of the Software. The Software is provided "as is", without warranty of any kind, express or implied, including but not limited to the
 * warranties of merchantability, fitness for a particular purpose and noninfringement. In no event shall the authors or copyright holders
 * be liable for any claim, damages or other liability, whether in an action of contract, tort or otherwise, arising from, out of or in
 * connection with the Software or the use or other dealings in the Software. */
// Per level: its two format bits, then for versions 1 to 20 the repair bytes in a block and the number of blocks.
const LEVELS = {
  M: [0, [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26], [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16]],
  Q: [3, [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30], [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20]],
  H: [2, [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28], [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25]],
};
const aligns = v => { if (v < 2) return []; const k = floor(v / 7) + 2, step = ceil((v * 4 + 4) / (k * 2 - 2)) * 2, r = [6]; for (let q = v * 4 + 10; r.length < k; q -= step) r.splice(1, 0, q); return r; };
function codewords(v) { let r = (16 * v + 128) * v + 64; if (v > 1) { const k = floor(v / 7) + 2; r -= (25 * k - 10) * k - 55; if (v > 6) r -= 36; } return r >> 3; }

export function qr(text) {
  const bytes = [...new TextEncoder().encode(text)], room = (v, l) => codewords(v) - LEVELS[l][1][v - 1] * LEVELS[l][2][v - 1], need = v => (bytes.length + (v < 10 ? 2 : 3)); // 4 + 8 or 16 + data bits, rounded up to bytes
  // Large squares first: the smallest size that fits with level M, but not under version 3. Then as much repair as fits.
  let v = 3; while (v <= 20 && need(v) > room(v, "M")) v++; if (v > 20) throw new RangeError(WHY.long);
  const level = need(v) <= room(v, "H") ? "H" : need(v) <= room(v, "Q") ? "Q" : "M";
  const bits = [], put = (x, k) => { while (k--) bits.push(x >>> k & 1); }, total = room(v, level);
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => put(b, 8)); put(0, min(4, total * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2)); for (let b = 0xec; data.length < total; b ^= 0xfd) data.push(b);
  const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = z << 1 ^ (z >>> 7) * 0x11d; z ^= (y >>> i & 1) * x; } return z; };
  const ec = LEVELS[level][1][v - 1], blocks = LEVELS[level][2][v - 1], div = Array(ec).fill(0); div[ec - 1] = 1;
  for (let i = 0, root = 1; i < ec; i++, root = mul(root, 2)) for (let j = 0; j < ec; j++) { div[j] = mul(div[j], root); if (j + 1 < ec) div[j] ^= div[j + 1]; }
  const all = codewords(v), short = blocks - all % blocks, len = floor(all / blocks) - ec, parts = []; let at = 0;
  for (let b = 0; b < blocks; b++) { const p = data.slice(at, at += len + (b < short ? 0 : 1)), r = Array(ec).fill(0); for (const x of p) { const f = x ^ r.shift(); r.push(0); div.forEach((q, j) => r[j] ^= mul(q, f)); } parts.push([p, r]); }
  const out = []; for (let i = 0; i <= len; i++) for (const [p] of parts) if (i < p.length) out.push(p[i]); for (let i = 0; i < ec; i++) for (const [, r] of parts) out.push(r[i]);
  const size = v * 4 + 17, g = new Uint8Array(size * size), fixed = new Uint8Array(size * size), set = (x, y, on) => { if (x >= 0 && y >= 0 && x < size && y < size) { g[y * size + x] = on ? 1 : 0; fixed[y * size + x] = 1; } };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const ring = (cx, cy, r, off) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) set(cx + x, cy + y, !off.includes(max(abs(x), abs(y)))); };
  ring(3, 3, 4, [2, 4]); ring(size - 4, 3, 4, [2, 4]); ring(3, size - 4, 4, [2, 4]);
  const pos = aligns(v), last = pos.length - 1; pos.forEach((x, i) => pos.forEach((y, j) => { if (!(i === 0 && j === 0 || i === 0 && j === last || i === last && j === 0)) ring(x, y, 2, [1]); }));
  const format = m => {
    const f = LEVELS[level][0] << 3 | m; let r = f; for (let i = 0; i < 10; i++) r = r << 1 ^ (r >>> 9) * 0x537; const b = (f << 10 | r) ^ 0x5412, bit = i => b >>> i & 1;
    for (let i = 0; i < 6; i++) set(8, i, bit(i)); set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i)); for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i)); set(8, size - 8, 1);
  };
  format(0);
  if (v > 6) { let r = v; for (let i = 0; i < 12; i++) r = r << 1 ^ (r >>> 11) * 0x1f25; const b = v << 12 | r; for (let i = 0; i < 18; i++) { const a = size - 11 + i % 3, c = floor(i / 3); set(a, c, b >>> i & 1); set(c, a, b >>> i & 1); } }
  let i = 0; for (let right = size - 1; right > 0; right -= 2) { if (right === 6) right = 5; for (let k = 0; k < size; k++) for (let j = 0; j < 2; j++) { const x = right - j, y = (right + 1 & 2) === 0 ? size - 1 - k : k; if (!fixed[y * size + x] && i < out.length * 8) { g[y * size + x] = out[i >> 3] >> 7 - (i & 7) & 1; i++; } } }
  const flips = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (floor(x / 3) + floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];
  const flip = m => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y * size + x] && flips[m](x, y) === 0) g[y * size + x] ^= 1; };
  const cost = () => { // the standard's four penalties
    let c = 0, on = 0;
    for (const G of [(a, b) => g[a * size + b], (a, b) => g[b * size + a]]) for (let a = 0; a < size; a++) {
      let run = 0, row = ""; for (let b = 0; b < size; b++) { run = b && G(a, b) === G(a, b - 1) ? run + 1 : 1; if (run === 5) c += 3; else if (run > 5) c++; row += G(a, b); }
      row = "0000" + row + "0000"; for (const f of ["10111010000", "00001011101"]) for (let q = -1; (q = row.indexOf(f, q + 1)) >= 0;) c += 40;
    }
    for (let p = 0; p < g.length; p++) { on += g[p]; if (p % size < size - 1 && p + size < g.length && g[p] === g[p + 1] && g[p] === g[p + size] && g[p] === g[p + size + 1]) c += 3; }
    return c + floor(abs(on * 20 - g.length * 10) / g.length) * 10;
  };
  let best = 0, low = Infinity; for (let m = 0; m < 8; m++) { format(m); flip(m); const c = cost(); if (c < low) { low = c; best = m; } flip(m); } format(best); flip(best);
  return { size, level, version: v, modules: g };
}

// The squares with the empty border that scanners need, 1 for dark.
export function squaresFor({ size, modules }) {
  const n = size + 2 * QUIET, o = new Uint8Array(n * n);
  for (let y = 0; y < size; y++) o.set(modules.subarray(y * size, y * size + size), (y + QUIET) * n + QUIET);
  return o;
}

// ---------------------------------------------------------------- tones
// d is RGBA, W wide. The n x n squares of cell pixels start at x0, y0. trim leaves out that share of a square on each side.
export function tones(d, W, n, cell, x0, y0, trim = 0) {
  const o = new Float32Array(n * n), a = Math.round(cell * trim), b = cell - a;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let s = 0; for (let y = a; y < b; y++) for (let x = a, p = ((y0 + j * cell + y) * W + x0 + i * cell + a) * 4; x < b; x++, p += 4) s += .299 * d[p] + .587 * d[p + 1] + .114 * d[p + 2];
    o[j * n + i] = s / (b - a) ** 2 / 255;
  }
  return o;
}
const middle = a => a.sort((p, q) => p - q)[a.length >> 1] ?? 0;
function halves(L, squares) { // the point between the two materials, and how far each is from it
  const dark = middle([...L].filter((_, i) => squares[i])), light = middle([...L].filter((_, i) => !squares[i]));
  return { mid: (dark + light) / 2, half: (light - dark) / 2 };
}
// How much harder to ask for each square that is not clearly on its own side: 0 for a good one.
export function shortfall(L, squares) {
  const { mid, half } = halves(L, squares);
  return Float32Array.from(L, (v, i) => Math.min(1.5, Math.max(0, .45 - (squares[i] ? mid - v : v - mid) / Math.max(half, .05))));
}
// Darkens or lightens single squares that are still short, keeping their hue and most of their detail.
export function tint(d, W, squares, cell, x0, y0, margin = .12) {
  const n = Math.sqrt(squares.length), rim = Math.max(1, cell * .15);
  for (let round = 0; round < 3; round++) {
    const L = tones(d, W, n, cell, x0, y0), { mid } = halves(L, squares); let left = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const on = squares[j * n + i], v = L[j * n + i], k = on ? Math.min(1, Math.max(0, mid - margin) / Math.max(v, .01)) : Math.min(1, Math.max(0, 1 - mid - margin) / Math.max(1 - v, .01));
      if (k > .99) continue; left++;
      for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) { // softer towards the edge of the square
        const edge = Math.min(1, (Math.min(x, y, cell - 1 - x, cell - 1 - y) + .5) / rim), f = 1 - (1 - k * k) * edge, p = ((y0 + j * cell + y) * W + x0 + i * cell + x) * 4;
        for (let c = 0; c < 3; c++) d[p + c] = on ? d[p + c] * f : 255 - (255 - d[p + c]) * f;
      }
    }
    if (!left) break;
  }
}
// A scanner at full size takes a strong shadow on the snow, or a bright vein in the marble, for a square of its own. This
// pulls each material's pixels to within reach of its usual tone, softly, so the pattern stays. A thin rim along the join
// is left as drawn, so leaves keep their outline.
export function calm(d, W, squares, cell, x0, y0, { light = .2, dark = .12, rim = .15 } = {}) {
  const n = Math.sqrt(squares.length), H = d.length / 4 / W, at = (i, j) => i >= 0 && j >= 0 && i < n && j < n ? squares[j * n + i] : 0;
  const bins = [new Uint32Array(256), new Uint32Array(256)], L = new Float32Array(W * H), side = new Uint8Array(W * H);
  for (let y = 0, p = 0; y < H; y++) for (let x = 0; x < W; x++, p++) {
    L[p] = (.299 * d[p * 4] + .587 * d[p * 4 + 1] + .114 * d[p * 4 + 2]) / 255; side[p] = at(floor((x - x0) / cell), floor((y - y0) / cell)); bins[side[p]][L[p] * 255 + .5 | 0]++;
  }
  const usual = b => { let half = b.reduce((s, v) => s + v, 0) / 2, i = 0; while ((half -= b[i]) > 0) i++; return i / 255; }, lt = usual(bins[0]), dk = usual(bins[1]), T = (lt + dk) / 2;
  const near = new Float32Array(cell * cell), around = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
  const row = Math.ceil(x0 / cell), col = Math.ceil(y0 / cell);
  for (let j = -col; j < n + col + 1; j++) for (let i = -row; i < n + row + 1; i++) {
    const on = at(i, j), other = around.filter(([a, b]) => at(i + a, j + b) !== on), tone = on ? dk : lt, reach = on ? dark : light;
    near.fill(0); // 1 beside the other material, 0 inside
    for (const [a, b] of other) for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const v = min(1, 1.5 - Math.hypot(a && (a < 0 ? x + 1 : cell - x), b && (b < 0 ? y + 1 : cell - y)) / (rim * cell)); if (v > near[y * cell + x]) near[y * cell + x] = v;
    }
    for (let y = max(0, y0 + j * cell); y < min(H, y0 + (j + 1) * cell); y++) for (let x = max(0, x0 + i * cell); x < min(W, x0 + (i + 1) * cell); x++) {
      const p = y * W + x, v = L[p], off = on ? v - tone : tone - v; if (off <= 0) continue;
      const free = near[(y - y0 - j * cell) * cell + x - x0 - i * cell] * min(1, max(0, ((on ? v - T : T - v) + .04) / .08)), pulled = reach * Math.tanh(off / reach);
      const to = (on ? tone + pulled : tone - pulled) * (1 - free) + v * free, k = on ? to / max(v, .004) : (1 - to) / max(1 - v, .004);
      for (let c = 0; c < 3; c++) d[p * 4 + c] = on ? d[p * 4 + c] * k : 255 - (255 - d[p * 4 + c]) * k;
    }
  }
}
// Reads the picture back as a scanner would, each square against the tones around it. ok allows no doubtful corner
// squares, few others, and asks for enough contrast.
export function readBack(d, W, squares, cell, x0, y0) {
  const n = Math.sqrt(squares.length), L = tones(d, W, n, cell, x0, y0, .2), { half } = halves(L, squares), end = n - QUIET;
  let wrong = 0, corner = 0, all = 0;
  for (let j = QUIET; j < end; j++) for (let i = QUIET; i < end; i++) {
    let lo = 1, hi = 0; for (let y = Math.max(0, j - 4); y <= Math.min(n - 1, j + 4); y++) for (let x = Math.max(0, i - 4); x <= Math.min(n - 1, i + 4); x++) { const v = L[y * n + x]; if (v < lo) lo = v; if (v > hi) hi = v; }
    all++; const v = L[j * n + i], t = (lo + hi) / 2, m = (hi - lo) * .06;
    if (squares[j * n + i] ? v > t - m : v < t + m) { wrong++; if ((j < QUIET + 7 || j >= end - 7) && (i < QUIET + 7 || i >= end - 7) && !(j >= end - 7 && i >= end - 7)) corner++; }
  }
  return { ok: !corner && wrong <= all * .02 && half >= .15, wrong, corner, share: wrong / all, half };
}

// ---------------------------------------------------------------- drawing (needs a page)
const canvas = (w, h) => { const c = Object.assign(document.createElement("canvas"), { width: w, height: h }); return [c, c.getContext("2d", { willReadFrequently: true })]; };
const stopped = () => new DOMException("Stopped", "AbortError");

// One picture of the code, SIZE square, as a canvas. texture is the vendor/texture module.
async function drawCode(squares, look, { texture, seed, signal, onProgress }) {
  const n = Math.sqrt(squares.length), cell = Math.floor(SIZE / n), at = (SIZE - n * cell) >> 1;
  if (!look) {
    const [c, g] = canvas(SIZE, SIZE); g.fillStyle = "#fff"; g.fillRect(0, 0, SIZE, SIZE); g.fillStyle = "#000";
    squares.forEach((on, i) => { if (on) g.fillRect(at + i % n * cell, at + Math.floor(i / n) * cell, cell, cell); });
    return c;
  }
  const T = await texture(), ask = Float32Array.from(squares); let c, g, img;
  for (let round = 0; round < 2; round++) {
    c = await T.render({ grow: { ...look, squares: ask, cell }, seed, size: SIZE, signal, onProgress: v => onProgress?.((round + v) / 2) });
    g = c.getContext("2d"); img = g.getImageData(0, 0, SIZE, SIZE);
    const short = shortfall(tones(img.data, SIZE, n, cell, at, at), squares);
    if (round || !short.some(v => v > .1)) break;
    short.forEach((v, i) => { ask[i] += (squares[i] ? .6 : -.6) * v; });
  }
  tint(img.data, SIZE, squares, cell, at, at); calm(img.data, SIZE, squares, cell, at, at); g.putImageData(img, 0, 0);
  if (!readBack(img.data, SIZE, squares, cell, at, at).ok) throw new Error(WHY.faint);
  return c;
}

async function open(url, toData, signal) {
  try {
    const data = await toData(url); if (signal?.aborted) throw stopped();
    const im = new Image(); im.src = data; await im.decode(); if (!im.naturalWidth) throw 0; return im;
  } catch (e) { if (e?.name === "AbortError") throw e; throw new Error(WHY.picture); }
}

// Sets the code on a picture as a small tile. A square keeps at least 6 pixels, and the tile at most 60% of the short side.
function setOn(im, code, n, place) {
  const [c, g] = canvas(im.naturalWidth, im.naturalHeight), short = Math.min(c.width, c.height), cell = Math.max(6, Math.round(short * .3 / n)), side = cell * n, gap = Math.round(short * .045);
  if (side > short * .6) throw new Error(WHY.small);
  const [y, x] = place === "center" ? [(c.height - side) >> 1, (c.width - side) >> 1] : [/^top/.test(place) ? gap : c.height - side - gap, /left$/.test(place) ? gap : c.width - side - gap];
  const from = Math.floor(SIZE / n) * n, at = (SIZE - from) >> 1, tile = () => { g.beginPath(); g.roundRect ? g.roundRect(x, y, side, side, cell * 1.5) : g.rect(x, y, side, side); };
  g.drawImage(im, 0, 0);
  g.save(); g.shadowColor = "rgba(0,0,0,.45)"; g.shadowBlur = cell * 2.5; g.shadowOffsetY = cell * .6; g.fillStyle = "#fff"; tile(); g.fill(); g.restore();
  g.save(); tile(); g.clip(); g.imageSmoothingQuality = "high";
  let src = code, a = at, s = from; while (s >= side * 2) { const [half, q] = canvas(s >> 1, s >> 1); q.imageSmoothingQuality = "high"; q.drawImage(src, a, a, s, s, 0, 0, s >> 1, s >> 1); src = half; a = 0; s >>= 1; }
  g.drawImage(src, a, a, s, s, x, y, side, side); g.restore();
  return { c, cell, x, y };
}

// text, look (a key of LOOKS) and seed make the code. With picture, the code is set on it at place. toData turns an
// address into a data URL first. texture gives the vendor/texture module, for a page that already holds it.
export async function code({ text, look = "snow", picture, place = PLACES[0], seed = 1, toData = u => u, texture = () => import("../texture/texture.mjs"), signal, onProgress } = {}) {
  const squares = squaresFor(qr(contents(text))), n = Math.sqrt(squares.length), im = picture ? await open(picture, toData, signal) : null;
  seed = Number.isInteger(+seed) && +seed >= 0 ? +seed >>> 0 : 1;
  let c = await drawCode(squares, look in LOOKS ? LOOKS[look] : LOOKS.snow, { texture, seed, signal, onProgress });
  if (signal?.aborted) throw stopped();
  if (im) {
    const o = setOn(im, c, n, PLACES.includes(place) ? place : PLACES[0]); c = o.c;
    if (!readBack(c.getContext("2d").getImageData(0, 0, c.width, c.height).data, c.width, squares, o.cell, o.x, o.y).ok) throw new Error(WHY.faint);
  }
  return c.toDataURL("image/jpeg", .93);
}
