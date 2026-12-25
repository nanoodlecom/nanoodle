// Letters as maps, at any fineness. Letters come
// from a list of typefaces, and a glyph that has colours of its own (an emoji) keeps them.
const { min, max, abs, sqrt, floor, round, ceil, hypot } = Math;
const unit = (x) => min(1, max(0, x));
const surface = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
// ---------------------------------------------------------------- letters as maps
// Every texel of a letter knows how far the edge is, where it lies across the stroke and how far along it is. The middle
// line of the strokes is found at 72 texels per em, as the styles were tuned for, and then smoothed; distances are
// measured from it, and from the real outline, at any fineness.
const BONE = 72, PAD = 30 / 72, TOP = 1.18, TALL = 1.75, FAR = 1e9, METRIC = 288;
let pen;
function pencil(w, h) {
  pen ??= surface(8, 8).getContext("2d", { willReadFrequently: true });
  if (pen.canvas.width < w || pen.canvas.height < h) { pen.canvas.width = max(w, pen.canvas.width); pen.canvas.height = max(h, pen.canvas.height); }
  pen.textBaseline = "alphabetic"; pen.textAlign = "left"; pen.fillStyle = "#fff"; if ("textRendering" in pen) pen.textRendering = "geometricPrecision"; if ("fontKerning" in pen) pen.fontKerning = "normal";
  return pen;
}
// A list may start with a weight: 800 when it does not.
export const fontOf = (family, px) => /^\d+ /.test(family) ? family.replace(' ', ` ${px}px `) : `800 ${px}px ${family}`;
function reach(text, family, width) { // some letters swing out past their own width: how far to the left, and the whole width
  const c = pencil(8, 8); c.font = fontOf(family, METRIC); const m = c.measureText(text), out = max(0, m.actualBoundingBoxLeft / METRIC); return [out, max(width, m.actualBoundingBoxRight / METRIC) + out];
}
function raster(text, family, width, res) {
  const [out, wide] = reach(text, family, width), pad = round((PAD + out) * res), w = ceil(wide * res) + 2 * round(PAD * res), h = ceil(TALL * res) + 2 * round(PAD * res), down = round(PAD * res) + round(TOP * res), c = pencil(w, h);
  c.clearRect(0, 0, w, h); c.font = fontOf(family, res); c.direction = rightward(text) ? 'rtl' : 'ltr'; c.fillText(text, pad, down); c.direction = 'ltr';
  const rgba = c.getImageData(0, 0, w, h).data, a = new Float32Array(w * h);
  let own = 0; // texels that are not white: the glyph brings its own colours
  for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) { const o = 4 * i, v = rgba[o + 3]; a[i] = v / 255; if (v > 200 && min(rgba[o], rgba[o + 1], rgba[o + 2]) < 215) own++; }
  return { a, w, h, pad, down, rgba: own > 12 ? rgba : null };
}
// For every texel the nearest seed (Felzenszwalb and Huttenlocher). cost: squared distance to start from.
function nearest(cost, w, h) {
  const n = max(w, h), v = new Int32Array(n), z = new Float64Array(n), f = new Float64Array(n), s = new Int32Array(n), near = new Int32Array(w * h), out = new Float32Array(w * h);
  const line = (from, length, start, step, first) => {
    let k = -1;
    for (let q = 0, at = start; q < length; q++, at += step) {
      const c = f[q] = from[at]; s[q] = first ? at : near[at]; if (c >= FAR) continue;
      const lift = c + q * q; let x = -1e12;
      while (k >= 0) { const p = v[k]; x = (lift - f[p] - p * p) / (2 * (q - p)); if (x > z[k]) break; k--; }
      if (k < 0) x = -1e12; k++; v[k] = q; z[k] = x;
    }
    for (let q = 0, i = 0, at = start; q < length; q++, at += step) {
      if (k < 0) { out[at] = FAR; if (first) near[at] = -1; continue; }
      while (i < k && z[i + 1] < q) i++;
      const p = v[i]; out[at] = (q - p) * (q - p) + f[p]; near[at] = s[p];
    }
  };
  for (let x = 0; x < w; x++) line(cost, h, x, w, true);
  for (let y = 0; y < h; y++) line(out, w, y * w, 1, false);
  return { near, out };
}
// Signed distance to the outline in texels, + inside, measured to the straight piece of edge inside each grey texel.
function edges({ a, w, h }) {
  const seeds = new Float32Array(w * h).fill(FAR), gx = new Float32Array(w * h), gy = new Float32Array(w * h), off = new Float32Array(w * h), r2 = Math.SQRT2; let any = false;
  for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
    const v = a[i]; if (v <= 0) continue; any ||= v > .5;
    if (v >= 1 && a[i - 1] > 0 && a[i + 1] > 0 && a[i - w] > 0 && a[i + w] > 0) continue;
    let dx = a[i + 1 - w] + r2 * a[i + 1] + a[i + 1 + w] - a[i - 1 - w] - r2 * a[i - 1] - a[i - 1 + w], dy = a[i + w - 1] + r2 * a[i + w] + a[i + w + 1] - a[i - w - 1] - r2 * a[i - w] - a[i - w + 1];
    const l = hypot(dx, dy); if (l < 1e-3) { dx = 1; dy = 0; } else { dx /= l; dy /= l; }
    // How far the edge is from the middle of a texel it covers this much of, at this slope (Gustavson).
    let p = abs(dx), q = abs(dy); if (p < q) [p, q] = [q, p]; const e = .5 * q / p, u = v < e ? .5 * (p + q) - sqrt(2 * p * q * v) : v < 1 - e ? (.5 - v) * p : sqrt(2 * p * q * (1 - v)) - .5 * (p + q);
    gx[i] = dx; gy[i] = dy; off[i] = u; seeds[i] = 0;
  }
  if (!any) return null;
  const { near } = nearest(seeds, w, h), d = new Float32Array(w * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const j = near[i], jx = j % w, jy = (j - jx) / w; let best = FAR;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
      const k = j + v * w + u; if (k < 0 || k >= seeds.length || seeds[k]) continue;
      const dx = x - jx - u - gx[k] * off[k], dy = y - jy - v - gy[k] * off[k], t = max(0, abs(dx * gy[k] - dy * gx[k]) - .6), p = dx * gx[k] + dy * gy[k], l = sqrt(p * p + t * t);
      if (l < best) { best = l; if (k === i) d[i] = p; }
    }
    if (seeds[i]) d[i] = a[i] > .5 ? best : -best; else d[i] = d[i] < 0 || (d[i] === 0 && a[i] < .5) ? -best : best;
  }
  return d;
}
function thin(ink, w) { // Zhang and Suen
  const on = Uint8Array.from(ink), around = [-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1], p = new Uint8Array(8); let live = [];
  for (let i = 0; i < on.length; i++) if (on[i]) live.push(i);
  for (let changed = true; changed;) {
    changed = false;
    for (let turn = 0; turn < 2; turn++) {
      const drop = [];
      for (const i of live) {
        let sum = 0, rise = 0;
        for (let j = 0; j < 8; j++) sum += p[j] = on[i + around[j]];
        if (sum < 2 || sum > 6) continue;
        for (let j = 0; j < 8; j++) rise += !p[j] && p[(j + 1) & 7];
        if (rise !== 1 || (turn ? p[0] && p[6] && (p[2] || p[4]) : p[2] && p[4] && (p[0] || p[6]))) continue;
        drop.push(i);
      }
      for (const i of drop) on[i] = 0;
      if (drop.length) { changed = true; live = live.filter(i => on[i]); }
    }
  }
  return live;
}
function mend(ink, bones, depth, w) { // a full stop keeps at least its deepest texel
  const bone = new Uint8Array(ink.length), seen = new Uint8Array(ink.length), kept = []; for (const i of bones) bone[i] = 1;
  for (let i = 0; i < ink.length; i++) {
    if (!ink[i] || seen[i]) continue;
    const piece = [i], found = []; let deepest = i; seen[i] = 1;
    for (let q = 0; q < piece.length; q++) {
      const at = piece[q]; if (bone[at]) found.push(at); if (depth[at] > depth[deepest]) deepest = at;
      for (let y = -w; y <= w; y += w) for (let x = -1; x <= 1; x++) { const j = at + y + x; if (ink[j] && !seen[j]) { seen[j] = 1; piece.push(j); } }
    }
    if (found.length > 3) kept.push(...found); else kept.push(deepest);
  }
  return kept;
}
function walk(bones, w) { // how far a pen has come at every texel of the middle line
  const along = new Map(bones.map(i => [i, -1])), d = Math.SQRT2, steps = [[1, 1], [-1, 1], [w, 1], [-w, 1], [w + 1, d], [w - 1, d], [-w + 1, d], [-w - 1, d]];
  const key = i => i % w + .45 * floor(i / w); let total = 0;
  for (const start of bones.slice().sort((a, b) => key(a) - key(b))) {
    if (along.get(start) >= 0) continue;
    let front = [start], far = total; along.set(start, total);
    while (front.length) {
      const next = [];
      for (const i of front) { const s = along.get(i); for (const [o, l] of steps) { const old = along.get(i + o); if (old === undefined || (old >= 0 && old <= s + l)) continue; along.set(i + o, s + l); far = max(far, s + l); next.push(i + o); } }
      front = next;
    }
    total = far;
  }
  return { along, total };
}
function middle(text, family, width) {
  const mask = raster(text, family, width, BONE), { a, w, h, pad, down } = mask, d = edges(mask); if (!d) return null;
  const ink = Uint8Array.from(a, v => v > .5), bones = mend(ink, thin(ink, w), d, w), { along, total } = walk(bones, w), index = new Int32Array(w * h).fill(-1), list = [];
  bones.forEach((i, k) => { index[i] = k; });
  for (const i of bones) { // a straight line through a short run of the pen: where it was and which way it went
    const t0 = along.get(i); let n = 0, st = 0, sx = 0, sy = 0, tt = 0, tx = 0, ty = 0, dx = 0, dy = 0;
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
      const j = index[i + y * w + x]; if (j === undefined || j < 0) continue; const t = along.get(bones[j]) - t0; if (abs(t) > 7) continue;
      dx += x * t; dy += y * t; if (abs(t) > 4.5) continue;
      n++; st += t; sx += x; sy += y; tt += t * t; tx += t * x; ty += t * y;
    }
    const l = hypot(dx, dy) || 1, v = n * tt - st * st; let x = 0, y = 0;
    if (n > 2 && v > 1e-6) { x = (sx - st * (n * tx - st * sx) / v) / n; y = (sy - st * (n * ty - st * sy) / v) / n; const far = max(1, hypot(x, y) / .8); x /= far; y /= far; }
    list.push({ x: (i % w + x + .5 - pad) / BONE, y: (floor(i / w) + y + .5 - down) / BONE, s: t0 / BONE, gx: dx / l, gy: dy / l });
  }
  const pairs = [];
  for (const [k, i] of bones.entries()) { let alone = true; for (const o of [1, w, w + 1, w - 1, -1, -w, -w - 1, -w + 1]) { const j = index[i + o]; if (!(j >= 0) || abs(list[j].s - list[k].s) * BONE > 2.9) continue; alone = false; if (j > k) pairs.push(k, j); } if (alone) pairs.push(k, k); }
  // Iron the line out: pull every point between its neighbours, never further than a texel from where it was. Ends stay.
  const near = list.map(() => []); for (let k = 0; k < pairs.length; k += 2) if (pairs[k] !== pairs[k + 1]) { near[pairs[k]].push(pairs[k + 1]); near[pairs[k + 1]].push(pairs[k]); }
  for (const b of list) { b.x0 = b.x; b.y0 = b.y; }
  for (let turn = 0; turn < 16; turn++) {
    const next = list.map((b, k) => { const o = near[k]; if (o.length < 2) return b; let x = 0, y = 0, gx = b.gx, gy = b.gy; for (const j of o) { x += list[j].x; y += list[j].y; gx += .5 * list[j].gx; gy += .5 * list[j].gy; }
      x = .5 * (b.x + x / o.length) - b.x0; y = .5 * (b.y + y / o.length) - b.y0; const far = max(1, hypot(x, y) * BONE), l = hypot(gx, gy) || 1; return { x: b.x0 + x / far, y: b.y0 + y / far, gx: gx / l, gy: gy / l }; });
    list.forEach((b, k) => { b.x = next[k].x; b.y = next[k].y; b.gx = next[k].gx; b.gy = next[k].gy; });
  }
  const body = []; for (let i = 0; i < d.length; i++) if (d[i] / BONE > .004) body.push((i % w + .5 - pad) / BONE, (down - floor(i / w) - .5) / BONE);
  return { list, pairs, total: total / BONE, body };
}
const plates = new Map(); let held = 0;
export function plate(text, family, width, res) {
  const key = family + "\n" + text + "\n" + res; let p = plates.get(key); if (p) { plates.delete(key); plates.set(key, p); return p; }
  const mask = raster(text, family, width, res), { w, h, pad, down } = mask, d = edges(mask), data = new Float32Array(w * h * 4); p = { w, h, pad, down, res, data, total: 0, body: [], texel: () => 0, colours: mask.rgba };
  const line = d && middle(text, family, width);
  if (!line) data.fill(-1); else {
    const { list, pairs } = line, seeds = new Float32Array(w * h).fill(FAR), piece = new Int32Array(w * h), px = b => b.x * res + pad - .5, py = b => b.y * res + down - .5;
    const depth = (x, y) => { x = min(w - 2, max(0, x)); y = min(h - 2, max(0, y)); const i = floor(x), j = floor(y), u = x - i, v = y - j, o = j * w + i; return (d[o] * (1 - u) + d[o + 1] * u) * (1 - v) + (d[o + w] * (1 - u) + d[o + w + 1] * u) * v; };
    for (const b of list) { b.px = px(b); b.py = py(b); b.r0 = depth(b.px, b.py); b.near = [b]; }
    for (let k = 0; k < pairs.length; k += 2) { list[pairs[k]].near.push(list[pairs[k + 1]]); list[pairs[k + 1]].near.push(list[pairs[k]]); }
    for (let turn = 0; turn < 6; turn++) { for (const b of list) b.r = b.near.reduce((s, o) => s + o.r0, 0) / b.near.length; for (const b of list) b.r0 = b.r; }
    for (const b of list) b.r = max(1.2 / BONE * res, b.r0);
    for (let k = 0; k < pairs.length; k += 2) {
      const a = list[pairs[k]], b = list[pairs[k + 1]], n = ceil(1.5 * hypot(a.px - b.px, a.py - b.py)) + 1;
      for (let t = 0; t <= n; t++) { const i = round(a.py + (b.py - a.py) * t / n) * w + round(a.px + (b.px - a.px) * t / n); if (i >= 0 && i < seeds.length) { seeds[i] = 0; piece[i] = k; } }
    }
    const { near } = nearest(seeds, w, h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const k = piece[near[i]], a = list[pairs[k]], b = list[pairs[k + 1]], ex = b.px - a.px, ey = b.py - a.py, l = ex * ex + ey * ey, t = l > 1e-9 ? unit(((x - a.px) * ex + (y - a.py) * ey) / l) : 0;
      const dx = x - a.px - t * ex, dy = y - a.py - t * ey, gx = a.gx + t * (b.gx - a.gx), gy = a.gy + t * (b.gy - a.gy), r = a.r + t * (b.r - a.r), side = gx * dy - gy * dx < 0 ? -1 : 1, slip = max(-r, min(r, gx * dx + gy * dy));
      const s = a.s + t * (b.s - a.s) + (d[i] < 0 ? slip / res : 0), rough = round(s * 8) / 8, o = 4 * i;
      data[o] = d[i] / res; data[o + 1] = max(-2, min(2, side * sqrt(dx * dx + dy * dy) / r)); data[o + 2] = rough; data[o + 3] = s - rough; // two halves: 16-bit floats are too coarse for one
    }
    p.total = line.total; p.body = line.body; p.texel = (x, y) => 4 * (min(h - 1, max(0, floor(down - y * res))) * w + min(w - 1, max(0, floor(x * res + pad))));
  }
  held += data.length; while (held > 20e6 && plates.size > 1) { const [old, gone] = plates.entries().next().value; plates.delete(old); held -= gone.data.length; }
  plates.set(key, p); return p;
}

// ---------------------------------------------------------------- lines of type
// Scripts with joined or reordered letters stay in one piece.
const joined = /[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const graphemes = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
export const parts = (s) => (graphemes ? Array.from(graphemes.segment(s), (g) => g.segment) : Array.from(s));
const units = (row) => row.split(/(\s+)/).filter(Boolean).flatMap((w) => (/^\s+$/.test(w) || joined.test(w) ? [w] : parts(w)));
// Arabic and Hebrew run from the right.
const leftward = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
export const rightward = (text) => leftward.test(text);
// Where the words of a row with such a script stand, in the order they are read. wide(text) gives a width. Words of one direction stay
// together; the first letter of the row says which way the whole of it runs.
export function bothWays(row, wide) {
  const all = units(row).map((text) => ({ text, width: wide(text), way: leftward.test(text) ? -1 : /[\p{L}\p{N}]/u.test(text) ? 1 : 0 })), base = all.find((u) => u.way)?.way ?? 1, runs = [];
  all.forEach((u, i) => { u.way ||= (all[i - 1]?.way ?? base) === (all.slice(i + 1).find((o) => o.way)?.way ?? base) ? all[i - 1]?.way ?? base : base; });
  for (const u of all) if (runs.at(-1)?.[0].way === u.way) runs.at(-1).push(u); else runs.push([u]);
  let x = 0;
  for (const run of base < 0 ? runs.toReversed() : runs) for (const u of run[0].way < 0 ? run.toReversed() : run) { u.x = x; x += u.width; }
  return { marks: all.filter((u) => u.text.trim()), width: x };
}
// Where every letter of a row goes, in ems, with the browser's own kerning. No pair may tuck in further than real kerning.
export function spell(row, family, tracking = 0) {
  const c = pencil(8, 8), marks = []; c.font = fontOf(family, METRIC); const wide = (t) => c.measureText(t).width / METRIC;
  if (leftward.test(row)) return bothWays(row, (t) => wide(t) + (joined.test(t) ? 0 : tracking));
  let done = '', end = 0, first = true;
  for (const text of units(row)) {
    const before = wide(done); done += text; const width = wide(text), x = end + (first ? 0 : tracking) + max(-.16, wide(done) - before - width);
    first = false; end = x + width; if (text.trim()) marks.push({ text, x, width });
  }
  return { marks, width: end };
}
// One page: its rows, and which letters stand where. x grows from the left end of the widest row, y upwards from the middle row.
export function setPage(rows, family, tracking, leading) {
  const set = rows.map((row) => spell(row, family, tracking)), width = max(.1, ...set.map((r) => r.width));
  const marks = set.flatMap((r, j) => r.marks.map((m) => ({ text: m.text, width: m.width, x: m.x + m.width / 2 + (width - r.width) / 2, y: ((rows.length - 1) / 2 - j) * leading })));
  return { rows, width, marks, family };
}
// How fine a map must be for letters of this size: three texels for four pixels, as far as there is room for all of them.
export function fineness(page, em, most) {
  const area = [...new Map(page.marks.map((m) => [m.text, m.width])).values()].reduce((s, w) => s + (w + 2 * PAD) * (TALL + 2 * PAD), 0);
  return max(48, min(400, max(80, ceil((em * .75) / 16) * 16), 16 * floor(sqrt(most / area) / 16)));
}
// Puts the maps of a page's letters side by side. Emoji come first, so that the sheet with their colours can be small.
export function sheetOf(page, limit) {
  const own = new Map(); for (const m of page.marks) if (!own.has(m.text)) own.set(m.text, { plate: page.plates.get(m.text) });
  const all = [...own.values()].sort((a, b) => !!b.plate.colours - !!a.plate.colours || b.plate.w - a.plate.w); let x = 0, y = 0, w = 1, high = 0, cw = 0, ch = 0;
  for (const o of all) {
    const p = o.plate; if (x && x + p.w > limit) { x = 0; y += high; high = 0; }
    o.x = x; o.y = y; x += p.w; high = max(high, p.h); w = max(w, x); if (p.colours) { cw = max(cw, x); ch = y + p.h; }
  }
  const n = page.marks.length, table = new Float32Array(12 * n), res = page.res; let total = 0;
  page.marks.forEach((m, i) => {
    const { plate: p, x, y } = own.get(m.text);
    table.set([m.x, m.width, m.y, p.total], 4 * i); table.set([x / res, y / res, p.w / res, p.h / res], 4 * (n + i)); table.set([-p.pad / res - m.width / 2, (p.down - p.h) / res, p.colours ? 1 : 0, 0], 4 * (2 * n + i)); total += p.total;
  });
  return { w, h: y + high, all, table, total, colours: cw ? { w: cw, h: ch } : null };
}
// Grains spread over the ink with a low-discrepancy sequence, so any prefix covers the whole page. Eight numbers each, see moteVertex.
export function grains(page, count) {
  const own = page.marks.map((m) => page.plates.get(m.text)), plain = own.some((p) => !p.colours && p.body.length), ends = [], out = new Float32Array(count * 8); let all = 0;
  for (const p of own) ends.push((all += plain && p.colours ? 0 : p.body.length / 2));
  if (!all) return out;
  for (let k = 0; k < count; k++) {
    const pick = floor(((k * .6180339887) % 1) * all), q = (k * .7548776662) % 1, r = (k * .5698402909) % 1; let i = 0; while (ends[i] <= pick) i++;
    const p = own[i], m = page.marks[i], at = 2 * (pick - (i ? ends[i - 1] : 0)), gx = p.body[at], gy = p.body[at + 1], t = p.texel(gx, gy);
    out.set([gx + (q - .5) / BONE + m.x - m.width / 2, gy - (r - .5) / BONE + m.y, p.data[t + 1], p.data[t + 2] + p.data[t + 3], i, 0, q, (k * .8191725134) % 1], 8 * k);
  }
  return out;
}
