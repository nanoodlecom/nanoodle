#!/usr/bin/env node
/**
 * Document input and the LLM's document port: a PDF goes to a chat model as a file part, a .txt, .md or .csv file as text.
 * The real editor, the player's engine and an app's form run in Chrome with a made-up model list. That part is skipped when no
 * browser is found. No key, no request leaves this computer.
 */
import { readFileSync } from "node:fs";
import { chrome, withPage } from "./lib/chrome-page.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";
import { loadEngine, terminalNodeCheck } from "./play-engine.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ documents: " + m); } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}\n    got:  ${JSON.stringify(a)}\n    want: ${JSON.stringify(b)}`);
const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8"), editor = read("index.html"), player = read("play.html");

// ---- registered everywhere, and the same code in both pages ------------------------------
for (const [where, text] of [["editor", editor], ["player", player]]) {
  ok(/\n {2,4}dupload: \{\n {4,6}em:"📄", title:"Document input"/.test(text), where + " knows the step");
  ok(/UPLOAD_FIELD = \{[^}]*dupload:"document"/.test(text), where + " takes the file out of shared links");
  ok(text.includes('if(type==="llm" && inp && (inp.video || inp.document)) return null;'), where + ": the bundled engine can't send a document, so it never gets one");
}
const hidesNode = terminalNodeCheck(player);
ok(!hidesNode({ type:"dupload" }), "a Document input keeps the terminal button");
ok(!hidesNode({ type:"dupload", fields:{ optional:true } }, { type:"transitionimage" }), "optional documents also work alongside transitions");
for (const [file, text] of [["share-card.mjs", "dupload:'Document input'"], ["guide/graph-format.html", "<td><code>dupload</code></td><td>Document input</td>"], ["guide/run-headless.html", "<strong>Document input</strong>"], ["llms-full.txt", "- `dupload` — 📄 Document input"]]) ok(read(file).includes(text), file);
const block = (text) => { const at = text.indexOf("/* ---------- documents ----------"), end = text.indexOf("function documentPreview(url){", at); return text.slice(at, text.indexOf("</div>';", end)).split("\n").map((l) => l.trim()).join("\n"); };
same(block(editor), block(player), "both pages read documents the same way");
for (const [, s] of block(editor).matchAll(/\bt\("([^"]+)"\)/g)) ok(inAllLanguages(s) && player.includes(`\n  ${JSON.stringify(s)}:{es:`), "in five more languages: " + s);
{
  const app = loadEngine(), g = app.materialize({ v: 1, nodes: [{ id: "d", type: "dupload", x: 0, y: 0, fields: {} }], links: [] });
  same(app.deriveInputs(g).map((i) => [i.label, i.kind, i.field]), [["Document", "document", "document"]], "an app asks for the file");
}

// ---- in a browser ---------------------------------------------------------------------------
if (!chrome) console.log("⊘ documents: no Chrome, so nothing was run");
else try { await withPage(stub, browser); } catch (e) { ok(false, e.message); }
console.log(failed ? `✗ check-documents: ${failed} failed` : `✓ check-documents: ${passed} checks${chrome ? "" : " (no browser)"}`);
process.exit(failed ? 1 : 0);

function stub() {
  const real = window.fetch; window.asked = [];
  if (window.top === window) { localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "offline-key"); }
  window.fetch = (input, opt) => {
    const u = new URL(String(input.url || input), location.href), json = (o) => Promise.resolve(new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } }));
    if (u.hostname === "localhost" || /^(blob|data):$/.test(u.protocol)) return real(input, opt);
    if (/\/chat\/completions$/.test(u.pathname)) { window.asked.push(JSON.parse(opt.body)); return json({ choices: [{ message: { content: "seen", reasoning: "first this" } }], x_nanogpt_pricing: { cost: 0.0123 } }); }
    const model = (id, more) => ({ id, name: id.slice(2), capabilities: { structured_output: true, ...more }, pricing: { prompt: 1, completion: 2 } });
    if (/\/v1\/models$/.test(u.pathname)) return json({ data: [model("t/Reads", { pdf_upload: true }), model("t/Plain", {})] });
    return Promise.reject(new TypeError("Failed to fetch"));
  };
  window.pdf = "%PDF-1.4\n%é";
  window.file = (name, body, type = "") => new File([body], name, { type });
  window.ask = (extra) => window.asked.splice(0).map((b) => [b.messages.at(-1).content, ...(extra ? [b.response_format?.type, b.model] : [])]);
}

async function browser({ run, until, open, framed }) {
  const B64 = "JVBERi0xLjQKJcOp", PART = (name) => ({ type: "file", file: { filename: name, file_data: "data:application/pdf;base64," + B64 } });
  const js = (code) => run(`(async () => { ${code} })()`);
  await open("/", "typeof catalogs !== 'undefined' && !!byId && !!graph.nodes.length && !!catalogs.chat?.length");

  // ---- reading a file
  await js(`window.tell = (f, textOnly) => readDocument(f, textOnly).then((u) => { const d = documentParts(u); return [d.kind, d.name, documentText(d)]; }, (e) => e.message)`);
  const tell = (args) => js(`return await tell(${args})`), wrong = "Choose a PDF, .txt, .md or .csv file.";
  same(await tell(`file("C:\\\\Users\\\\me\\\\Report é.pdf", pdf)`), ["pdf", "Report é.pdf", null], "a PDF, with its name but not its folder");
  same(await tell(`file("/home/me/notes.md", "# é")`), ["md", "notes.md", "# é"], "a text file");
  same([await tell(`file("a.csv", new Uint8Array([0xe9, 44, 49]))`), await tell(`file("b.txt", new Uint8Array([255, 254, 104, 0, 105, 0]))`)], [["csv", "a.csv", "é,1"], ["txt", "b.txt", "hi"]], "text files in older alphabets");
  same([await tell(`file("a.pdf", "hello")`), await tell(`file("a.txt", "a\\0b")`), await tell(`file("a.docx", "x")`), await tell(`file("a.txt", " ")`), await tell(`file("a.pdf", pdf), true`)], [wrong, wrong, wrong, "This file is empty.", "Choose a .txt, .md or .csv file."], "what is not one of them is refused");
  same([await tell(`file("a.pdf", new Blob([pdf, new Uint8Array(3.5e6)]))`), (await tell(`file("a.pdf", new Blob([pdf, new Uint8Array(3.1e6)]))`))[0]], ["This document is too large to send: 3.3 MB, and the limit is about 3 MB. Use a smaller file.", "pdf"], "and so is one that doesn't fit in a request");

  same(await js(`const at = performance.now(), got = [documentParts("data:" + "a".repeat(2e5)), documentParts("data:text/plain;" + "a;base64".repeat(2e4)), documentParts("data:text/plain;name=a%2Cb.txt;base64,aGk=")?.name]; return [...got, performance.now() - at < 500]`), [null, null, "a,b.txt", true], "a damaged document takes no time");

  // ---- the document port follows the model
  const ports = () => js(`return [...m.el.querySelectorAll('.port[data-port="document"]')].map((p) => p.classList.contains("disabled") ? "off" : "on").join()`);
  await js(`applyGraphData({ v: 1, nodes: [], links: [] }); window.d = addNode("dupload", 0, 0); window.m = addNode("llm", 400, 0, { model: "t/Plain", prompt: "Sum up" }); await useDocument(d, file("a.pdf", pdf))`);
  const pick = (id) => js(`m.fields.model = "${id}"; refreshPickedModel(m)`), go = (fresh = false) => js(`await runGroup([m.id], undefined, ${fresh})`), said = (n) => js(`return ${n}.el.dataset.status + " " + (${n}.el.querySelector(".result")?.innerText || "")`);
  { const before = await ports(); await pick("t/Reads"); same([before, await ports()], ["", "on"], "only a model that reads PDFs has a document port"); }
  await js(`connect(d.id, "document", m.id, "document")`);
  for (const round of [1, 2, 3, 4]) { await go(true); same([await js("return ask()"), await said("m")], [[[[{ type: "text", text: "Sum up" }, PART("a.pdf")]]], "done seen\n⧉ copy"], "editor, run " + round + ": the file rides next to the prompt"); }
  await js(`Object.assign(m.fields, { format: "JSON", showThinking: true }); window.paid = stats.cost`); await go();
  same([await js("return ask(true)"), await js("return m.out")], [[[[{ type: "text", text: "Sum up" }, PART("a.pdf")], "json_object", "t/Reads"]], { text: "seen", thinking: "first this" }], "JSON answers and thinking work with it");
  same(await js("return (stats.cost - paid).toFixed(4)"), "0.0123", "and its price is counted");
  await pick("t/Plain"); await go();
  const failed = (await said("m")).split("\n");
  same([await ports(), await js("return ask()"), failed.shift()], ["off", [], "error ⚠ LLM: nanoodle can’t send “document” to Plain. Remove that wire or pick another model."], "a model that can't read it stops the run before it costs anything");
  same(failed, ["Previous result · Run to update", "Thinking", "first this", "seen", "⧉ copy"], "the earlier answer stays available and is clearly marked as previous");
  await js(`window.kept = d.fields.document; d.fields.document = ""; d.fields.optional = true`); await go();
  same([await js("return ask()"), await said("m")], [[["Sum up"]], "done seen\n⧉ copy"], "an optional file that was left out is no reason to stop, whatever the model reads");
  await js(`d.fields.document = kept; d.fields.optional = false; window.d2 = addNode("dupload", 200, 300); window.m2 = addNode("llm", 800, 0, { model: "t/Plain", prompt: "typed" }); graph.links = []; redraw();
    const wire = (id, a, port, b, to) => graph.links.push({ id, from: { node: a.id, port }, to: { node: b.id, port: to } }); wire("w1", d, "document", d2, "document"); wire("w2", d2, "text", m2, "system")`);
  await js(`await runGroup([m2.id])`);
  same([await js("return ask()"), await said("d2")], [[], "error ⚠ A PDF has no text output. Wire “document” to an LLM step, or use a .txt, .md or .csv file."], "also when a Document input got its file from another one");
  await js(`graph.links = [{ id: "w3", from: { node: d.id, port: "document" }, to: { node: m2.id, port: "prompt" } }]; await runGroup([m2.id])`);
  same([await js("return ask()"), /gives a document, and "prompt"/.test(await js("return document.body.innerText"))], [[], true], "a file is never sent as a prompt");
  await js(`removeNode(d2.id); removeNode(m2.id); graph.links = []; connect(d.id, "document", m.id, "document")`);
  await js(`removeLink(graph.links[0].id)`); same(await ports(), "", "and the port goes with the wire");
  same(await js(`quickSpawn("llm", 900, 0, "out", "document", d.el.querySelector('.port[data-port="document"]')); const l = graph.links.at(-1); return [l.from.port, l.to.port, byId(l.to.node).fields.model]`), ["document", "document", "t/Reads"], "a wire dropped on the canvas makes an LLM that reads PDFs");

  // ---- a text file, for any step and model
  await js(`applyGraphData({ v: 1, nodes: [], links: [] }); window.d = addNode("dupload", 0, 0); window.m = addNode("llm", 400, 0, { model: "t/Plain", prompt: "typed" }); connect(d.id, "text", m.id, "prompt"); await useDocument(d, file("a.txt", "line 1\\nline 2"))`);
  for (const round of [1, 2, 3, 4]) { await go(true); same(await js("return ask()"), [["line 1\nline 2"]], "editor, run " + round + ": a text file is a prompt"); }
  await js(`await useDocument(d, file("a.pdf", pdf))`); await go();
  same([await js("return ask()"), await said("d")], [[], "error ⚠ A PDF has no text output. Wire “document” to an LLM step, or use a .txt, .md or .csv file."], "a PDF has no text");
  await js(`d.fields.document = ""; d.fields.optional = true`); await go(); same(await js("return ask()"), [["typed"]], "an optional file that is missing leaves the typed prompt");
  await js(`d.fields.optional = false`); await go(); same([await js("return ask()"), await said("d")], [[], "error ⚠ no document — upload one first"], "a needed one stops the run");
  await js(`applyGraphData({ v: 1, nodes: [], links: [] }); window.d = addNode("dupload", 0, 0); window.m = addNode("llm", 400, 0, { model: "t/Reads", prompt: "Sum up" }); connect(d.id, "document", m.id, "document"); await useDocument(d, file("a.txt", "one"))`);
  await go(); same(await js("return ask()"), [["Sum up\n\na.txt:\none"]], "through the document port it goes under the prompt");
  await js(`d.fields.document = "data:application/pdf;name=x.pdf;base64," + "A".repeat(4.5e6)`); await go();
  same([await js("return ask()"), await said("d")], [[], "error ⚠ This document is too large to send: 3.2 MB, and the limit is about 3 MB. Use a smaller file."], "a file from an old save is measured before anything is paid");
  await js(`d.fields.document = "data:application/pdf;name=x.pdf;base64," + "A".repeat(4.2e6); m.fields.prompt = "é".repeat(3e5)`); await go();
  ok((await js("return ask()")).length === 0 && /more than about 4 MB/.test(await said("m")), "and so is everything that goes with it");

  await js(`applyGraphData({ v: 1, nodes: [], links: [] }); window.d = addNode("dupload", 0, 0); window.m = addNode("llm", 400, 0, { model: "t/Reads", prompt: "Sum up" }); window.j = addNode("join", 400, 600); connect(d.id, "document", m.id, "document"); connect(d.id, "text", j.id, "a"); await useDocument(d, file("a.pdf", pdf))`);
  await go(); same([(await js("return ask()")).length, await said("m")], [1, "done seen\n⧉ copy"], "a wire to a step that is not in the run stops nothing");
  await js(`applyGraphData({ v: 1, nodes: [["d", "dupload", { document: "data:text/plain;name=notes.txt;base64,SGVsbG8_d29ybGQ" }], ["e", "dupload", { document: "data:application/pdf;base64,abcde" }], ["m", "llm", { model: "t/Reads", prompt: "Sum up" }]].map(([id, type, fields], i) => ({ id, type, x: i * 400, y: 0, fields })), links: [["d", "text", "system"], ["e", "document", "document"]].map(([node, port, to]) => ({ id: node + to, from: { node, port }, to: { node: "m", port: to } })) }); window.d = graph.nodes[0]; window.m = graph.nodes[2];`); await go();
  same([await js("return [graph.nodes.length, graph.links.length, ask()]"), await said("d"), await js(`return d.el.querySelector("[data-uprev]").innerText`)], [[3, 2, []], "error ⚠ Couldn’t read this document. Choose the file again.", "Couldn’t read this document. Choose the file again."], "a file that can't be decoded still opens, and says so");
  same(await js(`m.el.querySelector(".modelpick").click(); const box = $("mpicksearch"); box.value = "PDF"; box.dispatchEvent(new Event("input", { bubbles: true })); await new Promise((r) => setTimeout(r, 300)); const rows = [...document.querySelectorAll("#mpick button:has(.mname)")].map((b) => b.querySelector(".mname").textContent.trim().replace(/\\s+/g, " ")); closePicker(); return rows`), ["Reads PDF"], "the model list tells which ones read PDFs, and finds them by that word");

  // ---- drop, paste, save and share
  await js(`window.drop = async (type, ...files) => { const t = new DataTransfer(); files.forEach((f) => t.items.add(f)); applyGraphData({ v: 1, nodes: [], links: [] }); const at = { bubbles: true, cancelable: true, clientX: 600, clientY: 400 };
    (type === "drop" ? editor : document.body).dispatchEvent(type === "drop" ? new DragEvent("drop", { ...at, dataTransfer: t }) : new ClipboardEvent("paste", { ...at, clipboardData: t }));
    // Creating the cards is synchronous. Reading the files can take more than one frame on a busy browser.
    for (let i = 0; i < 100 && graph.nodes.some(n => !n.fields.document); i++) await new Promise(r => setTimeout(r, 50));
    return graph.nodes.map((n) => [n.type, documentParts(n.fields.document)?.name]); }`);
  for (const how of ["drop", "paste"]) same(await js(`return await drop("${how}", file("a.pdf", pdf), file("b.csv", "1,2"), file("c.zip", "x"))`), [["dupload", "a.pdf"], ["dupload", "b.csv"]], how + ": each document gets a card");
  for (const id of ["examplesmodal", "appmodal", "refuelmodal"]) same(await js(`$("${id}").hidden = false; const got = await drop("paste", file("a.pdf", pdf)); $("${id}").hidden = true; return got`), [], "a paste over an open panel adds nothing: " + id);
  await js(`await drop("paste", file("a.pdf", pdf), file("b.csv", "1,2"))`);
  same(await js(`const kept = JSON.stringify(serializeGraph()), shared = shareableGraph(JSON.parse(kept)); return [JSON.parse(kept).nodes.map((n) => !!n.fields.document), shared.nodes.map((n) => n.fields.document)]`), [[true, true], ["", ""]], "a saved file keeps the documents, a shared link doesn't");

  // ---- the player and an app's form
  await open("/play.html", "!!window.NoodleApp?.mount");
  const N = (id, type, fields = {}) => ({ id, type, x: 0, y: 0, fields }), L = (from, port, to, socket) => ({ id: from + to, from: { node: from, port }, to: { node: to, port: socket } });
  const kept = (mime, name, text) => `data:${mime};name=${name};base64,${Buffer.from(text).toString("base64")}`, csv = kept("text/csv", "a.csv", "1,é"), PDF = kept("application/pdf", "a.pdf", "%PDF-1.4\n%é");
  const graph = (doc, notes, model = "t/Reads") => ({ v: 1, nodes: [N("d", "dupload", { document: doc }), N("n", "dupload", { document: notes, optional: true }), N("m", "llm", { model, prompt: "Sum up", system: "typed" })], links: [L("d", "document", "m", "document"), L("n", "text", "m", "system")] });
  const play = (g, seeds) => run(`(async () => { const bad = {}; await NoodleApp.runGraph(NoodleApp.materialize(${JSON.stringify(g)}), { seeds: ${JSON.stringify(seeds)}, onStatus: (id, s, m) => { if (s === "error") bad[id] = m; } }).catch((e) => { bad.run = e.message; }); return [asked.splice(0).map((b) => b.messages.map((m) => m.content)), bad]; })()`);
  for (const round of [1, 2, 3, 4]) same(await play(graph(PDF, csv)), [[["1,é", [{ type: "text", text: "Sum up" }, PART("a.pdf")]]], {}], "player, run " + round);
  same(await play(graph(csv, "")), [[["typed", "Sum up\n\na.csv:\n1,é"]], {}], "player: text goes under the prompt, and a missing optional file leaves the typed text");
  same(await play(graph(PDF, csv, "t/Plain")), [[], { run: "Plain can’t read documents. Pick another model." }], "player: a model that can't read it");
  same(await play(graph(PDF, PDF)), [[], { run: "A PDF has no text output. Wire “document” to an LLM step, or use a .txt, .md or .csv file." }], "player: a PDF as text");
  { const g = graph(PDF, ""); g.nodes.push(N("j", "join")); g.links.push(L("d", "text", "j", "a")); same(await play(g, ["m"]), [[["typed", [{ type: "text", text: "Sum up" }, PART("a.pdf")]]], {}], "player: a wire to a step that is not in the run stops nothing"); }
  for (const [type, fields] of [["choice", { options: "t/Plain\nt/Reads", selected: "t/Plain" }], ["text", { text: "t/Plain" }]]) {
    const g = graph(PDF, ""); g.nodes.push(N("w", "llm", { model: "t/Plain", prompt: "paid for" }), N("c", type, fields)); g.links.push(L("w", "text", "m", "prompt"), L("c", "text", "m", "model"));
    same(await play(g), [[], { run: "Plain can’t read documents. Pick another model." }], "player: nor one that a " + type + " step names, before anything is paid");
    Object.assign(g.nodes.at(-1).fields, { selected: "t/Reads", text: "t/Reads" }); same((await play(g)).map((x) => x.length ?? x), [2, {}], "player: and one that can runs");
  }
  { const g = graph(PDF, ""); g.nodes.push(N("c", "text", { optional: true })); g.links.push(L("c", "text", "m", "model")); same((await play(g)).map((x) => x.length ?? x), [1, {}], "player: an empty optional text leaves the typed model"); }
  await run(`localStorage.setItem("noodle_app_handoff", ${JSON.stringify(JSON.stringify(graph("", "")))}), 0`);
  await open("/play.html?form", "document.readyState === 'complete'");
  await framed.until(`document.querySelectorAll("#app-inputs input[type=file]").length === 2`);
  ok(await run(`document.getElementById("agentbtn").hidden === false`), "the terminal button is shown for a document workflow");
  await run(`document.getElementById("agentbtn").click()`);
  await until(`!document.getElementById("agentcopy").disabled`, 5000);
  same(await run(`document.getElementById("agentmode").value`), "inspect", "a document handed to a model defaults to Inspect");
  ok(await run(`!document.querySelector('#agentmode option[value="run"]').disabled`), "the CLI can run the app as well as inspect it");
  await run(`{ const mode = document.getElementById("agentmode"); mode.value = "run"; mode.dispatchEvent(new Event("change")); }`);
  await until(`!document.getElementById("agentcopy").disabled && document.getElementById("agentraw").textContent.includes(" run ")`, 5000);
  const command = await run(`document.getElementById("agentraw").textContent`);
  same(command.match(/--input "[^"]+"/g), ['--input "Document=@document1.txt"'], "the required document gets a file argument and the optional one is left out");
  await run(`document.getElementById("agentbtn").click()`);
  await framed.run(`window.put = async (i, f) => { const t = new DataTransfer(), e = document.querySelectorAll("#app-inputs input[type=file]")[i]; t.items.add(f); e.files = t.files; e.dispatchEvent(new Event("change", { bubbles: true })); await new Promise((r) => setTimeout(r, 200)); return e.parentElement.querySelector(".file-prev").textContent + " " + e.files.length + " " + (document.querySelector("#app-msg")?.textContent || ""); }, 0`);
  const put = (i, f) => framed.run(`put(${i}, ${f})`);
  same([await put(0, `new File(["%PDF-1.4"], "Lease.pdf")`), await put(1, `new File(["be kind"], "rules.txt")`)], ["Lease.pdf 1 KB 1 ", "rules.txt 1 KBbe kind 1 "], "the form shows what was chosen");
  ok(/^Choose a \.txt, \.md or \.csv file\. 0 .*Choose a \.txt/s.test(await put(1, `new File(["%PDF-1.4"], "x.pdf")`)), "and refuses a PDF where only text is used");

  const invalid = graph("", "");
  invalid.links[0].to.port = "prompt";
  await run(`localStorage.setItem("noodle_app_handoff", ${JSON.stringify(JSON.stringify(invalid))}), 0`);
  await open("/play.html?form", "document.readyState === 'complete'");
  await framed.until(`!!document.getElementById("app-run")`, 5000);
  ok(await run(`document.getElementById("agentbtn").hidden === true`), "the terminal button stays hidden when a document is wired directly to the text prompt");
}
