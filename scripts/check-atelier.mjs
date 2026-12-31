// The public examples must still run through the browser engine and Patchling.
// No prompts or credentials are read from the environment. The only chat
// implementation compares the entire request with the recorded digest.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import vm from "node:vm";

const root = resolve(import.meta.dirname, "..");
const file = path => readFileSync(resolve(root, path)), read = path => file(path).toString();
const base = "examples/atelier/";
const data = name => JSON.parse(read(base + name + ".json"));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const typed = value => JSON.parse(JSON.stringify(value));
const win = {};
const context = vm.createContext({ window:win, TextDecoder,TextEncoder, atob,btoa, URL, AbortController, DOMException, setTimeout,clearTimeout, structuredClone });
const bundle = read("vendor/njs-engine.js");
for(const source of [bundle, read("vendor/patchling-app.js")]) vm.runInContext(source,context);
const E = win.NanoodleEngine, recs = data("helium");
assert.deepEqual(Object.keys(recs), ["thunder-gate","sakura"]);
const nets = { spell:"spellforge",world:"livingworlds" };
let bytes = 0;
const samples = new Set();
for(const [name,type] of Object.entries(nets)) {
  const receipt = JSON.parse(read("scripts/atelier/"+name+"/results.json"));
  assert.equal(receipt.recipe, "unified_v22");
  assert.equal(receipt.seed, 0);
  assert.equal(receipt.pg ?? receipt.particlegan, "0.20.1");
  assert.equal(receipt.steps, { spell:6000, world:9000 }[name]);
  if(name==="spell") assert.equal(receipt.step, receipt.steps, "Use the completed training run");
  const size = receipt.module_bytes ?? receipt.file_bytes ?? receipt.javascript_bytes;
  const digest = receipt.module_sha256 ?? receipt.file_sha256 ?? receipt.javascript_sha256;
  assert(Number.isInteger(size) && size>0);
  // The classic bundle preserves these assignments verbatim except "export".
  const start = '__def("atelier/'+name+'/net.mjs", function (__x, __req) {\n';
  assert.equal(bundle.split(start).length,2,name);
  const source = bundle.split(start)[1].split("\n\n__x.")[0].replace(/^const /gm,"export const ")+"\n";
  assert.equal(Buffer.byteLength(source),size,name+" module size");
  assert.equal(sha(source),digest,name+" module digest");
  bytes += size;
  for (const choice of E.SETTING_SPECS[type][0].options) samples.add(type+"-"+choice+".webp");
}
// Game helpers share the editor engine, exported apps and its local-only budget.
// Verify the delivered source as well as the decoded int8 data.
for (const kind of ["collision", "effects", "steering"]) {
  const receipt = JSON.parse(read("scripts/atelier/networks/results/" + kind + ".json"));
  assert.deepEqual([receipt.kind, receipt.recipe, receipt.seed, receipt.step, receipt.steps, receipt.particlegan],
    [kind, "unified_v22", 0, 6000, 6000, "0.20.1"]);
  const start = '__def("atelier/networks/' + kind + '.mjs", function (__x, __req) {\n';
  assert.equal(bundle.split(start).length, 2, kind);
  const source = bundle.split(start)[1].split("\n\n__x.")[0].replace(/^const /gm, "export const ") + "\n";
  assert.equal(Buffer.byteLength(source), receipt.file_bytes, kind);
  assert.equal(sha(source), receipt.file_sha256, kind);
  assert(receipt.file_bytes <= 16 * 1024, kind + " module size");
  const net = JSON.parse(source.split(" = ")[1].split(";")[0]);
  const payload = Buffer.from(net.data, "base64");
  assert.equal(payload.length, receipt.bytes);
  assert.equal(sha(payload), receipt.sha256, kind);
  assert(receipt.packed.median_nearest_rms < receipt.table.median_nearest_rms);
  assert(receipt.packed.mean_abs_correlation_error < .05);
  const { network } = E.gameNetwork(kind + "net");
  const kit = E.gameKit({ [kind]: network });
  assert.equal(typeof kit[kind], "function");
  assert.deepEqual(Object.keys(kit.settings), [kind]);
  bytes += receipt.file_bytes;
}
assert(bytes<=192*1024,"Review the embedded parameter size before increasing it");
const recipe = JSON.parse(read(base+"foxglove/index.html").split('id="recipes">')[1].split("</script>")[0]);
const scratch = {};
E.stageKit(scratch);
let calls = 0;
for (const [key,row] of Object.entries(recs)) {
  const {target:type,model} = row.fields;
  assert.equal(model,"google/gemini-4-helium");
  assert(row.usd>0 && row.usd<1);
  const paid=data(key), free=data(key+"-local");
  const edits=paid.nodes.filter(n=>n.type==="artdirector");
  assert.equal(edits.length,1);
  assert.deepEqual(edits[0].fields,row.fields);
  const wire=paid.links.find(l=>l.from.node===edits[0].id);
  assert.equal(wire.from.port,"plan");
  assert.equal(wire.to.port,"plan");
  const id=wire.to.node;
  assert.equal(paid.nodes.find(n=>n.id===id).type,type);
  const result = await E.RUNNERS.artdirector(edits[0],{},{
    patchling:async()=>win.NoodlePatchling,
    chat:async(messages,id,opts,stream)=>{
      calls++;
      assert.equal(stream,undefined);
      assert.equal(model,id);
      assert.deepEqual(typed(opts),{ temperature:0,reasoning_effort:"low" });
      assert.equal(sha(JSON.stringify({model:id,messages,...opts})),row.digest,key+" would now ask a different question");
      return row.reply;
    },
  });
  const plan=JSON.parse(result.plan);
  assert.deepEqual(plan,row.plan);
  assert.deepEqual(free.nodes.find(n=>n.id===id).fields,plan);
  assert.equal(free.nodes.length,paid.nodes.length-1);
  for(const node of free.nodes) {
    assert(!E.NODE_TYPES[node.type].network);
    assert.deepEqual(node.fields,recipe[node.id],node.id);
  }
  assert.deepEqual(free.links,paid.links.filter(l=>l!==wire));
  if(type==="livingworlds"){
    const {model,map}=E.generateWorld(plan);
    const m=scratch.kit3d.model(model);
    assert.deepEqual(typed(m.json.asset.extras.nanoodleWorld.map),typed(map));
    assert.equal(m.clips[0].name,"Breeze");
    assert(map.tiles.some(row=>row.includes("=")));
  }
  if(type==="spellforge"){
    const score=E.generateSpell(plan);
    assert.equal(score.controls.length,64);
    assert(Array.from(score.controls).every(Number.isFinite));
    assert.equal(score.colors.main,plan.color);
    assert.equal(plan.frames/plan.duration,12);
  }
  samples.add(key+".webp");
}
assert.equal(calls,2);
// Compare source, posed clips and the hosted sample without relying on identical
// floating point serialization in Node and the Chromium that built the GLB.
const kit = scratch.kit3d, code = read(base+"apricot.js");
vm.runInContext(code,context);
const sculpt = win.sculpture;
const made = kit.write(sculpt.build(kit.build),{ clips:sculpt.clips });
assert.equal(made.missing.length+made.twice.length,0);
const fox = kit.model(made.bytes), sample = kit.model(file(base+"samples/apricot.glb"));
assert.equal(sample.json.asset.extras.nanoodle.code,code);
assert(fox.triangles>0 && fox.triangles===sample.triangles);
const clips = m => typed(m.clips.map(c => c.name).sort());
assert.deepEqual(clips(fox), ["Idle","Jump","Run"]);
assert.deepEqual(clips(sample), clips(fox));
samples.add("apricot.webp");
assert.deepEqual(readdirSync(resolve(root,base,"samples")).sort(),[...samples,"apricot.glb"].sort());
for(const sample of samples){
  const pic = file(base+"samples/"+sample);
  assert.equal(pic.subarray(8,12).toString(),"WEBP");
  assert(pic.length < 180000 && pic.length > 1000);
}
const trio = data("trio-local"), local = data("apricot-local").nodes[0];
assert.equal(local.type,"mupload");
assert.equal(local.fields.url,"https://nanoodle.com/examples/atelier/samples/apricot.glb");
assert.equal(trio.links.length,0);
assert.deepEqual(trio.nodes.find(n=>n.id==="fox").fields,local.fields);
assert.deepEqual(Object.fromEntries(trio.nodes.filter(n=>n.type!=="mupload").map(n=>[n.id,n.fields])),recipe);
// A new character is an explicit, paid Build 3D step. The two independent
// edits beside it have the same briefs as the recorded requests.
const paidTrio = data("trio"), build = data("apricot").nodes[0];
assert.equal(build.type,"build3d");
assert.equal(build.fields.model,"google/gemini-4-helium");
assert.equal(build.fields.rounds,0);
assert.equal(build.fields.sample,base+"samples/apricot.glb");
assert.deepEqual(paidTrio.nodes.find(n=>n.id==="fox").fields,build.fields);
assert.equal(paidTrio.nodes.length,5);
assert.equal(paidTrio.nodes.filter(n=>E.NODE_TYPES[n.type]?.network).length,3);
assert.equal(paidTrio.links.length,2);
for (const [name,asset] of Object.entries({"thunder-gate":"portal",sakura:"island"})) {
  const wire = paidTrio.links.find(l=>l.to.node===asset && l.to.port==="plan");
  assert.equal(wire.from.port,"plan");
  const director=paidTrio.nodes.find(n=>n.id===wire.from.node);
  assert.equal(director.type,"artdirector");
  assert.deepEqual(director.fields,recs[name].fields);
  assert.equal(paidTrio.nodes.find(n=>n.id===asset).type,director.fields.target);
}
const loop = data("thunder-loop-local");
assert.equal(loop.nodes.length,2);
assert.deepEqual(loop.nodes[0],data("thunder-gate-local").nodes[0]);
assert.equal(loop.nodes[1].type,"animate2d");
assert.equal(Number(loop.nodes[1].fields.duration),loop.nodes[0].fields.duration);
assert.deepEqual(loop.links.map(l=>[l.from.node,l.from.port,l.to.node,l.to.port]),
  [["portal","sheet","loop","image"],["portal","layout","loop","layout"]]);
const lesson = JSON.parse(read("examples/teaching/foxglove.json"));
assert.equal(lesson.nodes.find(n=>n.type==="build3d").fields.sample,build.fields.sample);
const localLesson = data("foxglove-local");
assert.equal(localLesson.nodes.length,5);
assert.equal(trio.nodes.length,3);
assert.deepEqual(localLesson.nodes.find(n=>n.id==="fox").fields,local.fields);
for(const g of [localLesson,trio,data("apricot-local")]){
  assert(!g.nodes.some(n=>E.NODE_TYPES[n.type]?.network));
}
assert.deepEqual(localLesson.links,lesson.links.filter(l=>l.from.node!=="design" && l.to.node!=="fox"));
assert.deepEqual(localLesson.nodes.find(n=>n.id==="spell").fields,recs["thunder-gate"].plan);
assert.deepEqual(lesson.nodes.find(n=>n.type==="artdirector").fields,recs["thunder-gate"].fields);
assert.equal(lesson.nodes.filter(n=>E.NODE_TYPES[n.type]?.network).length,2);
assert.deepEqual(lesson.links.filter(l=>l.from.port==="image").map(l=>l.to.node).sort(),["fox","world"]);
console.log("✓ Foxglove · Build 3D fox, 2 Google Helium receipts, a combined brief, 5 local graphs, 2 lessons,",samples.size,"illustrations and",bytes,"bytes of generator modules");
