/* A road checkpoint describes the last quiet moment before battle.
   No physics bodies, closures, clocks, DOM state or saved model weights.
   A new engine can also fork a checkpoint for paired simulation trials. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../balance.js"),
      require("../cards.js"),
      require("./pilgrimage.js"),
      require("./chapter.js"),
    );
  else root.RoadLedger = build(root.GRIM, root.GrimCards, root.BellRoad, root.RoadChapter);
})(globalThis, function (G, Cards, Journey, Chapter) {
  "use strict";
  const version = 1;
  const counters = [
    "time",
    "waveTime",
    "tick",
    "kills",
    "streak",
    "packsOpened",
    "packsThisBuild",
    "dryPacks",
    "freePacks",
    "bonusCards",
    "bonusLuck",
    "packCost",
    "freeBarriers",
    "ashes",
  ];
  const check = (v) => {
    if (!v) throw Error("Invalid Bell Road checkpoint");
  };
  const index = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
  const mask = (lights) =>
    Array.isArray(lights) &&
    lights.length === 4 &&
    lights.every((x) => typeof x === "boolean") &&
    lights.some(Boolean);
  const take = (obj, keys) => Object.fromEntries(keys.map((k) => [k, obj[k]]));
  function save(s, draws, nextId, history = []) {
    if (!s.road || !["build", "road"].includes(s.phase)) return null;
    const { body, ...player } = s.player;
    const here = s.road.current;
    return JSON.stringify({
      version,
      seed: s.seed,
      difficulty: s.difficulty,
      horde: s.horde,
      phase: s.phase,
      wave: s.wave,
      figures: take(s, counters),
      player,
      draws,
      nextId,
      charge: s.knell.charge,
      memory: s.hunt?.memory,
      reward: s.reward,
      lights: s.lights,
      stats: s.stats,
      collection: s.collection,
      hand: s.hand,
      towers: s.towers.map((t) => take(t, ["type", "rarityIdx", "level", "x", "y", "faceA"])),
      walls: s.map.barriers.map((b) => take(b, ["c", "r", "hp", "free", "fresh"])),
      rubble: Array.from(s.map.blocks.values())
        .filter((b) => b.kind === "rubble")
        .map((b) => [b.c, b.r, b.hp]),
      track: s.road.track,
      mark: s.road.mark,
      layouts: s.road.layouts,
      draft: s.road.draft,
      arrival: s.road.arrival,
      current: take(here, ["proposal", "features", "score", "prediction", "council", "raid", "strategy"]),
      history,
    });
  }
  // Even a locally modified slot may only carry plain counters and short
  // labels. Map art, node names and card markup always come from game data.
  function parse(text) {
    check(typeof text === "string" && text.length <= 200000);
    const safe = (s) =>
      typeof s === "string" &&
      /^[a-zA-Z0-9 ×+.,’·\-]*$/.test(s) &&
      s.length < 96 &&
      !Object.hasOwn(Object.prototype, s);
    const d = JSON.parse(text, (k, v) => {
      check(safe(k));
      if (typeof v === "string") check(safe(v));
      if (typeof v === "number") check(Number.isFinite(v));
      return v;
    });
    check(d?.version === version && index(d.seed, 0xffffffff) && Object.hasOwn(G.DIFFS, d.difficulty));
    check(["classic", "hunt"].includes(d.horde) && ["build", "road"].includes(d.phase));
    check(index(d.wave, 9) && d.track.length === d.wave + +(d.phase === "build") && d.track.length >= 1);
    check(d.stats.nights.length === d.wave && mask(d.lights) && mask(d.arrival));
    check(index(d.draws, 5000) && index(d.nextId, 10000) && index(d.current.proposal, 63));
    check(index(d.collection.length, 120) && d.collection.length === d.figures.packsOpened);
    check(d.towers.length + d.hand.length <= G.PACK.maxFieldTowers && d.walls.length <= G.TERRAIN.barrierMax);
    if (d.layouts != null) {
      check(d.phase === "road" && Object.keys(d.layouts).length <= 2);
      for (const [site, posts] of Object.entries(d.layouts)) {
        check(/^(?:[2-9]|10)\.[0-3]$/.test(site));
        check(Array.isArray(posts) && posts.length === d.towers.length);
        for (const p of posts) check(Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
      }
    }
    check(d.reward == null || ["doors", "blood", "bell"].includes(d.reward));
    check(!d.draft || ["weapon", "relic", "tower"].includes(d.draft));
    check(Array.isArray(d.history) && d.history.length <= d.wave);
    for (const [i, row] of d.history.entries()) {
      check(row.night === i + 1 && Array.isArray(row.towers));
      for (const t of row.towers) check(Object.hasOwn(G.TOWERS, t.type));
    }
    for (const k of counters) check(Number.isFinite(d.figures[k]) && d.figures[k] >= 0);
    for (const k of ["freePacks", "bonusCards", "freeBarriers", "packCost"]) check(index(d.figures[k], 5000));
    check(
      d.player.hp > 0 &&
        d.player.hp <= d.player.maxHp &&
        d.player.proj <= 12 &&
        d.player.speed > 0 &&
        d.player.speed < 800,
    );
    return d;
  }
  function restore(s, d, rules) {
    Object.assign(s, take(d, ["phase", "wave", "reward", "lights", "stats", "collection"]));
    Object.assign(s, d.figures && take(d.figures, counters));
    s.result = s.stats.nights.at(-1) || null;
    s.volley = s.result?.volley;
    for (const k of [...Object.keys(s.player), "firedAt", "fireAngle"]) {
      if (!Object.hasOwn(d.player, k) && !Object.hasOwn(s.player, k)) continue;
      check(Number.isFinite(d.player[k]));
      s.player[k] = d.player[k];
    }
    for (const p of d.collection) {
      check(Object.hasOwn(G.CARD, p.id) && index(p.rarityIdx, G.RARITIES.length - 1));
      s.owned[p.id] = (s.owned[p.id] || 0) + 1;
    }
    for (const item of [...d.hand, ...d.towers]) {
      check(Object.hasOwn(G.TOWERS, item.type) && s.owned[item.type] && !Cards.item(s, item.type));
      check(index(item.level - 1, G.PACK.towerLevelCap - 1) && index(item.rarityIdx, G.RARITIES.length - 1));
      const t = take(item, ["type", "level", "rarityIdx"]);
      if (d.hand.includes(item)) s.hand.push(t);
      else {
        check(
          item.x >= 0 &&
            item.x < G.WORLD.w &&
            item.y >= 0 &&
            item.y < G.WORLD.h &&
            Number.isFinite(item.x + item.y),
        );
        s.towers.push({ ...t, x: item.x, y: item.y, cd: 0, recoil: 0, tollAnim: 0, faceA: item.faceA || 0 });
      }
    }
    Cards.refreshSynergies(s);
    const road = s.road;
    road.arrival = d.arrival;
    road.draft = d.draft;
    let last;
    for (const [i, step] of d.track.entries()) {
      const from = road.current ? road.current.site.exits : [0];
      const row = road.sites[i];
      const site = row.find((o) => o.id === step.id);
      check(site && from.includes(site.index));
      const other = row[from.find((j) => j !== site.index)]?.company || null;
      const chief = G.waveSpec(i + 1).boss;
      const band = chief ? road.shadows.slice() : site.company ? [site.company] : [];
      check(!step.gift || Object.hasOwn(Journey.gifts, step.gift));
      last = { site, band, gift: step.gift, passed: other, chief };
      if (step.called) check(other && step.called === other.id && !step.gift);
      Journey.enter(road, step.called ? { ...last, passed: null, called: other, band: [...band, other] } : last);
      const canonical = road.track.at(-1);
      check(canonical.passed === step.passed && canonical.band.join(",") === step.band.join(","));
    }
    const state = { ...s, lights: d.arrival };
    const at = d.current.proposal;
    let here = Chapter.choices(state, last, rules, at)[0];
    here = Chapter.restoreOrder(state, here, d.current.raid);
    if (d.track.at(-1).called) here = Chapter.ringNow(state, here);
    Object.assign(here, take(d.current, ["features", "prediction", "score", "council", "strategy"]));
    road.current = here;
    if (d.layouts) {
      const next = here.site.exits.map((j) => road.sites[here.site.night][j].id);
      check(Object.keys(d.layouts).every((id) => next.includes(id)));
      road.layouts = d.layouts;
    }
    if (d.mark != null && Journey.trail(road, d.mark)) road.mark = d.mark;
    s.map = here.map;
    for (const rock of [...s.map.blocks.values()]) {
      const saved = d.rubble.find(([c, r]) => rock.c === c && rock.r === r);
      if (!saved) s.map.removeBlock(rock);
      else {
        check(saved[2] > 0 && saved[2] <= G.TERRAIN.rubbleHp);
        rock.hp = saved[2];
      }
    }
    for (const { c, r, hp, free, fresh } of d.walls) {
      check(
        index(c, G.COLS - 1) && index(r, G.ROWS - 1) && !s.map.solid(c, r) && hp > 0 && hp <= G.TERRAIN.barrierHp,
      );
      Object.assign(s.map.addBarrier(c, r), { hp, free: !!free, fresh: !!fresh });
    }
  }
  return { save, parse, restore };
});
