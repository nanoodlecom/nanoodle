// A stream of illuminated threads. A particle travels along a particular
// thread, so its trail follows the moving current even at a bend.
export function makeCurrent(width, height, { density, random, overlay }) {
  const turn = 2 * Math.PI, { sin, cos } = Math;
  const s = Math.min(width, height) / 720;
  const between = (a, b) => a + (b - a) * random();
  // Keeping each group’s random sequence fixed preserves the pattern at lower densities.
  const sequence = (n, sample) => Array.from({ length: Math.round(n * 1.7) }, sample).slice(0, Math.round(n * density));
  const offset = between(-1, 1), bend = between(.1, 2.5);
  const filaments = sequence(86, () => ({
    layer: random() < .21 ? 1 : 0, z: between(-1, 1), weight: between(.28, 1.15), glint: between(0, turn)
  }));
  const motes = sequence(450, () => ({
    layer: random() < .21 ? 1 : 0, z: between(-1, 1), start: random(), laps: random() < .78 ? 1 : 2,
    glint: between(0, turn), radius: .45 + 1.65 * random() ** 3, tail: between(.004, .028), lift: random() ** 3
  }));
  const dust = sequence(157, () => ({ x:random(), y:random(), r:.4 + 1.2 * random() ** 3, angle:between(0, turn) }));
  const colors = ["#17acae", "#57f5e8", "#74b9ff", "#ae81ff", "#ff95ba"];
  // Small soft sprites keep both the glow and the number of gradients bounded.
  const spots = colors.map(color => {
    const canvas = new OffscreenCanvas(64, 64), g = canvas.getContext("2d");
    const light = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    light.addColorStop(0, "#edffff");
    light.addColorStop(.1, color);
    light.addColorStop(.35, color + "6b");
    light.addColorStop(1, color + "00");
    g.fillStyle = light;
    g.fillRect(0, 0, 64, 64);
    return canvas;
  });
  const sky = overlay ? null : new OffscreenCanvas(width, height);
  if (sky) {
    const g = sky.getContext("2d");
    const night = g.createLinearGradient(0, 0, width, height);
    night.addColorStop(0, "#041d2e");
    night.addColorStop(.43, "#070f24");
    night.addColorStop(1, "#210f32");
    g.fillStyle = night;
    g.fillRect(0, 0, width, height);
    g.globalAlpha = .16;
    g.drawImage(spots[0], -.69 * width, -.14 * height, width * 1.42, height * 1.65);
    g.drawImage(spots[3], .2 * width, -.58 * height, width * 1.35, height * 1.68);
  }

  function level(x, z, layer, a) {
    const sway = .5 * sin(a + bend);
    if (layer) return .61 + .18 * sin(5.3*x + 2.8 + offset - sway) + .075 * cos(a - 5*x)
      + z * (.075 + .062 * cos(8*x + a)) + .025 * sin(15*x + 3*z + a);
    const k = 7.1*x + offset + sway;
    const fan = .096 + .073 * sin(k + 1.3) + .034 * cos(11*x - a);
    return .56 + .146 * sin(k) + .095 * cos(4*x + a + bend) + z * fan
      + .045 * sin(11*x + 2*z - a) + .007 * sin(23*x - 5*z + a);
  }
  // Diffuse light has no fine edges. Blend its overlapping pools on a
  // smaller canvas, leaving the individual strands and motes at full size.
  const blend = overlay ? "screen" : "lighter";
  const haze = new OffscreenCanvas(Math.ceil(width/4), Math.ceil(height/4)), glow = haze.getContext("2d");
  glow.scale(haze.width/width, haze.height/height);
  glow.globalCompositeOperation = blend;
  glow.globalAlpha = overlay ? .064 : .14;

  // All threads use the same gradient. Sample it once, then reuse a single
  // transparent layer instead of stroking dozens of full-width paths.
  const threads = new OffscreenCanvas(width, height), pen = threads.getContext("2d");
  const gradient = (w, h) => {
    const g = pen.createLinearGradient(0, 0, w, h);
    colors.forEach((c,i) => g.addColorStop(i / 4, c));
    return g;
  };
  const light = gradient(width, height * .08);
  pen.fillStyle = gradient(width, 0);
  pen.fillRect(0, 0, width, 1);
  const ramp = new Uint32Array(pen.getImageData(0, 0, width, 1).data.buffer);
  const angle = .08 * height / width, stretch = 1 / (1 + angle*angle);
  const frame = pen.createImageData(width, height), rgba = new Uint32Array(frame.data.buffer);
  // Both the long threads and short tails run from left to right. Cover
  // one column at a time. A steeper strand intersects more rows; fractional
  // coverage at its top and bottom keeps both edges smooth.
  function strand(x0, y0, x1, y1, weight, opacity) {
    const pixels = frame.data, slope = (y1 - y0) / (x1 - x0);
    const radius = .5 * Math.max(1, weight) * Math.sqrt(1 + slope*slope);
    const alpha = 255 * opacity * Math.min(1, weight), end = Math.min(width, Math.round(x1));
    for (let x = Math.max(0, Math.round(x0)); x < end; x++) {
      const y = y1 + (x + .5 - x1)*slope;
      const color = ramp[Math.min(width - 1, Math.floor((x + angle*y)*stretch))];
      const top = y - radius, bottom = Math.min(y + radius, height);
      for (let row = Math.max(0, Math.floor(top)); row < bottom; row++) {
        const index = row*width + x, k = 4*index + 3, previous = pixels[k];
        const coverage = Math.min(row + 1, bottom) - Math.max(row, top);
        rgba[index] = color;
        // Screen has diminishing returns where bright strands overlap.
        pixels[k] = previous + alpha * coverage * (overlay ? 1 - .85*previous/255 : 1);
      }
    }
  }
  return (ctx, phase) => {
    const a = phase * turn;
    ctx.save();
    if (!overlay) ctx.drawImage(sky, 0, 0);
    ctx.globalCompositeOperation = blend;
    ctx.imageSmoothingQuality = "low";
    ctx.fillStyle = light;
    for (const d of dust) {
      const x = d.x * width + 13*s * sin(d.angle + a), y = d.y * height + 19*s * cos(d.angle + a);
      ctx.globalAlpha = .28 + .2 * sin(d.angle - a);
      ctx.beginPath(); ctx.arc(x, y, s*d.r, 0, turn); ctx.fill();
    }
    // Broad pools of light under the narrow filaments.
    glow.clearRect(0, 0, width, height);
    for (let i = 0; i <= 26; i++) {
      const u = i / 26, r = s * (116 + 38 * cos(12*u - a));
      glow.drawImage(spots[Math.round(u*4)], u*width - r, height*level(u, 0, 0, a) - r, 2*r, 2*r);
    }
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(haze, 0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    // Screen can only brighten. Paint the colored motes and strands directly
    // so they still move over white paper or a bright area in a photograph.
    if (overlay) ctx.globalCompositeOperation = "source-over";
    rgba.fill(0);
    for (const f of filaments) {
      const opacity = (.16 + .10 * sin(a + f.glint)) * (f.layer ? .55 : 1) / Math.sqrt(density);
      let y0 = height * level(0, f.z, f.layer, a);
      for (let i = 1; i <= 112; i++) {
        const y1 = height * level(i/112, f.z, f.layer, a);
        strand(width*(i-1)/112, y0, width*i/112, y1, f.weight*s, opacity);
        y0 = y1;
      }
    }
    for (const p of motes) {
      const u = p.start + p.laps * phase;
      const x = 1.22 * (u - Math.floor(u)) - .11;
      if (x < -.055 || x > 1.055) continue;
      const drift = p.lift * .13 * sin(a + p.glint);
      const y = height * (level(x, p.z, p.layer, a) + drift);
      const r = s * p.radius, bright = .6 + .37 * cos(3*a + p.glint);
      const tail = p.tail * (1 - p.lift);
      strand(width*(x-tail), height * (level(x-tail, p.z, p.layer, a) + drift), width*x, y, .85*r, .54*bright);
      ctx.globalAlpha = bright;
      ctx.drawImage(spots[Math.round(x*4)], width*x - 5*r, y - 5*r, 10*r, 10*r);
    }
    pen.putImageData(frame, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(threads, 0, 0);
    ctx.restore();
  };
}
