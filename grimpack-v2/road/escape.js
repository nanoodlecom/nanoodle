/* Rewind the same fight and ask the real Double to take the last steps.
   Try the nearest handoff first. An escape has to last until dawn.
   Reading results never displaces the player's last practice attempt. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("../engine.js"), require("../tools/road/player.js"));
  else root.RoadEscape = build(root.GrimEngine, root.RoadPlayer);
})(globalThis, function (Engine, Player) {
  "use strict";
  const { HZ } = Engine;
  function eligible(first) {
    return !!first && !first.standing && (!first.won || first.lost > 0);
  }
  function* locate(memory) {
    const { first } = memory;
    if (!eligible(first)) return;
    if (!first.won) return first.ticks;
    const marked = first.points.find((p) => p.event === "Fire stolen");
    if (marked) return marked.t;
    // A wound on the same tick takes the event caption. Recover the
    // actual instant from the theft counter in the original replay.
    const playback = memory.tryAgain(null, undefined, memory.rewind);
    const prior = playback.game.stats.stolen;
    while (!playback.ready) {
      playback.seek(1);
      const s = playback.game;
      if (s.stats.stolen > prior) return s.tick;
      if (s.tick % 12 === 0) yield { locating: true, tick: s.tick };
    }
    // The last tick is a result rather than a playable state.
    return first.ticks;
  }
  // Match both the controller's cadence and a sample on the gold trail.
  function moments(t) {
    if (!t) return [];
    const { interval } = Player.create("double");
    return [
      ...new Set(
        [0.8, 2, 4, 8].map((seconds) => Math.max(0, Math.floor((t - seconds * HZ) / interval) * interval)),
      ),
    ];
  }
  function* test(memory, from) {
    const { first } = memory;
    // Seek using the same input and wall checks as a human takeover.
    // Advance only the detached simulation after that. Calling
    // attempt.step to the end would replace the last blue practice trail.
    const attempt = memory.tryAgain(null, undefined, from);
    const s = attempt.game,
      pilot = Player.create("double");
    const stolen = s.stats.stolen;
    while (!attempt.ready) {
      attempt.seek(12);
      yield s.tick;
    }
    const here = { x: s.player.x, y: s.player.y };
    const path = [here];
    let command, order;
    const dashing = s.player.dashT > 0;
    while (s.phase === "wave" && s.tick < HZ * 240) {
      if (!command || s.tick % pilot.interval === 0) {
        command = pilot.steer(s);
        if (!order) {
          const { x, y, dash, knell } = command;
          order = { x, y, dash: !!dash, knell: !!knell };
        }
      }
      s.step(command);
      command.dash = command.knell = false;
      if (s.tick - from <= HZ * 2 && s.tick % 6 === 0) path.push({ x: s.player.x, y: s.player.y });
      if (s.tick % 12 === 0) yield s.tick;
    }
    const won = s.phase === "win" || s.phase === "road";
    const lost = s.stats.stolen - stolen;
    return {
      from,
      order,
      path,
      dashing,
      ticks: s.tick,
      hp: Math.ceil(s.player.hp),
      lost,
      won,
      saved: won && (!first.won || lost < first.lost),
    };
  }
  function* find(memory) {
    if (!memory.movable) return { tried: 0 };
    const key = yield* locate(memory);
    const trials = moments(key);
    let tried = 0;
    for (const from of trials) {
      tried++;
      const attempt = test(memory, from);
      for (;;) {
        const r = attempt.next();
        if (r.done) {
          if (r.value.saved) return { key, tried, answer: r.value };
          break;
        }
        yield { tried, total: trials.length, from, tick: r.value };
      }
    }
    return { key, tried };
  }
  return { eligible, locate, moments, test, find };
});
