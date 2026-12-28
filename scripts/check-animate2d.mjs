#!/usr/bin/env node
// Animate 2D uses the same partial plan in preflight, the card and the MP4.
import assert from "node:assert/strict";
import { readPlan, resolvePlan } from "../vendor/motion/plan.mjs";
import { animate, animatePreview, blocked } from "../vendor/motion/card.mjs";
import { loadEngine } from "./play-engine.mjs";

const fields = Object.freeze({ path:"orbit", size:"39", travel:"12.5", cycles:"4", plan:'{"size":65}' });
const movie = { id:"film", type:"animate2d", fields };
const expected = { ...readPlan("orbit"), size:65, travel:12.5 };
for (const raw of [fields.plan, {size:65}, '```json\n{"size":65}\n```']) {
  assert.deepEqual(resolvePlan(raw, fields), { plan:expected, overrides:["size"] });
}
assert.equal(expected.cycles, 1, "particle loops must not drive path cycles");
assert.deepEqual(readPlan(" Bounce ", fields), { ...expected, path:"bounce", size:39 });
assert.deepEqual(readPlan(" ", fields), { ...expected, size:39 });
assert.deepEqual(readPlan({travel:0, size:14}, fields), { ...expected, travel:0, size:14 });
assert.deepEqual(readPlan({}, { path:" Orbit ", size:"", travel:"0" }), { ...readPlan("orbit"), travel:0 });
assert.equal(readPlan({path:"custom", points:[[0,20,70],[50,40,90]]}, fields).path, "custom");
assert.deepEqual(readPlan(fields.plan, { ...fields, size:-1 }), expected, "an override replaces a bad saved size");
for (const invalid of [{size:0},{travel:" "},{size:true},{travel:46},{size:101},{path:"climb"}])
  assert.throws(()=>readPlan({}, invalid));
assert.throws(()=>readPlan({size:"65"}, fields), /Set size/, "JSON numbers remain strict");

const kit = { loadMedia:async()=>({media:{animationReady:async()=>{}}}) };
const wire = { from:{node:"source",port:"text"}, to:{node:movie.id,port:"plan"} };
const guard = (f, type, input={})=>blocked({
  nodes:[{...movie, fields:f}, {id:"source", type, fields:input}], links:[wire]
}, new Set([movie.id]), kit);
assert.equal(await guard({...fields, size:"bad"},"text",{text:fields.plan}),null);
assert.match((await guard({...fields, travel:55},"choice",{options:fields.plan})).message,/Set travel/);
assert.match((await guard({...fields, size:-2},"llm")).message,/Set size/);
assert.equal(await guard({...fields, size:-2},"motiondirector"),null,"the director always emits a complete plan");

// Inspect what the actual painter draws. Orbit moves right, down, left, up.
// Size is relative to the shorter side, travel uses each axis separately.
const picture = { naturalWidth:160, naturalHeight:80 };
const input = { image:picture, layout:{ cell:[80,80], clips:{ flutter:{ row:0, frames:2, seconds:.5 } } } };
for (const aspect of ["16:9","1:1","9:16"]) {
  const n = { ...movie, fields:{ ...fields, duration:"1", aspect } };
  const preview = animatePreview(n, input), render = preview.build();
  function positions(draw, size) {
    const { width, height, seconds } = size;
    let x, y;
    const rows = [], ctx = {
      save(){}, restore(){}, fillRect(){}, rotate(){},
      translate(a,b){ x = a / width; y = b / height; },
      drawImage(img,sx,sy,sw,sh,dx,dy,w){ rows.push([x,y,w/Math.min(width,height),sx]); }
    };
    for (const phase of [0,.25,.5,.75]) draw(ctx,phase,phase*seconds);
    return rows;
  }
  const rows = positions(render, preview.size);
  assert.deepEqual(rows, [[.625,.5,.65,0], [.5,.625,.65,80], [.375,.5,.65,0], [.5,.375,.65,80]]);
  const media = {
    animationReady:async()=>{}, readPicture:async()=>picture,
    async animateFrames(size, draw, {recipe}) {
      assert.deepEqual(recipe.plan, expected);
      assert.deepEqual(positions(draw,size), rows);
      return "blob:movie";
    }
  };
  assert.deepEqual(await animate(n, {...input,image:"image"}, {media}), {video:"blob:movie"});
  await animate({...n,fields:{...n.fields, plan:"still"}}, {...input, plan:fields.plan}, {media});
}
assert.throws(()=>animatePreview(movie,{image:picture,drawSheet:true}),/layout output/);
assert.throws(()=>animatePreview(movie,{...input,clip:"missing"}),/Clip not found/);

const app = loadEngine();
for (const source of [null, {type:"text",fields:{text:fields.plan}}, {type:"choice",fields:{options:"orbit\n"+fields.plan}}]) {
  const graph = app.materialize({v:1, nodes:source ? [movie,{...source,id:"source"}] : [movie], links:source ? [wire] : []});
  const settings = app.deriveSettings(graph).filter(it=>it.nodeId===movie.id);
  for (const field of ["path","size","travel"])
    assert.ok(settings.some(it=>it.field===field), field+" can be used by a partial plan");
}
console.log("✓ Animate 2D keeps direct controls under partial plans, including sprite positions in preview and export");
