#!/usr/bin/env node
// A result that makes its card taller moves the cards below it down, by just enough, and leaves the rest alone.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const index = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../index.html"), "utf8");
const source = name => {
  const start = index.indexOf(`\nfunction ${name}(`), end = index.indexOf("\n}\n", start);
  assert.ok(start>0 && end>start, `index.html has ${name}()`);
  return index.slice(start, end+2);
};

const run = vm.createContext({});
new vm.Script(source("roomBelow"), { filename:"index.html#roomBelow" }).runInContext(run);
const card = (id, x, y, h=200, w=260) => ({ id, x, y, w, h });
const room = (cards, id) => Object.fromEntries(run.roomBelow(cards, id));

assert.deepEqual(room([card("a",0,0,500), card("b",0,300)], "a"), { b:524 }, "the card in the way goes below the result");
assert.deepEqual(room([card("a",0,0,500), card("b",0,540)], "a"), {}, "a card with room stays");
assert.deepEqual(room([card("a",0,0,500), card("b",400,300), card("c",230,300)], "a"), {}, "other columns stay, also one that touches the edge");
assert.deepEqual(room([card("a",0,300,500), card("b",0,0,290)], "a"), {}, "nothing above moves");
assert.deepEqual(room([card("a",0,0,500), card("b",10,20)], "a"), {}, "cards put on top of each other by hand stay so");
assert.deepEqual(room([card("a",0,0,500), card("c",0,560), card("b",0,300)], "a"), { b:524, c:748 }, "what would be covered next moves too, in order");
assert.deepEqual(room([card("a",0,0,500), card("b",150,300), card("c",330,520)], "a"), { b:524, c:748 }, "also over the edge of a column");
assert.deepEqual(room([card("a",0,0,500), card("b",0,300), card("c",0,2000)], "a"), { b:524 }, "a card far below stays");
assert.deepEqual(room([card("a",0,0)], "gone"), {});

// The editor's part: only after a run, once per growth, without an undo step of its own.
const made = (id, y, result) => {
  const el = { isConnected:true, offsetWidth:260, dataset:{ status:"done" }, style:{ left:"0px", top:y+"px" }, result,
    get offsetHeight(){ return 200+this.result; }, querySelector(){ return { offsetHeight:this.result }; } };
  return { id, x:0, y, el };
};
const a = made("a", 0, 0), b = made("b", 250, 0), calls = { save:0, slid:[] };
const ctx = vm.createContext({ graph:{ nodes:[a,b] }, byId:id=>[a,b].find(n=>n.id===id), save(){ calls.save++; },
  slideCards(starts){ calls.slid.push(...starts.keys()); }, pushUndo(){ assert.fail("no undo step of its own"); } });
new vm.Script(source("roomBelow")+source("makeResultRoom"), { filename:"index.html#makeResultRoom" }).runInContext(ctx);
const settle = result => { a.el.result = result; ctx.makeResultRoom(a); };
settle(300); assert.equal(b.y, 250, "a result that comes back with the page moves nothing");
a._resultH = a.el.result = 0;                                    // what setStatus(n,"run") notes
a.el.dataset.status = "run"; settle(30); assert.equal(b.y, 250, "nothing moves while the step runs");
a.el.dataset.status = "done"; settle(60); assert.equal(b.y, 284);
settle(300); assert.equal(b.y, 524, "a picture that gets its height later still makes room");
b.y = 300; settle(300); assert.equal(b.y, 300, "a card that was put back stays there until the result grows again");
settle(100); assert.equal(b.y, 300, "a smaller result pulls nothing up");
assert.deepEqual([calls.save, calls.slid.length], [2, 2]);

assert.match(source("setStatus"), /status==="run" && n\.el\.dataset\.status!=="run"\) n\._resultH/);
console.log("✓ results make room: covered cards move down, everything else stays");
