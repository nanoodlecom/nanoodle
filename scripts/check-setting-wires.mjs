#!/usr/bin/env node
/**
 * A text wire into a setting: a length, a shape, a seed, a voice, an option of the model, the start of a trim.
 * Runs the real editor and the real player in Chrome. Every wired value must send exactly what the same value set by hand
 * sends, twice over the built-in senders and twice over the bundled library. A text that fits nothing stops the step before
 * it sends anything. No key, no paid call: every reply is written here. Skipped when no browser is found.
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { chrome, withPage } from "./lib/chrome-page.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ setting-wires: " + m); } };

const node = (id, type, fields = {}) => ({ id, type, x: 0, y: 0, fields });
const link = (path) => { const [a, b] = path.split(" > ").map((s) => { const [node, ...port] = s.split("."); return { node, port: port.join(".") }; }); return { id: "l:" + path, from: a, to: b }; };
const graph = (nodes, ...wires) => ({ v: 1, nodes, links: wires.map(link) });
const PIC = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const pick = (selected, options = "landscape\nportrait\nsquare") => node("c", "choice", { options, selected });
const says = (text) => node("c", "text", { text });

const image = (fields) => node("v", "image", { model: "t/pixels", prompt: "a hill", ...fields }), ratios = (fields) => image({ model: "t/ratios", ...fields });
const clip = (fields) => node("v", "tvideo", { model: "t/clip", prompt: "waves", ...fields }), voice = (fields) => node("v", "tts", { model: "t/voice", prompt: "hello", ...fields });
const edit = (fields) => node("v", "edit", { model: "t/edit", prompt: "add snow", ...fields }), steps = (fields) => image({ model: "t/steps", ...fields });
const names = (fields) => image({ model: "t/names", ...fields }), song = (fields) => node("v", "music", { model: "t/song", prompt: "rain", ...fields }), chat = (fields) => node("v", "llm", { model: "t/thinks", prompt: "hi", reasoningEffort: "low", ...fields });

// [what it shows, the source, the port, the step as it is saved, the step with the same value set by hand]
const SAME = [
  ["portrait is the tall size, no bigger than the saved one", pick("portrait"), "size", image({ size: "1024x1024" }), image({ size: "768x1024" })],
  ["a saved large size stays large", pick("portrait"), "size", image({ size: "1920x1080" }), image({ size: "1080x1920" })],
  ["landscape is 16:9 where the model has it", pick("landscape"), "size", ratios({ size: "1:1" }), ratios({ size: "16:9" })],
  ["the same word sets the aspect of a video", pick("portrait"), "aspect", clip({ aspect: "16:9" }), clip({ aspect: "9:16" })],
  ["a shape drawn for aspect reaches a model that calls it size", says("9:16\n"), "aspect", ratios({ size: "1:1" }), ratios({ size: "9:16" })],
  ["on a model with size steps and an aspect, a shape for size sets the aspect", pick("portrait"), "size", steps({ size: "4k", aspect: "1:1" }), steps({ size: "4k", aspect: "9:16" })],
  ["pixels set the nearest step too", says("1024x1024"), "size", steps({ size: "4k", aspect: "16:9" }), steps({ size: "1k", aspect: "1:1" })],
  ["also a larger one", says("2160 x 3840"), "size", steps({ size: "1k", aspect: "1:1" }), steps({ size: "2k", aspect: "9:16" })],
  ["and so does a step in the text", says("2K, portrait"), "size", steps({ size: "4k", aspect: "1:1" }), steps({ size: "2k", aspect: "9:16" })],
  ["pixels that are listed go to size alone", says("960x960"), "size", steps({ size: "4k", aspect: "16:9" }), steps({ size: "960x960", aspect: "16:9" })],
  ["pixels for a resolution", says("1920x1080"), "resolution", clip({ resolution: "480p" }), clip({ resolution: "1080p" })],
  ["a named size goes by its shape, as its pixels are a guess", pick("portrait"), "size", names({ size: "square" }), names({ size: "portrait_16_9" })],
  ["a length with its unit", says("8 seconds"), "duration", clip({ duration: "4" }), clip({ duration: "8" })],
  ["between two lengths a tie goes to the shorter one", says("5s"), "duration", clip({ duration: "8" }), clip({ duration: "4" })],
  ["a longer one than there is goes to the longest", says("about 30 seconds."), "duration", clip({ duration: "4" }), clip({ duration: "8" })],
  ["720 is 720p", says(" 720 "), "resolution", clip({ resolution: "480p" }), clip({ resolution: "720p" })],
  ["a seed with a line break", says("41\n"), "seed", image({ seed: "7" }), image({ seed: "41" })],
  ["an option of the model, in any case", says("High"), "modelOpts.quality", image({}), image({ modelOpts: { quality: "high" } })],
  ["an option with a number in its name", says("inspire"), "modelOpts.fibo2_mode", edit({ model: "bria/fibo-2" }), edit({ model: "bria/fibo-2", modelOpts: { fibo2_mode: "inspire" } })],
  ["a number option", says("0.4"), "modelOpts.guidance", clip({}), clip({ modelOpts: { guidance: 0.4 } })],
  ["a JSON options object replaces the saved settings", says('{"guidance":0.4}'), "modelOpts", clip({ modelOpts: { sound: true } }), clip({ modelOpts: { guidance: 0.4 } })],
  ["a blank whole setting clears the saved object", says("   "), "modelOpts", clip({ modelOpts: { guidance: 0.4 } }), clip({})],
  ["an optional blank keeps the saved object", node("c", "text", { text:"", optional:true }), "modelOpts", clip({ modelOpts: { guidance: 0.4 } }), clip({ modelOpts: { guidance: 0.4 } })],
  ["a voice by its name", says("Nova"), "voice", voice({ voice: "ash" }), voice({ voice: "nova" })],
  ["a speed in range", says("1.5"), "speed", voice({}), voice({ speed: "1.5" })],
  ["the shape of an edit", pick("landscape"), "size", edit({ size: "1:1", matchSource: true }), edit({ size: "16:9", matchSource: false })],
  ["an empty text leaves the setting to the model", says(" "), "modelOpts.quality", image({ modelOpts: { quality: "high" } }), image({})],
  ["an optional empty text leaves the saved value", node("c", "text", { text: "", optional: true }), "duration", clip({ duration: "8" }), clip({ duration: "8" })],
  ["no turns a switch off", says("No."), "modelOpts.sound", clip({}), clip({ modelOpts: { sound: false } })],
  ["1 turns it on", says("1"), "modelOpts.sound", clip({ modelOpts: { sound: false } }), clip({ modelOpts: { sound: true } })],
  ["a blank text leaves it as it is", says(" "), "modelOpts.sound", clip({ modelOpts: { sound: false } }), clip({ modelOpts: { sound: false } })],
  ["a song without singing", says("yes"), "instrumental", song({}), song({ instrumental: true })],
  ["and one with it again", says("off"), "instrumental", song({ instrumental: true }), song({ instrumental: false })],
  ["the temperature of an LLM", says("0.3\n"), "temperature", chat({}), chat({ temperature: "0.3" })],
  ["written without its zero", says(".7"), "temperature", chat({}), chat({ temperature: "0.7" })],
  ["never above what the slider goes to", says("Temperature: 5"), "temperature", chat({ temperature: "0.3" }), chat({ temperature: "2" })],
  ["its thinking can be shown", says("TRUE"), "showThinking", chat({}), chat({ showThinking: true })],
  ["a file type in capitals", says("WAV"), "response_format", voice({}), voice({ response_format: "wav" })],
  ["an option that only another model has is left out", pick("portrait"), "modelOpts.style", clip({}), clip({})],
  ["a wired model keeps the wish to match the picture, wherever its own setting is", says("t/wide"), "model", edit({ model: "t/framed", size: "1k", aspect: "auto" }), edit({ model: "t/wide", matchSource: true })],
  ["and as many variations as it can make", says("t/two"), "model", image({ model: "t/four", size: "1:1", variations: "4" }), image({ model: "t/two", size: "1:1", variations: "2" })],
  ["a model id with a line break", says("t/ratios\n"), "model", image({ size: "1:1" }), ratios({ size: "1:1" })],
].map(([what, from, port, saved, hand]) => {
  const more = saved.type === "edit" ? [node("p", "upload", { image: PIC })] : [], wires = more.length ? ["p.image > v.image"] : [];
  return [what, graph([...more, from, saved], ...wires, "c.text > v." + port), graph([...more, hand], ...wires)];
});

// A model that repeats itself sends long texts. None of them may hold up the page.
{
  const lib = readFileSync(new URL("./lib/wired-settings.js", import.meta.url), "utf8"), { wiredShape, bareWord, wiredNumber, wiredSettingProblem } = vm.runInNewContext("const t = (s) => s;\n" + lib + "\n({ wiredShape, bareWord, wiredNumber, wiredSettingProblem })"), at = Date.now();
  const got = [wiredShape("1".repeat(8e4)), wiredShape("1" + " ".repeat(8e4) + "x"), bareWord("a" + "*".repeat(8e4) + "a").length, bareWord(`**"portrait".**`), wiredShape("1080 x 1920")?.px, wiredShape("16:9")?.ar,
    wiredNumber("1m1" + " ".repeat(8e4) + "x", true), wiredNumber("1 m" + " ".repeat(8e4) + "30 s", true), wiredNumber(" ".repeat(8e4) + "-8  seconds", true)];
  ok(JSON.stringify(got) === JSON.stringify([null, null, 80002, "portrait", 2073600, 16 / 9, null, 90, -8]) && Date.now() - at < 500, `long texts on a wire are read at once (${Date.now() - at} ms, ${JSON.stringify(got)})`);
  const cut = wiredSettingProblem({ label: "x", min: 1, max: 2 }, "a".repeat(59) + "🙂 more words");
  ok(cut.includes("a".repeat(59) + "…”"), "a message never ends in half an emoji: " + JSON.stringify(cut));
}

// A switch that an earlier step still sets may turn out either way: only what neither yes nor no changes stops the run beforehand.
{
  const lib = readFileSync(new URL("./lib/wired-settings.js", import.meta.url), "utf8"), { sureProblem } = vm.runInNewContext("const t = (s) => s;\n" + lib + "\n({ sureProblem })");
  const step = { type: "edit", waits: ["sound"], fields: { modelOpts: { sound: false } } }, it = { params: { sound: { type: "switch" } } }, needs = (on) => ({ fields: { modelOpts: { sound } } }) => (sound === on ? "" : "not like this");
  ok([needs(true), needs(false), needs(null)].map((test) => sureProblem(step, it, test)).join() === ",,not like this", "a switch on a wire is tried on and off before a run is refused");
}

// [what it shows, graph, the steps to run, how many paid requests go out, the step that stops, what it says]
const asks = node("m", "llm", { model: "t/chat", prompt: "how long?" }), other = node("o", "llm", { model: "t/chat", prompt: "a title" });
const seven = node("q", "compare", { op: "at least", value: "7" }), ONLY_RUNS = (name) => ({ test: (s) => s.includes(`A yes or no only decides whether a step runs, so it can’t turn “${name}” on or off. Connect it to “run only if” instead.`) });
const STOP = [
  ["an empty required text stops a JSON wire", graph([says(""), other, clip({})], "c.text > v.modelOpts"), ["v","o"], 0, /Fill in the Text step/],
  ["options must be a JSON object", graph([says("[]"), other, clip({})], "c.text > v.modelOpts"), ["v","o"], 0, /modelOpts expects a JSON object/],
  ["a LoRA wire must be a JSON list", graph([says("{}"), other, clip({})], "c.text > v.loras"), ["v","o"], 0, /loras expects a JSON list/],
  ["a bad adapter URL stops even an earlier paid step", graph([says('[{"url":"bad/url"}]'), other, clip({ model: "t/ltx" })], "c.text > v.loras"), ["v", "o"], 0, /HuggingFace repo id/],
  ["invalid generated options do not reach the video request", graph([asks, clip({})], "m.text > v.modelOpts"), ["v"], 1, /modelOpts expects a JSON object/],
  ["a wrong word from a Choice stops the run before anything is paid", graph([pick("diagonal", "diagonal\nportrait"), other, clip({})], "c.text > v.aspect"), ["v", "o"], 0, /Aspect got “diagonal” from its wire\. Use one of these: 16:9, 9:16\./],
  ["so does a voice nobody has", graph([says("a deep voice"), voice({})], "c.text > v.voice"), ["v"], 0, /Use one of these: alloy, ash, nova/],
  ["two numbers are no length", graph([asks, other, clip({})], "m.text > v.duration"), ["v", "o"], 2, /Duration got “3 shots of 5 seconds” from its wire\. Use one of these: 4, 6, 8\./],
  ["so does a file type that isn't there", graph([says("ogg"), voice({}), other], "c.text > v.response_format"), ["v", "o"], 0, /Format got “ogg” from its wire\. Use one of these: mp3, opus/],
  ["an LLM's answer stops that step alone", graph([asks, voice({}), other], "m.text > v.response_format"), ["v", "o"], 2, /Format got “3 shots of 5 seconds” from its wire/],
  ["a switch takes yes or no", graph([says("maybe"), clip({})], "c.text > v.modelOpts.sound"), ["v"], 0, /Sound got “maybe” from its wire\. Use yes or no\./],
  ["also one of a song", graph([says("loud"), song({})], "c.text > v.instrumental"), ["v"], 0, /Instrumental \(no vocals\) got “loud” from its wire\. Use yes or no\./],
  ["the yes of a Compare can't turn one, and nothing is paid before the run says so", graph([asks, seven, song({})], "m.text > q.text", "q.yes > v.instrumental"), ["v"], 0, ONLY_RUNS("Instrumental (no vocals)")],
  ["nor can its no", graph([asks, seven, clip({})], "m.text > q.text", "q.no > v.modelOpts.sound"), ["v"], 0, ONLY_RUNS("Sound")],
  ["a temperature is a number", graph([says("hot"), chat({})], "c.text > v.temperature"), ["v"], 0, /Temperature got “hot” from its wire\. Use one number from 0 to 2\./],
  ["and so is a width", graph([node("p", "upload", { image: PIC }), says("as wide as it gets"), node("v", "resize", { height: 4 })], "p.image > v.image", "c.text > v.width"), ["v"], 0, /Width \(px\) got “as wide as it gets” from its wire\. Use one number\./],
  ["or fill an option no model has", graph([says("high"), clip({})], "c.text > v.modelOpts.qualty"), ["v"], 0, /A wire can’t set “qualty” on this model/],
  ["a range is named by its ends", graph([says("fast"), voice({})], "c.text > v.speed"), ["v"], 0, /Use one number from 0\.25 to 2\./],
];
const ONE_FOR_ALL = graph([pick("portrait"), { ...image({ size: "1024x1024" }), id: "i" }, clip({ aspect: "16:9", duration: "8" })], "c.text > i.size", "c.text > v.aspect");
// One JSON text fills two settings of a video through Split text, whose names can be paths.
const film = (shape) => [says(JSON.stringify({ shape, scenes: [{ seconds: 8 }] })), node("s", "split", { names: "shape\nscenes.0.seconds" })];
const FIELDS = (shape) => graph([...film(shape), clip({ aspect: "16:9", duration: "4" })], "c.text > s.text", "s.shape > v.aspect", "s.scenes.0.seconds > v.duration");

function stub() {
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "offline-key"); localStorage.setItem("njs_engine", "0");
  const picture = (id, sizes, more = {}) => ({ id, name: id, capabilities: { image_generation: true, image_to_image: true }, architecture: { input_modalities: ["text", "image"], output_modalities: ["image"] }, pricing: { per_image: Object.fromEntries(sizes) }, supported_parameters: { resolutions: sizes.map((s) => s[0]), max_images: 4, ...more } });
  const list = (label, values, unit = "") => ({ type: "select", label, default: values[0], options: values.map((v) => ({ value: v, label: v + unit })) }), shapes = ["1:1", "16:9", "9:16"].map((s) => [s, 0.01]);
  const lists = {
    "/api/v1/models": [{ id: "t/chat", name: "chat", architecture: { input_modalities: ["text"], output_modalities: ["text"] }, pricing: { prompt: 1, completion: 1 } },
      { id: "t/thinks", name: "thinks", capabilities: { reasoning: true }, architecture: { input_modalities: ["text"], output_modalities: ["text"] }, pricing: { prompt: 1, completion: 1 } }],
    "/api/v1/image-models": [picture("t/pixels", [["1024x1024", 0.01], ["768x1024", 0.01], ["1024x768", 0.01], ["1920x1080", 0.02], ["1080x1920", 0.02]], { quality: ["low", "medium", "high"] }), picture("t/ratios", shapes), picture("t/edit", shapes), picture("bria/fibo-2", [["auto", 0.04]]), picture("t/wide", [["16:9", 0.01], ["1:1", 0.01]]), picture("t/framed", [["1k", 0.01]], { aspect_ratio: ["auto", "16:9", "1:1"] }),
      picture("t/two", shapes, { max_output_images: 2 }), picture("t/four", shapes, { max_output_images: 4 }),
      picture("t/steps", [["1k", 0.01], ["2k", 0.02], ["4k", 0.04], ["960x960", 0.01]], { aspect_ratio: ["1:1", "16:9", "9:16"], output_format: ["png", "gif"] }), picture("t/names", [["square", 0.002], ["portrait_4_3", 0.006], ["portrait_16_9", 0.0045]])],
    "/api/v1/video-models": [{ id: "t/clip", name: "clip", object: "model", capabilities: { video_generation: true, text_to_video: true }, architecture: { input_modalities: ["text"], output_modalities: ["video"] }, pricing: { currency: "USD", per_second: 0.01 },
      supported_parameters: { parameters: { resolution: list("Resolution", ["480p", "720p", "1080p"]), aspect_ratio: list("Aspect", ["16:9", "9:16"]), duration: list("Duration", ["4", "6", "8"], " seconds"), guidance: { type: "number", label: "Guidance", min: 0, max: 1, default: 0.5 }, sound: { type: "switch", label: "Sound", default: true } } } },
      { id: "t/other-clip", name: "other", object: "model", capabilities: { video_generation: true, text_to_video: true }, architecture: { input_modalities: ["text"], output_modalities: ["video"] }, pricing: { currency: "USD", per_second: 0.01 }, supported_parameters: { parameters: { style: list("Style", ["film", "drawing"]) } } }],
    "/api/v1/audio-models": [{ id: "t/voice", name: "voice", capabilities: { text_to_speech: true }, architecture: { modality: "text->audio", input_modalities: ["text"], output_modalities: ["audio"] }, pricing: { per_thousand_chars: 0.01 }, supported_parameters: { voices: ["alloy", "ash", "nova"] } },
      { id: "t/song", name: "song", capabilities: { music_generation: true }, architecture: { modality: "text->music", input_modalities: ["text"], output_modalities: ["audio"] }, pricing: { per_generation: 0.01 }, supported_parameters: {} }],
    "/api/v1/decision-models": [{ id: "t/decide", name: "decide", architecture: { input_modalities: ["text"], output_modalities: ["decisions"] }, pricing: { prompt: 0.1, completion: 0 } }],
  };
  const real = window.fetch, json = (o) => new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json" } }), PIC = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  // Only the first of these two members of the same video family lists an adapter slot.
  const videos = lists["/api/v1/video-models"];
  videos.push({ ...videos[0], id: "t/ltx", supported_parameters: { parameters: { lora_url_1: { type: "text" } } } },
    { ...videos[0], id: "t/ltx-plain" });
  window.posts = [];
  window.fetch = async (input, opt = {}) => {
    const u = new URL(String(input.url || input), location.href), path = u.pathname;
    if (u.origin === location.origin || /^(blob|data):/.test(u.protocol)) return real(input, opt);
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Failed to fetch");
    if (lists[path] && localStorage.getItem("no_lists")) throw new TypeError("Failed to fetch");
    if ((opt.method || "GET") === "GET") return path.startsWith("/api/video/status") ? json({ data: { status: "COMPLETED", output: { video: { url: location.origin + "/clip.mp4" } } } }) : json({ data: lists[path] || [] });
    if (!/generate-video|images\/|chat\/completions|audio\//.test(path)) return json({});
    if (window.reply) window.asked = opt.body;
    if (window.reply) return new Response("data: " + JSON.stringify({ choices: [{ delta: { content: window.reply }, finish_reason: "stop" }] }) + "\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    window.posts.push({ path, ...JSON.parse(opt.body) });
    if (/generate-video/.test(path)) return json({ runId: "r" + window.posts.length, status: "pending", cost: 0 });
    if (/chat/.test(path)) return json({ choices: [{ message: { content: opt.body.includes("pick settings") ? '{"guidance":0.4,"sound":false}' : "3 shots of 5 seconds" } }], usage: {} });
    return json(/images/.test(path) ? { data: [{ b64_json: PIC }], cost: 0 } : { url: "https://media.test/sound.mp3", cost: 0 });
  };
  const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms >= 2000 && ms <= 6000 ? 20 : ms, ...a);   // no waiting between polls
  window.byLibrary = 0;
  window.useLibrary = () => { const R = window.NanoodleEngine.RUNNERS; for (const k of Object.keys(R)) { const f = R[k]; R[k] = function (...a) { window.byLibrary++; return f.apply(this, a); }; } localStorage.removeItem("njs_engine"); };
  window.sizeOf = async (n) => { if (n.type !== "resize" || !n.out?.image) return; const i = new Image(); i.src = n.out.image; await i.decode(); return i.width + "x" + i.height; };
  window.inEditor = async (g, ids) => {
    window.posts.length = 0; applyGraphData(structuredClone(g)); await runGroup(ids);
    return JSON.stringify({ size: await window.sizeOf(byId("v")), posts: window.posts, status: byId("v").el.dataset.status, note: byId("v").el.querySelector(".result").textContent });
  };
  window.inPlayer = async (g, ids) => {
    localStorage.setItem("ngpt_key", "offline-key-" + (window.turn = (window.turn || 0) + 1));   // an app reuses what an account got for the same seed
    window.posts.length = 0; const seen = {}, done = {}, live = NoodleApp.materialize(structuredClone(g)); let note = "";
    try { await NoodleApp.runGraph(live, { seeds: ids, onStatus: (n, status, text) => { seen[n] = [status, text]; }, onResult: (n) => { done[n.id] = n; } }); } catch (e) { note = e.message; }
    return JSON.stringify({ size: done.v && await window.sizeOf(done.v), posts: window.posts, status: note ? "error" : seen.v?.[0], note: note || seen.v?.[1] });
  };
}

if (!chrome) { console.log("⊘ setting-wires: no Chrome, skipped"); process.exit(0); }
await withPage(stub, async ({ open, run, until }) => {
  const everyRun = async (where, call) => {
    const go = async (g, ids = ["v"]) => JSON.parse(await run(`${call}(${JSON.stringify(g)}, ${JSON.stringify(ids)})`));
    for (let round = 0; round < 4; round++) {
      if (round === 2) { await until("!!window.NanoodleEngine"); await run("useLibrary(), 0"); }
      const at = `${where}, run ${round + 1}: `;
      for (const [what, wired, hand] of SAME) {
        const a = await go(wired), b = await go(hand);
        ok(b.posts.length === 1 && JSON.stringify(a.posts) === JSON.stringify(b.posts), `${at}${what}. Wired: ${JSON.stringify(a).slice(0, 500)} By hand: ${JSON.stringify(b).slice(0, 500)}`);
      }
      // A whole object replaces the stored one before a more specific wire wins.
      const opts = '{"guidance":0.4,"sound":false}';
      for (const source of [says(opts), node("c","llm",{model:"t/chat",prompt:"pick settings"})]) {
        const target = clip({modelOpts:{guidance:0.8}}), toggle = node("z","text",{text:"yes"});
        const got = await go(graph([source,toggle,target], "z.text > v.modelOpts.sound", "c.text > v.modelOpts"));
        const post = got.posts.find(p=>p.path.endsWith("/generate-video"));
        ok(post?.sound===true && post.guidance===0.4 && !("0" in post), at+source.type+" options and subwire sent as named fields: "+JSON.stringify(got).slice(0, 500));
      }
      const url = "https://huggingface.co/a/b/resolve/main/c.safetensors";
      for (const model of ["t/ltx", "t/ltx-plain"]) {
        const got = await go(graph([says(JSON.stringify([{ url, strength: 0.5 }])), clip({ model })], "c.text > v.loras"));
        const [post] = got.posts;
        ok(got.posts.length === 1 && post.model === model && (model === "t/ltx" ? post.lora_url_1 === url && post.lora_scale_1 === 0.5 :
          !Object.keys(post).some((k) => k.startsWith("lora"))), at + "only declared adapter slots are sent for " + model + ": " + JSON.stringify(got).slice(0, 500));
      }
      for (const [what, g, ids, paid, message] of STOP) {
        const got = await go(g, ids);
        ok(got.posts.length === paid && got.posts.every((p) => /chat/.test(p.path)) && got.status === "error" && message.test(got.note), `${at}${what}. ${JSON.stringify(got).slice(0, 700)}`);
      }
      const wide = await go(graph([node("p", "upload", { image: PIC }), says("6 px"), node("v", "resize", { mode: "exact", width: 2, height: 3 })], "p.image > v.image", "c.text > v.width"));
      ok(wide.status === "done" && wide.size === "6x3", `${at}a wire sets the width of Resize. ${JSON.stringify(wide)}`);
      const fields = await go(FIELDS("portrait")), byHand = await go(graph([clip({ aspect: "9:16", duration: "8" })]));
      ok(fields.posts.length === 1 && JSON.stringify(fields.posts) === JSON.stringify(byHand.posts), `${at}two fields of a JSON text set the shape and the length. ${JSON.stringify(fields).slice(0, 500)}`);
      const odd = await go(FIELDS("diagonal"));
      ok(!odd.posts.length && odd.status === "error" && /Aspect got “diagonal” from its wire/.test(odd.note), `${at}a field that fits nothing stops the step unpaid. ${JSON.stringify(odd).slice(0, 500)}`);
      const { posts } = await go(ONE_FOR_ALL, ["i", "v"]), sent = JSON.stringify(posts);
      ok(posts.length === 2 && sent.includes('"768x1024"') && sent.includes('"9:16"'), `${at}one Choice sets the shape of a picture and a video. ${sent.slice(0, 600)}`);
    }
    ok(await run("window.byLibrary") > 20, where + ": the later runs used the bundled library");
  };
  await open("/", "typeof catalogs !== 'undefined' && ['chat','image','video','audio'].every((k) => catalogs[k]?.length) && !!loadNjsEngine()", 20000);
  await run("undoMuted = true, 0");
  await everyRun("editor", "inEditor");

  // The card: no socket until a text wire is dragged, then one on every setting it could fill. Wired, it names the step.
  const rest = (ms = 60) => run(`new Promise((r) => setTimeout(r, ${ms}))`);
  const row = (id, port) => `[...byId("${id}").el.querySelectorAll('[data-df="${port}"]')][0].parentElement`, sockets = () => run(`[...document.querySelectorAll(".setport")].map((p) => p.dataset.node + "." + p.dataset.port + (p.matches(".offer") ? "?" : "")).join(" ")`);
  await run(`applyGraphData(${JSON.stringify({ ...ONE_FOR_ALL, links: [] })}), 0`); await rest();
  ok(await sockets() === "" && await run(`!!${row("v", "aspect")}.querySelector(".setplug")`), "a card at rest has no sockets on its settings, only the ring that opens the list: " + await sockets());
  await run(`(() => { const p = byId("c").el.querySelector('.port[data-dir="out"]'), b = p.getBoundingClientRect(); p.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, clientX: b.x, clientY: b.y })); })()`);
  ok(/i\.size\? .*v\.resolution\? v\.aspect\? v\.duration\?/.test(await sockets()), "while a text wire is dragged every setting in sight has one: " + await sockets());
  await run(`window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1 }))`);
  ok(await sockets() === "", "and they go when it ends: " + await sockets());
  await run(`${row("v", "aspect")}.querySelector(".setplug").click()`);
  ok(await run(`[...document.querySelectorAll("#quickadd button")].map((b) => b.dataset.act).join()`) === "use:c,choice,other", "the ring lists the steps that can fill the setting");
  await run(`document.querySelector('#quickadd [data-act="use:c"]').click()`); await rest();
  const card = async (id, port) => JSON.parse(await run(`(() => { const w = ${row(id, port)}, c = w.querySelector("select"), chip = w.querySelector(".wire-chip"); return JSON.stringify([c.disabled, getComputedStyle(c).display === "none", c.value, chip ? chip.textContent : "", byId("${id}").fields.${port}]); })()`));
  let c = await card("v", "aspect");
  ok(c[0] && c[1] && c[4] === "16:9" && /from Choice.*"portrait" → 9:16/.test(c[3]), "wired, the control is off and the card says what comes from where: " + c);
  await run(`{ const s = byId("c").el.querySelector("select"); s.value = "square"; s.dispatchEvent(new Event("change", { bubbles: true })); }`); await rest();
  c = await card("v", "aspect");
  ok(/Aspect got “square” from its wire\. Use one of these: 16:9, 9:16\./.test(c[3]), "a value that doesn't fit is shown before the run: " + c);
  await run(`${row("v", "aspect")}.querySelector(".setplug").click()`); await run(`document.querySelector('#quickadd [data-act="cut"]').click()`); await rest();
  c = await card("v", "aspect");
  ok(!c[0] && !c[1] && c[2] === "16:9" && !c[3] && await sockets() === "", "without the wire the saved value is back: " + c);
  await run(`${row("v", "duration")}.querySelector(".setplug").click()`); await run(`document.querySelector('#quickadd [data-act="choice"]').click()`); await rest();
  ok(await run(`(() => { const n = graph.nodes.at(-1); return [n.type, n.name, n.fields.options, n.fields.selected, graph.links.map((l) => l.to.port)].join("|"); })()`) === "choice|Duration|4 seconds\n6 seconds\n8 seconds|8 seconds|duration", "a new Choice has the values the setting takes, and starts at the saved one");
  ok(await run(`!priceWaits(byId("v"))`), "the estimate knows what that Choice sends");
  // A switch: the list offers a Choice of yes and no, the card says what it is set to, and the saved position stays.
  await run(`applyGraphData(${JSON.stringify(graph([clip({ modelOpts: { sound: false } }), chat({ temperature: "0.4" }), node("w", "resize", {})].map((n, i) => ({ ...n, id: "vlw"[i] }))))}), document.querySelectorAll(".node details").forEach((d) => { d.open = true; }), 0`); await rest();
  const box = (what) => run(`(() => { const e = byId("v").el.querySelector('[data-of="sound"]'), w = e.parentElement; ${what}; return [e.checked, e.disabled, w.querySelector(".wire-chip")?.textContent, byId("v").fields.modelOpts.sound].join("|"); })()`);
  await box(`w.querySelector(".setplug").click()`); await run(`document.querySelector('#quickadd [data-act="choice"]').click()`); await rest();
  c = await run(`(() => { const n = graph.nodes.at(-1); return [n.type, n.name, n.fields.options, n.fields.selected].join("|"); })()`) + "/" + await box(`w.querySelector(".setport").click()`);
  ok(c === "choice|Sound|yes\nno|no/false|true|⚡ from Sound: \"no\" → off|false", "a new Choice turns a switch: " + c);
  await run(`{ const s = graph.nodes.at(-1).el.querySelector("select"); s.value = "yes"; s.dispatchEvent(new Event("change", { bubbles: true })); }`); await rest(); c = await box("");
  await run("removeLink(graph.links[0].id), 0"); await rest(); c += "/" + await box("");
  ok(c === "true|true|⚡ from Sound: \"yes\" → on|false/false|false||false", "and the saved position comes back without the wire: " + c);
  // A yes or no is not offered to a switch, is refused there, and the card of a workflow that has one says why.
  const pull = async (port) => { await run(`(() => { const p = document.querySelector('.port[data-node="q"][data-port="${port}"]'), b = p.getBoundingClientRect(); p.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, clientX: b.x, clientY: b.y })); })()`); const seen = await sockets(); await run(`window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1 }))`); return seen; };
  await run(`{ const q = addNode("compare", 0, 900); q.id = "q"; rerenderNode(q); } 0`); c = await pull("yes");
  ok(/v\.runIf\?/.test(c) && /v\.duration\?/.test(c) && /l\.temperature\?/.test(c) && !/sound|showThinking/.test(c), "a yes is offered to every setting but the switches: " + c);
  ok(await run(`!connect("q", "yes", "v", "modelOpts.sound") && !graph.links.some((l) => l.from.node === "q") && [...document.querySelectorAll(".toast, #toast")].some((x) => /can’t turn “Sound” on or off/.test(x.textContent))`), "a drop on one is refused, with the reason");
  await run(`applyGraphData(${JSON.stringify(graph([seven, song({})], "q.yes > v.instrumental"))}), 0`); await rest();
  c = await run(`byId("v").el.querySelector('[data-pf="instrumental"]').parentElement.querySelector(".wire-chip").textContent`); ok(ONLY_RUNS("Instrumental (no vocals)").test(c), "the card says so too: " + c);
  await run(`applyGraphData(${JSON.stringify(graph([chat({ temperature: "0.4" }), node("w", "resize", {})].map((n, i) => ({ ...n, id: "lw"[i] }))))}), document.querySelectorAll(".node details").forEach((d) => { d.open = true; }), 0`); await rest();
  c = await run(`["l", "w"].map((id) => [...byId(id).el.querySelectorAll(".setplug")].map((p) => p.ariaLabel.split(":")[0]).join()).join("|")`);
  ok(c === "temperature,show thinking|width (px),height (px)", "an LLM and Resize have settings a wire can fill: " + c);
  await run(`applyGraphData(${JSON.stringify(graph([asks, clip({})], "m.text > v.duration"))}), 0`); await rest(400);
  ok(/depends on a wire/.test(await run(`$("runest").textContent`)), "a length only an LLM knows makes the estimate depend on it: " + await run(`$("runest").textContent`));

  // A shape for size fills aspect on a model with size steps: the card shows it there and closes that control, not the size.
  const both = async (text) => {
    await run(`applyGraphData(${JSON.stringify(graph([says(text), steps({ size: "4k", aspect: "1:1" })], "c.text > v.size"))}), 0`); await rest();
    const at = (port) => run(`(() => { const w = ${row("v", port)}; return "${port}" + (w.querySelector("select").disabled ? " off " : " on ") + (w.querySelector(".setport") ? "socket " : "") + (w.querySelector(".wire-chip")?.textContent || ""); })()`);
    return await at("size") + " / " + await at("aspect");
  };
  c = await both("portrait");
  ok(/^size on  \/ aspect off socket ⚡ from Text: "portrait" → 9:16$/.test(c), "a shape wired to size closes the aspect it fills: " + c);
  c = await both("1024x1024");
  ok(/^size off socket .* → 1k \/ aspect off .* → 1:1$/.test(c), "pixels close both: " + c);
  c = await both("2k");
  ok(/^size off socket .*"2k" \/ aspect on $/.test(c), "a size step leaves the aspect open: " + c);

  // A text is read by the list of the model. Before it has loaded a run waits for it, and without it nothing is sent.
  const late = JSON.stringify(graph([pick("portrait"), ratios({ size: "1:1" })], "c.text > v.size"));
  const unlisted = () => run(`catalogs.image = null, catalogFetchedAt.image = 0, inEditor(${late}, ["v"])`);
  c = await unlisted();
  ok(/"size":"9:16"/.test(c), "a run waits for the model list: " + c);
  await run(`localStorage.setItem("no_lists", "1")`);
  c = JSON.parse(await unlisted());
  ok(!c.posts.length && /This model’s settings are not known/.test(c.note), "without the list nothing is sent: " + JSON.stringify(c));
  await run(`localStorage.removeItem("no_lists"), refreshCatalog("image").then(() => 0)`);

  // Describe changes can draw such a wire, also into an option of the model.
  const describe = async (rows) => {
    await run(`applyGraphData(${JSON.stringify(graph([pick("portrait"), node("q", "text", { text: "high" }), image({})]))}); window.reply = ${JSON.stringify("```diff\n--- a/noodle-graph.txt\n+++ b/noodle-graph.txt\n@@\n" + rows + "\n```")}; { const box = document.querySelector("#describegoal"); box.value = "one shape"; box.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#describego").click(); } 0`);
    await until(`/[✓⚠]/.test(document.querySelector("#describestatus").textContent)`, 8000);
    return run(`window.reply = null, graph.links.map((l) => l.from.node + " > " + l.to.node + "." + l.to.port).join() + " " + document.querySelector("#describestatus").textContent`);
  };
  c = await describe("+v.size <- c.text\n+v.modelOpts.quality <- q.text");
  ok(c.startsWith("c > v.size,q > v.modelOpts.quality "), "Describe changes: " + c);
  c = await describe("+v.modelOpts.qualty <- q.text");
  ok(c.startsWith(" ") && /v\.modelOpts\.qualty is no option of t\/pixels that a wire can fill\. It has: quality/.test(await run("window.asked")), "and hears about a name that isn't there: " + c);

  // Import builds cards before restoring their wires. A malformed value must
  // remain available for validation, and only a real mode wire may override it.
  const invalid = Object.fromEntries(["mode", "take", "strength", "expression", "blink", "dialogue", "cues"].map(key => [key, [{ toString: "x" }]]));
  const faces = graph([says("game"), node("broken", "lipsync3d", invalid), node("wired", "lipsync3d", { mode: invalid.mode }),
    node("list", "lipsync3d", { mode: ["game"] })], "c.text > wired.mode");
  await run(`applyGraphData(${JSON.stringify(faces)}), 0`);
  ok(await run(`JSON.stringify(byId("broken").fields.mode)`) === JSON.stringify(invalid.mode), "the editor keeps a malformed speech mode for validation");
  ok(await run(`["broken","wired","list"].map(id => byId(id).el.querySelector("[data-livevoice]").hidden).join()`) === "true,false,true",
    "the editor recognizes Game dialogue from its wire and ignores list-valued modes");

  await open("/play.html", "!!window.NoodleApp?.runGraph");
  await run(`localStorage.setItem("no_lists", "1")`);
  c = JSON.parse(await run(`inPlayer(${late}, ["v"])`));
  ok(!c.posts.length && /This model’s settings are not known/.test(c.note), "an app without the model list sends nothing: " + JSON.stringify(c));
  await run(`localStorage.removeItem("no_lists")`);
  await everyRun("player", "inPlayer");
  const names = JSON.parse(await run(`JSON.stringify([NoodleApp.deriveInputs(NoodleApp.materialize(${JSON.stringify(ONE_FOR_ALL)})), NoodleApp.deriveSettings(NoodleApp.materialize(${JSON.stringify(ONE_FOR_ALL)}))].map((list) => list.map((x) => (x.node?.id ?? x.id) + "." + (x.field ?? x.key ?? ""))))`));
  ok(names[0].some((x) => x.startsWith("c.")) && names[1].includes("v.duration") && !names[1].includes("v.aspect") && !names[1].includes("i.size"), "an app asks for the Choice and not for the settings it drives: " + JSON.stringify(names));
  const mount = async (g) => {
    await open("/play.html", "!!window.NoodleApp?.mount");
    await run(`{ document.body.innerHTML = '<div class="run-row"><button id="app-run">Run</button></div><div id="app-inputs"></div><div id="app-status"></div><div id="app-output"></div>'; window.NOODLE_GRAPH = ${JSON.stringify(g)}; NoodleApp.mount(); }`);
  };
  await mount(faces);
  const recording = await run(`[...document.querySelectorAll("#app-inputs textarea[data-ns=set]")].map(el => el.closest(".field").hidden).join()`);
  ok(recording === "false,false,true,true,false,false", "only the wired Game dialogue hides the recording controls in an app: " + recording);
  // Run a local export. Selections from a wire, wired lists and an ordinary
  // dropdown each have a different public form, and the locks hide both sources.
  await mount(graph([
    node("selection", "text", { text: "blue", locked: true }),
    node("list", "text", { text: "teal\norange", locked: "true" }),
    node("fixed", "choice", { options: "red\nblue", selected: "red" }),
    node("dynamic", "choice", { options: "red\nblue", selected: "teal" }),
    pick("down", "up\ndown"),
  ], "selection.text > fixed.selected", "list.text > dynamic.options"));
  const form = await run(`[...document.querySelectorAll("#app-inputs [data-ns=in]")].map(e => e.type + "=" + e.value).sort().join()`);
  ok(form === "select-one=down,text=teal", "an app offers a text field only for a wired list and keeps both saved choices: " + form);
  await run(`{ const field = document.querySelector("input[data-ns=in]"); field.value = "orange";
    field.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#app-run").click(); }`);
  await until(`["blue", "orange", "down"].every(v => document.querySelector("#app-output").textContent.includes(v))`);
  const app = async (g) => {
    await mount(g);
    await until(`/\\$/.test(document.querySelector("#app-runcost")?.textContent)`, 15000);
    return run(`document.querySelector("#app-runcost").textContent`);
  };
  await app(graph([says("9:16"), ratios({ size: "1:1" })], "c.text > v.aspect"));
  const inputs = () => run(`[...document.querySelectorAll("#app-inputs .field")].filter((f) => !f.hidden && f.style.display !== "none").map((f) => f.querySelector("label")?.textContent.trim()).join()`);
  await until(`[...document.querySelectorAll("#app-inputs .field")].some((f) => f.style.display === "none")`, 8000).catch(() => {});
  ok(/Image prompt.*Variations.*Seed/.test(await inputs()) && !/size|aspect/i.test(await inputs()), "nor for the size of a model that takes the wired shape there: " + await inputs());
  const shapes = async (text) => { await app(graph([says(text), steps({ size: "4k", aspect: "1:1" })], "c.text > v.size")); await rest(200); return inputs(); };
  ok(!/aspect/i.test(await shapes("portrait")) && /aspect/i.test(await shapes("2k")), "an app asks for the aspect only when the wire into size leaves it open");
  const gif = await app(graph([says("gif"), steps({}), { ...ratios({}), id: "w" }], "c.text > v.modelOpts.output_format"));
  ok(/unknown GIF/.test(gif), "an app's price says that a wired GIF has none: " + gif);
  const known = await app(graph([says("8 seconds"), clip({ duration: "4" })], "c.text > v.duration")), waits = await app(graph([asks, clip({ duration: "4" })], "m.text > v.duration")), hand = await app(graph([clip({ duration: "8" })]));
  ok(known === hand && /depends on an earlier step/.test(waits), `an app's price follows a length that is known and says when it isn't: ${known} ${hand} ${waits}`);
  await app(graph([says("long"), clip({})], "c.text > v.duration"));
  await run(`document.querySelector("#app-run").click()`); await until(`/from its wire/.test(document.querySelector("#app-status").textContent)`, 8000);
  c = await run(`document.querySelector("#app-status").textContent`);
  ok(/Duration got “long”/.test(c) && !/Done/.test(c), "an app says why it didn't start, not that it is done: " + c);
}).catch((e) => ok(false, e.message));

console.log(failed ? `✗ setting-wires: ${failed} of ${passed + failed} failed` : `✓ setting-wires: a wired setting sends what the same setting sends by hand, and a wrong one stops its step, in the editor, the player and both engines (${passed} checks)`);
process.exit(failed ? 1 : 0);
