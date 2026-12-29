#!/usr/bin/env node
/**
 * Compare: yes or no without a model. Is the number in a text high enough, or is a word in it. Free, on the device.
 * What it answers and what it says are checked on the shared code. Then a workflow that makes a picture only for a good score
 * runs in the real editor and in the player, over both engines. Chrome is skipped when no browser is found. Nothing is paid.
 */
import { terminalNodeCheck } from "./play-engine.mjs";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { chrome, withPage } from "./lib/chrome-page.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";
import { cardLayout } from "../share-card.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ compare: " + m); } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}\n    got:  ${JSON.stringify(a)}\n    want: ${JSON.stringify(b)}`);
const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8"), player = read("play.html");

const lib = read("scripts/lib/wired-settings.js"), code = read("scripts/lib/run-only-if.js"), own = code.slice(code.indexOf("// ---------- Compare"));
const said = [...own.matchAll(/“\{(?:text|value)\}”[^"]+|There is no text to compare\.|Type what[^"]+/g)].map((m) => m[0]);
ok(new Set(said).size === 4 && said.every((s) => inAllLanguages(s) && player.includes(`\n  ${JSON.stringify(s)}:{es:`)), "it speaks five more languages");
const hidesNode = terminalNodeCheck(player);
for (const op of ["at least", "at most", "equals", "contains"])
  ok(!hidesNode({ type:"compare", fields:{ op, value:"7" } }), "Compare keeps the terminal button for " + op);
for (const [file, text] of [["share-card.mjs", "compare:'Compare'"], ["guide/graph-format.html", "<td><code>compare</code></td><td>Compare</td>"], ["guide/run-headless.html", "<strong>Compare</strong>"], ["llms-full.txt", "- `compare` — 📏 Compare"]]) ok(read(file).includes(text), file);

// ---- what it answers -------------------------------------------------------------------------
const run = vm.runInNewContext("const t = (s) => s;\n" + lib + code + "\n(op, value, text) => { try { const o = runCompare({ op, value }, text); return [o.decision.branch, o[o.decision.branch], o[o.decision.branch === 'yes' ? 'no' : 'yes']]; } catch (e) { return e.message; } }");
const says = (op, value, ...texts) => texts.map((text) => { const r = run(op, value, text); return typeof r === "string" ? r : r[0]; }).join();
same([says("at least", "7", "7", "6.9", "10", "-8", " 8 points", "Score: 7"), says("at most", "7", "7", "7.1", "-100"), says("at least", "80%", "85%", "79", "80")], ["yes,no,yes,no,yes,yes", "yes,no,yes", "yes,no,yes"], "a number is compared as a number");
same([says("at least", ".5", "0.8", ".5", ".45", "Score: .7", ",6"), says("at least", "0.5", ".2", "-.8"), says("at least", "5", "Nr.5", "...5", "v.4")], ["yes,yes,no,yes,yes", "no,no", "yes,yes,no"], "a number can start with its point or comma");
same([says("at least", "0", "−5", "–5", "-5", "−.5", "(−5)", "– 5", "GPT-4"), says("at most", "−2", "-3", "−1"), says("equals", "−5", "-5", "−5.0", "5")], ["no,no,no,no,no,yes,yes", "yes,no", "yes,yes,no"], "a minus can be the real one or a short dash, right before the number");
same([says("equals", "7", "7.0", "7", "8", "seven"), says("equals", "Yes", "yes", "Yes.", "**YES**", "yes, but", "no"), says("equals", "3 cats", "3 cats", "3 dogs")], ["yes,yes,no,no", "yes,yes,yes,no,no", "yes,no"], "equals takes numbers and words");
same([says("contains", "fox", "A red Fox", "foxes", "a dog"), says("contains", "red  fox", "one red\nfox"), says("contains", "7", "17", "6")], ["yes,yes,no", "yes", "yes,no"], "contains looks for the word anywhere, in any letter case");
same([run("at least", "7", "9"), run("at least", "7", "2"), run("contains", "x", ""), says(undefined, "7", "9")], [["yes", "9", null], ["no", "2", null], ["no", "no", null], "yes"], "the text goes on through the answer, and only there");
const no = (t) => `“${t}” is not one number, so it can’t be compared. Have the step before answer with a number only.`;
same([run("at least", "7", "8/10"), run("at most", "7", "great"), run("at least", "7", "a".repeat(80)), run("at least", "7", " "), run("at least", "7", undefined)], [no("8/10"), no("great"), no("a".repeat(60) + "…"), "There is no text to compare.", "There is no text to compare."], "a text without one number stops the step");
{
  const at = Date.now(), long = "*".repeat(8e4), got = [says("equals", "a", `a${long}a`, long + "a" + long), says("equals", `a${long}a`, "a"), says("at least", "7", " ".repeat(8e4) + "8")];
  ok(got.join() === "no,yes,no,yes" && Date.now() - at < 500, `long texts are compared at once (${Date.now() - at} ms, ${got})`);
  const cut = "a".repeat(59) + "🙂 more words";
  same([run("at least", "1", cut), vm.runInNewContext("const t = (s) => s;\n" + lib + code + "\n(x) => runCompare({ op: 'contains', value: 'more' }, x).decision.saw")(cut)], [no("a".repeat(59) + "…"), "a".repeat(59) + "…"], "a long text is never cut inside an emoji");
}
same([run("at least", " ", "9"), run("at least", "7 to 9", "9"), run("contains", "", "9")], ["Type what to compare with.", "“7 to 9” is not one number. Type one number to compare with.", "Type what to compare with."], "and so does a value that can't be compared with");
same(cardLayout({ nodes: [{ id: "s", type: "compare" }, { id: "i", type: "image" }], links: [{ from: { node: "s", port: "yes" }, to: { node: "i", port: "runIf" } }] })?.wires?.map((w) => w.kind), ["text"], "the share picture draws its wire");

// ---- in a browser ---------------------------------------------------------------------------
if (!chrome) console.log("⊘ compare: no Chrome, so no workflow was run");
else try { await withPage(stub, browser); } catch (e) { ok(false, e.message); }
console.log(failed ? `✗ check-compare: ${failed} failed` : `✓ check-compare: ${passed} checks${chrome ? "" : " (no browser)"}`);
process.exit(failed ? 1 : 0);

function stub() {
  const real = window.fetch; window.asked = []; window.score = 8;
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "offline-key");
  window.fetch = (input, opt) => {
    const u = new URL(String(input.url || input), location.href), json = (o) => Promise.resolve(new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } }));
    if (u.hostname === "localhost" || /^(blob|data):$/.test(u.protocol)) return real(input, opt);
    if (/\/chat\/completions$/.test(u.pathname)) { const text = JSON.parse(opt.body).messages.at(-1).content; window.asked.push(text); return json({ choices: [{ message: { content: text === "rate" ? `{"score":${window.score}}` : "made" } }] }); }
    if (/\/v1\/models$/.test(u.pathname)) return json({ data: [{ id: "t/chat", name: "Chat", capabilities: { structured_output: true }, pricing: { prompt: 1, completion: 2 } }] });
    return Promise.reject(new TypeError("Failed to fetch"));
  };
}

async function browser({ run, open }) {
  const js = (code) => run(`(async () => { ${code} })()`);
  const N = (id, type, fields = {}) => ({ id, type, x: 0, y: 0, fields }), L = (from, to) => { const [a, b] = [from.split("."), to.split(".")]; return { id: from + to, from: { node: a[0], port: a[1] }, to: { node: b[0], port: b[1] } }; };
  const graph = { v: 1, nodes: [N("rate", "llm", { model: "t/chat", prompt: "rate", format: "JSON" }), N("take", "split", { names: "score" }), N("good", "compare", { op: "at least", value: "7" }), N("make", "llm", { model: "t/chat", prompt: "make it" }), N("else", "llm", { model: "t/chat", prompt: "try again" })],
    links: [L("rate.text", "take.text"), L("take.score", "good.text"), L("good.yes", "make.runIf"), L("good.no", "else.runIf")] };
  await open("/", "typeof catalogs !== 'undefined' && !!byId && !!graph.nodes.length && !!catalogs.chat?.length");
  await js(`window.go = async (score, g = ${JSON.stringify(graph)}) => { window.score = score; applyGraphData(JSON.parse(JSON.stringify(g))); asked.length = 0; await runGroup(graph.nodes.map((n) => n.id)); return [asked.join(), byId("good").el.querySelector(".result").innerText, byId("make").el.dataset.status + "," + byId("else").el.dataset.status]; }`);
  for (const [round, score] of [[1, 8], [2, 6.5], [3, 7], [4, 2]]) same(await js(`return go(${score})`), score >= 7 ? ["rate,make it", `yes · ${score}\n⧉ copy`, "done,skip"] : ["rate,try again", `no · ${score}\n⧉ copy`, "skip,done"], `editor, run ${round}: ${score}`);
  const broken = structuredClone(graph); broken.nodes[2].fields.value = "";
  same(await js(`return (await go(8, ${JSON.stringify(broken)}))[0] + "|" + byId("good").el.querySelector(".result, .err, .status")?.innerText`).then((s) => s.split("|")[0]), "", "a Compare without a value stops the run before anything is asked");
  same(await js(`applyGraphData(${JSON.stringify(graph)}); const c = byId("good").el; const o = c.querySelector('[data-f="op"]'); o.value = "contains"; o.dispatchEvent(new Event("change", { bubbles: true })); const v = c.querySelector('[data-f="value"]'); v.value = "fox"; v.dispatchEvent(new Event("input", { bubbles: true })); return [byId("good").fields.op, byId("good").fields.value, [...c.querySelectorAll(".port")].map((p) => p.dataset.dir + ":" + p.dataset.port).filter((p) => !p.endsWith("runIf")).join()]`), ["contains", "fox", "in:text,out:yes,out:no,in:value"], "the card sets both, and what it compares with can come from another step");
  same(await js(`const g = ${JSON.stringify(broken)}; g.nodes.push({ id: "bar", type: "text", x: 0, y: 0, fields: { text: "9" } }); g.links.push(${JSON.stringify(L("bar.text", "good.value"))}); return go(8, g)`), ["rate,try again", "no · 8\n⧉ copy", "skip,done"], "as a wired number does");

  await open("/play.html", "!!window.NoodleApp?.mount");
  const shown = { ...graph, nodes: graph.nodes.map((n) => n.id === "good" ? { ...n, name: "Good enough" } : n) };
  await js(`document.body.innerHTML = '<button id="app-run">Run</button><div id="app-inputs"></div><div id="app-status"></div><div id="app-output"></div>'; window.NOODLE_GRAPH = ${JSON.stringify(shown)}; NoodleApp.mount();`);
  for (const [round, score] of [[1, 8], [2, 6.5], [3, 7], [4, 2]]) {
    await js(`window.score = ${score}; asked.length = 0; document.querySelector("#app-output").innerHTML = ""; document.querySelector("#app-run").click(); while (!document.querySelector('#app-output .card .text')) await new Promise((r) => setTimeout(r, 50));`);
    same(await js("return asked.join()"), score >= 7 ? "rate,make it" : "rate,try again", `player, run ${round}: ${score}`);
  }
}
