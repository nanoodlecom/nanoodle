#!/usr/bin/env node
/**
 * The steps that take their file by public link only.
 * Split song: a song goes to Demucs once, with its length in whole seconds, and comes back as one sound for each part. A job that was
 * accepted is never sent again. Sound for video: MMAudio answers with the video that has the made sound in it, and the step also gives
 * that sound alone. A file, one without a readable length and one that is too long are refused before anything is paid.
 * Music: a model whose entry names image_url or video_url gets that input, and the link goes out under that name, also through a Decide.
 * Runs the real editor and the real player in Chrome with canned replies. No key, no request leaves this computer.
 */
import { readFileSync } from "node:fs";
import { terminalCommands } from "./play-engine.mjs";
import { chrome, withPage } from "./lib/chrome-page.mjs";

let passed = 0, failed = 0;
const ok = (good, name) => { if (good) passed++; else { failed++; console.error("✗ link-steps: " + name); } };
const PARTS = ["vocals", "drums", "bass", "guitar", "piano", "other"], SONG = "https://songs.example.test/";
const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");

// The step is known everywhere a step has to be known.
const terminal = terminalCommands(read("play.html"));
for (const [type, port, input] of [["splitsong","audio","aupload"], ["videosound","video","vupload"],
  ["cleanvoice","audio","aupload"], ["music","image","upload"], ["vedit","background","upload"]]) {
  const graph = {
    nodes:[{ id:"file", type:input }, { id:"step", type }],
    links:[{ from:{ node:"file", port:port==="background" ? "image" : port }, to:{ node:"step", port } }],
  };
  ok(terminal.supports(graph), "the terminal runs " + type);
  const { flags, links, files } = terminal.inputs(graph);
  ok(links && !files && flags.some(flag=>flag.includes("=YOUR_PUBLIC_")), type + " needs a public link");
}
for (const [file, text] of [["share-card.mjs", "splitsong:'Split song'"], ["guide/graph-format.html", "<td><code>splitsong</code></td><td>Split song</td>"], ["guide/run-headless.html", "<strong>Split song</strong>"], ["llms-full.txt", "- `splitsong` — 🎛️ Split song"], ["share-card.mjs", "videosound:'Sound for video'"], ["guide/graph-format.html", "<td><code>videosound</code></td><td>Sound for video</td>"], ["guide/run-headless.html", "<strong>Sound for video</strong>"], ["llms-full.txt", "- `videosound` — 🥁 Sound for video"]]) ok(read(file).includes(text), file);

// WAV of silence, 8 bits at 3000 Hz.
const wav = (secs) => { const n = secs * 3000, b = Buffer.alloc(44 + n, 128); b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(3000, 24); b.writeUInt32LE(3000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(n, 40); return b; };
const files = { [SONG + "typed.wav"]: { body: wav(5), headers: { "Content-Type": "audio/wav" } }, [SONG + "made.wav"]: { body: wav(7), headers: { "Content-Type": "audio/wav" } }, [SONG + "hour.wav"]: { body: wav(3601), headers: { "Content-Type": "audio/wav" } }, [SONG + "page.mp3"]: { body: "<h1>no</h1>", headers: { "Content-Type": "text/html" } } };
for (const part of PARTS) files[SONG + part + ".mp3"] = { body: wav(1), headers: { "Content-Type": "audio/wav", "Access-Control-Allow-Origin": "*" } };
const clip = readFileSync(new URL("../examples/practice/cam-c-h3lite.mp4", import.meta.url)), long = readFileSync(new URL("../examples/gallery/local-edits/seasons.mp4", import.meta.url));   // 5.17 and 15 seconds
files[SONG + "clip.mp4"] = files[SONG + "made.mp4"] = { body: clip };
files[SONG + "made.wav"].headers["Access-Control-Allow-Origin"] = "*";
const DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
files[SONG + "sea.png"] = files[SONG + "hill.png"] = { body: Buffer.from(DOT, "base64"), headers: { "Access-Control-Allow-Origin": "*" } };

if (!chrome) console.log("⊘ link-steps: no Chrome, so only the lists were checked");
else await withPage(stub, browser, files);
console.log(failed ? `✗ check-link-steps: ${failed} failed` : `✓ check-link-steps: ${passed} checks`);
process.exit(failed ? 1 : 0);

function stub() {
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "offline-key"); localStorage.setItem("njs_engine", "0");
  const model = (id, category, capabilities, pricing, more = {}) => ({ id, name: id, object: "model", category, capabilities, architecture: { modality: category === "audio_stt" ? "audio->text" : category === "audio_processing" ? "audio->audio" : "text->audio" }, pricing: { currency: "USD", ...pricing }, supported_parameters: more });
  const lists = { "/api/v1/decision-models": [{ id: "t/decide", name: "t/decide", object: "model", architecture: { input_modalities: ["text", "image"], output_modalities: ["decisions"] }, decision_input: { available: true, image_input: true }, pricing: { prompt: 0.1, completion: 0 } }], "/api/v1/models": [{ id: "t/chat", name: "t/chat", object: "model", capabilities: {}, pricing: { prompt: 1, completion: 1 }, architecture: { modality: "text->text" } }], "/api/v1/audio-models": [model("demucs", "audio_processing", { audio_to_audio: true, stem_separation: true }, { per_second: 0.001, minimum: 0.001 }, { min_duration: 1, max_duration: 3600 }), model("mureka-ai/stem-song", "audio_processing", { stem_separation: true }, { per_generation: 0.7 }),
    model("mmaudio-v2", "audio_generation", { text_to_audio: true, video_to_audio: true }, { per_second: 0.001, minimum: 0.001 }, { min_duration: 1, max_duration: 30 }), model("t/song", "audio_generation", { text_to_music: true }, { per_generation: 0.1 }),
    model("google/lyria-3.5", "audio_music", { text_to_music: true, image_to_music: true }, { per_generation: 0.11 }, { max_chars: 5000, image_url: { type: "string", format: "uri", required: false } }), model("t/picture", "audio_music", { image_to_music: true }, { per_generation: 0.1 }, { image_url: { type: "string", required: true } }),
    model("mirelo-ai/sfx2.0", "audio_generation", { text_to_audio: true, video_to_audio: true }, { per_second: 0.0165, multiplier_parameter: "num_samples", multiplier_min: 1, multiplier_max: 4, multiplier_default: 2 }, { duration: { default: 30 }, video_url: { type: "string" }, min_duration: 0.1, video_min_duration: 1, max_duration: 600, default_text_duration: 30, default_video_duration: 10 }), model("t/hear", "audio_stt", { speech_to_text: true }, { per_minute: 0.1 }, { supports_remote_url: true })] };
  const real = window.fetch, json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } }), songs = "https://songs.example.test/", jobs = {};
  window.sends = []; window.fails = 0; window.bare = false; let n = 0;
  window.fetch = async (input, opt = {}) => {
    const u = new URL(String(input.url || input), location.href);
    if (u.hostname !== "nano-gpt.com") return real(input, opt);
    if (u.pathname === "/api/tts/status") {
      const model = jobs[u.searchParams.get("runId")];
      if (model === "demucs" && fails-- > 0) return json({ error: "not now" }, 401);
      const parts = ["vocals", "drums", "bass", "guitar", "piano", "other"].map((stem) => ({ stem, url: songs + stem + ".mp3" }));
      return json(model === "demucs" ? { status: "completed", audioUrl: bare ? songs + "alone.mp3" : parts[0].url, ...(bare ? {} : { audioUrls: parts.map((p) => p.url), stems: parts.map((p) => p.stem), audioOutputs: parts }) } : { status: "completed", audioUrl: songs + "made.wav" });
    }
    if ((opt.method || "GET") === "GET") return json({ data: lists[u.pathname] || [] });
    const body = opt.body instanceof FormData ? Object.fromEntries(opt.body) : JSON.parse(opt.body);
    if (u.pathname === "/api/v1/audio/speech" && body.model === "mmaudio-v2") { sends.push(body); return /silent/.test(body.input) ? real("/demo-narration.mp3") : new Response(await (await real("/examples/practice/cam-c-h3lite.mp4")).blob(), { headers: { "Content-Type": "application/octet-stream" } }); }
    if (u.pathname === "/api/v1/audio/speech") { sends.push(body); const runId = "r" + ++n; jobs[runId] = body.model; return json({ status: "pending", runId, cost: 0.01 }, 202); }
    if (/chat\/completions$/.test(u.pathname)) { sends.push({ chat: true }); return json({ choices: [{ message: { content: "canned" } }] }); }
    if (/decisions$/.test(u.pathname)) { sends.push({ decision: true }); const { criteria } = body.questions.answer, first = Object.keys(criteria)[0]; return json({ answers: { answer: { type: "choice", choice: first, confidence: 1, probabilities: Object.fromEntries(Object.keys(criteria).map((k) => [k, +(k === first)])) } }, usage: { cost: 0 } }); }
    if (/images\/generations$/.test(u.pathname)) { sends.push({ picture: body.model }); return json({ data: [/crisp-upscale/.test(body.model) ? { url: songs + "sea.png" } : { b64_json: "iVBORw0KGgo=" }], cost: 0 }); }   // the upscaler answers with a link, as in a real reply
    if (/transcriptions$/.test(u.pathname)) { sends.push(body); return json({ text: "la la" }); }
    return json({});
  };
  // The outputs of every step, with the type and size of a file in place of its address.
  window.told = async (nodes) => Object.fromEntries(await Promise.all(nodes.map(async (n) => [n.id, Object.fromEntries(await Promise.all(Object.entries(n.out || {}).map(async ([k, v]) => { if (!/^blob:/.test(v)) return [k, v]; const b = await (await real(v)).blob(); return [k, b.type + " " + b.size]; })))])));
  const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms >= 900 && ms <= 6000 ? 20 : ms, ...a);   // no waiting between status checks
}

async function browser({ run, open, until, web }) {
  const node = (id, type, fields = {}, x = 40, y = 40) => ({ id, type, x, y, fields }), wire = (a, port, b, to = "audio") => ({ id: a + port + b, from: { node: a, port }, to: { node: b, port: to } });
  const whole = { v: 1, nodes: [node("link", "aupload", { url: SONG + "typed.wav" }), node("typed", "splitsong", { model: "demucs" }, 400), node("words", "transcribe", { model: "t/hear" }, 760),
    node("song", "music", { model: "t/song", prompt: "a waltz" }, 40, 700), node("made", "splitsong", {}, 400, 700),
    node("film", "vupload", { url: SONG + "clip.mp4" }, 40, 1300), node("noise", "videosound", { model: "mmaudio-v2", prompt: " glass breaks " }, 400, 1300), node("noted", "transcribe", { model: "t/hear" }, 760, 1300), node("alone", "videosound", { prompt: "silent film" }, 400, 1900)],
    links: [wire("film", "video", "noise", "video"), wire("noise", "audio", "noted"), wire("film", "video", "alone", "video"), wire("link", "audio", "typed"), wire("typed", "vocals", "words"), wire("song", "audio", "made")] };
  const file = "data:audio/wav;base64," + wav(1).toString("base64");
  const bad = (from, more = []) => ({ v: 1, nodes: [node("song", "music", { model: "t/song", prompt: "a waltz" }), node("from", ...from), node("s", "splitsong", { model: "demucs" }), ...more], links: [wire("from", "audio", "s"), ...more.map((x) => wire(x.id, "audio", "from"))] });
  const film = (from, more = [], prompt = "wind") => ({ v: 1, nodes: [node("from", ...from), node("s", "videosound", { model: "mmaudio-v2", prompt }), ...more], links: [wire("from", "video", "s", "video"), ...more.map((x) => wire(x.id, "video", "from", "video"))] });
  const wrong = [["a file", bad(["aupload", { audio: file }]), /needs a public link to the song\. A file from your device has none/, true], ["a cut", bad(["trim", { start: 0, length: 2 }], [node("up", "aupload", { url: SONG + "typed.wav" })]), /needs a public link/, true],
    ["no song", { v: 1, nodes: [node("s", "splitsong", { model: "demucs" })], links: [] }, /Connect a song to split/], ["a web page", bad(["aupload", { url: SONG + "page.mp3" }]), /length of this song can’t be read/], ["over an hour", bad(["aupload", { url: SONG + "hour.wav" }]), /takes up to 60 minutes/],
    ["an uploaded video", film(["vupload", { video: "data:video/mp4;base64," + clip.subarray(0, 900).toString("base64") }]), /needs a public link to the video\. A file from your device has none/, true], ["a cut video", film(["trimvideo", { start: 2 }], [node("up", "vupload", { url: SONG + "clip.mp4" })]), /needs a public link to the video/, true],
    ["a video without words", film(["vupload", { url: SONG + "clip.mp4" }], [], ""), /Type what you want to hear|prompt/i, true], ["a video link to a page", film(["vupload", { url: SONG + "page.mp3" }]), /length of this video can’t be read/], ["a long video", film(["vupload", { url: SONG + "hour.wav" }]), /This video is 3601 s long\. Sound for video takes up to 30 s/]];
  const check = (where, round, sends, out, error) => {
    const say = ` (${where}, run ${round}: ${error} ${JSON.stringify([sends, out])})`, split = sends.filter((s) => s.model === "demucs");
    ok(split.length === 2 && split.some((s) => JSON.stringify(s) === JSON.stringify({ model: "demucs", input: "", audio: SONG + "typed.wav", duration: 5 })) && split.some((s) => s.audio === SONG + "made.wav" && s.duration === 7), "one request for each song, with its link and its whole seconds" + say);
    for (const id of ["typed", "made"]) ok(JSON.stringify(out[id]) === JSON.stringify(Object.fromEntries(PARTS.map((p) => [p, SONG + p + ".mp3"]))), "one sound for each part" + say);
    const noise = sends.filter((s) => s.model === "mmaudio-v2").sort((a, b) => a.input < b.input ? -1 : 1);
    ok(JSON.stringify(noise) === JSON.stringify(["glass breaks", "silent film"].map((input) => ({ model: "mmaudio-v2", input, video_url: SONG + "clip.mp4", duration: 6 }))), "one request for a video, with its link and its whole seconds" + say);
    ok(/^video\/mp4 /.test(out.noise.video) && /^audio\/wav /.test(out.noise.audio) && out.noted.text === "la la", "the video comes back with its sound, and the sound goes on alone" + say);
    ok(!out.alone.video && /^audio\/mpeg /.test(out.alone.audio), "a reply with only a sound is given as a sound" + say);
    ok(sends.filter((s) => s.model === "t/hear").length === 2 && JSON.stringify(sends.filter((s) => s.model === "t/hear")).includes(SONG + "vocals.mp3") && out.words.text === "la la", "the voice goes on to the next step" + say);
  };
  // Music with a picture and with a video. The length for text is 30 s, so a typed 30 must go out where a video is wired: without it the model makes 10 s.
  const tune = (model, from, port = "image", fields = {}, more = []) => ({ v: 1, nodes: [node("words", "llm", { model: "t/chat", prompt: "a mood" }), node("s", "music", { model, ...fields }, 400), ...(from ? [node("from", ...from)] : []), ...more], links: [wire("words", "text", "s", "prompt"), ...(from ? [wire("from", port, "s", port)] : []), ...more.map((x) => wire(x.id, "video", "from", "video"))] });
  const PICTURE = SONG + "sea.png", film2 = ["vupload", { url: SONG + "clip.mp4" }], photo = ["upload", { image: "data:image/png;base64," + DOT }], drawn = ["image", { model: "t/draw", prompt: "a sea" }], sea = ["upload", { url: PICTURE }], hill = ["upload", { url: SONG + "hill.png" }];
  // A Decide hands on the picture it picked, or else the first one wired to it.
  const judged = (mode, ...pictures) => { const g = tune("google/lyria-3.5", ["decide", { model: "t/decide", mode, options: "calm\nwild" }]); pictures.forEach((p, i) => { g.nodes.push(node("p" + i, ...p)); g.links.push(wire("p" + i, "image", "from", "img" + (i + 1))); }); return g; };
  const runIf = (g, from, to) => ({ ...g, nodes: [...g.nodes, node("may" + to, "text", { text: from })], links: [...g.links, wire("may" + to, "text", to, "runIf")] });
  const either = judged("choose", drawn, ["decide", { model: "t/decide", mode: "choose", options: "calm\nwild" }]); either.nodes.push(node("sea", ...sea)); either.links.push(wire("sea", "image", "p1", "img1"));
  const upscaled = tune("google/lyria-3.5", ["edit", { model: "recraft-ai/recraft-crisp-upscale" }]); upscaled.nodes.push(node("up", ...hill)); upscaled.links.push(wire("up", "image", "from", "image"));
  const songs = [["the link that an upscaler answers with", upscaled, { model: "google/lyria-3.5", input: "canned", image_url: PICTURE }], ["a picture", tune("google/lyria-3.5", sea), { model: "google/lyria-3.5", input: "canned", image_url: PICTURE }], ["no picture", tune("google/lyria-3.5"), { model: "google/lyria-3.5", input: "canned" }],
    ["a video", tune("mirelo-ai/sfx2.0", film2, "video", { num_samples: "1" }), { model: "mirelo-ai/sfx2.0", input: "canned", num_samples: 1, video_url: SONG + "clip.mp4" }], ["a video and a length", tune("mirelo-ai/sfx2.0", film2, "video", { duration: "30" }), { model: "mirelo-ai/sfx2.0", input: "canned", video_url: SONG + "clip.mp4", duration: 30 }],
    ["a video and a very short length", tune("mirelo-ai/sfx2.0", film2, "video", { duration: "0.4" }), { model: "mirelo-ai/sfx2.0", input: "canned", duration: 1, video_url: SONG + "clip.mp4" }], ["no video", tune("mirelo-ai/sfx2.0", null, "", { duration: "30" }), { model: "mirelo-ai/sfx2.0", input: "canned" }],
    ...[["a link that a Decide picked", "pick", sea, hill], ["a link that a Decide picked over a file", "pick", sea, photo], ["the first picture of a Decide", "choose", sea, photo]].map(([name, ...of]) => [name, judged(...of), { model: "google/lyria-3.5", input: "canned", image_url: PICTURE }]),
    ["a link through two Decides, beside a drawn picture that is passed over", runIf(runIf(either, "", "p0"), "go", "p1"), { model: "google/lyria-3.5", input: "canned", image_url: PICTURE }]];
  const unsung = [["a picture file", tune("google/lyria-3.5", photo), /takes a picture by public link only/], ["a picture from an Image step", tune("google/lyria-3.5", drawn), /takes a picture by public link only/], ["a video file", tune("mirelo-ai/sfx2.0", ["vupload", { video: "data:video/mp4;base64,AAAA" }], "video"), /takes a video by public link only/],
    ["a cut video", tune("mirelo-ai/sfx2.0", ["trimvideo", { start: 2 }], "video", {}, [node("up", ...film2)]), /takes a video by public link only/], ["a picture for a model that takes none", tune("t/song", sea), /can’t send “image” to t\/song/],
    ...[["two drawn pictures that a Decide picks from", "pick", drawn, drawn], ["a drawn picture and a file that a Decide picks from", "pick", drawn, photo], ["a drawn picture that a Decide hands on first", "choose", drawn, sea]].map(([name, ...of]) => [name, judged(...of), /takes a picture by public link only/]),
    ["a drawn picture that a Decide hands on, where another step may be passed over", runIf(judged("choose", drawn, sea), "go", "s"), /takes a picture by public link only/],
    ["a video for a model that takes a picture", tune("google/lyria-3.5", film2, "video"), /can’t send “video” to google\/lyria-3\.5/], ["a missing picture", tune("t/picture"), /needs “image”/]];
  // go(graph) runs a graph once and gives what was sent, the outputs and the first error.
  const all = async (where, go) => {
    for (let round = 1; round <= 4; round++) {
      if (round === 3) { await until("!!window.NanoodleEngine"); await run(`localStorage.removeItem("njs_engine"), 0`); }
      const got = await go(whole); check(where, round, got.sends, got.out, got.error);
    }
    for (const [name, graph, message, first] of wrong) {
      const { sends, error } = await go(graph);
      ok(message.test(error) && !sends.some((s) => /demucs|mmaudio/.test(s.model)) && (!first || !sends.length), `${where}: ${name} is refused before it is paid${first ? ", and before any other step" : ""} (${JSON.stringify([sends.length, error])})`);
    }
    for (let round = 1; round <= 4; round++) {
      await run(round < 3 ? `localStorage.setItem("njs_engine", "0"), 0` : `localStorage.removeItem("njs_engine"), 0`);
      for (const [name, graph, body] of songs) { const { sends, error, out } = await go(graph), plain = (o) => JSON.stringify(Object.entries(o).sort()); const paid = sends.filter((s) => s.model); ok(paid.length === 1 && plain(paid[0]) === plain(body) && /made\.wav$/.test(out.s.audio), `${where}, run ${round}: Music with ${name} (${error} ${JSON.stringify([sends, out.s])})`); }
    }
    for (const [name, graph, message] of unsung) { const { sends, error } = await go(graph); ok(message.test(error) && !sends.length, `${where}: Music refuses ${name} before anything is paid (${JSON.stringify([sends, error])})`); }
  };

  // ---- the player
  await open("/play.html", "!!window.NoodleApp?.runGraph");
  await run(`window.go = async (g, keep) => { sends.length = 0; const app = keep && window.app || (window.app = NoodleApp.materialize(g)); let error = ""; await NoodleApp.runGraph(app, { onStatus: (id, status, message) => { if (status === "error") error ||= message; } }).catch((e) => { error ||= e.message; }); return JSON.stringify({ sends, error, out: await told(app.nodes) }); }, 0`);
  const play = async (graph, keep = false) => JSON.parse(await run(`go(${JSON.stringify(graph)}, ${keep})`));
  await all("player", play);
  await run("fails = 1, 0"); const alone = { v: 1, nodes: whole.nodes.slice(0, 2), links: [wire("link", "audio", "typed")] };
  let lost = await play(alone), found = await play(alone, true);
  ok(lost.sends.length === 1 && /HTTP 401/.test(lost.error) && !found.sends.length && found.out.typed.other === SONG + "other.mp3", `player: an accepted job is asked for again, not sent again (${JSON.stringify([lost, found])})`);

  await open("/play.html", "!!window.NoodleApp?.mount");
  await run(`document.body.innerHTML = '<div class="run-row"><button id="app-run">Run</button></div><div id="app-inputs"></div><div id="app-status"></div><div id="app-output"></div>'; window.NOODLE_GRAPH = ${JSON.stringify({ v: 1, nodes: [node("from", ...film2), node("s", "music", { model: "mirelo-ai/sfx2.0", prompt: "wind", duration: "0.4" })], links: [wire("from", "video", "s", "video")] })}; NoodleApp.mount(); 0`);
  await until(`/\\$/.test(document.querySelector("#app-runcost")?.textContent)`, 15000).catch(() => {}); const total = await run(`document.querySelector("#app-runcost")?.textContent`);
  ok(/\$0\.0330\D/.test(total), "player: a length under a second is priced as the second that is sent: " + total);

  // ---- the editor
  await open("/", "typeof catalogs !== 'undefined' && !!catalogs.audio?.length && !!loadNjsEngine()");
  await run(`window.go = async (g, keep) => { if (!keep) applyGraphData(g); sends.length = 0; await runGroup(graph.nodes.map((n) => n.id)); return JSON.stringify({ sends, error: graph.nodes.map((n) => n.el.dataset.status === "error" ? n.el.querySelector(".err")?.textContent || "" : "").find(Boolean) || "", out: await told(graph.nodes) }); }, 0`);
  const edit = async (graph, keep = false) => JSON.parse(await run(`go(${JSON.stringify(graph)}, ${keep})`));
  await run(`applyGraphData(${JSON.stringify(whole)}), 0`);
  const seen = web.length, forecast = { v: 1, nodes: [node("a", "aupload", { url: SONG + "secret.wav" }), node("h", "transcribe", { model: "t/hear" }), node("s", "splitsong", { model: "demucs" }), node("v", "vupload", { url: SONG + "secret.mp4" }), node("m", "videosound", { model: "mmaudio-v2", prompt: "wind" })], links: [wire("a", "audio", "h"), wire("a", "audio", "s"), wire("v", "video", "m", "video")] };
  await run(`applyGraphData(${JSON.stringify(forecast)}), refreshRunEstimate(), new Promise((r) => setTimeout(r, 300))`);
  ok(!web.slice(seen).some((url) => /secret/.test(url)), `a link that came with a workflow is not opened for the price (${web.slice(seen)})`);
  await run(`applyGraphData(${JSON.stringify(whole)}), 0`);
  const before = JSON.parse(await run(`JSON.stringify([nodeUnitUsd(byId("typed")), nodeUnitUsd(byId("made")) + nodeUnitUsd(byId("noise")), byId("made").el.querySelector("[data-f=model]")?.value || defModelFor("splitsong"), catalogs.audio.filter((m) => passesFilter(m, "stems")).map((m) => m.id)])`));
  ok(before[0] === 0.18 && Math.abs(before[1] - .185) < 1e-9 && before[2] === "demucs" && before[3].join() === "demucs", `three minutes of song and five seconds of video are assumed for a link that nobody opened yet (${JSON.stringify(before)})`);
  // A length under a second goes out as one second, so that is what the card shows.
  const lengths = JSON.parse(await run(`JSON.stringify(${JSON.stringify(["0.4", "", "3"].map((duration) => tune("mirelo-ai/sfx2.0", film2, "video", { duration })))}.map((g) => (applyGraphData(g), nodeUnitUsd(byId("s")))))`));
  ok(lengths.every((usd, i) => Math.abs(usd - [1, 10, 3][i] * 2 * 0.0165) < 1e-9), `editor: the price of sound for a video goes by the length that is sent (${lengths})`);
  await run(`applyGraphData(${JSON.stringify(whole)}), 0`);
  await all("editor", edit);
  await run("fails = 1, 0"); lost = await edit(alone); found = await edit(alone, true);
  ok(lost.sends.length === 1 && /HTTP 401/.test(lost.error) && !found.sends.length && found.out.typed.other === SONG + "other.mp3", `editor: an accepted job is asked for again, not sent again (${JSON.stringify([lost, found])})`);
  const card = JSON.parse(await run(`JSON.stringify([[...byId("typed").el.querySelectorAll(".stems audio")].map((a) => a.src), byId("typed").el.querySelectorAll(".stems [data-dl]").length])`));
  ok(card[0].join() === PARTS.map((p) => SONG + p + ".mp3").join() && card[1] === 6, `the card plays and saves every part, wired or not (${JSON.stringify(card)})`);
  await run("bare = true, 0"); const only = await edit(alone);
  ok(JSON.stringify(only.out.typed) === JSON.stringify({ vocals: SONG + "alone.mp3" }), `a job without a list of parts gives its own link as the voice (${JSON.stringify(only.out)})`);
}
