import assert from "node:assert/strict";
import { editorVM } from "./lib/editor-vm.mjs";

for (const [width,height] of [[1440,1000],[500,900],[390,740]]) {
  for (const path of ["spawnCenter","quickSpawn"]) {
    const editor = {clientWidth:width,clientHeight:height-150,
      getBoundingClientRect:()=>({left:0,top:90,right:width,bottom:height-60})};
    const delBottom = width <= 500 ? 135 : 0;
    const type = width < 400 ? "transitionimage" : "image";
    const anchor = {id:"text",type:"text",fields:{text:"BLOOM"},x:width-260,y:height-310,el:{offsetWidth:245,offsetHeight:160}};
    const port = {dataset:{node:"text",port:"text",dir:"out",ptype:"text"}};
    const env = {editor, selected:anchor, graph:{nodes:[anchor],links:[]}, panX:0,panY:0,scale:1,spawnN:0,undoMuted:false,
      $:id=>id==="delnode"
        ? {offsetHeight:delBottom ? 40 : 0,getBoundingClientRect:()=>({bottom:delBottom})}
        : {offsetHeight:40,getBoundingClientRect:()=>({top:id==="controlbar"?height-130:height-66})},
      addNode(type,x,y){
        const n={id:"image",type,x,y,el:{offsetWidth:type==="transitionimage"?350:300,offsetHeight:type==="transitionimage"?600:420,style:{},querySelectorAll:()=>[]}};
        env.graph.nodes.push(n); return n;
      },
      geoOn:()=>true, geoAnim:0, window:{}, geoWireNew:()=>false, geoEnter(){}, byId:()=>anchor,
      select:n=>{env.selected=n;}, applyWorld(){}, redraw(){}, save(){}, separateOnAdd(){}, rememberAdd(){},
      dismissHint(){}, pushUndo(){},
    };
    const api=editorVM(["spawnCenter","quickSpawn","spawnFirstSeat","geoSettleNew","geoMeasure","geoFreeSlot","geoOverlap","revealAddedNode"],env);
    if(path==="spawnCenter") api.spawnCenter(type);
    else api.quickSpawn(type,width-15,height-155,"out","text",port);
    const n=env.selected;
    assert.equal(n.type,type);
    assert.ok(n.x>=anchor.x+anchor.el.offsetWidth);
    const x=n.x*env.scale+env.panX, y=n.y*env.scale+env.panY+90;
    const rect={left:x,top:y,right:x+n.el.offsetWidth*env.scale,bottom:y+n.el.offsetHeight*env.scale};
    const visible=x>=0 && y>=Math.max(90,delBottom) && rect.right<=width && rect.bottom<=height-130;
    console.log(width+"x"+height,path,JSON.stringify(rect),"visible:",visible);
    assert.ok(visible);
  }
}
console.log("ok");
