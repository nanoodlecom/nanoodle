#!/usr/bin/env node
/**
 * The 3D model step, for every kind of model the catalog lists: what a finished job returned is kept and can be wired on,
 * whether or not there is a mesh in it.
 * Runs the real editor in Chrome against a saved copy of the 3D model list, each graph twice on the built-in senders and
 * twice on the bundled library, and looks at what it sends. No key, no paid call: every reply is written here.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { inAllLanguages } from "./lib/editor-i18n.mjs";

const ROOT = resolve(import.meta.dirname, "..");
let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ 3d-steps: " + m); } };

for (const line of ["The 3D job finished, but nanoodle found no file or report in the reply.", "{node} did not return “{port}”. Change its settings or remove that wire."])
  ok(inAllLanguages(line), "translated: " + line);

const chrome = process.env.NANOODLE_CHROMIUM || process.env.NANOODLE_CHROME ||
  ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => existsSync(p));
if (!chrome) console.log("⊘ check-3d-steps: no Chrome, so only the translations were checked");
else await browser();
console.log(failed ? `✗ check-3d-steps: ${failed} failed` : `✓ check-3d-steps: ${passed} checks`);
process.exit(failed ? 1 : 0);

// Runs in the page before anything else: canned NanoGPT replies, and every paid request kept for a look.
function stub(models) {
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "offline-key"); localStorage.setItem("njs_engine", "0");
  const PIC = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", cdn = "https://files.example.test/";
  window.PIC = "data:image/png;base64," + PIC;
  const file = (label, name, contentType) => ({ label, url: /^\//.test(name) ? name : cdn + name, ...(contentType ? { contentType } : {}) });
  window.outputs = {   // what each model's finished job says; any other returns one mesh
    "meshy/print/analyze": { kind: "json", report: { watertight: false, holes: 2 } },
    "meshy/relief": { kind: "3d", model3d_assets: [file("Height map", "height.png", "image/png")] },
    "microsoft/moge-3": { kind: "3d", format: "glb", model_url: cdn + "scene.glb", model3d_assets: [file("Depth map", "depth.png", "image/png"), file("Normal map", "normal.png"), file("Point cloud", "cloud.ply")] },
  };
  const lists = {
    "/api/v1/models": [{ id: "t/chat", name: "chat", architecture: { input_modalities: ["text"], output_modalities: ["text"] }, pricing: { prompt: 1, completion: 1 } }],
    "/api/v1/image-models": [{ id: "t/edit", name: "edit", capabilities: { image_generation: true, image_to_image: true }, architecture: { input_modalities: ["text", "image"], output_modalities: ["image"] }, pricing: { per_image: { "1024x1024": 0.01 } }, supported_parameters: { resolutions: ["1024x1024"], max_input_images: 4 } }],
    "/api/v1/video-models": [{ id: "t/video", name: "video", capabilities: { video_generation: true, text_to_video: true }, pricing: { per_second: 0.01 }, supported_parameters: { parameters: {} } }],
    "/api/v1/3d-models": models,
  };
  const real = window.fetch, json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
  const bytes = (b64, type) => new Response(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), { headers: { "Content-Type": type } });
  window.posts = []; window.refuse = 0;
  window.fetch = async (input, opt = {}) => {
    const u = new URL(String(input.url || input), location.href);
    if (u.origin === location.origin || /^(blob|data):/.test(u.protocol)) return real(input, opt);
    if (u.href.startsWith(cdn) && /\.png$/.test(u.pathname)) return bytes(PIC, "image/png");
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Failed to fetch");
    if (u.pathname === "/api/v1/content/height") return window.refuse-- > 0 ? new Response("later", { status: 503 }) : bytes(PIC, "image/png");
    if ((opt.method || "GET") === "GET") {
      if (!u.pathname.startsWith("/api/video/status")) return json({ data: lists[u.pathname] || [] });
      const model = window.jobs[u.searchParams.get("requestId")];
      return json({ data: { status: "COMPLETED", output: window.outputs[model] || { kind: "3d", format: "glb", model_url: cdn + "mesh.glb" } } });
    }
    if (!/generate-video|images\//.test(u.pathname)) return json({});
    const body = JSON.parse(opt.body); window.posts.push(body);
    if (!/generate-video/.test(u.pathname)) return json({ data: [{ b64_json: PIC }], cost: 0 });
    const runId = "job" + Math.random(); (window.jobs ||= {})[runId] = body.model;
    return json({ runId, status: "pending", cost: 0 });
  };
  const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms >= 2000 && ms <= 6000 ? 20 : ms, ...a);   // no waiting between polls
  // cases: { id: [type, fields, { port: "photo" | "mesh" | "step.port" }] }
  window.loadSteps = (cases) => {
    const nodes = [], links = [];
    Object.entries(cases).forEach(([id, [type, fields, wires]], i) => {
      nodes.push({ id, type, x: 900, y: 600 * i, fields });
      Object.entries(wires || {}).forEach(([port, from], j) => {
        let [node, out] = from.split(".");
        if (!out) {
          node = id + "_" + port; out = from === "mesh" ? "model" : from === "words" ? "text" : "image";
          nodes.push({ id: node, type: { model: "mupload", text: "text", image: "upload" }[out], x: 100 + 200 * j, y: 600 * i,
            fields: out === "model" ? { model: "data:model/gltf-binary;base64,Z2xURgIAAAA=" } : out === "text" ? { text: from } : { image: PIC_ + "#" + id + "." + port } });
        }
        links.push({ id: node + "_" + port + "_" + id, from: { node, port: out }, to: { node: id, port } });
      });
    });
    applyGraphData({ v: 1, nodes, links });
  };
  window.playSteps = async (ids, engine) => {
    localStorage.setItem("njs_engine", engine); window.posts.length = 0;
    await runGroup(ids);
    return { posts: window.posts, cards: Object.fromEntries(graph.nodes.map((n) => [n.id, { status: n.el.dataset.status, error: n.el.dataset.status === "error" ? n.el.querySelector(".err").textContent : "", text: n.el.querySelector(".result").textContent, pictures: n.el.querySelectorAll(".result img").length, out: n.out || {} }])) };
  };
  window.shownPorts = (id, dir) => [...byId(id).el.querySelectorAll(`.port[data-dir="${dir}"]:not(.disabled)`)].map((p) => p.dataset.port).join();
}

async function browser() {
  const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp" };
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname, file = resolve(ROOT, "." + (path === "/" ? "/index.html" : path));
    if (!file.startsWith(ROOT + sep) || path === "/sw.js") return res.writeHead(404).end();
    try { const body = readFileSync(file); res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream" }).end(body); } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = "http://localhost:" + server.address().port, profile = mkdtempSync(join(tmpdir(), "nanoodle-3d-steps-"));
  const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--password-store=basic", "--use-mock-keychain", "--window-size=1366,900",
    "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  let socket;
  try {
    const port = await new Promise((yes, no) => {
      let log = ""; const timer = setTimeout(() => no(new Error("Chrome did not start")), 60000);
      proc.once("error", no); proc.once("exit", () => no(new Error("Chrome exited: " + log.slice(-500))));
      proc.stderr.on("data", (d) => { log += d; const m = log.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/); if (m) { clearTimeout(timer); yes(m[1]); } });
    });
    socket = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page").webSocketDebuggerUrl);
    await new Promise((yes, no) => { socket.addEventListener("open", yes); socket.addEventListener("error", no); });
    let seq = 0; const waiting = new Map();
    const send = (method, params = {}) => new Promise((r) => { waiting.set(++seq, r); socket.send(JSON.stringify({ id: seq, method, params })); });
    socket.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
      if (m.method === "Page.javascriptDialogOpening") send("Page.handleJavaScriptDialog", { accept: true });   // the editor asks before it is left
    });
    const run = async (expression) => {
      const { result: r, error } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (error || r.exceptionDetails) throw new Error((error?.message || r.exceptionDetails.exception?.description || r.exceptionDetails.text) + "\n" + expression.slice(0, 400));
      return r.result.value;
    };
    const until = async (expression, ms = 60000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 60))) if (await run(expression).catch(() => false)) return; throw new Error("Timed out: " + expression); };
    const models = JSON.parse(readFileSync(join(ROOT, "scripts/fixtures/model3d-steps-20261225.json"), "utf8"));
    await send("Runtime.enable"); await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `const PIC_ = ${JSON.stringify("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")}; (${stub})(${JSON.stringify(models)});` });
    await send("Page.navigate", { url: origin + "/" });
    await until("typeof catalogs !== 'undefined' && ['chat','image','video'].every((k) => catalogs[k]?.length) && !!loadNjsEngine()");
    await run("ensureModel3dCatalog(), 0"); await until("catalogs.model3d?.length > 0 && !!window.NanoodleEngine");
    const load = (cases) => run(`loadSteps(${JSON.stringify(cases)}), 0`);
    // Each graph four times in this page. Runs 3 and 4 use the bundled library for the steps it covers.
    const four = async (cases, ids, look) => { await load(cases); for (const [i, engine] of ["0", "0", "1", "1"].entries()) look(await run(`playSteps(${JSON.stringify(ids)}, "${engine}")`), ` (run ${i + 1})`, i); };

    // What a finished job returned.
    const step = (model, wires, modelOpts) => ["model3d", { model, ...(modelOpts ? { modelOpts } : {}) }, wires];
    await load({ mesh: step("tripo3d/v2.5"), scene: step("microsoft/moge-3"), relief: step("meshy/relief"), report: step("meshy/print/analyze") });
    for (const [id, want] of Object.entries({ mesh: "model", scene: "model,depth,normals,mask,points,assets,text", relief: "model,depth,assets", report: "text" }))
      ok(await run(`shownPorts("${id}", "out")`) === want, `the ${id} step shows the outputs its model returns: ${await run(`shownPorts("${id}", "out")`)}`);
    await four({ mesh: step("tripo3d/v2.5", { image: "photo" }) }, ["mesh"], ({ posts, cards }, at) =>
      ok(posts.length === 1 && JSON.stringify(cards.mesh.out) === '{"model":"https://files.example.test/mesh.glb"}', "a mesh is kept as its link, with nothing beside it" + at + JSON.stringify(cards.mesh)));
    await four({ report: step("meshy/print/analyze", { model: "mesh" }) }, ["report"], ({ posts, cards: { report } }, at) =>
      ok(posts.length === 1 && report.status === "done" && /"holes": 2/.test(report.out.text) && !report.out.model && /watertight/.test(report.text), "a report is a result, and it is shown" + at + JSON.stringify(report)));
    await four({ relief: step("meshy/relief", { image: "photo" }, { should_generate_model: false }) }, ["relief"], ({ posts, cards: { relief } }, at) =>
      ok(posts.length === 1 && relief.status === "done" && /^data:image\/png/.test(relief.out.depth) && !relief.out.model && relief.pictures === 1, "a height map without a mesh is a result, and it is shown" + at + JSON.stringify(relief)));
    await four({ scene: step("microsoft/moge-3", { image: "photo" }), use: ["edit", { model: "t/edit", prompt: "use" }, { image: "scene.depth" }] }, ["use"], ({ posts, cards: { scene, use } }, at, i) => {   // the paid 3D job is kept, so later runs only repeat the picture
      ok(posts.length === (i ? 1 : 2) && use.status === "done" && JSON.stringify(posts.at(-1)).includes("data:image/png;base64,iVBOR"), "a depth map goes on to a picture step" + at + JSON.stringify(use));
      ok(scene.out.model.endsWith("scene.glb") && scene.out.points.endsWith("cloud.ply") && scene.out.normals && !scene.out.mask && JSON.parse(scene.out.assets).length === 3, "every file is on its own port" + at + JSON.stringify(scene.out));
    });
    await four({ scene: step("microsoft/moge-3", { image: "photo" }), use: ["edit", { model: "t/edit", prompt: "use" }, { image: "scene.mask" }] }, ["use"], ({ posts, cards: { use } }, at, i) =>
      ok(posts.length === (i ? 0 : 1) && /did not return “mask”/.test(use.error), "a step that needs a file the job left out is not paid for" + at + use.error));
    await run(`outputs["meshy/relief"] = { kind: "3d", model3d_assets: [{ label: "Height map", url: "/api/v1/content/height" }] }, 0`);
    await load({ relief: step("meshy/relief", { image: "photo" }) });
    await run("refuse = 99, 0"); let got = await run(`playSteps(["relief"], "0")`);
    ok(got.posts.length === 1 && got.cards.relief.status === "error", "a file that can't be collected is an error: " + JSON.stringify(got.cards.relief));
    await run("refuse = 0"); got = await run(`playSteps(["relief"], "0")`);
    ok(got.posts.length === 0 && /^data:image\/png/.test(got.cards.relief.out.depth), "Run again collects it without paying again: " + JSON.stringify(got));
    await run(`outputs["meshy/relief"] = { kind: "3d" }, 0`); await load({ relief: step("meshy/relief", { image: "photo" }, { size_mm: 90 }) }); got = await run(`playSteps(["relief"], "0")`);
    ok(/nanoodle found no file or report/.test(got.cards.relief.error), "an empty reply is still an error: " + got.cards.relief.error);
  } catch (e) { ok(false, e.message); }
  finally { socket?.close(); proc.kill("SIGKILL"); server.close(); await new Promise((r) => proc.exitCode != null || proc.signalCode ? r() : proc.once("exit", r)); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); }
}
