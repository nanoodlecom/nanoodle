#!/usr/bin/env node
// The picker and the card use the same units, including on an old cached row. No provider calls.
import assert from "node:assert/strict";
import { editorVM, editorSource, videoRules } from "./lib/editor-vm.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";
import { chrome, withPage } from "./lib/chrome-page.mjs";

const turbo = "ACE-Step-v1.5-Turbo";
const CATALOG = Object.fromEntries(["chat", "decision", "image", "video"].map(k=>[k, { norm: raw=>({ id:raw.id }) }]));
const picker = {kind:"image"};
const E = editorVM(["catalogEntry", "modelInputLimits", "inputLimitSize", "inputLimitText", "inputLimitRank", "sortMatches", "audioLimitOverrides"], {
  CATALOG, learnedCaps:{"image:learned":123}, PROMPT_CAPS:{image:{ learned:50, observed:200 }},
  LANG:"en", t:s=>s, picker, pickerSort:"limit", TextEncoder, limitFieldValue:(n,port)=>n.fields[port],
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
// Some models have no mode selector. The required start image determines their limit.
const fixed = {id:"same",textLimit:{max:3000}};
picker.kind="video";
picker.filter="i2v";
assert.equal(E.sortMatches([video,fixed])[0].id,"same");
assert.equal(E.inputLimitText(limits("video",video,undefined,picker.filter)),"Prompt ≤ 2,048 chars");
picker.filter="t2v";
assert.equal(E.sortMatches([fixed,video])[0].id,"by-mode");
assert.equal(E.inputLimitText(limits("video",video,undefined,picker.filter)),"Prompt ≤ 5,000 chars");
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
const effects = {id:"effects",params:{prompt:{min_length:1,max_length:2000,required_without_video:true}}};
assert.equal(words("audio",effects),"Prompt ≤ 2,000 chars");
assert.equal(E.inputLimitRank("audio",effects)[0],2000);
assert.equal(words("audio",{params:{prompt:{max_length:-10}}}),"Prompt limit unknown");
const overrides = (id,extra)=>E.audioLimitOverrides({fields:{extraJson:JSON.stringify(extra)}},id);
const advanced = {input:"default",prompt:"prompt",style:"style"};
assert.equal(overrides("minimax/music-3",advanced).prompt,"prompt");
assert.equal(overrides("yue2-3b/text-to-music",advanced).prompt,"style");
assert.equal(overrides("minimax/music-3",{...advanced,prompt:"  "}).prompt,undefined);
assert.equal(overrides("speech",advanced).prompt,"default");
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
    const clip = {id:"clip",architecture:{modality:"text+image->video"},capabilities:{image_to_video:true},
      supported_parameters:{prompt_length:{unit:"utf16_code_units",trim_whitespace:true,
        max_prompt_characters_by_mode:{"image-to-video":4,"reference-to-video":8}},
        parameters:{mode:{type:"select",options:["auto","image-to-video","reference-to-video"].map(value=>({value,label:value}))},
          reference_images:{type:"array",max_items:2}},defaults:{mode:"auto"}}};
    const data = String(url).includes("audio-models") ? [audio("unknown"),audio("ACE-Step-v1.5-Turbo"),audio("big",12000)]
      : String(url).includes("video-models") ? [clip] : [];
    return new Response(JSON.stringify({data}),{headers:{"Content-Type":"application/json"}});
  };
}
if(chrome) await withPage(stub,async({open,run,until})=>{
  await open("/?lang=en","typeof catalogs!=='undefined' && catalogs.audio?.length===3 && catalogs.video?.length===1");
  const music = {id:"target",x:100,y:80,type:"music",fields:{model:turbo,prompt:"Hi 🎸",lyrics:"la"}};
  const load = async (src,port="lyrics")=>{
    const nodes = [music], links = [];
    if(src){
      nodes.push({id:"src",x:500,y:80,...src});
      links.push({id:"w",from:{node:"src",port:"text"},to:{node:music.id,port}});
    }
    await run(`applyGraphData(${JSON.stringify({v:1,nodes,links})}),0`);
  };
  const card = 'byId("target").el', counts = ()=>run(`Array.from(${card}.querySelectorAll(".inputcount"),e=>e.textContent)`);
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
  // The same advanced fields can replace typed or wired inputs on catalog-defined models.
  await run('catalogs.audio.find(m=>m.id==="big").params={min_prompt_characters:2,max_chars:12,lyrics:{min_length:10,max_length:20,required:false}}');
  music.fields = {model:"big",prompt:"Valid",lyrics:"Golden sun",extraJson:'{"input":"a","lyrics":"la"}'};
  await load();
  assert.deepEqual(await counts(),["⚠ JSON 1 / 12","⚠ JSON 2 / 20"]);
  await load(generated,"extraJson");
  assert.deepEqual(await counts(),["Count at run time","Count at run time"]);
  await load({type:"text",fields:{text:'{"input":"OK"}'}},"extraJson");
  assert.deepEqual(await counts(),["JSON 2 / 12","10 / 20"]);
  music.fields = {model:"big",prompt:"Valid",lyrics:"   "};
  await load();
  assert.equal((await counts())[1],"0 / 20","blank lyrics are omitted before the JSON merge");
  await load({type:"text",fields:{text:" Golden sun "}});
  assert.equal((await counts())[1],"12 / 20","nonblank lyrics retain their spaces");
  music.fields.extraJson = '{"lyrics":"   "}';
  await load();
  assert.equal((await counts())[1],"⚠ JSON 3 / 20","a JSON replacement is sent verbatim");
  await run('catalogs.audio.find(m=>m.id==="big").params={max_input_bytes:4}');
  music.fields = {model:"big",prompt:" 🎸 "};
  await load();
  assert.deepEqual(await counts(),["4 / 4"]);
  music.fields.extraJson = '{"input":"🎸 "}';
  await load();
  assert.deepEqual(await counts(),["⚠ JSON 5 / 4"],"JSON is merged after the normal trim");
  music.fields = {model:turbo,prompt:"Hi",lyrics:"",extraJson:'{"input":" 🎸 "}'};
  await load();
  assert.equal((await counts())[0],"⚠ JSON 1 / 3,000","ACE validates trimmed Unicode code points even for JSON");
  music.fields = {model:turbo,prompt:"   ",lyrics:"   "};
  await load();
  assert.deepEqual(await counts(),["⚠ 0 / 3,000","0 / 3,000"],"the style is required, lyrics can be omitted");
  const clip = {id:"target",type:"ivideo",x:500,y:80,fields:{model:"clip",prompt:"waves",modelOpts:{mode:"image-to-video"}}};
  const photo = {id:"photo",type:"image",x:100,y:80,fields:{model:"test",prompt:"a beach"}};
  const connection = port=>({id:port,from:{node:"photo",port:"image"},to:{node:clip.id,port}});
  const showClip = (...ports)=>run(`applyGraphData(${JSON.stringify({v:1,nodes:[photo,clip],links:ports.map(connection)})}),0`);
  await showClip("image");
  assert.deepEqual(await counts(),["⚠ 5 / 4"]);
  await showClip("image","ref1");
  assert.equal(await run('effectiveModelFields(byId("target")).modelOpts.mode'),"reference-to-video");
  assert.deepEqual(await counts(),["5 / 8"],"the reference changes the job even when the saved mode stays the same");
  assert.equal(await run('byId("target").fields.modelOpts.mode'),"image-to-video");
  await run('graph.links = graph.links.filter(l=>l.to.port!=="ref1"); refreshPortFills()');
  assert.deepEqual(await counts(),["⚠ 5 / 4"],"removing the reference restores the saved limit");
  clip.fields.modelOpts.mode = "auto";
  await showClip("image");
  assert.match(await caption(),/4–8 chars by mode/);
  assert.deepEqual(await counts(),["5"]);
  assert.equal(await run("window.posts"),0);
  console.log("✓ picker sort, field counts, model changes, wires, accessibility and cache refresh use no paid request");
});
