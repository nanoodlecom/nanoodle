// The free media steps that need more than a few lines: Composite images. They run on the visitor's own device.
// One module without imports, shared by the editor and the player. A downloaded app holds it as a plain script (packMediaTools).

const MAX_SIDE = 8192;
const number = (value, fallback) => Number.isFinite(parseFloat(value)) ? parseFloat(value) : fallback;
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

/* ---------- Composite images ---------- */

// Where each picture goes, as in the nanoodle libraries: { width, height, places:[{ x, y, w, h }] }.
//   layer  the first picture keeps its size and every other one is laid on it
//   over   one under the other, all as wide as the widest
//   row    side by side, all as tall as the tallest
//   grid   in cells as large as the largest picture
export function compositePlan(sizes, fields = {}) {
  const gap = Math.max(0, Math.round(number(fields.gap, 0))), layout = fields.layout;
  if (layout === "layer") {
    const [base, ...rest] = sizes, k = clamp(number(fields.scale, 50), 1, 1000) / 100;
    const across = number(fields.x, 50) / 100, down = number(fields.y, 50) / 100;
    return { width: base.w, height: base.h, places: [{ x: 0, y: 0, w: base.w, h: base.h }, ...rest.map((s) => {
      const fit = Math.min(base.w / s.w, base.h / s.h) * k;   // 100% is as large as fits on the first picture
      const w = Math.max(1, Math.round(s.w * fit)), h = Math.max(1, Math.round(s.h * fit));
      return { x: Math.round((base.w - w) * across), y: Math.round((base.h - h) * down), w, h };
    })] };
  }
  const W = Math.max(...sizes.map((s) => s.w)), H = Math.max(...sizes.map((s) => s.h)), places = [];
  if (layout === "row") {
    let x = 0;
    for (const s of sizes) { const w = Math.max(1, Math.round((s.w * H) / s.h)); places.push({ x, y: 0, w, h: H }); x += w + gap; }
    return { width: x - gap, height: H, places };
  }
  if (layout === "grid") {
    const cols = Math.ceil(Math.sqrt(sizes.length)), rows = Math.ceil(sizes.length / cols);
    sizes.forEach((s, i) => {
      const fit = Math.min(W / s.w, H / s.h), w = Math.max(1, Math.round(s.w * fit)), h = Math.max(1, Math.round(s.h * fit));
      places.push({ x: (i % cols) * (W + gap) + Math.round((W - w) / 2), y: Math.floor(i / cols) * (H + gap) + Math.round((H - h) / 2), w, h });
    });
    return { width: cols * (W + gap) - gap, height: rows * (H + gap) - gap, places };
  }
  let y = 0;
  for (const s of sizes) { const h = Math.max(1, Math.round((s.h * W) / s.w)); places.push({ x: 0, y, w: W, h }); y += h + gap; }
  return { width: W, height: y - gap, places };
}

function openPicture(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn’t read one of the pictures."));
    img.src = src;
  });
}
// toData turns a picture on the web into a data URL, so that the browser lets the canvas be read again.
async function readPicture(url, toData, signal) {
  const src = /^(data|blob):/i.test(url) ? url : await toData(url).catch((e) => {
    signal?.throwIfAborted();
    throw new Error("Couldn’t download one of the pictures. Save it to your device and add it with an Image input.", { cause: e });
  });
  const img = await openPicture(src);
  signal?.throwIfAborted();
  return img;
}
function canvasOf(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  // A canvas over this browser's limit (phones) ignores every stroke: see whether one dot stays.
  ctx?.fillRect(width - 1, height - 1, 1, 1);
  if (ctx?.getImageData(width - 1, height - 1, 1, 1).data[3] !== 255) throw new Error("The result is too large for this device. Make the pictures smaller with Resize / crop first.");
  ctx.clearRect(width - 1, height - 1, 1, 1);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}
const BACKGROUNDS = { dark: "rgb(24,26,32)", light: "rgb(242,243,245)" };

export async function composite(urls, fields, { toData, signal } = {}) {
  if (urls.length < 2) throw new Error("Connect at least two pictures.");
  const pictures = [];
  for (const url of urls) pictures.push(await readPicture(url, toData, signal));
  const { width, height, places } = compositePlan(pictures.map((p) => ({ w: p.naturalWidth || 1, h: p.naturalHeight || 1 })), fields);
  if (width > MAX_SIDE || height > MAX_SIDE) throw new Error("The result would be larger than 8192 pixels. Make the pictures smaller with Resize / crop first.");
  const { canvas, ctx } = canvasOf(width, height), named = String(fields.background || "").trim();
  const color = BACKGROUNDS[named] || (/^#?[0-9a-f]{6}$/i.test(named) ? "#" + named.replace("#", "") : "");
  if (color) { ctx.fillStyle = color; ctx.fillRect(0, 0, width, height); }
  pictures.forEach((p, i) => ctx.drawImage(p, places[i].x, places[i].y, places[i].w, places[i].h));
  return canvas.toDataURL("image/png");
}
