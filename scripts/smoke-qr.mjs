// The QR code card: a code drawn signed out in the editor, on its own and on a picture, then in an app and a download.
// Each picture is read back square by square here, by the same rule as the card. No scanner app is involved.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { SIZE, contents, qr, readBack, squaresFor } from "../vendor/qr/qr.mjs";

const LINK = "nanoodle.com";
const pixels = (img) => img.evaluate(async (el) => { // read in the page the picture is in
  await el.decode();
  const c = Object.assign(document.createElement("canvas"), { width:el.naturalWidth, height:el.naturalHeight }), g = c.getContext("2d");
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
    await run(); await done();
    await card.getByText("Type a link or some text for the QR code.").waitFor();
    assert.equal(await card.getByLabel("Place on the picture").isVisible(), false, "no place to choose without a picture");
    await card.getByLabel("Link or text").fill(LINK);
    await card.getByLabel("Look").selectOption({ label:"Marble inlay" });
    await next(null); await holds(result, LINK);
    await shot(card, "editor");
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
    // The app: the text is an input, the look and place are settings. A download draws with no network connection.
    const graph = await page.evaluate((id)=>{ byId(id).fields.text = ""; byId(id).fields.look = "velvet"; return serializeGraph(); }, id);
    await page.goto(origin + "/play#g=" + gzipSync(JSON.stringify(graph)).toString("base64url"), { waitUntil:"domcontentloaded" });
    const app = page.frameLocator("#appframe");
    await app.locator("#app-run").waitFor();
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export").click()]);
    const file = join(dir, "qr.html"); await download.saveAs(file);
    const copy = await offline.newPage(); await copy.setViewportSize({ width:390, height:844 }); await copy.goto(pathToFileURL(file).href);
    for(const [name, view] of [["app", app], ["download", copy]]){
      await view.getByLabel("Link or text").fill(LINK);
      await view.getByLabel("Picture", { exact:true }).setInputFiles({ name:"picture.png", mimeType:"image/png", buffer:Buffer.from(photo.split(",")[1], "base64") });
      await view.locator(".file-prev img").first().waitFor();
      await view.locator("#app-run").click();
      const picture = view.locator(`.card.nd-latest[data-node="${id}"] img`).first();
      await picture.waitFor().catch(async ()=>{ throw new Error(name + " drew nothing: " + await view.locator("body").innerText()); });
      await holds(picture, LINK, topLeft);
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
