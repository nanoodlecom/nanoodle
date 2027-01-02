/**
 * Makes web/drawings.json from drawings/parts.mjs: every drawing turned to where the factory counts from, its middle at 0, 0. scripts/build.mjs calls this.
 *   node scripts/drawings.mjs [--from FOLDER]     only looks at the drawings, and lists them
 * It stops when a drawing cannot be right: pads that touch, a mark on a pad, a part of the table without a drawing, an open pattern that does not lie on
 * the pads that the maker recommends, or a turn that is not the one of the tape in the maker's sheet.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parts, sameJob, sizes } from "../drawings/parts.mjs";
import { footprintOf, ownDrawing, readPack } from "../engine/circuit-drawings.mjs";
import { around, box, grow, hit, join, mod360, r3, turn } from "../engine/circuit-geometry.mjs";
import { layOver } from "../engine/circuit-parts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** modules: the folder with the packages of scripts/package.json. → { text: what goes into web/drawings.json, list: a line for each part } */
export async function makePack(modules) {
  const { fp } = await import(pathToFileURL(path.join(modules, "@tscircuit/footprinter/dist/index.js")).href), faults = [], list = [];
  const pattern = (name) => fp.string(name).circuitJson().filter((e) => /^pcb_(smtpad|plated_hole)$/.test(e.type)).map((e) => [Number(e.port_hints.find((h) => /^\d+$/.test(h))), r3(e.x), r3(e.y), r3(e.width ?? e.rect_pad_width ?? e.outer_diameter), r3(e.height ?? e.rect_pad_height ?? e.outer_diameter), ...(e.hole_diameter ? [e.hole_diameter] : [])]);
  const named = (pads) => pads.map(([n, x, y, w, h]) => ({ n: String(n), x, y, w, h }));

  /** One drawing, turned by its zero and moved to the middle of its pads. */
  const lay = (d, pads) => {
    const all = join(pads.map(([, x, y, w, h]) => box(x, y, w, h))), mid = { x: (all.x0 + all.x1) / 2, y: (all.y0 + all.y1) / 2 }, zero = d.zero || 0, side = zero % 180 !== 0;
    const point = ([x, y]) => { const p = turn({ x: x - mid.x, y: y - mid.y }, zero); return [r3(p.x), r3(p.y)]; }, size = (w, h) => (side ? [h, w] : [w, h]);
    const area = ([x0, y0, x1, y1]) => { const b = around([point([x0, y0]), point([x1, y1])].map(([x, y]) => ({ x, y }))); return [b.x0, b.y0, b.x1, b.y1]; };
    return {
      name: d.name, pads: pads.map(([n, x, y, w, h, ...hole]) => [n, ...point([x, y]), ...size(w, h), ...hole]), ...(d.pins && { pins: d.pins }), ...(d.joined && { joined: d.joined }),
      ...(d.opens && { opens: d.opens === "up" ? "up" : ((p) => [Math.round(p.x) + 0, Math.round(p.y) + 0])(turn({ x: d.opens[0], y: d.opens[1] }, zero)) }), ...(d.amps && { amps: d.amps }),
      body: area(d.body), tall: d.tall, below: d.below || 0, ...(d.round && { round: true }), ...(d.ring && { ring: d.ring }), ...(d.dot && { dot: point(d.dot) }), ...(d.plus && { plus: point(d.plus) }), ...(d.bar && { bar: [...point(d.bar.slice(0, 2)), ...point(d.bar.slice(2))] }),
      ...(d.shape && { shape: d.shape.map(([paint, z0, z1, form, ...at]) => [paint, z0, z1, form, ...(form === "round" ? [...point(at), at[2]] : area(at))]) }),
    };
  };

  const pack = { parts: {}, sizes: [], unsettled: {} };
  for (const d of parts) {
    for (const k of ["part", "name", "maker", "what", "sheet", "read", "land", "pins", "body", "tall", "zero", "zeroFrom"]) if (d[k] === undefined) faults.push(`${d.part}: ${k} is not said`);
    if (d.land === "package" && !d.rule) faults.push(`${d.part}: no rule says how its pads follow from the package`);
    if (pack.parts[d.part]) faults.push(`${d.part} stands there twice`);
    if (d.tape && d.tape[0] !== d.zero && !d.open) faults.push(`${d.part}: zero is ${d.zero}, and the tape in the sheet gives ${d.tape[0]}. Find out which is right, or say in \`open\` that it is not settled`);
    if (d.open) { pack.unsettled[d.part] = d.open; list.push(`${d.part.padEnd(10)} ${d.name.padEnd(20)} LEFT OUT: ${d.open}`); continue; }
    const pads = d.drawFrom ? pattern(d.drawFrom) : d.pads, p = d.pattern && layOver(named(pattern(d.pattern)), named(pads));
    if (p && !(p.fits && p.turn === 0)) faults.push(`${d.part}: the pattern ${d.pattern} does not lie on the pads of the maker: ${p.err.toFixed(2)} mm beside them, turned by ${p.turn}`);
    pack.parts[d.part] = lay(d, pads);
    list.push(`${d.part.padEnd(10)} ${d.name.padEnd(20)} ${(d.drawFrom ? `pattern ${d.drawFrom}` : d.land === "recommended" ? "maker's pads" : "from the package").padEnd(17)} zero ${String(d.zero).padStart(3)}${d.tape ? ", as on the tape" : ", measured only"}  ${p ? `the board gets ${d.pattern}, at most ${p.err.toFixed(2)} mm beside them` : "the board gets this drawing"}`);
  }
  for (const [kind, k] of Object.entries(sizes)) {
    const out = {};
    for (const [size, [long, wide, tall, G, Y, X]] of Object.entries(k).filter(([name]) => /^\d{4}$/.test(name))) {
      const pads = G ? [1, 2].map((n) => [n, (n === 1 ? -1 : 1) * r3((G + Y) / 2), 0, Y, X]) : pattern(size), p = layOver(named(pattern(size)), named(pads));
      if (!p.fits || p.turn) faults.push(`${kind} ${size}: the pattern does not lie on the pads of the maker`);
      out[size] = lay({ name: size, body: [-long / 2, -wide / 2, long / 2, wide / 2], tall }, pads);
    }
    pack.sizes.push({ kind, words: k.words, sizes: out });
    list.push(`${kind.padEnd(10)} ${Object.keys(out).join(", ")}`);
  }

  // What the table of the contract offers, with what helps when a part of it runs out.
  const table = Object.fromEntries([...fs.readFileSync(path.join(root, "CONTRACT-circuit.md"), "utf8").matchAll(/^\|[^|\n]+\| (C\d+) \|/gm)].map(([, c]) => { const other = sameJob.find((g) => g.includes(c))?.filter((o) => o !== c), twin = parts.find((d) => d.part === c)?.twin; return [c, { ...(other && { other }), ...(twin && { twin }) }]; }));
  for (const [c, { other = [], twin }] of Object.entries(table)) {
    if (!pack.parts[c] && c !== "C15008") faults.push(`${c} stands in the table and has no drawing`);
    if (other.some((o) => !table[o]) || (twin && !pack.unsettled[twin[0]])) faults.push(`${c}: \`sameJob\` is for parts of the table, and \`twin\` for a part whose turn is not settled`);
  }
  const text = `{\n"about": "Our own drawings of parts, in mm, as they lie when the factory has turned them by 0. Made by scripts/drawings.mjs from drawings/parts.mjs, which says from which datasheet.",\n"parts": {\n${Object.entries(pack.parts).map(([c, d]) => `${JSON.stringify(c)}: ${JSON.stringify(d)}`).join(",\n")}\n},\n"sizes": [\n${pack.sizes.map((k) => JSON.stringify(k)).join(",\n")}\n],\n"unsettled": ${JSON.stringify(pack.unsettled, null, 1)},\n"table": ${JSON.stringify(table)}\n}\n`;
  const read = readPack(text);
  for (const c of read.parts.keys()) {
    const d = ownDrawing(read, c), json = footprintOf(d), areas = d.pads.map((p) => box(p.x, p.y, p.w, p.h));
    areas.forEach((a, i) => areas.slice(i + 1).forEach((b) => { if (hit(grow(a, 0.1), grow(b, 0.1))) faults.push(`${c}: pads are less than 0.2 mm apart`); }));
    for (const e of json.filter((e) => /silkscreen/.test(e.type))) {
      const inks = e.route ? [grow(around(e.route), e.stroke_width / 2)] : e.radius < 0.3 ? [box(e.center.x, e.center.y, 0.5, 0.5)] : [];
      for (const ink of inks) if (areas.some((a) => hit(grow(a, 0.14), ink))) faults.push(`${c}: a mark is printed on a pad or right beside it`);
    }
  }
  if (faults.length) throw Error(`drawings/parts.mjs:\n${[...new Set(faults)].join("\n")}`);
  return { text, list };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf("--from"), { list, text } = await makePack(path.join(at > 0 ? path.resolve(process.argv[at + 1]) : path.join(root, "scripts"), "node_modules"));
  console.log(`${list.join("\n")}\n${text.length} bytes`);
}
