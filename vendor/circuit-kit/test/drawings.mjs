/**
 * test/drawings.txt holds every pad, hole, pin and turn of our own drawings, so that none of them changes without somebody noticing. test/smoke.mjs compares.
 *   node test/drawings.mjs            what is different now
 *   node test/drawings.mjs --write    takes the drawings as they are now. Only after a look at the maker's datasheet and at the picture of a board with the part
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), file = path.join(root, "test/drawings.txt");
const spot = (v) => `(${v.join(" ")})`;
const pad = ([n, x, y, w, h, hole], name) => `  ${String(n).padStart(2)} ${String(name ?? "").padEnd(7)} at ${spot([x, y])} size ${w} x ${h}${hole ? ` hole ${hole}` : ""}`;
const more = (d) => ["joined", "opens", "amps", "body", "tall", "below", "ring", "round", "dot", "plus", "bar"].filter((k) => d[k] !== undefined).map((k) => `  ${k} ${JSON.stringify(d[k])}`);

/**
 * parts, sizes: of drawings/parts.mjs. pack: web/drawings.json. → the text of test/drawings.txt.
 * Each part twice: as it was drawn from the sheet, and as it goes out, turned to where the factory counts from.
 */
export function record({ parts, sizes }, pack) {
  const out = ["Every pad, hole, pin and turn of our own drawings, in mm. Made by test/drawings.mjs, which says how to change it."];
  for (const d of [...parts].sort((a, b) => a.part.localeCompare(b.part, "en", { numeric: true }))) {
    out.push("", `${d.part} ${d.name}`, ` from the sheet, to be turned by ${d.zero}${d.tape ? `, by the tape ${d.tape[0]}` : ""}${d.open ? ", not settled" : ""}`, ...(d.pads ? d.pads.map((p) => pad(p, d.pins[p[0]])) : [`  pattern ${d.drawFrom}`]), ...(d.pattern ? [`  the board gets ${d.pattern}`] : []), ...more(d));
    const g = pack.parts[d.part]; out.push(...(g ? [" as the factory has it at 0", ...g.pads.map((p) => pad(p, g.pins[p[0]])), ...more(g)] : [" not in web/drawings.json"]));
  }
  for (const c of Object.keys(pack.parts)) if (!parts.some((d) => d.part === c)) out.push("", `${c} IS NOT IN drawings/parts.mjs`);
  for (const k of pack.sizes) for (const [size, d] of Object.entries(k.sizes)) out.push("", `${k.kind} ${size}, by ${JSON.stringify(sizes[k.kind]?.[size])}`, ...d.pads.map((p) => pad(p)), ...more(d));
  return out.join("\n") + "\n";
}
/** What stands in only one of the two texts, with the part it belongs to. */
export function differences(before, now) {
  const lines = (text) => { let part = "", side = ""; return text.split("\n").filter(Boolean).map((l) => { if (!l.startsWith(" ")) { part = l; side = ""; return l; } if (!l.startsWith("  ")) side = l.trim(); return `${part}, ${side}: ${l.trim()}`; }); };
  const a = lines(before), b = lines(now), inA = new Set(a), inB = new Set(b);
  return [...a.filter((l) => !inB.has(l)).map((l) => `- ${l}`), ...b.filter((l) => !inA.has(l)).map((l) => `+ ${l}`)];
}
/** A board with a part that is drawn and left out, for the tests of both editions: the capacitor C72484. */
export const unsettled = `export const ratings = { V5: { mA: 50 } }
export default () => (<board width="40mm" height="30mm" minTraceWidth="0.2mm" nominalTraceWidth="0.25mm" minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm">
  <net name="V5" isPowerNet /><net name="GND" isGroundNet />
  <chip name="J1" footprint="jlcpcb:C8465" supplierPartNumbers={{ jlcpcb: ["C8465"] }} pinLabels={{ pin1: "V5", pin2: "GND" }} pcbX={-14} pcbY={0} pcbRotation={90} schX={-5} connections={{ V5: "net.V5", GND: "net.GND" }} />
  <capacitor name="C1" capacitance="10uF" polarized footprint="jlcpcb:C72484" supplierPartNumbers={{ jlcpcb: ["C72484"] }} pcbX={8} pcbY={0} schX={2} schRotation={-90} connections={{ pin1: "net.V5", pin2: "net.GND" }} />
</board>)`;
export const recorded = () => fs.readFileSync(file, "utf8");
export const ours = async () => ({ source: await import("../drawings/parts.mjs"), pack: JSON.parse(fs.readFileSync(path.join(root, "web/drawings.json"), "utf8")) });

/**
 * Does this text hold a drawing of the supplier's library? → what gives it away, or null. Its records are lists of shapes such as "PAD" with its numbers
 * between tildes, under names that nobody else uses, with 32 letters as the number of each drawing.
 */
export function supplierDrawing(text) {
  const shape = /\b(?:PAD|TRACK|HOLE|VIA|ARC|CIRCLE|RECT|TEXT|SOLIDREGION|COPPERAREA|SVGNODE|PROTRACTOR|DIMENSION|PL|PG|PT|P|E|T|A)(?:~[\w.,# -]{0,400}){3}~/.exec(text);
  if (shape) return `a shape: ${shape[0].slice(0, 60)}`;
  const key = /["'](?:packageDetail|szlcsc|puuid|c_para|uuid_3d|editorVersion|dataStr)["']\s*:/.exec(text);
  if (key) return `a field of its records: ${key[0]}`;
  const name = /["'](?:uuid|puuid)["']\s*:\s*["'][0-9a-f]{32}["']/.exec(text);
  return name ? `the number of a drawing: ${name[0]}` : null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { source, pack } = await ours(), now = record(source, pack), before = fs.existsSync(file) ? recorded() : "", other = differences(before, now);
  if (process.argv.includes("--write")) fs.writeFileSync(file, now);
  console.log(other.length ? other.join("\n") : "nothing is different");
}
