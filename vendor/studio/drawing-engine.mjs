// Pure data boundaries for the editable draw-on sheet. Coordinates stay in
// source units. A single uniform transform fits the outer rectangle to video.
import { clamp, color, numeric, oneOf } from "./ui.mjs";
import { trace, drawInk } from "./ink.mjs";
import { examples, preset } from "./drawings.mjs";

export const maxPaths = 64, maxPoints = 1024, maxSeed = 2147483647;
const bounded = (v, lo, hi, fallback) => Number.isFinite(v) ? clamp(v,lo,hi) : fallback;
const tuple = (x,n) => Array.isArray(x) && x.length === n && x.every(v => Number.isFinite(v) && Math.abs(v) <= 1e7);

function styleFor(s, count, span) {
  const width = bounded(s?.width, span / 1e5, span / 2, span * .014);
  const pen = {width, color:color(s?.color, "#183a4a")};
  if (["line","pen"].includes(s?.kind) && Array.isArray(s.profile) && s.profile.length === count-1 &&
      s.profile.every(q => tuple(q,2) && q[0] > 0 && q[0] < 50 && q[1] >= 0 && q[1] <= 4)) {
    pen.kind = s.kind;
    pen.profile = s.profile.map(([width,alpha])=>[width,alpha]);
  }
  return pen;
}

// JSON may be a plain array of polylines, or a saved sheet with its coordinate
// frame, ink and timing settings. Never import executable code, URLs or imagery.
export function sheet(data, blank = false) {
  const paths = Array.isArray(data) ? data : data?.paths;
  if (!Array.isArray(paths) || paths.length > maxPaths || (!paths.length && !blank))
    throw new RangeError("Expected ordered paths");
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const line of paths) {
    if (!Array.isArray(line) || !line.length || line.length > maxPoints)
      throw new RangeError("Invalid stroke length");
    for (const pt of line) {
      if (!tuple(pt,2)) throw new TypeError("Invalid vertex");
      left = Math.min(left, pt[0]); right = Math.max(right, pt[0]);
      top = Math.min(top, pt[1]); bottom = Math.max(bottom, pt[1]);
    }
  }
  let box = data.viewBox;
  if (box == null && data.width != null && data.height != null) box = [0,0,data.width,data.height];
  if (box == null && paths.length) {
    const span = Math.max(right-left, bottom-top) || 1;
    const w = Math.max(.38 * span, right-left) + .16 * span;
    const h = Math.max(.38 * span, bottom-top) + .16 * span;
    box = [(left+right-w)*.5,(top+bottom-h)*.5,w,h];
  }
  if (!tuple(box,4) || box[2] < .0001 || box[3] < .0001 || Math.max(box[2],box[3]) > Math.min(box[2],box[3])*128)
    throw new RangeError("Invalid drawing dimensions");
  const span = Math.max(box[2],box[3]);
  if (paths.length && (left < box[0]-span || right > box[0]+box[2]+span ||
                        top < box[1]-span || bottom > box[1]+box[3]+span))
    throw new RangeError("Path lies outside the drawing");
  return {
    viewBox:[...box],
    paths:paths.map(line => line.map(([x,y]) => [x,y])),
    styles:paths.map((points,i) => styleFor(data.styles?.[i],points.length,span))
  };
}

export function settings(data = {}) {
  const p = data || {};
  const motion = p.timing || p;
  const duration = Math.round(bounded(motion.duration, .5, 12, 4)*4)/4;
  return {
    // This opening take gives even the shortest strokes of all five examples
    // at least one video frame at the editor's default duration.
    duration, seed:numeric(motion.seed, 1, maxSeed, 53),
    strength:bounded(motion.strength,0,1,1),
    variation:bounded(motion.variation,0,1,.8),
    pauseScale:bounded(motion.pauseScale,0,2,.65),
    design:oneOf(p.design, ["custom","marks",...examples.map(r=>r[0])]),
    paper:color(p.paper, "#fff4df"),
    ink:color(p.ink, "#183a4a"), weight:numeric(p.weight,1,48,12),
    background:oneOf(p.background, ["picture","paper","poster"])
  };
}

export function example(id, width, height) {
  const arrow = id === "arrow";
  return {
    ...preset(id, width, height), design:id, background:arrow ? "picture" : "paper",
    ink:arrow ? "#fff5df" : "#183a4a", weight:12
  };
}

export function dimensions(p) {
  const [l,t,w,h] = p.viewBox;
  const span = Math.max(w,h);
  const scale = clamp(span, 768, 1440) / span;
  const width = Math.max(16, 2*Math.ceil(w*scale/2));
  const height = Math.max(16, 2*Math.ceil(h*scale/2));
  return {width,height,scale,ox:(width-w*scale)/2-l*scale,oy:(height-h*scale)/2-t*scale};
}

export function schedule(p) {
  const {duration, seed, strength, variation, pauseScale} = p;
  return {duration, seed, strength, variation, pauseScale};
}

// A portable drawing can arrive from another model revision. Reuse its exact
// authored key times until the user edits the timing or changes the paths.
export function recordedClock(data, duration, count) {
  if (!Array.isArray(data) || data.length !== count || !count) throw new RangeError("Wrong number of clocks");
  let previous = 0, pause = 0;
  const strokes = data.map((s,i)=>{
    if (!s || !Number.isFinite(s.start) || !Number.isFinite(s.end) ||
        s.start < previous || (!i && s.start !== 0) || s.end <= s.start || s.end > duration ||
        !Array.isArray(s.keys) || s.keys.length < 2 || s.keys.length > 129)
      throw new RangeError("Invalid stroke clock");
    let time = -1, distance = -1;
    const keys = s.keys.map(k=>{
      if (!tuple(k,2) || k[0] <= time || k[1] <= distance) throw new RangeError("Invalid key order");
      [time,distance] = k;
      return [time,distance];
    });
    if (keys[0][0] !== s.start || keys[0][1] !== 0 || time !== s.end || distance !== 1)
      throw new RangeError("Missing stroke endpoints");
    pause += s.start - previous;
    previous = s.end;
    return {start:s.start,end:s.end,dot:s.dot===true,keys};
  });
  if (previous !== duration) throw new RangeError("Invalid drawing duration");
  function map(keys, value, input) {
    const out = 1-input;
    if (value<=keys[0][input]) return keys[0][out];
    if (value>=keys.at(-1)[input]) return keys.at(-1)[out];
    let j = 1;
    while (keys[j][input]<value) j++;
    const a = keys[j-1], b = keys[j];
    return a[out] + (b[out]-a[out]) * ((value-a[input]) / (b[input]-a[input]));
  }
  return {
    duration,pause,strokes,
    at(t) {
      let index = 0;
      while (index+1 < count && t >= strokes[index+1].start) index++;
      return {index,fraction:map(strokes[index].keys,t,0)};
    },
    timeAt(i,q) { return map(strokes[i].keys,q,1); }
  };
}

export function describe(p, clock) {
  return {
    format:"nanoodle-draw-on-v1", viewBox:p.viewBox, paths:p.paths, styles:p.styles,
    timing:schedule(p), strokes:clock.strokes.map(({start,end,keys,dot})=>({start,end,keys,dot})),
    units:"Drawing coordinates in viewBox units, clock in seconds, local positions in arc fractions.",
    source:"Draw-on timing learned from The Quick, Draw! Dataset by Google, Inc. (CC BY 4.0). The drawings were screened and resampled to train timing weights.",
    credit:"https://github.com/googlecreativelab/quickdraw-dataset",
    license:"https://creativecommons.org/licenses/by/4.0/"
  };
}

export function reorder(p, i, j) {
  if (!p.paths[i] || !p.paths[j]) throw new RangeError("Unknown path");
  const paths = p.paths.slice(), styles = p.styles.slice();
  paths.splice(j,0,...paths.splice(i,1));
  styles.splice(j,0,...styles.splice(i,1));
  return {...p,paths,styles,design:"custom"};
}

export function remove(p, index) {
  const without = list => list.filter((_,i)=>i!==index);
  return {...p,paths:without(p.paths),styles:without(p.styles),design:"custom"};
}

export function nearest(paths, [x,y], max) {
  let hit = -1;
  for (let i=0; i<paths.length; i++) {
    const points = paths[i];
    let [a,b] = points[0];
    for (const [u,v] of points) {
      const dx = u-a, dy = v-b;
      const k = clamp(((x-a)*dx + (y-b)*dy) / (dx*dx+dy*dy || 1), 0, 1);
      const dist = Math.hypot(x-a-k*dx,y-b-k*dy);
      if (dist <= max) { max = dist; hit = i; }
      a = u; b = v;
    }
  }
  return hit;
}

// Reuse the already completed ink. Scrubbing backwards resets the layer
// without changing the clock. The active segment is always drawn separately.
export function painter(p, picture, base, clock) {
  const {width,height,scale,ox,oy} = dimensions(p);
  const backing = new OffscreenCanvas(width,height);
  const g = backing.getContext("2d",{alpha:false});
  g.fillStyle = p.paper;
  g.fillRect(0,0,width,height);
  const image = p.background === "poster" ? base : p.background === "picture" ? picture : null;
  if (image) {
    const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
    const k = Math.min(width/w,height/h);
    g.imageSmoothingQuality = "high";
    g.drawImage(image,(width-w*k)/2,(height-h*k)/2,w*k,h*k);
  }
  const strokes = p.paths.map((points,i)=>trace({points,style:p.styles[i]}));
  const layer = new OffscreenCanvas(width,height);
  const ctx = layer.getContext("2d");
  let filled = -1;
  return (output, seconds) => {
    const state = clock?.at(seconds);
    const count = state ? state.index + (state.fraction >= 1 ? 1 : 0) : 0;
    if (count < filled || filled < 0) {
      filled = 0;
      ctx.resetTransform();
      ctx.drawImage(backing,0,0);
      ctx.setTransform(scale,0,0,scale,ox,oy);
    }
    while (filled < count) drawInk(ctx,strokes[filled++]);
    output.save();
    output.resetTransform();
    output.drawImage(layer,0,0);
    if (state?.fraction > 0 && state.fraction < 1) {
      output.setTransform(scale,0,0,scale,ox,oy);
      drawInk(output,strokes[state.index],state.fraction);
    }
    output.restore();
  };
}
