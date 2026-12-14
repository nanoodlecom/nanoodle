/* Every company brings a bell rope. It picks one tower when its gate
   glows. The endpoints never move. A knight can walk over the rope, even
   during the warning. The spell doesn't change the announced gate plan. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("../balance.js"), require("../cards.js"), require("./seer.js"));
  else root.RoadCords = build(root.GRIM, root.GrimCards, root.RoadSeer);
})(globalThis, function (G, Cards, Seer) {
  "use strict";
  function nearest(cord, p) {
    const { x, y } = cord.from,
      dx = cord.tower.x - x,
      dy = cord.tower.y - y;
    const f = Math.min(1, Math.max(0, ((p.x - x) * dx + (p.y - y) * dy) / (dx * dx + dy * dy || 1)));
    return { x: x + f * dx, y: y + f * dy };
  }
  function distance(cord, p) {
    const q = nearest(cord, p);
    return Math.hypot(p.x - q.x, p.y - q.y);
  }
  function create(s, settings, api) {
    const ropes = (s.cords = []);
    function clear() {
      for (const { tower } of ropes) tower.bound = false;
      ropes.length = 0;
    }
    function cast(ticket) {
      if (settings.cords === false || !ticket.leader || !ticket.company) return;
      let score = -Infinity,
        target;
      const ai = settings.cords !== "might" && settings.cords !== "first";
      const forecast = s.volley;
      for (const t of s.towers) {
        if (t.type === "font" || ropes.some((c) => c.tower === t)) continue;
        const st = Cards.towerLive(s, t);
        let value = st.dmg * st.rate;
        if (ai) {
          const [attack, priority] = Seer.closeSight(Seer.cord(s, t));
          value = attack + 0.45 * priority;
          forecast.reads++;
        }
        if (value > score) {
          score = value;
          target = t;
        }
        if (settings.cords === "first") break;
      }
      if (!target) return;
      const first = s.tick,
        ties = first + 105;
      const seconds = settings.silence ?? (ticket.elite ? 11 : s.diff.vengeance ? 8 : 6);
      const rope = {
        first,
        ties,
        end: ties + seconds * 60,
        from: s.map.gates[ticket.edge],
        tower: target,
        home: ticket.company,
        elder: ticket.elite,
      };
      ropes.push(rope);
      forecast.cords++;
      forecast.targets.push(target.type);
      api.cue("bind", target);
    }
    function step() {
      const results = s.volley;
      for (let i = ropes.length - 1; i >= 0; i--) {
        const c = ropes[i],
          t = c.tower;
        // Towers have no player collider. Walking to the tower is always
        // legal, even where the gate is separated from it by a wall.
        if (distance(c, s.player) <= s.player.r + 4) {
          t.bound = false;
          t.cd = Math.min(0, t.cd);
          results.cut++;
          if (s.tick <= c.ties) results.earlyCuts++;
          api.cue("unbound", t);
          api.burst(t, "#ffda8c", 8);
          api.floating(s.player, "CORD CUT", "#ffda8c", 40);
          api.ring(t, 45, "#ffda8c", 0.33);
          ropes.splice(i, 1);
        } else if (s.tick >= c.end) {
          t.bound = false;
          ropes.splice(i, 1);
          api.ring(t, 38, "#97c9e3", 0.3);
        } else if (s.tick >= c.ties) {
          results.silentTicks++;
          if (!t.bound) {
            t.bound = true;
            results.bound++;
            api.cue("hush", t);
            api.burst(t, "#f7352e", 7);
          }
        }
      }
    }
    return { clear, cast, step };
  }
  return { create, distance, nearest };
});
