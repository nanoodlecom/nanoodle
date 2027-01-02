// Says what holds of a case. Works on meshes and on the board only, never on anything the case code says about itself.
// Every check: { ok, why }. `why` names the place, in the millimetres of the assembled case, and what to do about it.
import { boardSolids } from "./case-kit.mjs";
import { PLUG } from "./case-board.mjs";
import { faces, bounds, basis, gridFor, depth, runsInto } from "./case-mesh.mjs";

export const LIMITS = { wall: 0.8, bed: 180, overhang: 50, bridge: 16, ledge: 1, hanging: 20, room: 0.1, snap: 0.6, click: 4, ring: 0.025, near: 0.15, boardArea: 12 };
const mm = (v, d = 1) => (+v).toFixed(d).replace(/\.0+$/, "").replace(/^-0$/, "0");
const spot = (p) => `[${[...p].map((v) => mm(v)).join(", ")}]`;
const middle = (b) => b.max.map((v, i) => (v + b.min[i]) / 2);
const size = (b) => b.max.map((v, i) => v - b.min[i]);
const box = (b) => size(b).map((v) => mm(v, 1)).join(" x ") + " mm";
const apartBoxes = (a, b, by = 0) => [0, 1, 2].some((k) => a.min[k] > b.max[k] + by || b.min[k] > a.max[k] + by);
const meshOf = (s) => { const g = s.getMesh(); return { pos: g.vertProperties, tri: g.triVerts }; };
const list = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
const some = (a, n = 4) => a.slice(0, n).join(" ") + (a.length > n ? ` (${a.length - n} more like this)` : "");

/** parts: [{ name, color, opacity, print: { rotate, supports }, explode, snap, pieces, bought, pos, tri }] with z up, in place. */
export function checkCase(M, parts, { board, boardAt, onPurpose = {}, lights = {} }) {
  const { Manifold, CrossSection, Mesh } = M, checks = {}, facts = [], notes = [], pass = (why) => ({ ok: true, why }), fail = (why) => ({ ok: false, why });
  const excused = (k) => (typeof onPurpose[k] === "string" && onPurpose[k].trim() ? onPurpose[k].trim().slice(0, 200) : null);

  // --- one closed solid each
  const broken = [];
  for (const p of parts) {
    try {
      p.solid = new Manifold(new Mesh({ numProp: 3, vertProperties: p.pos, triVerts: p.tri }));
      if (p.solid.status() !== "NoError") throw Error(p.solid.status());
      p.volume = p.solid.volume(); p.box = p.solid.boundingBox();
      if (!(p.volume > 0.5)) { broken.push(`"${p.name}" has almost no volume (${mm(p.volume, 3)} mm3).`); continue; }
      const loose = p.solid.decompose().map((s) => ({ v: s.volume(), b: s.boundingBox() })).sort((a, b) => b.v - a.v), want = p.pieces || 1;
      if (loose.length !== want) {
        broken.push(loose.length > want
          ? `"${p.name}" falls apart into ${loose.length} loose pieces${want > 1 ? `, not the ${want} it says` : ""}. The smallest is ${box(loose.at(-1).b)} near ${spot(middle(loose.at(-1).b))}. Let it overlap the rest by 0.5 mm or more, or say pieces: ${loose.length} if that is meant.`
          : `"${p.name}" says it is ${want} pieces but is ${loose.length}.`);
      }
      const shells = countShells(p.tri, p.pos.length / 3);
      if (shells > loose.length && !p.bought) notes.push(`"${p.name}" has ${shells - loose.length} closed hollow${shells - loose.length > 1 ? "s" : ""} inside that nobody can reach`);
    } catch (e) { broken.push(`"${p.name}" is not a closed solid (${String(e.message || e).slice(0, 120)}).`); p.solid = null; }
  }
  const printed = parts.filter((p) => !p.bought);
  if (parts.some((p) => !p.solid || !p.box)) return { checks: { solid: fail(some(broken)) }, facts, notes };

  // --- thin walls, and surfaces that run through each other, both by rays from the surface
  const thin = [], thinnest = [];
  for (const p of printed) {
    const r = walls(p);
    if (r.crossed > 0.01) broken.push(`The surface of "${p.name}" runs through itself near ${spot(r.crossedAt)}. This comes from kit.warp or kit.scale that folds the shape over: bend it less.`);
    p.thinnest = r.min; if (r.min < 50) thinnest.push(`${p.name} ${mm(r.min, 2)}`);
    if (r.area >= 3) thin.push(`"${p.name}" is only ${mm(r.worst, 2)} mm thick near ${spot(r.at)} (about ${mm(r.area, 0)} mm2 of its surface is thinner than ${LIMITS.wall} mm, between ${spot(r.box.min)} and ${spot(r.box.max)}).`);
  }
  checks.solid = broken.length ? fail(some(broken)) : pass(`${parts.length} part${parts.length > 1 ? "s, each" : ","} closed, ${parts.some((p) => p.pieces > 1) ? "in as many pieces as said" : "in one piece"}`);

  // --- what shares the same place
  const { plate, on } = boardSolids(M, board), put = (s) => s.translate(boardAt), plateIn = put(plate), things = on.map((c) => ({ ref: c.ref, solid: put(c.solid) }));
  for (const t of things) t.box = t.solid.boundingBox();
  const shared = (a, b) => { const s = a.intersect(b); return s.isEmpty() ? null : { v: s.volume(), b: s.boundingBox() }; };
  const clash = [], known = new Set(), pair = (a, b) => [a, b].sort().join("|"); // what is known to overlap is reported once, not again as a jam
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const a = parts[i], b = parts[j];
    if (apartBoxes(a.box, b.box)) continue;
    const s = shared(a.solid, b.solid);
    if (s && s.v > 0.3) known.add(pair(a.name, b.name)) && clash.push({ v: s.v, t: `"${a.name}" and "${b.name}" take the same place: ${mm(s.v)} mm3 near ${spot(middle(s.b))}, ${box(s.b)}. Subtract one from the other with room around it, or move one.` });
  }
  clash.sort((a, b) => b.v - a.v);
  checks.apart = clash.length ? fail(some(clash.map((c) => c.t))) : pass("no two parts take the same place");

  const into = [];
  for (const p of parts) {
    const s = shared(p.solid, plateIn);
    if (s && s.v > 0.3) known.add(pair(p.name, "board")) && into.push({ v: s.v, t: `"${p.name}" goes through the board: ${mm(s.v)} mm3 near ${spot(middle(s.b))}, ${box(s.b)}.` });
    for (const t of things) {
      if (apartBoxes(p.box, t.box)) continue;
      const q = shared(p.solid, t.solid);
      if (q && q.v > 0.3) known.add(pair(p.name, "board")) && into.push({ v: q.v, pair: p.name + "|" + t.ref, t: `"${p.name}" goes through ${t.ref} on the board: ${mm(q.v)} mm3 near ${spot(middle(q.b))}, ${box(q.b)}; ${t.ref} fills ${spot(t.box.min)} to ${spot(t.box.max)}.` });
    }
  }
  // Parts and sockets do not sit to the tenth of a millimetre: a printed wall beside one needs air. Above and below it is another matter.
  for (const p of printed) for (const t of things) {
    if (apartBoxes(p.box, t.box, LIMITS.near) || into.some((c) => c.pair === p.name + "|" + t.ref)) continue;
    const h = t.box.max[2] - t.box.min[2], mid = (t.box.max[2] + t.box.min[2]) / 2, flat = Math.max(0.1, (h - 2 * LIMITS.near - 0.1) / h); // the same body, a little lower, so that only what stands beside it counts
    const gap = p.solid.minGap(t.solid.translate([0, 0, -mid]).scale([1, 1, flat]).translate([0, 0, mid]), 2 * LIMITS.near);
    if (gap < LIMITS.near - 1e-3) into.push({ v: 0, t: `"${p.name}" stands only ${mm(gap, 2)} mm beside ${t.ref}, which fills ${spot(t.box.min)} to ${spot(t.box.max)}. Leave 0.3 mm or more: parts and prints vary.` });
  }
  into.sort((a, b) => b.v - a.v);
  checks.board = into.length ? fail(some(into.map((c) => c.t)) + " Move that part, subtract kit.boardSpace({ gap: 0.5 }) from it, or change kit.boardAt.") : pass("no part goes through the board or anything on it, or stands too close beside it");

  // --- what carries the board, and where its screws go
  const shell = printed.length ? Manifold.union(printed.map((p) => p.solid)) : Manifold.cube([0.01, 0.01, 0.01]).translate([9999, 9999, 9999]);
  const under = boardAt[2] - board.thickness, outline = new CrossSection([board.outline]).translate([boardAt[0], boardAt[1]]);
  const slab = Manifold.extrude(outline, 0.1).translate([0, 0, under - 0.1]).intersect(shell), held = [];
  const area = slab.isEmpty() ? 0 : slab.volume() / 0.1, c = new CrossSection([board.outline]).bounds(), mid = [(c.min[0] + c.max[0]) / 2 + boardAt[0], (c.min[1] + c.max[1]) / 2 + boardAt[1]];
  if (area < LIMITS.boardArea) {
    const drop = fallsBy(M, outline, under, shell);
    held.push(`Nothing carries the board: ${mm(area)} mm2 of plastic touches its underside at z = ${mm(under, 2)}${drop === null ? ", and there is nothing at all below it" : drop > 0.05 ? `. The nearest plastic is ${mm(drop, 2)} mm lower` : ""}. Posts must end exactly at kit.boardAt z minus the thickness of ${board.thickness} mm; kit.boardPosts({ from }) does that.`);
  } else if (!slab.project().hull().windingNumber([mid])[0]) held.push(`The board would tip: what carries it lies all on one side of its middle ${spot([...mid, under])}. Add a post or a ledge on the other side.`);
  const depths = [];
  board.holes.forEach((h, i) => {
    const label = `hole ${i + 1}`, x = h.x + boardAt[0], y = h.y + boardAt[1], why = excused(label);
    if (why) { notes.push(`${label} of the board is left unused on purpose: ${why}`); return; }
    const inside = (pts) => shell.windingNumber(pts).map((w) => w > 0), turn = (r, z, n = 16) => Array.from({ length: n }, (_, k) => [x + r * Math.cos((2 * Math.PI * (k + 0.3)) / n), y + r * Math.sin((2 * Math.PI * (k + 0.3)) / n), z]);
    const at = `board ${label} (${mm(h.d)} mm wide, at ${spot([x, y, under])})`;
    const ring = inside(turn(h.d / 2 + 0.6, under - 0.15)).filter(Boolean).length;
    if (inside([[x, y, under + board.thickness / 2]])[0]) { if (ring < 10) held.push(`A peg goes through ${at} but there is no shoulder below the board around it.`); return; }
    if (ring < 10) { held.push(`No post meets ${at}.`); return; }
    const column = inside(Array.from({ length: 60 }, (_, k) => [x + 0.02, y + 0.03, under - 0.25 - k * 0.25])), free = column.indexOf(true), deep = (free < 0 ? 60 : free) * 0.25;
    if (deep < 4) { held.push(deep === 0 ? `The post under ${at} has no hole for the screw. kit.boardPosts and kit.screwPost make one.` : `The screw hole under ${at} is only ${mm(deep)} mm deep, a screw needs 4 mm or more.`); return; }
    const reach = turn(h.d, under - 2, 8).map((q) => shell.rayCast([x, y, under - 2], [x + (q[0] - x) * 3, y + (q[1] - y) * 3, under - 2])[0]).map((r) => (r ? r.distance * 3 * h.d : 9)).sort((a, b) => a - b), wide = 2 * reach[4];
    if (wide > 0.93 * h.d) held.push(`The screw hole under ${at} is ${mm(wide, 2)} mm wide. A screw that fits through the board would find nothing to bite: make it about ${mm(0.78 * h.d, 2)} mm.`);
    else if (wide < 0.55 * h.d) held.push(`The screw hole under ${at} is only ${mm(wide, 2)} mm wide and would split: make it about ${mm(0.78 * h.d, 2)} mm.`);
    else depths.push(deep);
  });
  checks.rests = held.length ? fail(some(held, 5)) : pass(`the board rests on ${mm(area, 0)} mm2${depths.length ? `, and ${depths.length} of its ${board.holes.length} holes stand over a screw hole` : board.holes.length ? "" : ", it has no screw holes"}`);
  const screws = depths.length ? { count: depths.length, d: screwName(board.holes[0].d), longest: Math.floor(board.thickness + Math.min(...depths, 12) - 0.5) } : null;
  if (!board.holes.length && !held.length) {
    const lift = Manifold.extrude(outline, board.thickness).translate([0, 0, under + 1.5]).intersect(shell), pressed = things.some((t) => !t.solid.translate([0, 0, 1.5]).intersect(shell).isEmpty());
    if (lift.isEmpty() && !pressed) notes.push("the board has no screw holes and nothing above keeps it from lifting: a cable could pull it up");
  }

  // --- can a finger reach every button? And does light get where the code says it is meant to go?
  const shut = [], maybe = [], free = [], meant = [], lamps = [], IN = 0.2, FINGER = 15;
  for (const c of board.components) {
    const press = /push ?button|tactile|\bswitch\b/i.test(c.what) || /^(SW|BTN|S)\d+$/i.test(c.ref), light = !press && (/\b(led|light|neopixel|ws2812\w*)\b/i.test(c.what) || /^(D|LED)\d+$/i.test(c.ref) && !/\bdiode\b/i.test(c.what));
    if (!(press || light) || /\b(driver|controller|regulator)\b/i.test(c.what)) continue;
    if (light) { lamps.push(c); continue; }
    if (c.side !== "top") continue;
    const top = [c.x + boardAt[0] + 0.013, c.y + boardAt[1] + 0.017, boardAt[2] + c.tall], from = [top[0], top[1], top[2] - IN], above = (p) => p.solid.rayCast(from, [top[0], top[1], from[2] + 400]); // from inside the button: a part may rest on it
    const over = parts.map((p) => ({ p, hits: above(p) })).filter((q) => q.hits.length).sort((a, b) => a.hits[0].distance - b.hits[0].distance), why = over.length && excused(c.ref);
    if (why) { notes.push(`${c.ref} is covered on purpose: ${why}`); meant.push(`${c.ref} (${why})`); continue; }
    const through = []; let state = "open above it";
    for (const { p, hits } of over) {
      const gap = Math.max(0, hits[0].distance * 400 - IN), out = hits[1] ? hits[1].distance * 400 - IN : gap + 400, way = pressed(p, c, top, gap, out, over.map((q) => q.p));
      if (way.ok) { through.push(p.name); continue; }
      const at = `near ${spot([top[0], top[1], top[2] + gap])}`;
      (way.ok === false ? shut : maybe).push(way.ok === false
        ? `"${p.name}" covers the button ${c.ref} ${at}, ${mm(gap)} mm above it, and ${way.why}, so nobody can press it. Give it an opening (subtract kit.componentSpace("${c.ref}", { gap: 1, up: ${Math.ceil(gap + 15)} })) with a loose pin in it that rests on the button, or a tongue over the button: a slot of 0.6 mm on three sides of it, and a stud below it that ends 0.3 mm above the button.`
        : `"${p.name}" covers the button ${c.ref} ${at} and is only ${mm(way.thick)} mm thick there. Whether it bends far enough was not worked out.`);
      state = null; break;
    }
    const spots = state && through.length ? fromAbove(top, through) : [], deep = !state ? 0 : through.length ? Math.min(...spots) : shaft(top);
    if (deep > FINGER && through.length) {
      shut.push(`${list(through.map((n) => `"${n}"`))} lies over the button ${c.ref} near ${spot(top)} and could push it down, but nobody can push from above: ${spots.length ? `its top is ${mm(deep)} mm below the outside there, and a finger gets ${FINGER} mm into an opening` : "other parts cover it"}. ${c.ref} is pressed from above, so a pin that comes in from the side does not press it. Let the pin stand upright on the button and end at the outside above it, or bring the board closer to the top.`); continue;
    }
    if (deep > FINGER) { shut.push(`the button ${c.ref} lies ${mm(deep)} mm deep below the outside near ${spot(top)}, and a finger gets ${FINGER} mm into an opening. It is pressed from above, so an opening in the side does not help. Put a loose pin in the opening that rests on the button and ends at the outside, or bring the board closer to the outside.`); continue; }
    if (state) free.push(through.length ? `${c.ref} through ${list(through.map((n) => `"${n}"`))}` : `${c.ref}, ${state}`);
  }
  checks.buttons = shut.length ? fail(some(shut)) : maybe.length ? { ok: null, why: `not checked: ${some(maybe)}` } : pass([free.length && `a finger or a pin reaches ${free.join("; ")}`, meant.length && `NOBODY CAN PRESS ${meant.join(", ")}: the code says that this is meant`].filter(Boolean).join(". ") || "no button on the top of the board");

  /** The loose parts over a button: how deep below the outside each place lies where somebody could push them down. Only near the button: farther away they would tip. */
  function fromAbove(top, names) {
    const high = Math.max(...parts.map((p) => p.box.max[2])) + 1, out = [];
    for (let r = 0; r <= 10; r += 2) for (let k = 0; k < (r ? 12 : 1); k++) {
      const x = top[0] + r * Math.cos((Math.PI * k) / 6), y = top[1] + r * Math.sin((Math.PI * k) / 6);
      const first = parts.map((p) => ({ name: p.name, hit: p.solid.rayCast([x, y, high], [x, y, top[2] - IN])[0] })).filter((q) => q.hit).sort((a, b) => a.hit.distance - b.hit.distance)[0];
      if (first && names.includes(first.name)) out.push(shaft([x, y, high - first.hit.distance * (high - top[2] + IN)]));
    }
    return out;
  }

  /** How far down from the outside a button lies: the height of what stands around its opening, in most directions. */
  function shaft(top) {
    const AROUND = 8, N = 12, high = top[2] + 400, heights = Array.from({ length: N }, (_, k) => {
      const x = top[0] + AROUND * Math.cos((2 * Math.PI * k) / N), y = top[1] + AROUND * Math.sin((2 * Math.PI * k) / N);
      return Math.max(0, ...parts.map((p) => p.solid.rayCast([x, y, high], [x, y, top[2]])).filter((hits) => hits.length).map((hits) => 400 * (1 - Math.min(...hits.map((h) => h.distance)))));
    }).sort((a, b) => a - b);
    return heights[N / 2];
  }

  /** Does a part over a button reach it when somebody presses? A loose one goes down. A tongue bends, when slots leave it held on one side only. */
  function pressed(p, c, top, gap, out, stack) {
    const TRAVEL = 0.3, NEAR = 1, LONG = 15, deep = gap + TRAVEL, lower = p.solid.translate([0, 0, -deep]), stands = (o) => { const now = shared(lower, o), before = now && shared(p.solid, o); return now && now.v - (before?.v || 0) > 0.3; };
    const stop = parts.find((o) => o !== p && !stack.includes(o) && stands(o.solid))?.name || (stands(plateIn) ? "the board" : things.find((t) => t.ref !== c.ref && stands(t.solid))?.ref);
    if (!stop) return { ok: true };
    const z = top[2] + out - Math.min(0.5, (out - gap) / 2), N = 24;
    if (gap > NEAR) return { ok: false, why: `it cannot move down to it: ${stop} holds it` };
    // A slot goes through the whole part. The outer wall of a closed cup that is sunk into a lid is no slot.
    const open = Array.from({ length: N }, (_, k) => [Math.cos((2 * Math.PI * k) / N), Math.sin((2 * Math.PI * k) / N)]).filter(([dx, dy]) => {
      const edge = p.solid.rayCast([top[0], top[1], z], [top[0] + LONG * dx, top[1] + LONG * dy, z])[0]; if (!edge) return false;
      const r = edge.distance * LONG + 0.15, x = top[0] + r * dx, y = top[1] + r * dy;
      return !p.solid.rayCast([x, y, p.box.min[2] - 1], [x, y, p.box.max[2] + 1]).length;
    }).length;
    if (open >= 0.6 * N) return { ok: true };
    return out - gap <= 1 ? { ok: null, thick: out - gap } : { ok: false, why: `it can neither move down (${stop} holds it) nor bend: it is ${mm(out - gap)} mm thick, with no slots around the button` };
  }

  checks.lights = lightsOf(M, { parts, things, lamps, lights, boardAt, excused, notes });

  // --- a plug in every connector that faces outward
  const floor = Math.min(...parts.map((p) => p.box.min[2])), stuck = [], reached = [];
  for (const g of board.plugs) {
    const why = excused(g.ref);
    if (why) { notes.push(`${g.ref} is shut in on purpose: ${why}`); continue; }
    const turn = (Math.atan2(g.faces[1], g.faces[0]) * 180) / Math.PI, mouth = [g.x + boardAt[0], g.y + boardAt[1], g.z + boardAt[2]];
    const plug = Manifold.cube([PLUG.long - 0.1, PLUG.w, PLUG.h], true).translate([PLUG.long / 2 + 0.05, 0, 0]).rotate([0, 0, turn]).translate(mouth), way = { min: plug.boundingBox().min, max: plug.boundingBox().max };
    const dir = g.faces[0] ? (g.faces[0] > 0 ? "+x" : "-x") : g.faces[1] > 0 ? "+y" : "-y";
    const cable = Manifold.cube([400, 5, 5], true).translate([PLUG.long + 200, 0, 0]).rotate([0, 0, turn]).translate(mouth);
    const hits = parts.map((p) => ({ p, s: apartBoxes(p.box, way) ? null : shared(p.solid, plug) })).filter((q) => q.s && q.s.v > 0.3);
    const wall = hits.length ? [] : parts.map((p) => ({ p, s: shared(p.solid, cable) })).filter((q) => q.s && q.s.v > 0.3);
    if (wall.length) stuck.push(`${g.ref} is too far inside: ${wall.map((q) => `"${q.p.name}" near ${spot(middle(q.s.b))}`).join(", ")} stands across the cable, ${PLUG.long} mm or more from the mouth at ${spot(mouth)}, where no hand gets to. Bring the connector to within 15 mm of the outside, then subtract kit.plugOpening("${g.ref}").`);
    else if (hits.length) stuck.push(`A plug cannot reach ${g.ref}: ${hits.map((q) => `"${q.p.name}" is in the way with ${mm(q.s.v, 0)} mm3 near ${spot(middle(q.s.b))}`).join(", ")}. The mouth of ${g.ref} is at ${spot(mouth)} and faces ${dir}; a plug ${PLUG.w} wide, ${PLUG.h} high and ${PLUG.long} long needs ${spot(way.min)} to ${spot(way.max)} free. Subtract kit.plugOpening("${g.ref}") from that part.`);
    else if (way.min[2] < floor - 0.01) stuck.push(`A plug in ${g.ref} would go ${mm(floor - way.min[2])} mm into the table: it needs z from ${mm(way.min[2])} and the case stands at z = ${mm(floor)}. Raise kit.boardAt.`);
    else reached.push(`${g.ref} (facing ${dir})`);
  }
  checks.plug = stuck.length ? fail(some(stuck)) : pass(reached.length ? `a plug reaches ${list(reached)}` : board.plugs.length ? "every connector is shut in on purpose" : "the board has no connector that faces outward, so nothing was checked");

  checks.walls = thin.length ? fail(some(thin) + " Make it thicker there.") : pass(thinnest.length ? `thinnest places in mm: ${thinnest.join(", ")}` : "nothing to print");

  // --- the printer
  const bed = [], hang = [];
  for (const p of printed) {
    const turned = p.solid.rotate(p.print.rotate), b0 = turned.boundingBox(), lie = turned.translate([-(b0.min[0] + b0.max[0]) / 2, -(b0.min[1] + b0.max[1]) / 2, -b0.min[2]]), m = meshOf(lie), s = size(b0);
    p.lying = m; p.printSize = s;
    const big = s.map((v, k) => [v, "xyz"[k]]).filter(([v]) => v > LIMITS.bed + 1e-3);
    if (big.length) bed.push(`"${p.name}" is ${s.map((v) => mm(v)).join(" x ")} mm as printed, more than the ${LIMITS.bed} mm the printer has in ${big.map((q) => q[1]).join(" and ")}. Split it, make it smaller or turn it.`);
    const f = faces(m), flat = [], g = { raw: 0, at: [] };
    for (let t = 0; t < f.n; t++) {
      const z = (m.pos[3 * m.tri[3 * t] + 2] + m.pos[3 * m.tri[3 * t + 1] + 2] + m.pos[3 * m.tri[3 * t + 2] + 2]) / 3, nz = f.normal[3 * t + 2];
      if (z < 0.05 && nz < -0.999) flat.push(t);
      else if (nz < -Math.sin(((LIMITS.overhang + 0.5) * Math.PI) / 180) && z > 0.05) { g.raw += f.area[t]; g.at.push(t); }
    }
    const touch = flat.reduce((a, t) => a + f.area[t], 0), first = lie.slice(0.5).area();
    p.bedArea = touch;
    if (touch < 12 || touch < 0.4 * first) bed.push(`"${p.name}" has no flat face on the bed with print.rotate ${spot(p.print.rotate)}: only ${mm(touch)} mm2 touch it. Choose a rotation that lays a flat face down (z down after turning), or cut one.`);
    else {
      const pts = flat.flatMap((t) => [0, 1, 2].map((k) => { const i = 3 * m.tri[3 * t + k]; return [m.pos[i], m.pos[i + 1]]; })), com = centreOfMass(m);
      if (!inHull(pts, com)) bed.push(`"${p.name}" would fall over while it prints: its weight is not above the ${mm(touch)} mm2 that touch the bed. Turn it or give it a wider foot.`);
    }
    p.overhang = g.raw;
    if (g.raw > 0) {
      const h = hanging(lie, m, f, g.at, LIMITS);
      p.hanging = h.area;
      if (h.area > LIMITS.hanging && !p.print.supports) {
        const back = unturn(h.at, p.print.rotate, b0);
        hang.push(`"${p.name}" has ${mm(h.area, 0)} mm2 that hang free when printed with rotate ${spot(p.print.rotate)}, the worst near ${spot(back)}. Turn the part, slope the underside to 45 degrees, or say print: { rotate, supports: true } if supports can be broken off there.`);
      }
    }
  }
  checks.print = bed.length ? fail(some(bed)) : pass(printed.length ? printed.map((p) => `${p.name} ${p.printSize.map((v) => mm(v, 0)).join(" x ")} mm`).join(", ") + ", each on a flat face" : "nothing to print");
  const over = printed.map((p) => `${p.name} ${mm(p.overhang, 0)} mm2${p.hanging > LIMITS.hanging ? ` (${mm(p.hanging, 0)} hang free${p.print.supports ? ", with supports" : ""})` : ""}`).join(", ");
  checks.overhangs = hang.length ? fail(some(hang)) : pass(`steeper than ${LIMITS.overhang} degrees: ${over || "nothing"}`);

  // --- taking it apart, one body after the other
  const way = takeApart(parts, { plateIn, things, skip: (a, b) => known.has(pair(a.name, b.name)) });
  checks.assembly = way.why.length ? fail(some(way.why)) : pass(way.order.length > 1 ? `comes apart in this order: ${way.order.map((o) => o.name).join(", ")}${way.clicks.length ? `; clicks: ${way.clicks.join(", ")}` : ""}` : "one part only");

  // --- room to slide
  const tight = [], bodies = way.bodies;
  for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
    const a = bodies[i], b = bodies[j], first = way.order.findIndex((o) => o === a) <= way.order.findIndex((o) => o === b) ? a : b, dir = first.left || (first.explode.some((v) => v) ? first.explode : [0, 0, 1]);
    if (apartBoxes(a.box, b.box, 0.2) || known.has(pair(a.name, b.name))) continue;
    const { u, v } = basis(dir), s0 = shared(a.solid, b.solid)?.v || 0; let worst = null;
    for (const d of [u, v, u.map((q) => -q), v.map((q) => -q)]) {
      const s = shared(a.solid.translate(d.map((q) => q * LIMITS.room)), b.solid), extra = (s?.v || 0) - s0;
      if (extra > 0.4 && (!worst || extra > worst.v)) worst = { v: extra, b: s.b };
    }
    if (worst) tight.push(`"${a.name}" and "${b.name}" touch sideways near ${spot(middle(worst.b))} (${box(worst.b)}) with less than ${LIMITS.room} mm between them, so they would jam once printed. Leave kit.gap (0.2 mm) on each side.`);
  }
  checks.fit = tight.length ? fail(some(tight)) : pass(`at least ${LIMITS.room} mm of room sideways between parts that slide past each other`);

  const loose = way.order.slice(0, -1).filter((a) => !a.board && !a.snap).map((a) => `"${a.name}"`);
  if (loose.length && !way.why.length) notes.push(`${list(loose)} come${loose.length > 1 ? "" : "s"} off freely along explode: screws, glue or weight must hold ${loose.length > 1 ? "them" : "it"}`);
  // where the board floats when all is taken apart: half way between what leaves before it and after it
  const me = way.order.findIndex((a) => a.board), dir = way.bodies.find((a) => a.board).left || [0, 0, 1], reach = (a) => (a ? a.explode.reduce((q, v, k) => q + v * dir[k], 0) : 0);
  const ends = reach(way.order[me - 1]) + reach(way.order[me + 1]), tallest = Math.max(...parts.map((p) => size(p.box).reduce((a, v, k) => a + v * Math.abs(dir[k]), 0)));
  const boardExplode = way.why.length ? [0, 0, 0] : dir.map((v) => +(v * (ends > 1 ? ends / 2 : tallest + 10)).toFixed(2));
  const moved = bodies.map((a) => { const e = a.board ? boardExplode : a.explode; return { a, min: a.box.min.map((v, k) => v + e[k]), max: a.box.max.map((v, k) => v + e[k]) }; });
  for (const q of moved) { const o = moved.find((w) => w !== q && !(w.a.board && !q.a.board) && !apartBoxes(w, q) && [0, 1, 2].every((k) => Math.min(w.max[k], q.max[k]) - Math.max(w.min[k], q.min[k]) > 0.5 * (q.max[k] - q.min[k]))); if (o && parts.length > 1 && !way.why.length) notes.push(`taken apart, ${q.a.board ? "the board" : `"${q.a.name}"`} is still hidden in ${o.a.board ? "the board" : `"${o.a.name}"`}: larger explode distances would show it`); }
  const grams = printed.reduce((a, p) => a + (p.volume / 1000) * 1.24, 0);
  facts.push(...parts.map((p) => `${p.name}: ${size(p.box).map((v) => mm(v)).join(" x ")} mm in place from ${spot(p.box.min)} to ${spot(p.box.max)}, ${mm(p.volume / 1000, 1)} cm3${p.bought ? ", bought, not printed" : ""}`));
  const whole = { min: [0, 1, 2].map((k) => Math.min(...parts.map((p) => p.box.min[k]))), max: [0, 1, 2].map((k) => Math.max(...parts.map((p) => p.box.max[k]))) };
  facts.push(`whole object ${box(whole)}, about ${mm(grams, 0)} g of PLA if printed solid`);
  if (screws) facts.push(`screws for the board: ${screws.count} self-tapping, ${screws.d} mm, at most ${screws.longest} mm long`);
  const order = ["solid", "apart", "board", "rests", "plug", "buttons", "lights", "walls", "print", "overhangs", "assembly", "fit"];
  return { checks: Object.fromEntries(order.map((k) => [k, checks[k]])), facts, notes, screws, order: way.order.map((o) => o.name), boardLeaves: bodies.find((b) => b.board)?.left || null, boardExplode, whole };
}

const off = (b, p) => Math.hypot(...p.map((v, k) => Math.max(b.min[k] - v, 0, v - b.max[k])));
// How much of a light has to get there: [dark below this, bright enough from here on]. Through a plain hole one sees the light itself, so less will do.
// A shade or a flame has to glow: between the candle of the lab (5 % and more) and one whose flame lights lie far below it, under a neck (0.1 %)
const SHARE = { shade: [0.02, 0.04], hole: [0.005, 0.015] };
/** "D1-D6, D9" → D1, D2, ... */
const refsIn = (key) => String(key).split(/[\s,]+/).flatMap((w) => { const m = /^([A-Z]+)(\d+)-\1?(\d+)$/i.exec(w); return m && m[3] - m[2] >= 0 && m[3] - m[2] < 200 ? Array.from({ length: m[3] - m[2] + 1 }, (_, i) => `${m[1]}${+m[2] + i}`) : w ? [w] : []; });

/**
 * Does the light of every lamp get to the opening that the code names for it? Only what goes there straight is counted: how far it is, how wide the way is
 * between whatever plastic stands around it, and how much of the light fits through the narrowest place. Plastic that is not opaque may lie across the way,
 * but where it is the wall of a neck, the light leaves through it before it gets to the opening. A clear rod that is bought carries light.
 */
function lightsOf(M, { parts, things, lamps, lights, boardAt, excused, notes }) {
  const says = new Map(), wrong = [];
  for (const [key, v] of Object.entries(lights && typeof lights === "object" ? lights : {}).slice(0, 60)) {
    const place = Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n)), text = typeof v === "string" && v.trim();
    if (!place && !text) { wrong.push(`lights: "${key.slice(0, 40)}" needs the place of the opening as [x, y, z], or a text that says where its light goes.`); continue; }
    for (const ref of refsIn(key)) { if (lamps.some((c) => c.ref === ref)) says.set(ref, place ? v : v.trim().slice(0, 200)); else notes.push(`lights names "${ref.slice(0, 40)}", which is no light on the board`); }
  }
  if (!lamps.length) return { ok: true, why: "no light on the board" };
  const solid = parts.filter((p) => p.opacity === 1), onBoard = things.length ? { solid: M.Manifold.union(things.map((t) => t.solid)), nameAt: (p) => [...things].sort((s, t) => off(s.box, p) - off(t.box, p))[0].ref } : null, dark = [], faint = [], dim = [], open = [], good = [], meant = new Map();
  const told = (all) => { const [worst, ...rest] = [...all].sort((p, q) => p.share - q.share); return worst ? [`${worst.text}${rest.length ? ` ${list(rest.map((q) => q.ref))} ${rest.length > 1 ? "are" : "is"} no better.` : ""}`] : []; };
  for (const c of lamps) {
    const to = excused(c.ref) || says.get(c.ref), a = [c.x + boardAt[0] + 0.013, c.y + boardAt[1] + 0.017, boardAt[2] + c.tall + 0.05];
    if (to === undefined) { open.push(c); continue; }
    if (typeof to === "string") { meant.set(to, [...(meant.get(to) || []), c.ref]); continue; }
    if (c.side !== "top") { dim.push(`${c.ref} shines down from the underside of the board, and the way from there was not worked out.`); continue; }
    const r = wayOfLight(a, to, { parts, onBoard }), far = `${c.ref} at ${spot(a)}, ${mm(Math.hypot(...to.map((v, k) => v - a[k])), 0)} mm from its opening at ${spot(to)}`;
    if (r.why) { dark.push({ ref: c.ref, share: -1, text: `${far}: ${r.why}` }); continue; }
    const text = `${far}: the way is ${mm(r.wide)} mm wide at its narrowest place near ${spot(r.at)}, so about ${mm(100 * r.share, r.share < 0.1 ? 1 : 0)} % of the light gets through straight`;
    const [least, enough] = SHARE[r.shade ? "shade" : "hole"];
    if (r.share < least) dark.push({ ref: c.ref, share: r.share, text: `${text}. That stays dark. Bring the board up to within 10 to 20 mm of the opening, or make the way wider: half as wide as it is long.` });
    else if (r.share < enough) faint.push({ ref: c.ref, share: r.share, text: `${text}. Whether that is bright enough was not worked out.` });
    else good.push({ ref: c.ref, share: r.share, far: Math.hypot(...to.map((v, k) => v - a[k])) });
  }
  if (wrong.length || dark.length) return { ok: false, why: some([...wrong, ...told(dark)], 3) };
  if (open.length) { // what lies over them is worth saying
    const over = open.map((c) => ({ c, p: solid.find((p) => p.solid.rayCast([c.x + boardAt[0] + 0.013, c.y + boardAt[1] + 0.017, boardAt[2] + c.tall - 0.2], [c.x + boardAt[0] + 0.013, c.y + boardAt[1] + 0.017, boardAt[2] + c.tall + 400]).length) })).filter((q) => q.p && q.c.side === "top");
    dim.push(`the code does not say where the light of ${list(open.map((c) => c.ref))} is meant to be seen.${over.length ? ` "${over[0].p.name}" is opaque and lies straight over ${list(over.filter((q) => q.p === over[0].p).map((q) => q.c.ref))}.` : ""} Return it beside parts, as the middle of the flame, window or shade that it lights, in the millimetres of the object: lights: { "${open[0].ref}": [x, y, z] }.`);
  }
  dim.push(...told(faint));
  if (dim.length) return { ok: null, why: `not checked: ${some(dim, 3)}` };
  const lowest = [...good].sort((p, q) => p.share - q.share)[0];
  return { ok: true, why: [good.length && `${good.length} light${good.length > 1 ? "s reach their openings" : " reaches its opening"}, at least ${mm(100 * lowest.share, 0)} % of the light of each (${lowest.ref}, ${mm(lowest.far, 0)} mm away). How bright that is was not worked out`, ...[...meant].map(([why, refs]) => `NOT MEASURED: ${list(refs)} (${why})`)].filter(Boolean).join(". ") };
}

/** From the top of a light to a place. → { share, wide, at } or { why } when no light gets there. */
function wayOfLight(a, to, { parts, onBoard }) {
  const minus = (p, q) => p.map((v, k) => v - q[k]), add = (p, d, t) => p.map((v, k) => v + d[k] * t), within = (s, p) => s.windingNumber([p])[0] > 0;
  const named = (list) => [...list.map((p) => ({ nameAt: () => `"${p.name}"`, solid: p.solid })), ...(onBoard ? [onBoard] : [])], rods = parts.filter((p) => p.bought && p.opacity < 1);
  const opaque = named(parts.filter((p) => p.opacity === 1)), walls = named(parts.filter((p) => !rods.includes(p)));
  const hit = (p, q, among = opaque) => { let best = null; for (const o of among) { const h = o.solid.rayCast(p, q)[0]; if (h && (!best || h.distance < best.distance)) best = { distance: h.distance, o }; } return best && { ...best, at: add(p, minus(q, p), best.distance) }; };
  const buried = opaque.find((o) => within(o.solid, to)); if (buried) return { why: `that place lies inside ${buried.nameAt(to)}, which is opaque. Name a place in the opening itself.` };
  // An opening is where light gets out: from there a good part of all directions is free.
  const DIRS = 80, outside = Array.from({ length: DIRS }, (_, i) => { const z = 1 - (2 * i + 1) / DIRS, r = Math.sqrt(1 - z * z), t = i * 2.399963; return [r * Math.cos(t), r * Math.sin(t), z]; }).filter((d) => !hit(to, add(to, d, 500))).length / DIRS;
  if (outside < 0.2) return { why: `that place is no opening: ${outside ? `only ${mm(100 * outside, 0)} % of the directions from there lead outside` : "no light gets outside from there"}. Name the middle of the flame, window or shade where the light is seen.` };
  const way = minus(to, a), far = Math.hypot(...way); if (far < 0.5) return { share: 1, wide: 99, at: to, shade: false };
  // Straight to it, or to a place a little beside it
  const dir = way.map((v) => v / far), { u, v } = basis(dir), tries = [[0, 0], ...[2, 4, 7].flatMap((r) => Array.from({ length: 8 }, (_, k) => [r * Math.cos((Math.PI * k) / 4), r * Math.sin((Math.PI * k) / 4)]))];
  let goal = null, block = null;
  for (const [i, j] of tries) { const q = to.map((w, k) => w + u[k] * i + v[k] * j), h = hit(a, q); if (!h) { goal = q; break; } block ||= h; }
  if (!goal) return { why: `${block.o.nameAt(block.at)} stands in the way near ${spot(block.at)}, so no light gets there straight. Open the way, or move the light under its opening.` };
  const line = minus(goal, a), long = Math.hypot(...line), d = line.map((w) => w / long), b = basis(d), N = 12, REACH = 60;
  const radius = (p, edge) => Math.sqrt(Array.from({ length: N }, (_, k) => { const t = (2 * Math.PI * (k + 0.5)) / N, e = add(add(p, b.u, REACH * Math.cos(t)), b.v, REACH * Math.sin(t)); return edge(p, e) ** 2; }).reduce((x, y) => x + y, 0) / N);
  const free = (p, e) => (hit(p, e, walls)?.distance ?? 1) * REACH, shades = parts.filter((p) => p.opacity < 1 && !p.bought);
  const near = rods.find((c) => [0.5, 1, 2, 3, 4, 5].some((s) => within(c.solid, add(a, d, s)))); // a rod carries the light that gets in at its end. One farther on is only looked through
  let worst = { share: 1, wide: 2 * REACH, at: goal }, from = 0, inside = false; // from: where the light starts, or comes out of the rod
  const fits = (r, s, at) => { const share = (r * r) / (r * r + s * s); if (share < worst.share) worst = { share, wide: 2 * r, at }; };
  // Inside a shade or a hollow flame, the room around the place is what glows, and no part of the way. A hole in something opaque is the last part of it.
  let shaded = 0; const room = radius(goal, (p, e) => { const h = hit(p, e, walls); if (h && shades.some((c) => h.o.solid === c.solid)) shaded++; return (h?.distance ?? 1) * REACH; }), end = long - (shaded > 0.7 * N ? Math.min(room, long / 2) : 0);
  for (let s = Math.min(1, long / 2); s < end; s += Math.max(1, long / 50)) {
    const p = add(a, d, s);
    if (near && within(near.solid, p)) { if (!inside) fits(radius(p, (q, e) => (near.solid.rayCast(q, e)[0]?.distance ?? 0) * REACH), s - from, p); inside = true; from = s; continue; }
    if (!shades.some((c) => within(c.solid, p))) fits(radius(p, free), s - from, p); // inside a shade the light spreads anyway
  }
  return { ...worst, shade: shaded > 0.7 * N };
}

const screwName = (d) => [4, 3, 2.5, 2].find((s) => s <= d - 0.15) || 2;

/** Does the rubber band around these points go around q? */
function inHull(points, q) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const half = (l) => { const h = []; for (const c of l) { while (h.length > 1 && turn(h.at(-2), h.at(-1), c) <= 0) h.pop(); h.push(c); } h.pop(); return h; };
  const h = [...half(p), ...half(p.reverse())];
  return h.length > 2 && h.every((a, i) => turn(a, h[(i + 1) % h.length], q) >= 0);
}

function countShells(tri, n) {
  const up = Int32Array.from({ length: n }, (_, i) => i), root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  for (let t = 0; t < tri.length; t += 3) { const a = root(tri[t]); up[root(tri[t + 1])] = a; up[root(tri[t + 2])] = a; }
  const roots = new Set(); for (const i of tri) roots.add(root(i)); return roots.size;
}

function centreOfMass({ pos, tri }) {
  let v = 0; const c = [0, 0, 0];
  for (let t = 0; t < tri.length; t += 3) {
    const [a, b, d] = [0, 1, 2].map((k) => pos.subarray(3 * tri[t + k], 3 * tri[t + k] + 3));
    const w = a[0] * (b[1] * d[2] - b[2] * d[1]) + a[1] * (b[2] * d[0] - b[0] * d[2]) + a[2] * (b[0] * d[1] - b[1] * d[0]);
    v += w; for (let k = 0; k < 3; k++) c[k] += (w * (a[k] + b[k] + d[k])) / 4;
  }
  return c.map((q) => q / v);
}

/** Points spread evenly over the chosen triangles, `each` mm2 apart. */
function* spread({ pos, tri }, f, which, each) {
  let carry = 0.5, k = 0;
  for (const t of which) {
    carry += f.area[t] / each;
    while (carry >= 1) {
      carry--; k++;
      let a = (k * 0.754877666) % 1, b = (k * 0.569840291) % 1; if (a + b > 1) { a = 1 - a; b = 1 - b; }
      const [i, j, l] = [3 * tri[3 * t], 3 * tri[3 * t + 1], 3 * tri[3 * t + 2]];
      yield { t, p: [0, 1, 2].map((c) => pos[i + c] + a * (pos[j + c] - pos[i + c]) + b * (pos[l + c] - pos[i + c])), n: [f.normal[3 * t], f.normal[3 * t + 1], f.normal[3 * t + 2]] };
    }
  }
}

/** How thick is the part, straight in from its surface? */
function walls(p) {
  const f = faces(p), every = Array.from({ length: f.n }, (_, i) => i), total = f.area.reduce((a, b) => a + b, 0), limit = LIMITS.wall - 0.03;
  const round = (count) => {
    const each = total / count, out = { min: 99, worst: 99, area: 0, at: null, box: { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }, crossed: 0, crossedAt: null }; let seen = 0;
    for (const { p: q, n } of spread(p, f, every, each)) {
      seen++;
      const hits = p.solid.rayCast(q.map((v, k) => v - n[k] * 0.003), q.map((v, k) => v - n[k] * 6));
      const h = hits[0]; if (!h) continue;
      if (h.crossing > 0) { out.crossed++; out.crossedAt ||= q; continue; }
      const thick = h.distance * 5.997 + 0.003, cos = -(h.normal[0] * n[0] + h.normal[1] * n[1] + h.normal[2] * n[2]);
      if (thick >= out.min && thick >= limit) continue;
      if (cos < 0.2) continue; // the far side stands almost across: this is a corner, not a wall
      if (cos < 0.978) { // two faces that lean towards each other: a sharp edge ends there, a real thin place goes on
        const s = Math.sqrt(1 - cos * cos), u = h.normal.map((v, k) => (v + cos * n[k]) / s), on = (thick * cos) / s + 0.25;
        if (!(p.solid.windingNumber([q.map((v, k) => v + u[k] * on - n[k] * 0.03)])[0] > 0)) continue;
      }
      if (thick < out.min) out.min = thick;
      if (thick < limit) {
        out.area += each; if (thick < out.worst) { out.worst = thick; out.at = q; }
        for (let k = 0; k < 3; k++) { out.box.min[k] = Math.min(out.box.min[k], q[k]); out.box.max[k] = Math.max(out.box.max[k], q[k]); }
      }
    }
    out.crossed /= Math.max(1, seen);
    return out;
  };
  const first = round(Math.max(1500, Math.min(14000, total / 3)));
  return first.area > 0 ? round(Math.max(6000, Math.min(24000, total))) : first; // look closer where something was found
}

/** Of the steep undersides, how much has neither a wall right beside it nor walls on two sides to bridge between?
 *  A printer fills one such place with lines in one direction, so every island of it must bridge in one direction, and a hole in it cuts the lines. */
function hanging(lie, m, f, which, { bridge, ledge }) {
  const total = which.reduce((a, t) => a + f.area[t], 0), each = Math.max(total / 400, 0.3), N = 24, free = [];
  const wayUp = (p, k, long) => { const a = (2 * Math.PI * k) / N, n = Math.max(2, Math.ceil(long / 0.6)); return Array.from({ length: n - 1 }, (_, i) => [p[0] + (Math.cos(a) * long * (i + 1)) / n, p[1] + (Math.sin(a) * long * (i + 1)) / n, p[2] + 0.15]); };
  for (const { p, n } of spread(m, f, which, each)) {
    const z = p[2] - 0.12; if (z < 0.1) continue;
    const met = new Array(N).fill(Infinity); let near = Infinity;
    for (let k = 0; k < N; k++) {
      const a = (2 * Math.PI * k) / N, h = lie.rayCast([p[0], p[1], z], [p[0] + Math.cos(a) * bridge, p[1] + Math.sin(a) * bridge, z])[0];
      if (h) { met[k] = h.distance * bridge; near = Math.min(near, met[k]); }
    }
    if (n[2] < -0.985 && near <= ledge) continue; // a narrow ledge
    const solid = met.map((v, k) => (v < Infinity ? () => (solid[k] = ((w) => () => w)(lie.windingNumber(wayUp(p, k, v)).every((c) => c > 0)))() : () => false)), ways = [];
    // a wall this way and another roughly across from it (a bridge may follow a curved wall), and plastic all the way between them
    for (let k = 0; k < N / 2; k++) if ([0, -1, 1, -2, 2].some((j) => { const o = (k + N / 2 + j + N) % N; return met[k] + met[o] <= bridge && solid[k]() && solid[o](); })) ways.push(k);
    free.push({ p, near, ways, island: -1 });
  }
  let area = 0, far = -1, at = null; const reach = 2.2 * Math.sqrt(each) + 0.5;
  for (const first of free) {
    if (first.island >= 0) continue;
    const island = [first]; first.island = 1;
    for (const a of island) for (const b of free) if (b.island < 0 && Math.abs(a.p[2] - b.p[2]) < 0.3 && Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]) < reach) { b.island = 1; island.push(b); }
    const count = Array.from({ length: N / 2 }, (_, k) => island.filter((q) => q.ways.includes(k)).length), best = count.indexOf(Math.max(...count));
    for (const q of island) { if (q.ways.includes(best)) continue; area += each; if (q.near > far && q.near < Infinity) { far = q.near; at = q.p; } at ||= q.p; }
  }
  return { area, at };
}

/** From the print bed back to the place in the assembled case. */
function unturn(p, rotate, b0) {
  let q = [p[0] + (b0.min[0] + b0.max[0]) / 2, p[1] + (b0.min[1] + b0.max[1]) / 2, p[2] + b0.min[2]];
  for (const k of [2, 1, 0]) { const a = (-rotate[k] * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), i = (k + 1) % 3, j = (k + 2) % 3, r = [...q]; r[i] = c * q[i] - s * q[j]; r[j] = s * q[i] + c * q[j]; q = r; }
  return q;
}

function fallsBy({ Manifold }, outline, under, shell) {
  const below = Manifold.extrude(outline, 200).translate([0, 0, under - 200]).intersect(shell);
  return below.isEmpty() ? null : under - below.boundingBox().max[2];
}

/** Every body leaves in a straight line. Whatever can go first goes first, until one is left. */
function takeApart(parts, { plateIn, things, skip }) {
  const boardMesh = [plateIn, ...things.map((t) => t.solid)].map(meshOf), all = plateIn.add(things.length ? things.map((t) => t.solid).reduce((a, b) => a.add(b)) : plateIn);
  const bodies = [...parts.map((p) => ({ name: p.name, explode: p.explode, snap: p.snap, bought: p.bought, meshes: [p], solid: p.solid, box: p.box })), { name: "board", board: true, explode: [0, 0, 0], snap: 0, meshes: boardMesh, solid: all, box: all.boundingBox() }];
  const maps = new Map(), everything = bodies.flatMap((b) => b.meshes), why = [], order = [];
  const view = (dir) => { const b = basis(dir), key = b.d.map((v) => v.toFixed(4)).join(); let m = maps.get(key); if (!m) { m = { b, g: gridFor(everything, b), of: new Map() }; maps.set(key, m); } return m; };
  const map = (v, body) => {
    let d = v.of.get(body);
    if (!d) { const all = body.meshes.map((m) => depth(m, v.b, v.g)); d = all[0]; for (const e of all.slice(1)) for (let i = 0; i < d.near.length; i++) { if (e.near[i] < d.near[i]) d.near[i] = e.near[i]; if (e.far[i] > d.far[i]) d.far[i] = e.far[i]; } v.of.set(body, d); }
    return d;
  };
  const blocked = (a, dir, rest) => {
    const v = view(dir), out = [];
    for (const b of rest) { if (skip(a, b)) continue; const h = runsInto(map(v, a), map(v, b), v.b, v.g); if (h && h.width > Math.max(a.snap || 0, b.snap || 0) + v.g.px + 0.01) out.push({ b, h }); }
    return out;
  };
  const left = new Set(bodies), tries = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]];
  for (let moved = true; moved && left.size > 1;) {
    moved = false;
    for (const a of left) {
      const rest = [...left].filter((b) => b !== a), dir = (a.board ? tries : a.explode.some((v) => v) ? [a.explode] : []).find((d) => !blocked(a, d, rest).length);
      if (!dir) continue;
      const l = Math.hypot(...dir); a.left = dir.map((v) => +(v / l).toFixed(4)); left.delete(a); order.push(a); moved = true; break;
    }
  }
  const stay = [...left].filter((a) => !a.board && !a.explode.some((v) => v));
  if (left.size > 1) {
    for (const a of left) {
      const rest = [...left].filter((b) => b !== a);
      if (stay.includes(a)) continue;
      const h = blocked(a, a.board ? [0, 0, 1] : a.explode, rest).sort((p, q) => q.h.area - p.h.area);
      if (!h.length) continue;
      why.push(a.board
        ? `The board cannot get out in any straight line; upward it runs into ${h.map((q) => `"${q.b.name}" near ${spot(q.h.at)}`).join(", ")}. Keep everything above the board's edge and connectors clear until the lid is off: a wall may not reach over them.`
        : `"${a.name}" cannot leave along ${spot(a.explode)}: it runs into ${h.map((q) => `"${q.b.name}" near ${spot(q.h.at)}, ${mm(q.h.width)} mm wide`).join(", ")}. Change its explode direction, or remove what overhangs there.`);
    }
    if (stay.length > 1) why.push(`${list(stay.map((a) => `"${a.name}"`))} all have explode [0, 0, 0]. Only one part may stay where it is: give the others the direction in which they come off.`);
    if (!why.length) why.push(`${list([...left].map((a) => `"${a.name}"`))} do not come apart.`);
  }
  for (const a of left) order.push(a);
  const clicks = [];
  if (!why.length) order.forEach((a, i) => { if (a.left && !a.board) for (const b of order.slice(i + 1)) if (!b.board && Math.max(a.snap || 0, b.snap || 0) > 0 && !skip(a, b)) { const c = pushes(a, b); if (c) { clicks.push(`${a.name} past ${b.name} ${mm(c.long)} mm`); if (c.why) why.push(c.why); } } });
  // pushed back in, does a part come to rest? Against what leaves after it, or on the table
  const table = Math.min(...parts.map((p) => p.box.min[2]));
  order.slice(0, -1).forEach((a, i) => {
    if (a.board || !a.left || a.box.min[2] < table + 0.05) return;
    const back = a.solid.translate(a.left.map((q) => -0.5 * q));
    if (order.slice(i + 1).some((b) => skip(a, b) || back.intersect(b.solid).volume() > 0.2)) return;
    const v = view(a.left), me = map(v, a); let room = Infinity; // how far, for the report
    for (const b of order.slice(i + 1)) { const o = map(v, b); for (let k = 0; k < me.near.length; k++) { const d = me.near[k] - o.far[k]; if (d > -0.05 && d < room) room = d; } }
    why.push(`"${a.name}" floats: ${room === Infinity ? "there is nothing behind it to rest on" : `it would go ${mm(room, 2)} mm further in before anything stops it`}. Let it rest on the other part, or move it back along ${spot(a.explode)}.`);
  });
  return { order, why, bodies, clicks };
}

/** A snap bends plastic for a moment. Moves `a` out step by step: for how long does it squeeze through `b`, and could anything give way? */
function pushes(a, b) {
  const STEP = 0.5, l = Math.hypot(...a.left), d = a.left.map((v) => v / l), along = (q) => d.reduce((s, v, k) => s + Math.max(v * q.min[k], v * q.max[k]), 0), low = (q) => d.reduce((s, v, k) => s + Math.min(v * q.min[k], v * q.max[k]), 0);
  const far = along(b.box) - low(a.box); let run = 0, best = 0, from = 0, at = null, most = 0;
  for (let s = STEP / 2; s < far; s += STEP) {
    const t = a.solid.translate(d.map((v) => v * s)), q = apartBoxes(shift(a.box, d, s), b.box) ? null : t.intersect(b.solid), v = q && !q.isEmpty() ? q.volume() : 0;
    if (v < 0.03) { run = 0; continue; }
    run += STEP; if (run > best) { best = run; from = s - run + STEP / 2; }
    if (v > most) { most = v; at = { s, box: q.boundingBox(), middle: middle(q.boundingBox()) }; }
  }
  if (!best) return null;
  const names = `"${a.name}" has to squeeze`;
  if (best > LIMITS.click) return { long: best, why: `${names} through "${b.name}" over ${mm(best)} mm of its way out along ${spot(a.explode)}, near ${spot(at.middle)}. A snap may bend plastic for ${LIMITS.click} mm at most: widen everything before and after the spot where it clicks.` };
  // Two closed rings cannot bend out of the way, they must stretch. Cut both across at the tightest place.
  const turn = (s) => { const p = Math.atan2(d[1], d[0]), c = Math.acos(Math.min(1, Math.max(-1, d[2]))); return s.rotate([0, 0, (-p * 180) / Math.PI]).rotate([0, (-c * 180) / Math.PI, 0]); };
  const q = turn(a.solid.translate(d.map((v) => v * at.s)).intersect(b.solid)).boundingBox(), c = middle(q), w = Math.max(q.max[0] - q.min[0], q.max[1] - q.min[1]), z = c[2] + 0.013;
  if (Math.min(q.max[0] - q.min[0], q.max[1] - q.min[1]) < 0.6 * w) return { long: best }; // on one side only: something leans, nothing is stretched
  const A = turn(a.solid.translate(d.map((v) => v * at.s))).slice(z), B = turn(b.solid).slice(z), ringRound = (x) => x.toPolygons().some((p) => windsAround(p, c) && Math.abs(size2(p) - w) < 0.25 * w);
  const tight = A.intersect(B), give = tight.isEmpty() ? 0 : tight.area() / (Math.PI * w), stretch = (2 * give) / w;
  if (ringRound(A) && ringRound(B) && stretch > LIMITS.ring) return { long: best, why: `${names} past a closed ring of "${b.name}" near ${spot(at.middle)} that is ${mm(w)} mm wide. Ring or core would have to give ${mm(stretch * 100)} %, and printed plastic breaks at 2 to 3 %. Cut slits into one of them, so that tongues of 8 mm or more can bend.` };
  return { long: best };
}
const shift = (b, d, s) => ({ min: b.min.map((v, k) => v + d[k] * s), max: b.max.map((v, k) => v + d[k] * s) });
const size2 = (p) => Math.max(...[0, 1].map((k) => Math.max(...p.map((q) => q[k])) - Math.min(...p.map((q) => q[k]))));
const windsAround = (p, c) => { let n = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; if ((a[1] > c[1]) !== (b[1] > c[1]) && c[0] < ((b[0] - a[0]) * (c[1] - a[1])) / (b[1] - a[1]) + a[0]) n++; } return n % 2 === 1; };
