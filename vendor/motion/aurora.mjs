// Project a pair of folded sheets of light into the sky. Rays can cross in
// screen space, so the folds become brighter than the surrounding curtains.
export function makeAurora(width, height, { density, random, overlay }) {
  const { sin, cos, PI, ceil, floor, min, max, abs } = Math, turn = PI*2;
  const s = min(width, height)/720, shore = Math.round(height*.676), lake = height-shore;
  const a = random()*turn, b = random()*turn;
  const w = ceil(width*.77), h = ceil(shore*.52);
  const sheet = new OffscreenCanvas(w,h), rays = sheet.getContext("2d");
  const image = rays.createImageData(w,h), flux = new Float32Array(w*h*3);

  // Emission along one field line, from the green lower rim up to the
  // violet plume. The second sheet sits lower, behind the bright green arc.
  function spectrum(stops) {
    const colors = new Float32Array(3*257);
    let k = 0;
    for (let i = 0; i <= 256; i++) {
      while (stops[k+1][0] < i) k++;
      const lo = stops[k], hi = stops[k+1], f = (i-lo[0])/(hi[0]-lo[0]);
      for (let j = 0; j < 3; j++) colors[3*i+j] = lo[j+1]*(1-f)+hi[j+1]*f;
    }
    return colors;
  }
  const green = spectrum([[0,0,0,0],[15,3,22,16],[25,8,69,42],[35,40,254,121],[51,31,199,129],
    [75,10,110,85],[119,6,43,55],[170,23,11,50],[205,14,6,31],[256,0,0,0]]);
  const violet = spectrum([[0,0,0,0],[20,19,9,35],[32,135,68,206],[52,74,55,149],
    [72,30,61,130],[138,8,49,83],[201,3,9,29],[256,0,0,0]]);
  const grains = Float32Array.from({ length: 1024 }, () => random()**3);
  function noise(x) {
    const i = floor(x), u = x-i;
    return grains[i&1023]*(1-u) + grains[(i+1)&1023]*u;
  }

  // Integrate each projected segment across the pixels it covers. Partial
  // coverage keeps the narrowest folds from popping as they change direction.
  function curtain(t, far) {
    const colors = far ? violet : green, shift = far ? b : a;
    let end, hem, span;
    for (let k = -64; k <= 448; k++) {
      const u = k/384, p = u*12 + shift + .7*sin(t+shift);
      const x = w*(u + .059*sin(p) + .023*cos(2.22*p-t) + .008*sin(4*p+t));
      const y = h*((far ? .712-.186*u : .34+.26*u) + .121*cos(7*u+far*3.2+.74*cos(t+a))
        + .079*sin(p+1.3) + .025*sin(2.7*p-t) + .011*cos(6*p+t));
      const length = h*((far ? .56 : .94) + .16*sin(p+2*t) + .093*cos(2.6*p+b));
      if (k !== -64 && end !== x) {
        const left = max(0,min(x,end)), right = min(w,max(x,end));
        for (let i = floor(left); i < right; i++) {
          const low = max(i,left), high = min(i+1,right), f = ((low+high)/2-end)/(x-end);
          const v = (k+f-1)/384, q = v*(570+350*density)+8*sin(t+v*8)+2*cos(2*t-v*11);
          const bands = .66 + .23*sin(24*v+t+shift) + .14*cos(71*v-t) + .09*sin(137*v+3*t);
          const glow = (high-low)*bands*(.58+.46*density)*(.8+.73*noise(q))*(far ? .71 : 1);
          const edge = hem+(y-hem)*f, step = 256/(span+(length-span)*f);
          let row = min(h-1,floor(edge)), z = (edge-row)*step, n = 3*(row*w+i);
          for (; row >= 0 && z < 256; row--, n -= 3*w, z += step) {
            const m = 3*floor(z);
            flux[n] += glow*colors[m];
            flux[n+1] += glow*colors[m+1];
            flux[n+2] += glow*colors[m+2];
          }
        }
      }
      end = x; hem = y; span = length;
    }
  }

  function skyLight(t) {
    flux.fill(0);
    curtain(t, 1);
    curtain(t, 0);
    const px = image.data;
    // Fan the rays away from their vanishing point above the frame.
    for (let row = 0, i = 0; row < h; row++) {
      const stretch = 1/(1+.28*row/h);
      for (let j = 0; j < w; j++, i+=4) {
        const x = (j-.42*w)*stretch+.42*w, k = floor(x), f = x-k;
        const n = 3*(row*w+k), m = k+1 < w ? n+3 : n;
        const r = flux[n]*(1-f)+flux[m]*f;
        const g = flux[n+1]*(1-f)+flux[m+1]*f;
        const b = flux[n+2]*(1-f)+flux[m+2]*f;
        const power = max(r,g,b), haze = min(97,max(0,.22*(power-130)));
        const gain = (255-haze)/max(1,power);
        px[i] = r*gain+haze;
        px[i+1] = g*gain+haze;
        px[i+2] = b*gain+haze;
        px[i+3] = 354*power/(power+215);
      }
    }
    rays.putImageData(image,0,0);
  }

  const sky = overlay ? null : new OffscreenCanvas(width,shore);
  const ridge = overlay ? null : new OffscreenCanvas(width,shore);
  const stars = [], waves = [], flecks = [];
  if (sky) {
    const g = sky.getContext("2d");
    const dusk = g.createLinearGradient(0,0,0,shore);
    for (const [at,color] of [[0,"#02081b"],[.43,"#071532"],[.7,"#153854"],[.89,"#589ba7"],[1,"#d1c9ce"]])
      dusk.addColorStop(at,color);
    g.fillStyle = dusk;
    g.fillRect(0,0,width,shore);
    for (let i=0; i<1500; i++) {
      const x = width*random(), y = shore*random()**1.23;
      const r = s*(.45+1.1*random()**5);
      g.globalAlpha = .08+.62*random()**2;
      g.fillStyle = i%5 ? "#dcf4ff" : "#ffdbc8";
      g.fillRect(x,y,r,r);
      if (i < 86*density) stars.push({ x,y,phase:turn*i*.382 });
    }
    // Stack two ridges of rock and two of fir. Snow collects on the lit
    // faces of the high peaks and thins to exposed stone on the shaded side.
    const land = ridge.getContext("2d");
    for (const [l,color] of ["#203b64","#142745","#08182d","#030918"].entries()) {
      const crest = new Float32Array(width+1);
      const shade = land.createLinearGradient(0,shore*.57,0,shore);
      shade.addColorStop(0,color);
      shade.addColorStop(1,["#557993","#223e59","#102038","#040a16"][l]);
      land.fillStyle = shade;
      land.beginPath();
      land.moveTo(0,shore);
      for (let x=0; x<=width; x++) {
        const u=x/width, edge=abs(u-.5)*2, v=u+2.9*l;
        const stone = .076*noise(16*v)+.032*noise(48*v)+.017*noise(136*v)+.009*noise(363*v);
        const peak = max(0, .163-abs(u-.215+.19*l)*1.31, .18-abs(u-.71-.25*l)*.91);
        const line = l < 2 ? .916+.027*l - .117*edge - peak - stone
          : .935+.032*(l-2) - .14*edge**3 - .028*sin(12*u+l*3)*edge - stone*.24;
        crest[x] = line*shore;
        land.lineTo(x,crest[x]);
      }
      land.lineTo(width,shore);
      land.fill();
      if (l < 2) {
        land.save();
        land.clip();
        land.fillStyle = "#aeebff";
        for (let x=1; x<width; x++) {
          const y = crest[x], light = max(0,.854-y/shore);
          const depth = shore*light*(.12+.65*noise(x*.029)+random()*.17);
          const slope = crest[min(width,x+3)]-crest[max(0,x-3)];
          const tint = max(0,.19-.04*slope)/(l+1);
          for(let k=0; k<depth; k+=s) {
            const n = noise(x*.08+k*.067)+.68*noise(x*.16-k*.18);
            land.globalAlpha = min(.51,tint*(.44+n))*(1-k/depth);
            land.fillRect(x-.4*k+n*2*s,y+k,1.24,s);
          }
        }
        land.restore();
      } else {
        for (let x=0; x<width; x+=s*(1.4+4.8*random())) {
          const y=crest[floor(x)]+s, edge=abs(2*x/width-1);
          const size=s*(5+(l===2?15:76)*edge**5)*(.28+1.42*random());
          land.beginPath();
          for (const side of [-1,1]) {
            land.moveTo(x,y-size);
            for (let j=1; j<=12; j++) {
              const v = y-size+j*size/12, dx = side*(2+j)*size*(.006+.009*random());
              land.lineTo(x+dx,v);
              land.lineTo(x+.33*dx,v-size*.08);
            }
            land.lineTo(x,y+size*.06);
          }
          land.fill();
        }
      }
    }
    // A distant scattering of warm pinpoints gives the shore its scale.
    for (let i=0; i<14; i++) {
      const x=width*(.57+.18*random()), y=shore-s*(4+7*random());
      const light=land.createRadialGradient(x,y,0,x,y,4*s);
      light.addColorStop(0,"#ffd49044");
      light.addColorStop(1,"#f77b2100");
      land.fillStyle=light;
      land.fillRect(x-4*s,y-4*s,8*s,8*s);
      land.fillStyle="#ffd99e";
      land.fillRect(x,y,1.2*s,.86*s);
    }
    for(let i=0;i<650;i++) {
      const d=random();
      flecks.push({ x:width*random(), y:d*lake, len:s*(2+d*26*random()), phase:turn*random() });
    }
    for(let y=0; y<lake;) {
      const step=min(lake-y,1+floor(y/lake*s*1.2));
      waves.push({y, step, phase: turn*random()});
      y+=step;
    }
  }
  const stage = sky && new OffscreenCanvas(width,shore);
  return (ctx, phase) => {
    const t = turn*(phase-floor(phase));
    skyLight(t);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "low";
    if (overlay) ctx.drawImage(sheet,0,0,width,shore);
    else {
      const g=stage.getContext("2d");
      g.globalAlpha=1;
      g.drawImage(sky,0,0);
      g.fillStyle="#edfdff";
      for (const star of stars) {
        g.globalAlpha=.48+.42*sin(2*t+star.phase);
        g.fillRect(star.x+3*s*cos(t+star.phase),star.y+1.7*s*sin(t+star.phase),1.55*s,1.55*s);
      }
      g.globalAlpha=1;
      g.globalCompositeOperation="lighter";
      g.drawImage(sheet,0,0,width,shore);
      g.globalCompositeOperation="source-over";
      g.drawImage(ridge,0,0);
      ctx.drawImage(stage,0,0);
      ctx.fillStyle="#041029";
      ctx.fillRect(0,shore,width,lake);
      // Reflect the same frame, disturbing the sampled depth on each ripple.
      ctx.translate(0,shore);
      ctx.scale(1,-1);
      for (const {y,step,phase} of waves) {
        const d=y/lake, wave=sin(phase+2*t)+.7*cos(3*t+phase*3);
        const src=shore*(1-.932*d) - (1+6*d)*s*wave;
        const dx=width*(.014 + .008*d*wave);
        ctx.globalAlpha=(.82-.2*d)*(.91+.09*sin(3*t+phase));
        ctx.drawImage(stage,dx,src-2*step,width*.972,2*step,0,-y-step,width,step);
      }
      ctx.fillStyle = "#83cde8";
      for (const {x,y,len,phase} of flecks) {
        ctx.globalAlpha = .079*(.5+.5*sin(3*t+phase))**3;
        ctx.fillRect(x+len*cos(t+phase),-y,len,s);
      }
    }
    ctx.restore();
  };
}
