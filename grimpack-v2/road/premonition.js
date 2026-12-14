/* What the score can hear. Measured AFTER the previous tick, from the
   same light, movement and warnings already on screen. The score is
   never given the controls, pending files, AI orders or the next roll. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../balance.js"),
      require("../ritual.js"),
      require("./nets.js"),
      require("./trained.js"),
    );
  else root.RoadPremonition = build(root.GRIM, root.GrimRitual, root.RoadNets, root.RoadModels);
})(globalThis, function (G, R, Nets, Models) {
  "use strict";
  const clip = (v, l = 0, h = 1) => Math.min(h, Math.max(l, v));
  const proximity = (d, scale) => clip(1 - d / scale);
  const gap = (p, o) => Math.hypot(p.x - o.x, p.y - o.y);
  const visible = (e) => !e.dead && !e.hiddenNow;
  const axis = Array.from({ length: 8 }, (_, j) => [Math.cos((Math.PI * j) / 4), Math.sin((Math.PI * j) / 4)]);

  // Only use present velocities for these short sweeps. A telegraph is
  // available from the instant its lane appears, never before.
  function sweep(dx, dy, vx, vy, r, horizon = 0.65) {
    const t = clip(-(dx * vx + dy * vy) / (vx * vx + vy * vy || 1), 0, horizon);
    const miss = Math.hypot(dx + vx * t, dy + vy * t) - r;
    return proximity(miss, 55) * (1 - (0.54 * t) / horizon);
  }
  function density(s) {
    const p = s.player;
    let near = 0;
    for (const e of s.enemies) if (visible(e)) near += proximity(gap(e, p) - e.r - p.r, 134);
    return Math.min(1, near / 3);
  }
  function features(s) {
    const p = s.player,
      m = s.map,
      land = m.field,
      k = s.knell;
    let speed = Math.hypot(p.vx, p.vy),
      length = speed || 1,
      forwardX = p.vx / length,
      forwardY = p.vy / length;
    const ring = gap(p, m.circle);
    const radius = p.r;
    let exits = 0,
      clear = 0;
    for (const [x, y] of axis) {
      if (!m.open(p.x + 48 * x, p.y + 48 * y, radius, true)) continue;
      exits++;
      if (m.open(p.x + 105 * x, p.y + 105 * y, radius, true)) clear++;
    }
    let count = 0,
      nearest = 244,
      mass = 0,
      pressing = 0,
      threat = 0,
      side = 0,
      front = 0,
      vx = 0,
      vy = 0,
      casting = 0,
      rush = 0,
      brute = 0,
      elite = 0,
      ethereal = 0;
    for (const e of s.enemies) {
      if (!visible(e)) continue;
      count++;
      const x = e.x - p.x,
        y = e.y - p.y,
        d = Math.hypot(x, y) || 1;
      if (d > 440) continue;
      const edge = d - e.r - radius;
      const ghost = e.type === "wraith" || e.type === "thief";
      const wall = ghost ? 1 : m.blocked(e.x, e.y, p.x, p.y, true) ? 0.24 : 1;
      const weight = proximity(edge, 225) * wall;
      const cut = sweep(x, y, e.vx - p.vx, e.vy - p.vy, e.r + radius) * wall;
      const ahead = (x * forwardX + y * forwardY) / d;
      mass += weight;
      threat += cut;
      front += Math.max(0, ahead) * weight;
      side += weight * (1 - Math.abs(ahead));
      vx += (weight * x) / d;
      vy += (weight * y) / d;
      pressing += weight * clip(-(x * e.vx + y * e.vy) / d / 141, -1, 1);
      nearest = Math.min(nearest, edge);
      if (e.windT > 0 || e.chargeT > 0)
        rush = Math.max(rush, sweep(x, y, Math.cos(e.lane) * 374, Math.sin(e.lane) * 374, radius + e.r));
      if (e.aimAngle != null || e.volley || e.slamT > 0) casting++;
      if (e.type === "brute" || e.boss) brute += weight;
      if (e.elite) elite += weight;
      if (ghost) ethereal += weight;
    }
    let crossing = 0,
      shot = 0,
      imminent = 0,
      bolts = 0;
    for (const b of s.ebolts) {
      if (gap(b, p) > 435) continue;
      const x = b.x - p.x,
        y = b.y - p.y;
      const risk = sweep(x, y, b.vx - p.vx, b.vy - p.vy, b.r + radius);
      const stay = sweep(x, y, b.vx, b.vy, b.r + radius);
      crossing += risk;
      bolts += stay;
      shot = Math.max(shot, risk);
      imminent += proximity(Math.hypot(x, y), 122);
    }
    let blast = 0,
      lane = 0,
      ember = 0;
    for (const b of s.blasts) blast = Math.max(blast, proximity(gap(p, b) - b.r, 72) * clip(1.3 - b.t));
    for (const h of s.hands)
      lane = Math.max(
        lane,
        proximity(R.distanceToReach(h, p) - h.width, 70) * clip(1.25 - (h.tick - s.tick) / 103),
      );
    if (land.kind === "vent")
      for (const [i, b] of land.marks.entries()) {
        const t = land.remaining(s.tick, i);
        if (t <= 60) ember = Math.max(ember, proximity(gap(b, p) - land.radius, 70) * clip(1.25 - t / 64));
      }
    const peal = R.sheltered(s) ? 0 : clip(1.23 - R.arrival(s) / 1.5);
    const danger = s.thief && visible(s.thief) ? s.thief : null;
    let friendly = 0;
    for (const t of s.towers) if (!t.bound) friendly += proximity(gap(p, t), 240);
    return [
      s.wave / 10,
      +!!s.diff.vengeance,
      clip(p.hp / p.maxHp),
      clip(p.invuln * 1.7),
      +!!p.dashT,
      clip(p.dashCd / 2.4),
      +!!(p.shieldMax && p.shieldCd <= 0),
      k.charge / G.KNELL.cost,
      +!!k.left,
      clip(speed / 265),
      proximity(ring, 250),
      +m.fog(p.x, p.y),
      exits / 8,
      clear / 8,
      +m.open(p.x + forwardX * 70, p.y + forwardY * 70, radius, true),
      clip(count / 34),
      proximity(nearest, 244),
      density(s),
      clip(mass / 6),
      clip(pressing / 3, -1, 1),
      clip(threat / 3),
      clip(front / 3),
      clip(side / 3),
      clip(1 - Math.hypot(vx, vy) / (mass || 1)) * clip(mass / 2),
      clip(casting / 4),
      rush,
      clip(brute / 2),
      clip(elite / 3),
      clip(ethereal / 3),
      clip(crossing / 2),
      clip(bolts / 2),
      shot,
      clip(imminent / 2),
      blast,
      lane,
      ember,
      peal,
      +!!s.boss,
      +(s.boss?.enraged || false),
      +!!danger,
      +!!danger?.stealAt,
      clip(friendly / 3),
      clip(s.bolts.length / 12),
      clip(s.cords.length / 2),
    ];
  }
  // One shared reading for music and light. A music cursor may be ahead
  // of the video clock. It can still only hear the last completed tick.
  // Keep the envelope outside simulation state and saves.
  const interval = 9;
  const quiet = Object.freeze({ pressure: 0, swell: 0, contact: 0, event: 0 });
  let forward;
  const trained = (x) => (forward ||= Nets.routed(Models.pulse))(x);
  function listenWith(infer) {
    const cache = new WeakMap();
    return (s) => {
      if (!s || s.phase !== "wave") {
        if (s) cache.delete(s);
        return quiet;
      }
      const last = cache.get(s);
      if (last && s.wave === last.wave && s.tick >= last.tick && s.tick - last.tick < interval) return last;
      const here = R.pressure({ ...s, enemies: s.enemies.filter(visible) });
      const [half, second, react, mass] = infer(features(s));
      const contact = clip(half);
      const event = clip(
        0.52 * contact +
          0.3 * Math.max(contact, clip(second)) +
          0.5 * Math.max(contact, clip(react)) +
          0.44 * clip(mass),
      );
      // Preserve the pulse of an injured knight in an empty room.
      const pressure = Math.max(0.74 * here, 0.4 * here + 0.6 * event);
      const cue = Object.freeze({
        wave: s.wave,
        tick: s.tick,
        event,
        pressure,
        contact,
        swell: clip((event - 0.46) * 1.96),
      });
      cache.set(s, cue);
      return cue;
    };
  }
  return { features, density, interval, listenWith, listen: listenWith(trained) };
});
