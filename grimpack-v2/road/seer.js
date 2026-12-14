/* What can a tower do on this ground? At dawn only use information that
   is already on the board. At a gate the hostile company can also see
   its own ranks. Targets for both models come from real damage, including
   burns, pierces, misses and the other towers competing for each kill. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../balance.js"),
      require("../cards.js"),
      require("../procession.js"),
      require("./nets.js"),
      require("./trained.js"),
    );
  else root.RoadSeer = build(root.GRIM, root.GrimCards, root.Procession, root.RoadNets, root.RoadModels);
})(globalThis, function (G, Cards, March, Nets, Models) {
  "use strict";
  const nightSight = Nets.routed(Models.pitch);
  const closeSight = Nets.routed(Models.cord);
  const roles = ["spire", "frost", "gallows", "bell", "pyre"];
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const unit = (x) => Math.max(0, Math.min(1, x));
  const covers = (s, t, st, p) => March.covers(s.map, t, st, p.x, p.y);
  function base(s, t, st) {
    const forecast = s.forecast;
    return [
      forecast.night / 10,
      +!!s.diff.vengeance,
      +!!G.waveSpec(forecast.night).boss,
      ...roles.map((role) => +(role === t.type)),
      t.level / 5,
      t.rarityIdx / 4,
      +!!st.trait,
      st.range / 450,
      st.rate / 3,
      st.dmg / 160,
      (st.dmg * st.rate) / 100,
      +!!st.high,
      +!!st.echo,
      gap(t, s.map.circle) / 430,
      +covers(s, t, st, s.map.circle),
      s.towers.length / 6,
      s.towers.filter((o) => o.type !== t.type && gap(t, o) < 160).length / 4,
      +s.active.has("resonance"),
      +s.active.has("splinter"),
      +s.active.has("winter"),
      +s.active.has("thermal"),
    ];
  }
  // Every post sees the same path samples. Construct them once for the
  // whole floor, then trace the line of sight from each new position.
  function sections(map, route) {
    let whole = 0;
    const points = [];
    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1],
        b = route[i],
        dx = b.x - a.x,
        dy = b.y - a.y,
        d = gap(a, b),
        k = Math.ceil(d / 36);
      whole += d;
      for (let j = 0; j < k; j++) {
        const f = (j + 0.5) / k,
          x = a.x + dx * f,
          y = a.y + dy * f;
        const out = Math.hypot(x - map.circle.x, y - map.circle.y) > map.circle.r;
        points.push({ x, y, dx, dy, w: d / k, width: d * 24, out });
      }
    }
    return { whole: Math.max(whole, 1), points };
  }
  function corridors(map, route, t, st) {
    let seen = 0,
      outside = 0,
      aligned = 0;
    for (const p of route.points) {
      if (!March.covers(map, t, st, p.x, p.y)) continue;
      seen += p.w;
      if (p.out) outside += p.w;
      const cross = Math.abs((p.x - t.x) * p.dy - (p.y - t.y) * p.dx);
      if (cross < p.width) aligned += p.w;
    }
    return [seen / route.whole, outside / 320, aligned / 250];
  }
  // Across raid alternatives the gates and walking routes stay fixed.
  // The announcement, number of enemies and thief's path can all change.
  const passages = new WeakMap();
  function pathsFor(map, paths) {
    let atlas = passages.get(paths);
    if (!atlas) {
      atlas = { gates: paths.map((p) => sections(map, p)), ghosts: [], towers: new Map() };
      passages.set(paths, atlas);
    }
    return atlas;
  }
  // The approaches are replaced when a wall is placed or falls. Within
  // one unaltered floor and one announced order many towers try the same
  // post. Reuse just its geometry. Haste, damage, allies and every call
  // to the network are evaluated afresh, even for an identical position.
  const sketches = new WeakMap();
  function lines(map, forecast, t, st) {
    const paths = map.approaches();
    let page = sketches.get(forecast);
    if (page?.paths !== paths || page.fire !== forecast.watch) {
      const fire = forecast.watch;
      page = { paths, fire, focus: fire && sections(map, fire.path), marks: new Map() };
      sketches.set(forecast, page);
    }
    const key = [t.x, t.y, st.range, +(st.high || t.type === "bell" || t.type === "font")].join("/");
    const old = page.marks.get(key);
    if (old) return old;
    const fire = forecast.watch;
    const book = pathsFor(map, paths);
    let lanes = book.towers.get(key);
    if (!lanes) {
      lanes = book.gates.map((path) => corridors(map, path, t, st));
      if (book.towers.size >= 256) book.towers.clear();
      book.towers.set(key, lanes);
    }
    const [main, outer, line] = lanes[forecast.busy[0].side];
    const mix = [0, 0, 0],
      mass = forecast.tickets.length;
    let max = 0,
      boss = 0,
      spirit = 0,
      gate = 0;
    for (const door of forecast.busy) {
      const lane = lanes[door.side];
      for (let j = 0; j < 3; j++) mix[j] += (door.total / mass) * lane[j];
      max = Math.max(max, lane[0]);
      if (door.boss) boss = lane[0];
      gate += (door.total / mass) * unit(1 - gap(door, t) / st.range);
      if (door.types.wraith) {
        const cut = (book.ghosts[door.side] ??= sections(map, [door, map.circle]));
        spirit += (door.types.wraith / 32) * corridors(map, cut, t, st)[0];
      }
    }
    const focus = fire && corridors(map, page.focus, t, st);
    const mark = { main, outer, line, mix, mass, max, boss, spirit, gate, focus };
    if (page.marks.size >= 256) page.marks.clear();
    page.marks.set(key, mark);
    return mark;
  }
  function pitch(s, t, view, st = Cards.towerLive(s, t)) {
    const { map, forecast } = s,
      p = s.player,
      fire = forecast.watch;
    const { main, outer, line, mix, mass, max, boss, spirit, gate, focus } = lines(map, forecast, t, st);
    if (view)
      Object.assign(view, {
        mean: mix[0],
        main,
        max,
        focus: fire ? focus[0] : boss,
        end: fire ? +covers(s, t, st, fire) : +covers(s, t, st, map.circle),
      });
    return [
      ...base(s, t, st),
      mass / 180,
      forecast.breaches / 32,
      main,
      outer,
      line,
      ...mix,
      max,
      boss,
      gate,
      spirit,
      +!!fire,
      fire ? +covers(s, t, st, fire) : 0,
      fire ? gap(t, fire) / 600 : 0,
      focus?.[0] || 0,
      focus?.[2] || 0,
      +(map.field.kind === "vent"),
      +(map.field.kind === "mire"),
      (p.dmg * p.rate * (1 + (p.proj - 1) * p.sidePower)) / 125,
      p.pierce / 4,
      s.towers.reduce((sum, o) => sum + (o.type !== t.type ? o.level : 0), 0) / 16,
    ];
  }
  function cord(s, t) {
    const st = Cards.towerLive(s, t);
    let reach = 0,
      moving = 0,
      crowd = 0,
      health = 0,
      danger = 0,
      blind = 0,
      range = 0,
      head = 0,
      special = 0;
    for (const e of s.enemies) {
      if (e.dead || e.hiddenNow) continue;
      const d = gap(t, e),
        near = unit((st.range + 130 - d) / 185);
      const clear = covers(s, t, st, e);
      if (clear) {
        reach++;
        health += e.hp;
        crowd += unit(1 - d / st.range);
      } else if (d <= st.range) blind++;
      if (e.type === "thief" || e.boss) special += near;
      if (e.elite || e.boss) danger += near;
      const vx = e.x + e.vx * 0.7,
        vy = e.y + e.vy * 0.7;
      if (March.covers(s.map, t, st, vx, vy)) moving++;
      range += near;
    }
    const fire = s.forecast.watch;
    let soon = 0,
      onFire = 0,
      atDoor = 0,
      enter = 0;
    for (const ticket of s.forecast.tickets) {
      const left = (ticket.arrive - s.tick) / 60;
      if (left < 0 || ticket.ring || left > 6) continue;
      const door = s.map.gates[ticket.edge];
      const d = gap(t, door);
      const w = unit((st.range + 200 - d) / 225);
      head += w;
      if (left < 3) soon += w;
      if (ticket.type === "thief" || ticket.boss) onFire += w;
      if (covers(s, t, st, door)) atDoor++;
      if (ticket.elite) enter += w;
    }
    const count = (x) => Math.min(1.6, x / 8);
    return [
      ...base(s, t, st),
      unit(t.cd * st.rate),
      count(reach),
      count(health / 180),
      count(moving),
      count(crowd),
      count(blind),
      count(range),
      count(danger),
      special,
      count(head),
      count(soon),
      count(atDoor),
      count(enter),
      onFire,
      G.waveSpec(s.wave).boss ? +!!s.boss : 0,
      unit(s.waveTime / G.waveSpec(s.wave).duration),
      fire ? unit((fire.arrive - s.tick + 240) / 540) : 0,
      fire ? unit((s.tick - fire.arrive + 360) / 360) : 0,
      fire ? +covers(s, t, st, fire) : 0,
      fire ? gap(t, fire) / 600 : 0,
      +!!s.thief,
      s.thief ? +covers(s, t, st, s.thief) : 0,
      s.boss ? +covers(s, t, st, s.boss) : 0,
    ];
  }
  return { pitch, cord, roles, nightSight, closeSight };
});
