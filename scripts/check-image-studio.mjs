#!/usr/bin/env node
// Deterministic offline reader, integration and local privacy checks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { inAllLanguages } from "./lib/editor-i18n.mjs";
import { shelves } from "../vendor/texture/texture.mjs";
import { Dense } from "../vendor/studio/core/reader.mjs";
import { accelerate, generate, verifyMaterial } from "../vendor/studio/materials/material.mjs";
import { inputFor, cropMaps, adjusted, pixels } from "../vendor/studio/materials/maps.mjs";
import { pack } from "../vendor/studio/materials/bundle.mjs";
import { settings as light, shelfFamily } from "../vendor/studio/light.mjs";
import { createLayouts } from "../vendor/studio/layout/index.mjs";
import { createPosterInks, ratio } from "../vendor/studio/layout/inks/index.mjs";
import { sampleMark, placeMark } from "../vendor/studio/gestures/marks/index.mjs";
import { settings as poster, penShape, planFor, limits } from "../vendor/studio/poster-engine.mjs";
import { settings as camera, setup, at, productLight } from "../vendor/studio/shot.mjs";
import { createRooms } from "../vendor/studio/lightrooms/index.mjs";
import { positionFraction } from "../vendor/studio/timing/clock.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = file => readFileSync(root + file, "utf8");
const asset = name => source("vendor/studio/" + name + ".json");
const load = name => JSON.parse(asset(name));
const hash = data => createHash("sha256").update(data).digest("hex");
const pinned = {
  "drawon/model":"0e0e794924824bedc20ea591e0a3332589a9f2ce282dc05680e093e15e3cd8a6",
  "lightrooms/rooms":"794b4ebee87a624583d20f32c2fa93c5ecb0877b0773b2f281e8b2c3d193fa3e",
  "gestures/marks/marks":"bdec9579133bd4683be39f0fe544c8406ded4ba8d37f6dd7d7426fdd4e064e89",
  "gestures/pressure":"277d4fcbe894a5c5b12ac8c7312a77d5d455c9ff864bab9b8d745b7d9f24468c",
  "layout/ink":"8b4daedc95e52b83f640f850abe5fb444649ddd9e8c44e6e0504192ee2becd68",
  "layout/layout":"41540486a1b921b1d198913ef3d2ec5d1638f08dec759f55fdc286c2e6db4d58",
  "layout/reformat":"cae0c822924e16960454e6a9d08f1afd8b82318ebe14b0c849b6ba34e2ff45cf",
  "timing/model":"1760c6ef654b8e8686d66328b661cc6fd67c1a2bbdff41f2e56682d7a07c231e",
  "materials/model/finishes":"9566e0e41708bd20ef4e01b0ad7c09d23f795f959e91486fe6eac6aa8abae650"
};
for (const [name,digest] of Object.entries(pinned)) assert.equal(hash(asset(name)), digest, name);

// Both engines must reproduce the archived transfer crop byte for byte.
const brick = JSON.parse(source("scripts/studio/brick.json"));
const tile = { ...brick, rgb: Buffer.from(brick.rgb, "base64") };
const kernel = Buffer.from(load("materials/conv").wasm, "base64");
const { references } = load("materials/model/finishes");
assert.equal(references.length,271);
assert.equal(shelfFamily({ a:50, b:-1 }),"brick");
assert.equal(shelfFamily({ a:50, b:550 }),"");
for (const v of [1,2,3]) {
  const families = shelves[v===3 ? 2 : 1].materials.map(({particle:a})=>shelfFamily({ v,a,b:-1 }));
  assert.deepEqual(families,["brick","marble","rock","paving","tiles","tiles","tiles","wood",
    "wood","","fabric","fabric","leather","leather","foliage","gravel","metal","","concrete","plaster",
    "","","roofing","roofing"], "material families for texture recipe v"+v);
}
assert.equal(shelfFamily({ v:3, a:921, b:-1 }),"metal");
assert.equal(shelfFamily({ v:1, a:921, b:-1 }),"concrete");
assert.equal(shelfFamily({ v:3, a:831, b:921 }),"");
assert.equal(shelfFamily({ v:3, a:"A".repeat(43), b:-1 }),"");
assert.equal(shelfFamily({ v:3, a:50, b:-1 }),"");
assert.equal(light({ model:"../bad", style:"file:", size:40000, depth:Infinity }, references).model,"model");
for (const [model, digest, expectedNormal, expectedRoughness] of [
  ["model","60cea1f38c64c07f5a896cb43f18c99b3b50b04527adabff7911b6e988edbb61",
   "1a4f2e6bb6c0165635760d851a10ddf3f0077554c4383e8154588c55832efc39","701cfe538d8cc9b5f8b93def39ab92f802dba7b1810ccd41284e4cf02c805312"],
  ["relief","e3233f4cac95a83780c196e1bf399224cafc1987c7c3b1047e7fcd37c2a796d1",
   "b104eaa691267bc89e4430aff4714c059c943e78781577a99d33c45a834ad7c0","4fa03de924ac5f2a715e3b6e5ec463838e358125f505580c0563c25b7d39121a"]
]) {
  const spec = load("materials/"+model+"/model");
  assert.equal(spec.sha256, digest);
  assert.deepEqual(spec.particles.filter(r=>r.both).map(r=>r.name).sort(),references.map(r=>r.name).sort());
  const net = await verifyMaterial(spec, Buffer.from(spec.f32le,"base64"));
  for (const engine of [net,await accelerate(net,kernel)]) {
    const progress = [];
    const result = generate(engine, tile, p => progress.push(p));
    assert.equal(result.finish, tile.style);
    assert.equal(hash(result.normalGL), expectedNormal);
    assert.equal(hash(result.roughness), expectedRoughness);
    assert.equal(progress.at(-1), 1);
  }
}
const rgba = new Uint8ClampedArray(37 * 15 * 4).fill(147);
rgba[3] = 0;
const padded = inputFor(rgba,37,15);
assert.deepEqual([padded.width,padded.height],[40,32]);
const maps = cropMaps({ width:37,height:15,data:rgba }, padded.width,
  { normalGL:padded.rgb, roughness:new Uint8Array(40 * 32).fill(120) });
assert.equal(maps.roughness.length,37 * 15);
assert.deepEqual(Array.from(maps.normalGL.slice(0,3)),[128,128,255]);
assert.deepEqual(adjusted(maps,100,0), maps);
assert.equal(pixels(maps,"lit",{})[3],0);
assert.equal(pixels(maps,"normal",{})[3],255);
const rooms = createRooms(load("lightrooms/rooms"));
assert.equal(rooms.presets.length,18);
assert.equal(light({room:"unknown"},references,rooms).room,"single");
assert.equal(camera({room:"unknown"},rooms).room,"single");
assert.equal(productLight(camera({},rooms),rooms),null);
const roomImages = new Set();
for(const {id} of rooms.presets) {
  const rotated = light({room:id,roll:73,azimuth:15,elevation:10},references,rooms);
  assert.equal(rotated.room,id);
  const rendered = pixels(maps,"lit",rotated,rooms);
  assert.equal(rendered[3],0);
  roomImages.add(hash(rendered));
  for (const view of ["normal","roughness"])
    assert.deepEqual(pixels(maps,view,rotated,rooms),pixels(maps,view,{}));
  assert.deepEqual(pixels(maps,"lit",{...rotated,mix:0},rooms),pixels(maps,"lit",rotated));
  const stage = productLight(camera(rotated,rooms),rooms);
  assert.ok(stage.front.every(Number.isFinite) && stage.top.every(Number.isFinite));
  assert.notDeepEqual(stage.gloss({X:.8,Y:0,Z:.6}),stage.gloss({X:0,Y:0,Z:1}));
}
assert.ok(roomImages.size >= 16);
assert.equal(adjusted(maps,200,20).roughness[1],171);
assert.equal(adjusted(maps,200,20).roughness[0],255);
const zip = new DataView(await pack([["test.txt", new TextEncoder().encode("123456789")]]).arrayBuffer());
assert.equal(zip.getUint32(14,true),0xcbf43926);
assert.equal(zip.getUint32(zip.byteLength-22,true),0x06054b50);

// Geometric controls are editable and predictions actually vary with the take.
const layouts = createLayouts({ layout:load("layout/layout"), reformat:load("layout/reformat") });
const proposal = params => planFor(layouts, poster(params), text => text.length * .6);
const page = proposal({});
assert.deepEqual(proposal({}).slots,page.slots);
assert.notDeepEqual(proposal({seed:29}).slots,page.slots);
for (const format of ["square","portrait","story","wide"]) {
  const out = proposal({format});
  assert.ok(out.slots.title && out.slots.photo && out.slots.support);
  for (const rect of Object.values(out.slots).filter(Boolean)) {
    assert.ok(rect.left >= 0 && rect.top >= 0 && rect.left + rect.width <= 1.001 && rect.top + rect.height <= 1.001);
  }
}
const inks = createPosterInks(load("layout/ink"));
for (const background of ["#20283f","#feeebd","#b58c88"]) {
  const result = inks.suggest({ background, seed:8 });
  assert.ok(ratio(background,result.title) >= 4.5 && ratio(background,result.support) >= 4.5);
}
const pen = new Dense(load("gestures/pressure")), marks = new Dense(load("gestures/marks/marks"));
const line = placeMark(sampleMark(marks, {seed:37}), {x1:12, y1:40, x2:350, y2:38});
assert.equal(line.length,25);
assert.equal(line[0].x,12);
assert.equal(line[24].x,350);
assert.ok(new Set(line.map(q=>q.spread)).size > 2);
const draw = t => penShape(pen, [{x:0,y:1,timeMs:0},{x:.2,y:.4,timeMs:t},{x:1,y:.3,timeMs:550}],37,400,600);
assert.notDeepEqual(draw(30),draw(410));
const clipped = poster({ title:"A".repeat(300), strokes:Array(99).fill({points:[[-4,1],[3,6]]}) });
assert.equal(clipped.strokes.length,limits.strokes);
assert.equal(clipped.title.length,80);
assert.deepEqual(clipped.strokes[0].points,[[0,1],[1,1]]);

const clock = new Dense(load("timing/model"));
const take = (role,row=11)=>setup(clock, camera({role,row}), 1.5);
const start = at(take("glide"),0), finish = at(take("glide"),1);
for (const role of ["pickup","glide","settle"]) {
  const shot = take(role);
  assert.equal(at(shot,0).r,start.r);
  assert.equal(at(shot,1).r,finish.r);
  assert.notEqual(shot.seconds,take(role,54).seconds);
  const travel = Array.from({length:101},(_,i)=>positionFraction(shot.timing.rates,i/100));
  assert.equal(travel[0],0);
  assert.equal(travel.at(-1),1);
  assert.ok(travel.slice(1).every((q,i)=>q>travel[i]));
  assert.equal(travel[50]<.46 ? "pickup" : travel[50]>.54 ? "settle" : "glide",role);
}

// Do not send local drawing data or title drafts in share links or downloaded apps.
for (const path of ["index.html","play.html"]) {
  const file = source(path);
  const active = file.match(/\nconst UPLOAD_FIELD = .+?\nfunction shareableGraph[^\n]*\{[\s\S]*?\n\}/)?.[0];
  assert.ok(active, path);
  const shared = runInNewContext(active + "\nshareableGraph", {window:{},NODE_TYPES:{}});
  const original = { nodes:[{type:"upload",studio:{v:1,settings:{title:"private draft"}},fields:{image:"private PNG"}},
    {type:"vupload",studio:{v:1},fields:{video:"private MP4"}}] };
  assert.doesNotMatch(JSON.stringify(shared(structuredClone(original))),/private|studio/);
}
for (const text of ["Image studio","Edit poster","Edit lighting","Edit camera","Save MP4","Save map set (.zip)",
  "Environment","Single light","Opposite fill","Room mix","Room rotation","Exposure","Studio light",
  "Save PNG","Add image card","Add video card","Studio","Lighting","Poster","Camera","Normal","Roughness","Pencil line"])
  assert.ok(inAllLanguages(text),text);
console.log("Image studio passed · 9 pinned readers, 18 measured environments, both CPU paths, maps, print, pen, camera, localization and private handoff");
