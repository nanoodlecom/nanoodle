// The jobs of the kit, for both editions. README.md describes them. What an edition brings is its host: engine/host.mjs.
import { zipSync } from "../vendor/libs.mjs";
import { assemble } from "./assemble.mjs";
import { bytesOf, fromBase64, toBase64 } from "./bytes.mjs";
import { buildCase, checkBoard, describeBoard } from "./case.mjs";
import { renderViews } from "./case-views.mjs";
import { buildCircuit } from "./circuit.mjs";
import { priceOf } from "./circuit-files.mjs";
import { findParts } from "./circuit-search.mjs";
import { drawSvg } from "./pictures.mjs";

export const API = 1; // goes up when a job or an answer changes so that an older caller would misread it
const MIME = { png: "image/png", glb: "model/gltf-binary", zip: "application/zip" };
const dataUrl = (bytes, kind) => `data:${MIME[kind]};base64,${toBase64(bytes)}`;

/** The circuit as one text: what the Case step and a later Circuit step need to know of it. */
const CIRCUIT = "nanoodle-circuit/1";
const packCircuit = (r, code) => JSON.stringify({ format: CIRCUIT, status: r.status, failed: namesOf(r.checks, false), notChecked: namesOf(r.checks, null), code, board: r.board, parts: r.parts, nets: r.nets });
const invalid = (message) => Object.assign(Error(message), { code: "invalid-input" });
/** Somebody may have edited the text. What it does not say is open, never a pass. */
function unpackCircuit(text) {
  let c = null;
  try { c = JSON.parse(text); } catch { /* said below */ }
  if (c?.format !== CIRCUIT || !c.board) throw invalid("this is not the circuit of a Circuit step with a board");
  const words = (list) => (Array.isArray(list) ? list.filter((v) => typeof v === "string") : []), failed = words(c.failed), notChecked = words(c.notChecked);
  const parts = (Array.isArray(c.parts) ? c.parts : []).filter((p) => p && typeof p === "object").map((p) => ({ ...p, plugsInto: words(p.plugsInto) }));
  return { ...c, failed, notChecked, parts, status: failed.length || c.status === "failed" ? "failed" : notChecked.length || c.status !== "passed" ? "not fully checked" : "passed" };
}

const namesOf = (checks, ok) => Object.entries(checks).filter(([, c]) => c.ok === ok).map(([name]) => name);
/** What a picture says about itself, so that a board with a fault is never taken for a finished one. */
function bannerOf(checks, wired = true) {
  const all = Object.keys(checks).length, bad = namesOf(checks, false), open = namesOf(checks, null);
  if (bad.length) return { bad: true, text: `NOT FINISHED${wired ? "" : ", AND WITHOUT WIRES"}. ${bad.length} of ${all} checks failed: ${bad.join(", ").replaceAll("_", " ")}` };
  return open.length ? { bad: false, text: `NOT FULLY CHECKED. ${open.length} of ${all} checks could not be made: ${open.join(", ").replaceAll("_", " ")}` } : null;
}
const answerOf = ({ checks, report }, outputs) => ({
  ok: Object.values(checks).every((c) => c.ok === true), checks: Object.fromEntries(Object.entries(checks).map(([name, { ok, why }]) => [name, { ok, why }])), report, outputs,
});
const zip = (files) => dataUrl(zipSync(Object.fromEntries(Object.entries(files).map(([name, body]) => [name, [bytesOf(body), { mtime: new Date("2027-01-01T00:00:00Z") }]])), { level: 9 }), "zip");

function partsText(parts) {
  const money = (v) => (v == null ? "" : `$${v < 0.1 ? v.toFixed(4) : v.toFixed(2)}`), rows = new Map();
  for (const p of parts) {
    const key = p.placed && p.lcsc ? p.lcsc : p.ref;
    if (rows.has(key)) rows.get(key).refs.push(p.ref); else rows.set(key, { p, refs: [p.ref] });
  }
  const line = ({ p, refs }) => [`${refs.length} x ${[p.what, p.value].filter(Boolean).join(", ")}`, refs.join(" "), p.package, p.lcsc && `JLCPCB part ${p.lcsc}`, p.mfr, p.stock != null && `${p.stock} in stock`, p.unitPrice != null && `${money(p.unitPrice)} each`, p.buy].filter(Boolean).join(" | ");
  const all = [...rows.values()], placed = all.filter(({ p }) => p.placed), hand = all.filter(({ p }) => !p.placed);
  return [`PLACED BY THE FACTORY, ${priceOf(parts)} before the board itself, assembly and shipping`, ...placed.map(line), ...(hand.length ? ["", "BOUGHT AND FITTED BY HAND", ...hand.map(line)] : [])].join("\n") + "\n";
}

const notes = (checks) => {
  const open = Object.entries(checks).filter(([, c]) => c.ok === null);
  return open.length ? `\nNOT A PASS. These checks could not be made, so somebody has to make them before money is spent:\n${open.map(([name, c]) => `- ${name}: ${c.why}`).join("\n")}\n` : "";
};
const orderText = (checks, parts, credit) => `The files to have this board made, checked in simulation only. Nobody has built it.
${notes(checks)}
HOW TO ORDER IT
The part numbers are those of JLCPCB, https://jlcpcb.com. It makes the board and places the parts on it. Nothing has been ordered.
1. Start a quote there and upload gerbers.zip as it is, without unpacking it.
2. Turn on PCB Assembly, for the top side. All parts are on that side.
3. When it asks for the parts, upload bom.csv and cpl.csv. A part that it does not find, or that is out of stock, is not placed.
4. In its preview of the placed parts, compare those that report.txt names. Check that each one is turned the right way.
5. Read the price of everything before you pay.
${parts.some((p) => !p.placed) ? `\nWhat is plugged in or soldered by hand does not come with the board. It stands at the end of parts.txt, and you buy it yourself: ${[...new Set(parts.filter((p) => !p.placed).map((p) => p.what))].join(", ")}.\n` : ""}
THE FILES
gerbers.zip    the board
bom.csv        the parts that the factory places, with its own part numbers
cpl.csv        where each of them goes and how far it is turned
parts.txt      every part with its price, and what is bought and fitted by hand
netlist.txt    what is connected to what, for the program and for tests with a meter
report.txt     what was checked, and what to compare in the factory's preview before paying
schematic.png, board.png
circuit.tsx    the code of the board. A Circuit step can change it
${credit ? `\n${credit}\n` : ""}`;
const inMm = (size) => `${size.map((v) => v.toFixed(1)).join(" x ")} mm`;
/** What a person buys for the case. The factory of the board sends none of it. */
const toBuy = ({ parts, screws }) => [...parts.filter((p) => !p.stl).map((p) => `${p.name}, ${inMm(p.size)}${p.opacity < 1 ? ", clear, so that light goes through it" : ""}`), ...(screws ? [`${screws.count} self-tapping screws of ${screws.d} mm, at most ${screws.longest} mm long, for the board`] : [])];
const printText = (r) => `The parts to print, each lying as it goes on the print bed, in millimetres. Checked as geometry only, nothing was printed.

${r.parts.filter((p) => p.stl).map((p) => `${p.stl}   ${inMm(p.printSize)}, ${p.volumeCm3} cm3${p.print.supports ? ", with supports" : ""}${p.opacity < 1 ? ". LIGHT HAS TO SHINE THROUGH IT: print it in white or clear plastic, and try a thin piece in front of a lamp first" : ""}`).join("\n")}
${toBuy(r).length ? `\nTO BUY, not in the files\n${toBuy(r).map((what) => "- " + what).join("\n")}\n` : ""}
report.txt     what was checked, and how it goes together
case.js        the code of the parts
`;

const JOBS = {
  /** Is everything here, and can this place run the code of a model? download: bytes that have to be loaded before the first run. */
  hello: ({ step }, host) => host.ready(step),

  /** What a model has to know to write the code. For a case, with the board it goes around. */
  async contract({ step, circuit }, host) {
    if (step === "circuit") return { text: (await host.text("CONTRACT-circuit.md")) + (host.supplier ? "" : `
## Parts in this edition

The board is checked in a browser, and only with the drawings that this kit has of its own: of the parts in the table, and of every plain resistor and ceramic capacitor in 0402, 0603, 0805 and 1206. With any other part number the checks stay open, and one with footprint="jlcpcb:..." gets no pads, so there are no files for the factory. So take a part of the table, or a ready module in a socket, and say what was exchanged. The parts search says of each part whether it has a footprint here.
`) };
    const { board, parts } = unpackCircuit(circuit);
    try { await checkBoard(board, parts, host); } catch { throw invalid("the board in this circuit cannot be read. Wire the circuit output of a Circuit step as it came"); } // this question is free, the design after it is not
    return { text: `${await host.text("CONTRACT-case.md")}\n## The board of this case\n\n\`\`\`json\n${describeBoard(board, parts)}\n\`\`\`\n` };
  },

  /** Parts that are in stock, for a model that is about to write a circuit. text is for its prompt. */
  async parts({ queries, offline = false }, host) {
    if (!Array.isArray(queries)) throw invalid('queries must be a list of texts, such as ["pdm microphone"]');
    return findParts(queries, { host, online: !offline });
  },

  async circuit({ code, offline = false, router }, host) {
    const r = await buildCircuit(code, { host, online: !offline, router }), { files } = r, outputs = {};
    if (!r.board) return { ...answerOf(r, outputs), counts: r.counts };
    const banner = bannerOf(r.checks, r.wired), pictures = await drawSvg(host, { schematic: files["schematic.svg"], board: files["board.svg"] }, banner);
    for (const [name, png] of Object.entries(pictures)) outputs[name] = dataUrl(png, "png");
    if (files["board.glb"]) outputs.model = dataUrl(files["board.glb"], "glb");
    Object.assign(outputs, { parts: partsText(r.parts), netlist: files["netlist.txt"] || "", circuit: packCircuit(r, code) });
    const made = ["gerbers.zip", "bom.csv", "cpl.csv"];
    if (made.every((name) => files[name]) && !namesOf(r.checks, false).length) { // a board with a fault has no files for a factory
      outputs.files = zip({ "READ ME.txt": orderText(r.checks, r.parts, r.borrowed.length ? host.supplier.creditOf(r.borrowed) : ""), ...Object.fromEntries([...made, "netlist.txt"].map((name) => [name, files[name]])), "parts.txt": outputs.parts, "report.txt": r.report,
        ...Object.fromEntries(Object.entries(pictures).map(([name, png]) => [`${name}.png`, png])), "circuit.tsx": code });
    }
    return { ...answerOf(r, outputs), counts: r.counts };
  },

  async case({ code, circuit, mesh }, host) {
    const from = unpackCircuit(circuit), r = await buildCase(code, { board: from.board, parts: from.parts, host }), outputs = {};
    if (from.status !== "passed") { // the case can be right, and still it is no finished object
      const failed = from.status === "failed", names = (failed ? from.failed : from.notChecked).join(", ").replaceAll("_", " ") || "the circuit does not say which";
      const why = failed ? `the board inside has failed checks (${names}). Mend the circuit first: the case can change with it` : `the board inside is not fully checked (${names})`;
      r.checks = { ...r.checks, circuit: { ok: failed ? false : null, why } };
      r.report = `THE BOARD INSIDE IS ${failed ? "NOT FINISHED" : "NOT FULLY CHECKED"}. This is not a pass.\n${failed ? "FAILED" : "open  "} circuit: ${why}\n\n${r.report}`;
    }
    if (!r.parts.length) return answerOf(r, outputs);
    outputs.image = dataUrl(await renderViews(host, r.parts, { board: r.board, boardAt: r.boardAt, boardExplode: r.boardExplode, title: bannerOf(r.checks)?.text }), "png");
    const { glb, note } = await assemble(r, { host, mesh: mesh && fromBase64(mesh.slice(mesh.indexOf(",") + 1)), byHand: from.parts.filter((p) => p.plugsInto?.length).map((p) => p.ref) });
    if (note) r.report += `\n${note}\n`;
    outputs.model = dataUrl(glb, "glb");
    if (!namesOf(r.checks, false).length) outputs.files = zip({ "READ ME.txt": printText(r) + notes(r.checks), ...Object.fromEntries(Object.entries(r.files).filter(([name]) => name.endsWith(".stl"))), "report.txt": r.report, "case.js": code });
    return { ...answerOf(r, outputs), ...(r.whole && { size: r.whole }) };
  },
};

/** One job → one answer: { api, version, ... } or { api, version, error: { code, message } }. It does not throw. */
export async function answer(job, host) {
  const first = { api: API, version: host.version };
  try {
    const run = Object.hasOwn(JOBS, job?.do) ? JOBS[job.do] : null;
    if (!run) throw invalid(`this kit has no job called ${JSON.stringify(job?.do)}`);
    return { ...first, ...(await run(job, host)) };
  } catch (e) { return { ...first, error: errorOf(e) }; }
}
export const errorOf = (e) => ({ code: e?.code === "missing-tool" || e?.code === "invalid-input" ? e.code : "failed", message: String(e?.message || e).slice(0, 2000) });
