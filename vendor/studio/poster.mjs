import { color, drag, element, fitCanvas, position, resource, size } from "./ui.mjs";
import { Dense } from "./core/reader.mjs";
import { createLayouts } from "./layout/index.mjs";
import { createPosterInks, ratio } from "./layout/inks/index.mjs";
import {
  drawStroke, formatSize, inkFor, limits, paintPage, penShape, planFor, settings, textMeasure
} from "./poster-engine.mjs";

let printed, graphite, pressureModel;
async function printTools() {
  if (!printed) {
    const [layout, reformat, ink] = await Promise.all([
      resource("./layout/layout.json"), resource("./layout/reformat.json"), resource("./layout/ink.json"),
      document.fonts.load("400 100px Righteous"), document.fonts.load("700 100px Manrope")
    ]);
    printed = { layouts: createLayouts({ layout, reformat }), inks: createPosterInks(ink) };
  }
  return printed;
}

// Rebuild the clean backing independently of the ink. The studio can then
// reveal each mark once, using exactly the same glyph layout and pressure.
export async function posterLayers(picture, previous, t) {
  const p = settings(previous, t);
  const print = p.format !== "picture";
  if (print && !p.title.trim()) throw new Error("Empty poster headline");
  if (print) await printTools();
  if (!graphite) graphite = new Dense(await resource("./gestures/marks/marks.json"));
  const [w,h] = formatSize(p,picture);
  const base = element("canvas");
  const ctx = fitCanvas(base,w,h);
  const plan = print ? planFor(printed.layouts, p, textMeasure(ctx)) : null;
  const inks = print ? printed.inks.suggest({background:p.paper,seed:p.inkSeed}) : null;
  const shapes = [];
  paintPage(ctx, picture, plan, inks, p, graphite, underline => shapes.push(underline));
  const strokes = shapes.concat(p.strokes).map(shape => inkFor(graphite, shape, w, h)).filter(Boolean);
  return {
    base, strokes,
    poster:print ? {...p, underline:"off",strokes:[]} : null
  };
}

export async function mount({ t, picture, previous, canvas, strip, hint, panel, field, row,
  note, button, signal, show, remember, animateMarks }) {
  const p = settings(previous, t);
  let mode = p.format === "picture" ? "line" : "move";
  let dragState, boxes, plan, planKey, generation = 0, frame, loaded = false;
  const base = element("canvas");
  const ctx = canvas.getContext("2d");
  const tools = [
    ["move", "Move"], ["pen", "Pen"], ["line", "Pencil line"]
  ].map(([kind, name]) => {
    const b = button(name, () => { mode = kind; render(); });
    b.dataset.draw = kind;
    strip.append(b);
    return b;
  });
  const undo = button("Undo stroke", () => { p.strokes.pop(); render(); });
  strip.append(undo);
  const redraw = (k, changed) => value => {
    p[k] = value;
    if (changed) changed();
    render();
  };
  const reset = () => { p.offsets = {}; };
  const format = field("format", "Format", {
    options: [["square", "Square"], ["portrait", "Portrait · 4:5"], ["story", "Story · 9:16"],
      ["wide", "Wide · 16:9"], ["picture", "Picture only"]], value:p.format
  }, redraw("format", () => { reset(); mode = p.format === "picture" ? "line" : "move"; }));
  const next = button("Next layout", () => { p.seed = (p.seed + 1) % 65536; reset(); render(); });
  row(format.label, next);
  const title = field("title", "Headline", { value:p.title, length:80 }, redraw("title"));
  const support = field("support", "Caption", { value:p.support, length:80 }, redraw("support"));
  const fit = field("fit", "Picture", { options:[["crop","Fill frame"],["fit","Fit inside"]], value:p.fit }, redraw("fit"));
  const tones = [["light","Light"],["medium","Medium"],["heavy","Heavy"]];
  const underline = field("underline", "Underline", { options:[["off","None"], ...tones], value:p.underline }, redraw("underline"));
  const paper = field("paper", "Paper", { type:"color", value:p.paper }, redraw("paper"));
  const ink = key => field(key + "Ink", key === "title" ? "Title ink" : "Caption ink",
    { type:"color", value:p[key + "Ink"] || "#000000" }, redraw(key + "Ink"));
  const titleInk = ink("title"), supportInk = ink("support");
  const change = button("Try new inks", () => {
    p.inkSeed = (p.inkSeed + 1) % 65536;
    p.titleInk = p.supportInk = "";
    render();
  });
  const center = button("Reset positions", () => { reset(); render(); });
  const printRows = [row(title.label), row(support.label), row(fit.label, underline.label),
    row(paper.label, titleInk.label, supportInk.label), row(change, center)];
  const pigment = field("mark", "Drawing ink", { type:"color", value:p.mark }, redraw("mark"));
  const tone = field("tone", "Pencil tone", { options: tones, value:p.tone }, redraw("tone"));
  row(pigment.label, tone.label);
  const width = field("width", "Stroke width", { type:"range", min:1, max:30, unit:" px", value:p.width }, redraw("width"));
  row(width.label);
  const info = note("");
  const clear = button("Clear strokes", () => { p.strokes = []; render(); });
  const animate = button("Animate marks", animateMarks);
  animate.disabled = true;
  row(clear,animate);
  const layer = p => p.format !== "picture";
  const measure = textMeasure(ctx);
  function paint() {
    const [w, h] = formatSize(p, picture);
    const g = fitCanvas(base, w, h);
    fitCanvas(canvas, w, h);
    const print = layer(p);
    let proposal;
    if (print) {
      const key = JSON.stringify([p.title.trim(), p.support.trim(), p.seed, p.format]);
      if (planKey !== key) {
        plan = planFor(printed.layouts, p, measure);
        planKey = key;
      }
      proposal = printed.inks.suggest({ background:p.paper, seed:p.inkSeed });
      titleInk.set(p.titleInk || proposal.title);
      supportInk.set(p.supportInk || proposal.support);
    }
    boxes = paintPage(g, picture, print ? plan : null, proposal, p, graphite);
    for (const stroke of p.strokes) drawStroke(g, graphite, stroke);
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(base, 0, 0);
    return proposal;
  }
  function finish() {
    let proposal;
    try { proposal = paint(); }
    catch (e) {
      console.warn("Studio poster", e);
      loaded = false;
      show(t("Try a shorter headline or another layout."), null, true);
      return;
    }
    const print = layer(p);
    loaded = true;
    undo.disabled = clear.disabled = !p.strokes.length;
    animate.disabled = !p.strokes.length && (!print || p.underline === "off");
    center.disabled = !Object.keys(p.offsets).length;
    info.textContent = t(mode === "pen" ? "Stroke width follows your hand’s speed and path."
      : "Pencil lines vary in color and shape.");
    if (print && !plan.readable) info.textContent = t("Check the fit. Try another layout for more space.");
    if (print && proposal.source === "contrast rule")
      info.textContent = t("Using high-contrast ink for this paper.");
    if (print && (ratio(p.paper, titleInk.control.value) < 4.5 || (p.support.trim() && ratio(p.paper, supportInk.control.value) < 4.5)))
      info.textContent = t("Low contrast. Try new inks or a different paper.");
    hint.textContent = t(mode === "move" ? "Drag the picture or words to move them." :
      mode === "line" ? "Drag between the ends of a pencil line." : "Draw on the picture. Lift to finish a stroke.");
    if (mode !== "move" && p.strokes.length >= limits.strokes) hint.textContent = t("The page is full. Undo a stroke to add another.");
    remember({ ...p, offsets:{...p.offsets}, strokes:[...p.strokes] });
    const label = t(print ? "Poster" : "Marked picture");
    show(label + " · " + size(canvas.width, canvas.height), { canvas, label, file: print ? "poster.png" : "marked.png" });
  }

  async function render() {
    const id = ++generation, print = layer(p);
    const pending = (print && !printed) || !graphite || (mode === "pen" && !pressureModel);
    loaded = false;
    animate.disabled = true;
    for (const item of printRows) item.hidden = !print;
    next.hidden = !print;
    supportInk.control.disabled = !p.support.trim();
    for (const item of tools) {
      item.hidden = !print && item.dataset.draw === "move";
      item.setAttribute("aria-pressed", String(item.dataset.draw === mode));
    }
    canvas.className = mode === "move" ? "is-move" : "is-drag";
    if (print && !p.title.trim()) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      show(t("Type a headline to draw the poster."), null, true);
      return;
    }
    if (pending) show(t("Loading…"));
    try {
      await Promise.all([
        print && !printed && printTools(),
        !graphite && resource("./gestures/marks/marks.json").then(data => { graphite ??= new Dense(data); }),
        mode === "pen" && !pressureModel && resource("./gestures/pressure.json").then(data => { pressureModel ??= new Dense(data); })
      ]);
    } catch (e) {
      if (id === generation && !signal.aborted) show(t("Couldn’t load this tool. Check your connection and try again."), null, true);
      return;
    }
    if (signal.aborted || id !== generation) return;
    finish();
  }

  function append(e) {
    const point = position(canvas, e);
    const trace = dragState.trace, last = trace.at(-1);
    const timeMs = Math.max(last.timeMs + .1, e.timeStamp - dragState.time);
    if (Math.hypot(point.x - last.x, point.y - last.y) < .0002) return;
    if (mode === "line" && trace.length === 2) trace.pop();
    if (trace.length >= limits.points) {
      const shorter = trace.filter((_, i) => i % 2 === 0);
      trace.splice(0, trace.length, ...shorter);
    }
    trace.push({ ...point, timeMs });
  }
  function recorded(done) {
    const trace = dragState.trace;
    if (trace.length < 2) return null;
    const seed = (p.seed + p.strokes.length * 919) % 65536;
    const points = mode === "pen" && done
      ? penShape(pressureModel, trace, seed, canvas.width, canvas.height)
      : trace.map(q => [q.x, q.y, .45, 0]);
    return { kind: mode, color:color(p.mark,"#cd412d"), width:p.width, tone:p.tone, seed, points };
  }
  function preview() {
    if (!dragState) return;
    if (mode === "move") return paint();
    const shape = recorded(false);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(base, 0, 0);
    if (shape) drawStroke(ctx, graphite, shape);
  }
  function move(e) {
    if (!dragState) return;
    if (mode === "move") {
      const { key, spot, from } = dragState;
      const { x, y } = position(canvas, e);
      p.offsets[key] = [from[0] + x - spot.x, from[1] + y - spot.y];
    } else append(e);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(preview);
  }
  function release(cancel) {
    if (!dragState) return;
    cancelAnimationFrame(frame);
    if (mode === "move") {
      if (cancel) p.offsets[dragState.key] = dragState.from;
    } else if (!cancel) {
      const stroke = recorded(true);
      if (stroke) p.strokes.push(stroke);
    }
    dragState = null;
    finish();
  }
  drag(canvas, {
    start(e) {
      if (!loaded || (mode !== "move" && p.strokes.length >= limits.strokes)) return false;
      const spot = position(canvas, e);
      if (mode === "move") {
        const x = spot.x * canvas.width, y = spot.y * canvas.height;
        const key = ["support","title","photo"].find(k => {
          const box = boxes[k];
          return box && box.x <= x && x <= box.x + box.width && box.y <= y && y <= box.y + box.height;
        });
        if (!key) return false;
        dragState = { key, spot, from: p.offsets[key] || [0,0] };
      } else dragState = { trace:[{ ...spot, timeMs:0 }], time:e.timeStamp };
      show(t(mode === "move" ? "Move" : "Drawing…"));
    },
    move, finish(e) { move(e); release(false); }, cancel() { release(true); }
  });
  signal.addEventListener("abort", () => cancelAnimationFrame(frame), { once:true });
  await render();
}
