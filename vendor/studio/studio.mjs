// Editor-only. Results use ordinary Image input / Video input cards, so reopening
// an existing workflow, running it or using a shared app loads none of the models.
import { element, panelTools, image, getStyle } from "./ui.mjs";

const tools = {
  light:  ["Lighting",  () => import("./light.mjs")],
  poster: ["Poster", () => import("./poster.mjs")],
  markup: ["Mark up", () => import("./markup.mjs")],
  drawon: ["Draw-on", () => import("./draw-on.mjs")],
  camera: ["Camera", () => import("./camera.mjs")],
};

export async function openStudio({ t, source, texture, start, editing, fillCard, allowMarkup, close, apply, applyEdit, download, media, signal }) {
  const el = element;
  const [picture] = await Promise.all([source ? image(source, signal) : null, getStyle()]);
  signal.throwIfAborted();
  const dialog = el("dialog", "image-studio");
  dialog.id = "image-studio";
  dialog.setAttribute("aria-labelledby", "studio-title");
  dialog.setAttribute("data-no-i18n", "");
  dialog.addEventListener("keydown", e => e.stopPropagation());
  dialog.addEventListener("cancel", e => { e.preventDefault(); close(); });
  dialog.addEventListener("close", close);
  const header = el("header");
  const title = el("h2", "", t(picture ? "Image studio" : "Draw-on"));
  title.id = "studio-title";
  const tabs = el("div", "is-tabs");
  tabs.hidden = !picture;
  const x = el("button", "is-close", "×");
  x.setAttribute("aria-label", t("Close"));
  x.onclick = close;
  header.append(title, tabs, x);
  const main = el("div", "is-main");
  const left = el("div", "is-left");
  const stage = el("div", "is-stage");
  const strip = el("div", "is-strip");
  const hint = el("p", "is-hint");
  left.append(stage, strip, hint);
  const panel = el("div", "is-panel");
  main.append(left, panel);
  const footer = el("footer");
  const info = el("div", "is-info");
  const status = el("div", "is-status");
  status.setAttribute("role", "status");
  const actions = el("div", "is-actions");
  const save = el("button"), add = el("button"), update = el("button", "primary", t(fillCard ? "Use video" : "Update card"));
  add.hidden = !!fillCard;
  const credits = el("a", "", t("Credits"));
  credits.href = new URL("./credits.txt", import.meta.url).href;
  credits.target = "_blank";
  credits.rel = "noopener";
  const footnote = el("div", "is-note", t("On this device") + " · ");
  footnote.append(credits);
  info.append(status, footnote);
  actions.append(save, add, update);
  footer.append(info, actions);
  dialog.append(header, main, footer);

  let mode, task, result, busy = false;
  const videoMode = () => mode === "camera" || mode === "drawon";
  const drafts = new Map();
  if (start && Object.hasOwn(tools, start.mode)) drafts.set(start.mode, start.settings);
  function buttons() {
    const video = videoMode(), draft = result?.forModel;
    footnote.firstChild.textContent = t(draft
      ? "Shared links include the instructions. Running the edit may cost money." : "On this device") + " · ";
    footnote.classList.toggle("is-edit-notice", !!draft);
    save.textContent = t(draft ? "Copy prompt" : video ? "Save MP4" : "Save PNG");
    add.textContent = t(draft ? "Add edit draft" : video ? "Add video card" : "Add image card");
    update.hidden = !editing || editing !== (video ? "video" : "image") || !!draft ||
      (start?.mode === "markup") !== (mode === "markup");
    add.classList.toggle("primary", update.hidden);
    add.disabled = save.disabled = update.disabled = busy || !result || !!result.disabled;
    for (const b of tabs.children) {
      b.setAttribute("aria-pressed", String(b.dataset.mode === mode));
      b.disabled = busy;
    }
    panel.inert = left.inert = busy;
    dialog.setAttribute("aria-busy", String(busy));
  }
  function message(value, bad = false) {
    status.textContent = value;
    status.classList.toggle("is-error", bad);
  }
  function applyCards(items, replace) {
    // The source or the destination can change during rendering. Keep the
    // draft available for download and retry when the editor refuses a write.
    const problem = apply(items, replace);
    if (problem) message(problem, true);
    else close();
  }
  async function activate(key) {
    if (mode === key || busy) return;
    task?.abort();
    task = new AbortController();
    const current = task.signal;
    mode = key;
    result = null;
    buttons();
    stage.replaceChildren();
    strip.replaceChildren();
    panel.replaceChildren();
    panel.scrollTop = 0;
    hint.textContent = "";
    const canvas = el("canvas");
    canvas.setAttribute("aria-label", t(tools[mode][0]));
    stage.append(canvas);
    message(t("Loading…"));
    const fail = () => {
      if (current.aborted) return;
      result = null;
      buttons();
      const retry = el("button", "", t("Try again"));
      retry.onclick = () => { mode = ""; activate(key); };
      panel.replaceChildren(retry);
      message(t("Couldn’t load this tool. Check your connection and try again."), true);
    };
    try {
      const module = await tools[key][1]();
      if (current.aborted) return;
      const page = drafts.get("poster");
      if (key === "drawon" && !drafts.has(key) && page &&
          (page.strokes?.length || (page.format !== "picture" && page.underline !== "off" && page.title?.trim())))
        drafts.set(key, {marks:page});
      await module.mount({
        picture, texture, canvas, stage, strip, hint, panel, media, download,
        t, signal: current, previous: drafts.get(key), ...panelTools(panel, t),
        addMaps(items) {
          if (!current.aborted && !busy) applyCards(items, false);
        },
        animateMarks() {
          if (current.aborted || busy) return;
          drafts.set("drawon", {marks:drafts.get("poster")});
          activate("drawon");
        },
        remember(value) { drafts.set(key, value); },
        show(value, ready = null, bad = false) {
          if (current.aborted) return;
          message(value, bad);
          result = ready;
          buttons();
        }
      });
    } catch (error) {
      if (current.aborted) return;
      console.warn("Image studio", mode, error);
      fail();
    }
  }
  for (const [key, [label]] of Object.entries(tools)) {
    if ((!picture && key !== "drawon") || (key === "markup" && !allowMarkup)) continue;
    const b = el("button", "", t(label));
    b.dataset.mode = key;
    b.onclick = () => activate(key);
    tabs.append(b);
  }
  async function commit(action) {
    if (!result || result.disabled || busy) return;
    const selected = result, previous = status.textContent;
    busy = true;
    buttons();
    const controller = task.signal;
    try {
      if (selected.forModel) {
        if (action === "save") {
          try {
            await navigator.clipboard.writeText(selected.prompt);
            message(t("Prompt copied."));
          } catch {
            message(t("Select and copy the instructions below."), true);
            selected.selectPrompt();
          }
        } else {
          const problem = applyEdit(selected.kit());
          if (problem) message(problem, true);
          else close();
        }
        return;
      }
      const url = videoMode()
        ? await selected.movie(p => {
          if (!controller.aborted) message(t("Making video…") + " " + Math.round(p * 100) + "%");
        })
        : selected.canvas.toDataURL("image/png");
      controller.throwIfAborted();
      if (!url || url === "data:,") throw new Error("Empty export");
      if (action === "save") {
        await download(url, "nanoodle-" + selected.file);
        message(previous);
      } else {
        applyCards([{ url, label: selected.label,
          recipe: { v: 1, mode, settings: drafts.get(mode) } }], action === "replace");
      }
    } catch (e) {
      if (controller.aborted) return;
      console.warn("Image studio export", e);
      message(t(videoMode()
        ? "Couldn’t save the video. Try a browser with H.264 support."
        : "Couldn’t save this picture. Reopen the source and try again."), true);
    } finally {
      busy = false;
      if (!controller.aborted) buttons();
    }
  }
  save.onclick = () => commit("save");
  add.onclick = () => commit("add");
  update.onclick = () => commit("replace");
  signal.addEventListener("abort", () => {
    task?.abort();
    dialog.close();
    dialog.remove();
  }, { once: true });
  document.body.append(dialog);
  const first = start && Object.hasOwn(tools, start.mode) ? start.mode : "light";
  activate(first);
  dialog.showModal();
  (picture ? tabs.querySelector('[aria-pressed="true"]') : x).focus({preventScroll:true});
}
