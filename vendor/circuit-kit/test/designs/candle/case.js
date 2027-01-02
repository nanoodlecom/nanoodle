// A 3 inch pillar candle for the round "candle light" board.
// Four prints, no supports, no glue, no screws needed: body (wax), pool (the lid), flame, button.
// One thing to buy, if wanted: a clear 5 mm rod that carries the light of the middle LED up into the tip of the flame.
//
// From below: a hollow foot, six brackets that carry the board, the light chamber, the pool, the flame.
// The board sits high, because a candle glows at the top and because the flame lights must be close to the flame.
// The cable leaves straight at the back.
module.exports = function (kit, board) {
  const g = kit.gap;

  // ---- sizes, mm ------------------------------------------------------------------------------------------------
  const R = 38;                // outside of the pillar: 76 mm, a "3 inch" candle
  const hollow = 35.4;         // inside of the foot: wall 2.6
  const snug = 35.2;           // inside beside the board: wall 2.8, so that the glow is weak there and has no hard edge
  const bore = 36.4;           // inside from 12 mm above the board: wall 1.6, where the candle shall glow
  const mouth = 36.85;         // inside at the pool: the lid slides in with room to spare until the last 3 mm
  const floor = 2.4;
  const poolZ = 86;            // surface of the liquid wax
  const plate = 1.8;           // thickness of the pool: thin enough to glow
  const room = 28;             // from the board to the underside of the pool
  const top = poolZ - plate - room, under = top - board.thickness, lidSnapZ = top + 19.3;
  kit.boardAt = [0, 0, top];

  const at = (ref) => board.components.find((c) => c.ref === ref);
  const mic = at("MK1"), sw = at("SW1"), module_ = at("U1"), usb = board.plugs[0];
  const usbZ = top + usb.z;

  // ---- helpers --------------------------------------------------------------------------------------------------
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const smooth = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };
  const DEG = Math.PI / 180;
  const fromFront = (x, y) => Math.atan2(x, -y) / DEG;                    // 0 = front, + = to the right, 180 = back
  const turn = (a) => ((a + 540) % 360) - 180;
  const disc = (r, z0, z1) => kit.move(kit.cylinder({ d: 2 * r, h: z1 - z0 }), [0, 0, z0]);
  const rod = (x, y, r, z0, z1) => kit.move(kit.cylinder({ d: 2 * r, h: z1 - z0 }), [x, y, z0]);
  const box = (x0, x1, y0, y1, z0, z1) => kit.move(kit.cube([x1 - x0, y1 - y0, z1 - z0]), [(x0 + x1) / 2, (y0 + y1) / 2, z0]);
  // a soft curve through points [z, r]
  const curve = (pts) => (z) => {
    let i = 0; while (i < pts.length - 2 && z > pts[i + 1][0]) i++;
    const p = (k) => pts[clamp(k, 0, pts.length - 1)], [z0, a] = p(i), [z1, b] = p(i + 1), h = z1 - z0, t = clamp((z - z0) / h);
    const s0 = i ? (b - p(i - 1)[1]) / (z1 - p(i - 1)[0]) : (b - a) / h, s1 = i < pts.length - 2 ? (p(i + 2)[1] - a) / (p(i + 2)[0] - z0) : (b - a) / h;
    return a * (1 + 2 * t) * (1 - t) ** 2 + s0 * h * t * (1 - t) ** 2 + b * t * t * (3 - 2 * t) + s1 * h * t * t * (t - 1);
  };

  // ---- the wax that ran over the rim ------------------------------------------------------------------------------
  // angle from the front, how far down it ran, half width, how much the rim sank where it spilled, wander
  const drips = [
    { a: -46, run: 47, w: 4.3, sink: 2.6, wander: 1.4 },
    { a: -29, run: 26, w: 3.7, sink: 1.6, wander: -0.8 },
    { a: 33, run: 35, w: 4.0, sink: 2.2, wander: -1.2 },
    { a: 78, run: 20, w: 3.8, sink: 1.2, wander: 0.6 },
    { a: 96, run: 55, w: 4.4, sink: 2.4, wander: 1.6 },
    { a: -104, run: 31, w: 4.1, sink: 2.0, wander: 1.0 },
    { a: -139, run: 18, w: 3.7, sink: 1.0, wander: 0 },
  ];
  const crest = (a) => {                                                   // height of the rim above the pool
    let h = 3.7 + 0.7 * Math.sin((2 * a + 40) * DEG) + 0.45 * Math.sin((3 * a - 75) * DEG) + 0.25 * Math.sin((7 * a + 20) * DEG);
    for (const d of drips) h -= d.sink * Math.exp(-((turn(a - d.a) * DEG * R / (2.1 * d.w)) ** 2));
    return Math.max(1.5, h);
  };
  const skinEdge = (a) => poolZ - 7 + 2.3 * Math.sin((2 * a - 35) * DEG) + 1.5 * Math.sin((5 * a + 130) * DEG); // lower edge of the coat under the rim
  const meld = (a, b, k) => { const h = clamp(0.5 + (b - a) / (2 * k)); return b + (a - b) * h - k * h * (1 - h); };
  const wax = (a, z) => {                                                  // how thick the run wax lies on the pillar
    let out = skinEdge(a) - z;                                             // distance outside the coat, mm
    for (const d of drips) {
      const end = poolZ - d.run + d.w, side = turn(a - d.a) * DEG * R - d.wander * Math.sin((poolZ - z) / 11);
      // a drop at the end, a thinner run above it, and a broad shoulder where it leaves the coat
      const w = d.w * (1 - 0.2 * smooth((z - end) / 12)) + 3.2 * smooth((z - skinEdge(d.a) + 13) / 15) ** 1.5;
      out = meld(out, Math.hypot(side, Math.min(0, z - end)) - w, 4);
    }
    if (out >= 0) return 0;
    const deep = out > -1 ? out * out / 2 : -out - 0.5, bead = 1.5 * (1 - (1 - clamp(deep / 3.6)) ** 2);   // the first mm blends into the wall
    return bead - 0.7 * smooth((deep - 4.5) / 9);                            // thick along its edge, thinner behind it
  };

  // ---- body -----------------------------------------------------------------------------------------------------
  const mid = (mouth + R) / 2, half = (R - mouth) / 2, lip = [], wallUp = [];
  for (let z = 22; z < poolZ; z += 1) wallUp.push([R, z]);                  // rings 1 mm apart where wax may run
  for (let k = 0; k <= 12; k++) { const t = (Math.PI * k) / 12; lip.push([mid + half * Math.cos(t), poolZ + 4 * Math.sin(t) ** 0.85]); }
  const ring = kit.lathe([[31.5, 0], [R - 1.4, 0], [R, 1.4], ...wallUp, ...lip, [31.5, poolZ]]);
  const skin = kit.warp(ring, ([x, y, z]) => {
    const r = Math.hypot(x, y), a = fromFront(x, y);
    if (z > poolZ) z = poolZ + (z - poolZ) * crest(a) / 4;
    const out = wax(a, z) * smooth((r - 34.6) / (R - 34.6)), k = (r + out) / r;
    return [x * k, y * k, z];
  }, { detail: 1.3 });

  const cavity = kit.lathe([[0, floor], [hollow, floor], [hollow, under - 1], [snug, top], [snug, top + 2], [bore, top + 12], [bore, lidSnapZ + 2.6], [mouth, lidSnapZ + 3.6], [mouth, poolZ + 9], [0, poolZ + 9]]);
  let body = kit.subtract(kit.union(skin, disc(33, 0, poolZ)), cavity);

  // Six brackets carry the board: one under each hole, one under the button and one under the plug. Each runs out to an edge
  // on the wall at more than 45 degrees, so none has a flat underside. Between them the edge stays open for the light.
  const pegs = [];
  const tab = kit.hull(box(-5, 5, -33, -31.2, under - 2, under), box(-5, 5, -37, -35.7, under - 7.5, under));
  body = kit.union(body, tab, kit.rotate(tab, [0, 0, 180]));
  for (const h of board.holes) {
    const l = Math.hypot(h.x, h.y), out = [h.x / l, h.y / l];
    const bracket = kit.hull(rod(h.x, h.y, 2.5, under - 4.5, under), rod(out[0] * 37, out[1] * 37, 1.5, under - 15.5, under - 0.5));
    body = kit.union(body, kit.intersect(bracket, disc(36.5, 0, under)));
    if (h.y < 0) pegs.push(kit.move(kit.union(kit.cylinder({ d: 2.4, h: board.thickness + 0.9 }), kit.move(kit.cone({ d1: 2.4, d2: 1.4, h: 0.5 }), [0, 0, board.thickness + 0.9])), [h.x, h.y, under]), rod(h.x, h.y, 1.2, under - 1, under + 0.5));
    else body = kit.subtract(body, rod(h.x, h.y, 1.025, under - 6.5, under + 1));      // for an M2.5 screw, if wanted
  }
  body = kit.union(body, pegs);

  // Two ribs at the back, beside the plug. The cut-out in the lid's skirt runs along them, so the lid only goes in one way round.
  const keyX = 13.7, rib = kit.lathe([[34, top + 5], [34, top + 16.9], [34.6, top + 18.2], [37, top + 18.2], [37, top + 1.7]]);
  body = kit.union(body, ...[-1, 1].map((s) => kit.intersect(rib, box(s > 0 ? keyX - 1.6 : -keyX, s > 0 ? keyX : 1.6 - keyX, 20, 40, top, poolZ))));
  // the back: one oval opening for a straight plug of up to 13 x 7.5 mm
  const plugW = 13, plugH = 7.5;
  body = kit.subtract(body, kit.usbOpening(usb.ref, { w: plugW, h: plugH }));

  // ---- pool: the lid. Printed face down, so that the wax is as smooth as the print bed ----------------------------
  const edge = mouth - g, slide = bore - g, low = snug - g, thin = 0.9;
  const face = kit.lathe([[0, poolZ - plate], [edge, poolZ - plate], [edge, poolZ - 0.4], [edge - 0.4, poolZ], [0, poolZ]]);
  // The skirt spreads the light of the ring, so that no light shows as a dot, and holds the lid. 0.9 mm: two lines of a 0.4 mm nozzle.
  const side = [[low, top + 2.6], [slide, top + 12], [slide, lidSnapZ + 3.4], [edge, lidSnapZ + 4.4], [edge, poolZ - 1]];
  const skirt = kit.lathe([...side, ...[...side].reverse().map(([r, z], i) => [r - thin, i ? z : poolZ - 1])]);
  // six feet reach in from it and hold the board down; between them light can pass under it
  const feet = kit.intersect(kit.lathe([[31.7, top + g], [low, top + g], [low, top + 3], [low + 0.27, top + 5], [low - thin + 0.2, top + 5], [31.7, top + 1.4]]),
    kit.around(6, kit.rotate(box(-4, 4, 28, 40, top, top + 6), [0, 0, 30])));
  // the chimney keeps the flame lights and the ring lights apart, and carries the flame
  const inR = 8.3, seat = 9.7, collar = 12, footZ = poolZ - 11;
  const chimney = kit.lathe([[inR, top + 0.4], [9.9, top + 0.4], [9.9, top + 16], [collar, top + 18.1], [collar, poolZ - 0.5], [seat, poolZ - 0.5], [seat, footZ - 0.2], [inR, footZ - 1.6]]);
  // In its middle, straight over D1, a socket on five fins. The fins stand between the five other flame lights. The clear rod
  // drops in from above and stops on the lip, 1.2 mm over D1. Without the rod the socket still sends D1's light upwards.
  const d1 = at("D1"), others = board.components.filter((c) => /^D[2-6]$/.test(c.ref)), lipZ = top + d1.tall + 0.25, rodZ = lipZ + 0.9, socketTop = rodZ + 8;
  const socket = kit.lathe([[1.9, lipZ], [3.75, lipZ], [3.75, socketTop], [2.65, socketTop], [2.65, rodZ], [1.9, rodZ]]);
  const fin = kit.lathe([[3.3, lipZ], [8.9, lipZ], [8.9, socketTop + 5], [8.4, socketTop + 5], [3.3, socketTop]]);
  const ways = others.map((c) => (Math.atan2(c.y - d1.y, c.x - d1.x) / DEG + 360) % 360).sort((a, b) => a - b);
  const fins = ways.map((a, i) => (a + (ways[i + 1] ?? ways[0] + 360)) / 2).map((a) => kit.intersect(fin, kit.rotate(box(0, 12, -0.5, 0.5, top, poolZ), [0, 0, a])));
  const grips = [90, 210, 330].map((a) => rod(2.88 * Math.cos(a * DEG), 2.88 * Math.sin(a * DEG), 0.42, rodZ + 1.5, rodZ + 4.5)); // they hold the rod
  // what clicks: a bead and its groove, with flanks of 45 degrees. give = how far the plastic must bend, mm
  const click = (r, z, give) => { const p = g + give; return {
    bead: kit.lathe([[r - 0.4, z - 0.25 - p], [r, z - 0.25 - p], [r + p, z - 0.25], [r + p, z + 0.25], [r, z + 0.25 + p], [r - 0.4, z + 0.25 + p]]),
    groove: kit.lathe([[r - 0.05, z - 0.63 - p], [r + p + g, z - 0.33], [r + p + g, z + 0.33], [r - 0.05, z + 0.63 + p]]), give }; };
  const snapLid = click(slide, lidSnapZ, 0.35), snapFlame = click(seat - g, footZ + 1.6, 0.35);
  const quarter = kit.around(4, kit.rotate(box(-8, 8, 28, 40, lidSnapZ - 3, lidSnapZ + 3), [0, 0, 45]));

  // the ear: a tube over the microphone that leans towards the flame and ends in three holes along its foot, where people blow
  const holes = [-12.5, 0, 12.5].map((a) => [13.9 * Math.sin(a * DEG), -13.9 * Math.cos(a * DEG)]), bendZ = poolZ - 9;
  const longer = (s) => kit.hull(kit.move(s, [0, -0.35, 0]), kit.move(s, [0, 0.35, 0]));   // a little oval, so that it clears the corners of the microphone by 0.4
  const earWall = kit.union(
    longer(rod(mic.x, mic.y, 3.5, top + 0.5, top + 3)), longer(kit.move(kit.lathe([[0, top + 2], [3.5, top + 2], [4.1, top + 2.6], [4.1, poolZ - 1], [0, poolZ - 1]]), [mic.x, mic.y, 0])),
    kit.hull(rod(mic.x, mic.y, 4.1, bendZ - 1, bendZ), ...holes.map(([x, y]) => rod(x, y, 2.3, poolZ - 2, poolZ - 1))));
  const ear = kit.union(longer(rod(mic.x, mic.y, 2.7, top, poolZ - plate)), kit.hull(rod(mic.x, mic.y, 2.7, bendZ, bendZ + 0.1), ...holes.map(([x, y]) => rod(x, y, 1, poolZ - plate - 0.1, poolZ - plate))),
    ...holes.map(([x, y]) => rod(x, y, 0.85, poolZ - 3, poolZ + 1)));

  // The guide of the button: a wide bore, and at its lower end four tongues, 11 mm long, with a lip that the button clicks past.
  // Its floor is a cone, so that it prints without a flat ceiling.
  const capR = 5.1, hole = 2.85, lip2 = 2.25, guideEnd = top + 7.5, dip = poolZ - 1.4, coneAt = (r) => dip - (capR + 0.3 - r);
  const guide = kit.union(rod(sw.x, sw.y, hole + 1, guideEnd, poolZ - 1),
    kit.move(kit.lathe([[0, coneAt(hole) - 2.2], [hole + 1, coneAt(hole) - 2.2], [7.1, dip - 1.15], [7.1, poolZ - 0.5], [0, poolZ - 0.5]]), [sw.x, sw.y, 0]));
  const guideBore = kit.move(kit.lathe([[0, top], [lip2 + 0.3, top], [lip2 + 0.3, guideEnd], [lip2, guideEnd + 0.3], [lip2, guideEnd + 1.3], [hole, guideEnd + 1.9], [hole, coneAt(hole)], [capR + 0.3, dip], [capR + 0.3, poolZ + 1], [0, poolZ + 1]]), [sw.x, sw.y, 0]);

  let pool = kit.union(face, skirt, feet, chimney, earWall, guide, kit.intersect(kit.move(snapLid.bead, [0, 0, 0]), quarter));
  pool = kit.subtract(pool,
    kit.lathe([[0, footZ + 3.2], [seat, footZ + 3.2], [seat + 0.5, footZ + 3.7], [seat + 0.5, poolZ - 1.1], [seat + 2, poolZ + 0.4], [0, poolZ + 0.4]]),   // where the flame stands
    snapFlame.groove, ear, guideBore,
    box(sw.x - 0.4, sw.x + 0.4, sw.y - 3.9, sw.y + 3.9, guideEnd - 1, guideEnd + 11), box(sw.x - 3.9, sw.x + 3.9, sw.y - 0.4, sw.y + 0.4, guideEnd - 1, guideEnd + 11), // four tongues
    box(-keyX - 0.3, keyX + 0.3, 24, 40, top - 1, top + 18.9));                                                          // the brain, its plug and the two ribs
  pool = kit.union(pool, socket, ...fins, ...grips);

  // ---- button: a drop of wax --------------------------------------------------------------------------------------
  const tip = top + sw.tall + 0.3, ridge = guideEnd - 1.1, neck = 2, lift = 1;
  const button = kit.move(kit.warp(kit.lathe([[0, tip], [1.5, tip], [neck, tip + 0.5], [neck, ridge - 0.55], [lip2 + 0.3, ridge], [neck, ridge + 0.55], [neck, coneAt(neck) + lift], [capR, coneAt(capR) + lift],
    [capR, poolZ - 0.1], [capR - 0.1, poolZ + 0.35], [capR - 0.35, poolZ + 0.8], [capR - 0.7, poolZ + 1.2], [capR - 1.1, poolZ + 1.55], [capR - 1.35, poolZ + 1.7], [0, poolZ + 1.7]]), ([x, y, z]) => {
    const k = 1 - 0.07 * smooth((z - poolZ + 0.7) / 0.7) * (0.5 + 0.5 * Math.cos(3 * Math.atan2(y, x) + 1 + 0.5 * Math.cos(Math.atan2(y, x)))); // not quite round
    return [x * k, y * k, z];
  }, { detail: 1 }), [sw.x, sw.y, 0]);

  // ---- flame: hollow. Thick at the foot, where the light would be too bright, and 1 mm above --------------------------------------------
  const H = 47, footR = seat - g;
  const outer = curve([[0, 10.1], [4, 11.2], [9, 11.9], [14, 11.5], [20, 9.6], [26, 7.0], [32, 4.6], [38, 2.7], [43, 1.5], [H, 0.8]]);
  const wall = curve([[0, 2.5], [4, 2.1], [11, 1.3], [20, 1.05], [H, 1.1]]);
  const shell = [], hollowIn = [];
  for (let z = 0; z <= H; z += 1) { shell.push([outer(z), poolZ + z]); if (outer(z) - wall(z) > 0.5) hollowIn.push([outer(z) - wall(z) * 1.05, poolZ + z]); }
  const last = hollowIn[hollowIn.length - 1];
  let flame = kit.subtract(
    kit.lathe([[0, footZ], [footR, footZ], [footR, poolZ - 2.3], [footR + 0.5, poolZ - 1.8], ...shell, [0, poolZ + H + 0.5]]),
    kit.lathe([[0, footZ - 1], [footR - 1, footZ - 1], [footR - 1, poolZ - 3.2], [footR - 2, poolZ - 2.1], ...hollowIn, [0, last[1] + 1]]));
  // The foot is cut into six tongues of 1 mm. Every second one has a bead and bends; the others keep the flame straight.
  const slits = [0, 60, 120].map((a) => kit.rotate(box(-12, 12, -0.4, 0.4, footZ - 1, poolZ - 2.4), [0, 0, a + 30]));
  const wedge = kit.around(3, kit.rotate(box(-3, 3, 7, 13, footZ, footZ + 4), [0, 0, 0]));
  flame = kit.subtract(kit.union(flame, kit.intersect(snapFlame.bead, wedge)), ...slits);
  flame = kit.warp(flame, ([x, y, z]) => {
    const u = clamp((z - poolZ) / H); if (!u) return [x, y, z];
    const lean = 5.2 * u ** 2.3 - 2.1 * Math.sin(Math.PI * u) * u, back = -1.6 * Math.sin(Math.PI * u) * u;
    const r = Math.hypot(x, y), f = Math.atan2(y, x), k = 1 + 0.07 * smooth(u * 4) * Math.cos(2 * (f - 2.2 * u));
    return [x * k + lean, y * k + back, z];
  }, { detail: 1.2 });

  // the clear rod, 56 mm long, its upper end sanded matt
  const lightRod = rod(d1.x, d1.y, 2.5, rodZ, rodZ + 56);

  // To open the candle, a pencil goes through this hole in the floor and pushes the board up, and the board pushes the lid.
  body = kit.subtract(body, snapLid.groove, disc(6, -1, floor + 1));
  const waxColor = "#f4e7d0";
  return { parts: [
    { name: "body", solid: body, color: waxColor, print: { rotate: [0, 0, 0] }, explode: [0, 0, 0] },
    { name: "pool", solid: pool, color: "#f7e0b4", snap: snapLid.give, print: { rotate: [180, 0, 0] }, explode: [0, 0, 62] },
    { name: "button", solid: button, color: "#f7e0b4", snap: 0.3, print: { rotate: [180, 0, 0] }, explode: [0, 0, 84] },
    { name: "flame", solid: flame, color: "#ffc766", opacity: 0.55, snap: snapFlame.give, print: { rotate: [0, 0, 0] }, explode: [0, 0, 140] },
    { name: "light rod", solid: lightRod, color: "#dff1ff", opacity: 0.35, bought: true, explode: [0, 0, 94] },
  ], lights: { "D1-D6": [0, 0, poolZ + 17], "D7-D12": "the ring glows through the thin wall at the top of the body" } };
};
