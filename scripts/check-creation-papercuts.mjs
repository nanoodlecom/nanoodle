import assert from "node:assert/strict";
import {editorVM, editorSource} from "./lib/editor-vm.mjs";
import {loadEngine} from "./play-engine.mjs";

const panel={ classList:{contains:()=>true,toggle(){}},offsetWidth:320,offsetHeight:480,style:{setProperty(k,v){this[k]=v;}} };
const card={getBoundingClientRect:()=>({bottom:380,left:260,width:420})};
const view = {offsetTop:0,height:900};
const env={window:{visualViewport:view},addPoint:null,editor:{getBoundingClientRect:()=>({bottom:840})},
  $:id=>id==="addpop"?panel:id==="addbtn"?card:{closest:()=>card}};
const {positionAddMenu} = editorVM(["positionAddMenu"],env);
positionAddMenu();
assert.equal(panel.style["--add-top"],"386px");
assert.equal(panel.style["--add-left"],"310px");
assert.equal(panel.style["--add-room"],"446px");
// A phone keyboard can leave no room under the card. The search and
// choices must stay above the keyboard and usable in that case too.
view.height = 340;
panel.offsetHeight = 276;
positionAddMenu();
assert.equal(panel.style["--add-top"],"56px");
assert.equal(panel.style["--add-room"],"276px");
console.log("✓ Add node fits under the card or above a software keyboard");

const defs=["resolution","aspect","duration"].map(f=>({f,label:f,def:"16:9",options:[["16:9","16:9 (Landscape)"]]}));
const box={querySelectorAll:()=>[]};
editorVM(["refreshDims"],{DIM_NODES:{ivideo:true},dimDefs:()=>defs,applyDimFields(){},
  esc:String,t:String,translateTree(){},updateNodePrice(){}}).refreshDims({type:"ivideo",el:{querySelector:()=>box},fields:{}});
assert.ok(box.innerHTML.includes('data-df="aspect"'));
assert.ok(!box.innerHTML.includes('class="two"'));
assert.ok(box.innerHTML.includes("16:9 (Landscape)"));
console.log("b ok");

// Text→Video and other nodes: a long choice in the first pair also gets full rows; short ones keep the pair.
const dimBox=(defs,type)=>{const b={querySelectorAll:()=>[]};
  editorVM(["refreshDims"],{DIM_NODES:{[type]:true},dimDefs:()=>defs,applyDimFields(){},
    esc:String,t:String,translateTree(){},updateNodePrice(){}}).refreshDims({type,el:{querySelector:()=>b},fields:{}});return b.innerHTML;};
const pair=(a,b)=>[{f:"resolution",label:"r",def:"720p",options:[["720p",a]]},{f:"aspect",label:"a",def:"x",options:[["x",b]]}];
assert.ok(!dimBox(pair("720p","Landscape (16:9)"),"tvideo").includes('class="two"'));
assert.ok(dimBox(pair("720p","16:9"),"tvideo").includes('class="two"'));
assert.ok(dimBox(pair("1:1","1"),"image").includes('class="two"'));
console.log("b2 ok");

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
