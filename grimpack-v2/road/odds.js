/* Exact pack composition under the public weighted draws. No cards are
   opened. No seeds or current random states are read or sampled. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("../balance.js"), require("../cards.js"));
  else root.RoadOdds = build(root.GRIM, root.GrimCards);
})(globalThis, function (G, C) {
  "use strict";
  function preview(s) {
    if (s.phase !== "build" || s.choices.length) return null;
    const { draw, count, grade, first, chances, foil } = C.plan(s, true);
    // A seal and Pack Rats can each add one. Decline broken saves
    // instead of expanding an arbitrarily large hand.
    if (!count || count > G.PACK.cardsPerPack + 2) return null;
    let low = 1;
    for (let i = 0; i < count; i++) {
      const chance = first
        ? Number(grade(i, 0) < 2)
        : chances.reduce((p, weight, rank) => p + (grade(i, rank) < 2 ? weight / 100 : 0), 0);
      low *= chance;
    }
    let rows = [{ pulls: [], weight: 1 }];
    for (let i = 0; i < count; i++) {
      const next = new Map();
      for (const { pulls, weight } of rows) {
        const { kinds, candidates, total } = draw(pulls);
        for (const kind of kinds) {
          // Other kinds are exchangeable within the hand. Only the
          // count remaining can influence a later tower draw.
          const cards = candidates.filter((c) => c.kind === kind);
          if (kind !== "tower") cards.length = 1;
          const v = (weight * G.KIND_WEIGHTS[kind]) / total / cards.length;
          for (const card of cards) {
            const hand = [...pulls, card];
            // Only slot two can depend on the first card's kind.
            // Past that point all orderings share a continuation.
            const key = hand
              .map((c) => c.id)
              .sort()
              .join(",");
            const group = next.get(key);
            if (group) group.weight += v;
            else next.set(key, { pulls: hand, weight: v });
          }
        }
      }
      rows = next.values();
    }
    const copies = Object.fromEntries(Object.keys(G.TOWERS).map((id) => [id, 0]));
    let level = 0,
      fresh = 0;
    for (const { pulls, weight } of rows) {
      let found = false,
        added = false;
      for (const card of pulls) {
        if (card.kind !== "tower") continue;
        copies[card.id] += weight;
        if (C.item(s, card.id)) found = true;
        else added = true;
      }
      if (found) level += weight;
      if (added) fresh += weight;
    }
    return { count, foil, copies, level, fresh, rare: 1 - low };
  }
  function pct(x) {
    if (x < 1e-12) return "0%";
    if (x > 1 - 1e-12) return "100%";
    if (x < 0.005) return "under 1%";
    if (x >= 0.995) return "over 99%";
    return Math.round(100 * x) + "%";
  }
  return { preview, pct };
});
