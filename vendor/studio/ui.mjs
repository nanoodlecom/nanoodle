// Studio controls deliberately use the editor's native inputs, language table,
// theme variables and local fonts. Text and saved names never become HTML.
export function element(tag, cls = "", text = "") {
  const item = document.createElement(tag);
  if (cls) item.className = cls;
  if (text) item.textContent = text;
  return item;
}

export function image(url, signal) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const clear = () => {
      img.onload = img.onerror = null;
      signal.removeEventListener("abort", cancel);
    };
    const cancel = () => { clear(); img.src = ""; reject(signal.reason); };
    signal.addEventListener("abort", cancel, { once: true });
    img.onload = () => {
      clear();
      if (img.naturalWidth && img.naturalHeight) resolve(img);
      else reject(new Error("Empty source image"));
    };
    img.onerror = () => { clear(); reject(new Error("Unreadable source image")); };
    img.src = url;
  });
}

let style;
export function getStyle() {
  return style ??= new Promise((resolve, reject) => {
    const link = element("link");
    link.rel = "stylesheet";
    link.href = new URL("./studio.css", import.meta.url).href;
    link.onload = resolve;
    link.onerror = () => { style = null; link.remove(); reject(new Error("Studio styles unavailable")); };
    document.head.append(link);
  });
}

const resources = new Map();
export function resource(name) {
  // Every caller uses an internal constant. No workflow URL is resolved here.
  if (!resources.has(name)) {
    const url = new URL(name, import.meta.url);
    const pending = fetch(url, { mode: "same-origin" }).then(r => {
      if (!r.ok) throw new Error("Missing studio resource " + name);
      return name.endsWith(".json") ? r.json() : r.arrayBuffer();
    });
    resources.set(name, pending);
    pending.catch(() => resources.delete(name));
  }
  return resources.get(name);
}

export const clamp = (v, low, high) => Math.max(low, Math.min(v, high));
export const numeric = (v, low, high, fallback) => Number.isFinite(v) ? clamp(Math.round(v), low, high) : fallback;
export const oneOf = (v, list) => list.includes(v) ? v : list[0];
export const color = (v, fallback) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
export const size = (width, height) => width + " × " + height;
export function fitCanvas(canvas, width, height) {
  canvas.style.setProperty("--ratio", String(width / height));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  return canvas.getContext("2d");
}

export function panelTools(panel, t) {
  const el = element;
  const row = (...items) => {
    const box = el("div", "is-row");
    box.append(...items);
    panel.append(box);
    return box;
  };
  const note = value => {
    const text = el("p", "is-note", t(value));
    panel.append(text);
    return text;
  };
  const field = (key, name, { type = "text", options, value, min = 0, max = 100, step = 1, unit = "", length, rows }, change) => {
    const label = el("label", "is-field");
    const text = el("span", "is-label", t(name));
    const control = el(options ? "select" : rows ? "textarea" : "input");
    if (!rows && !options) control.type = type;
    if (rows) control.rows = rows;
    control.dataset.setting = key;
    if (options) for (const [val, title] of options) control.add(new Option(t(title), val));
    if (length) control.maxLength = length;
    label.append(text, control);
    label.classList.toggle("is-color", type === "color");
    const number = type === "range" || type === "number";
    const display = el("output");
    if (number) {
      control.min = min;
      control.max = max;
      control.step = step;
      if (type === "range") text.append(display);
    }
    const set = v => {
      control.value = v;
      display.textContent = control.value + unit;
    };
    set(value);
    control.addEventListener(options || type === "number" ? "change" : "input", () => {
      let v = control.value;
      if (number) {
        const q = control.valueAsNumber;
        v = Number.isFinite(q) ? clamp(Number((Math.round(q / step) * step).toFixed(5)), min, max) : value;
        set(v);
      }
      change(v);
    });
    return { label, control, set };
  };
  const button = (name, click, cls = "") => {
    const b = el("button", cls, t(name));
    b.type = "button";
    b.onclick = click;
    return b;
  };
  return { row, field, button, note };
}

// Retain fractional positions for strokes across preview sizes and recipe edits.
export function position(canvas, e) {
  const r = canvas.getBoundingClientRect();
  return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
}
export function drag(canvas, { start, move, finish, cancel }) {
  let id;
  canvas.onpointerdown = e => {
    if (e.button !== 0 || id != null || start(e) === false) return;
    id = e.pointerId;
    canvas.setPointerCapture(id);
    e.preventDefault();
  };
  canvas.onpointermove = e => { if (e.pointerId === id) move(e); };
  canvas.onpointerup = e => { if (e.pointerId === id) { id = null; finish?.(e); } };
  canvas.onlostpointercapture = canvas.onpointercancel = e => {
    if (e.pointerId === id) { id = null; cancel?.(); }
  };
}
