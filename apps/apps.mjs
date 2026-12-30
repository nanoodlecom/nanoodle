import {apps} from "./catalog.mjs";
import {translate, language as initial} from "./languages.mjs";

const $ = id => document.getElementById(id);
let language = initial;
const t = key => translate(key, language);
// Change the labels in place. Switching languages should never erase a
// design, clear a search or send the visitor back to the top of the page.
const labels = [];
function localize(el, key, property = "textContent") {
  labels.push(() => { el[property] = t(key); });
}
for (const el of document.querySelectorAll("[data-copy]")) localize(el, el.textContent);
for (const el of document.querySelectorAll("[aria-label]")) localize(el, el.getAttribute("aria-label"), "ariaLabel");
localize($("query"), "Search apps", "placeholder");

// The stitcher edits one ordinary Lettering card. The JPG, the editor and
// the agent all get the same fields, including the last change to the palette.
const palettes = [
  ["Apricot on denim", "#ffb36c", "#193855"],
  ["Cream on red", "#fff7c3", "#b93148"],
  ["Lime on plum", "#def4b7", "#4b2966"],
  ["Pink on teal", "#f6ddcc", "#117264"]
];
const fonts = [["Script","script"], ["Slab","slab"], ["Righteous","retro"]];
function choices(group, rows, paint) {
  rows.forEach((row, i) => {
    const label = document.createElement("label"), option = document.createElement("input"), sample = document.createElement("span");
    option.type = "radio";
    option.name = group;
    option.value = i;
    option.checked = i === 0;
    localize(option, row[0], "ariaLabel");
    localize(label, row[0], "title");
    sample.ariaHidden = "true";
    paint(sample, row);
    label.append(option, sample);
    $(group).append(label);
  });
  return () => rows[$(group).querySelector(":checked").value];
}
const palette = choices("colors", palettes, (swatch, [,fg,bg]) => {
  swatch.style.background = "linear-gradient(45deg," + bg + " 50%," + fg + " 50%)";
});
const font = choices("fonts", fonts, (swatch, [family]) => {
  swatch.style.fontFamily = family + ", sans-serif";
  swatch.textContent = "Aa";
});

// Use the same graph fragment for Remix and the CLI. No typed text is
// sent to the server or written to the browser's app library by this page.
function encode(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replace(/=+$/, "");
}
function links(fields) {
  const graph = {v:1, nodes:[{id:"patch", type:"lettering", x:50, y:80, w:340, fields}], links:[]};
  const path = "/editor#j=" + encode(graph);
  $("remix").href = path;
  $("command").value = 'npx nanoodle@0.33.0 run "https://nanoodle.com' + path + '"';
  $("graph").href = "data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(graph, null, 2));
}
localize($("remix"), "Open this design in the workflow editor", "title");
localize($("agent"), "Get a command for your agent", "title");

function design() {
  const [, color, backgroundColor] = palette();
  return {text:$("words").value.trim(), font:font()[1], finish:"patch", color, backgroundColor};
}
let render, timer;
function change(delay = 0) {
  clearTimeout(timer);
  render?.abort();
  render = new AbortController();
  const {signal} = render;
  const fields = design();
  $("save").removeAttribute("href");
  $("save").setAttribute("aria-disabled","true");
  $("zoom").disabled = $("agent").disabled = true;
  $("message").textContent = "";
  if (!fields.text) {
    $("picture").hidden = true;
    $("message").textContent = t("Type a name to start.");
    $("remix").removeAttribute("href");
    $("remix").setAttribute("aria-disabled","true");
    $("graph").removeAttribute("href");
    $("command").value = "";
    return;
  }
  $("remix").removeAttribute("aria-disabled");
  links(fields);
  timer = setTimeout(async () => {
    const busy = setTimeout(() => { if (!signal.aborted) $("message").textContent = t("Stitching…"); }, 300);
    try {
      const image = new Image();
      // The checked-in JPG is an actual first run. A visitor can save it as
      // soon as the page opens without starting a worker on their phone.
      if (fields.text === "Noodle" && fields.font === "script" && palette() === palettes[0]) {
        image.src = "/apps/patch.jpg";
        await image.decode().catch(() => image.removeAttribute("src"));
      }
      if (!image.src) {
        const {letter} = await import("/vendor/lettering/lettering.mjs");
        image.src = await letter({...fields, signal});
        await image.decode();
      }
      if (signal.aborted) return;
      // Extend a narrow strip of the plain felt across the sides of the
      // stage. The design itself always fits, even for two lines of text.
      const cloth = document.createElement("canvas");
      cloth.width = 32; cloth.height = image.height;
      cloth.getContext("2d").drawImage(image, 0, 0);
      $("zoom").parentElement.style.setProperty("--cloth", "url(" + cloth.toDataURL("image/jpeg") + ")");
      // Fit the stitched area, leaving the original square in the zoom
      // view and download. Multi-line labels can use the full height.
      cloth.width = cloth.height = 96;
      const ctx = cloth.getContext("2d");
      ctx.drawImage(image, 0, 0, 96, 96);
      const pixels = ctx.getImageData(0, 0, 96, 96).data;
      let radius = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (Math.abs(pixels[i]-pixels[0]) + Math.abs(pixels[i+1]-pixels[1]) + Math.abs(pixels[i+2]-pixels[2]) > 80)
          radius = Math.max(radius, Math.abs(Math.floor(i / 384) - 47.5));
      }
      const scale = Math.min(1.65, 48 / (radius + 11));
      $("picture").style.height = scale * 100 + "%";
      // On the shortest stage, a 22% margin leaves 46px for the size
      // label. With taller lettering keep just the expand icon in the corner.
      $("zoom").classList.toggle("compact", radius * scale / 48 > 0.56);
      $("picture").src = $("save").href = image.src;
      $("picture").hidden = false;
      $("picture").alt = fields.text;
      $("save").removeAttribute("aria-disabled");
      $("zoom").disabled = $("agent").disabled = false;
      $("message").textContent = "";
    } catch {
      if (signal.aborted) return;
      $("picture").hidden = true;
      $("message").textContent = t("Couldn’t draw the patch. Try another word or reload.");
    } finally { clearTimeout(busy); }
  }, delay);
}
$("words").addEventListener("input", () => change(160));
for (const id of ["colors","fonts"]) $(id).addEventListener("change", () => change());

$("zoom").onclick = () => {
  $("large").src = $("picture").src;
  $("large").alt = $("picture").alt;
  $("lightbox").showModal();
};
$("close").onclick = () => $("lightbox").close();
$("agent").onclick = () => {
  $("agent-image").src = $("picture").src;
  $("agent-image").alt = $("picture").alt;
  $("review").open = false;
  $("copied").textContent = "";
  $("agent-panel").showModal();
};
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("command").value);
    $("copied").textContent = t("Command copied");
  } catch {
    $("review").open = true;
    $("command").focus();
    $("command").select();
    $("copied").textContent = t("Select and copy the command above.");
  }
};
$("lightbox").onclick = e => { if (e.target === $("lightbox")) $("lightbox").close(); };

// A real link for every app means open-in-new-tab, bookmarking and Back
// work without an account. Never load a graph or a sample just to filter.
function card(app) {
  const link = document.createElement("a");
  link.href = "/play#app=" + app.slug;
  link.className = "card";
  link.dataset.slug = app.slug;
  link.innerHTML = '<span class="art"><img alt="" loading="lazy"></span><b><svg aria-hidden="true"><use href="#arrow"/></svg></b><small><span></span></small>';
  const image = link.querySelector("img");
  // Thumbnails are fetched on demand. A cached directory remains usable
  // when the connection is gone before a card has scrolled into view.
  image.onerror = () => {
    image.parentElement.innerHTML = '<svg aria-hidden="true"><use href="#workflow"/></svg>';
  };
  image.src = app.thumb;
  for (const [selector, key] of [["b", app.title], ["small", app.kind]]) {
    const text = document.createTextNode("");
    link.querySelector(selector).prepend(text);
    localize(text, key);
  }
  const cost = link.querySelector("small span");
  localize(cost, app.local ? "Free" : "Uses credits");
  if (app.local) cost.className = "free";
  $("cards").append(link);
  return link;
}
const fold = str => str.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").replaceAll("-"," ");
const cards = apps.map(app => ({app, el:card(app)}));
const filters = ["All apps", "My apps", "Free on device", "Image", "Video", "Audio", "3D"];
let active = filters[0];
let savedCards = [];
// Only keep display metadata in the directory. The player owns the graph,
// custom HTML, versions and results. Even a saved gallery app opens by ID.
function refreshLibrary() {
  let entries;
  try { entries = JSON.parse(localStorage.getItem("noodle_apps")); } catch {}
  $("mine").replaceChildren();
  savedCards = [];
  if (Array.isArray(entries)) {
    const date = new Intl.DateTimeFormat(language, {dateStyle:"medium"});
    const updated = a => Number.isFinite(a.updated) ? a.updated : 0;
    const valid = entries.filter(a => typeof a?.id === "string" && /^[\w-]+$/.test(a.id) && Array.isArray(a.graph?.nodes));
    for (const app of valid.sort((a,b) => updated(b) - updated(a))) {
      const el = document.createElement("a");
      el.href = "/play#mine=" + app.id;
      el.innerHTML = '<svg aria-hidden="true"><use href="#workflow"/></svg><span><bdi></bdi><small></small></span><svg aria-hidden="true"><use href="#arrow"/></svg>';
      const name = typeof app.title === "string" && app.title.trim() || t("Untitled app");
      const source = t(app.imported ? "Imported" : "Made by you");
      el.querySelector("bdi").textContent = el.title = name;
      const when = new Date(updated(app));
      el.querySelector("small").textContent = source + (when > 0 ? " · " + date.format(when) : "");
      $("mine").append(el);
      savedCards.push({el, keywords:fold(name + " " + source)});
    }
  }
  $("saved").hidden = $("mine-filter").hidden = !savedCards.length;
  if (!savedCards.length && active === "My apps") active = filters[0];
  filter();
}
addEventListener("pageshow", e => { if (e.persisted) refreshLibrary(); });
addEventListener("storage", e => { if (!e.key || e.key === "noodle_apps") refreshLibrary(); });

function filter() {
  const terms = fold($("query").value.trim()).split(/\s+/);
  let count = 0;
  for (const {el, keywords} of savedCards) {
    el.hidden = (active !== "All apps" && active !== "My apps") || !terms.every(term => keywords.includes(term));
    if (!el.hidden) count++;
  }
  $("library").hidden = !count;
  for (const {el, app, keywords} of cards) {
    const match = active === "All apps" || (active === "Free on device" ? app.local : app.kind === active);
    el.hidden = !match || !terms.every(term => keywords.includes(term));
    if (!el.hidden) count++;
  }
  for (const btn of $("filters").children) btn.setAttribute("aria-pressed", String(active === btn.value));
  $("empty").hidden = count > 0;
  $("results").textContent = t("Results") + " " + count;
}
for (const label of filters) {
  const btn = document.createElement("button");
  btn.type = "button";
  if (label === "My apps") btn.id = "mine-filter";
  localize(btn, label);
  btn.value = label;
  btn.onclick = () => { active = label; filter(); };
  $("filters").append(btn);
}
$("query").oninput = filter;
$("clear").onclick = () => {
  active = filters[0];
  $("query").value = "";
  filter();
  $("query").focus();
};
function setLanguage(code) {
  language = code;
  document.documentElement.lang = code;
  $("language").value = code;
  document.title = t("Creative apps") + " · nanoodle";
  for (const update of labels) update();
  for (const item of cards) {
    const {title, kind, slug, local} = item.app;
    item.keywords = fold([title, t(title), kind, t(kind), slug, t(local ? "Free" : "Uses credits")].join(" "));
  }
  refreshLibrary();
  if (!$("save").hasAttribute("href")) change();
}
$("language").onchange = event => {
  const code = event.target.value;
  try { localStorage.setItem("noodle_lang", code); } catch {}
  const url = new URL(location.href);
  url.searchParams.set("lang", code);
  history.replaceState(history.state, "", url);
  setLanguage(code);
};
// Some browsers discard the whole page while running a media app. When
// the visitor presses Back, their place in the gallery and their patch
// belong to this history entry only. Don't put either into a URL or My apps.
$("browse").addEventListener("click", e => {
  if (!e.target.closest("a") || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  const gallery = {
    active, query:$("query").value, words:$("words").value,
    font:fonts.indexOf(font()), palette:palettes.indexOf(palette())
  };
  try { history.replaceState({...history.state, gallery}, ""); } catch {}
});
const previous = history.state?.gallery;
if (previous && performance.getEntriesByType("navigation")[0]?.type === "back_forward") {
  if (filters.includes(previous.active)) active = previous.active;
  $("query").value = previous.query;
  $("words").value = previous.words;
  if (fonts[previous.font]) $("fonts").querySelectorAll("input")[previous.font].checked = true;
  if (palettes[previous.palette]) $("colors").querySelectorAll("input")[previous.palette].checked = true;
}
setLanguage(initial);
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then(registration => registration.active?.postMessage("cache-apps"))
    .catch(() => {});
}
