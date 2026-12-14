/* What the pack can see. Used unchanged for gathering training examples
   and for the deployed network. No player object, seed, health bar,
   cooldowns, input or controller identity enters the model. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build();
  else root.GrimTracking = build();
})(globalThis, function () {
  "use strict";
  const interval = 10;
  const turns = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]);
  const horizons = [3, 6, 9]; // samples, at 6 Hz
  const scales = [96, 144, 180];
  const clip = (n) => Math.max(-1, Math.min(1, n));
  const norm = (x, y) => Math.sqrt(x * x + y * y);
  function seen(map, e, x, y) {
    const dx = x - e.x,
      dy = y - e.y;
    return !e.dead && e.type !== "thief" && dx * dx + dy * dy < 440 * 440 && !map.blocked(e.x, e.y, x, y);
  }
  function create(map) {
    const history = [];
    function reset() {
      history.length = 0;
    }
    function sample(tick, x, y, foes, fire, { hands = [], shots = [], beacon, blasts = [] } = {}) {
      if (map.fog(x, y) || !foes.some((e) => seen(map, e, x, y))) {
        reset();
        return null;
      }
      if (history.length && history[0].tick !== tick - interval) reset();
      const features = [clip((x - 480) / 272), clip((y - 320) / 225)];
      let dash = false;
      for (const back of [1, 2, 4, 7]) {
        const p = history[back - 1];
        const dx = p ? x - p.x : 0,
          dy = p ? y - p.y : 0;
        features.push(clip(dx / (42 * back)), clip(dy / (42 * back)), p ? 1 : 0);
        if (back === 1) dash = dx * dx + dy * dy > 63 * 63;
      }
      // Inferred burst of speed, never the cooldown timer.
      features.push(dash ? 1 : 0, history.some((h) => h.dash) ? 1 : 0);
      history.unshift({ x, y, tick, dash });
      if (history.length > 7) history.pop();
      const crowd = Array(8).fill(0);
      let nearest = 250,
        nearX = 0,
        nearY = 0,
        massX = 0,
        massY = 0,
        thief,
        boss;
      for (const e of foes) {
        if (e.dead) continue;
        if (e.type === "thief") {
          thief = e;
          continue;
        }
        if (e.boss) boss = e;
        const dx = e.x - x,
          dy = e.y - y,
          d = norm(dx, dy);
        if (d > 260 || map.blocked(x, y, e.x, e.y)) continue;
        const i = (Math.round((Math.atan2(dy, dx) * 4) / Math.PI) + 8) % 8;
        const force = (1 - d / 260) * (e.windT > 0 || e.chargeT > 0 || e.boss ? 1.4 : 1);
        crowd[i] = Math.min(1, crowd[i] + force);
        massX += (dx * force) / (d || 1);
        massY += (dy * force) / (d || 1);
        if (d < nearest) {
          nearest = d;
          nearX = dx;
          nearY = dy;
        }
      }
      features.push(nearX / 250, nearY / 250, nearest / 250, clip(massX / 3), clip(massY / 3), ...crowd);
      for (const [dx, dy] of turns) {
        let space = 0;
        for (let d = 28; d <= 140; d += 28) {
          if (!map.open(x + dx * d, y + dy * d, 16, true)) break;
          space += 0.2;
        }
        features.push(space);
      }
      function point(p, scale) {
        features.push(p ? clip((p.x - x) / scale) : 0, p ? clip((p.y - y) / scale) : 0, p ? 1 : 0);
      }
      point(fire, 300);
      point(fire && map.route({ x, y }, fire)[0], 180);
      point(thief, 210);
      point(beacon, 300);
      point(boss, 280);
      // Closest approach of an already visible bolt in the next beat.
      let bolt,
        gap = 135;
      for (const b of shots) {
        const dx = b.x - x,
          dy = b.y - y;
        const t = Math.max(0, Math.min(0.52, -(dx * b.vx + dy * b.vy) / (b.vx * b.vx + b.vy * b.vy || 1)));
        const d = norm(dx + t * b.vx, dy + t * b.vy);
        if (d < gap && !map.blocked(x, y, b.x, b.y)) {
          bolt = b;
          gap = d;
        }
      }
      point(bolt, 180);
      features.push(bolt ? clip(bolt.vx / 260) : 0, bolt ? clip(bolt.vy / 260) : 0);
      let arm, offset;
      for (const h of hands) {
        const side = h.dx * (y - h.y) - h.dy * (x - h.x);
        if (Math.abs(side) < 120 && (!arm || Math.abs(side) < Math.abs(offset))) {
          arm = h;
          offset = side;
        }
      }
      features.push(
        arm ? arm.dx : 0,
        arm ? arm.dy : 0,
        arm ? offset / 120 : 0,
        arm ? clip((arm.tick - tick) / 60) : 0,
      );
      const hazard = blasts.find((b) => (b.x - x) ** 2 + (b.y - y) ** 2 < (b.r + 105) ** 2);
      point(hazard, 180);
      return { x, y, tick, features, dash };
    }
    return { reset, sample };
  }
  // The model consists of small row-major dense layers. Exported integer
  // weights include a trailing bias in each row. Only decode them once.
  function predictor(model) {
    const layers = model.layers.map(({ width, data }) => ({
      width,
      w: Float64Array.from(data, (n) => n / model.factor),
    }));
    return function predict(features) {
      let v = features;
      for (let i = 0; i < layers.length; i++) {
        const { width, w } = layers[i],
          next = new Float64Array(width);
        if (w.length !== width * (v.length + 1)) throw Error("Hunt observation shape mismatch");
        for (let j = 0, k = 0; j < width; j++) {
          let a = 0;
          for (let b = 0; b < v.length; b++) a += v[b] * w[k++];
          a += w[k++];
          next[j] = i + 1 === layers.length ? a * scales[j >> 1] : Math.max(0, a);
        }
        v = next;
      }
      return v;
    };
  }
  return { interval, horizons, scales, create, seen, predictor };
});
