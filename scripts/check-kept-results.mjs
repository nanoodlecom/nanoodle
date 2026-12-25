#!/usr/bin/env node
/**
 * Finished results survive a reload in the real editor, and a run uses them instead of paying again.
 * One browser profile goes through several visits: each visit loads the page anew. What a visit sends is what it would
 * pay for, so the check counts requests. Results must stay away when a setting changed, for another account, when their
 * file couldn't be read, and after their workspace was closed. No key, no paid call: every reply is written here.
 * Skipped when no browser is found.
 */
import { chrome, withPage } from "./lib/chrome-page.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ kept-results: " + m); } };

// Text > Chat > Speech (gives a link) > Transcribe > Chat. "last" is the only step that ▶ Run always repeats.
const node = (id, type, fields) => ({ id, type, x: 0, y: 0, fields }), wire = (a, p, b, q) => ({ id: a + b, from: { node: a, port: p }, to: { node: b, port: q } });
const GRAPH = { v: 1, nodes: [node("say", "text", { text: "a fox" }), node("story", "llm", { model: "t/chat", prompt: "" }), node("voice", "tts", { model: "t/voice", prompt: "" }), node("heard", "transcribe", { model: "t/ears" }), node("last", "llm", { model: "t/chat", prompt: "" })],
  links: [wire("say", "text", "story", "prompt"), wire("story", "text", "voice", "prompt"), wire("voice", "audio", "heard", "audio"), wire("heard", "text", "last", "prompt")] };
const PAID = ["story", "voice", "heard", "last"];

function stub() {
  const set = (k, v) => localStorage.getItem(k) ?? localStorage.setItem(k, v);
  set("noodle_hint_dismissed", "1"); set("noodle_lang", "en"); set("ngpt_key", "offline-key"); set("njs_engine", "0");
  const model = (id, category, caps, modality) => ({ id, name: id, object: "model", category, capabilities: caps, architecture: { modality, input_modalities: modality.split("->")[0].split("+"), output_modalities: [modality.split("->")[1]] }, pricing: { prompt: 1, completion: 1, per_thousand_chars: 0.01, per_minute: 0.06, currency: "USD" }, supported_parameters: {} });
  const lists = { "/api/v1/models": [model("t/chat", "", { vision: true }, "text+image->text")], "/api/v1/decision-models": [{ id: "t/decide", name: "decide", architecture: { input_modalities: ["text", "image"], output_modalities: ["decisions"] }, pricing: { prompt: 0.1, completion: 0 }, decision_input: { available: true, image_input: true } }], "/api/v1/audio-models": [model("t/voice", "audio_tts", { text_to_speech: true }, "text->audio"), model("t/ears", "audio_stt", { speech_to_text: true }, "audio->text")] };
  const real = window.fetch, json = (o) => new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json" } });
  const clip = (seed) => { const b = new Uint8Array(1644), v = new DataView(b.buffer), str = (o, t) => [...t].forEach((c, i) => b[o + i] = c.charCodeAt(0)); str(0, "RIFF"); v.setUint32(4, 1636, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, 1600, true); b[50] = seed; return b; };
  window.sends = []; window.reads = [];
  window.fetch = async (input, opt = {}) => {
    const u = new URL(String(input.url || input), location.href);
    if (u.origin === location.origin || /^(blob|data):/.test(u.protocol)) return real(input, opt);
    if (u.hostname === "media.example.test") {   // "link" says how the provider's files behave: gone, or closed to this page
      const how = localStorage.getItem("link"); if (how === "closed") throw new TypeError("Failed to fetch");
      return how === "gone" ? new Response("<h1>gone</h1>", { status: 404 }) : new Response(clip(+u.pathname.slice(1)), { headers: { "Content-Type": "audio/wav" } });
    }
    if (u.port === "8787") { if (opt.body) return json({ data: [{ url: "http://127.0.0.1:8787/mine.png" }] }); reads.push(u.pathname); return new Response(Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)), { headers: { "Content-Type": "image/png" } }); }
    if (u.hostname === "public.example.test") return json({ data: [{ url: "http://127.0.0.1:8787/camera.png" }] });
    if (u.pathname.endsWith("/decisions")) return json({ answers: { answer: { type: "noul", noul: 0.9 } }, usage: { cost: 0 } });
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Failed to fetch");
    if ((opt.method || "GET") === "GET") return json({ data: lists[u.pathname] || [] });
    if (!/transcri|chat\/completions|audio\/speech/.test(u.pathname)) return json({});
    const form = opt.body instanceof FormData, body = form ? Object.fromEntries(opt.body) : JSON.parse(opt.body), n = +localStorage.getItem("made") + 1;   // each reply is new, also across visits
    localStorage.setItem("made", n);
    if (window.slow) await new Promise((r) => setTimeout(r, window.slow));
    sends.push(/chat/.test(u.pathname) ? { kind: "chat", text: JSON.stringify(body.messages) } : /speech/.test(u.pathname) ? { kind: "voice" } : { kind: "heard", form, link: body.file_url });
    return /chat/.test(u.pathname) ? json({ choices: [{ message: { content: "words " + n } }] }) : /speech/.test(u.pathname) ? json({ url: `https://media.example.test/${n}`, cost: 0 }) : json({ text: "heard " + n, language: "en", duration: 1 });
  };
  window.stored = async () => inResults("readonly", (s) => s.getAll()).then((all) => all.map((r) => r.k).sort().join());
  // Every record is written: the run is over and nothing changes any more.
  window.settled = async () => { for (let was = null, at = Date.now(); Date.now() - at < 4000;) { const now = runningNodes.size + await stored().catch(() => "none"); if (now === was && !runningNodes.size) return; was = now; await new Promise((r) => setTimeout(r, 120)); } };
  window.runNow = async () => { sends.length = 0; runAll(); await new Promise((r) => setTimeout(r, 30)); while (runningNodes.size) await new Promise((r) => setTimeout(r, 20)); await settled(); return sends.splice(0); };
  window.cards = () => ({ done: graph.nodes.filter((n) => Object.keys(n.out || {}).length && n.el.dataset.status === "done").map((n) => n.id).join(), text: graph.nodes.map((n) => n.out?.text || "").join("|"), chip: document.getElementById("runest").textContent.replace(/\u00a0/g, " "), sent: sends.length });
}

if (!chrome) { console.log("⊘ kept-results: no Chrome, nothing checked"); process.exit(0); }
try { await withPage(stub, visits); } catch (e) { ok(false, e.stack); }
console.log(failed ? `✗ check-kept-results: ${failed} failed` : `✓ check-kept-results: ${passed} checks`);
process.exit(failed ? 1 : 0);

async function visits({ run, until, open }) {
  const visit = async (before = "0") => { await run(before).catch(() => {}); await open("/", "typeof catalogs !== 'undefined' && ['chat','audio'].every((k) => catalogs[k]?.length) && graph.nodes.length > 0 && (typeof keptLoading === 'undefined' || keptLoading === null && keptShown.size > 0)"); await run("settled()"); return run("cards()"); };
  const again = () => run("runNow()"), kinds = (sent) => sent.map((s) => s.kind).join(), load = (graph) => run(`applyGraphData(${JSON.stringify(graph)}), save(), new Promise((r) => setTimeout(r, 400))`);
  const change = (id, field, value) => run(`byId(${JSON.stringify(id)}).fields[${JSON.stringify(field)}] = ${JSON.stringify(value)}, save(), new Promise((r) => setTimeout(r, 400))`);
  const count = (seen, n, what) => ok(seen.chip.endsWith(n === 1 ? " 1 paid step" : ` ${n} paid steps`), `${what}: ${n} to pay for, shown before the run (${seen.chip})`);

  await visit("localStorage.clear()");
  await load(GRAPH);
  count(await run("cards()"), 4, "a new workflow");
  const first = await again();
  ok(kinds(first) === "chat,voice,heard,chat" && /^https:/.test(first[2].link), `the first run buys every step (${JSON.stringify(first)})`);
  ok(kinds(await again()) === "chat", "a second run buys the last step only");
  const before = await run("cards()"); count(before, 1, "a finished workflow");

  // The next visit, on the bundled library: the same results, nothing sent for them, and the same rule for the next run.
  let seen = await visit(`localStorage.removeItem("njs_engine")`);
  ok(seen.done === PAID.join() && seen.text === before.text.replace("a fox", "") && !seen.sent, `every result is back (${JSON.stringify(seen)}, was ${before.text})`);
  count(seen, 1, "after a reload");
  ok(await run("/^blob:/.test(byId('voice').out.audio) && fetch(byId('voice').out.audio).then((r) => r.blob()).then((b) => b.size === 1644 && b.type === 'audio/wav')"), "a file that was only a link was kept itself");
  ok(!/words \d|heard \d|blob:|media\.example/.test(await run("JSON.stringify([shareableGraph(), serializeGraph(), localStorage.noodle_graph])")), "the workflow doesn't contain the results");
  await run("loadNjsEngine().then(() => 0)");
  ok(kinds(await again()) === "chat", "after a reload a run buys the last step only");
  ok(kinds(await again()) === "chat", "and so does the one after it");
  await run("useOut = byId('heard').out, runGroup(['last'])"); await run("settled()");
  ok(await run("byId('heard').out === useOut && sends.splice(0).length === 1"), "running one step alone uses the kept results too");

  // A changed setting: that step and what follows it are blank. The link still works, so the request is the one it was.
  await change("heard", "language", "fr");
  seen = await visit();
  ok(seen.done === "story,voice", `a changed step doesn't show its old result, nor do the steps after it (${seen.done})`); count(seen, 2, "a changed step");
  let sent = await again();
  ok(kinds(sent) === "heard,chat" && sent[0].link === first[1 + 1].link, `only those are bought, and the file goes out by its link (${JSON.stringify(sent)})`);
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
  await run("window.slow = 700, runGroup(['story']), 0"); await new Promise((r) => setTimeout(r, 250));
  await change("say", "text", "a cat"); await until("!runningNodes.size"); await run("window.slow = 0, settled()");
  ok((await visit()).done === "", "a text that was edited during the run doesn't get the old text's result");
  await change("say", "text", "a fox");
  seen = await visit();
  ok(seen.done === PAID.join(), "the text it was made from does"); count(seen, 3, "a step that was run again alone, so the ones after it are out of date");
  ok(kinds(await again()) === "voice,heard,chat", "and that is what the run buys");

  // A file this page may not read can't be kept, and a link alone would be a promise.
  await visit(`localStorage.setItem("link", "closed")`);
  await again();
  ok(await run("stored()") === "w1|heard,w1|last,w1|story", `a result that couldn't be read isn't kept (${await run("stored()")})`);
  ok((await visit()).done.split(",").every((id) => id !== "voice"), "or shown");
  await run(`localStorage.removeItem("link")`); await again();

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

  // The oldest make room.
  await run("trimResults(1700), settled()");
  const left = (await run("stored()")).split(","); ok(left.length > 0 && left.length < 8, `the oldest results make room (${left})`);

  // A browser that stores nothing: everything runs, nothing is kept.
  await run("IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }, 0"); await load({ ...GRAPH, nodes: GRAPH.nodes.map((n) => n.id === "say" ? node("say", "text", { text: "an owl" }) : n) });
  ok(kinds(await again()) === "chat,voice,heard,chat" && (await run("cards()")).done === "say," + PAID.join(), "a full disk doesn't stop a run");
  ok(kinds(await again()) === "chat", "within the visit results are used as before");
}
