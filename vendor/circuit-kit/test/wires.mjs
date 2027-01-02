// npm run test:wires: what two checkers found wrong with the wires of our own router, on boards that it was not made with.
// node test/wires.mjs WORDS runs only the tests with these words in their names.
// Needs a Chromium, and a connection for what the cache does not have. test/boards: each comes after common.tsx, which has the parts they share.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { addCopper } from "../engine/circuit-copper.mjs";
import { checkDesignRules, checkPins, checkRouted, runLibraryRules } from "../engine/circuit-checks.mjs";
import { isPad, padShape } from "../engine/circuit-geometry.mjs";
import { readNetlist } from "../engine/circuit-netlist.mjs";
import { createParts } from "../engine/circuit-parts.mjs";
import { findWires } from "../engine/circuit-router.mjs";
import { layWires, routingHelp } from "../engine/circuit-routing.mjs";
import { runCircuit } from "../engine/circuit-run.mjs";
import { nodeHost } from "../node/host.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), host = nodeHost(), parts = await createParts({ host });
const board = (name) => `${fs.readFileSync(path.join(here, "boards/common.tsx"), "utf8")}${fs.readFileSync(path.join(here, `boards/${name}.tsx`), "utf8")}`;
/** A board with its parts and without wires */
async function page(code) { const p = await runCircuit(host, code, { parts, wires: false }); assert.equal(p.stage, "done", String(p.error)); return p; }
/** What is wrong with the wires, and nothing else. With that the tests hold whatever becomes of the other checks */
async function judge(p) {
  const json = p.circuitJson, net = readNetlist(json), found = await runLibraryRules(json), routed = checkRouted(json, net, found), rules = checkDesignRules(json, net, found);
  return { clean: routed.ok && rules.ok, enough: false, narrow: false, faults: (routed.count || 0) + (rules.ok ? 0 : 1), json, net, said: rules.ok ? rules.why : `${routed.why}\n${rules.why}` };
}
const start = (p) => ({ page: p, json: p.circuitJson, net: readNetlist(p.circuitJson), needs: new Map() });
const lay = async (code, more) => { const p = await page(code); return layWires(host, code, { parts, start: start(p), judge, only: "kit", ...more }); };

/** The wires of a finished board, [{ a, b, r, side, net }], and its vias. Measured here once more, and not with what the checks use */
function copper({ json, net }) {
  const own = new Map(net.nets.flatMap((n) => n.pins.map((p) => [p.id, n.name]))), named = new Map(net.nets.flatMap((n) => n.names.map((m) => [m, n.name]))), nets = new Map(json.filter((e) => e.type === "source_net").map((e) => [e.source_net_id, named.get(e.name)]));
  const of = new Map(json.filter((e) => e.type === "source_trace").map((t) => [t.source_trace_id, t.connected_source_port_ids.map((id) => own.get(id)).find(Boolean) || t.connected_source_net_ids.map((id) => nets.get(id)).find(Boolean)]));
  const wires = json.filter((e) => e.type === "pcb_trace").flatMap((t) => t.route.slice(1).flatMap((b, i) => { const a = t.route[i]; return a.route_type === "wire" && b.route_type === "wire" && a.layer === b.layer ? [{ a, b, r: a.width / 2, side: a.layer, net: of.get(t.source_trace_id) }] : []; }));
  return { wires, vias: json.filter((e) => e.type === "pcb_via") };
}
const toLine = (p, { a, b }) => { const x = b.x - a.x, y = b.y - a.y, k = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1))); return Math.hypot(p.x - a.x - k * x, p.y - a.y - k * y); };
const cross = (p, q) => { const s = (o, a, b) => Math.sign((a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)); return s(p.a, p.b, q.a) * s(p.a, p.b, q.b) < 0 && s(q.a, q.b, p.a) * s(q.a, q.b, p.b) < 0; };
/** The least distance between two wires of two nets */
function nearest({ wires }) {
  let least = Infinity; for (const p of wires) for (const q of wires) if (p.net !== q.net && p.side === q.side) least = Math.min(least, cross(p, q) ? -p.r - q.r : Math.min(toLine(p.a, q), toLine(p.b, q), toLine(q.a, p), toLine(q.b, p)) - p.r - q.r);
  return least;
}
/** A board in numbers, for what needs no evaluator. pads: [ref, net, x, y, w, h], holes: [x, y, diameter] */
function drawn({ width, height, pads, holes = [], pour, outline, traces = {} }) {
  const json = [{ type: "pcb_board", pcb_board_id: "b", center: { x: 0, y: 0 }, width, height, thickness: 1.6, num_layers: 2, material: "fr4", ...(outline ? { outline } : {}) }], nets = [...new Set(pads.map((p) => p[1]))];
  for (const n of nets) json.push({ type: "source_net", source_net_id: `n_${n}`, name: n, member_source_group_ids: [] }, { type: "source_trace", source_trace_id: `t_${n}`, connected_source_port_ids: pads.flatMap((p, i) => (p[1] === n ? [`p${i}`] : [])), connected_source_net_ids: [`n_${n}`], ...traces[n] });
  for (const ref of new Set(pads.map((p) => p[0]))) json.push({ type: "source_component", source_component_id: `c_${ref}`, name: ref, ftype: "simple_chip" }, { type: "pcb_component", pcb_component_id: `k_${ref}`, source_component_id: `c_${ref}`, center: { x: 0, y: 0 }, layer: "top", rotation: 0, width: 1, height: 1 });
  pads.forEach(([ref, , x, y, w = 1, h = 1], i) => json.push({ type: "source_port", source_port_id: `p${i}`, source_component_id: `c_${ref}`, name: `pin${i + 1}`, pin_number: i + 1, port_hints: [`pin${i + 1}`] }, { type: "pcb_port", pcb_port_id: `q${i}`, source_port_id: `p${i}`, pcb_component_id: `k_${ref}`, x, y, layers: ["top"] }, { type: "pcb_smtpad", pcb_smtpad_id: `s${i}`, pcb_component_id: `k_${ref}`, pcb_port_id: `q${i}`, shape: "rect", x, y, width: w, height: h, layer: "top", port_hints: [`pin${i + 1}`] }));
  holes.forEach(([x, y, d], i) => json.push({ type: "pcb_hole", pcb_hole_id: `h${i}`, hole_shape: "circle", hole_diameter: d, x, y }));
  if (pour) json.push({ type: "pcb_copper_pour", pcb_copper_pour_id: "a", source_net_id: `n_${pour}`, layer: "bottom", shape: "brep", covered_with_solder_mask: true, brep_shape: { outer_ring: { vertices: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x: x * (width / 2 - 0.5), y: y * (height / 2 - 0.5) })) }, inner_rings: [] } });
  return json;
}
const laid = async (json, how = {}) => { const net = readNetlist(json), found = await findWires(json, net, { need: new Map(), ...how }); assert.equal(found.ok, true, found.log?.join(" ")); return { found, net, json: addCopper(json, net, found, { geometry: await host.geometry(), via: { hole: 0.3, outer: 0.6 } }) }; };
const clean = (r, most) => { assert.ok(r.page, "no way for all wires"); assert.equal(r.clean, true, r.said); assert.ok(r.tried.length <= most, `${r.tried.length} tries`); const c = copper(r); assert.ok(nearest(c) > 0.0999, `${nearest(c)} mm between two nets`); return c; };

const tests = {
  async "two wide wires that come too near are a fault at any place, and so are two holes"() {
    const said = []; let missed = 0;
    for (const [w, gap] of [[0.2, 0.05], [0.6, 0.05], [1, -0.3], [2, 0.05]]) for (let k = 0; k < 20; k++) {
      const y = -3 + k * 0.137, json = drawn({ width: 40, height: 40, pads: [["A", "N0", -15, -15], ["A", "N1", -15, 15]] });
      for (const [i, at] of [y, y + w + gap].entries()) json.push({ type: "pcb_trace", pcb_trace_id: `w${i}`, source_trace_id: `t_N${i}`, route: [-8, 8].map((x) => ({ route_type: "wire", x, y: at, width: w, layer: "top" })) });
      const r = checkDesignRules(json, readNetlist(json), await runLibraryRules(json)); if (r.ok) missed++; else said.push(r.why);
    }
    assert.equal(missed, 0, `nothing said at ${missed} of 80 places`); for (const s of said) assert.match(s, /N0.*N1|N1.*N0/);
    const json = drawn({ width: 20, height: 20, pads: [["A", "N0", -5, 0]] }); for (const x of [0, 0.35]) json.push({ type: "pcb_via", pcb_via_id: `v${x}`, x, y: 0, hole_diameter: 0.3, outer_diameter: 0.6, layers: ["top", "bottom"] });
    assert.match(checkDesignRules(json, readNetlist(json), await runLibraryRules(json)).why, /a via is drilled 0\.050 mm from another via/);
  },
  async "motors: the wide ends of wires at the pins of a driver keep their distance, and no wire is thinner than the code says"() {
    const { wires } = clean(await lay(board("motors")), 1), long = wires.filter((w) => Math.hypot(w.a.x - w.b.x, w.a.y - w.b.y) > 1.5); assert.ok(long.length > 20);
    assert.ok(Math.min(...long.map((w) => 2 * w.r)) > 0.249, "thinner than minTraceWidth");
  },
  async "ears: pads that are polygons get their wires"() {
    const r = await lay(board("ears")); clean(r, 1); assert.ok(r.json.filter((e) => isPad(e) && e.shape === "polygon").length >= 2);
  },
  async "robot: the vias that a drawing brings in its cooling pad are no fault"() { clean(await lay(board("robot")), 1); },
  async "speaker: ground on both sides, its heat goes down through vias, and a wire under a screw is said"() {
    const r = await lay(board("speaker")), { wires, vias } = clean(r, 1), pad = padShape(r.json.find((e) => isPad(e) && e.pcb_component_id === r.net.comps.find((c) => c.ref === "U1").pcb.pcb_component_id && Math.min(e.width, e.height) > 1.2));
    assert.ok(vias.filter((v) => Math.abs(v.x - pad.x) + 0.3 <= pad.w / 2 + 0.001 && Math.abs(v.y - pad.y) + 0.3 <= pad.h / 2 + 0.001).length >= 1, "no via in the cooling pad");
    const under = r.json.filter((e) => e.type === "pcb_hole" && e.hole_diameter === 3.2).filter((h) => wires.some((w) => w.net !== "GND" && toLine(h, w) - w.r < 2.9)); // mm, half of the head of an M3 screw
    for (const h of under) assert.ok(r.said.includes(`under the head of the screw at pcbX=${h.x} pcbY=${h.y}`), r.said);
    for (const h of under) assert.ok(vias.every((v) => Math.hypot(v.x - h.x, v.y - h.y) - v.outer_diameter / 2 > 2.9), "a via under a screw");
  },
  async "wires go around the head of a screw where there is room, and never change sides below it"() {
    const { json } = await laid(drawn({ width: 40, height: 30, pads: [["A", "N0", -12, 0], ["B", "N0", 12, 0], ["A", "N1", -12, 2], ["B", "N1", 12, 2], ["A", "N2", -12, -2], ["B", "N2", 12, -2]], holes: [[0, 0, 3.2]] })), { wires, vias } = copper({ json, net: readNetlist(json) });
    assert.ok(Math.min(...wires.map((w) => toLine({ x: 0, y: 0 }, w) - w.r), ...vias.map((v) => Math.hypot(v.x, v.y) - v.outer_diameter / 2)) > 2.9);
  },
  async "only the pad below a chip gets vias for its heat, and not the large pad of a pin"() {
    const pins = [-1.5, -0.5, 0.5, 1.5].flatMap((y) => [["U1", `S${y}`, -12.5, y, 0.8, 0.4], ["U1", `T${y}`, -7.5, y, 0.8, 0.4], ["J1", `S${y}`, -16, 4 * y, 1, 1], ["J1", `T${y}`, -3, 4 * y, 1, 1]]), { vias } = copper({ ...(await laid(drawn({ width: 40, height: 24, pour: "GND", pads: [["U1", "GND", -10, 0, 3, 3], ["C1", "GND", 10, 0, 3, 3], ["C1", "S1.5", 15, 0, 3, 3], ...pins] }))) });
    const inside = (x) => vias.filter((v) => Math.abs(v.x - x) < 1.5 && Math.abs(v.y) < 1.5).length; assert.ok(inside(-10) >= 4, `${inside(-10)} vias below the chip`); assert.equal(inside(10), 0);
  },
  async "the wires of a crystal stay on their side, and pins that stand too far apart are said before any wire"() {
    for (const flat of ["N0", "N1"]) { // the two cross, so that one of them has to change sides
      const json = drawn({ width: 30, height: 30, pads: [["A", "N0", -8, 0], ["B", "N0", 8, 0], ["A", "N1", 0, -8], ["B", "N1", 0, 8]], traces: { [flat]: { max_via_count: 0 } } }), { found } = await laid(json);
      assert.ok(found.wires.filter((w) => w.net.name === flat).every((w) => w.points.every((p) => !p.via)), flat);
    }
    const far = drawn({ width: 40, height: 30, pads: [["U1", "X", -12, 0], ["Y1", "X", 3, 0]], traces: { X: { max_length: 10 } } }); far.find((e) => e.type === "source_trace").connected_source_net_ids = [];
    const r = checkDesignRules(far, readNetlist(far), await runLibraryRules(far, { wires: false }), { wires: false }); assert.equal(r.ok, false); assert.match(r.why, /15\.0 mm apart.*10 mm long at most: move (U1|Y1) at least 5\.5 mm closer to (U1|Y1)/);
  },
  async "a pin that the drawing has no pad for is said before any wire, with the names that the drawing has"() {
    const pad = (n, x) => `<smtpad shape="rect" width="0.6mm" height="1mm" portHints={["${n}"]} pcbX={${x}} pcbY={0} />`;
    const p = await page(`export default () => (<board width="30mm" height="20mm"><chip name="J1" pinLabels={{ pin1: "D1", pin2: "D2", pin3: "VBUS_A" }} footprint={<footprint>${pad("pin1", -2)}${pad("pin2", 0)}<smtpad shape="rect" width="0.6mm" height="1mm" portHints={["pin15", "VBUS1", "A4B9"]} pcbX={2} pcbY={0} /></footprint>} connections={{ D1: "net.A", D2: "net.B", VBUS_A: "net.V5" }} />
      <resistor name="R1" resistance="1k" footprint="0603" pcbX={8} pcbY={5} connections={{ pin1: "net.V5", pin2: "net.A" }} /><resistor name="R2" resistance="1k" footprint="0603" pcbX={-8} pcbY={5} connections={{ pin1: "net.V5", pin2: "net.B" }} /></board>)`);
    const r = checkPins(readNetlist(p.circuitJson), p.circuitJson); assert.equal(r.ok, false, r.why); assert.match(r.why, /J1: VBUS_A has no pad in its drawing.*pin15 = VBUS1 = A4B9.*pinLabels=\{\{ pin15: "VBUS1" \}\}/);
  },
  async "glasses: 18 wires find their way over a bridge of 5 mm"() { clean(await lay(board("glasses")), 7); },
  async "a bridge and a strip that are too narrow for their wires are said at once, with the width that is enough"() {
    const narrow = board("glasses").replace(/6\.525, 353\.475/, "2.6, 357.4").replace(/186\.525, 533\.475/, "182.6, 537.4"), code = await page(narrow), from = performance.now();
    const none = { run: async () => assert.fail("a router was started") }, r = await layWires(host, narrow, { parts, start: start(code), judge, ...none }); assert.ok(performance.now() - from < 20000, "that took too long"); assert.equal(r.page, null); assert.deepEqual(r.tried, []);
    const say = (p, r) => routingHelp(p.circuitJson, readNetlist(p.circuitJson), [], r.tried, r.found, r.shut).join("\n"), text = say(code, r);
    assert.match(text, /^too narrow around pcbX=-?\d+(\.\d)? pcbY=0: the board is 2 mm wide there.*19 wires have to get through.*at most 12 thin ones fit.*at least 5 mm wide/); assert.doesNotMatch(text, /mm larger/);
    const N = 48, row = Array.from({ length: N }, (_, i) => [["A", `L${i}`, -60 - 0.7 * i, 0, 0.3, 1], ["B", `L${i}`, 30 + 0.7 * i, 0, 0.3, 1]]).flat(), json = drawn({ width: 200, height: 10, pads: row, holes: [[0, 0, 4.3]] }), strip = { circuitJson: json }, s = await layWires(host, "", { parts, start: start(strip), judge, ...none });
    assert.match(say(strip, s), /the board is 10 mm wide there.*the hole at pcbX=0 pcbY=0 takes 4\.7 mm.*48 wires have to get through.*at most 40 thin ones/);
  },
  async "no clock decides how often our own router tries"() {
    const json = drawn({ width: 20, height: 20, pads: [["A", "N0", -5, 0], ["B", "N0", 5, 0]] }); let asked = 0;
    const r = await layWires(host, "", { parts, start: start({ circuitJson: json }), only: "kit", totalMs: 1, judge: async () => ({ clean: ++asked === 3, enough: false, narrow: false, faults: 1 }) }); assert.equal(asked, 3); assert.equal(r.clean, true);
  },
  async "a router that laid no wire at all is no result, and its words are not the advice"() {
    const json = drawn({ width: 20, height: 20, pads: [["A", "N0", -5, 0], ["B", "N0", 5, 0]], holes: [-8, -6, -4, -2, 0, 2, 4, 6, 8].map((y) => [0, y, 1.95]).concat([[0, 9.5, 0.9], [0, -9.5, 0.9]]) }), asked = [];
    const r = await layWires(host, "", { parts, start: start({ circuitJson: json }), judge: async (p) => { asked.push(p); return { clean: false, enough: false, faults: 3 }; }, run: async () => ({ stage: "done", circuitJson: [...json, { type: "pcb_autorouting_error", message: "ran out of iterations" }] }) });
    assert.equal(r.page, null); assert.equal(asked.length, 0); assert.match(r.tried.at(-1).ended, /laid no wire: ran out of iterations/);
  },
  async "the program ends when it is told to, also while our own router works"() {
    const child = spawn(process.execPath, [path.join(here, "../kit.mjs")], { stdio: ["pipe", "ignore", "ignore"] }), code = fs.readFileSync(path.join(here, "boards/glasses.tsx"), "utf8");
    const gone = new Promise((ok) => child.on("exit", (n, signal) => ok({ n, signal, at: performance.now() }))); child.stdin.end(JSON.stringify({ do: "circuit", router: "kit", code: `${fs.readFileSync(path.join(here, "boards/common.tsx"), "utf8")}${code}` }) + "\n");
    const early = await Promise.race([gone, new Promise((ok) => setTimeout(ok, 12000))]); assert.equal(early, undefined, "it was over before the signal");
    const told = performance.now(); child.kill("SIGTERM"); const end = await gone; assert.ok(end.at - told < 5000, `${Math.round(end.at - told)} ms`); assert.equal(end.n, 143);
  },
};
const words = process.argv.slice(2); let bad = 0;
for (const name of ["log", "info", "debug"]) console[name] = () => {}; // libraries
for (const [name, f] of Object.entries(tests)) {
  if (words.length && !words.some((w) => name.includes(w))) continue;
  const t = performance.now(), cpu = process.cpuUsage();
  try { await f(); process.stdout.write(`ok    ${name}`); } catch (e) { bad++; process.stdout.write(`FAIL  ${name}\n      ${String(e.message).split("\n").slice(0, 12).join("\n      ").slice(0, 1500)}\n     `); }
  const used = process.cpuUsage(cpu); process.stdout.write(` (${((performance.now() - t) / 1000).toFixed(1)} s, here ${((used.user + used.system) / 1e6).toFixed(1)} s of processor time)\n`);
}
await host.close(); process.exit(bad ? 1 : 0);
