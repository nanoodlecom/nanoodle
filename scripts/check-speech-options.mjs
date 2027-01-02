#!/usr/bin/env node
// Render the actual forms and inspect the final requests. All provider traffic
// is intercepted before the editor or exported app starts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chrome, withPage } from "./lib/chrome-page.mjs";
import { probeSite } from "./lib/probe-site.mjs";
const site = probeSite();
if (!chrome) {
  console.log("Skipping Speech options. Set NANOODLE_CHROMIUM to run it.");
  process.exit(0);
}

const qwen = "qwen-audio-4-tts", plus = "qwen-audio-3.1-tts-plus", flash = "qwen-audio-3.1-tts-flash";
const hey = "heygen/heygen-voice", turbo = hey + "/turbo", sky = "mureka-ai/skyaudio", asr = "qwen-audio-4-asr";
const design = "qwen3-tts/voice-design";
const voice = "longanhuan_v4", otherVoice = "longanlingxin_v4";
const speed = { min:0.5, max:2, default:1 };
const instructions = { type:"string", alias:"instruction", max_length:100 };
const model = (id, params, pricing = { per_thousand_chars:0.051 }) => ({
  id, name:id, architecture:{ modality:"text->audio" }, category:"audio_tts",
  capabilities:{ text_to_speech:true }, pricing:{ ...pricing, currency:"USD" },
  supported_parameters:{ max_chars:20000, ...params },
});
// The format order and defaults are deliberate. The first voice on Qwen 4
// isn't the default. Most of the voice IDs are left out of these rows.
const catalog = [
  model(qwen, { voices:[otherVoice,voice], default_voice:voice, instructions, speed,
    response_format:{ values:["wav","mp3"], default:"wav" } }, { per_thousand_chars:0.02 }),
  ...[plus,flash].map(id => model(id, { voices:[otherVoice], speed, response_format:{ values:["mp3","wav","pcm"], default:"mp3" },
    ...(id === plus ? { instructions:{ ...instructions, max_length:1000 } } : {}) },
    id === flash ? { unit:"per_million_tokens", prompt:0.391, completion:3.179, usage_source:"provider_task_finished" } : undefined)),
  model(design, { max_chars:5000 }, { per_thousand_chars:0.05 }),
  ...[hey,turbo].map(id => model(id, { voices:["Jonah","Nadine"], default_voice:"Jonah", max_chars:5000,
    response_format:{ values:["wav"], default:"wav" } })),
  model(sky, { duration:{ min:1, max:300, default:5 }, min_duration:1, max_duration:300 }, { per_second:0.0025 }),
  model("no-default", { response_format:{ values:["mp3","wav"] }, speed:{ min:0.2, default:1.25, max:3 } }),
  model("malformed", { response_format:{ values:["mp3",""] }, speed:{ min:2,max:1 } }),
  model("song/prompt-to-song", { max_chars:5 }),
  { id:asr, name:asr, category:"audio_stt", architecture:{ modality:"audio->text" },
    capabilities:{ speech_to_text:true }, supported_parameters:{ response_formats:["json"] } },
];
function silence(seconds) {
  const n = Math.round(seconds * 8000), bytes = Buffer.alloc(44 + 2*n);
  for (const [i,v] of [[0,"RIFF"],[8,"WAVE"],[12,"fmt "],[36,"data"]]) bytes.write(v,i);
  for (const [i,v] of [[4,36+2*n],[16,16],[24,8000],[28,16000],[40,2*n]]) bytes.writeUInt32LE(v,i);
  for (const [i,v] of [[20,1],[22,1],[32,2],[34,16]]) bytes.writeUInt16LE(v,i);
  return "data:audio/wav;base64," + bytes.toString("base64");
}
function stub(rows, audio) {
  for (const [key,value] of Object.entries({ noodle_hint_dismissed:"1", noodle_lang:"en", ngpt_key:"offline", njs_engine:"0" }))
    localStorage.setItem(key,value);
  window.posts = [];
  const real = window.fetch;
  window.fetch = async (input,opt = {}) => {
    const url = new URL(input.url || input,location.href);
    if (url.origin === location.origin || /^(data|blob):/.test(url.protocol)) return real(input,opt);
    if (url.hostname !== "nano-gpt.com") throw Error("Offline speech test");
    if (url.pathname === "/api/v1/audio/speech" && opt.method === "POST") {
      posts.push(JSON.parse(opt.body));
      return new Response(Uint8Array.from(atob(audio),c => c.charCodeAt(0)), { headers:{ "Content-Type":"audio/wav" } });
    }
    if (url.pathname === "/api/v1/audio/transcriptions" && opt.method === "POST") {
      posts.push({ model:opt.body.get("model"), format:opt.body.get("response_format") });
      return Response.json({ text:"Hello", cost:0.00002 });
    }
    return Response.json({ data:url.pathname === "/api/v1/audio-models" ? rows : [] });
  };
}
const node = (id,type,fields) => ({id,type,fields,x:0,y:0});
function workflow({ fields, wired, other, transcribe }) {
  const nodes = [], links = [];
  const wire = (id,port,field) => links.push({ id:"l"+links.length, from:{ node:id,port }, to:{ node:"v",port:field } });
  if (transcribe) {
    nodes.push(node("source","aupload",{ audio:silence(1.2) }),node("v","transcribe",{ model:asr, ...fields }));
    wire("source","audio","audio");
  } else nodes.push(node("v","tts",{ model:qwen, prompt:"hey", ...fields }));
  for (const [name,text] of Object.entries(wired || {})) {
    nodes.push(node(name,"text",{text}));
    wire(name,"text",name);
  }
  if (other) nodes.push(node("other","tts",{ model:qwen,prompt:"unrelated" }));
  return { v:1,nodes,links };
}
async function exercise(app,lib,data) {
  localStorage.setItem("njs_engine", String(lib));
  posts.length = window.delegations = 0;
  let error, price, controls;
  if (app) {
    const graph = NoodleApp.materialize(data);
    price = await NoodleApp.quote(graph);
    try { await NoodleApp.runGraph(graph, { onStatus:(id,s,e) => { if (s === "error") error = e; } }); }
    catch (e) { error = e.message; }
  } else {
    applyGraphData(data);
    const v = byId("v"), get = x => v.el.querySelector(x);
    const format = get("[data-pf=response_format]"), speed = get("[data-pf=speed]");
    controls = { format:format?.value, options:format && [...format.options].map(x => x.value), speed:speed?.value, min:speed?.min,
      voice:get("[data-pfsel=voice]")?.value, counter:get("[data-instruction-count]")?.textContent };
    price = nodeUnitUsd(v);
    await runGroup(data.nodes.filter(n => ["v","other"].includes(n.id)).map(n => n.id), undefined, true);
    error = get(".err")?.textContent;
  }
  return { posts,controls,price,delegations,error };
}

const emoji = "😀".repeat(100), long = emoji + "x", many = "x".repeat(1000);
const cases = [
  ["implicit defaults", {}, { model:qwen,input:"hey" }],
  ["explicit defaults", { fields:{ response_format:"wav",voice,speed:1 } }, { model:qwen,input:"hey",voice }],
  ["saved options", { fields:{ response_format:"mp3", speed:"0.32", voice:otherVoice } }, { model:qwen,input:"hey",speed:0.5,response_format:"mp3",voice:otherVoice }],
  ["stale format", { fields:{ response_format:"flac",speed:"4" } }, { model:qwen,input:"hey",speed:2 }],
  ["wire options", { fields:{ model:hey }, wired:{ model:qwen, speed:"0.32",response_format:"mp3" } }, { model:qwen,input:"hey",speed:0.5,response_format:"mp3" }],
  ["wire refusal", { wired:{response_format:"flac"}, other:true }, /Format.*flac/],
  ["Unicode instructions", { fields:{instructions:long}, wired:{ instructions:emoji } }, { model:qwen,input:"hey",instructions:emoji }],
  ["long instructions", { fields:{instructions:long}, other:true }, /at most 100 characters/],
  ["wired instructions", { wired:{instructions:long}, other:true }, /at most 100 characters/],
  ["wired override", { fields:{extraJson:'{"input":"old"}'}, wired:{extraJson:'{"input":"  override  "}'} }, { model:qwen,input:"  override  " }, 0.00024],
  ["JSON alias", { wired:{extraJson:JSON.stringify({instruction:long})}, other:true }, /at most 100 characters/],
  ["JSON replacement", { fields:{instructions:long,extraJson:'{"instructions":"short"}'} }, { model:qwen,input:"hey",instructions:"short" }],
  ["PCM", { fields:{model:flash,response_format:"pcm"} }, { model:flash,input:"hey",response_format:"pcm" }, null],
  ["voice design", { fields:{model:design,prompt:"A"}, wired:{prompt:many} }, { model:design,input:many }, 0.05],
  ["wire cost", { fields:{model:plus,prompt:"A"}, wired:{prompt:many} }, { model:plus,input:many }, 0.051],
  ["plus cap", { fields:{model:plus,instructions:many+"x"}, other:true }, /at most 1000 characters/],
  ["WAV only", { fields:{model:hey,response_format:"mp3"} }, { model:hey,input:"hey" }],
  ["custom voice", { fields:{model:turbo,voice:"custom",response_format:"wav"} }, { model:turbo,input:"hey",voice:"custom" }],
  ["explicit MP3", { fields:{model:"no-default",response_format:"mp3",speed:"1.25"} }, { model:"no-default",input:"hey",response_format:"mp3" }],
  ["older descriptor", { fields:{model:"malformed",response_format:"flac",speed:"0.32"} }, { model:"malformed",input:"hey",response_format:"flac",speed:0.32 }],
  ["duration default", { fields:{model:sky,duration:44,extraJson:'{"duration":77}'}, wired:{extraJson:'{"input":"ok"}'} }, { model:sky,input:"ok" }, 0.0125],
  ["song discards input", { fields:{model:"song/prompt-to-song",extraJson:'{"input":"this is not the song prompt"}'} }, { model:"song/prompt-to-song",prompt:"hey" }],
  ["wired timestamps", { transcribe:true, wired:{output:"times"}, other:true }, /Choose Text/],
  ["stored timestamps", { transcribe:true, fields:{output:"times"}, other:true }, /Choose Text/],
  ["wire restores text", { transcribe:true, fields:{output:"times"}, wired:{output:"text"} }, { model:asr,format:null }],
];

const player = readFileSync(join(site,"play.html"),"utf8").replace("return { mount, runGraph,",
  "return { mount, runGraph, state:()=>STATE, quote(graph){ STATE = {graph}; return nodeUnitUsdPlay(graph.byId('v')); },");
const seed = "(" + stub + ")(" + JSON.stringify(catalog) + "," + JSON.stringify(silence(0.12).split(",")[1]) + ");";
await withPage(seed,async ({open,run,until}) => {
  for (const app of [false,true]) {
    if (app) await open("/play.html","!!window.NoodleApp?.mount && !!window.NanoodleEngine");
    else {
      await open("/","typeof catalogs !== 'undefined' && catalogs.audio?.length && !!loadNjsEngine()");
      await until("!!window.NanoodleEngine");
    }
    await run("const engine = window.NanoodleEngine; window.NanoodleEngine = {...engine,RUNNERS:{...engine.RUNNERS,tts(...args){delegations++;return engine.RUNNERS.tts(...args)}}}; 0");
    for (const lib of [0,1]) for (const [name,test,body,price] of cases) {
      const label = [app ? "app" : "editor",lib ? "SDK" : "fallback",name].join(" ");
      const result = await run("(" + exercise + ")(" + [app,lib,JSON.stringify(workflow(test))] + ")");
      if (body instanceof RegExp) {
        assert.deepEqual(result.posts,[],label);
        assert.match(result.error,body,label);
      } else {
        assert.deepEqual(result.posts,[body],label);
        if (price === null) assert.equal(result.price,null,label);
        else if (price) assert.ok(Math.abs(result.price - price) < 1e-12,label + " estimated " + result.price);
      }
      if (name === "saved options") {
        assert.equal(result.delegations,lib,label);
        if (!app) assert.deepEqual(result.controls,{ format:"mp3",options:["wav","mp3"],speed:"0.5",min:"0.5",voice:otherVoice,counter:"0 / 100" },label);
      }
      if (!app && name === "implicit defaults") assert.equal(result.controls.voice,voice,label);
      if (!app && name === "long instructions") assert.equal(result.controls.counter,"⚠ 101 / 100",label);
    }
  }

  // Inspect the mounted player, including a model swap without a page reload.
  const shell = '<div id="app-inputs"></div><div class="run-row"><button id="app-run">Run</button></div><div id="app-status"></div><div id="app-output"></div>';
  const data = workflow({fields:{speed:"0.32",instructions:emoji,response_format:"mp3"}});
  await run("document.body.innerHTML=" + JSON.stringify(shell) + ";window.NOODLE_GRAPH=" + JSON.stringify(data) +
    ";NoodleApp.mount();window.field=f=>document.getElementById('set_'+NoodleApp.state().settings.findIndex(it=>it.field===f));0");
  await until("field('response_format')?.options.length===2");
  assert.deepEqual(await run("[field('voice').value,field('speed').min,field('speed').value,field('response_format').value,document.querySelector('[data-instruction-count]').textContent]"),
    [voice,"0.5","0.5","mp3","100 / 100"]);
  await run("field('model').value=" + JSON.stringify(hey) + ";field('model').dispatchEvent(new Event('input'));0");
  await until("field('response_format').options.length===1");
  assert.deepEqual(await run("[field('voice').value,field('response_format').value,!!document.querySelector('[data-instruction-count]')]"),["Jonah","wav",false]);
}, {"/play.html":{body:player}},site);
console.log("✓ Speech controls, requests and preflight for " + cases.length*4 + " editor and player graphs with both senders");
