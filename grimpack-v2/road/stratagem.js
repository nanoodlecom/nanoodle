/* A thief gets one order. Compare four ways of moving the same
   company with four possible player replies. The defender will see the
   choice, so a good attack still needs to leave a playable answer.
   The only player history kept is the formation visible during battle. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../cards.js"),
      require("../procession.js"),
      require("./nets.js"),
      require("./trained.js"),
      require("./survey.js"),
      require("./raid.js"),
    );
  else
    root.RoadStratagem = build(
      root.GrimCards,
      root.Procession,
      root.RoadNets,
      root.RoadModels,
      root.RoadSurvey,
      root.RoadRaid,
    );
})(globalThis, function (Cards, March, Nets, Models, Survey, Raid) {
  "use strict";
  const clip = (x, low = 0, high = 1) => Math.max(low, Math.min(high, x));
  const dot = (a, b) => a.reduce((v, x, i) => v + x * b[i], 0);
  const utility = [0.36, 0.32, 0.22, 0.1];
  const prior = [0.45, 0.2, 0.2, 0.15];
  const read = Nets.routed(Models.raid);
  const recognize = Nets.routed(Models.habit);
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  // Describe the formation on the night it actually fought. Keep distances
  // and coverage, never pointer data or the identity of the controller.
  function footprint(s, posts, view) {
    const { watch, busy } = s.forecast;
    const arms = s.towers.filter((t) => t.type !== "font");
    if (!watch || !arms.length) return null;
    const last = s.stats.nights.at(-1)?.formation;
    const pairs = posts.flatMap((t) => {
      const prev = last?.posts.find((o) => o.type === t.type);
      return prev
        ? [{ same: (t.seat >= 0 && t.seat === prev.seat) || gap(t, prev) < 35, span: gap(t, prev) }]
        : [];
    });
    const total = (a, f) => a.reduce((v, p) => v + Number(f(p)), 0);
    const avg = (a, f) => total(a, f) / Math.max(1, a.length);
    const mass = total(busy, (o) => o.total);
    const sight = arms.map((t, i) => {
      const live = Cards.towerLive(s, t);
      const sees = (p) => March.covers(s.map, t, live, p.x, p.y);
      const { lanes, thief } = view[i];
      return {
        high: +!!live.high,
        center: gap(s.map.circle, t),
        fire: gap(t, watch),
        ward: +sees(watch),
        end: +thief,
        flight: avg(watch.path, sees),
        weight: total(lanes, (d) => d.total) / mass,
        main: +lanes.includes(busy[0]),
        power: live.dmg * live.rate,
        lanes: lanes.length,
      };
    });
    const power = total(sight, (v) => v.power);
    const distance = avg(sight, (v) => v.center);
    return [
      arms.length / 5,
      pairs.length / posts.length,
      avg(pairs, (v) => v.same),
      avg(pairs, (v) => clip(v.span / 375)),
      avg(sight, (v) => v.high),
      avg(sight, (v) => +(v.center <= s.map.circle.r)),
      distance / 365,
      avg(sight, (v) => Math.abs(v.center - distance)) / 240,
      Math.min(...sight.map((v) => v.fire)) / 465,
      avg(sight, (v) => v.fire) / 516,
      avg(sight, (v) => v.ward),
      avg(sight, (v) => v.end),
      avg(sight, (v) => v.flight),
      Math.max(...sight.map((v) => v.flight)),
      total(sight, (v) => v.power * v.flight) / Math.max(1, power),
      avg(sight, (v) => v.weight),
      Math.max(...sight.map((v) => v.weight)),
      avg(sight, (v) => v.main),
      avg(sight, (v) => v.lanes / 4),
      total(sight, (v) => v.power * v.weight) / Math.max(1, power),
      +s.wires.some((line) => March.intercept(line, watch)),
      +!!s.wires.length,
      gap(s.map.circle, watch) / 460,
      watch.length / 476,
      Math.min(...s.map.seats.map((t) => gap(t, watch))) / 320,
      avg(s.map.seats, (t) => gap(t, watch) < 245),
      busy[0].total / mass,
    ];
  }

  function formation(s) {
    const posts = s.towers.map((t) => ({
      type: t.type,
      x: t.x - s.map.circle.x,
      y: t.y - s.map.circle.y,
      seat: s.map.seats.indexOf(s.map.perch(t.x, t.y)),
    }));
    const view = s.towers.filter((t) => t.type !== "font").map((t) => March.survey(s, t, Cards.towerLive(s, t)));
    return {
      posts,
      footprint: footprint(s, posts, view),
      // Count a lane only if at least 40px of the flight is in sight.
      watch: !!s.forecast.watch,
      guard: view.filter((v) => v.thief).length / Math.max(1, view.length),
      chain: s.wires.some((line) => March.intercept(line, s.forecast.watch)),
    };
  }

  function evidence(input, predict = recognize) {
    const y = Array.from(predict(input), (v) => clip(v));
    // Holding and moving differ only when a tower returned.
    if (input[1] === 0) y[0] = y[1] = (y[0] + y[1]) / 2;
    const mass = y.reduce((a, b) => a + b);
    return y.map((v) => (v + 0.01) / (mass + 0.04));
  }

  // These are likelihoods of *past* play under four equally common
  // training policies. Allow a change of mind every night. Never carry
  // knowledge of a player across runs, or read an unplayed formation.
  function habits(s, settings = {}) {
    if (settings.habits === false) return prior.slice();
    let mix = prior;
    for (const { formation } of s.stats.nights) {
      const sample = formation?.footprint;
      if (!sample) continue;
      const p = evidence(sample);
      mix = mix.map((v, i) => 0.38 * v + 0.62 * p[i]);
    }
    return mix.map((v, i) => 0.75 * v + 0.25 * prior[i]);
  }

  // Rows belong to the thief, columns to the defender. Measure both the
  // attacker's ability to exploit a repeated defense and the cost of
  // committing openly instead of mixing. The hidden game is a reference
  // value only. Every actual attack is announced before shopping.
  function compare(matrix, mix, hard, night) {
    const game = Survey.contest(matrix, 96);
    const expected = matrix.map((row) => dot(row, mix));
    const bestReply = matrix.map((row) => Math.min(...row));
    const exposed = Math.max(...bestReply);
    const hold = matrix[0].map((_, i) => Math.max(...matrix.map((row) => row[i])));
    const change = Math.min(...hold) - exposed;
    const target = hard ? 0.31 + 0.023 * night : 0.16 + 0.016 * night;
    const values = matrix.map((row, i) => {
      const belief = expected[i];
      const out = belief - bestReply[i];
      const spread = Math.max(...row) - bestReply[i];
      const lost = Math.max(0, bestReply[i] - (hard ? 0.49 : 0.29));
      if (!hard) return -0.86 * Math.abs(belief - target) + 0.44 * out + 0.2 * spread - 1.2 * lost;
      return (
        0.7 * belief +
        0.3 * bestReply[i] +
        0.38 * out +
        0.16 * spread -
        1.9 * lost -
        0.48 * Math.max(0, belief - target)
      );
    });
    const pick = values.indexOf(Math.max(...values));
    const value = values[pick];
    // Keep this term modest. It separates closely matched floors in
    // the structural solver and can never override reachability checks.
    const quality = 0.95 * clip(value, -0.2, 0.6) + 0.45 * clip(change, 0, 0.22) + 0.2 * (game.value - exposed);
    return {
      pick,
      quality,
      saddle: game.value,
      low: game.lower,
      high: game.upper,
      exposed,
      change,
      expected: expected[pick],
      answer: bestReply[pick],
      spread: Math.max(...matrix[pick]) - bestReply[pick],
    };
  }

  // Compare the same fire, lane and traffic measurements both as absolute
  // numbers and as differences from the other available raids. Keep each
  // player's four replies together, in RoadRaid.styles order.
  const contrasts = [
    18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 35, 38, 41, 43, 44, 45, 51, 59, 60, 61,
  ];
  function assess(observations, predict = read) {
    const mean = (a, k) => (a[0][k] + a[1][k] + a[2][k] + a[3][k]) / 4;
    const raw = observations.map((x) => {
      const relative = contrasts.map((k) => 2 * (x[k] - mean(observations, k)));
      return Array.from(predict(x.concat(relative)));
    });
    const danger = raw.map((y) =>
      Raid.styles.map((_, j) => {
        return utility.reduce((v, w, k) => v + w * clip(y[4 * j + k]), 0);
      }),
    );
    // The independent last four outputs estimate the change in danger
    // for each defense. Center them on the same mean before blending.
    const difference = raw.map((y, i) => danger[i].map((v, k) => y[16 + k] - v));
    return danger.map((row, i) => row.map((v, k) => clip(v + 0.5 * (difference[i][k] - mean(difference, k)))));
  }
  function choose(s, plan, mix, settings = {}) {
    if (settings.raids === false || !plan.site.company || !plan.assault.thief) return plan;
    const orders = Raid.options(s, plan);
    if (Number.isInteger(settings.order))
      return Raid.propose(
        s,
        plan,
        orders.find((o) => o.form === settings.order),
      );
    const trials = orders.map((r) => Raid.propose(s, plan, r));
    const matrix = assess(trials.map((variant) => Raid.features(s, variant)));
    const result = compare(matrix, mix, !!s.diff.vengeance, plan.site.night);
    const best = trials[result.pick];
    const neutral = compare(matrix, prior, !!s.diff.vengeance, plan.site.night).pick;
    best.strategy = { ...result, mix, matrix, orders, neutral };
    return best;
  }
  return { formation, habits, evidence, compare, assess, choose, prior: prior.slice(), utility: utility.slice() };
});
