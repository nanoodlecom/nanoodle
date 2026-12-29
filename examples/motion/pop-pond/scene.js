// Coordinates are in the pond's 960 × 540 drawing space.
export function pond(canvas, frog) {
  const { width, height } = canvas;
  const back = document.createElement("canvas");
  back.width = width;
  back.height = height;
  let c = back.getContext("2d");
  const { PI, sin, cos } = Math;
  function oval(x, y, w, h, fill, angle = 0) {
    c.beginPath();
    c.ellipse(x, y, w, h, angle, 0, 2 * PI);
    c.fillStyle = fill;
    c.fill();
  }
  function fill(d, color) {
    c.fillStyle = color;
    c.fill(new Path2D(d));
  }
  function wash(start, end, colors) {
    const g = c.createLinearGradient(0, start, 0, end);
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
    return g;
  }
  function sparkle(x, y, r, color) {
    c.save();
    c.translate(x, y);
    c.scale(r * .77, r);
    fill("M0 -1 Q.1 -.1 1 0 Q.1 .1 0 1 Q-.1 .1 -1 0 Q-.1 -.1 0 -1", color);
    c.restore();
  }
  function bloom(x, y, size) {
    c.save();
    c.translate(x, y);
    c.scale(size, size);
    for (const i of [-2, -1, 0, 1, 2]) {
      c.save();
      c.rotate(i * .57);
      fill("M0 0 Q-25 -14 0 -39 Q25 -14 0 0", wash(-39, 0, ["#fff6cf", "#ff97b2", "#ff6097"]));
      c.restore();
    }
    oval(0, -4, 13, 7, "#ffca3d");
    oval(0, -7, 10, 4, "#fff78c");
    for (const i of [-1, 1]) oval(16 * i, 0, 19, 6, "#ff9baf", -i * .25);
    c.restore();
  }
  function pad(x, y, scale, angle) {
    c.save();
    c.translate(x, y);
    c.scale(scale, scale * .28);
    c.rotate(angle);
    const shape = "M44 31 L94 116 A150 150 0 1 1 143 48Z";
    c.translate(0, 38);
    fill(shape, "#126761");
    c.translate(0, -21);
    fill(shape, "#4caa51");
    c.translate(0, -17);
    fill(shape, wash(-150, 138, ["#e2fa62", "#9cde44", "#70ca49"]));
    for (let i = 0; i < 8; i++) {
      if (i !== 1) fill("M0 0 Q97 -14 138 0 Q85 -2 0 0", "#55ab52aa");
      c.rotate(PI / 4);
    }
    oval(-93, -66, 26, 13, "#fcff9d", -.8);
    oval(-118, -25, 10, 8, "#fcff9d");
    c.restore();
  }

  // Paint the landscape once, including the distant shore and foreground reeds.
  c.fillStyle = wash(0, 293, ["#50d5f2", "#abf4ed", "#fff3ac"]);
  c.fillRect(0, 0, width, 300);
  for (const [x, y, scale] of [[142, 79, 1.1], [673, 142, .63], [895, 63, .86], [343, 179, .42]]) {
    for (const [a, b, r] of [[-57, 0, 27], [-15, -15, 49], [38, -7, 37], [76, 2, 19]]) {
      oval(x + a * scale, y + b * scale, r * scale, r * .79 * scale, "#fffde3");
    }
    oval(x + 1, y + 11 * scale, 104 * scale, 13 * scale, "#fffde3");
  }
  fill("M0 165 Q120 100 270 212 Q408 177 541 257 Q682 152 792 190 Q881 97 960 117 V300 H0Z", "#85dac0");
  fill("M0 184 Q94 151 182 218 Q274 193 358 260 Q480 239 578 274 Q754 207 813 219 Q912 145 960 167 V300 H0Z", "#51c8ad");
  for (let i = 0; i <= 30; i++) {
    const y = 288 - 32 * (cos(i * .21) ** 4 + .32 * sin(i * 2));
    oval(32 * i, y, 48, 42, i % 3 ? "#208e84" : "#32ad88");
    oval(32 * i, y - 26, 24, 13, "#ffffff2b", -.28);
  }
  c.fillStyle = wash(282, height, ["#99f7ca", "#35d9ca", "#18bfc4", "#088eaa"]);
  c.fillRect(0, 282, width, height - 282);
  for (let i = 1; i < 60; i++) {
    oval((i * 277) % width, 282 + i * 4 + 11 * sin(i), 9 + 38 * (1 + sin(7 * i)), 2.5, i % 4 ? "#ffffff44" : "#027b974f");
  }
  pad(147, 316, .35, 2);
  pad(798, 321, .39, 1);
  bloom(805, 310, .69);
  pad(512, 527, .6, 2);
  bloom(497, 508, 1.07);
  for (const side of [0, 1]) {
    c.save();
    if (side) { c.translate(width, 0); c.scale(-1, 1); }
    for (let i = 0; i < 7; i++) {
      c.save();
      c.translate(11 * i - 8, 355 + 12 * sin(i));
      c.rotate(.12 * i - .25);
      const length = 110 + 70 * sin(i * 2 + side);
      if (i === 1 || i === 4) {
        c.fillStyle = "#176c62";
        c.fillRect(-4, -length, 8, length);
        oval(0, -length, 13, 34, "#934d3b");
        oval(5, -length - 10, 4, 17, "#ffb755");
      } else oval(0, -length / 2, 14, length * .57, i % 2 ? "#67ca56" : "#24a166");
      c.restore();
    }
    pad(24, 353, .64, side + 2);
    if (!side) bloom(62, 342, .83);
    for (let i = 0; i < 10; i++) {
      const a = .22 * i - .52;
      oval(15 + 75 * sin(a), 573 - 80 * cos(a), 27, 104 + 38 * cos(i * 3 + side), ["#096473", "#0a8076", "#24ae7b"][i % 3], a);
    }
    bloom(94, 543, 1.53);
    c.restore();
  }
  c = canvas.getContext("2d");
  function bubble(x, y, r) {
    const glass = c.createRadialGradient(x, y, 0, x, y, r);
    glass.addColorStop(0, "#f4fcff0a");
    glass.addColorStop(.66, "#fdffff42");
    glass.addColorStop(.92, "#8de6ffcc");
    glass.addColorStop(1, "#ffb3f5");
    oval(x, y, r, r, glass);
    c.strokeStyle = "#fff";
    c.lineWidth = 4;
    c.stroke();
    c.lineCap = "round";
    for (const [start, end, color, w] of [[.38, 1.1, "#ff9de0", .1], [1.2, 2.1, "#fff278", .085], [3.68, 4.53, "#fff", .14]]) {
      c.beginPath();
      c.arc(x, y, r * .82, start, end);
      c.strokeStyle = color;
      c.lineWidth = r * w;
      c.stroke();
    }
    oval(x - r * .75, y - 1, r * .069, r * .105, "white");
    sparkle(x + r * .74, y - r * .6, 18, "white");
  }
  function firefly(x, y, time) {
    const glow = c.createRadialGradient(x, y, 10, x, y, 72);
    glow.addColorStop(0, "#fffc94");
    glow.addColorStop(1, "#fff49c00");
    oval(x, y, 72, 72, glow);
    for (const side of [-1, 1]) {
      oval(x + side * 21, y - 8, 9, 19, "#fcfff6", side * (.75 + .28 * sin(time * 24)));
      oval(x + side * 15, y + 7, 7, 12, "#fffeed", side * 1.76);
    }
    oval(x, y, 18, 20, "#924323");
    oval(x, y, 15, 17, "#ffbd20");
    oval(x, y - 5, 14, 11, "#ffe947");
    for (const side of [-1, 1]) oval(x + side * 6, y, 2.5, 4, "#513025");
    oval(x - 5, y - 10, 4, 2, "#fffdea", -.25);
  }

  return (clock, progress, caught, reduced) => {
    const t = reduced ? 0 : clock;
    c.drawImage(back, 0, 0);
    for (let i = 0; i < 13; i++) {
      sparkle((273 * i + 60) % width, 302 + (37 * i) % 231, 5 + 5 * sin(i * 7 + t * 3), "#fffcd4");
    }
    const u = Math.max(0, Math.min(1, (progress - .08) / .72));
    const p = reduced ? +(progress >= .5) : u;
    const lift = reduced ? 0 : 4 * p * (1 - p);
    const x = 225 + 510 * p;
    const feet = 419 + 3 * sin(3 * t);
    for (const at of [225, 735]) {
      oval(at, 435, 173, 36, "#108b91aa");
      oval(at, 454, 131, 25, "#07677d4d");
      pad(at, feet, 1.11, at === 225 ? .13 : 2.06);
    }
    oval(x, feet, 38 + 49 * (1 - lift), 10 + 7 * (1 - lift), "#18675355");
    if (progress < 0) {
      bubble(480, 240 + 8 * sin(3 * t), 65 + 4 * cos(4 * t));
    } else if (!reduced && progress < .67) {
      c.save();
      const k = progress / .67;
      c.globalAlpha = 1 - k * k;
      for (let i = 0; i < 16; i++) {
        const a = PI * i / 8, r = 73 + (95 + 40 * (i % 3)) * Math.sqrt(k);
        const bx = 480 + r * cos(a), by = 240 + r * sin(a) + 87 * k * k;
        if (i % 2) sparkle(bx, by, 24 - 14 * k, "#fffde7");
        else oval(bx, by, 7, 18 - 10 * k, i % 4 ? "#ff97bb" : "#fff362", a - PI / 2);
      }
      c.restore();
    }
    if (!caught) firefly(480, 96 + 6 * sin(t * 4), t);
    const jumping = !reduced && progress >= 0 && progress < 1;
    const clip = frog.clips.find(clip => clip.name === "jump");
    frog.draw(c, jumping ? "jump" : "idle", jumping ? progress * clip.seconds : t, x - 128, feet - 204 - 170 * lift);
    if (caught) {
      firefly(x + 98, feet - 154 - 170 * lift, t);
      sparkle(x + 144, feet - 180 - 170 * lift, 17, "#fffce4");
    }
  };
}
