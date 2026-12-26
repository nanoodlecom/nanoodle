// A long exposure above the mountains. The pole stays put while short arcs
// pass through the sky, each at a different point in its exposure.
export function makeStars(width, height, { density, random, overlay }) {
  const { PI, cos, sin, floor, max, min, exp } = Math;
  const scale = min(width, height) / 800, w = width / scale, h = height / scale;
  const cx = .29 * w, cy = .31 * h, turn = 2 * PI;
  const unit = x => max(0, min(1, x));
  const colors = ["#94baff", "#bbcaff", "#8cddff", "#e2eaff", "#dab7ff", "#ffc598"];
  // Choose the landscape before the count, so changing density preserves it.
  const grid = Float32Array.from({ length:4096 }, () => random() - .5);
  const stars = Array.from({ length: Math.round(320 * density) }, (_, i) => {
    const x = random() * w, y = random() * h, light = random() ** 3;
    // Scatter extra arcs close to the pole, where a uniform field looks empty.
    const near = i % 4 === 0, r = near ? 22 + random() * 198 : Math.hypot(x - cx, y - cy);
    const angle = near ? random() * turn : Math.atan2(y - cy, x - cx);
    const tail = min(.65, 220 / r) * (.075 + .8 * random() ** 2);
    return { r, angle, tail, light, offset: random(), color: colors[floor(random() * colors.length)] };
  });

  const sky = overlay ? null : new OffscreenCanvas(width, height);
  if (sky) {
    const ctx = sky.getContext("2d");
    ctx.scale(scale, scale);
    const night = ctx.createLinearGradient(0, 0, 0, h);
    for (const [at, color] of [[0,"#060921"],[.46,"#16183d"],[.72,"#39234e"],[.86,"#864565"],[.96,"#efa675"]])
      night.addColorStop(at, color);
    ctx.fillStyle = night;
    ctx.fillRect(0, 0, w, h);

    // Layer the same noise at several scales. The pale band and its dark
    // central rift share the same bends. Only this soft layer is half size.
    const smooth = t => t * t * (3 - 2 * t);
    function noise(x, y) {
      const a = floor(x), b = floor(y), k = a + b * 64;
      const u = smooth(x - a), v = smooth(y - b);
      return (1-v) * ((1-u) * grid[k & 4095] + u * grid[(k+1) & 4095])
        + v * ((1-u) * grid[(k+64) & 4095] + u * grid[(k+65) & 4095]);
    }
    const cloud = new OffscreenCanvas(width / 2, height / 2), fog = cloud.getContext("2d");
    const pixels = fog.createImageData(cloud.width, cloud.height);
    for (let j = 0, i = 0; j < cloud.height; j++) {
      const y = j / cloud.height;
      for (let k = 0; k < cloud.width; k++) {
        const x = k / cloud.width, a = k / 61, b = j / 61;
        const f = noise(a,b) + .53 * noise(2*a,2*b) + .29 * noise(5*a,5*b) + .15 * noise(12*a,12*b) + .09 * noise(32*a,32*b);
        const d = x - .63 - .39*y - .08*sin(4*y) + .12*f;
        const band = exp(-34*d*d) + .85*exp(-260*d*d) - .83*exp(-2000*d*d);
        const light = max(0, .57 + f) * (band + .32*exp(-9*((x-.18)**2 + (y-.28)**2)));
        pixels.data[i++] = (36 + 66*y) * light;
        pixels.data[i++] = (70 - 36*y) * light;
        pixels.data[i++] = (139 - 61*y) * light;
        pixels.data[i++] = 255;
      }
    }
    fog.putImageData(pixels, 0, 0);
    ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(cloud, 0, 0, w, h);
    for (let i = 0; i < 1900 * density; i++) {
      const x = random()*w, y = random()*h, size = .45 + random()**5 * 1.3;
      ctx.fillStyle = colors[i % colors.length];
      ctx.globalAlpha = .12 + .54 * random();
      ctx.fillRect(x, y, size, size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    for (const [i, color] of ["#48294a","#261c39","#110f25","#070a19"].entries()) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0,h);
      for (let x = 0; x <= w+2; x += 2) {
        const y = .86 + i*.045 - .38*(x/w-.54)**2;
        const rise = 61*noise(x/101,i) + 23*noise(x/23,i+10) + 7*noise(x/5,i+20);
        ctx.lineTo(x, y*h + rise);
      }
      ctx.lineTo(w,h);
      ctx.fill();
    }
  }

  return (ctx, phase) => {
    ctx.save();
    if (sky) ctx.drawImage(sky, 0, 0);
    ctx.scale(scale, scale);
    ctx.lineCap = "round";
    const pulse = .75 + .25*cos(turn*phase);
    const guide = ctx.createRadialGradient(cx,cy,0,cx,cy,23);
    guide.addColorStop(0, "#fcfaff");
    guide.addColorStop(.1, "#9edbffc8");
    guide.addColorStop(.33, "#74aaff3c");
    guide.addColorStop(1, "#568aff00");
    ctx.globalAlpha = pulse;
    ctx.fillStyle = guide;
    ctx.fillRect(cx-23, cy-23, 46, 46);
    ctx.fillStyle = "#f7fbff";
    ctx.fillRect(cx-.47, cy-9*pulse, .94, 18*pulse);
    ctx.fillRect(cx-6*pulse, cy-.47, 12*pulse, .94);
    for (const { r, angle, offset, tail, light, color } of stars) {
      // Let the shutter close before the head returns, rather than making
      // the heavens turn a full circle in a few seconds.
      const t = (phase + offset) % 1, a = angle + (t - .5)*.47;
      const x = cx + r*cos(a), y = cy + r*sin(a);
      const u = cx + r*cos(a-tail), v = cy + r*sin(a-tail);
      const fade = sin(PI*t) ** 1.5 * (sky ? unit((.765 - max(y,v)/h)*9) : 1);
      if (fade < .01) continue;
      const tailColor = ctx.createLinearGradient(u,v,x,y);
      tailColor.addColorStop(0, color + "00");
      tailColor.addColorStop(.86, color + "b0");
      tailColor.addColorStop(1, color);
      ctx.globalAlpha = fade * (.53 + .47*light);
      ctx.lineWidth = .62 + 1.09*light;
      ctx.strokeStyle = tailColor;
      ctx.beginPath();
      ctx.arc(cx,cy,r,a-tail,a);
      ctx.stroke();
      if (light > .63) {
        const halo = ctx.createRadialGradient(x,y,0,x,y,11);
        halo.addColorStop(0, color + "a2");
        halo.addColorStop(.24, color + "33");
        halo.addColorStop(1, color + "00");
        ctx.fillStyle = halo;
        ctx.fillRect(x-11,y-11,22,22);
      }
      ctx.fillStyle = "#f5faff";
      ctx.beginPath();
      ctx.arc(x,y,.68 + 1.14*light,0,turn);
      ctx.fill();
    }
    ctx.restore();
  };
}
