#!/usr/bin/env node
/**
 * Split text: takes fields out of a JSON answer, or lines out of a list, with one text output for each name. Free, on the device.
 * What it finds and what it says are checked on the code of both pages. Then the real editor, the player and an app's result run
 * in Chrome, which is skipped when no browser is found. No key, no request leaves this computer.
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { chrome, withPage } from "./lib/chrome-page.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";
import { loadEngine, terminalNodeCheck } from "./play-engine.mjs";
import { cardLayout } from "../share-card.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ split: " + m); } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}\n    got:  ${JSON.stringify(a)}\n    want: ${JSON.stringify(b)}`);
const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8"), editor = read("index.html"), player = read("play.html");

// ---- the same code in both pages ----------------------------------------------------------
const block = (text) => { const at = text.indexOf("/* ---------- Split text:"), end = text.indexOf("const splitSummary =", at); return text.slice(at, text.indexOf("\n", end)).split("\n").map((l) => l.trim()).join("\n"); };
const code = block(editor); same(code, block(player), "both pages split the same way");
const said = [...code.matchAll(/\bt\("([^"]+)"\)/g)].map((m) => m[1]);
ok(said.length === 6 && said.every((s) => inAllLanguages(s) && player.includes(`\n  ${JSON.stringify(s)}:{es:`)), "it speaks five more languages");
const hidesNode = terminalNodeCheck(player);
const splitStep = { type:"split", fields:{ names:"title\nscenes.0.prompt" } };
ok(!hidesNode(splitStep), "Split text keeps the terminal button for named outputs");
ok(hidesNode(splitStep, { type:"unknown-future-step" }), "an unrecognized step alongside Split text still hides the terminal command");
for (const [file, text] of [["share-card.mjs", "split:'Split text'"], ["guide/graph-format.html", "<td><code>split</code></td><td>Split text</td>"], ["guide/run-headless.html", "<strong>Split text</strong>"], ["llms-full.txt", "- `split` — ✂️ Split text"]]) ok(read(file).includes(text), file);

// ---- what it takes ----------------------------------------------------------------------------
const run = vm.runInNewContext("const t = (s) => s;\n" + code + "\n(text, names, missing) => { try { return runSplit({ fields: { names, missing } }, { text }); } catch (e) { return e.message; } }");
const F = "`".repeat(3), film = '{"title":"Fox","n":3.50,"ok":false,"none":null,"scenes":[{"prompt":"a"},{"prompt":"b"}],"a.b":"dot"}';
same(run(film, "title\nn\nok\nscenes.1.prompt\nscenes.0\nscenes\na.b"), { title: "Fox", n: "3.5", ok: "false", "scenes.1.prompt": "b", "scenes.0": '{"prompt":"a"}', scenes: '[{"prompt":"a"},{"prompt":"b"}]', "a.b": "dot" }, "fields, paths, numbers, yes or no, lists and objects");
same([run(F + "json\n" + film + "\n" + F, "title"), run(`Here it is [1]:\n${F}json\n{"title":"a } b"}\n${F}\nHope {this} helps.`, "title"), run('The [ ] list is ["x","y"].', "2"), run(F + "\n[5,6]\n" + F, "1")], [{ title: "Fox" }, { title: "a } b" }, { 2: "y" }, { 1: "5" }], "JSON in a code fence, or with words around it");
same([run("red\n\n blue \r\ngreen", "2\n3"), run("Three titles:\n1. Red\n2) Blue\n- Green\nEnjoy!", "1\n3"), run('{"a":1}\n{"a":2}', "2"), run('[{"t":"x"},{"t":"y"}]', "2\n0.t")], [{ 2: "blue", 3: "green" }, { 1: "Red", 3: "Green" }, { 2: '{"a":2}' }, { 2: '{"t":"y"}', "0.t": "x" }], "lines of a list, without their bullets, numbers and the words around it");
const broken = "The JSON in this text is cut off or broken. Run the step it comes from again, or ask for a shorter answer.";
for (const [what, text] of [["cut off", '{"title":"Fox","scenes":[{"title":"Scene A","prompt":"p1"},{"title":"Scene B","pro'], ["with a comma too many", '{"title":"Fox","cover":{"title":"Cover text"},}'], ["with a line break inside a text", '{"title":"Fox\nred","cover":{"title":"Cover text"}}'],
  ["with single quotes", "Here: {title: 'Fox', cover: {\"title\": \"Cover text\"}}"], ["cut off in a code fence", "Here:\n" + F + 'json\n[{"title":"Fox"},{"title":']]) same([run(text, "title"), run(text, "title", "empty"), run(text, "1")], [broken, broken, broken], "JSON " + what + " gives no value from inside it");
same([run('[Answer: {"title":"Fox"}] {this}', "title"), run('{{"title":"Fox"}}', "title"), run('Like {"title":"…"}:\n' + F + 'json\n{"title":"Fox"}\n' + F, "title"), run('{"title":"Fox"}\nRun:\n' + F + "\nnpm start\n" + F, "title")], Array(4).fill({ title: "Fox" }), "brackets in a sentence, and an example before the answer, are not in the way");
const list = { 1: "red", 2: "blue" };
same([run("Here are the lines:\n" + F + "\nred\nblue\n" + F, "1\n2"), run("Two:\r\n" + F + "text\r\n\r\nred\r\nblue\r\n" + F + "\r\nNotes:\r\n- short\r\n- plain", "1\n2"), run(F + "\nred\nblue" + F, "1\n2"), run("1. red\n" + F + "\nx\n" + F + "\n2. blue\n" + F + "\ny\n" + F, "1\n2")], [list, list, list, list], "a list in a code fence, or with code fences in it");
same([run('1. Say hi\n2. Use ["a","b"] here\n3. Bye', "1\n2\n3"), run('1. Say hi\n2. Use {"a here', "1\n2"), run('The names:\n["x","y"]\n- short\n- plain', "2")], [{ 1: "Say hi", 2: 'Use ["a","b"] here', 3: "Bye" }, { 1: "Say hi", 2: 'Use {"a here' }, { 2: "y" }], "a list quoted in one line does not replace the lines");
same(run(film, "titel"), "There is no “titel” in this text. It has: title, n, ok, scenes.0.prompt, scenes.1.prompt, a.b", "a missing name lists what is there");
same([run(film, "none"), run("a\nb", "3"), run("a\nb", "title"), run("a", " \n"), run("  ", "title")], ["There is no “none” in this text. It has: title, n, ok, scenes.0.prompt, scenes.1.prompt, a.b", "There is no line 3 in this list of 2.",
  "This text has no JSON in it, so there is no “title”. Set the LLM’s output format to JSON, or type line numbers.", "Type at least one name.", "There is no text to split."], "everything else that can be missing");
same([run(film, "title\nnone\nx.y", "empty"), run("", "a", "empty")], [{ title: "Fox", none: "", "x.y": "" }, { a: "" }], "or it gives an empty text");
same([run(film, "toString"), run('[["a"]]', "length"), run('{"constructor":"c"}', "constructor")], ["There is no “toString” in this text. It has: title, n, ok, scenes.0.prompt, scenes.1.prompt, a.b", "There is no “length” in this text. It has: 0.0", { constructor: "c" }], "only what the text holds counts");
same(Object.keys(run(JSON.stringify(Object.fromEntries([..."abcdefghij"].map((k) => [k, k]))), 'a\na\n "b" \nc\nd\ne\nf\ng\nh\ni')).join(""), "abcdefgh", "eight names at most, each once, without quotes");
{ const at = Date.now(); run("[".repeat(1e6), "title", "empty"); ok(Date.now() - at < 3000, "a long text of brackets takes no time"); }
{ const at = Date.now(); same(run(F + "\n" + "`".repeat(1e5) + "x", "1", "empty"), { 1: "" }, "a long row of backticks is a fence, not a line"); ok(Date.now() - at < 1000, `and takes no time (${Date.now() - at} ms)`); }
same([run(F + "\nred\nblue " + F + "  ", "2"), run(F + "\nred\nblue``", "2")], [{ 2: "blue" }, { 2: "blue``" }], "a fence can end a line, two backticks are none");
same([run('{"a":'.repeat(5000) + "1" + "}".repeat(5000), "b"), run('{"a":'.repeat(99) + "1" + "}".repeat(99), "b"), run("[".repeat(3e5) + "]".repeat(3e5), "b", "empty")], [broken, 'There is no “b” in this text. It has: ' + "a.".repeat(98) + "a", { b: "" }], "JSON over 100 deep counts as broken, and bare brackets are none");
{
  const app = loadEngine(), N = (id, type, fields = {}) => ({ id, type, x: 0, y: 0, fields }), L = (from, port, to, socket) => ({ id: from + port + to, from: { node: from, port }, to: { node: to, port: socket } });
  const go = async (links) => { const g = app.materialize({ v: 1, nodes: [N("t", "text", { text: film }), N("s", "split", { names: "title\nscenes.0.prompt" }), N("j", "join", { sep: "+" })], links: [L("t", "text", "s", "text"), ...links] }), out = {}; await app.runGraph(g, { onResult: (n) => { out[n.id] = n.out; } }).catch((e) => { out.error = e.message; }); return out.error || out.j?.text; };
  same([await go([L("s", "title", "j", "a"), L("s", "scenes.0.prompt", "j", "b")]), await go([L("s", "titel", "j", "a")])], ["Fox+a", 'Node "s" has no output port "titel". Reconnect its wire to node "j".'], "the player follows a wire from each name");
  ok(app.runRequirements(app.materialize({ v: 1, nodes: [N("s", "split")], links: [] })).local === true, "and needs no key for it");
}
same(cardLayout({ nodes: [{ id: "s", type: "split" }, { id: "i", type: "image" }], links: [{ from: { node: "s", port: "image" }, to: { node: "i", port: "prompt" } }] })?.wires?.map((w) => w.kind), ["text"], "the share picture draws a wire from a name as text");

// ---- in a browser ---------------------------------------------------------------------------
if (!chrome) console.log("⊘ split: no Chrome, so the card was not tried");
else try { await withPage(stub, browser); } catch (e) { ok(false, e.message); }
console.log(failed ? `✗ check-split: ${failed} failed` : `✓ check-split: ${passed} checks${chrome ? "" : " (no browser)"}`);
process.exit(failed ? 1 : 0);

function stub() {
  const real = window.fetch; window.asked = [];
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "offline-key");
  window.fetch = (input, opt) => {
    const u = new URL(String(input.url || input), location.href), json = (o) => Promise.resolve(new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } }));
    if (u.hostname === "localhost" || /^(blob|data):$/.test(u.protocol)) return real(input, opt);
    if (/\/chat\/completions$/.test(u.pathname)) { const b = JSON.parse(opt.body); window.asked.push(b.messages.at(-1).content); if (b.messages.at(-1).content === "slow") return new Promise((r) => { window.release = () => r(new Response(JSON.stringify({ choices: [{ message: { content: "late" } }] }), { headers: { "content-type": "application/json" } })); }); return json({ choices: [{ message: { content: b.response_format ? '{"title":"Fox","image":"a red fox","n":2}' : "seen" } }] }); }
    if (/\/v1\/models$/.test(u.pathname)) return json({ data: [{ id: "t/chat", name: "Chat", capabilities: { structured_output: true }, pricing: { prompt: 1, completion: 2 } }] });
    return Promise.reject(new TypeError("Failed to fetch"));
  };
}

async function browser({ run, open }) {
  const js = (code) => run(`(async () => { ${code} })()`);
  await open("/", "typeof catalogs !== 'undefined' && !!byId && !!graph.nodes.length && !!catalogs.chat?.length");
  await js(`applyGraphData({ v: 1, nodes: [], links: [] }); window.write = addNode("llm", 0, 0, { model: "t/chat", prompt: "A film", format: "JSON" }); window.s = addNode("split", 400, 0); window.a = addNode("llm", 800, 0, { model: "t/chat" }); window.b = addNode("llm", 800, 600, { model: "t/chat" });
    connect(write.id, "text", s.id, "text"); connect(s.id, "title", a.id, "prompt"); connect(s.id, "prompt", b.id, "prompt");
    window.type = (v, ev = "input") => { const box = s.el.querySelector("[data-names]"); box.value = v; box.dispatchEvent(new Event(ev, { bubbles: true })); return [[...s.el.querySelectorAll('.port[data-dir="out"]')].map((p) => p.dataset.port).join(), graph.links.filter((l) => l.from.node === s.id).map((l) => l.from.port).join()]; }`);
  const type = (v, ev) => js(`return type(${JSON.stringify(v)}, ${JSON.stringify(ev)})`);
  // ---- names and wires
  same([await type("xtitle\nprompt"), await type("x\ntitle\nprompt"), await type("x\ntitle\nprompt", "change")], [["xtitle,prompt", "xtitle,prompt"], ["x,title,prompt", "title,prompt"], ["x,title,prompt", "title,prompt"]], "a line typed above another leaves its wire alone");
  same([await type("x\ntitle\n"), await type("x\ntitle\ni"), await type("x\ntitle\nimage"), await type("x\ntitle\nimage", "change")], [["x,title,prompt", "title,prompt"], ["x,title,i", "title,i"], ["x,title,image", "title,image"], ["x,title,image", "title,image"]], "a name typed anew keeps its wire");
  same([await type("title\nimage\nx", "change")], [["title,image,x", "title,image"]], "and so does one that moves");
  same([await type("title\nx"), await type("title\nx", "change")], [["title,image,x", "title,image"], ["title,x", "title"]], "a removed name loses its wire when the field is left");
  await js("undo()"); await js(`[write, s, a, b] = graph.nodes.map((n) => byId(n.id)); Object.assign(window, { write, s, a, b })`.replace(/^\[write, s, a, b\]/, "const [write, s, a, b]"));
  same([await type("title\nimage\nx"), await js(`return s.el.querySelector("[data-names]").value`)], [["title,image,x", "title,image"], "title\nimage\nx"], "Undo brings both back");
  await type("title\nimage", "change");
  await js(`const box = s.el.querySelector("[data-names]"); box.focus(); for (const v of ["title\\nimag", "title\\ni", "title\\n", "title"]) type(v); type("title", "change"); undo(); const [write, s2, a, b] = graph.nodes; Object.assign(window, { write, s: s2, a, b })`);
  same([await js(`return s.fields.names`), await js(`return graph.links.filter((l) => l.from.node === s.id).map((l) => l.from.port).join()`)], ["title\nimage", "title,image"], "a name deleted letter by letter is whole again after one Undo");
  // ---- runs
  for (const round of [1, 2, 3, 4]) {
    await js(`asked.length = 0; await runGroup([a.id, b.id], undefined, ${round === 4})`);
    same([await js("return asked.sort()"), await js("return s.out")], [round === 1 || round === 4 ? ["A film", "Fox", "a red fox"] : [], { title: "Fox", image: "a red fox" }], `editor, run ${round}: both steps use their own value, only a fresh run repeats the requests`);
  }
  await js(`window.wait = addNode("llm", 400, 600, { model: "t/chat", prompt: "slow" }); connect(wait.id, "text", b.id, "system"); b.fields.prompt = "typed"; asked.length = 0; window.going = runGroup([b.id]); for (let i = 0; i < 200 && !(window.release && s.out.image); i++) await new Promise((r) => setTimeout(r, 20)); type("title\\nimages"); type("title\\nimages2"); release(); await going`);
  same([await js("return asked"), await js("return b.el.dataset.status")], [["slow", "a red fox"], "done"], "a name changed during a run still brings its value to the step that waits");
  await js(`removeNode(wait.id); type("title\\nimage"); type("title\\nimage", "change"); await runGroup([b.id])`);
  const priorSplit = await js(`return s.el.querySelector(".result").innerText`);
  same(priorSplit, "title\nFox\n\nimage\na red fox\n⧉ copy", "the card shows every value");
  await type("title\nimage\nhero", "change"); await js("asked.length = 0; await runGroup([s.id])");
  same([await js("return asked"), await js(`return s.el.querySelector(".result").innerText`)], [[], "⚠ There is no “hero” in this text. It has: title, image, n\nPrevious result · Run to update\n" + priorSplit], "a wrong name leaves the prior values labeled, and trying again is free");
  same(await js(`const g = JSON.parse(JSON.stringify(serializeGraph())); g.nodes.find((n) => n.type === "split").fields.names = "title"; applyGraphData(g); asked.length = 0; await runGroup(graph.nodes.map((n) => n.id)); return [asked, graph.nodes.map((n) => n.el.dataset.status).join()]`).then((r) => r[0]), [], "a file whose wire has no name behind it runs nothing");

  // ---- an app shows them all
  await open("/play.html", "!!window.NoodleApp?.mount");
  const N = (id, type, fields = {}) => ({ id, type, x: 0, y: 0, fields }), L = (from, port, to, socket) => ({ id: from + port + to, from: { node: from, port }, to: { node: to, port: socket } });
  await js(`document.body.innerHTML = '<button id="app-run">Run</button><div id="app-status"></div><div id="app-output"></div>'; window.NOODLE_GRAPH = ${JSON.stringify({ v: 1, nodes: [N("w", "llm", { model: "t/chat", prompt: "A film", format: "JSON" }), N("s", "split", { names: "title\nimage\nn" })], links: [L("w", "text", "s", "text")] })}; NoodleApp.mount();`);
  for (const round of [1, 2, 3, 4]) {
    await js(`document.querySelector("#app-output").innerHTML = ""; document.querySelector("#app-run").click(); while (!document.querySelector('#app-output [data-node="s"]')) await new Promise((r) => setTimeout(r, 50));`);
    same(await js(`return document.querySelector('#app-output [data-node="s"] .text').textContent`), "title:\nFox\n\nimage:\na red fox\n\nn:\n2", "player, run " + round);
  }
}
