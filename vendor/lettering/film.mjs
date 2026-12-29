// Made by scripts/gen-lettering-film.mjs from scripts/lettering-film/. Edit those files, not this one.
// source 196b4aea3facfa7ca67bf15aef2c76b9a896873c4791733c41f0e2bf6091a462
// bundle 15bfb8249cbe4ef1fe527dd25a95ec02e2ba5653f668f0cc495e01c57ab14ae0
// scripts/lettering-film/cast/letters.js
var { min, max, abs, sqrt, floor, round, ceil, hypot } = Math;
var unit = (x) => min(1, max(0, x));
var surface = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
var BONE = 72;
var PAD = 30 / 72;
var TOP = 1.18;
var TALL = 1.75;
var FAR = 1e9;
var METRIC = 288;
var pen;
function pencil(w, h) {
  pen ??= surface(8, 8).getContext("2d", { willReadFrequently: true });
  if (pen.canvas.width < w || pen.canvas.height < h) {
    pen.canvas.width = max(w, pen.canvas.width);
    pen.canvas.height = max(h, pen.canvas.height);
  }
  pen.textBaseline = "alphabetic";
  pen.textAlign = "left";
  pen.fillStyle = "#fff";
  if ("textRendering" in pen) pen.textRendering = "geometricPrecision";
  if ("fontKerning" in pen) pen.fontKerning = "normal";
  return pen;
}
var fontOf = (family, px) => /^\d+ /.test(family) ? family.replace(" ", ` ${px}px `) : `800 ${px}px ${family}`;
function reach(text, family, width) {
  const c = pencil(8, 8);
  c.font = fontOf(family, METRIC);
  const m = c.measureText(text), out = max(0, m.actualBoundingBoxLeft / METRIC);
  return [out, max(width, m.actualBoundingBoxRight / METRIC) + out];
}
function raster(text, family, width, res) {
  const [out, wide] = reach(text, family, width), pad = round((PAD + out) * res), w = ceil(wide * res) + 2 * round(PAD * res), h = ceil(TALL * res) + 2 * round(PAD * res), down = round(PAD * res) + round(TOP * res), c = pencil(w, h);
  c.clearRect(0, 0, w, h);
  c.font = fontOf(family, res);
  c.direction = rightward(text) ? "rtl" : "ltr";
  c.fillText(text, pad, down);
  c.direction = "ltr";
  const rgba = c.getImageData(0, 0, w, h).data, a = new Float32Array(w * h);
  let own = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
    const o = 4 * i, v = rgba[o + 3];
    a[i] = v / 255;
    if (v > 200 && min(rgba[o], rgba[o + 1], rgba[o + 2]) < 215) own++;
  }
  return { a, w, h, pad, down, rgba: own > 12 ? rgba : null };
}
function nearest(cost, w, h) {
  const n = max(w, h), v = new Int32Array(n), z = new Float64Array(n), f = new Float64Array(n), s = new Int32Array(n), near = new Int32Array(w * h), out = new Float32Array(w * h);
  const line = (from, length, start2, step, first) => {
    let k = -1;
    for (let q = 0, at = start2; q < length; q++, at += step) {
      const c = f[q] = from[at];
      s[q] = first ? at : near[at];
      if (c >= FAR) continue;
      const lift = c + q * q;
      let x = -1e12;
      while (k >= 0) {
        const p = v[k];
        x = (lift - f[p] - p * p) / (2 * (q - p));
        if (x > z[k]) break;
        k--;
      }
      if (k < 0) x = -1e12;
      k++;
      v[k] = q;
      z[k] = x;
    }
    for (let q = 0, i = 0, at = start2; q < length; q++, at += step) {
      if (k < 0) {
        out[at] = FAR;
        if (first) near[at] = -1;
        continue;
      }
      while (i < k && z[i + 1] < q) i++;
      const p = v[i];
      out[at] = (q - p) * (q - p) + f[p];
      near[at] = s[p];
    }
  };
  for (let x = 0; x < w; x++) line(cost, h, x, w, true);
  for (let y = 0; y < h; y++) line(out, w, y * w, 1, false);
  return { near, out };
}
function edges({ a, w, h }) {
  const seeds = new Float32Array(w * h).fill(FAR), gx = new Float32Array(w * h), gy = new Float32Array(w * h), off = new Float32Array(w * h), r2 = Math.SQRT2;
  let any = false;
  for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
    const v = a[i];
    if (v <= 0) continue;
    any ||= v > 0.5;
    if (v >= 1 && a[i - 1] > 0 && a[i + 1] > 0 && a[i - w] > 0 && a[i + w] > 0) continue;
    let dx = a[i + 1 - w] + r2 * a[i + 1] + a[i + 1 + w] - a[i - 1 - w] - r2 * a[i - 1] - a[i - 1 + w], dy = a[i + w - 1] + r2 * a[i + w] + a[i + w + 1] - a[i - w - 1] - r2 * a[i - w] - a[i - w + 1];
    const l = hypot(dx, dy);
    if (l < 1e-3) {
      dx = 1;
      dy = 0;
    } else {
      dx /= l;
      dy /= l;
    }
    let p = abs(dx), q = abs(dy);
    if (p < q) [p, q] = [q, p];
    const e = 0.5 * q / p, u = v < e ? 0.5 * (p + q) - sqrt(2 * p * q * v) : v < 1 - e ? (0.5 - v) * p : sqrt(2 * p * q * (1 - v)) - 0.5 * (p + q);
    gx[i] = dx;
    gy[i] = dy;
    off[i] = u;
    seeds[i] = 0;
  }
  if (!any) return null;
  const { near } = nearest(seeds, w, h), d = new Float32Array(w * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const j = near[i], jx = j % w, jy = (j - jx) / w;
    let best = FAR;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
      const k = j + v * w + u;
      if (k < 0 || k >= seeds.length || seeds[k]) continue;
      const dx = x - jx - u - gx[k] * off[k], dy = y - jy - v - gy[k] * off[k], t = max(0, abs(dx * gy[k] - dy * gx[k]) - 0.6), p = dx * gx[k] + dy * gy[k], l = sqrt(p * p + t * t);
      if (l < best) {
        best = l;
        if (k === i) d[i] = p;
      }
    }
    if (seeds[i]) d[i] = a[i] > 0.5 ? best : -best;
    else d[i] = d[i] < 0 || d[i] === 0 && a[i] < 0.5 ? -best : best;
  }
  return d;
}
function thin(ink, w) {
  const on = Uint8Array.from(ink), around = [-w, -w + 1, 1, w + 1, w, w - 1, -1, -w - 1], p = new Uint8Array(8);
  let live = [];
  for (let i = 0; i < on.length; i++) if (on[i]) live.push(i);
  for (let changed = true; changed; ) {
    changed = false;
    for (let turn = 0; turn < 2; turn++) {
      const drop = [];
      for (const i of live) {
        let sum = 0, rise = 0;
        for (let j = 0; j < 8; j++) sum += p[j] = on[i + around[j]];
        if (sum < 2 || sum > 6) continue;
        for (let j = 0; j < 8; j++) rise += !p[j] && p[j + 1 & 7];
        if (rise !== 1 || (turn ? p[0] && p[6] && (p[2] || p[4]) : p[2] && p[4] && (p[0] || p[6]))) continue;
        drop.push(i);
      }
      for (const i of drop) on[i] = 0;
      if (drop.length) {
        changed = true;
        live = live.filter((i) => on[i]);
      }
    }
  }
  return live;
}
function mend(ink, bones, depth, w) {
  const bone = new Uint8Array(ink.length), seen2 = new Uint8Array(ink.length), kept = [];
  for (const i of bones) bone[i] = 1;
  for (let i = 0; i < ink.length; i++) {
    if (!ink[i] || seen2[i]) continue;
    const piece = [i], found = [];
    let deepest = i;
    seen2[i] = 1;
    for (let q = 0; q < piece.length; q++) {
      const at = piece[q];
      if (bone[at]) found.push(at);
      if (depth[at] > depth[deepest]) deepest = at;
      for (let y = -w; y <= w; y += w) for (let x = -1; x <= 1; x++) {
        const j = at + y + x;
        if (ink[j] && !seen2[j]) {
          seen2[j] = 1;
          piece.push(j);
        }
      }
    }
    if (found.length > 3) kept.push(...found);
    else kept.push(deepest);
  }
  return kept;
}
function walk(bones, w) {
  const along2 = new Map(bones.map((i) => [i, -1])), d = Math.SQRT2, steps = [[1, 1], [-1, 1], [w, 1], [-w, 1], [w + 1, d], [w - 1, d], [-w + 1, d], [-w - 1, d]];
  const key2 = (i) => i % w + 0.45 * floor(i / w);
  let total = 0;
  for (const start2 of bones.slice().sort((a, b) => key2(a) - key2(b))) {
    if (along2.get(start2) >= 0) continue;
    let front = [start2], far = total;
    along2.set(start2, total);
    while (front.length) {
      const next = [];
      for (const i of front) {
        const s = along2.get(i);
        for (const [o, l] of steps) {
          const old = along2.get(i + o);
          if (old === void 0 || old >= 0 && old <= s + l) continue;
          along2.set(i + o, s + l);
          far = max(far, s + l);
          next.push(i + o);
        }
      }
      front = next;
    }
    total = far;
  }
  return { along: along2, total };
}
function middle(text, family, width) {
  const mask = raster(text, family, width, BONE), { a, w, h, pad, down } = mask, d = edges(mask);
  if (!d) return null;
  const ink = Uint8Array.from(a, (v) => v > 0.5), bones = mend(ink, thin(ink, w), d, w), { along: along2, total } = walk(bones, w), index = new Int32Array(w * h).fill(-1), list = [];
  bones.forEach((i, k) => {
    index[i] = k;
  });
  for (const i of bones) {
    const t0 = along2.get(i);
    let n = 0, st = 0, sx = 0, sy = 0, tt = 0, tx = 0, ty = 0, dx = 0, dy = 0;
    for (let y2 = -4; y2 <= 4; y2++) for (let x2 = -4; x2 <= 4; x2++) {
      const j = index[i + y2 * w + x2];
      if (j === void 0 || j < 0) continue;
      const t = along2.get(bones[j]) - t0;
      if (abs(t) > 7) continue;
      dx += x2 * t;
      dy += y2 * t;
      if (abs(t) > 4.5) continue;
      n++;
      st += t;
      sx += x2;
      sy += y2;
      tt += t * t;
      tx += t * x2;
      ty += t * y2;
    }
    const l = hypot(dx, dy) || 1, v = n * tt - st * st;
    let x = 0, y = 0;
    if (n > 2 && v > 1e-6) {
      x = (sx - st * (n * tx - st * sx) / v) / n;
      y = (sy - st * (n * ty - st * sy) / v) / n;
      const far = max(1, hypot(x, y) / 0.8);
      x /= far;
      y /= far;
    }
    list.push({ x: (i % w + x + 0.5 - pad) / BONE, y: (floor(i / w) + y + 0.5 - down) / BONE, s: t0 / BONE, gx: dx / l, gy: dy / l });
  }
  const pairs = [];
  for (const [k, i] of bones.entries()) {
    let alone = true;
    for (const o of [1, w, w + 1, w - 1, -1, -w, -w - 1, -w + 1]) {
      const j = index[i + o];
      if (!(j >= 0) || abs(list[j].s - list[k].s) * BONE > 2.9) continue;
      alone = false;
      if (j > k) pairs.push(k, j);
    }
    if (alone) pairs.push(k, k);
  }
  const near = list.map(() => []);
  for (let k = 0; k < pairs.length; k += 2) if (pairs[k] !== pairs[k + 1]) {
    near[pairs[k]].push(pairs[k + 1]);
    near[pairs[k + 1]].push(pairs[k]);
  }
  for (const b of list) {
    b.x0 = b.x;
    b.y0 = b.y;
  }
  for (let turn = 0; turn < 16; turn++) {
    const next = list.map((b, k) => {
      const o = near[k];
      if (o.length < 2) return b;
      let x = 0, y = 0, gx = b.gx, gy = b.gy;
      for (const j of o) {
        x += list[j].x;
        y += list[j].y;
        gx += 0.5 * list[j].gx;
        gy += 0.5 * list[j].gy;
      }
      x = 0.5 * (b.x + x / o.length) - b.x0;
      y = 0.5 * (b.y + y / o.length) - b.y0;
      const far = max(1, hypot(x, y) * BONE), l = hypot(gx, gy) || 1;
      return { x: b.x0 + x / far, y: b.y0 + y / far, gx: gx / l, gy: gy / l };
    });
    list.forEach((b, k) => {
      b.x = next[k].x;
      b.y = next[k].y;
      b.gx = next[k].gx;
      b.gy = next[k].gy;
    });
  }
  const body = [];
  for (let i = 0; i < d.length; i++) if (d[i] / BONE > 4e-3) body.push((i % w + 0.5 - pad) / BONE, (down - floor(i / w) - 0.5) / BONE);
  return { list, pairs, total: total / BONE, body };
}
var plates = /* @__PURE__ */ new Map();
var held = 0;
function plate(text, family, width, res) {
  const key2 = family + "\n" + text + "\n" + res;
  let p = plates.get(key2);
  if (p) {
    plates.delete(key2);
    plates.set(key2, p);
    return p;
  }
  const mask = raster(text, family, width, res), { w, h, pad, down } = mask, d = edges(mask), data = new Float32Array(w * h * 4);
  p = { w, h, pad, down, res, data, total: 0, body: [], texel: () => 0, colours: mask.rgba };
  const line = d && middle(text, family, width);
  if (!line) data.fill(-1);
  else {
    const { list, pairs } = line, seeds = new Float32Array(w * h).fill(FAR), piece = new Int32Array(w * h), px = (b) => b.x * res + pad - 0.5, py = (b) => b.y * res + down - 0.5;
    const depth = (x, y) => {
      x = min(w - 2, max(0, x));
      y = min(h - 2, max(0, y));
      const i = floor(x), j = floor(y), u = x - i, v = y - j, o = j * w + i;
      return (d[o] * (1 - u) + d[o + 1] * u) * (1 - v) + (d[o + w] * (1 - u) + d[o + w + 1] * u) * v;
    };
    for (const b of list) {
      b.px = px(b);
      b.py = py(b);
      b.r0 = depth(b.px, b.py);
      b.near = [b];
    }
    for (let k = 0; k < pairs.length; k += 2) {
      list[pairs[k]].near.push(list[pairs[k + 1]]);
      list[pairs[k + 1]].near.push(list[pairs[k]]);
    }
    for (let turn = 0; turn < 6; turn++) {
      for (const b of list) b.r = b.near.reduce((s, o) => s + o.r0, 0) / b.near.length;
      for (const b of list) b.r0 = b.r;
    }
    for (const b of list) b.r = max(1.2 / BONE * res, b.r0);
    for (let k = 0; k < pairs.length; k += 2) {
      const a = list[pairs[k]], b = list[pairs[k + 1]], n = ceil(1.5 * hypot(a.px - b.px, a.py - b.py)) + 1;
      for (let t = 0; t <= n; t++) {
        const i = round(a.py + (b.py - a.py) * t / n) * w + round(a.px + (b.px - a.px) * t / n);
        if (i >= 0 && i < seeds.length) {
          seeds[i] = 0;
          piece[i] = k;
        }
      }
    }
    const { near } = nearest(seeds, w, h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const k = piece[near[i]], a = list[pairs[k]], b = list[pairs[k + 1]], ex = b.px - a.px, ey = b.py - a.py, l = ex * ex + ey * ey, t = l > 1e-9 ? unit(((x - a.px) * ex + (y - a.py) * ey) / l) : 0;
      const dx = x - a.px - t * ex, dy = y - a.py - t * ey, gx = a.gx + t * (b.gx - a.gx), gy = a.gy + t * (b.gy - a.gy), r = a.r + t * (b.r - a.r), side = gx * dy - gy * dx < 0 ? -1 : 1, slip = max(-r, min(r, gx * dx + gy * dy));
      const s = a.s + t * (b.s - a.s) + (d[i] < 0 ? slip / res : 0), rough = round(s * 8) / 8, o = 4 * i;
      data[o] = d[i] / res;
      data[o + 1] = max(-2, min(2, side * sqrt(dx * dx + dy * dy) / r));
      data[o + 2] = rough;
      data[o + 3] = s - rough;
    }
    p.total = line.total;
    p.body = line.body;
    p.texel = (x, y) => 4 * (min(h - 1, max(0, floor(down - y * res))) * w + min(w - 1, max(0, floor(x * res + pad))));
  }
  held += data.length;
  while (held > 2e7 && plates.size > 1) {
    const [old, gone] = plates.entries().next().value;
    plates.delete(old);
    held -= gone.data.length;
  }
  plates.set(key2, p);
  return p;
}
var joined = /[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufeff]/;
var graphemes = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(void 0, { granularity: "grapheme" }) : null;
var parts = (s) => graphemes ? Array.from(graphemes.segment(s), (g) => g.segment) : Array.from(s);
var units = (row) => row.split(/(\s+)/).filter(Boolean).flatMap((w) => /^\s+$/.test(w) || joined.test(w) ? [w] : parts(w));
var leftward = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
var rightward = (text) => leftward.test(text);
function bothWays(row, wide) {
  const all = units(row).map((text) => ({ text, width: wide(text), way: leftward.test(text) ? -1 : /[\p{L}\p{N}]/u.test(text) ? 1 : 0 })), base = all.find((u) => u.way)?.way ?? 1, runs = [];
  all.forEach((u, i) => {
    u.way ||= (all[i - 1]?.way ?? base) === (all.slice(i + 1).find((o) => o.way)?.way ?? base) ? all[i - 1]?.way ?? base : base;
  });
  for (const u of all) if (runs.at(-1)?.[0].way === u.way) runs.at(-1).push(u);
  else runs.push([u]);
  let x = 0;
  for (const run of base < 0 ? runs.toReversed() : runs) for (const u of run[0].way < 0 ? run.toReversed() : run) {
    u.x = x;
    x += u.width;
  }
  return { marks: all.filter((u) => u.text.trim()), width: x };
}
function spell(row, family, tracking = 0) {
  const c = pencil(8, 8), marks = [];
  c.font = fontOf(family, METRIC);
  const wide = (t) => c.measureText(t).width / METRIC;
  if (leftward.test(row)) return bothWays(row, (t) => wide(t) + (joined.test(t) ? 0 : tracking));
  let done = "", end = 0, first = true;
  for (const text of units(row)) {
    const before = wide(done);
    done += text;
    const width = wide(text), x = end + (first ? 0 : tracking) + max(-0.16, wide(done) - before - width);
    first = false;
    end = x + width;
    if (text.trim()) marks.push({ text, x, width });
  }
  return { marks, width: end };
}
function setPage(rows, family, tracking, leading) {
  const set = rows.map((row) => spell(row, family, tracking)), width = max(0.1, ...set.map((r) => r.width));
  const marks = set.flatMap((r, j) => r.marks.map((m) => ({ text: m.text, width: m.width, x: m.x + m.width / 2 + (width - r.width) / 2, y: ((rows.length - 1) / 2 - j) * leading })));
  return { rows, width, marks, family };
}
function fineness(page, em, most) {
  const area = [...new Map(page.marks.map((m) => [m.text, m.width])).values()].reduce((s, w) => s + (w + 2 * PAD) * (TALL + 2 * PAD), 0);
  return max(48, min(400, max(80, ceil(em * 0.75 / 16) * 16), 16 * floor(sqrt(most / area) / 16)));
}
function sheetOf(page, limit) {
  const own = /* @__PURE__ */ new Map();
  for (const m of page.marks) if (!own.has(m.text)) own.set(m.text, { plate: page.plates.get(m.text) });
  const all = [...own.values()].sort((a, b) => !!b.plate.colours - !!a.plate.colours || b.plate.w - a.plate.w);
  let x = 0, y = 0, w = 1, high = 0, cw = 0, ch = 0;
  for (const o of all) {
    const p = o.plate;
    if (x && x + p.w > limit) {
      x = 0;
      y += high;
      high = 0;
    }
    o.x = x;
    o.y = y;
    x += p.w;
    high = max(high, p.h);
    w = max(w, x);
    if (p.colours) {
      cw = max(cw, x);
      ch = y + p.h;
    }
  }
  const n = page.marks.length, table = new Float32Array(12 * n), res = page.res;
  let total = 0;
  page.marks.forEach((m, i) => {
    const { plate: p, x: x2, y: y2 } = own.get(m.text);
    table.set([m.x, m.width, m.y, p.total], 4 * i);
    table.set([x2 / res, y2 / res, p.w / res, p.h / res], 4 * (n + i));
    table.set([-p.pad / res - m.width / 2, (p.down - p.h) / res, p.colours ? 1 : 0, 0], 4 * (2 * n + i));
    total += p.total;
  });
  return { w, h: y + high, all, table, total, colours: cw ? { w: cw, h: ch } : null };
}
function grains(page, count) {
  const own = page.marks.map((m) => page.plates.get(m.text)), plain = own.some((p) => !p.colours && p.body.length), ends = [], out = new Float32Array(count * 8);
  let all = 0;
  for (const p of own) ends.push(all += plain && p.colours ? 0 : p.body.length / 2);
  if (!all) return out;
  for (let k = 0; k < count; k++) {
    const pick = floor(k * 0.6180339887 % 1 * all), q = k * 0.7548776662 % 1, r = k * 0.5698402909 % 1;
    let i = 0;
    while (ends[i] <= pick) i++;
    const p = own[i], m = page.marks[i], at = 2 * (pick - (i ? ends[i - 1] : 0)), gx = p.body[at], gy = p.body[at + 1], t = p.texel(gx, gy);
    out.set([gx + (q - 0.5) / BONE + m.x - m.width / 2, gy - (r - 0.5) / BONE + m.y, p.data[t + 1], p.data[t + 2] + p.data[t + 3], i, 0, q, k * 0.8191725134 % 1], 8 * k);
  }
  return out;
}

// scripts/lettering-film/cast/colours.js
var strands = 32;
var along = 48;
var across = 16;
function context(rgb, out = new Float32Array(8)) {
  const ink = [0, 0, 0], bed = [0, 0, 0];
  let p = 0, q = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    const lum = (0.25 * rgb[i] + 0.59 * rgb[i + 1] + 0.16 * rgb[i + 2]) / 255;
    const a = lum ** 3 + 1e-6, b = (1 - lum) ** 3 + 1e-6;
    p += a;
    q += b;
    for (let k = 0; k < 3; k++) {
      ink[k] += a * rgb[i + k] / 255;
      bed[k] += b * rgb[i + k] / 255;
    }
  }
  for (let k = 0; k < 3; k++) {
    out[k] = 2 * ink[k] / p - 1;
    out[3 + k] = 2 * bed[k] / q - 1;
  }
  return out;
}
var luck = (seed) => (k, n) => {
  let h = Math.imul(seed + 1, 2654435761) ^ Math.imul(k + 11, 2246822507) ^ Math.imul(n + 101, 3266489909);
  h = Math.imul(h ^ h >>> 15, 739982445);
  h = Math.imul(h ^ h >>> 12, 695872825);
  return ((h ^ h >>> 15) >>> 0) / 2 ** 32;
};
var seedOf = (name) => name.length * 7919 + name.charCodeAt(0);
var start = 20;
function walk2(draw, k, time) {
  const run = 50 + draw(k, -1) + time * (0.1 + 0.13 * draw(k, -2)), n = Math.floor(run), q = Math.min(1, Math.max(0, (run - n - 0.35) / 0.65));
  return [n, q * q * (3 - 2 * q)];
}
var stops = 4;
function dye(colours, seed) {
  const draw = luck(seed), wide = strands * across, texels = new Uint8Array(4 * wide * along), line = new Uint32Array(texels.buffer), mixed = new Float32Array(3 * stops);
  const own = Array.from({ length: strands }, (_, k) => walk2(draw, k, start)[0]);
  const stop = (k, n) => 3 * stops * (n === own[k] ? k : 4 * Math.floor(8 * draw(k, 16 * n)) + k % 4);
  return {
    texels,
    at(time) {
      for (let k = 0; k < strands; k++) {
        const [n, q] = walk2(draw, k, time), a = stop(k, n), b = stop(k, n + 1);
        for (let i = 0; i < 3 * stops; i++) mixed[i] = colours[a + i] + (colours[b + i] - colours[a + i]) * q;
        for (let y = 0; y < along; y++) {
          const u = Math.min(stops - 1, Math.max(0, (y + 0.5) * stops / along - 0.5)), i = Math.min(stops - 2, Math.floor(u)), t = u - i, at = y * wide + k * across;
          const [r, g, b2] = [0, 1, 2].map((c) => mixed[3 * i + c] + (mixed[3 * i + 3 + c] - mixed[3 * i + c]) * t);
          texels[4 * at] = r + 0.5;
          texels[4 * at + 1] = g + 0.5;
          texels[4 * at + 2] = b2 + 0.5;
          texels[4 * at + 3] = 0.25 * r + 0.59 * g + 0.16 * b2 + 0.5;
          line.fill(line[at], at + 1, at + across);
        }
      }
      return texels;
    }
  };
}

// scripts/lettering-film/cast/glsl.js
var common = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec4 uStage;   // css width, css height, pixels per css pixel, css pixels per em
uniform vec4 uLine;    // width of the line (em), letters, stroke length of all letters (em), rows
uniform vec4 uTake;    // enter 0..1, exit 0..1, seconds since it began, amount visible 0..1
uniform vec4 uSound;   // bass, level, air (treble sparkle), flash (attack)
uniform vec4 uWave;    // crest: position along the line 0..1, force (0 = none), seed, seconds held
uniform float uTime;   // musical clock, slows when paused
uniform vec3 uTone;    // two identity colours of the scene
uniform vec3 uFlare;
uniform vec3 uLight;   // colour of the brightest thing near the title
uniform vec3 uBed;     // colour of the darkness behind it
uniform vec2 uLamp;    // where that light is, in ems from the middle of the title
uniform vec4 uVoice[2];// eight slow learned phrasing signals, -1..1
uniform vec4 uPath[33];// baseline and up vector in css pixels
uniform sampler2D uInk;     // signed distance, across, along, -
uniform sampler2D uMarks;   // per letter: see letter()
uniform sampler2D uSheet;   // 32 living strands in the finish's colours
uniform sampler2D uEmblem;  // 768 points of the scene's own emblem
uniform float uRes;    // texels per em of uInk
uniform float uGrain;  // how much larger grains are than in a small title at 720p
#define uEnter uTake.x
#define uExit uTake.y
#define uAge uTake.z
#define uBass uSound.x
#define uLevel uSound.y
#define uAir uSound.z
#define uFlash uSound.w
const float PI = 3.14159265, TAU = 6.2831853;
float sat(float x) { return clamp(x, 0., 1.); }
float ease(float x) { x = sat(x); return x * x * (3. - 2. * x); }
// 0 before a, 1 after b.
float ramp(float a, float b, float x) { return ease((x - a) / (b - a)); }
float back(float x) { x = sat(x) - 1.; return 1. + x * x * (2.7 * x + 1.7); }
// pow() of a negative number is undefined, and some graphics chips mean it.
float squared(float x) { return x * x; }
vec2 squared(vec2 x) { return x * x; }
vec3 squared(vec3 x) { return x * x; }
float hash(float x) { x = fract(x * .1031); x *= x + 33.33; x *= x + x; return fract(x); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(float x) { return vec2(hash(x), hash(x + 71.7)); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0., a = .5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1; a *= .5; }
  return v;
}
mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
vec3 hue(float h) { return .5 + .5 * cos(TAU * (h + vec3(0, .33, .67))); }
float lum(vec3 c) { return dot(c, vec3(.25, .59, .16)); }
// One of the 32 strands. s runs along it (one length per ~8 widths, mirrored
// so it never seams) and n across it, -1..1. Returns colour; .a is light.
vec4 strand(float k, float s, float n) {
  float u = 1. - abs(1. - mod(s, 2.));
  float column = mod(floor(k + .5), 32.);
  float x = (column + mix(.5, 15.5, sat(.5 + .5 * n)) / 16.) / 32.;
  return texture(uSheet, vec2(x, mix(.5, 47.5, u) / 48.));
}
// The same, readable on any background: keeps hue and pattern, lifts light.
vec3 vivid(vec4 c, float light) {
  vec3 v = c.rgb / max(.12, max(c.r, max(c.g, c.b)));
  return mix(c.rgb, v * mix(lum(c.rgb), 1., .55), light);
}
vec2 emblem(float r) { return texelFetch(uEmblem, ivec2(int(fract(r) * 768.), 0), 0).xy; }
// The map of the letters at a place in ems. Two halves make up .z: a 16-bit float is too coarse for one.
vec4 inkMap(vec2 at) { vec4 t = textureLod(uInk, at * uRes / vec2(textureSize(uInk, 0)), 0.); return vec4(t.xy, t.z + t.w, -1.); }
// Letter i: x of its middle, width, y of its row, stroke length.
vec4 letter(float i) { return texelFetch(uMarks, ivec2(int(i), 0), 0); }
// From ems on the line to css pixels on the stage, following the path.
vec2 place(vec2 p) {
  float q = p.x / max(uLine.x, .001) * 32.;
  float i = clamp(floor(q), 0., 31.);
  vec4 a = uPath[int(i)], b = uPath[int(i) + 1];
  vec4 at = a + (b - a) * (q - i);
  vec4 up = mix(a, b, sat(q - i));
  return at.xy + up.zw * p.y;
}
vec4 screen(vec2 css) { return vec4(css.x / uStage.x * 2. - 1., 1. - css.y / uStage.y * 2., 0, 1); }
// A crest that crosses the line on an attack, 0..1 at this x.
float crest(float x, float wide) {
  float d = (x / max(uLine.x, .1) - mix(-.2, 1.2, uWave.x)) * uLine.x / wide;
  return uWave.y * exp(-d * d);
}
`;
var letterVertex = (cast) => `${common}
layout(location = 0) in vec2 grid;
flat out float vLetter;
out vec2 vField;
out vec2 vLocal;
out vec2 vLine;
out float vAlpha;
flat out float vPicture;
// What a cast may do to a letter before it is drawn.
struct Pose {
  float i;     // which letter
  float at;    // 0..1 along the line
  vec4 mark;   // letter(i)
  vec2 move;   // ems
  float angle; // radians, about the pivot
  vec2 size;   // scale about the pivot
  vec2 pivot;  // ems from the middle of the letter on its baseline
  float alpha;
};
${cast.pose ?? "void pose(inout Pose o) {}"}
${cast.warp ?? "vec2 warp(vec2 p, Pose o) { return p; }"}
void main() {
  float i = float(gl_InstanceID);
  vec4 mark = letter(i);
  vec4 box = texelFetch(uMarks, ivec2(int(i), 1), 0); // field rect: x, y, w, h in ems
  vec4 rim = texelFetch(uMarks, ivec2(int(i), 2), 0); // x and y of the rect's corner from the pivot
  Pose o = Pose(i, mark.x / max(uLine.x, .001), mark, vec2(0), 0., vec2(1), vec2(0, .32), 1.);
  pose(o);
  vec2 local = rim.xy + grid * box.zw;
  vField = box.xy + vec2(grid.x, 1. - grid.y) * box.zw;
  vLocal = local;
  vec2 p = o.pivot + turn(o.angle) * ((local - o.pivot) * o.size) + o.move + vec2(mark.x, mark.z);
  vLine = vec2(mark.x, mark.z) + local;
  p = warp(p, o);
  vLetter = i;
  vPicture = rim.z;
  vAlpha = o.alpha;
  gl_Position = screen(place(p));
}`;
var letterFragment = (cast) => `${common}
flat in float vLetter;
flat in float vPicture;
in vec2 vField;
in vec2 vLocal;
in vec2 vLine;
in float vAlpha;
out vec4 outColor;
uniform float uPass;
uniform sampler2D uPicture; // emoji, in their own colours, where their maps lie in uInk
// Everything a cast knows about a pixel of its letters.
struct Ink {
  vec2 p;     // ems on the line: 0..uLine.x, baseline at 0
  vec2 q;     // ems from the middle of this letter
  float d;    // ems from the edge, positive inside
  float n;    // across the stroke, -1..1 (beyond +-1 outside it)
  float s;    // ems along the stroke from where a pen would start
  float i;    // letter number
  float at;   // 0..1 along the line
  float len;  // stroke length of this letter
  float aa;   // width of one pixel in ems
};
vec4 field(vec2 at) { return inkMap(at); }
// The same for the pixel itself, but never a mean of two strokes: where they meet, the side that covers more of it decides.
bool kin(vec4 a, vec4 b) { return abs(a.y - b.y) < .3 && abs(a.z - b.z) < .05; }
vec4 crisp(vec2 at) {
  vec2 p = at * uRes - .5, f = fract(p);
  ivec2 i = ivec2(floor(p)), last = textureSize(uInk, 0) - 1;
  vec4 t[4];
  float w[4], most = -1., d = 0.;
  vec2 best = vec2(0);
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1);
    t[k] = texelFetch(uInk, clamp(i + o, ivec2(0), last), 0);
    t[k].z += t[k].w;
    vec2 q = mix(1. - f, f, vec2(o));
    w[k] = q.x * q.y;
    d += t[k].x * w[k];
  }
  for (int k = 0; k < 4; k++) {
    vec3 sum = vec3(0);
    for (int j = 0; j < 4; j++) if (kin(t[k], t[j])) sum += vec3(t[j].yz, 1) * w[j];
    if (sum.z > most) { most = sum.z; best = sum.xy / max(sum.z, 1e-5); }
  }
  return vec4(d, best, -1.);
}
// Solid ink with a clean edge. grow > 0 thickens it.
float solid(Ink i, float grow) { return sat((i.d + grow) / i.aa + .5); }
// Exponential light outside the edge, 1 at the edge.
float halo(Ink i, float reach) { return exp(-max(0., -i.d) / reach); }
// The pen's progress: 1 where a hand writing all letters in turn has been.
float written(Ink i, float q, float overlap) {
  float n = max(uLine.y, 1.);
  float t = (q * (1. + overlap) - i.i / n * 1.) / max(overlap, 1. / n);
  return smoothstep(0., .05, t * (i.len + .06) - i.s) * step(0.001, t);
}
// Surface direction of a rounded stroke. round 0 = flat with a bevelled edge.
vec3 relief(Ink i, float rounded) {
  float e = .018;
  vec2 g = vec2(field(vField + vec2(e, 0)).x - field(vField - vec2(e, 0)).x,
                field(vField - vec2(0, e)).x - field(vField + vec2(0, e)).x) / (2. * e);
  float slope = mix(1. - ramp(0., .035, i.d), abs(i.n) / sqrt(max(.05, 1. - i.n * i.n * .92)), rounded);
  return normalize(vec3(-g * slope, 1.));
}
// Direction from this pixel to the nearest light in the picture.
vec3 lamp(Ink i) { return normalize(vec3(uLamp - (i.p - vec2(uLine.x * .5, .32)), 2.4)); }
float shine(vec3 normal, vec3 light, float power) { return pow(max(0., dot(normal, normalize(light + vec3(0, 0, 1)))), power); }
${cast.lib ?? ""}
${cast.under ?? "vec4 under(Ink i) { return vec4(0, 0, 0, .62 * halo(i, .1)) * uTake.w; }"}
${cast.body}
void main() {
  vec4 f = crisp(vField);
  vec4 mark = letter(vLetter);
  Ink i = Ink(vLine, vLocal, f.x, f.y, f.z, vLetter, vLine.x / max(uLine.x, .001), mark.w,
              max(length(vec2(dFdx(vField.x), dFdy(vField.x))), length(vec2(dFdx(vField.y), dFdy(vField.y)))));
  // Let nothing end in a straight line at the border of the letter's plate.
  float fade = min(1., max(0., .4 + i.d) / .1) * vAlpha;
  float at = i.i / max(uLine.y, 1.), here = ramp(.6 * at, .6 * at + .3, uEnter) * (1. - ramp(.6 * at, .6 * at + .4, uExit));
  if (uPass > .5 && vPicture > .5) {
    vec4 own = texture(uPicture, vField * uRes / vec2(textureSize(uPicture, 0))) * here;
    outColor = (uPass < 1.5 ? own : vec4(0, exp(-max(0., -field(vField + vec2(-.018, -.04)).x) / .055) * here, own.a, 1.)) * vAlpha;
    return;
  }
  if (uPass > 1.5) {
    // An edge and a shadow only where the ink has arrived: ask the ink just inside this stretch of the stroke.
    Ink j = i;
    j.d = max(i.d, .03);
    j.n = clamp(i.n, -.5, .5);
    vec4 c = body(j);
    float there = sat(1.4 * max(c.a, max(c.r, max(c.g, c.b))));
    outColor = vec4(sat(1.4 * exp(-max(0., -i.d) / .02)), exp(-max(0., -field(vField + vec2(-.018, -.04)).x) / .055), solid(i, 0.), 1.) * fade * there;
    return;
  }
  outColor = clamp(uPass < .5 ? under(i) : body(i), 0., 4.) * fade;
}`;
var moteVertex = (cast) => `${common}
layout(location = 0) in vec4 a0;
layout(location = 1) in vec4 a1;
out vec4 vColor;
flat out float vKind;
flat out vec2 vSpin;
struct Mote {
  vec2 home;   // its place in a letter, ems on the line
  vec2 p;      // set this: ems on the line
  float n, s;  // across and along the stroke at home
  float i;     // letter number
  float at;    // 0..1 along the line
  float id;    // 0..1, evenly spread
  vec2 rnd;    // two more, 0..1
  float size;  // css pixels at 1280 x 720
  vec4 color;  // straight colour and opacity
  float kind;  // passed to sprite()
  float angle; // of the sprite
  float far;   // 0 = on the line, 1 = p is in stage units (-1..1, y up) instead
};
${cast.mote}
void main() {
  float id = (float(gl_VertexID) + .5) / float(${cast.motes ?? 0});
  vec4 mark = letter(a1.x);
  Mote m = Mote(a0.xy, a0.xy, a0.z, a0.w, a1.x, a0.x / max(uLine.x, .001), id, a1.zw, 1.6, vec4(1), 0., 0., 0.);
  mote(m);
  vec2 css = mix(place(m.p), (vec2(m.p.x, -m.p.y) * .5 + .5) * uStage.xy, m.far);
  gl_Position = screen(css);
  float size = m.size * uGrain * uStage.z;
  // A grain smaller than a pixel dims instead of flickering.
  float px = max(size, 1.5);
  vColor = vec4(m.color.rgb, m.color.a * min(1., size / px));
  vKind = m.kind;
  vSpin = vec2(cos(m.angle), sin(m.angle));
  gl_PointSize = vColor.a < .003 ? 0. : px;
  if (vColor.a < .003) gl_Position = vec4(9);
}`;
var moteFragment = (cast) => `${common}
in vec4 vColor;
flat in float vKind;
flat in vec2 vSpin;
out vec4 outColor;
// uv is -1..1. Return coverage in .a and tint in .rgb.
${cast.sprite ?? "vec4 sprite(vec2 uv, float kind) { return vec4(1, 1, 1, exp(-3.4 * dot(uv, uv)) * step(dot(uv, uv), 1.)); }"}
void main() {
  vec2 uv = vec2(gl_PointCoord.x, 1. - gl_PointCoord.y) * 2. - 1.;
  uv = vec2(uv.x * vSpin.x + uv.y * vSpin.y, uv.y * vSpin.x - uv.x * vSpin.y);
  vec4 c = sprite(uv, vKind);
  float a = c.a * vColor.a;
  outColor = vec4(c.rgb * vColor.rgb * a, a * ${cast.solidMotes ? "1." : "0."});
}`;
var quad = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1., 0, 1); }`;
var lay = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uUnder, uBody, uMotes, uShape;
uniform vec2 uGround; // how light it is behind the words 0..1, how much of an edge they need 0..1
uniform float uShade; // a soft shadow in the shape of the letters, where the place is not light but as light as they are
uniform float uThin;  // how much of the black haze behind the letters goes where the place is neither dark nor light
uniform float uHaze;  // how much of a black plate behind the words stays on a light picture
uniform vec3 uDeep;   // the darkest colour of the finish
uniform float uPaint; // letters that are thin and nearly white: how much of their white becomes the finish's own colour
uniform float uStats; // > 0: only look, at every uStats-th pixel
out vec4 outColor;
float top(vec3 c) { return max(c.r, max(c.g, c.b)); }
vec4 over(vec4 a, vec4 b) { return a + b * (1. - min(a.a, 1.)); }
vec4 whole(vec4 c) { c = clamp(c, 0., 1.); c.a = max(c.a, top(c.rgb)); return c; } // light that adds becomes paint of the same colour
vec4 tint(vec3 light, float power, float most) { float m = top(light); if (m < 1e-4) return vec4(0); float a = most * (1. - exp(-1.4 * m)); return vec4(pow(light / m, vec3(power)) * a, a); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  if (uStats > 0.) { vec4 b = whole(texelFetch(uBody, ivec2(gl_FragCoord.xy * uStats), 0)); outColor = vec4(b.rgb / max(b.a, 1e-3), b.a); return; }
  vec4 U = texelFetch(uUnder, p, 0), B = texelFetch(uBody, p, 0), M = texelFetch(uMotes, p, 0);
  float g = uGround.x, e = uGround.y;
  vec4 S = g + uShade > 0. ? texelFetch(uShape, p, 0) : vec4(0);
  float shade = uShade * max(.55 * S.r, .6 * S.g);
  float h = min(U.a, 1.); vec3 more = max(U.rgb - h, 0.), dirt = (U.rgb - more) / max(h, 1e-4);
  float left = mix(h, h * h * h * h, uThin * (1. - smoothstep(.05, .35, top(dirt))));
  vec4 dark = over(M, over(B, over(vec4(uDeep * .25 * shade, shade), min(vec4(dirt * left + more, left), 1.))));
  if (g <= 0.) { outColor = dark; return; }
  // The haze of the shadow goes and its hard shapes stay, glow becomes a tint, a thin edge holds pale letters.
  float a = min(U.a, 1.), keep = pow(a, 5.);
  vec3 glow = max(U.rgb - a, 0.), paint = U.rgb - glow, plain = paint / max(a, 1e-4);
  keep *= mix(uHaze, 1., smoothstep(.05, .45, top(plain)));
  plain = mix(uDeep, plain, smoothstep(.02, .2, top(plain)));
  vec4 light = over(tint(glow, 1.7, .5), vec4(plain * keep, keep));
  vec3 spill = max(B.rgb - B.a, 0.) * (1. - S.b);
  light = over(tint(spill, 1.7, .5), light);
  float edge = max(e * .9 * S.r, (.12 + .2 * e) * S.g);
  light = over(vec4(uDeep * edge, edge), light);
  vec4 b = whole(vec4(B.rgb - spill, B.a));
  vec3 c = b.rgb / max(b.a, 1e-4);
  c = pow(clamp(mix(vec3(dot(c, vec3(.25, .59, .16))), c, 1. + .8 * e), 0., 1.), vec3(1. + e)); // pale letters get deeper and richer
  c = mix(c, uDeep * 1.9 * (.5 + .5 * c), uPaint * e * smoothstep(.35, .95, min(c.r, min(c.g, c.b)) + .25 * dot(c, vec3(.25, .59, .16))));
  light = over(vec4(c * b.a, b.a), light);
  light = over(mix(tint(max(M.rgb - M.a, 0.), 2.2, .75), whole(M), min(1., 2. * M.a)), light);
  outColor = mix(dark, light, g);
}`;

// scripts/lettering-film/cast/casts.js
var casts = {};
var defaults = {
  face: "groove",
  upper: false,
  // set the whole title in capitals
  tracking: 0,
  // ems added between letters
  size: 1,
  // 1 = 58 css px per em at 720p
  leading: 1.06,
  // ems from one row to the next
  tilt: 0,
  // radians, counter-clockwise
  arc: 0,
  // radians each end turns away from the middle, + is a hill
  perch: 0,
  // letter height as a share of the scene's perch, 0 = never sit on it
  rise: 1,
  // pace of the entrance, the pause and the exit
  hold: 1.5,
  fall: 1,
  press: 0.5,
  // how hard the words push on the picture
  twist: 0,
  // -1..1, swirl in that push
  wake: "chronos",
  motes: 0,
  // Without its own shader a title is a clean strand of its scene.
  body: `vec4 body(Ink i) {
    vec3 normal = relief(i, .8);
    vec4 c = strand(i.i * 5., i.s * .5 + i.i * .3, i.n);
    vec3 col = vivid(c, .7) * (.7 + .5 * normal.y) + shine(normal, lamp(i), 30.) * .5;
    float a = solid(i, 0.) * written(i, uEnter, 3.) * (1. - ramp(0., .8, uExit));
    return vec4(col * a, a);
  }`,
  under: `vec4 under(Ink i) {
    float a = .6 * halo(i, .1) * written(i, uEnter, 3.) * (1. - ramp(0., .8, uExit));
    return vec4(uBed * .2 * a, a);
  }`
};

// scripts/lettering-film/cast/engine.js
var cells = 8;
var tall = 5;
var luma = (r, g, b) => (0.25 * r + 0.59 * g + 0.16 * b) / 255;
var castFor = (name) => ({ ...defaults, ...casts[name] });
function castPen(canvas, { software = false } = {}) {
  if (!canvas || typeof WebGL2RenderingContext === "undefined") return null;
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, depth: false, stencil: false });
  if (!gl) return null;
  const dbg = gl.getExtension("WEBGL_debug_renderer_info"), slow = !!dbg && /swiftshader|llvmpipe|softpipe|basic render/i.test(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
  if (slow && !software) return null;
  const parallel = gl.getExtension("KHR_parallel_shader_compile"), bright = !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
  const voices = /* @__PURE__ */ new Map(), pages = /* @__PURE__ */ new Map(), colours = new Float32Array(8);
  let stage, visible = false, failed = false, layers = null, stored = 0;
  gl.disable(gl.DITHER);
  function start2(vertex, fragment) {
    const id = gl.createProgram(), places = /* @__PURE__ */ new Map();
    const parts3 = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([type, source]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      gl.attachShader(id, s);
      return s;
    });
    gl.linkProgram(id);
    return {
      id,
      at(name) {
        if (!places.has(name)) places.set(name, gl.getUniformLocation(id, name));
        return places.get(name);
      },
      error: () => [gl.getProgramInfoLog(id), ...parts3.map((s) => gl.getShaderInfoLog(s))].filter(Boolean).join("\n"),
      destroy() {
        parts3.forEach((s) => gl.deleteShader(s));
        gl.deleteProgram(id);
      }
    };
  }
  function texture(filter) {
    const id = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, id);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return id;
  }
  function target(w, h, format) {
    const id = texture(gl.NEAREST), frame = gl.createFramebuffer();
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, id, 0);
    return { id, frame, w, h, drop() {
      gl.deleteFramebuffer(frame);
      gl.deleteTexture(id);
    } };
  }
  const layer = start2(quad, lay), grid = gl.createVertexArray(), corners = [];
  gl.bindVertexArray(grid);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  for (let y = 0; y < tall; y++) for (let x = 0; x < cells; x++) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) corners.push((x + i) / cells, (y + j) / tall);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(corners), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  const emblems = texture(gl.NEAREST), nothing = texture(gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  const linked = (program) => {
    if (program.ok !== void 0) return program.ok;
    if (parallel && !gl.getProgramParameter(program.id, parallel.COMPLETION_STATUS_KHR)) return void 0;
    program.ok = !!gl.getProgramParameter(program.id, gl.LINK_STATUS);
    if (!program.ok) console.warn("A finish did not compile", program.name, program.error());
    return program.ok;
  };
  function voice(name) {
    let v = voices.get(name);
    if (v) {
      voices.delete(name);
      voices.set(name, v);
      return v;
    }
    if (voices.size > 3) {
      const [old, gone] = voices.entries().next().value;
      gone.destroy();
      voices.delete(old);
    }
    const cast = castFor(name), letters = start2(letterVertex(cast), letterFragment(cast)), motes = cast.motes ? start2(moteVertex(cast), moteFragment(cast)) : null;
    letters.name = name + " letters";
    if (motes) motes.name = name + " motes";
    const sheet2 = texture(gl.LINEAR);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, strands * across, along);
    v = { name, cast, letters, motes, sheet: sheet2, destroy() {
      letters.destroy();
      motes?.destroy();
      gl.deleteTexture(sheet2);
    } };
    voices.set(name, v);
    return v;
  }
  function paint2(v, time) {
    if (v.woven === time) return;
    v.woven = time;
    v.dye ??= dye(v.cast.colours, seedOf(v.name));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, v.sheet);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, strands * across, along, gl.RGBA, gl.UNSIGNED_BYTE, v.dye.at(time));
  }
  const spelled = (name, rows) => {
    const c = castFor(name);
    return setPage(rows.map((r) => (c.upper ? r.toUpperCase() : r).replaceAll("…", "...")), c.letters, c.spread, c.leading);
  };
  function drop(key2) {
    const page = pages.get(key2);
    pages.delete(key2);
    stored -= page.texels ?? 0;
    forget(page);
  }
  function forget(page) {
    for (const id of [page.ink, page.table, page.picture]) if (id) gl.deleteTexture(id);
    if (page.vao) {
      gl.deleteVertexArray(page.vao);
      gl.deleteBuffer(page.buffer);
    }
  }
  function prepare2(name, rows, em, deadline) {
    if (failed || gl.isContextLost()) return null;
    const v = voice(name), key2 = [name, em, v.cast.letters, v.cast.spread, ...rows].join("\n");
    let page = pages.get(key2);
    if (!page) {
      page = spelled(name, rows);
      page.res = fineness(page, em, 9e6);
      page.plates = /* @__PURE__ */ new Map();
    } else pages.delete(key2);
    pages.set(key2, page);
    if (page.ready) return page;
    if (linked(layer) === void 0) return null;
    for (const m of page.marks) if (!page.plates.has(m.text)) {
      page.plates.set(m.text, plate(m.text, page.family, m.width, page.res));
      if (performance.now() >= deadline) return null;
    }
    const states = [v.letters, v.motes].filter(Boolean).map(linked);
    if (states.includes(void 0)) return null;
    if (states.includes(false)) {
      failed = true;
      return null;
    }
    if (!page.sheet) {
      const most = gl.getParameter(gl.MAX_TEXTURE_SIZE), sheet2 = page.sheet = sheetOf(page, Math.min(most, 6144));
      if (sheet2.h > most) {
        failed = true;
        return null;
      }
      stored += page.texels = sheet2.w * sheet2.h;
      while (stored > 4e7 && pages.size > 1) drop(pages.keys().next().value);
      page.ink = texture(gl.LINEAR);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, sheet2.w, sheet2.h);
      page.sent = 0;
      if (sheet2.colours) {
        page.picture = texture(gl.LINEAR);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, sheet2.colours.w, sheet2.colours.h);
      }
      page.table = texture(gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, page.marks.length, 3, 0, gl.RGBA, gl.FLOAT, sheet2.table);
    }
    while (page.sent < page.sheet.all.length) {
      const { plate: p, x, y } = page.sheet.all[page.sent++];
      gl.bindTexture(gl.TEXTURE_2D, page.ink);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, p.w, p.h, gl.RGBA, gl.FLOAT, p.data);
      if (p.colours) {
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.bindTexture(gl.TEXTURE_2D, page.picture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, new ImageData(p.colours, p.w, p.h));
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      }
      if (performance.now() >= deadline) return null;
    }
    if (v.cast.motes) {
      page.vao = gl.createVertexArray();
      page.buffer = gl.createBuffer();
      gl.bindVertexArray(page.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, page.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, grains(page, v.cast.motes), gl.STATIC_DRAW);
      for (let i = 0; i < 2; i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, 16 * i);
      }
      gl.bindVertexArray(null);
    }
    page.plates = null;
    page.sheet.all = [];
    page.sent = 0;
    page.ready = true;
    return page;
  }
  function uniforms(program, v, page, spot, take, music) {
    gl.useProgram(program.id);
    const u = (name) => program.at(name);
    gl.uniform4f(u("uStage"), stage.width, stage.height, 1, spot.em);
    gl.uniform4f(u("uLine"), page.width, page.marks.length, page.sheet.total, page.rows.length);
    gl.uniform4f(u("uTake"), take.enter, take.exit, take.age, take.amount);
    gl.uniform4f(u("uSound"), music.bass, music.level, music.air, music.flash);
    gl.uniform4f(u("uWave"), take.wave, take.wave > 0 ? take.force : 0, spot.seed, take.held);
    gl.uniform1f(u("uTime"), music.clock);
    gl.uniform3fv(u("uTone"), v.cast.tone);
    gl.uniform3fv(u("uFlare"), v.cast.flare);
    gl.uniform3f(u("uLight"), ...[0, 1, 2].map((i) => 0.5 + 0.5 * colours[i]));
    gl.uniform3f(u("uBed"), ...[3, 4, 5].map((i) => 0.5 + 0.5 * colours[i]));
    gl.uniform2fv(u("uLamp"), spot.lamp);
    gl.uniform4fv(u("uVoice[0]"), music.voice);
    gl.uniform4fv(u("uPath[0]"), spot.path);
    gl.uniform1f(u("uRes"), page.res);
    gl.uniform1f(u("uGrain"), spot.grain);
    [["uInk", page.ink], ["uMarks", page.table], ["uSheet", v.sheet], ["uEmblem", emblems], ["uPicture", page.picture ?? nothing]].forEach(([name, id], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, id);
      gl.uniform1i(u(name), i);
    });
  }
  function show(name, page, spot, take, music) {
    const v = voice(name);
    if (!page?.ready) return;
    paint2(v, music.time);
    visible = true;
    gl.enable(gl.BLEND);
    for (const pass of layers?.on && layers.light ? [0, 1, 2, 3] : [0, 1, 3]) {
      const p = pass === 3 ? v.motes : v.letters;
      if (!p) continue;
      if (layers?.on) gl.bindFramebuffer(gl.FRAMEBUFFER, layers.all[[0, 1, 3, 2][pass]].frame);
      if (pass === 2) {
        gl.blendEquation(gl.MAX);
        gl.blendFunc(gl.ONE, gl.ONE);
      } else {
        gl.blendEquation(gl.FUNC_ADD);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      uniforms(p, v, page, spot, take, music);
      if (pass === 3) {
        gl.bindVertexArray(page.vao);
        gl.drawArrays(gl.POINTS, 0, v.cast.motes);
        continue;
      }
      gl.uniform1f(p.at("uPass"), pass);
      gl.bindVertexArray(grid);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6 * cells * tall, page.marks.length);
    }
    gl.blendEquation(gl.FUNC_ADD);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function lay2(cast, { ground, edge = 0, paint: paint3 = 0, shade = 0, thin: thin2 = 0 }, stats = 0) {
    gl.disable(gl.BLEND);
    gl.useProgram(layer.id);
    gl.bindVertexArray(null);
    ["uUnder", "uBody", "uMotes", "uShape"].forEach((name, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, layers.all[i].id);
      gl.uniform1i(layer.at(name), i);
    });
    gl.uniform2f(layer.at("uGround"), ground, edge);
    gl.uniform1f(layer.at("uHaze"), cast.haze ?? 1);
    gl.uniform3fv(layer.at("uDeep"), cast.deep);
    gl.uniform1f(layer.at("uPaint"), (cast.paint ?? 0) * paint3);
    gl.uniform1f(layer.at("uShade"), shade);
    gl.uniform1f(layer.at("uThin"), thin2);
    gl.uniform1f(layer.at("uStats"), stats);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  return {
    slow,
    canvas,
    prepare: prepare2,
    show,
    // Width in ems of some rows.
    measure: (name, rows) => spelled(name, rows).width,
    resize(size) {
      stage = size;
      if (canvas.width !== size.width) canvas.width = size.width;
      if (canvas.height !== size.height) canvas.height = size.height;
      gl.viewport(0, 0, size.width, size.height);
    },
    // letters: the typefaces in order; spread: space between letters.
    wear(name, { letters, spread }) {
      Object.assign(casts[name], { letters, spread });
      const v = voice(name);
      Object.assign(v.cast, { letters, spread });
      v.woven = null;
    },
    // light: 32 x 18 dots of the place. layered: will this film ever need the treatment for light places? ground: how much of it now.
    begin({ light, motif: motif2, layered, ground = 0, shade = 0 }) {
      if (light !== this.light) {
        this.light = light;
        context(light.rgb, colours);
        voices.forEach((v) => v.woven = null);
      }
      if (motif2 !== this.motif) {
        this.motif = motif2;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, emblems);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8_SNORM, 768, 1, 0, gl.RG, gl.BYTE, motif2);
      }
      gl.clearColor(0, 0, 0, 0);
      const { width: w, height: h } = canvas;
      if (layered && (layers?.w !== w || layers?.h !== h)) {
        layers?.all.forEach((l) => l.drop());
        layers = { w, h, all: [0, 1, 2, 3].map((i) => target(w, h, bright && i < 3 ? gl.RGBA16F : gl.RGBA8)) };
      }
      if (layers) {
        layers.on = layered;
        layers.light = ground + shade > 0;
      }
      if (layered) for (const l of layers.all) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, l.frame);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (visible) gl.clear(gl.COLOR_BUFFER_BIT);
      visible = false;
    },
    // ground: how light the place behind the words is, edge: how much of an edge the letters need there, paint: how much colour pale ones take on, shade: how much shadow, thin: how much of the finish's black haze goes. All 0..1.
    end(name, place) {
      if (layers?.on && visible) lay2(voice(name).cast, place);
    },
    // How light the letters themselves are, 0..1, from the layers as they are now.
    lightness(name) {
      const n = Math.max(1, Math.ceil(Math.max(canvas.width, canvas.height) / 320)), w = Math.floor(canvas.width / n), h = Math.floor(canvas.height / n), out = target(w, h, gl.RGBA8), px = new Uint8Array(4 * w * h);
      gl.viewport(0, 0, w, h);
      lay2(voice(name).cast, { ground: 1 }, n);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      out.drop();
      gl.viewport(0, 0, canvas.width, canvas.height);
      let sum = 0, all = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 90) {
        sum += px[i + 3] * luma(px[i], px[i + 1], px[i + 2]);
        all += px[i + 3];
      }
      return all ? sum / all : 0;
    },
    rest() {
      for (const key2 of [...pages.keys()]) drop(key2);
    },
    // a film is done: its letters needn't stay on the chip
    get failed() {
      return failed || gl.isContextLost();
    },
    get lost() {
      return gl.isContextLost();
    }
  };
}
function freePath(spot, width, out) {
  for (let i = 0; i <= 32; i++) out.set([spot.cx + (i / 16 - 1) * width * spot.em / 2, spot.cy, 0, -spot.em], 4 * i);
  return out;
}

// scripts/lettering-film/cast/archive.js
var worn = /* @__PURE__ */ new Set();
var bytesOf = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
async function install(name, text) {
  if (casts[name]) return name;
  const damaged = () => new Error("This finish is damaged. Reload and try again.");
  let own, font, colours;
  try {
    own = JSON.parse(text);
    colours = bytesOf(own.colours);
    if (own.name !== name || !own.cast?.body || !own.face?.family || colours.length !== 384) throw damaged();
    if (!worn.has(own.face.family)) font = await new FontFace(own.face.family, bytesOf(own.face.font).buffer, { weight: "1 1000" }).load();
  } catch {
    throw damaged();
  }
  if (font) document.fonts.add(font);
  worn.add(own.face.family);
  casts[name] = { ...own.cast, family: `"${own.face.family}"`, ranges: own.face.ranges, colours };
  return name;
}
var missing = (name, text) => {
  const r = casts[name].ranges;
  return [...new Set(text)].filter((c) => {
    const k = c.codePointAt(0);
    return !/\s/.test(c) && !r.some((v, i) => i % 2 === 0 && k >= v && k <= r[i + 1]);
  }).join("");
};

// scripts/lettering-film/light.js
var unit2 = (x) => Math.min(1, Math.max(0, x));
var ease = (x) => unit2(x) ** 2 * (3 - 2 * unit2(x));
function ownLight(tone, flare) {
  const rgb = new Uint8Array(32 * 18 * 3);
  for (let y = 0; y < 18; y++) for (let x = 0; x < 32; x++) {
    const g = Math.exp(-((x - 9) ** 2 + (y - 4) ** 2 * 2) / 26), h = Math.exp(-((x - 25) ** 2 + (y - 12) ** 2 * 2) / 30);
    for (let c = 0; c < 3; c++) rgb[3 * (32 * y + x) + c] = 255 * unit2(0.05 + 0.1 * flare[c] + g * tone[c] * 0.95 + h * flare[c] * 0.5);
  }
  return { rgb };
}
var small;
function dots(source, x, y, w, h, across2, down, ground) {
  small ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (small.canvas.width !== across2 || small.canvas.height !== down) Object.assign(small.canvas, { width: across2, height: down });
  small.fillStyle = `rgb(${ground})`;
  small.fillRect(0, 0, across2, down);
  small.imageSmoothingQuality = "high";
  small.drawImage(source, x, y, w, h, 0, 0, across2, down);
  return small.getImageData(0, 0, across2, down).data;
}
function meter(source, width, height, ground) {
  const d = dots(source, 0, 0, width, height, 32, 18, ground);
  return { rgb: Uint8Array.from({ length: 1728 }, (_, i) => d[4 * Math.floor(i / 3) + i % 3]) };
}
var luma2 = (rgb) => (0.25 * rgb[0] + 0.59 * rgb[1] + 0.16 * rgb[2]) / 255;
function behindWords(source, box, ground) {
  const d = dots(source, ...box, 24, 12, ground), all = Float32Array.from({ length: 288 }, (_, i) => luma2(d.subarray(4 * i))).sort();
  let sum = 0;
  for (const v of all) sum += v;
  let high = 0;
  for (let i = 192; i < 288; i++) high += all[i];
  return 0.5 * (sum / 288) + 0.5 * (high / 96);
}
var need = (seen2) => ease((seen2 - 0.54) / 0.18);
var edgeFor = (seen2, letters) => ease((0.62 - Math.abs(seen2 - letters)) / 0.45);
var shadeFor = (seen2, letters) => ease((0.3 - Math.abs(seen2 - letters)) / 0.2) * ease((seen2 - 0.22) / 0.16);
var thinFor = (seen2) => ease((seen2 - 0.2) / 0.2);
var paintFor = (seen2) => ease((seen2 - 0.76) / 0.16);
function steady(seen2, step) {
  const r = Math.max(1, Math.round(0.8 / step)), n = seen2.length, at = (a, i) => a[Math.min(n - 1, Math.max(0, i))];
  const high = seen2.map((_, i) => {
    let v = 0;
    for (let k = -r; k <= r; k++) v = Math.max(v, need(at(seen2, i + k)));
    return v;
  });
  const calm = high.map((_, i) => {
    let s = 0, w = 0;
    for (let k = -r; k <= r; k++) {
      const q = r + 1 - Math.abs(k);
      s += q * at(high, i + k);
      w += q;
    }
    return s / w;
  });
  const lo = Math.min(...calm), hi = Math.max(...calm);
  if (hi - lo < 0.3) return () => hi;
  return (t) => {
    const x = t / step, i = Math.floor(x), q = ease(x - i);
    return at(calm, i) + (at(calm, i + 1) - at(calm, i)) * q;
  };
}

// scripts/lettering-film/listen.js
var unit3 = (x) => Math.min(1, Math.max(0, x));
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let r = 1, q = 0;
      for (let k = i; k < i + half; k++) {
        const xr = re[k + half] * r - im[k + half] * q, xi = re[k + half] * q + im[k + half] * r;
        re[k + half] = re[k] - xr;
        im[k + half] = im[k] - xi;
        re[k] += xr;
        im[k] += xi;
        const t = r * wr - q * wi;
        q = r * wi + q * wr;
        r = t;
      }
    }
  }
}
var quantile = (list, q) => {
  const s = Float32Array.from(list).sort();
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] || 0;
};
function listen(mono, rate, seconds = mono.length / rate) {
  const size = 2048, step = rate / 100, count = Math.max(1, Math.ceil(seconds * 100));
  const window = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / size));
  const bin = (hz) => Math.max(1, Math.round(hz * size / rate));
  const raw = { bass: new Float32Array(count), level: new Float32Array(count), air: new Float32Array(count) };
  const flux = new Float32Array(count), low = new Float32Array(count);
  const edges2 = Array.from({ length: 29 }, (_, i) => bin(35 * (15e3 / 35) ** (i / 28)));
  const past = [];
  const re = new Float64Array(size), im = new Float64Array(size);
  for (let f = 0; f < count; f++) {
    const from = Math.round(f * step) - size / 2;
    for (let i = 0; i < size; i++) {
      re[i] = (mono[from + i] || 0) * window[i];
      im[i] = 0;
    }
    fft(re, im);
    const power = (i) => (re[i] * re[i] + im[i] * im[i]) / (size * size / 16);
    const sum = (a, b) => {
      let s = 0;
      for (let i = bin(a); i <= Math.min(size / 2 - 1, bin(b)); i++) s += power(i);
      return Math.sqrt(s);
    };
    raw.bass[f] = sum(30, 160);
    raw.level[f] = sum(30, 14e3);
    raw.air[f] = sum(5e3, 14e3);
    const bands = new Float32Array(28);
    for (let b = 0; b < 28; b++) {
      let s = 0;
      const hi = Math.max(edges2[b] + 1, edges2[b + 1]);
      for (let i = edges2[b]; i < hi; i++) s += power(i);
      bands[b] = Math.log10(1e-7 + s);
    }
    const old = past[f - 3];
    if (old) for (let b = 0; b < 28; b++) {
      const up = Math.max(0, bands[b] - Math.max(old[b], past[f - 2][b] - 0.15));
      flux[f] += up / 28;
      if (b < 7) low[f] += up / 7;
    }
    past.push(bands);
  }
  const scaled = {};
  for (const key2 of ["bass", "level", "air"]) {
    const top2 = Math.max(quantile(raw[key2], 0.95), key2 === "level" ? 4e-3 : 15e-4);
    scaled[key2] = raw[key2].map((v) => unit3(v / top2) ** 0.8);
  }
  const loud = (f) => unit3(raw.level[f] / Math.max(4e-3, 0.25 * quantile(raw.level, 0.95)));
  const rise = flux.map((v, f) => (v + 0.6 * low[f]) * loud(Math.min(count - 1, f + 3)));
  const top = Math.max(0.12, quantile(rise, 0.99));
  const beats = [];
  for (let f = 1; f < count - 1; f++) {
    if (rise[f] < rise[f - 1] || rise[f] < rise[f + 1]) continue;
    let sum = 0, n = 0;
    for (let k = Math.max(0, f - 40); k < Math.min(count, f + 40); k++) {
      sum += rise[k];
      n++;
    }
    if (rise[f] < 1.7 * sum / n + 0.13 * top) continue;
    const force = unit3(rise[f] / top), last = beats.at(-1), at = f / 100;
    if (last && at - last.at < 0.16) {
      if (force > last.force) beats[beats.length - 1] = { at, force };
      continue;
    }
    beats.push({ at, force });
  }
  return { rate: 100, seconds, ...scaled, beats };
}
function perform(heard, frames, fps, react = 1) {
  const out = {
    bass: new Float32Array(frames),
    level: new Float32Array(frames),
    air: new Float32Array(frames),
    flash: new Float32Array(frames),
    clock: new Float32Array(frames),
    wave: new Float32Array(frames),
    force: new Float32Array(frames),
    kick: new Float32Array(frames),
    beats: heard?.beats ?? [],
    crests: []
  };
  const beats = out.beats;
  const chosen = [];
  for (const b of beats.filter((b2) => b2.force >= 0.3).sort((x, y) => y.force - x.force || x.at - y.at)) if (chosen.every((c) => Math.abs(c.at - b.at) >= 0.5)) chosen.push(b);
  chosen.sort((x, y) => x.at - y.at);
  const flashes = [];
  for (const b of [...beats].sort((x, y) => y.force - x.force || x.at - y.at)) if (flashes.every((c) => Math.abs(c.at - b.at) >= 0.34)) flashes.push(b);
  flashes.sort((x, y) => x.at - y.at);
  for (const [i, b] of chosen.entries()) {
    const long = Math.min(1.05, chosen[i + 1] ? chosen[i + 1].at - b.at : 1.05);
    out.crests.push({ at: b.at - 0.12 * long, long, force: unit3(0.35 + 0.75 * b.force) });
  }
  const read = (band, t) => {
    const x = t * 100, i = Math.min(band.length - 1, Math.floor(x)), j = Math.min(band.length - 1, i + 1);
    return band[i] + (band[j] - band[i]) * (x - Math.floor(x));
  };
  let clock = 0, bass = 0, level = 0, air = 0;
  const follow = (v, to, up, down) => v + (to - v) * (1 - Math.exp(-(to > v ? up : down) / fps));
  for (let f = 0; f < frames; f++) {
    const t = f / fps;
    if (heard) {
      bass = follow(bass, read(heard.bass, t), 40, 9);
      level = follow(level, read(heard.level, t), 20, 6);
      air = follow(air, read(heard.air, t), 40, 9);
      out.bass[f] = react * bass;
      out.level[f] = react * level;
      out.air[f] = react * air;
      for (const b of flashes) {
        const since = t + 0.5 / fps - b.at;
        if (since < 0) break;
        if (since < 1) {
          out.flash[f] = Math.max(out.flash[f], react * b.force * Math.exp(-since * 8.7));
          out.kick[f] = Math.max(out.kick[f], react * b.force * Math.exp(-since * 7));
        }
      }
      const c = out.crests.findLast((c2) => c2.at <= t + 0.5 / fps);
      if (c && t < c.at + c.long) {
        out.wave[f] = Math.max(1e-3, (t - c.at) / c.long);
        out.force[f] = react * c.force;
      }
      clock += (0.93 + 0.55 * react * level) / fps;
    } else clock += 1 / fps;
    out.clock[f] = clock;
  }
  return out;
}

// scripts/lettering-film/cloth.js
var unit4 = (x) => Math.min(1, Math.max(0, x));
var ease2 = (x) => unit4(x) ** 2 * (3 - 2 * unit4(x));
var back = (x) => {
  const k = unit4(x) - 1;
  return 1 + 2.4 * k ** 3 + 1.4 * k ** 2;
};
var noise = (i, k) => {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
var sheet = (w, h) => {
  const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
  return [c, c.getContext("2d", { willReadFrequently: true })];
};
var parts2 = (row) => typeof Intl !== "undefined" && Intl.Segmenter ? Array.from(new Intl.Segmenter(void 0, { granularity: "grapheme" }).segment(row), (s) => s.segment) : [...row];
var seen = /* @__PURE__ */ new Map();
function coloured(part, family) {
  if (/^[\u0000-\u024f]*$/.test(part)) return false;
  const key2 = family + part;
  if (!seen.has(key2)) {
    const [, g] = sheet(48, 48);
    Object.assign(g, { font: `800 32px ${family}`, fillStyle: "#fff", textBaseline: "alphabetic" });
    g.fillText(part, 4, 36);
    const d = g.getImageData(0, 0, 48, 48).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128 && Math.min(d[i], d[i + 1], d[i + 2]) < 200) n++;
    seen.set(key2, n > 12);
  }
  return seen.get(key2);
}
async function cutWords(lettering, { rows, font, family, em, finish, material, color, signal }) {
  const [, g0] = sheet(8, 8);
  g0.font = `800 100px ${family}`;
  const wide = Math.max(...rows.map((r) => g0.measureText(r).width)) / 100, across2 = wide + 0.7, down = 1.12 * (rows.length - 1) + 2.2, size = Math.min(1, 2040 / (em * Math.max(across2, down)));
  em *= size;
  const lead = 1.12 * em, pad = Math.ceil(em * 0.3), css = `800 ${em}px ${family}`, w = Math.max(64, Math.ceil(wide * em) + 2 * pad), h = Math.max(64, Math.ceil(lead * (rows.length - 1) + 1.5 * em) + 2 * pad);
  const page = (letters2) => ({ letters: size === 1 ? letters2 : letters2.map((l) => ({ ...l, x: l.x / size, y: l.y / size, w: l.w / size, h: l.h / size })), width: w / size, height: h / size, finish, em: em / size });
  const [, ink] = sheet(w, h);
  Object.assign(ink, { font: css, textBaseline: "alphabetic", fillStyle: "#000" });
  const marks = [], emoji = [];
  let count = 0;
  rows.forEach((row, j) => {
    Object.assign(ink, { direction: "ltr", textAlign: "left" });
    const both = rightward(row) ? bothWays(row, (t) => ink.measureText(t).width) : null;
    const at = (w - (both?.width ?? ink.measureText(row).width)) / 2, y = pad + 1.05 * em + j * lead, own = !!both || parts2(row).some((p) => coloured(p, family));
    if (!own) ink.fillText(row, at, y);
    let done = "";
    for (const { text: part, x: from, width } of both?.marks ?? parts2(row).map((text) => ({ text }))) {
      const x = at + (from ?? ink.measureText(done).width), wide2 = width ?? ink.measureText(part).width;
      done += part;
      if (!part.trim()) continue;
      ink.direction = rightward(part) ? "rtl" : "ltr";
      const turn = count++;
      if (coloured(part, family)) emoji.push({ part, x, y, wide: wide2, turn });
      else {
        if (own) ink.fillText(part, x, y);
        marks.push({ part, x, y, wide: wide2, turn });
      }
    }
  });
  const place = (turn) => count > 1 ? turn / (count - 1) : 0;
  const stickers = emoji.map(({ part, x, y, wide: wide2, turn }) => {
    const edge = Math.ceil(0.12 * em), a = Math.ceil(wide2) + 2 * edge, b = Math.ceil(1.35 * em) + 2 * edge, [c, g] = sheet(a, b);
    Object.assign(g, { font: css, textBaseline: "alphabetic", fillStyle: "#fff", shadowColor: "rgba(0,0,0,.45)", shadowBlur: 0.05 * em, shadowOffsetY: 0.025 * em });
    g.fillText(part, edge, edge + 1.05 * em);
    return { canvas: c, x: x - edge - w / 2, y: y - 1.05 * em - edge - h / 2, w: a, h: b, at: place(turn) };
  });
  if (!marks.length) return page(stickers);
  const picture2 = await lettering.cutout({ words: ink.getImageData(0, 0, w, h), font, em, finish, material, color, signal });
  const k = 4, W = Math.ceil(w / k), H = Math.ceil(h / k), who = new Int16Array(W * H).fill(-1), far = new Float32Array(W * H).fill(1e6), [, m] = sheet(W, H);
  m.scale(1 / k, 1 / k);
  m.font = css;
  m.textBaseline = "alphabetic";
  marks.forEach((mark, i) => {
    m.clearRect(0, 0, w, h);
    m.direction = rightward(mark.part) ? "rtl" : "ltr";
    m.textAlign = "left";
    m.fillText(mark.part, mark.x, mark.y);
    const d = m.getImageData(0, 0, W, H).data;
    for (let p = 0; p < W * H; p++) if (d[4 * p + 3] > 100) {
      who[p] = i;
      far[p] = 0;
    }
  });
  for (let turn = 0; turn < 2; turn++) for (let s = 0; s < W * H; s++) {
    const p = turn ? W * H - 1 - s : s, x = p % W, y = p / W | 0, d = turn ? 1 : -1;
    for (const [i, j, c] of [[d, 0, 1], [0, d, 1], [d, d, 1.42], [-d, d, 1.42]]) {
      const X = x + i, Y = y + j;
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      const q = Y * W + X;
      if (far[q] + c < far[p]) {
        far[p] = far[q] + c;
        who[p] = who[q];
      }
    }
  }
  const box = marks.map(() => [w, h, 0, 0]), px = picture2.data;
  for (let p = 0; p < w * h; p++) if (px[4 * p + 3] > 2) {
    const x = p % w, y = p / w | 0, b = box[who[(y / k | 0) * W + (x / k | 0)]];
    if (!b) continue;
    if (x < b[0]) b[0] = x;
    if (x > b[2]) b[2] = x;
    if (y < b[1]) b[1] = y;
    if (y > b[3]) b[3] = y;
  }
  const letters = marks.map((mark, i) => {
    const [x0, y0, x1, y1] = box[i], a = Math.max(1, x1 - x0 + 1), b = Math.max(1, y1 - y0 + 1), [c, g] = sheet(a, b), out = g.createImageData(a, b);
    for (let y = 0; y < b; y++) for (let x = 0; x < a; x++) {
      const X = x + x0, Y = y + y0;
      if (who[(Y / k | 0) * W + (X / k | 0)] === i) out.data.set(px.subarray(4 * (Y * w + X), 4 * (Y * w + X) + 4), 4 * (y * a + x));
    }
    g.putImageData(out, 0, 0);
    return { canvas: c, x: x0 - w / 2, y: y0 - h / 2, w: a, h: b, at: place(mark.turn) };
  });
  return page([...letters, ...stickers]);
}
function lightOfLetters(page) {
  let sum = [0, 0, 0], n = 0;
  for (const { canvas } of page.letters) {
    const d = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < d.length; i += 28) if (d[i + 3] > 200) {
      n++;
      for (let c = 0; c < 3; c++) sum[c] += d[i + c];
    }
  }
  return sum.map((v) => v / Math.max(1, n));
}
function edged(page, rgb, strength) {
  if (strength < 0.02) return page;
  const deep = rgb.map((v) => Math.round(v * 0.3)), pad = Math.ceil(0.16 * page.em), ink = (a) => `rgba(${deep},${(a * strength).toFixed(3)})`;
  return { ...page, letters: page.letters.map((l) => {
    const [canvas, g] = sheet(Math.ceil(l.w) + 2 * pad, Math.ceil(l.h) + 2 * pad), lay2 = (style) => {
      Object.assign(g, style);
      g.drawImage(l.canvas, pad, pad, l.w, l.h);
    };
    lay2({ shadowColor: ink(0.55), shadowBlur: 0.09 * page.em, shadowOffsetY: 0.03 * page.em });
    lay2({ shadowColor: ink(0.95), shadowBlur: 0.022 * page.em, shadowOffsetY: 0 });
    lay2({ shadowColor: "transparent" });
    return { ...l, canvas, x: l.x - pad, y: l.y - pad, w: canvas.width, h: canvas.height };
  }) };
}
function drawWords(ctx, page, cx, cy, { enter, exit, sway = null, kick = 0 }) {
  const { letters, finish, em } = page, n = letters.length, each = Math.max(0.18, Math.min(1, 2.2 / n));
  letters.forEach((l, i) => {
    const come = unit4((enter - l.at * (1 - each)) / each), go = unit4((exit - l.at * (1 - each)) / each);
    if (come <= 0 || go >= 1) return;
    let size = 1 + kick, turn = 0, dy = 0, alpha = 1;
    const side = noise(i, 1) - 0.5;
    if (finish === "patch") {
      size *= 1 + 0.7 * (1 - back(come));
      turn = 0.5 * side * (1 - ease2(come));
      alpha = ease2(come * 3);
    } else if (finish === "inlay") {
      dy = -0.35 * em * (1 - ease2(come)) ** 2;
      alpha = ease2(come * 1.6);
    }
    if (finish !== "thread" && go > 0) {
      dy += 0.9 * em * go * go;
      turn += 1.1 * side * go * go;
      alpha *= 1 - ease2(go * 1.15 - 0.15);
    }
    if (sway != null) {
      turn += 0.035 * Math.sin(2 * Math.PI * (sway + noise(i, 2)));
      dy += 0.012 * em * Math.sin(2 * Math.PI * (sway + noise(i, 3)));
    }
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx + l.x + l.w / 2, cy + l.y + l.h / 2);
    ctx.rotate(turn);
    ctx.scale(size, size);
    ctx.translate(0, dy);
    if (finish === "thread" && (come < 1 || go > 0)) {
      let edge = function(k) {
        return -l.w / 2 - 0.3 * em + k * (l.w + 0.6 * em);
      };
      const teeth = Math.max(6, Math.round(l.h / (em * 0.045))), from = go > 0 ? edge(go) : -l.w, to = go > 0 ? l.w : edge(come), h = l.h / teeth;
      ctx.beginPath();
      for (let j = 0; j < teeth; j++) {
        const slip = (noise(j + 31 * i, 4) - 0.5) * 0.22 * em + (j / teeth - 0.5) * 0.25 * em, a = go > 0 ? from + slip : from, b = go > 0 ? to : to + slip;
        if (b > a) ctx.rect(a, -l.h / 2 + j * h, b - a, h + 0.5);
      }
      ctx.clip();
    }
    ctx.drawImage(l.canvas, -l.w / 2, -l.h / 2, l.w, l.h);
    ctx.restore();
  });
}

// scripts/lettering-film/webm.js
var OPEN = /* @__PURE__ */ new Set([408125543, 357149030, 374648427, 174, 224, 524531317, 160]);
function readWebm(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), tracks = [], samples = [];
  if (bytes.length < 64 || v.getUint32(0) !== 440786851) throw new Error("not a WebM");
  const number = (at, size) => {
    let n = 0;
    for (let i = 0; i < size; i++) n = n * 256 + bytes[at + i];
    return n;
  };
  let scale = 1e6, length = 0, cluster = 0, video = null, sound = null;
  for (let at = 0; at + 2 <= bytes.length; ) {
    const a = Math.clz32(bytes[at]) - 23, id = number(at, a);
    at += a;
    if (a > 4 || at >= bytes.length) break;
    const b = Math.clz32(bytes[at]) - 23;
    if (b > 8 || at + b > bytes.length) break;
    let size = bytes[at] & 255 >> b, endless = size === 255 >> b;
    for (let i = 1; i < b; i++) {
      size = size * 256 + bytes[at + i];
      endless &&= bytes[at + i] === 255;
    }
    at += b;
    if (id === 174) tracks.push({});
    if (OPEN.has(id)) continue;
    if (endless || at + size > bytes.length) break;
    const track = tracks.at(-1), text = () => String.fromCharCode(...bytes.subarray(at, at + size));
    if (id === 2807729) scale = number(at, size);
    else if (id === 17545) length = size === 4 ? v.getFloat32(at) : size === 8 ? v.getFloat64(at) : 0;
    else if (id === 215) track.number = number(at, size);
    else if (id === 131) track.kind = number(at, size);
    else if (id === 134) track.codec = text();
    else if (id === 176) track.width = number(at, size);
    else if (id === 186) track.height = number(at, size);
    else if (id === 21440) track.clear = number(at, size);
    else if (id === 28032) track.packed = true;
    else if (id === 231) cluster = number(at, size);
    else if (id === 251 && samples.length) samples.at(-1).sync = false;
    else if (id === 163 || id === 161) {
      video ??= tracks.find((t) => t.kind === 1);
      const n = Math.clz32(bytes[at]) - 23, whose = number(at, n) - 2 ** (7 * n), flags = bytes[at + n + 2];
      if (n > 8 || size < n + 3) break;
      if (sound == null && tracks.some((t) => t.kind === 2 && t.number === whose)) sound = (cluster + v.getInt16(at + n)) * scale / 1e3;
      if (whose === video?.number) {
        if (flags & 6) throw new Error("laced");
        samples.push({ pts: (cluster + v.getInt16(at + n)) * scale / 1e3, offset: at + n + 3, size: size - n - 3, sync: id === 161 || !!(flags & 128) });
      }
    }
    at += size;
  }
  const codec = { V_VP8: "vp8", V_VP9: "vp09.00.10.08" }[video?.codec];
  if (!codec || video.packed || video.clear || !video.width || !video.height || samples.length < 2 || !samples[0].sync) throw new Error("not a WebM to read here");
  const first = samples[0].pts, last = samples.at(-1).pts, step = (last - first) / (samples.length - 1);
  return { config: { codec }, width: video.width, height: video.height, samples, start: first, late: sound == null ? 0 : (sound - first) / 1e6, seconds: Math.max(length * scale / 1e3 - first, last - first + step) / 1e6 };
}

// scripts/lettering-film/media.js
var UNREADABLE = "Couldn’t read the connected video. Try another one.";
var sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
function within(promise, ms, signal, message = UNREADABLE) {
  return new Promise((ok, no) => {
    const stop = () => end(no, signal.reason), late = setTimeout(() => end(no, new Error(message)), ms);
    const end = (f, v) => {
      clearTimeout(late);
      signal?.removeEventListener("abort", stop);
      f(v);
    };
    if (signal?.aborted) return stop();
    signal?.addEventListener("abort", stop);
    promise.then((v) => end(ok, v), (e) => end(no, e));
  });
}
function boxes(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const inside2 = ({ from, to }) => {
    const all = [];
    for (let at = from; at + 8 <= to; ) {
      let size = v.getUint32(at), head = 8;
      if (size === 1 && at + 16 <= to) {
        size = Number(v.getBigUint64(at + 8));
        head = 16;
      } else if (size === 0) size = to - at;
      if (size < head || at + size > to) break;
      all.push({ kind: String.fromCharCode(...bytes.subarray(at + 4, at + 8)), from: at + head, to: at + size });
      at += size;
    }
    return all;
  };
  const find = (box, ...path) => path.reduce((b, kind) => b && inside2(b).find((x) => x.kind === kind), box), movie = find({ from: 0, to: bytes.length }, "moov");
  const tracks = (kind) => inside2(movie ?? { from: 0, to: 0 }).filter((b) => {
    const what = b.kind === "trak" && find(b, "mdia", "hdlr");
    return what && String.fromCharCode(...bytes.subarray(what.from + 8, what.from + 12)) === kind;
  });
  return { v, find, movie, tracks };
}
function turnsOf(bytes) {
  const { v, find, tracks } = boxes(bytes), [track] = tracks("vide"), head = track && find(track, "tkhd");
  const turn = head && head.to - head.from >= 44 ? ["1,0,0,1", "0,1,-1,0", "-1,0,0,-1", "0,-1,1,0"].indexOf([0, 4, 12, 16].map((i) => v.getInt32(head.to - 44 + i) / 65536).join()) : -1;
  if (turn < 0) throw new Error(UNREADABLE);
  return turn;
}
function pauseOf(bytes) {
  const { v, find, movie, tracks } = boxes(bytes), [track] = tracks("soun"), list = track && find(track, "edts", "elst"), head = movie && find(movie, "mvhd");
  if (!list || !head) return 0;
  const long = v.getUint8(list.from) === 1, scale = v.getUint32(head.from + (v.getUint8(head.from) === 1 ? 20 : 12));
  let sum = 0;
  for (let i = 0, at = list.from + 8; i < v.getUint32(list.from + 4) && at + (long ? 20 : 12) <= list.to; i++, at += long ? 20 : 12) {
    if (v.getInt32(at + (long ? 12 : 4)) !== -1) break;
    sum += long ? Number(v.getBigUint64(at)) : v.getUint32(at);
  }
  return sum / scale || 0;
}
function sounds(bytes) {
  if (bytes[0] === 26) return /A_[A-Z]/.test(String.fromCharCode(...bytes.subarray(0, 65536)));
  const { movie, tracks } = boxes(bytes);
  return !movie || tracks("soun").length > 0;
}
var Clip = class _Clip {
  static async open(bytes, mp4, signal) {
    const clip = new _Clip();
    clip.signal = signal;
    if (bytes[0] === 26) {
      const film2 = readWebm(bytes);
      Object.assign(clip, { bytes, ...film2, turns: 0, scale: 1, fps: film2.samples.length / film2.seconds, audio: null });
    } else clip.unpack(bytes, mp4);
    if (!(await VideoDecoder.isConfigSupported(clip.config)).supported) throw new Error("this browser cannot read that clip");
    clip.rewind();
    try {
      await clip.at(0);
    } catch (e) {
      clip.close();
      throw e;
    }
    return clip;
  }
  unpack(bytes, mp4) {
    const tracks = mp4.parseMp4(bytes, true).tracks, v = tracks.find((t) => t.kind === "video"), cfg = v?.codecCfg;
    if (!cfg || String.fromCharCode(...cfg.subarray(4, 8)) !== "avcC") throw new Error("needs an H.264 MP4");
    const turns = v.transformed ? turnsOf(bytes) : 0, lying = turns % 2 === 1;
    let dts = 0;
    const samples = v.samples.map((s) => {
      const pts = dts + s.cts;
      dts += s.dur;
      return { ...s, pts };
    });
    const start2 = Math.max(v.edit?.start ?? 0, Math.min(...samples.map((s) => s.pts)));
    const end = Math.min(v.edit?.end ?? Infinity, Math.max(...samples.map((s) => s.pts + s.dur)));
    Object.assign(this, {
      bytes,
      samples,
      start: start2,
      scale: 1e6 / v.timescale,
      turns,
      width: lying ? v.height : v.width,
      height: lying ? v.width : v.height,
      seconds: (end - start2) / v.timescale,
      fps: v.timescale * samples.length / samples.reduce((n, s) => n + s.dur, 0),
      config: { codec: "avc1." + [...cfg.subarray(9, 12)].map((b) => b.toString(16).padStart(2, "0")).join(""), description: cfg.subarray(8) }
    });
    try {
      this.audio = mp4.parseMp4(bytes).tracks.find((t) => t.kind === "audio" && !t.edit?.complex && /^(mp4a|Opus)$/.test(String.fromCharCode(...t.stsdRaw.subarray(20, 24))));
    } catch {
      this.audio = null;
    }
  }
  rewind() {
    this.close();
    this.shown = null;
    this.queue = [];
    this.next = 0;
    this.done = this.flushed = false;
    this.failure = null;
    this.decoder = new VideoDecoder({ output: (f) => {
      this.queue.push(f);
      this.wake?.();
    }, error: (e) => {
      this.failure = e;
      this.wake?.();
    } });
    this.decoder.configure(this.config);
    this.decoder.ondequeue = () => this.wake?.();
  }
  // The picture on screen at time t, the right way up. Ask in rising order. After the end it holds the last one.
  async at(t) {
    const picture2 = await this.frame(t);
    if (!this.turns) return picture2;
    if (this.shown !== picture2) {
      const { width: w, height: h, turns } = this, [a, b] = turns % 2 ? [h, w] : [w, h];
      this.upright ??= Object.assign(document.createElement("canvas"), { width: w, height: h }).getContext("2d", { alpha: false });
      this.upright.setTransform(1, 0, 0, 1, w / 2, h / 2);
      this.upright.rotate(turns * Math.PI / 2);
      this.upright.drawImage(picture2, -a / 2, -b / 2, a, b);
      this.shown = picture2;
    }
    return this.upright.canvas;
  }
  async frame(t) {
    const us = Math.round(t * 1e6) + 500, q = this.queue;
    for (let idle = 0, was = ""; ; ) {
      this.signal?.throwIfAborted();
      if (this.failure) throw new Error(UNREADABLE);
      const now = [this.next, q.length, q[0]?.timestamp, this.decoder.decodeQueueSize].join();
      if (now !== was) {
        was = now;
        idle = 0;
      } else if (++idle > 150) throw new Error(UNREADABLE);
      while (q.length > 1 && q[1].timestamp <= us) q.shift().close();
      if (q.length > 1 || this.done && q.length) return q[0];
      if (this.done) throw new Error(UNREADABLE);
      const waiting = new Promise((r) => {
        this.wake = r;
        setTimeout(r, 200);
      });
      if (this.next < this.samples.length) {
        if (this.decoder.decodeQueueSize < 6 && q.length < 6) {
          const s = this.samples[this.next++];
          this.decoder.decode(new EncodedVideoChunk({ type: s.sync ? "key" : "delta", timestamp: Math.round((s.pts - this.start) * this.scale), data: this.bytes.subarray(s.offset, s.offset + s.size) }));
          continue;
        }
      } else if (!this.flushed) {
        this.flushed = true;
        const own = this.decoder;
        own.flush().then(() => {
          if (own === this.decoder) this.done = true;
          this.wake?.();
        }, (e) => {
          if (own === this.decoder) this.failure = e;
          this.wake?.();
        });
      }
      await waiting;
    }
  }
  close() {
    this.queue?.forEach((f) => f.close());
    this.queue = [];
    if (this.decoder && this.decoder.state !== "closed") this.decoder.close();
  }
};
var PlayedClip = class _PlayedClip {
  static async open(blob, signal) {
    const clip = new _PlayedClip(), v = clip.video = document.createElement("video");
    clip.signal = signal;
    Object.assign(v, { muted: true, playsInline: true, preload: "auto", crossOrigin: "anonymous", src: clip.url = typeof blob === "string" ? blob : URL.createObjectURL(blob) });
    const told = (event) => within(new Promise((ok, no) => {
      v["on" + event] = ok;
      v.onerror = () => no(new Error(UNREADABLE));
    }), 3e4, signal);
    try {
      await told("loadeddata");
      if (!Number.isFinite(v.duration)) {
        const end = told("durationchange");
        v.currentTime = 1e9;
        await end;
        if (!Number.isFinite(v.duration)) throw new Error(UNREADABLE);
      }
    } catch (e) {
      clip.close();
      throw e;
    }
    return Object.assign(clip, { width: v.videoWidth, height: v.videoHeight, seconds: v.duration, fps: 30 });
  }
  rewind() {
  }
  async at(t) {
    const v = this.video, to = Math.min(t + 1e-3, Math.max(0, v.duration - 1e-3));
    let id, soon;
    if (v.error) throw new Error(UNREADABLE);
    if (Math.abs(v.currentTime - to) > 1e-4) try {
      await within(new Promise((ok, no) => {
        id = v.requestVideoFrameCallback?.(ok);
        v.onerror = () => no(new Error(UNREADABLE));
        v.onseeked = () => {
          soon = setTimeout(ok, 60);
        };
        v.currentTime = to;
      }), 1e4, this.signal);
    } finally {
      clearTimeout(soon);
      v.onseeked = v.onerror = null;
      if (id) v.cancelVideoFrameCallback(id);
    }
    return v;
  }
  close() {
    this.video.onerror = null;
    this.video.removeAttribute("src");
    this.video.load();
    URL.revokeObjectURL(this.url);
  }
};
var codecs = ["avc1.64002A", "avc1.4D002A", "avc1.42E034"];
async function pickEncoder(width, height, fps, bitrate, list = codecs) {
  if (!globalThis.VideoEncoder || !globalThis.VideoFrame) return null;
  for (const codec of list) {
    const config = { codec, width, height, framerate: fps, bitrate, hardwareAcceleration: "prefer-software", latencyMode: "quality", avc: { format: "avc" } };
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
    } catch {
    }
  }
  return null;
}
var Mp4File = class {
  constructor(config, mp4, signal) {
    Object.assign(this, { config, mp4, signal, samples: [], bytes: 0, failure: null });
    const failed = (why) => {
      this.failure ??= Object.assign(new Error(why), { encoder: true });
      this.wake?.();
    };
    this.failed = failed;
    this.encoder = new VideoEncoder({ error: (e) => failed(e.message), output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) this.description = new Uint8Array(meta.decoderConfig.description);
      if (Math.abs(chunk.timestamp - Math.round(this.samples.length * 1e6 / config.framerate)) > 1) failed("Unexpected encoder frame order");
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      this.samples.push({ data, sync: chunk.type === "key" });
      this.bytes += data.length;
      this.wake?.();
    } });
    try {
      this.encoder.configure(config);
    } catch (e) {
      failed(e.message);
    }
    this.encoder.ondequeue = () => this.wake?.();
  }
  async add(canvas, i, key2) {
    if (this.failure) throw this.failure;
    const { framerate: fps } = this.config, at = (n) => Math.round(n * 1e6 / fps);
    const frame = new VideoFrame(canvas, { timestamp: at(i), duration: at(i + 1) - at(i), alpha: "discard" });
    try {
      this.encoder.encode(frame, { keyFrame: key2 });
    } finally {
      frame.close();
    }
    for (let idle = 0, was = -1; this.encoder.encodeQueueSize > 4 && !this.failure; ) {
      this.signal?.throwIfAborted();
      if (was !== this.samples.length) {
        was = this.samples.length;
        idle = 0;
      } else if (++idle > 60) this.failed("the encoder stopped");
      await new Promise((r) => {
        this.wake = r;
        setTimeout(r, 500);
      });
    }
    if (this.failure) throw this.failure;
  }
  // audio: { track, bytes } copied from another MP4 without touching it, or from encodeSound.
  async finish(frames, audio) {
    await within(this.encoder.flush(), 6e4, this.signal, "the encoder stopped").catch((e) => {
      if (e.name === "AbortError" && this.signal?.aborted) throw e;
      this.failed(e.message);
    });
    this.close();
    if (!this.failure && (this.samples.length !== frames || !this.description)) this.failed("the encoder lost pictures");
    if (this.failure) throw this.failure;
    const { box, fullbox, u16, u32, writeMp4 } = this.mp4.writer, { width, height, framerate } = this.config, scale = framerate * 512;
    const avc1 = box("avc1", new Uint8Array(6), u16(1), new Uint8Array(16), u16(width), u16(height), u32(4718592), u32(4718592), u32(0), u16(1), new Uint8Array(32), u16(24), u16(65535), box("avcC", this.description));
    const buffers = this.samples.map((s) => s.data);
    const tracks = [{ kind: "video", width, height, timescale: scale, stsdRaw: fullbox("stsd", 0, 0, u32(1), avc1), samples: this.samples.map((s, i) => ({ bufIdx: i, offset: 0, size: s.data.length, dur: 512, cts: 0, sync: s.sync })) }];
    if (audio) {
      const start2 = audio.track.edit?.start || 0, from = buffers.push(audio.bytes) - 1, room = frames / framerate * audio.track.timescale + start2;
      let at = 0;
      const samples = [];
      for (const s of audio.track.samples) {
        if (at >= room) break;
        samples.push({ ...s, bufIdx: from });
        at += s.dur;
      }
      tracks.push({ kind: "audio", timescale: audio.track.timescale, stsdRaw: audio.track.stsdRaw, start: start2, samples });
    }
    return writeMp4(buffers, tracks, true);
  }
  close() {
    if (this.encoder.state !== "closed") this.encoder.close();
  }
};
var SILENT = ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
var LOUD = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1.42E01E,opus", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
var recordable = (sound) => HTMLCanvasElement.prototype.captureStream && (sound ? LOUD : SILENT).find((m) => globalThis.MediaRecorder?.isTypeSupported(m));
async function record(canvas, frames, fps, show, { signal, progress, bitrate, voice } = {}) {
  const mime = recordable(!!voice), message = voice ? "This browser can’t add the sound." : "This browser can’t save this video.";
  if (!mime) throw new Error(message);
  const stream = canvas.captureStream(0), [track] = stream.getVideoTracks(), chunks = [], tick = () => (track.requestFrame ? track : stream).requestFrame();
  let ac, src, rec;
  try {
    await show(0);
    if (voice) {
      ac = new AudioContext();
      await within(ac.resume(), 1500, signal).catch(() => signal?.throwIfAborted());
      const to = ac.createMediaStreamDestination();
      src = ac.createBufferSource();
      src.buffer = voice;
      src.connect(to);
      stream.addTrack(to.stream.getAudioTracks()[0]);
    }
    rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.max(3e6, bitrate) });
    rec.ondataavailable = (e) => e.data?.size && chunks.push(e.data);
    const stopped = new Promise((ok, no) => {
      rec.onstop = ok;
      rec.onerror = (e) => no(new Error(message, { cause: e.error }));
    });
    stopped.catch(() => {
    });
    rec.start();
    src?.start();
    tick();
    const began = performance.now();
    for (let i = 1; i < frames; i++) {
      signal?.throwIfAborted();
      await show(i);
      await sleep(began + i * 1e3 / fps - performance.now());
      tick();
      progress?.(i / frames);
    }
    await sleep(1e3 / fps + 60);
    rec.stop();
    await within(stopped, 3e4, signal, message);
    return { blob: new Blob(chunks, { type: mime.split(";")[0] }) };
  } finally {
    if (rec && rec.state !== "inactive") rec.stop();
    for (const t of stream.getTracks()) t.stop();
    ac?.close().catch(() => {
    });
  }
}
var RATE = 48e3;
var OPUS = { codec: "opus", sampleRate: RATE, numberOfChannels: 2, bitrate: 16e4 };
var soundWritable = async () => !!globalThis.AudioEncoder && !!document.createElement("video").canPlayType('video/mp4;codecs="avc1.42E01E,opus"') && !!(await AudioEncoder.isConfigSupported(OPUS).catch(() => null))?.supported;
async function encodeSound(cut, { box, fullbox, u16, u32 }, signal) {
  if (!await soundWritable()) return null;
  const data = [], samples = [], many = Math.ceil(cut.length / 960);
  let failure, skip, size = 0;
  const encoder = new AudioEncoder({ error: (e) => {
    failure = e;
  }, output(chunk, meta) {
    const head = meta?.decoderConfig?.description;
    if (head) skip = ArrayBuffer.isView(head) ? new DataView(head.buffer, head.byteOffset).getUint16(10, true) : new DataView(head).getUint16(10, true);
    if (samples.length >= many) return;
    const piece = new Uint8Array(chunk.byteLength);
    chunk.copyTo(piece);
    data.push(piece);
    samples.push({ offset: size, size: piece.length, dur: Math.min(960, cut.length - samples.length * 960), cts: 0, sync: true });
    size += piece.length;
  } });
  try {
    encoder.configure(OPUS);
    const pcm = new Float32Array(1920);
    for (let at = 0; at < cut.length && !failure; at += 960) {
      for (let idle = 0; encoder.encodeQueueSize >= 32 && !failure; idle++) {
        signal?.throwIfAborted();
        if (idle > 6e3) return null;
        await sleep(5);
      }
      pcm.fill(0);
      for (let c = 0; c < 2; c++) cut.copyFromChannel(pcm.subarray(960 * c, 960 * c + 960), c, at);
      const piece = new AudioData({ format: "f32-planar", sampleRate: RATE, numberOfFrames: 960, numberOfChannels: 2, timestamp: at * 1e6 / RATE, data: pcm });
      try {
        encoder.encode(piece);
      } finally {
        piece.close();
      }
    }
    if (!failure) await within(encoder.flush(), 3e4, signal);
  } catch (e) {
    signal?.throwIfAborted();
    failure ??= e;
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
  if (failure || skip == null || samples.length !== many) return null;
  const bytes = new Uint8Array(size);
  data.forEach((piece, i) => bytes.set(piece, samples[i].offset));
  const entry = box("Opus", new Uint8Array(6), u16(1), new Uint8Array(8), u16(2), u16(16), u32(0), u32(RATE * 65536), box("dOps", Uint8Array.of(0, 2), u16(skip), u32(RATE), u16(0), Uint8Array.of(0)));
  return { bytes, track: { timescale: RATE, stsdRaw: fullbox("stsd", 0, 0, u32(1), entry), samples } };
}
async function decodeSound(bytes, start2 = 0, seconds = Infinity, { late = 0, own = false } = {}) {
  const all = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(bytes.slice().buffer);
  const from = Math.round((start2 - late) * RATE), length = Math.max(1, Math.min(all.length - from, Math.round(seconds * RATE)));
  const cut = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: RATE });
  for (let c = 0; c < 2; c++) {
    const part = new Float32Array(length);
    part.set(all.getChannelData(Math.min(c, all.numberOfChannels - 1)).subarray(Math.max(0, from), Math.max(0, from + length)), Math.max(0, -from));
    if (from > 0 && !own) for (let i = 0; i < 384 && i < length; i++) part[i] *= i / 384;
    const out = Math.min(0.6 * RATE, length / 6) | 0;
    if (from + length < all.length - 1 && !own) for (let i = 0; i < out; i++) part[length - 1 - i] *= i / out;
    cut.copyToChannel(part, c);
  }
  const mono = new Float32Array(length), a = cut.getChannelData(0), b = cut.getChannelData(1);
  for (let i = 0; i < length; i++) mono[i] = 0.5 * (a[i] + b[i]);
  return { cut, mono, rate: RATE };
}
async function heardSound(url, seconds, signal) {
  const kind = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"].find((m) => globalThis.MediaRecorder?.isTypeSupported(m)), v = document.createElement("video"), laps = [], chunks = [];
  if (!kind) return null;
  let ac, rec;
  try {
    ac = new AudioContext();
    await within(ac.resume(), 1500, signal);
    Object.assign(v, { crossOrigin: "anonymous", playsInline: true, preload: "auto" });
    await within(new Promise((ok, no) => {
      v.oncanplaythrough = ok;
      v.onerror = no;
      v.src = url;
    }), 3e4, signal);
    const to = ac.createMediaStreamDestination(), hum = ac.createConstantSource();
    hum.offset.value = 0;
    hum.connect(to);
    hum.start();
    ac.createMediaElementSource(v).connect(to);
    rec = new MediaRecorder(to.stream, { mimeType: kind, audioBitsPerSecond: 256e3 });
    rec.ondataavailable = (e) => e.data?.size && chunks.push(e.data);
    const stopped = new Promise((r) => {
      rec.onstop = r;
    }), started = new Promise((r) => {
      rec.onstart = r;
    });
    rec.start();
    const began = performance.now();
    await within(started, 5e3, signal);
    const over = new Promise((ok, no) => {
      v.onended = ok;
      v.onerror = no;
    }), look = setInterval(() => {
      if (!v.paused && v.currentTime > 0.05) laps.push(performance.now() - began - 1e3 * v.currentTime);
    }, 40);
    try {
      await within(v.play(), 5e3, signal);
      await within(over, 1e3 * seconds + 2e4, signal);
    } finally {
      clearInterval(look);
    }
    await sleep(80);
    rec.stop();
    await within(stopped, 1e4, signal);
    const lag = laps.sort((a, b) => a - b)[laps.length >> 1] ?? 0, heard = await decodeSound(new Uint8Array(await new Blob(chunks).arrayBuffer()), 0, seconds, { late: -lag / 1e3, own: true });
    return heard.mono.some((x) => Math.abs(x) > 1e-4) ? heard : null;
  } catch {
    signal?.throwIfAborted();
    return null;
  } finally {
    if (rec && rec.state !== "inactive") rec.stop();
    v.onerror = v.onended = null;
    v.pause();
    v.removeAttribute("src");
    v.load();
    ac?.close().catch(() => {
    });
  }
}

// scripts/lettering-film/film.js
var unit5 = (x) => Math.min(1, Math.max(0, x));
var share = (percent) => {
  const v = parseFloat(percent);
  return Number.isFinite(v) ? unit5(v / 100) : null;
};
var inside = (at, long, edge, all) => 2 * edge + long >= all ? all / 2 : Math.min(all - edge - long / 2, Math.max(edge + long / 2, at * all));
var even = (x) => Math.max(16, 2 * Math.round(x / 2));
var LONGEST = 180;
var FRAMES = 5400;
var CLOTH = ["patch", "thread", "inlay"];
var SHAPES = { "16:9": [1280, 720], "9:16": [1080, 1920], "1:1": [1080, 1080], "4:5": [1080, 1350] };
var SMALLER = { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [720, 720], "4:5": [720, 900] };
var SIZES = { large: [0.46, 9], medium: [0.3, 0.15], small: [0.17, 0.07] };
var LENDS = { script: "script", brush: "script", italic: "serif", display: "serif", western: "western", stone: "slab", deco: "retro", marquee: "retro", wide: "retro" };
var THIN = { tube: 500, round: 500, hairline: 300 };
var OTHERS = 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", "Segoe UI", system-ui, "Noto Sans", sans-serif';
var UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]|[\ud840-\ud87f]/;
var segmenter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(void 0, { granularity: "word" }) : null;
var pieces = (row) => row.match(/\S+\s*/g)?.flatMap((word) => {
  if (!UNSPACED.test(word) || /[\uac00-\ud7af]/.test(word)) return word.length > 24 ? word.split(/(?<=[/\-_.?&=])(?=[^\s/\-_.?&=])/) : [word];
  const out = [];
  for (const { segment, isWordLike } of segmenter ? segmenter.segment(word) : [...word].map((segment2) => ({ segment: segment2, isWordLike: true }))) if (out.length && (!isWordLike && !/^[(（「『【〈《]/.test(segment) || /[(（「『【〈《]$/.test(out.at(-1)))) out[out.length - 1] += segment;
  else out.push(segment);
  return out;
}) ?? [];
var joinUp = (list) => list.join("").trim();
var lengthOf = (s) => [...s].reduce((n, c) => n + (/[\u1100-\u11ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/.test(c) || c > "𠀀" ? 2 : 1), 0);
function pagesFrom(text) {
  const clock = (s) => s.replace(",", ".").split(":").reduce((sum, v) => 60 * sum + parseFloat(v), 0), time = String.raw`\d{1,2}(?::\d{1,2}){1,2}(?:[.,]\d{1,3})?`;
  const clean = String(text ?? "").normalize("NFC").replace(/\r\n?|[\u2028\u2029]/g, "\n").replace(/[^\S\n]+/g, " ");
  if (new RegExp(`${time} *--> *${time}`).test(clean)) return inOrder(clean.trim().split(/\n\s*\n/).flatMap((block) => {
    const m = block.match(new RegExp(`(${time})\\s*-->\\s*(${time})[^\\n]*\\n([\\s\\S]+)`));
    return m ? [{ rows: m[3].replace(/<[^>]+>/g, "").split("\n").map((r) => r.trim()).filter(Boolean), from: clock(m[1]), to: clock(m[2]) }] : [];
  }).filter((p) => p.rows.length));
  const span = `(${time})(?:\\s*[-–]\\s*(${time}))?`, plain = new RegExp(`^${span}(?:\\s+|$)(.*)$`), square = new RegExp(`^\\[${span}\\]\\s*(.*)$`), bracketed = /^\s*\[\d/m.test(clean), pages = [];
  let page = null;
  for (const line of clean.split("\n")) {
    const row = line.trim();
    if (!row) {
      page = null;
      continue;
    }
    if (bracketed && /^\[(ti|ar|al|au|by|re|ve|la|length|offset|tool|#):.*\]$/i.test(row)) continue;
    const m = bracketed ? row.match(square) : clean.split("\n").filter((l) => l.trim()).every((l) => plain.test(l.trim())) && clean.trim().includes("\n") ? row.match(plain) : null;
    if (m) pages.push(page = { rows: m[3].trim() ? [m[3].trim()] : [], from: clock(m[1]), ...m[2] ? { to: clock(m[2]) } : {} });
    else if (page) page.rows.push(row);
    else pages.push(page = { rows: [row], ...pages.at(-1)?.from != null ? { from: pages.at(-1).to ?? pages.at(-1).from + 3 } : {} });
  }
  pages.forEach((p, i) => {
    if (p.from != null && !p.rows.length && pages[i - 1]?.rows.length) pages[i - 1].to ??= p.from;
  });
  return inOrder(pages.filter((p) => p.rows.length));
}
function inOrder(pages) {
  if (pages.some((p) => p.from != null)) pages = pages.toSorted((a, b) => (a.from ?? 0) - (b.from ?? 0));
  return pages.flatMap((p) => {
    const letters = lengthOf(p.rows.join(""));
    if (letters <= 100 && p.rows.length <= 5) return [p];
    const words2 = pieces(p.rows.join(" ")), n = Math.ceil(letters / 75), size = letters / n, out = [[]];
    let k = 0;
    for (const w of words2) {
      if (k > size && out.length < n) {
        out.push([]);
        k = 0;
      }
      out.at(-1).push(w);
      k += lengthOf(w.trim());
    }
    const end = p.to, step = p.from != null && end != null ? (end - p.from) / out.length : null;
    return out.map((w, i) => ({ rows: [joinUp(w)], ...p.from != null ? { from: p.from + i * (step ?? 3) } : {}, ...step ? { to: p.from + (i + 1) * step } : {} }));
  });
}
function split(words2, n) {
  const size = (a, b) => lengthOf(joinUp(words2.slice(a, b)));
  let best = null, cost = Infinity;
  const walk3 = (at, left, rows, sum) => {
    if (sum >= cost) return;
    if (left === 1) {
      const s = size(at, words2.length) ** 2 + sum;
      if (s < cost) {
        cost = s;
        best = [...rows, joinUp(words2.slice(at))];
      }
      return;
    }
    for (let i = at + 1; i <= words2.length - left + 1; i++) walk3(i, left - 1, [...rows, joinUp(words2.slice(at, i))], sum + size(at, i) ** 2);
  };
  if (words2.length >= n) walk3(0, n, [], 0);
  return best;
}
var pace = (living) => {
  const c = living ? castFor(living) : { rise: 0.7, fall: 0.45 };
  return { rise: 2 * c.rise, fall: 1.9 * c.fall };
};
function plan({ pages, own, seconds, fps, ending, over, start: start2 = "arrive" }) {
  const frames = Math.max(2, Math.round(seconds * fps)), blank = 2 / fps, timed = pages.some((p) => p.from != null);
  const acts = pages.map((page, i) => {
    let from, to;
    if (timed) {
      from = page.from ?? 0;
      to = page.to ?? pages.slice(i + 1).find((p) => p.from != null)?.from ?? seconds;
    } else {
      from = i * seconds / pages.length;
      to = (i + 1) * seconds / pages.length;
    }
    if (!timed && over && ending === "leave" && to - from > 10) to = from + 8;
    to = Math.min(seconds, Math.max(from + 0.4, to));
    const last = to >= seconds - 1e-6, long = to - from;
    if (ending === "loop" && pages.length === 1) return { ...page, from, to, rise: 0, fall: 0, loop: true };
    const stay = ending === "stay" && i === pages.length - 1;
    const spare = Math.max(0, long - Math.max(1, [...page.rows.join("")].length / 20));
    const there = start2 === "there" && i === 0 && from < 1 / fps;
    const rise = there ? 0 : Math.min(own.rise, (stay ? 0.45 : 0.36) * long, Math.max(0.35, 0.6 * spare)), fall = stay ? 0 : Math.min(own.fall, 0.26 * long, Math.max(0.25, 0.4 * spare));
    return { ...page, from: there ? 0 : from, to: stay ? seconds + 1 : last ? to - blank : to, rise, fall, stay, there };
  }).filter((a) => a.from < seconds);
  return { fps, frames, seconds: frames / fps, acts, own };
}
function takeAt(act, own, t) {
  const at = t - act.from;
  if (act.loop) return { enter: 1, exit: 0, age: own.rise + 4 + at, held: 4 + at };
  if (act.there) return at < 0 || t >= act.to ? null : { enter: 1, exit: act.fall ? unit5((t - (act.to - act.fall)) / act.fall) : 0, age: own.rise + 2 + at, held: 2 + at };
  if (at < 0 || t >= act.to) return null;
  const enter = act.rise ? unit5(at / act.rise) : 1, exit = act.fall ? unit5((t - (act.to - act.fall)) / act.fall) : 0;
  return { enter, exit, age: at < act.rise ? enter * own.rise : own.rise + at - act.rise, held: Math.max(0, at - act.rise) };
}
var rgbOf = (hex, plain) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "") ?? [, plain], n = parseInt(m[1], 16);
  return [n >> 16, n >> 8 & 255, n & 255];
};
var breathe = () => new Promise((r) => setTimeout(r, 2));
var motif = Int8Array.from({ length: 1536 }, (_, i) => {
  const k = i >> 1, r = Math.sqrt((k + 0.5) / 768), a = k * 2.39996;
  return 95 * r * (i & 1 ? Math.sin(a) : Math.cos(a));
});
var key = (v) => String(v ?? "").toLowerCase().replace(/[^a-z]/g, "");
var ALSO = { northernlights: "aurora", patchwork: "patch" };
var packed = {};
var pen2;
function finishOf(value) {
  const k = key(value) || "patch";
  return ALSO[k] ?? k;
}
var HOME = import.meta.url;
async function load(name) {
  if (!/^[a-z]+$/.test(name)) throw new Error("This finish isn’t known. Pick another one.");
  if (casts[name]) return name;
  let text = packed[name];
  if (!text) {
    const r = await Promise.resolve().then(() => fetch(new URL(`film/${name}.json`, HOME))).catch(() => null);
    if (r?.status === 404) throw new Error("This finish isn’t known. Pick another one.");
    text = r?.ok ? await r.text().catch(() => null) : null;
    if (!text) throw new Error("Couldn’t load the finish. Check your connection and run it again.");
  }
  return install(name, text);
}
async function ready({ finish, font, text, audio, duration }, { lettering }) {
  const k = finishOf(finish), living = CLOTH.includes(k) ? null : await load(k), seconds = parseFloat(duration), pages = pagesFrom(text);
  if (seconds > 0 && pages.length && pages.every((p) => (p.from ?? 0) >= Math.min(LONGEST, seconds))) throw new Error(TOO_LATE);
  await typefaces(living, font, pages.flatMap((p) => p.rows).join("") || "A", lettering);
  if (living) {
    const own = penFor();
    let page = null;
    for (let i = 0; i < 1500 && !page && !own.failed; i++) {
      page = own.prepare(living, ["A"], 48, performance.now() + 20);
      if (!page) await breathe();
    }
    if (!page) throw new Error(CANT_DRAW);
  }
  if (!await pickEncoder(1280, 720, 30, 4e6) && !recordable()) throw new Error("This browser can’t save this video.");
  if (audio && !await soundWritable() && !recordable(true)) throw new Error("This browser can’t add the sound.");
}
var TOO_LATE = "The words start after the video ends. Give them earlier times.";
var CANT_DRAW = "This finish can’t be drawn here. Try Patch, Thread or Inlay.";
function penFor() {
  if (!pen2 || pen2.failed) pen2 = castPen(document.createElement("canvas"), { software: true });
  if (!pen2) throw new Error("This finish needs WebGL, which is off here. Patch, Thread and Inlay work without it.");
  return pen2;
}
async function typefaces(living, font, all, lettering) {
  const chosen = fontFor(font, !!living), family = async (name) => (await lettering.loadFont(name, all), `"Lettering ${name}"`), stack = [chosen ? await family(chosen) : castFor(living).family];
  const thin2 = !chosen && THIN[castFor(living).face];
  if (!thin2 && (chosen || missing(living, all))) {
    for (const name of [!chosen && LENDS[castFor(living).face], "rounded"]) if (name && name !== chosen) stack.push(await family(name));
  }
  return { chosen, thin: thin2, stack };
}
async function bytesOf2(url, signal) {
  const data = /^data:[^,]*?(;base64)?,/i.exec(url);
  if (!data) return new Uint8Array(await (await fetch(url, { signal })).arrayBuffer());
  let body = url.slice(data[0].length);
  if (!data[1]) return new TextEncoder().encode(decodeURIComponent(body));
  if (/[^\w+/=]/.test(body)) body = decodeURIComponent(body).replace(/\s+/g, "");
  const PIECE = 1 << 20, out = new Uint8Array(Math.floor(body.length * 3 / 4));
  let at = 0;
  for (let i = 0; i < body.length; i += PIECE) {
    const part = atob(body.slice(i, i + PIECE));
    for (let k = 0; k < part.length; k++) out[at++] = part.charCodeAt(k);
    if (i % (32 * PIECE) === 0 && i) {
      await breathe();
      signal?.throwIfAborted();
    }
  }
  return out.subarray(0, at);
}
async function pictureOf(url) {
  const img = new Image();
  try {
    img.src = url;
    await img.decode();
    if (/^data:image\/svg\+xml[;,]/i.test(url)) {
      const canvas = Object.assign(document.createElement("canvas"), { width: img.naturalWidth, height: img.naturalHeight });
      canvas.getContext("2d").drawImage(img, 0, 0);
      return await createImageBitmap(canvas);
    }
    return await createImageBitmap(img);
  } catch {
    throw new Error("Couldn’t read a connected picture. Try another one.");
  }
}
var fontFor = (font, living) => {
  const k = key(font);
  return /^(rounded|varsity|slab|serif|script|western|blackletter|retro)$/.test(k) ? k : living ? "" : "rounded";
};
async function prepare(o, { lettering, engine }, held2) {
  const pages = pagesFrom(o.text);
  if (!pages.length) throw new Error("Type some words first.");
  const finish = finishOf(o.finish), living = CLOTH.includes(finish) ? null : await load(finish), { signal } = o;
  if (living) penFor();
  const spotX = share(o.x) ?? 0.5, spotY = share(o.y) ?? (key(o.place) === "top" ? 0 : key(o.place) === "bottom" ? 1 : 0.5);
  const ending = /^(stay|loop)$/.test(key(o.ending)) ? key(o.ending) : "leave", start2 = key(o.start) === "there" ? "there" : "arrive", size = Object.hasOwn(SIZES, key(o.size)) ? key(o.size) : "medium";
  const shape = (living && pen2.slow ? SMALLER : SHAPES)[o.aspect];
  let data = null, behind = null, isVideo = false, [width, height] = shape ?? SHAPES["16:9"], fps = 30, seconds = Math.min(LONGEST, Math.max(0, parseFloat(o.duration) || 0));
  if (o.video) {
    data = await bytesOf2(o.video, signal).catch((e) => {
      if (e?.name === "AbortError") throw e;
      return null;
    });
    try {
      behind = await Clip.open(data, engine.MP4CAT, signal);
    } catch {
      signal?.throwIfAborted();
      try {
        behind = await PlayedClip.open(data ? new Blob([data]) : o.video, signal);
      } catch {
        signal?.throwIfAborted();
        throw new Error("Couldn’t read the connected video. Try another one.");
      }
    }
    isVideo = true;
    held2.behind = behind;
    const own2 = Math.max(1, Math.round(behind.fps));
    fps = Math.min(30, own2 < 20 ? own2 * Math.ceil(24 / own2) : own2);
    seconds = Math.floor(behind.seconds * fps + 1e-3) / fps;
    if (seconds > LONGEST) throw new Error("That video is longer than 3 minutes. Use a shorter one.");
  } else if (o.background) {
    behind = held2.behind = await pictureOf(o.background);
  }
  if (behind && !(o.crop && shape)) {
    const k = Math.min(Math.max(1, 720 / Math.min(behind.width, behind.height)), Math.sqrt(1920 * 1080 / (behind.width * behind.height)));
    width = even(behind.width * k);
    height = even(behind.height * k);
  }
  let voice = null, sound = null;
  const itsSound = async () => {
    if (data && !sounds(data)) return null;
    const late = !data ? 0 : behind.late ?? (data[0] === 26 ? 0 : pauseOf(data)), read = data && await decodeSound(data, 0, seconds, { late, own: true }).catch(() => null);
    if (read) return read;
    const url = data ? URL.createObjectURL(new Blob([data])) : o.video;
    try {
      return await heardSound(url, seconds, signal);
    } finally {
      if (data) URL.revokeObjectURL(url);
    }
  };
  if (o.audio) {
    try {
      voice = await decodeSound(await bytesOf2(o.audio, signal), 0, seconds || LONGEST);
    } catch (e) {
      if (e?.name === "AbortError") throw e;
      throw new Error("Couldn’t read the connected sound. Try another one.");
    }
    seconds ||= Math.floor(voice.cut.duration * fps) / fps;
    sound = listen(voice.mono, voice.rate, seconds);
  } else if (isVideo && !behind.audio) voice = await itsSound();
  const timedEnd = Math.max(0, ...pages.map((p) => p.to ?? (p.from != null ? p.from + 3 : 0)));
  seconds ||= Math.min(LONGEST, Math.max(5, 3 * pages.length, timedEnd));
  const own = pace(living), film2 = plan({ pages, own, seconds, fps, ending, start: start2, over: isVideo });
  if (film2.frames > FRAMES) throw new Error("That video is longer than 3 minutes. Use a shorter one.");
  if (!film2.acts.length) throw new Error(TOO_LATE);
  const show = perform(sound, film2.frames, fps, 1);
  const { chosen, thin: thin2, stack } = await typefaces(living, o.font, pages.flatMap((p) => p.rows).join(""), lettering);
  const letters = (thin2 ? thin2 + " " : "") + [...stack, OTHERS].join(", ");
  if (living) {
    pen2.wear(living, { letters, spread: chosen ? 0 : castFor(living).tracking });
    pen2.resize({ width, height });
  }
  const probe = document.createElement("canvas").getContext("2d"), upper = living ? castFor(living).upper : chosen === "varsity";
  probe.font = `800 100px ${stack.join(", ")}, ${OTHERS}`;
  const measure = (rows) => living ? pen2.measure(living, rows) : Math.max(...rows.map((r) => probe.measureText(upper ? r.toUpperCase() : r).width)) / 100;
  const tall2 = height > width, side = Math.min(height, 0.9 * width), [most, enough] = SIZES[size], lead = living ? castFor(living).leading : 1.12;
  const big = size === "large", across2 = tall2 ? 0.88 : 0.84, room = (most2, least, at) => Math.max(least, most2 - Math.abs(2 * at - 1));
  const roomW = width * room(across2, 0.4, spotX), high = room(big ? 0.8 : 0.7, big ? 0.5 : 0.32, spotY) * height;
  const fit = (rows) => Math.min(roomW / Math.max(0.1, measure(rows)), side * most, high / (0.3 + lead * rows.length));
  const wanted = side * (tall2 || width < 1.2 * height ? 1.15 : 1) * enough;
  for (const act of film2.acts) {
    let rows = act.rows, best = fit(rows);
    if (rows.length === 1) {
      const words2 = pieces(rows[0]);
      for (let n = 2; n <= Math.min(5, words2.length) && best < wanted; n++) {
        const r = split(words2, n), s = fit(r);
        if (s > best * 1.22) {
          rows = r;
          best = s;
        }
      }
    } else for (let n = rows.length; n < 5 && best < wanted; n++) {
      const wide = rows.map((r2) => measure([r2])), i = wide.indexOf(Math.max(...wide)), two = split(pieces(rows[i]), 2);
      if (!two) break;
      const r = rows.toSpliced(i, 1, ...two), s = fit(r);
      if (s <= best * 1.22) break;
      rows = r;
      best = s;
    }
    act.rows = rows;
    act.em = best;
  }
  if (film2.acts.length) {
    const sorted = film2.acts.map((a) => a.em).sort((a, b) => a - b), base = sorted[Math.floor((sorted.length - 1) / 3)];
    for (const act of film2.acts) {
      const more = act.em / base;
      act.em = Math.max(8, more < 1 ? act.em : more < 1.3 ? base : base * Math.min(1.7, 1.1 * Math.sqrt(more)));
    }
  }
  const margin = (tall2 ? 0.09 : 0.055) * height;
  for (const act of film2.acts) {
    const { rows, em } = act, n = rows.length, block = (0.3 + lead * n) * em, wide = Math.min(width, measure(rows) * em);
    act.middle = inside(spotY, block, margin, height);
    act.across = inside(spotX, wide, (1 - across2) / 2 * width, width);
    act.box = [act.across - wide / 2, Math.max(0, act.middle - block / 2), wide, Math.min(height, block)];
  }
  const back2 = rgbOf(o.backgroundColor, "101522");
  await lightOf(film2, { behind, isVideo, width, height, back: back2, signal });
  const lit = living ? behind ? meter(isVideo ? await behind.at(0) : behind, behind.width, behind.height, back2) : ownLight(castFor(living).tone, castFor(living).flare) : null;
  const grain = Math.sqrt(width * height / 921600);
  for (const act of film2.acts) {
    const { rows, em, middle: middle2, across: centre } = act;
    if (living) {
      let first = null;
      for (let i = 0; i < 6e3 && !first; i++) {
        signal?.throwIfAborted();
        first = pen2.prepare(living, rows, em, performance.now() + 20);
        if (!first) {
          if (pen2.failed) break;
          await breathe();
        }
      }
      if (!first) throw cantDraw();
      act.draw = (ctx, k, take, music) => {
        const page = pen2.prepare(living, rows, em, Infinity);
        if (!page) throw cantDraw();
        const e = em * (1 + 0.05 * k), spot = { em: e, seed: 7, path: new Float32Array(132), cx: centre, cy: middle2 + 0.32 * e, lamp: [-page.width * 0.3, 1.6], grain: grain * Math.min(1.7, Math.max(0.6, Math.sqrt(em / 170 / grain))) };
        freePath(spot, page.width, spot.path);
        pen2.show(living, page, spot, take, music);
      };
      act.edge = act.shade = 0;
      if (act.seen > 0.22) {
        const at = act.loop || act.there ? 2 : own.rise + 1.5;
        pen2.begin({ light: lit, motif, layered: true, ground: 1 });
        act.draw(null, 0, { enter: 1, exit: 0, age: at, held: 1.5, amount: 1, wave: 0, force: 0 }, { time: start + at, clock: start + at, bass: 0, level: 0.25, air: 0, flash: 0, voice: new Float32Array(8) });
        act.light = pen2.lightness(living);
        act.edge = edgeFor(act.seen, act.light);
        act.shade = shadeFor(act.seen, act.light);
      }
    } else {
      let page = await cutWords(lettering, { rows: upper ? rows.map((r) => r.toUpperCase()) : rows, font: chosen, family: letters, em, finish, material: o.material, color: o.color || "#efe6d2", signal });
      const own2 = lightOfLetters(page);
      page = edged(page, own2, edgeFor(act.seen, luma2(own2)) * ease((act.seen - 0.3) / 0.25));
      act.draw = (ctx, k, take) => drawWords(ctx, page, centre, middle2, { ...take, sway: take.loop, kick: 0.05 * k });
    }
  }
  const layered = !!living && film2.acts.some((a) => a.most > 4e-3 || a.shade > 0.01 || thinFor(a.seen) > 0.01);
  if (isVideo) behind.rewind();
  let floor2 = null;
  if (!behind && !living) {
    const f = await lettering.cloth({ width, height, color: o.backgroundColor || "#101522", signal });
    floor2 = document.createElement("canvas");
    Object.assign(floor2, { width, height }).getContext("2d").putImageData(new ImageData(f.data, width, height), 0, 0);
  }
  const sway = living && /uTime|uAge/.test((castFor(living).pose ?? "") + (castFor(living).warp ?? ""));
  return { ...film2, living, finish, width, height, behind, isVideo, floor: floor2, lit, layered, sway, show, voice, itsSound, color: `rgb(${back2})` };
}
async function lightOf(film2, { behind, isVideo, width, height, back: back2, signal }) {
  if (!behind) {
    for (const act of film2.acts) {
      act.seen = luma2(back2);
      act.most = steady([act.seen], 1)(0);
      act.ground = () => act.most;
    }
    return;
  }
  const k = Math.max(width / behind.width, height / behind.height), box = ([x, y, w, h]) => [(x - (width - behind.width * k) / 2) / k, (y - (height - behind.height * k) / 2) / k, w / k, h / k];
  if (!isVideo) {
    for (const act of film2.acts) {
      act.seen = behindWords(behind, box(act.box), back2);
      act.most = steady([act.seen], 1)(0);
      act.ground = () => act.most;
    }
    return;
  }
  const looks = [];
  for (const act of film2.acts) {
    const from = Math.max(0, act.from), to = Math.min(film2.seconds, act.to), n = Math.max(2, Math.min(behind instanceof PlayedClip ? 8 : 80, Math.ceil((to - from) * 5) + 1));
    act.step = (to - from) / (n - 1);
    act.since = from;
    act.readings = [];
    for (let i = 0; i < n; i++) looks.push([from + i * act.step, act]);
  }
  looks.sort((a, b) => a[0] - b[0]);
  for (const [t, act] of looks) {
    signal?.throwIfAborted();
    act.readings.push(behindWords(await behind.at(Math.min(t, film2.seconds - 0.5 / film2.fps)), box(act.box), back2));
  }
  for (const act of film2.acts) {
    const need2 = steady(act.readings, act.step), sorted = [...act.readings].sort((a, b) => a - b);
    act.seen = sorted[Math.floor(0.85 * (sorted.length - 1))];
    act.ground = (t) => need2(t - act.since);
    act.most = Math.max(...act.readings.map((_, i) => need2(i * act.step)));
  }
  behind.rewind();
}
function words(film2, ctx, i, shift = 0) {
  const { show, living } = film2, k = Math.min(film2.frames - 1, Math.max(0, i));
  let t = i / film2.fps + shift, any = 0;
  if (film2.acts[0]?.loop && film2.sway) {
    t = film2.seconds / 4 * (1 - Math.cos(2 * Math.PI * i / film2.frames));
    shift = t - i / film2.fps;
  }
  const now = film2.acts.map((act) => [act, takeAt(act, film2.own, t)]).filter(([, take]) => take), last = now.at(-1)?.[0], ground = living && last ? last.ground(i / film2.fps) : 0;
  if (living) pen2.begin({ light: film2.lit, motif, layered: film2.layered, ground, shade: last?.shade });
  for (const [act, take] of now) {
    any = Math.max(any, ease(take.enter * 1.6) * ease((1 - take.exit) * 1.6));
    act.draw(
      ctx,
      show.kick[k],
      { ...take, loop: act.loop ? i / film2.frames : null, amount: ease(take.enter * 2.15) * ease((1 - take.exit) * 2.4), wave: show.wave[k], force: show.force[k] },
      { time: t + start, clock: show.clock[k] + shift + start, bass: show.bass[k], level: show.level[k], air: show.air[k], flash: show.flash[k], voice: new Float32Array(8) }
    );
  }
  if (living && last) pen2.end(living, { ground, edge: last.edge, paint: paintFor(last.seen), shade: last.shade, thin: thinFor(last.seen) });
  return any;
}
var cantDraw = () => Object.assign(new Error(CANT_DRAW), { lost: !!pen2?.lost });
var mixer;
async function paint(film2, i, ctx) {
  const { width, height, behind, living } = film2;
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = film2.color;
  ctx.fillRect(0, 0, width, height);
  if (behind) {
    const picture2 = film2.isVideo ? await behind.at(i / film2.fps) : behind, k = Math.max(width / behind.width, height / behind.height), w = behind.width * k, h = behind.height * k;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(picture2, (width - w) / 2, (height - h) / 2, w, h);
  } else if (film2.floor) ctx.drawImage(film2.floor, 0, 0);
  if (!living) return words(film2, ctx, i);
  const loop = film2.acts[0]?.loop && !film2.sway, over = loop ? Math.min(1.2, film2.seconds / 3) : 0, late = i / film2.fps - (film2.seconds - over);
  if (loop && late > 0) {
    mixer ??= document.createElement("canvas").getContext("2d");
    if (mixer.canvas.width !== width || mixer.canvas.height !== height) Object.assign(mixer.canvas, { width, height });
    const k = ease(late / over);
    mixer.globalCompositeOperation = "copy";
    mixer.globalAlpha = 1 - k;
    words(film2, null, i);
    mixer.drawImage(pen2.canvas, 0, 0);
    mixer.globalCompositeOperation = "lighter";
    mixer.globalAlpha = k;
    words(film2, null, i, -film2.seconds);
    mixer.drawImage(pen2.canvas, 0, 0);
    ctx.drawImage(mixer.canvas, 0, 0);
  } else if (words(film2, null, i)) {
    const t = i / film2.fps, now = film2.acts.filter((a) => !a.loop && !a.there && t >= a.from && t < a.to);
    if (now.length === 1) ctx.globalAlpha = ease((t - now[0].from) / 0.2);
    ctx.drawImage(pen2.canvas, 0, 0);
    ctx.globalAlpha = 1;
  }
}
var busy = Promise.resolve();
function film(o, tools) {
  const before = busy, { signal } = o, stopped = new Promise((_, no) => {
    if (signal?.aborted) no(signal.reason);
    else signal?.addEventListener("abort", () => no(signal.reason), { once: true });
  });
  const mine = Promise.race([before, stopped]).then(() => make(o, tools));
  busy = Promise.allSettled([before, mine]);
  return mine;
}
async function make(o, tools, again = false) {
  const held2 = {};
  let lost = false;
  try {
    return await write(o, tools, await prepare(o, tools, held2));
  } catch (e) {
    if (!e?.lost || again) throw e;
    lost = true;
  } finally {
    held2.behind?.close();
    if (pen2 && !pen2.failed) pen2.rest();
  }
  if (lost) return make(o, tools, true);
}
async function write(o, tools, ready2) {
  const { signal } = o, { MP4CAT } = tools.engine, { width, height, fps, frames, isVideo, behind, acts, living } = ready2;
  const bitrate = Math.min(12e6, Math.round(width * height * fps * 0.14), 8 * 9e7 / ready2.seconds);
  const a = acts[0], still = a ? Math.min(frames - 1, Math.round((a.loop ? 0 : a.from + a.rise + 0.5 * Math.max(0, Math.min(a.to, ready2.seconds) - a.fall - a.from - a.rise)) * fps)) : 0;
  let poster = "", made = null, share2 = 1;
  const snap = (canvas2) => {
    const k = 480 / Math.max(width, height), c = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }), g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(canvas2, 0, 0, c.width, c.height);
    poster = c.toDataURL("image/jpeg", 0.8);
  };
  const canvas = Object.assign(document.createElement("canvas"), { width, height }), ctx = canvas.getContext("2d", { alpha: false });
  const draw = async (i) => {
    signal?.throwIfAborted();
    await paint(ready2, i, ctx);
    if (living && pen2.failed) throw cantDraw();
    if (i === still) snap(canvas);
    if (i % 5 === 0) o.progress?.(share2 * i / frames);
  };
  const best = await pickEncoder(width, height, fps, bitrate), voice = ready2.voice?.cut, loud = best && voice ? await encodeSound(voice, MP4CAT.writer, signal) : null;
  const beside = loud ?? (!voice && isVideo && behind.audio ? { track: behind.audio, bytes: behind.bytes } : null);
  if (!best || voice && !loud) share2 = 0.6;
  for (const config of best ? [best, await pickEncoder(width, height, fps, bitrate, codecs.slice(-1))] : []) {
    if (made || !config) continue;
    const file = new Mp4File(config, MP4CAT, signal);
    try {
      for (let i = 0; i < frames; i++) {
        await draw(i);
        await file.add(canvas, i, i % (2 * fps) === 0);
      }
      made = await file.finish(frames, beside);
    } catch (e) {
      if (!e?.encoder) throw e;
      if (isVideo) behind.rewind();
    } finally {
      file.close();
    }
  }
  let blob = made && new Blob([made], { type: "video/mp4" });
  if (!made || voice && !loud) blob = await recorded();
  async function recorded() {
    if (isVideo) ready2.voice ??= await ready2.itsSound();
    const sound = ready2.voice?.cut, shots = [], next = [];
    let asked = 0, back2 = null;
    if (!recordable(!!sound)) throw new Error(sound && made ? "This browser can’t add the sound." : "This browser can’t save this video.");
    if (made) back2 = await Clip.open(made, MP4CAT, signal);
    else for (let i = 0; i < frames; i++) {
      await draw(i);
      shots.push(await new Promise((ok, no) => canvas.toBlob((b) => b ? ok(b) : no(new Error("This browser can’t save this video.")), "image/jpeg", 0.95)));
    }
    const show = async (i) => {
      if (back2) return ctx.drawImage(await back2.at(i / fps), 0, 0, width, height);
      while (next.length < 8 && asked < frames) next.push(createImageBitmap(shots[asked++]));
      const picture2 = await next.shift();
      ctx.drawImage(picture2, 0, 0);
      picture2.close();
    };
    try {
      return (await record(canvas, frames, fps, show, { signal, bitrate, voice: sound, progress: (k) => o.progress?.(share2 + (1 - share2) * k) })).blob;
    } finally {
      back2?.close();
      for (const p of next) p.then((b) => b.close(), () => {
      });
    }
  }
  return { video: URL.createObjectURL(blob), poster, sound: !!(ready2.voice || isVideo && behind.audio), width, height, fps, frames, seconds: ready2.seconds, rows: acts.map((a2) => a2.rows), em: Math.round(acts[0]?.em ?? 0), ems: acts.map((a2) => Math.round(a2.em)), behind: acts.map((a2) => +(a2.seen ?? 0).toFixed(2)), treated: acts.map((a2) => +(a2.most ?? 0).toFixed(2)), shade: acts.map((a2) => +(a2.shade ?? 0).toFixed(2)), bytes: blob.size };
}
async function picture(o, tools, at = 0.5) {
  const held2 = {}, ready2 = await prepare(o, tools, held2).catch((e) => {
    held2.behind?.close();
    throw e;
  }), c = Object.assign(document.createElement("canvas"), { width: ready2.width, height: ready2.height }), i = Math.min(ready2.frames - 1, Math.round(at * ready2.frames));
  try {
    await paint(ready2, i, c.getContext("2d"));
  } finally {
    held2.behind?.close();
  }
  return c;
}
export {
  film,
  packed,
  pagesFrom,
  picture,
  pieces,
  plan,
  ready
};
