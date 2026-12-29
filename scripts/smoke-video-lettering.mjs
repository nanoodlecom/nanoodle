// The Video lettering card: what it shows at rest, words that move alone and over a clip, in the editor, an app and a
// download, that nothing of it is fetched before it is used, and that a film that can't be made is refused before a paid
// step in front of it is sent.
// Nothing here reaches a provider: the one paid step gets its picture from this file, and every request to it is counted.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const open = (path, graph)=> path + "#g=" + gzipSync(JSON.stringify(graph)).toString("base64url");
const node = (id, type, x, fields = {})=> ({ id, type, x, y:0, fields }), wire = (from, port, to, into)=> ({ id:from + into, from:{ node:from, port }, to:{ node:to, port:into } });
const PICTURE = "offline/picture", NO_WEBGL = "This finish needs WebGL, which is off here. Patch, Thread and Inlay work without it.";
const paid = finish=> ({ v:1, nodes:[node("pic", "image", 0, { model:PICTURE, prompt:"a harbour at night", size:"1024x1024" }), node("title", "vlettering", 420, { text:"Open late", finish, duration:"2", aspect:"1:1" })], links:[wire("pic", "image", "title", "background")] });

// A film, looked at in the page it is in: its size and length, and the share of light pixels at some moments.
const look = (video, moments)=> video.evaluate(async (el, moments)=>{
  if(el.readyState < 2) await new Promise((yes, no)=>{ el.addEventListener("loadeddata", yes, { once:true }); el.addEventListener("error", ()=>no(new Error("the film does not play")), { once:true }); el.load(); });
  const c = Object.assign(document.createElement("canvas"), { width:160, height:Math.round(160*el.videoHeight/el.videoWidth) }), g = c.getContext("2d", { willReadFrequently:true }), light = [];
  el.pause();
  for(const at of moments){
    el.currentTime = at*el.duration; await new Promise(r=> el.addEventListener("seeked", r, { once:true })); await new Promise(r=> requestAnimationFrame(()=>requestAnimationFrame(r)));
    g.drawImage(el, 0, 0, c.width, c.height); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0;
    for(let i=0; i<d.length; i+=4) if(d[i] + d[i+1] + d[i+2] > 480) n++;
    light.push(n/(d.length/4));
  }
  const head = new Uint8Array(await (await fetch(el.src)).arrayBuffer()).subarray(4, 8);
  return { width:el.videoWidth, height:el.videoHeight, seconds:el.duration, light, kind:String.fromCharCode(...head), poster:!!el.poster };
}, moments);

// The middle of the light letters, in % of the picture, and whether all of them are in it
const middle = (what, at = .5)=> what.evaluate(async (el, at)=>{
  if(el.tagName==="VIDEO"){ if(el.readyState < 2) await new Promise(r=>{ el.addEventListener("loadeddata", r, { once:true }); el.load(); }); el.pause(); el.currentTime = at*el.duration; await new Promise(r=> el.addEventListener("seeked", r, { once:true })); await new Promise(r=> requestAnimationFrame(()=>requestAnimationFrame(r))); }
  else await el.decode();
  const c = Object.assign(document.createElement("canvas"), { width:200, height:200 }), g = c.getContext("2d", { willReadFrequently:true }), b = [200, 200, -1, -1]; g.drawImage(el, 0, 0, 200, 200);
  const d = g.getImageData(0, 0, 200, 200).data; for(let i=0; i<40000; i++) if(d[4*i] + d[4*i+1] + d[4*i+2] > 480){ const x = i%200, y = i/200|0; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x+1); b[3] = Math.max(b[3], y+1); }
  return { x:(b[0]+b[2])/4, y:(b[1]+b[3])/4, whole:b[0]>3 && b[1]>3 && b[2]<197 && b[3]<197 };
}, at);
const near = (got, x, y, what)=> assert.ok(got.whole && Math.abs(got.x-x)<4 && Math.abs(got.y-y)<4, `${what}: expected ${x}, ${y}, got ${JSON.stringify(got)}`);

// Four journeys that need nothing from each other, side by side
export async function verifyVideoLettering(browser, { origin, webgl }){
  await Promise.all((webgl ? ["living"] : ["card", "refused", "app", "spot"]).map(part=> journey(browser, { origin, webgl, part })));
  console.log(webgl ? "✓ Video lettering: Neon drawn in the editor and in a download without a connection, and fetched only when it ran"
    : "✓ Video lettering: words over a clip and alone in the editor, the app and a download; a film that can't be made is refused before a paid step");
}
async function journey(browser, { origin, webgl, part }){
  const reducedMotion = part==="card" || part==="app" ? "reduce" : "no-preference";
  const context = await browser.newContext({ locale:"en-US", reducedMotion, viewport:{ width:1280, height:900 } });
  const offline = await browser.newContext({ locale:"en-US", reducedMotion, viewport:{ width:390, height:844 }, offline:true });
  const dir = await mkdtemp(join(tmpdir(), "nanoodle-video-lettering-")), shots = process.env.NANOODLE_SMOKE_ARTIFACTS && resolve(process.env.NANOODLE_SMOKE_ARTIFACTS, "lettering");
  const errors = [], sent = [], read = file=> readFile(new URL("../" + file, import.meta.url)), picture = (await read("demo-seed.jpg")).toString("base64");
  if(shots) await mkdir(shots, { recursive:true });
  const shot = (what, name)=> shots ? what.screenshot({ path:join(shots, "video-" + name + ".png") }) : null;
  try {
    for(const ctx of [context, offline]){
      ctx.setDefaultTimeout(120000);
      // Playwright's own way to block service workers reads navigator.serviceWorker, which throws in the app's sandboxed frame
      await ctx.addInitScript(()=>{ delete Navigator.prototype.serviceWorker; });
      if(part==="card" || part==="app") await ctx.addInitScript(()=>Object.defineProperty(navigator, "connection", {value:{saveData:true}}));
      // As in a browser whose settings turn WebGL off
      if(!webgl) await ctx.addInitScript(()=>{ const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function(kind, ...more){ return /webgl/.test(kind) ? null : get.call(this, kind, ...more); }; });
      ctx.on("page", page=>page.on("pageerror", err=>errors.push(err.message)));
    }
    await context.addInitScript(()=>{ try{ localStorage.setItem("ngpt_key", "nano-offline-fixture"); }catch{} });
    const cors = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"*" };
    await context.route("**/*", route=>{
      const req = route.request(), url = new URL(req.url());
      if(url.origin===origin && req.method()==="GET") return route.continue();
      if(url.hostname!=="nano-gpt.com") return route.abort();
      if(req.method()==="OPTIONS") return route.fulfill({ status:204, headers:cors });
      if(/balance/.test(url.pathname)) return route.fulfill({ headers:cors, json:{ usd_balance:10 } });
      if(req.method()==="GET") return route.fulfill({ headers:cors, json:{ data:url.pathname==="/api/v1/image-models" ? [{ id:PICTURE, name:"Offline picture", architecture:{ modality:"text->image" }, pricing:{ per_image:{ "1024x1024":0.04 } }, supported_parameters:{ resolutions:["1024x1024"] } }] : [] } });
      sent.push(url.pathname);
      return url.pathname==="/v1/images/generations" ? route.fulfill({ headers:cors, json:{ data:[{ b64_json:picture }], cost:0.04 } }) : route.abort();
    });
    const page = await context.newPage(), fetched = [];   // what the page has asked this site for that belongs to a Lettering card
    page.on("request", req=>{ const at = new URL(req.url()).pathname; if(/^\/vendor\/(lettering|righteous)\//.test(at)) fetched.push(at.replace("/vendor/", "")); });
    const news = ()=> fetched.splice(0).sort().join();
    page.on("console", m=>{ if(/Content Security Policy/.test(m.text())) errors.push(m.text()); });
    const load = async graph=>{ await page.goto("about:blank"); await page.goto(open(origin + "/?product=off&na=0", graph), { waitUntil:"domcontentloaded" }); await page.waitForFunction(n=> typeof graph==="object" && graph.nodes.filter(x=>x.el).length===n, graph.nodes.length); };
    const hold = (id, x, y)=> page.evaluate(([id, x, y])=>{ const n = byId(id); scale = 1; panX = x - n.x; panY = y - n.y; applyWorld(); redraw(); }, [id, x, y]);
    const done = id=> page.waitForFunction(id=> !["run", "running", "idle"].includes(byId(id).el.dataset.status), id);
    // A fold tells the card a moment after it opened.
    const seen = async id=> { await page.waitForTimeout(80); return page.evaluate(id=>{ const all = (q)=> [...byId(id).el.querySelectorAll(q)].filter(x=>x.checkVisibility()).map(x=>x.textContent.trim()); return [all(".col.in .prow").join(), all(".body label, .body summary").join()]; }, id); };

    if(webgl){
      // A living finish draws here, and an app carries it with the notice of its font.
      await load({ v:1, nodes:[node("title", "vlettering", 0, { text:"Hi", finish:"neon", duration:"1", aspect:"1:1" })], links:[] });
      await hold("title", 500, 190);
      const card = page.locator('.node[data-id="title"]');
      await card.locator(".finpick").waitFor(); await page.waitForTimeout(300); assert.equal(news(), "lettering/film/shelf.webp", "a card at rest needs its little pictures only");
      await card.locator('header [data-act="run"]').click(); await done("title");
      assert.equal(news(), "lettering/card.mjs,lettering/film.mjs,lettering/film/neon.json,lettering/lettering.mjs", "a run brings the drawing and the one finish in use");
      const film = await look(card.locator(".result video"), [.6]);
      assert.ok(film.light[0] > .004 && film.width===film.height && film.width >= 720, "Neon is drawn: " + JSON.stringify(film) + await card.locator(".result").innerText());
      await shot(card, "neon");
      await page.goto(open(origin + "/play", { v:1, nodes:[node("title", "vlettering", 0, { finish:"neon", duration:"1", aspect:"1:1" })], links:[] }), { waitUntil:"domcontentloaded" });
      await page.frameLocator("#appframe").locator("#app-run").waitFor();
      const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export").click()]), file = join(dir, "neon.html"); await download.saveAs(file);
      const html = await readFile(file, "utf8");
      assert.ok(/"Midwinter tube", a cut-down and renamed copy/.test(html) && !/"Midwinter deco", a cut-down/.test(html) && html.split("SIL OPEN FONT LICENSE Version 1.1").length===3 && /painted by ParticleGAN[^]{0,200}?Copyright \(c\) 2025-2026 Martyn Garcia/.test(html), "the download carries the notices of the fonts and the finish it holds");
      const copy = await offline.newPage(); await copy.goto(pathToFileURL(file).href);
      await copy.getByLabel("Words", { exact:true }).fill("Hi"); await copy.locator("#app-run").click();
      const video = copy.locator('.card.nd-latest[data-node="title"] video').first(); await video.waitFor().catch(async ()=>{ throw new Error("the download drew nothing: " + await copy.locator("body").innerText()); });
      assert.ok((await look(video, [.6])).light[0] > .004, "and Neon is drawn offline");
      await shot(copy, "neon-download");
      assert.deepEqual([errors, sent], [[], []]);
      return;
    }

    const clip = (await read("scripts/fixtures/clipA.mp4")).toString("base64"), shapeAndLength = page=> page.evaluate(async src=>{ const v = document.createElement("video"); v.src = src; await new Promise(r=> v.onloadedmetadata = r); return [v.videoWidth/v.videoHeight, v.duration]; }, "data:video/mp4;base64," + clip);
    const graph = paid("neon");
    if(part==="card"){
    // ---- the card at rest: a clip, a picture, the words. The rest waits.
    await load({ v:1, nodes:[node("clip", "vupload", 0), node("song", "aupload", -260), node("note", "comment", 0, { text:"" })], links:[] });
    await page.waitForLoadState("load"); await page.waitForTimeout(500); assert.equal(news(), "", "without the card nothing of it is fetched");
    await page.locator("#addbtn").click(); await page.locator("#addsearch").fill("title");
    await page.locator('#addlist button[data-type="vlettering"]').click();
    const id = await page.evaluate(()=> graph.nodes.find(n=>n.type==="vlettering").id), card = page.locator(`.node[data-id="${id}"]`), fold = card.locator("summary");
    await page.evaluate(id=> Object.assign(byId(id), { x:420, y:0 }), id); await page.evaluate(id=> rerenderNode(byId(id)), id); await hold(id, 760, 60);
    const REST = "Words,Finish,Font,Place,At the end,Video settings", MORE = REST + ",Letter size,Start,Left to right (%),Top to bottom (%),Shape,Length (s),Letter color,Background color";
    assert.deepEqual(await seen(id), ["video,background", REST]);
    await shot(card, "at-rest");
    await fold.click(); assert.deepEqual(await seen(id), ["video,background,audio,material", MORE]);
    await shot(card, "unfolded");
    // Browse without words, a run, or WebGL. Only visible previews need a download.
    const picker = page.locator("#finpop"), motion = picker.getByRole("switch", {name:"Animate previews"});
    const openPicker = ()=>card.locator(".finpick").click();
    assert.equal(news(), "lettering/film/shelf.webp", "before opening, only the still shelf loads");
    const missing = "**/film/previews/neon.webp";
    await page.route(missing, r=>r.abort());
    await Promise.all([page.waitForEvent("requestfailed", r=>r.url().endsWith("/previews/neon.webp")), openPicker()]);
    const neon = picker.locator('[data-key="neon"] .finpic');
    await neon.locator("img").waitFor({state:"detached"});
    assert.match(await neon.evaluate(el=>getComputedStyle(el).backgroundImage), /shelf\.webp/, "a failed loop leaves the still selectable");
    const loop = key=>picker.locator('[data-key="'+key+'"] img').evaluate(img=>img.decode());
    await loop("marquee");
    assert.equal(await motion.isChecked(), true, "previews start on even with reduced motion and data saving");
    assert.equal(await picker.locator('[data-key="glitch"] img').count(), 0, "the last row waits for scrolling");
    await shot(picker, "finish-previews");
    await page.keyboard.press("End"); await loop("glitch");
    assert.ok(await picker.locator('[data-key="patch"] img').isHidden());
    assert.ok(news().split(",").every(p=>/^lettering\/film\/previews\/[a-z]+\.webp$/.test(p)), "no renderer, shaders or fonts");
    await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Shift+Tab");
    assert.ok(await motion.evaluate(el=>el===document.activeElement));
    await page.keyboard.press("Space");
    assert.equal(await picker.locator("img:visible").count(), 0);
    for(const [width, height] of [[320, 600], [600, 320], [1280, 900]]){
      await page.setViewportSize({width, height});
      await page.waitForFunction(()=>{
        const pop = document.getElementById("finpop"), box = pop.getBoundingClientRect();
        return box.right<=innerWidth && box.bottom<=innerHeight && pop.scrollWidth===pop.clientWidth;
      });
    }
    await picker.getByRole("button", {name:"Close"}).click();
    await page.emulateMedia({reducedMotion:"no-preference"});
    await openPicker();
    assert.equal(await motion.isChecked(), false, "the previews stay off when reopened");
    assert.equal(await picker.locator("img").count(), 0);
    await motion.check(); await loop("patch");
    await page.keyboard.press("Escape");
    assert.equal(await card.locator(".finname").innerText(), "Patch");
    // The finish, chosen by its picture with the keyboard. One undo takes it back.
    await openPicker();
    for(const key of ["ArrowRight", "ArrowRight", "ArrowRight", "Enter"]) await page.keyboard.press(key);
    await page.unroute(missing);
    assert.equal(await card.locator(".finname").innerText(), "Neon"); assert.deepEqual(await seen(id), ["video,background,audio", MORE.replace(",Letter color", "")]);
    assert.ok(await card.locator(".finpick").evaluate(b=> b===document.activeElement), "the button has the focus again");
    await page.evaluate(()=>undo()); assert.equal(await card.locator(".finname").innerText(), "Patch");
    await card.locator(".finpick").click(); await page.locator("#finpop button").last().click({ timeout:5000 }); assert.equal(await card.locator(".finname").innerText(), "Glitch", "the last picture can be reached");
    // Down goes to the row below, the canvas keeps its keys to itself, and the button and Tab close the list again
    const chosen = ()=> page.evaluate(()=> document.activeElement.dataset.key), listed = ()=> page.locator("#finpop").count();
    await page.evaluate(id=>{ byId(id).fields.finish = "patch"; refreshLetteringCards(); }, id); await card.locator(".finpick").click();
    await page.keyboard.press("ArrowDown"); assert.equal(await chosen(), "neon"); await page.keyboard.press("ArrowUp"); assert.equal(await chosen(), "patch");
    await page.keyboard.press("/"); await page.keyboard.press("Control+z"); assert.equal(await listed(), 1, "an open list has the keyboard");
    await page.keyboard.press("Tab"); assert.equal(await listed(), 0); await card.locator(".finpick").click(); assert.equal(await listed(), 1); await card.locator(".finpick").evaluate(b=>b.click()); assert.equal(await listed(), 0, "a second press closes it");
    await page.evaluate(id=>{ byId(id).fields.finish = "sparrow"; }, id); await card.locator(".finpick").click(); await page.keyboard.press("Enter"); assert.equal(await page.evaluate(id=> byId(id).fields.finish, id), "patch", "a name nobody knows gives way to the one that was shown");
    if(await card.locator("details").evaluate(d=>d.open)) await fold.click();
    // The socket for a sound comes while one is on its way, and stays once it is connected.
    const from = await page.locator('.port[data-node="song"][data-dir="out"]').boundingBox();
    const drag = async ()=>{ await page.mouse.move(from.x + from.width/2, from.y + from.height/2); await page.mouse.down(); await page.mouse.move(650, 420, { steps:5 }); assert.equal((await seen(id))[0], "video,background,audio"); };
    await drag(); await page.keyboard.press("Escape"); await page.mouse.up(); assert.equal((await seen(id))[0], "video,background");
    await drag(); const to = await card.locator('[data-port="audio"]').boundingBox(); await page.mouse.move(to.x + 4, to.y + 4, { steps:4 }); await page.mouse.up(); assert.equal((await seen(id))[0], "video,background,audio");
    await page.evaluate(()=> graph.links.slice().forEach(l=>removeLink(l.id))); assert.equal((await seen(id))[0], "video,background");

    // ---- words alone: they arrive, stand and leave
    // The film before stays on the card until the new one is there, so wait for another film or a message.
    const run = async ()=>{
      const before = await page.evaluate(id=> byId(id).out?.video ?? null, id); await card.locator('header [data-act="run"]').click();
      await page.waitForFunction(([id, before])=>{ const n = byId(id); return n.el.dataset.status==="error" || (n.out?.video && n.out.video!==before); }, [id, before]); await done(id);
    };
    await run(); await card.getByText("Type some words first.").waitFor();
    await card.getByLabel("Words", { exact:true }).fill("Open late");
    await page.evaluate(id=>{ byId(id).fields.duration = "2"; }, id);
    await run();
    const alone = await look(card.locator(".result video"), [0, .5, .999]);
    assert.ok(alone.kind==="ftyp" && alone.poster && alone.width===1280 && alone.height===720 && Math.abs(alone.seconds - 2) < .1, JSON.stringify(alone));
    assert.ok(alone.light[0] < .001 && alone.light[1] > .03 && alone.light[2] < .001, "the words come and go: " + alone.light);
    if(!await card.locator("details").evaluate(d=>d.open)) await fold.click();
    await card.getByLabel("Start", { exact:true }).selectOption({ label:"Already there" }); await run();
    const there = await look(card.locator(".result video"), [0, .5]); assert.ok(there.light[0] > .03, "the words stand in the first picture: " + there.light);
    await card.getByLabel("Start", { exact:true }).selectOption({ label:"Arrive" }); await fold.click();
    // ---- over a clip: its shape and length count, and the controls that would do nothing go away
    await page.evaluate(([id, clip])=>{ byId("clip").fields.video = "data:video/mp4;base64," + clip; connect("clip", "video", id, "video"); }, [id, clip]);
    assert.deepEqual(await seen(id), ["video", REST]); await fold.click(); assert.equal((await seen(id))[1], REST + ",Letter size,Start,Left to right (%),Top to bottom (%),Shape,Letter color");
    const own = await shapeAndLength(page);
    await run();
    const over = await look(card.locator(".result video"), [.5]);
    assert.ok(Math.abs(over.width/over.height - own[0]) < .02 && Math.abs(over.seconds - own[1]) < .12, "the clip decides the shape and the length: " + JSON.stringify([over, own]));
    await shot(card, "over-a-clip");
    // A shape picked on purpose crops the clip. Auto keeps the clip's own.
    await card.getByLabel("Shape", { exact:true }).selectOption({ label:"9:16" }); await run();
    const tall = await look(card.locator(".result video"), [.5]); assert.ok(Math.abs(tall.width/tall.height - 9/16) < .02 && Math.abs(tall.seconds - own[1]) < .12, "a chosen shape crops the clip: " + JSON.stringify(tall));
    await card.getByLabel("Shape", { exact:true }).selectOption({ label:"Auto" });

    // An SVG can carry an HTML label. Its pixels must stay readable for the light meter.
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="white"/><foreignObject width="90" height="40"><p xmlns="http://www.w3.org/1999/xhtml">hi</p></foreignObject></svg>';
    await load({ v:1, nodes:[node("bg", "upload", 0, { image:"data:image/svg+xml;base64," + Buffer.from(svg).toString("base64") }),
      node("words", "vlettering", 440, { text:"I", duration:"0.2", start:"there", ending:"stay", finish:"inlay" })],
      links:[wire("bg", "image", "words", "background")] });
    await page.evaluate(()=>runGroup(["bg","words"]));
    await done("words");
    const onSvg = page.locator('.node[data-id="words"] .result');
    assert.equal(await page.evaluate(()=>byId("words").el.dataset.status), "done", await onSvg.innerText());
    const readBack = await look(onSvg.locator("video"), [.5]);
    assert.deepEqual([readBack.width, readBack.height], [960, 720]);
    assert.ok(readBack.light[0] > .8, "the white SVG fills the background");
    }
    if(part==="refused"){
    // ---- a finish that can't be drawn here is refused before the paid step is sent
    const say = page.locator('.node[data-id="title"] .result');
    await load(graph); await page.waitForFunction(id=> typeof catalogs==="object" && catalogs.image?.some(m=>m.id===id), PICTURE);
    for(const press of [()=>page.locator("#run").click(), ()=>page.locator('.node[data-id="title"] header [data-act="run"]').click()]){
      await press(); await say.getByText(NO_WEBGL).waitFor(); await page.waitForTimeout(400);
      assert.deepEqual([sent, await page.evaluate(()=> !!byId("pic").out?.image)], [[], false], "nothing was sent");
      await page.evaluate(()=> setStatus(byId("title"), "idle")); await page.evaluate(()=>{ byId("title").el.querySelector(".result").innerHTML = ""; });
    }
    // The same finish by its name, from a Choice
    await page.evaluate(()=>{ const c = addNode("choice", 0, 500, { options:"Candy cane\nPatch", selected:"Candy cane" }); connect(c.id, "text", "title", "finish"); });
    const loose = ()=> page.evaluate(()=> Math.max(...graph.links.map(l=>{ const c = portCenter(document.querySelector(`.port[data-node="${l.to.node}"][data-port="${l.to.port}"][data-dir="in"]`)), end = document.querySelector(`path.wire[data-link="${l.id}"]`).getAttribute("d").match(/-?[\d.]+/g).slice(-2); return Math.hypot(end[0]-c.x, end[1]-c.y); })));
    assert.ok(await loose() < 1, "every wire ends on its socket");
    await page.locator("#run").click(); await say.getByText(NO_WEBGL).waitFor(); assert.deepEqual(sent, []);
    await shot(page, "refused");
    // So are missing words, a finish nobody knows, a finish or a font that doesn't arrive, and a browser that can't save a video
    const refused = async (change, message)=>{ await page.evaluate(change); await page.evaluate(()=>{ byId("title").el.querySelector(".result").textContent = ""; }); await page.locator("#run").click(); await say.getByText(message).waitFor(); assert.deepEqual([sent, await page.evaluate(()=> !!byId("pic").out?.image)], [[], false], message); };
    const pick = name=> `graph.nodes.find(n=>n.type==="choice").fields.selected = "${name}"`;
    await refused(`${pick("Patch")}; byId("title").fields.text = " "`, "Type some words first.");
    await refused(`byId("title").fields.text = "Open late"; graph.nodes.find(n=>n.type==="choice").fields.options += "\\nSparrow"; ${pick("Sparrow")}`, "This finish isn’t known. Pick another one.");
    await page.route("**/fonts/rye-latin.woff2", route=>route.abort());
    await refused(`${pick("Patch")}; byId("title").fields.font = "western"`, "Couldn’t load the font. Check your connection and run it again.");
    // The next font in line, which lends letters, counts as well
    await page.unroute("**/fonts/rye-latin.woff2"); await page.route("**/fonts/fredoka-*.woff2", route=>route.abort());
    await refused("0", "Couldn’t load the font. Check your connection and run it again."); await page.unroute("**/fonts/fredoka-*.woff2");
    await page.evaluate(()=>{ byId("title").fields.font = ""; Object.assign(window, { heldEncoder:VideoEncoder, heldRecorder:MediaRecorder }); delete window.VideoEncoder; delete window.MediaRecorder; });
    await refused("0", "This browser can’t save this video.");
    await page.evaluate(()=>{ window.VideoEncoder = heldEncoder; window.MediaRecorder = heldRecorder; });
    // So are times past a known length, and a song this browser can't write
    await refused(`byId("title").fields.text = "[0:20] Late"`, "The words start after the video ends. Give them earlier times.");
    await page.evaluate(()=>{ byId("title").fields.text = "Open late"; byId("title").fields.font = ""; const song = addNode("aupload", 0, 600, { audio:"data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=" }); connect(song.id, "audio", "title", "audio"); window.song = song.id; Object.assign(window, { heldSound:AudioEncoder, heldRecorder:MediaRecorder }); delete window.AudioEncoder; delete window.MediaRecorder; });
    await refused("0", "This browser can’t add the sound.");
    await page.evaluate(()=>{ window.AudioEncoder = heldSound; window.MediaRecorder = heldRecorder; removeNode(window.song); });
    // With Patch the picture is bought, once, and the film is made on it.
    await page.evaluate(()=>{ graph.nodes.find(n=>n.type==="choice").fields.selected = "Patch"; });
    await page.locator("#run").click(); await page.waitForFunction(()=> byId("title").out?.video); assert.deepEqual(sent.splice(0), ["/v1/images/generations"]);

    }
    if(part==="spot"){
    // ---- X and Y: typed on the card, or brought by a wire. Y takes over from Place.
    const at = (x, y)=>({ v:1, nodes:[node("x", "text", 0, { text:x }), node("y", "text", 0, { text:y }), node("title", "vlettering", 420, { text:"Open late", duration:"1", start:"there", ending:"stay" }), node("sign", "lettering", 900, { text:"Open late" })], links:["title", "sign"].map(to=> wire("x", "text", to, "x")) });
    await load(at("30%", "70")); await hold("title", 200, 40);
    const card = page.locator('.node[data-id="title"]'), sign = page.locator('.node[data-id="sign"]'), film = card.locator(".result video"), place = card.getByLabel("Place", { exact:true }), high = card.getByLabel("Top to bottom (%)", { exact:true });
    const make = async id=>{ const before = await page.evaluate(id=> Object.values(byId(id).out || {})[0] ?? null, id); await page.evaluate(id=>{ runGroup([id]); }, id); await page.waitForFunction(([id, before])=>{ const n = byId(id), now = Object.values(n.out || {})[0]; return n.el.dataset.status==="error" || (n.el.dataset.status==="done" && now && now!==before); }, [id, before]); };
    assert.ok(await card.locator("details").evaluate(d=>d.open), "a wired setting is in sight"); assert.match(await card.locator(".wire-chip:visible").innerText(), /30%/);
    await place.selectOption({ label:"Bottom" }); await make("title"); const low = await middle(film); assert.ok(low.whole && low.y > 80 && Math.abs(low.x-30) < 4, "a wired X, and Place for the height: " + JSON.stringify(low));
    await high.fill("25"); await high.press("Tab"); assert.equal(await place.isVisible(), false, "a height of its own takes the place of Place");
    await make("title"); near(await middle(film), 30, 25, "the film"); await shot(card, "spot");
    await high.fill(""); await high.press("Tab"); assert.equal(await place.isVisible(), true);
    await page.evaluate(()=> ["title", "sign"].forEach(id=> connect("y", "text", id, "y"))); assert.equal(await place.isVisible(), false, "so does a wired one");
    await page.evaluate(()=>{ byId("title").fields.size = "small"; }); await make("title"); near(await middle(film), 30, 70, "both wired");
    await make("sign"); near(await middle(sign.locator(".result img").first()), 30, 70, "the picture"); await shot(sign, "spot-picture");
    // A text that is no place stops the step and says what is
    await page.evaluate(()=>{ byId("y").fields.text = "near the door"; }); await page.evaluate(()=>{ runGroup(["title"]); });
    await card.getByText("Top to bottom (%) got “near the door” from its wire. Use one number from 0 to 100.").first().waitFor();
    // A see-through picture is no larger than its words: X and Y have nothing to say until a background is there.
    await page.goto("about:blank"); await load({ v:1, nodes:[node("photo", "upload", 0), node("sign", "lettering", 420, { text:"Open late", x:"20" })], links:[] });
    const across = sign.getByLabel("Left to right (%)", { exact:true }), ground = sign.getByLabel("Background", { exact:true }); assert.ok(await across.isVisible());
    await ground.selectOption({ label:"See-through" }); assert.equal(await across.isVisible(), false, "a cutout has no place"); await page.evaluate(()=> connect("photo", "image", "sign", "background")); assert.ok(await across.isVisible(), "a background brings them back");
    await page.goto("about:blank"); await page.goto(open(origin + "/play", { v:1, nodes:[node("sign", "lettering", 0, { text:"Open late" })], links:[] }), { waitUntil:"domcontentloaded" });
    { const app = page.frameLocator("#appframe"), across = app.getByLabel("Left to right (%)", { exact:true }); await app.locator("#app-run").waitFor(); await app.locator("details:not([open]) > summary").evaluateAll(all=> all.forEach(s=> s.click())); assert.ok(await across.isVisible());
      await app.getByLabel("Background", { exact:true }).selectOption({ label:"See-through" }); assert.equal(await across.isVisible(), false, "nor in the app"); }
    // The app reads the wires the same way. Without them it offers both, and Place while the height is open.
    await page.goto("about:blank"); await page.goto(open(origin + "/play", { ...at("30%", "70"), links:["title", "sign"].flatMap(to=> ["x", "y"].map(port=> wire(port, "text", to, port))) }), { waitUntil:"domcontentloaded" });
    const app = page.frameLocator("#appframe"), result = (id, tag)=> app.locator(`.card.nd-latest[data-node="${id}"] ${tag}`).first(); await app.locator("#app-run").click();
    near(await middle(result("sign", "img")), 30, 70, "the app's picture"); near(await middle(result("title", "video")), 30, 70, "the app's film");
    await page.goto("about:blank"); await page.goto(open(origin + "/play", { v:1, nodes:[node("title", "vlettering", 0, { text:"Open late", duration:"1", start:"there", ending:"stay", x:"70" })], links:[] }), { waitUntil:"domcontentloaded" });
    await app.locator("#app-run").waitFor(); await app.locator("details:not([open]) > summary").evaluateAll(all=> all.forEach(s=> s.click()));
    const own = app.getByLabel("Top to bottom (%)", { exact:true }), spot = app.getByLabel("Place", { exact:true }); assert.ok(await spot.isVisible() && await own.isVisible(), "the app offers both");
    await own.fill("30"); await own.press("Tab"); assert.equal(await spot.isVisible(), false); await app.locator("#app-run").click(); near(await middle(result("title", "video")), 70, 30, "set in the app");
    await shot(page, "spot-app");
    }
    if(part==="app"){
    // ---- the app says the same, and draws a cloth finish in the preview and offline
    await page.goto(open(origin + "/play", graph), { waitUntil:"domcontentloaded" });
    const app = page.frameLocator("#appframe"); await app.locator("#app-run").click();
    await app.getByText(NO_WEBGL).first().waitFor(); await page.waitForTimeout(400); assert.deepEqual([sent, await app.getByText("Done", { exact:false }).count()], [[], 0], "the app sent nothing and says only that");
    await shot(page, "app-refused");
    await page.goto("about:blank"); await page.goto(open(origin + "/play", { ...paid("patch"), nodes:paid("patch").nodes.map(n=> n.id==="title" ? { ...n, fields:{ ...n.fields, text:"" } } : n) }), { waitUntil:"domcontentloaded" });
    await app.getByLabel("Words", { exact:true }).fill("Open late"); await app.locator("#app-run").click();
    await app.locator('.card.nd-latest[data-node="title"] video').first().waitFor(); assert.deepEqual(sent.splice(0), ["/v1/images/generations"]);
    await page.goto("about:blank"); await page.goto(open(origin + "/play", { v:1, nodes:[node("clip", "vupload", 0), node("title", "vlettering", 420)], links:[wire("clip", "video", "title", "video")] }), { waitUntil:"domcontentloaded" });
    await app.locator("#app-run").waitFor();
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export").click()]), file = join(dir, "title.html"); await download.saveAs(file);
    const html = await readFile(file, "utf8"); assert.ok(/The Fredoka Project Authors/.test(html) && html.split("SIL OPEN FONT LICENSE Version 1.1").length===2 && !/Midwinter/.test(html.match(/window\.NoodleFilm[\s\S]*?\n<\/script>/)?.[0] ?? "Midwinter"), "the fonts in the download have their notice, and no finish file came along");
    const copy = await offline.newPage(); await copy.goto(pathToFileURL(file).href);
    for(const view of [app, copy]){
      await view.locator("details.opt > summary").click();
      const pictures = view.locator(".cloth-pic img");
      assert.ok(await view.getByLabel("Animate previews").isChecked(), "video apps open with previews on");
      assert.equal(await view.locator(".cloth-pic img:visible").count(), 3);
      assert.ok(await pictures.evaluateAll(async list=>{
        await Promise.all(list.map(img=>img.decode()));
        return list.every(img=>img.src.startsWith("data:image/webp;base64,"));
      }), "an app carries the three looping previews offline");
      await view.getByLabel("Animate previews").uncheck();
      assert.equal(await view.locator(".cloth-pic img:visible").count(), 0);
      await view.locator("details.opt > summary").click();
    }
    await copy.locator("input[type=file]").first().setInputFiles({ name:"clip.mp4", mimeType:"video/mp4", buffer:Buffer.from(clip, "base64") });
    await copy.getByLabel("Words", { exact:true }).fill("Open late"); await copy.locator("#app-run").click();
    const video = copy.locator('.card.nd-latest[data-node="title"] video').first(); await video.waitFor().catch(async ()=>{ throw new Error("the download drew nothing: " + await copy.locator("body").innerText()); });
    assert.ok(Math.abs((await look(video, [.5])).seconds - (await shapeAndLength(page))[1]) < .12); await shot(copy, "download");
    }
    assert.deepEqual([errors, sent], [[], []]);
  } catch(error) {
    if(shots) for(const [i, p] of context.pages().entries()) await p.screenshot({ path:join(shots, `video-failed-${part}-${i}.png`) }).catch(()=>{});
    if(errors.length) error.message += "\npage errors: " + errors.join("\n");
    throw error;
  } finally {
    await Promise.all([context.close(), offline.close()]);
    await rm(dir, { recursive:true, force:true });
  }
}
