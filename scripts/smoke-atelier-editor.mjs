#!/usr/bin/env node
// The real editor and browser engine. All HTTP requests end here, including
// recorded Helium edits and an authored Build 3D reply.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";

const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const root = resolve(import.meta.dirname, ".."), origin = "https://nanoodle.invalid";
const mime = { ".html":"text/html", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".css":"text/css", ".svg":"image/svg+xml", ".webp":"image/webp", ".png":"image/png", ".jpg":"image/jpeg", ".woff2":"font/woff2", ".wasm":"application/wasm" };
const rules = (await readFile(join(root, "_headers"), "utf8")).split("\n");
const policy = rules.slice(rules.indexOf("/") + 1).find(line=>line.includes("Content-Security-Policy:")).split("Policy: ")[1];
const model = "google/gemini-4-helium";
const recordings = JSON.parse(await readFile(join(root,"examples/atelier/helium.json"),"utf8"));
const recording = recordings.sakura;
const example = JSON.parse(await readFile(join(root,"examples/atelier/sakura.json"),"utf8"));
const node = (id, type, x, fields={})=>({ id, type, x, y:40, fields });
const wire = (source,output,target,input)=>({ id:source+"."+output+"-"+target+"."+input, from:{node:source,port:output}, to:{node:target,port:input} });
const local = [
  node("spell","spellforge",10,{ plan:{frames:8} }),
  node("island","livingworlds",460),
];
const errors = [], asks = [];
const browser = await chromium.launch({
  executablePath:process.env.NANOODLE_CHROMIUM || undefined,
  args:["--mute-audio","--use-angle=swiftshader","--enable-unsafe-swiftshader"],
});
async function open(nodes,links=[],signed=false,answer=()=>recording.reply,device={}){
  const context = await browser.newContext({locale:"en-US", reducedMotion:signed ? "reduce" : "no-preference", viewport:{width:1560,height:1100},...device});
  await context.addInitScript(({site,signed})=>{
    // A sandboxed renderer has no service worker. Remove the getter before
    // any startup code checks availability, as in the motion replay harness.
    delete Navigator.prototype.serviceWorker;
    if(signed && window===top && location.origin===site) localStorage.setItem("ngpt_key","nano-offline-fixture");
  },{site:origin,signed});
  await context.route(/^https?:/,async route=>{
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if(url.origin===origin && req.method()==="GET"){
      const file = resolve(root,"."+path+(path.endsWith("/") ? "index.html" : ""));
      if(!file.startsWith(root+sep)) return route.abort();
      const body = await readFile(file).catch(()=>null);
      if(!body) return route.fulfill({status:404});
      return route.fulfill({body,contentType:mime[extname(file)]||"application/octet-stream",
        headers:path==="/" ? {"Content-Security-Policy":policy} : {}});
    }
    if(url.origin==="https://nano-gpt.com"){
      const headers = {"Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"*"};
      if(req.method()==="OPTIONS") return route.fulfill({headers,status:204});
      if(signed && path==="/api/check-balance") return route.fulfill({headers,json:{usd_balance:10}});
      if(req.method()==="GET" && /models$/.test(path)) return route.fulfill({headers,json:{
        data:path==="/api/v1/models" ? [{id:model,name:"Offline Helium",capabilities:{vision:true},pricing:{prompt:1,completion:4}}] : []
      }});
      if(path==="/api/v1/chat/completions" && req.method()==="POST"){
        const body = req.postDataJSON();
        asks.push(body);
        return route.fulfill({headers,json:{choices:[{message:{content:answer(body)}}],cost:.01}});
      }
    }
    errors.push(req.method()+" "+url.origin+path);
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror",error=>errors.push(error.message));
  page.setDefaultTimeout(120000);
  if(typeof nodes==="string"){
    await page.goto(origin+nodes);
    return page;
  }
  if(!nodes){
    await page.goto(origin+"/examples/atelier/");
    await page.waitForSelector("#stage canvas");
    return page;
  }
  const data = gzipSync(JSON.stringify({v:1,nodes,links})).toString("base64url");
  await page.goto(origin+"/?product=off&na=0#g="+data);
  await page.waitForFunction(id=>typeof byId==="function" && !!byId(id)?.el,nodes[0].id);
  return page;
}
function card(page,id){ return page.locator('.node[data-id="'+id+'"]'); }
async function screenshot(page,name){
  if(!process.env.NANOODLE_EDITOR_SHOTS) return;
  await page.evaluate(()=>fitView());
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  await page.screenshot({path:join(process.env.NANOODLE_EDITOR_SHOTS,"editor-"+name+".png")});
}
async function noOverlap(page,name){
  const issues = await page.evaluate(()=>{
    const cards = graph.nodes.map(n=>({id:n.id,box:n.el.getBoundingClientRect()}));
    const issues = [];
    for(const [i,a] of cards.entries()) for(const b of cards.slice(i+1)){
      if(a.box.left<b.box.right && b.box.left<a.box.right && a.box.top<b.box.bottom && b.box.top<a.box.bottom)
        issues.push(a.id+" overlaps "+b.id+" by "+Math.round(Math.min(a.box.bottom,b.box.bottom)-Math.max(a.box.top,b.box.top))+" px");
    }
    for(const n of graph.nodes){
      const body = n.el.querySelector(".body");
      if(body && body.scrollWidth>body.clientWidth+2) issues.push(n.id+" overflows");
      const brief = /^(artdirector|build3d)$/.test(n.type) && body.querySelector('[data-f="prompt"]');
      if(brief && brief.scrollHeight>brief.clientHeight+1) issues.push(n.id+" clips the brief by "+(brief.scrollHeight-brief.clientHeight)+" px");
      for(const field of body?.querySelectorAll("[data-f]") || []){
        if(field.hidden || !field.offsetWidth) continue;
        const input = field.getBoundingClientRect(), wrap = n.el.getBoundingClientRect();
        if(input.left<wrap.left || input.right>wrap.right) issues.push(n.id+" "+field.dataset.f+" clipped");
      }
    }
    return issues;
  });
  assert.deepEqual(issues,[],name+" "+issues.join(", "));
}
async function menus(){
  const page = await open([node("intro","text",30,{text:"Try the makers"})]);
  const menu = page.locator("#addpop"), box = page.locator("#addsearch");
  const filter = (group) => menu.locator(`#addgroup label:has(input[value="${group}"])`).click();
  const listed = () => page.locator("#addlist button[data-type]").evaluateAll(items=>items.map(item=>item.dataset.type));
  const types = ["spellforge","livingworlds","artdirector"];
  for (const width of [1330,760,541,390,320]){
    await page.setViewportSize({width,height:width>900?890:788});
    await page.locator("#addbtn").click();
    assert(await box.evaluate(el=>document.activeElement===el));
    const groups = menu.locator("#addgroup");
    const allCount = await page.evaluate(()=>Object.keys(NODE_TYPES).length);
    assert.equal(await groups.locator("label:has(:checked) small").textContent(), String(allCount));
    assert(await groups.evaluate(el=>el.scrollHeight<=el.clientHeight+1 && el.scrollWidth<=el.clientWidth+1),
      "All groups should be in view at "+width);
    const info = menu.getByRole("button", {name:"Node descriptions"});
    assert.equal(await info.getAttribute("aria-pressed"),"false");
    assert.equal(await menu.locator("#addlist button .d:visible").count(),0);
    if(width===1330){
      // Toggling descriptions should keep our place even if the selected
      // row has been scrolled off screen.
      const list = menu.locator("#addlist");
      // Opening the menu reveals the keyboard selection in a ResizeObserver.
      // Let that first layout finish before simulating a user's scroll.
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      const firstVisible = await list.evaluate(el=>{
        el.scrollTop = Math.round(el.scrollHeight / 2);
        const top = el.getBoundingClientRect().top;
        return [...el.querySelectorAll("button")].find(row=>row.getBoundingClientRect().top>=top).id;
      });
      await info.click();
      assert(await menu.locator("#"+firstVisible).evaluate(row=>{
        const r = row.getBoundingClientRect(), box = row.parentElement.getBoundingClientRect();
        return r.top>=box.top-1 && r.bottom<=box.bottom+1;
      }));
      await info.click();
    }
    await filter("Game");
    const gameChoices = await listed();
    for(const kind of ["collisionnet","effectsnet","steeringnet","voicenet","trainnet"]) assert(gameChoices.includes(kind));
    assert.ok(await menu.locator(".workshop-link").isVisible());
    assert.equal(await menu.locator(".workshop-link").getAttribute("href"), "/examples/game-networks/");
    await box.fill("Voice Network");
    assert.equal((await listed())[0],"voicenet");
    await box.fill("");
    await filter("Game assets");
    assert.deepEqual(await listed(),["build3d", ...types]);
    assert.equal(await box.getAttribute("placeholder"), "Search nodes…");
    assert.ok(await menu.locator(".workshop-link").isVisible());
    assert.equal(await menu.locator(".workshop-link").getAttribute("href"), "/examples/atelier/");
    await menu.evaluate(el => Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
    const dim = await menu.evaluate(el=>{
      const b = el.getBoundingClientRect(), list = el.querySelector("#addlist");
      return [Math.round(b.left), Math.round(b.right), list.clientWidth, list.scrollWidth, Math.round(b.bottom)];
    });
    if(process.env.NANOODLE_EDITOR_SHOTS) await page.screenshot({path:join(process.env.NANOODLE_EDITOR_SHOTS,"menu-"+width+".png")});
    assert(dim[0] >= 0 && dim[1] <= width && dim[3] <= dim[2]+1 && dim[4] <= page.viewportSize().height, "Add menu outside viewport " + width + ": " + dim);
    await box.fill("Draw 3D");
    assert.deepEqual(await listed(),["build3d"]);
    const chosen = menu.locator("#addlist button.sel");
    const desc = chosen.locator(".d");
    assert.equal(await chosen.getAttribute("aria-describedby"),await desc.getAttribute("id"));
    await info.click();
    assert(await desc.isVisible());
    assert.equal(await box.inputValue(),"Draw 3D");
    assert.deepEqual(await listed(),["build3d"]);
    await info.click();
    assert(await desc.isHidden());
    await box.fill("spell forge");
    assert.deepEqual(await listed(),["spellforge"]);
    assert.ok(await menu.locator(".workshop-link").isHidden());
    await box.fill("");
    await filter("Motion");
    for (const type of ["animate2d","particles","motiondirector"]) assert((await listed()).includes(type));
    await filter("Logic");
    assert.deepEqual((await listed()).sort(),["compare","decide","endpoint"]);
    await box.fill("video trim");
    assert.deepEqual(await listed(),[]);
    assert.equal(await box.getAttribute("aria-expanded"),"false");
    assert.equal(await box.getAttribute("aria-activedescendant"),null);
    assert(await menu.locator("#addstatus").isVisible());
    assert.equal(await groups.locator("label:has(input[value=Video]) small").textContent(),"1");
    await menu.locator("#addreset").click(); // Widen to all groups without losing the query.
    assert.equal(await box.inputValue(),"video trim");
    assert.equal(await box.getAttribute("aria-expanded"),"true");
    assert.deepEqual(await listed(),["trimvideo"]);
    await box.fill("no such node");
    await menu.locator("#addreset").click();
    assert.equal(await box.inputValue(),"");
    const all = await listed();
    assert.equal(all.length,allCount);
    assert.equal(new Set(all).size,all.length);
    for(const search of ["Draw 3D","draw3d"]){
      await box.fill(search);
      assert.deepEqual(await listed(),["build3d"]);
    }
    // A preset changes the effect on the new node, even in compact mode.
    await box.fill("wipe up");
    assert.equal(await chosen.getAttribute("data-effect"),"wipeup");
    assert(await desc.isVisible());
    assert.equal(await desc.textContent(),"Wipe up");
    await box.fill("particle gan");
    for (const type of types) assert((await listed()).includes(type), "missing " + type);
    await box.press("Escape");
    await menu.waitFor({state:"hidden"});
  }
  await page.keyboard.press("/");
  await box.waitFor();
  await box.fill("image to video");
  await page.setViewportSize({width:1200,height:840});
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  assert(await box.evaluate(el=>el===document.activeElement));
  assert.deepEqual(await listed(),["ivideo"]);
  await box.press("Escape");
  assert(await page.locator("#addbtn").evaluate(el=>el===document.activeElement));
  await page.locator("#addbtn").click();
  await filter("Game assets");
  await box.press("ArrowDown");
  assert.equal(await box.evaluate(el=>document.getElementById(el.getAttribute("aria-activedescendant")).dataset.type),"spellforge");
  // A phone keyboard collapses the grid to a strip. Turning the phone
  // moves it into a short vertical rail. Neither selection should disappear.
  for(const width of [390,780]){
    await page.setViewportSize({width,height:370});
    await page.waitForFunction(()=>["#addgroup label:has(:checked)","#addlist button.sel"].every(selector=>{
      const el = document.querySelector(selector), r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }));
  }
  await box.press("Enter");
  await page.waitForFunction(()=>graph.nodes.some(n=>n.type==="spellforge"));
  assert.deepEqual(asks,[]);
  await page.context().close();
}

// Follow the primary action in a real editor, including a returning workspace.
async function workshop(){
  const page = await open();
  const context = page.context();
  const lesson = JSON.parse(await readFile(join(root,"examples/teaching/foxglove.json"),"utf8"));
  async function follow(selector = "#open"){
    const [editor] = await Promise.all([context.waitForEvent("page"),page.locator(selector).click()]);
    editor.on("pageerror",error=>errors.push(error.message));
    await editor.waitForFunction(()=>typeof appWorkspaceReady!=="undefined" && appWorkspaceReady && !wsRestorePending &&
      graph.nodes.some(n=>["build3d","spellforge","livingworlds"].includes(n.type)),null,{timeout:90000});
    if(selector==="#open"){
      assert.deepEqual(await editor.evaluate(()=>graph.nodes.map(n=>[n.id,n.type,!!n.el?.isConnected])),
        lesson.nodes.map(n=>[n.id,n.type,true]),"Open Nanoodle workflow should load all six cards");
      assert.deepEqual(await editor.evaluate(()=>graph.links.map(l=>[l.from,l.to])),lesson.links.map(l=>[l.from,l.to]));
    }
    return editor;
  }
  try {
    const original = await follow();
    await original.close();
    const brief = "A red fox with a sky-blue scarf and a cherry blossom ✿";
    await page.fill("#prompt",brief);
    const fox = await follow();
    assert.equal(await card(fox,"fox").locator('[data-f="prompt"]').inputValue(),brief);
    const stage = card(fox,"fox").locator(".craftstage");
    await stage.locator("canvas").waitFor({timeout:90000});
    assert.deepEqual(await stage.locator("select option").allTextContents(),["Idle","Run","Jump"]);
    assert.equal(await fox.evaluate(()=>!!byId("fox").out?.model),false,"Previewing the sample should leave the output empty");
    await fox.close();
    for(const [name,id] of [["thunder-gate","spell"],["sakura","world"]]){
      await page.locator('[data-design="'+name+'"]').click();
      if(id==="world") await page.locator("#settings select").selectOption("alpine");
      await page.locator("#reroll").click();
      const seed = await page.locator("#seed").inputValue();
      const editor = await follow();
      assert.equal(await card(editor,"fox").locator('[data-f="prompt"]').inputValue(),brief);
      assert.equal(await card(editor,id).locator('[data-f="seed"]').inputValue(),seed);
      assert.match(await card(editor,"design").locator('[data-f="prompt"]').inputValue(),/seed\D+18/);
      if(id==="world"){
        assert.equal(await editor.evaluate(()=>wiredFieldValue(byId("world"),"biome")),"alpine");
        assert(await editor.evaluate(()=>graphFitsViewport(2)),"The new workflow should fit on screen");
        await editor.reload();
        await editor.waitForFunction(()=>typeof appWorkspaceReady!=="undefined" && appWorkspaceReady && !wsRestorePending);
        assert.deepEqual(await editor.evaluate(()=>graph.nodes.map(n=>n.id)),lesson.nodes.map(n=>n.id));
        assert(await editor.evaluate(()=>graphFitsViewport(2)),"Reload should keep the island and biome on screen");
      }
      await editor.close();
    }
    const solo = await follow("#solo");
    assert.deepEqual(await solo.evaluate(()=>graph.nodes.map(n=>n.type)),["livingworlds"]);
    assert.equal(await card(solo,"island").locator('[data-f="seed"]').inputValue(),"32");
    assert.deepEqual(asks,[]);
  } finally { await context.close(); }
}
async function layouts(){
  const page = await open(local,[],true);
  for(const name of ["apricot","apricot-local","sakura","sakura-local","thunder-gate","thunder-gate-local","thunder-loop-local","trio","trio-local","foxglove-local"]){
    const sample = JSON.parse(await readFile(join(root,"examples/atelier/"+name+".json"),"utf8"));
    await page.evaluate(sample=>applyGraphData(sample),sample);
    assert.equal(await page.evaluate(()=>graph.nodes.some(n=>!!n._unsupportedNode)),false,name+" contains an unsupported node");
    if(name.endsWith("-local")) assert.equal(await page.evaluate(()=>graph.nodes.some(n=>isPaidNanoType(n.type))),false,name+" includes a paid step");
    await screenshot(page,name+"-before");
    await noOverlap(page,name);
  }
  const kit = JSON.parse(await readFile(join(root,"examples/teaching/foxglove.json"),"utf8"));
  const inline = await page.evaluate(async()=>JSON.parse((await namedExample("#example=foxglove")).json));
  assert.deepEqual(inline,kit,"The Foxglove menu card should open the teaching workflow");
  await page.evaluate(sample=>applyGraphData(sample),inline);
  await page.waitForFunction(()=>!!catItem("chat",byId("fox").fields.model));
  await screenshot(page,"lesson");
  await noOverlap(page,"foxglove");
  const spellSample = card(page,"spell").locator("[data-design-preview] img");
  assert.equal(await spellSample.count(),0,"A restored plan must remove the hidden lazy sample");
  assert.equal(await page.locator("#world [data-design-preview] img").count(),1);
  const lesson = await page.evaluate(()=>{
    const cost = workflowCost(), world = graph.nodes.find(n=>n.type==="livingworlds");
    return {
      receivers:graph.links.filter(l=>l.from.node==="spell" && l.from.port==="image").map(l=>[byId(l.to.node)?.type,l.to.port]).sort(),
      biome:wiredFieldValue(world,"biome"),
      paid:graph.nodes.filter(n=>isPaidNanoType(n.type)).map(n=>n.id).sort(),
      priced:cost.priced,unpriced:cost.unpriced,estimated:cost.usd>0,
    };
  });
  assert.deepEqual(lesson,{
    receivers:[["build3d","image"],["livingworlds","image"]],
    biome:"sakura",paid:["design","fox"],priced:2,unpriced:0,estimated:true,
  });
  assert.deepEqual(asks,[]);
  await card(page,"biome").locator("[data-choicesel]").selectOption("alpine");
  const islandSample = card(page,"world").locator("[data-design-preview] img");
  assert.match(await islandSample.getAttribute("src"),/livingworlds-alpine\.webp$/);
  assert.deepEqual(asks,[],"Changing the biome must not start either paid step");
  await page.evaluate(()=>removeLink(graph.links.find(l=>l.to.node==="spell" && l.to.port==="plan").id));
  await spellSample.scrollIntoViewIfNeeded();
  await spellSample.evaluate(img=>img.decode());
  await page.evaluate(()=>connect("design","plan","spell","plan"));
  assert.equal(await spellSample.count(),0,"Reconnecting the plan must remove the sample again");
  await page.setViewportSize({width:412,height:915});
  for(const n of local){
    await page.evaluate(n=>applyGraphData({v:1,nodes:[n],links:[]}),n);
    await screenshot(page,n.id+"-narrow");
    await noOverlap(page,n.id);
  }
  await page.context().close();
}
async function lesson(){
  const graph = JSON.parse(await readFile(join(root,"examples/teaching/foxglove.json"),"utf8"));
  // Give the reply a visibly different scarf so we can catch a stale sample on export.
  const source = await readFile(join(root,"examples/atelier/apricot.js"),"utf8");
  const fox = ["```js",source.replace("#009794","#50eacf"),"```"].join("\n");
  const portal = recordings["thunder-gate"], before = asks.length;
  const page = await open(graph.nodes,graph.links,true,body=>
    JSON.stringify(body.messages).includes("window.sculpture") ? fox : portal.reply);
  try{
    await page.waitForFunction(()=>!!catItem("chat",byId("design").fields.model));
    await card(page,"fox").locator(".craftstage canvas").waitFor({timeout:90000});
    assert.equal(asks.length,before);
    const result = await page.evaluate(async()=>{
      await runGroup(["fox","world"]);
      return ["design","spell","fox","world"].map(id=>{
        const n = byId(id);
        return {id,status:n.el.dataset.status,error:n.el.querySelector(".err")?.textContent,
          plan:n.out?.plan && JSON.parse(n.out.plan),model:n.out?.model?.slice(0,32)};
      });
    });
    for(const n of result) assert.equal(n.status,"done",n.id+" "+(n.error||""));
    assert.deepEqual(result[0].plan,portal.plan);
    assert.deepEqual(result[1].plan,portal.plan);
    for(const n of result.slice(2)) assert.match(n.model,/^data:model\/gltf-binary/);
    const view = card(page,"fox").locator(".result");
    await view.locator(".craftstage canvas").waitFor({timeout:90000});
    assert.equal(await view.locator(".fhint").count(),0,"The new result replaces the sample label");
    const [download] = await Promise.all([page.waitForEvent("download"),view.locator("[data-dl]").click()]);
    const saved = await readFile(await download.path());
    const generated = await page.evaluate(()=>byId("fox").out.model);
    assert(saved.equals(Buffer.from(generated.split(",")[1],"base64")),"Save should use the generated fox");
    assert(!saved.equals(await readFile(join(root,"examples/atelier/samples/apricot.glb"))));
    assert.equal(result[3].plan.biome,"sakura");
    assert.match(result[3].plan.color,/^#[0-9a-f]{6}$/i);
    const calls = asks.slice(before);
    assert.deepEqual(calls.map(c=>c.model),[model,model]);
    assert.doesNotMatch(JSON.stringify(calls[0]),/data:image|data:model/);
    const images = calls[1].messages.flatMap(m=>Array.isArray(m.content) ? m.content.filter(p=>p.type==="image_url") : []);
    assert.equal(images.length,1);
    assert.match(images[0].image_url.url,/^data:image\//);
    await screenshot(page,"lesson-results");
    await noOverlap(page,"lesson results");
  }finally{ await page.context().close(); }
}
async function controls(page){
  const ports = await page.evaluate(()=>graph.nodes.map(n=>({
    type:n.type,
    controls:[...n.el.querySelectorAll("[data-f]")].map(e=>e.dataset.f),
    wires:[...n.el.querySelectorAll(".fieldport")].map(e=>e.dataset.port),
    outputs:outputsOf(n).map(p=>p.name),
    preview:n.el.querySelectorAll("[data-design-preview]").length,
  })));
  assert.deepEqual(ports.map(x=>x.type),local.map(x=>x.type));
  assert.deepEqual(ports.map(x=>x.outputs),[
    ["image","sheet","layout","plan","report"],["model","image","sheet","map","plan","report"]
  ]);
  for(const {type,controls,wires,preview} of ports){
    assert.equal(preview,1);
    assert.deepEqual(controls,wires,type+" should expose every field as a text wire");
  }
  await screenshot(page,"defaults");
  const spell = card(page,"spell");
  await spell.locator('[data-f="spell"]').selectOption("nova");
  const sample = spell.locator("[data-design-preview] img");
  assert.match(await sample.getAttribute("src"),/spellforge-nova\.webp$/);
  await sample.evaluate(img=>img.decode());
  const slider = spell.locator('[data-design-scale="intensity"]');
  await slider.press("ArrowRight");
  const intensity = spell.locator('[data-f="intensity"]');
  assert.equal(await intensity.inputValue(),"66");
  await intensity.fill("100");
  assert.equal(await slider.inputValue(),"100");
  await intensity.fill("");
  assert.equal(await slider.inputValue(),"65");
  await spell.locator("[data-design-color]").fill("#bb7744");
  assert.equal(await spell.locator('[data-f="color"]').inputValue(),"#bb7744");
  assert.equal(await spell.locator('[data-f="plan"]').inputValue(),'{"frames":8}');
  assert.equal(await spell.locator('[data-design-field="frames"] [data-override]').textContent(),"Design plan · 8");
  assert.equal(await page.evaluate(()=>serializeGraph().nodes.find(n=>n.id==="spell").fields.spell),"nova");
  await screenshot(page,"controls");
  const checked = await page.evaluate(()=>{
    const spell = byId("spell"), world = byId("island");
    const add = (node,dir,port,key)=>{
      const socket = node.el.querySelector('.port[data-dir="'+dir+'"][data-port="'+port+'"]');
      quickSpawn(key,1500,40,dir,socket.dataset.ptype,socket);
      return graph.nodes.at(-1);
    };
    const film = add(spell,"out","layout","animate2d");
    const paired = graph.links.filter(l=>l.to.node===film.id).map(l=>[l.from.port,l.to.port]);
    const director = add(world,"in","plan","artdirector");
    const directorPorts = [...director.el.querySelectorAll(".fieldport")].map(e=>e.dataset.port);
    const hidden = (n,key)=>n.el.querySelector('[data-design-field="'+key+'"]').hidden;
    const complete = hidden(world,"biome") && !hidden(world,"plan");
    const palette = addNode("upload",10,1000);
    connect(palette.id,"image",spell.id,"image");
    const sampled = hidden(spell,"color");
    const intensity = addNode("text",0,2500,{text:"75"});
    connect(intensity.id,"text",spell.id,"intensity");
    const sliderHidden = !spell.el.querySelector('[data-design-scale="intensity"]').offsetWidth;
    palette.fields.optional = true;
    refreshPortFills();
    const optional = hidden(spell,"color");
    const fresh = addNode("artdirector",1900,2600).el.querySelector('[data-f="target"]');
    const initial = fresh.value, options = [...fresh.options].map(o=>o.value);
    const imported = addNode("artdirector",1900,1800,{target:" SpellForge "});
    const normalized = imported.el.querySelector('[data-f="target"]').value;
    return {normalized,paired,target:director.fields.target,model:director.fields.model,directorPorts,complete,initial,options,sampled,optional,sliderHidden};
  });
  assert.deepEqual(checked,{
    normalized:"spellforge",paired:[["sheet","image"],["layout","layout"]],target:"livingworlds",model,
    directorPorts:["model","prompt","plan"],complete:true,
    initial:"spellforge",options:["spellforge","livingworlds"],sampled:true,optional:false,sliderHidden:true,
  });
}

async function render(page,ids){
  await page.evaluate(async ids=>{
    const c = document.createElement("canvas"), ctx = c.getContext("2d");
    ctx.fillStyle = "#2c73df"; ctx.fillRect(0,0,c.width,c.height);
    const pic = addNode("upload",10,1250,{image:c.toDataURL()});
    const name = addNode("choice",470,1250,{options:"portal\nnova",selected:"nova"});
    const river = addNode("text",910,1250,{text:"82"});
    connect(pic.id,"image","spell","image");
    connect(name.id,"text","spell","spell");
    connect(river.id,"text","island","river");
    await runGroup(ids);
  },ids);
  for(const id of ids){
    const results = await page.evaluate(id=>{
      const n = byId(id);
      return {
        id,status:n.el.dataset.status,error:n.el.querySelector(".err")?.textContent,
        plan:n.out?.plan && JSON.parse(n.out.plan), image:n.out?.image?.slice(0,24),sheet:n.out?.sheet?.slice(0,24),
        model:n.out?.model?.slice(0,34), layout:n.out?.layout && JSON.parse(n.out.layout),
        map:n.out?.map && JSON.parse(n.out.map),
        buttons:[...n.el.querySelectorAll(".result .acts button")].map(el=>el.textContent),
      };
    },id);
    assert.equal(results.status,"done",id+" "+(results.error||JSON.stringify(errors)));
    assert.match(results.image,/^data:image\/png/);
    assert.match(results.sheet,/^data:image\/png/);
    assert.ok(results.buttons.some(label=>label.includes("Save plan")));
    if(id!=="spell") assert.match(results.model,/^data:model\/gltf-binary/);
    if(id==="spell"){
      assert.equal(results.plan.color,"#2c73df");
      assert.equal(results.plan.spell,"nova");
      assert.equal(results.plan.frames,8);
      assert.equal(Object.values(results.layout.clips)[0].frames,8);
    }else{
      assert.equal(results.plan.river,82);
      assert.ok(results.map);
      assert.ok(results.buttons.some(label=>label.includes("Save map")));
    }
    const stage = card(page,id).locator(".craftstage");
    await stage.locator("canvas").waitFor();
    const toggle = stage.locator("button").first();
    await toggle.evaluate(b=>b.click());
    assert.equal(await toggle.textContent(),"▶");
  }
  assert.deepEqual(asks,[]);
  await screenshot(page,"renders");
  if(!ids.includes("spell")) return;
  const first = await page.evaluate(()=>byId("spell").out.sheet);
  await card(page,"spell").locator("[data-design-seed]").evaluate(b=>b.click());
  await page.waitForFunction(()=>{
    const n = byId("spell");
    return !runningNodes.has(n.id) && n.out?.plan && JSON.parse(n.out.plan).seed===2;
  },null,{timeout:60000});
  const next = await page.evaluate(first=>{
    const changed = first!==byId("spell").out.sheet;
    const saved = serializeGraph();
    applyGraphData(saved,{carryResults:true});
    return {seed:JSON.parse(byId("spell").out.plan).seed,changed,
      inputs:byId("spell").fields,preview:!!byId("spell").el.querySelector(".result [data-dl]")};
  },first);
  assert.equal(next.seed,2);
  assert.equal(next.changed,true);
  assert.equal(next.preview,true);
  assert.equal(next.inputs.seed,"2");
  assert.deepEqual(asks,[]);
}

async function networks(){
  const kinds = ["collision","effects","steering"];
  const all = ["collision","effects","voice","steering"];
  const page = await open(all.map((k,i)=>node(k,k+"net",10+380*i)));
  await page.waitForFunction(()=>[...document.querySelectorAll("[data-network-preview]")].filter(b=>b.recipe).length===3);
  await noOverlap(page,"network previews");
  await screenshot(page,"networks");
  await page.locator("#addbtn").click();
  await page.locator('#addgroup label:has(input[value="Game"])').click();
  const menu = await page.locator("#addlist button[data-type]").evaluateAll(rows=>rows.map(r=>r.dataset.type));
  assert.equal(await page.locator("#addpop .workshop-link").getAttribute("href"), "/examples/game-networks/");
  for(const k of [...all,"train"]) assert.ok(menu.includes(k+"net"), "Game menu needs "+k);
  await page.locator("#addsearch").press("Escape");
  for(const k of kinds){
    const preview = card(page,k).getByRole("button",{name:"Play preview"});
    // The replay lasts a moment. On a busy computer it can be over before a question about it arrives.
    const replay = await preview.evaluateHandle(b=>{
      const seen = { playing:false };
      new MutationObserver(()=>{ if(b.hasAttribute("data-playing")) seen.playing = true; }).observe(b,{attributeFilter:["data-playing"]});
      return seen;
    });
    await preview.press("Enter");
    await page.waitForFunction(seen=>seen.playing,replay,{timeout:5000}).catch(()=>assert.fail(k+" replays from the keyboard"));
  }
  await card(page,"effects").getByLabel("Style",{exact:true}).selectOption("bloom");
  if(process.env.NANOODLE_EDITOR_SHOTS){
    await page.locator("[data-network-preview][data-playing]").first().waitFor({state:"hidden"});
    await screenshot(page,"networks-bloom");
  }
  await card(page,"steering").getByRole("button",{name:"Try another seed"}).click();
  const recipes = await page.evaluate(async kinds=>{
    const power = addNode("text",10,880,{text:" 42 "});
    connect(power.id,"text","collision","strength");
    await runGroup(kinds);
    return kinds.map(id=>{
      const n = byId(id), text=n.out.network;
      if(!text) throw Error(id+" missing output: "+n.el.innerText);
      if(n.el.querySelector(".rtext")?.textContent!==text || n.el.querySelector("[data-network-preview]").recipe!==text)
        throw Error(id+" disagrees with its preview or saved recipe");
      return JSON.parse(text);
    });
  },kinds);
  assert.deepEqual(recipes,[
    {version:1,kind:"collision",style:"rubber",strength:42,seed:1},
    {version:1,kind:"effects",style:"bloom",strength:70,seed:1},
    {version:1,kind:"steering",style:"seek",strength:70,seed:2},
  ]);
  // Four preset roles and four trained slots are independent. Even the same
  // trained result can occupy multiple slots without duplicating its menu item.
  const order = ["steering","collision","trained","voice","trained2","trained3","trained4","effects"];
  const maker = role=>role.startsWith("trained") ? "trainnet" : role+"net";
  const wiring = await page.evaluate(kinds=>{
    const game = addNode("game",1600,20), rows=[];
    const trained = addNode("trainnet",1150,900);
    const slots = ()=>[...game.el.querySelectorAll('.col.in .port[data-ptype="network"]')];
    const labels = ()=>slots().map(p=>p.nextElementSibling.textContent);
    const initial = labels();
    for(const kind of kinds){
      const port = slots().find(p=>!p.classList.contains("filled"));
      openQuickAdd(400,300,port);
      const choices = [...document.querySelectorAll("#quickadd button[data-type]")].map(b=>b.dataset.type);
      closeQuickAdd();
      const wrong = connect(kind==="effects" ? "collision":"effects","network",game.id,kind);
      const source = kind.startsWith("trained") ? trained.id : kind;
      const right = connect(source,"network",game.id,port.dataset.port);
      rows.push({choices:choices.sort(),wrong,right,labels:labels()});
    }
    const saved = serializeGraph();
    const links = saved.links.filter(l=>l.to.node===game.id);
    const full = slots().every(p=>p.classList.contains("filled"));
    removeLink(links[1].id);
    const compacted = slots().map(p=>[p.dataset.port,p.nextElementSibling.textContent]);
    const text = connect(graph.nodes.find(n=>n.type==="text").id,"text",game.id,"network");
    const duplicate = connect(kinds[0],"network",game.id,"network");
    const extra = addNode("trainnet",700,900);
    const fifth = connect(extra.id,"network",game.id,"network");   // collision is free, but all trained slots are taken
    const remaining = graph.links.filter(l=>l.to.node===game.id);
    removeLink(links.find(l=>l.to.port==="trained2").id);
    const replaced = connect(extra.id,"network",game.id,"network") && graph.links.find(l=>l.from.node===extra.id)?.to.port;
    applyGraphData(saved);
    const restored = [...byId(game.id).el.querySelectorAll('.col.in .port.network.filled')].map(p=>p.dataset.port);
    return {initial,rows,links,full,compacted,text,duplicate,remaining,restored,trained:trained.id,fifth,replaced};
  },order);
  assert.deepEqual(wiring.initial,["Network"]);
  assert.deepEqual(wiring.rows,order.map((_,i)=>({
    choices:[...new Set(order.slice(i).map(maker))].sort(),wrong:false,right:true,
    labels:Array.from({length:Math.min(i+2,8)},(_,j)=>"Network "+(j+1))
  })));
  assert(wiring.full);
  assert.deepEqual(wiring.links.map(l=>[l.from.node,l.from.port,l.to.port]),
    order.map(k=>[k.startsWith("trained") ? wiring.trained : k,"network",k]));
  assert.deepEqual(wiring.compacted, [...order.filter(k=>k!=="collision"),"network"].map((k,i)=>[k,"Network "+(i+1)]));
  assert.equal(wiring.fifth,false);
  assert.equal(wiring.replaced,"trained2");
  assert.equal(wiring.text,false);
  assert.equal(wiring.duplicate,false);
  assert.deepEqual(wiring.remaining,[wiring.links[0],...wiring.links.slice(2)]);
  assert.deepEqual(wiring.restored,order);
  assert.deepEqual(asks,[]);
  await page.context().close();
  const game = node("game","game",450,{model,prompt:"Bounce a ball."});
  // Reopen a single Game with default placement. Adding a Network must
  // leave both sockets on screen for the drag shown in the Updates video.
  const link = gzipSync(JSON.stringify({v:1,nodes:[game],links:[]})).toString("base64url");
  for(const device of [{},{hasTouch:true,isMobile:true,viewport:{width:375,height:667}}]){
    const adding = await open("/#g="+link,[],false,undefined,device);
    await adding.waitForFunction(()=>typeof byId==="function" && byId("game")?.el && !wsRestorePending);
    const slot = adding.locator('.network-inputs .port[data-port="network"]');
    if(device.hasTouch) await adding.locator('.network-inputs .port[data-port="network"] + span').tap();
    else await slot.click();
    const choices = adding.locator("#quickadd button[data-type]");
    await choices.first().waitFor({timeout:5000});
    assert.deepEqual((await choices.evaluateAll(rows=>rows.map(r=>r.dataset.type))).sort(), [...all,"train"].map(k=>k+"net").sort());
    if(device.hasTouch){
      // The opening tap must not choose the first item under the finger.
      // The very next tap should pick precisely the requested network.
      assert.deepEqual(await adding.evaluate(()=>graph.nodes.map(n=>n.type)),["game"]);
      await adding.locator('#quickadd button[data-type="trainnet"]').tap();
      assert.deepEqual(await adding.evaluate(()=>graph.links.map(l=>[byId(l.from.node).type,l.from.port,l.to.node,l.to.port])),
        [["trainnet","network","game","trained"]]);
      await adding.evaluate(()=>undo());
    } else await adding.keyboard.press("Escape");
    for(const [i,kind] of all.entries()){
      await adding.locator("#addbtn").click();
      await adding.locator('#addgroup label:has(input[value="Game"])').click();
      await adding.locator('#addlist button[data-type="'+kind+'net"]').click();
      const id = await adding.evaluate(k=>graph.nodes.find(n=>n.type===k+"net").id,kind);
      const output = card(adding,id).locator('.port[data-dir="out"][data-port="network"]');
      const input = card(adding,"game").locator('.port[data-dir="in"][data-ptype="network"]:not(.filled)');
      assert.equal(await input.count(),1);
      assert.equal(await adding.evaluate(()=>graph.links.length),i);
      if(!device.hasTouch) assert(await adding.evaluate(()=>graphFitsViewport(1)),kind+" and Game visible without Fit");
      // A port can be visible yet covered by a neighbouring touch target.
      for(const port of [input,output]){
        await port.hover({trial:true,timeout:10000});
        assert(await port.evaluate(el=>{
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }),kind+" socket reachable");
      }
      if(i===1) await input.dragTo(output,{timeout:10000});
      else await output.dragTo(input,{timeout:10000});
      assert.deepEqual(await adding.evaluate(()=>graph.links.map(l=>[byId(l.from.node).type,l.from.port,l.to.node,l.to.port])),
        all.slice(0,i+1).map(k=>[k+"net","network","game",k]));
    }
    const palette = await adding.evaluate(()=>{
      const colors = sel=>[...document.querySelectorAll(sel)].map(p=>getComputedStyle(p).backgroundColor);
      return {ports:colors(".port.network.filled"), other:colors(".port:not(.network)"),
        wires:[...document.querySelectorAll("#wires path.wire")].map(p=>getComputedStyle(p).stroke)};
    });
    assert.equal(palette.ports.length,8);
    assert.equal(palette.wires.length,4);
    assert.equal(new Set([...palette.ports,...palette.wires]).size,1);
    assert(!palette.other.includes(palette.ports[0]),"Network has its own color");
    await noOverlap(adding,"Networks added to Game");
    if(!device.hasTouch){
      // An empty row and a filled one are both inside the drag magnet.
      // A duplicate must never replace the existing recipe by accident.
      const {second,text} = await adding.evaluate(()=>{
        const steer = graph.nodes.find(n=>n.type==="steeringnet");
        removeNode(steer.id);
        const other = addNode("collisionnet",steer.x,steer.y);
        const text = addNode("text",Math.min(...graph.nodes.map(n=>n.x))-1000,steer.y);
        fitView();
        return {second:other.id,text:text.id};
      });
      const output = card(adding,second).locator(".port.network");
      const open = card(adding,"game").locator(".port.network:not(.filled)");
      const links = ()=>adding.evaluate(()=>serializeGraph().links);
      const before = await links();
      await card(adding,text).locator('.port[data-dir="out"]').dragTo(open);
      assert.deepEqual(await links(),before,"A text drop on Network must not snap to Model at low zoom");
      await output.dragTo(open);
      assert.deepEqual(await links(),before);
      await output.dragTo(card(adding,"game").locator('.port[data-port="collision"]'));
      assert.deepEqual((await links()).map(l=>[l.from.node,l.to.port]),[[second,"collision"],[before[1].from.node,"effects"],[before[2].from.node,"voice"]]);
      await adding.evaluate(()=>undo());
      assert.deepEqual(await links(),before);
      await open.press("/");
      assert.deepEqual((await choices.evaluateAll(rows=>rows.map(r=>r.dataset.type))).sort(),["steeringnet","trainnet"]);
      await adding.locator("#quickadd input").fill("Steering");
      await adding.locator("#quickadd input").press("Enter");
      assert.deepEqual((await links()).map(l=>l.to.port),all);
      await open.press("/");
      assert.deepEqual(await choices.evaluateAll(rows=>rows.map(r=>r.dataset.type)),["trainnet"]);
      await adding.locator("#quickadd input").press("Enter");
      assert.deepEqual((await links()).map(l=>l.to.port),[...all,"trained"]);
    }
    await adding.context().close();
  }

  const collision = node("collision","collisionnet",10,{strength:101});
  const invalid = await open([collision,game],[wire("collision","network","game","collision")],true);
  await invalid.waitForFunction(()=>!!catItem("chat",byId("game").fields.model));
  const error = await invalid.evaluate(async()=>{
    await runGroup(["game"]);
    return byId("game").el.querySelector(".err")?.textContent || byId("collision").el.querySelector(".err")?.textContent;
  });
  assert.match(error,/strength must be a whole number/);
  assert.deepEqual(asks,[],"invalid network blocked before a Game request");
  await invalid.context().close();
  const doc = node("doc","dupload",20,{document:"data:text/plain;name=power.txt;base64,MTAx"});
  const fromFile = await open([doc,node("effects","effectsnet",420),game],
    [wire("doc","text","effects","strength"),wire("effects","network","game","effects")],true);
  await fromFile.waitForFunction(()=>!!catItem("chat",byId("game").fields.model));
  const fileError = await fromFile.evaluate(async()=>{
    await runGroup(["game"]);
    return byId("game").el.querySelector(".err")?.textContent || byId("effects").el.querySelector(".err")?.textContent;
  });
  assert.match(fileError,/strength must be a whole number/);
  assert.deepEqual(asks,[],"held text rejected before spending");
  await fromFile.context().close();

  // Load exactly the five-card graph saved by the playable demo.
  const reef = JSON.parse(await readFile(join(root,"examples/game-networks/noodle-graph.json"),"utf8"));
  const demo = await open("/examples/game-networks/");
  await demo.locator('label[for="steering-orbit"]').click();
  const [example] = await Promise.all([demo.context().waitForEvent("page"),demo.locator("#edit").click()]);
  example.on("pageerror",error=>errors.push(error.message));
  await demo.close(); // The animated game has handed off to the editor.
  await example.waitForFunction(()=>[...document.querySelectorAll("[data-network-preview]")].filter(b=>b.recipe).length===3);
  assert.equal(await example.evaluate(()=>byId("jelly").fields.style),"orbit");
  assert.equal(await example.evaluate(()=>byId("voice").fields.speaker),"bright");
  await noOverlap(example,"Glimmer Reef");
  const restored = await example.evaluate(()=>serializeGraph().links.map(l=>[l.from,l.to]));
  assert.deepEqual(restored,reef.links.map(l=>[l.from,l.to]));
  await example.waitForFunction(()=>appWorkspaceReady && !wsRestorePending && graphFitsViewport(2));
  // Confirm that the editor consumed the share link and saved Orbit before testing restore.
  await example.waitForFunction(()=>!location.hash && !saveT && (!wsValues || wsRevision===wsSavedRevision)
    && JSON.parse(workspaceStorage.getItem("noodle_graph") || "null")?.nodes?.find(n=>n.id==="jelly")?.fields?.style==="orbit");
  await example.waitForLoadState("networkidle");
  await example.reload();
  await example.waitForFunction(()=>appWorkspaceReady && !wsRestorePending && byId("jelly")?.fields.style==="orbit");
  assert(await example.evaluate(()=>graphFitsViewport(2)),"The connected game should still fit on reload");
  assert.deepEqual(await example.evaluate(()=>serializeGraph().links.map(l=>[l.from,l.to])),restored);
  await screenshot(example,"glimmer-reef");
  assert.deepEqual(asks,[]);
  await example.context().close();
}

async function imports(){
  const unknown = node("old","retired-asset",10,{seed:12,notes:"authored locally"});
  const director = node("desk","artdirector",480,{prompt:"New spell",model});
  const link = wire("old","plan","desk","plan");
  const page = await open([unknown,director],[link],true);
  await page.waitForFunction(()=>!!catItem("chat",byId("desk").fields.model));
  const saved = await page.evaluate(async()=>{
    await runGroup(["desk"]);
    await runAll();
    const { nodes,links } = serializeGraph();
    return { card:nodes.find(n=>n.id==="old"), links, warning:byId("old").el.textContent };
  });
  assert.equal(saved.card.type,unknown.type);
  assert.deepEqual(saved.card.fields,unknown.fields);
  assert.deepEqual(saved.links,[link]);
  assert.match(saved.warning,/Unsupported node type/);
  const stale = await page.evaluate(async desk=>{
    applyGraphData({v:1,nodes:[desk],links:[]});
    await runGroup(["desk"]);
    const n = byId("desk"), target = n.el.querySelector('[data-f="target"]');
    return {invalid:target.selectedOptions[0]?.disabled,saved:serializeGraph().nodes[0].fields.target,
      error:n.el.querySelector(".err")?.textContent};
  },{...director,fields:{...director.fields,target:unknown.type}});
  assert.equal(stale.invalid,true);
  assert.equal(stale.saved,unknown.type);
  assert.match(stale.error,/Choose Spell Forge or Living Worlds/);
  assert.deepEqual(asks,[],"An unsupported asset must never silently become a paid step");
  await page.context().close();
}

async function direct(){
  const director = node("desk","artdirector",10,recording.fields);
  const asset = node("asset","livingworlds",480);
  const plan = wire("desk","plan","asset","plan");
  const page = await open([director,asset],[plan],true);
  await page.waitForFunction(()=>!!catItem("chat",byId("desk").fields.model));
  await page.evaluate(async()=>{ await loadNjsEngine(); });
  const quote = await page.evaluate(()=>{
    const n = byId("desk");
    return [nodeUnitUsd(n),nodeUnitUsd({...n,type:"motiondirector"})];
  });
  assert.ok(quote[0]>0);
  assert.equal(quote[0],quote[1]);
  const reject = async(nodes,links,target,error)=>{
    const outcome = await page.evaluate(async({nodes,links,target})=>{
      applyGraphData({v:1,nodes,links});
      await runGroup([target]);
      return graph.nodes.map(n=>n.el.querySelector(".err")?.textContent).filter(Boolean).join(" ");
    },{nodes,links,target});
    assert.match(outcome,error);
    assert.deepEqual(asks,[],"bad inputs must not reach Helium");
  };
  await reject([director,node("asset","spellforge",480)],[plan],"asset",/matching asset/);
  await reject([director,node("asset","animate2d",480)],[plan],"asset",/matching asset/);
  await reject([director,node("motion","motiondirector",480,{prompt:"Fly",model})],[wire("motion","text","desk","plan")],"desk",/matching asset/);
  await reject([director,asset],[wire("desk","plan","asset","seed")],"asset",/plan input/);
  await reject([director,asset],[wire("asset","model","desk","plan")],"desk",/Connect text/);
  await reject([director,asset],[wire("desk","plan","asset","image")],"asset",/picture to Palette image/);
  await reject([{...director,fields:{...director.fields,plan:'{"forest":101}'}},asset],[plan],"asset",/forest.*0.*100/);
  await reject([{...director,fields:{...director.fields,prompt:""}},asset],[plan],"asset",/design change/);
  const conditional = await page.evaluate(()=>{
    const cards = {
      gate:{id:"gate",type:"compare",fields:{op:"equals",value:"yes"}},
      choice:{id:"choice",type:"text",fields:{text:"no"}},
      plan:{id:"plan",type:"artdirector",fields:{target:"spellforge"}},
      other:{id:"other",type:"livingworlds",fields:{}}
    };
    const find = id=>cards[id];
    const link = (from,port,node,input)=>({from:{node:from,port},to:{node,port:input}});
    const links = [link("choice","text","gate","text"),link("gate","yes","plan","runIf"),link("plan","plan","other","plan")];
    return [invalidWireMessage(links,find),designLinkProblem([links[2]],find)];
  });
  assert.equal(conditional[0],null);
  assert.match(conditional[1],/matching asset/);
  const run = await page.evaluate(async({nodes,links})=>{
    applyGraphData({v:1,nodes,links});
    await runGroup(["island"]);
    return graph.nodes.map(n=>({id:n.id,status:n.el.dataset.status,plan:n.out?.plan && JSON.parse(n.out.plan),error:n.el.querySelector(".err")?.textContent}));
  },example);
  for(const out of run){
    assert.equal(out.status,"done",JSON.stringify(run));
    assert.deepEqual(out.plan,recording.plan);
  }
  await screenshot(page,"sakura");
  await noOverlap(page,"sakura after run");
  assert.equal(asks.length,1);
  assert.equal(asks[0].model,model);
  assert.equal(asks[0].reasoning_effort,"low");
  assert.equal(asks[0].temperature,0);
  assert.ok(!asks[0].stream && !asks[0].max_tokens);
  assert.doesNotMatch(JSON.stringify(asks[0]),/data:image|data:model/);
  const edit = card(page,"design").getByRole("button",{name:"Edit locally"});
  await edit.evaluate(b=>b.click());
  await page.waitForFunction(size=>graph.nodes.length===size+1,example.nodes.length);
  const copy = await page.evaluate(()=>{
    const n = graph.nodes.at(-1);
    return {type:n.type,fields:n.fields,independent:!graph.links.some(l=>l.to.node===n.id)};
  });
  assert.equal(copy.type,"livingworlds");
  assert.equal(copy.independent,true);
  assert.deepEqual(copy.fields,recording.plan);
  assert.equal(asks.length,1);
  // The legacy runner switch must still use the same editor, once per edit.
  const another = await page.evaluate(async()=>{
    localStorage.setItem("njs_engine","0");
    // Exercise the second runner even when the first run has a reusable result.
    await runGroup(["design"], undefined, true);
    return {status:byId("design").el.dataset.status,plan:JSON.parse(byId("design").out.plan)};
  });
  assert.deepEqual(another,{status:"done",plan:recording.plan});
  assert.equal(asks.length,2);
  assert.deepEqual(asks[1].messages,asks[0].messages);
  await page.context().close();
}

try{
  const all = ["menus","networks","workshop","layouts","controls","imports","spell","island","director","lesson"];
  const names = process.argv.length>2 ? process.argv.slice(2) : all;
  for(const name of names) assert.ok(all.includes(name),"Unknown test: "+name);
  if(names.includes("menus")){ await menus(); console.log("✓ Browse a group and search on five screen widths"); }
  if(names.includes("networks")){ await networks(); console.log("✓ Network previews, Game wiring and checks before spend"); }
  if(names.includes("workshop")){ await workshop(); console.log("✓ Workshop opens the edited designs and linked lesson without a request"); }
  if(names.includes("layouts")){
    await layouts();
    console.log("✓ Example and narrow-screen layouts");
  }
  if(names.includes("controls")){
    const page = await open(local);
    await controls(page);
    await page.context().close();
    assert.deepEqual(asks,[]);
    console.log("✓ Editor controls, palette, design and sprite wires");
  }
  if(names.includes("imports")){
    await imports();
    console.log("✓ Unsupported cards and retired targets survive import and block paid runs");
  }
  const ids = local.filter(({id})=>names.includes(id)).map(({id})=>id);
  if(ids.length){
    const page = await open(local);
    await render(page,ids);
    await page.context().close();
    console.log("✓ Signed-out generation and preview",ids.join(", "));
  }
  if(names.includes("director")){
    await direct();
    console.log("✓ Invalid graphs blocked before spend, offline Helium replay, Patchling and editable local copy");
  }
  if(names.includes("lesson")){
    await lesson();
    console.log("✓ One portal reaches both the Build 3D reference and the local island palette");
  }
  assert.deepEqual(errors,[]);
}finally{ await browser.close(); }
