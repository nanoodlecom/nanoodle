// Draw the sample at the output resolution so even fine wing markings stay
// sharp. The silhouette and the texture have their own fixed design seed.
export function drawMorphButterfly(target, width, height, random) {
  const { PI, sin, cos } = Math;
  const scale = Math.min(width / 664, height / 576);
  // Mask once per wing instead of clipping thousands of individual scales.
  const ctx = new OffscreenCanvas(width, height).getContext("2d");
  function stamp() {
    target.drawImage(ctx.canvas, 0, 0);
    ctx.save();
    ctx.resetTransform();
    ctx.clearRect(0, 0, width, height);
    ctx.restore();
  }
  function draw(path, fill, stroke, weight) {
    const outline = new Path2D(path);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill(outline);
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = weight;
      ctx.stroke(outline);
    }
  }
  function dot(x, y, rx, color, ry = rx, tilt = 0) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, tilt, 0, 2 * PI);
    ctx.fill();
  }

  function hindwing() {
    draw("M12 50 Q110 167 207 21 L229 15 L224 222 L13 229Z", "#141d36");
    draw("M18 58 Q97 166 206 14 Q174 112 105 117 Q46 113 18 58Z", "#46aabb");
    for (let k = 0; k < 13; k++) {
      const p = (k + .65) / 13;
      dot(36 + p*169, 66 + 60*sin(p*PI) - 21*p, 4.5, "#ffcb71", 7.7, PI*(.5-p)*.53);
    }
    draw("M128 115 Q167 165 163 203 Q142 158 115 139Z", "#52d3cc");
    dot(112, 63, 34, "#422440", 26, -.37);
    dot(112, 63, 29, "#ffd374", 21, -.37);
    dot(112, 63, 24, "#16253b", 17, -.37);
    dot(109, 63, 15, "#20abc0", 11, -.37);
    dot(108, 65, 8, "#101d34", 7);
    dot(102, 61, 3.3, "#e9ffff");
  }

  function forewing() {
    draw("M49 -80 Q168 -125 143 -74 Q139 -54 2 0 C149 -44 158 -16 148 7 L304 10 L325 -245 L180 -201 Q236 -81 49 -80Z", "#101831");
    draw("M7 -2 Q115 -86 125 -78 Q141 -50 8 -1 M53 -16 Q137 -41 150 -26 Q149 -7 39 -5", "#ff8943", "#8f2a28", 2);
    draw("M158 -122 Q219 -187 253 -177 Q248 -142 228 -116 Q219 -127 208 -114 Q187 -78 148 -67 Q172 -95 158 -122Z", "#68dbd1");
    draw("M163 -59 Q213 -110 222 -90 Q209 -47 177 -34Z M161 -35 Q188 -24 175 -12 L149 -9Z", "#4eacc1");
    for (let k = 0; k < 10; k++) {
      const u = k / 9;
      dot(268 - 91*u + 5*sin(u*PI), -184 + 165*u, 3.9 + 1.1*sin(u*PI), "#fff7cb", 7.6, .38 + .43*u);
    }
    for (const [x, y] of [[151,-98],[177,-120],[206,-145],[237,-167],[172,-53],[239,-94],[229,-67],[159,-16]])
      dot(x, y, 5.4, "#ffe4a0", 7.6, .66);
    draw("M2 5 Q79 -102 263 -184 M2 3 Q109 -65 211 -173 M34 -8 Q191 -45 243 -122 M78 -12 Q145 -27 228 -60 M133 -70 Q154 -116 128 -118 M120 -32 Q153 -12 145 14", null, "#28172d", 4.4);
  }

  const upper = "M4 0 C57 -72 201 -200 281 -199 C298 -182 255 -91 245 -55 Q236 -41 228 -41 Q221 -18 206 -21 Q196 -1 179 -7 Q164 7 148 1 Q125 17 96 8 Q66 24 4 5Z";
  const lower = "M7 -1 C65 -14 183 -43 211 19 Q224 39 204 56 Q212 75 185 92 Q184 119 154 122 C149 141 182 203 166 215 Q148 212 117 146 Q94 158 87 137 Q55 144 50 119 C26 89 15 51 7 -1Z";
  ctx.save();
  ctx.translate(width / 2, height / 2 - 2*scale);
  ctx.scale(scale, scale);
  ctx.lineCap = ctx.lineJoin = "round";
  for (const wing of [-1, 1]) {
    ctx.save();
    ctx.scale(wing, 1);
    for (const outline of [lower, upper]) {
      const back = outline === lower;
      ctx.save();
      const gradient = ctx.createRadialGradient(10, 0, 0, 10, 0, back ? 216 : 330);
      const tones = back ? ["#fff08d","#ffbc52","#d6412c","#462650","#10182d"]
        : ["#ffeeca","#f6b752","#f75a2f","#9e2247","#30264a"];
      tones.forEach((color, i) => gradient.addColorStop(i / 4, color));
      ctx.fillStyle = gradient;
      ctx.fillRect(0, -230, 320, 460);
      ctx.lineWidth = 1.3;
      for (let i = 0; i < 115; i++) {
        const angle = back ? .02 + 1.42*random() : -.97 + .97*random(), length = back ? 260 : 365;
        ctx.strokeStyle = i % 4 ? "#60283c39" : "#f7ffa766";
        ctx.beginPath();
        ctx.moveTo(6, 0);
        ctx.lineTo(6 + length*cos(angle), length*sin(angle));
        ctx.stroke();
      }
      if (back) hindwing();
      else forewing();
      for (let i = 0; i < 10500; i++) {
        ctx.fillStyle = i % 4 ? "#4209273a" : "#fff5c769";
        ctx.fillRect(random()*290, random()*(back ? 218 : -210), .5 + random()*1.5, .5 + random()*1.5);
      }
      ctx.globalCompositeOperation = "destination-in";
      draw(outline, "#fff");
      ctx.restore();
      draw(outline, null, "#102541", 4.8);
      draw(outline, null, "#ffdd8d", 1.25);
      stamp();
    }
    draw("M2 -21 Q16 -62 44 -81 M6 -2 Q37 -10 69 -1 M30 7 Q73 5 137 16 M8 5 Q30 70 74 119", null, "#522231", 2.5);
    draw("M2 -19 Q16 -62 44 -81", null, "#efa677", 1.6);
    dot(44, -81, 2.7, "#ffeab4", 5.4, .69);
    dot(13, -7, 8, "#182237", 27, .39);
    stamp();
    ctx.restore();
  }
  dot(0, 22, 7, "#dda057", 48);
  dot(0, 18, 5, "#192339", 46);
  dot(0, -3, 11, "#0b1933", 29);
  dot(-2, -7, 2, "#ffd17a", 17);
  dot(0, -29, 7, "#ffbd67");
  dot(0, -29, 6, "#1c2540");
  target.drawImage(ctx.canvas, 0, 0);
  ctx.restore();
}
