/* Handoff between the road and the fixed-step combat simulation. Never
   retain a Matter world across nights. Only the company moves with you. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../balance.js"),
      require("./pilgrimage.js"),
      require("./chapter.js"),
      require("./volley.js"),
      require("./stalker.js"),
      require("./ledger.js"),
      require("./cords.js"),
    );
  else
    root.RoadCampaign = build(
      root.GRIM,
      root.BellRoad,
      root.RoadChapter,
      root.RoadVolley,
      root.RoadStalker,
      root.RoadLedger,
      root.RoadCords,
    );
})(globalThis, function (G, Journey, Chapter, Volley, Stalker, Ledger, Cords) {
  "use strict";
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const places = [];
  for (let y = 20; y < 640; y += 40) for (let x = 20; x < 960; x += 40) places.push({ x, y });
  // Torment's published ramp is fixed in advance. The thief gets the
  // largest increase. Heat never depends on hits, cards or performance.
  function difficulty(mode, night, settings = {}) {
    const base = G.DIFFS[mode];
    if (!base.vengeance || settings.ramp === false || night < 3) return base;
    const late = (night - 2) / 8;
    return {
      ...base,
      extraSpeed: base.extraSpeed + 0.135,
      extraHP: base.extraHP + 0.365,
      thief: base.thief * (1 + 0.81 * late),
      shots: Object.fromEntries(
        Object.entries(base.shots).map(([kind, v]) => [
          kind,
          kind === "reflectRadius" ? v : Math.round(v * (1 + 0.14 * late)),
        ]),
      ),
    };
  }
  function start(s, settings, checkpoint) {
    s.road = Journey.create(s.seed);
    if (checkpoint) Ledger.restore(s, checkpoint, settings);
    else {
      s.road.arrival = s.lights.slice();
      const first = Chapter.build(s, settings)[0];
      Journey.enter(s.road, first);
      s.map = first.map;
    }
    s.diff = difficulty(s.difficulty, s.road.current.site.night, settings);
    return Volley.create(s, settings);
  }
  function dawn(s, settings) {
    s.phase = "road";
    s.road.offers = Chapter.build(s, settings);
  }
  const arrival = (map) => ({ x: map.circle.x, y: map.circle.y + 62 });
  function travel(s, id, ring, settings) {
    if (s.phase !== "road") return null;
    const path = s.road.offers.find((o) => o.site.id === id);
    const offer = ring ? path?.early : path;
    if (!offer) return null;
    const previous = s.map;
    s.road.arrival = s.lights.slice();
    Journey.enter(s.road, offer);
    s.map = offer.map;
    s.omen = offer.omen;
    s.phase = "build";
    s.decals = [];
    s.wires = [];
    s.freeBarriers = Math.min(G.TERRAIN.barrierMax, Math.max(1, s.freeBarriers + previous.barriers.length));
    s.waveTime = 0;
    s.tick = 0;
    s.tail = false;
    Object.assign(s.player, {
      ...arrival(s.map),
      vx: 0,
      vy: 0,
      kx: 0,
      ky: 0,
      steerX: 0,
      steerY: 0,
      firedAt: -100,
    });
    s.diff = difficulty(s.difficulty, offer.site.night, settings);
    Journey.collect(s, offer);
    return previous;
  }
  const positions = (list) => list.map((t) => [t.x, t.y]);
  function move(list, coords) {
    list.forEach((t, i) => {
      [t.x, t.y] = coords[i];
    });
  }
  // Validate the whole party together, including clearance between
  // towers. A stale plan falls back to ordinary transfer.
  function arrange(list, coords, error) {
    if (!coords || coords.length !== list.length) return false;
    const fallback = positions(list);
    move(list, coords);
    if (list.every((t) => !error(t, t.x, t.y))) return true;
    move(list, fallback);
    return false;
  }
  function unpack(s, old, canPlace, physics) {
    const layout = s.road.layouts?.[s.map.site.id];
    delete s.road.layouts;
    if (!arrange(s.towers, layout, canPlace)) transfer(s, old, canPlace);
    for (const t of s.towers) {
      t.body = null;
      physics?.tower(t);
    }
  }
  function transfer(s, old, canPlace) {
    const map = s.map,
      packing = s.towers.splice(0);
    for (const t of packing) {
      const seat = old.seats.indexOf(old.perch(t.x, t.y));
      const echo = old.field.kind === "echo" && old.field.contains(t);
      const relay = map.field.kind === "echo" && echo;
      const shifted = { x: t.x + map.circle.x - old.circle.x, y: t.y + map.circle.y - old.circle.y };
      let goal = seat >= 0 ? map.seats[seat] : shifted;
      if (relay && map.field.marks.length)
        goal = map.field.marks.reduce((a, b) => (gap(a, shifted) <= gap(b, shifted) ? a : b));
      const tower = t;
      s.towers.push(tower);
      function legal(o) {
        return !canPlace(tower, o.x, o.y);
      }
      const point = legal(goal)
        ? goal
        : places.reduce((best, p) => ((!best || gap(p, goal) < gap(best, goal)) && legal(p) ? p : best), null);
      if (!point) throw Error("No safe arrival for " + t.type);
      t.x = point.x;
      t.y = point.y;
    }
  }
  // A tabletop copy of a proposed arrival. No Matter world, random
  // stream, revealed card or mutable reference to the carried towers.
  function plan(s, offer, siteError) {
    if (s.phase !== "road" || !s.towers.length || !s.road?.offers.some((p) => p === offer || p.early === offer))
      return;
    const here = offer.site.id;
    const view = {
      phase: "build",
      hand: [],
      choices: [],
      wave: s.wave,
      radius: s.radius,
      road: { current: offer, scout: true },
      map: offer.map,
      forecast: offer.forecast,
      reward: Journey.gifts[offer.gift]?.reward,
      active: new Set(s.active),
      owned: { ...s.owned },
      diff: s.diff,
      player: { ...s.player, body: null, ...arrival(offer.map) },
      towers: s.towers.map(({ type, rarityIdx, level, x, y }) => ({ type, rarityIdx, level, x, y })),
      towerError: (t, x, y) => siteError(view, t, x, y),
    };
    // Returning posts are available to the advisor as candidate sites.
    unpack(view, s.map, view.towerError);
    const normal = positions(view.towers);
    arrange(view.towers, s.road.layouts?.[here], view.towerError);
    function apply() {
      if (
        s.phase !== "road" ||
        !s.road.offers.some((p) => p === offer || p.early === offer) ||
        view.towers.some((t) => view.towerError(t, t.x, t.y))
      )
        return false;
      const list = positions(view.towers);
      if (list.every(([x, y], i) => x === normal[i][0] && y === normal[i][1])) {
        if (s.road.layouts) delete s.road.layouts[here];
      } else (s.road.layouts ||= {})[here] = list;
      return true;
    }
    return {
      view,
      normal,
      positions: () => positions(view.towers),
      apply,
      reset: () => move(view.towers, normal),
    };
  }
  return {
    start,
    dawn,
    travel,
    unpack,
    plan,
    Ledger,
    Cords,
    difficulty,
    formation: Chapter.formation,
    trap: Chapter.trap,
    eye: Stalker.create,
  };
});
