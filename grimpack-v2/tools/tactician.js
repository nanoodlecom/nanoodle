/* A test player, also used in the optional spectator and practice room.
   Reconsider tower positions against the marked approaches each dawn.
   In combat, compare short moves, dashes and a bell using visible threats.
   No save states, peeking at the spawn list or second tries. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../balance.js"),
      require("../cards.js"),
      require("../procession.js"),
      require("../ritual.js"),
      require("./bot.js"),
    );
  else root.Tactician = build(root.GRIM, root.GrimCards, root.Procession, root.GrimRitual, root.TestPlayer);
})(globalThis, function (G, C, M, R, Basic) {
  "use strict";
  const { WORLD, TERRAIN, PACK, CARD, RARITIES, TOWERS } = G;
  const center = WORLD.circle;
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const best = (items, value) => {
    let score = -Infinity,
      winner = null;
    for (const a of items) {
      const v = value(a);
      if (v > score) {
        score = v;
        winner = a;
      }
    }
    return winner;
  };
  // A positive number increases a preference. A score of zero is the
  // initial policy. Keeping the input scale fixed permits a learned
  // distribution over these choices to be tested in a plain JS game.
  const keys = [
    "tower",
    "crowd",
    "sustain",
    "bolts",
    "forge",
    "walls",
    "perch",
    "spread",
    "crossing",
    "greed",
    "dodge",
    "cut",
    "toll",
    "patience",
    "track",
    "orbit",
  ];
  const defaults = keys.map(() => 0);
  function parameters(weights = defaults) {
    if (
      !Array.isArray(weights) ||
      weights.length !== keys.length ||
      weights.some((x) => !Number.isFinite(x) || Math.abs(x) > 1.00001)
    )
      throw Error("Expected 16 values in [-1,1]");
    return Object.fromEntries(keys.map((k, i) => [k, weights[i]]));
  }
  const base = {
    bell: 10.5,
    pyre: 10,
    spire: 8,
    frost: 8.5,
    gallows: 9,
    font: 8,
    hellfire: 9.8,
    twin: 9.2,
    cadence: 6.7,
    pierce: 6.5,
    axe: 6,
    chill: 4.8,
    storm: 6.5,
    boots: 6.2,
    chalice: 10.4,
    magnet: 6.8,
    ward: 9.8,
    thorns: 4,
    brand: 5.5,
    vial: 1,
    draught: 3.4,
    candle: 8.6,
    seal: 6,
  };
  function cardValue(s, pull, w) {
    const { id, rarityIdx } = pull,
      p = s.player,
      item = C.item(s, id),
      kind = CARD[id].kind;
    let value = base[id] * (1 + (RARITIES[rarityIdx].mult - 1) * (kind === "tower" ? 0.58 : 0.72));
    const last = s.wave === 9;
    if (kind === "tower") {
      value *= 1 + 0.37 * w.tower;
      if (item) value *= rarityIdx > item.rarityIdx ? 0.72 : 0.47;
      else if (s.towers.length >= 4) value *= 0.76;
      if (id === "gallows") value *= 1 - 0.24 * w.crowd;
      if (["pyre", "spire", "bell", "frost"].includes(id)) value *= 1 + 0.2 * w.crowd;
      if (id === "font" && s.towers.length >= 2) value *= 1.22;
    }
    if (kind === "weapon") {
      value *= 1 + 0.32 * w.bolts;
      if (p.proj >= 2 && ["hellfire", "cadence", "axe", "storm", "pierce"].includes(id)) value *= 1.19;
      if (id === "hellfire" && p.dmg > 30) value *= 0.75;
      if (id === "twin" && p.proj >= 4) value *= 0.83;
      if (id === "pierce" && p.pierce >= 1) value *= 0.72;
    }
    if (["ward", "chalice", "font", "candle", "vial", "boots"].includes(id)) value *= 1 + 0.35 * w.sustain;
    if (s.owned[id] && kind === "relic") value *= 0.65;
    if ((s.wave >= 7 || p.hp < 50) && id === "candle") value *= 1.45;
    if (id === "vial") value += Math.min(15, (p.maxHp - p.hp) * 0.24);
    if (id === "draught" && last) value += 9;
    if (id === "magnet") value *= last ? 0.48 : 1 + 0.33 * w.greed;
    if (id === "seal" && last && s.ashes < s.packCost) value = 0;
    if (C.synergyHints(s, id).some((a) => a.needs.every((k) => k === id || s.owned[k]))) value += 2.1;
    return value;
  }
  function boon(s, w) {
    const wound = s.player.maxHp - s.player.hp;
    const repair = s.map.barriers.reduce((sum, b) => sum + (1 - b.hp / b.max), 0);
    const room = Math.min(2, TERRAIN.barrierMax - s.map.barriers.length - s.freeBarriers);
    const flat = {
      pray: Math.min(wound, 36) * (0.35 + 0.07 * w.sustain),
      crypts: 10,
      hoard: 7.1,
      doors: 5.8,
      braziers: 3,
      silence: 2,
      blood: s.towers.filter((t) => C.inside(s, t)).length * 1.9,
      bell: s.wave >= 8 ? 7 : 4.5,
      stones: (Math.max(0, room) + repair) * (2.45 + w.walls * 1.3),
    };
    return best(s.choices, (k) => flat[k]);
  }

  const directions = Array.from({ length: 8 }, (_, i) => ({
    x: Math.round(Math.cos((Math.PI * i) / 4)),
    y: Math.round(Math.sin((Math.PI * i) / 4)),
  }));
  const tiles = [];
  for (let r = 1; r < G.ROWS - 1; r++) for (let c = 1; c < G.COLS - 1; c++) tiles.push({ c, r, ...M.foot(c, r) });
  const core = tiles.filter((a) => gap(a, center) < center.r).sort((a, b) => gap(a, center) - gap(b, center));
  // Sample likely lines of fire. The printed count determines importance.
  // Beyond the choke the player might kite in any of eight directions.
  // A wraith can take a shortcut and a breach has no door.
  function pressure(s, w, options = {}) {
    const center = s.map.circle || WORLD.circle;
    const pts = [];
    for (const g of s.forecast.busy) {
      const path = s.map.approaches()[g.side],
        ghosts = g.types.wraith || 0;
      const share = (g.total - ghosts + (g.boss ? 23 : 0)) / path.length;
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i];
        pts.push({ ...b, dx: b.x - a.x, dy: b.y - a.y, k: share * (gap(b, center) < 140 ? 1.4 : 1) });
      }
      if (ghosts)
        for (let i = 1; i <= 5; i++)
          pts.push({
            x: g.x + ((center.x - g.x) * i) / 6,
            y: g.y + ((center.y - g.y) * i) / 6,
            k: ghosts / 5,
          });
    }
    for (const a of directions)
      pts.push({
        x: center.x + a.x * 91,
        y: center.y + a.y * 91,
        k: ((s.forecast.breaches + s.forecast.busy.length * 4) * (1 + 0.75 * w.crossing)) / 8,
      });
    const fire = s.forecast.watch;
    if (fire && !options.ignoreFire)
      for (let i = 1; i <= 6; i++)
        pts.push({
          ...fire.path[i * 2],
          k: (2 + s.wave * 0.82) * (1 + 0.6 * w.perch) * (s.lights.filter(Boolean).length === 1 ? 1.8 : 1),
        });
    return pts;
  }
  const lineOfFire = (map, t, stats, o) => M.covers(map, t, stats, o.x, o.y);
  function chooseSite(s, t, w, layout, points) {
    const center = s.map.circle || WORLD.circle;
    if (layout === "core") {
      if (t.body) return t;
      const sites = center === WORLD.circle ? core :
        tiles.filter((a) => gap(a, center) < center.r).sort((a,b)=>gap(a, center)-gap(b,center));
      return sites.find((o) => !s.towerError(t, o.x, o.y)) || tiles.find((o) => !s.towerError(t, o.x, o.y));
    }
    const others = s.towers.filter((o) => o !== t);
    const observed = others.map((o) => ({ o, live: C.towerLive(s, o) }));
    const samples = points.map((pt) => ({
      ...pt,
      cover: observed.filter(({ o, live }) => lineOfFire(s.map, o, live, pt)).length,
    }));
    const choices = [...s.map.seats, ...tiles];
    if (t.body) choices.unshift(t);
    return best(choices, (o) => {
      if (t !== o && s.towerError(t, o.x, o.y)) return -Infinity;
      const site = { ...t, x: o.x, y: o.y },
        live = C.towerLive(s, site);
      let score = 0;
      if (t.type === "font") {
        score =
          others.filter((a) => gap(a, o) <= live.range).length * 1.7 +
          3 * Math.max(0, 1 - gap(o, center) / live.range);
      } else {
        for (const pt of samples) {
          if (!lineOfFire(s.map, site, live, pt)) continue;
          const d = gap(o, pt);
          let worth = pt.k * (1 - (0.24 * d) / live.range);
          if (t.type === "spire" && pt.dx != null) {
            const align = ((pt.x - o.x) * pt.dx + (pt.y - o.y) * pt.dy) / (Math.hypot(pt.dx, pt.dy) * d || 1);
            worth *= 1 + 0.44 * align * align;
          }
          score += worth / (1 + pt.cover * (0.45 + 0.42 * w.spread));
        }
        score *= (live.dmg * live.rate) / (TOWERS[t.type].dmg * TOWERS[t.type].rate);
      }
      if (live.high) score *= 1 + 0.39 * w.perch;
      if (layout === "perches" && live.high) score += 1e4;
      if (C.inside(s, o)) score *= 1 + 0.32 * w.crossing;
      if (o === t) score *= 1.12;
      return score;
    });
  }
  // A barrier that looks good before the line diverts can be worthless
  // after it does. Re-plan approaches for the best few candidate chains.
  function chooseWall(s, plan = {}) {
    const center = s.map.circle || WORLD.circle;
    const watch = !plan.ignoreFire && s.forecast.watch;
    const secure = watch && !s.wires.some((l) => l.wall.hp >= 30 && M.intercept(l, watch));
    function value(line, paths) {
      let v = secure && M.intercept(line, watch) ? (watch.armored ? 130 : 20) + 7.5 * s.wave : 0;
      for (const g of s.forecast.busy) {
        const path = paths[g.side];
        let gain = 0;
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1],
            pt = path[i],
            d = M.distance(line, pt);
          if (d > 52) continue;
          const dx = pt.x - a.x,
            dy = pt.y - a.y;
          const across = Math.abs(dx * line.dy - dy * line.dx) / (Math.hypot(dx, dy) || 1);
          const overlap = s.wires.some((l) => M.distance(l, pt) < 48);
          gain = Math.max(
            gain,
            (1 - d / 55) *
              (0.68 + 0.65 * across) *
              (overlap ? 0.35 : 1) *
              (gap(pt, center) < 95 ? 0.46 : 1) *
              (gap(pt, line.tip) < 51 ? 0.61 : 1),
          );
        }
        v += gain * (g.total + (g.boss ? 11 : 0));
      }
      return v;
    }
    const current = s.map.approaches(),
      options = [];
    for (const a of tiles) {
      if (s.barrierError(a.c, a.r)) continue;
      const line = M.link(s.map, s.towers, a);
      if (!line || line.length < 84) continue;
      const estimate = value(line, current);
      if (estimate > 0) options.push({ line, estimate });
    }
    options.sort((a, b) => b.estimate - a.estimate);
    const pick = best(options.slice(0, 9), ({ line }) => value(line, s.map.approaches(line.wall)));
    return pick?.line.wall;
  }
  function build(s, w, options, step) {
    const act =
      step ||
      ((cmd, ...args) => {
        if (!s[cmd](...args)) throw Error("Illegal " + cmd + " at " + s.seed + " dawn " + s.wave);
      });
    const layout = options.layout || "adapt";
    const site = (t) => options.suggest?.(s, t) || chooseSite(s, t, w, layout, points);
    let points;
    const old = s.towers.slice();
    let bought = 0;
    for (let i = 0; i < 70; i++) {
      if (s.choices.length) {
        act("takeReward", boon(s, w));
        continue;
      }
      // Refusing the omen can turn the forecast back into wraiths.
      points ||= pressure(s, w, options);
      if (s.pack) {
        const usual = s.pack.indexOf(best(s.pack, (pull) => cardValue(s, pull, w)));
        act("takeCard", options.prefer?.(s, usual) ?? usual);
        continue;
      }
      if (s.hand.length) {
        const t = s.hand[0],
          pt = site(t);
        act("place", t, pt.x, pt.y);
        continue;
      }
      if (s.freePacks) {
        act("openPack");
        continue;
      }
      const cost = (t) => PACK.upgradeCosts[t.level - 1];
      const t = best(
        s.towers.filter((t) => t.level < PACK.towerLevelCap),
        (t) => (base[t.type] * (t.level === 3 ? 1.45 : 1) * (t.level === 4 ? 0.84 : 1)) / cost(t),
      );
      const usual =
        t &&
        s.ashes >= cost(t) &&
        (cost(t) <= s.packCost * (0.66 + 0.36 * w.forge) || (s.wave === 9 && s.ashes < s.packCost))
          ? t
          : null;
      // One shop decision. A null choice still obeys the normal price,
      // hand and placement rules. A study can replay another legal bid.
      const improve = options.purchase ? options.purchase(s, usual) : usual;
      if (improve) {
        act("upgrade", improve);
        continue;
      }
      if (s.ashes >= s.packCost) {
        act("openPack");
        continue;
      }
      if (!options.stationary && old.length && layout !== "core") {
        const t = old.shift(),
          pt = site(t);
        if (pt !== t) act("place", t, pt.x, pt.y);
        continue;
      }
      const free = s.freeBarriers > 0;
      if (
        !options.noWalls &&
        s.map.barriers.length < TERRAIN.barrierMax &&
        (free || (s.ashes >= TERRAIN.barrierCost && bought < Math.floor((w.walls + 1) * 1.3)))
      ) {
        const pt = chooseWall(s, options);
        if (pt) {
          if (!free) bought++;
          const wall = options.chain?.(s, pt) || pt;
          act("raise", wall.c, wall.r);
          continue;
        }
      }
      const lastMove = !options.stationary && options.reconsider?.(s);
      if (lastMove) act("place", lastMove.tower, lastMove.site.x, lastMove.site.y);
      act("begin");
      return;
    }
    throw Error("Did not finish shopping on seed " + s.seed);
  }

  const moves = [{ x: 0, y: 0 }, ...directions].map((a) => {
    const len = Math.hypot(a.x, a.y) || 1;
    return { ...a, dx: a.x / len, dy: a.y / len };
  });
  // A 40px passage leaves 8px to spare. At contact the polygonal body
  // can sit a fraction closer to a wall than the planner's 16px circle.
  // A slight turn off the wall can fit where both a straight step and
  // a 45-degree turn fail. These are ordinary analog-stick directions.
  const turns = Array.from({ length: 64 }, (_, i) => {
    const x = Math.cos((i * Math.PI) / 32),
      y = Math.sin((i * Math.PI) / 32);
    return { x, y, dx: x, dy: y };
  }).filter((_, i) => i % 8);
  function sight(s) {
    const p = s.player,
      enemies = [],
      shots = [],
      blasts = [];
    let near = 0,
      closest = Infinity,
      urgent = false;
    for (const e of s.enemies) {
      if (e.dead || e.hiddenNow || e === s.thief) continue;
      const d = gap(e, p);
      if (d < 148) near++;
      closest = Math.min(closest, d - e.r);
      const rush = e.windT > 0 || e.chargeT > 0;
      // Read the painted lane, including the wind-up. Walking enemies
      // are extrapolated from current velocity, never future path nodes.
      const v = e.type === "brute" ? 358 : 386;
      const vx = rush ? Math.cos(e.lane) * v : e.vx * 0.74;
      const vy = rush ? Math.sin(e.lane) * v : e.vy * 0.74;
      if (d < 385)
        enemies.push({
          x: e.x,
          y: e.y,
          vx,
          vy,
          r: e.r,
          boss: e.boss,
          wind: e.windT,
          hit: e.staggerT > 0 || e.boss ? 1 : 0,
          weight: e.type === "brute" ? 1.5 : 1,
        });
      if (rush && d < 150 && e.windT < 0.24) urgent = true;
    }
    for (const b of s.ebolts) {
      const d = gap(p, b);
      if (d < 305) shots.push(b);
      if (d < 98) urgent = true;
    }
    for (const b of s.blasts) {
      if (b.volley || b.t > 0.67) continue;
      blasts.push(b);
      if (b.t < 0.28 && gap(b, p) < b.r + 26) urgent = true;
    }
    for (const h of s.hands)
      if (h.tick - s.tick <= G.BEAT && R.distanceToReach(h, p) < h.width + 42) urgent = true;
    if (R.arrival(s) < 0.35 && !R.sheltered(s)) urgent = true;
    return { enemies, shots, blasts, near, closest, urgent };
  }
  function aim(s, w, defend) {
    const p = s.player;
    let score = -Infinity,
      target = null;
    for (const e of s.enemies) {
      if (e.hiddenNow || e.dead) continue;
      const d = gap(e, p);
      if (d > 680 || (!s.knell.left && s.map.blocked(p.x, p.y, e.x, e.y))) continue;
      let v = 1 - d / 480;
      if (s.knell.left && s.knell.next - s.tick <= 18) {
        // Use the three independent targets for clumps or the boss.
        v += e.boss ? 4 : 0;
        for (const o of s.enemies) if (!o.hiddenNow && o !== e && gap(e, o) < 62) v += 0.85;
      } else {
        if (d < 107) v += 1.45;
        if (e.windT > 0 || e.chargeT > 0 || e.aimAngle != null) v += 0.47;
        if (e.boss) v += 0.83 + 0.62 * w.track;
        if (e.type === "cultist") v += 0.26;
        if (e.type === "plague") v += d < 104 ? -0.85 : 0.32;
      }
      if (defend && e === s.thief) v += 5;
      if (v > score) {
        score = v;
        target = e;
      }
    }
    return target && { x: target.x, y: target.y };
  }
  function steer(s, w, options) {
    const center = s.map.circle || WORLD.circle;
    if (options.motion) return Basic.steer(s, options.motion, options.ignoreFire);
    const p = s.player,
      scene = sight(s),
      { near, urgent, closest } = scene;
    const slow = options.every >= 16;
    const canDash = p.dashCd <= 1 / 60 && !p.dashT;
    const canRing = R.canToll(s) && !options.silent;
    const hands = s.hands.filter((h) => h.tick - s.tick <= G.BEAT);
    const threats = s.hands.map((h) => ({ ...h, time: (h.tick - s.tick) / 60 }));
    const watch = !options.ignoreFire && s.forecast.watch;
    const defend = watch && (s.thief || s.pending.some((a) => a.type === "thief"));
    const toll =
      canRing &&
      (near >= 3 - w.toll * 1.35 ||
        ((urgent || closest < 59) && !canDash) ||
        (defend && s.thief && (gap(p, s.thief) < 160 || s.thief.stealAt || s.wave <= 3)) ||
        (s.boss && (s.boss.enraged || s.boss.volley || near)) ||
        (s.tail && near > 0));
    const guard = defend && s.thief?.armor && gap(p, s.thief) < 186 ? s.thief : null;
    const dash = !toll && canDash && (guard || urgent || closest < 100 + w.cut * 40 || near > 1);
    const target = options.auto ? null : aim(s, w, defend);
    const period = slow ? 0.28 : 0.2;
    const terrain = options.terrain?.(s,defend,period);
    // Optional final say among the moves this player can actually make.
    // Remains absent on earlier knights and all player-controlled steps.
    const choices = options.footwork ? [] : null;
    const guide = {
      x: center.x + Math.cos(s.waveTime * 1.39) * (78 + 38 * w.orbit),
      y: center.y + Math.sin(s.waveTime * 1.39) * (77 + 38 * w.orbit),
    };
    const ash = s.shards.filter((a) => !a.drawn && gap(a, p) < 213);
    const font = s.towers.find((a) => a.type === "font");
    const chase = s.beacon && (w.greed > 0.62 || gap(p, s.beacon) < 201) && near < 3;
    const away = gap(p, center) > 215 && !defend;
    const dest = defend ? watch : chase ? s.beacon : away ? center : null;
    const route = dest && s.map.route(p, dest);
    const goal = route && route[0];
    let winner,
      canMove = false,
      best = -Infinity;
    function option(a, jump, escape = false) {
      let x = p.x,
        y = p.y,
        travel = 0;
      const speed = jump ? 840 : p.speed;
      const far = jump ? 139 : speed * period;
      for (let i = 1; i <= Math.ceil(far / 14); i++) {
        const d = Math.min(far, i * 14);
        if (!s.map.open(p.x + a.dx * d, p.y + a.dy * d, 16, true)) break;
        travel = d;
      }
      if (escape && !travel) return;
      if (travel && (a.x || a.y)) canMove = true;
      x += a.dx * travel;
      y += a.dy * travel;
      const dest = { x, y },
        blocked = travel < far - 2;
      const coverTime = jump ? 0.27 : toll ? 0.235 : p.invuln;
      let value = -(jump ? 2.25 + 1.3 * w.patience : 0);
      if (terrain) value += terrain(dest,jump);
      if (blocked) value -= jump ? 2.4 : 1;
      value -= gap(guide, dest) * 0.009 * (1 - 0.55 * w.orbit);
      if (gap(dest, center) < s.radius) value += 0.42;
      if (font && gap(dest, font) < C.reach(s, font) && p.hp < p.maxHp) value += 0.66;
      if (goal) value -= (gap(goal, dest) - gap(goal, p)) * (defend ? 0.122 + 0.036 * w.greed : 0.055);
      for (const z of ash) if (gap(dest, z) < p.collectR) value += 0.24 * (1 + 0.74 * w.greed);
      const vx = (x - p.x) / period,
        vy = (y - p.y) / period;
      if (jump && guard) {
        const u = Math.min(travel, Math.max(0, (guard.x - p.x) * a.dx + (guard.y - p.y) * a.dy));
        if (Math.hypot(p.x + a.dx * u - guard.x, p.y + a.dy * u - guard.y) < guard.r + 30) value += 11;
      }
      let danger = 0;
      if (s.peal && !s.peal.passed) {
        // Prefer a shadow near the current path. With the edge on
        // top of us, jump into it instead of trying to outrun it.
        const edge = R.arrival(s, dest);
        if (R.sheltered(s, dest)) value += edge < 0.8 ? 4.2 : 1.25;
        else if (edge <= period) {
          if (jump && edge < 0.15) value += 5;
          else if (coverTime < period) danger += 18;
        } else if (edge < 0.62) danger += 2;
      }
      for (const e of scene.enemies) {
        const at = Math.max(0, period - e.wind),
          dx = e.x + e.vx * at - x,
          dy = e.y + e.vy * at - y;
        const d = Math.sqrt(dx * dx + dy * dy) - e.r;
        const approach = dx * (e.vx - vx) + dy * (e.vy - vy);
        if (d < 88) danger += (88 - d) * 0.032 * e.weight;
        if (d < 42 && approach < 0) danger += 1.8;
        if (d < 25 && e.hit <= period && coverTime < period) danger += 12;
        if (jump) {
          const u = Math.min(travel, Math.max(0, (e.x - p.x) * a.dx + (e.y - p.y) * a.dy));
          if (Math.hypot(p.x + a.dx * u - e.x, p.y + a.dy * u - e.y) < e.r + 29) value += 1.8 + 0.85 * w.cut;
        }
      }
      for (const b of scene.shots) {
        const rx = b.x - p.x,
          ry = b.y - p.y,
          dx = b.vx - vx,
          dy = b.vy - vy;
        const t = Math.max(0, Math.min(period, -(rx * dx + ry * dy) / (dx * dx + dy * dy || 1)));
        const approach = Math.hypot(rx + dx * t, ry + dy * t);
        if (t >= coverTime && approach < 43) danger += (43 - approach) * 0.43;
        if (jump && approach < s.diff.shots.reflectRadius) value += 1.6;
        const separation = Math.hypot(b.x + b.vx * (period + 0.13) - x, b.y + b.vy * (period + 0.13) - y);
        if (separation < 47) danger += (47 - separation) * 0.11;
      }
      for (const b of scene.blasts) {
        const d = gap(b, dest);
        if (b.t >= coverTime && d < b.r + 25) danger += (b.t < period + 0.08 ? 15 : 2.6) * (1.2 - (0.5 * d) / b.r);
      }
      for (const h of threats) {
        const d = R.distanceToReach(h, dest);
        if (h.time >= coverTime && d < h.width + 19) danger += h.time < period + 0.08 ? 18 : 2;
      }
      if (
        jump &&
        hands.some((h) => R.distanceToReach(h, p) < h.width + 20 || R.distanceToReach(h, dest) < h.width + 15)
      )
        value += 4.5;
      value -= danger * (1 + 0.48 * w.dodge);
      if (choices || value > best) {
        const input = { x: a.x, y: a.y, dash: jump, knell: toll, aim: target };
        if (choices) choices.push({ input, dest, travel, danger, value, blocked, coverTime });
        if (value > best) {
          best = value;
          winner = input;
        }
      }
    }
    for (const a of moves) {
      option(a, false);
      if (dash && (a.x || a.y)) option(a, true);
    }
    // Preserve the original eight-way policy for the archived studies.
    if (options.recover && !canMove) {
      best = -Infinity;
      if (choices) choices.length = 0;
      for (const a of turns) option(a, false, true);
    }
    // If stopping beats every full stride, also score a short step to
    // a nearby turn. Otherwise the next stride can overshoot the corner
    // by more than the remaining walk and the knight will wait forever.
    if (options.recover && route?.length > 1 && !winner.x && !winner.y) {
      const far = p.speed * period;
      const x = (goal.x - p.x) / far,
        y = (goal.y - p.y) / far;
      if (x * x + y * y < 1) option({ x, y, dx: x, dy: y }, false, true);
    }
    if (choices && choices.length > 1) {
      const chosen = options.footwork({ s, scene, period, choices, winner, defend, threats });
      if (chosen && choices.some(c => c.input === chosen)) return chosen;
    }
    return winner;
  }
  function create(options = {}) {
    const w = parameters(options.weights);
    return {
      build: (s, step) => build(s, w, options, step),
      steer: (s) => steer(s, w, options),
      interval: options.every || (options.motion ? Basic.interval(options.motion) : 12),
    };
  }
  function packFirst(s, usual) {
    return usual && C.insteadOfPack(s) ? null : usual;
  }
  return { keys, defaults, packFirst, create, chooseSite, chooseWall, pressure, parameters };
});
