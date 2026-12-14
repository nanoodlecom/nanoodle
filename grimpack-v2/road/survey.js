/* A placement game played on a candidate floor before the road is offered.
   The attacker selects a gate. The defender places one common Bone Spire
   watching the opening approach. Payoff is exposure along that route.
   This is a diagnostic for level design, never a substitute for combat. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build(require("../balance.js"));
  else root.RoadSurvey = build(root.GRIM);
})(globalThis, function (G) {
  "use strict";
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const length = (path) => {
    let n = 0;
    for (let i = 1; i < path.length; i++) n += gap(path[i - 1], path[i]);
    return n;
  };
  // Best replies to cumulative play give a bracket on the minimax
  // value, even if stopped early. The bounds expose a loose solve.
  function contest(matrix, turns = 64) {
    const m = matrix.length,
      n = matrix[0].length;
    const tower = new Float64Array(m),
      attacker = new Float64Array(n);
    const tPay = new Float64Array(m),
      aPay = new Float64Array(n);
    let i = 0,
      j = 0;
    for (let k = 0; k < turns; k++) {
      for (let y = 0; y < m; y++) tPay[y] += matrix[y][j];
      for (let y = 0; y < m; y++) if (tPay[y] > tPay[i]) i = y;
      attacker[j]++;
      for (let x = 0; x < n; x++) aPay[x] += matrix[i][x];
      for (let x = 0; x < n; x++) if (aPay[x] < aPay[j]) j = x;
      tower[i]++;
    }
    const lower = Math.min(...aPay) / turns,
      upper = Math.max(...tPay) / turns;
    return {
      lower,
      upper,
      value: (lower + upper) / 2,
      support: Array.from(tower, (x) => x / turns),
      pressure: Array.from(attacker, (x) => x / turns),
    };
  }
  const positions = Array.from({ length: 10 }, (_, i) => [
    Math.cos((i * Math.PI) / 5),
    Math.sin((i * Math.PI) / 5),
  ]);
  function table(map) {
    const center = map.circle || G.WORLD.circle;
    const sites = map.seats.map((p) => ({ ...p, high: true }));
    const start = { x: center.x, y: center.y + 62 };
    for (const [x, y] of positions) {
      const p = { x: Math.round(center.x + x * 98), y: Math.round(center.y + y * 98) };
      if (map.open(p.x, p.y, 20) && gap(start, p) >= 38 && !map.fog(p.x, p.y) && !map.entrance(p.x, p.y))
        sites.push(p);
    }
    const paths = map.approaches();
    const lanes = paths.map((path) => {
      const sections = [];
      let sum = 0;
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i],
          n = Math.ceil(gap(a, b) / 21);
        for (let k = 0; k < n; k++) {
          const f = (k + 0.5) / n;
          const p = { x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y) };
          p.w = (gap(a, b) / n) * (gap(p, center) < center.r ? 0.43 : 1);
          sections.push(p);
          sum += p.w;
        }
      }
      return { sections, sum };
    });
    const matrix = sites.map((site) =>
      lanes.map(({ sections, sum }) => {
        const range = G.TOWERS.spire.range * (site.high ? G.TERRAIN.perchRange : 1);
        let seen = 0;
        for (const p of sections)
          if (gap(p, site) <= range && (site.high || !map.blocked(site.x, site.y, p.x, p.y))) seen += p.w;
        return (seen / Math.max(1, sum)) * (site.high ? 1 : G.WORLD.consecration);
      }),
    );
    return { sites, matrix };
  }
  function read(map, turns = 48) {
    const { matrix } = table(map),
      paths = map.approaches();
    const best = map.gates.map((_, j) => Math.max(...matrix.map((row) => row[j])));
    const winners = best.map((v, j) => matrix.findIndex((a) => a[j] === v));
    const fixed = Math.max(...matrix.map(mean));
    const core = Math.max(0, ...matrix.slice(4).map(mean));
    const high = Math.max(...matrix.slice(0, 4).map(mean));
    const { value, lower, upper, pressure, support } = contest(matrix, turns);
    const center = map.circle;
    const lengths = paths.map(length);
    const bends = lengths.map((d, i) => d / gap(map.gates[i], center));
    const walks = map.fires.map((b) => length([center, ...map.route(center, b)]));
    let dead = 0,
      walls = 0,
      jams = 0;
    for (let r = 1; r < G.ROWS - 1; r++)
      for (let c = 1; c < G.COLS - 1; c++) {
        if (map.solid(c, r)) {
          walls++;
          continue;
        }
        const x = +map.solid(c - 1, r) + map.solid(c + 1, r),
          y = +map.solid(c, r - 1) + map.solid(c, r + 1);
        if (x + y >= 3) dead++;
        else if (x === 2 || y === 2) jams++;
      }
    const detour = Math.max(...bends),
      longest = Math.max(...lengths);
    const mobile = mean(best),
      gain = mobile - fixed;
    const choices = new Set(winners).size;
    const longWalk = Math.max(...walks);
    const worst = Math.min(...best);
    const pressurePeak = Math.max(...pressure);
    const focus = Math.max(...support);
    // Reward distinct solutions, a credible counter to every lane, room
    // to escape and a reason to compare the perch against the inner ring.
    const merit =
      2.1 * gain +
      0.22 * choices +
      1.25 * worst +
      0.4 * value -
      0.28 * focus -
      0.24 * pressurePeak +
      0.19 * bends.filter((b) => b > 1.1 && b < 1.85).length -
      0.86 * Math.abs(core - high) -
      0.76 * Math.max(0, detour - 1.79) -
      0.005 * Math.max(0, longest - 690) -
      0.004 * Math.max(0, longWalk - 615) -
      0.045 * dead -
      0.018 * Math.max(0, jams - 14) -
      0.034 * Math.abs(walls - 72) -
      0.017 * (map.cuts || 0);
    return {
      merit,
      gain,
      mobile,
      fixed,
      core,
      high,
      worst,
      choices,
      focus,
      value,
      lower,
      upper,
      pressure,
      pressurePeak,
      longWalk,
      walks,
      dead,
      jams,
      walls,
      longest,
      lengths,
      bends,
      detour,
    };
  }
  return { contest, table, read };
});
