// The build script supplies the same imports as the nodes and embeds the example GLBs.
stageKit();
const k = window.kit3d;
const $ = id=>document.getElementById(id);
const icon = ref=>'<svg aria-hidden="true"><use href="#'+ref+'"/></svg>';
const clamp = (x,a,b)=>Math.max(a,Math.min(b,x));
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
let hideTimer;
function say(text,ms=5000) {
  clearTimeout(hideTimer);
  $("status").textContent=text;
  $("status").hidden=!text;
  if (ms) hideTimer=setTimeout(()=>$("status").hidden=true,ms);
}
function error(e) { say(e?.message || "Could not load the model. Try a saved Skeleton GLB.", 10000); }
addEventListener("error",e=>error(e.error));
addEventListener("unhandledrejection",e=>error(e.reason));
const base = base64ToBytes(character);
const actors=[{name:"Bracken",rig:base},...extraCharacters];
const picker=$("characters");
function showActor(bytes,name){
  let index=actors.findIndex(item=>item.rig===bytes);
  if(index<0) {
    // Hold only the most recent local import alongside the bundled examples.
    index=extraCharacters.length+1;
    actors[index]={name,rig:bytes};
  }
  picker.replaceChildren(...actors.map((item,i)=>new Option(item.name,String(i))));
  picker.value=String(index);
  picker.hidden=actors.length<2;
  $("actor").classList.toggle("switch",!picker.hidden);
  $("name").textContent=name;
}
picker.onchange=async()=>{
  const next=actors[picker.selectedIndex];
  next.rig??=base64ToBytes(next.encoded);
  await generateSet(next.rig,next.name,take,speed);
  if(source!==next.rig)picker.value=String(actors.findIndex(item=>item.rig===source));
};
let source=base, figureName="Bracken", clip="Walk", take=1, speed=1, t=0;
let playing=!reduce, rotating=false, bones=false, dirty=true, scrub=false, scene;
let yaw=.63, pitch=.16, zoom=1, cameraDrag;
const overlay=$("skeleton"), ink=overlay.getContext("2d");
let view=k.view(400,400,{antialias:false});
view.canvas.id="view";
view.canvas.setAttribute("aria-label","3D preview. Drag to rotate, scroll to zoom.");
$("scene").prepend(view.canvas);
const viewEl = view.canvas;
const choose=(el,active)=>el.setAttribute("aria-pressed",String(active));
const sections = [
  ["Movement",["Idle","Walk","Run","Jump","Sneak","Sidestep","Backpedal","Limp"]],
  ["Attacks",["Punch","Jab","Kick","Slash","Throw"]],
  ["Reactions",["Block","Dodge","Duck","Flinch","Recoil","Stagger"]],
  ["Gestures",["Look","Wave","Taunt","Laugh","Bow"]],
];
const unlisted=MOVE_LIST.filter(name=>!sections.some(([,moves])=>moves.includes(name)));
if (unlisted.length) sections.push(["More",unlisted]);
const rows = new Map();
for (const [title,moves] of sections) {
  const group=document.createElement("optgroup");
  group.label=title;$("jump").append(group);
  const caption=document.createElement("h3");
  caption.textContent=title;
  $("library").append(caption);
  for(const name of moves.filter(n=>MOVE_LIST.includes(n))) {
    const b=document.createElement("button");
    b.dataset.move=name;
    b.innerHTML=icon(clipSpec(name).loop?"loopmark":"single")+name+'<span class="time"></span>';
    b.onclick=()=>{if(scene)select(name);};
    rows.set(name,b); group.append(new Option(name,name));
    $("library").append(b);
  }
}
$("jump").onchange=()=>{
  if(!scene)return;
  const name=$("jump").value;
  $("search").value="";$("search").oninput({target:$("search")});
  select(name);rows.get(name).scrollIntoView({block:"nearest", inline:"center"});
};
$("count").textContent=MOVE_LIST.length+" clips";
$("search").oninput=e=>{
  const query=e.target.value.trim().toLowerCase();
  for (const [name,b] of rows) b.hidden=!name.toLowerCase().includes(query);
  for (const h of $("library").querySelectorAll("h3")) {
    const names=sections.find(([title])=>title===h.textContent)[1];
    h.hidden=!names.some(n=>rows.has(n)&&!rows.get(n).hidden);
  }
};
for(let i=1;i<=8;i++) {
  const b=document.createElement("button");
  b.textContent=i;b.title="Take "+i;
  b.onclick=()=>{ if(i!==take) generateSet(source,figureName,i,speed); };
  $("take-buttons").append(b);
}
$("speed").onchange=()=>generateSet(source,figureName,take,parseFloat($("speed").value));
function download(filename,body,mime="model/gltf-binary") {
  const a=document.createElement("a");
  const url=URL.createObjectURL(new Blob([body],{type:mime}));
  a.href=url;a.download=filename;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),15000);
}
const title=()=>figureName+"-Take-"+take+(speed===1?"":"-"+speed+"x");
const exportOne=()=>download(title()+"-"+clip+".glb",addMoves(modelFile(source,true),moveOptions({moves:clip,take,speed})).bytes);
$("saveclip").onclick=$("saveone").onclick=exportOne;
$("all").onclick=()=>download(title()+".glb",scene.bytes);
$("every").onclick=async ()=>{
  const rig=source,rate=speed,name=figureName;
  $("every").disabled=true;
  say("Generating all 8 takes…",0);
  await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
  try {
    const moves=await addMovesAsync(modelFile(rig,true),moveOptions({take:0,speed:rate}),null,
      (done,count)=>say("Preparing "+done+" of "+count+" clips…",0));
    download(name+"-All-Takes"+(rate===1?"":"-"+rate+"x")+".glb",moves.bytes);
    say("Prepared "+moves.names.length+" clips in one GLB.");
  }catch(e){error(e);}
  finally{$("every").disabled=false;}
};
$("saverig").onclick=()=>download(figureName+"-Skeleton.glb",source);
$("raw").onclick=()=>download("Bracken.glb",base64ToBytes(original));
$("restore").onclick=()=>generateSet(base,"Bracken",1,1);
function characterName(filename) { return filename.replace(/\.glb$/i,"").replace(/[^\w.-]+/g," ").trim().slice(0,32)||"Character"; }
$("upload").onclick=()=>$("pick").click();
$("pick").onchange=async e=>{
  const file=e.target.files?.[0];e.target.value="";
  if(!file) return;
  if(file.size>LIMIT) return say("This model is larger than 30 MB.");
  const name=characterName(file.name);
  try {
    const bytes=new Uint8Array(await file.arrayBuffer());
    const parsed=modelFile(bytes,true), animated=parsed.g.animations?.length;
    // The studio works on a copy of the rest pose. Saving one motion must
    // still produce a single clip when a whole Moveset GLB is dropped here.
    if(animated)delete parsed.g.animations;
    const rig=animated?parsed.finish():bytes;
    await generateSet(rig,name,take,speed);
    if(source===rig&&animated)say("Loaded the rig. Studio downloads include only the new motions.");
  } catch(e) {error(e);}
};
$("more").onclick=$("help").onclick=$("infoMobile").onclick=()=>$("about").showModal();
$("done").onclick=()=>$("about").close();
document.addEventListener("click",e=>{ if(!e.target.closest("#exports summary")) $("exports").open=false; });
function setPlaying(value) {
  playing=value;
  const p=$("play");
  p.innerHTML=icon(playing?"pause":"start");
  p.setAttribute("aria-label",playing?"Pause":"Play");
}
$("play").onclick=()=>setPlaying(!playing);
$("scrub").oninput=e=>{t=scene.seconds*e.target.value/1000;dirty=true;};
$("scrub").onpointerdown=()=>{scrub=true;};
addEventListener("pointerup",()=>{scrub=false;});
addEventListener("pointercancel",()=>{scrub=false;});
$("joints").onclick=()=>{bones=!bones;choose($("joints"),bones);dirty=true;};
$("rotate").onclick=()=>{rotating=!rotating;choose($("rotate"),rotating);};
$("home").onclick=()=>{yaw=.63;pitch=.16;zoom=1;rotating=false;choose($("rotate"),false);dirty=true;};
viewEl.onpointerdown=e=>{
  viewEl.setPointerCapture(e.pointerId);
  cameraDrag=[e.pointerId,e.clientX,e.clientY,yaw,pitch];
  rotating=false;choose($("rotate"),false);
};
viewEl.onpointermove=e=>{
  if(!cameraDrag||cameraDrag[0]!==e.pointerId)return;
  yaw=cameraDrag[3]-(e.clientX-cameraDrag[1])*.011;
  pitch=clamp(cameraDrag[4]+(e.clientY-cameraDrag[2])*.006,-.1,1.25);dirty=true;
};
viewEl.onlostpointercapture=()=>{cameraDrag=null;};
viewEl.addEventListener("wheel",e=>{e.preventDefault();zoom=clamp(zoom*Math.exp(-.001*e.deltaY),.64,2.6);dirty=true;},{passive:false});
document.onkeydown=e=>{
  if(!$("gameArea").hidden||document.querySelector("dialog[open]")||e.altKey||e.ctrlKey||e.metaKey||e.target.matches("input,select,summary") || e.code==="Space" && e.target.matches("button:focus-visible"))return;
  if(e.code==="Space"){e.preventDefault();setPlaying(!playing);}
  if(e.code==="KeyJ")$("joints").click();
  if(/^[1-8]$/.test(e.key))$("take-buttons").children[Number(e.key)-1].click();
  if(e.key==="Escape")$("exports").open=false;
};
function select(name,offset=0) {
  clip=name;
  const a=scene.clips.get(name);
  $("clip").textContent=name;$("jump").value=name;
  $("loop").innerHTML=a.loop?icon("loopmark")+"Loop":icon("single")+"One-shot";
  for(const [key,b] of rows) choose(b,key===name);
  scene.seconds=a.seconds;
  $("length").textContent=a.seconds.toFixed(2);
  t=offset*a.seconds;dirty=true;
}
let revision=0;
async function generateSet(bytes,name,choice,rate) {
  const current=++revision;
  try {
    const file=modelFile(bytes,true);
    const ids=readRig(file).ids;
    const motions=addMoves(file,moveOptions({moves:"All",take:choice,speed:rate}));
    const model=k.model(motions.bytes);
    const clips=new Map(MOVE_LIST.map((n,i)=>[n,model.clips[i]]));
    await Promise.all([...new Set(model.parts.map(p=>p.look.picture).filter(Boolean))].map(p=>p.decode()));
    if(current!==revision)return;
    const fraction=scene&&bytes===source?Math.min(t/scene.seconds,1):0;
    source=bytes;figureName=name;take=choice;speed=rate;
    scene={model,clips,ids,bytes:motions.bytes,scale:1/model.size[1]};
    showActor(bytes,figureName);
    $("mesh").textContent=ids.length+" joints · "+model.triangles.toLocaleString("en-US")+" triangles";
    $("speed").value=speed+"×";
    for(const b of $("take-buttons").children) choose(b,Number(b.textContent)===choice);
    for(const [n,b] of rows)b.querySelector(".time").textContent=clips.get(n).seconds.toFixed(2)+" s";
    $("all").innerHTML="All "+clips.size+" clips <small>GLB</small>";
    select(clip,fraction);
    $("status").hidden=true;
  } catch(e) { $("speed").value=speed+"×";error(e); }
}
// An illuminated dial gives the shoes a real, shadow-receiving ground plane.
const {tube,group,box,ring}=k.build;
const platform=k.make(group({},
  tube(.595,.56,.043,{color:"#20393e",rough:.63},{at:[0,-.064,0],detail:80}),
  tube(.59,.595,.045,{color:"#405960",rough:.8},{at:[0,-.023,0],detail:80}),
  ring(.591,.0034,{color:"#87622d",glow:"#c49348"},{at:[0,-.042,0],detail:80}),
  ring(.544,.0024,{color:"#91a7a1",metal:.6},{at:[0,-.0008,0],detail:80}),
  ring(.409,.0014,{color:"#7d9895",metal:.6},{at:[0,-.0004,0],detail:80}),
  ...Array.from({length:60},(_,i)=>{
    const a=i*Math.PI/30,major=i%5===0;
    return box([major?.006:.003,.002,major?.035:.015],
      {color:major?"#e4b974":"#8ea6a1",glow:i===0?"#fbbf46":"#000000"},
      {at:[.504*Math.sin(a),.0002,.504*Math.cos(a)],turn:6*i});
  })));
new ResizeObserver(()=>{
  const w=viewEl.clientWidth,h=viewEl.clientHeight;
  const pixel=Math.min(2,Math.max(1.5,devicePixelRatio),1800/Math.max(1,w),1300/Math.max(1,h));
  viewEl.width=overlay.width=Math.max(1,Math.round(w*pixel));
  viewEl.height=overlay.height=Math.max(1,Math.round(h*pixel));dirty=true;
}).observe($("scene"));
function draw() {
  const {model,clips,scale,ids,seconds}=scene;
  const a=clips.get(clip);
  const w=viewEl.width,h=viewEl.height;
  const small=viewEl.clientWidth<550;
  const center=small?.56:.5;
  const distance=3.2;
  const eye=[Math.sin(yaw)*distance*Math.cos(pitch),center+distance*Math.sin(pitch),Math.cos(yaw)*distance*Math.cos(pitch)];
  const state={model,scale,clip:a.name,time:Math.min(t,a.seconds),loop:false};
  view.draw({eye,look:[0,center,0],flat:Math.max(small?1.48:1.32,1.12*h/w)/zoom,
    near:.02,far:10,shadowSize:1.36,light:["#b7d8ed","#957764"],
    sun:{from:[3.2*Math.sin(yaw+.86),4,3.2*Math.cos(yaw+.86)],power:2.65,color:"#fff6e8"},
    things:[{model:platform},state]});
  ink.clearRect(0,0,w,h);
  if(bones) {
    const matrices=k.pose(model,state),points=ids.map(id=>view.project([12,13,14].map(j=>matrices[id][j]*scale)));
    const d=clamp(w/viewEl.clientWidth,1,2);
    ink.lineCap="round";ink.lineJoin="round";
    for (const [color,width] of [["#0d2627ed",5],["#8afde8",2.3]]) {
      ink.beginPath();ink.strokeStyle=color;ink.lineWidth=width*d;
      for(let i=1;i<points.length;i++){
        const [x,y]=points[PARENTS[i]];
        ink.moveTo(x,y);ink.lineTo(points[i][0],points[i][1]);
      }
      ink.stroke();
    }
    for (const [x,y] of points) {
      ink.beginPath();ink.arc(x,y,3.6*d,0,Math.PI*2);
      ink.fillStyle="#ffdf86";ink.strokeStyle="#142b2c";ink.lineWidth=1.5*d;
      ink.fill();ink.stroke();
    }
  }
  $("scrub").value=1000*Math.min(1,t/seconds);
  $("now").textContent=Math.min(t,seconds).toFixed(2);
}
let last=performance.now();
function frame(now) {
  const dt=clamp((now-last)/1000,0,.1);last=now;
  if(scene&&$("gameArea").hidden&&!document.hidden) {
    if(rotating)yaw+=dt*.39;
    if(playing&&!scrub) {
      t+=dt;
      const period=scene.seconds+(scene.clips.get(clip).loop?0:.29);
      if(t>=period)t%=period;
    }
    if(playing||rotating||dirty) {dirty=false;draw();}
  }
  requestAnimationFrame(frame);
}
let game;
const frameEl=document.querySelector("iframe");
$("launch").onclick=()=>{
  if(!scene)return;
  const motions=speed===1?scene.bytes:addMoves(modelFile(source,true),moveOptions({take})).bytes;
  game=gamePage(gameSource,{art:{model:"data:model/gltf-binary;base64,"+bytesToBase64(motions)}});
  frameEl.srcdoc=game;$("gameArea").hidden=false;
  frameEl.onload=()=>frameEl.focus();
};
$("savegame").onclick=()=>download("Bramble-Run.html",game,"text/html");
$("return").onclick=()=>{frameEl.removeAttribute("srcdoc");$("gameArea").hidden=true;dirty=true;};
setPlaying(!reduce);
generateSet(base,"Bracken",1,1);
requestAnimationFrame(frame);
