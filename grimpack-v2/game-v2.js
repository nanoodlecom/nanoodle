/* Browser shell. Combat and card effects live in engine.js and cards.js. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const G = window.GRIM, Cards = window.GrimCards, Engine = window.GrimEngine;
  const cv = $("game"), menu = $("menu"), dawn = $("dawn"), end = $("end-screen");
  const icon = key => '<svg aria-hidden="true"><use href="#i-' + key + '"/></svg>';
  const fmt = seconds => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
  const pct = n => Math.round(n * 100) + "%";
  const text = (id, val) => { const el = $(id); if (el.textContent !== String(val)) el.textContent = val; };
  const touch = matchMedia("(any-pointer: coarse)");
  const query = new URLSearchParams(location.search);
  const ashglass = document.body.classList.contains("ashglass");
  const galleryLink = query.get("art") === "ashglass";
  const impactStudy = galleryLink && query.get("impact") === "1";
  const enamelArt = ashglass && query.get("impact") !== "0";
  if (enamelArt) {
    document.body.classList.add("nave");
    $("pack-hand").src = "assets/ashglass/packhand.webp";
    // Present the same plate in the pack, hand, forge and collection.
    // Only the illustration URL changes in this browser's card catalogue.
    for (const id of Object.keys(G.TOWERS)) {
      const card = G.CARD[id];
      card.fieldArt = card.art;
      card.art = "assets/ashglass/card-" + id + ".webp";
    }
  }
  if (galleryLink) document.title = "Grimpack · The Drowned Nave";
  const fight = galleryLink && ["knell","grasp","vesper","fall"].includes(query.get("fight")) && query.get("fight");
  const nightEntry = galleryLink && query.get("turn") !== "1" && (query.get("night") === "1" || query.get("guide") === "knell");
  const initialSeed = /^\d{1,10}$/.test(query.get("seed")) && +query.get("seed") <= 0xffffffff ? +query.get("seed") : null;
  let difficulty = query.get("mode") === "torment" ? "torment" : "vigil";
  let horde = query.get("horde") === "classic" ? "classic" : "hunt";
  let onRoad = query.get("journey") !== "0" && horde !== "classic";
  const pilgrimage = $("pilgrimage");
  let run = null, startingSeed = initialSeed, journal = [], keys = new Set();
  let echo = null, practice = null, review = null, returns = null;
  const memories = new Map();
  const ui = { mouse: { x: 480, y: 240, inside: false }, selected: null, barrier: false, fps: 0 };
  const controls = { x: 0, y: 0, aim: null, dash: false, knell: false };
  // A press in the last eight frames of recovery gets the next dodge.
  const dashBuffer = 8 / Engine.HZ;
  let stickId = null, aimId = null, finger = null, placementId = null, placedByTouch = false;
  let last = 0, accumulator = 0, nextHUD = 0, opening = null, coda = null, bannerTimer, toastTimer, menuPage;
  const read = (key, defaults) => {
    try { return { ...defaults, ...JSON.parse(localStorage.getItem(key) || "{}") }; }
    catch { return { ...defaults }; }
  };
  const write = (key, data) => { try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* private browsing */ } };
  const settings = GrimSettings.load(read("grimpack-settings", {}));
  // A shared race link opts this tab in without changing the preference
  // used on other journeys. Scores use the ordinary saved night results.
  let racing = query.has("race") ? query.get("race") === "1" : settings.race;
  const race = RoadRaceBoard();
  const records = read("grimpack-records", {});
  for (const id of Object.keys(G.DIFFS)) {
    if (!["attempts", "wins", "nights", "kills", "time"].every(k => Number.isFinite(records[id]?.[k]))) delete records[id];
  }
  const legacy = read("grimpack-best", { nights: 0, kills: 0, wins: 0 });
  // Retry interrupted art once, including the detached images used by
  // the canvas. WebKit can cache a failed request under the original URL.
  function retryArt({ target: img }) {
    if (!(img instanceof HTMLImageElement) || !img.src) return;
    const url = new URL(img.src);
    if (img.isConnected) {
      img.classList.add("unpainted");
      img.addEventListener("load", () => img.classList.remove("unpainted"), { once:true });
    }
    if (url.searchParams.has("retry") || url.protocol === "data:") return;
    const wasAttached = img.isConnected;
    function retry() {
      if (img.src !== url.href || img.naturalWidth || (wasAttached && !img.isConnected)) return;
      url.searchParams.set("retry", "1");
      img.src = url.href;
    }
    if (navigator.onLine === false) window.addEventListener("online", retry, { once: true });
    else setTimeout(retry, 1500);
  }
  document.addEventListener("error", retryArt, true);
  for (const img of document.images) {
    if (img.src && img.complete && !img.naturalWidth) retryArt({ target: img });
  }
  // Finish the cover before the offscreen game competes for bandwidth.
  // Begin can always jump the queue, even if the cover request hangs.
  let arena, pilgrim, position;
  const soundtrack = GrimAudio(settings, { deferSamples: true, ashglass, impact: enamelArt });
  const sound = (name, details) => soundtrack.cue({ name, ...details });
  const music = () => soundtrack.sync(run, menu.open || !!practice?.waiting, pilgrimage.open, !!coda);
  function preload() {
    if (arena) return;
    arena = GrimArena(cv, settings, retryArt, () => {
      soundtrack.preload();
      const foil = $("foil-strip");
      foil.setAttribute("href", foil.dataset.href);
    });
    if (layerView) arena.studyReady?.then(layerView);
    if (enamelArt) import("./ashglass/pilgrim-v2.mjs").then(m => {
      m.onRoad(settings).then(travel => {
        pilgrim = travel;
        if (position) pilgrim(...position);
      }).catch(() => {});
      if (!fight && !nightEntry) m.atThreshold(cover).catch(() => {});
    }).catch(() => {});
  }
  let layerView, turnDrag;
  if (enamelArt && fight) {
    let held = query.get("layers") === "1";
    const button = document.createElement("button");
    button.id = "btn-layers";
    button.className = "icon-btn";
    button.setAttribute("aria-keyshortcuts", "L");
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg><span></span>';
    $("btn-book").before(button);
    let relic;
    const panel = document.createElement("div");
    panel.id = "layer-lens";
    panel.hidden = true;
    panel.innerHTML = '<label>Turn<input id="layer-turn" type="range" min="-180" max="180" step="3" value="0"></label>' +
      '<label>Split<input id="layer-split" type="range" min="0" max="100" value="86"></label>';
    $("echo-ready").before(panel);
    const id = query.get("relic");
    if (held && ((fight === "knell" && ["knight","bell","walk"].includes(id)) ||
                 (fight === "vesper" && id === "vesper"))) {
      // The gallery records one of 136 openings at the last drawn angle.
      const number = (name, max) => Math.min(max, Math.max(0, +query.get(name) | 0));
      relic = { id, yaw: number("yaw",359), frame: id === "walk" ? number("step",11) : 0 };
      $("layer-split").max = 135;
      $("layer-split").value = number("split",135);
      $("layer-turn").step = 1;
      $("layer-turn").value = +query.get("turn") || 0;
    } else if (held && fight === "grasp" && id === "hand") {
      $("layer-turn").value = +query.get("turn") || 0;
      $("layer-split").value = +query.get("split") || 0;
    }
    panel.oninput = () => layerView();
    for (const input of panel.querySelectorAll("input")) {
      input.onpointerup = () => cv.focus({preventScroll:true});
    }
    layerView = () => {
      if (cv.dataset.layers === "fallback") {
        held = false;
        button.disabled = true;
      }
      const paused = !!practice?.waiting;
      button.hidden = !paused;
      const action = held ? "Release layers" : "Inspect layers";
      button.querySelector("path").setAttribute("d","m2 7 10-5 10 5-10 5ZM2 12l10 5 10-5M2 17l10 5 10-5");
      button.querySelector("span").textContent = "Layers";
      button.setAttribute("aria-label",action);
      button.title = button.disabled ? "The 3D layers couldn’t load." : action + " (L)";
      ui.inspect = paused && held;
      button.setAttribute("aria-pressed", String(ui.inspect));
      panel.hidden = !ui.inspect;
      if (ui.inspect) cv.title = "Drag sideways to turn the layers. Drag up to separate them.";
      else { cv.removeAttribute("title"); turnDrag = null; }
      arena?.setHeld(ui.inspect);
      if (ui.inspect) arena.inspect(+$("layer-turn").value, $("layer-split").value/$("layer-split").max, relic);
      else arena?.inspect();
      nextHUD = 0;
    };
    button.onclick = () => {
      held = !held;
      layerView();
      cv.focus({preventScroll:true});
    };
    layerView();
  }
  const cover = document.querySelector(".title-art");
  if (cover.complete) preload();
  else {
    cover.addEventListener("load", preload, { once: true });
    cover.addEventListener("error", preload, { once: true });
  }
  function saveSettings() {
    GrimSettings.apply(settings);
    if (ashglass) document.body.classList.toggle("softened", settings.subdued);
    for (const b of document.querySelectorAll(".sound-toggle")) {
      b.innerHTML = icon(settings.muted ? "muted" : "audio");
      b.title = settings.muted ? "Unmute (M)" : "Mute (M)";
      b.setAttribute("aria-label", settings.muted ? "Unmute" : "Mute");
    }
    write("grimpack-settings", settings); music();
  }
  function mute() {
    settings.muted = !settings.muted;
    if ((run || (menu.open && menuPage === "settings")) && !settings.muted) soundtrack.open();
    saveSettings();
    if (!settings.muted) sound("place");
  }
  function toast(message) {
    text("toast", message); $("toast").classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("show"), 2300);
  }
  // An optional visual cue. Never pass these commands into keyInput.
  const footsteps = RoadSteps.create();
  function showSteps() {
    const opening = practice?.waiting && practice.attempt.escape;
    const tip = opening && !opening.dashing ? opening.order :
      footsteps.read(run,settings.steps && !practice?.attempt.watching && !ui.barrier);
    if (tip===ui.step) return;
    ui.step=tip;
    const cue=$("echo-ready");
    if(tip&&practice?.waiting) {
      cue.dataset.suggest="Double · "+RoadSteps.describe(tip);
      cue.setAttribute("aria-description",cue.dataset.suggest);
    } else if(cue.hasAttribute("data-suggest")) {
      delete cue.dataset.suggest;
      cue.removeAttribute("aria-description");
    }
    for(const key of ["dash","knell"])
      for(const prefix of ["touch-","btn-"]) $(prefix+key).classList.toggle("double-cue",!!tip?.[key]);
  }
  function setSteps(show) {
    settings.steps=show;
    saveSettings();
    showSteps();
    if(run?.phase==="wave"&&!practice?.attempt.watching) {
      arena.render(run,ui);
      if(!practice?.waiting&&!menu.open) toast(show?"Blue arrow to move · Double arrow to dash":"The Double fades");
    }
  }
  // Put an alarm on screen in the same frame as its tell. The regular
  // HUD refresh can cost a player up to 80 ms of a dodge window.
  const refreshHUD = new Set(["hurt", "dash", "knell", "ready", "reach", "sever", "claw", "counter",
    "flame", "answer", "warn", "blast", "inhale", "volley", "enrage", "answeringBell",
    "bind", "hush", "unbound", "undertone", "funeral", "shelter", "pursuit", "siphon", "saved", "stolen", "unseal"]);
  function emit(type, data) {
    if (type === "cue") {
      // Save the last combat frame before the engine retires the bodies.
      // The bell and its light belong with the tally, after the impact.
      if (data.name === "dawn" && run?.phase === "wave" && !practice) {
        coda = gatherAsh(data);
        return;
      }
      soundtrack.cue(data); arena.event(type, data, run);
      if (refreshHUD.has(data.name)) nextHUD = 0;
    }
    else if (type === "sound") {
      if (coda && data === "win") coda.victory = true;
      else sound(data);
    }
    else if (type === "log") {
      journal.unshift(data); if (journal.length > 48) journal.pop();
    } else if (type === "banner") {
      $("wave-banner").classList.toggle("low", run.player.y < 175);
      $("wave-banner").classList.toggle("opening", !practice && run.phase === "wave" && !run.tick);
      text("wave-banner", data);
      $("wave-banner").classList.add("show");
      clearTimeout(bannerTimer); bannerTimer = setTimeout(() => $("wave-banner").classList.remove("show"), 1600);
    } else arena.event(type, data);
  }
  const pack = GrimPack(settings, sound, pull => {
    if (!run || !pull) return;
    const tower = Cards.item(run, pull.id);
    if (tower && !tower.body) ui.selected = tower;
    else if (tower) toast(G.CARD[pull.id].name + " · level " + tower.level + (tower.level === G.PACK.traitLevel ? " · " + G.TRAITS[tower.type] : ""));
    else toast(G.CARD[pull.id].name + " acquired");
    ui.selected ||= run.hand[0] || null;
    saveRoad(); buildPanel(); updateHUD();
    if (ui.selected) cv.focus({ preventScroll: true });
  });

  let trial = null;
  // A trial can borrow a public dawn or a completed run's old fork.
  // Leave the real endings, unlocks, tapes and scored runs untouched.
  function tryFork(test, clean, stamp, resume) {
    if (trial || practice || (run && (!resume || !end.open))) return;
    const parked = resume && {run, journal, formations, echo, tapes:new Map(memories)};
    if (menu.open) menu.close();
    const guide = !!stamp;
    const controls = {
      guide, returnTo: resume && "Back to roads",
      go() {
        trial = {test, controls, stamp};
        start(test.seed,test.restart(emit));
      },
      leave() {
        test.release();
        if (parked) {
          if (trial) {
            atlas.close(); trial = null;
            if (menu.open) menu.close();
            clearInput(); resetClock();
            ({run, journal, formations, echo} = parked);
            memories.clear();
            for (const [n,tape] of parked.tapes) memories.set(n,tape);
            shades.arrive(run);
            $("app").dataset.phase = run.phase;
            $("touch-controls").hidden = true;
            text("mode-name",run.diff.name);
            text("location",run.map.name+"  ·  "+run.seed);
            text("road-label","The Bell Road");
            race.attach(run, racing);
            arena.reset(); arena.render(run,ui); updateHUD(); end.showModal(); music();
          }
          resume();
          return;
        }
        if (run) mainMenu();
        clean?.();
        if (guide) {
          showMenu("guide");
          if(test.challenge) {
            $("challenge-list").open=true;
            $("challenge-list").querySelector('[data-challenge="'+test.challenge.slug+'"]').focus();
          }
        }
      },
    };
    RoadTrial.present(test,null,controls);
  }
  function finishTrial() {
    const result = trial.test.finish(run);
    if (result.won && result.rescued !== false) trial.stamp?.();
    RoadTrial.present(trial.test,result,trial.controls);
  }
  function startBridge(stamp, challenge = null) {
    tryFork(RoadTrial.create(challenge?.dawn || RoadBridge[difficulty],challenge), () => {
      const url = new URL(location.href);
      const key = challenge ? "challenge" : "guide";
      if (url.searchParams.get(key)!==(challenge?.slug || "bell")) return;
      url.searchParams.delete(key);
      try { history.replaceState(null,"",url.href); } catch {}
    },stamp);
  }
  const shades = RoadShade.keep(() => localStorage);
  const atlas = BellAtlas({
    pilgrim: enamelArt ? (...args) => {
      position = args;
      pilgrim?.(...args);
    } : null,
    shades, fmt, ashReceipt, enter:enterPractice, emit, settings, icon, book: () => showMenu("book"), options: () => showMenu(),
    rival: (s,plan) => {
      if(!trial?.test.challenge || s.phase!=="road" || s.wave+1!==trial.test.night) return;
      return trial.test.rival(plan);
    },
    folio: at => showMenu("folio", { at }), rehearsing: () => !!(practice || trial),
    remember: () => saveRoad(),
    cue: data => soundtrack.cue(data),
    travel(plan,review) {
      if (!run?.road) return;
      if (!review && run.phase === "road") {
        if (!trial) returns.remember(run,plan);
        if (!run.travel(plan.site.id,!!plan.called)) { showRoad(); return; }
        saveRoad(); arena.reset();
      }
      ui.mouse.inside=false;
      text("location", run.map.name+"  ·  "+run.seed);
      clearInput(); resetClock(); buildPanel(); updateHUD(); music();
      arena.render(run,ui);
      window.scrollTo(0,0);
      if (!review) openPack();
    },
  });
  function enterRace(enabled) {
    racing = settings.race = !!enabled;
    saveSettings();
    const url = new URL(location.href);
    if (url.searchParams.has("race")) {
      url.searchParams.delete("race");
      try { history.replaceState(null,"",url.href); } catch {}
    }
    if (!run) selectDiff(difficulty);
    else if (!trial && !practice) race.attach(run, racing);
  }
  function showRoad(review=false) {
    if (!run?.road || (review && run.phase !== "build")) return;
    clearInput(); atlas.open(run, arena.scenery, review); music();
    race.attach(trial ? null : run, racing);
  }
  $("road-return").onclick = () => showRoad(true);
  // Menus and records ---------------------------------------------------
  function recordRun() {
    const r = records[difficulty] ||= { attempts: 0, wins: 0, nights: 0, kills: 0, time: 0 };
    r.attempts++;
    r.kills = Math.max(r.kills, run.kills);
    r.nights = Math.max(r.nights, run.stats.nights.length);
    if (run.phase === "win") {
      r.wins++;
      r.time = r.time ? Math.min(r.time, run.time) : run.time;
      if (!run.stats.stolen) r.unbroken = (Number(r.unbroken) || 0) + 1;
    }
    RoadBells.unlock(r, RoadBells.win(run));
    r.lastSeed = run.seed;
    r.lastNight = run.wave;
    r.lastHorde = run.horde;
    // Keep earlier all-time records intact. Count new encounters with
    // each pack separately so a switch to Classic is easy to compare.
    const key = run.road ? "road" : run.horde === "classic" ? "classic" : "hunt";
    r.lastRoad=!!run.road;
    r.lastWay=run.road ? BellRoad.trace(run.road) : "";
    const previous = r[key];
    const runs = Number.isSafeInteger(previous?.runs) ? previous.runs : 0;
    const wins = Number.isSafeInteger(previous?.wins) ? previous.wins : 0;
    r[key] = { runs: runs + 1, wins: wins + Number(run.phase === "win") };
    write("grimpack-records", records);
  }
  const huntPage = $("btn-hunt").href;
  const roadPage = new URL($("btn-hunt").dataset.road, document.baseURI).href;
  if (galleryLink) {
    $("btn-hunt").href = impactStudy ? "https://media.nanoodle.com/subnano/2026-12-14-grimpack-v2/play/ashglass/fights.html" : "https://media.nanoodle.com/subnano/2026-12-14-grimpack-v2/play/ashglass/index.html";
    $("btn-hunt").querySelector("span").textContent = impactStudy ? "Fights" : "Gallery";
    $("btn-hunt").setAttribute("aria-label", impactStudy ? "Return to the fight study" : "Return to the Ashglass gallery");
    $("btn-trailer").href = "https://media.nanoodle.com/subnano/2026-12-14-grimpack-v2/play/assets/ashglass/the-drowned-nave.mp4";
    $("btn-trailer").lastChild.nodeValue = "Film";
    $("btn-trailer").setAttribute("aria-label", "Watch The Drowned Nave");
  }
  function watchSeed(seed, night = 1, pack = horde, road = onRoad, way = "") {
    if (seed == null && !road) return huntPage;
    const url = new URL(road ? roadPage : huntPage);
    if (road && query.get("art") === "classic") url.searchParams.set("art", "classic");
    if(seed != null) url.searchParams.set("seed", seed);
    url.searchParams.set("mode", difficulty);
    if(road && BellRoad.pathCode(way)) url.searchParams.set("way", BellRoad.pathCode(way));
    if (!road && pack === "classic") url.searchParams.set("horde", "classic");
    if (night > 1) url.searchParams.set("night", night);
    return url.href;
  }
  function selectDiff(mode) {
    difficulty = mode;
    if (!galleryLink) {
      $("btn-hunt").href = watchSeed(startingSeed, onRoad && startingSeed == null ? 2 : 1);
      const watch = $("btn-hunt").querySelector("span");
      watch.firstElementChild.textContent = onRoad ? "" : "Watch the ";
      watch.lastChild.nodeValue = onRoad ? "Spectate" : "hunt";
      $("btn-hunt").setAttribute("aria-label", onRoad ? "Watch the ParticleGAN knight take the Bell Road" : "Watch the hunt against the ParticleGAN knight");
    }
    document.body.classList.toggle("travelling", onRoad);
    const art = ashglass ? "assets/ashglass/cover.webp?v=25.1.1" :
      onRoad ? "assets/road/cover.webp" : "assets/title-art.jpg";
    if (cover.getAttribute("src") !== art) cover.src = art;
    document.querySelector(".tagline").textContent = ashglass && onRoad ? "Four fires are burning. Keep one alive." : onRoad ?
      "Take the road. Carry the fire. Silence the bells." : "One grave-knight. Ten nights. Four dying fires.";
    resumeButton();
    text("pack-name", onRoad ? (racing ? "Race the Double" : galleryLink ? "The Drowned Nave" : "The Bell Road") : horde === "classic" ? "Classic monsters" : "Choir of Teeth");
    for (const id of ["vigil", "torment"]) $("diff-" + id).setAttribute("aria-pressed", id === mode);
    text("diff-detail", startingSeed != null ? (onRoad ? "Road seed " : "Cathedral seed ") + startingSeed : mode === "vigil" ?
      (onRoad ? "Four fires. Ten nights. Choose your path." : "Ten nights. Four fires. One grave-knight.") : horde === "classic" ?
      "Armored thieves. Fallen elites fire a last volley." : "The pack learns your dodges. Thieves wear armor.");
    if (onRoad && racing) text("diff-detail", startingSeed != null ? "Seed " + startingSeed + " · Win more nights" : "Win more nights. Survive Vesper.");
    $("btn-start").querySelector("span").textContent = mode === "vigil" ? "Begin the Vigil" : "Begin Torment";
  }
  // One local slot per difficulty. Losing, winning and deliberately
  // abandoning close it. Interrupting combat returns to that night's
  // prepared formation, including a pack that was about to be opened.
  // Art is part of the Bell Road now. Only older gallery links use
  // the two saved study slots, never the player's campaign slot.
  const slot = mode => (impactStudy ? "grimpack-impact-v1-" : galleryLink ? "grimpack-nave-v1-" : "grimpack-road-v1-") + mode;
  let latest = null, canSave = false;
  function savedRoad() {
    if (!onRoad) return null;
    try {
      const text = localStorage.getItem(slot(difficulty));
      return text ? {text, info:RoadLedger.parse(text)} : null;
    } catch { return null; }
  }
  function resumeButton() {
    const saved = savedRoad()?.info;
    const button = $("resume-road");
    button.hidden = !saved;
    document.body.classList.toggle("journey-saved",!!saved);
    if (saved) text("resume-road","Continue " + G.DIFFS[difficulty].name + "  ·  Night " + (saved.wave+1) + "  →");
  }
  function saveRoad(remove = false) {
    if (trial || practice || !canSave || !run?.road || (!remove && !["road","build"].includes(run.phase))) return;
    try {
      const key = slot(run.difficulty);
      // A newer tab may now own this road. Do not erase its progress.
      if (localStorage.getItem(key) !== latest) { canSave = false; return; }
      if (remove) {
        localStorage.removeItem(key); latest = null; canSave = false;
        localStorage.removeItem(key+"-forks");
        return;
      }
      const data = run.checkpoint(formations);
      if (data !== latest) {
        // Reserve the space for the real save before the optional replays.
        localStorage.removeItem(key+"-forks");
        localStorage.setItem(key,data); latest = data;
        returns.archive(key,data);
      }
    } catch { canSave = false; }
  }
  $("resume-road").onclick = () => {
    const saved = savedRoad();
    if (!saved) { resumeButton(); return; }
    let loaded;
    try { loaded = Engine.create({checkpoint:saved.text,emit}); }
    catch { text("resume-road","Couldn’t load this road"); return; }
    start(loaded.seed,loaded);
  };
  addEventListener("storage", () => { if (!run) resumeButton(); });
  function start(seed, loaded = null) {
    preload();
    // Begin is a user gesture. Let title controls respond without opening
    // an audio device on the first contact with the glass.
    soundtrack.open();
    if (end.open) end.close();
    if (menu.open) menu.close();
    if (dawn.open) dawn.close();
    arena.reset(); journal = []; formations = []; echo = null; memories.clear(); clearInput();
    returns ||= RoadReturns(arena.scenery, enterPractice, emit, (test, resume) => tryFork(test,null,null,resume));
    if (!trial) returns.clear();
    ui.selected = null; ui.barrier = false; ui.chainPreview=null; ui.mouse.inside = false;
    $("toast").classList.remove("show"); $("wave-banner").classList.remove("show");
    seed ??= crypto.getRandomValues(new Uint32Array(1))[0];
    race.clear();
    run = loaded || Engine.create({ seed, difficulty, horde, emit, campaign:onRoad });
    shades.arrive(trial ? null : run);
    if (loaded) {
      formations = loaded.history;
      ui.selected = run.hand[0] || null;
    }
    canSave = !!run.road && !trial;
    try { latest = localStorage.getItem(slot(run.difficulty)); } catch { canSave = false; }
    if (!trial && loaded && run.road) returns.restore(slot(run.difficulty),latest,run);
    saveRoad();
    $("app").dataset.horde = run.horde;
    if (!trial) startingSeed = null;
    text("road-label", trial ? "Practice · " + trial.test.night + "–" + trial.test.stop : "The Bell Road");
    $("title-screen").hidden = true; $("app").hidden = false;
    text("mode-name", trial ? "Practice" : run.diff.name); text("location", run.map.name + "  ·  " + run.seed);
    music(); resetClock(); buildPanel(); updateHUD(); arena.render(run, ui);
    window.scrollTo(0, 0);
    if (run.road && (!loaded || run.phase === "road" || !run.packsOpened)) showRoad();
  }
  function mainMenu() {
    atlas.close(); race.clear(); trial = null;
    run = null; echo = null; memories.clear(); showSteps(); returns?.clear(); clearInput(); music();
    if (end.open) end.close();
    if (menu.open) menu.close();
    $("app").hidden = true; $("title-screen").hidden = false;
    selectDiff(difficulty); window.scrollTo(0, 0);
  }
  function recordContent() {
    let content = '<h2>Records</h2><p>Completed nights and victories on this device.</p><div class="records">';
    for (const [id, diff] of Object.entries(G.DIFFS)) {
      const r = records[id];
      const versus = (pack, name) => Number.isSafeInteger(pack?.runs) && Number.isSafeInteger(pack?.wins) ?
        '<p>' + name + ' · ' + pack.wins + ' of ' + pack.runs + ' won</p>' : '';
      content += '<div><h3>' + diff.name + '</h3>' + (!r ? '<p>No runs yet</p>' :
        '<p>' + (+r.wins) + ' wins in ' + (+r.attempts) + ' runs</p><p>Best · ' + (+r.nights) + ' nights · ' + (+r.kills) + ' slain</p>' +
        versus(r.road,"The Bell Road")+versus(r.hunt, "Hunting pack") + versus(r.classic, "Classic pack") +
        (r.time ? '<p>Fastest dawn · ' + fmt(r.time) + '</p><p>Unbroken · ' + (Number(r.unbroken) || 0) + '</p>' : '')) + '</div>';
    }
    content += '</div>';
    if (onRoad) content+=RoadBells.gallery(records,settings.subdued);
    content+=RoadBook.register();
    const last = records[difficulty];
    if (["hunt","classic"].includes(last?.lastHorde) && Number.isInteger(last.lastSeed) &&
        Number.isInteger(last.lastNight) && last.lastNight >= 1 && last.lastNight <= 10)
      content += '<p><a class="trials-link" id="last-duel" href="' +
        watchSeed(last.lastSeed >>> 0, +last.lastNight, last.lastHorde, last.lastRoad === true, last.lastWay) +
        '">Watch the knight on your last ' + G.DIFFS[difficulty].name + ' seed →</a></p>';
    if (+legacy.nights) content += '<p class="muted">Earlier version · reached Night ' + (+legacy.nights) + ' · ' + (+legacy.wins) + ' wins</p>';
    return content + '<form id="seed-form"><label for="seed">Replay a seed</label><div><input id="seed" required inputmode="numeric" pattern="[0-9]{1,10}" placeholder="Seed number" value="' +
      (startingSeed ?? (records[difficulty]?.lastSeed == null ? "" : records[difficulty].lastSeed >>> 0)) + '"><button class="action">Use seed</button></div></form>' +
      (onRoad ? '<a class="trials-link" href="https://media.nanoodle.com/subnano/2026-12-14-grimpack-v2/play/compare/index.html">Two Fates · Compare tower orders →</a>' :
        location.protocol === "file:" ? "" : '<a class="trials-link" href="https://media.nanoodle.com/subnano/2026-12-14-grimpack-v2/play/strategy/index.html?mode=' + difficulty + '">Compare tower strategies →</a>');
  }
  function guide() {
    return '<h2>Field guide</h2>' + (onRoad ?
      '<div class="lesson-first"><p><b>Keep one fire lit for ten nights.</b> Open the free pack and place a tower. Red lanes show the horde. Gold shows the thief.</p>' +
      '<p>Move with WASD, arrows or the stick. You fire automatically. At dawn, take a blessing or ring early to keep enemies away from the boss.</p></div>' :
      '<p>Defeat the Abbot on Night 5 and Vesper on Night 10. Clear every last foe to see dawn.</p>') +
      '<div class="tips">' + (onRoad?RoadBook.guide():"") +
      '<h3>Break the seal</h3><p>Take one card per pack. Place your first tower on open stone. Later copies upgrade it and keep the highest rarity. Move a tower for free before each night. Spend ash for a level or save up for a pack. At level 4 each tower gains a new ability.' + (onRoad ? ' Open Upgrades to compare your towers and check Pack odds. Select a tower first to upgrade it directly.' : '') + '</p>' +
      '<h3>Read the gates</h3><p>The number in each gate counts the arrivals. Red arrows show the first ground approach. The dead turn to hunt when they see you. Moving a barricade can divert a column. Some enemies rise inside the cathedral. Blue arrows mark a flying approach. Wraiths fly over stone.</p>' +
      (horde === "hunt" ? '<h3>Break the hunt</h3><p>A pair of copper fangs marks a flanker. A second hunter may hold back until you dash. Switch sides after a dodge, break sight behind stone or vanish into fog. Once a warning appears, the attack direction is fixed.</p>' : '') +
      '<h3>Keep a fire lit</h3><p>The gold path leads to a brazier. Kill the flame thief before it drains the fire. If all four go dark, the run ends. On Vigil, defeating the Abbot relights one. Win without ever losing a fire to earn an Unbroken victory.</p>' +
      '<h3>Set a trap</h3><p>A barricade chains to the nearest tower within ' + G.TERRAIN.chainRange + ' on a clear line. Cross a lane to hurt and slow enemies. The first chain also cracks a thief for a third of its health. Each trip wears down the wood. Start each night with at least one free barricade. Before the night starts, select Barricade and tap a new one to reclaim it.</p>' +
      '<p>In barricade mode, gold studs mark places where a chain can catch the thief. Try moving a tower if none appear. A busy lane can break the wall before the thief arrives.</p>' +
      '<h3>Take the high ground</h3><p>On a blue perch, towers reach 30% farther and fire over stone. A tower in the ring hits harder. Point at the floor or slide a finger to preview. Release on the floor to place. Pale arrows show what is in range. A lane counts when you cover a full tile before the ring.</p>' +
      '<h3>Hold the circle</h3><p>Inside the ring, bolts hit 15% harder and fire 10% faster. Towers gain 15% damage or healing. Every ' + G.WORLD.deepenEvery + ' seconds the ring shrinks and the dead quicken.</p>' +
      (onRoad ? '<h3>The Double’s step</h3><p>Press H in a fight or switch on the Double’s next step in Settings. A blue arrow points the way the Double would step. Two mean dash. Watch the Knell for a blue glow. You still choose every move.</p>' : '') +
      '<h3>Fight and move</h3><p>Use WASD, arrows or drag to steer. '+(onRoad?'You fire automatically, favoring close threats and thieves.':'You fire at the nearest visible foe and favor nearby thieves.')+' Hold left click on a target or touch it while using the stick. Dash with Space, Shift or the dash button to strike through foes and evade attacks.</p>' +
      '<h3>Ring the Knell</h3><p>Three gold marks under the knight mean the bell is ready. Press E, right-click the arena or tap Knell to clear nearby shots and throw the dead back. Three echoes follow. ' +
      (enamelArt && cv.dataset.layers !== "fallback" ?
        'The gold sight marks the next target. Hold your aim on the thief to steer the strikes away from the crowd. ' +
          (settings.reduced ? '' : 'One seam on the armor goes dark with each echo. ') :
        'Hold your aim to choose a target for each echo. ') +
      'Collect glowing coals to charge the bell again. Ringing it costs no ash.</p>' +
      '<h3>Turn the attack</h3><p>Enemy shots have a slit pupil. Dash through a shot to send it back, through a charging foe to interrupt, or across a blast as it hits. A counter recharges the bell and returns half a second of dash time.</p>' +
      '<h3>Escape the Grasp</h3><p>Leave the long red lane. It hits the monsters too. When the rim turns turquoise, dash across it to sever the hand. A nearby Knell can cut it at any time.</p>' +
      '<h3>Survive the funeral wave</h3><p>When the floor turns red, take cover behind stone, rubble or a barricade. A blue circle marks shelter. Wait until the burning edge passes you or dash through it. Vesper can ring twice.</p>' +
      '<h3>Read the floor</h3><p>Step out of warning circles and charge lanes. Walls stop shots. Fog hides you from cultists and conceals enemies. Barricades catch enemy shots and hurt attackers. You can vault them and shoot over them.</p>' +
      '<h3>Chase the flame</h3><p>Touch the golden brazier to stun and damage the horde, clear enemy shots, refresh your dash and gain ' + G.WORLD.beaconAsh + ' ash. Collect coals during the fight for their full value. At dawn you automatically recover half the ash still on the floor, rounded up.</p>' +
      '<h3>Torment</h3><p>Fallen elites leave a pink star. After a second it fires along the six marked paths. Shots fly faster. Dash closer to reflect them. From Night 3, cultists split their shots and thieves carry armor. Until they start to drain the fire, they take half damage from everything except braziers and the golden flame. Dash through a thief or catch it on a chain to break the armor. Thieves drain faster and the Abbot leaves lost fires cold. Dawn heals less and packs have better odds.</p>' +
      '<h3>At dawn</h3><p>'+(onRoad?'Your next free pack travels with you. ':'Pick one blessing. ')+'Open three packs in one dawn and the third and later packs are foil, with higher rarities. Two packs without a Rare guarantee a Rare or better in the next one. Every 25 kills without getting hurt earns 4 ash. Finish without a hit or a stolen flame for 5 more.</p></div>' +
      '<p class="muted">'+(onRoad?'R reviews the road · U compares upgrades or buys a level for the selected tower · ':'')+'F opens a pack · B places barricades · G opens your grimoire · M toggles sound · P pauses · Esc cancels placement</p>';
  }
  function settingsContent() {
    return GrimSettings.render(settings, {
      playing: !!run, onRoad, classic: horde === "classic", canRace: !trial && !practice, racing, icon,
      saved: run?.road && canSave && !practice,
    }) +
      (run ? '<div class="menu-links">' +
        (run.road && !pilgrimage.open && run.phase==="build" ? '<button class="text-btn" id="see-atlas">View road</button>' : '') +
        (run.road && canSave && !practice ? '<button class="text-btn" id="rest-here">Save &amp; leave</button>' : '') +
        '<button class="text-btn" data-page="guide">Field guide</button><button class="text-btn" data-page="book">Grimoire</button>' +
        (practice ? '<button class="text-btn" id="end-practice">' +
          (practice.attempt.study ? "Back to fights" : practice.attempt.lesson ? "Leave lesson" : !practice.fromBook && ["build","road"].includes(practice.source?.phase) ? "Back to your shade" : "Back to practice") + '</button>' :
          trial ? '<button class="text-btn" id="exit-fork">Leave road practice</button>' :
          '<button class="text-btn" data-page="leave">Abandon run</button>') + '</div>' : '');
  }
  function battleStats() {
    const r = run.stats;
    return r.knells + ' Knell' + (r.knells === 1 ? '' : 's') + '  ·  ' +
      r.counters + ' counter' + (r.counters === 1 ? '' : 's') + '  ·  ' +
      r.deflections + ' reflected  ·  ' + r.severs + ' severed<br>' +
      r.snares + ' snared  ·  ' + r.saves + ' fires saved  ·  ' + r.stolen + ' stolen' +
      (r.shelters ? '  ·  ' + r.shelters + ' sheltered' : '');
  }
  // Towers move at dawn. Freeze their opening lanes and the counters
  // before the first shot, so a later move never rewrites an old report.
  let formations = [];
  function rememberDefenses() {
    const { x, y } = run.map.circle;
    const towers = run.towers.map(t => {
      const live = Cards.towerLive(run, t);
      const high = live.high, view = Procession.survey(run, t, live);
      const corner = (t.y < y ? "N" : "S") + (t.x < x ? "W" : "E");
      const site = high ? corner + " perch" : Cards.inside(run, t) ? "Ring" : corner + " floor";
      const lanes = view.lanes?.map(g => g.abbr) || [];
      if (view.thief) lanes.push("thief");
      const reach = view.haste != null ? "Haste ×" + view.haste : lanes.join(" + ") || "No outer lane";
      return { type:t.type, level:t.level, site, reach };
    });
    const watch = run.forecast.watch;
    const { damage, snares, saves, stolen } = run.stats;
    // The pack creates a separate set of counters at every dawn. Keep
    // the right one with its defense, including a night lost in battle.
    formations.push({ night:run.wave, towers, fire:watch && corners[watch.id], hunt:run.hunt?.counts,
      damage:{...damage}, snares, saves, stolen });
  }
  function defenseReport(i) {
    const start = formations[i], end = formations[i+1] || run.stats;
    const dealt = key => (end.damage[key] || 0) - (start.damage[key] || 0);
    const total = Object.keys(end.damage).reduce((sum, key) => sum + dealt(key), 0);
    const score = key => {
      const n = dealt(key), share = total > 0 ? pct(n / total) : "0%";
      return '<span class="dealt" style="--share:' + share + '">' + Math.round(n) + ' · ' + share + '</span>';
    };
    const fire = end.saves > start.saves ? " saved" : end.stolen > start.stolen ? " stolen" : "";
    let html = '<b>' + G.waveSpec(start.night).name + '</b> · ' +
      (start.fire ? start.fire + ' fire' + fire : 'Boss night') +
      '<div class="defense-row"><span>Chains<small>' + (end.snares - start.snares) +
      ' snared</small></span>' + score("Bell chain") + '</div>';
    for (const t of start.towers) {
      const card = G.CARD[t.type];
      html += '<div class="defense-row"><span>' + card.name + ' · Lv ' + t.level +
        '<small>' + t.site + ' · ' + t.reach + '</small></span>' +
        (t.type === "font" ? '<span>Support</span>' : score(card.name)) + '</div>';
    }
    html += '<small>Opening lanes and share of all damage. Healing, marks and slows also help.</small>';
    if (start.hunt) {
      const h = start.hunt, count = (n, label) => n + ' ' + label + (n === 1 ? '' : 's');
      html += '<div class="pack-report"><b>Hunting pack</b> · ' + count(h.pincer,'flanking run') + ' · ' +
        (h.seals ? count(h.seals, 'attempt') + ' to close an exit · ' : '') +
        count(h.screens,'attempted interception') + ' · ' + count(h.cuts,'attack') + ' aimed ahead · ' +
        count(h.ambushes,'ambush site') + ' chosen' +
        (h.flanks || h.rushes || h.feints ? '<br>Orders · Flank ×' + (h.flanks||0) +
          ' · Rush ×' + (h.rushes||0) + ' · Feint ×' + (h.feints||0) : '') +
        (h.reads ? '<br>The pack adjusted ' + count(h.reads,'attack') + ' to your recent sidesteps.' : '') +
        '</div>';
    }
    return html+RoadBook.page(run,start.night);
  }
  function grimoire() {
    let html = '<h2>Grimoire</h2><p>' + run.diff.name + ' · ' + run.map.name + ' · Seed ' + run.seed + '</p>';
    const p = run.player, live = Cards.knightLive(run);
    const status = {
      twin: (p.proj - 1) + ' side bolt' + (p.proj === 2 ? '' : 's') + ' at ' + pct(p.sidePower) + ' damage.',
      chill: pct(p.chillSlow) + ' slow for ' + p.chillSecs + 's.',
      storm: pct(p.stormPower) + ' chain damage every ' + p.stormEvery + ' hits.',
      ward: (p.shieldCd > 0 ? 'Ready in ' + Math.ceil(p.shieldCd) + 's.' : 'Ready.') + ' Blocks a hit every ' + p.shieldMax + 's.',
      brand: 'Up to +' + pct(p.brand) + ' bolt damage at low HP.',
      thorns: p.thorns + ' damage to nearby enemies when hurt.',
      candle: p.revive ? 'Ready. Revive at ' + pct(p.revive) + ' HP.' : 'Spent.',
      draught: p.wrath ? '+' + pct(p.wrath) + ' damage tonight.' : 'Spent.',
      seal: run.bonusLuck ? '+' + run.bonusLuck + ' luck on the next pack.' : 'Spent.',
      vial: 'Consumed on opening.',
    };
    html += '<div class="ledger">Bolt damage ' + Math.round(live.dmg) + '  ·  ' + live.rate.toFixed(2) + ' volleys/s  ·  ' + p.proj + ' bolt' + (p.proj > 1 ? 's' : '') + '  ·  ' + p.pierce + ' pierce<br>' +
      pct(p.critC) + ' crit  ·  ' + pct(p.critM) + ' crit damage  ·  ' + p.speed + ' speed  ·  ' + p.collectR + ' reach<br>' +
      p.regen + ' HP/s  ·  ' + Math.round(live.dash) + ' dash damage  ·  ' + p.dashDelay + 's cooldown<br>' +
      battleStats() + '</div>';
    if (run.road) html+=RoadBook.chronicle(run) + RoadBook.register();
    if (run.hunt) {
      const h = run.hunt.counts;
      html += '<h3>The hunt</h3>' +
        '<p>The pack trained against the ParticleGAN knight. Copper fangs mark flankers. Gold fangs mark hunters guarding a thief. Fog or stone breaks their view.</p>';
      if (run.road && (run.wave >= 2 || run.road.current?.site.night >= 2)) {
        html += '<p>Watch their eyes. Two steel notes and an amber glint mean a flank. A low horn and red eyes mean a rush. A whisper and ice blue eyes mean a feint. Look below the field for a way out.</p>';
        const call = run.hunt.call;
        if (call) html += '<p><strong>' + call.name + '</strong> · ' + call.hint + '.</p>';
      }
      if (h) {
        const m = run.hunt.memory;
        if (m.samples >= 2 && Math.abs(m.side) > .27 && h.reads)
          html += '<p>The dead have learned your sidestep. Try crossing the next warning in the opposite direction.</p>';
      }
    }
    if (formations.length) {
      html += '<section class="defense-report"><label>Defenses<select id="report-night">' +
        formations.map((f,i) => '<option value="' + i + '">' + "Night " + f.night + '</option>').reverse().join("") +
        '</select></label><button id="report-echo" class="text-btn" hidden></button><div id="report-detail" aria-live="polite">' + defenseReport(formations.length-1) + '</div></section>';
    }
    if(run.road)html+=RoadBook.approach();
    if(run.phase==="road")html+=RoadBook.passage(run);
    else{
    const { watch, busy, breaches }=run.forecast;
    html += '<h3>Night ' + run.forecast.night + ' · ' + G.waveSpec(run.forecast.night).name + '</h3>' +
      '<p>' + G.waveSpec(run.forecast.night).tip + '</p><div class="ledger">' +
      busy.map(g=>'<b>' + g.name + ' ' + g.total + '</b> · ' + Object.entries(g.types).map(([k,n])=>
        G.ENEMIES[k].name + ' ×' + n).join(', ') + (g.elite ? ' · ' + g.elite + ' elite' : '')).join('<br>') +
      '<br>' + breaches + ' rise inside the cathedral.' +
      (watch ? ' The ' + (watch.armored ? 'armored ' : '') + 'thief flies ' + directions[watch.id] +
        ' at ' + fmt(watch.arrive/60) + '.' : '') + '</div>';
    }
    const threats = Object.entries(run.stats.received).sort((a,b) => b[1] - a[1]);
    if (threats.length) {
      html += '<div class="threats"><b>Most damage taken this run</b><br>' +
        threats.slice(0,3).map(([name,hp]) => name + ' ' + hp).join('  ·  ') + '</div>';
    }
    if (!run.collection.length) html += '<p>Open your first pack to start your collection.</p>';
    html += '<div class="inventory">';
    for (const [id, n] of Object.entries(run.owned)) {
      const def = G.CARD[id], best = Math.max(...run.collection.filter(c => c.id === id).map(c => c.rarityIdx));
      const t = Cards.item(run, id);
      const stats = t && (t.body ? Cards.towerLive(run, t) : Cards.towerStats(t));
      html += '<div><img src="' + def.art + '" alt=""><span><b style="color:' + G.RARITIES[best].color + '">' + def.name + (t ? ' · Lv ' + t.level : n > 1 ? ' ×' + n : '') +
        '</b><small>' + (t ? Cards.towerLabel(t, stats) + '<br>' + Cards.towerReach(stats) + '<br>Lv 4 · ' + G.TRAITS[id] : status[id] || def.blurb) + '</small></span></div>';
    }
    html += '</div><h3>Synergies</h3>';
    for (const syn of G.SYNERGIES) {
      const active = run.active.has(syn.id);
      html += '<div class="combo' + (active ? ' live' : '') + '"><b>' + (active ? '✦ ' : '') + syn.name + '</b> · ' +
        syn.needs.map(id => run.owned[id] ? '<strong>' + G.CARD[id].name + '</strong>' : G.CARD[id].name).join(" + ") + '<small>' + syn.desc + '</small></div>';
    }
    if (journal.length) html += '<h3>Chronicle</h3><div class="journal">' + journal.map(j => '<p>' + j.msg + '</p>').join("") + '</div>';
    return html;
  }
  // An input log belongs only to this visit. Never write it into a
  // campaign checkpoint or turn a practice night into a new campaign.
  function bindMemories() {
    const choose=$("report-night"), button=$("report-echo");
    const selectedTape=()=>memories.get(formations[Number(choose.value)].night);
    function selected() {
      const record=selectedTape();
      button.hidden=!record?.first || !!practice || dawn.open ||
          !["build","road","win","over"].includes(run.phase);
      if(!button.hidden)text("report-echo","Practice night "+record.night+
        (record.first.lost && record.first.won ? " · Fire stolen" : ""));
    }
    choose.onchange=()=>{ $("report-detail").innerHTML=defenseReport(Number(choose.value)); selected(); };
    selected();
    button.onclick=()=>{
      const tape=selectedTape();
      if(button.hidden||!tape?.first||practice)return;
      const value=choose.value, top=menu.scrollTop;
      const onMap=pilgrimage.open, side=$("road-side");
      const shelf={
        exit() {
          showMenu("book");
          const index=$("report-night");
          index.value=value;index.onchange();
          $("report-echo").focus({preventScroll:true});
          menu.scrollTop=top;
        },
        leave() {
          const y=side.scrollTop;
          if(onMap)pilgrimage.close();
          return ()=>{
            if(onMap){ pilgrimage.showModal(); side.scrollTop=y; }
            inspectNight().open(tape,null,shelf);
          };
        },
      };
      menu.close();
      inspectNight().open(tape,null,shelf);
    };
  }
  function showMenu(page = "settings", leaf = {}) {
    if (coda) return;
    const parent = dawn.open ? "dawn" : end.open ? "results" : run?.phase === "pack" ? "the pack" : "";
    if (parent && page !== "book" && page !== "folio") return;
    if (run?.phase === "dying" || (run?.phase === "pack" && ($("pack-book").hidden || $("pack-modal").dataset.state !== "ready"))) return;
    clearInput(); menuPage = page; menu.dataset.page = page;
    const body = $("menu-content");
    const contents = { guide, settings: settingsContent, book: grimoire, records: recordContent,
      folio: () => '<div id="living-book"></div>',
      forge: () => RoadForge.show(run,settings.hints),
      replace: () => '<h2>Take a new road?</h2><p>This will replace your saved ' + G.DIFFS[difficulty].name + ' journey on this device.</p><button id="start-over" class="text-btn">Start a new journey</button>',
      leave: () => '<h2>Abandon the vigil?</h2><p>This run will end. The seed is ' + run.seed + '.</p><button id="abandon" class="text-btn">End run and return to the menu</button>' };
    body.innerHTML = contents[page]() + '<button class="primary" id="resume">' +
      (parent ? "Back to " + parent : page === "leave" ? "Keep playing" : run ? "Resume" : "Back") + '</button>';
    $("resume").onclick = () => menu.close();
    if ($("read-living")) $("read-living").onclick = () => showMenu("folio",{ from:page });
    if (page === "folio") {
      const road = pilgrimage.open && !practice && !trial ? run?.road : null;
      RoadBook.read();
      RoadFolio.render($("living-book"), RoadBook, road, leaf.at, id => {
        menu.close();
        atlas.pin(id);
      });
      if (leaf.from) {
        text("resume", leaf.from === "book" ? "Back to Grimoire" : "Back to Records");
        $("resume").onclick = () => {
          showMenu(leaf.from);
          $("read-living")?.focus();
        };
      } else text("resume","Back to the road");
    }
    if (onRoad && page === "guide") primer.guide(!run);
    if (page === "forge") {
      text("resume","Back to building");
      RoadForge.bind(body,run,t => {
        if (!menu.open || run.phase!=="build") return;
        menu.close(); boost(t);
        cv.focus({ preventScroll:true });
      },t => {
        menu.close(); ui.selected = null; select(t);
      },() => {
        if (!menu.open || run.phase !== "build" || run.freePacks || run.ashes < run.packCost) return;
        menu.close(); openPack();
      });
    }
    if (page === "book" && formations.length) bindMemories();
    if (page === "settings") {
      if ($("end-practice")) $("end-practice").onclick = leavePractice;
      if ($("exit-fork")) $("exit-fork").onclick = trial.controls.leave;
      if ($("rest-here")) $("rest-here").onclick = () => { saveRoad(); mainMenu(); };
      if ($("see-atlas")) $("see-atlas").onclick = () => { menu.close(); showRoad(true); };
      if (!run) $("setting-journey").onchange = $("setting-classic").onchange = ev => {
        if (ev.target.id === "setting-journey" && ev.target.checked) $("setting-classic").checked = false;
        if (ev.target.id === "setting-classic" && ev.target.checked) $("setting-journey").checked = false;
        onRoad = $("setting-journey").checked;
        $("road-settings").hidden = !onRoad;
        horde = $("setting-classic").checked ? "classic" : "hunt";
        const url = new URL(location.href);
        if (onRoad) url.searchParams.delete("journey");
        else url.searchParams.set("journey","0");
        if (horde === "classic") url.searchParams.set("horde", "classic");
        else url.searchParams.delete("horde");
        try { history.replaceState(null, "", url.href); } catch { /* Direct file playback. */ }
        selectDiff(difficulty);
      };
      if ($("setting-race")) $("setting-race").onchange = ev => enterRace(ev.target.checked);
      if ($("setting-steps")) $("setting-steps").onchange = ev => setSteps(ev.target.checked);
      if ($("setting-hints")) $("setting-hints").onchange = ev => {
        settings.hints = ev.target.checked;
        saveSettings();
        if (run?.phase==="build") buildPanel();
      };
      GrimSettings.bind(settings, key => {
        if (key === "subdued") layerView?.();
        if (run || !$("options-audio").inert) soundtrack.open();
        saveSettings();
      }, soundtrack);
      for (const btn of body.querySelectorAll("button[data-page]")) btn.onclick = () => showMenu(btn.dataset.page);
    } else if (page === "records") {
      $("seed-form").onsubmit = e => {
        e.preventDefault();
        const seed = Number($("seed").value);
        if (seed > 0xffffffff) { $("seed").setCustomValidity("Use a number from 0 to 4294967295"); $("seed").reportValidity(); return; }
        startingSeed = seed; selectDiff(difficulty); menu.close();
      };
      $("seed").oninput = () => $("seed").setCustomValidity("");
    } else if (page === "leave") $("abandon").onclick = () => { saveRoad(true); mainMenu(); };
    else if (page === "replace") $("start-over").onclick = () => start(startingSeed);
    if (!menu.open) menu.showModal();
    menu.scrollTop = 0; music();
  }
  // Opening the modal clears input. Its close event can arrive a frame
  // after play has resumed, by which time a fresh dodge may be waiting.
  menu.addEventListener("close", () => { resetClock(); music(); });
  $("close-menu").onclick = () => menu.close();
  $("title-settings").onclick = $("btn-pause").onclick = () => showMenu();
  $("btn-guide").onclick = $("run-guide").onclick = () => showMenu("guide");
  $("btn-records").onclick = () => showMenu("records");
  for (const id of ["btn-book","pack-book","dawn-book","end-book"]) $(id).onclick = () => showMenu("book");
  $("diff-vigil").onclick = () => selectDiff("vigil");
  $("diff-torment").onclick = () => selectDiff("torment");
  $("btn-start").onclick = () => savedRoad()?.info.figures.packsOpened ? showMenu("replace") : start(startingSeed);
  $("btn-title").onclick = mainMenu;
  $("btn-again").onclick = () => start();
  $("btn-same").onclick = () => start(run.seed);
  $("btn-share").onclick = async () => {
    const url = new URL(location.href);
    url.search = new URLSearchParams({seed:run.seed, mode:run.difficulty});
    if (query.has("art")) url.searchParams.set("art",query.get("art"));
    if (!run.road) url.searchParams.set("journey","0");
    else if (racing) url.searchParams.set("race","1");
    if (run.horde === "classic") url.searchParams.set("horde", "classic");
    url.hash = "";
    try {
      await navigator.clipboard.writeText(url.href);
      text("btn-share", "Link copied");
    } catch {
      const fallback = $("share-fallback");
      fallback.hidden = false; fallback.value = url.href; fallback.select();
    }
  };
  for (const b of document.querySelectorAll(".sound-toggle")) b.onclick = mute;
  for (const dialog of [dawn, end]) dialog.oncancel = e => e.preventDefault();

  // Builder -------------------------------------------------------------
  const corners = ["NW","NE","SW","SE"];
  const directions = ["northwest","northeast","southwest","southeast"];
  const hearths = Array.from({length:4}, () => {
    const coal=document.createElement("i");
    coal.innerHTML=icon("flame"); $("coals").appendChild(coal);
    return coal;
  });
  function raid() {
    const watch=run.forecast.watch;
    if (!watch || run.phase !== "wave" || !run.lights[watch.id] || run.protected) return "";
    const corner=corners[watch.id];
    if (run.thief?.stealAt) return corner + " fire  ·  " + ((run.thief.stealAt-run.tick)/60).toFixed(1)+"s";
    if (run.thief) return "Defend " + corner + "  ·  " + (run.thief.armor ? "Iron thief" : "Flame thief");
    if (run.tick>=watch.from && run.tick<watch.arrive) return corner + " thief  ·  " + Math.ceil((watch.arrive-run.tick)/60) + "s";
    return "";
  }
  function forecast() {
    const wave = run.wave + Number(run.phase === "build" || run.phase === "pack");
    const night = G.waveSpec(wave);
    text("phase-title", (run.phase === "wave" ? "Night " : "Prepare for night ") + wave);
    text("night-name", run.road ? run.map.name : night.name);
    $("road-return").hidden=!run.road || run.phase!=="build";
    $("app").classList.toggle("pilgrim",!!run.road);
    $("night-road").innerHTML = G.NIGHTS.map((item, i) => '<i class="' +
      (i < wave - 1 ? "cleared" : i === wave - 1 ? "current" : "") + (item.boss ? " boss" : "") + '"></i>').join("");
    const drowned = nightEntry && wave === 1 && !practice;
    text("omen-name", drowned ? "The Drowned Nave" : run.omen.name);
    text("omen-text", drowned ? "Something is moving under the floor." : run.omen.desc);
    text("phase-text", drowned ? "The tide comes in through the keyholes." : run.road?.current.band.length ? "Cross a red cord to free your tower." : night.tip);
    const { watch, busy, breaches, doors, first }=run.forecast;
    const counts=busy.map(g=>(busy.length > 3 ? g.abbr : g.name)+" "+g.total).join("   ·   ");
    text("routes",counts + (breaches ? "   +   " + breaches + " inside" : ""));
    $("routes").title=busy.map(g=>g.name+" — "+Object.entries(g.types)
      .map(([k,v])=>v+" "+G.ENEMIES[k].name).join(", ")).join("\n");
    const tactic=run.road?.current.raid;
    text("watchword",tactic ?
      RoadRaid.names[tactic.form]+" · "+doors[watch.edge].abbr+" thief "+fmt(watch.arrive/60)+" → "+corners[watch.id]+" fire" : watch ?
      (watch.armored ? "Armored thief " : "Thief at ") + fmt(watch.arrive/60) + "  ·  Guard " + corners[watch.id] + " fire" :
      G.ENEMIES[night.boss].name + "  ·  " + doors[first].abbr + " " + fmt(night.entry));
    $("watchword").title=run.road ? RoadTimetable.intent(run.road.current) : night.tip;
  }
  function setContext(message) {
    text("context", message);
  }
  function inspectGround() {
    const {mouse:m,selected:t,barrier}=ui;
    let note="",lure=false;
    if(m.inside && barrier && ui.chainPreview) {
      const at=ui.chainPreview(Cathedral.col(m.x),Cathedral.row(m.y));
      if (at) {
        lure=at.intercept;
        const when=run.forecast.watch?.arrive/60 || 12;
        note="Est. "+at.catches.toFixed(1)+" catches  ·  "+Math.round(100*at.stock)+"% wall HP at "+when+"s";
      }
    }
    if(m.inside && !barrier) {
      const gate=run.forecast.busy.find(g=>Math.hypot(m.x-g.x,m.y-g.y)<56);
      if(gate) {
        note=gate.name+"  ·  "+fmt(gate.first/60)+"  ·  "+gate.total+" foes";
        if(gate.elite)note+="  ·  "+gate.elite+" elite";
      } else if(t) {
        const at=GrimCrossing.snap(run,t,{x:Math.round(m.x),y:Math.round(m.y)},ui.hints);
        if(!run.towerError(t,at.x,at.y)) {
          const site={...t,x:at.x,y:at.y};
          const view=Procession.survey(run,site,Cards.towerLive(run,site));
          if(view.haste!=null)note="Hastes "+view.haste+" nearby tower"+(view.haste===1?"":"s");
          else {
            const names=view.lanes.map(g=>g.abbr);
            if(view.thief){ names.push("thief"); lure=true; }
            note=names.length ? "Covers  ·  "+names.join(" + ") : "No outer lanes in range";
          }
          if (run.map.field?.kind==="echo" && run.map.field.contains(site)) note="Echo +25%  ·  "+note;
        }
      }
    }
    if (!note && m.inside && !barrier && run.road && run.map.fog(m.x,m.y))
      note="Grave fog  ·  Lose the hunt. Foes can hide here too.";
    $("context").classList.toggle("covering",!!note);
    $("context").classList.toggle("lure",lure);
    setContext(note || ui.buildNote);
  }
  function setPost() {
    ui.selected=run.hand[0] || null; ui.mouse.inside=false;
  }
  function findPost() {
    if (!inGame() || !settings.hints || !run.road || run.phase!=="build" || !(ui.selected || ui.barrier)) return;
    const chosen=ui.selected;
    if(!atlas.find(run,chosen,arena.scenery,()=>{
      if (ui.barrier) { toast("Chain set"); ui.barrier=false; }
      setPost(); saveRoad(); buildPanel(); updateHUD();
      cv.focus({preventScroll:true});
    }))toast(ui.barrier ? "No open chain" : "No open post");
    else clearInput();
  }
  $("find-post").onclick=findPost;
  function select(t) {
    ui.selected = ui.selected === t ? null : t; ui.barrier = false;
    ui.mouse.inside = false;
    buildPanel(); updateHUD();
    cv.focus({ preventScroll: true });
  }
  function inspect() {
    const t = ui.selected, box = $("inspect");
    if (ui.barrier) {
      box.innerHTML = "<p>Chain to a nearby tower across a route. The first chain takes ⅓ of a thief’s health. Tap a new wall to reclaim it.</p>";
    } else if (t) {
      const rarity = G.RARITIES[t.rarityIdx], stats = t.body ? Cards.towerLive(run, t) : Cards.towerStats(t);
      const cost = G.PACK.upgradeCosts[t.level - 1];
      box.innerHTML = '<div class="inspect-row"><b style="color:' + rarity.color + '">' + G.CARD[t.type].name +
        '</b><span>Lv ' + t.level + '</span></div><p>' + Cards.towerLabel(t, stats) + '</p>' +
        '<small class="trait' + (t.level >= G.PACK.traitLevel ? ' active' : '') + '">Lv 4 · ' + G.TRAITS[t.type] + '</small>';
      if (t.body && cost) {
        const b = document.createElement("button");
        b.className = "action upgrade";
        b.innerHTML = run.road ? 'Upgrade · '+cost+' ash <kbd>U</kbd>' : 'Overcharge ' + icon("flame") + cost + '<kbd>U</kbd>';
        b.disabled = run.ashes < cost;
        b.onclick = () => boost(t);
        const next = Cards.towerLive(run, { ...t, level: t.level + 1 });
        b.title = "Next level · " + Cards.towerLabel(t, next);
        box.appendChild(b);
      }
    } else if (run.freePacks) {
      box.innerHTML = '<p>' + (!run.wave ? 'Red arrows show the attack. The thief follows gold. Keep one of the four fires lit.' :
        run.forecast.watch?.armored ? 'Armor halves damage. Cross the gold path with a chain, or dash through the thief.' : G.waveSpec(run.wave+1).tip) + '</p>';
    } else {
      const costs = run.towers.map(t => G.PACK.upgradeCosts[t.level - 1]).filter(Boolean);
      const min = Math.min(...costs);
      if (run.road && !run.hand.length && run.ashes >= min) {
        box.innerHTML = '<button class="action" id="forge-open">Upgrades from ' + min + ' ash <kbd>U</kbd></button>';
        $("forge-open").onclick = () => showMenu("forge");
        return;
      }
      box.innerHTML = '<p>' + (run.freeBarriers && !run.wave ? 'Set a free barricade. Stretch its chain from your tower across a route.' : run.ashes >= min ? 'Select a lit tower to overcharge it from ' + min + ' ash. Moving it is free.' :
        'Select any tower to move it for free.' + (costs.length ? (run.road ? ' Upgrade from ' : ' Overcharge from ') + min + ' ash.' : ' All towers at maximum level.')) + '</p>';
    }
  }
  function buildPanel() {
    arena.prepare();
    $("app").dataset.phase = "build";
    $("build-panel").hidden = false; $("fight-panel").hidden = true; $("touch-controls").hidden = true;
    forecast();
    const free = run.freePacks > 0, cost = run.packCost;
    const available = free || run.ashes >= cost;
    $("btn-pack").disabled = !available; $("pack-wrap").classList.toggle("waiting", free);
    text("pack-btn-label", free ? "Open free pack" + (run.freePacks > 1 ? " ×" + run.freePacks : "") : "Buy pack · " + cost + " ash");
    const info = run.packsThisBuild >= 2 ? "Foil · +1 rarity" : run.bonusLuck ? "Gilded · +" + run.bonusLuck + " luck" : "Keep one";
    text("pack-info", available ? (G.PACK.cardsPerPack + run.bonusCards) + " cards · " + info : (cost - run.ashes) + " more ash needed");
    text("tower-count", run.towers.length + " / " + G.PACK.maxFieldTowers);
    const hand = $("hand"); hand.replaceChildren();
    for (const tower of [...run.towers, ...run.hand]) {
      const el = document.createElement("button");
      el.className = "slot" + (ui.selected === tower ? " selected" : "") + (tower.body ? "" : " held");
      el.style.setProperty("--rc", G.RARITIES[tower.rarityIdx].color);
      el.title = G.CARD[tower.type].name + (tower.body ? " · level " + tower.level : " · ready to place");
      el.setAttribute("aria-label", el.title);
      el.setAttribute("aria-pressed", String(ui.selected === tower));
      el.innerHTML = '<img src="' + G.CARD[tower.type].art + '" alt=""><b>' + (tower.body ? tower.level : "+") + '</b>';
      const sketch = window.RoadSketches?.[G.CARD[tower.type].art];
      if (sketch) el.style.setProperty("--ink", 'url("' + sketch.url + '")');
      if (tower.body && run.ashes >= G.PACK.upgradeCosts[tower.level - 1]) el.classList.add("affordable");
      el.onclick = () => select(tower); hand.appendChild(el);
    }
    while (hand.childElementCount < G.PACK.maxFieldTowers) {
      const el = document.createElement("span"); el.className = "slot empty"; el.innerHTML = icon("tower");
      hand.appendChild(el);
    }
    const chains=ui.barrier && RoadChains.ready && run.towers.length &&
      run.map.barriers.length<G.TERRAIN.barrierMax && (run.freeBarriers || run.ashes>=G.TERRAIN.barrierCost);
    ui.chainPreview=chains && run.road && settings.hints ? RoadChains.preview(run) : null;
    $("find-post").hidden=!(run.road && settings.hints && (chains || (ui.selected && !ui.barrier)));
    $("find-post").setAttribute("aria-label",ui.barrier?"Scout chains":"Scout tower positions");
    $("find-post").querySelector("use").setAttribute("href",ui.barrier?"#i-wall":"#i-tower");
    ui.hints = run.road && settings.hints && ui.selected ? RoadCouncil.advise(run,ui.selected) : [];
    ui.stakes = ui.barrier ? GrimCrossing.stakes(run) : [];
    inspect();
    const begin = $("btn-begin");
    begin.disabled = free || !!run.hand.length || !!run.choices.length;
    begin.innerHTML = "Begin night " + (run.wave + 1) + icon("moon");
    $("begin-wrap").classList.toggle("watched", !begin.disabled);
    const flight = run.forecast.busy.some(d => d.types.wraith && d.total === d.types.wraith + (d.types.thief || 0));
    const legend = ["Red arrows · ground"];
    if (flight) legend.push("Blue arrows · wraiths");
    if (run.forecast.watch) legend.push("Gold · thief");
    legend.push("Perch · +30% reach over walls");
    text("control-note", legend.join("     /     "));
    if (ui.barrier) {
      const fresh = run.map.barriers.some(b=>b.fresh);
      ui.buildNote=ui.stakes.length ? "Gold studs  ·  Chain the thief" :
        fresh ? "Tap a new wall to reclaim it" :
        run.towers.length && run.forecast.watch ? "Move a tower to reach the thief" : "Cross a route with the chain";
    }
    else if (ui.selected) ui.buildNote=ui.selected.body ? (ui.selected.level >= G.PACK.towerLevelCap ? "Maximum level · Select new ground" : run.road ? "Select new ground or upgrade" : "Select new ground or overcharge") : "Ring +" + pct((run.reward === "blood" && ui.selected.type!=="font" ? G.WORLD.blood : G.WORLD.consecration)-1) + " power  ·  Perch +30% reach";
    else if (run.hand.length) ui.buildNote="Select your unplaced tower";
    else if (free) ui.buildNote=run.wave ? "Choose a card before night " + (run.wave + 1) : "Choose your first tower";
    else if (run.freeBarriers && run.map.barriers.length<G.TERRAIN.barrierMax) ui.buildNote="Free chain  ·  Cross a lane";
    else ui.buildNote=run.wave ? "Ready for night " + (run.wave + 1) : (touch.matches ? "Drag to move · Auto-fire" : "WASD to move · Auto-fire · Space to dash");
    if (ui.hints.length) {
      ui.buildNote = "Try a spot  ·  " + (ui.hints[0].icon==="heart" ? "Heart for healing" :
        (ui.hints.length===2 ? "Skull for crowds  ·  Flame for thief" : "Skull for crowds"));
    }
    inspectGround();
  }
  function boost(t) {
    if (!t?.body) return;
    if (!run.upgrade(t)) return toast(t.level === G.PACK.towerLevelCap ? "Maximum level" : "Not enough ash");
    saveRoad(); ui.selected = t; ui.mouse.inside = false;
    toast(G.CARD[t.type].name + " · level " + t.level + (t.level === G.PACK.traitLevel ? " · " + G.TRAITS[t.type] : ""));
    buildPanel(); updateHUD();
  }
  function toggleBarrier() {
    if (!run || coda || !["build","wave"].includes(run.phase) || $("btn-barrier").disabled) return;
    if (takeControl()) return;
    ui.selected = null; ui.barrier = !ui.barrier;
    if (enamelArt && run.phase === "wave") arena.render(run,ui);
    if (run.phase === "build") buildPanel();
    updateHUD(); cv.focus({ preventScroll: true });
  }
  function onFloor(spot) {
    if (!run || menu.open || dawn.open) return;
    const x = spot.x, y = spot.y;
    if (ui.barrier) {
      const c = Cathedral.col(x), r = Cathedral.row(y);
      if (run.reclaim(c,r)) toast("Barricade reclaimed");
      else if (!(run.phase === "wave" && echo && !practice ? echo.raise(c,r) : run.raise(c, r))) return toast(run.barrierError(c, r));
      else {
        const link = run.wires.find(l=>l.wall.c===c && l.wall.r===r);
        toast(link ? (run.phase==="build" && Procession.intercept(link,run.forecast.watch) ?
          "Chain across the thief’s path" : "Chain set  ·  " + G.CARD[link.source.type].name) : "Barricade raised  ·  No chain");
      }
      ui.barrier = false;
    } else if (run.phase === "build") {
      const existing = run.towers.find(t => Math.hypot(t.x - x, t.y - y) < 32);
      if (existing && (!ui.selected || ui.selected.body)) return select(existing);
      const tower = ui.selected;
      if (!tower) return;
      const at=GrimCrossing.snap(run,tower,{x:Math.round(x),y:Math.round(y)},ui.hints);
      if (!run.place(tower, at.x, at.y)) return toast(run.towerError(tower, at.x, at.y));
      setPost();
    }
    if (run.phase === "build") { saveRoad(); buildPanel(); }
    updateHUD();
  }
  function openPack() {
    if (!run || menu.open || dawn.open || run.phase !== "build") return;
    if (pack.open(run)) { ui.selected = null; ui.barrier = false; clearInput(); updateHUD(); }
  }
  function startWave() {
    if (!run || menu.open) return;
    saveRoad();
    const sealed = run.road && run.checkpoint();
    if (!run.begin()) return;
    echo = sealed ? RoadEcho.remember(sealed,run) : null;
    if(echo) memories.set(echo.night,echo);
    rememberDefenses();
    enterWave();
  }
  function enterWave() {
    // The same floor moves from the workbench into the combat layout.
    // Measure the canvas itself, including any scroll on a short screen.
    const from = !practice && !settings.reduced && cv.getBoundingClientRect();
    $("find-post").hidden=true;
    ui.nativeSize = false;
    samples = late = elapsed = 0;
    sidestepsRead = 0;
    lastRead = -Infinity;
    ui.selected = null; ui.barrier = false;
    showSteps();
    clearInput(); resetClock(); $("app").dataset.phase = "wave";
    $("toast").classList.remove("show");
    $("build-panel").hidden = true; $("fight-panel").hidden = false;
    $("touch-controls").hidden = false;
    forecast(); music(); updateHUD();
    text("control-note", run.road ? "WASD / Arrows to move  ·  Hold to aim  ·  E for Knell  ·  H for the Double  ·  P to pause" :
      "WASD / Arrows to move  ·  Hold to aim  ·  E / Right click for Knell  ·  P to pause");
    cv.focus({ preventScroll: true }); window.scrollTo(0,0);
    if (!from?.width || !$("stage").animate) return;
    const to = cv.getBoundingClientRect();
    if (!to.width) return;
    const dx = from.left - to.left + (from.width - to.width) / 2;
    const dy = from.top - to.top + (from.height - to.height) / 2;
    // In portrait the stage may already be in place. Just fade the plans.
    const shift = dx || dy || from.width !== to.width;
    const transform = shift ? `translate(${dx}px,${dy}px) scale(${from.width / to.width})` : "none";
    opening = $("stage").animate([{ transform }, { transform: "none" }],
      { duration: shift ? 560 : 340, easing: "cubic-bezier(.32,0,.25,1)" });
    ui.planAlpha = 1;
  }
  $("btn-pack").onclick = openPack;
  $("btn-begin").onclick = startWave;
  $("btn-barrier").onclick = toggleBarrier;

  // HUD and the transitions at dawn ------------------------------------
  let sidestepsRead = 0, lastRead = -Infinity;
  // The bottom line is also visible on phones in landscape, where there
  // is no room for the side panel. Give committed attacks first refusal.
  function warning(ready) {
    const p = run.player;
    if (run.peal && !run.peal.passed) {
      if (GrimRitual.sheltered(run)) return ["Sheltered", "Stay in cover until the wave passes"];
      return ["Funeral wave", GrimRitual.arrival(run) < .55 && p.dashCd <= dashBuffer ?
        "Dash through the burning rim" : "Hide behind stone or dash through"];
    }
    if (run.hands.length) {
      const cut = p.dashCd <= dashBuffer && run.hands.some(h =>
        h.tick - run.tick <= G.BEAT && GrimRitual.distanceToReach(h,p) < h.width + 160);
      const ring = ready && run.hands.some(h => GrimRitual.distanceToReach(h,p) <= h.width + G.KNELL.radius);
      if (cut) return ["Sever now", "Dash across the lane to sever"];
      if (ring) return ["The Grasp", "Leave the red lane or ring the Knell"];
      return ["The Grasp", "Stay clear of the red lane"];
    }
    const slam = run.blasts.find(b => b.kind === "slam");
    if (slam) return ["Hammer falling", "Get outside the hammer ring"];
    const bell = run.blasts.find(b => b.kind === "chorus");
    if (bell) {
      const side = bell.y < 100 ? "North" : bell.x > 850 ? "East" : bell.y > 540 ? "South" : "West";
      return [side + " bell", side + " bell · Sidestep the lines"];
    }
    if (run.boss?.volley) return ["Volley incoming", "Volley · Slip between the lines"];
    if (run.blasts.some(b => b.kind === "toll")) return ["Bell toll", "Step out of the red rings"];
  }
  function updateHealth(p) {
    $("app").classList.toggle("wounded", p.hp <= p.maxHp * .32);
    $("hp-fill").style.width = pct(p.hp / p.maxHp);
    text("hp-text", Math.ceil(p.hp) + " / " + p.maxHp);
  }
  function updateHUD() {
    const p = run.player, fighting = run.phase === "wave", build = run.phase === "build" || run.phase === "pack";
    const night = Math.min(10, run.wave + Number(build));
    updateHealth(p);
    text("hud-wave", night); text("hud-kills", run.kills);
    text("hud-ashes", run.ashes); text("hud-time", fmt(run.time));
    const fires=run.lights.filter(Boolean).length;
    text("fire-count",fires+"/4");
    const threat=raid();
    for(const [i,coal] of hearths.entries()) {
      coal.classList.toggle("out",!run.lights[i]);
      coal.classList.toggle("marked",!!threat && i===run.forecast.watch.id);
    }
    const fireInfo=fires+" of 4 braziers lit. "+(fires===1?"Last fire!":"Keep at least one burning.");
    $("fires").classList.toggle("last",fires<=1);
    if ($("fires").title !== fireInfo) {
      $("fires").setAttribute("aria-label",fireInfo);
      $("fires").title=fireInfo;
    }
    $("boss-bar").hidden = !run.boss || !fighting;
    if (run.boss) {
      text("boss-name", G.ENEMIES[run.boss.type].name);
      $("boss-fill").style.width = pct(run.boss.hp / run.boss.maxHp);
      // Announce the boss once. Keep the north aisle clear for dodges
      // and the answering bell during the second chorus.
      $("boss-bar").classList.toggle("slim", $("wave-banner").classList.contains("show") || p.y < 132 ||
        (run.boss.type === "vesper" && run.boss.enraged) || run.boss.y < 95);
    }
    const dashText = p.dashCd > 0 ? (Math.ceil(p.dashCd * 10) / 10).toFixed(1) + "s" : "Dash";
    for (const id of ["btn-dash","touch-dash"]) {
      const btn = $(id);
      btn.disabled = !fighting || p.dashCd > dashBuffer;
      btn.style.setProperty("--charge", pct(1 - p.dashCd / p.dashDelay));
      if (btn.querySelector("span").textContent !== dashText) btn.querySelector("span").textContent = dashText;
    }
    const k = run.knell, ready = GrimRitual.canToll(run);
    $("btn-knell").hidden = !fighting && run.phase !== "dying";
    for (const btn of [$("btn-knell"), $("touch-knell")]) {
      btn.disabled = !ready;
      btn.style.setProperty("--charge", pct(k.charge / G.KNELL.cost));
      btn.classList.toggle("ready", ready);
      const label = k.left ? "Echo ×" + k.left : k.charge === G.KNELL.cost ? "Knell" : pct(k.charge / G.KNELL.cost);
      const span = btn.querySelector("span");
      if (span.textContent !== label) {
        span.textContent = label;
        btn.setAttribute("aria-label", "Knell " + (label === "Knell" ? "charged" : label));
      }
    }
    const cost = run.freeBarriers ? "Free ×" + run.freeBarriers : G.TERRAIN.barrierCost + " ash";
    const watching = practice?.attempt.watching;
    text("barrier-label", watching ? "Take control" : ui.barrier ? "Cancel" : "Barricade · " + cost);
    const canReclaim = build && run.map.barriers.some(b => b.fresh);
    const canAdd = (run.freeBarriers || run.ashes>=G.TERRAIN.barrierCost) && run.map.barriers.length<G.TERRAIN.barrierMax;
    $("btn-barrier").disabled = (!build && !fighting) || !!run.choices.length || (!watching && !ui.barrier && !canReclaim && !canAdd);
    $("btn-barrier").setAttribute("aria-pressed", String(ui.barrier));
    const stats = Cards.knightLive(run);
    const html = [["Bolt", Math.round(stats.dmg)], ["Rate", stats.rate.toFixed(1) + "/s"], ["Volley", "×" + p.proj],
      ["Crit", pct(p.critC)], ["Speed", p.speed], ["Mend", p.regen.toFixed(1) + "/s"]]
      .map(([k,v]) => '<span>' + k + '<b>' + v + '</b></span>').join("");
    if ($("stats-bar").innerHTML !== html) $("stats-bar").innerHTML = html;
    text("consecration", Cards.inside(run, p) ? "Consecrated" : "");
    if (fighting) {
      const left = run.unspawned + run.pending.length + run.enemies.length;
      const total = left + (run.kills - run.stats.nights.reduce((sum, n) => sum + n.kills, 0));
      text("pressure", left + " remaining · " + fmt(run.waveTime));
      const fraction=pct(1 - left / Math.max(1, total));
      $("progress").style.width = fraction;
      text("night-caption",threat || (watching ? "Watching the double" : (practice && !practice.attempt.study ? "Practice " : "Night ") + night + "  ·  " + (run.road ? run.map.name : G.waveSpec(night).name)));
      $("battle-title").classList.toggle("raid",!!threat);
      $("siege").firstElementChild.style.width=fraction;
      text("left", left);
      const flame = run.beacon ? "Touch the golden flame · " + Math.ceil(run.beacon.t) + "s" :
        run.waveTime < G.waveSpec(night).duration * 0.34 ? "Watch for a golden brazier" : "Collect ash to strengthen your build";
      const alarm = warning(ready);
      const boss = run.boss || run.pending.find(g => g.boss);
      const portrait = p.hp < .4 * p.maxHp || run.hands.length ? "choir" : "knight";
      const face = settings.subdued ? "knight" : boss?.type || portrait;
      if ($("portrait").dataset.face !== face) $("portrait").dataset.face = face;
      const beat = Math.floor(run.tick / G.BEAT) % 4;
      for (let i = 0; i < 4; i++) {
        $("beat").children[i].classList.toggle("on", i === beat);
        $("pulse").children[i].classList.toggle("on", i === beat);
      }
      const signal = alarm ? alarm[0] : k.left ? "Echoes · " + k.left :
        ready ? "Knell ready" : "Knell · " + k.charge + " / " + G.KNELL.cost;
      text("meter-text", signal);
      $("meter").classList.toggle("urgent", !!alarm);
      let prompt = flame;
      if (nightEntry && run.wave === 1 && run.waveTime < 5) prompt = touch.matches ? "Keep one fire alive" : "Keep one fire alive  ·  Move with WASD";
      else if (run.wave === 1 && run.waveTime < 5) prompt = touch.matches ? "Drag to move · Dash through foes" : "WASD to move · Space to dash through foes";
      else if (!run.beacon && ready && !run.stats.knells && run.wave <= 2) prompt = touch.matches ? "Tap Knell to repel the horde" : "Press E to repel the horde";
      else if (!run.beacon && run.wave < 3) prompt = "Gather ash to recharge the Knell";
      else if (!run.beacon && night === G.NIGHTS.length) prompt = ready ? "Save the Knell for a volley" : "Gather ash to recharge the Knell";
      if (run.hunt && !run.beacon && !boss && run.waveTime > 5 && run.hunt.counts.pincer > 0 &&
          run.enemies.some(e => !e.hiddenNow && e.task === "cut" && run.tick-e.jobAt < 48))
        prompt = "Copper fangs · Watch your flank";
      // A real change of aim triggered by a remembered sidestep. Never
      // displace an urgent warning or cover a fresh dash at a brazier.
      if (run.hunt && run.hunt.counts.reads > sidestepsRead) {
        sidestepsRead = run.hunt.counts.reads;
        if (run.tick - lastRead >= 360) lastRead = run.tick;
      }
      if (!run.beacon && run.tick - lastRead < 98)
        prompt = "They read your dodge · Switch sides";
      const call = run.hunt?.call;
      if (call && !run.beacon && !k.left) prompt = call.name + "  ·  " + call.hint;
      if (run.road && run.map.fog(p.x,p.y)) prompt = "Grave fog  ·  They lost your trail";
      if (k.left && !run.aim) prompt = touch.matches ? "Steer with the stick · Touch a target" : "Hold left click to aim the echoes";
      if (threat) {
        const side=corners[run.forecast.watch.id];
        prompt = run.thief?.stealAt ? "Kill the thief  ·  " + threat :
          !run.thief ? "Thief coming  ·  Guard " + side :
          run.thief.armor ? "Dash through the thief to break its armor" :
          run.beacon ? "Touch the " + side + " flame to blast the thief" : "Kill the thief  ·  Guard " + side;
      } else if (run.protected && !run.beacon && run.tick-run.forecast.watch.arrive<240) {
        prompt = "Fire saved  ·  " + fires + " still lit";
      }
      if (!threat && run.road && !run.beacon && !k.left) prompt = RoadTimetable.returning(run) || prompt;
      if (!threat && run.cords?.length) {
        const {tower,home,elder} = run.cords[0];
        const company = elder && run.road.current.band.find(o=>o.id===home);
        prompt = company ? company.home + "  ·  Cross to cut the cord" :
          tower.bound ? "Cross the red cord to free " + G.CARD[tower.type].name : "Cross the red cord before it silences a tower";
      }
      if (alarm) prompt = alarm[1];
      setContext(ui.barrier ? (touch.matches ? "Tap a clear tile" : "Choose a tile · Esc to cancel") : prompt);
      $("context").classList.toggle("lit", !!run.beacon || ready || !!threat);
      $("context").classList.toggle("alarm", !!alarm && !ui.barrier);
      text("flame-status", threat || (run.beacon ? "Golden flame · +" + G.WORLD.beaconAsh + " ash, a blast across the floor and a fresh dash" :
        "Circle · +" + pct(G.WORLD.knightDamage - 1) + " bolt damage, +" + pct(G.WORLD.knightRate - 1) + " fire rate and half knockback"));
      $("flame-status").classList.toggle("lit", !!run.beacon);
      const boons = [];
      if (p.shieldMax) boons.push(p.shieldCd > 0 ? "Ward " + Math.ceil(p.shieldCd) + "s" : "Ward ready");
      if (p.revive) boons.push("Candle");
      if (p.wrath) boons.push("Wrath");
      if (["blood", "doors", "braziers", "bell"].includes(run.reward)) boons.push(G.REWARDS[run.reward].name);
      const combos = G.SYNERGIES.filter(syn => run.active.has(syn.id)).map(syn => syn.name);
      text("boon-items", boons.join("  ·  "));
      text("boon-pairs", combos.join("  ·  "));
      $("boons").hidden = !boons.length && !combos.length;
    } else {
      $("context").classList.remove("lit", "alarm");
      if (run.phase === "dying" && run.dying.t >= 1.5) setContext(touch.matches ? "Tap the arena to skip" : "Space to skip");
    }
  }
  const rewardIcon = { braziers: "flame", doors: "wall", blood: "tower", crypts: "cards", hoard: "flame",
    silence: "moon", bell: "dash", pray: "heart", stones: "wall" };
  function pickReward(i) {
    if (!dawn.open || !run.takeReward(run.choices[i])) return;
    dawn.close(); buildPanel(); updateHUD();
    toast(G.REWARDS[run.reward].name);
  }
  const flawlessBonus = result => result.perfect ? 5 : 0;
  function ashReceipt(result) {
    const recovery = result.swept ? "+" + result.swept + " ash recovered" : "No loose ash";
    return recovery + (result.perfect ? "  ·  +" + flawlessBonus(result) + " flawless" : "");
  }
  function showDawn() {
    const n = run.result;
    text("dawn-title", "Night " + n.wave + " cleared" + (n.perfect ? "  ·  Flawless" : ""));
    text("dawn-result", n.kills + " slain  ·  " + fmt(n.sec) + "  ·  " + ashReceipt(n));
    const p = run.player;
    const rescue = n.relit ? "Fire rekindled" : n.saved ? "Fire saved" : n.stolen ? "Fire stolen" : "";
    text("dawn-stats", (rescue ? rescue+"  ·  " : "") + Math.ceil(p.hp) + " / " + p.maxHp + " HP" + (Math.round(n.heal) ? " (+" + Math.round(n.heal) + ")" : "") + "  ·  " + run.ashes + " ash");
    const next = G.waveSpec(run.wave + 1), front = run.forecast.busy[0];
    text("dawn-forecast", "Next  ·  " + next.name + "  ·  " + run.omen.name + ". " + run.omen.desc +
      " " + front.total + " at the " + front.name.toLowerCase() + " gate. " + next.tip);
    const opts = $("tithe-opts"); opts.replaceChildren();
    run.choices.forEach((key, i) => {
      const reward = G.REWARDS[key], b = document.createElement("button");
      b.className = "tithe-opt";
      b.innerHTML = icon(rewardIcon[key]) + '<span><b>' + reward.name + '</b><small>' + reward.text + '</small></span><kbd>' + (i+1) + '</kbd>';
      b.onclick = () => pickReward(i); opts.appendChild(b);
    });
    dawn.showModal();
  }
  function showEnd() {
    if (trial) return finishTrial();
    const won = run.phase === "win";
    const top = Object.entries(run.stats.damage).sort((a,b) => b[1] - a[1]).slice(0, 3);
    const total = Object.values(run.stats.damage).reduce((a,b) => a+b, 0);
    const path = RoadBells.win(run), endPage = RoadBells.endings[path];
    const quiet = settings.subdued && (!won || path==="choir");
    const scene = quiet ? "quiet" : won ? "won" : "lost";
    $("ending").dataset.scene = scene;
    $("ending").classList.toggle("empty-bridge",path==="silence");
    $("end-art").src = quiet ? "assets/title-art.jpg" : endPage?.image || "assets/choir/judgement.webp";
    $("end-art").alt = !quiet && endPage ? endPage.art : "";
    const dark = run.stats.cause === "Last light";
    const unbroken = won && !run.stats.stolen;
    text("end-title", endPage ? endPage.name : unbroken ? "Unbroken" : won ? "Dawn, of a sort" : dark ? "The last fire dies" : "The night takes you");
    text("end-kicker", (endPage ? (unbroken ? "Unbroken" : "Victory") + "  ·  " : "") +
      run.diff.name + "  ·  Night " + run.wave + "  ·  Seed " + run.seed);
    const tips = {
      "Cultist hex": "Move across the violet lines. A barricade can catch the shot.",
      "Bell volley": "Dash into a volley to send its shots back at the boss.",
      "The Grasp": "Step out of the red lane or dash across its turquoise edge.",
      "Elite’s echo": "Watch the pink star. Its six rays mark the last volley.",
      "Plague blast": "Lure the dead into green rings, then step clear.",
      "Ember storm": "Orange rings burn the dead too. Keep moving.",
      "Cinder vent": "Leave the red grate before its rim fills. Lure the dead across it.",
      "Brute": "Bait a charge into stone to stun the brute.",
      "Wraith": "Wraiths cross walls. Wait for the blue lane, then sidestep.",
      "Bell toll": "Leave the red circles before their inner rings close.",
      "Funeral wave": "Hide in the shadow of a wall or barricade, or dash through the ring.",
    };
    const cause = run.stats.cause;
    const hint = tips[cause] || (cause.endsWith("slam") ?
      "Dash out of the boss’s ring as the hammer falls." : "A dash can cut a path out of a crowd.");
    const killer = cause.endsWith("slam") ? (cause.startsWith("Vesper") ? "Vesper’s hammer" : "the Abbot’s hammer") :
      cause === "The Grasp" ? "the Grasp" : cause === "Elite’s echo" ? "an elite’s echo" :
      cause === "Ember storm" ? "an ember storm" : "a " + cause.toLowerCase();
    $("end-stats").innerHTML = '<p>' + (unbroken ? "Vesper is silent. All four fires burned through ten nights." :
      won ? "Vesper is silent. The cathedral is yours." :
      dark ? "All four braziers went dark. Chain the gold path and race the thief to the flame." : "Felled by " + killer + ". " + hint) +
      '</p><p>' + fmt(run.time) + '  ·  ' + run.kills + ' slain  ·  ' + run.packsOpened + ' packs  ·  ' +
      run.stats.flames + ' golden flames<br>' + battleStats() +
      (won ? '<br>' + ashReceipt(run.result) + ' · ' + run.ashes + ' ash total' : '') +
      '</p><div class="leaders"><small>Top damage sources</small>' +
      top.map(([key, v]) => '<span>' + key + '<b>' + pct(v / total) + '</b></span>').join("") + '</div>';
    if(run.road) {
      const note = run.phase==="win"
        ? (shades.released==="10.0" ? "Your shade is at rest. " : "") + (endPage?.line || RoadBook.fragment("10.0"))
        : (shades.shade?.id===run.road.current.site.id ? "Your shade waits at " : "The road ends at ")+run.map.name+".";
      $("end-stats").innerHTML += '<p class="inscription">'+note+'</p>';
    }
    text("btn-again", "New " + run.diff.name.toLowerCase() + " run");
    $("end-watch").href = watchSeed(run.seed, run.wave, run.horde, !!run.road, run.road ? BellRoad.trace(run.road) : "");
    $("end-roads").hidden = !returns.available;
    $("end-echo").hidden = !echo?.first;
    text("end-echo","Practice night " + run.wave);
    text("end-watch", run.road ? "Watch this route" : "Watch the knight · Night " + run.wave);
    $("end-watch").setAttribute("aria-label", "Watch the ParticleGAN knight on this " +
      (run.road ? "route" : "seed") + " from Night " + run.wave);
    $("btn-share").hidden = location.protocol === "file:";
    text("btn-share", (racing && run.road) ? "Copy race link" : "Copy seed link");
    race.attach(run, racing);
    $("share-fallback").hidden = true;
    end.showModal();
  }
  // Practice has its own engine and a private journal. Never dispatch
  // campaign transitions, records, map unlocks or saves from this run.
  function inspectNight() {
    return review ||= RoadPractice({
      paint:arena.scenery,fmt,emit,enter:enterPractice,settings,scout:atlas.find,
    });
  }
  function openPractice() {
    if (echo?.first && end.open) inspectNight().open(echo);
  }
  // Public links start on the title screen. The only state to return
  // to is the Double's recording. No journey was started or loaded.
  function takeMoment(attempt, from, record, clean) {
    const retry = () => inspectNight().open(record, { from, retry, clean });
    enterPractice(attempt, from, retry, true);
  }
  $("end-echo").onclick = openPractice;
  $("end-roads").onclick = () => returns.open();
  function enterPractice(attempt,from,back=openPractice,first=false,fromBook=false) {
    if (end.open) end.close();
    practice = {attempt,source:run,journal,formations,back,fromBook,waiting:first || from>0 || !!attempt.escape,
      selection:ui.selected,barrier:ui.barrier};
    run = attempt.game;
    // A late-night link or a shade can bypass the first build screen.
    arena.prepare(); arena.scenery.prepare(run.road.current, "high");
    if (!practice.source) {
      $("app").dataset.horde = run.horde;
      $("title-screen").hidden = true; $("app").hidden = false;
      if (!first) soundtrack.open();
    }
    text("echo-ready", attempt.study ? "Take control" : attempt.lesson ? (touch.matches ? attempt.lesson.touch : attempt.lesson.prompt) :
      attempt.objective ? attempt.objective + " · Move to begin" :
      attempt.escape && attempt.watching ? "Watch escape · " + attempt.escape.time :
      first ? "Take control · " + fmt(from/Engine.HZ) : "Move or tap to resume");
    $("echo-ready").classList.toggle("lesson-go",!!(attempt.lesson || attempt.objective));
    if(attempt.lesson) $("app").dataset.lesson=attempt.lesson.button;
    $("echo-ready").classList.toggle("above",run.player.y > G.WORLD.h * .68);
    // Don't show the original journey's towers in a different fight.
    formations = [];
    if (!from) rememberDefenses();
    text("location",run.map.name+"  ·  "+run.seed);
    journal = [];
    arena.reset();
    $("app").dataset.practice = attempt.watching ? "watch" : "play";
    layerView?.();
    $("echo-ready").hidden = !practice.waiting;
    text("mode-name",attempt.study || attempt.lesson?.name || (attempt.watching ? "The double" : "Practice"));
    enterWave();
    arena.render(run,ui);
    if (!practice.waiting)
      emit("banner",attempt.watching ? "Move to take control" : "Practice  ·  Night " + run.wave);
  }
  function resumePractice() {
    if (practice?.waiting) {
      if (!practice.source) soundtrack.open();
      practice.waiting = false;
      layerView?.();
      delete $("app").dataset.lesson;
      $("echo-ready").hidden = true;
      resetClock(); music(); showSteps();
      cv.focus({preventScroll:true});
    }
  }
  function takeControl() {
    if (!practice) return false;
    resumePractice();
    if (!practice.attempt.takeOver()) return false;
    $("app").dataset.practice = "play";
    text("mode-name","Practice");
    clearTimeout(bannerTimer); $("wave-banner").classList.remove("show");
    toast("You have control");
    updateHUD(); cv.focus({preventScroll:true});
    return true;
  }
  function startPractice() {
    if (practice?.waiting && practice.attempt.escape && practice.attempt.watching) resumePractice();
    else takeControl();
  }
  $("echo-ready").onclick = startPractice;
  function leavePractice() {
    if (!practice) return;
    if (menu.open) menu.close();
    const back = practice.back;
    run = practice.source;
    journal = practice.journal;
    formations = practice.formations;
    const source = practice;
    practice = null; showSteps();
    layerView?.();
    delete $("app").dataset.practice;
    delete $("app").dataset.lesson;
    $("touch-controls").hidden = $("echo-ready").hidden = true;
    $("toast").classList.remove("show"); $("wave-banner").classList.remove("show");
    clearInput(); resetClock(); ui.barrier = false;
    arena.reset();
    if (!run) {
      mainMenu();
      back();
      return;
    }
    text("mode-name",trial ? "Practice" : run.diff.name);
    text("location",run.map.name+"  ·  "+run.seed);
    $("app").dataset.phase = run.phase;
    const onMap = run.phase === "build" || run.phase === "road";
    if (onMap) {
      ui.selected = source.selection; ui.barrier = source.barrier;
      ui.mouse.inside = false;
      if (run.phase === "build") buildPanel();
    }
    arena.render(run,ui);
    updateHUD();
    if (!onMap) showEnd();
    back(); music();
  }
  // Generating the next maps blocks the first frame of the last hit.
  // Only the live board can wait until the curtain is closed. Its checkpoint
  // saves the completed night, so a reload can rebuild the same fork now.
  const buildChapter = RoadChapter.build;
  RoadChapter.build = (s, rules) => {
    if (s !== run || !coda || s.phase !== "road") return buildChapter(s, rules);
    const offers = [];
    coda.prepareFork = () => offers.push(...buildChapter(s, rules));
    return offers;
  };
  // The engine has already paid the night out. Only the displayed balance
  // counts up, following the value of the coals that reach the knight.
  function gatherAsh(dawn) {
    const reduced = settings.reduced;
    // Let a brute or boss finish its longer fall if it was the last to die.
    const reveal = reduced ? .45 : Math.max(.82, ...run.dyingFx.map(d => d.dur - d.t + .12));
    const coals = run.shards.map((a, i) => {
      const distance = Math.hypot(a.x - run.player.x, a.y - run.player.y);
      const start = reveal + .32 * i / run.shards.length;
      return { ...a, start, end: start + .46 + Math.min(.44, distance / 1500) };
    });
    return {
      scene: arena.afterHit(run), dawn, reduced, reveal,
      coals, loose: coals.reduce((sum, a) => sum + a.value, 0),
      time: 0, fadeAt: reveal + (reduced ? 1.6 : dawn.final ? 2.55 : 2.15), fadeLength: reduced ? .3 : .65,
    };
  }
  function beginCoda() {
    // Keep the same board, attack and HUD through the follow-through.
    $("app").classList.add("settling");
    $("toast").classList.remove("show");
    text("hud-kills", run.kills);
    text("left", 0);
    $("boss-fill").style.width = "0%";
    updateHealth(coda.scene.player);
    coda.balance = run.ashes - run.result.swept - flawlessBonus(run.result);
    text("hud-ashes", coda.balance);
  }
  function announceClear() {
    coda.announced = true;
    if (coda.victory) sound("win");
    else soundtrack.cue(coda.dawn);
    if (!coda.reduced) {
      const { x, y } = coda.scene.player;
      arena.event("cue", { ...coda.dawn, x, y });
    }
    const title = "Night " + run.wave + " cleared";
    const summary = run.result.kills + " slain  ·  " + fmt(run.result.sec);
    text("clear-title", title);
    text("clear-ash", ashReceipt(run.result));
    coda.scene.player.hp = run.player.hp;
    updateHealth(run.player);
    $("night-clear").classList.toggle("low", coda.scene.player.y < G.WORLD.h / 2);
    $("night-clear").hidden = false;
    $("app").classList.add("cleared");
    text("night-caption", coda.loose ? "You keep half the loose ash" : summary);
    text("phase-text", coda.loose ? "You keep half the loose ash, rounded up." : "No ash left on the floor.");
    text("flame-status", summary);
    $("battle-title").classList.remove("raid");
    $("flame-status").classList.remove("lit");
    for (const coal of hearths) coal.classList.remove("marked");
    text("pressure", title);
    $("siege").firstElementChild.style.width = "100%";
    text("meter-text", run.result.perfect ? "Flawless" : run.result.kills + " slain");
    $("meter").classList.remove("urgent");
    for (const id of ["btn-dash","touch-dash","btn-knell","touch-knell","btn-barrier"]) $(id).disabled = true;
    $("progress").style.width = "100%"; $("boss-bar").hidden = true;
    $("context").classList.remove("alarm");
    $("context").classList.add("lit");
  }
  function skipCoda() {
    // A late combat input can't dismiss the kill. Even an intentional
    // skip goes through the same dark frame as the map's fade-in.
    if (!coda.ready || coda.time >= coda.fadeAt) return;
    coda.fadeAt = coda.time;
    coda.fadeLength = .32;
  }
  function advanceCoda(delta) {
    if (coda.covered) { endCoda(); return; }
    coda.time += delta;
    const t = coda.time, elapsed = t - coda.reveal;
    if (elapsed < 0) return;
    if (!coda.announced) announceClear();
    const fade = (t - coda.fadeAt) / coda.fadeLength;
    if (fade >= 1) {
      // Present one fully dark frame before laying out the incoming map.
      $("curtain").style.opacity = "1";
      coda.covered = true;
      return;
    }
    if (fade > 0) $("curtain").style.opacity = fade * fade * (3 - 2 * fade);
    const { swept } = run.result;
    const arrived = coda.coals.reduce((sum, a) => t >= a.end ? sum + a.value : sum, 0);
    const recovered = coda.loose ? Math.floor(swept * arrived / coda.loose) : 0;
    const pending = coda.reduced ? 0 : swept - recovered + (elapsed < 1.25 ? flawlessBonus(run.result) : 0);
    const balance = run.ashes - pending;
    const ready = elapsed >= .46;
    if (balance !== coda.balance || ready !== coda.ready) {
      if (balance !== coda.balance && !coda.reduced && fade < 0) soundtrack.cue({ name: "ash", x: coda.scene.player.x });
      coda.ready = ready;
      coda.balance = balance;
      text("hud-ashes", balance);
      const prompt = touch.matches ? "Tap to continue" : "Space to continue";
      const count = pending ? "Gathering ash" : balance + " ash total";
      setContext(count + (ready ? "  ·  " + prompt : ""));
    }
  }
  function endCoda() {
    coda?.prepareFork?.();
    coda = null;
    $("curtain").style.opacity = "";
    $("night-clear").hidden = true;
    $("app").classList.remove("settling", "cleared");
    arena.settle();
    $("app").dataset.phase = run.phase;
    $("touch-controls").hidden = true;
    updateHUD();
    music();
    if (trial?.test.ended(run)) { finishTrial(); return; }
    if (run.phase === "road") showRoad();
    else if (run.phase === "build") { buildPanel(); showDawn(); }
    else showEnd();
  }
  function transition() {
    clearInput(); ui.selected = null; ui.barrier = false;
    clearTimeout(bannerTimer); $("wave-banner").classList.remove("show");
    trial?.test.record(run);
    if (!trial && run.road && ["road","win"].includes(run.phase)) {
      RoadBook.record(run);
      shades.clear(run);
    }
    if (!trial && run.road && run.phase === "dying") shades.fall(run,echo);
    if (run.phase === "road") saveRoad();
    if (["dying","over","win"].includes(run.phase)) saveRoad(true);
    if (!trial && (run.phase === "over" || run.phase === "win")) recordRun();
    music();
    if (run.phase === "road" || run.phase === "build" || run.phase === "win") {
      if (coda) beginCoda();
      else endCoda();
      return;
    }
    // Keep the combat layout until the fall finishes, especially on phones
    // where removing the stick would move the entire arena under a thumb.
    if (run.phase === "dying") {
      $("app").classList.add("fallen");
      setContext("The night closes in…");
      text("pressure", "Fallen · " + fmt(run.waveTime));
      text("meter-text", run.stats.cause);
      $("meter").classList.remove("urgent");
      text("phase-text", "The bells call for another soul.");
      text("flame-status", "");
      updateHUD();
      return;
    }
    $("app").classList.remove("fallen");
    $("app").dataset.phase = run.phase;
    $("touch-controls").hidden = true;
    updateHUD();
    if (run.phase === "over") showEnd();
  }

  // Input ---------------------------------------------------------------
  function clearInput() {
    keys.clear(); controls.x = controls.y = 0; controls.dash = controls.knell = false;
    placementId = null;
    controls.aim = finger = null; stickId = aimId = null;
    $("knob").style.transform = "";
  }
  function inGame() { return run && !coda && !menu.open && !pilgrimage.open && !$("rehearsal").open && !$("road-inspect").open && !dawn.open && !end.open && !["road", "pack", "win", "over"].includes(run.phase); }
  function queueDash() {
    if (inGame()) takeControl();
    if (inGame() && run.phase === "wave" && run.player.dashCd <= dashBuffer) controls.dash = true;
  }
  function queueKnell() {
    if (inGame()) takeControl();
    if (inGame() && GrimRitual.canToll(run)) controls.knell = true;
  }
  function keyInput() {
    const down = (a, b) => Number(keys.has(a) || keys.has(b));
    let x = down("d","arrowright") - down("a","arrowleft");
    let y = down("s","arrowdown") - down("w","arrowup");
    if (stickId != null) { x = controls.x; y = controls.y; }
    else if (finger) {
      const point = remap(finger);
      const dx = point.x - run.player.x, dy = point.y - run.player.y, len = Math.hypot(dx, dy);
      if (len > 11) { x = dx / len; y = dy / len; }
      else x = y = 0;
    }
    const dash = controls.dash && run.player.dashCd <= 0;
    if (dash) controls.dash = false;
    const knell = controls.knell;
    controls.knell = false;
    return { x, y, aim: remap(controls.aim), dash, knell };
  }
  function cancelPlacement() {
    ui.barrier = false; ui.selected = null; ui.mouse.inside = false;
    if (run.phase === "build") buildPanel();
    updateHUD();
  }
  addEventListener("keydown", ev => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const lens = ev.target.matches?.("#layer-lens input");
    if (lens ? ev.key.startsWith("Arrow") : ev.target.matches?.("input:not(#keep-toll, .setting-list input)")) return;
    const k = ev.key.toLowerCase();
    if (k === "m" && !ev.repeat) { mute(); return; }
    if (coda) {
      if ([" ", "enter", "escape"].includes(k)) { ev.preventDefault(); if (!ev.repeat) skipCoda(); }
      return;
    }
    if (menu.open) {
      if ((k === "p" || (k === "g" && (menuPage === "book" || menuPage === "folio")) || (k === "u" && menuPage === "forge")) && !ev.repeat) menu.close();
      return;
    }
    if ($("race").open || $("bell-trial").open || $("rehearsal").open || $("other-roads").open || atlas.key(ev)) return;
    if (dawn.open && /^[123]$/.test(k) && !ev.repeat) { pickReward(Number(k) - 1); return; }
    if (run && k === "g" && !ev.repeat) { showMenu("book"); return; }
    if (!inGame()) return;
    if (layerView && k === "l" && run.phase==="wave" && !$("btn-layers").hidden) {
      ev.preventDefault();
      if (!ev.repeat) $("btn-layers").click();
      return;
    }
    if (run.phase === "dying") {
      if ([" ", "enter", "escape"].includes(k)) skipDeath();
      return;
    }
    if (run.phase === "build" && (ui.selected || ui.barrier)) {
      if (k.startsWith("arrow")) {
        ev.preventDefault();
        if (!ui.mouse.inside) ui.mouse = { x: ui.selected?.x || run.map.circle.x, y: ui.selected?.y || run.map.circle.y - 80, inside: true };
        ui.mouse.x = Math.max(20, Math.min(940, ui.mouse.x + 20 * ((k === "arrowright") - (k === "arrowleft"))));
        ui.mouse.y = Math.max(20, Math.min(620, ui.mouse.y + 20 * ((k === "arrowdown") - (k === "arrowup"))));
        return;
      }
      if (k === "enter" && ui.mouse.inside && ev.target === cv) { ev.preventDefault(); onFloor(ui.mouse); return; }
    }
    if (run.phase === "wave") {
      if (practice && k === "enter" && ev.target === cv && !ev.repeat) {
        ev.preventDefault(); startPractice(); return;
      }
      if (k === "e") { ev.preventDefault(); if (!ev.repeat) queueKnell(); return; }
      if (["w","a","s","d","arrowup","arrowleft","arrowdown","arrowright"].includes(k)) {
        ev.preventDefault(); takeControl(); keys.add(k); return;
      }
      if (k === " " || k === "shift") {
        ev.preventDefault(); if (!ev.repeat) queueDash();
        return;
      }
    }
    if (ev.repeat) return;
    if (k === "escape" && (ui.selected || ui.barrier)) cancelPlacement();
    else if (k === "p" || k === "escape") showMenu();
    else if (k === "h" && run.phase==="wave" && run.road && !practice?.attempt.watching) setSteps(!settings.steps);
    else if (k === "h" && run.phase==="build" && !$("find-post").hidden) findPost();
    else if (k === "b") toggleBarrier();
    else if (k === "r" && run.road && run.phase==="build") showRoad(true);
    else if (k === "f") openPack();
    else if (k === "u" && run.phase === "build") {
      if (ui.selected) boost(ui.selected);
      else if ($("forge-open")) showMenu("forge");
    }
    else if (/^[1-6]$/.test(k) && run.phase === "build") {
      const t = [...run.towers, ...run.hand][Number(k) - 1]; if (t) select(t);
    }
  });
  addEventListener("keyup", e => keys.delete(e.key.toLowerCase()));
  function loseFocus() {
    clearInput();
    if (run?.phase === "wave" && !menu.open && !practice?.waiting) showMenu();
  }
  addEventListener("blur", loseFocus);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) loseFocus();
    resetClock(); music();
  });
  function skipDeath() {
    if (run?.phase !== "dying") return;
    run.skipDeath(); if (run.phase === "over") transition();
  }
  function pos(ev) {
    const box = cv.getBoundingClientRect();
    const x = (ev.clientX - box.left) / box.width * G.WORLD.w;
    const y = (ev.clientY - box.top) / box.height * G.WORLD.h;
    if (enamelArt && run?.phase === "wave" && arena)
      return { ...arena.toWorld(x,y), inside:true, screen:{x,y} };
    return { x, y, inside:true };
  }
  // A held point stays under the pointer even when the camera moves.
  function remap(point) {
    return point?.screen ? arena.toWorld(point.screen.x,point.screen.y) : point;
  }
  // A mouse sends pointerdown only for the first button. Pressing the
  // right button while holding a target still has to ring the Knell.
  cv.addEventListener("mousedown", ev => {
    if (ev.button !== 2 || !(ev.buttons & 1) || ui.barrier) return;
    ev.preventDefault();
    queueKnell();
  });
  // Only a fresh tap on the arena or prompt can advance. The movement
  // pad, action buttons and release of a held aim never count as taps.
  $("app").querySelector("main").addEventListener("pointerdown", ev => {
    if (coda && ev.button === 0 && (ev.target === cv || ev.target === $("context"))) {
      ev.preventDefault(); skipCoda();
    }
  });
  cv.addEventListener("pointerdown", ev => {
    placedByTouch=false;
    if (ev.button === 2 && run?.phase === "wave" && !ui.barrier) {
      ev.preventDefault(); queueKnell(); return;
    }
    if (!inGame() || ev.button !== 0) return;
    if (run.phase === "dying") { skipDeath(); return; }
    if (ui.inspect) {
      if (turnDrag) return;
      ev.preventDefault();
      turnDrag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, a: +$("layer-turn").value, k: +$("layer-split").value };
      cv.setPointerCapture(ev.pointerId);
      return;
    }
    if (placementId!=null) return;
    ui.mouse = pos(ev);
    if (run.phase==="build" && ev.pointerType==="touch" && (ui.selected||ui.barrier)) {
      placementId=ev.pointerId; cv.setPointerCapture(placementId);
      return;
    }
    if (run.phase !== "wave" || ui.barrier || aimId != null) return;
    takeControl();
    cv.setPointerCapture(ev.pointerId); aimId = ev.pointerId;
    if (ev.pointerType === "touch" && stickId == null) finger = ui.mouse;
    else controls.aim = ui.mouse;
  });
  let lastPreviewMove = -Infinity;
  cv.addEventListener("pointermove", ev => {
    if (ui.inspect) {
      if (turnDrag?.id === ev.pointerId) {
        const d = turnDrag, box = cv.getBoundingClientRect();
        const angle = d.a - 360 * (ev.clientX - d.x) / box.width;
        $("layer-turn").value = ((angle + 180) % 360 + 360) % 360 - 180;
        $("layer-split").value = d.k - 1.55 * $("layer-split").max * (ev.clientY - d.y) / box.height;
        layerView();
      }
      return;
    }
    if (placementId!=null && ev.pointerId!==placementId) return;
    ui.mouse = pos(ev);
    if (run?.phase === "build") lastPreviewMove = performance.now();
    if (ev.pointerId===placementId) {
      const {x,y}=ui.mouse;
      ui.mouse.inside=x>=0 && y>=0 && x<G.WORLD.w && y<G.WORLD.h;
    }
    if (ev.pointerId !== aimId) return;
    if (finger) finger = ui.mouse;
    else controls.aim = ui.mouse;
  });
  cv.addEventListener("pointerleave", () => { ui.mouse.inside = false; });
  cv.addEventListener("pointerup", ev => {
    if (ev.pointerId!==placementId) return;
    placementId=null; placedByTouch=true;
    const spot=pos(ev);
    ui.mouse.inside=false;
    if (inGame() && run.phase==="build" && spot.x>=0 && spot.y>=0 && spot.x<G.WORLD.w && spot.y<G.WORLD.h) onFloor(spot);
  });
  cv.addEventListener("lostpointercapture", ev => {
    if (turnDrag?.id === ev.pointerId) turnDrag = null;
    if (placementId===ev.pointerId) { placementId=null; ui.mouse.inside=false; }
    if (aimId !== ev.pointerId) return;
    aimId = controls.aim = finger = null;
  });
  cv.addEventListener("click", ev => {
    if (ui.inspect) return;
    if (placedByTouch) { placedByTouch=false; return; }
    if (!inGame()) return;
    if (ev.detail === 2 && run.phase === "build") {
      const xy = pos(ev), t = run.towers.find(o => Math.hypot(o.x - xy.x, o.y - xy.y) < 31);
      if (t && ui.selected === t) { boost(t); return; }
    }
    // A click rounds to whole CSS pixels in some browsers. Commit
    // the exact same subpixel position used by the visible preview.
    const at=pos(ev), m=ui.mouse;
    onFloor(m.inside && Math.hypot(m.x-at.x,m.y-at.y)<5 ? m : at);
  });
  cv.addEventListener("contextmenu", ev => { ev.preventDefault(); if (placementId==null && inGame() && (ui.barrier || ui.selected)) cancelPlacement(); });
  const stick = $("stick");
  function steer(ev) {
    if (stickId !== ev.pointerId) return;
    const box = stick.getBoundingClientRect();
    const x = ev.clientX - box.left - box.width/2, y = ev.clientY - box.top - box.height/2;
    const d = Math.hypot(x, y), max = box.width * 0.31, scale = d > 5 ? 1 / Math.max(max, d) : 0;
    controls.x = x * scale; controls.y = y * scale;
    $("knob").style.transform = "translate(" + controls.x * max + "px," + controls.y * max + "px)";
  }
  stick.onpointerdown = e => {
    if (coda || stickId != null) return;
    if (inGame()) takeControl();
    stickId = e.pointerId; stick.setPointerCapture(e.pointerId); steer(e);
  };
  stick.onpointermove = steer;
  stick.onlostpointercapture = e => {
    if (e.pointerId !== stickId) return;
    stickId = null; controls.x = controls.y = 0; $("knob").style.transform = "";
  };
  for (const id of ["btn-dash","touch-dash","btn-knell","touch-knell"]) {
    const b = $(id), press = id.endsWith("dash") ? queueDash : queueKnell;
    b.onpointerdown = ev => { ev.preventDefault(); press(); };
    b.onclick = ev => { if (!ev.detail) press(); };
  }

  // Only active combat advances the run. No catch-up storm after tabbing
  // back, and no healing for waiting on a build or pack screen.
  function resetClock() { last = 0; accumulator = nextHUD = 0; }
  let frames = 0, fpsAt = 0;
  // Adapt only the canvas backing store, never the clock or hit tests.
  // A single hitch (such as a new portrait decoding) is harmless. If most
  // frames take over two refreshes for a sustained stretch, draw the rest
  // of this fight at native resolution. Try high detail again next night.
  let samples = 0, late = 0, elapsed = 0;
  function monitor(delta) {
    if (!delta || ui.nativeSize || cv.width <= G.WORLD.w) return;
    elapsed += delta;
    samples++;
    if (delta > .0335) late++;
    if (elapsed < 1.7 || samples < 24) return;
    ui.nativeSize = late * 2 > samples && elapsed > samples * .037;
    samples = late = elapsed = 0;
  }
  function frame() {
    requestAnimationFrame(frame);
    if (opening && (opening.playState !== "running" || settings.reduced || !inGame())) {
      opening.cancel();
      opening = null;
      ui.planAlpha = 0;
      resetClock();
    }
    if (practice?.waiting && !practice.source && inGame() && performance.now() >= nextHUD) {
      // Keep drawing as the artwork arrives on a cold link. No physics.
      arena.render(run,ui); nextHUD = performance.now() + 200;
    }
    if (practice?.waiting || (!coda && !inGame())) { last = 0; soundtrack.tick(run); return; }
    // The animation timestamp can refer to the previous presentation.
    // Sample the clock as we start work so a queued frame catches up now.
    const ts = performance.now();
    const delta = last ? Math.max(0, Math.min(0.15, (ts - last) / 1000)) : 0;
    if (opening) {
      // Keep the fires and input alive, but start the combat clock and
      // music only once the floor is in place. A queued dash still fires.
      last = ts;
      ui.planAlpha = 1 - (opening.effect.getComputedTiming().progress ?? 0);
      arena.tick(delta);
      arena.render(run, ui);
      return;
    }
    // A still build screen needs no more than 30 redraws a second. In a
    // fight the conductor can run on every refresh, even above 60 Hz.
    // Track range circles under a moving mouse or finger at up to 60 Hz.
    if (last && !coda && run.phase === "build" && delta < (ts - lastPreviewMove < 95 ? .015 : .031)) return;
    if (last && !coda && run.phase === "wave" && accumulator + delta < Engine.dt) {
      soundtrack.tick(run, accumulator + delta);
      return;
    }
    last = ts;
    if (!coda && run.phase === "wave") monitor(delta);
    arena.tick(delta, coda);
    if (coda) advanceCoda(delta);
    else if (run.phase !== "build") {
      accumulator += delta;
      while (accumulator >= Engine.dt) {
        accumulator -= Engine.dt;
        const before = run.phase;
        const input = keyInput();
        if (practice) {
          practice.attempt.step(input);
          if (practice.attempt.finished || run.phase !== "wave") { leavePractice(); return; }
        } else if (echo && before === "wave") echo.step(input);
        else run.step(input);
        if (run.tick % G.BEAT === 0) nextHUD = 0;
        if (before !== run.phase) { transition(); accumulator = 0; break; }
      }
    }
    soundtrack.tick(run, accumulator);
    if(settings.steps||ui.step)showSteps();
    if (!coda && ts >= nextHUD) {
      updateHUD();
      if (run.phase==="build" && !run.choices.length) inspectGround();
      nextHUD = ts + 80;
    }
    arena.render(run, ui, coda);
    frames++;
    if (ts - fpsAt >= 1000) { ui.fps = Math.round(frames * 1000 / (ts - fpsAt)); frames = 0; fpsAt = ts; }
  }
  for (let i = 0; i < 44; i++) {
    const a = document.createElement("i");
    a.style.left = 5 + Math.random() * 95 + "%";
    a.style.setProperty("--size", (0.8 + Math.random()*2.1) + "px");
    a.style.setProperty("--life", (5 + Math.random()*8) + "s");
    a.style.setProperty("--drift", (Math.random()*165 - 48) + "px");
    a.style.setProperty("--offset", -Math.random()*13 + "s");
    $("sparks").appendChild(a);
  }
  for (let i = 0; i < 4; i++) {
    const e = document.createElement("i"); e.className = "watcher"; e.setAttribute("aria-hidden","true");
    e.style.animationDelay = -Math.random() * 4 + "s"; $("begin-wrap").appendChild(e);
  }
  const primer = RoadPrimer({settings,stage:cv,enter:enterPractice,emit,cross:startBridge,review:inspectNight,
    racing:()=>racing,race:()=>{ enterRace(!racing); menu.close(); $("btn-start").focus({preventScroll:true}); },
    back:()=>showMenu("guide"),paint:()=>{preload(); arena.prepare(); return arena;}});
  selectDiff(difficulty); saveSettings();
  $("title-screen").removeAttribute("inert");
  if (onRoad && fight) {
    // Decode while seeking. The conductor remains muted until control passes.
    preload(); arena.prepare(); soundtrack.open();
    import("./ashglass/handoff.mjs?v=25.1.1")
      .then(m => m.enterScene(fight, enamelArt, emit, enterPractice, arena.prepareStudy))
      .catch(() => {
        if (!$("crossing").open) return location.replace("https://media.nanoodle.com/subnano/2026-12-14-grimpack-v2/play/ashglass/fights.html#" + fight);
        text("crossing-name", "That fight couldn’t be restored.");
        $("crossing-line").hidden = true;
      });
  } else if (onRoad && (query.has("take") || query.has("cross"))) {
    preload();
    arena.prepare();
    RoadEncounter(query,initialSeed,difficulty,emit,takeMoment,tryFork);
  } else if (onRoad && window.RoadLast?.cases.some(c=>c.slug===query.get("escape"))) {
    showMenu("guide");
    $("challenge-list").open=true;
    [...$("challenge-list").querySelectorAll("button")].find(b=>b.dataset.escape===query.get("escape")).click();
  } else if (onRoad && window.RoadDuels?.cases.some(c=>c.slug===query.get("challenge"))) {
    showMenu("guide");
    $("challenge-list").open=true;
    [...$("challenge-list").querySelectorAll("button")].find(b=>b.dataset.challenge===query.get("challenge")).click();
  } else if (onRoad && query.get("guide")==="bell") {
    showMenu("guide"); $("lesson-fork").click();
  } else if (onRoad && nightEntry) {
    const entry = $("nave-entry");
    if (entry) {
      // Keep enemies and music on the same first beat,
      // even on a cold connection. A hung asset must not block play.
      $("title-screen").inert = true;
      preload();
      const limit = setTimeout(arrive, 18000);
      arena.studyReady.then(arrive);
      function arrive() {
        if (!entry.isConnected) return;
        clearTimeout(limit);
        entry.remove();
        $("title-screen").inert = false;
        enterNave();
      }
    } else enterNave();
  } else if(onRoad && query.get("guide")==="posts") {
    showMenu("guide"); primer.open(0);
  }
  function enterNave() {
    // Start on the stones with a legal opening from seed 2. The entire
    // night and the road after it use ordinary combat, deals and saves.
    const saved = savedRoad();
    let visit;
    if (saved) {
      try { visit = Engine.create({ checkpoint: saved.text, emit }); } catch {}
    }
    if (!visit) {
      const fresh = Engine.create({ seed: 2, campaign: true, difficulty });
      const cards = fresh.openPack();
      if (fresh.takeCard(cards.findIndex(c => c.id === "bell")) && fresh.place(fresh.hand[0], 460, 300))
        visit = Engine.create({ checkpoint: fresh.checkpoint(), emit });
    }
    if (visit) {
      start(visit.seed, visit);
      if (visit.phase === "build" && !visit.hand.length && !visit.choices.length && !pilgrimage.open) startWave();
      // Browsers can defer audio until the first actual contact.
      const wake = () => {
        soundtrack.open(); music();
        removeEventListener("pointerdown", wake);
        removeEventListener("keydown", wake);
      };
      addEventListener("pointerdown", wake);
      addEventListener("keydown", wake);
    }
  }

  requestAnimationFrame(frame);
})();
