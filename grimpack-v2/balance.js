/* Grimpack • combat and economy data, shared by the browser and Node. */
(function (root) {
  "use strict";

  // Rarity improves the same card. It never multiplies both damage and rate.
  const RARITIES = [
    { name: "Common", color: "#ded6c2", weight: 51, mult: 1 },
    { name: "Magic", color: "#78aaff", weight: 29, mult: 1.20 },
    { name: "Rare", color: "#ffcf52", weight: 14, mult: 1.45 },
    { name: "Epic", color: "#ce90ff", weight: 4.5, mult: 1.75 },
    { name: "Legendary", color: "#ff8739", weight: 1.5, mult: 2.1 },
  ];
  const KIND_WEIGHTS = { tower: 32, weapon: 30, relic: 24, consumable: 14 };
  const CARDS = [
    ["spire", "tower", "Bone Spire", "Pierces ranks of lesser dead."],
    ["bell", "tower", "Grave Bell", "Slows nearby foes with each toll."],
    ["pyre", "tower", "Soul Pyre", "Bombards clusters and scorches the ground."],
    ["frost", "tower", "Frost Obelisk", "Bursts into ice on impact."],
    ["gallows", "tower", "Gallows Tree", "Marks the strongest foe. All attacks benefit."],
    ["font", "tower", "Blood Font", "Shelter here to mend. Haste affects nearby towers."],
    ["hellfire", "weapon", "Hellfire Rounds", "Adds damage to every bolt."],
    ["twin", "weapon", "Twin Seal", "Side bolts split off from your main shot."],
    ["cadence", "weapon", "Reaper’s Cadence", "Fire more volleys each second."],
    ["pierce", "weapon", "Piercing Sigil", "Line up the dead for a single shot."],
    ["axe", "weapon", "Executioner’s Mass", "Raises critical chance and impact."],
    ["chill", "weapon", "Gravechill Rounds", "Your shots chill their victims."],
    ["storm", "weapon", "Storm Sigil", "Each hit counts, even on a piercing bolt."],
    ["boots", "relic", "Gravewind Boots", "Move faster. Dash more often."],
    ["chalice", "relic", "Sanguine Chalice", "Mend slowly in combat."],
    ["magnet", "relic", "Ashen Lodestone", "Draw in distant ashes as you fight."],
    ["ward", "relic", "Widow’s Ward", "Blocks a hit, then recharges in combat."],
    ["thorns", "relic", "Thornmail Mantle", "Strike nearby foes when hurt."],
    ["brand", "relic", "Martyr’s Brand", "Your crossbow grows fiercer as health falls."],
    ["vial", "consumable", "Blood Vial", "Drink it now. The dark can wait."],
    ["draught", "consumable", "Wrath Draught", "Strengthens knight and towers for one night."],
    ["candle", "consumable", "Saint’s Candle", "Survive a fatal hit once, even on a later night."],
    ["seal", "consumable", "Gilded Seal", "Keep one card from a richer choice."],
  ].map(([id, kind, name, blurb]) => ({
    id, kind, name, blurb, art: "assets/" + (kind === "tower" ? "tower-" : "icon-") + (id === "spire" ? "bone" : id) + ".jpg",
  }));
  const CARD = Object.fromEntries(CARDS.map(c => [c.id, c]));

  const TOWERS = {
    spire:   { dmg: 12, rate: 1.85, range: 230, boltSpeed: 730, pierce: 1 },
    bell:    { dmg: 19, rate: 0.60, range: 145, slow: 0.28, slowSecs: 1.05 },
    pyre:    { dmg: 17, rate: 0.68, range: 245, boltSpeed: 470, burnDps: 11, burnSecs: 2.5, blast: 55 },
    frost:   { dmg: 25, rate: 0.84, range: 235, boltSpeed: 610, slow: 0.38, slowSecs: 1.65, blast: 64 },
    gallows: { dmg: 53, rate: 0.48, range: 350, boltSpeed: 800, markSecs: 3.6, markAmp: 0.15 },
    font:    { range: 136, healPerSec: 0.62, haste: 0.18 },
  };
  // At level four an upgrade changes what the tower can do.
  const TRAITS = {
    spire: "Hits splash for 25% damage.",
    bell: "Tolls erase nearby enemy shots.",
    pyre: "Burning ground slows foes by 25%.",
    frost: "Ice stuns ordinary foes briefly.",
    gallows: "Marks amplify damage by 30%.",
    font: "Take 20% less damage in range.",
  };
  const PLAYER_BASE = {
    hp: 100, maxHp: 100, speed: 225, dmg: 13, rate: 2.15, proj: 1, pierce: 0, critC: 0.05, critM: 1.85,
    r: 18, collectR: 66, dashDelay: 2.5, sidePower: 0, regen: 0, thorns: 0, brand: 0,
    shieldMax: 0, shieldCd: 0, revive: 0, wrath: 0, chillSlow: 0, chillSecs: 0, stormEvery: 0, stormPower: 0,
  };
  const ENEMIES = {
    husk:    { name: "Husk", hp: 24, speed: 77, dmg: 8, r: 16, ash: 1, mass: 1 },
    cultist: { name: "Cultist", hp: 20, speed: 94, dmg: 8, r: 15, ash: 1, mass: 0.9 },
    wraith:  { name: "Wraith", hp: 16, speed: 133, dmg: 7, r: 14, ash: 1, mass: 0.55 },
    brute:   { name: "Brute", hp: 90, speed: 56, dmg: 15, r: 24, ash: 3, mass: 3.4 },
    plague:  { name: "Plague bearer", hp: 36, speed: 67, dmg: 9, r: 18, ash: 2, mass: 1.15 },
    thief:   { name: "Flame thief", hp: 82, speed: 75, dmg: 0, r: 22, ash: 5, mass: 2.3 },
    abbot:   { name: "The Abbot", hp: 2330, speed: 61, dmg: 17, r: 31, ash: 16, mass: 7 },
    vesper:  { name: "Vesper, Mother of Bells", hp: 9900, speed: 68, dmg: 22, r: 38, ash: 30, mass: 9 },
  };

  // Score the assault in seconds, always on a half-second beat. From the
  // main door (0), 1 and 3 are the flanks, 2 is opposite. A breach (4)
  // rises from under the floor near the knight. Within each rank, pairs
  // emerge a half beat apart. Composition, previews and actual spawns all
  // come from this single score. Put the shield in front of the singers.
  const TROOPS = { h:"husk", c:"cultist", w:"wraith", b:"brute", p:"plague" };
  // One marked thief outside boss fights. Its task is independent of
  // contact damage. It can't hurt the knight or hide in the grave fog.
  const THEFTS = [
    // appearance, HP, seconds to cross an unobstructed aisle
    [7,82,5.2], [7,132,4.9], [9,182,4.7], [11,255,4.6], null,
    [12,395,4.5], [13,550,4.4], [15,700,4.3], [17,930,4.2], null,
  ];
  const NIGHTS = [
    ["The Wake",1,1,null,
      "A column, then a flank. Stretch a chain across the busiest aisle.",
      [[1,0,"hhhhc"],[2,1,"hhc"],[4,4,"hhc"],[5,0,"hhhc"],[7,1,"hhh"],
       [9,0,"hhc"],[10,4,"hhh"],[12,0,"hhhhc"],[13,1,"hhc"],[15,0,"hh"]]],
    ["Hollow Choir",1.13,1.02,null,
      "Two choirs fire across the floor. Break their sight behind stone.",
      [[1,0,"hhhccc"],[1,2,"hhcc"],[3,4,"hhc"],[5,0,"hhhhcc"],[6,2,"hhcc"],
       [8,4,"hcc"],[10,2,"hhhhcc"],[12,0,"hhhcc"],[14,4,"hhc"],[15,0,"hhcc"],[17,2,"hhh"]]],
    ["Pale Riders",1.27,1.06,null,
      "Riders cut straight through walls. Watch both wings after the first charge.",
      [[1,0,"bhhhcc"],[2,1,"wwww"],[3,3,"www"],[5,0,"hhhhcc"],[6,4,"hhww"],
       [8,0,"bhhhh"],[9,1,"www"],[10,3,"www"],[12,0,"hhhhcc"],[14,4,"wwcc"],
       [16,0,"bhhhcc"],[17,3,"wwww"],[19,1,"www"],[20,0,"hhc"]]],
    ["The Rot",1.49,1.10,null,
      "Plague bearers follow the dead. Kill one in a choke and escape its blast.",
      [[1,0,"hhpphhc"],[2,1,"bhhcc"],[4,4,"hppw"],[6,0,"bhhpphc"],[7,1,"hhwc"],
       [9,4,"pwc"],[10,1,"hhhppcc"],[12,0,"bhhhcc"],[14,4,"hhpw"],[16,0,"hhpphhw"],
       [18,1,"bhhwc"],[19,4,"pwwc"],[21,0,"hhhpcc"],[23,1,"wwp"]]],
    ["The Abbot",1.72,1.12,["abbot",14],
      "Hide behind stone or a barricade when the Abbot sends the funeral wave.",
      [[1,0,"bhhhcc"],[1,2,"hhhww"],[3,4,"hpc"],[5,0,"bhhhww"],[7,2,"hhpcc"],
       [9,4,"pww"],[10,0,"hhhhcc"],[12,2,"bhhww"],[14,0,"hhcc"],[16,4,"whc"],
       [18,2,"hhphh"],[20,0,"whhc"],[22,4,"ww"],[24,2,"hhc"]]],
    ["Broken Doors",2.10,1.17,null,
      "Brutes charge in pairs. Step behind a pillar and let the first break its neck.",
      [[1,0,"bbhhcc"],[2,1,"bhhhw"],[3,4,"wwp"],[5,0,"bbhphhc"],[6,2,"bhhcc"],
       [8,1,"hhhwwp"],[9,4,"bhhc"],[11,0,"bbhphc"],[13,2,"hhhwwc"],[15,1,"bbhcc"],
       [16,4,"pwwp"],[18,0,"bbhhcc"],[20,1,"bhhwwc"],[22,2,"bbhhpp"],[23,4,"hhcw"],
       [25,0,"bbhhcc"],[27,1,"wwpp"]]],
    ["The Procession",2.67,1.2,null,
      "One long funeral train. Pierce it lengthwise or set the bottleneck on fire.",
      [[1,0,"bhhhphhc"],[2,3,"hhcc"],[3,0,"hhphhhhcc"],[4,3,"wwc"],[5,0,"hhpbhhh"],[6,4,"bwwwc"],
       [8,0,"bhhhphhc"],[9,4,"wwcc"],[10,3,"hhwwcc"],[11,0,"hhpbhhpc"],[13,0,"hhphhhcc"],
       [14,4,"bwphwc"],[16,0,"bhhhphhc"],[18,3,"hhwwcc"],[19,0,"hhpbhhpc"],[20,4,"whwc"],
       [21,0,"bhhhphhc"],[22,4,"bwpww"],[23,3,"wwc"],[24,0,"hhpbhhpc"],[26,3,"hhwwcc"],[27,4,"wwcc"],[28,0,"hhhpphcc"]]],
    ["Cold Vigil",3.17,1.24,null,
      "Alternating wings of wraiths. Save a dash for the return charge.",
      [[1,0,"bhhhppcc"],[1,2,"hhhpcc"],[2,1,"wwww"],[3,3,"wwww"],[5,0,"bhhhhcc"],
       [6,4,"pwwh"],[8,3,"wwwcc"],[9,1,"wwwcc"],[10,2,"bbhhhphc"],[12,0,"hhphhcc"],
       [14,4,"pwww"],[16,1,"wwww"],[17,3,"wwww"],[18,2,"bbhhhhcc"],[20,0,"bhhhppcc"],
       [22,4,"hhwww"],[24,3,"wwwcc"],[25,1,"wwwcc"],[26,2,"bbhhhphc"],[28,0,"bhhhppcc"],
       [30,4,"wwcc"],[31,2,"hhww"]]],
    ["Last Rites",3.75,1.29,null,
      "The assault turns around the nave. The last four doors open together.",
      [[1,0,"bbhhhppcc"],[2,1,"hhwwc"],[4,1,"bbhhhhcc"],[5,4,"pwwh"],[6,2,"bhhhppcc"],
       [8,3,"bbhhwwcc"],[10,0,"bbhhphhc"],[11,4,"hhwwc"],[13,1,"bbhhhhcc"],[15,2,"bhhhppcc"],
       [17,3,"bhhhwwcc"],[18,4,"pwwh"],[20,0,"bbhhphhc"],[22,1,"bhhhhcc"],[24,2,"bhhhphcc"],
       [26,3,"bbhhwwc"],[27,4,"phww"],[29,0,"bhhhppcc"],[31,2,"bhhwwcc"],
       [33,0,"bhhc"],[33,1,"phhc"],[33,2,"bhhc"],[33,3,"wwcc"]]],
    ["Mother of Bells",4.59,1.35,["vesper",26],
      "At half health Vesper rings all four gates. Keep cover for her second wave.",
      [[1,0,"bhhhppcc"],[1,2,"bhhhcc"],[3,1,"hhwwwc"],[5,4,"phww"],[6,0,"bbhhhhcc"],
       [8,3,"bhhhpcc"],[10,2,"hhppwwc"],[12,1,"bbhhhcc"],[14,4,"pwww"],[15,0,"bbhhhphc"],
       [17,3,"bhhpwwc"],[19,2,"bbhhhcc"],[21,4,"hpww"],[23,0,"bhhhpcc"],[25,1,"hhhww"],
       [27,3,"bhhpcc"],[29,2,"hhwwc"],[31,4,"hhpw"],[33,1,"bhhhcc"],[35,3,"hhww"],
       [37,2,"phhcc"],[39,4,"wwh"],[40,0,"ccc"],[40,2,"ccc"]]],
  ].map(([name,hpScale,dmgScale,chief,tip,ranks],i) => {
    const mix = {husk:0,cultist:0,wraith:0,brute:0,plague:0};
    for (const [t,door,rank] of ranks) for (const key of rank) mix[TROOPS[key]]++;
    const theft=THEFTS[i];
    if(theft) mix.thief=1;
    return {name,hpScale,dmgScale,tip,ranks,mix,duration:ranks.at(-1)[0]+1,
      thief:theft && { entry:theft[0],hp:theft[1],travel:theft[2] },
      boss:chief?.[0] || null, entry:chief?.[1], count:Object.values(mix).reduce((a,b)=>a+b,0),
      eliteCount:Math.floor((i+1)*.6)};
  });
  const waveSpec = w => NIGHTS[w - 1];

  const PACK = { cardsPerPack: 3, baseCost: 38, costStep: 16, maxFieldTowers: 6, upgradeCosts: [18, 30, 46, 66],
    traitLevel: 4, towerLevelCap: 5 };
  const WORLD = {
    w: 960, h: 640, circle: { x: 480, y: 320, r: 118 }, consecration: 1.15, blood: 1.45,
    knightDamage: 1.15, knightRate: 1.10, deepenEvery: 12, wane: 14,
    braziers: [{ x: 140, y: 92 }, { x: 828, y: 86 }, { x: 136, y: 552 }, { x: 830, y: 556 }],
    brazierR: 76, brazierDps: 11, beaconSeconds: 13, beaconAsh: 12,
  };
  const TERRAIN = { rubbleHp: 42, barrierCost: 12, barrierHp: 112, barrierMax: 6,
    perchRadius: 25, perchRange: 1.3, chainRange: 304, chainWear: 10, chainTheft: 1/3, chainSlow: .48, chainTime: 1.25 };
  const TILE = 40, COLS = WORLD.w / TILE, ROWS = WORLD.h / TILE;

  // Two beats per second. Attacks use the simulation's integer clock,
  // even when the sound is muted or the audio device is asleep.
  const BEAT = 30;
  const KNELL = { cost: 24, first: 24, dawn: 8, dash: 2, counter: 4,
    radius: 166, echoRadius: 64, echoes: 3, graceTicks: 8 };
  // Impact times in seconds. The long first breath teaches the dodge.
  // In the boss fights a hand breaks up circling between volleys.
  const REACH = [
    [6, 12], [5, 11, 17], [6, 12, 18], [5, 11, 17, 23], [5, 11, 19, 24],
    [5, 11, 17, 23, 28], [5, 10, 16, 22, 28], [5, 10, 16, 22, 30],
    [6, 12, 20, 28, 36], [8, 16, 24, 32, 39, 46],
  ];

  const OMENS = [
    { id: "bloodmoon", name: "Blood Moon", desc: "Foes move 15% faster and drop 40% more ash." },
    { id: "silent", name: "Silent Night", desc: "Husks replace wraiths. Brutes gain 25% health." },
    { id: "emberstorm", name: "Ember Storm", desc: "Embers strike marked ground. They burn everyone." },
    { id: "thinveil", name: "The Thin Veil", desc: "Twice as many elites. Each drops triple ash." },
    { id: "packrats", name: "Pack Rats", desc: "An extra choice in tomorrow’s first pack." },
    { id: "stillair", name: "Still Air", desc: "No curse hangs over the cathedral." },
  ];
  const DIFFS = {
    vigil:   { name: "Vigil", hp: 1, extraHP:.18, thief:1.26, dmg: 1, speed: 1, extraSpeed:.065, luck: 0, dawnHeal: 10,
      shots: { hex: 248, echo: 165, chorus: 205, abbot: 152, vesper: 174, reflectRadius: 48 } },
    torment: { name: "Torment", hp: 1.25, extraHP:.4, thief:1.99, dmg: 1.21, speed: 1.07, extraSpeed:.14, luck: 4, dawnHeal: 5, vengeance: true,
      shots: { hex: 274, echo: 209, chorus: 226, abbot: 190, vesper: 221, reflectRadius: 36 } },
  };
  const SYNERGIES = [
    { id: "thermal", name: "Thermal Shock", needs: ["pyre", "frost"], desc: "Chilled foes in fire take an extra burst of damage." },
    { id: "kindled", name: "Kindled Bolts", needs: ["hellfire", "pyre"], desc: "Crossbow hits set foes alight." },
    { id: "resonance", name: "Resonance", needs: ["bell", "cadence"], desc: "Grave Bell tolls 30% faster." },
    { id: "stormtwin", name: "Storm Twins", needs: ["storm", "twin"], desc: "Lightning jumps to one more foe per side bolt." },
    { id: "thorns-ward", name: "Widow’s Thorns", needs: ["thorns", "ward"], desc: "Blocking a hit releases a double burst of thorns." },
    { id: "font-chalice", name: "Sanguine Font", needs: ["font", "chalice"], desc: "The Font collects nearby ash and heals you with it." },
    { id: "hunt", name: "The Hunt", needs: ["gallows", "axe"], desc: "Your bolts gain 30% critical chance against marked prey." },
    { id: "splinter", name: "Splinter Volley", needs: ["spire", "pierce"], desc: "Bone Spire pierces two more enemies." },
    { id: "winter", name: "Winter’s Bite", needs: ["chill", "boots"], desc: "Dash chills foes and deals double damage to chilled targets." },
  ];
  const REWARDS = {
    braziers: { name: "Stoke the Braziers", text: "Double brazier damage and the golden flame’s blast tonight." },
    doors:    { name: "Bar the Doors", text: "The dead move 15% slower tonight." },
    blood:    { name: "Blood the Circle", text: "Towers in the ring deal 45% extra damage tonight." },
    crypts:   { name: "Open the Crypts", text: "Take an extra free pack." },
    hoard:    { name: "Gather the Ash", text: "Gain 28 ash now." },
    silence:  { name: "Refuse the Omen", text: "Banish tonight’s omen, including any benefits." },
    bell:     { name: "Blessed Steel", text: "Deal 25% more crossbow and dash damage tonight." },
    pray:     { name: "Pray at the Font", text: "Restore up to 36 health now." },
    stones:   { name: "Raise the Ramparts", text: "Repair every barricade and raise two more for free tonight." },
  };
  for (const [id, r] of Object.entries(REWARDS)) r.id = id;

  function rng(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = t + Math.imul(t ^ (t >>> 7), 61 | t) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(items, rand) {
    const a = items.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const api = { RARITIES, KIND_WEIGHTS, CARDS, CARD, TOWERS, TRAITS, PLAYER_BASE, ENEMIES, TROOPS, NIGHTS, waveSpec,
    PACK, WORLD, BEAT, KNELL, REACH, OMENS, DIFFS, SYNERGIES, REWARDS, TILE, COLS, ROWS, TERRAIN, rng, shuffle };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GRIM = api;
})(globalThis);
