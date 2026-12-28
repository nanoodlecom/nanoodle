#!/usr/bin/env node
// Offline browser journey. Only the fixture catalog, real static recording links,
// and silent WAV responses. Every request intercepted, including the file:// export.
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";
import { runInNewContext } from "node:vm";

const {chromium} = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
const root = fileURLToPath(new URL("../", import.meta.url)), local = "https://nanoodle.com";
const read = path=>readFileSync(resolve(root,path),"utf8");
const headers = read("_headers"), seed = JSON.parse(read("voice-previews.json")).seed3;
const {voiceLibrary} = runInNewContext(read("scripts/lib/voice-browser.js")+";({voiceLibrary})",{t:s=>s});
const gpt = "gpt-4o-mini-tts-2025-12-15", byte = "bytedance/seed-tts-3.0";
const openAI = voiceLibrary(gpt).clips, seed2 = JSON.parse(read("voice-previews.json")).seed2;
const model = (id,voices,sp={})=>({id,name:id,category:"audio_tts",object:"model",architecture:{modality:"text->audio",input_modalities:["text"],output_modalities:["audio"]},
  capabilities:{text_to_speech:true},pricing:{currency:"USD",per_thousand_chars:0.01},supported_parameters:{voices,max_chars:4096,...sp}});
const audio = [model(gpt,Object.keys(openAI)),model(byte,[...Object.keys(seed),"zendaya_en","tom_en","ivy_en","lynn_en","brad_pitt_en","pigsy_zh","zhuang_zhou_zh","taozi_zh"],{language:{default:"",values:["","en","es","fr","zh"]}}),
  model("bytedance/seed-speech-tts-2.0",Object.keys(seed2)),
  model("voxtral-mini-tts-3-0",["Hélène","alloy",'<img src="bad">'])];
const graph = (id,voice)=>({v:1,nodes:[{id:"s",type:"tts",x:0,y:0,fields:{model:id,voice,prompt:"A private script."}}],links:[]});
const wave = Buffer.concat([Buffer.from("RIFF"),Buffer.from([36,128,0,0]),Buffer.from("WAVEfmt "),Buffer.from([16,0,0,0,1,0,1,0,0x40,0x1f,0,0,0x40,0x1f,0,0,1,0,8,0]),Buffer.from("data"),Buffer.from([0,128,0,0]),Buffer.alloc(32768,128)]);
const directory = mkdtempSync(resolve(tmpdir(),"nanoodle-voices-")), exported = resolve(directory,"voices.html");
const browser = await chromium.launch({executablePath:process.env.NANOODLE_CHROMIUM || undefined});
const requests = [], errors = [], posts = [], media = new Set([...Object.values(seed),...Object.values(seed2),...Object.values(openAI)]);
const cors = {"access-control-allow-origin":"*"};
let fail = false;
async function tab(width,app){
  const context = await browser.newContext({viewport:{width,height:830},locale:"en-US"});
  await context.route("**/*",route=>{
    const req = route.request(), u = new URL(req.url());
    if(req.method()!=="GET"){ posts.push(req.method()+" "+u.pathname); return route.abort(); }
    if(u.protocol==="file:" && u.href===pathToFileURL(exported).href) return route.continue();
    if(u.pathname==="/voice-previews.json" || media.has(req.url())){
      requests.push({url:req.url(),headers:req.headers()});
      if(media.has(req.url())) return fail ? route.fulfill({status:404,headers:cors}) : route.fulfill({contentType:"audio/wav",body:wave,headers:cors});
      return route.fulfill({contentType:"application/json",body:read("voice-previews.json"),headers:{...cors,"cross-origin-resource-policy":"same-origin"}});
    }
    if(u.origin===local){
      const f = resolve(root,"."+({"/":"/index.html","/play":"/play.html"}[u.pathname] || u.pathname));
      if(!f.startsWith(root) || !root.endsWith(sep)) return route.abort();
      if(u.pathname==="/sw.js") return route.fulfill({contentType:"text/javascript",body:""});
      const csp = headers.split("\n"+u.pathname+"\n  Content-Security-Policy: ")[1]?.split("\n")[0];
      const type = {".html":"text/html",".js":"text/javascript",".mjs":"text/javascript",".json":"application/json",".css":"text/css"}[extname(f)];
      return route.fulfill({path:f,contentType:type,headers:csp ? {"Content-Security-Policy":csp} : {}}).catch(()=>route.abort());
    }
    if(u.hostname==="nano-gpt.com" && /models$/.test(u.pathname))
      return route.fulfill({json:{data:u.pathname.endsWith("audio-models")?audio:[]},headers:cors});
    return route.abort();
  });
  await context.addInitScript(app=>{
    if(window.top!==window || location.protocol==="file:") return;
    localStorage.noodle_welcome_seen = localStorage.noodle_make_cta_shown = localStorage.noodle_hint_dismissed = "1";
    if(app){
      localStorage.noodle_apps = JSON.stringify([{id:"test",title:"Speech",imported:false,ranOnce:true,armed:false,graph:app,updated:1}]);
      localStorage.noodle_app_state = JSON.stringify({id:"test",v:1});
    }
  },app);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror",e=>errors.push(e.message));
  return page;
}
const voiceUI = scope=>({
  open:()=>scope.locator(".voicebrowse").click(), modal:scope.locator(".voicebrowser"),
  name:scope.locator(".voicebrowser input"), lang:scope.locator(".voicebrowser select"),
  listen:id=>scope.locator('[data-listen="'+id+'"]'), pick:id=>scope.locator('[data-choose="'+id+'"]'),
  heard:id=>scope.locator('.voicebrowser [role=status]').filter({hasText:id}).waitFor()
});
async function editor(page,id,value){
  await page.goto(local+"/#g="+gzipSync(JSON.stringify(graph(id,value))).toString("base64url"));
  await page.waitForFunction(()=>typeof graph!=="undefined" && byId("s")?.el?.querySelector(".voicebrowse"));
  await page.evaluate(()=>{ const n=byId("s"); scale=1; panX=(innerWidth-n.el.offsetWidth)/2-n.x; panY=140-n.y; applyWorld(); redraw(); });
  return voiceUI(page);
}
async function filterAndPlay(scope){
  const ui=voiceUI(scope), before=requests.length;
  await ui.open(); await ui.listen("owen_en").waitFor();
  assert.equal(requests.length,before+1); assert.equal(requests.at(-1).url,local+"/voice-previews.json");
  assert.match(await ui.modal.locator(".vb-about").textContent(),/Only “Listen” contacts ByteDance .* API key stay private/);
  assert.equal(await ui.modal.locator("[data-choose]").count(),520);
  assert.equal(await ui.modal.locator("[data-listen]").count(),512);
  assert.equal(await ui.listen("zendaya_en").count(),0);
  assert(await ui.modal.evaluate(d=>d.scrollWidth<=d.clientWidth && d.getBoundingClientRect().right<=innerWidth));
  await ui.lang.selectOption("es-mx");
  assert.equal(await ui.modal.locator("[data-choose]").count(),26);
  await ui.name.fill("renata"); assert.equal(await ui.modal.locator("[data-choose]").count(),1);
  assert.equal(requests.length,before+1);
  await ui.listen("renata_es_mx").click(); await ui.heard("renata_es_mx");
  assert.equal(requests.at(-1).url,seed.renata_es_mx);
  await ui.pick("renata_es_mx").click();
  assert.equal(await ui.modal.count(),0);
}
try{
  const page=await tab(1280), ui=await editor(page,gpt,"alloy");
  const fields=()=>page.evaluate(()=>({...byId("s").fields}));
  const initial=await fields();
  await ui.open();
  assert.equal(await ui.modal.locator("[data-listen]").count(),13);
  assert.match(await ui.modal.locator(".vb-about").textContent(),/Only “Listen” contacts OpenAI or GitHub .* API key stay private/);
  assert.equal(requests.length,0);
  await ui.listen("alloy").click(); await ui.heard("alloy");
  await ui.listen("cedar").click(); await ui.heard("cedar");
  assert.deepEqual(requests.map(r=>r.url),[openAI.alloy,openAI.cedar]);
  assert.equal(await ui.modal.locator("[data-listen][aria-pressed=true]").count(),1);
  assert.equal(await ui.listen("alloy").getAttribute("aria-pressed"),null);
  await ui.listen("cedar").click(); assert.equal(await ui.modal.locator("[data-listen][aria-pressed=true]").count(),0);
  fail=true; await ui.listen("verse").click();
  await ui.modal.getByText(/Couldn’t play/).waitFor(); fail=false;
  await ui.name.fill("no voice"); await ui.modal.locator("[data-reset]").click();
  assert.deepEqual(await fields(),initial,"previewing should not change the workflow");
  await ui.name.fill("bAllAd"); await ui.name.press("ArrowDown"); await page.keyboard.press("Enter");
  assert.equal((await fields()).voice,"ballad");
  const native=page.locator('[data-pfsel="voice"]'), custom=page.locator('input[data-pf="voice"]');
  await native.selectOption("__custom__"); await custom.fill("my-private-voice");
  await ui.open(); await page.keyboard.press("Escape");
  assert.equal(await custom.inputValue(),"my-private-voice"); assert.equal((await fields()).voice,"my-private-voice");
  await ui.open(); await ui.pick("sage").click(); assert.equal((await fields()).voice,"sage");
  await native.selectOption("__custom__"); assert.equal(await custom.inputValue(),"my-private-voice");
  await page.evaluate(()=>{ const n=byId("s"); n.fields.model="bytedance/seed-speech-tts-2.0"; refreshAudioParams(n); });
  await ui.open(); await ui.lang.selectOption("ko");
  await ui.listen("pinky_es_ko_mixed_en_zh").click(); await ui.heard("pinky_es_ko_mixed_en_zh");
  assert.equal(requests.at(-1).url,seed2.pinky_es_ko_mixed_en_zh);
  await page.keyboard.press("Escape");
  await page.evaluate(()=>{ const n=byId("s"); n.fields.model="voxtral-mini-tts-3-0"; refreshAudioParams(n); });
  await ui.open(); assert.equal(await ui.modal.locator("[data-listen], img").count(),0);
  await ui.name.fill("helene"); await ui.pick("Hélène").click();
  await page.evaluate(()=>{ const a=addNode("aupload",0,0,{url:"https://media.example.test/mine.wav"}); connect(a.id,"audio","s","audio"); });
  assert.equal(await native.isDisabled(),true);
  assert.equal(await page.locator(".voicebrowse").isVisible(),false);
  await page.context().close();

  const mobile=await tab(390);
  await editor(mobile,byte,"owen_en"); await filterAndPlay(mobile);
  assert.deepEqual(await mobile.evaluate(()=>[byId("s").fields.voice,byId("s").fields.language]),["renata_es_mx",""]);
  await mobile.context().close();

  const builder=await tab(1350,graph(byte,"owen_en"));
  await builder.goto(local+"/play");
  const app=builder.frameLocator("#appframe");
  await app.locator("details.opt > summary").click();
  await filterAndPlay(app);
  assert.equal(await app.getByLabel("Voice",{exact:true}).inputValue(),"renata_es_mx");
  if(!await builder.locator("#export").isVisible()) await builder.locator("#barmore").click();
  const [download]=await Promise.all([builder.waitForEvent("download"),builder.locator("#export").click()]);
  await download.saveAs(exported); await builder.context().close();
  const file=await tab(390);
  await file.goto(pathToFileURL(exported).href); await file.locator("details.opt > summary").click();
  await filterAndPlay(file);
  assert.equal(await file.getByLabel("Voice",{exact:true}).inputValue(),"renata_es_mx");
  assert.deepEqual(posts,[]); assert.deepEqual(errors,[]);
  for(const {headers} of requests) for(const h of ["authorization","x-api-key","cookie","referer"]) assert.equal(headers[h],undefined,h);
  console.log("✓ Speech · search and listen in editor, mobile, /play and downloaded app, no credits or private fields sent");
}finally{
  await browser.close(); rmSync(directory,{recursive:true,force:true});
}
