#!/usr/bin/env node
// Local motion math, Draw 2D's atlas contract and errors knowable before paying.
// smoke-motion.mjs covers the rendered pixels in the editor, player and saved app.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { readPlan, poseAt, readLayout, frameAt, readTransitionPlan } from "../vendor/motion/plan.mjs";
import { animate, blocked, particlePreview, runMotion, transitionProgress, transitionPreview } from "../vendor/motion/card.mjs";
import { particleScenes, readParticles } from "../vendor/motion/particles.mjs";
import { animationReady, readPicture } from "../vendor/media-tools/media-tools.mjs";
import { loadEngine } from "./play-engine.mjs";

const preset = readPlan("");
assert.equal(preset.effect, "none");
assert.equal(readPlan('{"path":"orbit","effect":"stars"}').effect, "stars");
for (const effect of ["plan", "constructor", "script", ["stars"], 1, null]) assert.throws(()=>readPlan({effect}), /motion plan effect/);
assert.deepEqual(readParticles({}, null, true), {effect:"fireflies",density:"medium",cycles:1,seed:1});
assert.equal(readParticles({}, null, false), null, "existing movies keep their background");
assert.deepEqual(readParticles({seed:0,density:"dense",cycles:"4"}, " Stars ", false), {effect:"stars",density:"dense",seed:0,cycles:4});
assert.equal(readParticles({effect:"plan"}, null, false, "current").effect, "current");
assert.equal(readParticles({effect:"none",seed:99999}, null, false, "stars"), null);
assert.equal(readParticles({effect:"current"}, "fireflies", false, "stars").effect, "fireflies");
for (const [aspect,width,height] of [["16:9",576,324],["9:16",180,320],["1:1",324,324]]) {
  const { size } = particlePreview({aspect,duration:2.5}, "Cherry blossoms");
  assert.deepEqual(size, { width, height, seconds:2.5, fps:24 });
}
assert.throws(()=>particlePreview({duration:0}), /length/);
assert.throws(()=>particlePreview({aspect:"wide"}), /landscape/);
const scenes = Object.entries(particleScenes).map(([id, scene]) => [id, scene.label]);
for (const [id, label] of scenes) {
  const plan = readPlan({path:"orbit", effect:id});
  assert.equal(readParticles({}, null, false, plan.effect).effect, id);
  assert.equal(readParticles({effect:id}, null, true).effect, id);
  assert.equal(readParticles({effect:"none"}, " " + label.toUpperCase() + " ", false).effect, id);
  assert.equal(readParticles({}, label, true).effect, id);
}
for(const effect of ["none", "plan", "toString", ["stars"], false, "https://test.invalid", '{"effect":"stars"}'])
  assert.throws(()=>readParticles({effect}, null, true), /fireflies/);
for(const density of ["lots", ["dense"], false, "constructor"]) assert.throws(()=>readParticles({density},null,true),/light/);
for(const seed of [-1, " ", .2, false, {}, Infinity, "10000"]) assert.throws(()=>readParticles({seed},null,true),/seed/);
for(const cycles of ["0", 1.1, true, [3], 5]) assert.throws(()=>readParticles({cycles},null,true),/loops/);
assert.equal(preset.path, "drift");
assert.deepEqual(readPlan(" Orbit "), readPlan({ path:"orbit" }));
assert.deepEqual(readPlan("\x60\x60\x60json\n{\"trail\":4}\n\x60\x60\x60"), { ...preset, trail:4 });
const points = [[0,20,60], [30,50,25], [45,50,25], [75,80,60]];
const custom = readPlan({ path:"custom", points, tilt:12 });
for (const [time, x, y] of points) assert.deepEqual(poseAt(custom, time/100), { x,y,tilt:12 });
assert.deepEqual(poseAt(custom, .39), { x:50,y:25,tilt:12 }, "repeated positions hold still");
assert.equal(poseAt(readPlan("bounce"), 0).y, 68);
assert.equal(poseAt(readPlan("bounce"), .5).y, 32);
assert.deepEqual(poseAt(readPlan("still"), .25), { x:50, y:50, tilt:0 });
for (const p of ["drift","orbit","bounce","figure8","still",custom]) {
  const plan = { ...readPlan(p), cycles:3 };
  assert.deepEqual(poseAt(plan, 0), poseAt(plan, 1));
  assert.deepEqual(poseAt(plan, 0), poseAt(plan, 1/3));
  for (let i = -8; i <= 96; i++) {
    const sample = poseAt(plan, i/96);
    assert.ok(Object.values(sample).every(Number.isFinite));
    assert.ok(sample.x >= 0 && sample.x <= 100 && sample.y >= 0 && sample.y <= 100);
  }
}
for (const bad of ["[]", "null", "run()", "{", '{"__proto__":1}', '{"points":{}}', "x".repeat(17000),
  {path:"spin"}, {size:0}, {size:"43"}, {x:-1}, {travel:46}, {tilt:Infinity}, {cycles:2.5}, {trail:9}, {points},
  {path:"custom"}, {path:"custom",points:[[10,20,30],[100,20,30]]}, {path:"custom",points:[[0,1,2],[0,2,3]]},
  {path:"custom",points:[[0,1,2],[50,3,105]]}]) assert.throws(()=>readPlan(bad));

for (const type of ["particlemorph", "inktransition"]) {
  const plan = readTransitionPlan(type, "");
  assert.equal(plan.playback,"loop");
  assert.equal(plan.duration,8);
  const partial = readTransitionPlan(type, '{"seed":0,"hold":0}', { seed:"bad", duration:"1.5" });
  assert.deepEqual(partial, {...plan, seed:0, hold:0, duration:1.5});
  for (const count of [24,25,48,135]) {
    const at = (i, playback="loop")=>transitionProgress(i/count, count, {...partial,playback});
    assert.equal(at(0),0);
    assert.equal(at(Math.round(count/2)),1);
    assert.ok(at(count-1)>0, "omit the repeated endpoint");
    assert.equal(at(count),0);
    assert.equal(at(count-1, "once"),1);
    assert.equal(transitionProgress(.02,count,plan),0);
    assert.equal(transitionProgress(.5,count,plan),1);
  }
  for (const bad of [{ playback:"repeat" },{ hold:-1 },{ hold:41 },{ duration:"2" },{ duration:31 },
    { seed:1.5 },{ seed:"42" },{ seed:10000 },{ effect:"stars" },{ script:"x" },"[]","null","{",true])
    assert.throws(()=>readTransitionPlan(type,bad));
  for (const [aspect,w,h] of [["16:9",576,324],["1:1",324,324],["9:16",180,320]])
    assert.deepEqual(transitionPreview({type,fields:{aspect}},{plan:'{"duration":2.5}'}).size,{width:w,height:h,seconds:2.5,fps:24});
}
assert.deepEqual(readTransitionPlan("particlemorph",'{"scatter":0}'),{scatter:0,duration:8,playback:"loop",hold:10,seed:1});
for (const p of [{ direction:"left" },{ scatter:"22" },{ scatter:151 },{ scatter:NaN }]) assert.throws(()=>readTransitionPlan("particlemorph", p));
for (const p of [{ scatter:1 },{ detail:-1 },{ direction:"orbit" },{ detail:151 }]) assert.throws(()=>readTransitionPlan("inktransition", p));
for (const direction of ["right","left","up","down","center"]) assert.equal(readTransitionPlan("inktransition",{direction}).direction,direction);

const cell = [48,32], clips = { flap:{row:0,frames:4,seconds:1}, land:{row:1,frames:2,seconds:.5,loop:false} };
const layout = JSON.stringify({cell,clips}), image = { naturalWidth:192, naturalHeight:64 };
assert.deepEqual([0,.25,.5,.75,1,1.25].map(t=>frameAt(readLayout(layout,"",image),t)), [0,1,2,3,0,1]);
assert.deepEqual([0,.25,.5,.75,1].map(t=>frameAt(readLayout(layout,"land",image),t)), [0,1,1,1,1]);
assert.equal(readLayout(layout,"land").row, 1);
assert.equal(readLayout({ cell, clips: { land:clips.land, flap:clips.flap } }).row, 0, "first row even when clips are reordered");
assert.throws(()=>readLayout(layout,"land",{...image,naturalHeight:32}), /doesn’t fit/);
assert.throws(()=>readLayout(layout,"toString"), /Clip not found/);
assert.throws(()=>readLayout("","land"), /Connect/);
for (const bad of [{frames:33}, {row:-1}, {loop:"false"}, {seconds:0}, {frames:.5}])
  assert.throws(()=>readLayout(JSON.stringify({cell, clips:{fly:{...clips.flap,...bad}}})));

let checked = 0;
const services = { loadMedia:async()=>({media:{animationReady:async()=>{ checked++; }}}), loadPatchling:async()=>({}) };
const node = (type,fields={})=>({id:type,type,fields});
const wire = (from, port, to, inlet)=>({from:{node:from,port},to:{node:to,port:inlet}});
const guard = (nodes,links=[],ids=nodes.map(n=>n.id),deps=services)=>blocked({nodes,links},new Set(ids),deps);
const film = node("animate2d"), art = node("draw2d"), path = wire("choice","text","animate2d","plan");
const sheet = wire("draw2d","sheet","animate2d","image"), rows = wire("draw2d","layout","animate2d","layout");
const step = node("motiondirector",{model:"mock",prompt:"Change the path"});
for (const target of [["inktransition"], ["particlemorph"], ["animate2d"], null, false, "", "bad"]) {
  const director = node("motiondirector",{...step.fields,target});
  const problem = await guard([node("llm"),director],[wire("llm","text",director.id,"prompt")]);
  assert.match(problem?.message ?? "", /Choose Animate 2D/, JSON.stringify(target));
}
for (const target of ["animate2d","particlemorph","inktransition"])
  assert.equal(await guard([node("motiondirector",{...step.fields,target})]),null);
assert.match((await guard([node("motiondirector")])).message,/Describe/);
assert.match((await guard([node("animate2d",{duration:"31"})])).message,/30 seconds/);
assert.match((await guard([film,art],[sheet])).message,/layout output/);
assert.match((await guard([film,art],[rows])).message,/sprite sheet/);
assert.match((await guard([film,art],[wire("draw2d","image",film.id,"image"),rows])).message,/sprite sheet output/);
assert.match((await guard([node("motiondirector",{prompt:"Go"})])).message,/chat model/);
assert.match((await guard([step,node("text",{text:"blob:private"})],[wire("text","text",step.id,"prompt")])).message,/takes text/);
assert.equal(await guard([step,node("text")],[wire("text","text",step.id,"prompt")],[step.id],{
  ...services,leftEmpty:n=>n.type==="text"
}),null,"blank optional input keeps the prompt on the card");
const bridge = { id:"optional", type:"text", fields:{ text:"", optional:true } };
assert.equal(await guard([{...step,fields:{model:"mock"}},bridge,node("text",{text:"Move"})],[
  wire("text","text",bridge.id,"text"),wire(bridge.id,"text",step.id,"prompt")
],[step.id],{...services,leftEmpty:n=>n===bridge}),null,"a wire can fill the optional text before the director runs");
assert.match((await guard([film,node("choice",{options:"drift\nbad",selected:"bad"})],[path])).message,/JSON/);
assert.equal(checked,0);
assert.equal(await guard([node("animate2d",{plan:"{"}),step],[wire(step.id,"text",film.id,"plan")]),null);
assert.equal(await guard([film,art],[sheet,rows]),null);
assert.equal(await guard([node("animate2d",{plan:"{"})],[],[]),null,"a conditional branch can be skipped");
assert.equal(checked,2);
assert.equal(await guard([node("animate2d",{plan:{path:"orbit"}})]),null);
const particles = node("particles",{effect:"invalid"}), choice = node("choice",{options:"current\nstars",selected:"stars"});
const style = wire("choice","text","particles","effect");
assert.equal(await guard([particles, choice],[style]),null,"a choice replaces a stale value");
const blank = node("text",{text:""});
assert.equal(await guard([particles, blank],[wire("text","text","particles","effect")]),null,"a required blank wire resets the effect");
const disabled = node("animate2d",{effect:"none",seed:-1});
const reset = [wire("text","text",film.id,"effect"),wire(step.id,"text",film.id,"plan")];
assert.match((await guard([disabled,blank,step],reset)).message,/seed/,"check a reset before paying for the plan");
assert.equal(await guard([disabled,blank,step],reset,[film.id],{...services,leftEmpty:n=>n===blank}),null,"optional blank keeps None");
assert.match((await guard([particles])).message,/fireflies/);
assert.match((await guard([node("particles",{seed:"-1"}),node("llm")],[wire("llm","text","particles","effect")])).message,/seed/);
assert.match((await guard([node("animate2d",{cycles:"1.5"}),step],[wire(step.id,"text",film.id,"plan")])).message,/loops/);
assert.match((await guard([node("animate2d",{plan:{effect:"stars"},density:"bad"})])).message,/light/);
assert.equal(await guard([node("animate2d",{plan:{effect:"stars"},effect:"none",density:"bad"})]),null);
assert.match((await guard([step,film],[],[step.id,film.id],{...services,loadMedia:async()=>({media:{animationReady}})})).message,/H\.264/);

const morph = node("particlemorph"), ink = node("inktransition");
const paired = (fit, source) => {
  const n = node("transitionimage",{effect:"particlemorph",morphFit:fit});
  return guard([n,art,source],[wire(art.id,"image",n.id,"image2"),wire(source.id,"text",n.id,"morphFit")]);
};
assert.equal(await paired("stretch",node("text",{text:"auto"})),null);
assert.equal(await paired("stretch",node("llm")),null);
assert.match((await paired("auto",node("choice",{options:"auto\nstretch",selected:"stretch"}))).message,/Auto-fit both/);
const reveal = node("transitionimage",{effect:"inktransition",fit:"stretch"});
assert.equal(await guard([reveal,node("text",{text:"contain"})],[wire("text","text",reveal.id,"fit")]),null);
assert.match((await guard([node("transitionimage"),step],[wire(step.id,"text","transitionimage","duration")])).message,/duration|length/i);
assert.equal(await guard([node("transitionimage",{plan:{duration:4}}),step],[wire(step.id,"text","transitionimage","duration")]),null);
assert.equal(await guard([node("transitionimage",{effect:"inktransition"}),step],[wire(step.id,"text","transitionimage","scatter")]),null);
for (const [target,port] of [[morph,"word"],[film,"effect"],[film,"layout"],[film,"clip"],[particles,"effect"]])
  assert.match((await guard([target,step],[wire(step.id,"text",target.id,port)])).message,/to Motion plan/);
assert.equal(await guard([morph,node("llm")],[wire("llm","text",morph.id,"word")]),null);
for (const n of [morph,ink]) {
  const input = wire(step.id,"text",n.id,"plan");
  assert.match((await guard([n, step],[input])).message,/matching animation/);
  const director = {...step,fields:{...step.fields,target:n.type}};
  assert.equal(await guard([{...n,fields:{plan:"{"}},director],[input]),null);
  assert.equal(await guard([{...n,fields:{hold:-1}},director],[input]),null,"a complete plan replaces a hidden setting");
  assert.match((await guard([{...n,fields:{hold:-1}},node("llm")],[wire("llm","text",n.id,"plan")])).message,/hold/);
  assert.match((await guard([director,film],[wire(step.id,"text",film.id,"plan")])).message,/matching animation/);
  assert.match((await guard([n],[],[n.id],{...services,loadMedia:async()=>({media:{animationReady}})})).message,/H\.264/);
}
assert.match((await guard([node("inktransition",{fit:"stretch"})])).message,/Fit picture/);
assert.match((await guard([node("particlemorph",{fit:"stretch"}),art],[wire(art.id,"image",morph.id,"image2")])).message,/Auto-fit both/);
assert.match((await guard([node("particlemorph",{word:"A\nB"})])).message,/one line/);
assert.match((await guard([node("particlemorph",{mode:"gather"}),art],[wire(art.id,"image",morph.id,"image2")])).message,/end image/);
assert.equal(await guard([node("particlemorph",{word:"x".repeat(65)}),art],[wire(art.id,"image",morph.id,"image2")]),null);
assert.equal(await guard([node("inktransition",{detail:-1})],[],[]),null,"a skipped branch needs no setup");

const media = {
  animationReady:async()=>{},
  readPicture:async()=>image,
  animateFrames:async(size,paint,{progress})=>{
    assert.deepEqual(size,{width:720,height:1280,seconds:2,fps:24});
    const calls = [];
    const ctx = { save(){},restore(){},fillRect(){},translate(){},rotate(){},drawImage(...args){calls.push(args);} };
    paint(ctx,.25,.5);
    assert.deepEqual(calls[0].slice(0,5),[image,48,32,48,32],"the last cel holds after landing");
    assert.equal(calls.length,3,"two echoes and the main sprite");
    progress(1);
    return "blob:local";
  }
};
let status;
const render = node("animate2d",{ aspect:"9:16",duration:"2" });
const inp = {image:"art",layout,clip:"land",plan:'{"trail":2}'};
assert.deepEqual(await runMotion(render,inp,{loadMedia:async()=>({media}),progress:s=>{status=s;}}),{video:"blob:local"});
assert.equal(status,"100%");
// The movie cache must distinguish a picture overlay from the complete
// landscape. The foreground never goes into a standalone background movie.
async function recipe(type, fields = {}, inputs = {}) {
  let key;
  const mock = {...media, animateFrames: async (size, draw, {recipe, pictures})=>{
    key = { ...recipe, pictures:pictures.length };
    return "blob:backdrop";
  }};
  const out = await runMotion(node(type,fields), inputs, {loadMedia:async()=>({media:mock})});
  assert.deepEqual(out,{video:"blob:backdrop"});
  return key;
}
const dusk = await recipe("particles");
const startOnly = await recipe(morph.type,{}, {image:"art"});
const endOnly = await recipe(morph.type,{}, {image2:"art"});
assert.notDeepEqual(startOnly,endOnly,"a single picture in opposite slots can't reuse a file");
assert.notDeepEqual(startOnly,await recipe(ink.type,{}, {image:"art"}));
assert.equal(endOnly.pictures,1);
assert.equal(endOnly.word,undefined);
const photos = {image:"start", image2:"end"};
const original = await recipe(morph.type, {}, photos);
assert.equal(original.fit,"original","saved morphs keep their framing");
assert.deepEqual(original,await recipe(morph.type,{fit:"original"},photos));
assert.notDeepEqual(original,await recipe(morph.type,{fit:"auto"},photos),"changing the fit invalidates the movie cache");
assert.deepEqual(startOnly,await recipe(morph.type,{fit:"auto"},{image:"art"}),"word morphs keep their framing");
for(const [playback,frame] of [["loop",13],["once",24]]){
  const {endPhase} = transitionPreview(node("particlemorph",{duration:25/24,hold:0,playback}));
  assert.equal(endPhase,frame/25);
  assert.equal(transitionProgress(endPhase,25,{playback,hold:0}),1);
}
assert.equal(transitionPreview(node("particlemorph",{mode:"scatter"})).endPhase,null);
assert.equal(startOnly.word,"BLOOM");
assert.equal((await recipe(morph.type,{word:"A"},{word:"B"})).word,"B");
assert.equal((await recipe(morph.type,{scatter:0},{plan:'{"scatter":100}'})).scatter,100);
assert.equal((await recipe(ink.type,{seed:"0"},{image:"first",image2:"last"})).pictures,2);
await assert.rejects(animate(ink,{plan:'{"direction":"diagonal"}'},{media}),/ink direction/);
await assert.rejects(animate(morph,{image:"src"},{media,signal:AbortSignal.abort()}), /Abort/);
assert.equal(dusk.plan,null);
assert.equal(dusk.sea,false);
assert.equal(dusk.overlay,false);
assert.equal(dusk.particles.effect,"fireflies");
const over = await recipe("particles",{effect:"fireflies"}, {effect:"stars",background:"picture"});
assert.equal(over.overlay,true);
assert.equal(over.pictures,1);
assert.equal(over.particles.effect,"stars");
const orbit = {plan:'{"path":"orbit","effect":"stars"}'};
assert.equal((await recipe("animate2d",{},orbit)).particles.effect,"stars");
assert.equal((await recipe("animate2d",{effect:"none"},orbit)).sea,true);
assert.equal((await recipe("animate2d",{effect:"current"},orbit)).particles.effect,"current");
assert.equal((await recipe("animate2d",{effect:"none"},{...orbit,effect:"fireflies"})).particles.effect,"fireflies");
for(const backdrop of ["sea","solid","auto"]){
  const clip = await recipe("animate2d",{backdrop},{...orbit,image:"cutout"});
  assert.equal(clip.overlay,backdrop!=="auto");
  assert.equal(clip.sea,backdrop==="sea");
  assert.equal(clip.plan.path,"orbit");
}
await assert.rejects(animate(render,inp,{media,signal:AbortSignal.abort()}), /Abort/);
await assert.rejects(animate(render,{image:"art",drawSheet:true},{media}), /layout output/);
const stop = new AbortController();
const hanging = readPicture("https://test.invalid/art",()=>new Promise(()=>{}),stop.signal);
stop.abort();
await assert.rejects(hanging,/Abort/);

const app = loadEngine();
const withEnd = app.materialize({v:1, nodes:[morph,art], links:[wire(art.id,"image",morph.id,"image2")]});
const framing = app.deriveSettings(withEnd).find(s=>s.nodeId===morph.id && s.field==="morphFit");
assert.equal(framing.def,"original");
assert.deepEqual(Array.from(framing.options,o=>o[0]),["auto","original"]);
for (const [card,fit,key,unused] of [[morph,"auto","morphFit","fit"],[ink,"contain","fit","morphFit"]]) {
  const legacy = { ...card, fields:{ fit } };
  const graph = app.materialize({v:1, nodes:[legacy,art], links:[wire(art.id,"image",card.id,"image2")]});
  const film = graph.nodes.find(n=>n.id===card.id);
  assert.equal(film.type,"transitionimage");
  assert.equal(film.fields.effect,card.type);
  assert.equal(film.name,card===morph ? "Particle morph" : "Ink transition");
  assert.equal(film.fields[key],fit);
  assert.equal(film.fields[unused],undefined);
  assert.equal(app.deriveSettings(graph).find(s=>s.nodeId===card.id && s.field===key).node.fields[key],fit);
  assert.deepEqual(legacy.fields,{fit});
  const source = {id:"framing", type:"text", fields:{text:fit}};
  const link = wire(source.id,"text",card.id,"fit");
  const wired = app.materialize({v:1, nodes:[source,legacy,art], links:[link,wire(art.id,"image",card.id,"image2")]});
  assert.equal(wired.links[0].to.port,key);
  assert.equal(link.to.port,"fit");
  assert.ok(!app.deriveSettings(wired).some(s=>s.nodeId===card.id && s.field===key));
}
for (const type of ["particles", "animate2d"]) {
  const single = app.materialize({v:1, nodes:[{id:"film", type, fields:{}}], links:[]});
  const settings = app.deriveSettings(single).find(s=>s.field==="effect");
  const options = Array.from(settings.options, pair=>[...pair]);
  assert.deepEqual(options, type==="particles" ? scenes : [["plan","From plan"],["none","None"],...scenes]);
}
for (const name of ["moon-jelly","direct-a-sprite","particle-backdrop","particle-morph","ink-transition","transition-video"]) {
  const saved = JSON.parse(readFileSync(new URL("../examples/motion/"+name+".noodle-graph.json",import.meta.url)));
  const graph = app.materialize(saved);
  assert.ok(graph.nodes.every(n=>!n.unknown));
  assert.equal(app.runRequirements(graph).models,name==="direct-a-sprite");
  assert.equal(await blocked(saved,new Set(saved.nodes.map(n=>n.id)),services),null);
  assert.ok(!app.deriveSettings(graph).some(s=>s.field==="path"),"the plan wire replaces the path menu");
  if (name==="particle-morph" || name==="ink-transition") {
    assert.equal(app.runRequirements(graph).local,true);
    const options = app.deriveSettings(graph).filter(s=>s.nodeId==="film").map(s=>s.field);
    assert.ok(options.includes(name==="particle-morph" ? "scatter" : "direction"));
    const effect = app.deriveSettings(graph).find(s=>s.nodeId==="film" && s.field==="effect");
    assert.deepEqual(Array.from(effect.options,p=>p[0]),["particlemorph","inktransition"]);
    assert.equal(effect.node.fields.effect, name.replace("-",""));
    assert.ok(options.includes("playback") && options.includes("hold"));
    assert.equal(options.includes("word"), name==="ink-transition", "Only the optional end picture can be replaced by a word after switching effects");
  }
  if(name==="transition-video"){
    const guide = readFileSync(new URL("../guide/graph-format.html",import.meta.url),"utf8");
    const packed = guide.match(/id="transition-demo" href="\/#g=([\w-]+)"/);
    assert.ok(packed, "Open the five-second example");
    assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(packed[1],"base64url"))), saved);
    const updates = JSON.parse(readFileSync(new URL("../updates.json",import.meta.url),"utf8"));
    const entry = updates.find(item=>item.media?.src==="updates-media/transition-controls.mp4");
    assert.equal(entry?.workflow, "https://nanoodle.com/#g=" + packed[1], "Updates opens the tested five-second workflow");
    const effects = app.deriveSettings(graph).filter(s=>s.field==="effect");
    assert.deepEqual(Array.from(effects,s=>s.node.fields.effect),["particlemorph","inktransition","crossfade"]);
    assert.deepEqual(Array.from(effects.find(s=>s.nodeId==="film").options,p=>p[0]),["crossfade","wipeleft","wiperight","wipeup","wipedown"]);
    assert.deepEqual(saved.links.map(l=>[l.from.node,l.from.port,l.to.node,l.to.port]),
      [["intro","video","film","video"],["scene","video","film","video2"]]);
  }
  if(name==="particle-backdrop"){
    const choices = saved.nodes.find(n=>n.id==="scene").fields.options.split("\n");
    assert.deepEqual(choices, scenes.map(([,label]) => label));
    assert.deepEqual([...app.deriveSettings(graph)].map(s=>s.field),["density","cycles","seed","aspect","duration"]);
    assert.equal(app.runRequirements(graph).local,true);
  }
}
console.log("✓ Motion paths, sprite timing, particle settings, preflight, cancellation and sample wiring");
