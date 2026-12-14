/* The Bell Road. Each fork trades a present fight and a blessing for
   the company you will have to face when the next great bell rings. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("../balance.js"), require("../cards.js"));
  else root.BellRoad = build(root.GRIM, root.GrimCards);
})(globalThis, function (G, Cards) {
  "use strict";
  const fields = {
    none: { name: "The first watch", desc: "Keep one fire lit. The gold path leads to the one in danger." },
    mire: { name: "Still water", desc: "Blue pools slow the walking dead. Bait them into the water." },
    vent: { name: "Cinder vents", desc: "Red grates burn you and the dead. Leave when the rim fills." },
    echo: { name: "Echo stones", desc: "Place a tower on a white seal to fire 25% faster." },
  };
  const gifts = {
    rampart: {
      name: "Mason’s seal",
      short: "Magic tower",
      desc: "A tower of Magic rarity or better in your first pack.",
      kind: "tower",
    },
    steel: {
      name: "Iron tithe",
      short: "Magic weapon",
      desc: "A weapon of Magic rarity or better in your first pack.",
      kind: "weapon",
    },
    relic: {
      name: "Saint’s grave",
      short: "Magic relic",
      desc: "A relic of Magic rarity or better in your first pack.",
      kind: "relic",
    },
    coin: { name: "Ash cart", short: "+28 ash", desc: "Take 28 ash before you build." },
    guard: { name: "Pilgrim’s rest", short: "+32 health", desc: "Mend up to 32 health before you build." },
    forge: { name: "A second seal", short: "Extra pack", desc: "Open an extra free pack here." },
    hush: {
      name: "Hush money",
      short: "Slower foes",
      desc: "All enemies move 15% slower tonight.",
      reward: "doors",
    },
    power: {
      name: "Black incense",
      short: "Stronger ring",
      desc: "Towers in the ring deal 45% extra damage tonight.",
      reward: "blood",
    },
    storm: {
      name: "Silver oath",
      short: "Stronger bolts",
      desc: "Your crossbow and dash deal 25% more damage tonight.",
      reward: "bell",
    },
  };
  const companies = {
    c: { name: "Cultists", type: "cultist", hint: "Break their line of sight." },
    b: { name: "Brutes", type: "brute", hint: "Lead a charge into stone." },
    w: { name: "Wraiths", type: "wraith", hint: "Walls cannot stop them." },
    p: { name: "Plague bearers", type: "plague", hint: "Back away before they burst." },
    h: { name: "Husks", type: "husk", hint: "Cut through their column." },
  };
  const rows = [
    [
      [
        "Cinder Gate",
        515,
        1349,
        "gate",
        "court",
        "Four coals in the mouth of a dead city. Carry one to the last bell.",
      ],
    ],
    [
      ["Drowned Parish", 209, 1108, "fen", "locks", "All the windows look down into the water."],
      ["The Bell Kiln", 804, 1128, "kiln", "works", "The founders poured their own teeth into the bronze."],
    ],
    [
      ["The Bone Quay", 139, 941, "tomb", "crypt", "The boats are laden with the same man, over and over."],
      ["Hanger’s Wood", 496, 972, "wood", "rib", "The pines creak in time with your breathing."],
      ["The Charnel", 862, 928, "tomb", "crown", "The youngest bones have grown a second shadow."],
    ],
    [
      ["Widow’s Ford", 256, 787, "fen", "steps", "A ferryman offers to take your place. He has your voice."],
      ["Ash Chapel", 738, 741, "kiln", "locks", "Warm handprints cover the inside of the doors."],
    ],
    [
      [
        "The Abbot’s Bridge",
        614,
        532,
        "abbey",
        "bridge",
        "He counts the living as they cross. He has never counted past one.",
      ],
    ],
    [
      ["The White Stair", 212, 1178, "ice", "steps", "Bare footprints climb the wall beside the stairs."],
      ["Red Quarry", 802, 1157, "rust", "works", "Every hammer strikes the same note. One of them is your heart."],
    ],
    [
      ["Ossuary of Snow", 137, 932, "tomb", "crypt", "The snow has been falling up from the graves."],
      ["The Blind Choir", 507, 971, "spire", "crown", "A hundred throats rehearse your last breath."],
      ["Gallows Hill", 877, 913, "wood", "locks", "Someone has tied a bell to every branch."],
    ],
    [
      ["Frost Reliquary", 119, 704, "ice", "rib", "Something is thawing under the saints."],
      ["The Iron Vein", 382, 731, "rust", "steps", "The mountain bleeds when the bells swing."],
      ["Lake of Glass", 665, 691, "ice", "locks", "Under the ice, a knight walks a step ahead of you."],
      [
        "The Scorched Font",
        889,
        714,
        "rust",
        "crypt",
        "The baptismal water has been boiling for a hundred years.",
      ],
    ],
    [
      ["The Empty Choir", 257, 467, "spire", "works", "All the mouths have turned toward the door."],
      ["Last Sepulchre", 781, 449, "tomb", "rib", "The last stone bears tomorrow’s date."],
    ],
    [["Vesper’s Belfry", 523, 218, "heart", "crown", "The last rope moves. There is no hand on it."]],
  ];
  // Both plates cover 1536 units. Overlap them at the Abbot’s Bridge
  // to give every landmark one permanent position throughout the climb.
  const extent = 2400;
  const coords = (node) => ({ x: node.x, y: node.y + (node.night <= 5 ? extent - 1536 : 0) });
  const bossName = (night) => (night < 6 ? "the Abbot" : "Vesper");
  const pick = (a, r) => a[Math.floor(r() * a.length)];
  function graph(seed) {
    const sites = rows.map((row, i) => {
      const night = i + 1,
        late = night > 5;
      const r = G.rng(seed ^ Math.imul(night, 0x35f17abb));
      const options =
        night === 2 ? ["c", "h", "b"] : night === 3 ? ["b", "w", "c", "h"] : ["c", "b", "w", "p", "h"];
      const bands = G.shuffle(options, r);
      const tools = G.shuffle(["steel", "rampart", "relic", "coin"], r);
      const tactics = G.shuffle(["storm", "power", "hush", "forge"], r);
      const flip = Number(r() < 0.5);
      return row.map(([name, x, y, region, form, line], j) => {
        const id = night + "." + j;
        const size = rows[i + 1]?.length || 0;
        const exits = !size ? [] : size === 1 ? [0] : size === 2 ? [0, 1] : [j, j + 1];
        const fork = row.length > 1;
        const code = bands[j];
        const n = { h: late ? 10 : 7, c: late ? 5 : 3, p: late ? 5 : 3, w: late ? 7 : 4, b: late ? 3 : 2 }[code];
        const company = fork ? { ...companies[code], code, count: n, id, home: name } : null;
        const gift = fork ? ((j + flip) % 2 ? tactics : tools)[Math.floor(j / 2)] : null;
        return {
          night,
          index: j,
          id,
          name,
          x,
          y,
          region,
          form,
          line,
          company,
          gift,
          exits,
          seed: (seed ^ Math.imul(night * 7 + j + 3, 0x45d9f3b)) >>> 0,
        };
      });
    });
    return sites;
  }
  function create(seed) {
    return { sites: graph(seed), current: null, track: [], shadows: [], offers: [] };
  }
  // Intersect forward reachability with the routes back from a chosen
  // landmark. The mark belongs to the player and has no effect on plans.
  function trail(road, id = road.mark) {
    if (!id || !road.current) return;
    const { sites, current } = road;
    const goal = sites.flat().find((p) => p.id === id);
    if (!goal || goal.night <= current.site.night) return;
    const open = new Set([current.site]);
    for (const site of open) {
      if (site.night === goal.night) break;
      for (const j of site.exits) open.add(sites[site.night][j]);
    }
    if (!open.has(goal)) return;
    const path = new Set([goal]);
    for (let k = goal.night - 2; k >= current.site.night - 1; k--) {
      for (const site of sites[k])
        if (open.has(site) && site.exits.some((j) => path.has(sites[k + 1][j]))) path.add(site);
    }
    return { goal, path };
  }
  function options(s) {
    const road = s.road,
      step = s.wave;
    const choices = road.current ? road.current.site.exits : [0];
    const low = s.player.hp <= s.player.maxHp * 0.55;
    return choices.map((idx, i) => {
      const site = road.sites[step][idx];
      const passed = choices.length === 2 ? road.sites[step][choices[1 - i]].company : null;
      const chief = G.waveSpec(step + 1).boss;
      let gift = site.gift;
      if (low && (chief || i === site.night % 2)) gift = "guard";
      if (chief && !gift) gift = step === 4 ? "hush" : "power";
      const promise = gifts[gift]?.kind;
      if (promise && !G.CARDS.some((c) => c.kind === promise && Cards.eligible(s, c.id))) gift = "coin";
      const band = chief ? road.shadows.slice() : site.company ? [site.company] : [];
      return { site, gift, band, passed, chief };
    });
  }
  function enter(road, offer) {
    const { site, band, gift, passed, chief } = offer;
    if (chief) road.shadows = [];
    if (passed) road.shadows.push(passed);
    road.track.push({
      id: site.id,
      gift,
      passed: passed?.id || null,
      called: offer.called?.id || null,
      band: band.map((b) => b.id),
    });
    road.offers = [];
    road.current = offer;
    if (road.mark && !trail(road)) delete road.mark;
  }
  // Count only the companies left on this side of the bridge. A preview
  // can add one group to the guard. Coming back to the road after travel
  // must not count it twice. At the bell, enter() has cleared shadows.
  function reinforcements(road, plan) {
    const waiting = plan.chief ? plan.band : road.shadows;
    const open = road.offers.some((p) => p === plan || p.early === plan);
    const joining = open ? plan.passed || null : null;
    const called = open ? plan.called || null : null;
    const present = waiting.reduce((n, group) => n + group.count, 0);
    return {
      waiting,
      joining,
      called,
      present,
      total: present + (joining?.count || 0),
    };
  }
  function collect(s, offer) {
    const { gift } = offer;
    if (!gift) return;
    const boon = gifts[gift];
    if (boon.reward) s.reward = boon.reward;
    if (gift === "coin") s.ashes += 28;
    if (gift === "forge") s.freePacks++;
    if (gift === "guard") s.player.hp = Math.min(s.player.maxHp, s.player.hp + 32);
    if (boon.kind) s.road.draft = boon.kind;
  }
  // Share decisions, never a save file. Each fork has four choices
  // (left/right, with/without the bell). A dot leaves it to the knight.
  const forks = [2, 3, 4, 6, 7, 8, 9];
  const pathCode = (s) => (typeof s === "string" && /^[0-3.]{0,7}$/.test(s) ? s.replace(/\.+$/, "") : "");
  function trace(road) {
    const { track, sites } = road;
    let way = "";
    for (const n of forks) {
      const step = track[n - 1];
      if (!step) break;
      const place = sites[n - 1].find((o) => o.id === step.id);
      const from = sites[n - 2].find((o) => o.id === track[n - 2].id);
      way += from.exits.indexOf(place.index) + (step.called ? 2 : 0);
    }
    return way;
  }
  return {
    graph,
    create,
    trail,
    options,
    enter,
    reinforcements,
    collect,
    fields,
    gifts,
    companies,
    coords,
    extent,
    bossName,
    forks,
    pathCode,
    trace,
  };
});
