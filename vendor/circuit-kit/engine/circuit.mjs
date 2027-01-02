// Circuit code in, checked board and everything needed to order it out.
// The code runs in a locked place (circuit-run.mjs). What is here only reads the finished Circuit JSON.
// First without wires: that takes seconds, and most faults show there. Only a board without a fault gets its wires (circuit-routing.mjs).
import { runCircuit } from "./circuit-run.mjs";
import { createParts, chipSize, NOT_HERE, TAKE_ANOTHER } from "./circuit-parts.mjs";
import { readNetlist } from "./circuit-netlist.mjs";
import { placeModules } from "./circuit-modules.mjs";
import { tidySilkscreen, checkLettering } from "./circuit-silk.mjs";
import { boardSvg } from "./circuit-board-svg.mjs";
import { drawSchematic } from "./circuit-schematic.mjs";
import * as check from "./circuit-checks.mjs";
import { checkHighCurrent } from "./circuit-power.mjs";
import { mouthOf, opensTo } from "./circuit-connectors.mjs";
import { layWires, routingHelp, ROUTE_MS } from "./circuit-routing.mjs";
import { bomCsv, cplCsv, placements, gerbersZip, netlistText, boardGlb, priceOf } from "./circuit-files.mjs";
import { faultsInCircuit } from "./syntax.mjs";
import { simplify, boardOutline, around, mod360, r3, turn, join } from "./circuit-geometry.mjs";

export const CHECKS = ["compiles", "evaluator", "routed", "design_rules", "pins_connected", "nets", "supply_ground", "leds", "voltages", "current", "high_current", "parts", "footprints", "pin_names", "plug_ins", "module_pins", "schematic"];

const si = (v, unit) => { if (!Number.isFinite(v)) return ""; const [f, p] = v >= 1e6 ? [1e6, "M"] : v >= 1e3 ? [1e3, "k"] : v >= 1 || v === 0 ? [1, ""] : v >= 1e-3 ? [1e-3, "m"] : v >= 1e-6 * 0.999 ? [1e-6, "µ"] : v >= 1e-9 * 0.999 ? [1e-9, "n"] : [1e-12, "p"]; return `${Number((v / f).toPrecision(4))}${p}${unit}`; };
function describe(c, part) {
  const s = c.source, kind = (part?.description || "").split(part?.package || "\0").slice(1).join(" ").replace(/\bROHS\b/g, "").trim();
  switch (c.ftype) {
    case "simple_resistor": return ["resistor", si(Number(s.resistance), "Ω")];
    case "simple_capacitor": return ["capacitor", si(Number(s.capacitance), "F")];
    case "simple_inductor": return ["inductor", si(Number(s.inductance), "H")];
    case "simple_led": return ["LED", s.color || ""];
    case "simple_diode": return ["diode", part?.mfr || s.manufacturer_part_number || ""];
    case "simple_mosfet": return [`${s.channel_type === "p" ? "P" : "N"}-channel MOSFET`, part?.mfr || s.manufacturer_part_number || ""];
    case "simple_transistor": return [`${s.transistor_type || ""} transistor`.trim(), part?.mfr || s.manufacturer_part_number || ""];
    case "simple_push_button": return ["push button", ""];
    case "simple_pin_header": return [s.gender === "female" ? "socket for pins" : "pin header", `1x${s.pin_count}`];
    default: return [kind || "part", part?.mfr || s.manufacturer_part_number || ""];
  }
}
const USUAL_HEIGHT = { simple_resistor: 0.6, simple_capacitor: 1.3, simple_led: 1, simple_mosfet: 1.2, simple_transistor: 1.2, simple_diode: 1.3, simple_push_button: 2, simple_pin_header: 8.5, simple_chip: 2 };

/** Looks up every part: number, stock, how it is built. */
async function lookUp(json, net, parts) {
  const info = new Map(), cad = new Map(json.filter((e) => e.type === "cad_component").map((e) => [e.source_component_id, e]));
  const isMissing = json.filter((e) => e.type === "unknown_error_finding_part");
  await Promise.all(net.comps.map(async (c) => {
    c.footprint = cad.get(c.id)?.footprinter_string || "";
    const numbers = [c.source.supplier_part_numbers?.jlcpcb || []].flat().slice(0, 5).map((n) => `C${String(n).replace(/^C/i, "")}`);
    const i = { placed: !c.pcb?.do_not_place, c: numbers[0] || null, part: null, at: Date.now(), hints: [] };
    info.set(c, i);
    try {
      for (const n of numbers) { // the first that is in stock, else the first that exists
        const r = await parts.part(n);
        if (r.part && (!i.part || r.part.stock > 0)) Object.assign(i, { c: n, part: r.part, at: r.at });
        if (i.part?.stock > 0) break;
      }
      if (i.placed && !(i.part?.stock > 0)) {
        const size = chipSize(c.footprint) || "", mpn = c.source.manufacturer_part_number;
        const [what, value] = describe(c, null), words = mpn || (/led|header|mosfet|transistor|resistor|capacitor/.test(c.ftype) ? [c.ftype === "simple_pin_header" ? `${c.source.gender || "male"} header 2.54` : c.ftype === "simple_led" ? "LED" : what, value, size || (c.footprint.startsWith("sot23") ? "SOT-23" : "")].filter(Boolean).join(" ") : "");
        if (words) i.hints = (await parts.search(words)).components.filter((p) => p.stock > 500).slice(0, 3);
      }
    } catch (e) { i.error = e.message; }
    if (!i.c && (isMissing.length || i.error)) { i.error ||= "the parts search was not reached"; }
    if (!i.part) return;
    try { i.drawing = await parts.drawing(i.c, i.part); i.body = i.drawing?.body; } catch (e) { i.footprintError = e.message; }
  }));
  const all = [...info.values()].filter((i) => i.placed && i.c && !i.error);
  await Promise.all(all.map(async (i) => { i.need = check.BOARDS * all.filter((k) => k.c === i.c).length; if (!(i.part?.stock >= i.need)) i.instead = await parts.instead(i.c, i.need); }));
  return info;
}

function describeBoard(json, net, info, modules) {
  const b = json.find((e) => e.type === "pcb_board");
  if (!b) return null;
  const edge = boardOutline(b), e = around(edge), ox = (e.x0 + e.x1) / 2, oy = (e.y0 + e.y1) / 2;
  const components = net.comps.filter((c) => c.pcb).map((c) => {
    const i = info.get(c), rot = c.pcb.rotation, pads = check.localPads(json, c), rect = (q) => ({ x0: q.x - q.w / 2, x1: q.x + q.w / 2, y0: q.y - q.h / 2, y1: q.y + q.h / 2 });
    const boxes = pads.length ? pads.map(rect) : [rect({ x: 0, y: 0, w: c.pcb.width, h: c.pcb.height })], o = i?.overlay;
    if (i?.body) { // the body, as it lies on the pads
      const t = o ? turn(i.body.at || { x: 0, y: 0 }, o.turn) : { x: 0, y: 0 }, flat = (o?.turn || 0) % 180 === 0;
      boxes.push(rect({ x: t.x + (o?.shift.x || 0), y: t.y + (o?.shift.y || 0), w: flat ? i.body.w : i.body.h, h: flat ? i.body.h : i.body.w }));
    }
    const all = join(boxes), mid = turn({ x: (all.x0 + all.x1) / 2, y: (all.y0 + all.y1) / 2 }, rot), legs = json.some((e) => e.type === "pcb_plated_hole" && e.pcb_component_id === c.pcb.pcb_component_id);
    // Where the plug goes in. When the drawing does not say it: a connector whose body lies to one side of its pins opens on that side.
    const reach = pads.length && join(pads.map(rect)), off = reach && turn({ x: (all.x0 + all.x1 - reach.x0 - reach.x1) / 2, y: (all.y0 + all.y1 - reach.y0 - reach.y1) / 2 }, rot);
    const faces = i && opensTo(i) ? mouthOf(json, c, i)?.dir : off && /^(J|X|CN|USB|P)\d*$/i.test(c.ref) && Math.hypot(off.x, off.y) > 1.2 ? (Math.abs(off.x) > Math.abs(off.y) ? [Math.sign(off.x), 0] : [0, Math.sign(off.y)]) : null;
    return { ref: c.ref, x: r3(c.pcb.center.x + mid.x - ox), y: r3(c.pcb.center.y + mid.y - oy), rotation: mod360(rot), side: c.pcb.layer, w: r3(all.x1 - all.x0), h: r3(all.y1 - all.y0), tall: r3(i?.body?.tall ?? USUAL_HEIGHT[c.ftype] ?? 2), tallFrom: i?.body && !i.body.guess ? (i.drawing.own ? "datasheet" : "model") : "guess", ...(faces ? { faces } : {}), ...(legs ? { under: r3(Math.max(1.5, (i?.body?.below ?? 0) - b.thickness)) } : {}) };
  });
  for (const m of modules) if (m.place) components.push({ ref: m.ref, x: r3(m.place.x - ox), y: r3(m.place.y - oy), rotation: m.place.rotation, side: "top", w: m.w, h: m.h, tall: m.tall || 10, tallFrom: m.known ? "known" : m.tall ? "code" : "guess", pluggedInto: m.plugsInto, ...(m.topMark ? { plugEnd: `${m.topMark} plug at the +y end before the turn`, sticksOut: m.plugOut } : {}) });
  return {
    width: r3(e.x1 - e.x0), height: r3(e.y1 - e.y0), thickness: b.thickness, outline: edge.map((p) => [r3(p.x - ox), r3(p.y - oy)]),
    holes: json.filter((h) => h.type === "pcb_hole" && !h.pcb_component_id).map((h) => ({ x: r3(h.x - ox), y: r3(h.y - oy), d: h.hole_diameter ?? Math.max(h.hole_width, h.hole_height) })),
    components,
  };
}

function writeReport({ checks, parts, board, net, assembly, wired }) {
  const names = Object.keys(checks), bad = names.filter((k) => checks[k].ok === false), open = names.filter((k) => checks[k].ok === null), good = names.filter((k) => checks[k].ok);
  const out = [bad.length ? `CIRCUIT: ${bad.length} OF ${names.length} CHECKS FAILED. Repair the code and run it again.` : open.length ? `CIRCUIT: NOTHING FAILED, BUT ${open.length} OF ${names.length} CHECKS COULD NOT BE MADE. This is not a pass.` : `CIRCUIT: ALL ${names.length} CHECKS PASSED (in simulation; no board was built)`];
  if (board) out.push(`board ${board.width} x ${board.height} x ${board.thickness} mm, ${parts.filter((p) => p.placed).length} parts placed by the factory, ${parts.filter((p) => !p.placed).length} by hand, ${net.nets.length} nets${wired ? "" : ", no wires yet"}`);
  if (bad.length) out.push("", "FAILED", ...bad.map((k) => `${k}:\n${checks[k].why}`), "", "gerbers.zip, bom.csv and cpl.csv are only written for a board without faults");
  if (open.length) out.push("", "NOT CHECKED (the code may be fine. Where the text asks for a number from a datasheet, add it only when you have read it there)", ...open.map((k) => `${k}: ${checks[k].why}`));
  if (good.length) out.push("", "PASSED", ...good.map((k) => `${k}: ${checks[k].why}`));
  if (!bad.length && wired && assembly?.length) {
    const sided = assembly.filter((p) => !p.plain), unsure = sided.filter((p) => p.turnFrom === "unknown"), turned = assembly.filter((p) => p.added);
    out.push("", "FOR THE PERSON WHO ORDERS");
    out.push(`parts placed by the factory: ${priceOf(parts)} before the board itself, assembly and shipping`);
    const hand = parts.filter((p) => !p.placed);
    if (hand.length) out.push(`buy and fit by hand: ${hand.map((p) => `${p.ref} ${p.what}${p.plugsInto ? ` (plugs into ${p.plugsInto.join(" and ")})` : ""}`).join("; ")}`);
    if (turned.length) out.push(`cpl.csv turns ${turned.map((p) => `${p.ref} by ${p.added}°`).join(", ")} because the factory counts the turn of ${turned.length > 1 ? "these parts" : "this part"} from another position`);
    if (sided.length) out.push(`compare these in the factory's placement preview before paying: ${sided.map((p) => `${p.ref}${p.pin1 ? ` pin 1${p.pin1Name ? ` (${p.pin1Name})` : ""} at the ${p.pin1}` : ""}`).join("; ")}`);
    for (const p of sided.filter((p) => p.unsettled)) out.push(`DO NOT PAY BEFORE SOMEBODY HAS LOOKED AT ${p.ref} THERE: how the factory turns this part is not settled. In degrees: ${p.unsettled}. In the preview pin 1 has to lie at the ${p.pin1} of ${p.ref}, by the mark on the board`);
    if (unsure.length) out.push(`the turn of ${unsure.map((p) => p.ref).join(", ")} in cpl.csv is a guess: no drawing of the part could be laid over our pads`);
  }
  return out.join("\n") + "\n";
}

/** Reads the code without running it, for errors with a line number. */
const syntaxErrors = (code) => faultsInCircuit(code).slice(0, 5).map((e) => `- ${e.line ? `line ${e.line}, column ${e.column}: ` : ""}${e.text}${e.line ? `\n    ${e.near}` : ""}`).join("\n");

/**
 * Every check on a board that a page drew. wires: is the copper on it? Without it, the checks that need none are made, and "routed" stays open.
 * → { checks, json, net, info, modules, wires, needs, whole }. whole: every part has its drawing.
 */
async function judge(page, { parts, wires }) {
  const json = page.circuitJson, board = json.find((e) => e.type === "pcb_board"), checks = {}, needs = new Map(); // needs: how wide the copper has to be for the current
  if (board.outline?.length) board.outline = simplify(board.outline, 0.01);
  const net = readNetlist(json), [found, info] = await Promise.all([check.runLibraryRules(json, { wires }), lookUp(json, net, parts)]);
  const modules = placeModules(Array.isArray(page.plugIn) ? page.plugIn : [], net, json), said = check.readRatings(page.ratings);
  checks.evaluator = check.checkEvaluator(json);
  checks.routed = wires ? check.checkRouted(json, net, found) : { ok: null, why: "not checked yet: the wires come after the faults above. Repair those first" };
  checks.design_rules = check.checkDesignRules(json, net, found, { wires });
  checks.pins_connected = check.checkPins(net, json);
  checks.nets = check.checkNets(net);
  checks.supply_ground = check.checkSupply(net);
  checks.parts = check.checkParts(net, info);
  checks.footprints = check.checkFootprints(json, net, info);
  checks.pin_names = check.checkPinNames(net, info);
  const { loads, ...leds } = check.checkLeds(net, info, modules, said.ratings);
  checks.leds = leds;
  checks.voltages = said.wrong ? { ok: false, why: said.wrong } : check.checkVoltages(net, info, modules, said.ratings);
  checks.current = check.checkCurrent(net, info, modules, loads, said.ratings);
  checks.high_current = checkHighCurrent(json, net, info, modules, said.ratings, { wires, needs });
  checks.plug_ins = check.checkPlugIns(json, net, info, modules, page.plugIn);
  checks.module_pins = check.checkModulePins(net, modules);
  const ink = checkLettering(json, net);
  if (ink.length) checks.design_rules = { ok: false, why: [checks.design_rules.ok ? "" : checks.design_rules.why, ...ink.map((t) => `- ${t}`)].filter(Boolean).join("\n") };
  const undrawn = json.filter((e) => e.type === "external_footprint_load_error" && parts.unreached.has(String(e.footprinter_string).replace(/^jlcpcb:/, "")));
  if (undrawn.length) { // no connection is not a fault in the code, and not a pass either
    const refs = undrawn.map((e) => net.comps.find((c) => c.id === e.source_component_id)?.ref || "a part").join(", ");
    const rest = check.checkEvaluator(json.filter((e) => !undrawn.includes(e))), why = `not checked: no drawing for ${refs}, so the board is not complete${parts.asks ? ". The supplier's drawings were not reached" : `: ${NOT_HERE}. ${TAKE_ANOTHER}`}`;
    if (rest.ok) checks.evaluator = { ok: null, why };
    for (const k of ["routed", "design_rules", "high_current", "footprints", "pin_names"]) checks[k] = { ok: null, why };
  }
  return { checks, json, net, info, modules, wires, needs, whole: !undrawn.length };
}

/** The drawing of the circuit, and whether a person can read it. */
async function schematicOf({ json, net }, page) {
  try {
    const d = await drawSchematic(json, page), turned = check.checkSymbols(json, net);
    return { svg: d.svg, check: turned.length ? { ok: false, why: [...turned.map((t) => `- ${t}`), ...(d.check.ok ? [] : [d.check.why])].join("\n") } : d.check };
  } catch (e) { return { svg: null, check: { ok: false, why: `- schematic.svg could not be written: ${e.message}` } }; }
}

const fails = (checks) => Object.values(checks).filter((c) => c.ok === false).length;
const why = (...lines) => lines.filter(Boolean).map((l) => (l.startsWith("- ") ? l : `- ${l}`)).join("\n");

/** Run circuit code in a locked place and say what holds. timeoutMs: for the code without wires. routeMs: for all routers together. router: only this one, for tests. */
export async function buildCircuit(code, { host, online = true, timeoutMs = 60000, routeMs = ROUTE_MS, router }) {
  const parts = await createParts({ host, online });
  const checks = Object.fromEntries(CHECKS.map((k) => [k, { ok: null, why: "not checked: the code did not get this far" }]));
  const result = { ok: false, status: "failed", checks, counts: {}, report: "", circuitJson: null, nets: [], parts: [], board: null, assembly: [], borrowed: [], wired: false, router: null, routers: [], files: {} };
  const files = { "circuit.tsx": code };
  const wrong = syntaxErrors(code);
  if (wrong) {
    checks.compiles = { ok: false, why: wrong };
    result.report = writeReport({ checks, parts: [], board: null, net: { nets: [] }, assembly: [], modules: [] });
    return Object.assign(result, { files });
  }
  const table = await host.page("draw"); // where the schematic is measured
  let net = { nets: [], comps: [], pins: [] }, modules = [], info = new Map();
  try {
    const page = await runCircuit(host, code, { parts, timeoutMs, wires: false });
    Object.assign(result, { timesMs: page.times, refused: page.refused, logs: page.logs });
    const json = page.stage === "done" ? page.circuitJson : null, board = json?.find((e) => e.type === "pcb_board");
    if (!json) {
      const said = page.stage === "timeout" ? `the code did not come to its end within ${Math.round(timeoutMs / 1000)} s, and that was before any wires. Look for a loop that does not end, or for one that makes far more parts than are meant` : String(page.error).split("\n").slice(0, 12).join("\n").slice(0, 1500);
      checks.compiles = { ok: false, why: `- ${page.stage === "compile" ? "the code does not run" : page.stage === "render" ? "the circuit could not be drawn" : "stopped"}: ${said}` };
    } else {
      checks.compiles = json.length > 40000 ? { ok: false, why: "- the design is too large for this engine" } : board ? { ok: true, why: "the code runs" } : { ok: false, why: "- the design has no <board>. Put every part inside <board width height>...</board>" };
      checks.evaluator = check.checkEvaluator(json);
      result.circuitJson = json;
    }
    if (board) {
      let seen = await judge(page, { parts, wires: false }), drawn = await schematicOf(seen, table);
      if (checks.compiles.ok && seen.whole && !fails(seen.checks) && drawn.check.ok !== false) {
        const wires = await layWires(host, code, { parts, totalMs: routeMs, only: router, start: { page, ...seen }, judge: async (p) => {
          if (!p.circuitJson.some((e) => e.type === "pcb_board")) return { clean: false, enough: false, faults: Infinity };
          const own = await judge(p, { parts, wires: true }), { routed, design_rules, high_current } = own.checks, n = fails(own.checks);
          return { seen: own, clean: !n, enough: routed.ok && design_rules.ok, narrow: high_current.ok === false, faults: n + 10 * (routed.count || 0) + (design_rules.ok ? 0 : 5) };
        } });
        result.routers = wires.tried; result.router = wires.router;
        if (wires.seen) {
          seen = wires.seen; drawn = await schematicOf(seen, table); result.circuitJson = seen.json;
          Object.assign(result, { timesMs: wires.page.times, logs: wires.page.logs });
        }
        const { routed, design_rules } = seen.checks, help = () => routingHelp(seen.json, seen.net, seen.modules, wires.tried, wires.found, wires.shut);
        if (!wires.seen) seen.checks.routed = { ok: false, why: why(`${wires.shut ? "not all wires fit on this board" : "no router laid all wires in time"}, so the picture shows the board without wires`, ...help()) };
        else if (!routed.ok) seen.checks.routed = { ok: false, why: why(...help(), routed.why) };
        else if (!design_rules.ok) seen.checks.design_rules = { ok: false, why: why(design_rules.why, ...help()) };
      }
      const j = seen.json;
      ({ net, info, modules } = seen); result.wired = seen.wires;
      Object.assign(checks, seen.checks, { schematic: drawn.check });
      tidySilkscreen(j, net, modules);
      result.counts = check.countParts(net);
      result.nets = net.nets.map((n) => ({ name: n.name, pins: n.pins.map((p) => p.at) }));
      result.parts = [
        ...net.comps.map((c) => { const i = info.get(c), [what, value] = describe(c, i.part); return { ref: c.ref, what, value, lcsc: i.part ? i.c : null, mfr: i.part?.mfr || c.source.manufacturer_part_number || null, package: i.part?.package || c.footprint || null, stock: i.part?.stock ?? null, unitPrice: i.part?.price ?? null, placed: i.placed, description: i.part?.description || "" }; }),
        ...modules.map((m) => ({ ref: m.ref, what: m.what, value: m.value || "", lcsc: null, mfr: m.mfr || null, package: null, stock: null, unitPrice: m.unitPrice ?? null, placed: false, description: m.description || "", plugsInto: m.plugsInto || [], ...(m.buy ? { buy: m.buy } : {}) })),
      ];
      result.board = describeBoard(j, net, info, modules);
      result.assembly = placements(j, net, info);
      result.borrowed = [...new Set([...info.values()].filter((i) => i.drawing?.supplier).map((i) => i.c))].sort();
      const make = async (name, f) => { try { files[name] = await f(); } catch (e) { checks.design_rules = { ok: false, why: `${checks.design_rules.ok === false ? checks.design_rules.why + "\n" : ""}- ${name} could not be written: ${e.message}` }; } };
      const note = result.wired ? null : result.routers.length ? "Without wires: no router finished" : "Without wires: they come after the faults";
      if (drawn.svg) files["schematic.svg"] = drawn.svg;
      await make("board.svg", () => boardSvg(j, { note }));
      await make("board-back.svg", () => boardSvg(j, { side: "bottom", note }));
      await make("board.glb", async () => (await boardGlb(j, { net, info, host })).glb);
      await make("netlist.txt", () => netlistText(net, result.parts));
      if (result.wired && !fails(checks)) { // a board without wires or with a known fault gets no files that a factory would take
        await make("gerbers.zip", () => gerbersZip(j));
        await make("bom.csv", () => bomCsv(result.parts));
        await make("cpl.csv", () => cplCsv(result.assembly));
      }
    }
  } finally { await table.close(); }
  const states = Object.values(checks).map((c) => c.ok);
  result.status = states.includes(false) ? "failed" : states.includes(null) ? "not fully checked" : "passed";
  result.ok = result.status === "passed";
  result.report = writeReport({ checks, parts: result.parts, board: result.board, net, assembly: result.assembly, modules, wired: result.wired });
  return Object.assign(result, { files });
}
