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
console.log("run started:",started);
console.log("sign-in pill:",!el(ctx,"demopop").hidden);
console.log(message);
vm.runInContext('byId("source").fields.text="a red boat"',ctx);
ctx.runAll();
assert.equal(started,true,"a valid text wire supplies the image prompt");
console.log("ok");
