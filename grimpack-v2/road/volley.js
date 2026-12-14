/* Decisions by the knight's company. Read the same opponents the player
   can see. Human aim always owns target selection. A turn spends part of
   a projectile's small correction budget. Enemy warnings stay locked. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("./nets.js"), require("./trained.js"), require("./sight.js"));
  else root.RoadVolley = build(root.RoadNets, root.RoadModels, root.RoadSight);
})(globalThis, function (Nets, models, Sight) {
  "use strict";
  const resolve = Nets.routed(models.opportunity),
    predict = Nets.routed(models.stride);
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const unit = (x) => clamp(x, 0, 1);
  function create(s, settings = {}) {
    const read = settings.towers !== false;
    const lead = settings.bolts !== false;
    let stats;
    const p = s.player;
    function begin() {
      stats = {
        assessments: 0,
        swaps: 0,
        saved: 0,
        leads: 0,
        turns: 0,
        launches: 0,
        landed: 0,
        hits: 0,
        by: {},
        bells: 0,
        echoes: 0,
        reads: 0,
        cords: 0,
        cut: 0,
        earlyCuts: 0,
        bound: 0,
        silentTicks: 0,
        targets: [],
      };
      return stats;
    }
    function see(from, e, t) {
      const info = Sight.opportunity(s, e, from, t);
      stats.assessments++;
      const [life, harm, crowd, line] = resolve(info.features);
      return {
        life: unit(life),
        risk: unit(harm),
        crowd: clamp(crowd * 3, 0, 5),
        line: clamp(line * 2, 0, 4),
        paid: info.committed,
      };
    }
    // Different towers bid for different opportunities. Shot reservations
    // matter more to the slow Gallows than to a piercing Bone Spire.
    function select(from, range, kind, live) {
      if (!read || (s.aim && from === p) || !live.boltSpeed) return;
      const knight = from === p,
        candidates = [];
      let nearest = null,
        near = Infinity;
      for (const e of s.enemies) {
        if (!Sight.visible(e)) continue;
        const d = gap(e, from);
        if (d > range || (!live.high && s.map.blocked(from.x, from.y, e.x, e.y))) continue;
        if (d < near) {
          nearest = e;
          near = d;
        }
        candidates.push({ e, d });
      }
      if (candidates.length < 2) return nearest;
      let high = -Infinity,
        selected = null,
        booked = false;
      for (const { e, d } of candidates) {
        const { life, risk, crowd, line, paid } = see(from, e, d / live.boltSpeed);
        const taken = paid >= e.hp + (e.armor ? e.hp : 0);
        if (taken && e === nearest) booked = true;
        const urgent = e === s.thief && (!knight || d < 285);
        const close = 1 - d / range;
        let v = life * 1.15 + (e.elite ? 0.14 : 0) + risk * (knight ? 1.8 : 0.85) + close * (knight ? 2.6 : 0.73);
        if (kind === "pyre") v += crowd * 1.19 + life * 0.2;
        else if (kind === "frost") v += crowd * 0.7 + (0.5 - e.slowF) * 0.83 + (e.windT > 0 ? 0.84 : 0);
        else if (kind === "spire")
          v += Math.min(line, (live.pierce || 0) + 0.55) * 0.76 + (live.trait ? 0.2 * crowd : 0);
        else if (kind === "gallows")
          v += 1.15 * Math.log(1 + Math.max(0, e.hp - paid) / live.dmg) - (e.markT > 1 ? 1.22 : 0);
        else if (knight) v += Math.min(line, p.pierce) * 0.45 + (d < 75 ? 0.98 : 0);
        if (taken) v -= kind === "pyre" || kind === "spire" ? 0.42 : 1.56;
        if (urgent) v += e.stealAt ? 14 : 9;
        if (v > high) {
          high = v;
          selected = e;
        }
      }
      if (selected !== nearest) {
        stats.swaps++;
        if (booked) stats.saved++;
      }
      return selected;
    }
    function aim(e, seconds) {
      const frame = Sight.stride(s, e, seconds);
      const shift = Sight.offset(frame, predict(frame.features));
      const len = Math.hypot(shift.x, shift.y);
      const ratio = Math.min(1, (410 * frame.t) / (len || 1));
      return { x: clamp(e.x + shift.x * ratio, 1, 959), y: clamp(e.y + shift.y * ratio, 1, 639) };
    }
    function intercept(from, e, type, live, t) {
      if (!lead || type === "return" || type === "gallows") return null;
      const point = aim(e, t);
      if (type === "pyre") {
        // Pull the landing point toward the moving group, without losing
        // the selected foe. A launched shell still commits to this patch.
        let mass = e === s.thief ? 7 : 2,
          x = 0,
          y = 0;
        for (const o of s.enemies)
          if (o !== e && Sight.visible(o) && gap(e, o) < 128) {
            const future = aim(o, t);
            const w = unit(1 - gap(future, point) / 115);
            mass += w;
            x += (future.x - point.x) * w;
            y += (future.y - point.y) * w;
          }
        point.x += x / mass;
        point.y += y / mass;
      }
      stats.leads++;
      if (!live.high && s.map.blocked(from.x, from.y, point.x, point.y)) return null;
      return point;
    }
    function launch(b, spread) {
      stats.launches++;
      (stats.by[b.type] ||= { fired: 0, landed: 0, hits: 0 }).fired++;
      if (!lead || spread || ["gallows", "pyre", "return"].includes(b.type)) return;
      // At most five degrees for a main bolt. Side bolts retain their fan.
      b.steer = 0.087;
      b.nextRead = s.tick + 5;
    }
    function hit(b) {
      const row = stats.by[b.type];
      if (!b.counted) {
        b.counted = true;
        stats.landed++;
        row.landed++;
      }
      stats.hits++;
      row.hits++;
    }
    function steer(b) {
      if (!b.steer || s.tick < b.nextRead) return;
      const e = b.target,
        d = gap(e, b);
      b.nextRead += 5;
      if (
        b.hits.size ||
        !Sight.visible(e) ||
        d < 37 ||
        b.age > 0.7 ||
        (!b.stats.high && s.map.blocked(b.x, b.y, e.x, e.y))
      ) {
        b.steer = 0;
        return;
      }
      const speed = b.stats.boltSpeed;
      const mark = aim(e, d / speed),
        x = mark.x - b.x,
        y = mark.y - b.y;
      const dot = x * b.vx + y * b.vy;
      if (dot <= 0 || (!b.stats.high && s.map.blocked(b.x, b.y, mark.x, mark.y))) return;
      const remaining = Math.min(0.046, b.steer);
      const turn = clamp(Math.atan2(y * b.vx - x * b.vy, dot), -remaining, remaining);
      if (Math.abs(turn) < 0.006) return;
      b.steer -= Math.abs(turn);
      const a = Math.atan2(b.vy, b.vx) + turn;
      b.vx = Math.cos(a) * speed;
      b.vy = Math.sin(a) * speed;
      stats.turns++;
    }
    function wait(t, near, live) {
      if (
        !read ||
        near.length !== 1 ||
        near[0] === s.thief ||
        near[0].boss ||
        gap(near[0], p) < 130 ||
        t.cd < -0.116
      )
        return false;
      for (const o of s.enemies) {
        if (o === near[0] || !Sight.visible(o) || gap(t, o) > live.range + 37) continue;
        if (gap(t, aim(o, 0.11)) < live.range && gap(t, aim(near[0], 0.11)) < live.range) {
          stats.bells++;
          return true;
        }
      }
      return false;
    }
    return { begin, select, intercept, launch, hit, steer, wait, read, lead };
  }
  return { create };
});
