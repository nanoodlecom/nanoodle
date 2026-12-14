/* A marginal drawing of the last night. Scrubbing touches only pen
   strokes. The engine runs again only if the player asks to practice. */
window.RoadPractice = function (options) {
  "use strict";
  const { paint, fmt, emit, enter, scout, settings } = options;
  const $ = (id) => document.getElementById(id);
  const modal = $("rehearsal"),
    canvas = $("echo-floor"),
    slider = $("echo-seek"),
    message = $("echo-state");
  const HZ = GrimEngine.HZ;
  const clock = (t) => fmt(t / HZ);
  const stamp = (t) => clock(t) + "." + Math.floor(((t % HZ) * 10) / HZ);
  const gold = "#ffcf70",
    ash = "#8de4ff";
  const note = "One night only. Your records stay as they are.";
  const unit = $("echo-unit"),
    copy = $("echo-copy").textContent;
  const changes = new WeakMap();
  const searches = new WeakMap();
  const rescue = $("echo-rescue");
  const escape = $("echo-escape"),
    searchesOnFoot = new WeakMap();
  const solution = () => searchesOnFoot.get(memory)?.answer;
  const preview = (t) => (!scanning && solution()?.from === t ? solution() : null);
  const choices = [unit, slider, ...modal.querySelectorAll("button:not(#echo-close)")];
  let link,
    book,
    source,
    change,
    memory,
    scene,
    wounds,
    reads,
    legend,
    paragraph,
    scanning = false,
    busy = null;

  function label(node, value) {
    $(node).textContent = value;
  }

  function summary(result, title, color) {
    const row = document.createElement("div");
    const name = document.createElement("b"),
      end = document.createElement("strong"),
      score = document.createElement("small");
    name.textContent = title;
    name.style.color = color;
    const outcome = result.standing
      ? result.hp + " HP"
      : result.won
        ? "Cleared"
        : result.cause === "Last light"
          ? "Last light"
          : "Fell";
    end.textContent = outcome + " · " + stamp(result.ticks);
    score.textContent =
      result.damage +
      " damage taken · " +
      result.kills +
      " slain" +
      (result.lost ? " · Fire stolen" : result.cords ? " · " + result.cut + "/" + result.cords + " cut" : "");
    row.append(name, end, score);
    $("echo-summary").append(row);
  }
  // Private study of the original inputs. Draw one actual lead and
  // the matching position from this run, including a change of post.
  function study(ctx, t) {
    const readings = memory.first.eyes;
    const current = readings.findLast((v) => v.t <= t && v.until > t);
    const points = memory.first.points;
    const ink = change && !memory.previous ? ash : gold;
    ctx.save();
    ctx.lineJoin = ctx.lineCap = "round";
    const pen = (color, width) => {
      ctx.strokeStyle = "#0d0705";
      ctx.lineWidth = width + 6;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    // Leave the present mark and the trail leading to it, but use
    // only the active run. A second knight has a different observer.
    const path = points.filter((p) => p.t <= t && t - p.t < 3 * HZ);
    const here = path.at(-1);
    if (here) {
      ctx.beginPath();
      for (const p of path) ctx.lineTo(p.x, p.y);
      pen(ink, 5);
      ctx.beginPath();
      ctx.arc(here.x, here.y, 13, 0, Math.PI * 2);
      ctx.fillStyle = ink;
      ctx.fill();
      pen("#fff6df", 3);
    }
    if (current) {
      const { start, aim, actual } = current;
      const red = "#ff806c";
      const pin = { x: Math.max(31, Math.min(929, aim.x)), y: Math.max(23, Math.min(617, aim.y)) };
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(pin.x, pin.y);
      ctx.setLineDash([9, 10]);
      pen(red, 4);
      ctx.setLineDash([]);
      if (actual) {
        ctx.beginPath();
        ctx.moveTo(pin.x, pin.y);
        ctx.lineTo(actual.x, actual.y);
        pen("#ffead6", 2);
        ctx.beginPath();
        for (const [dx, dy] of [
          [0, -1],
          [1, 0],
          [0, 1],
          [-1, 0],
        ])
          ctx.lineTo(actual.x + 27 * dx, actual.y + 27 * dy);
        ctx.closePath();
        pen("#fff9ee", 6);
      }
      const { x, y } = pin;
      ctx.beginPath();
      ctx.moveTo(x - 25, y);
      ctx.quadraticCurveTo(x, y - 28, x + 25, y);
      ctx.quadraticCurveTo(x, y + 28, x - 25, y);
      ctx.closePath();
      ctx.fillStyle = "#360807";
      ctx.fill();
      pen(red, 4);
      ctx.beginPath();
      ctx.ellipse(x, y, 5, 10, 0, 0, Math.PI * 2);
      ctx.fillStyle = "#ffecd8";
      ctx.fill();
    }
    ctx.restore();
  }
  function draw(ctx, actors) {
    const comparing = change && !memory.previous;
    const t = +slider.value,
      all = (comparing ? source : memory).first.points;
    ctx.save();
    ctx.fillStyle = "#07070be0";
    ctx.globalAlpha = 0.61;
    ctx.fillRect(0, 0, 960, 640);
    ctx.globalAlpha = 1;
    function disc(p, r, ink, edge, width = 4) {
      ctx.fillStyle = ink;
      ctx.strokeStyle = edge;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    for (const w of scene.map.barriers) {
      ctx.fillStyle = "#524336";
      ctx.strokeStyle = "#a7916d";
      ctx.lineWidth = 3;
      ctx.fillRect(w.c * 40 + 2, w.r * 40 + 2, 36, 36);
      ctx.strokeRect(w.c * 40 + 2, w.r * 40 + 2, 36, 36);
    }
    if (change) {
      const from = change.start,
        to = scene.towers[change.index];
      ctx.beginPath();
      ctx.setLineDash([8, 9]);
      ctx.lineWidth = 4;
      ctx.strokeStyle = ash;
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.setLineDash([]);
      disc(from, 24, "#18120faa", gold, 3);
      disc(to, 36, "#102636", ash);
    }
    const active = scene.towers[unit.selectedIndex];
    if (!$("echo-test").hidden && active && scene.towers.length > 1) {
      ctx.setLineDash([14, 7]);
      disc(active, 42, "#00000000", "#fae7ae", 4);
      ctx.setLineDash([]);
    }
    for (const tower of scene.towers) {
      const img = actors?.[tower.type];
      disc(tower, 28, "#170f0b", "#c5a875", 2);
      if (img?.width) ctx.drawImage(img, tower.x - 28, tower.y - 34, 56, 56);
    }
    if (scanning) {
      study(ctx, t);
      ctx.restore();
      return;
    }
    // Draw the whole journey faintly, then retrace the last three
    // seconds in light. A dashed second trail survives monochrome.
    function stroke(points, ink, other = false) {
      const index = points.findLastIndex((p) => p.t <= t),
        mark = points[index];
      if (!mark) return;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      function line(from, until, opacity, wide) {
        ctx.globalAlpha = opacity;
        ctx.beginPath();
        for (let i = from; i <= until; i++) ctx.lineTo(points[i].x, points[i].y);
        ctx.setLineDash(other ? [12, 11] : []);
        ctx.lineWidth = wide + 5;
        ctx.strokeStyle = "#040305f0";
        ctx.stroke();
        ctx.lineWidth = wide;
        ctx.strokeStyle = ink;
        ctx.stroke();
      }
      line(index, points.length - 1, 0.22, 5);
      line(0, index, 0.47, 6);
      let from = index;
      while (from > 0 && points[from - 1].t > t - 3 * HZ) from--;
      line(from, index, 1, 8);
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
      for (let i = from; i < index; i++)
        if (points[i].dash && !points[i + 1].dash) disc(points[i], 7, ink, "#190f0c");
      return mark;
    }
    const original = stroke(all, gold);
    const branch = preview(t);
    const alternate = branch ? null : comparing ? memory.first : memory.previous;
    const other = alternate && stroke(alternate.points, ash, true);
    for (const p of memory.first.points) {
      if (!p.hit) continue;
      ctx.globalAlpha = p.t <= t ? 1 : 0.39;
      const r = Math.abs(p.t - t) < HZ ? 16 : 10;
      ctx.beginPath();
      ctx.moveTo(p.x - r, p.y - r);
      ctx.lineTo(p.x + r, p.y + r);
      ctx.moveTo(p.x + r, p.y - r);
      ctx.lineTo(p.x - r, p.y + r);
      ctx.strokeStyle = "#1a0301";
      ctx.lineWidth = 12;
      ctx.stroke();
      ctx.strokeStyle = "#ff6d55";
      ctx.lineWidth = 6;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    if (other) disc(other, 21, "#243347", ash, 6);
    if (branch) {
      ctx.save();
      ctx.lineCap = ctx.lineJoin = "round";
      ctx.beginPath();
      for (const p of branch.path) ctx.lineTo(p.x, p.y);
      ctx.lineWidth = 13;
      ctx.strokeStyle = "#031015eb";
      ctx.stroke();
      ctx.strokeStyle = ash;
      ctx.lineWidth = 8;
      ctx.setLineDash([13, 10]);
      ctx.stroke();
      ctx.restore();
      disc(branch.path.at(-1), 9, ash, "#10101e");
      if (!branch.dashing) RoadSteps.draw(ctx, branch.path[0], branch.order, true);
    }
    disc(original, 14, gold, "#150c09");
    disc(original, 6, "#fffadc", "#fae7ae", 2);
    ctx.restore();
  }
  function navigate(active) {
    scanning = active;
    const eye = $("echo-vision");
    eye.hidden = !reads.length;
    eye.setAttribute("aria-pressed", String(active));
    modal.toggleAttribute("data-vision", active);
    const marks = active ? reads : wounds;
    $("echo-prev").parentElement.hidden = !wounds.length && !reads.length;
    const calls = active && marks.every((o) => o.order);
    const target = active ? (calls ? "order" : "read") : "wound";
    $("echo-prev").textContent = "‹ Earlier " + target;
    $("echo-next").textContent = "Next " + target + " ›";
    $("echo-prev").hidden = $("echo-next").hidden = !marks.length;
    const track = $("echo-notches");
    track.replaceChildren();
    for (const p of marks) {
      const notch = document.createElement("i");
      notch.style.left = (p.t / +slider.max) * 100 + "%";
      track.append(notch);
    }
    const branch = solution();
    if (branch && !active) {
      const notch = document.createElement("i");
      notch.className = "way-out";
      notch.style.left = (branch.from / +slider.max) * 100 + "%";
      track.append(notch);
    }
    canvas.setAttribute(
      "aria-label",
      active
        ? "The red eye marks the pack’s prediction. The white diamond marks the knight’s actual position one second after the sighting."
        : legend,
    );
    if (!active) label("echo-copy", paragraph);
  }
  function inspect(t) {
    const eye = memory.first.eyes.findLast((o) => o.t <= t && o.until > t);
    if (!eye) {
      label("echo-copy", "No fresh prediction here. Use the arrows to jump to a sighting.");
      return "No prediction";
    }
    const { order, aim, actual } = eye;
    const who = change
      ? "the new post"
      : link
        ? "the Double"
        : book?.exercise
          ? "the " + book.exercise.role
          : "your run";
    const key = order || "Sight";
    if (!actual) {
      label(
        "echo-copy",
        "The red eye shows where the pack expected you to go. The recording ends before that moment.",
      );
      return key + " · No result";
    }
    const gap = Math.hypot(actual.x - aim.x, actual.y - aim.y) / GRIM.TILE;
    label(
      "echo-copy",
      "The red eye is their one-second prediction for " +
        who +
        ". The white diamond shows the actual position.",
    );
    return key + " · " + gap.toFixed(1) + " " + (gap.toFixed(1) === "1.0" ? "tile" : "tiles") + " off";
  }
  function explain(t) {
    const found = searchesOnFoot.get(memory);
    const a = found?.answer;
    const here = preview(t);
    modal.toggleAttribute("data-escape", !!here);
    if (escape.hidden && !a) return;
    label("echo-watch", a ? "Watch full night" : "Watch the double");
    if (a) {
      escape.textContent = (here ? "Watch escape" : "Back to escape") + " · " + stamp(a.from);
      if (scanning) return;
      const start = a.dashing ? "Finish the dash." : RoadSteps.describe(a.order) + ".";
      const saved = memory.first.won ? " saved the fire and" : "";
      const text =
        start + " The Double" + saved + " reached dawn at " + stamp(a.ticks) + ". Blue shows its first steps.";
      label("echo-copy", here ? text : paragraph);
      canvas.setAttribute(
        "aria-label",
        here ? (book?.exercise?.role || "Your run") + " in gold. " + text : legend,
      );
    } else if (found) {
      escape.hidden = true;
      message.textContent =
        "No escape in " +
        found.tried +
        (found.tried === 1 ? " try." : " tries.") +
        " Rewind further or move a tower.";
    } else {
      escape.textContent = memory.first.won ? "Can the Double save the fire?" : "Can the Double escape?";
    }
  }
  function sync() {
    const t = +slider.value;
    const first = memory.first;
    const here = first.points.findLast((p) => p.t <= t);
    const last = first.points.findLast((p) => p.t <= t && p.event);
    label("echo-time", stamp(t));
    const compare = change && !memory.previous;
    const old = compare && source.first.points.findLast((p) => p.t <= t);
    const health = $("echo-health");
    health.textContent = Math.max(0, here.hp) + " HP";
    if (old) {
      const then = document.createElement("span");
      then.textContent = Math.max(0, old.hp) + " → ";
      health.prepend(then);
    }
    const event = scanning
      ? inspect(t)
      : last && t - last.t < HZ * 2
        ? last.event
        : t >= first.ticks
          ? first.standing
            ? "Still fighting"
            : first.won
              ? "Dawn"
              : first.cause
          : here.dash
            ? "Dash"
            : link
              ? "The Double"
              : book?.exercise?.role || "Your footsteps";
    label("echo-event", event);
    slider.setAttribute(
      "aria-valuetext",
      stamp(t) +
        " · " +
        event +
        " · " +
        (old ? "Original " + Math.max(0, old.hp) + " HP · New post " : "") +
        Math.max(0, here.hp) +
        " HP",
    );
    label(
      "echo-branch",
      first.standing && t === first.ticks
        ? "Take over here"
        : t > memory.rewind
          ? "Retry the last 4 seconds"
          : "Play from " + stamp(t),
    );
    const marks = scanning ? reads : wounds;
    $("echo-prev").disabled = !marks.some((p) => p.t < t);
    $("echo-next").disabled = !marks.some((p) => p.t > t);
    explain(t);
    // Leave the old gate arrows off this drawing. Here both trails
    // represent movement by the knight.
    paint.survey(canvas, scene, { map: scene.map, forecast: { busy: [] } }, draw);
  }
  function reset() {
    busy = null;
    for (const element of choices) element.disabled = false;
    message.textContent = change?.missed
      ? change.missed + (change.missed === 1 ? " later stake no longer fit." : " later stakes no longer fit.")
      : note;
  }
  function open(recording, origin, shelf) {
    if (recording !== source) {
      link = origin;
      book = shelf;
    }
    source = recording;
    const exercise = book?.exercise;
    const name = exercise?.role || (link ? "Double" : "Your run");
    $("echo-close").setAttribute(
      "aria-label",
      exercise ? "Back to challenges" : link ? "Main menu" : book ? "Back to Grimoire" : "Back to results",
    );
    change = changes.get(source);
    memory = change?.recording || source;
    scene = memory.scene();
    unit.replaceChildren(
      ...scene.towers.map((o, i) => {
        const title = GRIM.CARD[o.type].name;
        return new Option(title + " · Lv " + o.level, String(i));
      }),
    );
    unit.value = String(change?.index ?? 0);
    escape.hidden = !!link || !!change || !scene.road || !source.movable || !RoadEscape.eligible(source.first);
    label("echo-watch", "Watch the double");
    $("echo-test").hidden = !source.movable || !scene.towers.length || !settings.hints;
    $("echo-undo").hidden = !change;
    rescue.hidden = !!change || !scene.road || !RoadRescue.needed(source.first);
    rescue.textContent = source.first.won ? "Save another fire" : "Find a rescue";
    reset();
    const { first, previous } = memory;
    const end = Math.max(first.ticks, previous?.ticks || 0);
    label("echo-kicker", "Practice · Night " + memory.night + " · " + scene.map.name);
    slider.max = end;
    const rescueResult =
      change && !previous && searches.get(source)?.trial === change ? searches.get(source) : null;
    slider.value = link && !rescueResult ? Math.min(memory.rewind, link.from) : end;
    if (exercise && !change) slider.value = exercise.from;
    if (solution() && !previous) slider.value = solution().from;
    $("echo-summary").replaceChildren();
    const comparing = change && !previous;
    modal.toggleAttribute("data-altered", !!comparing);
    canvas.setAttribute(
      "aria-label",
      (comparing
        ? "Original path in gold. New post in blue."
        : (change
            ? "New post in gold."
            : exercise
              ? name + " in gold."
              : link
                ? "The Double’s path in gold."
                : "Your path in gold.") + (previous ? " Last practice in blue." : "")) +
        " Crosses mark wounds." +
        ($("echo-test").hidden ? "" : " Select a tower on the map or in the menu."),
    );
    label(
      "echo-copy",
      rescueResult
        ? describeRescue(rescueResult)
        : !change
          ? link
            ? "The Double’s path is gold. Choose a moment to take control. Moving a tower plays the Double’s original moves against the changed horde."
            : copy
          : comparing
            ? "Same moves, new post for the " +
              GRIM.CARD[scene.towers[change.index].type].name +
              ". Blue shows the result. " +
              (first.standing
                ? "You’re still fighting when the recording ends."
                : "Try this defense yourself or watch the Double.")
            : "This practice uses the changed post. Restore the original defense to replay the first fight.",
    );
    if (exercise && !change) {
      const hint = exercise.completed(previous) ? "You did it." : exercise.goal + ".";
      label(
        "echo-copy",
        hint + " Gold shows the " + name + "’s path. Try again or ask the Double for a way through.",
      );
    }
    if (comparing) {
      summary(source.first, name, gold);
      summary(first, "New post", ash);
    } else summary(first, change ? "New post" : name, gold);
    if (previous)
      summary(
        previous,
        previous.pilot === "knight"
          ? link
            ? "Replay"
            : "Double"
          : previous.pilot === "self"
            ? "Practice"
            : "Both",
        ash,
      );
    wounds = first.points.filter((p) => p.hit);
    legend = canvas.getAttribute("aria-label");
    paragraph = $("echo-copy").textContent;
    const orders = first.eyes.filter((p) => p.order);
    reads = orders;
    if (!reads.length) {
      // No order on the first night. Stop on the last available
      // forecast of each second, or scrub for the moments between.
      const bins = new Map();
      for (const p of first.eyes) if (p.actual) bins.set(Math.floor(p.t / HZ), p);
      reads = Array.from(bins.values());
    }
    navigate(false);
    if (!modal.open) modal.showModal();
    else $("echo-branch").focus({ preventScroll: true });
    modal.scrollTop = 0;
    sync();
  }
  function close(playing = false) {
    if (!playing) link?.clean();
    const shelf = book;
    link = book = null;
    busy = null;
    paint.release();
    source = change = memory = scene = wounds = reads = null;
    modal.close();
    if (!playing) shelf?.exit();
  }
  // This is a causal comparison of one legal pre-battle decision.
  // The same input can land elsewhere after a tower has moved. A
  // different result says nothing about a knight who also adapted.
  function comparePost(i, destination) {
    for (const el of choices) el.disabled = true;
    const token = (busy = {});
    let trial;
    message.textContent = "Following the same moves with the new post…";
    function advance() {
      if (busy !== token || !modal.open) return;
      try {
        trial ||= source.changePost(i, destination.x, destination.y);
        const start = performance.now();
        do {
          if (trial.advance(8)) {
            changes.set(source, trial);
            open(source);
            return;
          }
        } while (performance.now() - start < 9);
        message.textContent = "Replaying the fight… " + Math.floor((100 * trial.tick) / trial.until) + "%";
        requestAnimationFrame(advance);
      } catch (e) {
        console.error("Post comparison", e);
        reset();
        sync();
        message.textContent = "Couldn’t replay that move. Choose a different post.";
      }
    }
    requestAnimationFrame(advance);
  }
  $("echo-undo").onclick = () => {
    if (busy) return;
    changes.delete(source);
    open(source);
  };
  $("echo-move").onclick = () => {
    if (busy || !source) return;
    const state = source.scene();
    const i = +unit.value;
    const tower = state.towers[i];
    const { x, y } = tower;
    if (
      !scout(state, tower, paint, () => {
        if (tower.x === x && tower.y === y) {
          changes.delete(source);
          open(source);
          message.textContent = "The original post is unchanged.";
        } else comparePost(i, { x: tower.x, y: tower.y });
      })
    )
      message.textContent = "Couldn’t find another post.";
  };
  // The Double proposes. Re-run this exact input log before showing a
  // single result. A still-living knight may face an unfinished fight.
  function describeRescue(result) {
    const { trial, reason } = result;
    const tower = GRIM.CARD[scene.towers[trial.index].type].name;
    const { first } = trial.recording;
    const outcome = first.standing
      ? "Still alive at the moment of defeat. Take over to finish the fight."
      : source.first.won
        ? "Same moves. Cleared with fewer fires lost."
        : "The same moves cleared the night.";
    return RoadRescue.labels[reason] + " · " + tower + " in blue. " + outcome;
  }
  function showRescue(result) {
    if (result.trial) {
      changes.set(source, result.trial);
      open(source);
      return;
    }
    reset();
    sync();
    const n = result.tried.length;
    const tried = n === 1 ? "one post" : n + " posts";
    message.textContent = n
      ? "Tried " + tried + ". " + (source.first.won ? "No cleaner clear." : "No rescue.") + " Try a new dash."
      : "No other posts in reach.";
    rescue.focus({ preventScroll: true });
  }
  rescue.onclick = () => {
    if (busy || !source || change || rescue.hidden || $("echo-test").hidden) return;
    if (searches.has(source)) return showRescue(searches.get(source));
    const search = RoadRescue.seek(source);
    const token = (busy = {});
    for (const element of choices) element.disabled = true;
    message.textContent = "Reading the last steps…";
    function advance() {
      if (busy !== token || !modal.open) return;
      try {
        const start = performance.now();
        let next;
        do {
          next = search.next();
          if (next.done) {
            searches.set(source, next.value);
            showRescue(next.value);
            return;
          }
        } while (performance.now() - start < 9);
        const { index, total, tick, until } = next.value;
        if (index)
          message.textContent =
            "Testing post " + index + " of " + total + " · " + Math.floor((10 * tick) / until) * 10 + "%";
        requestAnimationFrame(advance);
      } catch (e) {
        console.error("Rescue", e);
        reset();
        sync();
        message.textContent = "Couldn’t finish the search. Try a post by hand.";
      }
    }
    requestAnimationFrame(advance);
  };
  // The enemy can react to a different pilot. Only promise an escape
  // after a full simulation, then play it through the normal controls.
  escape.onclick = () => {
    if (busy || !memory || escape.hidden) return;
    const show = () => {
      const a = solution();
      if (a) {
        slider.value = a.from;
        navigate(false);
      }
      sync();
      if (a) {
        message.textContent = "Try the move or watch it. Move during playback to take over.";
        escape.focus({ preventScroll: true });
      } else $("echo-branch").focus({ preventScroll: true });
    };
    if (solution()) {
      if (preview(+slider.value)) play(true, solution().from, true);
      else show();
      return;
    }
    const token = (busy = {});
    const search = RoadEscape.find(memory);
    for (const e of choices) e.disabled = true;
    escape.textContent = "Reading your footsteps…";
    function advance() {
      if (token !== busy || !modal.open) return;
      try {
        const start = performance.now();
        let next;
        do {
          next = search.next();
          if (next.done) {
            searchesOnFoot.set(memory, next.value);
            reset();
            show();
            return;
          }
        } while (performance.now() - start < 8);
        const { tried, total, from } = next.value;
        escape.textContent = next.value.locating
          ? "Tracing the thief…"
          : "Trying " + stamp(from) + " · " + tried + " of " + total;
        requestAnimationFrame(advance);
      } catch (err) {
        console.error("Escape", err);
        reset();
        sync();
        message.textContent = "Couldn’t test that moment. Try from the start.";
      }
    }
    requestAnimationFrame(advance);
  };
  function play(knight, from = 0, escapeWatch = false) {
    if (busy || !memory) return;
    for (const element of choices) element.disabled = true;
    const token = (busy = {});
    message.textContent = from ? "Retracing the fight…" : "Returning to the night…";
    function failed(error) {
      console.error("Practice", error);
      reset();
      sync();
      message.textContent = "Couldn’t return to that moment. Try from the start.";
    }
    let attempt;
    function advance() {
      if (token !== busy || !modal.open) return;
      try {
        if (!attempt) attempt = memory.tryAgain(knight ? RoadPlayer.create("double") : null, emit, from);
        const start = performance.now();
        while (!attempt.ready && performance.now() - start < 12) attempt.seek(16);
        if (!attempt.ready) {
          message.textContent = "Retracing the fight… " + Math.round((100 * attempt.game.tick) / from) + "%";
          requestAnimationFrame(advance);
          return;
        }
      } catch (error) {
        failed(error);
        return;
      }
      if (escapeWatch || (!knight && preview(from))) attempt.escape = { ...solution(), time: stamp(from) };
      const shelf = book;
      const retry = link?.retry;
      close(true);
      enter(attempt, from, retry || shelf?.leave(), false, !!shelf);
    }
    requestAnimationFrame(advance);
  }
  modal.oncancel = (e) => {
    e.preventDefault();
    close();
  };
  $("echo-close").onclick = () => close();
  unit.onchange = sync;
  canvas.onclick = (e) => {
    if (!scene || busy || $("echo-test").hidden) return;
    const b = canvas.getBoundingClientRect();
    const x = ((e.clientX - b.left) * 960) / b.width,
      y = ((e.clientY - b.top) * 640) / b.height;
    let gap = Math.max(42, (18 * 960) / b.width),
      index = -1;
    for (const [i, t] of scene.towers.entries()) {
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < gap) {
        gap = d;
        index = i;
      }
    }
    if (index < 0) return;
    unit.selectedIndex = index;
    sync();
    unit.focus({ preventScroll: true });
  };
  $("echo-vision").onclick = () => {
    navigate(!scanning);
    if (scanning) slider.value = (reads.findLast((p) => p.t <= +slider.value && p.actual) || reads[0]).t;
    sync();
  };
  slider.oninput = sync;
  $("echo-prev").onclick = () => {
    slider.value = (scanning ? reads : wounds).findLast((p) => p.t < +slider.value).t;
    sync();
  };
  $("echo-next").onclick = () => {
    slider.value = (scanning ? reads : wounds).find((p) => p.t > +slider.value).t;
    sync();
  };
  $("echo-branch").onclick = () =>
    play(
      false,
      +slider.value > memory.rewind
        ? Math.min(memory.rewind, Math.max(0, memory.first.ticks - 4 * HZ))
        : +slider.value,
    );
  $("echo-restart").onclick = () => play(false);
  $("echo-watch").onclick = () => play(true);
  return { open };
};
