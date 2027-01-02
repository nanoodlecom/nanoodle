// Ready-made boards that the person plugs into sockets: where they end up, and whether the sockets are the right way round.
import { padShape, isPad, turn, turnedBox, mod360, r3 } from "./circuit-geometry.mjs";

const row = (labels, x, top = 7.62) => labels.map((label, i) => ({ label, x, y: top - 2.54 * i }));
// Seen from above with the USB plug pointing up. Every XIAO has the same 14 pins in the same places.
// Sizes from Seeed's own KiCad footprint: body 20.98 x 17.8 mm around the pins, plug 1.5 mm beyond the end.
// Height: socket 8.5, the spacer of the module's pins 2.5, the module 3.5.
const KNOWN = [{
  test: /\bxiao\b/i, name: "Seeed Studio XIAO", w: 17.8, h: 21, tall: 14.5, topMark: "USB", plugOut: 1.5, volts: { io: 3.3 }, ownMa: 100, // 100: the chip at full speed and its own lights, without radio
  pins: [...row(["D0", "D1", "D2", "D3", "D4", "D5", "D6"], -7.62), ...row(["5V", "GND", "3V3", "D10", "D9", "D8", "D7"], 7.62)],
}];
/** Order numbers that are known for sure, from Seeed's own data sheets. Only these are judged: a number that is not here says nothing. */
const NUMBERS = { 102010428: ["RP2040", false], 102010630: ["RP2040", true], 113991054: ["ESP32-C3", false], 102010633: ["ESP32-C3", true] };
const chipOf = (text) => /rp\W?2040/i.test(text) ? "RP2040" : /esp\W?32\W?c3/i.test(text) ? "ESP32-C3" : null;
/** Would somebody who orders by the number get something else than the name says? → why, or null */
export function wrongNumber({ what, mfr }) {
  const sold = NUMBERS[String(mfr ?? "").trim()], chip = chipOf(String(what ?? "")), name = (c) => `XIAO ${c}`;
  if (!sold) return null;
  const right = (c, soldered) => Object.keys(NUMBERS).find((n) => NUMBERS[n][0] === c && NUMBERS[n][1] === soldered);
  const soldered = /(?:pre|already|factory)\W{0,2}solder|pins (?:are )?soldered/i.test(what);
  if (chip && chip !== sold[0]) return `the order number ${mfr} is a ${name(sold[0])}, not a ${name(chip)}. Write mfr: "${right(chip, soldered)}"${soldered ? "" : `, or "${right(chip, true)}" with its pins already soldered`}`;
  return soldered && !sold[1] ? `the order number ${mfr} comes with loose pins that somebody has to solder. With its pins already soldered it is "${right(sold[0], true)}"` : null;
}
const same = (label) => { const s = String(label || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); return s === "V5" || s === "VBUS" || s === "VUSB" ? "5V" : s === "V3V3" || s === "V33" || s === "33V" ? "3V3" : /^D\d+/.test(s) ? /^D\d+/.exec(s)[0] : s; };

/** plugIn as the code exported it → the same list with { place: { x, y, rotation, box } } and { problem } or { note } added. */
export function placeModules(plugIn, netlist, json) {
  const portPin = new Map(json.filter((e) => e.type === "pcb_port").map((p) => [p.pcb_port_id, p.source_port_id]));
  const padAt = new Map();
  for (const e of json) if (isPad(e) && e.pcb_port_id) padAt.set(portPin.get(e.pcb_port_id), padShape(e));
  return (plugIn || []).map((m) => {
    const out = { ...m };
    const sockets = (m.plugsInto || []).map((ref) => netlist.comps.find((c) => c.ref === ref) || ref);
    const missing = sockets.filter((s) => typeof s === "string");
    if (missing.length) return { ...out, problem: `plugsInto names ${missing.join(", ")}, which is not on the board` };
    if (!sockets.length) return out; // a part that hangs on wires or stands beside the board
    const pins = sockets.flatMap((s) => s.pins.map((p) => ({ p, at: padAt.get(p.id) }))).filter((x) => x.at);
    if (!pins.length) return { ...out, problem: `the sockets ${m.plugsInto.join(", ")} have no pads` };
    const known = KNOWN.find((k) => k.test.test(`${m.what} ${m.module || ""}`));
    const middle = { x: pins.reduce((s, q) => s + q.at.x, 0) / pins.length, y: pins.reduce((s, q) => s + q.at.y, 0) / pins.length };
    if (!known) {
      const w = m.w || 10, h = m.h || 10, rotation = m.rotation || 0;
      return { ...out, w, h, place: { x: r3(middle.x), y: r3(middle.y), rotation, box: turnedBox(middle.x, middle.y, w, h, rotation) }, note: `${m.ref} (${m.what}): the engine does not know the pin order of this module. Compare the socket names with the module's own drawing.` };
    }
    Object.assign(out, { w: m.w || known.w, h: m.h || known.h, tall: m.tall || known.tall, topMark: known.topMark, plugOut: known.plugOut, known: known.name, ioVolts: known.volts.io, ownMa: /esp32|wifi|wi-fi/i.test(m.what) ? 350 : known.ownMa });
    const pairs = [], odd = [];
    for (const q of pins) { const k = known.pins.find((k) => same(k.label) === same(q.p.label)); k ? pairs.push({ ...q, k }) : odd.push(q.p); }
    if (pins.length !== known.pins.length || odd.length) return { ...out, problem: `${known.name} has ${known.pins.length} pins, two rows of 7. ${odd.length ? `These socket pins have no name the module knows: ${odd.map((p) => `${p.at}${p.label ? "" : " (no label)"}`).join(", ")}. ` : `The sockets have ${pins.length}. `}Name them, from the USB end: left socket D0 D1 D2 D3 D4 D5 D6, right socket V5 GND V3V3 D10 D9 D8 D7.` };
    const fit = (mirror) => [0, 90, 180, 270].map((deg) => {
      const moved = pairs.map(({ at, k }) => { const t = turn({ x: mirror ? -k.x : k.x, y: k.y }, deg); return { dx: at.x - t.x, dy: at.y - t.y }; });
      const dx = moved.reduce((s, v) => s + v.dx, 0) / moved.length, dy = moved.reduce((s, v) => s + v.dy, 0) / moved.length;
      return { deg, dx, dy, err: Math.max(...moved.map((v) => Math.hypot(v.dx - dx, v.dy - dy))) };
    }).sort((a, b) => a.err - b.err)[0];
    const best = fit(false);
    if (best.err > 0.25) {
      const why = fit(true).err <= 0.25 ? "the two sockets are swapped left and right, so every wire would reach the wrong pin" : "the two sockets do not sit where the module's pins are";
      return { ...out, problem: `${m.ref} does not fit ${m.plugsInto.join(" and ")}: ${why}. Seen from above with the USB plug up, the left socket is D0 (top) to D6 and the right socket is V5 (top), GND, V3V3, D10, D9, D8, D7; the rows are 15.24 mm apart and the pins 2.54 mm. With pcbRotation={-90} pin 1 is at the top, so put the left socket at pcbX = x - 7.62 and the right one at x + 7.62 with the same pcbY.` };
    }
    const wrong = wrongNumber(m);
    if (wrong) return { ...out, problem: `${m.ref}: ${wrong}` };
    return { ...out, place: { x: r3(best.dx), y: r3(best.dy), rotation: mod360(best.deg), box: turnedBox(best.dx, best.dy, out.w, out.h, best.deg) } };
  });
}
