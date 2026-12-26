// A spring wind across the lake. The landscape and flowering boughs are
// painted once. Only a few flecks of light and the loose petals move.
export function makePetals(width, height, { density, random, overlay }) {
  const { PI, cos, sin, abs, min, max } = Math, turn = 2 * PI;
  const scale = min(width, height) / 800, w = width / scale, h = height / scale;
  const between = (a, b) => a + (b - a) * random();
  const garden = overlay ? null : new OffscreenCanvas(width, height);
  const glints = [];

  // A notched petal catches the light at the lip. The dark fold keeps its
  // shape legible as it rolls edge-on, including over a white photograph.
  const leaf = new Path2D("M0 0C-11 -5 -22 -38 -5 -35L0 -31L4 -36C22 -39 13 -4 0 0Z");
  function petal(g, edge, heart) {
    const blush = g.createLinearGradient(-9, -33, 8, -1);
    blush.addColorStop(0, edge);
    blush.addColorStop(.82, heart);
    blush.addColorStop(1, "#bc355f");
    g.fillStyle = blush;
    g.fill(leaf);
    g.fillStyle = "#fff4df88";
    g.fill(new Path2D("M-9 -33Q-12 -21 -5 -11Q-10 -27 -4 -34Z"));
    g.fillStyle = "#ba295b42";
    g.fill(new Path2D("M0 0Q6 -10 5 -28Q10 -10 0 0Z"));
  }
  const dyes = [["#ffe6dc","#ed6183"],["#fff9ed","#ff95af"],["#ff97b4","#ce3b65"],["#fff5ee","#f490a4"]];
  const sprites = dyes.map(([edge, heart]) => {
    const cell = new OffscreenCanvas(64, 80), brush = cell.getContext("2d");
    brush.translate(32, 76);
    brush.scale(2, 2);
    petal(brush, edge, heart);
    return cell;
  });
  // Each layer has a fixed bank of seeds. Density reveals more of each
  // bank without changing the scenery or the flights already in view.
  const flights = [];
  for (const [count, size, spread] of [[69, 5, 5], [54, 11, 10], [22, 21, 15], [5, 38, 19]]) {
    const n = count * w * h / 960000;
    for (let i = 0; i < n * 1.7; i++) {
      const flight = {
        x: random(), age: random(), gust: between(0, turn), drift: between(.26, .64),
        size: between(size, size + spread), roll: between(0, turn), twist: between(0, turn),
        spin: random() < .36 ? -1 : 1, rate: 2 + Math.floor(3 * random()),
        cell: sprites[Math.floor(random() * sprites.length)]
      };
      if (i < n * density) flights.push(flight);
    }
  }

  if (garden) {
    const g = garden.getContext("2d");
    g.scale(scale, scale);
    const lake = .635 * h, sun = .706 * w, dawn = .337 * h;
    function wash(top, bottom, colors) {
      const brush = g.createLinearGradient(0, top, 0, bottom);
      colors.forEach((color, i) => brush.addColorStop(i / (colors.length - 1), color));
      return brush;
    }
    function polygon(color, ...points) {
      g.beginPath();
      points.forEach(([x, y]) => g.lineTo(x, y));
      g.fillStyle = color;
      g.fill();
    }
    function glow(x, y, rx, ry, color) {
      g.save();
      g.translate(x, y);
      g.scale(rx, ry);
      const haze = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      haze.addColorStop(0, color);
      haze.addColorStop(1, color.slice(0, 7) + "00");
      g.fillStyle = haze;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    }
    function dab(color, x, y, r) {
      g.fillStyle = color;
      g.beginPath();
      g.arc(x, y, r, 0, turn);
      g.fill();
    }

    // Thin cloud banks, a low sun and a deep bank of morning mist.
    g.fillStyle = wash(0, lake, ["#4397b5", "#92ced3", "#ffe9c5", "#ffbb94"]);
    g.fillRect(0, 0, w, h);
    glow(sun, dawn, 472, 405, "#fff1bcee");
    glow(sun, dawn, 148, 148, "#ffdd7bff");
    dab("#fffde5", sun, dawn, 44);
    for (let i = 0; i < 21; i++) {
      const x = random()*w, y = between(.16, .57)*h, r = between(17, 115);
      if (abs(x-sun) < 126 && abs(y-dawn) < 38) continue;
      for (let j = 0; j < 14; j++) {
        g.fillStyle = j < 8 ? "#fff8da37" : "#ffecd628";
        g.beginPath();
        g.ellipse(x+between(-r,r), y+between(-7,7), r*between(.3,1), between(.6,4.4), 0, 0, turn);
        g.fill();
      }
    }

    // An asymmetric snow line and broken radial gullies on a volcanic cone.
    const peak = .39*w, rise = min(.304*h, .423*w), summit = lake-rise;
    g.save();
    g.translate(peak, summit);
    g.scale(rise, rise);
    const outline = new Path2D();
    for (let i = -130; i <= 130; i++) {
      const y = abs(i/130), side = i < 0 ? -1 : 1;
      const x = .095 + .89*y + 1.18*y*y + .011*sin(.28*i) + .005*sin(.74*i);
      outline.lineTo(side*x, y);
      if (!i) {
        outline.lineTo(-.04,.004);
        outline.lineTo(-.01,-.004);
        outline.lineTo(.046,.006);
      }
    }
    g.fillStyle = wash(0, 1, ["#7e7788","#708ca6","#a6c0c7"]);
    g.fill(outline);
    g.clip(outline);
    polygon("#f4b395", [.04,0],[.72,1],[2.2,1],[1.9,.31],[.12,-.05]);
    // Abundant snow on the sunlit side, long fingers on the shaded face.
    g.beginPath();
    g.moveTo(-.72,-.06);
    g.lineTo(.72,-.06);
    for (let i = 44; i >= -44; i--) {
      const x = i*.014, y = .29 + .04*sin(22*x) + .122*abs(x) + between(-.037,.077);
      g.lineTo(x*(.7+y), y);
    }
    g.fillStyle = "#fff6dd";
    g.fill();
    polygon("#a4bed0",[-.57,-.02],[-.024,.008],[-.061,.154],[-.126,.24],[-.17,.32],[-.55,.422]);
    for (let i = 0; i < 72; i++) {
      const v = between(-1.6,1.6), top = between(.025,.34), length = between(.15,.41);
      const line = [];
      for (let j = 0; j <= 5; j++) {
        const y = top+j*length/5;
        line.push([v*(.036+y*.56+.38*y*y) + between(-.011,.011), y]);
      }
      const [x,y] = line[3];
      line.push([x+between(.01,.057),y], [line[1][0]+.012,line[1][1]]);
      const color = v < -.38 ? (i%3 ? "#f7f3e290" : "#52778f58")
        : (i%3 ? "#778ba255" : "#ffedd79a");
      polygon(color,...line);
    }
    g.restore();

    for (let layer = 0; layer < 4; layer++) {
      const offset = between(0, turn);
      g.fillStyle = ["#909cb2","#65899f","#477a86","#275866"][layer];
      g.beginPath();
      g.moveTo(-2, lake+1);
      for (let x = -2; x <= w+2; x += 2) {
        const u = x/w, edge = abs(2*u-1);
        const y = (layer*.032-.117 + .021*cos(10*u+offset) + .011*sin(25*u+layer)
          + .005*cos(52*u+offset) - .136*edge**2)*rise/.304;
        g.lineTo(x, lake+y+between(-1,1)*(1+layer));
      }
      g.lineTo(w+2, lake+1);
      g.fill();
      glow(sun, lake-(3-layer)*26, w*.81, 78, "#ffedc984");
    }
    glow(peak, lake-.164*h, .41*w, 18, "#fff5da8e");
    for (let i = 0; i < 5; i++) {
      const x = w*(.559 + .019*i), y = h*.367 + 9*sin(i*2.2);
      g.save();
      g.translate(x, y);
      const r = between(2.9, 5.6);
      polygon("#675465", [-r,-2],[-r*.4,-1],[0,0],[r*.4,-2],[r,-2.7],[0,1.6]);
      g.restore();
    }

    // The distant shore is mirrored in the water in short rippling strips.
    const mirror = new OffscreenCanvas(width, height);
    mirror.getContext("2d").drawImage(garden, 0, 0);
    g.fillStyle = wash(lake, h, ["#d2e2d5","#6dafba","#186d82"]);
    g.fillRect(0, lake, w, h-lake);
    g.globalAlpha = .36;
    for (let y = 0; y < h-lake; y+=3) {
      const drift = between(-1,1)*(2+y*.061);
      g.drawImage(mirror, 0, (lake-y-3)*scale, width, 3*scale, drift, lake+y, w, 3);
    }
    g.globalAlpha = 1;
    glow(sun, lake, w*.36, h*.48, "#ffe1acdc");
    g.fillStyle = "#fff6d4ca";
    g.fillRect(0, lake, w, 1.5);

    // Two low pine-covered points project in front of the mountain haze.
    for (const side of [1,-1]) {
      g.save();
      g.translate(side < 0 ? w : 0, lake+(side < 0 ? .044 : .075)*h);
      g.scale(side,1);
      const length = w * (side < 0 ? .156 : .289);
      for (let i = 0; i < length; i += 2) {
        const z = (1-i/length)**.89, r = z*between(8,38);
        const base = z*(47+12*cos(.047*i));
        g.fillStyle = "#21505b";
        g.fillRect(i,-base,3,base+1);
        g.fillStyle = "#2e637064";
        g.fillRect(i,1,2,base*.62);
        for (let j = 0; j < 4; j++) {
          const tip = -base-r + j*r*.16, wide = 1+r*(.08+.035*j);
          polygon("#21505b",[i,tip],[i+wide,tip+r*.46],[i-wide,tip+r*.46]);
        }
        if (random() < .19) {
          for (let j = 0; j < 14; j++) dab(j%3 ? "#de8888" : "#ffdac1",i+between(-12,12)*z,-base-r*.27+between(-7,6)*z,between(1,4)*z);
        }
      }
      g.fillStyle = "#ffefc2";
      g.fillRect(0,1,length,1.5);
      g.restore();
    }

    // Lacquered beams and their reflection at the water's edge.
    function gate() {
      for (const side of [-1,1]) {
        g.save();
        g.scale(side, 1);
        polygon("#b84235",[32,0],[43,0],[35,-95],[27,-95]);
        polygon("#f5884e",[32,0],[35,0],[29,-95],[27,-95]);
        polygon("#482f3c",[31,0],[44,0],[43,-12],[30,-12]);
        g.restore();
      }
      g.fillStyle = "#b84431";
      g.fillRect(-54,-73,108,6);
      g.fillRect(-4,-95,8,24);
      polygon("#df4e36",[-64,-96],[64,-96],[57,-84],[-57,-84]);
      polygon("#492f40",[-72,-104],[-50,-99],[0,-97],[50,-99],[72,-104],[66,-95],[34,-92],[-34,-92],[-66,-95]);
      g.fillStyle = "#ffd88c";
      g.fillRect(-54,-73,108,1.5);
    }
    const bank = .786*h, arch = .759*w;
    g.save();
    g.translate(arch,bank);
    gate();
    g.restore();
    mirror.getContext("2d").drawImage(garden, 0, 0);
    g.globalAlpha = .49;
    for (let i = 0; i < 93; i += 2) {
      const x = arch - 74;
      g.drawImage(mirror, x*scale,(bank-i/.88-2)*scale,148*scale,2.3*scale,x+between(-1,1)*(1+i*.078),bank+i,148,2);
    }
    g.globalAlpha = 1;

    for (let i = 0; i < 1650; i++) {
      const z = random(), x = random()*w, y = lake + (h-lake)*z;
      if (abs(x-arch) < 64 && y < bank) continue;
      const light = abs(x-sun) < between(13,52+z*92);
      g.fillStyle = light ? "#fff4bcbb" : random() < .5 ? "#cff9ee80" : "#39778538";
      g.fillRect(x, y, between(2,22)*(1+z), between(.42,1.5));
      if (light && random() < .29) glints.push([x, y, random()*turn]);
    }

    // Frame the lake with dark foliage, then paint the cherries over it.
    for (const side of [-1,1]) {
      g.save();
      g.translate(side < 0 ? 0 : w, h);
      g.scale(-side, -1);
      for (let j = 0; j < 4; j++) {
        const r = w * (side < 0 ? .32 : .21) * (1 - .14*j);
        const color = ["#427874","#266168","#194c5a","#1f3746"][j];
        for (let i = 0; i < 210; i++) {
          const x = random()*r;
          const y = h*(.175-.038*j)*(1-x/r)**1.5;
          const size = between(2,16);
          g.fillStyle = color;
          g.fillRect(x-size, 0, 2*size, y);
          dab(color, x, y, size);
          for (let k = 0; k < 5; k++)
            dab(i%4 ? color : "#bedd9a58", x+between(-size,size), y+between(0,17), between(.4,3.1));
        }
      }
      g.restore();
    }

    const flowers = dyes.map(([edge, heart]) => {
      const flower = new OffscreenCanvas(104, 104), b = flower.getContext("2d");
      b.translate(52,52);
      b.scale(1.2,1.2);
      for (let j = 0; j < 5; j++) {
        petal(b, edge, heart);
        b.rotate(turn/5);
      }
      for (let j = 0; j < 13; j++) {
        b.rotate(turn/13);
        const stem = j%2 ? 10 : 14;
        b.fillStyle = "#a22847";
        b.fillRect(0,0,.7,stem);
        b.fillStyle = "#ffdf80";
        b.fillRect(-.8,stem,2.2,2.2);
      }
      return flower;
    });
    const blossoms = [];
    function spray(x, y, angle, size) {
      const dx = x+size*cos(angle), dy = y+size*sin(angle);
      g.strokeStyle = "#562d40";
      g.lineWidth = 1.9;
      g.beginPath();
      g.moveTo(x,y);
      g.quadraticCurveTo(.36*x+.64*dx,y*.62+dy*.38,dx,dy);
      g.stroke();
      for (let i = 0; i < 10; i++) {
        const a = angle+between(-2.2,2.2), length = size*between(.07,.71);
        const u = dx+cos(a)*length, v = dy+sin(a)*length;
        g.lineWidth = .94;
        g.strokeStyle = "#893850";
        g.beginPath();
        g.moveTo(dx,dy);
        g.lineTo(u,v);
        g.stroke();
        if (i < 2) {
          g.save();
          g.translate(u,v);
          g.rotate(a);
          g.scale(size,size);
          g.fillStyle = i ? "#24444b" : "#bc525d";
          g.beginPath();
          g.moveTo(-.31,0);
          g.quadraticCurveTo(0,-.24,.41,-.04);
          g.quadraticCurveTo(.08,.15,-.31,0);
          g.fill();
          g.restore();
        } else if (i < 4) {
          dab("#ad3153", u, v, size*.083);
          dab("#ff9bab", u+1, v-1, size*.059);
        } else {
          const dye = i < 6 ? 2 : i < 8 ? 0 : random() < .55 ? 1 : 3;
          blossoms.push({ u, v, cell: flowers[dye], a, size: size * between(.42,1.04), face:between(.56,1) });
        }
      }
    }
    function limb(points, width, size) {
      const knots = points.map(([x,y])=>[x*w,y*h]), last = knots.length-1;
      const bark = [], sprays = [];
      for (let i = 0; i < last; i++) {
        const a = knots[max(0,i-1)], b = knots[i], c = knots[i+1], d = knots[min(last,i+2)];
        const point = t => b.map((v,k)=>v + t*t*(3-2*t)*(c[k]-v)
          + .32*t*(1-t)*((1-t)*(c[k]-a[k])-t*(d[k]-v)));
        for (let j = 0; j < (i === last - 1 ? 11 : 10); j++) {
          const t = j/10, [x,y] = point(t), [u,v] = point(t+.01);
          const angle = Math.atan2(v-y,u-x);
          const thick = width*(1-(i+t)/knots.length)**1.3 * (1+.039*cos(4*j+i));
          bark.push([x,y,thick*sin(angle),-thick*cos(angle)]);
        }
        const count = Math.ceil(Math.hypot(c[0]-b[0],c[1]-b[1])/43);
        for (let j = 0; j < count; j++) {
          const t = (j+random()) / count, side = (j+i)%2 ? -1 : 1;
          const lean = Math.atan2(c[1]-b[1],c[0]-b[0]);
          sprays.push([...point(t),lean+side*between(.36,1.41),size*between(.54,1.46)]);
        }
      }
      const band = (a,b,color) => {
        const edge = f => bark.map(([u,v,x,y])=>[u+x*f,v+y*f]);
        polygon(color,...edge(a),...edge(b).reverse());
      };
      band(-1,1,"#362739");
      band(.68,1,"#6a3945");
      band(.91,1,"#bb6762");
      for (const [x,y,dx,dy] of bark) {
        if (abs(dx)+abs(dy) > 6) polygon("#693d4d",[x,y],[x+.63*dx+1,y+.63*dy],[x+.49*dx,y+.49*dy]);
      }
      for (const args of sprays) spray(...args);
      const [x,y] = knots[0], [u,v] = knots[last];
      spray(u,v,Math.atan2(v-y,u-x),size);
    }
    limb([[-.05,.37],[.033,.241],[.072,.205],[.114,.132],[.181,.098],[.227,.103],[.316,.052],[.411,.046],[.51,-.01]], 34, 39);
    limb([[.013,.272],[.075,.262],[.138,.321],[.218,.348]], 10, 35);
    limb([[.103,.157],[.161,.185],[.206,.167],[.253,.184],[.301,.17]], 12, 29);
    limb([[.051,.23],[.021,.137],[.037,.047],[.091,-.03]], 17, 43);
    limb([[.221,.104],[.285,.139],[.339,.105],[.44,.13]], 6, 25);
    limb([[-.017,.814],[.045,.883],[.092,.921],[.137,.91]], 9, 35);
    limb([[1.04,-.013],[.953,.071],[.861,.106],[.805,.103],[.739,.165]], 19, 34);
    limb([[.928,.082],[.913,.168],[.94,.219],[.959,.32]], 9, 30);
    limb([[1.011,.933],[.958,.921],[.878,.964],[.744,.987]], 8, 33);
    for (const { u,v,cell,a,size,face } of blossoms) {
      g.save();
      g.translate(u,v);
      g.rotate(a);
      g.drawImage(cell,-size/2,-size*face/2,size,size*face);
      g.restore();
    }
  }

  return (ctx, phase) => {
    const t = phase - Math.floor(phase), angle = t*turn;
    ctx.save();
    if (garden) ctx.drawImage(garden, 0, 0);
    ctx.scale(scale, scale);
    ctx.fillStyle = "#fffde4";
    for (const [x, y, a] of glints) {
      ctx.globalAlpha = (.5+.5*cos(3*angle+a))**5;
      const u = x+5*sin(angle+a);
      ctx.fillRect(u-7,y-1,14,2);
      ctx.fillRect(u-1,y-4,2,8);
    }
    // Wrap beyond the edges. Shared wind, independent flutter and a
    // different falling speed across the turn keep each petal in flight.
    for (const { x, age, gust, drift, size, roll, twist, spin, rate, cell } of flights) {
      const life = (age+t)%1, sway = sin(2*angle+gust);
      const px = x + drift*life + (.032*sin(angle)+.027*sway + .012*cos(4*angle+roll));
      const py = life + .027*cos(angle+gust) + .023*sin(3*angle+roll);
      const tilt = cos(roll+angle*rate), r = size*(overlay ? 1.56 : 1.02);
      ctx.save();
      ctx.translate((px-Math.floor(px))*(w+136)-68, py*(h+278)-139);
      ctx.rotate(twist+spin*angle+.67*sway);
      ctx.globalAlpha = .67+.32*abs(tilt);
      ctx.transform(.17+.83*abs(tilt), 0, .17*sin(roll+rate*angle), 1, 0, 0);
      ctx.drawImage(cell,-r*.4,-r*.5,r*.8,r);
      ctx.restore();
    }
    ctx.restore();
  };
}
