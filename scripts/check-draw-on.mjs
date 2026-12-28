#!/usr/bin/env node
// Standalone, deterministic checks. The browser smoke exercises the real
// renderer, upload, video encoder and project editor.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { inAllLanguages } from "./lib/editor-i18n.mjs";
import { Dense } from "../vendor/studio/core/reader.mjs";
import { createDrawOn } from "../vendor/studio/drawon/index.mjs";
import { examples } from "../vendor/studio/drawings.mjs";
import { animatedSvg, readPaths } from "../vendor/studio/drawing-files.mjs";
import { drawInk, trace } from "../vendor/studio/ink.mjs";
import { inkFor, settings as poster } from "../vendor/studio/poster-engine.mjs";
import {
  describe, dimensions, example, nearest, remove, reorder, schedule, settings, sheet, recordedClock
} from "../vendor/studio/drawing-engine.mjs";

const file = name => readFileSync(new URL(name, import.meta.url));
const bytes = file("../vendor/studio/drawon/model.json");
const digest = createHash("sha256").update(bytes).digest("hex");
const model = JSON.parse(bytes);
const plan = createDrawOn(model);
assert.equal(model.metadata.task,"ordered-clock-v1");
const config = settings();
assert.equal(config.pauseScale,.65);
assert.equal(config.seed,53);
assert.deepEqual(schedule(settings({duration:Infinity,strength:0,pauseScale:900,variation:-1,seed:0})),
  {duration:4,seed:1,strength:0,variation:0,pauseScale:2});

function timing(p) {
  const paths = structuredClone(p.paths);
  const clock = plan(paths,schedule(p));
  const flat = plan(paths,{...schedule(p),strength:0});
  assert.equal(flat.pause,0);
  assert.ok(clock.pause>0 && clock.pause<p.duration);
  assert.deepEqual(clock.strokes,plan(paths,schedule(p)).strokes);
  assert.notDeepEqual(clock.strokes,plan(paths,{...schedule(p),seed:111}).strokes);
  assert.deepEqual(clock.strokes.at(-1).end,p.duration);
  assert.deepEqual(paths,p.paths);
  for (const x of [clock,flat]) {
    assert.ok(x.reveal(0).every(q=>q===0));
    assert.ok(x.reveal(p.duration).every(q=>q===1));
    let last = 0;
    for (const {start,end,keys} of x.strokes) {
      assert.ok(start >= last && end > start && end <= p.duration);
      assert.equal(keys[0][0],start);
      assert.equal(keys.at(-1)[0],end);
      for (let i=1;i<keys.length;i++) {
        assert.ok(keys[i][0]>keys[i-1][0]);
        assert.ok(keys[i][1]>keys[i-1][1]);
      }
      last = end;
    }
    let total = 0;
    for (let i=0;i<=100;i++) {
      const next = x.at(p.duration*i/100).progress;
      assert.ok(next>=total-1e-10 && next<=1+1e-10);
      total = next;
    }
    assert.equal(total,1);
  }
  assert.equal(plan(paths,{...schedule(p),pauseScale:0}).pause,0);
  return clock;
}

for (const [name] of examples) {
  const p = {...config,...example(name,600,750)};
  const dims = dimensions(p);
  assert.ok(dims.width%2===0 && dims.height%2===0);
  assert.deepEqual(sheet(p,true).paths,p.paths);
  if (name==="empty") continue;
  const clock = timing(p);
  assert.ok(clock.strokes.every(s=>24*(s.end-s.start)>=1),name+" opening take");
  const exported = describe(p,clock);
  const drawingJson = JSON.stringify(exported);
  assert.doesNotMatch(drawingJson,/timeMs|data:image|private/);
  const svg = animatedSvg(p,clock);
  assert.ok(svg.includes("<animate") && svg.includes('attributeName="stroke-dashoffset"'));
  assert.doesNotMatch(svg,/NaN|Infinity|<image|<script|href=|timeMs/);
  for (const text of [drawingJson,svg]) {
    const result = await readPaths(new Blob([text]));
    assert.deepEqual(result.paths,p.paths);
    assert.deepEqual(result.styles,p.styles);
    assert.deepEqual(result.viewBox,p.viewBox);
    assert.deepEqual(schedule(result),schedule(p));
    assert.deepEqual(result.recording,exported.strokes);
    const clock2 = recordedClock(result.recording,result.duration,result.paths.length);
    assert.deepEqual(describe(result,clock2),exported);
    for (const stroke of clock2.strokes) {
      for (const [time,arc] of stroke.keys.slice(1,-1)) {
        const at = clock2.at(time);
        assert.equal(at.fraction,arc);
        assert.equal(clock2.timeAt(at.index,arc),time);
      }
    }
  }
  const first = reorder(p,0,p.paths.length-1);
  assert.deepEqual(first.paths.at(-1),p.paths[0]);
  assert.deepEqual(first.styles.at(-1),p.styles[0]);
  assert.deepEqual(remove(p,0).paths,p.paths.slice(1));
}

// The sample uses real recorded editor output. Use the same pencil reader and
// pen pressure profiles, and keep private stationery pixels out of vectors.
const sample = JSON.parse(file("./studio/daybreak.json"));
const source = sample.nodes[0], card = sample.nodes[1];
assert.equal(card.studio.source,source.id);
assert.equal(card.studio.mode,"poster");
const drawing = poster(card.studio.settings);
const marks = new Dense(JSON.parse(file("../vendor/studio/gestures/marks/marks.json")));
const strokes = drawing.strokes.map(s=>inkFor(marks,s,768,768));
assert.equal(strokes.length,14);
assert.ok(strokes.some(({style})=>style.kind==="line"));
assert.ok(strokes.some(({style})=>style.kind==="pen"));
const sheetData = {paths:strokes.map(s=>s.points),styles:strokes.map(s=>s.style),viewBox:[0,0,768,768]};
const page = {...config,...sheet(sheetData)};
assert.deepEqual(page.styles,sheetData.styles);
assert.deepEqual(page.paths,sheetData.paths);
assert.doesNotMatch(JSON.stringify(sample),/timeMs|https?:\/\//);
const clock = timing(page);
assert.ok(clock.strokes.every(s=>24*(s.end-s.start)>=1),"Daybreak opening take");
const result = await readPaths(new Blob([animatedSvg(page,clock)]));
assert.deepEqual(result.paths,page.paths);
assert.deepEqual(result.styles,page.styles);

const custom = sheet([[[12,25],[12,33],[17,33]],[[22,35]]]);
assert.equal(nearest(custom.paths,[12,26],.5),0);
assert.equal(nearest(custom.paths,[22,35],.5),1);
assert.equal(nearest(custom.paths,[91,200],.5),-1);
assert.ok(timing({...config,...custom}).strokes[1].dot);

// A foreign app can supply a take with its own recorded clock. Keep the
// original keys exactly until a stroke or a timing control is changed.
const authored = [
  {start:0,end:2.75,dot:false,keys:[[0,0],[.15,.4],[2.75,1]]},
  {start:3.5,end:4,dot:true,keys:[[3.5,0],[4,1]]}
];
const customClock = recordedClock(authored,4,2);
assert.equal(customClock.pause,.75);
assert.deepEqual(customClock.at(3),{index:0,fraction:1});
assert.deepEqual(customClock.at(3.75),{index:1,fraction:.5});
assert.equal(customClock.timeAt(0,.2),.075);
const authoredOptions = {...config,...custom,strength:.42,seed:2147483647};
const authoredJSON = describe(authoredOptions,customClock);
const unit = {...config,...sheet({paths:[[[.1,.2],[.9,.8]]],viewBox:[0,0,1,1],styles:[{width:.015}]})};
assert.match(animatedSvg(unit,plan(unit.paths,schedule(unit))),/stroke-width="0\.015"/);
for (const text of [JSON.stringify(authoredJSON),animatedSvg(authoredOptions,customClock)]) {
  const imported = await readPaths(new Blob([text]));
  assert.deepEqual(imported.recording,authored);
  assert.deepEqual(schedule(imported),schedule(authoredOptions));
}
for (const invalid of [
  [], [authored[1]], [authored[0],authored[0]], [{...authored[0],end:3},authored[1]],
  [{...authored[0],keys:[[0,0],[.15,1],[2.75,1]]},authored[1]],
  [{...authored[0],keys:[[0,0],[.15,.3],[.14,.8],[2.75,1]]},authored[1]],
  [authored[0],{...authored[1],end:3.75,keys:[[3.5,0],[3.75,1]]}]
]) {
  const bad = JSON.stringify({...authoredJSON,strokes:invalid});
  await assert.rejects(()=>readPaths(new Blob([bad])),RangeError);
}
const ink = trace({points:custom.paths[0],style:custom.styles[0]});
const seen = [];
const pen = {save(){},restore(){},beginPath(){},moveTo(){},lineTo(...pt){seen.push(pt);},stroke(){}};
drawInk(pen,ink,.5);
assert.deepEqual(seen,[[12,31.5]]);
drawInk(pen,ink);
assert.deepEqual(seen.slice(1),[[12,33],[17,33]]);
for (const bad of [
  [], [[]], [[[Infinity,0]]], [[[3,null]]], [[[4,5,6]]], {paths:[[[3,6]]],viewBox:[0,0,0,0]},
  {paths:[[[40,32]]],viewBox:[0,0,1,1]}, [Array(1025).fill([0,1])], Array(65).fill([[0,0]])
]) assert.throws(()=>sheet(bad));
assert.equal(sheet({paths:[[[1,1]]],styles:[{color:"red"}]}).styles[0].color,"#183a4a");
for (const key of ["Draw-on","Animate marks","Edit draw-on","Learned timing","Even speed",
  "Model timing","Drawing","Pen lifts","Take","Strokes","Save SVG","Load paths","Use video"])
  assert.ok(inAllLanguages(key),key);
console.log("Draw-on passed · 5 examples, measured ink, deterministic timing, lifts, dots, geometry, JSON, SVG and localization");
console.log("Clock SHA-256",digest);
