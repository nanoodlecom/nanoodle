/* What a traveller can see at a fork. No card rolls, hidden future
   layouts, controller identity or seed bits. Read both the promised
   battle and the obligation it leaves at the next great bell. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../balance.js"),
      require("../cards.js"),
      require("./pilgrimage.js"),
      require("./nets.js"),
      require("./trained.js"),
    );
  else root.RoadFates = build(root.GRIM, root.GrimCards, root.BellRoad, root.RoadNets, root.RoadModels);
})(globalThis, function (G, Cards, J, Nets, models) {
  "use strict";
  const codes = ["h", "b", "w", "p", "c"];
  const kinds = ["spire", "frost", "pyre", "gallows", "bell", "font"];
  const gifts = Object.keys(J.gifts);
  const sum = (a, f) => a.reduce((v, x, i) => v + Number(f(x, i)), 0);
  const clip = (x) => Math.min(1, Math.max(0, x));
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const count = (items, f) => items.filter(f).length;
  const scale = (v, k) => Math.min(1.5, v / k);

  function equipment(s) {
    const p = s.player,
      last = s.stats.nights.at(-1);
    const towers = s.towers;
    const live = towers.map(Cards.towerStats);
    const power = sum(live, (t) => t.rate * t.dmg || 0);
    const attack = p.dmg * p.rate * (1 + p.sidePower * (p.proj - 1));
    const level = (k) => towers.find((t) => t.type === k)?.level || 0;
    const countKind = (kind) => count(G.CARDS, (c) => c.kind === kind && Cards.eligible(s, c.id));
    return [
      +!!s.diff.vengeance,
      p.hp / 130,
      p.hp / p.maxHp,
      p.maxHp / 155,
      scale(s.ashes, 190),
      scale(s.ashes / s.packCost, 2),
      s.packCost / 150,
      s.lights.filter(Boolean).length / 4,
      scale(attack, 175),
      p.pierce / 5,
      (p.proj - 1) / 4,
      p.critC,
      (p.speed - 210) / 90,
      +!!p.revive,
      +!!p.shieldMax,
      p.regen / 2,
      p.chillSlow,
      p.brand,
      +!!p.stormEvery,
      power / 285,
      towers.length / 5,
      ...kinds.map((k) => level(k) / 5),
      sum(towers, (t) => t.rarityIdx) / 14,
      countKind("tower") / 6,
      countKind("weapon") / 7,
      countKind("relic") / 6,
      clip((last?.hits || 0) / 5),
      +!!last?.stolen,
      clip((last?.hpLost || 0) / 85),
      clip((last?.volley?.silentTicks || 0) / 480),
      s.stats.snares / (s.wave * 7),
    ];
  }
  // Summary of the next signposts. Never call the floor generator to
  // learn where their walls will fall or the card draft to see a draw.
  function future(s, site) {
    const next = site.exits.map((i) => s.road.sites[site.night][i]);
    const any = (k) => +next.some((p) => p.gift === k);
    return [...gifts.map(any), ...codes.map((k) => +next.some((p) => p.company?.code === k))];
  }
  function features(s, plan) {
    const { forecast: f, site, map, survey: q, band, passed, gift } = plan;
    const { watch: w } = f;
    const fire = map.fires[w.id];
    const scaleD = (p) => gap(p, fire) / 525;
    const watchGate = f.doors[w.edge];
    const ranks = f.tickets.filter((t) => t.type !== "thief");
    const clash = ranks.filter((t) => Math.abs(t.arrive - w.arrive) < 3 * 60);
    const guard = map.seats.map(scaleD).sort((a, b) => a - b);
    const height = site.night;
    const first = ranks.find((t) => t.company === site.id && t.leader);
    const crowd = (type) => count(ranks, (t) => t.type === type);
    const near = (t) => t.edge === w.edge && !t.ring;
    const debt = passed ? [...s.road.shadows, passed] : s.road.shadows;
    const routes = map.approaches();
    const before = plan.council;
    const distance = gap(map.circle, fire);
    const debtType = (k) => count(debt, (b) => b.code === k);
    const upcoming = site.night <= 5 ? 5 : 10;
    const armor = +w.armored;
    const threat = sum(ranks, (t) => G.ENEMIES[t.type].hp * (1 + Number(t.elite)));
    const angle = w.path.filter((p) => map.blocked(map.circle.x, map.circle.y, p.x, p.y)).length;
    return [
      ...equipment(s),
      height / 10,
      (upcoming - height) / 4,
      +!!plan.called,
      ...gifts.map((k) => +(gift === k)),
      ...codes.map((k) => +(site.company.code === k)),
      ...codes.map((k) => +band.some((b) => b.code === k)),
      ...codes.map((k) => +(passed?.code === k)),
      ...codes.map((k) => debtType(k) / 3),
      debt.length / 4,
      sum(band, (b) => b.count) / 17,
      sum(debt, (b) => b.count) / 32,
      ...["vent", "mire", "echo"].map((k) => +(map.field.kind === k)),
      ranks.length / 180,
      f.breaches / 28,
      threat / 6700,
      count(ranks, (t) => t.elite) / 19,
      ...["cultist", "brute", "husk", "wraith", "plague"].map((k) => crowd(k) / (k === "husk" ? 90 : 32)),
      f.busy[0].total / ranks.length,
      watchGate.total / ranks.length,
      q.walls / 96,
      q.high,
      q.core,
      q.gain,
      q.value,
      q.dead / 12,
      q.jams / 30,
      q.detour / 2,
      q.lengths[w.edge] / 640,
      q.lengths[f.first] / 640,
      q.longest / 720,
      sum(f.doors, (d, i) => d.total * q.lengths[i]) / (640 * ranks.length),
      q.walks[w.id] / 600,
      distance / 436,
      w.length / 470,
      armor,
      angle / w.path.length,
      guard[0],
      guard[1],
      count(map.seats, (p) => gap(fire, p) < 245) / 4,
      Math.min(...w.path.map((p) => gap(p, map.circle))) / 360,
      count(routes[w.edge], (p) => gap(p, fire) < 230) / routes[w.edge].length,
      count(w.path, (p) => map.field.contains(p)) / w.path.length,
      (w.arrive - first.arrive) / 210,
      ...[0, 1, 2, 3].map((i) => +((first.edge - w.edge + 4) % 4 === i)),
      clash.length / 55,
      count(clash, near) / 24,
      count(clash, (t) => t.ring) / 10,
      count(clash, (t) => t.elite) / 7,
      ...["wraith", "brute", "cultist"].map((k) => count(clash, (t) => t.type === k) / 15),
      // Same geometric tower problem shown in the two previews.
      before?.regret || 0,
      before?.guarantee || 0,
      (before?.split || 0) / 535,
      ...future(s, site),
    ];
  }
  // Shared public valuation used by the original simulated player.
  // One observation among many. Its picks are never training labels.
  const number = (s, k) => s.towers.filter((t) => t.type === k).reduce((sum, t) => sum + t.level, 0);
  function strength(s, band) {
    if (!band) return 0;
    const power = {
      w: 1.25 - 0.16 * number(s, "bell") - 0.05 * number(s, "frost"),
      b: 1.06 - 0.09 * number(s, "gallows") - 0.06 * s.player.pierce,
      h: 0.82 - 0.11 * number(s, "pyre") - 0.06 * number(s, "spire"),
      c: 1.17 - 0.06 * number(s, "frost") - 0.05 * number(s, "gallows"),
      p: 1.08 - 0.09 * number(s, "pyre") - 0.06 * s.player.pierce,
    };
    return Math.max(0.16, power[band.code]);
  }
  function reward(s, gift) {
    const p = s.player;
    const missing = p.maxHp - p.hp;
    const value = {
      guard: Math.min(1.65, 0.045 * missing),
      forge: 1.19,
      coin: 1.11 - Math.min(0.51, s.ashes / 220),
      relic: s.owned.ward && s.owned.chalice ? 0.56 : 1.09,
      rampart: s.towers.length < 3 ? 1.16 : 0.86,
      steel: 1.04,
      power: 0.3 + Math.min(0.63, 0.17 * s.towers.length),
      storm: 0.48 + Math.min(0.59, p.dmg * p.rate * 0.0045),
      hush: 0.69,
    };
    return value[gift] || 0;
  }
  function cost(s, plan, depth = 1) {
    const { gift, site, passed, forecast } = plan;
    let score = reward(s, gift) - strength(s, passed) * 0.88 - strength(s, site.company) * 0.28;
    if (forecast) {
      const danger = forecast.watch;
      if (danger) {
        const nearest = plan.map.seats.filter((pt) => Math.hypot(pt.x - danger.x, pt.y - danger.y) < 245);
        const weight = s.lights.filter(Boolean).length === 1 ? 2.1 : 1;
        score += weight * (nearest.length * 0.21 - (0.32 * plan.survey.walks[danger.id]) / 560);
      }
      score += 0.23 * (plan.survey.high - plan.survey.core) + 0.26 * plan.survey.value;
      if (plan.map.field.kind === "vent") score -= 0.09;
      if (plan.map.field.kind === "echo" && s.towers.length >= 3) score += 0.09;
    }
    if (depth && site.exits.length === 2) {
      const exits = site.exits.map((j) => s.road.sites[site.night][j]);
      const future = exits.map((item, j) =>
        cost(s, { site: item, gift: item.gift, passed: exits[1 - j].company }, depth - 1),
      );
      score += 0.52 * Math.max(...future);
    }
    return score;
  }
  const forward = models.fates && Nets.routed(models.fates);
  const weights = [0.54, 0.16, 0.13, 0.1, 0.07];
  // Inputs are either knowable now, or a contrast with the other
  // three choices on this exact morning. No peeking at a pack, a
  // future board or the step the player is going to take.
  function prepare(s, plan) {
    const x = features(s, plan);
    const danger = plan.prediction || [0, 0, 0];
    const value = Number(cost(s, plan, 2).toFixed(4));
    // Same public measures as fit_fates.forward_inputs. Being short
    // of flame, health or damage changes the value of taking a gift.
    const attack = x[8],
      defense = x[19],
      call = x[38],
      fight = x[69],
      debt = x[70];
    const dark = 1 - x[7],
      injury = clip(1 - x[1] * 1.3);
    const extras = [
      (1 - value * 0.45) * 1.6,
      ...danger.map((v) => v * 4.5),
      call * 1.45,
      call * dark,
      call * x[37],
      call * injury * 2,
      call * x[0],
      (1 - call) * x[43] * injury * 4,
      0.6 * x[71],
      x[44],
      x[74],
      4 * fight,
      4 * debt,
      3 * (debt - fight),
      dark * dark * x[97] * 3,
      dark * x[105] * 3,
      attack * fight,
      defense * fight,
      defense * x[73],
      1.6 * x[45],
      (x[42] + x[44]) * (1 - attack),
      (x[40] + x[47]) * (1 - attack),
      (x[39] + x[46]) * (1 - defense),
      0.4 * x[41],
      x[100] * 3,
      x[93] * 4,
      x[113] * 5,
    ];
    return { shared: x.slice(0, 38), choice: x.slice(38).concat(extras) };
  }
  function centered(rows) {
    const mean = rows[0].map((_, j) => rows.reduce((v, row) => v + row[j], 0) / rows.length);
    return rows.map((x) => x.map((v, i) => v - mean[i]));
  }
  // Preserve object identity when a viewer, play study or player
  // asks which of the visible plans the Double would choose.
  function compare(s, offers = s.road.offers, infer = forward) {
    if (!infer || offers.length !== 2 || !offers.every((o) => o.early)) return null;
    const plans = offers.flatMap((o) => [o, o.early]);
    const blocks = plans.map((plan) => prepare(s, plan));
    const options = centered(blocks.map((row) => row.choice));
    const results = blocks.map((row, i) => Array.from(infer(row.shared.concat(options[i]))));
    const rows = centered(results).map((change, i) => ({
      plan: plans[i],
      cost: weights.reduce((t, w, j) => t + w * change[j], 0),
      tonight: change[4],
      theft: change[5],
      bell: change[8],
      fall: change[0],
      change,
    }));
    return recommendations(rows);
  }
  // A player pursuing an ending can rule out either ringing early or
  // taking the gift. Keep all four centered predictions from that dawn.
  function restrict(reading, early) {
    return recommendations(reading.rows.filter((r) => !!r.plan.called === early));
  }
  function recommendations(rows) {
    const best = rows.reduce((a, b) => (a.cost <= b.cost ? a : b));
    const tonight = rows.reduce((a, b) => (a.tonight <= b.tonight ? a : b));
    return { rows, best: best.plan, tonight: tonight.plan };
  }
  return { features, prepare, compare, restrict, cost, reward, strength, weights, ready: !!forward };
});
