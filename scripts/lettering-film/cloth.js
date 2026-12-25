import { bothWays, rightward } from './cast/letters.js';
// Lettering's own finishes over a film: the words are cut once from the material, as Lettering does it, and then
// arrive letter by letter. A patch is pressed on, thread is sewn from left to right, an inlay is set in.
const unit = (x) => Math.min(1, Math.max(0, x));
const ease = (x) => unit(x) ** 2 * (3 - 2 * unit(x));
const back = (x) => { const k = unit(x) - 1; return 1 + 2.4 * k ** 3 + 1.4 * k ** 2; }; // a little too far, then home
const noise = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
const sheet = (w, h) => { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }); return [c, c.getContext('2d', { willReadFrequently: true })]; };
const parts = (row) => typeof Intl !== 'undefined' && Intl.Segmenter ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(row), (s) => s.segment) : [...row];

// Does this glyph bring its own colours, as an emoji does? Then white ink leaves dots that are not white.
const seen = new Map();
function coloured(part, family) {
  if (/^[\u0000-\u024f]*$/.test(part)) return false;
  const key = family + part;
  if (!seen.has(key)) {
    const [, g] = sheet(48, 48); Object.assign(g, { font: `800 32px ${family}`, fillStyle: '#fff', textBaseline: 'alphabetic' }); g.fillText(part, 4, 36);
    const d = g.getImageData(0, 0, 48, 48).data; let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128 && Math.min(d[i], d[i + 1], d[i + 2]) < 200) n++;
    seen.set(key, n > 12);
  }
  return seen.get(key);
}

// Cuts one page of words. em is the size of the letters in pixels.
export async function cutWords(lettering, { rows, font, family, em, finish, material, color, signal }) {
  // The cutter takes 64 to 2048 pixels a side. A page that is larger is cut smaller and laid on larger.
  const [, g0] = sheet(8, 8); g0.font = `800 100px ${family}`;
  const wide = Math.max(...rows.map((r) => g0.measureText(r).width)) / 100, across = wide + .7, down = 1.12 * (rows.length - 1) + 2.2, size = Math.min(1, 2040 / (em * Math.max(across, down)));
  em *= size;
  const lead = 1.12 * em, pad = Math.ceil(em * .3), css = `800 ${em}px ${family}`, w = Math.max(64, Math.ceil(wide * em) + 2 * pad), h = Math.max(64, Math.ceil(lead * (rows.length - 1) + 1.5 * em) + 2 * pad);
  const page = (letters) => ({ letters: size === 1 ? letters : letters.map((l) => ({ ...l, x: l.x / size, y: l.y / size, w: l.w / size, h: l.h / size })), width: w / size, height: h / size, finish, em: em / size });
  const [, ink] = sheet(w, h);
  Object.assign(ink, { font: css, textBaseline: 'alphabetic', fillStyle: '#000' });
  const marks = [], emoji = []; let count = 0;
  rows.forEach((row, j) => {
    Object.assign(ink, { direction: 'ltr', textAlign: 'left' });
    const both = rightward(row) ? bothWays(row, (t) => ink.measureText(t).width) : null; // whole words, since their letters are joined
    const at = (w - (both?.width ?? ink.measureText(row).width)) / 2, y = pad + 1.05 * em + j * lead, own = !!both || parts(row).some((p) => coloured(p, family));
    if (!own) ink.fillText(row, at, y);
    let done = '';
    for (const { text: part, x: from, width } of both?.marks ?? parts(row).map((text) => ({ text }))) {
      const x = at + (from ?? ink.measureText(done).width), wide = width ?? ink.measureText(part).width; done += part;
      if (!part.trim()) continue;
      ink.direction = rightward(part) ? 'rtl' : 'ltr';
      const turn = count++;
      if (coloured(part, family)) emoji.push({ part, x, y, wide, turn });
      else { if (own) ink.fillText(part, x, y); marks.push({ part, x, y, wide, turn }); }
    }
  });
  const place = (turn) => (count > 1 ? turn / (count - 1) : 0);
  // An emoji keeps its colours: it is laid on as it is, with a shadow like a patch.
  const stickers = emoji.map(({ part, x, y, wide, turn }) => {
    const edge = Math.ceil(.12 * em), a = Math.ceil(wide) + 2 * edge, b = Math.ceil(1.35 * em) + 2 * edge, [c, g] = sheet(a, b);
    Object.assign(g, { font: css, textBaseline: 'alphabetic', fillStyle: '#fff', shadowColor: 'rgba(0,0,0,.45)', shadowBlur: .05 * em, shadowOffsetY: .025 * em });
    g.fillText(part, edge, edge + 1.05 * em);
    return { canvas: c, x: x - edge - w / 2, y: y - 1.05 * em - edge - h / 2, w: a, h: b, at: place(turn) };
  });
  if (!marks.length) return page(stickers);
  const picture = await lettering.cutout({ words: ink.getImageData(0, 0, w, h), font, em, finish, material, color, signal });
  // Which letter does each spot belong to? The nearest one, found on a map a quarter of the size.
  const k = 4, W = Math.ceil(w / k), H = Math.ceil(h / k), who = new Int16Array(W * H).fill(-1), far = new Float32Array(W * H).fill(1e6), [, m] = sheet(W, H);
  m.scale(1 / k, 1 / k); m.font = css; m.textBaseline = 'alphabetic';
  marks.forEach((mark, i) => {
    m.clearRect(0, 0, w, h); m.direction = rightward(mark.part) ? 'rtl' : 'ltr'; m.textAlign = 'left'; m.fillText(mark.part, mark.x, mark.y);
    const d = m.getImageData(0, 0, W, H).data;
    for (let p = 0; p < W * H; p++) if (d[4 * p + 3] > 100) { who[p] = i; far[p] = 0; }
  });
  for (let turn = 0; turn < 2; turn++) for (let s = 0; s < W * H; s++) {
    const p = turn ? W * H - 1 - s : s, x = p % W, y = (p / W) | 0, d = turn ? 1 : -1;
    for (const [i, j, c] of [[d, 0, 1], [0, d, 1], [d, d, 1.42], [-d, d, 1.42]]) { const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const q = Y * W + X; if (far[q] + c < far[p]) { far[p] = far[q] + c; who[p] = who[q]; } }
  }
  const box = marks.map(() => [w, h, 0, 0]), px = picture.data;
  for (let p = 0; p < w * h; p++) if (px[4 * p + 3] > 2) { const x = p % w, y = (p / w) | 0, b = box[who[((y / k) | 0) * W + ((x / k) | 0)]]; if (!b) continue; if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; if (y > b[3]) b[3] = y; }
  const letters = marks.map((mark, i) => {
    const [x0, y0, x1, y1] = box[i], a = Math.max(1, x1 - x0 + 1), b = Math.max(1, y1 - y0 + 1), [c, g] = sheet(a, b), out = g.createImageData(a, b);
    for (let y = 0; y < b; y++) for (let x = 0; x < a; x++) { const X = x + x0, Y = y + y0; if (who[((Y / k) | 0) * W + ((X / k) | 0)] === i) out.data.set(px.subarray(4 * (Y * w + X), 4 * (Y * w + X) + 4), 4 * (y * a + x)); }
    g.putImageData(out, 0, 0);
    return { canvas: c, x: x0 - w / 2, y: y0 - h / 2, w: a, h: b, at: place(mark.turn) };
  });
  return page([...letters, ...stickers]);
}

// On a place about as light as the letters they need an edge: a thin dark line in their own hue and a soft shadow, laid under
// each letter once. How light they are is read from the letters, since a connected picture may have any colour.
export function lightOfLetters(page) {
  let sum = [0, 0, 0], n = 0;
  for (const { canvas } of page.letters) {
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < d.length; i += 28) if (d[i + 3] > 200) { n++; for (let c = 0; c < 3; c++) sum[c] += d[i + c]; }
  }
  return sum.map((v) => v / Math.max(1, n));
}
export function edged(page, rgb, strength) {
  if (strength < .02) return page;
  const deep = rgb.map((v) => Math.round(v * .3)), pad = Math.ceil(.16 * page.em), ink = (a) => `rgba(${deep},${(a * strength).toFixed(3)})`;
  return { ...page, letters: page.letters.map((l) => {
    const [canvas, g] = sheet(Math.ceil(l.w) + 2 * pad, Math.ceil(l.h) + 2 * pad), lay = (style) => { Object.assign(g, style); g.drawImage(l.canvas, pad, pad, l.w, l.h); };
    lay({ shadowColor: ink(.55), shadowBlur: .09 * page.em, shadowOffsetY: .03 * page.em });
    lay({ shadowColor: ink(.95), shadowBlur: .022 * page.em, shadowOffsetY: 0 });
    lay({ shadowColor: 'transparent' });
    return { ...l, canvas, x: l.x - pad, y: l.y - pad, w: canvas.width, h: canvas.height };
  }) };
}

// take: enter and exit 0..1, sway: 0..1 of a loop or null, kick: a little extra size.
export function drawWords(ctx, page, cx, cy, { enter, exit, sway = null, kick = 0 }) {
  const { letters, finish, em } = page, n = letters.length, each = Math.max(.18, Math.min(1, 2.2 / n)); // how much of the entrance one letter takes
  letters.forEach((l, i) => {
    const come = unit((enter - l.at * (1 - each)) / each), go = unit((exit - l.at * (1 - each)) / each);
    if (come <= 0 || go >= 1) return;
    let size = 1 + kick, turn = 0, dy = 0, alpha = 1;
    const side = noise(i, 1) - .5;
    if (finish === 'patch') { size *= 1 + .7 * (1 - back(come)); turn = .5 * side * (1 - ease(come)); alpha = ease(come * 3); }
    else if (finish === 'inlay') { dy = -.35 * em * (1 - ease(come)) ** 2; alpha = ease(come * 1.6); }
    if (finish !== 'thread' && go > 0) { dy += .9 * em * go * go; turn += 1.1 * side * go * go; alpha *= 1 - ease(go * 1.15 - .15); }
    if (sway != null) { turn += .035 * Math.sin(2 * Math.PI * (sway + noise(i, 2))); dy += .012 * em * Math.sin(2 * Math.PI * (sway + noise(i, 3))); }
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx + l.x + l.w / 2, cy + l.y + l.h / 2); ctx.rotate(turn); ctx.scale(size, size); ctx.translate(0, dy);
    if (finish === 'thread' && (come < 1 || go > 0)) {
      // Sewn row by row: the edge of what is done is a comb of stitches. Unpicked the same way.
      const teeth = Math.max(6, Math.round(l.h / (em * .045))), from = go > 0 ? edge(go) : -l.w, to = go > 0 ? l.w : edge(come), h = l.h / teeth;
      function edge(k) { return -l.w / 2 - .3 * em + k * (l.w + .6 * em); }
      ctx.beginPath();
      for (let j = 0; j < teeth; j++) { const slip = (noise(j + 31 * i, 4) - .5) * .22 * em + (j / teeth - .5) * .25 * em, a = go > 0 ? from + slip : from, b = go > 0 ? to : to + slip; if (b > a) ctx.rect(a, -l.h / 2 + j * h, b - a, h + .5); }
      ctx.clip();
    }
    ctx.drawImage(l.canvas, -l.w / 2, -l.h / 2, l.w, l.h);
    ctx.restore();
  });
}
