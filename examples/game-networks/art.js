// All coordinates, including the moving parts of the drawings, are in game pixels.
window.reefArt = function (canvas) {
  "use strict";
  const W = canvas.width, H = canvas.height, { sin, cos, PI } = Math, tau = 2 * PI;
  let c = canvas.getContext("2d");
  function oval(x, y, a, b, paint, angle = 0) {
    c.beginPath();
    c.ellipse(x, y, a, b, angle, 0, tau);
    c.fillStyle = paint;
    c.fill();
  }
  const circle = (x, y, r, color) => oval(x, y, r, r, color);
  function fill(paint, edge, width) {
    c.fillStyle = paint;
    c.fill();
    if (edge) stroke(edge, width);
  }
  function stroke(paint, width) {
    c.strokeStyle = paint;
    c.lineWidth = width;
    c.lineJoin = c.lineCap = "round";
    c.stroke();
  }
  function fade(y, bottom, ...colors) {
    const g = c.createLinearGradient(0, y, 0, bottom);
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    return g;
  }
  function glow(x, y, r, color) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, color.slice(0, 7) + "00");
    circle(x, y, r, g);
  }
  function star(x, y, size, color) {
    c.save();
    c.translate(x, y);
    c.beginPath();
    c.moveTo(0, -size);
    for (let i = 0; i < 4; i++) {
      c.quadraticCurveTo(0, 0, size, 0);
      c.rotate(PI / 2);
    }
    fill(color);
    c.restore();
  }
  function box(x, y, w, h, r, color, edge) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    fill(color, edge, 1.5);
  }
  function type(msg, x, y, size, width, color = "#f0fffc", title = false) {
    const face = title ? 'italic 900 ' + size + 'px Georgia,"Times New Roman",serif'
      : '700 ' + size + 'px system-ui,sans-serif';
    c.font = face;
    c.textAlign = "center";
    c.textBaseline = "middle";
    const fit = Math.min(width, c.measureText(msg).width);
    if (title) {
      c.lineJoin = "round";
      c.lineWidth = 13;
      c.strokeStyle = "#062b4b";
      c.strokeText(msg, x, y + 6, fit);
      c.fillStyle = "#37b7aa";
      c.fillText(msg, x, y + 5, fit);
    }
    c.fillStyle = color;
    c.fillText(msg, x, y, fit);
  }

  // A single cached painting. The two reef walls leave a clear lane for the pearls.
  function water() {
    const layer = document.createElement("canvas");
    layer.width = W;
    layer.height = H;
    c = layer.getContext("2d");
    let seed = 35;
    const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
    c.fillStyle = fade(0, H, "#138da0", "#095673", "#103769", "#161d4b", "#18143c");
    c.fillRect(0, 0, W, H);
    glow(315, -105, 545, "#53ffdc94");
    // Shafts of broken sunlight and the surface ripples that make them.
    for (let i = 0; i < 32; i++) {
      const x = random() * W, w = 8 + random() * 112;
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + w, 0);
      c.lineTo(x * 1.6 + w * 1.5 - 174, H);
      c.lineTo(x * 1.6 - 174, H);
      fill(fade(0, 150 + random() * 385, i % 2 ? "#9cfdee1e" : "#68fff70a", "#70ebff00"));
    }
    for (let i = 0; i < 125; i++) {
      const x = random() * W, y = random() ** 3 * 51;
      oval(x, y, 7 + random() * 53, .4 + random() * 2.5, "#adffef31", -.04);
    }
    for (let i = 0; i < 350; i++) circle(random() * W, random() * H, .45 + random(), "#88f1db39");

    // Soft distant outcrops behind the hand-drawn corals.
    for (let row = 0; row < 3; row++) {
      const d = 28 + row * 12;
      c.beginPath();
      c.moveTo(0, H);
      for (let x = -d; x <= W + d; x += d) {
        const side = (Math.abs(x - W / 2) / (W / 2)) ** 2;
        const y = 400 + 53 * row - 185 * side + 30 * sin(.018 * x + row) - random() * 61;
        c.quadraticCurveTo(x + d / 2, y - 28, x + d, y);
      }
      c.lineTo(W, H);
      fill(["#0d315c59", "#101f4d8f", "#0c1b40d9"][row]);
    }
    function kelp(x, y, height, paint) {
      for (let i = -3; i <= 3; i++) {
        const dx = i * height * .18, top = y - height * (.55 + random() * .45);
        c.beginPath();
        c.moveTo(x, y);
        c.bezierCurveTo(x + dx * 1.1, y - 45, x + dx - 32, top + 22, x + dx, top);
        c.bezierCurveTo(x + dx - 14, top + 30, x + dx * 1.5, y - 27, x + 6, y);
        fill(paint);
      }
    }
    function fan(x, y, length, angle, depth, paint, tip) {
      const endX = x + cos(angle) * length, endY = y + sin(angle) * length;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo((x + endX) * .5 + length * .1, (y + endY) * .5, endX, endY);
      stroke(paint, 1.8 + depth * 2.3);
      if (depth === 0) return circle(endX, endY, 2 + random() * 1.5, tip);
      for (const dir of [-1, 1]) {
        fan(endX, endY, length * (.63 + .23 * random()), angle + dir * (.25 + random() * .55), depth - 1, paint, tip);
      }
    }
    for (let i = 0; i < 20; i++) {
      const x = random() * W;
      kelp(x, 554, 34 + 85 * random() + Math.pow(Math.abs(x - 480) / 480, 5) * 170, "#0924498c");
    }
    for (const [x, y, size, lean] of [[24,421,47,.15], [927,414,48,-.25], [765,567,37,.14], [201,563,40,-.25]]) {
      fan(x, y, size, -PI / 2 + lean, 4, "#324478", "#5664a1");
    }
    c.beginPath();
    c.moveTo(0, 340);
    c.bezierCurveTo(92, 382, 40, 542, 220, 505);
    c.bezierCurveTo(367, 484, 591, 558, 767, 497);
    c.bezierCurveTo(910, 443, 890, 404, W, 367);
    c.lineTo(W, H);
    c.lineTo(0, H);
    fill(fade(373, 540, "#086385", "#103b65", "#151d47"), "#248297", 3);
    for (const [x, y, h] of [[-10,470,230], [960,453,297], [149,557,85], [863,550,114], [405,576,89]]) {
      kelp(x, y, h, "#087683");
      kelp(x, y, h * .85, "#09485c");
    }
    for (const [x, y, l, angle] of [[72,531,43,.3], [927,500,52,-.35], [239,564,27,.18]]) {
      fan(x, y, l, -PI / 2 + angle, 4, "#cc5181", "#ff9b83");
    }
    for (let i = 0; i < 42; i++) {
      const x = random() * W, y = 546 - Math.pow(Math.abs(x - 480) / 480, 7) * 110 + 7 * sin(x / 27);
      oval(x, y, 50 * random() + 9, 20 * random() + 11, fade(y - 30, y + 15, "#18657c", "#0c2041", "#08152d"), random() * .6);
    }
    for (const x of [25, 149, 871, 946]) {
      const y = x < 50 || x > 920 ? 504 : 566;
      for (let j = 0; j < 6; j++) {
        c.save();
        c.translate(x, y);
        c.rotate(j * .27 - .7);
        const height = 48 + random() * 76, r = 6 + random() * 9;
        box(-r, -height, r * 2, height + 22, r, fade(-height, 2, "#c194ff", "#6152b7", "#182952"));
        oval(0, -height + 4, r, 5, "#c7bcff");
        oval(0, -height + 3, r * .74, 3.5, "#5b347f");
        c.restore();
      }
    }
    for (let i = 0; i < 64; i++) {
      const x = random() * W, y = 558 - random() * 50 - Math.pow(Math.abs(x - 480) / 480, 5) * 87;
      glow(x, y, 11 + 10 * random(), "#56e6bb62");
      circle(x, y, 1 + 2 * random(), "#79e2c8");
    }
    c = canvas.getContext("2d");
    return layer;
  }
  const background = water();

  function sea(t) {
    c.drawImage(background, 0, 0);
    for (let i = 0; i < 34; i++) {
      const x = 8 + (31 + i * 116.7) % 941 + sin(t * .9 + i) * 12;
      const y = H + 15 - (i * 184.1 + t * (9 + i % 7 * 4)) % (H + 30);
      const r = 1.8 + i % 8;
      c.beginPath();
      c.arc(x, y, r, 0, tau);
      stroke("#97f7ff48", 1.2);
      circle(x - r * .3, y - r * .55, .3 + r * .14, "#c1f8f6b3");
    }
    for (let i = 0; i < 12; i++) {
      const x = ((152 + i * 41 + t * 22) % 1330) - 185, y = 315 + sin(t + i * 2) * 23 + i * 8;
      oval(x, y, 13, 4, "#8be5e51f");
      c.beginPath();
      c.moveTo(x - 9, y);
      c.lineTo(x - 19, y + 6);
      c.lineTo(x - 19, y - 6);
      fill("#8be5e51f");
    }
  }

  function pearl(x, y, r, t) {
    glow(x, y, r * 3.4, "#9cfcebc7");
    c.beginPath();
    c.arc(x, y, 1.52 * r + 1.3 * sin(3 * t), 0, tau);
    stroke("#cbfff488", 1.5);
    const g = c.createRadialGradient(x - .3 * r, y - .4 * r, 0, x, y, r);
    ["#ffffff", "#fff8be", "#ffcab7", "#b380e3", "#bdffff"].forEach((p, i) => g.addColorStop(i / 4, p));
    circle(x, y, r, g);
    circle(x - r * .32, y - r * .4, r * .24, "white");
    star(x + r * .85, y - r * .65, r * (.58 + .24 * sin(4 * t)), "#ffffed");
  }

  function puffer(x, y, r, t, facing = 1, tilt = 0, squash = 0, guarded = false) {
    const wave = sin(t * 10), flap = cos(t * 12);
    c.save();
    c.translate(x, y);
    if (guarded) {
      glow(0, 0, r * 2.4, "#affffabb");
      c.beginPath();
      c.arc(0, 0, r * 1.45, 0, tau);
      stroke("#f0ffed", 2);
    }
    c.scale(facing * r / 40 * (1 + squash), r / 40 * (1 - squash));
    c.rotate(tilt);
    c.beginPath();
    c.moveTo(-31, 0);
    c.bezierCurveTo(-68, -37, -65, -17, -57 + wave * 5, -4);
    c.bezierCurveTo(-68, 11, -60, 28, -31, 0);
    fill(fade(-14, 25, "#ffdb62", "#ff712a"), "#8f421e", 2);
    for (let i = 0; i < 12; i++) {
      const a = 1.08 + i * .36;
      c.beginPath();
      c.moveTo(cos(a - .11) * 34, sin(a - .11) * 32);
      c.quadraticCurveTo(cos(a) * 57, sin(a) * 54, cos(a + .16) * 33, sin(a + .16) * 31);
      fill("#ffad39", "#a55b27", 1.5);
    }
    oval(0, -1, 40, 38, fade(-39, 33, "#fff39e", "#ffc230", "#f1711c"));
    c.beginPath();
    c.moveTo(-37, 10);
    c.bezierCurveTo(-8, 24, 12, -10, 39, 6);
    c.bezierCurveTo(34, 43, -19, 51, -37, 10);
    fill(fade(4, 35, "#fffbe1", "#ffe2ae"));
    for (const [px, py, s] of [[-25,-11,4], [-14,-21,3], [-16,-5,3], [-30,-1,2], [-4,-28,2]]) {
      circle(px, py, s, "#e57621");
    }
    oval(-19, 12, 16, 9 + 2 * wave, fade(0, 26, "#ffb21c", "#f58416", "#ffd469"), -.48 + .22 * flap);
    oval(-13, -29, 13, 3, "#fff6aeae", -.4);
    oval(11, 7, 8, 4, "#ff8c62");
    oval(17, -11, 13.7, 15, "#fffdeb");
    oval(20, -11, 10.3, 11.8, "#19324b");
    circle(23, -15, 3.7, "#ffffff");
    circle(16, -7, 1.8, "#a7e7ef");
    c.beginPath();
    c.moveTo(22, 8);
    c.quadraticCurveTo(28, 15, 36, 7);
    stroke("#7e3d1a", 2.5);
    c.restore();
  }

  function jelly(x, y, r, t) {
    const pulse = sin(t * 4.5);
    c.save();
    c.translate(x, y);
    c.scale(r / 40, r / 40);
    glow(0, 4, 76, "#ff6199a4");
    for (let i = -3; i <= 3; i++) {
      const root = i * 9, len = 70 - Math.abs(i) * 8 + 5 * sin(t * 2 + i);
      c.beginPath();
      for (let j = 0; j <= 16; j++) {
        const u = j / 16, shift = 7 * sin(t * 3.5 + u * 10 + i) + 5 * i * u;
        c.lineTo(root + shift, 6 + len * u);
      }
      stroke(i % 2 ? "#f6a9e0" : "#be62c8", i % 2 ? 3 : 5);
      circle(root + 7 * sin(t * 3.5 + 10 + i) + i * 5, len + 6, 2.4, "#ffd6df");
    }
    c.scale(1 - .065 * pulse, 1 + .08 * pulse);
    c.beginPath();
    c.moveTo(-42, 10);
    c.bezierCurveTo(-41, -51, 39, -54, 42, 10);
    for (let i = 42; i > -42; i -= 14) c.quadraticCurveTo(i - 7, 23, i - 14, 10);
    fill(fade(-40, 14, "#ffd7dc", "#ff799f", "#e456a5", "#b74191"), "#ffb6da", 2);
    oval(-12, -26, 13, 4, "#fff5ee99", -.4);
    for (const sign of [-1, 1]) {
      oval(14 * sign, -2, 4, 5.5, "#401d4a");
      circle(14 * sign + .5, -4, 1.75, "#ffe8e8");
      oval(24 * sign, 5, 6, 2.9, "#ff9fae");
    }
    c.beginPath();
    c.moveTo(-5, 5);
    c.quadraticCurveTo(-1, .5, 5, 5);
    stroke("#6f2857", 2);
    c.restore();
  }

  function anemone(x, y, r, t, squash = 0) {
    c.save();
    c.translate(x, y);
    c.scale(r / 40 * (1 - squash), r / 40 * (1 + squash * .6));
    glow(0, 0, 68, "#73fbcc62");
    circle(0, 0, 33, "#0d697a");
    for (let i = 0; i < 20; i++) {
      const a = tau * i / 20 + .055 * sin(t * 3 + i);
      const d = 33 + 3 * cos(t * 2 + i);
      oval(cos(a) * 25, sin(a) * 25, 15, 6.5, i % 2 ? "#2ac3ae" : "#129ca7", a);
      circle(cos(a) * d, sin(a) * d, 5, i % 2 ? "#b7ffc7" : "#67e7cb");
    }
    circle(0, 0, 21, fade(-18, 21, "#19a59d", "#0b536e"));
    for (let i = 0; i < 10; i++) {
      const a = tau * i / 10 - .14 * sin(t * 2);
      oval(14 * cos(a), 14 * sin(a), 5.5, 3.1, "#7af1c7", a);
    }
    circle(0, 0, 8, "#083453");
    c.restore();
  }

  function sparkle(particles) {
    for (const p of particles) {
      if (p.age < 0) continue;
      const t = p.age, fade = Math.max(0, 1 - t / p.life);
      const x = p.x + p.vx * t + p.ax * t * t / 2, y = p.y + p.vy * t + p.ay * t * t / 2;
      const radius = p.size * Math.sqrt(fade);
      c.globalAlpha = Math.min(1, fade * 3);
      if (p.style === "sparks") {
        // Trace a short section of the ballistic path behind each hot tip.
        const trail = Math.min(.032, t), vx = p.vx + p.ax * t, vy = p.vy + p.ay * t;
        c.beginPath();
        c.moveTo(x - vx * trail, y - vy * trail);
        c.lineTo(x, y);
        stroke(p.color, radius * 1.45);
        circle(x, y, radius, "#fffad4");
      } else if (p.style === "bloom") {
        glow(x, y, radius * 3, p.color + "96");
        star(x, y, radius * 2.3, p.color);
      } else {
        c.globalAlpha *= .76;
        circle(x, y, radius * (1 + .6 * (1 - fade)), p.color);
      }
    }
    c.globalAlpha = 1;
  }

  function callToAction(label, y) {
    box(343, y + 5, 274, 68, 34, "#975525");
    box(343, y, 274, 68, 34, fade(y, y + 68, "#fff5ae", "#ffbe55"), "#fffdd3");
    type(label, W / 2, y + 33, 31, 228, "#402725");
  }
  // Squashing either shape about its center would open a gap at the impact point.
  // Shift only the drawing toward the contact while the shape springs back.
  function pressed(p) {
    const distance = p.r * Math.abs(p.squash);
    return [p.x + (p.pressX || 0) * distance, p.y + (p.pressY || 0) * distance];
  }
  function title(s, t) {
    glow(480, 290, 377, "#051b48c4");
    const gold = fade(71, 174, "#fffef5", "#fff6cf", "#ffc368");
    type("Glimmer Reef", 480, 119, 116, 761, gold, true);
    star(100, 80, 18 + 5 * sin(t * 3), "#fff6c4");
    star(862, 141, 14 + 5 * cos(t * 2), "#fff6c4");
    star(845, 112, 8, "#cffffc");
    for (let i = -2; i <= 2; i++) pearl(480 + 64 * i, 221 + 3 * sin(t * 2 + i), 16, t + i);
    type("Find all five pearls", 480, 275, 30, 321);
    callToAction("Dive in", 316);
    type("Tap or press Enter", 480, 425, 24, 277, "#d3edf5");
    const { player: a, hunter: b, bumps: [pad] } = s;
    anemone(...pressed(pad), pad.r, t, pad.squash);
    puffer(...pressed(a), a.r, t, 1, .07 * sin(t * 4), a.squash);
    jelly(b.x, b.y, b.r, t);
    sparkle(s.particles);
  }

  function arena(s, t) {
    const { player: a, hunter: b, pointer } = s;
    for (const [i, p] of s.pearls.entries()) if (!p.taken) pearl(p.x, p.y, p.r, t + i);
    for (const [i, p] of s.bumps.entries()) anemone(...pressed(p), p.r, t + i, p.squash);
    if (pointer) {
      c.beginPath();
      c.arc(pointer.x, pointer.y, 11, 0, tau);
      stroke("#ffffffa0", 2);
      circle(pointer.x, pointer.y, 2.5, "#fffddf");
    }
    jelly(b.x, b.y, b.r, t);
    const angle = .35 * Math.max(-1, Math.min(1, a.vy / 250));
    puffer(...pressed(a), a.r, t, a.facing, angle, a.squash, s.guard > 0);
    sparkle(s.particles);
    if (s.sting > 0) type("−3 s", Math.min(915, Math.max(45, a.x)), a.y < 133 ? a.y + 48 : a.y - 48, 32, 80, "#ffb496", true);
  }
  function hud(s) {
    const ink = "#031935dc";
    box(22, 16, 218, 51, 26, ink);
    for (let i = 0; i < 5; i++) {
      const x = 54 + i * 38;
      if (i < s.score) pearl(x, 42, 10, 0);
      else {
        c.beginPath();
        c.arc(x, 42, 10, 0, tau);
        stroke("#89b4c8", 2.6);
      }
    }
    box(412, 16, 136, 51, 26, ink);
    type(Math.max(0, s.left).toFixed(1) + "s", 480, 40, 31, 109, s.left < 5 ? "#ffac9c" : "#ffffff");
    box(720, 16, 218, 51, 26, ink);
    type("Dash", 776, 41, 24, 76, "#ffe7ab");
    box(822, 35, 90, 14, 7, "#344360");
    box(822, 35, 90 * (1 - s.charge), 14, 7, "#ffcf75");
  }
  function finish(s) {
    const won = s.scene === "won";
    c.fillStyle = "#00133375";
    c.fillRect(0, 0, W, H);
    box(218, 88, 524, 369, 38, "#061e3cec", "#366483");
    const msg = s.paused ? "Dive paused" : won ? "Reef aglow!" : "Time’s up";
    type(msg, 480, 168, 66, 451, won ? "#ffe89e" : "#edfcff", true);
    const stat = won ? "All five pearls in " + s.time.toFixed(1) + " seconds"
      : s.score + " of 5 pearls" + (s.paused ? "  ·  " + s.left.toFixed(1) + "s left" : "  ·  " + s.stings + (s.stings === 1 ? " sting" : " stings"));
    type(stat, 480, 238, 26, 463, "#d9fff8");
    callToAction(s.paused ? "Resume" : "Dive again", 284);
    const footer = s.paused ? "Tap or press P" : s.best && won ? "Best dive  " + s.best.toFixed(1) + "s" : "Tap or press Enter";
    type(footer, 480, 404, 24, 405, "#a5cbda");
  }
  function cast() {
    c.fillStyle = "#061933ad";
    c.fillRect(0, 0, W, H);
    const names = ["Puffer", "Jellyfish", "Anemone", "Pearl"];
    for (const [i, name] of names.entries()) {
      const y = 75 + i * 130;
      box(18, y - 60, 924, 118, 25, "#0c3557a6", "#35708a");
      type(name, 136, y, 31, 198);
      for (let j = 0; j < 5; j++) {
        const x = 305 + j * 139, t = j * .31;
        if (i === 0) puffer(x, y, 37, t, 1, sin(t * 5) * .28, j === 2 ? .26 : 0, j === 4);
        if (i === 1) jelly(x, y - 18, 32, t);
        if (i === 2) anemone(x, y, 40, t, j === 2 ? .28 : 0);
        if (i === 3) pearl(x, y, 22, t);
      }
    }
  }
  return (state, view, reduce) => {
    const t = reduce ? 0 : state.time;
    sea(t);
    if (view === "cast") return cast();
    if (view === "map") return arena(state, t);
    if (state.scene === "title") return title(state, t);
    arena(state, t);
    hud(state);
    if (state.scene !== "play" || state.paused) finish(state);
  };
};
