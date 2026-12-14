/* The simulated pilgrim reads the same two offers a player sees. Its
   lookahead values future destinations, never future layouts or packs.
   Also works in replay tools in a browser. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../../balance.js"),
      require("../tactician.js"),
      require("../bot.js"),
      require("../../hunt/knight.js"),
      require("../../road/cords.js"),
      require("../../road/council.js"),
      require("../../road/calls.js"),
      require("../../road/embers.js"),
      require("../../road/fates.js"),
      require("../../road/footwork.js"),
      require("../../road/garrison.js"),
      require("../../road/chains.js"),
    );
  else
    root.RoadPlayer = build(
      root.GRIM,
      root.Tactician,
      root.TestPlayer,
      root.ParticleKnight,
      root.RoadCords,
      root.RoadCouncil,
      root.RoadCalls,
      root.RoadEmbers,
      root.RoadFates,
      root.RoadFootwork,
      root.RoadGarrison,
      root.RoadChains,
    );
})(globalThis, function (G, T, B, weights, Cords, Council, Calls, Embers, Fates, Feet, Garrison, Chains) {
  "use strict";
  // Extend the frozen knight only on the new terrain. Never inspect a
  // target before a rope is drawn, nor a hazard before its warning.
  function readGround(s, defending, period) {
    const p = s.player;
    const hazards = [];
    const field = s.map.field;
    if (field?.kind === "vent") {
      for (const [i, spot] of field.marks.entries()) {
        const time = field.remaining(s.tick, i);
        if (time <= 60) hazards.push({ time: time / 60, spot });
      }
    }
    if (!s.cords?.length && !hazards.length) return null;
    const danger = (q, t) =>
      hazards.some((h) => Math.hypot(q.x - h.spot.x, q.y - h.spot.y) < field.radius + 8 && h.time < t);
    const rope = s.cords?.map((c) => ({ c, d: Cords.distance(c, p) })).sort((a, b) => a.d - b.d)[0];
    return (q, jump) => {
      let v = danger(q, period + 0.12) ? -5 : danger(q, 0.53) ? -1 : 0;
      if (!rope) return v;
      const future = Cords.distance(rope.c, q);
      let cut = future <= 21;
      if (jump)
        for (let i = 1; !cut && i < 5; i++)
          cut = Cords.distance(rope.c, { x: p.x + ((q.x - p.x) * i) / 5, y: p.y + ((q.y - p.y) * i) / 5 }) < 20;
      const close = Math.min(1, 149 / rope.d);
      v += Math.max(-1, Math.min(1, (rope.d - future) / 42)) * (defending ? 0.66 : 1.67) * close;
      if (cut) v += defending ? 1.8 : 3.4;
      return v;
    };
  }
  function respond(s, defending, period) {
    const ground = readGround(s, defending, period),
      call = s.hunt?.call;
    const reply = call?.reply ? Calls.reply(s, call.reply) : null;
    if (!reply) return ground;
    if (!ground) return reply;
    return (q, jump) => ground(q, jump) + reply(q, jump);
  }
  // Take only the suggestions a human receives on selecting a tower.
  // When there is no second mark, all three policies follow the skull.
  function suggest(kind) {
    return (s, t) => {
      const [crowd, guard] = Council.advise(s, t);
      if (!guard || kind === "crowd") return crowd;
      if (kind === "guard") return guard;
      const sentries = s.towers
        .filter((o) => o !== t && o.type !== "font")
        .filter((o) => Council.forecast(s, o, o).coverage >= 0.5);
      return sentries.length || t.type === "pyre" ? crowd : guard;
    };
  }
  function prefer(s, usual) {
    return commitment(Embers.advice(s), s.wave + 1, usual);
  }
  function commitment(advice, night, usual) {
    if (!advice) return usual;
    const { now, late } = advice;
    const gap = (report, i) => report.ranked.find((o) => o.index === i).loss - report.ranked[0].loss;
    // A narrow advantage in a single fight isn't a reason to give
    // up an entire build. Leave the last draft to the last fight.
    const threshold = night <= 3 ? 0.05 : 0.024;
    if (night === 10 || gap(now, usual) >= threshold) return now.index;
    if (late && gap(late, usual) >= 0.035 && gap(now, late.index) < threshold) return late.index;
    return usual;
  }
  const profiles = {
    skull: { terrain: readGround, suggest: suggest("crowd") },
    flame: { terrain: readGround, suggest: suggest("guard") },
    mixed: { terrain: readGround, suggest: suggest("mixed") },
    reader: { terrain: readGround },
    double: {
      terrain: respond,
      purchase: T.packFirst,
      prefer,
      footwork: Feet.ready ? Feet.select : null,
      reconsider: Garrison.ready ? Garrison.reconsider : null,
      chain: Chains?.ready ? Chains.advise : null,
    },
    counsel: { terrain: readGround, prefer },
    patient: { terrain: readGround, every: 18 },
    touch: { terrain: readGround, every: 18, auto: true },
    adept: {},
    step: { every: 18 },
    veteran: { motion: "counter" },
    walker: { motion: "pilgrim" },
    guard: { motion: "counter", layout: "core" },
    easy: { motion: "pilgrim", layout: "core", noWalls: true },
    auto: { auto: true },
    slow: { auto: true, every: 22 },
    keep: { stationary: true },
    center: { layout: "core" },
    towers: { layout: "perches" },
    bare: { noWalls: true },
    neglect: { ignoreFire: true },
    blind: { layout: "core", noWalls: true, ignoreFire: true },
  };
  // Matched controls for whole journeys. Retain the same ash policy and
  // the same information available at each decision for every comparison.
  profiles.tonightOnly = {
    ...profiles.double,
    prefer: (s, usual) => commitment(Embers.advice(s, undefined, null), s.wave + 1, usual),
  };
  profiles.noReply = { ...profiles.double, terrain: readGround };
  profiles.unaided = { ...profiles.reader, purchase: T.packFirst };
  const { cost, reward, strength } = Fates;
  function choose(s, style = "read", observe) {
    const list = s.road.offers;
    if (list.length === 1) return list[0];
    if (style === "counsel" || style === "silence" || style === "choir") {
      const all = Fates.compare(s);
      if (all) {
        const reading = style === "counsel" ? all : Fates.restrict(all, style === "silence");
        observe?.(reading);
        return reading.best;
      }
      if (style !== "counsel") throw Error("An ending trial needs all four forecasts");
      style = "careful";
    }
    const at = { left: 0, right: 1, random: +(G.rng(s.seed ^ Math.imul(s.wave, 0x734e7b3))() >= 0.5) }[style];
    if (at != null) return list[at];
    const value = (o) => (style === "greed" ? reward(s, o.gift) : cost(s, o, 2));
    const choice = value(list[1]) > value(list[0]) ? list[1] : list[0];
    if (style === "early") return choice.early;
    if (style === "careful" && reward(s, choice.gift) < 0.83 && strength(s, choice.passed) > 0.72)
      return choice.early;
    return choice;
  }
  function create(profile = "adept", route = "read", config = {}) {
    let control;
    if (B.profiles.includes(profile) && !Object.hasOwn(profiles, profile))
      control = {
        interval: B.interval(profile),
        build: (s) => B.build(s, profile),
        steer: (s) => B.steer(s, profile),
      };
    else {
      if (!Object.hasOwn(profiles, profile)) throw Error("Unknown controller " + profile);
      control = T.create({ weights, recover: true, ...profiles[profile], ...config });
    }
    return { ...control, choose: (s, observe) => choose(s, route, observe) };
  }
  return { profiles, create, choose, cost, respond, commitment };
});
