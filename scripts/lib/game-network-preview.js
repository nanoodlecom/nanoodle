// A single shot on demand. The editor and saved apps play the same local kit
// that Game receives. Reopening a card leaves a still, with no animation loop.
function ensureNetworkPreviewStyle(){
  if(document.getElementById("network-preview-style")) return;
  const style = document.createElement("style");
  style.id = "network-preview-style";
  style.textContent = [
    "button[data-network-preview]{ display:block; width:100%; max-width:32rem; padding:0; margin:0 auto; border:1px solid #33425c; border-radius:.6rem; overflow:hidden; cursor:pointer; position:relative; background:#0d1323 }",
    "button[data-network-preview]:is(:hover,:focus-visible){ border-color:var(--accent); outline:2px solid var(--accent); outline-offset:1px }",
    "button[data-network-preview] canvas{ display:block; width:100%; height:auto }",
    "button[data-network-preview] span{ position:absolute; bottom:.42rem; right:.42rem; background:#202b42; color:#e4eefb; font-size:.8rem; line-height:1.75rem; width:1.75rem; text-align:center; border-radius:50% }",
    "button[data-network-preview]:is([data-playing],[hidden]) span, button[data-network-preview][hidden]{ display:none }",
    "button[data-network-preview][data-still]{ cursor:default }",
    "button[data-network-preview][data-still] span{ inset:0; display:grid; place-items:center; width:auto; padding:.75rem; line-height:1.4; background:none }",
    "details[data-network-recipe] summary{ cursor:pointer; font-size:.83rem; padding:.45rem 0 .15rem; font-weight:600; color:var(--ink) }",
    "details[data-network-recipe] summary:hover{ color:var(--accent) }",
    "details[data-network-recipe] :is(.rtext,.text){ margin-top:.35rem; overflow-wrap:anywhere; font:.78rem/1.55 ui-monospace,monospace }"
  ].join("\n");
  document.head.append(style);
}

function networkPreviewButton(){
  ensureNetworkPreviewStyle();
  const label = esc(t("Play preview"));
  return '<button type="button" data-network-preview title="'+label+'" aria-label="'+label+'">'
    + '<canvas width="640" height="224" aria-hidden="true"></canvas><span aria-hidden="true">▶</span></button>';
}

// Keep raw JSON available for inspection and copy, without wrapping it
// over the controls on narrow cards.
function networkRecipeDetails(text, recipe){
  let settings;
  try{ settings=JSON.parse(recipe); } catch{ return; }
  const voice = settings?.kind==="voice";
  const labels = voice ? [settings.speaker, settings.delivery] : [settings?.style];
  if(labels.some(value=>typeof value!=="string" || !value)) return;
  if(voice ? !Number.isInteger(settings.pace) : !Number.isInteger(settings.strength) || !Number.isInteger(settings.seed)) return;
  const details = document.createElement("details"), label = document.createElement("summary");
  details.dataset.networkRecipe="";
  const title = value=>t(value[0].toUpperCase()+value.slice(1));
  const parts = voice ? [settings.pace+"%"] : [settings.strength+"%", t("Seed")+" "+settings.seed];
  label.textContent = [...labels.map(title), ...parts].join(" · ");
  text.replaceWith(details);
  details.append(label,text);
}

function networkPreview(button, type, recipe, animate=false){
  if(button.stopNetwork) button.stopNetwork();
  const kind = type.slice(0,-3);
  const kit = window.NanoodleEngine.gameKit({[kind]:recipe});
  const c = button.querySelector("canvas").getContext("2d");
  const tau = Math.PI*2, cyan = "#65e9d0", gold = "#ffbe73";
  c.setTransform(2,0,0,2,0,0);
  const dot = (x,y,r,color)=>{
    c.beginPath(); c.arc(x,y,r,0,tau); c.fillStyle=color; c.fill();
  };
  const ring = (x,y,r,color,width=1.7)=>{
    c.beginPath(); c.arc(x,y,r,0,tau); c.strokeStyle=color; c.lineWidth=width; c.stroke();
  };
  const grid = ()=>{
    c.fillStyle="#0d1323"; c.fillRect(0,0,320,112);
    c.fillStyle="#202b42";
    for(let y=8;y<112;y+=16) for(let x=16;x<320;x+=16) c.fillRect(x-.75,y-.75,1.5,1.5);
  };
  // At zero strength steering starts at rest and effects emit no particles.
  // An empty panel here looks like a broken preview.
  const idle = kind!=="collision" && !kit.settings[kind].strength;
  const label = idle ? t("Raise Strength (%) to see motion.") : t("Play preview");
  button.title = label;
  button.setAttribute("aria-label", label);
  button.toggleAttribute("data-still",idle);
  button.querySelector("span").textContent = idle ? label : "▶";
  button.disabled = idle;
  if(idle){ grid(); button.onclick = null; return; }
  let draw, still, length;
  if(kind==="collision"){
    const a = { x:46, y:56, vx:206, vy:0, r:15 }, b = { x:220, y:56, r:23, mass:0 };
    const when = (b.x-b.r-a.r-a.x)/a.vx;
    const hit = kit.collision({ ...a, x:b.x-b.r-a.r }, b);
    const position = time=>time<when ? a.x+a.vx*time : hit.a.x+hit.a.vx*(time-when);
    still=when+Math.min(.062,hit.duration*.42); length=1.45;
    draw = time=>{
      const elapsed = time-when, progress = elapsed/Math.max(.01,hit.duration);
      const squash = progress>0 && progress<1 ? hit.squash*Math.sin(Math.PI*progress) : 0;
      for(let i=8;i>0;i--) dot(position(Math.max(0,time-i*.047)),a.y,12-i,cyan+"60");
      dot(b.x,b.y,b.r,"#4b362e"); ring(b.x,b.y,b.r,gold,2);
      ring(b.x,b.y,15,gold+"80"); dot(b.x,b.y,4,gold);
      if(elapsed>0 && elapsed<.28) ring(hit.x,hit.y,6+elapsed*126,"rgba(255,215,150,"+(1-elapsed/.28)+")",2);
      c.save(); c.translate(position(time),a.y); c.scale(1-squash,1+squash);
      dot(0,0,a.r,cyan); dot(-4,-5,4,"#ccfff5"); c.restore();
    };
  }else if(kind==="effects"){
    const style = kit.settings.effects.style, scale = {sparks:1.2, dust:1.38, bloom:1.32}[style];
    const burst = kit.effects({x:160,y:56,energy:1},{scale});
    // Fast sparks dissipate while the slower dust cloud is still opening.
    still={sparks:.165, dust:.4, bloom:.31}[style];
    length=Math.max(still,...burst.map(p=>p.delay+p.life))+.1;
    const glow = (x,y,r,color)=>{
      const g = c.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,color); g.addColorStop(1,color.slice(0,7)+"00");
      dot(x,y,r,g);
    };
    const px = (p,t)=>p.x+t*(p.vx+.5*p.ax*t), py = (p,t)=>p.y+t*(p.vy+.5*p.ay*t);
    draw = time=>{
      c.save(); c.lineCap="round";
      c.globalAlpha = 1-time/length;
      glow(160,56,58,{sparks:"#ff6e3380", dust:"#c5987480", bloom:"#5fccff80"}[style]);
      for(const p of burst){
        const t=time-p.delay;
        if(t<0 || t>=p.life) continue;
        const fade=1-t/p.life, r=p.size*fade, x=px(p,t), y=py(p,t);
        c.globalAlpha=Math.min(1,fade*2);
        if(style==="dust"){
          // Soft overlapping puffs follow the particle as it settles.
          glow(x,y,r*4,p.color); glow(x+r*1.7,y-r,r*2.8,p.color+"c0");
          dot(x,y,r*.75,p.color);
        }else if(style==="bloom"){
          // Point each petal along its own direction of travel.
          glow(x,y,r*4,p.color+"90");
          c.save(); c.translate(x,y); c.rotate(Math.atan2(p.vy+t*p.ay,p.vx+t*p.ax));
          c.fillStyle=p.color; c.beginPath(); c.moveTo(-r*3,0);
          c.quadraticCurveTo(0,-r*2.6,r*2,0); c.quadraticCurveTo(0,r*2.6,-r*3,0); c.fill();
          dot(0,0,r*.6,"#fff"); c.restore();
        }else{
          const before=Math.max(0,t-.068);
          glow(x,y,r*4,p.color+"b0");
          c.strokeStyle=p.color; c.lineWidth=Math.max(.5,r*1.8);
          c.beginPath(); c.moveTo(px(p,before),py(p,before)); c.lineTo(x,y); c.stroke();
          dot(x,y,r*1.12,"#fff7da");
        }
      }
      c.restore();
    };
  }else{
    const mode = kit.settings.steering.style;
    const target={x:mode==="seek" ? 234 : 160,y:56};
    const a={x:mode==="seek" ? 54 : 121,y:60,vx:0,vy:0};
    const trail=[{...a}], dt=1/60;
    length=mode==="evade" ? 1.22 : 2.4;
    still=length*.6;
    // Integrate at the game's fixed time step, independent of screen refresh.
    draw = time=>{
      const frame=Math.floor(time/dt);
      while(trail.length<=frame){
        const v=kit.steering(a,target,{time:(trail.length-1)*dt,speed:96,radius:36,dt});
        Object.assign(a,v); a.x+=a.vx*dt; a.y+=a.vy*dt; trail.push({...a});
      }
      ring(target.x,target.y,36,gold+"75"); ring(target.x,target.y,10,gold,2); dot(target.x,target.y,4,gold);
      const here=trail[frame];
      c.save();
      for(let i=0;i<frame;i+=5){
        c.globalAlpha=.35+.65*i/frame; dot(trail[i].x,trail[i].y,2.5,cyan);
      }
      c.globalAlpha=1;
      c.translate(here.x,here.y); c.rotate(Math.atan2(here.vy,here.vx));
      c.fillStyle=cyan; c.beginPath(); c.moveTo(14,0); c.lineTo(-10,10); c.lineTo(-5,0); c.lineTo(-10,-10); c.fill();
      c.restore();
    };
  }
  const paint = time=>{ grid(); draw(time); };
  let frame;
  button.stopNetwork = ()=>{
    if(frame) cancelAnimationFrame(frame);
    delete button.dataset.playing;
  };
  const play = button.onclick = ()=>{
    button.stopNetwork();
    const start=performance.now();
    button.dataset.playing="";
    const tick = stamp=>{
      if(!button.isConnected){ button.stopNetwork(); return; }
      const time=Math.max(0,(stamp-start)/1000);
      if(time>=length){ paint(still); button.stopNetwork(); return; }
      paint(time);
      frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
  };
  paint(still);
  if(animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) play();
}
