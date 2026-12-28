// Shared by the editor, the live app and the downloaded app. The swatches are small samples from the
// first network, drawn once by scripts/draw-qr-shelf.mjs. Nothing here loads weights or runs a step.
import { LOOKS, MATERIALS, contents, qr, squaresFor, sideOf, finish, readBack, tint, calm } from "./qr.mjs";

const shelf = new URL("./shelf.webp", import.meta.url).href;
const looks = Object.keys(LOOKS), materials = Object.keys(MATERIALS), columns = 8;
const tile = key => looks.length + materials.indexOf(key);
const hex = color => /^#[0-9a-f]{6}$/i.test(color || "") ? color : "";

// The code uses the same text, module grid, side selection and color corrections as Run. Instead of
// growing the joins, tile small samples of the real materials. A recipe can supply its average color.
let sheet;
async function previewPixels(settings, squares, side, cell) {
  const width = side * cell;
  const surface = w => Object.assign(document.createElement("canvas"), { width: w, height: w }).getContext("2d", { willReadFrequently: true });
  const g = surface(width);
  let textured = false;
  const sides = await Promise.all([settings.background, settings.material].map(async (src, i) => {
    if (src) {
      if (!/^(data:image\/|blob:)/i.test(src) && !(/^examples\/[A-Za-z0-9_./-]+$/.test(src) && !src.includes(".."))) throw new Error();
      const img = new Image();
      img.src = src;
      await img.decode();
      const w = img.naturalWidth, h = img.naturalHeight, crop = Math.min(w, h), p = surface(width);
      p.fillStyle = "white";
      p.fillRect(0, 0, width, width);
      p.drawImage(img, (w - crop) / 2, (h - crop) / 2, crop, crop, 0, 0, width, width);
      return { pixels: p.getImageData(0, 0, width, width).data };
    }
    const s = sideOf(i, settings);
    if (s.end === undefined) return s;
    textured = true;
    if (typeof s.end === "object") {
      const color = hex((i ? settings.codeTexture : settings.backTexture).color);
      return s.color ? { color: s.color } : color ? { color: [1, 3, 5].map(j => parseInt(color.slice(j, j + 2), 16)) } : null;
    }
    if (!sheet) {
      const img = new Image();
      img.src = shelf;
      sheet = img.decode().then(() => img).catch(e => { sheet = null; throw e; });
    }
    const img = await sheet, size = img.naturalWidth / columns;
    const k = tile(materials.find(key => MATERIALS[key][0] === s.end)), sample = surface(size);
    sample.drawImage(img, (k % columns) * size, Math.floor(k / columns) * size, size, size, 0, 0, size, size);
    g.fillStyle = g.createPattern(sample.canvas, "repeat");
    squares.forEach((v, j) => { if (v === i) g.fillRect((j % side) * cell, Math.floor(j / side) * cell, cell, cell); });
    return s;
  }));
  if (sides.includes(null)) return null;
  const drawn = sides.some(s => s.end !== undefined) ? g.getImageData(0, 0, width, width).data : null;
  if (drawn && !settings.codeTexture && !settings.backTexture && !settings.codeColor && !settings.backColor && !settings.background && !settings.material) {
    tint(drawn, width, squares, cell, 0, 0);
    calm(drawn, width, squares, cell, 0, 0);
    return { d: drawn, read: readBack(drawn, width, squares, cell, 0, 0), textured };
  }
  return { ...finish(drawn, width, squares, cell, 0, 0, sides), textured };
}

// A contrast check alone cannot tell us that a scanner read the text. An unsupported scanner, or an
// error starting it, says nothing about whether this particular code can be read.
export async function scanPreview(canvas, text) {
  try {
    if (typeof BarcodeDetector !== "function") return null;
    if (BarcodeDetector.getSupportedFormats && !(await BarcodeDetector.getSupportedFormats()).includes("qr_code")) return null;
    const found = await new BarcodeDetector({ formats: ["qr_code"] }).detect(canvas);
    return found.some(item => item.rawValue === text);
  } catch { return null; }
}

function previewStyles() {
  if (document.getElementById("qr-preview-style")) return;
  const style = document.createElement("style");
  style.id = "qr-preview-style";
  style.textContent = `
.qr-looks:not([hidden]){ display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); max-width:28rem; gap:.2rem; margin:.3rem 0 0 }
.qr-looks button,.qr-choices button,.qrside button.qr-browse,.field button.qr-browse{
  box-sizing:border-box; display:grid; place-items:center; padding:2px; border:1px solid var(--line,#68718c); border-radius:.45rem;
  background:var(--panel2,#1d2236); color:var(--ink,#eef1f7); min-width:0; cursor:pointer; font:inherit; touch-action:manipulation }
.qr-looks button{ aspect-ratio:1; width:100%; min-height:26px }
@container qr (max-width:250px){
  .qr-looks:not([hidden]){ grid-template-columns:repeat(4,minmax(0,1fr)); max-width:13rem }
  .body .qrside:not([hidden]):has(> .qr-browse){ display:grid; grid-template-columns:34px minmax(0,1fr) auto 34px; row-gap:.15rem }
  .qrside label{ grid-area:1/1/2/3 }
  .qrside [data-qr-reset]{ grid-area:1/3 }
  .qrside [data-qr-color]{ grid-area:1/4 }
  .qrside .qr-browse{ grid-area:2/1 }
  .qrside [data-qr-texture]{ grid-area:2/2/3/5 }
}
.qr-looks button[aria-checked=true],.qr-choices button[aria-pressed=true]{ border-color:var(--accent,#8c99ff); box-shadow:0 0 0 1px var(--accent,#8c99ff) }
.qr-preview-tile{ display:block; width:100%; aspect-ratio:1; background-image:url("${shelf}"); background-size:800% 400%; border-radius:.25rem }
.qrside button.qr-browse,.field button.qr-browse{ width:34px; height:34px; position:relative }
.field:has(> .qr-browse){ display:grid; grid-template-columns:44px minmax(0,1fr); column-gap:.4rem }
.field:has(> .qr-browse) label{ grid-column:1/-1 }
.field button.qr-browse{ width:44px; height:44px }
.qr-browse::after{ content:""; position:absolute; bottom:3px; right:3px; width:11px; height:11px; border-radius:2px;
  background:linear-gradient(90deg,transparent 43%,#151827 43% 57%,transparent 57%),linear-gradient(transparent 43%,#151827 43% 57%,transparent 57%),white; border:2px solid #151827 }
.qr-looks button:is(:hover,:focus-visible),button.qr-browse:is(:hover,:focus-visible),.qr-choices button:is(:hover,:focus-visible){ outline:2px solid var(--ink,#fff); outline-offset:1px }
dialog.qr-choices{ box-sizing:border-box; margin:auto; padding:0 1rem 1rem; width:min(35rem,96vw); max-width:96vw; max-height:90vh;
  max-height:90dvh; overflow:auto; overscroll-behavior:contain; color:var(--ink,#eef1f7); background:var(--panel,#12151d); border-radius:1rem; border:1px solid var(--line,#68718c) }
.qr-choices::backdrop{ background:#060814aa }
.qr-choices > div:first-child{ position:sticky; top:0; display:flex; align-items:center; justify-content:space-between; font-weight:700;
  background:inherit; padding:.6rem 0; z-index:1 }
.qr-choices > div:first-child button{ width:40px; height:40px; font-size:1.3rem }
.qr-choices > div + div{ display:grid; gap:.5rem; grid-template-columns:repeat(auto-fit,minmax(min(5rem,100%),1fr)) }
.qr-choices button[data-qr-key]{ align-content:start; padding:.25rem; width:auto; font-size:.8rem; line-height:1.25; gap:.3rem; overflow-wrap:anywhere; scroll-margin-block:4rem .6rem }
.qr-choices [data-qr-key=more] span{ display:grid; place-items:center; font-size:1.6rem }
@media(max-width:450px){
  .qr-choices > div + div{ grid-template-columns:repeat(4,minmax(0,1fr)); gap:.35rem }
  .qr-choices button[data-qr-key]{ font-size:.75rem }
}
[data-qr-preview]:not([hidden]){ display:flex; align-items:center; gap:.6rem; color:var(--dim,#aeb7c8); font-size:.75rem; line-height:1.4; overflow-wrap:anywhere }
.field [data-qr-preview]{ margin-top:.6rem; grid-column:1/-1 }
[data-qr-preview] canvas,[data-qr-preview][aria-busy=true]::before{ width:min(50%,148px); flex:none; aspect-ratio:1; border-radius:.35rem }
[data-qr-preview][aria-busy=true]::before{ content:""; background:var(--panel2,#1d2236) }
[data-qr-preview] strong{ display:block; color:var(--ink,#eef1f7); margin-bottom:.15rem }
[data-qr-preview] [data-warn]{ color:var(--warn,#ffbd72) }
`;
  document.head.append(style);
}
function element(tag, parent, text) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (parent) parent.append(el);
  return el;
}
function button(parent, label) {
  const b = element("button", parent);
  b.type = "button";
  b.title = label;
  b.setAttribute("aria-label", label);
  b.onpointerdown = e => e.stopPropagation();
  return b;
}
function swatch(b, k, color) {
  const sample = b.firstElementChild || element("span", b);
  sample.className = "qr-preview-tile";
  sample.setAttribute("aria-hidden", "true");
  sample.style.backgroundColor = color || "";
  sample.style.backgroundImage = k < 0 ? "none" : "";
  sample.style.backgroundPosition = (k % columns) * 100 / (columns - 1) + "% " + Math.floor(k / columns) * 100 / 3 + "%";
  return sample;
}
function choose(select, value) {
  if (!select.isConnected || select.disabled || select.value === value) return;
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

function tileKeys(group, pick) {
  group.onkeydown = e => {
    const all = [...group.children], i = all.indexOf(e.target);
    const cols = getComputedStyle(group).gridTemplateColumns.split(" ").length, stride = cols < all.length ? cols : 1;
    const next = { ArrowLeft: i - 1, ArrowUp: i - stride, ArrowRight: i + 1, ArrowDown: i + stride, Home: 0, End: all.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const b = all[(next + all.length) % all.length];
    b.focus({ preventScroll: pick });
    if (pick) b.click();
  };
}

function lookTiles(select, t) {
  const row = element("div");
  row.className = "qr-looks";
  row.setAttribute("role", "radiogroup");
  row.setAttribute("aria-label", t("QR styles"));
  for (const option of select.options) {
    const k = looks.indexOf(option.value);
    if (k < 0) continue;
    const b = button(row, option.label);
    b.dataset.qrLook = option.value;
    b.setAttribute("role", "radio");
    swatch(b, k);
    b.onclick = () => choose(select, option.value);
  }
  tileKeys(row, true);
  select.after(row);
  return row;
}

function browse(select, color, t) {
  const dialog = element("dialog", document.body);
  dialog.className = "qr-choices";
  const title = select.getAttribute("aria-label") || select.labels[0]?.textContent || t("Browse textures");
  dialog.setAttribute("aria-label", title);
  const head = element("div", dialog, title), close = button(head, t("Close")), list = element("div", dialog);
  close.textContent = "×";
  close.onclick = () => dialog.close();
  dialog.onclose = () => dialog.remove();
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
  dialog.onkeydown = e => e.stopPropagation();
  for (const option of select.options) {
    const b = button(list, option.label), key = option.value;
    b.dataset.qrKey = key;
    b.setAttribute("aria-pressed", String(option.selected));
    const sample = swatch(b, materials.includes(key) ? tile(key) : -1, key === "more" ? "" : color);
    if (key === "more") sample.textContent = "+";
    b.append(option.label);
    b.onclick = () => { dialog.close(); choose(select, key); };
  }
  tileKeys(list, false);
  dialog.showModal();
  list.querySelector("[aria-pressed=true]")?.focus();
}

function decorate({ look, codeTexture, backTexture }, settings, t) {
  if (look) {
    const row = look.parentElement.querySelector(".qr-looks") || lookTiles(look, t);
    row.hidden = look.hidden || look.disabled;
    for (const b of row.children) {
      const selected = b.dataset.qrLook === look.value;
      b.setAttribute("aria-checked", String(selected));
      b.tabIndex = selected || (look.value === "custom" && b === row.firstElementChild) ? 0 : -1;
    }
  }
  for (const [i, select] of [backTexture, codeTexture].entries()) {
    if (!select) continue;
    const own = i ? settings.codeTexture : settings.backTexture;
    const color = hex(i ? settings.codeColor : settings.backColor) || hex(own?.color) || (i ? "#000000" : "#ffffff");
    let b = select.parentElement.querySelector(".qr-browse");
    if (!b) {
      b = button(null, t("Browse textures"));
      b.className = "qr-browse";
      b.setAttribute("aria-haspopup", "dialog");
      select.before(b);
    }
    b.disabled = select.disabled;
    b.setAttribute("aria-label", [t("Browse textures"), select.selectedOptions[0]?.label].filter(Boolean).join(" · "));
    b.onclick = () => browse(select, color, t);
    swatch(b, materials.includes(select.value) ? tile(select.value) : -1, color);
  }
}

// Request only the two pictures that replace materials. The preview is of the code itself, even
// when Run will place it on a larger picture. A route or stale input cannot be guessed in advance.
function previewSettings(n, input, value) {
  const { codeTexture, backTexture, codeColor, backColor } = n.fields;
  let waiting = false;
  function field(key) {
    const wire = value(n, key);
    if (wire === undefined) waiting = true;
    return wire === null ? n.fields[key] : wire;
  }
  function picture(key) {
    const { status, src } = input(n, key);
    if (status === "ready") return src;
    if (status !== "empty") waiting = true;
  }
  return { codeTexture, backTexture, codeColor, backColor, text: field("text"), look: field("look"),
    background: picture("background"), material: picture("material"), waiting };
}

export function mountPreview(host, { controls, n, input, value, t }) {
  previewStyles();
  const canvas = element("canvas", host), copy = element("div", host);
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", t("QR preview"));
  element("strong", copy, t("QR preview"));
  const detail = element("div", copy), status = element("div", copy);
  status.setAttribute("role", "status");
  let previous, timer;
  function report(key, warn = false) {
    status.textContent = t(key);
    status.toggleAttribute("data-warn", warn);
  }
  return function update() {
    if (!host.isConnected) return;
    const settings = previewSettings(n, input, value);
    decorate(controls(), settings, t);
    if (previous && Object.keys(settings).every(k => previous[k] === settings[k])) return;
    previous = settings;
    clearTimeout(timer);
    const current = () => host.isConnected && previous === settings;
    host.removeAttribute("aria-busy");
    canvas.hidden = true;
    canvas.width = 0;
    detail.textContent = status.textContent = "";
    host.hidden = !settings.waiting && !String(settings.text ?? "").trim();
    if (host.hidden) return;
    if (settings.waiting) return report("Waiting for a connected input.");
    if (String(settings.text).trim().length > 666) return report("That’s too long for a QR code. Use a shorter link.", true);
    host.setAttribute("aria-busy", "true");
    timer = setTimeout(async () => {
      if (!current()) return;
      try {
        const text = contents(settings.text), squares = squaresFor(qr(text)), side = Math.sqrt(squares.length);
        const cell = Math.max(3, Math.floor(224 / side)), width = cell * side;
        const pixels = await previewPixels(settings, squares, side, cell);
        if (!current()) return;
        host.removeAttribute("aria-busy");
        if (!pixels) return report("Run to see your custom texture.");
        canvas.width = canvas.height = width;
        canvas.getContext("2d").putImageData(new ImageData(pixels.d, width, width), 0, 0);
        canvas.hidden = false;
        if (pixels.textured) detail.textContent = t("Textures are approximate.");
        const scan = await scanPreview(canvas, text);
        if (!current()) return;
        if (scan === false) report("Couldn’t scan this preview. Try Black and white.", true);
        else if (scan === true) report("This browser read the preview.");
        else if (!pixels.read.ok) report("Low contrast. Try Black and white.", true);
        else report("Scan check unavailable.");
      } catch (e) {
        if (!current()) return;
        host.removeAttribute("aria-busy");
        report(e instanceof RangeError ? "That’s too long for a QR code. Use a shorter link." : "Couldn’t load the QR preview.", true);
      }
    }, 140);
  };
}
