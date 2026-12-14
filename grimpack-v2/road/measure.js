/* Compare a sampled frontier of legal posts, with no interventions on
   the live map. Judge the competing goals in their own units. */
(function (root, build) {
  "use strict";
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../balance.js"),
      require("../cards.js"),
      require("./council.js"),
      require("../procession.js"),
      require("./garrison.js"),
    );
  else root.RoadMeasure = build(root.GRIM, root.GrimCards, root.RoadCouncil, root.Procession, root.RoadGarrison);
})(globalThis, function (G, C, Council, March, Garrison) {
  "use strict";
  const point = ({ x, y }) => ({ x, y });
  const same = (a, b) => a.x === b.x && a.y === b.y;
  function rank(rows) {
    if (!rows.length) return null;
    const maxima = [0, 1].map((k) => Math.max(...rows.map((p) => p.values[k])));
    // The compromise maximizes the smaller fraction of the two
    // attainable scores. A tower with no second target has no compromise.
    function ratio(row, k) {
      if (k === 2) return Math.min(ratio(row, 0), ratio(row, 1));
      return maxima[k] ? row.values[k] / maxima[k] : 0;
    }
    const best = [0, 1, 2].map((k) =>
      rows.reduce((a, b) => {
        const diff = ratio(b, k) - ratio(a, k);
        if (diff) return diff > 0 ? b : a;
        return ratio(b, 0) + ratio(b, 1) > ratio(a, 0) + ratio(a, 1) ? b : a;
      }),
    );
    const distinct = maxima[0] > 0 && maxima[1] > 0 && !same(best[0], best[1]);
    return {
      maxima,
      best,
      distinct,
      ratio,
      compromise: distinct && !same(best[2], best[0]) && !same(best[2], best[1]),
    };
  }
  // Give the formation reader a few widely spaced alternatives for
  // each goal and the option to leave an established post untouched.
  // Avoid hundreds of full-company evaluations on a phone.
  function alternatives(rows, ranks, origin, tips) {
    const keep = new Set([origin, ...ranks.best, ...tips].filter(Boolean));
    const gap = (u, v) => Math.hypot(u.x - v.x, u.y - v.y);
    for (const k of [0, 1, 2]) {
      const value = (p) => ranks.ratio(p, k);
      const best = value(ranks.best[k]);
      if (!best) continue;
      let count = 0;
      for (const p of rows.slice().sort((a, b) => value(b) - value(a))) {
        if (value(p) < 0.63 * best || count === 4) break;
        if (Array.from(keep).every((q) => gap(p, q) >= 87)) {
          keep.add(p);
          count++;
        }
      }
    }
    return [...keep];
  }
  function scan(s, original, snap = (p) => p, infer) {
    if (
      !s?.road ||
      s.phase !== "build" ||
      s.choices.length ||
      !(s.towers.includes(original) || s.hand.includes(original))
    )
      return null;
    const { type, rarityIdx, level } = original;
    const tower = { type, rarityIdx, level };
    const here = s.towers.includes(original);
    const towers = s.towers.map((t) =>
      t === original ? tower : { type: t.type, rarityIdx: t.rarityIdx, level: t.level, ...point(t) },
    );
    if (!here) towers.push(tower);
    const view = {
      ...s,
      towers,
      hand: [],
      road: { ...s.road, scout: true },
      towerError: (_, x, y) => s.towerError(original, x, y),
    };
    C.refreshSynergies(view);
    const font = type === "font";
    const cache = new Map();
    function measure(p) {
      if (!p || s.towerError(original, p.x, p.y)) return null;
      const key = p.x + "," + p.y;
      if (!cache.has(key)) {
        const reading = Council.forecast(view, tower, point(p));
        let values;
        if (font) {
          const site = { ...tower, ...point(p) },
            st = C.towerLive(view, site);
          values = [March.survey(view, site, st).haste, st.heal];
        } else {
          values = [52 * reading.production, 100 * reading.coverage];
        }
        cache.set(key, { ...point(p), values });
      }
      return cache.get(key);
    }
    const origin = here ? measure(original) : null;
    const tips = Council.advise(s, original);
    for (const p of tips) measure(p);
    for (const p of Council.options(s, original, () => true)) measure(p);
    for (let y = G.TILE / 2; y < G.WORLD.h; y += G.TILE)
      for (let x = G.TILE / 2; x < G.WORLD.w; x += G.TILE) measure(snap({ x, y }, tips));
    const rows = [...cache.values()];
    const ranks = rank(rows);
    if (!ranks) return null;
    let company;
    if ((Garrison.ready || infer) && (towers.length > 1 || s.map.barriers.length)) {
      const sites = alternatives(rows, ranks, origin, tips.map(measure));
      if (sites.length > 1) {
        const reading = Garrison.compare(view, tower, sites, infer);
        const light = new Map(reading.rows.map((q) => [q.site, q.light]));
        const records = new Map(reading.rows.map(({ site, summary }) => [site, summary]));
        // The player may tap any other legal post. Extend the geometric
        // comparison without adding that post to the original shortlist.
        function team(site) {
          if (!records.has(site)) {
            const group = view.towers.map((t) => (t === tower ? { ...t, ...point(site) } : t));
            const summary = {};
            Garrison.positions({ ...view, towers: group }, summary);
            records.set(site, summary);
          }
          return records.get(site);
        }
        const top = Math.max(...reading.rows.map((q) => q.summary.damage));
        company = { light, best: reading.best.site, team, top };
        const first = ranks.ratio;
        ranks.ratio = (p, k) => (k === 3 ? light.get(p) || 0 : first(p, k));
        ranks.best.push(company.best);
      }
    }
    const initial = origin || ranks.best[0];
    const select = (p) => {
      const o = measure(p);
      if (!o) return false;
      Object.assign(tower, point(o));
      return true;
    };
    select(initial);
    function apply() {
      if (s.phase !== "build" || s.map !== view.map || s.towerError(original, tower.x, tower.y)) return false;
      if (origin && same(tower, origin)) return true;
      return s.place(original, tower.x, tower.y);
    }
    return {
      live: true,
      view,
      tower,
      rows,
      font,
      company,
      tips,
      origin,
      measure,
      select,
      reset: () => select(initial),
      apply,
      ...ranks,
    };
  }
  return { scan, rank };
});
