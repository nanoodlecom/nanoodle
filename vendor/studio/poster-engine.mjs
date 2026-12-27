// Print geometry and stroke rendering. The learned readers supply the placement,
// color proposals, pencil profile and pen pressure. All safety margins and glyph
// measurements are editorial constraints applied after drawing each proposal.
import { clamp, color, numeric, oneOf } from "./ui.mjs";
import { readable, rectInPixels } from "./layout/typeset.mjs";
import { sampleMark, placeMark } from "./gestures/marks/index.mjs";
import { pressure } from "./gestures/pressure.mjs";

export const sizes = { square: [1080, 1080], portrait: [1080, 1350], story: [810, 1440], wide: [1440, 810] };
export const tones = ["medium", "light", "heavy"];
export const limits = { points: 320, strokes: 48 };
const printed = { title: '400 100px "Righteous", sans-serif', support: '700 100px "Manrope", sans-serif' };
const unit = v => Number.isFinite(v) ? clamp(v, 0, 1) : 0;
const bounded = (n, d) => numeric(n, 0, 65535, d);
const short = (s, d) => typeof s === "string" ? Array.from(s.replace(/\s+/g, " ")).slice(0, 80).join("") : d;
function stroke(data) {
  const pen = data?.kind === "pen";
  if (!Array.isArray(data?.points)) return;
  const points = data.points.slice(0, pen ? limits.points : 2);
  if (points.length < 2 || !points.every(a => Array.isArray(a) && a.length >= (pen ? 4 : 2))) return;
  return {
    kind: pen ? "pen" : "line", seed: bounded(data.seed, 1), color: color(data.color, "#dc4b35"),
    width: numeric(data.width, 1, 30, 8), tone: oneOf(data.tone, tones),
    points: points.map(([x, y, p, tilt]) => pen ? [unit(x), unit(y), unit(p), unit(tilt)] : [unit(x), unit(y)])
  };
}

export function settings(data, t = s => s) {
  const p = data || {};
  const offsets = {};
  for (const k of ["photo", "title", "support"]) {
    const v = p.offsets?.[k];
    if (Array.isArray(v) && v.length === 2 && v.every(Number.isFinite))
      offsets[k] = v.map(q => clamp(q, -1, 1));
  }
  return {
    format: oneOf(p.format, [...Object.keys(sizes), "picture"]),
    title: short(p.title, t("Field notes")), support: short(p.support, t("Edition 01")),
    fit: oneOf(p.fit, ["crop", "fit"]), seed: bounded(p.seed, 889), inkSeed: bounded(p.inkSeed, 9),
    tone: oneOf(p.tone, tones), underline: oneOf(p.underline, ["medium", "heavy", "light", "off"]),
    paper: color(p.paper, "#faefd8"), mark: color(p.mark, "#cd412d"), width: numeric(p.width, 1, 30, 8),
    titleInk: color(p.titleInk, ""), supportInk: color(p.supportInk, ""), offsets,
    strokes: Array.isArray(p.strokes) ? p.strokes.slice(0, limits.strokes).map(stroke).filter(Boolean) : []
  };
}

export function formatSize(p, picture) {
  if (p.format !== "picture") return sizes[p.format];
  const scale = Math.min(1, 1440 / Math.max(picture.naturalWidth, picture.naturalHeight));
  return [picture.naturalWidth, picture.naturalHeight].map(v => Math.max(1, Math.round(v * scale)));
}

// Every alternative starts from its square design. The paired reformat model
// sees that same design and the requested aspect. A small shortlist helps avoid
// tiny copy, severe photo crops, and low-contrast text on a busy image.
export function planFor(layouts, p, measure) {
  const [width, height] = sizes[p.format];
  const content = { title: p.title.trim(), support: p.support.trim(), photo: true, background: true };
  const options = {
    measure, width:1080, height:1080, seed:p.seed * 197, noPhotoText:true, tries:32,
    margin:.05, pad:.035, minimumTitle:64, minimumSupport:25, minimumRatio:1.8
  };
  const source = readable(layouts, content, options);
  return p.format === "square" ? source : readable(layouts, content, {
    ...options, original: source, width, height, seed:p.seed * 503,
    preservePhoto:true, minimumTitle:50, minimumSupport:22
  });
}

export function textMeasure(ctx) {
  const widths = new Map();
  return (s, role) => {
    const key = role + s;
    if (widths.has(key)) return widths.get(key);
    ctx.font = printed[role];
    const m = ctx.measureText(s);
    const width = Math.max(m.width, (m.actualBoundingBoxLeft || 0) + (m.actualBoundingBoxRight || 0)) / 100;
    widths.set(key, width);
    return width;
  };
}

function drawPicture(ctx, image, rect, crop) {
  const { x, y, width:w, height:h } = rect;
  const scale = (crop ? Math.max : Math.min)(w / image.naturalWidth, h / image.naturalHeight);
  const dw = image.naturalWidth * scale, dh = image.naturalHeight * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}
const overlap = (a,b) => a.x < b.x+b.width && b.x < a.x+a.width && a.y < b.y+b.height && b.y < a.y+a.height;

export function paintPage(ctx, picture, plan, inks, p, marks) {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  if (!plan) {
    ctx.drawImage(picture, 0, 0, width, height);
    return {};
  }
  const boxes = rectInPixels(plan, width, height);
  for (const [role, box] of Object.entries(boxes)) {
    const [x,y] = p.offsets[role] || [0, 0];
    box.x = clamp(box.x + x * width, 0, width - box.width);
    box.y = clamp(box.y + y * height, 0, height - box.height);
  }
  ctx.fillStyle = p.paper;
  ctx.fillRect(0, 0, width, height);
  drawPicture(ctx, picture, boxes.photo, p.fit === "crop");
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (const role of ["title", "support"]) {
    const box = boxes[role];
    if (!box) continue;
    const { fontSize } = plan.text[role];
    ctx.font = printed[role].replace("100px", fontSize + "px");
    const text = p[role].trim();
    const m = ctx.measureText(text);
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const baseline = y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    const textBox = {
      x: x - m.actualBoundingBoxLeft, y: baseline - m.actualBoundingBoxAscent,
      width:m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
      height:m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
    };
    if (overlap(textBox, boxes.photo)) {
      ctx.fillStyle = p.paper;
      const edge = Math.round(fontSize * .15);
      ctx.fillRect(textBox.x - edge, textBox.y - edge, textBox.width + edge * 2, textBox.height + edge * 2);
    }
    ctx.fillStyle = p[role + "Ink"] || inks[role];
    ctx.fillText(text, x, baseline);
    if (role === "title" && p.underline !== "off") {
      const y = textBox.y + textBox.height + fontSize * .105;
      drawPencil(ctx, marks, {
        seed: p.seed, tone: p.underline, width: Math.min(15, fontSize * .09), color: p.mark,
        points: [[textBox.x / width, y / height], [(textBox.x + textBox.width) / width, y / height]]
      });
    }
  }
  return boxes;
}

function segment(ctx, a, b, width, opacity) {
  ctx.lineWidth = Math.max(.2, width);
  ctx.globalAlpha = clamp(opacity, .08, 1);
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
}

export function drawPencil(ctx, marks, {seed, tone, width, color, points}) {
  const { width:w, height:h } = ctx.canvas;
  const [[u, v], [s, t]] = points;
  const x1 = u*w, y1 = v*h, x2 = s*w, y2 = t*h, distance = Math.hypot(x2-x1, y2-y1);
  if (distance < 1) return;
  const span = clamp(distance / w * 1811, 269, 1497);
  const mark = sampleMark(marks, { span, tone, seed });
  const path = placeMark(mark, {x1, y1, x2, y2});
  ctx.save(); ctx.strokeStyle = color; ctx.lineCap = "round";
  // Preserve the measured centerline, relative spread and visible pigment.
  const mean = path.reduce((s, p) => s + p.spread, 0) / path.length;
  for (let i = 1; i < path.length; i++) {
    const a = path[i-1], b = path[i];
    const weight = width * (a.spread + b.spread) / (2 * mean);
    const response = (a.response + b.response) / 440;
    segment(ctx, a, b, weight * 1.46, response * .23);
    segment(ctx, a, b, weight, response);
  }
  ctx.restore();
}

// User records coordinates with an ordinary mouse, finger or pen. Pressure
// inference consumes the relative clock and path geometry. Keep only the
// resulting shape and ink in the editable backup, never device timestamps.
export function penShape(model, samples, seed, width, height) {
  const timed = samples.map(q => ({ x: q.x * width, y: q.y * height, timeMs:q.timeMs }));
  const points = pressure(model, timed, {seed});
  return points.map(({ x, y, pressure, tiltX, tiltY }) => [
    unit(x / width), unit(y / height), unit(pressure), unit(Math.hypot(tiltX, tiltY))
  ]);
}

export function drawStroke(ctx, marks, shape) {
  if (shape.kind === "line") return drawPencil(ctx, marks, shape);
  const { width, height } = ctx.canvas;
  ctx.save(); ctx.strokeStyle = shape.color; ctx.lineCap = "round";
  let prev;
  for (const [x,y,p,tilt] of shape.points) {
    const point = { x: x * width, y: y * height };
    if (prev) segment(ctx, prev, point, shape.width * (.2 + p * 1.6 + tilt * .28), .68 + p * .45);
    prev = point;
  }
  ctx.restore();
}
