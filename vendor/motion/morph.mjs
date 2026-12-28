import { drawMorphButterfly } from "./butterfly.mjs";

// Measure before scaling to the movie. A small cutout in a large transparent
// file can disappear at card resolution. Read strips so the scratch canvas
// stays under a megapixel, even for the full 4096 px local copy.
function morphBounds(picture, width, height) {
  const scale = Math.min(1, 8192 / Math.max(width, height));
  const w = Math.max(1, Math.round(width*scale)), h = Math.max(1, Math.round(height*scale));
  const strip = Math.min(h, Math.floor(1048576 / w));
  const ctx = new OffscreenCanvas(w, strip).getContext("2d", { willReadFrequently:true });
  let left = w, right = 0, top = h, bottom = 0;
  for (let y = 0; y < h; y += strip) {
    const rows = Math.min(strip, h-y);
    ctx.clearRect(0, 0, w, rows);
    ctx.drawImage(picture, 0, -y, w, h);
    const pixels = ctx.getImageData(0, 0, w, rows).data;
    for (let row = 0; row < rows; row++) {
      const offset = 4*row*w + 3;
      let first = 0, last = w;
      while (first < w && !pixels[offset + 4*first]) first++;
      if (first === w) continue;
      while (!pixels[offset + 4*(last-1)]) last--;
      left = Math.min(left, first);
      right = Math.max(right, last);
      top = Math.min(top, y+row);
      bottom = y+row+1;
    }
  }
  if (!bottom) throw new Error("The image is fully transparent.");
  return [left*width/w, top*height/h, (right-left)*width/w, (bottom-top)*height/h];
}

// The caller owns the timeline. Build the artwork and routes once, then draw
// any point in one pass, including the two original, unpixelated endpoints.
export function makeMorph(width, height, { start, end, word, scatter = 83, seed = 1, color, mode = "morph", fit } = {}) {
  const { PI, sin, cos, min, max, floor, hypot } = Math, turn = 2 * PI;
  const scale = min(width, height) / 576, amount = scatter / 100;
  const sx = min(width / 1024, scale), sy = min(height / 576, 1.5*scale);
  const grainScale = min(scale, 1.25);
  const count = min(10500, max(1000, Math.round(10500*scale**1.3)));
  const clamp = x => min(1, max(0, x));
  const ease = x => x*x*(3 - 2*x);
  const smooth = (a, b, x) => ease(clamp((x-a)/(b-a)));
  const mix = (a, b, fraction) => a + (b-a)*fraction;
  const layer = () => new OffscreenCanvas(width, height).getContext("2d");
  function generator(key) {
    let state = Math.imul(key + 1, 0x9e3779b1);
    return () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
  }

  function lettering(ctx) {
    const text = word?.trim() || "BLOOM";
    ctx.font = '900 220px "DejaVu Sans", Arial, sans-serif';
    ctx.textAlign = "center";
    const m = ctx.measureText(text);
    const w = max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight);
    const h = max(1, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent);
    const fit = min(.82*width/(w+2), .47*height/(h+2));
    ctx.translate(width/2, height/2);
    ctx.scale(fit, fit);
    const x = (m.actualBoundingBoxLeft - m.actualBoundingBoxRight)/2;
    const y = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent)/2;
    const gold = ctx.createLinearGradient(0, -.51*h, 0, .52*h);
    ["#fffcde","#ffdc95","#ff9b55","#fe684b","#cc3a4a"].forEach((c, i) => gold.addColorStop(i/4, c));
    ctx.fillStyle = gold;
    ctx.fillText(text, x, y);
    ctx.save();
    ctx.globalCompositeOperation = "source-atop";
    const random = generator(995), step = min(1, 1.35/fit);
    const specks = min(14000, Math.round(w*h*.12/(step*step)));
    for (let i = 0; i < specks; i++) {
      ctx.globalAlpha = .07 + random()*.25;
      ctx.fillStyle = i % 2 ? "#fff5d4" : "#8d1732";
      ctx.fillRect((random()-.5)*w, (random()-.5)*h, step*(.2+2*random()), step*(.2+2*random()));
    }
    ctx.restore();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = "#fff1ba";
    ctx.strokeText(text, x, y);
  }

  // Read each image in a common square along a Hilbert curve. Matching the
  // ranks keeps nearby colors together, even across different aspect ratios.
  function order(x, y) {
    const unit = 2048 / max(width, height);
    x = floor(1024 + (x-width/2)*unit);
    y = floor(1024 + (y-height/2)*unit);
    let index = 0;
    for (let step = 1024; step; step >>= 1) {
      const a = x & step ? 1 : 0, b = y & step ? 1 : 0;
      index += step*step*((3*a)^b);
      if (!b) {
        if (a) { x = 2047-x; y = 2047-y; }
        const old = x;
        x = y;
        y = old;
      }
    }
    return index;
  }

  function subject(picture, first) {
    const ctx = layer();
    if (picture) {
      const pw = picture.naturalWidth || picture.width, ph = picture.naturalHeight || picture.height;
      const [x,y,w,h] = fit === "auto" ? morphBounds(picture, pw, ph) : [0,0,pw,ph];
      const margin = 58*scale;
      const zoom = min((width-2*margin)/w, (height-2*margin)/h);
      const dw = w*zoom, dh = h*zoom, dx = (width-dw)/2, dy = (height-dh)/2;
      ctx.imageSmoothingQuality = "high";
      // When enlarging a tiny cutout, filtering can sample transparent pixels
      // outside drawImage's source rectangle. Isolate those edges first.
      if (zoom > 1 && (w < pw || h < ph)) {
        const crop = new OffscreenCanvas(Math.ceil(w), Math.ceil(h));
        crop.getContext("2d").drawImage(picture, x, y, w, h, 0, 0, crop.width, crop.height);
        ctx.drawImage(crop, dx, dy, dw, dh);
      } else ctx.drawImage(picture, x, y, w, h, dx, dy, dw, dh);
    } else if (first) drawMorphButterfly(ctx, width, height, generator(335));
    else lettering(ctx);

    // Stratify by cumulative alpha so fine strokes and soft edges get their
    // share without creating any particles in transparent areas.
    const data = ctx.getImageData(0, 0, width, height).data;
    let total = 0;
    for (let i = 3; i < data.length; i += 4) total += data[i];
    if (!total) throw new Error(picture ? "The image is fully transparent." : "Use a word with visible letters.");
    const random = generator(seed*2 + Number(first)), grains = [];
    let j = 0, sum = data[3];
    for (let i = 0; i < count; i++) {
      const rank = total*(i + .12 + .76*random()) / count;
      while (sum < rank) {
        j += 4;
        sum += data[j+3];
      }
      const x = (j/4)%width + random(), y = floor(j/4/width) + random();
      grains.push({
        x, y, r: data[j], g: data[j+1], b: data[j+2], order: order(x,y),
        delay: random()*.095 + .12*x/width, size: .75 + 1.7*random(),
        angle: random()*turn, reach: .14 + .86*random()**1.9
      });
    }
    return { canvas: ctx.canvas, grains: grains.sort((a,b) => a.order-b.order) };
  }

  function halo(ctx, x, y, w, h, tint) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(w, h);
    const glow = ctx.createRadialGradient(0, 0, .01, 0, 0, 1);
    glow.addColorStop(0, tint);
    glow.addColorStop(1, tint.slice(0,7) + "00");
    ctx.fillStyle = glow;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  const from = subject(start, true), to = mode === "morph" ? subject(end, false) : null;
  const night = color ? null : layer(), glints = [];
  if (night) {
    night.fillStyle = "#060f19";
    night.fillRect(0, 0, width, height);
    halo(night, .55*width, .46*height, .61*width, .92*height, "#12354da6");
    halo(night, .26*width, .57*height, .43*width, .63*height, "#38244878");
    halo(night, .79*width, .09*height, .37*width, .55*height, "#07424878");
    const random = generator(5);
    for (let i = 0; i < 2400; i++) {
      const x = random()*width, y = random()*height, l = random(), size = scale*(l*1.4+.2);
      night.fillStyle = l > .6 ? "#94c7ef" : "#fff1a8";
      night.globalAlpha = .06 + .52*random()**4;
      night.fillRect(x, y, size, size);
      if (i < 105) glints.push({ x, y, phase: turn*l, size });
    }
  }
  const shine = new OffscreenCanvas(64,64).getContext("2d");
  halo(shine, 32, 32, 32, 32, "#ffb86368");
  const star = new Path2D("M0 -9 Q.4 -1 6 0 Q.45 1 0 9 Q-.5 1 -6 0 Q-.45 -1 0 -9");
  const raster = layer(), pixels = raster.createImageData(width, height), data = pixels.data;

  // Accumulate many small soft discs in one buffer. On a custom background
  // mix their own colors over it, so the grains remain visible even on white.
  function light(x, y, radius, alpha, r, g, b) {
    const left = max(0, floor(x-radius)), right = min(width-1, Math.ceil(x+radius));
    const top = max(0, floor(y-radius)), bottom = min(height-1, Math.ceil(y+radius));
    const sq = radius*radius, intensity = alpha/sq;
    for (let j = top; j <= bottom; j++) {
      const h = sq-(y-j)*(y-j);
      let k = (j*width+left)*4;
      for (let i = left; i <= right; i++, k += 4) {
        const power = (h-(x-i)*(x-i))*intensity;
        if (power <= 0) continue;
        if (night) {
          data[k] += power*r;
          data[k+1] += power*g;
          data[k+2] += power*b;
          data[k+3] = 255;
        } else {
          const a = power + data[k+3]*(1-power)/255;
          data[k] = mix(data[k], r, power/a);
          data[k+1] = mix(data[k+1], g, power/a);
          data[k+2] = mix(data[k+2], b, power/a);
          data[k+3] = a*255;
        }
      }
    }
  }

  return (ctx, progress) => {
    const u = clamp(mode === "gather" ? 1-progress : progress);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    if (night) {
      ctx.drawImage(night.canvas, 0, 0);
      ctx.fillStyle = "#ffc576";
      for (const { x, y, phase, size } of glints) {
        const k = .5 + .5*cos(2*turn*u+phase);
        ctx.globalAlpha = .14 + .7*k;
        ctx.beginPath();
        ctx.arc(x+6*scale*sin(turn*u+phase), y+5*scale*cos(turn*u+phase), .38*scale + .51*size*k, 0, turn);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, width, height);
    }
    if (u < .265) {
      ctx.globalAlpha = 1-smooth(.015, .265, u);
      ctx.drawImage(from.canvas, 0, 0);
    }
    if (to && u > .73) {
      ctx.globalAlpha = smooth(.73, .985, u);
      ctx.drawImage(to.canvas, 0, 0);
    }
    if (u <= 0 || u >= 1) {
      ctx.restore();
      return;
    }
    const visibility = to ? sin(PI*u)**.55 : smooth(0, .21, u);
    if (night) {
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = visibility * (to ? 1 : 1-smooth(.35,1,u));
      halo(ctx, width/2, height/2, .44*width, .38*height, "#fc622f19");
    }
    ctx.imageSmoothingQuality = "low";
    data.fill(0);
    for (let i = 0; i < count; i++) {
      const f = from.grains[i], d = to ? to.grains[i] : f;
      const z = clamp((u-f.delay)/(1-f.delay-(to ? d.delay : 0))), w = ease(z);
      const boost = sin(PI*z), dist = amount*(to ? boost : 1-(1-z)**2);
      const radius = f.reach*dist, twist = f.angle + 3.1*z;
      const side = (f.y-height/2)/scale*.01, wind = sin(side+f.x/scale*.009+4*z);
      const x = mix(f.x,d.x,w) + sx*(radius*(196*cos(twist)+118*wind) + dist*47*sin(turn*z+side));
      const y = mix(f.y,d.y,w) + sy*(radius*194*sin(twist) + dist*(67*cos(f.x/scale*.011+3*z)+42*wind));
      const twinkle = .67 + .33*cos(f.angle+24*z);
      const size = f.size*(.68+twinkle*.86)*(.94-.19*boost);
      const alpha = min(1, visibility*(.61+twinkle*.44)) * (to ? 1 : 1-smooth(.34,1,z));
      const r = min(255, mix(f.r,d.r,w)+boost*54);
      const g = min(255, mix(f.g,d.g,w)+boost*35);
      const b = min(255, mix(f.b,d.b,w)+boost*10);
      if (i % 11 === 0 && boost > .03) {
        const dx = boost*((d.x-f.x)*.065-20*sx*radius*sin(twist));
        const dy = boost*((d.y-f.y)*.065+20*sy*radius*cos(twist));
        const steps = min(42, 1+floor(hypot(dx,dy)));
        for (let j = 1; j < steps; j++) {
          const t = j/steps;
          light(x-t*dx, y-t*dy, max(.75,.88*grainScale), alpha*(1-t)*.48, r, g, b);
        }
      }
      light(x, y, max(.8,grainScale*max(.96,size*.779)), alpha, r, g, b);
      if (i % 37 === 0 && boost > .16) {
        const big = i % 333 === 0, length = (big ? 24 : 9)*grainScale;
        ctx.globalAlpha = boost*twinkle*alpha;
        ctx.drawImage(shine.canvas, x-length, y-length, 2*length, 2*length);
        if (big) {
          ctx.save();
          ctx.translate(x, y);
          const size = grainScale*(ctx.globalAlpha+.25);
          ctx.scale(size, size);
          ctx.fillStyle = "#fff4b9";
          ctx.fill(star);
          ctx.restore();
        }
      }
    }
    raster.putImageData(pixels, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(raster.canvas, 0, 0);
    ctx.restore();
  };
}
