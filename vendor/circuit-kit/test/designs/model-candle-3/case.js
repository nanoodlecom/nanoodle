// A pillar candle: the board lies on screw posts inside an opaque wax body.
// A translucent snap-on top carries the glow ring, and a separate shaped flame
// snaps into its middle. The microphone breathes through a side port; a loose
// side plunger reaches the button. No soldered case joints or glue are used.
module.exports = function (kit, board) {
  const D = 166, wall = 2.4, floor = 2.4, H = 54;
  const topT = 2.4, inside = D - 2 * wall;
  kit.boardAt = [0, 0, 9.6];

  const bodySnap = kit.snapRing({ d: inside - 2 * kit.gap });

  // Cylindrical wax shell and the two board mounting posts.
  let body = kit.subtract(
    kit.cylinder({ d: D, h: H }),
    kit.move(kit.cylinder({ d: inside, h: H }), [0, 0, floor])
  );
  body = kit.union(body, kit.boardPosts({ from: floor - 0.5, d: 8 }));
  const boardBottom = kit.boardAt[2] - board.thickness;
  const rearFeet = [-42, 42].map((x) => kit.move(
    kit.cylinder({ d: 8, h: boardBottom - floor + 0.5 }),
    [x, 35, floor - 0.5]
  ));
  body = kit.union(body, rearFeet);

  // Rounded wax runs, all joined well into the cylindrical wall.
  const drips = [
    [8, 13], [43, 8], [79, 16], [119, 10], [158, 14],
    [199, 9], [235, 17], [274, 11], [312, 15], [342, 8]
  ].map(([a, len]) => {
    const t = a * Math.PI / 180, x = 82 * Math.cos(t), y = 82 * Math.sin(t);
    return kit.union(
      kit.move(kit.cylinder({ d: 5.5, h: len }), [x, y, H - 5 - len]),
      kit.move(kit.sphere({ d: 5.5 }), [x, y, H - 5 - len])
    );
  });
  body = kit.union(body, drips);

  // Microphone breath port, directly in front of U2.
  const [micX] = kit.onBoard(-32, -27);
  const breath = kit.move(
    kit.rotate(kit.cylinder({ d: 6, h: 12 }), [90, 0, 0]),
    [micX, -82, 13.8]
  );
  body = kit.subtract(body, breath, kit.usbOpening("U1"),
    kit.move(bodySnap.groove, [0, 0, H - 2.5]));

  // The button pin is a loose part; its cap stops against the outer wall.
  const buttonPin = kit.union(
    kit.move(kit.cube([3.2, 46.5, 3.2]), [-20, -60.75, 11.2]),
    kit.move(kit.cube([3.2, 2, 9]), [-20, -81.6, 7.7])
  );
  body = kit.subtract(body,
    kit.move(kit.cube([4.4, 12, 4.4]), [-20, -82, 10.8]),
    kit.move(kit.cube([4.4, 3, 10]), [-20, -82.1, 7.7])
  );

  // Translucent wax top: the six D7-D12 LEDs shine through as a ring.
  const lipD = inside - 2 * kit.gap;
  let lid = kit.union(
    kit.move(kit.cylinder({ d: D, h: topT }), [0, 0, H]),
    kit.move(kit.tube({ d: lipD, wall: 2, h: 5 }), [0, 0, H - 5]),
    kit.move(bodySnap.bead, [0, 0, H - 2.5])
  );
  lid = kit.subtract(lid,
    kit.move(kit.cylinder({ d: 36.5, h: 8 }), [-25, 34, H - 3]),
    kit.componentSpace("SW1", { gap: 1, up: 58 }));

  // Three overlapping, organically tapered volumes make low, middle and tip
  // flame sections. Their LED groups sit below the corresponding footprints.
  const low = kit.hull(
    kit.move(kit.sphere({ d: 36 }), [-25, 28, 70]),
    kit.move(kit.sphere({ d: 31 }), [-25, 32, 81])
  );
  const middle = kit.hull(
    kit.move(kit.sphere({ d: 30 }), [-25, 32, 79]),
    kit.move(kit.sphere({ d: 21 }), [-23, 37, 94])
  );
  const tip = kit.hull(
    kit.move(kit.sphere({ d: 20 }), [-23, 37, 92]),
    kit.move(kit.sphere({ d: 11 }), [-21, 41, 104]),
    kit.move(kit.sphere({ d: 4 }), [-19, 43, 113])
  );
  lid = kit.subtract(lid, low, middle, tip);
  const flame = kit.union(
    kit.above(low, H + topT), middle, tip,
    kit.move(kit.cylinder({ d: 42, h: 3 }), [-25, 34, H + topT]),
    kit.move(kit.cylinder({ d: 36, h: 5 }), [-25, 34, H - 1])
  );

  return { parts: [
    { name: "wax body", solid: body, color: "#f2e5c8",
      print: { rotate: [0, 0, 0] }, explode: [0, 0, 0] },
    { name: "glow top", solid: lid, color: "#ffd88a", opacity: 0.5,
      snap: bodySnap.give, print: { rotate: [180, 0, 0] }, explode: [0, 0, 45] },
    { name: "three section flame", solid: flame, color: "#ffad32", opacity: 0.55,
      print: { rotate: [0, 0, 0], supports: true }, explode: [0, 0, 105] },
    { name: "button plunger", solid: buttonPin, color: "#e8d8b8",
      print: { rotate: [0, 90, 0] }, explode: [0, -55, 0] }
  ] };
};