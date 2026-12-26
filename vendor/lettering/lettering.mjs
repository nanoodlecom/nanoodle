// Lettering: words cut from one material and sewn (or inlaid) on another. No imports.
//   letter({ text, font, finish, x, y, material, background, shape, color, backgroundColor, backing }) -> a picture's data URL
// engine() holds all the drawing. It needs no page, so its source also runs as a worker, and play.html packs this
// file into exported apps. For that, keep each "export" at the start of a line, and add no import.
export const SIZE = 1024;

export function engine() {
"use strict";
const { min, max, abs, sqrt, floor, round, ceil, hypot, PI, sin, cos, atan2 } = Math;
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const lum = (r, g, b) => .299 * r + .587 * g + .114 * b;
const FINISHES = ["patch", "thread", "inlay"], MAX_SIDE = 2048;

function random(seed) { // mulberry32
  let a = (seed >>> 0) ^ 0x9e3779b9;
  return () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const LIGHT = [-.46, -.62, .636], HALF = (() => { const l = hypot(LIGHT[0], LIGHT[1], LIGHT[2] + 1); return [LIGHT[0] / l, LIGHT[1] / l, (LIGHT[2] + 1) / l]; })();

// ---------------------------------------------------------------- fields
function boxes(a, w, h, r, times = 3) { // repeated box blur, in place; close to a Gaussian of sigma r
  r = max(1, round(r)); let b = new Float32Array(a.length), n = 1 / (2 * r + 1);
  for (let k = 0; k < times; k++) {
    for (let y = 0; y < h; y++) {
      const o = y * w; let s = a[o] * (r + 1); for (let i = 1; i <= r; i++) s += a[o + min(i, w - 1)];
      for (let x = 0; x < w; x++) { b[o + x] = s * n; s += a[o + min(x + r + 1, w - 1)] - a[o + max(x - r, 0)]; }
    }
    const s = new Float32Array(w);
    for (let x = 0; x < w; x++) { s[x] = b[x] * (r + 1); for (let i = 1; i <= r; i++) s[x] += b[min(i, h - 1) * w + x]; }
    for (let y = 0; y < h; y++) {
      const o = y * w, p = min(y + r + 1, h - 1) * w, q = max(y - r, 0) * w;
      for (let x = 0; x < w; x++) { a[o + x] = s[x] * n; s[x] += b[p + x] - b[q + x]; }
    }
  }
  return a;
}
// Exact squared distance to the nearest zero of f (Felzenszwalb and Huttenlocher), in place.
function distance2(f, w, h) {
  const n = max(w, h), v = new Int32Array(n), z = new Float64Array(n + 1), g = new Float64Array(n);
  const line = (at, step, len) => {
    let k = -1;
    for (let q = 0; q < len; q++) {
      if ((g[q] = f[at + q * step]) >= FAR) continue;
      let s = -Infinity; while (k >= 0) { const r = v[k]; s = (g[q] - g[r] + q * q - r * r) / (q - r) / 2; if (s > z[k]) break; k--; s = -Infinity; }
      v[++k] = q; z[k] = s;
    }
    if (k < 0) return; z[k + 1] = Infinity;
    for (let q = 0, j = 0; q < len; q++) { while (z[j + 1] < q) j++; const d = q - v[j]; f[at + q * step] = d * d + g[v[j]]; }
  };
  for (let x = 0; x < w; x++) line(x, w, h);
  for (let y = 0; y < h; y++) line(y * w, 1, w);
  return f;
}
const FAR = 1e9;
function edgeDistance(m, w, h) { // pixels to the edge of a 0..1 mask: plus inside, minus outside, smooth between pixels
  const o = new Float32Array(m.length), i = new Float32Array(m.length);
  for (let p = 0; p < m.length; p++) { const a = m[p] > .97 ? 1 : m[p] < .03 ? 0 : m[p]; o[p] = a >= 1 ? 0 : a <= 0 ? FAR : max(0, .5 - a) ** 2; i[p] = a >= 1 ? FAR : a <= 0 ? 0 : max(0, a - .5) ** 2; }
  distance2(o, w, h); distance2(i, w, h);
  for (let p = 0; p < m.length; p++) i[p] = min(sqrt(i[p]), 9999) - min(sqrt(o[p]), 9999);
  return i;
}
const near = (test, w, h) => { const f = new Float32Array(w * h); for (let p = 0; p < f.length; p++) f[p] = test(p) ? 0 : FAR; distance2(f, w, h); for (let p = 0; p < f.length; p++) f[p] = sqrt(f[p]); return f; };
const reader = (a, w, h) => (x, y) => { // between pixels
  x = clamp(x, 0, w - 1.001); y = clamp(y, 0, h - 1.001); const i = x | 0, j = y | 0, u = x - i, v = y - j, p = j * w + i;
  return (a[p] * (1 - u) + a[p + 1] * u) * (1 - v) + (a[p + w] * (1 - u) + a[p + w + 1] * u) * v;
};
function pieces(inside, w, h) { // numbers each separate piece, from 1
  const id = new Int32Array(w * h), todo = new Int32Array(w * h), size = [0]; let n = 0;
  for (let s = 0; s < id.length; s++) if (!id[s] && inside(s)) {
    let top = 0, c = 0; id[s] = ++n; todo[top++] = s;
    while (top) { const p = todo[--top], x = p % w; c++; for (const q of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (q >= 0 && q < id.length && !id[q] && inside(q)) { id[q] = n; todo[top++] = q; } }
    size.push(c);
  }
  return { id, size };
}

// ---------------------------------------------------------------- cloths
function parseColor(c, fallback) { if (Array.isArray(c)) return c; const m = /^#?([0-9a-f]{6})$/i.exec(c || ""); const n = parseInt(m ? m[1] : fallback, 16); return [n >> 16, n >> 8 & 255, n & 255]; }

function felt(color, w, h, seed, s) { // pressed wool: soft clouds, then short fibres lying every way
  const rnd = random(seed), n = w * h, v = new Float32Array(n), fine = new Float32Array(n), out = new Float32Array(n * 3);
  for (let p = 0; p < n; p++) { v[p] = rnd() - .5; fine[p] = rnd() - .5; }
  boxes(v, w, h, 7 * s, 2); boxes(fine, w, h, 1, 1);
  for (let p = 0; p < n; p++) v[p] = v[p] * .5 * s + fine[p] * .22;
  for (let k = n / (13 * s) | 0; k--;) {
    let x = rnd() * w, y = rnd() * h, a = rnd() * 6.283, bend = (rnd() - .5) * .3 / s; const d = (rnd() - .5) * .16;
    for (let i = (5 + rnd() * 11) * s; i-- > 0;) { x += cos(a); y += sin(a); a += bend; const X = x | 0, Y = y | 0; if (X < 0 || Y < 0 || X >= w || Y >= h) break; const p = Y * w + X; v[p] += (d - v[p] * .3) * .5; }
  }
  const lift = lum(...color) < 60 ? 14 : 0;
  for (let p = 0; p < n; p++) for (let c = 0; c < 3; c++) out[p * 3 + c] = clamp((color[c] + lift) * (1 + v[p]) + v[p] * 14, 0, 255);
  return out;
}
// A picture that wraps round (the Texture maker's do) is laid in tiles at its own size; any other picture is cropped to fill.
function lay(pic, w, h, dx, dy) {
  const { data: d, width: a, height: b } = pic, ch = d.length / (a * b), out = new Float32Array(w * h * 3), at = (x, y, c) => d[(y * a + x) * ch + c];
  let edge = 0, inner = 0; const mid = a >> 1, low = b >> 1;
  for (let y = 0; y < b; y++) for (let c = 0; c < 3; c++) { edge += abs(at(0, y, c) - at(a - 1, y, c)) / b; inner += (abs(at(mid, y, c) - at(mid - 1, y, c)) + abs(at(1, y, c) - at(0, y, c))) / b / 2; }
  for (let x = 0; x < a; x++) for (let c = 0; c < 3; c++) { edge += abs(at(x, 0, c) - at(x, b - 1, c)) / a; inner += (abs(at(x, low, c) - at(x, low - 1, c)) + abs(at(x, 1, c) - at(x, 0, c))) / a / 2; }
  const wraps = edge < inner * 1.7 + 6, k = wraps ? 1 : max(w / a, h / b), ox = wraps ? dx : (a * k - w) / 2, oy = wraps ? dy : (b * k - h) / 2;
  const less = max(1, floor(1 / k)); // average when shrinking
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p += 3) {
    if (k === 1) { const X = (x + ox) % a | 0, Y = (y + oy) % b | 0, q = (Y * a + X) * ch; out[p] = d[q]; out[p + 1] = d[q + 1]; out[p + 2] = d[q + 2]; continue; }
    for (let j = 0; j < less; j++) for (let i = 0; i < less; i++) {
      const fx = (x + (i + .5) / less + ox) / k - .5, fy = (y + (j + .5) / less + oy) / k - .5, X = floor(fx), Y = floor(fy), u = fx - X, v = fy - Y;
      const wrap = (t, n) => wraps ? (t % n + n) % n : clamp(t, 0, n - 1), x0 = wrap(X, a), x1 = wrap(X + 1, a), y0 = wrap(Y, b), y1 = wrap(Y + 1, b);
      for (let c = 0; c < 3; c++) out[p + c] += ((at(x0, y0, c) * (1 - u) + at(x1, y0, c) * u) * (1 - v) + (at(x0, y1, c) * (1 - u) + at(x1, y1, c) * u) * v) / less / less;
    }
  }
  return out;
}

// ---------------------------------------------------------------- one thread
// A straight, rounded, twisted thread from a to b that dives into the cloth at both ends. arch: how high its middle stands.
function thread(img, w, h, x0, y0, x1, y1, r, color, arch, twist, phase, gloss) {
  const long = hypot(x1 - x0, y1 - y0), len = max(long, .01), tx = long < .01 ? 1 : (x1 - x0) / len, ty = (y1 - y0) / len, R = r + 1;
  const xa = max(0, floor(min(x0, x1) - R)), xb = min(w - 1, ceil(max(x0, x1) + R)), ya = max(0, floor(min(y0, y1) - R)), yb = min(h - 1, ceil(max(y0, y1) + R));
  const T = twist ? 2 * PI / twist : 0, top = max(...color, 1), deep = color.map(v => .75 * (1 - v / top) + .06), // shadows keep the hue
     [lx, ly, lz] = LIGHT, [hx, hy, hz] = HALF;
  for (let y = ya; y <= yb; y++) {
    let from = xa, to = xb; // only the pixels of this row that the thread can reach
    if (abs(ty) > .02) { const c = x0 + (y - y0) * tx / ty, e = R / abs(ty) + 1; from = max(from, floor(c - e)); to = min(to, ceil(c + e)); }
    for (let x = from; x <= to; x++) {
      const px = x - x0, py = y - y0, t = px * tx + py * ty, d = py * tx - px * ty, over = t < 0 ? t : t > len ? t - len : 0;
      const cover = r + .5 - (over ? hypot(d, over) : abs(d)); if (cover <= 0) continue;
      const u = clamp(d / r, -.97, .97), up = sqrt(1 - u * u), e = clamp(t / len) * 2 - 1, slope = -8 * arch * e * e * e / (len + r);
      const k = 1 / sqrt(1 + slope * slope), nx = -ty * u - tx * slope * k * up, ny = tx * u - ty * slope * k * up, nz = up * k;
      const along = (tx * hx + ty * hy + slope * hz) * k, n1 = max(0, nx * hx + ny * hy + nz * hz);
      const shine = (1 - along * along) ** 14 * n1 * n1 * n1 * gloss, diffuse = max(0, nx * lx + ny * ly + nz * lz);
      const ply = T ? sin(t * T + u * 1.9 + phase) : 0, end = min(t, len - t) / r, dive = end < 1.4 ? .72 + .28 * clamp((end + 1) / 2.4) : 1;
      const light = (.5 + .6 * diffuse) * (.66 + .34 * up) * (1 + ply * .11) * dive * 1.12, a = min(1, cover), p = (y * w + x) * 3;
      const s = shine * (1 + ply * .4) * dive;
      for (let c = 0; c < 3; c++) img[p + c] += (color[c] * light * (1 - deep[c] * max(0, 1 - light)) + (color[c] * .6 + 70) * s - img[p + c]) * a;
    }
  }
}

// ---------------------------------------------------------------- thread finish: where every stitch goes
function embroider(img, cloth, D, w, h, o) {
  const { rnd, s, tone } = o, W = ceil(w / 2), H = ceil(h / 2), n = W * H; let area = 0, rim = 0;
  for (let p = 0; p < w * h; p++) if (D[p] > 0) { area++; if (D[p] < 1) rim++; }
  const tw = max(2, clamp(area / (rim || 1) * .38, 2.9 * s, 4.8 * s)), pitch = tw * .86, satin = 9 * tw; // finer thread for finer shapes
  shade(img, D, w, h, [[1.2 * s, 1.8 * s, 2.5 * s, .5], [4 * s, 6 * s, 7 * s, .26]]);
  const d = new Float32Array(n); // distance to the edge on a half-size grid, still counted in full pixels
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d[y * W + x] = D[min(h - 1, y * 2) * w + min(w - 1, x * 2)];
  const dAt = reader(D, w, h);
  // Which stitch goes where: 1 satin (edge to edge), 2 fill (rows, in the wide parts), 3 a single line of back stitches (hairlines).
  const kind = new Uint8Array(n), wide = satin / 2, border = min(wide * .55, 3.4 * tw), thin = .95 * tw, inside = p => d[p] > 0;
  // One picture gets one style. Where the strokes are wide on the whole, the narrower ones are filled too, and the other way round.
  let full = 0, edge = 0; for (let p = 0; p < n; p++) if (inside(p)) { full++; if (d[p] < 2) edge++; }
  const deep = full / (edge || 1) * 2 > wide * .75 ? max(wide * .62, border * 1.05) : wide * 1.3, core = p => inside(p) ? deep : 0;
  const { id, size } = pieces(p => d[p] > core(p), W, H), toCore = near(p => id[p] && size[id[p]] > (wide * .35) ** 2, W, H), body = pieces(p => d[p] > thin, W, H), toBody = near(p => body.id[p] && body.size[body.id[p]] > thin * thin * .25, W, H);
  for (let p = 0; p < n; p++) if (inside(p)) kind[p] = toBody[p] * 2 > 3.2 * thin ? 3 : toCore[p] * 2 < core(p) - border ? 2 : 1;
  // Direction: straight across the stroke. Trust the middle line, where the two edges face each other; ends, corners and
  // crossings have no such place, so they take the direction of the stroke next to them.
  const c1 = new Float32Array(n), s1 = new Float32Array(n), gx = new Float32Array(n), gy = new Float32Array(n), all = new Float32Array(n);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const p = y * W + x; if (!inside(p)) continue; all[p] = 1;
    const a = d[p + 1] - d[p - 1], b = d[p + W] - d[p - W], g = hypot(a, b); if (g < .5) continue;
    gx[p] = a / g; gy[p] = b / g; c1[p] = (a * a - b * b) / g / g; s1[p] = 2 * a * b / g / g;
  }
  const c0 = c1.slice(), s0 = s1.slice(), near2 = max(1, tw * .3); for (const f of [gx, gy, c1, s1, all]) boxes(f, W, H, near2, 2);
  for (let p = 0; p < n; p++) if (inside(p)) {
    const m = 1 / (all[p] + 1e-6), facing = max(0, 1 - 1.6 * hypot(gx[p], gy[p]) * m) ** 2, same = min(1, hypot(c1[p], s1[p]) * m) ** 6, one = toCore[p] * 2 < core(p) + 2 * tw && d[p] < border * 1.2, t = one ? .6 : facing * same + 2e-5;
    c1[p] = (one ? c0[p] : c1[p] * m) * t; s1[p] = (one ? s0[p] : s1[p] * m) * t;
  } else c1[p] = s1[p] = 0;
  const c2 = new Float32Array(n), s2 = new Float32Array(n), lean = PI * .55;
  for (let r = max(1, tw * .35), k = 1; r < wide * 1.1; r *= 1.9, k *= .22) { boxes(c1, W, H, r, 2); boxes(s1, W, H, r, 2); for (let p = 0; p < n; p++) { c2[p] += c1[p] * k; s2[p] += s1[p] * k; } }
  for (let p = 0; p < n; p++) { c2[p] += cos(2 * lean) * 1e-5; s2[p] += sin(2 * lean) * 1e-5; const m = 1 / hypot(c2[p], s2[p]); c2[p] *= m; s2[p] *= m; }
  const C = reader(c2, W, H), S = reader(s2, W, H), kindAt = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? 0 : kind[min(H - 1, y / 2 + .25 | 0) * W + min(W - 1, x / 2 + .25 | 0)];
  const fillAngle = 38 * PI / 180, slant = PI / 6;
  const angleAt = (x, y, k) => k === 2 ? fillAngle : atan2(S(x / 2, y / 2), C(x / 2, y / 2)) / 2 + slant;

  // Lines at an even distance from each other, each traced along the direction both ways until it meets an edge or a neighbour.
  const gw = ceil(w / pitch) + 1, gh = ceil(h / pitch) + 1, stitches = [];
  const layer = (k, inK) => {
    const first = new Int32Array(gw * gh).fill(-1), next = [], X = [], Y = [];
    const free = (x, y, r) => {
      const i = x / pitch | 0, j = y / pitch | 0; r *= r;
      for (let b = max(0, j - 1); b <= j + 1 && b < gh; b++) for (let a = max(0, i - 1); a <= i + 1 && a < gw; a++) for (let q = first[b * gw + a]; q >= 0; q = next[q]) if ((X[q] - x) ** 2 + (Y[q] - y) ** 2 < r) return false;
      return true;
    };
    const keep = (x, y) => { const c = (y / pitch | 0) * gw + (x / pitch | 0); X.push(x); Y.push(y); next.push(first[c]); first[c] = X.length - 1; };
    const step = min(1.5, tw * .4), sep = pitch * .3, queue = [];
    const half = (x, y, a, sign) => {
      const line = []; let ax = cos(a) * sign, ay = sin(a) * sign;
      for (let i = 0; i < 4000; i++) {
        const nx = x + ax * step, ny = y + ay * step;
        if (!inK(nx, ny)) { let lo = 0, hi = 1; for (let q = 0; q < 4; q++) { const m = (lo + hi) / 2; inK(x + ax * step * m, y + ay * step * m) ? lo = m : hi = m; } line.push([x + ax * step * lo, y + ay * step * lo]); break; }
        if (!free(nx, ny, sep)) break;
        x = nx; y = ny; line.push([x, y]);
        const b = angleAt(x, y, k), bx = cos(b), by = sin(b), f = bx * ax + by * ay < 0 ? -1 : 1; ax = bx * f; ay = by * f;
      }
      return line;
    };
    const grow = (x, y, room = .9) => {
      if (x < 0 || y < 0 || x >= w || y >= h || !inK(x, y) || !free(x, y, pitch * room)) return;
      const a = angleAt(x, y, k), line = [...half(x, y, a, -1).reverse(), [x, y], ...half(x, y, a, 1)]; if (line.length * step < tw) return;
      for (let i = 0, g = max(1, floor(pitch * .5 / step)); i < line.length; i += g) keep(line[i][0], line[i][1]);
      stitches.push({ k, line }); queue.push(line);
    };
    for (const room of [.9, .74]) for (let y = pitch / 2; y < h; y += pitch * room) for (let x = pitch / 2; x < w; x += pitch * room) {
      grow(x, y, room);
      for (let line; line = queue.shift();) for (const f of [.5, .2, .8, .04, .96]) {
        const i = min(line.length - 2, line.length * f | 0), [px, py] = line[i], q = line[i + 1], l = hypot(q[0] - px, q[1] - py) || 1, ex = (py - q[1]) / l * pitch, ey = (q[0] - px) / l * pitch;
        grow(px + ex, py + ey, room); grow(px - ex, py - ey, room);
      }
    }
  };
  const fillIn = reader(toCore, W, H), lap = tw * .8;
  if (kind.includes(2)) layer(2, (x, y) => { const c = core(min(H - 1, y / 2 | 0) * W + min(W - 1, x / 2 | 0)); return fillIn(x / 2, y / 2) * 2 < c - border + lap; });
  if (kind.includes(1)) layer(1, (x, y) => kindAt(x, y) === 1 && dAt(x, y) > 0);

  // A darker layer of rows below, so that a gap between stitches shows thread too.
  const ux = -sin(fillAngle + .5) / pitch, uy = cos(fillAngle + .5) / pitch;
  for (let y = 0, p = 0, q = 0; y < h; y++) for (let x = 0; x < w; x++, p++, q += 3) if (D[p] > -.4 * s) { const a = clamp(D[p] - .6 * s), u = x * ux + y * uy, v = (u - floor(u)) * 2 - 1, g = .34 + .3 * sqrt(1 - v * v * .96) - v * .07; if (a) for (let c = 0; c < 3; c++) img[q + c] += ((cloth[q + c] * .3 + tone[c] * .7) * g - img[q + c]) * a; }
  const color = (x0, y0, x1, y1) => { // the cloth's own colour under this stitch
    const c = [0, 0, 0]; let t = 0;
    for (let i = 0; i < 9; i++) { const f = (i + .5) / 9, X = clamp(round(x0 + (x1 - x0) * f), 0, w - 1), Y = clamp(round(y0 + (y1 - y0) * f), 0, h - 1), p = (Y * w + X) * 3, v = lum(cloth[p], cloth[p + 1], cloth[p + 2]) + 25, g = v * v; t += g; for (let k = 0; k < 3; k++) c[k] += cloth[p + k] * g; }
    const j = 1 + (rnd() - .5) * .1; return c.map((v, k) => (v / t * .55 + tone[k] * .45) * j);
  };
  const r = tw / 2, sew = (a, b, arch, gloss = .42) => {
    const j = tw * .13, x0 = a[0] + (rnd() - .5) * j, y0 = a[1] + (rnd() - .5) * j, x1 = b[0] + (rnd() - .5) * j, y1 = b[1] + (rnd() - .5) * j;
    thread(img, w, h, x0, y0, x1, y1, r * (.97 + rnd() * .08), color(x0, y0, x1, y1), arch, tw * 1.7, rnd() * 6.3, gloss);
  };
  for (const { k, line } of stitches) {
    const L = line.length - 1, long = hypot(line[L][0] - line[0][0], line[L][1] - line[0][1]);
    if (k === 1 && long < satin * 1.25) {
      const m = line[L >> 1], bow = abs((m[0] - line[0][0]) * (line[L][1] - line[0][1]) - (m[1] - line[0][1]) * (line[L][0] - line[0][0])) / long;
      if (bow < pitch * 2.4) sew(line[0], line[L], min(long * .2, 2.2 * tw)); else { sew(line[0], m, long * .1); sew(m, line[L], long * .1); } continue;
    }
    const each = k === 1 ? satin * .6 : tw * 6.5, per = max(2, round(each / (long / L || 1))); // rows: stitches start at a different place in each row
    let i = 0, j = max(2, round(per * (.25 + .75 * rnd())));
    while (i < L) { if (L - j < per * .3) j = L; sew(line[i], line[j], k === 1 ? tw * 1.2 : tw * .22, k === 1 ? .4 : .16); i = j; j = min(L, i + max(2, round(per * (.9 + rnd() * .2)))); }
  }
  // Hairlines: back stitches along the middle.
  if (kind.includes(3)) middles(D, w, h, (x, y) => kindAt(x, y) === 3, .3, line => {
    const n = max(1, round(line.length * 1.5 / (tw * 3.6))), at = f => line[round(f * (line.length - 1))];
    for (let i = 0; i < n; i++) { const a = at(i / n), b = at((i + 1) / n), m = at((i + .5) / n), t = clamp(dAt(m[0], m[1]) * 1.1, 1.2 * s, tw); thread(img, w, h, a[0], a[1], b[0], b[1], t, color(a[0], a[1], b[0], b[1]), t * .8, t * 3.2, rnd() * 6, .3); }
  });
}

// Walks along the middle of narrow parts: from the widest free spot, always toward where the edge is farthest.
function middles(D, w, h, use, least, each) {
  const at = reader(D, w, h), W = ceil(w / 2), H = ceil(h / 2), done = new Uint8Array(W * H), spots = [];
  for (let y = 2; y < h - 2; y += 2) for (let x = 2; x < w - 2; x += 2) { const v = D[y * w + x]; if (v > least && use(x, y)) spots.push([v, x, y]); }
  spots.sort((a, b) => b[0] - a[0]);
  for (const [, sx, sy] of spots) {
    if (done[(sy >> 1) * W + (sx >> 1)]) continue;
    const look = (x, y, a, wide, n) => { let best = -1e9, to = a; for (let i = -n; i <= n; i++) { const b = a + wide * i / n, v = at(x + cos(b) * 3, y + sin(b) * 3) + at(x + cos(b) * 6, y + sin(b) * 6) * .7 - abs(b - a) * .12; if (v > best) { best = v; to = b; } } return to; };
    const go = a => {
      const line = []; let x = sx, y = sy;
      for (let i = 0; i < 4000; i++) { a = a * .4 + look(x, y, a, .8, 6) * .6; const nx = x + cos(a) * 1.5, ny = y + sin(a) * 1.5; if (nx < 2 || ny < 2 || nx > w - 3 || ny > h - 3 || at(nx, ny) < least || !use(nx | 0, ny | 0) || done[(ny >> 1) * W + (nx >> 1)]) break; x = nx; y = ny; line.push([x, y]); if (i > 9 && hypot(x - line[i - 9][0], y - line[i - 9][1]) < 9) { line.length = 1; break; } if (i > 13) { const [u, v] = line[i - 13], c = (v >> 1) * W + (u >> 1); done[c] = done[c + 1] = done[c + W] = done[c - 1] = done[c - W] = 1; } }
      return line;
    };
    const a = look(sx, sy, 0, PI, 24), line = [...go(a + PI).reverse(), [sx, sy], ...go(a)];
    for (const [x, y] of line) { const r = at(x, y) * 1.2 + 1.5; for (let j = floor((y - r) / 2); j <= (y + r) / 2; j++) for (let i = floor((x - r) / 2); i <= (x + r) / 2; i++) if (i >= 0 && j >= 0 && i < W && j < H) done[j * W + i] = 1; }
    for (let k = 0; k < 4; k++) for (let i = 1; i < line.length - 1; i++) for (let c = 0; c < 2; c++) line[i][c] = (line[i - 1][c] + line[i][c] * 2 + line[i + 1][c]) / 4;
    each(line);
  }
}

// ---------------------------------------------------------------- patch: a line of running stitches a little way in from the edge
function follow(D, w, h, level, each) { // walks every closed line where D = level
  const at = reader(D, w, h), seen = new Uint8Array(w * h), step = new Float64Array(w * h); let base = 1;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x; if (seen[p] || D[p] < level || D[p - 1] >= level) continue;
    const line = []; let X = x, Y = y, back = 0;
    for (let i = 0; i < 60000; i++) {
      let gx = at(X + 1, Y) - at(X - 1, Y), gy = at(X, Y + 1) - at(X, Y - 1), l = hypot(gx, gy) || 1; gx /= l; gy /= l;
      const off = clamp(level - at(X, Y), -1, 1); X += gx * off; Y += gy * off;
      if (X < 1 || Y < 1 || X > w - 2 || Y > h - 2) break;
      line.push([X, Y]); const a = round(X), b = round(Y);
      for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) seen[(b + j) * w + a + k] = 1;
      const q = b * w + a, k = step[q] - base; if (k >= 0 && i - k > 30) { line.splice(0, k); back = 1; break; } // been here: the line is closed
      if (k < 0) step[q] = base + i;
      X += gy; Y -= gx;
    }
    seen[p] = 1; base += 70000; if (line.length > 10) each(line, back);
  }
}

function patch(img, cloth, D, w, h, o) {
  const { rnd, s, tone } = o, n = w * h, Z = new Float32Array(n), dent = new Float32Array(n), dashes = [];
  // Stitches light enough to see on dark cloth, dark enough on light cloth, always in the cloth's own hue.
  const sewing = lum(...tone) < 135 ? tone.map((v, c) => v * .3 + [240, 226, 198][c] * .7) : tone.map((v, c) => v * .84 + [110, 74, 50][c] * .1), under = tone.map(v => v * .66);
  // How far in the stitches sit depends on how wide each piece is.
  const { id } = pieces(p => D[p] > 0, w, h), area = [], rim = [], deep = [];
  const rough = new Float32Array(n); for (let p = 0; p < n; p++) rough[p] = rnd() - .5; boxes(rough, w, h, max(1, 1.4 * s), 1); // scissors leave a slightly uneven edge
  for (let p = 0; p < n; p++) if (abs(D[p]) < 4) D[p] += rough[p] * 1.8;
  for (let p = 0; p < n; p++) if (id[p]) { deep[id[p]] = max(deep[id[p]] || 0, D[p]); area[id[p]] = (area[id[p]] || 0) + 1; if (D[p] < 1) rim[id[p]] = (rim[id[p]] || 0) + 1; }
  const level = area.map((a, i) => { const half = min(deep[i], 1.6 * a / (rim[i] || 1)); return half < 15 * s ? -half : clamp(half * .4, 5 * s, 11 * s); }), F = new Float32Array(n);
  const run = (line, closed, r, each) => { // evenly spaced stitches, a little uneven like a hand's
    const dash = r * 6, len = line.length, k = max(1, round((len * each - (closed ? 0 : dash)) / (r * 10)) + !closed), one = closed ? len / k : k > 1 ? (len - dash / each) / (k - 1) : 0, start = closed ? rnd() * one : 0; if (len * each < dash * .9) { if (!closed) { const [x, y] = line[len >> 1]; dashes.push([x - r * 1.6, y + r, x + r * 1.6, y - r, r]); } return; }
    for (let i = 0; i < k; i++) {
      const a = start + i * one + (rnd() - .5) * r / each, b = a + dash / each * (.9 + rnd() * .2), P = t => line[closed ? (round(t) % len + len) % len : clamp(round(t), 0, len - 1)], A = P(a), B = P(b), j = () => (rnd() - .5) * r * .6;
      dashes.push([A[0] + j(), A[1] + j(), B[0] + j(), B[1] + j(), r]);
    }
  };
  for (const [lo, hi] of [[1, 6.5 * s], [6.5 * s, 8.5 * s], [8.5 * s, 99]]) {
    const mine = level.map(v => v >= lo && v < hi), some = level.filter((v, i) => mine[i]); if (!some.length) continue;
    const inset = some.reduce((a, b) => a + b) / some.length, r = clamp(inset * .25, 1.4 * s, 2.7 * s);
    for (let p = 0; p < n; p++) F[p] = mine[id[p]] ? D[p] : min(D[p], -1);
    follow(boxes(F, w, h, 1, 1), w, h, inset, (line, closed) => run(line, closed, r, 1));
  }
  if (level.some(v => v < 0)) middles(D, w, h, (x, y) => level[id[y * w + x]] < 0, 1.6 * s, line => { const m = line[line.length >> 1], half = D[(m[1] | 0) * w + (m[0] | 0)]; run(line, false, clamp(half * .22, 1.1 * s, 2.2 * s), 1.5); }); // too narrow for two rows: one along the middle
  for (const [x0, y0, x1, y1, r] of dashes) { // each stitch pulls the cloth down, most at its two holes
    const l = ceil(hypot(x1 - x0, y1 - y0)); for (let i = 0; i <= l; i++) { const x = round(x0 + (x1 - x0) * i / l), y = round(y0 + (y1 - y0) * i / l); if (x >= 0 && y >= 0 && x < w && y < h) dent[y * w + x] += r * (i < r * 1.5 || i > l - r * 1.5 ? 2.4 : 1); }
  }
  boxes(dent, w, h, 2.2 * s, 2);
  const wave = new Float32Array(n); for (let p = 0; p < n; p++) wave[p] = rnd() - .5; boxes(wave, w, h, 16 * s, 2);
  for (let p = 0; p < n; p++) { const t = clamp(D[p] / (6 * s)); Z[p] = 3.4 * s * sqrt(1 - (1 - t) ** 2) - (dent[p] * 3.4 * s - wave[p] * 60 * s * s) * t; }
  shade(img, D, w, h, [[1.5 * s, 2.2 * s, 2.5 * s, .55], [6 * s, 9 * s, 10 * s, .4]]);
  boxes(Z, w, h, 1, 1);
  const [lx, ly, lz] = LIGHT;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x, a = clamp(D[p] + .5); if (!a) continue;
    const gx = (Z[p + 1] - Z[p - 1]) / 2, gy = (Z[p + w] - Z[p - w]) / 2; let light = max(0, -gx * lx - gy * ly + lz) / sqrt(1 + gx * gx + gy * gy) / lz, add = 0;
    if (light > 1) { add = (light - 1) * 3; light = 1 + (light - 1) * .5; } else light = 1 - (1 - light) * .7;
    light *= .86 + .14 * clamp(D[p] / (1.6 * s));
    for (let c = 0; c < 3; c++) img[p * 3 + c] += (cloth[p * 3 + c] * light + add - img[p * 3 + c]) * a;
  }
  for (const [x0, y0, x1, y1, r] of dashes) thread(img, w, h, x0 + r * .5, y0 + r * .8, x1 + r * .5, y1 + r * .8, r * 1.15, under, 0, 0, 0, 0);
  for (const [x0, y0, x1, y1, r] of dashes) { const j = 1 + (rnd() - .5) * .08; thread(img, w, h, x0, y0, x1, y1, r, sewing.map(v => v * j), r * 1.1, r * 3, rnd() * 6, .14); }
}
// Two hard materials cut to fit each other: level, with a hairline seam that catches a little light on the far side.
function inlay(img, cloth, D, w, h, { s }) {
  const wide = 1.5 * s;
  for (let y = 1, p; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (D[p = y * w + x] > -wide * 2.5) {
    const a = clamp(D[p] + .5), seam = clamp(1.25 - abs(D[p]) / wide), side = (D[p + 1] - D[p - 1]) * LIGHT[0] + (D[p + w] - D[p - w]) * LIGHT[1];
    const light = 1 - .55 * seam + (D[p] < 0 ? .16 * clamp(side) * clamp(1 - abs(D[p] + 1.4 * wide) / wide) : 0);
    for (let c = 0; c < 3; c++) img[p * 3 + c] = (img[p * 3 + c] + (cloth[p * 3 + c] - img[p * 3 + c]) * a) * light;
  }
}
function shade(img, D, w, h, list) { // soft shadows that fall down and to the right
  const n = w * h, W = ceil(w / 2), H = ceil(h / 2);
  for (const [dx, dy, blur, dark] of list) {
    const m = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) m[y * W + x] = clamp(D[min(h - 1, y * 2) * w + min(w - 1, x * 2)] + .5);
    const at = reader(boxes(m, W, H, max(1, blur / 2), 2), W, H);
    for (let p = 0; p < n; p++) if (D[p] < 1) { const a = at((p % w - dx) / 2, ((p / w | 0) - dy) / 2); if (a > .004) { const g = 1 - a * dark; img[p * 3] *= g; img[p * 3 + 1] *= g; img[p * 3 + 2] *= g * .99 + .01; } }
  }
}

// ---------------------------------------------------------------- the card's one job
// The shape, trimmed, as large as fits inside the margin, in the middle. spot: { x, y, w, h }, all shares of the picture: its middle
// goes to x and y, or as near to them as leaves it whole inside the margin, and it is no larger than w and h.
function place(mask, a, b, w, h, margin, spot) {
  let x0 = a, x1 = -1, y0 = b, y1 = -1, top = 0; for (let p = 0; p < a * b; p++) if (mask[p] > top) top = mask[p]; const one = top > 1 ? 255 : 1, out = new Float32Array(w * h);
  for (let y = 0; y < b; y++) for (let x = 0; x < a; x++) if (mask[y * a + x] > one * .3) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  if (x1 < 0) return out;
  const m = margin * min(w, h), k = min((spot ? spot.w * w : w - 2 * m) / (x1 - x0 + 1), (spot ? spot.h * h : h - 2 * m) / (y1 - y0 + 1)), f = max(1, round(1 / k)), A = ceil((x1 - x0 + 1) / f) + 2, B = ceil((y1 - y0 + 1) / f) + 2, small = new Float32Array(A * B), q = k * f, hard = max(1.1, q * .9) ; // shrink by whole steps, then place smoothly
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) small[(((y - y0) / f | 0) + 1) * A + ((x - x0) / f | 0) + 1] += mask[y * a + x] / one / f / f;
  const at = reader(small, A, B), from = (all, long, to) => spot ? clamp(to * all - long / 2, m, all - m - long) : (all - long) / 2, ox = from(w, (x1 - x0 + 1) * k, spot?.x), oy = from(h, (y1 - y0 + 1) * k, spot?.y);
  for (let y = 0; y < h; y++) { const v = (y + .5 - oy) / q + .5; if (v < 0 || v > B - 1) continue; for (let x = max(0, floor(ox - q)); x < min(w, ox + (x1 - x0 + 1) * k + q + 1); x++) out[y * w + x] = clamp((at((x + .5 - ox) / q + .5, v) - .5) * hard + .5); }
  return out;
}

function draw(options) {
  const { width: w = 1024, height: h = 1024, seed = 1, finish = "patch" } = options;
  if (!FINISHES.includes(finish)) throw new RangeError(`Unknown finish: ${finish}`);
  if (!(w >= 64 && h >= 64 && w <= MAX_SIDE && h <= MAX_SIDE)) throw new RangeError(`Sides must be 64 to ${MAX_SIDE} pixels.`);
  const s = options.fine || min(w, h) / 1024, rnd = random(seed), n = w * h; // fine: the size of stitches and shadows, when the picture's own size doesn't say it
  if (!options.mask) throw new RangeError("Give a mask.");
  const mask = options.placed ? options.mask.data : place(options.mask.data, options.mask.width, options.mask.height, w, h, .1, options.spot);
  const make = (pic, color, plain, salt) => pic ? lay(pic, w, h, (rnd() * pic.width | 0), (rnd() * pic.height | 0)) : felt(parseColor(color, plain), w, h, seed * 7 + salt, s);
  const cloth = make(options.cloth, options.clothColor, "efe6d2", 1), back = make(options.background, options.backgroundColor, "27456b", 2);
  const mean = a => { const m = [0, 0, 0]; for (let p = 0; p < a.length; p += 12) for (let c = 0; c < 3; c++) m[c] += a[p + c]; return m.map(v => v / (a.length / 12)); };
  const D = edgeDistance(mask, w, h), swell = options.swell || 0, img = back, o = { rnd, s, tone: mean(cloth) };
  if (swell) for (let p = 0; p < n; p++) D[p] += swell; // heavier, with rounder corners
  if (finish === "thread") embroider(img, cloth, D, w, h, o); else if (finish === "patch") patch(img, cloth, D, w, h, o); else inlay(img, cloth, D, w, h, o);
  const data = new Uint8ClampedArray(n * 4).fill(255); for (let p = 0; p < n; p++) for (let c = 0; c < 3; c++) data[p * 4 + c] = img[p * 3 + c];
  return { data, width: w, height: h };
}

// ---------------------------------------------------------------- letters become a shape
// Words drawn in black on nothing. An emoji among them keeps its face: what differs much from its main colour is cut out.
function maskFromWords(d, w, h) {
  const n = w * h, mask = new Float32Array(n); for (let p = 0; p < n; p++) mask[p] = d[p * 4 + 3] / 255;
  const { id, size } = pieces(p => mask[p] > .5, w, h), tones = size.map(() => new Map()), main = [];
  for (let p = 0, q = 0; p < n; p++, q += 4) if (id[p] && max(d[q], d[q + 1], d[q + 2]) > 90) { const t = tones[id[p]], k = (d[q] >> 5) * 64 + (d[q + 1] >> 5) * 8 + (d[q + 2] >> 5); t.set(k, (t.get(k) || 0) + 1); }
  tones.forEach((t, i) => { let c = 0, top = 0, best = 0; for (const [k, v] of t) { c += v; if (v > top) { top = v; best = k; } } if (c > size[i] * .3) main[i] = [best >> 6, best >> 3 & 7, best & 7].map(v => v * 32 + 16); });
  if (main.some(Boolean)) for (let p = 0, q = 0; p < n; p++, q += 4) { const c = main[id[p]]; if (c && hypot(d[q] - c[0], d[q + 1] - c[1], d[q + 2] - c[2]) > 150) mask[p] = 0; }
  return { data: mask, width: w, height: h };
}
return { draw, maskFromWords, FINISHES };
}

// ---------------------------------------------------------------- the words
// Lines for the lettering: the writer's own if there are any, else whichever split fills the picture best.
// wide(line) is a line's width and tall a line's height, in the same unit. ratio is the width of the room for them over its height.
export function linesFor(text, wide, tall, ratio = 1) {
  const own = String(text ?? "").normalize("NFC").replace(/[\p{Cc}\u2028\u2029]/gu, c => /[\n\u2028\u2029]/.test(c) ? "\n" : " ").split("\n").map(s => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  const letters = own.join("").length;
  if (!letters) throw new Error("Type some words first.");
  if (letters > 120 || own.length > 6) throw new Error("That’s too many letters. Use up to 120 on at most 6 lines.");
  if (own.length > 1) return own;
  const spaced = own[0].includes(" "), parts = spaced ? own[0].split(" ") : typeof Intl !== "undefined" && Intl.Segmenter && /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}]/u.test(own[0]) ? Array.from(new Intl.Segmenter(undefined, { granularity: "word" }).segment(own[0]), s => s.segment) : own;
  const join = (a, b) => parts.slice(a, b).join(spaced ? " " : ""), n = parts.length, w = parts.map((_, a) => parts.map((_, b) => b < a ? 0 : wide(join(a, b + 1))));
  let best = null, cost = w[0].slice(), cuts = parts.map(() => [0]); // cost[e]: the widest line when the parts up to e are on this many lines
  for (let k = 1; k <= Math.min(6, n); k++) {
    const side = Math.max(cost[n - 1] / ratio, k * tall); if (!best || side < best.side * .97) best = { side, cuts: cuts[n - 1] };
    const next = cost.map(() => Infinity), then = cuts.slice();
    for (let e = k; e < n; e++) for (let s = k; s <= e; s++) { const v = Math.max(cost[s - 1], w[s][e]); if (v < next[e]) { next[e] = v; then[e] = [...cuts[s - 1], s]; } }
    cost = next; cuts = then;
  }
  return best.cuts.map((a, i) => join(a, best.cuts[i + 1] ?? n));
}

// ---------------------------------------------------------------- in a page
// Each font: how much heavier to draw it, its file for Western European letters, and its file for the rest of Latin.
const FONTS = {
  rounded: [.6, "fonts/fredoka-latin.woff2", "fonts/fredoka-latin-ext.woff2"],
  varsity: [1.4, "fonts/graduate-latin.woff2"],
  slab: [.4, "fonts/alfa-slab-one-latin.woff2", "fonts/alfa-slab-one-latin-ext.woff2"],
  serif: [1, "fonts/abril-fatface-latin.woff2", "fonts/abril-fatface-latin-ext.woff2"],
  script: [1, "fonts/pacifico-latin.woff2", "fonts/pacifico-latin-ext.woff2"],
  western: [.8, "fonts/rye-latin.woff2", "fonts/rye-latin-ext.woff2"],
  blackletter: [.8, "fonts/pirata-one-latin.woff2", "fonts/pirata-one-latin-ext.woff2"],
  retro: [1, "../righteous/righteous-latin.woff2", "../righteous/righteous-latin-ext.woff2"],
};
const RANGES = ["U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF"];
// Letters that a font lacks, such as Greek or Japanese, come from the device.
const OTHERS = 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", "Segoe UI", system-ui, "Noto Sans", sans-serif';
const packed = {}, added = new Map(); // packed: font files as data URLs, filled in by an app that carries them
export async function loadFont(name, text) { // fetches only the files these words need
  const family = "Lettering " + name, face = `800 100px "${family}"`;
  if (!added.has(name)) added.set(name, FONTS[name].slice(1).map((file, i) => { const f = new FontFace(family, `url("${packed[file] || new URL(file, import.meta.url)}")`, { weight: "800", unicodeRange: RANGES[i] }); document.fonts.add(f); return f; }));
  try { await document.fonts.load(face, text); } catch {
    for (const f of added.get(name)) document.fonts.delete(f); added.delete(name); // so that the next run tries again
    throw new Error("Couldn’t load the font. Check your connection and run it again.");
  }
  return `${face}, ${OTHERS}`;
}
const canvas = (w, h) => { const c = Object.assign(document.createElement("canvas"), { width: w, height: h }); return [c, c.getContext("2d", { willReadFrequently: true })]; };
// X and Y in percent: where the middle of the words goes in a picture of W by H. Beside an edge there is less room, so that they can
// stand there: they get smaller, or break into other lines. Nothing for the middle, where the words are as large as the picture allows.
export function spotFor(x, y, W = 1, H = 1) {
  const at = v => { const n = parseFloat(v); return Number.isFinite(n) ? Math.min(1, Math.max(0, n / 100)) : .5; }, room = (v, all) => Math.max(.4, 1 - .2 * Math.min(W, H) / all - Math.abs(2 * v - 1)), a = at(x), b = at(y);
  return a === .5 && b === .5 ? null : { x: a, y: b, w: room(a, W), h: room(b, H) };
}
async function letters(text, name, W, H, spot) {
  const font = await loadFont(name, text), [, probe] = canvas(8, 8), tall = 116; probe.font = font; probe.textBaseline = "alphabetic";
  const short = Math.min(W, H), room = v => v === short ? v * .8 : v - short * .2, unit = short / SIZE, across = spot ? spot.w * W : room(W), upright = spot ? spot.h * H : room(H); // place() leaves the same margin on all sides
  const lines = linesFor(text, s => probe.measureText(s).width, tall, across / upright), size = lines.map(s => probe.measureText(s)), wide = Math.max(1, ...size.map(m => m.width));
  const up = m => m.actualBoundingBoxAscent, down = m => m.actualBoundingBoxDescent; // letters of one line stay clear of the next
  const at = [up(size[0])]; for (let i = 1; i < size.length; i++) at.push(at[i - 1] + Math.max(100, down(size[i - 1]) + up(size[i]) + 14));
  const high = Math.max(1, at.at(-1) + down(size.at(-1))), k = Math.min(across / wide, upright / high, 6 * unit), w = Math.ceil((wide + 160) * k), h = Math.ceil((high + 80) * k), [, g] = canvas(w, h); // room for swashes
  g.font = font.replace("100px", 100 * k + "px"); g.textAlign = "center"; g.textBaseline = "alphabetic"; g.fillStyle = "#000";
  g.direction = /^[^\p{L}]*[\p{sc=Arabic}\p{sc=Hebrew}\p{sc=Syriac}\p{sc=Thaana}\p{sc=Nko}]/u.test(text) ? "rtl" : "ltr";
  lines.forEach((s, i) => g.fillText(s, w / 2, (40 + at[i]) * k));
  return { words: g.getImageData(0, 0, w, h), swell: Math.min(9 * unit, Math.max(unit, 1.6 * k)) * FONTS[name][0] };
}
async function pixels(url, most) { // a picture's own pixels, no larger than most on its longer side
  const img = new Image();
  try { img.src = url; await img.decode(); } catch { throw new Error("Couldn’t read a connected picture. Try another one."); }
  const a = img.naturalWidth || most, b = img.naturalHeight || most, k = Math.min(1, most / Math.max(a, b)), w = Math.max(1, Math.round(a * k)), h = Math.max(1, Math.round(b * k)), [, g] = canvas(w, h);
  g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, w, h); return g.getImageData(0, 0, w, h);
}
// Runs in the worker, or in the page where a worker can't start.
export function job(S, { words, cutout, ...o }) {
  const mask = words ? S.maskFromWords(words.data, words.width, words.height) : { data: new Float32Array(o.width * o.height) };
  if (!cutout) return { data: S.draw({ ...o, mask, placed: !words }).data };
  // On black and on white: the difference says how much shows through, soft shadows included. The words of a film are in their place already.
  const plain = v => ({ width: 4, height: 4, data: new Uint8ClampedArray(64).fill(v) }), on = v => S.draw({ ...o, mask: { ...mask, data: mask.data.slice() }, placed: o.placed !== false, background: plain(v) }).data, a = on(0), b = on(255);
  for (let p = 0; p < a.length; p += 4) {
    const clear = Math.min(255, Math.max(0, ((b[p] - a[p]) + (b[p + 1] - a[p + 1]) + (b[p + 2] - a[p + 2])) / 3)), solid = 255 - clear;
    if (solid > 1) for (let c = 0; c < 3; c++) a[p + c] = a[p + c] * 255 / solid;
    a[p + 3] = solid > 1 ? solid : 0;
  }
  return { data: a };
}
// For vendor/lettering/film.mjs: words that are already in place, cut from the material with nothing behind them; and the cloth alone.
export async function cutout({ words, font, em, finish, material, color, signal, toData = u => u }) {
  const { width, height } = words, o = { width, height, seed: 1, finish, clothColor: color, words, cutout: true, fine: em / 330, swell: Math.max(.6, em / 160) * FONTS[Object.hasOwn(FONTS, font) ? font : "rounded"][0] };
  if (material) o.cloth = await pixels(await toData(material), SIZE);
  return { ...await inWorker(o, signal), width, height };
}
export async function cloth({ width, height, color, signal }) {
  return { ...await inWorker({ width, height, seed: 1, finish: "inlay", backgroundColor: color, fine: .7 }, signal), width, height };
}
function inWorker(o, signal) {
  return new Promise((yes, no) => {
    const url = URL.createObjectURL(new Blob([`const S=(${engine})(),job=${job};onmessage=e=>{try{const r=job(S,e.data);postMessage(r,r.data?[r.data.buffer]:[])}catch(x){postMessage({error:String(x.message||x)})}}`], { type: "text/javascript" }));
    let w; const end = (f, v) => { signal?.removeEventListener("abort", stop); w?.terminate(); URL.revokeObjectURL(url); f(v); };
    const stop = () => end(no, new DOMException("Stopped", "AbortError")), here = () => { try { end(yes, job(engine(), o)); } catch (e) { end(no, e); } };
    if (signal?.aborted) return stop(); signal?.addEventListener("abort", stop);
    try { w = new Worker(url); w.onmessage = e => e.data.error ? end(no, new Error(e.data.error)) : end(yes, e.data); w.onerror = e => { e.preventDefault(); here(); }; w.postMessage(o); } catch { here(); }
  });
}
// The size of a picture shaped like this one: 1024 to 2048 pixels on its longer side, and at most four times as long as it is high.
function sizeLike({ width: a, height: b }) {
  const long = Math.min(2 * SIZE, Math.max(SIZE, a, b)), short = Math.round(long * Math.max(1 / 4, Math.min(a, b) / Math.max(a, b)));
  return a < b ? [short, long] : [long, short];
}
// shape: "background" gives the picture the shape of the connected background. Otherwise it is a square of 1024 pixels.
// backing: "transparent" leaves out the ground when no background is connected: a PNG, no larger than the words and their shadow.
export async function letter({ text, font, finish, x, y, material, background, shape, color, backgroundColor, backing, signal, toData = u => u }) {
  const alike = !!background && shape === "background", cutout = !background && backing === "transparent", face = Object.hasOwn(FONTS, font) ? font : "rounded";
  linesFor(text, () => 1, 1); // says what is wrong with the words before a picture or a font is fetched
  const ground = background && await pixels(await toData(background), alike ? 2 * SIZE : SIZE), [width, height] = alike ? sizeLike(ground) : [SIZE, SIZE];
  const spot = cutout ? null : spotFor(x, y, width, height); // a cutout is no larger than its words
  const o = { spot, width, height, seed: 1, finish: /^(thread|inlay)$/.test(finish) ? finish : "patch", clothColor: color, backgroundColor, background: ground || null, ...await letters(text, face, width, height, spot) };
  o.cloth = material ? await pixels(await toData(material), SIZE) : null;
  if (cutout) Object.assign(o, { cutout, placed: false });
  const r = await inWorker(o, signal), [c, g] = canvas(width, height), all = new ImageData(r.data, width, height);
  if (!cutout) { g.putImageData(all, 0, 0); return c.toDataURL("image/jpeg", .92); }
  let x0 = width, x1 = 0, y0 = height, y1 = 0;
  for (let y = 0, p = 3; y < height; y++) for (let x = 0; x < width; x++, p += 4) if (r.data[p]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = y + 1; }
  if (x1) { c.width = x1 - x0; c.height = y1 - y0; g.putImageData(all, -x0, -y0); } // nothing to see: a font without these letters
  return c.toDataURL("image/png");
}
