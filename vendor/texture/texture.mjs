// Seamless material pictures from a small network, made in the browser. No key, no upload, no dependencies.
//
//   import * as texture from "./vendor/texture/texture.mjs";
//   await texture.load({ net: 2 });                            // starts a worker and fetches the network once
//   const canvas = await texture.render({ net: 2, particle: 50, seed: 1, size: 512 });
//   const blob = await texture.render({ net: 2, blend: [50, 906, 0.4], seed: 1, size: 512, as: "blob" });
//   texture.dispose();                                         // ends the worker and frees its GPU memory
//
//   await texture.render({ net: 2, mix: { a: 50, b: 906, pattern: 0.2, surface: 0.9 }, wear: 2, seed: 1, size: 256 });
//   const codes = await texture.relatives(50, { net: 2, seed: 1 });    // eight materials near row 50, as codes
//   await texture.render({ grow: { dark: 361, light: 273, squares, cell: 31 }, seed: 1, size: 1024 }); // two in one picture
//
// Two networks: 2 draws new textures, and 1 draws those saved before it came, to the pixel. A row, a code and a mix belong
// to one of them: row 50 is another material in the other. A call that names none means 1, as all did when it was alone.
//
// Also: isEnd(), shelves (per network, 24 named materials and their pictures, ready made) and anotherParticle().
// An "end" is a material: a row of the table, 0 to 1023, or a code, its 32 numbers written as 43 characters. A code of
// 86 characters is two of those, for the pattern and for the surface: what fuse() makes of a mix that had two amounts.
//
// Both were trained with ParticleGAN's published recipe (network 2: 0.20.0, unified_v22): 200,000 steps on 3,804
// materials, seed 0. Each material is one of the learned particles, a row of 32 numbers. README.md says how.
// Images: SOURCES.json, all CC0.
//
// All work runs in a worker: WebGL2 where there is a real GPU, otherwise plain JavaScript.
// The same particle, seed and size give the same picture on the same path. The two paths may differ by a rounding step.
// This file is both the page module and the worker. From the top: the network, its two ways of drawing it
// (JavaScript, then WebGL2), the worker, and the page functions.
// After a retrain: scripts/texture-sheet.mjs to look at rows, then scripts/draw-texture-shelf.mjs for the shelf pictures.

const WORKER_NAME = "nanoodle-texture", HERE = new URL("./", import.meta.url).href;
// fine: the blocks that also get finer waves, with their cycles per 128 px. They give network 2 its straight lines.
export const NETS = Object.freeze({
  1: { file: "texture-net.json", sha256: "c408f918c2cc56a5e7398b154a37d8ea1a03248e9d6f5125c4c2ec90329646cd", drift: [[.15, .08], [.15, .08]], fine: {} },
  2: { file: "texture-net-2.json", sha256: "a5601b5898617e2d0cbb8c9e80b2683be59052121af2bc542e66b78783ecab4d", drift: [[.1, .05], [.45, .28]],
    fine: { 2: [3, 4, 5, 6], 4: [5, 6, 7, 8, 9, 10, 11, 12], 6: [10, 12, 14, 16, 18, 20, 22, 24] } },
});
// No version in the address: the service worker keeps only addresses without a query, and textures should work offline.
const weightsUrl = net => new URL(NETS[net].file, HERE);

export const PARTICLES = 1024;
export const MIN_SIZE = 32, MAX_SIZE = 1024, SIZE_STEP = 16;
// Named rows of each table. picture has one small picture of each, in the same order: 6 columns, 4 rows, square cells.
// It shows the shelf before anything is drawn.
const shelfOf = (file, rows) => Object.freeze({ picture: HERE + file,
  materials: Object.freeze(rows.map(([particle, name]) => Object.freeze({ particle, name, seed: 1 }))) });
export const shelves = Object.freeze({ 1: shelfOf("shelf.webp", [
  [50, "Red brick"], [887, "Black marble"], [808, "Dry stone wall"], [73, "Mossy cobbles"],
  [961, "Blue tiles"], [906, "Hexagon tiles"], [550, "White tiles"], [434, "Light wood floor"],
  [170, "Wooden planks"], [172, "Basket weave"], [417, "Red woven cloth"], [694, "Blue corduroy"],
  [110, "Grey leather"], [782, "Quilted black leather"], [300, "Grass"], [160, "Mossy gravel"],
  [70, "Rusty painted metal"], [703, "Chipped yellow paint"], [921, "Concrete"], [837, "White plaster"],
  [919, "Terrazzo"], [603, "Carved waves"], [476, "Clay roof tiles"], [840, "Slate roof tiles"],
]), 2: shelfOf("shelf-2.webp", [
  [831, "Red brick"], [172, "Black marble"], [770, "Dry stone wall"], [815, "Mossy cobbles"],
  [909, "Blue tiles"], [129, "Hexagon tiles"], [1018, "White tiles"], [676, "Light wood floor"],
  [256, "Wooden planks"], [437, "Basket weave"], [107, "Red woven cloth"], [535, "Denim"],
  [12, "Black leather"], [38, "Quilted brown leather"], [178, "Grass"], [410, "Mossy gravel"],
  [921, "Rusty painted metal"], [339, "Chipped teal paint"], [860, "Concrete"], [1006, "White plaster"],
  [1015, "Terrazzo"], [418, "Carved waves"], [400, "Clay roof tiles"], [520, "Slate roof tiles"],
]) });
// The same for a page from before network 2, still open while the site moved on.
export const shelf = shelves[1].materials, shelfPicture = shelves[1].picture;

// ---------------------------------------------------------------- network (shared by both paths)

const CODE = 32, WAVES = 4, START = 112, NOISE = 16;
const OUT = [112, 112, 104, 104, 80, 80, 56, 56, 32]; // channels after each block; blocks 2, 4, 6 and 8 double the size
const doubles = i => i > 0 && i % 2 === 0;

export async function decodeWeights(file) {
  const net = Object.values(NETS).find(n => n.sha256 === file.sha256);
  if (file.format !== "nanoodle-texture-net-v1" || !net) throw new Error("The texture weights do not match this version");
  const text = atob(file.data), packed = new Uint8Array(text.length); // a loop: Uint8Array.from() takes 25 times as long
  for (let i = 0; i < text.length; i++) packed[i] = text.charCodeAt(i);
  // A worker in a downloaded file can read bytes directly. WebKit can fail to open a Blob stream there.
  const stream = new Response(packed).body.pipeThrough(new DecompressionStream("deflate-raw"));
  const buf = await new Response(stream).arrayBuffer();
  if (buf.byteLength !== file.bytes) throw new Error("The texture weights are incomplete");
  if (globalThis.crypto?.subtle) { // missing on plain http pages
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
    if ([...hash].map(b => b.toString(16).padStart(2, "0")).join("") !== net.sha256) throw new Error("The texture weights are damaged");
  }
  const w = {}, count = s => s.reduce((a, b) => a * b, 1);
  let f = 0;
  for (const [name, shape] of file.layout) { const n = shape.length > 1 ? shape[0] : count(shape); w[name] = new Float32Array(buf, f, n); f += n * 4; }
  for (const [name, shape] of file.layout) {
    if (shape.length < 2) continue;
    const n = count(shape), row = n / shape[0], scale = w[name], q = new Int8Array(buf, f, n), v = new Float32Array(n);
    for (let i = 0; i < n; i++) v[i] = q[i] * scale[(i / row) | 0];
    w[name] = v; f += n;
  }
  w.drift = net.drift;
  w.fine = Object.fromEntries(Object.entries(net.fine).map(([i, cycles]) => [i, { cycles, taps: fineTaps(w, i, cycles.length * 4) }]));
  return w;
}

// The finer waves are the last inputs of a block's filter. Each runs along one side of the picture and is the same all the
// way across, so of a 3x3 filter only its three column sums (or row sums) matter: [output * waves + wave][3]. That leaves
// the filter with the inputs it has in network 1, and strips() with next to no work.
function fineTaps(w, i, waves) {
  const name = `b.${i}.c.weight`, m = w[name], co = OUT[i], ci = OUT[i - 1], step = (ci + waves) * 9, rest = new Float32Array(co * ci * 9), taps = new Float32Array(co * waves * 3);
  for (let o = 0; o < co; o++) {
    rest.set(m.subarray(o * step, o * step + ci * 9), o * ci * 9);
    for (let k = 0; k < waves; k++) for (let t = 0; t < 9; t++) taps[(o * waves + k) * 3 + (k < waves / 2 ? t % 3 : (t / 3) | 0)] += m[o * step + (ci + k) * 9 + t];
  }
  w[name] = rest;
  return taps;
}

// A code is 32 signed bytes in base64url, a byte of 127 standing for 4.5. No row of the table reaches that far.
// The last character carries only four bits, so sixteen characters can end a code.
const SPAN = 4.5, CODE_TEXT = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
export const isEnd = v => typeof v === "string" ? (v.length === 86 ? CODE_TEXT.test(v.slice(0, 43)) && CODE_TEXT.test(v.slice(43)) : CODE_TEXT.test(v)) : Number.isInteger(v) && v >= 0 && v < PARTICLES;
const toText = z => btoa(String.fromCharCode(...Array.from(z, v => Math.max(-127, Math.min(127, Math.round(v / SPAN * 127))) & 255))).replace(/\+/g, "-").replace(/\//g, "_").slice(0, 43);
const fromText = s => Float32Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => (c.charCodeAt(0) << 24 >> 24) / 127 * SPAN);
const long = v => Math.sqrt(v.reduce((s, x) => s + x * x, 0));

// The 32 numbers the network draws from: one end, or a mix of two. half picks the surface numbers (1) of a long code.
export function code(w, { particle, blend }, half = 0) {
  const row = i => typeof i === "string" ? fromText(i.length > 43 ? i.slice(half * 43, half * 43 + 43) : i) : w.table.slice(i * CODE, i * CODE + CODE);
  if (!blend) return row(particle);
  // The straight line between two rows runs closer to the middle of the table, where pictures are dull and grey.
  // Keep the length the two ends have, so blends stay clear.
  const [a, b, t] = blend, A = row(a), B = row(b), z = Float32Array.from(A, (v, i) => v * (1 - t) + B[i] * t);
  const scale = (long(A) * (1 - t) + long(B) * t) / Math.max(long(z), 1e-6);
  return z.map(v => v * scale);
}

// Every layer takes the code separately, so a mix can give two: z for the pattern (the input and blocks 0 to 3)
// and surface for the rest (blocks 4 to 8 and the overall colour). Equal amounts are a plain blend.
function codes(w, { particle, blend, mix }) {
  const of = half => code(w, !mix ? { particle, blend } : mix.b === -1 ? { particle: mix.a } : { blend: [mix.a, mix.b, half ? mix.surface : mix.pattern] }, half);
  return [of(0), of(1)];
}
// Pattern and surface numbers written as one end, short when the two are the same.
const joined = halves => { const [p, s] = halves.map(toText); return p === s ? p : p + s; };

// New materials near one end: a step in a random direction, 'amount' times as long as the parent's code, then back
// to the parent's strength. The directions come from sums and square roots only (twelve even numbers make a near
// enough normal one), which give the same bits on every device. Math.log and Math.cos need not.
function breed(w, { end, seed, amount, count }) {
  const halves = [0, 1].map(half => code(w, { particle: end }, half)), u = random(seed ^ 0xBEED);
  return Array.from({ length: count }, () => {
    const way = Array.from({ length: CODE }, () => { let s = -6; for (let i = 0; i < 12; i++) s += u(); return s; });
    return joined(halves.map(z => {
      const strength = long(z), step = amount * strength / long(way);
      const child = Array.from(z, (v, i) => v + way[i] * step), back = strength / Math.max(long(child), 1e-6);
      return child.map(v => v * back);
    }));
  });
}

// Even numbers from 0 to 1, the same for the same seed.
function random(seed) {
  let s = seed >>> 0;
  return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

// Everything random in a picture: where the lattice waves start (shift) and the noise each layer adds.
export function seeded(seed) {
  const u = random(seed), shift = [u(), u()];
  return { shift, noise(n) {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i += 2) { const r = Math.sqrt(-2 * Math.log(1 - u())), t = 2 * Math.PI * u(); a[i] = r * Math.cos(t); if (i + 1 < n) a[i + 1] = r * Math.sin(t); }
    return a;
  } };
}

// The networks learned on 128 px pictures, where the waves have 1 to 4 whole cycles. Side by side they would repeat the
// whole pattern every 128 px. So above 128 px the two long waves, which place patches, drift slowly over the picture by
// about as many cycles as NETS says. The short ones stay put, and too much drift bends brick rows and tiles. Network 2
// can tell how much a material takes: rust gets the most and bricks the least, by a small helper that knows from a code how
// regular its pattern is, about 0 to 1 (scripts/texture/regular.py). Two materials in one picture get the lesser drift.
function drifts(w, z, grown) {
  const [least, most] = w.drift; if (!w["regular.0.weight"]) return least;
  const regular = z => linear(w, "regular.2", linear(w, "regular.0", z).map(v => v < 0 ? v * .2 : v))[0];
  const t = Math.min(1, Math.max(0, (.4 - Math.max(regular(z), grown ? regular(grown.z) : 0)) / .25));
  return least.map((v, i) => v + (most[i] - v) * t);
}

// One smooth random field that also wraps: a sum of a few slow waves in all directions, average size 1.
export function drift(rng, H, W) {
  const m = Math.max(1, Math.round(Math.max(H, W) / 16)), o = new Float32Array(H * W);
  let count = 0;
  for (let a = 0; a <= m; a++) for (let b = a ? -m : 1; b <= m; b++) {
    if (a * a + b * b > m * m) continue;
    const r = rng.noise(2), across = Float64Array.from({ length: W * 2 }, (_, i) => (i < W ? Math.sin : Math.cos)(2 * Math.PI * b * i / W)); count++;
    for (let y = 0; y < H; y++) {
      const p = 2 * Math.PI * a * y / H, s = r[0] * Math.cos(p) - r[1] * Math.sin(p), c = r[0] * Math.sin(p) + r[1] * Math.cos(p);
      for (let x = 0; x < W; x++) o[y * W + x] += s * across[x] + c * across[W + x];
    }
  }
  return o.map(v => v / Math.sqrt(count));
}

// Whole-number cycles across the canvas, so every size still wraps.
function waves(amounts, shift, H, W, seed) {
  const A = H * W, o = new Float32Array(4 * WAVES * A), rng = seeded(seed ^ 0x5EED), large = Math.max(H, W) > 8;
  let q = 0;
  for (let axis = 0; axis < 2; axis++) for (let k = 1; k <= WAVES; k++, q += 2) {
    const n = axis ? H : W, c = Math.max(1, Math.floor(k * n / 8 + .5)), amount = large && amounts[k - 1] || 0, d = amount && drift(rng, H, W);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const a = 2 * Math.PI * (c * (axis ? y : x) / n + k * shift[axis] + (d ? amount * d[y * W + x] : 0));
      o[q * A + y * W + x] = Math.sin(a); o[(q + 1) * A + y * W + x] = Math.cos(a);
    }
  }
  return o;
}

// What a block's finer waves add to each of its channels: [across: channel * W + x, down: channel * H + y]. They move with
// the waves above and stay put where those drift. H and W are the block's size, for a picture of rows x columns cells.
function strips(w, i, shift, H, W, rows, columns) {
  const { cycles, taps } = w.fine[i], co = OUT[i], waves = cycles.length * 4;
  return [[W, columns], [H, rows]].map(([n, cells], axis) => {
    const o = new Float32Array(co * n);
    cycles.forEach((k, j) => [Math.sin, Math.cos].forEach((f, s) => {
      const c = Math.max(1, Math.floor(k * cells / 8 + .5)), v = Float64Array.from({ length: n + 2 }, (_, p) => f(2 * Math.PI * (c * (p - 1) / n + k * shift[axis])));
      for (let a = 0, q = (axis * waves / 2 + j * 2 + s) * 3; a < co; a++, q += waves * 3) for (let p = 0, d = a * n; p < n; p++) o[d + p] += taps[q] * v[p] + taps[q + 1] * v[p + 1] + taps[q + 2] * v[p + 2];
    }));
    return o;
  });
}

function linear(w, name, z) {
  const m = w[name + ".weight"], n = z.length;
  return Float32Array.from(w[name + ".bias"], (s, i) => { for (let j = 0; j < n; j++) s += m[i * n + j] * z[j]; return s; });
}

// Two materials in one picture. where says how much of the second (z) each pixel gets, usually 0 or 1. Every layer
// chooses its gains pixel by pixel from it, so the network draws the join as well: leaves hang over it, corners round off.
// level(H, W) is where at a layer's own size, each pixel the mean of those it stands for.
export function growing(w, { dark, squares, cell }, size) {
  const [z, surface] = codes(w, side(dark));
  const n = Math.sqrt(squares.length), at = (size - n * cell) >> 1, full = new Float32Array(size * size), sizes = { [size]: full };
  for (let y = 0; y < n * cell; y++) for (let x = 0; x < n * cell; x++) full[(y + at) * size + x + at] = squares[Math.floor(y / cell) * n + Math.floor(x / cell)];
  const level = H => sizes[H] ||= (() => {
    const up = level(H * 2), W = H * 2, o = new Float32Array(H * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) { const p = y * 2 * W + x * 2; o[y * H + x] = (up[p] + up[p + 1] + up[p + W] + up[p + W + 1]) / 4; }
    return o;
  })();
  return { z, surface, level, wear: dark.wear ?? 1 };
}

// One of the two: a row of the table, or a mix.
const side = v => typeof v === "object" ? { mix: v } : { particle: v };

function firstLayer(w, z, rng, seed, H, W, grown) {
  const A = H * W, a = linear(w, "inp", z), x = new Float32Array((START + NOISE + 4 * WAVES) * A);
  for (let c = 0; c < START; c++) x.fill(a[c], c * A, c * A + A);
  if (grown) { const b = linear(w, "inp", grown.z), m = grown.level(H); for (let c = 0; c < START; c++) for (let p = 0, d = b[c] - a[c]; p < A; p++) x[c * A + p] += d * m[p]; }
  x.set(rng.noise(NOISE * A), START * A);
  x.set(waves(drifts(w, z, grown), rng.shift, H, W, seed), (START + NOISE) * A);
  return x;
}

// A 3x3 filter after a 2x enlargement only ever sees 2x2 different input pixels. Merge its 9 weights into
// 4 for each of the 4 output positions: [position * 4 + tap].
const MERGE = [0, 1].flatMap(py => [0, 1].flatMap(px => [0, 1].flatMap(ty => [0, 1].map(tx => {
  const pick = (p, t) => p ? (t ? [2] : [0, 1]) : (t ? [1, 2] : [0]);
  return pick(py, ty).flatMap(r => pick(px, tx).map(c => r * 3 + c));
}))));
function mergedFilters(w, name) {
  const m = w[name + ".weight"], n = m.length / 9, o = new Float32Array(n * 16);
  for (let i = 0; i < n; i++) for (let j = 0; j < 16; j++) { let s = 0; for (const t of MERGE[j]) s += m[i * 9 + t]; o[i * 16 + j] = s; }
  return o;
}

// ---------------------------------------------------------------- plain JavaScript path
// Pictures are flat arrays, one channel after another. generateJS() at the end is the whole network in order.

function wrapPad(x, ci, H, W) {
  const P = W + 2, A = H * W, S = (H + 2) * P, pad = new Float32Array(ci * S);
  for (let c = 0; c < ci; c++) for (let y = -1; y <= H; y++) {
    const s = c * A + ((y + H) % H) * W, d = c * S + (y + 1) * P;
    pad.set(x.subarray(s, s + W), d + 1); pad[d] = x[s + W - 1]; pad[d + W + 1] = x[s];
  }
  return pad;
}

// Both filters fill four output channels in one sweep, which share the pixels read: reading is much of the cost. Each
// output still adds two input channels at a time, in order, so the bytes are those of one output at a time.
// The sweeps take BAND rows and then hand control back. Every channel count here is a multiple of four.
const BAND = 64;

function* conv(x, ci, H, W, w, name) {
  const m = w[name + ".weight"], b = w[name + ".bias"], co = b.length, A = H * W, P = W + 2, S = (H + 2) * P, pad = wrapPad(x, ci, H, W), o = new Float32Array(co * A);
  for (let k = 0; k < co; k++) o.fill(b[k], k * A, k * A + A);
  for (let k = 0; k < co; k += 4) for (let y0 = 0, y1; y0 < H; y0 = y1) {
    y1 = Math.min(H, y0 + BAND);
    for (let c = 0; c < ci; c += 2) sweep(o, k * A, A, pad, c * S, S, P, W, y0, y1, m, (k * ci + c) * 9, ci * 9);
    yield 4 * ci * (y1 - y0) * W * 9;
  }
  return o;
}

function sweep(o, O, A, x, X, S, P, W, y0, y1, m, q, step) {
  const a0 = m[q], a1 = m[q + 1], a2 = m[q + 2], a3 = m[q + 3], a4 = m[q + 4], a5 = m[q + 5], a6 = m[q + 6], a7 = m[q + 7], a8 = m[q + 8], a9 = m[q + 9], a10 = m[q + 10], a11 = m[q + 11], a12 = m[q + 12], a13 = m[q + 13], a14 = m[q + 14], a15 = m[q + 15], a16 = m[q + 16], a17 = m[q + 17];
  const b0 = m[q + step], b1 = m[q + step + 1], b2 = m[q + step + 2], b3 = m[q + step + 3], b4 = m[q + step + 4], b5 = m[q + step + 5], b6 = m[q + step + 6], b7 = m[q + step + 7], b8 = m[q + step + 8], b9 = m[q + step + 9], b10 = m[q + step + 10], b11 = m[q + step + 11], b12 = m[q + step + 12], b13 = m[q + step + 13], b14 = m[q + step + 14], b15 = m[q + step + 15], b16 = m[q + step + 16], b17 = m[q + step + 17];
  const c0 = m[q + 2 * step], c1 = m[q + 2 * step + 1], c2 = m[q + 2 * step + 2], c3 = m[q + 2 * step + 3], c4 = m[q + 2 * step + 4], c5 = m[q + 2 * step + 5], c6 = m[q + 2 * step + 6], c7 = m[q + 2 * step + 7], c8 = m[q + 2 * step + 8], c9 = m[q + 2 * step + 9], c10 = m[q + 2 * step + 10], c11 = m[q + 2 * step + 11], c12 = m[q + 2 * step + 12], c13 = m[q + 2 * step + 13], c14 = m[q + 2 * step + 14], c15 = m[q + 2 * step + 15], c16 = m[q + 2 * step + 16], c17 = m[q + 2 * step + 17];
  const d0 = m[q + 3 * step], d1 = m[q + 3 * step + 1], d2 = m[q + 3 * step + 2], d3 = m[q + 3 * step + 3], d4 = m[q + 3 * step + 4], d5 = m[q + 3 * step + 5], d6 = m[q + 3 * step + 6], d7 = m[q + 3 * step + 7], d8 = m[q + 3 * step + 8], d9 = m[q + 3 * step + 9], d10 = m[q + 3 * step + 10], d11 = m[q + 3 * step + 11], d12 = m[q + 3 * step + 12], d13 = m[q + 3 * step + 13], d14 = m[q + 3 * step + 14], d15 = m[q + 3 * step + 15], d16 = m[q + 3 * step + 16], d17 = m[q + 3 * step + 17];
  for (let y = y0; y < y1; y++) {
    let p = X + y * P, t = O + y * W;
    let u0 = x[p], u1 = x[p + 1], u3 = x[p + P], u4 = x[p + P + 1], u6 = x[p + 2 * P], u7 = x[p + 2 * P + 1];
    let v0 = x[S + p], v1 = x[S + p + 1], v3 = x[S + p + P], v4 = x[S + p + P + 1], v6 = x[S + p + 2 * P], v7 = x[S + p + 2 * P + 1];
    for (const e = t + W; t < e; t++, p++) {
      const u2 = x[p + 2], u5 = x[p + P + 2], u8 = x[p + 2 * P + 2];
      const v2 = x[S + p + 2], v5 = x[S + p + P + 2], v8 = x[S + p + 2 * P + 2];
      o[t] += a0 * u0 + a1 * u1 + a2 * u2 + a3 * u3 + a4 * u4 + a5 * u5 + a6 * u6 + a7 * u7 + a8 * u8
        + a9 * v0 + a10 * v1 + a11 * v2 + a12 * v3 + a13 * v4 + a14 * v5 + a15 * v6 + a16 * v7 + a17 * v8;
      o[t + A] += b0 * u0 + b1 * u1 + b2 * u2 + b3 * u3 + b4 * u4 + b5 * u5 + b6 * u6 + b7 * u7 + b8 * u8
        + b9 * v0 + b10 * v1 + b11 * v2 + b12 * v3 + b13 * v4 + b14 * v5 + b15 * v6 + b16 * v7 + b17 * v8;
      o[t + 2 * A] += c0 * u0 + c1 * u1 + c2 * u2 + c3 * u3 + c4 * u4 + c5 * u5 + c6 * u6 + c7 * u7 + c8 * u8
        + c9 * v0 + c10 * v1 + c11 * v2 + c12 * v3 + c13 * v4 + c14 * v5 + c15 * v6 + c16 * v7 + c17 * v8;
      o[t + 3 * A] += d0 * u0 + d1 * u1 + d2 * u2 + d3 * u3 + d4 * u4 + d5 * u5 + d6 * u6 + d7 * u7 + d8 * u8
        + d9 * v0 + d10 * v1 + d11 * v2 + d12 * v3 + d13 * v4 + d14 * v5 + d15 * v6 + d16 * v7 + d17 * v8;
      u0 = u1; u1 = u2; u3 = u4; u4 = u5; u6 = u7; u7 = u8;
      v0 = v1; v1 = v2; v3 = v4; v4 = v5; v6 = v7; v7 = v8;
    }
  }
}

function* doublingConv(x, ci, h, w2, w, name) {
  const m = w["merged:" + name] ||= mergedFilters(w, name), b = w[name + ".bias"], co = b.length, A = h * w2, P = w2 + 2, S = (h + 2) * P, pad = wrapPad(x, ci, h, w2), o = new Float32Array(co * A * 4);
  for (let k = 0; k < co; k++) o.fill(b[k], k * A * 4, (k + 1) * A * 4);
  for (let k = 0; k < co; k += 4) for (let y0 = 0, y1; y0 < h; y0 = y1) {
    y1 = Math.min(h, y0 + BAND);
    for (let py = 0; py < 2; py++) for (let c = 0; c < ci; c += 2) sweepDoubling(o, k * A * 4, A * 4, pad, c * S, S, P, w2 * 2, y0, y1, py, m, (k * ci + c) * 16 + py * 8, ci * 16);
    yield 4 * ci * (y1 - y0) * w2 * 16;
  }
  return o;
}

// The 2x one: each input pixel gives two pixels side by side in each of two rows, here row py of the two.
function sweepDoubling(o, O, A, x, X, S, P, W, y0, y1, py, m, q, step) {
  const a0 = m[q], a1 = m[q + 1], a2 = m[q + 2], a3 = m[q + 3], a4 = m[q + 16], a5 = m[q + 17], a6 = m[q + 18], a7 = m[q + 19], a8 = m[q + 4], a9 = m[q + 5], a10 = m[q + 6], a11 = m[q + 7], a12 = m[q + 20], a13 = m[q + 21], a14 = m[q + 22], a15 = m[q + 23];
  const b0 = m[q + step], b1 = m[q + step + 1], b2 = m[q + step + 2], b3 = m[q + step + 3], b4 = m[q + step + 16], b5 = m[q + step + 17], b6 = m[q + step + 18], b7 = m[q + step + 19], b8 = m[q + step + 4], b9 = m[q + step + 5], b10 = m[q + step + 6], b11 = m[q + step + 7], b12 = m[q + step + 20], b13 = m[q + step + 21], b14 = m[q + step + 22], b15 = m[q + step + 23];
  const c0 = m[q + 2 * step], c1 = m[q + 2 * step + 1], c2 = m[q + 2 * step + 2], c3 = m[q + 2 * step + 3], c4 = m[q + 2 * step + 16], c5 = m[q + 2 * step + 17], c6 = m[q + 2 * step + 18], c7 = m[q + 2 * step + 19], c8 = m[q + 2 * step + 4], c9 = m[q + 2 * step + 5], c10 = m[q + 2 * step + 6], c11 = m[q + 2 * step + 7], c12 = m[q + 2 * step + 20], c13 = m[q + 2 * step + 21], c14 = m[q + 2 * step + 22], c15 = m[q + 2 * step + 23];
  const d0 = m[q + 3 * step], d1 = m[q + 3 * step + 1], d2 = m[q + 3 * step + 2], d3 = m[q + 3 * step + 3], d4 = m[q + 3 * step + 16], d5 = m[q + 3 * step + 17], d6 = m[q + 3 * step + 18], d7 = m[q + 3 * step + 19], d8 = m[q + 3 * step + 4], d9 = m[q + 3 * step + 5], d10 = m[q + 3 * step + 6], d11 = m[q + 3 * step + 7], d12 = m[q + 3 * step + 20], d13 = m[q + 3 * step + 21], d14 = m[q + 3 * step + 22], d15 = m[q + 3 * step + 23];
  for (let y = y0; y < y1; y++) {
    let p = X + (y + py) * P, t = O + (y * 2 + py) * W;
    let u0 = x[p], u1 = x[p + 1], u3 = x[p + P], u4 = x[p + P + 1];
    let v0 = x[S + p], v1 = x[S + p + 1], v3 = x[S + p + P], v4 = x[S + p + P + 1];
    for (const e = t + W; t < e; t += 2, p++) {
      const u2 = x[p + 2], u5 = x[p + P + 2];
      const v2 = x[S + p + 2], v5 = x[S + p + P + 2];
      o[t] += a0 * u0 + a1 * u1 + a2 * u3 + a3 * u4 + a4 * v0 + a5 * v1 + a6 * v3 + a7 * v4;
      o[t + 1] += a8 * u1 + a9 * u2 + a10 * u4 + a11 * u5 + a12 * v1 + a13 * v2 + a14 * v4 + a15 * v5;
      o[t + A] += b0 * u0 + b1 * u1 + b2 * u3 + b3 * u4 + b4 * v0 + b5 * v1 + b6 * v3 + b7 * v4;
      o[t + A + 1] += b8 * u1 + b9 * u2 + b10 * u4 + b11 * u5 + b12 * v1 + b13 * v2 + b14 * v4 + b15 * v5;
      o[t + 2 * A] += c0 * u0 + c1 * u1 + c2 * u3 + c3 * u4 + c4 * v0 + c5 * v1 + c6 * v3 + c7 * v4;
      o[t + 2 * A + 1] += c8 * u1 + c9 * u2 + c10 * u4 + c11 * u5 + c12 * v1 + c13 * v2 + c14 * v4 + c15 * v5;
      o[t + 3 * A] += d0 * u0 + d1 * u1 + d2 * u3 + d3 * u4 + d4 * v0 + d5 * v1 + d6 * v3 + d7 * v4;
      o[t + 3 * A + 1] += d8 * u1 + d9 * u2 + d10 * u4 + d11 * u5 + d12 * v1 + d13 * v2 + d14 * v4 + d15 * v5;
      u0 = u1; u1 = u2; u3 = u4; u4 = u5;
      v0 = v1; v1 = v2; v3 = v4; v4 = v5;
    }
  }
}

export const workFor = (H, W) => { // multiplications, for the progress number
  let n = (START + 32) * START * 9 * H * W, ci = START;
  OUT.forEach((co, i) => { n += ci * co * H * W * (doubles(i) ? 16 : 9); if (doubles(i)) { H *= 2; W *= 2; } ci = co; });
  return n;
};

// What a block does with its code: a gain per channel, then a noise amount per channel, which wear turns up or down.
function style(w, i, z, wear) {
  const f = linear(w, `b.${i}.f`, z);
  for (let c = f.length / 2; c < f.length; c++) f[c] *= wear;
  return f;
}
const SURFACE = 4; // the first block that draws from the surface code

// Generator: yields the work just done, returns RGBA bytes. H and W are the picture size / 16.
export function* generateJS(w, z, seed, H, W, surface = z, wear = 1, grown = null) {
  const rng = seeded(seed), cells = [H, W];
  let x = yield* conv(firstLayer(w, z, rng, seed, H, W, grown), START + 32, H, W, w, "mix"), ci = START;
  for (let i = 0; i < x.length; i++) if (x[i] < 0) x[i] *= .2;
  for (let i = 0; i < OUT.length; i++) {
    if (doubles(i)) { x = yield* doublingConv(x, ci, H, W, w, `b.${i}.c`); H *= 2; W *= 2; } else x = yield* conv(x, ci, H, W, w, `b.${i}.c`);
    const co = OUT[i], A = H * W, f = style(w, i, i < SURFACE ? z : surface, wear), n = rng.noise(A), m = new Float32Array(A);
    if (w.fine[i]) {
      const [across, down] = strips(w, i, rng.shift, H, W, ...cells);
      for (let c = 0, q = 0; c < co; c++) for (let y = 0; y < H; y++) for (let p = 0, d = down[c * H + y]; p < W; p++, q++) x[q] += across[c * W + p] + d;
    }
    for (let c = 0; c < co; c++) for (let p = 0, q = c * A; p < A; p++, q++) m[p] += x[q] * x[q];
    for (let p = 0; p < A; p++) m[p] = 1 / Math.sqrt(m[p] / co + 1e-4);
    if (grown) {
      const F = style(w, i, i < SURFACE ? grown.z : grown.surface, grown.wear), k = grown.level(H);
      for (let c = 0; c < co; c++) for (let p = 0, q = c * A, g = 1 + f[c], e = f[co + c], dg = F[c] - f[c], de = F[co + c] - e; p < A; p++, q++) { const v = x[q] * m[p] * (g + dg * k[p]) + (e + de * k[p]) * n[p]; x[q] = v < 0 ? v * .2 : v; }
    } else for (let c = 0; c < co; c++) for (let p = 0, q = c * A, g = 1 + f[c], e = f[co + c]; p < A; p++, q++) { const v = x[q] * m[p] * g + e * n[p]; x[q] = v < 0 ? v * .2 : v; }
    ci = co;
  }
  const A = H * W, k = linear(w, "col", surface), m = w["rgb.weight"], b = w["rgb.bias"], o = new Uint8ClampedArray(A * 4), sum = new Float32Array(A);
  const k2 = grown && linear(w, "col", grown.surface), where = grown?.level(H);
  for (let r = 0; r < 3; r++) {
    sum.fill(b[r] + k[r]);
    if (grown) for (let p = 0, d = k2[r] - k[r]; p < A; p++) sum[p] += d * where[p];
    for (let c = 0; c < ci; c++) { const v = m[r * ci + c]; for (let p = 0, q = c * A; p < A; p++, q++) sum[p] += v * x[q]; }
    for (let p = 0; p < A; p++) o[p * 4 + r] = Math.floor((sum[p] + 1) * 127.5 + .5);
  }
  for (let p = 3; p < o.length; p += 4) o[p] = 255;
  return o;
}

// ---------------------------------------------------------------- WebGL2 path
// The same steps as generateJS(), one draw per four channels: a picture is a texture array with four channels in
// each layer. Weights are textures too. settle() and the fence are only there to keep the page responsive.

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2((gl_VertexID & 1) * 4 - 1, (gl_VertexID >> 1) * 4 - 1), 0, 1); }`;
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray; precision highp sampler2D;
uniform sampler2DArray X; uniform sampler2D W, N, F, R, V; uniform int K, O, C; uniform ivec2 S; out vec4 o;
vec4 leaky(vec4 v) { return mix(v, v * .2, vec4(lessThan(v, vec4(0)))); }
vec4 apply(vec4 x, int b) { return x.r * texelFetch(W, ivec2(b, O), 0) + x.g * texelFetch(W, ivec2(b + 1, O), 0) + x.b * texelFetch(W, ivec2(b + 2, O), 0) + x.a * texelFetch(W, ivec2(b + 3, O), 0); }
`;
const SHADERS = {
  conv: `void main() {
    ivec2 p = ivec2(gl_FragCoord.xy); o = texelFetch(W, ivec2(K * 36, O), 0);
    for (int j = 0; j < 9; j++) { ivec2 q = (p + ivec2(j % 3 - 1, j / 3 - 1) + S) % S; for (int k = 0; k < K; k++) o += apply(texelFetch(X, ivec3(q, k), 0), (k * 9 + j) * 4); }
  }`,
  doubling: `void main() {
    ivec2 p = ivec2(gl_FragCoord.xy), e = p & 1, h = p >> 1; o = texelFetch(W, ivec2(K * 64, O), 0); int g = (e.y * 2 + e.x) * 4;
    for (int j = 0; j < 4; j++) { ivec2 q = (h + e - 1 + ivec2(j & 1, j >> 1) + S) % S; for (int k = 0; k < K; k++) o += apply(texelFetch(X, ivec3(q, k), 0), (k * 16 + g + j) * 4); }
    if (C > 0) o += texelFetch(V, ivec2(p.x, O), 0) + texelFetch(V, ivec2(p.y, O + C), 0); // the finer waves, see strips()
  }`,
  leak: `void main() { o = leaky(texelFetch(X, ivec3(ivec2(gl_FragCoord.xy), O), 0)); }`,
  norm: `void main() {
    ivec2 p = ivec2(gl_FragCoord.xy); float m = 0.; for (int k = 0; k < K; k++) { vec4 v = texelFetch(X, ivec3(p, k), 0); m += dot(v, v); }
    o = leaky(texelFetch(X, ivec3(p, O), 0) * inversesqrt(m / float(K * 4) + 1e-4) * (1. + texelFetch(F, ivec2(O, 0), 0)) + texelFetch(N, p, 0).r * texelFetch(F, ivec2(O, 1), 0));
  }`,
  // The same two for a picture of two materials. F holds both, and R is how much of the second a pixel gets.
  normTwo: `void main() {
    ivec2 p = ivec2(gl_FragCoord.xy); float m = 0., r = texelFetch(R, p, 0).r; for (int k = 0; k < K; k++) { vec4 v = texelFetch(X, ivec3(p, k), 0); m += dot(v, v); }
    vec4 gain = mix(texelFetch(F, ivec2(O, 0), 0), texelFetch(F, ivec2(O, 2), 0), r), amount = mix(texelFetch(F, ivec2(O, 1), 0), texelFetch(F, ivec2(O, 3), 0), r);
    o = leaky(texelFetch(X, ivec3(p, O), 0) * inversesqrt(m / float(K * 4) + 1e-4) * (1. + gain) + texelFetch(N, p, 0).r * amount);
  }`,
  rgbTwo: `void main() {
    ivec2 p = ivec2(gl_FragCoord.xy); vec4 s = texelFetch(W, ivec2(K * 4, 0), 0) + texelFetch(R, p, 0).r * texelFetch(F, ivec2(0), 0); for (int k = 0; k < K; k++) s += apply(texelFetch(X, ivec3(p, k), 0), k * 4);
    o = vec4(floor(clamp((s.rgb + 1.) * 127.5 + .5, 0., 255.)) / 255., 1);
  }`,
  rgb: `void main() {
    ivec2 p = ivec2(gl_FragCoord.xy); vec4 s = texelFetch(W, ivec2(K * 4, 0), 0); for (int k = 0; k < K; k++) s += apply(texelFetch(X, ivec3(p, k), 0), k * 4);
    o = vec4(floor(clamp((s.rgb + 1.) * 127.5 + .5, 0., 255.)) / 255., 1);
  }`,
};

class ContextLost extends Error {}

function createGL(allowSoftware) {
  if (typeof OffscreenCanvas === "undefined") return null;
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: !allowSoftware, antialias: false, depth: false, powerPreference: "high-performance" });
  // No answer, perhaps not yet: a context can also arrive lost. false, further down, is a card that will not do.
  if (!gl || gl.isContextLost()) return null;
  const info = gl.getExtension("WEBGL_debug_renderer_info"), renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  const free = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
  // A software renderer is slower here than plain JavaScript.
  if (!allowSoftware && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer)) { free(); return false; }
  if (!gl.getExtension("EXT_color_buffer_float") && !gl.getExtension("EXT_color_buffer_half_float")) { free(); return false; }

  const program = body => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, HEAD + body]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); gl.deleteShader(s); }
    gl.linkProgram(p); const at = {};
    return { p, at: n => n in at ? at[n] : at[n] = gl.getUniformLocation(p, n) };
  };
  const P = Object.fromEntries(Object.entries(SHADERS).map(([k, s]) => [k, program(s)]));
  for (const { p } of Object.values(P)) if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { const m = gl.getProgramInfoLog(p); free(); throw new Error("Texture shader failed: " + m); }
  const target = gl.createFramebuffer();
  gl.bindVertexArray(gl.createVertexArray()); gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

  const live = new Set(); // everything made for one picture, so a stopped job leaves nothing behind
  const sharp = t => { gl.texParameteri(t, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(t, gl.TEXTURE_MAG_FILTER, gl.NEAREST); };
  const flat = (W, H, data, one) => { const t = gl.createTexture(); live.add(t); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, one ? gl.R16F : gl.RGBA32F, W, H, 0, one ? gl.RED : gl.RGBA, gl.FLOAT, data); sharp(gl.TEXTURE_2D); return t; };
  const layers = (W, H, n, data, bytes) => {
    const t = gl.createTexture(); live.add(t); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, bytes ? gl.RGBA8 : gl.RGBA16F, W, H, n); sharp(gl.TEXTURE_2D_ARRAY);
    if (data) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, W, H, n, gl.RGBA, gl.FLOAT, data);
    return t;
  };
  const drop = t => { live.delete(t); gl.deleteTexture(t); };
  const filters = (w, name, ci, two) => { // one row per four output channels
    const b = w[name + ".bias"], m = two ? w["merged:" + name] ||= mergedFilters(w, name) : w[name + ".weight"], T = two ? 16 : 9, co = b.length, K = ci / 4, X = K * T * 4 + 1, d = new Float32Array(X * co);
    for (let o = 0; o < co; o++) { const y = (o >> 2) * X, r = o & 3; for (let i = 0; i < ci; i++) for (let j = 0; j < T; j++) d[(y + ((i >> 2) * T + j) * 4 + (i & 3)) * 4 + r] = m[(o * ci + i) * T + j]; d[(y + K * T * 4) * 4 + r] = b[o]; }
    const t = flat(X, co / 4, d); live.delete(t); return t;
  };
  const made = new Map(); // the filters of each network, on the card
  const filtersOf = w => made.get(w) || made.set(w, { M: filters(w, "mix", START + 32), B: OUT.map((_, i) => filters(w, `b.${i}.c`, i ? OUT[i - 1] : START, doubles(i))) }).get(w);
  // One row per four channels, all of the strips across and then all of those down.
  const stripsOf = (w, i, shift, H, W, cells) => {
    const [across, down] = strips(w, i, shift, H, W, ...cells), n = Math.max(H, W), C = OUT[i] / 4, d = new Float32Array(n * C * 8);
    for (let c = 0; c < OUT[i]; c++) { for (let p = 0; p < W; p++) d[((c >> 2) * n + p) * 4 + (c & 3)] = across[c * W + p]; for (let p = 0; p < H; p++) d[(((c >> 2) + C) * n + p) * 4 + (c & 3)] = down[c * H + p]; }
    return flat(n, C * 2, d);
  };

  function pass(name, x, H, W, K, n, extra, wrap = [W, H], bytes, C = 0) {
    const { p, at } = P[name], out = layers(W, H, n, null, bytes);
    gl.useProgram(p); gl.viewport(0, 0, W, H);
    [["X", gl.TEXTURE_2D_ARRAY, x], ...extra.map(([u, t]) => [u, gl.TEXTURE_2D, t])].forEach(([u, type, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(type, t); gl.uniform1i(at(u), i); });
    gl.uniform1i(at("K"), K); gl.uniform1i(at("C"), C); gl.uniform2i(at("S"), ...wrap);
    for (let o = 0; o < n; o++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, out, 0, o); gl.uniform1i(at("O"), o); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    drop(x); return out;
  }
  const alive = () => { if (gl.isContextLost()) throw new ContextLost("The graphics context was lost"); };
  // Let the GPU finish each step of a large picture, so the page can draw in between.
  async function settle(stop) {
    const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
    for (let i = 0; ; i++) {
      await (i < 8 ? tick() : new Promise(r => setTimeout(r, 2))); alive(); stop();
      const s = gl.clientWaitSync(f, 0, 0); if (s === gl.ALREADY_SIGNALED || s === gl.CONDITION_SATISFIED) break;
      if (s === gl.WAIT_FAILED) { alive(); throw new Error("The graphics card stopped answering"); }
    }
    gl.deleteSync(f);
  }

  // meanwhile: give the worker back while the card draws, also for a small picture.
  return { renderer, free, async render(w, z, seed, H, W, stop, progress, surface = z, wear = 1, meanwhile = false, grown = null) {
    const total = workFor(H, W), big = H * W >= 1024;
    try {
      alive();
      const { M, B } = filtersOf(w), cells = [H, W], rng = seeded(seed), A = H * W, x0 = firstLayer(w, z, rng, seed, H, W, grown), d = new Float32Array(x0.length);
      for (let c = 0; c < x0.length / A; c++) for (let p = 0; p < A; p++) d[((c >> 2) * A + p) * 4 + (c & 3)] = x0[c * A + p];
      let x = layers(W, H, (START + 32) / 4, d), ci = START, done = (START + 32) * START * 9 * A;
      x = pass("conv", x, H, W, (START + 32) / 4, START / 4, [["W", M]]); x = pass("leak", x, H, W, START / 4, START / 4, []);
      for (let i = 0; i < OUT.length; i++) {
        const co = OUT[i], two = doubles(i), wrap = [W, H]; done += ci * co * H * W * (two ? 16 : 9); if (two) { H *= 2; W *= 2; }
        const V = w.fine[i] && stripsOf(w, i, rng.shift, H, W, cells);
        x = pass(two ? "doubling" : "conv", x, H, W, ci / 4, co / 4, [["W", B[i]], ...(two ? [["V", V || B[i]]] : [])], wrap, false, V ? co / 4 : 0); if (V) drop(V);
        const one = style(w, i, i < SURFACE ? z : surface, wear), n = flat(W, H, rng.noise(H * W), true);
        const f = grown ? flat(co / 4, 4, Float32Array.of(...one, ...style(w, i, i < SURFACE ? grown.z : grown.surface, grown.wear))) : flat(co / 4, 2, one), m = grown && flat(W, H, grown.level(H), true);
        x = pass(grown ? "normTwo" : "norm", x, H, W, co / 4, co / 4, [["N", n], ["F", f], ...(grown ? [["R", m]] : [])]); drop(f); drop(n); if (m) drop(m); ci = co;
        if (big) { await settle(stop); progress(done / total); }
      }
      const k = linear(w, "col", surface), m = new Float32Array((ci + 1) * 4);
      for (let c = 0; c < 3; c++) { for (let i = 0; i < ci; i++) m[i * 4 + c] = w["rgb.weight"][c * ci + i]; m[ci * 4 + c] = w["rgb.bias"][c] + k[c]; }
      const second = grown ? [["F", flat(1, 1, Float32Array.of(...linear(w, "col", grown.surface).map((v, c) => v - k[c]), 0))], ["R", flat(W, H, grown.level(H), true)]] : [];
      pass(grown ? "rgbTwo" : "rgb", x, H, W, ci / 4, 1, [["W", flat(ci + 1, 1, m)], ...second], undefined, true);
      if (big || meanwhile) await settle(stop);
      const o = new Uint8ClampedArray(H * W * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(o.buffer));
      alive(); const e = gl.getError(); if (e) throw new Error("Graphics error " + e);
      return o;
    } finally { for (const t of live) gl.deleteTexture(t); live.clear(); }
  } };
}

// ---------------------------------------------------------------- worker

const channel = typeof MessageChannel === "undefined" ? null : new MessageChannel(), waiting = [];
if (channel) { channel.port1.onmessage = () => waiting.shift()?.(); channel.port1.unref?.(); channel.port2.unref?.(); }
const tick = () => new Promise(r => { waiting.push(r); channel.port2.postMessage(0); });

async function runJS(w, z, seed, H, W, stop, progress, surface, wear, grown) {
  const work = generateJS(w, z, seed, H, W, surface, wear, grown), total = workFor(H, W);
  let done = 0, last = performance.now();
  for (;;) {
    const s = work.next(); if (s.done) return s.value;
    done += s.value; const now = performance.now();
    if (now - last > 40) { last = now; progress(Math.min(.99, done / total)); await tick(); stop(); }
  }
}

// Messages in: { load, net, path, bytes } (bytes: the weights file, if the page has it), { id, net, later, live, particle, blend, mix or grow, wear, seed, size } for one picture,
// { id, net, end, amount, count, seed } for relatives, { id, net, fuse: mix } for one end, { cancel: id }.
// Messages out: { ready: net, path, renderer } or { failed, net, name }, then for each picture { id, progress } along the way
// and { id, pixels, path } or { id, error, name }, and { id, codes } for relatives and fuse. A stopped picture that had not
// started gets no answer.
function startWorker() {
  const nets = {}; // the networks that have arrived, by number
  let gl = null, begun = false, losses = 0, failures = 0, want = "auto", running = null, pumping = false;
  const jobs = [], cancelled = new Set(), idle = () => {};
  const difference = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
  // Some drivers return black or noise without an error. Compare one tiny picture of each network with the JavaScript
  // path, worked out while the card compiles its shaders and draws the same.
  async function trial(w) {
    const z = code(w, { particle: 50 }), [card, here] = await Promise.all([gl.render(w, z, 1, 2, 2, idle, idle, z, 1, true), runJS(w, z, 1, 2, 2, idle, idle)]);
    if (difference(card, here) > 1) throw new Error("The graphics card gives wrong pictures");
  }
  const orJS = work => work.catch(e => { console.warn("Textures use the JavaScript path:", e.message); gl?.free(); gl = null; });
  async function openGL() {
    gl = null; if (want === "js") return;
    await orJS((async () => {
      // While the browser's graphics process is still starting, the first request can come back empty. Ask again.
      for (let i = 0; i < 3 && gl === null; i++) { if (i) await new Promise(r => setTimeout(r, 150)); gl = createGL(want === "webgl"); }
      if (gl ||= null) for (const w of Object.values(nets)) await trial(w);
    })());
  }
  // A network has arrived. It waits its turn like a picture, since the card draws one thing at a time.
  async function opened(net) {
    if (!begun) { begun = true; await openGL(); } else if (gl) await orJS(trial(nets[net]));
    if (want === "webgl" && !gl) postMessage({ failed: "WebGL2 is not available for textures", net });
    else postMessage({ ready: net, path: gl ? "webgl" : "js", renderer: gl?.renderer || "" });
  }
  async function make(job) {
    // A "later" picture also steps aside, to start again, when one that someone is waiting for comes in.
    const stop = () => { if (cancelled.has(job.id) || job.later && jobs.some(j => !j.later)) throw new DOMException("Stopped", "AbortError"); };
    const w = nets[job.net], progress = v => postMessage({ id: job.id, progress: v }), [z, surface] = codes(w, job.grow ? side(job.grow.light) : job), n = job.size / 16, grown = job.grow && growing(w, job.grow, job.size);
    while (gl) {
      try { const pixels = await gl.render(w, z, job.seed, n, n, stop, progress, surface, job.wear, false, grown); failures = 0; return pixels; }
      catch (e) {
        if (e.name === "AbortError") throw e;
        console.warn("Textures use the JavaScript path for this picture:", e.message); gl.free(); gl = null;
        if (e instanceof ContextLost) { if (++losses < 3) await openGL(); continue; } // draw it again
        // Often the picture's own fault, say too big for the graphics memory. Start WebGL2 again for the next one and
        // draw this one on JavaScript. Two failures in a row up to 512 px give WebGL2 up; larger ones do not count.
        if (job.size > 512 || ++failures < 2) await openGL();
        break;
      }
    }
    return runJS(w, z, job.seed, n, n, stop, progress, surface, job.wear, grown);
  }
  // A new network goes first, then a dragged picture. A `later` one is last.
  const rank = j => j.open ? -1 : j.live ? 0 : j.later ? 2 : 1;
  async function pump() {
    if (pumping) return;
    pumping = true;
    while (jobs.length) {
      // A small picture is drawn without a pause. Make one here, so that what was asked meanwhile is heard.
      await new Promise(r => setTimeout(r));
      const job = jobs.splice(jobs.indexOf(jobs.reduce((a, b) => rank(b) < rank(a) ? b : a)), 1)[0]; running = job;
      if (job.open) await opened(job.open); else if (!cancelled.has(job.id)) try {
        const pixels = await make(job);
        postMessage({ id: job.id, pixels, path: gl ? "webgl" : "js" }, [pixels.buffer]);
      } catch (e) {
        if (e.name === "AbortError" && !cancelled.has(job.id)) jobs.push(job); // it stepped aside
        else postMessage({ id: job.id, error: e.message, name: e.name });
      }
      cancelled.delete(job.id); running = null;
    }
    pumping = false;
  }
  onmessage = async ({ data: m }) => {
    if (m.load) {
      try {
        want = m.path;
        const get = async cache => { const r = await fetch(m.load, { cache }); if (!r.ok) throw new Error(`Could not load the texture weights (${r.status})`); return decodeWeights(await r.json()); };
        const handed = async () => decodeWeights(JSON.parse(new TextDecoder().decode(m.bytes)));
        // An old or cut-off copy in the browser cache is asked for again. Without bytes from the page, fetch here.
        nets[m.net] = await (m.bytes ? handed() : get("default")).catch(() => get("reload"));
      } catch (e) { return postMessage({ failed: e.message, net: m.net, name: e.name }); }
      jobs.push({ open: m.net }); pump();
    } else if (m.end !== undefined) postMessage({ id: m.id, codes: breed(nets[m.net], m) }); // a moment's work, no queue
    else if (m.fuse) postMessage({ id: m.id, codes: joined(codes(nets[m.net], { mix: m.fuse })) });
    else if (m.cancel) { if (running?.id === m.cancel || jobs.some(j => j.id === m.cancel)) cancelled.add(m.cancel); }
    else { jobs.push(m); pump(); }
  };
}
if (typeof WorkerGlobalScope !== "undefined" && globalThis instanceof WorkerGlobalScope && self.name === WORKER_NAME) startWorker();

// ---------------------------------------------------------------- page

let session = null, nextId = 1;
const expected = {}; // by network
// The weights file as an ArrayBuffer, or null. It goes to the worker as it is.
const download = (net, signal) => fetch(weightsUrl(net), { signal }).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
// For a page that asked for a network's file before this module had arrived: bytes is a promise of the same,
// for the next load() of it, and stop ends that download if the load is given up.
export function expect(bytes, stop, net = 1) { expected[net] = { bytes, stop }; }
const stopped = () => new DOMException("Stopped", "AbortError");
// The error the worker sent, under the name it had there.
const failure = (message, name) => name === "AbortError" ? stopped() : Object.assign(new Error(message), name && { name });

// Resolves to { path: "webgl" | "js", renderer } when that network can draw. Safe to call again. path "js" or "webgl"
// forces one, for tests, and holds for the first network and those after it.
// Rejects with an error named "UnsupportedError" in a browser that is too old, where trying again is no use.
export function load({ path = "auto", net = 1 } = {}) {
  if (!Object.hasOwn(NETS, net)) return Promise.reject(new RangeError("Network must be 1 or 2"));
  if (session?.nets[net]) return session.nets[net].ready;
  // The weights are packed with deflate-raw. Some browsers from before 2023 cannot unpack it, and no retry will help.
  // Asked here and not in the worker: the oldest of them cannot even start a module worker.
  try { new DecompressionStream("deflate-raw"); } catch { return Promise.reject(failure("This browser is too old for the texture maker", "UnsupportedError")); }
  const s = session ||= start(path), mine = s.nets[net] = {}, early = expected[net]; delete expected[net];
  mine.halt = early?.stop || new AbortController();
  mine.ready = new Promise((ok, no) => { mine.ok = ok; mine.no = no; });
  mine.ready.catch(() => {});
  if (!s.worker) s.end(s.broken);
  // The weights are fetched from here, beside the worker's own script, so that neither waits for the other.
  else (early?.bytes || download(net, mine.halt.signal)).then(bytes => { if (session === s) s.worker.postMessage({ load: weightsUrl(net).href, net, path: s.want, bytes }, bytes ? [bytes] : []); });
  return mine.ready;
}

// The worker and what the page knows of it. nets holds, by number, those asked for, and done those that can draw.
function start(want) {
  const s = { want, jobs: new Map(), nets: {}, done: new Set(), path: null, hand: null, waiting: null };
  s.end = e => {
    for (const n of Object.values(s.nets)) { n.no(e); n.halt.abort(); }
    s.waiting?.no(e); s.worker?.terminate(); for (const j of s.jobs.values()) j.fail(e); s.jobs.clear(); if (session === s) session = null;
  };
  try { s.worker = new Worker(import.meta.url, { type: "module", name: WORKER_NAME }); } catch (e) { s.broken = e; return s; }
  s.worker.onerror = e => { e.preventDefault?.(); s.end(new Error(e.message || "The texture worker could not start")); };
  s.worker.onmessage = ({ data: m }) => {
    if (m.ready) { s.path = m.path; s.done.add(m.ready); return s.nets[m.ready].ok({ path: m.path, renderer: m.renderer }); }
    if (m.failed) {
      const e = failure(m.failed, m.name); if (!s.done.size) return s.end(e);
      s.nets[m.net].no(e); delete s.nets[m.net]; return; // the other one still draws, and this one can be asked for again
    }
    const j = s.jobs.get(m.id); if (!j) return;
    if ("progress" in m) return j.progress?.(m.progress);
    s.jobs.delete(m.id); if (m.pixels) s.path = m.path;
    if (m.pixels || m.codes) j.done(m); else j.fail(failure(m.error, m.name));
  };
  return s;
}

const isRow = i => Number.isInteger(i) && i >= 0 && i < PARTICLES;
const within = (v, max) => typeof v === "number" && v >= 0 && v <= max;
const wholeSeed = seed => { if (!Number.isInteger(seed)) throw new RangeError("Seed must be a whole number"); };
const known = net => { if (!Object.hasOwn(NETS, net)) throw new RangeError("Network must be 1 or 2"); return +net; };
function checked({ net = 1, particle, blend, mix, grow, wear = 1, seed = 1, size = 512 }) {
  const worn = v => { if (!within(v, 3)) throw new RangeError("Wear must be from 0 to 3"); return v; }, isSide = v => isRow(v) || !!v && typeof v === "object";
  const mixed = ({ a, b = -1, pattern, surface }) => {
    if (!isEnd(a) || b !== -1 && !(isEnd(b) && within(pattern, 1) && within(surface, 1))) throw new RangeError("Choose mix: { a, b, pattern, surface }, a and b rows or codes, pattern and surface from 0 to 1");
    return { a, b, pattern, surface };
  };
  if (grow) {
    const { squares, cell } = grow, n = Math.sqrt(squares?.length || 0), [dark, light] = [grow.dark, grow.light].map(v => v && typeof v === "object" ? { ...mixed(v), wear: worn(v.wear ?? wear) } : v);
    if (!isSide(dark) || !isSide(light) || !n || n % 1 || !Number.isInteger(cell) || cell < 1 || n * cell > size) throw new RangeError("Choose grow: { dark, light, squares, cell }, dark and light rows or mixes, squares a square list that fits the size at cell pixels each");
    grow = { dark, light, squares: Float32Array.from(squares), cell }; if (isRow(dark) && wear !== 1) grow.dark = { a: dark, b: -1, wear }; wear = light.wear ?? wear;
  } else if (mix) mix = mixed(mix);
  else if (blend ? !(Array.isArray(blend) && isRow(blend[0]) && isRow(blend[1]) && blend[2] >= 0 && blend[2] <= 1) : !isRow(particle)) throw new RangeError("Choose a particle from 0 to 1023, or blend: [a, b, t] with t from 0 to 1");
  worn(wear);
  if (!Number.isInteger(size) || size % SIZE_STEP || size < MIN_SIZE || size > MAX_SIZE) throw new RangeError(`Size must be ${MIN_SIZE} to ${MAX_SIZE} in steps of ${SIZE_STEP}`);
  wholeSeed(seed);
  return { net: known(net), ...(grow ? { grow } : mix ? { mix } : blend ? { blend: blend.slice(0, 3) } : { particle }), wear, seed, size };
}

// The promise, unless the signal aborts first. The work behind it goes on: others may be waiting for it.
function unlessStopped(promise, signal) {
  if (!signal) return promise;
  return new Promise((done, fail) => {
    const quit = () => fail(stopped());
    signal.addEventListener("abort", quit, { once: true });
    promise.then(done, fail).finally(() => signal.removeEventListener("abort", quit));
  });
}

// Send one message to the worker and wait for its answer.
async function ask(job, { signal, onProgress } = {}) {
  if (signal?.aborted) throw stopped();
  // Note the worker before waiting: after dispose() and load() there is a new one, and this job is not for it.
  const ready = load({ net: job.net }), s = session;
  await unlessStopped(ready, signal);
  if (session !== s || signal?.aborted) throw stopped();
  const id = nextId++;
  return new Promise((done, fail) => {
    const cancel = () => { s.jobs.delete(id); s.worker.postMessage({ cancel: id }); fail(stopped()); }, off = f => v => { signal?.removeEventListener("abort", cancel); f(v); };
    s.jobs.set(id, { done: off(done), fail: off(fail), progress: onProgress });
    signal?.addEventListener("abort", cancel, { once: true });
    s.worker.postMessage({ ...job, id });
  });
}

// Dragging asks faster than pictures are drawn. One live picture is with the worker at a time and one waits here,
// where a newer one takes its place, so nothing queues up behind the hand.
function turn(s, signal) {
  s.waiting?.no(stopped());
  return new Promise((ok, no) => {
    const me = s.waiting = {
      ok: () => { signal?.removeEventListener("abort", quit); ok(); },
      no: e => { signal?.removeEventListener("abort", quit); if (s.waiting === me) s.waiting = null; no(e); },
    }, quit = () => me.no(stopped());
    signal?.addEventListener("abort", quit, { once: true });
    give(s);
  });
}
// A moment later, so that of several asked in one go only the newest is sent.
function give(s) {
  setTimeout(() => { const next = s.waiting; if (s.hand || !next) return; s.waiting = null; s.hand = next; next.ok(); });
}

// One picture: ask for it and put the pixels that come back on a canvas.
async function run(job, { signal, onProgress, later = false, live = false }) {
  let s, m;
  if (live) {
    if (signal?.aborted) throw stopped();
    const ready = load({ net: job.net }); s = session;
    await unlessStopped(ready, signal);
    if (session !== s) throw stopped();
    await turn(s, signal);
  }
  try { m = await ask({ ...job, later, live }, { signal, onProgress }); }
  finally { if (live) { s.hand = null; give(s); } }
  const c = document.createElement("canvas"); c.width = c.height = job.size;
  c.getContext("2d").putImageData(new ImageData(m.pixels, job.size, job.size), 0, 0);
  return c;
}

// One seamless square picture. as: "canvas" (default) or "blob" (PNG). Options: signal, onProgress(0..1), later for
// one nobody waits for, live for one that follows a drag: an older live one not yet started rejects with AbortError.
export async function render(options) {
  const canvas = await run(checked(options), options);
  if (options.as !== "blob") return canvas;
  return new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error("Could not save the picture")), "image/png"));
}

// Eight (or count) new materials like this end, as codes. The same end, seed, amount and count give the same codes.
export async function relatives(end, { net = 1, seed = 1, amount = .45, count = 8, signal } = {}) {
  if (!isEnd(end)) throw new RangeError("Choose a row from 0 to 1023, or a code");
  wholeSeed(seed);
  if (!within(amount, 2) || !Number.isInteger(count) || count < 1 || count > 64) throw new RangeError("Amount must be from 0 to 2, and count from 1 to 64");
  return (await ask({ net: known(net), end, seed, amount, count }, { signal })).codes;
}

// A mix of two amounts as one end, to mix or breed again. It draws as the mix did, to within a code's rounding.
export async function fuse({ a, b = -1, pattern, surface }, { net = 1, signal } = {}) {
  const mix = checked({ mix: { a, b, pattern, surface } }).mix;
  if (b === -1 || pattern === surface && (pattern === 0 || pattern === 1)) return b !== -1 && pattern ? b : a;
  return (await ask({ net: known(net), fuse: mix }, { signal })).codes;
}

// A random material. Every row was looked at when the 1,024 were chosen (scripts/texture/rows.json), so any row will do.
export function anotherParticle(random = Math.random) { return Math.floor(random() * PARTICLES); }

// "webgl", "js", or null before load() has finished. Can change to "js" if the graphics card fails.
export const activePath = () => session?.path ?? null;
// Can this network draw at once, with nothing to fetch first?
export const isReady = net => !!session?.done.has(net);

export function dispose() { session?.end(stopped()); }
