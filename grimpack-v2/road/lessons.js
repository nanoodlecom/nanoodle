/* Two perches on the same opening floor. Then four short moments from
   the Ashen Double's road. Each try owns an ordinary engine. Nothing
   here can spend from the player's hand, score a run or replace a save. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(
      require("../engine.js"),
      require("../cards.js"),
      require("../procession.js"),
      require("./witness.js"),
      require("../ritual.js"),
    );
  else
    root.RoadLessons = build(
      root.GrimEngine,
      root.GrimCards,
      root.Procession,
      root.RoadWitness,
      root.GrimRitual,
    );
})(globalThis, function (Engine, Cards, March, Witness, Ritual) {
  "use strict";
  const route = { seed: 100, mode: "vigil", way: "3", posts: "31" };
  const lessons = [
    { name: "Guard a fire", hint: "Choose a perch", icon: "tower" },
    {
      name: "Slip the Grasp",
      button: "stick",
      hint: "Move out of the red lane",
      icon: "arrow",
      night: 1,
      tick: 240,
      prompt: "Hold D or → to leave the red lane",
      touch: "Drag right, out of the red lane",
      won: "You escaped the hand. Its aim locks when the red lane appears. Lead the dead into it.",
      missed:
        "The hand reaches along the red lane. Hold D or →, or drag right until you’re clear. The knight fires on the move.",
    },
    {
      name: "Ring the Knell",
      button: "knell",
      hint: "Cut the hand with a bell",
      icon: "bell",
      night: 1,
      tick: 240,
      prompt: "Press E to break the hand",
      touch: "Tap Knell to break the hand",
      won: "One toll broke the hand and pushed the dead away. Three more blows answered it. Collect coals to ring again.",
      missed: "Ring while the red lane is close. The first stroke of the Knell clears a circle around you.",
    },
    {
      name: "Free the tower",
      button: "stick",
      hint: "Cross the red cord",
      icon: "wall",
      night: 2,
      tick: 405,
      prompt: "Hold W or ↑ to cut the red cord",
      touch: "Drag up through the red cord",
      won: "The cord is broken. The tower readies its next shot as soon as you touch the thread.",
      missed: "Move up until you touch the red thread. Reaching the tower itself breaks the spell too.",
    },
    {
      name: "Time a counter",
      button: "dash",
      hint: "Dash on the blue rim",
      icon: "dash",
      night: 2,
      tick: 640,
      prompt: "Blue rim · Press Space to dash",
      touch: "Blue rim · Tap Dash",
      won: "You cut the hand with a dash. A counter gives back half a second of dash time and charges your bell.",
      missed: "Use Dash as soon as the edge turns blue. You can cross the lane or dash along it.",
    },
  ];
  function board() {
    const game = Engine.create({ seed: 31, difficulty: "vigil", campaign: true });
    const cards = game.openPack();
    if (!game.takeCard(cards.findIndex((c) => c.id === "spire"))) throw Error("Missing lesson card");
    const tower = game.hand[0];
    const posts = [
      [740, 340],
      [420, 140],
    ].map(([x, y], index) => {
      const t = { ...tower, x, y };
      const stats = Cards.towerLive(game, t);
      const { lanes, thief } = March.survey(game, t, stats);
      if (!stats.high || game.towerError(tower, x, y)) throw Error("Missing lesson perch");
      return { x, y, name: index ? "B" : "A", range: stats.range, lanes: lanes.length, thief };
    });
    function start(index) {
      const { x, y } = posts[index];
      if (!game.place(tower, x, y)) throw Error("Illegal lesson post");
      const opening = game.checkpoint();
      if (!opening || !game.begin()) throw Error("Lesson cannot begin");
      return opening;
    }
    return { game, posts, start };
  }
  function result(s) {
    const lit = s.lights.filter(Boolean).length;
    return { hp: Math.max(0, Math.ceil(s.player.hp)), lit, safe: s.protected, cleared: s.phase === "road" };
  }

  // Stop at a real decision tick. No warm-up cues reach the speaker or
  // canvas. Each step after this point comes from the person playing.
  function* prepare(index, emit) {
    const spec = lessons[index];
    if (!spec?.tick) throw Error("Unknown lesson");
    let live = false;
    const movie = Witness.create(route, (...args) => {
      if (live) emit?.(...args);
    });
    const s = movie.game;
    while (s.wave < spec.night || s.tick < spec.tick) {
      if (s.phase === "road") {
        if (!movie.next()) throw Error("Missing crossing");
      } else if (s.phase === "wave") movie.step();
      else throw Error("The Double fell before the lesson");
      if (s.tick % 16 === 0) yield { night: s.wave, tick: s.tick };
    }
    const hand = s.hands[0];
    const before = {
      ring: s.stats.knells,
      cut: s.volley.cut,
      sever: s.stats.severs,
      counter: s.stats.counters,
    };
    if (index === 3 ? !s.cords.length : !hand) throw Error("Missing lesson threat");
    let success = false,
      finish = 0,
      finished = false;
    live = true;
    function step(input) {
      if (finished) return;
      s.step(input);
      if (!finish) {
        let settled;
        if (index === 3) {
          success = s.volley.cut > before.cut;
          settled = success || s.tick >= spec.tick + 165;
        } else {
          // A toll or a counter is a real escape. Count it in the free
          // dodge exercise, but ask for the specific skill on later tries.
          const cut = s.stats.severs > before.sever;
          const clear = Ritual.distanceToReach(hand, s.player) >= hand.width + s.player.r * 0.45;
          const toll = cut && s.stats.knells > before.ring;
          const counter = cut && s.stats.counters > before.counter;
          settled = !s.hands.includes(hand);
          success = settled && (index === 1 ? clear || cut : index === 2 ? toll : counter);
        }
        if (settled) finish = s.tick + (index === 2 && success ? 110 : 36);
      }
      finished = s.phase !== "wave" || (!!finish && s.tick >= finish);
    }
    return {
      game: s,
      step,
      watching: false,
      takeOver: () => false,
      lesson: spec,
      get finished() {
        return finished;
      },
      get won() {
        return finished && success;
      },
    };
  }
  return { lessons, board, prepare, result };
});
