#!/usr/bin/env node
// Circuit, Case and Program without a browser: the numbers the pages name, the words for how a run ended, which jobs an app may
// send to the circuit kit, and the walls around code that a model wrote. scripts/smoke-circuit.mjs drives both pages.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { cleanJob } from "../vendor/hardware/kit-host.mjs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const KIT = "vendor/circuit-kit/web/", kit = read(KIT + "kit.js"), play = read("play.html");

// 1. Every file of the kit is the one that kit.js asks for. With another one no run can start.
const files = JSON.parse("{" + /^var \w+=\{(.*?)\};/.exec(kit)[1] + "}");
assert(Object.keys(files).length >= 11);
for (const [name, [, hash]] of Object.entries(files)) {
  const bytes = readFileSync(new URL("../" + KIT + name, import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("base64"), hash, name + " of the circuit kit is not the file that kit.js asks for");
  assert(statSync(new URL("../" + KIT + name, import.meta.url)).size < 25 * 1024 * 1024, name + " is larger than the host takes");
}

// The folder is a copy of the kit. Where the kit itself is at hand, NANOODLE_KIT names its checkout, and every file has to be the same.
for (const file of ["CONTRACT-circuit.md", "CONTRACT-case.md"]) assert.equal(read(KIT + file), read("vendor/circuit-kit/" + file), file + " of web/ is another one than the kit's");
assert.equal(read(KIT + "LICENSES.txt"), read("vendor/circuit-kit/vendor/LICENSES.txt"));
if (process.env.NANOODLE_KIT) execFileSync(process.execPath, [resolve(process.env.NANOODLE_KIT, "scripts/copy.mjs"), fileURLToPath(new URL("../vendor/circuit-kit", import.meta.url)), "--check"], { stdio:["ignore", "ignore", "inherit"] });

// 2. The download that the cards name is the one that the kit counts.
const list = (name) => JSON.parse(new RegExp(`[,{]${name}:(\\[[^\\]]*\\])`).exec(kit.slice(kit.indexOf('["engine.js","frame.html"]')))[1]);
const size = (...names) => Math.round([...new Set(["engine.js", "frame.html", ...names])].reduce((sum, name) => sum + files[name][0], 0) / 1e5) / 10;
const source = read("scripts/lib/hardware.js"), page = createContext({ document:{ getElementById:() => ({}) }, t:(text) => text, esc:(text) => String(text), isPaidNanoType:(type) => type === "llm" });
runInContext(source + "\n;globalThis.out = { HARDWARE_DOWNLOAD, hardwareVerdict, hardwareTokens, hardwareWire, hardwareParts, hardwareFiles, hardwareLoading, hardwareError, hardwareNext, hardwareHTML, HARDWARE_ROUNDS, HARDWARE_ROUNDS_MAX };", page);
const H = page.out, plain = (value) => JSON.parse(JSON.stringify(value));
assert.deepEqual(plain(H.HARDWARE_DOWNLOAD), { circuit:size(...list("circuit")), case:size(...list("case")), both:size(...list("circuit"), ...list("case")) }, "HARDWARE_DOWNLOAD in scripts/lib/hardware.js names another download");
assert(read("guide/run-headless.html").includes(`loads up to ${H.HARDWARE_DOWNLOAD.both} MB`), "the guide names another download");
assert.match(H.hardwareLoading(7_500_000), /7\.5 MB/);
assert.equal(H.hardwareLoading(0), "");

// 3. A result that is not finished never looks finished, and every result says that nobody has built it.
const ends = (type, line) => { const { state, title, limit } = H.hardwareVerdict(type, line + "\n\nmore"); assert.match(limit, type === "program" ? /^Checked by reading only\. Nobody / : /^Checked in simulation only\. (No board was built|Nothing was printed or built)\.$/); return [state, title]; };
for (const type of ["circuit", "case"]) {
  assert.deepEqual(ends(type, "finished: 17 of 17 checks hold"), ["done", "Finished in simulation"]);
  assert.deepEqual(ends(type, "NOT AS ASKED: a microphone is missing"), ["missing", "Not as asked"]);
  assert.deepEqual(ends(type, "NOT FULLY CHECKED: the voltage of U2"), ["open", "Not fully checked"]);
  assert.deepEqual(ends(type, "NOT COMPARED: look yourself"), ["open", "Not compared with your request"]);
  for (const line of ["NOT FINISHED: 1 check failed", "", "something new", "not finished", "unfinished: x"]) assert.deepEqual(ends(type, line), ["failed", "Not finished"], line);
}
assert.deepEqual(ends("program", "finished, but nobody has run it: 8 of 8 checks hold"), ["done", "Finished, but nobody has run it"]);
// The words come from the library. A new one has to be told apart here as well.
const engine = read("vendor/njs-engine.js"), verdicts = engine.slice(engine.indexOf("function hardwareVerdict("), engine.indexOf("function hardwareReport("));
const words = new Set([...verdicts.matchAll(/\b(NOT [A-Z]+(?: [A-Z]+)*)\b/g)].map((m) => m[1]));
assert.deepEqual([...words].sort(), ["NOT AS ASKED", "NOT COMPARED", "NOT FINISHED", "NOT FULLY CHECKED"]);

// 4. Files: nothing to order or print after a failed check. What comes out of a wire is refused before it is paid.
const labels = (type, out) => plain(H.hardwareFiles(type, out)).map(([label]) => label);
assert.deepEqual(labels("circuit", { board:"data:,", report:"NOT FINISHED: x" }), ["Save board", "Save report"]);
assert.equal(labels("circuit", { files:"data:,", board:"data:,", report:"finished" })[0], "Save files for the factory (ZIP)");
assert.equal(labels("case", { files:"data:,", report:"finished" })[0], "Save files to print (ZIP)");
assert.match(H.hardwareWire({ type:"circuit" }, "files", { type:"game" }, "prompt"), /for you to save/);
assert.match(H.hardwareWire({ type:"llm" }, "text", { type:"case" }, "circuit"), /circuit output of a Circuit/);
assert.equal(H.hardwareWire({ type:"circuit" }, "circuit", { type:"case" }, "circuit"), "");
assert.equal(H.hardwareWire({ type:"text" }, "text", { type:"case" }, "circuit"), "", "a saved circuit can be pasted into a text");
// Whoever has never ordered a board learns where, and what to do there. Whose drawings a board shows is said too.
const circuit = H.hardwareHTML("circuit", { report:"finished: all", files:"data:,", board:"data:,", parts:"BOUGHT AND FITTED BY HAND\n1 x XIAO RP2040 | J1" });
for (const word of [/<details class="hw-next" open>/, /href="https:\/\/jlcpcb\.com"[^>]*>JLCPCB</, /gerbers\.zip/, /PCB Assembly/, /bom\.csv and cpl\.csv/, /Nothing is ordered for you/, /drawings of the parts are our own/]) assert.match(circuit, word);
assert.match(H.hardwareHTML("circuit", { report:"NOT FULLY CHECKED: x", files:"data:,", board:"data:," }), /<details class="hw-next">/, "look at it first");
const faulty = H.hardwareHTML("circuit", { report:"NOT FINISHED: x", board:"data:," }); assert.doesNotMatch(faulty, /hw-next/); assert.match(faulty, /drawings of the parts are our own/);
const printed = H.hardwareHTML("case", { report:"finished: all\n\n- candle: 5 x 5 x 56 mm in place from 0, 0, 0 to 5, 5, 56, 1.4 cm3, bought, not printed\n- body: 9 x 9 x 9 mm in place\n- screws for the board: 2 self-tapping, 2.5 mm, at most 7 mm long\n", files:"data:,", image:"data:," });
assert.match(printed, /white or clear plastic/); assert.match(printed, /<li>candle: 5 x 5 x 56 mm<\/li><li>screws for the board: 2 self-tapping, 2\.5 mm, at most 7 mm long<\/li>/); assert.doesNotMatch(printed, /JLCPCB|drawings of the parts|<li>body/);
assert.doesNotMatch(H.hardwareHTML("program", { report:"finished, but", program:"x" }), /hw-next|drawings of the parts/);
assert.match(H.hardwareParts("PLACED BY THE FACTORY\n6 x LED | warm white | JLCPCB part C123 | $0.02 each"), /warm white · JLCPCB C123/);
for (const path of ["legal.html", "guide/run-headless.html"]) assert.match(read(path), /The drawings of the parts[^.]* are our own, made from the makers’ datasheets\./, path + " has to say whose drawings a board shows");
// Text of a model is shown as text.
const parts = H.hardwareParts("PLACED BY THE FACTORY\n6 x LED | warm white | JLCPCB part C123 | $0.02 each");
assert.match(parts, /<td>6 ×<\/td>/);
assert(source.includes("esc(says)") && source.includes("esc(out.report || \"\")") && source.includes("esc(out.program || \"\")"));

// 5. The ports are the ones of the library, and so is the estimate: estimateGraphCost of nanoodle-js gave these numbers (million
// tokens at 3 in and 15 out). When the library changes them, hardwareTokens in scripts/lib/hardware.js has to follow.
const sandbox = createContext({ console, TextEncoder, TextDecoder, URL, URLSearchParams, AbortController, AbortSignal, setTimeout, clearTimeout, structuredClone, atob, btoa, crypto:globalThis.crypto, fetch:() => assert.fail("no network"), Blob });
sandbox.window = sandbox.self = sandbox;
runInContext(engine, sandbox);
const E = sandbox.NanoodleEngine;
assert.deepEqual(["circuit", "case", "program"].map((type) => plain(E.NODE_TYPES[type].outputs).map(({ name }) => name)),
  [["board", "schematic", "model", "files", "parts", "netlist", "circuit", "report"], ["model", "image", "files", "report"], ["program", "report"]]);
const usd = ([tokensIn, tokensOut]) => (tokensIn * 3 + tokensOut * 15) / 1e6;
for (const [type, fields, pictures, changing, price] of [["circuit", {}, 0, false, .3279], ["circuit", {}, 2, false, .3411], ["circuit", { rounds:"0" }, 1, false, .1929],
  ["circuit", { reasoningEffort:"high" }, 1, true, 1.0404], ["case", {}, 1, false, .3279], ["case", { rounds:"8" }, 0, false, .3279], ["program", {}, 1, false, .0852], ["program", { reasoningEffort:"high" }, 0, false, .2352]])
  assert(Math.abs(usd(H.hardwareTokens(type, fields, pictures, changing)) - price) < 1e-9, `${type} ${JSON.stringify(fields)} with ${pictures} pictures: the library says ${price}, the pages ${usd(H.hardwareTokens(type, fields, pictures, changing))}`);

// With every repair that the step allows, also as the library counts it. null: it cannot cost more.
for (const [type, fields, pictures, changing, price] of [["circuit", {}, 0, false, .685], ["circuit", {}, 2, false, .705], ["circuit", { rounds:"0" }, 1, false, null], ["circuit", { reasoningEffort:"high" }, 1, true, 1.99], ["case", { rounds:"1" }, 1, false, null],
  ["case", { rounds:"8" }, 0, false, 1.03], ["case", { rounds:"99" }, 0, false, 1.03], ["program", {}, 1, false, .366], ["program", { rounds:"0" }, 1, false, null], ["program", { reasoningEffort:"high", rounds:"2" }, 3, false, .575]]) {
  const most = H.hardwareTokens(type, fields, pictures, changing, true), usual = H.hardwareTokens(type, fields, pictures, changing);
  assert(price === null ? usd(most) === usd(usual) : Math.abs(usd(most) - price) < price / 100, `${type} ${JSON.stringify(fields)} with every repair: the library says ${price}, the pages ${usd(most)}`);
}

// A Case and a Program around a board that failed its checks stop before anything is paid. The pages know the words of the library.
{
  const chat = () => assert.fail("nothing may be asked about a board that failed"), circuit = (status) => JSON.stringify({ format:"nanoodle-circuit/1", status, failed:["leds", "open_pins"], code:"x", board:{},
    parts:[{ ref:"U1", what:"Seeed Studio XIAO RP2040", plugsInto:["J1"] }, { ref:"J1", what:"socket" }, { ref:"D1", what:"LED" }], nets:[{ name:"LAMP", pins:["J1.D0", "D1.cathode"] }] });
  for (const type of ["case", "program"]) {
    const said = await E.RUNNERS[type]({ id:type, type, fields:{ prompt:"x", model:"m" } }, { circuit:circuit("failed") }, { chat, circuitKit:chat, patchling:chat, fetchMedia:chat, progress() {} }).then(() => assert.fail(type + " ran"), (error) => error.message);
    assert.match(H.hardwareError(type, said), new RegExp(`no ${type} was (made|written).*nothing was paid.*Run the Circuit step again first\\. Failed checks: leds, open pins\\.$`), said);
    assert.equal(H.hardwareError("llm", said), ""); assert.equal(H.hardwareError(type, "HTTP 500"), "");
  }
}

// 6. The jobs an app may send. An app can be written by a stranger.
assert.deepEqual(cleanJob({ do:"circuit", code:"x", url:"https://example.com", offline:false }), { do:"circuit", code:"x" }, "fields the kit does not know stay behind");
assert.deepEqual(cleanJob({ do:"parts", queries:["led"], offline:true }), { do:"parts", queries:["led"] });
for (const job of [null, "circuit", {}, { do:"constructor" }, { do:"__proto__" }, { do:"open" }, { do:"hello", step:"all" }, { do:"parts", queries:Array(9).fill("x") }, { do:"parts", queries:["x".repeat(61)] },
  { do:"parts", queries:[{}] }, { do:"circuit", code:"x".repeat(1024 * 1024 + 1) }, { do:"circuit", code:{} }, { do:"case", code:"x", mesh:"https://example.com/board.glb" }])
  assert.throws(() => cleanJob(job), /circuit kit/, JSON.stringify(job)?.slice(0, 60));

// One job waits for another, and that is no time of its own: the clock of the library stands still until it is its turn.
{
  const stub = `data:text/javascript,${encodeURIComponent("export const ask = (job) => new Promise((ok) => setTimeout(() => ok({ api:1, text:job.step }), 60));")}`, host = read("vendor/hardware/kit-host.mjs").replace('new URL("../circuit-kit/web/kit.js", import.meta.url).href', JSON.stringify(stub));
  const { circuitKit } = await import("data:text/javascript," + encodeURIComponent(host)), told = [], clock = (name) => () => { told.push(name + " waits"); return () => told.push(name + " goes on"); }, job = { do:"circuit", code:"x" }, stop = new AbortController();
  const first = circuitKit(job, { pause:clock("first") }).then(() => told.push("first is done")), second = circuitKit(job, { pause:clock("second") }).then(() => told.push("second is done")), third = circuitKit(job, { pause:clock("third"), signal:stop.signal }).catch(() => told.push("third was stopped"));
  setTimeout(() => stop.abort(new Error("stopped")), 20); await Promise.all([first, second, third]); await circuitKit(job); // a host without a clock
  assert.deepEqual(told.filter((line) => !/first (?:waits|goes)/.test(line)), ["second waits", "third waits", "third goes on", "third was stopped", "first is done", "second goes on", "second is done"]);
}
// The page around an app tells it when a job waits. The app runs the library, so the clock is there.
assert(/line\.postMessage\(\{ waits:true \}\)/.test(play) && /data\.waits/.test(play), "an app has to hear that its job waits");

// 7. Where code of a model runs: a frame without this site's origin and without a network, also when somebody opens it alone.
assert(kit.includes('setAttribute("sandbox","allow-scripts")') && !/allow-same-origin/.test(kit), "the kit's frame must stay without an origin");
const rules = read("_headers").split("\n"), policy = (path) => rules.slice(rules.indexOf(path) + 1).find((line) => /Content-Security-Policy:/.test(line)).split("Policy: ")[1];
for (const path of ["/vendor/circuit-kit/web/frame.html", "/vendor/circuit-kit/web/frame"]) {
  const csp = policy(path);
  assert(csp.startsWith("default-src 'none'") && !/connect-src|https:|'self'(?! *(?:;|$))|allow-same-origin/.test(csp.replace("frame-ancestors 'self'", "")) && /sandbox allow-scripts(;|$)/.test(csp), path + ": " + csp);
}
assert.equal(/connect-src ([^;]*)/.exec(policy("/vendor/circuit-kit/web/engine.js"))[1], "https://jlcsearch.tscircuit.com");
// The app itself: no origin either, and the kit only after a click in a shared app that may spend.
assert(/sandbox = "allow-scripts allow-downloads"/.test(play) && !/sandbox[^\n]{0,80}allow-same-origin/.test(play));
const bridge = play.slice(play.indexOf('if(d && d.type === "__kit__"'), play.indexOf('if(d && d.type === "__kit__"') + 2500);
assert(/mount = previewMount;\s*if\(!line \|\| d\.mount!==mount\) return;/.test(bridge) && /consentAllowsCharge\(bridgeHasGesture\(\)\)/.test(bridge), "the page around an app must keep asking before it runs the kit");

// A link can hold results that its maker wrote by hand. A verdict of a check is none of them, in no wording: only a picture goes along.
{
  const from = play.indexOf("function sanitizeSamples("), to = play.indexOf("function buildShareSamples(", from), keep = runInContext(`const SAMPLE_BUDGET = 9e4, SAMPLE_MAX = 6, SAMPLE_TEXT_MAX = 1500; ${play.slice(from, to)}; sanitizeSamples`, createContext({}));
  const picture = "data:image/png;base64,AAAA", said = "finished: all 17 checks passed in simulation";
  const left = keep([{ type:"circuit", port:"report", v:said }, { type:"case", port:"report", v:said }, { type:"program", port:"report", v:said }, { type:"program", port:"program", v:"x" }, { type:"circuit", port:"report", ptype:"image", v:picture }, { type:"circuit", port:"parts", v:"x" }, { type:"circuit", port:"board", ptype:"image", v:picture }, { type:"case", port:"image", ptype:"image", v:picture }, { type:"llm", v:said }]);
  assert.deepEqual(plain(left).map(({ type, port }) => [type, port]), [["circuit", "board"], ["case", "image"], ["llm", "text"]]);
}

// 8. The example: every wire fits, nothing recorded is claimed, and its text names the limit.
const graph = JSON.parse(read("examples/hardware/candle-light.json")), byId = (id) => graph.nodes.find((n) => n.id === id), takes = { circuit:["image", "prompt"], case:["circuit", "mesh", "image", "prompt"], program:["circuit", "image", "prompt"] };
for (const { from, to } of graph.links) assert(plain(E.NODE_TYPES[byId(from.node).type].outputs).some(({ name }) => name === from.port), from.node + "." + from.port);
for (const [type, inputs] of Object.entries(takes)) assert.deepEqual(graph.links.filter(({ to }) => byId(to.node).type === type).map(({ to }) => to.port).sort(), inputs.sort(), type + " of the example");
const card = JSON.parse(read("examples/workshop.json"))["candle-light"];
assert(/No board from this example has been built/.test(card.check) && byId("start").fields.text.includes(card.check));
console.log(`✓ circuit: ${Object.keys(files).length} files of the kit, ${H.HARDWARE_DOWNLOAD.both} MB at most, ${words.size + 1} endings, the estimate, the jobs of an app and the walls around the model's code`);
