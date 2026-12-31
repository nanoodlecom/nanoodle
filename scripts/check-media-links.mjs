#!/usr/bin/env node
/**
 * The public link of an Image, Audio or Video input. Which addresses are refused, in the editor's copy and the player's. Then, in the
 * real editor and player: the last one used wins, a link that came with a workflow is not opened before a click or a Run, a picture
 * comes in like an upload, and a video link reaches the model as it is. The browser part is skipped when none is found. No key.
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { chrome, withPage } from "./lib/chrome-page.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ media-links: " + m); } };
const same = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}\n    got:  ${JSON.stringify(a)}\n    want: ${JSON.stringify(b)}`);
const read = (f) => readFileSync(new URL("../" + f, import.meta.url), "utf8"), editor = read("index.html"), player = read("play.html");
const FULL = "Use a full link that starts with https://.", OWN = "Only your own computer or network can open this link. Use a public one.";
const NOFILE = "Couldn’t open a file at this link. Use the address of the file itself, not of a web page.", UNSEEN = "This site doesn’t let the browser show the picture. Models can still open the link.";

for (const [where, html] of [["editor", editor], ["player", player]]) {
  const publicLink = vm.runInNewContext("(" + html.match(/\n *(function publicLink\([\s\S]*?\n *return link\.href;\n *\})/)[1] + ")", { URL, t: (s) => s });
  const says = (v) => { try { return "ok " + publicLink(v); } catch (e) { return e.message; } };
  for (const v of ["https://files.example/a.mp4?sig=a%2Fb&x=1", "https://93.184.216.34/a", "https://172.32.0.1/a", "https://100.128.0.1/a", "https://[2606:4700::1111]/a", "https://localhost.example/a"]) same(says(` ${v} `), "ok " + v, where + " takes it as it is");
  for (const v of ["", "a.mp4", "files.example/a.mp4", "http://files.example/a.mp4", "ftp://files.example/a", "javascript:alert(1)", "data:image/png;base64,AA", "file:///home/me/a.mp4"]) same(says(v), FULL, `${where} asks for a full link instead of "${v}"`);
  for (const h of ["localhost", "localhost:8787", "app.localhost", "127.0.0.1", "127.9.9.9", "2130706433", "0x7f.1", "0.0.0.0", "10.1.2.3", "172.16.0.1", "172.31.255.1", "192.168.1.20:9000", "169.254.169.254", "100.64.0.1", "[::1]", "[::ffff:192.168.1.1]", "[fd00::1]", "[fe80::1]", "nas", "nas.local", "printer.lan", "db.internal", "router.home.arpa", "localhost."])
    same(says(`https://${h}/a.mp4`), OWN, `${where} refuses ${h}`);
  // a share link or an app never carries what the person linked to, just as it never carries their files
  const share = vm.runInNewContext(html.match(/\n(?:const|let) UPLOAD_FIELD = .*/)[0] + "\nvar NODE_TYPES = {}, window = {};\n" + html.match(/\nfunction shareableGraph\([\s\S]*?\n\}/)[0] + "\nshareableGraph");
  same(share({ nodes: [{ id: "a", type: "vupload", fields: { url: "https://files.example/a.mp4", optional: true } }] }).nodes[0].fields, { optional: true, video: "" }, where + ": sharing leaves the link out");
}
for (const s of [FULL, OWN, NOFILE, UNSEEN, "or a public link", "Show the file from {host}", "the wired Image input holds a link — show the file there or run once, then brush"]) ok(inAllLanguages(s), "in every language: " + s);

if (!chrome) console.log("⊘ media-links: no Chrome, so the inputs themselves were not used");
else try { await withPage(stub, browser, FILES()); } catch (e) { ok(false, e.stack); }
console.log(failed ? `✗ check-media-links: ${failed} failed` : `✓ check-media-links: ${passed} checks${chrome ? "" : " (no browser)"}`);
process.exit(failed ? 1 : 0);

function FILES() {
  const cors = { "Access-Control-Allow-Origin": "*" }, picture = '<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1800" viewBox="0 0 40 30"><rect width="20" height="30" fill="red"/></svg>', video = readFileSync(new URL("../examples/practice/2-loop-pixelcut.mp4", import.meta.url));
  return globalThis.files = {
    "https://files.example/open.svg": { body: picture, headers: cors }, "https://files.example/open.svg?later": { body: picture, headers: cors }, "https://files.example/closed.svg": { body: picture },
    "https://files.example/page.html": { body: "<p>not a file</p>", headers: cors }, "https://files.example/clip.mp4": { body: video, headers: cors },
  };
}

function stub() {
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en"); localStorage.setItem("ngpt_key", "offline-key");
  const real = window.fetch; window.sent = [];
  window.fetch = (input, opt) => {   // the models; everything else is answered by the check itself
    const u = new URL(String(input.url || input), location.href), json = (o) => Promise.resolve(new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } }));
    if (u.hostname !== "nano-gpt.com") return real(input, opt);
    if (/\/chat\/completions$/.test(u.pathname)) { window.sent.push(opt.body); return json({ choices: [{ message: { content: "seen" } }] }); }
    if (/\/models$/.test(u.pathname)) return json({ data: [{ id: "t/watch", name: "Watch", capabilities: { video_input: true, vision: true }, architecture: { input_modalities: ["text", "video", "image"], output_modalities: ["text"] } }] });
    return Promise.reject(new TypeError("Failed to fetch"));
  };
}

async function browser({ run, until, open, web }) {
  const at = "https://files.example/", asked = () => { const all = web.splice(0).filter((u) => u.startsWith(at)).map((u) => u.slice(at.length)); return [...new Set(all)].join(); };
  const N = (id, type, y, fields) => ({ id, type, x: type === "llm" ? 700 : 100, y, fields }), L = (a, port, b, to) => ({ id: a + b, from: { node: a, port }, to: { node: b, port: to } });
  const graph = { v: 1, nodes: [
    N("shown", "upload", 0, { url: at + "open.svg" }), N("blocked", "upload", 500, { url: at + "closed.svg" }), N("page", "upload", 1000, { url: at + "page.html" }),
    N("clip", "vupload", 1500, { url: at + "clip.mp4" }), N("home", "vupload", 2000, { url: "https://192.168.1.4/a.mp4" }), N("optional", "aupload", 2500, { optional: true }),
    N("watch", "llm", 1500, { model: "t/watch", prompt: "What happens?" }), N("look", "llm", 0, { model: "t/watch", prompt: "What is it?" }), N("never", "llm", 2000, { model: "t/watch", prompt: "What happens?" }),
  ], links: [L("clip", "video", "watch", "video"), L("shown", "image", "look", "img"), L("blocked", "image", "look", "img2"), L("home", "video", "never", "video")] };
  const ids = JSON.stringify(graph.nodes.map((n) => n.id));
  const look = async (where, results) => {
    const r = await run(results), bodies = await run("sent.splice(0)");
    ok(/^data:image\/(png|webp);base64,/.test(r.shown.value), `${where}: a linked picture comes in like an upload: ${String(r.shown.value).slice(0, 60)} ${r.shown.error}`);
    same(await run(`createImageBitmap(new Blob([Uint8Array.from(atob(${JSON.stringify(String(r.shown.value).split(",")[1] || "")}), (c) => c.charCodeAt(0))])).then((b) => [b.width, b.height])`), [2400, 1800], where + ": at its full size");
    same([r.blocked.value, r.clip.value, r.optional.value], [at + "closed.svg", at + "clip.mp4", ""], where + ": what this page may not read, and a video, go on as a link");
    same([r.page.error, r.home.error], [NOFILE, OWN], where + ": a web page and an address at home are refused");
    ok(bodies.length === 2 && bodies.some((b) => b.includes(at + "clip.mp4")) && bodies.some((b) => b.includes(at + "closed.svg") && b.includes("data:image/")) && !bodies.some((b) => b.includes("192.168")), `${where}: the models get the links, and nothing went out for the address at home: ${bodies.map((b) => b.slice(0, 300))}`);
  };

  await open("/", "typeof catalogs !== 'undefined' && !!byId && !!graph.nodes.length");
  await run(`localStorage.setItem("noodle_demo", "0"); applyGraphData(${JSON.stringify(graph)}), 0`);
  same([asked(), await run(`[...document.querySelectorAll("[data-showlink]")].map((b) => b.innerText).join()`)], ["", "Show the file from files.example,Show the file from files.example,Show the file from files.example,Show the file from files.example,Show the file from 192.168.1.4"], "opening a workflow opens none of its links");
  await run(`document.querySelector('.node [data-showlink]').click(), 0`);
  await until(`!!byId("shown").el.querySelector("[data-uprev] img")`);
  same(asked(), "open.svg", "a click shows that one file");
  for (const engine of ["0", "1"]) for (let round = 1; round < 3; round++) {
    await run(`localStorage.setItem("njs_engine", "${engine}"); runGroup(${ids}, undefined, true).then(() => 0)`);
    await look(`editor, engine ${engine}, run ${round}`, `Object.fromEntries(${ids}.map((id) => { const n = byId(id); return [id, { value: Object.values(n.out || {})[0], error: n.el.dataset.status === "done" ? "" : n.el.querySelector(".result")?.innerText.replace(/^⚠ /, "") }]; }))`);
  }
  { // the last one used wins, and the card shows which
    const type = (id, text) => run(`{ const b = byId("${id}").el.querySelector("[data-link]"); b.value = ${JSON.stringify(text)}; b.dispatchEvent(new Event("change", { bubbles: true })); } 0`);
    const state = (id) => run(`(() => { const n = byId("${id}"), e = n.el, m = e.querySelector("[data-uprev] :is(img,video,audio)"); return [Object.keys(n.fields).sort().join(), e.querySelector("[data-link]").value, m ? m.tagName + " " + m.getAttribute("src").slice(0, 16) : "", e.querySelector("[data-linknote]").textContent]; })()`);
    await run(`applyGraphData({ v: 1, nodes: [], links: [] }); window.pic = "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA="; for (const [id, type, fields] of [["i", "upload", { image: pic, texture: { x: 1 } }], ["v", "vupload", {}]]) window[id] = addNode(type, 0, id === "v" ? 600 : 0, fields).id; 0`);
    const i = await run("i"), v = await run("v");
    await type(i, "https://192.168.1.4/a.png");
    same(await state(i), ["image,texture", "https://192.168.1.4/a.png", "IMG data:image/gif;b", OWN], "a refused link leaves the picture in use");
    await type(i, at + "open.svg"); await until(`!!byId(i).el.querySelector('img[src^="data:image/png"]')`);
    same(await state(i), ["url", at + "open.svg", "IMG data:image/png;b", ""], "a link takes the place of a picture and its texture");
    await run(`byId(i)._setSamplePhoto(pic), 0`);
    same(await state(i), ["image", "", "IMG data:image/gif;b", ""], "and a picture takes the place of the link");
    await type(i, at + "closed.svg"); await until(`/Models can still open/.test(byId(i).el.querySelector("[data-uprev]").innerText)`);
    same(await state(i), ["url", at + "closed.svg", "", ""], "one this page may not read stays in use, and the card says so");
    await type(i, "");
    same([await state(i), await run(`byId(i).el.querySelector("[data-uprev]").innerText.includes("no image yet")`)], [["", "", "", ""], true], "an emptied field is an empty input");
    await type(v, at + "clip.mp4"); await until(`byId(v).el.querySelector("video")?.duration > 1`);
    same(await state(v), ["url", at + "clip.mp4", "VIDEO https://files.ex", ""], "a linked video plays on the card");
    await type(v, at + "gone.mp4"); await until(`!byId(v).el.querySelector("[data-linknote]").hidden`);
    same((await state(v))[3], NOFILE, "one that can't be opened is explained");
    await run(`byId(v)._setSampleMedia("data:video/mp4;base64,AAAA"), 0`);
    same((await state(v)).slice(0, 2), ["video", ""], "a chosen file takes its place");
    await run(`applyGraphData(${JSON.stringify({ v: 1, nodes: [N("i", "upload", 0, { url: at + "open.svg?later" }), { ...N("e", "upload", 600, {}) }, { ...N("p", "inpaint", 0, {}), x: 700 }, { ...N("q", "inpaint", 600, {}), x: 700 }], links: [L("i", "image", "p", "image"), L("e", "image", "q", "image")] })}), 0`);
    const canvas = (id) => run(`byId("${id}").el.querySelector("[data-maskwrap]").innerText`);
    same([await canvas("p"), await canvas("q")], ["the wired Image input holds a link — show the file there or run once, then brush", "the wired Image input is empty — add a photo there and it shows up here, ready to brush"], "Inpaint tells a link that was not opened yet from an empty input");
    await run(`byId("i").el.querySelector("[data-showlink]").click(), 0`); await until(`!!byId("p").el.querySelector("[data-maskwrap] img")`);
  }

  await open("/play.html", "!!window.NoodleApp?.mount");
  const engine = await run(`document.getElementById("njs-engine").textContent`), runtime = await run(`[...document.scripts].map((s) => s.text).find((t) => t.includes("window.NoodleApp = (function") && !t.includes("function bundle("))`);
  const page = (graph) => ({ body: `<!doctype html><html><head><meta charset="utf-8"><title>t</title><script>window.NOODLE_GRAPH = ${JSON.stringify(graph)}</script></head><body><div id="app-inputs"></div><button id="app-run">Run</button><div id="app-msg"></div><div id="app-status"></div><div id="app-output"></div>` + [engine, runtime].map((s) => `<script>\n${s.replace(/<\/script/gi, "<\\/script")}\n</script>`).join("") + `<script>NoodleApp.mount()</script></body></html>` });
  globalThis.files["/app.html"] = page(graph);
  web.length = 0;
  await open("/app.html", `!!document.querySelector("[data-link]")`);
  same([asked(), await run(`[...document.querySelectorAll(".file-prev")].map((p) => p.textContent.trim()).join()`)], ["", "files.example,files.example,files.example,files.example,192.168.1.4,Choose an audio file."], "an app names the site of its links and opens none");
  const seen = `(async () => { const g = NoodleApp.materialize(NOODLE_GRAPH), out = {}, bad = {}; await NoodleApp.runGraph(g, { onStatus: (id, s, m) => { if (s === "error") bad[id] = m; }, onResult: (n) => { out[n.id] = n.out; } }).catch((e) => { bad.run = e.message; }); return Object.fromEntries(${ids}.map((id) => [id, { value: Object.values(out[id] || {})[0], error: bad[id] || "" }])); })()`;
  for (const on of ["0", "1"]) for (let round = 1; round < 3; round++) { await run(`localStorage.setItem("njs_engine", "${on}"), 0`); await look(`player, engine ${on}, run ${round}`, seen); }
  { // the form of an app
    const form = (n) => run(`(() => { const b = document.querySelectorAll("[data-link]")[${n}].closest(".imgin"), m = b.querySelector(".file-prev :is(img,video)"); return [b.querySelector("[data-link]").value, m ? m.tagName + " " + m.getAttribute("src").slice(0, 16) : b.querySelector(".file-prev").innerText, b.querySelector("[data-linknote]").textContent]; })()`);
    const type = (n, text) => run(`{ const b = document.querySelectorAll("[data-link]")[${n}]; b.value = ${JSON.stringify(text)}; b.dispatchEvent(new Event("change", { bubbles: true })); } 0`);
    const choose = (n, name, mime) => run(`{ const f = document.querySelectorAll("[data-link]")[${n}].closest(".imgin").querySelector('input[type="file"]'), d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob("R0lGODlhAQABAAAAACwAAAAAAQABAAA="), (c) => c.charCodeAt(0))], "${name}", { type: "${mime}" })); f.files = d.files; f.dispatchEvent(new Event("change", { bubbles: true })); } 0`);
    await choose(0, "a.gif", "image/gif"); await until(`document.querySelectorAll(".file-prev")[0].querySelector("img")`);
    same((await form(0)).slice(0, 1), [""], "a chosen file takes the place of the app's link");
    await type(0, "http://localhost/a.png");
    same((await form(0))[2] + (await form(0))[1].slice(0, 9), FULL + "IMG data:", "a refused link leaves the file in use");
    await type(0, at + "open.svg"); await until(`document.querySelector('.file-prev img[src^="data:image/png"]')`);
    ok(await run(`document.querySelector('.imgin input[type="file"]').files.length === 0`), "a link takes the place of the file");
    await type(3, at + "gone.mp4"); await until(`!document.querySelectorAll("[data-linknote]")[3].hidden`);
    same(await form(3), [at + "gone.mp4", "VIDEO https://files.ex", NOFILE], "a link that can't be opened is explained");
    await type(3, "");
    same(await form(3), ["", "Choose a video.", ""], "and an emptied one asks for a file again");
  }
}
