/* A reading of the opened pack, never the next draw. Compare the
   actual effects against this knight and the army already on the map.
   Rarity, prices and chances are always left with the dealer. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../balance.js"),
      require("../cards.js"),
      require("./nets.js"),
      require("./trained.js"),
    );
  else root.RoadEmbers = build(root.GRIM, root.GrimCards, root.RoadNets, root.RoadModels);
})(globalThis, function (G, C, Nets, models) {
  "use strict";
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const towers = Object.keys(G.TOWERS);
  function force(k) {
    const arrows = k.dmg * k.rate * (1 + k.sidePower * (k.proj - 1)) * (1 + k.critC * (k.critM - 1));
    return arrows * (1 + k.wrath) * (1 + k.brand * (1 - k.hp / k.maxHp));
  }
  function output(unit) {
    if (!unit || unit.type === "font") return 0;
    const live = C.towerStats(unit);
    return live.rate * live.dmg + live.burnDps;
  }
  // Context is shared by a pack's three or four alternatives. Only
  // commands and results already committed by the player may enter it.
  function situation(s) {
    const q = s.road.current,
      stats = s.stats,
      p = s.player,
      plan = s.forecast,
      n = Math.max(1, s.wave);
    const all = s.towers.concat(s.hand);
    const army = plan.tickets;
    const followers = q.band.reduce((v, b) => v + b.count, 0);
    return [
      +!!s.diff.vengeance,
      (s.wave + 1) / 10,
      +!!q.chief,
      +(s.wave === 0),
      +!!q.called,
      s.lights.filter(Boolean).length / 4,
      s.ashes / 150,
      clamp(s.ashes / s.packCost),
      +!!s.freePacks,
      s.packsThisBuild / 4,
      s.collection.length / 24,
      p.hp / 100,
      p.hp / p.maxHp,
      p.regen,
      +!!p.shieldMax,
      p.revive,
      force(p) / 120,
      p.pierce / 4,
      p.rate / 4,
      p.proj / 4,
      p.critC,
      p.chillSlow,
      p.stormPower,
      p.thorns / 60,
      p.speed / 300,
      p.brand,
      p.wrath,
      all.length / 6,
      all.reduce((v, t) => v + output(t), 0) / 180,
      ...towers.map((id) => (C.item(s, id)?.level || 0) / 5),
      stats.dashes / n / 12,
      stats.hits / n / 6,
      stats.knells / n / 3,
      stats.stolen / n,
      army.length / 150,
      followers / 30,
      ...["brute", "wraith", "cultist", "plague"].map((k) => army.filter((o) => o.type === k).length / 20),
      (plan.watch?.length || 0) / 600,
      ...["power", "storm", "hush"].map((g) => +(q.gift === g)),
      ...["mire", "vent", "echo"].map((g) => +(s.map.climate.field === g)),
      ...(q.prediction || [0, 0, 0]),
    ];
  }
  function effect(s, pull) {
    const { id, rarityIdx } = pull,
      p = s.player;
    const f = C.effect(s, pull),
      k = f.stats ? { ...p, ...f.stats } : p;
    const t = C.item(s, id),
      next = f.tower;
    const vs = C.synergyHints(s, id);
    const matches = vs.filter((a) => a.needs.every((m) => m === id || s.owned[m]));
    const dps = (force(k) - force(p)) / 28;
    const tower = (output(next) - output(t)) / 24;
    const heal = (k.hp - p.hp) / 50;
    const melt = dps + tower;
    return [
      ...G.CARDS.map((c) => +(id === c.id)),
      ...["tower", "weapon", "relic", "consumable"].map((kind) => +(G.CARD[id].kind === kind)),
      rarityIdx / 4,
      (s.owned[id] || 0) / 3,
      +!!t,
      (next?.level || 0) / 5,
      +(next?.level === G.PACK.traitLevel),
      +!!matches.length,
      vs.length / 3,
      dps,
      tower,
      melt,
      (k.pierce - p.pierce) / 3,
      (k.chillSlow - p.chillSlow) * 3,
      k.rate - p.rate,
      k.stormPower - p.stormPower,
      k.brand - p.brand,
      k.wrath - p.wrath,
      heal,
      (k.maxHp - p.maxHp) / 30,
      k.regen - p.regen,
      (k.thorns - p.thorns) / 40,
      +(k.shieldMax > 0 && !p.shieldMax),
      (k.speed - p.speed) / 32,
      k.revive - p.revive,
      (f.ash || 0) / 20,
      +!!f.luck,
      +(f.ash > 0 && s.ashes < s.packCost && s.ashes + f.ash >= s.packCost),
      melt / (1 + s.towers.length),
      melt * (1 - p.hp / p.maxHp),
      (heal + k.revive - p.revive) * (1 - p.hp / p.maxHp),
      melt * +!!s.road.current.chief,
      melt * +!!s.diff.vengeance,
      dps * +!!s.road.current.called,
      (tower * s.ashes) / 150,
    ];
  }
  // The utility is a comparison *within this pack*. Wounds and
  // seconds of danger can move the result even when all three choices
  // usually survive. Preserve the option of taking a risk for later.
  const costs = [0.32, 0.21, 0.07, 0.12, 0.1, 0.1, 0.05, 0.03];
  const forward = models.embers ? Nets.routed(models.embers) : null;
  const lastBell = models.vow ? Nets.routed(models.vow) : null;
  const future = [0, 0, 0, 0, 0, 0, 0, 0, 0.62, 0.08, 0.1, 0.12, 0.08, 0, 0, 0];
  const tonight = [
    "survive",
    "hold the fire",
    "take fewer blows",
    "keep more health",
    "stay out of danger",
    "finish sooner",
    "keep the dead back",
    "thin the crowd",
  ];
  const later = [
    ...tonight,
    "survive the last bell",
    "reach the belfry",
    "keep more fires lit",
    "keep health for Vesper",
    "take fewer blows on the way",
    "weather a bad night",
    "evade the pack",
    "escape a crowd",
  ];
  function deal(s) {
    const pack = s.pack;
    if (!pack || !s.road || pack.length < 2) return null;
    return { context: situation(s), effects: pack.map((pull) => effect(s, pull)) };
  }
  // Only the observations in this open hand are shared. The two
  // predictions come from different networks and different campaigns.
  function read({ context, effects }, infer, weights, reason) {
    const mean = (rows) => rows[0].map((_, i) => rows.reduce((v, r) => v + r[i], 0) / rows.length);
    const avg = mean(effects);
    const outputs = effects.map((e) => Array.from(infer(context.concat(e.map((v, i) => 2 * (v - avg[i]))))));
    const base = mean(outputs);
    const ranked = outputs
      .map((result, index) => {
        const change = result.map((v, i) => v - base[i]);
        const loss = weights.reduce((v, w, i) => v + w * change[i], 0);
        return { index, loss, change };
      })
      .sort((a, b) => a.loss - b.loss || a.index - b.index);
    const [best, next] = ranked;
    const gap = next.loss - best.loss;
    const impact = best.change.map((v, i) => weights[i] * (next.change[i] - v));
    const focus = impact.indexOf(Math.max(...impact));
    return { index: best.index, gap, focus, reason: reason[focus], ranked };
  }
  function compare(s, infer = forward) {
    const hand = infer && deal(s);
    return hand ? read(hand, infer, costs, tonight) : null;
  }
  function forecast(hand, night, near = forward, far = lastBell) {
    if (!hand || !near) return null;
    return {
      now: read(hand, near, costs, tonight),
      // The tenth night is already the last bell. It has no later
      // reward to influence, and never occurs in the long trials.
      late: far && night < 10 ? read(hand, far, future, later) : null,
    };
  }
  function advice(s, near = forward, far = lastBell) {
    return near ? forecast(deal(s), s.wave + 1, near, far) : null;
  }
  return { situation, effect, compare, advice, forecast, ready: !!forward, through: !!lastBell, costs, future };
});
