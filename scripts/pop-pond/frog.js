// Draw 2D source for the frog in Pop Pond. The game moves the sprite between pads.
window.drawing = {
  width: 256, height: 224,
  clips: { idle: { frames: 6, seconds: 1.6 }, jump: { frames: 8, seconds: .96, loop: false } },
  draw(c, clip, t) {
    const jumping = clip === "jump", i = Math.floor(t * 8);
    const pose = (idle, ...frames) => jumping ? frames[i] : idle;
    const bounce = Math.sin(2 * Math.PI * t);
    const tall = pose(1 + .024 * bounce, .81, 1.03, 1, .98, 1, 1.05, .78, 1);
    const tilt = pose(0, -.04, -.20, -.15, -.04, .09, .15, .03, 0);
    const reach = pose(0, 0, .55, 1, 1, .84, .42, 0, 0);
    const ink = "#103c49", leaf = "#93ed56", mint = "#39bd79", white = "#ffffe7";
    c.lineJoin = c.lineCap = "round";
    function paint(fill, width) {
      if (fill) { c.fillStyle = fill; c.fill(); }
      if (width) { c.strokeStyle = ink; c.lineWidth = width; c.stroke(); }
    }
    function oval(x, y, w, h, fill, width, angle = 0) {
      c.beginPath();
      c.ellipse(x, y, w, h, angle, 0, 2 * Math.PI);
      paint(fill, width);
    }
    function path(d, fill, width) {
      const p = new Path2D(d);
      if (fill) { c.fillStyle = fill; c.fill(p); }
      if (width) { c.strokeStyle = ink; c.lineWidth = width; c.stroke(p); }
    }
    c.translate(126, 121);
    c.rotate(tilt);
    c.scale(1 + (1 - tall) * .32, tall);
    c.translate(0, 81 / tall - 81);
    // Springy back legs and webbed feet.
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side, 1);
      c.translate(42, 46);
      c.rotate(-.84 * reach);
      oval(12, 0, 23, 32, mint, 5, .65);
      oval(22, -9, 10, 13, leaf, 0, .6);
      path("M-6 17 Q12 10 32 18 C56 16 60 35 45 32 Q34 41 24 34 Q1 39 -6 33Z", leaf, 5);
      c.restore();
    }
    oval(1, 34, 54, 46, mint, 5);
    oval(10, 42, 37, 33, "#ffef99");
    // Wind catches the two tails of the scarf.
    c.save();
    c.translate(-42, 17);
    c.rotate(.06 * bounce + .35 * reach);
    path("M0 0 Q-29 -28 -63 -10 L-52 0 L-58 14 Q-34 3 -26 13 Q-18 20 0 10Z", "#ff603b", 5);
    path("M-46 -8 Q-25 -15 -12 -2 Q-26 -7 -46 -4", "#ffc559");
    c.restore();
    path("M-51 4 Q-14 16 52 3 Q67 22 28 30 Q22 41 14 36 Q-57 33 -51 4Z", "#ff6b39", 5);
    path("M-33 22 Q5 29 42 15 Q35 27 8 29Z", "#ffb742");
    // Front feet reach outward during flight.
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side, 1);
      c.translate(36, 26);
      c.rotate(-1.87 * reach);
      path("M-10 0 Q1 -7 11 3 L12 36 C28 50 12 58 6 53 Q-3 61 -9 54 C-21 57 -25 45 -11 37Z", leaf, 5);
      oval(3, 10, 6, 16, "#c2fa70");
      c.restore();
    }
    // One continuous silhouette around the eyes and cheeks.
    const face = "M-66 -38 C-82 -98 -16 -110 2 -74 C24 -111 83 -93 73 -37 C103 17 31 20 4 19 C-52 21 -97 5 -66 -38Z";
    path(face, leaf);
    path("M-70 -30 Q-52 23 75 -11 Q73 20 1 18 Q-87 19 -70 -30", mint);
    oval(6, -6, 51, 19, "#e3ff92");
    path(face, null, 6);
    oval(4, -53, 9, 4, "#ccff82");
    for (const x of [-31, 39]) {
      oval(x, -56, 29, 30, white, 4);
      if (!jumping && t === .5) {
        const y = -53;
        c.beginPath(); c.moveTo(x - 17, y); c.quadraticCurveTo(x, y - 21, x + 17, y);
        paint(null, 6);
      } else {
        const y = -54 - 5 * reach;
        oval(x + 6, y, 19, 23, ink);
        oval(x + 11, y + 11, 9, 6, "#206074", 0, -.32);
        oval(x + 1, y - 9, 7, 8, "white");
        oval(x + 13, y - 1, 3, 3, "white");
      }
    }
    for (const side of [-1, 1]) {
      oval(6 + 51 * side, -15, 13, 7, "#ff9785");
      oval(6 + 6 * side, -26, 2.5, 3, ink);
    }
    if (reach) {
      path("M-16 -13 Q4 -3 31 -14 Q23 9 9 9 Q-8 9 -16 -13", ink, 3);
      oval(9, 2, 10, 5, "#ff8693");
    } else path("M-17 -12 Q8 10 33 -13", null, 5);
  },
};
