// Pillar candle light: round cream body holding the board, a snap-on top cap,
// and a translucent teardrop flame that sits in the top cap.
module.exports = function (kit, board) {
  const wall = 2.2, floor = 2.0, air = 0.8;
  const inD = board.width + 2 * air;
  const D = inD + 2 * wall;
  const g = kit.gap;
  const H = 60;
  const capT = 3.0;

  kit.boardAt = [0, 0, floor + 6 + board.thickness]; // 6 mm under board for solder joints & screws
  const [, , top] = kit.boardAt;
  const under = top - board.thickness;

  // Snap ring between body and top cap
  const lipD = inD - 2 * g;
  const lipH = 5.0;
  const snapZ = H - 2.5;
  const snap = kit.snapRing({ d: lipD });

  // Body: hollow pillar cylinder with board screw posts and front-back support feet
  let body = kit.subtract(
    kit.cylinder({ d: D, h: H }),
    kit.move(kit.cylinder({ d: inD, h: H }), [0, 0, floor])
  );

  // Two screw posts from the board's holes (both on the -y side)
  const posts = kit.boardPosts({ from: floor - 0.5 });

  // Two support feet on the +y side so the board rests on both sides of its middle
  const footH = under - floor + 0.5;
  const foot = kit.move(kit.cylinder({ d: 5, h: footH }), [0, 0, floor - 0.5]);
  const rearFeet = kit.union(
    kit.move(foot, [-20, 20, 0]),
    kit.move(foot, [20, 20, 0])
  );

  body = kit.union(body, posts, rearFeet);

  // Openings: USB-C plug at the back (+y), blow-sensor grille at the front-left, snap groove
  const blowGrille = kit.move(
    kit.rotate(kit.grille({ d: 10, h: 12, hole: 1.8, pitch: 3.2 }), [90, 0, 0]),
    [-14, -D / 2 + 8, top + 6]
  );
  body = kit.subtract(
    body,
    kit.usbOpening("U1"),
    blowGrille,
    kit.move(snap.groove, [0, 0, snapZ])
  );

  // Top cap: flat wax top with a lip that snaps into the body and a central hole for the flame
  const flameHoleD = 18.0;
  const capLip = kit.move(kit.tube({ d: lipD, wall: 2.0, h: lipH + 0.5 }), [0, 0, H - lipH]);
  let cap = kit.union(
    kit.move(kit.cylinder({ d: D, h: capT }), [0, 0, H]),
    capLip,
    kit.move(snap.bead, [0, 0, snapZ])
  );
  cap = kit.subtract(
    cap,
    kit.move(kit.cylinder({ d: flameHoleD, h: capT + lipH + 2 }), [0, 0, H - lipH - 1])
  );

  // Flame: hollow translucent teardrop with a slight candle-flicker bend, plus a collar that seats in the cap
  const flameCollarD = flameHoleD - 2 * g;
  const flameCollar = kit.move(
    kit.tube({ d: flameCollarD, wall: 1.4, h: capT }),
    [0, 0, H]
  );
  const flameProfile = [
    [0, 0],
    [flameCollarD / 2, 0],
    [10.2, 4],
    [10.8, 9],
    [9.4, 16],
    [6.6, 24],
    [3.5, 31],
    [1.2, 36],
    [0, 38],
  ];
  const flameShell = kit.lathe(flameProfile, { wall: 1.2, open: "bottom" });
  const bentFlame = kit.warp(flameShell, ([x, y, z]) => {
    const t = z / 38;
    const sway = 2.0 * t * t;
    return [x + sway, y, z];
  }, { detail: 2 });
  const flame = kit.union(
    flameCollar,
    kit.move(bentFlame, [0, 0, H + capT - 0.5])
  );

  return {
    parts: [
      {
        name: "body",
        solid: body,
        color: "#f5efe0",
        print: { rotate: [0, 0, 0] },
        explode: [0, 0, 0],
      },
      {
        name: "cap",
        solid: cap,
        color: "#faf5e8",
        opacity: 0.6,
        snap: snap.give,
        print: { rotate: [180, 0, 0] },
        explode: [0, 0, 40],
      },
      {
        name: "flame",
        solid: flame,
        color: "#ffb84d",
        opacity: 0.5,
        print: { rotate: [0, 0, 0] },
        explode: [0, 0, 85],
      },
    ],
  };
};