/* Decisions for a single pack. The only information about the knight is a
   succession of visible positions. The model can request a heading or
   delay a commitment. Health, damage, movement speed, attacks and the
   warning clock still belong to the ordinary combat engine. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("./hunt-policy.js"), require("./tracking.js"), require("./hunt-tracker.js"));
  else root.GrimHunt = build(root.HuntWeights, root.GrimTracking, root.HuntTracker);
})(globalThis, function (selected, Vision, model) {
  "use strict";
  // Only the standalone cathedral, its old replays and data collection
  // use the original tracker. A road reads displacement directly.
  let baseline;
  const predict = x => (baseline ||= Vision.predictor(model))(x);
  const names = [
    "lead",
    "flank",
    "width",
    "scatter",
    "rush",
    "crossfire",
    "follow",
    "anticipate",
    "memory",
    "pursuit",
    "screen",
    "archer",
    "timing",
    "escape",
    "chorus",
    "breakaway",
    "ambush",
    "trap",
    "charge",
    "discipline",
    "stride",
    "hazard",
    "forecast",
    "intercept",
    "echo",
    "grasp",
    "evasion",
    "stalk",
    "depth",
    "rushDown",
    "reserve",
    "pursuer",
    "heavy",
    "rider",
    "choir",
    "plague",
    "elite",
    "breach",
    "spring",
    "leap",
    "advance",
    "glide",
    "escort",
    "rally",
    "enclose",
    "horizon",
    "hunter",
    "catch",
    "encircle",
  ];
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const range = (x, y) => Math.sqrt(x * x + y * y);
  const unit = (a) => clamp(a, 0, 1);
  function parameters(weights = selected) {
    if (
      !Array.isArray(weights) ||
      weights.length !== names.length ||
      weights.some((v) => !Number.isFinite(v) || Math.abs(v) > 1)
    )
      throw Error("Expected " + names.length + " monster preferences in [-1, 1]");
    return Object.fromEntries(names.map((k, i) => [k, (1 + weights[i]) * 0.5]));
  }

  function create(map, difficulty, weights, prediction = true, roadEye = null) {
    const defaults = parameters(weights);
    let w = defaults;
    const calls = roadEye?.calls;
    const hard = difficulty === "torment",
      interval = Vision.interval;
    const sensor = Vision.create(map),
      queue = [];
    const memory = { side: 0, samples: 0 };
    // Signs use screen coordinates. A positive response goes to the
    // attacker's right as seen looking towards the knight.
    let previous, track, stride, tick, level, lastDash, lastLock, lastProbe, probe;
    const tactics = {
      memory,
      interval,
      begin,
      observe,
      peel,
      steer,
      wait,
      line,
      split,
      toll,
      chorus,
      ambush,
      press,
      echo,
      grasp,
      ranks,
      gait,
      creep,
    };
    let counts, crossing;
    // The ordinary gait contains one slow approach and one lunge per
    // two seconds (four for brutes). Once in its life a ground hunter
    // may choose a new phase for that same cycle. It cannot repeat the
    // lunge by retiming on every sample, or change the warning clock.
    function gait(e, phase, period, tail) {
      if (e.sprung) return e.sprung.phase;
      if (
        !hard ||
        e.boss ||
        e.type === "wraith" ||
        tail ||
        e.staggerT > 0 ||
        e.chargeT > 0 ||
        e.windT > 0 ||
        e.aimAngle != null ||
        !e.order ||
        !track ||
        e.route ||
        e.centerLane ||
        tick - e.born <= 12 ||
        w.spring < 0.05 ||
        (tick - lastDash > 75 && w.leap < 0.22)
      )
        return phase;
      const dx = track.x - e.x,
        dy = track.y - e.y,
        gap = range(dx, dy) || 1;
      if (gap > 78 + 132 * w.spring) return phase;
      const move = forecast(0.5, track.vx * 0.5, track.vy * 0.5, w.intercept);
      const retreat = (dx * move.x + dy * move.y) / gap;
      if (retreat > 50 && w.leap < 0.61) return phase;
      const arrival = (gap + retreat - 42) / e.speed;
      const wait = clamp((arrival - 0.22) * (1 - w.leap), 0, 0.65);
      // Use the original eight offsets. A lunge peaks at 1.55 radians.
      // Steering runs on the tick after observation.
      const turn = ((tick + 1 + 60 * wait) % period) / period;
      let shift = Math.round(8 * (1.55 / (2 * Math.PI) - turn));
      if (w.catch > 0.12 && gap < 75 + 130 * w.catch) {
        // Pick one phase whose fast frames fall before the runner
        // gets out of reach. No speed or stride duration changes.
        // Don't splice the new fast frames onto the end of a lunge.
        const current = cycle(tick, period, phase);
        if (current >= 1.15 && current < 1.95) return phase;
        let best = -Infinity;
        const length = Math.round(60 * clamp((gap + retreat - 34) / e.speed, 0.18, 0.8));
        for (let i = 0; i < 8; i++) {
          let v = 0;
          for (let j = 1; j <= length; j += 3) {
            const t = cycle(tick + j, period, i);
            const speed = t < 1.15 ? 0.48 : t < 1.95 ? 1.93 : 0.98;
            v += speed * (1 - (0.6 * j) / length);
          }
          if (v > best) {
            best = v;
            shift = i;
          }
        }
      }
      e.sprung = { at: tick, phase: (shift + 8) % 8 };
      if (e.sprung.phase !== phase) counts.lunges++;
      return e.sprung.phase;
    }
    // Circle between casts, only while the hunter can see the knight.
    // Return to the usual casting stance when the warning appears.
    function creep(e, d, tail) {
      return !!(
        hard &&
        !tail &&
        e.order &&
        e.aimAngle == null &&
        !e.centerLane &&
        track &&
        ((d > 95 && w.advance > 0.25) || (w.advance > 0.6 && tick - lastDash < 83))
      );
    }
    function ranks(tickets, night) {
      if (!hard && night < 5) return;
      const priority = { husk: 0.5, brute: w.heavy, wraith: w.rider, cultist: w.choir, plague: w.plague };
      for (let start = 0; start < tickets.length; ) {
        let end = start + 1;
        while (end < tickets.length && !tickets[end].leader) end++;
        const ring = tickets[start].ring;
        const group = tickets
          .slice(start, end)
          .map(({ type, elite }, i) => ({
            type,
            elite,
            value:
              priority[type] +
              (elite ? w.elite - 0.5 : 0) -
              i * (hard ? 0.04 : 0.21) +
              (ring && (type === "wraith" || type === "plague") ? w.breach - 0.5 : 0),
          }))
          .sort((a, b) => b.value - a.value);
        for (const [i, { type, elite }] of group.entries()) Object.assign(tickets[start + i], { type, elite });
        start = end;
      }
    }
    function begin(night) {
      tick = 0;
      crossing = null;
      level = hard ? Math.min(1, 0.65 + 0.09 * night) : Math.min(0.58, 0.18 + 0.055 * night);
      reset();
      lastLock = lastProbe = lastDash = -1000;
      counts = tactics.counts = {
        cuts: 0,
        pincer: 0,
        seals: 0,
        screens: 0,
        volley: 0,
        delayed: 0,
        reads: 0,
        bends: 0,
        ambushes: 0,
        held: 0,
        escapes: 0,
        forecasts: 0,
        echoes: 0,
        grasps: 0,
        dodges: 0,
        lunges: 0,
        pursuit: 0,
      };
      tactics.trace = null;
      // The next night carries habits, never a position or a pending shot.
      memory.side *= 0.85;
    }
    function reset() {
      if (calls) {
        calls.hide();
        tactics.call = null;
        w = defaults;
      }
      sensor.reset();
      queue.length = 0;
      previous = track = probe = tactics.forecast = crossing = null;
      lastDash = -1000;
    }
    function seen(e, x, y) {
      return Vision.seen(map, e, x, y);
    }
    // Look for lanes a runner could still use. Rank them by support
    // from the movement forecast and the amount of space left by the
    // pack. Score them before assigning any hunter to close the gap.
    function exits(list) {
      const out = [];
      const lead = forecast(0.83, track.vx * 0.5, track.vy * 0.5, w.intercept);
      for (let i = 0; i < 16; i++) {
        const angle = (Math.PI * i) / 8,
          dx = Math.cos(angle),
          dy = Math.sin(angle);
        let depth = 0;
        for (let step = 28; step <= 168; step += 28) {
          if (!map.open(track.x + dx * step, track.y + dy * step, 16, true)) break;
          depth = step;
        }
        if (depth < 84) continue;
        const reach = Math.min(depth, 82 + 86 * w.horizon);
        const x = track.x + dx * reach,
          y = track.y + dy * reach;
        let cost = 0;
        for (const { e } of list) {
          const gap = range(x - e.x, y - e.y);
          cost += Math.max(0, 1 - gap / 142);
        }
        const dot = lead.x * dx + lead.y * dy;
        out.push({ x, y, angle, score: depth / 208 + dot / 80 - cost * 0.92 });
      }
      return out;
    }
    function seal(gaps, e, d) {
      let score = -Infinity,
        best = null;
      for (const g of gaps) {
        const len = range(e.x - g.x, e.y - g.y);
        if (len < 32 || len > d + 42 || (e.type !== "wraith" && map.blocked(e.x, e.y, g.x, g.y, true))) continue;
        const value = g.score + (1.3 * (d - len)) / d;
        if (value > score) {
          score = value;
          best = g;
        }
      }
      if (best) for (const g of gaps) g.score -= 2.2 * unit(Math.cos(best.angle - g.angle));
      return best;
    }
    function observe(now, x, y, foes, fire, tail, scene = {}) {
      tick = now;
      if (previous && (map.fog(x, y) || !foes.some((e) => seen(e, x, y)))) {
        for (const e of foes) e.order = null;
        reset();
      }
      if (tick % interval !== 0) return;
      if (tactics.call && tick >= tactics.call.until) {
        tactics.call = null;
        w = defaults;
      }
      for (const e of foes) e.order = null;
      // Losing sight breaks prediction. Nobody can watch through fog or
      // measure a dodge that concluded behind stone.
      const sample = sensor.sample(tick, x, y, foes, fire, scene);
      if (!sample) {
        reset();
        return;
      }
      if (roadEye && prediction) {
        if (!roadEye.direct) sample.base = predict(sample.features);
        sample.road = roadEye.sample(sample, sample.base);
      }
      // Take a snapshot of visible projectiles. Never retain the target
      // of a shot or a reference to an object that can move after sampling.
      sample.shots = [];
      if (w.evasion > 0.12 && !tail) {
        for (const b of scene.bolts || []) {
          if (b.type === "gallows" || b.type === "return" || b.kind === "ember" || map.blocked(x, y, b.x, b.y))
            continue;
          sample.shots.push({ x: b.x, y: b.y, vx: b.vx, vy: b.vy });
        }
      }
      const hands = scene.hands || [];
      sample.vx = sample.vy = 0;
      if (previous) {
        const vx = ((x - previous.x) * 60) / interval,
          vy = ((y - previous.y) * 60) / interval;
        const speed = range(vx, vy);
        const blend = sample.dash ? 0.25 : 0.36 + 0.6 * w.stride;
        const scale = Math.min(1, 225 / (speed || 1));
        sample.vx = previous.vx * (1 - blend) + blend * vx * scale;
        sample.vy = previous.vy * (1 - blend) + blend * vy * scale;
      }
      previous = sample;
      queue.push(sample);
      // Vigil gives twice the time to escape. Always predict from a
      // previous sighting, including the hazards as they looked then.
      if (queue.length <= (hard ? 1 : 2)) return;
      const old = (track = queue.shift());
      if (prediction) {
        old.path = roadEye ? roadEye.forecast(old.road, old.base) : predict(old.features);
        tactics.forecast = { x: old.x + old.path[2], y: old.y + old.path[3], at: old.tick };
        counts.forecasts++;
      }
      // Tactics are committed on the same delayed sighting as steering.
      if (calls && !tail && !tactics.call) {
        const order = calls.signal(tick,old);
        if (order) {
          tactics.call = order.card;
          const key = ["flanks", "rushes", "feints"][order.card.row];
          counts[key] = (counts[key] || 0) + 1;
          w = { ...defaults, ...order.weights };
        }
      }
      if (old.dash) lastDash = old.tick;
      if (probe && old.tick >= probe.until) {
        const side = (old.y - probe.y) * probe.dx - (old.x - probe.x) * probe.dy;
        if (Math.abs(side) > 25) {
          memory.side = 0.67 * memory.side + 0.33 * clamp(side / 84, -1, 1);
          memory.samples++;
        }
        probe = null;
      }
      const moving = range(old.vx, old.vy);
      stride = { x: old.vx / (moving || 1), y: old.vy / (moving || 1), speed: moving };
      // A thief has a printed route. A pair can set off early, even
      // before the gate opens. Leave the nearest pursuer on the knight.
      const watch = scene.watch;
      const ahead = watch && tick < watch.from && watch.from - tick < w.rally * 150;
      const defence = fire || (ahead && watch);
      crossing = null;
      if (hard && defence && !tail && w.escort > 0.15) {
        const dx = defence.x - old.x,
          dy = defence.y - old.y,
          dist = range(dx, dy) || 1;
        const lead = forecast(1, old.vx, old.vy, w.intercept);
        const towards = (dx * lead.x + dy * lead.y) / dist;
        if (ahead || towards > 24 - 76 * w.escort) {
          const waypoint = map.route(old, defence)[0] || defence;
          const vx = waypoint.x - old.x,
            vy = waypoint.y - old.y;
          const k = Math.min(1, (94 + w.escort * 175) / (range(vx, vy) || 1));
          crossing = { x: old.x + vx * k, y: old.y + vy * k };
        }
      }
      const list = [];
      for (const e of foes) {
        if (
          !seen(e, x, y) ||
          !seen(e, old.x, old.y) ||
          e.born > old.tick ||
          e.staggerT > 0 ||
          e.windT > 0 ||
          e.chargeT > 0 ||
          e.phaseT > 0 ||
          e.aimAngle != null ||
          e.volley ||
          e.slamT > 0
        )
          continue;
        const dx = old.x - e.x,
          dy = old.y - e.y;
        const d = range(dx, dy);
        if (d < 2) continue;
        list.push({ e, d, x: dx / d, y: dy / d });
      }
      if (!list.length) return;
      list.sort((a, b) => a.d - b.d || a.e.id - b.e.id);
      // Leave someone in pursuit. Only a limited number may go wide.
      let wings = tail ? 0 : Math.min(hard ? 3 : 1, Math.floor(list.length / 2));
      let front = true,
        guards = 0,
        wing = 0;
      let gaps;
      const rescue = crossing || (fire && !tail && (fire.x - old.x) * old.vx + (fire.y - old.y) * old.vy > 3000);
      for (const a of list) {
        const { e, d } = a;
        const archer = e.type === "cultist",
          ghost = e.type === "wraith";
        if (!hard && !e.boss && e.id % 3 === 1) continue;
        // Don't let far ranks discard their forecast on the way in.
        if (d > 345 || (e.route && d > 210 && tick - e.born < 38)) continue;
        const sign = wing || e.flank;
        const recent = tick - lastDash <= 45 + 40 * w.pursuit;
        let role = "close";
        if (!e.boss && !archer && d > 78 && !front && !e.centerLane) {
          if (rescue && guards < (hard ? 2 : 1) && d < 285 && (crossing || w.screen > 0.08)) {
            role = "guard";
            guards++;
          } else if (wings && (!recent || w.rushDown < 0.45) && (ghost || w.flank > 0.12) && d < 320) {
            role = "cut";
            wings--;
            wing = -sign;
          }
        }
        if (!archer && !e.boss) front = false;
        if (archer) role = "archer";
        if (e.boss) role = "boss";
        const order = (e.order = { role, sign, at: tick, until: tick + interval, angle: null });
        if (d < 48 || e.centerLane || (!ghost && map.blocked(e.x, e.y, old.x, old.y, true))) continue;
        // Don't give up a clear shot to run into the knight. Cultists
        // fan out between casts, then plant their feet for the warning.
        const forward = unit((d - 48) / 102);
        let lead = (0.1 + 0.72 * w.lead) * forward;
        if (recent) lead *= 0.6 + w.pursuit;
        if (role === "cut") lead += 0.16 + 0.46 * w.flank;
        const distance = Math.min(lead * moving, d * (role === "cut" ? 0.82 : 0.62));
        const horizon = clamp((d / (e.speed || 100)) * 0.64, 0.35, 1.5);
        const shift = forecast(horizon, stride.x * distance, stride.y * distance, w.intercept);
        let tx = old.x + shift.x * forward,
          ty = old.y + shift.y * forward;
        let lateral = 0;
        if (role === "close") {
          // Include a straight chaser. Hounding the runner matters when
          // the other wing misses a turn, especially just after a dash.
          order.direct = unit(w.pursuer + (recent ? w.rushDown * 0.66 : 0));
          if (recent && w.rushDown > 0.45 && !e.hounded) {
            counts.pursuit++;
            e.hounded = true;
            tactics.trace = { key: "pursuit", tick, id: e.id };
          }
        }
        if (role === "cut") lateral = sign * (26 + 92 * w.width) * forward;
        if (role === "guard" && crossing) {
          tx = crossing.x;
          ty = crossing.y;
          lateral = (guards === 1 ? 1 : -1) * 39 * w.width;
        } else if (role === "guard") {
          const fx = fire.x - old.x,
            fy = fire.y - old.y;
          const scale = Math.min(0.8, (38 + 148 * w.screen) / (range(fx, fy) || 1));
          tx = old.x + fx * scale;
          ty = old.y + fy * scale;
        }
        if (archer && d < 260 && !tail && e.fireT > 0.53 && w.glide > 0.12) {
          const keep = clamp((d - (116 + 91 * w.archer)) / 80, -0.42, 0.76);
          tx = e.x + a.x * keep * 94;
          ty = e.y + a.y * keep * 94;
          lateral = sign * (40 + 67 * w.archer);
        }
        if (!archer && !e.boss && d > 74 && !tail && (!recent || w.rushDown < 0.42)) {
          // Open a second line through a clump instead of feeding the
          // same dash, piercing shot or bell strike.
          for (const b of list) {
            if (a === b) continue;
            const dx = b.e.x - e.x,
              dy = b.e.y - e.y;
            if (dx * dx + dy * dy >= 72 * 72) continue;
            const t = dy * a.x - dx * a.y;
            lateral -= (t === 0 ? sign : Math.sign(t)) * (1 - Math.abs(t) / 72) * (12 + 44 * w.scatter);
          }
        }
        lateral = clamp(lateral, -118, 118);
        tx -= a.y * lateral;
        ty += a.x * lateral;
        if (hard && !tail && ghost && role === "close" && w.hunter > 0.14) {
          // A wraith can fly through a column. The first one bears down
          // on the estimated intercept instead of taking a wide arc.
          const at = forecast(
            clamp((d - 32) / e.speed, 0.15, 0.95),
            0.27 * track.vx,
            0.27 * track.vy,
            w.intercept,
          );
          tx = old.x + at.x * w.hunter;
          ty = old.y + at.y * w.hunter;
          order.direct = 0;
        }
        if (hard && role === "cut" && w.enclose > 0.12) {
          gaps ??= exits(list);
          const exit = seal(gaps, e, d);
          if (exit) {
            tx += (exit.x - tx) * w.enclose;
            ty += (exit.y - ty) * w.enclose;
            order.seal = true;
          }
        }
        if (!e.boss && !tail && d > 128 && old.shots.length && (!recent || w.rushDown < 0.35)) {
          for (const b of old.shots) {
            const dx = e.x - b.x,
              dy = e.y - b.y;
            const speed = range(b.vx, b.vy) || 1;
            const t = (dx * b.vx + dy * b.vy) / (speed * speed) - (tick - old.tick) / 60;
            if (t < 0.075 || t > 0.46 || map.blocked(b.x, b.y, e.x, e.y)) continue;
            const offset = (dy * b.vx - dx * b.vy) / speed;
            if (Math.abs(offset) > e.r + 20) continue;
            const bend = (Math.sign(offset) || sign) * w.evasion * d * 1.4;
            tx -= (b.vy / speed) * bend;
            ty += (b.vx / speed) * bend;
            order.dodge = true;
            order.direct = 0;
            break;
          }
        }
        if (!tail && !e.boss && d > 82 && w.hazard > 0.12 && hands.length) {
          for (const h of hands) {
            const eta = (h.tick - tick) / 60;
            if (eta > 0.86 || eta < 0.06) continue;
            const along = (e.x - h.x) * h.dx + (e.y - h.y) * h.dy;
            if (along < 0 || along > h.length) continue;
            const offset = (e.y - h.y) * h.dx - (e.x - h.x) * h.dy;
            const drift = (a.y * h.dx - a.x * h.dy) * eta * e.speed;
            if (Math.abs(offset + drift) > h.width + e.r + 9) continue;
            const side = Math.sign(offset) || sign;
            const bend = (36 + 155 * w.hazard) * side;
            tx -= h.dy * bend;
            ty += h.dx * bend;
            order.evade = true;
            order.direct = 0;
            break;
          }
        }
        // Each call spends the same movement budget in a different
        // direction. The pack only knows a dash once it shows up in
        // the delayed sightings. Telegraphs and escorts retain priority.
        const signal = tactics.call;
        if (signal && !e.boss && !tail && !order.evade && d < 284 && d > 52) {
          const elapsed = tick - signal.at;
          const afterDodge = lastDash >= signal.at - interval;
          // Rush abandons the arc and runs at the knight. For the other
          // orders keep ranged troops outside, since they already glide.
          if (signal.row === 1 && (!archer || d > 147)) {
            tx = old.x;
            ty = old.y;
            order.direct = 1;
          } else if (!archer && role !== "guard") {
            // Flank splits round the target. Each wing turns inward
            // once it reaches the escape lane. Feint holds off longer,
            // then collapses on the new line as the dodge ends.
            const arc = signal.row === 0 ? e.flank : (Math.sign(lateral) || sign);
            if (d > 68 && (signal.row === 0 ? d > 138 || elapsed < 53 : elapsed < 91 && !afterDodge)) {
              const f = signal.row === 0 ? 76 : 24;
              const side = (signal.row === 0 ? 80 : 106) * arc;
              tx = e.x + f * a.x - side * a.y;
              ty = e.y + f * a.y + side * a.x;
              order.direct = 0;
              order.circling = true;
            } else {
              const next = forecast(0.55, 0.35 * old.vx, 0.35 * old.vy, 0.88);
              tx = old.x + next.x * forward;
              ty = old.y + next.y * forward;
              order.direct = 0.25;
            }
          }
        }
        const n = range(tx - e.x, ty - e.y);
        if (n < 1) continue;
        const moveX = (tx - e.x) / n,
          moveY = (ty - e.y) / n;
        if (!archer && a.x * moveX + a.y * moveY < (role === "guard" && crossing ? -0.55 : 0.17)) continue;
        if (
          !ghost &&
          (!map.open(e.x + moveX * 30, e.y + moveY * 30, Math.min(17, e.r * 0.82)) ||
            map.blocked(e.x, e.y, e.x + moveX * 53, e.y + moveY * 53, true))
        )
          continue;
        order.angle = Math.atan2(moveY, moveX);
        order.x = e.x + moveX * Math.min(n, 104);
        order.y = e.y + moveY * Math.min(n, 104);
      }
    }
    function peel(e, d) {
      return !!e.order && !!e.route && tick - e.born >= 40 && d < 205 + 115 * level * w.breakaway;
    }
    function steer(e, normal, d, tail) {
      const o = e.order;
      if (
        !o ||
        o.angle == null ||
        d < 45 ||
        e.route ||
        e.centerLane ||
        e.staggerT > 0 ||
        e.phaseT > 0 ||
        e.chargeT > 0 ||
        e.windT > 0 ||
        e.aimAngle != null ||
        e.volley ||
        e.slamT > 0 ||
        (tail && !e.boss)
      )
        return normal;
      const delta = Math.atan2(Math.sin(o.angle - normal), Math.cos(o.angle - normal));
      const strength = (o.circling ? Math.max(.82,level) : level) *
        unit((d - 45) / 51) * (1 - (o.direct || 0));
      if (!o.used && Math.abs(delta * strength) > 0.16) {
        o.used = true;
        if (o.evade) counts.escapes++;
        if (o.dodge) counts.dodges++;
        if (o.role === "cut" || o.role === "guard") {
          if (e.task !== o.role || tick - e.jobAt > 78) {
            const key = o.role === "cut" ? "pincer" : "screens";
            counts[key]++;
            e.jobAt = tick;
            e.task = o.role;
            if (o.seal) counts.seals++;
            tactics.trace = { key: o.seal ? "seals" : key, tick, id: e.id };
          }
        } else if (o.role === "archer" && (!e.crossAt || tick - e.crossAt > 90)) {
          counts.volley++;
          e.crossAt = tick;
        }
      }
      return normal + delta * strength;
    }
    // The dead rising inside the walls can choose a breach on a
    // runner's escape route. They spend the entire original warning
    // underground, and a mark never moves once it has appeared.
    function ambush(type, oldX, oldY, clear, pending, foes, fire) {
      if (!track || (!hard && level < 0.38) || w.ambush < 0.08) return null;
      const dx = oldX - track.x,
        dy = oldY - track.y;
      let heading = Math.atan2(stride.y, stride.x);
      const projected = forecast(1.5, track.vx, track.vy, w.forecast);
      if (crossing) heading = Math.atan2(crossing.y - track.y, crossing.x - track.x);
      else if (fire && (fire.x - track.x) * track.vx + (fire.y - track.y) * track.vy > 1600)
        heading = Math.atan2(fire.y - track.y, fire.x - track.x);
      else if (range(projected.x, projected.y) > 26) heading = Math.atan2(projected.y, projected.x);
      else if (stride.speed < 35) heading = Math.atan2(320 - track.y, 480 - track.x);
      const radius = type === "cultist" ? 200 + 45 * w.depth : 174 + 66 * (1 - w.depth);
      const arc = Math.atan2(dy, dx);
      const gaps =
        hard && type !== "cultist" && w.encircle > 0.12
          ? exits(foes.filter((e) => seen(e, track.x, track.y)).map((e) => ({ e })))
          : [];
      let best = -Infinity,
        winner = null;
      const strength = w.ambush * level;
      for (let i = 0; i <= 12; i++) {
        const a = i ? heading + (i * Math.PI) / 6 : arc;
        const x = i ? track.x + radius * Math.cos(a) : oldX,
          y = i ? track.y + radius * Math.sin(a) : oldY;
        if (i && !clear(x, y, 170)) continue;
        const masked = map.blocked(x, y, track.x, track.y, true);
        let value =
          (type === "cultist" ? Math.abs(Math.sin(a - heading)) : Math.cos(a - heading)) * (0.4 + 1.6 * w.trap);
        if (i && gaps.length) {
          let safety = -Infinity;
          for (const g of gaps) safety = Math.max(safety, g.score - range(g.x - x, g.y - y) / 100);
          value += 1.65 * w.encircle * safety;
        }
        if (crossing) value += w.escort * (1.7 - range(x - crossing.x, y - crossing.y) / 80);
        if (type !== "wraith" && masked) value -= 1.1;
        if (type === "cultist" && map.fog(x, y)) value -= 1.5;
        for (const o of pending) {
          const gap = (o.x - x) ** 2 + (o.y - y) ** 2;
          if (gap < 170 * 170) value -= 1.65 * (1 - gap / (170 * 170));
        }
        for (const o of foes) {
          if (o.dead) continue;
          const gap = (o.x - x) ** 2 + (o.y - y) ** 2;
          if (gap < 165 * 165) value -= 0.7 * (1 - gap / (165 * 165));
        }
        if (!i) value += 2.3 * (1 - strength);
        if (value > best) {
          best = value;
          winner = i ? { x, y } : null;
        }
      }
      if (winner) {
        counts.ambushes++;
        tactics.trace = { key: "ambushes", tick };
      }
      return winner;
    }
    // A wraith need not stop to charge if an ally is already committed.
    // Let the knight spend a dash against that ally before winding up.
    function press(e, d, tail) {
      if (!e.order || !track || tail) return false;
      const ghost = e.type === "wraith";
      // A rush cannot hit beyond the distance it actually travels.
      // A corner or a second wave can be a better bet than stopping.
      if ((hard || level > 0.44) && e.id % 4 !== 0 && (ghost ? w.stalk : w.reserve) > 0.12) {
        const ghostLimit = 170 - 107 * w.stalk;
        const bruteLimit = 312 - 159 * w.reserve;
        const recent = tick - lastDash < 55 + 30 * w.pursuit;
        if (
          (ghost && (d > ghostLimit || (recent && w.rushDown > 0.35))) ||
          (!ghost && (d > bruteLimit || d < 84 + 42 * w.reserve))
        ) {
          if (!e.shadowing) counts.held++;
          e.shadowing = true;
          return true;
        }
      }
      if (tick - lastDash < 48) return false;
      if (e.pressUntil > tick) return true;
      if (e.pressUntil || w.charge < 0.08) return false;
      if (e.type === "brute" && d > 145 + 90 * w.charge) return false;
      if (e.type === "wraith" && !e.order.evade && e.order.role === "close" && w.charge < 0.48) return false;
      if (e.type === "brute" && d < 111) return false;
      e.pressUntil = tick + Math.round((7 + 56 * w.charge) * level);
      counts.held++;
      return true;
    }
    // A second attacker may hold its wind-up for one beat. Set the
    // deadline only once. New allies cannot keep it waiting indefinitely.
    function wait(e) {
      if (e.holdUntil > tick) return true;
      if (!e.order || e.holdUntil || !track || tick - lastLock > 5 + 17 * w.discipline || w.timing < 0.1)
        return false;
      if (!hard && e.id % 2) return false;
      e.holdUntil = tick + Math.round((8 + 23 * w.timing) * level);
      counts.delayed++;
      return true;
    }
    // Interpolate the offsets at .5, 1 and 1.5 seconds from the
    // sighting. Include the time the pack took to react.
    function forecast(seconds, dx, dy, weight) {
      if (!track.path) return { x: dx, y: dy };
      const t = clamp((seconds + (tick - track.tick) / 60) * 2, 1, 3) - 1;
      const idx = Math.min(1, Math.floor(t)),
        a = t - idx;
      const path = track.path;
      const expected = (i) => path[idx * 2 + i] * (1 - a) + path[idx * 2 + i + 2] * a;
      const blend = 0.4 + 0.6 * weight;
      return { x: dx + (expected(0) - dx) * blend, y: dy + (expected(1) - dy) * blend };
    }
    function lateralAim(e, lead, maximum, seconds) {
      const dx = track.x - e.x,
        dy = track.y - e.y;
      const d = range(dx, dy) || 1;
      const read = memory.samples > 1 ? memory.side * w.memory * level : 0;
      const bias = read * 96;
      const shift = forecast(seconds, track.vx * lead, track.vy * lead, w.forecast);
      const vx = shift.x - (dy * bias) / d,
        vy = shift.y + (dx * bias) / d;
      const k = Math.min(1, maximum / (range(vx, vy) || 1), (0.82 * d) / (range(vx, vy) || 1));
      return { x: dx + vx * k, y: dy + vy * k, read };
    }
    function line(e, fallback, seconds) {
      const delayed = !!e.holdUntil;
      e.shadowing = false;
      e.holdUntil = e.pressUntil = 0;
      lastLock = tick;
      if (!e.order || !track) return fallback;
      const archer = e.type === "cultist";
      const lead =
        (archer ? 0.12 + 1.12 * w.crossfire : 0.08 + 0.9 * w.rush) * (delayed ? 0.65 + 0.8 * w.follow : 1);
      const flight = range(track.x - e.x, track.y - e.y) / (archer ? 274 : 370);
      const point = lateralAim(e, lead, archer ? 153 : 126, seconds + flight);
      if (!probe && tick - lastProbe > 38) {
        const dx = track.x - e.x,
          dy = track.y - e.y,
          d = range(dx, dy) || 1;
        probe = { x: track.x, y: track.y, dx: dx / d, dy: dy / d, until: tick + Math.round(60 * seconds) };
        lastProbe = tick;
      }
      const diff = Math.atan2(point.y, point.x) - fallback;
      const offset = level * clamp(Math.atan2(Math.sin(diff), Math.cos(diff)), -0.94, 0.94);
      if (Math.abs(offset) > 0.08) {
        counts.cuts++;
        if (Math.abs(point.read) > 0.13) counts.reads++;
        tactics.trace = { key: delayed ? "delayed" : "cuts", tick, id: e.id };
        e.led = true;
      } else e.led = false;
      return fallback + offset;
    }
    function split(e) {
      const a = e.aimAngle;
      if (!e.order || !track) return a + 0.34 * e.flank;
      const cross = Math.cos(a) * track.vy - Math.sin(a) * track.vx;
      const side = Math.abs(cross) > 36 ? Math.sign(cross) : e.flank;
      // Place the second line on the runner's side or bracket the
      // projected path. Never change the two rays during the chant.
      return a + (w.anticipate < 0.5 ? side : -side) * (0.24 + 0.38 * Math.abs(2 * w.anticipate - 1));
    }
    function toll(e, fallback) {
      if (!e.order || !track || stride.speed < 40) return fallback;
      const d = forecast(1.4, track.vx, track.vy, w.escape);
      const a = Math.atan2(d.y, d.x) + memory.side * (w.escape - 0.25) * 1.8;
      const change = Math.atan2(Math.sin(a - fallback), Math.cos(a - fallback));
      counts.bends++;
      return fallback + change * level;
    }
    function chorus(e, base) {
      if (!e.order || !track) return base;
      const point = lateralAim(e, 0.2 + 0.91 * w.chorus, 160, 1.45);
      const a = Math.atan2(point.y, point.x) - base;
      return base + level * clamp(Math.atan2(Math.sin(a), Math.cos(a)), -0.68, 0.68);
    }
    // The death volley still has six evenly spaced rays. Its rotation
    // is chosen once, on death, before the warning appears.
    function echo(e, base) {
      if (!track || w.echo < 0.12 || map.blocked(e.x, e.y, track.x, track.y)) return base;
      const p = lateralAim(e, 0.38 + 0.59 * w.echo, 145, 1.45);
      const turn = Math.atan2(p.y, p.x) - base;
      counts.echoes++;
      return base + level * clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -0.84, 0.84);
    }
    function grasp(seconds) {
      if (!track || w.grasp < 0.12) return null;
      const d = forecast(seconds, track.vx * 0.62, track.vy * 0.62, w.grasp);
      const k = level * (0.37 + 1.08 * w.grasp) * Math.min(1, 120 / (range(d.x, d.y) || 1));
      counts.grasps++;
      return { x: clamp(track.x + d.x * k, 22, 938), y: clamp(track.y + d.y * k, 22, 618) };
    }
    return tactics;
  }
  // Work in integer ticks first. Adding radians before wrapping can
  // drop a slow frame at the 2π boundary on long nights.
  function cycle(tick, period, phase) {
    return (((tick + (phase * period) / 8) % period) / period) * (2 * Math.PI);
  }
  return { create, parameters, names, cycle };
});
