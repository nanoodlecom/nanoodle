import assert from "node:assert/strict";
import {editorVM} from "./lib/editor-vm.mjs";

const rect=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
for(const topPanel of [true,false]){
  const pill=topPanel ? rect(320,86,540,90) : rect(16,650,300,150);
  const panel={hidden:true,style:{},querySelector:()=>null,getBoundingClientRect:()=>pill,addEventListener(){}};
  const env={panX:0,panY:0,editor:{getBoundingClientRect:()=>rect(0,80,1280,750)},
    $:id=>["runlive","demopop"].includes(id)?panel:{style:{}},location:{protocol:"https:"},
    esc:String,t:String,runLiveTimer:null,runLiveSig:"",tickRunLiveClocks(){},setInterval:()=>1,applyWorld(){},redraw(){},
    liveNodeLabel:()=>({em:"",name:"Image"})};
  const n={id:"n",el:{dataset:{status:topPanel?"idle":"run"},getBoundingClientRect:()=>
    rect((topPanel?400:20)+env.panX,(topPanel?100:530)+env.panY,240,240)}};
  Object.assign(env,{graph:{nodes:[n]},selected:topPanel?n:null,runningNodes:new Set(topPanel?[]:["n"]),byId:()=>n});
  const api=editorVM(["openDemoPop","paintRunLive","clearNodePanel"],env);
  if(topPanel) api.openDemoPop(null); else api.paintRunLive();
  assert.equal(panel.hidden,false);
  const r=n.el.getBoundingClientRect();
  const area=Math.max(0,Math.min(r.right,pill.right)-Math.max(r.left,pill.left))*
    Math.max(0,Math.min(r.bottom,pill.bottom)-Math.max(r.top,pill.top));
  assert.equal(area,0);
  assert.ok(r.top>=80 && r.bottom<=830 && r.left>=0 && r.right<=1280);
  console.log("overlap:",area);
}
console.log("ok");
