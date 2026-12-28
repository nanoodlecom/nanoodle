#!/usr/bin/env node
// Offline request-body regression for the supplied Carbon 400 screenshot.
// Carbon ignores sampling knobs upstream; its NanoGPT provider can reject them.
// https://docs.cloud.google.cn/gemini-enterprise-agent-platform/models/guides/gemini-4-carbon
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import vm from "node:vm";
import { parseExamples } from "./check-example-models.mjs";
for (const file of ["index.html","play.html"]) {
  const src = readFileSync(new URL("../"+file,import.meta.url),"utf8");
  const method = src.match(/async genChat\(messages, model, opts\)\{[\s\S]*?\n\s*\},/)[0].replace(/,$/,"");
  let body;
  const fetch = async (_url,init) => {
    body=JSON.parse(init.body);
    return {ok:true,json:async()=>({choices:[{message:{content:"fixture"}}]})};
  };
  const ctx = vm.createContext({fetch,apiFetch:fetch,send:fetch,CHAT_ENDPOINT:"fixture",
    withLocale:x=>x,getKey:()=>"fixture-key",authHeaders:()=>({}),runSignal:()=>undefined,
    accrue:()=>{},onCost:()=>{},costWithHeaders:()=>0});
  const client = vm.runInContext("({"+method+"})",ctx);
  for (const temperature of [undefined,"",0,0.8,2]) {
    await client.genChat([{role:"user",content:"fixture"}],"google/gemini-4-carbon",
      {temperature,max_tokens:1536,reasoning_effort:"medium"});
    assert.equal("temperature" in body,false,file+" must omit Carbon temperature");
    assert.equal(body.max_tokens,1536,file+" must forward an explicitly supplied token budget");
    assert.equal("reasoning_effort" in body,false);
    assert.equal("thinking" in body,false);
  }
  await client.genChat([],"google/gemini-4-carbon",{});
  assert.equal("max_tokens" in body,false,file+" must use the provider default when no budget is supplied");
  await client.genChat([],"google/gemini-4-argon",{temperature:0});
  assert.equal(body.temperature,0,file+" preserves Argon");
  const gate=src.match(/const TEMP_LOCKED = (.*);/)[1];
  const locked=vm.runInNewContext(gate);
  assert(locked.test("google/gemini-4-carbon"),file+" hides ineffective Carbon slider");
  assert(!locked.test("google/gemini-4-argon"),file+" keeps Argon slider");
  console.log("✓ "+file+": Carbon omitted, valid knobs preserved, Argon unaffected");
}

// Streaming planner/customizer send expressions must obey the same omission.
for (const file of ["index.html", "play.html"]) {
  const src = readFileSync(new URL("../"+file,import.meta.url),"utf8");
  const expression = file === "index.html"
    ? src.match(/const body = (\{ model, messages, .*stream:true, .*\});/)[1]
    : src.match(/body: JSON.stringify\((\{ model:m, messages, .*stream:true \})\)/)[1];
  for (const model of ["google/gemini-4-carbon","google/gemini-4-argon"]) {
    const body = vm.runInNewContext("("+expression+")",
      {model,m:model,messages:[],temperature:0.8,cap:1536,re:"medium"});
    assert.equal("temperature" in body, model!=="google/gemini-4-carbon", file+" streaming");
    assert.equal("max_tokens" in body,false);
    assert.equal(body.reasoning_effort,model==="google/gemini-4-carbon"?undefined:"medium");
  }
  console.log("✓ "+file+": streaming Carbon omission, Argon preservation");
}

// UI must not reintroduce medium from the broad catalog on the known failing route.
{
  const src=readFileSync(new URL("../index.html",import.meta.url),"utf8");
  const expr=src.match(/reasoningEfforts: ([\s\S]*?),\n    audio_input:/)[1];
  for (const id of ["google/gemini-4-carbon","google/gemini-4-argon"]) {
    const levels=vm.runInNewContext("("+expr+")",{m:{id,reasoning_efforts:["low","medium","high"]}});
    assert.equal(JSON.stringify(levels),JSON.stringify(id.endsWith("carbon")?["default"]:["low","medium","high"]));
  }
}
console.log("✓ Carbon UI uses provider default; other model reasoning controls retained");

// Sing is still editable from its archived guide. Opening it must not impose
// the lyrics budget recorded in the original run.
{
  const src=readFileSync(new URL("../index.html",import.meta.url),"utf8");
  assert(!parseExamples(src).some(e=>e.slug==="sing"), "Sing must stay off the editor shelf");
  const guide=readFileSync(new URL("../guide/examples/sing.html",import.meta.url),"utf8");
  const link=guide.match(/<a class="primary" href="https:\/\/nanoodle\.com\/#g=([\w-]+)"/);
  assert(link, "Sing needs an Open workflow link in the archived guide");
  const preset=JSON.parse(gunzipSync(Buffer.from(link[1],"base64url")));
  const current=JSON.parse(readFileSync(new URL("../examples/gallery/sing/workflow.json",import.meta.url)));
  const sampled=JSON.parse(readFileSync(new URL("../examples/gallery/sing/graph.json",import.meta.url)));
  assert.deepEqual(preset,current,"Sing must open the downloadable workflow");
  assert.equal(current.nodes.find(n=>n.name==="Write lyrics").fields.maxTokens,undefined);
  assert.equal(sampled.nodes.find(n=>n.name==="Write lyrics").fields.maxTokens,"1536");
}
console.log("✓ lyrics preset uses provider default and historical sample is preserved");
