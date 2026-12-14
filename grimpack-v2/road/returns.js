/* Past forks on this run only. Each comparison starts from the player's
   same quiet dawn. The trials share neither a live engine nor progress. */
window.RoadReturns = function (paint, enter, emit, cross) {
  "use strict";
  const W = RoadWitness,
    J = BellRoad;
  const $ = (id) => document.getElementById(id);
  const modal = $("other-roads"),
    select = $("other-night"),
    container = $("other-cards");
  const saved = [];
  let active, stop;
  const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
  function remember(s, plan) {
    const fork = W.remember(s, plan);
    if (fork) saved.push({ ...fork, results: [], taken: [] });
  }
  // Keep these dawns separate from the engine checkpoint. Including
  // earlier forks inside every dawn would double its size repeatedly.
  // Bind to the exact current save. Old or absent archives are harmless.
  function archive(key, text) {
    if (!saved.length) return;
    try {
      localStorage.setItem(key + "-forks", JSON.stringify({ version: 1, text, dawns: saved.map((f) => f.dawn) }));
    } catch {
      /* A full disk must never disable the playable save. */
    }
  }
  function restore(key, text, run) {
    if (!text) return;
    try {
      const raw = localStorage.getItem(key + "-forks");
      if (!raw || raw.length > 2000000) return;
      const bundle = JSON.parse(raw);
      if (
        bundle.version !== 1 ||
        bundle.text !== text ||
        !Array.isArray(bundle.dawns) ||
        bundle.dawns.length > J.forks.length
      )
        return;
      const { sites, track } = run.road,
        path = J.trace(run.road);
      for (const dawn of bundle.dawns) {
        const d = RoadLedger.parse(dawn),
          night = d.wave + 1;
        if (d.phase !== "road" || d.seed !== run.seed || d.difficulty !== run.difficulty || d.horde !== run.horde)
          continue;
        const k = J.forks.indexOf(night);
        if (k < 0 || k >= path.length || night <= (saved.at(-1)?.night || 0)) continue;
        if (JSON.stringify(d.track) !== JSON.stringify(track.slice(0, d.wave))) continue;
        const site = sites[d.wave].find((p) => p.id === track[d.wave].id).name;
        saved.push({ dawn, index: Number(path[k]), night, site, results: [], taken: [] });
      }
    } catch {
      /* Optional history. The actual run is already restored. */
    }
  }
  function clear() {
    saved.length = 0;
    active = null;
    if (modal.open) modal.close();
    cancel();
  }
  function cancel() {
    stop?.();
    stop = null;
    paint.release();
    container.replaceChildren();
  }
  function facts(first) {
    if (!first.cleared) return "Fell · " + first.hurt + " damage";
    return first.hurt + " damage · " + (first.loss ? "fire lost" : "fire safe");
  }
  function simulate(fork, i) {
    if (active !== fork || !modal.open) return;
    const take = W.rehearse(fork.dawn, i, emit);
    modal.close();
    cancel();
    enter(take, 0, () => {
      if (take.result && !take.result.watching) fork.taken[i] = take.result;
      open(fork);
    });
  }
  function refresh(fork) {
    cancel();
    active = fork;
    modal.scrollTop = 0;
    select.value = String(fork.night);
    const n = fork.night,
      name = J.bossName(n);
    $("other-cross").hidden = true;
    let s;
    try {
      s = GrimEngine.create({ checkpoint: fork.dawn });
      if (s.phase !== "road" || s.road.offers.length !== 2) throw Error("Missing fork");
    } catch {
      $("other-start").textContent = "";
      $("other-about").textContent = "This fork could not be recovered.";
      $("other-status").textContent = "Pick another night or return to the results.";
      return;
    }
    $("other-cross").hidden = !cross;
    $("other-cross").onclick = () => {
      if (!modal.open || active!==fork) return;
      // Retain only this visit's four scores, exactly like the live
      // comparison. The original fork was saved before the first draft.
      fork.trial ||= RoadTrial.create(fork.dawn);
      modal.close();
      cancel();
      cross(fork.trial, () => open(fork));
    };
    const list = s.road.offers,
      all = [...list, ...list.map((o) => o.early)];
    const forecast = RoadFates.compare(s);
    const lead = forecast ? all.indexOf(forecast.best) : -1;
    const hp = Math.ceil(s.player.hp);
    $("other-start").textContent =
      hp +
      " HP · " +
      plural(s.lights.filter(Boolean).length, "fire") +
      " · " +
      plural(s.towers.length, "tower") +
      " · " +
      s.ashes +
      " ash";
    $("other-about").textContent =
      "Starting with your gear, the Double plays each choice through " +
      name +
      ". It handles the draft and the later forks.";
    const set = (text) => {
      if ($("other-status").textContent !== text) $("other-status").textContent = text;
    };
    const cells = [];
    for (const [j, plan] of list.entries()) {
      const article = document.createElement("article");
      const party = plan.site.company,
        other = plan.passed;
      article.innerHTML =
        '<header><canvas width="480" height="320" aria-hidden="true"></canvas><div><h3>' +
        plan.site.name +
        "</h3><span>" +
        party.name +
        " here</span><small>" +
        other.name +
        " with " +
        name +
        " unless you ring early</small></div></header>";
      paint.survey(article.querySelector("canvas"), s, plan);
      for (const i of [j, j + 2]) {
        const b = document.createElement("button"),
          called = i > 1;
        const label = called ? "Ring early" : J.gifts[plan.gift].short;
        const yours = i === fork.index;
        b.className = "other-option" + (yours ? " yours" : "");
        b.dataset.index = i;
        const title = label + " at " + plan.site.name;
        b.title = "Watch " + title;
        b.innerHTML =
          '<span class="other-move"><b>' +
          label +
          "</b>" +
          (yours ? "<em>Your road</em>" : "") +
          (i === lead ? '<em class="foreseen">Double’s pick</em>' : "") +
          '</span><small class="other-now">Night ' +
          n +
          ' · Preparing…</small><span class="other-end">At the bell · Waiting…</span><span class="view-fight"><i aria-hidden="true">▶</i> Watch</span>';
        if (fork.taken[i]) {
          const result = document.createElement("span");
          result.className = "other-attempt";
          result.textContent = "Your retry · " + facts(fork.taken[i]);
          b.append(result);
        }
        const first = b.querySelector(".other-now"),
          later = b.querySelector(".other-end");
        cells[i] = { first, later };
        b.onclick = () => simulate(fork, i);
        article.append(b);
      }
      container.append(article);
    }
    function summary() {
      const done = fork.results.filter(Boolean);
      if (done.length < 4) {
        set("Simulating through " + name + " · " + done.length + " of 4 finished");
        return;
      }
      const survived = done.filter((r) => r.cleared);
      const kept = survived.filter((o) => o.lost === 0);
      if (!survived.length) return set("The Double fell on all four roads.");
      if (survived.length === 4 && kept.length === 4) {
        const damage = done.map((o) => o.hurt);
        const lo = Math.min(...damage),
          hi = Math.max(...damage);
        return set(
          "All four choices kept every fire · " + (hi === lo ? lo : lo + "–" + hi) + " damage taken in total",
        );
      }
      set("The Double survived " + survived.length + " of 4 times · " + kept.length + " without a theft");
    }
    function update({ index, result, progress }) {
      if (fork !== active || !modal.open) return;
      const { first, later } = cells[index];
      const log = result?.first || progress.first;
      if (log) first.textContent = "Night " + n + " · " + facts(log);
      if (result) {
        fork.results[index] = result;
        later.className = "other-end " + (result.cleared ? "lives" : "lost");
        later.textContent = result.cleared
          ? "Survived · " + plural(result.fires, "fire") + " · " + result.hp + " HP"
          : "Fell on Night " + result.end;
        summary();
      } else if (!log) {
        const now = progress.night === n ? first : later;
        const sec = Math.floor(progress.tick / 60);
        const note = "Night " + progress.night + " · " + sec + "s";
        if (now.textContent !== note) now.textContent = note;
      }
    }
    summary();
    fork.results.forEach((result, index) => update({ index, result }));
    const remaining = [0, 1, 2, 3].filter((i) => !fork.results[i]);
    if (remaining.length)
      stop = RoadComparison({ dawn: fork.dawn, options: {}, key: "way", indices: remaining }, update, (e) => {
        set("The comparison stopped. Pick a fight to watch it on its own.");
        console.error(e);
      });
  }
  function open(at = active || saved.at(-1)) {
    if (!at) return;
    select.replaceChildren(
      ...saved
        .slice()
        .reverse()
        .map((o) => new Option("Night " + o.night + " · " + o.site, o.night)),
    );
    modal.showModal();
    refresh(at);
  }
  select.onchange = () => refresh(saved.find((f) => f.night === +select.value));
  $("other-finish").onclick = $("other-close").onclick = () => modal.close();
  modal.onclose = () => {
    if (!modal.open) cancel();
  };
  return {
    get available() {
      return !!saved.length;
    },
    clear,
    remember,
    archive,
    restore,
    open,
  };
};
