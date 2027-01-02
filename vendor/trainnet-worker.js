/* The training of the Train Network step — generated from nanoodle-js/src/trainnet by scripts/gen-js-engine.mjs */
(function desk(kit, post, listen) {
  /** The leader's end of a line to one helper. hear() gives its next answer. */
  function line(port) {
    const answers = [], waiting = [];
    port.onmessage = ({ data }) => { const next = waiting.shift(); if (next) next(data); else answers.push(data); };
    return { send: (message) => port.postMessage(message), hear: async () => (answers.length ? answers.shift() : new Promise((go) => waiting.push(go))) };
  }
  let over = false;
  listen(async (message) => {
    if (message.stop) over = true;
    else if (message.line) kit.help((answer) => message.line.postMessage(answer), (hear) => { message.line.onmessage = ({ data }) => hear(data); });
    else { try { post({ done: await kit.train(message.train, (news) => post({ news }), () => over, message.lines.map(line)) }); } catch (error) { post({ error: String(error?.message ?? error) }); } }
  });
})((function trainKit(GEMM) {
  const memory = new WebAssembly.Memory({ initial: 64, maximum: 16384 });
  const bytesOf = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const fused = bytesOf(GEMM.fused), code = WebAssembly.validate(fused) ? fused : bytesOf(GEMM.plain);
  let F = new Float32Array(memory.buffer), I = new Int32Array(memory.buffer), top = 16, kernel;

  /** Room for n numbers. Addresses count in numbers, not bytes. */
  function room(n) {
    const at = top;
    top += Math.ceil(n / 4) * 4;
    const short = top * 4 - memory.buffer.byteLength;
    if (short > 0) { memory.grow(Math.ceil(short / 65536)); F = new Float32Array(memory.buffer); I = new Int32Array(memory.buffer); }
    return at;
  }

  /** The same seed gives the same network on the same computer. */
  function chance(seed) {
    let s = seed >>> 0, kept = null;
    const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const normal = () => {
      if (kept !== null) { const v = kept; kept = null; return v; }
      const r = Math.sqrt(-2 * Math.log(1 - next())), a = 2 * Math.PI * next();
      kept = r * Math.sin(a);
      return r * Math.cos(a);
    };
    return { next, normal };
  }

  /** All numbers that one side learns, in one block: the values, then their gradients, Adam's average and a slow average that is served. */
  function learner() {
    const parts = [];
    let all = 0, at = 0;
    return {
      parts,
      get size() { return all; },
      get w() { return at; },
      get g() { return at + all; },
      add(name, n, fill) { const part = { name, n, fill, from: all }; all += Math.ceil(n / 4) * 4; parts.push(part); return part; },
      /** Find room once every part is known. */
      settle() {
        at = room(4 * all);
        for (const part of parts) {
          part.w = at + part.from; part.g = part.w + all; part.slow = part.w + 3 * all;
          for (let i = 0; i < part.n; i++) F[part.w + i] = F[part.slow + i] = part.fill(i);
        }
      },
      clear() { F.fill(0, at + all, at + 2 * all); },
      /** One Adam step without momentum, which suits two networks that answer each other. */
      step(lr, t, decay) {
        const b = 0.99, fix = 1 / (1 - b ** t);
        for (let w = at, g = at + all, v = g + all, slow = v + all; w < at + all; w++, g++, v++, slow++) {
          const d = F[g], s = F[v] = b * F[v] + (1 - b) * d * d;
          F[w] -= lr * d / (Math.sqrt(s * fix) + 1e-8);
          F[slow] += (1 - decay) * (F[w] - F[slow]);
        }
      },
    };
  }

  const LEAK = 0.2, GAIN = Math.SQRT2 / Math.sqrt(1 + LEAK * LEAK);

  /** Where each number of a filter's window comes from. Edges wrap around, or repeat their last pixel. */
  function windows(size, width, stride, wrap) {
    const out = size / stride, map = room(width * width * out * out), from = -((width - 1) >> 1);
    const place = (v, around) => (around ? (v + size) % size : Math.min(size - 1, Math.max(0, v)));
    let i = map;
    for (let dy = 0; dy < width; dy++) for (let dx = 0; dx < width; dx++) for (let y = 0; y < out; y++) for (let x = 0; x < out; x++) {
      I[i++] = 4 * (place(y * stride + from + dy, wrap[0]) * size + place(x * stride + from + dx, wrap[1]));
    }
    return map;
  }

  /** A convolution for a batch. run() fills its output, back() its gradients and, if asked, those of its input. */
  function conv(own, name, { from, to, size, width, stride, wrap, batch, gain = GAIN, rng, work, slowly }) {
    const out = size / stride, area = out * out, k = from * width * width, cells = width * width * area;
    const map = windows(size, width, stride, wrap), scale = gain / Math.sqrt(k);
    const w = own.add(name, to * k, () => rng.normal() * scale), b = own.add(name + ".bias", to, () => 0), y = room(batch * to * area), dy = room(batch * to * area);
    return {
      y, dy, to, out,
      run(x, n, slow) {
        const col = work.col(k * area), W = slow ? w.slow : w.w, B = slow ? b.slow : b.w;
        for (let s = 0; s < n; s++) {
          const at = y + s * to * area;
          for (let c = 0; c < to; c++) F.fill(F[B + c], at + c * area, at + (c + 1) * area);
          for (let c = 0; c < from; c++) kernel.gather(4 * (col + c * cells), 4 * (x + (s * from + c) * size * size), 4 * map, cells);
          kernel.gemm(to, area, k, 4 * W, 4 * k, 4, 4 * col, 4 * area, 4, 4 * at, 4 * area, 4 * work.pack(to, area, k));
        }
      },
      back(x, n, dx, weights = true) {
        const col = work.col(k * area);
        for (let s = 0; s < n; s++) {
          const at = dy + s * to * area;
          if (weights) {
            for (let c = 0; c < to; c++) { let sum = 0; for (let i = at + c * area; i < at + (c + 1) * area; i++) sum += F[i]; F[b.g + c] += sum; }
            for (let c = 0; c < from; c++) kernel.gather(4 * (col + c * cells), 4 * (x + (s * from + c) * size * size), 4 * map, cells);
            kernel.gemm(to, k, area, 4 * at, 4 * area, 4, 4 * col, 4, 4 * area, 4 * w.g, 4 * k, 4 * work.pack(to, k, area));
          }
          if (dx) {
            F.fill(0, col, col + k * area);
            kernel.gemm(k, area, to, 4 * w.w, 4, 4 * k, 4 * at, 4 * area, 4, 4 * col, 4 * area, 4 * work.pack(k, area, to));
            for (let c = 0; c < from; c++) kernel.scatter(4 * (dx + (s * from + c) * size * size), 4 * (col + c * cells), 4 * map, cells);
          }
        }
      },
    };
  }

  /** Shared space for copies. It grows to the largest that any layer asks for. */
  function workspace() {
    let col = 0, colSize = 0, pack = 0, packSize = 0;
    return {
      col(n) { if (n > colSize) { colSize = n; col = room(n); } return col; },
      pack(m, n, k) { const need = 32 + (m + 3) * k + (n + 7) * k; if (need > packSize) { packSize = need; pack = room(need); } return pack; },
    };
  }

  const leaky = (at, n) => { for (let i = at; i < at + n; i++) if (F[i] < 0) F[i] *= LEAK; };
  const leakyBack = (y, dy, n) => { for (let i = 0; i < n; i++) if (F[y + i] < 0) F[dy + i] *= LEAK; };

  /** Give every pixel the same strength across its channels. It keeps the generator steady and needs nothing stored. */
  function level(y, keep, n, channels, area) {
    for (let s = 0; s < n; s++) for (let p = 0; p < area; p++) {
      let sum = 1e-6;
      const at = y + s * channels * area + p;
      for (let c = 0; c < channels; c++) { const v = F[at + c * area]; sum += v * v; }
      const r = F[keep + s * area + p] = Math.sqrt(channels / sum);
      for (let c = 0; c < channels; c++) F[at + c * area] *= r;
    }
  }
  function levelBack(y, dy, keep, n, channels, area) {
    for (let s = 0; s < n; s++) for (let p = 0; p < area; p++) {
      const at = s * channels * area + p, r = F[keep + s * area + p];
      let dot = 0;
      for (let c = 0; c < channels; c++) dot += F[y + at + c * area] * F[dy + at + c * area];
      dot /= channels;
      for (let c = 0; c < channels; c++) F[dy + at + c * area] = r * (F[dy + at + c * area] - dot * F[y + at + c * area]);
    }
  }

  /** Twice the size. Smooth blends neighbors, plain repeats pixels, which suits hard edges. */
  function taps(size, wrap, smooth) {
    const out = size * 2, place = (v, around) => (around ? (v + size) % size : Math.min(size - 1, Math.max(0, v)));
    const map = room((smooth ? 4 : 1) * out * out);
    for (let y = 0, i = map; y < out; y++) for (let x = 0; x < out; x++) {
      const y0 = y >> 1, x0 = x >> 1, y1 = place(y0 + (y & 1 ? 1 : -1), wrap[0]), x1 = place(x0 + (x & 1 ? 1 : -1), wrap[1]);
      for (const from of smooth ? [y0 * size + x0, y0 * size + x1, y1 * size + x0, y1 * size + x1] : [y0 * size + x0]) I[i++] = 4 * from;
    }
    return { map, count: out * out, from: size * size, smooth };
  }
  function grow({ map, count, from, smooth }, x, y, planes) {
    for (let p = 0; p < planes; p++) {
      if (smooth) kernel.blend(4 * (y + p * count), 4 * (x + p * from), 4 * map, count, 0.5625, 0.1875, 0.1875, 0.0625);
      else kernel.gather(4 * (y + p * count), 4 * (x + p * from), 4 * map, count);
    }
  }
  function growBack({ map, count, from, smooth }, dx, dy, planes) {
    for (let p = 0; p < planes; p++) {
      if (smooth) kernel.spread(4 * (dx + p * from), 4 * (dy + p * count), 4 * map, count, 0.5625, 0.1875, 0.1875, 0.0625);
      else kernel.scatter(4 * (dx + p * from), 4 * (dy + p * count), 4 * map, count);
    }
  }

  /** One code becomes one sample: a linear layer to 4 x 4, then twice the size and a convolution until it is large enough. */
  function generator(plan, batch, rng, work) {
    const own = learner(), { code, widths, channels, size, wrap, smooth } = plan, first = widths[0], start = size / 2 ** (widths.length - 1);
    const w = own.add("in", first * start * start * code, () => rng.normal() * GAIN / Math.sqrt(code)), b = own.add("in.bias", first * start * start, () => 0);
    const n0 = first * start * start, h0 = room(batch * n0), d0 = room(batch * n0), keep0 = room(batch * start * start);
    const stages = widths.slice(1).map((to, i) => {
      const from = widths[i], half = start * 2 ** i, full = half * 2;
      return { from, to, half, full, taps: taps(half, wrap, smooth), x: room(batch * from * full * full), dx: room(batch * from * full * full), keep: room(batch * full * full),
        conv: conv(own, "conv" + (i + 1), { from, to, size: full, width: 3, stride: 1, wrap, batch, rng, work }) };
    });
    const last = conv(own, "out", { from: widths.at(-1), to: channels, size, width: 3, stride: 1, wrap, batch, rng, work, gain: 0.5 });
    own.settle();
    return {
      own, y: last.y, dy: last.dy,
      run(z, n, slow) {
        F.fill(0, h0, h0 + n * n0);
        kernel.gemm(n, n0, code, 4 * z, 4 * code, 4, 4 * (slow ? w.slow : w.w), 4, 4 * code, 4 * h0, 4 * n0, 4 * work.pack(n, n0, code));
        const B = slow ? b.slow : b.w;
        for (let s = 0; s < n; s++) for (let i = 0; i < n0; i++) F[h0 + s * n0 + i] += F[B + i];
        level(h0, keep0, n, first, start * start); leaky(h0, n * n0);
        let x = h0;
        for (const s of stages) {
          grow(s.taps, x, s.x, n * s.from); s.conv.run(s.x, n, slow);
          level(s.conv.y, s.keep, n, s.to, s.full * s.full); leaky(s.conv.y, n * s.to * s.full * s.full);
          x = s.conv.y;
        }
        last.run(x, n, slow);
      },
      /** From the gradient in dy to all weights, and into dz. */
      back(n, dz) {
        for (let i = stages.length - 1, above = last; i >= 0; i--) {
          const s = stages[i], all = n * s.to * s.full * s.full;
          F.fill(0, s.conv.dy, s.conv.dy + all);
          if (above === last) last.back(s.conv.y, n, s.conv.dy);
          else { F.fill(0, above.dx, above.dx + n * above.from * above.full * above.full); above.conv.back(above.x, n, above.dx); growBack(above.taps, s.conv.dy, above.dx, n * above.from); }
          this.undo(s, n);
          above = s;
        }
        const s = stages[0];
        F.fill(0, d0, d0 + n * n0); F.fill(0, s.dx, s.dx + n * s.from * s.full * s.full);
        s.conv.back(s.x, n, s.dx); growBack(s.taps, d0, s.dx, n * s.from);
        unleak(h0, d0, keep0, n, first, start * start);
        for (let t = 0; t < n; t++) for (let i = 0; i < n0; i++) F[b.g + i] += F[d0 + t * n0 + i];
        kernel.gemm(n0, code, n, 4 * d0, 4, 4 * n0, 4 * this.z, 4 * code, 4, 4 * w.g, 4 * code, 4 * work.pack(n0, code, n));
        F.fill(0, dz, dz + n * code);
        kernel.gemm(n, code, n0, 4 * d0, 4 * n0, 4, 4 * w.w, 4 * code, 4, 4 * dz, 4 * code, 4 * work.pack(n, code, n0));
      },
      undo(s, n) { unleak(s.conv.y, s.conv.dy, s.keep, n, s.to, s.full * s.full); },
    };
  }
  /** Back through the activation and the leveling. y holds the activated values, so the leveled ones come back first. */
  function unleak(y, dy, keep, n, channels, area) {
    leakyBack(y, dy, n * channels * area);
    for (let i = y; i < y + n * channels * area; i++) if (F[i] < 0) F[i] /= LEAK;
    levelBack(y, dy, keep, n, channels, area);
    leaky(y, n * channels * area);
  }

  /** One sample becomes one number: how real it looks. */
  function critic(plan, batch, rng, work) {
    const own = learner(), { channels, size, wrap } = plan, layers = [];
    let from = channels, now = size;
    for (const [i, to] of plan.critic.entries()) { layers.push(conv(own, "see" + i, { from, to, size: now, width: 4, stride: 2, wrap, batch, rng, work })); from = to; now /= 2; }
    const n0 = from * now * now, w = own.add("score", n0, () => rng.normal() / Math.sqrt(n0)), end = layers.at(-1);
    own.settle();
    return {
      own,
      run(x, n) {
        layers.forEach((l, i) => { l.run(i ? layers[i - 1].y : x, n); leaky(l.y, n * l.to * l.out * l.out); });
        return Array.from({ length: n }, (_, s) => { let sum = 0; for (let i = 0; i < n0; i++) sum += F[w.w + i] * F[end.y + s * n0 + i]; return sum; });
      },
      /** score: the gradient at each sample's score. dx: where the gradient of the picture goes, if it is wanted. */
      back(x, n, score, dx, weights = true) {
        for (let s = 0; s < n; s++) for (let i = 0; i < n0; i++) {
          F[end.dy + s * n0 + i] = score[s] * F[w.w + i];
          if (weights) F[w.g + i] += score[s] * F[end.y + s * n0 + i];
        }
        for (let i = layers.length - 1; i >= 0; i--) {
          const l = layers[i], below = layers[i - 1];
          leakyBack(l.y, l.dy, n * l.to * l.out * l.out);
          if (below) F.fill(0, below.dy, below.dy + n * below.to * below.out * below.out);
          l.back(below ? below.y : x, n, below ? below.dy : dx, weights);
        }
      },
    };
  }

  /**
   * Where each example lies along the directions in which the examples differ most, scaled to a spread of one. The particles
   * start there, so that the generator only has to learn to draw. Found by multiplying with the examples again and again.
   */
  function summaries(data, rows, dims, size, rng, work) {
    const x = room(rows * dims), alike = room(rows * rows), basis = room(rows * size), next = room(rows * size);
    const middle = new Float64Array(dims);
    for (let r = 0; r < rows; r++) for (let i = 0; i < dims; i++) middle[i] += data[r * dims + i] / rows;
    for (let r = 0; r < rows; r++) for (let i = 0; i < dims; i++) F[x + r * dims + i] = (data[r * dims + i] - middle[i]) / 127;
    F.fill(0, alike, alike + rows * rows);
    // In pieces, so that the copies stay small.
    for (let i = 0; i < dims; i += 512) { const k = Math.min(512, dims - i); kernel.gemm(rows, rows, k, 4 * (x + i), 4 * dims, 4, 4 * (x + i), 4, 4 * dims, 4 * alike, 4 * rows, 4 * work.pack(rows, rows, k)); }
    for (let i = 0; i < rows * size; i++) F[basis + i] = rng.normal();
    for (let turn = 0; turn < 12; turn++) {
      for (let c = 0; c < size; c++) { // make the columns independent of each other
        for (let b = 0; b < c; b++) { let dot = 0; for (let r = 0; r < rows; r++) dot += F[basis + r * size + b] * F[basis + r * size + c]; for (let r = 0; r < rows; r++) F[basis + r * size + c] -= dot * F[basis + r * size + b]; }
        let sum = 1e-20; for (let r = 0; r < rows; r++) sum += F[basis + r * size + c] ** 2;
        for (let r = 0; r < rows; r++) F[basis + r * size + c] /= Math.sqrt(sum);
      }
      if (turn === 11) break;
      F.fill(0, next, next + rows * size);
      kernel.gemm(rows, size, rows, 4 * alike, 4 * rows, 4, 4 * basis, 4 * size, 4, 4 * next, 4 * size, 4 * work.pack(rows, size, rows));
      F.copyWithin(basis, next, next + rows * size);
    }
    return F.slice(basis, basis + rows * size).map((v) => v * Math.sqrt(rows));
  }

  const sigmoid = (v) => 1 / (1 + Math.exp(-v));

  const PARTS = 4; // Every batch is worked on in four parts, on as many threads as there are. The result is the same on one.

  /** One part of every batch: its own copy of both networks, and the gradients that its examples ask for. */
  function bench({ data, plan, batch, seed, steady, adversarial, pair }, part) {
    start();
    const n = batch / PARTS, rng = chance(seed * 7919 + part + 1), work = workspace(), dims = plan.channels * plan.size ** 2;
    const G = generator(plan, n, rng, work), D = critic(plan, 3 * n, rng, work), other = (s) => (s + 1) % n;
    const z = G.z = room(n * plan.code), dz = room(n * plan.code), real = room(3 * n * dims), fake = real + n * dims, near = fake + n * dims, dx = room(n * dims);
    let scores;
    /** The gradients of the generator: redraw the example, and raise the critic's score. */
    function drawing(fight, tie) {
      F.fill(0, G.dy, G.dy + n * dims);
      if (fight) {
        const now = D.run(fake, n);
        F.fill(0, dx, dx + n * dims);
        D.back(fake, n, now.map((v, s) => -adversarial * sigmoid(scores[other(s)] - v) / batch), dx, false);
        for (let i = 0; i < n * dims; i++) F[G.dy + i] = F[dx + i];
      }
      for (let i = 0; i < n * dims; i++) F[G.dy + i] += tie * (F[G.y + i] - F[real + i]);
      G.own.clear();
      G.back(n, dz);
      return { g: F.slice(G.own.g, G.own.g + G.own.size), dz: F.slice(dz, dz + n * plan.code) };
    }
    return {
      /** Draw. Without a fight that gives the generator's gradients at once. With one, the critic's come first. */
      first({ step, ids, codes, g, fight, tie }) {
        F.set(g, G.own.w); F.set(codes, z);
        ids.forEach((id, s) => { for (let i = 0, at = id * dims; i < dims; i++) F[real + s * dims + i] = data[at + i] / 127; });
        G.run(z, n);
        if (!fight) return drawing(false, tie);
        F.copyWithin(fake, G.y, G.y + n * dims);
        // The critic learns to score an example above a drawn one. A small nudge to a picture must not change its score
        // much, which keeps its advice useful. All three go through it at once.
        const nudged = (step + part) % 2 ? 0 : n, push = new Float64Array(3 * n);
        for (let i = 0; i < n * dims; i++) F[near + i] = F[real + nudged * dims + i] + 0.05 * rng.normal();
        scores = D.run(real, 3 * n);
        for (let s = 0; s < n; s++) {
          const v = sigmoid(scores[n + s] - scores[other(s)]) / batch, pull = 4 * steady * (scores[2 * n + s] - scores[nudged + s]) / batch;
          push[n + s] += v; push[other(s)] -= v;
          push[2 * n + s] += pull; push[nudged + s] -= pull;
        }
        D.own.clear();
        D.back(real, 3 * n, push, 0);
        return { d: F.slice(D.own.g, D.own.g + D.own.size) };
      },
      then({ tie }) { return drawing(true, tie); },
      critic(d) { F.set(d, D.own.w); },
    };
  }

  /** In a worker: hold some parts of every batch, and answer with their gradients. */
  function help(post, listen) {
    let mine;
    listen((message) => {
      if (message.job) { mine = message.parts.map((part) => bench(message.job, part)); return; }
      if (message.d) mine.forEach((b) => b.critic(message.d));
      if (message.ask) post(mine.map((b, i) => b[message.ask]({ ...message, ...message.each?.[i] })));
    });
  }

  /**
   * @param {object} job
   * @param {Int8Array} job.data examples one after another, -127 to 127, each channels x size x size
   * @param {number} job.count how many of them to learn from. The next `held` are kept for the score
   * @param {object} job.plan { code, widths, critic, channels, size, wrap: [rows, columns], smooth }
   * @param {(news: object) => unknown} tell hears { step, steps, fight, seconds } while it works, and at each look also { score, best, own, floor, samples, shown }
   * @param {() => boolean} stopped
   * @param {{ send: Function, hear: Function }[]} crew workers that run help(). Without any, this thread does it all
   * → { weights: { name: Float32Array }, codes: Float32Array, score, own, floor, step, steps, seconds, parameters }
   */
  async function train({ data, count, held, plan, steps = 1500, seconds = 90, batch = 16, seed = 1, rate = 0.002, pair = 4, looks = 8, adversarial = 1, sway = 0.08, steady = 30, drift = 4, versus = 0.3 }, tell = () => {}, stopped = () => false, crew = []) {
    start();
    const rng = chance(seed), work = workspace(), dims = plan.channels * plan.size ** 2, rows = count, n = batch / PARTS;
    const G = generator(plan, batch, rng, work), D = critic(plan, 1, rng, work), table = learner();
    const starts = summaries(data.subarray(0, rows * dims), rows, dims, plan.code, rng, work);
    const codes = table.add("codes", rows * plan.code, (i) => starts[i]), z = room(batch * plan.code);
    table.settle();
    const job = { data: data.slice(0, rows * dims), plan, batch, seed, steady, adversarial, pair };
    const held4 = Array.from({ length: PARTS }, (_, i) => i), teams = (crew.length ? crew.slice(0, PARTS) : [null]).map((c, i, list) => ({ c, parts: held4.filter((part) => part % list.length === i) }));
    for (const team of teams) if (team.c) team.c.send({ job, parts: team.parts }); else team.mine = team.parts.map((part) => bench(job, part));
    /** Ask everyone and sort the answers by part. */
    async function ask(name, shared, each) {
      const answers = [];
      await Promise.all(teams.map(async ({ c, parts, mine }) => {
        const own = parts.map((part) => each?.[part]);
        if (c) { c.send({ ask: name, ...shared, each: own }); (await c.hear()).forEach((a, i) => { answers[parts[i]] = a; }); return; }
        mine.forEach((b, i) => { if (shared.d) b.critic(shared.d); answers[parts[i]] = b[name]({ ...shared, ...own[i] }); });
      }));
      return answers;
    }
    const gather = (own, lists) => { own.clear(); for (const list of lists) for (let i = 0, at = own.g; i < list.length; i++) F[at + i] += list[i]; };

    // ---- the score: how far drawn samples are from examples that were never shown, in several simple measures
    const RAYS = 48, TICK_MS = 700, pick = Math.min(192, rows, held), rays = room(RAYS * dims), seen = room(pick * dims), cast = room(RAYS * pick);
    for (let i = 0; i < RAYS * dims; i++) F[rays + i] = rng.normal() / Math.sqrt(dims);
    /** Of the samples at `seen`: 48 random mixtures of their pixels, then brightness, contrast and how much changes across, down and over time. */
    function features() {
      const size = plan.size, area = size * size, out = Array.from({ length: RAYS + 5 }, () => new Float64Array(pick));
      F.fill(0, cast, cast + RAYS * pick);
      for (let i = 0; i < dims; i += 512) { const k = Math.min(512, dims - i); kernel.gemm(RAYS, pick, k, 4 * (rays + i), 4 * dims, 4, 4 * (seen + i), 4, 4 * dims, 4 * cast, 4 * pick, 4 * work.pack(RAYS, pick, k)); }
      for (let r = 0; r < RAYS; r++) for (let s = 0; s < pick; s++) out[r][s] = F[cast + r * pick + s];
      for (let s = 0; s < pick; s++) {
        let sum = 0, square = 0, across = 0, down = 0, along = 0;
        for (let i = 0, at = seen + s * dims; i < dims; i++) {
          const v = F[at + i];
          sum += v; square += v * v;
          if (i % size) across += Math.abs(v - F[at + i - 1]);
          if (i % area >= size) down += Math.abs(v - F[at + i - size]);
          if (i >= area) along += Math.abs(v - F[at + i - area]);
        }
        [sum, square, across, down, along].forEach((v, i) => { out[RAYS + i][s] = v / dims; });
      }
      return out;
    }
    const sorted = (lists) => lists.map((list) => list.slice().sort());
    const show = (first) => { for (let i = 0; i < pick * dims; i++) F[seen + i] = data[first * dims + i] / 127; return features(); };
    const truth = sorted(show(count));
    let strength = 0;
    for (let i = 0; i < pick * dims; i++) strength += F[seen + i] ** 2 / (pick * dims);
    // What is the same in all examples, such as their brightness, would otherwise outweigh everything else.
    const spread = truth.map((list) => { const mean = list.reduce((a, b) => a + b, 0) / pick; return Math.sqrt(list.reduce((a, b) => a + (b - mean) ** 2, 0) / pick) + 0.04 * Math.sqrt(strength) + 1e-4; });
    /** The mixtures together count as much as the five plain measures. */
    const distance = (found) => {
      const each = found.map((list, f) => list.reduce((sum, v, i) => sum + Math.abs(v - truth[f][i]), 0) / pick / spread[f]), mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
      return (mean(each.slice(0, RAYS)) + mean(each.slice(RAYS))) / 2;
    };
    const floor = distance(sorted(show(0))), shown = Array.from({ length: pick }, (_, i) => Math.floor(i * rows / pick));
    for (let s = 0; s < pick; s++) for (let i = 0; i < dims; i++) F[seen + s * dims + i] = data[shown[s] * dims + i] / 127;
    const models = features();
    /** The share of drawn samples that look more like their own example than like any other. What an example is known for then holds for its particle too. */
    const faithful = (found) => {
      let own = 0;
      for (let s = 0; s < pick; s++) {
        let least = Infinity, nearest = -1;
        for (let e = 0; e < pick; e++) { let far = 0; for (let f = 0; f < found.length; f++) far += ((found[f][s] - models[f][e]) / spread[f]) ** 2; if (far < least) { least = far; nearest = e; } }
        if (nearest === s) own++;
      }
      return own / pick;
    };

    const order = Array.from({ length: rows }, (_, i) => i), began = Date.now();
    let best = null, turn = rows, rested = Date.now(), ticked = Date.now(), step = 0, look = 0, end = steps, fights = 0;
    const next = () => { if (turn >= rows) { for (let i = rows - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } turn = 0; } return order[turn++]; };

    while (step < end) {
      step++;
      const t = step / end, lr = rate * Math.min(1, step / 30) * (t < 0.5 ? 1 : 0.1 + 0.9 * (1 - (t - 0.5) / 0.5)), decay = Math.min(0.995, step / (step + 20));
      const fight = adversarial > 0 && t > versus, tie = pair * 64 * (fight ? 1 - 0.7 * t : 1) / (batch * dims);
      const ids = Array.from({ length: batch }, next);
      const each = held4.map((part) => {
        const own = ids.slice(part * n, (part + 1) * n), list = new Float32Array(n * plan.code);
        // Around each code a little noise, so that the places between particles make sense too.
        own.forEach((id, s) => { for (let i = 0; i < plan.code; i++) list[s * plan.code + i] = F[codes.w + id * plan.code + i] + sway * rng.normal(); });
        return { ids: own, codes: list };
      });
      let answers = await ask("first", { step, fight, tie, g: F.slice(G.own.w, G.own.w + G.own.size), ...(fight && { d: F.slice(D.own.w, D.own.w + D.own.size) }) }, each);
      if (fight) {
        gather(D.own, answers.map((a) => a.d));
        D.own.step(lr, ++fights, 0);
        answers = await ask("then", { tie, d: F.slice(D.own.w, D.own.w + D.own.size) });
      }
      gather(G.own, answers.map((a) => a.g));
      G.own.step(lr, step, decay);
      // Only the codes that were used move, and a light pull keeps them from running away.
      ids.forEach((id, s) => {
        const move = answers[Math.floor(s / n)].dz;
        for (let i = 0; i < plan.code; i++) {
          const at = id * plan.code + i, d = move[(s % n) * plan.code + i], square = at + codes.w + 2 * table.size, v = F[square] = 0.9 * F[square] + 0.1 * d * d;
          F[codes.w + at] = 0.9995 * F[codes.w + at] - drift * lr * d / (Math.sqrt(v) + 1e-8);
          F[codes.slow + at] += 0.5 * (F[codes.w + at] - F[codes.slow + at]);
        }
      });

      const now = Date.now();
      // A slow computer trains for as long as agreed and then finishes with fewer steps.
      if (step === 40) end = Math.max(Math.min(80, steps), Math.min(steps, Math.floor(40 * seconds * 1000 / Math.max(1, now - began))));
      if (step >= Math.round(end * (look + 1) / looks) || step === end) {
        look++;
        for (let at = 0; at < pick; at += batch) {
          const some = Math.min(batch, pick - at);
          for (let s = 0; s < some; s++) { const from = codes.slow + shown[at + s] * plan.code; F.copyWithin(z + s * plan.code, from, from + plan.code); }
          G.run(z, some, true);
          for (let i = 0; i < some * dims; i++) F[seen + at * dims + i] = Math.max(-1, Math.min(1, F[G.y + i]));
        }
        const found = features(), score = distance(sorted(found));
        if (!Number.isFinite(score)) throw new Error("the training went astray");
        if (!best || score <= best.score) best = { score, own: faithful(found), step, weights: Object.fromEntries(G.own.parts.map((p) => [p.name, F.slice(p.slow, p.slow + p.n)])), codes: F.slice(codes.slow, codes.slow + codes.n) };
        ticked = Date.now();
        await tell({ step, steps: end, score, best: best.score, own: best.own, fight, floor, seconds: (now - began) / 1000, samples: F.slice(seen, seen + 8 * dims), shown: shown.slice(0, 8) });
        rested = Date.now();
      } else if (now - ticked > TICK_MS) {
        ticked = now;
        await tell({ step, steps: end, fight, seconds: (now - began) / 1000 });
      } else if (now - rested > 40) { await new Promise((go) => setTimeout(go)); rested = Date.now(); }
      if (stopped()) return null;
    }
    return { ...best, steps: end, floor, seconds: (Date.now() - began) / 1000, parameters: G.own.parts.reduce((sum, p) => sum + p.n, 0) };
  }

  const start = () => { kernel ??= new WebAssembly.Instance(new WebAssembly.Module(code), { m: { memory } }).exports; return { numbers: () => F, room, chance, workspace, generator, critic }; };
  return { train, help, start };
})({"fused":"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","plain":"AGFzbQEAAAABLARgBH9/f38AYAh/f39/fX19fQBgB39/f39/f38AYAx/f39/f39/f39/f38AAg0BAW0GbWVtb3J5AgABAwgHAAABAQACAwcsBQZnYXRoZXIAAAdzY2F0dGVyAAEFYmxlbmQAAgZzcHJlYWQAAwRnZW1tAAYK6gsHLAADQCAAIAEgAigCAGoqAgA4AgAgAEEEaiEAIAJBBGohAiADQQFrIgMNAAsLOAEBfwNAIAAgAigCAGohBCAEIAQqAgAgASoCAJI4AgAgAUEEaiEBIAJBBGohAiADQQFrIgMNAAsLXAADQCAAIAQgASACKAIAaioCAJQgBSABIAIoAgRqKgIAlJIgBiABIAIoAghqKgIAlCAHIAEgAigCDGoqAgCUkpI4AgAgAEEEaiEAIAJBEGohAiADQQFrIgMNAAsLjwECAX8BfQNAIAEqAgAhCSAAIAIoAgBqIQggCCAIKgIAIAQgCZSSOAIAIAAgAigCBGohCCAIIAgqAgAgBSAJlJI4AgAgACACKAIIaiEIIAggCCoCACAGIAmUkjgCACAAIAIoAgxqIQggCCAIKgIAIAcgCZSSOAIAIAFBBGohASACQRBqIQIgA0EBayIDDQALC/4BAQt7A0AgAv0ABAAhBCAC/QAEECEFIAH9CQIAIQYgByAGIAT95gH95AEhByAIIAYgBf3mAf3kASEIIAH9CQIEIQYgCSAGIAT95gH95AEhCSAKIAYgBf3mAf3kASEKIAH9CQIIIQYgCyAGIAT95gH95AEhCyAMIAYgBf3mAf3kASEMIAH9CQIMIQYgDSAGIAT95gH95AEhDSAOIAYgBf3mAf3kASEOIAFBEGohASACQSBqIQIgAEEBayIADQALIAMgB/0LBAAgAyAI/QsEECADIAn9CwQgIAMgCv0LBDAgAyAL/QsEQCADIAz9CwRQIAMgDf0LBGAgAyAO/QsEcAvPBAIHfwh7IAJBAnQhDQNAQQAhCCADIQsCQCAHIAJqIABMBEAgBEEERgRAA0AgBiAL/QAEAP0LBAAgAkEIRgRAIAYgC/0ABBD9CwQQCyAGIA1qIQYgCyAFaiELIAhBAWoiCCABSA0ACwwCCyAFQQRGBEACQANAIAhBBGogAUoNAUEAIQkgCyEKIAYhDANAIAr9AAQAIQ4gCiAEaiEKIAr9AAQAIQ8gCiAEaiEKIAr9AAQAIRAgCiAEaiEKIAr9AAQAIREgCiAEaiEKIA4gD/0NAAECAxAREhMEBQYHFBUWFyESIBAgEf0NAAECAxAREhMEBQYHFBUWFyETIA4gD/0NCAkKCxgZGhsMDQ4PHB0eHyEUIBAgEf0NCAkKCxgZGhsMDQ4PHB0eHyEVIAwgEiAT/Q0AAQIDBAUGBxAREhMUFRYX/QsEACAMIA1qIBIgE/0NCAkKCwwNDg8YGRobHB0eH/0LBAAgDCANQQF0aiAUIBX9DQABAgMEBQYHEBESExQVFhf9CwQAIAwgDUEDbGogFCAV/Q0ICQoLDA0ODxgZGhscHR4f/QsEACAMQRBqIQwgCUEEaiIJIAJIDQALIAYgDUECdGohBiALQRBqIQsgCEEEaiEIDAALCwsLIAggAU4NAANAQQAhCSALIQoDQCAGIAcgCWogAEgEfSAKKgIABUMAAAAACzgCACAKIARqIQogBkEEaiEGIAlBAWoiCSACSA0ACyALIAVqIQsgCEEBaiIIIAFIDQALCyADIAQgAmxqIQMgByACaiIHIABIDQALC8ICAQ1/IAtBgAFqIQ4gAkEEdCEWIAJBBXQhFyAOIBYgAEEDakECdmxqIQ8gACACQQQgAyAEIAUgDhAFIAEgAkEIIAYgCCAHIA8QBQNAIAEgDWshFSAVQQhKBEBBCCEVC0EAIQwgDiEYA0AgACAMayEUIBRBBEoEQEEEIRQLIAIgGCAPIAsQBEEAIREDQCAJIAwgEWogCmxqIA1BAnRqIRMgCyARQQV0aiEQIBVBCEYEQCATIBP9AAQAIBD9AAQA/eQB/QsEACATIBP9AAQQIBD9AAQQ/eQB/QsEEAVBACESA0AgEyATKgIAIBAqAgCSOAIAIBNBBGohEyAQQQRqIRAgEkEBaiISIBVIDQALCyARQQFqIhEgFEgNAAsgGCAWaiEYIAxBBGoiDCAASA0ACyAPIBdqIQ8gDUEIaiINIAFIDQALCw=="}),(m)=>postMessage(m),(f)=>{onmessage=(e)=>f(e.data)});
