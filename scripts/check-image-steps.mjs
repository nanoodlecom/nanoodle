#!/usr/bin/env node
/**
 * What the Image, Edit and Inpaint steps send, and what their cards offer. Every case runs in the real editor and the real
 * player, twice on the built-in senders and twice on the bundled library, and all four requests have to be the same.
 * The model lists are trimmed copies of NanoGPT's (scripts/fixtures/image-steps.json). No key, no paid call.
 * Skipped when no browser is found.
 */
import { readFileSync } from "node:fs";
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
  window.posts = [];
  window.fetch = async (input, opt = {}) => {
    const u = new URL(String(input.url || input), location.href);
    if (u.origin === location.origin || /^(blob|data):/.test(u.protocol)) return real(input, opt);
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Failed to fetch");
    if (u.pathname.startsWith("/api/video/status")) return json({ data: { status: "COMPLETED", output: { video: { url: location.origin + "/demo-sample.mp4" } } } });
    if ((opt.method || "GET") === "GET") { const kind = (u.pathname.match(/\/api\/v1\/(image|video)-models/) || [])[1]; return json({ object: "list", data: lists[kind] || [] }); }
    if (!/generate-video|images\//.test(u.pathname)) return json({});
    const body = JSON.parse(opt.body); window.posts.push(body);
    return /video/.test(u.pathname) ? json({ runId: "r" + posts.length, status: "pending", cost: 0 }) : json({ data: [{ b64_json: P.dot.split(",")[1] }], cost: 0 });
  };
  window.setTimeout = (f, ms, ...a) => later(f, ms >= 2000 && ms <= 6000 ? 20 : ms, ...a);   // no waiting between polls
  const draw = (w, h, type, clear) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.fillStyle = "#28c"; x.fillRect(clear ? w / 4 : 0, 0, w, h); return c.toDataURL(type); };
  window.pictures = () => { window.P = { dot: draw(1, 1, "image/png"), wide: draw(160, 90, "image/png"), tall: draw(90, 160, "image/png") }; };
  // cases → one graph. Each picture wire gets its own upload step.
  window.graphOf = (cases) => {
    const nodes = [], links = [];
    cases.forEach(({ id, type, fields, wires = {}, name }, i) => {
      nodes.push({ id, type, name, x: 900, y: 500 * i, fields: { ...fields } });
      Object.entries(wires).forEach(([port, pic], j) => { const from = id + "_" + port; nodes.push({ id: from, type: "upload", x: 300 * j, y: 500 * i, fields: { image: P[pic] } }); links.push({ id: "l_" + from, from: { node: from, port: "image" }, to: { node: id, port } }); });
    });
    return { v: 1, nodes, links };
  };
  window.useLibrary = (on) => { localStorage.setItem("njs_engine", "0"); if (!on) return; localStorage.removeItem("njs_engine"); if (window.byLibrary != null) return; window.byLibrary = 0;
    const E = window.NanoodleEngine; for (const k of Object.keys(E.RUNNERS)) { const f = E.RUNNERS[k]; E.RUNNERS[k] = function (...a) { window.byLibrary++; return f.apply(this, a); }; } };
  // A request, with a picture named after the one it carries.
  window.sent = () => JSON.stringify(posts.splice(0), (k, v) => typeof v === "string" && /^data:/.test(v) ? Object.keys(P).find((n) => P[n] === v) || v.slice(0, 22) : v);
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
];

await withPage(`(${stub})(${JSON.stringify(LISTS)});`, async ({ run, until, open }) => {
  const graph = CASES.map((c) => ({ ...c, name: c.id, fields: { ...(c.silent ? {} : { prompt: c.id }), ...c.fields } }));
  const rounds = async (where, start) => {
    const seen = [];
    for (let i = 0; i < 4; i++) { if (i === 2) await until("!!window.NanoodleEngine"); await run(`useLibrary(${i > 1}), 0`); await run(start); seen.push(JSON.parse(await run("sent()"))); }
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
  await rounds("editor", `runGroup(${JSON.stringify(CASES.map((c) => c.id))}).then(() => 0)`);

  await open("/play.html", "!!window.NoodleApp?.mount");
  await run(`pictures(); document.body.innerHTML = '<div id="app-inputs"></div><button id="app-run">Run</button><div id="app-status"></div><div id="app-output"></div>'; window.NOODLE_GRAPH = graphOf(${JSON.stringify(graph)}); NoodleApp.mount(); document.querySelector("details.opt").open = true; 0`);
  for (const c of CASES.filter((c) => c.pick)) {
    const box = `[...document.querySelectorAll(".setgroup")].find((x) => x.querySelector(".setgroup-h").textContent.endsWith(${JSON.stringify(c.id)})).querySelector(".modelsel")`;
    await until(`{ const x = ${box}; x.focus(); const o = x.closest(".modelpick").querySelector('[data-id="${c.pick}"]'); if (o) { o.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); x.blur(); } !!o; }`, 10000);
  }
  await until(`[...document.querySelectorAll("textarea")].filter((x) => x.closest(".field").hidden).length === 3`, 5000).catch(() => ok(false, "player: the instruction is not asked for when the model takes none"));
  await rounds("player", `(async () => { const b = document.querySelector("#app-run"); b.click(); while (b.classList.contains("stop") || /Stop/.test(b.textContent)) await new Promise((r) => setTimeout(r, 30)); })()`);
}).catch((e) => ok(false, e.message));
console.log(failed ? `✗ check-image-steps: ${failed} failed` : `✓ check-image-steps: ${passed} checks`);
process.exit(failed ? 1 : 0);
