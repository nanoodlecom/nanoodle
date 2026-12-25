#!/usr/bin/env node
/**
 * What a text step sends when its fields are typed, wired, or both.
 * Runs the real editor and the real player in Chrome. Each graph goes twice over the built-in senders and twice over
 * the bundled library, and must send the same thing every time. No key, no paid call: every reply is written here.
 * Skipped when no browser is found.
 */
import { chrome, chromePage } from "./lib/chrome-page.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ logic-wires: " + m); } };

const node = (id, type, fields = {}) => ({ id, type, x: 0, y: 0, fields });
const wire = (path) => { const [a, b] = path.split(" > ").map((s) => { const [node, port] = s.split("."); return { node, port }; }); return { id: "l:" + path, from: a, to: b }; };
const PIC = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const pic = node("pic", "upload", { image: PIC }), ask = (id, question) => node(id, "decide-branch", { model: "t/decide", mode: "yesno", question });
const graph = (nodes, ...wires) => ({ v: 1, nodes, links: wires.map(wire) });
const llm = (id, fields) => node(id, "llm", { model: "t/chat", ...fields });
const maybe = (text) => node("o", "text", { text, optional: true });
const own = (id, mode, path) => node(id, "endpoint", { mode, url: "http://127.0.0.1:8787/" + path, prompt: "p" });
const ROUTES = ["chat · http://127.0.0.1:8787/chat", "image · http://127.0.0.1:8787/picture"], route = (mode) => node("c", "choice", { options: ROUTES.join("\n"), selected: ROUTES.find((x) => x.startsWith(mode)) });
const SIDES = graph([node("t", "text", { text: "ask" }), ask("d", "yes?"), llm("a", { prompt: "side A", system: "" }), llm("b", { prompt: "side B" }), llm("v", { prompt: "" })],
  "t.text > d.text", "d.yes > a.system", "d.no > b.system", "a.text > v.prompt", "b.text > v.prompt");
const SAVED = { model: "t/think", prompt: "typed", reasoningEffort: "medium", format: "JSON" };
const MODEL_THINKS = "plan first\n```\n\nthen write";   // its own code fence must not cut the answer short
const said = (post) => typeof post?.messages?.at(-1).content === "string" ? post.messages.at(-1).content : post?.messages?.at(-1).content.find((p) => p.type === "text")?.text;

// [what it shows, graph, the step to run, what must be true of the paid requests after Decide's own]
const CASES = [
  ["a Decide that judged only a picture leaves the typed prompt alone",
    graph([pic, ask("d", "yes?"), node("v", "ivideo", { model: "t/video", prompt: "slow push-in" })], "pic.image > d.img1", "d.yes > v.prompt", "pic.image > v.image"), "v",
    ([p], n) => n === 1 && p.prompt === "slow push-in"],
  ["the other side of that Decide does not run",
    graph([pic, ask("d", "yes?"), llm("v", { prompt: "typed" })], "pic.image > d.img1", "d.no > v.prompt"), "v", (_, n) => n === 0],
  ["with nothing typed the answer is still sent",
    graph([pic, ask("d", "yes?"), llm("v", { prompt: "" })], "pic.image > d.img1", "d.yes > v.prompt"), "v", ([p]) => said(p) === "yes"],
  ["a Decide with text still passes that text on",
    graph([node("t", "text", { text: "the request" }), ask("d", "yes?"), llm("v", { prompt: "typed" })], "t.text > d.text", "d.yes > v.prompt"), "v", ([p]) => said(p) === "the request"],
  ["a bare answer never replaces the picked model",
    graph([pic, ask("d", "yes?"), llm("v", { prompt: "typed" })], "pic.image > d.img1", "d.yes > v.model"), "v", ([p]) => p?.model === "t/chat" && said(p) === "typed"],
  ["an optional Text step left empty leaves the typed prompt and instructions alone",
    graph([maybe(""), llm("v", { prompt: "typed", system: "be brief" })], "o.text > v.prompt", "o.text > v.system"), "v", ([p]) => said(p) === "typed" && p.messages[0].content === "be brief"],
  ["one that is filled in replaces them",
    graph([maybe("mine"), llm("v", { prompt: "typed", system: "be brief" })], "o.text > v.prompt"), "v", ([p]) => said(p) === "mine"],
  ["left empty it keeps the picked model",
    graph([maybe(" "), llm("v", { prompt: "typed" })], "o.text > v.model"), "v", ([p]) => p?.model === "t/chat" && said(p) === "typed"],
  ["and a Decide it feeds passes on nothing but its answer",
    graph([pic, maybe(""), ask("d", "yes?"), llm("v", { prompt: "typed" })], "pic.image > d.img1", "o.text > d.text", "d.yes > v.prompt"), "v", ([p]) => said(p) === "typed"],
  ["a clip made on this page reaches your own server as the clip, with its real format",
    graph([own("a", "audio", "clip"), own("v", "chat", "chat")], "a.audio > v.audio"), "v", (_, n, got) => n === 0 && got.own[1].messages[0].content[1].input_audio.format === "ogg" && atob(got.own[1].messages[0].content[1].input_audio.data) === "OggS"],
  ["in the other modes too",
    graph([own("a", "audio", "clip"), own("v", "json", "json")], "a.audio > v.audio"), "v", (_, n, got) => got.own[1].audio === "data:audio/ogg;base64," + btoa("OggS")],
  ["a picture link from your own server goes on as the picture",
    graph([own("e", "image", "picture"), node("v", "vision", { model: "t/chat", q: "what?" })], "e.image > v.image"), "v", (p, n) => n === 1 && JSON.stringify(p).includes(PIC) && !JSON.stringify(p).includes("127.0.0.1")],
  ["one this page can't read stops the paid step",
    graph([own("e", "image", "hidden"), node("v", "vision", { model: "t/chat", q: "what?" })], "e.image > v.image"), "v", (_, n, got) => n === 0 && got.status === "error" && /NanoGPT can’t open http:\/\/127\.0\.0\.1:8787\/hidden\.png/.test(got.note)],
  ["an endpoint switched to pictures does not leave a text step running on its typed prompt",
    graph([route("image"), own("e", "chat", "chat"), llm("v", { prompt: "typed" })], "c.text > e.url", "e.text > v.prompt"), "v", (_, n, got) => n === 0 && got.status === "skip" && /returned no text/.test(got.note)],
  ["switched back, the text arrives",
    graph([route("chat"), own("e", "chat", "chat"), llm("v", { prompt: "typed" })], "c.text > e.url", "e.text > v.prompt"), "v", ([p]) => said(p) === "from your server"],
  ["the two sides of a Decide can meet again at one input: the side that ran goes on",
    SIDES, "v", (p, n) => n === 2 && said(p[0]) === "side A" && said(p[1]) === "the answer"],
  ["a wired model is sent only the options it has",
    graph([node("m", "text", { text: "t/plain" }), llm("v", SAVED)], "m.text > v.model"), "v", ([p]) => p.model === "t/plain" && !("reasoning_effort" in p) && !("response_format" in p)],
  ["an effort it doesn't list is left to the model",
    graph([node("m", "text", { text: "t/effort" }), llm("v", SAVED)], "m.text > v.model"), "v", ([p]) => p.model === "t/effort" && !("reasoning_effort" in p)],
  ["one it lists is sent",
    graph([node("m", "text", { text: "t/effort" }), llm("v", { ...SAVED, reasoningEffort: "high" })], "m.text > v.model"), "v", ([p]) => p.reasoning_effort === "high"],
  ["the typed model keeps its options",
    graph([llm("v", SAVED)]), "v", ([p]) => p.reasoning_effort === "medium" && p.response_format.type === "json_object"],
  ["a Vision step whose wired model can't see stops before it is paid for",
    graph([pic, node("m", "text", { text: "t/plain" }), node("v", "vision", { model: "t/chat", q: "what?" })], "pic.image > v.image", "m.text > v.model"), "v", (_, n, got) => n === 0 && got.status === "error" && /send “image” to t\/plain|t\/plain can’t see pictures/.test(got.note)],
  ["also when another step names the model",
    graph([pic, node("m", "join", {}), node("w", "text", { text: "t/plain" }), node("v", "vision", { model: "t/chat", q: "what?" })], "pic.image > v.image", "w.text > m.a", "m.text > v.model"), "v", (_, n, got) => n === 0 && got.status === "error" && /plain/.test(got.note)],
  ["shown thinking stays on its own card: the next step gets the answer alone",
    graph([llm("w", { model: "t/think", prompt: "write", showThinking: true }), llm("v", { prompt: "" })], "w.text > v.prompt"), "v", (p, n) => n === 2 && said(p[1]) === "the answer"],
  ["and the card has both, apart",
    graph([llm("v", { model: "t/think", prompt: "write", showThinking: true })]), "v", (_, n, got) => n === 1 && got.out.text === "the answer" && got.out.thinking === MODEL_THINKS],
  ["without the box there is no thinking to show",
    graph([llm("v", { model: "t/think", prompt: "write" })]), "v", (_, n, got) => got.out.text === "the answer" && !("thinking" in got.out)],
];

function stub() {
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "offline-key"); localStorage.setItem("njs_engine", "0");
  const chat = (id, more = {}) => ({ id, name: id, capabilities: { vision: true }, architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] }, pricing: { prompt: 1, completion: 1 }, ...more });
  const lists = {
    "/api/v1/models": [chat("t/chat"), chat("t/think", { capabilities: { vision: true, reasoning: true, structured_output: true } }), chat("t/plain", { capabilities: { vision: false } }),
      chat("t/effort", { capabilities: { vision: true, reasoning: true }, reasoning_efforts: ["none", "high"] })],
    "/api/v1/image-models": [{ id: "t/image", name: "image", capabilities: { image_generation: true }, architecture: { input_modalities: ["text"], output_modalities: ["image"] }, pricing: { per_image: 0.01 } }],
    "/api/v1/video-models": [{ id: "t/video", name: "video", object: "model", capabilities: { video_generation: true, image_to_video: true, text_to_video: true }, pricing: { currency: "USD", per_second: 0.01 }, supported_parameters: { parameters: {} } }],
    "/api/v1/audio-models": [{ id: "t/voice", name: "voice", type: "tts", architecture: { input_modalities: ["text"], output_modalities: ["audio"] }, pricing: { per_1k_chars: 0.01 } }],
    "/api/v1/decision-models": [{ id: "t/decide", name: "decide", architecture: { input_modalities: ["text", "image"], output_modalities: ["decisions"] }, pricing: { prompt: 0.1, completion: 0 }, decision_input: { available: true, image_input: true, image_limits: { maxImages: 4, maxDimension: 512, maxEncodedBytes: 3e6 } } }],
  };
  const real = window.fetch, json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
  window.posts = []; window.own = [];
  const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), file = (body, type) => new Response(body, { headers: { "Content-Type": type } });
  const server = (path, opt) => {   // your own server
    if (opt.body) window.own.push(JSON.parse(opt.body));
    if (path === "/clip") return file("OggS", "audio/ogg");
    if (path === "/picture") return json({ data: [{ url: "http://127.0.0.1:8787/picture.png" }] });
    if (path === "/hidden") return json({ data: [{ url: "http://127.0.0.1:8787/hidden.png" }] });
    if (path === "/picture.png") return file(bytes("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), "image/png");
    if (path === "/hidden.png") throw new TypeError("Failed to fetch");
    return json(path === "/json" ? { text: "from your server" } : { choices: [{ message: { content: "from your server" } }] });
  };
  window.fetch = async (input, opt = {}) => {
    const u = new URL(String(input.url || input), location.href), path = u.pathname;
    if (u.origin === location.origin || /^(blob|data):/.test(u.protocol)) return real(input, opt);
    if (u.port === "8787") return server(path, opt);
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Failed to fetch");
    if ((opt.method || "GET") === "GET") return path.startsWith("/api/video/status") ? json({ data: { status: "COMPLETED", output: { video: { url: location.origin + "/clip.mp4" } } } }) : json({ data: lists[path] || [] });
    if (path.endsWith("/decisions")) return json({ answers: { answer: { type: "noul", noul: 0.9 } }, usage: { cost: 0 } });
    if (!/generate-video|images\/|chat\/completions|audio\//.test(path)) return json({});
    window.posts.push(JSON.parse(opt.body));
    if (/generate-video/.test(path)) return json({ runId: "r" + window.posts.length, status: "pending", cost: 0 });
    if (/chat/.test(path)) return json({ choices: [{ message: { content: "the answer", reasoning: "plan first\n```\n\nthen write" } }], usage: {} });
    return json(/images/.test(path) ? { data: [{ b64_json: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" }], cost: 0 } : { url: location.origin + "/sound.mp3", cost: 0 });
  };
  const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms >= 2000 && ms <= 6000 ? 20 : ms, ...a);   // no waiting between polls
  // Which engine ran: the library's own runners are counted.
  window.byLibrary = 0;
  window.useLibrary = () => { const R = window.NanoodleEngine.RUNNERS; for (const k of Object.keys(R)) { const f = R[k]; R[k] = function (...a) { window.byLibrary++; return f.apply(this, a); }; } localStorage.removeItem("njs_engine"); };
  // Both return the requests and, for the step that was run, its status and its error text.
  const taken = (status, note, out = {}) => JSON.stringify({ posts: window.posts.splice(0), own: window.own.splice(0), status, note, out });
  window.inEditor = async (g, id) => {
    applyGraphData(structuredClone(g)); await runGroup([id]);
    const el = byId(id).el; return taken(el.dataset.status, el.querySelector(".result").textContent, byId(id).out);
  };
  window.inPlayer = async (g, id) => {
    const seen = {}, live = NoodleApp.materialize(structuredClone(g)); await NoodleApp.runGraph(live, { seeds: [id], onStatus: (n, status, note) => { seen[n] = [status, note]; } });
    return taken(...seen[id], live.byId(id).out);
  };
}

if (!chrome) { console.log("⊘ logic-wires: no Chrome, skipped"); process.exit(0); }
await chromePage(stub, async ({ open, run, until }) => {
  const everyRun = async (where, call) => {
    for (let round = 0; round < 4; round++) {
      if (round === 2) { await until("!!window.NanoodleEngine"); await run("useLibrary(), 0"); }
      for (const [what, g, id, good] of CASES) {
        const got = JSON.parse(await run(`${call}(${JSON.stringify(g)}, ${JSON.stringify(id)})`));
        ok(good(got.posts, got.posts.length, got), `${where}, run ${round + 1}: ${what}. ${JSON.stringify(got).slice(0, 700)}`);
      }
    }
    ok(await run("window.byLibrary") > 5, where + ": the later runs used the bundled library");
  };
  await open("/", "typeof catalogs !== 'undefined' && ['chat','image','video','decision'].every((k) => catalogs[k]?.length) && !!loadNjsEngine()", 20000);
  await run("undoMuted = true, 0");
  await everyRun("editor", "inEditor");

  // The card: a typed prompt stays in view while the wire only decides whether the step runs.
  const card = async (g, id) => { await run(`applyGraphData(${JSON.stringify(g)}), 0`); return JSON.parse(await run(`(() => { const w = byId("${id}").el.querySelector('textarea[data-f="prompt"]').parentElement, box = w.querySelector("textarea"), chip = w.querySelector(".wire-chip");
    return JSON.stringify({ typed: !box.hidden && !box.disabled, chip: chip.hidden ? "" : chip.textContent }); })()`)); };
  let c = await card(CASES[1][1], "v");
  ok(c.typed && /Decide only controls whether this step runs\. With nothing typed here, “no” is sent\./.test(c.chip), "the prompt stays open and the card says what the wire does: " + JSON.stringify(c));
  c = await card(CASES[3][1], "v");
  ok(!c.typed && /from Decide/.test(c.chip), "a wire that brings text still takes the field's place: " + JSON.stringify(c));
  const optional = CASES.find((x) => x[0].startsWith("an optional Text"))[1];
  c = await card(optional, "v");
  ok(c.typed && c.chip === "⚡ Text is empty, so what is set here is used.", "an empty optional Text says so on the next card: " + JSON.stringify(c));
  c = await run(`(() => { const box = byId("o").el.querySelector('[data-f="optional"]'); box.checked = false; box.dispatchEvent(new Event("input", { bubbles: true })); box.dispatchEvent(new Event("change", { bubbles: true })); return byId("v").el.querySelector('textarea[data-f="prompt"]').disabled; })()`);
  ok(c === true, "and the wire takes the field back when the Text is no longer optional");

  // The advanced options are those of the wired model. What is saved for the typed one comes back with it.
  c = JSON.parse(await run(`(() => { applyGraphData(${JSON.stringify(graph([node("m", "text", { text: "t/effort" }), llm("v", SAVED)], "m.text > v.model"))}); const v = byId("v"), seen = [];
    const look = () => seen.push([...v.el.querySelectorAll("[data-lf]")].map((x) => x.dataset.lf === "reasoningEffort" ? x.value + " of " + [...x.options].map((o) => o.value) : x.dataset.lf).join(" "));
    look(); byId("m").fields.text = "t/plain"; refreshModelsPickedBy(byId("m")); look(); removeLink(graph.links[0].id); look(); seen.push(v.fields.reasoningEffort + v.fields.format); return JSON.stringify(seen); })()`));
  ok(c[0] === "temperature default of default,none,high showThinking" && c[1] === "temperature" && /^temperature format medium of .* showThinking$/.test(c[2]) && c[3] === "mediumJSON", "the card's advanced options follow the wired model: " + c.join("; "));

  // Drawn by hand: the second side's wire joins the first, and one Undo takes only that wire away.
  c = JSON.parse(await run(`(async () => { applyGraphData(${JSON.stringify({ ...SIDES, links: SIDES.links.slice(0, 3) })}); undoMuted = false;
    const into = () => graph.links.filter((l) => l.to.node === "v").map((l) => l.from.node).join("+"), chip = () => byId("v").el.querySelector('textarea[data-f="prompt"]').parentElement.querySelector(".wire-chip").textContent, seen = [];
    connect("a", "text", "v", "prompt"); seen.push(into(), chip()); connect("b", "text", "v", "prompt"); seen.push(into(), chip(), String(nodeUnitUsd(byId("v")) > 0)); await runGroup(["v"]); seen.push(byId("v").el.dataset.status, String(window.posts.splice(0).length));
    undo(); seen.push(into()); connect("b", "text", "v", "prompt"); connect("t", "text", "v", "prompt"); seen.push(into()); undoMuted = true; return JSON.stringify(seen); })()`));
  ok(c.join("; ") === "a; ⚡ from LLM; a+b; ⚡ from LLM / LLM; true; done; 2; a; t", "both sides of a Decide can be drawn into one input: " + c.join("; "));

  const routed = CASES.find((x) => x[0].startsWith("an endpoint switched"))[1];
  c = JSON.parse(await run(`(() => { applyGraphData(${JSON.stringify(routed)}); const ports = () => [...byId("e").el.querySelectorAll(".col.out .port")].map((p) => p.dataset.port) + " " + graph.links.length, was = ports();
    const pick = byId("c").el.querySelector("select"); pick.value = pick.options[0].value; pick.dispatchEvent(new Event("change", { bubbles: true })); return JSON.stringify([was, ports()]); })()`));
  ok(c.join() === "image 2,text 2", "the endpoint shows the port of the mode its Choice picks, and keeps the wires of the other: " + c);

  await run(`inEditor(${JSON.stringify(CASES.find((x) => x[0].startsWith("and the card has both"))[1])}, "v")`);
  ok(await run(`[...byId("v").el.querySelectorAll(".result .rtext")].map((x) => x.textContent).join(" | ")`) === MODEL_THINKS + " | the answer", "the card shows the thinking above the answer");

  await open("/play.html", "!!window.NoodleApp?.runGraph");
  await everyRun("player", "inPlayer");
}).catch((e) => ok(false, e.message));

console.log(failed ? `✗ logic-wires: ${failed} of ${passed + failed} failed` : `✓ logic-wires: typed text, wired text and Decide's yes and no reach the request the same way in the editor, the player and both engines (${passed} checks)`);
process.exit(failed ? 1 : 0);
