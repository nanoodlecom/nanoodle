// Mark the selected still. Nothing here submits an edit or reads a provider key.
import { fitCanvas, position, drag, size } from "./ui.mjs";
import { limit, noteLength, target, identity, restore, ready, prompt } from "./markup/notes.mjs";
import { hypo, outside, resolveMark } from "./markup/placement.mjs";
import { detail, overlay, guide, review, loadInk, canvas as surface } from "./markup/render.mjs";
import { focused } from "./markup/focus.mjs";

function png(canvas) {
  const url = canvas.toDataURL("image/png");
  if (!url.startsWith("data:image/png;")) throw new Error("Empty picture");
  return url;
}

export async function mount({ picture, canvas, strip, panel, hint, t, signal, previous,
    field, row, note, button, remember, show }) {
  const W = picture.naturalWidth, H = picture.naturalHeight;
  if (W * H > 16_777_216 || Math.max(W,H) > 8192)
    return show(t("Choose a smaller picture for markup."), null, true);
  if (!globalThis.crypto?.subtle)
    return show(t("Use a secure connection or localhost to edit marks."), null, true);
  const source = surface(W, H);
  source.getContext("2d").drawImage(picture, 0, 0, W, H);
  const s = restore(previous, await identity(source));
  if (signal.aborted) return;
  if (!s) return show(t("Select the original picture to edit these marks."), null, true);

  let active = s.marks.length - 1, preview = false, hand, edges = [], inkReady = false;
  let cached, typing = false, loading = false;
  const undo = [], redo = [];
  const selected = () => s.marks[active];
  const model = () => s.mode === "model";
  const number = (key, i) => t(key).replace("{n}", i + 1);
  const press = (button, on) => button.setAttribute("aria-pressed", String(on));
  const point = e => {
    const {x,y} = position(canvas, e);
    return {x:x*W, y:y*H};
  };
  const snapshot = () => ({ marks:structuredClone(s.marks), active });
  function checkpoint(was = snapshot()) {
    if (undo.length === 30) undo.shift();
    undo.push(was);
    redo.length = 0;
  }
  function history(from, to) {
    if (hand || !from.length) return;
    to.push(snapshot());
    ({ marks:s.marks, active } = from.pop());
    typing = preview = false;
    paint();
  }
  function change(fn) {
    if (hand || !selected()) return;
    checkpoint();
    fn(selected());
    preview = false;
    paint();
  }
  function remove() {
    change(() => {
      s.marks.splice(active,1);
      active = Math.min(active,s.marks.length-1);
    });
  }
  function choose(i) {
    active = i;
    preview = false;
    paint();
  }
  function audience(mode) {
    s.mode = mode;
    preview = false;
    if (!model() && s.ink && !inkReady && !loading) enableInk();
    else paint();
  }

  // Controls keep their DOM identity between keystrokes. Only plain text and
  // local pixels are used for the label list, crops and prompt preview.
  const person = button("For a person", () => audience("person"));
  const machine = button("For a model", () => audience("model"));
  row(person, machine);
  const numbers = row();
  numbers.classList.add("is-mark-numbers");
  const labels = Array.from({length:limit}, (_, i) => {
    const b = button("", () => choose(i));
    b.textContent = String(i + 1);
    b.setAttribute("aria-label", number("Mark {n}", i));
    numbers.append(b);
    return b;
  });
  const center = button("Add at center", () => {
    if (hand || s.marks.length >= limit) return;
    checkpoint();
    s.marks.push(target(W/2,H/2));
    choose(s.marks.length - 1);
    canvas.focus({preventScroll:true});
  });
  center.title = t("Add at center");
  center.setAttribute("aria-label", center.title);
  numbers.append(center);
  const modify = button("Change", () => change(m => m.intent = "change"));
  const keep = button("Keep as is", () => change(m => m.intent = "keep"));
  const intents = row(modify, keep);
  const zoom = surface(280,164);
  zoom.className = "is-detail";
  const caption = field("mark-note", "", { value:"", rows:3, length:noteLength }, value => {
    if (!selected() || hand) return;
    if (!typing) checkpoint();
    typing = true;
    selected().note = value;
    paint();
  });
  caption.control.addEventListener("blur", () => { typing = false; });
  caption.control.placeholder = t("Add a short note");
  const description = row(zoom, caption.label);
  description.classList.add("is-caption");
  const auto = button("Reset label", () => change(m => { delete m.labelOffset; }));
  const erase = button("Remove", remove);
  const corrections = row(auto, erase);

  const crop = button("Focus on marks", () => {
    s.focus = !s.focus;
    preview = s.focus && !!selected();
    paint();
  });
  const sketch = button("Sketch ink", () => {
    s.ink = !s.ink;
    if (s.ink && !inkReady) enableInk();
    else paint();
  });
  const styles = row(crop, sketch);
  const explanation = note("Add a note to include a close-up. Check nearby details before sharing.");
  const copy = button("Copy image", copyImage);
  panel.append(copy);
  const reference = button("Include the numbered guide as image 2", () => {
    s.includeGuide = !s.includeGuide;
    preview = false;
    paint();
  });
  reference.className = "is-reference";
  reference.setAttribute("aria-label", reference.textContent);
  const refs = row(reference);
  const guideInfo = note("Image 1 stays clean. The guide shows locations only.");
  const instructions = field("instructions", "Edit instructions", { value:"", rows:6 }, () => {});
  instructions.control.readOnly = true;
  panel.append(instructions.label);
  const back = button("Undo", () => history(undo, redo));
  const forward = button("Redo", () => history(redo, undo));
  const view = button("Preview", () => { preview = !preview; paint(); });
  strip.append(back, forward, view);
  canvas.tabIndex = 0;

  function controls() {
    const m = selected(), ai = model();
    press(person, !ai); press(machine, ai);
    press(crop, s.focus); press(sketch, s.ink); press(reference, s.includeGuide);
    press(modify, m?.intent === "change"); press(keep, m?.intent === "keep");
    center.textContent = m ? "+" : center.title;
    labels.forEach((b,i) => {
      const item = s.marks[i];
      b.hidden = !item;
      b.title = item?.note || number("Mark {n}",i);
      b.dataset.intent = ai && item ? item.intent : "point";
      press(b, i === active);
    });
    description.hidden = corrections.hidden = !m;
    center.hidden = s.marks.length === limit;
    intents.hidden = !m || !ai;
    auto.disabled = !m?.labelOffset;
    if (m) {
      const label = ai ? t(m.intent === "keep" ? "What should stay?" : "Describe the change") : number("Note {n}",active);
      caption.label.querySelector(".is-label").textContent = label;
      if (caption.control.value !== m.note) caption.set(m.note);
      zoom.setAttribute("aria-label", number("Mark {n}", active));
      const ctx = zoom.getContext("2d");
      const spot = detail(ctx, source, m, 0, 0, zoom.width, zoom.height);
      // This sight is confined to the magnifier. Never cover the pixel in an export.
      if (!m.w) {
        ctx.beginPath();
        ctx.arc(spot.x,spot.y,13,0,Math.PI*2);
        ctx.lineWidth = 6; ctx.strokeStyle = "#151a2a"; ctx.stroke();
        ctx.lineWidth = 3; ctx.strokeStyle = "#fff"; ctx.stroke();
      }
    }
    styles.hidden = copy.hidden = explanation.hidden = ai;
    refs.hidden = guideInfo.hidden = !ai;
    instructions.label.hidden = !ai || !m;
    if (ai) instructions.set(m ? prompt(s) : "");
    sketch.disabled = loading;
    copy.disabled = !m || loading;
    crop.disabled = !m;
    view.disabled = !m;
    view.textContent = t(preview ? "Edit marks" : ai ? "Clean source" : "Preview");
    back.disabled = !undo.length;
    forward.disabled = !redo.length;
    canvas.classList.toggle("is-drag", !preview);
    hint.textContent = preview ? (ai ? t("Clean source") : t("Marked image")) :
      t(!m ? "Tap a detail or drag around an area." : "Drag a mark or its number. Arrow keys move the selected mark.");
  }

  function output() {
    if (!cached) {
      const frame = { ...s, source, emptyNote:t("See the marked spot.") };
      cached = s.focus ? focused(frame).sheet : review(frame);
    }
    return cached;
  }
  function draw() {
    if (preview) {
      const frame = model() ? source : output();
      const view = fitCanvas(canvas,frame.width,frame.height);
      view.clearRect(0,0,canvas.width,canvas.height);
      view.drawImage(frame,0,0);
      return {};
    }
    const ctx = fitCanvas(canvas,W,H);
    ctx.clearRect(0,0,W,H);
    ctx.drawImage(source,0,0);
    const layout = overlay(ctx,s.marks,W,H,s.mode,{source, ink:s.ink && inkReady, active});
    edges = layout.edges;
    return layout;
  }
  function paint(message = "") {
    if (signal.aborted) return;
    cached = null;
    const ai = model();
    if (!selected()) preview = false;
    const layout = draw();
    controls();
    remember(s);
    const disabled = !ready(s) || loading || !!hand;
    const result = ai ? {
      disabled, forModel:true, prompt:instructions.control.value,
      selectPrompt() { instructions.control.focus(); instructions.control.select(); },
      kit() {
        return { image:png(source), guide:s.includeGuide ? png(guide({ source, marks:s.marks })) : null,
          prompt:instructions.control.value, settings:s };
      }
    } : {
      disabled, label:t("Marked image"), file:"markup.png",
      get canvas() { return output(); }
    };
    if (!message) {
      if (loading) message = t("Loading…");
      else if (!s.marks.length) message = t("Add a mark to begin.");
      else if (ai && !s.marks.some(m => m.intent === "change")) message = t("Mark at least one change.");
      else if (ai && !ready(s)) message = t("Describe each change before adding a draft.");
      else if (layout.alerts?.length) message = t("These marks are close together. Check the preview.");
      else if (layout.fallback) message = t("Some marks use plain lines for clarity.");
      else message = size(canvas.width,canvas.height) + " · " + s.marks.length + " / " + limit;
    }
    show(message,result);
  }

  async function enableInk() {
    loading = true;
    paint();
    let warning;
    try {
      await loadInk();
      inkReady = true;
    } catch {
      s.ink = false;
      warning = t("Sketch ink is unavailable. Using plain lines.");
    }
    loading = false;
    paint(warning);
  }
  async function copyImage() {
    if (hand || !selected() || loading || model()) return;
    try {
      const frame = output();
      const blob = new Promise((resolve,reject) => frame.toBlob(b => b ? resolve(b) : reject(), "image/png"));
      await navigator.clipboard.write([new ClipboardItem({"image/png":blob})]);
      paint(t("Image copied."));
    } catch {
      paint(t("Use Save PNG if copying is unavailable."));
    }
  }

  // A short tap points. A drag on clear space frames a region. A drag on an
  // existing number moves the label only, leaving even a one-pixel target fixed.
  function move(e) {
    if (!hand) return;
    const p = point(e), { start, action, original, px } = hand;
    const dx = p.x-start.x, dy = p.y-start.y;
    const moved = Math.hypot(dx,dy) > 4*px;
    if (action === "new") {
      const box = moved && Math.min(Math.abs(dx),Math.abs(dy)) > 2*px;
      const m = box ? target(start.x,start.y,p.x,p.y) : target(start.x,start.y);
      s.marks[active] = resolveMark(m,W,H);
    } else if (moved || hand.moved) {
      hand.moved = true;
      if (action === "label") {
        const {tag} = hand;
        selected().labelOffset = { x:tag.x+dx-original.x, y:tag.y+dy-original.y };
      } else {
        s.marks[active] = resolveMark({ ...original, x:original.x+dx, y:original.y+dy },W,H);
      }
    }
    draw();
  }
  drag(canvas, {
    start(e) {
      if (preview) { preview = false; paint(); return false; }
      canvas.focus({preventScroll:true});
      const p = point(e), px = W / canvas.getBoundingClientRect().width;
      const tolerance = px * (e.pointerType === "touch" ? 12 : 6);
      const tag = edges.find(edge => hypo(p,edge.tag) <= Math.max(tolerance,edge.radius*1.1));
      const hit = tag || edges.find(edge => outside(edge.mark,p) <= tolerance);
      if (!hit && s.marks.length >= limit) {
        paint(t("Use up to six marks."));
        return false;
      }
      const before = snapshot();
      active = hit ? hit.index : s.marks.length;
      if (!hit) s.marks.push(target(p.x,p.y));
      hand = { start:p, px, original:before.marks[active], tag:tag?.tag,
        before, action:tag ? "label" : hit ? "move" : "new" };
      paint();
    },
    move,
    finish(e) {
      move(e);
      if (hand.action === "new" || hand.moved) checkpoint(hand.before);
      hand = null;
      paint();
    },
    cancel() {
      ({ marks:s.marks, active } = hand.before);
      hand = null;
      paint();
    }
  });
  canvas.onkeydown = e => {
    if (hand || e.altKey) return;
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (key === "z") (e.shiftKey ? forward : back).click();
      else if (key === "c" && !model()) copyImage();
      else return;
    } else if (key === "enter" || key === " ") {
      if (preview) view.click();
      else center.click();
    } else if (key === "delete" || key === "backspace") remove();
    else {
      const dx = Number(key === "arrowright") - Number(key === "arrowleft");
      const dy = Number(key === "arrowdown") - Number(key === "arrowup");
      if (!dx && !dy) return;
      const step = e.shiftKey ? 10 : 1;
      change(m => {
        s.marks[active] = resolveMark({ ...m, x:m.x+dx*step, y:m.y+dy*step },W,H);
      });
    }
    e.preventDefault();
  };
  if (s.ink && !model()) await enableInk();
  else paint();
}
