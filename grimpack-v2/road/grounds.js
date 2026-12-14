/* The same company, three possible battlefields. Measure a map before
   entering it. Nothing here uses a future tower, draft or player input. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../cards.js"),
      require("./nets.js"),
      require("./trained.js"),
      require("./prospect.js"),
    );
  else root.RoadGrounds = build(root.GrimCards, root.RoadNets, root.RoadModels, root.RoadProspect);
})(globalThis, function (Cards, Nets, Models, Prospect) {
  "use strict";
  const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const clip = (v) => Math.min(1, Math.max(0, v));
  const sum = (a, f) => a.reduce((n, t, i) => n + f(t, i), 0);
  const mean = (a, f) => sum(a, f) / Math.max(1, a.length);
  const probes = Array.from({ length: 12 }, (_, j) => [
    Math.cos((j * Math.PI) / 6),
    Math.sin((j * Math.PI) / 6),
  ]);
  const goals = ["adapt", "carry", "volley", "guard"];
  function features(s, plan) {
    const { map, forecast: f, survey: q, council: c, strategy: r } = plan;
    const { watch: w, doors } = f;
    const { circle: center, field, seats } = map;
    const paths = map.approaches();
    const t = s.towers.filter((o) => o.type !== "font");
    const exits = [];
    // Standing space near and beyond the ring, and a safe line between
    // them. Barricades aren't placed until the player chooses this map.
    for (const radius of [120, 192, 275]) {
      const positions = probes.map(([x, y]) => ({ x: center.x + x * radius, y: center.y + y * radius }));
      const open = (p) => map.open(p.x, p.y, 17);
      exits.push(
        mean(positions, open),
        mean(positions, (p) => open(p) && !map.blocked(center.x, center.y, p.x, p.y)),
      );
    }
    const target = w || map.gates[f.first];
    const door = f.doors[w?.edge ?? f.first];
    const road = w ? w.path : paths[f.first];
    const mid = (p) => gap(p, center);
    const near = (p) => gap(p, target);
    const distance = seats.map(near).sort((a, b) => a - b);
    const guard = road.map((p) => +seats.some((o) => gap(p, o) < 250));
    const cross = road.map((p) => +!map.blocked(p.x, p.y, center.x, center.y));
    const weight = doors.map((o) => o.total / f.tickets.length);
    const watch = plan.band.reduce((v, b) => v + b.count, 0);
    const time = w?.arrive || f.tickets.find((o) => o.boss)?.arrive || 0;
    const tight = f.tickets.filter((o) => Math.abs(o.arrive - time) < 180);
    const attackers = t.map((o) => Cards.towerStats(o));
    const highest = attackers.length ? Math.max(...attackers.map((o) => o.range)) : 0;
    const health = s.player.hp / s.player.maxHp;
    // Include the earlier forecasts, including all four columns for the
    // actual announced order. They came from disjoint training seeds.
    const defenders = r ? r.matrix[r.pick] : [0, 0, 0, 0];
    return [
      ...plan.features,
      health,
      +t.some((o) => o.type === "bell"),
      +t.some((o) => o.type === "pyre"),
      +t.some((o) => o.type === "frost"),
      +t.some((o) => o.type === "gallows"),
      +s.towers.some((o) => o.type === "font"),
      highest / 440,
      s.player.proj / 4,
      ...exits,
      ...[0, 1, 2, 3].map((i) => +(plan.raid?.form === i)),
      ...["h", "b", "w", "p", "c"].map((k) => +plan.band.some((o) => o.code === k)),
      watch / 30,
      plan.band.length / 4,
      q.choices / 4,
      q.longest / 770,
      q.longWalk / 730,
      Math.min(...q.lengths) / 500,
      Math.min(...q.walks) / 550,
      mid(target) / 530,
      distance[0] / 460,
      distance[1] / 460,
      mean(seats, (o) => near(o) < 245),
      mean(road, (point) => mid(point) < 260),
      sum(guard, (v) => v) / guard.length,
      sum(cross, (v) => v) / cross.length,
      mean(road, (p) => field.contains(p)),
      Math.min(...road.map(mid)) / 386,
      weight[door.side],
      Math.max(...weight),
      mean(seats, (o) => mid(o) < 230),
      sum(paths, (lane, i) => weight[i] * mean(lane, (p) => field.contains(p))),
      tight.length / 48,
      mean(tight, (o) => !!o.ring),
      mean(tight, (o) => o.edge === door.side),
      mean(tight, (o) => !!o.elite),
      ...(plan.prediction || [0, 0, 0]).map(clip),
      c?.regret || 0,
      c?.guarantee || 0,
      c?.gain || 0,
      (c?.split || 0) / 622,
      ...defenders,
      r?.answer || 0,
      r?.spread || 0,
      r?.change || 0,
    ];
  }
  // Compare one shortlist at a time. The 109 measurements and the
  // three 53-value rehearsals are the same records used in simulation.
  // Never inspect a future card, attack RNG or any played outcome.
  const forecast = Models.grounds && Nets.routed(Models.grounds);
  const board = [
    [97, 20],
    [98, 6],
    [99, 4],
    [101, 2],
    [102, 18],
    [103, 8],
    [104, 8],
    [105, 18],
    [106, 18],
    [107, 8],
  ];
  const spread = [
    [4, 5],
    [6, 5],
    [14, 9],
    [23, 10],
    [34, 2],
    [40, 2],
  ];
  function offer(s, plan) {
    return { x: features(s, plan), prospect: Prospect.rehearse(s, plan, s.planTowers), score: plan.score };
  }
  function observation({ x, prospect }) {
    // How far apart are the three available lines of defense? The range
    // of a measurement has no preferred order for the three rehearsals.
    if (x.length !== 109 || prospect.length !== 159) throw Error("Incomplete map rehearsal");
    const result = board.map(([i, scale]) => x[i] * scale);
    for (const [i, scale] of spread) {
      const a = prospect[i],
        b = prospect[i + 53],
        c = prospect[i + 106];
      result.push((Math.max(a, b, c) - Math.min(a, b, c)) * scale);
    }
    return result;
  }
  function centered(rows, scale, limit) {
    const average = rows[0].map((_, i) => mean(rows, (row) => row[i]));
    return rows.map((row) => row.map((v, i) => Math.max(-limit, Math.min(limit, (v - average[i]) * scale))));
  }
  function comparison(list, infer = forecast) {
    if (!infer || list.length !== 3) return;
    const x = centered(list.map(observation), 1, 2);
    const y = x.map((v) => Array.from(infer(v)));
    return centered(y, 0.5, Infinity);
  }

  // Training objective on the absolute results of the four defenses.
  // The deployed policy estimates the change in this value directly.
  // A contest pays when bringing the right answer makes a difference.
  // Hurt that the best of four legal defenses still takes is a cost.
  // In particular do not reward a map where all four lose a light.
  function utility(v, night, hard) {
    const [harm, , , , , , , safest, spread, regret, stationary, contest, doomed] = v;
    const lesson = night === 1;
    const contestWeight = lesson ? 0.03 : hard ? 0.14 : 0.1;
    const stake =
      0.28 * clip(spread) +
      0.32 * clip(regret) +
      0.07 * Math.min(0.22, Math.max(-0.22, stationary)) +
      contestWeight * clip(contest);
    const safety =
      (lesson ? 0.8 : hard ? 0.18 : 0.35) * clip(safest) + (lesson ? 0.56 : hard ? 0.18 : 0.31) * clip(doomed);
    const target = (hard ? 0.09 : 0.03) + (hard ? 0.022 : 0.01) * night;
    return (lesson ? 0.5 : 1) * stake - safety - 0.12 * Math.abs(clip(harm) - target);
  }
  function choose(menu, infer = forecast) {
    const y = comparison(menu, infer);
    if (!y) return { index: 0 };
    return rank(menu, y, true);
  }
  function rank(menu, y, move) {
    const carried = move && Math.round(menu[0].x[0] * 10) > 1;
    const scores = y.map((v, j) => {
      const cost = menu[0].score - menu[j].score;
      // The first deal has no carried formation. Later nights also
      // weight the cost of staying put, whether changing deployment
      // can save both knight and fire, and harm in the best defense.
      const fit = v[13] + (carried ? 0.24 * v[10] + 0.12 * v[14] - 0.2 * v[7] : 0);
      // Only trade a small structural advantage for a better battle.
      return cost > 0.48 ? -Infinity : fit - cost * 0.085;
    });
    let index = 0;
    scores.forEach((q, i) => {
      if (q > scores[index]) index = i;
    });
    return { index, scores, estimates: y };
  }
  // A well-placed tower should not answer both invitations. The
  // thief's fire and the leading gate are visible on the route sheet.
  // Prefer different approaches within a nearly equivalent shortlist.
  function arc(left, right) {
    const a = left.forecast,
      b = right.forecast;
    if (!a.watch || !b.watch) return 0;
    return (
      0.0025 * +(a.first !== b.first) +
      0.0025 * +(a.watch.edge !== b.watch.edge) +
      0.004 * +(a.watch.id !== b.watch.id) +
      0.001 * +(left.raid?.form !== right.raid?.form)
    );
  }

  // Reward a reason to choose either road. With an early bell each
  // includes two actions. Compare the best each can do for each goal.
  // An uncertain margin should never cost a substantially better map.
  function tension(rows) {
    const advantage = (a, b, scale) => Math.tanh((b - a) / scale);
    function gap(key, scale) {
      return advantage(Math.min(rows[0][key], rows[1][key]), Math.min(rows[2][key], rows[3][key]), scale);
    }
    const tonight = gap("tonight", 0.055),
      fire = gap("theft", 0.07),
      fate = gap("cost", 0.04);
    return 0.009 * Math.max(0, -fate * tonight, -fate * fire) + 0.005 * Math.max(0, -tonight * fire);
  }
  function comparePairs(left, right, compare) {
    let best = -Infinity;
    let win;
    for (const a of left)
      for (const b of right) {
        let value = a.score + b.score + arc(a.plan, b.plan);
        // Even the largest possible nudge could not change this pair.
        if (value + 0.014 <= best) continue;
        const forecast = compare?.([a.plan, b.plan]);
        if (forecast) value += tension(forecast.rows);
        if (value > best) {
          win = [a.plan, b.plan];
          best = value;
        }
      }
    return win;
  }
  return {
    features,
    offer,
    goals,
    choose,
    rank,
    utility,
    comparison,
    tension,
    comparePairs,
    ready: !!forecast,
  };
});
