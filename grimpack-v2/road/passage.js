/* Reuse a public dawn, once, when stepping into a fight in this tab.
   Another browser or a blocked cache simply replays from the seed.
   The URL never transports a checkpoint or identifies a storage slot. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build;
  else root.RoadPassage = build(() => sessionStorage, new URL(document.currentScript.src).search);
})(globalThis, function (access, release) {
  "use strict";
  const slot = "grimpack-double";
  function leave(link, dawn, time = Date.now()) {
    try {
      if (typeof dawn !== "string" || !dawn.length || dawn.length > 100000) return false;
      access().setItem(slot, JSON.stringify({ release, link, dawn, time }));
      return true;
    } catch {
      return false;
    }
  }
  function collect(link, options, night, parse, now = Date.now()) {
    try {
      const cache = access();
      const text = cache.getItem(slot);
      if (!text) return;
      cache.removeItem(slot);
      const item = JSON.parse(text);
      if (
        item?.release !== release ||
        item.link !== link ||
        !Number.isFinite(item.time) ||
        now < item.time ||
        now - item.time > 120000
      )
        return;
      const state = parse(item.dawn);
      if (
        state.seed !== options.seed ||
        state.difficulty !== options.mode ||
        state.horde !== "hunt" ||
        state.wave + 1 !== night ||
        state.phase !== (night === 1 ? "build" : "road")
      )
        return;
      return item.dawn;
    } catch {}
  }
  return { leave, collect };
});
