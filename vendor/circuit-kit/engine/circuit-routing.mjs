// Lays the wires. First with our own router (circuit-router.mjs), which needs seconds and always lays the same wires. Where it finds no way,
// the routers of tscircuit try: two at a time, and the first board without a fault is taken.
import { runCircuit } from "./circuit-run.mjs";
import { findWires } from "./circuit-router.mjs";
import { addCopper } from "./circuit-copper.mjs";
import { around, box, boardOutline, edgeDistance, hit, inside, isPad, padShape } from "./circuit-geometry.mjs";
import { FACTORY } from "./circuit-rules.mjs";
import { neckAt, sayNeck, shutNeck } from "./circuit-necks.mjs";

export const OWN = "kit";
/** How our own router tries, until nothing is wrong. First with room to spare, then closer to what the factory can make (circuit-rules.mjs), and at last through the ground area at no extra price, which is the way past a neck. */
const CLOSE = { least: FACTORY.WIRE, via: { hole: 0.3, outer: 0.5 }, gap: 0.12 }, TRIES = [{}, { least: FACTORY.WIRE, seed: 2 }, { ...CLOSE, seed: 3 }, ...[4, 5, 6, 7].map((seed) => ({ ...CLOSE, seed, dearer: 1, effort: 1.2e7 }))];
const OWN_MS = 180000, WRONG = 3; // No clock decides which board passes: every try gets its turn, also on a slow computer, and OWN_MS only keeps a job from its end at 300 s. WRONG: so many boards with all wires and a fault, then another try does not help either
/** start: what is known of the board without wires: { page, json, net, needs }. → like layWires, with { found } of the last try */
async function layOwn(host, { page, json, net, needs }, { judge, tries = TRIES, ownMs = OWN_MS }) {
  const geometry = await host.geometry(), tried = [], late = performance.now() + ownMs; let best = null, found = null, wrong = 0;
  const pause = () => new Promise((ok) => setTimeout(ok)); // whoever wants to stop this gets a turn
  for (const todo = [...tries]; todo.length && wrong < WRONG && (!found || performance.now() < late);) {
    const how = todo.shift(), t = performance.now(), via = how.via || { hole: 0.3, outer: 0.6 }, entry = { router: OWN, ended: "", seconds: 0 }; tried.push(entry);
    found = await findWires(json, net, { need: needs, pause, ...how, via });
    const done = found.ok && { ...page, circuitJson: addCopper(json, net, found, { geometry, via }) }, verdict = done && (await judge(done));
    entry.seconds = Math.round((performance.now() - t) / 100) / 10;
    entry.ended = !done ? `no way for ${new Set([...found.open, ...found.full].map((p) => p.net)).size} nets` : verdict.clean ? "without a fault" : `${verdict.faults} fault${verdict.faults === 1 ? "" : "s"}`;
    if (done && (!best || verdict.clean || verdict.faults < best.faults)) best = { page: done, router: OWN, ...verdict };
    if (done && !verdict.narrow) wrong++;
    if (verdict?.narrow && !how.avoid) { todo.unshift({ ...how, avoid: 40 }); continue; } // a wire runs across copper that a large current needs. Once more, around it
    if (best?.clean || best?.enough) break;
  }
  return { ...best, tried, found };
}

/** The usual router first: it is the most careful one. The others are often quicker and often lay wires too close, and sometimes they finish what the usual one does not. */
export const ROUTERS = [null, "beta_pipeline1", "beta_pipeline7", "beta_pipeline4", "beta_pipeline5"];
export const ROUTE_MS = 100000; // for all of them together
const AT_ONCE = 2, EACH_MS = 50000, LEAST_MS = 12000; // each of the others. The usual router may take all the time there is
export const nameOf = (router) => router || "usual";

/**
 * judge(page) → { clean, enough, faults: how many }, for a page that is done. enough: the wires are right, and what is wrong is no matter of the router,
 * so that no other one is started. run, only (the name of one router): for tests.
 * → what judge said of the best page, with { page, router, clean, tried: [{ router, ended, seconds }] }. page is null when no router came to an end.
 * found: how far our own router came. shut: the neck that no router can get all wires through, and then none was started.
 */
export async function layWires(host, code, { parts, start, judge, totalMs = ROUTE_MS, eachMs = EACH_MS, only, run = (o) => runCircuit(host, code, o) }) {
  const end = performance.now() + totalMs, waiting = only === undefined ? [...ROUTERS] : ROUTERS.filter((r) => nameOf(r) === only), tried = [], stop = new AbortController();
  let best = null, found = null;
  const shut = start && (only === undefined || only === OWN) && shutNeck(start.json, start.net); if (shut) return { page: null, router: null, clean: false, tried, shut }; // more wires than any router can get through. That takes a moment, and not two minutes
  if (start && (only === undefined || only === OWN)) {
    const own = await layOwn(host, start, { judge }); tried.push(...own.tried); found = own.found;
    if (own.clean || own.enough || only === OWN) return { page: null, router: null, clean: false, ...own };
    best = own.page ? own : null;
  }
  const worker = async () => {
    while (waiting.length && !best?.enough && !best?.clean) {
      const left = end - performance.now();
      if (left < Math.min(LEAST_MS, totalMs / 2)) return;
      const router = waiting.shift(), t = performance.now(), entry = { router: nameOf(router), ended: "not finished", seconds: 0 };
      tried.push(entry);
      const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(Math.round(router ? Math.min(left, eachMs) : left))]);
      const page = await run({ parts, router, signal, timeoutMs: totalMs }).catch((e) => ({ stage: "error", error: e.message }));
      entry.seconds = Math.round((performance.now() - t) / 100) / 10;
      if (best?.clean) { entry.ended = "not needed any more"; return; }
      if (page.stage !== "done") { if (page.stage !== "stopped") entry.ended = String(page.error || page.stage).split("\n")[0].slice(0, 200); continue; }
      if (start && page.circuitJson && !page.circuitJson.some((e) => e.type === "pcb_trace")) { const e = page.circuitJson.find((e) => e.type === "pcb_autorouting_error"); entry.ended = `laid no wire${e ? `: ${String(e.message).split("\n")[0].slice(0, 120)}` : ""}`; continue; } // no result to judge, and its words are about its own settings
      const verdict = await judge(page);
      if (best?.clean) return;
      entry.ended = verdict.clean ? "without a fault" : `${verdict.faults} fault${verdict.faults === 1 ? "" : "s"}`;
      if (!best || verdict.clean || verdict.faults < best.faults) best = { page, router: nameOf(router), ...verdict };
      if (verdict.clean) stop.abort();
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return { page: null, router: null, clean: false, ...best, tried, found };
}

const LOOK = 9, STEP = 3, GAP = 0.2; // a window of 9 x 9 mm, moved by 3 mm
/**
 * Where the wires have least room: as if each net ran the shortest way, how many mm of wire want through a window, and how much copper there is left for them?
 * → [{ x, y, share, wires, refs }], the fullest first. share 1 = every free spot on both sides would be taken.
 */
export function crowdedPlaces(json, net, modules = []) {
  const board = json.find((e) => e.type === "pcb_board"), edge = boardOutline(board), b = around(edge);
  const pads = json.filter(isPad).map((e) => ({ e, s: padShape(e) })), port = new Map(json.filter((e) => e.type === "pcb_port").map((p) => [p.pcb_port_id, p.source_port_id])), poured = new Set(json.filter((e) => e.type === "pcb_copper_pour").map((e) => e.source_net_id));
  const at = new Map(); for (const { e, s } of pads) { const id = port.get(e.pcb_port_id); if (id && !at.has(id)) at.set(id, s); }
  const wires = [];
  for (const n of net.nets) {
    const own = json.filter((e) => e.type === "source_net" && n.names.includes(e.name));
    if (own.some((e) => poured.has(e.source_net_id))) continue; // a copper area does it
    const wide = Math.max(board.nominal_trace_width || 0.25, ...own.map((e) => e.trace_width || 0)) + GAP, left = n.pins.map((p) => at.get(p.id)).filter(Boolean), done = left.splice(0, 1);
    while (left.length) { // the shortest tree
      let best = null; for (const p of left) for (const q of done) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (!best || d < best.d) best = { p, q, d }; }
      wires.push({ n, a: best.q, b: best.p, wide }); done.push(best.p); left.splice(left.indexOf(best.p), 1);
    }
  }
  const points = wires.flatMap((w) => { const l = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), k = Math.max(1, Math.ceil(l / 0.5)); return Array.from({ length: k }, (_, i) => ({ w, x: w.a.x + ((w.b.x - w.a.x) * (i + 0.5)) / k, y: w.a.y + ((w.b.y - w.a.y) * (i + 0.5)) / k, room: (l / k) * w.wide })); });
  const out = [], holes = json.filter((e) => e.type === "pcb_hole");
  for (let y = b.y0 + LOOK / 2; y <= b.y1 - LOOK / 2 + STEP; y += STEP) for (let x = b.x0 + LOOK / 2; x <= b.x1 - LOOK / 2 + STEP; x += STEP) {
    if (!inside(edge, { x, y })) continue;
    const w = box(x, y, LOOK, LOOK), here = points.filter((p) => p.x > w.x0 && p.x < w.x1 && p.y > w.y0 && p.y < w.y1);
    if (!here.length) continue;
    let free = 0; // mm2 on both sides, from a raster of 0.5 mm
    const near = pads.filter((p) => hit(p.s.box, w)), drilled = holes.filter((h) => hit(box(h.x, h.y, 4, 4), w));
    for (let j = 0.25; j < LOOK; j += 0.5) for (let i = 0.25; i < LOOK; i += 0.5) {
      const p = { x: w.x0 + i, y: w.y0 + j }; if (!inside(edge, p) || drilled.some((h) => Math.hypot(h.x - p.x, h.y - p.y) < (h.hole_diameter ?? 3) / 2 + GAP)) continue;
      const on = near.filter(({ s }) => p.x > s.box.x0 - GAP && p.x < s.box.x1 + GAP && p.y > s.box.y0 - GAP && p.y < s.box.y1 + GAP);
      free += 0.25 * ((on.some(({ s }) => s.side !== "bottom") ? 0 : 1) + (on.some(({ s }) => s.side !== "top") ? 0 : 1));
    }
    const refs = [...new Set(near.map(({ e }) => net.comps.find((c) => c.pcb?.pcb_component_id === e.pcb_component_id)?.ref).filter(Boolean))].sort((p, q) => p.localeCompare(q, "en", { numeric: true }));
    out.push({ x: Math.round(x), y: Math.round(y), share: here.reduce((s, p) => s + p.room, 0) / Math.max(free, 1), wires: new Set(here.map((p) => p.w)).size, refs, under: modules.find((m) => m.place && hit(m.place.box, box(x, y, 1, 1)))?.ref });
  }
  out.sort((p, q) => q.share - p.share);
  return out.filter((p, i) => !out.slice(0, i).some((q) => Math.hypot(p.x - q.x, p.y - q.y) < LOOK)).slice(0, 3);
}

const NEAR = 2.5, EACH = 2 * FACTORY.WIRE; // mm. NEAR: what belongs to one place. EACH: what one thin wire takes there, with its distance to the next
/**
 * Where our own router found no way: the places at which wires still cross or a pad is walled in, what stands on both sides, how many wires want
 * through and how many fit, and a part that can make room, with the place to put it. → lines for the report
 */
export function tightPlaces(json, net, found) {
  const closed = found.open.flatMap((o) => o.pads.map((p) => ({ x: p.x, y: p.y, net: o.net, pad: p }))), left = closed.length ? closed : [...found.full], places = [], edge = boardOutline(json.find((e) => e.type === "pcb_board"));
  while (left.length && places.length < 3) { // the largest heap first
    const heap = left.map((p) => left.filter((q) => Math.hypot(p.x - q.x, p.y - q.y) < NEAR)).reduce((a, b) => (b.length > a.length ? b : a));
    for (const p of heap) left.splice(left.indexOf(p), 1);
    places.push({ x: heap.reduce((s, p) => s + p.x, 0) / heap.length, y: heap.reduce((s, p) => s + p.y, 0) / heap.length, heap });
  }
  const mm = (v) => String(Math.round(v * 10) / 10 + 0), pads = json.filter(isPad).map((e) => ({ comp: net.comps.find((c) => c.pcb?.pcb_component_id === e.pcb_component_id), box: padShape(e).box }));
  const holes = json.filter((e) => e.type === "pcb_hole").map((h) => ({ hole: h, box: box(h.x, h.y, h.hole_diameter ?? h.hole_width, h.hole_diameter ?? h.hole_height) })), things = [...pads, ...holes];
  const apart = (a, b) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1)), same = (a, b) => (a.comp || a.hole || edge) === (b.comp || b.hole || edge);
  const nameOf = (t) => t.comp?.ref || (t.hole ? `the hole at pcbX=${mm(t.hole.x)} pcbY=${mm(t.hole.y)}` : "the edge of the board");
  const nearestEdge = (x, y) => edge.map((a, i) => { const b = edge[(i + 1) % edge.length], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1))); return { x0: a.x + t * dx, x1: a.x + t * dx, y0: a.y + t * dy, y1: a.y + t * dy }; }).reduce((p, q) => (Math.hypot(q.x0 - x, q.y0 - y) < Math.hypot(p.x0 - x, p.y0 - y) ? q : p));
  const necks = []; // a neck of the board first: there no part has to move
  return places.flatMap(({ x, y, heap }) => {
    const neck = neckAt(json, net, { x, y }); if (neck) { if (necks.some((n) => Math.hypot(n.x - neck.x, n.y - neck.y) < 2 * NEAR + neck.long / 2)) return []; necks.push(neck); return [sayNeck(neck)]; }
    const spot = { x0: x, y0: y, x1: x, y1: y }, near = [...things, { box: nearestEdge(x, y) }].map((t) => ({ ...t, d: apart(t.box, spot), side: [(t.box.x0 + t.box.x1) / 2 - x, (t.box.y0 + t.box.y1) / 2 - y] })).sort((a, b) => a.d - b.d).slice(0, 24), a = near[0], b = near.find((t) => !same(t, a) && t.side[0] * a.side[0] + t.side[1] * a.side[1] < 0) || near.find((t) => !same(t, a));
    const want = [...new Set([...heap.map((p) => p.net), ...found.wires.filter((w) => w.points.some((p, i) => edgeDistance([p, w.points[i - 1] || p], { x, y }) < NEAR / 2)).map((w) => w.net)])], names = want.slice(0, 6).map((n) => n.name).join(", "), at = `around pcbX=${mm(x)} pcbY=${mm(y)}`, shut = heap.find((p) => p.pad)?.pad;
    const gap = b ? apart(a.box, b.box) : 0, fit = Math.max(0, Math.floor((gap - FACTORY.WIRE) / EACH)), first = `too full ${at}${b ? `, between ${nameOf(a)} and ${nameOf(b)}, which are ${mm(gap)} mm apart` : ""}: ${shut ? `no wire can reach ${shut.ref || "a pad"} (${heap[0].net.name}) there` : `the wires of ${names}${want.length > 6 ? " and others" : ""} all want through${b ? `, and about ${fit} fit${fit === 1 ? "s" : ""} on each side of the board` : ""}`}`;
    const more = Math.max(1, Math.ceil(2 * (Math.ceil(want.length / 2) * EACH + 2 * FACTORY.WIRE - gap)) / 2), movable = [a, b].filter((t) => t && (t.comp?.pcb || t.hole)).sort((p, q) => !p.comp - !q.comp || (p.comp && p.comp.pins.length - q.comp.pins.length)); // a hole for a screw last
    for (let by = more; by <= 15; by += 0.5) for (const t of movable) { // the shortest way to where it stands free: first straight away from the other one
      const o = same(t, a) ? b : a, own = things.filter((p) => same(p, t)), rest = things.filter((p) => !same(p, t)), c = t.hole || t.comp.pcb.center, dx = Math.sign((t.box.x0 + t.box.x1 - o.box.x0 - o.box.x1) || 1), dy = Math.sign((t.box.y0 + t.box.y1 - o.box.y0 - o.box.y1) || 1), flat = Math.max(t.box.x0 - o.box.x1, o.box.x0 - t.box.x1) >= Math.max(t.box.y0 - o.box.y1, o.box.y0 - t.box.y1);
      for (const [i, j] of (flat ? [[dx, 0], [dx, dy], [dx, -dy], [0, dy], [0, -dy]] : [[0, dy], [dx, dy], [-dx, dy], [dx, 0], [-dx, 0]]).slice(0, t.hole ? 1 : 5)) { // a hole only straight away: a case has a post there
        const moved = own.map(({ box: q }) => ({ x0: q.x0 + i * by, y0: q.y0 + j * by, x1: q.x1 + i * by, y1: q.y1 + j * by }));
        if (moved.every((q) => [[q.x0, q.y0], [q.x1, q.y0], [q.x1, q.y1], [q.x0, q.y1]].every(([x, y]) => inside(edge, { x, y }) && edgeDistance(edge, { x, y }) > 1) && !rest.some((p) => apart(p.box, q) < 1))) return `${first}. Move ${nameOf(t)} to pcbX=${mm(c.x + i * by)} pcbY=${mm(c.y + j * by)}, where no other part is in the way`;
      }
    }
    return `${first}. Nothing there can move without hitting something else: give it ${mm(more)} mm more by a larger board, with the other parts moved outwards`;
  });
}

/** Lights and resistors whose wire has to go round each other: the resistor's far end is nearer to the light than the end it is wired to. */
function turnedResistors(json, net) {
  const port = new Map(json.filter((e) => e.type === "pcb_port").map((p) => [p.source_port_id, p])), out = [];
  for (const r of net.comps.filter((c) => c.ftype === "simple_resistor" && c.pins.length === 2)) for (const p of r.pins) {
    const q = p.net?.pins.length === 2 && p.net.pins.find((o) => o !== p && o.comp.ftype === "simple_led"), other = r.pins.find((o) => o !== p); if (!q) continue;
    const [a, b, l] = [p, other, q].map((o) => port.get(o.id)); if (!a || !b || !l) continue;
    const mine = Math.hypot(a.x - l.x, a.y - l.y); if (Math.hypot(b.x - l.x, b.y - l.y) < mine - 0.5) out.push(`${r.ref} (to ${q.comp.ref})`);
  }
  return out;
}

/** Parts with pads close together and something beside them: the wires need the room around them to get out. → ["MK1 (C1 is 1.2 mm away)"] */
function hemmedIn(json, net) {
  const pads = json.filter(isPad).map((e) => ({ id: e.pcb_component_id, b: padShape(e).box })), gap = (p, q) => Math.hypot(Math.max(0, p.x0 - q.x1, q.x0 - p.x1), Math.max(0, p.y0 - q.y1, q.y0 - p.y1)), refOf = (id) => net.comps.find((c) => c.pcb?.pcb_component_id === id)?.ref;
  return net.comps.filter((c) => c.pcb && c.pins.length > 5).flatMap((c) => {
    const own = pads.filter((p) => p.id === c.pcb.pcb_component_id), fine = own.some((p, i) => own.slice(i + 1).some((q) => gap(p.b, q.b) < 0.5)); if (!fine) return [];
    const next = pads.filter((p) => p.id !== c.pcb.pcb_component_id).map((p) => ({ ref: refOf(p.id), d: Math.min(...own.map((q) => gap(p.b, q.b))) })).filter((p) => p.ref && p.d < ROOM).sort((p, q) => p.d - q.d)[0];
    return next ? [`${c.ref} (${next.ref} is ${next.d.toFixed(1)} mm away)`] : [];
  });
}
const ROOM = 3;

/** What to do when no router finishes. Never to leave out a part: whatever is on the board was asked for. */
export function routingHelp(json, net, modules, tried, found, shut) {
  if (shut) return [sayNeck(shut), "Keep every part. No router was started: more room elsewhere, or another place for a small part, lets no more wires through there"];
  const board = json.find((e) => e.type === "pcb_board"), b = around(boardOutline(board)), w = b.x1 - b.x0, h = b.y1 - b.y0, more = Math.max(6, Math.round(0.15 * Math.min(w, h))), strip = Math.max(w, h) > 2.5 * Math.min(w, h);
  const tight = found && !found.ok ? tightPlaces(json, net, found) : [], full = tight.length ? [] : crowdedPlaces(json, net, modules), turned = turnedResistors(json, net), fine = hemmedIn(json, net), sockets = net.comps.filter((c) => c.source.gender === "female").map((c) => c.ref);
  const ground = net.nets.find((n) => n.ground), poured = json.some((e) => e.type === "pcb_copper_pour" && json.some((n) => n.type === "source_net" && n.source_net_id === e.source_net_id && ground?.names.includes(n.name)));
  return [
    ...tight,
    ...(full.length ? [`the wires have least room ${full.map((p) => `around pcbX=${p.x} pcbY=${p.y} (${p.wires} wires between ${p.refs.slice(0, 8).join(", ")}${p.refs.length > 8 ? " and others" : ""})`).join(", then ")}`] : []),
    `Keep every part. What helps: ${[
      tight.length ? "first what is said above" : full.length && "move the parts named here 2 to 3 mm apart",
      `a board about ${more} mm larger${strip ? " across its short side" : ""} (now ${w.toFixed(0)} x ${h.toFixed(0)}) with the parts spread over it`,
      "parts that share a net next to each other",
      fine.length && `${ROOM} mm of free board on every side of the parts with fine pads, and a place away from the crowd for them: ${fine.slice(0, 4).join(", ")}`,
      sockets.length && `more room around the sockets ${sockets.slice(0, 4).join(", ")}: no part between them, and small parts 3 mm away from their pins`,
      turned.length ? `a resistor turned by 180° or on the other side of its light, so that the wire between them is short: ${turned.slice(0, 6).join(", ")}` : net.comps.some((c) => c.ftype === "simple_led") && "a resistor on the other side of its light where its wire crosses others",
      !poured && `<copperpour layer="bottom" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" /> for the ground`,
    ].filter(Boolean).join("; ")}`,
    ...(tried?.length ? [`tried: ${tried.map((t) => `${t.router} router ${t.seconds} s, ${t.ended}`).join("; ")}`] : []),
  ];
}
