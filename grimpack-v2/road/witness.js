/* A live spectator, driven by the same legal decisions as the campaign
   study. Every branch begins with the same quiet dawn. A link can carry
   seven fork choices and ten build priorities, never a private save. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../engine.js"),
      require("../tools/road/player.js"),
      require("./pilgrimage.js"),
    );
  else root.RoadWitness = build(root.GrimEngine, root.RoadPlayer, root.BellRoad);
})(globalThis, function (E, Player, J) {
  "use strict";
  const orders = [
    { name: "Read the field", hint: "Move towers to cover open lanes and the fire." },
    { name: "Hold position", hint: "Place new towers. Leave returning towers where they arrived." },
    { name: "Hunt the crowd", hint: "Use the skull mark to catch the passing horde." },
    { name: "Guard the fire", hint: "Use the flame mark where possible. Otherwise take the skull." },
  ];
  function pilot(post) {
    const style = [
      {},
      { stationary: true },
      { suggest: Player.profiles.skull.suggest, reconsider: null },
      { suggest: Player.profiles.flame.suggest, reconsider: null },
    ][post];
    // All four choices share the same movement, bell, pack priorities
    // and reaction period. Only Read the field can replace a chosen
    // post with a final team adjustment.
    return Player.create("double", "counsel", style);
  }
  function settings(o = {}) {
    return {
      seed: Number.isInteger(o.seed) && o.seed >= 0 && o.seed <= 0xffffffff ? o.seed : 100,
      mode: o.mode === "torment" ? "torment" : "vigil",
      way: J.pathCode(o.way),
      posts: typeof o.posts === "string" && /^[0-3]{0,10}$/.test(o.posts) ? o.posts.replace(/0+$/, "") : "",
    };
  }
  function change(options, night, key, index) {
    if (
      !Number.isInteger(night) ||
      night < 1 ||
      night > 10 ||
      !Number.isInteger(index) ||
      index < 0 ||
      index > 3
    )
      throw Error("Unknown campaign move");
    const o = settings(options);
    const i = key === "way" ? J.forks.indexOf(night) : key === "posts" ? night - 1 : -1;
    if (i < 0) throw Error("No such fork");
    const line = o[key].padEnd(i + 1, key === "way" ? "." : "0");
    o[key] = line.slice(0, i) + index + line.slice(i + 1);
    return settings(o);
  }
  const ruling = (s) => {
    const { offers } = s.road;
    if (offers.length === 1) return [offers[0]];
    if (!offers.length) return [s.road.current];
    // Left, right, left + ring, right + ring. A partial track can
    // contain a gap. Its decision is calculated from this actual dawn.
    return [...offers, ...offers.map((o) => o.early)];
  };
  function open(s, o, seal) {
    const night = s.wave + 1;
    const post = Number(o.posts[night - 1] || 0);
    const control = pilot(post);
    const plans = ruling(s);
    // Hold the pre-draft estimates beside the actual results. The four
    // forecasts are made once, before the viewer forces a different path.
    let tonight = -1;
    const remember = (reading) => {
      tonight = plans.indexOf(reading.tonight);
    };
    const auto = plans.length === 1 ? 0 : plans.indexOf(control.choose(s, remember));
    const forced = Number(o.way[J.forks.indexOf(night)]);
    const pick = plans.length === 1 ? 0 : Number.isInteger(forced) ? forced : auto;
    const plan = plans[pick];
    if (!plan || (s.phase === "road" && !s.travel(plan.site.id, !!plan.called)))
      throw Error("The knight could not reach the chosen road");
    // Track the towers that actually arrived here. The same tower
    // can move twice during a build, even back to where it started.
    const arrival = s.towers.map((tower) => ({ tower, from: { x: tower.x, y: tower.y } }));
    const draft = [];
    control.build(s, (cmd, ...args) => {
      if (seal && cmd === "begin") seal(s.checkpoint());
      if (cmd === "takeCard") {
        const c = s.pack[args[0]];
        draft.push({ id: c.id, rarity: c.rarityIdx });
      }
      if (!s[cmd](...args)) throw Error("Could not execute " + cmd);
    });
    if (s.phase !== "wave" || s.wave !== night) throw Error("The knight could not begin");
    const moved = arrival
      .filter(({ tower, from }) => tower.x !== from.x || tower.y !== from.y)
      .map(({ tower: { type, x, y }, from }) => ({ type, x, y, from }));
    return { plans, plan, post, control, pick, auto, tonight, draft, moved, night, cmd: null };
  }
  function step(s, b, sink = s) {
    if (s.phase === "dying") {
      s.step({});
      return;
    }
    if (s.phase !== "wave") return;
    if (s.tick >= 160 * E.HZ) throw Error("Night did not resolve");
    if (s.tick % b.control.interval === 0) b.cmd = b.control.steer(s);
    sink.step(b.cmd);
    b.cmd.knell = b.cmd.dash = false;
  }
  function create(input = {}, emit) {
    let o = settings(input),
      s,
      view;
    const history = new Map();
    const ended = () => s.phase === "win" || s.phase === "over";
    const receive = emit ? (type, data) => emit(type, data, s) : null;
    function begin() {
      const checkpoint = s.checkpoint();
      if (!checkpoint) throw Error("This is not a dawn");
      history.set(s.wave + 1, checkpoint);
      view = open(s, o);
    }
    function jump(night) {
      if (!Number.isInteger(night) || night < 1 || night > 10) throw Error("No such night");
      // Late links replay every intervening move. Revisiting a dawn
      // this viewer has already played only has to restore the snapshot.
      while (night > 1 && !history.has(night)) night--;
      const checkpoint = history.get(night);
      s = E.create({ seed: o.seed, difficulty: o.mode, campaign: true, checkpoint, emit: receive });
      begin();
      return s.wave;
    }
    function revise(key, index) {
      o = change(o, s.wave, key, index);
      for (const n of history.keys()) if (n > s.wave) history.delete(n);
      jump(s.wave);
    }
    function next() {
      if (s.phase !== "road") return false;
      begin();
      return true;
    }
    jump(1);
    return {
      get game() {
        return s;
      },
      get view() {
        return view;
      },
      get options() {
        return { ...o };
      },
      get dawn() {
        return history.get(s.wave);
      },
      ended,
      jump,
      next,
      revise,
      step() {
        step(s, view);
      },
    };
  }

  // Run an intervention in isolation. The player might not reach the
  // next fork or the next boss. Keep that outcome, including early loss.
  const harm = (s) => Object.values(s.stats.received).reduce((v, k) => v + k, 0);
  function* trial(checkpoint, input, key, index, single = false, saveOpening) {
    const s = E.create({ checkpoint });
    const start = s.wave + 1;
    const o = change(input, start, key, index);
    const stop = single ? start : start <= 5 ? 5 : 10;
    const damage = harm(s),
      fires = s.stats.stolen,
      kills = s.kills;
    let first,
      plan,
      picked,
      ticks = 0;
    do {
      const turn = open(s, o, single ? saveOpening : undefined);
      plan ||= turn.plan;
      picked ??= turn.pick;
      const opening = single
        ? {
            towers: s.towers.map(({ type, x, y, level }) => ({ type, x, y, level })),
            walls: s.map.barriers.map(({ c, r }) => ({ c, r })),
            paths: s.map.approaches().map((line) => line.map(({ x, y }) => ({ x, y }))),
            cards: turn.draft.map((c) => c.id),
          }
        : undefined;
      yield { night: s.wave, tick: 0, opening };
      while (s.phase === "wave" || s.phase === "dying") {
        step(s, turn);
        if (++ticks % 36 === 0) yield { night: s.wave, tick: s.tick };
      }
      if (!first) {
        first = {
          hurt: Math.round(harm(s) - damage),
          loss: s.stats.stolen - fires,
          cleared: s.phase !== "over",
          ticks: s.tick,
          ...(opening && { opening }),
        };
        yield { night: s.wave, tick: s.tick, first };
      }
    } while (s.wave < stop && s.phase === "road");
    return {
      key,
      index,
      picked,
      site: plan.site.name,
      gift: plan.gift,
      called: !!plan.called,
      first,
      cleared: s.wave === stop && s.phase !== "over",
      end: s.wave,
      fires: s.lights.filter(Boolean).length,
      lost: s.stats.stolen - fires,
      hurt: Math.round(harm(s) - damage),
      hp: Math.ceil(s.player.hp),
      kills: s.kills - kills,
      track: J.trace(s.road),
      cause: s.stats.cause,
    };
  }
  // A public link contains decisions, never a player save. Rebuild the
  // intervening nights in the trial worker. The final dawn is the same
  // boundary the spectator uses for a jump or a different decision.
  function* reach(input, index) {
    if (!Number.isInteger(index) || index < 1 || index > 10) throw Error("No such night");
    const o = settings(input);
    const s = E.create({ seed: o.seed, difficulty: o.mode, campaign: true });
    while (s.wave + 1 < index) {
      const b = open(s, o);
      while (s.phase === "wave") {
        if (s.tick % 24 === 0) yield { index, progress: { night: s.wave, name: s.map.name, tick: s.tick } };
        step(s, b);
      }
      if (s.phase !== "road") {
        yield { index, result: { fallen: s.wave } };
        return;
      }
    }
    yield { index, result: { dawn: s.checkpoint() } };
  }

  // Keep one full night of the Double's real commands on the main
  // thread. This also supplies the control for a changed-post trial.
  function* recording(dawn, input, remember) {
    const s = E.create({ checkpoint: dawn });
    let prepared;
    const play = open(s, settings(input), (seal) => (prepared = seal));
    const record = remember(prepared, s);
    while (s.phase === "wave") {
      if (s.tick % 16 === 0) yield { night: s.wave, name: s.map.name, tick: s.tick };
      step(s, play, record);
    }
    if (!record.first) throw Error("Missing last step");
    return record;
  }

  // Interleave trials through the first night for quick feedback, then
  // finish each branch in turn. No simulation can observe another.
  function* batch({ dawn, options, key, indices, single }) {
    if (key === "reach") {
      yield* reach(options, indices[0]);
      return;
    }
    const pending = indices.map((index) => ({ index, steps: trial(dawn, options, key, index, single) }));
    while (pending.length) {
      const active = pending[0];
      const { value, done } = active.steps.next();
      if (done) {
        pending.shift();
        yield { index: active.index, result: value };
      } else {
        if (value.first) active.passed = true;
        if (!pending.every((p) => p.passed)) pending.push(pending.shift());
        yield { index: active.index, progress: value };
      }
    }
  }
  // Save only quiet forks the player reached. Never put them in
  // a seed link or recursively embed them in the engine checkpoint.
  function remember(s, plan) {
    if (s.phase !== "road" || s.road?.offers.length !== 2) return;
    const index = ruling(s).indexOf(plan);
    if (index < 0) return;
    const dawn = s.checkpoint();
    if (dawn) return { dawn, index, night: s.wave + 1, site: plan.site.name };
  }

  // One isolated fight from the end screen. Build from the same quiet
  // dawn, with exactly the same draft and opening as the worker trial.
  // A human may take the reins at any tick without touching the old run.
  function rehearse(dawn, index, emit) {
    return practice(dawn, true, emit, (s) => open(s, change({}, s.wave + 1, "way", index)));
  }
  // A shade already has its cards, towers and walls. A knight trying
  // the fight must face the floor that killed you with that exact build.
  function revisit(build, watching, emit) {
    return practice(build, watching, emit, (s) => {
      if (s.phase !== "build" || !s.begin()) throw Error("Missing battlefield");
      return { plan: s.road.current, control: pilot(0), cmd: null };
    });
  }
  function practice(dawn, watching, emit, prepare) {
    let live = false;
    const game = E.create({
      checkpoint: dawn,
      emit: (...args) => {
        if (live && emit) emit(...args);
      },
    });
    const damage = harm(game),
      stolen = game.stats.stolen;
    const play = prepare(game);
    live = true;
    return {
      game,
      plan: play.plan,
      get watching() {
        return watching;
      },
      get result() {
        if (game.phase === "wave") return;
        return {
          hurt: Math.round(harm(game) - damage),
          loss: game.stats.stolen - stolen,
          cleared: game.phase === "road" || game.phase === "win",
          watching,
        };
      },
      step(input = {}) {
        if (game.phase !== "wave") return;
        if (watching) step(game, play);
        else game.step(input);
      },
      takeOver() {
        if (!watching || game.phase !== "wave") return false;
        watching = false;
        return true;
      },
    };
  }
  return { settings, orders, change, create, trial, batch, remember, rehearse, revisit, recording };
});
