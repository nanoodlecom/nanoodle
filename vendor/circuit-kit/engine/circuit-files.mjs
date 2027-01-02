// The files: what the factory needs, and what people look at.
import { convertCircuitJsonToGerberFiles, convertCircuitJsonToGltf, startPainter, strToU8, zipSync } from "../vendor/libs.mjs";
import { bodyText } from "./circuit-drawings.mjs";
import { padShape, isPad, join, mod360, r3, turn } from "./circuit-geometry.mjs";
import { poles } from "./circuit-netlist.mjs";
import { pasteLayer } from "./circuit-paste.mjs";
import { inkLines, penWidths, INK } from "./circuit-silk.mjs";

// A spreadsheet runs a cell that begins like a formula. Measures and voltages such as -5V stay as they are.
const cell = (v) => { let s = String(v ?? ""); if (/^(?:[=@\t\r]|[+-](?![\d.]+ ?[a-zA-Z]*$))/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (rows) => rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
/** What the placed parts of one board cost. A price that nobody knows is said, and not counted as nothing. */
export function priceOf(parts) {
  const prices = parts.filter((p) => p.placed).map((p) => p.unitPrice), known = prices.filter((v) => typeof v === "number"), unknown = prices.length - known.length;
  if (unknown && !known.length) return "price not known,";
  return `about $${known.reduce((sum, v) => sum + v, 0).toFixed(2)} a board${unknown ? ` without ${unknown} part${unknown > 1 ? "s" : ""} of unknown price,` : ""}`;
}
const natural = (a, b) => a.localeCompare(b, "en", { numeric: true });

/** One line per part number: Comment,Designator,Footprint,JLCPCB Part # */
export function bomCsv(parts) {
  const rows = new Map();
  for (const p of parts.filter((p) => p.placed)) { const k = p.lcsc || `none ${p.ref}`; if (!rows.has(k)) rows.set(k, { p, refs: [] }); rows.get(k).refs.push(p.ref); }
  return csv([["Comment", "Designator", "Footprint", "JLCPCB Part #"], ...[...rows.values()].map(({ p, refs }) => [[...new Set([p.value, p.mfr])].filter(Boolean).join(" ").replace(/Ω/g, "ohm").replace(/[µμ]/g, "u") || p.what, refs.sort(natural).join(","), p.package || "", p.lcsc || ""])]);
}

const SIDES = [["right", 0], ["upper right", 45], ["top", 90], ["upper left", 135], ["left", 180], ["lower left", 225], ["bottom", 270], ["lower right", 315]];
/** Where each placed part goes and how far it is turned.
 *  A turn is only sure when the drawing of the part, as the factory has it at 0, was laid over our pads. turnFrom: "pads" | "symmetric" | "unknown".
 *  unsettled: why even that is not to be trusted for this part. */
export function placements(json, net, info) {
  const out = [];
  for (const c of net.comps) {
    const i = info.get(c);
    if (!i?.placed || !c.pcb) continue;
    const pads = json.filter((e) => isPad(e) && e.pcb_component_id === c.pcb.pcb_component_id).map(padShape);
    if (!pads.length) continue;
    const b = join(pads.map((p) => p.box)), mid = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
    const two = poles(c, i.drawing), plain = /resistor|inductor/.test(c.ftype) || (c.ftype === "simple_capacitor" && !two);
    const one = c.pins.find((p) => p.n === 1), port = one && json.find((e) => e.type === "pcb_port" && e.source_port_id === one.id);
    const way = port && Math.hypot(port.x - mid.x, port.y - mid.y) > 0.05 ? mod360((Math.atan2(port.y - mid.y, port.x - mid.x) * 180) / Math.PI) : null;
    const where = way === null ? null : SIDES.reduce((a, s) => { const d = (x) => Math.min(Math.abs(x[1] - way), 360 - Math.abs(x[1] - way)); return d(s) < d(a) ? s : a; })[0];
    const sure = !!i.overlay?.fits && i.overlay.byNumber;
    out.push({ ref: c.ref, x: r3(mid.x), y: r3(mid.y), layer: c.pcb.layer, rotation: mod360(c.pcb.rotation + (sure ? i.overlay.turn : 0)), boardRotation: mod360(c.pcb.rotation), added: sure ? i.overlay.turn : 0, turnFrom: sure ? "pads" : plain ? "symmetric" : "unknown", pin1: where, pin1Name: two ? (two.plus === one ? "+" : "-") : one?.label || "", plain, ...(i.drawing?.unsettled && { unsettled: i.drawing.unsettled }) });
  }
  return out.sort((a, b) => natural(a.ref, b.ref));
}
export const cplCsv = (list) => csv([["Designator", "Mid X", "Mid Y", "Layer", "Rotation"], ...list.map((p) => [p.ref, `${p.x.toFixed(3)}mm`, `${p.y.toFixed(3)}mm`, p.layer === "bottom" ? "Bottom" : "Top", p.rotation])]);

export function gerbersZip(json) {
  const files = convertCircuitJsonToGerberFiles(inkLines(pasteLayer(json)));
  for (const [name, text] of Object.entries(files)) if (/silkscreen/i.test(name)) { const thin = penWidths(text).filter((w) => w < INK.line - 1e-6); if (thin.length) throw Error(`${name} draws lines of ${thin.join(", ")} mm, the factory prints ${INK.line} mm or more`); }
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, [strToU8(text), { mtime: new Date("2027-01-01T00:00:00Z") }]])), { level: 9 });
}

export function netlistText(net, parts) {
  const row = (p) => `${p.ref.padEnd(6)} ${[p.what, p.value, p.package, p.lcsc, p.mfr].filter(Boolean).join(", ")}${p.placed ? "" : "  (by hand)"}`;
  return `PARTS\n${parts.map(row).join("\n")}\n\nNETS\n${net.nets.map((n) => `${n.name.padEnd(12)} ${n.pins.map((p) => p.at).join("  ")}`).join("\n")}\n\nFREE PINS\n${net.pins.filter((p) => !p.net).map((p) => p.at).join("  ") || "none"}\n`;
}

let turnOf = Promise.resolve(); // the converter takes its fetch from globalThis, so one board at a time
/** The 3D board. Bodies come from our own drawings, from the patterns of tscircuit or, in the Node edition, from the supplier. What the code itself names is left out. */
export function boardGlb(json, options) {
  const mine = turnOf.then(() => makeGlb(json, options));
  turnOf = mine.catch(() => {});
  return mine;
}
async function makeGlb(json, { net, info, host }) {
  await startPainter(() => host.bytes("resvg.wasm"));
  const texts = new Map(), bodies = new Map(), thick = json.find((e) => e.type === "pcb_board")?.thickness ?? 1.6;
  for (const c of net.comps) { // a part with one of tscircuit's patterns gets the body of that pattern, and every other part the body of its drawing, laid on our pads as the drawing lies on them
    const i = info.get(c), body = i?.body, o = i?.overlay;
    if (!c.pcb || !o || c.pcb.layer === "bottom" || (c.footprint && !c.footprint.startsWith("jlcpcb:")) || (i.drawing.own && !body.text)) continue;
    const t = turn(body?.at || { x: 0, y: 0 }, o.turn), at = turn({ x: t.x + o.shift.x, y: t.y + o.shift.y }, c.pcb.rotation), url = `${BODY}${texts.size}.obj`;
    texts.set(url, body?.text || plainBody(body || { w: 2, h: 2, tall: 1 }, /led/i.test(`${i.part?.description} ${i.part?.package}`)));
    bodies.set(c.id, {
      type: "cad_component", cad_component_id: `body_${c.ref}`, pcb_component_id: c.pcb.pcb_component_id, source_component_id: c.id, model_obj_url: url,
      model_origin_position: { x: body?.middle?.x || 0, y: body?.middle?.y || 0, z: 0 }, model_origin_alignment: "center_of_component_on_board_surface", anchor_alignment: "center_of_component_on_board_surface",
      position: { x: c.pcb.center.x + at.x, y: c.pcb.center.y + at.y, z: thick / 2 }, rotation: { x: 0, y: 0, z: mod360(c.pcb.rotation + o.turn + (body?.turn || 0)) },
    });
  }
  const scene = [...inkLines(json).filter((e) => e.type !== "cad_component" || !bodies.has(e.source_component_id)).map((e) => (e.type === "cad_component" ? Object.fromEntries(Object.entries(e).filter(([k]) => !/^model_.*url$|^size$/.test(k))) : e)), ...bodies.values()];
  const real = globalThis.fetch;
  globalThis.fetch = async (input) => { // the converter may load what was prepared above and nothing else
    const body = texts.get(typeof input === "string" ? input : input.url || String(input));
    if (!body) throw Error("model not available");
    return new Response(body, { headers: { "content-type": "text/plain" } });
  };
  try { return { glb: new Uint8Array(await convertCircuitJsonToGltf(scene, { format: "glb" })) }; } finally { globalThis.fetch = real; }
}
const BODY = "https://circuit.invalid/body/";

/** A plain body where nobody has a 3D model: a dark block, or a white one with a round window for a LED. */
const plainBody = ({ w, h, tall }, led) => bodyText([[led ? "white" : "black", 0.05, tall, "box", -w / 2, -h / 2, w / 2, h / 2], ...(led ? [["light", tall, tall + 0.02, "round", 0, 0, 0.8 * Math.min(w, h)]] : [])]);
