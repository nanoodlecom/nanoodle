/* How much would one different post have changed? The networks nominate
   real positions. Only a replay of the player's actual commands can show
   the knight standing at the instant of defeat. No invented follow-up. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("../cards.js"), require("./council.js"), require("./garrison.js"));
  else root.RoadRescue = build(root.GrimCards, root.RoadCouncil, root.RoadGarrison);
})(globalThis, function (Cards, Council, Team) {
  "use strict";
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const labels = {
    ward: "Cover the gold path",
    trail: "Cover the knight’s last steps",
    team: "Try a different formation",
    crowd: "Reach the crowd",
  };
  function needed(first) {
    return !!first && !first.standing && (!first.won || first.lost > 0);
  }
  function helped(first, other) {
    // Never count merely staving off a theft as a clear. If a knight
    // fell, the test is being alive with at least one flame at that
    // instant. An earlier clear also qualifies.
    return first.won ? other.won && other.lost < first.lost : other.won || other.standing;
  }
  function marks(s, index, trail) {
    const t = s.towers[index];
    const legal = (p) => gap(t, p) >= 42 && !s.towerError(t, p.x, p.y);
    const sites = Council.options(s, t, legal);
    // The closing seconds of a recording could be anywhere.
    // Add a few sites beside the real trail, including its last point.
    for (let i = trail.length - 1; i >= 0; i -= 18) {
      const step = trail[i];
      for (const [a, b] of [
        [0, 90],
        [90, 0],
        [0, -90],
        [-90, 0],
      ]) {
        const p = { x: step.x + a, y: step.y + b };
        if (legal(p) && sites.every((q) => gap(p, q) > 35)) sites.push(p);
      }
    }
    if (!sites.length) return [];
    const company = Team.compare(s, t, [t, ...sites]);
    if (!company) return [];
    function read({ site, value }) {
      const view = Council.forecast(s, t, site);
      const w = Cards.towerLive(s, { ...t, x: site.x, y: site.y });
      const share = trail.filter((q) => gap(q, site) <= w.range).length / trail.length;
      return { team: -value, trail: share, ward: view.coverage || 0, crowd: view.horde };
    }
    const [here, ...others] = company.rows;
    const prior = read(here);
    return others.map((row) => {
      const post = read(row);
      return {
        index,
        x: row.site.x,
        y: row.site.y,
        team: post.team - prior.team,
        ward: post.ward - prior.ward,
        trail: post.trail - prior.trail,
        crowd: post.crowd - prior.crowd,
      };
    });
  }
  // Do not try three near-identical variations of the same defense.
  function shortlist(rows, lost) {
    const list = [];
    const progress = { team: -Infinity, ward: 0.05, trail: 0.08, crowd: 0.025 };
    for (const key of lost ? ["ward", "team", "trail", "crowd"] : ["team", "trail", "crowd", "ward"]) {
      let pick;
      for (const q of rows) {
        if (q[key] <= (pick?.[key] ?? progress[key])) continue;
        if (list.some((p) => p.index === q.index && gap(p, q) < 78)) continue;
        pick = q;
      }
      if (pick) list.push({ ...pick, key });
      if (list.length === 3) break;
    }
    return list;
  }
  function* seek(memory) {
    if (!memory.movable || !needed(memory.first)) throw Error("A recorded defeat or theft is required");
    const s = memory.scene(),
      first = memory.first;
    const trail = first.points.filter((p) => p.t >= first.ticks - 360);
    const all = [];
    for (let i = 0; i < s.towers.length; i++) {
      all.push(...marks(s, i, trail));
      yield { survey: i + 1 };
    }
    const tried = [];
    const options = shortlist(all, first.lost > 0);
    for (const q of options) {
      const trial = memory.changePost(q.index, q.x, q.y);
      while (!trial.advance(12))
        yield { index: tried.length + 1, total: options.length, tick: trial.tick, until: trial.until };
      const { won, hp, lost, standing, ticks } = trial.recording.first;
      const success = helped(first, trial.recording.first);
      tried.push({
        key: q.key,
        index: q.index,
        x: q.x,
        y: q.y,
        missed: trial.missed,
        won,
        hp,
        lost,
        standing,
        ticks,
        success,
      });
      if (success) return { tried, trial, reason: q.key };
    }
    return { tried };
  }
  return { labels, needed, helped, marks, shortlist, seek };
});
