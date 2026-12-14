/* The overworld is another view of the live campaign. Moving the camera,
   comparing floors and looking into the future never roll an encounter. */
window.BellAtlas = function (controls) {
  "use strict";
  const { settings, icon, book, options, cue, travel } = controls;
  const $ = (id) => document.getElementById(id);
  const box = $("pilgrimage"),
    hills = $("hills"),
    land = $("parchment"),
    stones = $("stones");
  const picture = $("valley"),
    panel = $("scouting"),
    close = $("close-scout"),
    details = $("road-inspect");
  const survey = $("floor-preview").querySelector("canvas");
  const desk = RoadTable(details, controls, readout);
  const memorial = RoadMemorial(controls);
  const fork = $("fork"),
    ring = $("summon"),
    go = $("road-travel"),
    G = GRIM,
    J = BellRoad;
  const corners = ["NW", "NE", "SW", "SE"];
  const flag =
    '<svg aria-hidden="true" viewBox="0 0 20 22"><path d="M4 21V3M4 1L3 3H5Z"/><path d="M4 4Q7 2 11 4T19 4L13 9L18 14Q16 15 11 13T4 13Z"/><path d="M8 6L9 8L11 9L9 10L8 12L7 10L5 9L7 8Z"/></svg>';
  const giftIcons = {
    rampart: "tower",
    relic: "moon",
    steel: "cards",
    coin: "flame",
    guard: "heart",
    forge: "cards",
    hush: "wall",
    power: "tower",
    storm: "dash",
  };

  let s, paint, plans, act, selected, early, review, here, scout, first, closing;
  const company = RoadTimetable.company;
  const available = () => plans[selected];
  const inView = () => (early ? available().early : available());
  const coord = J.coords;
  const province = $("province");
  const opposite = () => (Number(box.dataset.looking) === 1 ? 2 : 1);
  function region() {
    if (!box.open || !land.offsetHeight) return;
    const at = ((hills.scrollTop + hills.clientHeight * 0.48) / land.offsetHeight) * J.extent;
    const looking = at < coord(s.road.sites[4][0]).y - 72 ? 2 : 1;
    if (+box.dataset.looking === looking) return;
    box.dataset.looking = looking;
    province.textContent = looking === 1 ? "I · The Cinder Vale" : "II · The Ascent";
    province.title = looking === 1 ? "Scout the Ascent" : "Revisit the Cinder Vale";
    province.setAttribute("aria-label", province.textContent + ". " + province.title);
  }
  hills.addEventListener("scroll", region, { passive: true });
  province.onclick = () => {
    markScout(null);
    center(s.road.sites[opposite() === 1 ? 1 : 7][1]);
    cue({ name: "scout", x: 480 });
  };
  const nextBell = () => s.road.sites[act === 1 ? 4 : 9][0];
  const summon = $("muster-bell");
  function muster(site) {
    const plan = inView();
    const { waiting, joining, called, present, total } = J.reinforcements(s.road, plan);
    // Called troops stay visible in this preview so the player sees
    // exactly which ranks the bell would remove from the boss.
    const row = (band, k) => {
      const portrait = settings.subdued ? "" : '<img alt="" src="assets/spr/spr-' + band.type + '.webp">';
      const status = k === "bound" ? "From " : k === "possible" ? "Would join from " : "Called now from ";
      return (
        '<li class="' +
        k +
        '">' +
        portrait +
        "<span><strong>" +
        company([band]) +
        "</strong><small>" +
        status +
        band.home +
        "</small><span>" +
        band.hint +
        "</span></span></li>"
      );
    };
    const list = waiting.map((b) => row(b, "bound"));
    if (joining) list.unshift(row(joining, "possible"));
    if (called) list.unshift(row(called, "spared"));
    const name = site.night === 5 ? "The Abbot" : "Vesper";
    const text = joining
      ? present + " → " + total + " elites"
      : total
        ? total + " elite reinforcements"
        : "No reinforcements";
    const detail = total
      ? "Elites have double health." + (s.diff.vengeance ? " Their remains fire six shots." : "")
      : plan.chief
        ? "Every company fell before the bell."
        : called
          ? "Both companies fight here at ordinary strength."
          : "No company has reached the bell yet.";
    const label = joining ? ' aria-label="' + present + " waiting, " + total + ' if you take this road"' : "";
    const heading =
      '<span class="eyebrow">Night ' +
      site.night +
      " · " +
      name +
      "</span><b" +
      label +
      ">" +
      text +
      "</b><p>" +
      detail +
      "</p>";
    const preview = !!(joining || called);
    if (preview) {
      summon.hidden = false;
      summon.setAttribute("aria-pressed", String(!!called));
      const gift = J.gifts[available().gift];
      summon.innerHTML =
        icon("bell") +
        "<span>" +
        (called ? "Take " + gift.name + " instead" : "Ring early · Give up " + gift.name) +
        "</span>";
    }
    const tip = plan.chief ? '<p class="bell-tell">' + G.waveSpec(site.night).tip + "</p>" : "";
    return (
      heading +
      '<ul class="roll-call">' +
      list.join("") +
      "</ul>" +
      tip +
      RoadBells.progress(s.road, preview ? plan : null)
    );
  }
  $("pursuers").onclick = () => {
    const boss = nextBell();
    const open = scout !== boss;
    markScout(boss);
    if (open) center(boss);
  };
  // Break up the lines with short spurs. A fixed seed, not fresh jitter
  // on each selection, gives them a stable place in the painting.
  function line(a, b) {
    const from = coord(a),
      to = coord(b);
    const r = G.rng(a.seed ^ b.seed ^ 0x1a432b2a);
    const dx = to.x - from.x,
      dy = to.y - from.y,
      n = Math.ceil(Math.hypot(dx, dy) / 38);
    const bend = (r() - 0.5) * 48;
    const points = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const k = t * (1 - t) * 4;
      points.push({
        x: Math.round(from.x + dx * t + ((r() - 0.5) * 32 + bend) * k),
        y: Math.round(from.y + dy * t + ((r() - 0.5) * 19 - bend * 0.57) * k),
      });
    }
    let d = "M" + from.x + " " + from.y;
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i],
        q = points[i + 1];
      d += "Q" + p.x + " " + p.y + " " + (p.x + q.x) / 2 + " " + (p.y + q.y) / 2;
    }
    return d + "L" + to.x + " " + to.y;
  }
  function center(target = available().site, smooth = true) {
    if (!box.open) return;
    const top = land.offsetHeight * (coord(target).y / J.extent) - hills.clientHeight * 0.48;
    hills.scrollTo({ top, behavior: !settings.mapAnimation || !smooth ? "instant" : "smooth" });
  }
  function markScout(site) {
    panel.classList.remove("guard");
    $("pursuers").setAttribute("aria-expanded", "false");
    $("inspect-guard")?.setAttribute("aria-expanded", "false");
    summon.hidden = true;
    if (!site) {
      scout = null;
      panel.hidden = true;
      for (const pin of stones.children) pin.classList.remove("examined");
      return;
    }
    if (scout === site) return markScout(null);
    cue({ name: "scout", x: site.x });
    scout = site;
    const track = s.road.track.find((p) => p.id === site.id);
    const sent = s.road.track.find((p) => p.passed === site.id);
    const called = s.road.track.find((p) => p.called === site.id);
    const route = J.trail(s.road, site.id);
    const pinned = $("pin-road"),
      marked = s.road.mark === site.id;
    pinned.hidden = !route || (!marked && !site.gift);
    pinned.innerHTML = flag + (marked ? "Hide routes" : "Show routes here");
    let context = "";
    if (track) {
      const n = s.stats.nights[site.night - 1];
      context = n
        ? (n.perfect ? "Flawless · " : "Cleared · ") + n.kills + " slain" + (n.stolen ? " · Fire lost" : "")
        : "You are here";
      if (track.called) context += " · Bell rung early";
      else if (track.gift) context += " · " + J.gifts[track.gift].name;
    } else if (sent) context = company([site.company]) + " joined " + J.bossName(site.night) + ".";
    else if (called) context = "Called to battle early. None reached the bell.";
    else if (!route) context = "This road is closed to you.";
    else if (site.company) {
      // While building or looking ahead from Cinder Gate, plans contains
      // only the current stop. Use the real exits to name the next fork.
      const branches = here.exits.map(j => s.road.sites[here.night][j]).filter(p => route.path.has(p));
      const nearby = plans.find((o) => o.site === site);
      const approach = branches.length > 1
        ? "Either road leads here."
        : (s.phase === "road" ? "Take " : "After Night " + here.night + ", take ") +
          branches[0].name + ".";
      const gift = J.gifts[nearby?.gift || site.gift];
      context =
        company([site.company]) + "<br>" + gift.desc.replace("tonight", "at this stop") +
        '<span class="route-step">' + approach + "</span>";
    } else context = G.waveSpec(site.night).tip;
    if (RoadBook.held.has(site.id)) context += "<br><i>" + RoadBook.fragment(site.id) + "</i>";
    $("landmark").innerHTML =
      '<span class="eyebrow">Night ' + site.night + "</span><b>" + site.name + "</b><p>" + context + "</p>";
    if (!first && site === nextBell()) {
      $("landmark").innerHTML = muster(site);
      $("landmark").scrollTop = 0;
      pinned.hidden = true;
      panel.classList.add("guard");
      $("pursuers").setAttribute("aria-expanded", "true");
      $("inspect-guard")?.setAttribute("aria-expanded", "true");
    }
    for (const pin of stones.children) pin.classList.toggle("examined", pin.dataset.point === site.id);
    panel.hidden = false;
    panel.scrollTop = 0;
    panel.classList.toggle(
      "at-top",
      (coord(site).y / J.extent) * land.offsetHeight - hills.scrollTop > hills.clientHeight * 0.5,
    );
  }
  close.onclick = () => markScout(null);
  $("pin-road").onclick = () => {
    if (!scout || closing || !J.trail(s.road, scout.id)) return;
    if (s.road.mark === scout.id) delete s.road.mark;
    else s.road.mark = scout.id;
    cue({ name: "scout", x: scout.x });
    controls.remember();
    markScout(null);
    markers();
    center();
    // An extra Enter after scouting must never commit the selected road.
    (s.road.mark ? $("show-mark") : $("find-me")).focus({ preventScroll: true });
  };
  $("show-mark").onclick = () => {
    const target = J.trail(s.road)?.goal;
    if (!target) return;
    markScout(target);
    if (scout) center(target);
  };
  function markers() {
    const ink = available().site;
    const route = J.trail(s.road);
    const notice = $("show-mark");
    notice.hidden = !route;
    if (route) {
      const leaves = !route.path.has(ink);
      notice.innerHTML =
        flag +
        (leaves
          ? "Leaves " + route.goal.name + " behind"
          : route.goal === ink
            ? route.goal.name + " · Next stop"
            : "Route to " + route.goal.name);
      notice.classList.toggle("lost", leaves);
      notice.setAttribute(
        "aria-label",
        "Show route to " + route.goal.name + (leaves ? ". This choice leaves it behind." : ""),
      );
    }
    for (const [i, el] of [...fork.children].entries()) {
      const leads = !!route && route.path.has(plans[i].site);
      el.classList.toggle("leads", leads);
      el.querySelector(".direction").innerHTML = leads ? flag : "";
      if (leads) el.setAttribute("aria-description", "Leads to " + route.goal.name);
      else el.removeAttribute("aria-description");
    }
    const debt = J.reinforcements(s.road, inView()).waiting;
    const covered = s.road.track;
    const reached = new Set(covered.map((o) => o.id));
    const seen = new Set(covered.map((o) => o.passed).filter(Boolean));
    const summoned = new Set(covered.map((o) => o.called).filter(Boolean));

    const future = new Set([ink.id]);
    const labels = new Set(plans.map((o) => o.site.id));
    const roads = [],
      pins = [];
    for (const row of s.road.sites) {
      for (const site of row) {
        const { id, night } = site;
        const pt = coord(site),
          pos = plans.findIndex((p) => p.site.id === id);
        const current = site.id === here.id,
          hot = site.id === ink.id;
        const past = reached.has(id),
          missed = seen.has(id);
        const boss = night === 5 || night === 10;
        const label = labels.has(id);
        const firstChoice = plans.length === 2;
        const skipped = firstChoice && label && !hot;
        const watch = site.gift && J.gifts[site.gift].short;
        const tomorrow = watch && future.has(id) && night === ink.night + 1 && !first;
        const waypoint = route?.path.has(site) && night === here.night + 1;
        let appearance = "ashen",
          glyph = "◆";
        if (hot) appearance = "chosen";
        else if (label) appearance = "offer";
        else if (current) appearance = "current";
        else if (past) appearance = "visited";
        else if (missed) appearance = "missed";
        else if (summoned.has(id)) appearance = "dispersed";
        else if (future.has(id)) appearance = "ahead";
        else if (site.night > ink.night) appearance = "distant";
        if (label) glyph = icon(boss ? "bell" : plans[pos].gift ? giftIcons[plans[pos].gift] : "flame");
        else if (current || past) glyph = icon("flame");
        else if (boss) glyph = icon("bell");
        else if (missed) glyph = icon("skull");
        else if (summoned.has(id)) glyph = "✕";
        else if (watch && site.night > ink.night) glyph = icon(giftIcons[site.gift]);
        const tag = label
          ? site.name
          : current
            ? "You are here"
            : boss && !past
              ? night === 5
                ? "The Abbot"
                : "Vesper"
              : "";
        const pin = document.createElement("button");
        pin.type = "button";
        pin.className = "milestone " + appearance + (boss ? " great" : "");
        pin.style.left = pt.x / 10.24 + "%";
        pin.style.top = (100 * pt.y) / J.extent + "%";
        pin.dataset.point = id;
        if (route?.goal === site) pin.classList.add("goal");
        if (RoadBook.held.has(id) && !past) pin.classList.add("familiar");
        if (pt.x < 190) pin.classList.add("near-west");
        if (pt.x > 834) pin.classList.add("near-east");
        const guard = !first && site === nextBell();
        if (guard) pin.setAttribute("aria-controls", "scouting");
        if (label && !guard) pin.setAttribute("aria-pressed", String(hot));
        pin.setAttribute(
          "aria-label",
          (guard ? "Inspect reinforcements at " : label ? "Choose " : "Scout ") +
            site.name +
            " · Night " +
            night +
            (label ? offerLabel(plans[pos]) : tomorrow ? " · " + watch : "") +
            (route?.goal === site ? " · Destination" : waypoint ? " · Leads to " + route.goal.name : ""),
        );
        pin.title = site.name + (site.gift && night > ink.night ? " · " + watch : "");
        if (guard) pin.title = "Inspect reinforcements at " + site.name;
        const pledged = missed && debt.some((b) => b.id === id);
        if (pledged) {
          const title = company([site.company]) + " from " + site.name + " · Joining " + J.bossName(night);
          pin.title = title;
          pin.setAttribute("aria-label", "Scout " + title);
        }
        const fire = (hot && early && firstChoice) || (skipped && early);
        // Keep a single traveller on the road. The seat is still
        // clickable when the miniature projects beyond its edge.
        const presence = current
          ? "pilgrim"
          : boss && !past && !settings.subdued
            ? night === 5
              ? "abbot"
              : "vesper"
            : "";
        if (presence) pin.classList.add("with-figure");
        const direction = current && ink.x < pt.x ? " west" : "";
        pin.innerHTML =
          '<span class="focus-beacon"></span><span class="glyph">' +
          (pledged
            ? '<span class="debt-count">' + site.company.count + "</span>"
            : fire
              ? icon("bell")
              : glyph) +
          "</span>" +
          (pledged && !settings.subdued
            ? '<img alt="" class="pale-guard" src="assets/spr/spr-' + site.company.type + '.webp">'
            : "") +
          (presence ? '<span aria-hidden="true" class="wayfarer ' + presence + direction + '"></span>' : "") +
          (tag ? '<span class="site-label">' + tag + "</span>" : "") +
          (waypoint && first ? '<span class="signpost route-name">' + site.name + "</span>" :
            tomorrow ? '<span class="signpost">' + watch + "</span>" : "") +
          (route?.goal === site || waypoint ? '<span class="pennant">' + flag + "</span>" : "");
        memorial.adorn(pin, site);
        if (label) pin.querySelector(".glyph").dataset.number = pos + 1;
        pin.onclick = () => (label && !guard ? choose(pos) : markScout(site));
        pins.push(pin);
        if (night === 10) continue;
        for (const j of site.exits) {
          const target = s.road.sites[night][j],
            dest = target.id;
          let kind = "other";
          if (future.has(id)) {
            future.add(dest);
            kind = id === ink.id ? "next" : "future";
          }
          if (reached.has(id) && reached.has(dest)) kind = "passed";
          if (current && labels.has(dest)) kind = dest === ink.id ? "toward" : "fork";
          const d = line(site, target);
          const marked = route?.path.has(site) && route.path.has(target);
          roads.push({
            kind,
            svg:
              '<g class="road-path ' +
              kind +
              (marked ? " tracked" : "") +
              '"><path d="' +
              d +
              '"/><path d="' +
              d +
              '"/><path d="' +
              d +
              '"/></g>',
          });
        }
      }
    }
    // Carry the same red silk into battle. A dashed thread is only a
    // warning. Ringing now removes it. Solid threads are already pledged.
    const plan = inView();
    const boss = nextBell();
    const procession = new Set(debt.map((o) => o.id));
    if (plans.length === 2 && plan.passed) procession.add(plan.passed.id);
    const goal = coord(boss);
    for (const id of procession) {
      const start = coord(s.road.sites.flat().find((o) => o.id === id));
      const west = start.x < 512;
      const x = west ? 30 : 994,
        rise = goal.y + Math.max(26, (start.y - goal.y) * 0.15);
      const path =
        "M" +
        start.x +
        " " +
        start.y +
        " C" +
        x +
        " " +
        (start.y - 95) +
        " " +
        x +
        " " +
        rise +
        " " +
        goal.x +
        " " +
        goal.y;
      const proposed = plans.length === 2 && id === plan.passed?.id;
      const lineCount = debt.find((b) => b.id === id)?.count;
      const dots = lineCount ? '<path class="marchers" d="' + path + '" pathLength="' + lineCount + '" />' : "";
      roads.push({
        kind: "pursuit",
        svg:
          '<g class="bloodline' +
          (proposed ? " proposed" : "") +
          '"><path d="' +
          path +
          '"/><path d="' +
          path +
          '"/><path d="' +
          path +
          '"/>' +
          dots +
          "</g>",
      });
    }
    const order = ["other", "future", "pursuit", "next", "passed", "fork", "toward"];
    $("roads").innerHTML = roads
      .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
      .map((o) => o.svg)
      .join("");
    const focus = document.activeElement?.dataset?.point;
    stones.replaceChildren(...pins);
    faceRoad();
    if (focus) pins.find((p) => p.dataset.point === focus)?.focus({ preventScroll: true });
  }
  // Only use the resources in hand at this fork. At a distant marker the
  // knight's health, the next pack price and even the offered gift can change.
  function terms(plan, decline = false) {
    const gift = J.gifts[plan.gift];
    if (!gift || s.phase !== "road") return gift?.desc || "";
    if (plan.gift === "guard" || plan.gift === "coin") {
      const preview = { ashes: s.ashes, player: { hp: s.player.hp, maxHp: s.player.maxHp } };
      J.collect(preview, plan);
      if (plan.gift === "guard") {
        const hp = Math.ceil(s.player.hp),
          after = Math.ceil(preview.player.hp);
        return decline
          ? "Enter with " + hp + " health instead of " + after + "."
          : "Mend from " + hp + " to " + after + " health before you build.";
      }
      return decline
        ? "Enter with " + s.ashes + " ash instead of " + preview.ashes + "."
        : "Take " +
            (preview.ashes - s.ashes) +
            " ash for a total of " +
            preview.ashes +
            ". A pack costs " +
            s.packCost +
            ".";
    }
    if (!decline) return gift.desc;
    if (gift.kind) return "No guaranteed Magic " + gift.kind + " in the pack.";
    return {
      forge: "Only your usual pack is free.",
      hush: "Foes keep their normal speed.",
      power: "Towers lose the extra damage in the ring.",
      storm: "No extra damage for bolts and dashes.",
    }[plan.gift];
  }
  function offerLabel(plan) {
    const gift = J.gifts[plan.gift];
    return gift ? " · " + (early ? "Ring early instead of " + gift.name : gift.short) : "";
  }
  function readout() {
    const plan = inView(),
      site = plan.site;
    const { watch, busy, breaches, first: front, doors } = plan.forecast;
    const threat = watch
      ? (watch.armored ? "Iron thief" : "Thief") +
        " · " +
        doors[watch.edge].abbr +
        " → " +
        corners[watch.id] +
        " fire · " +
        Math.round(watch.arrive / 60) +
        "s"
      : G.ENEMIES[plan.chief].name + " · " + doors[front].name;
    const weather = J.fields[plan.map.field.kind],
      gift = J.gifts[plan.gift];
    const boss = J.bossName(site.night),
      pair = plans.length === 2;
    $("road-night").textContent = "Night " + site.night + " of 10";
    $("site-name").textContent = site.name;
    const rival = controls.rival(s, plan);
    $("site-line").textContent = rival
      ? rival.cleared
        ? "The Double survived this path. Try one it lost."
        : "The Double fell on Night " + rival.end + ". Beat Vesper to win the challenge."
      : site.line;
    for (let i = 0; i < fork.children.length; i++) {
      fork.children[i].setAttribute("aria-pressed", String(selected === i));
      fork.children[i].setAttribute("aria-label", plans[i].site.name + offerLabel(plans[i]));
    }
    box.dataset.region = site.region;
    box.classList.toggle("dual", pair);
    box.classList.toggle("calling", early);
    box.classList.toggle("great-night", !!plan.chief);
    paint.survey(survey, s, plan);
    $("ground-notes").innerHTML =
      "<b>" + weather.name + "</b><span>" + weather.desc + "</span><small>" + threat + "</small>";
    const inspectGuard = (title) =>
      '<button type="button" id="inspect-guard" aria-controls="scouting" aria-expanded="' +
      panel.classList.contains("guard") +
      '" aria-label="Inspect reinforcements for ' +
      boss +
      '">' +
      title +
      "</button>";
    let words = "";
    const display = (key, title, fine, cls = "") =>
      '<div class="' +
      cls +
      '">' +
      icon(key) +
      "<span><b>" +
      title +
      "</b><small>" +
      fine +
      "</small></span></div>";
    if (first) {
      words =
        display("cards", "Break the seal", "Keep one tower. Set it beside a red lane or on a blue perch.") +
        display(
          "dash",
          "Move to survive",
          "You fire automatically. Dash through attacks. Ring the bell to drive the dead back.",
        );
    } else if (plan.chief) {
      words =
        display(
          "bell",
          plan.band.length ? inspectGuard("Answering the bell") : "No reinforcements",
          plan.band.length
            ? "Returning as elites · " + company(plan.band)
            : "You called them all early. The boss fights with its own guard.",
          "rivals",
        ) + display(giftIcons[plan.gift], gift.name, terms(plan), "blessing");
    } else if (early || plan.called) {
      words =
        display(
          "bell",
          "Fight both here",
          company(plan.band) + ". Neither group joins " + inspectGuard(boss) + ".",
          "rivals",
        ) +
        display(
          "moon",
          "Forgo the blessing",
          early
            ? terms(available(), true) + (available().gift === "forge" ? "" : " Keep the free pack.")
            : "You still get the free pack at dawn.",
        );
    } else {
      const foe = plan.band[0];
      words =
        display(giftIcons[plan.gift], gift.name, terms(plan), "blessing") +
        display(
          "skull",
          "Fight " + company([foe]) + " here",
          company([plan.passed]) + " join " + inspectGuard(boss) + " as elites.",
          "rivals",
        );
    }
    const linked = document.activeElement?.id === "inspect-guard";
    $("road-price").innerHTML = words;
    if ($("inspect-guard")) {
      $("inspect-guard").onclick = $("pursuers").onclick;
      if (linked) $("inspect-guard").focus({ preventScroll: true });
    }
    $("weigh").hidden = $("also-weigh").hidden = ring.hidden = !pair;
    ring.setAttribute("aria-pressed", String(early));
    $("summon-words").innerHTML = early
      ? "<b>Bell rung early</b> <small>Undo and take the blessing</small>"
      : "<b>Ring early</b> <small>Fight both here. Give up the blessing.</small>";
    const waiting = s.road.shadows;
    const count = waiting.reduce((n, b) => n + b.count, 0);
    const spectators = $("pursuers");
    spectators.hidden = !!plan.chief || first || !count;
    spectators.innerHTML =
      "<b>" + count + " already with " + boss + "</b> · " + company(waiting) + " " + icon("arrow");
    go.querySelector("span").textContent = review
      ? "Back to building"
      : first
        ? "Open your first pack"
        : plan.chief
          ? "Face " + boss
          : early
            ? "Call both here"
            : "Take this road";
    if (rival) {
      go.querySelector("span").textContent = rival.cleared ? "Try its winning path" : "Beat the Double";
      go.setAttribute("aria-description", $("site-line").textContent);
    } else go.removeAttribute("aria-description");
    const ahead = site.exits.map((j) => s.road.sites[site.night][j]);
    $("carry").textContent = review
      ? "Move towers for free before the fight."
      : first
        ? "Carry at least one fire through ten nights."
        : pair && ahead.length > 1
          ? "Next · " + ahead.map((o) => o.name).join(" or ")
          : (s.towers.length ? "Towers travel with you. " : "") + "A free pack awaits.";
    $("floor-preview").title = "Inspect " + site.name;
    $("posts-set").hidden = !s.road.layouts?.[site.id];
    $("inspection").textContent = site.name;
    $("road-recon").innerHTML =
      '<p class="scout-key"><strong>Red</strong> · Approach &nbsp; <strong>Gold</strong> · Thief &nbsp; <strong>Blue</strong> · Perch</p>' +
      '<div class="scout-notes">' +
      RoadTimetable.show(plan, settings.subdued) +
      '<section class="gates"><b>' +
      weather.name +
      "</b> · " +
      weather.desc +
      "<details " +
      (matchMedia("(min-width:761px)").matches ? "open" : "") +
      "><summary>" +
      plan.forecast.tickets.length +
      " enemies · " +
      breaches +
      " rise inside</summary>" +
      busy
        .map(
          (g) =>
            "<p><b>" +
            g.name +
            " · " +
            g.total +
            "</b> " +
            Object.entries(g.types)
              .map(([k, v]) => v + " × " + G.ENEMIES[k].name)
              .join(", ") +
            "</p>",
        )
        .join("") +
      "</details><p>" +
      (plan.band.length
        ? "Cross the red cord before a company silences your tower."
        : G.waveSpec(site.night).tip) +
      "</p></section></div>";
    markers();
    if (scout && panel.classList.contains("guard")) {
      $("landmark").innerHTML = muster(scout);
      $("landmark").scrollTop = 0;
      for (const p of stones.children) p.classList.toggle("examined", p.dataset.point === scout.id);
    }
  }
  function choose(pos) {
    if (closing || !plans[pos]) return;
    const inspecting = panel.classList.contains("guard");
    if (!inspecting) markScout(null);
    selected = pos;
    cue({ name: "scout", x: available().site.x });
    // Once the knight is there, tapping the gate lights the seal in place.
    if (first) {
      center();
      if (!scene) lightRoad(inView(), null, 1);
      return;
    }
    readout();
    if (!inspecting) center();
    lightRoad(inView());
  }
  function toggle() {
    if (closing || !available().early || plans.length < 2) return;
    early = !early;
    if (!panel.classList.contains("guard")) markScout(null);
    cue({ name: early ? "summon" : "scout", x: available().site.x });
    readout();
  }
  // All positions live in the map's coordinate system. Trace the actual
  // road on selection, then walk the same line when the player commits.
  // Cinder Gate has no previous node, so enter it from the valley floor.
  const roads = $("roads");
  function faceRoad() {
    if (!controls.pilgrim) return;
    const pin = stones.querySelector(".pilgrim");
    if (!pin) return;
    const a = coord(here), b = coord(inView().site);
    controls.pilgrim(pin, b.x-a.x, b.y-a.y);
  }
  let scene;
  function clearScene() {
    if (!scene) return;
    cancelAnimationFrame(scene.frame);
    scene.knight?.style.removeProperty("translate");
    if (scene.knight) faceRoad();
    scene.layer.remove();
    box.style.removeProperty("opacity");
    scene = null;
  }
  function svg(parent, tag, attrs = {}) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    parent.appendChild(node);
    return node;
  }
  function lightRoad(destination, finish, start = 0) {
    clearScene();
    if (review || !settings.mapAnimation) return finish?.();
    const { x, y } = coord(destination.site);
    const path = first
      ? `M${x-330} ${y+42} q72 -60 161 -26 Q${x-75} ${y+55} ${x} ${y}`
      : roads.querySelector(".toward path")?.getAttribute("d");
    const layer = svg(roads, "g", { class: "road-light" });
    const walk = first || !!finish;
    const knight = walk ? stones.querySelector(".pilgrim") : null;
    const origin = coord(here);
    const light = scene = { layer, knight, progress: start };
    let trace, length, ember;
    if (path && start < 1) {
      trace = svg(layer, "path", { class: "gold-thread", d: path });
      length = trace.getTotalLength();
      trace.setAttribute("stroke-dasharray", length);
      ember = svg(layer, "g", { class: "lantern" });
      for (const [r, fill, opacity] of [[42, "var(--spark-glow)", .17], [24, "var(--spark)", .38],
        [12, "var(--spark-light)", 1], [6, "#fffef5", 1]]) svg(ember, "circle", { r, fill, opacity });
    }
    const seal = svg(layer, "g", { class: "arrival" });
    svg(seal, "use", { href: "#seal-dial" });
    const party = finish && !first ? procession(layer, destination) : null;
    const pace = !trace ? 0 : finish ? 585 * (1 - start) : first ? 880 : 445;
    const tail = finish ? Math.max(345, 540 - pace) : 500;
    const unit = n => Math.min(1, Math.max(0, n));
    const ease = t => t * t * (3 - 2 * t);
    let last = performance.now(), time = 0;
    function draw(now) {
      if (light !== scene) return;
      if (!box.open || !layer.isConnected) {
        clearScene();
        if (box.open) finish?.();
        return;
      }
      // Let the arrival land even on a cold phone or after a background tab.
      time += Math.min(70, Math.max(0, now - last) * settings.pace);
      last = now;
      if (trace) {
        const t = unit(time / pace);
        light.progress = start + (1 - start) * (.3 * t + .7 * ease(t));
        const pos = trace.getPointAtLength(length * light.progress);
        if (knight) {
          const dx = (pos.x - origin.x) * land.clientWidth / 1024;
          const dy = (pos.y - origin.y) * land.clientHeight / J.extent;
          const step = Math.sin(t * Math.PI * 9) * Math.sin(t * Math.PI) * 3;
          knight.style.translate = dx + "px " + (dy + step) + "px";
          if (controls.pilgrim && t < 1) {
            const ahead = trace.getPointAtLength(Math.min(length, length*light.progress+10));
            controls.pilgrim(knight, ahead.x-pos.x, ahead.y-pos.y, length*light.progress);
          } else if (t === 1 && !finish) faceRoad();
        }
        trace.setAttribute("stroke-dashoffset", length * (1 - light.progress));
        ember.setAttribute("transform", `translate(${pos.x} ${pos.y})`);
      }
      party?.(time);
      const arrival = unit((time - pace + 130) / (tail + 130));
      const ring = .14 + .23 * ease(unit(arrival * 2)) + (finish ? .64 : .15) * arrival ** 3;
      seal.setAttribute("transform", `translate(${x} ${y}) scale(${ring}) rotate(${35 * arrival - 35})`);
      seal.style.opacity = Math.sin(Math.PI * arrival);
      if (finish) box.style.opacity = 1 - ease(unit((time - pace - tail + 255) / 255));
      else layer.style.opacity = 1 - ease(unit((time - pace) / tail));
      if (time < pace + tail && settings.mapAnimation) light.frame = requestAnimationFrame(draw);
      else {
        clearScene();
        finish?.();
      }
    }
    draw(last);
  }

  // The other company follows the warning thread, or comes to meet
  // the knight if the player rang the bell. One ember for each foe.
  function procession(layer, destination) {
    if (plans.length !== 2) return;
    const band = destination.called || destination.passed;
    const from = coord(plans[1 - selected].site), to = coord(destination.site);
    const d = destination.called
      ? `M${from.x} ${from.y} Q${(from.x+to.x)/2} ${Math.min(from.y,to.y)-54} ${to.x} ${to.y}`
      : roads.querySelector(".bloodline.proposed path")?.getAttribute("d");
    if (!band || !d) return;
    const route = svg(layer, "path", { d, fill: "none" });
    const length = route.getTotalLength();
    const kind = destination.called ? "recalled" : "returning";
    const troop = Array.from({ length: band.count }, (_, i) => {
      const glow = svg(layer, "g", { class: "procession " + kind });
      glow.innerHTML = '<circle r="16" fill="#d1201040"/><circle r="6" fill="#ff6536"/><circle r="3.5" fill="#ffdcbb"/>';
      if (!i && !settings.subdued)
        svg(glow, "image", { x:-43, y:-72, width:86, height:86, href:"assets/spr/spr-" + band.type + ".webp" });
      return glow;
    });
    return time => troop.forEach((node, i) => {
      const t = Math.min(1, Math.max(0, (time - 145 * i / troop.length) / 515));
      const p = route.getPointAtLength(length * t);
      node.setAttribute("transform", `translate(${p.x} ${p.y})`);
    });
  }
  function commit() {
    if (closing || !box.open || details.open) return;
    const destination = inView();
    closing = true;
    markScout(null);
    if (!review && settings.mapAnimation) {
      cue({ name: "travel", x: destination.site.x });
      center();
      box.classList.add("walking");
    }
    // A fast tap on the first map continues the knight's approach.
    const start = first ? scene?.progress ?? 1 : 0;
    lightRoad(destination, () => {
      if (!box.open) return;
      box.close();
      paint.release();
      box.classList.remove("walking");
      travel(destination, review);
    }, start);
  }
  function open(run, scenery, visiting = false) {
    if (box.open) return;
    s = run;
    paint = scenery;
    review = visiting;
    closing = false;
    here = s.road.current.site;
    first = here.night === 1 && s.phase === "build";
    plans = s.phase === "road" ? s.road.offers : [s.road.current];
    const night = plans[0].site.night;
    act = night <= 5 ? 1 : 2;
    selected = 0;
    early = false;
    markScout(null);
    box.dataset.looking = "";
    box.dataset.act = act;
    box.dataset.night = night;
    box.classList.toggle("first-step", first);
    // The knight still travels when the horror portraits are hidden.
    RoadTimetable.wayfarers();
    const ascent = $("ascent");
    // The page already has a small copy of both paintings. Give
    // priority to the province the player is entering, also on resume.
    picture.fetchPriority = act === 1 ? "high" : "low";
    ascent.fetchPriority = act === 2 ? "high" : "low";
    if (!picture.src) picture.src = "assets/road/valley.webp";
    if (!ascent.src) ascent.src = "assets/road/ascent.webp";
    const flames = s.lights
      .map((on) => '<span class="' + (on ? "lit" : "out") + '">' + icon("flame") + "</span>")
      .join("");
    $("road-vitals").innerHTML =
      '<span class="vital-health">' +
      icon("heart") +
      Math.ceil(s.player.hp) +
      '</span><span role="img" aria-label="' +
      s.lights.filter(Boolean).length +
      ' fires lit">' +
      flames +
      "</span><span>" +
      s.ashes +
      " ash</span>";
    const result = s.result;
    // The map footer collapses on phones. Keep the payout beside the
    // balance, including on a resumed dawn and with reduced motion.
    const recovery = $("road-recovery");
    recovery.hidden = review || s.phase !== "road" || !result;
    recovery.textContent = recovery.hidden ? "" : controls.ashReceipt(result);
    $("road-last").innerHTML = review
      ? "<b>" + here.name + "</b> · " + s.diff.name
      : result
        ? "<b>Night " +
          s.wave +
          (result.perfect ? " · Flawless" : " cleared") +
          "</b><span>" +
          result.kills +
          " slain · " +
          controls.fmt(result.sec) +
          (result.relit
            ? " · Fire rekindled"
            : result.stolen
              ? " · Fire stolen"
              : result.saved
                ? " · Fire saved"
                : "") +
          "</span>"
        : "<b>Four fires. Ten nights.</b><span>Defeat the Abbot, then Vesper.</span>";
    if (!review && controls.shades.released === here.id) {
      $("road-last").querySelector("b").textContent = "Night " + s.wave + " · Shade laid to rest";
    }
    if (!review && !controls.rehearsing() && (s.phase === "road" || first) && RoadBook.held.size) {
      const b = $("road-last").querySelector("b");
      const leaf = document.createElement("button");
      leaf.id = "read-stone";
      leaf.setAttribute("aria-label", "Read the Book of the Living · " + RoadBook.held.size + " places cleared");
      leaf.className = s.road.discovery ? "new" : "";
      leaf.innerHTML = icon("book") + RoadBook.held.size + "/" + RoadFolio.count;
      leaf.onclick = () => controls.folio(first ? null : here.id);
      b.append(leaf);
    }
    fork.hidden = plans.length === 1;
    fork.replaceChildren();
    for (const [i, plan] of plans.entries()) {
      paint.prepare(plan, i ? "auto" : "high");
      const el = document.createElement("button");
      el.innerHTML =
        "<kbd>" +
        (i + 1) +
        "</kbd><span><b><i class='direction'></i>" +
        plan.site.name +
        "</b><small>" +
        (J.gifts[plan.gift]?.short || "") +
        "</small></span>";
      el.onclick = () => choose(i);
      fork.appendChild(el);
    }
    memorial.attach(s, paint, (site, change) => {
      if (change) {
        if (s.road.mark === site.id) delete s.road.mark;
        else s.road.mark = site.id;
        controls.remember();
        markers();
      }
      markScout(null);
      center(site);
    });
    box.showModal();
    readout();
    $("road-side").scrollTop = 0;
    center(available().site, false);
    region();
    go.focus({ preventScroll: true });
    lightRoad(inView());
    if (!visiting) cue({ name: act === 2 ? "ascent" : "valley", x: 480 });
  }
  // All four offers have already been rolled. Reading them never
  // spends the gift, commits to the fight or redraws a pack.
  const twins = $("crossroads"),
    pair = $("compare-floors"),
    answer = $("road-counsel");
  function inspect(pos) {
    const fromPair = !twins.hidden;
    if (fromPair) {
      twins.hidden = answer.hidden = true;
      pair.replaceChildren();
      details.classList.remove("weighing");
      choose(pos);
    }
    if (!details.open) details.showModal();
    desk.open(s, inView(), paint);
    if (fromPair) $("also-weigh").focus({ preventScroll: true });
    details.scrollTop = 0;
  }
  function floor(plan, pos) {
    const b = document.createElement("button");
    const { watch, doors, first } = plan.forecast;
    const field = J.fields[plan.map.field.kind];
    const thief = watch
      ? (watch.armored ? "Iron thief" : "Thief") +
        " · " +
        doors[watch.edge].abbr +
        " → " +
        corners[watch.id] +
        " · " +
        Math.round(watch.arrive / 60) +
        "s"
      : "First · " + doors[first].name;
    const gift = J.gifts[plan.gift];
    const boss = J.bossName(plan.site.night);
    b.setAttribute("aria-pressed", String(selected === pos));
    b.setAttribute("aria-keyshortcuts", String(pos + 1));
    b.innerHTML =
      "<strong><kbd>" +
      (pos + 1) +
      "</kbd>" +
      plan.site.name +
      "</strong>" +
      '<canvas width="720" height="480" aria-hidden="true"></canvas>' +
      "<b>" +
      field.name +
      "</b><span>" +
      thief +
      "</span>" +
      '<span class="future"><b>' +
      (early ? "No blessing" : gift.name) +
      "</b>" +
      terms(plans[pos], early) +
      "</span>" +
      "<span><b>Tonight</b>" +
      company(plan.band) +
      "</span>" +
      "<span><b>With " +
      boss +
      "</b>" +
      (early ? "No new elites" : company([plan.passed]) + " as elites") +
      "</span>" +
      "<em>Inspect " +
      icon("arrow") +
      "</em>";
    b.onclick = () => inspect(pos);
    paint.survey(b.querySelector("canvas"), s, plan);
    return b;
  }
  function compare() {
    if (closing || plans.length !== 2 || details.classList.contains("laying")) return;
    if (!details.open) details.showModal();
    details.classList.add("weighing");
    twins.hidden = false;
    $("inspection").textContent = "Night " + plans[0].site.night + " · Two roads";
    pair.replaceChildren(...plans.map((p, i) => floor(early ? p.early : p, i)));
    $("both-early").setAttribute("aria-pressed", String(early));
    $("both-early").querySelector("span").textContent = early ? "Undo early bell" : "Ring early";
    $("road-ask").hidden = !(settings.hints && RoadFates.ready);
    if (!answer.hidden) advise(!!answer.querySelector("input")?.checked);
    showAdvice(!answer.hidden);
  }
  function openPair() {
    compare();
    pair.children[selected]?.focus({ preventScroll: true });
    details.scrollTop = 0;
  }
  function showAdvice(show) {
    $("road-ask-label").textContent = show ? "Hide advice" : "Ask the Double";
    $("road-ask").setAttribute("aria-expanded", String(show));
    answer.hidden = !show;
  }
  function consult() {
    const ask = $("road-ask");
    if (twins.hidden || ask.hidden) return;
    if (!answer.hidden) {
      showAdvice(false);
      return;
    }
    advise(false);
  }
  function advise(hold) {
    const all = RoadFates.compare(s, plans);
    const result = all && hold ? RoadFates.restrict(all, early) : all;
    if (!result) return;
    const tonight = result.tonight;
    answer.replaceChildren();
    const lock = document.createElement("label");
    lock.innerHTML =
      '<input type="checkbox" id="keep-toll"> ' +
      (early ? "Compare early bells only" : "Compare blessings only");
    const check = lock.querySelector("input");
    check.checked = hold;
    check.onchange = () => {
      advise(check.checked);
      $("keep-toll").focus({ preventScroll: true });
    };
    answer.append(lock);
    function tip(label, plan) {
      const b = document.createElement("button");
      const pos = plans.findIndex((p) => plan === p || plan === p.early);
      const ringNow = plans[pos].early === plan;
      b.innerHTML =
        "<span>" +
        label +
        "</span><b>" +
        plan.site.name +
        " · " +
        (ringNow ? "Ring early" : J.gifts[plan.gift].short) +
        "</b>";
      b.onclick = () => {
        if (early !== ringNow) toggle();
        inspect(pos);
      };
      answer.append(b);
    }
    tip("Fewer wounds tonight", tonight);
    tip("Safer through " + J.bossName(tonight.site.night), result.best);
    const note = document.createElement("small");
    note.textContent = "The Double guesses before the draft. Select a forecast to inspect it.";
    answer.append(note);
    showAdvice(true);
    answer.scrollIntoView({ block: "nearest" });
  }
  $("weigh").onclick = $("also-weigh").onclick = openPair;
  $("both-early").onclick = () => {
    toggle();
    compare();
  };
  $("road-ask").onclick = consult;
  function key(e) {
    if (memorial.showing) return true;
    if (!box.open) return details.open;
    if (closing) { e.preventDefault(); return true; }
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey || e.altKey) return true;
    if (details.open) {
      if (details.classList.contains("laying")) return true;
      const action =
        k === "c" && twins.hidden
          ? openPair
          : twins.hidden
            ? null
            : k === "b"
              ? $("both-early").onclick
              : k === "h"
                ? consult
                : k === "1" || k === "2"
                  ? () => inspect(+k - 1)
                  : null;
      if (action) {
        e.preventDefault();
        if (!e.repeat) action();
      }
      return true;
    }
    if (e.repeat && [" ", "enter", "b", "f", "g", "r", "p", "c", "s"].includes(k)) {
      e.preventDefault();
      return true;
    }
    if (k === "s") memorial.open();
    else if (k === "g") book();
    else if (k === "p") options();
    else if (k === "r" && review) commit();
    else if (k === "c") openPair();
    else if (k === "b") toggle();
    else if (k === "f" && !review) commit();
    else if (["arrowleft", "1", "arrowright", "2"].includes(k)) {
      e.preventDefault();
      choose(k === "1" || k === "arrowleft" ? 0 : 1);
    }
    return true;
  }
  box.oncancel = (e) => {
    e.preventDefault();
    if (scout) markScout(null);
    else if (review) commit();
    else if (!closing) options();
  };
  $("find-me").onclick = () => {
    markScout(null);
    center();
  };
  $("road-book").onclick = book;
  $("road-options").onclick = options;
  go.onclick = commit;
  ring.onclick = summon.onclick = toggle;
  $("floor-preview").onclick = () => {
    if (closing) return;
    cue({ name: RoadTimetable.tell(inView()) ? "remembered" : "scout", x: 480 });
    inspect(selected);
  };
  $("finish-inspect").onclick = $("fold-map").onclick = () => details.close();
  details.onclose = () => {
    if (details.open) return;
    if (!twins.hidden) {
      twins.hidden = answer.hidden = true;
      pair.replaceChildren();
      details.classList.remove("weighing");
      $("inspection").textContent = inView().site.name;
    }
    desk.close();
    if (box.open) paint.survey(survey, s, inView());
  };
  // A resize changes both the map scale and the camera. Keep the active
  // fork in sight after a rotation, without fighting ordinary scrolling.
  const recenter = () => {
    if (box.open && available()) center(available().site, false);
  };
  if (window.ResizeObserver) new ResizeObserver(recenter).observe(hills);
  else addEventListener("resize", recenter);
  return {
    open,
    pin(id) {
      if (!box.open || closing || controls.rehearsing()) return;
      const path = J.trail(s.road, id);
      if (!path?.goal.company) return;
      if (s.road.mark === id) delete s.road.mark;
      else s.road.mark = id;
      markScout(null);
      controls.remember();
      markers();
      center(path.goal);
      cue({ name: "scout", x: path.goal.x });
    },
    find: desk.live,
    key,
    close() {
      clearScene();
      if (details.open) details.close();
      if (box.open) box.close();
      paint?.release();
      box.classList.remove("walking");
    },
  };
};
