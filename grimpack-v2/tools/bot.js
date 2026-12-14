// Baseline players for simulation and browser tests. The optional
// practice knight also uses the movement and placement helpers.
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build(require("../balance.js"), require("../cards.js"));
  else root.TestPlayer = build(root.GRIM, root.GrimCards);
})(globalThis, function (G, Cards) {
  "use strict";
  const profiles = ["stand", "orbit", "kite", "packs", "roam", "knight", "ranger", "towers", "casual", "apprentice", "fortify",
    "pilgrim", "ringer", "sentinel", "counter", "patient", "duelist", "beadle"];
  const spots = [[480,260],[555,320],[405,320],[405,248],[555,248],[480,420],[405,388],[555,388]];
  // Some plans bring a buttress right up to the ring. When the usual
  // eight positions fill, take the next legal place nearest the centre.
  const fallback = [];
  for (let y=40; y<640; y+=20) for (let x=40; x<960; x+=20) fallback.push([x,y]);
  const radius = ([x,y]) => Math.hypot(x-480,y-320);
  spots.push(...fallback.sort((a,b)=>radius(a)-radius(b)));
  const rank = { bell: 10, pyre: 9, spire: 8, gallows: 10, frost: 8, font: 7, hellfire: 8, twin: 8,
    cadence: 6, pierce: 5, axe: 5, chill: 4, storm: 5, boots: 4, chalice: 7, magnet: 4, ward: 7, thorns: 5,
    brand: 4, vial: 2, draught: 4, candle: 6, seal: 4 };
  const best = (list, score) => list.reduce((a, b) => score(a) >= score(b) ? a : b);

  // Return one legal game command. A browser driver can perform the same
  // command with a click, key or tap, then ask for the next decision.
  function decide(s, profile) {
    const p = s.player, ranger = profile === "ranger", focusKnight = profile === "knight" || ranger, focusTowers = profile === "towers";
    const casual = profile === "casual" || profile === "apprentice" || profile === "pilgrim";
    if (s.choices.length) {
      const values = { crypts: 10, hoard: 8, stones: profile === "fortify" ? 9 : 2, blood: s.towers.length > 2 ? 7 : 4,
        doors: 5, braziers: 4, pray: p.hp < p.maxHp - 30 ? 12 : 0, bell: 6, silence: 1 };
      return ["takeReward", casual ? s.choices[0] : best(s.choices, k => values[k])];
    }
    if (s.pack) {
      const value = card => {
        if (casual) return card.rarityIdx;
        const id = card.id, kind = G.CARD[id].kind;
        const mult = G.RARITIES[card.rarityIdx].mult;
        let score = rank[id] * (1 + 0.62 * (mult - 1));
        if (kind === "tower" && Cards.item(s, id)) score *= 0.55;
        if (kind === "tower" && !Cards.item(s, id) && s.towers.length >= 4) score *= 0.73;
        if (s.owned[id] && kind !== "weapon") score *= 0.78;
        if (focusKnight && kind === "weapon") score *= ranger ? 1.5 : 2;
        if (focusKnight && kind === "tower") score *= ranger ? 0.72 : 0.6;
        if (ranger && ["ward","chalice","candle"].includes(id) && !s.owned[id]) score *= 1.7;
        if (focusTowers && kind === "tower") score *= 1.8;
        if (id === "vial" && p.hp < 38) score += 10;
        if (id === "draught" && s.wave === 9) score += 6;
        if (Cards.synergyHints(s, id).some(syn => syn.needs.every(n => n === id || s.owned[n]))) score += 2;
        return score;
      };
      return ["takeCard", s.pack.indexOf(best(s.pack, value))];
    }
    if (s.hand.length) {
      const t = s.hand[0];
      const options = s.road ? spots.map(([x,y]) => [x+s.map.circle.x-480, y+s.map.circle.y-320]) : spots;
      const point = options.find(([x,y]) => !s.towerError(t, x, y));
      if (!point) throw new Error("No legal spot in seed " + s.seed);
      return ["place", t, ...point];
    }
    if (profile === "fortify") {
      for (const [c, r] of [[11, 4], [10, 11], [8, 8], [15, 7], [13, 11], [13, 4]]) {
        if (!s.freeBarriers && s.ashes < 35) break;
        if (!s.barrierError(c, r)) return ["raise", c, r];
      }
    }
    if (s.freePacks) return ["openPack"];
    const towers = s.towers.filter(t => t.level < G.PACK.towerLevelCap);
    if (!casual && profile !== "packs" && !focusKnight && towers.length) {
      const t = best(towers, t => rank[t.type] / G.PACK.upgradeCosts[t.level - 1]);
      const price = G.PACK.upgradeCosts[t.level - 1];
      if ((focusTowers || price <= s.packCost * 0.7) && s.ashes >= price) return ["upgrade", t];
    }
    return s.ashes >= s.packCost ? ["openPack"] : ["begin"];
  }

  function build(s, profile) {
    for (let i = 0; i < 70; i++) {
      const [command, ...args] = decide(s, profile);
      if (!s[command](...args)) throw new Error("Illegal " + command + " in seed " + s.seed + " after night " + s.wave);
      if (command === "begin") return;
    }
    throw new Error("Unbounded shopping loop in seed " + s.seed);
  }

  function steer(s, profile, ignoreFire=false) {
    if (profile === "stand") return {};
    if (profile === "beadle") return { knell: s.enemies.length >= 3 && s.knell.charge === G.KNELL.cost };
    const p = s.player, t = s.waveTime;
    const simple = profile === "orbit" || profile === "casual";
    const center = s.map?.circle || G.WORLD.circle;
    let mx = center.x + Math.cos(t * 1.26) * 98 - p.x, my = center.y - 8 + Math.sin(t * 1.26) * 98 - p.y;
    let gap = Infinity, danger = false;
    if (!simple) {
      const watch=!ignoreFire && s.forecast?.watch;
      const defend=watch && (s.thief || s.pending.some(a=>a.type==="thief"));
      if (defend || (profile === "roam" && s.beacon) || Math.hypot(p.x - center.x, p.y - center.y) > 229) {
        const dest = defend ? watch : profile === "roam" && s.beacon || center;
        const point = s.map.route(p, dest)[0] || dest;
        mx = point.x - p.x; my = point.y - p.y;
        const scale = Math.min(6,240 / (Math.hypot(mx, my) || 1));
        mx *= scale; my *= scale;
        if (s.beacon && Math.hypot(p.x - dest.x, p.y - dest.y) < 160 && dest!==center) danger = true;
      }
      for (const e of s.enemies) {
        if (e.hiddenNow) continue;
        const x = p.x - e.x, y = p.y - e.y, d = Math.max(1, Math.hypot(x, y)), edge = d - e.r;
        gap = Math.min(gap, edge);
        if (edge < 100) {
          const scale = (100 - edge) * 1.25 / d;
          mx += x * scale; my += y * scale;
        }
      }
      for (const b of s.blasts) {
        const x = p.x - b.x, y = p.y - b.y;
        if (Math.hypot(x, y) < b.r + 28) {
          mx += x * 3; my += y * 3;
          if (b.t < 0.3) danger = true;
        }
      }
    }
    let knell = false;
    if (["ringer","pilgrim","sentinel","counter","patient","duelist"].includes(profile)) {
      const ready = s.knell.charge === G.KNELL.cost && !s.knell.left;
      const nearby = s.enemies.filter(e => Math.hypot(e.x - p.x, e.y - p.y) < 152).length;
      const exposed = s.ebolts.some(b => Math.hypot(b.x - p.x, b.y - p.y) < 88);
      const threatened = s.hands.some(h => {
        const rx = p.x - h.x, ry = p.y - h.y;
        const dist = Math.min(h.length, Math.max(0, rx * h.dx + ry * h.dy));
        return h.tick - s.tick <= G.BEAT && Math.hypot(rx - dist * h.dx, ry - dist * h.dy) < h.width + 20;
      });
      if (["counter","patient","duelist"].includes(profile)) danger ||= threatened || exposed;
      if (profile === "pilgrim") knell = ready && (s.enemies.length >= 4 || !!s.boss);
      else if (profile === "ringer") knell = ready && !!s.enemies.length;
      else knell = profile !== "duelist" && ready && (nearby >= 3 || ((exposed || threatened || gap < 65) && p.dashCd > 0.1)
        || (s.boss && (nearby || s.boss.enraged)) || (s.tail && s.enemies.length > 1));
    }
    const a = Math.round(Math.atan2(my, mx) / (Math.PI / 4)) * Math.PI / 4;
    return { x: Math.round(Math.cos(a)), y: Math.round(Math.sin(a)), dash: !knell && (gap < 38 || danger), knell };
  }

  const interval = style => ["casual","apprentice","pilgrim","patient"].includes(style) ? 17 : 10;
  return { build, decide, steer, interval, profiles };
});
