/* The scoreboard is optional. It reads the completed rounds already in
   a normal save and asks a second engine to ride the same seed. No
   opponent data belongs in a player's combat state or checkpoint. */
window.RoadRaceBoard = function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const modal = $("race"),
    entry = $("race-open"),
    final = $("end-race");
  const line = $("rival-line"),
    group = $("race-nights");
  const title = (id, value) => {
    if ($(id).textContent !== value) $(id).textContent = value;
  };
  const add = (node, tag, text) =>
    node.appendChild(Object.assign(document.createElement(tag), { textContent: text }));
  let run,
    field,
    live = false,
    your = [],
    their = [],
    selected,
    error = false,
    worker,
    local,
    frame;
  const over = () => run?.phase === "over" || run?.phase === "win";
  const ended = () => their.length === 10 || their.at(-1)?.clear === false;
  const current = () => RoadRace.tally(your, their);
  const site = (id) => field.get(id);
  function stop() {
    if (worker) {
      worker.onerror = (e) => e.preventDefault();
      worker.onmessage = null;
      worker.terminate();
      worker = null;
    }
    if (frame) cancelAnimationFrame(frame);
    local = frame = null;
  }
  function clear() {
    stop();
    if (modal.open) modal.close();
    run = field = selected = null;
    your = [];
    their = [];
    error = live = false;
    final.hidden = entry.hidden = true;
    line.setAttribute("hidden", "");
    line.replaceChildren();
    $("road-footer").classList.remove("racing");
  }
  function summary(r) {
    if (error) return "The Double lost the trail. Your journey is safe.";
    if (r.waiting) return "The Double is fighting Night " + (r.rows.length + 1) + "…";
    if (r.verdict === "won")
      return r.fell
        ? "You outlived the Double and silenced Vesper."
        : "You beat the Double. Only one set of footsteps leaves the tower.";
    if (r.verdict === "behind") return "Vesper is dead. The Double won more nights.";
    if (r.verdict === "lost")
      return r.fell
        ? "Both knights fell. Neither claimed the road."
        : "You fell on Night " + your.length + ". The race is over.";
    if (r.verdict === "tie") return "You both silenced Vesper. The score is even.";
    if (r.fell) return "The Double fell on Night " + r.rows.length + ". Defeat Vesper to claim the road.";
    if (!r.rows.length) return "Four fires each. Ten nights. One point at each dawn.";
    if (r.gold === r.blue) return "Even after Night " + r.rows.length + ".";
    const gap = Math.abs(r.gold - r.blue);
    return (
      (r.gold > r.blue ? "You lead" : "The Double leads") + " by " + gap + " after Night " + r.rows.length + "."
    );
  }
  // Show a separate trail for finished rounds only. Offset the edge in
  // the same coordinates as the painted valley. Leave every pin tappable.
  function trail(r) {
    const shown = live && r.rows.length > 0;
    line.toggleAttribute("hidden", !shown);
    if (!shown) return;
    const path = r.rows.map(({ b }) => BellRoad.coords(site(b.site)));
    let route = "",
      marks = "";
    for (const [i, p] of path.entries()) {
      const q = path[i - 1],
        x = p.x + 28,
        y = p.y;
      if (!q) route = "M" + x + " " + y;
      else {
        const mid = (q.y + y) / 2;
        route += " C" + (q.x + 28) + " " + mid + " " + x + " " + mid + " " + x + " " + y;
      }
      marks += '<path d="M' + x + " " + (y - 8) + 'l8 8 -8 8 -8 -8Z"/>';
    }
    const last = path.at(-1);
    // All coordinates come from the generated graph. No save text is
    // interpreted as markup.
    line.innerHTML =
      '<path d="' +
      route +
      '"/><path d="' +
      route +
      '"/><g>' +
      marks +
      "</g>" +
      '<g transform="translate(' +
      (last.x + 37) +
      " " +
      (last.y - 22) +
      ')">' +
      (r.fell
        ? '<path class="race-fell" d="M-9 -9L9 9M-9 9L9 -9"/>'
        : '<path class="race-flag" d="M-9 18V-20Q0-26 8-20T26-22L20-10 26-1Q14 6 6-1T-9 0Z"/>') +
      "</g>";
  }
  function nightReason(row) {
    if (row.by === "tie") return "An even night · no point";
    if (row.by === "fallen") return "Both fell · no point";
    const winner = row.winner === 1 ? "You" : "Double";
    const detail = {
      survival: "Only survivor",
      stolen: "Kept the fire",
      hurt: row.margin + " less damage",
      time: (row.margin / 10).toFixed(1) + " s faster",
    };
    return winner + " · " + detail[row.by];
  }
  function rider(id, name, day, won) {
    const node = $(id),
      place = site(day.site);
    node.replaceChildren();
    node.classList.toggle("took-night", won);
    add(node, "small", name + (won ? "  +1" : ""));
    add(node, "b", place.name);
    const subtitle = day.early ? "Rang early" : place.gift && BellRoad.gifts[place.gift]?.name;
    if (subtitle) add(node, "span", subtitle);
    add(node, "strong", day.clear ? (day.stolen ? "Fire stolen" : "No theft") : "Fell here");
    add(node, "span", day.hurt + " damage · " + (day.time / 10).toFixed(1) + " s");
  }
  function show(row) {
    selected = row.n;
    for (const b of group.children) b.setAttribute("aria-pressed", String(+b.dataset.night === row.n));
    title("race-reason", "Night " + row.n + " · " + nightReason(row));
    rider("race-gold", "You", row.a, row.winner === 1);
    rider("race-pale", "Double", row.b, row.winner === -1);
    const url = new URL("https://media.nanoodle.com/subnano/2026-12-14-grimpack-v2/play/road/index.html", document.baseURI);
    url.search = new URLSearchParams({ seed: run.seed, mode: run.difficulty, night: row.n, tick: 0 });
    $("race-watch").href = url.href;
    title("race-watch", "Watch the Double on Night " + row.n + " ↗");
  }
  function render(r = current()) {
    const total = r.rows.length;
    title("race-mode", run.diff.name + " · Seed " + run.seed);
    title("race-you", r.gold);
    title("race-them", r.blue);
    title("race-state", summary(r));
    title("race-back", over() ? "Back to results" : "Return to the road");
    $("race-past").hidden = !total;
    $("race-before").hidden = !!total || error || r.waiting;
    $("race-retry").hidden = !error;
    for (const row of r.rows) {
      const b = group.children[row.n - 1] || group.appendChild(document.createElement("button"));
      b.type = "button";
      b.textContent = row.n;
      b.dataset.night = row.n;
      b.dataset.won = row.winner === 1 ? "you" : row.winner === -1 ? "double" : "tie";
      b.setAttribute("aria-label", "Night " + row.n + " · " + nightReason(row));
      b.onclick = () => show(row);
    }
    while (group.children.length > total) group.lastElementChild.remove();
    if (total) show(r.rows[(selected || total) - 1] || r.rows.at(-1));
  }
  function refresh() {
    const r = current();
    entry.hidden = !live;
    $("road-footer").classList.toggle("racing", live);
    final.hidden = !over();
    const points = r.gold + " – " + r.blue;
    const result = error
      ? "Retry race"
      : r.waiting
        ? "Racing…"
        : r.fell
          ? "Double fell"
          : !r.rows.length
            ? "Race the Double"
            : points;
    const note = {
      won: "You beat the Double",
      lost: "Race ended",
      behind: "The Double won",
      tie: "Race tied",
      open: "Race the Double",
    };
    title(
      "end-race",
      live || their.length
        ? (r.waiting || error ? result : note[r.verdict] + " · " + points) + " →"
        : "Compare with the Double",
    );
    if (live) {
      title(
        "race-score",
        r.rows.length && !r.fell && !r.waiting && !error ? "You " + points + " Double" : result,
      );
      entry.title = summary(r);
      entry.setAttribute("aria-label", "Race the Double. " + summary(r) + " Open scores.");
      trail(r);
    }
    if (modal.open) {
      // Follow a loading replay to its latest result unless the player
      // has explicitly selected an earlier round.
      if (!group.contains(document.activeElement) && selected === r.rows.length - 1) selected = undefined;
      render(r);
    }
  }
  function message(data) {
    if (!run || !data) return;
    const { night, row, done } = data;
    if (night !== their.length + 1 || night > your.length || !site(row.site) || site(row.site).night !== night)
      throw Error("Mismatched rival night");
    their.push(row);
    if (done) stop();
    refresh();
  }
  function fail() {
    stop();
    error = true;
    refresh();
  }
  // The fallback yields every twelve ticks and stays out of live combat.
  // A failed worker can be replaced by replaying only this public seed.
  function localStep() {
    frame = null;
    if (!run || ended() || their.length >= your.length) return;
    if (!document.hidden && ($("pilgrimage").open || modal.open || $("end-screen").open)) {
      try {
        const end = performance.now() + 8;
        do {
          const o = local.next();
          if (o.done) throw Error("Incomplete race");
          if (o.value) message(o.value);
          if (!local || ended() || their.length >= your.length) return;
        } while (performance.now() < end);
      } catch {
        fail();
        return;
      }
    } else return;
    frame = requestAnimationFrame(localStep);
  }
  function fallback() {
    stop();
    their = [];
    selected = undefined;
    local = RoadRace.ride(RoadWitness, run.seed, run.difficulty);
    refresh();
    frame = requestAnimationFrame(localStep);
  }
  function race() {
    if (!run || ended() || their.length >= your.length || error) return;
    if (local) {
      if (!frame) frame = requestAnimationFrame(localStep);
      return;
    }
    if (location.protocol === "file:" || !window.Worker) return fallback();
    try {
      if (!worker) {
        const child = new Worker(new URL("road/run-race.js?v=25.1.1", document.baseURI));
        worker = child;
        child.onmessage = ({ data }) => {
          if (worker !== child) return;
          try {
            message(data);
          } catch {
            fallback();
          }
        };
        child.onerror = (e) => {
          e.preventDefault();
          if (worker === child) fallback();
        };
        child.onmessageerror = () => {
          if (worker === child) fallback();
        };
      }
      worker.postMessage({ seed: run.seed, mode: run.difficulty, through: your.length });
    } catch {
      fallback();
    }
  }
  function attach(s, enabled) {
    if (s !== run || !s?.road || live !== enabled) clear();
    if (!s?.road) return;
    run = s;
    live = enabled;
    field ||= new Map(s.road.sites.flat().map((o) => [o.id, o]));
    your = RoadRace.history(s);
    refresh();
    if (live) race();
  }
  function open() {
    if (!run) return;
    selected = undefined;
    render();
    modal.showModal();
    modal.scrollTop = 0;
    race();
  }
  entry.onclick = final.onclick = open;
  $("race-close").onclick = $("race-back").onclick = () => modal.close();
  $("race-retry").onclick = () => {
    error = false;
    refresh();
    race();
  };
  document.addEventListener("visibilitychange", () => {
    if (local && !document.hidden) race();
  });
  return { attach, clear };
};
