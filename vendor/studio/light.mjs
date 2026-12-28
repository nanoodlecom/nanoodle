import { clamp, drag, element, fitCanvas, numeric, oneOf, position, resource, size } from "./ui.mjs";
import { adjusted, cropMaps, inputFor, pixels } from "./materials/maps.mjs";
import { environments, roomControls, roomSettings } from "./rooms.mjs";

const families = ["asphalt", "bark", "brick", "concrete", "fabric", "foliage", "gravel", "ground",
  "leather", "marble", "metal", "paving", "plaster", "plastic", "rock", "roofing", "snow", "tiles", "wood"];
const views = { lit: "Lit", normal: "Normal", roughness: "Roughness" };
const labels = { lit: "Lit picture", normal: "OpenGL normal map", roughness: "Roughness map" };
const files = { lit: "lit.png", normal: "normal-gl.png", roughness: "roughness.png" };

// Hints for recognizable single materials on the editor's Texture maker shelf.
// Anonymous particles and blends start without a hint. Every hint is editable.
export function shelfFamily(recipe) {
  if (!recipe || recipe.b !== -1 || !Number.isInteger(recipe.a)) return "";
  // A particle id identifies a row within one network. Recipes v1 and
  // v2 both use the first table. For example, row 921 changed material.
  if (recipe.v === 3) return ({
    831:"brick", 172:"marble", 770:"rock", 815:"paving", 909:"tiles", 129:"tiles", 1018:"tiles",
    676:"wood", 256:"wood", 107:"fabric", 535:"fabric", 12:"leather", 38:"leather",
    178:"foliage", 410:"gravel", 921:"metal", 860:"concrete", 1006:"plaster",
    400:"roofing", 520:"roofing"
  })[recipe.a] || "";
  if (recipe.v != null && recipe.v !== 1 && recipe.v !== 2) return "";
  return ({
    50:"brick", 887:"marble", 808:"rock", 73:"paving", 961:"tiles", 906:"tiles", 550:"tiles",
    434:"wood", 170:"wood", 417:"fabric", 694:"fabric", 110:"leather", 782:"leather",
    300:"foliage", 160:"gravel", 70:"metal", 921:"concrete", 837:"plaster",
    476:"roofing", 840:"roofing"
  })[recipe.a] || "";
}

export function settings(data, references, rooms) {
  const p = data || {};
  const family = oneOf(p.family, ["", ...families]);
  const names = references.filter(item => !family || family === item.family).map(item => item.name);
  return {
    model: oneOf(p.model, ["model", "relief"]),
    family, style: oneOf(p.style, ["default", "nearest", "family", ...names]),
    size: oneOf(p.size, [256, 512]), view: oneOf(p.view, Object.keys(views)),
    ...roomSettings(p, rooms),
    depth: numeric(p.depth, 0, 300, 100), matte: numeric(p.matte, -80, 80, 0),
  };
}

export async function mount({ t, picture, texture, previous, canvas, stage, strip, hint, download, addMaps, field, row,
  note, button, signal, show, remember }) {
  const [{ references }, rooms] = await Promise.all([resource("./materials/model/finishes.json"), environments()]);
  signal.throwIfAborted();
  const p = settings(previous || { family:shelfFamily(texture) }, references, rooms);
  let source, raw, maps, worker, key, lastFrame, timer, busy = false;
  const cache = new Map();
  const dots = new Map();
  const light = element("span", "is-light");
  light.hidden = true;
  stage.append(light);
  const status = element("div", "is-working");
  const progress = element("progress");
  const halt = button("Stop", stop);
  status.append(progress, halt);
  stage.append(status);
  for (const [key, label] of Object.entries(views)) {
    const b = button(label, () => {
      p.view = key;
      update();
    });
    b.dataset.map = key;
    const thumb = element("canvas");
    thumb.width = thumb.height = 48;
    b.prepend(thumb);
    dots.set(key, { b, thumb });
    strip.append(b);
  }
  const before = button("Original", () => {
    before.setAttribute("aria-pressed", String(before.getAttribute("aria-pressed") !== "true"));
    update(false, true);
  });
  before.dataset.original = "";
  strip.append(before);
  const compare = () => before.getAttribute("aria-pressed") === "true";
  const styleOptions = [["default", "Neutral"], ["nearest", "Match color"], ["family", "Family average"]];
  const model = field("model", "Surface", { options: [["model", "Subtle"], ["relief", "Stronger relief"]], value: p.model },
    value => { p.model = value; run(); });
  const limit = field("size", "Longest edge", { options: [["256", "256 px"], ["512", "512 px"]], value: p.size },
    value => { p.size = Number(value); run(); });
  row(model.label, limit.label);
  const family = field("family", "Material", {
    options: [["", "Any material"], ...families.map(key => [key, key === "tiles" ? "Ceramic tiles" : key.charAt(0).toUpperCase() + key.slice(1)])],
    value: p.family
  }, value => {
    p.family = value;
    p.style = "default";
    choices();
    run();
  });
  const finish = field("style", "Finish", { options: styleOptions, value: p.style }, value => {
    p.style = value; run();
  });
  function choices() {
    const select = finish.control;
    select.length = styleOptions.length;
    for (const item of references) if (!p.family || item.family === p.family) {
      select.add(new Option(item.name.replaceAll("_", " "), item.name));
    }
    finish.set(p.style);
  }
  choices();
  row(family.label, finish.label);
  const reference = note("");
  const setup = roomControls({ p, library:rooms, t, field, row, note, changed() {
    p.view = "lit";
    update();
  } });
  const {direction, height} = setup;
  const slider = (key, name, min, max) =>
    field(key, name, { type: "range", value: p[key], min, max, unit:"%" }, value => {
      p[key] = value;
      update(true);
    });
  const depth = slider("depth", "Depth", 0, 300);
  const matte = slider("matte", "Roughness shift", -80, 80);
  row(depth.label, matte.label);
  const reset = button("Reset sliders", () => {
    const defaults = settings(null, references);
    setup.reset();
    for (const [name, input] of Object.entries({ depth, matte }))
      input.set(p[name] = defaults[name]);
    update(true);
  });
  const next = button("Try another finish", () => {
    const count = finish.control.options.length - 3;
    if (!count) return;
    const i = Math.max(-1, finish.control.selectedIndex - 3);
    finish.control.selectedIndex = 3 + (i + 1) % count;
    p.style = finish.control.value;
    run();
  });
  row(next, reset);
  const bundle = button("Save map set (.zip)", async () => {
    if (!maps) return;
    bundle.disabled = true;
    const snapshot = { maps, settings:{...p}, source, rooms };
    try {
      const { mapZip } = await import("./materials/bundle.mjs");
      const data = await mapZip(snapshot);
      signal.throwIfAborted();
      const url = URL.createObjectURL(data);
      try { await download(url, "nanoodle-surface.zip"); }
      finally { setTimeout(() => URL.revokeObjectURL(url), 4000); }
    } catch {
      if (!signal.aborted) hint.textContent = t("Couldn’t save this picture. Reopen the source and try again.");
    } finally { bundle.disabled = !raw; }
  });
  bundle.dataset.mapSet = "";
  const pair = button("Add both maps", () => {
    if (!maps) return;
    const tile = element("canvas"), ctx = fitCanvas(tile, maps.width, maps.height);
    addMaps(["normal", "roughness"].map(view => {
      ctx.putImageData(new ImageData(pixels(maps, view, p), maps.width, maps.height), 0, 0);
      return { label:t(labels[view]), url:tile.toDataURL("image/png"),
        recipe:{ v:1, mode:"light", settings:{ ...p, view } } };
    }));
  });
  row(bundle, pair);
  const detail = note("");
  function stop() {
    worker?.terminate();
    worker = null;
    busy = false;
    status.hidden = true;
    key = undefined;
    clearTimeout(timer);
    halt.textContent = t("Try again");
    halt.onclick = run;
    progress.hidden = true;
    status.hidden = false;
    show(t("Stopped"));
  }
  function paint() {
    if (!source || signal.aborted) return;
    const { width, height } = source;
    const ctx = fitCanvas(canvas, width, height);
    before.disabled = bundle.disabled = pair.disabled = !raw;
    const original = compare();
    if (!raw || original) ctx.putImageData(source, 0, 0);
    for (const [name, { b }] of dots) {
      b.disabled = !raw;
      b.setAttribute("aria-pressed", String(name === p.view && !original));
    }
    canvas.classList.toggle("is-drag", p.view === "lit" && !original);
    if (!raw) return;
    maps ??= adjusted(raw, p.depth, p.matte);
    // Small thumbnails share the same map bytes as the export.
    const sample = element("canvas");
    const sampleCtx = fitCanvas(sample, width, height);
    for (const [name, { thumb }] of dots) {
      const data = new ImageData(pixels(maps, name, p, rooms), width, height);
      if (name === p.view && !original) ctx.putImageData(data, 0, 0);
      sampleCtx.putImageData(data, 0, 0);
      const g = thumb.getContext("2d");
      g.clearRect(0, 0, thumb.width, thumb.height);
      g.drawImage(sample, 0, 0, thumb.width, thumb.height);
    }
    const label = t(labels[p.view]);
    if (original) show(t("Original") + " · " + size(width, height));
    else show(label + " · " + size(width, height), { canvas, label, file: files[p.view] });
    hint.textContent = t(original ? "Select a map to go back." : p.view === "lit"
      ? "Drag across the picture to move the light."
      : p.view === "normal" ? "OpenGL tangent normals · green points up."
      : "White is rough. Black is smooth.");
  }
  function update(remap = false, keepOriginal = false) {
    if (remap) maps = null;
    if (!keepOriginal) before.setAttribute("aria-pressed", "false");
    remember({ ...p });
    cancelAnimationFrame(lastFrame);
    lastFrame = requestAnimationFrame(paint);
  }
  function complete(result) {
    status.hidden = true;
    raw = result;
    const profile = references.find(item => item.name === raw.finish);
    reference.textContent = profile ? profile.name.replaceAll("_", " ") + " · " +
      t("Reference roughness") + " " + Math.round(profile.roughness * 100) + "%" : "";
    update(true);
  }
  function run() {
    clearTimeout(timer);
    const job = JSON.stringify([p.model, p.family, p.style, p.size]);
    if (key === job && raw) return;
    key = job;
    if (busy) { worker.terminate(); worker = null; busy = false; }
    raw = maps = null;
    before.setAttribute("aria-pressed", "false");
    const scale = Math.min(1, p.size / Math.max(picture.naturalWidth, picture.naturalHeight));
    const width = Math.max(1, Math.round(picture.naturalWidth * scale));
    const h = Math.max(1, Math.round(picture.naturalHeight * scale));
    const ctx = fitCanvas(canvas, width, h);
    ctx.clearRect(0, 0, width, h);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(picture, 0, 0, width, h);
    source = ctx.getImageData(0, 0, width, h);
    next.disabled = finish.control.options.length === 3;
    detail.textContent = t(p.model === "relief"
      ? "Experimental. Bolder detail can change the direction of a surface."
      : "Estimates from color. Best with an evenly lit, repeating texture.");
    hint.textContent = t("Preparing the light and both maps…");
    reference.textContent = "";
    for (const { thumb } of dots.values()) thumb.getContext("2d").clearRect(0, 0, 48, 48);
    paint();
    show(t("Making maps…") + " · " + size(width, h));
    if (cache.has(job)) return complete(cache.get(job));
    status.hidden = progress.hidden = false;
    progress.removeAttribute("value");
    halt.textContent = t("Stop");
    halt.onclick = stop;
    const failed = () => {
      stop();
      hint.textContent = "";
      show(t("Couldn’t load this tool. Check your connection and try again."), null, true);
    };
    timer = setTimeout(() => {
      try {
        const tile = inputFor(source.data, width, h);
        tile.family = p.family;
        tile.style = p.style;
        const current = worker ??= new Worker(new URL("./materials/worker.mjs", import.meta.url), { type: "module" });
        busy = true;
        current.onerror = () => { if (worker === current) failed(); };
        current.onmessage = ({ data }) => {
          if (worker !== current || signal.aborted) return;
          if (data.failed) return failed();
          if (data.progress != null) { progress.value = data.progress; return; }
          busy = false;
          const result = cropMaps(source, tile.width, data);
          result.weightsSHA256 = data.weightsSHA256;
          if (cache.size >= 3) cache.delete(cache.keys().next().value);
          cache.set(job, result);
          complete(result);
        };
        current.postMessage({ id: p.model, tile }, [tile.rgb.buffer]);
      } catch { failed(); }
    }, 80);
  }
  function point(e) {
    const spot = position(canvas, e);
    const x = spot.x - .5, y = .5 - spot.y;
    direction.set(p.azimuth = Math.round((Math.atan2(y, x) * 180 / Math.PI + 360) % 360));
    height.set(p.elevation = Math.round(clamp(90 - Math.hypot(x, y) * 154, 5, 90)));
    const box = canvas.getBoundingClientRect(), outer = stage.getBoundingClientRect();
    light.style.left = (box.left - outer.left + spot.x * box.width) + "px";
    light.style.top = (box.top - outer.top + spot.y * box.height) + "px";
    light.hidden = false;
    update();
  }
  drag(canvas, {
    start(e) { if (p.view !== "lit" || compare()) return false; point(e); },
    move: point,
    finish() { light.hidden = true; },
    cancel() { light.hidden = true; }
  });
  signal.addEventListener("abort", () => {
    clearTimeout(timer);
    cancelAnimationFrame(lastFrame);
    worker?.terminate();
  }, { once: true });
  run();
}
