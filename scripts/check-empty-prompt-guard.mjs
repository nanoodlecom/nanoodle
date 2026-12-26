import assert from "node:assert/strict";
import {bootEditor, graphHash, ORIGIN, el} from "./check-create-app.mjs";
import vm from "node:vm";

const graph={nodes:[{id:"source",type:"text",x:0,y:0,fields:{text:"  "}},
  {id:"sink",type:"image",x:360,y:0,fields:{}}],
  links:[{id:"l1",from:{node:"source",port:"text"},to:{node:"sink",port:"prompt"}}]};
const ctx=await bootEditor(ORIGIN+await graphHash(graph),{},{});
let started=false, message="", invalid=false;
ctx.runGroup=()=>{started=true;ctx.openDemoPop(null);};
ctx.flash=s=>{message=s;};
el(ctx,"demopop").hidden=true;
vm.runInContext('byId("source")',ctx).el.querySelector=()=>({focus(){},setAttribute(k,v){invalid=k==="aria-invalid" && v==="true";}});
ctx.runAll();
assert.equal(started,false);
assert.equal(el(ctx,"demopop").hidden,true);
assert.equal(message,"add a prompt to Text");
assert.ok(invalid);
// An optional Text left empty brings no prompt, so the one on the card counts.
vm.runInContext('byId("source").fields.optional=true; byId("sink").el.querySelector=()=>null',ctx);
ctx.runAll();
assert.equal(started,false);
assert.equal(message,"add a prompt to Image");
vm.runInContext('byId("sink").fields.prompt="a red boat"',ctx);
ctx.runAll();
assert.equal(started,true,"a typed prompt under an empty optional Text runs");
started=false; vm.runInContext('byId("sink").fields.prompt=""; byId("source").fields.optional=false',ctx);
console.log("run started:",started);
console.log("sign-in pill:",!el(ctx,"demopop").hidden);
console.log(message);
// A step that may not run is asked when its turn comes: one optional Text can say what to make and whether to make it.
started=false; message="";
vm.runInContext('byId("source").fields.optional=true; graph.links.push({id:"l2",from:{node:"source",port:"text"},to:{node:"sink",port:"runIf"}})',ctx);
ctx.runAll();
assert.equal(started,true,"a step that is switched off does not hold up the run: "+message);
started=false; vm.runInContext('graph.links.pop(); byId("source").fields.optional=false',ctx);
vm.runInContext('byId("source").fields.text="a red boat"',ctx);
ctx.runAll();
assert.equal(started,true,"a valid text wire supplies the image prompt");
console.log("ok");
