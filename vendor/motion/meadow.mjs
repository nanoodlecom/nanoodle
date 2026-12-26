// Dusk in a valley. The landscape stays still, the grass bends at its roots,
// and each insect follows its own closed path through the same breeze.
export function makeMeadow(width, height, { seed, density, random, overlay }) {
  const { PI, sin, cos } = Math, turn = 2 * PI;
  const scale = Math.min(width, height) / 720, w = width / scale, h = height / scale;
  const wind = turn * (seed % 97) / 97;
  const sky = overlay ? null : new OffscreenCanvas(width, height);
  const grasses = [];

  function lantern(blur) {
    const sprite = new OffscreenCanvas(96, 96), g = sprite.getContext("2d");
    const glow = g.createRadialGradient(48, 48, 0, 48, 48, 48);
    glow.addColorStop(0, blur ? "#ffef6aed" : "#ffffe1");
    glow.addColorStop(.065, blur ? "#ffea49cf" : "#ffff93");
    glow.addColorStop(.12, blur ? "#ffcb457f" : "#ffdb38b0");
    glow.addColorStop(.19, blur ? "#ffb23749" : "#ffac1474");
    glow.addColorStop(.4, "#ff940b30");
    glow.addColorStop(1, "#ff841000");
    g.fillStyle = glow;
    g.fillRect(0, 0, 96, 96);
    return sprite;
  }
  const clear = lantern(false), soft = lantern(true);
  // Consume a fixed number of samples so density leaves the landscape alone.
  const count = 151;
  const lights = Array.from({ length: Math.round(count*1.7) }, () => {
    const z = random()**2, near = z > .9;
    const x = w*(.5 + (random() < .5 ? -.5 : .5)*random()**.72);
    const y = h*(random() < .84 ? .59+.39*random() : .21+.44*random());
    return { x, y, z, r: near ? 53 : 10+30*z, sprite: near ? soft : clear,
      a: turn*random(), b: turn*random(), rate: 1+Math.floor(3*random()), drift: 16+49*random() };
  }).slice(0, Math.round(count*density));

  function clump(reach, side, edge) {
    const path = new Path2D();
    function blade(x0, y0, dx, dy, weight, tip = 0) {
      path.moveTo(x0, y0);
      path.quadraticCurveTo(x0+dx*.27-weight, y0+dy*.68, x0+dx-tip, y0+dy);
      if (tip) path.lineTo(x0+dx+tip, y0+dy);
      path.quadraticCurveTo(x0+dx*.27+weight, y0+dy*.68, x0, y0);
    }
    for (let b = 0; b < 11; b++)
      blade(30*random()-15, 0, (random()-.49)*reach*.93, -reach*(.2+.66*random()), 1+4*random());
    if (edge > .52 && random() < .58) {
      const dx = reach*(.45*random() - .22 - side*.16), dy = -reach*1.19;
      blade(0, 0, dx, dy, 1.72, .55);
      if (random() < .4) {
        for (let j = -5; j <= 5; j++) {
          const tx = dx + 4.3*j, ty = dy-21 + .42*j*j + random()*4;
          blade(dx, dy, tx-dx, ty-dy, .92);
          path.moveTo(tx+3, ty);
          path.ellipse(tx, ty, 3, 1.8, j*.09, 0, turn);
        }
      } else {
        blade(dx, dy, 38*dx/reach, -47, 1.6);
        for (let j = 0; j < 14; j++) {
          const sign = j % 2 ? 1 : -1, tx = dx + dx/reach*j*3, ty = dy-j*3;
          blade(tx, ty, sign*(11-.5*j) + dx/reach*5, -16, 2.8);
        }
      }
    }
    return path;
  }

  if (sky) {
    const g = sky.getContext("2d");
    g.scale(scale, scale);
    const dusk = g.createLinearGradient(0, 0, 0, h);
    for (const [at, color] of [[0,"#0a1238"],[.28,"#283e72"],[.5,"#735988"],[.68,"#eb8479"],[1,"#392c52"]])
      dusk.addColorStop(at, color);
    g.fillStyle = dusk;
    g.fillRect(0, 0, w, h);
    function haze(x, y, rx, ry, color) {
      g.save();
      g.translate(x, y);
      g.scale(rx, ry);
      const light = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      light.addColorStop(0, color);
      light.addColorStop(1, color.slice(0, 7) + "00");
      g.fillStyle = light;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    }
    haze(.29*w, .68*h, .56*w, .31*h, "#ffcb80ed");
    for (let j = 0; j < 9; j++) {
      const x = random()*w, y = h*(.43 + .2*random());
      for (let k = -4; k <= 4; k++) {
        const u = k*.024*w, v = 9*random() + .7*k;
        haze(x+u, y+v, .126*w, 10+.4*v, "#ffbe990c");
        haze(x+u, y+v-6, .09*w, 10+v, "#3932670a");
      }
    }
    for (let j = 0; j < 165; j++) {
      const x = random()*w, y = random()*.47;
      const size = .35 + 1.6*random()**4;
      g.fillStyle = "rgba(239,244,255," + (.45-y*.83) + ")";
      g.fillRect(x, y*h, size, size);
    }
    // The crescent sits outside the subject's flight path.
    g.save();
    g.translate(.823*w, .162*h);
    haze(0, 0, 90, 90, "#ccbfff23");
    haze(0, 0, 31, 31, "#ffe2b733");
    g.rotate(-.53);
    g.fillStyle = "#fff2d9";
    g.beginPath();
    g.arc(0, 0, 14, -.5*PI, .5*PI);
    g.bezierCurveTo(8, 10, 8, -10, 0, -14);
    g.fill();
    g.restore();

    // Receding tree lines and pools of valley mist.
    for (const [i, color] of ["#95577a","#593c6b","#302950","#151c3a","#0b132b"].entries()) {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x <= w+1; x++) {
        const u = x/w, edge = (2*u-1)**2;
        const ridge = .675 + .063*i - .12*edge + .028*sin(8*u+4*i) + .012*sin(19*u-3*i);
        const trees = sin(x*.05+i) + .45*sin(x*.138) + .31*cos(x*.231+i) + .41*random();
        g.lineTo(x, h*ridge - (1+i)*(.38+2.3*edge)*trees);
      }
      g.lineTo(w, h);
      g.fill();
      if (i < 3) haze(.34*w, (.7 + .06*i)*h, .56*w, .105*h, i ? "#bf7b933e" : "#ffac829f");
    }

    // Paint the low cover into the hills. Each taller foreground bank sways
    // around its roots, with extra room beyond the frame for the wind.
    for (const side of [-1, 1]) {
      const bank = new OffscreenCanvas(Math.ceil(width*.26 + height*.15), Math.ceil(height*.71));
      const anchor = side < 0 ? -.034*h : w + .034*h - bank.width/scale;
      const blades = bank.getContext("2d");
      blades.scale(scale, scale);
      blades.translate(-anchor, bank.height/scale);
      grasses.push({ bank, anchor, side, blades });
    }
    for (let layer = 0; layer < 2; layer++) {
      for (const { side, blades } of grasses) {
        for (let x = -24; x < w*.5; x += 11 + 14*random()) {
          const edge = Math.min(1, 1 - 2*x/w);
          const reach = h*(.045 + .32*edge**3) * (.51 + .75*random()) + 22;
          const brush = layer && x < .2*w ? blades : g;
          brush.save();
          brush.fillStyle = layer ? "#050b20" : "#15142f";
          brush.translate(side < 0 ? x : w-x, brush === g ? h+8 : 0);
          brush.fill(clump(reach, side, edge));
          brush.restore();
        }
      }
    }
  }

  return (ctx, phase) => {
    const t = turn*(phase - Math.floor(phase));
    ctx.save();
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    if (sky) ctx.drawImage(sky, 0, 0);
    ctx.scale(scale, scale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "low";
    for (const { bank, anchor, side } of grasses) {
      const wave = t + wind + side;
      ctx.save();
      ctx.translate(anchor, h + 8);
      ctx.transform(1, 0, .034*sin(wave) + .011*sin(2*wave+side), 1, 0, 0);
      ctx.drawImage(bank, 0, -bank.height/scale, bank.width/scale, bank.height/scale);
      ctx.restore();
    }
    for (const { x, y, z, r, sprite, a, b, rate, drift } of lights) {
      const u = x + drift*(.68*cos(t+a) + .24*sin(2*t+b) + .18*sin(t+wind));
      const v = y + drift*(.43*sin(t+b) + .19*cos(2*t+a));
      const pulse = .5 + .5*sin(rate*t + a);
      ctx.globalAlpha = (.1 + .9*pulse**1.4)*(.81+.19*z);
      ctx.drawImage(sprite, u-r, v-r, 2*r, 2*r);
    }
    ctx.restore();
  };
}
