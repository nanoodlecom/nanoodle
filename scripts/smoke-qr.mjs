// The QR code card: a code drawn signed out in the editor, on its own and on a picture, then in an app and a download.
// Each picture is read back square by square here, by the same rule as the card. No scanner app is involved.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { LOOKS, MATERIALS, SIZE, contents, qr, readBack, squaresFor } from "../vendor/qr/qr.mjs";

const LINK = "nanoodle.com";
const pixels = (img) => img.evaluate(async (el) => { // read in the page the picture is in
  if (el.decode) await el.decode();
  const c = Object.assign(document.createElement("canvas"), { width:el.naturalWidth || el.width, height:el.naturalHeight || el.height }), g = c.getContext("2d");
  g.drawImage(el, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let s = ""; for(let i=0; i<d.length; i+=32768) s += String.fromCharCode(...d.subarray(i, i+32768));
  return { width:c.width, height:c.height, data:btoa(s) };
});
async function holds(img, text, tile){ // tile: where the code sits on a picture
  const p = await pixels(img), d = Buffer.from(p.data, "base64"), squares = squaresFor(qr(contents(text))), n = Math.sqrt(squares.length), cell = Math.floor(SIZE / n), at = (SIZE - n * cell) >> 1;
  const [size, c, x, y] = tile ? tile(p, n) : [SIZE, cell, at, at];
  assert.deepEqual([p.width, p.height], [size, size]);
  const read = readBack(d, p.width, squares, c, x, y);
  assert.ok(read.ok, "the code holds the text: " + JSON.stringify(read));
}

async function previewHolds(scope, text) {
  const canvas = scope.locator("[data-qr-preview] canvas");
  await canvas.waitFor();
  const p = await pixels(canvas), squares = squaresFor(qr(contents(text))), cell = p.width / Math.sqrt(squares.length);
  assert.ok(p.width < SIZE && p.width === p.height && Number.isInteger(cell));
  assert.ok(readBack(Buffer.from(p.data, "base64"), p.width, squares, cell, 0, 0).ok, "the live preview holds the current text");
}
async function pickMaterial(scope, button, key) {
  await button.click();
  const sheet = scope.locator("dialog.qr-choices[open]");
  const samples = sheet.locator("button[data-qr-key]:not([data-qr-key=plain],[data-qr-key=more],[data-qr-key=own])");
  assert.deepEqual(await samples.evaluateAll(all => all.map(b => b.dataset.qrKey)), Object.keys(MATERIALS));
  assert.equal(await samples.evaluateAll(all => new Set(all.map(b => getComputedStyle(b.firstChild).backgroundPosition)).size), 25);
  await sheet.locator('[data-qr-key="' + key + '"]').click();
}

export async function verifyQr(browser, { origin }){
  const context = await browser.newContext({ locale:"en-US", viewport:{ width:1280, height:900 } });
  const offline = await browser.newContext({ locale:"en-US", offline:true });
  const dir = await mkdtemp(join(tmpdir(), "nanoodle-qr-")), shots = process.env.NANOODLE_SMOKE_ARTIFACTS && resolve(process.env.NANOODLE_SMOKE_ARTIFACTS, "qr");
  const errors = [];
  if(shots) await mkdir(shots, { recursive:true });
  const shot = (what, name)=> shots ? what.screenshot({ path:join(shots, name + ".png") }) : null;
  try {
    for(const ctx of [context, offline]){
      ctx.setDefaultTimeout(120_000);   // without a graphics card the network takes a while
      await ctx.addInitScript(()=>{ delete Navigator.prototype.serviceWorker; });
      ctx.on("page", page=>page.on("pageerror", err=>errors.push(err.message)));
    }
    await context.route("**/*", route=>{
      const req = route.request();
      if(req.method()!=="GET") errors.push(req.method() + " " + req.url());
      return new URL(req.url()).origin===origin && req.method()==="GET" ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.on("console", m=>{ if(/Content Security Policy/.test(m.text())) errors.push(m.text()); });
    await page.goto(origin + "/?product=off&na=0#g=" + gzipSync(JSON.stringify({ v:1, nodes:[{ id:"note", type:"comment", x:40, y:900, fields:{ text:"" } }], links:[] })).toString("base64url"), { waitUntil:"domcontentloaded" });
    await page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
    // The add menu finds it by what it is for.
    await page.locator("#addbtn").click();
    await page.locator("#addsearch").fill("scan");
    await page.locator('#addlist button[data-type="qr"]').click();
    const id = await page.evaluate(()=> graph.nodes.find(n=>n.type==="qr").id), card = page.locator(`.node[data-id="${id}"]`);
    await page.evaluate((id)=>{ const n = byId(id); scale = 1; panX = 500 - n.x; panY = 40 - n.y; applyWorld(); redraw(); }, id);
    const run = ()=> card.locator('header [data-act="run"]').click(), result = card.locator(".result img").first(), done = ()=> page.waitForFunction(id=> !["running","idle"].includes(byId(id).el.dataset.status), id);
    const next = async (was)=>{ await run(); await page.waitForFunction(([id, was])=> byId(id).out?.image && byId(id).out.image!==was && byId(id).el.dataset.status==="done", [id, was]); };
    // Explore without running a card, asking for weights or setting its result.
    const before = [];
    page.on("request", req=>{ if(/texture-net.*\.json/.test(req.url())) before.push(req.url()); });
    const text = card.getByLabel("Link or text"), row = card.locator(".qr-looks");
    await row.waitFor();
    assert.deepEqual(await row.locator("button").evaluateAll(all=> all.map(b=> b.dataset.qrLook)), Object.keys(LOOKS));
    await text.fill("example.net");
    await row.locator("[data-qr-look=walnut]").click();
    await row.locator("[data-qr-look=walnut]").press("ArrowRight");
    assert.equal(await card.getByLabel("Look").inputValue(), "velvet");
    await previewHolds(card, "example.net");
    await pickMaterial(page, card.locator(".qr-browse").first(), "slate");
    await pickMaterial(page, card.locator(".qr-browse").last(), "ice");
    await text.fill(LINK);
    await previewHolds(card, LINK);
    assert.deepEqual(await page.evaluate(id=> {
      const n = byId(id);
      return [n.fields.codeTexture, n.fields.backTexture, n.el.dataset.status, !!n.out.image];
    },id), ["slate","ice","idle",false]);
    assert.deepEqual(before, []);
    await shot(card,"preview");
    await text.fill("");
    await card.locator("[data-qr-preview] canvas").waitFor({state:"hidden"});
    await run(); await done();
    await card.getByText("Type a link or some text for the QR code.").waitFor();
    assert.equal(await card.getByLabel("Place on the picture").isVisible(), false, "no place to choose without a picture");
    await card.getByLabel("Link or text").fill(LINK);
    await card.getByLabel("Look").selectOption({ label:"Marble inlay" });
    await next(null); await holds(result, LINK);
    await shot(card, "editor");
    // Other textures and colors. Two plain ones need no network, so this is quick, and the picture has exactly those colors.
    const code = card.getByLabel("Code: Texture"), behind = card.getByLabel("Background: Texture"), look = card.getByLabel("Look"), fields = ()=> page.evaluate(id=>{ const { text, ...f } = byId(id).fields; return f; }, id);
    assert.deepEqual([await code.inputValue(), await behind.inputValue()], ["blackMarble", "whiteMarble"], "the look's own materials show");
    await code.selectOption({ label:"Plain color" }); await behind.selectOption({ label:"Plain color" });
    await card.getByLabel("Code: Color").fill("#103a5e"); await card.getByLabel("Background: Color").fill("#fff3b0");
    assert.equal(await look.inputValue(), "custom"); assert.deepEqual(await fields(), { look:"marble", codeTexture:"plain", backTexture:"plain", codeColor:"#103a5e", backColor:"#fff3b0" });
    const hint = card.locator("[data-qr-hint]"), corner = async ()=>{ const p = await pixels(result); return [...Buffer.from(p.data, "base64").subarray(0, 3)]; };
    await next(await result.getAttribute("src")); await holds(result, LINK);
    assert.ok((await corner()).every((v, i)=> Math.abs(v - [255, 243, 176][i]) < 4), "the background has the chosen color"); await hint.getByText("Scan it with your phone before you print it.").waitFor();
    await shot(card, "editor-own-colors");
    await card.getByLabel("Background: Color").fill("#123c60"); await next(await result.getAttribute("src")); await holds(result, LINK);
    await hint.getByText("The colors were too close to scan, so they were moved apart.").waitFor();
    await card.getByLabel("Background: Color").fill("#000000"); await card.getByLabel("Code: Color").fill("#ffd23f"); await next(await result.getAttribute("src"));
    await hint.getByText("Light on dark: some scanner apps can’t read this. Try yours first.").waitFor();
    const back = card.locator(".qrside").nth(1).getByRole("button", { name:"Use the usual color" }); await back.click(); assert.equal(await back.isVisible(), false); assert.equal((await fields()).backColor, undefined);
    await page.evaluate(()=> undo()); assert.equal((await fields()).backColor, "#000000", "one Undo brings a color back");
    await look.selectOption({ label:"Marble inlay" }); assert.deepEqual(await fields(), { look:"marble" }, "a look starts again from itself"); assert.equal(await code.inputValue(), "blackMarble");
    // All the textures: the Texture maker opens for this side and hands back a recipe.
    await code.selectOption({ label:"More textures…" }); await page.locator("#texstudio[open]").waitFor(); await page.locator('#texstudio [data-tx="use"]:not([disabled])').click();
    await page.locator("#texstudio[open]").waitFor({ state:"hidden" }); await page.waitForFunction(id=> byId(id).fields.codeTexture?.a>=0, id); assert.equal(await code.inputValue(), "own");
    const own = (await fields()).codeTexture; assert.equal(own.v, 3, "a new texture"); await next(await result.getAttribute("src")); await holds(result, LINK);   // beside the look's own material, which an older network draws
    await shot(card, "editor-own-texture");
    await look.selectOption({ label:"Marble inlay" });
    // On a picture, in the place that was chosen.
    const photo = await page.evaluate((id)=>{
      const c = Object.assign(document.createElement("canvas"), { width:800, height:800 }), g = c.getContext("2d"), sky = g.createLinearGradient(0, 0, 0, 800);
      sky.addColorStop(0, "#123a6b"); sky.addColorStop(1, "#e08a4a"); g.fillStyle = sky; g.fillRect(0, 0, 800, 800);
      const url = c.toDataURL(); connect(addNode("upload", -380, 60, { image:url }).id, "image", id, "image"); return url;
    }, id);
    await card.getByLabel("Place on the picture").selectOption({ label:"Top left" });
    const was = await result.getAttribute("src"), topLeft = (p, n)=> [800, Math.max(6, Math.round(240 / n)), 36, 36];
    await next(was); await holds(result, LINK, topLeft);
    await shot(card, "editor-on-a-picture");
    // The app: the text is an input. The look, the color its author changed and the place are settings. A download draws with no network connection.
    const graph = await page.evaluate((id)=>{ byId(id).fields.text = ""; byId(id).fields.look = "velvet"; byId(id).fields.backColor = "#ffe3ee"; return serializeGraph(); }, id);
    const weights = [];
    let corrupt = true;
    await context.route(/\/vendor\/texture\/texture-net(-2)?\.json$/, route=>{
      weights.push(route.request().url().endsWith("-2.json") ? 2 : 1);
      return corrupt ? route.fulfill({ contentType:"application/json", body:"{}" }) : route.continue();
    });
    // Plain can run even with the weights unavailable. A v3 code on the closed branch must not cause a request.
    const plain = { v:1, nodes:[
      { id:"choice", type:"text", fields:{ text:"Plain" } },
      { id:"which", type:"compare", fields:{ op:"equals", value:"Plain" } },
      { id:"plain", type:"qr", fields:{ text:LINK, look:"plain" } },
      { id:"other", type:"qr", fields:{ text:LINK, codeTexture:own } }
    ], links:[["choice","text","which","text"],["which","yes","plain","runIf"],["which","no","other","runIf"]]
      .map(([a,b,c,d],i)=>({ id:"l"+i, from:{ node:a, port:b }, to:{ node:c, port:d } })) };
    const branch = await context.newPage(), preview = branch.frameLocator("#appframe");
    await branch.goto(origin + "/play#g=" + gzipSync(JSON.stringify(plain)).toString("base64url"), { waitUntil:"domcontentloaded" });
    await preview.locator("#app-run").click();
    await holds(preview.locator('.card.nd-latest[data-node="plain"] img').first(), LINK);
    assert.deepEqual(weights, [], "a skipped QR code and a plain one need no network");
    // Exercise the real sandbox, integrity check and worker, without another full-size drawing.
    const swatch = ()=>preview.locator("body").evaluate(async ()=>{
      const t = await window.NoodleQr.texture();
      return (await t.render({ net:2, particle:491, size:32 })).width;
    });
    await assert.rejects(swatch(), /Check your connection/);
    corrupt = false;
    assert.equal(await swatch(), 32);
    assert.deepEqual(weights, [2, 2], "a broken copy retries only the selected network");
    await branch.close();
    weights.length = 0;
    await page.goto(origin + "/play#g=" + gzipSync(JSON.stringify(graph)).toString("base64url"), { waitUntil:"domcontentloaded" });
    const app = page.frameLocator("#appframe");
    await app.locator("#app-run").waitFor();
    assert.deepEqual(weights, [], "a textured look can open before its weights are available");
    const copy = await offline.newPage(); await copy.setViewportSize({ width:390, height:844 });
    for(const [name, view] of [["app", app], ["download", copy]]){
      if(view===copy){
        const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export").click()]);
        const file = join(dir, "qr.html"); await download.saveAs(file);
        await copy.goto(pathToFileURL(file).href);
      }
      const already = weights.slice();
      await view.getByLabel("Link or text").fill(LINK);
      await view.locator("details.opt > summary").click();
      await view.locator("[data-qr-look=cotton]").click();
      await previewHolds(view, LINK);
      await view.locator("[data-qr-look=velvet]").click();
      await view.locator("details.opt > summary").click();
      assert.deepEqual(weights, already, "browsing the looks needs no network");
      await view.getByLabel("Picture", { exact:true }).setInputFiles({ name:"picture.png", mimeType:"image/png", buffer:Buffer.from(photo.split(",")[1], "base64") });
      await view.locator(".file-prev img").first().waitFor();
      assert.equal(await view.getByLabel("Background color").inputValue(), "#ffe3ee", name + " offers the color its author changed");
      await view.locator("#app-run").click();
      const picture = view.locator(`.card.nd-latest[data-node="${id}"] img`).first();
      await picture.waitFor().catch(async ()=>{ throw new Error(name + " drew nothing: " + await view.locator("body").innerText()); });
      await holds(picture, LINK, topLeft);
      assert.deepEqual(weights, [1], "the app and export share one download of network 1");
      await shot(name==="app" ? page : copy, name);
    }
    assert.deepEqual(errors, []);
    console.log("✓ QR code: read back from the editor, on its own and on a picture, and from the app and a download");
  } catch(error) {
    if(shots) for(const [i, p] of [...context.pages(), ...offline.pages()].entries()) await p.screenshot({ path:join(shots, `failed-${i}.png`) }).catch(()=>{});
    throw error;
  } finally {
    await Promise.all([context.close(), offline.close()]);
    await rm(dir, { recursive:true, force:true });
  }
}
