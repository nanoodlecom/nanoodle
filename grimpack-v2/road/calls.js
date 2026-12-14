/* A brief change of formation. The hunters issue an order on an old
   sighting, commit, then have to live with the knight's reply. Both sides
   keep their usual speed, reach, recovery times and attack warnings. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("./nets.js"), require("./trained.js"), require("../tracking.js"));
  else root.RoadCalls = build(root.RoadNets, root.RoadModels, root.GrimTracking);
})(globalThis, function (Nets, models, Vision) {
  "use strict";
  const network = models.calls ? Nets.routed(models.calls) : null;
  const length = 150,
    rest = 210;
  const orders = [
    { name: "Flank", hint: "Slip between the wings", weights: {} },
    {
      name: "Rush",
      hint: "Dash through the rush",
      weights: {
        lead: 0.18,
        intercept: 0.1,
        flank: 0.01,
        width: 0.1,
        scatter: 0.08,
        enclose: 0,
        evasion: 0,
        rush: 1,
        rushDown: 1,
        pursuer: 1,
        advance: 1,
        hunter: 0,
        glide: 0,
        timing: 0,
        stalk: 0,
        reserve: 0,
        spring: 1,
        leap: 1,
        breakaway: 1,
        escort: 0,
        rally: 0,
        screen: 0,
      },
    },
    {
      name: "Feint",
      hint: "Hold your dodge",
      weights: {
        lead: 0.95,
        flank: 1,
        width: 0.7,
        enclose: 1,
        horizon: 0.9,
        pursuer: 0.03,
        rushDown: 0.03,
        evasion: 0.6,
        glide: 1,
        intercept: 0.97,
        anticipate: 0.88,
        advance: 0.16,
        stalk: 0.95,
        reserve: 0.89,
        timing: 0.97,
        discipline: 0.9,
        escort: 0.92,
        rally: 0.88,
        screen: 0.86,
        breakaway: 0.83,
        hunter: 0.87,
        leap: 0.1,
        spring: 0.21,
      },
    },
  ];
  // The signs are public. The Double sees the same read as a human.
  // Its response is a preference among legal moves, never a free dodge.
  function advice(row, reply) {
    if (reply === 1) return ["Cut between the wings", "Break through the rush", "Step inside their arc"][row];
    if (reply === 2) return ["Outrun the wings", "Draw them wide", "Back off · Save a dash"][row];
    return orders[row].hint;
  }
  const clamp = (x) => Math.min(1, Math.max(-1, x));
  const hypot = (x, y) => Math.sqrt(x * x + y * y);

  // Capture the group at the time of the sighting. Never re-read the
  // knight, projectiles, inputs or cooldowns when an order comes due.
  function read(s, o) {
    // Count which side of a running target a pack could actually
    // reach. Encode all angles relative to the visible last stride.
    const speed = hypot(o.features[2] || 0, o.features[3] || 0);
    const ax = speed ? (o.features[2] || 0) / speed : 0,
      ay = speed ? (o.features[3] || 0) / speed : 0;
    const sides = new Float32Array(16);
    let n = 0,
      front = 0,
      lines = 0,
      archers = 0,
      ghosts = 0,
      heavy = 0,
      boss = 0,
      braced = 0,
      crowd = 0,
      closing = 0,
      nearest = 400,
      opening = 0,
      close = 0,
      weight = 0;
    for (const e of s.enemies) {
      if (e.hiddenNow || !Vision.seen(s.map, e, o.x, o.y)) continue;
      const x = e.x - o.x,
        y = e.y - o.y,
        d = hypot(x, y) || 1;
      if (d > 330) continue;
      const unitX = x / d,
        unitY = y / d;
      const bearing = unitX * ax + unitY * ay;
      const cross = unitY * ax - unitX * ay;
      const side = e.flank || 1;
      const incoming = Math.max(0, 1 - d / 330);
      const ready =
        !e.boss &&
        e.type !== "cultist" &&
        !e.centerLane &&
        !(e.windT > 0 || e.chargeT > 0 || e.staggerT > 0 || e.aimAngle != null || e.phaseT > 0);
      const wing = ready && d > 68 && d < 284;
      if (wing) {
        sides[0] += 1;
        sides[1] += incoming;
        sides[2] += incoming * side;
        sides[3] += incoming * (cross * side);
        sides[4] += incoming * bearing;
        sides[5] += incoming * Math.abs(cross);
        sides[6] += incoming * unitX;
        sides[7] += incoming * unitY;
        sides[8] += incoming * unitX * side;
        sides[9] += incoming * unitY * side;
        sides[10] += (incoming * (e.speed || 0)) / 135;
        sides[11] += incoming * +!!e.route;
      }
      if (ready && d <= 68) sides[12] += 1;
      if (!ready) sides[13] += incoming;
      if (d < nearest) {
        sides[14] = bearing;
        sides[15] = +ready;
      }
      nearest = Math.min(nearest, d);
      n++;
      if (d < 140) close++;
      if (e.route || e.centerLane) lines++;
      if (e.type === "cultist") archers++;
      if (e.type === "wraith") ghosts++;
      if (e.type === "brute") heavy++;
      if (e.boss) boss++;
      if (e.windT > 0 || e.chargeT > 0 || e.staggerT > 0 || e.aimAngle != null || e.phaseT > 0) braced++;
      else if (!e.boss) front++;
      const inward = -(e.vx * x + e.vy * y) / d;
      closing += Math.max(0, inward) / 160;
      opening += Math.max(0, -inward) / 160;
      crowd += 1 - d / 330;
      weight += +!!e.elite;
    }
    if (n < 2 || nearest > 233 || !front) return null;
    o.wings = Array.from(sides, (v, i) => clamp(i < 14 ? v / 4 : v));
    const a = s.forecast.watch?.arrive;
    return [
      +!!s.diff.vengeance,
      s.wave / 10,
      clamp(o.tick / 2700),
      n / 10,
      close / 7,
      front / n,
      lines / n,
      archers / n,
      ghosts / n,
      heavy / n,
      boss,
      braced / n,
      crowd / 6,
      nearest / 225,
      closing / n,
      opening / n,
      weight / n,
      +(a != null),
      a != null ? clamp((a - o.tick) / 180) : 0,
      +!!s.thief,
      +!!s.beacon,
      +!!s.cords.length,
      s.towers.length / 6,
      s.map.field.kind === "vent" ? 1 : 0,
    ];
  }
  function vector(o) {
    return [
      ...o.group,
      ...o.features,
      ...o.path.map((v, i) => clamp(v / Vision.scales[i >> 1])),
      clamp(o.vx / 225),
      clamp(o.vy / 225),
      ...o.wings,
    ];
  }
  // Inputs to the served E22 block. Everything in x was captured at
  // the *old* sighting. Prices express how much the pack can afford to
  // lose in a rush. They never name a preferred order or response.
  function formation(x) {
    const closing = x[17] > 0 && x[18] > 0 && x[18] < 1;
    const screen = x[21] > 0 ? 1.2 : x[19] > 0 || x[20] > 0 ? 1 : closing ? 0.56 : 0.08;
    return [
      x[0],
      x[2],
      x[4],
      x[12],
      x[13],
      x[19],
      x[38],
      x[39],
      x[99],
      x[101],
      hypot(x[26], x[27]),
      hypot(x[67], x[68]),
      screen,
    ];
  }

  // First the pressure and the ability to hold a screen for each order.
  // Then average the row-specific effect of each reply with the effect
  // across all three orders. All nine cells share one network evaluation.
  function payoffs(y, x) {
    const screen = x[12];
    const centered = (at, k, scale) => (y[at + k] - (y[at] + y[at + 1] + y[at + 2]) / 3) / scale;
    const table = [];
    for (let i = 0; i < 3; i++) {
      const attack = centered(0, i, 5) + screen * centered(3, i, 8);
      for (let j = 0; j < 3; j++) {
        const pooled = centered(15, j, 5) + screen * centered(18, j, 8);
        table.push(attack + 0.5 * (centered(6 + 3 * i, j, 5) + pooled));
      }
    }
    return table;
  }

  function weigh(raw, infer = network) {
    const z = formation(raw);
    return choose(payoffs(infer(z), z));
  }
  // The first stance keeps the same choices as the original knight.
  // The others look for a gap in the screen or bait a longer approach.
  // These are additional values for ordinary legal movement candidates.
  function reply(s, j) {
    if (!j) return null;
    const p = s.player;
    let x = 0,
      y = 0,
      total = 0;
    for (const e of s.enemies) {
      if (e.dead || e.hiddenNow || s.map.blocked(e.x, e.y, p.x, p.y)) continue;
      const dx = e.x - p.x,
        dy = e.y - p.y,
        d = hypot(dx, dy) || 1;
      if (d >= 288) continue;
      const force = (1 - d / 288) * (e.type === "thief" ? 1.5 : 1);
      x += (force * dx) / d;
      y += (force * dy) / d;
      total += force;
    }
    const mass = Math.max(0.9, hypot(x, y));
    x /= mass;
    y /= mass;
    const c = s.map.circle;
    const goal = s.beacon || c;
    return (q, jump) => {
      const dx = q.x - p.x,
        dy = q.y - p.y;
      const forward = (x * dx + y * dy) / 55;
      if (j === 1) {
        const distance = hypot(goal.x - p.x, goal.y - p.y) - hypot(goal.x - q.x, goal.y - q.y);
        return 0.016 * distance + (jump ? 2.35 * forward + 0.98 : 0.23 * forward);
      }
      const cross = Math.abs(x * dy - y * dx) / 55;
      return 0.78 * cross - 1.16 * forward - (jump && total < 1.7 ? 1.43 : 0.14);
    };
  }
  // The knight sees the order. Give each row a score against its
  // best answer and against someone continuing their current approach.
  function choose(values) {
    let best = -Infinity,
      row,
      column;
    for (let i = 0; i < 3; i++) {
      const start = 3 * i;
      let j = 0;
      for (let k = 1; k < 3; k++) if (values[start + k] < values[start + j]) j = k;
      const score = 0.7 * values[start + j] + 0.3 * values[start];
      if (score > best) {
        best = score;
        row = i;
        column = j;
      }
    }
    return { row, column };
  }
  function create(s, rules) {
    if (rules.calls === false || (!network && !rules.duel)) return null;
    const trial = rules.duel;
    let next = trial?.from ?? 145,
      active = null;
    return {
      sample(o) {
        if (s.wave >= 2 && o.tick >= next && !s.tail) o.group = read(s, o);
      },
      signal(tick, o) {
        if (active && tick < active.until) return active;
        active = null;
        if (!o.group || o.tick < next) return null;
        const x = vector(o);
        const choice = trial ? { row: trial.row, column: trial.column } : weigh(x);
        const row = choice.row,
          info = orders[row];
        const card = {
          row,
          reply: choice.column,
          name: info.name,
          hint: advice(row, choice.column),
          at: tick,
          until: tick + length,
        };
        active = { card, weights: info.weights, until: card.until };
        next = trial ? Infinity : tick + length + rest;
        trial?.observe?.(x, card);
        return active;
      },
      hide() {
        active = null;
      },
    };
  }
  return { create, orders, reply, read, vector, length, rest, choose, advice, formation, payoffs, weigh };
});
