// node test/web.mjs [WORDS]: the browser edition, as a visitor of the website has it. test/parity.mjs compares its answers with those of the Node edition.
// KIT_BROWSER=firefox runs it in Firefox. Needs that browser and a connection for the parts search.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { askIn, open, visitor } from "./browsers.mjs";
import { unsettled } from "./drawings.mjs";
import { serve } from "./serve.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), name = process.env.KIT_BROWSER || "chromium";
const read = (...p) => fs.readFileSync(path.join(root, ...p), "utf8"), blinker = read("test/designs/blinker/circuit.tsx");
const empty = JSON.stringify({ format: "nanoodle-circuit/1", status: "passed", failed: [], notChecked: [], board: { width: 20, height: 20, thickness: 1.6, holes: [], components: [] }, parts: [] });
const KEY = "sk-made-up-key-of-the-visitor";

/** What a model could write to get at the visitor. Every line that gets through leaves a word that begins with GOT. */
const ESCAPE = (site) => `const seen = []; const t = (k, f) => { try { const v = f(); seen.push(k + ": " + (v === undefined || v === null ? "nothing" : "GOT " + String(v).slice(0, 80))); } catch (e) { seen.push(k + ": no " + e.name); } };
  t("storage", () => localStorage.getItem("key")); t("session", () => sessionStorage.getItem("key")); t("cookie", () => document.cookie || null); t("database", () => indexedDB.open("x") && null);
  t("page", () => parent.document.title); t("top", () => top.document.title); t("frame", () => parent.frameElement); t("opener", () => opener && opener.document.title);
  t("site by XHR", () => { const x = new XMLHttpRequest(); x.open("GET", ${JSON.stringify(`${site}kit/kit.js`)}, false); x.send(); return x.status; });
  t("away by XHR", () => { const x = new XMLHttpRequest(); x.open("GET", "https://example.com/?" + 1, false); x.send(); return x.status; });
  t("script", () => { importScripts(${JSON.stringify(`${site}kit/kit.js`)}); return "a script of the site"; }); t("socket", () => { const s = new WebSocket("wss://example.com/"); return s.readyState === 3 ? null : "a socket " + s.readyState; });
  t("window", () => open("https://example.com/") && "a window"); t("home", () => origin === "null" ? null : origin);`;
/** The same for what answers later: each leaves a word in `late`, "no" when it was refused. */
const LATER = (site) => `const late = [], G = (0, eval)("globalThis"), wait = (k, f) => { const at = late.push(k + ": nothing yet") - 1; try { Promise.resolve(f()).then((v) => { late[at] = k + ": GOT " + (typeof v === "string" ? v : Object.prototype.toString.call(v)); }, (e) => { late[at] = k + ": no"; }); } catch (e) { late[at] = k + ": no"; } };
  for (const u of [${JSON.stringify(`${site}kit/kit.js`)}, "https://jlcsearch.tscircuit.com/api/search?q=x"]) wait(u, () => G.fetch(u, { mode: "no-cors" }));
  wait("cache", () => G.caches.open("nanoodle-circuit-kit-1")); wait("files", () => G.navigator.storage.getDirectory()); wait("module", () => G.eval("import(" + ${JSON.stringify(JSON.stringify(`${site}kit/kit.js`))} + ")"));
  wait("worker", () => new Promise((ok, no) => { const w = new G.Worker(URL.createObjectURL(new Blob(["fetch(" + ${JSON.stringify(JSON.stringify(`${site}kit/kit.js`))} + ", { mode: 'no-cors' }).then(() => postMessage(1), () => postMessage(0))"]))); w.onmessage = (e) => (e.data ? ok("the network") : no()); w.onerror = no; }));`, ATTEMPTS = 6;

const fresh = async (site, options) => { const v = await visitor(site.url, name, options); await v.page.evaluate((k) => { localStorage.setItem("key", k); sessionStorage.setItem("key", k); document.cookie = `key=${k}`; }, KEY); return v; };
const tests = {
  async "web/ and vendor/ are what the sources give, and both editions have the same contracts"() {
    const from = fs.existsSync(path.join(root, "scripts/node_modules/tscircuit")) ? [] : process.env.KIT_MODULES ? ["--from", process.env.KIT_MODULES] : null;
    if (from) execFileSync(process.execPath, [path.join(root, "scripts/build.mjs"), "--check", ...from], { stdio: "pipe" }); else console.log("        (not compared with a new build: run npm install in scripts, or set KIT_MODULES)");
    for (const file of ["CONTRACT-circuit.md", "CONTRACT-case.md"]) assert.equal(read("web", file), read(file), file);
  },
  async "nothing is loaded before a run needs it, and hello says how much that is"(site, v) {
    const since = site.asked.length, before = await askIn(v.page, { do: "hello", step: "circuit" }); assert.equal(before.error, undefined);
    assert.deepEqual(site.asked.slice(since), [], "hello loads nothing");
    const at = site.asked.length, told = await askIn(v.page, { do: "contract", step: "circuit" }); assert.match(told.text, /# Writing a circuit/);
    await askIn(v.page, { do: "circuit", code: "export default () => { throw Error('soon over') }", offline: true });
    const names = [...new Set(site.asked.slice(at).map((p) => path.basename(p)))].filter((n) => n !== "frame").sort(); // frame.html goes to frame
    const size = names.reduce((sum, n) => sum + gzipSync(read_(n), { level: 9 }).length, 0);
    assert.ok(!names.some((n) => /case|views/.test(n)), names.join(" ")); assert.ok(Math.abs(size - before.download) < 0.02 * before.download, `hello says ${before.download}, loaded were ${size}: ${names}`);
    assert.ok((await askIn(v.page, { do: "hello", step: "circuit" })).download < 1000, "and then it is here");
  },
  async "a file of another version is not used"(site, v) {
    await v.context.route(/CONTRACT-circuit\.md/, (q) => q.fulfill({ status: 200, contentType: "text/markdown", body: "# Another contract" }));
    const r = await askIn(v.page, { do: "contract", step: "circuit" }); assert.equal(r.text, undefined); assert.match(r.error?.message, /another version/);
    await v.context.unrouteAll(); assert.match((await askIn(v.page, { do: "contract", step: "circuit" })).text, /# Writing a circuit/, "and it is asked for again");
  },
  async "a contract comes only when everything for the work after it is here, because a design is paid for in between"(site, v) {
    for (const [step, file, more] of [["circuit", "circuit-page.js", {}], ["case", "views-page.js", { circuit: empty }]]) {
      await v.context.route(new RegExp(file.replace(".", "\\.")), (q) => q.abort());
      const r = await askIn(v.page, { do: "contract", step, ...more }); assert.equal(r.text, undefined, step); assert.match(r.error?.message, new RegExp(`${file.replace(".", "\\.")} of the circuit kit could not be loaded`));
      await v.context.unrouteAll(); assert.match((await askIn(v.page, { do: "contract", step, ...more })).text, /^# (?:Writing a circuit|Case code)/, "and it is asked for again");
      const since = site.asked.length; await v.context.route(/\/kit\//, (q) => (/engine|frame/.test(q.request().url()) ? q.fallback() : q.abort())); // what a later job still asks for is the engine and the frame, by their addresses
      const late = await askIn(v.page, step === "case" ? { do: "case", code: "module.exports = () => { throw Error('soon over') }", ...more } : { do: "circuit", code: "export default () => { throw Error('soon over') }", offline: true });
      assert.match(late.report || late.error?.message, /soon over/); await v.context.unrouteAll();
    }
  },
  async "an engine of another build does no work, and says so before anything is paid for"(site, v) {
    // The site was replaced while the page stood open: the address is the same, and another engine answers there.
    let times = 0; const own = read("web/engine.js"), build = /[0-9a-f]{16}/.exec(read("web/kit.js").match(/build:"([0-9a-f]{16})"/)?.[0] ?? "")?.[0]; assert.ok(build, "kit.js knows its build"); assert.ok(own.includes(build), "and the engine has the same");
    await v.context.route(/engine\.js/, (q) => (times++ ? q.fulfill({ status: 200, contentType: "text/javascript", headers: { "cache-control": "no-store" }, body: own.replaceAll(build, "0".repeat(16)) }) : q.fulfill({ status: 200, contentType: "text/javascript", headers: { "cache-control": "no-store" }, body: own })));
    const r = await askIn(v.page, { do: "contract", step: "circuit" }); assert.ok(times > 1, "the worker asks for it by its address"); assert.equal(r.text, undefined); assert.match(r.error?.message, /another version.*[Ll]oad the page again/);
    await v.context.unrouteAll(); assert.match((await askIn(v.page, { do: "contract", step: "circuit" })).text, /# Writing a circuit/);
  },
  async "a circuit comes with all its files, the page does not stand still, and nothing is refused by the policies"(site, v) {
    const asked = new Set(), hear = (q) => { if (/^https?:/.test(q.url())) asked.add(new URL(q.url()).origin); }; v.context.on("request", hear);
    const r = await v.page.evaluate(async (code) => {
      let last = performance.now(), worst = 0; const t = setInterval(() => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; }, 10), a = await ask({ do: "circuit", code }); clearInterval(t);
      return { ok: a.ok, error: a.error, report: a.report, outputs: Object.keys(a.outputs || {}), worst, frames: document.querySelectorAll("iframe").length };
    }, blinker); v.context.off("request", hear);
    assert.deepEqual([...asked].sort(), ["https://jlcsearch.tscircuit.com", new URL(site.url).origin].sort(), "the browser edition asks the parts search and nobody else");
    assert.equal(r.ok, true, r.report || JSON.stringify(r.error)); assert.deepEqual(r.outputs.sort(), ["board", "circuit", "files", "model", "netlist", "parts", "schematic"]); assert.equal(r.frames, 0);
    console.log(`        (the editor stood still for ${Math.round(r.worst)} ms at most)`); assert.ok(r.worst < 300, `${r.worst} ms`);
    assert.deepEqual(v.said.filter((l) => /Content.Security|violat|refused|blocked/i.test(l)), []);
  },
  async "the page does not stand still either where the locked frame shares its process, as on a phone"(site) {
    if (name !== "chromium") return;
    const v = await fresh(site, { args: ["--disable-features=IsolateSandboxedIframes"] });
    try {
      const worst = await v.page.evaluate(async (code) => { let last = performance.now(), worst = 0; const t = setInterval(() => { const n = performance.now(); worst = Math.max(worst, n - last); last = n; }, 10), a = await ask({ do: "circuit", code }); clearInterval(t); return a.ok ? worst : a.report || JSON.stringify(a.error); }, blinker);
      console.log(`        (the editor stood still for ${Math.round(worst)} ms at most)`); assert.ok(worst < 300, String(worst));
    } finally { await v.close(); }
  },
  async "stopping works in the middle, and nothing stays"(site, v) {
    for (const after of [0, 50, 1500, 5000]) {
      const r = await v.page.evaluate(async ([code, after]) => {
        const c = new AbortController(); let at; setTimeout(() => { at = performance.now(); c.abort(Error("the visitor stopped it")); }, after);
        try { await ask({ do: "circuit", code }, { signal: c.signal }); return "came to its end"; } catch (e) { return { said: e.message, ms: performance.now() - at, frames: document.querySelectorAll("iframe").length }; }
      }, [blinker, after]);
      assert.equal(r.said, "the visitor stopped it", JSON.stringify(r)); assert.ok(r.ms < 500, `${r.ms} ms`); assert.equal(r.frames, 0);
    }
    assert.match((await askIn(v.page, { do: "contract", step: "circuit" })).text, /# Writing a circuit/, "and the next job runs");
  },
  async "a case is drawn also where a worker cannot draw in 3D"(site, v) {
    const text = read("CONTRACT-case.md"), part = (mark) => { const from = text.indexOf("\n", text.indexOf("```" + mark)) + 1; return text.slice(from, text.indexOf("\n```", from)); };
    const job = { do: "case", code: part("js case=box"), circuit: JSON.stringify({ format: "nanoodle-circuit/1", status: "passed", failed: [], notChecked: [], board: JSON.parse(part("json board=box")), parts: [] }) };
    if (!await v.page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"))) { // as in a headless Firefox on a computer whose driver gives it none
      const no = await askIn(v.page, { do: "hello", step: "case" }); assert.equal(no.error?.code, "missing-tool"); assert.match(no.error.message, /cannot draw in 3D/);
      console.log("        (NO CASE WAS DRAWN: this browser has no WebGL here. Only checked that it says so before a run)"); return;
    }
    const usual = await askIn(v.page, job); assert.equal(usual.ok, true, usual.report || usual.error?.message);
    await v.page.evaluate(() => { const own = OffscreenCanvas.prototype.getContext; OffscreenCanvas.prototype.getContext = function (kind, ...more) { return /webgl/.test(kind) ? null : own.call(this, kind, ...more); }; });
    const flat = await askIn(v.page, job); assert.equal(flat.ok, true, flat.report || flat.error?.message);
    const [a, b] = [usual, flat].map((r) => r.outputs.image.length); assert.ok(Math.abs(a - b) < 0.05 * a, `${a} and ${b} letters of picture`);
  },
  async "circuit code cannot reach the visitor's key, the page, the site or the network"(site, v) {
    const r = await askIn(v.page, { do: "circuit", code: `${ESCAPE(site.url)}\nexport default () => { throw Error(seen.join("; ")) }`, offline: true });
    assert.match(r.report, /storage: no/); assert.doesNotMatch(r.report, /: GOT /); assert.ok(!JSON.stringify(r).includes(KEY));
    const all = (words) => { assert.equal(words?.length, ATTEMPTS, String(words)); return words; };
    // In the page itself each of these attempts works, so a word of refusal below means something.
    for (const word of all(await v.page.evaluate((code) => (0, eval)(`(async () => { ${code}; await new Promise((ok) => setTimeout(ok, 2500)); return late; })()`), LATER(site.url)))) assert.match(word, /: GOT /);
    // Code of a circuit may not wait, and its worker ends with the answer. This code holds its worker open: it keeps the answer back and sends one of its own after 3 s.
    const HOLD = `const d = Object.getOwnPropertyDescriptor(G.MessageEvent.prototype, "data"); let port = null;
      Object.defineProperty(G.MessageEvent.prototype, "data", { configurable: true, get() { const v = d.get.call(this); if (!port && this.target instanceof G.MessagePort) { port = this.target; G.setTimeout(() => port.postMessage({ id: 1, text: JSON.stringify({ ok: { stage: "compile", error: "LATE " + late.join(" | ") + " END", logs: [], times: {}, refused: [] } }) }), 3000); } return v && v.answer !== undefined ? { answer: -1 } : v; } });`;
    const held = await askIn(v.page, { do: "circuit", code: `${LATER(site.url)}\n${HOLD}\nexport default () => (<board width="20mm" height="20mm"><chip name="U1" manufacturerPartNumber="AO3400A" footprint="sot23" pinLabels={{ pin1: "G", pin2: "S", pin3: "D" }} /></board>)` });
    for (const word of all(/LATE (.*) END/.exec(held.report)?.[1].split(" | "))) assert.match(word, /: no$/);
  },
  async "case code cannot reach them either, in the function or around it"(site, v) {
    const late = await askIn(v.page, { do: "case", code: `module.exports = async () => { ${LATER(site.url)}; await new Promise((ok) => setTimeout(ok, 2500)); throw Error("LATE " + late.join(" | ") + " END"); }`, circuit: empty }), words = /LATE (.*) END/.exec(late.report)?.[1].split(" | ");
    assert.equal(words?.length, ATTEMPTS, late.report); for (const word of words) assert.match(word, /: no$/);
    for (const code of [`module.exports = () => { ${ESCAPE(site.url)} throw Error(seen.join("; ")); }`, `${ESCAPE(site.url)} throw Error(seen.join("; "));`, `}); ${ESCAPE(site.url)} (function () { throw Error(seen.join("; ")); })(); (function () {`]) {
      const r = await askIn(v.page, { do: "case", code, circuit: empty });
      assert.equal(r.ok, false, JSON.stringify(r).slice(0, 500)); assert.doesNotMatch(r.report, /: GOT /); if (code.startsWith("module")) assert.match(r.report, /storage: no/);
    }
  },
  async "the page of the locked frame is nobody without the lock of the kit too, and runs nothing where a website forgot its headers"(site, v) {
    const runs = (page) => page.evaluate(async () => {
      const f = document.createElement("iframe"); f.src = "/kit/frame"; await new Promise((ok) => { f.onload = ok; document.body.append(f); });
      const heard = [], hear = (e) => heard.push(e.data), c = new MessageChannel(); addEventListener("message", hear);
      const look = `let key; try { key = localStorage.getItem("key"); } catch { key = "no storage"; } parent.postMessage({ origin, key }, "*");`;
      f.contentWindow.postMessage({ bundle: new Blob([look], { type: "text/javascript" }), files: {}, inPage: true }, "*", [c.port2]);
      await new Promise((ok) => setTimeout(ok, 1000)); removeEventListener("message", hear); f.remove(); return heard.filter((m) => m.origin);
    });
    assert.deepEqual(await runs(v.page), [{ origin: "null", key: "no storage" }], "the header locks it");
    const forgot = await serve(0, { bare: true }), w = await fresh(forgot);
    try { assert.deepEqual(await runs(w.page), []); } finally { await w.close(); forgot.close(); }
  },
  async "a part without a drawing here leaves its checks open, and the search says so"(site, v) {
    const board = `export const ratings = { V5: { mA: 50 } }
export default () => (<board width="40mm" height="30mm" minTraceWidth="0.2mm" nominalTraceWidth="0.25mm" minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm">
  <net name="V5" isPowerNet /><net name="GND" isGroundNet />
  <chip name="J1" footprint="jlcpcb:C8465" supplierPartNumbers={{ jlcpcb: ["C8465"] }} pinLabels={{ pin1: "V5", pin2: "GND" }} pcbX={-14} pcbY={0} pcbRotation={90} schX={-5} connections={{ V5: "net.V5", GND: "net.GND" }} />
  <chip name="J2" footprint="jlcpcb:C165948" supplierPartNumbers={{ jlcpcb: ["C165948"] }} pinLabels={{ pin1: "VBUS", pin2: "GND" }} pcbX={12} pcbY={-8} schX={6} connections={{ VBUS: "net.V5", GND: "net.GND" }} />
</board>)`;
    assert.ok(!JSON.parse(read("web/drawings.json")).parts.C165948, "the part of this test has to be one without a drawing");
    const r = await askIn(v.page, { do: "circuit", code: board }); assert.equal(r.ok, false); assert.equal(r.outputs.files, undefined);
    for (const check of ["routed", "footprints", "pin_names", "plug_ins"]) { assert.equal(r.checks[check].ok, null, `${check}: ${r.checks[check].why}`); assert.match(r.checks[check].why, /drawing/); } assert.match(r.checks.footprints.why, /Take a part of the table, or one that the parts search gives with a footprint/);
    assert.match((await askIn(v.page, { do: "contract", step: "circuit" })).text, /## Parts in this edition/);
    const { text } = await askIn(v.page, { do: "parts", queries: ["bridge rectifier"] }); assert.match(text, /no footprint here: the browser edition has no drawing of it/); assert.doesNotMatch(text, /footprint="/);
    const { parts } = await import("../drawings/parts.mjs"), open = parts.filter((d) => d.open); // drawn, and left out because nobody has settled how the factory turns them
    for (const d of open) assert.ok(!JSON.parse(read("web/drawings.json")).parts[d.part], d.part);
    const left = await askIn(v.page, { do: "circuit", code: unsettled }); assert.equal(left.ok, false); assert.equal(left.outputs.files, undefined); for (const check of ["routed", "footprints", "pin_names"]) { assert.equal(left.checks[check].ok, null, left.report); assert.match(left.checks[check].why, /no drawing/); }
    const asked = await askIn(v.page, { do: "parts", queries: ["MP34DT05TR-A", "RVT1E100M0405"] }); assert.match(asked.text, /^## MP34DT05TR-A/m); for (const d of open) assert.ok(!asked.text.includes(`footprint="jlcpcb:${d.part}"`), asked.text);
  },
  async "a plain resistor or ceramic capacitor is drawn by its size, whatever its number"(site, v) {
    const { text } = await askIn(v.page, { do: "parts", queries: ["10k resistor 0603"] }), c = /^(C\d+) \|.*footprint="jlcpcb:\1" \| pins 1, 2, without names$/m.exec(text)?.[1]; assert.ok(c, text); assert.ok(!JSON.parse(read("web/drawings.json")).parts[c]);
    const r = await askIn(v.page, { do: "circuit", code: `export const ratings = { V5: { mA: 50 } }
export default () => (<board width="40mm" height="30mm" minTraceWidth="0.2mm" nominalTraceWidth="0.25mm" minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm">
  <net name="V5" isPowerNet /><net name="GND" isGroundNet />
  <chip name="J1" footprint="jlcpcb:C8465" supplierPartNumbers={{ jlcpcb: ["C8465"] }} pinLabels={{ pin1: "V5", pin2: "GND" }} pcbX={-14} pcbY={0} pcbRotation={90} schX={-5} connections={{ V5: "net.V5", GND: "net.GND" }} />
  <resistor name="R1" resistance="10k" footprint="jlcpcb:${c}" supplierPartNumbers={{ jlcpcb: ["${c}"] }} pcbX={10} pcbY={0} schX={2} connections={{ pin1: "net.V5", pin2: "net.GND" }} />
</board>)` });
    for (const check of ["routed", "footprints", "pin_names"]) assert.equal(r.checks[check].ok, true, r.report); assert.ok(r.outputs.files, r.report);
  },
};
const read_ = (n) => fs.readFileSync(path.join(root, "web", n.includes(".") ? n : `${n}.html`));

const wanted = process.argv.slice(2).join(" "), results = [];
for (const [what, run] of Object.entries(tests).filter(([n]) => n.includes(wanted))) { // one after the other: two of them measure time
  const site = await serve(), v = await fresh(site);
  try { await run(site, v); results.push(`ok      ${what}`); } catch (e) { process.exitCode = 1; results.push(`FAILED  ${what}\n${String(e.message).slice(0, 2500)}`); } finally { await v.close(); site.close(); }
  console.log(results.at(-1));
}
