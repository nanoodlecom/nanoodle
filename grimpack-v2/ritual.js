/* The knight's bell and the hands in the walls. Both follow combat ticks.
   A button press always acts immediately. The answering strikes use the
   same meter as the score, and work exactly the same with sound off. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build(require("./balance.js"));
  else root.GrimRitual = build(root.GRIM);
})(globalThis, function (G) {
  "use strict";
  const { BEAT, WORLD, KNELL } = G;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const nextBeat = (tick, minimum = 0, grid = BEAT) => Math.ceil((tick + minimum) / grid) * grid;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

  // Capsule shared by the painted lane, the counter and the actual hit.
  function distanceToReach(hand, p) {
    const x = p.x - hand.x, y = p.y - hand.y;
    const d = clamp(x * hand.dx + y * hand.dy, 0, hand.length);
    return Math.hypot(x - d * hand.dx, y - d * hand.dy);
  }
  function canToll(s) {
    return s.phase === "wave" && s.knell.charge === KNELL.cost && !s.knell.left &&
      !!(s.hands.length || s.enemies.length || s.ebolts.length || s.blasts.length);
  }
  // Signed seconds until the expanding edge reaches a spot. The origin
  // stays put while the caster advances. Cover is sampled at impact.
  function arrival(s, spot = s.player) {
    const wave = s.peal;
    return wave && !wave.passed ? (dist(wave, spot) - wave.radius) / wave.speed : Infinity;
  }
  function sheltered(s, spot = s.player) {
    const wave = s.peal;
    return !!wave && s.map.blocked(wave.x, wave.y, spot.x, spot.y, true);
  }

  function create(s, { hurt, takeHit, shove, cue, floating, shake }) {
    const p = s.player;
    const k = s.knell = { charge: KNELL.first, left: 0, next: 0 };
    s.hands = [];
    let plan = [], cursor = 0, counterId = -1;

    function clear() {
      k.left = k.next = 0;
      s.peal = null;
      s.hands = []; plan = []; cursor = 0;
    }
    function begin() {
      clear();
      k.charge = Math.max(k.charge, KNELL.dawn);
      const rand = G.rng(s.seed ^ (s.wave * 0x61da));
      const length = BEAT * (s.wave === 1 ? 4 : s.wave < 6 ? 3 : 2.5);
      let edge = Math.floor(rand() * 4);
      for (const sec of G.REACH[s.wave - 1]) {
        const tick = sec * BEAT * 2;
        const entry = { start: tick - length, tick, edge, offset: 0.12 + rand() * 0.76 };
        plan.push(entry);
        // A pair locks simultaneously but strikes one beat apart.
        if (s.wave >= 7 && sec === (s.wave === 7 ? 16 : s.wave === 8 ? 22 : s.wave === 9 ? 28 : 16)) {
          plan.push({ start: entry.start, tick: tick + BEAT, edge: (edge + 1) % 4, offset: 1 - entry.offset, second: true });
        }
        edge = (edge + 1 + Math.floor(rand() * 3)) % 4;
      }
    }
    function charge(amount) {
      if (k.charge >= KNELL.cost) return;
      k.charge = Math.min(KNELL.cost, k.charge + amount);
      if (k.charge === KNELL.cost) {
        cue("ready", p);
        floating(p, "KNELL READY", "#ffdc83", 59);
      }
    }
    function counter(spot, kind) {
      if (!p.dashT || counterId === p.dashId) return;
      counterId = p.dashId;
      s.stats.counters++;
      charge(KNELL.counter);
      p.dashCd = Math.max(0, p.dashCd - 0.5);
      cue("counter", spot, { kind, dx: p.dashDx, dy: p.dashDy });
      floating(p, "COUNTER", "#9afff1", 38);
      shake(3);
    }

    function funeralWave(boss) {
      const last = boss.type === "vesper";
      const due = nextBeat(s.tick, last ? 69 : 87);
      const speed = last ? 375 : 312;
      s.peal = { x: boss.x, y: boss.y, start: s.tick, due, speed,
        radius: (s.tick - due) * speed / 60, damage: last ? 23 : 18, passed: false };
      cue("undertone", s.peal, { delay: (due - s.tick) / 60 });
    }
    function pulse() {
      const wave = s.peal;
      wave.radius = (s.tick - wave.due) * wave.speed / 60;
      if (s.tick === wave.due) {
        cue("funeral", wave);
        shake(4);
      }
      if (!wave.passed && arrival(s) <= 0) {
        wave.passed = true;
        if (sheltered(s)) {
          s.stats.shelters++;
          cue("shelter", p);
          floating(p, "SHELTER", "#aadff9", 44);
        } else if (p.dashT > 0) counter(p, "wave");
        else takeHit(wave.damage * s.diff.dmg, "Funeral wave", null, wave);
      }
      if (wave.radius > 1200) s.peal = null;
    }

    function reach(entry) {
      const { edge, offset, tick } = entry;
      const w = WORLD.w, h = WORLD.h;
      // The arm enters from outside the arena and swings past the lock.
      const x = edge === 1 ? w + 24 : edge === 3 ? -24 : offset * w;
      const y = edge === 0 ? -24 : edge === 2 ? h + 24 : offset * h;
      // The first arm locks on the knight. The second can cut off a
      // predicted exit, but both lines freeze at the same warning tick.
      const target = (entry.second && s.hunt?.grasp((tick - s.tick) / 60)) || p;
      const d = Math.hypot(target.x - x, target.y - y);
      const dx = (target.x - x) / d, dy = (target.y - y) / d;
      const length = d + 114;
      const hand = { x, y, dx, dy, length, start: s.tick, tick, width: s.wave < 6 ? 32 : 38 };
      s.hands.push(hand);
      cue("reach", hand, { ticks: tick - s.tick, edge });
    }
    function strike(hand, severed) {
      const spot = { x: hand.x + hand.dx * hand.length, y: hand.y + hand.dy * hand.length };
      cue(severed ? "sever" : "claw", spot, { hand });
      shake(severed ? 4 : 3);
      if (severed) s.stats.severs++;
      else if (distanceToReach(hand, p) < hand.width + p.r * 0.45) {
        takeHit((9 + 0.85 * s.wave) * s.diff.dmg, "The Grasp", null, hand);
      }
      // The choir takes its own. You can bait it through a crowd.
      for (const e of s.enemies) {
        if (e.dead || e.boss || distanceToReach(hand, e) >= hand.width + e.r) continue;
        hurt(e, (15 + 4 * s.wave) * (severed ? 1.5 : 1), "The Grasp", { silent: true, vector: hand });
        shove(e, hand.dx, hand.dy, 205);
        e.staggerT = Math.max(0.35, e.staggerT);
      }
    }
    function toll() {
      s.stats.knells++;
      k.charge = 0; k.left = KNELL.echoes;
      k.next = nextBeat(s.tick, KNELL.graceTicks);
      // A single defensive impact, then three offensive strokes. Knock
      // missiles away now, before projectiles advance on this same tick.
      p.invuln = Math.max(p.invuln, 0.24);
      cue("knell", p, { radius: KNELL.radius }); shake(5);
      s.ebolts = s.ebolts.filter(b => dist(b, p) > KNELL.radius + b.r);
      for (const e of s.enemies) {
        if (e.dead || dist(p, e) > KNELL.radius + e.r) continue;
        hurt(e, 14 + s.wave * 3, "Knell", { silent: true, vector: { dx: e.x - p.x, dy: e.y - p.y } });
        shove(e, e.x - p.x, e.y - p.y, 230);
        if (!e.boss) {
          e.staggerT = Math.max(e.staggerT, 0.58);
          e.chargeT = e.windT = 0;
        }
      }
    }
    function answer() {
      const n = KNELL.echoes - k.left + 1;
      k.left--; k.next += BEAT;
      let target, best = Infinity;
      for (const e of s.enemies) {
        if (e.dead || e.hiddenNow) continue;
        const d = dist(e, s.aim || p);
        if (d < best) { best = d; target = e; }
      }
      // Empty echoes still sound. They cannot wait for, or pre-hit, a gate.
      cue("answer", target || p, { n, empty: !target, fromX: p.x, fromY: p.y });
      if (!target) return;
      for (const e of s.enemies) {
        if (e.dead || (e !== target && dist(e, target) > KNELL.echoRadius + e.r)) continue;
        hurt(e, (15 + s.wave * 5) * (e === target ? 1 : 0.4), "Knell", { silent: e !== target });
      }
    }
    function step(input) {
      while (cursor < plan.length && s.tick >= plan[cursor].start) reach(plan[cursor++]);
      const ring = input.knell && canToll(s);
      if (ring) toll();
      if (k.left && s.tick >= k.next) answer();
      if (s.peal) pulse();
      if (s.phase !== "wave") return;
      for (let i = s.hands.length - 1; i >= 0; i--) {
        const h = s.hands[i], d = distanceToReach(h, p);
        const cut = p.dashT > 0 && h.tick - s.tick <= BEAT && d <= h.width + 30;
        const severed = cut || (ring && d <= h.width + KNELL.radius);
        if (!severed && s.tick < h.tick) continue;
        if (cut) counter(p, "hand");
        s.hands.splice(i, 1);
        strike(h, severed);
        if (s.phase !== "wave") break;
      }
    }
    return { begin, clear, step, charge, counter, funeralWave };
  }

  // A local, continuous measure of how much trouble the knight is in.
  // Read by the renderer and conductor. Never changes the simulation.
  function pressure(s) {
    const p = s.player;
    let near = 0;
    for (const e of s.enemies) {
      const gap = dist(e, p) - e.r - p.r;
      near += Math.max(0, 1 - gap / 195) * (e.boss || e.chargeT > 0 ? 0.42 : 0.22);
    }
    for (const h of s.hands) if (distanceToReach(h, p) < h.width + 60) near += 0.28;
    for (const b of s.blasts) if (dist(b, p) < b.r + 48) near += 0.18;
    for (const b of s.ebolts) if (dist(b, p) < 120) near += 0.12;
    if (arrival(s) < 1.5 && !sheltered(s)) near += 0.35;
    const wounds = clamp((0.73 - p.hp / p.maxHp) / 0.63, 0, 1);
    return clamp(Math.min(0.62, near) + wounds * 0.58 + (s.boss ? 0.23 : 0) + Math.min(0.15, s.enemies.length / 90), 0, 1);
  }
  return { create, nextBeat, distanceToReach, pressure, canToll, arrival, sheltered };
});
