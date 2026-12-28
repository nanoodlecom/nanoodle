#!/usr/bin/env node
// The picker and the card use the same units, including on an old cached row. No provider calls.
import assert from "node:assert/strict";
import { editorVM, editorSource, videoRules } from "./lib/editor-vm.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";
import { chrome, withPage } from "./lib/chrome-page.mjs";

const turbo = "ACE-Step-v1.5-Turbo";
const CATALOG = Object.fromEntries(["chat", "decision", "image", "video"].map(k=>[k, { norm: raw=>({ id:raw.id }) }]));
const picker = {kind:"image"};
const E = editorVM(["catalogEntry", "modelInputLimits", "inputLimitSize", "inputLimitText", "inputLimitRank", "sortMatches"], {
  CATALOG, learnedCaps:{"image:learned":123}, PROMPT_CAPS:{image:{ learned:50, observed:200 }},
  LANG:"en", t:s=>s, picker, pickerSort:"limit", TextEncoder,
}, videoRules);
const row = (kind, id, params)=> E.catalogEntry(kind, {id, supported_parameters:params});
const limits = E.modelInputLimits, words = (kind, m)=> E.inputLimitText(limits(kind,m));
const image = (id, max, more={})=>row("image",id,{max_prompt_characters:max,...more});
const chars = image("known",3000,{prompt_length:{unit:"unicode_code_points",trim_whitespace:true},max_input_images:4});
const noText = image("none",null,{prompt_length:{status:"not_applicable"}});
const unknown = {id:"uncapped", maxIn:1, maxOut:32};
assert.equal(words("image",chars),"Prompt ≤ 3,000 chars · Images ≤ 4");
assert.equal(words("image",unknown),"Prompt limit unknown", "no made-up limit from port defaults or output counts");
assert.equal(words("image",noText),"No text prompt");
assert.equal(words("image",image("bad",-1)),"Prompt limit unknown");
const bounded = row("image","two-levels",{input_image_constraints:{max_items:1,
  route:{max_width:8000,max_bytes:30000},provider:{max_width:4000,max_height:1000,max_bytes:50000}}});
assert.deepEqual({...limits("image",bounded).image},{count:1,width:4000,height:1000,bytes:30000,pixels:undefined});
assert.equal(words("image",image("learned",null)),"Prompt ≤ 123 chars (observed)");
assert.equal(words("image",image("observed",null)),"Prompt ≤ 200 chars (observed)");
assert.deepEqual(E.sortMatches([unknown,chars,image("low",80)]).map(m=>m.id),["known","low","uncapped"]);
const video = row("video","by-mode",{max_prompt_characters:5000,prompt_length:{unit:"utf16_code_units",trim_whitespace:true,
  max_prompt_characters_by_mode:{"text-to-video":5000,"image-to-video":2048}}});
assert.match(words("video",video),/2,048–5,000 chars by mode/);
assert.equal(limits("video",video,"image-to-video").prompt.max,2048);
assert.equal(limits("video",video,"auto").prompt.max,null);
assert.equal(words("video",{audioMax:15,params:{reference_audios:{max_items:3}}}),"Prompt limit unknown · Audio tracks ≤ 3");
assert.equal(words("video",{audioMax:15,avatar:true,textLimit:{none:true}}),"No text prompt · Audio ≤ 15 s");
assert.equal(words("video",{params:{prompt:{type:"string",max:1200},keyframes:{max_items:3}}}),"Prompt ≤ 1,200 chars · Keyframes ≤ 3");
assert.equal(words("video",{params:{prompt:{type:"number",max:200}}}),"Prompt limit unknown");
assert.equal(E.inputLimitSize(" ok ",limits("video",{params:{prompt:{type:"string",max:1200}}}).prompt),2);
const multi = {id:"dual",talk:{},audioMax:45,textLimit:{max:25000}};
assert.equal(words("video",multi),"Prompt ≤ 25,000 chars · Avatar audio ≤ 45 s");
const avatar = {id:"portrait",avatar:true,audioMax:600};
picker.kind="video";
picker.filter="avatar";
assert.equal(E.sortMatches([multi,avatar])[0].id,"portrait");
picker.filter="t2v";
assert.equal(E.sortMatches([avatar,multi])[0].id,"dual");
picker.kind="audio";
picker.filter="stt";
const upload = (max_file_size_mb,max_duration_seconds)=>({stt:true,params:{max_file_size_mb,max_duration_seconds}});
assert.deepEqual(E.sortMatches([upload(25),upload(500),upload(100,120)]).map(m=>m.params.max_file_size_mb),[100,500,25]);
const size = E.inputLimitSize;
assert.equal(size(" 🎸 ", limits("image",chars).prompt),1);
assert.equal(size(" 🎸 ", limits("video",video,"image-to-video").prompt),2);
assert.equal(size(" 🎸 ", limits("audio",{params:{max_input_bytes:600}}).prompt),4);
assert.equal(words("chat",E.catalogEntry("chat",{id:"talk",context_length:128000})),"Context 128,000 tokens total");
assert.equal(words("chat",{id:"old",maxOut:8000}),"Context size unknown");
assert.equal(words("decision",{contextTokens:1024,decisionInput:{image_limits:{maxImages:4}}}),"Context 1,024 tokens total · Images ≤ 4");
assert.equal(words("decision",{contextTokens:1800,decisionInput:{max_text_tokens:1800}}),"Text ≤ 1,800 tokens");
const question = {contextTokens:32000,decisionInput:{context_limits:{per_question_context:32000}}};
assert.equal(words("decision",question),"Context ≤ 32,000 tokens per question");
question.decisionInput.context_limits.per_request_context = 64000;
assert.equal(words("decision",question),"Context 64,000 tokens total · Context ≤ 32,000 tokens per question");
assert.equal(E.inputLimitRank("decision",question)[0],32000);
assert.equal(words("audio",{id:turbo}),"Style 2–3,000 chars · Lyrics 10–3,000 chars if used");
assert.equal(words("audio",{id:"other",params:{min_duration:30,max_duration:300}}),"Prompt limit unknown","output seconds are not an input length");
assert.equal(words("audio",{id:"speech",tts:true,params:{max_chars:100}}),"≤ 100 chars per request");
assert.equal(words("audio",{id:"transcript",stt:true,params:{max_file_size_mb:25,max_duration_seconds:60}}),"Audio ≤ 60 s · File ≤ 25 MB");
assert.equal(words("model3d",{params:{prompt:{maxLength:600},images:{maxItems:4}}}),"Prompt ≤ 600 chars · Images ≤ 4");
assert.equal(E.inputLimitSize(" 🎸 ",limits("model3d",{params:{prompt:{maxLength:600}}}).prompt),1);
assert.equal(words("model3d",{params:{view_images:{maxItems:7}},views:{named:true,max:8}}),"Prompt limit unknown · Images ≤ 8");
assert.match(words("model3d",{imageLimit:{count:4},views:null}),/Model takes up to 4 images, editor takes one/);
assert.equal(words("model3d",{modalities:["3d"]}),"No text prompt");
const block = editorSource.slice(editorSource.indexOf("function modelInputLimits("),editorSource.indexOf("/* ---------- shared searchable model picker"));
for(const key of ["Largest input","Limit details",...Array.from(block.matchAll(/\bt\("([^"]+)"\)/g),m=>m[1])])
  assert.ok(inAllLanguages(key),"Missing translation for "+key);
console.log("✓ model limits distinguish context, characters, bytes, files and references in all six catalogs");

function stub(){
  const original = window.fetch;
  window.posts = 0;
  window.fetch = async (url,options)=>{
    if(!String(url).startsWith("https://nano-gpt.com/")) return original(url,options);
    if(options?.method==="POST") window.posts++;
    const audio = (id,max_chars)=>({id,name:id,architecture:{modality:"text->music"},capabilities:{text_to_music:true},
      supported_parameters:{max_chars},pricing:{per_generation:0.01}});
    const data = String(url).includes("audio-models") ? [audio("unknown"),audio("ACE-Step-v1.5-Turbo"),audio("big",12000)] : [];
    return new Response(JSON.stringify({data}),{headers:{"Content-Type":"application/json"}});
  };
}
if(chrome) await withPage(stub,async({open,run,until})=>{
  await open("/?lang=en","typeof catalogs!=='undefined' && catalogs.audio?.length===3");
  const music = {id:"song",x:100,y:80,type:"music",fields:{model:turbo,prompt:"Hi 🎸",lyrics:"la"}};
  const load = async (src,port="lyrics")=>{
    const nodes = [music], links = [];
    if(src){
      nodes.push({id:"src",x:500,y:80,...src});
      links.push({id:"w",from:{node:"src",port:"text"},to:{node:"song",port}});
    }
    await run(`applyGraphData(${JSON.stringify({v:1,nodes,links})}),0`);
  };
  const card = 'byId("song").el', counts = ()=>run(`Array.from(${card}.querySelectorAll(".inputcount"),e=>e.textContent)`);
  const caption = ()=>run(`${card}.querySelector("[data-limit-text]").textContent`);
  await load();
  assert.deepEqual(await counts(),["4 / 3,000","⚠ 2 / 3,000"]);
  assert.ok(await run(`[".modelpick","[data-f=prompt]","[data-pf=lyrics]"].every(q=>${card}.querySelector(q).getAttribute("aria-describedby").split(" ").every(id=>document.getElementById(id)))`));
  await run(`(()=>{const e=${card}.querySelector("[data-pf=lyrics]");e.value="Golden sun";e.dispatchEvent(new Event("input",{bubbles:true}))})()`);
  assert.equal((await counts())[1],"10 / 3,000");
  await run(`${card}.querySelector(".modelpick").click()`);
  await until('document.querySelector("#mpicklist .mlimit")');
  await run('setPickerSort("limit")');
  assert.equal(await run('document.querySelector("#mpicklist .mname").textContent.trim().split(" ")[0]'),"big");
  await run('Array.from(document.querySelectorAll("#mpicklist button")).find(b=>b.textContent.startsWith("unknown")).click()');
  assert.deepEqual(await counts(),[]);
  assert.equal(await caption(),"Prompt limit unknown");
  await load({type:"text",fields:{text:'{"lyrics":"Golden sun"}'}},"extraJson");
  assert.equal((await counts())[1],"JSON 10 / 3,000");
  await load({type:"text",fields:{text:"Golden sun"}});
  assert.equal((await counts())[1],"10 / 3,000");
  const generated = {type:"llm",fields:{model:"test",prompt:"unrelated prompt"}};
  await load(generated);
  assert.equal((await counts())[1],"Count at run time");
  await load(generated,"model");
  assert.deepEqual(await counts(),[]);
  assert.equal(await caption(),"Input limits known at run time");
  await load({type:"text",fields:{text:"big"}},"model");
  assert.equal((await counts())[0],"5 / 12,000");
  await run('catalogFetchedAt.audio=0; refreshPromptCaps()');
  assert.match(await caption(),/cached/);
  await run('catalogs.audio.find(m=>m.id==="big").params.max_chars=9000; catalogFetchedAt.audio=Date.now(); refreshAllPrices()');
  assert.equal(await caption(),"Prompt ≤ 9,000 chars");
  assert.equal(await run("window.posts"),0);
  console.log("✓ picker sort, field counts, model changes, wires, accessibility and cache refresh use no paid request");
});
