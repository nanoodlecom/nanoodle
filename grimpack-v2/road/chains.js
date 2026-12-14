/* The knight’s barricades. A line across the gold route is a geometric
   fact. How busy it will get and whether the stake will still be standing
   when the thief enters are empirical questions. Use only public lanes,
   times, doors, towers and existing chains from the current build. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../balance.js"),
      require("../procession.js"),
      require("./nets.js"),
      require("./trained.js"),
    );
  else root.RoadChains = build(root.GRIM, root.Procession, root.RoadNets, root.RoadModels);
})(globalThis, function (G, M, Nets, models) {
  "use strict";
  const predict = models.chains ? Nets.routed(models.chains) : null;
  const gap = (a, b) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
  const clamp = (x) => Math.max(0, Math.min(1, x));
  const ground = (g) => g.total - (g.types.wraith || 0) - (g.types.thief || 0);
  const weighted = (arr, f) => arr.reduce((t, v) => t + f(v), 0);
  const mix = (a, b, k) => ({ x: a.x + k * (b.x - a.x), y: a.y + k * (b.y - a.y) });
  const seen = (line, watch) => M.intercept(line, watch);
  function world(s) {
    const { map, forecast } = s,
      { watch, busy } = forecast;
    const point = map.circle;
    const before = map.approaches();
    const covered = watch && s.wires.some((line) => seen(line, watch));
    const context = [
      +!!s.diff.vengeance,
      (s.wave + 1) / 10,
      s.towers.length / 6,
      s.wires.length / 5,
      weighted(s.towers, (t) => t.level) / 20,
      (s.player.dmg * s.player.rate * (1 + s.player.sidePower * (s.player.proj - 1))) / 180,
      weighted(busy, ground) / 135,
      forecast.breaches / 20,
      weighted(busy, (g) => g.types.cultist || 0) / 20,
      weighted(busy, (g) => g.types.brute || 0) / 14,
      busy.length / 4,
      +!!watch,
      (watch?.arrive || 0) / 1000,
      (watch?.length || 0) / 680,
      +!!covered,
    ];
    return { s, map, point, watch, busy, before, covered, context };
  }
  // Treat a crowded crossing, a diversion and a siege at the barricade
  // as distinct. Use the new routes even if the line misses the old ones.
  function traffic(board, line, paths) {
    let total = 0,
      most = 0,
      early = 0,
      breach = 0,
      near = 0,
      flow = 0,
      reach = 0,
      clear = 0,
      flank = 0,
      touch = 0,
      front = 0;
    for (const g of board.busy) {
      const path = paths[g.side];
      let close = 1e3,
        distance = 0,
        place = 0,
        fit = 0,
        blocks = false,
        d = 1e3;
      const n = ground(g);
      if (!n) continue;
      for (let i = 0; i < path.length; ++i) {
        const b = path[i];
        if (b.block === line.wall) blocks = true;
        d = Math.min(d, gap(b, line.tip));
        const a = path[i - 1] || b;
        const stride = gap(a, b) || 1;
        const across = Math.abs((b.x - a.x) * line.dy - (b.y - a.y) * line.dx) / stride;
        for (const at of [b, mix(a, b, 0.5)]) {
          const delta = M.distance(line, at);
          if (delta < close) {
            close = delta;
            place = distance;
          }
          if (delta >= 54) continue;
          const k = clamp(1 - delta / 54) * (0.45 + 0.55 * across);
          fit = Math.max(fit, k);
          flow += k * n * 0.5;
        }
        distance += stride;
      }
      const thin = clamp(1 - close / 115);
      total += fit * n;
      most = Math.max(most, fit * n);
      near += n * thin;
      reach += n * thin * clamp(1 - place / 600);
      if (close < 20) touch += n;
      if (d < 54) front += n;
      if (blocks) breach += n;
      else clear += fit * n;
      if (board.watch && g.side === board.watch.edge) flank = thin;
      if (g.first + place * 0.65 < (board.watch?.arrive || 720)) early += fit * n;
    }
    return [
      total / 65,
      most / 45,
      early / 55,
      breach / 50,
      near / 80,
      flow / 130,
      reach / 55,
      clear / 70,
      flank,
      touch / 70,
      front / 60,
    ];
  }
  // A stake near the door and one by the brazier can cross the same
  // gold path. Only the latter waits for the flight across the floor.
  function passage(line, watch) {
    if (!watch) return [0, 0, 0];
    let lead = 0,
      angle = 0,
      length = 0,
      travel = 0;
    for (let i = 1; i < watch.path.length; i++) {
      const b = watch.path[i],
        a = watch.path[i - 1];
      const step = gap(a, b);
      const count = Math.ceil(step / 10);
      for (let j = 0; j < count; j++) {
        const q = mix(a, b, j / count);
        if (gap(watch, q) < 40) return [lead, angle, length / 100];
        if (M.distance(line, q) > G.ENEMIES.thief.r * 0.78 + 3) continue;
        length += step / count;
        if (lead) continue;
        lead = 1 - (travel + (step * j) / count) / watch.length;
        angle = Math.abs((b.x - a.x) * line.dy - (b.y - a.y) * line.dx) / step;
      }
      travel += step;
    }
    return [lead, angle, length / 100];
  }
  function features(board, line, paths) {
    const { s, map, point, watch, before, context } = board;
    const { source, tip, length } = line;
    const after = paths || map.approaches(line.wall);
    const distance = (p) => M.distance(line, p);
    const center = mix(source, tip, 0.5);
    const points = [source, mix(source, tip, 0.25), center, mix(source, tip, 0.75), tip];
    const min = (items, f, range) => 1 - Math.min(range, ...items.map(f)) / range;
    const chain = (q) => min(s.wires, (w) => M.distance(w, q), 110);
    const route = watch?.path || [];
    const other = s.towers.filter((t) => t !== source);
    const gate = (f, k = 300) => min(board.busy, f, k);
    let adjacent = 0;
    for (const [a, b] of [
      [0, 1],
      [0, -1],
      [-1, 0],
      [1, 0],
    ])
      adjacent += +map.solid(line.wall.c + a, line.wall.r + b);
    const flight = passage(line, watch);
    const rival = Math.max(0, ...s.wires.map((w) => passage(w, watch)[0]));
    const start = traffic(board, line, before);
    const end = traffic(board, line, after);
    const changed = weighted(board.busy, (g) => ground(g) * (after[g.side].length - before[g.side].length));
    return [
      ...context,
      length / G.TERRAIN.chainRange,
      source.level / 5,
      +!!map.perch(source.x, source.y),
      distance(point) / 440,
      gap(point, source) / 510,
      gap(point, tip) / 510,
      gap(point, center) / 510,
      Math.abs((tip.x - point.x) * line.dy - (tip.y - point.y) * line.dx) / 405,
      gate(distance),
      gate((g) => gap(g, tip)),
      gate((g) => gap(g, center)),
      min(map.fires, distance, 220),
      min(other, distance, 280),
      min(other, (t) => gap(t, tip), 220),
      min(map.barriers, (w) => gap(M.foot(w.c, w.r), tip), 150),
      weighted(points, chain) / 5,
      chain(center),
      adjacent / 4,
      +seen(line, watch),
      min(route, distance, 120),
      min(route, (p) => gap(p, tip), 150),
      watch ? distance(watch) / 680 : 0,
      watch ? distance(watch.door) / 680 : 0,
      watch ? gap(watch.door, tip) / 680 : 0,
      watch ? min(s.towers, (t) => gap(t, watch), 300) : 0,
      changed / 175,
      ...start,
      ...end,
      ...flight,
      rival,
      +!!(flight[0] && rival > flight[0]),
      +!!watch?.armored,
    ];
  }
  // Offer a small, varied set to the same estimator in training and at
  // play. Start with the usual route solver's favorite. Look separately
  // at each objective. Prefer a new part of the floor to a nearby tile.
  function options(board, usual) {
    const list = [],
      taken = [];
    const { s, map, watch, before, point, busy } = board;
    for (let r = 0; r < G.ROWS; r++)
      for (let c = 0; c < G.COLS; c++) {
        if (s.barrierError(c, r)) continue;
        const line = M.link(map, s.towers, { c, r });
        if (!line) continue;
        const old = usual && usual.c === c && usual.r === r;
        const intercept = seen(line, watch);
        if (!old && !intercept && line.length < 80) continue;
        const center = mix(line.source, line.tip, 0.5);
        const crowd = weighted(
          busy,
          (g) => ground(g) * Math.max(...before[g.side].map((q) => clamp(1 - M.distance(line, q) / 80))),
        );
        const extent = line.length / G.TERRAIN.chainRange;
        const hazard = weighted(busy, (g) => ground(g) * clamp(1 - gap(g, line.tip) / 220));
        const row = { line, intercept, center, crowd, extent, hazard };
        if (old) taken.push(row);
        else list.push(row);
      }
    function add(score, requireWatch = false) {
      let best = -Infinity,
        chosen;
      for (const q of list) {
        if (requireWatch && !q.intercept) continue;
        const apart = Math.min(1, ...taken.map((p) => gap(p.line.tip, q.line.tip) / 125));
        const v = score(q) + apart * 0.42;
        if (v > best) {
          best = v;
          chosen = q;
        }
      }
      if (chosen) {
        taken.push(chosen);
        list.splice(list.indexOf(chosen), 1);
      }
    }
    if (watch) add((q) => q.extent - 0.01 * q.crowd - 0.015 * q.hazard, true);
    add((q) => q.crowd / 80 + q.extent * 0.6);
    if (watch) add((q) => q.crowd / 48 + q.extent * 0.7, true);
    add((q) => q.extent - gap(q.center, point) / 700);
    while (list.length && taken.length < 5) add((q) => q.extent + q.hazard / 50);
    return taken.map((q) => q.line);
  }
  const limit = Math.ceil(G.TERRAIN.barrierHp / G.TERRAIN.chainWear);
  // One observation per wall. The two readings on the table use the
  // same outputs as the Double. No future wall or pack can enter them.
  function read(board, line, infer = predict, paths) {
    const x = features(board, line, paths);
    const out = infer(x);
    const catches = limit * clamp(out[0]),
      stock = clamp(out[3]),
      standing = clamp(out[2]);
    const intercept = !!x[33];
    const guard = 0.4 * clamp(out[6]) + 0.35 * clamp(out[7]) + 0.1 * standing + 0.15 * stock;
    return { ...line.tip, line, catches, stock, standing, intercept, guard };
  }

  function leader(list, score) {
    let pick = null,
      best = -Infinity;
    for (const q of list) {
      const v = score(q);
      if (v > best) {
        pick = q;
        best = v;
      }
    }
    return pick;
  }
  function choose(list, guard = false) {
    return leader(list, (q) => (guard ? (q.intercept ? q.guard : -Infinity) : q.catches));
  }
  // Rank the same five candidates as in the paired study. The knight
  // does not get a free wall or change its shopping budget.
  function advise(s, usual, infer = predict) {
    if (!infer || !s.road || s.phase !== "build" || !usual) return usual;
    const board = world(s);
    const lines = options(board, usual);
    const rows = lines.map((line) => read(board, line, infer));
    const protect = board.watch && !board.covered && choose(rows, true);
    return (protect || choose(rows))?.line.wall || usual;
  }
  function change(board, paths) {
    const turns = [];
    let extra = 0;
    for (const g of board.busy) {
      const n = ground(g);
      if (!n) continue;
      const old = board.before[g.side],
        next = paths[g.side];
      if (old.length === next.length && old.every((p, i) => p.x === next[i].x && p.y === next[i].y)) continue;
      turns.push(g.abbr);
      extra += n * Math.max(0, next.length - old.length);
    }
    return { turns, extra };
  }
  // One cache per time the player enters barricade mode, invalidated
  // by leaving the build or committing any change to the layout.
  function preview(s, infer = predict) {
    if (!infer || !s.road || s.phase !== "build") return null;
    const board = world(s),
      version = s.map.version,
      cache = new Map();
    return (c, r) => {
      if (s.phase !== "build" || s.map !== board.map || s.map.version !== version || s.barrierError(c, r))
        return null;
      const key = r * G.COLS + c;
      if (!cache.has(key)) {
        const line = M.link(s.map, s.towers, { c, r });
        cache.set(key, line ? read(board, line, infer) : null);
      }
      return cache.get(key);
    };
  }
  // The full field is for an explicit request in the build phase.
  // A custom route query cannot insert a real obstacle into the map.
  function scan(s, infer = predict) {
    if (!infer || !s.road || s.phase !== "build" || !s.towers.length) return null;
    const board = world(s),
      { map } = s,
      version = map.version;
    const grid = new Map(),
      rows = [];
    const key = (c, r) => r * G.COLS + c;
    const at = (q) =>
      q.x >= 0 && q.x < G.WORLD.w && q.y >= 0 && q.y < G.WORLD.h
        ? grid.get(key(Math.floor(q.x / G.TILE), Math.floor(q.y / G.TILE)))
        : undefined;
    for (let r = 0; r < G.ROWS; r++)
      for (let c = 0; c < G.COLS; c++) {
        if (s.barrierError(c, r)) continue;
        const line = M.link(map, s.towers, { c, r });
        if (!line) continue;
        const paths = map.approaches(line.wall);
        const row = { ...read(board, line, infer, paths), paths, ...change(board, paths) };
        rows.push(row);
        grid.set(key(c, r), row);
      }
    if (!rows.length) return null;
    const best = [choose(rows), choose(rows, true), leader(rows, (q) => (q.extra > 0 ? q.extra : -Infinity))];
    const goal = +!!(!board.covered && best[1]);
    const first = best[goal];
    let current = first,
      spent = false;
    return {
      live: true,
      chains: true,
      view: s,
      rows,
      at,
      best,
      goal,
      first,
      get current() {
        return current;
      },
      select(q) {
        if (at(q) !== q) return false;
        current = q;
        return true;
      },
      reset() {
        current = first;
      },
      apply() {
        if (spent || s.phase !== "build" || s.map !== map || map.version !== version) return false;
        const { c, r } = current.line.wall;
        if (s.barrierError(c, r) || !s.raise(c, r)) return false;
        return (spent = true);
      },
    };
  }
  return {
    world,
    traffic,
    features,
    options,
    passage,
    read,
    choose,
    advise,
    preview,
    scan,
    limit,
    ready: !!predict,
  };
});
