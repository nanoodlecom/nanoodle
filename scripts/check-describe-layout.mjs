#!/usr/bin/env node
/**
 * Where the cards end up after a Describe change, in the real editor in Chromium: a tidy canvas stays put, Tidy layout and
 * piled canvases get the full arrangement, notes stay beside their cards, one Undo returns everything and the camera keeps
 * the user's place. The planner is replaced inside the page and every outside address is blocked: no key, no paid call.
 * Skipped when no browser is found.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";

const chrome = process.env.NANOODLE_CHROMIUM || process.env.NANOODLE_CHROME ||
  ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => existsSync(p));
if (!chrome) { console.log("⊘ describe-layout: no Chrome, skipped"); process.exit(0); }

let failed = 0, passed = 0;
const ok = (c, m, seen) => { if (c) passed++; else { failed++; console.error("✗ describe-layout: " + m + (seen === undefined ? "" : " " + JSON.stringify(seen).slice(0, 300))); } };

// Runs in the page. __plan.edit rewrites the simplified graph the planner was sent; the reply is a whole-file diff.
const inPage = () => {
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "sk-test-offline");
  window.__plan = { edit: (g) => g, delay: 0 };
  const real = window.fetch.bind(window);
  window.fetch = async (url, opts) => {
    if (!String(url).includes("/chat/completions")) return real(url, opts);
    const text = JSON.parse(opts.body).messages.map((m) => m.content).find((c) => c.includes("File: noodle-graph."));
    if (text.includes("File: noodle-graph.txt")) return window.__answer(opts, await window.__planLines(text));
    let at = text.indexOf("{", text.indexOf("Content:")), end = at, depth = 0, quoted = false;
    for (;; end++) { const c = text[end]; if (quoted) { if (c === "\\") end++; else if (c === '"') quoted = false; } else if (c === '"') quoted = true; else if (c === "{") depth++; else if (c === "}" && !--depth) break; }
    const old = text.slice(at, end + 1), next = JSON.stringify(window.__plan.edit(JSON.parse(old)), null, 2), a = old.split("\n"), b = next.split("\n");
    const diff = ["```diff", "diff --git a/noodle-graph.json b/noodle-graph.json", "--- a/noodle-graph.json", "+++ b/noodle-graph.json", `@@ -1,${a.length} +1,${b.length} @@`, ...a.map((l) => "-" + l), ...b.map((l) => "+" + l), "```"].join("\n");
    return window.__answer(opts, diff);
  };
  // The same edit in the format with one statement per line. No line comes twice there, so comparing the lines gives the diff.
  window.__planLines = async (text) => {
    const { applyLinesDiff, toLines } = await import("/vendor/describe/graph-lines.mjs"), old = text.slice(text.indexOf("Content:\n") + 9).trimEnd().split("\n");
    const next = toLines(window.__plan.edit(applyLinesDiff({ nodes: [], links: [] }, old.map((l) => "+" + l).join("\n")))).trimEnd().split("\n");
    return ["```diff", "--- a/noodle-graph.txt", "+++ b/noodle-graph.txt", "@@", ...old.filter((l) => !next.includes(l)).map((l) => "-" + l), ...next.filter((l) => !old.includes(l)).map((l) => "+" + l), "```"].join("\n");
  };
  window.__answer = async (opts, diff) => {
    await new Promise((done, stop) => { const timer = setTimeout(done, window.__plan.delay); opts.signal?.addEventListener("abort", () => { clearTimeout(timer); stop(opts.signal.reason); }); });
    return new Response("data: " + JSON.stringify({ choices: [{ delta: { content: diff }, finish_reason: "stop" }] }) + "\n\ndata: [DONE]\n\n");
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.T = {
    sleep,
    async until(test) { for (let i = 0; i < 400; i++) { if (test()) return; await sleep(25); } throw new Error("timed out: " + test); },
    async load(nodes, links) {
      applyGraphData({ v: 1, nodes: nodes.map(([id, type, x, y, fields = {}]) => ({ id, type, x, y, fields })), links: links.map((l, i) => { const [a, b] = l.split(">"), [n, p] = a.split("."), [m, q] = b.split("."); return { id: "l" + i, from: { node: n, port: p }, to: { node: m, port: q } }; }), nid: 100, lid: 100 });
      window.resetDescribeVersions(); undoStack.length = redoStack.length = 0; panX = 40; panY = 90; scale = .5; applyWorld(); redraw(); await sleep(60);
    },
    start(edit) { window.__plan.edit = edit; document.getElementById("describegoal").value = "change it"; document.getElementById("describego").click(); },
    // Take the pointer as soon as the real glide starts. A timer can wake
    // after the whole animation when several browsers are running together.
    glide(edit) {
      return new Promise((resolve, reject) => {
        const observer = new MutationObserver(() => {
          if (!graph.nodes.some(n => n.el?._glide)) return;
          observer.disconnect();
          clearTimeout(timer);
          resolve();
        });
        const timer = setTimeout(() => { observer.disconnect(); reject(new Error("No card began gliding")); }, 15000);
        observer.observe(world, { attributes: true, subtree: true, attributeFilter: ["style"] });
        this.start(edit);
      });
    },
    async done() { await this.until(() => !describeChangeBusy()); await this.settled(); return document.getElementById("describestatus").textContent; },
    async settled() { await sleep(30); await this.until(() => graph.nodes.every((n) => !n.el.style.transform)); },
    async change(edit) { this.start(edit); return this.done(); },
    pos: () => Object.fromEntries(graph.nodes.map((n) => [n.id, [Math.round(n.x), Math.round(n.y)]])),
    screen: (id) => { const n = byId(id); return [Math.round(n.x * scale + panX), Math.round(n.y * scale + panY)]; },
    view: () => [panX, panY, scale].map((v) => Math.round(v * 1000) / 1000),
    field(id, key = "prompt") {
      const n = byId(id), ta = n.el.querySelector('textarea[data-f="' + key + '"],textarea[data-pf="' + key + '"]');
      return { width: n.el.offsetWidth, height: ta.offsetHeight, overflow: ta.scrollHeight - ta.clientHeight,
        saved: [n.w, n.sizes?.[key]], complete: ta.value === n.fields[key] };
    },
    overlaps() { const b = graph.nodes.map((n) => [n.id, n.x, n.y, n.el.offsetWidth, n.el.offsetHeight]), out = [];
      b.forEach((p, i) => b.slice(i + 1).forEach((q) => { if (p[1] < q[1] + q[3] && q[1] < p[1] + p[3] && p[2] < q[2] + q[4] && q[2] < p[2] + p[4]) out.push(p[0] + "/" + q[0]); })); return out.join(); },
    backward: () => graph.links.filter((l) => byId(l.to.node).x < byId(l.from.node).x + byId(l.from.node).el.offsetWidth).map((l) => l.from.node + ">" + l.to.node).join(),
    moved(before) { const now = this.pos(); return Object.keys(before).filter((id) => now[id] && (Math.abs(now[id][0] - before[id][0]) > 1 || Math.abs(now[id][1] - before[id][1]) > 1)).join(); },
    allSeen() { const floor = document.getElementById("describebar").getBoundingClientRect().top - editor.getBoundingClientRect().top;
      return graph.nodes.every((n) => n.x * scale + panX >= -8 && n.y * scale + panY >= -8 && (n.x + n.el.offsetWidth) * scale + panX <= editor.clientWidth + 8 && (n.y + n.el.offsetHeight) * scale + panY <= floor + 8); },
    // a chain with a note above its middle card
    chain: () => window.T.load([["n1", "text", 0, 0, { text: "a cat" }], ["n2", "llm", 420, 0], ["n3", "image", 840, 0], ["n4", "comment", 420, -130, { text: "check this step" }]],
      ["n1.text>n2.prompt", "n2.text>n3.prompt"]),
  };
};

// Added cards reach the planner's graph as plain strings: "node.port".
const append = (g) => { g.nodes.push({ id: "n9", type: "llm", fields: {} }); g.links.push({ from: "n2.text", to: "n9.prompt" }); return g; };
const splice = (g) => { g.nodes.push({ id: "n9", type: "llm", fields: {} }); g.links = g.links.filter((l) => l.to !== "n2.prompt"); g.links.push({ from: "n1.text", to: "n9.prompt" }, { from: "n9.text", to: "n2.prompt" }); return g; };

const root = resolve(import.meta.dirname, ".."), held = [];
let hold = true;
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
const csp = readFileSync(join(root, "_headers"), "utf8").match(/\n\/index\.html\n\s+Content-Security-Policy: (.+)/)[1];
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname, file = resolve(root, "." + (path === "/" ? "/index.html" : path));
  const send = () => {
    if (!file.startsWith(root + sep) || path === "/sw.js") return res.writeHead(503).end();
    try { const body = readFileSync(file); res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", "Cache-Control": "no-store", "Content-Security-Policy": csp }); res.end(body); }
    catch { res.writeHead(404).end(); }
  };
  if (hold && path === "/vendor/layout/refine-layout.mjs") held.push(send); else send();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const profile = mkdtempSync(join(tmpdir(), "nanoodle-describe-layout-"));
const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--password-store=basic", "--use-mock-keychain",
  "--window-size=1280,860", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let socket;
try {
  const port = await new Promise((yes, no) => {
    let log = ""; const timer = setTimeout(() => no(new Error("Chrome did not start")), 60000);
    proc.once("error", no); proc.once("exit", () => no(new Error("Chrome exited: " + log.slice(-500))));
    proc.stderr.on("data", (d) => { log += d; const m = log.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/); if (m) { clearTimeout(timer); yes(m[1]); } });
  });
  socket = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((yes, no) => { socket.addEventListener("open", yes); socket.addEventListener("error", no); });
  let seq = 0; const waiting = new Map(), problems = [];
  socket.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") problems.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
  const send = (method, params = {}) => new Promise((r) => { waiting.set(++seq, r); socket.send(JSON.stringify({ id: seq, method, params })); });
  // run(fn, ...args) evaluates a function in the page; other functions among the arguments go over as source.
  const run = async (fn, ...args) => {
    const expression = `(${fn})(${args.map((a) => typeof a === "function" ? `(${a})` : JSON.stringify(a)).join(",")})`;
    const { result: r, error } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (error || r.exceptionDetails) throw new Error((error?.message || r.exceptionDetails.exception?.description || r.exceptionDetails.text) + "\n" + expression.slice(0, 300));
    return r.result.value;
  };

  await send("Runtime.enable"); await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(${inPage})()` });
  await send("Page.navigate", { url: "http://localhost:" + server.address().port + "/" });
  await run(async () => { for (let i = 0; i < 1200 && !(document.readyState === "complete" && typeof appWorkspaceReady !== "undefined" && appWorkspaceReady && !wsRestorePending); i++) await new Promise((r) => setTimeout(r, 50)); });

  // Wait for the actual layout request. The planner can still be running after
  // a fixed delay, in which case Stop would exercise a different operation.
  await run(async (edit) => { await T.chain(); T.start(edit); }, append);
  const end = Date.now() + 15_000;
  while (!held.length && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 25));
  ok(held.length === 1, "the layout file is asked for when Apply is pressed", held.length);
  let r = await run(async () => {
    document.getElementById("describego").click();
    await T.until(() => !describeChangeBusy());
    return { busy: describeChangeBusy(), status: document.getElementById("describestatus").textContent, cards: graph.nodes.length };
  });
  ok(!r.busy && /Stopped/.test(r.status) && r.cards === 4, "Stop does nothing while the layout file is loading", r);
  hold = false; held.splice(0).forEach((f) => f());

  // A tidy canvas stays as it is; one Undo returns it, without eating the step before.
  r = await run(async (edit) => {
    await T.chain(); pushUndo(); byId("n3").y = 60; byId("n3").el.style.top = "60px"; redraw();
    const before = T.pos(), view = T.view(), status = await T.change(edit), after = T.pos();
    const out = { status, moved: T.moved(before), right: byId("n9").x >= byId("n2").x + byId("n2").el.offsetWidth, overlaps: T.overlaps(), back: T.backward(), view, viewAfter: T.view(), tidy: !!document.getElementById("dbtidy") };
    undo(); out.undone = JSON.stringify(T.pos()) === JSON.stringify(before); out.gone = !document.getElementById("dbtidy");
    redo(); out.redone = JSON.stringify(T.pos()) === JSON.stringify(after);
    undo(); undo(); out.earlier = byId("n3").y;
    return out;
  }, append);
  ok(/^✓ /.test(r.status) && r.moved === "" && r.right && !r.overlaps && !r.back, "adding a step to a tidy canvas moves no card and seats the new one clear, to the right", r);
  ok(r.tidy, "a change that keeps the cards in place offers Tidy layout", r);
  ok(r.undone && r.gone && r.redone && r.earlier === 0, "one Undo returns every position and leaves the step before it", r);

  // A step spliced into the middle pushes only what is downstream, and only to the right.
  r = await run(async (edit) => {
    await T.load([["n1", "text", 0, 0, { text: "a cat" }], ["n2", "llm", 300, 0], ["n3", "image", 600, 0], ["n4", "comment", 300, -130, { text: "check this step" }]], ["n1.text>n2.prompt", "n2.text>n3.prompt"]);
    const before = T.pos(); await T.change(edit); const after = T.pos();
    return { moved: T.moved(before), right: ["n2", "n3"].every((id) => after[id][0] >= before[id][0] && after[id][1] === before[id][1]), overlaps: T.overlaps(), back: T.backward(),
      note: after.n4[0] - after.n2[0] };
  }, splice);
  ok(r.moved === "n2,n3,n4" && r.right && !r.overlaps && !r.back && r.note === 0, "splicing a step in shifts only the downstream cards right, and the note with them", r);

  // A wire added between two old cards that would run backwards moves only its target, rightwards.
  r = await run(async () => {
    await T.load([["n1", "text", 420, 0, { text: "a cat" }], ["n2", "llm", 0, 0]], []);
    const before = T.pos(); await T.change((g) => { g.links.push({ from: "n1.text", to: "n2.prompt" }); return g; });
    return { moved: T.moved(before), back: T.backward(), overlaps: T.overlaps(), tidy: !!document.getElementById("dbtidy") };
  });
  ok(r.moved === "n2" && !r.back && !r.overlaps && r.tidy, "a new wire between old cards moves only its target to the right", r);

  // Up to a third of the workflow (two cards or wires in a small one) keeps places; more is arranged.
  r = await run(async () => {
    const out = {}, six = () => T.load([["n1", "text", 0, 0, { text: "a" }], ...[2, 3, 4, 5, 6].map((i) => ["n" + i, "llm", ((i - 1) % 3) * 420, Math.floor((i - 1) / 3) * 600])], []);
    for (const n of [2, 3]) {
      await six(); window.__wires = n;
      await T.change((g) => { for (let i = 0; i < window.__wires; i++) g.links.push({ from: "n1.text", to: "n" + (i + 2) + ".prompt" }); return g; });
      out["wires" + n] = !!document.getElementById("dbtidy");
      await T.chain(); window.__cards = n;
      await T.change((g) => { for (let i = 0; i < window.__cards; i++) { g.nodes.push({ id: "n" + (10 + i), type: "llm", fields: {} }); g.links.push({ from: "n2.text", to: "n" + (10 + i) + ".prompt" }); } return g; });
      out["cards" + n] = !!document.getElementById("dbtidy");
    }
    return out;
  });
  ok(r.cards2 && r.wires2, "two new cards or two new wires between old cards keep places", r);
  ok(!r.cards3 && !r.wires3, "more new cards or new wires than a third of the workflow get the full arrangement", r);

  // Swapping most of the workflow for new cards is a big change, however few the new cards are.
  r = await run(async () => {
    const swap = (g) => { g.nodes = g.nodes.filter((n) => n.type === "comment"); g.nodes.push({ id: "n8", type: "text", fields: { text: "a fox" } }, { id: "n9", type: "tts", fields: {} }); g.links = [{ from: "n8.text", to: "n9.prompt" }]; return g; };
    await T.chain(); await T.change(swap);
    const out = { all: T.pos(), tidy: !!document.getElementById("dbtidy"), overlaps: T.overlaps(), seen: T.allSeen(), zoom: scale };
    await T.load([["n1", "text", 0, 0, { text: "a" }], ["n2", "llm", 420, 0]], ["n1.text>n2.prompt"]);
    await T.change((g) => ({ nodes: [{ id: "n9", type: "image", fields: {} }], links: [] })); out.one = T.pos().n9;
    await T.chain(); await T.change((g) => { g.nodes = g.nodes.filter((n) => n.id !== "n2" && n.id !== "n3"); g.nodes.push({ id: "n9", type: "tts", fields: {} }); g.links = [{ from: "n1.text", to: "n9.prompt" }]; return g; });
    out.most = !!document.getElementById("dbtidy");
    await T.load([["n1", "text", 0, 0, { text: "a" }], ["n2", "llm", 2000, 0], ["n3", "image", 2400, 0]], ["n2.text>n3.prompt"]);
    await T.change((g) => ({ nodes: [...g.nodes.filter((n) => n.id === "n1"), { id: "n8", type: "text", fields: {} }, { id: "n9", type: "tts", fields: {} }], links: [{ from: "n8.text", to: "n9.prompt" }] }));
    out.beside = T.pos().n8; return out;
  });
  const { n4: note, n8: first } = r.all;
  ok(!r.tidy && !r.overlaps && r.seen && Math.abs(first[0]) < 100 && Math.abs(first[1]) < 100, "a replaced workflow is arranged where the old one was", r);
  ok(r.zoom > .6, "a replaced workflow that was all in view is fitted afresh", r.zoom);
  ok(note[1] < first[1] && first[1] - note[1] < 250 && Math.abs(note[0] - first[0]) < 100, "the note of a replaced workflow sits above the new one", r);
  ok(Math.abs(r.one[0]) < 10 && Math.abs(r.one[1]) < 10, "a lone replacement card lands where the old workflow was", r.one);
  ok(!r.most, "removing most cards while adding one gets the full arrangement", r);
  ok(r.beside[0] < 600, "new cards start beside the cards that stay, not past the ones that were removed", r.beside);

  // A card that grows pushes the card under it, and nothing else.
  r = await run(async () => {
    await T.load([["n1", "vupload", 0, 0], ["n2", "vframes", 420, 0, { frames: "2" }]], ["n1.video>n2.video"]);
    const h = byId("n2").el.offsetHeight;
    await T.load([["n1", "vupload", 0, 0], ["n2", "vframes", 420, 0, { frames: "2" }], ["n3", "llm", 420, h + 40]], ["n1.video>n2.video"]);
    const before = T.pos(); await T.change((g) => { g.nodes.find((n) => n.id === "n2").fields.frames = "8"; return g; });
    return { moved: T.moved(before), overlaps: T.overlaps(), x: byId("n3").x };
  });
  ok(r.moved === "n3" && !r.overlaps && r.x === 420, "a growing card pushes the card under it", r);

  // A card that grows pushes the note under it, and nothing else.
  r = await run(async () => {
    await T.load([["n1", "vupload", 0, 0], ["n2", "vframes", 420, 0, { frames: "2" }]], ["n1.video>n2.video"]);
    const h = byId("n2").el.offsetHeight;
    await T.load([["n1", "vupload", 0, 0], ["n2", "vframes", 420, 0, { frames: "2" }], ["n3", "comment", 420, h + 20, { text: "under the frames" }]], ["n1.video>n2.video"]);
    const before = T.pos(); await T.change((g) => { g.nodes.find((n) => n.id === "n2").fields.frames = "8"; return g; });
    return { grew: byId("n2").el.offsetHeight - h, moved: T.moved(before), overlaps: T.overlaps(), x: byId("n3").x, tidy: !!document.getElementById("dbtidy") };
  });
  ok(r.grew > 40 && r.moved === "n3" && !r.overlaps && r.x === 420 && !r.tidy, "a growing card pushes the note it would cover", r);

  // Apply a generated replacement at half zoom. Its neighbours and their notes must clear the actual new box.
  r = await run(async () => {
    await T.load([["n1", "text", 0, 0, { text: "a cat" }], ["n2", "llm", 270, 0], ["n3", "image", 670, 0],
      ["n4", "text", 0, 300], ["n5", "comment", 270, -130, { text: "check this step" }], ["n6", "text", 1800, 0]],
      ["n1.text>n2.prompt", "n2.text>n3.prompt"]);
    const before = T.field("n1", "text"), was = T.pos();
    const status = await T.change((g) => { g.nodes[0].fields.text = "A cyclist crosses the river in morning light. ".repeat(24); return g; });
    const field = () => T.field("n1", "text"), out = { status, before, after: field(), overlaps: T.overlaps(), back: T.backward(),
      note: byId("n5").x - byId("n2").x, stayed: byId("n6").x === 1800, steps: undoStack.length, tidy: !!document.getElementById("dbtidy") };
    document.getElementById("dbundo").click(); out.undone = !T.moved(was) && JSON.stringify(before) === JSON.stringify(field());
    document.getElementById("dbredo").click(); out.redone = JSON.stringify(out.after) === JSON.stringify(field());
    applyGraphData(JSON.parse(JSON.stringify(serializeGraph()))); out.reloaded = JSON.stringify(out.after) === JSON.stringify(field());
    return out;
  });
  ok(r.after.width > r.before.width && r.after.height > r.before.height && !r.after.overflow && r.after.complete, "the generated prompt fits", r);
  ok(!r.overlaps && !r.back && !r.note && r.stayed && r.tidy, "growth leaves forward wires, the note by its host and unrelated cards still", r);
  ok(r.steps === 1 && r.undone && r.redone && r.reloaded, "the fitted sizes and positions belong to the change and survive reload", r);

  r = await run(async () => {
    await T.load([["n1", "llm", 0, 0, { prompt: "early light", system: "caption" }]], []);
    const before = T.field("n1");
    await T.change((g) => {
      g.nodes[0].fields.prompt = "A cyclist crosses the river in morning light. ".repeat(21);
      g.nodes[0].fields.system = "Describe the scene as a landscape painting. ".repeat(18);
      return g;
    });
    const fitted = T.field("n1"), card = byId("n1");
    pushUndo(); card.x = 290; card.el.style.left = "290px"; save();
    card.el.querySelector('textarea[data-f="system"]').style.height = "112px";
    await T.until(() => card.sizes.system === 112);
    document.getElementById("dbundo").click();
    const undone = { x: byId("n1").x, prompt: T.field("n1"), system: T.field("n1", "system") };
    document.getElementById("dbredo").click();
    return { before, fitted, undone, redone: { x: byId("n1").x, prompt: T.field("n1"), system: T.field("n1", "system") } };
  });
  ok(r.undone.x === 290 && r.undone.system.height === 112 && JSON.stringify(r.undone.prompt) === JSON.stringify(r.before) &&
    r.redone.x === 290 && r.redone.system.height === 112 && JSON.stringify(r.redone.prompt) === JSON.stringify(r.fitted),
    "Undo and Redo separate the fitted prompt from a later move and manual system height", r);

  // A few pixels of deliberate overlap must not become a whole card buried under the new prompt.
  r = await run(async () => {
    const text = ["n1", "text", 0, 0, { text: "a cat" }];
    await T.load([text], []);
    const { offsetWidth: w, offsetHeight: h } = byId("n1").el;
    await T.load([text, ["n2", "text", 0, h - 4], ["n3", "comment", w - 4, 0, { text: "check this" }]], []);
    const before = T.overlaps();
    await T.change((g) => { g.nodes[0].fields.text = "The cat watches a hummingbird in the garden. ".repeat(26); return g; });
    return { before, after: T.overlaps(), stayed: byId("n1").x === 0 && byId("n1").y === 0 };
  });
  ok(r.before.includes("n1/n2") && r.before.includes("n1/n3") && !r.after && r.stayed,
    "growth clears a card and a note that just overlapped its edges", r);

  // Measure after connections collapse fields. Keep the hidden fallback and the note out of the sizing pass.
  r = await run(async () => {
    await T.load([["n1", "text", 0, 0, { text: "morning" }]], []);
    await T.change((g) => {
      const words = "A cyclist crosses a bridge before sunrise. ".repeat(18);
      g.nodes.push({ id: "n2", type: "llm", fields: { prompt: words, system: "First line\n".repeat(13) + "Last line" } },
        { id: "n3", type: "llm", fields: { prompt: words, system: "山と川と森".repeat(90) } },
        { id: "n4", type: "image", fields: { prompt: "dawn" } });
      g.links.push({ from: "n1.text", to: "n2.prompt" });
      return g;
    });
    return { hidden: T.field("n2"), lines: T.field("n2", "system"), prompt: T.field("n3"),
      system: T.field("n3", "system"), short: T.field("n4"), overlaps: T.overlaps(), back: T.backward() };
  });
  ok(!r.hidden.height && !r.hidden.saved[1] && !r.short.saved.some(Boolean), "hidden and short prompts are left alone", r);
  ok([r.lines, r.prompt, r.system].every(f => f.complete && !f.overflow && f.height === f.saved[1]) && !r.overlaps && !r.back,
    "new cards fit line breaks and multiple generated fields before the whole layout is measured", r);

  r = await run(async () => {
    await T.load([["n1", "text", 0, 0, { text: "start" }]], []);
    const width = T.field("n1", "text").width;
    await T.change((g) => { g.nodes[0].fields.text = "One short line\n".repeat(310) + "End"; return g; });
    return { width, after: T.field("n1", "text") };
  });
  ok(r.after.width === r.width && r.after.height === 4096 && r.after.complete && r.after.overflow > 0,
    "hundreds of short lines keep their original width and scroll without truncation at the safety limit", r);

  // Typing, paste, blur, rerender, a change to another field and loading a save must never fit someone's own draft.
  r = await run(async () => {
    await T.load([["n1", "llm", 0, 0]], []);
    const before = T.field("n1"), ta = byId("n1").el.querySelector('textarea[data-f="prompt"]');
    ta.focus();
    for (const inputType of ["insertText", "insertFromPaste"]) {
      ta.value += "A line of my own. ".repeat(60);
      ta.dispatchEvent(new InputEvent("input", { bubbles: true, inputType }));
    }
    ta.blur(); await T.sleep(60);
    const typed = T.field("n1");
    await T.change((g) => { g.nodes[0].fields.system = "Be concise."; return g; });
    const changed = T.field("n1");
    applyGraphData(JSON.parse(JSON.stringify(serializeGraph()))); await T.sleep(60);
    return { before, typed, changed, loaded: T.field("n1") };
  });
  ok([r.typed, r.changed, r.loaded].every(f => f.width === r.before.width && f.height === r.before.height &&
    f.overflow > 0 && f.complete && !f.saved.some(Boolean)), "typed and pasted prompts stay at their chosen size", r);

  // A deliberate resize during generation wins. Later manual edits to a fitted card must also stick.
  r = await run(async () => {
    await T.load([["n1", "text", 0, 0, { text: "draft" }]], []);
    __plan.delay = 300;
    T.start((g) => { g.nodes[0].fields.text = "A long new caption. ".repeat(70); return g; });
    const card = byId("n1");
    card.w = 370; card.sizes = { text: 140 }; rerenderNode(card);
    await T.done(); __plan.delay = 0;
    const field = () => T.field("n1", "text"), manual = field();
    await T.change((g) => { g.nodes[0].fields.text = "A different caption. ".repeat(80); return g; });
    const fitted = field(), ta = byId("n1").el.querySelector('textarea[data-f="text"]');
    ta.style.height = "120px"; await T.until(() => byId("n1").sizes.text === 120);
    ta.value += "New words".repeat(120); ta.dispatchEvent(new Event("input", { bubbles: true }));
    await T.sleep(60); const typed = field();
    return { manual, fitted, typed };
  });
  ok(r.manual.width === 370 && r.manual.height === 140 && r.manual.overflow > 0, "a manual resize during the request wins", r);
  ok(!r.fitted.overflow && r.typed.height === 120 && r.typed.width === r.fitted.width && r.typed.overflow > 0 && r.typed.complete,
    "a later rewrite fits, then a manual resize and more typing stay put", r);

  // A phone used to fit a tall generated card by shrinking the letters to a few pixels.
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  r = await run(async () => {
    await T.load([["n1", "image", 0, 0, { prompt: "morning" }]], []);
    scale = 1; panY = 8; panX = 10; applyWorld();
    document.getElementById("connecthint").hidden = false;
    const status = await T.change((g) => { g.nodes[0].fields.prompt = "Sunrise on an old stone bridge. ".repeat(74); return g; });
    const ta = byId("n1").el.querySelector('textarea[data-f="prompt"]'), rect = ta.getBoundingClientRect();
    return { status, field: T.field("n1"), pixels: parseFloat(getComputedStyle(ta).fontSize) * scale,
      visible: rect.left >= 0 && rect.right <= innerWidth && rect.top >= document.getElementById("connecthint").getBoundingClientRect().bottom &&
        rect.top + 80 < document.getElementById("describebar").getBoundingClientRect().top };
  });
  ok(!r.field.overflow && r.field.complete && r.pixels >= 12 && r.visible, "phone shows the beginning of the fitted prompt at reading size", r);

  r = await run(async () => {
    await T.load([["n1", "text", 0, 0]], []);
    scale = 1; panX = editor.clientWidth - byId("n1").el.offsetWidth - 8; panY = 110; applyWorld();
    await T.change((g) => { g.nodes[0].fields.text = "Early light\n".repeat(12) + "Dusk"; return g; });
    const box = byId("n1").el.querySelector('textarea[data-f="text"]').getBoundingClientRect();
    const controls = ["controlbar", "cornerpills", "sitelinks"].map(id => document.getElementById(id)).filter(el => el.offsetHeight);
    return { bottom: box.bottom, floor: Math.min(...controls.map(el => el.getBoundingClientRect().top)), field: T.field("n1", "text") };
  });
  ok(!r.field.overflow && r.bottom <= r.floor + 1, "phone keeps the last line and resize handle above floating controls", r);

  r = await run(async () => {
    await T.chain(); fitView();
    const before = scale;
    await T.change((g) => { g.nodes[0].fields.text = "The bridge crosses a narrow river. ".repeat(24); return g; });
    const box = byId("n1").el.querySelector('textarea[data-f="text"]');
    return { before, pixels: parseFloat(getComputedStyle(box).fontSize) * scale, field: T.field("n1", "text") };
  });
  await send("Emulation.clearDeviceMetricsOverride");
  ok(r.before < .5 && r.pixels >= 12 && !r.field.overflow, "a phone overview was already zoomed out before Apply", r);

  r = await run(async () => {
    await T.load([["n1", "text", 0, 0]], []);
    __plan.delay = 300;
    T.start((g) => { g.nodes[0].fields.text = "A long new caption. ".repeat(70); return g; });
    scale = .35; panX = 100; panY = 100; applyWorld();
    const view = T.view();
    await T.done(); __plan.delay = 0;
    return { view, after: T.view(), field: T.field("n1", "text") };
  });
  ok(!r.field.overflow && String(r.view) === String(r.after), "a zoom chosen during a rewrite takes precedence over automatic framing", r);

  // On a panned canvas keep a visible field readable without jumping to a rewrite across the canvas.
  r = await run(async () => {
    await T.load([["n1", "text", 0, 0], ["n2", "llm", 2500, 0]], []);
    scale = 1; panX = editor.clientWidth - byId("n1").el.offsetWidth - 8; panY = 120; applyWorld();
    await T.change((g) => { g.nodes[0].fields.text = "A bridge at sunrise. ".repeat(32); return g; });
    const end = byId("n1").el.getBoundingClientRect().right, margin = editor.getBoundingClientRect().right - end, before = T.view();
    await T.change((g) => { g.nodes[1].fields.prompt = "Fog drifts over the valley. ".repeat(40); return g; });
    return { margin, before, after: T.view(), offscreen: T.field("n2") };
  });
  ok(r.margin >= 0 && r.margin <= 24 && r.before[2] === 1 && !r.offscreen.overflow && String(r.before) === String(r.after),
    "a visible prompt clears the edge at the same zoom and a distant rewrite leaves the camera alone", r);

  // A removed card moves nothing, and its paid result comes back with Undo.
  r = await run(async () => {
    await T.chain(); byId("n3").out = { image: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" };
    const before = T.pos(); await T.change((g) => { g.nodes = g.nodes.filter((n) => n.id !== "n3"); g.links.pop(); return g; });
    const out = { moved: T.moved(before), cards: graph.nodes.length };
    undo(); out.result = !!byId("n3")?.out.image;
    redo(); out.redone = graph.nodes.length; undo(); out.again = !!byId("n3")?.out.image; return out;
  });
  ok(r.moved === "" && r.cards === 3 && r.result, "removing a card moves nothing and Undo restores its result", r);
  ok(r.redone === 3 && r.again, "Redo and a second Undo still bring the removed card's result back", r);

  // So does the result of a card the change added, run afterwards.
  r = await run(async (edit) => {
    await T.chain(); await T.change(edit); byId("n9").out = { text: "paid" };
    undo(); redo(); return byId("n9")?.out.text;
  }, append);
  ok(r === "paid", "Undo and Redo bring back the result of an added card", r);

  // A piled canvas is arranged in full, around the card the user was looking at.
  const piled = () => T.load([["n1", "text", 0, 1200, { text: "a cat" }], ["n2", "llm", 700, 0], ["n3", "image", 760, 60], ["n4", "comment", 700, -130, { text: "note" }]],
    ["n1.text>n2.prompt", "n2.text>n3.prompt"]);
  r = await run(async (load, edit) => {
    await load(); const c = byId("n2"); scale = .5; panX = editor.clientWidth / 2 - (c.x + c.el.offsetWidth / 2) * scale; panY = editor.clientHeight / 2 - (c.y + c.el.offsetHeight / 2) * scale; applyWorld();
    const before = T.pos(), seen = T.screen("n2"), note = [before.n4[0] - before.n2[0], before.n4[1] - before.n2[1]];
    await T.change(edit);
    const out = { seen, now: T.screen("n2"), overlaps: T.overlaps(), back: T.backward(), note, noteAfter: [byId("n4").x - byId("n2").x, byId("n4").y - byId("n2").y], tidy: !!document.getElementById("dbtidy") };
    undo(); out.undone = JSON.stringify(T.pos()) === JSON.stringify(before); return out;
  }, piled, append);
  ok(!r.overlaps && !r.back && !r.tidy && r.undone, "a piled canvas gets the full arrangement, with one Undo", r);
  ok(Math.abs(r.now[0] - r.seen[0]) <= 2 && Math.abs(r.now[1] - r.seen[1]) <= 2, "the card in the middle of the view keeps its place on screen", r);
  ok(Math.abs(r.noteAfter[0] - r.note[0]) <= 1 && Math.abs(r.noteAfter[1] - r.note[1]) <= 1, "a note stays where it was beside its card", r);

  // Tidy layout runs the full arrangement, and one Undo takes back only that.
  r = await run(async (edit) => {
    await T.load([["n1", "text", 0, 0, { text: "a cat" }], ["n2", "llm", 700, 500], ["n3", "image", 1500, -200]], ["n1.text>n2.prompt", "n2.text>n3.prompt"]);
    await T.change(edit); const kept = T.pos(), n = undoStack.length;
    document.getElementById("dbtidy").focus(); document.getElementById("dbtidy").click(); await T.sleep(100); await T.settled();
    const out = { moved: T.moved(kept), steps: undoStack.length - n, overlaps: T.overlaps(), back: T.backward(), button: !!document.getElementById("dbtidy"), focus: document.activeElement?.id, fits: T.allSeen() };
    const tidied = JSON.stringify(T.pos()), chip = (i) => document.querySelector(`#describeversions [data-ver="${i}"]`);
    chip(0).click(); chip(1).click(); await T.sleep(60); out.version = JSON.stringify(T.pos()) === tidied;
    undo(); out.undone = JSON.stringify(T.pos()) === JSON.stringify(kept);   // the version jumps add no undo step
    undo(); out.current = chip(0).classList.contains("cur"); out.cards = graph.nodes.length;
    chip(1).click(); await T.sleep(60); out.again = graph.nodes.length; return out;
  }, append);
  ok(r.moved && r.steps === 1 && !r.overlaps && !r.back && !r.button && r.focus === "describego", "Tidy layout arranges everything in one undo step", r);
  ok(r.version, "the current version keeps the tidied positions", r);
  ok(r.undone, "one Undo takes back only Tidy layout", r);
  ok(r.current && r.cards === 3 && r.again === 4, "after Undo the version strip shows what is on the canvas, and v1 can be chosen again", r);

  // A short edit or wire change never moves the camera, however far away the changed card is.
  r = await run(async () => {
    await T.chain(); scale = 1; panX = -700; panY = 200; applyWorld(); const view = T.view();
    await T.change((g) => { g.nodes.find((n) => n.id === "n1").fields.text = "a dog"; return g; });
    const set = T.view(); await T.change((g) => { g.links.pop(); return g; });
    return { view: view.join(), set: set.join(), cut: T.view().join() };
  });
  ok(r.set === r.view && r.cut === r.view, "settings and wire changes leave the camera alone", r);

  // A whole graph that was in view stays in view: here showing only the new card would push the first one off.
  r = await run(async () => {
    await T.load([["n1", "text", 0, 0, { text: "a" }], ...[2, 3, 4, 5].map((i) => ["n" + i, "llm", (i - 1) * 420, 0])], [1, 2, 3, 4].map((i) => `n${i}.text>n${i + 1}.prompt`)); fitView();
    const was = T.allSeen(); await T.change((g) => { g.nodes.push({ id: "n9", type: "llm", fields: {} }); g.links.push({ from: "n5.text", to: "n9.prompt" }); return g; });
    return { was, is: T.allSeen(), overlaps: T.overlaps() };
  });
  ok(r.was && r.is && !r.overlaps, "a graph that fitted the view still fits", r);

  // Moving a card, panning and zooming while the model plans are all kept.
  r = await run(async (edit) => {
    await T.chain(); __plan.delay = 500; T.start(edit); await T.sleep(150);
    byId("n1").y = 300; byId("n1").el.style.top = "300px"; panX = -40; panY = 111; scale = .35; applyWorld();
    const status = await T.done(), out = { status, y: byId("n1").y, view: T.view(), cards: graph.nodes.length };
    await T.chain(); T.start(edit); await T.sleep(150); byId("n1").fields.text = "a dog";
    out.refused = await T.done(); out.left = graph.nodes.length; __plan.delay = 0; return out;
  }, append);
  ok(/^✓ /.test(r.status) && r.cards === 5 && r.y === 300, "moving a card while the model plans keeps the plan and the new place", r);
  ok(r.view.join() === "-40,111,0.35", "pan and zoom done while waiting are kept", r);
  ok(/changed while editing/.test(r.refused) && !/Stopped/.test(r.refused) && r.left === 4, "a real edit while the model plans says why nothing was applied", r);

  // A card grabbed during the glide stays under the pointer; the others finish.
  r = await run(async (load, edit) => {
    await load(); scale = .6; panX = 300; panY = 250; applyWorld(); await T.glide(edit);
    const off = (n) => Math.hypot(...n.el._glide || [0, 0]), card = graph.nodes.filter((n) => n.type !== "comment").sort((a, b) => off(b) - off(a))[0];
    const at = () => { const c = card.el.getBoundingClientRect(); return [c.left, c.top]; };
    const out = { gliding: off(card), start: at() }, grip = { pointerId: 7, button: 0, bubbles: true };
    const [x, y] = [out.start[0] + 20, out.start[1] + 10], point = (type, target, dx, dy) => target.dispatchEvent(new PointerEvent(type, { ...grip, clientX: x + dx, clientY: y + dy }));
    point("pointerdown", card.el.querySelector("header"), 0, 0);
    await T.sleep(500); out.held = at();
    point("pointermove", window, 60, 40); point("pointerup", window, 60, 40);
    await T.settled(); out.end = at();
    return out;
  }, piled, append);
  ok(r.gliding > 20, "cards glide to their new places", r);
  ok(Math.abs(r.held[0] - r.start[0]) < 1 && Math.abs(r.held[1] - r.start[1]) < 1, "a grabbed card does not slide out from under the pointer", r);
  ok(Math.abs(r.end[0] - r.held[0] - 60) < 8 && Math.abs(r.end[1] - r.held[1] - 40) < 8, "dragging it moves it by the drag", r);

  // A click, a second finger or an Undo after a drag never leaves a gliding card partway.
  r = await run(async (load, edit) => {
    const out = {};
    for (const how of ["click", "pinch", "drag"]) {
      await load(); scale = .6; panX = 300; panY = 250; applyWorld(); await T.glide(edit);
      const off = (n) => Math.hypot(...n.el._glide || [0, 0]), card = graph.nodes.filter((n) => n.type !== "comment").sort((a, b) => off(b) - off(a))[0];
      const dest = [card.x, card.y], head = card.el.querySelector("header"), box = head.getBoundingClientRect(), gliding = off(card);
      const point = (type, target, d) => target.dispatchEvent(new PointerEvent(type, { pointerId: 7, button: 0, bubbles: true, clientX: box.left + 20 + d, clientY: box.top + 8 + d }));
      point("pointerdown", head, 0);
      if (how === "click") point("pointerup", window, 0);
      if (how === "pinch") { cancelNodeGest(); }
      if (how === "drag") { point("pointermove", window, 80); point("pointerup", window, 80); undo(); }
      await T.sleep(400); await T.settled();
      const now = byId(card.id);
      out[how] = { gliding: Math.round(gliding), off: Math.round(Math.hypot(now.x - dest[0], now.y - dest[1])), drawn: Math.round(Math.hypot(parseFloat(now.el.style.left) - dest[0], parseFloat(now.el.style.top) - dest[1])) };
    }
    return out;
  }, piled, append);
  for (const [how, what] of [["click", "a click on a gliding card"], ["pinch", "a second finger on a gliding card"], ["drag", "Undo after dragging a gliding card"]])
    ok(r[how].gliding > 20 && r[how].off === 0 && r[how].drawn === 0, what + " leaves it at its destination", r[how]);

  // Cards that only touch at an edge are not a pile: the hand-made canvas stays.
  r = await run(async (edit) => {
    const links = ["n1.text>n2.prompt", "n2.text>n3.prompt"], at = (y) => T.load([["n1", "text", 0, 0, { text: "a cat" }], ["n2", "llm", 420, 0], ["n3", "image", 840, 0], ["n5", "text", 0, y]], links);
    await at(900); await at(byId("n1").el.offsetHeight - 30);
    const before = T.pos(), was = T.overlaps(); await T.change(edit);
    return { was, moved: T.moved(before), tidy: !!document.getElementById("dbtidy") };
  }, append);
  ok(r.was === "n1/n5" && r.moved === "" && r.tidy, "a slight overlap does not rearrange the canvas", r);

  // A new card stays in its column when the nearest free spot would put its wire behind a card.
  r = await run(async () => {
    const nodes = (y) => [["n1", "text", 0, 0, { text: "a" }], ["n2", "llm", 420, -y], ["n3", "llm", 420, 60]], links = [2, 3].map((i) => `n1.text>n${i}.prompt`);
    await T.load(nodes(900), links); const h = byId("n3").el.offsetHeight; await T.load(nodes(h + 40), links);
    const before = T.pos(); await T.change((g) => { g.nodes.push({ id: "n9", type: "llm", fields: {} }); g.links.push({ from: "n1.text", to: "n9.prompt" }); return g; });
    return { moved: T.moved(before), at: T.pos().n9, overlaps: T.overlaps() };
  });
  ok(r.moved === "" && r.at[0] < 420 && r.at[1] > 60 && !r.overlaps, "a new card is not seated where its own wire runs behind a card", r);

  // A Yes/No branching Decide card survives a change.
  r = await run(async () => {
    await T.load([["n1", "text", 0, 0, { text: "a fridge" }], ["n2", "decide", 420, 0, { mode: "yesno", branch: true, question: "q" }], ["n3", "llm", 840, 0]], ["n1.text>n2.text", "n2.yes>n3.prompt"]);
    const wired = graph.links.length, status = await T.change((g) => { g.nodes.find((n) => n.id === "n1").fields.text = "a kettle"; return g; });
    return { status, wired, links: graph.links.map((l) => l.from.port).join(), branch: byId("n2").fields.branch, text: byId("n1").fields.text };
  });
  ok(/^✓ /.test(r.status) && r.text === "a kettle" && r.branch === true && r.links === "text,yes", "a change on a branching workflow applies and keeps the branch", r);

  // A shared texture drawn while the model plans is not an edit, and the picture stays.
  r = await run(async (edit) => {
    const picture = "data:image/gif;base64,R0lGODlhAQABAAAAACw=";
    await T.load([["n1", "upload", 0, 0, { texture: { v: 1, a: 50, b: 120, mix: .5, seed: 3, size: 256 } }], ["n2", "llm", 420, 0]], []);
    __plan.delay = 400; T.start((g) => { g.nodes.push({ id: "n9", type: "llm", fields: {} }); return g; });
    byId("n1").fields.image = picture;
    const status = await T.done(); __plan.delay = 0; return { status, kept: byId("n1").fields.image === picture, cards: graph.nodes.length };
  });
  ok(/^✓ /.test(r.status) && r.kept && r.cards === 3, "a texture drawn while the model plans neither refuses the change nor is lost", r);

  // A change that arrives during a drag waits for the card to be let go.
  r = await run(async (edit) => {
    await T.chain(); __plan.delay = 200; T.start(edit);
    const card = byId("n1"), box = card.el.querySelector("header").getBoundingClientRect();
    const point = (type, target, d) => target.dispatchEvent(new PointerEvent(type, { pointerId: 7, button: 0, bubbles: true, clientX: box.left + 20 + d, clientY: box.top + 8 + d }));
    point("pointerdown", card.el.querySelector("header"), 0); point("pointermove", window, 40);
    await T.sleep(800); const early = graph.nodes.length;
    point("pointermove", window, 100); point("pointerup", window, 100);
    const status = await T.done(); __plan.delay = 0; return { status, early, cards: graph.nodes.length, x: byId("n1").x };
  }, append);
  ok(/^✓ /.test(r.status) && r.early === 4 && r.cards === 5 && r.x > 180, "a drag under way when the reply lands finishes first", r);

  // In another language the button reads as before afterwards, and the recap names cards by the titles on them.
  r = await run(async () => {
    await T.load([["n1", "upload", 0, 0], ["n2", "vision", 420, 0]], []);
    await new Promise((done, stop) => document.head.append(Object.assign(document.createElement("script"), { src: i18nFile("de"), onload: done, onerror: stop })));
    LANG = "de";
    const status = await T.change((g) => { g.nodes.push({ id: "n9", type: "tts", fields: {} }); g.links.push({ from: "n2.text", to: "n9.prompt" }); return g; });
    const added = { status, button: document.getElementById("describego").textContent };
    added.removed = await T.change((g) => { g.nodes = g.nodes.filter((n) => n.id !== "n1"); return g; });
    LANG = "en"; return added;
  });
  ok(r.button === "✦ Anwenden", "Apply stays translated after a change", r.button);
  ok(r.status.startsWith("✓ Sprache hinzugefügt") && r.removed.startsWith("✓ Bildeingabe entfernt"), "the recap names cards by their titles", r);

  ok(!problems.length, "page errors", problems);
} finally {
  socket?.close(); proc.kill("SIGKILL"); server.closeAllConnections(); server.close();
  await new Promise((r) => setTimeout(r, 200)); rmSync(profile, { recursive: true, force: true });
}
console.log(failed ? `✗ check-describe-layout: ${failed} failed` : `✓ check-describe-layout: ${passed} checks`);
process.exit(failed ? 1 : 0);
