#!/usr/bin/env node
// No network, editor, account or provider. Verify the shipped sketch readers,
// edge cases in image coordinates and the two existing Edit input contracts.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { inAllLanguages, langMaps } from "./lib/editor-i18n.mjs";
import { editorSource, editorVM } from "./lib/editor-vm.mjs";
import { Dense } from "../vendor/studio/core/reader.mjs";
import { callout, rng } from "../vendor/studio/gestures/paths.mjs";
import { place, outside, resolveMark, straight, warnings } from "../vendor/studio/markup/placement.mjs";
import { target, restore, ready, prompt, limit, noteLength } from "../vendor/studio/markup/notes.mjs";

// Add node uses the full keyword string as a translation key. Keep the
// original texture searches working when adding terms for Mark up.
const [,desc,kw] = editorSource.match(/title:"Image input", desc:"([^"]+)"[^\n]*\n\s*kw:"([^"]+)"/);
const upload = { title:"Image input", desc, kw };
for (const [lang,screen,brick] of [
  ["en","screenshot","brick"], ["de","bildschirmfoto","ziegel"], ["es","captura de pantalla","ladrillo"],
  ["fr","capture d’écran","brique"], ["pt","captura de tela","tijolo"], ["ja","スクリーンショット","レンガ"]
]) {
  const lookup = key => langMaps[lang]?.get(key);
  const { addMatchRank } = editorVM(["addMatchRank"],{ LANG:lang, i18nLookup:lookup });
  for (const term of [lookup("Mark up") || "Mark up",screen,brick])
    assert.ok(addMatchRank(upload,term.toLowerCase()) >= 0,lang+" · Image input missing for "+term);
}

const models = {};
for (const [name,bytes,digest] of [
  ["head",215302,"500d01819bdb0ec894af0b340c77ac88642c6314bd7ec8849fc4cf34f245e7f8"],
  ["loop",430662,"7a56315311177534df18d4d6fde0a4fcb78ad2c335fcaf9d14d9d60206202efc"],
  ["shaft",322783,"d0a9b1a0504c13e0ac75cab19d77b75a36e0ee58d01f282d8f02dd67bae4e145"]
]) {
  const data = readFileSync(new URL("../vendor/studio/markup/"+name+".json",import.meta.url));
  assert.equal(data.length,bytes);
  assert.equal(createHash("sha256").update(data).digest("hex"),digest);
  models[name] = new Dense(JSON.parse(data));
}

const paths = new Set();
for (let seed=1; seed<=24; seed++) {
  const arrow = {x1:40, y1:130, x2:153, y2:54, canvasSize:512, seed};
  const line = callout(models,"arrow",arrow);
  assert.deepEqual(line,callout(models,"arrow",arrow));
  assert.equal(line.strokes.length,2);
  assert.equal(line.strokes[0].at(-1).x,153);
  assert.equal(line.strokes[0].at(-1).y,54);
  const circle = callout(models,"circle",{x:120,y:111,width:200,height:100,canvasSize:512,seed});
  for (const p of circle.strokes[0]) assert.ok(p.x<120 || p.x>320 || p.y<111 || p.y>211);
  for (const stroke of [...line.strokes,...circle.strokes]) paths.add(JSON.stringify(stroke));
}
assert.ok(paths.size > 55,"expected variation in the three independent stroke readers");

const random = rng(2027);
let layouts = 0;
for (const [w,h] of [[360,844],[768,768],[1440,900],[1920,480],[1280,2560]]) {
  for (const scale of [1,1.18]) {
    for (let trial=0; trial<30; trial++) {
      const marks = Array.from({length:1+trial%limit},(_,i) => {
        const x = i ? w*random() : trial%2 ? 0 : w;
        const y = i ? h*random() : trial%3 ? h : 0;
        const m = i%2 ? target(x,y,x+100,y+40) : target(x,y);
        if (i>1) m.labelOffset = {x:random()*w-x,y:random()*h-y};
        return resolveMark(m,w,h);
      });
      const before = structuredClone(marks);
      const edges = place(marks,w,h,{scale});
      const conflicts = warnings(edges,w,h);
      assert.deepEqual(marks,before);
      for (const e of edges) {
        const margin = p => Math.min(p.x,p.y,w-p.x,h-p.y);
        assert.ok(margin(e.tag) >= e.radius + 2*e.u);
        if (e.compact) assert.ok(conflicts.includes(e.index));
        else {
          assert.ok(outside(e.mark,e.border) < 1e-6);
          assert.ok(outside(e.mark,e.tip) > 0);
          assert.ok(straight(e).flat().every(p=>margin(p) >= 4*e.u));
        }
      }
      layouts++;
    }
  }
}
const crowd = [target(36,50),target(36,51)];
assert.deepEqual(warnings(place(crowd,600,400),600,400),[0,1]);
const pinned = {...target(250,250),labelOffset:{x:105,y:-60}};
assert.deepEqual(place([pinned],600,400)[0].tag,{x:355,y:190});

const ref = {width:1000,height:500,digest:"a".repeat(64)};
const s = restore(null,ref);
assert.equal(ready(s),false);
s.marks.push(target(200,300,400,400));
assert.ok(ready(s));
s.mode = "model";
assert.equal(ready(s),false);
s.marks[0].note = "Turn the left   cup\nblue.";
s.marks.push({...target(820,400),intent:"keep"});
assert.ok(ready(s));
assert.match(prompt(s),/1\. Change · area centered 30\.0% across, 70\.0% down \(20\.0% wide by 20\.0% high\) — Turn the left cup blue\./);
assert.match(prompt(s),/2\. Keep · point 82\.0% across, 80\.0% down/);
assert.doesNotMatch(prompt(s),/image 2|guide|green|red means/i);
s.includeGuide = true;
assert.match(prompt(s),/Image 2 is a matching location guide only/);
assert.deepEqual(restore(s,ref),s);
assert.equal(restore(s,{...ref,digest:"b".repeat(64)}),null);
assert.equal(restore(s,{...ref,height:1000}),null);
assert.equal(restore({...s,marks:Array(limit+1).fill(s.marks[0])},ref),null);
assert.equal(restore({...s,marks:[target(NaN,Infinity)]},ref),null);
s.marks.shift();
assert.equal(ready(s),false);
s.marks[0].note = "x".repeat(1000);
s.marks[0].asset = "external";
const clean = restore(s,ref);
assert.equal(clean.marks[0].note.length,noteLength);
assert.equal(clean.marks[0].asset,undefined);
for (const label of ["Mark up","Edit marks","Change","Keep as is","Focus on marks","Sketch ink","Copy prompt",
  "Add edit draft","Location guide","Shared links include the instructions. Running the edit may cost money."])
  assert.ok(inAllLanguages(label),label);
console.log("Mark up passed · 3 pinned sketch readers, "+layouts+" layouts, draft identity, prompt, guide and localization");
