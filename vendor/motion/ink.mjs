import { makeParticles } from "./particles.mjs";

// A sheet of paper records when the ink reaches each point. Only this mask
// and its wet edge are low resolution. The two pictures stay full size.
export function makeInk(width, height, {
  start, end, detail = 74, seed = 42, direction = "right", color = "#0a1320", fit = "cover"
} = {}) {
  const { abs, floor, hypot, max, min, round, sin } = Math;
  const layer = (w = width, h = height) => new OffscreenCanvas(w, h).getContext("2d");
  function picture(image, effect) {
    const g = layer();
    g.fillStyle = color;
    g.fillRect(0, 0, width, height);
    if (image) {
      const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
      const scale = (fit === "contain" ? min : max)(width/w, height/h);
      g.drawImage(image, (width-w*scale)/2, (height-h*scale)/2, w*scale, h*scale);
    } else {
      // Both examples are stills from frame 52 of a six-second particle loop.
      makeParticles(width, height, { effect, density:"medium", seed:1, cycles:1 }, false)(g, 52/144);
    }
    return g.canvas;
  }
  const before = picture(start, "petals"), after = picture(end, "aurora");

  function randomizer(state) {
    return () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }
  const ease = x => x*x*(3-2*x);
  const smooth = (a, b, x) => ease(max(0, min(1, (x-a)/(b-a))));
  const mix = (a, b, t) => a + (b-a)*t;
  const random = randomizer(seed+32);
  const grain = Float32Array.from({ length:65536 }, randomizer(seed));
  function noise(x, y) {
    const i = floor(x), j = floor(y), a = ease(x-i), b = ease(y-j);
    const row = (j & 255) << 8, next = ((j+1) & 255) << 8;
    const left = i & 255, right = (i+1) & 255;
    return mix(mix(grain[row+left], grain[row+right], a),
               mix(grain[next+left], grain[next+right], a), b) - .5;
  }

  // Keep the same grain and droplet positions in a preview and its export.
  const scale = min(512/max(width, height), Math.sqrt(512*288/(width*height)));
  const w = max(1, round(width*scale)), h = max(1, round(height*scale));
  const arrivals = new Float32Array(w*h), dye = new Float32Array(w*h);
  const amount = detail/100, bloom = direction === "center";
  const vertical = direction === "up" || direction === "down";
  const flip = direction === "left" || direction === "up";
  // Limit curvature on a short crossing so the far corners keep pace.
  const aspect = vertical ? width/height : height/width;
  const spread = min(1.56, aspect*16/9), radius = hypot(w,h)/2;
  let first = Infinity, last = -Infinity;
  for (let j = 0, k = 0; j < h; j++) {
    for (let i = 0; i < w; i++, k++) {
      const along = vertical ? j/h : i/w;
      const x = flip ? 1-along : along, y = vertical ? i/w : j/h;
      // Three overlapping pools advance together. Measure the single
      // central drop in pixels so its boundary stays round in every shape.
      const base = bloom ? hypot((x-.5)*w, (y-.5)*h)/radius
        : min(hypot(x-.09, (y-.57)*spread*.59),
              hypot(x-.54, (y-.21)*spread*.63)+.4,
              hypot(x-.74, (y-.79)*spread*.59)+.63);
      let wet = 0;
      if (amount) {
        const s = 2.3*x+.11*sin(y*7), t = y*1.61;
        const nx = s+.43*noise(t*3,s*3)+.12*noise(33+t*13,s*9);
        const ny = t+.44*noise(31+s*2,t*3)+.1*noise(3+t*9,s*12);
        let freq = 1.45, amplitude = .34;
        for (let octave = 0; octave < 7; octave++) {
          wet += amplitude*noise(nx*freq, ny*freq);
          amplitude *= .566;
          freq *= 2.11;
        }
        wet += .035*(random()-.5)+.057*sin(8*y+1.2*x);
      }
      // Anchor the bloom at its center even at maximum detail.
      const offset = amount*wet;
      const at = bloom ? base+max(-.65*base, offset*min(1, 3*base)) : base+offset;
      arrivals[k] = at;
      dye[k] = .4+.6*random();
      first = min(first, at);
      last = max(last, at);
    }
  }
  const drops = Array.from({ length:174 }, () => {
    const x = random(), y = random(), at = arrivals[floor(y*h)*w+floor(x*w)];
    const radius = (1+13*random()**3)*amount*min(width, height)/576;
    return { x:x*width, y:y*height, radius, at:at-.006-.08*random() };
  });

  const mask = layer(w,h), edge = layer(w,h), blend = layer();
  const alpha = mask.createImageData(w,h), rim = edge.createImageData(w,h);
  return (ctx, progress) => {
    if (progress <= 0 || progress >= 1) {
      ctx.drawImage(progress <= 0 ? before : after, 0, 0);
      return;
    }
    // Fit the entire fringe inside one pass, even on very rough paper.
    const front = mix(first-.053, last+.053, progress);
    const opacity = alpha.data, ink = rim.data;
    for (let i = 0, k = 0; i < arrivals.length; i++, k += 4) {
      const d = front-arrivals[i], distance = abs(d);
      opacity[k+3] = 255*smooth(-.008, .008, d);
      if (distance < .053) {
        const stain = (1-smooth(.009, .053, distance))*.64;
        const gold = 1-smooth(.001, .009, distance);
        ink[k] = 16+gold*239;
        ink[k+1] = 18+gold*(121+78*dye[i]);
        ink[k+2] = 32+gold*78;
        ink[k+3] = 255*max(stain*(.7+.3*dye[i]), gold);
      } else ink[k+3] = 0;
    }
    mask.putImageData(alpha, 0, 0);
    edge.putImageData(rim, 0, 0);
    blend.globalCompositeOperation = "copy";
    blend.drawImage(mask.canvas, 0, 0, width, height);
    blend.globalCompositeOperation = "source-over";
    const fade = smooth(.012,.126,progress)*smooth(.986,.878,progress);
    for (const drop of drops) {
      const t = front-drop.at;
      if (t <= 0 || t >= .124) continue;
      const r = fade*drop.radius*smooth(0,.05,t)*smooth(.124,.092,t);
      if (r <= .15) continue;
      blend.beginPath();
      blend.arc(drop.x, drop.y, r, 0, 2*Math.PI);
      blend.fill();
    }
    blend.globalCompositeOperation = "source-in";
    blend.drawImage(after, 0, 0);
    ctx.drawImage(before, 0, 0);
    ctx.drawImage(blend.canvas, 0, 0);
    ctx.save();
    ctx.globalAlpha *= fade;
    ctx.drawImage(edge.canvas, 0, 0, width, height);
    ctx.restore();
  };
}
