import assert from "node:assert/strict";
import {bootEditor, graphHash, ORIGIN, el} from "./check-create-app.mjs";

const graph={nodes:[{id:"t",type:"text",name:"Brief",x:0,y:0,fields:{text:"Boat"}},
  {id:"i",type:"image",x:400,y:0,fields:{}}],links:[{id:"l1",from:{node:"t",port:"text"},to:{node:"i",port:"prompt"}}]};
const ctx=await bootEditor(ORIGIN+await graphHash(graph),{},{});
const counts=()=>{const g=ctx.serializeGraph(); return [g.nodes.length,g.links.length];};
const before=counts();
ctx.deleteNodes(["t"]);
assert.deepEqual(counts(),[1,0]);
assert.equal(el(ctx,"wscloseundo-text").textContent,"Deleted Brief");
assert.equal(el(ctx,"wscloseundo").hidden,false);
el(ctx,"wscloseundo-action").onclick();
assert.deepEqual(counts(),before);
assert.deepEqual(JSON.parse(JSON.stringify(ctx.serializeGraph().links)),graph.links);
console.log("Deleted Brief · Undo","before:",before,"after:",counts());
ctx.deleteNodes(["t","i"]);
assert.deepEqual(counts(),[0,0]);
el(ctx,"wscloseundo-action").onclick();
assert.deepEqual(counts(),before);
console.log("ok");
