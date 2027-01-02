// Looks parts up for a model that is about to write a circuit: a few lines for each question, with what it needs to use the part.
import { createParts, NOT_HERE } from "./circuit-parts.mjs";

const ABSENT = `no footprint here: ${NOT_HERE}`;
const UNSETTLED = "how the factory turns it is not settled: take another part if one does the job";
export const MOST_QUERIES = 8, MOST_LETTERS = 60;
const EACH = 4, LEAST_STOCK = 20, TRIES = 5;
const DRAWINGS = 24; // asked for in one job. After about 40 in a few minutes the supplier's drawings refuse to answer, and the circuit needs some too

// The supplier lists chips by what the maker calls them, and finds nothing for some everyday names. These are chips that do the job.
export const ALSO = [
  [/pdm.*(mic|microphone)|(mic|microphone).*pdm|digital mic/i, ["IMP34DT05", "MP34DT05"]],
  [/i2s.*(mic|microphone)|(mic|microphone).*i2s/i, ["MSM261S4030H0", "ICS-43434", "INMP441"]],
  [/servo|16.?(ch|channel).*pwm|pwm.*(i2c|expander|controller)/i, ["PCA9685"]],
  [/(li-?po|li-?ion|lithium|battery).*charg|charg.*(li-?po|li-?ion|lithium|battery)/i, ["TP4056", "MCP73831"]],
  [/i2s.*(amp|dac|speaker)|(amp|dac|speaker).*i2s/i, ["MAX98357", "NS4168"]],
  [/addressable|neopixel|rgb led.*data/i, ["WS2812B", "SK6812"]],
  [/logic.?level.*(mosfet|fet)|n.?ch(annel)? (mosfet|fet)/i, ["AO3400A"]],
  [/(tvs|esd).*usb|usb.*(tvs|esd)/i, ["USBLC6-2SC6"]],
  [/level.?shift/i, ["TXS0108E", "SN74AHCT125"]],
  [/stepper/i, ["TMC2209", "A4988", "DRV8825"]],
  [/motor.*(driver|control)|h.?bridge/i, ["DRV8833", "TB6612"]],
  [/accelerometer|gyro|imu|tilt|motion sensor/i, ["LIS3DH", "MPU-6050", "QMI8658"]],
  [/humidity/i, ["SHT40", "AHT20"]],
  [/touch/i, ["TTP223", "AT42QT1010"]],
  [/real.?time clock|\brtc\b/i, ["PCF8563", "DS3231"]],
  [/barrel|dc jack|power jack/i, ["DC-005"]],
];
const FILLER = new Set("a an the for with of and or small cheap good board breakout module chip ic smd smt part component".split(" "));
// A bus that the question names has to show in the names of the pins.
const BUS = [["pdm", [/CLK/, /DAT|DOUT|^SD/]], ["i2s", [/WS|LRC/, /SCK|BCLK|BCK/]], ["i2c", [/SDA/, /SCL/]], ["spi", [/MOSI|SDI|^SI$|^DI$|SDA/, /SCK|SCLK|CLK/]], ["uart", [/TX/, /RX/]]];

/** The words of the supplier go into a prompt: one line, no more than they need. */
function plain(text, most = 110) {
  const s = String(text ?? "").replaceAll("插件", "through hole").replaceAll("弯插", "right angle").replaceAll("卧贴", "right angle").replaceAll("贴片", "SMD").replace(/[^\x20-\x7e°µμΩ±℃]+/g, " ").replace(/[|`]/g, " ").replace(/\s+/g, " ").trim();
  return s.length > most ? `${s.slice(0, s.lastIndexOf(" ", most) > 0 ? s.lastIndexOf(" ", most) : most)} ...` : s;
}
const money = (v) => (Number(v) > 0 ? `$${v < 0.1 ? Number(v).toFixed(4) : Number(v).toFixed(2)}` : "price not known");
function what(p) { // the kind comes last in the supplier's words, and it matters most
  const text = String(p.description || "").replace(/\bROHS\b.*$/i, ""), at = p.package ? text.lastIndexOf(p.package) : -1;
  const kind = at < 0 ? "" : plain(text.slice(at + p.package.length), 60), rest = plain(at < 0 ? text : text.slice(0, at), 90);
  return [kind, rest].filter(Boolean).join(": ") || "the supplier says nothing about it";
}
function pinsOf(pins) {
  const all = Object.entries(pins).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
  if (!all.length) return "pins: the drawing does not say";
  if (!all.some(([n, name]) => name && name !== n)) return `pins ${all.length > 2 ? `${all[0][0]} to ${all.at(-1)[0]}` : all.map(([n]) => n).join(", ")}, without names`;
  return `pins ${all.slice(0, 64).map(([n, name]) => plain(name && name !== n ? `${n} ${name}` : n, 24)).join(", ")}${all.length > 64 ? ` and ${all.length - 64} more` : ""}`;
}

/**
 * queries: what the model asks for, such as "pdm microphone". → { text, note? }
 * text: up to 4 parts in stock for each. Empty, with a note, when the parts search was not reached.
 */
export async function findParts(queries, { host, online = true, totalMs = 50000, parts }) {
  parts ||= await createParts({ host, online });
  const asked = [...new Set(queries.filter((q) => typeof q === "string").map((q) => plain(q.slice(0, MOST_LETTERS))).filter(Boolean))].slice(0, MOST_QUERIES);
  const end = Date.now() + totalMs, late = () => Date.now() > end, out = [];
  let reached = 0, failed = null, blind = false, left = DRAWINGS; // blind: the drawings refuse to answer
  const search = async (words) => {
    if (late()) { failed = "it took too long"; return null; }
    try { const { components } = await parts.search(words, 20); reached++; return components.filter((p) => p.lcsc && p.stock >= LEAST_STOCK); } catch (e) { failed = e.message; return null; }
  };
  const drawing = async (p) => {
    if (late()) return undefined; // after a refusal, createParts answers from disk or not at all, and asks nobody
    const before = parts.stats?.network ?? 0;
    try { return await parts.drawing(`C${p.lcsc}`, p, { body: false }); } catch { blind = true; return undefined; } finally { left -= (parts.stats?.network ?? 1) - before; }
  };
  for (const [at, q] of asked.entries()) {
    const words = q.toLowerCase().split(" "), names = ALSO.find(([re]) => re.test(q))?.[1] || [], bus = BUS.filter(([name]) => words.includes(name)).map(([, pins]) => pins), found = new Map(), from = [];
    let answered = false;
    const add = async (text) => {
      const hits = await search(text); if (!hits) return 0;
      answered = true; const fresh = hits.filter((p) => !found.has(p.lcsc)); for (const p of fresh) found.set(p.lcsc, p);
      if (fresh.length) from.push(text); return fresh.length;
    };
    for (const name of names) { if (found.size >= EACH) break; await add(name); }
    const own = await add(q);
    // The supplier's search goes by stock. Parts that are called what was asked for come first.
    const core = words.filter((w) => !FILLER.has(w) && !BUS.some(([name]) => name === w)), names3 = core.filter((w) => /[a-z]{3}/.test(w)).map((w) => w.replace(/s$/, ""));
    const fit = (p) => names3.filter((w) => `${p.mfr} ${p.description}`.toLowerCase().includes(w)).length, known = (p) => (names.some((n) => String(p.mfr).toUpperCase().includes(n.toUpperCase())) ? 1 : 0);
    const enough = () => found.size > 1 && [...found.values()].some((p) => known(p) || fit(p) >= names3.length / 2);
    const fewer = []; for (let n = core.length; n > 0; n--) for (let i = 0; i + n <= core.length; i++) fewer.push(core.slice(i, i + n).join(" ")); // fewer words find more
    for (const t of [...new Set(fewer)].filter((t) => t !== q.toLowerCase() && /[a-z]{3}/.test(t)).slice(0, TRIES)) { if (enough()) break; await add(t); }
    const ranked = [...found.values()].map((p) => ({ p, known: known(p), n: fit(p) })).sort((x, y) => y.known - x.known || y.n - x.n).map(({ p }) => p);
    // Where the supplier's drawings cannot be asked for, only a part with a drawing of ours can become a finished board. The others are named, and it is said of them.
    const far = parts.asks ? [] : ranked.filter((p) => !parts.drawn(p)), near = ranked.filter((p) => !far.includes(p));
    const good = [], rest = [];
    const until = left - Math.max(2, Math.floor(left / (asked.length - at))); // a fair share for each question
    for (const p of near.slice(0, EACH + 4)) {
      if (good.length >= EACH || (good.length && !blind && left <= until)) break;
      const d = await drawing(p); if (d === null) continue; // without a drawing it cannot be put on a board
      const pins = d ? Object.values(d.pins).map((v) => v.toUpperCase()) : [];
      (d && !bus.every((list) => list.every((re) => pins.some((v) => re.test(v)))) ? rest : good).push({ p, d });
    }
    const show = (good.length ? good : rest).slice(0, EACH), other = from.filter((w) => w !== q);
    if (!show.length) for (const p of far.slice(0, 2)) show.push({ p, absent: true });
    const lines = show.map(({ p, d, absent }) => [`C${p.lcsc}`, plain(p.mfr, 40), plain(p.package, 40) || "package not known", `${p.stock} in stock`, money(p.price), what(p), ...(absent ? [ABSENT] : [`footprint="jlcpcb:C${p.lcsc}"`, d ? pinsOf(d.pins) : "pins not reached now. Do not guess them", ...(d?.unsettled ? [UNSETTLED] : [])])].join(" | "));
    out.push(`## ${q}${lines.length && !own && other.length ? ` (found as ${other.join(", ")})` : ""}`);
    out.push(...(lines.length ? lines : [answered ? "Nothing in stock that can be placed. Ask for a chip by its maker's name, or take another way" : "Not reached"]));
    if (show[0]?.absent) out.push("With one of these a board cannot be finished here. Take a part of the table, a part with a drawing from another question, or a ready module in a socket, and say what was exchanged");
    else if (lines.length && !good.length) out.push("None of these shows the pins of the bus that was asked for");
    out.push("");
  }
  if (!asked.length) return { text: "", note: "no question was asked" };
  if (!reached) return { text: "", note: `the parts search was not reached: ${failed || "no answer"}` };
  const note = failed ? `not every question was answered: ${failed}` : blind ? "the supplier's drawings were not reached, so some pins are missing" : null;
  return { text: `${out.join("\n").trim()}\n`, ...(note ? { note } : {}) };
}
