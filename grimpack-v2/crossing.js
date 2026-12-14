/* The paths, stakes and fires. All the tactical information here is a
   projection of the playing field. The canvas never changes a route. */
window.GrimCrossing = function (ctx, settings, art) {
  "use strict";
  const { IMG, surface, image, circle, glow, diamond, label, shadow, repaint } = art;
  const { WORLD, TILE } = GRIM,
    M = Procession,
    C = GrimCards;
  const { w: W, h: H } = WORLD,
    tau = 2 * Math.PI;
  const ground = (g) => g.total - (g.types.thief || 0) - (g.types.wraith || 0);
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const moving = () => !settings.reduced;
  // The two rows have different gutters. Keep the purple tatters and
  // the perch spikes out of the neighbouring cells when downsampling.
  IMG.thief = { alt: "thief", width: 0 };
  image(
    "assets/choir/crossing.webp",
    (sheet) => {
      for (const [id, x, y, w, h] of [
        ["thief", 0, 0, 626, 630],
        ["arch", 631, 0, 623, 606],
        ["buttress", 0, 635, 626, 612],
        ["perch", 634, 610, 620, 644],
      ]) {
        const k = sheet.naturalWidth / 1254,
          size = id === "thief" ? 264 : 184;
        const cut = surface(size),
          g = cut.getContext("2d");
        g.imageSmoothingQuality = "high";
        g.drawImage(sheet, x * k, y * k, w * k, h * k, 0, 0, size, size);
        IMG[id] = cut;
      }
      repaint();
    },
    true,
  );

  function stone(g, map, x, y) {
    const c = x / TILE,
      r = y / TILE,
      wall = (dx, dy) => map.tile(c + dx, r + dy) === "#";
    const left = wall(-1, 0),
      right = wall(1, 0),
      up = wall(0, -1),
      down = wall(0, 1);
    if (!IMG.buttress) return;
    // Let a run of stone read as one wall. Buttresses at the joints,
    // broken paving between. The toe still ends on the collision edge.
    const end = !((left && right) || (up && down));
    const key = (c * 5 + r * 7 + map.arch * 11) % 17;
    const cap = key % 3 === 0 && IMG.altar?.width ? IMG.altar : IMG.buttress;
    if (end || key % 4 === 0) {
      const block = !down && (key === 1 || key === 8) && IMG.skull?.width ? IMG.skull : cap;
      g.drawImage(block, x - 2, y - (down ? 4 : 10), 44, down ? 44 : 51);
    } else if (!down) {
      g.drawImage(IMG.buttress, 26, 86, 132, 95, x, y + 25, 40, 16);
    }
    if (!down && end && key % 3 === 1 && IMG.candles?.width) {
      const size = IMG.candles.width;
      g.drawImage(IMG.candles, 0, 0, size, size * 0.56, x + 2, y - 22, 36, 24);
    }
    if (!up) {
      g.fillStyle = "#f5cb803c";
      g.fillRect(x + 6, y - (down ? 3 : 9), 28, 1);
    }
  }

  // Low-frequency shadows and firelight live on a static canvas.
  function architecture(g, map) {
    g.save();
    g.globalCompositeOperation = "screen";
    const cool = map.climate?.accent || ["#99759f", "#6997aa", "#90a27b", "#b45031"][map.arch];
    for (const seat of map.seats) {
      const shade = g.createRadialGradient(seat.x, seat.y, 0, seat.x, seat.y, 167);
      shade.addColorStop(0, cool + "44");
      shade.addColorStop(1, cool + "00");
      g.fillStyle = shade;
      g.fillRect(seat.x - 168, seat.y - 168, 336, 336);
    }
    for (const door of map.gates) {
      const { x, y } = door;
      const light = g.createRadialGradient(x, y, 0, x, y, 158);
      light.addColorStop(0, "#fa421563");
      light.addColorStop(0.5, "#ae170c30");
      light.addColorStop(1, "#46040800");
      g.fillStyle = light;
      g.fillRect(x - 159, y - 159, 318, 318);
    }
    g.restore();
  }

  function gate(s, d, time, ink, compact) {
    const { x, y, side } = d;
    const arriving = !ink && s.pending.some((b) => b.edge === side);
    const awake = ink ? d.total > 0 : arriving;
    const beat = moving() ? Math.cos(time * 4 + side) : 0;
    const w = side % 2 ? 77 : 94,
      h = side % 2 ? 80 : 68;
    const cx = clamp(x, w / 2 - 3, W - w / 2 + 3),
      cy = clamp(y, h / 2, H - h / 2);
    ctx.save();
    if (awake) {
      ctx.globalAlpha = arriving ? 1 : ink;
      glow(cx, cy, 95, d.boss && ink ? "#ce256b80" : "#fc382255");
      glow(cx, cy + 21, 53, "#ed2502cb");
    }
    ctx.globalAlpha = arriving ? 0.98 : d.total ? 0.66 + 0.32 * ink : 0.34;
    shadow(cx, cy + h * 0.37, w * 0.49);
    const arch = art.arch?.();
    if (arch) arch(ctx, cx, cy, w, h);
    else if (IMG.arch) ctx.drawImage(IMG.arch, cx - w / 2, cy - h / 2, w, h);
    else circle(cx, cy, 25, "#884c3b", 2, "#180207ee");
    if (awake) {
      ctx.globalAlpha = arriving ? 1 : ink;
      for (const sign of [-1, 1]) glow(cx + sign * w * 0.341, cy - h * 0.065, 18 + beat * 3, "#ff8d23a4");
      glow(cx, cy + h * 0.36, 42 + beat * 4, "#ed29058f");
      if (arriving)
        for (let i = 0; i < 8; i++) {
          const t = ((moving() ? time : 0) * 1.4 + side * 0.7 + i * 0.281) % 1;
          ctx.fillStyle = i % 2 ? "#ff8031" : "#ffc685";
          ctx.globalAlpha = 1 - t;
          ctx.fillRect(cx + Math.sin(i * 18.5 + t * 2) * 17, cy + h * 0.4 - t * h * 0.71, 1.9, 3.2);
        }
    }
    if (ink && d.total) {
      const soleThief = d.types.thief === d.total;
      const color = soleThief ? "#ffdb87" : d.boss ? "#ffadc6" : ground(d) ? "#ffe5cc" : "#bce9ff";
      const dy = cy + 9;
      ctx.globalAlpha = ink;
      glow(cx, dy, 25, "#080007fa");
      ctx.save();
      ctx.translate(cx, dy);
      if (d.boss) {
        ctx.fillStyle = "#ffb476";
        ctx.beginPath();
        ctx.moveTo(-10, -20);
        ctx.lineTo(-4, -16);
        ctx.lineTo(0, -24);
        ctx.lineTo(4, -16);
        ctx.lineTo(10, -20);
        ctx.lineTo(8, -12);
        ctx.lineTo(-8, -12);
        ctx.fill();
      }
      const size = compact ? 30 : 24;
      label(String(d.total), 0, size * 0.34, color, size);
      ctx.restore();
    }
    ctx.restore();
  }

  function perch(s, at, time, ink, hover) {
    const { x, y } = at;
    const taken = s.towers.some((t) => s.map.perch(t.x, t.y) === at);
    const light = hover || taken;
    const r = light ? 65 : 53 + 7 * ink;
    ctx.save();
    const opacity = taken ? 1 : 0.5 + 0.5 * ink;
    ctx.globalAlpha = opacity;
    shadow(x, y + 18, 31);
    if (ink || taken) {
      ctx.globalAlpha = light ? 1 : ink;
      glow(x, y, 52, light ? "#84effda2" : "#42cde34e");
      ctx.globalAlpha = opacity;
    }
    const pedestal = art.perch?.();
    if (pedestal) pedestal(ctx, x, y, r);
    else if (IMG.perch) ctx.drawImage(IMG.perch, x - r / 2, y - r * 0.39, r, r * 0.87);
    else circle(x, y, 23, "#83ccd8", 2, "#142637");
    if (light || ink) {
      if (!light) ctx.globalAlpha = ink;
      ctx.translate(x, y - 1);
      ctx.scale(1, 0.79);
      const k = moving() ? Math.cos(time * 3 + x * 0.07) : 0;
      ctx.strokeStyle = light ? "#acffff" : "#73ddd9c7";
      ctx.lineWidth = light ? 2 : 1.4;
      for (const sign of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.43, sign * 1.57 - 1.09, sign * 1.57 + 1.09);
        ctx.stroke();
        diamond(r * 0.46 * sign, 0, 3.45, "#d1f9ee", "#386c74");
      }
      if (!taken) glow(0, 0, 18 + k * 4, light ? "#c3ffff87" : "#84ffff57");
    }
    ctx.restore();
  }

  // Paint the preview in segments so the part in reach of the selected
  // tower lights up. The continuous edge still shows the real sight cone.
  function path(center, points, tint, width, step, time, scan, flight = false) {
    let next = step * 0.4 + (moving() ? (time * 21) % step : 0);
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    for (const p of points) ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = "#040307ae";
    ctx.lineWidth = width + 2;
    ctx.stroke();
    ctx.strokeStyle = tint + "41";
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.lineWidth = flight ? 1.7 : 1.35;
    ctx.setLineDash(flight ? [3, 7] : [9, 5]);
    ctx.lineDashOffset = moving() ? -time * 22 : 0;
    ctx.strokeStyle = tint + "cc";
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        dx = b.x - a.x,
        dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (!len) continue;
      while (next <= len) {
        const x = a.x + (dx * next) / len,
          y = a.y + (dy * next) / len;
        const match = scan && scan(x, y);
        if (Math.hypot(x - center.x, y - center.y) > 35) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(Math.atan2(dy, dx));
          if (match) glow(0, 0, 13, "#8fffffc0");
          ctx.fillStyle = match ? "#bbffff" : tint;
          ctx.strokeStyle = "#140b0b";
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(-6, -6);
          ctx.lineTo(6, 0);
          ctx.lineTo(-6, 6);
          ctx.lineTo(-3, 0);
          ctx.closePath();
          ctx.stroke();
          ctx.fill();
          ctx.restore();
        }
        next += step;
      }
      next -= len;
    }
    ctx.restore();
  }

  // A small texture keeps the cost of a long iron chain independent
  // of the number of links. Dark core, two alternate ridges of metal.
  function forge(ink, shine) {
    const strip = surface(340, 10),
      g = strip.getContext("2d");
    for (let x = 3; x < 343; x += 11) {
      g.beginPath();
      g.ellipse(x, 5, 4.35, 2.36, 0, 0, tau);
      g.strokeStyle = "#050304";
      g.lineWidth = 3.7;
      g.stroke();
      g.strokeStyle = ink;
      g.lineWidth = 1.62;
      g.stroke();
      g.fillStyle = shine;
      g.fillRect(x - 2, 2, 3.8, 1.15);
      g.fillStyle = "#090603";
      g.fillRect(x + 2, 3.3, 7, 3.6);
      g.fillStyle = ink;
      g.fillRect(x + 2, 4, 7, 1.8);
      g.fillStyle = shine;
      g.fillRect(x + 2, 4, 3, 1);
    }
    return strip;
  }
  const iron = forge("#947653", "#fff3b8"),
    tension = forge("#f9b939", "#fffaca"),
    ghost = forge("#80d8e1", "#eeffff");
  function wire(line, tick, proposed = false) {
    const len = line.length,
      dt = tick - (line.last ?? -100);
    const ringing = dt >= 0 && dt < 28;
    const a = ringing ? 1 - dt / 28 : 0;
    ctx.save();
    ctx.translate(line.x, line.y);
    ctx.rotate(Math.atan2(line.dy, line.dx));
    ctx.globalAlpha = 0.65;
    ctx.fillStyle = "#070305";
    ctx.fillRect(1, 1, len, 5);
    ctx.globalAlpha = 1;
    const strip = proposed ? ghost : ringing ? tension : iron;
    const shake = moving() ? a * Math.sin(dt * 1.45) * 4 : 0;
    ctx.drawImage(strip, 0, 0, len, 10, 0, -5 + shake, len, 10);
    if (ringing) {
      const x = (1 - a) * len;
      glow(x, 0, 25, "#ffb524ac");
      ctx.fillStyle = "#fff0a1";
      ctx.fillRect(x - 5, -1, 10, 2);
    }
    diamond(0, 0, 4, "#8d6935", "#ffdf8f");
    diamond(len, 0, 4, "#8d6935", "#ffdf8f");
    ctx.restore();
  }

  let lastGhost;
  function placement(s, ui) {
    const prep = s.phase === "build",
      m = ui.mouse;
    const plan = { prep, paths: s.map.approaches(), wires: s.wires };
    if (prep && ui.selected) {
      const t = ui.selected;
      const spot = m.inside
        ? GrimCrossing.snap(s, t, { x: Math.round(m.x), y: Math.round(m.y) },ui.hints)
        : t.body
          ? t
          : null;
      if (spot) {
        plan.spot = spot;
        const err = s.towerError(t, spot.x, spot.y);
        if (!err) {
          const site = { ...t, x: spot.x, y: spot.y },
            live = C.towerLive(s, site);
          plan.seat = s.map.perch(site.x, site.y);
          plan.scan = (x, y) => M.covers(s.map, site, live, x, y);
          if (m.inside)
            plan.wires = M.links(s.map, t.body ? s.towers.map((o) => (o === t ? site : o)) : [...s.towers, site]);
        }
      }
    } else if (ui.barrier && m.inside) {
      const c = Cathedral.col(m.x),
        r = Cathedral.row(m.y),
        b = s.map.block(c, r);
      plan.reclaim = prep && b?.fresh;
      if (!plan.reclaim && !s.barrierError(c, r)) {
        if (lastGhost?.map !== s.map || lastGhost.v !== s.map.version || lastGhost.c !== c || lastGhost.r !== r)
          lastGhost = { map: s.map, v: s.map.version, c, r, paths: s.map.approaches({ c, r }) };
        plan.paths = lastGhost.paths;
        plan.wire = M.link(s.map, s.towers, { c, r });
      }
    }
    return plan;
  }
  function layer(s, ui, time, compact) {
    const plan = placement(s, ui);
    const { prep, scan, paths } = plan,
      watch = s.forecast.watch;
    // Let the routes and numbers fade on the very stones they marked.
    // A reward screen can already have tomorrow's forecast behind it.
    const ink = prep && !s.choices.length ? 1 : ui.planAlpha || 0;
    const planning = ink > 0;
    if (planning) {
      ctx.globalAlpha = ink;
      for (const d of s.forecast.busy) {
        if (ground(d)) path(s.map.circle, paths[d.side], "#f97556", ground(d) > 30 ? 8 : 6, 52, time, scan);
        if (d.types.wraith && !ground(d)) path(s.map.circle, [d, s.map.circle], "#9fd8ff", 4, 46, time, scan, true);
      }
    }
    if (watch && (planning || (s.phase === "wave" && s.lights[watch.id] && !s.protected))) {
      const active = s.thief || s.tick >= watch.from;
      if (planning || active) {
        if (!s.thief?.stealAt) {
          const flight = s.thief ? [s.thief, ...watch.path.slice(s.thief.way)] : watch.path;
          path(s.map.circle, flight, "#ffcf66", 7, 38, time, scan, true);
        }
        glow(watch.x, watch.y, 77, "#ff9f1c51");
        circle(watch.x, watch.y, 44, "#140802b4", 5);
        circle(watch.x, watch.y, 44, "#fbb83b", 2.3);
        for (let i = 0; i < 4; i++) {
          const a = (i * tau) / 4;
          diamond(watch.x + 44 * Math.cos(a), watch.y + 44 * Math.sin(a), 4, "#ffda75", "#481e08");
        }
        if (planning) {
          const word = compact ? "Thief 0:" + String(Math.floor(watch.arrive / 60)).padStart(2, "0") : "DEFEND";
          label(word, watch.x, watch.y + (watch.y < 320 ? -42 : 59), "#ffe39a", compact ? 29 : 16);
        }
      } else {
        circle(watch.x, watch.y, 39, "#fdcc6fa3", 1.7);
      }
    }
    if (planning) ctx.globalAlpha = 1;
    for (const d of s.forecast.doors) gate(s, d, time, ink, compact);
    for (const seat of s.map.seats) perch(s, seat, time, ink, seat === plan.seat);
    for (const line of plan.wires)
      wire(line, prep ? -200 : s.tick, line.source && !s.towers.includes(line.source));
    if (plan.wire) wire(plan.wire, -200, true);
    return plan;
  }

  // Bosses leave a bell print on the floor. Clip both the warning
  // wash and the edge to the cover present on this exact frame.
  let lastWave, lastVersion, exposedFloor;
  function funeral(s, compact) {
    const wave = s.peal;
    if (!wave) return;
    if (wave !== lastWave || lastVersion !== s.map.version) {
      lastWave = wave;
      lastVersion = s.map.version;
      exposedFloor = new Path2D();
      for (const p of s.map.exposed(wave)) exposedFloor.lineTo(p.x, p.y);
      exposedFloor.closePath();
    }
    const { x, y, radius } = wave;
    const progress = clamp((s.tick - wave.start) / (wave.due - wave.start), 0, 1);
    const waiting = radius < 0;
    ctx.save();
    ctx.clip(exposedFloor);
    // Red light reaches into open lanes. Long, sharply cut shadows
    // point to the safe side even when the player has muted the bell.
    ctx.globalAlpha = (waiting ? 0.24 + 0.15 * progress : 0.24) * (settings.subdued ? 0.72 : 1);
    ctx.fillStyle = "#b01f12";
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    if (!waiting) {
      ctx.moveTo(x + radius, y);
      ctx.arc(x, y, radius, 0, tau);
    }
    ctx.fill("evenodd");
    ctx.globalAlpha = 1;
    if (waiting) {
      glow(x, y, 188, "#ec4515b0");
      const r = 56 + (1 - progress) * 72;
      circle(x, y, 56, "#2a0406", 9, "#430b0a88");
      circle(x, y, 56, "#ffc17d", 4, null, progress);
      circle(x, y, r, "#ff8961", compact ? 4 : 2);
      ctx.setLineDash([3, 9]);
      circle(x, y, r + 7, "#fab86c", 6);
    } else if (radius > 0) {
      // Chipped, incandescent leading edge. Keep its hard line on the
      // simulated radius even with camera and motion effects disabled.
      circle(x, y, radius, "#fa290b46", 32);
      if (radius > 31) {
        circle(x, y, radius - 15, "#b6180d7c", 22);
        circle(x, y, radius - 28, "#fc43178a", 2);
      }
      circle(x, y, radius, "#55070a", compact ? 13 : 10);
      circle(x, y, radius, "#f65317", compact ? 10 : 7);
      circle(x, y, radius, "#fff2ad", compact ? 5 : 3);
      if (!settings.subdued && radius > 32) {
        ctx.beginPath();
        for (let i = 0; i < 170; i++) {
          const a = (tau * i) / 170;
          const reach = 9 + ((i * 37) % 23);
          const r = radius - 3;
          ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
          ctx.lineTo(x + Math.cos(a + 0.006) * (r - reach), y + Math.sin(a + 0.006) * (r - reach));
          ctx.lineTo(x + Math.cos(a + 0.01) * (r - 5), y + Math.sin(a + 0.01) * (r - 5));
        }
        ctx.fillStyle = "#ff953db6";
        ctx.fill();
      }
    }
    ctx.restore();
    if (!wave.passed && GrimRitual.sheltered(s)) {
      const p = s.player;
      circle(p.x, p.y, 39, "#0c1523", 6);
      circle(p.x, p.y, 39, "#80d9f3", 3, "#98eaff27");
    }
  }
  function drain(s, compact) {
    const e = s.thief;
    if (!e || !e.stealAt) return;
    const fire = s.forecast.watch;
    const left = Math.max(0, (e.stealAt - s.tick) / 60);
    const t = clamp(left / (s.diff.vengeance ? 2 : 3), 0, 1);
    const y = fire.y + (fire.y < 320 ? 66 : -60);
    circle(fire.x, fire.y, 55, "#25070a", 6);
    circle(fire.x, fire.y, 55, "#ff5033", 4, null, t);
    const word = left.toFixed(1) + "s";
    label(word, fire.x, y + 7, "#ffae80", compact ? 29 : 22);
  }
  return { stone, architecture, layer, funeral, drain };
};

// Taps, keyboard confirmation and the range ghost use the exact same
// landing point. A perch never steals a legal tap if its centre is full.
window.GrimCrossing.snap = function (s, t, spot, hints) {
  const advice=hints?.find(p=>Math.hypot(spot.x-p.x,spot.y-p.y)<=22);
  if(advice&&!s.towerError(t,advice.x,advice.y))return advice;
  const seat = s.map.perch(spot.x, spot.y, GRIM.TERRAIN.perchRadius + 6);
  if (seat && !s.towerError(t, seat.x, seat.y)) return seat;
  const field = s.map.field;
  const star = field?.kind === "echo" && field.marks.find(o => Math.hypot(spot.x-o.x, spot.y-o.y) <= field.radius + 5);
  return star && !s.towerError(t, star.x, star.y) ? star : spot;
};

// At dawn, mark the legal stakes that would cross the flight. Use the
// actual nearest visible tower, including when two could reach the tile.
// The build panel computes this once when entering barricade mode.
window.GrimCrossing.stakes = function (s) {
  const watch = s.forecast.watch;
  if (s.phase !== "build" || !watch || !s.towers.length) return [];
  const marks = [];
  for (let r = 0; r < GRIM.ROWS; r++)
    for (let c = 0; c < GRIM.COLS; c++) {
      if (s.barrierError(c, r)) continue;
      const line = Procession.link(s.map, s.towers, { c, r });
      if (Procession.intercept(line, watch)) marks.push(line.tip);
    }
  return marks;
};
