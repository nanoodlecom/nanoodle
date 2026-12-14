/* The Double's last glance at a possible landing. Project only the
   things on screen. A move, a dash and a toll obey the same rules as
   the knight. The collector and the spectator use this one view. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("./nets.js"), require("./trained.js"), require("../ritual.js"));
  else root.RoadFootwork = build(root.RoadNets, root.RoadModels, root.GrimRitual);
})(globalThis, function (Nets, models, R) {
  "use strict";
  const { hypot, min, max } = Math;
  const clip = (x) => min(1, max(0, x));
  const close = (d, r) => clip(1 - d / r);
  const gap = (a, b) => hypot(a.x - b.x, a.y - b.y);

  function features(view, c) {
    const { s, scene, period, defend, threats } = view;
    const { input, dest: q, travel, danger, blocked, coverTime } = c;
    const { enemies, shots, blasts } = scene;
    const p = s.player;
    const vx = (q.x - p.x) / period,
      vy = (q.y - p.y) / period;
    // How close do feet and bolts pass? Include cover and wind-ups.
    // Keep the predicted clearance at the end, even if the closest
    // approach happened during a dash.
    function passage(bodies, missile) {
      let first = 0,
        late = 0,
        arrive = 0,
        overlap = 0,
        exposed = 0,
        after = 0,
        pursuit = 0,
        ahead = 0,
        rush = 0;
      for (const e of bodies) {
        const delay = missile ? 0 : max(0, e.wind || 0);
        const radius = (e.r || 5) + p.r;
        const dx = e.x - p.x,
          dy = e.y - p.y;
        const ux = e.vx - vx,
          uy = e.vy - vy;
        const a = dx - e.vx * delay,
          b = dy - e.vy * delay;
        const t = min(period, max(delay, -(a * ux + b * uy) / (ux * ux + uy * uy || 1)));
        const x = e.x - q.x + e.vx * max(0, period - delay);
        const y = e.y - q.y + e.vy * max(0, period - delay);
        const start = hypot(dx, dy) - radius;
        const finish = hypot(x, y) - radius;
        const sweep = hypot(a + t * ux, b + t * uy) - radius;
        const end = min(0.34, max(0, -(x * e.vx + y * e.vy) / (e.vx * e.vx + e.vy * e.vy || 1)));
        const approach = hypot(x + e.vx * end, y + e.vy * end) - radius;
        const z = close(sweep + 9, 68);
        first = max(first, close(start, 125));
        late = max(late, close(finish, 140));
        arrive += close(finish, 106);
        overlap = max(overlap, z);
        if (t >= coverTime && (missile || !e.hit || e.boss)) exposed = max(exposed, z);
        if (period + end >= coverTime) after = max(after, close(approach + 6, 60));
        pursuit = max(pursuit, clip((finish - approach) / 80));
        ahead += close(approach, 80);
        if (!missile && (delay > 0 || hypot(e.vx, e.vy) > 235)) rush = max(rush, z);
      }
      return [first, late, clip(arrive / 4), overlap, exposed, after, pursuit, clip(ahead / 4), rush];
    }
    const blast = (u, to) => {
      let threat = 0;
      for (const b of blasts) if (b.t >= coverTime && b.t < to) threat = max(threat, close(gap(b, u) - b.r, 50));
      for (const h of threats)
        if (h.time >= coverTime && h.time < to) threat = max(threat, close(R.distanceToReach(h, u) - h.width, 32));
      const eta = R.arrival(s, u);
      if (eta >= coverTime && eta < to && !R.sheltered(s, u)) threat = 1;
      return threat;
    };
    const exits = (pts) => {
      let open = 0;
      for (const [x, y] of pts) open += +s.map.open(q.x + x * 42, q.y + y * 42, p.r, true);
      return open / 4;
    };
    return [
      +!!s.diff.vengeance,
      s.wave / 10,
      clip(p.hp / p.maxHp),
      clip(p.dashCd / 1.75),
      clip(p.invuln / 0.55),
      clip(p.speed / 264),
      +!!defend,
      +!!s.thief,
      +!!s.boss,
      +!!s.cords.length,
      +!!scene.urgent,
      clip(scene.near / 7),
      clip(shots.length / 12),
      close(scene.closest, 192),
      +!!input.dash,
      +!!input.knell,
      +blocked,
      travel / 145,
      clip(coverTime / 0.4),
      clip(period / 0.32),
      clip(danger / 22),
      clip(danger / 4),
      close(gap(s.map.circle, q), 388),
      +s.map.fog(q.x, q.y),
      exits([
        [0, 1],
        [1, 0],
        [0, -1],
        [-1, 0],
      ]),
      blast(p, period + 0.07),
      blast(q, period + 0.07),
      blast(q, 0.57),
      ...passage(enemies, false),
      ...passage(shots, true).slice(0, -1),
    ];
  }

  const network = models.footwork && Nets.routed(models.footwork);
  // Compare only legal moves already close on safety and purpose.
  // A safe sidestep must not drag the knight away from a vital rescue.
  function select(view, infer = network, weight = 16) {
    const { choices, winner, scene, s, defend } = view;
    if (
      !infer ||
      !weight ||
      (!scene.enemies.length && !scene.shots.length && !scene.blasts.length && !scene.urgent)
    )
      return winner;
    const shortlist = choices.slice().sort((a, b) => b.value - a.value);
    const champion = shortlist[0];
    const cap = defend ? 1.45 : 2.4;
    if (!shortlist[1] || shortlist[1].value < champion.value - cap) return winner;
    const caution = 0.88 + 0.36 * (1 - clip(s.player.hp / s.player.maxHp));
    let best = -Infinity,
      step = winner;
    for (const c of shortlist.slice(0, 5)) {
      if (c.value < champion.value - cap) break;
      const [early, contact, late, harm, crowd] = infer(features(view, c));
      const risk =
        0.22 * clip(early) + 0.36 * clip(contact) + 0.16 * clip(late) + 0.21 * clip(harm) + 0.05 * clip(crowd);
      const value = c.value - weight * caution * risk;
      if (value > best) {
        best = value;
        step = c.input;
      }
    }
    return step;
  }
  return { features, select, ready: !!network };
});
