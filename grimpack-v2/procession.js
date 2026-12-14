/* Intelligence available at the start of a night. The builder, renderer,
   test player and simulation share the door counts, paths and wire rules. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build(require("./balance.js"));
  else root.Procession = build(root.GRIM);
})(globalThis, function (G) {
  "use strict";
  const { TILE, BEAT, TERRAIN } = G;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const sides = ["N", "E", "S", "W"];
  // Sweep into the outer aisle. A straight line from a gate to the
  // corner would spend most of the flight pinned to the screen edge.
  // Twelve short segments define the actual flight and the painted one.
  function flight(door, fire) {
    const depth = Math.min(105, dist(door, fire) * 0.34);
    const dx = [0, -1, 0, 1][door.side],
      dy = [1, 0, -1, 0][door.side];
    const path = [{ x: door.x, y: door.y }];
    let length = 0;
    for (let i = 1; i <= 12; i++) {
      const k = i / 12,
        bend = depth * 4 * k * (1 - k);
      path.push({ x: door.x * (1 - k) + fire.x * k + dx * bend, y: door.y * (1 - k) + fire.y * k + dy * bend });
      length += dist(path[i - 1], path[i]);
    }
    return { path, length };
  }
  function score(s, night) {
    const spec = G.waveSpec(night),
      random = G.rng(s.seed ^ (night * 0x295b));
    // Rotate the main entrance between nights. The same plan survives
    // shopping, a change of omen, a retry or an arbitrary frame rate.
    const march = s.road?.current?.assault;
    const first = march?.first ?? (Math.floor(G.rng(s.seed ^ 0x4c25)() * 4) + [0, 1, 2, 3, 0, 2, 1, 3, 0, 2][night - 1]) % 4;
    const turn = march?.turn ?? (random() < 0.5 ? -1 : 1);
    const tickets = [];
    for (const [sec, door, rank, company] of march?.ranks || spec.ranks) {
      const ring = door === 4,
        edge = (first + turn * door + 4) % 4;
      for (let i = 0; i < rank.length; i++) {
        let type = G.TROOPS[rank[i]];
        if (type === "wraith" && s.omen.id === "silent") type = "husk";
        const arrive = sec * BEAT * 2 + Math.floor(i / 2) * (BEAT / 2);
        tickets.push({
          type,
          edge: ring ? (edge + i) % 4 : edge,
          ring,
          arrive,
          start: arrive - (ring ? 66 : 46),
          leader: i === 0,
          file: i % 2,
          row: Math.floor(i / 2),
          elite: false,
          ...(company ? {company} : {}),
        });
      }
    }
    const count =
      (spec.eliteCount + (s.diff.vengeance ? Math.ceil(night / 3) : 0) + (march?.elites || 0)) * (s.omen.id === "thinveil" ? 2 : 1);
    // A file fought on its own road is always mortal. Ringing early
    // adds that file without reshuffling any of the original ranks.
    const ranks = march ? tickets.filter(t => !t.company) : tickets;
    for (const ticket of G.shuffle(ranks, random).slice(0, count)) ticket.elite = true;
    if (spec.boss && march) for (const t of tickets) if (t.company) t.elite = true;
    // Pick who leads each file before anyone sees the gate forecast.
    // The doors, arrival slots, elite identities and warnings stay fixed.
    if (s.hunt) s.hunt.ranks(tickets, night);
    if (spec.boss) {
      const arrive = spec.entry * BEAT * 2;
      tickets.push({ type: spec.boss, boss: true, edge: first, arrive, start: arrive - 3 * BEAT });
    }
    let watch = null;
    if (spec.thief) {
      // Prefer a second front. The side determines which sightlines and
      // responding towers matter. Never threaten a fire that's gone out.
      const candidates = [];
      for (const [i, gate] of s.map.gates.entries()) {
        for (const [j, fire] of (s.map.fires || G.WORLD.braziers).entries()) {
          if (!s.lights[j]) continue;
          const d = dist(gate, fire);
          if (d < 138 || d > 470) continue;
          const score = (i === first ? 0 : i === (first + 2) % 4 ? 1 : 0.7) + random();
          candidates.push({ i, j, score });
        }
      }
      const { i, j } = march?.thief || candidates.sort((a, b) => b.score - a.score)[0];
      const arrive = spec.thief.entry * 2 * BEAT;
      const door = s.map.gates[i],
        fire = (s.map.fires || G.WORLD.braziers)[j];
      watch = {
        ...fire,
        id: j,
        edge: i,
        door,
        arrive,
        from: arrive - 4 * BEAT,
        armored: !!s.diff.vengeance && night >= 3,
        ...flight(door, fire),
      };
      tickets.push({ type: "thief", edge: i, arrive, start: watch.from, leader: true });
    }
    tickets.sort((a, b) => a.start - b.start);
    const doors = s.map.gates.map((gate, i) => ({
      ...gate,
      abbr: sides[i],
      total: 0,
      elite: 0,
      boss: null,
      types: {},
      first: Infinity,
    }));
    let breaches = 0;
    for (const t of tickets) {
      if (t.ring) {
        breaches++;
        continue;
      }
      const door = doors[t.edge];
      door.total++;
      door.types[t.type] = (door.types[t.type] || 0) + 1;
      if (t.boss) door.boss = t.type;
      if (t.elite) door.elite++;
      door.first = Math.min(door.first, t.arrive);
    }
    const busy = doors.filter((d) => d.total).sort((a, b) => b.total - a.total || a.first - b.first);
    return { tickets, doors, busy, breaches, first, night, watch };
  }

  // One stake per barricade. Re-evaluate the closest clear tower whenever
  // the player moves one. Stones block the wire even on a high perch.
  const foot = (c, r) => ({ x: (c + 0.5) * TILE, y: (r + 0.5) * TILE });
  function link(map, towers, wall) {
    const tip = foot(wall.c, wall.r);
    let source = null,
      reach = TERRAIN.chainRange;
    for (const t of towers) {
      const d = dist(tip, t);
      if (d > reach || (d === reach && source) || map.blocked(t.x, t.y, tip.x, tip.y)) continue;
      source = t;
      reach = d;
    }
    if (!source) return null;
    return {
      wall,
      source,
      x: source.x,
      y: source.y,
      dx: (tip.x - source.x) / reach,
      dy: (tip.y - source.y) / reach,
      length: reach,
      tip,
    };
  }
  function links(map, towers) {
    return map.barriers.map((b) => link(map, towers, b)).filter(Boolean);
  }
  function distance(line, o) {
    const x = o.x - line.x,
      y = o.y - line.y;
    const step = Math.max(0, Math.min(line.length, x * line.dx + y * line.dy));
    return Math.hypot(x - step * line.dx, y - step * line.dy);
  }
  // A prediction for the flight to the brazier. Slowing,
  // knocks and a broken barricade can change what happens in combat.
  function intercept(line, watch) {
    if (!watch || !line) return false;
    const r = G.ENEMIES.thief.r * 0.78 + 3;
    for (let i = 1; i < watch.path.length; i++) {
      const a = watch.path[i - 1],
        b = watch.path[i];
      const n = Math.ceil(dist(a, b) / 10);
      for (let j = 0; j < n; j++) {
        const t = j / n;
        const pt = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
        if (dist(watch, pt) < 40) return false;
        if (distance(line, pt) <= r) return true;
      }
    }
    return false;
  }
  const damage = (night, t) => Math.round((7 + 2.25 * night) * (1 + 0.1 * (t.level - 1)));
  function covers(map, tower, live, x, y) {
    return (
      Math.hypot(tower.x - x, tower.y - y) <= live.range &&
      (live.high || tower.type === "bell" || tower.type === "font" || !map.blocked(tower.x, tower.y, x, y))
    );
  }
  // A lane counts when a tower reaches at least one tile of the marked
  // approach outside the crossing. Otherwise almost every central tower
  // would appear to own every gate. This predicts lines of fire, not DPS.
  function survey(s, site, live) {
    const sees = (pt) => covers(s.map, site, live, pt.x, pt.y);
    if (site.type === "font") return { haste: s.towers.filter((t) => t.type !== "font" && sees(t)).length };
    const center=s.map.circle || G.WORLD.circle;
    const paths = s.map.approaches(),
      lanes = [];
    function length(path, outer) {
      let covered = 0;
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i],
          d = dist(a, b),
          n = Math.ceil(d / 10);
        for (let j = 0; j < n; j++) {
          const f = (j + 0.5) / n,
            pt = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
          if ((!outer || dist(pt, center) >= center.r) && sees(pt)) covered += d / n;
        }
      }
      return covered;
    }
    for (const g of s.forecast.busy) {
      const ground = g.total - (g.types.thief || 0) - (g.types.wraith || 0);
      const path = ground ? paths[g.side] : g.types.wraith ? [g, center] : null;
      if (path && length(path, true) >= TILE) lanes.push(g);
    }
    const fire = s.forecast.watch;
    return { lanes, thief: !!fire && length(fire.path, false) >= TILE };
  }
  return { score, foot, link, links, distance, intercept, damage, covers, survey };
});
