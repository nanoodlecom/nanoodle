# Case code: printable parts around a circuit board

You write one JavaScript file that builds the plastic parts of an object around a given board. It runs in a closed page: no network, no files, no `import` or `require`. Only `kit`, `board` and plain JavaScript exist. Write all sizes in millimetres and all angles in degrees.

```
module.exports = function (kit, board) {
  kit.boardAt = [0, 0, 9.6];        // first of all: where the board sits
  const body = kit.union( ... );
  return {
    parts: [ { name: "body", solid: body, color: "#3b4a5a", print: { rotate: [0, 0, 0] }, explode: [0, 0, 0] } ],
    lights: { "D1-D3": [0, 0, 60] },   // where the light of the board is meant to be seen
  };
};
```

Answer with the code only.

## Space

- x is right, y is away from you, **z is up**. The object stands on a table; its lowest point is the table. The front of the object faces -y.
- Everything is drawn **in its place in the finished object**. You do not lay parts out for printing; `print.rotate` does that.
- `kit.boardAt = [x, y, z]` is the place of the centre of the board's **top face**. The board always lies flat, its x and y are the x and y of the object. Its underside is at `z - board.thickness`. Set it before you call any kit function that needs the board.

## A part

| field | meaning |
|---|---|
| `name` | 1 to 40 letters, digits, spaces or dashes; each name once; not `board` or `case` |
| `solid` | the shape, in its place |
| `color` | `"#rrggbb"` |
| `opacity` | optional, more than 0 up to 1. Use 0.4 to 0.6 for a thin shade that lets light through |
| `print` | `{ rotate: [x, y, z] }`: the turn from its place in the object to how it lies on the print bed. `[180, 0, 0]` turns a lid upside down. The engine then sets it down on the bed. Add `supports: true` only when large undersides cannot be avoided |
| `explode` | `[x, y, z]`: the straight way it comes off when the object is taken apart, and how far it moves in the picture. `[0, 0, 0]` for the one part that stays |
| `snap` | optional: how far plastic must give when this part snaps in, in mm. Use the `give` of `kit.snapRing` or `kit.snapBar` |
| `pieces` | optional: say 2 when this part is meant to be 2 loose pieces |
| `bought` | optional: `true` for something you buy and do not print, such as a speaker, a battery or a motor. It needs its real size and no `print`. Draw these, so that the plastic leaves room for them |

Do not draw the board, its components, or screws: the engine knows the board, and a screw would count as cutting into plastic.

## Where the lights are seen

`lights`, beside `parts`, says for **every light of the board** where its light comes out: the middle of the flame, window or shade that it lights, as `[x, y, z]` in the finished object. Write lights that belong together in one line, `"D1-D6"` or `"D1, D4"`. A light that is not meant for an opening gets a text instead, such as `"glows through the thin wall"`.

```
lights: { "D1-D6": [0, 0, 104], "D7-D12": "glows through the wall of the body", "D13": "only for the maker" }
```

Light goes straight and gets weaker fast. Through a neck of 5 mm that is 60 mm away comes less than a hundredth of it. So bring the board close below the flame, 10 to 20 mm, and keep the way to it half as wide as it is long or wider. Put a tube around a group of lights that shall not mix with others. A clear rod that is bought (`bought: true`, `opacity` below 1) carries light when its lower end is 5 mm or less above the light; printed plastic only lets it through.

## The board

`board` is read-only. Take every position from it, because the board may change.

```
board.width, board.height, board.thickness      // size in x, y and z
board.outline      // [[x, y], ...]
board.holes        // [{ x, y, d }]  holes for screws
board.components   // [{ ref, what, x, y, side: "top" | "bottom", tall, box: { min: [x, y, z], max: [x, y, z] }, w, h, rotation, under }]
board.plugs        // [{ ref, usb, x, y, z, faces: [dx, dy] }]  connectors that face outward; x, y, z is the middle of the mouth
```

`box` is the room a component takes as it lies. `w` and `h` are its size before it was turned by `rotation`, so use `box` for places and sizes. `under` is how far its pins stick out on the other side of the board, over the same area. These positions count from the centre of the board's top face. `kit.onBoard(x, y, z = 0)` turns them into a place in the object: `const [x, y, z] = kit.onBoard(d1.x, d1.y)`.

## The kit

New solids are **centred on x = 0, y = 0 and stand on z = 0** (a sphere is centred on 0, 0, 0). Every function returns a new solid and changes nothing else. An unknown name or option is an error that lists what there is.

**Shapes**

- `kit.cube([x, y, z])`
- `kit.roundedBox([x, y, z], r, { top, bottom })` upright edges rounded by r; `top: true` and `bottom: true` round those edges too
- `kit.cylinder({ d, h })`, `kit.cone({ d1, d2, h })` (d1 below, d2 above), `kit.sphere({ d })`
- `kit.tube({ d, wall, h })` d is the outside
- `kit.tray([x, y, z], { r, wall, floor })` a rounded box, open at the top
- `kit.lathe([[r, z], ...], { wall, open })` turns an outline around the z axis. Each point is [distance from the axis, height], in order around the edge; start and end on the axis (r = 0) for a full shape. With `wall` it is hollow with a wall of that thickness, and `open: "bottom"`, `"top"` or `"both"` leaves that end open (that end must be flat)
- `kit.extrude([[x, y], ...], h, { holes: [[[x, y], ...]], twist, top })` an outline pulled up; `twist` in degrees, `top` scales the upper end
- `kit.circle(d)`, `kit.rectangle([x, y], r)` outlines for extrude
- `kit.hull(a, b, ...)` the tight skin around solids: good for soft, organic shapes
- `kit.warp(solid, ([x, y, z]) => [x, y, z], { detail: 2 })` moves every point, for a bent flame or a wavy wall. Keep it gentle; a fold is an error

**Together**

- `kit.union(a, b, ...)`, `kit.subtract(a, b, ...)`, `kit.intersect(a, b, ...)` take solids and lists of solids
- `kit.move(s, [x, y, z])`, `kit.rotate(s, [x, y, z])` (around the origin, first x, then y, then z; so turn first, then move), `kit.scale(s, n)`, `kit.mirror(s, "x")`
- `kit.around(n, s)` n copies of s turned evenly around the z axis
- `kit.above(s, z)`, `kit.below(s, z)` the part of s above or below a height
- `kit.bounds(s)` gives `{ min, max, size, center }`

**Board and hardware**

- `kit.gap` is 0.2, the room to leave on each side between parts that slide into each other
- `kit.boardPosts({ from, d })` a post under every hole of the board, from height `from` up to the underside, with a hole for a self-tapping screw that fits. Start 0.5 mm inside the floor so that it joins. There must be 4 mm or more between `from` and the underside
- `kit.boardOutline(grow)` the outline of the board in its place, larger by `grow`, for `kit.extrude`
- `kit.usbOpening(ref)` and `kit.plugOpening(ref, { margin, w, h })`: the room a plug needs, from the connector outward. Subtract it from **every** part that stands in front of the connector, not only from the wall
- `kit.boardSpace({ gap: 0.5, up: 0 })` the room of the board with everything on it; `up` adds room above it. Subtract it from ribs and ledges that could touch
- `kit.componentSpace(ref, { gap: 0.5, up: 0 })` the same for one component: a window over a light or a button
- `kit.screwPost({ h, screw, d })` a post that stands on z = 0, with its screw hole open at the top; `screw` is 2, 2.5, 3 or 4
- `kit.screwHole({ h, screw })` **to subtract**: the hole through a plate of thickness h that stands on z = 0, with the screw head sunk into its top. Turn it by `[180, 0, 0]` for a screw from below. The head takes 1.8, 2.1, 2.6 or 3.3 mm, so the plate must be 1 mm thicker than that
- `kit.snapRing({ d })` gives `{ bead, groove, give }` for a round part that snaps into another; d is the outside of the inner part. Add `bead` to the inner part and subtract `groove` from the outer part, both moved to the same height. The wall around the groove must be 1.7 mm or more. Make the hole 0.5 mm wider on the way to the groove, so that the bead only squeezes through the last 2 or 3 mm. A ring narrower than about 25 mm is too stiff to click well: cut slits into it, so that tongues 8 to 11 mm long and 1 mm thick can bend by 0.3 mm
- `kit.snapBar({ length })` the same for straight sides: it lies along x, its flat back on y = 0, and points to +y
- `kit.grille({ d, h, hole, pitch })` or `{ size: [x, y], ... }` many small pins **to subtract**, for sound or air

## What is checked

1. **solid**: each part is closed and in one piece. Pieces that are joined must overlap by 0.5 mm; touching is not enough.
2. **apart**: no two parts take the same place.
3. **board**: no part goes through the board or a component. Components are boxes of w x h x tall, turned by their rotation. Leave 0.3 mm or more beside them; less than 0.15 mm is a fault, because parts are never placed exactly.
4. **rests**: plastic touches the underside of the board on both sides of its middle, and every hole of the board stands over a screw hole that is 4 mm deep or more (or has a peg through it).
5. **plug**: a plug 12 mm wide, 7 mm high and 25 mm long reaches each connector in `board.plugs`, its cable has a way out, and it does not hit the table. With a USB-C socket on top of the board, the board's top must be 2 mm or more above the table.
6. **buttons**: nothing closed lies over a button of the board. Leave an opening that is at most 15 mm deep, or let a loose pin or a tongue (cut free on three sides, ending 1 mm or less above the button) press it. The button is pressed **from above**: a loose pin stands upright on it and ends at the outside over it. A pin that lies sideways and comes out of the wall does not press it.
7. **lights**: from every light to the place that `lights` names for it: that the place is at an opening, that nothing opaque stands in the way, and how much of the light fits through the narrowest place. Less than 2 % is a fault for a flame or a shade that has to glow, and less than 0.5 % for a plain hole, through which one sees the light itself. The check stays open, which is no pass, with less than 4 % or 1.5 %, and for every light that the code does not name. How bright it gets is not worked out. So a board whose lights shine into a flame or a window at the top sits high, close below it, on posts or brackets.
8. **walls**: nothing is thinner than 0.8 mm. Use 1.2 mm for a shade, 1.6 to 2.4 mm for walls.
9. **print**: each part fits in 180 x 180 x 180 mm as printed, lies on a flat face and does not fall over.
10. **overhangs**: undersides steeper than 50 degrees from upright are measured. More than 20 mm2 that hang free in one part is a fault. Bridges up to 16 mm between two walls and ledges up to 1 mm are fine. A printer fills a bridge with lines in one direction, so a flat ceiling with a hole in it does not count as a bridge: make the floor of a sunk hole a cone. Slope undersides by 45 degrees, let brackets run out to an edge on the wall, or turn the part.
11. **assembly**: part after part can leave in a straight line along its `explode`, and the board can leave too (up, down or sideways). The board is laid in first and the lid closes it, so nothing may reach over the board's edge or its connectors except the part that comes off. Pushed back in, each part must come to rest against another one (or stand on the table): a part that hovers more than 0.5 mm away is a fault. A part that snaps is moved out step by step: it may squeeze past plastic for 4 mm of its way at most, and two closed rings may not have to stretch by more than 2.5 %.
12. **fit**: parts that slide past each other, and the board, have 0.1 mm or more of room sideways. Leave `kit.gap` on each side; leave 0.6 to 1 mm around the board.

If a fault is meant, say so beside `parts`, and it becomes a note: `return { parts, onPurpose: { "J2": "battery lead, plugged in before the lid goes on", "hole 3": "no room for a post" } }`. This is for connectors, buttons, lights and holes of the board (numbered from 1) only.

## Good habits

- Work from the board outward: floor 2, then 5 to 6 mm of room for solder joints and screws, then the board, then the tallest component and 1 mm of air, then the lid.
- Something must hold the lid: a snap, or screws from below into posts. Something must hold a board without holes: let a lip or ribs of the lid end `kit.gap` above it.
- The mouth of a connector should be close behind the wall, within 15 mm. A connector that sticks into the wall would lock the board in place.
- A round lid can be put on at any angle. If it has an opening for a plug or a button, give the body a rib and the lid a slot for it, so that it only goes in one way round.
- Only a straight plug up to 12 x 7 mm is checked. Plugs that turn sideways or down need more room.
- Print a lid upside down, and a body on its floor. Put the good face on the bed.
- Make it look like the thing that was asked for. A candle is not a box: use `lathe`, `hull`, `warp` and rounded edges.

## When a report comes back

The engine answers with a report. Lines that start with `FAILED` name the part, the place in the millimetres of the finished object, and what to do. Lines that start with `OPEN` could not be checked, mostly because the code does not say something: add it. Errors in the code name the line of `case.js`. Mend the cause and keep what holds. `console.log` shows up in the report; `kit.bounds(solid)` helps to find out where something is.

## Example 1: a box with a snap lid

```json board=box
{"width":60,"height":40,"thickness":1.6,"outline":[[-30,-20],[30,-20],[30,20],[-30,20]],
 "holes":[{"x":-26,"y":-16,"d":2.7},{"x":26,"y":-16,"d":2.7},{"x":26,"y":16,"d":2.7},{"x":-26,"y":16,"d":2.7}],
 "components":[{"ref":"J1","what":"USB-C socket","x":-26.5,"y":0,"rotation":270,"side":"top","w":9,"h":7.4,"tall":3.2},
  {"ref":"U1","x":-4,"y":8,"rotation":0,"side":"top","w":10,"h":10,"tall":1.2},
  {"ref":"D1","what":"light","x":8,"y":0,"rotation":0,"side":"top","w":5,"h":5,"tall":1.6},
  {"ref":"C1","x":14,"y":-10,"rotation":0,"side":"bottom","w":3.2,"h":1.6,"tall":1.6}]}
```

```js case=box
// A box: the board on four posts, and a lid that snaps in along its two long sides.
module.exports = function (kit, board) {
  const wall = 2, floor = 2, air = 1, r = 5, H = 24;
  const inX = board.width + 2 * air, inY = board.height + 2 * air;
  const X = inX + 2 * wall, Y = inY + 2 * wall, g = kit.gap;
  kit.boardAt = [0, 0, floor + 6 + board.thickness];          // 6 mm under the board for solder joints and screws

  // lip of the lid: it slides into the box with a gap of g all around
  const lipX = inX - 2 * g, lipY = inY - 2 * g, lipH = 5;
  const snap = kit.snapBar({ length: 30 });
  const both = (bar) => { const one = kit.move(bar, [0, lipY / 2, H - 2.5]); return kit.union(one, kit.rotate(one, [0, 0, 180])); };

  let base = kit.union(kit.tray([X, Y, H], { r, wall, floor }), kit.boardPosts({ from: floor - 0.5 }));
  base = kit.subtract(base, kit.usbOpening("J1"), both(snap.groove));

  const lip = kit.subtract(kit.roundedBox([lipX, lipY, lipH + 0.5], r - wall), kit.move(kit.roundedBox([lipX - 3.2, lipY - 3.2, lipH + 2], r - wall - 1.5), [0, 0, -1]));
  let lid = kit.union(kit.move(kit.roundedBox([X, Y, 2.4], r), [0, 0, H]), kit.move(lip, [0, 0, H - lipH]), both(snap.bead));
  const [x, y] = kit.onBoard(8, 0);                            // the light D1 sits there on the board
  lid = kit.subtract(lid, kit.move(kit.cylinder({ d: 8, h: 10 }), [x, y, H - 2]));

  return { parts: [
    { name: "base", solid: base, color: "#3b4a5a", print: { rotate: [0, 0, 0] }, explode: [0, 0, 0] },
    { name: "lid", solid: lid, color: "#e8a33d", snap: snap.give, print: { rotate: [180, 0, 0] }, explode: [0, 0, 45] },
  ], lights: { "D1": [x, y, H + 2.4] } };                      // seen in the hole of the lid
};
```

## Example 2: a round light, for a board without screw holes

```json board=lamp
{"width":44,"height":44,"thickness":1.6,
 "outline":[[22,0],[21.25,5.69],[19.05,11],[15.56,15.56],[11,19.05],[5.69,21.25],[0,22],[-5.69,21.25],[-11,19.05],[-15.56,15.56],[-19.05,11],[-21.25,5.69],[-22,0],[-21.25,-5.69],[-19.05,-11],[-15.56,-15.56],[-11,-19.05],[-5.69,-21.25],[0,-22],[5.69,-21.25],[11,-19.05],[15.56,-15.56],[19.05,-11],[21.25,-5.69]],
 "holes":[],
 "components":[{"ref":"J1","what":"USB-C socket","x":0,"y":-18.3,"rotation":0,"side":"top","w":9,"h":7.4,"tall":3.2},
  {"ref":"D1","what":"light","x":0,"y":4,"rotation":0,"side":"top","w":5,"h":5,"tall":1.6}]}
```

```js case=lamp
// A round light: a body that holds the board, and a thin shade that snaps into it.
module.exports = function (kit, board) {
  const wall = 2, floor = 2, air = 0.6;                      // air: room around the board's edge
  const inside = board.width + 2 * air, outside = inside + 2 * wall, H = 20;
  kit.boardAt = [0, 0, floor + 6 + board.thickness];         // 6 mm under the board for solder joints
  const [, , top] = kit.boardAt, under = top - board.thickness;

  // The snap: a ridge around the shade's lip, and a groove in the body for it.
  const lipD = inside - 2 * kit.gap, snap = kit.snapRing({ d: lipD }), snapZ = H - 2;

  let body = kit.subtract(kit.cylinder({ d: outside, h: H }), kit.move(kit.cylinder({ d: inside, h: H }), [0, 0, floor]));
  const foot = kit.move(kit.cylinder({ d: 5, h: under - floor + 0.5 }), [board.width / 2 - 3, 0, floor - 0.5]);
  body = kit.union(body, kit.rotate(kit.around(4, foot), [0, 0, 45]));
  body = kit.subtract(body, kit.usbOpening(), kit.move(snap.groove, [0, 0, snapZ]));

  // The shade starts as wide as the lip and flares out at 45 degrees, so that it prints standing up without support.
  const r = outside / 2, l = lipD / 2;
  const profile = [[0, 0], [l, 0], [r, r - l], [r, 9], [r - 2, 20], [r - 9, 34], [r - 18, 45], [r - 23, 52], [0, 54]];
  const hood = kit.move(kit.lathe(profile, { wall: 1.2, open: "bottom" }), [0, 0, H]);
  // the lip reaches down to just above the board, so that the board cannot lift; the plug passes through it too
  const lip = kit.subtract(kit.move(kit.tube({ d: lipD, wall: 1.6, h: H + 1 - top - kit.gap }), [0, 0, top + kit.gap]), kit.usbOpening());
  const shade = kit.union(hood, lip, kit.move(snap.bead, [0, 0, snapZ]));

  return { parts: [
    { name: "body", solid: body, color: "#4a3b32", print: { rotate: [0, 0, 0] }, explode: [0, 0, 0] },
    { name: "shade", solid: shade, color: "#ffd9a0", opacity: 0.5, snap: snap.give, print: { rotate: [0, 0, 0] }, explode: [0, 0, 45] },
  ], lights: { "D1": [0, 0, H + 20] } };                       // the middle of the shade
};
```

## Example 3: a speaker, with a bought part and screws from below

The board is that of example 1.

```js case=speaker board=box
// A speaker: everything hangs in the housing, and a base plate with the board closes it from below with four screws.
module.exports = function (kit, board) {
  const D = 92, wall = 2, plate = 4, H = 62, topT = 2.4;
  kit.boardAt = [0, 0, plate + 5 + board.thickness];

  const speakerD = 40, speakerH = 6, speakerZ = H - topT - speakerH;
  const speaker = kit.move(kit.cylinder({ d: speakerD, h: speakerH }), [0, 0, speakerZ]);

  const places = [70, 110, 250, 290].map((a) => [37.5 * Math.cos(a * Math.PI / 180), 37.5 * Math.sin(a * Math.PI / 180)]);
  let housing = kit.subtract(kit.cylinder({ d: D, h: H - plate }), kit.move(kit.cylinder({ d: D - 2 * wall, h: H }), [0, 0, -topT - plate]));
  housing = kit.move(housing, [0, 0, plate]);
  // posts reach from the base plate up into the top; the screw holes open downward
  const post = kit.move(kit.rotate(kit.screwPost({ h: H - plate - 1, screw: 3 }), [180, 0, 0]), [0, 0, H - 1]);
  const ring = kit.move(kit.tube({ d: speakerD + 0.6 + 3.2, wall: 1.6, h: speakerH + 0.5 }), [0, 0, speakerZ]);
  housing = kit.union(housing, ring, places.map(([x, y]) => kit.move(post, [x, y, 0])));
  housing = kit.subtract(housing, kit.move(kit.grille({ d: 34, h: 10 }), [0, 0, H - 5]), kit.usbOpening());

  const screw = kit.move(kit.rotate(kit.screwHole({ h: plate, screw: 3 }), [180, 0, 0]), [0, 0, plate]);
  const rim = kit.subtract(kit.move(kit.tube({ d: D - 2 * wall - 2 * kit.gap, wall: 1.6, h: 3.5 }), [0, 0, plate - 0.5]), kit.usbOpening());
  let base = kit.union(kit.cylinder({ d: D, h: plate }), rim, kit.boardPosts({ from: plate - 0.5 }));
  base = kit.subtract(base, places.map(([x, y]) => kit.move(screw, [x, y, 0])));
  return { parts: [
    { name: "housing", solid: housing, color: "#e9e4da", print: { rotate: [180, 0, 0] }, explode: [0, 0, 0] },
    { name: "speaker", solid: speaker, color: "#2b2b2b", bought: true, explode: [0, 0, -75] },
    { name: "base", solid: base, color: "#8c5a3c", print: { rotate: [0, 0, 0] }, explode: [0, 0, -125] },
  ], lights: { "D1": "only for the maker, the housing covers it" } };
};
```
