#!/usr/bin/env node
// Offline excerpts of GET https://api.nano-gpt.com/api/v1/video-models, 2026-12-30.
// Keep the editor's card and Run total in step with the downloaded app.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { videoBlock } from './sync-video-reference.mjs';
import { videoRuleConstants } from './lib/editor-vm.mjs';

const tiers = JSON.parse(readFileSync(new URL('./pricing-fixtures.json',import.meta.url))).videoTiers;
const pricing = id => tiers.find(m=>m.id===id).pricing;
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
  const chip = app ? '' : src.slice(src.indexOf('function livePrice('), src.indexOf('function costsMore('));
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
    graph, STATE:{graph}, COST:{}, RUNS_N:1, EMBEDDED:false, injectPreflightStyles(){}, picker:{kind:'video',filter:'v2v'},
    byId:id=>graph.nodes.find(n=>n.id===id), $:()=>display, ensureRunCostEl:()=>display,
    graphHasGifImageNodes:()=>false, graphHasGifImageNodesPlay:()=>false,
    inDemoRun:()=>false, refreshDemoGhosts(){}, fmtUsd:v=>'$'+v.toFixed(2), esc:s=>s,
    NODE_TYPES:{vedit:kind,tvideo:{...kind,modelFilter:'t2v'}},
    SETTING_MODEL_KIND:{vedit:'video',tvideo:'video'},
    selOpts:()=>[], DIM_NODES:{tvideo:true}, dimDefs:()=>[{f:'duration',known:true,options:lengths}],
    settingKitPlay:()=>({known:true,base:()=>[{port:'duration',time:true,options:lengths}]}),
    catItem:k=>k==='video' ? model : null, rawCatItem:()=>model, videoEntry:()=>model, t:s=>s,
  };
  graph.byId = ctx.byId;
  const api = runInNewContext(videoRuleConstants + block + chip + surfaces + (app ? '\n;({INPUT_VIDEO_SECS, videoSourceJob, usd:nodeUnitUsdPlay, refresh:refreshRunCost, showRunPreflight, paintRunCost})'
    : '\n;({INPUT_VIDEO_SECS, videoSourceJob, usd:nodeUnitUsd, livePrice, workflowCost, refresh:refreshRunEstimate, pickerRowPrice})'), ctx);
  for (const modelOpts of [{mode:['video-extend']}, {mode:'auto',task:['edit']}, {mode:{toString:'video-edit'}}]) {
    assert.equal(api.videoSourceJob(flash.pricing, {modelOpts}), null, file+' invalid job');
  }
  if (!app) assert.equal(api.pickerRowPrice(flash),'≥$0.76/clip');
  async function check(mode, source, duration, expected, options={}) {
    const { resolution='720p', measured, task, type='vedit', label, notice='Video duration needed' } = options;
    const fields = { model:model.id, prompt:'A ferry', resolution, duration:String(duration), modelOpts:{mode,task} };
    const node = {id:'job',type,fields}, url = 'https://example.org/clip.mp4';
    const clip = {id:'clip',type:'vupload', fields:{video:url,duration:source}};
    graph.nodes = source===null ? [node] : [clip,node];
    graph.links = source===null ? [] : [{from:{node:clip.id,port:'video'},to:{node:node.id,port:'video'}}];
    api.INPUT_VIDEO_SECS.set(url, measured ?? null);
    const message = [file,mode,task,source,measured,duration,resolution].join(' ');
    const near = value => assert.ok(expected===null ? value===null : value!=null && Math.abs(value-expected)<1e-9,
      message + ' quoted ' + value + ', expected ' + expected);
    near(await api.usd(node));
    await api.refresh();
    if (expected===null) assert.ok(display.innerHTML.includes(notice), message+' '+display.innerHTML);
    if (expected===1.615) assert.match(display.innerHTML,/1\.615/,message);
    if (app) {
      if (expected===1.615) {
        ctx.RUNS_N = 2;
        api.paintRunCost();
        assert.match(display.innerHTML, /\$3\.23/, message);
        assert.match(display.title, /\$1\.615 each/, message);
        ctx.RUNS_N = 1;
      }
      api.showRunPreflight();
      if (expected===null) {
        assert.ok(display.innerHTML.includes(notice), message+' '+display.innerHTML);
        assert.doesNotMatch(display.innerHTML, /This app costs about/, message);
      }
      if (expected===1.615) assert.match(display.innerHTML, /\$1\.615/, message);
    } else {
      const total = api.workflowCost();
      near(total.priced ? total.usd : null);
      assert.equal(total.videoNotice, expected===null ? notice : '', message);
      if (label) assert.match(api.livePrice('video', fields, ctx.NODE_TYPES[type].modelFilter, node), label, message);
    }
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
}
console.log('✓ Source and output seconds on Seedance edits and extensions in both pages.');
