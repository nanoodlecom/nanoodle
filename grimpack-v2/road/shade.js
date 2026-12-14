/* One fallen knight per difficulty, kept apart from the living run.
   The old formation is playable from its first bell. The pale trail is
   only a drawing of the last six seconds. No input log leaves Practice. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("./ledger.js"), require("../engine.js"));
  else root.RoadShade = build(root.RoadLedger, root.GrimEngine);
})(globalThis, function (Ledger, Engine) {
  "use strict";
  const key = (mode) => "grimpack-shade-" + mode;
  const span = Engine.HZ * 6;
  function read(text, mode) {
    if (!text || text.length > 240000) return;
    try {
      const { version, opening, ticks, cause, trail } = JSON.parse(text);
      if (
        version !== 1 ||
        !Number.isSafeInteger(ticks) ||
        ticks < 1 ||
        typeof cause !== "string" ||
        !/^[A-Za-z’· ,.-]{1,64}$/.test(cause) ||
        !Array.isArray(trail) ||
        !trail.length ||
        trail.length > span + 1
      )
        return;
      let last = -1;
      for (const [t, x, y, hit] of trail) {
        if (
          ![t, x, y].every(Number.isSafeInteger) ||
          typeof hit !== "boolean" ||
          t <= last ||
          ticks - t > span ||
          x < 0 ||
          x > 960 ||
          y < 0 ||
          y > 640
        )
          return;
        last = t;
      }
      if (last !== ticks) return;
      const d = Ledger.parse(opening);
      if (d.phase !== "build" || d.difficulty !== mode || d.hand.length || d.freePacks) return;
      return { id: d.track.at(-1).id, seed: d.seed, opening, ticks, cause, trail };
    } catch {
      /* A damaged memory must never prevent a new journey. */
    }
  }
  function keep(storage) {
    const inMemory = new Map();
    let record, owner, source, released;
    function arrive(s) {
      record = source = released = null;
      owner = s;
      if (!s?.road) return;
      const slot = key(s.difficulty);
      if (inMemory.has(slot)) source = inMemory.get(slot);
      else
        try {
          source = storage().getItem(slot);
        } catch {}
      record = read(source, s.difficulty);
    }
    function update(text) {
      const slot = key(owner.difficulty);
      try {
        const db = storage();
        // A later journey in another tab owns a newer shade.
        if (db.getItem(slot) !== source && !inMemory.has(slot)) return false;
        if (!text) db.removeItem(slot);
        else db.setItem(slot, text);
        inMemory.delete(slot);
      } catch {
        // Quota and private browsing cannot affect a playable save.
        inMemory.set(slot, text);
      }
      source = text;
      return true;
    }
    function fall(s, echo) {
      const end = echo?.first;
      if (owner !== s || !s?.road || s.phase !== "dying" || !end || end.won || end.standing) return;
      const { ticks, cause } = end;
      const trail = end.points.filter((p) => ticks - p.t <= span).map((p) => [p.t, p.x, p.y, p.hit]);
      const text = JSON.stringify({ version: 1, opening: echo.opening, ticks, cause, trail });
      const next = read(text, s.difficulty);
      if (!next || next.seed !== s.seed || next.id !== s.road.current.site.id || !update(text)) return;
      record = next;
      return true;
    }
    function clear(s) {
      if (owner !== s || !record || !s?.road || !["road", "win"].includes(s.phase)) return;
      if (record.id !== s.road.current.site.id || !update(null)) return;
      released = record.id;
      record = null;
      return true;
    }
    return {
      arrive,
      fall,
      clear,
      get shade() {
        return record;
      },
      get released() {
        return released;
      },
    };
  }
  return { keep, read, span };
});
