// What case code gets to build with. Runs in the locked page and in Node alike; knows nothing of files or the network.
// Millimetres and degrees, z up. New solids are centred on x = 0, y = 0 and stand on z = 0.
import { PLUG } from "./case-board.mjs";

export const GAP = 0.2;
export const SCREWS = {
  2: { pilot: 1.6, clear: 2.4, head: 4.2, headH: 1.8 },
  2.5: { pilot: 2.05, clear: 2.9, head: 5.2, headH: 2.1 },
  3: { pilot: 2.5, clear: 3.4, head: 6.2, headH: 2.6 },
  4: { pilot: 3.4, clear: 4.5, head: 8.2, headH: 3.3 },
};
export const screwFor = (hole) => Object.keys(SCREWS).map(Number).sort((a, b) => b - a).find((s) => s <= hole - 0.15) || 2;

const show = (v) => { try { const s = typeof v === "function" ? "a function" : JSON.stringify(v); return s === undefined ? String(v) : s.slice(0, 80); } catch { return "an object"; } };

export function makeKit({ Manifold, CrossSection }, board) {
  const bad = (fn, why) => { throw Error(`kit.${fn}: ${why}`); };
  const num = (fn, name, v, { min = -1e4, more = false, def } = {}) => {
    if (v === undefined && def !== undefined) return def;
    if (typeof v !== "number" || !Number.isFinite(v)) bad(fn, `${name} must be a number of mm, got ${show(v)}`);
    if (more ? v <= min : v < min) bad(fn, `${name} must be ${more ? "more than" : "at least"} ${min}, got ${v}`);
    if (v > 1e4) bad(fn, `${name} is ${v} mm, more than 10 m`);
    return v;
  };
  const vec = (fn, name, v, len = 3) => {
    if (!Array.isArray(v) || v.length !== len) bad(fn, `${name} must be ${len === 3 ? "[x, y, z]" : "[x, y]"}, got ${show(v)}`);
    return v.map((c, i) => num(fn, `${name}[${i}]`, c));
  };
  const opts = (fn, o, example, known) => {
    if (!o || typeof o !== "object" || Array.isArray(o)) bad(fn, `takes one object, such as kit.${fn}(${example}), got ${show(o)}`);
    for (const k of Object.keys(o)) if (!known.includes(k)) bad(fn, `does not know "${k}". It takes ${known.join(", ")}`);
    return o;
  };
  const is = (s) => s instanceof Manifold;
  const solid = (fn, s, what = "a solid") => {
    if (is(s)) return s;
    if (Array.isArray(s)) return all(fn, [s]);
    return bad(fn, `needs ${what} made by the kit, got ${show(s)}${s && typeof s === "object" && is(s.bead) ? " (kit.snapRing gives { bead, groove }: use one of them)" : ""}`);
  };
  const all = (fn, list) => {
    const flat = list.flat(Infinity);
    if (!flat.length) bad(fn, "got nothing to work on");
    for (const s of flat) if (!is(s)) bad(fn, `every item must be a solid made by the kit, got ${show(s)}`);
    return flat.length === 1 ? flat[0] : Manifold.union(flat);
  };
  const turns = (r) => Math.max(16, Math.min(160, Math.ceil((2 * Math.PI * r) / 0.6 / 4) * 4));
  const radius = (fn, o, dName = "d", rName = "r") => {
    if (o[dName] === undefined && o[rName] !== undefined) return num(fn, rName, o[rName], { min: 0, more: true });
    return num(fn, dName, o[dName], { min: 0, more: true }) / 2;
  };
  const points = (fn, pts) => {
    if (!Array.isArray(pts) || pts.length < 3) bad(fn, `needs at least 3 points such as [[0, 0], [10, 0], [10, 5]], got ${show(pts)}`);
    const p = pts.map((q, i) => vec(fn, `point ${i}`, q, 2));
    const a = p[0], b = p[p.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) p.pop();
    return p;
  };
  const shape = (fn, pts) => {
    const p = points(fn, pts), flat = CrossSection.evenOdd([p]);
    const sum = Math.abs(p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q[0] * r[1] - r[0] * q[1]; }, 0) / 2);
    if (Math.abs(flat.area() - sum) > 0.005 * sum + 1e-4) bad(fn, "the outline crosses itself. List the points in order around the edge");
    if (flat.isEmpty() || sum < 1e-6) bad(fn, "the points enclose no area");
    return flat;
  };
  const scaleBox = (b) => ({ min: [...b.min], max: [...b.max], size: b.max.map((v, i) => v - b.min[i]), center: b.max.map((v, i) => (v + b.min[i]) / 2) });

  let at = [0, 0, 0], used = null;
  const place = (fn) => { used ||= fn; return at; };
  const component = (fn, ref) => board.components.find((c) => c.ref === ref) || bad(fn, `the board has no component ${show(ref)}. It has ${board.components.map((c) => c.ref).join(", ") || "none"}`);
  const boxOf = (c, g = 0, up = 0) => {
    const low = c.side === "top" ? 0 : -board.thickness - c.tall;
    return Manifold.cube([c.w + 2 * g, c.h + 2 * g, c.tall + 2 * g + up], true).rotate([0, 0, c.rotation]).translate([c.x, c.y, low + c.tall / 2 + up / 2]);
  };
  const board2d = (g = 0) => { const s = new CrossSection([board.outline]); return g ? s.offset(g, "Round", 2, 48) : s; };

  const kit = {
    gap: GAP,
    get boardAt() { return [...at]; },
    set boardAt(v) {
      const next = vec("boardAt", "the place of the board's top face centre", v);
      if (used && next.some((c, i) => c !== at[i])) bad("boardAt", `must be set before kit.${used} is used, because that already needed the board's place`);
      at = next;
    },

    // --- shapes
    cube(size, o = {}) {
      const s = typeof size === "number" ? [size, size, size] : vec("cube", "size", size);
      s.forEach((v, i) => num("cube", `size[${i}]`, v, { min: 0, more: true }));
      return Manifold.cube(s, true).translate([0, 0, o.center ? 0 : s[2] / 2]);
    },
    cylinder(o) {
      opts("cylinder", o, "{ d: 20, h: 5 }", ["d", "r", "h", "center"]);
      const r = radius("cylinder", o), h = num("cylinder", "h", o.h, { min: 0, more: true });
      return Manifold.cylinder(h, r, r, turns(r), !!o.center);
    },
    cone(o) {
      opts("cone", o, "{ d1: 20, d2: 8, h: 15 }", ["d1", "d2", "h", "center"]);
      const a = num("cone", "d1 (the bottom)", o.d1, { min: 0 }) / 2, b = num("cone", "d2 (the top)", o.d2, { min: 0, def: 0 }) / 2, h = num("cone", "h", o.h, { min: 0, more: true });
      if (a + b === 0) bad("cone", "d1 and d2 are both 0");
      const c = a > 0 ? Manifold.cylinder(h, a, b, turns(Math.max(a, b)), !!o.center) : Manifold.cylinder(h, b, 0, turns(b), !!o.center).mirror([0, 0, 1]).translate([0, 0, o.center ? 0 : h]);
      return c;
    },
    sphere(o) {
      opts("sphere", o, "{ d: 20 }", ["d", "r"]);
      const r = radius("sphere", o);
      return Manifold.sphere(r, Math.min(96, turns(r)));
    },
    roundedBox(size, r = 2, o = {}) {
      const [x, y, z] = vec("roundedBox", "size", size).map((v, i) => num("roundedBox", `size[${i}]`, v, { min: 0, more: true }));
      if (typeof r === "object") bad("roundedBox", "the second value is the corner radius, such as kit.roundedBox([60, 40, 20], 4, { top: true })");
      num("roundedBox", "the corner radius", r, { min: 0, more: true });
      opts("roundedBox", o, "[60, 40, 20], 4, { top: true }", ["top", "bottom"]);
      const most = Math.min(x, y, ...(o.top || o.bottom ? [o.top && o.bottom ? z : 2 * z] : [])) / 2;
      r = Math.min(r, most - 0.01);
      if (r <= 0) bad("roundedBox", "the corner radius does not fit");
      const q = Math.max(24, Math.min(48, turns(r))), ball = Manifold.sphere(r, q), rod = Manifold.cylinder(0.01, r, r, q), at4 = [];
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const px = sx * (x / 2 - r), py = sy * (y / 2 - r);
        at4.push(o.bottom ? ball.translate([px, py, r]) : rod.translate([px, py, 0]));
        at4.push(o.top ? ball.translate([px, py, z - r]) : rod.translate([px, py, z - 0.01]));
      }
      return Manifold.hull(at4);
    },
    tube(o) {
      opts("tube", o, "{ d: 30, wall: 2, h: 10 }", ["d", "r", "wall", "h"]);
      const r = radius("tube", o), w = num("tube", "wall", o.wall, { min: 0, more: true }), h = num("tube", "h", o.h, { min: 0, more: true });
      if (w >= r) bad("tube", `a wall of ${w} leaves no hole in a tube of ${2 * r}`);
      return Manifold.cylinder(h, r, r, turns(r)).subtract(Manifold.cylinder(h + 2, r - w, r - w, turns(r)).translate([0, 0, -1]));
    },
    tray(size, o = {}) {
      const [x, y, z] = vec("tray", "size", size);
      opts("tray", o, "[60, 40, 20], { r: 4, wall: 2, floor: 2 }", ["r", "wall", "floor"]);
      const w = num("tray", "wall", o.wall, { min: 0, more: true, def: 2 }), f = num("tray", "floor", o.floor, { min: 0, more: true, def: w }), r = num("tray", "r", o.r, { min: 0, more: true, def: 3 });
      if (2 * w >= Math.min(x, y) || f >= z) bad("tray", "the walls leave no room inside");
      return kit.roundedBox([x, y, z], r).subtract(kit.roundedBox([x - 2 * w, y - 2 * w, z], Math.max(0.5, r - w)).translate([0, 0, f]));
    },
    lathe(profile, o = {}) {
      opts("lathe", o, "[[0, 0], [20, 0], [12, 30], [0, 30]], { wall: 2, open: \"bottom\" }", ["wall", "open", "degrees"]);
      const p = points("lathe", profile);
      if (p.some((q) => q[0] < -1e-9)) bad("lathe", "each point is [distance from the axis, height], and the distance cannot be negative");
      let s = shape("lathe", p);
      const far = Math.max(...p.map((q) => q[0]));
      if (o.wall !== undefined) {
        const w = num("lathe", "wall", o.wall, { min: 0, more: true });
        if (!["bottom", "top", "both", "none", undefined].includes(o.open)) bad("lathe", 'open must be "bottom", "top", "both" or "none"');
        let whole = s.add(s.mirror([1, 0])); // both halves, so that the axis is not taken for an edge
        const b = s.bounds();
        for (const end of ["bottom", "top"]) if (o.open === end || o.open === "both") {
          // the wall runs on past an open end, and so does the hollow inside it
          const z = end === "bottom" ? b.min[1] : b.max[1], rim = s.intersect(CrossSection.square([4 * far, 0.02], true).translate([0, z])), half = rim.isEmpty() ? 0 : rim.bounds().max[0];
          if (half <= w + 0.5) bad("lathe", `open: "${o.open}" needs a flat ${end} wider than the wall, here the outline ends at a distance of ${half.toFixed(1)} from the axis`);
          whole = whole.add(CrossSection.square([2 * half, 3 * w + 2], true).translate([0, z + (end === "bottom" ? -1 : 1) * (1.5 * w + 1 - 0.005)]));
        }
        const inner = whole.offset(-w, "Round", 2, 64);
        if (inner.isEmpty()) bad("lathe", `a wall of ${w} fills the whole shape`);
        s = s.subtract(inner);
      }
      const deg = num("lathe", "degrees", o.degrees, { min: 0, more: true, def: 360 });
      return Manifold.revolve(s, turns(far), Math.min(360, deg));
    },
    extrude(outline, h, o = {}) {
      opts("extrude", o, "[[0, 0], [10, 0], [5, 8]], 4, { twist: 30 }", ["holes", "twist", "top"]);
      num("extrude", "the height", h, { min: 0, more: true });
      let s = shape("extrude", outline);
      for (const hole of o.holes || []) s = s.subtract(shape("extrude (hole)", hole));
      const twist = num("extrude", "twist", o.twist, { def: 0 }), top = num("extrude", "top", o.top, { min: 0, def: 1 });
      return Manifold.extrude(s, h, twist ? Math.ceil(Math.max(Math.abs(twist) / 3, h / 2)) : 0, twist, [top, top]);
    },
    hull(...s) { return Manifold.hull(s.flat(Infinity).map((q) => solid("hull", q))); },
    warp(s, fn, o = {}) {
      if (typeof fn !== "function") bad("warp", "the second value is a function ([x, y, z]) => [x, y, z]");
      const detail = num("warp", "detail", o.detail, { min: 0.3, def: 2 });
      const many = solid("warp", s).surfaceArea() / (0.4 * detail * detail);
      if (many > 250000) bad("warp", `a detail of ${detail} mm gives about ${Math.round(many / 1000)} thousand triangles here, use ${Math.ceil(detail * Math.sqrt(many / 150000) * 10) / 10} or more`);
      return solid("warp", s).refineToLength(detail).warp((v) => {
        const r = vec("warp", "what the function returns", fn([v[0], v[1], v[2]]));
        v[0] = r[0]; v[1] = r[1]; v[2] = r[2];
      });
    },

    // --- outlines for extrude
    circle(d, n) { num("circle", "the diameter", d, { min: 0, more: true }); n ||= turns(d / 2); return Array.from({ length: n }, (_, i) => [(d / 2) * Math.cos((2 * Math.PI * i) / n), (d / 2) * Math.sin((2 * Math.PI * i) / n)]); },
    rectangle(size, r = 0) {
      const [x, y] = vec("rectangle", "size", size, 2);
      if (!(r > 0)) return [[-x / 2, -y / 2], [x / 2, -y / 2], [x / 2, y / 2], [-x / 2, y / 2]];
      r = Math.min(r, Math.min(x, y) / 2 - 0.01);
      const k = Math.max(4, turns(r) / 4), out = [];
      [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sx, sy], c) => { for (let i = 0; i <= k; i++) { const a = (c + i / k) * (Math.PI / 2); out.push([sx * (x / 2 - r) + r * Math.cos(a), sy * (y / 2 - r) + r * Math.sin(a)]); } });
      return out;
    },

    // --- putting solids together
    union(...s) { return all("union", s); },
    subtract(a, ...b) { const s = solid("subtract", a); return b.length ? s.subtract(all("subtract", b)) : s; },
    intersect(a, ...b) { return b.flat(Infinity).reduce((x, y) => x.intersect(solid("intersect", y)), solid("intersect", a)); },
    move(s, v) { return solid("move", s).translate(vec("move", "the distance", v)); },
    rotate(s, v) { return solid("rotate", s).rotate(vec("rotate", "the angles", v)); },
    scale(s, v) { return solid("scale", s).scale(typeof v === "number" ? [v, v, v] : vec("scale", "the factor", v)); },
    mirror(s, axis) { const k = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[axis]; if (!k) bad("mirror", 'the axis must be "x", "y" or "z"'); return solid("mirror", s).mirror(k); },
    around(n, s) { num("around", "the number of copies", n, { min: 1 }); const one = solid("around", s, "a count, then a solid"); return Manifold.union(Array.from({ length: Math.round(n) }, (_, i) => one.rotate([0, 0, (360 * i) / Math.round(n)]))); },
    above(s, z) { return solid("above", s).trimByPlane([0, 0, 1], num("above", "z", z)); },
    below(s, z) { return solid("below", s).trimByPlane([0, 0, -1], -num("below", "z", z)); },
    bounds(s) { const m = solid("bounds", s); if (m.isEmpty()) bad("bounds", "the solid is empty"); return scaleBox(m.boundingBox()); },

    // --- hardware
    screwPost(o) {
      opts("screwPost", o, "{ h: 12, screw: 2.5 }", ["h", "screw", "d", "depth"]);
      const k = screw("screwPost", o.screw), h = num("screwPost", "h", o.h, { min: 0, more: true }), d = num("screwPost", "d", o.d, { def: (o.screw ?? 2.5) + 4 });
      if (d < k.pilot + 2.4) bad("screwPost", `a post of ${d} mm is too thin around a ${o.screw ?? 2.5} mm screw, at least ${(k.pilot + 2.4).toFixed(1)}`);
      const depth = Math.min(h, num("screwPost", "depth", o.depth, { min: 4, def: 12 }));
      if (depth < 4) bad("screwPost", `a screw needs at least 4 mm to hold, this post is ${h} mm`);
      return Manifold.cylinder(h, d / 2, d / 2, turns(d / 2)).subtract(Manifold.cylinder(depth + 1, k.pilot / 2, k.pilot / 2, 24).translate([0, 0, h - depth]));
    },
    screwHole(o) {
      opts("screwHole", o, "{ h: 3, screw: 2.5 }", ["h", "screw", "head"]);
      const k = screw("screwHole", o.screw), h = num("screwHole", "h", o.h, { min: 0, more: true }), shaft = Manifold.cylinder(h + 2, k.clear / 2, k.clear / 2, 32).translate([0, 0, -1]);
      return o.head === false ? shaft : shaft.add(Manifold.cylinder(30, k.head / 2, k.head / 2, 40).translate([0, 0, h - k.headH]));
    },
    snapRing(o) {
      opts("snapRing", o, "{ d: 50 }", ["d", "gap"]);
      const r = num("snapRing", "d (outside of the inner part)", o.d, { min: 12 }) / 2, g = num("snapRing", "gap", o.gap, { min: 0.1, def: GAP }), give = Math.min(0.35, 0.015 * r), { bead, groove } = snap(give, g);
      const ring = (p) => Manifold.revolve(new CrossSection([p.map(([x, z]) => [r + x, z])]), turns(r));
      return { bead: ring(bead), groove: ring(groove), give: +give.toFixed(3), deep: give + 2 * g };
    },
    snapBar(o) {
      opts("snapBar", o, "{ length: 20 }", ["length", "gap"]);
      const l = num("snapBar", "length", o.length, { min: 3 }), g = num("snapBar", "gap", o.gap, { min: 0.1, def: GAP }), give = 0.3, { bead, groove } = snap(give, g);
      // the outline is drawn in (out, up) and laid along x, so that it points to +y
      const bar = (p, long) => Manifold.extrude(new CrossSection([p]), long, 0, 0, [1, 1], true).rotate([90, 0, 90]);
      return { bead: bar(bead, l), groove: bar(groove, l + 4 * g), give, deep: give + 2 * g };
    },
    grille(o) {
      opts("grille", o, "{ d: 36, h: 4, hole: 2.4, pitch: 4 }", ["d", "size", "h", "hole", "pitch"]);
      const hole = num("grille", "hole", o.hole, { min: 0.8, def: 2.4 }), pitch = num("grille", "pitch", o.pitch, { def: hole + 1.6 }), h = num("grille", "h", o.h, { min: 0, more: true });
      if (pitch < hole + 0.8) bad("grille", `a pitch of ${pitch} leaves less than 0.8 mm between holes of ${hole}`);
      const [x, y] = o.size ? vec("grille", "size", o.size, 2) : [o.d, o.d].map((v) => num("grille", "d", v, { min: hole }));
      const pins = [], pin = Manifold.cylinder(h, hole / 2, hole / 2, 20), rows = Math.ceil(y / 2 / (pitch * 0.866));
      for (let j = -rows; j <= rows; j++) for (let i = -Math.ceil(x / pitch); i <= Math.ceil(x / pitch); i++) {
        const px = (i + (j & 1 ? 0.5 : 0)) * pitch, py = j * pitch * 0.866;
        if (o.size ? Math.abs(px) <= (x - hole) / 2 && Math.abs(py) <= (y - hole) / 2 : Math.hypot(px, py) <= (x - hole) / 2) pins.push(pin.translate([px, py, 0]));
      }
      if (pins.length > 900) bad("grille", `${pins.length} holes are too many, use a larger pitch`);
      return Manifold.union(pins);
    },

    // --- the board, where it really is. These need kit.boardAt first.
    boardOutline(grow = 0) { num("boardOutline", "the distance", grow); const a = place("boardOutline"); return board2d(grow).toPolygons().sort((p, q) => q.length - p.length)[0].map(([x, y]) => [x + a[0], y + a[1]]); },
    boardPosts(o = {}) {
      opts("boardPosts", o, "{ from: 2 }", ["from", "d", "screw"]);
      const a = place("boardPosts"), top = a[2] - board.thickness, from = num("boardPosts", "from", o.from);
      if (!board.holes.length) bad("boardPosts", "this board has no holes for screws. Hold it with ledges or ribs instead");
      if (top - from < 4) bad("boardPosts", `only ${(top - from).toFixed(2)} mm between the floor at z = ${from} and the underside of the board at z = ${top.toFixed(2)}. A screw needs 4 mm or more: raise kit.boardAt`);
      return Manifold.union(board.holes.map((h) => kit.screwPost({ h: top - from, screw: o.screw ?? screwFor(h.d), ...(o.d ? { d: o.d } : {}), depth: 12 }).translate([h.x + a[0], h.y + a[1], from])));
    },
    usbOpening(ref, o) { if (ref && typeof ref === "object") [ref, o] = [undefined, ref]; return opening("usbOpening", ref, o); },
    plugOpening(ref, o) { return opening("plugOpening", ref, o); },
    componentSpace(ref, o = {}) {
      opts("componentSpace", o, "\"D1\", { gap: 0.5, up: 10 }", ["gap", "up"]);
      return boxOf(component("componentSpace", ref), num("componentSpace", "gap", o.gap, { def: 0.5 }), num("componentSpace", "up", o.up, { min: 0, def: 0 })).translate(place("componentSpace"));
    },
    boardSpace(o = {}) {
      opts("boardSpace", o, "{ gap: 0.5, up: 20 }", ["gap", "up"]);
      const g = num("boardSpace", "gap", o.gap, { min: 0, def: 0.5 }), up = num("boardSpace", "up", o.up, { min: 0, def: 0 });
      const plate = Manifold.extrude(board2d(g), board.thickness + 2 * g + up).translate([0, 0, -board.thickness - g]);
      return Manifold.union([plate, ...board.components.map((c) => boxOf(c, g, up))]).translate(place("boardSpace"));
    },
    onBoard(x, y, z = 0) { if (Array.isArray(x)) [x, y, z = 0] = x; const a = place("onBoard"); return [num("onBoard", "x", x) + a[0], num("onBoard", "y", y) + a[1], num("onBoard", "z", z) + a[2]]; },
  };
  const screw = (fn, s = 2.5) => SCREWS[s] || bad(fn, `screw must be one of ${Object.keys(SCREWS).sort((a, b) => a - b).join(", ")} (mm), got ${show(s)}`);
  // 45 degree flanks, so that bead and groove print without support either way up
  const snap = (give, g) => {
    const p = give + g, w = 0.25 + p, q = 0.25 + 0.4 * g;
    return { bead: [[-0.4, -w], [0, -w], [p, -0.25], [p, 0.25], [0, w], [-0.4, w]], groove: [[-0.05, -q - p - g - 0.05], [p + g, -q], [p + g, q], [-0.05, q + p + g + 0.05]] };
  };
  const opening = (fn, ref, o = {}) => {
    opts(fn, o, '"J1", { margin: 0.75 }', ["margin", "w", "h", "r"]);
    const list = board.plugs;
    const p = ref === undefined ? list.find((q) => q.usb) || list[0] : list.find((q) => q.ref === ref);
    if (!p) bad(fn, ref === undefined ? "the board has no connector that faces outward" : `${show(ref)} is not a connector that faces outward. Those are: ${list.map((q) => q.ref).join(", ") || "none"}`);
    const m = num(fn, "margin", o.margin, { min: 0.2, def: 0.75 }), w = num(fn, "w", o.w, { min: 1, def: PLUG.w }) + 2 * m, h = num(fn, "h", o.h, { min: 1, def: PLUG.h }) + 2 * m, a = place(fn);
    const turn = (Math.atan2(p.faces[1], p.faces[0]) * 180) / Math.PI;
    return Manifold.extrude(new CrossSection([kit.rectangle([w, h], num(fn, "r", o.r, { min: 0, def: 1.8 }))]), 42)
      .rotate([90, 0, 90]).translate([-2, 0, 0]).rotate([0, 0, turn]).translate([p.x + a[0], p.y + a[1], p.z + a[2]]);
  };
  // friendly misses: a name that does not exist says so, and says what there is
  const names = Object.keys(kit);
  const face = new Proxy(kit, {
    get(t, k) { if (typeof k !== "string" || k in t || k === "then" || k === "toJSON") return t[k]; throw Error(`kit.${k} does not exist. The kit has: ${names.join(", ")}`); },
    set(t, k, v) { if (k !== "boardAt") throw Error(`kit.${String(k)} cannot be set, only kit.boardAt`); t.boardAt = v; return true; },
  });
  return { kit: face, boardAt: () => [...at], wasUsed: () => used !== null };
}

/** The board and everything on it as solids, in the board frame. */
export function boardSolids({ Manifold, CrossSection }, board) {
  let flat = new CrossSection([board.outline]);
  for (const h of board.holes) flat = flat.subtract(CrossSection.circle(h.d / 2, 32).translate([h.x, h.y]));
  const plate = Manifold.extrude(flat, board.thickness).translate([0, 0, -board.thickness]);
  const on = board.components.map((c) => {
    const box = (tall, top) => Manifold.cube([c.w, c.h, tall], true).rotate([0, 0, c.rotation]).translate([c.x, c.y, top ? tall / 2 : -board.thickness - tall / 2]);
    const s = box(c.tall, c.side === "top");
    return { ref: c.ref, solid: c.under ? s.add(box(c.under, c.side !== "top")) : s };
  });
  return { plate, on };
}
