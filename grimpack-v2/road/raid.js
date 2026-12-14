/* The thief can coordinate with the company native to a place.
   All orders spend exactly the same troops. Once a route is shown
   at dawn, even a completely different build cannot move it. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../balance.js"),
      require("../cards.js"),
      require("../procession.js"),
      require("./pilgrimage.js"),
    );
  else root.RoadRaid = build(root.GRIM, root.GrimCards, root.Procession, root.BellRoad);
})(globalThis, function (G, Cards, March, Journey) {
  "use strict";
  const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const cap = (n, max = 1) => Math.max(0, Math.min(max, n));
  const names = ["Diversion", "Escort", "Pincer", "Decoy"];
  const styles = ["adapt", "stay", "crowd", "flame"];
  const reduce = (a, f) => a.reduce((n, o) => n + f(o), 0);

  // At most four committed raids. Cover different fires first, then
  // different entrances. A lone brazier can have just one legal flight.
  function options(s, plan) {
    const { map, site, assault } = plan;
    if (!site.company || !assault.thief) return [];
    const random = G.rng(site.seed ^ Math.imul(plan.proposal + 1, 0x569bd2f3));
    const flights = [];
    for (const [i, door] of map.gates.entries())
      for (const [j, fire] of map.fires.entries()) {
        if (!s.lights[j] || gap(door, fire) < 138 || gap(door, fire) > 470) continue;
        flights.push({ i, j, coin: random() });
      }
    const list = [{ ...assault.thief, form: 0 }];
    const patterns = G.shuffle([1, 2, 3], random);
    for (const form of patterns) {
      let best,
        high = -Infinity;
      for (const pick of flights) {
        const v =
          pick.coin +
          3 * Number(!list.some((b) => b.j === pick.j)) +
          1.5 * Number(!list.some((b) => b.i === pick.i && b.j === pick.j)) +
          Number(!list.some((b) => b.i === pick.i));
        if (v > high) {
          best = pick;
          high = v;
        }
      }
      list.push({ i: best.i, j: best.j, form });
    }
    return list;
  }

  function order(map, site, base, raid) {
    const { i, j, form } = raid;
    if (!form) return base;
    const spec = G.waveSpec(site.night).thief;
    const raw = (i - base.first + 4) * base.turn;
    const door = (raw + 8) % 4;
    const east = (door + 1) % 4,
      west = (door + 3) % 4;
    const flank = (side) => {
      const edge = (base.first + base.turn * side + 4) % 4;
      return gap(map.gates[edge], map.fires[j]);
    };
    const near = flank(east) <= flank(west) ? east : west;
    const edge = form === 1 ? door : form === 2 ? near : (door + 2) % 4;
    const when = spec.entry - [2, 1, 2.5, 3.5][form];
    const ranks = base.ranks.map((row) => (row[3] === site.id ? [when, edge, row[2], row[3]] : row));
    return { ...base, thief: { i, j }, ranks };
  }
  function propose(s, plan, raid) {
    const { site, map, omen } = plan;
    const assault = order(map, site, plan.assault, raid);
    const out = { ...plan, assault, raid };
    out.forecast = March.score(
      { seed: s.seed, map, lights: s.lights, diff: s.diff, hunt: s.hunt, omen, road: { current: out } },
      site.night,
    );
    return out;
  }

  // Measurements at the end of the last fight. The model has to allow for
  // the next draft and every adjustment a player can still make by hand.
  // No command, unopened pack or location from the coming fight is read.
  function features(s, plan) {
    const { site, raid, map, survey, forecast } = plan;
    const watch = forecast.watch,
      fire = watch.id,
      door = watch.edge;
    const night = site.night,
      spec = G.waveSpec(night),
      p = s.player;
    const target = map.fires[fire],
      center = map.circle;
    const covered = (t, pt) => March.covers(map, t, t.live, pt.x, pt.y);
    const seats = (s.map || map).seats;
    const arms = s.towers
      .filter((t) => t.type !== "font")
      .map((t) => {
        const seat = seats.indexOf(s.map.perch(t.x, t.y));
        const site =
          seat >= 0 ? map.seats[seat] : { x: t.x - s.map.circle.x + center.x, y: t.y - s.map.circle.y + center.y };
        const pos = { ...t, x: site.x, y: site.y };
        const live = Cards.towerLive({ ...s, map, towers: [], reward: Journey.gifts[plan.gift]?.reward }, pos);
        return { ...pos, live, power: live.dmg * live.rate };
      });
    const flight = watch.path;
    const path = map.route(center, target);
    const arc = map.seats.map((o) => gap(o, target)).sort((a, b) => a - b);
    const mile = (f) => reduce(flight, (pt) => f(pt) / flight.length);
    const held = arms.filter((t) => covered(t, target));
    const support = arms.map((t) => mile((pt) => +covered(t, pt)));
    const rank = forecast.tickets.filter((t) => t.type !== "thief" && Math.abs(t.arrive - watch.arrive) < 195);
    const same = rank.filter((t) => !t.ring && t.edge === door);
    const opposite = rank.filter((t) => !t.ring && t.edge === (door + 2) % 4);
    const prior = s.stats.nights.at(-1);
    const traffic = forecast.doors[door];
    const totalDPS = reduce(arms, (t) => t.power);
    let angle = 0;
    for (const pt of path) angle += Number(map.blocked(pt.x, pt.y, target.x, target.y));
    const obstacles = mile((o) => +map.blocked(o.x, o.y, center.x, center.y));
    const inside = mile((o) => +map.field.contains(o));
    return [
      night / 10,
      +!!s.diff.vengeance,
      spec.thief.hp / 930,
      +watch.armored,
      ...[0, 1, 2, 3].map((k) => +(k === raid.form)),
      ...["b", "w", "h", "c", "p"].map((k) => +(k === site.company.code)),
      (door + 4 - forecast.first) % 4 === 2 ? 1 : 0,
      +(door === forecast.first),
      +(door % 2 === 1),
      +(fire < 2),
      +(fire % 2 === 0),
      survey.walks[fire] / 590,
      gap(center, target) / 590,
      survey.lengths[door] / 600,
      watch.length / 490,
      obstacles,
      angle / 12,
      Math.min(...flight.map((q) => gap(q, center))) / 420,
      mile((o) => +(gap(o, center) < 245)),
      mile((o) => +map.fog(o.x, o.y)),
      arc[0] / 360,
      arc[1] / 460,
      ...[150, 220, 285].map((k) => mile((o) => reduce(map.seats, (t) => +(gap(o, t) < k)) / 2)),
      +(map.field.kind === "vent"),
      +(map.field.kind === "echo"),
      +(map.field.kind === "mire"),
      inside,
      survey.gain,
      survey.value,
      survey.pressure[door],
      survey.walls / 96,
      forecast.tickets.length / 175,
      traffic.total / 65,
      forecast.busy[0].total / 80,
      rank.length / 48,
      same.length / 22,
      opposite.length / 22,
      rank.filter((t) => t.ring).length / 12,
      rank.filter((t) => t.elite).length / 7,
      rank.filter((t) => t.type === "cultist").length / 16,
      rank.filter((t) => t.type === "wraith").length / 16,
      arms.length / 5,
      held.length / 4,
      reduce(arms, (t) => t.level) / 20,
      ...["frost", "bell", "spire", "pyre", "gallows"].map(
        (k) => reduce(arms, (t) => (t.type === k ? t.level : 0)) / 5,
      ),
      totalDPS / 360,
      reduce(held, (t) => t.power) / 250,
      Math.max(...support, 0),
      arms.reduce((n, t, i) => n + t.power * support[i], 0) / 270,
      reduce(arms, (t) => +t.live.high) / 4,
      s.ashes / 130,
      +["coin", "forge"].includes(plan.gift),
      +(plan.gift === "hush"),
      +(plan.gift === "storm"),
      +(plan.gift === "power"),
      (p.dmg * p.rate * (1 + p.sidePower * (p.proj - 1))) / 175,
      p.pierce / 4,
      p.speed / 270,
      p.hp / 145,
      +!!p.shieldMax,
      p.regen / 2,
      +!!p.revive,
      s.lights.filter(Boolean).length / 4,
      cap((prior?.hits || 0) / 6),
      +!!prior?.stolen,
      cap(s.stats.stolen / 3),
      cap(s.stats.snares / (night * 8)),
    ];
  }
  function context(base, style) {
    return [...base, ...styles.map((k) => +(k === style))];
  }
  // Only leaders get a place on the timeline. Use the real entrance
  // ticks, not the earlier warning, even at a half-second interval.
  function events(plan) {
    const { doors, watch, tickets } = plan.forecast;
    return tickets
      .filter((t) => t.boss || t.type === "thief" || (t.company && t.leader))
      .sort((a, b) => a.arrive - b.arrive)
      .map((t) => {
        const row = { tick: t.arrive, edge: t.edge, gate: doors[t.edge].name };
        if (t.boss) return { ...row, kind: t.type, name: G.ENEMIES[t.type].name };
        if (t.type === "thief")
          return {
            ...row,
            kind: "thief",
            name: (watch.armored ? "Iron thief" : "Thief") + " → " + ["NW", "NE", "SW", "SE"][watch.id] + " fire",
          };
        const band = plan.band.find((b) => b.id === t.company);
        return {
          ...row,
          kind: "company",
          id: band.id,
          home: band.home,
          elite: t.elite,
          name: band.count + (t.elite ? " elite " : " ") + band.name.toLowerCase(),
        };
      });
  }
  return { options, propose, order, names, styles, features, context, events };
});
