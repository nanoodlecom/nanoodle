/* One draw per pack. The engine owns the draft, price and choice. The
   opening only ever moves the wrapper and the buttons for that draft. */
window.GrimPack = function (settings, play, onTake) {
  "use strict";
  const G = window.GRIM, Cards = window.GrimCards;
  const $ = id => document.getElementById(id);
  const modal = $("pack-modal"), wrapper = $("pack-closed"), tray = $("pack-cards");
  const svg = $("pack-svg"), title = modal.querySelector(".pack-title"), skip = $("quick-reveal");
  const aura = $("pack-aura"), hint = wrapper.querySelector(".pack-breathe-label");
  const caption = modal.querySelector(".pack-caption");
  const clamp = n => Math.max(0, Math.min(1, n));
  const smooth = n => { const t = clamp(n); return t * t * (3 - 2 * t); };
  const out = n => 1 - (1 - clamp(n)) ** 3;
  let run, ready, chosen, rip, deal, frame, last;

  // The same art on both sides of the tear, even before the large webp arrives.
  const seal = $("btn-pack").querySelector("img");
  const wrapperArt = window.RoadSketches?.["assets/spr/spr-pack.webp"];
  if (wrapperArt && !(seal.complete && seal.naturalWidth)) {
    const wrap = src => svg.querySelectorAll("image:not(#foil-strip)").forEach(image => image.setAttribute("href", src));
    wrap(wrapperArt.url);
    seal.style.setProperty("--ink", 'url("' + wrapperArt.url + '")');
    seal.classList.add("unpainted");
    seal.addEventListener("load", () => {
      seal.classList.remove("unpainted");
      wrap(seal.src);
    }, { once:true });
  }

  // A single transparent layer follows the tear, even while the wrapper
  // drops behind the sparks. Keep its resolution bounded on dense screens.
  const canvas = $("pack-fx"), ctx = canvas.getContext("2d");
  const sparks = [], lights = [], glows = new Map();
  const sound = (name, details) => { if (settings.packSounds) play(name, details); };
  let spark;
  function light(x, y, radius, color, alpha) {
    if (alpha <= 0) return;
    if (!glows.has(color)) {
      const texture = document.createElement("canvas");
      texture.width = texture.height = 96;
      const g = texture.getContext("2d"), fill = g.createRadialGradient(48, 48, 0, 48, 48, 48);
      fill.addColorStop(0, color);
      fill.addColorStop(.3, color + "78");
      fill.addColorStop(1, color + "00");
      g.fillStyle = fill;
      g.fillRect(0, 0, 96, 96);
      glows.set(color, texture);
    }
    ctx.globalAlpha = alpha;
    ctx.drawImage(glows.get(color), x - radius, y - radius, radius * 2, radius * 2);
  }
  function burst(x, y, radius, count, color, foil = false) {
    const power = settings.subdued ? .4 : 1;
    lights.push({ x, y, radius, color, age: 0 });
    for (let i = 0; i < count * power; i++) {
      const a = Math.random() * Math.PI * 2, speed = radius * (1.2 + Math.random() * 3.7);
      sparks.push({ x, y, vx: Math.cos(a) * speed, vy: (Math.sin(a) - .38) * speed,
        chip: foil && i % 4 === 0, angle: a, age: 0, life: .32 + Math.random() * .66,
        color: i % 3 ? color : "#fff0ad", size: .7 + Math.random() * 1.75 });
    }
  }
  function paint(dt) {
    if (canvas.hidden) {
      const res = Math.min(devicePixelRatio, 1.5, 1120 / Math.max(innerWidth, innerHeight));
      canvas.width = Math.round(innerWidth * res);
      canvas.height = Math.round(innerHeight * res);
      canvas.hidden = false;
      ctx.setTransform(res, 0, 0, res, 0, 0);
    }
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.globalCompositeOperation = "lighter";
    for (let i = lights.length - 1; i >= 0; i--) {
      const l = lights[i], progress = l.age / .5;
      if (progress >= 1) { lights.splice(i, 1); continue; }
      const r = l.radius * (.52 + .7 * out(progress));
      const fade = (settings.subdued ? .18 : .62) * (1 - progress) ** 2;
      light(l.x, l.y, r, l.color, fade);
      if (l.radius > 90) {
        light(l.x, l.y, r * .48, "#ffe696", fade);
        ctx.beginPath(); ctx.arc(l.x, l.y, l.radius * out(progress), 0, 2 * Math.PI);
        ctx.lineWidth = 1.4; ctx.strokeStyle = l.color; ctx.globalAlpha = fade * .64; ctx.stroke();
      }
      l.age += dt;
    }
    const drag = Math.exp(-3.8 * dt);
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i], f = s.age / s.life;
      if (f >= 1) { sparks.splice(i, 1); continue; }
      s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt;
      s.vx *= drag; s.vy = s.vy * drag + (s.chip ? 750 : 220) * dt;
      ctx.globalAlpha = 1 - f * f;
      if (s.chip) {
        const turn = Math.sin(s.angle + 17 * s.age);
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.angle + 11 * s.age); ctx.scale(1, turn);
        ctx.fillStyle = turn < 0 ? "#b07548" : "#fff1cd";
        ctx.fillRect(-s.size * 2, -s.size, s.size * 4, s.size * 2);
        ctx.restore();
      } else {
        ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * .023, s.y - s.vy * .023);
        ctx.lineWidth = s.size * (1 - f * .76); ctx.strokeStyle = s.color; ctx.stroke();
        light(s.x, s.y, s.size * 4.1, s.color, .36 * (1 - f));
      }
    }
    ctx.globalAlpha = 1;
    if (!sparks.length && !lights.length) canvas.hidden = true;
  }

  // Travel from the burning corner to the left edge. Each tooth holds
  // momentarily before giving way. The exposed foil follows the two lips.
  const seam = [[77,207],[99,202],[126,184],[153,192],[181,173],[215,181],
    [249,156],[276,164],[307,143],[333,150],[364,136]];
  const teeth = seam.length - 1;
  const line = points => points.map(([x,y]) => x + "," + y).join(" ");
  function peel(progress) {
    const amount = progress * teeth;
    const tooth = Math.min(teeth - 1, Math.floor(amount)), k = amount - tooth;
    const tension = Math.sin(Math.PI * k);
    const step = smooth((k - .17) / .83), front = teeth - tooth - step;
    const edge = seam.map(([x,y], j) => {
      const bend = smooth((j - front) * .6);
      return [x - bend * 8, y - bend * (22 + j * 4.3) - 14 * tension * Math.max(0, 1 - Math.abs(j - front))];
    });
    const top = line(edge), base = line(seam);
    $("clip-top-path").setAttribute("d", "M" + top + " L460,-10 H-10Z");
    $("clip-body-path").setAttribute("d", "M" + base + " L460,620 H-10Z");
    const gap = "M" + top + " " + line(seam.slice().reverse()) + "Z";
    $("clip-gap-path").setAttribute("d", gap);
    $("gap-fill").setAttribute("d", gap);
    $("foil-crease").setAttribute("d", "M" + line(edge.map(([x,y], j) => [x, y * .25 + seam[j][1] * .75])));
    const [ax,ay] = seam[teeth - tooth], [bx,by] = seam[teeth - tooth - 1];
    const x = ax + (bx - ax) * step;
    const y = ay + (by - ay) * step;
    const torn = Math.floor(front) + 1;
    $("flap-edge").setAttribute("points", line([[x,y], ...edge.slice(torn)]));
    $("body-edge").setAttribute("points", line([[x,y], ...seam.slice(torn)]));
    for (const id of ["front-glow","front-core"]) {
      $(id).setAttribute("cx", x); $(id).setAttribute("cy", y);
    }
    $("front-glow").setAttribute("opacity", .52 + tension * .48);
    svg.style.transform = "rotate(" + (-progress * 5 + tension * .75) + "deg) scale(" + (1 - .043 * progress) + ")";
    if (amount >= rip.next) {
      rip.next = Math.floor(amount) + 1;
      const r = svg.getBoundingClientRect();
      burst(r.x + r.width * x / 443, r.y + r.height * y / 598, r.width * .17, 7, spark, true);
      sound("crinkle", { x: x * 2.1 });
      if (tooth === 3 || tooth === 7) sound("rip", { x: x * 2.1 });
    }
  }
  function schedule() {
    if (!frame) { last = performance.now(); frame = requestAnimationFrame(advance); }
  }
  function advance(now) {
    // Dragging stays tied to the pointer. Only timed movement changes speed.
    const ms = Math.max(0, Math.min(84, (now - last) * (rip?.drag ? 1 : settings.pace)));
    last = now;
    if (!modal.open) { frame = 0; return; }
    if (deal) spread(ms);
    else if (rip) {
      if (rip.rest > 0) {
        rip.rest -= ms;
        if (rip.rest <= 0) finishPull();
      }
      if (rip.auto) {
        rip.elapsed += ms;
        const k = clamp(rip.elapsed / rip.duration);
        rip.target = rip.start + (1 - rip.start) * (.25 * k + .75 * smooth(k));
      }
      if (rip.progress < rip.target) {
        // Even a single-frame swipe has to pull the foil across the seal.
        rip.progress = Math.min(rip.target, rip.progress + ms / 390);
        peel(rip.progress);
        hint.style.opacity = 1 - smooth((rip.progress - .42) / .4);
        title.style.opacity = 1 - smooth((rip.progress - .68) / .32);
        if (rip.progress === 1) breakSeal();
      }
    }
    if (sparks.length || lights.length) paint(ms / 1000);
    const moving = deal || rip?.auto || rip?.rest > 0 || (rip && rip.progress < rip.target);
    frame = moving || sparks.length || lights.length ? requestAnimationFrame(advance) : 0;
  }
  function finishPull() {
    if (!rip || rip.auto) return;
    modal.dataset.state = "tearing";
    rip.auto = true; rip.rest = 0; rip.drag = null; rip.elapsed = 0; rip.start = rip.target;
    rip.duration = Math.max(150, (1 - rip.start) * 740);
    sound("crinkle");
    schedule();
  }
  wrapper.onpointerdown = ev => {
    if (!rip || rip.auto || rip.drag || ev.button !== 0) return;
    wrapper.setPointerCapture(ev.pointerId);
    modal.removeAttribute("data-auto");
    rip.rest = 0;
    rip.drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, start: rip.target, moved: 0 };
    ev.preventDefault();
  };
  wrapper.onpointermove = ev => {
    if (rip?.drag?.id !== ev.pointerId) return;
    const d = rip.drag;
    d.moved = Math.max(d.moved, Math.hypot(ev.clientX - d.x, ev.clientY - d.y));
    if (d.moved < 8) return;
    modal.dataset.state = "tearing";
    rip.target = Math.min(1, d.start + d.moved / Math.min(220, svg.clientWidth * .68));
    schedule();
  };
  wrapper.onpointerup = wrapper.onlostpointercapture = wrapper.onpointercancel = ev => {
    if (rip?.drag?.id !== ev.pointerId) return;
    const tap = ev.type === "pointerup" && rip.drag.moved < 8;
    rip.drag = null;
    if (tap || rip.target >= .42) finishPull();
    // Leave time to regrip a short pull, then carry it through. A tap
    // with some finger drift should never strand a half-open wrapper.
    else if (rip.target > 0 || settings.autoOpen) { rip.rest = 480; schedule(); }
  };
  wrapper.onclick = ev => { if (ev.detail === 0) finishPull(); };

  // An engraved mark identifies a card while the painted face is loading
  // or if the connection fails. The full effect is always readable.
  const marks = {
    spire: "tower", bell: "bell", pyre: "flame", frost: "moon", gallows: "skull", font: "heart",
    hellfire: "flame", twin: "cards", cadence: "bell", pierce: "arrow", axe: "skull", chill: "moon",
    storm: "dash", boots: "dash", chalice: "heart", magnet: "flame", ward: "wall", thorns: "tower",
    brand: "skull", vial: "heart", draught: "dash", candle: "flame", seal: "cards",
  };
  function card(pull, index) {
    const def = G.CARD[pull.id], rarity = G.RARITIES[pull.rarityIdx], fx = Cards.effect(run, pull);
    const el = document.createElement("button");
    const combo = Cards.synergyHints(run, def.id);
    const match = combo.find(syn => syn.needs.every(id => id === def.id || run.owned[id]));
    const other = combo[0]?.needs.find(id => id !== def.id);
    const bonus = match ? "✦ " + match.name : fx.tower?.level === G.PACK.traitLevel ? "Lv 4 · " + G.TRAITS[pull.id] :
      other ? "Pairs with " + G.CARD[other].name : run.owned[pull.id] ? "Already taken ×" + run.owned[pull.id] : "";
    const type = fx.tower?.level > 1 ? "upgrade" : def.kind;
    el.className = "gcard" + (pull.foil ? " foil" : ""); el.disabled = true;
    el.style.setProperty("--rarity", rarity.color);
    el.style.setProperty("--tilt", (index - (run.pack.length - 1) / 2) * 3.4 + "deg");
    el.innerHTML = '<span class="inner"><span class="face back"></span><span class="face front">' +
      '<span class="art"><svg aria-hidden="true" viewBox="0 0 100 100">' +
      '<path stroke="#94724c" stroke-width=".58" d="M50 2 98 50 50 98 2 50Z M50 6 94 50 50 94 6 50Z"/>' +
      '<use x="27" y="27" width="46" height="46" href="#i-' + (marks[def.id] || "cards") + '"/></svg>' +
      '<img fetchpriority="high" alt=""><kbd>' + (index+1) + '</kbd></span>' +
      '<span class="cbody"><span class="crar">' + rarity.name + ' · ' + type + '</span>' +
      '<span class="cname">' + def.name + '</span><span class="cstat">' + fx.text + '</span>' +
      (fx.tower ? '<span class="creach">' + Cards.towerReach(Cards.towerStats(fx.tower)) + '</span>' : '') +
      '<span class="cblurb">' + (match ? match.desc : def.blurb) + '</span>' +
      '<span class="pair' + (match ? ' matched' : '') + '">' + bonus + '</span></span><i class="shine" aria-hidden="true"></i></span></span>';
    const painting = el.querySelector("img");
    const sketch = window.RoadSketches?.[def.art];
    if (sketch) {
      painting.parentElement.dataset.tower = pull.id;
      painting.parentElement.style.setProperty("--portrait", 'url("' + sketch.url + '")');
    }
    painting.onload = () => painting.classList.add("painted");
    painting.src = def.art;
    el.onclick = () => select(index);
    return el;
  }
  const ask = $("pack-ask");
  const goals = $("pack-goals");
  let help = null;
  function explain(long) {
    if (!ready || chosen || ask.hidden || !modal.open) return;
    const reading = long ? help?.late : help?.now;
    const prompt = $("pack-prompt");
    ask.setAttribute("aria-pressed", String(!!reading));
    goals.hidden = !help?.late;
    $("pack-now").setAttribute("aria-pressed", String(!long));
    $("pack-end").setAttribute("aria-pressed", String(long));
    $("pack-ask-label").textContent = reading ? "Hide advice" : "Ask the Double";
    tray.toggleAttribute("data-long", !!long);
    for (const [i, card] of Array.from(tray.children).entries()) {
      const marked = reading?.index === i;
      card.classList.toggle("favored", marked);
      if (marked) card.setAttribute("aria-describedby", "pack-prompt");
      else card.removeAttribute("aria-describedby");
    }
    if (reading) {
      const name = G.CARD[run.pack[reading.index].id].name;
      let message = reading.gap < .003 ? "A close call tonight." : "To " + reading.reason + " tonight.";
      if (long) message = reading.gap < .006 ? "A close call for the long road." : "To " + reading.reason + ".";
      prompt.textContent = name + " · " + message;
      sound("flip");
    } else prompt.textContent = "Take one. The rest burn.";
  }
  function consult() {
    if (!ready || chosen || ask.hidden || !modal.open) return;
    help = help ? null : RoadEmbers.advice(run);
    explain(false);
  }
  $("pack-now").onclick = () => explain(false);
  $("pack-end").onclick = () => explain(true);
  ask.onclick = consult;
  function showHand() {
    $("pack-heading").textContent = run.packsOpened === 1 ? "Choose your first tower" : "Choose one card";
    $("pack-prompt").textContent = "Take one. The rest burn.";
    ask.hidden = !(run.road && settings.hints && RoadEmbers.ready);
    $("pack-book").hidden = !run.collection.length;
    tray.hidden = false;
    title.style.opacity = "";
  }
  function breakSeal() {
    const box = wrapper.getBoundingClientRect(), pack = svg.getBoundingClientRect();
    const x = pack.x + pack.width * .5, y = pack.y + pack.height * .31;
    rip = null;
    // Pin the wrapper in place while the real hand takes over the layout.
    // The cards rise out of its mouth, then fan to their actual buttons.
    Object.assign(wrapper.style, { left: box.x + "px", top: box.y + "px", width: box.width + "px" });
    modal.dataset.state = "dealing";
    skip.focus({ preventScroll: true });
    showHand();
    const n = run.pack.length, highest = Math.max(...run.pack.map(p => p.rarityIdx));
    const prize = highest >= 2 ? run.pack.findLastIndex(p => p.rarityIdx === highest) : -1;
    const hand = Array.from(tray.children, (el, i) => {
      const r = el.getBoundingClientRect();
      // Save the strongest reveal for last without reordering a seeded
      // hand, the keyboard shortcuts, or the Double's recommendation.
      const order = i === prize ? n - 1 : i - Number(prize >= 0 && i > prize);
      const tier = run.pack[i].rarityIdx;
      const pause = i === prize ? (tier - 1) * 75 : 0;
      const turn = 505 + order * (n > 3 ? 142 : 186) + pause;
      const flat = r.width > r.height;
      el.classList.toggle("sideways", flat);
      el.style.zIndex = n - i;
      return { el, inner: el.firstElementChild, i, order, tier, turn, flat,
        x: r.x + r.width / 2, y: r.y + r.height / 2, width: r.width, height: r.height,
        tilt: getComputedStyle(el).transform === "none" ? 0 : parseFloat(el.style.getPropertyValue("--tilt")),
        color: tier ? G.RARITIES[tier].color : "#ffc164" };
    });
    if (prize >= 0) {
      const c = hand[prize];
      Object.assign(aura.style, { left: c.x + "px", top: c.y + "px", color: c.color,
        width: Math.max(c.width, c.height) * 1.6 + "px" });
    }
    deal = { hand, x, y, prize, size: pack.width, elapsed: 0, end: Math.max(...hand.map(c => c.turn)) + 490 };
    sound("unsealPack");
    burst(x, y, pack.width * .78, 54, spark, true);
    spread(0);
  }
  function spread(ms) {
    const { hand, x, y, size } = deal;
    deal.elapsed += ms;
    const t = deal.elapsed;
    if (deal.prize >= 0) {
      const c = hand[deal.prize], rise = clamp((t - c.turn + 195) / 415);
      const release = clamp((t - c.turn - 220) / 270);
      aura.style.opacity = smooth(rise) * (1 - smooth(release)) * (.14 + c.tier * .1);
      aura.style.transform = "rotate(" + (rise * 30 + release * 10 - 40) + "deg) scale(" +
        (.62 + .38 * out(rise) + .19 * out(release)) + ")";
    }
    if (!wrapper.hidden) {
      const flap = clamp(t / 425), fall = clamp((t - 35) / 510);
      $("pack-flap").setAttribute("transform", "translate(" + (-485 * flap) + " " + (-420 * flap + 230 * flap ** 2) +
        ") rotate(" + (-118 * flap) + " 210 120)");
      $("pack-body").setAttribute("transform", "translate(" + (118 * fall) + " " + (735 * fall ** 2 - 58 * fall) +
        ") rotate(" + (31 * fall) + " 220 360)");
      $("pack-light").style.opacity = 1 - smooth(t / 155);
      wrapper.style.opacity = 1 - smooth((t - 195) / 350);
      if (fall >= 1) wrapper.hidden = true;
    }
    for (const c of hand) {
      const p = clamp((t - 45 - 34 * c.i) / 530);
      const travel = out((p - .17) / .83), lift = Math.sin(p * Math.PI);
      const start = Math.min(.8, size * .54 / c.width, size * .8 / c.height);
      const turn = clamp((t - c.turn) / 490);
      const push = Math.sin(turn * Math.PI);
      const scale = start + (1 - start) * out(p) + lift * (c.flat ? .025 : .06) +
        push * (c.flat ? .018 : .075 + .014 * c.tier);
      const dx = (x - c.x) * (1 - travel);
      const dy = (y - c.y) * (1 - travel) + size * (.24 * (1 - p) - lift * (c.flat ? .1 : .21)) - push * (c.flat ? 5 : 10);
      const angle = (7 + (c.i - hand.length / 2) * 4) * (1 - p) + c.tilt * p;
      c.el.style.opacity = smooth(p * 5);
      c.el.style.transform = "translate3d(" + dx + "px," + dy + "px,0) rotate(" + angle + "deg) scale(" + scale + ")";
      const spin = 180 * smooth(turn) + 11 * Math.sin(Math.PI * turn);
      c.inner.style.transform = c.flat ? "rotateX(" + -spin + "deg)" : "rotateY(" + spin + "deg)";
      if (c.tier >= 2 && !c.kindled && t >= c.turn - 195) {
        c.kindled = true;
        c.el.classList.add("kindled");
        burst(c.x, c.y, Math.min(c.width, c.height) * .8, 12, c.color);
      }
      if (turn > 0 && !c.turning) {
        c.turning = true;
        sound("turn", { x: 960 * c.x / innerWidth, order: c.order });
      }
      if (spin >= 90 && !c.shown) {
        c.shown = true;
        c.el.classList.add("flipped");
        sound("face", { x: 960 * c.x / innerWidth, order: c.order, rarity: c.tier, foil: run.pack[c.i].foil });
        const spread = Math.min(c.width, c.height);
        burst(c.x, c.y - 12, spread * (.36 + c.tier * .085), 12 + c.tier * 6, c.color);
      }
    }
    if (t >= deal.end) enable();
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    sparks.length = lights.length = 0;
    canvas.hidden = true;
    aura.removeAttribute("style");
  }
  function enable() {
    ready = true;
    rip = deal = null;
    wrapper.hidden = true;
    caption.inert = false;
    tray.removeAttribute("aria-busy");
    for (const el of tray.children) {
      el.style.opacity = el.style.transform = el.style.zIndex = el.firstElementChild.style.transform = "";
      el.disabled = false;
      el.classList.add("flipped");
    }
    modal.dataset.state = "ready";
    tray.focus({ preventScroll: true });
    skip.hidden = true;
  }
  function reveal() {
    if (!modal.open || chosen || ready) return;
    stop();
    tray.classList.add("instant");
    showHand();
    enable();
    sound("flip");
  }
  function select(i) {
    if (!ready || chosen || !run.pack[i]) return;
    chosen = true;
    modal.dataset.state = "taking";
    caption.inert = true;
    stop();
    const instant = !settings.packAnimation;
    for (const [index, el] of [...tray.children].entries()) {
      el.disabled = true;
      el.classList.remove("favored");
      el.removeAttribute("aria-describedby");
      el.classList.add(i === index ? "chosen" : "burning");
      if (!instant) {
        const r = el.getBoundingClientRect();
        const color = i === index ? G.RARITIES[run.pack[i].rarityIdx].color : spark;
        burst(r.x + r.width / 2, r.y + r.height * .66, Math.min(r.width, r.height) * .48, 15, color);
      }
    }
    if (!instant) schedule();
    sound("toll");
    setTimeout(() => {
      stop();
      modal.close();
      const pull = run.takeCard(i);
      onTake(pull);
    }, instant ? 80 : 490 / settings.pace);
  }
  function open(s) {
    if (modal.open || !s.openPack()) return false;
    stop();
    run = s; ready = chosen = false;
    help = null;
    caption.inert = true;
    ask.hidden = goals.hidden = true;
    tray.removeAttribute("data-long");
    tray.classList.remove("instant");
    tray.setAttribute("aria-busy", "true");
    tray.style.setProperty("--count", run.pack.length);
    tray.hidden = true;
    ask.setAttribute("aria-pressed", "false");
    $("pack-ask-label").textContent = "Ask the Double";
    // Fetch the illustrations under the wrapper. Opening never waits for media.
    tray.replaceChildren(...run.pack.map(card));
    wrapper.removeAttribute("style");
    hint.style.opacity = "";
    wrapper.hidden = skip.hidden = false;
    $("pack-book").hidden = true;
    $("pack-prompt").textContent = "";
    $("pack-heading").textContent = "Break the seal";
    const foil = s.pack[0].foil;
    modal.toggleAttribute("data-foil", foil);
    $("foil-note").textContent = foil ? "Foil pack  ·  +1 rarity" :
      s.packsOpened === 1 ? "The founding pack" : "Grimpack  ·  " + s.pack.length + " cards";
    modal.dataset.state = "sealed";
    modal.toggleAttribute("data-auto", settings.autoOpen && settings.packAnimation);
    spark = GrimSettings.flames[settings.flame].spark;
    modal.showModal(); modal.scrollTop = 0;
    if (!settings.packAnimation) reveal();
    else {
      rip = { target: 0, progress: 0, next: 1 };
      $("pack-flap").removeAttribute("transform");
      $("pack-body").removeAttribute("transform");
      $("pack-light").style.opacity = "";
      peel(0);
      sound("seal");
      // Use the same cancellable clock as a partial pull. Skip, a manual
      // grip and a new pack can never inherit a pending automatic tear.
      if (settings.autoOpen) { rip.rest = 680; schedule(); }
    }
    return true;
  }
  modal.addEventListener("cancel", e => { e.preventDefault(); reveal(); });
  skip.onclick = reveal;
  modal.addEventListener("keydown", e => {
    if ((e.code === "Space" || e.key === " " || e.key === "Enter") && !ready) {
      e.preventDefault();
      if (e.repeat) return;
      if (e.target === skip || !rip || rip.auto) reveal();
      else finishPull();
    } else if (e.key.toLowerCase() === "h" && !e.ctrlKey && !e.metaKey && !e.altKey && !ask.hidden && !e.repeat) {
      e.preventDefault(); consult();
    }
    else if (/^[1-5]$/.test(e.key) && !e.repeat) { e.preventDefault(); select(Number(e.key) - 1); }
  });
  return { open };
};
