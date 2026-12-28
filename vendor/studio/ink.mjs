// A stroke is ordered centerline points in canvas pixels and an ink style.
// Pencil and pen profiles store the measured relative width and opacity of
// each segment. Neither personal device clocks nor model code is stored.
import { clamp } from "./ui.mjs";

export function measuredStroke(marks, shape, w, h, markTools) {
  const { width, color } = shape;
  if (shape.kind === "line") {
    const [[u,v],[s,t]] = shape.points;
    const x1 = u*w, y1 = v*h, x2 = s*w, y2 = t*h;
    const distance = Math.hypot(x2-x1, y2-y1);
    if (distance < 1) return;
    const span = clamp(distance / w * 1811, 269, 1497);
    const mark = markTools.sampleMark(marks, {span, tone:shape.tone, seed:shape.seed});
    const pts = markTools.placeMark(mark, {x1, y1, x2, y2});
    const mean = pts.reduce((s,p) => s + p.spread, 0) / pts.length;
    const profile = pts.slice(1).map((b, i) => {
      const a = pts[i];
      return [(a.spread + b.spread) / (2 * mean), (a.response + b.response) / 440];
    });
    return { points:pts.map(q=>[q.x,q.y]), style:{color,width,kind:"line",profile} };
  }
  const points = shape.points.map(([x,y])=>[x*w,y*h]);
  const profile = shape.points.slice(1).map(([,,p,tilt])=>[.2 + p * 1.6 + tilt * .28, .68 + p * .45]);
  return {points,style:{color,width,kind:"pen",profile}};
}

export function trace({points,style}) {
  const arc = new Float64Array(points.length);
  for (let i=1; i<points.length; i++)
    arc[i] = arc[i-1] + Math.hypot(points[i][0]-points[i-1][0], points[i][1]-points[i-1][1]);
  return {points,style,arc,length:arc.at(-1)};
}

function segment(ctx, a, x, y, width, opacity) {
  ctx.lineWidth = Math.max(.2, width);
  ctx.globalAlpha = clamp(opacity, .08, 1);
  ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(x,y); ctx.stroke();
}

export function drawInk(ctx, stroke, fraction = 1) {
  if (!stroke || fraction <= 0) return;
  const {points, style} = stroke;
  const {color, width, profile, kind} = style;
  ctx.save();
  ctx.lineCap = ctx.lineJoin = "round";
  ctx.strokeStyle = ctx.fillStyle = color;
  if (points.length === 1 || stroke.length === 0) {
    ctx.beginPath();
    ctx.arc(...points[0], width * .5 * Math.sqrt(fraction), 0, Math.PI*2);
    ctx.fill();
    ctx.restore();
    return;
  }
  const partial = fraction < 1;
  const end = partial ? stroke.length * fraction : Infinity;
  if (!profile) {
    ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(...points[0]);
  }
  for (let i = 1; i < points.length; i++) {
    const a = points[i-1];
    let [x,y] = points[i];
    const last = partial && end <= stroke.arc[i];
    if (last && end < stroke.arc[i]) {
      const t = (end - stroke.arc[i-1]) / (stroke.arc[i] - stroke.arc[i-1]);
      x = a[0] + (x - a[0]) * t;
      y = a[1] + (y - a[1]) * t;
    }
    if (!profile) ctx.lineTo(x,y);
    else {
      const [weight, alpha] = profile[i-1];
      if (kind === "line") segment(ctx, a, x, y, width * weight * 1.46, alpha * .23);
      segment(ctx, a, x, y, width * weight, alpha);
    }
    if (last) break;
  }
  if (!profile) ctx.stroke();
  ctx.restore();
}
