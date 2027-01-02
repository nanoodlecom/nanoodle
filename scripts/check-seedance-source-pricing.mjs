#!/usr/bin/env node
// Offline excerpts of GET https://api.nano-gpt.com/api/v1/video-models, 2026-12-30 and 31.
// Keep the editor's card and Run total in step with the downloaded app.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { videoBlock } from './sync-video-reference.mjs';
import { videoRuleConstants } from './lib/editor-vm.mjs';

const videos = JSON.parse(readFileSync(new URL('./executors/video-models.json',import.meta.url)));
const magixx = { ...(videos.magixx ?? videos['wavespeed-ai/magixx']), id:'magixx' };
const fixtures = JSON.parse(readFileSync(new URL('./pricing-fixtures.json',import.meta.url)));
const pricing = id => [...fixtures.video, ...fixtures.videoTiers].findLast(m=>m.id===id).pricing;
const defaults = { mode:'auto', duration:'5', resolution:'720p' };
const params = { mode:{default:'auto'}, duration:{default:'5'}, resolution:{default:'720p'} };
const flash = {
  id:'bytedance/seedance-2.6-flash', params, defaults,
  supported_parameters:{ parameters:params, defaults },
  pricing:pricing('bytedance/seedance-2.6-flash'),
};

for (const file of ['index.html','play.html']) {
  const src = readFileSync(new URL('../'+file, import.meta.url), 'utf8');
  const app = file === 'play.html';
  assert.ok(src.includes(videoBlock(file)), 'Run node scripts/sync-video-reference.mjs');
  const block = src.slice(src.indexOf('const EST = {'), src.indexOf(app ? 'let _runCostToken =' : 'const fmtUsd =', src.indexOf('const EST = {')));
  const chip = app ? '' : src.slice(src.indexOf('function normVideo('), src.indexOf('function audioPriceLabel('))
    + src.slice(src.indexOf('function livePrice('), src.indexOf('function costsMore('));
  const controls = app ? '' : src.slice(src.indexOf('const PRICE_OR_DIM_PARAM ='),src.indexOf('function saveTalkMode('));
  const graph = { nodes:[], links:[] }, display = {focus(){}};
  const surfaces = app
    ? src.slice(src.indexOf('let _runCostToken ='), src.indexOf('function ensureRunCostEl('))
      + src.slice(src.indexOf('function showRunPreflight('), src.indexOf('async function signIn(', src.indexOf('function showRunPreflight(')))
    : src.slice(src.indexOf('function refreshRunEstimate('), src.indexOf('let buildingPorts ='))
      + src.slice(src.indexOf('function pickerRowPrice('), src.indexOf('/* Most-recently-used models'));

  let model = flash;
  const def = src.slice(src.indexOf('title:"Video edit",'), src.indexOf('inputs:', src.indexOf('title:"Video edit",')));
  const kind = { modelKind:'video', modelFilter:def.match(/modelFilter:"([^"]+)"/)?.[1] };
  assert.equal(kind.modelFilter,'v2v',file+' Video edit');
  const lengths = ['5','15','8'].map(v=>[v,v]);
  const ctx = {
    graph, STATE:{graph}, URL, TextEncoder, optNode:n=>n.fields.optional===true, COST:{}, RUNS_N:1, EMBEDDED:false, injectPreflightStyles(){}, picker:{kind:'video',filter:'v2v'},
    byId:id=>graph.nodes.find(n=>n.id===id), $:()=>display, ensureRunCostEl:()=>display,
    portIdx:port=>Number(/\d+$/.exec(port)?.[0] || 1),
    graphHasGifImageNodes:()=>false, graphHasGifImageNodesPlay:()=>false,
    inDemoRun:()=>false, refreshDemoGhosts(){}, fmtUsd:v=>'$'+v.toFixed(2), esc:s=>s,
    NODE_TYPES:{vedit:kind,tvideo:{...kind,modelFilter:'t2v'},ivideo:{...kind,modelFilter:'i2v'}},
    SETTING_MODEL_KIND:{vedit:'video',tvideo:'video',ivideo:'video'},
    selOpts:()=>[], DIM_NODES:{tvideo:true}, dimDefs:()=>[{f:'duration',known:true,options:lengths}],
    settingKitPlay:()=>({known:true,base:()=>[{port:'duration',time:true,options:lengths}]}),
    catItem:k=>k==='video' ? model : null, rawCatItem:()=>model, videoEntry:()=>model, t:s=>s,
  };
  graph.byId = ctx.byId;
  const publicLink = src.slice(src.indexOf('function publicLink('), src.indexOf('const linkFileError', src.indexOf('function publicLink(')));
  const api = runInNewContext(videoRuleConstants + block + publicLink + chip + controls + surfaces + (app ? '\n;({INPUT_VIDEO_SECS, INPUT_VIDEO_SIZES, videoSourceJob, usd:nodeUnitUsdPlay, refresh:refreshRunCost, showRunPreflight, paintRunCost})'
    : '\n;({INPUT_VIDEO_SECS, INPUT_VIDEO_SIZES, videoSourceJob, usd:nodeUnitUsd, normVideo, livePrice, workflowCost, refresh:refreshRunEstimate, pickerRowPrice, pruneModelOpts})'), ctx);
  for (const modelOpts of [{mode:['video-extend']}, {mode:'auto',task:['edit']}, {mode:{toString:'video-edit'}},
      {mode:['reference-to-video']}, {task:'reference-to-video'}]) {
    assert.equal(api.videoSourceJob(flash.pricing, {modelOpts}), null, file+' invalid job');
  }
  if (!app) assert.equal(api.pickerRowPrice(flash),'≥$0.76/clip');
  async function check(mode, source, duration, expected, options={}) {
    const { resolution='720p', measured, task, variant, type='vedit', label, notice='Video duration needed' } = options;
    const modelOpts = options.modelOpts || {mode,task,variant};
    const fields = { model:model.id, prompt:options.prompt ?? 'A ferry', resolution, duration:String(duration), modelOpts };
    const saved = JSON.stringify(fields);
    const node = {id:'job',type,fields}, url = 'https://example.org/clip.mp4';
    const clip = {id:'clip',type:'vupload', fields:{video:url,duration:source,...options.sourceSize}};
    api.INPUT_VIDEO_SIZES.set(url, options.measuredSize ?? null);
    graph.nodes = source===null ? [node] : [clip,node];
    graph.links = source===null ? [] : [{from:{node:clip.id,port:'video'},to:{node:node.id,port:'video'}}];
    if(options.promptWire){
      graph.nodes.push({id:"words",type:"text",fields:{text:""},...options.promptWire});
      graph.links.push({from:{node:"words",port:"text"},to:{node:node.id,port:"prompt"}});
    }
    for (const port of options.extraPorts || []) {
      const media = port.includes('video') ? 'video' : port.includes('audio') ? 'audio' : 'image', id = 'extra'+graph.links.length;
      const duration = options.references && port in options.references ? options.references[port] : 4;
      const upload = {image:'upload',video:'vupload',audio:'aupload'}[media];
      graph.nodes.push({id,type:upload,fields:media==='image' ? {} : {duration}});
      graph.links.push({from:{node:id,port:media},to:{node:node.id,port}});
    }
    for (const [i, [duration,measured]] of (options.clips || []).entries()) {
      const id = 'video'+i, video = 'blob:'+id;
      api.INPUT_VIDEO_SECS.set(video, measured ?? null);
      graph.nodes.push({id,type:'vupload',fields:{video,duration}});
      graph.links.push({from:{node:id,port:'video'},to:{node:node.id,port:'refvideo'+(i+1)}});
    }
    api.INPUT_VIDEO_SECS.set(url, measured ?? null);
    const message = [file,model.id,JSON.stringify(modelOpts),source,measured,duration,resolution].join(' ');
    const near = value => assert.ok(expected===null ? value===null : value!=null && Math.abs(value-expected)<1e-9,
      message + ' quoted ' + value + ', expected ' + expected);
    near(await api.usd(node));
    await api.refresh();
    if (expected===null) assert.ok(display.innerHTML.includes(notice), message+' '+display.innerHTML);
    const fractional = expected!==null && Math.abs(expected*100-Math.round(expected*100))>1e-8;
    if (fractional) assert.ok(display.innerHTML.includes('$'+expected),message);
    if (app) {
      if (fractional) {
        ctx.RUNS_N = 2;
        api.paintRunCost();
        assert.ok(display.innerHTML.includes('$'+2*expected), message);
        assert.ok(display.title.includes('$'+expected+' each'), message);
        ctx.RUNS_N = 1;
      }
      api.showRunPreflight();
      if (expected===null) {
        assert.ok(display.innerHTML.includes(notice), message+' '+display.innerHTML);
        assert.doesNotMatch(display.innerHTML, /This app costs about/, message);
      }
      if (fractional) assert.ok(display.innerHTML.includes('$'+expected), message);
    } else {
      const total = api.workflowCost();
      near(total.priced ? total.usd : null);
      assert.equal(total.videoNotice, expected===null ? notice : '', message);
      if (label) assert.match(api.livePrice('video', fields, ctx.NODE_TYPES[type].modelFilter, node), label, message);
    }
    assert.equal(JSON.stringify(fields),saved,message+' changed saved fields');
  }
  await check('video-extend',5,5,0.95);
  await check('video-extend',5,10,1.615,{label:/1\.615/});
  if (!app) {
    // Completed results are free to keep. The Rerun button quotes the whole graph.
    let rerun;
    ctx.runPlan = ()=>({complete:true, buy:[], hasResults:true});
    ctx.refreshRerun = (_plan, amount)=> { rerun = amount; };
    api.refresh();
    assert.match(display.innerHTML, /Up to date/);
    assert.match(rerun, /\$1\.615/);
    delete ctx.runPlan;
    delete ctx.refreshRerun;
  }
  await check('video-extend',5,30,4.75);
  await check('video-extend',5,10,3.23,{resolution:'1080p'});
  await check('video-extend',5,6,1.90,{measured:13.2});
  await check('video-extend',31,4,6.46,{resolution:'1080p'});
  await check('auto',5,10,1.615,{task:'extend'});
  await check('video-edit',2.8,20,0.76);
  await check('auto',6.1,5,1.33);
  await check('motion-control',4.1,15,0.95);
  await check('video-edit',5,30,2.28,{resolution:'1080p',measured:5.1});
  await check('video-edit',null,5,null,{label:/0\.76.*Video duration needed/});
  await check('video-edit',null,5,null,{resolution:'1080p',label:/1\.52.*Video duration needed/});
  for (const seconds of [null,undefined,0,-1,'5 seconds',Infinity,true,[5],{}]) await check('video-extend',seconds,10,null);
  await check('auto',null,5,0.80,{type:'tvideo'});
  await check('text-to-video',null,5,1.60,{resolution:'1080p',type:'tvideo'});
  // A new selection changes both the producer and the cost of extending its clip.
  const pick = {id:'pick',type:'choice',fields:{options:'5\n15\n8',selected:'5'}};
  const clip = {id:'clip',type:'tvideo',fields:{model:model.id,duration:'5',resolution:'720p'}};
  const job = {id:'job',type:'vedit',fields:{...clip.fields,duration:'10',modelOpts:{mode:'video-extend'}}};
  graph.nodes = [pick,clip,job];
  graph.links = [
    {from:{node:'pick',port:'text'},to:{node:'clip',port:'duration'}},
    {from:{node:'clip',port:'video'},to:{node:'job',port:'video'}},
  ];
  for (const [seconds,extension,total] of [['5',1.615,2.415],['15',2.375,4.775],['8',1.71,2.99]]) {
    pick.fields.selected = seconds;
    assert.ok(Math.abs(await api.usd(job)-extension)<1e-9,file+' extension at '+seconds+'s');
    await api.refresh();
    assert.ok(display.innerHTML.includes('$'+total),file+' total at '+seconds+'s is '+display.innerHTML);
    if (!app) assert.ok(api.livePrice('video',job.fields,'v2v',job).includes('$'+extension));
    assert.equal(clip.fields.duration,'5');
  }
  if (!app) {
    // Keep the measured length while Run can reuse the clip. A changed
    // selection leaves its old result on the card, but will make a new clip.
    clip.out = {video:'blob:previous'};
    api.INPUT_VIDEO_SECS.set(clip.out.video, 12);
    ctx.currentResult = n=> n===clip && pick.fields.selected==='8';
    assert.ok(Math.abs(api.usd(job)-2.09)<1e-9);
    pick.fields.selected='5';
    assert.ok(Math.abs(api.usd(job)-1.615)<1e-9, 'stale video overrode the new duration');
    delete ctx.currentResult;
  }
  model = {...flash, id:'bytedance/seedance-2.6', pricing:pricing('bytedance/seedance-2.6')};
  await check('video-edit',99,5,4.60,{measured:9.1,label:/4\.60/});
  await check('video-extend',5,10,15.64,{resolution:'4k'});
  await check('motion-control',5,10,null,{resolution:'4k',label:/Video price unavailable/,notice:'Video price unavailable'});
  // Other descriptions still follow the older source-plus-output estimate.
  model = {...flash, pricing:{video_extend:{billing:'source plus output', per_second_by_resolution:{'720p':0.2}}}};
  await check('video-extend',5,10,4);

  // Exercise the full quote, including the separate card floor, banner and
  // sign-in preflight. A known but refused clip is different from a missing one.
  const unavailable = { notice:'Video price unavailable', label:/Video price unavailable/ };
  const object = JSON.parse('{"toString":"edit","other":"keep"}');
  const malformed = [object,[object],[[object]]];
  const select = (def, values)=>({ default:def, options:values.map(value=>({value:String(value)})) });
  const seconds = (min,max)=>select('5',Array.from({length:max-min+1},(_,i)=>min+i));
  function use(id, params={}, terms) {
    const defaults = Object.fromEntries(Object.entries(params).map(([k,v])=>[k,v.default]));
    model = {id, params, defaults, supported_parameters:{parameters:params,defaults}, pricing:structuredClone(terms ?? pricing(id))};
  }
  // LTX size-based modes ignore the previous output resolution. Check the card,
  // total and preflight with a measured size that disagrees with the saved hint.
  const input = {unit:'input_video_second'};
  const modes = {
    upscale:{...input,per_second_by_output_resolution:{'1080p':0.08,'4k':0.3,'8k':1.2}},
    reframe:{...input,per_second_by_output_resolution:{'720p':0.1,'1080p':0.2},maximum_seconds:60},
    compositing:{...input,minimum_billable_seconds:1,maximum_seconds:20,
      per_second_by_input_short_side:{up_to_720:0.2,up_to_1080:0.4,up_to_1440:0.8,up_to_2176:1.6}},
    hdr:{...input,per_second_by_input_pixel_count:{up_to_2073600:0.2,up_to_3686400:0.4,up_to_8294400:0.8}},
    'alpha-gen':{...input,per_second_by_input_short_side:{up_to_1080:0.1,up_to_1440:0.25,up_to_2160:1}},
    'layout-to-render':{unit:'output_video_second',minimum_billable_seconds:1,
      per_second_by_output_short_side:{up_to_720:0.15,up_to_1080:0.2,up_to_1920:0.3}}
  };
  use('lightricks/ltx-2.5/upscale',{mode:select('upscale',Object.keys(modes)),reference_image_url:{},
    resolution:select('1080p',['720p','1080p','4k','8k'])},{...modes.upscale,modes});
  const sourceSize = {width:1280,height:720}, measuredSize = {width:1440,height:2560};
  await check('upscale',3.1,9,0.248,{resolution:'bad',label:/0\.248/});
  await check('upscale',3.1,9,3.72,{resolution:'',modelOpts:{mode:'upscale',resolution:'8k'}});
  await check('upscale',3.1,9,null,{...unavailable,resolution:'',modelOpts:{mode:'upscale',resolution:'bad'}});
  await check('reframe',3.1,9,0.31);
  await check('reframe',3.1,9,null,{...unavailable,resolution:'4k'});
  await check('reframe',60.01,9,null,unavailable);
  await check('compositing',5,9,3.2,{sourceSize,measuredSize,measured:3.1,label:/3\.20/});
  await check('compositing',3.1,9,0.8,{sourceSize:{width:4096,height:720}});
  await check('compositing',3.1,9,6.4);
  await check('compositing',20.01,9,null,unavailable);
  await check('compositing',null,9,null);
  await check('hdr',3.1,9,1.24,{sourceSize,measuredSize});
  await check('hdr',3.1,9,null,{...unavailable,measuredSize:{width:3841,height:2160}});
  await check('alpha-gen',3.1,9,0.775,{sourceSize,measuredSize,label:/0\.775/});
  await check('layout-to-render',3.1,9,1.2,{sourceSize,extraPorts:['look']});
  await check('bad',3.1,9,null,unavailable);
  use('lightricks/ltx-2.5/shot-edit',{keyframes:{type:'array'}},{...input,minimum_billable_seconds:1,
    per_second_by_input_short_side:{up_to_720:0.12,up_to_1080:0.17}});
  await check(undefined,3.1,9,0.48,{sourceSize,extraPorts:['keyframe']});
  await check(undefined,3.1,9,0.68);
  await check(undefined,3.1,9,null,{...unavailable,measuredSize:{width:1921,height:720}});
  const resolution = select('720p',['720p','1080p']);
  // The ordinary video port supplies one reference clip. The catalog
  // permits reference pictures alongside it, but lists no extra video port.
  for (const fast of [false,true]) {
    const mode = 'reference-to-video';
    use('bytedance/seedance-2.6'+(fast ? '-flash' : ''), {duration:seconds(4,30),resolution,
      mode:select('auto',['auto','text-to-video','image-to-video',mode,'video-edit','video-extend'])});
    await check(mode,5,5,fast ? 1.425 : 3.45,{measured:9.1,label:fast ? /1\.425/ : /3\.45/});
    await check(mode,1,5,fast ? 0.855 : 2.07);
    await check(mode,5,10,fast ? 1.615 : 3.91);
    await check(mode,5.1,5,fast ? 2.09 : 6.325,{resolution:'1080p'});
    await check(mode,30,5,fast ? 3.325 : 8.05);
    await check(mode,30.01,5,null,unavailable);
    await check(mode,null,5,null,{label:fast ? /0\.855.*Video duration needed/ : /2\.07.*Video duration needed/});
    await check(mode,undefined,5,null);
    await check(mode,null,5,fast ? 0.80 : 1.90,{type:'tvideo',extraPorts:['ref1']});
    await check(mode,10,5,fast ? 1.425 : 3.45,{extraPorts:['ref1']});
    for (const extraPorts of [['video'],['refvideo'],['refvideo1','refvideo2']])
      await check(mode,10,5,null,{...unavailable,extraPorts});
    for (const key of ['reference_videos','reference_video_urls','referenceVideos']) {
      for (const value of [['https://example.org/extra.mp4'],'[1]',{toString:'[]'}])
        await check(mode,10,5,null,{...unavailable,modelOpts:{mode,[key]:value}});
      for (const value of [null,[], ' ', ' [ ] '])
        await check(mode,10,5,fast ? 1.425 : 3.45,{modelOpts:{mode,[key]:value}});
    }
    delete model.pricing.with_video_reference.per_second_by_resolution['1080p'];
    await check(mode,5,5,null,{...unavailable,resolution:'1080p'});
  }
  for (const fast of ['', 'fast-']) {
    use('bytedance-seedance-2-0-'+fast+'video-edit-turbo', {duration:seconds(4,15),resolution});
    await check(undefined,9.1,5,fast ? 1.275 : 1.425);
    await check(undefined,1,10,fast ? 1.18 : 1.30,{resolution:'1080p'});
    await check(undefined,null,10,null);
    delete model.pricing.minimum_per_second_by_resolution['1080p'];
    await check(undefined,5,10,null,{...unavailable,resolution:'1080p'});
  }
  use('bytedance-seedance-2-0-mini-video-edit', {
    duration:seconds(5,12), resolution, variant:select('standard',['standard','turbo'])
  });
  if (!app) assert.equal(api.pickerRowPrice(model),'≥$0.525/clip');
  await check(undefined,0.6,5,0.525);
  await check(undefined,0.6,5,0.57,{variant:'turbo'});
  await check(undefined,9.1,5,2.8125,{resolution:'1080p',label:/2\.8125/});
  await check(undefined,9.1,16,2.8125,{resolution:'1080p'}); // fits the listed default
  await check(undefined,null,5,null,{label:/0\.525.*Video duration needed/});
  for (const variant of ['missing',['turbo'],...malformed]) await check(undefined,5,5,null,{...unavailable,variant});
  delete model.pricing.turbo_per_second_by_resolution['720p'];
  await check(undefined,5,5,null,{...unavailable,variant:'turbo'});

  // Standard and Turbo bill the measured input plus the requested output.
  // No source minimum or rounding rule is listed for these edits.
  for (const turbo of [false,true]) {
    use('bytedance/seedance-2.5'+(turbo ? '-turbo' : ''),{
      duration:seconds(4,30), resolution:turbo ? resolution : select('720p',['480p','720p','1080p','4k'])
    });
    if (!app) assert.equal(api.pickerRowPrice(model),turbo ? '≥$0.65/clip' : '≥$1.10/clip');
    await check(undefined,10,5,turbo ? 1.95 : 3.30);
    await check('auto',4,5,turbo ? 1.17 : 1.98,{task:'edit'});
    await check('video-edit',10,5,turbo ? 1.313 : 2.222,{measured:5.1,label:turbo ? /1\.313/ : /2\.222/});
    await check('video-edit',0.5,10,turbo ? 1.47 : 5.775,{resolution:'1080p'});
    await check('auto',null,5,null,{label:turbo ? /0\.65.*Video duration needed/ : /1\.10.*Video duration needed/});
    for (const clip of [undefined,0,-1,[5],true]) await check('video-edit',clip,10,null);
    for (const job of ['video-extend','generate',['video-edit'],false,0,...malformed]) {
      await check(job,10,5,null,unavailable);
      await check('auto',10,5,null,{...unavailable,task:job});
    }
    // Bad JSON in an unrelated selector leaves the real operation in effect.
    for (const generation_mode of malformed) await check(undefined,10,5,turbo ? 1.95 : 3.30,{
      modelOpts:{generation_mode,task:'edit'},label:turbo ? /1\.95/ : /3\.30/
    });
    await check('auto',null,5,turbo ? 1 : 1.8,{type:'tvideo'});
    await check('text-to-video',null,5,turbo ? 1 : 1.8,{type:'tvideo'});
    delete model.pricing.video_edit_per_second_by_resolution['1080p'];
    await check('video-edit',10,5,null,{...unavailable,resolution:'1080p'});
    delete model.pricing.video_edit_per_second_by_resolution;
    await check('video-edit',10,5,null,unavailable);
    model.pricing.video_edit = {per_second_by_resolution:{'720p':0.5}};
    await check('video-edit',10,5,5); // legacy nested rates still have their own rule

    // The editor removes settings a model doesn't take before sending.
    // The player keeps a saved Turbo mode. Never price it as an extension.
    use(model.id, {
      duration:seconds(4,30), resolution,
      task:{type:'string',...select(undefined,turbo ? ['generate','edit'] : ['generate','edit','extend'])},
      ...(!turbo && {mode:{type:'select',...select('auto',['auto','text-to-video','image-to-video','video-edit','video-extend'])}})
    });
    const saved = {mode:'video-extend'};
    if (!app) api.pruneModelOpts(saved,'vedit',model.id);
    const auto = turbo && !app;
    assert.equal(saved.mode,auto ? undefined : 'video-extend');
    await check(saved.mode,10,5,auto ? 1.95 : null,auto ? {label:/1\.95/} : unavailable);
    await check('video-extend',null,5,null,unavailable);
    // If an output hasn't been fitted to a list, enforce the billing bounds.
    delete model.params.duration.options;
    for (const duration of [3,5.5,31]) await check('video-edit',10,duration,null,unavailable);
  }

  use('bytedance/seedance-2.5-flash',{ duration:seconds(4,30),resolution:select('720p',['480p','720p']) });
  if (!app) assert.equal(api.pickerRowPrice(model),'≥$1.20/clip');
  await check('auto',9,5,2.7);
  await check('auto',null,5,1.2,{type:'tvideo'});
  await check('auto',1,10,2.55,{task:'extend'});
  await check('video-extend',1,10,1.275,{resolution:'480p'});
  await check('video-extend',12,5,2.55);
  await check('video-extend',null,10,null,{label:/2\.55.*Video duration needed/});
  await check('motion-control',4,10,0.6,{resolution:'480p'});
  for (const mode of ['video-edit','motion-control','video-extend']) {
    await check(mode,5,10,null,{...unavailable,measured:4.1});
    await check(mode,31,10,null,unavailable);
    await check(mode,null,10,null);
    if (mode!=='video-extend') await check(mode,3,10,null,unavailable);
  }
  // These rows bill the measured source and ignore an output length left
  // over from a previous model. A real measurement supersedes the hint.
  const bounds = (minimum_billable_duration, maximum_billable_duration)=>({minimum_billable_duration,maximum_billable_duration});
  use('grok-imagine-video-edit',{resolution:select('480p',['480p','720p'])},{
    ...bounds(1,8),base_price_per_second:0.065,resolution_multipliers:{'480p':1,'720p':1}
  });
  await check(undefined,5,3,0.455,{measured:6.25,label:/0\.455/});
  await check(undefined,30,3,0.52);
  await check(undefined,null,3,null);
  delete model.pricing.resolution_multipliers['720p'];
  await check(undefined,5,3,null,unavailable);

  use('pruna-ai/p-video/edit',{draft:{type:'boolean',default:false}},{...bounds(1,15),draft_per_second:0.025,full_per_second:0.045});
  await check(undefined,5,3,0.315,{measured:6.25});
  await check(undefined,5,3,0.175,{measured:6.25,modelOpts:{draft:true}});
  await check(undefined,15.1,3,null,unavailable);
  use('video-music-remover',{}, {...bounds(3,600),per_second:0.002});
  await check(undefined,6,3,0.014,{measured:6.25});
  await check(undefined,601,3,1.2);
  for (const [id,lo,hi,rate] of [
    ['seedvr2-video-upscaler',3,600,0.02], ['pruna-ai/p-video/animate',1,20,0.03], ['pixverse/motion-control/mimic',1,30,0.12]
  ]) {
    use(id,{resolution:select('720p',['720p'])},{...bounds(lo,hi),per_second_by_resolution:{'720p':rate}});
    if (!app) assert.equal(api.pickerRowPrice(model),'≥$'+(lo*rate).toFixed(2)+'/clip');
    await check(undefined,5,3,7*rate,{measured:6.25});
    await check(undefined,null,3,null);
    if (id.endsWith('/mimic')) {
      await check(undefined,0.9,3,null,unavailable);
      await check(undefined,30.1,3,null,unavailable);
    } else await check(undefined,hi+1,3,hi*rate);
  }
  use('openjutsu',{resolution:select('768p',['480p','768p'])},{
    ...bounds(3,15),unit:'per_verified_source_second_plus_image',per_image:0.01,per_second_by_resolution:{'480p':0.075,'768p':0.1}
  });
  const images = ['https://example.invalid/a.png','https://example.invalid/b.png'];
  await check(undefined,5,3,0.92,{measured:8.1,modelOpts:{images}});
  await check(undefined,5,3,0.91,{measured:8.1,modelOpts:{images},extraPorts:['image']});
  await check(undefined,5,3,0.695,{measured:8.1,resolution:'',modelOpts:{images,resolution:'480p'}});
  await check(undefined,5,3,null,{...unavailable,resolution:'',modelOpts:{images,resolution:'8k'}});
  await check(undefined,5,3,0.52,{resolution:'',modelOpts:{images,resolution:['480p']}});
  await check(undefined,5,3,0.395,{resolution:' 0 ',modelOpts:{images,resolution:'480p'}});
  await check(undefined,5,3,0.52,{resolution:'8k',modelOpts:{images,resolution:'480p'}});
  await check(undefined,5,3,null,{...unavailable,modelOpts:{images:[{}]}});
  await check(undefined,5,3,0.675,{measured:8.1,resolution:'480p',modelOpts:{swap_type:'object'}});
  use('black-forest-labs/flux-3/video-upscale',{creativity:select('1',['1','0'])},{
    ...bounds(1,20),per_second_by_mode_and_resolution:{
      precise:{'1080p':0.084,'2k':0.15,'4k':0.33},creative:{'1080p':0.12,'2k':0.21,'4k':0.474}
    }
  });
  await check(undefined,5,3,4.266,{measured:8.1,resolution:'1080p'});
  await check(undefined,5,3,2.97,{measured:8.1,modelOpts:{creativity:'0'}});
  await check(undefined,20.1,3,null,unavailable);
  delete model.pricing.per_second_by_mode_and_resolution.creative['4k'];
  await check(undefined,5,3,null,unavailable);

  for (const [id,rate] of [['3d-to-video',0.04],['video-background-remover-pro',0.04],['depth-pro-2/video',0.01],['kandinsky/video-sr-2.0',0.02]]) {
    use(id);
    await check(undefined,0.6,9,3*rate);
    await check(undefined,5,9,10*rate,{measured:9.1});
    await check(undefined,null,9,null);
    if (id.startsWith('kandinsky')) await check(undefined,120.1,9,null,unavailable);
    else await check(undefined,120.1,9,120*rate);
    if (id!=='depth-pro-2/video') await check(undefined,5,9,null,{...unavailable,resolution:'8k'});
  }
  // Topaz bills processing credits by measured source length. The card can
  // show a minimum, but a missing source never has a price in either total.
  function topaz(job, minimum_price, note) {
    const params = {resolution:select('1080p',['720p','1080p','2k','4k','8k'])}, defaults = {resolution:'1080p'};
    model = {id:'topaz/video/'+job, params, defaults, supported_parameters:{parameters:params,defaults},
      pricing:{currency:'USD',unit:'job',minimum_price,note}};
    if (!app) {
      const normalized = api.normVideo(model);
      assert.equal(normalized.price,'');
      assert.equal(normalized.sortUsd,null);
    }
  }
  topaz('bit-depth',0.3,"USD 0.10 per started processing credit. Bill ceil(measured input seconds) × 30 processing frames, divided by 13.0208 at 720p/1080p or 5.9589 at 2K/4K, then round credits up once per job. Minimum USD 0.30 (1-second job at 720p/1080p); maximum 300 seconds.");
  if (!app) assert.equal(api.pickerRowPrice(model),'≥$0.30/clip');
  await check(undefined,300,7,151.10,{resolution:'4k',label:/151\.10/});
  await check(undefined,300,7,0.6,{resolution:'4k',measured:1});
  await check(undefined,1.01,7,0.5,{resolution:'1080p'});
  await check(undefined,null,7,null,{resolution:'4k',label:/≥\$0\.60.*Video duration needed/});
  await check(undefined,300.01,7,null,unavailable);
  await check(undefined,10,7,null,{...unavailable,resolution:'8k'});
  model.pricing.note = model.pricing.note.replace('5.9589','6');
  await check(undefined,10,7,null,{...unavailable,resolution:'4k'});
  topaz('colorize',0.1,"USD 0.10 per started processing credit. Bill ceil(measured input seconds) × 30 processing frames, divided by 518 at 1080p or 129 at 2K/4K, then round credits up once per job. Maximum 15 seconds.");
  await check(undefined,15,7,0.1,{resolution:'1080p'});
  await check(undefined,4.01,7,0.2,{resolution:'2k'});
  await check(undefined,15,7,0.4,{resolution:'4k',label:/0\.40/});
  await check(undefined,15.01,7,null,{...unavailable,resolution:'2k'});
  topaz('upscale-creative',0.1,"USD 0.10 per started processing credit, rounded once per job. Credits depend on actual input frames, dimensions, algorithm and output settings. Input metadata must be measured before billing.");
  await check(undefined,15,7,null,unavailable);

  use('bytedance/dreamactor-v2');
  await check(undefined,0.1,9,0.05);
  await check(undefined,29.1,9,1.5);
  await check(undefined,30.1,9,null,unavailable);
  await check(undefined,null,9,null);
  use('sand-ai/magi-2.5',{duration:{default:5,min:4,max:30}});
  await check('video-edit',9.1,5,1);
  await check('video-edit',0.1,5,0.2);
  await check('video-edit',31,5,3);
  await check('video-extend',9.1,5,0.5);
  await check('video-extend',1.99,5,null,unavailable);
  await check('video-extend',2,3,null,unavailable);
  for (const mode of ['video-edit','video-extend']) await check(mode,null,5,null);

  // Aleph 2's five-second example is not a flat fee. It charges the exact
  // source length and refuses clips outside the listed interval.
  model = {id:'runwayml/aleph-2',params:{},supported_parameters:{parameters:{}},pricing:{
    unit:'USD/source_video_second',price_per_second:0.37,price_per_5_seconds:1.85,
    minimum_billable_duration:2,maximum_billable_duration:30,minimum:0.74,maximum:11.10
  }};
  if (!app) assert.equal(api.pickerRowPrice(model),'≥$0.74/clip');
  await check(undefined,2,9,0.74);
  await check(undefined,2.75,5,1.0175,{label:/1\.0175/});
  await check(undefined,9,5,1.8685,{measured:5.05});
  await check(undefined,30,5,11.1);
  await check(undefined,undefined,5,null,{label:/0\.74.*Video duration needed/});
  for(const length of [1.999,30.001]) await check(undefined,length,5,null,unavailable);
  delete model.pricing.price_per_second;
  await check(undefined,5,5,null,unavailable);

  // MAGIXX bills reference pictures separately from sound and first/last
  // frames. The first picture changes role in reference-to-video.
  const sp = magixx.supported_parameters;
  model = {...structuredClone(magixx),params:sp.parameters,defaults:sp.defaults,t2v:true,mods:magixx.architecture.input_modalities};
  const text = {type:'tvideo'}, image = {type:'ivideo'};
  if (!app) {
    assert.equal(api.pickerRowPrice(model),'≥$0.56/clip');
    const saved = {mode:'video-edit',task:'extend',images:['https://example.org/ref.jpg']};
    api.pruneModelOpts(saved,'vedit',model.id);
    assert.deepEqual(saved,{mode:'video-edit',task:'extend',images:['https://example.org/ref.jpg']},'do not quietly change the job');
  }
  for (const [resolution,rate] of Object.entries({'360p':0.03,'480p':0.04,'540p':0.05,'720p':0.07,'1080p':0.08,'2k':0.11,'4k':0.15})) {
    await check('text-to-video',null,5,5*rate,{...text,resolution});
    await check('video-edit',5.1,19,12*rate,{resolution});
    await check('video-extend',110,30,33*rate,{resolution});
  }
  model.id = 'wavespeed-ai/magixx';
  await check('auto',null,5,0.365,{...text,extraPorts:['ref1','refaudio1']});
  await check('video-edit',5.1,19,0.84);
  model.id = magixx.id;
  await check(undefined,null,5,0.35,{...text,modelOpts:{model:'pixverse-v7'}});
  await check('auto',null,5,0.35,{...image,extraPorts:['endframe']});
  await check('reference-to-video',null,5,0.365,{...image,label:/0\.365/});
  await check('auto',null,5,0.38,{...image,extraPorts:['ref1','refaudio1']});
  await check('auto',null,5,0.365,{...text,extraPorts:['ref1','refaudio1'],label:/0\.365/});
  await check('auto',null,5,0.365,{...text,modelOpts:{referenceImages:['https://example.org/ref.jpg'],generate_audio:false}});
  await check('auto',null,5,0.365,{...text,extraPorts:['ref1'],modelOpts:{reference_images:['a','b']}});
  await check('auto',null,5,0.855,{...text,extraPorts:['ref1'],clips:[[0.4],[9,2.2],[2.3]]});
  await check('auto',null,5,2.45,{...text,clips:[[17],[16]]});
  await check('auto',null,5,2.45,{...text,clips:[[28],[null]]});
  await check('auto',null,5,null,{...text,clips:[[2.1],[null]],label:/0\.70.*Video duration needed/});
  await check('auto',null,5,null,{...text,modelOpts:{reference_videos:['https://example.org/unopened.mp4']}});
  await check('auto',null,5,null,{...text,...unavailable,modelOpts:{reference_videos:[{}]}});
  await check('video-extend',null,5,null,unavailable);
  await check('auto',0.1,30,0.56);
  await check('video-edit',31,5,4.2);
  await check('auto',7,5,0.855,{task:'edit',extraPorts:['ref1'],measured:5.1});
  await check('auto',undefined,10,0.925,{task:'extend',extraPorts:['ref1','refaudio1']});
  await check('video-edit',undefined,10,null,{extraPorts:['ref1'],label:/0\.575.*Video duration needed/});
  await check('video-edit',3,5,null,{...unavailable,clips:[[2]]});
  await check('video-edit',3,5,null,{...unavailable,task:'extend'});
  await check('video-edit',3,5,null,{...unavailable,extraPorts:['refaudio1']});
  await check('video-extend',3,31,null,unavailable);
  await check('auto',null,3,null,{...text,...unavailable});
  delete model.pricing.video_edit_per_second_by_resolution['720p'];
  await check('video-edit',5,5,null,unavailable);
  delete model.pricing.video_extend_read_surcharge_seconds;
  await check('video-extend',5,5,null,unavailable);
  delete model.pricing.reference_image_usd;
  await check('auto',null,5,null,{...text,...unavailable,extraPorts:['ref1']});

  const refs = {type:'tvideo',extraPorts:['refvideo2','refvideo1'],references:{refvideo1:6.1,refvideo2:4.2}};
  const list = {type:'array',max_items:5};
  use('pixverse-v7',{duration:seconds(3,60),resolution,reference_videos:{...list,aliases:['videoUrl']},
    reference_images:list,reference_audios:list});
  await check('reference-to-video',10,5,1.2);
  await check('reference-to-video',null,5,1.28,refs);
  await check('reference-to-video',30,60,7.2);
  await check('reference-to-video',30.1,5,null,unavailable);
  await check(undefined,10,5,null,{...unavailable,modelOpts:{mode:'reference-to-video',provider:'fal'}});
  await check(undefined,null,5,null,{type:'tvideo',modelOpts:{mode:'reference-to-video',videoUrl:'https://example.invalid/saved.mp4'}});
  await check('text-to-video',null,5,0.4,{type:'tvideo'});
  for(const stale of ['wavespeed-ai/magixx',' magixx '])
    await check(undefined,null,5,0.4,{type:'tvideo',modelOpts:{model:stale,provider:'auto'}});
  const fal = {provider:'fal'};
  const tooLong = "🦊".repeat(512)+"x", plain = {type:"tvideo", modelOpts:fal};
  await check(undefined,null,5,null,{...plain,...unavailable,prompt:tooLong});
  await check(undefined,null,5,null,{...plain,...unavailable,promptWire:{fields:{text:tooLong}}});
  await check(undefined,null,5,null,{...plain,...unavailable,modelOpts:{...fal,reference_images:"[]"}});
  await check(undefined,null,5,null,{...plain,...unavailable,extraPorts:["presenter_image"]});
  await check(undefined,null,5,null,{...plain,...unavailable,type:"ivideo",extraPorts:["image","middle1"]});
  await check(undefined,null,5,0.3552,{...plain,prompt:tooLong,promptWire:{fields:{text:"Short"}}});
  await check(undefined,null,5,0.3552,{...plain,prompt:tooLong,promptWire:{type:"llm"}});
  await check(undefined,null,5,0.3552,{...plain,promptWire:{fields:{text:"",optional:true}}});
  await check(undefined,null,5,0.4,{...plain,prompt:tooLong,modelOpts:{provider:"auto"}});
  for (const type of ['tvideo','ivideo']) {
    const image = type==='ivideo', extraPorts = image ? ['image'] : [], mode = image ? 'image-to-video' : 'text-to-video';
    await check(undefined,null,5,0.4,{type,extraPorts,modelOpts:{provider:'auto'}});
    await check(undefined,null,5,0.3552,{type,extraPorts,modelOpts:fal,label:/0\.3552\/clip/});
    await check(undefined,null,3,0.21312,{type,extraPorts,modelOpts:{...fal,mode},label:/0\.21312\/clip/});
  }
  for (const port of ['ref1','refaudio1','refvideo1']) {
    await check(undefined,null,5,null,{...unavailable,type:'tvideo',extraPorts:[port],modelOpts:fal});
  }
  await check(undefined,null,5,null,{...unavailable,type:'ivideo',extraPorts:['image','endframe'],modelOpts:fal});
  const start = 'https://example.invalid/pic.png';
  await check(undefined,null,5,0.3552,{type:'ivideo',extraPorts:['image'],modelOpts:{...fal,imageUrl:start}});
  await check(undefined,null,5,null,{...unavailable,type:'tvideo',modelOpts:{...fal,imageUrl:start,image_url:start}});
  await check(undefined,null,5,null,{...unavailable,type:'tvideo',modelOpts:{...fal,last_image:start}});
  await check(undefined,null,5,0.3552,{type:'tvideo',modelOpts:{provider:' FAL ',mode:' Text-to-Video ',task:' Generate '}});
  await check(undefined,null,5,null,{...unavailable,type:'tvideo',modelOpts:{provider:['fal']}});
  await check(undefined,null,5,null,{...unavailable,type:'tvideo',modelOpts:{...fal,mode:'edit'}});
  await check(undefined,null,5,null,{...unavailable,type:'tvideo',modelOpts:{...fal,mode:'reference-to-video'}});
  await check(undefined,null,5,null,{...unavailable,type:'tvideo',modelOpts:{...fal,images:['https://example.invalid/ref.png']}});
  model.pricing.providers.fal.modes = ['text-to-video'];
  await check(undefined,null,5,null,{...unavailable,type:'ivideo',extraPorts:['image'],modelOpts:fal});
  delete model.pricing.providers.fal.per_second['720p'];
  await check(undefined,null,5,null,{...unavailable,type:'tvideo',modelOpts:fal});
  use('kling-4.0',{duration:select('5',['auto','5','10']),resolution,reference_videos:list});
  await check('video-edit',12,5,1.7578);
  await check('video-edit',12,'auto',2.4816);
  await check('video-edit',12,5,1.8612,{measured:12.1});
  await check('video-extend',undefined,5,0.8635);
  await check('reference-to-video',null,5,1.6544,refs); // round up the sum only once
  await check('reference-to-video',null,5,3.619,{...refs,references:{refvideo1:29,refvideo2:12}});
  await check('reference-to-video',null,5,null,{...refs,references:{refvideo2:undefined}});
  use('kling-o3-4k',{duration:seconds(3,15),source_video_mode:select('video-edit',['video-edit','video-reference'])});
  await check(undefined,11.1,5,5.544);
  await check(undefined,18,5,7.392);
  await check(undefined,0.2,5,1.386);
  await check(undefined,undefined,5,2.31,{modelOpts:{source_video_mode:'video-reference'}});
  await check(undefined,11,5,null,{...unavailable,modelOpts:{source_video_mode:['video-reference']}});
  use('kling-video-o1',{duration:select('5',['5','10'])});
  await check(undefined,11.1,5,1.68);
  await check(undefined,undefined,5,null,{label:/0\.84.*Video duration needed/});
  await check('video-edit',3,10,1.68);
  await check('reference-to-video',11.1,5,0.84);
  use('alibaba/wan-3.0-prime',{duration:seconds(2,30),resolution});
  await check('reference-to-video',9.1,5,2.25);
  await check('reference-to-video',15.1,5,null,unavailable);
  await check('reference-to-video',13.1,17,null,unavailable);
  for(const prime of [false,true]){
    use('alibaba/happy-wan'+(prime ? '/prime' : ''),{duration:seconds(2,45),resolution,
      reference_videos:list,reference_images:list});
    await check('edit',12,5,prime ? 2.688 : 2.4);
    await check('extend',12,5,prime ? 1.708 : 1.7);
    await check('motion-control',12,5,prime ? 2.688 : 2.4,{extraPorts:['ref1']});
    await check('extend',12,5,prime ? 2.044 : 2.1,{extraPorts:['refvideo1']});
    await check('reference-to-video',null,5,prime ? 1.372 : 1.3,{...refs,references:{}});
    await check('edit',1,5,null,unavailable);
    await check('extend',43,5,null,{...unavailable,extraPorts:['refvideo1']});
    await check('extend',undefined,5,null);
  }
}
console.log('✓ Source and output prices, unavailable clips and fractional cents in both pages.');
