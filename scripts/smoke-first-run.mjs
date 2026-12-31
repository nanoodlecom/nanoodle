#!/usr/bin/env node
// Real browser journey: fresh visit → sample → app → share/export → NanoGPT OAuth.
// All provider requests are intercepted. This never uses credentials or buys inference.
// Playwright is a development-only dependency, installed separately by first-run.yml.
// Locally: NANOODLE_PLAYWRIGHT=/path/to/playwright/index.mjs node scripts/smoke-first-run.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { verifyLinkedFrames } from "./lib/frame-check.mjs";
import { inspectNode, zoomToNode } from "./lib/example-outline.mjs";
import { checkSharedApp } from "./executors/shares.mjs";
import { verifyPractice } from "./smoke-practice.mjs";
import { verifyJoin } from "./smoke-join.mjs";
import { verifyCombine } from "./smoke-combine.mjs";
import { verifyMediaTimeline } from "./smoke-media-timeline.mjs";
import { verifyResultState } from "./smoke-result-state.mjs";
import { verifyQr } from "./smoke-qr.mjs";
import { verifyLettering, verifyLetteringWires } from "./smoke-lettering.mjs";
import { verifyVideoLettering } from "./smoke-video-lettering.mjs";
import { verifyPlayerVframes } from "./smoke-player-vframes.mjs";
import { checkPlayerRender3d } from "./smoke-player-render3d.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const modulePath = process.env.NANOODLE_PLAYWRIGHT;
const { chromium } = await import(modulePath ? pathToFileURL(resolve(modulePath)).href : "playwright");
const mime = { ".html":"text/html", ".js":"text/javascript", ".mjs":"text/javascript",
  ".json":"application/json", ".css":"text/css", ".jpg":"image/jpeg", ".png":"image/png",
  ".svg":"image/svg+xml", ".webp":"image/webp", ".wav":"audio/wav", ".mp4":"video/mp4", ".mp3":"audio/mpeg", ".woff2":"font/woff2", ".ico":"image/x-icon" };
const server = createServer(async (req, res) => {
  try {
    let pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if(pathname === "/__workspace-test-seed") {
      res.writeHead(200, {"Content-Type":"text/html", "Content-Security-Policy":"default-src 'none'"});
      res.end("<!doctype html><title>Workspace storage fixture</title>");
      return;
    }
    if (pathname === "/") pathname = "/index.html";
    if (pathname === "/play") pathname = "/play.html";
    const file = resolve(root, "." + pathname);
    if (!file.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
    const body = await readFile(file);
    const headers = { "Content-Type":mime[extname(file)] || "application/octet-stream" };
    const csp = cspFor(pathname === "/" ? "/index.html" : pathname);
    if (csp) headers["Content-Security-Policy"] = csp;
    res.writeHead(200, headers);
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
// The app normalizes loopback IPs to localhost for its OAuth redirect URI.
const origin = `http://localhost:${server.address().port}`;
const starter = JSON.parse(await readFile(resolve(root, "noodle-graph.json"), "utf8"));
const song = JSON.parse(await readFile(resolve(root, "examples/gallery/sing/graph.json"), "utf8"));
song.nodes.find(n => n.type === "comment").name = "Song idea";
song.nodes.find(n => n.id === "n1").fields.text = "SYNTHETIC SONG IDEA";
const uploadedPNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=";
song.nodes.push({id:"upload-test",type:"upload",x:20,y:700,fields:{image:uploadedPNG},name:"Uploaded input"});
// Network idle says nothing about whether IndexedDB has restored the canvas.
// Wait for the boot marker before reading nodes. Leave the deliberate early
// click and immediate reload races in the tests below intact.
const canvasReady = page => page.locator('#emptycanvas[data-ready="1"]').waitFor({state:"attached"});
const reloadWorkspace = async page => {
  await page.reload({waitUntil:"domcontentloaded"});
  await canvasReady(page);
};
const graphContent = value => { const {nid, lid, ...content} = value; return content; };
const chatId = starter.nodes.find(n => n.type === "llm").fields.model;
const imageId = starter.nodes.find(n => n.type === "image").fields.model;
const visionId = starter.nodes.find(n => n.type === "vision").fields.model;
const videoId = starter.nodes.find(n => n.type === "ivideo").fields.model;
const audioId = starter.nodes.find(n => n.type === "tts").fields.model;
// Preserve actual capabilities and reasoning levels. A stub without them
// strips the saved effort when the catalog arrives during a workspace switch.
const chatModels = JSON.parse(await readFile(resolve(root, "scripts/fixtures/example-catalogs.json"), "utf8")).chat;
const starterChat = (id, name) => {
  const model = chatModels.find(m => m.id === id);
  assert.ok(model, "Missing starter chat fixture " + id);
  return { ...model, name, pricing:{prompt:0.1,completion:0.1} };
};
const catalog = {
  "/api/v1/models": { data:[
    starterChat(chatId, "Starter LLM"),
    starterChat(visionId, "Starter vision"),
  ] },
  "/api/v1/decision-models": { data:[{
    id:"perplexity/pplx-decider-v1.2", name:"Synthetic decision model",
    architecture:{output_modalities:["decisions"]},
    decision_input:{available:true,image_input:true,image_limits:{maxImages:4}},
    pricing:{prompt:0.02,completion:0},
  }] },
  "/api/v1/image-models": { data:[{ id:imageId, name:"Starter image", architecture:{modality:"text->image"},
    pricing:{per_image:{"1k":0.04,"3:2":0.01,"16:9":0.011}}, supported_parameters:{resolutions:["1k","3:2","16:9"]} }] },
  "/api/v1/video-models": { data:[{ id:videoId, name:"Starter video", capabilities:{text_to_video:true, image_to_video:true},
    supported_parameters:{ parameters:{
      resolution:{ options:[{value:"480p"},{value:"720p"},{value:"1080p"}] },
      duration:{ options:[{value:"5"}] },
      aspect_ratio:{ options:[{value:"16:9"}] } } } }] },
  "/api/v1/audio-models": { data:[{ id:audioId, name:"Starter speech", capabilities:{text_to_speech:true},
    supported_parameters:{voices:["nova"]} }] },
  "/api/v1/3d-models": { data:[] },
};
const headerText = await readFile(resolve(root, "_headers"), "utf8");
const cspByPath = new Map();
{
  let path = null;
  for (const line of headerText.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) { path = line.trim(); continue; }
    const m = line.match(/^\s*Content-Security-Policy:\s*(.+)$/);
    if (m && path && !cspByPath.has(path)) cspByPath.set(path, m[1].trim());
  }
}
const cspFor = (pathname) => cspByPath.get(pathname) || (pathname === "/" ? cspByPath.get("/index.html") : "") || "";
async function verifyStarterFraming(page) {
  await page.goto(origin, {waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>appWorkspaceReady && !wsRestorePending);
  for(const kind of ["t2i","ask","starter"]){
    await page.evaluate(async kind=>{
      if(kind==="starter") await openStarterWorkspace();
      else chooseWorkspace(kind);
    },kind);
    await page.waitForFunction(()=>{
      const ed=editor.getBoundingClientRect();
      const controls=["describebar","cornerpills","sitelinks","controlbar","delnode","canvashint","connecthint","demopop","wscloseundo"]
        .map(id=>document.getElementById(id).getBoundingClientRect()).filter(r=>r.width && r.height);
      return graph.nodes.length>0 && graph.nodes.every(n=>{
        const r=n.el.getBoundingClientRect();
        return r.left>=ed.left-1 && r.top>=ed.top-1 && r.right<=ed.right+1 && r.bottom<=ed.bottom+1 &&
          controls.every(c=>r.bottom<=c.top || r.top>=c.bottom || r.right<=c.left || r.left>=c.right);
      });
    });
  }
  const stalePitch=await page.evaluate(()=>{
    deferDemoPop("shape");
    chooseWorkspace("blank");
    flushDemoPop();
    return {nodes:graph.nodes.length, visible:!document.getElementById("demopop").hidden};
  });
  assert.deepEqual(stalePitch,{nodes:0,visible:false});
}

async function verifyAppLifecycle(page) {
  await page.goto(origin, {waitUntil:'networkidle'});
  const action=page.locator('#wsmakeapp');
  const dismiss=page.locator('#appmodalclose');
  const frame=page.frameLocator('#appmodalframe');
  const status=frame.locator('#app-transition-message');
  const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('noodle_apps')||'[]'));
  const id=()=>page.evaluate(()=>pendingAppId);
  const openShare=async()=>{await page.locator('#share').click(); await page.locator('#sharemenu').waitFor();};
  const editorAction=async()=>{
    if(!await frame.locator('#openeditor').isVisible()) await frame.locator('#barmore').click();
    await frame.locator('#openeditor').click();
    await page.locator('#appmodal').waitFor({state:'hidden'});
  };
  const sharedGraph=async()=>{
    if(!await frame.locator('#share').isVisible()) await frame.locator('#barmore').click();
    await frame.locator('#share').click();
    const link = await frame.locator('#sharemenu:not([hidden]) #sm-url').inputValue();
    // The native dialog's backdrop covers this iframe, not the editor.
    const bounds = await page.locator('#appmodalframe').boundingBox();
    assert(bounds);
    await page.mouse.click(bounds.x + 4, bounds.y + 4);
    await frame.locator('#sharemenu').waitFor({state:'hidden'});
    const hash = new URL(link).hash;
    assert.match(hash,/^#a=/);
    const data = Buffer.from(hash.startsWith('#a=u') ? hash.slice(4) : hash.slice(3),'base64url');
    return JSON.parse(hash.startsWith('#a=u') ? data : gunzipSync(data)).graph;
  };
  await action.getByText("Create app", {exact:true}).waitFor();
  await action.click();
  const nameInput=page.getByRole('textbox',{name:'App name'});
  await nameInput.fill('   ');
  assert.equal(await page.locator('#appnamecreate').isDisabled(),true);
  await nameInput.press('Escape');
  assert.equal((await saved()).length,0);
  assert.equal(await action.evaluate(el=>el===document.activeElement),true);
  await action.click();
  const chosenName='Stories $1 & <Friends>';
  await nameInput.fill(chosenName);
  await nameInput.press('Enter');
  await status.getByText('App created and saved in My apps on this browser.').waitFor();
  const original=await id();
  assert.ok(original);
  const originalTitle=await frame.locator("#bar-title").textContent();
  assert.equal(originalTitle,chosenName);
  assert.equal((await saved()).length,1);
  const originalWorkflow=await page.evaluate(()=>readWorkspaces().active);
  const sharedOriginal=await sharedGraph();
  await frame.locator("#openeditor").waitFor({state:"hidden"});
  await dismiss.click();
  assert.equal(await action.locator('#wsapplabel').textContent(),'Open app');
  await action.locator('#wsappname').getByText(originalTitle,{exact:true}).waitFor();

  const note=page.locator('.node textarea').first();
  const changed='A revised story prompt used to test app updates.';
  await note.evaluate((el,text)=>{el.value=text;el.dispatchEvent(new Event("input",{bubbles:true}));},changed);
  await action.getByText('Update app',{exact:true}).waitFor();
  await action.locator('#wsappname').getByText(originalTitle,{exact:true}).waitFor();
  await openShare();
  await page.locator('#appcontext').getByText(/Previously shared links keep their version/).waitFor();
  await page.locator('#makeapp').click();
  await status.getByText(/Copy a new link to share this version/).waitFor();
  assert.equal(await id(),original);
  assert.equal((await saved()).length,1);
  assert.ok(JSON.stringify((await saved())[0].graph).includes(changed));
  assert.ok(!JSON.stringify(sharedOriginal).includes(changed));
  assert.ok(JSON.stringify(await sharedGraph()).includes(changed));
  await dismiss.click();

  // Deny the next local library write in the mounted builder, then allow retry.
  const builder=page.frames().find(f=>new URL(f.url()).pathname==='/play.html');
  await builder.evaluate(()=>{
    const set=Storage.prototype.setItem;
    window.failLibrarySave=true;
    Storage.prototype.setItem=function(key,value){
      if(key==='noodle_apps'&&window.failLibrarySave) throw new DOMException('Fixture quota','QuotaExceededError');
      return set.call(this,key,value);
    };
  });
  await openShare();
  await page.locator('#appcopycontext').getByText(/starts with the default layout/).waitFor();
  await page.locator('#newapp').click();
  await page.locator('#appnamecreate').click();
  await status.getByText(/App not saved/).waitFor();
  assert.equal(await id(),original);
  assert.equal((await saved()).length,1);
  await dismiss.click();
  await action.getByText('Unsaved app', {exact:true}).waitFor();
  await action.click();
  await status.getByText(/App not saved/).waitFor();
  await builder.evaluate(()=>{ window.failLibrarySave=false; });
  await frame.locator('#retry-app-save').click();
  await status.getByText(/App created and saved/).waitFor();
  await page.waitForFunction(previous=>pendingAppId && pendingAppId!==previous,original);
  const copy=await id();
  const copyTitle="Distinct replacement preview";
  const rename=frame.locator('#bar-title');
  await rename.press('Enter');
  await rename.fill(copyTitle);
  await rename.press('Enter');
  await page.waitForFunction(({copy,copyTitle})=>JSON.parse(localStorage.getItem('noodle_apps')).some(app=>app.id===copy&&app.title===copyTitle),{copy,copyTitle});
  assert.equal((await saved()).length,2);
  await dismiss.click();

  // Browse a different app, close it, then reopen the one this workspace owns.
  await openShare();
  await page.locator('#openapps').click();
  const library=frame.locator('#am-list .am-main');
  await library.first().waitFor();
  await library.last().click();
  await frame.locator("#bar-title").getByText(originalTitle,{exact:true}).waitFor();
  await dismiss.click();
  const beforeOpen=await saved();
  await action.click();
  await page.waitForFunction(()=>!document.querySelector('#appmodalframe').hidden);
  await frame.locator("#bar-title").getByText(copyTitle,{exact:true}).waitFor();
  assert.equal(await id(),copy);
  assert.deepEqual(await saved(),beforeOpen);
  await dismiss.click();

  // Edit an unrelated app from My apps; the original workspace is kept.
  await openShare();
  await page.locator('#openapps').click();
  await library.last().click();
  await editorAction();
  assert.equal(await id(),original);
  assert.notEqual(await page.evaluate(()=>readWorkspaces().active), originalWorkflow);
  assert.equal(await page.evaluate(previous=>readWorkspaces().tabs.find(tab=>tab.id===previous).app.id, originalWorkflow),copy);
  await page.evaluate(()=>{
    localStorage.setItem('noodle_apps', JSON.stringify(JSON.parse(localStorage.getItem('noodle_apps')).filter(app=>app.id!==pendingAppId)));
    updateTitle();
  });
  await action.getByText('App unavailable').waitFor();
  await action.click();
  await page.locator('#makeapp').getByText('Create replacement app').waitFor();
  assert.equal((await saved()).length,1);
  await page.locator('#makeapp').click();
  await page.locator('#appnamecreate').click();
  await status.getByText(/App created and saved/).waitFor();
  assert.notEqual(await id(),original);
  assert.equal((await saved()).length,2);
  await dismiss.click();

  // An unlinked workspace gives direct access to saved apps and its own create action.
  await page.evaluate(()=>openWorkspaceWithGraph(textToImageGraph(),'Another workflow',{fit:true}));
  await action.getByText('Create app',{exact:true}).waitFor();
  await page.locator('#morebtn').click();
  await page.locator('#moreapps').click();
  await frame.getByRole('button',{name:'Create app for this workflow',exact:true}).waitFor();
  assert.equal(await id(),null);
  assert.equal((await saved()).length,2);
  await dismiss.click();
  await action.click();
  await page.locator('#appnamecreate').click();
  await status.getByText(/App created and saved/).waitFor();
  await page.waitForFunction(()=>!!pendingAppId);
  assert.equal((await saved()).length,3);

  // Changing the builder language reloads only the frame and reopens this app.
  const selectedApp = await id();
  const selectedTitle = await rename.textContent();
  await frame.locator('#langbtn-b select').selectOption('fr');
  const edit=frame.locator('#openeditor');
  await edit.getByText('Modifier le flux',{exact:true}).waitFor({state:'attached'});
  assert.equal(await edit.locator('svg[data-action-symbol="workflow"]').getAttribute('aria-hidden'),'true');
  await rename.getByText(selectedTitle,{exact:true}).waitFor();
  assert.equal(await id(),selectedApp);
  assert.equal((await saved()).length,3);
}

async function verifyRotoscope(browser) {
  const context = await browser.newContext({ serviceWorkers:"block" });
  const forbidden = [];
  await context.route("**/*", route=>{
    const req = route.request();
    const url = new URL(req.url());
    if(req.method()!=="GET" || url.pathname==="/external-model-asset") forbidden.push(url.pathname);
    return url.origin===origin && req.method()==="GET" ? route.continue() : route.abort();
  });
  try {
    const page = await context.newPage();
    const cases = "/scripts/fixtures/rotoscope/";
    const graph = { v:1,nid:4,lid:3,
      nodes:[
        {id:"model",type:"mupload",x:30,y:50,fields:{}},
        {id:"render",type:"render3d",x:360,y:50,fields:{mode:"video",width:160,height:120,duration:0.5,fps:8,turntable:80}},
        {id:"frames",type:"vframes",x:690,y:50,fields:{frames:48,stride:1,startSec:0.125,endSec:0.375,dir:"end"}},
      ],
      links:[
        {id:"model-wire",from:{node:"model",port:"model"},to:{node:"render",port:"model"}},
        {id:"video-wire",from:{node:"render",port:"video"},to:{node:"frames",port:"video"}},
      ],
    };
    const hash = "#g=" + gzipSync(JSON.stringify(graph)).toString("base64url");
    await page.goto(origin+"/?product=off&na=0"+hash, {waitUntil:"domcontentloaded"});
    await page.waitForFunction(()=>typeof byId==="function" && !!byId("frames")?.el);
    assert.equal(await page.locator('[data-id="frames"] [data-f="frames"]').getAttribute("max"),"48");
    await page.locator('[data-id="model"] input[type=file]').setInputFiles(resolve(root,"scripts/fixtures/rotoscope/two-cube.glb"));
    await page.waitForFunction(()=>!!byId("model")?._glbBytes);
    await page.evaluate(()=>runGroup(["frames"]));
    const chain = await page.evaluate(async ()=>{
      const render = byId("render"), frames = byId("frames");
      const mp4 = render.out?.video ? (await loadNjsEngine()).dataUrlBytes(render.out.video) : null;
      const track = mp4 && window.NanoodleEngine.MP4CAT.parseMp4(mp4.bytes,true).tracks[0];
      return { mime:render.out?.video?.slice(0,22), width:track?.width,height:track?.height,samples:track?.samples.length,
        frames:Object.keys(frames.out||{}), errors:[render,frames].filter(n=>n.el.dataset.status!=="done").map(n=>n.el.innerText) };
    });
    assert.deepEqual(chain,{mime:"data:video/mp4;base64,",width:160,height:120,samples:4,frames:["frame1","frame2","frame3"],errors:[]});
    await verifyLinkedFrames(page, { native:true });
    const results = await page.evaluate(async cases=>{
      const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
      async function pixels(url) {
        const image = new Image(); image.src = url; await image.decode();
        canvas.width=image.naturalWidth; canvas.height=image.naturalHeight;
        ctx.drawImage(image,0,0);
        return ctx.getImageData(0,0,canvas.width,canvas.height).data;
      }
      const probe = async (file, fields)=>{
        const video = cases+file+".mp4";
        const out = await NODE_TYPES.vframes.run({id:"frames",fields},{video});
        return Promise.all(Object.values(out).map(async image=>(await pixels(image))[0]));
      };
      const cfr = await probe("cfr",{frames:99,stride:1,dir:"start"});
      const forward = await probe("vfr",{frames:48,stride:2,dir:"start",startSec:0.09,endSec:0.76});
      const reverse = await probe("vfr",{frames:48,stride:2,dir:"end",startSec:0.09,endSec:0.6});
      let invalid, external;
      try { await probe("vfr",{stride:1,startSec:0.7,endSec:0.2}); }
      catch(error) { invalid=error.message; }
      const model = cases+"two-cube.glb";
      const flat = {id:"render",fields:{width:160,height:120,azimuth:0,elevation:0}};
      function colorCounts(rgba) {
        let red=0,blue=0;
        for(let i=0;i<rgba.length;i+=4){
          if(rgba[i]>rgba[i+1]+40 && rgba[i]>rgba[i+2]+40) red++;
          if(rgba[i+2]>rgba[i]+30 && rgba[i+2]>rgba[i+1]+15) blue++;
        }
        return [red,blue];
      }
      const colors = async fields=>{
        const output = await NODE_TYPES.render3d.run({...flat,fields},{model});
        return colorCounts(await pixels(output.image));
      };
      const still=await colors(flat.fields);
      const clipped=await colors({...flat.fields,clipAxis:"x",clipPos:0});
      const shortVideo = async (duration,fps)=>{
        const fields={...flat.fields,mode:"video",duration,fps,turntable:80,clipAxis:"x",clipSweep:true};
        const out=await NODE_TYPES.render3d.run({...flat,fields},{model});
        const mp4=(await loadNjsEngine()).dataUrlBytes(out.video);
        const track=window.NanoodleEngine.MP4CAT.parseMp4(mp4.bytes,true).tracks[0];
        const first=await NODE_TYPES.vframes.run({id:"frames",fields:{stride:1,frames:1,dir:"start"}},{video:out.video});
        return {samples:track.samples.length,seconds:track.samples.reduce((sum,sample)=>sum+sample.dur,0)/track.timescale,
          visible:colorCounts(await pixels(first.frame1))};
      };
      const tooShort = [];
      for(const duration of [0.1,0.9]){
        try { await shortVideo(duration,1); }
        catch(error) { tooShort.push(error.message); }
      }
      const short = [await shortVideo(1,1),await shortVideo(0.25,4),await shortVideo(0.375,4)];
      const glb=await (await fetch(model)).arrayBuffer();
      const size=new DataView(glb).getUint32(12,true);
      const doc=JSON.parse(new TextDecoder().decode(glb.slice(20,20+size)));
      doc.buffers[0].uri=location.origin+"/external-model-asset";
      try { await NODE_TYPES.render3d.run(flat,{model:"data:model/gltf+json;base64,"+btoa(JSON.stringify(doc))}); }
      catch(error) { external=error.message; }
      return {cfr,forward,reverse,invalid,still,clipped,tooShort,short,external};
    }, cases);
    const checkPixels = (actual, indices)=>{
      assert.equal(actual.length,indices.length);
      assert.ok(actual.every((value,i)=>Math.abs(value-(20+3*indices[i]))<=2), JSON.stringify(actual));
    };
    checkPixels(results.cfr,Array.from({length:48},(_,i)=>i));
    checkPixels(results.forward,[2,4,6]);
    checkPixels(results.reverse,[5,3]);
    assert.match(results.invalid,/range start/);
    assert.ok(results.still.every(count=>count>100));
    assert.ok(results.clipped[0]+results.clipped[1] < (results.still[0]+results.still[1])*0.75);
    assert.deepEqual(results.tooShort,Array(2).fill("Render 3D video duration must be at least one frame at the selected fps"));
    assert.deepEqual(results.short.map(({samples,seconds})=>[samples,seconds]),[[1,1],[1,0.25],[2,0.5]]);
    // A single-frame turntable/clip sweep renders the same initial pose as the multi-frame clip.
    for(const {visible} of results.short){
      assert.ok(visible.every((count,i)=>count>100 && Math.abs(count-results.short[2].visible[i])<40),JSON.stringify(visible));
    }
    assert.match(results.external,/self-contained model/);

    const clip = await readFile(resolve(root,"scripts/fixtures/rotoscope/cfr.mp4"));
    const restoredGraph = { v:1, nodes:[
      { id:"source", type:"vupload", x:30, y:40, fields:{ video:"data:video/mp4;base64,"+clip.toString("base64") } },
      { id:"frames", type:"vframes", x:300, y:40, fields:{ frames:1, dir:"start", gap:0.04 } },
      { id:"sink", type:"resize", x:580, y:40, fields:{ width:32, height:32 } },
    ], links:[
      { id:"source-wire", from:{node:"source",port:"video"}, to:{node:"frames",port:"video"} },
      { id:"frame-wire", from:{node:"frames",port:"frame48"}, to:{node:"sink",port:"image"} },
    ] };
    await page.goto(origin+"/?product=off&na=0&engine=js#g="+gzipSync(JSON.stringify(restoredGraph)).toString("base64url"));
    await page.waitForFunction(()=>typeof byId==="function" && !!byId("sink")?.el);
    const restored = await page.evaluate(async ()=>{
      const frames = byId("frames");
      const wire = () => graph.links.some(l=> l.from.node==="frames" && l.from.port==="frame48");
      const count = frames.el.querySelector('[data-f="frames"]');
      const port = () => frames.el.querySelector('.col.out [data-port="frame48"]');
      const loaded = {count:count.value, wired:wire(), visible:!!port()};
      // Model a value below the wired count arriving after graph restore, before Run.
      frames.fields.frames = 1;
      await runGroup(["sink"]);
      const run = {frames:Object.keys(frames.out).length, resized:!!byId("sink").out.image};
      count.value = "12";
      count.dispatchEvent(new Event("input"));
      count.dispatchEvent(new Event("change"));
      return {loaded, run, trimmed:!wire() && !port()};
    });
    assert.deepEqual(restored,{loaded:{count:"48",wired:true,visible:true},run:{frames:48,resized:true},trimmed:true});
    assert.deepEqual(forbidden,[]);
    console.log("✓ local Rotoscope: shared graph rendered PNG and MP4, kept exact CFR/VFR frames, denied external assets, and made no paid requests");
  } finally { await context.close(); }
}

let browser;
try {
  // Exercise real-time recording before switching to software GL for 3D.
  // SwiftShader can stall the page compositor for the entire two-second clip.
  browser = await chromium.launch({ headless:true, args:["--disable-gpu"],
    ...(process.env.NANOODLE_CHROMIUM ? { executablePath:process.env.NANOODLE_CHROMIUM } : {}) });
  await verifyCombine(browser,{origin,root});
  await verifyPractice(browser,{origin});
  await verifyMediaTimeline(browser,{origin,root});
  await verifyResultState(browser,{origin});
  await verifyQr(browser,{origin});
  await verifyJoin(browser,{origin});
  await verifyLettering(browser,{origin});
  await verifyLetteringWires(browser,{origin});
  await verifyVideoLettering(browser,{origin});
  await browser.close();
  browser = await chromium.launch({ headless:true,
    args:["--use-angle=swiftshader","--enable-unsafe-swiftshader"],
    ...(process.env.NANOODLE_CHROMIUM ? { executablePath:process.env.NANOODLE_CHROMIUM } : {}) });
  await verifyVideoLettering(browser,{origin,webgl:true});
  await verifyRotoscope(browser);
  await verifyPlayerVframes(browser,{origin,root});
  await checkPlayerRender3d({ browser, origin, root });
  for (const mobile of [false, true]) {
    const label = mobile ? "mobile-retired-model" : "desktop";
    let missingMedia = mobile;
    const contexts = [];
    const forbidden = [];
    const errors = [];
    const consoleErrors = [];
    const authorize = [];
    const registrations = [];
    let finishAuthorize;
    const authorizeIntercepted = new Promise(resolve => { finishAuthorize = resolve; });
    const newContext = async () => {
      const context = await browser.newContext({
        viewport:mobile ? {width:390,height:844} : {width:1440,height:1000},
        isMobile:mobile, hasTouch:mobile, locale:"en-US",
      });
      contexts.push(context);
      await context.route("**/*", async route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin === origin) {
          // Keep requests visible to the fixture router. Playwright's serviceWorkers:block
          // shim itself throws inside the app's deliberately opaque sandboxed iframe.
          if (url.pathname === "/sw.js") return route.fulfill({ contentType:"text/javascript", body:"// No caching in the browser smoke test.\n" });
          // Some static hosts return the app shell for a missing asset.
          if (missingMedia && ["/demo-sample.jpg", "/demo-sample.mp4", "/demo-narration.mp3"].includes(url.pathname)) {
            return route.fulfill({ contentType:"text/html", body:"<title>Missing sample</title>" });
          }
          if (mobile && url.pathname === "/noodle-graph.json") {
            // A provider retirement must not take the prerecorded demo down.
            const retired = structuredClone(starter);
            retired.nodes.find(n => n.type === "llm").fields.model = "retired-browser-smoke-model";
            return route.fulfill({ json:retired });
          }
          return route.continue();
        }
        if (url.origin === "https://nano-gpt.com" && url.pathname === "/oauth/register" && req.method() === "POST") {
          registrations.push(req.postDataJSON());
          return route.fulfill({ json:{ client_id:"browser-smoke-client" } });
        }
        if (url.origin === "https://nano-gpt.com" && req.method() === "GET") {
          if (catalog[url.pathname]) return route.fulfill({ json:catalog[url.pathname] });
          if (url.pathname === "/oauth/authorize") {
            authorize.push(url);
            await route.abort();
            finishAuthorize();
            return;
          }
        }
        forbidden.push(`${req.method()} ${url.origin}${url.pathname}`);
        return route.abort();
      });
      context.on("page", page => {
        page.on("pageerror", error => errors.push(error.message));
        page.on("console", message => {
          if (!["error", "warning"].includes(message.type())) return;
          const location = message.location();
          let path = "";
          try { path = new URL(location.url).pathname; } catch {}
          // Record location/type only: console text may contain request bodies.
          if (consoleErrors.length < 100) consoleErrors.push({ type:message.type(), line:location.lineNumber, path });
        });
      });
      return context;
    };
    const context = await newContext();
    let page = await context.newPage();
    page.setDefaultTimeout(15000);
    try {
      await page.goto(origin, {waitUntil:"networkidle"});
      // The orientation banner can paint while workspace storage is still opening.
      await page.waitForFunction(() => appWorkspaceReady && !wsRestorePending);
      assert.equal(await page.locator("#hinttitle").innerText(), "A ferry sketch becomes a print, a film and a voice track.");
      assert.equal(await page.locator("#hintsample").innerText(), "Run plays a recorded sample for free. Sign in to NanoGPT to try your own drawing.");
      assert.equal(await page.locator("#hintagents").innerText(), "Agents (MCP)");
      const llm = starter.nodes.find(node => node.type === "llm");
      const advancedSelector = `#world .node[data-id="${llm.id}"] .adv`;
      const advanced = page.locator(advancedSelector).first();
      await advanced.waitFor({state:"attached"});
      assert.equal(await advanced.isVisible(), false, "starter advanced settings are folded while the welcome banner is visible");
      if (mobile) {
        const viewport = page.viewportSize();
        await page.setViewportSize({ ...viewport, width:320 });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.ok(await page.locator("#top").evaluate(el => el.scrollWidth <= el.clientWidth + 1), "the compact toolbar fits at 320px");
        assert.ok(await page.locator("#workspaces").evaluate(el => el.scrollWidth <= el.clientWidth + 1), "Create app and Share fit in the workspace strip at 320px");
        await page.setViewportSize(viewport);
        // The toolbar's resize handler moves its children on the next animation
        // frame. Finish that layout before testing focus inside the MCP menu.
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      }
      const workspaceApp = page.locator("#workspaces").getByRole("button", {name:"Create app", exact:true});
      assert.equal(await workspaceApp.isVisible(), true, "Create app is available directly from the workspace");
      assert.equal(await page.locator("#makeapp").isVisible(), false, "the second entry is inside Share workflow");
      const mcp = page.getByRole("button", {name:"Use in agents"});
      await mcp.press("Enter");
      const hosted = page.getByRole("dialog", {name:"Run workflows from your agent"}).locator(".ap-hosted").first();
      await hosted.waitFor();
      assert.equal(await hosted.getAttribute("href"), "https://mcp.nanoodle.com/");
      assert.equal(await hosted.evaluate(el => el === document.activeElement), true);
      // A resize or late Updates badge can cause the toolbar to measure again.
      const measureToolbar = () => page.evaluate(() => window.layoutBar());
      await measureToolbar();
      assert.equal(await hosted.evaluate(el => el === document.activeElement), true, "measuring the toolbar keeps the hosted MCP link focused");
      await hosted.press("Escape");
      await hosted.waitFor({state:"hidden"});
      assert.equal(await mcp.evaluate(el => el === document.activeElement), true);
      await measureToolbar();
      assert.equal(await mcp.evaluate(el => el === document.activeElement), true, "measuring the toolbar keeps focus on Use in agents");
      await page.locator("#run").focus();
      await measureToolbar();
      assert.equal(await page.locator("#run").evaluate(el => el === document.activeElement), true, "measuring the toolbar keeps focus on Run");
      const beforeSetup = page.viewportSize();
      if (mobile) {
        await page.setViewportSize({ width:320, height:480 });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      }
      const hintAgents = page.locator("#hintagents");
      await hintAgents.press("Enter");
      await hosted.waitFor();
      // A direct DOM click would bypass any editor controls covering the menu.
      const activate = target => mobile ? target.tap() : target.click();
      const setup = page.locator("#agentpop");
      await page.evaluate(() => {
        const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
        window.copiedSetup = [];
        Object.defineProperty(navigator, "clipboard", {
          configurable:true, value:{writeText:async text => window.copiedSetup.push(text)},
        });
        localStorage.setItem("ngpt_key", "fake-credential-for-copy-test");
        window.resetSetupCopy = () => {
          localStorage.removeItem("ngpt_key");
          if (original) Object.defineProperty(navigator, "clipboard", original);
          else delete navigator.clipboard;
          delete window.copiedSetup;
          delete window.resetSetupCopy;
        };
      });
      try {
        const commands = [];
        for (const [section, name, text] of [
          ["agentskill", "skill install command", "npx skills add nanoodlecom/nanoodle-skill"],
          ["agentmcp", "MCP install command", "claude mcp add nanoodle -- npx -y nanoodle-mcp --graphs ~/noodles"],
        ]) {
          await activate(setup.locator("#" + section + " > summary"));
          const row = setup.getByRole("group", { name, exact:true });
          assert.equal(await row.locator("code").innerText(), text);
          assert(await row.locator("code").evaluate(el => el.scrollWidth <= el.clientWidth + 1), name);
          const copy = row.getByRole("button", { name:"Copy" });
          await activate(copy);
          commands.push(text);
          assert.deepEqual(await page.evaluate(() => window.copiedSetup), commands);
        }
        assert(await setup.evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
          el.getBoundingClientRect().bottom <= innerHeight));
      } finally {
        await page.evaluate(() => window.resetSetupCopy());
      }
      await page.keyboard.press("Escape");
      assert.equal(await hintAgents.evaluate(el => el === document.activeElement), true);
      if (mobile) await page.setViewportSize(beforeSetup);

      const preview = page.getByRole("button", {name:/Play free sample/});
      await preview.waitFor();
      assert.match(await page.locator("#runest").innerText(), /with live models/);
      if (mobile) {
        assert.match(await preview.locator("img").getAttribute("src"), /^data:image\/svg/);
        assert.deepEqual(await page.evaluate(() => Promise.all([demoClip(), demoNarration()])), [null, null]);
        missingMedia = false;
        await page.locator("#hintrun").click();
      } else {
        await page.locator("#hintsteps").click();
        assert.ok(await page.locator("#egtoggle").evaluate(el => el === document.activeElement));
        const tips = [];
        const camera = () => page.evaluate(() => [panX, panY, scale]);
        const framed = await camera();
        for (const type of ["tts","image","upload","vision","ivideo","llm"]) {
          const row = await inspectNode(page, starter.nodes.find(n => n.type === type).id);
          tips.push(await row.locator("p").innerText());
        }
        assert.equal(new Set(tips).size, 6, "each starter box has its own explanation");
        assert.equal(await page.locator('.eg-name[aria-expanded="true"]').count(), 6);
        assert.deepEqual(await camera(), framed, "reading the starter moved the camera");
        assert.equal(await page.locator(".demobadge").count(), 0, "reading the outline ran the sample");
        await page.locator("#egclose").click();
        await preview.press("Enter");
      }
      await advanced.waitFor({state:"visible"});
      const imageNodeId = starter.nodes.find(n => n.type === "image").id;
      await page.locator(`.node[data-id="${imageNodeId}"][data-status="done"] .result img`).waitFor();
      // The relay's later beats land after the painting (the film, then the narrated
      // finale) — wait for every generator node before counting badges, so the count
      // doesn't race the demo's staged pacing.
      for (const type of ["vision", "llm", "ivideo", "tts"]) {
        const nid = starter.nodes.find(n => n.type === type).id;
        await page.locator(`.node[data-id="${nid}"][data-status="done"]`).waitFor();
      }
      assert.equal(await page.locator('.node[data-status="error"]').count(), 0, "sample has no failed nodes");
      assert.equal(await page.locator(".demobadge").count(), 5, "all five generated outputs are labeled as samples");
      assert.ok(await page.locator(`.node[data-id="${imageNodeId}"] .result img`).evaluate(img => img.complete && img.naturalWidth > 0 && img.src.startsWith("data:image/jpeg")),
        "recorded image decodes, including after an earlier failed preview");
      assert.deepEqual(await page.locator(".demobadge").allTextContents(), Array(5).fill("✨ Recorded sample"));
      assert.match(await page.locator("#demopop .dp-txt").innerText(), /free recording.*NanoGPT balance/);
      // The full workflow shrinks on a phone. Check that each shortcut brings
      // the actual recorded result into view, with the other choices still usable.
      const media = type => page.locator(`.node[data-id="${starter.nodes.find(n => n.type === type).id}"] .result`);
      const speech = media("tts").locator("audio");
      assert.equal(await speech.evaluate(el => el.paused), true);
      for (const [type, tag] of [["image","img"],["ivideo","video"],["tts","audio"]]) {
        const button = page.locator(`#demomedia [data-result="${type}"]`);
        if (mobile) await button.tap();
        else await button.press("Enter");
        const player = media(type).locator(tag);
        if (tag !== "img") await page.waitForFunction(el => !el.paused && el.currentTime > 0, await player.elementHandle());
        assert.ok(await player.evaluate(el => {
          const r = el.getBoundingClientRect();
          return r.width >= 210 && r.left >= 0 && r.right <= innerWidth &&
            r.top >= $("demopop").getBoundingClientRect().bottom &&
            r.bottom <= $("controlbar").getBoundingClientRect().top;
        }), "sample shortcut shows " + type);
        if (tag !== "audio") assert.equal(await speech.evaluate(el => el.paused), true);
      }
      await speech.evaluate(el => el.pause());
      if (mobile) {
        await page.setViewportSize({width:320, height:670});
        await page.locator("#demosteps").click();
        for (const [type,media] of [["ivideo","video"],["tts","audio"],["image","img"]]) {
          await zoomToNode(page, starter.nodes.find(n => n.type === type).id);
          assert.ok(await page.locator("#egpanel").isHidden());
          const visible = await page.locator(".eg-current .result.show " + media).first().evaluate(el => {
            const r = el.getBoundingClientRect();
            return r.width >= 150 && r.left >= 0 && r.right <= innerWidth &&
              r.top >= $("exampleguide").getBoundingClientRect().bottom &&
              r.bottom <= $("controlbar").getBoundingClientRect().top;
          });
          assert.ok(visible, "starter guide leaves room for " + media);
        }
        await page.locator("#fit").click();
        assert.ok(await page.locator("#examples").isVisible());
        assert.equal(await page.locator(".eg-current").count(), 0);
        await page.setViewportSize({width:390, height:844});
      } else await page.locator("#demox").click();

      assert.equal(await page.evaluate(() => {
        const film = graph.nodes.find(n => n.type === "ivideo"), player = film.el.querySelector("video");
        const outputs = graph.nodes.map(n => n.out);
        film.el.querySelector("[data-act=run]").click();
        $("run").click();
        return !runningNodes.size && selected === film && !!player && player === film.el.querySelector("video")
          && graph.nodes.every((n, i) => n.out === outputs[i] && !n._sig && !MADE.has(n.out)) && !$("rerun").hidden;
      }), true, "inspecting the recording and pressing Run keep the existing players");

      const shareWorkflow = page.getByRole("button", {name:"Share workflow", exact:true});
      await page.evaluate(() => {
        window.workflowLinksCopied = [];
        copyText = async text => { window.workflowLinksCopied.push(text); return true; };
      });
      await shareWorkflow.click();
      const sharePanel = page.getByRole("dialog", {name:"Share this workflow"});
      await sharePanel.waitFor();
      assert.ok(await sharePanel.evaluate(el => el.matches(":modal")), "Share blocks focus behind the panel");
      const workflowLink = await sharePanel.locator("#sm-url").inputValue();
      assert.match(workflowLink, /#[gj]=/);
      assert.deepEqual(await page.evaluate(() => window.workflowLinksCopied), [], "opening Share does not overwrite the clipboard");
      await sharePanel.getByRole("button", {name:"Copy", exact:true}).click();
      await page.waitForFunction(() => window.workflowLinksCopied.length === 1);
      assert.deepEqual(await page.evaluate(() => window.workflowLinksCopied), [workflowLink]);
      assert.match(await sharePanel.getByRole("status").innerText(), /Copied/);
      await sharePanel.getByRole("button", {name:"Close", exact:true}).click();
      await workspaceApp.click();
      await page.locator("#appnamecreate").click();
      // The iframe element exists before play.html wires its controls and loads
      // the handoff. Use the editor's validated __appready__ handshake instead.
      await page.waitForFunction(() => typeof appFrameLoaded !== "undefined" && appFrameLoaded);
      const builder = page.frameLocator("#appmodalframe");
      await builder.locator("#appframe").waitFor();
      if (mobile) await builder.locator("#barmore").click();
      await builder.locator("#share").click();
      await builder.locator("#sharemenu:not([hidden])").waitFor();
      const link = await builder.locator("#sm-url").inputValue();
      assert.match(link, /#a=/, "share contains a complete app");
      assert.equal(new URL(link).origin, origin, "self-hosted share stays on its origin");
      checkSharedApp(new URL(workflowLink).hash, new URL(link).hash);
      assert.match(await builder.locator("#sm-showcase a").getAttribute("href"), /template=share-workflow\.yml/);
      // The exported artifact must still be available without author credentials.
      await builder.locator("#sm-url").press("Escape");
      if (!await builder.locator("#export").isVisible()) await builder.locator("#barmore").click();
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        builder.locator("#export").click(),
      ]);
      assert.match(download.suggestedFilename(), /\.html$/);
      assert.equal(await download.failure(), null);
      await page.locator("#appmodalclose").click();
      await shareWorkflow.click();
      const shareApp = sharePanel.locator("#makeapp");
      assert.ok((await shareApp.getAttribute("title")).includes(await page.locator("#wsappname").textContent()), "both app actions name the same saved app");
      await shareApp.click();
      await builder.locator("#appframe").waitFor();
      await page.locator("#appmodalclose").click();
      await shareWorkflow.click();
      await sharePanel.getByRole("button", {name:"My apps", exact:true}).click();
      await builder.locator("#appsmenu:not([hidden])").waitFor();

      // Open both copied links as independent visitors. Release the sender's
      // videos and live preview first so the browser can render each new page.
      await page.context().close();
      page = await (await newContext()).newPage();
      await page.goto(workflowLink, {waitUntil:"networkidle"});
      await page.locator(advancedSelector).first().waitFor({state:"visible"});
      await page.context().close();

      const recipient = await (await newContext()).newPage();
      page = recipient;
      await recipient.goto(link, {waitUntil:"networkidle"});
      await recipient.locator("#recwelcome:not([hidden])").waitFor();
      assert.match(await recipient.locator("#recwelcome").innerText(), /NanoGPT/);
      const [oauthRequest] = await Promise.all([
        recipient.waitForRequest(req => new URL(req.url()).pathname === "/oauth/authorize"),
        recipient.locator("#recwelcome-signin").click(),
      ]);
      const oauth = new URL(oauthRequest.url());
      await authorizeIntercepted;
      assert.equal(oauth.origin, "https://nano-gpt.com");
      assert.equal(oauth.searchParams.get("code_challenge_method"), "S256");
      assert.ok(oauth.searchParams.get("state"), "OAuth includes state");
      assert.ok(oauth.searchParams.get("code_challenge"), "OAuth includes PKCE challenge");
      assert.equal(new URL(oauth.searchParams.get("redirect_uri")).origin, origin);
      assert.equal(authorize.length, 1, "only the deliberate sign-in starts OAuth");
      assert.equal(registrations.length, 1, "fresh recipient registers an OAuth client only after sign-in");
      assert.equal(oauth.searchParams.get("client_id"), "browser-smoke-client");
      assert.deepEqual(forbidden, [], "sample, share and export make no paid or unexpected external requests");
      assert.deepEqual(errors, [], "no browser JavaScript errors");
      // Release the OAuth page before opening another cold workspace.
      await Promise.all(contexts.splice(0).map(ctx => ctx.close()));
      page = await (await newContext()).newPage();
      await verifyAppLifecycle(page);
      await page.context().close();
      page = await (await newContext()).newPage();
      await verifyStarterFraming(page);
      assert.deepEqual(forbidden, [], "app lifecycle makes no paid requests");
      assert.deepEqual(errors, [], "app lifecycle has no browser errors");
      console.log(`✓ ${label}: create, update, retry a failed copy, reopen after browsing, edit in a separate workspace, replace a missing app`);
      console.log(`✓ ${label}: sample → app → share/export → recipient NanoGPT OAuth; no paid calls`);
    } catch (error) {
      const builderFrame = page.frames().find(frame => {
        try { return new URL(frame.url()).pathname === "/play.html"; } catch { return false; }
      });
      const shareState = builderFrame ? await builderFrame.evaluate(async () => {
        let clipboardPermission = "unsupported";
        try { clipboardPermission = (await navigator.permissions.query({name:"clipboard-write"})).state; } catch {}
        return {
          documentReady:document.readyState,
          appFramePopulated:Boolean(document.querySelector("#appframe")?.srcdoc),
          shareHidden:document.querySelector("#sharemenu")?.hidden,
          shareHandler:typeof document.querySelector("#share")?.onclick,
          documentFocused:document.hasFocus(),
          userActivation:navigator.userActivation?.isActive,
          clipboardPermission,
        };
      }).catch(() => ({frameUnavailable:true})) : {frameMissing:true};
      // Controlled test state only: no storage, clipboard content, graph fields,
      // authentication values, URLs with fragments, or request/response bodies.
      const redact = text => String(text).slice(0, 2000)
        .replace(/https?:\/\/[^\s]+/g, url => {
          try { const parsed = new URL(url); return parsed.origin + parsed.pathname; } catch { return "[URL]"; }
        })
        .replace(/Bearer\s+[^\s"']+/gi, "Bearer [redacted]");
      const diagnostics = {label, node:process.version, errors:errors.map(redact),
        unexpectedRequests:forbidden.map(redact), consoleErrors, shareState};
      console.error("Browser smoke diagnostics:", JSON.stringify(diagnostics));
      if (process.env.NANOODLE_SMOKE_ARTIFACTS) {
        const dir = resolve(process.env.NANOODLE_SMOKE_ARTIFACTS);
        await mkdir(dir, {recursive:true});
        await page.screenshot({path:resolve(dir, `${label}.png`), fullPage:true}).catch(() => {});
        await writeFile(resolve(dir, `${label}-diagnostics.json`), JSON.stringify(diagnostics, null, 2));
      }
      throw error;
    } finally {
      for (const context of contexts) await context.close();
    }

    // Exercise the literal plus button, with fresh isolated storage in each case.
    // The ordinary activation journey above waits for startup and misses this race.
    for (const scenario of ["starter", "quota", "storage-startup"]) {
      const storageDenied = scenario === "quota";
      const slowStorage = scenario === "storage-startup";
      const tabContext = await newContext();
      const tabPage = await tabContext.newPage();
      tabPage.setDefaultTimeout(15000);
      let releaseStarter;
      const starterGate = new Promise(resolve => { releaseStarter = resolve; });
      let starterRequested;
      const starterSeen = new Promise(resolve => { starterRequested = resolve; });
      if (scenario === "starter") await tabPage.route("**/noodle-graph.json", async route => {
        starterRequested();
        await starterGate;
        await route.fulfill({json:starter});
      });
      if (slowStorage) await tabPage.addInitScript(({song}) => {
        localStorage.setItem("noodle_graph", JSON.stringify(song));
        const open = IDBFactory.prototype.open;
        IDBFactory.prototype.open = function(name, version) {
          if(name !== "nanoodle-workspaces") return open.call(this, name, version);
          // Delay this request's delivery, then use the actual IndexedDB engine.
          // The production code still performs its real read/upgrade transaction.
          const request = {};
          setTimeout(() => {
            const native = open.call(this, name, version);
            native.onupgradeneeded = e => { request.result=native.result; request.onupgradeneeded?.(e); };
            native.onsuccess = e => { request.result=native.result; request.onsuccess?.(e); };
            native.onerror = e => { request.error=native.error; request.onerror?.(e); };
          }, 1000);
          return request;
        };
      }, {song});
      if (storageDenied) await tabPage.addInitScript(({song}) => {
        if (!localStorage.getItem("workspace-test-seeded")) {
          localStorage.setItem("noodle_graph", JSON.stringify(song));
          localStorage.setItem("noodle_keep", "unrelated-data-must-survive");
          localStorage.setItem("workspace-test-seeded", "1");
        }
        // One reload can ask for a database open slower than the 2.5 s first-paint
        // deadline, as a busy CI runner or a slow disk does. Real IndexedDB answers.
        if (sessionStorage.getItem("workspace-test-slow-open")) {
          sessionStorage.removeItem("workspace-test-slow-open");
          const open = IDBFactory.prototype.open;
          IDBFactory.prototype.open = function(name, version) {
            if (name !== "nanoodle-workspaces") return open.call(this, name, version);
            IDBFactory.prototype.open = open;
            const request = {};
            setTimeout(() => {
              // Note the missed deadline now. On a busy runner the automatic retry can finish before the test looks.
              window.__slowOpenError = workspacePersistence().restoreError;
              const native = open.call(this, name, version);
              native.onupgradeneeded = e => { request.result=native.result; request.onupgradeneeded?.(e); };
              native.onsuccess = e => { request.result=native.result; request.onsuccess?.(e); };
              native.onerror = e => { request.error=native.error; request.onerror?.(e); };
            }, 3000);
            return request;
          };
        }
        window.__workspaceCap = Number(sessionStorage.getItem("workspace-test-cap") || Infinity);
        window.__workspaceRejected = [];
        const setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
          if (this === localStorage) {
            const usage = Object.keys(localStorage).reduce((n,k) => n + k.length + localStorage.getItem(k).length, 0);
            const old = localStorage.getItem(key);
            const projected = usage - (old === null ? 0 : key.length + old.length) + key.length + String(value).length;
            if (projected > window.__workspaceCap) {
              window.__workspaceRejected.push({key, projected, cap:window.__workspaceCap});
              throw new DOMException("Synthetic aggregate storage budget exceeded", "QuotaExceededError");
            }
          }
          return setItem.call(this, key, value);
        };
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function(...args) {
          if (this.name === "workspaces" && window.__denyWorkspaceDatabase)
            throw new DOMException("Synthetic browser storage denial", "QuotaExceededError");
          return put.apply(this, args);
        };
      }, {song});
      const openBlank = async () => {
        // Mobile intentionally folds the plus/strip into the Workspaces menu.
        // Desktop still clicks the literal plus, through Playwright hit testing.
        const control = mobile ? "#wsdrop" : "#wsadd";
        const menu = mobile ? "#wsdropmenu" : "#wschooser";
        await tabPage.locator(control).click();
        await tabPage.locator(`${menu}:not([hidden])`).waitFor({state:"visible"});
        assert.equal(await tabPage.locator(control).getAttribute("aria-expanded"), "true");
        await tabPage.locator(`${menu} [data-ws="blank"]`).click();
      };
      const switchToOriginal = async () => {
        if (mobile) {
          await tabPage.locator("#wsdrop").click();
          await tabPage.locator("#wsdropmenu .wsname").first().click();
        } else await tabPage.locator('#wstabs .wstab[data-id="w1"]').click();
      };
      const saveBackup = async () => {
        if (!await tabPage.locator("#save").isVisible()) await tabPage.locator("#morebtn").click();
        const [backup] = await Promise.all([
          tabPage.waitForEvent("download"), tabPage.locator("#save").click(),
        ]);
        assert.equal(await backup.failure(), null);
        assert.ok(backup.suggestedFilename().endsWith(".noodle"));
        // Playwright stores downloads under extensionless UUIDs. Use the
        // actual name to exercise project open, including the workspace title.
        return {name:backup.suggestedFilename(), mimeType:"application/json", buffer:await readFile(await backup.path())};
      };
      const settle = () => tabPage.evaluate(() => settleWorkspaceStorage());
      try {
        await tabPage.goto(origin, {waitUntil:"domcontentloaded"});
        if (slowStorage) {
          assert.equal(await tabPage.locator("#world .node").count(), 0, "the stored graph has not restored yet");
          await openBlank();
          await tabPage.waitForFunction(() => !initialCanvasUnclaimed());
          assert.equal(await tabPage.locator("#world .node").count(), 0);
          assert.equal(await tabPage.locator("#wstabs .wstab").count(), 2, "an early choice opens beside the restored Song idea");
          await switchToOriginal();
          assert.equal(await tabPage.evaluate(() => graph.nodes.find(n => n.id === "n1").fields.text), "SYNTHETIC SONG IDEA");
        } else if (!storageDenied) {
          await starterSeen;
          assert.equal(await tabPage.locator("#world .node").count(), 0, "starter is still loading");
          await openBlank();
          releaseStarter();
          await tabPage.waitForLoadState("networkidle");
          await tabPage.waitForFunction(() => !initialCanvasUnclaimed());
          assert.equal(await tabPage.locator("#world .node").count(), 0, "late starter preserves the Blank choice");
          assert.equal(await tabPage.locator("#wstabs .wstab").count(), 1, "early Blank reuses the default tab");
          assert.equal(await tabPage.locator("#wstabs .wstab.on").getAttribute("data-id"), "w1");
          assert.match(await tabPage.locator("#workspaces").innerText(), /Blank canvas/);
        } else {
          await canvasReady(tabPage);
          const original = await tabPage.evaluate(() => {
            flushSave();
            const usage = Object.keys(localStorage).reduce((n,k) => n + k.length + localStorage.getItem(k).length, 0);
            window.__workspaceCap = usage + 512;
            sessionStorage.setItem("workspace-test-cap", String(window.__workspaceCap));
            graph.nodes.find(n => n.type === "music").out = {audio:"data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA="};
            return JSON.stringify(serializeGraph());
          });
          const legacy = await tabPage.evaluate(() => localStorage.getItem("noodle_graph"));
          assert.equal(await tabPage.locator("#world .node").count(), song.nodes.length);
          for (let attempt = 0; attempt < 3; attempt++) {
            await openBlank();
            assert.equal(await tabPage.locator("#world .node").count(), 0, "new tab works while local storage stays full");
            await switchToOriginal();
            const restored = JSON.parse(await tabPage.evaluate(() => JSON.stringify(serializeGraph())));
            assert.deepEqual(graphContent(restored), graphContent(JSON.parse(original)), "switch back preserves the entire Song idea and upload");
            assert.ok(await tabPage.evaluate(() => graph.nodes.find(n => n.type === "music").out.audio), "generated results survive in-session switching");
            assert.equal(await tabPage.locator("#wstabs .wstab.on").getAttribute("data-id"), "w1");
          }
          assert.equal((await settle()).mode, "browser", "fallback is durably committed before refresh");
          assert.equal(await tabPage.evaluate(() => workspacePersistence().cause.key), "noodle_ws_w1", "the duplicate shelving write caused the fallback");
          assert.equal(await tabPage.evaluate(() => localStorage.getItem("noodle_graph")), legacy, "the last legacy durable graph is not deleted or evicted");

          const backup = await saveBackup();
          const {name:savedName, ...saved} = JSON.parse(backup.buffer.toString("utf8"));
          assert.equal(savedName, "Song idea", "the file title follows its workspace");
          assert.equal(saved.nodes.find(n => n.id === "upload-test").fields.image, uploadedPNG, "Save includes uploaded inputs");
          assert.ok(saved.nodes.every(n => !n.out), "generated results keep their existing excluded-from-backup semantics");
          await openBlank();
          await tabPage.locator("#loadfile").setInputFiles(backup);
          await tabPage.waitForFunction(() => graph.nodes.some(n => n.id === "upload-test"));
          assert.equal(await tabPage.evaluate(() => workspaceFileTitle()), "Song idea 2", "a second copy keeps the title with a unique suffix");
          assert.equal((await settle()).mode, "browser", "Load persists immediately while local storage stays full");
          assert.deepEqual(graphContent(JSON.parse(await tabPage.evaluate(() => JSON.stringify(serializeGraph())))), graphContent(saved), "Save → Load restores the complete workflow");
          await reloadWorkspace(tabPage);
          // Simulate a late font changing the five rows of a Join separator.
          // ResizeObserver must not turn that reflow into a saved user edit.
          const reflow = await tabPage.evaluate(async () => {
            const ta = document.querySelector('#world textarea[data-f="sep"]');
            const before = ta.offsetHeight;
            ta.style.lineHeight = "40px";
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            return ta.offsetHeight > before;
          });
          assert.ok(reflow, "the separator really grew after reload");
          assert.deepEqual(graphContent(JSON.parse(await tabPage.evaluate(() => JSON.stringify(serializeGraph())))), graphContent(saved), "refresh restores the loaded workspace from browser storage");

          // A second independent storage failure must keep usable tabs and offer
          // an actual Save export. Retry must persist the newest edit, not the old record.
          await tabPage.evaluate(() => { window.__denyWorkspaceDatabase = true; });
          const idea = tabPage.locator('.node[data-id="n1"] textarea').first();
          await idea.fill("NEWEST UNSAVED SONG IDEA");
          assert.equal((await settle()).mode, "session", "uncommitted state is never labeled saved");
          await tabPage.locator("#wspersistence-save").waitFor({state:"visible"});
          assert.match(await tabPage.locator("#wspersistence").innerText(), /visit only/);
          assert.ok(await tabPage.evaluate(() => {
            const e = new Event("beforeunload", {cancelable:true}); dispatchEvent(e); return e.defaultPrevented;
          }), "unpersisted work warns before refresh/close");
          const visitBackup = await saveBackup();
          await idea.fill("TEMPORARY CHANGE BEFORE LOAD");
          await settle();
          await tabPage.locator("#loadfile").setInputFiles(visitBackup);
          await tabPage.waitForFunction(() => graph.nodes.find(n => n.id === "n1")?.fields.text === "NEWEST UNSAVED SONG IDEA");
          assert.equal((await settle()).mode, "session", "Load is usable even when both browser stores reject writes");
          await idea.fill("EVEN NEWER SONG IDEA");
          await settle();
          await tabPage.evaluate(() => { window.__denyWorkspaceDatabase = false; });
          await tabPage.locator("#wspersistence-retry").click();
          assert.equal((await settle()).mode, "browser", "Retry saving commits the current state after recovery");
          // Reload with a database open that misses the first-paint deadline. Boot
          // paints the old local backup, then the automatic retry reads the record.
          const tabsBefore = await tabPage.evaluate(() => readWorkspaces().tabs.map(t => t.name));
          await tabPage.evaluate(() => { sessionStorage.setItem("workspace-test-slow-open", "1"); });
          await reloadWorkspace(tabPage);
          await tabPage.waitForFunction(() => window.__slowOpenError !== undefined);
          assert.equal(await tabPage.evaluate(() => window.__slowOpenError), "BrowserStorageTimeout", "the slow open really missed the first-paint deadline");
          await tabPage.waitForFunction(() => !wsInitFlight && wsRecoveryRetryT === null && !wsRestoreFailed);
          assert.equal((await settle()).mode, "browser");
          assert.equal(await tabPage.evaluate(() => graph.nodes.find(n => n.id === "n1").fields.text), "EVEN NEWER SONG IDEA", "recovery never overwrites newer edits with an old backup");
          assert.deepEqual(await tabPage.evaluate(() => readWorkspaces().tabs.map(t => t.name)), tabsBefore, "an unchanged local backup does not come back as a Recovered visit tab");
          await openBlank();
          const legacyFile = resolve(root, "scripts/fixtures/legacy-noodle-graph.json");
          await tabPage.locator("#loadfile").setInputFiles(legacyFile);
          await tabPage.waitForFunction(() => graph.nodes.some(n => n.name === "Night desk"));
          await settle();
          await reloadWorkspace(tabPage);
          const oldWorkflow = JSON.parse(await readFile(legacyFile, "utf8"));
          assert.deepEqual(graphContent(JSON.parse(await tabPage.evaluate(() => JSON.stringify(serializeGraph())))), graphContent(oldWorkflow), "old imported workflows and their uploads survive Load and refresh");
          await switchToOriginal();
          assert.equal(await tabPage.evaluate(() => graph.nodes.find(n => n.id === "n1").fields.text), "SYNTHETIC SONG IDEA", "the original workspace survives imports, edits and refreshes");
          assert.equal(await tabPage.evaluate(() => localStorage.getItem("noodle_keep")), "unrelated-data-must-survive");
          await settle();
        }
        assert.deepEqual(forbidden, [], "workspace clicks make no paid or unexpected external requests");
        assert.deepEqual(errors, [], "workspace clicks produce no browser JavaScript errors");
        console.log(`✓ workspace ${mobile ? "menu" : "plus"} ${label}: ${slowStorage ? "first click during browser storage restore → Blank beside saved Song idea" : storageDenied ? "Song idea + results → tight aggregate quota → usable tabs → Save/Load → refresh → visit-only warning/export → retry newest edit → legacy import" : "first click → chooser → Blank survives slow startup"}; no paid calls`);
      } catch (error) {
        if (process.env.NANOODLE_SMOKE_ARTIFACTS) {
          const dir = resolve(process.env.NANOODLE_SMOKE_ARTIFACTS);
          await mkdir(dir, {recursive:true});
          await tabPage.screenshot({path:resolve(dir, `workspace-${label}-${scenario}.png`), fullPage:true}).catch(() => {});
        }
        throw error;
      } finally {
        releaseStarter();
        await tabContext.close();
      }
    }
    // Refresh in the input event's own task, before the 250ms save can run.
    // A second backend holds edits in IDB and rejects writes on the departing
    // page; the next page must replay its session journal exactly once.
    for(const backend of ["local","indexedDB"]){
      const refreshContext=await newContext(),refreshPage=await refreshContext.newPage();
      refreshPage.setDefaultTimeout(15000);
      refreshPage.on("dialog",d=>(d.type()==="beforeunload"?d.accept():d.dismiss()));
      await refreshPage.goto(origin+"/__workspace-test-seed");
      await refreshPage.evaluate(async({backend,uploadedPNG})=>{
        const make=text=>JSON.stringify({v:1,nodes:[{id:"n1",type:"text",x:30,y:40,fields:{text}},
          {id:"n2",type:"upload",x:350,y:40,fields:{image:uploadedPNG}}],links:[],nid:3,lid:1});
        const values={noodle_graph:make("BEFORE REFRESH"),noodle_ws_w2:make("OTHER REFRESH WORKSPACE"),
          noodle_workspaces:JSON.stringify({v:1,active:"w1",seq:2,tabs:[{id:"w1",name:"Refresh test"},{id:"w2",name:"Other workspace"}]})};
        for(const [key,value] of Object.entries(values))localStorage.setItem(key,value);
        localStorage.setItem("noodle_hint_dismissed","1");localStorage.setItem("noodle_connect_hint_dismissed","1");
        if(backend==="indexedDB"){
          const db=await new Promise((resolve,reject)=>{const r=indexedDB.open("nanoodle-workspaces",1);
            r.onupgradeneeded=()=>r.result.createObjectStore("workspaces");r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
          await new Promise((resolve,reject)=>{const tx=db.transaction("workspaces","readwrite");
            tx.objectStore("workspaces").put({v:1,values,generation:"refresh-base"},"state");tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});
          db.close();
        }
      },{backend,uploadedPNG});
      if(backend==="indexedDB")await refreshPage.addInitScript(()=>{
        const set=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
          if(this===localStorage && /^noodle_(graph|workspaces|ws_|editor_app|workspace_recovery)/.test(key))
            throw new DOMException("Synthetic local quota","QuotaExceededError");
          return set.call(this,key,value);
        };
        // Leave the last journal in place beyond the initial read deadline.
        // A late result and the automatic retry must agree on tab identity.
        const open=IDBFactory.prototype.open;
        IDBFactory.prototype.open=function(name,...args){
          if(name!=="nanoodle-workspaces" || !sessionStorage.getItem("delay-refresh-open")) return open.call(this,name,...args);
          sessionStorage.removeItem("delay-refresh-open");
          const request={};
          setTimeout(()=>{
            const native=open.call(this,name,...args);
            native.onsuccess=()=>{request.result=native.result;request.onsuccess?.();window.__lateRefreshOpen=true;};
            native.onerror=()=>{request.error=native.error;request.onerror?.();};
          },3100);
          return request;
        };
        const put=IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put=function(...args){
          if(this.name==="workspaces" && window.__denyRefreshSave)throw new DOMException("Synthetic interrupted save","QuotaExceededError");
          return put.apply(this,args);
        };
      });
      try{
        await refreshPage.goto(origin,{waitUntil:"networkidle"});
        for(let attempt=1;attempt<=3;attempt++){
          const expected=`LATEST ${backend} REFRESH EDIT ${attempt}`;
          // The network can be idle while IndexedDB is still restoring the
          // canvas. Start the edit only when its field is available.
          const input = refreshPage.locator('.node[data-id="n1"] textarea');
          await input.waitFor({state:"visible"});
          if(backend==="indexedDB"){
            await refreshPage.evaluate(()=>{window.__denyRefreshSave=true;});
            await input.fill("FAILED BACKGROUND SAVE "+attempt);
            assert.equal((await refreshPage.evaluate(()=>settleWorkspaceStorage())).mode,"session");
          }
          const slowOpen=backend==="indexedDB" && attempt===3;
          await Promise.all([
            refreshPage.waitForNavigation({waitUntil:"networkidle"}),
            input.evaluate((field,{expected,slowOpen})=>{
              if(slowOpen) sessionStorage.setItem("delay-refresh-open","1");
              field.value="EARLIER KEYSTROKE";field.dispatchEvent(new Event("input",{bubbles:true}));
              field.value=expected;field.dispatchEvent(new Event("input",{bubbles:true}));
              location.reload();
            },{expected,slowOpen}),
          ]);
          await refreshPage.waitForFunction(({expected,slowOpen})=>graph.nodes.find(n=>n.id==="n1")?.fields.text===expected
            && !wsRestorePending && !wsRestoreFailed && !wsInitFlight && (!slowOpen || window.__lateRefreshOpen),{expected,slowOpen});
          const settled=await refreshPage.evaluate(()=>settleWorkspaceStorage());
          if(backend==="indexedDB") assert.equal(settled.mode,"browser");
          if(slowOpen) assert.equal(settled.cause?.name,"BrowserStorageTimeout");
          assert.equal(settled.persistenceError,null);
          assert.deepEqual(await refreshPage.evaluate(()=>{
            const {active,tabs}=readWorkspaces();
            return {active,ids:tabs.map(t=>t.id)};
          }),{active:"w1",ids:["w1","w2"]},"repeat refresh preserves tab identities and focus");
          assert.equal(await refreshPage.evaluate(()=>localStorage.getItem("noodle_workspace_recovery")),null);
          assert.equal(await refreshPage.evaluate(()=>graph.nodes.find(n=>n.id==="n2").fields.image),uploadedPNG);
          assert.equal(await refreshPage.evaluate(()=>JSON.parse(workspaceStorage.getItem("noodle_ws_w2")).nodes[0].fields.text),"OTHER REFRESH WORKSPACE");
          assert.equal(await refreshPage.evaluate(()=>sessionStorage.getItem("noodle_workspace_recovery")),null,"successful replay cleans its journal");
        }
        assert.deepEqual(forbidden,[]);assert.deepEqual(errors,[]);
        console.log(`✓ refresh ${label}/${backend}: repeated input → immediate reload, failed background saves, uploads and other tabs retained`);
      }finally{await refreshContext.close();}
    }
    // Start with newer IDB-only tabs plus an older local backup, then fail the
    // actual restore request. Neither Retry nor healthy reload may erase either branch.
    for (const failure of ["open", "read", "timeout", "unavailable", "overlap"]) {
      const recoveryContext = await newContext();
      const seedPage = await recoveryContext.newPage();
      await seedPage.goto(origin + "/__workspace-test-seed");
      await seedPage.evaluate(async () => {
        const make = text => JSON.stringify({v:1,nodes:[{id:"n1",type:"text",x:30,y:40,fields:{text}}],links:[],nid:2,lid:1});
        localStorage.setItem("noodle_graph",make("LEGACY BACKUP"));
        localStorage.setItem("noodle_workspaces",JSON.stringify({v:1,active:"w1",seq:1,tabs:[{id:"w1",name:"Local backup"}]}));
        const db = await new Promise((resolve,reject) => {
          const req=indexedDB.open("nanoodle-workspaces",1);
          req.onupgradeneeded=()=>req.result.createObjectStore("workspaces");
          req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
        });
        await new Promise((resolve,reject) => {
          const tx=db.transaction("workspaces","readwrite");
          tx.objectStore("workspaces").put({v:1,values:{
            noodle_graph:make("IDB ONLY TAB"),noodle_ws_w1:make("IDB ORIGINAL"),
            noodle_workspaces:JSON.stringify({v:1,active:"w2",seq:2,tabs:[{id:"w1",name:"IDB original"},{id:"w2",name:"IDB only"}]}),
          }},"state");
          tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error);
        });
        db.close();
      });
      await seedPage.close();
      const recoveryPage = await recoveryContext.newPage();
      recoveryPage.setDefaultTimeout(15000);
      // This page contains synthetic edits with a recovery journal; accept only
      // this test page's unload warning when explicitly exercising reload.
      recoveryPage.on("dialog", dialog => dialog.accept());
      await recoveryPage.addInitScript(({failure}) => {
        const broken = () => sessionStorage.getItem("restore-test-healthy") !== "1";
        if(failure==="overlap") {
          // The manual race gate is independent of the separately tested 2.5s
          // timeout. Allow UI-action latency without timing out this race fixture.
          const timeout=window.setTimeout.bind(window);
          window.setTimeout=(fn,ms,...args)=>timeout(fn,ms===2500?10000:ms,...args);
        }
        if(failure==="unavailable" && broken()) Object.defineProperty(window,"indexedDB",{value:undefined,configurable:true});
        const open=IDBFactory.prototype.open;
        window.__restoreRequests=0;
        IDBFactory.prototype.open=function(name,version){
          if(name==="nanoodle-workspaces" && failure==="overlap" && !broken() && sessionStorage.getItem("restore-test-overlap-done")!=="1") {
            window.__restoreRequests++;
            const req={},native=open.call(this,name,version);
            native.onsuccess=()=>{
              window.__releaseRestoreOpen=()=>{req.result=native.result;req.onsuccess?.();};
              window.__restoreReadPending=true;
            };
            native.onerror=()=>{req.error=native.error;req.onerror?.();};
            return req;
          }
          if(name!=="nanoodle-workspaces" || !broken() || failure==="read") return open.call(this,name,version);
          const req={};
          if(failure==="open" || failure==="overlap") setTimeout(()=>{req.error=new DOMException("Synthetic open failure","UnknownError");req.onerror?.();},0);
          else setTimeout(()=>{
            const native=open.call(this,name,version);
            native.onsuccess=()=>{req.result=native.result; req.onsuccess?.(); window.__lateWorkspaceOpenDelivered=true;};
            native.onerror=()=>{req.error=native.error; req.onerror?.();};
          },3200);
          return req;
        };
        const get=IDBObjectStore.prototype.get;
        IDBObjectStore.prototype.get=function(key){
          if(this.name!=="workspaces" || !broken() || failure!=="read") return get.call(this,key);
          const req={};
          setTimeout(()=>{req.error=new DOMException("Synthetic read failure","UnknownError");req.onerror?.();},0);
          return req;
        };
      },{failure});
      try {
        await recoveryPage.goto(origin,{waitUntil:"domcontentloaded"});
        await recoveryPage.waitForFunction(()=>typeof workspacePersistence==="function" && workspacePersistence().restoreFailed && graph.nodes.length>0);
        assert.equal((await recoveryPage.evaluate(()=>workspacePersistence())).mode,"session","failed restore never silently promotes the stale local backup");
        await recoveryPage.locator('.node[data-id="n1"] textarea').fill("NEWEST RECOVERY EDIT " + failure);
        await recoveryPage.evaluate(()=>settleWorkspaceStorage());
        assert.equal(await recoveryPage.evaluate(()=>workspacePersistence().recoveryBackup),"local","edits are journaled separately without touching unread IDB");
        if(mobile){
          await recoveryPage.locator("#wsdrop").click();
          await recoveryPage.locator("#wsdropmenu .wsrow.on .wsx").click();
        }else await recoveryPage.locator("#wstabs .wstab.on .wsx").click();
        await recoveryPage.locator("#wscloseundo-action").click();
        assert.equal(await recoveryPage.evaluate(()=>graph.nodes.find(n=>n.id==="n1").fields.text),"NEWEST RECOVERY EDIT " + failure,"close/Undo during unreadable storage preserves this visit's edits");
        await recoveryPage.evaluate(()=>settleWorkspaceStorage());
        assert.match(await recoveryPage.locator("#wspersistence").innerText(),/could not be restored/);
        if(failure==="timeout") {
          await recoveryPage.waitForFunction(()=>window.__lateWorkspaceOpenDelivered);
          assert.ok(await recoveryPage.evaluate(()=>workspacePersistence().restoreFailed),"a late open callback cannot silently change storage authority");
        }
        let expectedText=(failure==="read" ? "RAPID RECOVERY EDIT " : "NEWEST RECOVERY EDIT ")+failure;
        if(failure==="read") await recoveryPage.locator('.node[data-id="n1"] textarea').fill(expectedText);
        if(failure==="open" || failure==="overlap") {
          // Keep the synthetic open failure active for the automatic retry.
          // Otherwise it can win between restoring access and pressing Retry,
          // making the manual control disappear before the click lands.
          await recoveryPage.waitForFunction(()=>wsRecoveryRetries===1 && !wsInitFlight && workspacePersistence().restoreFailed);
        }
        await recoveryPage.evaluate(()=>sessionStorage.setItem("restore-test-healthy","1"));
        if(failure==="overlap") {
          await recoveryPage.locator("#wspersistence-retry").click();
          await recoveryPage.waitForFunction(()=>window.__restoreReadPending);
          const field=recoveryPage.locator('.node[data-id="n1"] textarea');
          await field.fill("EDIT B WHILE RETRY IS PENDING");
          await recoveryPage.evaluate(()=>settleWorkspaceStorage());
          assert.ok(await recoveryPage.locator("#wspersistence-retry").isDisabled(),"a pending retry cannot be started again from the UI");
          // Force the duplicate handler as well: correctness must not depend on
          // button state or event ordering. It must share the first init promise.
          await recoveryPage.evaluate(()=>{void document.getElementById("wspersistence-retry").onclick();});
          expectedText="LATEST OVERLAPPING RETRY EDIT";
          await field.fill(expectedText);
          await recoveryPage.evaluate(()=>settleWorkspaceStorage());
          assert.equal(await recoveryPage.evaluate(()=>window.__restoreRequests),1,"overlapping Retry shares one storage restore");
          await recoveryPage.evaluate(()=>{sessionStorage.setItem("restore-test-overlap-done","1");window.__releaseRestoreOpen();});
          await recoveryPage.waitForFunction(()=>!workspacePersistence().restoreFailed && workspacePersistence().mode==="browser");
        } else if(failure==="open") {
          await recoveryPage.locator("#wspersistence-retry").click();
          await recoveryPage.waitForFunction(()=>!workspacePersistence().restoreFailed && workspacePersistence().mode==="browser");
        } else await reloadWorkspace(recoveryPage);
        await recoveryPage.evaluate(()=>settleWorkspaceStorage());
        assert.equal(await recoveryPage.evaluate(()=>readWorkspaces().tabs.length),3,"IDB-only tabs and the recovery visit are all retained");
        assert.equal(await recoveryPage.evaluate(()=>graph.nodes[0].fields.text),expectedText);
        await reloadWorkspace(recoveryPage);
        assert.equal(await recoveryPage.evaluate(()=>readWorkspaces().tabs.length),3,"a consumed recovery journal does not duplicate or overwrite work on healthy reload");
        assert.equal(await recoveryPage.evaluate(()=>graph.nodes[0].fields.text),expectedText);
        if(mobile) {
          await recoveryPage.locator("#wsdrop").click();
          await recoveryPage.locator("#wsdropmenu").getByRole("button",{name:"IDB only",exact:true}).click();
        } else await recoveryPage.locator('#wstabs .wstab[data-id="w2"]').click();
        assert.equal(await recoveryPage.evaluate(()=>graph.nodes[0].fields.text),"IDB ONLY TAB","Retry/reload never deletes a previously unread IDB-only workspace");
        await recoveryPage.evaluate(()=>settleWorkspaceStorage());
        if(failure==="open") {
          const backupPage=await recoveryContext.newPage();
          await backupPage.goto(origin+"/workspace-recovery.html");
          const button=backupPage.locator('button[data-source="browser"][data-id="w2"]');
          await button.waitFor({state:"visible"});
          const [backup]=await Promise.all([backupPage.waitForEvent("download"),button.click()]);
          assert.ok(backup.suggestedFilename().endsWith(".noodle"));
          const recovered=JSON.parse(await readFile(await backup.path(),"utf8"));
          assert.equal(recovered.nodes[0].fields.text,"IDB ONLY TAB","the same-origin read-only recovery page exports an IDB-only workflow");
          assert.equal(await backupPage.locator('button[data-source="legacy"]').count(),1,"the retained legacy backup is separately available");
          await backupPage.close();
          await reloadWorkspace(recoveryPage);
          assert.equal(await recoveryPage.evaluate(()=>readWorkspaces().tabs.length),3,"backup export does not mutate workspace storage");
          await recoveryPage.evaluate(async()=>{
            const db=await new Promise((resolve,reject)=>{const r=indexedDB.open("nanoodle-workspaces",1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
            await new Promise((resolve,reject)=>{
              const tx=db.transaction("workspaces","readwrite"),store=tx.objectStore("workspaces"),r=store.get("state");
              r.onsuccess=()=>{
                const record=r.result,index=JSON.parse(record.values.noodle_workspaces);
                index.tabs.push({id:"w9",name:"Other writer"});index.seq=9;
                record.values.noodle_workspaces=JSON.stringify(index);
                record.values.noodle_ws_w9=JSON.stringify({v:1,nodes:[{id:"n1",type:"text",x:20,y:30,fields:{text:"OTHER WRITER TAB"}}],links:[],nid:2,lid:1});
                record.generation="synthetic-other-writer";store.put(record,"state");
              };
              tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
            });db.close();
          });
          await recoveryPage.locator('.node[data-id="n1"] textarea').fill("UNCOMMITTED CONCURRENT EDIT");
          const conflict=await recoveryPage.evaluate(()=>settleWorkspaceStorage());
          assert.equal(conflict.mode,"session");assert.equal(conflict.cause.name,"WorkspaceConflict","an older window cannot overwrite a newer database snapshot");
          await recoveryPage.locator("#wspersistence-retry").click();
          await recoveryPage.waitForFunction(()=>!workspacePersistence().restoreFailed && workspacePersistence().mode==="browser");
          assert.ok(await recoveryPage.evaluate(()=>readWorkspaces().tabs.some(t=>t.id==="w9")),"conflict recovery preserves the other writer's IDB-only tab");
          assert.equal(await recoveryPage.evaluate(()=>graph.nodes[0].fields.text),"UNCOMMITTED CONCURRENT EDIT","conflict recovery also preserves this visit's newest edit");
          await reloadWorkspace(recoveryPage);
          assert.equal(await recoveryPage.evaluate(()=>graph.nodes[0].fields.text),"UNCOMMITTED CONCURRENT EDIT");
        }
        assert.deepEqual(forbidden,[]); assert.deepEqual(errors,[]);
        console.log(`✓ workspace recovery ${label}: ${failure} failure → edit → ${failure==="open" || failure==="overlap" ? "Retry" : "healthy reload"} → preserve both saved tabs and newest visit`);
      } catch(error) {
        if(process.env.NANOODLE_SMOKE_ARTIFACTS){
          const dir=resolve(process.env.NANOODLE_SMOKE_ARTIFACTS);await mkdir(dir,{recursive:true});
          await recoveryPage.screenshot({path:resolve(dir,`recovery-${label}-${failure}.png`),fullPage:true}).catch(()=>{});
        }
        throw error;
      } finally { await recoveryContext.close(); }
    }
    // Real close controls, action buttons and native keyboard dispatch. The
    // tombstones are visit-only; persisted graphs still use the storage adapter.
    {
      const closeContext=await newContext();
      const closePage=await closeContext.newPage();closePage.setDefaultTimeout(15000);
      const dialogs=[];
      closePage.on("dialog",async dialog=>{dialogs.push(dialog.type());await dialog.dismiss();});
      await closePage.addInitScript(({song})=>{
        if(!localStorage.getItem("close-test-seeded")){
          const other={v:1,nodes:[{id:"other",type:"text",x:30,y:30,fields:{text:"OTHER WORKFLOW"},name:"Other"}],links:[],nid:2,lid:1};
          localStorage.setItem("noodle_graph",JSON.stringify(song));
          localStorage.setItem("noodle_ws_w2",JSON.stringify(other));
          localStorage.setItem("noodle_ws_w3",JSON.stringify(other));
          localStorage.setItem("noodle_workspaces",JSON.stringify({v:1,seq:3,active:"w1",tabs:[
            {id:"w1",name:"Song idea",app:null},{id:"w2",name:"Poster",app:null},{id:"w3",name:"Sketch",app:null}]}));
          localStorage.setItem("close-test-seeded","1");
          localStorage.setItem("noodle_hint_dismissed","1");localStorage.setItem("noodle_connect_hint_dismissed","1");
        }
        const set=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
          if(this===localStorage && window.__closeStorageFull && /^noodle_(graph|workspaces|ws_|editor_app)/.test(key))throw new DOMException("Synthetic full storage","QuotaExceededError");
          return set.call(this,key,value);
        };
        const put=IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put=function(...args){
          if(this.name==="workspaces" && window.__closeDatabaseDenied)throw new DOMException("Synthetic database denial","QuotaExceededError");
          return put.apply(this,args);
        };
      },{song});
      const closeTab=async id=>{
        if(mobile){
          if(!await closePage.locator("#wsdropmenu").isVisible())await closePage.locator("#wsdrop").click();
          const index=await closePage.evaluate(id=>readWorkspaces().tabs.findIndex(t=>t.id===id),id);
          await closePage.locator("#wsdropmenu .wsrow").nth(index).locator(".wsx").click();
        }else await closePage.locator(`#wstabs .wstab[data-id="${id}"] .wsx`).click();
      };
      const ids=()=>closePage.evaluate(()=>readWorkspaces().tabs.map(t=>t.id));
      const shortcut=async key=>{await closePage.evaluate(()=>document.activeElement?.blur());await closePage.keyboard.press(key);};
      try{
        await closePage.goto(origin+"/?product=off&na=0",{waitUntil:"domcontentloaded"});
        await canvasReady(closePage);
        await closePage.evaluate(()=>{const n=graph.nodes.find(n=>n.id==="n1");n.out={text:"GENERATED IN THIS VISIT"};pushUndo();});
        await closeTab("w2");
        assert.deepEqual(await ids(),["w1","w3"],"inactive close is immediate");
        assert.match(await closePage.locator("#wscloseundo").innerText(),/Closed “Poster”/);
        assert.equal(await closePage.locator("#wscloseundo").getAttribute("role"),"status");
        assert.equal(await closePage.locator("#wscloseundo").getAttribute("aria-live"),"polite");
        assert.equal(await closePage.locator("#wscloseundo-action").evaluate(el=>el===document.activeElement),false,"notice does not steal focus");
        assert.ok(await closePage.locator("#wscloseundo-action").evaluate(el=>el.getBoundingClientRect().height>=44),"Undo is a touch-sized button");
        // A rename input and contenteditable retain browser undo, even while a
        // close is pending. Merely opening an editor must not close another tab.
        if(mobile){
          const rename=closePage.locator("#wsdropmenu input.wsrename");
          await rename.focus();await closePage.keyboard.press("Control+z");
        }else{
          await closePage.locator('#wstabs .wstab[data-id="w1"]').press("F2");
          await closePage.locator("#wstabs input.wsrename").press("Control+z");
        }
        assert.deepEqual(await ids(),["w1","w3"],"rename input Ctrl+Z never reopens tabs");
        const native=await closePage.evaluate(()=>{
          const el=document.createElement("div");el.contentEditable="true";document.body.append(el);el.focus();
          const event=new KeyboardEvent("keydown",{key:"z",ctrlKey:true,bubbles:true,cancelable:true});el.dispatchEvent(event);
          const prevented=event.defaultPrevented;el.remove();return prevented;
        });
        assert.equal(native,false,"contenteditable keeps native undo");
        if(process.env.NANOODLE_SMOKE_ARTIFACTS){
          // Keep Undo available while a slow renderer captures the artifact.
          await closePage.locator("#wscloseundo-action").focus();
          const dir=resolve(process.env.NANOODLE_SMOKE_ARTIFACTS);await mkdir(dir,{recursive:true});
          await closePage.screenshot({path:resolve(dir,`close-undo-${label}.png`),fullPage:true});
        }
        await closePage.locator("#wscloseundo-action").click();
        assert.deepEqual(await ids(),["w1","w2","w3"],"button restores inactive tab at original position");
        assert.equal(await closePage.evaluate(()=>readWorkspaces().active),"w1","inactive Undo keeps current workflow");
        await closeTab("w1");
        assert.equal(await closePage.evaluate(()=>readWorkspaces().active),"w2");
        await shortcut("Control+z");
        assert.equal(await closePage.evaluate(()=>readWorkspaces().active),"w1","literal keyboard Undo restores active close");
        assert.equal(await closePage.evaluate(()=>graph.nodes.find(n=>n.id==="n1").out.text),"GENERATED IN THIS VISIT","Undo retains generated results in this visit");
        assert.equal(await closePage.evaluate(()=>graph.nodes.find(n=>n.id==="upload-test").fields.image),uploadedPNG);
        await shortcut("Control+Shift+z");
        assert.deepEqual(await ids(),["w2","w3"],"keyboard Redo closes restored active tab");
        await closeTab("w3");
        await shortcut("Control+z");await shortcut("Control+z");
        assert.deepEqual(await ids(),["w1","w2","w3"],"multiple closes undo LIFO without losing tabs");
        await closeTab("w2");await closeTab("w3");
        await closeTab("w1");
        assert.deepEqual(await ids(),["w1"],"last close keeps its ID");
        assert.equal(await closePage.locator(".node").count(),0);
        await closePage.locator("#wscloseundo-action").click();
        assert.deepEqual(await ids(),["w1"],"last Undo restores into the same ID");
        assert.equal(await closePage.evaluate(()=>readWorkspaces().tabs[0].name),"Song idea");
        assert.equal(await closePage.evaluate(()=>graph.nodes.find(n=>n.id==="n1").out.text),"GENERATED IN THIS VISIT");
        // A new edit makes the earlier close toast stale. Canvas Undo remains
        // available and cannot accidentally reopen one of those old tabs.
        await closePage.evaluate(()=>{addNode("text",20,20,{text:"LATEST NEW NODE"});});
        assert.equal(await closePage.locator("#wscloseundo").isVisible(),false,"new action dismisses stale close Undo");
        await shortcut("Control+z");
        assert.deepEqual(await ids(),["w1"],"canvas Undo does not resurrect stale tab closures");
        assert.equal(await closePage.evaluate(()=>graph.nodes.some(n=>n.fields?.text==="LATEST NEW NODE")),false,"canvas Undo still works");
        // Both stores denied: close/Undo are still usable and accurately marked
        // visit-only. Recovery persists the restored newest graph, not a tombstone.
        await closePage.evaluate(()=>{window.__closeStorageFull=true;window.__closeDatabaseDenied=true;});
        await closeTab("w1");await closePage.locator("#wscloseundo-action").click();
        assert.equal((await closePage.evaluate(()=>settleWorkspaceStorage())).mode,"session");
        assert.match(await closePage.locator("#wspersistence").innerText(),/visit only/);
        assert.equal(await closePage.evaluate(()=>graph.nodes.find(n=>n.id==="upload-test").fields.image),uploadedPNG);
        await closePage.evaluate(()=>{window.__closeDatabaseDenied=false;});
        await closePage.locator("#wspersistence-retry").click();
        assert.equal((await closePage.evaluate(()=>settleWorkspaceStorage())).mode,"browser");
        // Save/Load exercises the restored workflow's real file controls.
        if(!await closePage.locator("#save").isVisible())await closePage.locator("#morebtn").click();
        const [backup]=await Promise.all([closePage.waitForEvent("download"),closePage.locator("#save").click()]);
        const saved=JSON.parse(await readFile(await backup.path(),"utf8"));
        assert.equal(saved.nodes.find(n=>n.id==="upload-test").fields.image,uploadedPNG);
        assert.ok(saved.nodes.every(n=>!n.out),"Save retains existing generated-output exclusion");
        await closeTab("w1");await closePage.locator("#loadfile").setInputFiles(await backup.path());
        await closePage.waitForFunction(()=>graph.nodes.some(n=>n.id==="upload-test"));
        assert.equal(await closePage.locator("#wscloseundo").isVisible(),false,"Load invalidates stale close action");
        await closePage.evaluate(()=>settleWorkspaceStorage());
        await reloadWorkspace(closePage);
        assert.equal(await closePage.evaluate(()=>graph.nodes.find(n=>n.id==="upload-test").fields.image),uploadedPNG,"Save/Load then reload keeps restored upload");
        assert.equal(await closePage.locator("#wscloseundo").isVisible(),false,"reload never implies visit-only close history survived");
        await closePage.evaluate(()=>Object.defineProperty(navigator,"platform",{value:"MacIntel",configurable:true}));
        await closeTab("w1");
        assert.equal(await closePage.locator("#wscloseundo-key").textContent(),"⌘ + Z","Mac shows the native hotkey");
        await shortcut("Meta+z");
        assert.equal(await closePage.evaluate(()=>graph.nodes.find(n=>n.id==="upload-test").fields.image),uploadedPNG,"Cmd+Z restores a closed workspace");
        await closeTab("w1");await closePage.keyboard.press("Escape");
        assert.equal(await closePage.locator("#wscloseundo").isVisible(),false,"Escape dismisses the action without undoing the close");
        await closePage.locator("#loadfile").setInputFiles(await backup.path());
        await closePage.waitForFunction(()=>graph.nodes.some(n=>n.id==="upload-test"));
        // Timer is suspended while pointer/focus is on the action and expires
        // after eight available seconds. Escape dismisses without altering data.
        // Start the clock before closing so focus can cancel the same timer.
        // A native timeout can otherwise fire during a slow clock.runFor().
        await closePage.clock.install();
        await closeTab("w1");
        await closePage.evaluate(()=>settleWorkspaceStorage());
        await closePage.locator("#wscloseundo-action").focus();
        await closePage.clock.runFor(9000);
        assert.equal(await closePage.locator("#wscloseundo").isVisible(),true,"focused Undo does not expire");
        assert.equal(await closePage.locator("#wscloseundo-action").evaluate(el=>el===document.activeElement),true,"Undo keeps focus");
        await closePage.evaluate(()=>document.activeElement.blur());await closePage.mouse.move(1,1);
        await closePage.clock.runFor(8100);
        assert.equal(await closePage.locator("#wscloseundo").isVisible(),false,"notice expires without deleting more data");
        assert.deepEqual(await ids(),["w1"]);
        assert.deepEqual(dialogs,[],"workspace deletion never opens a blocking browser dialog");
        assert.deepEqual(errors,[],"close/Undo produces no browser exceptions");
        assert.deepEqual(forbidden,[],"close/Undo makes no paid or unexpected requests");
        console.log(`✓ workspace close ${label}: immediate controls, button/hotkey Undo/Redo, native typing, results/uploads/history, last ID, storage denial/recovery, Save/Load/reload, notice focus/expiry`);
      }catch(error){
        if(process.env.NANOODLE_SMOKE_ARTIFACTS){const dir=resolve(process.env.NANOODLE_SMOKE_ARTIFACTS);await mkdir(dir,{recursive:true});await closePage.screenshot({path:resolve(dir,`close-undo-failure-${label}.png`),fullPage:true}).catch(()=>{});}
        throw error;
      }finally{await closeContext.close();}
    }
    {
      const renameContext = await newContext();
      const renamePage = await renameContext.newPage();
      renamePage.setDefaultTimeout(15000);
      await renamePage.addInitScript(() => {
        if(localStorage.getItem("context-rename-seeded")) return;
        const empty = JSON.stringify({v:1,nodes:[],links:[],nid:1,lid:1});
        localStorage.setItem("noodle_graph", empty);
        localStorage.setItem("noodle_ws_w2", empty);
        localStorage.setItem("noodle_workspaces", JSON.stringify({v:1,seq:2,active:"w1",tabs:[
          {id:"w1",name:"Active",app:null},{id:"w2",name:"Other",app:null}]}));
        localStorage.setItem("context-rename-seeded", "1");
        localStorage.setItem("noodle_hint_dismissed", "1");
        localStorage.setItem("noodle_connect_hint_dismissed", "1");
      });
      const tab = id => renamePage.locator(`#wstabs .wstab[data-id="${id}"]`);
      const input = () => renamePage.locator("#wstabs input.wsrename");
      const active = () => renamePage.evaluate(() => readWorkspaces().active);
      const name = id => renamePage.evaluate(id => readWorkspaces().tabs.find(t=>t.id===id)?.name, id);
      try {
        await renamePage.goto(origin + "/?product=off&na=0", {waitUntil:"networkidle"});
        await renamePage.waitForFunction(() => !wsRestorePending && readWorkspaces()?.tabs.length===2);
        if(mobile) {
          await renamePage.locator("#wsdrop").press("F2");
          const mobileInput = renamePage.locator("#wsdropmenu input.wsrename");
          await mobileInput.fill("Mobile label");
          await mobileInput.press("Enter");
          assert.equal(await name("w1"), "Mobile label");
          await renamePage.keyboard.press("Escape");
          await reloadWorkspace(renamePage);
          assert.equal(await name("w1"), "Mobile label", "mobile rename persists");
          // The strip is hidden on phones. At tablet width, exercise the
          // existing touch-hold rename and its follow-on click suppression.
          await renamePage.setViewportSize({width:880,height:900});
          const box = await tab("w2").locator(".wslabel").boundingBox();
          assert.ok(box);
          const client = await renameContext.newCDPSession(renamePage);
          try {
            await client.send("Input.dispatchTouchEvent", {type:"touchStart",touchPoints:[{x:box.x+8,y:box.y+8}]});
            await input().waitFor();
            await client.send("Input.dispatchTouchEvent", {type:"touchEnd",touchPoints:[]});
          } finally { await client.detach(); }
          assert.equal(await active(), "w1", "touch-hold does not switch an inactive tab");
          assert.equal(await input().count(), 1, "native touch contextmenu never duplicates the editor");
          await input().fill("Touch label");
          await input().press("Enter");
          assert.equal(await name("w2"), "Touch label");
        } else {
          await tab("w2").locator(".wslabel").click({button:"right"});
          assert.equal(await input().inputValue(), "Other");
          assert.equal(await active(), "w1", "right-click does not select an inactive tab");
          await input().fill("Right-click label");
          await input().press("Enter");
          assert.equal(await name("w2"), "Right-click label");
          await tab("w1").locator(".wslabel").click({button:"right"});
          await input().fill("Blur label");
          await renamePage.locator("#wsadd").click();
          assert.equal(await name("w1"), "Blur label", "blur commits the label");
          await renamePage.keyboard.press("Escape");
          await tab("w2").locator(".wslabel").click({button:"right"});
          await input().click({button:"right"});
          assert.equal(await input().count(), 1, "repeated right-click keeps one editor");
          const nativeMenu = await input().evaluate(el => {
            const e = new MouseEvent("contextmenu", {bubbles:true,cancelable:true});
            el.dispatchEvent(e); return !e.defaultPrevented;
          });
          assert.equal(nativeMenu, true, "the rename input keeps its native edit menu");
          await input().fill("Canceled label");
          await input().press("Escape");
          assert.equal(await name("w2"), "Right-click label", "Escape cancels");
          await tab("w2").click();
          assert.equal(await active(), "w2", "ordinary click still switches tabs");
          await tab("w2").press("F2");
          await input().fill("F2 label");
          await input().press("Enter");
          await tab("w2").locator(".wslabel").dblclick();
          await input().fill("Double-click label");
          await input().press("Enter");
          await tab("w1").locator(".wsx").click({button:"right"});
          assert.equal(await input().count(), 0, "right-click on close does not rename");
          assert.equal(await tab("w1").count(), 1, "right-click on close does not delete");
          await reloadWorkspace(renamePage);
          assert.equal(await name("w1"), "Blur label");
          assert.equal(await name("w2"), "Double-click label");
          assert.equal(await active(), "w2", "rename and selection survive reload");
          await tab("w1").locator(".wsx").click();
          assert.equal(await tab("w1").count(), 0, "ordinary close still works");
        }
        assert.deepEqual(errors, [], "rename produces no browser exceptions");
        assert.deepEqual(forbidden, [], "rename makes no paid or unexpected requests");
        console.log(`✓ workspace rename ${label}: right-click/native edit menu, Enter/blur/Escape, repeat, inactive selection, F2/double-click/touch, close and reload`);
      } finally { await renameContext.close(); }
    }
  }
  const glb = await readFile(resolve(root, "examples/product-shot/sample.glb"));
  const cspContext = await browser.newContext({ viewport:{ width:1440, height:900 } });
  const cspPage = await cspContext.newPage();
  const violations = [];
  cspPage.on("console", (msg) => { if (/content security policy/i.test(msg.text())) violations.push(msg.text()); });
  await cspPage.addInitScript(() => {
    localStorage.setItem("noodle_hint_dismissed", "1");
    localStorage.setItem("noodle_connect_hint_dismissed", "1");
    localStorage.setItem("noodle_graph", JSON.stringify({ v:1, nodes:[], links:[], nid:1, lid:1, view:{ panX:40, panY:30, scale:1 } }));
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => { window.__csp.push(e.violatedDirective + " " + e.blockedURI); });
  });
  const loaded = await cspPage.goto(origin + "/?product=off&na=0", { waitUntil:"networkidle" });
  const sent = loaded.headers()["content-security-policy"] || "";
  assert.match(sent, /connect-src/, "the editor is served with the _headers CSP");
  assert.doesNotMatch(sent, /connect-src[^;]*\bdata:/, "that CSP does not allow connect-src data:");
  await cspPage.evaluate((b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const file = new File([bin], "duck.glb", { type:"model/gltf-binary" });
    const dt = new DataTransfer();
    dt.items.add(file);
    const editor = document.querySelector("#editor");
    const r = editor.getBoundingClientRect();
    const ev = new DragEvent("drop", { bubbles:true, cancelable:true, clientX:r.left + r.width / 2, clientY:r.top + 180 });
    Object.defineProperty(ev, "dataTransfer", { value:dt });
    editor.dispatchEvent(ev);
  }, glb.toString("base64"));
  await cspPage.waitForFunction(() => {
    const canvas = document.querySelector(".node .glb-canvas");
    return canvas && canvas.style.visibility !== "hidden" && !document.querySelector(".glb-err");
  });
  const blocked = await cspPage.evaluate(() => (window.__csp || []).filter((s) => /connect-src/.test(s) && /data:/.test(s)));
  assert.deepEqual(blocked, [], "dropping a GLB does not fetch a data: URL under the production CSP");
  assert.deepEqual(violations, [], "no CSP console errors while the dropped GLB draws");
  console.log("✓ csp: dropped GLB draws under the real _headers connect-src");
  await cspContext.close();

  // Corner-grip resize. Decide's question (and Choice's options) used to be ignored, and a
  // wired prompt is display:none so a height written there never moves the card. Mouse and
  // touch both have to grow the card and the visible primary box.
  const resizeSpecs = [
    { type:"text", fields:{ text:"resize me" }, field:"text" },
    { type:"image", fields:{ prompt:"a red lantern" }, field:"prompt" },
    { type:"tvideo", fields:{ prompt:"a slow pan across the market" }, field:"prompt" },
    { type:"decide", fields:{ question:"which is better?" }, field:"question" },
  ];
  async function touchDrag(page, x, y, dx, dy) {
    const client = await page.context().newCDPSession(page);
    const point = (px, py) => ({ x:px, y:py, id:1 });
    await client.send("Input.dispatchTouchEvent", { type:"touchStart", touchPoints:[point(x, y)] });
    for (let i = 1; i <= 8; i++) {
      await client.send("Input.dispatchTouchEvent", { type:"touchMove", touchPoints:[point(x + dx * i / 8, y + dy * i / 8)] });
    }
    await client.send("Input.dispatchTouchEvent", { type:"touchEnd", touchPoints:[] });
    await client.detach();
  }
  async function assertGripResize(page, touch) {
    for (const spec of resizeSpecs) {
      const id = await page.evaluate((spec) => {
        for (const n of [...graph.nodes]) removeNode(n.id);
        const n = addNode(spec.type, 70, 60, spec.fields);
        const ed = editor.getBoundingClientRect();
        const r = n.el.getBoundingClientRect();
        panX += (ed.left + 36) - r.left;
        panY += (ed.top + 28) - r.top;
        scale = 1;
        applyWorld();
        return n.id;
      }, spec);
      const grip = page.locator(`.node[data-id="${id}"] .rgrip`);
      const box = await grip.boundingBox();
      assert.ok(box && box.width >= 12 && box.height >= 12, `${spec.type} resize grip is on screen`);
      const before = await page.evaluate((arg) => {
        const n = graph.nodes.find(x => x.id === arg.id);
        const ta = n.el.querySelector(`textarea[data-f="${arg.field}"]`);
        const hit = document.elementFromPoint(
          n.el.querySelector(".rgrip").getBoundingClientRect().left + 8,
          n.el.querySelector(".rgrip").getBoundingClientRect().top + 8,
        );
        return {
          w: n.el.offsetWidth,
          h: ta ? ta.offsetHeight : 0,
          hidden: ta ? ta.hidden : true,
          hit: hit && (hit.classList?.contains("rgrip") || !!hit.closest?.(".rgrip")),
        };
      }, { id, field:spec.field });
      assert.equal(before.hidden, false, `${spec.type} ${spec.field} box is visible`);
      assert.equal(before.hit, true, `${spec.type} grip receives the pointer`);
      const x = box.x + Math.min(box.width, 16) / 2;
      const y = box.y + Math.min(box.height, 16) / 2;
      if (touch) await touchDrag(page, x, y, 130, 80);
      else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 130, y + 80, { steps:12 });
        await page.mouse.up();
      }
      const after = await page.evaluate((arg) => {
        const n = graph.nodes.find(x => x.id === arg.id);
        const ta = n.el.querySelector(`textarea[data-f="${arg.field}"]`);
        return { w: n.w, ow: n.el.offsetWidth, h: ta ? ta.offsetHeight : 0, sizes: n.sizes && n.sizes[arg.field] };
      }, { id, field:spec.field });
      assert.ok(after.ow >= before.w + 80, `${spec.type} card widened (${before.w} → ${after.ow})`);
      assert.ok(after.h >= before.h + 40, `${spec.type} ${spec.field} grew (${before.h} → ${after.h})`);
      assert.ok(after.sizes >= after.h - 2, `${spec.type} stored the new ${spec.field} height`);
    }
  }
  // Several tabs, narrow enough that the strip scrolls sideways. overflow-x:auto
  // must not grow a vertical scrollbar, and a horizontal bar must not steal
  // height from the tabs (scrollHeight stays within the strip).
  {
    const stripContext = await browser.newContext({ viewport:{ width:880, height:800 }, locale:"en-US" });
    await stripContext.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) {
        if (url.pathname === "/sw.js") return route.fulfill({ contentType:"text/javascript", body:"// No caching in the browser smoke test.\n" });
        return route.continue();
      }
      return route.abort();
    });
    const stripNames = ["Song idea","Night desk","Poster","Loop","Ask","Storyboard","Hero ad","Snow loop","Bilingual poster","Product shot"];
    const stripPage = await stripContext.newPage();
    stripPage.setDefaultTimeout(15000);
    await stripPage.addInitScript((names) => {
      const tabs = names.map((name, i) => ({ id:"w" + (i + 1), name, app:null }));
      localStorage.setItem("noodle_workspaces", JSON.stringify({ v:1, active:"w1", seq:tabs.length, tabs }));
      localStorage.setItem("noodle_graph", JSON.stringify({ v:1, nodes:[], links:[], nid:1, lid:1 }));
      localStorage.setItem("noodle_hint_dismissed", "1");
      localStorage.setItem("noodle_connect_hint_dismissed", "1");
    }, stripNames);
    try {
      await stripPage.goto(origin + "/?product=off&na=0", { waitUntil:"domcontentloaded" });
      await stripPage.locator("#wstabs .wstab").nth(stripNames.length - 1).waitFor();
      const box = await stripPage.locator("#wstabs").evaluate(el => {
        el.scrollLeft = el.scrollWidth;
        const strip = el.getBoundingClientRect();
        const tabs = [...el.querySelectorAll(".wstab")];
        const tabOverflow = tabs.filter(t => {
          const r = t.getBoundingClientRect();
          return r.top < strip.top - 0.5 || r.bottom > strip.bottom + 0.5 || r.height > strip.height + 0.5;
        }).length;
        const cs = getComputedStyle(el);
        return {
          scrollHeight:el.scrollHeight, clientHeight:el.clientHeight,
          scrollWidth:el.scrollWidth, clientWidth:el.clientWidth,
          overflowY:cs.overflowY, count:tabs.length, tabOverflow,
        };
      });
      assert.ok(box.count >= 4, "several workspace tabs are open");
      assert.ok(box.scrollWidth > box.clientWidth, "the strip is wide enough to scroll sideways");
      assert.ok(box.scrollHeight <= box.clientHeight, `tab strip scrollHeight ${box.scrollHeight} exceeds clientHeight ${box.clientHeight}`);
      assert.equal(box.overflowY, "hidden");
      assert.equal(box.tabOverflow, 0, "tab height stays inside the strip");
      console.log("✓ workspace tab strip: no vertical scrollbar with several tabs");
    } catch (error) {
      if (process.env.NANOODLE_SMOKE_ARTIFACTS) {
        const dir = resolve(process.env.NANOODLE_SMOKE_ARTIFACTS);
        await mkdir(dir, { recursive:true });
        await stripPage.screenshot({ path:resolve(dir, "tab-strip.png"), fullPage:true }).catch(() => {});
      }
      throw error;
    } finally {
      await stripContext.close();
    }
  }
  for (const touch of [false, true]) {
    const label = touch ? "touch" : "mouse";
    const resizeContext = await browser.newContext({
      viewport: touch ? { width:390, height:844 } : { width:1440, height:1000 },
      isMobile: touch, hasTouch: touch, locale:"en-US",
    });
    await resizeContext.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) {
        if (url.pathname === "/sw.js") return route.fulfill({ contentType:"text/javascript", body:"// No caching in the browser smoke test.\n" });
        return route.continue();
      }
      return route.abort();
    });
    const resizePage = await resizeContext.newPage();
    resizePage.setDefaultTimeout(15000);
    await resizePage.addInitScript(() => {
      localStorage.setItem("noodle_hint_dismissed", "1");
      localStorage.setItem("noodle_connect_hint_dismissed", "1");
      localStorage.setItem("noodle_graph", JSON.stringify({ v:1, nodes:[], links:[], nid:1, lid:1, view:{ panX:40, panY:80, scale:1 } }));
    });
    try {
      await resizePage.goto(origin + "/?product=off&na=0", { waitUntil:"networkidle" });
      await resizePage.locator("#editor").waitFor();
      await assertGripResize(resizePage, touch);
      console.log(`✓ resize: text, image, video, and Decide grips grow the card and the visible box (${label})`);
    } catch (error) {
      if (process.env.NANOODLE_SMOKE_ARTIFACTS) {
        const dir = resolve(process.env.NANOODLE_SMOKE_ARTIFACTS);
        await mkdir(dir, { recursive:true });
        await resizePage.screenshot({ path:resolve(dir, `resize-${label}.png`), fullPage:true }).catch(() => {});
      }
      throw error;
    } finally {
      await resizeContext.close();
    }
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
