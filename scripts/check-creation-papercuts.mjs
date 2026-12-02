import assert from "node:assert/strict";
import {editorVM, editorSource} from "./lib/editor-vm.mjs";
import {loadEngine} from "./play-engine.mjs";

const panel={ classList:{add(){}},offsetWidth:320,style:{setProperty(k,v){this[k]=v;}} };
const card={getBoundingClientRect:()=>({bottom:380,left:260,width:420})};
const env={innerWidth:1000,editor:{getBoundingClientRect:()=>({bottom:840})},buildAddMenu(){},
  matchMedia:()=>({matches:true}),$:id=>id==="addpop"?panel:{closest:()=>card}};
editorVM(["openCardAddMenu"],env).openCardAddMenu({stopPropagation(){}});
assert.equal(panel.style["--card-top"],"386px");
assert.equal(panel.style["--card-left"],"310px");
console.log("a ok");

const defs=["resolution","aspect","duration"].map(f=>({f,label:f,def:"16:9",options:[["16:9","16:9 (Landscape)"]]}));
const box={querySelectorAll:()=>[]};
editorVM(["refreshDims"],{DIM_NODES:{ivideo:true},dimDefs:()=>defs,applyDimFields(){},
  esc:String,t:String,translateTree(){},updateNodePrice(){}}).refreshDims({type:"ivideo",el:{querySelector:()=>box},fields:{}});
assert.ok(box.innerHTML.includes('data-df="aspect"'));
assert.ok(!box.innerHTML.includes('class="two"'));
assert.ok(box.innerHTML.includes("16:9 (Landscape)"));
console.log("b ok");

const notices=[];
editorVM(["runAll"],{graph:{nodes:[{type:"comment"}]},malformedNodeRecordError:()=>null,t:String,
  flash:msg=>notices.push(msg)}).runAll();
assert.deepEqual(notices,["nothing to run — notes don't run; add a node"]);
console.log("c ok");

const app=loadEngine(ctx=>ctx.localStorage.getItem=()=>null,{prepareRuntime:src=>
  src.replace("return { mount, runGraph,","return { fieldHtml, mount, runGraph,")});
const [input]=app.deriveInputs({nodes:[{id:"t",type:"text",fields:{}}],links:[]});
assert.equal(input.label,"Prompt");
const html=app.fieldHtml(input,0,"in",false,null);
assert.match(html,/>Prompt<\/label>/);
assert.ok(editorSource.includes('data-f="text" placeholder="'+input.example+'"'));
assert.ok(html.includes('placeholder="'+input.example+'"'));
console.log("d ok");
