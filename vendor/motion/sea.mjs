// A whole turn of the current brings every blade and speck back to its start.
export function drawSea(ctx, width, height, phase) {
  const { sin, cos, PI } = Math, t = 2 * PI * (phase - Math.floor(phase));
  const s = Math.min(width, height) / 1000, w = width / s, h = height / s;
  const part = n => n - Math.floor(n);
  ctx.save();
  ctx.scale(s, s);
  const water = ctx.createLinearGradient(0, 0, 0, h);
  water.addColorStop(0, '#11647b');
  water.addColorStop(.48, '#073350');
  water.addColorStop(1, '#030c25');
  ctx.fillStyle = water;
  ctx.fillRect(0, 0, w, h);
  const sun = ctx.createRadialGradient(.29*w, -.08*h, 0, .29*w, -.08*h, .73*h);
  sun.addColorStop(0, '#85ffe8bc');
  sun.addColorStop(.35, '#18d2c450');
  sun.addColorStop(1, '#06a8cb00');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, w, h);

  // Shafts of refracted light fan out from just above the surface.
  for (let i = 0; i < 20; i++) {
    const x = (.06 + .57 * part(i * .618) + .012 * sin(t + i)) * w;
    const reach = .44 + .52 * part(i * .417), spread = 17 + 79 * part(i * .338);
    ctx.save();
    ctx.transform(spread, 0, (x - .17*w + .025*h*sin(t + i)) * reach, h*reach, x, 0);
    const shaft = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    shaft.addColorStop(0, '#99fff12a');
    shaft.addColorStop(.55, '#8affed0b');
    shaft.addColorStop(1, '#8affed00');
    ctx.fillStyle = shaft;
    ctx.fillRect(-1, 0, 2, 1);
    ctx.restore();
  }

  // A few silhouettes overlap at the edges, leaving the middle open.
  for (const side of [-1, 1]) {
    ctx.save();
    if (side < 0) { ctx.translate(w, 0); ctx.scale(-1, 1); }
    for (let i = 0; i < 28; i++) {
      const d = part((i + side) * .7549), x = d * w * .39;
      const rise = (1 - d) ** 2 * h * (.12 + .34 * part(i * .21 + side * .12)) + 17;
      const lean = rise * (.13 + .13 * sin(i + t)), bend = rise * .26 * sin(i*4 + t);
      ctx.fillStyle = i < 14 ? '#082b43a3' : '#03142cce';
      ctx.beginPath();
      ctx.moveTo(x - 12, h);
      ctx.bezierCurveTo(x + bend, h - rise*.5, x + lean - bend - 28, h - rise*.75, x + lean, h - rise);
      ctx.bezierCurveTo(x + lean - bend + 12, h - rise*.74, x + bend + 25, h - rise*.5, x + 12, h);
      ctx.fill();
    }
    ctx.restore();
  }
  const alpha = ctx.globalAlpha;
  for (let i = 0; i < 290; i++) {
    const z = part(i * .41421), r = .55 + 2.7 * z ** 5;
    const x = w * part(i * .618034) + 29 * z * sin(t + i);
    const y = h * part(i * .324718 + .07 * sin(i*2.3)) + 44 * z * cos(t + i * 13);
    ctx.fillStyle = '#b5fff3';
    ctx.globalAlpha = alpha * (.16 + .43 * z) * (.72 + .28 * cos(2*t + i));
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2*PI);
    ctx.fill();
    if (z > .92) {
      const light = ctx.createRadialGradient(x, y, 0, x, y, 6*r);
      light.addColorStop(0, '#b8fff780');
      light.addColorStop(1, '#a7eaea00');
      ctx.fillStyle = light;
      ctx.fillRect(x-6*r, y-6*r, 12*r, 12*r);
    }
  }
  ctx.restore();
}

// Jelly seen slightly from above. The filaments follow the rim with a delay
// that grows towards the tips, carrying the contraction through the water.
export function drawJelly(ctx, size, phase) {
  const { sin, cos, PI } = Math, turn = 2*PI, t = turn * (phase - Math.floor(phase));
  const squeeze = a => (.5 - .5*cos(a + .56*(1-cos(a)))) ** 1.4;
  const radius = a => 396 - 97 * squeeze(a);
  const p = squeeze(t), r = radius(t), lip = -104 + 19*p, top = -399 - 94*p;
  const rim = a => lip + r * .215 * sin(a) + 6 * cos(24*a) + 3 * sin(5*a + t);
  ctx.save();
  ctx.scale(size / 1000, size / 1000);
  ctx.lineCap = ctx.lineJoin = 'round';
  function stroke(path, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(path);
  }
  // Faint trail copies keep the silhouette and omit the finer anatomy.
  const trail = ctx.globalAlpha < .35;
  if (!trail) {
    const glow = ctx.createRadialGradient(0, lip, r*.2, 0, lip, r*1.48);
    glow.addColorStop(0, '#a4eaff48');
    glow.addColorStop(.56, '#5ac9ff36');
    glow.addColorStop(1, '#468cff00');
    ctx.fillStyle = glow;
    ctx.fillRect(-610, -720, 1220, 1230);
  }

  for (let i = 0; i < 58; i += trail ? 3 : 1) {
    const a = turn*i/58, length = 301 + 208 * cos(i * 5.21);
    const strand = new Path2D(), base = rim(a), along = cos(a);
    for (let j = 0; j <= 24; j += trail ? 3 : 1) {
      const u = j/24, d = length*u, q = t - .006*d;
      const x = (radius(q)*.55 + r*.45)*along*(1 - .31*u) + d*(.14*sin(q+a) + .055*cos(q*2+i) + .018*sin(q*5+i));
      strand.lineTo(x, base + d);
    }
    stroke(strand, i%3 ? '#9cedff87' : '#f6caffbc', i%3 ? 1.35 : 2.8);
  }

  // Four folded oral arms. Follow both sides of the rippled membrane.
  const veil = ctx.createLinearGradient(0, lip-36, 0, 484);
  veil.addColorStop(0, '#d2fffb00');
  veil.addColorStop(.2, '#d2fffba1');
  veil.addColorStop(.44, '#88cfff79');
  veil.addColorStop(.83, '#e2aeff70');
  veil.addColorStop(1, '#a9e6ff00');
  for (let i = 0; i < 4; i++) {
    const arm = new Path2D(), a = turn*i/4 + .36, length = 565 + 47*sin(a);
    for (let j = 0; j <= 144; j += trail ? 3 : 1) {
      const u = 1 - Math.abs(j/72-1), q = t - u*5 + a, fold = 2*t - 17*u + 5*a;
      const x = cos(a)*(48 + u*85) + 27*sin(q) + 13*sin(2*q) + 52*u*sin(t-3*u);
      const wide = (24 + 11*sin(fold) + 7*cos(fold*3)) * (1 - u**3) * Math.min(1, u*10);
      arm.lineTo(x + (j <= 72 ? 1 : -1)*wide, lip - 32 + u*length + 8*sin(fold*2));
    }
    ctx.fillStyle = veil;
    ctx.fill(arm);
    if (!trail) stroke(arm, veil, 5);
    stroke(arm, '#e0fbffbb', 1.5);
  }

  const bell = new Path2D();
  bell.moveTo(-r, rim(PI));
  bell.bezierCurveTo(-r*1.05, lip - 211, -r*.59, top, 0, top);
  bell.bezierCurveTo(r*.59, top, r*1.05, lip - 211, r, rim(0));
  const fringe = new Path2D();
  for (let i = 0; i <= 240; i++) {
    const a = turn*i/240, x = r*cos(a), y = rim(a);
    fringe.lineTo(x, y);
    if (i <= 120) bell.lineTo(x, y);
  }
  if (trail) {
    ctx.fillStyle = '#7bbff4aa';
    ctx.fill(bell);
    stroke(bell, '#ddfffc', 4);
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.clip(bell);
  ctx.translate(0, lip);
  ctx.scale(r, lip - top);
  const skin = ctx.createRadialGradient(-.13, -.2, 0, 0, 0, 1.06);
  skin.addColorStop(0, '#645dc074');
  skin.addColorStop(.62, '#7bbff4aa');
  skin.addColorStop(.91, '#7be9e6c7');
  skin.addColorStop(1, '#d0fff9eb');
  ctx.fillStyle = skin;
  ctx.fillRect(-1.1, -1.1, 2.2, 1.5);
  ctx.restore();
  stroke(bell, '#79eeff32', 21);
  stroke(bell, '#ddfffc', 4);
  stroke(fringe, '#a6fcff36', 19);
  stroke(fringe, '#dafffcce', 4);

  const hub = lip + .44 * (top - lip);
  for (let i = 0; i < 48; i++) {
    const a = turn*i/48, x = r*cos(a), y = rim(a), canal = new Path2D();
    canal.moveTo(x*.075, hub + 16*sin(a));
    const arch = .35 * (lip-top) * (1-sin(a));
    canal.bezierCurveTo(x*.57, hub + 56*sin(a) - arch, x*.93, y - arch*.6, x, y);
    stroke(canal, i%3 ? '#dafaff55' : '#eafff699', i%3 ? 1.65 : 3.1);
    ctx.beginPath();
    ctx.arc(x, y, i%3 ? 3 : 6, 0, turn);
    ctx.fillStyle = '#ecffffdd';
    ctx.fill();
  }
  ctx.translate(0, hub);
  ctx.scale(r/396, .77 - .12*p);
  ctx.rotate(.45 + .08*sin(t));
  for (let i = 0; i < 4; i++) {
    ctx.rotate(PI/2);
    const petal = new Path2D();
    petal.moveTo(-14,-34);
    petal.bezierCurveTo(-83,-63,-64,-149,-8,-152);
    petal.bezierCurveTo(55,-159,73,-73,15,-32);
    stroke(petal, '#d79bf62c', 48);
    stroke(petal, '#ffc7fcbe', 22);
    stroke(petal, '#fff6e9', 6);
  }
  ctx.restore();
}
