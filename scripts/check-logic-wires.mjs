#!/usr/bin/env node
/**
 * What a text step sends when its fields are typed, wired, or both.
 * Runs the real editor and the real player in Chrome. Each graph goes twice over the built-in senders and twice over
 * the bundled library, and must send the same thing every time. No key, no paid call: every reply is written here.
 * Skipped when no browser is found.
 */
import { chrome, withPage } from "./lib/chrome-page.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ logic-wires: " + m); } };

const node = (id, type, fields = {}) => ({ id, type, x: 0, y: 0, fields });
const wire = (path) => { const [a, b] = path.split(" > ").map((s) => { const [node, ...port] = s.split("."); return { node, port: port.join(".") }; }); return { id: "l:" + path, from: a, to: b }; };
const PIC = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const pic = node("pic", "upload", { image: PIC }), ask = (id, question) => node(id, "decide-branch", { model: "t/decide", mode: "yesno", question });
const graph = (nodes, ...wires) => ({ v: 1, nodes, links: wires.map(wire) });
const llm = (id, fields) => node(id, "llm", { model: "t/chat", ...fields });
const maybe = (text) => node("o", "text", { text, optional: true });
const own = (id, mode, path) => node(id, "endpoint", { mode, url: "http://127.0.0.1:8787/" + path, prompt: "p" });
const ROUTES = ["chat · http://127.0.0.1:8787/chat", "image · http://127.0.0.1:8787/picture"], route = (mode) => node("c", "choice", { options: ROUTES.join("\n"), selected: ROUTES.find((x) => x.startsWith(mode)) });
const SIDES = graph([node("t", "text", { text: "ask" }), ask("d", "yes?"), llm("a", { prompt: "side A", system: "" }), llm("b", { prompt: "side B" }), llm("v", { prompt: "" })],
  "t.text > d.text", "d.yes > a.system", "d.no > b.system", "a.text > v.prompt", "b.text > v.prompt");
const ONE_SIDE = { ...SIDES, links: SIDES.links.filter((l) => l.id !== "l:d.yes > a.system") };
const PAIR = [llm("a", { prompt: "side A" }), llm("b", { prompt: "side B" }), llm("v", { prompt: "" })], JOINED = ["a.text > v.prompt", "b.text > v.prompt"];
// Clean voice can't take a sound from this device.
const CLEANED = (word) => [node("t", "text", { text: "hello" }), node("c", "compare", { op: "contains", value: word }), node("s", "aupload", { audio: "data:audio/wav;base64,UklGRg==" }), node("x", "cleanvoice")], CLEANS = ["t.text > c.text", "c.yes > x.runIf", "s.audio > x.audio"];
// One model input rules the other out. A Compare says which of the two pictures is made.
const compared = (value) => [node("t", "text", { text: "hello" }), node("c", "compare", { op: "contains", value })];
const EITHER = (value, ...rest) => graph([pic, ...compared(value), node("a", "image", { model: "t/image", prompt: "last" }), node("b", "image", { model: "t/image", prompt: "look" }), node("v", "ivideo", { model: "t/ends", prompt: "x" })],
  "t.text > c.text", "c.yes > a.runIf", "pic.image > v.image", "a.image > v.endframe", "b.image > v.ref1", ...rest);
const REWORD = (text, ...rest) => graph([pic, ...compared("hell"), llm("w", { prompt: "write" }), node("o", "text", { text }), node("v", "edit", { model: "t/edit", prompt: "" })], "t.text > c.text", "o.text > v.prompt", "pic.image > v.image", "c.yes > v.runIf", ...rest);
const FACE = (...pictures) => [node("m", "vupload", { url: "https://media.test/a.mp4" }), ...pictures, node("v", "vedit", { model: "t/face", modelOpts: { image: "https://media.test/who.png" } })];
const REFUSED = graph([node("s", "tts", { model: "t/voice", prompt: "hello" }), node("v", "transcribe", { model: "t/ears" })], "s.audio > v.audio");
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
  ["the details of a Decide go into every text as JSON: a prompt, another Decide, a Compare",
    graph([node("t", "text", { text: "ask" }), ask("d", "yes?"), ask("e", "sure?"), node("c", "compare", { op: "contains", value: '"yes":0.9' }), llm("v", { prompt: "typed" })], "t.text > d.text", "d.decision > e.text", "d.decision > c.text", "d.decision > v.prompt", "c.yes > v.runIf", "e.yes > v.runIf"), "v",
    ([p], n, got) => n === 1 && JSON.parse(said(p)).yes === 0.9 && got.asked[1] === said(p)],
  ["and a setting names what it got from one",
    graph([node("t", "text", { text: "ask" }), ask("d", "yes?"), llm("v", { prompt: "typed" })], "t.text > d.text", "d.decision > v.temperature"), "v", (_, n, got) => n === 0 && got.status === "error" && /Temperature got “{"mode":"yesno"/.test(got.note)],
  ["neither does one that is not optional, left empty",
    graph([pic, node("o", "text", { text: "" }), ask("d", "yes?"), llm("v", { prompt: "typed" })], "pic.image > d.img1", "o.text > d.text", "d.yes > v.prompt"), "v", ([p]) => said(p) === "typed"],
  ["two picture checks in a row pass on no answer as text",
    graph([pic, ask("d", "yes?"), ask("e", "sure?"), llm("v", { prompt: "typed" })], "pic.image > d.img1", "pic.image > e.img1", "d.yes > e.text", "e.yes > v.prompt"), "v",
    ([p], n, got) => said(p) === "typed" && got.asked.length === 2 && !JSON.stringify(got.asked).includes('"yes"')],
  ["an endpoint's text input is its prompt: an optional Text left empty keeps what is typed there",
    graph([maybe(""), own("v", "chat", "chat")], "o.text > v.text"), "v", (_, n, got) => said(got.own[0]) === "p"],
  ["so does a bare yes",
    graph([pic, ask("d", "yes?"), own("v", "audio", "clip")], "pic.image > d.img1", "d.yes > v.text"), "v", (_, n, got) => got.own[0].input === "p"],
  ["real text replaces it",
    graph([maybe("mine"), own("v", "chat", "chat")], "o.text > v.text"), "v", (_, n, got) => said(got.own[0]) === "mine"],
  ["JSON mode has no prompt box, so the answer itself is the text, also when a Choice picks the mode",
    graph([pic, ask("d", "yes?"), node("c", "choice", { options: "json", selected: "json" }), own("v", "chat", "json")], "pic.image > d.img1", "d.yes > v.text", "c.text > v.mode"), "v", (_, n, got) => got.own[0].text === "yes"],
  ["Transcribe never uploads the error page of a refused link",
    REFUSED, "v", (posts, n, got) => posts.every((p) => !p.upload) && got.status === "error" && /403/.test(got.note)],
  ["a clip made on this page reaches your own server as the clip, with its real format",
    graph([own("a", "audio", "clip"), own("v", "chat", "chat")], "a.audio > v.audio"), "v", (_, n, got) => n === 0 && got.own[1].messages[0].content[1].input_audio.format === "ogg" && atob(got.own[1].messages[0].content[1].input_audio.data) === "OggS"],
  ["in the other modes too",
    graph([own("a", "audio", "clip"), own("v", "json", "json")], "a.audio > v.audio"), "v", (_, n, got) => got.own[1].audio === "data:audio/ogg;base64," + btoa("OggS")],
  ["a picture link from your own server goes on as the picture",
    graph([own("e", "image", "picture"), node("v", "vision", { model: "t/chat", q: "what?" })], "e.image > v.image"), "v", (p, n) => n === 1 && JSON.stringify(p).includes(PIC) && !JSON.stringify(p).includes("127.0.0.1")],
  ["one this page can't read stops the paid step",
    graph([own("e", "image", "hidden"), node("v", "vision", { model: "t/chat", q: "what?" })], "e.image > v.image"), "v", (_, n, got) => n === 0 && got.status === "error" && /NanoGPT can’t open http:\/\/127\.0\.0\.1:8787\/hidden\.png/.test(got.note)],
  ["a link into your network that a public endpoint returned is never opened, and the paid step stops",
    graph([node("e", "endpoint", { mode: "image", url: "https://public.test/camera", prompt: "p" }), node("v", "vision", { model: "t/chat", q: "what?" })], "e.image > v.image"), "v", (_, n, got) => n === 0 && !got.reads.length && got.status === "error" && /camera\.png, because it leads to your own computer or network/.test(got.note)],
  ["nor is one that came as text, which a model could have written",
    graph([node("t", "text", { text: "http://127.0.0.1:8787/written.png" }), node("v", "vision", { model: "t/chat", q: "what?" })], "t.text > v.image"), "v", (_, n, got) => n === 0 && !got.reads.length && got.status === "error" && /written\.png, because it leads to your own computer or network/.test(got.note)],
  ["one you put into an input step yourself is read",
    graph([node("p", "upload", { image: "http://127.0.0.1:8787/mine.png" }), node("v", "vision", { model: "t/chat", q: "what?" })], "p.image > v.image"), "v", (p, n, got, where) => where === "editor" || n === 1 && JSON.stringify(p).includes(PIC)],   // only a file written by hand can hold one; the editor has never run it
  ["an endpoint switched to pictures does not leave a text step running on its typed prompt",
    graph([route("image"), own("e", "chat", "chat"), llm("v", { prompt: "typed" })], "c.text > e.url", "e.text > v.prompt"), "v", (_, n, got, where) => n === 0 && got.status === (where === "player" ? "error" : "skip") && /returned no text/.test(got.note)],
  ["when another step takes the picture, that is no error",
    graph([route("image"), own("e", "chat", "chat"), llm("v", { prompt: "typed" }), node("w", "resize", {})], "c.text > e.url", "e.text > v.prompt", "e.image > w.image"), "v", (_, n, got) => n === 0 && got.status === "skip"],
  ["switched back, the text arrives",
    graph([route("chat"), own("e", "chat", "chat"), llm("v", { prompt: "typed" })], "c.text > e.url", "e.text > v.prompt"), "v", ([p]) => said(p) === "from your server"],
  ["the two sides of a Decide can meet again at one input: the side that ran goes on",
    SIDES, "v", (p, n) => n === 2 && said(p[0]) === "side A" && said(p[1]) === "the answer"],
  // run only if: the wire says whether the step runs, and nothing else
  ["a yes into “run only if” leaves the typed prompt alone, also when it carries a text",
    graph([node("t", "text", { text: "the request" }), ask("d", "yes?"), llm("v", { prompt: "typed" })], "t.text > d.text", "d.yes > v.runIf"), "v", ([p], n) => n === 1 && said(p) === "typed" && p.messages.length === 1],
  ["the side that was not picked keeps the step from running",
    graph([node("t", "text", { text: "the request" }), ask("d", "yes?"), llm("v", { prompt: "typed" })], "t.text > d.text", "d.no > v.runIf"), "v", (_, n, got) => n === 0 && got.status === "skip" && /run only if/.test(got.note)],
  ["also when another wire brings its prompt",
    graph([pic, node("t", "text", { text: "the request" }), ask("d", "yes?"), llm("v")], "pic.image > d.img1", "t.text > v.prompt", "d.no > v.runIf"), "v", (_, n, got) => n === 0 && got.status === "skip"],
  ["and when another Decide lets it run",
    graph([pic, ask("d", "yes?"), ask("e", "sure?"), llm("v", { prompt: "typed" })], "pic.image > d.img1", "pic.image > e.img1", "d.yes > v.prompt", "e.no > v.runIf"), "v", (_, n, got) => n === 0 && got.status === "skip"],
  ["of two wires one yes is enough",
    graph([pic, ask("d", "yes?"), ask("e", "sure?"), llm("v", { prompt: "typed" })], "pic.image > d.img1", "pic.image > e.img1", "d.no > v.runIf", "e.yes > v.runIf"), "v", ([p], n) => n === 1 && said(p) === "typed"],
  ["a step without a text box takes one too",
    graph([pic, ask("d", "yes?"), node("v", "resize", { width: 4 })], "pic.image > d.img1", "pic.image > v.image", "d.yes > v.runIf"), "v", (_, n, got) => got.status === "done" && !!got.out.image],
  ["the second and the third picture of a step open it like the first",
    graph([node("m", "image", { model: "t/image", prompt: "a set", variations: "3" }), llm("a", { prompt: "side A" }), llm("v", { prompt: "typed" })], "m.picture2 > a.runIf", "m.picture3 > v.runIf", "a.text > v.system"), "v", (p, n, got) => n === 3 && p[0].n === 3 && got.status === "done"],
  ["and does not run on the other side",
    graph([pic, ask("d", "yes?"), node("v", "resize", {})], "pic.image > d.img1", "pic.image > v.image", "d.no > v.runIf"), "v", (_, n, got) => got.status === "skip" && !got.out.image],
  ["a step that was passed over passes that on, into an input",
    graph([pic, ask("d", "yes?"), llm("a", { prompt: "side A" }), llm("v", { prompt: "typed" })], "pic.image > d.img1", "d.no > a.runIf", "a.text > v.system"), "v", (_, n, got) => n === 0 && got.status === "skip"],
  ["and into the next “run only if”",
    graph([pic, ask("d", "yes?"), llm("a", { prompt: "side A" }), llm("v", { prompt: "typed" })], "pic.image > d.img1", "d.no > a.runIf", "a.text > v.runIf"), "v", (_, n, got) => n === 0 && got.status === "skip"],
  ["two sides chosen that way can meet again at one input",
    graph([pic, ask("d", "yes?"), llm("a", { prompt: "side A" }), llm("b", { prompt: "side B" }), llm("v", { prompt: "" })], "pic.image > d.img1", "d.yes > a.runIf", "d.no > b.runIf", "a.text > v.prompt", "b.text > v.prompt"), "v", (p, n) => n === 2 && said(p[0]) === "side A" && said(p[1]) === "the answer"],
  ["any other wire is a yes when something comes through it",
    graph([maybe("extra"), llm("v", { prompt: "typed" })], "o.text > v.runIf"), "v", ([p], n) => n === 1 && said(p) === "typed"],
  ["and a no when nothing does: an optional Text left empty switches the step off",
    graph([maybe(""), llm("v", { prompt: "typed" })], "o.text > v.runIf"), "v", (_, n, got) => n === 0 && got.status === "skip"],
  ["two texts share an input when an empty optional Text keeps one of them from running",
    graph([maybe(""), node("t", "text", { text: "go" }), ...PAIR], "o.text > a.runIf", "t.text > b.runIf", ...JOINED), "v", (p, n) => n === 2 && said(p[0]) === "side B" && said(p[1]) === "the answer"],
  ["also when only the run can tell that it is empty",
    graph([maybe(""), node("t", "text", { text: "go" }), node("j", "join"), node("k", "join"), ...PAIR], "o.text > j.a", "j.text > a.runIf", "t.text > k.a", "k.text > b.runIf", ...JOINED), "v", (_, n, got) => n === 2 && got.status === "done"],
  ["once that Text is filled in, both would arrive, so nothing is paid",
    graph([maybe("go"), node("t", "text", { text: "go" }), ...PAIR], "o.text > a.runIf", "t.text > b.runIf", ...JOINED), "v", (_, n, got) => n === 0 && got.status === "error" && /competing wires for input "prompt"/.test(got.note)],
  ["a step that the answer leaves out does not hold up the rest",
    graph([...CLEANED("zzz"), llm("a", { prompt: "side A" }), node("y", "transcribe", { model: "t/ears" }), llm("v", { prompt: "" })], ...CLEANS, "c.no > a.runIf", "x.audio > y.audio", "a.text > v.prompt", "y.text > v.prompt"), "v", (p, n) => n === 2 && said(p[1]) === "the answer"],
  ["when the answer calls for it, that step says what is wrong, and is not paid for",
    graph(CLEANED("hell"), ...CLEANS), "x", (_, n, got) => n === 0 && got.status === "error" && /needs a hosted file/.test(got.note)],
  ["one that is sure to run says so before anything is paid",
    graph([llm("w", { prompt: "first" }), ...CLEANED("zzz")], "w.text > x.runIf", "t.text > x.runIf", "s.audio > x.audio"), "x", (_, n, got) => n === 0 && got.status === "error" && /needs a hosted file/.test(got.note)],
  ["an end frame and references rule each other out, but only the end frame arrives",
    EITHER("hell", "c.no > b.runIf"), "v", (p, n) => n === 2 && p[0].prompt === "last" && !!p[1].last_image && !p[1].reference_images],
  ["or only the reference",
    EITHER("zzz", "c.no > b.runIf"), "v", (p, n) => n === 2 && p[0].prompt === "look" && !p[1].last_image && p[1].reference_images?.length === 1],
  ["when both arrive, the clip is not paid for",
    EITHER("hell", "c.yes > b.runIf"), "v", (p, n, got) => n === 2 && !p.some((x) => x.model === "t/ends") && got.status === "error" && /an end frame or references, not both/.test(got.note)],
  ["when both are sure to arrive, nothing is",
    { ...EITHER("hell"), links: EITHER("hell").links.filter((l) => l.to.port !== "runIf") }, "v", (_, n, got) => n === 0 && got.status === "error" && /an end frame or references, not both/.test(got.note)],
  ["an Edit behind an answer takes its words from a Text that an earlier step fills",
    REWORD("", "w.text > o.text"), "v", (p, n) => n === 2 && p[1].prompt === "the answer"],
  ["and stops where that Text stays blank",
    REWORD(""), "v", (_, n, got) => n === 0 && got.status === "error" && /no edit instruction/.test(got.note)],
  ...[["an Edit without a picture", graph([llm("w", { prompt: "first" }), node("v", "edit", { model: "t/edit" })], "w.text > v.prompt"), /Connect a picture/],
    ["an Edit over the model’s picture limit", graph([pic, llm("w", { prompt: "first" }), node("v", "edit", { model: "t/edit" })], "pic.image > v.image2", "pic.image > v.image", "w.text > v.prompt"), /picture limit .* is 1.*“image 2”/],
    ["an LLM that cannot hear the sound", graph([node("s", "aupload", { audio: "data:audio/wav;base64,QUJD" }), llm("w", { prompt: "first" }), llm("v", { model: "t/plain" })], "s.audio > v.audio", "w.text > v.prompt"), /can’t send “audio”/],
    ["an LLM that cannot see the picture", graph([pic, llm("w", { prompt: "first" }), llm("v", { model: "t/plain" })], "pic.image > v.img1", "w.text > v.prompt"), /can’t send “image 1”/],
    ["an LLM that cannot watch the clip", graph([node("m", "vupload", { video: "data:video/mp4;base64,AAAA" }), llm("w", { prompt: "first" }), llm("v", { model: "t/plain" })], "m.video > v.video", "w.text > v.prompt"), /can’t send “video”/],
    ["an Edit behind an optional Image input that was left empty", graph([node("u", "upload", { optional: true }), llm("w", { prompt: "first" }), node("v", "edit", { model: "t/edit" })], "u.image > v.image", "w.text > v.prompt"), /Connect a picture/],
    ["an Avatar without a picture", graph([node("w", "tts", { model: "t/voice", prompt: "hello" }), node("v", "lipsync", { model: "t/video" })], "w.audio > v.audio"), /Connect a picture/],
    ["an Edit behind an empty Image input", graph([node("u", "upload"), llm("w", { prompt: "first" }), node("v", "edit", { model: "t/edit" })], "u.image > v.image", "w.text > v.prompt"), /upstream failed/],
    ["an Edit whose picture is a text that is no address", graph([node("t", "text", { text: "https://[bad" }), llm("w", { prompt: "first" }), node("v", "edit", { model: "t/edit" })], "t.text > v.image", "w.text > v.prompt"), /Use a full link/],
    ["a Decide that has one picture to pick from", graph([pic, llm("w", { prompt: "first" }), node("v", "decide", { model: "t/decide", mode: "pick" })], "pic.image > v.img1", "w.text > v.text"), /at least two pictures/],
    ["a retired model", graph([llm("w", { prompt: "first" }), node("v", "image", { model: "t/gone" })], "w.text > v.prompt"), /no longer available/],
    ["Clean voice after a Speech that goes in parts", graph([node("t", "text", { text: "One sentence that is long enough. And one more that is long too." }), node("s", "tts", { model: "t/brief" }), node("v", "cleanvoice")], "t.text > s.text", "s.audio > v.audio"), /needs a hosted file/],
    ["the same with the text typed on the Speech step", graph([node("s", "tts", { model: "t/brief", prompt: "One sentence that is long enough. And one more that is long too." }), node("v", "cleanvoice")], "s.audio > v.audio"), /needs a hosted file/],
  ].map(([what, g, says]) => ["nothing is paid for the steps before " + what, g, "v", (_, n, got) => n === 0 && /^(error|skip)$/.test(got.status) && says.test(got.note)]),
  ["a Speech in one piece can still have a link",
    graph([node("s", "tts", { model: "t/brief", prompt: "One sentence." }), node("v", "cleanvoice", { model: "elevenlabs/audio-isolation" })], "s.audio > v.audio"), "v", (p, n) => n === 2 && p[0].model === "t/brief"],
  ["the rest of the run goes on beside a step that can't run",
    graph([llm("w", { prompt: "first" }), node("x", "image", { model: "t/gone" }), node("e", "edit", { model: "t/edit" }), node("y", "image", { model: "t/image" }), node("v", "join")], "w.text > x.prompt", "w.text > y.prompt", "w.text > e.prompt", "w.text > v.a"), "", (p, n, got) => n === 2 && p[1].model === "t/image" && got.all.x[0] === "error" && got.all.e[0] === "error" && got.all.y[0] === "done" && got.all.v[0] === "done"],
  ["and only what works for that step alone is passed over, and says why",
    graph([llm("w", { prompt: "first" }), node("j", "join"), node("x", "image", { model: "t/gone" }), llm("v", { prompt: "second" })], "w.text > j.a", "j.text > x.prompt", "v.text > j.b"), "", (_, n, got) => n === 0 && got.all.x[0] === "error" && ["w", "v"].every((id) => got.all[id][0] === "skip" && /can’t run/.test(got.all[id][1])) && got.all.j[0] === "skip"],
  // What a step can't do without may come through a wire into one of its fields, and a wired job is read before the step is judged.
  ["a link that a Text brings to Clean voice's own link field",
    graph([node("t", "text", { text: "https://files.example/talk.mp3" }), node("v", "cleanvoice", { model: "elevenlabs/audio-isolation" })], "t.text > v.url"), "v", (_, n, got) => n === 1 && got.status === "done"],
  ["a Decide whose job is wired needs no pictures",
    graph([llm("w", { prompt: "first" }), node("m", "text", { text: "yesno" }), node("v", "decide", { model: "t/decide", question: "Is it good?" })], "w.text > v.text", "m.text > v.mode"), "", (_, n, got) => got.all.w[0] === "done" && !/two pictures/.test(got.all.v[1])],
  ["a Split told by a wire to let nothing pass",
    graph([node("m", "text", { text: "empty" }), node("s", "split"), llm("v", { prompt: "mine" })], "m.text > s.missing", "s.title > v.system"), "", (_, n, got) => n === 1 && got.all.v[0] === "done"],
  ...[["an empty Document input", "dupload", "text"], ["a Choice without options", "choice", "text"]].map(([what, type, out]) => ["nothing is paid beside " + what,
    graph([node("d", type), llm("w", { prompt: "first" }), llm("v")], "d." + out + " > v.system", "w.text > v.prompt"), "", (_, n, got) => n === 0 && got.all.d[0] === "error" && got.all.w[0] === "skip"]),
  ["a picture that also opens the gate of a step that can't run is still made",
    graph([node("i", "image", { model: "t/image", prompt: "a set" }), node("u", "upload", { optional: true }), node("v", "edit", { model: "t/edit", prompt: "make it blue" })], "i.image > v.runIf", "u.image > v.image"), "", (_, n, got) => n === 1 && got.all.i[0] === "done" && got.all.v[0] === "error"],
  ["a gate that waits for a picture that won't be made stops the run before it is paid for",
    graph([node("i", "image", { model: "t/image", prompt: "a set" }), llm("v", { prompt: "second" })], "i.picture2 > v.runIf"), "v", (_, n, got) => n === 0 && got.status === "error" && /no picture 2/.test(got.note)],
  ["a Speech that goes in parts stops Clean voice alone, and the mix is made",
    graph([node("s", "tts", { model: "t/brief", prompt: "One sentence that is long enough. And one more that is long too." }), node("c", "cleanvoice", { model: "elevenlabs/audio-isolation" }), node("v", "mixaudio")], "s.audio > c.audio", "s.audio > v.audio"), "", (p, n, got) => n >= 1 && p.every((x) => x.model === "t/brief") && got.all.c[0] === "error" && /hosted file/.test(got.all.c[1]) && got.all.s[0] === "done"],
  ["a wired model is sent only the options it has",
    graph([node("m", "text", { text: "t/plain" }), llm("v", SAVED)], "m.text > v.model"), "v", ([p]) => p.model === "t/plain" && !("reasoning_effort" in p) && !("response_format" in p)],
  ["an effort it doesn't list is left to the model",
    graph([node("m", "text", { text: "t/effort" }), llm("v", SAVED)], "m.text > v.model"), "v", ([p]) => p.model === "t/effort" && !("reasoning_effort" in p)],
  ["one it lists is sent",
    graph([node("m", "text", { text: "t/effort" }), llm("v", { ...SAVED, reasoningEffort: "high" })], "m.text > v.model"), "v", ([p]) => p.reasoning_effort === "high"],
  ["the typed model keeps its options",
    graph([llm("v", SAVED)]), "v", ([p]) => p.reasoning_effort === "medium" && p.response_format.type === "json_object"],
  ["an LLM with no capability list keeps both the picture and the sound",
    graph([pic, node("s", "aupload", { audio: "data:audio/wav;base64,QUJD" }), llm("v", { model: "t/unknown", prompt: "Describe" })], "pic.image > v.img1", "s.audio > v.audio"), "v",
    ([p], n) => n === 1 && p.messages[0].content[1]?.image_url?.url === PIC && p.messages[0].content[2]?.input_audio?.data === "QUJD"],
  ["a Vision step whose wired model can't see stops before it is paid for",
    graph([pic, node("m", "text", { text: "t/plain" }), node("v", "vision", { model: "t/chat", q: "what?" })], "pic.image > v.image", "m.text > v.model"), "v", (_, n, got) => n === 0 && got.status === "error" && /send “image” to t\/plain|t\/plain can’t see pictures/.test(got.note)],
  ["also when another step names the model",
    graph([pic, node("m", "join", {}), node("w", "text", { text: "t/plain" }), node("v", "vision", { model: "t/chat", q: "what?" })], "pic.image > v.image", "w.text > m.a", "m.text > v.model"), "v", (_, n, got) => n === 0 && got.status === "error" && /plain/.test(got.note)],
  ["a character that is saved in the options is not asked for, and is sent",
    graph(FACE(), "m.video > v.video"), "v", ([p], n) => n === 1 && p.image === "https://media.test/who.png"],
  ["also when an optional Image input on that port is empty",
    graph(FACE(node("p", "upload", { optional: true })), "m.video > v.video", "p.image > v.image"), "v", ([p], n) => n === 1 && p.image === "https://media.test/who.png"],
  ["a picture on the wire takes its place",
    graph(FACE(node("p", "upload", { image: PIC })), "m.video > v.video", "p.image > v.image"), "v", ([p], n) => n === 1 && p.imageDataUrl === PIC && !("image" in p)],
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
    "/api/v1/models": [chat("t/chat"), chat("t/think", { capabilities: { vision: true, reasoning: true, structured_output: true } }), chat("t/plain", { capabilities: { vision: false } }), chat("t/dear", { pricing: { prompt: 5000, completion: 5000 } }),
      chat("t/unknown", { capabilities: undefined }), chat("t/effort", { capabilities: { vision: true, reasoning: true }, reasoning_efforts: ["none", "high"] })],
    "/api/v1/image-models": [{ id: "t/image", name: "image", capabilities: { image_generation: true }, architecture: { input_modalities: ["text"], output_modalities: ["image"] }, pricing: { per_image: 0.01 }, supported_parameters: { max_output_images: 4 } },
      { id: "t/edit", name: "edit", capabilities: { image_generation: true, image_to_image: true }, architecture: { input_modalities: ["text", "image"], output_modalities: ["image"] }, pricing: { per_image: 0.01 } }],
    "/api/v1/video-models": [{ id: "t/video", name: "video", object: "model", capabilities: { video_generation: true, image_to_video: true, text_to_video: true }, pricing: { currency: "USD", per_second: 0.01 }, supported_parameters: { parameters: {} } },
      { id: "t/face", name: "face", object: "model", capabilities: { video_generation: true, video_to_video: true }, architecture: { modality: "image+video->video" }, pricing: { currency: "USD", per_second: 0.01 }, supported_parameters: { parameters: { task: { type: "string", enum: ["generate"], options: [{ value: "generate", label: "generate" }] } } } },
      { id: "t/ends", name: "ends", object: "model", capabilities: { video_generation: true, image_to_video: true }, architecture: { modality: "text+image->video" }, pricing: { currency: "USD", per_second: 0.01 }, supported_parameters: { parameters: { last_image: { type: "string" }, reference_images: { type: "array", max_items: 3 } } } },
      { id: "t/alongside", name: "shots", object: "model", capabilities: { video_generation: true, text_to_video: true }, pricing: { currency: "USD", per_second: 0.01 },
        supported_parameters: { parameters: { multi_prompt: { type: "text", description: "An array of prompts." } } } },
      { id: "t/jobs", name: "jobs", object: "model", capabilities: { video_generation: true, image_to_video: true, text_to_video: true }, architecture: { modality: "text+image+audio->video" }, pricing: { currency: "USD", per_second: 0.01 }, supported_parameters: { parameters: {
        mode: { type: "select", default: "auto", options: ["auto", "talking-avatar"].map((value) => ({ value, label: value })) }, multi_prompt: { type: "text", description: "Use either prompt or multi_prompt." } } } }],
    "/api/v1/audio-models": [{ id: "t/voice", name: "voice", type: "tts", architecture: { input_modalities: ["text"], output_modalities: ["audio"] }, pricing: { per_1k_chars: 0.01 } },
      { id: "t/brief", name: "brief", type: "tts", capabilities: { text_to_speech: true }, architecture: { input_modalities: ["text"], output_modalities: ["audio"] }, pricing: { per_1k_chars: 0.01 }, supported_parameters: { max_chars: 40 } },
      { id: "elevenlabs/audio-isolation", name: "isolation", capabilities: { noise_reduction: true }, architecture: { modality: "audio->audio" }, pricing: { per_minute: 0.01 } },
      { id: "t/ears", name: "ears", capabilities: { speech_to_text: true }, architecture: { modality: "audio->text", input_modalities: ["audio"], output_modalities: ["text"] }, pricing: { per_minute: 0.01 } }],
    "/api/v1/decision-models": [{ id: "t/decide", name: "decide", architecture: { input_modalities: ["text", "image"], output_modalities: ["decisions"] }, pricing: { prompt: 0.1, completion: 0 }, decision_input: { available: true, image_input: true, image_limits: { maxImages: 4, maxDimension: 512, maxEncodedBytes: 3e6 } } }],
  };
  const real = window.fetch, json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
  window.posts = []; window.own = []; window.asked = []; window.reads = [];
  const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), file = (body, type) => new Response(body, { headers: { "Content-Type": type } });
  const server = (path, opt) => {   // your own server
    if (opt.body) window.own.push(JSON.parse(opt.body)); else window.reads.push(path);
    if (path === "/clip") return file("OggS", "audio/ogg");
    if (path === "/picture") return json({ data: [{ url: "http://127.0.0.1:8787/picture.png" }] });
    if (path === "/hidden") return json({ data: [{ url: "http://127.0.0.1:8787/hidden.png" }] });
    if (/^\/(picture|camera|written|mine)\.png$/.test(path)) return file(bytes("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), "image/png");
    if (path === "/hidden.png") throw new TypeError("Failed to fetch");
    return json(path === "/json" ? { text: "from your server" } : { choices: [{ message: { content: "from your server" } }] });
  };
  window.fetch = async (input, opt = {}) => {
    const u = new URL(String(input.url || input), location.href), path = u.pathname;
    if (u.origin === location.origin || /^(blob|data):/.test(u.protocol)) return real(input, opt);
    if (u.port === "8787") return server(path, opt);
    if (u.hostname === "public.test") return json({ data: [{ url: "http://127.0.0.1:8787/camera.png" }] });
    if (u.hostname === "media.test") return new Response("<h1>expired</h1>", { status: 403, headers: { "Content-Type": "text/html" } });
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Failed to fetch");
    if ((opt.method || "GET") === "GET") return path.startsWith("/api/video/status") ? json({ data: { status: "COMPLETED", output: { video: { url: location.origin + "/clip.mp4" } } } }) : json({ data: lists[path] || [] });
    if (path.endsWith("/decisions")) { window.asked.push(JSON.parse(opt.body).state); return json({ answers: { answer: { type: "noul", noul: 0.9 } }, usage: { cost: 0 } }); }
    if (!/generate-video|images\/|chat\/completions|audio\//.test(path)) return json({});
    if (window.reply) return new Response("data: " + JSON.stringify({ choices: [{ delta: { content: window.reply }, finish_reason: "stop" }] }) + "\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    window.posts.push(typeof opt.body === "string" ? JSON.parse(opt.body) : { upload: path });
    if (window.posts.at(-1).file_url) return json({ error: { message: "Unable to download the media URL (HTTP 403)." } }, 400);   // NanoGPT's own words, free of charge
    if (/generate-video/.test(path)) return json({ runId: "r" + window.posts.length, status: "pending", cost: 0 });
    if (/chat/.test(path)) return json({ choices: [{ message: { content: "the answer", reasoning: "plan first\n```\n\nthen write" } }], usage: {} });
    return json(/images/.test(path) ? { data: Array(window.posts.at(-1).n || 1).fill({ b64_json: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==" }), cost: 0 } : { url: "https://media.test/sound.mp3", cost: 0 });
  };
  const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => later(f, ms >= 2000 && ms <= 6000 ? 20 : ms, ...a);   // no waiting between polls
  // Which engine ran: the library's own runners are counted.
  window.byLibrary = 0;
  window.useLibrary = () => { const R = window.NanoodleEngine.RUNNERS; for (const k of Object.keys(R)) { const f = R[k]; R[k] = function (...a) { window.byLibrary++; return f.apply(this, a); }; } localStorage.removeItem("njs_engine"); };
  // Both return the requests and, for the step that was run, its status and its error text.
  const taken = window.taken = (status, note, out = {}, all) => JSON.stringify({ posts: window.posts.splice(0), own: window.own.splice(0), reads: window.reads.splice(0), asked: window.asked.splice(0), status, note, out, all });
  window.inEditor = async (g, id) => {
    applyGraphData(structuredClone(g)); await runGroup(id ? [id] : g.nodes.map((n) => n.id).filter((n) => !g.links.some((l) => l.from.node === n)));   // "" runs it all, as the Run button does
    if (!id) return taken("", "", {}, Object.fromEntries(graph.nodes.map((n) => [n.id, [n.el.dataset.status, n.el.querySelector(".result").textContent]])));
    const el = byId(id).el; return taken(el.dataset.status, el.querySelector(".result").textContent, byId(id).out);
  };
  window.inPlayer = async (g, id) => {
    const seen = {}, live = NoodleApp.materialize(structuredClone(g)); await NoodleApp.runGraph(live, { ...(id ? { seeds: [id] } : {}), onStatus: (n, status, note) => { seen[n] = [status, note]; } }).catch((e) => { seen[id] = ["error", e.message]; });   // refused before anything ran
    return id ? taken(...seen[id], live.byId(id).out) : taken("", "", {}, seen);
  };
}

if (!chrome) { console.log("⊘ logic-wires: no Chrome, skipped"); process.exit(0); }
await withPage(stub, async ({ open, run, until, send, framed }) => {
  const everyRun = async (where, call) => {
    for (let round = 0; round < 4; round++) {
      if (round === 2) { await until("!!window.NanoodleEngine"); await run("useLibrary(), 0"); }
      for (const [what, g, id, good] of CASES) {
        const got = JSON.parse(await run(`${call}(${JSON.stringify(g)}, ${JSON.stringify(id)})`));
        ok(good(got.posts, got.posts.length, got, where), `${where}, run ${round + 1}: ${what}. ${JSON.stringify(got).slice(0, 700)}`);
      }
    }
    ok(await run("window.byLibrary") > 5, where + ": the later runs used the bundled library");
  };
  await open("/", "typeof catalogs !== 'undefined' && ['chat','image','video','decision'].every((k) => catalogs[k]?.length) && !!loadNjsEngine()", 20000);
  await run("undoMuted = true, 0");
  await everyRun("editor", "inEditor");

  // An old card can be more permissive than the raw catalog the SDK sees.
  // Use that last snapshot for a local wire message without changing the card.
  await run('import("/i18n/es.js").then(() => 0)');
  const late = async g => JSON.parse(await run(`(async () => {
    const { chat, image } = catalogs, lang = LANG;
    try {
      LANG = "es";
      catalogs.chat = chat.map(m => m.id === "t/plain" ? { ...m, unknownMedia: true } : m);
      catalogs.image = image.map(m => m.id === "t/edit" ? { ...m, maxIn: 3 } : m);
      return await inEditor(${JSON.stringify(g)}, "v");
    } finally { LANG = lang; catalogs.chat = chat; catalogs.image = image; }
  })()`));
  const beforeLate = await run("window.byLibrary");
  const oldChat = llm("v", { model: "t/plain", prompt: "describe" }), oldEdit = node("v", "edit", { model: "t/edit", prompt: "edit" });
  for (const [g, why] of [
    [graph([pic, oldChat], "pic.image > v.img1"), /no puede enviar «imagen 1» a t\/plain/],
    [graph([node("s", "aupload", { audio: "data:audio/wav;base64,QUJD" }), oldChat], "s.audio > v.audio"), /no puede enviar «audio» a t\/plain/],
    [graph([pic, oldEdit], "pic.image > v.image", "pic.image > v.image2"), /límite de imágenes de nanoodle para edit es 1.*«imagen 2»/],
  ]) {
    const got = await late(g);
    ok(!got.posts.length && got.status === "error" && why.test(got.note), "the raw list identifies the unusable wire: " + got.note);
  }
  ok(await run("window.byLibrary") === beforeLate, "the editor catches incompatible wires before the SDK runs");
  const valid = await late(graph([pic, oldEdit], "pic.image > v.image"));
  ok(valid.posts.length === 1 && valid.posts[0].imageDataUrl === PIC && await run("window.byLibrary") === beforeLate + 1,
    "the current list permits a valid delegated edit");

  // A result that is there is used again, so its step may keep a model that is gone.
  const again = JSON.parse(await run(`(async () => { applyGraphData(${JSON.stringify(graph([node("x", "image", { model: "t/image", prompt: "a set" }), node("v", "resize", { width: 4 })], "x.image > v.image"))}); await runGroup(["v"]);
    const list = catalogs.image; catalogs.image = list.filter((m) => m.id !== "t/image"); await runGroup(["v"]); catalogs.image = list; return taken(byId("v").el.dataset.status, byId("x").el.dataset.status); })()`));
  ok(again.posts.length === 1 && again.status === "done" && again.note === "done", "a step whose model is gone still hands on the result it has: " + JSON.stringify(again).slice(0, 300));

  // But a result that no longer fits is not made again for a step that can't run. One that fits is shown again.
  const stale = JSON.parse(await run(`(async () => { applyGraphData(${JSON.stringify(graph([llm("w", { prompt: "first" }), node("v", "edit", { model: "t/edit" })], "w.text > v.prompt"))}); await runGroup(["w"]); await runGroup(["v"]); const kept = byId("w").el.dataset.status;
    byId("w").fields.prompt = "other"; await runGroup(["v"]); return taken(kept, byId("w").el.dataset.status); })()`));
  ok(stale.posts.length === 1 && stale.status === "done" && stale.note === "skip", "a paid step with an old result is not paid again for a step that can't run: " + JSON.stringify(stale).slice(0, 300));
  const gone = JSON.parse(await run(`(async () => { applyGraphData(${JSON.stringify(graph([llm("w", { prompt: "first" }), node("v", "image", { model: "t/image" })], "w.text > v.prompt"))}); await runGroup(["v"]);
    const list = catalogs.image; catalogs.image = list.filter((m) => m.id !== "t/image"); byId("w").fields.prompt = "other"; await runGroup(["v"]); catalogs.image = list; return taken(byId("v").el.dataset.status, byId("w").el.dataset.status); })()`));
  ok(gone.posts.length === 2 && gone.status === "error" && gone.note === "skip", "nor for a step whose model is gone, though its old picture is still there: " + JSON.stringify(gone).slice(0, 300));
  const needs = JSON.parse(await run(`(() => { const links = (type, ...ports) => ports.map((port, i) => ({ from: { node: "s" + i, port: "video" }, to: { node: "v", port } })), find = (text) => (id) => id === "v" ? null : text ? { id, type: "text", fields: { text } } : { id, type: "vupload", fields: { video: "data:," } };
    const says = (type, text, ...ports) => missingInput({ id: "v", type, fields: {} }, links(type, ...ports), find(text));
    return JSON.stringify([says("combine", "", "vid", "vid2"), says("combine", "", "vid"), says("resize", "demo-sample.jpg", "image"), says("resize", "a red fox", "image"), says("edit", "demo-sample.jpg", "image")]); })()`));
  ok(!needs[0] && /two clips/.test(needs[1]) && !needs[2] && /https/.test(needs[3]) && /https/.test(needs[4]), "Combine takes its first port under both names, and a step that works here opens a file next to the page: " + JSON.stringify(needs));

  // The card: a typed prompt stays in view while the wire only decides whether the step runs.
  const card = async (g, id) => { await run(`applyGraphData(${JSON.stringify(g)}), 0`); return JSON.parse(await run(`(() => { const w = byId("${id}").el.querySelector('textarea[data-f="prompt"]').parentElement, box = w.querySelector("textarea"), chip = w.querySelector(".wire-chip");
    return JSON.stringify({ typed: !box.hidden && !box.disabled, chip: chip.hidden ? "" : chip.textContent }); })()`)); };
  let c = await card(CASES[1][1], "v");
  ok(c.typed && /Decide only controls whether this step runs\. With nothing typed here, “no” is sent\./.test(c.chip), "the prompt stays open and the card says what the wire does: " + JSON.stringify(c));
  c = await card(CASES[3][1], "v");
  ok(!c.typed && /from Decide/.test(c.chip), "a wire that brings text still takes the field's place: " + JSON.stringify(c));
  for (const what of ["neither does one", "two picture checks"]) {
    c = await card(CASES.find((x) => x[0].startsWith(what))[1], "v");
    ok(c.typed && /only controls whether this step runs/.test(c.chip), `the card shows the prompt that is sent: ${what}: ` + JSON.stringify(c));
  }
  const optional = CASES.find((x) => x[0].startsWith("an optional Text"))[1];
  c = await card(optional, "v");
  ok(c.typed && c.chip === "⚡ Text is empty, so what is set here is used.", "an empty optional Text says so on the next card: " + JSON.stringify(c));
  c = await run(`(() => { const box = byId("o").el.querySelector('[data-f="optional"]'); box.checked = false; box.dispatchEvent(new Event("input", { bubbles: true })); box.dispatchEvent(new Event("change", { bubbles: true })); return byId("v").el.querySelector('textarea[data-f="prompt"]').disabled; })()`);
  ok(c === true, "and the wire takes the field back when the Text is no longer optional");

  // A custom endpoint: the note is on the prompt that the text input stands in for, and the preview shows what is sent.
  const preview = () => run(`byId("v").el.querySelector("[data-ep-req]").textContent`);
  c = await card(CASES.find((x) => x[0].startsWith("an endpoint's text input"))[1], "v");
  ok(c.typed && /Text is empty, so what is set here is used/.test(c.chip) && /"content": "p"/.test(await preview()), "an empty Text leaves the endpoint's prompt open, and in the preview: " + JSON.stringify(c));
  c = await run(`(() => { const box = byId("o").el.querySelector('[data-f="text"]'); box.value = "mine"; box.dispatchEvent(new Event("input", { bubbles: true })); box.dispatchEvent(new Event("change", { bubbles: true })); return byId("v").el.querySelector('textarea[data-f="prompt"]').disabled; })()`);
  ok(c === true && /"content": "<wired text>"/.test(await preview()), "once it is filled in, both show the wire");
  await card(CASES.find((x) => x[0].startsWith("JSON mode"))[1], "v");
  ok(/"text": "yes"/.test(await preview()), "and in JSON mode the bare answer: " + await preview());

  // "run only if" on the card: from its menu, and by dropping a wire on the top of a card. The line says what the step waits for.
  const says = (id) => run(`byId("${id}").el.querySelector(".ifrow").innerText.trim()`), links = () => run(`graph.links.filter((l) => l.to.port === "runIf").map((l) => l.from.node + "." + l.from.port + ">" + l.to.node).join()`);
  await run(`applyGraphData(${JSON.stringify(graph([{ ...node("d", "decide", { model: "t/decide", mode: "yesno", question: "Is it dark?" }), name: "Night" }, { ...ask("e", "Wide?"), y: 600 }, { ...llm("v", { prompt: "typed" }), x: 400 }, { ...node("w", "combine"), x: 800 }]))}); select(byId("v")); undoMuted = false; 0`);
  ok(await run(`getComputedStyle(byId("v").el.querySelector(".ifrow")).height`) === "0px" && !await run(`document.querySelectorAll(".ifport").length`), "a card without such a wire has no row or socket for it");
  await run(`byId("v").el.querySelector(".ifbtn").click(), 0`);
  c = await run(`[...document.querySelectorAll("#quickadd button")].map((b) => b.dataset.act).join() + " " + (document.activeElement.closest("#quickadd") ? "focus" : "")`);
  ok(c === "use:yes:d,use:no:d,use:yes:e,use:no:e,new:compare,new:decide focus", "the menu lists both answers of every yes or no question: " + c);
  await run(`document.querySelector('#quickadd [data-act="use:yes:d"]').click(), 0`);
  ok(await links() === "d.yes>v" && /^runs only if: Night yes/.test(await says("v")) && await run(`byId("d").fields.branch === true && !byId("v").el.querySelector('textarea[data-f="prompt"]').disabled`), "picking one wires it, turns the answers on, and leaves the prompt open: " + await says("v"));
  await run("undo(), 0");
  ok(await links() === "" && await run(`!byId("d").fields.branch`), "one Undo takes both back");
  const spot = async (find) => JSON.parse(await run(`(() => { const r = (${find}).getBoundingClientRect(); return JSON.stringify([r.left + r.width / 2, r.top + r.height / 2]); })()`));
  const press = (type, [x, y]) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  const drag = async (port, to) => { const from = await spot(`document.querySelector('.port[data-node="e"][data-port="${port}"]')`), at = await spot(to); await press("mousePressed", from); await press("mouseMoved", at); const offered = await run(`[...document.querySelectorAll(".ifport.offer")].map((p) => p.dataset.node).sort().join()`); await press("mouseReleased", at); return offered; };
  await run(`{ const w = byId("d"); fitView?.(); } 0`);
  c = await drag("no", `byId("w").el.querySelector("header .ttl")`);
  ok(c === "d,v,w" && await links() === "e.no>w" && /^runs only if: Decide no/.test(await says("w")) && !await run(`document.querySelectorAll(".ifport.offer").length`), `a no dropped on the top of Combine, which has no text input: ${c} ${await links()} ${await says("w")}`);
  await drag("text", `byId("v").el.querySelector("header .ttl")`);
  ok(await links() === "e.no>w", "an ordinary text says nothing about running: " + await links());
  await run(`connect("d", "text", "v", "prompt"); byId("d").fields.branch = true; connect("d", "yes", "w", "runIf"); undoMuted = true; 0`);
  ok(await links() === "e.no>w,d.yes>w" && /^runs only if: Decide no or Night yes/.test(await says("w")), "a second answer joins the first: " + await says("w"));

  await run(`inEditor(${JSON.stringify(graph([pic, ask("d", "yes?"), llm("v", { prompt: "typed" })], "pic.image > d.img1", "d.yes > v.runIf"))}, "v")`);
  c = await run(`(() => { const had = resultStands(byId("v")); removeLink(graph.links.at(-1).id); return [had, resultStands(byId("v")), document.querySelector("#runest").textContent].join(); })()`);
  ok(/^true,true,/.test(c), "taking that wire away leaves the finished result good: " + c);

  // The advanced options are those of the wired model. What is saved for the typed one comes back with it.
  c = JSON.parse(await run(`(() => { applyGraphData(${JSON.stringify(graph([node("m", "text", { text: "t/effort" }), llm("v", SAVED)], "m.text > v.model"))}); const v = byId("v"), seen = [];
    const look = () => seen.push([...v.el.querySelectorAll("[data-lf]")].map((x) => x.dataset.lf === "reasoningEffort" ? x.value + " of " + [...x.options].map((o) => o.value) : x.dataset.lf).join(" "));
    look(); byId("m").fields.text = "t/plain"; refreshModelsPickedBy(byId("m")); look(); removeLink(graph.links[0].id); look(); seen.push(v.fields.reasoningEffort + v.fields.format); return JSON.stringify(seen); })()`));
  ok(c[0] === "temperature default of default,none,high showThinking" && c[1] === "temperature" && /^temperature format medium of .* showThinking$/.test(c[2]) && c[3] === "mediumJSON", "the card's advanced options follow the wired model: " + c.join("; "));

  // Drawn by hand: the second side's wire joins the first, and one Undo takes only that wire away.
  c = JSON.parse(await run(`(async () => { applyGraphData(${JSON.stringify({ ...SIDES, links: SIDES.links.slice(0, 3) })}); undoMuted = false;
    const into = () => graph.links.filter((l) => l.to.node === "v").map((l) => l.from.node).join("+"), chip = () => byId("v").el.querySelector('textarea[data-f="prompt"]').parentElement.querySelector(".wire-chip").textContent, seen = [];
    connect("a", "text", "v", "prompt"); seen.push(into(), chip()); connect("b", "text", "v", "prompt"); seen.push(into(), chip(), String(nodeUnitUsd(byId("v")) > 0)); await runGroup(["v"]); seen.push(byId("v").el.dataset.status, String(window.posts.splice(0).length)); asked.length = 0;
    undo(); seen.push(into()); connect("b", "text", "v", "prompt"); connect("t", "text", "v", "prompt"); seen.push(into()); undoMuted = true; return JSON.stringify(seen); })()`));
  ok(c.join("; ") === "a; ⚡ from LLM; a+b; ⚡ from LLM / LLM; true; done; 2; a; t", "both sides of a Decide can be drawn into one input: " + c.join("; "));

  // Describe changes keeps both sides too, and moves a wire from yes to no.
  const describe = async (g, rows) => {
    await run(`applyGraphData(${JSON.stringify(g)}); window.reply = ${JSON.stringify("```diff\n--- a/noodle-graph.txt\n+++ b/noodle-graph.txt\n@@\n" + rows + "\n```")}; { const box = document.querySelector("#describegoal"); box.value = "change it"; box.dispatchEvent(new Event("input", { bubbles: true })); document.querySelector("#describestatus").textContent = ""; document.querySelector("#describego").click(); } 0`);
    await until(`/[✓⚠]/.test(document.querySelector("#describestatus").textContent)`, 8000);
    return run(`window.reply = null, graph.links.filter((l) => l.to.port === "prompt").map((l) => l.from.node + "." + l.from.port).join() + " " + byId("a").fields.prompt`);
  };
  const first = { ...SIDES, links: SIDES.links.slice(0, 4) }, moved = graph([node("t", "text", { text: "ask" }), ask("d", "yes?"), llm("a", { prompt: "" })], "t.text > d.text", "d.yes > a.prompt");
  c = [await describe(SIDES, '-a.prompt = "side A"\n+a.prompt = "new"'), await describe(first, "+v.prompt <- b.text"), await describe(moved, "+a.prompt <- d.no")];
  ok(c.join("; ") === "a.text,b.text new; a.text,b.text side A; d.no ", "Describe changes: " + c.join("; "));

  // Take away the wire that put one of them on its side: no answer lets the last step run any more, so nothing is paid for.
  // The same with a text that opens one of them: blank, the last step is passed over, and with words both arrive.
  for (const [what, g] of [["two wires that no answer tells apart", ONE_SIDE], ["nor a text still to come", graph([maybe("go"), node("j", "join"), ...PAIR], "o.text > j.a", "j.text > a.runIf", ...JOINED)]]) {
    c = JSON.parse(await run(`inEditor(${JSON.stringify(g)}, "v")`));
    ok(!c.posts.length && !c.asked.length && c.status === "error" && /competing wires for input "prompt"/.test(c.note), what + " stop before paying: " + JSON.stringify(c));
  }
  // Other steps can wait for many more answers than can be tried one by one. steps(i): what each of them switches, and where that goes.
  const many = (steps, ...rest) => { const all = Array.from({ length: 9 }, (_, i) => steps(i)); return graph([...compared("hell"), ...PAIR, ...all.flatMap(([on]) => on)], "t.text > c.text", ...JOINED, ...all.flatMap(([, to]) => to), ...rest); };
  const aside = (i) => [[node("j" + i, "join"), llm("q" + i, { prompt: "aside" })], [`t.text > j${i}.a`, `j${i}.text > q${i}.runIf`]];
  const seen = (i) => [[node("j" + i, "join"), node("q" + i, "image", { model: "t/image", prompt: "seen" })], [`t.text > j${i}.a`, `j${i}.text > q${i}.runIf`, `q${i}.image > v.img${i + 1}`]];
  for (const [what, g, paid] of [["beside the shared input", many(aside, "c.yes > v.runIf"), 0], ["above it", many(seen, "c.yes > v.runIf"), 0], ["and one that can work still runs", many(aside, "c.yes > a.runIf", "c.no > b.runIf"), 11]]) {
    c = JSON.parse(await run(`(async () => { applyGraphData(${JSON.stringify(g)}); await runGroup(graph.nodes.map((n) => n.id)); return JSON.stringify([window.posts.splice(0).length, byId("v").el.dataset.status, byId("v").el.querySelector(".result").textContent]); })()`));
    ok(c[0] === paid && (paid ? c[1] === "done" : /competing wires for input "prompt"/.test(c[2])), "nine more answers " + what + ": " + JSON.stringify(c));
  }

  // The card was drawn before the wire was: the picture saved in the options is still there, and stays out of the request.
  c = JSON.parse(await run(`(async () => { applyGraphData(${JSON.stringify(graph(FACE(node("p", "upload", { image: PIC })), "m.video > v.video"))}); connect("p", "image", "v", "image"); await runGroup(["v"]); return JSON.stringify(window.posts.splice(0)); })()`));
  ok(c.length === 1 && c[0].imageDataUrl === PIC && !("image" in c[0]), "a character wired by hand is the only one sent: " + JSON.stringify(c));

  const routed = CASES.find((x) => x[0].startsWith("an endpoint switched"))[1];
  c = JSON.parse(await run(`(() => { applyGraphData(${JSON.stringify(routed)}); const ports = () => [...byId("e").el.querySelectorAll(".col.out .port")].map((p) => p.dataset.port) + " " + graph.links.length, was = ports();
    const pick = byId("c").el.querySelector("select"); pick.value = pick.options[0].value; pick.dispatchEvent(new Event("change", { bubbles: true })); return JSON.stringify([was, ports()]); })()`));
  ok(c.join() === "image 2,text 2", "the endpoint shows the port of the mode its Choice picks, and keeps the wires of the other: " + c);

  await run(`inEditor(${JSON.stringify(CASES.find((x) => x[0].startsWith("and the card has both"))[1])}, "v")`);
  ok(await run(`[...byId("v").el.querySelectorAll(".result .rtext")].map((x) => x.textContent).join(" | ")`) === MODEL_THINKS + " | the answer", "the card shows the thinking above the answer");

  await open("/play.html", "!!window.NoodleApp?.runGraph");
  await everyRun("player", "inPlayer");
  c = JSON.parse(await run(`(() => { const g = NoodleApp.materialize(${JSON.stringify(graph([ask("d", "yes?"), llm("a", { prompt: "side A" }), llm("b", { prompt: "side B" }), llm("v", { prompt: "typed" })], "d.no > a.runIf", "b.text > v.runIf"))});
    return JSON.stringify([NoodleApp.describeGraph(g), NoodleApp.deriveOutputs(g).map((n) => n.id).join()]); })()`));
  ok(/runs only if Decide says no/.test(c[0]) && c[1] === "a,b,v", "the app's outline names the condition, and a result that only lets a step run is still shown: " + c.join(" "));

  // An app as its visitors see it, mounted on a bare page.
  const app = async (g) => {
    await open("/play.html", "!!window.NoodleApp?.mount");
    await run(`{ document.body.innerHTML = '<div class="run-row"><button id="app-run">Run</button></div><div id="app-status"></div><div id="app-output"></div>'; window.NOODLE_GRAPH = ${JSON.stringify(g)}; NoodleApp.mount(); }`);
    await until(`/\\$/.test(document.querySelector("#app-runcost")?.textContent)`, 15000);
    return run(`document.querySelector("#app-runcost").textContent`);
  };
  const named = (optional) => graph([node("m", "text", { text: "t/dear", optional }), llm("v", { prompt: "typed" })], "m.text > v.model");
  const [plain, dear, cheap] = [await app(named(false)), await app(named(true)), await app(graph([llm("v", { prompt: "typed" })]))];
  ok(plain === dear && dear !== cheap, `an optional Text that names the model sets the price before the first run: ${dear}. Not optional: ${plain}. The typed model: ${cheap}`);
  await app(graph([route("image"), own("e", "chat", "chat"), llm("v", { prompt: "typed" })], "c.text > e.url", "e.text > v.prompt"));
  c = await run(`(async () => { document.querySelector("#app-run").click(); const said = () => document.querySelector("#app-prog").textContent; for (let i = 0; i < 200 && !/Finished|Done/.test(said()); i++) await new Promise((r) => setTimeout(r, 50)); return said(); })()`);
  ok(/1 error/.test(c) && /returned no text/.test(c) && !/✓ Done/.test(c), "an app whose only result went missing says why on the page: " + c);
  // Check the real command after opening the app. A visible button is not
  // enough: Run must be offered, with the same wires in its portable graph.
  const decided = to => graph([pic, ask("d", "yes?"), llm("v", { prompt: "typed" })], "pic.image > d.img1", "d.yes > " + to);
  const song = node("s", "aupload", { audio: "https://t.test/a.mp3" }), movie = node("m", "vupload", { video: "https://t.test/a.mp4" });
  const words = text => node("w", "text", { text }), clip = (type, fields) => node("v", type, { model: "t/jobs", prompt: "a cat", ...fields });
  const numbered = number => graph([node("p", "image", { model: "t/image", prompt: "sky", variations: 2 }), node("v", "resize", { width: 256 })],
    "p.picture" + number + " > v.image");
  for (const [title, g, blocked] of [
    ["a wired prompt", decided("v.prompt")],
    ["run only if", decided("v.runIf")],
    ["a plain clip", graph([words("a cat"), clip("tvideo")], "w.text > v.prompt")],
    ["a second keyframe", graph([movie, pic, clip("vedit", { keyframeTime2: 1 })], "m.video > v.video", "pic.image > v.keyframe2")],
    ["a look picture", graph([movie, pic, clip("vedit", { modelOpts: { mode: "layout-to-render" } })], "m.video > v.video", "pic.image > v.look")],
    ["a middle picture", graph([pic, node("next", "upload", { image: PIC }), clip("ivideo")], "pic.image > v.image", "next.image > v.middle1")],
    ["background music", graph([song, clip("tvideo")], "s.audio > v.background_music")],
    ["shots instead of a prompt", graph([words('[{"prompt":"a cat"}]'), clip("tvideo", { prompt: "" })], "w.text > v.multi_prompt")],
    ["shots alongside a prompt", graph([words('[{"prompt":"a cat"}]'), clip("tvideo", { model: "t/alongside", prompt: "" })], "w.text > v.multi_prompt")],
    ["a picture for Music", graph([pic, node("v", "music", { model: "t/picture", prompt: "rain" })], "pic.image > v.image")],
    ["a clip for Music", graph([movie, node("v", "music", { model: "t/film", prompt: "wind" })], "m.video > v.video")],
    ["a song for separation", graph([song, node("v", "splitsong")], "s.audio > v.audio")],
    ["a video for sound", graph([movie, node("v", "videosound")], "m.video > v.video")],
    ["a voice to clean", graph([song, node("v", "cleanvoice")], "s.audio > v.audio")],
    ["a video background", graph([movie, pic, clip("vedit")], "m.video > v.video", "pic.image > v.background")],
    ["a talking portrait", graph([pic, song, clip("lipsync")], "pic.image > v.image", "s.audio > v.audio")],
    ["a voice sample", graph([song, node("v", "tts", { model: "f5-tts", prompt: "Welcome" })], "s.audio > v.audio")],
    ["a second generated picture", numbered(2)],
    ["a numeric setting", graph([words("0.5"), llm("v", { prompt: "say hello" })], "w.text > v.temperature")],
    ["a named model option", graph([words("high"), node("v", "image", { model: "t/image", prompt: "sky" })], "w.text > v.modelOpts.quality")],
    ["a missing picture port", numbered(100), true],
    ["an input that cannot be conditional", graph([words("yes"), node("v", "text", { text: "input" })], "w.text > v.runIf"), true],
    ["an unknown step", graph([words("hello"), node("v", "future-step")]), true],
  ]) {
    await run(`localStorage.setItem("noodle_app_handoff", ${JSON.stringify(JSON.stringify(g))}), 0`);
    await open("/play.html?form", "document.readyState === 'complete' && document.querySelector('#appframe')?.style.display === ''");
    const hidden = await run('document.getElementById("agentbtn").hidden');
    ok(hidden === !!blocked, `the terminal button with ${title} should be ${blocked ? "hidden" : "shown"}`);
    if (hidden || blocked) continue;
    await run('document.getElementById("agentbtn").click()');
    await until('!!document.getElementById("agentraw").textContent', 15000);
    ok(await run('document.getElementById("agentmode").value') === "inspect", "model workflow starts in Inspect with " + title);
    const disabled = await run(`document.querySelector('#agentmode [value="run"]').disabled`);
    ok(!disabled, `Run is available with ${title}`);
    if (disabled) continue;
    await run(`{ const mode = document.querySelector("#agentmode"); mode.value = "run"; mode.dispatchEvent(new Event("change")); } 0`);
    await until('document.querySelector("#agentraw").textContent.includes(" run ")', 15000);
    const raw = await run('document.querySelector("#agentraw").textContent');
    const fragment = raw.match(/#a=[\w-]+/)?.[0];
    ok(!!fragment, `the command contains a graph with ${title}`);
    if (!fragment) continue;
    const shared = await run(`NanoodleEngine.decodeShareFragment(${JSON.stringify(fragment)}, { salvage: false }).then(({ graph }) => graph)`);
    ok(JSON.stringify(shared.links) === JSON.stringify(g.links), `the command keeps every wire for ${title}`);
    const v = g.nodes.find(n => n.id === "v");
    if (g.links.some(l => l.to.port === "multi_prompt")) {
      ok(raw.includes("YOUR_TEXT") === (v.fields.model === "t/alongside"), `the command asks for text only when required for ${title}`);
    }
    if (g.links.some(l => l.to.port === "background")) {
      ok(raw.includes("=https://example.invalid/image1.png") && raw.includes("=@video1.mp4"), "only the background image needs a public link");
    } else if (["music", "tts", "cleanvoice", "splitsong", "videosound"].includes(v.type) || g.links.some(l => l.to.port === "background_music")) {
      ok(raw.includes("https://example.invalid/") && !raw.includes("=@"), `${title} needs a public link instead of a local file`);
    }
  }
}).catch((e) => ok(false, e.message));

console.log(failed ? `✗ logic-wires: ${failed} of ${passed + failed} failed` : `✓ logic-wires: typed text, wired text and Decide's yes and no reach the request the same way in the editor, the player and both engines (${passed} checks)`);
process.exit(failed ? 1 : 0);
