/* The shade and its picture live on the map. Fighting it borrows the
   arena, then returns to the original fork with the same bell and mark. */
window.RoadMemorial = function (controls) {
  "use strict";
  const { shades, settings, fmt, cue, enter, emit } = controls;
  const $ = (id) => document.getElementById(id);
  const visit = $("find-shade"),
    modal = $("shade"),
    atlas = $("pilgrimage"),
    route = $("shade-route");
  const field = $("shade-field"),
    result = $("shade-result");
  let run, site, item, paint, locate;
  function attach(s, art, mark) {
    run = s;
    paint = art;
    item = shades.shade;
    site = item && s.road.sites.flat().find((p) => p.id === item.id);
    locate = mark;
    visit.hidden = !site;
    if (site) visit.title = "Visit your shade at " + site.name + " (S)";
    visit.previousElementSibling.hidden = !!site;
    result.textContent = "";
  }
  function adorn(pin, place) {
    if (place !== site) return;
    pin.classList.add("haunted");
    pin.setAttribute("aria-label", pin.getAttribute("aria-label") + " · Your shade is here");
    const ghost = document.createElement("span");
    ghost.setAttribute("aria-hidden", "true");
    ghost.className = "old-knight";
    pin.appendChild(ghost);
  }
  const glow = $("shade-light");
  function darken() {
    glow.hidden = true;
    for (const effect of glow.getAnimations?.() || []) effect.cancel();
  }
  modal.onclose = () => {
    if (!modal.open) darken();
  };
  function trace(track) {
    darken();
    if (!glow.animate || settings.reduced || settings.subdued || track.length < 2) return;
    const first = track[0][0],
      span = track.at(-1)[0] - first;
    if (!span) return;
    const path = track.map(([t, x, y]) => ({
      left: x / 9.6 + "%",
      top: y / 6.4 + "%",
      opacity: 1,
      offset: (t - first) / (span + 60),
    }));
    path.push({ ...path.at(-1), offset: 1, opacity: 0 });
    glow.hidden = false;
    glow.animate(path, { duration: 1000 * (1 + span / GrimEngine.HZ), iterations: Infinity });
  }
  function paintTrail(s, track) {
    paint.survey(field, s, { map: s.map, forecast: { busy: [] } }, (g, actors) => {
      g.save();
      g.fillStyle = "#03071179";
      g.fillRect(0, 0, 960, 640);
      g.fillStyle = "#6a5849";
      g.strokeStyle = "#e1c596";
      g.lineWidth = 3;
      for (const b of s.map.barriers) {
        g.fillRect(40 * b.c + 2, 40 * b.r + 2, 36, 36);
        g.strokeRect(40 * b.c + 2, 40 * b.r + 2, 36, 36);
      }
      for (const t of s.towers) {
        const img = actors?.[t.type];
        g.beginPath();
        g.arc(t.x, t.y, 27, 0, Math.PI * 2);
        g.fillStyle = "#201611";
        g.fill();
        g.stroke();
        if (img?.width) g.drawImage(img, t.x - 31, t.y - 38, 62, 62);
      }
      g.lineJoin = g.lineCap = "round";
      g.beginPath();
      for (const [, x, y] of track) g.lineTo(x, y);
      function draw(color, width) {
        g.strokeStyle = "#07071f";
        g.lineWidth = width + 7;
        g.stroke();
        g.strokeStyle = color;
        g.lineWidth = width;
        g.stroke();
      }
      draw("#98e7ff", 8);
      for (const [, x, y, hit] of track)
        if (hit) {
          g.beginPath();
          g.arc(x, y, 9, 0, 2 * Math.PI);
          g.fillStyle = "#ff7034";
          g.fill();
          draw("#ffccb3", 3);
        }
      // Leave the footsteps against the wall, inset the headstone
      // enough for the whole cross to remain legible on the border.
      const [, lastX, lastY] = track.at(-1);
      const x = Math.max(33, Math.min(927, lastX));
      const y = Math.max(33, Math.min(607, lastY));
      g.beginPath();
      g.arc(x, y, 27, 0, 2 * Math.PI);
      g.fillStyle = "#0a2033";
      g.fill();
      draw("#87d7f9", 5);
      g.beginPath();
      g.moveTo(x, y - 15);
      g.lineTo(x, y + 16);
      g.moveTo(x - 11, y - 5);
      g.lineTo(x + 11, y - 5);
      draw("#f4ffff", 6);
      g.restore();
    });
  }
  function open() {
    if (!site || modal.open || !atlas.open || atlas.classList.contains("walking")) return;
    cue({ name: "remembered", x: site.x });
    const trail = BellRoad.trail(run.road, site.id);
    const here = run.phase === "build" && site === run.road.current.site;
    const marked = run.road.mark === site.id;
    $("shade-when").textContent = run.diff.name + " · Night " + site.night + " · Seed " + item.seed;
    $("shade-site").textContent = site.name;
    $("shade-here").textContent = here
      ? "You have come back. Clear this night to lay your shade to rest."
      : trail
        ? "Return to this place and clear the night to lay your shade to rest."
        : "Your road no longer reaches this place. You can return on a later journey.";
    $("shade-voice").hidden = settings.subdued;
    route.textContent = trail
      ? marked
        ? "Hide routes"
        : "Show routes here"
      : here
        ? "Back to this night"
        : "Find on map";
    route.onclick = () => {
      modal.close();
      if (trail) locate(site, true);
      else if (!here) locate(site, false);
    };
    const time = fmt(item.ticks / GrimEngine.HZ);
    $("shade-last").textContent =
      item.cause === "Last light" ? "Last fire stolen at " + time : "Fell at " + time + " · " + item.cause;
    const fight = $("shade-fight"),
      watch = $("shade-watch");
    try {
      const old = GrimEngine.create({ checkpoint: item.opening });
      if (old.road.current.site.id !== site.id || old.phase !== "build") throw Error();
      paintTrail(old, item.trail);
      const span = (item.ticks - item.trail[0][0]) / GrimEngine.HZ;
      $("shade-legend").textContent =
        span > 5.8 ? "Your last six seconds on the old floor" : "Your last steps on the old floor";
      fight.disabled = watch.disabled = false;
      field.hidden = false;
    } catch {
      fight.disabled = watch.disabled = true;
      field.hidden = true;
      $("shade-legend").textContent = "This memory is incomplete.";
    }
    modal.showModal();
    if (!field.hidden) trace(item.trail);
    modal.scrollTop = 0;
  }

  function play(watch) {
    if (!site || !modal.open) return;
    let trial;
    try {
      trial = RoadWitness.revisit(item.opening, watch, emit);
    } catch {
      result.textContent = "Could not restore that battle.";
      return;
    }
    const top = $("road-side").scrollTop;
    modal.close();
    atlas.close();
    enter(trial, 0, () => {
      atlas.showModal();
      $("road-side").scrollTop = top;
      open();
      const r = trial.result;
      result.textContent = !r
        ? "Practice ended."
        : (r.watching ? "The Double" : "You") +
          (r.cleared ? " cleared the night" : " fell") +
          " · " +
          r.hurt +
          " damage" +
          (r.loss ? " · Fire stolen" : "");
    });
  }
  $("shade-fight").onclick = () => play(false);
  $("shade-watch").onclick = () => play(true);
  visit.onclick = open;
  $("shade-close").onclick = () => modal.close();
  return {
    attach,
    adorn,
    open,
    get showing() {
      return modal.open;
    },
  };
};
