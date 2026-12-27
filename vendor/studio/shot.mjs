// A fixed product on a tabletop. Coordinates are right-handed, y up and z
// out of the face. The path is authored. The duration and distribution of
// travel along that path come from the trained showcase clock.
import { clamp, color, numeric, oneOf } from "./ui.mjs";
import { sampleClock, positionFraction } from "./timing/clock.mjs";
import { roomSettings } from "./rooms.mjs";

const rad = Math.PI / 180;
const formats = { square:[768,768], wide:[1280,720], tall:[720,1280] };

export function settings(data, rooms) {
  const p = data || {};
  return {
    ...roomSettings(p, rooms),
    object: oneOf(p.object, ["box", "frame", "book"]),
    format: oneOf(p.format, Object.keys(formats)),
    role: oneOf(p.role, ["settle", "glide", "pickup"]),
    from: oneOf(p.from, ["left", "right"]),
    row: numeric(p.row, 0, 511, 11),
    turn: numeric(p.turn, 12, 55, 30),
    pitch: numeric(p.pitch, 5, 24, 12),
    dolly: numeric(p.dolly, 80, 120, 90),
    paper: color(p.paper, "#e9dfd0"), edge:color(p.edge, "#473932")
  };
}

function pose(seat, distance) {
  const { from, turn, pitch, dolly } = seat;
  // A logarithmic spiral at fixed elevation has length proportional to the
  // change in its radius. Invert it so the clock really controls distance.
  const u = dolly === 1 ? distance : Math.log1p((dolly - 1) * distance) / Math.log(dolly);
  const yaw = from * (turn * (1 - u) + 4 * rad);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const a = Math.cos(pitch), b = Math.sin(pitch), r = 7 * dolly ** u;
  const X = s*a, Y = b, Z = c*a;
  function project(x, y, z) {
    const depth = r - X*x - Y*y - Z*z;
    return [(c*x - s*z) / depth, (s*b*x - a*y + c*b*z) / depth];
  }
  return { project, c, s, a, b, X, Y, Z, r };
}

export function setup(net, p, ratio) {
  const [width,height] = formats[p.format];
  const pitch = p.pitch * rad, turn = p.turn * rad, dolly = p.dolly / 100;
  const angle = Math.acos(Math.cos(pitch) ** 2 * Math.cos(turn) + Math.sin(pitch) ** 2) / rad;
  const timing = sampleClock(net, angle, dolly, p.role, p.row);
  const frame = p.object === "frame";
  const x = Math.min(1, ratio) + (frame ? .13 : 0), y = Math.min(1, 1 / ratio) + (frame ? .13 : 0);
  const z = Math.min(x,y) * (frame ? .065 : p.object === "book" ? .105 : .3);
  const seat = { from:p.from === "left" ? -1 : 1, turn, pitch, dolly };
  // Keep every corner in frame with a fixed focal length across the shot.
  let focal = Infinity;
  for (let i = 0; i <= 16; ++i) {
    const { project } = pose(seat, i / 16);
    for (const A of [-x, x]) for (const B of [-y, y]) for (const C of [-z, z]) {
      const [u,v] = project(A,B,C);
      focal = Math.min(focal, width * .415 / Math.abs(u), height * .375 / Math.abs(v));
    }
  }
  return { p, seat, x, y, z, timing, angle, focal, width, height, fps:24, seconds:timing.duration };
}
export function at(shot, phase) {
  return pose(shot.seat, positionFraction(shot.timing.rates, phase));
}

// Sample the actual face normals in the stationary product coordinate frame.
// Only the specular term follows the camera. A small amount of the original
// studio bounce keeps the dark spine legible in a hard-sun environment.
export function productLight(p, rooms) {
  const mix = p.room === "single" ? 0 : p.mix;
  if (!mix && !p.exposure) return null;
  const gain = 2**p.exposure;
  const diffuse = normal => (mix ? rooms.sample(p.room, normal, 1, p) : [1,1,1])
    .map(q => gain * (1 - mix + mix * (.08 + .98 * q)));
  const angle = p.azimuth * rad, reach = Math.cos(p.elevation * rad) * mix;
  return {
    keyX:reach * Math.cos(angle), keyY:reach * Math.sin(angle), mix,
    front: diffuse([0,0,1]), top:diffuse([0,1,0]), side:diffuse([p.from === "left" ? -1 : 1,0,0]),
    gloss({X,Y,Z}) {
      if (!mix) return [0,0,0];
      const power = p.object === "frame" ? 42 : p.object === "book" ? 16 : 7;
      return rooms.sample(p.room, [-X,-Y,Z], power, p).map(c => c * mix * gain * .04 * 65025);
    }
  };
}

function shade(hex, scale, glow = 0, light) {
  const rgb = [1,3,5].map((j,c) => Math.round((parseInt(hex.slice(j,j+2), 16) * scale + glow)
    * (light ? Math.sqrt(light[c]) : 1)));
  return "rgb(" + rgb.join(",") + ")";
}
function polygon(g, points, value) {
  g.beginPath();
  g.moveTo(...points[0]);
  for (const point of points.slice(1)) g.lineTo(...point);
  g.closePath();
  if (value) { g.fillStyle = value; g.fill(); }
}
function gradient(g, a, b, stops) {
  const fill = g.createLinearGradient(...a, ...b);
  for (const [t, value] of stops) fill.addColorStop(t, value);
  return fill;
}
function contact(g, x, y, w, h, alpha, angle) {
  g.save();
  g.translate(x,y); g.rotate(angle); g.scale(w,h);
  const paint = g.createRadialGradient(0,0,0,0,0,1);
  paint.addColorStop(0, "rgba(24,15,12," + alpha + ")");
  paint.addColorStop(.58, "rgba(24,15,12," + (alpha * .5) + ")");
  paint.addColorStop(1, "rgba(24,15,12,0)");
  g.fillStyle = paint; g.fillRect(-1,-1,2,2);
  g.restore();
}

// Render a perspective-correct print without relying on a WebGL context or a
// GPU readback. Each pixel ray intersects the front plane. Bilinear sampling
// and a clipped anti-aliased edge keep small type steady at oblique angles.
function print(layer, texture, face, camera, ox, oy, focal, x, y, z, light) {
  const { X, Y, Z, c, s, a, b, r } = camera;
  const reflection = light?.gloss(camera);
  const w = texture.width, h = texture.height, pixels = texture.data;
  const u = face.map(p => p[0]), v = face.map(p => p[1]);
  const l = Math.floor(Math.min(...u)), t = Math.floor(Math.min(...v));
  const width = Math.ceil(Math.max(...u)) - l, height = Math.ceil(Math.max(...v)) - t;
  const image = layer.createImageData(width, height), out = image.data;
  const ix = (l + .5 - ox) / focal, k = (z - r * Z);
  const stepX = c / focal, stepZ = -s / focal;
  for (let j = 0, p = 0; j < height; j++) {
    const iy = (j + t + .5 - oy) / focal;
    const dy = -Y - a*iy;
    let dx = -X + c*ix + s*b*iy, dz = -Z - s*ix + c*b*iy;
    for (let i = 0; i < width; i++, p += 4, dx += stepX, dz += stepZ) {
      const length = k / dz;
      const tx = Math.min(w-1.001, Math.max(0, (.5 + (r*X + length*dx) / (2*x)) * w - .5));
      const ty = Math.min(h-1.001, Math.max(0, (.5 - (r*Y + length*dy) / (2*y)) * h - .5));
      const m = tx | 0, n = ty | 0, fx = tx - m, fy = ty - n;
      const top = (n*w + m) * 4, bottom = top + w*4;
      for (let ch = 0; ch < 3; ch++) {
        const a = pixels[top+ch], b = pixels[bottom+ch];
        const base = (a + fx * (pixels[top+4+ch]-a)) * (1-fy) + (b + fx * (pixels[bottom+4+ch]-b)) * fy;
        out[p+ch] = light ? Math.sqrt(base * base * light.front[ch] + reflection[ch]) : base;
      }
      out[p+3] = 255;
    }
  }
  layer.putImageData(image, l, t);
}

export function makePainter(shot, picture, dimensions = shot, rooms) {
  const { x, y, z, p } = shot;
  const light = productLight(p, rooms);
  const { width:w, height:h } = dimensions;
  const ox = w * .5, oy = h * .47, focal = shot.focal * w / shot.width;
  const frame = p.object === "frame", book = p.object === "book";
  const surface = new OffscreenCanvas(w,h), layer = surface.getContext("2d");
  const textureSize = Math.min(1280, Math.max(w, h) * 1.16);
  const scale = Math.min(1, textureSize / Math.max(picture.naturalWidth, picture.naturalHeight));
  const paper = new OffscreenCanvas(Math.max(2,Math.round(scale * picture.naturalWidth)),
    Math.max(2,Math.round(scale * picture.naturalHeight)));
  const g = paper.getContext("2d");
  g.fillStyle = "#f8f5ee"; g.fillRect(0,0,paper.width,paper.height);
  g.imageSmoothingQuality = "high";
  g.drawImage(picture, 0,0,paper.width,paper.height);
  const texture = g.getImageData(0,0,paper.width,paper.height);
  return function draw(ctx, phase) {
    const camera = at(shot, phase);
    const project = (x,y,z) => {
      const [u,v] = camera.project(x,y,z);
      return [ox + focal*u, oy + focal*v];
    };
    const face = (a,b,d) => [project(-a,b,d),project(a,b,d),project(a,-b,d),project(-a,-b,d)];
    const edge = p.edge;
    const shift = light?.mix || 0;
    const kx = .31 + .19 * shift + .25 * (light?.keyX || 0);
    const ky = .33 + .10 * shift - .23 * (light?.keyY || 0);
    const wall = ctx.createRadialGradient(w*kx,h*ky,0,w*.45,h*.56,Math.max(w,h)*.8);
    wall.addColorStop(0,shade(p.paper,1.07,9,light?.front));
    wall.addColorStop(.62,shade(p.paper,.94,5,light?.front));
    wall.addColorStop(1,shade(p.paper,.68,8,light?.top));
    ctx.fillStyle = wall; ctx.fillRect(0,0,w,h);
    ctx.fillStyle = gradient(ctx,[0,h*.54],[0,h],[[0,"#ffffff00"],[.76,"#ffffff26"],[1,"#ffffff10"]]);
    ctx.fillRect(0,0,w,h);
    // The soft shadow lies along the bottom face and contracts with distance.
    const foot = project(0,-y,0), a = project(-x,-y,0), b = project(x,-y,0);
    const arc = Math.atan2(b[1]-a[1], b[0]-a[0]);
    const span = Math.hypot(b[0]-a[0], b[1]-a[1])*.5;
    const thick = Math.abs(project(0,-y,z)[1] - project(0,-y,-z)[1]);
    const shadow = .32 * (1 - shift) - .48 * (light?.keyX || 0);
    contact(ctx,foot[0]+span*shadow,foot[1],span*1.8,span*.26+thick,.26,arc*.4);
    contact(ctx,(a[0]+b[0])/2,(a[1]+b[1])/2,span*1.26,span*.075+thick*.7,.58,arc);
    const contactPoints = [project(-x,-y,z),project(x,-y,z),project(x,-y,-z),project(-x,-y,-z)];
    ctx.save();
    ctx.shadowBlur = Math.max(2, span*.039); ctx.shadowColor = "#241606aa"; ctx.shadowOffsetY = span*.012;
    polygon(ctx,contactPoints,"#372925");
    ctx.restore();

    const side = p.from === "left" ? -x : x;
    const corners = [project(side,y,-z),project(side,y,z),project(side,-y,z),project(side,-y,-z)];
    const top = [project(-x,y,-z),project(x,y,-z),project(x,y,z),project(-x,y,z)];
    const pageColor = "#ecdfc9";
    polygon(ctx,corners,gradient(ctx,corners[0],corners[1],[
      [0,shade(edge,.62,0,light?.side)], [.18,shade(edge,.85,0,light?.side)],
      [.85,shade(edge,.73,0,light?.side)], [1,shade(edge,.64,0,light?.side)]
    ]));
    polygon(ctx,top,gradient(ctx,top[0],top[1],[
      [0,shade(edge,1.16,18,light?.top)], [1,shade(edge,1.03,9,light?.top)]
    ]));
    if (book) {
      const middle = face(x*.976,y*.989,z*.89), inner = face(x*.976,y*.989,-z*.89);
      polygon(ctx,[middle[0],middle[1],inner[1],inner[0]],
        gradient(ctx,inner[0],middle[0],[[0,shade(pageColor,.75,0,light?.top)],
          [.3,shade(pageColor,1,0,light?.top)],[1,shade(pageColor,.91,0,light?.top)]]));
      if (side > 0) polygon(ctx,[middle[1],middle[2],inner[2],inner[1]],shade(pageColor,.72,0,light?.side));
    }
    const front = face(x,y,z);
    polygon(ctx,front,light ? shade(edge,1,0,light.front) : edge);
    if (frame) {
      const mat = face(x-.047,y-.047,z);
      polygon(ctx,mat,gradient(ctx,mat[0],mat[2],[[0,"#ede6d9"],[.3,"#fffdf6"],[1,"#f1e8d9"]]));
      ctx.save();
      polygon(ctx,mat); ctx.clip();
      ctx.lineWidth = span*.024; ctx.strokeStyle = "#2e201a30"; ctx.stroke();
      ctx.restore();
    }
    const inset = frame ? .13 : 0;
    const rect = face(x-inset, y-inset, z);
    print(layer, texture, rect, camera, ox, oy, focal, x-inset, y-inset, z, light);
    ctx.save();
    polygon(ctx,rect); ctx.clip();
    ctx.drawImage(surface,0,0);
    ctx.globalAlpha = 1 - .85 * shift;
    const sheen = clamp(.38 + camera.s, .12, .82);
    const soft = .17 * (1-camera.Z);
    ctx.fillStyle = gradient(ctx,rect[0],rect[2],[
      [0,"rgba(255,249,225," + (.04 + soft) + ")"],
      [sheen-.1,"#fff9ee00"], [sheen,frame ? "#fffdf218" : "#fffdf20a"],
      [sheen+.12,"#fff9ee00"], [1,"rgba(35,19,10," + (.14 + soft) + ")"]
    ]);
    ctx.fillRect(0,0,w,h);
    ctx.globalAlpha = 1;
    if (book) {
      const top = project(-x,y,z), inset = project(-x+.14*x,y,z);
      ctx.fillStyle = gradient(ctx,top,inset,[[0,"#fff6e739"],[.39,"#1b0e0a20"],[.5,"#1b0e0a60"],[.67,"#fff6e72b"],[1,"#fff6e700"]]);
      ctx.fillRect(0,0,w,h);
    }
    ctx.restore();
    polygon(ctx,front);
    ctx.strokeStyle = "#fff5ec50"; ctx.lineWidth = .8; ctx.stroke();
  };
}
