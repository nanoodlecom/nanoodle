// Stitch: words, a link's QR code or a logo, sewn (or inlaid) in one cloth on top of another. No imports.
//   sew({ shape, text, cloth, background, clothColor, backgroundColor, finish }) -> a picture's data URL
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
  const { rnd, s, code, calm, tone } = o, W = ceil(w / 2), H = ceil(h / 2), n = W * H; let area = 0, rim = 0;
  for (let p = 0; p < w * h; p++) if (D[p] > 0) { area++; if (D[p] < 1) rim++; }
  const tw = max(2, clamp(area / (rim || 1) * .38, 2.9 * s, 4.8 * s)), pitch = tw * .86, satin = 9 * tw; // finer thread for finer shapes
  shade(img, D, w, h, [[1.2 * s, 1.8 * s, 2.5 * s, .5 * calm], [4 * s, 6 * s, 7 * s, .26 * calm]]);
  const d = new Float32Array(n); // distance to the edge on a half-size grid, still counted in full pixels
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d[y * W + x] = D[min(h - 1, y * 2) * w + min(w - 1, x * 2)];
  const dAt = reader(D, w, h);
  // Which stitch goes where: 1 satin (edge to edge), 2 fill (rows, in the wide parts), 3 a single line of back stitches (hairlines).
  const kind = new Uint8Array(n), wide = satin / 2, border = min(wide * .55, 3.4 * tw), thin = .95 * tw, inside = p => d[p] > 0;
  const { id, size } = pieces(p => d[p] > wide, W, H), toCore = near(p => id[p] && size[id[p]] > (wide * .35) ** 2, W, H), body = pieces(p => d[p] > thin, W, H), toBody = near(p => body.id[p] && body.size[body.id[p]] > thin * thin * .25, W, H);
  for (let p = 0; p < n; p++) if (inside(p)) kind[p] = code ? 2 : toBody[p] * 2 > 3.2 * thin ? 3 : toCore[p] * 2 < wide - border ? 2 : 1;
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
    const m = 1 / (all[p] + 1e-6), facing = max(0, 1 - 1.6 * hypot(gx[p], gy[p]) * m) ** 2, same = min(1, hypot(c1[p], s1[p]) * m) ** 6, one = toCore[p] * 2 < wide + 2 * tw && d[p] < border * 1.2, t = one ? .6 : facing * same + 2e-5;
    c1[p] = (one ? c0[p] : c1[p] * m) * t; s1[p] = (one ? s0[p] : s1[p] * m) * t;
  } else c1[p] = s1[p] = 0;
  const c2 = new Float32Array(n), s2 = new Float32Array(n), lean = PI * .55;
  for (let r = max(1, tw * .35), k = 1; r < wide * 1.1; r *= 1.9, k *= .22) { boxes(c1, W, H, r, 2); boxes(s1, W, H, r, 2); for (let p = 0; p < n; p++) { c2[p] += c1[p] * k; s2[p] += s1[p] * k; } }
  for (let p = 0; p < n; p++) { c2[p] += cos(2 * lean) * 1e-5; s2[p] += sin(2 * lean) * 1e-5; const m = 1 / hypot(c2[p], s2[p]); c2[p] *= m; s2[p] *= m; }
  const C = reader(c2, W, H), S = reader(s2, W, H), kindAt = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? 0 : kind[min(H - 1, y / 2 + .25 | 0) * W + min(W - 1, x / 2 + .25 | 0)];
  const fillAngle = (code ? 90 : 38) * PI / 180, slant = PI / 6;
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
  if (code) layer(2, (x, y) => dAt(x, y) > -.1);
  else { if (kind.includes(2)) layer(2, (x, y) => fillIn(x / 2, y / 2) * 2 < wide - border + lap); if (kind.includes(1)) layer(1, (x, y) => kindAt(x, y) === 1 && dAt(x, y) > 0); }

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
  const { rnd, s, code, calm, tone } = o, n = w * h, Z = new Float32Array(n), dent = new Float32Array(n), dashes = [];
  // Stitches light enough to see on dark cloth, dark enough on light cloth, always in the cloth's own hue.
  const sewing = lum(...tone) < 135 ? tone.map((v, c) => v * .3 + [240, 226, 198][c] * .7) : tone.map((v, c) => v * .84 + [110, 74, 50][c] * .1), under = tone.map(v => v * .66);
  if (code) { // QR: small stitches just inside the edges, away from the middle of every square, where scanners look
    const { size, modules, cell, x: ox, y: oy } = code, on = (i, j) => i >= 0 && j >= 0 && i < size && j < size && modules[j * size + i];
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) if (on(i, j)) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!on(i + a, j + b)) {
      const q = () => (rnd() - .5) * cell * .07, cx = ox + (i + .5) * cell + (b ? q() : 0), cy = oy + (j + .5) * cell + (a ? q() : 0), r = clamp(cell * .055, .9, 2.4 * s); dashes.push([cx + a * cell * .43, cy + b * cell * .43, cx + a * cell * .2 + (b ? q() : 0), cy + b * cell * .2 + (a ? q() : 0), r]);
    }
  } else {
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
  }
  for (const [x0, y0, x1, y1, r] of dashes) { // each stitch pulls the cloth down, most at its two holes
    const l = ceil(hypot(x1 - x0, y1 - y0)); for (let i = 0; i <= l; i++) { const x = round(x0 + (x1 - x0) * i / l), y = round(y0 + (y1 - y0) * i / l); if (x >= 0 && y >= 0 && x < w && y < h) dent[y * w + x] += r * (i < r * 1.5 || i > l - r * 1.5 ? 2.4 : 1); }
  }
  boxes(dent, w, h, 2.2 * s, 2);
  const wave = new Float32Array(n); for (let p = 0; p < n; p++) wave[p] = rnd() - .5; boxes(wave, w, h, 16 * s, 2);
  for (let p = 0; p < n; p++) { const t = clamp(D[p] / (6 * s)); Z[p] = 3.4 * s * sqrt(1 - (1 - t) ** 2) - (dent[p] * 3.4 * s - wave[p] * 60 * s * s) * t; }
  shade(img, D, w, h, [[1.5 * s, 2.2 * s, 2.5 * s, .55 * calm], code ? [3 * s, 4 * s, 4 * s, .2] : [6 * s, 9 * s, 10 * s, .4]]);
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
function inlay(img, cloth, D, w, h, { s, code }) {
  const wide = 1.5 * s, dark = code ? .3 : .55;
  for (let y = 1, p; y < h - 1; y++) for (let x = 1; x < w - 1; x++) if (D[p = y * w + x] > -wide * 2.5) {
    const a = clamp(D[p] + .5), seam = clamp(1.25 - abs(D[p]) / wide), side = (D[p + 1] - D[p - 1]) * LIGHT[0] + (D[p + w] - D[p - w]) * LIGHT[1];
    const light = 1 - dark * seam + (D[p] < 0 ? .16 * clamp(side) * clamp(1 - abs(D[p] + 1.4 * wide) / wide) : 0);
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
function place(mask, a, b, w, h, margin) { // the shape, trimmed, as large as fits inside the margin, in the middle
  let x0 = a, x1 = -1, y0 = b, y1 = -1, top = 0; for (let p = 0; p < a * b; p++) if (mask[p] > top) top = mask[p]; const one = top > 1 ? 255 : 1, out = new Float32Array(w * h);
  for (let y = 0; y < b; y++) for (let x = 0; x < a; x++) if (mask[y * a + x] > one * .3) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  if (x1 < 0) return out;
  const m = margin * min(w, h), k = min((w - 2 * m) / (x1 - x0 + 1), (h - 2 * m) / (y1 - y0 + 1)), f = max(1, round(1 / k)), A = ceil((x1 - x0 + 1) / f) + 2, B = ceil((y1 - y0 + 1) / f) + 2, small = new Float32Array(A * B), q = k * f, hard = max(1.1, q * .9) ; // shrink by whole steps, then place smoothly
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) small[(((y - y0) / f | 0) + 1) * A + ((x - x0) / f | 0) + 1] += mask[y * a + x] / one / f / f;
  const at = reader(small, A, B), ox = (w - (x1 - x0 + 1) * k) / 2, oy = (h - (y1 - y0 + 1) * k) / 2;
  for (let y = 0; y < h; y++) { const v = (y + .5 - oy) / q + .5; if (v < 0 || v > B - 1) continue; for (let x = max(0, floor(ox - q)); x < min(w, w - ox + q + 1); x++) out[y * w + x] = clamp((at((x + .5 - ox) / q + .5, v) - .5) * hard + .5); }
  return out;
}

function draw(options) {
  const { width: w = 1024, height: h = 1024, seed = 1, finish = "patch" } = options;
  if (!FINISHES.includes(finish)) throw new RangeError(`Unknown finish: ${finish}`);
  if (!(w >= 64 && h >= 64 && w <= MAX_SIDE && h <= MAX_SIDE)) throw new RangeError(`Sides must be 64 to ${MAX_SIDE} pixels.`);
  const s = min(w, h) / 1024, rnd = random(seed), n = w * h;
  let code = null, mask;
  if (options.qr) { code = typeof options.qr === "string" ? qr(options.qr) : options.qr; code = qrLayout(code, w, h); mask = qrMask(code, w, h); }
  else if (options.mask) mask = place(options.mask.data, options.mask.width, options.mask.height, w, h, .1);
  else throw new RangeError("Give a mask or a qr.");
  const make = (pic, color, plain, salt) => pic ? lay(pic, w, h, (rnd() * pic.width | 0), (rnd() * pic.height | 0)) : felt(parseColor(color, plain), w, h, seed * 7 + salt, s);
  let cloth = make(options.cloth, options.clothColor, "efe6d2", 1), back = make(options.background, options.backgroundColor, "27456b", 2), swapped = false;
  const mean = a => { const m = [0, 0, 0]; for (let p = 0; p < a.length; p += 12) for (let c = 0; c < 3; c++) m[c] += a[p + c]; return m.map(v => v / (a.length / 12)); };
  let mc = mean(cloth); const mb = mean(back);
  if (code && lum(...mc) > lum(...mb)) { [cloth, back] = [back, cloth]; mc = mb; swapped = true; } // scanners want dark squares on a light ground
  const D = edgeDistance(mask, w, h), swell = options.swell || 0, img = back, o = { rnd, s, code, tone: mc, calm: code ? .6 : 1 }; // calm: weaker shadows around a code
  if (swell) for (let p = 0; p < n; p++) D[p] += swell; // heavier, with rounder corners
  if (finish === "thread") embroider(img, cloth, D, w, h, o); else if (finish === "patch") patch(img, cloth, D, w, h, o); else inlay(img, cloth, D, w, h, o);
  const data = new Uint8ClampedArray(n * 4).fill(255); for (let p = 0; p < n; p++) for (let c = 0; c < 3; c++) data[p * 4 + c] = img[p * 3 + c];
  const result = { data, width: w, height: h };
  if (code) {
    result.qr = { ...qrCheck(data, w, h, code, true), layout: code, swapped };
  }
  return result;
}

// ---------------------------------------------------------------- a logo becomes a shape
// Words drawn in black on nothing. An emoji among them keeps its face: what differs much from its main colour is cut out.
function maskFromWords(d, w, h) {
  const n = w * h, mask = new Float32Array(n); for (let p = 0; p < n; p++) mask[p] = d[p * 4 + 3] / 255;
  const { id, size } = pieces(p => mask[p] > .5, w, h), tones = size.map(() => new Map()), main = [];
  for (let p = 0, q = 0; p < n; p++, q += 4) if (id[p] && max(d[q], d[q + 1], d[q + 2]) > 90) { const t = tones[id[p]], k = (d[q] >> 5) * 64 + (d[q + 1] >> 5) * 8 + (d[q + 2] >> 5); t.set(k, (t.get(k) || 0) + 1); }
  tones.forEach((t, i) => { let c = 0, top = 0, best = 0; for (const [k, v] of t) { c += v; if (v > top) { top = v; best = k; } } if (c > size[i] * .3) main[i] = [best >> 6, best >> 3 & 7, best & 7].map(v => v * 32 + 16); });
  if (main.some(Boolean)) for (let p = 0, q = 0; p < n; p++, q += 4) { const c = main[id[p]]; if (c && hypot(d[q] - c[0], d[q + 1] - c[1], d[q + 2] - c[2]) > 150) mask[p] = 0; }
  return { data: mask, width: w, height: h };
}
// Uses see-through parts if there are any, else a plain background. Says so when it cannot tell shape from background.
function maskFromPicture(d, w, h) {
  const n = w * h, mask = new Float32Array(n), t = max(1, round(min(w, h) * .012)), rim = []; let see = p => d[p * 4 + 3] >= 128, solid = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
  for (let p = 0; p < n; p++) if (see(p)) { const x = p % w, y = p / w | 0; solid++; x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y); }
  const done = (how, more) => { let sum = 0; for (let p = 0; p < n; p++) sum += mask[p]; const part = sum / n; return part < .002 ? { ok: false, why: "empty", how } : part > .985 ? { ok: false, why: "full", how } : { ok: true, mask: { data: mask, width: w, height: h }, how, part, ...more }; };
  const clear = solid < n * .99, whole = () => { for (let p = 0; p < n; p++) mask[p] = d[p * 4 + 3] / 255; return done("transparent"); };
  if (clear && solid < (x1 - x0 + 1) * (y1 - y0 + 1) * .72) return whole(); // else a full tile, such as an app icon: look for a figure on it
  // A tile's most common colour, away from its border, is the background. For other pictures it is the rim's, if most of the rim agrees.
  if (clear) { const out = near(p => !see(p) || p < w || p >= n - w || p % w === 0 || p % w === w - 1, w, h), into = min(x1 - x0, y1 - y0) * .04; see = p => out[p] > into; for (let p = 0; p < n; p += 3) if (see(p)) rim.push(p * 4); }
  else for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < t || y < t || x >= w - t || y >= h - t) rim.push((y * w + x) * 4);
  if (!rim.length) return { ok: false, why: "empty" };
  const bg = [0, 1, 2].map(c => { const v = rim.map(p => d[p + c]).sort((a, b) => a - b); return v[v.length >> 1]; }), off = p => hypot((d[p] - bg[0]) * .9, (d[p + 1] - bg[1]) * 1.2, (d[p + 2] - bg[2]) * .8);
  const agree = rim.filter(p => off(p) < 26).length / rim.length; if (agree < (clear ? .5 : .8)) return clear ? whole() : { ok: false, why: "photo", agree };
  const ink = []; for (let p = 0; p < n; p += max(1, n / 40000 | 0)) if (see(p)) { const v = off(p * 4); if (v > 40) ink.push(v); }
  if (!ink.length) return clear ? whole() : { ok: false, why: "empty" };
  ink.sort((a, b) => a - b); const edge = min(ink[ink.length >> 1] * .5, 70), soft = edge * .45; let unsure = 0, sum = 0;
  for (let p = 0; p < n; p++) if (see(p)) { const v = mask[p] = clamp((off(p * 4) - edge + soft) / (2 * soft)); sum += v; if (v > .1 && v < .9) unsure++; }
  if (clear) return sum > solid * .04 && sum < solid * .6 && unsure < solid * .1 ? done("tile", { background: bg }) : whole();
  // A photo leaves many half-way pixels and specks; a logo or drawing has them only along its edges.
  const specks = pieces(p => mask[p] > .5, w, h).size.filter(v => v && v < n * 5e-5).length;
  return unsure > n * .12 || specks > 400 ? { ok: false, why: "photo", agree } : done("background", { background: bg });
}

// ---------------------------------------------------------------- QR codes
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
const LEVELS = {
  M: [0, "0a101a1218101216161a1e161618181c1c1a1a1a", "01010102020404040505050809090a0a0b0d0e10"],
  Q: [3, "0d1612 1a1812161418 1c1a18141e181c1c1a1e".replace(/ /g, ""), "0101020204040606080808 0a0c100c1110121514".replace(/ /g, "")],
  H: [2, "111c1610161c1a1a181c181c161818 1e1c1c1a1c".replace(/ /g, ""), "0101020404040506080 80b0b101012101315 1919".replace(/ /g, "")],
};
const byteAt = (hex, i) => parseInt(hex.substr(i * 2 - 2, 2), 16);
const aligns = v => { if (v < 2) return []; const k = floor(v / 7) + 2, step = ceil((v * 4 + 4) / (k * 2 - 2)) * 2, r = [6]; for (let q = v * 4 + 10; r.length < k; q -= step) r.splice(1, 0, q); return r; };
function codewords(v) { let r = (16 * v + 128) * v + 64; if (v > 1) { const k = floor(v / 7) + 2; r -= (25 * k - 10) * k - 55; if (v > 6) r -= 36; } return r >> 3; }

function qr(text) {
  const bytes = [...new TextEncoder().encode(text)], room = (v, l) => codewords(v) - byteAt(LEVELS[l][1], v) * byteAt(LEVELS[l][2], v), need = v => (bytes.length + (v < 10 ? 2 : 3)); // 4 + 8 or 16 + data bits, rounded up to bytes
  let v = 1; while (v <= 20 && need(v) > room(v, "M")) v++; if (v > 20 || !bytes.length) throw new RangeError(bytes.length ? "This link is too long for a QR code. Use a shorter one." : "Nothing to put in the code.");
  if (v < 3 && need(3) <= room(3, "Q")) v = 3; // short links: spend a little size on a code that repairs itself better
  const level = need(v) <= room(v, "H") ? "H" : need(v) <= room(v, "Q") ? "Q" : "M", bits = [], put = (x, k) => { while (k--) bits.push(x >>> k & 1); }, total = room(v, level);
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16); bytes.forEach(b => put(b, 8)); put(0, min(4, total * 8 - bits.length)); while (bits.length % 8) bits.push(0);
  const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(""), 2)); for (let b = 0xec; data.length < total; b ^= 0xfd) data.push(b);
  const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = z << 1 ^ (z >>> 7) * 0x11d; z ^= (y >>> i & 1) * x; } return z; };
  const ec = byteAt(LEVELS[level][1], v), blocks = byteAt(LEVELS[level][2], v), div = Array(ec).fill(0); div[ec - 1] = 1;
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
function qrLayout(code, w, h) { const cell = floor(min(w, h) / (code.size + 8)); if (cell < 8) throw new RangeError("The picture is too small for this link. Use a shorter link or a larger picture."); return { ...code, cell, x: (w - cell * code.size) >> 1, y: (h - cell * code.size) >> 1 }; } // at least four squares of quiet ground all round
function qrMask({ size, modules, cell, x, y }, w, h) { const m = new Float32Array(w * h); for (let j = 0; j < size * cell; j++) for (let i = 0; i < size * cell; i++) if (modules[(j / cell | 0) * size + (i / cell | 0)]) m[(y + j) * w + x + i] = 1; return m; }

// Reads the middle of every square. With fix, first does two small things that real scanners need: moves the dark and the
// light tone apart if they are too close, and softens specks that stray far from their own tone (veins, holes, glints).
function qrCheck(d, w, h, { size, modules, cell, x: ox, y: oy }, fix = false) {
  const N = size + 4, light = new Float32Array(N * N), map = new Uint8Array(w * h), L = p => .299 * d[p] + .587 * d[p + 1] + .114 * d[p + 2];
  for (let y = 0; y < size * cell; y++) for (let x = 0; x < size * cell; x++) map[(y + oy) * w + x + ox] = modules[(y / cell | 0) * size + (x / cell | 0)];
  const isDark = (i, j) => i > 1 && j > 1 && i < N - 2 && j < N - 2 && modules[(j - 2) * size + i - 2] === 1, a = ceil(cell * .22), b = cell - a;
  const measure = () => {
    const tones = [[], []];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let s = 0; const X = ox + (i - 2) * cell, Y = oy + (j - 2) * cell; for (let y = Y + a; y < Y + b; y++) for (let x = X + a; x < X + b; x++) s += L((y * w + x) * 4); tones[isDark(i, j) ? 0 : 1].push(light[j * N + i] = s / (b - a) ** 2); }
    return tones.map(t => t.sort((p, q) => p - q)[t.length >> 1]);
  };
  let [lo, hi] = measure();
  if (fix) {
    const LO = min(lo, 24), HI = max(hi, 235), far = 22, calm = 9, soft = boxes(Float32Array.from(map), w, h, max(1, cell * .09), 2);
    for (let p = 0, q = 0; p < w * h; p++, q += 4) {
      const v = L(q), dark = map[p], from = dark ? lo : hi, off = v - from, m = abs(off), t = m < calm ? m : calm + (far - calm) * Math.tanh((m - calm) / (far - calm));
      const inner = clamp((abs(soft[p] * 2 - 1) - .3) * 1.6), to = clamp((dark ? LO : HI) + (off < 0 ? -1 : 1) * (t * inner + m * (1 - inner)), 0, 255); // edges, and the stitches over them, stay as drawn
      const a = d[q] - v, b = d[q + 1] - v, c = d[q + 2] - v, k = min(1, (255 - to) / max(a, b, c, .1), to / -min(a, b, c, -.1)); // new tone, same hue
      d[q] = to + a * k; d[q + 1] = to + b * k; d[q + 2] = to + c * k;
    }
    [lo, hi] = measure();
  }
  const wrong = [], mid = (lo + hi) / 2, m = (hi - lo) * .2; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const v = light[j * N + i]; if (isDark(i, j) ? v > mid - m : v < mid + m) wrong.push([i - 2, j - 2]); }
  return { ok: !wrong.length && hi - lo >= 90, wrong, contrast: hi - lo, dark: lo, light: hi };
}

return { draw, maskFromPicture, maskFromWords, qr, qrLayout, qrCheck, FINISHES };
}

// ---------------------------------------------------------------- what to sew
// A web address, or null when the text is something to spell out. "St.Ives" and "me@home.com" are lettering.
const ENDINGS = new Set("com org net edu gov info biz io ai app dev co me tv gg xyz shop store site online cafe page link bio art studio agency cloud tech club uk us ca au nz ie de fr es pt it nl be ch at dk se no fi pl cz gr eu jp kr cn in br mx ar cl za".split(" "));
export function linkIn(text) {
  const s = String(text ?? "").trim();
  if (/^https?:\/\/[^\s/?#]+\S*$/i.test(s)) { try { new URL(s); return s; } catch { return null; } }
  const m = /^((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+([a-z]{2,}))(?::\d+)?([/?#]\S*)?$/i.exec(s);
  return m && !/[a-z]\.[A-Z][a-z]/.test(m[1]) && (ENDINGS.has(m[2].toLowerCase()) || /^www\./i.test(s) || (m[3] && m[1] === m[1].toLowerCase())) ? "https://" + s : null;
}
// Lines for the lettering: the writer's own if there are any, else whichever split fills the square best.
// wide(line) is a line's width and tall a line's height, in the same unit.
export function linesFor(text, wide, tall) {
  const own = String(text ?? "").normalize("NFC").replace(/[\p{Cc}\u2028\u2029]/gu, c => /[\n\u2028\u2029]/.test(c) ? "\n" : " ").split("\n").map(s => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  const letters = own.join("").length;
  if (!letters) throw new Error("Type some words or a link, or connect a picture for the shape.");
  if (letters > 120 || own.length > 6) throw new Error("That’s too much to sew. Use up to 120 letters on at most 6 lines.");
  if (own.length > 1) return own;
  const spaced = own[0].includes(" "), parts = spaced ? own[0].split(" ") : typeof Intl !== "undefined" && Intl.Segmenter && /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}]/u.test(own[0]) ? Array.from(new Intl.Segmenter(undefined, { granularity: "word" }).segment(own[0]), s => s.segment) : own;
  const join = (a, b) => parts.slice(a, b).join(spaced ? " " : ""), n = parts.length, w = parts.map((_, a) => parts.map((_, b) => b < a ? 0 : wide(join(a, b + 1))));
  let best = null, cost = w[0].slice(), cuts = parts.map(() => [0]); // cost[e]: the widest line when the parts up to e are on this many lines
  for (let k = 1; k <= Math.min(6, n); k++) {
    const side = Math.max(cost[n - 1], k * tall); if (!best || side < best.side * .97) best = { side, cuts: cuts[n - 1] };
    const next = cost.map(() => Infinity), then = cuts.slice();
    for (let e = k; e < n; e++) for (let s = k; s <= e; s++) { const v = Math.max(cost[s - 1], w[s][e]); if (v < next[e]) { next[e] = v; then[e] = [...cuts[s - 1], s]; } }
    cost = next; cuts = then;
  }
  return best.cuts.map((a, i) => join(a, best.cuts[i + 1] ?? n));
}

// ---------------------------------------------------------------- in a page
const ROUND = '800 100px ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", "Segoe UI", system-ui, "Noto Sans", sans-serif';
const canvas = (w, h) => { const c = Object.assign(document.createElement("canvas"), { width: w, height: h }); return [c, c.getContext("2d", { willReadFrequently: true })]; };
function letters(text) {
  const [, probe] = canvas(8, 8), tall = 116; probe.font = ROUND;
  const lines = linesFor(text, s => probe.measureText(s).width, tall), wide = Math.max(1, ...lines.map(s => probe.measureText(s).width));
  const k = Math.min(SIZE * .8 / wide, SIZE * .8 / (lines.length * tall), 6), w = Math.ceil((wide + 120) * k), h = Math.ceil((lines.length * tall + 80) * k), [, g] = canvas(w, h); // room for swashes and accents
  g.font = ROUND.replace("100px", 100 * k + "px"); g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#000";
  g.direction = /^[^\p{L}]*[\p{sc=Arabic}\p{sc=Hebrew}\p{sc=Syriac}\p{sc=Thaana}\p{sc=Nko}]/u.test(text) ? "rtl" : "ltr";
  lines.forEach((s, i) => g.fillText(s, w / 2, (40 + tall * (i + .5)) * k));
  return { words: g.getImageData(0, 0, w, h), swell: Math.min(9, Math.max(1, 1.6 * k)) };
}
async function pixels(url, most, what) { // a picture's own pixels, no larger than most on its longer side
  const img = new Image();
  try { img.src = url; await img.decode(); } catch { throw new Error(what === "shape" ? "Couldn’t read the picture for the shape." : "Couldn’t read the picture for the cloth."); }
  const a = img.naturalWidth || most, b = img.naturalHeight || most, k = Math.min(1, most / Math.max(a, b)), w = Math.max(1, Math.round(a * k)), h = Math.max(1, Math.round(b * k)), [, g] = canvas(w, h);
  g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, w, h); return g.getImageData(0, 0, w, h);
}
const WHY = {
  photo: "Couldn’t tell the shape from its background. Use a logo or drawing on a plain or see-through background.",
  empty: "The picture for the shape looks empty. Use a logo or drawing that stands out from its background.",
  full: "The picture for the shape has no background to cut away. Use a logo or drawing on a plain or see-through background.",
};
// Runs in the worker, or in the page where a worker can't start.
export function job(S, { shape, words, ...o }) {
  if (shape) { const m = S.maskFromPicture(shape.data, shape.width, shape.height); if (!m.ok) return { why: m.why }; o.mask = m.mask; }
  else if (words) o.mask = S.maskFromWords(words.data, words.width, words.height);
  const { data, qr } = S.draw(o); return { data, unread: !!qr && !qr.ok };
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
export async function sew({ shape, text, cloth, background, clothColor, backgroundColor, finish, signal, toData = u => u }) {
  const o = { width: SIZE, height: SIZE, seed: 1, finish: /^(thread|inlay)$/.test(finish) ? finish : "patch", clothColor, backgroundColor }, link = !shape && linkIn(text);
  if (shape) o.shape = await pixels(await toData(shape), SIZE, "shape"); else if (link) o.qr = link; else Object.assign(o, letters(text));
  [o.cloth, o.background] = await Promise.all([cloth, background].map(async u => u ? pixels(await toData(u), SIZE) : null));
  const r = await inWorker(o, signal);
  if (r.why) throw new Error(WHY[r.why]);
  if (r.unread) throw new Error("This QR code would not scan with these cloths. Choose plainer ones.");
  const [c, g] = canvas(SIZE, SIZE); g.putImageData(new ImageData(r.data, SIZE, SIZE), 0, 0); return c.toDataURL("image/jpeg", .92);
}
