/* The title's field guide runs isolated fights. The in-game guide only
   shows the rules so it can never replace an active run or practice. */
window.RoadPrimer = function (options) {
  "use strict";
  const { settings, paint, stage, enter, emit, back } = options;
  const $ = (id) => document.getElementById(id),
    menu = $("menu"),
    body = $("menu-content");
  const { lessons, board, prepare, result } = RoadLessons;
  const tests = {
    bridge: {
      name: "Seven heartbeats",
      goal: "Survive the Abbot",
      prompt: "7 HP · Survive the slam",
      mode: "Vigil",
      role: "Walker",
    },
    parish: {
      name: "The drowning fire",
      goal: "Stop the thief",
      prompt: "Stop the thief and live",
      mode: "Torment",
      role: "Sentinel",
    },
  };
  const stamps = new Set(),
    records = [];
  const link = (i) => `<button type="button" data-lesson="${i}">
  <svg aria-hidden="true"><use href="#i-${lessons[i].icon}"/></svg>
  <span>${lessons[i].name}<small>${lessons[i].hint}</small></span>
  ${stamps.has(i) ? '<b aria-label="Completed">✓</b>' : '<b aria-hidden="true">›</b>'}</button>`;
  function guide(title) {
    // Keep the reference sections searchable and the introductory moves
    // short enough to find above the fold on a phone.
    const tips = body.querySelector(".tips");
    let page;
    for (const item of [...tips.children]) {
      if (item.tagName === "H3") {
        page = document.createElement("details");
        const tab = document.createElement("summary");
        tab.textContent = item.textContent;
        page.append(tab);
        tips.append(page);
        item.remove();
      } else page?.append(item);
    }
    tips.before(Object.assign(document.createElement("h3"), { textContent: "Field notes" }));
    if (!title) return;
    const group = document.createElement("div");
    group.id = "short-lessons";
    group.innerHTML = `<h3>Try a short lesson</h3>
   <p>Practice leaves your journey untouched.</p>
   <div>${lessons.map((_, i) => link(i)).join("")}
   <button type="button" id="lesson-fork"><svg aria-hidden="true"><use href="#i-fork"/></svg>
   <span>Choose a toll<small>Two nights to beat the Abbot</small></span>
   ${stamps.has("fork") ? '<b aria-label="Completed">✓</b>' : '<b aria-hidden="true">›</b>'}</button></div>`;
    group.querySelector("#lesson-fork").onclick = () => options.cross(() => stamps.add("fork"));
    group.querySelectorAll("[data-lesson]").forEach((b) => (b.onclick = () => open(+b.dataset.lesson)));
    body.querySelector("h3").before(group);
    const challenges = window.RoadDuels?.cases;
    if (challenges?.length) {
      const more = document.createElement("details");
      more.id = "challenge-list";
      more.innerHTML =
        "<summary>Beat the Double <span>Challenges</span></summary>" +
        "<p>On Torment the Double tried four paths to Vesper. Survive one it lost. Or keep score against it on your next journey.</p>";
      for (const c of challenges) {
        const b = document.createElement("button");
        const victories = c.rows.filter((row) => row.cleared).length;
        b.className = "action";
        b.dataset.challenge = c.slug;
        b.innerHTML =
          "<span>" +
          c.title +
          "</span><small>" +
          (victories ? victories + " of 4 paths cleared" : "Fell on all four") +
          "</small>" +
          (stamps.has(c.slug) ? '<b aria-label="Completed">✓</b>' : '<b aria-hidden="true">›</b>');
        b.onclick = () => options.cross(() => stamps.add(c.slug), c);
        more.append(b);
      }
      const race = document.createElement("button");
      race.type = "button";
      race.id = "offer-race";
      race.className = "action";
      race.innerHTML =
        "<span>" +
        (options.racing() ? "Stop racing" : "Race the Double") +
        "</span><small>Ten nights · Either mode</small><b aria-hidden='true'>›</b>";
      race.onclick = options.race;
      more.append(race);
      const last = document.createElement("p");
      last.textContent =
        "One last chance. Take over before a killing blow or a theft. Then try the Double’s escape.";
      more.append(last);
      for (const c of window.RoadLast?.cases || []) {
        const spec = tests[c.slug],
          b = document.createElement("button");
        b.type = "button";
        b.className = "action";
        b.dataset.escape = c.slug;
        b.innerHTML =
          "<span>" +
          spec.name +
          "</span><small>" +
          spec.mode +
          " · " +
          spec.goal +
          "</small>" +
          (stamps.has(c.slug) ? '<b aria-label="Completed">✓</b>' : '<b aria-hidden="true">›</b>');
        b.onclick = () => lastChance(c);
        more.append(b);
      }
      group.after(more);
    }
  }
  // Build a fresh recording from the same public checkpoint as the
  // simulation. Only a player who survives the handoff earns a mark.
  function lastChance(c) {
    const spec = tests[c.slug];
    function exit() {
      const url = new URL(location.href);
      if (url.searchParams.get("escape") === c.slug) {
        url.searchParams.delete("escape");
        try {
          history.replaceState(null, "", url.href);
        } catch {}
      }
      back();
      $("challenge-list").open = true;
      const b = body.querySelector('[data-escape="' + c.slug + '"]');
      b.focus();
      b.scrollIntoView({ block: "nearest" });
    }
    menu.dataset.page = "lesson";
    body.innerHTML =
      '<div class="eyebrow">' +
      spec.mode +
      ' · One last chance</div><h2 id="lesson-title" tabindex="-1">' +
      spec.name +
      "</h2><p>" +
      spec.prompt +
      '. Move when you’re ready.</p><p id="lesson-step" role="status"></p>' +
      '<button id="lesson-back" class="text-btn">Back to challenges</button>';
    $("lesson-back").onclick = exit;
    menu.scrollTop = 0;
    $("lesson-title").focus({ preventScroll: true });
    const notify = $("lesson-step");
    function* prepare() {
      const s = GrimEngine.create({ checkpoint: c.opening });
      paint().scenery.prepare(s.road.current, "high");
      if (!s.begin()) throw Error("Missing opening");
      const tape = RoadEcho.remember(c.opening, s);
      const player = RoadPlayer.create(c.profile);
      let cmd;
      while (s.phase === "wave" && s.tick < c.ticks) {
        if (s.tick % player.interval === 0) cmd = player.steer(s);
        tape.step(cmd);
        cmd.dash = cmd.knell = false;
        if (s.tick % 12 === 0) yield s.tick;
      }
      const first = tape.first;
      if (!first || first.ticks !== c.ticks || first.won !== c.won || first.lost !== c.lost)
        throw Error("The recording changed");
      const start = tape.tryAgain(null, emit, c.from);
      while (!start.ready) {
        start.seek(12);
        yield c.ticks + start.game.tick;
      }
      // Only the start and objective are supplied. The Double must
      // discover a working line again when the player asks to see one.
      start.objective = spec.prompt;
      const completed = (r) =>
        r && r.pilot === "self" && r.from === c.from && r.won && (!c.won || r.lost < c.lost);
      function retry() {
        if (completed(tape.previous)) stamps.add(c.slug);
        options
          .review()
          .open(tape, null, { exercise: { ...spec, from: c.from, completed }, exit, leave: () => retry });
      }
      return { start, retry };
    }
    const it = prepare();
    function advance() {
      if (!menu.open || !notify.isConnected) return;
      try {
        const start = performance.now();
        do {
          const r = it.next();
          if (r.done) {
            menu.close();
            enter(r.value.start, c.from, r.value.retry, true);
            return;
          }
          notify.textContent =
            "Retracing the fight · " + Math.floor((100 * r.value) / (c.ticks + c.from)) + "%";
        } while (performance.now() - start < 10);
        setTimeout(advance, 0);
      } catch (err) {
        notify.textContent = "Couldn’t retrace this night.";
        console.error(err);
      }
    }
    requestAnimationFrame(advance);
  }
  function show(i, html) {
    if (!menu.open) back();
    menu.dataset.page = "lesson";
    body.innerHTML = `<div class="eyebrow">Vigil · Lesson ${i + 1} of ${lessons.length}</div>
    <h2 id="lesson-title" tabindex="-1">${lessons[i].name}</h2>${html}
    <button id="lesson-back" class="text-btn">Back to field guide</button>`;
    $("lesson-back").onclick = back;
    menu.scrollTop = 0;
    $("lesson-title").focus({ preventScroll: true });
  }
  function place(i) {
    const { posts, game } = board(),
      arena = paint(),
      plan = game.road.current;
    arena.scenery.prepare(plan, "high");
    show(
      0,
      `<p class="lesson-task">The knight stands still. Which perch lets a Bone Spire stop the thief on the gold path?</p>
   <div class="lesson-stage">
    <canvas id="lesson-map" width="960" height="640" aria-label="A is east of the ring. B is just below the thief’s entrance to the north."></canvas>
    <canvas id="lesson-film" width="960" height="640" aria-label="Night one with the chosen tower position" hidden></canvas>
    ${posts.map((p, j) => `<button type="button" class="lesson-pin" data-spot="${j}" style="left:${p.x / 9.6}%;top:${p.y / 6.4}%" aria-label="Try perch ${p.name}">${p.name}</button>`).join("")}
    <button id="lesson-skip" hidden>Skip to result</button>
   </div>
   <div class="lesson-picks">${posts.map((p, j) => `<button type="button" class="action" data-spot="${j}">Perch ${p.name}<small></small></button>`).join("")}</div>
   <p id="lesson-note" role="status">Both blue perches shoot over stone and reach 30% farther.</p>
   <div class="lesson-nav"><button id="lesson-play" class="action" hidden></button>
    <button id="lesson-next" class="text-btn">Skip to movement</button></div>`,
    );
    const floor = $("lesson-map"),
      film = $("lesson-film"),
      note = $("lesson-note"),
      play = $("lesson-play"),
      skip = $("lesson-skip");
    const ctx = film.getContext("2d");
    const pins = [...body.querySelectorAll("[data-spot]")];
    const active = () => menu.open && floor.isConnected;
    const ui = { mouse: { inside: false }, nativeSize: true, fps: 0 };
    let ticket = 0;
    let chosen = null;
    function describe() {
      for (const b of pins) {
        const j = +b.dataset.spot,
          r = records[j];
        b.setAttribute("aria-pressed", String(chosen === j));
        const score = b.querySelector("small");
        if (score)
          score.textContent = r
            ? (r.cleared ? "Survived" : "Fell") + " · " + r.lit + "/4 fires"
            : "Try this post";
      }
      arena.scenery.survey(floor, game, plan, (g) => {
        if (chosen == null) return;
        const p = posts[chosen];
        g.fillStyle = "#9fdfff12";
        g.strokeStyle = "#bdffffae";
        g.lineWidth = 3;
        g.beginPath();
        g.arc(p.x, p.y, p.range, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      });
    }
    function done(j, opening, r, personal = false) {
      const p = posts[j];
      chosen = j;
      floor.hidden = false;
      film.hidden = skip.hidden = true;
      for (const b of pins) b.hidden = false;
      if (!personal) records[j] = r;
      if (r.safe) stamps.add(0);
      describe();
      note.textContent = personal
        ? `Your defense · ${r.cleared ? "Survived" : "Fell"} · ${r.lit}/4 fires. ${r.cleared && r.safe ? "You saved the fire and lived." : r.safe ? "The fire held. Thin the crowd yourself." : "Try moving toward the gold path before the theft."}`
        : r.safe
          ? `${p.name} saves the fire. The crowd kills the knight. Only one red lane is covered. Try clearing the other yourself.`
          : `${p.name} covers two red lanes. You live, but the thief takes a fire. Try hunting it yourself.`;
      $("lesson-next").className = "primary";
      $("lesson-next").innerHTML = 'Next lesson <svg><use href="#i-arrow"/></svg>';
      play.hidden = false;
      play.textContent = "Fight from " + p.name;
      play.onclick = () => {
        const a = RoadWitness.revisit(opening, false, emit);
        menu.close();
        enter(
          a,
          0,
          () => {
            back();
            place({ j, opening, r: a.result ? result(a.game) : null });
          },
          true,
        );
      };
    }
    function preview(j) {
      const run = board(),
        s = run.game;
      const opening = run.start(j);
      const id = ++ticket;
      chosen = j;
      describe();
      skip.hidden = settings.reduced;
      play.hidden = true;
      for (const b of pins) if (b.classList.contains("lesson-pin")) b.hidden = true;
      note.textContent =
        "Perch " +
        posts[j].name +
        (settings.reduced ? " · Playing through the night…" : " · Night 1 at four times speed");
      arena.reset();
      let start,
        fast = settings.reduced;
      skip.onclick = () => {
        fast = true;
        skip.hidden = true;
      };
      function frame(now) {
        if (!active() || id !== ticket) return;
        start ??= now;
        // A slow display can fall behind a 4× replay. Catch up with
        // real ticks, allowing time for clicks between short slices.
        const target = fast ? Infinity : Math.min(s.tick + 96, Math.ceil((now - start) * 0.24));
        const before = s.tick,
          t0 = performance.now();
        while (s.phase === "wave" && s.tick < target) {
          s.step({});
          if (s.tick % 12 === 0 && performance.now() - t0 > 20) break;
        }
        if (s.phase !== "wave") {
          done(j, opening, result(s));
          return;
        }
        if (!fast) {
          arena.tick((s.tick - before) / 60);
          arena.render(s, ui);
          ctx.drawImage(stage, 0, 0, film.width, film.height);
          film.hidden = false;
          floor.hidden = true;
        }
        if (fast) setTimeout(frame, 0);
        else requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    }
    for (const b of pins) b.onclick = () => preview(+b.dataset.spot);
    $("lesson-next").onclick = () => open(1);
    describe();
    if (i) done(i.j, i.opening, i.r || records[i.j], !!i.r);
  }
  function complete(index, attempt) {
    const spec = lessons[index];
    if (!attempt.finished) {
      back();
      return;
    }
    if (attempt.won) stamps.add(index);
    const more = index + 1 < lessons.length;
    show(
      index,
      `<div class="lesson-result" data-won="${attempt.won}">
    <svg aria-hidden="true"><use href="#i-${spec.icon}"/></svg>
    <h3>${attempt.won ? "Well done" : "Try another move"}</h3>
    <p>${attempt.won ? spec.won : spec.missed}</p></div>
    <div class="lesson-nav">
    <button id="lesson-again" class="action">Try again</button>
    <button class="primary" id="lesson-next">${more ? "Next lesson" : "Main menu"} <svg><use href="#i-arrow"/></svg></button>
    </div>`,
    );
    $("lesson-again").onclick = () => open(index);
    $("lesson-next").onclick = () => (more ? open(index + 1) : menu.close());
  }
  function open(index) {
    if (index === 0) {
      place();
      return;
    }
    paint();
    const spec = lessons[index];
    show(
      index,
      `<p>${spec.hint}. The fight starts on your first move.</p><p class="lesson-progress" id="lesson-step" role="status">Tracing the Double’s steps…</p>`,
    );
    const notify = $("lesson-step");
    const it = prepare(index, emit);
    function slice() {
      if (!menu.open || !notify.isConnected) return;
      try {
        const t = performance.now();
        do {
          const r = it.next();
          if (r.done) {
            menu.close();
            enter(r.value, spec.tick, () => complete(index, r.value), true);
            return;
          }
          notify.textContent = "Night " + r.value.night + " · " + Math.floor(r.value.tick / 60) + "s";
        } while (performance.now() - t < 12);
        setTimeout(slice, 0);
      } catch (err) {
        notify.textContent = "Couldn’t reach this moment.";
        console.error(err);
      }
    }
    requestAnimationFrame(slice);
  }
  return { guide, open };
};
