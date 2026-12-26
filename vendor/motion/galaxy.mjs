// Two winding arms seen obliquely. The dust lanes trace the density wave,
// while individual stars move through it, brightest at the crest.
export function makeGalaxy(width, height, { density, random, overlay }) {
  const { sin, cos, PI, exp, log, min, max, floor } = Math;
  const turn = 2 * PI, scale = min(width, height) / 720;
  const cx = width * .49, cy = height * .47, radius = .545 * max(width, height);
  const tilt = (width === height ? -.64 : width < height ? -1.14 : -.32) + .10 * (random() - .5);
  const c = cos(tilt), s = sin(tilt), flat = width === height ? .68 : .57;
  const origin = .28 + .47 * (random() - .5);
  const arm = r => origin + 3.82 * log((r + .125) / .9);
  const scatter = () => random() + random() + random() - 1.5;
  const unit = x => max(0, min(1, x));

  function project(r, a, z = 0) {
    const x = r*cos(a), y = r*sin(a), k = radius / (1 - .16*y);
    const b = flat*y + z;
    return { px: cx + k*(x*c - b*s), py: cy + k*(x*s + b*c), k };
  }

  // Paint gas once. The inverse projection here matches the orbits below.
  const sky = new OffscreenCanvas(width, height), g = sky.getContext("2d");
  const cloud = new OffscreenCanvas(Math.ceil(width/2), Math.ceil(height/2)), fog = cloud.getContext("2d");
  const grain = fog.createImageData(cloud.width, cloud.height);
  const grid = Float32Array.from({ length:4096 }, () => random() - .5);
  function noise(x, y) {
    const a = floor(x), b = floor(y), j = a + 64*b;
    let u = x-a, v = y-b;
    u *= u*(3-2*u); v *= v*(3-2*v);
    return (1-v) * ((1-u) * grid[j & 4095] + u * grid[(j+1) & 4095])
      + v * ((1-u) * grid[(j+64) & 4095] + u * grid[(j+65) & 4095]);
  }
  for (let j = 0, p = 0; j < cloud.height; j++) {
    const dy = ((j + .5) * height / cloud.height - cy) / radius;
    for (let i = 0; i < cloud.width; i++) {
      const dx = ((i + .5) * width / cloud.width - cx) / radius;
      const v = (dy*c - dx*s) / flat, perspective = 1 + .16*v;
      const x = (dx*c + dy*s) / perspective, y = v / perspective;
      const r = Math.sqrt(x*x + y*y);
      const f = noise(9*x,9*y) + .64*noise(22*x,22*y) + .42*noise(52*x,52*y)
        + .27*noise(114*x,114*y) + .17*noise(261*x,261*y);
      const theta = Math.atan2(y,x) - arm(r) + .4*f + .14*sin(14*r);
      const line = cos(2*theta + .32*sin(theta + r*3)), edge = unit((1.18 - r)*2.8);
      const dark = (.5 + .5*cos(2*theta+.7)) ** 21;
      const lane = 1 - .86 * dark * unit((r-.04)*9);
      const ribbon = (.5 + .5*line) ** 4 + .25 * (.5 + .5*cos(2*theta-1.35+f)) ** 12;
      const dust = edge * lane * (.17 + .83*ribbon) * max(.04,.72 + 1.1*f) * (.16 + .84*unit(5*r));
      const pink = max(0,noise(5*x,5*y) + .14) * ribbon * edge * (1 + f) * unit((r-.15)*5);
      const core = (.96*exp(-126*r*r) + .39*exp(-13*r*r)) * lane;
      const haze = 12*exp(-2*r*r) + 7*f;
      grain.data[p++] = 4 + haze + 55*dust + 136*pink + 224*core;
      grain.data[p++] = 6 + haze + 113*dust + 12*pink + 136*core;
      grain.data[p++] = 22 + haze + 218*dust + 46*pink + 68*core;
      grain.data[p++] = overlay ? 190*unit(1.7*dust + core + pink - .48) : 255;
    }
  }
  fog.putImageData(grain, 0, 0);
  g.drawImage(cloud, 0, 0, width, height);

  const colors = ["#94d6ff", "#627ffe", "#d2eaff", "#ff71bc", "#ffcc8a"];
  const lights = colors.map(color => {
    const light = new OffscreenCanvas(48,48), pen = light.getContext("2d");
    const halo = pen.createRadialGradient(24,24,0,24,24,24);
    halo.addColorStop(0, "#fffbec");
    halo.addColorStop(.085, color);
    halo.addColorStop(.23, color + "4a");
    halo.addColorStop(.56, color + "12");
    halo.addColorStop(1, color + "00");
    pen.fillStyle = halo;
    pen.fillRect(0,0,48,48);
    pen.fillStyle = "#fffbe0";
    pen.beginPath(); pen.arc(24,24,1.8,0,turn); pen.fill();
    return light;
  });
  const blend = overlay ? "source-over" : "lighter";
  g.globalCompositeOperation = blend;
  // Distant field and pinpoints embedded in each arm.
  for (let i = 0; i < 24000; i++) {
    const r = .04 + random() * .99;
    const a = arm(r) + PI*(i%2) + .42*scatter();
    const point = project(r, a, .036*scatter());
    const px = i < 2350 ? random()*width : point.px;
    const py = i < 2350 ? random()*height : point.py;
    const size = (.48 + 1.16*random()**6)*scale;
    g.globalAlpha = (.10 + .52*random()**2) * (i < 2350 ? 1 : unit((1.05-r)*3) * unit(.06 + (r-.08)*4));
    g.fillStyle = colors[r < .33 ? 4 : i%4];
    g.fillRect(px, py, size, size);
  }
  const knots = Array.from({ length:96 }, (_, i) => {
    const r = .15 + .86*i/96, a = arm(r) + PI*(i%2);
    const { px, py, k } = project(r, a);
    return { px, py, size:k*(.07 + .052*r), delay:13*r - 1.8*(i%2), sprite:lights[i%5 < 2 ? 3 : 0] };
  });
  // Density extends this list without re-rolling any of the earlier stars.
  const stars = Array.from({ length: Math.round(1400*density) }, (_, i) => {
    const r = .022 + random()*.98, wide = i%5 === 0;
    const a = arm(r) + PI*(i%2) + (wide ? .95 : .34)*scatter();
    const z = (wide ? .19 : .038)*scatter(), start = random();
    const color = r < .28 || random() < .1 ? 4 : floor(random()*4);
    return { r, a, z, start, color, size: .8 + 2.7*random()**5, speed: .34 + .48*(1-r) };
  });
  return (ctx, phase) => {
    ctx.save();
    ctx.imageSmoothingQuality = "low";
    ctx.drawImage(sky, 0, 0);
    ctx.globalCompositeOperation = blend;
    const core = 90*scale*(1 + .08*cos(turn*phase));
    ctx.globalAlpha = .6;
    ctx.drawImage(lights[4], cx-core, cy-core, 2*core, 2*core);
    // A soft wave of newly lit knots moves out along both arms.
    for (const { px, py, size, delay, sprite } of knots) {
      const glow = (.5 + .5*cos(turn*phase-delay))**4 * (overlay ? .07 : .15);
      if (glow < .001) continue;
      ctx.globalAlpha = glow;
      ctx.drawImage(sprite, px-size, py-size, 2*size, 2*size);
    }
    // A star fades fully at both ends of its arc so its reset is invisible.
    for (const star of stars) {
      const t = (phase + star.start) % 1, a = star.a + star.speed*(t-.5);
      const { px, py, k } = project(star.r, a, star.z);
      const size = star.size*scale*k/radius;
      ctx.globalAlpha = sin(PI*t)**1.7 * (.25 + .75*unit(4*star.r));
      if (star.size > 1.45) {
        ctx.drawImage(lights[star.color], px-5*size, py-5*size, 10*size, 10*size);
        if (star.size > 3.3) {
          ctx.drawImage(lights[star.color], px-6*size, py-scale, 12*size, 2*scale);
          ctx.drawImage(lights[star.color], px-scale, py-8*size, 2*scale, 16*size);
        }
      } else {
        ctx.fillStyle = colors[star.color];
        ctx.fillRect(px-size/2, py-size/2, size, size);
      }
    }
    ctx.restore();
  };
}
