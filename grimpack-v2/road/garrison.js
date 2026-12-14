/* The same post has a different value in a different company. Count
   overlapping lines of fire, whether the thief can lose its armor,
   what happens to the other towers' haste and which lanes are bare.
   Only use the visible dawn. No inputs from the knight in combat. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../balance.js"),
      require("../cards.js"),
      require("../procession.js"),
      require("./council.js"),
      require("./nets.js"),
      require("./trained.js"),
    );
  else
    root.RoadGarrison = build(
      root.GRIM,
      root.GrimCards,
      root.Procession,
      root.RoadCouncil,
      root.RoadNets,
      root.RoadModels,
    );
})(globalThis, function (G, Cards, March, Council, Nets, models) {
  "use strict";
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const clip = (x) => Math.min(1, Math.max(0, x));
  const total = (items, fn) => items.reduce((v, a) => v + fn(a), 0);
  const strongest = (items, fn) => items.reduce((v, a) => Math.max(v, fn(a)), 0);
  const roles = ["spire", "gallows", "pyre", "frost", "bell", "font"];
  // Fixed public context. A change of post cannot heal the knight or
  // turn one draft into a different draft.
  function context(s) {
    const { map, forecast: f, player: p, diff: d } = s,
      fire = f.watch;
    const n = f.night,
      count = f.tickets.length;
    const when = fire?.arrive || f.tickets.find((t) => t.boss)?.arrive || 0;
    const nearby = f.tickets.filter((t) => Math.abs(t.arrive - when) < 185);
    return [
      n / 10,
      +!!d.vengeance,
      +!fire,
      +!!fire?.armored,
      count / 180,
      f.breaches / 36,
      f.busy[0].total / count,
      nearby.length / 48,
      total(nearby, (t) => !!t.elite) / 10,
      fire ? fire.length / 470 : 0,
      fire ? gap(map.circle, fire) / 530 : 0,
      +!!s.road.current.called,
      +(s.reward === "doors"),
      +(s.reward === "blood"),
      +(s.reward === "bell"),
      +(map.field.kind === "vent"),
      +(map.field.kind === "mire"),
      +(map.field.kind === "echo"),
      p.hp / p.maxHp,
      p.maxHp / 150,
      s.lights.filter(Boolean).length / 4,
      +!!p.revive,
      +!!p.shieldMax,
      (p.dmg * p.rate * (1 + (p.proj - 1) * p.sidePower)) / 170,
      p.pierce / 5,
      p.speed / 325,
      p.regen / 2,
      s.towers.length / 6,
      ...roles.map((k) => total(s.towers, (t) => (t.type === k ? t.level : 0)) / 5),
      total(s.towers, (t) => t.rarityIdx) / 16,
      total(s.towers, (t) => {
        const st = Cards.towerStats(t);
        return st.dmg ? st.dmg * st.rate : 0;
      }) / 260,
    ];
  }
  // Divide each visible approach into intervals. Only towers that have
  // line of sight to a given interval can combine against that target.
  function screen(map, path, posts) {
    let mass = 0,
      any = 0,
      multiple = 0,
      power = 0,
      outer = 0,
      slow = 0,
      flank = 0,
      opening = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i],
        length = gap(a, b),
        count = Math.ceil(length / 30);
      mass += length;
      for (let j = 0; j < count; j++) {
        const ratio = (j + 0.5) / count,
          x = a.x + (b.x - a.x) * ratio,
          y = a.y + (b.y - a.y) * ratio;
        const weight = length / count;
        let n = 0,
          dps = 0,
          hinder = 0,
          mark = 0;
        for (const { t, st, rate } of posts)
          if (March.covers(map, t, st, x, y)) {
            n++;
            dps += rate;
            hinder = Math.max(hinder, st.slow || 0);
            mark = Math.max(mark, (st.markAmp || 0) * (st.trait ? 2 : 1));
          }
        const force = weight * dps;
        power += force;
        slow += weight * hinder;
        flank += force * (hinder + mark);
        if (gap({ x, y }, map.circle) > map.circle.r) outer += force;
        if (n) any += weight;
        else if (!any) opening += weight;
        if (n > 1) multiple += weight;
      }
    }
    mass = Math.max(1, mass);
    return [
      any / mass,
      multiple / mass,
      power / mass / 160,
      outer / mass / 160,
      slow / mass,
      flank / mass / 100,
      opening / mass,
    ];
  }
  function positions(s, summary) {
    const { map, forecast: f, towers } = s;
    const fire = f.watch,
      chains = March.links(map, towers),
      goal = fire || map.circle;
    const roads = map.approaches();
    const posts = [],
      fonts = [];
    for (const t of towers) {
      const st = Cards.towerLive(s, t);
      const read = Council.forecast(s, t, t);
      if (t.type === "font") fonts.push({ t, st, read });
      else posts.push({ t, st, read, rate: st.dmg * st.rate + (st.burnDps || 0) * 0.7 });
    }
    const lanes = f.busy.map((door) => ({ door, axes: screen(map, roads[door.side], posts) }));
    const weight = total(lanes, (l) => l.door.total);
    const mean = lanes[0].axes.map((_, i) => total(lanes, (l) => l.axes[i] * l.door.total) / Math.max(1, weight));
    const target = screen(map, fire?.path || roads[(f.busy.find((d) => d.boss) || f.busy[0]).side], posts);
    const open = chains.filter((o) => March.intercept(o, fire));
    // Use the same sightlines and chain intersections for the forecast,
    // the two gauges and the decision about which alternatives to show.
    if (summary)
      Object.assign(summary, {
        // Include the underlying rate too. The pitch estimate can
        // flatten or fall when a new Font accelerates a nearby tower.
        firepower: total(posts, (o) => o.rate),
        damage: 52 * total(posts, (o) => o.read.production),
        lanes: 100 * mean[0],
        reach: 100 * target[0],
        chains: chains.length,
        catches: open.length,
        healing: total(fonts, (o) => o.st.heal),
      });
    const covered = ({ t, st }, point) => March.covers(map, t, st, point.x, point.y);
    const overlap = (point) => total(posts, (o) => (covered(o, point) ? o.rate : 0));
    const front = fire ? { x: fire.door.x, y: fire.door.y } : map.circle;
    const guard = total(posts, (o) => o.read.guard);
    const spec = G.waveSpec(f.night).thief;
    const hp = fire ? Math.round(spec.hp * (f.night === 1 ? s.diff.hp : s.diff.thief)) : 0;
    const travel = fire
      ? spec.travel /
        ((s.diff.speed + (s.diff.extraSpeed * Math.max(0, f.night - 2)) / 8) * (s.reward === "doors" ? 0.85 : 1))
      : 0;
    const fraction = hp ? ((target[2] * 160 * travel) / hp) * (fire.armored && !open.length ? 0.5 : 1) : 0;
    return [
      total(posts, (o) => o.st.high) / 6,
      total(posts, (o) => !!o.st.echo) / 6,
      total(posts, (o) => Cards.inside(s, o.t)) / 6,
      total(posts, (o) => o.rate) / 270,
      total(posts, (o) => o.read.production) / 4,
      total(posts, (o) => o.read.horde) / 4,
      total(posts, (o) => clip(o.read.priority)) / 3,
      guard / 4,
      strongest(posts, (o) => o.read.guard),
      strongest(posts, (o) => o.read.coverage),
      total(fonts, (o) => o.st.heal) / 4,
      total(fonts, (o) => o.read.horde) / 11,
      total(fonts, (o) => (covered(o, map.circle) ? o.st.heal : 0)) / 4,
      total(posts, (o) => gap(o.t, map.circle)) / 1900,
      total(posts, (o) => gap(o.t, goal)) / 3000,
      overlap(map.circle) / 190,
      overlap(goal) / 160,
      overlap(front) / 120,
      total(posts, (o) => covered(o, goal)) / 6,
      total(posts, (o) => covered(o, map.circle)) / 6,
      ...mean,
      ...lanes[0].axes,
      ...target,
      Math.min(...lanes.map((l) => l.axes[2])),
      Math.max(...lanes.map((l) => l.axes[2])),
      total(lanes, (l) => (l.axes[0] < 0.15 ? l.door.total : 0)) / Math.max(1, weight),
      chains.length / 4,
      open.length / 3,
      +!!open.length,
      total(open, (o) => March.damage(f.night, o.source)) / 125,
      total(chains, (o) => o.length) / 820,
      clip(fraction),
      clip(fraction * 2),
      clip(fraction / 2),
      clip(guard / 2),
    ];
  }
  const features = (s) => [...context(s), ...positions(s)];
  // Discard a suggestion only if a second legal post is at least as
  // good on every visible measure and better on one. Rounded units agree
  // with the player’s display. The model still chooses among tradeoffs.
  function measures(v) {
    return [
      Math.round(v.damage * 10),
      Math.round(v.lanes),
      Math.round(v.reach),
      v.chains,
      v.catches,
      Math.round(v.healing * 10),
      Math.round(v.firepower * 10),
    ];
  }
  function dominates(a, b) {
    return a.every((v, i) => v >= b[i]) && a.some((v, i) => v > b[i]);
  }
  const network = models.garrison && Nets.routed(models.garrison);
  // Rank a small set of real posts. The second read estimates how much
  // of tonight's harm depends on the formation, with the draft fixed.
  // The marks are ranks among these alternatives, never win percentages.
  function compare(s, t, sites, infer = network) {
    if (!infer || s.phase !== "build" || !s.road || !sites.length) return null;
    const index = s.towers.indexOf(t);
    if (index < 0) return null;
    const moving = { ...t };
    const view = { ...s, towers: s.towers.slice() };
    view.towers[index] = moving;
    const same = context(view);
    const rows = sites.map((site) => {
      moving.x = site.x;
      moving.y = site.y;
      const summary = {};
      const x = same.concat(positions(view, summary));
      const y = infer(x);
      return { site, value: y[0] + 0.5 * y[7], guard: x[82] > 0, summary, stats: measures(summary) };
    });
    for (const row of rows) row.outclassed = rows.some((o) => dominates(o.stats, row.stats));
    const sorted = rows.filter((p) => !p.outclassed).sort((a, b) => a.value - b.value);
    const best = sorted[0];
    const span = Math.max(0.01, sorted.at(-1).value - best.value);
    for (const row of rows) row.light = row.outclassed ? 0 : 1 - (row.value - best.value) / span;
    return { rows, best };
  }

  // One last legal adjustment, after building and laying stakes.
  // Retain the current post on a tie. A new post cannot displace
  // another tower. Neither the player nor the pilot gets free walls.
  function reconsider(s, infer = network, margin = 0.018) {
    if (!infer || !s.road || s.phase !== "build" || s.hand.length || s.freePacks || s.pack) return;
    let best;
    for (const t of s.towers) {
      const sites = Council.advise(s, t).filter((p) => gap(t, p) >= 28);
      if (!sites.length) continue;
      const result = compare(s, t, [t, ...sites], infer);
      const gain = result.rows[0].value - result.best.value;
      if (gain > (best?.gain ?? margin)) best = { tower: t, site: result.best.site, gain };
    }
    return best;
  }
  return { context, positions, features, compare, reconsider, ready: !!network };
});
