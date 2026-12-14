/* The Grasp. The lit outline is the same capsule tested by ritual.js.
   The hand is an anticipation pose until the instant that outline closes. */
window.GrimGrasp = function (ctx, settings, image, glow) {
  "use strict";
  const BEAT = GRIM.BEAT;
  let sheet = image("assets/choir/grasp.webp", () => {});
  let layers;
  const poses = [
    [0, .02, .435, .461, .46], [.501, 0, .499, .50, .47],
    [0, .517, .531, .48, .415], [.537, .509, .371, .488, .57],
  ];
  const clamp = x => Math.max(0, Math.min(1, x));
  const tau = Math.PI * 2;
  function lane(h) {
    ctx.beginPath();
    ctx.arc(h.length, 0, h.width, -Math.PI/2, Math.PI/2);
    ctx.arc(0, 0, h.width, Math.PI/2, 3 * Math.PI/2);
    ctx.closePath();
  }
  function place(h) {
    ctx.translate(h.x, h.y); ctx.rotate(Math.atan2(h.dy, h.dx));
  }
  function limb(tip, pose, scale, time, light, release) {
    if (!sheet.naturalWidth || settings.subdued) return;
    const [x,y,w,h,eye] = poses[pose], iw = sheet.naturalWidth, ih = sheet.naturalHeight;
    const height = scale * 135, width = height * iw * w / (ih * h);
    const left = tip - width, wrist = left + .19 * width;
    ctx.save();
    if (wrist > 0) {
      // Continue the tendons out into the darkness. The two ends of a
      // joint use the same painted cross-section, even when it coils back.
      const reach = width * .23, bend = Math.sin(time * 5.2) * 5;
      ctx.lineCap = "round";
      ctx.strokeStyle = "#130e14e8"; ctx.lineWidth = height * .245;
      ctx.beginPath(); ctx.moveTo(0, 0);
      ctx.bezierCurveTo(wrist * .6, -bend, wrist * .86, bend, wrist, 0); ctx.stroke();
      let end = left + .8;
      for (let i = 0; end > -2; i++) {
        const len = reach * (1.17 + .19 * Math.sin(i * 2.315 + time * 2.8));
        const size = height * (1 + .082 * Math.sin(i * 2.2));
        ctx.save();
        ctx.translate(end, 0);
        if (!(i % 2)) ctx.scale(-1, 1);
        ctx.drawImage(sheet, x * iw, y * ih, w * iw * .23, h * ih, i % 2 ? -len : 0, -size * .5, len, size);
        ctx.restore();
        end -= len - 1;
      }
      // Thin, curved threads detach from the forearm and snap taut.
      for (let i = -2; i <= 2; i++) {
        const side = Math.sign(i) || 1, y = i * height * .071;
        const lift = side * (9 + 10 * Math.sin(i * 2.57 + time * 6.3));
        ctx.beginPath(); ctx.moveTo(-6, y * 1.22);
        ctx.bezierCurveTo(wrist * .37, y + lift * 1.42, wrist * .58, y - lift, wrist, y * .59);
        ctx.strokeStyle = "#100910e3"; ctx.lineWidth = i % 2 ? 5.8 : 3.6; ctx.stroke();
        ctx.strokeStyle = i % 2 ? "#463341ea" : "#695257a2"; ctx.lineWidth = i % 2 ? 2.6 : 1.31; ctx.stroke();
      }
    }
    const projected = layers?.(ctx, pose, left, width, release);
    if (!projected) ctx.drawImage(sheet, x * iw, y * ih, w * iw, h * ih, left, -height * .5, width, height);
    if ((!projected || release == null && !projected.open) && (pose === 1 || pose === 2)) {
      const cx = left + width * eye, cy = height * (pose === 1 ? -.055 : -.072);
      glow(cx, cy, 26 * scale, light + "9e");
      ctx.fillStyle = "#0a0306";
      ctx.beginPath(); ctx.ellipse(cx, cy, 1.9, 5.9 * scale, 0, 0, tau); ctx.fill();
    }
    ctx.restore();
  }
  function approach(h, remain) {
    if (settings.reduced) return Math.min(177, h.length * .52);
    const k = clamp(1 - remain / (h.tick - h.start));
    const crawl = Math.min(213 + 91 * k, h.length * (.55 + k * .11));
    const strike = clamp(1 - remain / 11) ** 3;
    return (crawl + (h.length - crawl) * strike) * Math.min(1, k * 6);
  }

  // The hand ploughs two ragged furrows in the stone. Work in lane space
  // and clip the paint to the collision capsule, even at the rounded end.
  // Fixed variation keeps the scratches pinned to the floor between frames.
  const grooves = [];
  const roll = GRIM.rng(3901);
  for (let x = -8; x < GRIM.WORLD.w * 1.3; x += 7 + roll() * 13) {
    grooves.push({ x, depth: .14 + roll() * .33, run: 4 + roll() * 26, width: 1.2 + roll() * 3 });
  }
  function warning(h, tick) {
    const remain = h.tick - tick, k = 1 - remain / (h.tick - h.start);
    const now = settings.reduced ? 0 : tick / 60;
    const cut = remain <= BEAT;
    const edge = cut ? "#92fce1" : "#ff7555";
    ctx.save(); place(h);
    const l = h.length, r = h.width, t = clamp(k);
    lane(h);
    ctx.strokeStyle = "#130409f7"; ctx.lineWidth = 5.5; ctx.stroke();
    const gr = ctx.createLinearGradient(0, -r, 0, r);
    gr.addColorStop(0, "#d5331aac"); gr.addColorStop(.11, "#9d0d0bb0");
    gr.addColorStop(.52, "#310309aa"); gr.addColorStop(.92, "#90060cb6"); gr.addColorStop(1, "#ec3317ac");
    ctx.fillStyle = gr; ctx.fill();
    ctx.strokeStyle = edge; ctx.lineWidth = cut ? 2.45 : 1.85; ctx.stroke();
    ctx.save(); ctx.clip();
    for (const side of [-1, 1]) {
      const y = r * side;
      ctx.fillStyle = "#1c02099c"; ctx.beginPath();
      for (const {x, depth, run, width} of grooves) {
        if (x > l + r) break;
        const u = side === 1 ? x : x + 9;
        ctx.moveTo(u, y); ctx.lineTo(u - run, y * (1 - depth)); ctx.lineTo(u + width, y);
      }
      ctx.fill();
      // The closing edge still shows elapsed time without color.
      ctx.strokeStyle = cut ? "#baf7dfd4" : "#ff997697";
      ctx.lineWidth = cut ? 2.12 : 1.33; ctx.beginPath();
      ctx.moveTo(0, y * .82);
      for (let x = 8; x < l * t; x += 11) ctx.lineTo(x, y * (.84 + .054 * Math.sin(x * .13 + side)));
      ctx.lineTo(l*t, y * .82); ctx.stroke();
      ctx.strokeStyle = cut ? "#79b68f78" : "#cd271aa2"; ctx.lineWidth = 1.14;
      for (let i = 0; i < 3; i++) {
        const offset = y * (.21 + i * .21);
        ctx.beginPath(); ctx.moveTo(0, offset);
        const shiver = Math.sin(i * 1.73 + now * 4) * 8;
        ctx.bezierCurveTo(l * .32, offset * 1.43 + shiver, l * .75, offset * .9 - shiver, l + r * .27, offset * .2);
        ctx.stroke();
      }
    }
    ctx.restore();
    // The eye at the end opens as the strike approaches.
    ctx.save(); ctx.translate(l, 0);
    ctx.lineWidth = 2.45; ctx.strokeStyle = edge; ctx.beginPath();
    ctx.arc(0, 0, r - 5, -Math.PI / 2, -Math.PI / 2 + tau * t); ctx.stroke();
    ctx.rotate(-Math.atan2(h.dy, h.dx));
    if (settings.subdued) {
      ctx.fillStyle = edge;
      ctx.fillRect(-1.5,-11,3,14); ctx.fillRect(-1.5,6,3,3);
    } else {
      ctx.scale(1, settings.reduced ? 1 : .21 + t * .79);
      ctx.fillStyle = "#0c0107"; ctx.strokeStyle = "#e95532"; ctx.lineWidth = 1.25;
      ctx.beginPath(); ctx.moveTo(-18, 0); ctx.quadraticCurveTo(0,-20,18,0);
      ctx.quadraticCurveTo(0,21,-18,0); ctx.fill(); ctx.stroke();
      ctx.fillStyle = cut ? edge : "#ffb474";
      ctx.beginPath(); ctx.ellipse(0, 0, 7.9, 8.4, 0, 0, tau); ctx.fill();
      ctx.fillStyle = "#220209"; ctx.beginPath(); ctx.ellipse(0,0,2.2,7.4,0,0,tau); ctx.fill();
    }
    ctx.restore();
    const tip = approach(h, remain);
    limb(tip, remain <= 10 ? 2 : k > .32 ? 1 : 0, cut ? .98 : .91, now, "#ff2823");
    ctx.restore();
  }

  let retreat = [];
  function boundary(s){
    for(const h of s.hands){
      ctx.save();place(h);lane(h);
      const cut=h.tick-s.tick<=BEAT;
      ctx.lineWidth=cut?1.7:1.15;
      ctx.strokeStyle=cut?"#92fce1":"#ff7555";
      ctx.stroke();ctx.restore();
    }
  }
  function resolve({ name, hand, tick }, torn = false) {
    if (name === "sever" || name === "claw") retreat.push({ h: hand, cut: name === "sever", torn: torn && name === "sever", tick });
  }
  function draw(s) {
    if (s.phase !== "wave") return;
    for (const h of s.hands) warning(h, s.tick);
    for (let i = retreat.length - 1; i >= 0; i--) {
      const { h, cut, tick, torn } = retreat[i];
      const split = layers && torn && !settings.subdued && !settings.reduced;
      const t = (s.tick - tick) / (split ? 36 : cut ? 22 : 33);
      if (t >= 1 || t < 0) { retreat.splice(i, 1); continue; }
      ctx.save(); place(h);
      const color = cut ? "#80ffe4" : "#fd4634";
      ctx.globalAlpha = split ? 1 - t*t : 1 - t;
      const l = h.length;
      if (!torn) for (let j = -1; j <= 1; j++) {
        ctx.beginPath();
        ctx.moveTo(0, j * 13); ctx.lineTo(l * .73, j * 21); ctx.lineTo(l + 7, j * 23);
        ctx.lineWidth = 2 + 9 * (1 - t) ** 3; ctx.strokeStyle = color + "88"; ctx.stroke();
        ctx.strokeStyle = cut ? "#eaffff" : "#ffd4b0"; ctx.lineWidth = 1.6; ctx.stroke();
      }
      if (!settings.reduced) {
        const tip = cut ? approach(h, h.tick - tick) : l + 19;
        if (split) {
          // Reuse the exact pose at the instant of the counter. Retract only
          // after the ten groups have begun to separate along the forearm.
          const pose = h.tick-tick <= 10 ? 2 : (tick-h.start)/(h.tick-h.start) > .32 ? 1 : 0;
          const pull = clamp((t - .24) / .76) ** 2;
          limb(tip * (1 - pull), pose, .98, s.waveTime, color, t);
        } else {
          const f = torn ? 1 - (1 - clamp((t - .095) / .905)) ** 3 : cut ? Math.sqrt(t) : clamp((t - .31) / .69) ** 2;
          limb(tip * (1 - f), t > .22 || cut ? 3 : 2, 1.03, s.waveTime, color);
        }
      }
      ctx.restore();
    }
  }
  function snatch(x, y, dying) {
    const t = dying.t;
    if (t < 1.45) return;
    // Reach from the opposite wall when the knight falls near the top.
    // The wisp and the closing fingers must meet inside the letterbox.
    const { w, h } = GRIM.WORLD, below = y < 245;
    const dir = below ? -1 : 1, edge = below ? h : 0;
    const cx = Math.max(132, Math.min(w - 132, x));
    const cy = y - dir * 118;
    const escape = clamp((t - 1.45) / 1.55), rise = 1 - (1 - escape) ** 2;
    const ox = x + (cx - x) * rise, oy = y + (cy - y) * rise;
    const caught = dying.snatched, since = caught ? t - dying.snatchT : 0;
    ctx.save();
    if (!caught || since < .42) {
      ctx.globalAlpha = caught ? 1 - since / .42 : 1;
      const radius = caught ? 37 + since * 46 : 28;
      glow(ox, oy, radius, "#a0ceff76");
      ctx.strokeStyle = "#b2dcffad"; ctx.lineWidth = caught ? 3 : 1.6;
      ctx.beginPath(); ctx.moveTo(x, y + 4);
      ctx.quadraticCurveTo(x + Math.sin(t * 5) * 13, (oy+y) / 2, ox, oy); ctx.stroke();
      if (!caught) {
        ctx.fillStyle = "#f4faff"; ctx.beginPath(); ctx.arc(ox, oy, 5 - 1.6 * escape, 0, tau); ctx.fill();
      } else {
        ctx.lineWidth = 2 * ctx.globalAlpha;
        ctx.beginPath(); ctx.arc(ox, oy, 7 + 37 * Math.sqrt(since), 0, tau); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    if (!settings.reduced && !settings.subdued && t >= 1.63) {
      ctx.translate(cx, edge); ctx.rotate(dir * Math.PI / 2);
      const snare = clamp((t - 2.7) / .3);
      const tip = (Math.abs(edge - cy) + 65) * (.60 * clamp((t - 1.63) / .79) + .40 * snare ** 2);
      limb(tip * (1 - clamp((t - 3.15) / .62)), caught ? 3 : t > 2.69 ? 2 : 1, 1.64, t, "#ff3b17");
    }
    ctx.restore();
  }
  function setArt(next) {
    if (next.naturalWidth === 848 && next.naturalHeight === 424) sheet = next;
  }
  return { draw, resolve, snatch, boundary, setArt, setLayers: render => { layers = render; }, reset: () => { retreat = []; } };
};
