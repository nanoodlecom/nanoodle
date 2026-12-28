#!/usr/bin/env node
// Local pages and catalog fixtures only. No paid calls, account or live catalog.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { serveExamples, site } from "./lib/static-example-page.mjs";

const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
const fixtures = JSON.parse(readFileSync(new URL("./fixtures/example-catalogs.json",import.meta.url)));
const models = { image:"meta/muse-image/text-to-image",ivideo:"kandinsky6-lite",tvideo:"grok-imagine-video-1.5-lite",edit:"meta/muse-image-2" };
const graph = { v:1, links:[], nodes:Object.entries(models).map(([type,model],i)=>({ id:type,type,x:420*i,y:0,fields:{model} })) };
const browser = await chromium.launch(process.env.NANOODLE_CHROMIUM ? { executablePath:process.env.NANOODLE_CHROMIUM } : {});
try {
  for(const width of [1280,390]){
    const ctx = await browser.newContext({ viewport:{width,height:840}, locale:"en-US", serviceWorkers:"block", reducedMotion:"reduce" });
    const failures = [], clips = [], requests = [];
    await serveExamples(ctx,failures,clips);
    await ctx.route("https://nano-gpt.com/api/v1/**",route=>{
      const req = route.request(), hit = new URL(req.url()).pathname.match(/^\/api\/v1\/(?:([a-z0-9]+)-)?models$/);
      if(!hit || req.method()!=="GET") return route.fallback();
      const kind = hit[1]==="3d" ? "model3d" : hit[1] || "chat";
      return route.fulfill({ json:{ data:fixtures[kind] || [] }, headers:{"Access-Control-Allow-Origin":"*"} });
    });
    const page = await ctx.newPage();
    page.on("pageerror", e=>failures.push(e.message));
    page.on("request", r=>{ if(r.url().includes("/media/model-samples/")) requests.push(r.url()); });
    await page.goto(site + "/?lang=en#g=" + gzipSync(JSON.stringify(graph)).toString("base64url"), { waitUntil:"domcontentloaded" });
    await page.waitForFunction(()=>typeof catalogs!=="undefined" && catalogs.image?.length && catalogs.video?.length && graph.nodes.length===4);
    assert.deepEqual(requests,[],"no media until a relevant picker opens");
    const el = s=>page.locator(s), search = el("#mpicksearch"), bar = el("#mpicksamples"), dialog = el("#msdialog");
    const model = type=>page.evaluate(type=>byId(type).fields.model,type);
    const tile = id=>el(".mstile").filter({has:el('strong[title="'+id+'"]')});
    const open = async type=>{
      await page.evaluate(type=>byId(type).el.querySelector(".modelpick").click(),type);
      await el("#mpicklist .mname").first().waitFor();
      assert.equal(await page.evaluate(()=>document.activeElement.id),"mpicksearch");
    };
    const compare = async()=>{
      await bar.press("Enter");
      await dialog.waitFor();
      assert(await el("#mscontent").evaluate(e=>e.scrollWidth<=e.clientWidth));
      assert(await el("#mscontent .price").evaluateAll(prices=>prices.length && prices.every(p=>p.textContent.includes("$"))));
    };
    const back = async()=>{
      await page.keyboard.press("Escape");
      await dialog.waitFor({state:"hidden"});
      await el("#mscontent .mstile").first().waitFor({state:"detached"});
      assert(await el("#mpick").isVisible());
    };

    await open("image");
    const snapshot = await page.evaluate(()=>JSON.stringify(serializeGraph()));
    await compare();
    const ducks = el("#mscontent section").filter({hasText:"Five ducks"});
    assert.equal(await ducks.locator(".mstile").count(),4);
    await ducks.locator("summary").click();
    assert.match(await ducks.locator("p").innerText(),/pink duck facing left/);
    await tile("meta/muse-image-2").locator("img").evaluate(img=>img.decode());
    const enlarge = tile("meta/muse-image-2").locator(".msstill");
    const size = (await enlarge.boundingBox()).width;
    await enlarge.press("Enter");
    assert((await enlarge.boundingBox()).width > size);
    await enlarge.press("Enter");
    await back();
    await search.fill("meta%2Fmuse-image-2");
    await el(".mspeek").press("Enter");
    assert.equal(await el("#mscontent .mstile").count(),1);
    assert.equal(await el("#mscontent .price").innerText(),await el("#mpicklist .price").innerText());
    await back();
    assert.equal(await page.evaluate(()=>JSON.stringify(serializeGraph())),snapshot,"browsing must not change the graph");
    assert.equal(await search.inputValue(),"meta%2Fmuse-image-2");
    await search.press("Enter");
    assert.equal(await model("image"),"meta/muse-image-2");
    await open("edit");
    assert(await bar.isHidden(),"no text-to-image samples in Edit");
    await search.press("Escape");

    await open("ivideo");
    await compare();
    const train = tile("tbc/mischief-1");
    assert.equal(await tile("wan-video-image-to-video").count(),0, "model hidden by the NSFW filter");
    const frame = train.locator(".msinputs img");
    await frame.evaluate(img=>img.decode());
    const frameWidth = (await frame.boundingBox()).width;
    await train.locator(".msinputs .msstill").click();
    assert((await frame.boundingBox()).width > frameWidth);
    await train.locator(".msinputs .msstill").click();
    await train.locator("summary").click();
    assert.match(await train.locator("p").innerText(),/steam engine/);
    assert.equal(await tile("minimax/h3-max").locator(".msinputs img").count(),2);
    assert.deepEqual(clips,[],"never download a clip just to browse");
    await train.locator(".msplay").click();
    await page.waitForFunction(()=>document.querySelector("#mscontent video")?.currentTime>.05);
    assert(await train.locator("video").evaluate(v=>v.muted && v.controls && v.playsInline));
    assert.deepEqual([...new Set(clips)],["/media/model-samples/train-0.mp4"]);
    await back();
    assert.equal(await model("ivideo"),models.ivideo);
    await search.fill("wan-video-image-to-video");
    await compare();
    assert.equal(await tile("wan-video-image-to-video").locator(".tag.nsfw").innerText(),"NSFW");
    await back();
    await search.fill("minimax/h3-max-turbo");
    await compare();
    const turbo = tile("minimax/h3-max-turbo");
    assert.match(await turbo.locator(".msart img").getAttribute("src"),/lake-/);
    await turbo.locator(".mschoose").click();
    await el("#mpick").waitFor({state:"hidden"});
    assert.equal(await model("ivideo"),"minimax/h3-max-turbo");
    assert.equal(await page.evaluate(()=>modelRecent("video")[0]),"minimax/h3-max-turbo");

    await open("tvideo");
    await compare();
    assert.match(await turbo.locator(".msart img").getAttribute("src"),/balloon-/);
    await ctx.route("**/media/model-samples/balloon-2.mp4", r=>r.fulfill({status:404,body:""}));
    await turbo.locator(".msplay").click();
    await turbo.locator(".mserror").waitFor();
    assert.equal(await model("tvideo"),models.tvideo);
    await back();
    await search.fill("uncatalogued/custom-id");
    assert(await bar.isHidden());
    await search.press("Enter");
    assert.equal(await model("tvideo"),"uncatalogued/custom-id");
    assert.deepEqual(failures,[]);
    await ctx.close();
    console.log("✓ model samples at " + width + "px: prompts, prices, explicit playback, picker callbacks and keyboard, zero external requests");
  }
} finally { await browser.close(); }
