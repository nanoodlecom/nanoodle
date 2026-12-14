/* Two questions about the very same piece of ground. How much of the
   horde will the tower hurt? Can it cover the priority target as well?
   Keep the forecast grounded in actual reach. No simulator or opponent
   input is consulted at runtime. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../balance.js"),
      require("../cards.js"),
      require("../procession.js"),
      require("./pilgrimage.js"),
      require("./survey.js"),
      require("./seer.js"),
    );
  else
    root.RoadCouncil = build(
      root.GRIM,
      root.GrimCards,
      root.Procession,
      root.BellRoad,
      root.RoadSurvey,
      root.RoadSeer,
    );
})(globalThis, function (G, Cards, March, Journey, Survey, Seer) {
  "use strict";
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const unit = (x) => Math.min(1, Math.max(0, x));
  const max = (list, value) => list.reduce((a, b) => (!a || value(b) > value(a) ? b : a), null);
  const key = (p) => p.x + 1000 * p.y;
  const turn = Array.from({ length: 10 }, (_, i) => [Math.cos((i * Math.PI) / 5), Math.sin((i * Math.PI) / 5)]);
  function options(s, t, legal) {
    const { map } = s,
      fire = s.forecast.watch,
      points = new Map();
    function add(p) {
      const spot =
        map.perch(p.x, p.y, G.TERRAIN.perchRadius + 6) ||
        (map.field.kind === "echo" && map.field.marks.find((m) => gap(p, m) < map.field.radius + 5)) ||
        p;
      if (points.has(key(spot)) || !legal(spot)) return;
      points.set(key(spot), { x: spot.x, y: spot.y });
    }
    for (const spot of map.seats) add(spot);
    if (map.field.kind === "echo") for (const spot of map.field.marks) add(spot);
    for (const [x, y] of turn) add({ x: Math.round(map.circle.x + 98 * x), y: Math.round(map.circle.y + 98 * y) });
    if (fire)
      for (const [dx, dy] of [
        [95, 0],
        [-95, 0],
        [0, 95],
        [0, -95],
      ])
        add({ x: fire.x + dx, y: fire.y + dy });
    if ((t.body || s.road?.scout) && Number.isFinite(t.x + t.y)) add(t);
    return [...points.values()];
  }
  // One sample under the same assumptions used for training. The live
  // player can change the lane with a new stake or kite away from it.
  function forecast(s, t, p) {
    const site = { ...t, x: p.x, y: p.y };
    const st = Cards.towerLive(s, site);
    if (t.type === "font") {
      const targets = s.towers.filter((o) => o.type !== "font" && gap(p, o) <= st.range);
      return {
        ...p,
        horde: targets.length * 2 + unit(1 - gap(p, s.map.circle) / st.range) + st.heal * 0.12,
        guard: 0,
      };
    }
    const view = {};
    const x = Seer.pitch(s, site, view, st);
    const [total, critical] = Seer.nightSight(x);
    const power = (st.rate * st.dmg) / 52;
    // A shot that cannot reach a target has zero priority value, even
    // if a high-level tower usually inflicts considerable damage.
    const exposure = 0.68 * view.mean + 0.22 * view.main + 0.1 * view.max;
    const production = Math.max(0, total);
    const horde = 0.72 * production + 0.28 * power * exposure;
    const guard =
      view.focus > 0 ? (0.6 * view.focus + 0.18 * view.end + 0.22 * unit(critical)) * Math.sqrt(power) : 0;
    return { ...p, guard, horde, production, coverage: view.focus, priority: critical };
  }
  function advise(s, t) {
    if (!t || !s.road || s.phase !== "build") return [];
    const samples = options(s, t, (p) => !s.towerError(t, p.x, p.y));
    if (!samples.length) return [];
    const other = s.towers.filter((o) => o !== t);
    const test = { ...s, towers: [...other, t] };
    Cards.refreshSynergies(test);
    const marks = samples.map((p) => forecast(test, t, p));
    const crowd = max(marks, (m) => m.horde);
    const ward = max(
      marks.filter((m) => m.guard > 0 && gap(m, crowd) > 86),
      (m) => m.guard + 0.1 * m.horde,
    );
    const hints = [{ ...crowd, icon: t.type === "font" ? "heart" : "skull" }];
    if (
      ward &&
      s.forecast.watch &&
      ward.guard > crowd.guard * 1.1 &&
      March.survey(s, { ...t, ...ward }, Cards.towerLive(s, { ...t, ...ward })).thief
    )
      hints.push({ ...ward, icon: "flame" });
    return hints;
  }
  function compare(list) {
    const high = max(list, (m) => m.horde),
      low = max(list, (m) => m.guard);
    if (!low?.guard || !high?.horde) return null;
    const matrix = list.map((m) => [m.horde / high.horde, m.guard / low.guard]);
    const mixed = Survey.contest(matrix, 48);
    const fixed = Math.max(...matrix.map((row) => Math.min(...row)));
    const regret = 1 - Math.max(...matrix.map((row) => 0.5 * (row[0] + row[1])));
    return {
      regret,
      guarantee: fixed,
      gain: mixed.value - fixed,
      gap: mixed.upper - mixed.lower,
      split: gap(high, low),
      support: mixed.support.filter((w) => w > 0.04).length,
    };
  }
  function floor(s, plan) {
    const { map, forecast: arrival } = plan;
    // Evaluate a representative carried tower. Before the first pack,
    // a common Bone Spire is a probe. No cards are drawn to evaluate it.
    const t = max(
      s.towers.filter((o) => o.type !== "font"),
      (o) => {
        const stats = Cards.towerStats(o);
        return stats.rate * stats.dmg;
      },
    ) || { type: "spire", level: 1, rarityIdx: 0 };
    const towers = s.towers.length
      ? s.towers.map((o) => {
          const seat = s.map.seats.indexOf(s.map.perch(o.x, o.y));
          const spot =
            seat >= 0
              ? map.seats[seat]
              : { x: o.x + map.circle.x - s.map.circle.x, y: o.y + map.circle.y - s.map.circle.y };
          return { ...o, x: spot.x, y: spot.y, body: null };
        })
      : [t];
    // If only a Font was built, use the neutral Spire probe alongside
    // the carried Font. Its aura still matters on the next floor.
    if (!towers.some((o) => o.type === t.type)) towers.push(t);
    const unit = towers.find((o) => o.type === t.type);
    const trial = { ...s, forecast: arrival, map, towers, reward: Journey.gifts[plan.gift]?.reward };
    const start = { x: map.circle.x, y: map.circle.y + 62 };
    const legal = (p) =>
      gap(p, start) >= 38 &&
      !map.entrance(p.x, p.y) &&
      map.fires.every((b) => gap(b, p) >= 42) &&
      map.open(p.x, p.y, 20) &&
      !map.fog(p.x, p.y);
    const samples = options(trial, unit, legal);
    const values = samples.map((p) => forecast(trial, unit, p));
    const result = compare(values);
    if (result) {
      result.type = t.type;
      result.sites = samples.length;
    }
    return result;
  }
  function quality(s, plan) {
    const read = (plan.council = floor(s, plan));
    if (!read) return -0.36;
    // Teach one good all-round position first. Later, prefer a genuine
    // choice between interception and output, not an unreachable fire.
    const n = plan.site.night;
    const desired = n === 1 ? 0.012 : n < 4 ? 0.069 : n < 6 ? 0.092 : 0.14;
    const balance = 1 - Math.min(1, Math.abs(read.regret - desired) * 6);
    return (
      0.45 * balance +
      0.23 * (n === 1 ? read.guarantee : Math.min(1, read.split / 145)) -
      0.46 * Math.max(0, 0.3 - read.guarantee)
    );
  }
  return { forecast, options, compare, floor, quality, advise };
});
