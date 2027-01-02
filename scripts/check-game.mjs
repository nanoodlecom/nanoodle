#!/usr/bin/env node
// The Game step lives in three places: the engine, the editor and the player. Keep what they must agree on equal.
// Offline, spends nothing. Run after scripts/gen-js-engine.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine } from "./play-engine.mjs";
import vm from "node:vm";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const editor = read("index.html"), player = read("play.html");
const window = {};
new Function("window", read("vendor/njs-engine.js"))(window);
const engine = window.NanoodleEngine;

// 1. The mark: which models build a whole game on their own.
const table = editor.match(/const GAME_BUILDERS = (\{[\s\S]*?\n\});/);
assert.ok(table, "index.html has GAME_BUILDERS");
const marked = vm.runInNewContext("(" + table[1] + ")");
assert.deepEqual(JSON.parse(JSON.stringify(marked)), JSON.parse(JSON.stringify(engine.GAME_BUILDERS)), "index.html GAME_BUILDERS and the engine's differ: copy the engine's rows");
for (const [model, row] of Object.entries(marked)) assert.ok(row.games >= 2, model + " is marked without finishing both test games");
const first = editor.match(/const RECOMMENDED_DEFAULTS = \{[\s\S]*?\n\};/)[0].match(/\bgame:\["([^"]+)"/)?.[1];
assert.ok(Object.hasOwn(marked, first), "a new Game step starts on a marked model, not " + first);

// 2. The ports, in the engine's order.
const ports = [...engine.NODE_TYPES.game.outputs].map((p) => p.name).join();
for (const [name, html] of [["index.html", editor], ["play.html", player]]) {
  const at = html.search(/\n\s+game: ?\{\s*\n?\s*em:"🎮"/);
  assert.ok(at > 0, name + " has the Game step");
  const inputs = html.slice(at, at+2500).match(/inputs:\[(.*?)\](?=,)/s)[1];
  // The engine takes trained, trained2, … as it takes pictures. The pages list the four.
  assert.deepEqual([...inputs.matchAll(/name:"(\w+)"/g)].map(m=>m[1]),[...engine.NODE_TYPES.game.inputs,"trained","trained2","trained3","trained4"],name+" has the engine’s Game inputs");
  const outputs = html.slice(at, at + 2500).match(/outputs:\[(.*?)\](?=,)/s)[1];
  assert.equal([...outputs.matchAll(/name:"(\w+)"/g)].map((m) => m[1]).join(), ports, name + " has the engine's outputs");
}

// Recipes can run in a downloaded app without a key, Chrome or a provider.
// Supply the real browser engine to the same runtime used by saved apps.
{
  const app = loadEngine(ctx=>{
    ctx.NanoodleEngine = engine;
    ctx.localStorage._k = "";
    ctx.fetch = ()=>assert.fail("a local network requested a file or model");
  });
  const nodes = ["collision","effects","steering"].map(id=>({id,type:id+"net",fields:{}}));
  const game = {id:"game",type:"game",fields:{prompt:"Orbit the ball."}};
  const text = {id:"power",type:"text",fields:{text:" 42 "}};
  const link = (a,port,b,input)=>({id:a+"-"+b,from:{node:a,port},to:{node:b,port:input}});
  const graph = app.materialize({v:1,nodes:[...nodes,text],links:[link("power","text","effects","strength")]});
  const result = new Map();
  assert.equal(app.runRequirements(graph).local,true);
  assert.equal(app.deriveSettings(graph).length,8,"the power wire replaces one control");
  await app.runGraph(graph,{onResult:n=>result.set(n.id,n.out)});
  for(const {id,type} of nodes){
    const settings = app.deriveSettings(graph).filter(s=>s.nodeId===id);
    const expected = { version:1, kind:id, style:engine.SETTING_SPECS[type][0].def, strength:id==="effects"?42:70, seed:1 };
    assert.deepEqual(JSON.parse(result.get(id).network),expected);
    assert.equal(settings.length,id==="effects"?2:3);
    assert.equal(app.NODE_TYPES[type].title,engine.NODE_TYPES[type].title);
    const wrong = app.materialize({v:1,nodes:[text,game],links:[link("power","text","game",id)]});
    await assert.rejects(app.runGraph(wrong),{message:"wire power.text → game."+id+": "+id+" takes only the network output of "+engine.NODE_TYPES[type].title});
    const kit = engine.gameKit({[id]:result.get(id).network});
    assert.equal(typeof kit[id],"function");
    if(id==="collision"){
      const ball = {x:0,y:10,r:4,vx:120}, box = {x:20,y:10,w:8,h:12,mass:0};
      assert.equal(kit.collision(ball,box),null);
      const hit = kit.collision(ball,box,{dt:.2});
      assert.equal(hit.time,.1);
      assert.equal(hit.a.x,12);
      assert.equal(hit.b.x,20);
      assert.equal(ball.x,0,"the game applies the patch and advances dt - hit.time");
    }
    assert.equal(Object.keys(kit.settings).length,1);
  }
  const invalid = app.materialize({v:1,nodes:[{id:"net",type:"effectsnet",fields:{seed:-1}}],links:[]});
  await assert.rejects(app.runGraph(invalid), /seed must be a whole number/);
}

// 3. A model wrote the game. Neither page may give it their own origin.
for (const [name, html] of [["index.html", editor], ["play.html", player]]) {
  const frames = [...html.matchAll(/\.srcdoc ?= ?/g)].length;
  assert.ok(frames, name + " shows a game through srcdoc");
  assert.doesNotMatch(html, /sandbox["',= ]+[^"'>]*allow-scripts[^"'>]*allow-same-origin/, name + " must not mix allow-scripts with allow-same-origin");
}

// 4. An example can bring a finished game. Its card shows it before anything is paid for, so the files must be there
// and the browser must keep the page out of this site's origin when someone opens it on its own.
const sampleRule = new RegExp(editor.match(/const GAME_SAMPLE_RE = \/(.*?)\/;/)[1]);
const samples = [...editor.matchAll(/"type":"game"[^\n]*?"sample":"([^"]+)"/g)].map((m) => m[1]);
assert.ok(samples.length, "an example shows a saved game");
for (const sample of samples) {
  assert.match(sample, sampleRule);
  assert.match(read(sample + ".html"), /<canvas[^>]*id=["']game["']/, sample + ".html is a game page");
  assert.ok(readFileSync(new URL("../" + sample + ".jpg", import.meta.url)).length, sample + ".jpg is its picture");
  for (const path of [sample, sample + ".html"]) assert.ok(read("_headers").includes("\n/" + path + "\n  Content-Security-Policy: sandbox allow-scripts\n"), "_headers keeps /" + path + " in a sandbox");
}
assert.match(editor, /mount\(n\)\{ refreshGameOpts\(n\); if\(n\.fields\.sample/, "the card shows the saved game when a workflow opens");

// 5. A packed app holds patchling as one script that defines what the step calls.
new Function("window", read("vendor/patchling-app.js"))(window);
for (const name of ["buildEnvironment", "generateDiff", "smartapply"]) assert.equal(typeof window.NoodlePatchling[name], "function", "vendor/patchling-app.js has " + name);
console.log(`✓ Game step: ${Object.keys(marked).length} marked models and ${ports.split(",").length} outputs agree in the engine, the editor and the player`);
