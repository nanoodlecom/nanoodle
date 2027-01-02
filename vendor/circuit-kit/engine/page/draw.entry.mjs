// What needs the page of a browser: how large the words of a drawing come out, and an SVG as a PNG. Bundled by scripts/build.mjs into web/draw-page.js.
// The names in these drawings come from a model. They are shown and measured here, in a locked frame, where no script and no address can run or load.
import { toBase64 } from "../bytes.mjs";
import { serve } from "./serve.mjs";

function measure(raw) {
  const doc = new DOMParser().parseFromString(raw, "image/svg+xml");
  if (doc.querySelector("parsererror")) throw Error("the schematic is not a valid picture");
  for (const e of [...doc.querySelectorAll("script,foreignObject,image,use,a,animate,set,.sch-trace-hitbox")]) e.remove();
  for (const e of doc.querySelectorAll("*")) for (const a of [...e.attributes]) if (/^on|href$/i.test(a.name) || (/^data-/.test(a.name) && a.name !== "data-schematic-component-id" && a.name !== "data-real-to-screen-transform")) e.removeAttribute(a.name);
  for (const t of doc.querySelectorAll("text,title,desc,tspan")) for (const n of [...t.childNodes]) if (n.nodeType === 4) n.replaceWith(doc.createTextNode(n.data)); // plain text instead of CDATA, safe to put into a web page
  for (const s of doc.querySelectorAll("style")) s.textContent = s.textContent.replace(/@font-face\s*{[^}]*}/g, ""); // no word of the drawing uses it, and the frame loads none
  const svg = document.importNode(doc.documentElement, true);
  document.body.replaceChildren(svg);
  const [k, , , , ox, oy] = svg.getAttribute("data-real-to-screen-transform").match(/-?[\d.]+(?:e-?\d+)?/g).map(Number);
  const real = (x, y) => ({ x: (x - ox) / k, y: (oy - y) / k });
  const box = (e) => { // without the width of its lines. getBoundingClientRect counts that in one browser and not in another
    const b = e.getBBox(), m = e.getCTM(), at = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]), xs = at.map((p) => p[0]), ys = at.map((p) => p[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  };
  const shrink = (b, d) => ({ x0: b.x0 + d, y0: b.y0 + d, x1: b.x1 - d, y1: b.y1 - d });
  const common = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const area = (b) => Math.max(1e-6, (b.x1 - b.x0) * (b.y1 - b.y0));
  const mid = (b) => real((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2);
  const seen = (e) => { const s = getComputedStyle(e); return s.opacity !== "0" && s.display !== "none" && s.visibility !== "hidden"; };
  // Letters fill about 70 % of their line box.
  const texts = [...svg.querySelectorAll("text")].filter((t) => t.textContent.trim() && seen(t)).map((t) => {
    const b = box(t), tall = b.y1 - b.y0 > b.x1 - b.x0 && t.textContent.trim().length > 1, d = 0.15 * (tall ? b.x1 - b.x0 : b.y1 - b.y0);
    return { text: t.textContent.trim(), host: t.closest(".sch-component"), label: !!t.closest("[class*=net-label]") || /net-label/.test(t.getAttribute("class") || ""), b: tall ? { ...b, x0: b.x0 + d, x1: b.x1 - d } : { ...b, y0: b.y0 + d, y1: b.y1 - d } };
  });
  const comps = [...svg.querySelectorAll(".sch-component")].map((g) => {
    const solid = [...g.querySelectorAll(".sch-component-body,.sch-component-symbol-path,.sch-component-symbol-circle")].map(box).filter((q) => q.x1 > q.x0 || q.y1 > q.y0); // a path without length lies at 0, 0 in some browsers
    const b = solid.length ? solid.reduce((a, c) => ({ x0: Math.min(a.x0, c.x0), y0: Math.min(a.y0, c.y0), x1: Math.max(a.x1, c.x1), y1: Math.max(a.y1, c.y1) })) : null;
    const name = g.querySelector(".sch-component-name")?.textContent.trim();
    return { g, b, name };
  }).filter((c) => c.b);
  // The name of a box-shaped part is a free text beside it.
  for (const c of comps) if (!c.name) { const near = texts.filter((t) => /^[A-Z]{1,3}\d+$/.test(t.text) && t.b.y1 <= c.b.y0 + 12).sort((a, b) => Math.hypot(a.b.x0 - c.b.x0, a.b.y1 - c.b.y0) - Math.hypot(b.b.x0 - c.b.x0, b.b.y1 - c.b.y0))[0]; c.name = near?.text || "a part"; }
  const out = { bodies: [], texts: [], onBody: [], wires: [] };
  comps.forEach((a, i) => comps.slice(i + 1).forEach((c) => { if (common(shrink(a.b, 3), shrink(c.b, 3)) > 0) out.bodies.push({ a: a.name, b: c.name }); }));
  texts.forEach((a, i) => texts.slice(i + 1).forEach((c) => { const o = common(a.b, c.b); if (o > 0.08 * Math.min(area(a.b), area(c.b))) out.texts.push({ a: a.text, b: c.text, ...mid(a.b) }); }));
  for (const t of texts) for (const c of comps) if (t.host !== c.g && common(t.b, shrink(c.b, 2)) > 0.1 * area(t.b)) out.onBody.push({ a: t.text, b: c.name, ...mid(t.b) });
  for (const p of svg.querySelectorAll(".sch-trace-path")) {
    const n = p.getTotalLength(), hits = new Map();
    for (let s = 0; s <= n; s += 3) { const q = p.getPointAtLength(s); texts.forEach((t, i) => { const b = shrink(t.b, 2); if (q.x > b.x0 && q.x < b.x1 && q.y > b.y0 && q.y < b.y1) hits.set(i, (hits.get(i) || 0) + 1); }); }
    for (const [i, c] of hits) if (c > 2 && !out.wires.some((w) => w.i === i)) out.wires.push({ i, a: texts[i].text, ...mid(texts[i].b) });
  }
  // Crop to what is drawn.
  const ink = [...svg.querySelectorAll("path,circle,rect,text,line,polygon,polyline,ellipse")].filter((e) => !/boundary|overlay|hover/.test(e.getAttribute("class") || "") && !e.closest("[class*=hover],[class*=overlay]:not([class*=net-label])") && seen(e)).map(box).filter((b) => b.x1 > b.x0 || b.y1 > b.y0);
  const u = ink.reduce((a, c) => ({ x0: Math.min(a.x0, c.x0), y0: Math.min(a.y0, c.y0), x1: Math.max(a.x1, c.x1), y1: Math.max(a.y1, c.y1) }));
  const zoom = 110 / k, pad = 0.35 * k, v = { x: u.x0 - pad, y: u.y0 - pad, w: u.x1 - u.x0 + 2 * pad, h: u.y1 - u.y0 + 2 * pad };
  svg.setAttribute("viewBox", [v.x, v.y, v.w, v.h].map((n) => n.toFixed(1)).join(" "));
  svg.setAttribute("width", Math.round(v.w * zoom)); svg.setAttribute("height", Math.round(v.h * zoom));
  svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "Schematic");
  const back = svg.querySelector("rect.boundary"); if (back) for (const [n, x] of [["x", v.x], ["y", v.y], ["width", v.w], ["height", v.h]]) back.setAttribute(n, x.toFixed(1));
  for (const w of out.wires) delete w.i;
  document.body.replaceChildren();
  return { svg: new XMLSerializer().serializeToString(svg) + "\n", ...out };
}

const WIDTH = 1600, STRIP = 80;
/** An SVG as a PNG of 1600 pixels, with a banner above it that says what is wrong. banner: { text, bad } or null. → PNG as base64 */
async function paint(svg, banner) {
  const size = /viewBox="([^"]+)"/.exec(svg)?.[1].trim().split(/[\s,]+/).map(Number), own = (k) => Number(new RegExp(`<svg[^>]* ${k}="([\\d.]+)`).exec(svg)?.[1]);
  const [w, h] = size?.length === 4 ? size.slice(2) : [own("width"), own("height")], tall = Math.round((WIDTH * h) / w);
  const whole = new DOMParser().parseFromString(svg.replace(/<\?xml[^>]*>/, ""), "image/svg+xml").documentElement; // a picture needs its size in pixels to come out sharp
  whole.setAttribute("width", WIDTH); whole.setAttribute("height", tall); if (!size) whole.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const img = new Image(); img.src = "data:image/svg+xml;base64," + toBase64(new XMLSerializer().serializeToString(whole)); await img.decode();
  const canvas = document.createElement("canvas"), c = canvas.getContext("2d", { alpha: false, willReadFrequently: true }), font = "600 24px system-ui, sans-serif", lines = [];
  canvas.width = WIDTH;
  if (banner) { c.font = font; let line = ""; for (const word of banner.text.split(" ")) { const next = line ? `${line} ${word}` : word; if (line && c.measureText(next).width > WIDTH - 40) { lines.push(line); line = word; } else line = next; } lines.push(line); }
  const top = lines.length && 28 + Math.round(lines.length * 31.2);
  canvas.height = top + tall; c.fillStyle = "#fff"; c.fillRect(0, 0, WIDTH, top + tall);
  if (top) { c.fillStyle = banner.bad ? "#b3261e" : "#8a5a00"; c.fillRect(0, 0, WIDTH, top); c.fillStyle = "#fff"; c.font = font; c.textBaseline = "middle"; lines.forEach((l, i) => c.fillText(l, 20, 14 + 31.2 * (i + 0.5))); }
  // In strips, with a pause after each: some browsers run this frame on the thread of the page around it, and a large board takes a second.
  for (let y = 0; y < tall; y += STRIP) {
    c.save(); c.beginPath(); c.rect(0, top + y, WIDTH, Math.min(STRIP, tall - y)); c.clip(); c.drawImage(img, 0, top, WIDTH, tall); c.restore();
    c.getImageData(0, top + y, 1, 1); await new Promise((ok) => setTimeout(ok)); // reading a pixel makes the browser draw now and not later, all at once
  }
  const blob = await new Promise((ok) => canvas.toBlob(ok, "image/png"));
  return toBase64(new Uint8Array(await blob.arrayBuffer()));
}
serve({ measure, paint });
