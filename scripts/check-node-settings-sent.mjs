// A card shows and sends only settings its model has (offline). Found in the December 2026 node audit:
//  - Text to Video and Image to Video offered an aspect ratio on 80 models that list none, and sent it.
//  - PixVerse v4.5 / v5, Pika 2.2 and Vidu name the shape in one `size`; no control, and the estimate ignored it.
//  - HeyGen's language list has no default, so a fresh Speech card stored and sent its first entry, Arabic.
//  - Avatar 6 takes 8 seconds of audio, and nothing said so before the run.
// The player and both engines are covered in check-njs-delegation.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { editorSource, editorVM } from "./lib/editor-vm.mjs";

const line = (start)=> editorSource.match(new RegExp("^" + start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ".*$", "m"))[0];
const options = (...values)=>({ type:"select", options:values.map(value=> typeof value==="string" ? { value } : value) });
const sizes = ["360p_16:9","360p_9:16","720p_9:16","1080p_16:9","1080p_9:16"];
const video = [
  { id:"fixed", params:{ style:options("anime") } },
  { id:"shaped", params:{ aspect_ratio:options("16:9","9:16") } },
  { id:"enum", params:{ aspect_ratio:{ type:"string", enum:["16:9","9:16"] } } },
  { id:"sora", params:{ orientation:options("landscape","portrait") } },
  { id:"pixverse", params:{ size:{ ...options(...sizes), default:"1080p_16:9" }, duration:{ ...options("5", { value:"8", showWhen:{ size:sizes.slice(0,3) } }), default:"5" } } },
  { id:"pika", params:{ size:{ ...options("1280*720","720*1280"), default:"1280*720" } } },
];
const audio = [
  { id:"heygen", params:{}, language:{ values:["ar","be","de"], autodetect_when_omitted:true } },
  { id:"qwen", params:{}, language:{ values:["Auto","English"], default:"Auto" } },
  { id:"seed", params:{}, language:{ values:["","en"], default:"" } },
];
const catItem = (kind, id)=> (kind==="video" ? video : audio).find(m=> m.id===id);
const page = editorVM(["selOpts","paramDef","rangeDurOpts","numRangeDim","clampNumDim","videoMultiplierDim","videoLoraOn","dimShape","sizeInShape","nearestDimOption","applyDimFields","dimDefs","videoDimParams",
  "spokenLanguage","audioFields","collectAudioParams"], { catItem, audioApplies:(to, it)=> to==="cat:language" ? !!it.language : to==="all", audioUploadFormat:()=>null, assertGenerateSongLyrics(){} },
  [line("const ASPECT_FALLBACK"), line("const DURATION_FALLBACK"), line("const dimNum"), editorSource.match(/const DIM_TIER_PX = \{[\s\S]*?\};/)[0], editorSource.match(/const AUDIO_PARAMS = \{[\s\S]*?\n\};/)[0]].join("\n"));
const same = (got, want, why)=> assert.deepEqual(JSON.parse(JSON.stringify(got)), want, why);

// ---- shape ----
const shown = (type, model, fields)=> page.dimDefs(type, model, fields).filter(d=>!d.hidden).map(d=>d.f);
for (const type of ["tvideo","ivideo"]) {
  same(shown(type, "fixed"), [], type+": a model with one shape gets no control");
  same(shown(type, "typed-in"), ["aspect","duration"], type+": an unknown model keeps both");
  same(shown(type, "enum"), ["aspect"], type+": listed without options still counts");
  same(shown(type, "pixverse"), ["size","duration"]);
}
const sent = (model, fields)=> { const n = { type:"tvideo", fields:{ model, ...fields } }, body = page.videoDimParams(n); return { body, fields:n.fields }; };
const old = sent("fixed", { aspect:"9:16", duration:"5" });
same(old.body, { duration:"5" }, "a saved aspect stays home");
assert.equal(old.fields.aspect, "9:16", "and stays in the graph for the next model");
same(sent("shaped", { aspect:"9:16", duration:"5" }).body, { aspect_ratio:"9:16", duration:"5" });
same(sent("sora", { aspect:"portrait", duration:"5" }).body, { orientation:"portrait", duration:"5" });
same(sent("typed-in", { aspect:"9:16", duration:"5" }).body, { aspect_ratio:"9:16", duration:"5" });
same(sent("pika", { duration:"5" }).body, { size:"1280*720", duration:"5" });
same(sent("pixverse", { size:"720p_9:16", duration:"8" }).body, { size:"720p_9:16", duration:"8" });
same(sent("pixverse", { duration:"8" }).body, { size:"1080p_16:9", duration:"5" }, "8 seconds is not on offer at 1080p");
// A size not chosen yet takes the shape the card had, at the default's own resolution and price.
for (const [model, fields, size] of [
  ["pixverse", { aspect:"9:16" }, "1080p_9:16"], ["pika", { aspect:"9:16" }, "720*1280"], ["pika", { aspect:"portrait" }, "720*1280"],
  ["pixverse", { aspect:"1:1" }, "1080p_16:9"], ["pixverse", { aspect:"auto" }, "1080p_16:9"], ["pika", { aspect:"16:9", size:"360p_9:16" }, "720*1280"],
  ["pixverse", { size:"720*1280" }, "1080p_9:16"], ["pixverse", { aspect:"9:16", size:"360p_16:9" }, "360p_16:9"],
]) assert.equal(sent(model, fields).fields.size, size, model+" "+JSON.stringify(fields));

// ---- the estimate follows the size, in both pages ----
const pricing = { base_prices_by_resolution:{ "360p":.112, "720p":.15, "1080p":.299 }, duration_overrides:{ 8:{ "360p":.224, "720p":.299, "1080p":.5984 } } };
const player = readFileSync(new URL("../play.html", import.meta.url), "utf8");
for (const [name, source, end] of [["editor", editorSource, "\nfunction applyVideoQuotePricing"], ["player", player, "\n  function applyVideoQuotePricing"]]) {
  const names = ["videoDefaultFields","videoSettingDefault"], indent = name==="player" ? "  " : "";
  assert.ok(source.includes(end), name+" pricing moved");
  const code = names.map(fn=>{ const start = source.lastIndexOf("\n"+indent+"function "+fn+"("); return source.slice(start, source.indexOf("\n"+indent+"}", start)+2+indent.length); }).join("\n");
  const fill = new Function(code+"\nreturn videoDefaultFields;")(), ctx = { params:video.find(m=>m.id==="pixverse").params, defaults:{} };
  const usd = (fields)=>{ const f = fill(fields, ctx); return (pricing.duration_overrides[f.duration] || pricing.base_prices_by_resolution)[f.resolution]; };
  assert.equal(usd({}), .299, name+": an untouched card bills the catalog's 1080p");
  assert.equal(usd({ size:"360p_9:16" }), .112, name);
  assert.equal(usd({ size:"720p_9:16", duration:"8", resolution:"1080p" }), .299, name+": a resolution left from another model does not count");
  assert.equal(fill({ resolution:"480p" }, { params:{ resolution:options("480p"), size:options("360p_1:1") } }).resolution, "480p", name+": a real resolution setting wins");
}

// ---- spoken language ----
const language = (model)=> page.audioFields("tts", catItem("audio", model)).find(f=> f.id==="language");
same([language("heygen").default, language("heygen").options], ["", ["","ar","be","de"]], "Auto comes first and is the default");
same([language("qwen").default, language("qwen").options], ["Auto", ["Auto","English"]]);
same([language("seed").default, language("seed").options], ["", ["","en"]]);
const spoken = (fields)=> page.spokenLanguage(fields, catItem("audio", fields.model).language);
assert.equal(spoken({ model:"heygen", language:"ar" }), "", "the entry the card filled in means Auto");
assert.equal(spoken({ model:"heygen", language:"ar", languagePicked:"ar" }), "ar", "Arabic that was picked stays");
assert.equal(spoken({ model:"heygen", language:"de" }), "de", "any other entry was picked");
assert.equal(spoken({ model:"seed", language:"" }), "");
const speech = (fields)=> page.collectAudioParams({ type:"tts", fields });
same(speech({ model:"heygen", language:"" }), {});
same(speech({ model:"heygen", language:"de" }), { language:"de" });
same(speech({ model:"qwen", language:"Auto" }), {});
const card = editorSource.slice(editorSource.indexOf("\nfunction refreshAudioParams("), editorSource.indexOf("\nfunction needsCustomCivitai("));
assert.ok(/n\.fields\.language = spokenLanguage\(/.test(card) && /languagePicked = inp\.value/.test(card), "the card cleans an old language and remembers a pick");

// The player: a filled-in entry shows as Auto in the visitor's language and leaves the app, so the next model is not sent it.
{
  const lift = (name)=>{ const start = player.indexOf("\n  function "+name+"("); return player.slice(start, player.indexOf("\n  }", start)+4); };
  const raw = { heygen:audio[0].language, seed3:{ values:["","ar","en"], default:"" }, qwen:audio[1].language };
  const open = async (fields, model = fields.model)=>{
    const node = { type:"tts", fields }, box = { tagName:"INPUT", replaceWith(){} }, made = [];
    const element = (tag)=>{ const el = { tagName:tag.toUpperCase(), setAttribute(){}, addEventListener(on, f){ el[on] = f; }, replaceWith(){} }; made.push(el); return el; };
    fields.model = model;
    new Function("STATE","rawCatItem","document","esc","t","checkDirty","refreshRunCost", lift("spokenLanguage")+lift("fillLangLists")+"\nfillLangLists();")(
      { settings:[{ node, field:"language", label:"Language" }] }, async (kind, id)=>({ id, supported_parameters:{ language:raw[id] } }),
      { getElementById:()=>box, createElement:element }, String, (s)=>"«"+s+"»", ()=>{}, ()=>{});
    await new Promise(done=> setTimeout(done));
    return { fields, select:made[0], shown:/ selected>([^<]*)</.exec(made[0].innerHTML)?.[1] };
  };
  const first = await open({ model:"heygen", language:"ar" });
  assert.deepEqual([first.fields.language, first.shown], ["", "«Auto»"]);
  assert.deepEqual([(await open(first.fields, "seed3")).shown, first.fields.language], ["«Auto»", ""], "the next model starts on Auto, not Arabic");
  first.select.value = "ar"; first.select.change();
  assert.deepEqual([(await open(first.fields, "heygen")).shown, first.fields.language], ["ar", "ar"], "Arabic picked in the app stays");
  assert.equal((await open({ model:"qwen" })).shown, "«Auto»", "the catalog's own Auto is translated too");
  const texts = player.slice(player.indexOf("const PLAY_I18N = {"));
  for (const code of ["es","fr","de","pt","ja"]) assert.match(texts.match(/\n  "Auto":\{(.*)\}/)[1], new RegExp("\\b"+code+':"[^"]+"'), "Auto in "+code);
}

// ---- the longest audio an avatar model takes, in the catalog's own words ----
const limit = editorVM(["avatarAudioMax"], {}).avatarAudioMax;
for (const [want, m] of [
  [8, { pricing:{ maximum_input_audio_seconds:8 }, description:"Clone a voice from up to 10 seconds of audio." }],
  [600, { supported_parameters:{ parameters:{ audio:{ description:"WAV or MP3 audio, positive duration up to 600 seconds and 25 MiB." } } } }],
  [360, { supported_parameters:{ parameters:{ audio_url:{ description:"MP3 or WAV, 10 seconds to 6 minutes." } } } }],
  [30, { description:"Requires an image and an audio file. Supports up to 30 seconds; audio duration determines cost." }],
  [300, { description:"Requires an image and WAV/MP3 audio (4–300 seconds, up to 15 MB). Video length follows the audio." }],
  [15, { description:"Animate a portrait from 5–15 seconds of audio with lip sync." }],
  [null, { description:"Animate a reference image with optional audio for lip sync. Choose a clip length from 5 to 10 seconds." }],
  [null, { pricing:{ minimum_billable_duration:3, maximum_billable_duration:600 }, description:"Requires an audio file. Price: $0.03 per input audio second, with a 3-second minimum and 600-second billing cap." }],
  [null, {}], [null, null],
]) assert.equal(limit(m), want, JSON.stringify(m));
const twin = (source, from)=> source.slice(source.indexOf(from), source.indexOf("// NanoGPT's 400s, reworded into the fix", source.indexOf(from))).replace(/^ +/gm, "");
const helpers = "// The longest audio (seconds) this avatar model takes";
assert.ok(twin(editorSource, helpers).includes("async function checkAvatarAudio"));
assert.equal(twin(editorSource, helpers), twin(player, helpers), "the player's copy differs");
console.log("✓ cards show, send and price only what their model lists");
