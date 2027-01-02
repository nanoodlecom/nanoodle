#!/usr/bin/env node
// Guard the universal pricing resolver in BOTH engines (index.html editor + play.html runtime).
//
// NanoGPT keeps inventing new video pricing shapes (35+ live: per_second_by_resolution,
// per_duration, base_prices_by_resolution, a dozen raw.type=* dynamics, megapixel/frame
// billing…). videoUnitUsd()/chatUnitUsd()/audioUnitUsd() turn every one into a USD number so
// the model picker never shows a blank price and the "~$X to run" / "~$X / run" estimates are
// real. index.html and play.html carry SEPARATE copies of this resolver (the runtime can't import
// the editor's) — a fix to one that misses the other is the classic dual-engine drift. This
// asserts BOTH resolve every shape, so the two engines can't disagree.
//
// Fully offline (no API spend): pricing-fixtures.json holds one REAL pricing object captured per
// live shape. We extract the pure resolver functions straight out of each HTML file and assert
// every fixture resolves to a finite, non-negative number (chat may be a real $0 for
// subscription/router models). Re-capture fixtures when NanoGPT adds a shape.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = JSON.parse(fs.readFileSync(path.join(root, "scripts", "pricing-fixtures.json"), "utf8"));

// Slice the self-contained pricing block from a file: `const EST = {` up to the first function that
// touches app globals (that function name differs per engine). Everything between is pure math.
function loadResolver(file, endMarker){
  const html = fs.readFileSync(path.join(root, file), "utf8");
  const start = html.indexOf("const EST = {");
  const end = html.indexOf(endMarker);
  if(start < 0 || end < 0 || end < start){
    throw new Error(`could not locate the pricing block in ${file} (markers \`const EST = {\` … \`${endMarker}\`). If you renamed those, update scripts/check-pricing.mjs.`);
  }
  // Include the real normalizer and node quote, with no wires or provider calls.
  // Anchor the functions in the site code, not the SDK bundled before the player.
  const editor = file==="index.html", page = editor ? html : html.slice(start);
  const fn = name=> page.match(new RegExp("^([ \\t]*)(?:async )?function "+name+"\\([^\\n]*\\{[\\s\\S]*?^\\1\\}", "m"))[0];
  const kind = {llm:"chat", decide:"decision"}, graph = {links:[]};
  const sandbox = {
    graph, STATE:{graph}, SETTING_MODEL_KIND:kind, NODE_TYPES:{llm:{modelKind:"chat"}, decide:{modelKind:"decision"}},
    decideModelId:id=>id, decideMode:f=>f.mode,
  };
  vm.createContext(sandbox);
  const names = editor ? ["normChat","normDecision","llmOpts","nodeUnitUsd"] : ["llmOpts","nodeUnitUsdPlay"];
  vm.runInContext(html.slice(start, end) + "\n" + names.map(fn).join("\n"), sandbox);
  return sandbox;
}

// The editor keeps a numeric subset of chat rates. The player reads raw pricing.
const ENGINES = [
  { name: "index.html (editor)", file: "index.html", end: "function nodeUnitUsd(" },
  { name: "play.html (runtime)", file: "play.html",  end: "async function nodeUnitUsdPlay(" },
];

// USD per million at the base rate and per thousand above each input threshold.
// Seed 2.0 Lite's high rate starts at 128,000, despite the name of the rate field.
const seedLite = {
  prompt:0.25, completion:2,
  firstContextThresholdTokens:30000, inputPer1kTokensAboveFirstThreshold:0.00028, outputPer1kTokensAboveFirstThreshold:0.00224,
  highContextThresholdTokens:127999, inputPer1kTokensAbove200k:0.00056, outputPer1kTokensAbove200k:0.00448,
};
const summarizer = {prompt:30, completion:0, max_billable_prompt_tokens:10000, muriel_request:1, cached_request:0};
const fastgpt = {request:0.015, cached_request:0};
const chatCases = [
  // Name, pricing, input tokens, maxTokens (the default is 500), expected USD.
  ["fastgpt", fastgpt, 1000, undefined, 0.015],
  ["tokens plus request", {prompt:"1", completion:"2", request:"0.01"}, 1000, "500.9", 0.012],
  ["free request", {request:0}, 200, undefined, 0],
  ["invalid request", {request:" ", prompt:false, completion:[]}, 200, undefined, null],
  ["varies by modality", {note:"varies_by_modality"}, 200, undefined, null],
  ["unlisted rate", {request:[0.02], cached_request:0}, 200, undefined, null],
  ["below input cap", summarizer, 9999, undefined, 0.29997],
  ["at input cap", summarizer, 10000, undefined, 0.30],
  ["above input cap", summarizer, 20000, undefined, 0.30],
  ["cap only applies to input", {...summarizer, completion:2, request:0.01}, 20000, 1000, 0.312],
  ["zero cap", {...summarizer, max_billable_prompt_tokens:0}, 1000, undefined, 0],
  ["string cap", {...summarizer, max_billable_prompt_tokens:" 001 "}, 1000, undefined, 0.00003],
  ["tier before cap", {...seedLite, max_billable_prompt_tokens:1000}, 128000, undefined, 0.0028],
  ["first boundary", seedLite, 30000, undefined, 0.0085],
  ["above first", seedLite, 30001, undefined, 0.00952028],
  ["explicit output limit", seedLite, 30001, 100, 0.00862428],
  ["high boundary", seedLite, 127999, undefined, 0.03695972],
  ["above high", seedLite, 128000, undefined, 0.07392],
  ["partial tier keeps base output", {prompt:2, completion:3, firstContextThresholdTokens:500, inputPer1kTokensAboveFirstThreshold:0}, 1000, undefined, 0.0015],
  ["partial tier keeps base input", {prompt:2, completion:3, highContextThresholdTokens:500, outputPer1kTokensAbove200k:"0.004"}, 1000, undefined, 0.004],
  ["invalid tier", {prompt:1, highContextThresholdTokens:500, inputPer1kTokensAbove200k:[2]}, 1000, undefined, 0.001],
];
for(const cap of [null, "", " ", "0x10", "1e4", "1.0", -1, 0.5, true, [], [1], {}, {toString:"25"}])
  chatCases.push(["ignored cap "+JSON.stringify(cap), {...summarizer, max_billable_prompt_tokens:cap}, 20000, undefined, 0.60]);
let chatChecks = 0;
let fail = 0;
for(const eng of ENGINES){
  let R;
  try { R = loadResolver(eng.file, eng.end); }
  catch(e){ console.error(`✗ ${eng.name}: ${e.message}`); fail++; continue; }

  const bad = (kind, id, shape, val)=>{ fail++; console.error(`  ✗ [${eng.name}] ${kind} ${id} (${shape||""}) → ${val}`); };
  for(const f of fixtures.video || []){ const v = R.videoUnitUsd(f.pricing, {}); if(v == null || !isFinite(v) || v < 0) bad("video", f.id, f.shape, v); }
  for(const f of fixtures.audio || []){ const v = R.audioUnitUsd(f.pricing);       if(v == null || !isFinite(v) || v < 0) bad("audio", f.id, f.shape, v); }
  for(const f of fixtures.chat  || []){ const v = R.chatUnitUsd(f, undefined, undefined); if(v == null || !isFinite(v) || v < 0) bad("chat", f.id, f.shape, v); }

  // Feed the editor a JSON round trip of normChat's result, as on a cached visit.
  const checkChat = async (id, pricing, fields, expected, type="llm")=>{
    const model = {id, pricing, architecture:{output_modalities:[type==="decide" ? "decisions" : "text"]}};
    R.catItem = ()=>JSON.parse(JSON.stringify(type==="decide" ? R.normDecision(model) : R.normChat(model)));
    R.rawCatItem = async ()=>model;
    const v = await (R.nodeUnitUsd || R.nodeUnitUsdPlay)({type, fields:{model:id, ...fields}});
    chatChecks++;
    if(expected===null ? v!==null : !Number.isFinite(v) || Math.abs(v-expected)>1e-12)
      bad("chat", id, type, `${v} (expected ${expected})`);
  };
  for(const [id, pricing, input, maxTokens, expected] of chatCases)
    await checkChat(id, pricing, {prompt:"x".repeat((input-200)*4), maxTokens}, expected);
  // Omitted max_tokens means 500 tokens for estimating. A sent cap below one has no price.
  for(const [maxTokens, wire, usd] of [
    ...[undefined, null, false, 0, "0", "0.0", " ", true, [], ["5"], {toString:"1"}, "oops"].map(v=>[v, undefined, 0.00105]),
    [-1000, -1000, null], ["-25", -25, null], [0.5, 0, null], ["2.5", 2, 0.000054],
  ]){
    const id = "maxTokens "+JSON.stringify(maxTokens);
    try{
      await checkChat(id, seedLite, {prompt:"x", maxTokens}, usd);
      const opts = R.llmOpts({fields:{maxTokens}});
      chatChecks++;
      if(wire===undefined ? "max_tokens" in opts : opts.max_tokens!==wire)
        bad("chat", id, "outgoing max_tokens", JSON.stringify(opts));
    }catch(e){ bad("chat", id, "invalid cap", e.message); }
  }
  // A Decision counts only input tokens, and Pick sends the question twice.
  const decision = {prompt:0.1, completion:0, highContextThresholdTokens:272000, inputPer1kTokensAbove200k:0.0002, outputPer1kTokensAbove200k:0};
  await checkChat("luna", decision, {mode:"pick", question:"x".repeat((272001-370)*4)}, 0.1088004, "decide");
  if(R.normChat){
    const row = R.normChat({id:"fastgpt", pricing:{...fastgpt, provider_state:"irrelevant"}});
    chatChecks++;
    if(row.sortUsd!==0.015 || !row.price.includes("$0.015") || "provider_state" in row || "cached_request" in row)
      bad("chat", row.id, "picker fee and cached rates", JSON.stringify(row));
    // The picker and a node must select the same tier, including when a
    // cap puts the billed input below the threshold of the full context.
    const tier = R.normChat({id:"tier", pricing:{prompt:1, completion:2, request:0.01,
      firstContextThresholdTokens:999, inputPer1kTokensAboveFirstThreshold:0.004,
      outputPer1kTokensAboveFirstThreshold:0.006, max_billable_prompt_tokens:500}});
    chatChecks++;
    if(Math.abs(tier.sortUsd-0.015)>1e-12 || !Number.isFinite(tier.sortUsd))
      bad("chat", tier.id, "tiered picker price", tier.sortUsd);
    const cached = R.normChat({id:"cache", pricing:{...seedLite, request:"0.01", max_billable_prompt_tokens:" 001 ",
      highContextThresholdTokens:{toString:"1"}, outputPer1kTokensAbove200k:[0.5], cacheReadInputPer1kTokens:2}});
    chatChecks++;
    if(cached.request!==0.01 || cached.max_billable_prompt_tokens!==1 || cached.firstContextThresholdTokens!==30000 ||
       "highContextThresholdTokens" in cached || "outputPer1kTokensAbove200k" in cached || "cacheReadInputPer1kTokens" in cached)
      bad("chat", cached.id, "numeric fields only", JSON.stringify(cached));
  }

  // Duration-aware per_second audio (Bug #1): a per_second music model with min/max_duration must meter
  // off the node's chosen duration (clamped to the model's range), not a flat EST.audioSeconds. A model
  // with no min/max_duration ignores the field and keeps the default estimate. Both engines must agree.
  for(const f of fixtures.audioDuration || []){
    for(const c of (f.cases || [])){
      const secs = R.audioBilledSeconds(f.params, { duration: c.duration });
      const v = R.audioUnitUsd(f.pricing, undefined, secs);
      if(v == null || !isFinite(v) || Math.abs(v - c.expect) > 1e-9)
        bad("audioDuration", f.id, `${f.shape} @ duration=${JSON.stringify(c.duration)}`, `${v} (expected ${c.expect})`);
    }
  }

  // Generation-count clamp (music-n-songs fix): collectAudioParams clamps the SENT number_of_songs to 1
  // (the /audio/speech endpoint returns a single track and the node surfaces only that one), so a run is
  // always billed for exactly one song. audioBilledSongs therefore returns 1 regardless of the field —
  // the "~$X to run" chip must never show 3× the price for songs the node can't deliver. Both engines agree.
  for(const f of fixtures.audioSongs || []){
    for(const c of (f.cases || [])){
      const songs = R.audioBilledSongs(f.params, { number_of_songs: c.number_of_songs });
      if(songs !== c.expect)
        bad("audioSongs", f.id, `${f.shape} @ number_of_songs=${JSON.stringify(c.number_of_songs)}`, `${songs}× (expected ${c.expect}×)`);
    }
  }

  // Post-run speech/music meter (no x-cost header live). Must use the requested duration, same as the
  // pre-run chip — a flat EST.audioSeconds (30) under-books ElevenLabs Music v2 at 61s ($1.50, not $0.75)
  // and a 300s per-second track ($3.00, not $0.30). Both engines must agree.
  for(const f of fixtures.speechEst || []){
    for(const c of (f.cases || [])){
      const v = R.speechEstUsd(f.pricing, f.params, c.input, c.extra || {});
      if(v == null || !isFinite(v) || Math.abs(v - c.expect) > 1e-9)
        bad("speechEst", f.id, `${f.shape||""} extra=${JSON.stringify(c.extra||{})}`, `${v} (expected ${c.expect})`);
    }
  }

  // Reference/audio price tiers (this fix): wiring reference images or flipping the model's audio switch
  // bills a HIGHER tier (…WithReference… / with_audio / audio_multiplier). videoUnitUsd must pick it, and a
  // base case (no flags) must NOT regress. The third arg is the caller's ref count (or legacy boolean); the audio switch rides in
  // fields.modelOpts. Both engines must agree on every tier and the base rate.
  for(const f of fixtures.videoTiers || []){
    for(const c of (f.cases || [])){
      const v = R.videoUnitUsd(f.pricing, c.fields || {}, c.refCount != null ? c.refCount : c.refWired, c.videoWired, c.nodeFilter);
      if(c.expect === null ? v !== null : !Number.isFinite(v) || !Number.isFinite(c.expect) || Math.abs(v - c.expect) > 1e-9)
        bad("videoTier", f.id, `${c.desc}`, `${v} (expected ${c.expect})`);
    }
  }

  // Minimum-only H3 quotes (H3 Singularity duration bug): the public catalog publishes
  // only {minimum}, which genericScanUsd treats as a flat clip. applyVideoQuotePricing
  // overlays the generation-quote per-second table so duration and resolution move the
  // estimate. A model that already has a duration rate is left alone. Both engines agree.
  for(const f of fixtures.videoQuote || []){
    for(const c of (f.cases || [])){
      const pricing = R.applyVideoQuotePricing(f.id, c.pricing || f.pricing);
      const v = R.videoUnitUsd(pricing, c.fields || {}, c.refCount != null ? c.refCount : c.refWired);
      if(v == null || !isFinite(v) || Math.abs(v - c.expect) > 1e-9)
        bad("videoQuote", f.id, `${c.desc}`, `${v} (expected ${c.expect})`);
    }
  }
}

const durCases = (fixtures.audioDuration||[]).reduce((n,f)=> n + (f.cases?.length||0), 0);
const songCases = (fixtures.audioSongs||[]).reduce((n,f)=> n + (f.cases?.length||0), 0);
const speechCases = (fixtures.speechEst||[]).reduce((n,f)=> n + (f.cases?.length||0), 0);
const tierCases = (fixtures.videoTiers||[]).reduce((n,f)=> n + (f.cases?.length||0), 0);
const quoteCases = (fixtures.videoQuote||[]).reduce((n,f)=> n + (f.cases?.length||0), 0);
const total = chatChecks + ((fixtures.video?.length||0) + (fixtures.audio?.length||0) + (fixtures.chat?.length||0) + durCases + songCases + speechCases + tierCases + quoteCases) * ENGINES.length;
if(fail){
  console.error(`\n✗ ${fail} pricing checks failed across ${ENGINES.length} engines — a resolver branch is missing or the two engines drifted.`);
  process.exit(1);
}
console.log(`✓ every pricing shape resolves in both engines (${fixtures.video?.length||0} video, ${fixtures.audio?.length||0} audio, ${fixtures.chat?.length||0} chat, ${durCases} audio-duration, ${songCases} audio-songs, ${speechCases} speech-est, ${tierCases} video-tier, ${quoteCases} video-quote × ${ENGINES.length} engines + ${chatChecks} chat checks = ${total} checks).`);
