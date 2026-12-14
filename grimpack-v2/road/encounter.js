/* A shared playable instant. Only the seed, difficulty, public route,
   tower priorities and clock cross pages. No player record is imported. */
window.RoadEncounter = function (query, seed, mode, emit, enter, fork) {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const modal = $("crossing");
  const cross = !query.has("take") && query.has("cross");
  const target = query.get(cross ? "cross" : "take");
  const night = Number(target);
  if (seed == null || !/^(?:[1-9]|10)$/.test(target)) return;
  if (cross && (!fork || !BellRoad.forks.includes(night))) return;
  const o = RoadWitness.settings({ seed, mode, way: query.get("way"), posts: query.get("posts") });
  const tick = /^\d{1,5}$/.test(query.get("tick")) ? +query.get("tick") : 0;
  const bar = $("crossing-line");
  const where = $("crossing-name");
  let stop;
  function clean() {
    const link = new URL(location.href);
    for (const key of ["take", "cross", "tick", "way", "posts"]) link.searchParams.delete(key);
    try {
      history.replaceState(null, "", link.href);
    } catch {}
  }
  function cancel() {
    stop?.();
    modal.close();
    clean();
  }
  function failed(error) {
    console.error("Practice", error);
    where.textContent = "Couldn’t retrace this fight.";
    bar.hidden = true;
  }
  $("crossing-close").onclick = cancel;
  modal.oncancel = (e) => {
    e.preventDefault();
    cancel();
  };
  $("crossing-title").textContent = (cross ? "Practice from Night " : "Practice night ") + night;
  $("crossing-seed").textContent = GRIM.DIFFS[mode].name + " · Seed " + seed;
  bar.max = night + 1;
  modal.showModal();
  function progress(p) {
    where.textContent = "Night " + p.night + " · " + p.name;
    bar.value = p.night - 1 + p.tick / (p.tick + 720);
  }

  function replay(dawn, saved = false) {
    if (cross) {
      try {
        const drill = RoadTrial.create(dawn);
        modal.close();
        return fork(drill, clean);
      } catch (error) {
        if (saved && modal.open) return retrace();
        return failed(error);
      }
    }
    const it = RoadWitness.recording(dawn, o, RoadEcho.remember);
    let record, from, attempt;
    function slice() {
      if (!modal.open) return;
      try {
        const start = performance.now();
        do {
          if (!attempt) {
            const next = it.next();
            if (!next.done) {
              progress(next.value);
              continue;
            }
            record = next.value;
            // At a dawn or a defeat, offer the last four playable seconds.
            from = tick > record.rewind ? Math.max(0, record.first.ticks - 4 * GrimEngine.HZ) : tick;
            attempt = record.tryAgain(null, emit, from);
            where.textContent = "Finding the knight…";
          }
          if (attempt.seek(16)) {
            modal.close();
            enter(attempt, from, record, clean);
            return;
          }
          bar.value = night + attempt.game.tick / from;
        } while (performance.now() - start < 12);
        requestAnimationFrame(slice);
      } catch (error) {
        if (saved && modal.open) return retrace();
        failed(error);
      }
    }
    requestAnimationFrame(slice);
  }
  const instant = RoadPassage.collect(location.search, o, night, RoadLedger.parse);
  if (instant) replay(instant, true);
  else retrace();
  function retrace() {
    stop = RoadComparison(
      { key: "reach", indices: [night], options: o },
      ({ progress: p, result }) => {
        if (!modal.open) return;
        if (p) progress(p);
        else if (result.fallen) {
          where.textContent = "The Double fell on Night " + result.fallen + ". This road ends there.";
          bar.hidden = true;
        } else replay(result.dawn);
      },
      failed,
    );
  }
};
