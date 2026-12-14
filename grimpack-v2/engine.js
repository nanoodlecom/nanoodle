/* Grimpack's run. One 60 Hz step for the browser, replays and play tests.
   No clock, DOM, save files or audio devices are read here. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) {
    module.exports = build(require("./balance.js"), require("./cards.js"), require("./cathedral.js"), require("./physics.js"), require("./ritual.js"), require("./procession.js"), require("./hunt.js"),require("./road/campaign.js"));
  } else root.GrimEngine = build(root.GRIM, root.GrimCards, root.Cathedral, root.GrimPhysics, root.GrimRitual, root.Procession, root.GrimHunt, root.RoadCampaign);
})(globalThis, function (G, Cards, Floor, Physics, Ritual, March, Hunt, Road) {
  "use strict";
  const { WORLD, TERRAIN, PACK, CARD, ENEMIES, COLS, ROWS, TILE, BEAT } = G;
  const { dt, HZ } = Physics, TAU = Math.PI * 2;
  const { col, row } = Floor;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const choose = (list, rand) => list[Math.floor(rand() * list.length)];
  const radius = n => Math.max(74, WORLD.circle.r - n * WORLD.wane);

  function siteError(s, t, x, y) {
    const { map, player: p } = s;
    if (s.phase !== "build" || s.choices.length) return "Wait for the build phase.";
    if (!t || (!s.hand.includes(t) && !s.towers.includes(t))) return "Select a tower.";
    if (!Number.isFinite(x + y) || !map.open(x, y, 20) || map.tile(col(x), row(y)) === "f") return "Choose clear stone.";
    if (map.entrance(x,y)) return "Keep the gate clear.";
    if (s.towers.some(o => o !== t && Math.hypot(o.x - x, o.y - y) < 54)) return "Too close to another tower.";
    if (Math.hypot(p.x - x, p.y - y) < 38) return "Leave space for the knight.";
    if (map.fires.some(b => Math.hypot(b.x - x, b.y - y) < 42)) return "Keep the brazier clear.";
    return "";
  }
  function planTowers(s, offer) { return Road.plan(s, offer, siteError); }

  function create({ seed = 1, difficulty = "vigil", horde = "hunt", monsterWeights, prediction = true, emit = null, campaign = false, rules = {}, checkpoint = null } = {}) {
    const saved = checkpoint == null ? null : Road.Ledger.parse(checkpoint);
    if (saved) {
      ({seed, difficulty, horde} = saved);
      campaign = true;
    }
    // Independent streams keep encounters and draft choices reproducible
    // even when frame rate, sound, a detour or an extra pack differ.
    seed = seed >>> 0;
    let map = campaign ? null : Floor.create(G.rng(seed));
    const draft = G.rng(seed ^ 0xb00c);
    let draws = 0;
    function draftRand() { draws++; return draft(); }
    if (saved) while (draws < saved.draws) draftRand();
    let random, combat, spec;
    const p = { ...G.PLAYER_BASE, x: 480, y: 382, vx: 0, vy: 0, steerX: 0, steerY: 0, kx: 0, ky: 0,
      fireCd: 0, hitCount: 0, walkPh: 0, invuln: 0, dashCd: 0, dashT: 0, dashId: 0,
      lastDx: 0, lastDy: -1, dashDx: 0, dashDy: -1 };
    const s = {
      seed, difficulty, diff: G.DIFFS[difficulty], phase: "build", wave: 0, time: 0, waveTime: 0, tick: 0,
      map, player: p, hand: [], towers: [], owned: {}, collection: [], active: new Set(), pack: null,
      packsOpened: 0, packsThisBuild: 0, dryPacks: 0, freePacks: 1, bonusCards: 0, bonusLuck: 0,
      packCost: PACK.baseCost, freeBarriers: 1, wires: [], ashes: 0, reward: null, choices: [], omen: null,
      enemies: [], bolts: [], ebolts: [], shards: [], zones: [], blasts: [], wrecks: [], pending: [],
      corpses: [], dyingFx: [], decals: [], zaps: [], dying: null, boss: null, beacon: null, aim: null,
      lights: WORLD.braziers.map(()=>true), thief:null, protected:false,
      radius: WORLD.circle.r, rimPulse: 0, deepen: 0, kills: 0, streak: 0, unspawned: 0, result: null,
      stats: { damage: {}, received: {}, hits: 0, blocks: 0, ashPicked: 0, flames: 0, dashes: 0, perfect: 0,
        counters: 0, deflections: 0, knells: 0, severs: 0, snares: 0, shelters: 0, saves:0, stolen:0, nights: [], cause: "" },
    };
    if (!Object.hasOwn(G.DIFFS, difficulty)) throw new Error("Unknown difficulty " + difficulty);
    if (horde !== "hunt" && horde !== "classic") throw new Error("Unknown horde " + horde);
    s.horde = horde;
    if (campaign) s.planTowers = planTowers;
    const company = campaign ? Road.start(s,rules,saved) : null;
    map = s.map;
    const hunters = () => horde === "hunt" ?
      Hunt.create(map, difficulty, monsterWeights, prediction, company && Road.eye(s,rules)) : null;
    let hunt = s.hunt = hunters();
    let physics = Physics.create(s);
    if (saved) {
      if (hunt && saved.memory) {
        hunt.memory.side = saved.memory.side;
        hunt.memory.samples = saved.memory.samples;
      }
      for (const t of s.towers) physics.tower(t);
    }
    const say = (msg, cls) => { if (emit) emit("log", { msg, cls }); };
    const banner = msg => { if (emit) emit("banner", msg); };
    const sound = key => { if (emit) emit("sound", key); };
    const burst = (o, color, n) => { if (emit) emit("burst", { x: o.x, y: o.y, color, n }); };
    const floating = (o, txt, color, offset = 35) => {
      if (emit) emit("text", { x: o.x, y: o.y - (o.boss ? 2 * o.r + 14 : offset), txt, color, id: o.id });
    };
    const ring = (o, r, color, duration = 0.4) => { if (emit) emit("ring", { x: o.x, y: o.y, r, color, duration }); };
    const shake = n => { if (emit) emit("shake", n); };
    // Cues carry a position and tick to both listeners. They consume no
    // random rolls and never wait for a sound to finish before a hit.
    const cue = (name, spot, data) => {
      if (emit) emit("cue", { name, x: spot.x, y: spot.y, tick: s.tick, ...data });
    };
    const cords = company && Road.Cords.create(s,rules,{cue,floating,burst,ring});
    const rite = Ritual.create(s, { hurt, takeHit, shove, cue, floating, shake });
    const untilBeat = (minimum, grid = BEAT) =>
      (Ritual.nextBeat(s.tick, Math.ceil(minimum * HZ), grid) - s.tick) / HZ;
    function mend(hp) { p.hp = Math.min(p.maxHp, p.hp + hp); }
    function omenFor(night) {
      if (night === 1) return G.OMENS.find(o => o.id === "stillair");
      const choices = G.OMENS.filter(o => (o.id !== "silent" || night >= 3) && (o.id !== "packrats" || night < 10));
      return choose(choices, G.rng(seed ^ (night * 0x51f9)));
    }
    const omen = id => s.omen.id === id;
    s.omen = s.road?.current.omen || omenFor(1);
    s.forecast = March.score(saved ? { ...s, lights:s.road.arrival } : s, saved ? s.road.current.site.night : 1);
    // The first site exists before the hunters. Once they have ordered
    // the files, commit that exact forecast to both the map and the battle.
    if (s.road) s.road.current.forecast = s.forecast;
    if (saved) {
      s.knell.charge = saved.charge;
      s.history = saved.history;
      if (s.phase === "road") Road.dawn(s,rules);
    }
    const reconnect = () => { s.wires = March.links(map,s.towers); };

    if (saved) reconnect();

    // Dawn ---------------------------------------------------------------
    function travel(id,ringEarly=false) {
      if (!s.road) return false;
      const prev=Road.travel(s,id,ringEarly,rules);
      if (!prev) return false;
      map=s.map;
      if (hunt) {
        const memory=hunt.memory;
        hunt=s.hunt=hunters();
        Object.assign(hunt.memory,memory);
      }
      physics=Physics.create(s);
      Road.unpack(s,prev,towerError,physics);
      reconnect();
      s.forecast=s.road.current.forecast;
      say(map.name+" · "+s.omen.desc);
      sound("place");
      return true;
    }
    function openPack() {
      if (s.phase !== "build" || s.choices.length) return false;
      if (s.freePacks) s.freePacks--;
      else if (s.ashes >= s.packCost) { s.ashes -= s.packCost; s.packCost += PACK.costStep; }
      else return false;
      s.packsOpened++; s.packsThisBuild++;
      s.phase = "pack"; s.pack = Cards.draft(s, draftRand);
      return s.pack;
    }
    function announceSynergies(previous) {
      for (const syn of G.SYNERGIES) if (s.active.has(syn.id) && !previous.has(syn.id)) {
        say(syn.name + " · " + syn.desc, "synergy");
        banner(syn.name); sound("shock");
      }
    }
    function takeCard(index) {
      if (s.phase !== "pack" || !Number.isInteger(index) || !s.pack[index]) return false;
      const pull = s.pack[index], before = s.active;
      const fx = Cards.apply(s, pull);
      cue("take", p, { rarity: pull.rarityIdx, id: pull.id });
      s.phase = "build"; s.pack = null;
      say(CARD[pull.id].name + " · " + fx.text, "rare");
      announceSynergies(before);
      burst(Cards.item(s, pull.id)?.body ? Cards.item(s, pull.id) : p, G.RARITIES[pull.rarityIdx].color, 12);
      return pull;
    }
    function rewards() {
      // Always offer an economy choice, a tactical choice and a third
      // useful option. Avoid a full-health heal or cancelling Still Air.
      const rand = G.rng(seed ^ (s.wave * 0x79a1));
      const first = choose(["hoard", "crypts", "stones"], rand);
      const second = choose(["doors", "bell", "blood", "braziers"], rand);
      const pool = ["braziers", "doors", "blood", "bell", "hoard", "stones"].filter(k => k !== first && k !== second);
      if (!omen("stillair") && !omen("packrats")) pool.push("silence");
      if (p.hp < p.maxHp - 15) pool.push("pray");
      const third = p.hp < p.maxHp * 0.55 ? "pray" : choose(pool, rand);
      s.choices = [first, second, third];
    }
    function takeReward(id) {
      if (s.phase !== "build" || !s.choices.includes(id)) return false;
      s.choices = []; s.reward = id;
      if (id === "crypts") s.freePacks++;
      if (id === "hoard") s.ashes += 28;
      if (id === "stones") {
        s.freeBarriers += 2;
        for (const wall of map.barriers) wall.hp = wall.max;
      }
      if (id === "pray") mend(36);
      if (id === "silence") {
        s.omen = G.OMENS.find(o => o.id === "stillair");
        s.forecast = March.score(s,s.wave+1);
      }
      say(G.REWARDS[id].name + " · " + G.REWARDS[id].text);
      sound("place"); return true;
    }
    function towerError(t, x, y) { return siteError(s, t, x, y); }
    function place(t, x, y) {
      if (towerError(t, x, y)) return false;
      if (s.hand.includes(t)) {
        if (s.towers.length >= PACK.maxFieldTowers) return false;
        s.hand.splice(s.hand.indexOf(t), 1); s.towers.push(t);
        t.cd = 0; t.recoil = 0; t.tollAnim = 0; t.faceA = 0;
      }
      t.x = x; t.y = y; physics.tower(t); reconnect();
      const previous = s.active;
      Cards.refreshSynergies(s); announceSynergies(previous);
      cue("place", t, { type: t.type }); burst(t, "#e8e2d4", 9);
      return true;
    }
    function upgrade(t) {
      if (s.phase !== "build" || s.choices.length || !s.towers.includes(t) || t.level >= PACK.towerLevelCap) return false;
      const cost = PACK.upgradeCosts[t.level - 1];
      if (s.ashes < cost) return false;
      s.ashes -= cost; t.level++;
      cue("upgrade", t, { type: t.type, level: t.level }); burst(t, "#ffd94a", 18);
      say(CARD[t.type].name + " raised to level " + t.level + ".");
      return true;
    }
    function barrierError(c, r) {
      if (!["build", "wave"].includes(s.phase) || s.choices.length) return "Wait for the build phase.";
      if (!s.freeBarriers && s.ashes < TERRAIN.barrierCost) return "Not enough ash.";
      if (map.barriers.length >= TERRAIN.barrierMax) return "Barricade limit reached.";
      if (!Number.isInteger(c) || !Number.isInteger(r) || map.solid(c, r)) return "Choose clear ground.";
      const tip = March.foot(c,r);
      if (map.entrance(tip.x,tip.y)) return "Keep the gate clear.";
      if (map.perch(tip.x,tip.y)) return "Reserve the perch for a tower.";
      if (Floor.overlaps(p.x, p.y, p.r, c, r)) return "The knight stands here.";
      if (s.towers.some(t => Floor.overlaps(t.x, t.y, 20, c, r))) return "A tower stands here.";
      if (map.fires.some(b => Floor.overlaps(b.x, b.y, 33, c, r))) return "Keep the brazier clear.";
      if (s.enemies.some(e => !e.dead && Floor.overlaps(e.x, e.y, e.r, c, r)) ||
          s.pending.some(e => Floor.overlaps(e.x, e.y, 20, c, r))) return "The dead are here.";
      return "";
    }
    function raise(c, r) {
      if (barrierError(c, r)) return false;
      const wall = map.addBarrier(c,r);
      wall.free = !!s.freeBarriers;
      wall.fresh = s.phase === "build";
      if (wall.free) s.freeBarriers--; else s.ashes -= TERRAIN.barrierCost;
      physics.obstacle(c, r, wall); reconnect();
      burst({ x: c * TILE + 20, y: r * TILE + 20 }, "#dcb170", 12);
      sound("place"); return true;
    }
    function reclaim(c,r) {
      const b=map.block(c,r);
      if (s.phase!=="build" || s.choices.length || b?.kind!=="barrier" || !b.fresh) return false;
      if (b.free) s.freeBarriers++; else s.ashes+=TERRAIN.barrierCost;
      map.removeBlock(b); physics.remove(b); reconnect();
      sound("place"); return true;
    }
    function damageBlock(b, dmg, attacker) {
      if (!b || b.hp <= 0) return;
      const spot = { x: b.c * TILE + 20, y: b.r * TILE + 20 };
      b.hp -= dmg;
      if (b.kind === "barrier" && attacker) hurt(attacker, Math.max(3, dmg * 0.45), "Barricades");
      burst(spot, "#ae9167", b.hp <= 0 ? 14 : 3);
      if (b.hp > 0) return;
      map.removeBlock(b); physics.remove(b); reconnect(); cue("break", spot, { kind: b.kind });
      if (b.kind === "barrier") s.wrecks.push({ ...spot, r: 34, ttl: 3.5, max: 3.5 });
    }

    // Night plan ---------------------------------------------------------
    let release = [], cursor, emberTime, flameTime, nightStats, nextId = saved?.nextId || 0;
    const checkpointAtDawn = history => Road.Ledger.save(s,draws,nextId,history);
    function schedule() {
      if (!s.road) s.forecast=March.score(s,s.wave);
      release=s.forecast.tickets;
      cursor=0; s.unspawned=release.length;
      for (const b of map.barriers) b.fresh=false;
      for (const wire of s.wires) wire.last=-100;
    }
    function begin() {
      if (s.phase !== "build" || s.choices.length || s.freePacks || s.hand.length) return false;
      // Rebuild the same static world in tile order, even after moving
      // towers or reclaiming stakes. A saved formation plays identically.
      if (s.road) {
        physics = Physics.create(s);
        for (const t of s.towers) { t.body = null; physics.tower(t); }
      }
      s.phase = "wave"; s.wave++; spec = G.waveSpec(s.wave);
      random = G.rng(seed ^ (s.wave * 0x295b)); combat = G.rng(seed ^ (s.wave * 0xd9ef));
      s.tick = 0; s.waveTime = 0; s.deepen = 0; s.rimPulse = 0; s.radius = WORLD.circle.r;
      s.packsThisBuild = 0; s.beacon = null; s.result = null; s.protected=false;
      if (omen("packrats")) s.bonusCards++;
      p.dashCd = p.dashT = p.fireCd = p.invuln = p.kx = p.ky = p.shieldCd = 0;
      p.vx = p.vy = 0; p.firedAt = -100;
      for (const t of s.towers) t.cd = 0;
      nightStats = { wave: s.wave, hits: 0, hpLost: 0, startAsh: s.ashes, kills: 0, flame: false, perfect: false };
      if (company) {
        nightStats.site=map.site.id;
        nightStats.formation=Road.formation(s);
        nightStats.volley=s.volley=company.begin();
      }
      if (hunt) {
        hunt.begin(s.wave);
        nightStats.hunt = hunt.counts;
      }
      schedule(); rite.begin(); emberTime = 4; flameTime = spec.thief?.entry ?? Math.round(spec.duration * 0.34);
      banner("Night " + s.wave + "  ·  " + (s.road ? map.name : spec.name));
      return true;
    }
    function finish(won) {
      s.phase = won ? "win" : "over"; s.dying = null;
      rite.clear();
      cords?.clear();
      sound(won ? "win" : "lose");
    }
    function dawn() {
      const loose = s.shards.reduce((sum, a) => sum + a.value, 0);
      const swept = Math.ceil(loose / 2);
      const perfect = !nightStats.stolen && nightStats.hits === 0;
      if (perfect) s.stats.perfect++;
      s.ashes += swept + (perfect ? 5 : 0);
      const heal = s.wave === 10 ? 0 : Math.min(s.diff.dawnHeal, p.maxHp - p.hp);
      mend(heal);
      if (s.wave===5 && !s.diff.vengeance && s.lights.includes(false)) {
        const i=s.lights.indexOf(false);
        s.lights[i]=true; nightStats.relit=true;
        cue("relight",map.fires[i]);
      }
      Object.assign(nightStats, { sec: s.waveTime, perfect, heal, swept, earned: s.ashes - nightStats.startAsh });
      s.result = nightStats; s.stats.nights.push(nightStats);
      cue("dawn", p, { perfect, final: s.wave === 10 });
      rite.clear();
      cords?.clear();
      s.shards = []; s.bolts = []; s.ebolts = []; s.zones = []; s.blasts = []; s.zaps = []; s.wrecks = [];
      // Bodies still falling at dawn settle into the stone. Keep the
      // stains, but no moving obstacles or live hitboxes in the builder.
      for (const c of s.corpses) physics.remove(c);
      for (const d of s.dyingFx) s.decals.push({ x: d.x, y: d.y, r: d.r * 1.15, a: 0.34 });
      s.corpses = []; s.dyingFx = [];
      for (const t of s.towers) t.tollAnim = t.recoil = 0;
      s.beacon = s.aim = s.boss = null;
      s.radius = WORLD.circle.r; s.rimPulse = 0; p.wrath = 0;
      p.dashT = p.dashCd = p.invuln = p.shieldCd = 0;
      s.reward = null; s.deepen = 0;
      if (s.wave === 10) return finish(true);
      s.freePacks++;
      if (s.road) Road.dawn(s,rules);
      else {
        s.phase = "build"; s.omen = omenFor(s.wave + 1);
        s.freeBarriers=Math.max(1,s.freeBarriers);
        s.forecast=March.score(s,s.wave+1);
        rewards();
      }
      say("Night " + s.wave + " cleared. " + swept + " loose ash recovered." + (perfect ? " Flawless · +5 ash." : ""));
    }

    // Gate marks are part of the simulation. No creature can damage the
    // player on the tick it appears, even when a gate is being camped.
    function markGate(plan) {
      const boss = plan.type === "abbot" || plan.type === "vesper";
      const edge = plan.edge % map.gates.length, door=map.gates[edge];
      const arrive = plan.arrive || Ritual.nextBeat(s.tick, 63, BEAT / 2);
      let x, y;
      if (plan.type==="thief") { x=door.x; y=door.y; }
      function clear(atX,atY,gap) {
        return map.open(atX,atY,20) && Math.hypot(p.x-atX,p.y-atY)>=gap &&
          !s.towers.some(t => Math.hypot(t.x-atX,t.y-atY)<38) &&
          !s.pending.some(t => Math.abs(t.arrive-arrive)<16 && Math.hypot(t.x-atX,t.y-atY)<34);
      }
      if (plan.ring || plan.from) {
        const ref=plan.from || p;
        for (let i=0;i<36;i++) {
          const angle=((edge+i%4)+random()) * TAU/4;
          const d=plan.from ? 70+random()*60 : 170+random()*82;
          const ax=ref.x+Math.cos(angle)*d,ay=ref.y+Math.sin(angle)*d;
          if (clear(ax,ay,145)) { x=ax; y=ay; break; }
        }
      }
      if (hunt && plan.ring && x!=null) {
        const breach=hunt.ambush(plan.type,x,y,clear,s.pending,s.enemies,s.thief && s.forecast.watch);
        if (breach) { x=breach.x; y=breach.y; }
      }
      if (x==null) {
        // Keep the promised door even if camped. Place the lead files a
        // step ahead so following ranks don't materialize in their backs.
        const lateral=boss?0:plan.file?20:-20;
        const depth=boss||plan.from?0:Math.max(0,2-(plan.row||0))*31;
        for (const [side,ahead] of [[lateral,depth],[lateral,0],[-lateral,0],[0,0]]) {
          const ax=door.x + (edge%2 ? (edge===1 ? -ahead : ahead) : side);
          const ay=door.y + (edge%2 ? side : (edge===2 ? -ahead : ahead));
          if (clear(ax,ay,75)) { x=ax; y=ay; break; }
        }
        if (x==null) {
          x=door.x + (edge%2?0:lateral);
          y=door.y + (edge%2?lateral:0);
        }
      }
      const delay = (arrive - s.tick) / HZ;
      s.pending.push({ x, y, type: plan.type, edge:plan.from || plan.ring ? null : edge, ring: !!plan.ring, elite: !!plan.elite, boss, arrive, delay, t: delay });
      if (plan.company) {
        s.pending.at(-1).company=plan.company;
        cords.cast(plan);
        if (plan.leader) {
          const file=s.road.current.band.find(b=>b.id===plan.company);
          const words=file.home+"  ·  "+file.count+(spec.boss?" elite ":" ")+file.name.toLowerCase();
          say(words);
          if (spec.boss || plan.company===s.road.current.called?.id) banner(words);
        }
      }
      if (boss || plan.leader) cue(boss ? "procession" : "gate", { x, y }, { type: plan.type, delay, ring: plan.ring });
    }
    function spawn(gate) {
      const { x, y, type, elite, boss } = gate, base = ENEMIES[type];
      const late = Math.max(0,s.wave-2)/8;
      const hp = type==="thief" ? Math.round(spec.thief.hp*(s.wave===1?s.diff.hp:s.diff.thief)) :
        Math.round(base.hp * (boss ? 1 : spec.hpScale) * (s.diff.hp+s.diff.extraHP*late) * (elite ? 2 : 1)
        * (type === "brute" && omen("silent") ? 1.25 : 1));
      const e = {
        id: nextId++, type, x, y, hp, maxHp: hp, boss, elite, dead: false,
        r: base.r * (elite ? 1.22 : 1), mass: base.mass * (elite ? 1.45 : 1),
        speed: base.speed * (1 + 0.02 * (s.wave - 1)) * (0.94 + random() * 0.12) * (s.diff.speed+s.diff.extraSpeed*late) * (omen("bloodmoon") ? 1.15 : 1) * (s.reward === "doors" ? 0.85 : 1),
        dmg: base.dmg * spec.dmgScale * s.diff.dmg * (elite ? 1.2 : 1), ash: base.ash * (elite ? 3 : 1),
        vx: 0, vy: 0, steerX: 0, steerY: 0, grip: 10, slowT: 0, slowF: 0, chillT: 0, burnT: 0, burnDps: 0,
        markT: 0, shockCd: 0, hitCd: 0.4, fireT: 0.68 + random() * 0.45, staggerT: 0, blockCd: 0,
        attackCd: 1.1 + random(), windT: 0, chargeT: 0, flank: random() < 0.5 ? -1 : 1,
        tollCd: 3.25, summonCd: 6.5, castCd: 1.6, atkPop: 0, animT: random() * TAU, wob: random() * TAU,
        stuckT: 0, stuckX: x, stuckY: y, flash: 0, twitchT: random() * 2, twitchFx: 0, hiddenNow: false,
      };
      if (gate.company) e.company=gate.company;
      if (type==="thief") {
        s.thief=e;
        e.armor=s.forecast.watch.armored;
        e.way=1;
        e.speed=s.forecast.watch.length/spec.thief.travel * (s.diff.speed+s.diff.extraSpeed*late) * (s.reward==="doors"?.85:1);
        cue("pursuit",e);
      } else if (gate.edge!=null && type!=="wraith") {
        e.edge=gate.edge; e.route=map.approaches()[gate.edge]; e.way=1;
        // Front ranks start farther in. Skip any step already passed.
        while (e.way<e.route.length-1) {
          const a=e.route[e.way], b=e.route[e.way+1];
          if ((e.x-a.x)*(b.x-a.x)+(e.y-a.y)*(b.y-a.y)<0) break;
          e.way++;
        }
      }
      if (dist(p,e)<76) e.hitCd=1;
      s.enemies.push(e); physics.enemy(e);
      e.born = s.tick;
      cue("rise", e, { type, elite, boss });
      if (boss) {
        s.boss = e; banner(base.name); shake(6);
      }
    }
    function advancePlan() {
      while (cursor < release.length && release[cursor].start <= s.tick) {
        markGate(release[cursor++]); s.unspawned--;
      }
      for (const gate of s.pending) {
        gate.t = gate.arrive == null ? gate.t - dt : (gate.arrive - s.tick) * dt;
        if (gate.t <= 0) spawn(gate);
      }
      s.pending = s.pending.filter(g => g.t > 0);
      if (s.waveTime >= flameTime) {
        flameTime = Infinity;
        // A real choice. Nearby braziers stay safe, the distant one calls.
        const ordered = map.fires.filter((b,i)=>s.lights[i]).sort((a, b) => dist(b, p) - dist(a, p));
        const brazier = s.forecast.watch || choose(ordered.slice(0, 3), random);
        s.beacon = { ...brazier, t: WORLD.beaconSeconds, path: [{ x: p.x, y: p.y }, ...map.route(p, brazier)] };
        cue("beacon", s.beacon);
        say("Touch the golden flame to blast the dead, refresh your dash and earn " + WORLD.beaconAsh + " ash.");
      }
      if (s.beacon) {
        const flame = s.beacon;
        flame.t -= dt;
        if (dist(flame, p) < 52) {
          s.beacon = null; s.stats.flames++; nightStats.flame = true;
          s.ashes += WORLD.beaconAsh; s.ebolts = [];
          // The outward dash gets you into the corner. Earning another
          // one lets you decide how and when to get back out.
          p.dashCd = 0; p.invuln = Math.max(p.invuln, s.diff.vengeance ? 1.15 : 1.7);
          burst(flame, "#ffe89a", 32); ring(flame, 850, "#ffca64", 0.8);
          floating(p, "FLAME  +" + WORLD.beaconAsh + " ash", "#ffe594", 48);
          cue("flame", flame); shake(4);
          for (const e of s.enemies) {
            if (e.dead) continue;
            const force=e===s.thief ? Math.max(26+7*s.wave,e.maxHp*(s.diff.vengeance?.32:.60)) :
              (s.diff.vengeance?26+7*s.wave:35+9*s.wave)*(e.boss?3:1);
            hurt(e, force * (s.reward === "braziers" ? 2 : 1), "Golden flame", { silent: true });
            if (!e.boss) {
              e.staggerT = 1.1;
              if (e.stealAt) e.stealAt+=2*BEAT;
            }
          }
        } else if (flame.t <= 0) s.beacon = null;
      }
      if (omen("emberstorm") && s.waveTime >= emberTime) {
        emberTime += 4.5;
        const target = s.enemies.length && random() < 0.6 ? choose(s.enemies, random) : p;
        warn(target, 58, 1.05, "ember", 12, 48 + s.wave * 7);
      }
      const depth = Math.floor(s.waveTime / WORLD.deepenEvery);
      if (depth > s.deepen) {
        s.deepen = depth; s.rimPulse = 0.7; s.radius = radius(depth);
        cue("wane", map.circle, { depth });
        say("The circle wanes. The dead quicken.");
      }
      s.rimPulse = Math.max(0, s.rimPulse - dt);
    }

    // Damage, crowd control and drops ----------------------------------
    function shove(e, x, y, force) {
      if (e.dead) return;
      const len = Math.hypot(x, y) || 1;
      const push = force * (e.boss ? 0.4 : 1);
      physics.shove(e, x / len * push, y / len * push);
    }
    function hurt(e, dmg, source, { silent = false, crit = false, continuous = false, vector } = {}) {
      if (e.dead) return;
      // The procession carries a shuttered lantern on Torment. The
      // chain and dash open it early. Fire itself passes through iron.
      if (e.armor) {
        if (source==="Bell chain" || source==="Dash") {
          e.armor=false;
          cue("unseal",e);
          if (source==="Dash") floating(e,"ARMOR BROKEN","#f9db96",56);
        } else if (source!=="Golden flame" && source!=="Braziers") dmg*=.5;
      }
      if (e.markT > 0) dmg *= 1 + e.markAmp;
      // A pair of visible 15s must finish a 30 HP husk. Damage applied
      // every tick retains its fraction so burning is frame-rate invariant.
      if (!continuous) dmg = Math.max(1, Math.round(dmg));
      s.stats.damage[source] = (s.stats.damage[source] || 0) + Math.min(e.hp, dmg);
      if (rules.dealt) rules.dealt(e,source,Math.min(e.hp,dmg));
      e.hp -= dmg;
      if (!continuous) {
        e.flash = 0.085;
        if (vector) e.impactA = Math.atan2(vector.dy, vector.dx);
      }
      if (!silent) floating(e, (crit ? "✦ " : "") + Math.round(dmg), crit ? "#ffd94a" : "#f3ead7", e.r + 10);
      if (e.hp > 0) return;
      e.dead = true; physics.remove(e); s.kills++; s.streak++; nightStats.kills++;
      if (e===s.thief) {
        s.thief=null; s.protected=true; s.stats.saves++;
        nightStats.saved=true; cue("saved",e);
        floating(e,"FLAME SAVED","#ffcf73",56);
      }
      // Carry the actual impulse into the fall, including a bolt fired
      // from behind the target or a blow from the side of the nave.
      const angle = vector ? Math.atan2(vector.dy, vector.dx) : Math.atan2(e.y - p.y, e.x - p.x);
      const dx = Math.cos(angle), dy = Math.sin(angle);
      const force = continuous ? 18 : source === "Dash" ? 270 : crit ? 230 : 118;
      cue("kill", e, { type: e.type, source, dx, dy, boss: e.boss, elite: e.elite, crit, r: e.r });
      s.dyingFx.push({
        type: e.type, r: e.r, x: e.x, y: e.y, vx: e.vx * 0.45 + dx * force, vy: e.vy * 0.45 + dy * force,
        kbx: dx, kby: dy, t: 0, boss: e.boss,
        dur: e.boss ? 1.5 : e.type === "brute" ? 1.05 : 0.72, fallSide: dx >= 0 ? 1 : -1,
      });
      burst(e, e.type === "wraith" ? "#9fd8ff" : e.type === "plague" ? "#b6d94a" : "#c93b2e", e.boss ? 38 : 7);
      let value = e.ash;
      if (omen("bloodmoon")) value += Math.floor(value * 0.4 + combat());
      s.shards.push({ x: e.x, y: e.y, t: e.wob, value, age: 0 });
      if (s.streak % 25 === 0) {
        s.ashes += 4; floating(p, "RAMPAGE  +4", "#ffd487", 56);
        cue("streak", p, { streak: s.streak });
      }
      if (e.type === "plague") warn(e, 72, 0.72, "plague", 14, 35 * spec.hpScale);
      if (e.elite && s.diff.vengeance) {
        const direct = Math.atan2(p.y - e.y, p.x - e.x);
        const start = hunt ? hunt.echo(e,direct) : direct;
        s.blasts.push({ x: e.x, y: e.y, r: 30, t: 1, duration: 1, kind: "echo", dmg: 10 + 0.45 * s.wave,
          volley: Array.from({ length: 6 }, (_, i) => start + TAU * i / 6) });
        sound("shock");
      }
      if (e.boss) {
        s.peal = null;
        s.boss = null; shake(8); banner(e.type === "vesper" ? "Vesper falls" : "The Abbot falls");
        s.blasts = s.blasts.filter(b => !["toll", "slam", "chorus"].includes(b.kind));
        s.ebolts = s.ebolts.filter(b => b.kind !== "toll");
      }
    }
    function slow(e, amount, duration, chill) {
      e.slowT = Math.max(e.slowT, duration);
      e.slowF = Math.max(e.slowF, amount);
      if (chill) e.chillT = Math.max(e.chillT, duration);
    }
    function ignite(e, dps, seconds, source) {
      if (e.burnT <= 0 || e.burnDps <= dps) { e.burnDps = dps; e.burnSource = source; }
      e.burnT = Math.max(e.burnT, seconds);
    }
    function takeHit(dmg, source, attacker, origin) {
      if (p.invuln > 0 || p.dashT > 0 || s.phase !== "wave") return;
      const blocked = p.shieldMax > 0 && p.shieldCd <= 0;
      p.invuln = blocked ? 0.62 : 0.46;
      if (blocked) {
        s.stats.blocks++;
        p.shieldCd = p.shieldMax;
        cue("ward", p); burst(p, "#bcd3ff", 14); floating(p, "WARD", "#bcd3ff");
      } else {
        if (s.towers.some(t => t.type === "font" && t.level >= PACK.traitLevel && dist(p, t) <= Cards.reach(s,t))) dmg *= 0.8;
        dmg = Math.round(dmg);
        s.stats.received[source] = (s.stats.received[source] || 0) + dmg;
        s.stats.hits++; s.streak = 0; nightStats.hits++; nightStats.hpLost += dmg;
        p.hp = Math.max(0, p.hp - dmg); shake(4);
        floating(p, "−" + dmg, "#ff6567", 49);
        const from = attacker || origin;
        cue("hurt", p, { dmg, source, angle: from ? Math.atan2(from.y - p.y, from.x - p.x) : -Math.PI / 2, life: p.hp / p.maxHp });
        if (attacker) {
          const d = Math.max(16, dist(p, attacker));
          const push = (attacker.chargeT > 0 ? 420 : attacker.boss ? 300 : 125) * (Cards.inside(s, p) ? 0.5 : 1);
          p.kx += (p.x - attacker.x) / d * push; p.ky += (p.y - attacker.y) / d * push;
        }
      }
      if (p.thorns && (!blocked || s.active.has("thorns-ward"))) {
        for (const e of s.enemies) if (!e.dead && dist(p, e) < e.r + 105) hurt(e, p.thorns * (blocked ? 2 : 1), "Thorns", { silent: true });
        ring(p, 105, "#ff5d73");
      }
      if (p.hp > 0) return;
      if (p.revive) {
        p.hp = p.maxHp * p.revive; p.revive = 0; p.invuln = 2;
        burst(p, "#ffd94a", 32); cue("revive", p); banner("The candle holds"); say("The Saint’s Candle burns out. You rise.");
      } else {
        s.stats.cause = source;
        s.phase = "dying"; s.dying = { t: 0, fallDir: p.kx >= 0 ? 1 : -1 };
        for (const e of s.enemies) if (!e.dead && dist(e, p) < 120) shove(e, e.x - p.x, e.y - p.y, 380);
        cue("death", p); shake(10);
      }
    }
    function warn(o, r, time, kind, dmg, splash = 0) {
      s.blasts.push({ x: o.x, y: o.y, r, t: time, due: s.tick + Math.round(time * HZ), duration: time, dmg, splash, kind });
      cue("warn", o, { kind, r, delay: time });
    }
    function hazards() {
      // Process only the warnings present at the start. A chain reaction
      // must leave time to escape each successive blast.
      for (const b of s.blasts.slice()) {
        if ((b.kind === "toll" || b.kind === "slam" || b.kind === "chorus") && !s.boss) continue;
        b.t = b.due == null ? b.t - dt : (b.due - s.tick) * dt;
        if (b.t > 0) continue;
        if (b.volley) {
          const echo = b.kind === "echo";
          const speed = echo ? s.diff.shots.echo : s.diff.shots.chorus;
          for (const a of b.volley) enemyShot(b, a, speed, b.dmg, echo ? "echo" : "toll");
          cue("answeringBell", b, { echo });
          burst(b, echo ? "#fd88da" : "#b9c6ff", 8);
          continue;
        }
        const plague = b.kind === "plague";
        const source = plague ? "Plague blast" : b.kind === "ember" ? "Ember storm" :
          b.kind === "slam" ? ENEMIES[s.boss.type].name + " · slam" : "Bell toll";
        const color = plague ? "#c5ee78" : b.kind === "ember" ? "#ff9b55" : "#fb6085";
        burst(b, color, 20); ring(b, b.r, color, 0.23); cue("blast", b, { kind: b.kind, r: b.r }); shake(2);
        if (dist(p, b) < b.r + p.r * 0.45) {
          if (p.dashT > 0) rite.counter(p, b.kind);
          else takeHit(b.dmg * s.diff.dmg, source, null, b);
        }
        if (b.splash) for (const e of s.enemies) if (!e.dead && dist(e, b) < b.r + e.r) {
          hurt(e, b.splash, source, { vector: { dx: e.x - b.x, dy: e.y - b.y } });
          shove(e, e.x - b.x, e.y - b.y, 240);
        }
        if (plague) {
          for (const block of map.blocks.values()) if (Floor.overlaps(b.x, b.y, b.r, block.c, block.r)) damageBlock(block, 60);
          for (const c of s.corpses) if (c.body && dist(c, b) < b.r + 22) physics.shove(c, (c.x - b.x) * 2, (c.y - b.y) * 2);
        }
      }
      s.blasts = s.blasts.filter(b => b.t > 0);
    }

    // Knight and towers --------------------------------------------------
    function move(input) {
      p.invuln = Math.max(0, p.invuln - dt);
      p.dashCd = Math.max(0, p.dashCd - dt);
      if (p.shieldCd > 0) {
        p.shieldCd = Math.max(0, p.shieldCd - dt);
        if (p.shieldCd === 0) floating(p, "WARD READY", "#bcd3ff");
      }
      mend(p.regen * dt);
      const dx = input.x || 0, dy = input.y || 0, len = Math.hypot(dx, dy);
      if (len) { p.lastDx = dx / len; p.lastDy = dy / len; }
      s.aim = input.aim || null;
      if (input.dash && !p.dashCd) {
        p.dashDx = p.lastDx; p.dashDy = p.lastDy;
        p.dashT = 0.16; p.invuln = Math.max(p.invuln, 0.28); p.dashCd = p.dashDelay;
        p.dashId++; p.kx = p.ky = 0; s.stats.dashes++;
        cue("dash", p, { dx: p.dashDx, dy: p.dashDy }); burst(p, "#f8c071", 8);
      }
      if (p.dashT > 0) {
        p.steerX = p.dashDx * 860; p.steerY = p.dashDy * 860;
        if (emit) emit("trail", { x: p.x, y: p.y });
        const damage = Cards.knightLive(s).dash;
        for (const e of s.enemies) {
          if (e.dead || e.dashMark === p.dashId || dist(p, e) > e.r + 34 || map.blocked(p.x, p.y, e.x, e.y)) continue;
          e.dashMark = p.dashId;
          if (e.chargeT > 0) {
            rite.counter(e, "charge");
            e.chargeT = 0;
          }
          rite.charge(G.KNELL.dash);
          const winter = s.active.has("winter");
          hurt(e, damage * (winter && e.chillT > 0 ? 2 : 1), "Dash", { vector: { dx: p.dashDx, dy: p.dashDy } });
          cue("cut", e, { dx: p.dashDx, dy: p.dashDy, winter });
          if (winter) slow(e, p.chillSlow, p.chillSecs, true);
          shove(e, p.dashDx, p.dashDy, 310);
          if (!e.boss) e.staggerT = Math.max(e.staggerT, 0.3);
          burst(e, "#f8d3a8", 4);
        }
      } else {
        const vault = map.block(col(p.x), row(p.y))?.kind === "barrier";
        const speed = p.speed * (vault ? 0.6 : 1) / Math.max(1, len);
        p.steerX = dx * speed + p.kx; p.steerY = dy * speed + p.ky;
        p.kx *= 0.90; p.ky *= 0.90;
      }
      p.walkPh += dt * (2 + Math.hypot(p.vx, p.vy) / 22);
    }
    function target(from, range, kind, high = false, live) {
      if (company && live) {
        const selected=company.select(from,range,kind,live);
        if(selected!==undefined)return selected;
      }
      let best = null, score = Infinity;
      for (const e of s.enemies) {
        if (e.dead || e.hiddenNow) continue;
        const d = dist(from, e);
        if (d > range || (!high && map.blocked(from.x, from.y, e.x, e.y))) continue;
        let cost = d;
        if (from === p && s.aim) cost = dist(s.aim, e);
        else if (e===s.thief && (from!==p || d<285)) cost=-10000;
        else if (kind === "gallows") cost = -e.hp + d * 0.05;
        else if (kind === "pyre") {
          for (const o of s.enemies) if (o !== e && !o.dead && dist(o, e) < 64) cost -= 65;
        }
        if (cost < score) { score = cost; best = e; }
      }
      return best;
    }
    function shoot(from, e, type, stats, spread = 0) {
      const speed = stats.boltSpeed, flight = dist(e, from) / speed;
      // Lead moving targets, but never send the shot into a pillar to do so.
      const lead = Math.min(0.32, flight) * 0.72;
      let x = e.x + e.vx * lead, y = e.y + e.vy * lead;
      if (company) {
        const point=company.intercept(from,e,type,stats,flight);
        if (point) { x=point.x; y=point.y; }
      }
      if (!stats.high && map.blocked(from.x, from.y, x, y)) { x = e.x; y = e.y; }
      const angle = Math.atan2(y - from.y, x - from.x) + spread;
      const kind = { spire: "spike", pyre: "ember", frost: "frost", gallows: "spike", knight: "bolt", return: "return" }[type];
      s.bolts.push({
        x: from.x, y: from.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        target: e, kind, type, stats, pierce: stats.pierce || 0, hits: new Set(),
        end: { x, y }, flight: Math.hypot(x - from.x, y - from.y) / speed, age: 0,
      });
      if (company) company.launch(s.bolts.at(-1),spread);
      return angle;
    }
    function fire() {
      const ks = Cards.knightLive(s);
      p.fireCd -= dt;
      if (p.fireCd <= 0) {
        const e = target(p, 680, "knight", false, { boltSpeed:675,dmg:ks.dmg });
        if (e) {
          p.fireCd = 1 / ks.rate + Math.max(-dt, p.fireCd);
          p.fireAngle = shoot(p, e, "knight", { dmg: ks.dmg, boltSpeed: 675, pierce: p.pierce });
          p.firedAt = s.tick;
          for (let i = 1; i < p.proj; i++) {
            const spread = Math.ceil(i / 2) * 0.088 * (i % 2 ? 1 : -1);
            shoot(p, e, "knight", { dmg: ks.dmg * p.sidePower, boltSpeed: 675, pierce: p.pierce }, spread);
          }
          cue("shoot", p, { angle: p.fireAngle, count: p.proj });
        }
      }
      for (const t of s.towers) {
        t.cd -= dt; t.recoil = Math.max(0, t.recoil - 6 * dt); t.tollAnim = Math.max(0, t.tollAnim - 2.6 * dt);
        if (t.bound || (t.cd > 0 && t.type !== "font")) continue;
        const st = Cards.towerLive(s, t);
        if (t.type === "font") {
          if (dist(p, t) <= st.range) mend(st.heal * dt);
          continue;
        }
        if (t.type === "bell") {
          const near = s.enemies.filter(e => !e.dead && dist(t, e) <= st.range);
          const deflect = st.trait && s.ebolts.some(b => dist(t, b) <= st.range);
          if (!near.length && !deflect) continue;
          if (!deflect && company?.wait(t,near,st)) continue;
          if (deflect) {
            s.ebolts = s.ebolts.filter(b => {
              if (dist(t, b) > st.range) return true;
              burst(b, "#bcd3ff", 5); return false;
            });
          }
          for (const e of near) {
            hurt(e, st.dmg, CARD.bell.name, { silent: true }); slow(e, st.slow, st.slowSecs);
          }
          t.tollAnim = 1; cue("tower", t, { type: t.type, level: t.level }); ring(t, st.range, "#b6b9fd");
        } else {
          const e = target(t, st.range, t.type, st.high,st);
          if (!e) continue;
          t.faceA = shoot(t, e, t.type, st);
          cue("tower", t, { type: t.type, angle: t.faceA, level: t.level });
          t.recoil = 1;
        }
        t.cd = 1 / st.rate + Math.max(-dt, t.cd);
      }
    }
    function chain(first, dmg) {
      const visited = new Set([first]);
      let from = first;
      const jumps = 2 + (s.active.has("stormtwin") ? p.proj - 1 : 0);
      for (let i = 0; i < jumps; i++) {
        let next = null, nearest = 170;
        for (const e of s.enemies) if (!e.dead && !visited.has(e)) {
          const d = dist(e, from);
          if (d < nearest) { nearest = d; next = e; }
        }
        if (!next) break;
        s.zaps.push({ x1: from.x, y1: from.y, x2: next.x, y2: next.y, t: 0, ttl: 0.16 });
        hurt(next, dmg * p.stormPower, CARD.storm.name);
        visited.add(next); from = next;
      }
      if (visited.size > 1) cue("chain", first, { count: visited.size });
    }
    function impact(b, e) {
      const { type, stats } = b;
      if (e && company) company.hit(b);
      if (type === "pyre") {
        burst(b, "#ff9a3c", 8); ring(b, stats.blast, "#ff9a3c");
        cue("pyre", b, { r: stats.blast });
        s.zones.push({ x: b.x, y: b.y, r: stats.blast, dps: stats.burnDps, ttl: stats.burnSecs, slow: stats.trait });
        for (const o of s.enemies) if (!o.dead && dist(o, b) < stats.blast + o.r) {
          if (company) company.hit(b);
          hurt(o, stats.dmg, CARD.pyre.name, { silent: true, vector: { dx: o.x - b.x, dy: o.y - b.y } });
        }
        return;
      }
      const critChance = p.critC + (e.markT > 0 && s.active.has("hunt") ? 0.3 : 0);
      const crit = type === "knight" && combat() < critChance;
      const dmg = stats.dmg * (crit ? p.critM : 1);
      const source = type === "knight" ? "Crossbow" : type === "return" ? "Reflected" : CARD[type].name;
      hurt(e, dmg, source, { crit, vector: { dx: b.vx, dy: b.vy } });
      shove(e, b.vx, b.vy, Math.min(140, 28 + dmg * 1.15));
      cue("impact", b, { type, crit, angle: Math.atan2(b.vy, b.vx), victim: e.type, lethal: e.dead, r: e.r });
      if (type === "knight") {
        p.hitCount++;
        if (p.chillSecs) slow(e, p.chillSlow, p.chillSecs, true);
        if (s.active.has("kindled")) ignite(e, 7 + dmg * 0.22, 1.6, "Kindled Bolts");
        if (p.stormEvery && p.hitCount % p.stormEvery === 0) chain(e, dmg);
      } else if (type === "gallows") {
        e.markT = stats.markSecs; e.markAmp = stats.markAmp * (stats.trait ? 2 : 1);
      } else if (type === "spire" && stats.trait) {
        for (const o of s.enemies) if (o !== e && !o.dead && dist(o, e) < 52 + o.r) hurt(o, dmg * 0.25, CARD.spire.name, { silent: true });
        ring(e, 52, "#f6dbb4", 0.18);
      } else if (type === "frost") {
        ring(e, stats.blast, "#91daff");
        for (const o of s.enemies) if (!o.dead && dist(o, e) <= stats.blast + o.r) {
          slow(o, stats.slow, stats.slowSecs, true);
          if (stats.trait && !o.boss) o.staggerT = Math.max(o.staggerT, 0.36);
          if (o !== e) hurt(o, dmg * 0.36, CARD.frost.name, { silent: true });
        }
      }
    }
    function projectiles() {
      for (const b of s.bolts) {
        if (company) company.steer(b);
        const homing = b.type === "gallows" || b.type === "return";
        if (homing && !b.target.dead) {
          const a = Math.atan2(b.target.y - b.y, b.target.x - b.x);
          b.vx = Math.cos(a) * b.stats.boltSpeed; b.vy = Math.sin(a) * b.stats.boltSpeed;
        }
        b.x += b.vx * dt; b.y += b.vy * dt; b.age += dt;
        if (b.kind === "ember") {
          // The arc is visual. Land on the intended patch of ground even
          // if the original target died or moved during the flight.
          if (b.age >= b.flight) { Object.assign(b, b.end); impact(b); b.dead = true; }
          continue;
        }
        if ((!b.stats?.high && map.tile(col(b.x), row(b.y)) === "#") || b.x < 0 || b.x > WORLD.w || b.y < 0 || b.y > WORLD.h || b.age > 2) {
          b.dead = true; continue;
        }
        for (const e of s.enemies) {
          if (e.dead || e.hiddenNow || b.hits.has(e) || (homing && e !== b.target && !b.target.dead)) continue;
          if (dist(e, b) >= e.r + 5) continue;
          b.hits.add(e); impact(b, e);
          if (b.pierce-- <= 0) { b.dead = true; break; }
          b.vx *= 0.94; b.vy *= 0.94;
        }
      }
      s.bolts = s.bolts.filter(b => !b.dead);
      for (const b of s.ebolts) {
        b.x += b.vx * dt; b.y += b.vy * dt;
        b.wob += dt * 9;
        if (map.tile(col(b.x), row(b.y)) === "#" || b.x < 0 || b.x > WORLD.w || b.y < 0 || b.y > WORLD.h) { b.dead = true; continue; }
        const cover = map.block(col(b.x), row(b.y));
        if (cover?.kind === "barrier") {
          damageBlock(cover, b.dmg); b.dead = true;
          burst(b, "#e7c9ff", 4); continue;
        }
        if (dist(p, b) < (p.dashT > 0 ? s.diff.shots.reflectRadius : p.r + b.r)) {
          b.dead = true;
          if (p.dashT > 0) {
            burst(b, "#e7c9ff", 6);
            rite.counter(b, "shot"); s.stats.deflections++;
            // Keep the source's ID, never a reference to a dead body.
            const caster = s.enemies.find(o => o.id === b.owner && !o.dead && !o.hiddenNow && !map.blocked(b.x, b.y, o.x, o.y));
            const foe = caster || target(b, 600);
            if (foe) shoot(b, foe, "return", { dmg: 12 + 3 * s.wave, boltSpeed: 740 });
          } else takeHit(b.dmg, b.kind === "hex" ? "Cultist hex" : b.kind === "echo" ? "Elite’s echo" : "Bell volley", null, b);
        }
      }
      s.ebolts = s.ebolts.filter(b => !b.dead);
      s.zaps = s.zaps.filter(z => (z.t += dt) < z.ttl);
    }
    function enemyShot(e, angle, speed, dmg, kind) {
      s.ebolts.push({ x: e.x, y: e.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, r: 6, dmg, kind, wob: 0, owner: e.id });
    }

    // The dead -----------------------------------------------------------
    function conduct(e) {
      if (!e.enraged && e.hp <= e.maxHp * 0.5) {
        e.enraged = true; e.castCd = Math.min(e.castCd, 1.2);
        banner(e.type === "vesper" ? "The second chorus" : "The broken seal");
        cue("enrage", e, { type: e.type }); ring(e, 140, "#ff8d94");
        {
          // The Abbot rings two opposing doors. His Mother rings all
          // four in order. Each volley comes from the actual entrance.
          const aisles = e.type==="vesper" ? map.gates :
            [map.gates[s.forecast.first],map.gates[(s.forecast.first+2)%4]];
          for (const [i, {x,y}] of aisles.entries()) {
            const target = Math.atan2(p.y - y, p.x - x);
            const delay = untilBeat(1.05) + i * BEAT / HZ;
            s.blasts.push({ x, y, r: 32, t: delay, due: s.tick + Math.round(delay * HZ), duration: delay, kind: "chorus", dmg: 13 * s.diff.dmg,
              volley: [-0.36, -0.18, 0, 0.18, 0.36].map(a => a + target) });
          }
        }
      }
      const vesper = e.type === "vesper";
      const gap = vesper ? 4.8 : 5.6;
      // Bosses occupy space, but mere contact doesn't deal damage.
      // A hammer blow commits to the marked patch and pauses the caster.
      if (e.slamT > 0) {
        e.slamT -= dt;
        return;
      }
      if (e.attackCd <= 0 && !e.volley && e.tollCd > 1.1 && e.castCd > 0.5 && dist(e, p) < (vesper ? 94 : 82)) {
        const delay = untilBeat(vesper ? 0.7 : 0.8, BEAT / 2);
        e.slamT = delay + 0.25; e.attackCd = 2.8;
        warn(e, vesper ? 124 : 112, delay, "slam", vesper ? 25 : 18);
        return;
      }
      e.tollCd -= dt; e.castCd -= dt; e.summonCd -= dt;
      if (e.tollCd <= 0.85 && !e.volley) {
        // Calculate the actual rays once. The telegraph shows the gaps
        // that will still be there when the volley launches.
        const n = (vesper ? 12 : 8) + (e.enraged ? 2 : 0);
        const direct = Math.atan2(p.y - e.y, p.x - e.x);
        const angle = hunt ? hunt.chorus(e, direct) : direct;
        e.volley = Array.from({ length: n }, (_, i) => angle + TAU * i / n);
        e.tollCd = e.tollWind = untilBeat(0.76);
        cue("inhale", e, { delay: e.tollCd, type: e.type });
      }
      if (e.tollCd < 1e-8) {
        for (const a of e.volley) enemyShot(e, a, s.diff.shots[e.type], (vesper ? 13 : 11) * s.diff.dmg, "toll");
        e.volley = null; e.tollCd = gap * (e.enraged ? 0.8 : 1);
        cue("volley", e, { type: e.type }); shake(3);
      }
      // The first cast teaches the expanding ring. Vesper reprises it
      // after her four doors answer. Leave a breath before the volley.
      if (e.castCd <= 0 && !e.volley && (!e.sang ||
          (vesper && e.enraged && e.sang === 1 && !s.peal && !s.blasts.some(b => b.kind === "chorus")))) {
        e.sang = (e.sang || 0) + 1;
        rite.funeralWave(e);
        e.tollCd = Math.max(e.tollCd, 3.3);
        e.castCd = vesper ? 4 : 5;
        e.attackCd = Math.max(e.attackCd, 2);
      } else if (e.castCd <= 0) {
        e.castCd = (vesper ? 4.4 : 5.4) * (e.enraged ? 0.84 : 1);
        const n = vesper || s.diff.vengeance ? (e.enraged ? 3 : 2) : (e.enraged ? 2 : 1);
        const direct = Math.atan2(p.vy, p.vx) + (e.enraged ? 0.4 : 0);
        const a = hunt ? hunt.toll(e, direct) : direct;
        for (let i = 0; i < n; i++) {
          const d = i === 2 ? -108 : i * 108;
          warn({ x: clamp(p.x + Math.cos(a) * d, 20, 940), y: clamp(p.y + Math.sin(a) * d, 20, 620) },
            vesper ? 84 : 70, untilBeat(.91, BEAT / 2) + 0.25 * i, "toll", vesper ? 17 : 14);
        }
      }
      if (e.summonCd <= 0 && s.enemies.length < 26 && (e.summons || 0) < (vesper ? 5 : 2)) {
        e.summons = (e.summons || 0) + 1; e.summonCd = 9;
        for (let k = 0; k < (vesper && e.enraged ? 3 : 2); k++) {
          markGate({ type: vesper && !omen("silent") ? "wraith" : "husk", edge: k * 2, from: e });
        }
      }
    }
    function chant(e, d) {
      const can = d <= 270 && !e.hiddenNow && !map.fog(p.x, p.y) && !map.blocked(e.x, e.y, p.x, p.y);
      if (!can) { e.fireT = Math.max(0.6, e.fireT - dt); e.aimAngle = null; return false; }
      e.fireT -= dt;
      if (e.fireT <= 0.53 && e.aimAngle == null) {
        if (hunt && hunt.wait(e)) { e.fireT = .53; return false; }
        // Split the escaping lane on Torment. Lock both lines before the
        // first note so the gap can't follow a player after the warning.
        const fork=s.diff.vengeance && s.wave>=3;
        const lead=fork ? .22 : 0;
        const direct = Math.atan2(p.y+p.vy*lead-e.y,p.x+p.vx*lead-e.x);
        e.fireT = untilBeat(0.46, BEAT / 2);
        e.aimAngle = hunt ? hunt.line(e, direct, e.fireT) : direct;
        e.harmony = fork ? (hunt ? hunt.split(e) : e.aimAngle + .34*e.flank) : null;
        cue("chant", e, { delay: e.fireT });
      }
      if (e.fireT < 1e-8) {
        enemyShot(e, e.aimAngle, s.diff.shots.hex, e.dmg, "hex");
        if(e.harmony!=null) enemyShot(e,e.harmony,s.diff.shots.hex,e.dmg,"hex");
        cue("hex", e);
        e.fireT = 2.35; e.aimAngle = null; burst(e, "#c09df4", 4);
      }
      return d < 220 && d > 54;
    }
    function afflict(e) {
      if (map.field?.kind==="mire" && e.type!=="wraith" && e.type!=="thief" && map.field.contains(e)) slow(e,.38,.15,false);
      e.slowT = Math.max(0, e.slowT - dt);
      if (!e.slowT) e.slowF = 0;
      e.chillT -= dt; e.markT -= dt; e.shockCd -= dt;
      for (const z of s.zones) if (dist(e, z) < z.r + e.r) {
        ignite(e, z.dps, 0.35, CARD.pyre.name);
        if (z.slow) slow(e, 0.25, 0.12);
      }
      for (let i=0;i<map.fires.length;i++) if (s.lights[i] && dist(e,map.fires[i]) < WORLD.brazierR) {
        ignite(e, WORLD.brazierDps * (s.reward === "braziers" ? 2 : 1), 0.5, "Braziers"); break;
      }
      if (e.burnT > 0) {
        e.burnT -= dt;
        if (e.chillT > 0 && e.shockCd <= 0 && s.active.has("thermal")) {
          e.shockCd = 0.75;
          hurt(e, 12 + 0.8 * e.burnDps, "Thermal Shock", { silent: true });
          burst(e, "#ffe9a8", 7); sound("shock"); floating(e, "SHOCK", "#ffe9a8");
        }
        hurt(e, e.burnDps * dt, e.burnSource, { silent: true, continuous: true });
      }
      if (e.dead) return;
      const fog = !e.boss && e!==s.thief && !s.tail && dist(e, p) > 72 && map.fog(e.x, e.y);
      if (e.hiddenNow && !fog) e.ambushT = 0.85;
      e.hiddenNow = fog;
      if (e.ambushT > 0) e.ambushT -= dt;
    }
    function steal(e) {
      const fire=s.forecast.watch, d=dist(e,fire);
      e.animT+=dt*4;
      if (d<40 && !e.stealAt) {
        e.armor=false;
        e.stealAt=Ritual.nextBeat(s.tick, (s.diff.vengeance?4:6)*BEAT);
        cue("siphon",fire,{delay:(e.stealAt-s.tick)/HZ});
      }
      const speed=e.stealAt || e.staggerT>0 ? 0 : e.speed*(1-e.slowF);
      while(e.way<fire.path.length-1 && dist(e,fire.path[e.way])<14) e.way++;
      const target=fire.path[e.way], multiplier=speed/Math.max(1,dist(e,target));
      e.steerX=(target.x-e.x)*multiplier;
      e.steerY=(target.y-e.y)*multiplier;
      if (!e.stealAt || s.tick<e.stealAt) return;
      e.dead=true; physics.remove(e); s.thief=null;
      s.lights[fire.id]=false; s.stats.stolen++;
      s.beacon=null; nightStats.stolen=true;
      cue("stolen",fire); shake(5);
      const left=s.lights.filter(Boolean).length;
      banner(left ? "Flame lost  ·  "+left+" left" : "The last light dies");
      if (!left) {
        s.stats.cause="Last light"; s.phase="dying";
        s.dying={t:0,fallDir:1}; cue("death",p);
      }
    }
    function advanceEnemy(e) {
      afflict(e);
      if (e.dead) return;
      e.hitCd -= dt; e.flash -= dt; e.blockCd -= dt;
      e.staggerT = Math.max(0, e.staggerT - dt);
      e.atkPop = Math.max(0, e.atkPop - dt);
      if (e===s.thief) return steal(e);
      const d = dist(p, e), ghost = e.type === "wraith", brute = e.type === "brute";
      if (brute && !e.enraged && e.hp <= e.maxHp * 0.3) { e.enraged = true; floating(e, "ENRAGED", "#ef604b"); }
      if (e.boss) conduct(e);
      let speed = e.speed * (1 + s.deepen * 0.05) * (1 - e.slowF * (e.boss ? 0.5 : 1));
      if (e.enraged) speed *= 1.23;
      if (e.ambushT > 0) speed *= 1.25;
      if (s.tail && !e.boss) speed *= 1.32;
      for (const a of s.wrecks) if (dist(e, a) < a.r + e.r) { speed *= 0.55; break; }

      // Keep the lurch, with a minimum approach speed between strides.
      e.animT += dt * (2.2 + Math.hypot(e.vx, e.vy) / 26);
      const cadence = BEAT * (brute || e.boss ? 8 : 4), phase = Math.floor(e.wob * 1.25);
      const offset = hunt && !ghost ? hunt.gait(e, phase, cadence, s.tail) : phase;
      const cycle = e.sprung ? Hunt.cycle(s.tick, cadence, offset)
        : (s.tick / cadence * TAU + offset * TAU / 8) % TAU;
      e.gaitPulse = cycle < 1.15 ? 0 : cycle < 1.95 ? 1 : 0.45;
      if (!ghost) speed *= cycle < 1.15 ? 0.48 : cycle < 1.95 ? 1.93 : 0.98;
      e.twitchT -= dt; e.twitchFx -= dt;
      if (e.twitchT <= 0) { e.twitchT = 1.8 + 0.7 * Math.cos(e.wob + s.waveTime); e.twitchFx = 0.12; }

      let angle = Math.atan2(p.y - e.y, p.x - e.x);
      const sight = ghost || !map.blocked(e.x, e.y, p.x, p.y, true);
      if (ghost && d > 148) angle += e.flank * 0.58 * Math.min(1, (d - 148) / 180);
      else {
        if (e.route && (((d<205 || hunt?.peel(e,d)) && sight) || e.centerLane || dist(e,map.circle)<158)) e.route=null;
        if (e.route) {
          while (e.way<e.route.length && dist(e,e.route[e.way])<24) e.way++;
          if (e.way===e.route.length) e.route=null;
        }
        const step=e.route?.[e.way];
        const waypoint=step || ((!sight || e.centerLane) && map.waypoint(e.x,e.y));
        if (waypoint) {
          angle = Math.atan2(waypoint.y - e.y, waypoint.x - e.x);
          const b = step ? map.block(col(step.x), row(step.y)) : waypoint.obstacle;
          if (b && Floor.overlaps(e.x, e.y, e.r + 12, b.c, b.r)) {
            speed *= 0.18;
            if (e.blockCd <= 0) {
              e.blockCd = 0.72; e.atkPop = 0.22;
              damageBlock(b, e.dmg * (brute || e.boss ? 2.5 : 1.15), e);
            }
          }
        }
      }
      if (e.dead) return;
      if (hunt && sight) angle = hunt.steer(e, angle, d, s.tail);
      const chanting = e.type === "cultist" && chant(e, d);
      if (chanting && !hunt?.creep(e, d, s.tail)) speed *= 0.08;
      if (e.volley || e.slamT > 0) speed = 0;

      // Charges commit to the warning lane. Sidestepping really dodges.
      e.attackCd -= dt;
      if (e.windT > 0) {
        e.windT -= dt; speed = 0;
        if (e.windT < 1e-8) {
          e.windT = 0; e.chargeT = brute ? 0.62 : 0.39; e.attackCd = brute ? 5 : 3.45;
          cue("rush", e, { type: e.type, angle: e.lane });
        }
      } else if (e.chargeT > 0) {
        e.chargeT -= dt; angle = e.lane;
        speed = (brute ? 358 : 386) * (1 - 0.45 * e.slowF);
      } else if ((brute || ghost) && e.attackCd <= 0 && d < (brute ? 312 : 170) && d > 70 && sight && e.staggerT <= 0 && !hunt?.press(e,d,s.tail) && !hunt?.wait(e)) {
        const direct = Math.atan2(p.y - e.y, p.x - e.x);
        e.windT = e.windMax = untilBeat(brute ? 0.72 : 0.44, BEAT / 2);
        e.lane = hunt ? hunt.line(e, direct, e.windT) : direct;
        cue("wind", e, { type: e.type, delay: e.windT });
      }
      if (e.staggerT > 0) speed = 0;
      e.grip = e.chargeT > 0 || e.windT > 0 || e.volley || e.slamT > 0 ? 24 : e.staggerT > 0 ? 4 : brute || e.boss ? 6 : 11;
      e.steerX = Math.cos(angle) * speed; e.steerY = Math.sin(angle) * speed;

      // A jammed crowd will first realign with the lane, then bash
      // obstructions. Isolated stragglers can phase back onto the path.
      if (!ghost && !chanting && d > 62 && !e.windT && !e.staggerT && !e.volley && !(e.slamT > 0)) {
        e.stuckT += dt;
        if (e.stuckT > 1.2) {
          const stuck = Math.hypot(e.x - e.stuckX, e.y - e.stuckY) < 16;
          e.stuckX = e.x; e.stuckY = e.y; e.stuckT = 0;
          e.centerLane = stuck;
          e.jams = stuck ? (e.jams || 0) + 1 : 0;
          if (stuck) {
            const block = [...map.blocks.values()].find(b => Floor.overlaps(e.x, e.y, e.r + 12, b.c, b.r));
            if (block) damageBlock(block, e.dmg * 2, e);
            else if (e.jams >= (s.tail ? 2 : 3)) {
              e.phaseT = 1; e.jams = 0; e.body.collisionFilter.mask = 0;
              burst(e, "#a3b1e2", 6);
            }
          }
        }
      }
      if (e.dead) return;
      if (e.phaseT > 0) {
        e.phaseT -= dt;
        if (e.phaseT <= 0 && map.open(e.x, e.y, 19)) e.body.collisionFilter.mask = 0xffffffff;
        else {
          e.phaseT = Math.max(e.phaseT, dt);
          e.steerX = (p.x - e.x) / Math.max(1, d) * 116; e.steerY = (p.y - e.y) / Math.max(1, d) * 116;
          e.hitCd = 0.4;
        }
      }
      if (!e.boss && d < e.r + p.r + 2 && e.hitCd <= 0 && e.windT <= 0 && e.staggerT <= 0) {
        e.hitCd = 0.92; e.atkPop = 0.22;
        takeHit(e.dmg * (1 + 0.03 * s.deepen) * (e.ambushT > 0 ? 1.25 : 1), ENEMIES[e.type].name, e);
        e.ambushT = 0;
      }
    }

    function tripwires() {
      // Damage once per enemy per barricade, including after a re-link.
      // Use a snapshot as the final trip can break its own stake.
      for (const line of s.wires) {
        const b=line.wall;
        for (const e of s.enemies) {
          if (e.dead || e.crossed?.has(b) || March.distance(line,e)>e.r*.78+3) continue;
          (e.crossed ||= new Set()).add(b);
          line.last=s.tick;
          s.stats.snares++;
          slow(e,TERRAIN.chainSlow,TERRAIN.chainTime);
          // Only the first chain can crack a thief's lantern. A second
          // still catches and slows it, without stacking the large hit.
          const crack=e===s.thief && e.crossed.size===1;
          if (rules.snare) rules.snare(line,e,crack);
          const bonus=crack ? Math.round(e.maxHp*TERRAIN.chainTheft) : 0;
          hurt(e, March.damage(s.wave,line.source)+bonus, "Bell chain", {silent:true,vector:line});
          if (crack) floating(e,"CRACK  −"+bonus,"#ffd976",56);
          cue("snare",e,{angle:Math.atan2(line.dy,line.dx)});
          damageBlock(b,TERRAIN.chainWear);
          if (b.hp<=0) break;
        }
      }
    }

    function collisions() {
      for (const { e, impact, obstacle } of physics.step()) {
        if (e.dead) continue;
        if (e.type === "brute" && e.chargeT > 0) {
          e.chargeT = 0; e.staggerT = 1.15;
          hurt(e, 16 + s.wave * 2, "Wall slam");
          if (obstacle) damageBlock(obstacle, 58, e);
          burst(e, "#ac937a", 12); floating(e, "STUN", "#ffdc87"); cue("slam", e, { angle: e.lane });
        } else if (e.boss && obstacle) damageBlock(obstacle, 50, e);
        else if (impact > 235 && !e.boss && !e.chargeT) {
          hurt(e, (impact - 210) * 0.09, "Wall slam", { silent: true });
          e.staggerT = Math.max(e.staggerT, 0.32); burst(e, "#ae967b", 5);
        }
      }
    }
    function collect() {
      const font = s.active.has("font-chalice") && s.towers.find(t => t.type === "font");
      for (const a of s.shards) {
        a.age += dt; a.t += dt * 3;
        const toFont = font && dist(a, font) < Cards.reach(s,font);
        const target = toFont ? font : p, d = dist(a, target);
        if (d > p.collectR + (p.dashT > 0 ? 66 : 0) && !toFont && !a.drawn) continue;
        a.drawn = true;
        if (d < 23) {
          a.got = true; s.ashes += a.value;
          s.stats.ashPicked += a.value;
          if (toFont) mend(a.value * 0.3);
          rite.charge(1);
          cue("ash", target, { value: a.value, charge: s.knell.charge });
        } else {
          const speed = (toFont ? 280 : 535) * dt;
          a.x += (target.x - a.x) / d * speed; a.y += (target.y - a.y) / d * speed;
        }
      }
      s.shards = s.shards.filter(a => !a.got && a.age < 24);
    }

    // Falls finish as lightweight physical debris. The headless run
    // simulates the same bodies as the rendered one.
    function falls() {
      for (const d of s.dyingFx) {
        d.t += dt; d.vx *= 0.92; d.vy *= 0.92;
        d.x = clamp(d.x + d.vx * dt, 17, WORLD.w - 17); d.y = clamp(d.y + d.vy * dt, 17, WORLD.h - 17);
        if (d.t < d.dur) continue;
        const c = { type: d.type, x: d.x, y: d.y, s: d.r * 3.4, t: 0, dir: d.fallSide, vx: d.vx, vy: d.vy,
          rotZ: d.fallSide * 1.35, sy: 0.60, jerkT: 0.7 + (d.x % 11) * 0.05, jerk: 0, mass: 0.45 };
        physics.corpse(c); s.corpses.push(c);
        s.decals.push({ x: d.x, y: d.y, r: d.r * 1.15, a: 0.34 });
      }
      s.dyingFx = s.dyingFx.filter(d => d.t < d.dur);
      for (const c of s.corpses) {
        c.t += dt;
        if (c.jerkT && c.t >= c.jerkT) { c.jerkT = 0; c.jerk = 1; }
        c.jerk = Math.max(0, c.jerk - dt * 3.2);
        if (c.t >= 1.65) physics.remove(c);
      }
      s.corpses = s.corpses.filter(c => c.t < 4);
      if (s.decals.length > 110) s.decals.splice(0, s.decals.length - 110);
    }
    function death() {
      const d = s.dying;
      d.t += dt;
      if (d.t >= 1.78 && !d.landed) {
        d.landed = true; shake(5); burst(p, "#6b6257", 16); cue("fall", p);
      }
      if (d.t >= 3 && !d.snatched) {
        d.snatched = true; d.snatchT = d.t; burst(p, "#070407", 20); shake(3); cue("snatch", p);
      }
      if (d.t >= 4.1) return finish(false);
      for (const e of s.enemies) if (!e.dead) {
        const distP = dist(e, p), f = distP > 64 + e.r ? e.speed * 0.18 / distP : 0;
        e.steerX = (p.x - e.x) * f; e.steerY = (p.y - e.y) * f;
        e.flash = Math.max(0, e.flash - dt);
      }
      p.steerX = p.steerY = 0;
      physics.step();
      for (const b of [...s.bolts, ...s.ebolts]) { b.x += b.vx * dt * 0.1; b.y += b.vy * dt * 0.1; }
    }
    function step(input = {}) {
      if (s.phase === "dying") return death();
      if (s.phase !== "wave") return;
      // Observe a completed tick before any steering, attacks or new
      // arrivals. The input for this tick never reaches the pack.
      if (hunt) hunt.observe(s.tick, p.x, p.y, s.enemies,
        s.thief || s.pending.some(a => a.type === "thief") ? s.forecast.watch : null,
        s.tail, {watch:s.forecast.watch,hands:s.hands,shots:s.ebolts,beacon:s.beacon,blasts:s.blasts,bolts:s.bolts});
      // Announce the pack's commitment exactly once, alongside the eye
      // glint. It can't give away a sighting still in the delay queue.
      if (hunt?.call?.at === s.tick) cue("packCall", p, { type: hunt.call.name });
      s.tick++; s.time += dt; s.waveTime = s.tick / HZ;
      advancePlan();
      s.tail = !s.unspawned && !s.pending.length && s.enemies.length <= 4;
      move(input);
      rite.step(input);
      if (s.phase !== "wave") return;
      map.updateFlow(p);
      cords?.step();
      tripwires(); fire(); projectiles();
      if (s.phase !== "wave") return;
      hazards();
      if (company && s.phase === "wave") Road.trap(s,{hurt,takeHit,cue,burst,ring});
      for (const e of s.enemies) {
        if (s.phase !== "wave") break;
        if (!e.dead) advanceEnemy(e);
      }
      if (s.phase !== "wave") return;
      collisions();
      if (s.phase !== "wave") return;
      p.dashT = Math.max(0, p.dashT - dt);
      s.enemies = s.enemies.filter(e => !e.dead);
      s.zones = s.zones.filter(z => (z.ttl -= dt) > 0);
      s.wrecks = s.wrecks.filter(w => (w.ttl -= dt) > 0);
      falls(); collect();
      if (!s.unspawned && !s.pending.length && !s.enemies.length) dawn();
    }
    const skipDeath = () => { if (s.phase === "dying" && s.dying.t >= 1.5) finish(false); };
    if (s.road) s.checkpoint=checkpointAtDawn;
    return Object.assign(s, { openPack, takeCard, takeReward, travel, towerError, place, upgrade,
      barrierError, raise, reclaim, begin, step, skipDeath });
  }
  return { create, HZ, dt, planTowers };
});
