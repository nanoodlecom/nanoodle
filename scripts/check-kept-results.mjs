#!/usr/bin/env node
/**
 * Finished results survive a reload in the real editor. Run reuses every matching result. Only Rerun all starts fresh.
 * One browser profile goes through several visits: each visit loads the page anew. What a visit sends is what it would
 * pay for, so the check counts requests. Results must stay away when a setting changed, for another account, when their
 * file is no longer there, and after their workspace was closed. They stay apart in two browser tabs, make room for the
 * user's own work, and don't make an old copy of a workspace look like new work. No key, no paid call: every reply is
 * written here.
 * The page has the content policy that _headers gives it on the live site: what that blocks, no card can show.
 * Skipped when no browser is found.
 */
import { readFileSync } from "node:fs";
import { chrome, withPage } from "./lib/chrome-page.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ kept-results: " + m); } };

// Text > Chat > Speech (gives a link) > Transcribe > Chat. Each model makes a distinct result.
const node = (id, type, fields) => ({ id, type, x: 0, y: 0, fields }), wire = (a, p, b, q) => ({ id: a + b, from: { node: a, port: p }, to: { node: b, port: q } });
const GRAPH = { v: 1, nodes: [node("say", "text", { text: "a fox" }), node("story", "llm", { model: "t/chat", prompt: "" }), node("voice", "tts", { model: "t/voice", prompt: "" }), node("heard", "transcribe", { model: "t/ears" }), node("last", "llm", { model: "t/chat", prompt: "" })],
  links: [wire("say", "text", "story", "prompt"), wire("story", "text", "voice", "prompt"), wire("voice", "audio", "heard", "audio"), wire("heard", "text", "last", "prompt")] };
const PAID = ["story", "voice", "heard", "last"];

function stub() {
  const set = (k, v) => localStorage.getItem(k) ?? localStorage.setItem(k, v);
  set("noodle_hint_dismissed", "1"); set("noodle_lang", "en"); set("ngpt_key", "offline-key"); set("njs_engine", "0");
  // An isolated Chrome may report offline even when the fixture serves files.
  // Control the browser's connection separately from the media server below.
  Object.defineProperty(navigator, "onLine", { value: localStorage.getItem("offline") !== "1" });
  const model = (id, category, caps, modality) => ({ id, name: id, object: "model", category, capabilities: caps, architecture: { modality, input_modalities: modality.split("->")[0].split("+"), output_modalities: [modality.split("->")[1]] }, pricing: { prompt: 1, completion: 1, per_thousand_chars: 0.01, per_minute: 0.06, currency: "USD" }, supported_parameters: {} });
  const lists = { "/api/v1/models": [model("t/chat", "", { vision: true }, "text+image->text")], "/api/v1/decision-models": [{ id: "t/decide", name: "decide", architecture: { input_modalities: ["text", "image"], output_modalities: ["decisions"] }, pricing: { prompt: 0.1, completion: 0 }, decision_input: { available: true, image_input: true } }], "/api/v1/audio-models": [model("t/voice", "audio_tts", { text_to_speech: true }, "text->audio"), { ...model("t/voice-design", "audio_tts", { text_to_speech: true }, "text->audio"), supported_parameters: { max_chars: 20 } }, model("t/ears", "audio_stt", { speech_to_text: true }, "audio->text")], "/api/v1/image-models": [{ ...model("t/pic", "", { image_generation: true }, "text->image"), pricing: { per_image: { auto: 0.01 }, currency: "USD" }, supported_parameters: { resolutions: ["auto"] } }] };
  const real = window.fetch, json = (o) => new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json" } });
  const clip = (seed) => { const b = new Uint8Array(1644), v = new DataView(b.buffer), str = (o, t) => [...t].forEach((c, i) => b[o + i] = c.charCodeAt(0)); str(0, "RIFF"); v.setUint32(4, 1636, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, 1600, true); b[50] = seed; return b; };
  const noise = (size) => { const b = new Uint8Array(size); for (let i = 0; i < size; i += 65536) crypto.getRandomValues(b.subarray(i, Math.min(size, i + 65536))); return b; };   // doesn't get smaller on the disk
  window.picture = (size) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(new Blob([noise(size)], { type: "image/png" })); });
  if (localStorage.getItem("slowdb")) {   // the workspace database answers after the page stopped waiting for it
    // Keep the retry behind the same gate. On a busy browser the retry
    // can otherwise finish before the test sees the fallback canvas.
    const open = IDBFactory.prototype.open, pending = [];
    window.releaseWorkspace = () => {
      IDBFactory.prototype.open = open;
      for (const start of pending) start();
    };
    IDBFactory.prototype.open = function (name, ...rest) {
      if (name !== "nanoodle-workspaces") return open.call(this, name, ...rest);
      const late = {};
      pending.push(() => {
        const r = open.call(this, name, ...rest);
        for (const on of ["onupgradeneeded", "onerror", "onsuccess"]) r[on] = (e) => {
          late.result = on === "onerror" ? undefined : r.result;
          late.error = on === "onerror" ? r.error : null;
          late[on]?.(e);
        };
      });
      return late;
    };
  }
  // Keep catalogs pending until the test actually clicks Run, even on a slow reload.
  const listsReady = localStorage.getItem("slowlists") ? new Promise((resolve) => { window.releaseLists = resolve; }) : null;
  window.sends = []; window.reads = [];
  window.fetch = async (input, opt = {}) => {
    const u = new URL(String(input.url || input), location.href);
    if (u.origin === location.origin || /^(blob|data):/.test(u.protocol)) return real(input, opt);
    if (u.hostname === "media.example.test") {   // "link" says how the provider's files behave: gone, or closed to this page
      const how = localStorage.getItem("link"); if (how === "closed") throw new TypeError("Failed to fetch");
      return how === "gone" ? new Response("<h1>gone</h1>", { status: 404 }) : new Response(new Blob([clip(+u.pathname.slice(1)), noise(+localStorage.getItem("pad"))]), { headers: { "Content-Type": "audio/wav" } });
    }
    if (u.port === "8787") { if (opt.body) return json({ data: [{ url: "http://127.0.0.1:8787/mine.png" }] }); reads.push(u.pathname); return new Response(Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)), { headers: { "Content-Type": "image/png" } }); }
    if (u.hostname === "public.example.test") return json({ data: [{ url: "http://127.0.0.1:8787/camera.png" }] });
    if (u.pathname.endsWith("/decisions")) {
      sends.push({ kind: "decision" });
      return json({ answers: { answer: { type: "noul", noul: window.answer ?? 0.9 } }, usage: { cost: 0 } });
    }
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Failed to fetch");
    if ((opt.method || "GET") === "GET") { if (lists[u.pathname]) await listsReady; return json({ data: lists[u.pathname] || [] }); }
    if (!/transcri|chat\/completions|audio\/speech|images\/gen/.test(u.pathname)) return json({});
    const form = opt.body instanceof FormData, body = form ? Object.fromEntries(opt.body) : JSON.parse(opt.body), n = +localStorage.getItem("made") + 1;   // each reply is new, also across visits
    localStorage.setItem("made", n);
    if (window.failSpeech && /speech/.test(u.pathname)) { window.failSpeech = false; sends.push({ kind: "failure" }); return json({ error: { message: "failed speech" } }); }
    if (window.hold && u.pathname.endsWith(window.hold)) await new Promise((r) => { window.resume = () => { window.hold = ""; delete window.resume; r(); }; });
    if (/images/.test(u.pathname)) { sends.push({ kind: "picture", seed: body.seed }); return json({ data: [{ url: `https://media.example.test/${n}.png` }], cost: 0 }); }
    sends.push(/chat/.test(u.pathname) ? { kind: "chat", text: JSON.stringify(body.messages) } : /speech/.test(u.pathname) ? { kind: "voice" } : { kind: "heard", form, link: body.file_url });
    return /chat/.test(u.pathname) ? json({ choices: [{ message: { content: "words " + n } }] }) : /speech/.test(u.pathname) ? json({ url: `https://media.example.test/${n}${localStorage.getItem("sign") || ""}`, cost: 0 }) : json({ text: "heard " + n, language: "en", duration: 1 });
  };
  window.stored = async () => inResults("readonly", (s) => s.getAll()).then((all) => all.map((r) => r.k).sort().join());
  // Every record is written: the run is over and nothing changes any more.
  window.settled = async () => { for (let was = null, at = Date.now(); Date.now() - at < 4000;) { const now = runningNodes.size + await stored().catch(() => "none"); if (now === was && !runningNodes.size) return; was = now; await new Promise((r) => setTimeout(r, 120)); } };
  window.runNow = async (target = "run") => {
    sends.length = 0;
    if (target === "ctrl" || target === "cmd") {
      document.activeElement.blur();
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: target === "ctrl", metaKey: target === "cmd", bubbles: true, cancelable: true }));
    } else (byId(target)?.el.querySelector("[data-act=run]") || document.getElementById(target)).click();
    while (runningNodes.size) await new Promise((r) => setTimeout(r, 20));
    await settled();
    return sends.splice(0);
  };
  window.cards = () => ({ done: graph.nodes.filter((n) => Object.keys(n.out || {}).length && n.el.dataset.status === "done").map((n) => n.id).join(), text: graph.nodes.map((n) => n.out?.text || "").join("|"), chip: document.getElementById("runest").textContent.replace(/\u00a0/g, " "), sent: sends.length });
}

if (!chrome) { console.log("⊘ kept-results: no Chrome, nothing checked"); process.exit(0); }
// What the browser gets for a link in a card, which can load what the page's own code can't read.
let mediaAvailable = false, slow = null;
const wav = Buffer.alloc(1644); wav.write("RIFF"); wav.writeUInt32LE(1636, 4); wav.write("WAVEfmt ", 8); [[16, 16, 4], [1, 20, 2], [1, 22, 2], [8000, 24, 4], [16000, 28, 4], [2, 32, 2], [16, 34, 2], [1600, 40, 4]].forEach(([v, at, size]) => wav.writeUIntLE(v, at, size)); wav.write("data", 36);
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const rule = /^\/\n\s+Content-Security-Policy: (.*)$/m.exec(readFileSync(new URL("../_headers", import.meta.url), "utf8"))[1], editor = readFileSync(new URL("../index.html", import.meta.url));
const files = new Proxy({}, { get: (_, at) => at === "/" ? { body: editor, headers: { "Content-Type": "text/html", "Content-Security-Policy": rule } } : !mediaAvailable || !String(at).startsWith("https://media.example.test/") ? undefined
  : at.endsWith(".png") ? Promise.resolve(slow).then(() => ({ body: png })) : { body: wav, headers: { "Content-Type": "audio/wav" } } });
try { await withPage(stub, visits, files); } catch (e) { ok(false, e.stack); }
console.log(failed ? `✗ check-kept-results: ${failed} failed` : `✓ check-kept-results: ${passed} checks`);
process.exit(failed ? 1 : 0);

async function visits({ run, until, open, send, origin, web }) {
  const visit = async (before = "0") => { await run(before).catch(() => {}); await open("/", "typeof catalogs !== 'undefined' && ['chat','audio'].every((k) => catalogs[k]?.length) && graph.nodes.length > 0 && (typeof keptLoading === 'undefined' || keptLoading === null)"); if (!slow) await until("!keptChecks?.size"); await run("settled()"); return run("cards()"); };
  const again = () => run("runNow()"), kinds = (sent) => sent.map((s) => s.kind).join(), load = (graph) => run(`applyGraphData(${JSON.stringify(graph)}), save(), new Promise((r) => setTimeout(r, 400))`);
  const change = (id, field, value) => run(`byId(${JSON.stringify(id)}).fields[${JSON.stringify(field)}] = ${JSON.stringify(value)}, save(), new Promise((r) => setTimeout(r, 400))`);
  const previous = () => run("graph.nodes.filter(n=>n.el.querySelector('.result .previous-result')).map(n=>n.id).join()");
  const count = (seen, n, what) => ok(n === 0 ? seen.chip.includes("Up to date") : seen.chip.endsWith(n === 1 ? " 1 paid step" : ` ${n} paid steps`), `${what}: ${n} to pay for, shown before the run (${seen.chip})`);

  await send("Storage.overrideQuotaForOrigin", { origin, quotaSize: 26e6 });   // 26 MB for this site, set first because Chrome looks it up only now and then
  await visit("localStorage.clear()");
  await load(GRAPH);
  count(await run("cards()"), 4, "a new workflow");
  const firstRun = await run("runNow()");
  ok(kinds(firstRun) === "chat,voice,heard,chat" && /^https:/.test(firstRun[2].link), `the first run buys every step (${JSON.stringify(firstRun)})`);
  count(await run("cards()"), 0, "a finished workflow");
  await run(`window.old = graph.nodes.map(n=>n.out), window.player = byId("voice").el.querySelector("audio"), 0`);
  for (const action of ["heard", "last", "run", "runest"]) {
    ok(kinds(await run(`runNow("${action}")`)) === "", action + " sends no request when every result is current");
    ok(await run('graph.nodes.every((n,i)=>old[i]===n.out) && player && player===byId("voice").el.querySelector("audio")'),
      action + " keeps the same outputs and audio player");
  }
  ok(await run("selected===byId('last')"), "the last node can be inspected without a run");
  const speed = await run("byId('voice').fields.speed");
  await change("voice", "speed", 1.2);
  ok(kinds(await run("failSpeech = true, runNow('voice')")) === "failure", "the edited voice fails without running its consumers");
  await change("voice", "speed", speed);
  ok(await run("!runPlan().buy.length") && kinds(await again()) === "", "undoing a failed edit brings back the original request without a charge");
  ok(await run("graph.nodes.slice(1).every((n,i)=>old[i+1]===n.out)"), "all the original results survive a failed edit");
  const fresh = await run("runNow('ctrl')");
  ok(kinds(fresh) === kinds(firstRun) && fresh[2].link !== firstRun[2].link, "Ctrl+Enter reruns every step and forwards new audio");
  ok(kinds(await again()) === "", "a fresh run does not change the next Run");
  ok(kinds(await run("failSpeech = true, runNow('cmd')")) === "chat,failure", "Cmd+Enter reruns too, and never passes old audio after failure");
  count(await run("cards()"), 3, "an interrupted run keeps the completed input");
  ok(kinds(await again()) === "voice,heard,chat", "retry skips the completed chat and retries the failed speech");
  count(await run("cards()"), 0, "a successful retry");
  const first = await run("runNow('rerun')");
  ok(kinds(first) === kinds(firstRun) && first[2].link !== firstRun[2].link, "Rerun all offers the same fresh run without a keyboard");
  const before = await run("cards()"); count(before, 0, "a finished workflow");

  // The next visit, on the bundled library: the same results, nothing sent for them, and the same rule for the next run.
  let seen = await visit(`localStorage.removeItem("njs_engine")`);
  ok(seen.done === PAID.join() && seen.text === before.text.replace("a fox", "") && !seen.sent, `every result is back (${JSON.stringify(seen)}, was ${before.text})`);
  count(seen, 0, "after a reload Run still reuses results");
  ok(await run("/^blob:/.test(byId('voice').out.audio) && fetch(byId('voice').out.audio).then((r) => r.blob()).then((b) => b.size === 1644 && b.type === 'audio/wav')"), "a file that was only a link was kept itself");
  ok(!/words \d|heard \d|blob:|media\.example/.test(await run("JSON.stringify([shareableGraph(), serializeGraph(), localStorage.noodle_graph])")), "the workflow doesn't contain the results");
  await run("loadNjsEngine().then(() => 0)");
  ok(kinds(await again()) === "", "a reload does not cause a new purchase");
  ok(kinds(await run("runNow('last')")) === "", "nor does inspecting the last result after a reload");
  await run("useOut = byId('heard').out, runGroup(['last'])"); await run("settled()");
  ok(await run("byId('heard').out === useOut && sends.splice(0).length === 0"), "running one step alone uses the kept results too");

  // A changed setting: that step and what follows it are blank. The link still works, so the request is the one it was.
  await change("heard", "language", "fr");
  ok(await previous() === "heard,last" && !await run("sends.length"), "editing a paid step marks it and its dependents without sending a request");
  seen = await visit();
  ok(seen.done === "story,voice", `a changed step doesn't show its old result, nor do the steps after it (${seen.done})`); count(await run("cards()"), 2, "a changed step");
  let sent = await again();
  ok(kinds(sent) === "heard,chat" && sent[0].link === first[2].link, `only those are bought, and the file goes out by its link (${JSON.stringify(sent)})`);
  // The link has expired: the file itself goes out.
  await change("heard", "language", "de");
  await visit(`localStorage.setItem("link", "gone")`);
  sent = await again();
  ok(kinds(sent) === "heard,chat" && sent[0].form && !sent[0].link, `an expired link is replaced by the kept file (${JSON.stringify(sent)})`);

  // Another account, then the first one again.
  seen = await visit(`localStorage.setItem("ngpt_key", "another-key")`);
  ok(seen.done === "", `another account doesn't see them (${seen.done})`); count(seen, 4, "another account");
  await run(`setKey("offline-key"), 0`); await until("keptLoading === null"); await run("settled()");
  ok((await run("cards()")).done === PAID.join(), "the first account does");

  // Edited while it runs: the result belongs to the old text. It comes back with that text.
  await run("window.hold = 'completions', runGroup(['story'], undefined, true), 0"); await until("!!window.resume");
  await change("say", "text", "a cat"); await run("resume(), settled()");
  ok(await previous() === PAID.join(), "a late result for the old text stays marked as previous, together with its dependents");
  ok((await visit()).done === "", "a text that was edited during the run doesn't get the old text's result");
  await change("say", "text", "a fox");
  seen = await visit();
  ok(seen.done === PAID.join(), "the text it was made from does"); count(await run("cards()"), 3, "a step that was run again alone, so the ones after it are out of date");
  ok(await previous() === "voice,heard,last", "restored outputs distinguish a changed upstream result from the same settings");
  ok(kinds(await again()) === "voice,heard,chat", "and that is what the run buys");
  ok(await previous() === "", "a successful rerun clears the warnings");

  // A file this page may not read: its link is kept, and the result comes back while the browser still loads it from there.
  const all = PAID.map((id) => "w1|" + id).sort().join(), buy = async () => { await change("story", "system", "take " + Math.random()); return again(); }, seconds = (s) => Math.round(Date.now() / 1000) + s;
  await visit(`localStorage.setItem("link", "closed")`); mediaAvailable = true;
  sent = await buy();
  ok(kinds(sent) === "chat,voice,heard,chat" && await run("stored()") === all, `a result this page may not read is kept as its link (${await run("stored()")})`);
  seen = await visit(); count(await run("cards()"), 0, "a result that is a link");
  ok(seen.done === PAID.join() && await run("byId('voice').out.audio") === sent[2].link, `it is back (${seen.done})`);
  ok(kinds(await again()) === "", "and a run doesn't buy it again");
  await change("heard", "language", "es"); await visit(); const next = await again();
  ok(kinds(next) === "heard,chat" && next[0].link === sent[2].link, `the next step gets the link (${JSON.stringify(next)})`);
  // Offline, a failed load hides the audio but leaves its link for the next visit.
  mediaAvailable = false; seen = await visit(`localStorage.setItem("offline", "1")`);
  ok(seen.done === "story,heard,last" && !seen.sent && await run("stored()") === all, `offline keeps the unverified link (${seen.done})`);
  mediaAvailable = true; seen = await visit(`localStorage.removeItem("offline")`);
  ok(seen.done === PAID.join() && !seen.sent && await run("byId('voice').out.audio") === sent[2].link, `reconnecting restores the same audio (${seen.done})`);
  // Online, the same load failure confirms the file is gone. Only its record should be deleted.
  mediaAvailable = false; web.length = 0; seen = await visit();
  const remaining = await run("stored()");
  ok(web.includes(sent[2].link) && seen.done === "story,heard,last" && !seen.sent && remaining === "w1|heard,w1|last,w1|story",
    `once the browser can't load it, it is gone (${seen.done}, stored ${remaining})`); count(await run("cards()"), 3, "a link that is gone");
  // A link says itself when it ends. Then nobody asks for it.
  mediaAvailable = true;
  const stamp = (at) => new Date(at * 1000).toISOString().replace(/[-:]|\.\d+/g, "");
  const noon = Date.UTC(2026, 0, 2, 12), ends = await run(`[["?Expires=${noon / 1000}"], ["?X-Amz-Date=20260102T110000Z&X-Amz-Expires=3600"], ["?X-Goog-Expires=3600&X-Goog-Date=20260102T110000Z"], ["?sig=a%2Bb&se=2026-01-02T12%3A00%3A00Z"], ["?se=no&Expires=soon"], [""]].map(([q]) => linkEnds("https://media.example.test/1" + q)).join()`);
  ok(ends === [noon, noon, noon, noon, "", ""].join(), `the end of a link is read from it (${ends})`);
  for (const [sign, back] of [[`?X-Amz-Date=${stamp(seconds(-7200))}&X-Amz-Expires=86400`, true], [`?X-Amz-Date=${stamp(seconds(-7200))}&X-Amz-Expires=3600`, false]]) {
    await run(`localStorage.setItem("sign", ${JSON.stringify(sign)}), 0`); await buy(); web.length = 0;
    seen = await visit(); const asked = web.some((u) => u.startsWith("https://media.example.test/"));
    ok(seen.done === (back ? PAID.join() : "story,heard,last") && asked === back, `${sign}: ${back ? "back" : "not shown, and not asked for"} (${seen.done}, asked: ${asked})`);
  }
  // A picture that is a link, on a server that is slow after the reload. The other results are there at once, and a run of a
  // step that doesn't need the picture neither waits for it nor buys anything again.
  await run(`localStorage.removeItem("sign"), 0`);
  await load({ v: 1, nodes: [node("say", "text", { text: "a fox" }), node("story", "llm", { model: "t/chat", prompt: "" }), node("pic", "image", { model: "t/pic", prompt: "" }), node("sees", "vision", { model: "t/chat", q: "what?" }), node("last", "llm", { model: "t/chat", prompt: "" })],
    links: [wire("say", "text", "story", "prompt"), wire("story", "text", "pic", "prompt"), wire("pic", "image", "sees", "image"), wire("story", "text", "last", "prompt")] });
  ok(kinds(await again()).split(",").sort().join() === "chat,chat,chat,picture", "a picture on another server: every step runs");
  ok(await until("byId('pic').el.querySelector('.result img').naturalWidth === 1", 5000).then(() => true, () => false), "the card may show a picture from any https server");
  const pic = await run("byId('pic').out.image"); let release; slow = new Promise((r) => release = r);
  await run("0"); await open("/", "typeof catalogs !== 'undefined' && ['chat','audio','image'].every((k) => catalogs[k]?.length) && graph.nodes.length > 0");
  const from = Date.now(); await run("runGroup(['last']), 0"); await until("!runningNodes.size"); sent = await run("sends.splice(0)");
  ok(kinds(sent) === "" && Date.now() - from < 4000, `right after a reload a step that doesn't need the picture runs at once and alone (${JSON.stringify(sent)}, ${Date.now() - from} ms)`);
  seen = await run("cards()"); ok(/story,sees,last$/.test(seen.done), `the results that need no server are there (${seen.done})`); count(await run("cards()"), 2, "a link that isn't checked yet");
  await run("runGroup(['sees']), 0"); await new Promise((r) => setTimeout(r, 300)); ok(await run("sends.length") === 0, "one that needs it waits for the check");
  release(); await until("!runningNodes.size"); await run("settled()"); sent = await run("sends.splice(0)"); seen = await run("cards()");
  ok(kinds(sent) === "" && await run("byId('pic').out.image") === pic && /story,pic,sees,last$/.test(seen.done), `then the picture is back and no step is bought (${JSON.stringify(sent)}, ${seen.done})`); count(await run("cards()"), 0, "a picture that is a link");
  slow = null; seen = await visit(); ok(seen.done === "story,pic,sees,last", `and after another reload (${seen.done})`);
  await load(GRAPH); await run(`["w1|pic", "w1|sees"].forEach(forgetResult)`);
  mediaAvailable = false; await run(`localStorage.removeItem("link")`); await change("heard", "language", "de"); await buy();

  // Workspaces: a second one with the same step names has its own. Closing it deletes them, Undo brings them back.
  await run(`openWorkspaceWithGraph(${JSON.stringify(GRAPH)}, "Second"), new Promise((r) => setTimeout(r, 400))`);
  ok((await run("cards()")).done === "", "a copy of a workflow starts blank");
  ok(kinds(await again()) === "chat,voice,heard,chat", "and pays for its own results");
  const both = await run("stored()"); ok(both.split(",").length === 8, `both workspaces keep theirs (${both})`);
  const second = (await run("cards()")).text;
  seen = await visit(); ok(seen.text === second.replace("a fox", ""), "the open workspace has its own after a reload");
  await run("switchWorkspace('w1'), new Promise((r) => setTimeout(r, 300))"); await until("keptLoading === null");
  seen = await run("cards()"); ok(seen.done === PAID.join() && seen.text !== second, "the other gets its own when it opens");
  await run("closeWorkspace('w2'), settled()"); ok(!/w2/.test(await run("stored()")), "closing a workspace deletes its results");
  await run("restoreClosedWorkspace(), settled()"); ok(await run("stored()") === both, "Undo brings them back");

  // A second browser tab is on the other workspace, which makes that one the active one in the list they share.
  const stamps = (ws) => run(`inResults("readonly", (s) => s.getAll()).then((all) => all.filter((r) => r.ws === ${JSON.stringify(ws)}).map((r) => r.k + r.at).sort().join())`);
  const theirs = await stamps("w2");
  await run(`document.body.insertAdjacentHTML("beforeend", '<iframe id="tab2" src="/index.html" style="width:900px;height:700px"></iframe>'), 0`);
  const tab2 = (code) => `document.getElementById("tab2").contentWindow.eval(${JSON.stringify(code)})`;
  await until(tab2("typeof appWorkspaceReady !== 'undefined' && appWorkspaceReady && wsCanvasOwner.id === 'w1' && graph.nodes.length > 0 && keptLoading === null"));
  await run(tab2("switchWorkspace('w2'), 0")); await until(tab2("wsCanvasOwner.id === 'w2' && keptLoading === null"));
  ok(await run("readWorkspaces().active === 'w2' && byId('last').out.text !== undefined && wsCanvasOwner.id === 'w1'"), "two tabs: this one still holds the first workspace");
  await change("heard", "language", "it");
  ok(kinds(await again()) === "heard,chat", "two tabs: a run here buys what changed here");
  ok(await stamps("w2") === theirs, "two tabs: and leaves the other workspace's results alone");
  const here = await run("wsCanvasOwner.id"), text = (await run("cards()")).text;
  await run("document.getElementById('tab2').remove(), 0"); await visit();
  ok((await run("cards()")).text === second.replace("a fox", ""), "two tabs: the other workspace has its results after a reload");
  await run(`switchWorkspace(${JSON.stringify(here)}), new Promise((r) => setTimeout(r, 300))`); await until("keptLoading === null"); seen = await run("cards()");
  ok(seen.done === PAID.join() && seen.text === text.replace("a fox", ""), `two tabs: and this one has its own (${JSON.stringify(seen)}, was ${text})`);

  // Text that is a link stays text. A file from your own server comes back as the file, since NanoGPT can't open its link.
  // A link into your network from somebody else's server is never opened.
  const LINKS = { v: 1, nodes: [node("say", "text", { text: "https://media.example.test/7" }), node("d", "decide", { model: "t/decide", mode: "yesno", branch: true, question: "yes?" }), node("mine", "endpoint", { mode: "image", url: "http://127.0.0.1:8787/picture", prompt: "p" }),
    node("theirs", "endpoint", { mode: "image", url: "https://public.example.test/picture", prompt: "p" }), node("sees", "vision", { model: "t/chat", q: "what?" })], links: [wire("say", "text", "d", "text"), wire("mine", "image", "sees", "image")] };
  await run("reads.length = 0, 0"); await load(LINKS); await again();
  ok(await run("reads.join()") === "/mine.png", `only the user's own server is read (${await run("reads.join()")})`);
  await visit(); seen = await run("[byId('d').out.yes, byId('mine').out.image, byId('theirs').out?.image].map((x) => String(x).slice(0, 28)).join()");
  ok(seen.startsWith("https://media.example.test/7,") && /,(blob|data):[^,]*/.test(seen) && seen.endsWith(",undefined"), `a link as text, a file from your server and nothing from theirs (${seen})`);
  await run("byId('sees').fields.q = 'and now?', 0"); sent = await again();
  ok(sent.some((s) => /data:image\/png/.test(s.text || "")) && !/127\.0\.0\.1/.test(JSON.stringify(sent)), `the next step gets the file (${JSON.stringify(sent).slice(0, 300)})`);
  await load(GRAPH); await again();

  // A picture too large for localStorage: the page shows an older copy until the database has the saved workspace. Results on
  // its cards are no new work.
  const add = (size) => run(`picture(${size}).then((image) => { addNode("upload", 900, 0, { image }); save(); return new Promise((r) => setTimeout(r, 400)); }).then(settleWorkspaceStorage).then(() => 0)`).then(() => until("wsSavedRevision === wsRevision || workspacePersistence().persistenceError", 20000));
  const tabs = () => run("readWorkspaces().tabs.map((t) => t.id + t.name).join()"), has = "graph.nodes.some((n) => n.type === 'upload') && keptLoading === null";
  await add(5e6); await visit(); await until(has); const one = await tabs(); seen = await run("cards()");
  await visit(`localStorage.setItem("slowdb", 1)`); ok(await run("graph.nodes.every((n) => n.type !== 'upload')"), "an older copy is shown first");
  await run("releaseWorkspace(), 0");
  await until(has, 15000); const late = await run("cards()");
  ok(await tabs() === one && late.done === seen.done && seen.done === PAID.join(), `then the saved one takes its place, with its results (${await tabs()}, ${late.done}, was ${seen.done})`);
  await run(`localStorage.removeItem("slowdb"), 0`); await load(GRAPH);

  // Fields from Split text and a wire into a setting: what they bring counts as what a result was made from.
  const cut = (speed) => ({ v: 1, nodes: [node("doc", "dupload", { document: "data:text/plain;name=film.txt;base64," + btoa(JSON.stringify({ line: "a fox", link: "https://media.example.test/9" })) }), node("cut", "split", { names: "line\nlink" }), node("speed", "text", { text: speed }), node("voice", "tts", { model: "t/voice", prompt: "" }), node("heard", "transcribe", { model: "t/ears" })],
    links: [wire("doc", "text", "cut", "text"), wire("cut", "line", "voice", "prompt"), wire("speed", "text", "voice", "speed"), wire("voice", "audio", "heard", "audio")] });
  await load(cut("1.5")); ok(kinds(await again()) === "voice,heard", "a document, Split text and a wired speed: every paid step runs"); await run("settled()");
  seen = await visit(); ok(seen.done === "cut,voice,heard", `their results are back (${seen.done})`);
  ok(await run("byId('cut').out.link") === "https://media.example.test/9", "a web address taken from the text is still a text");
  ok(!/doc/.test(await run("stored()")), "the document is not stored a second time");
  ok(kinds(await again()) === "", "all results, including the last one, are reused");
  await change("speed", "text", "1.25"); seen = await visit(); ok(seen.done === "cut", `another value on the wire: the voice is not shown (${seen.done})`);
  ok(kinds(await again()) === "voice,heard", "and is bought again");

  // Steps that "run only if": which of them ran decides what the step after both was made from. One that waits for a single
  // step stays good, since its input is the same or it doesn't run at all.
  await load({ v: 1, nodes: [node("say", "text", { text: "8" }), node("is", "compare", { op: "at least", value: "7" }), ...["a", "b", "both", "end", "next"].map((id) => node(id, "llm", { model: "t/chat", prompt: /^[ab]$/.test(id) ? "write " + id : "" }))],
    links: [wire("say", "text", "is", "text"), wire("is", "yes", "a", "runIf"), wire("is", "no", "b", "runIf"), wire("a", "text", "both", "prompt"), wire("b", "text", "both", "prompt"), wire("both", "text", "end", "prompt"), wire("a", "text", "next", "prompt")] });
  const stands = () => run("graph.nodes.filter((n) => n.type === 'llm' && resultStands(n)).map((n) => n.id).join()");
  ok(kinds(await again()) === "chat,chat,chat,chat", "yes: a, the step after both, the last one, and the one after a");
  await change("say", "text", "3"); ok(kinds(await again()) === "chat,chat,chat", "no: b takes its place"); await change("say", "text", "8");
  ok(await stands() === "a,b,next", `back to yes: what came after both was made from the other side (${await stands()})`); ok(await run("runPlan().buy.map((n) => n.id).join()") === "both,end", "and the price excludes the unchanged sibling");
  seen = await visit(); ok(seen.done === "a,b,next", `so it is not shown after a reload (${seen.done})`);
  await run("runGroup(['end'])"); sent = await run("sends.splice(0)"); ok(kinds(sent) === "chat,chat" && /words/.test(sent[0].text), `and the run buys it again (${JSON.stringify(sent)})`);
  await change("say", "text", "9"); await run("runGroup(['end'])"); sent = await run("sends.splice(0)");
  ok(kinds(sent) === "" && /both/.test(await stands()), `another number with the same answer keeps both matching requests (${kinds(sent)}, ${await stands()})`);
  await run("settled()"); seen = await visit(); ok(/a,b,both,end,next$/.test(seen.done) && /both/.test(await stands()), `also after a reload (${seen.done}, ${await stands()})`);
  await run(`["is", "a", "b", "both", "end", "next"].forEach((id) => forgetResult("w1|" + id))`); await load(GRAPH); await again();

  // The oldest make room.
  await run("trimResults(1700), settled()");
  const left = (await run("stored()")).split(","); ok(left.length > 0 && left.length < 8, `the oldest results make room (${left})`);

  // A nearly full disk: kept results, also those on the cards, make room for a picture the user adds.
  await visit(`localStorage.setItem("pad", 6e6)`);
  await load({ v: 1, nodes: ["one", "two", "three"].map((id) => node(id, "tts", { model: "t/voice", prompt: id })), links: [] }); await again();
  // The three large audio writes can outlast the 120 ms quiet period.
  await until("stored().then(keys => graph.nodes.every(n => keys.split(',').includes(resultKey(n))))", 15000);
  await visit(); await run("Promise.all(graph.nodes.map((n) => fetch(n.out.audio).then((r) => r.blob())))");
  await add(9e6);
  const saved = await run("workspacePersistence()"), fewer = await run("stored()");
  ok(saved.mode === "browser" && !saved.persistenceError, `the picture is saved (${JSON.stringify(saved)})`);
  ok(fewer.length > 0 && !["one", "two", "three"].every((id) => fewer.includes(id)), `and only as many results went as had to (${fewer})`);
  ok(await run("Promise.all(['one', 'two', 'three'].map((id) => fetch(byId(id).out.audio).then((r) => r.blob()))).then((all) => all.every((b) => b.size > 6e6))"), "the cards still have theirs in this visit");
  await visit(); await until(has).catch(() => {}); ok(await run("graph.nodes.some((n) => n.fields.image?.length > 12e6)"), "the picture is there after a reload");
  await run(`localStorage.setItem("pad", 0), 0`);

  // ▶ Run before the model lists are there: this text is cut to what the model takes (it makes up a voice, so parts are no way out), and only its list says so.
  await load({ v: 1, nodes: [node("say", "text", { text: "a text of more than twenty characters" }), node("voice", "tts", { model: "t/voice-design", prompt: "" }), node("heard", "transcribe", { model: "t/ears" })], links: [wire("say", "text", "voice", "prompt"), wire("voice", "audio", "heard", "audio")] });
  ok(kinds(await again()) === "voice,heard", "a long text is read"); await run("settled()");
  const early = async (then) => {
    await run(`Object.keys(localStorage).filter((k) => /^nn_catalog/.test(k)).forEach((k) => localStorage.removeItem(k)), localStorage.setItem("slowlists", "yes"), 0`);
    await open("/", "graph.nodes.length === 3 && !!readWorkspaces() && keptLoading === null && !!byId('voice').out?.audio");
    ok(await run("!catalogs.audio?.length"), "Run starts before the audio list arrives");
    return run(`setTimeout(releaseLists, 600), (${then})`);
  };
  sent = await early("byId('heard').fields.language = 'fr', runNow()"); ok(kinds(sent) === "heard", `Run waits for the model list and uses the kept result (${JSON.stringify(sent)})`);
  sent = await early("CARRIED.set(byId('voice').out, 'another request'), byId('heard').fields.language = 'de', runAll(), new Promise((r) => setTimeout(r, 300)).then(abortAllRuns).then(() => new Promise((r) => setTimeout(r, 2000))).then(() => ({ sent: sends.length, running: runningNodes.size }))");
  ok(sent.sent === 0 && sent.running === 0, `Stop during that wait sends nothing (${JSON.stringify(sent)})`);
  await run(`localStorage.removeItem("slowlists"), 0`); await visit();

  // Two branches end in a free local step. Merely rerunning Join would send nothing.
  const fork = { v: 1, nodes: [node("left", "llm", { model: "t/chat", prompt: "one" }), node("right", "llm", { model: "t/chat", prompt: "two" }), node("end", "join", { sep: " " })],
    links: [wire("left", "text", "end", "a"), wire("right", "text", "end", "b")] };
  await load(fork);
  ok(kinds(await run("runNow()")) === "chat,chat", "both inputs run before Join");
  const joined = await run("byId('end').out.text");
  count(await run("cards()"), 0, "a second Run with a free last step");
  await run("window.oldJoin = byId('end').out, 0");
  ok(kinds(await again()) === "" && await run("byId('end').out === oldJoin"), "Run keeps both inputs and the free last step");
  ok(kinds(await run("runNow('end')")) === "" && await run("byId('end').out === oldJoin"), "Play on Join keeps all three");
  await run(`applyGraphData(${JSON.stringify(fork)}, {carryResults:true}), settled()`);
  ok(kinds(await again()) === "", "a same-workflow rebuild keeps finished results");
  await change("left", "prompt", "changed");
  count(await run("cards()"), 1, "editing one of two branches");
  ok(kinds(await run("runNow('right')")) === "", "inspecting an unchanged sibling does not run the edited branch");
  ok(kinds(await run("runNow('left')")) === "chat" && await run("byId('end').out === oldJoin"), "running to the edited step stops before Join");
  ok(kinds(await again()) === "" && await run("byId('end').out.text") !== joined, "only the local join remains for Run");
  ok(kinds(await run("runNow('ctrl')")) === "chat,chat", "Ctrl+Enter refreshes both inputs of a free final step");

  // Two outputs sharing an input. The fast one can be inspected while
  // Speech is still in flight, and the shortcut cannot start a second job.
  const siblings = { v: 1, nodes: [...GRAPH.nodes.slice(0, 3), GRAPH.nodes.at(-1)],
    links: [...GRAPH.links.slice(0, 2), wire("story", "text", "last", "prompt")] };
  await load(siblings);
  await run(`window.hold = "speech", $("run").click(), 0`);
  await until(`!!window.resume && byId("last").el.dataset.status === "done"`);
  ok(await run(`["story", "last"].every(id=> byId(id).el.querySelector("[data-act=run]").textContent==="✓") &&
    byId("voice").el.querySelector("[data-act=run]").textContent==="■" && $("rerun").hidden`), "only the unfinished output still shows Stop");
  await run(`window.quick = byId("last").out, byId("last").el.querySelector("[data-act=run]").click(),
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true })), 0`);
  ok(await run(`selected===byId("last") && runningNodes.has("voice") && !seedCtl.get("voice").signal.aborted`), "inspect the finished output while its sibling runs");
  await run("resume(), settled()");
  ok(kinds(await run("sends.splice(0)")) === "chat,chat,voice" && await run("byId('last').out === quick"), "no extra calls, cancellation or replacement while debugging");
  await run(`byId("story").x += 150, save(), 0`);
  ok(kinds(await again()) === "", "moving a card leaves the results in place");
  await change("voice", "speed", "1.5");
  ok(kinds(await run("runNow('voice')")) === "voice", "a single edited sibling uses the chat already on the canvas");

  // A gate that said no is still a paid answer. Reusing it must keep the
  // consumer blocked, even across reloads and after a change below it.
  const gate = { v: 1, nodes: [node("question", "text", { text: "a fox" }),
    node("gate", "decide", { mode: "yesno", gate: true, model: "t/decide", question: "Cat?" }), GRAPH.nodes.at(-1)],
    links: [wire("question", "text", "gate", "text"), wire("gate", "text", "last", "prompt")] };
  await load(gate);
  ok(kinds(await run("window.answer = 0.1, runNow()")) === "decision", "a closed gate is paid for once");
  ok(await run('!!byId("gate").el.querySelector(".dgate") && byId("last").el.dataset.status==="skip"'), "the decision is visible and nothing downstream ran");
  count(await run("cards()"), 0, "a deliberate stop");
  ok(kinds(await again()) === "" && kinds(await run("runNow('gate')")) === "", "Run and inspecting the gate keep its answer");
  await visit();
  ok(kinds(await run("runNow('last')")) === "" && await run('byId("last").el.dataset.status==="skip"'), "the restored gate still blocks its consumer for free");
  ok(kinds(await run("runNow('ctrl')")) === "decision,chat", "a fresh decision can open the gate");
  ok(kinds(await again()) === "", "the new answer and its consumer are current");

  // A switch changes whether a result is used, not the request that made it.
  await load({ v: 1, nodes: [node("switch", "text", { text: "yes", optional: true }), fork.nodes[0]],
    links: [wire("switch", "text", "left", "runIf")] });
  ok(kinds(await again()) === "chat", "the open switch lets its step run");
  await change("switch", "text", "");
  ok(kinds(await again()) === "" && await run('byId("left").el.dataset.status==="skip"'), "closing a switch marks its step skipped");
  await change("switch", "text", "yes");
  ok(kinds(await again()) === "" && await run('byId("left").el.dataset.status==="done"'), "reopening the switch reuses its result");

  // Disconnected flows are independent until an explicit full rerun.
  await load({ v: 1, nodes: fork.nodes.slice(0, 2), links: [] });
  ok(kinds(await run("runNow('left')")) === "chat", "Play only starts its own flow");
  ok(kinds(await run("runNow('left')")) === "", "Play on the completed flow ignores the unfinished one");
  ok(kinds(await again()) === "chat", "Run finishes just the other flow");
  ok(kinds(await run("runNow('cmd')")) === "chat,chat", "Cmd+Enter reruns every disconnected flow");

  // A fixed seed controls the value sent to the model. Rerun all still runs the whole workflow.
  const fixed = [node("seed", "text", { text: "42" }), node("pic", "image", { model: "t/pic", prompt: "a cat" }), node("sees", "vision", { model: "t/chat", q: "what?" })];
  const wires = [wire("seed", "text", "pic", "seed"), wire("pic", "image", "sees", "image")];
  await load({ v: 1, nodes: fixed, links: wires });
  ok(kinds(await run("runNow()")) === "picture,chat", "an image with a wired seed runs the first time");
  count(await run("cards()"), 0, "a fixed seed from a text wire");
  ok(kinds(await again()) === "", "the fixed image and its consumer are free to reuse");
  const seeded = await run("runNow('ctrl')");
  ok(kinds(seeded) === "picture,chat" && Number(seeded[0].seed) === 42, "an explicit full run includes the image and preserves its wired seed");
  await load({ v: 1, nodes: [...fixed, node("words", "llm", { model: "t/chat", prompt: "a pet" })], links: [...wires, wire("words", "text", "pic", "prompt")] });
  await run("runNow()");
  await change("words", "prompt", "a different pet");
  count(await run("cards()"), 3, "the same fixed seed with a fresh prompt");
  ok(kinds(await run("runNow()")) === "chat,picture,chat", "a new prompt reruns the seeded image");

  // A browser that stores nothing: everything runs, nothing is kept.
  await run("IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }, 0"); await load({ ...GRAPH, nodes: GRAPH.nodes.map((n) => n.id === "say" ? node("say", "text", { text: "an owl" }) : n) });
  ok(kinds(await again()) === "chat,voice,heard,chat" && (await run("cards()")).done === "say," + PAID.join(), "a full disk doesn't stop a run");
  ok(kinds(await again()) === "", "within the visit results are used as before");
}
