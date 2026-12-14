/* What a tower can see at release. The offline observer uses exactly this
   view. No peeking at queued spawns, future inputs or the physics engine. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build(require("../balance.js"));
  else root.RoadSight = build(root.GRIM);
})(globalThis, function (G) {
  "use strict";
  const clip = (x, limit = 1) => Math.max(-limit, Math.min(limit, x));
  const norm = Math.hypot;
  const visible = (e) => !e.dead && !e.hiddenNow;
  const time = (t) => Math.max(0.04, Math.min(0.72, t));
  const speed = 150;

  // Work in a frame along the target's motion. If it is standing still,
  // look from it towards the knight. In both cases y is its right side.
  function stride(s, e, horizon) {
    const p = s.player,
      dx = p.x - e.x,
      dy = p.y - e.y;
    let ax = e.vx,
      ay = e.vy;
    if (norm(ax, ay) < 9) {
      ax = e.steerX;
      ay = e.steerY;
    }
    if (norm(ax, ay) < 9) {
      ax = dx;
      ay = dy;
    }
    const l = norm(ax, ay);
    const u = l ? ax / l : 1,
      v = l ? ay / l : 0;
    const a = (x, y) => u * x + v * y,
      b = (x, y) => u * y - v * x;
    const d = norm(dx, dy) || 1,
      t = time(horizon);
    const ghost = e.type === "thief" || e.type === "wraith";
    const clear = (f, r) => ghost || s.map.open(e.x + u * f - v * r, e.y + v * f + u * r, Math.min(18, e.r));
    const wind = e.windT > 0 || e.chargeT > 0;
    const features = [
      t / 0.72,
      clip(a(e.vx, e.vy) / speed, 3),
      clip(b(e.vx, e.vy) / speed, 2),
      clip(a(e.steerX, e.steerY) / speed, 3),
      clip(b(e.steerX, e.steerY) / speed, 3),
      e.speed / speed,
      clip(e.slowF),
      clip(e.staggerT * 3),
      clip((e.chargeT - e.windT) * 3),
      wind ? a(Math.cos(e.lane), Math.sin(e.lane)) : 0,
      wind ? b(Math.cos(e.lane), Math.sin(e.lane)) : 0,
      +(e.type === "cultist"),
      +(e.type === "brute"),
      +!!e.boss,
      +ghost,
      +!!e.stealAt,
      clip(a(dx, dy) / d),
      clip(b(dx, dy) / d),
      clip(d / 240),
      clip(a(p.vx, p.vy) / 230),
      clip(b(p.vx, p.vy) / 230),
      +clear(29, 0),
      +clear(64, 0),
      +clear(32, -33),
      +clear(32, 33),
      +(!!e.volley || e.slamT > 0 || e.aimAngle != null),
      +!!e.route,
      +(e.type === "thief"),
    ];
    return { features, u, v, t };
  }
  function offset(frame, out) {
    const { u, v, t } = frame;
    return { x: (u * out[0] - v * out[1]) * t * speed, y: (v * out[0] + u * out[1]) * t * speed };
  }
  function velocity(frame, x, y) {
    const { u, v, t } = frame;
    return [(u * x + v * y) / (speed * t), (u * y - v * x) / (speed * t)];
  }

  // A short, cheap spatial summary for each candidate. Count only visible
  // foes. The aggregate doesn't tell the model what is behind a fog bank.
  function opportunity(s, e, from, horizon) {
    const t = time(horizon),
      dx = e.x - from.x,
      dy = e.y - from.y,
      d = norm(dx, dy) || 1;
    const ax = dx / d,
      ay = dy / d;
    let near = 0,
      wide = 0,
      line = 0,
      closing = 0,
      committed = 0,
      booked = 0;
    for (const o of s.enemies)
      if (o !== e && visible(o)) {
        const x = o.x - e.x,
          y = o.y - e.y;
        const dist = norm(x, y);
        if (dist < 76) near++;
        if (dist < 125) {
          wide++;
          if (norm(x + (o.vx - e.vx) * t, y + (o.vy - e.vy) * t) < 76) closing++;
        }
        const along = ax * x + ay * y;
        if (along > -d && along < 240 && Math.abs(ax * y - ay * x) < o.r + 7) line++;
      }
    for (const b of s.bolts)
      if (!b.dead && b.target === e && !b.hits.has(e)) {
        const x = e.x - b.x,
          y = e.y - b.y;
        if (x * b.vx + y * b.vy > 0 && norm(x, y) < b.stats.boltSpeed * (t + 0.045)) {
          booked++;
          committed += b.stats.dmg || 0;
        }
      }
    const p = s.player,
      x = p.x - e.x,
      y = p.y - e.y,
      dist = norm(x, y) || 1;
    const features = [
      t / 0.72,
      clip(d / 540),
      clip(near / 5),
      clip(wide / 8),
      clip(line / 5),
      clip(closing / 5),
      clip(dist / 320),
      clip(((e.vx - p.vx) * x + (e.vy - p.vy) * y) / (dist * 270)),
      clip(e.hp / e.maxHp),
      clip(e.hp / (36 + s.wave * 8), 2),
      clip(committed / Math.max(1, e.hp), 2),
      clip(booked / 3),
      clip((e.burnT * e.burnDps) / (e.hp || 1)),
      clip(e.staggerT * 3),
      clip(e.slowF),
      clip(e.markT),
      clip(e.hitCd * 3),
      clip(e.fireT),
      +(e.windT > 0 || e.chargeT > 0 || !!e.volley),
      +!!e.elite,
      +!!e.boss,
      +(e.type === "thief"),
      +(e.type === "cultist"),
      +(e.type === "wraith"),
      +(e.type === "brute"),
      +(e.type === "plague"),
      clip((e.vx * ax + e.vy * ay) / 160),
      clip(Math.abs(e.vy * ax - e.vx * ay) / 160),
      clip(s.towers.length / 6),
      clip(s.wave / 10),
      +s.map.blocked(p.x, p.y, e.x, e.y),
    ];
    return { features, committed };
  }
  return { speed, visible, stride, offset, velocity, opportunity };
});
