/* Barricade view of the same table as Scout. Keep the bright approaches
   in the survey layer in sync with the temporary stake. Only a confirmed
   raise spends ash, adds collision or changes the knight's routes. */
window.RoadChainTable = (() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const M = Procession,
    G = GRIM;
  function describe(board, goal, buttons) {
    const at = board.current;
    const { source } = at.line;
    const s = board.view,
      watch = s.forecast.watch;
    const time = watch ? watch.arrive / 60 : 12;
    $("post-name").textContent = G.CARD[source.type].name + " · Lv " + source.level;
    $("post-site").textContent = watch
      ? at.intercept
        ? "Crosses the gold path"
        : "Misses the gold path"
      : "Chain · " + M.damage(s.forecast.night, source) + " damage";
    $("post-sight").textContent = at.turns.length
      ? "Turns " +
        (at.turns.length === 1
          ? "the " + { N: "north", S: "south", E: "east", W: "west" }[at.turns[0]] + " lane"
          : at.turns.join(" + ") + " lanes")
      : "Red lanes unchanged";
    $("post-use").textContent = s.freeBarriers ? "Raise for free" : "Raise · " + G.TERRAIN.barrierCost + " ash";
    $("field-name").textContent = "Estimate · " + board.rows.length + " posts";
    $("field-metrics").classList.remove("moving");
    $("first-goal").textContent = "Est. catches";
    $("second-goal").textContent = "Wall HP at " + time + "s";
    function gauge(key, text, value) {
      $(key + "-number").textContent = text;
      const shift = $(key + "-shift");
      shift.textContent = shift.className = "";
      shift.nextElementSibling.style.setProperty("--here", value * 100 + "%");
    }
    gauge("first", at.catches.toFixed(1), at.catches / Math.max(0.001, board.best[0].catches));
    gauge("second", Math.round(100 * at.stock) + "%", at.stock);
    for (const [i, b] of buttons.entries()) {
      b.hidden = !board.best[i];
      if (i < 3) b.textContent = ["Crowd", "Thief", "Detour"][i];
      b.setAttribute("aria-pressed", String(goal === i));
    }
    $("field-help").textContent = [
      "Brighter studs favor more catches. Each catch wears down the wall.",
      "The thief enters at " + time + "s. Gold studs cross its path. Brighter ones favor catching it.",
      "Faded lines show the old approach. Brighter studs force a longer march.",
    ][goal];
  }
  function draw(g, actors, board, goal, aim, compact) {
    const here = board.current;
    const s = board.view;
    g.save();
    const color = ["#95edff", "#ffd580", "#ffe5b7"][goal];
    const size = compact ? 70 : 58;
    g.fillStyle = "#05060e4a";
    g.fillRect(0, 0, 960, 640);
    if (here.turns.length) {
      const old = s.map.approaches();
      for (const door of s.forecast.busy) {
        if (!here.turns.includes(door.abbr)) continue;
        const path = old[door.side],
          next = here.paths[door.side];
        g.beginPath();
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1],
            b = path[i];
          if (
            next.some((v, j) => j && v.x === b.x && v.y === b.y && next[j - 1].x === a.x && next[j - 1].y === a.y)
          )
            continue;
          g.moveTo(a.x, a.y);
          g.lineTo(b.x, b.y);
        }
        g.setLineDash([7, 8]);
        g.strokeStyle = "#faf0dfaa";
        g.lineWidth = 4;
        g.stroke();
        g.setLineDash([]);
      }
    }
    const value = (q) => (goal === 0 ? q.catches : goal === 1 ? (q.intercept ? q.guard : 0) : q.extra);
    const max = value(board.best[goal]) || 1;
    for (const q of board.rows) {
      const lift = value(q) / max;
      if ((goal === 1 && !q.intercept) || (goal === 2 && !q.extra)) continue;
      g.save();
      g.translate(q.x, q.y);
      const r = (compact ? 5 : 4) + lift ** 2 * 7;
      g.globalAlpha = 0.37 + 0.63 * lift;
      g.fillStyle = "#0c0a07";
      g.strokeStyle = color;
      g.lineWidth = 2.3;
      g.beginPath();
      g.moveTo(0, -r);
      g.lineTo(r, 0);
      g.lineTo(0, r);
      g.lineTo(-r, 0);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = color;
      g.globalAlpha = lift ** 1.7;
      g.fill();
      g.restore();
    }
    function wall(q, active) {
      const { x, y } = q;
      g.save();
      g.fillStyle = "#2b1d13";
      g.strokeStyle = active ? "#fff7cc" : "#a68b71";
      g.lineWidth = active ? 5 : 2;
      g.fillRect(x - 18, y - 18, 36, 36);
      const art = actors?.barricade;
      if (art?.width) g.drawImage(art, x - 27, y - 29, 54, 56);
      g.strokeRect(x - 18, y - 18, 36, 36);
      if (active) {
        g.strokeStyle = "#3b2410";
        g.lineWidth = 2;
        g.strokeRect(x - 22, y - 22, 44, 44);
        for (const u of [-1, 1])
          for (const v of [-1, 1]) {
            g.save();
            g.translate(x + u * 19, y + v * 19);
            g.rotate(Math.PI / 4);
            g.fillStyle = "#ffd58c";
            g.fillRect(-4, -4, 8, 8);
            g.strokeRect(-4, -4, 8, 8);
            g.restore();
          }
      }
      g.restore();
    }
    function links(line, active) {
      const { source, tip } = line;
      g.beginPath();
      g.moveTo(source.x, source.y);
      g.lineTo(tip.x, tip.y);
      g.strokeStyle = "#0c0907";
      g.lineWidth = active ? 11 : 6;
      g.stroke();
      g.strokeStyle = active ? (here.intercept ? "#ffdf87" : "#ccf8fe") : "#c4b9a1";
      g.lineWidth = active ? 6 : 3;
      g.setLineDash([6, 7]);
      g.stroke();
      g.setLineDash([]);
    }
    for (const v of s.wires) links(v, false);
    for (const old of s.map.barriers) wall(M.foot(old.c, old.r), false);
    links(here.line, true);
    for (const t of s.towers) {
      const live = t === here.line.source;
      g.fillStyle = "#0e0b09e7";
      g.strokeStyle = live ? "#ffdd90" : "#b19d83";
      g.lineWidth = live ? 5 : 2;
      g.beginPath();
      g.arc(t.x, t.y, size * 0.43, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      const art = actors?.[t.type];
      if (art?.width) g.drawImage(art, t.x - size * 0.48, t.y - size * 0.58, size * 0.96, size * 0.96);
    }
    wall(here, true);
    if (aim && (aim.x !== here.x || aim.y !== here.y)) {
      g.strokeStyle = board.at(aim) ? "#fff9da" : "#ff6746";
      g.lineWidth = 5;
      g.strokeRect(aim.x - 17, aim.y - 17, 34, 34);
    }
    g.restore();
  }
  return { draw, describe };
})();
