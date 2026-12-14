/* Test the towers that the knight actually owns on a proposed map.
   Carry them as they stood, play to the crowd, then guard the objective.
   The same three rehearsals are possible before a single card is dealt. */
(function (root, build) {
  "use strict";
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("./garrison.js"), require("./council.js"));
  else root.RoadProspect = build(root.RoadGarrison, root.RoadCouncil);
})(globalThis, function (Formation, Council) {
  "use strict";

  function rehearse(s, plan, lay, visit) {
    // Before the first draw, probe with the same common Spire as the
    // council. This state cannot refer to a future pack or placed wall.
    const existing = s.towers.length > 0;
    const old = existing ? s.map : plan.map;
    const neutral = { type: "spire", level: 1, rarityIdx: 0, x: old.circle.x - 80, y: old.circle.y };
    const dawn = {
      phase: "road",
      map: old,
      road: { offers: [plan] },
      player: s.player,
      owned: s.owned,
      active: s.active,
      diff: s.diff,
      wave: s.wave,
      radius: s.radius,
      towers: existing ? s.towers : [neutral],
    };
    const { view, reset } = lay(dawn, plan);
    const { towers } = view;
    visit?.(view, "carry");
    const carry = Formation.positions(view);
    reset();

    // Both plans start with the same board. Keep the first point where
    // guarding would change a post. Before it, every legal tile, firing
    // line, ally bonus and input to ParticleGAN is identical.
    const shared = [];
    let separate = false;
    function place(t, post) {
      if (post) {
        t.x = post.x;
        t.y = post.y;
      }
    }
    for (const t of towers) {
      const [front, watch] = Council.advise(view, t);
      if (!separate) shared.push(watch || front);
      if (watch) separate = true;
      place(t, front);
    }
    visit?.(view, "volley");
    const volley = Formation.positions(view);
    if (separate) {
      reset();
      for (let i = 0; i < shared.length; i++) place(towers[i], shared[i]);
      // A changed post can block a tile or alter a Font's reach. Score
      // each remaining tower from the actual alternative formation.
      for (const t of towers.slice(shared.length)) {
        const [front, watch] = Council.advise(view, t);
        place(t, watch || front);
      }
    }
    visit?.(view, "guard");
    return carry.concat(volley, separate ? Formation.positions(view) : volley);
  }
  return { rehearse };
});
