/* Choir of Teeth. The conductor asks for one eighth-note at a time.
   Positions in the score are semitones above each instrument's recorded
   note, mostly D. Lengths and delays are seconds. No random rolls. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build(require("./balance.js"));
  else root.GrimScore = build(root.GRIM);
})(globalThis, function (G) {
  "use strict";
  const STEP = G.BEAT / (2 * 60);
  const clamp = n => Math.min(1, Math.max(0, n));
  const cycle = (a, i) => a[i % a.length];

  // The first half of the phrase asks a question in D Phrygian. At the
  // turn the bass slips a semitone under it. The two bosses answer it in
  // different meters over the same unbroken two-beat pulse.
  const procession = [
    [0, 0, 1, 0, -4, -2, 1, -5],     // The Wake
    [0, 1, 0, -2, -5, -4, 1, 0],
    [0, 0, -2, -4, 0, -5, -4, -5],
    [0, -2, -4, 1, 0, 3, 1, -1],
    [0, -5, -4, -5, 0, 1, -4, -5],   // The Abbot
    [0, 0, -4, -5, 3, 1, -2, -4],
    [-5, -4, 0, 1, 0, 1, -4, -5],
    [0, 3, 1, 0, -2, 1, -4, -5],
    [0, -2, -4, -5, 0, 1, -1, -5],
    [0, 1, 0, -5, -4, 1, -1, 0],     // Mother of Bells
  ];
  // Bass, middle string and an open fifth. Some fifths pull downwards
  // rather than jumping to the top of the recorded instrument.
  const chords = {
    "-5": [-5, 0, 2], "-4": [-4, 0, 3], "-2": [-2, 1, 5],
    "-1": [-1, 2, 5], 0: [0, 3, 7], 1: [1, 5, 8], 3: [3, 7, 10],
  };
  const ostinato = [
    [0, -1, 0, 2, -1, 0, 1, -1],
    [0, 1, -1, 0, -1, 2, 1, 0],
    [0, 0, -1, 2, 0, -1, 2, 1],
    [0, -1, 2, -1, 1, 0, -1, -1],
  ];
  const laments = [
    [7, 8, 7, 1, 0, 1, -2, -5],
    [0, 1, 0, -5, -4, -2, 1, 0],
    [3, 1, 0, -2, -4, 0, 1, -1],
    [7, 3, 1, 0, 7, 8, 5, 1],
  ];
  const response = [
    [0, 2, 1, 0], [2, 1, 0, 0], [1, 0, 2, 1], [0, 2, 0, 1],
  ];
  const pans = [-.36, .38, -.16, .29, -.42, .17, .35, -.31];
  function rest(index, play) {
    // At the altar, play in half time. Space between the harp and high
    // glass leaves room for the foil tear and the three card reveals.
    const bar = Math.floor(index / 16), pos = index % 16, part = bar % 8;
    const root = cycle([0, 1, 0, -5, -4, 0, 1, -1], bar);
    const melody = cycle(laments, Math.floor(bar / 4));
    if (!pos) {
      play("pedal", root, .34, 4.33, -.22);
      play("choir", part % 2 ? root : 0, .18, 4.1, .42);
      if (!(part % 4)) play("bell", -12, .19, 3.9, -.3);
      if (part === 3 || part === 7) play("glass", root, .095, 3.72, .3);
    }
    if ((pos === 2 || pos === 10) && part !== 7) {
      const pitch = melody[(part % 4) * 2 + (pos === 10 ? 1 : 0)];
      play("harp", pitch, pos === 2 ? .32 : .21, 2.3, pans[part]);
    }
    if (pos === 7 && part % 2 === 1) play("pizz", root, .23, .7, -.3);
    if (pos === 12 && part === 5) play("scrape", -6, .09, 2.7, -.4);
    if (pos === 15 && part % 4 === 2) play("psaltery", root, .09, 1.5, .45);
  }

  // The road answers each skipped company with another distant bell.
  // Above the bridge the upper voice turns back over the same bass.
  function road(index, high, tolls, play) {
    const bar = Math.floor(index / 16), i = index % 16;
    const root = cycle([0, 0, -5, -4, -2, 1, 0, -1], bar);
    const answer = cycle(high ? [7, 8, 5, 7, 0, 1, -4, 0] : [0, -5, -4, 0, -2, 3, 1, 0], bar);
    if (!i) {
      play("pedal", root - (high ? 0 : 5), .29, 4.36, -.23);
      play(bar % 4 ? "choir" : "shiver", root, .153, 4.35, .32);
      if (!(bar%4)) play("bell", high ? -7 : -12, .14, 4.67, -.45);
    }
    if (i===2 && bar%4!==3) play(high ? "glass" : "psaltery", answer, .18, 2.7, -.48);
    if (i===9 && bar%2===1) play(high ? "soprano" : "cello", answer - 5, .122, 3.5, .27);
    if (i===11 && bar%2===0) play("harp", answer+7, .137, 2.24, .35);
    if (i>=4 && !(i%3) && i/3 - 2 < tolls && bar%2===1)
      play("bell", cycle([-12,-7,-5,-11],i/3-2), .113, 2.28, i%2 ? .58 : -.59);
  }
  function night(index, state, play) {
    const wave = state.wave, bar = Math.floor(index / 8), i = index % 8;
    const abbot = state.boss === "abbot", mother = state.boss === "vesper";
    const boss = abbot || mother, rage = state.enraged;
    const danger = clamp(state.pressure);
    const heat = clamp(.12 + .39 * (wave - 1) / 9 + danger * .82 + (boss ? .19 : 0));
    const cycleNo = Math.floor(bar / 8);
    const phrase = cycle(procession, wave - 1);
    const pivot = boss ? (mother ? 3 : 5) : 0;
    const root = cycle(phrase, bar + pivot + 2 * cycleNo), chord = chords[root];
    const answer = cycle(response, cycleNo + wave);
    const arch = cycle(laments, wave + cycleNo + pivot);
    const hush = bar % 8 === 7 && !boss && !rage && danger < .65;
    const melody = arch[bar % 8];
    const push = bar % 4 === 3;
    const rising = G.waveSpec(wave).entry === (bar+1)*2;
    const crowd = state.grasp || state.bells;
    const weight = crowd ? .76 : 1;
    const call = (key, pitch, gain, length, pan = 0, delay = 0) =>
      play(key, pitch, gain * weight, length, pan, delay);

    if (!i) {
      if (bar % 2 === 0) {
        call(abbot || mother ? "organ" : "pedal", 0, boss ? .30 : .29, 4.4, -.09);
        if (bar % 4 === 0 || boss || wave === 2 || wave === 7) {
          call(mother ? "soprano" : "choir", melody, mother ? .26 : .17, 3.6, .35);
        }
      }
      call(bar % 4 === 3 ? "tremolo" : "cello", root, .22 + .08 * heat, 2.19, -.27);
      if (!hush && (bar % 4 < 2 || boss || danger > .37)) {
        call(heat > .55 || wave === 3 || wave === 8 ? "shiver" : "strings", melody, .105 + .077 * heat, 2.12, .34);
      }
      if (boss || (bar % 4 === 0 && (wave > 3 || cycleNo))) {
        call("brass", root, boss ? .345 : .24, abbot || rage ? 1.65 : 1.18, -.16);
      }
      if (bar % 8 === 0 || (boss && bar % 4 === 0)) call("gong", 0, .14 + (.046 * heat), 3.24, .28);
      if (rising || (rage && push)) call("rise", 0, .24, 2.01, .24);
      if (hush) call("scrape", 2, .12, 2.08, .42);
    }

    // Each road has an acoustic landmark beneath the common battle pulse.
    if (state.region && !boss && !crowd && !hush) {
      if (state.region === "ice" && i === 5) call("glass", melody + 5, .13, 2.11, -.52);
      if (state.region === "fen" && i === 2 && !(bar%2)) call("choir", root - 7, .17, 3.1, -.38);
      if (["rust","kiln"].includes(state.region) && (i === 1 || i === 6)) call("steel", i === 1 ? -7 : -4, .141, .55, .33);
      if (state.region === "wood" && (i === 1 || i === 5)) call("pizz", chord[i===1 ? 0 : 2], .23, .42, .37);
      if (state.region === "spire" && i === 5) call("soprano", melody, .141, 2.41, .49);
      if (state.region === "tomb" && i === 3) call("scrape", -3, .106, 1.1, -.44);
    }
    // An answering bow, a semitone above the bass, can slip in before
    // the impact. Leave the Knell, the Grasp and Vesper’s warnings clear.
    if (i === 3 && !crowd && !rising && state.swell > .12) {
      call("shiver", root + 1, .075 + .16 * state.swell, 1.43, pans[bar % 8]);
      if (state.swell > .62 && !boss) call("choir", root - 7, .128, 1.8, -.39, .046);
    }
    // Change the phrasing under attack. A half-empty bar makes the next
    // downbeat heavier. The extra sixteenths only enter under pressure.
    const bow = cycle(ostinato, bar + wave - 1 + cycleNo)[i];
    if (bow !== -1 && (!hush || i < 3)) {
      const low = bow === 0;
      const voice = low ? ((i + bar) % 2 ? "low" : "low2") :
        ((i + cycleNo) % 2 ? "mid" : "mid2");
      call(voice, chord[bow], low ? .37 + .16 * heat : .215 + .1 * heat, low ? .39 : .27, low ? -.16 : .24);
    } else if (!hush && (rage || heat > .56)) {
      call("high", chord[answer[i % 4]], .19 + .055 * heat, .23, .27);
    }
    if (heat > .7 && (i === 2 || i === 5 || (i === 7 && push))) {
      call("mid2", root, .17, .19, -.14, STEP / 2);
    }
    // The glass answers the distant tolls. Leave gaps for the knight.
    if ((i === 2 || (i === 6 && bar % 2 === 0)) && !crowd && !boss) {
      const pitch = i === 2 ? melody : arch[(bar + 1) % 8];
      call(wave % 3 === 0 ? "psaltery" : "harp", pitch, .22 - .07 * danger, 1.53, pans[bar % 8]);
    }
    if (i === 4 && (bar % 4 === 1 || boss)) call("horn", chord[2] - 7, boss ? .19 : .115, 1.25, -.38);
    if ((i === 3 || i === 7) && abbot) call("brass", root, .218, .41, .22);
    if (i === 6 && mother && !crowd) call("glass", melody, .115, 2.3, -.4);
    if (i === 4 && push && !hush) call("roll", 0, .117, 1.03, -.32);

    // 3 + 3 + 2, with the Abbot dragging the second pulse into half time.
    if (!i) {
      call("drum", 0, .58 + heat * .15, 1.53);
      if (bar % 4 === 0 && bar > 0) call("wash", -3, .107, 2.13, -.26);
    }
    if ((!hush && i === (abbot ? 4 : 3)) || (i === 6 && !rising && !hush)) {
      call(i === 6 ? "timp" : "frame", i === 6 ? root : 0, .28 + heat * .19, .77, i === 6 ? -.15 : .14);
    }
    if (hush) return;
    if ((i === 2 || i === 6) && (wave > 2 || heat > .48)) call("snare", -2, .17 + heat * .169, .71, -.22);
    if (i === 4 && wave > 1 && !abbot) call("mute", 2, .24, .32, .17);
    if (i === 5 || (i === 1 && bar % 2) || (i === 7 && heat > .35)) {
      call((wave + bar) % 3 ? "hand" : "side", -2, .17 + heat * .09, .21, pans[i]);
    }
    if (push && i === 7) {
      call("mute", -2, .25, .21, .21);
      if (heat > .42) call("mute", 1, .31, .19, .13, STEP / 2);
    }
    if (rage && i === 4) call("drum", -2, .43, 1.12);
  }

  return { STEP, rest, night, road };
});
