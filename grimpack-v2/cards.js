/* The draft, its previews and its actual effects use the same calculations. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build(require("./balance.js"));
  else root.GrimCards = build(root.GRIM);
})(globalThis, function (G) {
  "use strict";
  const { CARD, CARDS, TOWERS, RARITIES, PACK, WORLD } = G;
  const pct = v => Math.round(v * 100) + "%";
  const number = v => +v.toFixed(2);
  const cap = (v, limit) => Math.min(limit, number(v));
  const item = (s, id) => s.towers.find(t => t.type === id) || s.hand.find(t => t.type === id);
  const inside = (s, p) => {
    const c = s.map?.circle || WORLD.circle;
    return Math.hypot(p.x - c.x, p.y - c.y) < s.radius;
  };

  function towerStats(t) {
    const base = TOWERS[t.type], tier = RARITIES[t.rarityIdx].mult;
    const levels = t.level - 1;
    const power = 1 + (tier - 1) * 0.85 + levels * 0.32;
    const trait = t.level >= PACK.traitLevel;
    if (t.type === "font") return {
      range: base.range, heal: base.healPerSec * (1 + (power - 1) * 0.64),
      haste: base.haste + (power - 1) * 0.035,
    };
    return { ...base, dmg: base.dmg * power, burnDps: (base.burnDps || 0) * power, trait };
  }

  // The same contextual stats drive the range preview, inspector and combat.
  const high = (s,t) => !!s.map?.perch(t.x,t.y);
  const reach = (s,t) => TOWERS[t.type].range * (high(s,t) ? G.TERRAIN.perchRange : 1);
  function towerLive(s, t) {
    const stats = towerStats(t);
    const blessed = inside(s, t);
    const boost = blessed ? (s.reward === "blood" && t.type !== "font" ? WORLD.blood : WORLD.consecration) : 1;
    stats.high = high(s,t);
    if (stats.high) stats.range *= G.TERRAIN.perchRange;
    const echo=s.map?.field?.kind==="echo" && s.map.field.contains(t);
    if (echo) stats.echo=true;
    if (t.type === "font") { stats.heal *= boost * (echo ? 1.25 : 1); return stats; }
    if (echo) stats.rate *= 1.25;
    const font = s.towers.find(f => f.type === "font" && Math.hypot(t.x - f.x, t.y - f.y) <= reach(s,f));
    if (font) stats.rate *= 1 + towerStats(font).haste;
    if (t.type === "bell" && s.active.has("resonance")) stats.rate *= 1.30;
    if (t.type === "spire" && s.active.has("splinter")) stats.pierce += 2;
    stats.dmg *= boost * (1 + s.player.wrath);
    stats.burnDps *= boost * (1 + s.player.wrath);
    return stats;
  }
  function towerLabel(t, stats = towerStats(t)) {
    if (t.type === "font") return number(stats.heal) + " HP/s · +" + pct(stats.haste) + " tower speed";
    const hit = Math.round(stats.dmg);
    if (t.type === "bell") return hit + " area damage · " + pct(stats.slow) + " slow";
    if (t.type === "pyre") return hit + " blast · " + number(stats.burnDps) + " burn/s";
    if (t.type === "frost") return hit + " damage · " + pct(stats.slow) + " area slow";
    if (t.type === "gallows") return hit + " damage · +" + pct(stats.markAmp * (stats.trait ? 2 : 1)) + " on marks";
    return hit + " damage · " + (stats.pierce + 1) + " targets";
  }
  function towerReach(stats) {
    return (stats.rate ? "Every " + number(1 / stats.rate) + "s · " : "") + number(stats.range) + " range";
  }
  function knightLive(s) {
    const p = s.player, blessed = inside(s, p);
    const buff = (1 + p.wrath) * (s.reward === "bell" ? 1.25 : 1);
    return {
      dmg: p.dmg * (1 + p.brand * (1 - p.hp / p.maxHp)) * buff * (blessed ? WORLD.knightDamage : 1),
      rate: p.rate * (blessed ? WORLD.knightRate : 1),
      dash: (12 + 0.95 * p.dmg + (s.phase === "build" || s.phase === "pack" ? s.wave : s.wave - 1) * 4) * buff,
    };
  }
  function synergyHints(s, id) {
    return G.SYNERGIES.filter(syn => syn.needs.includes(id) && !s.active.has(syn.id));
  }
  function refreshSynergies(s) {
    s.active = new Set(G.SYNERGIES.filter(syn => syn.needs.every(id =>
      CARD[id].kind === "tower" ? s.towers.some(t => t.type === id) : s.owned[id])).map(syn => syn.id));
  }

  // Describe and apply a single transaction. Stat deltas are derived before
  // mutation, so a duplicate can never silently downgrade previous gear.
  function effect(s, pull) {
    const { id, rarityIdx: ri } = pull, m = RARITIES[ri].mult, p = s.player;
    if (TOWERS[id]) {
      const t = item(s, id);
      const next = { type: id, level: t ? t.level + 1 : 1, rarityIdx: t ? Math.max(ri, t.rarityIdx) : ri };
      return { tower: next, text: (t ? "Level " + next.level + " · " : "") + towerLabel(next) };
    }
    const change = (text, stats) => ({ text, stats });
    switch (id) {
      case "hellfire": {
        const n = Math.round(5 * m);
        return change("+" + n + " bolt damage", { dmg: p.dmg + n });
      }
      case "cadence": {
        const n = number(0.40 * m);
        return change("+" + n + " volleys/s", { rate: number(p.rate + n) });
      }
      case "twin": {
        const power = cap(Math.max(p.sidePower, 0.44 + 0.05 * ri) + (p.proj > 1 ? 0.04 : 0), 0.85);
        return change("+1 side bolt · " + pct(power) + " damage each", { proj: p.proj + 1, sidePower: power });
      }
      case "pierce": {
        const n = Math.min(5 - p.pierce, ri >= 2 ? 2 : 1);
        return change("Pierce +" + n + " · +" + (ri + 1) + " bolt damage", { pierce: p.pierce + n, dmg: p.dmg + ri + 1 });
      }
      case "axe": {
        const chance = cap(p.critC + 0.12 * m, 0.8), bonus = number(0.22 * m);
        return change("+" + pct(chance - p.critC) + " crit · +" + pct(bonus) + " crit damage", { critC: chance, critM: number(p.critM + bonus) });
      }
      case "chill": {
        const slow = cap(p.chillSlow + (p.chillSlow ? 0.10 : 0.23) * m, 0.55);
        const duration = number(Math.max(p.chillSecs + 0.5, 1.5 + ri * 0.2));
        return change("Chill to " + pct(slow) + " slow for " + duration + "s", { chillSlow: slow, chillSecs: duration });
      }
      case "storm": {
        const n = Math.max(2, Math.min(p.stormEvery ? p.stormEvery - 1 : 5, 5 - Math.floor((ri + 1) / 2)));
        const power = number(p.stormPower + (p.stormPower ? 0.14 : 0.70) * m);
        return change("Chain for " + pct(power) + " every " + n + " hits", { stormEvery: n, stormPower: power });
      }
      case "boots": {
        const speed = Math.round(18 * m), delay = cap(0.30 * m, p.dashDelay - 1.2);
        return change("+" + speed + " speed · −" + delay + "s dash cooldown", { speed: p.speed + speed, dashDelay: number(p.dashDelay - delay) });
      }
      case "chalice": {
        const hp = Math.round(15 * m), regen = number(0.22 * m);
        return change("+" + hp + " max HP · +" + regen + " HP/s", { hp: p.hp + hp, maxHp: p.maxHp + hp, regen: number(p.regen + regen) });
      }
      case "magnet": {
        const radius = Math.round(57 * m);
        return { ...change("+" + radius + " pickup reach · +" + (10 + 2 * ri) + " ash", { collectR: p.collectR + radius }), ash: 10 + 2 * ri };
      }
      case "ward": {
        const delay = Math.max(10, Math.min(p.shieldMax ? p.shieldMax - 3 : 24, 24 - 3 * ri));
        return change("Block 1 hit every " + delay + "s · ready now", { shieldMax: delay, shieldCd: 0 });
      }
      case "thorns": {
        const dmg = Math.round(23 * m);
        return change("+" + dmg + " damage in a 105 radius", { thorns: p.thorns + dmg });
      }
      case "brand": {
        const gain = number(0.85 * m);
        return change("Up to +" + pct(gain) + " bolt damage at low HP", { brand: number(p.brand + gain) });
      }
      case "vial": {
        const heal = Math.min(p.maxHp - p.hp, Math.round(p.maxHp * (0.35 + 0.08 * ri)));
        return change("Heal " + Math.round(heal) + " HP now", { hp: p.hp + heal });
      }
      case "draught": {
        const wrath = number(0.32 * m);
        return change("+" + pct(wrath) + " damage tonight", { wrath });
      }
      case "candle": {
        const revive = 0.42 + 0.07 * ri;
        return change("Revive at " + pct(revive) + " HP", { revive });
      }
      case "seal": return { text: "Next pack · +1 option, +" + (16 + 5 * ri) + " luck", luck: 16 + 5 * ri };
      default: throw new Error("Unknown card " + id);
    }
  }
  function apply(s, pull) {
    const fx = effect(s, pull);
    if (fx.tower) {
      const existing = item(s, pull.id);
      if (existing) Object.assign(existing, fx.tower);
      else s.hand.push(fx.tower);
    }
    if (fx.stats) Object.assign(s.player, fx.stats);
    if (fx.ash) s.ashes += fx.ash;
    if (fx.luck) { s.bonusCards++; s.bonusLuck = fx.luck; }
    s.owned[pull.id] = (s.owned[pull.id] || 0) + 1;
    s.collection.push(pull);
    refreshSynergies(s);
    return fx;
  }

  function eligible(s, id) {
    const p = s.player;
    if (TOWERS[id]) {
      const t = item(s, id);
      return t ? t.level < PACK.towerLevelCap : s.hand.length + s.towers.length < PACK.maxFieldTowers;
    }
    switch (id) {
      case "vial": return p.maxHp - p.hp >= 18;
      case "draught": return !p.wrath;
      case "candle": return !p.revive;
      case "seal": return s.wave < 9;
      case "ward": return p.shieldMax !== 10;
      case "twin": return p.proj < 4;
      case "pierce": return p.pierce < 5;
      case "axe": return p.critC < 0.8;
      case "chill": return p.chillSlow < 0.55;
      case "boots": return (s.owned.boots || 0) < 2;
      case "storm": case "chalice": case "thorns": return (s.owned[id] || 0) < 3;
      case "brand": case "magnet": return (s.owned[id] || 0) < 2;
      default: return true;
    }
  }
  function weights(luck) {
    // Luck transfers common weight to the four higher tiers.
    return RARITIES.map((r,i) => r.weight + (i ? luck / 4 : -luck));
  }
  function rarity(rand, chances) {
    let roll = rand() * 100;
    for (let i = 0; i < chances.length; i++) {
      roll -= chances[i];
      if (roll < 0) return i;
    }
    return RARITIES.length - 1;
  }

  // The engine increments both counters before it calls draft. A preview
  // is one step earlier, before payment. The same rules drive both and
  // making a plan cannot inspect the dealer's random state.
  function plan(s, ahead = false) {
    const first = s.packsOpened + Number(ahead) === 1;
    const foil = s.packsThisBuild + Number(ahead) >= 3;
    const promise = s.road?.draft;
    const giftAt = promise === "weapon" ? 0 : 1;
    const dry = s.dryPacks >= 2;
    const chances = weights(Math.min(45, s.diff.luck + s.bonusLuck));
    const pool = CARDS.filter(c => eligible(s, c.id));
    const count = Math.min(pool.length, PACK.cardsPerPack + s.bonusCards);
    function grade(i, ri) {
      if (promise && i === giftAt) ri = Math.max(1,ri);
      if (dry && i === 0) ri = Math.max(2,ri);
      return Math.min(4, ri + Number(foil));
    }
    function draw(pulls) {
      const i = pulls.length;
      const remaining = pool.filter(c => !pulls.some(p => p.id === c.id));
      let candidates = remaining.filter(c => {
        if (first) return c.kind === "tower" && c.id !== "font";
        if (promise && i === giftAt) return c.kind === promise;
        if (promise && i === 0) return c.kind === "weapon";
        if (i === 0) return c.kind === "weapon" || (c.kind === "tower" && c.id !== "font");
        if (i === 1) return c.kind !== CARD[pulls[0].id].kind;
        return true;
      });
      // When a collection is capped out, only weapons may remain.
      if (!candidates.length) candidates = remaining;
      const kinds = [...new Set(candidates.map(c => c.kind))];
      const total = kinds.reduce((sum, k) => sum + G.KIND_WEIGHTS[k], 0);
      return { kinds, total, candidates };
    }
    return { first, count, foil, promise, chances, draw, grade };
  }
  function draft(s, rand) {
    const { first, count, foil, promise, chances, draw, grade } = plan(s);
    s.bonusCards = s.bonusLuck = 0;
    if (promise) s.road.draft = null;
    const pulls = [];
    for (let i = 0; i < count; i++) {
      const { kinds, total, candidates } = draw(pulls);
      let pick = rand() * total;
      const kind = kinds.find(k => (pick -= G.KIND_WEIGHTS[k]) < 0) || kinds[0];
      const options = candidates.filter(c => c.kind === kind);
      const card = options[Math.floor(rand() * options.length)];
      const ri = first ? 0 : rarity(rand, chances);
      pulls.push({ id: card.id, rarityIdx: grade(i,ri), foil });
    }
    s.dryPacks = pulls.some(p => p.rarityIdx >= 2) ? 0 : s.dryPacks + 1;
    return G.shuffle(pulls, rand);
  }

  // Offer the comparison only when an upgrade and a sealed pack are
  // both affordable but either one would rule out the other.
  function insteadOfPack(s) {
    if (!s.road || s.phase !== "build" || s.choices.length || s.hand.length ||
        s.freePacks || s.ashes < s.packCost) return null;
    const price = t => PACK.upgradeCosts[t.level - 1];
    const options = s.towers.filter(t => price(t) <= s.ashes);
    return !options.length || options.some(t => price(t) + s.packCost <= s.ashes) ? null : options;
  }

  return { insteadOfPack, item, inside, high, reach, towerStats, towerLive, towerLabel, towerReach, knightLive, synergyHints, refreshSynergies, effect, apply, eligible, plan, draft };
});
