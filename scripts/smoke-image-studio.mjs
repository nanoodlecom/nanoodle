#!/usr/bin/env node
// Real editor, worker, upload, download, app and file paths. No account, external
// requests, synthetic inference, server-side renderer or model API is needed.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { localEditor } from "./studio-preview.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const artifacts = process.env.NANOODLE_SMOKE_ARTIFACTS;
const out = artifacts ? resolve(artifacts,"image-studio") : await mkdtemp(join(tmpdir(),"studio-"));
await mkdir(out,{ recursive:true });
const { origin,server } = await localEditor();
let browser;
try {
  browser = await chromium.launch({
    headless:true, executablePath:process.env.NANOODLE_CHROMIUM || undefined,
    args:["--disable-background-networking","--enable-unsafe-swiftshader","--disable-dev-shm-usage",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"]
  });
  const context = await browser.newContext({ locale:"en-US", viewport:{ width:1320,height:890 } });
  const assets = [], problems = [];
  context.setDefaultTimeout(90000);
  await context.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() !== "GET") problems.push("unexpected method " + request.method());
    if (url.href === pathToFileURL(join(out,"app.html")).href) return route.continue();
    if (url.origin === origin && request.method() === "GET") {
      if (url.pathname.startsWith("/vendor/studio/")) assets.push(url.pathname);
      return route.continue();
    }
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", e => problems.push(e.message));
  page.on("dialog", async d => { problems.push(d.message()); await d.dismiss(); });
  const shot = name => artifacts ? page.screenshot({ path:join(out,name+".png") }) : null;
  const modal = page.locator("#image-studio");
  const tab = key => modal.locator('[data-mode="'+key+'"]');
  const button = name => modal.getByRole("button",{ name,exact:true });
  const field = key => modal.locator('[data-setting="'+key+'"]');
  const ready = () => modal.locator(".is-actions button:first-child:not([disabled])").waitFor();
  const still = () => modal.locator(".is-stage canvas").evaluate(c => c.toDataURL());
  const painted = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const status = () => modal.locator(".is-status").innerText();
  async function clickCard(id, action) {
    // Panning to the new card can put its older source offscreen.
    const target = page.locator('[data-id="'+id+'"] ['+action+']');
    await target.waitFor();
    const r = await target.boundingBox(), viewport = page.viewportSize();
    if (r.x < 0 || r.y < 95 || r.x + r.width > viewport.width || r.y + r.height > viewport.height - 70)
      await page.keyboard.press("f");
    await target.click({timeout:12000});
  }
  const runStudio = id => clickCard(id,"data-studio");
  const edit = id => clickCard(id,"data-studio-edit");
  const exit = async () => {
    await page.keyboard.press("Escape");
    await modal.waitFor({ state:"detached" });
  };
  const capture = async (trigger,name) => {
    const [download] = await Promise.all([page.waitForEvent("download"),trigger()]);
    const file = join(out,name);
    await download.saveAs(file);
    return readFile(file);
  };
  const stroke = async points => {
    const box = await modal.locator(".is-stage canvas").boundingBox();
    const move = ([x,y]) => page.mouse.move(box.x+x*box.width,box.y+y*box.height,{steps:5});
    await move(points[0]);
    await page.mouse.down();
    for (const target of points.slice(1)) await move(target);
    await page.mouse.up();
    await ready();
  };
  await page.goto(origin + "/studio");
  await page.locator("[data-id=n1] [data-studio]").waitFor();
  assert.equal(assets.length,0,"idle editor downloaded studio files");
  await shot("start");

  // Get a real Lettering result via the ordinary Run path. Reaching the studio
  // from it should open the pen without loading layout or lighting parameters.
  await page.locator("#run").click();
  await page.locator("[data-id=n2] .result [data-studio]").waitFor();
  const before = await page.evaluate(()=>JSON.stringify(serializeGraph()));
  await runStudio("n2");
  await ready();
  assert.equal(await field("format").inputValue(),"picture");
  assert.ok(!assets.some(p=>p.endsWith(".json") && (p.includes("/layout/") || p.includes("/materials/"))));
  await exit();
  assert.equal(await page.evaluate(()=>JSON.stringify(serializeGraph())),before);

  // Stop one job. Retry from the same dialog and change model, finish and light.
  await runStudio("n1");
  await modal.locator(".is-working button").click();
  assert.match(await status(),/Stopped/);
  await button("Try again").click();
  await ready();
  assert.equal(await field("family").inputValue(),"brick");
  const neutral = await still();
  await field("model").selectOption("relief");
  await ready();
  assert.notEqual(await still(),neutral);
  await field("style").selectOption("Bricks037");
  await ready();
  const earlier = await still();
  await stroke([[.35,.35],[.1,.72]]);
  await page.waitForFunction(()=>document.querySelector('[data-setting="azimuth"]').value!=="140");
  assert.notEqual(await still(),earlier);
  const fixed = await still();
  const thumbnails = () => modal.locator("[data-map=normal] canvas,[data-map=roughness] canvas").evaluateAll(all=>all.map(c=>c.toDataURL()));
  const both = await thumbnails();
  assert.equal(await field("room").locator("option").count(),19);
  await field("room").selectOption("hamburg_canal"); await painted();
  const cool = await still();
  assert.notEqual(cool,fixed);
  await field("mix").fill("0"); await painted();
  assert.equal(await still(),fixed);
  await field("mix").fill("100");
  await field("room").selectOption("de_balie"); await painted();
  assert.notEqual(cool,await still());
  await field("roll").fill("76");
  await field("exposure").fill("0.3"); await painted();
  assert.deepEqual(await thumbnails(),both);
  assert.equal(await modal.locator(".is-room-source a").getAttribute("href"),"https://polyhaven.com/a/de_balie");
  await shot("lighting");
  const zip = await capture(()=>modal.locator("[data-map-set]").click(),"maps.zip");
  assert.equal(zip.readUInt32LE(0),0x04034b50);
  assert.ok(zip.includes(Buffer.from("normal-gl.png")) && zip.includes(Buffer.from("Bricks037")));
  assert.ok(zip.includes(Buffer.from("https://polyhaven.com/a/de_balie")) && zip.includes(Buffer.from("sourceSHA256")));
  await modal.locator("[data-map=normal]").click();
  await page.waitForFunction(()=>document.querySelector(".is-status").textContent.includes("OpenGL"));
  const normal = await capture(()=>button("Save PNG").click(),"normal.png");
  assert.equal(normal.readUInt32BE(16),256);
  assert.equal(normal.readUInt32BE(20),256);
  const originalCard = await page.evaluate(()=>byId("n1").fields.image);
  await button("Add both maps").click();
  await modal.waitFor({state:"detached"});
  const [fresh,rough] = await page.evaluate(()=>serializeGraph().nodes.slice(-2));
  assert.equal(rough.studio.settings.view,"roughness");
  assert.notEqual(rough.fields.image,fresh.fields.image);
  assert.equal(fresh.fields.image,"data:image/png;base64,"+normal.toString("base64"));
  assert.equal(fresh.studio.settings.style,"Bricks037");
  assert.equal(fresh.studio.settings.room,"de_balie");
  assert.equal(fresh.studio.settings.exposure,.3);
  assert.equal(await page.evaluate(()=>byId("n1").fields.image),originalCard);
  assert.equal(await page.evaluate(()=>graph.links.length),1);
  await page.keyboard.press("Control+z");
  await page.waitForFunction(()=>graph.nodes.length===2);
  await page.keyboard.press("Control+Shift+z");
  await page.waitForFunction(()=>graph.nodes.length===4);
  await edit(fresh.id); await ready();
  assert.equal(await field("room").inputValue(),"de_balie");
  assert.equal(await field("roll").inputValue(),"76");
  await exit();
  console.log("✓ Texture maker → Lighting → aligned ZIP, PNG, editable map");

  // Print formats, timed pen and pencil strokes, backup and re-edit.
  await runStudio("n1");
  await tab("poster").click();
  await ready();
  const privateTitle = "Ridge test 1064";
  await field("title").fill(privateTitle);
  await field("format").selectOption("story");
  await button("Next layout").click();
  await button("Try new inks").click();
  await ready();
  assert.match(await status(),/810 × 1440/);
  await button("Pencil line").click();
  await stroke([[.2,.8],[.8,.8]]);
  await button("Pen").click(); await ready();
  const plain = await still();
  await stroke([[.1,.75],[.27,.66],[.45,.76],[.6,.64],[.83,.73]]);
  assert.notEqual(plain,await still());
  await button("Undo stroke").click(); await ready();
  assert.equal(plain,await still());
  await stroke([[.19,.76],[.4,.77],[.47,.68],[.5,.76],[.81,.71]]);
  await shot("poster");
  await button("Add image card").click();
  await modal.waitFor({ state:"detached" });
  const item = await page.evaluate(()=>serializeGraph().nodes.at(-1));
  assert.deepEqual(item.studio.settings.strokes.map(a=>a.kind),["line","pen"]);
  assert.ok(item.studio.settings.strokes[1].points.length > 3);
  assert.ok(!JSON.stringify(item.studio).includes("timeMs"));
  assert.ok(await page.evaluate(()=>!JSON.stringify(shareableGraph()).includes("Ridge test 1064")));
  const backup = JSON.parse(await capture(()=>page.locator("#save").click(),"workflow.json"));
  assert.equal(backup.nodes.at(-1).studio.settings.title,privateTitle);
  await page.keyboard.press("Control+z");
  await page.waitForFunction(id=>!byId(id),item.id);
  await page.locator("#loadfile").setInputFiles(join(out,"workflow.json"));
  await page.waitForFunction(id=>byId(id)?.studio?.mode==="poster",item.id);
  await edit(item.id); await ready();
  assert.equal(await field("title").inputValue(),privateTitle);
  assert.equal(await still(),item.fields.image);
  await field("title").fill("Updated locally");
  await ready();
  await button("Update card").click();
  await modal.waitFor({state:"detached"});
  assert.equal(await page.evaluate(id=>byId(id).studio.settings.title,item.id),"Updated locally");
  console.log("✓ Lettering, composition, reformatting, inks, pen, pencil, undo, private backup and update");

  // Use that new card as the camera subject, play and scrub, then encode for real.
  await runStudio(item.id); await tab("camera").click(); await ready();
  await field("object").selectOption("book");
  const house = await still();
  await field("room").selectOption("hamburg_canal");
  assert.notEqual(await still(), house);
  await field("mix").fill("0");
  assert.equal(await still(), house);
  await field("room").selectOption("thatch_chapel");
  await field("mix").fill("80");
  const first = await still();
  assert.notEqual(first,house);
  await button("Play preview").click();
  await page.waitForFunction(()=>Number(document.querySelector(".is-strip input").value)>60);
  await modal.locator(".is-strip input").press("End");
  assert.notEqual(first,await still());
  await shot("camera");
  const movie = await capture(()=>button("Save MP4").click(),"product.mp4");
  assert.equal(movie.subarray(4,8).toString(),"ftyp");
  await ready(); await button("Add video card").click();
  await modal.waitFor({state:"detached"});
  const movieCard = await page.evaluate(()=>serializeGraph().nodes.at(-1));
  assert.equal(movieCard.type,"vupload");
  assert.equal(movieCard.fields.video,"data:video/mp4;base64,"+movie.toString("base64"));
  assert.equal(movieCard.studio.source,item.id);
  assert.equal(movieCard.studio.settings.room,"thatch_chapel");
  const video = page.locator('[data-id="'+movieCard.id+'"] video');
  await page.waitForFunction(v=>v.readyState>=1,await video.elementHandle());
  assert.deepEqual(await video.evaluate(v=>[v.videoWidth,v.videoHeight]),[768,768]);
  await shot("video-card");
  console.log("✓ Poster → Camera → playable H.264 MP4 and ordinary Video input");

  // Send the ordinary generated card through the production app packer. Local
  // pixels and studio notes must stay private. The downloaded file must accept
  // a replacement PNG and run the connected Lettering step offline.
  const graph = {v:1,nodes:[
    {...fresh,id:"cloth",name:"Material",studio:item.studio},
    {id:"letters",type:"lettering",x:600,y:100,fields:{text:"Canyon",font:"rounded",finish:"inlay"}}
  ],links:[{id:"edge",from:{node:"cloth",port:"image"},to:{node:"letters",port:"material"}}]};
  await page.goto(origin+"/play#g="+gzipSync(JSON.stringify(graph)).toString("base64url"));
  await page.frameLocator("#appframe").locator("#app-run").waitFor();
  const html = await capture(()=>page.locator("#export").click(),"app.html");
  assert.ok(!html.includes(Buffer.from(privateTitle)) && !html.includes(Buffer.from(fresh.fields.image.slice(40,200))));
  await context.setOffline(true);
  await page.goto(pathToFileURL(join(out,"app.html")).href);
  await page.locator('input[type="file"][accept*="image"]').first().setInputFiles(join(out,"normal.png"));
  await page.locator(".file-prev img").first().waitFor();
  await page.locator("#app-run").click();
  await page.locator('.card.nd-latest[data-node="letters"] img').first().waitFor();
  console.log("✓ App export strips private settings and inputs, accepts the PNG and runs offline");

  // A narrow screen with longer translated labels must keep the controls
  // usable. Use a small crop of the same generated tile for this layout check.
  const png = await page.evaluate(({rgb,width,height})=>{
    const c = Object.assign(document.createElement("canvas"),{width,height}), g = c.getContext("2d");
    const bytes = atob(rgb), image = g.createImageData(width,height);
    for(let i=0; i<width*height; i++)
      image.data.set([bytes.charCodeAt(i*3),bytes.charCodeAt(i*3+1),bytes.charCodeAt(i*3+2),255],i*4);
    g.putImageData(image,0,0);
    return c.toDataURL();
  },JSON.parse(await readFile(new URL("./studio/brick.json",import.meta.url))));
  await context.setOffline(false);
  await page.addInitScript(() => { if (self === top) localStorage.setItem("noodle_lang","de"); });
  const small = {v:1,nodes:[{id:"s",type:"upload",x:35,y:20,w:310,fields:{image:png}}],links:[]};
  await page.setViewportSize({width:390,height:844});
  await page.goto(origin+"/editor#g="+gzipSync(JSON.stringify(small)).toString("base64url"));
  await runStudio("s");
  for(const mode of ["light","poster","camera"]){
    if (mode!=="light") await tab(mode).click();
    await ready();
    if (mode==="light" || mode==="camera") await field("room").selectOption("industrial_wooden_attic");
    assert.equal(await modal.locator("h2").innerText(),"Bildstudio");
    for(const [width,height] of [[390,844],[320,600],[667,375]]){
      await page.setViewportSize({width,height});
      const overflow = await modal.evaluate(el => {
        const parts = [el,...el.querySelectorAll(".is-panel,.is-row,.is-actions,button")];
        return parts.filter(item=>item.scrollWidth>item.clientWidth+1).map(item=>item.textContent.slice(0,45));
      });
      assert.deepEqual(overflow,[],mode+" at "+width+" pixels");
      if(width===390) await shot("phone-"+mode);
    }
  }
  await exit();
  assert.deepEqual(problems,[]);
  console.log("✓ All three tools fit German phone and landscape layouts");
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.setViewportSize({width:390,height:844});
  await runStudio("s"); await ready();
  assert.match(await status(),/64 × 48/);
  await field("room").selectOption("de_balie"); await painted();
  assert.equal(await modal.locator(".is-room-source a").count(),1);
  await exit();
  assert.deepEqual(problems,[]);
  console.log("✓ A new map worker renders from the service worker cache while offline");
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0];
  if (artifacts && page) await page.screenshot({ path:join(out,"failure.png"), timeout:5000 }).catch(()=>{});
  throw error;
} finally {
  await browser?.close();
  server.close();
  if (!artifacts) await rm(out,{recursive:true,force:true});
}
