/* Practice an open decision through the next boss. Keep an immutable
   public dawn and a small scorecard in memory. The engine still drafts,
   travels and fights through the same commands as a full journey. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("../engine.js"), require("./pilgrimage.js"));
  else root.RoadTrial = build(root.GrimEngine, root.BellRoad);
})(globalThis, function (Engine, Road) {
  "use strict";
  const wounds = (s) => Object.values(s.stats.received).reduce((a, b) => a + b, 0);
  function create(dawn, challenge = null) {
    const first = Engine.create({ checkpoint: dawn });
    const night = first.wave + 1,
      stop = night < 6 ? 5 : 10;
    if (first.phase !== "road" || !Road.forks.includes(night) || first.road.offers.length !== 2)
      throw Error("Start a trial at a fork");
    const options = first.road.offers.flatMap((plan) =>
      [plan, plan.early].map((p) => ({
        site: p.site.name,
        id: p.site.id,
        early: !!p.called,
        gift: p.gift,
        waiting: p.passed,
        called: p.called,
      })),
    );
    if (
      challenge &&
      (challenge.dawn !== dawn ||
        challenge.rows.length !== options.length ||
        options.some((p, i) => p.site !== challenge.rows[i].site || p.early !== challenge.rows[i].called))
    )
      throw Error("Challenge does not match the opening");
    const initial = wounds(first),
      baseline = first.stats.stolen,
      scores = options.map(() => null);
    const rivals = new Map();
    let own, last, opening;
    const info = {
      night,
      stop,
      options,
      challenge,
      // The first choice sets the challenge. Later drafts, posts and
      // forks stay open. There is never a penalty for trying a clear.
      rival(plan) {
        if (!challenge) return;
        const at = options.findIndex((p) => p.id === plan.site.id && p.early === !!plan.called);
        return challenge.rows[at];
      },
      scores,
      seed: first.seed,
      mode: first.diff.name,
      boss: Road.bossName(night),
      elites: first.road.shadows.reduce((n, b) => n + b.count, 0),
      fires: first.lights.filter(Boolean).length,
      hp: Math.ceil(first.player.hp),
      restart(emit) {
        own = Engine.create({ checkpoint: dawn, emit });
        last = opening = null;
        return own;
      },
      release() {
        own = null;
      },
      record(s) {
        if (s === own && s.wave === night && (s.phase === "over" || s.phase === "road"))
          opening = Math.round(wounds(s) - initial);
      },
      // The comparison worker groups the two blessings before the two
      // bells. The result table groups both choices at the same site.
      compare(result, simulate, receive) {
        const i = result.index;
        if (rivals.has(i)) {
          receive(rivals.get(i));
          return;
        }
        const index = (i >> 1) + (i % 2) * 2;
        const job = { key: "way", dawn, options: {}, indices: [index] };
        return simulate(
          job,
          (update) => {
            if (update.progress) return receive(null, update.progress.night);
            const rival = update.result;
            if (rival?.site !== options[i].site || rival.called !== options[i].early) return receive(null);
            const score = {
              won: rival.cleared,
              wave: rival.end,
              lost: rival.lost,
              damage: rival.hurt,
              opening: rival.first.hurt,
            };
            rivals.set(i, score);
            receive(score);
          },
          () => receive(null),
        );
      },
      ended(s) {
        return (
          own === s && (s.phase === "over" || s.phase === "win" || (s.phase === "road" && s.wave === stop))
        );
      },
      finish(s) {
        if (!info.ended(s)) throw Error("Attempt has not reached its end");
        if (last) return last;
        const choice = s.road.track[night - 1];
        const index = options.findIndex((p) => p.id === choice.id && p.early === !!choice.called);
        if (index < 0) throw Error("Unknown road");
        const won = s.phase !== "over";
        last = {
          index,
          won,
          wave: s.wave,
          fires: s.lights.filter(Boolean).length,
          lost: s.stats.stolen - baseline,
          damage: Math.round(wounds(s) - initial),
          opening,
          cause: s.stats.cause,
        };
        if (challenge) last.rescued = won && !challenge.rows[index].cleared;
        const previous = scores[index];
        if (!previous || better(last, previous)) scores[index] = last;
        return last;
      },
    };
    return info;
  }
  // A later defeat beats an earlier one. A clear with no theft remains
  // worth more than a rekindled fire, even with identical final flames.
  function better(a, b) {
    if (a.won !== b.won) return a.won;
    if (a.wave !== b.wave) return a.wave > b.wave;
    if (a.lost !== b.lost) return a.lost < b.lost;
    return a.damage < b.damage;
  }
  function match(test, result, panel) {
    const table = panel.querySelector("table");
    const note = panel.querySelector(".trial-note");
    const body = table.querySelector("tbody");
    const head = table.querySelector("thead");
    const label = panel.querySelector("#trial-label");
    const switcher = panel.querySelector("#trial-match");
    const original = [body.innerHTML, head.innerHTML, note.innerHTML];
    let running,
      duel = false;
    const cancel = () => {
      running?.();
      running = null;
    };
    switcher.onclick = () => {
      cancel();
      duel = !duel;
      switcher.setAttribute("aria-pressed", String(duel));
      if (!duel) {
        [body.innerHTML, head.innerHTML, note.innerHTML] = original;
        label.textContent = "Best tries this visit";
        switcher.textContent = "Compare Double";
        return;
      }
      switcher.textContent = "All tries";
      label.textContent = "Playing the Double…";
      head.innerHTML = "";
      body.innerHTML = '<tr><td aria-live="polite">Tracing the fork…</td></tr>';
      note.textContent = "Same first choice. The Double handles its own cards, towers and fights.";
      running = test.compare(result, RoadComparison, (other, night) => {
        if (!duel) return;
        if (!other) {
          const message = night ? "Playing Night " + night + "…" : "Couldn’t retrace this fork.";
          const cell = body.querySelector("td");
          if (cell.textContent !== message) cell.textContent = message;
          return;
        }
        const row = (
          name,
          r,
        ) => `<tr><th scope="row">${name}</th><td>${r.won ? "Clear" : "Fell · " + r.wave}</td>
        <td>${r.lost}</td><td>${r.opening ?? "—"}</td><td>${r.damage}</td></tr>`;
        label.textContent = better(result, other)
          ? "You lead"
          : better(other, result)
            ? "The Double leads"
            : "Even match";
        head.innerHTML = `<tr><th scope="col">Knight</th><th scope="col">Result</th><th scope="col">Stolen</th>
          <th scope="col">Night ${test.night}</th><th scope="col">Total</th></tr>`;
        body.innerHTML = row("You", result) + row("Double", other);
        note.textContent =
          "Same first choice. Damage on Night " +
          test.night +
          " and in total. A clear wins, then fewer thefts, then less damage.";
      });
    };
    return cancel;
  }
  function present(test, result, { go, leave, guide, returnTo }) {
    const panel = document.getElementById("bell-trial");
    const icon = (k) => '<svg aria-hidden="true"><use href="#i-' + k + '"/></svg>';
    const { night, stop, boss, options, elites, challenge } = test;
    const journey = stop - night + 1;
    const title = result?.rescued
      ? "You outlived the Double"
      : !result
        ? challenge
          ? challenge.title
          : stop === 5
            ? "The Abbot’s due"
            : "Vesper’s due"
        : result.won
          ? result.lost === 0
            ? "Every flame held"
            : "Through the bell"
          : result.cause === "Last light"
            ? "The last fire died"
            : "Fallen on Night " + result.wave;
    const charge = (amount) => amount + (amount === 1 ? " elite" : " elites");
    function intro() {
      if (challenge) {
        const cell = (r) => (r.cleared ? "Clear" : "<strong>Fell · " + r.end + "</strong>");
        const road = (i) =>
          '<tr><th scope="row">' +
          options[i].site +
          "</th><td>" +
          cell(challenge.rows[i]) +
          "</td><td>" +
          cell(challenge.rows[i + 1]) +
          "</td></tr>";
        return (
          "<p>Beat Vesper on a path where the Double fell. Pick a place and a toll, then make the rest of the journey yours.</p>" +
          '<table class="four-paths"><caption>The Double’s four attempts</caption>' +
          '<thead><tr><th scope="col">First road</th><th scope="col">Blessing</th><th scope="col">Ring early</th></tr></thead>' +
          "<tbody>" +
          road(0) +
          road(2) +
          "</tbody></table>" +
          '<p class="trial-note">' +
          test.hp +
          " health · " +
          test.fires +
          " fires · " +
          charge(elites) +
          " at the bell. Practice leaves your journey untouched.</p>"
        );
      }
      return `<p>Choose a road and defeat ${boss} with at least one fire lit.</p>
      <div class="trial-rules">
      <div>${icon("cards")}<p><strong>Take the blessing</strong>The company you pass joins ${boss} as elites.</p></div>
      <div>${icon("bell")}<p><strong>Ring early</strong>Fight both companies here. Give up the blessing. Neither joins ${boss}.</p></div>
      </div>
      <p class="trial-note">${elites ? charge(elites) + " already at the bell. " : ""}Your journey and records stay untouched.</p>`;
    }
    function tally() {
      const p = options[result.index];
      const rows = options
        .map((m, i) => {
          const best = test.scores[i];
          return `<tr ${i === result.index ? 'aria-current="true"' : ""}><th scope="row">${m.site}<small>${m.early ? "Rang early" : Road.gifts[m.gift].name}</small></th>
        <td>+${m.waiting?.count || 0}</td>
        <td>${best ? (best.won ? "Clear" : "Fell · " + best.wave) : "—"}</td>
        <td>${best ? best.lost : "—"}</td><td>${best ? best.damage : "—"}</td></tr>`;
        })
        .join("");
      const band = p.waiting || p.called;
      const effect = p.early
        ? "You fought " + RoadTimetable.company([band]) + " early. None joined " + boss + "."
        : "You took " +
          Road.gifts[p.gift].name +
          ". " +
          RoadTimetable.company([band]) +
          " marched on to join " +
          boss +
          ".";
      const note = challenge
        ? (result.rescued
            ? "You cleared a path the Double lost."
            : "Win a path marked Fell to beat the Double.") +
          ' <a class="watch-clear" href="' +
          "https://media.nanoodle.com/subnano/2026-12-14-grimpack-v2/play/compare/index.html?case=" + encodeURIComponent(challenge.slug) +
          '" target="_blank" rel="noopener">Watch both fights ↗</a>'
        : "Elites sent by the first choice alone. " +
          (journey > 2 ? "Later choices can change. " : "") +
          "Try again from the same dawn.";
      return `<p>${effect}</p>
        <p class="trial-current">${result.fires} lit · ${result.lost} stolen · ${result.damage} damage taken</p>
        <table><caption><span id="trial-label" aria-live="polite">Best tries this visit</span> <button type="button" class="text-btn" aria-pressed="false" id="trial-match">Compare Double</button></caption>
         <thead><tr><th scope="col">First choice</th><th scope="col">Elites</th><th scope="col">Result</th><th scope="col">Stolen</th><th scope="col">Damage</th></tr></thead>
         <tbody>${rows}</tbody></table>
        <p class="trial-note">${note}</p>`;
    }
    panel.dataset.side = stop === 5 ? "vale" : "ascent";
    panel.innerHTML = `<div class="eyebrow">Practice · ${test.mode} · <span class="trial-nights">Nights </span>${night}–${stop}</div>
    <h2 id="trial-title" tabindex="-1">${title}</h2>
    ${result ? tally() : intro()}
    <button type="button" class="primary" id="trial-go">${result ? "Try again" : "Choose a road"} ${icon("arrow")}</button>
    <button type="button" class="text-btn" id="trial-exit">${returnTo || (guide ? "Back to field guide" : "Main menu")}</button>`;
    const cancel = result && match(test, result, panel);
    const close = (fn) => () => {
      if (cancel) cancel();
      panel.oncancel = null;
      panel.close();
      panel.replaceChildren();
      fn();
    };
    panel.querySelector("#trial-go").onclick = close(go);
    panel.querySelector("#trial-exit").onclick = close(leave);
    panel.oncancel = (e) => {
      e.preventDefault();
      close(leave)();
    };
    panel.showModal();
    panel.scrollTop = 0;
    panel.querySelector("h2").focus({ preventScroll: true });
  }
  return { create, present, better };
});
