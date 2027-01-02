module.exports = function (kit, board) {
  const floor = 2.4;
  const underRoom = 5.0;
  const air = 0.7;
  const insideD = board.width + 2 * air;       // 65.4 mm
  const outsideD = 74;                          // ~75 mm target
  const wall = (outsideD - insideD) / 2;        // 4.3 mm
  const g = kit.gap;

  kit.boardAt = [0, 0, floor + underRoom + board.thickness]; // [0, 0, 9.0]
  const [, , boardTop] = kit.boardAt;
  const boardUnder = boardTop - board.thickness; // 7.4 mm

  const H_base = 34;
  const H_wax = 78;
  const H_flame = 120;

  // Snap ring connecting the wax upper pillar to the base
  const lipD = insideD - 2 * g;
  const snap = kit.snapRing({ d: lipD });
  const snapZ = H_base - 3;

  // 1. Base: holds the board, USB-C cutout at back, button cutout at front, mic holes at front-right
  let base = kit.subtract(
    kit.cylinder({ d: outsideD, h: H_base }),
    kit.move(kit.cylinder({ d: insideD, h: H_base }), [0, 0, floor])
  );

  // Four board support rests near the edge (clear of components and J1/J2 pins)
  const foot = kit.move(
    kit.cylinder({ d: 5, h: boardUnder - floor + 0.5 }),
    [board.width / 2 - 3.5, 0, floor - 0.5]
  );
  base = kit.union(base, kit.rotate(kit.around(4, foot), [0, 0, 45]));

  // USB-C plug opening for U1 at the back (+y)
  const usbCut = kit.usbOpening("U1");
  base = kit.subtract(base, usbCut);

  // Snap groove inside base
  base = kit.subtract(base, kit.move(snap.groove, [0, 0, snapZ]));

  // Button SW1 access opening on the lower front (-y)
  const swCut = kit.move(kit.roundedBox([10, 14, 7], 2), [0, -outsideD / 2 + 4, boardTop + 0.2]);
  base = kit.subtract(base, swCut);

  // Small microphone air opening for U2 on the front-right side above the button
  const micCut = kit.move(
    kit.rotate(kit.grille({ d: 8, h: 12, hole: 1.6, pitch: 2.8 }), [90, 0, -28]),
    [15, -29, 20]
  );
  base = kit.subtract(base, micCut);

  // 2. Wax upper body: translucent cream pillar with melted drips around top edge
  const waxWall = 2.0;
  const waxShell = kit.subtract(
    kit.move(kit.cylinder({ d: outsideD, h: H_wax - H_base }), [0, 0, H_base]),
    kit.move(kit.cylinder({ d: outsideD - 2 * waxWall, h: H_wax - H_base - 2.0 }), [0, 0, H_base - 0.5])
  );

  // Lip reaching down to hold the board in place (cut clear of USB-C and SW1)
  let waxLip = kit.move(
    kit.tube({ d: lipD, wall: 1.8, h: H_base + 1 - (boardTop + g) }),
    [0, 0, boardTop + g]
  );
  waxLip = kit.subtract(waxLip, usbCut, swCut);

  // Sloped collar connecting waxLip to waxShell (45 deg for support-free upside-down print)
  const collarH = outsideD / 2 - lipD / 2;
  const collar = kit.move(
    kit.subtract(
      kit.cylinder({ d: outsideD, h: collarH + 0.5 }),
      kit.move(kit.cone({ d1: lipD - 3.6, d2: outsideD - 2 * waxWall, h: collarH + 0.7 }), [0, 0, -0.1])
    ),
    [0, 0, H_base]
  );

  // Melted wax drips around the top edge
  const dripSpecs = [
    { a: -110, len: 18, d: 6.5 },
    { a: -72,  len: 11, d: 5.5 },
    { a: -35,  len: 21, d: 7.0 },
    { a: 15,   len: 13, d: 6.0 },
    { a: 55,   len: 16, d: 6.5 },
    { a: 115,  len: 12, d: 5.5 },
    { a: 160,  len: 19, d: 7.0 },
    { a: 205,  len: 14, d: 6.0 },
  ];
  const drips = dripSpecs.map(({ a, len, d }) => {
    const rad = a * Math.PI / 180;
    const r = outsideD / 2 - d / 2 + 1.1;
    const drop = kit.union(
      kit.move(kit.cylinder({ d, h: len }), [0, 0, H_wax - len]),
      kit.move(kit.sphere({ d }), [0, 0, H_wax - len])
    );
    return kit.move(drop, [r * Math.cos(rad), r * Math.sin(rad), 0]);
  });

  // Center opening in top of wax for the flame and wick
  const flameHoleD = 16;
  let wax = kit.union(waxShell, collar, waxLip, kit.move(snap.bead, [0, 0, snapZ]), drips);
  wax = kit.subtract(
    wax,
    kit.move(kit.cylinder({ d: flameHoleD, h: 10 }), [0, 0, H_wax - 5]),
    kit.componentSpace("SW1", { gap: 1, up: 80 })
  );

  // 3. Flame on a short wick rising from the top center of the candle
  const flameBaseD = flameHoleD + 4;
  const flameProfile = [
    [0, 0],
    [flameBaseD / 2, 0],
    [flameBaseD / 2, 1.5],
    [3.2, 8.3],        // narrow wick neck (45 deg slope)
    [3.2, 10.5],
    [8.0, 16.0],       // lower flame belly
    [10.2, 21.0],
    [9.4, 26.5],
    [6.4, 32.5],
    [2.8, 37.5],
    [0, H_flame - H_wax]
  ];
  const flame = kit.move(
    kit.lathe(flameProfile, { wall: 1.2, open: "bottom" }),
    [0, 0, H_wax]
  );

  return {
    parts: [
      { name: "base",  solid: base,  color: "#e6dcc5", print: { rotate: [0, 0, 0] },   explode: [0, 0, 0] },
      { name: "wax",   solid: wax,   color: "#f5efe0", opacity: 0.6, snap: snap.give, print: { rotate: [180, 0, 0] }, explode: [0, 0, 55] },
      { name: "flame", solid: flame, color: "#ffb833", opacity: 0.55, print: { rotate: [0, 0, 0] },  explode: [0, 0, 105] },
    ]
  };
};