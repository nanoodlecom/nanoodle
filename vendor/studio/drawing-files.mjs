// Import coordinates only. Never attach input elements or arbitrary attributes
// to the app. The SVG reader accepts isolated centerlines and ordinary groups.
import { maxPaths, maxPoints, sheet, settings, describe, recordedClock } from "./drawing-engine.mjs";
import { color } from "./ui.mjs";
import { trace } from "./ink.mjs";

const validSize = 4 * 1024 * 1024;

function linearPath(d) {
  const parts = d.match(/[a-z]|[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/ig) || [];
  const points = [];
  let i = 0, cmd, x = 0, y = 0;
  while (i < parts.length) {
    if (/^[a-z]$/i.test(parts[i])) cmd = parts[i++];
    if (!cmd) throw new TypeError("Expected path command");
    const action = cmd.toLowerCase(), relative = action === cmd;
    if (action === "z") {
      if (i !== parts.length || !points.length) throw new TypeError("Expected a single contour");
      points.push(points[0]);
      break;
    }
    if (!["m","l","h","v"].includes(action)) return;
    if (action !== "v") x = Number(parts[i++]) + (relative ? x : 0);
    if (action !== "h") y = Number(parts[i++]) + (relative ? y : 0);
    points.push([x,y]);
    if (points.length > maxPoints) throw new RangeError("Too many path points");
  }
  return points;
}

function pointsOf(el) {
  const type = el.localName;
  const number = name => Number(el.getAttribute(name) || 0);
  if (type === "line") return [[number("x1"),number("y1")],[number("x2"),number("y2")]];
  if (type === "polygon" || type === "polyline") {
    if (el.points.length > maxPoints) throw new RangeError("Too many vertices");
    const pts = Array.from(el.points,p=>[p.x,p.y]);
    if (type === "polygon" && pts.length) pts.push(pts[0]);
    return pts;
  }
  if (type === "rect") {
    const [x,y,w,h] = ["x","y","width","height"].map(number);
    if (!(w>0 && h>0) || number("rx") || number("ry")) throw new TypeError("Use plain rectangles");
    return [[x,y],[x+w,y],[x+w,y+h],[x,y+h],[x,y]];
  }
  if (type === "circle" || type === "ellipse") {
    const x = number("cx"), y = number("cy");
    const rx = number(type === "circle" ? "r" : "rx"), ry = number(type === "circle" ? "r" : "ry");
    if (!(rx>0 && ry>0)) throw new TypeError("Use nonzero radii");
    return Array.from({length:129},(_,i) => [x+rx*Math.cos(i*Math.PI/64),y+ry*Math.sin(i*Math.PI/64)]);
  }
  const d = el.getAttribute("d") || "";
  if (!/^[mzlhtvcsqae0-9.,\s+-]+$/i.test(d) || (d.match(/m/gi) || []).length !== 1)
    throw new RangeError("Split compound paths into single strokes");
  const straight = linearPath(d);
  if (straight) return straight;
  // Geometry in an inert XML document has no renderer. A fresh detached path
  // can measure curves using only their validated command string.
  const curve = document.createElementNS("http://www.w3.org/2000/svg","path");
  curve.setAttribute("d",d);
  const length = curve.getTotalLength();
  if (!Number.isFinite(length) || length <= 0) throw new RangeError("Empty path");
  // Curves have no intrinsic vertex count. Flatten only once, at import.
  const n = 320;
  return Array.from({length:n+1},(_,i) => {
    const p = curve.getPointAtLength(length * i / n);
    return [p.x,p.y];
  });
}

function svgPaths(text) {
  // Reject external references, foreign content, events and DTDs before parsing.
  if (/<!\s*(?:DOCTYPE|ENTITY)|<\?xml-stylesheet|\bhref\s*=|\bsrc\s*=|\bon\w+\s*=|url\s*\(|<(?:\w+:)?(?:script|style|image|use|foreignObject)\b/i.test(text))
    throw new TypeError("Expected a local centerline drawing");
  // Our own exports retain exact points and clock settings in a data record.
  const stored = text.match(/<metadata id="nanoodle-paths">([^<]+)<\/metadata>/);
  if (stored) return JSON.parse(stored[1]);
  if (text.length > validSize) throw new RangeError("Drawing is too large");
  const doc = new DOMParser().parseFromString(text,"image/svg+xml");
  const root = doc.documentElement;
  if (root.localName !== "svg" || root.namespaceURI !== "http://www.w3.org/2000/svg" || doc.querySelector("parsererror"))
    throw new TypeError("Invalid SVG");
  const paths = [], styles = [];
  let elements = 0;
  function visit(el, parent, stroke, width, depth) {
    if (++elements > 512 || depth > 16 || el.namespaceURI !== root.namespaceURI || el.hasAttribute("style"))
      throw new TypeError("Unsupported SVG content");
    const type = el.localName;
    if (["desc","title"].includes(type)) return;
    if (!["svg","g","path","line","polyline","polygon","circle","ellipse","rect"].includes(type))
      throw new TypeError("Unsupported SVG element");
    const local = el.transform?.baseVal?.consolidate()?.matrix;
    const m = local ? parent.multiply(new DOMMatrix([local.a,local.b,local.c,local.d,local.e,local.f])) : parent;
    stroke = color(el.getAttribute("stroke"),stroke);
    const w = Number(el.getAttribute("stroke-width"));
    if (w>0 && Number.isFinite(w)) width = w;
    if (type === "g" || el === root) {
      for (const child of el.children) visit(child,m,stroke,width,depth+1);
      return;
    }
    if (type === "svg" || paths.length >= maxPaths || el.children.length || (el.getAttribute("d") || "").length > 12000)
      throw new RangeError("Unsupported SVG geometry");
    paths.push(pointsOf(el).map(([x,y])=>[m.a*x + m.c*y + m.e, m.b*x + m.d*y + m.f]));
    styles.push({color:stroke,width:width ? width * Math.sqrt(Math.abs(m.a*m.d-m.b*m.c)) : undefined});
  }
  visit(root,new DOMMatrix(),"#183a4a",0,0);
  const box = root.viewBox.baseVal;
  const viewBox = box.width && box.height ? [box.x,box.y,box.width,box.height] : undefined;
  return {paths,styles,viewBox};
}

export async function readPaths(file) {
  // Animated SVGs with many pressure segments can be much larger than the
  // original data. For those files, read only the leading editable sheet.
  const limit = 16 * 1024 * 1024;
  const large = file.size > limit;
  let text = (await (large ? file.slice(0,limit) : file).text()).trim();
  if (large) {
    const end = text.indexOf("</metadata>");
    if (!text.startsWith("<svg ") || end < 0 || !text.includes('<metadata id="nanoodle-paths">'))
      throw new RangeError("Drawing is too large");
    text = text.slice(0,end+11);
  }
  const data = text.startsWith("<") ? svgPaths(text) : JSON.parse(text);
  const p = settings(data);
  const {duration,strength,variation,pauseScale,seed} = p;
  const value = {...sheet(data),duration,strength,variation,pauseScale,seed};
  if (data.format === "nanoodle-draw-on-v1" && data.strokes != null)
    value.recording = recordedClock(data.strokes,duration,value.paths.length).strokes;
  return value;
}

const round = n => Number(n.toFixed(6));
function reveal(start, end, keys, attribute, values) {
  const wait = start > 0 ? '<set attributeName="visibility" to="hidden" begin="0s" dur="' + round(start) + 's"/>' : "";
  return wait + '<animate attributeName="' + attribute + '" begin="' + round(start) + 's" dur="' +
    Math.max(.000001,round(end-start)) + 's" fill="freeze" keyTimes="' +
    keys.map(t=>round((t-start)/(end-start))).join(";") + '" values="' + values.map(round).join(";") + '"/>';
}

function svgStroke(points, width, alpha, keys, minWidth = 0) {
  const d = "M" + points.map(([x,y])=>round(x)+" "+round(y)).join("L");
  const times = keys.map(k=>k[0]);
  return '<path d="' + d + '" stroke-width="' + Math.max(minWidth,width) +
    '" stroke-opacity="' + round(Math.min(1,Math.max(.08,alpha))) +
    '" pathLength="1" stroke-dasharray="1 1">' + reveal(times[0],times.at(-1),times,
      "stroke-dashoffset",keys.map(k=>1-k[1])) + "</path>";
}

// Standalone script-free animation. The SVG contains only vector ink, timing
// and attribution. No photo, background artwork, text or input URLs are added.
export function animatedSvg(p, clock) {
  const sheetData = describe(p,clock);
  const data = JSON.stringify(sheetData).replaceAll("&","\\u0026").replaceAll("<","\\u003c");
  const out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + p.viewBox.join(" ") +
    '" stroke-linecap="round" stroke-linejoin="round" fill="none">',
    "<title>Draw-on</title><desc>" + sheetData.source + "</desc>",
    '<metadata id="nanoodle-paths">' + data + "</metadata>"];
  for (let i = 0; i < p.paths.length; i++) {
    const points = p.paths[i], style = p.styles[i];
    const {arc,length} = trace({points,style});
    const {keys,start,end} = clock.strokes[i];
    if (!length) {
      out.push('<circle fill="' + style.color + '" cx="' + round(points[0][0]) + '" cy="' +
        round(points[0][1]) + '" r="' + round(style.width/2) + '">' +
        reveal(start,end,keys.map(k=>k[0]),"r",keys.map(k=>Math.sqrt(k[1])*style.width/2)) + "</circle>");
      continue;
    }
    out.push('<g stroke="' + style.color + '">');
    if (!style.profile) out.push(svgStroke(points,style.width,1,keys));
    else for (let j = 1; j < points.length; j++) {
      const a = arc[j-1]/length, b = arc[j]/length;
      if (a >= b) continue;
      const local = [[clock.timeAt(i,a),0]];
      for (const [t,u] of keys) if (u>a && u<b) local.push([t,(u-a)/(b-a)]);
      local.push([clock.timeAt(i,b),1]);
      const [weight,alpha] = style.profile[j-1], segment = [points[j-1],points[j]];
      if (style.kind === "line") out.push(svgStroke(segment,style.width*weight*1.46,alpha*.23,local,.2));
      out.push(svgStroke(segment,style.width*weight,alpha,local,.2));
    }
    out.push("</g>");
  }
  out.push("</svg>");
  return out.join("\n");
}
