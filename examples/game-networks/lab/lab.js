import { standalone } from "../standalone.mjs";

const $ = id => document.getElementById(id);
async function read(file) {
  const response = await fetch("../" + file, { credentials: "omit" });
  if (!response.ok) throw Error("Cannot load the game files.");
  return response.text();
}

async function start() {
  const engine = window.NanoodleEngine;
  const graph = JSON.parse(await read("noodle-graph.json"));
  const kit = window.reefNetworks.read(graph);
  const names=["collision","effects","steering"];
  const styles={collision:["rubber","stone","gel"], effects:["sparks","dust","bloom"], steering:["seek","orbit","evade"]};
  const notes={
    collision:"All three balls hit at 240 units/s. Compare the rebound and how much each ball flattens.",
    effects:"Full energy at half speed. Compare the spread, count and time in the air.",
    steering:"Each swimmer starts 58 units from the target. Compare where it ends up after 3 seconds."
  };
  const settings=Object.fromEntries(names.map(name=>[name,graph.nodes.find(n=>n.type===name+"net").fields]));
  const duration={collision:2,effects:1.6,steering:3};
  const focus={collision:.985,effects:.215,steering:2.3};
  const colors=["#75ebd3","#ffcd85","#b7a4ff"];
  const tau=2*Math.PI;
  const title=s=>s[0].toUpperCase()+s.slice(1);
  const pct=v=>Math.round(v*100)+"%";
  let kind="collision", cards=[], t=0, playing=!matchMedia("(prefers-reduced-motion:reduce)").matches;
  let last=null, frame=null;
  function circle(c,x,y,r,fill,outline,width=1){
    c.beginPath();c.arc(x,y,r,0,tau);
    if(fill){c.fillStyle=fill;c.fill();}
    if(outline){c.strokeStyle=outline;c.lineWidth=width;c.stroke();}
  }
  function stroke(c,x,y,b,d,color,width=1){
    c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.moveTo(x,y);c.lineTo(b,d);c.stroke();
  }
  function glow(c,x,y,r,color){
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+"00");
    circle(c,x,y,r,g);
  }
  function base(c){
    c.fillStyle="#0c1423";c.fillRect(0,0,360,200);
    c.fillStyle="#243349";
    for(let y=10;y<200;y+=18) for(let x=9;x<360;x+=18)c.fillRect(x,y,1.4,1.4);
    stroke(c,0,100.5,360,100.5,"#2639538f");
    stroke(c,180.5,0,180.5,200,"#26395350");
  }
  function idle(c){
    c.font="600 15px Manrope, sans-serif";c.fillStyle="#bccee3";c.textAlign="center";
    c.fillText("Raise strength to see motion",180,105);
  }
  function collision(opt,color){
    const a={x:33,y:100,r:17,vx:240,vy:0},b={x:300,y:100,r:28,mass:0};
    const h=kit.collision(a,b,{...opt,dt:1});
    const x=s=>s<h.time?a.x+a.vx*s:h.a.x+h.a.vx*(s-h.time);
    return {
      values:[["Rebound",pct(h.restitution)],["Squash",pct(h.squash)]],
      draw(c,t){
        const dt=t-h.time;
        const force=Math.max(0,1-Math.abs(dt)/.38);
        glow(c,b.x,100,82,"#7598c429");
        for(let i=0;i<12;i++){
          const angle=i*tau/12;
          stroke(c,b.x+Math.cos(angle)*39,100+Math.sin(angle)*39,b.x+Math.cos(angle)*44,100+Math.sin(angle)*44,"#6683a8",1.3);
        }
        circle(c,b.x,100,b.r+7,"#152844","#617799");
        circle(c,b.x,100,b.r,"#263c59","#a5bddb",1.8);
        circle(c,b.x,100,b.r-5,null,"#4a668c");
        for(let i=-1;i<=1;i++)stroke(c,b.x+i*7-4,111,b.x+i*7+4,89,"#afc1d8",2.2);
        if(dt>=0&&dt<.42){
          c.save();c.globalAlpha=1-dt/.42;
          circle(c,h.x,h.y,6+dt*146,null,color,2);
          for(let i=-2;i<=2;i++){
            const arc=i*.49+Math.PI;
            const length=dt*154+24;
            stroke(c,h.x+(length-9)*Math.cos(arc),h.y+(length-9)*Math.sin(arc),h.x+length*Math.cos(arc),h.y+length*Math.sin(arc),color,2);
          }
          c.restore();
        }
        const squeeze=dt>=0&&dt<h.duration?h.squash*Math.sin(dt/h.duration*Math.PI):0;
        for(let i=13;i>0;i--){
          const age=t-i*.026;
          if(age>=0)circle(c,x(age),100,1+(14-i)*.53,color+Math.floor(20+(13-i)*8).toString(16));
        }
        const px=x(t);
        glow(c,px,100,45+force*16,color+"47");
        c.save();c.translate(px,100);c.scale(1-squeeze,1+squeeze);
        const g=c.createRadialGradient(-6,-8,0,1,1,20);
        g.addColorStop(0,"#ffffff");g.addColorStop(.31,color);g.addColorStop(1,color+"ab");
        circle(c,0,0,a.r,g,color,1.4);circle(c,-6,-7,3.5,"#ffffffad");c.restore();
        const mark=h.x;
        stroke(c,mark,33,mark,53,"#7188a8");stroke(c,mark,147,mark,167,"#7188a8");
        c.fillStyle="#a2b7d0";c.font="12px 'IBM Plex Mono', monospace";c.textAlign="center";
        c.fillText(h.time.toFixed(3)+" s",mark,25);
        if(dt>0){
          c.fillStyle=color;c.textAlign="left";c.fillText(Math.round(Math.abs(h.a.vx))+" units/s",17,180);
        }
      }
    };
  }
  function effects(opt){
    const origin={x:180,y:141,nx:0,ny:-1,energy:1};
    const ps=kit.effects(origin,{...opt,scale:1});
    const duration=Math.max(0,...ps.map(p=>p.delay+p.life));
    return {
      end:duration,
      values:[["Particles",ps.length],["Last fade",duration.toFixed(2),"s"]],
      draw(c,t){
        if(!ps.length)return idle(c);
        const o=origin;
        const tint=ps[0].color;
        glow(c,o.x,o.y,65,tint+"18");
        circle(c,o.x,o.y,4,"#d0e5ff");
        circle(c,o.x,o.y,10,null,"#8197b3");
        if(t<.45){
          c.save();c.globalAlpha=1-t/.45;
          glow(c,o.x,o.y,30+t*85,"#ffefbaab");
          circle(c,o.x,o.y,10+t*125,null,"#ffeec9",1.6);c.restore();
        }
        c.save();c.lineCap="round";
        for(const p of ps){
          const age=t-p.delay;
          if(age<0)continue;
          const zoom=1.72;
          const pos=(s,v,a)=>zoom*(v*s+.5*a*s*s);
          const xAt=s=>p.x+pos(s,p.vx,p.ax);
          const yAt=s=>p.y+pos(s,p.vy,p.ay);
          // Leave fine tracks so the different arcs remain visible after the fade.
          const end=Math.min(p.life,age);
          c.globalAlpha=age<=p.life ? .22 : .15;
          c.beginPath();c.moveTo(p.x,p.y);
          c.quadraticCurveTo(p.x+p.vx*end*zoom/2,p.y+p.vy*end*zoom/2,xAt(end),yAt(end));
          c.strokeStyle=p.color;c.lineWidth=.95;c.stroke();
          if(age>p.life)continue;
          const u=age/p.life, k=1-u;
          const x=xAt(age),y=yAt(age);
          const r=.42+p.size*(1-.58*u);
          c.globalAlpha=Math.min(1,2.5*k);
          if(opt.style==="dust"){
            glow(c,x,y,r*2.4,p.color+"bb");circle(c,x,y,r*.76,p.color+"82");
          }else if(opt.style==="bloom"){
            glow(c,x,y,r*2.45,p.color+"95");circle(c,x,y,r*.48,p.color);
            if(r>2.3){stroke(c,x-r*1.55,y,x+r*1.55,y,p.color,1.6);stroke(c,x,y-r*1.55,x,y+r*1.55,p.color,1.6);}
          }else{
            const v=Math.max(0,age-.05);
            stroke(c,xAt(v),yAt(v),x,y,p.color,r*1.33);
            glow(c,x,y,r*5,p.color+"aa");circle(c,x,y,Math.min(2.4,r),"#fff4dc");
          }
        }
        c.restore();
      }
    };
  }
  function steering(opt,color){
    const target={x:130,y:100},actor={x:188,y:100,vx:0,vy:0};
    const hz=120, path=[{...actor}];
    for(let i=0;i<3*hz;i++){
      const v=kit.steering(actor,target,{...opt,speed:53,radius:58,time:i/hz,dt:1/hz});
      Object.assign(actor,v);actor.x+=v.vx/hz;actor.y+=v.vy/hz;
      path.push({...actor});
    }
    const end=path.at(-1),distance=Math.hypot(target.x-end.x,target.y-end.y);
    const length=path.slice(1).reduce((s,p,i)=>s+Math.hypot(path[i].x-p.x,path[i].y-p.y),0);
    return {
      values:[["End gap",distance.toFixed(1),"u"],["Travel",Math.round(length),"u"]],
      draw(c,t){
        const i=Math.min(path.length-1,Math.round(t*hz)),p=path[i];
        if(!opt.strength)return idle(c);
        c.save();c.setLineDash([3,6]);circle(c,target.x,target.y,58,null,"#6687afbd",1.4);c.restore();
        glow(c,130,100,33,"#e4bc7157");circle(c,130,100,10,"#442f21","#ffcb88",1.6);circle(c,130,100,4.6,"#ffda95");
        circle(c,path[0].x,path[0].y,4,null,color,1.2);
        c.beginPath();c.moveTo(path[0].x,path[0].y);
        for(let j=1;j<=i;j++)c.lineTo(path[j].x,path[j].y);
        c.strokeStyle=color+"67";c.lineWidth=2;c.stroke();
        for(let j=0;j<=i;j+=15)circle(c,path[j].x,path[j].y,2.2,color+"ab");
        c.save();c.translate(p.x,p.y);c.rotate(Math.atan2(p.vy,p.vx));
        glow(c,0,0,27,color+"55");c.beginPath();c.moveTo(13,0);c.lineTo(-9,-9);c.lineTo(-5,0);c.lineTo(-9,9);c.closePath();c.fillStyle=color;c.fill();c.restore();
        c.fillStyle="#b5c6de";c.font="12px 'IBM Plex Mono', monospace";
        c.fillText("Target",109,24);stroke(c,130,30,130,67,"#758eaa8a");
      }
    };
  }
  const methods={collision,effects,steering};
  function links(){
    $("playNow").href = "../" + window.reefNetworks.fragment(graph);
    const nodes = graph.nodes.filter(n => names.some(k => n.type === k + "net"))
      .map((n, i) => ({ ...n, name: "", x: 60 + 416 * i, y: 40 }));
    const local = { v: 1, nodes, links: [] };
    const bytes = new TextEncoder().encode(JSON.stringify(local));
    $("cards").href = "/#j=" + btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    $("download").href = "data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(local, null, 2));
  }
  function summary(){
    links();
    $("selection").innerHTML=names.map(k=>'<span class="part"><span class="wideLabel">'+title(k)+'</span><b>'+title(settings[k].style)+'</b></span>').join("");
  }
  function render(){
    const when=Math.min(duration[kind],t);
    for(const {c,model} of cards){base(c);model.draw(c,when);}
    $("time").value=String(Math.round(when/duration[kind]*1000));
    $("seconds").textContent=when.toFixed(2)+" / "+duration[kind].toFixed(2)+" s";
  }
  function tick(ms){
    frame=null;
    if(!playing||document.hidden){last=null;return;}
    if(last!==null)t+=(kind==="effects" ? .5 : 1)*Math.max(0,Math.min(.05,(ms-last)/1000));
    last=ms;
    if(t>duration[kind]+(kind==="effects" ? .05 : .35))t=0;
    render();
    frame=requestAnimationFrame(tick);
  }
  function playback(on){
    playing=on;last=null;
    const label=on?"Pause":"Play";
    $("pause").setAttribute("aria-label",label);
    $("pause").innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path stroke-width="2.5" d="'+(on?"M8 5v14m8-14v14":"M6 4v16l14-8z")+'"/></svg><span class="wide">'+label+'</span>';
    if(frame!==null)cancelAnimationFrame(frame);
    frame=playing&&!document.hidden?requestAnimationFrame(tick):null;
  }
  function refresh(){
    links();
    const f=settings[kind];
    $("levelOut").value=f.strength+"%";
    for(const [i,card] of cards.entries()){
      const opt={...f,style:card.style};
      card.model=methods[kind](opt,colors[i]);
      card.numbers.innerHTML=card.model.values.map(([name,value,unit])=>'<span class="num"><small>'+name+'</small><strong>'+value+(unit?' <span>'+unit+'</span>':"")+'</strong></span>').join("");
    }
    if(kind==="effects")duration.effects=Math.max(.55,Math.ceil(100*Math.max(...cards.map(card=>card.model.end)))/100);
    t=Math.min(t,duration[kind]);
    render();
  }
  function show(k){
    kind=k;t=focus[k];last=null;
    for(const b of document.querySelectorAll("[data-kind]"))b.setAttribute("aria-pressed",String(b.dataset.kind===kind));
    $("level").value=settings[kind].strength;
    $("seed").value=settings[kind].seed;
    $("note").textContent=notes[kind];
    $("choices").replaceChildren();
    cards=styles[kind].map(style=>{
      const el=document.createElement("label");el.className="choice";
      el.innerHTML='<input type="radio" name="style" value="'+style+'" aria-label="'+title(style)+'"><span class="row"><span class="title">'+title(style)+'</span><span aria-hidden="true" class="dot"><svg viewBox="0 0 18 18"><path d="m3 9 4 4 8-8"/></svg></span></span><span class="stage"><canvas width="720" height="400" aria-hidden="true"></canvas></span><span class="numbers"></span>';
      const input=el.querySelector("input");
      input.checked=style===settings[kind].style;
      input.onchange=()=>{settings[kind].style=style;summary();$("notice").textContent="";};
      const c=el.querySelector("canvas").getContext("2d");
      c.setTransform(2,0,0,2,0,0);
      $("choices").append(el);
      return {style,c,numbers:el.querySelector(".numbers")};
    });
    $("notice").textContent="";
    summary();refresh();
  }
  for(const b of document.querySelectorAll("[data-kind]"))b.onclick=()=>show(b.dataset.kind);
  $("level").oninput=()=>{settings[kind].strength=Number($("level").value);$("notice").textContent="";refresh()};
  function seed(n){
    const field=$("seed");
    const value=Math.max(0,Math.min(9999,Math.trunc(Number.isFinite(n)?n:settings[kind].seed)));
    field.value=value;settings[kind].seed=value;
    $("notice").textContent="";
    refresh();
  }
  $("seed").oninput=()=>{const n=$("seed").valueAsNumber;if(Number.isInteger(n)&&n>=0&&n<=9999){settings[kind].seed=n;refresh();$("notice").textContent="";}};
  $("seed").onchange=()=>seed($("seed").valueAsNumber);
  $("seed").onblur=()=>seed($("seed").valueAsNumber);
  $("seed").onkeydown=e=>{if(e.key==="Enter")$("seed").blur()};
  $("next").onclick=()=>seed((settings[kind].seed+1)%10000);
  $("pause").onclick=()=>playback(!playing);
  $("restart").onclick=()=>{t=0;render();playback(true)};
  $("time").oninput=()=>{playback(false);t=Number($("time").value)/1000*duration[kind];render()};
  document.addEventListener("visibilitychange",()=>playback(playing));
  function save(data,file){
    const html=file.endsWith(".html");
    const blob=new Blob([html?data:JSON.stringify(data,null,2)],{type:html?"text/html;charset=utf-8":"application/json"});
    const a=document.createElement("a");
    a.href=URL.createObjectURL(blob);a.download=file;
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    $("notice").textContent="Prepared "+file+" for download.";
  }
  $("saveOne").onclick=()=>save({version:1,kind,...settings[kind]},kind+"net.json");
  $("save").onclick=()=>save(graph,"glimmer-reef.noodle");
  $("saveGame").onclick = async () => {
    // Freeze both the game and the editor workflow at the moment of the click.
    const selection = structuredClone(graph);
    $("saveGame").disabled = true;
    $("notice").textContent = "Preparing Glimmer Reef…";
    try {
      const networks = {};
      for (const { from, to } of selection.links) {
        const n = selection.nodes.find(n => n.id === from.node);
        networks[to.port] = engine.gameNetwork(n.type, n.fields).network;
      }
      const source = await standalone(selection, read);
      save(engine.gamePage(source, { networks }), "glimmer-reef.html");
    } catch {
      $("notice").textContent = "Could not load the game files. Check your connection and try again.";
    } finally {
      $("saveGame").disabled = false;
    }
  };
  show(kind);
  playback(playing);
  for (const button of document.querySelectorAll("button")) button.disabled = false;
}

start().catch(() => {
  $("notice").textContent = "The networks could not load. Refresh the page to try again.";
});
