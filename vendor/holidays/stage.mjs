// Shared parts for the holiday files in this folder: a layer behind the canvas, decorations on the real wires
// and cards, and a small particle sky. index.html picks the file for the visitor's date and calls its default export.
//
// Nothing here writes to the graph, the camera, storage or an export. Everything sits below the wires, ignores the
// pointer, and is taken away by remove(). With reduced motion or no graphics card the scene is a still picture.

const NS = "http://www.w3.org/2000/svg";
const MAX_WIRES = 160;              // past this a workflow is busy enough already
const LIGHT = 24;                   // up to this many wires the decorations keep up with every movement
const LIVE = 45000, REST = 120000;  // the scene moves for a while, then rests, so an idle tab costs nothing
const byId = id => document.getElementById(id);
const between = (a, b) => a + Math.random()*(b-a);
const pick = list => list[Math.random()*list.length|0];
// Without a graphics card the browser redraws the whole window in software for every frame, and the editor stalls.
// Those visitors get the still picture, like visitors who ask for less motion.
let card;
function graphicsCard(){
  if(card != null) return card;
  try{
    const gl = new OffscreenCanvas(1, 1).getContext("webgl", { failIfMajorPerformanceCaveat:true, powerPreference:"low-power" });
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    card = !!gl && !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }catch(_){ card = false; }
  return card;
}
export const moving = () => matchMedia("(prefers-reduced-motion: no-preference)").matches && graphicsCard();
export const svgUrl = svg => `url("data:image/svg+xml,${encodeURIComponent(svg.replace(/^<svg /, `<svg xmlns="${NS}" `))}")`;

// A greeting written along a loose noodle, in the left corner scene. Long translations get smaller letters.
export function lettering(words, y){
  const wide = [...words].reduce((n, c)=> n+(c>"\u2fff" ? 1 : .57), 0), size = Math.min(37, 292/wide);
  return `<defs><path id="hd-line" d="M10 ${y+6}C70 ${y-20} 120 ${y+22} 170 ${y}S270 ${y-12} 316 ${y-2}"/></defs>
    <path d="M8 ${y+22}C70 ${y-4} 120 ${y+38} 170 ${y+16}S270 ${y+4} 312 ${y+14}" fill="none" stroke="#50627e" stroke-width="2"/><use href="#fest-bead" x="8" y="${y+22}" color="var(--ice)"/><use href="#fest-bead" x="312" y="${y+14}" color="var(--rose)"/>
    <text class="hd-greeting" font-size="${size}" fill="url(#fest-ink)"><textPath href="#hd-line">${words}</textPath></text>`;
}

const BASE = `
#holidays .hd{ position:absolute; inset:0 }
#holidays .hd-sky, #holidays .hd-wires{ position:absolute; inset:0; width:100%; height:100% }
#holidays .hd-wires path[style]{ fill:none; stroke-linecap:round; stroke-width:var(--hd-size); stroke-dasharray:var(--hd-long) calc(var(--hd-gap)*var(--hd-n) - var(--hd-long));
  stroke-dashoffset:calc(var(--hd-gap)*(var(--hd-n)*2 - var(--i) - .6)) }   /* the first one keeps clear of the port */
#holidays .hd-tip[hidden], #holidays .hd-busy .hd-wires, #holidays .hd-busy .hd-sky{ display:none }
#holidays .hd-ground{ left:0; bottom:0; width:100%; opacity:.55 }
#world.starter-resting ~ #canvashint:not([hidden]) ~ #holidays .hd-ground, #emptycanvas:not([hidden]) ~ #holidays .hd-ground{ opacity:1 }
#holidays .hd-greeting{ font-family:var(--nano-font-display,"Righteous",system-ui,sans-serif) }
#holidays .hd [hidden]{ display:none }
#top .hd-hat{ position:absolute; pointer-events:none; overflow:visible }
#editor[data-day] .node::before{ pointer-events:none }
@media (prefers-reduced-motion:no-preference){
  #holidays .hd{ animation:fadeIn .8s ease-out }
  #holidays .hd-live .hd-wires path[style]{ animation:hd-twinkle 3s steps(2) calc(var(--i)*-1s) infinite alternate }
  #holidays .hd-running .hd-wires path[style]{ animation:hd-chase calc(var(--hd-n)*.28s) steps(var(--hd-n)) infinite }
  @keyframes hd-twinkle{ to{ opacity:.3 } }
  @keyframes hd-chase{ to{ stroke-dashoffset:calc(var(--hd-gap)*(var(--hd-n) - var(--i) - .6)) } }
}
@media (forced-colors:active), print{ #top .hd-hat, #editor[data-day] .node::before{ display:none } }
`;

// ---------------------------------------------------------------- the sky

// Shapes are drawn about 0,0 at roughly one unit across.
const SHAPES = {
  dot(g){ g.arc(0, 0, .5, 0, 7); },
  strip(g){ g.rect(-.5, -.2, 1, .4); },
  star(g){ g.moveTo(0, -.5); for(const [x, y] of [[.38, 0], [0, .5], [-.38, 0], [0, -.5]]) g.quadraticCurveTo(0, 0, x, y); },
};

function makeSky(root, shapes){
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d", { willReadFrequently:true });
  if(!g) return { fall(){}, burst(){}, launch(){}, hold(){}, clear(){}, wake(){} };
  canvas.className = "hd-sky";
  root.append(canvas);
  const paths = { ...SHAPES, ...shapes }, parts = [], falls = [];
  let frame = 0, last = 0, w = 0, h = 0, slow = 0, tired = false, half = false, held = false;
  function size(){
    const dpr = Math.min(devicePixelRatio||1, 1.5), cw = canvas.clientWidth, ch = canvas.clientHeight;
    if(canvas.width !== Math.round(cw*dpr) || canvas.height !== Math.round(ch*dpr)){
      canvas.width = Math.round(cw*dpr); canvas.height = Math.round(ch*dpr);
    }
    w = cw; h = ch;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function step(now){
    // Slow falls look the same at half the frames.
    if(held){ last = now; frame = requestAnimationFrame(step); return; }
    if(half && now-last<30){ frame = requestAnimationFrame(step); return; }
    frame = 0;
    const gap = now-last, dt = Math.min(.05, gap/1000);
    last = now;
    // A device that cannot keep up gets the still picture for the rest of the visit.
    slow = gap>70 && gap<1000 ? slow+1 : Math.max(0, slow-1);
    if(slow>45){ tired = true; clear(); return; }
    size();
    g.clearRect(0, 0, w, h);
    for(let i = falls.length; i--;){
      const f = falls[i];
      if(now>f.until){ falls.splice(i, 1); continue; }
      f.owed += f.rate*dt*w/1200;
      for(; f.owed>=1 && parts.length<160; f.owed--) add({ ...f.make(), x:between(-20, w+20), y:-12 });
      f.owed %= 1;
    }
    half = true;
    for(let i = parts.length; i--;){
      const p = parts[i];
      if(p.vx || p.pull) half = false;
      p.age += dt;
      if(p.age>p.life || p.y>h+20){ p.end?.(p.x, p.y); parts.splice(i, 1); continue; }
      const drag = Math.exp(-p.drag*dt);
      p.vx *= drag; p.vy = p.vy*drag + p.pull*dt;
      p.x += (p.vx + Math.sin(p.age*p.beat + p.turn)*p.sway)*dt;
      p.y += p.vy*dt; p.turn += p.spin*dt;
      g.save();
      g.globalAlpha = p.alpha*Math.min(1, (p.life-p.age)/p.fade);
      g.translate(p.x, p.y);
      g.rotate(p.spin ? p.turn : p.face);
      g.scale(p.size*(p.flip ? Math.cos(p.turn*2) : 1), p.size);
      g.fillStyle = p.color;
      g.beginPath(); paths[p.shape](g); g.fill();
      g.restore();
    }
    // A rocket that opened just now has already asked for the next frame.
    if(parts.length || falls.length) frame ||= requestAnimationFrame(step);
    else g.clearRect(0, 0, w, h);
  }
  function wake(){ if(!frame && !tired && !document.hidden){ last = performance.now(); frame = requestAnimationFrame(step); } }
  function add(p){ parts.push({ x:0, y:0, vx:0, vy:0, pull:0, drag:0, sway:0, beat:1, turn:between(0, 6), spin:0, face:0, size:4, alpha:1,
    life:30, fade:.6, age:0, shape:"dot", color:"#fff", ...p }); }
  function clear(){ parts.length = falls.length = 0; held = false; if(frame) cancelAnimationFrame(frame); frame = 0; g.clearRect(0, 0, canvas.width, canvas.height); }
  return {
    // make() describes one falling thing. rate is how many a second across a laptop screen.
    fall(make, { rate = 6, ms = LIVE } = {}){ if(moving() && !tired){ falls.push({ make, rate, owed:0, until:performance.now()+ms }); wake(); } },
    // count things thrown out from one point of the canvas
    burst(x, y, make, count = 24){
      if(!moving() || tired) return;
      for(let i = 0; i<count && parts.length<320; i++){
        const p = make(i, count), a = p.angle ?? between(0, 2*Math.PI), v = p.speed ?? between(60, 190);
        add({ drag:2.2, life:1.4, ...p, x, y, vx:Math.cos(a)*v, vy:Math.sin(a)*v });
      }
      wake();
    },
    launch(p){ if(moving() && !tired){ add(p); wake(); } },
    hold(on){ held = on; },
    clear, wake,
  };
}

// ---------------------------------------------------------------- one day

// spec: id, css, scene(t) markup, hat {svg,w,h,x,y}, wires {colors,gap,size,drop,aside,long,glow}, tip markup for a wire being dragged,
// shapes, live(s) when the scene starts to move, spark(s,x,y) for a wire made by hand, done(s) after a run with results,
// drag(s,x,y) while a wire is pulled, count(s,{nodes,links,results}) when the workflow changes, tick(s,date) every second.
// page: the #holidays element, the editor's t(), now() for the visitor's date, and the year being celebrated.
export function dress(spec, page){
  const { art, t } = page;
  const editor = byId("editor"), wires = byId("wires"), run = byId("run"), top = byId("top");
  const stop = new AbortController(), on = { signal:stop.signal };
  const root = document.createElement("div"), colors = spec.wires?.colors || [];
  root.className = "hd";
  root.innerHTML = `<style>${BASE}${spec.css||""}</style>${spec.scene?.(t, page) || ""}<svg class="hd-wires" style="--hd-n:${colors.length||1}">
    <g transform="translate(${spec.wires?.aside||0} ${spec.wires?.drop||0})" opacity="${spec.wires?.glow||1}">${colors.map((c, i)=> `<path style="--i:${i}" stroke="${c}"/>`).join("")}</g>
    <g class="hd-tip" hidden>${spec.tip||""}</g></svg>`;
  art.append(root);
  editor.dataset.day = spec.id;
  const strands = root.querySelectorAll(".hd-wires path[style]"), layer = root.querySelector(".hd-wires"), tip = root.querySelector(".hd-tip");
  const s = { root, t, editor, sky:makeSky(root, spec.shapes), between, pick, results:0, stop:stop.signal, now:page.now,
    later(act, ms){ setTimeout(()=>{ if(!stop.signal.aborted && !document.hidden) act(); }, ms); } };

  // Follow the wires the editor has just drawn. Every strand is one path, however many wires there are.
  let shown = "", still = 0;
  function follow(){
    const lines = wires.querySelectorAll("path.wire");
    // On a large workflow, panning and dragging come first. The decorations return when the canvas is still.
    if(lines.length>LIGHT){
      if(!still) { root.classList.add("hd-busy"); s.sky.hold(true); }
      clearTimeout(still);
      still = setTimeout(rest, 160);
    }else{ if(still) rest(); draw(lines); }
    clearTimeout(counting); counting = setTimeout(count, 200);
  }
  function rest(){
    clearTimeout(still); still = 0;
    draw(wires.querySelectorAll("path.wire"));
    clearTimeout(counting); count();                    // before it shows, so nothing hangs where a wire was
    root.classList.remove("hd-busy");
    s.sky.hold(false);
  }
  function draw(lines){
    let d = "";
    if(lines.length<=MAX_WIRES) for(const p of lines) d += p.getAttribute("d");
    const zoom = typeof scale==="number" ? Math.min(1.2, Math.max(.45, scale**.7)) : 1;
    layer.style.setProperty("--hd-gap", (spec.wires?.gap||26)*zoom+"px");
    layer.style.setProperty("--hd-size", (spec.wires?.size||6)*zoom+"px");
    layer.style.setProperty("--hd-long", (spec.wires?.long||0)*zoom+"px");
    if(d !== shown){ shown = d; for(const p of strands) p.setAttribute("d", d); }
    const loose = spec.tip && wires.querySelector("path.temp"), end = loose && loose.getAttribute("d").match(/([-\d.e]+) ([-\d.e]+)$/);
    tip.toggleAttribute("hidden", !end);
    if(end){ tip.setAttribute("transform", `translate(${end[1]} ${end[2]})`); spec.drag?.(s, +end[1], +end[2]); }
  }
  let counting = 0;
  function count(){
    const cards = [...editor.querySelectorAll("#world .node:not(.note)")];
    s.results = cards.filter(n=> n.dataset.status==="done").length;
    spec.count?.(s, { nodes:cards.length, links:wires.querySelectorAll("path.wire").length, results:s.results });
  }
  const seeWires = new MutationObserver(follow);
  seeWires.observe(wires, { childList:true });
  seeWires.observe(byId("world"), { childList:true });   // a card with no wires yet still counts

  // The Run button already shows whether anything is running. Count each result as it arrives, and celebrate a run
  // that made something, not one that failed or was stopped.
  const seeCards = new MutationObserver(list=>{
    for(const { target } of list){ if(target.dataset.status==="done") made++; else if(target.dataset.status==="error") spoiled = true; }
    clearTimeout(counting); counting = setTimeout(count, 60);
  });
  let running = false, made = 0, spoiled = false;
  function runChanged(){
    const now = run.classList.contains("running");
    if(now && run.disabled) spoiled = true;             // the button is off while a stopped run winds down
    if(now === running) return;
    running = now;
    root.classList.toggle("hd-running", now && moving());
    if(now){ made = 0; spoiled = false; seeCards.observe(byId("world"), { subtree:true, attributes:true, attributeFilter:["data-status"] }); return; }
    // The last card can finish in the same moment as the run.
    setTimeout(()=>{
      if(stop.signal.aborted || running) return;
      seeCards.disconnect(); count();
      if(made && !spoiled) spec.done?.(s);
    }, 80);
  }
  const seeRun = new MutationObserver(runChanged);
  seeRun.observe(run, { attributes:true, attributeFilter:["class","disabled"] });
  runChanged();

  let turn = 0;
  function live(){
    clearTimeout(turn);
    root.classList.toggle("hd-still", !moving());
    root.classList.remove("hd-live");
    if(document.hidden || !moving()) return;
    root.classList.add("hd-live");
    spec.live?.(s, LIVE);
    turn = setTimeout(()=>{ root.classList.remove("hd-live"); turn = setTimeout(live, REST); }, LIVE);
  }
  matchMedia("(prefers-reduced-motion: no-preference)").addEventListener("change", ()=>{ s.sky.clear(); live(); for(const a of root.getAnimations({ subtree:true })) if(!a.animationName) a.cancel(); }, on);
  document.addEventListener("visibilitychange", ()=>{ if(document.hidden){ clearTimeout(turn); s.sky.clear(); } else live(); }, on);

  // Something for the logo to wear. The toolbar clips the logo on phones, so the hat is placed over it.
  let hat, seeTop;
  if(spec.hat){
    hat = document.createElement("div");
    hat.innerHTML = spec.hat.svg;
    hat = hat.firstElementChild;
    hat.classList.add("hd-hat");
    hat.setAttribute("aria-hidden", "true");
    top.append(hat);
    const place = ()=>{
      const a = top.querySelector(".logo img")?.getBoundingClientRect(), b = top.getBoundingClientRect(), k = (a?.width||26)/26;
      if(!a) return;
      Object.assign(hat.style, { width:spec.hat.w*k+"px", height:spec.hat.h*k+"px", left:a.left-b.left+spec.hat.x*k+"px", top:a.top-b.top+spec.hat.y*k+"px" });
    };
    seeTop = new ResizeObserver(place);
    seeTop.observe(top);
    place();
  }

  let beat = 0;
  function tick(){
    const now = page.now();
    spec.tick(s, now);
    beat = setTimeout(tick, 1000 - now.getMilliseconds() + 5);
  }

  function remove(){
    stop.abort(); seeWires.disconnect(); seeRun.disconnect(); seeCards.disconnect(); seeTop?.disconnect();
    clearTimeout(turn); clearTimeout(beat); clearTimeout(counting); clearTimeout(still); s.sky.clear();
    root.remove(); hat?.remove();
    delete editor.dataset.day;
  }
  try{ if(spec.tick) tick(); follow(); count(); live(); }catch(e){ remove(); throw e; }
  return { spark(x, y){ spec.spark?.(s, x, y); }, remove };
}
