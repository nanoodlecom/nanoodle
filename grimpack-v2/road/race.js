/* The two riders have the same seed and no other shared state. Neither
   side can read the other's future, purchases or current game. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build();
  else root.RoadRace = build();
})(globalThis, function () {
  "use strict";
  // Preserve the same tenths and damage units as the simulation reports.
  // Healing at dawn cannot erase a wound for this comparison.
  function round(site, early, clear, stolen, hurt, sec) {
    return {
      site,
      early: !!early,
      clear: !!clear,
      stolen: +!!stolen,
      hurt: Math.round(hurt),
      time: Math.round(Number(sec.toFixed(1)) * 10),
    };
  }
  function history(s) {
    const nights = s.stats.nights.map((row, i) =>
      round(row.site, s.road.track[i]?.called, true, row.stolen, row.hpLost, row.sec),
    );
    if (s.phase === "over") {
      const damage = Object.values(s.stats.received).reduce((v, n) => v + n, 0);
      const loss = s.stats.stolen - nights.reduce((v, r) => v + r.stolen, 0);
      const left = s.road.track[nights.length];
      nights.push(
        round(left.id, left.called, false, loss, damage - nights.reduce((v, r) => v + r.hurt, 0), s.waveTime),
      );
    }
    return nights;
  }
  function night(a, b) {
    if (!a || !b) return;
    if (a.clear !== b.clear) return { winner: a.clear ? 1 : -1, by: "survival" };
    if (!a.clear) return { winner: 0, by: "fallen" };
    for (const key of ["stolen", "hurt", "time"]) {
      if (a[key] !== b[key])
        return { winner: a[key] < b[key] ? 1 : -1, by: key, margin: Math.abs(a[key] - b[key]) };
    }
    return { winner: 0, by: "tie" };
  }
  function tally(you, other) {
    const rows = [];
    let gold = 0,
      blue = 0;
    for (let i = 0; i < Math.min(10, you.length, other.length); i++) {
      const a = you[i],
        b = other[i],
        result = night(a, b);
      rows.push({ n: i + 1, a, b, ...result });
      if (result.winner > 0) gold++;
      if (result.winner < 0) blue++;
      if (!a.clear || !b.clear) break;
    }
    const last = rows.at(-1);
    const lost = !!you.length && !you.at(-1).clear;
    const fell = !!last && !last.b.clear;
    const waiting = !fell && you.length > rows.length;
    let verdict = "open";
    if (lost) verdict = "lost";
    else if (you.length === 10 && !waiting)
      verdict = fell || gold > blue ? "won" : gold === blue ? "tie" : "behind";
    return { gold, blue, rows, lost, fell, waiting, verdict };
  }
  // Advance only to the requested horizon. A worker normally runs this
  // generator. On file URLs each yield gives input and drawing time.
  function* ride(W, seed, mode) {
    const movie = W.create({ seed, mode });
    do {
      const s = movie.game;
      while (s.phase === "wave" || s.phase === "dying") {
        movie.step();
        if (s.tick % 12 === 0) yield;
      }
      const row = history(s).at(-1);
      if (!row || s.wave > 10 || !["road", "over", "win"].includes(s.phase)) throw Error("Invalid rival night");
      yield { row, night: s.wave, done: movie.ended() };
    } while (movie.next());
  }
  return { round, history, night, tally, ride };
});
