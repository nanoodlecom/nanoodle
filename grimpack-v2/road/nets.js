/* The deployed ParticleGAN forwards. Each f32le field contains the
   original words from the served PyTorch modules. Base64 transports them
   through the same offline script for the page, replays and workers.
   JS arithmetic uses numbers. Each forward reuses its own scratch arrays. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build();
  else root.RoadNets = build();
})(globalThis, function () {
  "use strict";
  function unpack(value) {
    let bytes;
    if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(value);
    else {
      const raw = atob(value);
      bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    }
    if (!bytes.length || bytes.length % 4) throw Error("Invalid float data");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = new Float64Array(bytes.length / 4);
    for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(4 * i, true);
    if (!out.every(Number.isFinite)) throw Error("Non-finite model");
    return out;
  }
  function dense(layer, leaky = false) {
    const [n, m, words] = layer,
      w = unpack(words);
    if (w.length !== (n + 1) * m) throw Error("Invalid layer shape");
    const out = new Float64Array(m);
    return (input) => {
      if (input.length !== n) throw Error("Invalid observation size");
      let at = 0;
      for (let i = 0; i < m; i++) {
        let x = 0;
        for (let j = 0; j < n; j++) x += w[at++] * input[j];
        x += w[at++];
        out[i] = leaky && x < 0 ? 0.2 * x : x;
      }
      return out;
    };
  }

  // E22 RoutedRows. Use the learned log masses and EVERY row. Match
  // served_model().routed_forward(context), clean mode without noise.
  // A spectator may listen to the existing decisions. No callbacks
  // in the player, workers or offline study. Never spend a random draw
  // or interleave these private copies with a gameplay prediction.
  let listener;
  function observe(handler) {
    listener = handler;
  }
  // A synchronous inspection of an isolated engine must not replace
  // the live spectator's last reading, even if a branch is discarded.
  function withObserver(temporary, action) {
    const previous = listener;
    listener = temporary;
    try {
      return action();
    } finally {
      listener = previous;
    }
  }
  function routed(model, silent = false) {
    if (model.format !== "f32le") throw Error("Unknown ParticleGAN export");
    const { encode, query, decode } = model;
    const n = query[0],
      k = query[1],
      table = unpack(model.particles),
      mass = unpack(model.mass);
    const count = mass.length,
      sd = unpack(model.std),
      mu = unpack(model.mean);
    const enter = dense(encode[0], true),
      embed = dense(encode[1], true),
      router = dense(query);
    const hidden = dense(decode[0], true),
      output = dense(decode[1]);
    const weights = new Float64Array(count),
      mix = new Float64Array(n + k);
    const temperature = 1 / Math.sqrt(k);
    if (table.length !== count * k || mu.length !== decode[1][1] || sd.length !== mu.length)
      throw Error("Invalid particle bank");
    function forward(input) {
      const context = embed(enter(input)),
        q = router(context);
      let peak = -Infinity,
        at = 0;
      for (let i = 0; i < count; i++) {
        let dot = 0;
        for (let j = 0; j < k; j++) dot += q[j] * table[at++];
        weights[i] = dot * temperature + mass[i];
        peak = Math.max(peak, weights[i]);
      }
      let sum = 0;
      for (let i = 0; i < count; i++) sum += weights[i] = Math.exp(weights[i] - peak);
      mix.set(context);
      mix.fill(0, n);
      at = 0;
      for (let i = 0; i < count; i++) {
        const w = (weights[i] /= sum);
        for (let j = 0; j < k; j++) mix[n + j] += w * table[at++];
      }
      const y = output(hidden(mix));
      for (let i = 0; i < y.length; i++) y[i] = mu[i] + sd[i] * y[i];
      if (listener && !silent) listener(model, input, y, weights);
      return y;
    }
    let compareHidden, compareDecode;
    // Read the exact mix used on this call for the offline parity
    // audit. Gameplay doesn't allocate a copy on every shot.
    forward.inspect = (input, compare = false) => {
      const y = forward(input);
      const actual = { output: Array.from(y), routing: Array.from(weights), code: Array.from(mix.subarray(n)) };
      if (compare) {
        // Reuse this exact context, then substitute the average of
        // the learned codes. The counterfactual has its own decoder
        // scratch and cannot overwrite a shot or alter the next frame.
        compareHidden ||= dense(decode[0], true);
        compareDecode ||= dense(decode[1]);
        const baseline = mix.slice();
        baseline.fill(0, n);
        for (let i = 0; i < table.length; i++) baseline[n + (i % k)] += table[i] / count;
        const alt = compareDecode(compareHidden(baseline));
        actual.uniform = Array.from(alt, (a, i) => mu[i] + sd[i] * a);
      }
      return actual;
    };
    return forward;
  }

  function generator(model) {
    if (model.format !== "f32le") throw Error("Unknown ParticleGAN export");
    const hidden = dense(model.layers[0], true),
      last = dense(model.layers[1]);
    return (z) => {
      const out = last(hidden(z));
      for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]);
      return out;
    };
  }

  // unified_v17 has independent uniform table rows. A seeded draw
  // chooses ONE real learned atom. Run its generator on the spot.
  function draw(model) {
    const forward = generator(model),
      width = model.layers[0][0],
      table = unpack(model.prior);
    const count = table.length / width;
    if (!Number.isInteger(count) || count !== model.rows) throw Error("Invalid prior shape");
    const rows = Array.from({ length: count }, (_, i) => table.subarray(i * width, (i + 1) * width));
    return (random) => {
      const index = Math.floor(count * random());
      const value = forward(rows[index]);
      if (listener) listener(model, index, value, null);
      return value;
    };
  }
  return { routed, generator, draw, observe, withObserver };
});
