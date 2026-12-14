/* Set the assault *before* the player sets a tower. The envelope belongs
   to the chosen difficulty, night and road. The director can vary the
   floor, concentration and timing inside it. A forecast is a commitment. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../balance.js"),
      require("../cards.js"),
      require("../procession.js"),
      require("./pilgrimage.js"),
      require("./nets.js"),
      require("./trained.js"),
      require("./masonry.js"),
      require("./survey.js"),
      require("./council.js"),
      require("./raid.js"),
      require("./stratagem.js"),
      require("./grounds.js"),
      require("./fates.js"),
    );
  else
    root.RoadChapter = build(
      root.GRIM,
      root.GrimCards,
      root.Procession,
      root.BellRoad,
      root.RoadNets,
      root.RoadModels,
      root.RoadMasonry,
      root.RoadSurvey,
      root.RoadCouncil,
      root.RoadRaid,
      root.RoadStratagem,
      root.RoadGrounds,
      root.RoadFates,
    );
})(globalThis, function (G, Cards, March, Journey, Nets, Models, Ground, Survey, Council, Raid, Strategy, Grounds, Fates) {
  "use strict";
  const draw = Nets.draw(Models.masonry);
  const read = Nets.routed(Models.director);
  const clamp = (x, l = 0, h = 1) => Math.min(h, Math.max(l, x));
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const total = (a, f) => a.reduce((v, item, i) => v + f(item, i), 0);
  const tickLength = 60;
  const ranks = ["Measured", "Crossfire", "Surge", "Encirclement"];
  function field(map, forecast) {
    const kind = map.climate.field;
    const radius = kind === "echo" ? 27 : kind === "vent" ? 57 : 64;
    const marks = [];
    const far = (p, a, r) => a.every((o) => gap(p, o) > r);
    const can = (p) =>
      gap(p, map.circle) > 149 &&
      far(p, map.seats, kind === "echo" ? 80 : 53) &&
      far(p, map.fires, 83) &&
      far(p, map.gates, 91) &&
      far(p, marks, 145) &&
      map.open(p.x, p.y, 20) &&
      !map.fog(p.x, p.y);
    if (kind !== "none") {
      const paths = map.approaches();
      // Put seals in view of actual traffic, never under a gate,
      // the central crossing, a high perch or a returning flame.
      const busy = forecast.busy.map((g) => g.side);
      const order = [...busy, ...[0, 1, 2, 3].filter((i) => !busy.includes(i))];
      for (const side of order) {
        if (marks.length === 2) break;
        const line = paths[side];
        let best = Infinity,
          point;
        for (const m of line) {
          const f = kind === "echo" ? 60 : 0;
          for (const [a, b] of f
            ? [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
              ]
            : [
                [0, 0],
                [-0.6, 0],
                [0.6, 0],
                [0, 0.6],
                [0, -0.6],
              ]) {
            const x = Math.floor((m.x + a * (f || 40)) / 40) * 40 + 20,
              y = Math.floor((m.y + b * (f || 40)) / 40) * 40 + 20;
            const p = { x, y };
            const value = Math.abs(gap(p, map.circle) - 196) + Math.abs(gap(p, m) - f) * 1.2;
            if (value < best && can(p)) {
              point = p;
              best = value;
            }
          }
        }
        if (point) marks.push(point);
      }
      if (!marks.length) {
        for (let r = 1; r < 15; r++)
          for (let c = 1; c < 23; c++) {
            const p = March.foot(c, r);
            if (marks.length < 2 && can(p)) marks.push(p);
          }
      }
    }
    const period = 6 * tickLength;
    return {
      kind,
      marks,
      radius,
      period,
      contains: (p) => marks.some((o) => gap(p, o) <= radius),
      remaining: (tick, i) => ((i ? 3 : 6) * tickLength + period - (tick % period)) % period,
    };
  }
  function trap(s, api) {
    const land = s.map.field;
    if (land.kind !== "vent") return;
    for (const [i, spot] of land.marks.entries()) {
      const left = land.remaining(s.tick, i);
      if (left === 60) api.cue("crack", spot);
      if (left) continue;
      api.ring(spot, land.radius, "#ff874c", 0.3);
      api.burst(spot, "#ff9535", 10);
      api.cue("pyre", spot, { r: land.radius });
      for (const e of s.enemies)
        if (!e.dead && gap(e, spot) <= land.radius + e.r * 0.4) {
          api.hurt(e, 24 + s.wave * 6, "Cinder vent", { silent: true });
        }
      if (gap(s.player, spot) <= land.radius) api.takeHit(8, "Cinder vent", null, spot);
    }
  }

  function campaignSize(s, site, settings) {
    if (settings.density != null) return settings.density;
    const n = site.night;
    return n < 2 ? 0 : s.diff.vengeance ? (n < 4 ? 1 : n < 7 ? 2 : 3) : n < 4 ? 0 : 1;
  }

  // A company is a real file in the score. An abandoned one retains its
  // exact troop count and identity when it answers the bell at the boss.
  function assault(s, offer, map, pattern, random, settings) {
    const { site, band, chief } = offer,
      night = site.night;
    const density = campaignSize(s, site, settings);
    const spec = G.waveSpec(night),
      turn = random() < 0.5 ? -1 : 1,
      first = Math.floor(4 * random());
    const files = [];
    for (const [i, [sec, side, rank]] of spec.ranks.entries()) {
      let start = sec,
        edge = side;
      if (!chief && night > 1) {
        if (pattern === 1 && i % 3 === 1 && side !== 4) edge = 2;
        if (pattern === 2 && i > 0 && i % 3 === 0) start = Math.max(2, sec - 1);
        if (pattern === 3 && i % 4 === 1 && side !== 4) edge = (1 + Math.floor(i / 4)) % 4;
      }
      files.push([start, edge, rank]);
    }
    const call = chief ? (night === 5 ? [16, 20, 24] : [28, 32, 36, 40]) : [Math.max(4, spec.thief.entry - 2)];
    for (const [i, company] of band.entries()) {
      const door = (i + pattern + 1) % 4;
      files.push([call[i], door, company.code.repeat(company.count), company.id]);
    }
    // Equal schedules of reinforcements at a given density. Which side
    // they take and whether they arrive with a column are live decisions.
    for (let i = 0; i < density; i++) {
      const t = Math.round(((i + 1) * spec.duration) / (density + 1));
      const group = night < 3 ? "hhc" : night === 3 ? "hww" : ["bhhc", "hwwc", "hppc"][i % 3];
      files.push([t + (pattern === 2 ? 0 : 0.5), (i + pattern) % 4, group]);
    }
    let thief = null;
    if (spec.thief) {
      const candidates = [];
      for (const [i, door] of map.gates.entries())
        for (const [j, fire] of map.fires.entries()) {
          const d = gap(door, fire);
          if (!s.lights[j] || d < 138 || d > 470) continue;
          // Choose a second front, sometimes a shielded approach, never
          // an extinguished fire. The flight preview is the committed path.
          const other = (i - first + 4) % 4;
          const weight = (other === 2 ? 1 : other === 0 ? 0 : 0.6) + random() * 1.4;
          candidates.push({ i, j, weight });
        }
      const pick = candidates.sort((a, b) => b.weight - a.weight)[0];
      thief = { i: pick.i, j: pick.j };
    }
    return { first, turn, thief, pattern, density, ranks: files, elites: density };
  }

  // Only information available at dawn. No peek at this night's pack,
  // at future towers or at the player's next inputs.
  function features(s, plan) {
    const { forecast: v, survey: a, site, assault: q, gift, map } = plan;
    const night = site.night,
      p = s.player;
    const dps = total(s.towers, (t) => {
      const w = Cards.towerStats(t);
      return w.dmg ? w.dmg * w.rate : 0;
    });
    const order = [...v.busy].sort((a, b) => b.total - a.total);
    const spec = G.waveSpec(night);
    const flights = v.watch?.length || 0;
    const prev = s.stats?.nights?.at(-1);
    return [
      night / 10,
      +!!spec.boss,
      +!!s.diff.vengeance,
      q.density / 3,
      v.tickets.filter((o) => o.type === "wraith").length / 44,
      v.tickets.filter((o) => o.type === "cultist").length / 36,
      q.pattern === 1 ? 1 : 0,
      q.pattern === 2 ? 1 : 0,
      q.pattern === 3 ? 1 : 0,
      v.tickets.length / 180,
      v.breaches / 36,
      order[0].total / v.tickets.length,
      order.length / 4,
      total(order, (o) => o.total * a.lengths[o.side]) / (v.tickets.length * 640),
      a.lengths[v.first] / 640,
      (v.watch ? a.walks[v.watch.id] : 0) / 640,
      flights / 470,
      a.gain,
      a.fixed,
      a.core,
      a.high,
      a.worst,
      a.focus,
      a.value,
      a.pressure[v.first],
      a.dead / 12,
      a.jams / 32,
      a.walls / 90,
      a.detour / 2,
      +(map.climate.field === "mire"),
      +(map.climate.field === "echo"),
      +(map.climate.field === "vent"),
      +["power", "storm", "hush"].includes(gift),
      +["coin", "forge"].includes(gift),
      s.towers.length / 6,
      dps / 190,
      total(s.towers, (t) => t.level) / 20,
      (p.dmg * p.rate * (1 + p.sidePower * (p.proj - 1))) / 180,
      p.pierce / 5,
      p.speed / 300,
      +!!p.revive,
      +!!p.shieldMax,
      p.regen / 2,
      s.ashes / 150,
      s.lights.filter(Boolean).length / 4,
      prev ? clamp(prev.hits / 6) : 0,
      prev ? +!!prev.stolen : 0,
      prev ? clamp(prev.sec / 65) : 0,
    ];
  }
  function level(s, plan, settings) {
    const a = plan.survey,
      n = plan.site.night;
    const prediction = settings.director !== false ? Array.from(read(plan.features)) : null;
    plan.prediction = prediction;
    const prev = s.road.current;
    const varied = prev
      ? 0.12 * +(prev.assault.first !== plan.assault.first) +
        0.11 * +(prev.assault.pattern !== plan.assault.pattern) +
        0.12 * clamp(gap(prev.map.circle, plan.map.circle) / 180)
      : 0;
    const safety = Math.max(0, a.longWalk - 675) * 0.006 + Math.max(0, a.longest - 720) * 0.011;
    let fit = 0;
    if (prediction) {
      const [crowd, risk, theft] = prediction;
      const target = 0.28 + 0.014 * n + (s.diff.vengeance ? 0.09 : 0);
      fit = -Math.abs(crowd - target) * 3.4 - Math.abs(risk - (s.diff.vengeance ? 0.5 : 0.25)) * 1.4;
      if (!plan.chief) fit -= 1.3 * Math.abs(theft - (s.diff.vengeance ? 0.38 : 0.18));
    }
    const trade = settings.council === false || plan.called ? 0 : Council.quality(s, plan);
    return a.merit + varied - safety + fit + trade;
  }
  function choices(s, offer, settings = {}, only = null) {
    const { site } = offer;
    const list = [];
    const terrain = G.rng(site.seed ^ 0x31e16734);
    const count = only == null ? settings.samples || 8 : only + 1;
    for (let i = 0; i < count; i++) {
      const seed = (site.seed ^ Math.imul(i + 7, 0x61e42391)) >>> 0;
      const style = site.night === 1 ? 0 : (i + (seed >>> 24)) % 4;
      const z = settings.uniform
        ? Array.from({ length: Ground.size }, () => terrain() * 2 - 1)
        : Ground.controls(draw(terrain));
      if (only != null && i !== only) continue;
      const map = Ground.create(site, z, seed);
      const survey = Survey.read(map);
      const march = assault(s, offer, map, style, G.rng(seed), settings);
      const omen = { id: "road", ...Journey.fields[map.climate.field] };
      const plan = { ...offer, map, assault: march, omen, survey, proposal: i };
      plan.forecast = March.score(
        { seed: s.seed, map, lights: s.lights, diff: s.diff, hunt: s.hunt, omen, road: { current: plan } },
        site.night,
      );
      map.field = field(map, plan.forecast);
      plan.features = features(s, plan);
      if (only == null) plan.score = level(s, plan, settings);
      list.push(plan);
    }
    return list;
  }
  // One voluntary trade. Relinquish the gift to call the other file
  // here while it's still mortal. The floor and thief stay the same.
  function ringNow(s, plan) {
    const b = plan.passed;
    const group = [
      G.waveSpec(plan.site.night).thief.entry + 2,
      (plan.assault.pattern + 3) % 4,
      b.code.repeat(b.count),
      b.id,
    ];
    const alternate = {
      ...plan,
      called: b,
      passed: null,
      gift: null,
      band: [...plan.band, b],
      assault: { ...plan.assault, ranks: [...plan.assault.ranks, group] },
    };
    alternate.forecast = March.score(
      {
        seed: s.seed,
        map: plan.map,
        lights: s.lights,
        diff: s.diff,
        hunt: s.hunt,
        omen: plan.omen,
        road: { current: alternate },
      },
      plan.site.night,
    );
    alternate.features = features(s, alternate);
    return alternate;
  }
  function restoreOrder(s, plan, saved) {
    if (!saved) return plan;
    const order = Raid.options(s, plan).find((o) => o.form === saved.form && o.i === saved.i && o.j === saved.j);
    if (!order) throw Error("Invalid thief order");
    return Raid.propose(s, plan, order);
  }
  function build(s, settings = {}) {
    const mix = Strategy.habits(s, settings);
    const sites = Journey.options(s);
    const anticipate = !settings.landscape && settings.grounds !== false && Grounds.ready;
    const together = sites.length === 2 && anticipate && settings.pairs !== false;
    function lock(plan) {
      if (plan.passed && !plan.early) {
        plan.early = ringNow(s, plan);
        plan.early.score = level(s, plan.early, settings);
      }
      return plan;
    }
    const lists = sites.map((offer) => {
      // Exclude weak static layouts first, before the thief responds.
      const list = choices(s, offer, settings).sort((a, b) => b.score - a.score);
      const three =
        anticipate || settings.landscape || settings.plans || (offer.site.company && settings.raids !== false);
      const candidates = list.slice(0, three ? 3 : 1).map((o) => {
        const reply = Strategy.choose(s, o, mix, settings);
        if (reply === o) return o;
        reply.features = features(s, reply);
        reply.score = level(s, reply, settings) + (reply.strategy?.quality || 0);
        return reply;
      });
      candidates.sort((a, b) => b.score - a.score);
      if (!anticipate || candidates.length !== 3) {
        settings.plans?.(list, candidates);
        const plan = settings.landscape?.(s, candidates) ?? candidates[0];
        return [{ plan: lock(plan), score: 0 }];
      }
      const menu = candidates.map((plan) => Grounds.offer(s, plan));
      const decision = Grounds.choose(menu);
      settings.plans?.(list, candidates, decision);
      const { index, scores } = decision;
      if (!together) return [{ plan: lock(candidates[index]), score: scores[index] }];
      // Retain just the maps that can win a comparison across the fork.
      return candidates
        .map((plan, i) => ({ plan, score: scores[i] }))
        .filter((o) => o.score >= scores[index] - 0.024)
        .sort((a, b) => b.score - a.score)
        .map((o) => ({ ...o, plan: lock(o.plan) }));
    });
    if (!together) return lists.map((row) => row[0].plan);
    const compare = settings.fates !== false && Fates.ready ? (pair) => Fates.compare(s, pair) : null;
    return Grounds.comparePairs(lists[0], lists[1], compare);
  }
  return { build, choices, field, features, trap, ranks, ringNow, restoreOrder, formation: Strategy.formation };
});
