#!/usr/bin/env node
/**
 * The 3D model step, for every kind of model the catalog lists: what a finished job returned is kept and can be wired on,
 * whether or not there is a mesh in it, every wired picture is sent under the name the model lists,
 * every list setting can be set, a step that feeds Render 3D or Slice 3D asks for a file they can open, and a 3D file too large
 * to send is said to be the problem and can be given as a public link. FBX, OBJ and STL files from the computer are sent as they are, and refused before the run where nothing opens them.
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

const unreadLink = "This page can’t read the 3D file behind this link. Save the file, then upload it in a 3D input.";
for (const line of ["back view", "left view", "right view", "top view", "bottom view", "left front view", "right front view", "texture picture", "style picture", "mask picture",
  "Connect the {side} too. This model takes the views in a fixed order.", "This model takes a 3D file or several pictures, not both. Remove one of them.",
  "one per line, or a JSON list", "There is a mistake in the JSON of “{setting}”.",
  "This step will export GLB, because {node} can’t open other formats.", "{format} file ready. The preview opens GLB only. Save the file to open it in a 3D program.",
  "This 3D file is {format}, and this step opens {opens}. Use a GLB file, or set the step that made it to export GLB.",
  "This 3D file is too large to send: {size} MB, and the limit is about 3 MB. Use a smaller file, or give the 3D input a public link to it.", "The link to the 3D file must start with https://",
  "This file is {size} MB. A paid 3D step can take about 3 MB from your browser. For this one, paste a public link instead.",
  "Quads make this an FBX file, which {node} can’t open. Turn quads off.", "This model makes a {format} file, which {node} can’t open. Pick another model.", "Meshy N1 paints from a picture. Connect one, or pick another texture model.",
  unreadLink, "The colors of this OBJ are in another file, so they get lost.",
  "This 3D file is {format}, and {node} takes {opens}. Save it as GLB, or convert it with a 3D model step first.", "Choose a GLB, glTF, PLY, FBX, OBJ or STL file",
  "The 3D job finished, but nanoodle found no file or report in the reply.", "{node} did not return “{port}”. Change its settings or remove that wire.",
  "Connect the front view to “image” too. The other views can’t be sent without it.", "{node} can’t open the file this step made. Run this step again to export GLB.",
  "nanoodle couldn’t download these files from {node}: {files}. Run again to retry only the download. You don’t pay twice.",
  "Still missing {files}. Run retries the download. Rerun all buys a new model."])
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
    "tripo3d/convert": { kind: "3d", format: "fbx", model_url: cdn + "fbx/download?id=1" }, "hyper3d/rigging": { kind: "3d", format: "fbx", model_url: cdn + "fbx/rig.fbx" },
    "microsoft/moge-3": { kind: "3d", format: "glb", model_url: cdn + "scene.glb", model3d_assets: [file("Textured GLB", "scene.glb"), file("Colored point cloud PLY", "cloud.ply"), file("Colorized depth PNG", "depth.png"), file("Surface normals PNG", "normal.png")] },   // the names of a live reply, 2026-12-25, without its "Validity mask PNG": that port stays empty here
  };
  const lists = {
    "/api/v1/models": [{ id: "t/chat", name: "chat", architecture: { input_modalities: ["text"], output_modalities: ["text"] }, pricing: { prompt: 1, completion: 1 } }],
    "/api/v1/image-models": [{ id: "t/edit", name: "edit", capabilities: { image_generation: true, image_to_image: true }, architecture: { input_modalities: ["text", "image"], output_modalities: ["image"] }, pricing: { per_image: { "1024x1024": 0.01 } }, supported_parameters: { resolutions: ["1024x1024"], max_input_images: 4, max_output_images: 3 } }],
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
    if (u.href === cdn + "scene.glb") return bytes("Z2xURgIAAAA=", "model/gltf-binary");
    if (u.href.startsWith(cdn + "back/")) return new Response(window.meshes[u.pathname.slice(6)]);
    if (u.href.startsWith(cdn + "fbx/")) return new Response("Kaydara FBX Binary  \\x00");
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Failed to fetch");
    if (u.pathname === "/api/v1/content/height") {
      if (window.heightWait) { window.downloads++; await window.heightWait; }
      return window.refuse-- > 0 ? new Response("later", { status: 503 }) : bytes(PIC, "image/png");
    }
    if ((opt.method || "GET") === "GET") {
      if (/3d-models/.test(u.pathname) && window.listLate) await window.listLate;
      if (!u.pathname.startsWith("/api/video/status")) return json({ data: lists[u.pathname] || [] });
      const model = window.jobs[u.searchParams.get("requestId")];
      return json({ data: { status: "COMPLETED", output: window.outputs[model] || { kind: "3d", format: "glb", model_url: cdn + "mesh.glb" } } });
    }
    if (!/generate-video|images\//.test(u.pathname)) return json({});
    const body = JSON.parse(opt.body); window.posts.push(body);
    if (!/generate-video/.test(u.pathname)) return json({ data: Array(body.n || 1).fill({ b64_json: PIC }), cost: 0 });
    const runId = "job" + Math.random(); (window.jobs ||= {})[runId] = body.model;
    return json({ runId, status: "pending", cost: 0 });
  };
  const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms >= 2000 && ms <= 6000 ? 20 : ms, ...a);   // no waiting between polls
  const withDeadline = async (label, work) => {
    let timer;
    const timeout = new Promise((_, reject) => { timer = later(() => reject(new Error("Timed out waiting for " + label)), 8000); });
    try { return await Promise.race([work, timeout]); }
    finally { clearTimeout(timer); }
  };
  // The button can return before downloadUrl has read the blob. Keep the hook through the
  // actual click and start reading the saved bytes before the editor revokes the URL.
  window.captureDownload = async (label, start) => {
    const proto = HTMLAnchorElement.prototype, own = Object.hasOwn(proto, "click"), click = proto.click, names = [];
    try {
      const body = new Promise((resolve) => {
        proto.click = function () {
          names.push(this.download);
          if (names.length === 1) resolve(fetch(this.href).then((r) => r.blob()));
        };
      });
      const [blob] = await withDeadline("download of " + label, Promise.all([body, start()]));
      if (names.length !== 1) throw new Error("Expected one download for " + label + ", got " + JSON.stringify(names));
      return new File([blob], names[0]);
    } finally {
      if (own) proto.click = click;
      else delete proto.click;
    }
  };
  window.putFile = async (input, file) => {
    const d = new DataTransfer(); d.items.add(file); input.files = d.files;
    // The editor redraws the preview after reading the file. The player exposes its read promise.
    const card = input.closest(".node"), preview = card?.querySelector("[data-glb-in]");
    let observer;
    try {
      const shown = preview && new Promise((resolve) => {
        const node = byId(card.dataset.id), before = node._glbBytes;
        observer = new MutationObserver(() => {
          // The previous GLB preview can finish rendering while the new file is still being read.
          if (node._glbBytes !== before && node._glbName === file.name) resolve();
        });
        observer.observe(preview, { childList: true });
      });
      input.dispatchEvent(new Event("change", { bubbles: true }));
      if (!shown && !input.readUpload) throw new Error("No upload handler for " + file.name);
      await withDeadline("upload of " + file.name, shown || input.readUpload);
    } finally { observer?.disconnect(); }
  };
  // cases: { id: [type, fields, { port: "photo" | "mesh" | "=some text" | "step.port" }] }
  window.loadSteps = (cases) => {
    const nodes = [], links = [];
    Object.entries(cases).forEach(([id, [type, fields, wires]], i) => {
      nodes.push({ id, type, x: 900, y: 600 * i, fields });
      Object.entries(wires || {}).forEach(([port, from], j) => {
        let [node, out] = /^=/.test(from) ? [] : from.split(".");
        if (!out) {
          node = id + "_" + port; out = from === "mesh" ? "model" : from === "photo" ? "image" : "text";
          nodes.push({ id: node, type: { model: "mupload", text: "text", image: "upload" }[out], x: 100 + 200 * j, y: 600 * i,
            fields: out === "model" ? /^tripo3d/.test(fields.model) ? { url: "https://files.example.test/in.glb" } : { model: "data:model/gltf-binary;base64,Z2xURgIAAAA=" } : out === "text" ? { text: from.slice(1) } : { image: PIC_ + "#" + id + "." + port } });
        }
        links.push({ id: node + "_" + port + "_" + id, from: { node, port: out }, to: { node: id, port } });
      });
    });
    applyGraphData({ v: 1, nodes, links });
  };
  window.playSteps = async (ids, engine, fresh = false) => {
    localStorage.setItem("njs_engine", engine); window.posts.length = 0;
    await runGroup(ids, undefined, fresh);
    return { posts: window.posts, cards: Object.fromEntries(graph.nodes.map((n) => [n.id, { status: n.el.dataset.status, error: n.el.dataset.status === "error" ? n.el.querySelector(".err").textContent : "", text: n.el.querySelector(".result").textContent, pictures: n.el.querySelectorAll(".result img").length, out: n.out || {} }])) };
  };
  window.shownPictures = (id) => [...byId(id).el.querySelectorAll('.col.in .port[data-ptype="image"]')].map((p) => (p.classList.contains("disabled") ? "off: " : "") + p.parentElement.textContent.trim()).join();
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
    const four = async (cases, ids, look) => { await load(cases); for (const [i, engine] of ["0", "0", "1", "1"].entries()) look(await run(`playSteps(${JSON.stringify(ids)}, "${engine}", true)`), ` (run ${i + 1})`, i); };

    // An OBJ file is known by its first lines, however its comments look, and quickly.
    ok(await run(`meshFormatOf(new Blob(["# made by hand\\n#\\n\\n  # two\\nmtllib a.mtl\\nv 0 0 0\\n"]))`) === "obj", "an OBJ file with comments is known");
    const took = await run(`(async () => { const t = performance.now(); await meshFormatOf(new Blob(["# ".repeat(28) + "x"])); return performance.now() - t; })()`);
    ok(took < 500, "a comment line of many signs does not hold up the page: " + Math.round(took) + " ms");

    // What a finished job returned.
    const step = (model, wires, modelOpts) => ["model3d", { model, ...(modelOpts ? { modelOpts } : {}) }, wires];
    await load({ mesh: step("tripo3d/v2.5"), scene: step("microsoft/moge-3"), relief: step("meshy/relief"), report: step("meshy/print/analyze") });
    for (const [id, want] of Object.entries({ mesh: "model", scene: "model,depth,normals,mask,points,assets,text", relief: "model,depth,assets", report: "text" }))
      ok(await run(`shownPorts("${id}", "out")`) === want, `the ${id} step shows the outputs its model returns: ${await run(`shownPorts("${id}", "out")`)}`);
    await four({ mesh: step("tripo3d/v2.5", { image: "photo" }) }, ["mesh"], ({ posts, cards }, at) =>
      ok(posts.length === 1 && JSON.stringify(cards.mesh.out) === '{"model":"https://files.example.test/mesh.glb"}', "a mesh is kept as its link, with nothing beside it" + at + JSON.stringify(cards.mesh)));
    // A whole settings object replaces saved settings. Spreading the text would send one numbered field per character.
    await four({ mesh: step("tripo3d/v2.5", { image: "photo", modelOpts: '={"quad":true,"face_limit":8000}' }, { quad: false, auto_size: true }) }, ["mesh"], ({ posts }, at) => {
      const [body] = posts;
      ok(posts.length === 1 && body.quad === true && body.face_limit === 8000 && !("auto_size" in body) && !Object.keys(body).some((k) => /^\d+$/.test(k)),
        "the mesh request keeps typed JSON options only" + at + JSON.stringify(body));
    });
    await four({ mesh: step("tripo3d/v2.5", { image: "photo", modelOpts: "=[]" }) }, ["mesh"], ({ posts, cards }, at) =>
      ok(!posts.length && cards.mesh.error.includes("modelOpts"), "the mesh step refuses a list in place of an options object" + at + JSON.stringify(cards.mesh)));
    for (const port of ["modelOpts.quad", "loras"]) {
      await four({ mesh: step("tripo3d/v2.5", { image: "photo", [port]: port === "loras" ? "=[]" : "=yes" }) }, ["mesh"], ({ posts, cards }, at) =>
        ok(!posts.length && cards.mesh.error.includes("has no input") && cards.mesh.error.includes(port), "3D keeps " + port + " unsupported" + at + JSON.stringify(cards.mesh)));
    }
    await four({ report: step("meshy/print/analyze", { model: "mesh" }) }, ["report"], ({ posts, cards: { report } }, at) =>
      ok(posts.length === 1 && report.status === "done" && /"holes": 2/.test(report.out.text) && !report.out.model && /watertight/.test(report.text), "a report is a result, and it is shown" + at + JSON.stringify(report)));
    await four({ relief: step("meshy/relief", { image: "photo" }, { should_generate_model: false }) }, ["relief"], ({ posts, cards: { relief } }, at) =>
      ok(posts.length === 1 && relief.status === "done" && /^data:image\/png/.test(relief.out.depth) && !relief.out.model && relief.pictures === 1, "a height map without a mesh is a result, and it is shown" + at + JSON.stringify(relief)));
    await four({ scene: step("microsoft/moge-3", { image: "photo" }), use: ["edit", { model: "t/edit", prompt: "use" }, { image: "scene.depth" }] }, ["use"], ({ posts, cards: { scene, use } }, at) => {
      ok(posts.length === 2 && use.status === "done" && JSON.stringify(posts.at(-1)).includes("data:image/png;base64,iVBOR"), "a depth map goes on to a picture step" + at + JSON.stringify(use));
      ok(scene.out.model.endsWith("scene.glb") && scene.out.points.endsWith("cloud.ply") && scene.out.normals && !scene.out.mask && JSON.parse(scene.out.assets).length === 4, "every file is on its own port" + at + JSON.stringify(scene.out));
    });
    await four({ scene: step("microsoft/moge-3", { image: "photo" }), use: ["edit", { model: "t/edit", prompt: "use" }, { image: "scene.mask" }] }, ["use"], ({ posts, cards: { use } }, at) =>
      ok(posts.length === 1 && /did not return “mask”/.test(use.error), "a step that needs a file the job left out is not paid for" + at + use.error));
    await run(`outputs["meshy/relief"] = { kind: "3d", model3d_assets: [{ label: "Height map", url: "/api/v1/content/height" }] }, 0`);
    await load({ relief: step("meshy/relief", { image: "photo" }) });
    await run("refuse = 99, 0"); let got = await run(`playSteps(["relief"], "0")`);
    ok(got.posts.length === 1 && got.cards.relief.status === "error", "a file that can't be collected is an error: " + JSON.stringify(got.cards.relief));
    await run("refuse = 0"); got = await run(`playSteps(["relief"], "0")`);
    ok(got.posts.length === 0 && /^data:image\/png/.test(got.cards.relief.out.depth), "Run again collects it without paying again: " + JSON.stringify(got));
    // One of a job's files fails to download. It is still paid for, so later runs fetch it and nothing else.
    await run(`outputs["microsoft/moge-3"] = { kind: "3d", format: "glb", model_url: "https://files.example.test/scene.glb", model3d_assets: [{ label: "Depth map", url: "/api/v1/content/height" }, { label: "Normal map", url: "https://files.example.test/normal.png" }] }, 0`);
    const paid3d = () => got.posts.filter((b) => b.model === "microsoft/moge-3").length;
    for (const engine of ["0", "1"]) {
      await load({ scene: step("microsoft/moge-3", { image: "photo" }), use: ["edit", { model: "t/edit", prompt: "use" }, { image: "scene.depth" }] });
      await run("refuse = 1, 0"); got = await run(`playSteps(["use"], "${engine}")`);
      ok(paid3d() === 1 && got.posts.length === 1 && got.cards.scene.status === "done" && got.cards.scene.out.normals && /couldn’t download these files from 3D model: Depth map\. Run again/.test(got.cards.use.error) && /couldn’t download/.test(got.cards.scene.text), "a file that didn't download is said to be the problem: " + JSON.stringify([got.cards.use.error, got.cards.scene.text]));
      got = await run(`playSteps(["use"], "${engine}")`);
      ok(paid3d() === 0 && got.posts.length === 1 && got.cards.use.status === "done" && /^data:image\/png/.test(got.cards.scene.out.depth) && !/couldn’t download/.test(got.cards.scene.text), "Run again fetches only that file, and the next step gets it: " + JSON.stringify([got.posts.length, got.cards.use.error, got.cards.scene.text]));
      got = await run(`playSteps(["scene"], "${engine}")`); ok(paid3d() === 0, "a complete 3D step is reused when it is run itself");
      got = await run(`playSteps(["scene"], "${engine}", true)`); ok(paid3d() === 1, "an explicit fresh run makes a new 3D model");
    }
    await load({ scene: step("microsoft/moge-3", { image: "photo" }) }); await run("refuse = 2, 0");
    const tries = []; for (let i = 0; i < 3; i++) { got = await run(`playSteps(["scene"], "0")`); tries.push([paid3d(), !!got.cards.scene.out.depth, /Rerun all buys/.test(got.cards.scene.text)]); }
    ok(JSON.stringify(tries) === "[[1,false,false],[0,false,true],[0,true,false]]", "ordinary Run only retries missing downloads, never a second purchase: " + JSON.stringify(tries));
    // Two edits ask for the same missing file. Both wait for its single
    // download and the completed scene is now eligible for a reload.
    const depth = ["edit", { model: "t/edit", prompt: "use" }, { image: "scene.depth" }];
    await load({ scene: step("microsoft/moge-3", { image: "photo" }), one: depth, two: depth });
    await run(`refuse = 1, playSteps(["scene"], "0")`);
    await run(`posts.length = 0, window.downloads = 0, window.heightWait = new Promise(r=> window.releaseHeight = r),
      window.edits = Promise.all([runGroup(["one"]), runGroup(["two"])]), 0`);
    await until('downloads > 1 || downloads === 1 && nodeWork.get("scene")?.holders.size === 2');
    await run("releaseHeight(), edits");
    ok(await run('downloads===1 && posts.length===2 && posts.every(p=>p.model==="t/edit")'), "two consumers share a download without another 3D job");
    await run("window.heightWait = null, 0");
    await until('inResults("readonly", s=>s.get(resultKey(byId("scene")))).then(row=> row?.out.depth && row.id===RESULT_ID.get(byId("scene").out))');
    ok(await run('currentResult(byId("scene"))'), "a completed download is saved and current");
    await run("refuse = 0"); await run(`outputs["meshy/relief"] = { kind: "3d" }, 0`); await load({ relief: step("meshy/relief", { image: "photo" }, { size_mm: 90 }) }); got = await run(`playSteps(["relief"], "0")`);
    ok(/nanoodle found no file or report/.test(got.cards.relief.error), "an empty reply is still an error: " + got.cards.relief.error);

    // Several pictures. Each made-up picture carries its step and port, so a request shows which one it got.
    const views = {
      one: step("tripo3d/v2.5", { image: "photo" }),
      three: step("tripo3d/v2.5", { image: "photo", image2: "photo", image3: "photo" }, { texture: true }),
      named: step("hunyuan-3d/v3.6", { image: "photo", image4: "photo" }, { view_right: "https://files.example.test/r.png", view_top: "https://files.example.test/t.png" }),
      loose: step("meshy/v7.5", { image: "photo", image2: "photo", reference: "photo" }),
      guided: step("meshy/v7.5", { image: "photo", reference: "photo" }),
      paint: step("meshy/n1/retexture", { model: "mesh", image: "photo", image2: "photo" }),
      split: step("tripo3d/segment", { model: "mesh", reference: "photo" }),
      dress: step("tripo3d/texture", { model: "mesh", image: "photo", reference: "photo" }),
      picked: step("speridlabs/idol/max", { model: "=tripo3d/v2.5", image: "photo", image2: "photo" }),
    };
    const refused = {
      hole: [step("tripo3d/v2.5", { image: "photo", image3: "photo" }), /Connect the left view too/],
      single: [step("speridlabs/idol/max", { image: "photo", image2: "photo" }), /picture limit for .* is 1\. Remove the wire to “image 2”/],
      both: [step("hyper3d/lowpoly", { model: "mesh", image: "photo", image2: "photo" }), /3D file or several pictures, not both/],
      style: [step("speridlabs/idol/max", { image: "photo", reference: "photo" }), /can’t send “reference”/],
    };
    const refusedSteps = Object.fromEntries(Object.entries(refused).map(([id, [card]]) => [id, card]));
    await load({ ...views, ...refusedSteps, none: step("tripo3d/v2.5") });
    for (const [id, want] of Object.entries({ none: "image", one: "image,left view", three: "image,left view,back view,right view", named: "image,back view,left view,right view,top view,bottom view,left front view,right front view",
      loose: "image,image 2,image 3,texture picture", split: "off: image,mask picture", dress: "image,style picture", picked: "image,left view,back view", single: "image,off: image 2", style: "image,off: reference" }))
      ok(await run(`shownPictures("${id}")`) === want, `the ${id} step shows the pictures its model takes: ${await run(`shownPictures("${id}")`)}`);
    const names = (v) => typeof v === "string" ? v.split("#")[1] : Array.isArray(v) ? v.map(names) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /^data:/.test(x) ? names(x) : x]));
    const pictures = (b) => JSON.stringify(Object.fromEntries(Object.entries(b || {}).filter(([k, v]) => k !== "model_url" && JSON.stringify(v).includes("data:image")).map(([k, v]) => [k, names(v)]).sort()));
    await four(views, Object.keys(views), ({ posts, cards }, at) => {
      const left = [...posts], want = (id, sent, model) => { const i = left.findIndex((b) => JSON.stringify(b).includes("#" + id + ".")), b = left.splice(i, i < 0 ? 0 : 1)[0]; ok(pictures(b) === JSON.stringify(sent) && b.model === model && cards[id].status === "done", `${id} sends its pictures under the model's own names${at}: ${pictures(b)} ${cards[id].error}`); };
      want("one", { imageDataUrl: "one.image" }, "tripo3d/v2.5");
      want("three", { images: ["three.image", "three.image2", "three.image3"] }, "tripo3d/v2.5");
      want("named", { imageDataUrl: "named.image", view_images: [{ view: "right", image_url: "named.image4" }] }, "hunyuan-3d/v3.6");
      want("loose", { image_urls: ["loose.image", "loose.image2"], texture_image_urls: ["loose.reference"] }, "meshy/v7.5");
      want("guided", { imageDataUrl: "guided.image", texture_image_url: "guided.reference" }, "meshy/v7.5");
      want("paint", { multiview_image_urls: ["paint.image", "paint.image2"] }, "meshy/n1/retexture");
      want("split", { ref_image: "split.reference" }, "tripo3d/segment");
      want("dress", { imageDataUrl: "dress.image", style_image: "dress.reference" }, "tripo3d/texture");
      want("picked", { images: ["picked.image", "picked.image2"] }, "tripo3d/v2.5");
      ok(!left.length, "nothing else is sent" + at + left.map(pictures));
    });
    ok(await run(`JSON.stringify(byId("named").fields.modelOpts)`) === '{"view_right":"https://files.example.test/r.png","view_top":"https://files.example.test/t.png"}', "links typed for a view stay on the card");
    // All pictures of a set on one wire: a model that takes several in any order gets them all, any other the first.
    const sets = { set: ["edit", { model: "t/edit", prompt: "a robot", variations: "3" }, { image: "photo" }], whole: ["model3d", { model: "meshy/v7.5" }, { image: "set.images" }], sides: ["model3d", { model: "tripo3d/v2.5" }, { image: "set.images" }], single: ["model3d", { model: "microsoft/moge-3" }, { image: "set.images" }],
      painted: ["model3d", { model: "meshy/v7.5" }, { image: "photo", reference: "set.images" }], both: ["model3d", { model: "meshy/v7.5" }, { image: "set.images", reference: "set.images" }] };
    await four(sets, ["whole", "sides", "single", "painted", "both"], ({ posts, cards }, at) => {
      const got = posts.filter((b) => b.model !== "t/edit").map((b) => [b.model, typeof b.imageDataUrl, b.image_urls?.length, typeof b.texture_image_url, b.texture_image_urls?.map((x) => typeof x)].join()).sort().join(" ");
      ok(got === "meshy/v7.5,string,,string, meshy/v7.5,undefined,3,undefined, meshy/v7.5,undefined,3,undefined,string microsoft/moge-3,string,,undefined, tripo3d/v2.5,string,,undefined,", "a list of pictures on one wire" + at + ": " + got + cards.whole.error);
    });
    ok(await run(`["whole", "sides", "single"].map((id) => takesSeveral(byId(id), "image")).join()`) === "true,false,false", "the wire for all pictures can only be drawn to a model that takes them");
    await load(refusedSteps);
    for (const [id, [, why]] of Object.entries(refused)) { got = await run(`playSteps(["${id}"], "0")`); ok(!got.posts.length && why.test(got.cards[id].error), `the ${id} step stops before it is paid for: ` + got.cards[id].error); }
    // A 3D file for a model that takes none stops the run before the text in front of it is paid for. An empty optional 3D input is no file.
    await four({ write: ["llm", { model: "t/chat", prompt: "write" }], file: step("meshy/relief", { model: "mesh", image: "photo", prompt: "write.text" }) }, ["file"], ({ posts, cards: { file } }, at) =>
      ok(!posts.length && /can’t send “3D input” to .*Relief\. Remove that wire/.test(file.error), "a 3D file that the model can't take stops the run before anything is paid" + at + JSON.stringify([posts.length, file.error])));
    await four({ none: ["mupload", { optional: true }], flat: step("speridlabs/idol/max", { model: "none.model", image: "photo" }) }, ["flat"], ({ posts, cards: { flat } }, at) =>
      ok(posts.length === 1 && flat.status === "done", "an empty optional 3D input stops nothing" + at + JSON.stringify([posts.length, flat.error])));
    await load({ three: views.three }); await run(`removeLink(graph.links.find((l) => l.to.port === "image2").id), 0`);
    ok(await run(`graph.links.map((l) => l.to.port).sort().join()`) === "image,image3", "taking out one side leaves the others in their places");

    // A picture keeps its side: with the wrong one the job is paid for and comes out wrong.
    const wires = (id) => run(`graph.links.filter((l) => l.to.node === "${id}" && /^image/.test(l.to.port)).map((l) => l.from.node.split("_")[1] + ">" + l.to.port).sort().join()`);
    const sent = async (id, engine = "0") => { got = await run(`playSteps(["${id}"], "${engine}", true)`); return got.posts.length ? pictures(got.posts[0]) : got.cards[id].error.replace("⚠ ", ""); };
    const turned = { named: step("hunyuan-3d/v3.6", { image: "photo", image3: "photo" }), fixed: step("bytedance/seed3d-3.0", { image: "photo", image3: "photo" }), first: step("tripo3d/v2.5", { image: "photo", image3: "photo" }) };
    const left = { named: '{"imageDataUrl":"named.image","view_images":[{"view":"left","image_url":"named.image3"}]}', fixed: "Connect the back view too. This model takes the views in a fixed order.", first: "Connect the left view too. This model takes the views in a fixed order." };
    for (const id of Object.keys(turned)) {   // opened where the 3D list has never been loaded, as from a share link
      await run(`{ let go; listLate = new Promise((r) => { go = r; }); listLate.go = go; catalogs.model3d = []; catalogFetchedAt.model3d = 0; } 0`);
      await load({ [id]: turned[id] }); const before = await wires(id);
      await run("listLate.go(), listLate = null, 0"); await until("catalogs.model3d.length > 0");
      ok(before === "image3>image3,image>image" && await wires(id) === before, `views stay in place until the 3D list is there (${id}): ` + before + " " + await wires(id));
      for (const engine of ["0", "0", "1", "1"]) ok(await sent(id, engine) === left[id], `the left view is not sent as another side (${id}): ` + await sent(id, engine));
    }
    for (const cut of [`removeLink(graph.links.find((l) => l.to.port === "image2").id)`, `removeNode("turn_image2")`]) {   // the model is wired in, and lists sides the typed one doesn't
      await load({ turn: step("meshy/v7.5", { model: "=hunyuan-3d/v3.6", image: "photo", image2: "photo", image3: "photo" }) }); await run(cut + ", 0");
      ok(await sent("turn") === left.named.replaceAll("named.", "turn."), "taking out one side leaves the others in place for a wired model too: " + await sent("turn"));
    }
    for (const [model, wire, want] of [["hunyuan-3d/v3.6", "image2"], ["bytedance/seed3d-3.0", "image2"], ["meshy/v7.5", "image2", '{"imageDataUrl":"back.image2"}']])
      for (const engine of ["0", "0", "1", "1"]) { await load({ back: ["model3d", { model, prompt: "a robot" }, { [wire]: "photo" }] }); const did = await sent("back", engine); ok(want ? did === want : !got.posts.length && /Connect the front view to “image” too/.test(did), `a lone later view is never dropped (${model}): ` + did); }
    // Another model lists the sides in another order: each wire moves with its side.
    const pick = (id, model) => run(`{ const real = openPicker; openPicker = (kind, how) => how.onPick("${model}"); byId("${id}").el.querySelector(".modelpick").click(); openPicker = real; } 0`);
    await load({ turn: step("tripo3d/v2.5", { image: "photo", image2: "photo", image3: "photo" }) });
    await pick("turn", "bytedance/seed3d-3.0");
    ok(await wires("turn") === "image2>image3,image3>image2,image>image" && await sent("turn") === '{"images":["turn.image","turn.image3","turn.image2"]}', "the left picture stays the left view on a model with another order: " + await wires("turn") + " " + await sent("turn"));
    await pick("turn", "meshy/v7.5"); await pick("turn", "tripo3d/v2.5");
    ok(await sent("turn") === '{"images":["turn.image","turn.image2","turn.image3"]}', "…and goes back, also by way of a model without named sides: " + await sent("turn"));
    await load({ turn: step("bytedance/seed3d-3.0", { image: "photo", image2: "photo", image3: "photo", image4: "photo", image6: "photo" }) });
    await pick("turn", "tripo3d/v2.5"); ok(/picture limit for .* is 4\. Remove the wire to “image 5”/.test(await sent("turn")), "a side the new model lacks stops the run: " + await sent("turn"));
    await pick("turn", "bytedance/seed3d-3.0"); ok(await wires("turn") === "image2>image2,image3>image3,image4>image4,image6>image6,image>image", "…and is back in its place on a model that has it: " + await wires("turn"));
    const card = step("tripo3d/v2.5", { model: "=tripo3d/v2.5", image: "photo", image2: "photo", image3: "photo" }), swapped = '{"images":["turn.image","turn.image3","turn.image2"]}';
    const name = (model) => run(`{ const el = byId("turn_model").el.querySelector("textarea"); el.value = "${model}"; for (const type of ["input", "change"]) el.dispatchEvent(new Event(type)); } 0`);
    await load({ turn: card }); await name("bytedance/seed3d-3.0");
    ok(await wires("turn") === "image2>image3,image3>image2,image>image" && await sent("turn") === swapped, "a model typed into a wired Text step moves them too: " + await wires("turn") + " " + await sent("turn"));
    await name("microsoft/moge-3");
    ok(/^model,depth,normals/.test(await run(`shownPorts("turn", "out")`)), "…and the card shows what that model returns: " + await run(`shownPorts("turn", "out")`));
    await load({ name: ["join", {}, { a: "=bytedance/seed3d-3.0" }], turn: ["model3d", card[1], { ...card[2], model: "name.text" }] });
    for (const engine of ["0", "0", "1", "1"]) ok(await sent("turn", engine) === swapped && await wires("turn") === "image2>image2,image3>image3,image>image", "a model only the run can name gets them in its own order, and the card keeps its places: " + await sent("turn", engine) + " " + await wires("turn"));

    // Formats. Render 3D and Slice 3D open GLB, so what feeds them asks for it.
    const formats = {
      alone: step("meshy/convert", { model: "mesh" }), fed: step("meshy/convert", { model: "mesh" }), chosen: step("hyper3d/rigging", { model: "mesh" }, { geometry_file_format: "usdz" }),
      set: step("meshy/v7.5", { image: "photo" }, { target_formats: ["fbx"] }), plain: step("tripo3d/v2.5", { image: "photo" }),
      show: ["render3d", {}, { model: "fed.model" }], cut: ["slice-3d", {}, { model: "chosen.model" }], view: ["render3d", {}, { model: "set.model" }], look: ["render3d", {}, { model: "plain.model" }],
    };
    await load(formats);
    ok(await run(`["alone", "fed", "chosen", "set", "plain"].map((id) => byId(id).el.querySelector("[data-m3d-note]").textContent).join("|")`) ===
      "|This step will export GLB, because Render 3D can’t open other formats.|This step will export GLB, because Slice 3D can’t open other formats.|This step will export GLB, because Render 3D can’t open other formats.|", "the card says when it asks for GLB: " + await run(`byId("fed").el.querySelector("[data-m3d-note]").textContent`));
    await four(formats, ["alone", "fed", "chosen", "set", "plain"], ({ posts }, at) => {
      const by = (model) => posts.filter((b) => b.model === model), sent = [by("meshy/convert").map((b) => b.format ?? "-").sort(), by("hyper3d/rigging").map((b) => b.geometry_file_format), by("meshy/v7.5").map((b) => b.target_formats), Object.keys(by("tripo3d/v2.5")[0]).filter((k) => /format/.test(k))];
      ok(JSON.stringify(sent) === '[["-","glb"],["glb"],[["fbx","glb"]],[]]', "GLB is asked for only where it is needed and offered" + at + JSON.stringify(sent));
    });
    ok(await run(`JSON.stringify(byId("chosen").fields.modelOpts)`) === '{"geometry_file_format":"usdz"}', "the card keeps the format that was picked");
    // Animated reads a GLB on mesh, not a model ID. Keep the saved export
    // preference, and use GLB only for this run with a downstream reader.
    const dancing = {
      rig: step("hyper3d/rigging", { model:"mesh" }, { geometry_file_format:"usdz" }),
      bow: ["animated", { model:"t/chat", prompt:"Bow" }, { mesh:"rig.model" }],
    };
    await four(dancing, ["rig"], ({ posts }, at) => ok(posts[0]?.geometry_file_format === "glb", "a model that Animated reads asks for GLB" + at));
    ok(await run(`byId("rig").fields.modelOpts.geometry_file_format === "usdz" &&
      byId("rig").el.querySelector("[data-m3d-note]").textContent.includes("Animated")`), "Animated explains the export change and keeps the saved format");
    // glTF where the model has no GLB, and a word before the run where it makes neither.
    const shut = { gltf: step("tripo3d/convert", { model: "mesh" }), quads: step("tripo3d/v2.5", { image: "photo" }, { quad: true }), print: step("meshy/print/multi-color", { model: "mesh" }), splat: step("speridlabs/idol", { image: "photo" }), spz: step("tripo3d/splat", { image: "photo" }) };
    await load({ quads:shut.quads, bow:["animated", {model:"t/chat", prompt:"Bow"}, {mesh:"quads.model"}] });
    ok(await run(`byId("quads").el.querySelector("[data-mw]").textContent.includes("FBX file, which Animated")`),
      "Animated warns about quads that force FBX before generation");
    await load({ ...shut, ...Object.fromEntries(Object.keys(shut).map((id) => ["on" + id, ["render3d", {}, { model: id + ".model" }]])) });
    got = JSON.parse(await run(`JSON.stringify(${JSON.stringify(Object.keys(shut))}.map((id) => byId(id).el.querySelector(id === "gltf" ? "[data-m3d-note]" : "[data-mw]").textContent))`));
    const cant = (format) => `⚠ This model makes a ${format} file, which Render 3D can’t open. Pick another model.`;
    ok(JSON.stringify(got) === JSON.stringify(["This step will export glTF, because Render 3D can’t open other formats.", "⚠ Quads make this an FBX file, which Render 3D can’t open. Turn quads off.", cant("3MF"), cant("PLY"), cant("SPLAT")]), "the card says what Render 3D can't open: " + JSON.stringify(got));
    const slices = { ...shut, ongltf: ["slice-3d", {}, { model: "gltf.model" }], onsplat: ["slice-3d", {}, { model: "splat.model" }] };
    await four(slices, ["gltf", "splat"], ({ posts }, at) => ok(posts.find((b) => b.model === "tripo3d/convert").format === "GLTF", "glTF is asked for" + at + JSON.stringify(posts)));
    ok(await run(`byId("splat").el.querySelector("[data-mw]").hidden`), "Slice 3D opens a PLY splat");
    await load({ quads: shut.quads, show: ["render3d", {}, {}] }); const quads = () => run(`byId("quads").el.querySelector("[data-mw]").textContent`), before = await quads();
    await run(`connect("quads", "model", "show", "model"), 0`); const wired = await quads();
    await run(`{ const el = byId("quads").el.querySelector('[data-of="quad"]'); el.checked = false; el.value = "false"; el.dispatchEvent(new Event("input")); el.dispatchEvent(new Event("change")); }`);
    ok(!before && /^⚠ Quads/.test(wired) && !await quads(), "the note comes with the wire and goes with the quads: " + JSON.stringify([before, wired, await quads()]));
    // Meshy N1 paints from a picture. Without one the run stops, before the Text to Image step above it too.
    const n1 = { texture_model: "meshy-n1" }, bare = /3D model: Meshy N1 paints from a picture/;
    for (const engine of ["0", "1"]) {
      await load({ text: step("meshy/t3-preview", { prompt: "=a cup" }, n1) }); got = await run(`playSteps(["text"], "${engine}")`);
      ok(!got.posts.length && bare.test(got.said + got.cards.text.error), "Meshy N1 without a picture isn't sent: " + JSON.stringify([got.posts, got.said, got.cards.text]));
      await load({ photo1: step("meshy/t3-preview", { image: "photo" }, n1), plain: step("meshy/t3-preview", { prompt: "=a cup" }, { ...n1, should_texture: false }), oak: step("meshy/t3-preview", { prompt: "=a cup", reference: "photo" }, n1) });
      got = await run(`playSteps(["photo1", "plain", "oak"], "${engine}")`); ok(got.posts.length === 3, "…with one, or without textures, it is: " + JSON.stringify([got.posts.length, got.cards]));
      // A link that a Text step gives is the 3D file. It is not the name of a model.
      await load({ own: step("meshy/convert", { model: "= https://files.example.test/own.fbx " }) }); got = await run(`playSteps(["own"], "${engine}")`);
      ok(got.posts.length === 1 && got.posts[0].model === "meshy/convert" && got.posts[0].model_url === "https://files.example.test/own.fbx", "a 3D file by its link in a Text step: " + JSON.stringify([got.posts, got.cards.own]));
    }
    await load({ fbx: step("tripo3d/convert", { model: "mesh" }), rig: step("hyper3d/rigging", { model: "mesh" }), show: ["render3d", {}, { model: "fbx.model" }] });
    got = await run(`playSteps(["show", "rig"], "1")`);
    ok(/This 3D file is FBX, and this step opens GLB, glTF\./.test(got.cards.show.error), "a file a local step can't open is named: " + got.cards.show.error);
    ok(/FBX file ready/.test(got.cards.rig.text), "a result the preview can't show is still offered: " + got.cards.rig.text);
    const note = (id) => run(`byId("${id}").el.querySelector("[data-m3d-note]").textContent`);
    await load({ rig: step("hyper3d/rigging", { model: "mesh" }), show: ["render3d", {}, {}] }); await run(`playSteps(["rig"], "0")`);
    await run(`connect("rig", "model", "show", "model"), 0`);
    ok(await note("rig") === "Render 3D can’t open the file this step made. Run this step again to export GLB.", "a file already made in another format is not said to become GLB: " + await note("rig"));
    await run(`outputs["hyper3d/rigging"].model_url = "https://files.example.test/download?id=2", 0`); got = await run(`playSteps(["rig"], "0")`);
    ok(got.posts[0].geometry_file_format === "glb" && /^This step will export GLB/.test(await note("rig")), "…and the note is right again after that run: " + await note("rig"));
    const saved = await run(`(async () => {
      const names = [], stl = URL.createObjectURL(new Blob(["solid cube\\n"]));
      try {
        for (const u of ["https://files.example.test/fbx/download?id=1", "data:model/gltf-binary;base64,Z2xURgIAAAA=", stl])
          names.push((await captureDownload(u, () => downloadUrl(u, "noodle-1.glb"))).name);
        return names.join();
      } finally { URL.revokeObjectURL(stl); }
    })()`);
    ok(saved === "noodle-1.fbx,noodle-1.glb,noodle-1.stl", "Save names the file by what is in it: " + saved);

    // A 3D file over the send limit, and the public link that takes its place.
    await load({ rig: step("hyper3d/rigging", { model: "mesh" }), dress: step("meshy/n1/retexture", { model: "mesh", image: "photo" }) });
    await run(`document.querySelectorAll("dialog[open]").forEach((d) => d.close()), 0`);
    const link = (id, value) => run(`{ const el = byId("${id}").el.querySelector("[data-mesh-link]"); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event("change")); }`);
    const input = (id) => run(`(() => { const n = byId("${id}"), note = n.el.querySelector("[data-mesh-note]"); return { note: note.hidden ? "" : note.textContent, link: n.el.querySelector("[data-mesh-link]").value, file: !!(n._glbBytes || n.fields.modelFile), shown: n.el.querySelector("[data-glb-in]").textContent }; })()`);
    ok((await input("rig_model")).note === "", "a small 3D file has no warning");
    await run(`for (const id of ["rig_model", "dress_model"]) putGlbBytes(byId(id), new Uint8Array(4e6).buffer, "big.glb"); 0`);
    ok(/^This file is 3\.8 MB\. .* paste a public link/.test((await input("rig_model")).note), "a 3D file too large for the paid step it feeds is said at once: " + (await input("rig_model")).note);
    for (const engine of ["0", "0", "1", "1"]) for (const id of ["rig", "dress"]) {
      got = await run(`playSteps(["${id}"], "${engine}")`);
      ok(!got.posts.length && /This 3D file is too large to send: 3\.8 MB/.test(got.cards[id].error), `the ${id} step blames the 3D file, not a picture (engine ${engine}): ` + got.cards[id].error);
    }
    await link("rig_model", "https://files.example.test/big.fbx?sig=1");
    let given = await input("rig_model"); ok(!given.note && !given.file && given.shown === "big.fbx", "a link takes the place of the file: " + JSON.stringify(given));
    await run("applyGraphData(JSON.parse(JSON.stringify(serializeGraph()))), 0");
    for (const engine of ["0", "0", "1", "1"]) { got = await run(`playSteps(["rig"], "${engine}", true)`); ok(got.posts.length === 1 && got.posts[0].model_url === "https://files.example.test/big.fbx?sig=1", "the link is kept in the workflow and sent as it is: " + JSON.stringify([got.posts, got.cards.rig.error])); }
    await link("rig_model", "files/big.glb"); got = await run(`playSteps(["rig"], "0")`);
    ok(!got.posts.length && /must start with https/.test(got.cards.rig_model.error), "a link that isn't one stops the run: " + got.cards.rig_model.error);
    await run(`putGlbBytes(byId("rig_model"), new Uint8Array(4e3).buffer, "small.glb"), 0`);
    given = await input("rig_model"); ok(given.file && !given.link && !given.note, "a new file takes the place of the link: " + JSON.stringify(given));
    await load({ show: ["render3d", {}, { model: "mesh" }], cut: ["slice-3d", {}, { model: "mesh" }] });
    for (const id of ["show_model", "cut_model"]) await link(id, "https://files.example.test/big.glb");
    got = await run(`playSteps(["show", "cut"], "0")`);
    for (const id of ["show", "cut"]) {
      ok(!got.posts.length && got.cards[id].error.includes(unreadLink),
        `an unreadable mesh link gives the upload instructions without a paid request (${id}): ` + got.cards[id].error);
    }

    // Files from the computer that have no preview here: they are named, sent as they are, and refused where they can't be opened.
    const makeFiles = `(() => {
      const text = (s) => new TextEncoder().encode(s), stl = new Uint8Array(84 + 50 * 3); stl[80] = 3;
      window.meshes = { "robot.fbx": text("Kaydara FBX Binary  \\0" + "x".repeat(2000)), "cup.obj": text("# cup\\nmtllib cup.mtl\\nv 0 0 0\\nv 1 0 0\\nv 0 1 0\\nusemtl red\\nf 1 2 3\\n"), "plain.obj": text("v 0 0 0\\nv 1 0 0\\nv 0 1 0\\nf 1 2 3\\n"),
        "long.obj": text("# exported from a program that says a lot\\n".repeat(14) + "mtllib cup.mtl\\nv 0 0 0\\nv 1 0 0\\nv 0 1 0\\nf 1 2 3\\n"),
        "part.STL": stl, "words.stl": text("solid part\\nendsolid part\\n"), "cloud.ply": text("ply\\nformat ascii 1.0\\nend_header\\n"), "cup.glb": text("glTF") };
      window.fileOf = (name) => new File([meshes[name]], name);
      window.sameBytes = async (source, name) => { const got = new Uint8Array(await (source instanceof Blob ? source : await fetch(source)).arrayBuffer()); return got.length === meshes[name].length && got.every((b, i) => b === meshes[name][i]); };
    })()`; await run(makeFiles);
    const pickFile = (id, name) => run(`putFile(byId("${id}").el.querySelector("[data-upfile]"), fileOf("${name}"))`), COLORS = "The colors of this OBJ are in another file, so they get lost.";
    const FILE = "data:application/octet-stream;base64,";   // the only type Meshy opens (seen 2026-12-25: model/stl and model/gltf-binary are refused)
    await load({ tool: step("meshy/convert", { model: "mesh" }) });
    ok(await run(`["fbx", "obj", "stl"].every((k) => byId("tool_model").el.querySelector("[data-upfile]").accept.split(",").includes("." + k))`), "the file window offers them");
    for (const [name, shown, says] of [["robot.fbx", "robot.fbx FBX · 2 KB"], ["cup.obj", "cup.obj OBJ · 1 KB", COLORS], ["plain.obj", "plain.obj OBJ · 1 KB"], ["part.STL", "part.STL STL · 1 KB"], ["words.stl", "words.stl STL · 1 KB"]]) {
      await pickFile("tool_model", name); given = await input("tool_model");
      ok(given.shown === shown && given.note === (says || ""), `${name}: the card names the file, its format and its size: ` + JSON.stringify(given));
      for (const engine of ["0", "0", "1", "1"]) {
        got = await run(`playSteps(["tool"], "${engine}", true)`); const url = got.posts[0]?.model_url || "";
        ok(got.posts.length === 1 && url.startsWith(FILE) && await run(`sameBytes(${JSON.stringify(url)}, "${name}")`), `${name}: every byte is sent (engine ${engine}): ` + url.slice(0, 60) + got.cards.tool.error);
      }
    }
    await run("applyGraphData(JSON.parse(JSON.stringify(serializeGraph()))), 0"); await until(`!!byId("tool_model")._glbBytes`);
    given = await input("tool_model"); ok(given.shown === "words.stl STL · 1 KB", "the workflow keeps it: " + JSON.stringify(given));
    const kept = await run(`(async () => {
      const file = await captureDownload("words.stl", () => byId("tool_model").el.querySelector("[data-dl]").click());
      return { name: file.name, same: await sameBytes(file, "words.stl") };
    })()`);
    ok(kept.name === "words.stl" && kept.same, "and saves it under its name with the same bytes: " + JSON.stringify(kept));
    for (const name of ["robot.fbx", "cup.obj", "part.STL"]) {   // dropped on the canvas
      await load({}); await run(`(() => { const d = new DataTransfer(); d.items.add(fileOf("${name}")); const at = editor.getBoundingClientRect(); for (const type of ["dragover", "drop"]) editor.dispatchEvent(new DragEvent(type, { dataTransfer: d, bubbles: true, cancelable: true, clientX: at.x + 500, clientY: at.y + 300 })); })()`);
      await until(`graph.nodes[0]?._glbBytes`, 5000).catch(() => {}); ok(await run(`graph.nodes.map((n) => n.type + " " + n._glbName).join()`) === "mupload " + name, name + " dropped on the canvas makes a 3D input: " + await run(`graph.nodes.map((n) => n.type).join()`));
    }
    // What each step opens. The 3D models go by their own text in the list, which these pieces are from.
    const ALL = "GLB, glTF, FBX, OBJ, STL", TAKES = { "tripo3d/smart-segment/model": ["Accepts GLB inputs", "GLB"], "tripo3d/smart-uv": ["Accepts GLB, glTF, OBJ or STL", "GLB, glTF, OBJ, STL"], "tripo3d/texture": ["GLB, glTF, FBX, OBJ or STL", ALL], "tripo3d/convert": ["Convert a GLB, glTF, FBX, OBJ or STL mesh", ALL], "tripo3d/rig": ["Accepts GLB, glTF, FBX, OBJ or STL", ALL],
      "hyper3d/lowpoly": ["OBJ, GLB, STL, FBX, USD", "GLB, FBX, OBJ, STL, USDZ"], "hyper3d/rigging": ["OBJ, GLB, STL, FBX, USD", "GLB, FBX, OBJ, STL, USDZ"], "meshy/convert": ["Source GLB, glTF, FBX, OBJ or STL", ALL], "meshy/n1/retexture": ["GLB/glTF/OBJ/FBX/STL", ALL] };
    for (const [model, [says, takes]] of Object.entries(TAKES)) {
      const it = models.find((m) => m.id === model); if (it) ok((it.description + it.supported_parameters?.parameters?.model_url?.description).includes(says), `the list still says what ${model} takes`);
      ok(await run(`meshTakes({ type: "model3d", fields: { model: "${model}" } }).map(meshWord).join(", ")`) === takes, `${model} takes ${takes}`);
    }
    ok(await run(`["tripo3d/animate", "tripo3d/segment", "x/new"].every((model) => !meshTakes({ type: "model3d", fields: { model } }).length)`), "a model that doesn't say is sent any file");
    const no = (format, node, takes) => `This 3D file is ${format}, and ${node} takes ${takes}. Save it as GLB, or convert it with a 3D model step first.`;
    const LINK = "“model” only takes a file with a public web link. Connect one made by another step, or pick another model.";   // Tripo
    const wrong = { show: [["render3d", {}, { model: "mesh" }], "robot.fbx", no("FBX", "Render 3D", "GLB, glTF")], cut: [["slice-3d", {}, { model: "mesh" }], "cup.obj", no("OBJ", "Slice 3D", "GLB, glTF, PLY")], build: [["build3d", { model: "t/chat", prompt: "a hat" }, { mesh: "mesh" }], "part.STL", no("STL", "Build 3D", "GLB")],
      play: [["game", { model: "t/chat", prompt: "a game" }, { mesh: "mesh" }], "robot.fbx", no("FBX", "Game", "GLB")], convert: [step("tripo3d/convert", { model: "mesh" }), "part.STL", LINK], cloud: [step("meshy/convert", { model: "mesh" }), "cloud.ply", no("PLY", "3D model", ALL)] };
    await load(Object.fromEntries(Object.entries(wrong).map(([id, [card]]) => [id, card])));
    for (const [id, [[, , wires], file, why]] of Object.entries(wrong)) {
      const from = id + "_" + Object.keys(wires)[0]; if (!await run(`!!byId("${from}")`)) { ok(false, "no input for " + id); continue; }
      await pickFile(from, file); given = await input(from); ok(given.note === (file === "cup.obj" ? COLORS + " " : "") + why, `${file} into ${id} is refused on the card: ` + given.note);
      for (const engine of ["0", "0", "1", "1"]) { got = await run(`playSteps(["${id}"], "${engine}")`); ok(!got.posts.length && got.cards[id].error.replace("⚠ ", "") === why, `…and before anything is sent (${id}, engine ${engine}): ` + got.cards[id].error); }
    }
    ok((await run(`(() => { const was = t; t = (s) => s === "Render 3D" ? "3D rendern" : was(s); try { return meshProblem(byId("show"), graph.links, byId); } finally { t = was; } })()`)) === no("FBX", "3D rendern", "GLB, glTF"), "the step has the name it goes by in the reader's language");
    await link("show_model", "https://files.example.test/big.stl?x=1"); ok((await input("show_model")).note === no("STL", "Render 3D", "GLB, glTF"), "a link goes by its ending: " + (await input("show_model")).note);
    await load({ show: ["render3d", {}, { model: "mesh" }], uv: step("tripo3d/smart-uv", { model: "mesh" }), rig: step("hyper3d/rigging", { model: "mesh" }) });
    await pickFile("rig_model", "part.STL"); ok((await input("rig_model")).note === "", "a file the model takes has no note");
    ok(await run(`meshLinkProblem({ id: "a", type: "model3d", fields: { model: "tripo3d/convert" } }, [{ from: { node: "b", port: "model" }, to: { node: "a", port: "model" } }], () => ({ type: "build3d", fields: {} }))`) === LINK, "what Build 3D makes has no link either");
    await link("uv_model", "https://files.example.test/robot.fbx"); ok((await input("uv_model")).note === no("FBX", "3D model", "GLB, glTF, OBJ, STL"), "a link to a file the model can't open: " + (await input("uv_model")).note);
    await link("uv_model", "https://files.example.test/part.stl"); ok((await input("uv_model")).note === "", "a link to one it can has no note");
    await pick("uv", "tripo3d/smart-segment/model"); ok((await input("uv_model")).note === no("STL", "3D model", "GLB"), "another model takes other files: " + (await input("uv_model")).note);
    // A workflow can hold the file itself, without a name. One whose first bytes say nothing goes by the type in its address.
    await run(`(() => { const g = serializeGraph(), f = g.nodes.find((n) => n.id === "show_model").fields; for (const k of Object.keys(f)) delete f[k]; f.model = "data:model/obj;base64," + btoa(String.fromCharCode(...meshes["long.obj"])); applyGraphData(g); })()`);
    given = await input("show_model"); ok(given.shown === "model.obj OBJ · 1 KB" && given.note === COLORS + " " + no("OBJ", "Render 3D", "GLB, glTF"), "a nameless OBJ with a long note at its top: " + JSON.stringify(given));
    ok(await run(`fetch(glbDownloadUrl(byId("show_model"))).then((r) => r.blob()).then((b) => b.type)`) === "model/obj", "and it is saved and sent as one");
    ok(await run(`[["data:model/gltf+json;base64,e30=", "gltf"], ["data:model/gltf-binary;base64,AAAA", "glb"], ["data:application/x-ply;base64,AAAA", "ply"], ["data:application/octet-stream;base64,AAAA", ""], ["https://x.test/a.FBX?b=1", "fbx"]].every(([model, kind]) => meshHeld({ fields: { model } }) === kind)`), "the types an address can have");
    // What a job made, saved from its card and loaded again, is the same file: the result itself, and one of its other files.
    const saveAndLoad = (id, button) => run(`(async () => {
      const file = await captureDownload("${id} ${button}", () => byId("${id}").el.querySelector(".result ${button}").click());
      await putFile(byId("tool_model").el.querySelector("[data-upfile]"), file);
      return file.name;
    })()`);
    for (const name of ["robot.fbx", "cup.obj", "part.STL"]) {
      const kind = name.split(".")[1].toLowerCase(), url = "https://files.example.test/back/" + name + "?sig=1";
      await run(`outputs["tripo3d/v2.5"] = { kind: "3d", format: "${kind}", model_url: "${url}" }; outputs["meshy/v7.5"] = { kind: "3d", format: "glb", model_url: "https://files.example.test/mesh.glb", model3d_assets: [{ label: "${kind.toUpperCase()}", url: "${url}" }] }; 0`);
      await load({ tripo: step("tripo3d/v2.5", { image: "photo" }), meshy: step("meshy/v7.5", { image: "photo" }), tool: step("meshy/convert", { model: "mesh" }) });
      await run(`playSteps(["tripo", "meshy"], "0")`);
      for (const [id, button, as] of [["tripo", "[data-dl]", "noodle-tripo." + kind], ["meshy", "[data-file]", "noodle-meshy-" + kind.toUpperCase() + "." + kind]]) {
        const back = await saveAndLoad(id, button); got = await run(`playSteps(["tool"], "0")`); const sent = got.posts[0]?.model_url || "";
        ok(back === as && got.posts.length === 1 && sent.startsWith(FILE) && await run(`sameBytes(${JSON.stringify(sent)}, "${name}")`), `a saved ${kind} file of ${id} loads and goes out unchanged: ` + JSON.stringify([back, got.posts.length, sent.slice(0, 40), got.cards.tool.error]));
      }
    }
    await run(`delete outputs["tripo3d/v2.5"], delete outputs["meshy/v7.5"], 0`);

    // Settings that hold a list, and a prompt whose description happens to mention a link.
    await load({ rig: step("hyper3d/rigging", { model: "mesh" }, { animation_presets: ["walk"] }), low: step("hyper3d/lowpoly", { image: "photo" }), big: step("meshy/v7.5", { image: "photo" }), t3: step("meshy/t3-preview", { image: "photo" }) });
    ok(await run(`["animation_presets", "animation_urls", "hierarchy"].map((k) => byId("rig").el.querySelector('textarea[data-of="' + k + '"]')?.value).join("|")`) === "walk||", "a rig's lists are shown, and a saved one is kept");
    ok(await run(`["image_urls", "images", "image_url", "model_url", "texture_image_url", "texture_image_urls", "prompt"].every((k) => ["rig", "low", "big", "t3"].every((id) => !byId(id).el.querySelector('[data-of="' + k + '"]')))`), "pictures and files have ports, not text boxes");
    const type = (id, key, value) => run(`{ const el = byId("${id}").el.querySelector('[data-of="${key}"]'); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event("input")); }`);
    const tick = (id, key, value) => run(`byId("${id}").el.querySelector('[data-of="${key}"][data-of-value="${value}"]').click()`);
    await type("rig", "animation_presets", "idle\n run \n"); await type("rig", "hierarchy", '[{"name":"root","parent":-1}]'); await type("low", "image_labels", "FL"); await type("t3", "texture_prompt", "oak");
    await tick("big", "target_formats", "3mf"); await tick("big", "low_poly_target_formats", "fbx"); await tick("big", "low_poly_target_formats", "fbx");
    for (const engine of ["0", "0", "1", "1"]) {
      got = await run(`playSteps(["rig", "low", "big", "t3"], "${engine}", true)`);
      const body = (model) => got.posts.find((b) => b.model === model) || {}, rig = body("hyper3d/rigging"), big = body("meshy/v7.5");
      ok(JSON.stringify([rig.animation_presets, rig.hierarchy, body("hyper3d/lowpoly").image_labels, body("meshy/t3-preview").texture_prompt]) === '[["idle","run"],[{"name":"root","parent":-1}],["FL"],"oak"]' && !("animation_urls" in rig), "lists are sent as lists: " + JSON.stringify([rig.animation_presets, rig.hierarchy]));
      ok(JSON.stringify(big.target_formats) === '["3mf"]' && !("low_poly_target_formats" in big), "picked formats are sent, and none picked leaves the choice to the model: " + JSON.stringify(big.target_formats));
    }
    await type("rig", "hierarchy", '[{"name":'); got = await run(`playSteps(["rig"], "0")`);
    ok(!got.posts.length && /mistake in the JSON of “Custom bone hierarchy”/.test(got.cards.rig.error), "a slip in the JSON stops the step before it is paid for: " + got.cards.rig.error);

    // The same 3D input in the player.
    await send("Page.navigate", { url: origin + "/play.html" });
    await until(`location.pathname === "/play.html" && document.readyState === "complete" && !!window.NoodleApp`);
    ok(["3D model", "Build 3D", "Game"].every((name) => readFileSync(new URL("../play.html", import.meta.url), "utf8").includes(`\n  "${name}":{es:`)), "it can name the steps in the reader's language");
    const app = (fields, next) => run(`(async () => { const g = NoodleApp.materialize(${JSON.stringify({ v: 1, nodes: [{ id: "a", type: "mupload", x: 0, y: 0, fields }, ...(next ? [{ id: "b", type: next, x: 0, y: 0, fields: {} }] : [])], links: next ? [{ id: "l", from: { node: "a", port: "model" }, to: { node: "b", port: "model" } }] : [] })}), said = []; await NoodleApp.runGraph(g, { onStatus: (id, state, text) => { if (state === "error") said.push(text); } }); return { model: g.nodes[0].out.model, said: said.join() }; })()`);
    const far = "https://files.example.test/big.glb";
    ok((await app({ model: "", url: far })).model === far, "an app uses the link of a 3D input");
    ok((await app({ model: "data:model/gltf-binary;base64,AAAA", url: far })).model.startsWith("data:"), "a file picked in an app wins over the link");
    ok(/no 3D file/.test((await app({ model: "" })).said), "an app still asks for a file when there is no link either");
    for (const type of ["render3d", "slice-3d"]) {
      got = await app({ model: "", url: far }, type);
      ok(!await run("posts.length") && got.said.includes(unreadLink),
        `the app gives the same upload instructions without a paid request (${type}): ` + got.said);
    }
    // The form of an app takes the same files.
    for (const [type, name, about] of [["render3d", "robot.fbx", ["FBX · 2 KB", no("FBX", "Render 3D", "GLB, glTF")]], ["slice-3d", "cup.obj", ["OBJ · 1 KB", COLORS, no("OBJ", "Slice 3D", "GLB, glTF, PLY")]], ["render3d", "long.obj", ["OBJ · 1 KB", COLORS, no("OBJ", "Render 3D", "GLB, glTF")]], ["slice-3d", "cloud.ply", ["PLY · 1 KB"]], ["render3d", "cup.glb", []]]) {
      await send("Page.navigate", { url: origin + "/play.html?" + name }); await until(`location.search === "?${name}" && document.readyState === "complete" && !!window.NoodleApp`); await run(makeFiles);
      await run(`document.body.innerHTML = '<div id="app-inputs"></div><button id="app-run">Run</button><div id="app-status"></div><div id="app-output"></div>'; window.NOODLE_GRAPH = { v: 1, nodes: [{ id: "a", type: "mupload", x: 0, y: 0, fields: {} }, { id: "b", type: "${type}", x: 400, y: 0, fields: {} }], links: [{ id: "l", from: { node: "a", port: "model" }, to: { node: "b", port: "model" } }] }; NoodleApp.mount(); 0`); await until(`!!document.querySelector("#app-inputs input[type=file]")`, 8000);
      ok(await run(`[".fbx", ".obj", ".stl"].every((k) => document.querySelector("#app-inputs input[type=file]").accept.split(",").includes(k))`), "the form offers them");
      await run(`putFile(document.querySelector("#app-inputs input[type=file]"), fileOf("${name}"))`);
      const said = await run(`[...document.querySelectorAll("[data-mesh-about] div")].map((d) => d.textContent)`);
      ok(JSON.stringify(said) === JSON.stringify(about), `${name} in an app's form: ` + JSON.stringify(said));
      if (about.length > 1) for (const engine of ["0", "0", "1", "1"]) {
        await run(`localStorage.setItem("njs_engine", "${engine}"); document.querySelector("#app-status").textContent = ""; document.querySelector("#app-run").click()`); await until(`document.querySelector("#app-status").textContent.trim() || document.querySelector("#app-msg")?.textContent.trim()`, 8000).catch(() => {});
        const text = await run(`document.body.textContent`); ok(text.split(about.at(-1)).length === 3 && !await run("posts.length"), `…stops the run and says why (${type}, engine ${engine})`);
      }
    }
  } catch (e) { ok(false, e.message); }
  finally { socket?.close(); proc.kill("SIGKILL"); server.close(); await new Promise((r) => proc.exitCode != null || proc.signalCode ? r() : proc.once("exit", r)); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); }
}
