// The schematic as a picture for people: drawn by circuit-to-svg, cropped, and measured in a page for text that cannot be read.
import { convertCircuitJsonToSchematicSvg } from "../vendor/libs.mjs";

const SIZE = 3000;
/** page: where things are drawn (engine/page/draw.entry.mjs). → { svg, check: { ok, why } } */
export async function drawSchematic(json, page) {
  const m = await page.call("measure", convertCircuitJsonToSchematicSvg(json, { width: SIZE, height: SIZE, includeVersion: false }));
  const say = (p) => `near schX=${p.x.toFixed(1)}, schY=${p.y.toFixed(1)}`;
  const faults = [
    ...m.bodies.map((b) => `${b.a} and ${b.b} are drawn on top of each other in the schematic. Move one of them with schX and schY`),
    ...m.texts.map((t) => `"${t.a}" and "${t.b}" cover each other in the schematic, ${say(t)}`),
    ...m.onBody.map((t) => `"${t.a}" is written over ${t.b} in the schematic, ${say(t)}`),
    ...m.wires.map((t) => `a wire runs through "${t.a}" in the schematic, ${say(t)}`),
  ];
  const text = faults.slice(0, 8).map((f) => `- ${f}`).join("\n") + (faults.length > 8 ? `\n- and ${faults.length - 8} more` : "");
  return { svg: m.svg, check: faults.length ? { ok: false, why: `${text}\n- leave at least 2 units between neighbours, 3 around parts with many pins, and use net labels (net.NAME) for wires that would cross the drawing` } : { ok: true, why: "no text or part covers another" } };
}

