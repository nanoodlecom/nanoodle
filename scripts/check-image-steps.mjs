#!/usr/bin/env node
/**
 * What the Image, Edit and Inpaint steps send, and what their cards offer. Every case runs in the real editor and the real
 * player, twice on the built-in senders and twice on the bundled library, and all four requests have to be the same.
 * The model lists are trimmed copies of NanoGPT's (scripts/fixtures/image-steps.json). No key, no paid call.
 * Skipped when no browser is found.
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { chrome, withPage } from "./lib/chrome-page.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ image-steps: " + m); } };
if (!chrome) { console.log("⊘ image-steps: no Chrome, skipped"); process.exit(0); }
const LISTS = JSON.parse(readFileSync(new URL("./fixtures/image-steps.json", import.meta.url), "utf8"));

// Runs in the page before its own scripts: the model lists, canned replies, and every paid request kept for a look.
function stub(lists) {
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "offline-key"); localStorage.setItem("njs_engine", "0");
  const real = window.fetch, json = (o) => new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json" } }), later = window.setTimeout;
  window.posts = []; window.asked = [];   // asked: chat and decision requests
  window.fetch = async (input, opt = {}) => {
    const u = new URL(String(input.url || input), location.href);
    if (u.origin === location.origin || /^(blob|data):/.test(u.protocol)) return real(input, opt);
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Failed to fetch");
    if (u.pathname.startsWith("/api/video/status")) return json({ data: { status: "COMPLETED", output: /mesh/.test(u.search) ? { kind: "3d", model_url: "https://mesh.test/a.glb" } : { video: { url: location.origin + "/demo-sample.mp4" } } } });
    if (window.list && /image-models/.test(u.pathname) && !await window.list) return new Response("", { status: 503 });   // a list that comes late, or not at all
    if ((opt.method || "GET") === "GET") { const kind = (u.pathname.match(/\/api\/v1\/(image|video|3d)-models/) || [])[1]; return json({ object: "list", data: lists[kind === "3d" ? "model3d" : kind] || [] }); }
    if (!/generate-video|images\//.test(u.pathname)) { asked.push(opt.body || ""); return json({}); }
    const body = JSON.parse(opt.body); window.posts.push(body);
    return /video/.test(u.pathname) ? json({ runId: (/moge/.test(body.model) ? "mesh" : "r") + posts.length, status: "pending", cost: 0 }) : json({ data: Array.from({ length: window.gives || body.n || 1 }, (_, i) => body.prompt === "linked" ? { url: "https://slow.test/a.png" } : { b64_json: P[["dot", "dot2", "dot3", "wide"][i]].split(",")[1] }), cost: 0 });
  };
  window.setTimeout = (f, ms, ...a) => later(f, ms >= 2000 && ms <= 6000 ? 20 : ms === 10000 ? 200 : ms, ...a);   // no waiting between polls, and little for a slow picture
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  Object.defineProperty(HTMLImageElement.prototype, "src", { ...src, set(v) { if (!/slow\.test/.test(v)) src.set.call(this, v); } });   // a host that never answers
  const draw = (w, h, type, clear) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.fillStyle = "#28c"; x.fillRect(clear ? w / 4 : 0, 0, w, h); return c.toDataURL(type); };
  // White paint, on black when it is the mask that goes out.
  const paint = (f, black) => { const c = document.createElement("canvas"); c.width = 160; c.height = 90; const x = c.getContext("2d"); if (black) x.fillRect(0, 0, 160, 90); x.fillStyle = "#fff"; f(x); return c.toDataURL(); };
  const dab = (x) => { x.beginPath(); x.arc(70.5, 40, 22.3, 0, 7); x.fill(); };
  window.pictures = () => { window.P = { dot: draw(1, 1, "image/png"), dot2: draw(2, 1, "image/png"), dot3: draw(3, 1, "image/png"), wide: draw(160, 90, "image/png"), tall: draw(90, 160, "image/png"), sticker: draw(160, 90, "image/webp", true),
    shape: paint((x) => x.fillRect(40, 0, 160, 90), true), brush: paint(dab), painted: paint(dab, true), shade: paint((x) => { x.fillStyle = "#000"; x.fillRect(40, 0, 160, 90); }),
    drawn: paint((x) => { x.fillStyle = "#000"; x.beginPath(); x.roundRect(0, 0, 160, 90, 12); x.fill(); x.fillStyle = "#fff"; dab(x); }),
    svg: "data:image/svg+xml;base64," + btoa('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><circle cx="30" cy="20" r="15"/></svg>'), gif: "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==" }; };
  // cases → one graph. Each picture wire gets its own upload step, and a Resize step after it where the case asks for one.
  window.graphOf = (cases) => {
    const nodes = [], links = [];
    cases.forEach(({ id, type, fields, wires = {}, resize, name }, i) => {
      nodes.push({ id, type, name, x: 900, y: 500 * i, fields: { ...fields } });
      Object.entries(wires).forEach(([port, pic], j) => {
        if (pic.startsWith("step:")) { const [, node, out] = pic.split(":"); links.push({ id: "l_" + id + port, from: { node, port: out }, to: { node: id, port } }); return; }   // the output of another case
        if (pic.startsWith("text:")) { nodes.push({ id: id + "_" + port, type: "text", x: 0, y: 500 * i, fields: { text: pic.slice(5) } }); links.push({ id: "l_" + id + port, from: { node: id + "_" + port, port: "text" }, to: { node: id, port } }); return; }
        const from = id + "_" + port; nodes.push({ id: from, type: "upload", x: 300 * j, y: 500 * i, fields: { image: P[pic] } }); const last = resize ? from + "_small" : from;
        if (resize) { nodes.push({ id: last, type: "resize", x: 300 * j + 150, y: 500 * i, fields: resize }); links.push({ id: "r_" + from, from: { node: from, port: "image" }, to: { node: last, port: "image" } }); }
        links.push({ id: "l_" + from, from: { node: last, port: "image" }, to: { node: id, port } }); });
    });
    return { v: 1, nodes, links };
  };
  window.useLibrary = (on) => { localStorage.setItem("njs_engine", "0"); if (!on) return; localStorage.removeItem("njs_engine"); if (window.byLibrary != null) return; window.byLibrary = 0;
    const E = window.NanoodleEngine; for (const k of Object.keys(E.RUNNERS)) { const f = E.RUNNERS[k]; E.RUNNERS[k] = function (...a) { window.byLibrary++; return f.apply(this, a); }; } };
  window.tryJsonInput = async (player, lib, { port, text, optional, late, model }) => {
    useLibrary(lib); posts.length = 0;
    const steps = [
      { id: "make", type: "image", fields: { model: "nano-banana-2", size: "1k", prompt: "make" } },
      { id: "use", type: "edit", fields: { model: "gpt-image-2.6-flare", size: "1k", prompt: "use", modelOpts: { quality: "low" } },
        wires: { image: "step:make:image", [port]: late ? "step:later:text" : "text:" + text } },
    ];
    if (model) steps[1].wires.model = "text:" + model;
    if (late) steps.push({ id: "later", type: "join", fields: {}, wires: { a: "text:" + text } });
    const input = graphOf(steps);
    if (optional) input.nodes.find((n) => n.type === "text").fields.optional = true;
    let error = "", price = null, chip = "";
    if (player) {
      try { await NoodleApp.runGraph(NoodleApp.materialize(input), { onStatus: (id, status, msg) => { if (status === "error") error = msg; } }); }
      catch (e) { error = e.message; }
    } else {
      applyGraphData(input); price = nodeUnitUsd(byId("use"));
      chip = byId("use").el.querySelector("[data-mp]").textContent;
      await runGroup(["use"], undefined, true);
      error = byId("use").el.querySelector(".err")?.textContent || "";
    }
    return { sent: posts.map((p) => p.prompt).join(), quality: posts.at(-1)?.quality ?? null, error, price, chip };
  };
  // A photo put into a file box, and the width of every picture the requests since then carry.
  window.addPhoto = async (input, w = 3000, h = 2000) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); for (let i = 0; i < 300; i++) { x.fillStyle = `hsl(${i * 47} 70% 50%)`; x.fillRect((i * 733) % 2900, (i * 419) % 1900, 200, 150); }
    const files = new DataTransfer(); files.items.add(new File([await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9))], "photo.jpg", { type: "image/jpeg" })); input.files = files.files; input.dispatchEvent(new Event("change", { bubbles: true })); };
  window.widths = async () => JSON.stringify(Object.fromEntries((await Promise.all(posts.splice(0).map(async (p) => [p.prompt || [p.model, p.upscale_factor].join(" ").trim(), await Promise.all([p.imageDataUrl, p.maskDataUrl].flat().filter(Boolean).map((u) => new Promise((r) => { const img = new Image(); img.onload = () => r(img.naturalWidth); img.src = u; })))]))).sort()));
  // A request, with a picture named after the one it carries.
  window.sent = () => JSON.stringify(posts.splice(0), (k, v) => typeof v === "string" && /^data:/.test(v) ? Object.keys(P).find((n) => P[n] === v) || v.slice(0, 22) : v);
  // The editor ignores a second start while the first group is still active.
  // Never drain a partial request list or start another round on a timeout.
  window.captureRound = async (start, label) => {
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = later(() => reject(new Error(label + " timed out after " + posts.length + " requests")), 240000);
    });
    try {
      await Promise.race([start(), deadline]);
      return sent();
    } finally { clearTimeout(timer); }
  };
}

// id = the prompt, so a request can be told from the others; a step without a prompt is found by its model.
// pick: the model chosen on the card afterwards. want: what has to be in the request, undefined = must be absent.
const CASES = [
  // The card's own aspect wins over the copy older graphs keep in modelOpts.
  { id: "card", type: "edit", fields: { model: "nano-banana-3", size: "1k", aspect: "16:9", modelOpts: { aspect_ratio: "3:4" } }, wires: { image: "wide" }, want: { aspect_ratio: "16:9" } },
  { id: "old card", type: "edit", fields: { model: "nano-banana-3", size: "1k", modelOpts: { aspect_ratio: "3:4" } }, wires: { image: "wide" }, want: { aspect_ratio: "3:4" } },
  // Another model gets only the settings it declares. The model a setting was saved for keeps them all, declared or not.
  { id: "gif", type: "image", fields: { model: "gpt-image-2.6-flare", size: "1k", modelOpts: { output_format: "gif", frame_count: 7, background: "opaque", quality: "medium" } }, want: { output_format: "gif", frame_count: 7, background: "opaque", quality: "medium" } },
  { id: "gif to banana", type: "image", fields: { model: "gpt-image-2.6-flare", size: "1k", modelOpts: { output_format: "gif", frame_count: 7, background: "opaque", quality: "medium" } }, pick: "nano-banana-3", want: { background: "opaque", output_format: undefined, frame_count: undefined, quality: undefined } },
  { id: "vector", type: "edit", fields: { model: "ideogram/vector", size: "auto", modelOpts: { vector_operation: "convert", mode: "default" } }, wires: { image: "wide" }, want: { vector_operation: "convert", mode: "default" } },
  { id: "vector to banana", type: "edit", fields: { model: "ideogram/vector", size: "auto", modelOpts: { vector_operation: "convert", mode: "default" } }, wires: { image: "wide" }, pick: "nano-banana-3", want: { vector_operation: undefined, mode: undefined } },
  // A model that takes no instruction runs without one, and gets none even when one was typed.
  { id: "cutout", silent: true, type: "edit", fields: { model: "bria/rmbg-3", size: "auto" }, wires: { image: "wide" }, want: { prompt: undefined, imageDataUrl: "wide" } },
  { id: "denoise", silent: true, type: "edit", fields: { model: "topaz-denoise-max", size: "source", prompt: "left over" }, wires: { image: "wide" }, want: { prompt: undefined, imageDataUrl: "wide" } },
  { id: "eraser", silent: true, type: "inpaint", fields: { model: "flux-pro/v1/erase", size: "auto" }, wires: { image: "wide", mask: "wide" }, want: { prompt: undefined, imageDataUrl: "wide" } },
  // These read an instruction as a hint: a blank one is not sent, a typed one is.
  { id: "guided", silent: true, type: "edit", fields: { model: "bria/remove-background-guided", size: "auto", prompt: " " }, wires: { image: "wide" }, want: { prompt: undefined, imageDataUrl: "wide" } },
  { id: "hinted", type: "edit", fields: { model: "bytedance/seedream-v5.5/layer-decomposition", size: "1k" }, wires: { image: "wide" }, want: { prompt: "hinted" } },
  // A cutout as a mask: its shape is white, also when it is one flat tone. Brush strokes keep their soft edges, and a mask that is black and
  // white already stays as it is when its corners are see-through.
  { id: "cutout mask", type: "inpaint", fields: { model: "pruna-ai/p-image/edit", size: "auto" }, wires: { image: "wide", mask: "sticker" }, want: { maskDataUrl: "shape" } },
  { id: "brushed", type: "inpaint", fields: { model: "pruna-ai/p-image/edit", size: "auto" }, wires: { image: "wide", mask: "brush" }, want: { maskDataUrl: "painted" } },
  { id: "flat mask", type: "inpaint", fields: { model: "pruna-ai/p-image/edit", size: "auto" }, wires: { image: "wide", mask: "shade" }, want: { maskDataUrl: "shape" } },
  { id: "drawn mask", type: "inpaint", fields: { model: "pruna-ai/p-image/edit", size: "auto" }, wires: { image: "wide", mask: "drawn" }, want: { maskDataUrl: "painted" } },
  // A reference model the list calls text-to-image, and a try-on model with both of its pictures.
  { id: "klein", type: "edit", fields: { model: "flux-2-klein-4b", size: "1024x1024" }, wires: { image: "wide", image2: "tall" }, want: { imageDataUrl: ["wide", "tall"] } },
  { id: "try-on", type: "edit", fields: { model: "bria/virtual-try-on", size: "auto" }, wires: { image: "tall", image2: "wide" }, want: { imageDataUrl: ["tall", "wide"] } },
  // "match source" sends the listed shape nearest to the picture. A saved card without that wish keeps its shape.
  { id: "wide", type: "edit", fields: { model: "flux-2-klein-4b", size: "1024*1024", matchSource: true }, wires: { image: "wide" }, want: { size: "1280*720" } },
  { id: "tall", type: "edit", fields: { model: "gpt-image-2.6-flare", size: "2k", aspect: "1:1", matchSource: true }, wires: { image: "tall" }, want: { size: "2k", aspect_ratio: "9:16" } },
  { id: "tall inpaint", type: "inpaint", fields: { model: "bria-fibo", size: "1:1", matchSource: true }, wires: { image: "tall", mask: "tall" }, want: { size: "9:16" } },
  { id: "auto", type: "edit", fields: { model: "nano-banana-3", size: "1k", aspect: "1:1", matchSource: true }, wires: { image: "tall" }, want: { aspect_ratio: "auto" } },
  { id: "auto to klein", type: "edit", fields: { model: "nano-banana-3", size: "1k", aspect: "auto" }, wires: { image: "wide" }, pick: "flux-2-klein-4b", want: { size: "1280*720" } },
  // The shape someone chose stays when the model changes. "auto" as the one size next to an aspect is no wish for the source shape.
  { id: "kept shape", type: "edit", fields: { model: "pruna-ai/p-image/edit", size: "auto", aspect: "9:16" }, wires: { image: "wide" }, pick: "nano-banana-3", want: { aspect_ratio: "9:16" } },
  { id: "kept square", type: "inpaint", fields: { model: "pruna-ai/p-image/edit", size: "auto", aspect: "1:1" }, wires: { image: "wide", mask: "wide" }, pick: "bria-fibo", want: { size: "1:1" } },
  { id: "kept, wired", type: "edit", fields: { model: "pruna-ai/p-image/edit", size: "auto", aspect: "9:16" }, wires: { image: "wide", model: "text:nano-banana-3" }, want: { model: "nano-banana-3", aspect_ratio: "9:16" } },
  { id: "auto, wired", type: "edit", fields: { model: "pruna-ai/p-image/edit", size: "auto", aspect: "match_input_image" }, wires: { image: "wide", model: "text:flux-2-klein-4b" }, want: { model: "flux-2-klein-4b", size: "1280*720" } },
  // The nearest shape comes first, then the number of pixels. A picture that never loads leaves the saved shape, and holds up no result.
  { id: "small start", type: "edit", fields: { model: "z-image-turbo-image-to-image", size: "256*256", matchSource: true }, wires: { image: "wide" }, want: { size: "1280*720" } },
  { id: "large start", type: "edit", fields: { model: "seedream-v4.5", size: "1920x1920", matchSource: true }, wires: { image: "tall" }, want: { size: "2304x4096" } },
  { id: "linked", type: "image", fields: { model: "nano-banana-2", size: "1k" } },
  { id: "slow link", type: "edit", fields: { model: "flux-2-klein-4b", size: "1024*1024", matchSource: true }, wires: { image: "step:linked:image" }, want: { size: "1024*1024" } },
  { id: "slow upscale", type: "edit", fields: { model: "topaz-image-upscale", size: "scale" }, wires: { image: "step:linked:image" }, want: { imageDataUrl: "https://slow.test/a.png" } },
  { id: "saved square", type: "edit", fields: { model: "flux-2-klein-4b", size: "1024*1024" }, wires: { image: "wide" }, want: { size: "1024*1024" } },
  { id: "saved without size", type: "edit", fields: { model: "flux-2-klein-4b" }, wires: { image: "wide" }, want: { size: "1024*1024" } },
  // Models take PNG, JPEG or WebP. Other pictures are drawn to a PNG, and Resize keeps what is see-through.
  { id: "vector logo", type: "edit", fields: { model: "nano-banana-3" }, wires: { image: "svg", image2: "wide" }, want: { imageDataUrl: ["data:image/png;base64,", "wide"] } },
  { id: "gif still", type: "ivideo", fields: { model: "vidu-q4" }, wires: { image: "gif" }, want: { imageDataUrl: "data:image/png;base64," } },
  { id: "webp", type: "edit", fields: { model: "nano-banana-3" }, wires: { image: "sticker" }, want: { imageDataUrl: "sticker" } },
  { id: "small sticker", type: "edit", fields: { model: "nano-banana-3" }, wires: { image: "sticker" }, resize: { mode: "fit", width: 80 }, want: { imageDataUrl: "data:image/png;base64," } },
  // The settings a model declares can be set on the card. One that stops applying is not sent, and what only the saved graph knows stays.
  { id: "draft", type: "image", fields: { model: "gpt-image-2.6-flare", size: "1k" }, set: [["quality", "low"], ["output_format", "jpeg"], ["output_compression", "70"], ["background", "opaque"], ["background", ""]],
    want: { quality: "low", output_format: "jpeg", output_compression: 70, background: undefined, complexity: undefined } },
  { id: "png again", type: "image", fields: { model: "gpt-image-2.6-flare", size: "1k" }, set: [["output_format", "jpeg"], ["output_compression", "70"], ["output_format", "png"]], want: { output_format: "png", output_compression: undefined } },
  { id: "upscale", type: "edit", fields: { model: "topaz-image-upscale", size: "scale" }, wires: { image: "wide" }, set: [["upscale_factor", "4"], ["topaz_model", "Bloom"], ["bloom_creativity", "7"], ["topaz_model", "CGI"]],
    want: { size: "scale", topaz_model: "CGI", upscale_factor: 4, bloom_creativity: undefined } },
  { id: "layers", type: "edit", fields: { model: "nano-banana-3", size: "1k", modelOpts: { nano_banana_3_mode: "layer-decomposition", num_layers: 4, resolution: "1k" } }, wires: { image: "wide" }, set: [["enable_web_search", true], ["system_prompt", "Be brief."]],
    want: { nano_banana_3_mode: "layer-decomposition", num_layers: 4, resolution: "1k", enable_web_search: true, system_prompt: "Be brief." } },
  // Settings that NanoGPT documents and the model list leaves out. One picture becomes one SVG, whatever number is saved.
  { id: "see-through", type: "image", fields: { model: "openai/gpt-image-2.5/flare/text-to-image", size: "1k" }, set: [["quality", "max"], ["background", "transparent"]], want: { quality: "max", background: "transparent" } },
  { id: "trace", type: "edit", fields: { model: "ideogram/vector", size: "auto", variations: "3" }, wires: { image: "wide" }, set: [["vector_operation", "convert"], ["mode", "simple"]], want: { vector_operation: "convert", mode: "simple", n: 1 } },
  // Those of the table in lib/image-settings.js. One that is back on its default is not sent, and one set for another choice neither.
  { id: "crop", type: "edit", silent: true, fields: { model: "Cropper", size: "auto" }, wires: { image: "wide" }, set: [["output_aspect_ratio", "16:9"], ["crop_anchor", "top"], ["crop_aspect_ratio_mode", "custom"], ["output_aspect_ratio_custom", "5:4"]],
    want: { crop_aspect_ratio_mode: "custom", output_aspect_ratio_custom: "5:4", crop_anchor: "top", output_aspect_ratio: undefined } },
  { id: "enlarge", type: "edit", silent: true, fields: { model: "seedvr2-image", size: "4k" }, wires: { image: "wide" }, set: [["upscale_mode", "factor"], ["upscale_factor", "4"], ["output_format", "png"], ["output_format", "jpeg"]],
    want: { upscale_mode: "factor", upscale_factor: "4", output_format: undefined, target_megapixels: undefined } },
  { id: "widen", type: "edit", fields: { model: "bria/fibo-edit-1.5/expand", size: "auto" }, wires: { image: "wide" }, set: [["aspect_ratio", "16:9"]], want: { aspect_ratio: "16:9" } },
  { id: "widen, untouched", type: "edit", fields: { model: "bria/fibo-edit-1.5/expand", size: "auto" }, wires: { image: "wide" }, want: { aspect_ratio: undefined } },
  { id: "checkpoint", type: "image", fields: { model: "cyberrealistic-xl", size: "1024x1024" }, set: [["steps", "30"], ["CFGScale", "5.5"], ["CFGScale", "7"]], want: { steps: 30, CFGScale: undefined } },
  { id: "checkpoint, wired", type: "image", fields: { model: "cyberrealistic-xl", size: "1024x1024" }, wires: { "modelOpts.steps": "text:12 steps", "modelOpts.CFGScale": "text:99" }, want: { steps: 12, CFGScale: 15 } },
  { id: "checkpoint to kontext", type: "image", fields: { model: "cyberrealistic-xl", size: "1024x1024", modelOpts: { steps: 30, CFGScale: 5 } }, pick: "flux-kontext", want: { steps: undefined, CFGScale: undefined, guidance_scale: undefined } },
  // The list rules a background out beside precise edits. The choices of the Upscaler are numbers, and a wire gets the nearest.
  { id: "precise", type: "edit", fields: { model: "ideogram/v4.6", size: "auto" }, wires: { image: "wide" }, set: [["background", "transparent"], ["edit_precision", "high"]], want: { edit_precision: "high", background: undefined } },
  { id: "twice", silent: true, type: "edit", fields: { model: "Upscaler", size: "1024x1024" }, wires: { image: "wide", "modelOpts.upscaling_resize": "text:3" }, want: { upscaling_resize: 2 } },
  // Half a factor means nothing to a model that takes whole ones. A wired factor counts although the typed model has another size.
  { id: "half", type: "edit", fields: { model: "bria/upscale-exact", size: "scale", modelOpts: { upscale_factor: 2.5 } }, wires: { image: "wide" }, pick: "topaz-image-upscale", want: { upscale_factor: undefined } },
  { id: "half, wired", type: "edit", fields: { model: "bria/upscale-exact", size: "scale", modelOpts: { upscale_factor: 2.5 } }, wires: { image: "wide", model: "text:topaz-image-upscale" }, want: { model: "topaz-image-upscale", upscale_factor: undefined } },
  { id: "factor, wired", type: "edit", fields: { model: "nano-banana-2", size: "1k" }, wires: { image: "wide", model: "text:topaz-image-upscale", "modelOpts.upscale_factor": "text:4" }, want: { size: "scale", upscale_factor: 4 } },
  { id: "ten layers", type: "edit", fields: { model: "bytedance/seedream-v5.5/layer-decomposition", size: "1k" }, wires: { image: "wide" }, set: [["max_images", "10"], ["output_format", "jpeg"]], want: { max_images: 10, output_format: "jpeg" } },
  { id: "lora", type: "edit", fields: { model: "blackforestlabs/flux-3/klein/edit-image", size: "1024x1024", loras: [{ url: "https://huggingface.co/a/b/resolve/main/c.safetensors", strength: "0.5" }] }, wires: { image: "wide" }, want: { lora_url_1: "https://huggingface.co/a/b/resolve/main/c.safetensors", lora_scale_1: 0.5 } },
  // Whole JSON wires replace stored settings even when a wire picks the model. An individual setting wins last.
  { id: "wired object", type: "image", fields: { model: "flux-kontext", size: "1024x1024", modelOpts: { guidance_scale: 4 } },
    wires: { modelOpts: 'text:{"kontext_max_mode":true}' }, want: { kontext_max_mode: true, guidance_scale: undefined } },
  { id: "wired object and quality", type: "edit", fields: { model: "nano-banana-2", size: "1k", modelOpts: { background: "opaque" } },
    wires: { image: "wide", model: "text:gpt-image-2.6-flare", "modelOpts.quality": "text:high", modelOpts: 'text:{"quality":"low","output_format":"jpeg"}' },
    want: { model: "gpt-image-2.6-flare", quality: "high", output_format: "jpeg", background: undefined } },
  { id: "wired list", type: "inpaint", fields: { model: "blackforestlabs/flux-3/klein/edit-image", size: "1024x1024" },
    wires: { image: "wide", mask: "shape", loras: 'text:[null,{"url":" "},{"url":"https://huggingface.co/a/b/resolve/main/c.safetensors","strength":0.75}]' },
    want: { lora_url_1: "https://huggingface.co/a/b/resolve/main/c.safetensors", lora_scale_1: 0.75, lora_url_2: undefined } },
  { id: "wired blank rows", type: "edit", fields: { model: "blackforestlabs/flux-3/klein/edit-image", size: "1024x1024" },
    wires: { image: "wide", loras: 'text:[null,{},{"url":" "}]' }, want: { lora_url_1: undefined } },
  // Every picture of a run goes on through the second output, the picked one through the first.
  { id: "several", type: "image", fields: { model: "nano-banana-2", size: "1k", variations: "3" }, want: { n: 3 } },
  { id: "all of them", type: "edit", fields: { model: "nano-banana-3" }, wires: { image: "step:several:images", image2: "wide" }, want: { imageDataUrl: ["dot", "dot2", "dot3", "wide"] } },
  { id: "first of them", type: "ivideo", fields: { model: "vidu-q4" }, wires: { image: "step:several:images" }, want: { imageDataUrl: "dot" } },
  { id: "patch the first", type: "inpaint", fields: { model: "pruna-ai/p-image/edit" }, wires: { image: "step:several:images", mask: "wide" }, want: { imageDataUrl: "dot" } },
  { id: "wear the first", type: "edit", fields: { model: "bria/virtual-try-on" }, wires: { image: "step:several:images", image2: "wide" }, want: { imageDataUrl: ["dot", "wide"] } },   // one place per picture
  { id: "wear the first, wired", type: "edit", fields: { model: "nano-banana-3" }, wires: { image: "wide", image2: "step:several:images", model: "text:bria/virtual-try-on" }, want: { imageDataUrl: ["wide", "dot"] } },
  { id: "all as references", type: "ivideo", fields: { model: "vidu-q4" }, wires: { image: "wide", ref1: "step:several:images" }, want: { imageDataUrl: "wide", reference_images: ["dot", "dot2", "dot3"] } },
  { id: "one of them", type: "edit", fields: { model: "nano-banana-3" }, wires: { image: "step:several:image" }, want: { imageDataUrl: "dot", n: 1 } },
  // Each picture has an output of its own as well. Edit and Inpaint make several too, and give the picked one first.
  { id: "edit set", type: "edit", fields: { model: "pruna-ai/p-image/edit", variations: "2", sel: 1 }, wires: { image: "step:several:picture3" }, want: { imageDataUrl: "dot3", n: 2 } },
  { id: "both", type: "edit", fields: { model: "nano-banana-3" }, wires: { image: "step:edit set:picture1", image2: "step:edit set:image" }, want: { imageDataUrl: ["dot", "dot2"] } },
  { id: "patch set", type: "inpaint", fields: { model: "pruna-ai/p-image/edit", variations: "9" }, wires: { image: "step:edit set:picture2", mask: "wide" }, want: { imageDataUrl: "dot2", n: 4 } },
  { id: "wired set", type: "edit", fields: { model: "pruna-ai/p-image/edit" }, wires: { image: "wide", variations: "text:3" }, want: { n: 3 } },
];
// Which picker offers what. Left: models a step has no port for. Right: the step that does have it.
const OFFERED = {
  image: ["meta/muse-image/text-to-image", "bytedance/seedream-v5.5/edit", "flux-2-klein-4b"],   // seedream's tags say it also starts from text
  edit: ["sam3-image", "qwen-image-2.1/edit", "flux-2-klein-4b", "bria/product-holding", "bria/rmbg-3"],
  inpaint: ["flux-pro/v1/erase", "pruna-ai/p-image/edit"],
  tvideo: ["ltx-2-19b"], ivideo: ["kandinsky6-lite", "vidu-q4", "davinci-magihuman", "alibaba/wan-3.0/reference-to-video"], vedit: ["wan-22-animate", "blackforestlabs/flux-3/edit-video", "veed/lipsync-v2"],
  lipsync: ["kling-v2-avatar-standard", "longcat-avatar-1.6", "music-video-generator", "heygen/avatar-6"],
};
const HIDDEN = {
  image: ["sam3-image", "qwen-image-2.1/edit", "bria/virtual-try-on", "flux-pro/v1/vto", "flux-pro/v1/erase"], edit: ["flux-pro/v1/erase"], inpaint: ["flux-2-klein-4b"],
  tvideo: ["music-video-generator"], ivideo: ["wan-22-animate", "kling-v2-avatar-standard", "longcat-avatar-1.6", "music-video-generator", "heygen/avatar-6"],
  vedit: ["heygen/avatar-6"], lipsync: ["wan-22-animate", "veed/lipsync-v2"],
};
const offers = (where, lists) => { for (const [type, ids] of Object.entries(lists)) {
  for (const id of OFFERED[type]) ok(ids.includes(id), `${where}: ${type} offers ${id}`);
  for (const id of HIDDEN[type]) ok(!ids.includes(id), `${where}: ${type} leaves out ${id}`);
} };
// A saved card keeps a model its picker no longer offers, and says where it runs.
const KEPT = [["image", "sam3-image", "This model needs a picture. Use it on the Edit step."], ["edit", "flux-pro/v1/erase", "This model needs a brushed area. Use it on the Inpaint step."],
  ["ivideo", "kling-v2-avatar-standard", "This model needs a sound. Use it on the Avatar / lipsync step."], ["ivideo", "wan-22-animate", "This model needs a video. Use it on the Video edit step."],
  ["vedit", "veed/lipsync-v2", ""], ["vedit", "heygen/avatar-6", "This model needs a sound. Use it on the Avatar / lipsync step."], ["edit", "google/virtual-try-on", "needs 2 images (person, garment)"], ["edit", "qwen-image-2.1/edit", ""]];

const APP = '<div id="app-inputs"></div><div class="run-row"><button id="app-run">Run</button></div><div id="app-status"></div><div id="app-output"></div>';
// The player picks with its own copy of the rules.
const PLAY = readFileSync(new URL("../play.html", import.meta.url), "utf8");
const suits = vm.runInNewContext(readFileSync(new URL("./lib/video-reference.js", import.meta.url), "utf8") + PLAY.slice(PLAY.indexOf("const INPAINT_OK = {"), PLAY.indexOf("function isDecisionRaw(m)")) + "; modelSuits", { isDecisionRaw: () => false });
offers("player", Object.fromEntries(Object.keys(OFFERED).map((type) => [type, LISTS[/video$|vedit|lipsync/.test(type) ? "video" : "image"].filter((m) => suits(type, m)).map((m) => m.id)])));

await withPage(`(${stub})(${JSON.stringify(LISTS)});`, async ({ run, until, open }) => {
  const graph = CASES.map((c) => ({ ...c, name: c.id, fields: { ...(c.silent ? {} : { prompt: c.id }), ...c.fields } }));
  const rounds = async (where, start) => {
    const seen = [];
    for (let i = 0; i < 4; i++) {
      if (i === 2) await until("!!window.NanoodleEngine");
      await run(`useLibrary(${i > 1}), 0`);
      const label = JSON.stringify(where + " round " + (i + 1));
      seen.push(JSON.parse(await run(`captureRound(() => ${start}, ${label})`)));
    }
    ok(await run("byLibrary") > 0, where + ": the later runs used the bundled library");
    for (const c of CASES) {
      const mine = seen.map((posts) => posts.filter((p) => c.silent ? p.model === (c.pick || c.fields.model) : p.prompt === c.id));
      ok(mine.every((p) => p.length === 1), `${where}, ${c.id}: sent once in each run, not ${mine.map((p) => p.length)}`);
      ok(new Set(mine.map((p) => JSON.stringify(p[0], Object.keys(p[0] || {}).sort()))).size === 1, `${where}, ${c.id}: the built-in senders and the library send the same request: ${JSON.stringify(mine)}`);
      for (const [key, value] of Object.entries(c.want || {})) for (const [p] of mine) if (p && JSON.stringify(p[key]) !== JSON.stringify(value)) { ok(false, `${where}, ${c.id}: ${key} is ${JSON.stringify(p[key])}, not ${JSON.stringify(value)}`); break; }
    }
  };

  await open("/", "typeof catalogs !== 'undefined' && ['image', 'video'].every((k) => catalogs[k]?.length) && !!loadNjsEngine()");
  await run(`pictures(), applyGraphData(graphOf(${JSON.stringify(graph)})), 0`);
  await run(`for (const c of ${JSON.stringify(CASES.filter((c) => c.pick))}) { byId(c.id).el.querySelector(".modelpick").click(); picker.onPick(c.pick); closePicker(); }`);
  ok(await run(`["cutout", "eraser", "card"].map((id) => byId(id).el.querySelector("[data-instruction]").hidden).join()`) === "true,true,false", "editor: the instruction box is hidden for models that take none");
  ok(await run(`["guided", "hinted", "card"].map((id) => byId(id).el.querySelector("[data-instruction] label").textContent).join()`) === "edit instruction (optional),edit instruction (optional),edit instruction", "editor: a box that can stay empty says so");
  // Read on a new card, because any later change on the canvas puts it right.
  ok(await run(`["cutout", "card"].map((id) => { const n = addNode("edit", 3000, 0, { model: byId(id).fields.model }), tab = n.el.querySelector("[data-instruction] .fieldport").tabIndex; deleteNodes([n.id]); return tab; }).join()`) === "-1,0", "editor: Tab skips the socket of an instruction that is not taken");
  offers("editor", JSON.parse(await run(`JSON.stringify(Object.fromEntries(${JSON.stringify(Object.keys(OFFERED))}.map((type) => { const t = NODE_TYPES[type]; return [type, catalogs[t.modelKind].filter((m) => passesFilter(m, t.modelFilter)).map((m) => m.id)]; })))`)));
  const cards = JSON.parse(await run(`{ const at = graph.nodes.length; ${JSON.stringify(KEPT)}.forEach(([type, model]) => addNode(type, 3000, 0, { model })); const all = graph.nodes.slice(at); const out = all.map((n) => [n.fields.model, n.el.querySelector("[data-mw]").textContent]); deleteNodes(all.map((n) => n.id)); JSON.stringify(out); }`));
  KEPT.forEach(([type, model, note], i) => ok(cards[i][0] === model && cards[i][1].replace("⚠ ", "") === note, `editor: a saved ${type} card keeps ${model} and says "${note}", not ${JSON.stringify(cards[i])}`));
  // A new card follows its picture; the card shows it, prices a size that is still open as a floor, and lets go when a shape is picked.
  const fresh = JSON.parse(await run(`(() => { const out = [["edit", "nano-banana-3"], ["edit", "gpt-image-2"], ["inpaint", "pruna-ai/p-image/edit"], ["image", "gpt-image-2"]].map(([type, model]) => { const n = addNode(type, 3000, 0, { model }), shape = [...n.el.querySelectorAll('[data-df]:not([data-df="variations"])')].pop();
      const row = [n.fields.aspect || n.fields.size, shape.selectedOptions[0].text, n.el.querySelector("[data-mp]").textContent.startsWith("from "), !!n.fields.matchSource]; if (type === "edit") { shape.value = shape.options[2].value; shape.dispatchEvent(new Event("change")); row.push(!!n.fields.matchSource); } deleteNodes([n.id]); return row; }); return JSON.stringify(out); })()`));
  ok(JSON.stringify(fresh) === JSON.stringify([["auto", "auto", false, true, false], ["1024x1024", "match source", true, true, false], ["match_input_image", "match_input_image", false, true], ["1024x1024", "1024x1024", false, false]]), "editor: new cards start on the shape of their picture: " + JSON.stringify(fresh));
  ok(await run(`["one of them", "saved square"].map((id) => "variations" in byId(id).fields).join() + byId("one of them").el.querySelector('[data-df="variations"]').value`) === "false,false1", "editor: a saved Edit card stays as it is and shows one variation");
  // The other outputs are drawn when there can be several pictures, and only steps that take a list accept the wire of all.
  const ports = JSON.parse(await run(`(() => { const row = (n) => [...n.el.querySelectorAll('.port[data-dir="out"]')].map((x) => x.dataset.port).join(), out = [row(byId("several"))];
    const n = addNode("image", 3000, 0, { model: "nano-banana-2" }); out.push(row(n)); const v = n.el.querySelector('[data-df="variations"]'); v.value = "2"; v.dispatchEvent(new Event("change")); out.push(row(n));
    const made = [n]; const to = (type, port) => { const x = addNode(type, 3400, 0, {}); made.push(x); return connect(n.id, "images", x.id, port); };
    out.push(to("edit", "image"), to("decide", "img1"), to("llm", "img1"), to("ivideo", "image"), to("resize", "image")); const late = addNode("resize", 3400, 0, {}); made.push(late); const vto = addNode("edit", 3400, 0, { model: "bria/virtual-try-on" }); made.push(vto); out.push(connect(n.id, "images", vto.id, "image")); out.push(connect(n.id, "picture2", late.id, "image"));
    v.value = "1"; v.dispatchEvent(new Event("change")); out.push(row(n)); deleteNodes(made.slice(1).map((x) => x.id)); updateNodePrice(n); out.push(row(n)); deleteNodes([n.id]); return JSON.stringify(out); })()`));
  ok(JSON.stringify(ports) === JSON.stringify(["image,images,picture1,picture2,picture3", "image", "image,images,picture1,picture2", true, true, true, false, false, false, true, "image,images,picture2", "image"]), "editor: the output for all pictures: " + JSON.stringify(ports));
  // Many pictures wait behind a button, a wired one is shown. A set or layers can be any number, so there is always one more to wire.
  const folded = JSON.parse(await run(`(() => { const n = addNode("edit", 3000, 0, { model: "meta/muse-image/text-to-image", variations: "8" }), to = addNode("resize", 3400, 0, {}), out = [], seen = () => out.push([...n.el.querySelectorAll('.col.out .prow:not([hidden]) .port')].map((x) => x.dataset.port.replace("picture", "")).join());
    seen(); connect(n.id, "picture7", to.id, "image"); seen(); const more = n.el.querySelector("[data-morepics]"); more.focus(); more.click(); seen(); out.push(document.activeElement.dataset.port); n.fields = { ...n.fields, model: "seedream-v4.5-sequential", variations: "1" }; removeLink(graph.links.at(-1).id); seen(); connect(n.id, "picture2", to.id, "image"); seen(); deleteNodes([n.id, to.id]); return JSON.stringify(out); })()`));
  ok(JSON.stringify(folded) === JSON.stringify(["image,images,1,2,3,4", "image,images,1,2,3,4,7", "image,images,1,2,3,4,5,6,7,8", "picture5", "image,images,1,2", "image,images,1,2,3"]), "editor: the outputs of a set: " + JSON.stringify(folded));
  // The options panel: set by hand on the cards above, prices that follow, and the same numbers in the player.
  await run(`window.setOpt = (n, key, v) => { const x = n.el.querySelector('[data-of="' + key + '"]'); if (!x) return; if (x.type === "checkbox") x.checked = v; else x.value = v; x.dispatchEvent(new Event(x.type === "checkbox" ? "change" : "input")); };
    for (const c of ${JSON.stringify(CASES.filter((c) => c.set))}) for (const [k, v] of c.set) setOpt(byId(c.id), k, v)`);
  const panel = JSON.parse(await run(`(() => { const out = [["image", "ideogram/v4/fast", "rendering_speed", "TURBO"], ["image", "nano-banana-3", "enable_web_search", true], ["edit", "topaz-image-upscale", "topaz_model", "Wonder 4"], ["edit", "bria/rmbg-3", "", ""],
      ["image", "gpt-image-1", "quality", "medium"], ["image", "gpt-image-2", "quality", "high"], ["edit", "ideogram/vector", "vector_operation", "convert"], ["image", "ideogram/vector", "", ""], ["image", "gpt-image-2.6-flare", "quality", "xhigh"], ["image", "kitani/morgana-v1.2", "quality", "high"],
      ["image", "flux-kontext", "kontext_max_mode", true], ["edit", "ideogram/vector", "quality", "high"], ["image", "ideogram/vector", "quality", "low"], ["image", "riverflow-2.0-pro", "version", "2.7-pro"], ["image", "midjourney/text-to-image", "hd", true],
      ["edit", "krea/v3/lora", "reasoning_level", "high"], ["edit", "clarity-ai-pro-upscaler", "target_megapixels", "8"], ["edit", "clarity-ai-pro-upscaler", "target_megapixels", "2"], ["edit", "bria/upscale-exact", "upscale_factor", "3"]].map(([type, model, key, v]) => {
      const n = addNode(type, 3000, 0, { model }), price = () => n.el.querySelector("[data-mp]").textContent, row = [[...n.el.querySelectorAll("[data-of]")].map((x) => x.dataset.of).join(), "modelOpts" in n.fields, price()]; setOpt(n, key, v); row.push(price(), nodeUnitUsd(n)); deleteNodes([n.id]); return row; }); return JSON.stringify(out); })()`));
  ok(JSON.stringify(panel) === JSON.stringify([["rendering_speed,expansion_model,output_format", false, "$0.010/img", "$0.005/img", 0.00525], ["thinking_level,enable_web_search,output_format,background,system_prompt", false, "$0.036/img", "$0.050/img", 0.04952],
    ["topaz_model,output_format,upscale_factor", false, "from $0.080/img", "from $0.100/img", 0.1], ["", false, "$0.018/img", "$0.018/img", 0.018],
    ["quality,background", false, "$0.284/img", "$0.284/img", 0.2839], ["quality", false, "$0.066/img", "from $0.066/img", 0.06551], ["vector_operation,quality", false, "$0.272/img", "$0.170/img", 0.17], ["quality", false, "$0.272/img", "$0.272/img", 0.272], ["quality,complexity,output_format,background", false, "$0.090/img", "from $0.090/img", 0.089556], ["quality", false, "$0.010/img", "$0.010/img", 0.01],
    ["kontext_max_mode,guidance_scale", false, "$0.040/img", "$0.080/img", 0.08], ["vector_operation,quality", false, "$0.272/img", "from $0.340/img", 0.34], ["quality", false, "$0.272/img", "$0.221/img", 0.221], ["version,transparency", false, "$0.150/img", "from $0.130/img", 0.13],
    ["version,hd,quality,stylize,chaos,weird", false, "$0.400/run ×4", "$0.600/run ×4", 0.6], ["reasoning_level,negative_prompt,output_format", false, "$0.120/img", "$0.160/img", 0.16], ["target_megapixels,creativity", false, "$0.120/img", "from $0.120/img", 0.12],
    ["target_megapixels,creativity", false, "$0.120/img", "$0.120/img", 0.12], ["upscale_factor,preserve_alpha,output_format", false, "from $0.080/img", "from $0.080/img", 0.08]]), "editor: the options panel and its prices: " + JSON.stringify(panel));
  ok(await run(`(() => { const n = byId("lora"), box = n.el.querySelector("[data-loraparams]"); return [!!box.querySelector("[data-lu]"), !!box.querySelector("[data-loraeg]"), n.el.querySelector("[data-mp]").textContent, workflowCost([n]).exact].join("|"); })()`) === "true|false|from $0.009/img|false", "editor: a LoRA on FLUX.3 Klein, whose own price is not listed");
  // A typed number keeps to its limits, and the box shows what is sent. A choice between numbers goes out as a number.
  const typed = JSON.parse(await run(`(() => { const out = [["image", "cyberrealistic-xl", "steps", ["500", "-3", "20", "12.4"]], ["edit", "Upscaler", "upscaling_resize", ["4", "2"]], ["edit", "topaz-image-upscale", "upscale_factor", ["9"]]].map(([type, model, key, all]) => { const n = addNode(type, 3000, 0, { model });
    const row = all.map((v) => { setOpt(n, key, v); const x = n.el.querySelector('[data-of="' + key + '"]'); x.dispatchEvent(new Event("change")); return [imgExtra(n)[key] ?? "", x.value]; }); deleteNodes([n.id]); return row; }); return JSON.stringify(out); })()`));
  ok(JSON.stringify(typed) === '[[[50,"50"],[1,"1"],["","20"],[12,"12"]],[[4,"4"],["","2"]],[[4,"4"]]]', "editor: numbers typed on the card: " + JSON.stringify(typed));
  // A wire whose text only the run brings: the card says "from" when that text can raise the price, and not when it can't.
  const waits = JSON.parse(await run(`JSON.stringify([["image", "flux-kontext", "modelOpts.kontext_max_mode", "yes"], ["image", "flux-kontext", "modelOpts.guidance_scale", "5"], ["image", "midjourney/text-to-image", "modelOpts.hd", "yes"], ["image", "gpt-image-2", "modelOpts.quality", "high"], ["image", "gpt-image-2", "modelOpts.quality", "low"],
    ["image", "nano-banana-3", "size", "4k"], ["edit", "clarity-ai-pro-upscaler", "modelOpts.target_megapixels", "9"]].map(([type, model, port, text]) => {
      const n = addNode(type, 3000, 0, { model }), said = addNode("text", 2000, 0, { text }), step = addNode("join", 2500, 0, {}); connect(said.id, "text", step.id, "a"); const wired = connect(step.id, "text", n.id, port), price = () => { updateNodePrice(n); return [n.el.querySelector("[data-mp]").textContent, workflowCost([n]).exact]; };
      const row = [!!wired, ...price()]; step.out = { text }; row.push(...price()); deleteNodes([n.id, said.id, step.id]); return row; }))`));
  ok(JSON.stringify(waits) === JSON.stringify([[true, "from $0.040/img", false, "$0.080/img", true], [true, "$0.040/img", true, "$0.040/img", true], [true, "from $0.400/run ×4", false, "$0.600/run ×4", true], [true, "from $0.066/img", false, "from $0.066/img", false], [true, "from $0.066/img", false, "$0.066/img", true],
    [true, "from $0.036/img", false, "$0.115/img", true], [true, "from $0.120/img", false, "from $0.120/img", false]]), "editor: prices that wait for a wire: " + JSON.stringify(waits));
  const shared = readFileSync(new URL("./lib/image-settings.js", import.meta.url), "utf8"), more = vm.runInNewContext(shared + "; moreImageSettings"), values = (m, k) => (Array.isArray(m.supported_parameters[k]) && m.supported_parameters[k]) || (more(m.id)[k]?.type === "boolean" ? [true] : more(m.id)[k]?.options?.map((o) => o.value)) || [];
  const priced = LISTS.image.flatMap((m) => ["rendering_speed", "topaz_model", ...Object.keys(more(m.id)).filter((k) => more(m.id)[k].cost)].flatMap((k) => values(m, k).flatMap((v) => m.supported_parameters.resolutions.map((size) => [m.id, size, { [k]: v }]))));
  const inEditor = JSON.parse(await run(`JSON.stringify(${JSON.stringify(priced)}.map((x) => imageUnitUsd(...x)))`)), usd = vm.runInNewContext(shared + PLAY.slice(PLAY.indexOf("function blockTariffUsd("), PLAY.indexOf("// Live Choice/Text value on a field in-port")) + "; (m, size, opts) => imageUsd(imagePricing(imageAreaPricing(m), opts), size, 1)");
  ok(priced.length > 20 && priced.every(([id, size, opts], i) => inEditor[i] > 0 && usd(LISTS.image.find((m) => m.id === id), size, opts) === inEditor[i]), "the player prices a setting like the editor");
  ok(await run("typeof plainPicture === 'function' && plainPicture(P.svg).then(pictureSize).then(String)") === "1024,683", "a vector drawing becomes a picture of a useful size");
  await rounds("editor", `runGroup(${JSON.stringify(CASES.map((c) => c.id))}, undefined, true)`);
  ok(await run('nodeUnitUsd(byId("wired object"))') === 0.08, "editor: the wired settings double the price of Kontext");
  ok(await run('workflowCost([byId("wired blank rows")]).exact && !workflowCost([byId("wired list")]).exact'), "editor: only a nonblank adapter makes the price an estimate");
  ok(await run(`byId("slow upscale").el.dataset.status`) === "done", "editor: the result of an upscale is shown although the size of its source never came");
  // A shape picked on a card whose model comes from a wire counts as well, though the typed model still says "auto".
  const wired = JSON.parse(await run(`(() => { const n = byId("auto, wired"), pick = (v) => { const x = n.el.querySelector('[data-df="size"]'); x.value = v; x.dispatchEvent(new Event("change")); refreshDims(n); return [n.el.querySelector('[data-df="size"]').selectedOptions[0].text, effectiveModelFields(n).size]; }; return JSON.stringify([pick("720*1280"), pick("match_source")[0]]); })()`));
  ok(JSON.stringify(wired) === '[["720*1280","720*1280"],"match source"]', "editor: a shape picked for a wired model stays: " + JSON.stringify(wired));
  // Without the model list the general sizes stand in. They are no reason to change the saved one, and a pick there ends "match source".
  const offline = JSON.parse(await run(`(() => { const lists = catalogs.image; catalogs.image = []; const n = addNode("edit", 3000, 0, { model: "flux-2-klein-4b", size: "1024*1024", matchSource: true }), size = n.el.querySelector('[data-df="size"]'), out = [n.fields.size];
    size.value = "1536x1024"; size.dispatchEvent(new Event("change")); out.push(n.fields.size, !!n.fields.matchSource); deleteNodes([n.id]); catalogs.image = lists; return JSON.stringify(out); })()`));
  ok(JSON.stringify(offline) === '["1024*1024","1536x1024",false]', "editor: sizes without a model list: " + JSON.stringify(offline));

  // AI text and Decide get every picture of the list too, and Vision the first, as a text.
  await run(`applyGraphData({ v: 1, nodes: [{ id: "set", type: "image", x: 0, y: 0, fields: { model: "nano-banana-2", size: "1k", variations: "3", prompt: "set" } }, { id: "llm", type: "llm", x: 400, y: 0, fields: { model: "some/vision-model", prompt: "which?" } }, { id: "pick", type: "decide", x: 800, y: 0, fields: { question: "which?" } },
    { id: "see", type: "vision", x: 1200, y: 0, fields: { model: "some/vision-model" } }, { id: "small", type: "resize", x: 1600, y: 0, fields: { width: 1 } }],
    links: ["llm", "pick", "see", "small"].map((to, i) => ({ id: "l" + to, from: { node: "set", port: "images" }, to: { node: to, port: i < 2 ? "img1" : "image" } })) }), 0`);
  for (const lib of [false, true]) {
    await run(`useLibrary(${lib}), asked.length = 0, runGroup(["llm", "pick"], undefined, true).then(() => 0)`);
    const counts = JSON.parse(await run(`JSON.stringify(asked.map((b) => (b.match(/data:image|"b64|;base64,/g) || []).length).filter(Boolean))`));
    ok(counts.length >= 2 && counts.every((n) => n >= 3), `editor: AI text and Decide receive all three pictures (library ${lib}): ${counts}`);
    await run(`asked.length = 0, runGroup(["see", "small"], undefined, true).then(() => 0)`);
    const first = await run(`JSON.stringify(asked.map((b) => JSON.parse(b).messages?.[0].content.find?.((c) => c.image_url)?.image_url.url === P.dot).filter(Boolean)) + byId("small").el.dataset.status`);
    ok(first === "[true]done", `editor: Vision and Resize take the first picture of the list (library ${lib}): ${first}`);
  }
  // A known bad JSON input must stop even the upstream generator. A Join can supply it only at run time.
  const jsonChecks = async (player) => {
    for (const test of [
      { port: "modelOpts", text: "{", error: "modelOpts" }, { port: "modelOpts", text: "[]", error: "modelOpts" },
      { port: "loras", text: "{}", error: "loras" }, { port: "loras", text: "bad", late: true, error: "loras" },
      { port: "loras", text: '[{"url":"bad/url"}]', model: "blackforestlabs/flux-3/klein/edit-image", error: "HuggingFace" },
      ...[false, 0, 42].map((url) => ({ port: "loras", text: JSON.stringify([{ url }]), model: "blackforestlabs/flux-3/klein/edit-image", error: "a direct https URL" })),
      { port: "loras", text: '[{"url":"bad/url"}]', quality: "low" },   // the saved model takes no adapters
      { port: "modelOpts", text: "", error: "Text" }, { port: "modelOpts", text: "", optional: true, quality: "low" },
      { port: "modelOpts", text: " ", quality: null }, { port: "modelOpts", text: '{"quality":"high"}', late: true, quality: "high" },
    ]) for (const lib of [false, true]) {
      const result = await run(`tryJsonInput(${player}, ${lib}, ${JSON.stringify(test)})`);
      ok(test.error ? result.error.includes(test.error) && (test.late ? !result.sent.includes("use") : !result.sent && result.price === null && !result.chip) :
        !result.error && result.sent === "make,use" && result.quality === test.quality,
        `${player ? "player" : "editor"}: ${JSON.stringify(test)} (library ${lib}): ${JSON.stringify(result)}`);
    }
  };
  await jsonChecks(false);
  // A wired picture that won't be made stops the run before anything is sent, and a wire stays when the number goes down. One that a run did not bring stops the next step.
  const FEW = { v: 1, nodes: [{ id: "make", type: "image", name: "Foxes", x: 0, y: 0, fields: { model: "nano-banana-2", size: "1k", variations: "3", prompt: "make" } }, { id: "use", type: "edit", name: "Snow", x: 400, y: 0, fields: { model: "nano-banana-3", prompt: "use" } }], links: [{ id: "l", from: { node: "make", port: "picture3" }, to: { node: "use", port: "image" } }] };
  const NEVER = "There will be no picture 3: Foxes is set to make 2. Change that or remove the wire.", MISSED = "There is no picture 3: Foxes made 1. Wire another picture or remove the wire.";
  const counted = (k, number, fields = {}, later) => ({ v: 1, nodes: [{ ...FEW.nodes[0], fields: { ...FEW.nodes[0].fields, ...fields } }, FEW.nodes[1], { id: "number", type: "text", x: 0, y: 400, fields: number }, { id: "later", type: "join", x: 0, y: 800, fields: {} }],
    links: [{ ...FEW.links[0], from: { node: "make", port: "picture" + k } }, { id: "n", from: { node: "number", port: "text" }, to: later ? { node: "later", port: "a" } : { node: "make", port: "variations" } }, ...(later ? [{ id: "m", from: { node: "later", port: "text" }, to: { node: "make", port: "variations" } }] : [])] });
  const none = (k, n) => `There will be no picture ${k}: Foxes is set to make ${n}. Change that or remove the wire.`;
  const COUNTED = [["a blank number", counted(3, { text: " " }), none(3, 1)], ["a number left empty", counted(3, { text: "", optional: true })], ["a number", counted(2, { text: "2" }), ""], ["a number that is too small", counted(3, { text: "2" }), none(3, 2)],
    ["a set of four", counted(8, { text: "9" }, { model: "midjourney/text-to-image" }, true), none(8, 4)], ["the last of a set of four", counted(4, { text: "1" }, { model: "midjourney/text-to-image" }, true)], ["a number that comes later", counted(3, { text: "3" }, { variations: "1" }, true)]];
  for (const lib of [false, true]) {
    await run(`useLibrary(${lib}), posts.length = 0, applyGraphData(${JSON.stringify(FEW)}), 0`);
    await run(`{ const v = byId("make").el.querySelector('[data-df="variations"]'); v.value = "2"; v.dispatchEvent(new Event("change")); runGroup(["make", "use"]).then(() => 0); }`);
    const said = JSON.parse(await run(`JSON.stringify([posts.length, graph.links.length, byId("make").el.querySelector(".prow.over .port")?.dataset.port, byId("use").el.querySelector(".err")?.textContent])`));
    ok(said[0] === 0 && said[1] === 1 && said[2] === "picture3" && said[3]?.includes(NEVER), `editor: a picture that won't be made (library ${lib}): ${JSON.stringify(said)}`);
    await run(`window.gives = 1, applyGraphData(${JSON.stringify(FEW)}), runGroup(["make", "use"]).then(() => (delete window.gives, 0))`);
    const missed = JSON.parse(await run(`JSON.stringify([posts.length, byId("make").el.dataset.status, byId("use").el.querySelector(".err")?.textContent])`));
    ok(missed[0] === 1 && missed[1] === "done" && missed[2]?.includes(MISSED), `editor: a picture that was not made (library ${lib}): ${JSON.stringify(missed)}`);
  }
  // The number comes over a wire: a blank Text step asks for one picture, an optional blank one leaves the saved number, and some models make as many as they always do.
  for (const [what, graph, refused] of COUNTED) for (const lib of [false, true]) {
    const got = JSON.parse(await run(`useLibrary(${lib}), posts.length = 0, applyGraphData(${JSON.stringify(graph)}), runGroup(["use"]).then(() => JSON.stringify([posts.map((p) => p.prompt).join(), byId("use").el.querySelector(".err")?.textContent || "", workflowCost([byId("make")]).usd.toFixed(3)]))`));
    ok(refused ? got[0] === "" && got[1].includes(refused) : got[0] === "make,use" && !got[1], `editor: ${what} (library ${lib}): ${JSON.stringify(got)}`);
    ok(what !== "a blank number" || got[2] === "0.080", `editor: ${what} is priced as one picture: ${got[2]}`);
  }
  // A run that starts before the model list is there waits for it, or it would ask and pay for one picture. Without the list it stops first.
  const UNKNOWN = "The model of Foxes is not in the model list, so picture 3 may not be made. Check your connection or pick another model.";
  for (const lib of [false, true]) for (const comes of [true, false]) {
    await run(`useLibrary(${lib}), posts.length = 0, applyGraphData(${JSON.stringify(FEW).replace('"make"}', `"${lib} ${comes} "}`)}), catalogs.image = null, catalogFetchedAt.image = 0, window.list = new Promise((r) => { window.arrives = r; }), window.over = false, runGroup(["use"]).then(() => { window.over = true; }), 0`);
    await run("new Promise((r) => setTimeout(r, 150)).then(() => 0)"); const before = await run("posts.length + ' ' + over");
    await run(`arrives(${comes}), 0`); await until("over", 10000).catch(() => {});
    const got = JSON.parse(await run(`JSON.stringify([posts.map((p) => p.prompt + (p.n || 1)), ["make", "use"].map((id) => byId(id).el.dataset.status), byId("use").el.querySelector(".err")?.textContent || ""])`));
    ok(before === "0 false" && JSON.stringify(got) === JSON.stringify(comes ? [[`${lib} ${comes}3`, "use1"], ["done", "done"], ""] : [[], ["idle", "error"], got[2]]) && (comes || got[2].includes(UNKNOWN)), `editor: a model list that ${comes ? "is late" : "does not come"} (library ${lib}): ${before}, ${JSON.stringify(got)}`);
    await run(`window.list = null, refreshCatalog("image").then(() => 0)`);
  }
  for (const text of [UNKNOWN.replace("Foxes", "{node}").replace("picture 3", "picture {k}"), "Quality", "opaque", "Vector operation", "generate", "convert", "Mode", "simple"]) ok(inAllLanguages(text), `"${text}" is not in all five languages`);
  await run("posts.length = 0");
  // A photo someone adds: the graph and the card hold a small copy, a run sends the large one. That lasts over a reload, and without it the small copy runs.
  // The eraser takes 4 megapixels at most, Upscale Exact makes 72, MoGe 2048 px a side and DreamActor 1920 × 1080, so they get less. Models billed by area are priced by the photo.
  const photoGraph = { v: 1, nodes: [{ id: "photo", type: "upload", x: 0, y: 0, fields: {} }, { id: "both", type: "edit", x: 400, y: 0, fields: { model: "nano-banana-3", size: "1k", prompt: "both" } }, { id: "brush", type: "inpaint", x: 800, y: 0, fields: { model: "flux-pro/v1/erase", size: "auto" } },
    { id: "big", type: "edit", x: 400, y: 600, fields: { model: "topaz-image-upscale", size: "scale", prompt: "big", modelOpts: { topaz_model: "Bloom" } } },
    { id: "exact", type: "edit", x: 1200, y: 600, fields: { model: "bria/upscale-exact", size: "scale", modelOpts: { upscale_factor: 4 } } },
    { id: "wired", type: "edit", x: 1200, y: 1200, fields: { model: "nano-banana-2", size: "1k" } }, { id: "which", type: "text", x: 800, y: 1200, fields: { text: "bria/upscale-exact" } }, { id: "times", type: "text", x: 800, y: 1500, fields: { text: "3.5" } },
    { id: "mend", type: "edit", x: 800, y: 600, fields: { model: "topaz/restore/image", size: "source" } }, { id: "clip", type: "vupload", x: 0, y: 1200, fields: { video: "data:video/mp4;base64,AAAA" } }, { id: "dance", type: "vedit", x: 400, y: 1200, fields: { model: "bytedance/dreamactor-v2", prompt: "dance" } },
    { id: "depth", type: "model3d", x: 1200, y: 0, fields: { model: "microsoft/moge-3" } }],
    links: ["both", "big", "exact", "wired", "mend", "dance", "depth"].map((to) => ({ id: "l" + to, from: { node: "photo", port: "image" }, to: { node: to, port: "image" } })).concat([["clip", "video", "dance", "video"], ["which", "text", "wired", "model"], ["times", "text", "wired", "modelOpts.upscale_factor"]].map(([node, port, to, into]) => ({ id: "l" + node, from: { node, port }, to: { node: to, port: into } }))) };
  const line = (id) => run(`byId("${id}").el.querySelector("[data-picsize]")?.textContent`), runPhoto = async () => { await run(`runGroup(["both", "brush", "big", "exact", "wired", "mend", "dance", "depth"], undefined, true).then(() => 0)`); return await run("widths()"); };
  await run(`applyGraphData(${JSON.stringify(photoGraph)}), 0`);
  await run(`addPhoto(byId("photo").el.querySelector("[data-upfile]")).then(() => addPhoto(byId("brush").el.querySelector("[data-upfile]"))).then(() => 0)`);
  await until(`["photo", "brush"].every((id) => byId(id).fields.image)`);
  const LARGE = '{"big":[3000],"both":[3000],"bria/upscale-exact 3.5":[2966],"bria/upscale-exact 4":[2595],"dance":[1620],"flux-pro/v1/erase":[2505,2505],"microsoft/moge-3":[2048],"topaz/restore/image":[3000]}', SMALL = LARGE.replace(/\d{4}/g, "1024"), keep = await run(`byId("brush").fields.mask = P.tall, JSON.stringify(serializeGraph())`);
  for (const [i, engine] of ["the built-in senders", "the library"].entries()) { await run(`useLibrary(${!!i}), 0`); for (const n of [1, 2]) { const got = await runPhoto(); ok(got === LARGE, `editor: run ${n} by ${engine} sends the whole photo and a mask that fits, not ${got}`); } }
  ok(await run("pictureSize(byId('photo').fields.image).then(String)") === "1024,683" && !/3000/.test(keep) && keep.length < 9e5, "editor: the graph holds the small copy only");
  ok(await line("photo") === "3000 × 2000" && await line("brush") === "3000 × 2000", "editor: the card shows the size a run uses, not " + await line("photo"));
  // One over 4096 pixels is made smaller, and the card says so with both sizes, also in a form.
  const SHRUNK = "4096 × 2731, made smaller from 6000 × 4000".replace(/ × /g, "\u00a0×\u00a0");
  await run(`{ const n = addNode("upload", 0, 3000, {}); n.el.dataset.big = 1; addPhoto(n.el.querySelector("[data-upfile]"), 6000, 4000).then(() => 0); }`);
  await until(`document.querySelector("[data-big] [data-picsize]").textContent === "${SHRUNK}"`, 15000).catch(async () => ok(false, "editor: a photo that was made smaller, not " + await run(`document.querySelector("[data-big] [data-picsize]").textContent`)));
  ok(await run(`{ const n = graph.nodes.find((n) => n.el.dataset.big); largePicture(n.fields.image).then((p) => p.w + " " + p.sw); }`) === "4096 6000" && await run(`deleteNodes([graph.nodes.find((n) => n.el.dataset.big).id]), 1`), "editor: the stored photo knows its first size");
  const areaPrices = `JSON.stringify(["big", "exact", "wired", "mend", "depth"].map((id) => [nodeUnitUsd(byId(id)), byId(id).el.querySelector("[data-mp]").textContent]))`;
  ok(await run(areaPrices) === '[[0.96,"from $0.960/img"],[0.24,"from $0.240/img"],[0.24,"from $0.240/img"],[0.16,"from $0.160/img"],[0.045,"$0.045"]]', "editor: models billed by area are priced by the photo, not " + await run(areaPrices));
  ok(await run(`{ const n = addNode("model3d", 3000, 0, { model: "microsoft/moge-3" }), said = n.el.querySelector("[data-mp]").textContent; deleteNodes([n.id]); said; }`) === "from $0.015", "editor: MoGe without a known picture says from");
  // Ideogram 4.6 answers in the size of the picture, and above 2K that has another price. Until the picture is known, the price is a floor.
  const followed = JSON.parse(await run(`(async () => { const made = [], add = (type, fields) => { const n = addNode(type, 3000, 0, { model: "ideogram/v4.6", size: "auto", ...fields }); made.push(n); return n; }, say = (n) => [nodeUnitUsd(n), n.el.querySelector("[data-mp]").textContent], small = addNode("upload", 3000, 0, { image: P.wide }), out = {};
    const open = add("edit"), large = add("edit"), low = add("edit"), sized = add("edit", { size: "square" }), own = add("inpaint", {}); connect("photo", "image", large.id, "image"); connect(small.id, "image", low.id, "image"); connect("photo", "image", sized.id, "image"); out.empty = say(own);
    await addPhoto(own.el.querySelector("[data-upfile]")); for (const end = Date.now() + 9000; Date.now() < end && (!small._pictureSize || !own._pictureSize);) await new Promise((r) => setTimeout(r, 50));
    Object.assign(out, { open: say(open), large: say(large), low: say(low), sized: say(sized), own: say(own), drawn: say(add("image")) }); deleteNodes([...made, small].map((n) => n.id)); return JSON.stringify(out); })()`));
  ok(JSON.stringify(followed) === '{"empty":[0.06,"from $0.060/img"],"open":[0.06,"from $0.060/img"],"large":[0.12,"$0.120/img"],"low":[0.06,"$0.060/img"],"sized":[0.06,"$0.060/img"],"own":[0.12,"$0.120/img"],"drawn":[0.06,"$0.060/img"]}', "editor: an edit that keeps the size of its picture is priced by it, not " + JSON.stringify(followed));
  await open("/", "typeof catalogs !== 'undefined' && catalogs.image?.length > 0 && !!window.crypto");
  await run(`useLibrary(false), applyGraphData(${keep}), 0`);
  let got = await runPhoto(); ok(got === LARGE, "editor: a reopened graph still sends the whole photo, not " + got);
  await run(`new Promise((r) => { const q = indexedDB.deleteDatabase("nanoodle-pictures"); q.onsuccess = q.onerror = () => r(0); }).then(() => (applyGraphData(${keep}), 0))`);
  got = await runPhoto(); ok(got === SMALL, "editor: with the browser store cleared the small copy runs: " + got);
  await until(`byId("photo").el.querySelector("[data-picsize]")?.textContent === "1024 × 683"`, 5000).catch(() => ok(false, "editor: the card shows the small size when only that is left"));

  await open("/play.html", "!!window.NoodleApp?.mount");
  await run(`pictures(); document.body.innerHTML = ${JSON.stringify(APP)}; window.NOODLE_GRAPH = graphOf(${JSON.stringify(graph.map((c) => c.set ? { ...c, fields: { ...c.fields, modelOpts: Object.fromEntries(Object.entries(c.want).filter(([k]) => k !== "size")) } } : c))}); NoodleApp.mount(); document.querySelector("details.opt").open = true; 0`);
  for (const c of CASES.filter((c) => c.pick)) {
    const box = `[...document.querySelectorAll(".setgroup")].find((x) => x.querySelector(".setgroup-h").textContent.endsWith(${JSON.stringify(c.id)})).querySelector(".modelsel")`;
    await until(`{ const x = ${box}; x.focus(); const o = x.closest(".modelpick").querySelector('[data-id="${c.pick}"]'); if (o) { o.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); x.blur(); } !!o; }`, 10000);
  }
  const shapes = `JSON.stringify(["wide", "tall", "saved square"].map((id) => [...[...document.querySelectorAll(".setgroup")].find((x) => x.querySelector(".setgroup-h").textContent.endsWith(" " + id)).querySelectorAll("select")].filter((x) => !x.closest(".field").hidden).map((x) => x.selectedOptions[0].text)))`;
  await until(`${shapes} === '[["match source"],["2k","match source"],["1024*1024"]]'`, 5000).catch(async () => ok(false, "player: the size control shows what will be sent, not " + await run(shapes)));
  await until(`[...document.querySelectorAll("textarea")].filter((x) => x.closest(".field").hidden).length === 7`, 5000).catch(() => ok(false, "player: the instruction is not asked for when the model takes none"));
  const boxes = `JSON.stringify(["guided", "hinted", "card"].map((id) => [...document.querySelectorAll(".setgroup")].find((x) => x.querySelector(".setgroup-h").textContent.endsWith(" " + id)).querySelector("textarea").labels[0].textContent))`;
  await until(`${boxes} === '["Edit instruction (optional)","Edit instruction (optional)","Edit instruction"]'`, 5000).catch(async () => ok(false, "player: a box that can stay empty says so, not " + await run(boxes)));
  const pressRun = `(async () => { const b = document.querySelector("#app-run"); b.click(); while (b.classList.contains("stop") || /Stop/.test(b.textContent)) await new Promise((r) => setTimeout(r, 30)); })()`;
  await rounds("player", pressRun);
  await jsonChecks(true);
  ok(await run(`[...document.querySelectorAll(".setgroup")].filter((x) => / (edit set|cutout)$/.test(x.querySelector(".setgroup-h").textContent)).map((x) => [...x.querySelectorAll(".field")].filter((f) => !f.hidden && /variations/i.test(f.textContent)).map((f) => f.querySelector("input").value).join()).sort().join("|")`) === "|2", "player: Edit has its variations where the model makes several");
  await open("/play.html", "!!window.NoodleApp?.mount");
  await run(`pictures(); document.body.innerHTML = ${JSON.stringify(APP)}; window.NOODLE_GRAPH = graphOf(${JSON.stringify([{ id: "one", type: "edit", fields: { model: "flux-pro/v1/vto", size: "auto", prompt: "one" }, wires: { image: "tall", image2: "wide" } }])}); NoodleApp.mount(); document.querySelector("details.opt").open = true; 0`);
  const shown = `[document.querySelector(".opt-count").textContent, [...document.querySelectorAll(".setgroup .field")].filter((f) => !f.hidden).length].join()`;
  await until(`(([a, b]) => a === b && [...document.querySelectorAll(".setgroup .field")].some((f) => f.hidden && /variations/i.test(f.textContent)))(${shown}.split(","))`, 5000).catch(async () => ok(false, "player: the number beside Optional settings leaves out the hidden Variations: " + await run(shown)));
  for (const [variations, gives, sends, says] of [["2", 0, 0, NEVER], ["3", 1, 1, MISSED]]) {
    await open("/play.html", "!!window.NoodleApp?.mount");
    await run(`pictures(); window.gives = ${gives}; document.body.innerHTML = ${JSON.stringify(APP)}; window.NOODLE_GRAPH = ${JSON.stringify({ ...FEW, nodes: [{ ...FEW.nodes[0], fields: { ...FEW.nodes[0].fields, variations } }, FEW.nodes[1]] })}; NoodleApp.mount(), 0`);
    await run(pressRun); const got = await run("document.body.innerText");
    ok(await run("posts.length") === sends && got.includes(says), `player: "${says}" after ${await run("posts.length")} requests, not ${got}`);
  }
  for (const [what, graph, refused] of COUNTED) {
    await open("/play.html", "!!window.NoodleApp?.mount");
    await run(`pictures(); document.body.innerHTML = ${JSON.stringify(APP)}; window.NOODLE_GRAPH = ${JSON.stringify(graph)}; NoodleApp.mount(), 0`);
    await run(pressRun); const got = await run("document.body.innerText"), sent = await run("posts.map((p) => p.prompt).join()");
    ok(refused ? sent === "" && got.includes(refused) : sent === "make,use", `player: ${what}: ${sent} ${got}`);
  }
  await open("/play.html", "!!window.NoodleApp?.mount");
  await run(`pictures(); document.body.innerHTML = ${JSON.stringify(APP)}; window.NOODLE_GRAPH = ${JSON.stringify({ ...photoGraph, nodes: photoGraph.nodes.filter((n) => n.id !== "depth"), links: photoGraph.links.filter((l) => l.to.node !== "depth") })}; NoodleApp.mount(), 0`);   // 3D models run in the editor only
  await run(`[...document.querySelectorAll('#app-inputs input[type="file"][accept^="image"]')].reduce((done, x) => done.then(() => (x.__mask = P.tall, addPhoto(x))), Promise.resolve()).then(() => 0)`);
  await until(`document.querySelectorAll('#app-inputs img[src^="data:"]').length === 2`);
  // The six image edits cost $1.68552. The saved placeholder has no duration, so DreamActor cannot be included yet.
  const photoPrice = `[...document.querySelectorAll("#app-runcost .rc-amt, #app-runcost .rc-lbl")].map(x => x.textContent).join(" ")`;
  const expectPhotoPrice = (expected) => until(`${photoPrice} === ${JSON.stringify(expected)}`, 8000)
    .then(() => passed++, async () => ok(false, `player: expected ${expected}, got ${await run(photoPrice)}`));
  await expectPhotoPrice("~$1.69 subtotal + unknown video");
  // The 1.5 s driving clip bills two whole seconds at $0.05 each.
  const drivingClip = "data:video/webm;base64," + readFileSync(new URL("./fixtures/clip.webm", import.meta.url)).toString("base64");
  await run(`(async () => {
    const input = document.querySelector('#app-inputs input[type="file"][accept^="video"]'), files = new DataTransfer();
    files.items.add(new File([await (await fetch(${JSON.stringify(drivingClip)})).blob()], "clip.webm", { type: "video/webm" }));
    input.files = files.files; input.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await expectPhotoPrice("~$1.79 /run");
  await run(pressRun);
  ok(await run(`posts.find(p => p.model === "bytedance/dreamactor-v2")?.videoDataUrl`) === drivingClip, "player: DreamActor receives the measured driving clip");
  got = await run("widths()"); ok(got === LARGE.replace('"microsoft/moge-3":[2048],', ""), "player: a run sends the whole photo, not " + got);
  const notes = `JSON.stringify([...document.querySelectorAll("[data-picsize]")].map((x) => x.hidden ? "" : x.textContent))`;
  ok(await run(notes) === '["",""]', "player: a photo that kept its size needs no word, not " + await run(notes));
  await run(`[...document.querySelectorAll('#app-inputs input[type="file"][accept^="image"]')].reduce((done, x) => done.then(() => addPhoto(x, 6000, 4000)), Promise.resolve()).then(() => 0)`);
  await until(`${notes} === ${JSON.stringify(JSON.stringify([SHRUNK, SHRUNK]))}`, 15000).catch(async () => ok(false, "player: both photos were made smaller, not " + await run(notes)));
  for (const type of ["edit", "inpaint"]) {
    await open("/play.html", "!!window.NoodleApp?.mount");
    await run(`pictures(); document.body.innerHTML = ${JSON.stringify(APP)}; window.NOODLE_GRAPH = ${JSON.stringify({ v: 1, nodes: [{ id: "e", type, x: 0, y: 0, fields: { model: "ideogram/v4.6", size: "auto", prompt: "e" } }, ...(type === "edit" ? [{ id: "p", type: "upload", x: 0, y: 0, fields: {} }] : [])], links: type === "edit" ? [{ id: "l", from: { node: "p", port: "image" }, to: { node: "e", port: "image" } }] : [] })}; NoodleApp.mount(), 0`);
    const cost = `document.querySelector("#app-runcost")?.textContent || ""`;
    await until(`/~\\$0\\.06/.test(${cost})`, 5000).catch(async () => ok(false, `player: without a picture the price of ${type} is about $0.06, not ` + await run(cost)));
    await run(`addPhoto(document.querySelector('#app-inputs input[type="file"]')).then(() => 0)`);
    await until(`/\\$0\\.12/.test(${cost}) && !/~/.test(${cost})`, 8000).then(() => passed++, async () => ok(false, `player: the price of ${type} follows the size of the picture, not ` + await run(cost)));
  }
  for (const [id, price] of [["wired blank rows", "$0.00900 /run"], ["wired list", "~$0.00900 /run"]]) {
    await open("/play.html", "!!window.NoodleApp?.mount");
    await run(`pictures(); document.body.innerHTML = ${JSON.stringify(APP)}; window.NOODLE_GRAPH = graphOf(${JSON.stringify(graph.filter((c) => c.id === id))}); NoodleApp.mount(), 0`);
    await expectPhotoPrice(price);
  }
  // The CLI treats an Edit instruction as a setting. A prompt is not an
  // input to invent on a picture-only model, a saved instruction or a wire.
  for (const [title, type, fields, wires, instruction] of [
    ["blank Edit", "edit", { model: "nano-banana-3" }, {}, '--set "e.prompt=YOUR_TEXT"'],
    ["saved Edit", "edit", { model: "nano-banana-3", prompt: "Change the sky", variations: "2" }],
    ["wired Edit", "edit", { model: "nano-banana-3" }, { prompt: "text:Change the sky" }],
    ["background removal", "edit", { model: "bria/rmbg-3" }],
    ["optional instruction", "edit", { model: "bria/remove-background-guided" }],
    ["vector conversion", "edit", { model: "ideogram/vector", modelOpts: { vector_operation: "convert" } }],
    ["eraser", "inpaint", { model: "flux-pro/v1/erase" }, { mask: "painted" }],
    ["named mask", "inpaint", { model: "ideogram/v4.6" }, { mask: "painted" }, '--input "What to paint in=YOUR_TEXT"'],
  ]) {
    const step = { id: "e", type, fields, wires: { image: "wide", ...wires } };
    await run(`pictures(); localStorage.setItem("noodle_app_handoff", JSON.stringify(graphOf([${JSON.stringify(step)}]))), 0`);
    const query = "?form&" + encodeURIComponent(title);
    await open("/play.html" + query, `location.search === ${JSON.stringify(query)} && document.readyState === "complete"
      && document.querySelector("#appframe")?.style.display === "" && !document.body.classList.contains("empty")`);
    const visible = await run(`!document.querySelector("#agentbtn").hidden`);
    ok(visible, `player: terminal button for ${title}`);
    if (!visible) continue;
    await run('document.querySelector("#agentbtn").click()');
    await until('document.querySelector("#agentraw").textContent.includes(" inspect ")', 15000);
    const ready = await run(`!document.querySelector('#agentmode [value="run"]').disabled`);
    ok(ready, `player: Run available for ${title}`);
    if (!ready) continue;
    await run(`{ const mode = document.querySelector("#agentmode"); mode.value = "run"; mode.dispatchEvent(new Event("change")); } 0`);
    await until('document.querySelector("#agentraw").textContent.includes(" run ")', 15000);
    const raw = await run('document.querySelector("#agentraw").textContent');
    ok(instruction ? raw.includes(instruction) && raw.split("YOUR_TEXT").length === 2 : !raw.includes("YOUR_TEXT"),
      `player: ${title} should use ${instruction || "no instruction placeholder"}, got ${raw.slice(raw.lastIndexOf("#a=")).replace(/^#a=[\w-]+/, "")}`);
    ok((raw.match(/=@image\d+\.png/g) || []).length === (type === "inpaint" ? 2 : 1), `player: separate upload flags for ${title}`);
  }
}).catch((e) => ok(false, e.message));
console.log(failed ? `✗ check-image-steps: ${failed} failed` : `✓ check-image-steps: ${passed} checks`);
process.exit(failed ? 1 : 0);
