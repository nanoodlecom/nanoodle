// Pillar candle light: translucent ivory body, wax-drip snap lid, and hollow flame over D1-D6.
module.exports = function (kit, board) {
  const wall = 2.4, floor = 2, D = 90, H = 30, lidT = 2.4;
  const inside = D - 2 * wall;
  const g = kit.gap;

  kit.boardAt = [0, 0, floor + 6 + board.thickness]; // 9.6 mm top face
  const [, , top] = kit.boardAt;
  const under = top - board.thickness; // 8.0 mm underside

  // Snap ring between body and lid
  const lipD = inside - 2 * g;
  const snap = kit.snapRing({ d: lipD });
  const snapZ = H - 2.5;

  // --- Body (pillar candle base) ---
  let body = kit.subtract(
    kit.cylinder({ d: D, h: H }),
    kit.move(kit.cylinder({ d: inside, h: H }), [0, 0, floor])
  );

  // Two screw posts for the board holes at (±17, 30)
  const posts = kit.boardPosts({ from: floor - 0.5 });
  // Two support pads near the -y side so the board rests on both sides of its middle
  const padL = kit.move(kit.cylinder({ d: 6, h: under - floor + 0.5 }), [-18, -28, floor - 0.5]);
  const padR = kit.move(kit.cylinder({ d: 6, h: under - floor + 0.5 }), [18, -28, floor - 0.5]);
  body = kit.union(body, posts, padL, padR);

  // Cut USB-C opening and snap groove
  body = kit.subtract(body, kit.usbOpening("U1"), kit.move(snap.groove, [0, 0, snapZ]));

  // --- Lid (candle top with melted wax drips) ---
  const lipH = 4.5;
  const lip = kit.move(kit.tube({ d: lipD, wall: 1.6, h: lipH + 0.5 }), [0, 0, H - lipH]);
  let lid = kit.union(
    kit.move(kit.roundedBox([D, D, lidT], D / 2), [0, 0, H]), // actually cylinder
    lip,
    kit.move(snap.bead, [0, 0, snapZ])
  );

  // Replace top plate with a clean cylinder for exact circular rim
  lid = kit.union(
    kit.move(kit.cylinder({ d: D, h: lidT }), [0, 0, H]),
    lip,
    kit.move(snap.bead, [0, 0, snapZ])
  );

  // Melted wax drips around the upper edge (avoiding the USB opening at -y)
  const dripSpecs = [
    { a: 20, len: 8, w: 7 },
    { a: 55, len: 12, w: 8 },
    { a: 95, len: 6, w: 6.5 },
    { a: 130, len: 11, w: 8 },
    { a: 165, len: 7, w: 6.5 },
    { a: 200, len: 10, w: 7.5 },
    { a: 335, len: 6, w: 6.5 },
  ];
  const drips = dripSpecs.map(({ a, len, w }) => {
    const rad = a * Math.PI / 180;
    const r = D / 2 - 0.4;
    const x = r * Math.cos(rad);
    const y = r * Math.sin(rad);
    const topBall = kit.move(kit.cylinder({ d: w, h: len }), [0, 0, -len]);
    const tip = kit.move(kit.sphere({ d: w }), [0, 0, -len]);
    const drip = kit.union(topBall, tip);
    return kit.move(drip, [x, y, H + lidT - 0.2]);
  });
  const dripsClean = kit.subtract(kit.union(drips), kit.cylinder({ d: D + 2 * g, h: H }));
  lid = kit.union(lid, dripsClean);

  // Openings in the lid:
  // 1. Flame opening over D1-D6 (centered at 0, 25)
  const [fx, fy] = kit.onBoard(0, 25);
  const flameHoleD = 22;
  const flameOpening = kit.move(kit.cylinder({ d: flameHoleD, h: 10 }), [fx, fy, H - 2]);

  // 2. Push button opening over SW1
  const swOpening = kit.componentSpace("SW1", { gap: 0.8, up: 30 });

  // 3. Microphone grille over U2
  const [mx, my] = kit.onBoard(17, -10);
  const micOpening = kit.move(kit.grille({ d: 8, h: 10, hole: 1.5, pitch: 2.5 }), [mx, my, H - 2]);

  // 4. USB-C clearance
  lid = kit.subtract(lid, flameOpening, swOpening, micOpening, kit.usbOpening("U1"));

  // --- Flame (hollow translucent teardrop sitting on top of the lid) ---
  const neckD = flameHoleD - 2 * g;
  const profile = [
    [0, 0],
    [neckD / 2 + 1, 0],
    [neckD / 2 + 1, 2],
    [11, 8],
    [9.5, 16],
    [6, 24],
    [2.2, 31],
    [0, 34],
  ];
  let flame = kit.lathe(profile, { wall: 1.2, open: "bottom" });
  // Gentle bend for a lively flickering flame silhouette
  flame = kit.warp(flame, ([x, y, z]) => [x + 0.04 * z * Math.sin(z * 0.12), y, z], { detail: 2 });
  // Flange at the bottom so it rests securely on the lid surface
  const neck = kit.tube({ d: neckD, wall: 1.2, h: 2.0 });
  flame = kit.union(
    kit.move(neck, [0, 0, -1.5]),
    flame
  );
  flame = kit.move(flame, [fx, fy, H + lidT]);

  return {
    parts: [
      { name: "body", solid: body, color: "#f5e6c8", opacity: 0.65, print: { rotate: [0, 0, 0] }, explode: [0, 0, 0] },
      { name: "lid", solid: lid, color: "#fff5dd", opacity: 0.6, snap: snap.give, print: { rotate: [180, 0, 0] }, explode: [0, 0, 40] },
      { name: "flame", solid: flame, color: "#ffae33", opacity: 0.5, print: { rotate: [0, 0, 0] }, explode: [0, 0, 80] },
    ],
  };
};