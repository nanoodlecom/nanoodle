import { clamp, drag, element, fitCanvas, position, resource, size } from "./ui.mjs";
import { encodeMovie, transport } from "./clip.mjs";
import { createDrawOn } from "./drawon/index.mjs";
import { examples } from "./drawings.mjs";
import { drawInk } from "./ink.mjs";
import {
  maxPaths, maxPoints, maxSeed, sheet, settings, example, dimensions, schedule,
  describe, reorder, remove, nearest, painter, recordedClock
} from "./drawing-engine.mjs";
import { readPaths, animatedSvg } from "./drawing-files.mjs";

let planner;
export async function mount({ t, picture, previous, canvas, strip, panel, hint, media, download,
  field, row, note, button, signal, show, remember }) {
  planner ??= createDrawOn(await resource("./drawon/model.json"));
  signal.throwIfAborted();
  let p = settings(previous), poster, clean;
  const w = picture?.naturalWidth || 1024, h = picture?.naturalHeight || 1024;
  const source = picture && (previous?.marks || previous?.poster);
  if (source) {
    const {posterLayers} = await import("./poster.mjs");
    const layer = await posterLayers(picture,source,t);
    clean = layer.base;
    poster = layer.poster;
    if (previous.marks) {
      p = {...p, design:"marks", background:poster ? "poster" : "picture",
        viewBox:[0,0,clean.width,clean.height],
        paths:layer.strokes.map(q=>q.points), styles:layer.strokes.map(q=>q.style)};
    }
  }
  if (previous?.paths) p = {...p,...sheet(previous,true)};
  if (previous?.recording) p.recording = recordedClock(previous.recording,p.duration,p.paths.length).strokes;
  if (!p.paths) p = {...p,...example(picture ? "arrow" : "sun",w,h)};
  if (!poster && p.background === "poster") p.background = "picture";
  if (!picture) p.background = "paper";
  signal.throwIfAborted();

  let selected = p.paths.length-1, mode = "pen", clock, redraw, moving, frame;
  let lastPaths, lastKey, oldPaint, merge, strength = p.strength || 1;
  const history = [], future = [];
  const player = transport({canvas, strip, button, t, signal, label:"Drawing time"});
  const design = field("design","Drawing",{
    options:[["custom","Custom paths"],["marks","Poster marks"],...examples], value:p.design
  }, id => {
    const set = example(id,w,h);
    if (!picture) {
      set.background = "paper";
      if (id === "arrow") {
        set.ink = "#183a4a";
        for (const style of set.styles.slice(0,2)) style.color = set.ink;
      }
    }
    apply({...p,...set},set.paths.length-1);
  });
  // These two names describe the current sheet. Presets replace it in one undo.
  for (const option of [...design.control.options].slice(0,2)) option.disabled = true;
  const background = field("background","Backdrop",{
    options:[["picture","Picture"],["paper","Paper"],...(poster ? [["poster","Poster"]] : [])],
    value:p.background
  }, value => { p = {...p,background:value}; refresh(); });
  background.label.hidden = !picture;
  row(design.label,background.label);
  // Comparing speeds is reversible even for an imported clock made by a
  // different version of the reader. Editing the times or paths discards it.
  let comparison;
  const learned = button("Learned timing",()=>{
    if (p.strength) return;
    const same = comparison?.paths === p.paths && comparison.duration === p.duration;
    p = {...p,strength,recording:same ? comparison.recording : undefined};
    comparison = undefined;
    refresh();
  });
  const even = button("Even speed",()=>{
    if (!p.strength) return;
    comparison = p.recording ? p : undefined;
    p = {...p,strength:0,recording:undefined};
    refresh();
  });
  learned.dataset.pace = "learned";
  even.dataset.pace = "even";
  row(learned,even);
  const bar = element("div","is-stroke-clock");
  bar.setAttribute("aria-hidden","true");
  const marks = element("canvas");
  marks.width = 850; marks.height = 18;
  const hand = element("span");
  bar.append(marks,hand);
  panel.append(bar);
  const stats = element("span", "is-note");
  const reset = button("Model timing",()=>timing({strength:1,variation:1,pauseScale:1}),"is-clock-reset");
  reset.title = t("Use 100% variation and pen lifts.");
  const clockLegend = element("div","is-clock-legend");
  clockLegend.append(stats,reset);
  panel.append(clockLegend);
  const duration = field("duration","Duration",{type:"range",min:.5,max:12,step:.25,unit:" s",value:p.duration},
    duration => timing({duration}));
  const weight = field("strength","Timing strength",{type:"range",unit:"%",value:100*p.strength},
    v=>timing({strength:v/100}));
  row(duration.label,weight.label);
  const seed = field("seed","Take",{type:"number",min:1,max:maxSeed,value:p.seed},seed=>timing({seed}));
  const next = button("Next take",()=>timing({seed:p.seed%maxSeed+1}));
  row(seed.label,next);
  const variation = field("variation","Variation",{type:"range",unit:"%",value:100*p.variation},
    v=>timing({variation:v/100}));
  const lifts = field("pauseScale","Pen lifts",{type:"range",max:200,unit:"%",value:100*p.pauseScale},
    v=>timing({pauseScale:v/100}));
  row(variation.label,lifts.label);
  const pen = button("Pen",()=>tool("pen"));
  const move = button("Move",()=>tool("move"));
  pen.dataset.tracing = "pen";
  move.dataset.tracing = "move";
  const undo = button("Undo",()=>restore(history,future));
  const redo = button("Redo",()=>restore(future,history));
  row(pen,move,undo,redo).classList.add("is-edit-toolbar");
  const path = field("path","Stroke",{options:[],value:""},i=>{
    selected = Number(i);
    player.seek(1);
    sync();
    highlight();
  });
  const earlier = button("Earlier",()=>shift(-1));
  const later = button("Later",()=>shift(1));
  const del = button("Remove",()=>apply(remove(p,selected),Math.max(0,selected-1)));
  const order = row(path.label,earlier,later,del);
  order.classList.add("is-edit-toolbar");
  const ink = field("ink","Drawing ink",{type:"color",value:p.ink},v=>style("ink",v));
  const width = field("weight","Stroke width",{type:"range",min:1,max:48,unit:" px",value:p.weight},v=>style("weight",v));
  const paper = field("paper","Paper",{type:"color",value:p.paper},paper=>{
    p = {...p,paper};
    refresh();
  });
  width.label.classList.add("is-wide");
  row(ink.label,width.label,paper.label);
  for (const f of [width,ink]) f.control.addEventListener("change",()=>{merge=null;});
  const upload = element("input");
  upload.type = "file";
  upload.hidden = true;
  upload.accept = ".json,.svg,application/json,image/svg+xml";
  const load = button("Load paths",()=>upload.click());
  const save = button("Save paths",()=>write("json"));
  const svg = button("Save SVG",()=>write("svg"));
  row(load,save,svg);
  panel.append(upload);
  note("Load ordered JSON paths or SVG outlines. Vector exports contain only ink and timing.");
  const credit = note("");
  const sourceLink = element("a","","The Quick, Draw! Dataset");
  const license = element("a","","CC BY 4.0");
  sourceLink.href = "https://github.com/googlecreativelab/quickdraw-dataset";
  license.href = "https://creativecommons.org/licenses/by/4.0/";
  for (const a of [sourceLink,license]) {
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  credit.append(sourceLink," · Google, Inc. · ",license);
  const report = note("");
  upload.onchange = async () => {
    const file = upload.files[0];
    upload.value = "";
    if (!file) return;
    player.pause();
    load.disabled = true;
    report.textContent = t("Loading…");
    try {
      const imported = await readPaths(file);
      if (signal.aborted) return;
      apply({...p,...imported,design:"custom",background:"paper"},imported.paths.length-1);
      report.textContent = "";
    } catch {
      if (!signal.aborted) report.textContent = t("Use up to 64 ordered strokes in a JSON file or a simple SVG.");
    } finally { load.disabled = false; }
  };
  async function write(kind) {
    if (!clock) return;
    let url;
    try {
      const xml = kind === "svg";
      const text = xml ? animatedSvg(p,clock) : JSON.stringify(describe(p,clock)) + "\n";
      url = URL.createObjectURL(new Blob([text],{type:xml ? "image/svg+xml" : "application/json"}));
      await download(url,"nanoodle-draw-on."+kind);
      report.textContent = "";
    } catch {
      report.textContent = t("Couldn’t save this drawing.");
    } finally {
      if (url) setTimeout(()=>URL.revokeObjectURL(url),4000);
    }
  }
  function sync() {
    const n = p.paths.length;
    selected = clamp(selected,0,n-1);
    const edit = mode === "move" && n > 0;
    const chosen = edit && p.styles[selected];
    pen.setAttribute("aria-pressed", String(mode === "pen"));
    move.setAttribute("aria-pressed", String(edit));
    move.disabled = !n;
    canvas.className = edit ? "is-move" : "is-drag";
    design.set(p.design);
    background.set(p.background);
    paper.label.hidden = p.background !== "paper";
    paper.set(p.paper);
    ink.set(chosen ? chosen.color : p.ink);
    width.set(chosen ? clamp(Math.round(chosen.width*dimensions(p).scale),1,48) : p.weight);
    order.hidden = !edit;
    path.control.replaceChildren(...p.paths.map((_,i)=>new Option(String(i+1),String(i))));
    path.set(selected);
    earlier.disabled = selected <= 0;
    later.disabled = selected >= n-1;
    undo.disabled = !history.length;
    redo.disabled = !future.length;
    save.disabled = svg.disabled = !n;
    learned.setAttribute("aria-pressed",String(!!p.strength));
    even.setAttribute("aria-pressed",String(!p.strength));
    if (p.strength) strength = p.strength;
    weight.set(Math.round(p.strength*100));
    seed.set(p.seed);
    duration.set(p.duration);
    variation.set(Math.round(p.variation*100));
    lifts.set(Math.round(p.pauseScale*100));
    next.disabled = seed.control.disabled = !p.strength || !p.variation;
    variation.control.disabled = !p.strength;
    lifts.control.disabled = !p.strength || n < 2;
    reset.disabled = p.strength===1 && p.variation===1 && p.pauseScale===1;
    hint.textContent = t(edit ? "Drag a stroke to move it. Change its order with Earlier or Later." :
      n === maxPaths ? "Remove a stroke to make space." : "Draw on the picture. Lift to finish a stroke.");
  }
  function timing(value) {
    comparison = undefined;
    p = {...p,...value,recording:undefined};
    refresh();
  }
  function tool(value) {
    mode = value;
    player.seek(1);
    sync();
    highlight();
  }
  function shift(step) {
    apply(reorder(p,selected,selected+step),selected+step);
    highlight();
  }
  function style(key,value) {
    if (mode === "pen" || !p.paths.length) {
      p = {...p,[key]:value};
      keep();
      return;
    }
    const styles = p.styles.slice();
    const attr = key === "weight" ? {width:value / dimensions(p).scale} : {color:value};
    styles[selected] = {...styles[selected],...attr};
    apply({...p, styles, design:"custom"},selected,key);
  }
  function push(stack) {
    if (stack.length >= 20) stack.shift();
    stack.push({p,selected});
  }
  function apply(replacement, index, key) {
    if (!key || key !== merge) push(history);
    future.length = 0;
    merge = key;
    if (replacement.paths !== p.paths && replacement.recording === p.recording) delete replacement.recording;
    p = replacement;
    selected = index;
    if (!p.paths.length) mode = "pen";
    refresh(1);
  }
  function restore(from,to) {
    if (!from.length) return;
    push(to);
    ({p,selected} = from.pop());
    if (!p.paths.length) mode = "pen";
    merge = null;
    refresh(1);
  }
  function keep() {
    const data = {...p};
    if (poster) data.poster = poster;
    remember(data);
    return data;
  }

  function clockBar() {
    const g = marks.getContext("2d");
    g.clearRect(0,0,marks.width,marks.height);
    bar.hidden = !clock;
    if (!clock) return;
    const scale = marks.width/p.duration;
    for (const [i,stroke] of clock.strokes.entries()) {
      g.fillStyle = p.styles[i].color;
      g.fillRect(stroke.start*scale,1,Math.max(1,(stroke.end-stroke.start)*scale),marks.height-2);
      g.fillStyle = "#ffffff66";
      for (const [time] of stroke.keys.slice(1,-1)) g.fillRect(time*scale,1,1,marks.height-2);
    }
  }
  function refresh(at) {
    sync();
    const opts = schedule(p), key = JSON.stringify(opts);
    if (lastKey !== key || lastPaths !== p.paths || oldPaint?.recording !== p.recording) {
      clock = p.recording ? recordedClock(p.recording,p.duration,p.paths.length)
        : p.paths.length ? planner(p.paths,opts) : null;
      lastKey = key;
      lastPaths = p.paths;
    }
    const {width,height} = dimensions(p);
    const ctx = fitCanvas(canvas,width,height);
    if (!oldPaint || oldPaint.paths !== p.paths || oldPaint.styles !== p.styles || oldPaint.paper !== p.paper ||
        oldPaint.background !== p.background || oldPaint.clock !== clock) {
      redraw = painter(p,picture,clean,clock);
      oldPaint = {paths:p.paths,styles:p.styles,paper:p.paper,background:p.background,clock,recording:p.recording};
    }
    clockBar();
    const snapshot = keep(), plan = clock;
    if (!plan) {
      player.disable();
      redraw(ctx,0);
      stats.textContent = "";
      show(t("Draw a stroke or choose a drawing."));
      return;
    }
    const seconds = p.duration;
    player.bind(seconds, (ctx,phase) => {
      redraw(ctx,phase*seconds);
      hand.style.left = (100*phase) + "%";
    },at);
    stats.textContent = t("Strokes") + " " + p.paths.length + " · " + t("Pen up") + " " + plan.pause.toFixed(2) + " s";
    const info = size(width,height) + " · " + seconds + " s · " + t("Silent");
    const frameRenderer = redraw;
    show(info, {file:"draw-on.mp4",label:t("Draw-on"), async movie(progress) {
      player.pause();
      return encodeMovie({
        media, dimensions:{width,height,seconds,fps:24}, progress, signal,
        pictures:snapshot.background === "paper" ? [] : [picture],
        draw:(ctx,phase) => frameRenderer(ctx,phase*seconds),
        recipe:{studio:"draw-on-v1",settings:snapshot,keys:plan.strokes.map(s=>s.keys)}
      });
    }});
  }

  function highlight() {
    if (mode !== "move" || !p.paths.length) return;
    const ctx = canvas.getContext("2d"), {scale,ox,oy} = dimensions(p);
    const [x,y] = p.paths[selected][0];
    ctx.save();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = Math.max(2,canvas.width/350);
    ctx.shadowBlur = 5; ctx.shadowColor = "#091730";
    ctx.beginPath(); ctx.arc(x*scale+ox,y*scale+oy,canvas.width/74,0,Math.PI*2); ctx.stroke();
    ctx.restore();
  }
  function coordinate(event) {
    const {x,y} = position(canvas,event);
    const {width,height,scale,ox,oy} = dimensions(p);
    return [(x*width-ox)/scale,(y*height-oy)/scale];
  }
  function dragMove(event) {
    if (!moving) return;
    const pt = coordinate(event);
    if (mode === "pen") {
      const prev = moving.points.at(-1);
      if (Math.hypot(pt[0]-prev[0],pt[1]-prev[1])*moving.scale < .4) return;
      if (moving.points.length === maxPoints) moving.points = moving.points.filter((_,i)=>i%2===0);
      moving.points.push(pt);
    } else {
      const {minX,minY,maxX,maxY} = moving.bounds;
      const dx = clamp(pt[0]-moving.start[0],minX,maxX), dy = clamp(pt[1]-moving.start[1],minY,maxY);
      moving.points = !dx && !dy ? p.paths[selected] : p.paths[selected].map(([x,y])=>[x+dx,y+dy]);
    }
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(preview);
  }
  function preview() {
    const ctx = canvas.getContext("2d");
    ctx.save();
    ctx.drawImage(moving.base,0,0);
    const {scale,ox,oy} = dimensions(p);
    ctx.setTransform(scale,0,0,scale,ox,oy);
    drawInk(ctx,moving);
    ctx.restore();
  }
  function release(cancelled) {
    cancelAnimationFrame(frame);
    const {points,style} = moving;
    moving = null;
    if (cancelled) return refresh(1);
    if (mode === "move" && points === p.paths[selected]) {
      refresh(1);
      highlight();
      return;
    }
    const paths = p.paths.slice(), styles = p.styles.slice();
    if (mode === "pen") {
      selected = paths.length;
      paths.push(points);
      styles.push(style);
    } else paths[selected] = points;
    apply({...p, paths, styles, design:"custom"},selected);
    highlight();
  }
  drag(canvas,{
    start(event) {
      if (mode === "pen" && p.paths.length === maxPaths) return false;
      const start = coordinate(event);
      const {scale,ox,oy} = dimensions(p);
      if (mode === "move") {
        const radius = 18 * canvas.width / canvas.getBoundingClientRect().width / scale;
        const hit = nearest(p.paths,start,radius);
        if (hit<0) return false;
        selected = hit;
        sync();
      }
      player.disable();
      show(t("Drawing…"));
      const base = new OffscreenCanvas(canvas.width,canvas.height);
      const g = base.getContext("2d");
      const style = mode === "pen" ? {color:p.ink,width:p.weight/scale} : p.styles[selected];
      const points = mode === "pen" ? [start] : p.paths[selected];
      moving = {start,base,scale,style,points};
      if (mode === "move") {
        const [x,y,w,h] = p.viewBox;
        const u = points.map(q=>q[0]), v = points.map(q=>q[1]);
        moving.bounds = {minX:Math.min(0,x-Math.min(...u)), minY:Math.min(0,y-Math.min(...v)),
          maxX:Math.max(0,x+w-Math.max(...u)), maxY:Math.max(0,y+h-Math.max(...v))};
      }
      redraw(g,mode === "pen" ? p.duration : 0);
      if (mode === "move") {
        g.setTransform(scale,0,0,scale,ox,oy);
        for (let i=0; i<p.paths.length; i++) if (i!==selected) drawInk(g,{points:p.paths[i],style:p.styles[i]});
      }
      preview();
    },
    move:dragMove, finish(event) { dragMove(event); release(false); }, cancel() { release(true); }
  });
  signal.addEventListener("abort",()=>cancelAnimationFrame(frame),{once:true});
  refresh(1);
}
