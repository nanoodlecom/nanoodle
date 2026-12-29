#!/usr/bin/env node
/**
 * The texture maker: the studio that the Image input card opens, and the recipe a card keeps so a shared workflow can
 * draw its picture again. The first part reads index.html and always runs. The second part drives the real editor with its real security headers in Chromium, without a graphics card, and is skipped when
 * no browser is found. No key, no paid call: every outside address is blocked.
 * The end of the second part tests vendor/texture itself in that page: WebGL2 (in Chromium's software renderer)
 * against JavaScript, Stop, dispose, a failing graphics card, a browser that is too old, and the shelf pictures.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { editorSource as SRC, editorVM } from "./lib/editor-vm.mjs";
import { CELL, COLUMNS, DRAWN, shelfCells } from "./draw-texture-shelf.mjs";
import { drawRows, shrink } from "./texture-sheet.mjs";
import { isEnd, shelves } from "../vendor/texture/texture.mjs";
const SHELF = shelves[2].materials;
import { inAllLanguages, langMaps } from "./lib/editor-i18n.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ texture-card: " + m); } };
const between = (a, b) => { const i = SRC.indexOf(a), j = SRC.indexOf(b, i); if (i < 0 || j < 0) throw new Error("Missing " + a); return SRC.slice(i, j); };

// ---- the source ----------------------------------------------------------------------
const maker = between("/* ---------- Texture maker", "\nfunction droppedFileKind(");
ok(SRC.split("vendor/texture/texture.mjs").length === 2 && maker.includes("vendor/texture/texture.mjs"), "the module is named in one place, the function behind the Texture button");
const wording = [...maker.matchAll(/\bt\("([^"]+)"/g), ...maker.matchAll(/"([A-Z][^"]*(?:…|\.|again))"/g)].map((m) => m[1]);
ok(wording.length > 20, "found the maker's wording");
const [, desc, kw] = SRC.match(/title:"Image input", desc:"([^"]+)"[^\n]*\n\s*kw:"([^"]+)"/), upload = { title: "Image input", desc, kw };
for (const s of new Set([...wording, ...Object.values(shelves).flatMap((x) => x.materials.map((m) => m.name)), "Texture", "Texture maker", "Surprise me", "Close-up", "Medium", "Wide", "Drawing the shared texture…"]))
  ok(inAllLanguages(s), "not in all five languages: " + s);
ok(/\.txshelf\{[^}]*grid-auto-rows:max-content/.test(SRC), "Firefox needs explicit row heights, or the materials overlap");
{
  const { addMatchRank } = editorVM(["addMatchRank"], { LANG: "de", i18nLookup: (s) => s === upload.kw ? langMaps.de.get(s) : null });
  ok(["texture", "pattern", "brick", "wood", "ziegel", "holz", "textur"].every((q) => addMatchRank(upload, q) === 2), "Add node finds the texture maker by what it makes, in the user's language too");
  ok(inAllLanguages(upload.kw) && inAllLanguages(upload.desc), "the card's description and search words are in all five languages");
}
ok(!/\bGAN\b|ParticleGAN|neural|network/i.test(wording.join(" ")), "plain words in the interface");
{ // the recipe a card carries is untrusted: it arrives in shared links and files
  const { textureRecipe } = editorVM(["textureRecipe"]);
  const good = { v: 1, a: 50, b: -1, mix: 0.5, seed: 1, size: 256 };
  ok(JSON.stringify(textureRecipe({ ...good, extra: "x" })) === JSON.stringify(good), "a recipe keeps only its six values");
  ok(textureRecipe({ ...good, b: 1023, mix: 0, size: 1024, seed: 4294967295 }), "the ends of each range are accepted");
  const bad = [null, "x", 7, {}, [], { ...good, v: 2 }, { ...good, v: 3 }, { ...good, v: 4 }, { ...good, a: -1 }, { ...good, a: 1024 }, { ...good, a: "50" }, { ...good, b: 1.5 }, { ...good, b: undefined },
    { ...good, mix: 2 }, { ...good, mix: "0.5" }, { ...good, mix: NaN }, { ...good, seed: -1 }, { ...good, seed: 1.5 }, { ...good, seed: 2 ** 32 }, { ...good, size: 1040 }, { ...good, size: "256" }, { ...good, size: 1e9 }];
  ok(bad.every((r) => textureRecipe(r) === null), "anything else is refused: " + bad.filter((r) => textureRecipe(r) !== null).map((r) => JSON.stringify(r)).join(" "));
  ok(textureRecipe({ ...good, a: 50, b: 50 }).b === -1, "a material is never blended with itself, whatever a link says");
  const code = "EuD_7ATuBPrt-_H39eMTAu4M9fvxHvYc-R_8-iPl-PI", two = { v: 2, a: code, b: 906, pattern: 0.2, surface: 0.9, wear: 2, seed: 1, size: 512 };
  ok(JSON.stringify(textureRecipe({ ...two, extra: "x" })) === JSON.stringify(two), "a v:2 recipe keeps only its eight values");
  ok(textureRecipe({ ...two, a: 0, b: -1, pattern: 0, surface: 1, wear: 0 }) && textureRecipe({ ...two, b: code, wear: 3 }).b === -1, "v:2 ends are rows or codes");
  ok(JSON.stringify(textureRecipe({ ...two, v: 3, extra: "x" })) === JSON.stringify({ ...two, v: 3 }) && textureRecipe({ ...two, v: 3, a: "x" }) === null, "a v:3 recipe, of the second network, holds the same");
  const worse = [{ ...two, a: -1 }, { ...two, a: code.slice(1) }, { ...two, a: code + "A" }, { ...two, a: code.slice(0, 42) + "B" }, { ...two, a: [code] }, { ...two, b: "x" }, { ...two, b: undefined },
    { ...two, pattern: -0.1 }, { ...two, surface: 1.1 }, { ...two, surface: "1" }, { ...two, pattern: undefined }, { ...two, wear: 3.1 }, { ...two, wear: -1 }, { ...two, wear: null }, { ...two, seed: -1 }, { ...two, size: 300 }, { ...two, v: "2" }, { ...two, v: 4 }];
  ok(worse.every((r) => textureRecipe(r) === null), "and anything else is refused: " + worse.filter((r) => textureRecipe(r) !== null).map((r) => JSON.stringify(r)).join(" "));
  const ends = [0, 50, 1023, 1024, -1, 1.5, "50", code, code.slice(0, 42) + "w", code.slice(0, 42) + "-", "=".repeat(43), null];
  ok(ends.every((e) => !!textureRecipe({ ...two, a: e, b: -1 }) === isEnd(e)), "the editor and vendor/texture agree on what a material is");
}
{ // the studio saves v:3, keeps an older texture as v:1 or v:2, and reads kept finds as strangers' data
  let stored = null;
  const { textureChosen, textureRecipeOf, textureFinds, storeTextureFinds } = editorVM(["textureRecipe", "textureChosen", "textureRecipeOf", "textureSame", "textureFinds", "storeTextureFinds"],
    { localStorage: { getItem: () => stored, setItem: () => { throw new Error("full"); } }, textureOrigins: new Map() }, 'const TEXTURE_FINDS = "f", TEXTURE_FIND_CAP = 60;' + SRC.match(/\nconst textureNet = .*/)[0]);
  const old = { v: 1, a: 50, b: 906, mix: 0.3, seed: 4, size: 512 };
  ok(JSON.stringify(textureRecipeOf(textureChosen(old))) === JSON.stringify(old), "a v:1 recipe goes through the studio unchanged");
  ok([{ pattern: 0.3, surface: 0.4 }, { wear: 1.5 }, { a: "A".repeat(43) }].every((p) => textureRecipeOf({ ...textureChosen(old), ...p }).v === 2), "a split, wear or a bred material make it v:2");
  const three = { v: 3, a: 491, b: -1, pattern: 0.5, surface: 0.5, wear: 1, seed: 4, size: 512 };
  ok(JSON.stringify(textureRecipeOf(textureChosen(three))) === JSON.stringify(three) && textureRecipeOf({ ...textureChosen(three), b: 520, wear: 2 }).v === 3, "a texture of the second network stays v:3, whatever is used");
  const t = "data:image/jpeg;base64,AAAA";
  for (const junk of ["{{{", "7", "null", '"x"', "{}", "[1,null,{}]", JSON.stringify([{ r: old }, { r: old, t: "javascript:1" }, { r: old, t: t + '")' }, { r: { ...old, a: -1 }, t }, { r: old, t: t + "A".repeat(50000) }])]) {
    stored = junk; ok(textureFinds().length === 0, "rubbish in storage is ignored: " + junk.slice(0, 40));
  }
  stored = JSON.stringify([...Array.from({ length: 90 }, (_, seed) => ({ r: { ...old, seed }, t, of: ["x", 99999] })), { r: { ...old, seed: 0 }, t }]);
  ok(textureFinds().length === 60 && textureFinds()[0].of.join() === ",", "never more than 60 finds, and only known values of each");
  ok(storeTextureFinds([]) === false, "a full or blocked storage is reported, not thrown");
}

// ---- the editor ------------------------------------------------------------------------
const chrome = process.env.NANOODLE_CHROMIUM || process.env.NANOODLE_CHROME ||
  ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => existsSync(p));
if (!chrome) console.log("⊘ texture-card: no Chrome, so only the source was checked");
else await browser();
console.log(failed ? `✗ check-texture-card: ${failed} failed` : `✓ check-texture-card: ${passed} checks${chrome ? "" : " (source only)"}`);
process.exit(failed ? 1 : 0);

async function browser() {
  const root = resolve(import.meta.dirname, ".."), hits = [], broken = new Set();
  let held = null;                                        // a download of the weights that the test lets through later
  const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
  const csp = readFileSync(join(root, "_headers"), "utf8").match(/\n\/index\.html\n\s+Content-Security-Policy: (.+)/)[1];
  // A changed copy of the module, served under its own address: a graphics card that fails at 160 and 528 px only.
  const source = readFileSync(join(root, "vendor/texture/texture.mjs"), "utf8"), mark = "const total = workFor(H, W), big = H * W >= 1024;";
  ok(source.split(mark).length === 2, "found the line where the graphics failure is put in");
  const changed = { "?fault": source.replace(mark, mark + ' if (H === 10 || H === 33) throw new Error("Graphics error 1285");') };
  let hold = null; // while set, the weights are not sent
  const fresh = shelfCells(); fresh.catch(() => {}); // drawn here while the browser works
  const server = createServer(async (req, res) => {
    const { pathname: path, search } = new URL(req.url, "http://x"), file = resolve(root, "." + (path === "/" ? "/index.html" : path));
    hits.push(path);
    if (held && path.endsWith("/texture-net-2.json")) await held;
    if (broken.has(path) || !file.startsWith(root + sep) || path === "/sw.js") return res.writeHead(503).end();
    if (/^\/vendor\/texture\/texture-net(-2)?\.json$/.test(path)) await hold;
    try { const body = path === "/vendor/texture/texture.mjs" && changed[search] || readFileSync(file); res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", "Cache-Control": "no-store", "Content-Security-Policy": csp }); res.end(body); }
    catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = "http://localhost:" + server.address().port, profile = mkdtempSync(join(tmpdir(), "nanoodle-texture-card-"));
  const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--password-store=basic", "--use-mock-keychain",
    "--window-size=1366,900", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  let socket;
  try {
    const port = await new Promise((yes, no) => {
      let log = ""; const timer = setTimeout(() => no(new Error("Chrome did not start")), 60000);
      proc.once("error", no); proc.once("exit", () => no(new Error("Chrome exited: " + log.slice(-500))));
      proc.stderr.on("data", (d) => { log += d; const m = log.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/); if (m) { clearTimeout(timer); yes(m[1]); } });
    });
    socket = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page").webSocketDebuggerUrl);
    await new Promise((yes, no) => { socket.addEventListener("open", yes); socket.addEventListener("error", no); });
    let seq = 0; const waiting = new Map(), problems = [];
    socket.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
      if (m.method === "Runtime.exceptionThrown") problems.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    });
    const send = (method, params = {}) => new Promise((r) => { waiting.set(++seq, r); socket.send(JSON.stringify({ id: seq, method, params })); });
    const run = async (expression) => {
      const { result: r, error } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (error || r.exceptionDetails) throw new Error((error?.message || r.exceptionDetails.exception?.description || r.exceptionDetails.text) + "\n" + expression);
      return r.result.value;
    };
    const until = async (expression, ms = 60000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await run(expression).catch((e) => { if (!/navigated|context/i.test(e.message)) throw e; })) return; await new Promise((r) => setTimeout(r, 50)); } throw new Error("Timed out: " + expression); };
    const click = (sel) => run(`document.querySelector(${JSON.stringify(sel)}).click()`), tx = (k) => `#texstudio [data-tx=${k}]`, press = (k) => click(tx(k));
    const radio = (name) => click(`#texstudio .txshelf [aria-label="${name}"]`), scale = (v) => click(`#texstudio [data-tx=scale][value="${v}"]`);
    const slide = (v) => run(`{ const s = document.querySelector('${tx("mix")}'); s.value = "${v}"; s.dispatchEvent(new Event("input", {bubbles:true})); s.dispatchEvent(new Event("change", {bubbles:true})); }`);
    const q = (sel, what = "textContent") => run(`document.querySelector(${JSON.stringify("#texstudio " + sel)})?.${what}`), name = () => q(".txname");
    const drawn = "!!document.querySelector('#texstudio [data-tx=use]:not(:disabled)')", tex = "[data-id=n1] [data-up=tex]", state = () => run(`({ undo:undoStack.length, open:!!textureMaker, shown:!!document.querySelector("#texstudio:modal"), graph:JSON.stringify(serializeGraph().nodes), image:byId("n1")?.fields.image||"", recipe:JSON.stringify(byId("n1")?.fields.texture)||"" })`);
    const workers = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "worker").length;
    const idle = async () => { for (let i = 0; i < 60; i++) { if (!await workers()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
    const busy = () => until("document.querySelector('#texstudio progress:not([hidden])')?.value>0");
    const key = async (k, code, vk, modifiers = 0) => { await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers, ...(k === "Enter" ? { text: "\r" } : {}) }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers }); };
    const GRAPH = `{v:1,nodes:[{id:"n1",type:"upload",x:40,y:40,fields:{}},{id:"n2",type:"edit",x:400,y:40,fields:{}}],links:[{id:"l1",from:{node:"n1",port:"image"},to:{node:"n2",port:"image"}}],nid:3,lid:2}`;
    // Mean difference between two pictures at 64 px, and the step across the wrap edge compared with the steps inside.
    const PIXELS = `const px = async (src, w, h) => { const i = typeof src === "string" ? await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src; }) : src; const c = document.createElement("canvas"); c.width = w || i.width; c.height = h || i.height; const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(i, 0, 0, c.width, c.height); return { d: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height }; };`;
    const apart = (a, b) => run(`(async () => { ${PIXELS} const A = (await px(${a}, 64, 64)).d, B = (await px(${b}, 64, 64)).d; let s = 0; for (let i = 0; i < A.length; i++) s += Math.abs(A[i] - B[i]); return s / A.length; })()`);
    // Shifted by half before it is enlarged, a picture has its wrap edge in the middle. Shifted back, both must be alike.
    // Steps across the edge tell less: a joint between two bricks may well lie on it.
    const edge = (src) => run(`(async () => { ${PIXELS} const T = await loadTextureModule(2), c = await T.render({ net:2, particle:831, seed:1, size:256 }), half = textureCanvas(256), g = half.getContext("2d");
      for (const x of [-128, 128]) for (const y of [-128, 128]) g.drawImage(c, x, y);
      const a = (await px(${src})).d, b = (await px(textureEnlarge(half))).d; let worst = 0;
      for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(a[(y * 512 + x) * 4 + k] - b[((y + 256) % 512 * 512 + (x + 256) % 512) * 4 + k]));
      return worst; })()`);

    await send("Runtime.enable"); await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `try{ localStorage.setItem("noodle_hint_dismissed","1"); localStorage.setItem("noodle_lang","en"); }catch(e){} window.__csp=[]; document.addEventListener("securitypolicyviolation",e=>__csp.push(e.violatedDirective+" "+e.blockedURI)); window.__files=[]; { const real = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function(){ if(this.download) __files.push([this.download, this.href]); else real.call(this); }; }` });
    await send("Page.navigate", { url: origin + "/index.html" });
    await until("document.readyState==='complete' && typeof appWorkspaceReady!=='undefined' && appWorkspaceReady && !wsRestorePending");
    await run(`applyGraphData(${GRAPH})`);
    const start = await state();
    ok(!hits.some((h) => h.includes("/vendor/texture/")), "nothing is fetched before the maker is opened");

    // The studio opens at once with every material as a picture, even when the big download fails.
    broken.add("/vendor/texture/texture-net-2.json");
    await run(`document.querySelector(${JSON.stringify(tex)}).focus()`); await click(tex);
    ok((await state()).shown, "the Texture button opens a modal dialog");
    await until("document.querySelector('#texstudio [data-tx=halt]')?.textContent==='Try again' && document.querySelector('#texstudio [data-tx=halt]').offsetParent!==null");
    ok(await run(`(()=>{ const s = [...document.querySelectorAll('#texstudio .txshelf button')]; return s.length === 24 && s.every((b,i)=>/shelf-2\\.webp/.test(getComputedStyle(b.firstElementChild).backgroundImage)) && new Set(s.map(b=>getComputedStyle(b.firstElementChild).backgroundPosition)).size === 24 && s[0].getAttribute('aria-checked')==='true'; })()`), "24 pictures from the sprite, the default one selected, before the network is there");
    ok(await run(`(()=>{ const s = [...document.querySelectorAll('#texstudio .txshelf button')].map(b=>b.getBoundingClientRect()); return s.every((a,i)=>a.width>=44 && s.every((b,j)=>i===j || a.right<=b.left+1 || b.right<=a.left+1 || a.bottom<=b.top+1 || b.bottom<=a.top+1)); })()`), "no two materials cover each other");
    ok(await name() === "Red brick" && await run(`document.querySelector('${tx("use")}').disabled && document.querySelector('${tx("png")}').disabled && /connection/.test(document.querySelector('#texstudio .txbusy').textContent) && /connection/.test(document.querySelector('${tx("say")}').textContent)`), "a failed download is explained and announced, keeps the name, and nothing can be used");
    broken.clear();
    await press("halt"); await until(drawn);

    // Close-up is drawn at 256, kept at 512, and the preview is that whole picture.
    ok(await q("[data-tx=scale]:checked", "value") === "256" && /512 × 512/.test(await q("[data-tx=px]")), "Close-up is the default and is kept at 512 px");
    ok(await run(`(()=>{ const v = document.querySelector('#texstudio .txview'), c = v.querySelector('canvas'); return c.width === Math.min(512, Math.round(v.clientWidth*devicePixelRatio)) && v.clientWidth >= 380; })()`), "a big preview of the whole picture");
    await press("repeat"); ok(await run(`(async()=>{ const c = document.querySelector('#texstudio .txview canvas'), g = c.getContext('2d'), h = c.width/2|0, a = g.getImageData(0,0,h,h).data, b = g.getImageData(c.width-h,c.height-h,h,h).data; let s=0; for(let i=0;i<a.length;i++) s+=Math.abs(a[i]-b[i]); return s/a.length < 8; })()`) && await q("[data-tx=repeat]", "ariaPressed") === "true", "Repeat shows the picture 2 × 2"); await press("repeat");
    await click("#texstudio .txview canvas");
    ok(await run(`(()=>{ const v = document.querySelector('#texstudio .txview'), c = v.querySelector('canvas'); return c.width === 512 && c.getBoundingClientRect().width === 512 && v.scrollWidth > v.clientWidth; })()`), "a click on the picture shows it 1:1, and it scrolls");
    await press("zoom"); ok(await run(`document.querySelector('#texstudio .txview').scrollWidth <= document.querySelector('#texstudio .txview').clientWidth`), "and back");
    const seen = await run(`document.querySelector('#texstudio .txview canvas').toDataURL()`);
    await press("png");
    const seam = await edge("__files.at(-1)[1]");
    ok(await run(`__files.at(-1)[0] === "red-brick-seed1.png"`) && seam <= 2, `the enlarged close-up still wraps: ${seam} of 255 off at worst`);

    // Nothing changed means no step to go back over.
    await radio("Red brick");
    ok(await q("[data-tx=back]", "disabled") === true && await run(drawn), "picking the selected material again adds no history step");

    // Blending: a second material from the same shelf, named on the slider.
    await press("blend");
    ok(await run(`document.querySelector('#texstudio .txshelf [aria-label="Red brick"]').disabled`) && await run(drawn) && await q("[data-tx=back]", "disabled") === true, "the base material cannot be its own partner");
    await run(`document.querySelector('#texstudio .txshelf [tabindex="0"]').focus()`);
    const at = () => run("[...document.querySelectorAll('#texstudio .txshelf button')].indexOf(document.activeElement)");
    await key("Home", "Home", 36);
    ok(await at() === 1, "Home passes over the taken first material and stops at the next one, not the last: " + await at());
    await radio("White tiles"); await run(`document.querySelector('#texstudio .txshelf [aria-label="White tiles"]').focus()`); await key("ArrowUp", "ArrowUp", 38);
    ok(await at() === 18, "Up over the taken material goes one more row up, in the same column: " + await at());
    await press("unblend"); await press("blend"); await radio("Blue tiles"); await until(drawn);
    await slide(30); await until(drawn);
    ok(await q("[data-tx=mix]", "getAttribute('aria-valuetext')") === "30% Blue tiles" && await q(".txvalue") === "30% Blue tiles", "the slider says how much of what, to eyes and to screen readers");
    const tall = () => run("$('texstudio').offsetHeight"), height = await tall(), shortName = await name();
    await run("document.querySelector('#texstudio .txname').textContent = 'Roter Backstein + Moosiges Kopfsteinpflaster auf zwei Zeilen'");
    ok(await tall() === height, "a name that wraps does not move the dialog: " + height + " to " + await tall());
    await run(`document.querySelector('#texstudio .txname').textContent = ${JSON.stringify(shortName)}`);
    ok(await name() === "Red brick + Blue tiles" && await run(`[...document.querySelectorAll('#texstudio [data-tx^=slot]')].every(b=>/shelf-2\\.webp/.test(getComputedStyle(b.firstElementChild).backgroundImage))`), "both materials stand at the ends of the slider");
    await press("png");
    ok(await run(`__files.at(-1)[0]==="red-brick-30-blue-tiles-seed1.png" && __files.at(-1)[1].startsWith("data:image/png")`), "Download PNG is named after the material and seed");
    await press("surprise"); await until(drawn);
    // The shelf and Surprise me change the end of the blend that is marked, here the second.
    ok(/^Red brick \+ (Surprise #\d+|(?!Blue tiles)[A-Z][a-z ]+)$/.test(await name()), "a surprise has a name of its own: " + await name());
    await press("back"); await until(drawn);
    ok(await name() === "Red brick + Blue tiles", "Go back returns to the last choice");
    await slide(31); await slide(32); await until(drawn); await press("back"); await until(drawn);
    ok(await q("[data-tx=mix]", "value") === "30", "one Go back undoes a whole run of the slider");
    await press("unblend"); await until(drawn);
    ok(await name() === "Red brick" && await run("!document.querySelector('#texstudio [data-tx=mix]').offsetParent"), "blending is easy to turn off");
    await press("vary"); await until(drawn);
    ok(await name() === "Red brick" && await apart(JSON.stringify(seen), `document.querySelector('#texstudio .txview canvas')`) > 2, "New variation keeps the material and changes the picture");
    await press("back"); await until(drawn);
    let now = await state();
    ok(now.undo === start.undo && now.graph === start.graph, "trying things out adds no undo step and changes no field");

    // Stop keeps the name, the picture on screen and the choice that made it.
    await scale(1024); await busy();
    ok(await q("[data-tx=say]") === "Drawing…", "a slow drawing is announced");
    const before = await q(".txname");
    ok(before === "Red brick", "the name stays while drawing"); await press("halt");
    ok(await run(drawn) && await name() === "Red brick" && await q("[data-tx=say]") === "Stopped" && await q("[data-tx=scale]:checked", "value") === "256" && /512 × 512/.test(await q("[data-tx=px]")), "Stop returns to the picture on screen and never renames it");
    await press("close"); await click(tex); await until(drawn);   // a fresh opening has no history
    await scale(1024); await busy(); await press("halt");
    ok(await q("[data-tx=back]", "disabled") === true, "a stopped choice leaves no step to go back over");

    // Walking the shelf with the arrows is one step, and a Go back that is stopped is not lost.
    await run(`document.querySelector('#texstudio .txshelf [aria-checked=true]').focus()`);
    for (const k of [1, 2, 3]) await key("ArrowRight", "ArrowRight", 39);
    await until(drawn); ok(await name() === "Mossy cobbles", "three steps along the shelf");
    await press("back"); await until(drawn);
    ok(await name() === "Red brick" && await q("[data-tx=back]", "disabled") === true, "one Go back undoes a whole walk along the shelf");
    await run(`document.querySelector('#texstudio .txshelf [aria-checked=true]').focus()`);
    await key("ArrowRight", "ArrowRight", 39); await key("ArrowLeft", "ArrowLeft", 37); await until(drawn);
    ok(await name() === "Red brick" && await q("[data-tx=back]", "disabled") === true, "a walk that ends where it began adds no step");
    await scale(512); await until(drawn); await scale(256); await until(drawn); await press("back"); await busy(); await press("halt");
    ok(await q("[data-tx=scale]:checked", "value") === "256", "a stopped Go back stays where it was");
    await press("back"); await until(drawn);
    ok(await q("[data-tx=scale]:checked", "value") === "512", "and can be asked for again");

    // Without a graphics card a new choice is shown close up first. Stopping the full picture keeps the chosen scale.
    await radio("Grass");
    await until("/close-up first/.test(document.querySelector('#texstudio .txbusy span').textContent)");
    ok(await run(`document.querySelector('#texstudio .txview canvas').getAttribute('aria-label') === "Grass" && document.querySelector('${tx("use")}').disabled`), "the close-up is on show while the full picture is drawn");
    await press("halt");
    ok(await q("[data-tx=scale]:checked", "value") === "512" && await name() === "Grass" && await run(`document.querySelector('${tx("use")}').disabled`) && await q("[data-tx=halt]") === "Try again" && await q(".txbusy span") === "Stopped", "stopping after the close-up keeps the chosen scale, and offers to try again");
    await press("back"); await until(drawn); await press("back"); await until(drawn);
    ok(await name() === "Red brick" && await q("[data-tx=scale]:checked", "value") === "256", "back to the start");

    // The canvas behind a modal studio cannot run.
    await run(`window.__ran = 0; { const real = runAll; runAll = (...a) => { __ran++; }; window.__realRun = real; }`);
    await run(`document.querySelector('${tx("vary")}').focus()`); await key("Enter", "Enter", 13, 2);
    ok(await run("__ran === 0 && runningNodes.size === 0") && (await state()).shown, "Ctrl+Enter does not run the workflow behind the studio");
    await run("runAll = __realRun"); await until(drawn);

    // Keyboard: arrows walk the shelf by rows and columns, Escape cancels and gives the focus back.
    await run(`document.querySelector('#texstudio .txshelf [aria-checked=true]').focus()`); await key("ArrowDown", "ArrowDown", 40);
    ok(await run("[...document.querySelectorAll('#texstudio .txshelf button')].indexOf(document.activeElement)") === 6 && await name() !== null, "Down moves one row");
    await key("Escape", "Escape", 27); now = await state();
    ok(!now.open && !now.shown && now.image === "" && now.graph === start.graph && await run(`document.activeElement === document.querySelector(${JSON.stringify(tex)})`), "Escape cancels and returns the focus");
    ok(await idle(), "closing ends the worker");
    await click(tex); await press("close"); now = await state();
    ok(!now.open && now.graph === start.graph && await run("!!document.querySelector('[data-id=n1] .empt')"), "Cancel leaves an empty input that the app will ask for");

    // Use this is one ordinary upload, plus the small recipe.
    await click(tex); await radio("Red brick"); await until(drawn);
    const preview = await run(`document.querySelector('#texstudio .txview canvas').toDataURL()`);
    await press("use"); now = await state();
    const kept = now.image, recipe = now.recipe;
    ok(/^data:image\/jpeg;base64,/.test(kept) && kept.length < 250_000, `the texture is stored as a JPEG (${kept.length} characters)`);
    ok(await apart(JSON.stringify(preview), JSON.stringify(kept)) < 4, "what is stored is what the preview showed");
    ok(/^\{"v":3,"a":831,"b":-1,"pattern":0\.3,"surface":0\.3,"wear":1,"seed":\d+,"size":256\}$/.test(recipe), "the card keeps the recipe: " + recipe);
    ok(now.undo === start.undo + 1 && !now.open, "Use this is one undo step and closes the maker");
    ok(await run(`JSON.stringify(shareableGraph())`) === await run(`(()=>{ const g=serializeGraph(); g.nodes[0]={...g.nodes[0],fields:{...g.nodes[0].fields,image:""}}; return JSON.stringify(g); })()`) && await run(`shareableGraph().nodes[0].fields.texture.a === 831`), "a share link leaves the picture out and keeps the recipe");
    await run("undo()"); now = await state(); ok(now.image === "" && now.recipe === "", "Undo empties the card again");
    await run("redo()"); ok((await state()).image === kept && (await state()).recipe === recipe, "Redo brings the picture and its recipe back");
    await idle();

    // A shared workflow arrives without the picture. The editor draws it again, and that is not an edit.
    await run(`window.__shared = JSON.parse(JSON.stringify(shareableGraph()))`);
    await run(`applyGraphData(${GRAPH})`); broken.add("/vendor/texture/texture-net-2.json");
    await run(`window.__saves = 0; { const real = save; save = (...a) => { __saves++; return real(...a); }; }`);
    await run(`window.__g = ${GRAPH}; __g.nodes[0].fields = { image:"", texture:${recipe} }; applyGraphData(__g)`);
    ok(await run(`document.querySelector('[data-id=n1] [data-uprev]').textContent.includes("Drawing the shared texture…")`), "the card says it is drawing the shared texture");
    await until(`!document.querySelector('[data-id=n1] [data-uprev]').textContent.includes("Drawing")`);
    ok(await run("!!document.querySelector('[data-id=n1] .empt')") && (await state()).image === "" && (await state()).recipe === recipe, "a failed redraw leaves the empty input, with its recipe"); await idle();
    ok(await run(`/Couldn’t draw the shared texture/.test(document.querySelector('[data-id=n1] [data-uprev]').textContent)`), "the card says the shared texture could not be drawn");
    broken.clear();
    await run(`removeNode('n2'); document.getElementById('run').click(); undefined`);   // without the paid node, which wants a key
    ok(await until("!!byId('n1').out?.image && runningNodes.size === 0", 20000).then(() => true, () => false), "a Run tries the shared texture again");
    await idle(); await run(`__saves = 0`);
    const undos = (await state()).undo;
    await run(`applyGraphData(__g)`); await until("!!byId('n1').fields.image");
    now = await state();
    ok(now.image === kept && now.undo === undos && await run("__saves === 0 && !!document.querySelector('[data-id=n1] [data-uprev] img')"), "the shared texture is drawn again, without an undo step or a save");
    ok(await idle(), "drawing for a card ends its worker");
    let let_through; held = new Promise((r) => let_through = r);
    await run(`applyGraphData({ ...__g, nodes:[{ ...__g.nodes[0], fields:{ image:"", texture:__g.nodes[0].fields.texture } }], links:[] }); runAll(); undefined`);
    await new Promise((r) => setTimeout(r, 500));
    const status = await run("byId('n1').el.dataset.status");
    let_through(); held = null;
    await until("!!byId('n1').out?.image || byId('n1').el.dataset.status==='error'");
    ok(status !== "error" && status !== "done" && await run("byId('n1').out?.image === byId('n1').fields.image && !!byId('n1').fields.image"), "a Run pressed while the shared texture is drawn waits for it: " + status);
    await idle();
    held = new Promise((r) => let_through = r);
    const lone = `applyGraphData({ ...__g, nodes:[{ ...__g.nodes[0], fields:{ image:"", texture:__g.nodes[0].fields.texture } }], links:[] })`;
    await run(`${lone}; document.getElementById('run').click(); undefined`);
    await new Promise((r) => setTimeout(r, 300));
    ok(await run("runningNodes.size === 1"), "Run is waiting for the held download");
    await click("#run");
    const ended = await until("runningNodes.size === 0", 3000).then(() => true, () => false);
    ok(ended && await run("!byId('n1').out?.image && !byId('n1').fields.image"), "Stop ends a Run that is waiting for a shared texture, while the download still hangs");
    // Opening and closing the studio meanwhile must not end the worker that the card is drawing with.
    await run(`window.__two = ${GRAPH}; __two.nodes[0].fields = { image:"", texture:__g.nodes[0].fields.texture }; __two.nodes.push({id:"n3",type:"upload",x:40,y:400,fields:{}}); __two.nid = 4; applyGraphData(__two)`);
    await until("!!byId('n1')._texture"); await new Promise((r) => setTimeout(r, 200));
    await click("[data-id=n3] [data-up=tex]"); await new Promise((r) => setTimeout(r, 200)); await press("close");
    await click("[data-id=n3] [data-up=tex]"); await new Promise((r) => setTimeout(r, 200)); await press("halt");
    await press("close");
    let_through(); held = null;
    const redrawn = await until("!!byId('n1').fields.image", 20000).then(() => true, () => false);
    ok(redrawn, "closing or stopping the studio leaves a card's redraw alone");
    await idle();

    // Cards with one recipe share a drawing, which an undo does not queue again. It stops when no card wants it.
    const wide = (seeds) => `applyGraphData({ v:1, nodes:${JSON.stringify(seeds)}.map((seed,i)=>({ id:"n"+(i+1), type:"upload", x:40+i*260, y:40, fields:{ texture:{v:1,a:50,b:-1,mix:0.5,seed,size:1024} } })), links:[], nid:9 })`;
    await run(`${wide([1, 1, 2])}; undefined`);
    await new Promise((r) => setTimeout(r, 500));
    for (let i = 0; i < 3; i++) await run(`pushUndo(); addNode('text', 600, 400); undo(); undefined`);
    const queued = await run("textureRedraws");
    ok(queued === 2, "one drawing for each recipe, however often the cards are rebuilt: " + queued);
    await run(`removeNode('n3'); undefined`);
    ok(await until("textureRedraws === 1", 2000).then(() => true, () => false), "a removed card's drawing stops");
    await run(`applyGraphData(${GRAPH}); undefined`);
    ok(await until("textureRedraws === 0", 2000).then(() => true, () => false) && await idle(), "drawings for cards that are gone stop, and the worker ends");

    // Reopening starts from the card's own recipe, with its picture on show at once.
    await run(`__g.nodes[0].fields = { image:${JSON.stringify(kept)}, texture:{v:1,a:961,b:300,mix:0.3,seed:7,size:512} }; applyGraphData(__g)`);
    await click(tex);
    ok(await run("document.querySelector('#texstudio .txghost').style.backgroundImage.includes('data:image/jpeg') && !document.querySelector('#texstudio .txghost').hidden"), "the card's picture stands in until it is drawn");
    await until("!!document.querySelector('#texstudio .txname').textContent");
    ok(await name() === "Blue tiles + Grass" && await q("[data-tx=scale]:checked", "value") === "512" && await q("[data-tx=mix]", "value") === "30", "the studio reopens on the card's own recipe");

    // A file that is not a picture is refused where the eyes are, also on a screen too short for the dialog's heading.
    await send("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 1, mobile: false });
    await run(`(()=>{ const d = new DataTransfer(); d.items.add(new File(["x"], "a.txt", {type:"text/plain"})); document.querySelector("#texstudio .txview").dispatchEvent(new DragEvent("drop", {bubbles:true, cancelable:true, dataTransfer:d}));
      // Looked at in the same moment: a drawing that ends right after it says so in the same place.
      window.refused = document.querySelector("#texstudio [data-tx=say]").textContent; })()`);
    ok(await run(`(()=>{ const e = [...document.querySelectorAll('#texstudio p')].find(p=> /isn’t a picture/.test(p.textContent) && !p.classList.contains('vh')); if(!e) return false; const r = e.getBoundingClientRect(), v = document.querySelector('#texstudio .tx-frame').getBoundingClientRect(); return r.width > 100 && r.height > 10 && r.top >= v.top && r.bottom <= v.bottom; })()`) && /isn’t a picture/.test(await run("refused")), "a file that is not a picture is refused in words over the preview");
    await send("Emulation.clearDeviceMetricsOverride");

    // Reopened on a blend, the shelf changes the partner, as it did when the partner was picked.
    await radio("Red brick"); await until(drawn);
    ok(await name() === "Blue tiles + Red brick", "the shelf still changes the second material: " + await name());
    ok(await run(`JSON.stringify(textureRecipeOf(textureChoice)) === '{"v":1,"a":961,"b":50,"mix":0.3,"seed":7,"size":512}' && [...document.querySelectorAll('#texstudio .txshelf .txpic')].every(b=>/shelf\\.webp/.test(b.style.backgroundImage))`), "a blend of older materials gets its partners from the older shelf, and stays as it was saved");
    // On its own an older texture opens as it is, beside the new materials. A new one takes its place, and Go back returns.
    await press("unblend"); await until(drawn);
    ok(await name() === "Blue tiles" && await run(`JSON.parse(JSON.stringify(textureRecipeOf(textureChoice))).v === 1 && document.querySelectorAll('#texstudio .txshelf [aria-checked=true]').length === 0 && document.querySelectorAll('#texstudio .txshelf [tabindex="0"]').length === 1 && [...document.querySelectorAll('#texstudio .txshelf .txpic')].every(b=>/shelf-2\\.webp/.test(b.style.backgroundImage))`), "an older texture keeps its name and recipe while the shelf offers the new ones");
    const older = await run(`document.querySelector('#texstudio .txview canvas').toDataURL()`);
    await radio("Blue tiles"); await until(drawn);
    ok(await run(`{ const r = textureRecipeOf(textureChoice); r.v === 3 && r.a === 909 && r.b === -1 }`) && await run(`document.querySelector('#texstudio .txview canvas').toDataURL()`) !== older && await run(`document.querySelector('#texstudio .txshelf [aria-checked=true]').title === "Blue tiles"`), "a pick from the shelf is a new texture");
    await press("back"); await until(drawn); ok(await run(`textureRecipeOf(textureChoice).v === 1`) && await run(`document.querySelector('#texstudio .txview canvas').toDataURL()`) === older, "and Go back brings the older one, to the pixel");
    await press("blend"); await radio("Grass"); await until(drawn);
    ok(await run(`{ const r = textureRecipeOf(textureChoice); r.v === 1 && r.a === 961 && r.b === 300 }`), "blending an older texture gives it an older partner");

    // A dropped picture replaces the card's, and takes the recipe with it.
    await run(`(async()=>{ const c = document.createElement("canvas"); c.width = c.height = 4; const f = new File([await new Promise(r=>c.toBlob(r))], "a.png", {type:"image/png"}), d = new DataTransfer(); d.items.add(f); document.querySelector("#texstudio .txview").dispatchEvent(new DragEvent("drop", {bubbles:true, cancelable:true, dataTransfer:d})); })()`);
    await until("!textureMaker");
    ok(await run("graph.nodes.length === 2 && byId('n1').fields.image.length < 2000 && !('texture' in byId('n1').fields)"), "dropping a picture onto the studio uses it on this card");
    for (const bad of ['{v:1,a:5000,b:-1,mix:0,seed:1,size:256}', '"x"']) {
      const seenHits = hits.length;
      await run(`__g.nodes[0].fields = { image:"", texture:${bad} }; applyGraphData(__g)`); await new Promise((r) => setTimeout(r, 200));
      ok(hits.length === seenHits && await run("!!document.querySelector('[data-id=n1] .empt')") && !await workers(), "a bad recipe is ignored: " + bad);
    }
    await run(`__g.nodes[0].fields = { image:"", texture:${recipe} }; applyGraphData(__g)`); await until("!!byId('n1').fields.image");
    await run(`byId('n1')._setSamplePhoto('demo-seed.jpg')`);
    ok((await state()).recipe === "", "another picture clears the recipe");
    await run(`__g.nodes[0].fields = {}; applyGraphData(__g)`);

    // Everything that takes the card away while it draws also ends the work.
    await click(tex); await scale(256); await until(drawn); await press("use");
    const used = (await state()).image;
    for (const [what, act] of [["deleting the card", () => click("[data-id=n1] [data-act=del]")], ["Undo", () => run("undo()")]]) {
      await click(tex); await until(drawn); await scale(1024); await busy();
      await act();
      ok(!(await state()).open && !(await state()).shown && await idle(), what + " while it draws ends the worker");
      if (what !== "Undo") { await run("undo()"); ok((await state()).image === used, "undoing the delete keeps the old picture"); }
    }

    // ---- depth: nothing of it until something is tried, then the pad, wear, relatives and finds
    await run(`textureChoice = null; localStorage.removeItem("noodle_texture_finds"); applyGraphData(${GRAPH})`);
    await click(tex); await until(drawn);
    const seenNow = () => run(`["keep","rel","wear","finds"].filter(k=>document.querySelector('#texstudio [data-tx='+k+']').offsetParent).join()`);
    ok(await seenNow() === "", "the first view is the plain one: " + await seenNow());
    const rowAt = () => run("[...document.querySelectorAll('#texstudio .tx-row button')].map(b=>{ const r = b.getBoundingClientRect(); return [b.textContent, r.x, r.y, r.width].join(); }).join(' ')"), plainRow = await rowAt();
    await radio("Mossy cobbles"); await until(drawn);
    ok(await rowAt() === plainRow, "the four buttons stay where they were: " + await rowAt());
    ok(await seenNow() === "keep,rel,wear", "trying something brings the star, Relatives and Wear: " + await seenNow());
    const shot = () => run("document.querySelector('#texstudio .txview canvas').toDataURL()");
    const made = () => run("JSON.stringify(textureRecipeOf(textureChoice))").then(JSON.parse);

    await press("blend"); await radio("Hexagon tiles"); await until(drawn);
    const even = await shot();
    await press("padopen");
    await until("document.querySelectorAll('#texstudio .txmap .txready').length === 9");
    ok(await run(`new Set([...document.querySelectorAll('#texstudio .txmap i')].map(i=>i.style.backgroundImage)).size === 9 && document.querySelector('#texstudio .txshelf').offsetParent !== null && getComputedStyle(document.querySelector('#texstudio .txshelf')).visibility === "hidden"`), "the pad shows nine pictures of the pair where the materials were");
    const field = await run(`(()=>{ const r = document.querySelector('#texstudio .txfield').getBoundingClientRect(); return [r.x, r.y, r.width]; })()`);
    const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x: field[0] + x * field[2], y: field[1] + y * field[2], button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    await mouse("mousePressed", 0.5, 0.5); await mouse("mouseMoved", 0.98, 0.02);
    ok(await run(`document.querySelector('${tx("use")}').disabled`) && await q(".txvalue") === "Pattern 100% · Surface 0%", "the pad follows the hand, into its corner: " + await q(".txvalue"));
    ok(await until(`document.querySelector('#texstudio .txview canvas').toDataURL() !== ${JSON.stringify(even)}`, 15000).then(() => true, () => false) && await run(`document.querySelector('${tx("use")}').disabled`), "and the picture follows while it is still down");
    await mouse("mouseReleased", 0.98, 0.02); await until(drawn);
    const splitShot = await shot();
    let r = await made();
    ok(r.v === 3 && r.pattern === 1 && r.surface === 0, "a split is kept in the recipe: " + JSON.stringify(r));
    await press("back"); await until(drawn);
    ok(await shot() === even && (await made()).pattern === (await made()).surface, "one Go back undoes a whole drag");
    await run(`document.querySelector('${tx("pattern")}').focus()`);
    await key("ArrowRight", "ArrowRight", 39); await key("ArrowUp", "ArrowUp", 38); await key("ArrowDown", "ArrowDown", 40);
    r = await made(); ok(r.pattern === 0.51 && r.surface === 0.5, "every arrow changes the slider that has the focus: " + r.pattern + " " + r.surface);
    await run(`document.querySelector('${tx("surface")}').focus()`); await key("ArrowDown", "ArrowDown", 40); await key("ArrowDown", "ArrowDown", 40);
    r = await made(); ok(r.pattern === 0.51 && r.surface === 0.48, "and Down lowers it, one percent at a time: " + r.pattern + " " + r.surface);
    ok(await run(`document.querySelector('${tx("surface")}').getAttribute('aria-valuetext') === "48%" && document.querySelector('${tx("surface")}').getAttribute('aria-label') === "Surface"`), "and each amount is a named slider to a screen reader");
    await run(`{ const s = document.querySelector('${tx("surface")}'); s.value = "100"; s.dispatchEvent(new Event("input", {bubbles:true})); }`); await until(drawn);
    ok((await made()).surface === 1, "every value can be set through them");
    await key("Escape", "Escape", 27);
    ok((await state()).open && !await run(`document.querySelector('#texstudio .txpad').offsetParent`), "Escape leaves the pad first, not the studio");
    ok(await q("[data-tx=split]") === "Pattern 51% · Surface 100%" && await run(`!document.querySelector('${tx("mix")}').offsetParent`), "with a split the single slider gives way, so it cannot wipe it");

    await run(`{ const s = document.querySelector('${tx("wear")}'); s.value = "100"; s.dispatchEvent(new Event("input", {bubbles:true})); s.dispatchEvent(new Event("change", {bubbles:true})); }`); await until(drawn);
    ok((await made()).wear === 3 && await run(`document.querySelector('${tx("wear")}').getAttribute('aria-valuetext') === "300%"`), "wear goes to three times");
    await press("back"); await until(drawn); ok((await made()).wear === 1, "and Go back undoes it");

    await press("unblend"); await until(drawn); await radio("Red brick"); await until(drawn);
    await press("rel");
    const family = () => until("document.querySelectorAll('#texstudio .txfam .txready').length === 9").then(() => run("[...document.querySelectorAll('#texstudio .txfam button')].map(b=>b.style.backgroundImage)"));
    const first = await family();
    ok(new Set(first).size === 8, "eight different relatives");
    await click('#texstudio [data-kid="2"]'); await until(drawn);
    const bred = await made(), bredShot = await shot();
    ok(bred.v === 3 && isEnd(bred.a) && await name() === "≈ Red brick", "a pick becomes the material: " + await name());
    ok((await family()).join() !== first.join(), "and has its own family");
    await press("more"); const more = await family(); await press("back");
    ok((await family()).join() !== more.join(), "More gives eight others, and Go back the ones before");
    await press("back"); await until(drawn);
    ok(await name() === "Red brick" && (await family()).join() === first.join(), "going back to a parent finds the same children");
    await run(`document.querySelector('#texstudio [data-kid="0"]').focus()`); await key("ArrowDown", "ArrowDown", 40); await key("ArrowRight", "ArrowRight", 39);
    ok(await run("document.activeElement.dataset.kid") === "4", "arrows walk the family round its parent: " + await run("document.activeElement.dataset.kid"));
    await click('#texstudio [data-kid="2"]'); await until(drawn);

    await press("keep"); await press("rel");
    ok(await q("[data-tx=keep]", "ariaPressed") === "true" && await q(".txcount") === "1", "the star keeps it");
    await press("keep"); ok(await q(".txcount") === "0" && !await run(`document.querySelector('${tx("finds")}').offsetParent`), "and lets it go again");
    await press("keep");
    // A blend with a split and wear, kept too: then both come back after a reload.
    await press("blend"); await radio("Hexagon tiles"); await press("padopen");
    await run(`{ const s = document.querySelector('${tx("pattern")}'); s.value = "90"; s.dispatchEvent(new Event("input", {bubbles:true})); }`);
    await run(`{ const s = document.querySelector('${tx("wear")}'); s.value = "55"; s.dispatchEvent(new Event("input", {bubbles:true})); s.dispatchEvent(new Event("change", {bubbles:true})); }`);
    await until(drawn); await press("keep");
    const mixed = await made(), mixedShot = await shot();
    await press("use"); now = await state();
    ok(now.recipe === JSON.stringify(mixed) && mixed.v === 3 && mixed.b === 129, "Use this keeps the whole recipe: " + now.recipe);
    const usedPicture = now.image;
    await run(`window.__two = JSON.parse(JSON.stringify(shareableGraph())); applyGraphData(__two)`);
    await until("!!byId('n1').fields.image");
    ok(await apart(JSON.stringify(usedPicture), "byId('n1').fields.image") < 1 && (await state()).recipe === now.recipe, "a shared split recipe draws the same picture");

    await run("window.__old = true"); await send("Page.reload");
    await until("!window.__old && document.readyState==='complete' && typeof appWorkspaceReady!=='undefined' && appWorkspaceReady && !wsRestorePending");
    await run(`applyGraphData(${GRAPH})`); await click(tex); await until(drawn);
    ok(await q(".txcount") === "2" && await seenNow() === "keep,rel,wear,finds", "finds are there after a reload, and with them the whole studio");
    await press("finds");
    const tiles = () => run("[...document.querySelectorAll('#texstudio [data-find]')].map(b=>b.title)");
    ok((await tiles()).join("|") === "≈ Red brick + Hexagon tiles · Pattern 90% · Surface " + Math.round(mixed.surface * 100) + "% · Wear " + Math.round(mixed.wear * 100) + "%|≈ Red brick", "newest first, each with its name: " + (await tiles()).join("|"));
    await click('#texstudio [data-find="0"]'); await until(drawn);
    ok(JSON.stringify(await made()) === JSON.stringify(mixed) && await shot() === mixedShot, "a find comes back whole");
    await click('#texstudio [data-find="1"]'); await until(drawn);
    ok(JSON.stringify(await made()) === JSON.stringify(bred) && await shot() === bredShot, "browsing from a kept one loads the next, not mixes it");
    await press("shelf"); await radio("Grass"); await press("blend"); await press("finds"); await click('#texstudio [data-find="1"]'); await until(drawn);
    r = await made(); ok(r.a === 178 && r.b === bred.a, "while blending, a find is the second material: " + JSON.stringify(r));
    await press("slotB"); await click('#texstudio [data-find="0"]');
    await until(`JSON.stringify(textureRecipeOf(textureChoice)) !== ${JSON.stringify(JSON.stringify(r))}`); await until(drawn);
    r = await made(); ok(r.a === 178 && isEnd(r.b) && r.b.length === 86 && r.wear === 1, "a kept split goes into another blend with both its halves: " + JSON.stringify(r));
    await press("back"); await until(drawn); ok((await made()).b === bred.a, "Go back works across finds");
    await press("shelf"); await press("finds"); await click('#texstudio [data-find="0"]'); await until(drawn);
    ok(JSON.stringify(await made()) === JSON.stringify(mixed), "with a blend on and no end being chosen, a find comes back whole");
    await run(`document.querySelector('${tx("keep")}').focus()`); await press("shelf"); await run(`document.querySelector('${tx("keep")}').focus()`);
    await key("z", "KeyZ", 90, 2);
    ok(await run("document.querySelector('#texstudio').contains(document.activeElement) && document.activeElement !== document.querySelector('#texstudio')"), "undoing with the star focused keeps the focus where it can undo again");
    await until(drawn); await press("unblend"); await until(drawn); await press("finds");
    await click('#texstudio [data-find="1"]'); await until(drawn);
    await run(`document.querySelector('#texstudio [data-find="1"]').focus()`); await key("Delete", "Delete", 46);
    ok(await q(".txcount") === "1" && await run(`document.querySelector('#texstudio [data-find="1"]').classList.contains("txgone")`), "a removed find stays dimmed, a tap from coming back");
    await press("keep"); ok(await q(".txcount") === "2", "and the star brings it back");

    // Storage that is full, blocked or holds rubbish never breaks the studio.
    await run(`window.__set = Storage.prototype.setItem; Storage.prototype.setItem = function(){ throw new DOMException("no", "QuotaExceededError"); }`);
    await press("vary"); await until(drawn); await press("keep");
    ok(await q("[data-tx=keep]", "ariaPressed") === "false" && await q(".txnote") === "Couldn’t keep this one.", "a full storage is said, and the star stays empty");
    await run(`Storage.prototype.setItem = __set; { const f = JSON.parse(localStorage.getItem("noodle_texture_finds"))[0]; localStorage.setItem("noodle_texture_finds", JSON.stringify(Array.from({length:60}, (_, seed)=>({ ...f, r:{ v:1, a:50, b:-1, mix:.5, seed:seed+2, size:256 } })))); }`);
    await press("vary"); await until(drawn); await press("keep");
    ok(await q(".txnote") === "Finds are full. Remove one first.", "sixty finds are the most");
    // These sixty are older ones. They come back whole, but cannot go into a blend of new materials.
    await press("close"); await click(tex); await until(drawn); await press("blend"); await press("finds");
    ok(await run(`[...document.querySelectorAll('#texstudio [data-find]')].every(b=>b.disabled && b.title === "Red brick")`), "an older find cannot join new materials");
    await press("unblend"); await press("finds"); if (!await run(`!!document.querySelector('#texstudio [data-find]')`)) await press("finds"); await click('#texstudio [data-find="3"]'); await until(drawn);
    ok(JSON.stringify(await made()) === '{"v":1,"a":50,"b":-1,"mix":0.5,"seed":5,"size":256}', "on its own it comes back as it was kept: " + JSON.stringify(await made())); await press("back"); await until(drawn); await press("shelf");
    await press("vary"); await run(`{ const s = document.querySelector('${tx("wear")}'); s.value = "100"; s.dispatchEvent(new Event("input", {bubbles:true})); s.dispatchEvent(new Event("change", {bubbles:true})); }`); await until(drawn);
    await radio("Grass"); await until(drawn);
    ok((await made()).wear === 1 && await name() === "Grass", "a material from the shelf starts unworn: " + JSON.stringify(await made()));
    await press("close");
    await run(`textureChoice = null; localStorage.setItem("noodle_texture_finds", "{not json"); applyGraphData(${GRAPH})`);
    await click(tex); await until(drawn);
    ok(await seenNow() === "" && await name() === "Red brick", "rubbish in storage opens as a first visit");
    await press("close");
    await run(`textureChoice = null; localStorage.removeItem("noodle_texture_finds"); true`);

    // A browser that is too old says so, with the pictures still on show.
    await run(`textureChoice = null; applyGraphData(${GRAPH}); { const real = loadTextureModule; loadTextureModule = async (net) => ({ ...await real(net), activePath: () => null, isReady: () => false, load: () => Promise.reject(Object.assign(new Error("old"), { name: "UnsupportedError" })) }); }`);
    await click(tex);
    await until("/too old/.test(document.querySelector('#texstudio .txbusy')?.textContent)");
    ok(await run(`document.querySelectorAll('#texstudio .txshelf button').length === 24 && !document.querySelector('${tx("halt")}').offsetParent && document.querySelector('${tx("use")}').disabled`) && await name() === "Red brick", "too old is a state of its own, with no Try again");
    ok(await run(`document.querySelector('#texstudio .tx-side').inert && !document.querySelector('#texstudio .tx-side').contains(document.activeElement) && document.querySelector('#texstudio').contains(document.activeElement)`), "with nothing to draw, the choices are switched off and the focus stays in the dialog");
    await press("close");

    // A phone: every target is large enough both ways, and the three scales are in sight without scrolling.
    await run("location.hash=''; textureChoice = null; true");
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `if(sessionStorage.getItem("tx_lang")) localStorage.setItem("noodle_lang", sessionStorage.getItem("tx_lang"));` });
    await send("Page.reload");
    await until("document.readyState==='complete' && typeof appWorkspaceReady!=='undefined' && appWorkspaceReady && !wsRestorePending");
    for (const lang of ["en", "de", "fr", "es", "pt", "ja"]) {
      await run(`sessionStorage.setItem("tx_lang", ${JSON.stringify(lang)}); window.__old = true`);
      await send("Page.reload");
      await until(`!window.__old && document.readyState==='complete' && typeof appWorkspaceReady!=='undefined' && appWorkspaceReady && !wsRestorePending && LANG===${JSON.stringify(lang)}`);
      await run(`applyGraphData(${GRAPH})`);
      await click(tex); await until("!!document.querySelector('#texstudio .txname').textContent");   // the layout needs no picture
      const small = () => run(`matchMedia('(pointer:coarse)').matches ? [...document.querySelectorAll('#texstudio button, #texstudio input[type=range]:not(.vh), #texstudio .tx-scale span')].filter(e=>e.offsetParent).map(e=>{ const r = e.getBoundingClientRect(); return [e.dataset.tx || e.title || e.textContent, Math.round(r.width*10)/10, Math.round(r.height*10)/10]; }).filter(x=>x[1]<43.9 || x[2]<43.9).join(" ") : "pointer is not coarse"`);
      const hidden = await run(`(()=>{ const side = document.querySelector('#texstudio .tx-side'), a = side.getBoundingClientRect(), b = side.querySelector('.tx-scale > div').getBoundingClientRect(); return side.scrollTop === 0 && b.bottom <= a.bottom + .5 ? 0 : Math.ceil(b.bottom - a.bottom); })()`);
      ok(!hidden, `${lang}: the Scale choices are in sight on a 390 × 844 phone (${hidden} px below)`);
      const before = await small(); await press("blend"); await click("#texstudio .txshelf button:nth-child(15)");
      const after = await small();
      const cut = () => run(`[...document.querySelectorAll('#texstudio button')].filter(b=>b.offsetParent && b.scrollWidth > b.clientWidth + 1).map(b=>b.textContent).join(" ")`);
      ok(!before && !after, `${lang}: no target under 44 px: ${before} ${after}`);
      ok(!await cut(), `${lang}: every word fits its button: ${await cut()}`);
      await click("#texstudio .txshelf button:nth-child(3)"); await until(drawn);
      const views = [];
      for (const k of ["padopen", "rel", "keep", "finds"]) { await press(k); views.push(await small(), await cut()); }
      ok(!views.join(""), `${lang}: pad, relatives and finds fit a phone too: ${views.join(" ")}`);
      await run(`localStorage.removeItem("noodle_texture_finds")`);
      await press("close");
    }
    // ---- the module itself
    const page = (fn, ...args) => run(`(${fn})(...${JSON.stringify(args)})`);

    // Both paths draw the same pictures: a material, a blend large enough to drift, and one that reports progress.
    const both = await page(async () => {
      const T = await import("/vendor/texture/texture.mjs"), jobs = [{ particle: 50, size: 64 }, { blend: [50, 906, 0.4], seed: 7, size: 144 }, { particle: 961, size: 512 },
        { net: 2, particle: 491, size: 128 }, { net: 2, mix: { a: 921, b: 437, pattern: .3, surface: .8 }, wear: 2, seed: 3, size: 320 }, { net: 2, grow: { dark: 178, light: 1017, squares: [1, 0, 0, 1], cell: 100 }, size: 256 }, { net: 2, particle: 520, size: 512 }];
      const out = {}, pictures = {};
      for (const path of ["webgl", "js"]) {
        T.dispose(); const info = await T.load({ path });
        let began, progress; pictures[path] = [];
        for (const job of jobs) { progress = []; began = performance.now(); const c = await T.render({ ...job, onProgress: (v) => progress.push(v) }); pictures[path].push(c.getContext("2d").getImageData(0, 0, c.width, c.height).data); }
        const whole = performance.now() - began; // the last one, 512 px
        // Stop it at its first progress, then ask for a small one: a worker that drew on would keep that one waiting.
        const stop = new AbortController(), ended = await T.render({ ...jobs[2], signal: stop.signal, onProgress: () => stop.abort() }).then(() => "drawn", (e) => e.name);
        const asked = performance.now(); await T.render({ particle: 1, size: 32 });
        out[path] = { path: info.path, progress, ended, next: performance.now() - asked, whole };
      }
      out.apart = jobs.map((_, i) => pictures.js[i].reduce((worst, v, k) => Math.max(worst, Math.abs(v - pictures.webgl[i][k])), 0));
      return out;
    });
    ok(both.webgl.path === "webgl" && both.js.path === "js", "both paths can be asked for");
    ok(both.apart.every((d) => d <= 1), `WebGL2 and JavaScript draw the same pictures within 1 of 255 (apart ${both.apart})`);
    for (const path of ["webgl", "js"]) {
      const { progress, ended, next, whole } = both[path];
      ok(progress.length > 3 && progress.every((v, i) => v > 0 && v <= 1 && (!i || v >= progress[i - 1])), `${path}: progress goes up to at most 1 (${progress.length} steps)`);
      ok(ended === "AbortError" && next < whole / 2, `${path}: Stop ends the drawing (${ended}, next picture after ${Math.round(next)} ms of ${Math.round(whole)})`);
    }

    // The queue, and a worker that is replaced under a waiting job.
    const queue = await page(async () => {
      const T = await import("/vendor/texture/texture.mjs"), signal = new AbortController().signal, thumbs = new AbortController();
      // Small pictures that can wait, asked for the way the studio asks for them.
      let done = 0; const all = Promise.all(T.shelf.map(({ particle, seed }) => T.render({ particle, seed, size: 64, later: true, signal: thumbs.signal }).then(() => done++))).catch(() => {});
      await T.render({ particle: 1, size: 64, signal });
      const first = done; thumbs.abort(); await all;
      const lost = T.render({ particle: 1, size: 64 }).then(() => "drawn", (e) => e.name + ": " + e.message);
      T.dispose(); T.load({ path: "js" });
      return { first, lost: await lost, after: (await T.render({ particle: 1, size: 32 })).width };
    });
    ok(queue.first <= 2, `a picture goes before the small ones that can wait (${queue.first} drawn before it)`);
    ok(queue.lost.startsWith("AbortError") && queue.after === 32, "dispose() then load() stops the waiting job: " + queue.lost);

    // abort() works while the weights are still on their way.
    let release; hold = new Promise((r) => { release = r; });
    const early = await page(async () => {
      const T = await import("/vendor/texture/texture.mjs"), stop = new AbortController();
      T.dispose(); const job = T.render({ particle: 1, size: 32, signal: stop.signal }).then(() => "drawn", (e) => e.name);
      setTimeout(() => stop.abort(), 100);
      return Promise.race([job, new Promise((r) => setTimeout(r, 3000, "still waiting"))]);
    });
    release(); hold = null;
    ok(early === "AbortError", "abort() during the download ends the job at once: " + early);

    // The studio's picture does not wait for a card's: the card's drawing steps aside and starts again after it.
    const order = await page(async () => {
      const T = await import("/vendor/texture/texture.mjs"), order = [];
      T.dispose(); await T.load({ path: "js" });
      let begun; const going = new Promise((r) => begun = r);
      const card = T.render({ particle: 1, size: 512, later: true, onProgress: () => begun() }).then(() => order.push("card"));
      await going; await T.render({ particle: 50, size: 64 }); order.push("studio"); await card; T.dispose();
      return order.join(" ");
    });
    ok(order === "studio card", "the studio's picture is drawn first: " + order);

    // A picture the graphics card cannot draw is finished on JavaScript, and WebGL2 is started once more.
    const fault = await page(async () => {
      const T = await import("/vendor/texture/texture.mjs?fault"), plain = await import("/vendor/texture/texture.mjs"), data = (c) => c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      await T.load({ path: "webgl" });
      // Two large pictures that fail, say a slider moved twice. Each is stopped once JavaScript has begun to redraw it.
      for (let i = 0; i < 2; i++) { const stop = new AbortController(); await T.render({ particle: 50, size: 528, signal: stop.signal, onProgress: () => stop.abort() }).catch(() => {}); }
      await T.render({ particle: 50, size: 64 }); const large = T.activePath();
      const paths = []; let failed;
      for (const size of [64, 160, 64, 160, 160, 64]) { const c = await T.render({ particle: 50, size }); if (size === 160) failed = data(c); paths.push(T.activePath()); }
      plain.dispose(); await plain.load({ path: "js" });
      const js = data(await plain.render({ particle: 50, size: 160 })), same = js.every((v, i) => v === failed[i]);
      T.dispose(); plain.dispose();
      return { large, paths: paths.join(" "), same };
    });
    ok(fault.large === "webgl", "large pictures that fail leave WebGL2 to the small ones: " + fault.large);
    ok(fault.same, "the picture that failed is drawn by the JavaScript path");
    ok(fault.paths === "webgl webgl webgl webgl js js", "one failure keeps WebGL2, two in a row give it up: " + fault.paths);

    // A browser that is too old is told apart from a failed download. The oldest cannot start a module worker either,
    // so the page has to find out before it starts one.
    const old = await page(async () => {
      const T = await import("/vendor/texture/texture.mjs"), real = [window.DecompressionStream, window.Worker];
      T.dispose(); window.DecompressionStream = undefined; window.Worker = function () { throw new SyntaxError("Unexpected token 'export'"); };
      try { return await Promise.all([T.load(), T.render({ particle: 1, size: 32 })].map((p) => p.then(() => "done", (e) => e.name))); }
      finally { [window.DecompressionStream, window.Worker] = real; }
    });
    ok(old.join() === "UnsupportedError,UnsupportedError", "an old browser gets an UnsupportedError from load() and render(): " + old);

    // shelf-2.webp shows the shelf as it is drawn now, each material with its own seed.
    // A cell is compared as 48 x 48 block averages, and its distance counted against the detail it has of its own.
    // Lossy WebP stays well under the limit (about .6 at worst); another seed or material is well over it (.9 and up).
    const LIMIT = .75, blocks = (rgb, width, left, top, channels) => {
      const sum = new Array(48 * 48 * 3).fill(0), side = CELL / 48;
      for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) for (let c = 0; c < 3; c++) sum[(Math.floor(y / side) * 48 + Math.floor(x / side)) * 3 + c] += rgb[((top + y) * width + left + x) * channels + c] / (side * side);
      return sum;
    };
    const off = (got, want) => {
      const mean = [0, 1, 2].map((c) => want.reduce((s, v, k) => s + (k % 3 === c ? v : 0), 0) / (want.length / 3));
      return want.reduce((s, v, k) => s + Math.abs(v - got[k]), 0) / want.reduce((s, v, k) => s + Math.abs(v - mean[k % 3]), 0);
    };
    const sprite = await page(async () => {
      const T = await import("/vendor/texture/texture.mjs"), img = new Image(); img.src = T.shelves[2].picture; await img.decode();
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0);
      return { width: img.width, height: img.height, data: btoa(Array.from(g.getImageData(0, 0, c.width, c.height).data, (v) => String.fromCharCode(v)).join("")) };
    });
    const pixels = Buffer.from(sprite.data, "base64"), want = (await fresh).map((cell) => blocks(cell, CELL, 0, 0, 3));
    ok(sprite.width === COLUMNS * CELL && sprite.height === Math.ceil(SHELF.length / COLUMNS) * CELL && want.length === SHELF.length, "shelf-2.webp has one cell for each material");
    const wrong = want.flatMap((w, i) => {
      const d = off(blocks(pixels, sprite.width, i % COLUMNS * CELL, Math.floor(i / COLUMNS) * CELL, 4), w);
      return d < LIMIT ? [] : [`${SHELF[i].name} (${d.toFixed(2)})`];
    });
    ok(!wrong.length, "shelf-2.webp does not match the shelf, run scripts/draw-texture-shelf.mjs: " + wrong.join(", "));
    const [seven] = await shelfCells(2, [{ particle: 491, seed: 7 }]), [[as7], [as1]] = await Promise.all([7, 1].map((seed) => drawRows([491], DRAWN[2], seed)));
    const cell = (rgb) => blocks(rgb, CELL, 0, 0, 3);
    ok(off(cell(seven), cell(shrink(as7, DRAWN[2], CELL))) === 0, "a cell is drawn with its material's own seed");
    ok(off(cell(seven), cell(shrink(as1, DRAWN[2], CELL))) > LIMIT, "the comparison tells one seed from another");

    ok(!problems.length, "page errors: " + problems.join(" | ").slice(0, 600));
    const refused = await run("window.__csp.filter(x=>!/nano-gpt/.test(x)).join(' | ')"); ok(!refused, "blocked by the security headers: " + refused);
  } catch (e) { ok(false, e.message); }
  finally {
    socket?.close(); const gone = new Promise((r) => proc.once("exit", r)); proc.kill("SIGKILL"); if (proc.exitCode === null && !proc.signalCode) await gone;
    server.closeAllConnections(); server.close(); rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
