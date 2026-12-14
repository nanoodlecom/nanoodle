/* Predict displacement from a sighting, the crossing, nearby towers
   and dangerous ground. No velocity or other private player state.
   Only the sampled information travels across the reaction delay. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("./nets.js"),
      require("./trained.js"),
      require("../tracking.js"),
      require("./calls.js"),
    );
  else root.RoadStalker = build(root.RoadNets, root.RoadModels, root.GrimTracking, root.RoadCalls);
})(globalThis, function (Nets, models, Vision, Calls) {
  "use strict";
  const network = Nets.routed(models.pursuit);
  const clip = (x) => Math.max(-1, Math.min(1, x));
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function create(s, rules) {
    if (rules.pursuit === false) return null;
    const map = s.map;
    const calls = Calls.create(s, rules);
    function measure(sample, base) {
      const terrain = map.field;
      const features = sample.features.slice();
      // Preserve the paired measurements in the offline collection
      // tools. Neither these six values nor their line tests are at play.
      if (rules.sight)
        for (let i = 0; i < 6; i++) features.push(base[i] / Vision.scales[i >> 1]);
      const point = (o, r) =>
        features.push(o ? clip((o.x - sample.x) / r) : 0, o ? clip((o.y - sample.y) / r) : 0, +!!o);
      point(map.circle, 300);
      let best = null;
      for (const t of s.towers) {
        if (gap(t, sample) > 300 || map.blocked(t.x, t.y, sample.x, sample.y)) continue;
        if (!best || gap(t, sample) < gap(best, sample)) best = t;
      }
      point(best, 225);
      point(
        s.towers.find(
          (t) => t.type === "font" && gap(t, sample) < 300 && !map.blocked(t.x, t.y, sample.x, sample.y),
        ),
        225,
      );
      for (let i = 0; i < 2; i++) {
        const mark = terrain.marks[i];
        point(mark, 280);
        features.push(mark && terrain.kind === "vent" ? clip(1 - terrain.remaining(sample.tick, i) / 120) : 0);
      }
      features.push(+(terrain.kind === "vent"), +(terrain.kind === "mire"));
      if (rules.sight) for (let j = 0; j < 3; j++) {
        const x = sample.x + base[2 * j],
          y = sample.y + base[2 * j + 1];
        features.push(+map.open(x, y, 16, true), +map.blocked(sample.x, sample.y, x, y, true));
      }
      return features;
    }
    return {
      calls,
      direct: !rules.sight,
      sample(o, base) {
        calls?.sample(o);
        const input = measure(o, base);
        if (rules.sight) rules.sight(o.tick, o.x, o.y, input, base);
        return input;
      },
      forecast(input, base) {
        if (rules.sight) return base;
        return Array.from(network(input), (v, i) => clip(v) * 2 * Vision.scales[i >> 1]);
      },
    };
  }
  return { create };
});
