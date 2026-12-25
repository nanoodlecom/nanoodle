// What the screensaver hears from its live meter, worked out ahead from the samples: bass, level, air
// (treble), flash (attacks) and the beats. All plain arithmetic, so the same sound gives the same film.
const unit = x => Math.min(1, Math.max(0, x));

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let r = 1, q = 0;
      for (let k = i; k < i + half; k++) {
        const xr = re[k + half] * r - im[k + half] * q, xi = re[k + half] * q + im[k + half] * r;
        re[k + half] = re[k] - xr; im[k + half] = im[k] - xi; re[k] += xr; im[k] += xi;
        const t = r * wr - q * wi; q = r * wi + q * wr; r = t;
      }
    }
  }
}
const quantile = (list, q) => { const s = Float32Array.from(list).sort(); return s[Math.min(s.length - 1, Math.floor(q * s.length))] || 0; };

// mono: Float32Array, rate in Hz. Returns 100 readings a second and the beats [{at, force}].
export function listen(mono, rate, seconds = mono.length / rate) {
  const size = 2048, step = rate / 100, count = Math.max(1, Math.ceil(seconds * 100));
  const window = Float32Array.from({ length: size }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / size));
  const bin = hz => Math.max(1, Math.round(hz * size / rate));
  const raw = { bass: new Float32Array(count), level: new Float32Array(count), air: new Float32Array(count) };
  const flux = new Float32Array(count), low = new Float32Array(count);
  // 28 bands, about a third of an octave each. An attack is a rise in many of them at once.
  const edges = Array.from({ length: 29 }, (_, i) => bin(35 * (15000 / 35) ** (i / 28)));
  const past = [];
  const re = new Float64Array(size), im = new Float64Array(size);
  for (let f = 0; f < count; f++) {
    const from = Math.round(f * step) - size / 2;
    for (let i = 0; i < size; i++) { re[i] = (mono[from + i] || 0) * window[i]; im[i] = 0; }
    fft(re, im);
    const power = i => (re[i] * re[i] + im[i] * im[i]) / (size * size / 16);
    const sum = (a, b) => { let s = 0; for (let i = bin(a); i <= Math.min(size / 2 - 1, bin(b)); i++) s += power(i); return Math.sqrt(s); };
    raw.bass[f] = sum(30, 160); raw.level[f] = sum(30, 14000); raw.air[f] = sum(5000, 14000);
    const bands = new Float32Array(28);
    for (let b = 0; b < 28; b++) {
      let s = 0; const hi = Math.max(edges[b] + 1, edges[b + 1]);
      for (let i = edges[b]; i < hi; i++) s += power(i);
      bands[b] = Math.log10(1e-7 + s);
    }
    const old = past[f - 3];
    if (old) for (let b = 0; b < 28; b++) { const up = Math.max(0, bands[b] - Math.max(old[b], past[f - 2][b] - .15)); flux[f] += up / 28; if (b < 7) low[f] += up / 7; }
    past.push(bands);
  }
  // Each band against its own loud moments in this piece of sound. Real silence stays silent.
  const scaled = {};
  for (const key of ['bass', 'level', 'air']) {
    const top = Math.max(quantile(raw[key], .95), key === 'level' ? .004 : .0015);
    scaled[key] = raw[key].map(v => unit(v / top) ** .8);
  }
  const loud = f => unit(raw.level[f] / Math.max(.004, .25 * quantile(raw.level, .95)));
  const rise = flux.map((v, f) => (v + .6 * low[f]) * loud(Math.min(count - 1, f + 3)));
  const top = Math.max(.12, quantile(rise, .99));
  const beats = [];
  for (let f = 1; f < count - 1; f++) {
    if (rise[f] < rise[f - 1] || rise[f] < rise[f + 1]) continue;
    let sum = 0, n = 0;
    for (let k = Math.max(0, f - 40); k < Math.min(count, f + 40); k++) { sum += rise[k]; n++; }
    if (rise[f] < 1.7 * sum / n + .13 * top) continue;
    const force = unit(rise[f] / top), last = beats.at(-1), at = f / 100;
    if (last && at - last.at < .16) { if (force > last.force) beats[beats.length - 1] = { at, force }; continue; }
    beats.push({ at, force });
  }
  return { rate: 100, seconds, ...scaled, beats };
}

// One reading per picture. offset: where in the sound the film starts. react 0..1.5: how strongly.
export function perform(heard, frames, fps, react = 1) {
  const out = { bass: new Float32Array(frames), level: new Float32Array(frames), air: new Float32Array(frames), flash: new Float32Array(frames),
    clock: new Float32Array(frames), wave: new Float32Array(frames), force: new Float32Array(frames), kick: new Float32Array(frames), beats: heard?.beats ?? [], crests: [] };
  const beats = out.beats;
  // One crest may cross the line at a time. The live player takes the first beat that comes and then has to
  // wait. Here the whole song is known: the strongest beats get a crest, at least half a second apart. It sets
  // off a little early, so that it reaches the first letter on the beat.
  const chosen = [];
  for (const b of beats.filter(b => b.force >= .3).sort((x, y) => y.force - x.force || x.at - y.at)) if (chosen.every(c => Math.abs(c.at - b.at) >= .5)) chosen.push(b);
  chosen.sort((x, y) => x.at - y.at);
  // Bright letters must not flash more than three times a second (the usual limit for photosensitive viewers).
  const flashes = [];
  for (const b of [...beats].sort((x, y) => y.force - x.force || x.at - y.at)) if (flashes.every(c => Math.abs(c.at - b.at) >= .34)) flashes.push(b);
  flashes.sort((x, y) => x.at - y.at);
  for (const [i, b] of chosen.entries()) {
    const long = Math.min(1.05, chosen[i + 1] ? chosen[i + 1].at - b.at : 1.05);
    out.crests.push({ at: b.at - .12 * long, long, force: unit(.35 + .75 * b.force) });
  }
  const read = (band, t) => { const x = t * 100, i = Math.min(band.length - 1, Math.floor(x)), j = Math.min(band.length - 1, i + 1); return band[i] + (band[j] - band[i]) * (x - Math.floor(x)); };
  let clock = 0, bass = 0, level = 0, air = 0;
  const follow = (v, to, up, down) => v + (to - v) * (1 - Math.exp(-(to > v ? up : down) / fps));
  for (let f = 0; f < frames; f++) {
    const t = f / fps;
    if (heard) {
      bass = follow(bass, read(heard.bass, t), 40, 9); level = follow(level, read(heard.level, t), 20, 6); air = follow(air, read(heard.air, t), 40, 9);
      out.bass[f] = react * bass; out.level[f] = react * level; out.air[f] = react * air;
      for (const b of flashes) { const since = t + .5 / fps - b.at; if (since < 0) break; if (since < 1) { out.flash[f] = Math.max(out.flash[f], react * b.force * Math.exp(-since * 8.7)); out.kick[f] = Math.max(out.kick[f], react * b.force * Math.exp(-since * 7)); } }
      const c = out.crests.findLast(c => c.at <= t + .5 / fps);
      if (c && t < c.at + c.long) { out.wave[f] = Math.max(.001, (t - c.at) / c.long); out.force[f] = react * c.force; }
      // Without a meter the player's clock runs at .93. Loud passages move faster.
      clock += (.93 + .55 * react * level) / fps;
    } else clock += 1 / fps;
    out.clock[f] = clock;
  }
  return out;
}
