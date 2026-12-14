/* The Ashen Double. All recordings live for one night in memory. Rebuild
   the battle through the very same checkpoint and public commands, including
   any barricades bought after the first bell. No rollback of a real run. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build(require("../engine.js"));
  else root.RoadEcho = build(root.GrimEngine);
})(globalThis, function (Engine) {
  "use strict";

  const cadence = Engine.HZ / 10;
  const limit = 4 * 60 * Engine.HZ;
  const won = (s) => s.phase === "road" || s.phase === "win";
  const damage = (s) => Object.values(s.stats.received).reduce((a, b) => a + b, 0);

  // The hunters observe tick t before its input moves the knight. Keep
  // their actual forecast when it becomes public at the order, and measure
  // the result at sighting + one second. Never ask the model a second time.
  function watch(s) {
    const eyes = [],
      pending = [];
    const ring = new Float64Array((Engine.HZ + 1) * 2);
    const slot = (t) => 2 * (t % (Engine.HZ + 1));
    let active,
      last = -1;
    function see() {
      if (s.tick === last || s.tick > limit) return;
      last = s.tick;
      const i = slot(last);
      ring[i] = s.player.x;
      ring[i + 1] = s.player.y;
      const t = last - 1;
      const view = s.hunt?.forecast;
      if (active && active.sighting !== view?.at) {
        active.until = t;
        active = null;
      }
      if (!active && view && view.at <= t && view.at + Engine.HZ > t) {
        const j = slot(view.at);
        const order = s.hunt.call;
        active = {
          t,
          sighting: view.at,
          until: last + 1,
          start: { x: ring[j], y: ring[j + 1] },
          aim: { x: view.x, y: view.y },
          order: order?.at === t ? order.name : null,
        };
        eyes.push(active);
        pending.push(active);
      }
      // A new snapshot replaces the old one. If sight breaks there
      // will be a real gap in the record, even during a standing order.
      if (active) active.until = last + 1;
      while (pending.length && pending[0].sighting + Engine.HZ <= last) {
        const sample = pending.shift();
        if (sample.sighting + Engine.HZ === last) sample.actual = { x: s.player.x, y: s.player.y };
      }
    }
    return { eyes, see };
  }

  // Sample the path ten times a second. Always keep the actual tick of
  // a hit, a saved/lost brazier, a broken cord and the end of the battle.
  function trace(s) {
    const start = { kills: s.kills, lights: s.stats.stolen, damage: damage(s) };
    const points = [];
    const journal = watch(s);
    let last = { ...s.stats, received: { ...s.stats.received }, cut: 0 };
    let result;
    function note(stop = false) {
      if (result) return;
      journal.see();
      const r = s.stats,
        end = s.phase !== "wave";
      const hit = r.hits !== last.hits;
      const change = hit || r.stolen !== last.stolen || r.saves !== last.saves || last.cut !== s.volley.cut;
      if (!end && !stop && (s.tick > limit || (s.tick % cadence !== 0 && !change))) return;
      const source = hit && Object.keys(r.received).find((k) => r.received[k] !== last.received[k]);
      const loss = source && r.received[source] - (last.received[source] || 0);
      const event = hit
        ? source + " −" + loss
        : r.stolen !== last.stolen
          ? "Fire stolen"
          : r.saves !== last.saves
            ? "Fire saved"
            : last.cut !== s.volley.cut
              ? "Cord cut"
              : "";
      // A changed formation can still be standing when the original
      // controls end. Keep one final sample even between regular marks.
      if (points.at(-1)?.t !== s.tick)
        points.push({
          t: s.tick,
          x: Math.round(s.player.x),
          y: Math.round(s.player.y),
          hp: Math.ceil(s.player.hp),
          dash: s.player.dashT > 0,
          hit,
          event,
        });
      if (change)
        last = { hits: r.hits, received: { ...r.received }, stolen: r.stolen, saves: r.saves, cut: s.volley.cut };
      if (end || stop)
        result = {
          standing: !end,
          hp: Math.ceil(s.player.hp),
          ticks: s.tick,
          kills: s.kills - start.kills,
          damage: damage(s) - start.damage,
          lost: r.stolen - start.lights,
          cut: s.volley.cut,
          cords: s.volley.cords,
          cause: won(s) ? "" : r.cause,
          won: won(s),
          points,
          eyes: journal.eyes,
        };
    }
    note();
    return {
      note,
      get result() {
        return result;
      },
    };
  }

  function remember(saved, original, test = false) {
    if (!saved || !original.road || original.phase !== "wave" || original.tick)
      throw Error("Start recording at the first bell");
    const log = trace(original);
    const night = original.wave;
    const changes = new Map(),
      walls = new Map();
    let previous, last;

    // Input is piecewise constant. Copy coordinates, never retain a
    // controller's mutable command, pointer event or aim target.
    function step(input = {}) {
      if (original.phase !== "wave") return;
      const { tick } = original;
      if (tick < limit) {
        const { x = 0, y = 0, dash = false, knell = false, aim = null } = input;
        if (
          !last ||
          x !== last.x ||
          y !== last.y ||
          dash !== last.dash ||
          knell !== last.knell ||
          aim?.x !== last.aim?.x ||
          aim?.y !== last.aim?.y
        ) {
          last = { x, y, dash, knell, aim: aim && { x: aim.x, y: aim.y } };
          changes.set(tick, last);
        }
      }
      original.step(input);
      log.note();
    }

    function raise(c, r) {
      if (original.phase !== "wave" || !original.raise(c, r)) return false;
      if (original.tick < limit) {
        if (!walls.has(original.tick)) walls.set(original.tick, []);
        walls.get(original.tick).push([c, r]);
      }
      return true;
    }

    function scene() {
      const game = Engine.create({ checkpoint: saved });
      if (game.phase !== "build" || game.seed !== original.seed || game.wave + 1 !== night)
        throw Error("Could not restore that night");
      return game;
    }

    // Start from the exact recorded build. Allow one legal change. A
    // second recorder keeps only commands that really happened, so its
    // seeks verify against the new fight without weakening the original.
    function changePost(index, x, y) {
      if (test || !log.result || log.result.ticks > limit || !Number.isInteger(index))
        throw Error("No complete input record");
      const setup = scene();
      const t = setup.towers[index];
      if (!t || (t.x === x && t.y === y) || !Number.isFinite(x) || !Number.isFinite(y))
        throw Error("Choose a different post");
      const start = { x: t.x, y: t.y };
      if (!setup.place(t, x, y)) throw Error("Illegal post");
      const seal = setup.checkpoint();
      const game = Engine.create({ checkpoint: seal });
      if (!game.begin()) throw Error("Could not begin that night");
      const other = remember(seal, game, true);
      const until = log.result.ticks;
      let cmd;
      let missed = 0;
      return {
        index,
        start,
        until,
        get missed() {
          return missed;
        },
        get tick() {
          return game.tick;
        },
        get recording() {
          return other.first ? other : null;
        },
        advance(steps) {
          if (!Number.isInteger(steps) || steps < 1) throw Error("Expected a positive tick count");
          for (let i = 0; i < steps && !other.first; i++) {
            // The new tower might occupy a tile that held a later
            // barricade. Attempt it at the same tick. Never move it,
            // refund it, or pay for it out of a different game.
            for (const pair of walls.get(game.tick) || []) if (!other.raise(...pair)) missed++;
            cmd = changes.get(game.tick) || cmd;
            other.step(cmd);
            if (game.tick >= until && game.phase === "wave") other.finish();
          }
          return !!other.first;
        },
      };
    }

    function tryAgain(control, emit, tick = 0) {
      if (
        !Number.isInteger(tick) ||
        tick < 0 ||
        tick > limit ||
        (tick > 0 &&
          (!log.result || tick > log.result.ticks || (tick === log.result.ticks && !log.result.standing)))
      )
        throw Error("That moment has passed");
      let live = false;
      // Never replay the opening banner or intermediate sounds while
      // seeking. The browser switches the foreground run after the seek.
      const game = Engine.create({
        checkpoint: saved,
        emit:
          emit &&
          ((...args) => {
            if (live) emit(...args);
          }),
      });
      if (game.seed !== original.seed || game.wave + 1 !== night || !game.begin())
        throw Error("Could not restore that night");
      const run = trace(game);
      let ai = control,
        cmd,
        handoff = null;
      let sample = 0;
      live = !tick;
      return {
        game,
        get watching() {
          return !!ai;
        },
        get ready() {
          return live;
        },
        // Bounded work per call so the browser can paint and cancel
        // between batches, even on a long boss night on a small phone.
        seek(steps) {
          for (let i = 0; i < steps && !live; i++) {
            if (walls.has(game.tick))
              for (const pair of walls.get(game.tick)) {
                if (!game.raise(...pair)) throw Error("The barricade moved");
              }
            cmd = changes.get(game.tick) || cmd;
            game.step(cmd);
            run.note();
            const mark = log.result.points[sample + 1];
            if (mark && mark.t === game.tick) {
              if (
                mark.x !== Math.round(game.player.x) ||
                mark.y !== Math.round(game.player.y) ||
                mark.hp !== Math.ceil(game.player.hp)
              )
                throw Error("The footsteps diverged");
              sample++;
            }
            if (game.phase !== "wave") throw Error("The night ended early");
            if (game.tick === tick) {
              live = true;
              cmd = null;
            }
          }
          return live;
        },
        takeOver() {
          if (!ai || !live || game.phase !== "wave") return false;
          ai = null;
          handoff = game.tick;
          return true;
        },
        step(input = {}) {
          if (!live || game.phase !== "wave") return;
          if (ai) {
            if (!cmd || game.tick % ai.interval === 0) cmd = ai.steer(game);
            game.step(cmd);
            cmd.dash = cmd.knell = false;
          } else game.step(input);
          run.note();
          if (run.result)
            previous = {
              ...run.result,
              pilot: ai ? "knight" : handoff != null ? "both" : "self",
              handoff,
              from: tick,
            };
        },
      };
    }
    return {
      step,
      raise,
      scene,
      opening: saved,
      get first() {
        return log.result;
      },
      get previous() {
        return previous;
      },
      get rewind() {
        return Math.min(limit, Math.max(0, (log.result?.ticks || 1) - (log.result?.standing ? 0 : 1)));
      },
      night,
      get movable() {
        return !test && !!log.result && log.result.ticks <= limit;
      },
      ...(test ? { finish: () => log.note(true) } : { changePost }),
      tryAgain,
    };
  }
  return { remember, cadence };
});
