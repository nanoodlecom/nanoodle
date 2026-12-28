#!/usr/bin/env node
// Exercise the editor, the sandboxed player and the actual HTML download.
// Serve only local files. The gold square is entirely outside a centered crop.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
const root = resolve(import.meta.dirname, ".."), origin = "https://nanoodle.invalid";
const mime = { ".html":"text/html", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".png":"image/png", ".svg":"image/svg+xml", ".webp":"image/webp", ".woff2":"font/woff2" };
const browser = await chromium.launch({ executablePath:process.env.NANOODLE_CHROMIUM || undefined });
const folder = await mkdtemp(join(tmpdir(), "nanoodle-resize-")), errors = [], posts = [];
const observe = page => page.on("pageerror", err => errors.push(err.message));
const link = (from, port="image", out="image") => ({ id:port, from:{node:from, port:out}, to:{node:"r", port} });
const url = (path, graph) => origin+path+"#g="+gzipSync(JSON.stringify(graph)).toString("base64url");

async function inspect(el){
  return el.evaluate(async img=>{
    await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight, ctx = new OffscreenCanvas(w,h).getContext("2d");
    ctx.drawImage(img,0,0);
    const d = ctx.getImageData(0,0,w,h).data;
    let gold = 0;
    for(let i=0;i<d.length;i+=4) if(d[i]>220 && d[i+1]>170 && d[i+2]<100) gold++;
    return [w,h,gold];
  });
}

async function checkPlayer(app, png){
  const input = app.locator("#app-inputs");
  await input.locator("details.opt > summary").click();
  await input.locator("input[type=file]").setInputFiles(png);
  await input.locator("[data-crop-window]").waitFor({state:"visible"});
  const focus = input.getByLabel("Left to right (%)");
  assert.equal(await focus.inputValue(), "0");
  assert.equal(await input.locator("[data-resize-size]").textContent(), "Output 300 × 300 px");
  await focus.fill("100");
  const frame = input.locator("[data-crop-window]");
  assert.ok(await frame.evaluate(el=>Math.abs(el.getBoundingClientRect().right - el.parentElement.getBoundingClientRect().right)<1));
  await input.locator("[data-crop-stage]").click({position:{x:5, y:20}});
  assert.equal(await focus.inputValue(),"0", "tapping outside recenters the crop");
  await app.locator("#app-run").click();
  assert.deepEqual(await inspect(app.locator("#app-output .card img").first()), [300,300,40000]);
}

try {
  const context = await browser.newContext({locale:"en-US", viewport:{ width:1200, height:940 }, hasTouch:true, reducedMotion:"reduce"});
  context.setDefaultTimeout(60000);
  await context.route("**/*",async route=>{
    const req = route.request(), u = new URL(req.url());
    if(req.method()==="POST") posts.push(u.pathname);
    if(req.method()!=="GET" || u.origin!==origin) return route.abort();
    if(u.pathname==="/sw.js") return route.fulfill({contentType:"text/javascript", body:"// offline"});
    const file = resolve(root, "."+(u.pathname==="/" ? "/index.html" : u.pathname==="/play" ? "/play.html" : u.pathname));
    if(!file.startsWith(root+sep)) return route.abort();
    const body = await readFile(file).catch(()=>null);
    return body ? route.fulfill({body, contentType:mime[extname(file)] || "application/octet-stream"}) : route.fulfill({status:404});
  });
  const page = await context.newPage();
  observe(page);
  const picture = (width,height) => page.evaluate(([w,h])=>{
    const c = document.createElement("canvas");
    c.width=w; c.height=h;
    const g = c.getContext("2d");
    g.fillStyle="#121a2a"; g.fillRect(0,0,w,h);
    g.fillStyle="#ffd220"; g.fillRect(w>h ? 0 : 50, w>h ? 50 : h-200, 200,200);
    g.clearRect(w-1,h-1,1,1); // preserve lossless PNG when the visitor picks a file
    return c.toDataURL();
  },[width,height]);
  const wide = await picture(900,300), tall = await picture(300,900);
  const png = {name:"edge.png", mimeType:"image/png", buffer:Buffer.from(wide.split(",")[1],"base64")};
  const graph = {v:1, nodes:[
    {id:"pic", type:"upload", x:0, y:0, fields:{image:wide}},
    {id:"r", type:"resize", x:370, y:0, w:300, fields:{mode:"fill", width:300, height:300}}
  ], links:[link("pic")]};
  await page.goto(url("/",graph), {waitUntil:"domcontentloaded"});
  const card = page.locator('.node[data-id="r"]'), stage = card.locator("[data-crop-stage]");
  const mode = card.locator('[data-f="mode"]'), focus = card.locator('[data-f="focusX"]');
  await stage.waitFor({ state:"visible" });
  if(await page.locator("#hintx").isVisible()) await page.locator("#hintx").click();
  const aim = ()=>page.evaluate(()=>{
    const n = byId("r");
    scale=.87; panX=(innerWidth-n.el.offsetWidth*scale)/2 - n.x*scale; panY=110;
    applyWorld(); redraw();
  });
  await aim();
  assert.equal(await focus.inputValue(),"50");
  const result = async ()=>{
    await page.evaluate(()=>runGroup(["r"]));
    return inspect(card.locator(".result img").first());
  };
  assert.deepEqual(await result(), [300,300,0], "without focus, preserve the original centered crop");
  await mode.selectOption("fit");
  assert.equal(await card.locator("[data-resize-size]").textContent(), "Output 300 × 100 px");
  assert.equal(await focus.isVisible(),false);
  await mode.selectOption("exact");
  assert.equal(await card.locator("[data-resize-size]").textContent(), "Output 300 × 300 px");
  assert.equal(await stage.locator("[data-crop-window]").isVisible(),false);
  await mode.selectOption("fill");
  const a = await stage.boundingBox();
  await page.mouse.move(a.x+a.width/2, a.y+a.height/2);
  await page.mouse.down();
  await page.mouse.move(a.x, a.y+a.height/2, {steps:4});
  await page.mouse.up();
  assert.equal(await focus.inputValue(),"0");
  await page.evaluate(()=>undo());
  await stage.waitFor({state:"visible"});
  assert.equal(await focus.inputValue(),"50", "one undo for the whole drag");
  await page.evaluate(()=>redo());
  await stage.waitFor({state:"visible"});
  assert.deepEqual(await result(), [300,300,40000]);
  const saved = await page.evaluate(()=>serializeGraph());
  assert.equal(saved.nodes.find(n=>n.id==="r").fields.focusX,"0");
  // A tall replacement changes the movable axis. Use a real touch gesture.
  await page.setViewportSize({width:390,height:844});
  graph.nodes[0].fields.image=tall;
  await page.evaluate(g=>applyGraphData(g),graph);
  await aim();
  const yFocus = card.locator('[data-f="focusY"]');
  await yFocus.waitFor({state:"visible"});
  await stage.waitFor({state:"visible"});
  const b = await stage.boundingBox(), session = await context.newCDPSession(page);
  const touch = (type,pos)=>session.send("Input.dispatchTouchEvent", {type, touchPoints:pos ? [{x:b.x+b.width/2, y:b.y+pos*b.height}] : []});
  await touch("touchStart",.5); await touch("touchMove",.98); await touch("touchEnd");
  assert.equal(await yFocus.inputValue(),"100");
  assert.deepEqual(await result(), [300,300,40000]);
  // The wired size must win over the saved value even before Run.
  graph.nodes.push({id:"width", type:"text", x:0, y:500, fields:{text:"123 px"}});
  graph.links.push(link("width","width","text"));
  graph.nodes.push({id:"next", type:"resize", x:720, y:0, fields:{mode:"fit", width:123}});
  graph.links.push({id:"next", from:{node:"r",port:"image"}, to:{node:"next",port:"image"}});
  await page.evaluate(g=>applyGraphData(g),graph);
  await stage.waitFor({state:"visible"});
  assert.equal(await card.locator("[data-resize-size]").textContent(), "Output 123 × 300 px");
  const nextStage = page.locator('.node[data-id="next"] [data-crop-stage]');
  assert.equal(await nextStage.isVisible(),false);
  await result();
  await nextStage.waitFor({state:"visible"});

  await page.locator('.node[data-id="width"] textarea[data-f="text"]').fill("160 px");
  await card.getByText("Output 160 × 300 px").waitFor();
  await nextStage.waitFor({state:"hidden"}); // Never frame a previous result as the new input.

  await page.setViewportSize({width:1200,height:940});
  await page.goto(url("/play",saved),{waitUntil:"domcontentloaded"});
  await checkPlayer(page.frameLocator("#appframe"),png);
  const [file] = await Promise.all([page.waitForEvent("download"),page.locator("#export").click()]);
  const path = join(folder,"crop.html");
  await file.saveAs(path);
  const offline = await browser.newContext({offline:true,locale:"en-US", viewport:{width:390,height:844}});
  const copy = await offline.newPage();
  observe(copy);
  await copy.goto(pathToFileURL(path).href);
  offline.setDefaultTimeout(60000);
  await checkPlayer(copy,png);
  // A large photo has a 1024px thumbnail, while Run can use the original.
  const large = await picture(1800,600), input = copy.locator("#app-inputs");
  await input.getByLabel("Mode", {exact:true}).selectOption("fit");
  await input.getByLabel("Width (px)").fill("2500");
  await input.getByLabel("Height (px)").fill("");
  await input.locator("input[type=file]").setInputFiles({...png, buffer:Buffer.from(large.split(",")[1],"base64")});
  await input.getByText("Output 1800 × 600 px").waitFor();
  assert.deepEqual(errors,[]);
  assert.deepEqual(posts,[]);
  console.log("✓ Resize / crop retains the edge subject on desktop, touch and offline HTML.");
} finally {
  await browser.close();
  await rm(folder,{recursive:true,force:true});
}
