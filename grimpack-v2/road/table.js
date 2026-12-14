/* Try the towers already travelling with the knight. The real draft,
   walls and new placements wait until a road has been chosen. */
window.RoadTable = function (dialog, controls, refresh) {
  "use strict";
  const { settings, icon, cue, remember } = controls;
  const $ = (id) => document.getElementById(id);
  const canvas = dialog.querySelector("canvas"),
    units = $("post-units"),
    start = $("try-posts");
  const G = GRIM,
    C = GrimCards,
    M = Procession;
  const gap = (p, t) => Math.hypot(p.x - t.x, p.y - t.y);
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const status = $("post-response");
  let s, offer, paint, board, view, selected, aim, tips;
  const full = Math.PI * 2;
  const focus = (t) => {
    canvas.focus({ preventScroll: true });
    aim = { x: t.x, y: t.y };
  };
  // Survey a selected tower in the same room as the travelling
  // formation. Only the last confirmation places it on the real map.
  const choices = Array.from($("field-choices").children);
  let goal = 0,
    confirm;
  function glow(g) {
    if (!board?.live) return;
    g.save();
    const gold = goal === 1;
    const dark = goal === 3 ? "#8174b5" : gold ? "#b95414" : goal === 2 ? "#ce8e4a" : "#218b96";
    const pale = goal === 3 ? "#e1d8ff" : gold ? "#ffe69f" : goal === 2 ? "#fdd6ab" : "#97f2ff";
    g.fillStyle = "#03030562";
    g.fillRect(0, 0, 960, 640);
    // Keep the actual stakes and nearest towers in view.
    for (const wall of view.map.barriers) {
      const q = M.foot(wall.c, wall.r);
      g.fillStyle = "#261c15";
      g.fillRect(q.x - 18, q.y - 18, 36, 36);
      g.strokeStyle = "#ceb08f";
      g.lineWidth = 3;
      g.strokeRect(q.x - 16, q.y - 16, 32, 32);
    }
    for (const link of M.links(view.map, view.towers)) {
      g.lineWidth = 6;
      g.strokeStyle = "#070504";
      g.beginPath();
      g.moveTo(link.x, link.y);
      g.lineTo(link.tip.x, link.tip.y);
      g.stroke();
      const catches = M.intercept(link, view.forecast.watch);
      g.lineWidth = catches ? 5 : 3;
      g.setLineDash([4, 5]);
      g.strokeStyle = catches ? "#ffbd38" : "#efcc99";
      g.stroke();
      g.setLineDash([]);
    }
    for (const p of board.rows) {
      const v = board.ratio(p, goal);
      if (v < 0.24) continue;
      const w = v ** 2;
      g.globalAlpha = 0.22 + 0.78 * w;
      const r = 2.6 + 6.7 * w;
      const a = p.x,
        b = p.y;
      if (v > 0.61) {
        const light = g.createRadialGradient(a, b, 1, a, b, 23);
        light.addColorStop(0, dark + "e6");
        light.addColorStop(1, dark + "00");
        g.fillStyle = light;
        g.fillRect(a - 23, b - 23, 46, 46);
      }
      g.fillStyle = v > 0.93 ? "#fff4d5" : pale;
      g.strokeStyle = "#070605ed";
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(a, b - r);
      g.lineTo(a + r * 0.75, b);
      g.lineTo(a, b + r);
      g.lineTo(a - r * 0.75, b);
      g.closePath();
      g.stroke();
      g.fill();
    }
    g.globalAlpha = 1;
    if (board.origin && gap(board.origin, selected) > 25) {
      g.strokeStyle = "#ece4ce";
      g.lineWidth = 3;
      g.setLineDash([7, 6]);
      g.beginPath();
      g.arc(board.origin.x, board.origin.y, 27, 0, full);
      g.stroke();
    }
    g.restore();
  }
  function measureText() {
    const { font, origin, rows } = board;
    const route = view.forecast.watch ? "Thief" : "Boss";
    const data = board.measure(selected);
    $("field-metrics").classList.toggle("moving", !!origin);
    const available = board.maxima[0] > 0;
    const both = board.compromise;
    $("field-name").textContent = font
      ? "Aura · " + rows.length + " spots"
      : "Forecast · " + rows.length + " spots";
    $("first-goal").textContent = font ? "Towers in reach" : "Est. damage/s";
    $("second-goal").textContent = font ? "Health/s" : route + " path in reach";
    choices[3].hidden = !board.company;
    const [damage, path, even] = choices;
    damage.textContent = font ? "Boost" : "Crowd";
    path.textContent = font ? "Heal" : route;
    damage.hidden = !available;
    path.hidden = !board.maxima[1];
    even.hidden = !both;
    choices.forEach((b, i) => b.setAttribute("aria-pressed", String(i === goal)));
    const purpose =
      goal === 2
        ? "both goals"
        : goal === 1
          ? font
            ? "more healing"
            : "more of the " + route.toLowerCase() + "’s path"
          : font
            ? "more towers boosted"
            : "more expected damage";
    const phrase = goal === 2 ? "Brighter marks balance both goals." : "Brighter marks favor " + purpose + ".";
    $("field-help").textContent = phrase + " Tap clear ground to try another spot.";
    const group = goal === 3 ? board.company : null;
    function readings(site) {
      if (!group) return site.values;
      const team = group.team(site);
      return [team.damage, team.reach];
    }
    if (group) {
      $("field-name").textContent = "Team · " + group.light.size + " posts";
      $("first-goal").textContent = "Est. team dmg/s";
      $("second-goal").textContent = route + " in reach";
      $("field-help").textContent =
        "White paths are in reach of at least one tower. Brighter violet marks are the Double’s picks.";
    }
    const maxima = group ? [group.top, 100] : board.maxima;
    const values = readings(data),
      previous = origin && readings(origin);
    for (const [i, key] of ["first", "second"].entries()) {
      const v = values[i],
        prev = previous?.[i];
      const unit = (!group && font) || !i ? "" : "%";
      const digits = !group && font ? i : 1 - i;
      $(key + "-number").textContent = v.toFixed(digits) + unit;
      const shift = origin ? Number((v - prev).toFixed(digits)) : 0;
      const el = $(key + "-shift");
      el.textContent = !origin
        ? ""
        : shift === 0
          ? "No change"
          : (shift > 0 ? "+" : "") + shift + (unit ? " pts" : "");
      el.className = shift > 0 ? "better" : shift < 0 ? "worse" : "";
      const bar = el.nextElementSibling;
      const top = Math.max(v, prev || 0, maxima[i], 0.001);
      bar.style.setProperty("--here", Math.min(1, v / top) * 100 + "%");
      if (origin) bar.style.setProperty("--was", Math.min(0.99, prev / top) * 100 + "%");
    }
  }
  function showGoal(i) {
    if (!board?.live || choices[i].hidden) return;
    goal = i;
    board.select(board.best[goal]);
    if (board.chains) selected = board.current;
    aim = null;
    cue({ name: "scout", x: selected.x });
    update();
  }
  choices.forEach((button, i) => (button.onclick = () => showGoal(i)));
  function live(run, t, scenery, done) {
    if (dialog.open || !settings.hints) return false;
    if (board?.live) paint.release();
    const b = t
      ? RoadMeasure.scan(run, t, (p, hints) => GrimCrossing.snap(run, t, p, hints))
      : RoadChains.scan(run);
    if (!b) return false;
    board = b;
    s = run;
    view = b.view;
    offer = { ...s.road.current, map: s.map, forecast: s.forecast };
    paint = scenery;
    goal = b.chains ? b.goal : b.maxima[0] > 0 ? 0 : 1;
    confirm = done;
    dialog.classList.add("choosing");
    $("inspection").textContent = b.chains ? "Set a chain" : "Choose a post";
    $("field-readings").setAttribute("aria-label", b.chains ? "Compare chains" : "Compare tower positions");
    $("field-readings").hidden = false;
    $("post-clear").textContent = b.origin ? "Old post" : "Reset";
    start.hidden = true;
    units.replaceChildren();
    edit(true);
    dialog.showModal();
    if (b.chains) {
      selected = b.current;
      tips = aim = null;
      $("post-ideas").hidden = true;
      update();
    } else choose(b.tower);
    focus(selected);
    return true;
  }

  function draw(g, actors) {
    const t = selected,
      st = C.towerLive(view, t);
    const compact = canvas.clientWidth < 500;
    const size = compact ? 72 : 59;
    g.save();
    glow(g);
    // The filled area respects walls, including an intact rubble pile.
    // Show the full circle outside it as a faint range reference.
    g.strokeStyle = "#ffe3ba8f";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(t.x, t.y, st.range, 0, full);
    g.stroke();
    const high = st.high || t.type === "bell" || t.type === "font";
    const canSee = (p) => M.covers(view.map, t, st, p.x, p.y);
    if (!high) {
      g.beginPath();
      for (let j = 0; j < 154; j++) {
        const a = (full * j) / 154,
          dx = Math.cos(a),
          dy = Math.sin(a);
        const pt = (r) => ({ x: t.x + r * dx, y: t.y + r * dy });
        let r = st.range;
        if (!canSee(pt(r))) {
          let near = 0;
          for (let i = 0; i < 8; i++) {
            const middle = (near + r) * 0.5;
            if (canSee(pt(middle))) near = middle;
            else r = middle;
          }
        }
        const p = pt(r);
        g.lineTo(p.x, p.y);
      }
      g.closePath();
    }
    g.fillStyle = "#ffd68c22";
    g.strokeStyle = "#ffda85";
    g.lineWidth = 2;
    g.fill();
    g.stroke();
    const group = board.live && goal === 3;
    const allies = group
      ? view.towers.filter((o) => o !== t && o.type !== "font").map((o) => ({ t: o, st: C.towerLive(view, o) }))
      : [];
    const inReach = (p) =>
      (t.type !== "font" && canSee(p)) || allies.some((o) => M.covers(view.map, o.t, o.st, p.x, p.y));
    const path = (points) => {
      g.beginPath();
      for (let j = 1; j < points.length; j++) {
        const a = points[j - 1],
          b = points[j],
          n = Math.ceil(gap(a, b) / 10);
        const at = (k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
        for (let k = 0; k < n; k++)
          if (inReach(at(k + 0.5))) {
            const p = at(k),
              q = at(k + 1);
            g.moveTo(p.x, p.y);
            g.lineTo(q.x, q.y);
          }
      }
      g.strokeStyle = "#fffae1";
      g.lineWidth = 5;
      g.stroke();
    };
    const paths = view.map.approaches();
    if (group || t.type !== "font") {
      for (const door of view.forecast.busy) {
        if (door.total > (door.types.thief || 0) + (door.types.wraith || 0)) path(paths[door.side]);
        else if (door.types.wraith) path([door, view.map.circle]);
      }
      if (view.forecast.watch) path(view.forecast.watch.path);
    }
    for (const [i, tower] of view.towers.entries()) {
      const active = tower === t,
        x = tower.x,
        y = tower.y;
      const actor = actors?.[tower.type];
      g.beginPath();
      g.arc(x, y, size * 0.44, 0, full);
      g.fillStyle = "#160e09ea";
      g.fill();
      g.strokeStyle = active ? "#fffabe" : "#dab48a";
      g.lineWidth = active ? 5 : 1.7;
      g.stroke();
      if (actor?.width) g.drawImage(actor, x - size * 0.47, y - size * 0.57, size * 0.94, size * 0.94);
      const y0 = clamp(y + (actor?.width ? size * 0.4 : 0), 17, 621);
      g.font = "700 " + (compact ? 31 : 24) + "px Source,system-ui";
      g.fillStyle = active ? "#260909" : "#100907";
      g.beginPath();
      g.arc(x, y0, compact ? 18 : 14, 0, full);
      g.fill();
      g.strokeStyle = active ? "#ffdd67" : "#bd9572";
      g.lineWidth = 2;
      g.stroke();
      g.fillStyle = active ? "#fff2b6" : "#ffe7ca";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(i + 1, x, y0 - 0.5);
    }
    if (aim && gap(aim, t) > 3) {
      g.strokeStyle = view.towerError(t, aim.x, aim.y) ? "#ff8169" : "#fff9a9";
      g.lineWidth = 3;
      g.beginPath();
      g.arc(aim.x, aim.y, 22, 0, full);
      g.stroke();
      for (let i = 0; i < 4; i++) {
        const a = (i * full) / 4,
          dx = Math.cos(a),
          dy = Math.sin(a);
        g.beginPath();
        g.moveTo(aim.x + dx * 15, aim.y + dy * 15);
        g.lineTo(aim.x + dx * 32, aim.y + dy * 32);
        g.stroke();
      }
    }
    g.restore();
  }
  function repaint() {
    if (board?.chains) {
      paint.survey(
        canvas,
        s,
        offer,
        (g, actors) => RoadChainTable.draw(g, actors, board, goal, aim, canvas.clientWidth < 500),
        board.current.paths,
      );
    } else paint.survey(canvas, s, offer, board ? draw : null);
  }
  function update(message = "") {
    if (board?.chains) {
      selected = board.current;
      $("post-use").disabled = false;
      status.classList.remove("bad");
      status.textContent = message;
      RoadChainTable.describe(board, goal, choices);
      repaint();
      return;
    }
    const t = selected;
    const st = C.towerLive(view, t);
    const priority = view.forecast.watch ? "Guard fire" : "Hunt boss";
    const stats = M.survey(view, t, st);
    tips = board.live ? board.tips : settings.hints ? RoadCouncil.advise(view, t) : [];
    for (const [i, b] of Array.from(units.children).entries())
      b.setAttribute("aria-pressed", String(view.towers[i] === t));
    $("post-name").textContent = G.CARD[t.type].name + " · " + t.level;
    const condition = [
      st.high ? "High perch" : "",
      st.echo ? "Echo stone" : "",
      C.inside(view, t) ? "Consecrated" : "",
    ].filter(Boolean);
    $("post-site").textContent =
      (condition.join(" · ") || "Open ground") + " · " + Math.round(st.range) + " reach";
    if (board.live) {
      $("post-use").disabled = false;
      measureText();
      $("post-sight").textContent =
        t.type === "font"
          ? C.towerLabel(t, st)
          : stats.lanes.length
            ? "Covers " + stats.lanes.map((d) => d.abbr).join(" · ")
            : "No outer lanes in reach";
      if (goal === 3) {
        const team = board.company.team(board.measure(t));
        const chains = team.chains === 1 ? "1 chain" : team.chains + " chains";
        if (t.type === "font") $("post-site").textContent = C.towerLabel(t, st) + " · " + stats.haste + " boosted";
        const line = team.catches ? " · " + team.catches + " on gold" : "";
        $("post-sight").textContent = Math.round(team.lanes) + "% lane coverage · " + chains + line;
      }
      $("post-ideas").hidden = true;
      $("post-use").textContent =
        board.origin && gap(t, board.origin) < 0.01 ? "Keep here" : board.origin ? "Move here" : "Place here";
      status.classList.remove("bad");
      status.textContent = message;
      repaint();
      return;
    }
    if (t.type === "font") {
      $("post-sight").textContent = C.towerLabel(t, st) + " · " + stats.haste + " boosted";
    } else {
      const q = RoadCouncil.forecast(view, t, t);
      const n = stats.lanes.length;
      $("post-sight").textContent =
        "Est. " +
        Math.round(52 * q.production) +
        " damage/s · " +
        n +
        (n === 1 ? " lane" : " lanes") +
        "\nCovers " +
        Math.round(100 * q.coverage) +
        "% of the " +
        (view.forecast.watch ? "gold path" : "boss lane");
    }
    $("post-crowd").innerHTML =
      t.type === "font" ? icon("heart") + " Boost towers" : icon("skull") + " Hunt crowd";
    $("post-fire").innerHTML = icon("flame") + " " + priority;
    $("post-ideas").hidden = !tips.length;
    $("post-fire").hidden = !tips[1];
    const arriving = board.normal.every(([x, y], i) => view.towers[i].x === x && view.towers[i].y === y);
    $("post-use").textContent = arriving
      ? s.road.layouts?.[offer.site.id]
        ? "Clear plan"
        : "Keep positions"
      : "Use this plan";
    status.textContent = message;
    status.classList.remove("bad");
    repaint();
  }
  function choose(t) {
    aim = null;
    selected = t;
    update();
  }
  function place(point) {
    if (board.chains) {
      const row = board.at(point);
      if (!row) {
        const c = Cathedral.col(point.x),
          r = Cathedral.row(point.y);
        aim = M.foot(c, r);
        $("post-use").disabled = true;
        status.classList.add("bad");
        status.textContent = view.barrierError(c, r) || "No clear line to a tower.";
        repaint();
        return;
      }
      board.select(row);
      aim = null;
      cue({ name: "scout", x: row.x });
      update();
      return;
    }
    const t = selected;
    const p = GrimCrossing.snap(view, t, point, tips);
    const reason = view.towerError(t, p.x, p.y);
    if (reason) {
      aim = point;
      if (board.live) $("post-use").disabled = true;
      status.textContent = reason;
      status.classList.add("bad");
      repaint();
      return;
    }
    if (p.x === t.x && p.y === t.y) {
      aim = null;
      update("Already in position.");
      return;
    }
    t.x = p.x;
    t.y = p.y;
    cue({ name: "scout", x: t.x });
    aim = null;
    update(board.live ? "" : "Moved " + G.CARD[t.type].name + ".");
  }
  function edit(active) {
    dialog.classList.toggle("laying", active);
    $("road-recon").hidden = active;
    $("finish-inspect").hidden = active;
    $("post-table").hidden = !active;
    start.setAttribute("aria-pressed", String(active));
    start.querySelector("span").textContent = active
      ? "Cancel"
      : s?.road.layouts?.[offer?.site.id]
        ? "Edit plan"
        : "Plan towers";
    canvas.tabIndex = active ? 0 : -1;
    canvas.setAttribute(
      "aria-label",
      active
        ? board?.chains
          ? "Try a barricade. Arrows to move cursor. Enter to preview."
          : "Place selected tower. Arrows to move cursor. Enter to place."
        : "Approaches, perches and four fires",
    );
    dialog.scrollTop = 0;
  }
  function open(run, plan, scenery) {
    s = run;
    offer = plan;
    paint = scenery;
    start.hidden = s.phase !== "road" || !s.towers.length;
    board = null;
    edit(false);
    repaint();
  }
  start.onclick = () => {
    if (board) {
      board = view = null;
      edit(false);
      repaint();
      return;
    }
    board = GrimEngine.planTowers(s, offer);
    if (!board) return;
    view = board.view;
    edit(true);
    units.replaceChildren();
    for (const [i, t] of view.towers.entries()) {
      const b = document.createElement("button");
      b.title = i + 1 + " · " + G.CARD[t.type].name + " · Level " + t.level;
      b.setAttribute("aria-label", b.title);
      b.innerHTML = '<img alt="" src="' + G.CARD[t.type].art + '"><span>' + (i + 1) + "</span>";
      b.onclick = () => choose(t);
      units.appendChild(b);
    }
    choose(view.towers[0]);
    focus(selected);
  };
  canvas.onclick = (e) => {
    if (!board) return;
    const bounds = canvas.getBoundingClientRect();
    const p = {
      x: Math.round(((e.clientX - bounds.left) * 960) / bounds.width),
      y: Math.round(((e.clientY - bounds.top) * 640) / bounds.height),
    };
    const t = view.towers.find((t) => gap(p, t) < Math.min(36, (27 * 650) / bounds.width));
    if (t && !board.live) choose(t);
    else place(p);
  };
  dialog.addEventListener("keydown", (e) => {
    if (!board || e.ctrlKey || e.metaKey || e.altKey) return;
    if (board.live && /^[1234hH]$/.test(e.key)) {
      e.preventDefault();
      if (e.repeat) return;
      // H also opens this table from the battlefield.
      e.stopPropagation();
      if (e.key.toLowerCase() === "h") dialog.close();
      else showGoal(Number(e.key) - 1);
      return;
    }
    const t = board.live ? null : view.towers[Number(e.key) - 1];
    if (t) {
      e.preventDefault();
      choose(t);
      focus(t);
      return;
    }
    if (e.target !== canvas) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (aim && !e.repeat) place(aim);
      return;
    }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault();
    aim ||= { x: selected.x, y: selected.y };
    const step = board.chains ? G.TILE : e.shiftKey ? 4 : 32;
    aim.x = clamp(Math.round(aim.x + d[0] * step), 20, 940);
    aim.y = clamp(Math.round(aim.y + d[1] * step), 20, 620);
    const reason = board.chains
      ? view.barrierError(Cathedral.col(aim.x), Cathedral.row(aim.y)) ||
        (board.at(aim) ? "" : "No clear line to a tower.")
      : view.towerError(selected, aim.x, aim.y);
    if (board.live) $("post-use").disabled = true;
    status.textContent = reason || (board.chains ? "Enter to try this post." : "Enter to move here.");
    status.classList.toggle("bad", !!reason);
    repaint();
  });
  $("post-crowd").onclick = () => {
    if (tips?.[0]) place(tips[0]);
  };
  $("post-fire").onclick = () => {
    if (tips?.[1]) place(tips[1]);
  };
  $("post-clear").onclick = () => {
    board.reset();
    if (board.chains) goal = board.goal;
    aim = null;
    update(board.live ? "" : "Restored the arriving formation.");
  };
  $("post-use").onclick = () => {
    if (!board?.apply()) return;
    if (board.live) {
      const cb = confirm;
      dialog.close();
      cb();
      return;
    }
    remember();
    cue({ name: "scout", x: offer.site.x });
    refresh();
    dialog.close();
  };
  return {
    open,
    live,
    close() {
      if (board?.live) {
        paint.release();
        confirm = null;
        choices[2].textContent = "Both";
        $("post-use").disabled = false;
        $("post-clear").textContent = "Reset";
        $("field-readings").hidden = true;
        dialog.classList.remove("choosing");
      }
      board = view = aim = selected = tips = null;
      edit(false);
      s = offer = paint = null;
    },
  };
};
