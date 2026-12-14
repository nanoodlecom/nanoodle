/* Sample player, conductor and sound design. There is one audio clock.
   Combat never reads it. See docs/SOUND.md for the score and mix. */
window.GrimAudio = function (settings, options) {
  "use strict";
  const { STEP, rest, night } = GrimScore;
  const Audio = window.AudioContext || window.webkitAudioContext;
  const clip = new Map(), active = new Set(), recent = new Map();
  const scheduled = new Map();
  const ratio = pitch => 2 ** (pitch / 12);
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const between = (lo, hi) => lo + (hi - lo) * Math.random();
  const banks = window.GrimSounds ||= [];
  // Standalone recordings use their path as a key, separate from the
  // named samples in the packed orchestra and foley banks.
  const drownedBell = options?.ashglass && "assets/ashglass/toll.mp3";
  const study = () => options?.ashglass && options.impact && !settings.subdued && !settings.reduced;
  let deferred = !!options?.deferSamples;
  let ctx, master, score, detail, hook, audition, off = true, loading = false, unavailable = !Audio;
  let mode = "", origin = 0, cursor = 0, ashStep = 0, killStep = 0, bowStep = 0;
  let lastTime = -1, threat = 0, crowd = 0;
  const muted = () => settings.muted || document.hidden || !(settings.music || settings.effects);

  // Script tags work in a copy opened from disk as well as on Pages.
  // Keep the title and controls interactive while the instruments arrive.
  function load() {
    if (deferred || loading || muted() || unavailable) return;
    loading = true;
    for (const id of ["foley", "orchestra"]) {
      const add = retry => {
        const tag = document.createElement("script");
        tag.async = true;
        tag.fetchPriority = id === "foley" ? "high" : "low";
        tag.src = "assets/choir/" + id + ".js?v=1" + (retry ? "&retry=1" : "");
        tag.onload = decode;
        if (!retry) tag.onerror = () => {
          if (navigator.onLine === false) window.addEventListener("online", () => add(true), { once: true });
          else setTimeout(() => add(true), 1600);
        };
        document.head.appendChild(tag);
      };
      add(false);
    }
  }

  function decode() {
    if (!ctx) return;
    while (banks.length) {
      const [, table, data] = banks.shift();
      // Avoid constructing an intermediate array of a million strings.
      let bytes;
      if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(data);
      else {
        const raw = atob(data);
        bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      }
      ctx.decodeAudioData(bytes.buffer).then(buffer => {
        const pcm = buffer.getChannelData(0), hz = buffer.sampleRate;
        let peak = 0;
        for (let i = 1; i < hz * .16; i++) if (Math.abs(pcm[i]) > Math.abs(pcm[peak])) peak = i;
        const trim = peak / hz - .06;
        for (const [key, [start, length]] of Object.entries(table)) {
          clip.set(key, { buffer, start: start + trim, length });
        }
      }).catch(() => {}); // The synthesized pulse and visual tells still work.
    }
  }

  function bus(to, gain = 1) {
    const g = ctx.createGain();
    g.gain.value = gain; g.connect(to);
    return g;
  }
  function room() {
    // A short cathedral response with scattered early reflections. Share
    // one convolver across all instruments. It also softens stolen tails.
    if (!ctx.createConvolver) return;
    const verb = ctx.createConvolver(), hz = ctx.sampleRate;
    const impulse = ctx.createBuffer(2, Math.floor(hz * 1.8), hz);
    for (let j = 0; j < 2; j++) {
      const a = impulse.getChannelData(j);
      let x = 0;
      for (let i = Math.round(.032 * hz); i < a.length; i++) {
        x = x * .54 + between(-1, 1) * .46;
        a[i] = x * Math.exp(-i / (hz * .34));
      }
      for (const offset of [.023, .049, .071, .107]) a[Math.round((offset + .008 * j) * hz)] = 3.1;
    }
    const dark = ctx.createBiquadFilter();
    dark.type = "lowpass"; dark.frequency.value = 4800;
    score.connect(bus(dark, .33));
    detail.connect(bus(dark, .22));
    dark.connect(verb); verb.buffer = impulse; verb.connect(master);
  }

  function open() {
    if (unavailable || muted()) return;
    load();
    if (!ctx) {
      try {
        ctx = new Audio({ latencyHint: "interactive" });
        const limit = ctx.createDynamicsCompressor();
        limit.threshold.value = -9; limit.ratio.value = 9; limit.knee.value = 6;
        limit.attack.value = .002; limit.release.value = .17;
        limit.connect(ctx.destination);
        master = bus(limit, .9);
        audition = bus(limit, 0);
        score = bus(master, 0); detail = bus(master, 0); hook = bus(score);
        room();
        fallback();
        decode();
        // This tail shares the normal effects bus, mute switch and voice budget.
        if (drownedBell && location.protocol !== "file:") {
          fetch(drownedBell).then(r => r.arrayBuffer())
            .then(bytes => ctx.decodeAudioData(bytes))
            .then(buffer => clip.set(drownedBell, { buffer, start: 0, length: buffer.duration }))
            .catch(() => {}); // The regular Knell covers a slow or offline load.
        }
        volume();
      } catch {
        unavailable = true;
        return;
      }
    }
    if (ctx.state !== "running") ctx.resume().catch(() => {});
  }
  for (const event of ["pointerdown", "keydown", "touchend", "click"]) {
    // Only resume an interrupted device here. Initializing the entire room
    // between pointerdown and touchstart can cause a browser to drop the tap.
    document.addEventListener(event, () => {
      if (ctx && ctx.state !== "running") open();
    }, { capture: true, passive: true });
  }

  // These short, quiet stand-ins keep essential feedback immediate even
  // when the first pack is opened on a slow connection.
  function fallback() {
    for (const [key, f, secs, noise] of [
      ["drum", 62, .55, .2], ["low", 73.42, .52, .11], ["harp", 293.66, 1.3, .025],
      ["bell", 293.66, 1.4, .02], ["choir", 293.66, 1.65, 0],
      ["bolt", 157, .14, .77], ["dash", 91, .28, .96],
      ["punch", 53, .3, .6], ["flip", 220, .09, .78], ["set", 126, .19, .13],
    ]) {
      const hz = Math.min(ctx.sampleRate, 16000);
      const buffer = ctx.createBuffer(1, Math.round(secs * hz), hz);
      const a = buffer.getChannelData(0);
      for (let i = 0; i < a.length; i++) {
        const t = i / hz, b = 2 * Math.PI * t * f;
        // Keep each instrument distinct while the recordings are loading.
        if (key === "choir") {
          const notes = Math.sin(.995 * b) + Math.sin(1.004 * b) + .55 * Math.sin(3 * b);
          a[i] = .12 * notes * Math.min(1, 12 * t) * Math.exp(-t * 2.7);
          continue;
        }
        const tone = key === "bell"
          ? Math.sin(b) + .36 * Math.sin(2.76 * b) + .17 * Math.sin(5.43 * b)
          : Math.sin(b) + .35 * Math.sin(2.002 * b) + .17 * Math.sin(4.06 * b);
        a[i] = (.29 * tone * (1 - noise) + noise * between(-.49, .49)) *
          Math.min(1, 200 * t) * Math.exp(-t * 6.5 / secs);
      }
      clip.set(key, { buffer, start: 0, length: secs });
    }
  }
  function fade(param, to, length) {
    const t = ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setTargetAtTime(to, t, length);
  }
  function volume(quiet = off || muted()) {
    if (!ctx || unavailable) return;
    // Gate the room return as well as the dry channels on pause or mute.
    fade(master.gain, quiet ? 0 : .9, .007);
    fade(score.gain, settings.music * 1.19, .02);
    fade(detail.gain, settings.effects * .84, .012);
  }
  function stop(v, seconds) {
    const t = ctx.currentTime;
    // Never extend a fading voice into the next sample in the bank.
    const end = Math.min(v.end, t + seconds);
    v.level.gain.cancelScheduledValues(t);
    v.level.gain.setTargetAtTime(0, t, Math.max(.001, (end - t) / 4));
    v.source.stop(end);
    active.delete(v);
    if (v.key) scheduled.delete(v.key);
  }
  function release(all, tail) {
    for (const v of active) if (all || !v.priority) stop(v, all || v.at > ctx.currentTime ? .025 : tail);
  }
  function duck(depth, duration, hold = .058) {
    const param = hook.gain, t = ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setTargetAtTime(depth, t, .012);
    param.setTargetAtTime(1, t + hold, duration / 3);
  }

  // Priority 0 is score, 1 is ambient action, 2 is player feedback, 3 is
  // a vital warning or turning point. Never queue up dropped impacts.
  function play(key, at, pitch, amp, pan, length, priority, output) {
    const sample = clip.get(key);
    if (!sample || amp <= 0 || (priority ? !settings.effects : !settings.music)) return;
    // Incidental hits recede. The warning and feedback buses keep their headroom.
    if (priority === 1 && study()) amp *= .71;
    const limit = priority === 1 ? 32 : priority === 0 ? 39 : priority === 2 ? 44 : 46;
    if (active.size >= limit) {
      // A bell scheduled a second ahead must not silence a warning that
      // is still playing now. Steal incidental sounds before the score.
      const voices = Array.from(active);
      const victim = voices.find(v => v.priority === 1) ||
        voices.find(v => v.end < ctx.currentTime + .056) ||
        (priority > 1 && voices.find(v => v.priority < priority));
      if (victim) stop(victim, .022);
      else return;
    }
    const source = ctx.createBufferSource(), speed = ratio(pitch);
    const dur = Math.min(sample.length / speed, length || 10);
    at = Math.max(ctx.currentTime, at);
    const end = at + dur;
    const out = output || (priority ? detail : hook);
    const panner = pan && ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (panner) { panner.pan.value = clamp(pan, -1, 1); panner.connect(out); }
    const level = bus(panner || out, priority === 1 ? amp * (1 - .43 * crowd) : amp);
    amp = level.gain.value;
    const fadeTime = Math.min(priority ? .09 : .19, dur * .31);
    level.gain.setValueAtTime(amp, end - fadeTime);
    level.gain.linearRampToValueAtTime(0, end);
    source.buffer = sample.buffer; source.playbackRate.value = speed;
    source.connect(level);
    const v = { source, level, priority, end, at };
    source.onended = () => {
      active.delete(v);
      source.disconnect(); level.disconnect();
      if (panner) panner.disconnect();
    };
    active.add(v);
    source.start(at, sample.start);
    source.stop(end);
    return v;
  }

  // Known strikes belong on the audio timeline alongside the instruments.
  // Only the bell note is predictable. Whether it hits someone, and what
  // it hits, are resolved by the simulation when that beat actually arrives.
  const echoPitch = n => study() ? [0, 0, -1, -7][n] : [0, 7, 8, 0][n];
  const aislePitch = b => b.y < 100 ? 0 : b.x > 850 ? 1 : b.y > 540 ? -2 : -5;
  const position = x => clamp(((x ?? 480) - 480) * .00137, -.72, .72);
  function struck(key) {
    const v = scheduled.get(key);
    if (!v) return false;
    scheduled.delete(key);
    if (v.at <= ctx.currentTime + .04) return true;
    // A stalled device can leave an attack in the future after the hit
    // has already happened. Replace it now, and don't play a second copy.
    stop(v, .006);
    return false;
  }
  function scheduleBells(run) {
    function bell(key, tick, pitch, gain, pan, length) {
      const at = origin + tick / GrimEngine.HZ;
      const old = scheduled.get(key + tick);
      if (old) {
        // Ordinary frame jitter leaves the whole phrase intact. After a
        // clock discontinuity move only notes which haven't sounded yet.
        if (old.at <= ctx.currentTime + .02 || Math.abs(old.at - at) <= .068) return;
        stop(old, .006);
      }
      const v = play("bell", at, pitch, gain, pan, length, 3);
      if (v) { v.key = key + tick; scheduled.set(v.key, v); }
    }
    // Commit a whole phrase to one clock. Web Audio can then carry the
    // rhythm across a dropped video frame. On resume only future strokes
    // remain in the simulation, so no missed note is replayed.
    const k = run.knell;
    for (let i = 0; i < k.left; i++) {
      const n = GRIM.KNELL.echoes - k.left + i + 1;
      bell("answer", k.next + i * GRIM.BEAT, echoPitch(n), run.enemies.length ? .345 : .164,
        position((run.aim || run.player).x), 1.3);
    }
    for (const b of run.blasts) if (b.kind === "chorus") {
      bell("aisle", b.due, aislePitch(b), .39, position(b.x), 1.9);
    }
  }
  function cancelBells() {
    for (const v of scheduled.values()) if (v.at > ctx.currentTime) stop(v, .008);
    scheduled.clear();
  }

  function sync(run, paused, onRoad = false, clearing = false) {
    load();
    const next = !run ? "" : clearing ? "dawn" : onRoad || run.phase === "road" ? "road" : run.phase === "wave" ? "wave" :
      run.phase === "pack" || run.phase === "build" ? "altar" : "end";
    const quiet = paused || muted() || !run;
    if (!ctx || unavailable) return;
    fade(audition.gain, 0, .007);
    volume(quiet);
    if (mode === next && quiet === off) return;
    cancelBells();
    release(quiet || (mode === "end" && next !== "end"), clearing ? .78 : .17);
    recent.clear();
    fade(hook.gain, 1, .035);
    mode = next; off = quiet; lastTime = -1;
    origin = ctx.currentTime - (mode === "wave" ? run.waveTime : 0);
    cursor = mode === "wave" ? Math.ceil(run.tick / (GRIM.BEAT / 2)) : 0;
    if (mode === "wave" && !run.tick) {
      threat = crowd = 0; killStep = ashStep = bowStep = 0;
    }
  }
  // Schedule ahead on the audio thread. Occasional frame drops do not
  // double a beat. If the game actually slowed, move the next unplayed
  // eighth to the simulation's clock. Never repay missed music as a burst.
  function tick(run, fraction = 0) {
    if (off || !ctx || !run || unavailable || mode === "end" || mode === "dawn" || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const fighting = mode === "wave";
    const elapsed = fighting ? run.waveTime + fraction : now - origin;
    const omen = fighting && run.road && run.phase === "wave" ? RoadPremonition.listen(run) : null;
    if (fighting) {
      const drift = now - elapsed - origin;
      if (lastTime < 0 || Math.abs(drift) > .068) origin += drift;
      else if (Math.abs(drift) > .013) origin += drift * .08;
      const pressure = omen ? omen.pressure : GrimRitual.pressure(run);
      crowd = clamp((run.enemies.length + run.towers.length + run.bolts.length * .63 - 5) / 17);
      threat += (pressure - threat) * (lastTime < 0 ? 1 : 1 - Math.exp(-Math.max(0, now - lastTime) * 5));
      if (settings.effects) scheduleBells(run);
    }
    lastTime = now;
    cursor = Math.max(cursor, Math.ceil((elapsed - .085) / STEP));
    while (origin + cursor * STEP <= now + .134) {
      const i = cursor++, time = Math.max(now, origin + i * STEP);
      const note = (key, pitch, amp, len, pan = 0, offset = 0) => play(key, time + offset, pitch, amp, pan, len, 0);
      if (!fighting) {
        if (settings.music) {
          if (mode === "road") GrimScore.road(i, run.wave >= 5, run.road.shadows.length, note);
          else rest(i, note);
        }
        continue;
      }
      const bells = run.boss?.volley || run.blasts.some(b => b.kind === "chorus");
      if (settings.music) night(i, {
        wave: run.wave, region: run.map?.site?.region, pressure: threat, boss: run.boss?.type, enraged: run.boss?.enraged,
        swell: !settings.subdued && omen ? omen.swell : 0,
        grasp: run.hands.length, bells: bells || run.knell.left,
      }, note);
      if (settings.effects && !(i % 2)) {
        const life = run.player.hp / run.player.maxHp;
        if (life < .38 && (life < .21 || !(i % 4))) {
          play("beat", time, life < .21 ? 1 : -2, .31 + (.38 - life) * 1.1, 0, .46, 2);
        }
        for (const hand of run.hands) {
          const remain = hand.tick - i * GRIM.BEAT / 2;
          if (remain > 0 && remain <= GRIM.BEAT * 3) {
            const pan = (hand.x / GRIM.WORLD.w - .5) * 1.44;
            play("steel", time, remain <= GRIM.BEAT ? 1 : -5, .29, pan, .41, 3);
          }
        }
      }
    }
  }

  // Play the same chord in Settings and in a pack. The audition bypasses
  // the paused score, but still goes through the limiter and effects mix.
  function revealNote(order, at, pan, output) {
    const voice = settings.instrument;
    const key = voice === "bell" || voice === "choir" ? voice : "harp";
    const pitch = [0, 3, 7, 12, 15][order] ?? 12;
    play(key, at, pitch, key === "bell" ? .22 : .36, pan, 1.45, 2, output);
    return pitch;
  }
  function previewChord() {
    if (!off || muted() || !settings.effects || !settings.packSounds) return;
    open();
    if (!ctx || unavailable) return;
    release(true);
    fade(audition.gain, .75 * settings.effects, .007);
    for (let i = 0; i < 3; i++)
      revealNote(i, ctx.currentTime + .03 + i * .186 / settings.pace, (i - 1) * .3, audition);
  }
  function cue(data) {
    if (!ctx || unavailable || off || settings.muted || !settings.effects || document.hidden) return;
    const { name, type } = data, now = ctx.currentTime;
    const pan = position(data.x);
    // Mark a groove with the tails of actions. Never postpone the action
    // itself. The cue and the sound of its impact are always immediate.
    const response = clamp(origin + (Math.ceil((now - origin + .045) / STEP)) * STEP - now, .04, STEP + .046);
    const subtle = settings.subdued ? .34 : 1;
    function hit(key, gain, pitch = 0, length, at = 0, pos = pan, rank = 2) {
      play(key, now + at, pitch, gain, pos, length, rank);
    }
    function once(seconds, group = name) {
      if (now < (recent.get(group) || 0)) return false;
      recent.set(group, now + seconds); return true;
    }
    function distant(key, gain, pitch, length, at = 0) { hit(key, gain, pitch, length, at, pan, 1); }
    function voice(key, gain, pitch = 0, at = 0) { hit(key, gain * subtle, pitch, 3.2, at, pan, 2); }
    function answer(key, gain, pitch = 0, delay = 0) { hit(key, gain, pitch, 1.76, response + delay, -pan * .65); }

    switch (name) {
      case "valley": hit("gong", .171, -6, 3.5); hit("psaltery", .211, 0, 2.4, .127); break;
      case "ascent": hit("glass", .171, -5, 3.23); voice("soprano", .169, -5, .289); break;
      case "scout":
        if (once(.09)) { hit("frame", .169, -8, .32); hit("harp", .23, pan<0 ? -5 : 1, 1.3, .041); }
        break;
      case "remembered":
        if (once(1.8)) { hit("harp", .187, -5, 1.2); voice("whisper", .174 * subtle, -4, .15); }
        break;
      case "summon": hit("bell", .38, -9, 3.7); voice("choirfall", .27, -7, .2); break;
      case "travel": hit("roll", .179, -7, .75); hit("timp", .305, 0, .78, .27); break;
      // Different onsets and rhythms keep the three orders distinct
      // even on a single speaker. The flanking pair answer across stereo.
      case "packCall":
        if (type === "Flank") {
          hit("steel", .29 * subtle, -8, .43, 0, -.76);
          hit("steel", .25 * subtle, -3, .48, .198, .76);
        } else if (type === "Rush") {
          hit("horn", .39 * subtle, -5, .59);
          hit("timp", .32 * subtle, -3, .47, .026);
        } else if (type === "Feint") {
          voice("whisper", .39, -2);
          hit("scrape", .15 * subtle, 3, .57, .08);
        }
        break;
      case "crack": hit("steel", .31, -3, .56); hit("scrape", .17, 0, .71); break;
      // Between fights
      case "seal":
        hit("flip", .26, -6);
        hit("set", .22, -3, .26, .19);
        break;
      case "crinkle": case "rip":
        if (once(.084)) hit(clip.has(name) ? name : "flip", name === "rip" ? .28 : .17, between(-1, 2));
        break;
      case "unsealPack":
        duck(.44, .85);
        hit("tear", .45, 3, .7);
        hit("drum", .46, -2, .96, .019);
        hit("dash", .24, -4, .56, .084);
        hit("gong", .13, 0, 2);
        break;
      // The flick leads the face. Together the reveals climb a D minor
      // chord, in reveal order, panned to the card that actually turns.
      case "turn": hit("flip", .34, -2 + data.order * 1.5, .42); break;
      case "face": {
        const pitch = revealNote(data.order, now + .018, pan);
        hit("set", .23, pitch - 4, .18);
        if (data.foil || data.rarity >= 1) hit("spark", .14, pitch - 7, .69);
        if (data.rarity >= 2) hit("chime", .24, 0, 1.3, .044);
        if (data.rarity >= 3) hit("bell", .26, -5, 2);
        if (data.rarity === 4) hit("choir", .25, 0, 2.1, .038);
        break;
      }
      case "flip":
        if (once(.079)) hit("flip", .3, between(-1, .5));
        break;
      case "boom": hit("drum", .47, -1); hit("gong", .1, 0); break;
      case "toll": hit("bell", .35, -5); hit("spark", .17, 0); break;
      case "take":
        if (settings.packSounds === false) break;
        hit("set", .39); hit("harp", .44, [0, 3, 7, 8, 12][data.rarity] || 0);
        if (data.rarity >= 2) hit("chime", .205, -5, 1.3, .12);
        break;
      case "place": case "upgrade":
        hit("set", .47); hit("frame", .27, -5);
        if (name === "upgrade") { hit("steel", .23, 2); hit("harp", .36, 7, 1.4, .11); }
        break;
      case "break": if (once(.15)) distant("break", .31, -4); break;

      // The knight. Slightly alternate the dry attack, with space for the
      // much deeper sound of the hit which lands a few frames later.
      case "shoot":
        if (!once(.069)) break;
        hit("bolt", (data.count > 1 ? .244 : .218) * (1 - .27 * crowd),
          [0, -1.4, .45, -.6][bowStep++ % 4], .239);
        break;
      case "impact":
        if (data.crit && once(.398, "critical")) {
          hit("weight", .379, between(-1.5, 1.1), .54);
          if (once(.86, "accent")) answer("iron", .162, -5);
        } else if (once(.097)) {
          distant("strike", type === "knight" ? .29 : .18, between(-3, 1.8), .265);
          if (type === "frost") distant("spark", .12, 3, .27);
          if (type === "return") hit("steel", .29, 2);
        }
        break;
      case "kill": {
        if (data.boss) {
          for (const [id, v] of scheduled) if (id.startsWith("aisle")) stop(v, .008);
          if (study() && type === "vesper") {
            duck(.10, .56, .65);
            hit("break", .51, -6, .56, 0, pan, 3);
            hit("low", .53, -7, 1.4, .052);
            voice("choirfall", .31, -5, .09);
            // A final small metal sound when the suspended mask lands.
            hit("iron", .39, -6, .75, 1.28);
            break;
          }
          duck(.33, .74); hit("thunder", .74, -3, 2.6, 0, 0, 3);
          voice("choirfall", .48, type === "vesper" ? 1 : -4);
          answer("peal", .42, 0); break;
        }
        if (!once(data.elite ? .064 : .167)) break;
        const pitch = [-1, 3, -4, 1, -3][killStep++ % 5];
        const big = data.elite || type === "brute" || data.crit;
        distant("break", big ? .33 : .227, pitch, .55);
        if (once(big ? .39 : .81, "lastBreath")) {
          const key = type === "wraith" ? "gasp" : (killStep % 2 ? "dispatch" : "choke");
          voice(key, big ? .255 : .184, pitch - (type === "brute" ? 4 : 1));
        }
        if (big && once(.25, "accent")) answer("low", .275, data.elite ? -5 : 0);
        break;
      }
      case "dash":
        hit("dash", .507, between(-2.7, .36), .53, 0, pan + data.dx * .2);
        hit("drum", .31, 2, .62); break;
      case "cut":
        if (once(.108)) { hit("rake", .328, data.winter ? 2 : -5); hit("strike", .26, -4); }
        break;
      case "counter":
        if (study() && data.kind === "hand") {
          duck(.15, .34, .12);
          hit("steel", .45, -4, .32); hit("frame", .49, -6, .23);
          break;
        }
        duck(.63, .22);
        hit("steel", .48, -1); hit("drum", .54, 0);
        answer("chime", .244, -5); answer("spark", .15, 0, STEP); break;
      case "ash":
        if (once(.112)) {
          const note = [0, 7, 8, 7, 3, 0, -5, 0][ashStep++ % 8];
          distant("ash", .134, note, .355);
        }
        break;
      case "ready":
        hit("bell", .245, 0, 1.4); answer("chime", .212, -5); break;
      case "knell": {
        const drowned = clip.has(drownedBell);
        if (study()) {
          duck(.12, .41, .1);
          hit("iron", .43, -2, .32, 0, pan, 3);
          hit("drum", .66, -5, .58);
          if (drowned) hit(drownedBell, .64, -2, 5.5, 0, 0, 3);
          hit("peal", drowned ? .29 : .58, -7, 2.7, .032, 0, 3);
          hit("low", .38, -4, .96, .08, -pan * .6);
          break;
        }
        duck(.39, .39);
        if (drowned) hit(drownedBell, .49 * subtle, 0, 6, 0, 0, 2);
        hit("peal", drowned ? .39 : .64, 0, 2.9, 0, 0, 3); hit("drum", .69, 0);
        hit("choir", .208, 0, 2.12, 0, -.32); break;
      }
      case "answer": {
        const pitch = echoPitch(data.n);
        if (!struck("answer" + data.tick)) hit("bell", data.empty ? .164 : .345, pitch, 1.3, 0, pan, 3);
        if (!data.empty && study()) {
          duck(.45, .22);
          hit("frame", .48, pitch, .25);
          hit("low", .39, pitch, .58, .019);
          if (data.n === 3) {
            hit("thunder", .37, -4, 1.67, .025);
            voice("whisper", .15, -5, .21);
          }
        } else if (!data.empty) {
          hit("frame", .44, -2); hit("low", .35, pitch > 4 ? pitch - 12 : 0, .55);
          if (data.n === 3) hit("thunder", .357, 1);
        }
        break;
      }

      // Warning sounds. A sharp intake ends at the attack. The Grasp has
      // its own countdown on the left or right, scored in tick() above.
      case "reach":
        if (once(.11)) {
          duck(.59, .4); voice("whisper", .275, 1);
          const secs = data.ticks / 60;
          hit("inhale", .3, 12 * Math.log2(1.5 / secs), secs, 0, pan, 3);
        }
        break;
      case "claw":
        hit("thunder", .505, -3); hit("break", .34, -3); voice("roar", .285, -3);
        break;
      case "sever":
        if (study()) {
          hit("rake", .46, -2, .33);
          hit("break", .48, -7, .4, .023);
          voice("choirfall", .19, -6, .093);
          hit("iron", .23, -6, .48, .183, data.hand?.x < 0 ? -.81 : .81);
          break;
        }
        hit("rake", .42, .82); hit("frame", .34, -4);
        voice("choirfall", .232, -3); answer("harp", .38, 7); break;
      case "warn":
        if (once(.185)) hit(data.kind === "plague" ? "gasp" : "side", .22, -4, .48);
        break;
      case "blast": case "pyre": case "slam":
        if (once(name === "pyre" ? .21 : .112, "boom")) {
          const large = data.kind === "slam" || name === "slam";
          distant("thunder", large ? .429 : name === "pyre" ? .23 : .302, large ? -3 : 2, .96);
        }
        break;
      case "bind":
        hit("rake", .22, -6); voice("whisper", .22, -4); distant("peal", .28, -5); break;
      case "hush":
        hit("mute", .26, -3); voice("gasp", .18, -4); break;
      case "unbound":
        hit("break", .32, 5); answer("harp", .28, 7); break;
      case "gate":
        if (once(1.86)) voice(data.ring ? "whisper" : "gasp", data.ring ? .17 : .116, -2.4);
        break;
      case "rise":
        if (data.boss) {
          duck(.61, .31); hit("peal", .44, -3); hit("thunder", .46, -1);
          voice(type === "abbot" ? "roar" : "shriek", .33, type === "abbot" ? -2 : -3);
        } else if ((type === "brute" || data.elite) && once(1.69)) {
          voice(type === "brute" ? "roar" : "snarl", .163, -4.5); distant("mute", .21, -3);
        }
        break;
      case "wind":
        if (once(.22)) {
          if (type === "brute") voice("snarl", .25, -2);
          else hit("gasp", .204, 3, data.delay);
        }
        break;
      case "rush":
        if (once(.142)) distant(type === "brute" ? "break" : "dash", .23, -4, .54);
        break;
      case "chant": if (once(.32)) distant("glass", .076, 1, data.delay); break;
      case "hex": if (once(.144)) distant("hex", .174, -5, .4); break;
      case "procession":
        duck(.56, .8); hit("rise", .294, 4.8, 1.5); voice("whisper", .22, 1); break;
      case "inhale":
        if (study() && type === "vesper") duck(.14, .31, data.delay);
        hit("inhale", .275, 12 * Math.log2(1.5 / data.delay), data.delay, 0, pan, 3);
        hit("glass", .111, 1, data.delay);
        break;
      case "enrage":
        duck(.45, .53); voice(type === "vesper" ? "shriek" : "roar", .36, -4);
        hit("gong", .48, -1); break;
      case "undertone":
        duck(.65, data.delay);
        hit("inhale", .27, 12 * Math.log2(1.5 / data.delay), data.delay, 0, pan, 3);
        hit("bell", .29, -12, data.delay); break;
      case "funeral":
        duck(.47, .61); hit("thunder", .45, -3); hit("peal", .42, -6, 2.7); break;
      case "shelter":
        hit("steel", .23, -9, .38); answer("chime", .15, -5); break;
      case "volley":
        if (study() && type === "vesper") {
          hit("hex", .41, -3, 1.1, 0, pan, 3);
          hit("drum", .55, -6, .57, 0, pan, 3);
          hit("peal", .42, -4, 2.4, .035); break;
        }
        hit("peal", .431, 1, 2.4); hit("hex", .34, -3); break;
      case "answeringBell":
        if (!data.echo && struck("aisle" + data.tick)) break;
        if (once(data.echo ? .165 : .078)) {
          const pitch = data.echo ? 1 : aislePitch(data);
          hit("bell", data.echo ? .21 : .39, pitch, 1.9, 0, pan, 3);
        }
        break;
      case "tower":
        if (type === "bell" && once(.49, "grave")) distant("bell", .165, -5, 1.23);
        else if (type !== "bell" && once(.21)) distant(type === "pyre" ? "mute" : "side", .162, type === "gallows" ? -7 : 1, .19);
        break;
      case "shock": case "chain":
        if (once(.213, "bolt")) { distant("arc", .293, between(-2, 1), .275); distant("steel", .105, 4, .18); }
        break;
      case "snare":
        if (once(.29)) {
          hit("steel",.204,between(-6,0),.31);
          answer("iron",.105,-5);
        }
        break;
      case "pursuit":
        distant("peal",.238,-4,1.48);
        voice("whisper",.272,-2);
        break;
      case "siphon":
        hit("bell",.3,-12,1.42);
        answer("iron",.22,-7);
        break;
      case "unseal": hit("break",.317,1,.49);answer("steel",.25,3);break;
      case "saved": case "relight":
        hit("chime",.285,0,1.12); answer("harp",.35,12);break;
      case "stolen":
        duck(.43,.44);hit("gong",.47,-7);voice("choirfall",.303,-2);break;
      case "streak": case "beacon": hit("harp", .381, 0); answer("harp", .322, 7); break;
      case "flame": hit("thunder", .47, .5); hit("wash", .19, 0); break;
      case "wane": voice("whisper", .22, -3.5); hit("drum", .43, -1); break;

      // Silence under the most important impacts is part of the score.
      case "hurt":
        duck(.32, .325);
        hit("punch", .687, between(-1.3, .81), .91, 0, Math.cos(data.angle) * .21, 3);
        hit("steel", .224, -9, .45);
        if (data.life <= .35 && once(1.65, "weak")) voice("whisper", .24, -3, .157);
        break;
      case "ward": hit("steel", .349, 3); hit("spark", .213, 0); break;
      case "revive": hit("peal", .442, 0); hit("soprano", .225, 7); break;
      case "death":
        hit("thunder", .368, -5, 2, 0, 0, 3);
        voice("choirfall", .287, -5); hit("beat", .57, -3, .8, .474);
        hit("beat", .38, -6, .84, 1.26); break;
      case "fall": hit("steel", .311, -9); hit("frame", .488, -6); voice("gasp", .21, -5); break;
      case "snatch": voice("roar", .344, -3); hit("break", .42, -4); break;
      case "lose": hit("peal", .346, -5); hit("organ", .173, -5, 3.96); break;
      case "dawn":
        if (!data.final) {
          hit("bell", .34, 0, 2.76, 0, -.18);
          hit("harp", .3, 7, 2.17, .295, .3);
          if (data.perfect) hit("chime", .204, 0, 1.73, .54);
        }
        break;
      case "win":
        hit("peal", .455, 0); hit("brass", .304, 0, 3.07);
        hit("choir", .295, 0, 4.11, .17, -.34);
        hit("soprano", .255, 7, 3.1, .454, .37);
        [0, 3, 7, 12].forEach((n, i) => hit("harp", .34, n, 2.8, .58 + i * .29));
        break;
    }
  }
  // Opening the device and loading recordings are independent. If a
  // player starts on a slow connection the synthesizer can play at once.
  function preload() { deferred = false; load(); }
  return { sync, tick, cue, open, preload, previewChord };
};
