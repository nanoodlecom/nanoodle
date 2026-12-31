(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const canvas = byId("game"), draw = window.reefArt(canvas), kit = window.kitNetwork;
  if (!kit?.collision || !kit.effects || !kit.steering) {
    byId("problem").hidden = false;
    return;
  }

  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const behaviors = Object.entries(kit.settings).filter(([kind]) => kind !== "voice");
  const styles = Object.fromEntries(behaviors.map(([id, fields]) => [id, fields.style]));
  const tuning = Object.fromEntries(behaviors.map(([id, { strength, seed }]) => [id, { strength, seed }]));
  const limit = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  const keys = new Set(), readings = {};
  const meter = (kind, value) => {
    if (readings[kind].textContent !== value) readings[kind].textContent = value;
  };
  const round = 20, step = 1 / 60;
  let s, best = 0, held, dashRequested = false;

  function body(x, y, r, mass = 1) {
    return { x, y, r, mass, vx: 0, vy: 0, squash: 0, facing: 1 };
  }
  function setup(title) {
    return {
      scene: title ? "title" : "play", paused: false, time: 0, left: round, score: 0, stings: 0, best,
      player: title ? body(174, 257, 75) : body(119, 286, 23),
      hunter: title ? body(801, 283, 62) : body(769, 235, 27),
      bumps: title ? [body(174, 457, 54, 0)] : [body(301, 286, 44, 0), body(483, 219, 35, 0), body(651, 312, 46, 0)],
      pearls: [[119,121], [480,121], [841,121], [841,425], [119,425]].map(([x,y]) => body(x, y, 16, 0)),
      pointer: null, nextReading: 0, charge: 0, rush: 0, guard: 0, stun: 0, sting: 0, bounces: 0, event: 0, particles: [],
    };
  }
  // Game gets its speaker only from the connected Voice Network.
  const narrator = kit.voice?.();
  const caption = byId("status"), mute = byId("mute"), repeat = byId("repeat");
  let muted = false, pending = "", scheduled = 0;
  function silence() {
    if (scheduled) cancelAnimationFrame(scheduled);
    scheduled = 0;
    if (pending) caption.textContent = pending;
    pending = "";
    narrator?.stop();
  }
  function speakNext() {
    scheduled = 0;
    if (!pending) return;
    // Finish the current sentence. When several catches happen in a row
    // only the newest count is useful. Never accumulate a list of scores.
    if (narrator.active) {
      scheduled = requestAnimationFrame(speakNext);
      return;
    }
    caption.textContent = pending;
    pending = "";
    narrator.say(caption.textContent);
  }
  function announce(line, speak = true) {
    if (!speak || !narrator || muted || document.hidden) {
      silence();
      caption.textContent = line;
      return;
    }
    pending = line;
    if (narrator.active) narrator.prepare(line);
    if (!scheduled) speakNext();
  }
  if (narrator) {
    narrator.prepare(caption.textContent);
    repeat.onclick = () => {
      silence();
      announce(caption.textContent);
    };
    mute.onclick = () => {
      muted = !muted;
      mute.textContent = muted ? "Unmute" : "Mute";
      byId("narration").classList.toggle("quiet", muted);
      repeat.disabled = muted;
      if (muted) silence();
    };
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) silence();
    });
  } else {
    mute.hidden = repeat.hidden = true;
    byId("route").textContent = "Captions";
  }
  function clearInput() {
    held = s.pointer = null;
    dashRequested = false;
    keys.clear();
  }
  function screen() {
    const playing = s.scene === "play";
    canvas.classList.toggle("play", playing && !s.paused);
    byId("dash").disabled = !playing || s.paused;
    byId("pause").disabled = !playing;
    byId("pause").textContent = s.paused ? "Resume" : "Pause";
    canvas.setAttribute("aria-label", playing
      ? s.paused ? "Paused. Press P to resume." : "Swim through the pearls. Press P to pause."
      : "Glimmer Reef. Press Enter or tap to dive.");
    clearInput();
  }
  function start() {
    s = setup(false);
    for (const kind of Object.keys(readings)) meter(kind, "");
    screen();
    silence();
    announce("Collect all five!");
  }
  function pause() {
    if (s.scene !== "play") return;
    s.paused = !s.paused;
    screen();
    announce(s.paused ? "Paused." : "Dive resumed.", false);
  }

  // A touch is a trigger for pearls. Only solid anemones and stings apply the collision patches.
  function contact(b) {
    return kit.collision(s.player, b, { ...tuning.collision, style: styles.collision, event: s.bounces });
  }
  function burst(hit, scale = 1) {
    const launch = kit.effects(hit, { ...tuning.effects, style: styles.effects, event: s.event++, scale });
    meter("effects", launch.length + " particles");
    for (const p of launch) s.particles.push({ ...p, style: styles.effects, age: -p.delay });
    if (s.particles.length > 240) s.particles.splice(0, s.particles.length - 240);
  }
  function rebound(b) {
    const hit = contact(b);
    if (!hit) return;
    Object.assign(s.player, hit.a);
    if (hit.speed < 52) return;
    meter("collision", Math.round(hit.restitution * 100) + "% rebound");
    s.bounces++;
    if (held == null) s.pointer = null;
    s.rush = 0;
    s.stun = limit(hit.duration, .095, .2);
    // Compress along the dominant contact axis and let both silhouettes recover.
    s.player.squash = reduce.matches ? 0 : Math.abs(hit.nx) > Math.abs(hit.ny) ? -hit.squash : hit.squash;
    b.squash = -s.player.squash;
    s.player.pressX = -hit.nx;
    s.player.pressY = -hit.ny;
    b.pressX = hit.nx;
    b.pressY = hit.ny;
    burst(hit, s.scene === "title" ? 1.35 : .8);
  }
  function chase(intro) {
    const a = s.hunter, x = a.x, y = a.y;
    const target = intro ? { x: 797 + 36 * Math.cos(s.time), y: 279 + 18 * Math.sin(s.time * 1.8) } : s.player;
    Object.assign(a, kit.steering(a, target, {
      ...tuning.steering, style: styles.steering, speed: intro ? 59 : 126, radius: intro ? 47 : styles.steering === "orbit" ? 108 : 42,
      time: s.time, dt: step, event: 1,
    }));
    a.x = limit(a.x + a.vx * step, intro ? 738 : 39, intro ? 866 : 921);
    a.y = limit(a.y + a.vy * step, intro ? 251 : 96, intro ? 340 : 449);
    if (s.time >= s.nextReading) {
      s.nextReading = s.time + .25;
      meter("steering", Math.round(Math.hypot(a.x - x, a.y - y) / step) + " px/s");
    }
  }

  function swim() {
    const a = s.player;
    const heldKey = (arrow, letter) => Number(keys.has("Arrow" + arrow) || keys.has("Key" + letter));
    let dx = heldKey("Right", "D") - heldKey("Left", "A"), dy = heldKey("Down", "S") - heldKey("Up", "W");
    if (s.pointer) {
      dx = s.pointer.x - a.x;
      dy = s.pointer.y - a.y;
      if (Math.hypot(dx, dy) < 6) {
        s.pointer = null;
        dx = dy = 0;
      }
    }
    const length = Math.hypot(dx, dy), speed = s.pointer ? Math.min(258, length * 9) : 258;
    if (length) { dx /= length; dy /= length; }
    if (Math.abs(dx) > .15) a.facing = Math.sign(dx);
    if (dashRequested && s.charge === 0) {
      a.vx = (length ? dx : a.facing) * 586;
      a.vy = dy * 586;
      s.guard = Math.max(s.guard, .5);
      s.rush = .21;
      s.stun = 0;
      s.charge = 1;
      burst({ x: a.x, y: a.y, nx: -a.vx / 586, ny: -a.vy / 586, energy: .58 }, .77);
    }
    dashRequested = false;
    if (!s.rush && !s.stun) {
      a.vx += (dx * speed - a.vx) * .205;
      a.vy += (dy * speed - a.vy) * .205;
    }
    a.x = limit(a.x + step * a.vx, 36, 924);
    a.y = limit(a.y + step * a.vy, 93, 474);
    if (a.x === 36 || a.x === 924) a.vx = 0;
    if (a.y === 93 || a.y === 474) a.vy = 0;
    for (const b of s.bumps) rebound(b);
  }

  function tick() {
    if (s.paused || (s.scene !== "title" && s.scene !== "play")) return;
    s.time += step;
    for (const p of s.particles) p.age += step;
    s.particles = s.particles.filter(p => p.age < p.life);
    const a = s.player;
    for (const b of [a, ...s.bumps]) b.squash *= .8;
    if (s.scene === "title") {
      if (reduce.matches) return;
      // A swimmer kicks off the anemone, then the network handles each landing.
      if (a.y >= 327 && Math.abs(a.vy) < 25) a.vy = -268;
      a.vy += 545 * step;
      a.y += a.vy * step;
      rebound(s.bumps[0]);
      chase(true);
      return;
    }
    s.charge = Math.max(0, s.charge - step / 1.6);
    for (const key of ["rush", "guard", "stun", "sting"]) s[key] = Math.max(0, s[key] - step);
    swim();
    chase(false);
    const sting = !s.guard && contact(s.hunter);
    if (sting) {
      s.guard = 1.6;
      s.stun = .15;
      s.sting = .88;
      s.stings++;
      Object.assign(a, sting.a);
      a.vx += sting.nx * 175;
      a.vy += sting.ny * 175;
      burst(sting);
      if (round - s.time - 3 * s.stings > 0) announce("You lost 3 seconds!");
    }
    s.left = Math.max(0, round - s.time - 3 * s.stings);
    for (const p of s.pearls) {
      if (p.taken || !contact(p)) continue;
      p.taken = true;
      s.score++;
      burst({ x: p.x, y: p.y, energy: .94 }, 1.14);
      if (s.score < 5 && s.left) announce("Only " + (5 - s.score) + " left!");
    }
    if (s.score === 5 || !s.left) {
      s.scene = s.score === 5 && s.left > 0 ? "won" : "lost";
      if (s.scene === "won") {
        best = s.best = best ? Math.min(best, s.time) : s.time;
        announce("You did it!");
      } else announce("Time is up!");
      screen();
    }
  }

  // An in-game choice overrides a node for this call. Saving copies the choice back to its source.
  const controls = {
    collision: ["Collision Network", "#88eec8", {
      rubber: "Bounce off anemones with a snap.", stone: "Slide past the solid anemones.", gel: "Sink into a softer bounce.",
    }],
    effects: ["Effects Network", "#ffdc8c", {
      sparks: "Scatter sparks as you collect pearls.", dust: "Leave a cloud of pearl dust.", bloom: "Release a bloom of light.",
    }],
    steering: ["Steering Network", "#ffaaca", {
      seek: "The jellyfish swims toward you.", orbit: "The jellyfish circles around you.", evade: "The jellyfish tries to escape.",
    }],
  };
  for (const [kind, [name, color, captions]] of Object.entries(controls)) {
    const group = document.createElement("fieldset"), legend = document.createElement("legend");
    const caption = document.createElement("p"), choices = document.createElement("div");
    group.style.setProperty("--accent", color);
    const reading = readings[kind] = document.createElement("small");
    reading.setAttribute("aria-hidden", "true");
    legend.append(reading, name);
    caption.textContent = captions[styles[kind]];
    const changed = () => {
      meter(kind, "");
      if (s.scene !== "title" || reduce.matches) return;
      if (kind === "effects") burst({ x: 480, y: 221, energy: 1 });
      if (kind === "collision") Object.assign(s.player, { y: 245, vy: 84 });
      if (kind === "steering") Object.assign(s.hunter, { x: 835, y: 281, vx: 0, vy: 0 });
    };
    choices.className = "choices";
    for (const [value, help] of Object.entries(captions)) {
      const radio = document.createElement("input"), label = document.createElement("label");
      radio.type = "radio";
      radio.name = kind;
      radio.value = value;
      radio.checked = styles[kind] === value;
      label.htmlFor = radio.id = kind + "-" + value;
      label.textContent = value[0].toUpperCase() + value.slice(1);
      radio.addEventListener("change", () => {
        styles[kind] = value;
        caption.textContent = help;
        changed();
      });
      // Hand the arrows back to the swimmer after a pointer choice.
      // Keyboard users keep the native radio group's arrow navigation.
      label.addEventListener("click", () => {
        if (s.scene === "play") requestAnimationFrame(() => { if (document.activeElement === radio) focus(); });
      });
      choices.append(radio, label);
    }
    group.append(legend, caption, choices);
    byId("styles").append(group);

    const row = document.createElement("div"), title = document.createElement("span");
    row.className = "tune-row";
    title.textContent = name.split(" ")[0];
    title.style.color = color;
    row.append(title);
    for (const key of ["strength", "seed"]) {
      const input = document.createElement("input");
      input.type = "number";
      input.inputMode = "numeric";
      input.min = "0";
      input.max = key === "strength" ? "100" : "9999";
      input.value = tuning[kind][key];
      input.setAttribute("aria-label", title.textContent + (key === "strength" ? " strength (%)" : " seed"));
      input.addEventListener("input", () => {
        if (input.value && input.validity.valid) tuning[kind][key] = input.valueAsNumber;
      });
      input.addEventListener("change", () => {
        if (input.value && Number.isFinite(input.valueAsNumber))
          tuning[kind][key] = limit(Math.round(input.valueAsNumber), 0, Number(input.max));
        input.value = tuning[kind][key];
        changed();
      });
      input.addEventListener("blur", () => { input.value = tuning[kind][key]; });
      row.append(input);
    }
    byId("tune").append(row);
  }
  function workflow() {
    const graph = JSON.parse(byId("workflow").textContent);
    for (const { from, to } of graph.links) {
      const node = graph.nodes.find(n => n.id === from.node), kind = to.port;
      if (kind === "voice") continue;
      const { seed, strength } = tuning[kind];
      node.fields = { style: styles[kind], seed, strength };
    }
    return graph;
  }
  // Only the hosted example has an editor at the same origin. The packed
  // game keeps the file download available everywhere, including offline.
  const edit = byId("edit");
  const stopForEdit = () => { if (s.scene === "play" && !s.paused) pause(); };
  if (!edit.hidden) {
    const compare = byId("compare");
    compare.hidden = false;
    compare.addEventListener("click", stopForEdit);
    const refresh = () => {
      const graph = workflow();
      compare.href = "lab/" + window.reefNetworks.fragment(graph);
      const bytes = new TextEncoder().encode(JSON.stringify(graph));
      edit.href = "/#j=" + btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    };
    edit.addEventListener("click", stopForEdit);
    byId("styles").addEventListener("change", refresh);
    byId("tune").addEventListener("change", refresh);
    refresh();
  }
  byId("save").disabled = false;
  byId("save").addEventListener("click", () => {
    stopForEdit();
    const link = document.createElement("a");
    link.download = "glimmer-reef.noodle";
    link.href = URL.createObjectURL(new Blob([JSON.stringify(workflow(), null, 2)], { type: "application/json" }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });

  const focus = () => canvas.focus({ preventScroll: true });
  byId("reset").addEventListener("click", () => { start(); focus(); });
  byId("pause").addEventListener("click", () => { pause(); focus(); });
  byId("dash").addEventListener("click", () => {
    dashRequested = true;
    focus();
  });
  function aim(e) {
    const r = canvas.getBoundingClientRect();
    s.pointer = { x: limit((e.clientX - r.left) / r.width * canvas.width, 36, 924),
      y: limit((e.clientY - r.top) / r.height * canvas.height, 93, 474) };
  }
  canvas.addEventListener("pointerdown", e => {
    if (!e.isPrimary || e.button !== 0) return;
    focus();
    if (s.scene !== "play") return start();
    if (s.paused) return pause();
    if (e.isTrusted) canvas.setPointerCapture(e.pointerId);
    held = e.pointerId;
    aim(e);
  });
  canvas.addEventListener("pointermove", e => { if (held === e.pointerId) aim(e); });
  canvas.addEventListener("pointerup", e => { if (held === e.pointerId) held = null; });
  canvas.addEventListener("pointercancel", clearInput);
  window.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.code;
    if (e.target.matches?.('input[type="number"]')) {
      if (key === "Enter") e.target.blur();
      return;
    }
    if (e.target.matches?.("input")) {
      if (key.startsWith("Arrow") || key === "Space") return;
      if (key === "Enter" && s.scene === "play") return focus();
    }
    if (e.target.matches?.("button,summary") && (key === "Enter" || key === "Space")) return;
    if (!/^(Arrow(Up|Down|Right|Left)|Key[WASDP]|Escape|Space|Enter)$/.test(key)) return;
    e.preventDefault();
    if (e.repeat) return;
    focus();
    if (key === "Escape" || key === "KeyP") return pause();
    if (key === "Enter") return s.paused ? pause() : start();
    if (s.scene !== "play") start();
    if (s.paused) return;
    if (key === "Space") dashRequested = true;
    else { keys.add(key); s.pointer = null; }
  });
  window.addEventListener("keyup", e => keys.delete(e.code));
  window.addEventListener("blur", clearInput);
  document.addEventListener("visibilitychange", () => { if (document.hidden && !s.paused) pause(); });

  s = setup(true);
  screen();
  let last = performance.now(), elapsed = 0, frame, painted, paintedAt;
  function animate(now) {
    elapsed += limit((now - last) / 1000, 0, .05);
    last = now;
    while (elapsed + 1e-9 >= step) { tick(); elapsed -= step; }
    // High-refresh screens can show the same physics tick more than once.
    // A paused or finished dive and a reduced-motion title only need a single paint.
    const phase = s.paused ? "paused" : s.scene;
    const at = reduce.matches && phase === "title" ? -1 : s.time;
    if ((painted !== phase || paintedAt !== at) && !window.__nanoodleQuiet?.()) {
      draw(s, null, reduce.matches);
      painted = phase;
      paintedAt = at;
    }
    frame = requestAnimationFrame(animate);
  }

  // The Game node records these keys on a virtual clock and replays the win on a fresh page.
  window.game = {
    state: () => ({
      scene: s.scene, paused: s.paused, score: s.score, left: s.left, charge: s.charge,
      player: { ...s.player }, hunter: { ...s.hunter }, pearls: s.pearls.map(p => ({ ...p })),
      bounces: s.bounces, stings: s.stings, styles: { ...styles }, bursts: s.event, particles: s.particles.length,
    }),
    show(view) { cancelAnimationFrame(frame); draw(setup(false), view, false); },
    plays: [
      { name: "swim to the first pearl", steps: [["tap", "Enter"], ["ArrowUp", 670]],
        check: (_, a) => a.score === 1 && a.bursts > 0 || "missed the burst" },
      { name: "the left edge holds", steps: [["tap", "Enter"], ["ArrowLeft", 850]],
        check: (_, a) => a.player.x === 36 || "outside the reef" },
      { name: "dash", steps: [["tap", "Enter"], ["ArrowRight+Space", 100]],
        check: (_, a) => a.player.x > 170 && a.charge > 0 || "dash did not fire" },
      { name: "anemone bounce", steps: [["tap", "Enter"], ["ArrowRight", 660]],
        check: (_, a) => a.bounces > 0 && a.player.x < 235 || "passed through the anemone" },
      { name: "time runs out", steps: [["tap", "Enter"], ["wait", 20200]],
        check: (_, a) => a.scene === "lost" || "no loss at the deadline" },
      { name: "win", seconds: 21,
        steps(a) {
          if (a.scene === "title") return ["Enter"];
          if (a.scene !== "play") return null;
          const target = a.pearls.find(p => !p.taken), keys = [];
          if (Math.abs(target.x - a.player.x) > 15) keys.push(target.x < a.player.x ? "ArrowLeft" : "ArrowRight");
          if (Math.abs(target.y - a.player.y) > 15) keys.push(target.y < a.player.y ? "ArrowUp" : "ArrowDown");
          return keys;
        },
        check: (_, a) => a.scene === "won" || "found " + a.score + " pearls" },
    ],
  };
  draw(s, null, reduce.matches);
  frame = requestAnimationFrame(animate);
})();
