#!/usr/bin/env node
// What a model's reply does to the text it edits, in Describe changes, Customize, and the Game, Draw 2D and Build 3D steps.
//   1. The text of a diff never lands in a page, also when the name of the file stands on the line above the fence.
//      Patchling 0.3.6 replaced the file with the diff then. The editors drop that line before the engine sees it.
//   2. Customize keeps the edits that fit, names the others, and asks a second model only for what it can settle.
// Offline: it runs the shipped functions, and every reply is written here.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as patchling from "../vendor/patchling/index.js";
import * as graphLines from "../vendor/describe/graph-lines.mjs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const editor = read("index.html"), play = read("play.html"), window = {};
for (const path of ["vendor/njs-engine.js", "vendor/patchling-app.js"]) new Function("window", read(path))(window);
const engine = window.NanoodleEngine;
function lift(src, name, indent = "") {
  const at = src.search(new RegExp("^" + indent + "(?:async )?function " + name + "\\(", "m"));
  assert(at >= 0, "missing " + name);
  const line = src.slice(at, src.indexOf("\n", at));
  return line.endsWith("}") ? line : src.slice(at, src.indexOf("\n" + indent + "}\n", at)) + "\n" + indent + "}";
}
const constant = (src, name) => src.match(new RegExp("^ *const " + name + " = .*$", "m"))[0];

// ---- Customize: index.html and app.css of an app. → the files, what the line under the box says, and the second requests ----
const page = '<!doctype html>\n<title>t</title>\n<h1 id="app-title">t</h1>\n<p>one</p>\n<p>two</p>\n';
const css = ":root{\n  --a:1;\n}\n.x{\n  color:red;\n}\n.y{\n  margin:0;\n  padding:0;\n}\n.z{\n  color:red;\n}\n.w{\n  background:linear-gradient(90deg, #ffffff, #000000) no-repeat;\n}\n";
const customizeSource = ["fitEdits", "editsText", "escTitleTag", "withTitle", "withHeading", "withName", "runDiffPass"].map(n => lift(play, n)).concat(constant(play, "nOf"), constant(play, "HEALTH")).join("\n");
async function customize(reply, second = () => assert.fail("a second request")) {
  const elements = {}, files = { "index.html": page, "app.css": css }, seconds = [];
  let said;
  const element = () => ({ hidden: true, classList: { remove() {}, add() {} }, firstChild: {}, appendChild() {} });
  const ctx = {
    window, AbortController, performance, document: { createElement: element }, $: id => elements[id] ??= element(), busy: false, pendingHandoff: null,
    CONTRACT: "", MODEL: "big", FALLBACK_MODEL: "small", CUST_RUN: {}, healthWatch: null, healthSeen: new WeakMap(),
    APP_STATE: { files: { ...files, "runtime.js": "kept" }, graph: {}, versions: [{}], curVer: 0 }, NoodleApp: { materialize: g => g, describeGraph: () => "" },
    loadPatchling: async () => patchling, loadChatCatalog: async () => {}, waitForAppRun: async () => true, previewHealth: async () => (ctx.healthWatch = {}, { problem: "", detail: "" }),
    getKey: () => "offline", goalId: () => "", commit: () => true, usageMeter: () => "", ioSignature: () => "", tB: s => s, esc: s => s,
    pushVersion: f => ctx.APP_STATE.versions.push(f), followUp: (label, goal) => [label, null, goal], custLine: (kind, text, actions = [], note = "") => { said = { text, note, rest: actions.find(a => a[0] === "Try the rest")?.[2] }; },
    custFailure: e => { throw e; }, streamingCallLlm: label => async ({ messages }) => {
      if (label === "Generating changes") return { choices: [{ message: { content: reply } }] };
      seconds.push(messages.at(-1).content);
      return { choices: [{ message: { content: second(messages.at(-1).content) } }] };
    },
  };
  for (const name of ["markEdit", "setCustBusy", "resetUsage", "exitFirstRun", "syncTitleFromFiles", "titleFromFiles", "renderApp", "undoEdit", "hasResumable", "showUncommittedChanges"]) ctx[name] = () => {};
  vm.createContext(ctx);
  vm.runInContext(customizeSource, ctx);
  await vm.runInContext('runDiffPass("goal", { typed: "goal" })', ctx);
  assert.equal(ctx.APP_STATE.files["runtime.js"], "kept");
  return { ...said, page: ctx.APP_STATE.files["index.html"], css: ctx.APP_STATE.files["app.css"], seconds };
}

// ---- Describe changes, in both formats. → the new workflow as text, or why the reply could not be used ----
const graph = { nodes: [{ id: "n1", type: "text", fields: { text: "one" } }, { id: "n2", type: "llm", fields: { prompt: "two" } }], links: [{ from: "n1.text", to: "n2.prompt" }] };
async function describe(format, reply) {
  const names = ["normalizeLinks", "severalPlaces", "mendCommas", "runGptdiff", "applyJson"];
  const source = names.map(n => lift(editor, n, "  ")).join("\n").replace('import("./vendor/describe/graph-lines.mjs")', "graphLines");
  const run = new Function("DESCRIBE_FORMAT", "graphLines", "lib", `${constant(editor, "GRAPH_FILE")}
    const t = s => s, getKey = () => "offline", contract = () => "", replaceWires = links => links; ${constant(editor, "unusable")}
    ${source}; return { runGptdiff, GRAPH_FILE };`)(format, graphLines, async () => patchling);
  let requests = 0;
  const gen = async () => { requests++; return { choices: [{ message: { content: reply(run.GRAPH_FILE) } }] }; };
  try { return JSON.stringify((await run.runGptdiff(graph, "goal", "big", { gen })).next); }
  catch (e) { assert.equal(e.name, "SmartApplyError", e.stack); return "refused: " + e.message; }
  finally { assert.equal(requests, 1); }
}

// ---- Game, Draw 2D and Build 3D: the packed engine, with the packed Patchling of a downloaded app, gets `first` as the code, then `reply` as its repair. → the code, and the models asked ----
const jpeg = "data:image/jpeg;base64,AAAA", found = ok => Object.fromEntries(["painted", "solid", "steady", "inside", "moves", "loops"].map(c => [c, { ok }]));
const code = "const one = 1;\nconst two = 2;\nwindow.drawing = { one, two };\nwindow.sculpture = { one, two };\n";
const game = '<!doctype html>\n<html><body><canvas id="game"></canvas>\n<script>\n' + code + "</script></body></html>\n";
const steps = {
  game: { file: "index.html", first: "```html\n" + game + "```" },
  draw2d: { file: "art.js", first: "```js\n" + code + "```" },
  build3d: { file: "art.js", first: "```js\n" + code + "```" },
};
async function step(type, reply) {
  const { file, first } = steps[type], asked = [], pages = [];
  const chat = async (messages, model) => (asked.push(model), asked.length === 1 ? first : asked.length === 2 ? reply(file) : "DONE");
  const playGame = async (html, method) => {
    if (type === "game") { if (method === "info") pages.push(html); return method === "info" ? { plays: [] } : {}; }
    pages.push(html);
    return { image: "data:image/png;base64,AAAA", sheet: jpeg, look: jpeg, model: "AAAA", layout: { cell: [1, 1], clips: {} }, errors: pages.length === 1 ? ["too small"] : [], found: found(pages.length > 1) };
  };
  // The steps pack their files with the picture, which is no picture here. Only the code that they ran counts.
  await engine.RUNNERS[type]({ fields: { model: "big", prompt: "make it", rounds: 1 } }, {}, { chat, playGame, patchling: async () => window.NoodlePatchling, fetchMedia: async url => url }).catch(e => { if (!pages.length) throw e; });
  return { code: pages.at(-1), plays: pages.length, asked };
}

// ---- 1. Every way a model has to name the file. `hunk` is an edit that fits, or one whose old line is not there ----
const fence = "```", heads = f => `--- a/${f}\n+++ b/${f}\n`;
const shapes = {
  "a plain fence": (f, hunk) => `${fence}diff\n${heads(f)}${hunk}\n${fence}`,
  "the path above the fence": (f, hunk) => `Here it is.\n\n${f}\n${fence}diff\n${heads(f)}${hunk}\n${fence}`,
  "the path in backticks above it": (f, hunk) => `\`${f}\`\n${fence}diff\n${heads(f)}${hunk}\n${fence}\nDone.`,
  "the path as a heading above it": (f, hunk) => `### ${f}\n\n${fence}diff\n${heads(f)}${hunk}\n${fence}`,
  "the path above it and no file headers": (f, hunk) => `${f}\n${fence}diff\n${hunk}\n${fence}`,
  "the path as the first line in it": (f, hunk) => `${fence}diff\n${f}\n${hunk}\n${fence}`,
  "the path above an open fence": (f, hunk) => `${f}\n${fence}diff\n${heads(f)}${hunk}`,
  "no fence": (f, hunk) => `${f}\n${heads(f)}${hunk}`,
  "the path above a fence of another kind": (f, hunk) => `${f}\n${fence}html\n${heads(f)}${hunk}\n${fence}`,
  "a SEARCH block": (f, hunk) => `${f}\n${fence}diff\n<<<<<<< SEARCH\n${side(hunk, "-")}\n=======\n${side(hunk, "+")}\n>>>>>>> REPLACE\n${fence}`,
};
const side = (hunk, mark) => hunk.split("\n").filter(l => l[0] === mark).map(l => l.slice(1)).join("\n");
const diffText = /@@|^[-+]{3} |```|<<<<<<<|>>>>>>>/m;
let cases = 0;
/** `run` → { text, was, done }: the edited text, the text before, and what the edit makes of it. Any other text is a wrong one. */
async function shapesOf(name, hunk, lost, run) {
  let fits = 0;
  for (const [shape, write] of Object.entries(shapes)) for (const edit of [hunk, lost]) {
    const { text, was, done } = await run(f => write(f, edit)), where = `${name}, ${shape}, ${edit === lost ? "an edit that fits nowhere" : "an edit that fits"}`;
    assert.doesNotMatch(text, diffText, where + ": diff text in the result");
    if (edit === lost) assert.equal(text, was, where); else assert.ok(text === was || text === done, where + ":\n" + text);
    fits += text === done; cases++;
    if (shape === "a plain fence" && edit === hunk) assert.equal(text, done, where);
  }
  return fits;
}
const fits = {};
for (const [name, { smartapply }] of [["Patchling", patchling], ["Patchling in a downloaded app", window.NoodlePatchling]]) // the whole reply, with that line
  fits[name] = await shapesOf(name, "@@ -4 +4 @@\n-<p>one</p>\n+<p>1</p>", "@@ -4 +4 @@\n-<p>nine</p>\n+<p>9</p>", async reply => {
    const none = async () => { throw new Error("offline"); };
    const files = await smartapply(reply("index.html"), { "index.html": page }, { apiKey: "offline", model: "small", callLlmForApply: none }).catch(() => ({ "index.html": page }));
    return { text: files["index.html"], was: page, done: page.replace("<p>one</p>", "<p>1</p>") };
  });
fits.Customize = await shapesOf("Customize", "@@ -4 +4 @@\n-<p>one</p>\n+<p>1</p>", "@@ -4 +4 @@\n-<p>nine</p>\n+<p>9</p>", async reply => {
  const r = await customize(reply("index.html"), () => "I can't.");
  assert.equal(/^✓ Applied/.test(r.text), r.page !== page, r.text);
  return { text: r.page, was: page, done: page.replace("<p>one</p>", "<p>1</p>") };
});
for (const [format, old, now, lost] of [["lines", 'n1.text = "one"', 'n1.text = "ONE"', 'n9.text = "one"'], ["json", '        "text": "one"', '        "text": "ONE"', '        "text": "nine"']]) {
  const was = JSON.stringify(graph);
  fits["Describe changes, " + format] = await shapesOf("Describe changes, " + format, `@@\n-${old}\n+${now}`, `@@\n-${lost}\n+${now}`, async reply => {
    const got = await describe(format, reply);
    return { text: got.startsWith("refused: ") ? was : got, was, done: was.replace('"one"', '"ONE"') };
  });
}
// A reply that gives the whole diff twice adds its node and its link once.
for (const [format, hunks] of [["lines", '@@\n n2.prompt = "two"\n+node n3 text\n+n3.text = "three"'],
  ["json", '@@\n       "id": "n1",\n       "type": "text",\n       "fields": {\n         "text": "one"\n       }\n     },\n+    {\n+      "id": "n3",\n+      "type": "text",\n+      "fields": {\n+        "text": "three"\n+      }\n+    },']]) {
  const once = await describe(format, f => `${fence}diff\n${heads(f)}${hunks}\n${fence}`);
  assert.equal(JSON.parse(once).nodes.length, 3, format);
  for (const git of ["", "diff --git a/F b/F\nindex 12..34 100644\n"]) for (const between of ["\n", `\n${fence}\n${fence}diff\n`]) {
    const part = f => git.replaceAll("F", f) + heads(f) + hunks;
    assert.equal(await describe(format, f => `${fence}diff\n${part(f)}${between}${part(f)}\n${fence}`), once, format + between + git); cases++;
  }
}
for (const type of Object.keys(steps)) {
  const was = (await step(type, () => "DONE")).code;
  fits[type] = await shapesOf(type, "@@\n-const one = 1;\n+const one = 9;", "@@\n-const nine = 1;\n+const nine = 9;", async reply => {
    const { code, asked } = await step(type, reply);
    assert.ok(asked.length <= 3, type + " asked " + asked.length + " times");
    return { text: code, was, done: was.replace("const one = 1;", "const one = 9;") };
  });
}
for (const [name, n] of Object.entries(fits)) assert.ok(n >= 6, `${name} used ${n} of ${Object.keys(shapes).length} replies`);

// ---- 2. Customize: what it does with each edit of a reply ----
const fitEdits = new Function("window", lift(play, "fitEdits") + "; return fitEdits;")(window);
const fit = (diff, files = { "index.html": page, "app.css": css }) => {
  const { files: after, missed, ...rest } = fitEdits(patchling, `${fence}diff\n${diff}\n${fence}`, files);
  return { page: after["index.html"], css: after["app.css"], missed: missed.map(m => `${m.path} ${m.code}`), texts: missed.map(m => m.text), ...rest };
};
const both = (a, b) => `${heads("index.html")}${a}\n${heads("app.css")}${b}`, red = "-  color:red;\n+  color:blue;", lineOf = (text, row) => text.split("\n").indexOf(row) + 1;
{
  const r = fit(both("@@ -4 +4 @@\n-<p>one</p>\n+<p>1</p>\n@@ -9 +9 @@\n-<p>nine</p>\n+<p>9</p>", "@@ -2 +2 @@\n-  --a:1;\n+  --a:2;"));
  assert.deepEqual([r.fit, r.same, r.missed, r.count, r.edits], [2, 0, ["index.html no_match"], { "index.html": 2, "app.css": 1 }, 3]);
  assert.ok(r.page.includes("<p>1</p>") && r.css.includes("--a:2;")); assert.match(r.texts[0], /<p>nine<\/p>/);
}
// The same line stands at 5 and 12. The nearest is meant when the other is more than twice as far away. Else nothing is guessed.
for (const [line, at] of [[5, 5], [6, 5], [7, 5], [8, 0], [9, 0], [10, 12], [11, 12], [14, 12]]) {
  const r = fit(`${heads("app.css")}@@ -${line} +${line} @@\n${red}`);
  assert.equal(lineOf(r.css, "  color:blue;"), at, "@@ -" + line);
  assert.deepEqual(r.missed, at ? [] : ["app.css ambiguous"]);
}
{
  const done = css.replace("color:red", "color:blue"), r = fit(`${heads("app.css")}@@ -5 +5 @@\n${red}`, { "index.html": page, "app.css": done });
  assert.deepEqual([r.css, r.fit, r.same, r.missed], [done, 0, 1, []], "an edit that is there already changes no other copy of its lines");
}
assert.equal(fit(`${heads("index.html")}@@ -40,0 +41 @@\n+<p>three</p>`).page, page + "<p>three</p>\n", "lines for behind the end go to the end");
{
  const r = fit(`${heads("app.css")}@@\n${red}`);
  assert.deepEqual([r.css, r.fit, r.missed], [css, 0, ["app.css ambiguous"]], "without a line number the first copy is not taken");
}
{
  const r = fit("--- a/app.css\n+++ /dev/null\n@@ -1 +0,0 @@\n-:root{\n--- /dev/null\n+++ b/new.js\n@@ -0,0 +1 @@\n+let x;");
  assert.deepEqual([r.page, r.css, r.removed, r.extra, r.fit], [page, css, ["app.css"], ["new.js"], 0], "no page goes and none is added");
}
{ // The same hunk for both files. In the page it is exact, and in the stylesheet it is one line off.
  const rows = at => Array.from({ length: 12 }, (_, i) => at.includes(i + 1) ? "  color:red;" : `row ${i}`).join("\n") + "\n", hunk = `@@ -3 +3 @@\n${red}`;
  const r = fit(both(hunk, hunk), { "index.html": rows([3, 4]), "app.css": rows([4, 12]) });
  assert.deepEqual([lineOf(r.page, "  color:blue;"), lineOf(r.css, "  color:blue;"), r.fit], [3, 4, 2]);
}
{ // The end of a reply that was cut off is not applied.
  const r = fitEdits(patchling, `${fence}diff\n${heads("index.html")}@@ -4,2 +4,2 @@\n-<p>one</p>\n+<p>1`, { "index.html": page });
  assert.deepEqual([r.files["index.html"], r.fit, r.missed.map(m => m.reason)], [page, 0, ["cut_off"]]);
}
{ // A reply that gives an edit twice means it once: below a second file header, in a second fence, or with another way to write its numbers.
  const once = page.replace("<p>one</p>\n", "<p>one</p>\n<p>new</p>\n"), part = heads("index.html") + "@@ -4,0 +5 @@\n+<p>new</p>";
  for (const diff of [`${part}\n${part}`, `${part}\n${fence}\n${fence}diff\n${part}`, `${part}\n${part.replace("-4,0 +5", "-4,0 +5,1")}`]) {
    const r = fit(diff);
    assert.deepEqual([r.page, r.fit, r.missed], [once, 1, []], diff); cases++;
  }
  const block = `<<<<<<< SEARCH\n<p>one</p>\n=======\n<p>1</p>\n>>>>>>> REPLACE`, twice = fit(`${block}\n${block.replaceAll("one", "two").replace("1", "2")}`, { "index.html": page });
  assert.deepEqual([twice.page, twice.missed], [page.replace("one", "1").replace("two", "2"), []], "two blocks in one fence"); cases++;
}
{ // An added line that is there already counts for the numbers below it, so the later edit goes to the second red line and not to the first.
  const was = "a\nnew\nb\nred\nc\nd\ne\nred\nf\n", r = fit(`${heads("app.css")}@@ -1,2 +1,3 @@\n a\n+new\n b\n@@ -7 +8 @@\n-red\n+blue`, { "app.css": was });
  assert.deepEqual([r.css, r.fit, r.same, r.missed], [was.replace("red\nf", "blue\nf"), 1, 1, []]); cases++;
}
{ // The reply took a line out that is gone already. Its twin stays.
  const was = "a\nb\nc\nd\ne\nf\ng\na\nx\nb\n", r = fit(`${heads("app.css")}@@ -1,3 +1,2 @@\n a\n-x\n b`, { "app.css": was });
  assert.deepEqual([r.css, r.fit], [was, 0]); cases++;
}
{ // An empty line above the end of the fence is no part of the edit, and a wrong line count in a closed fence is no sign of a lost line.
  for (const diff of [`@@ -4 +4 @@\n-<p>one</p>\n+<p>1</p>\n`, `@@ -4,2 +4,2 @@\n-<p>one</p>\n+<p>1</p>\n`, `@@ -4,2 +4,2 @@\n-<p>one</p>\n+<p>1</p>`]) {
    const r = fit(heads("index.html") + diff);
    assert.deepEqual([r.page, r.missed], [page.replace("<p>one</p>", "<p>1</p>"), []], diff); cases++;
  }
}
{ // Blocks for two files, each with its path.
  const block = (path, a, b) => `${path}\n<<<<<<< SEARCH\n${a}\n=======\n${b}\n>>>>>>> REPLACE\n`;
  const r = await customize(`${fence}diff\n${block("index.html", "<p>one</p>", "<p>1</p>")}${block("app.css", "  --a:1;", "  --a:2;")}${fence}`);
  assert.ok(r.page.includes("<p>1</p>") && r.css.includes("--a:2;")); assert.match(r.text, /Applied/); assert.equal(r.seconds.length, 0);
}
{ // An edit that fits nowhere can be tried again, also when the other one of the reply changes nothing.
  const r = await customize(`${fence}diff\n${both("@@ -4 +4 @@\n-<p>nine</p>\n+<p>9</p>", "@@ -2 +2 @@\n-  --a:1;\n+  --a:1;")}\n${fence}`, () => "x");
  assert.deepEqual([r.page, r.css, r.seconds.length], [page, css, 1]); assert.match(r.text, /so nothing changed/); assert.match(r.rest, /<p>9<\/p>/); cases++;
}
{ // A second model gets the lines that are not there, and nothing else. An edit that fits two places is the user's to settle.
  const reply = `${fence}diff\n${both("@@ -4 +4 @@\n-<p>one</p>\n+<p>1</p>\n@@ -5 +5 @@\n-<p>two.</p>\n+<p>2</p>", "@@\n" + red)}\n${fence}`;
  const r = await customize(reply, () => fence + "html\n" + page.replace("<p>one</p>", "<p>1</p>").replace("<p>two</p>", "<p>2</p>") + fence);
  assert.equal(r.seconds.length, 1); assert.match(r.seconds[0], /<p>two\.<\/p>/); assert.doesNotMatch(r.seconds[0], /color:blue/);
  assert.ok(r.page.includes("<p>1</p>") && r.page.includes("<p>2</p>")); assert.equal(r.css, css); assert.match(r.rest, /color:blue/);
  for (const answer of ["I can't.", ...Object.values(shapes).map(write => write("index.html", "@@\n-<p>nine</p>\n+<p>9</p>"))]) {
    const kept = await customize(reply, () => answer);
    assert.equal(kept.page, page.replace("<p>one</p>", "<p>1</p>"), answer); assert.match(kept.rest, /<p>two\.<\/p>[^]*color:blue/); cases++;
  }
}
console.log(`✓ replies: ${cases} in ${Object.keys(fits).length} places leave no diff text, and Customize keeps, names or settles each edit`);
