// The editor loads this on demand. Exported apps carry it along with the drawing tools.
// FontFaceSet.check() also succeeds for a device fallback. Use the shipped character maps
// (fc-query --format='%{charset}' FILE), intersected with each file's RANGES in lettering.mjs.
const common = /[\x20-\x7e¡-£¥-¬®-»½¿-ÿıŒœˆ˚˜–—‘-‚“-„•…‹›€−]/u;
const extra = {
  rounded: /[\u00a0¤¼¾ŁłŠšŸŽžƒˇ˝\u0304\u0308†⁄₪™]/u,
  varsity: /[¼¾⁄™]/u,
  slab: /[\u00a0¤\u00ad¼¾Ā-İĲ-őŔ-žƏƒƠơƯưǄ-ǌǦǧǪǫǺ-țȪ-ȭȰ-ȳȷəʻʼʾʿˇ-ˌ˝\u0304\u0308ḈḉḌ-ḏḔ-ḗḜḝḠḡḤḥḪḫḮḯḶḷḺḻṂ-ṉṌ-ṓṚṛṞ-ṩṬ-ṯṸ-ṻẀ-ẅẎẏẒẓẗẞỲ-ỹ\u2009\u200b†′″⁄₡₣₤₦₧₩₫₭₱₲₵₹₺₼₽ℓ™∕]/u,
  serif: /[\u00a0¤\u00ad¼¾Ā-İĲ-őŔ-ſƒǺ-ǿȘ-țȷʼˇˉ˝Ẁ-ẅỲỳ†⁄™∕]/u,
  script: /[\u00a0¤\u00ad¼¾Ā-İĴ-őŔ-žƏƒƠơƯưǄ-ǌǦǧǪǫǺ-țȪ-ȭȰ-ȳȷəʼˇˉ˝\u0304\u0308Ẁ-ẅẞỲ-ỹ†⁄₡₣₤₦₧₩₫₭₮₱₲₴₵₸-₺₼₽™∕]/u,
  western: /[\u00a0¤\u00ad¼¾ħ-ĩĲ-ĵķĸĿ-ńŔŖ-řƒȷˇ†]/u,
  blackletter: /[\u00a0¤\u00adĀ-İĲ-őŔ-žƒǪǫǼ-ǿȘ-țȷəʼˇ˝ṄṅẀ-ẅỲỳỸỹ†⁄™∕]/u,
  retro: /[\u00a0¤\u00ad¼¾Ā-İĲ-őŔ-žǼ-ǿȷˇ˝Ẁ-ẅỲỳ†⁄™]/u,
};

export function borrowedLetters(name, text) {
  const missing = new Set();
  for (const c of text.normalize("NFC")) {
    if (!common.test(c) && !extra[name].test(c) && !/[\s\p{Default_Ignorable_Code_Point}]/u.test(c)) missing.add(c);
  }
  return [...missing];
}

const element = (tag, cls, text) => {
  const el = document.createElement(tag);
  el.className = cls;
  if (text) el.textContent = text;
  return el;
};
function choose(select, key, beforeChange) {
  if (select.isConnected && !select.disabled && select.value !== key) {
    beforeChange?.();
    select.value = key;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

// The film's own font depends on its finish. For cloth, Auto is Rounded.
// Load the film's caption reader only if the input looks timed.
export async function previewWords(text, video, loadFilm) {
  let words = String(text ?? "").slice(0, 4096);
  if (video && /(?:^|[\r\n])\s*\[?\d{1,2}:\d{1,2}/.test(words)) {
    words = (await loadFilm()).pagesFrom(words).flatMap(p => p.rows).join(" ");
  }
  return words.normalize("NFC").replace(/[\s\p{Cc}]+/gu, " ").trim();
}

export function pickFont(button, select, { t, text, video, finish, loadFont, loadFilm, beforeChange }) {
  const dialog = element("dialog", "letter-faces"), title = t("Font");
  dialog.setAttribute("aria-label", title);
  dialog.setAttribute("data-no-i18n", "");
  const css = element("style");
  css.textContent = `
    .letter-faces {width:min(27rem,calc(100vw - 1rem));max-width:none;max-height:calc(100dvh - 1rem);
      overflow:auto;overscroll-behavior:contain;box-sizing:border-box;margin:auto;padding:0 .75rem .75rem;
      border:1px solid var(--line);border-radius:1rem;background:var(--panel);color:var(--ink);
      font:500 .84rem/1.35 system-ui,sans-serif;box-shadow:0 12px 45px #0008}
    .letter-faces::backdrop {background:#04081190}
    .letter-faces .lf-head {display:flex;gap:.6rem;align-items:center;position:sticky;top:0;z-index:1;
      background:var(--panel);padding:.25rem 0}
    .letter-faces .lf-title {font-weight:700;font-size:1rem}
    .letter-faces .lf-note {color:var(--dim);font-size:.78rem}
    .letter-faces button {cursor:pointer;font:inherit;min-width:0;color:inherit;border-radius:.6rem}
    .letter-faces .lf-close {flex:none;margin-left:auto;width:44px;height:44px;font-size:1.3rem;background:none;border:none}
    .letter-faces .lf-grid {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.45rem}
    .letter-faces .lf-option {display:flex;align-items:stretch;flex-direction:column;gap:.15rem;
      padding:.4rem .55rem;scroll-margin:4rem 0 .5rem;text-align:left;background:var(--panel2);border:1px solid var(--line)}
    .letter-faces .lf-option[aria-selected=true] {border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent);
      background:color-mix(in srgb,var(--accent) 12%,var(--panel2))}
    .letter-faces .lf-name {display:flex;gap:.35rem;font-weight:600;overflow-wrap:anywhere}
    .letter-faces .lf-option[aria-selected=true] .lf-name::after {content:"✓";color:var(--accent);margin-left:auto}
    .letter-faces button:hover {border-color:var(--accent);background:var(--panel2)}
    .letter-faces button:focus-visible {outline:2px solid var(--ink);outline-offset:1px}
    .letter-faces .lf-sample {display:grid;align-content:center;height:3.35rem;overflow:hidden;color:var(--warn,#ffcf6b)}
    .letter-faces .lf-word {text-align:center;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;
      -webkit-line-clamp:2;overflow:hidden;line-height:1.55;letter-spacing:normal;text-transform:none}
    .letter-faces .lf-other {color:var(--muted);font-size:.73rem;overflow-wrap:anywhere}
    .letter-faces .lf-auto {grid-column:1/-1;min-height:44px;flex-direction:row;gap:.75rem;align-items:center}
    .letter-faces .lf-auto .lf-note {margin-left:auto;text-align:right}
    @media(max-width:360px){.letter-faces .lf-option {padding:.35rem}.letter-faces {padding:0 .5rem .5rem}}
  `;
  const head = element("div", "lf-head"), note = element("span", "lf-note"), close = element("button", "lf-close", "×");
  close.type = "button";
  close.setAttribute("aria-label", t("Close"));
  note.setAttribute("role", "status");
  head.append(element("span", "lf-title", title), note, close);
  const grid = element("div", "lf-grid"), options = [], samples = [];
  grid.setAttribute("role", "listbox");
  grid.setAttribute("aria-label", title);
  const cloth = finish != null && /^(patch|thread|inlay)$/i.test(String(finish).trim() || "patch");
  for (const opt of select.options) {
    const key = opt.value;
    if (key && !Object.hasOwn(extra, key)) continue;
    const face = element("button", "lf-option");
    face.type = "button";
    face.dataset.key = key;
    face.setAttribute("role", "option");
    face.setAttribute("aria-selected", String(opt.selected));
    face.tabIndex = opt.selected ? 0 : -1;
    face.autofocus = opt.selected;
    face.append(element("span", "lf-name", opt.textContent));
    if (key) {
      const box = element("span", "lf-sample"), word = element("span", "lf-word", "…");
      word.dir = "auto";
      box.append(word);
      face.append(box);
      samples.push({ face, key, word });
    } else {
      face.classList.add("lf-auto");
      face.append(element("span", "lf-note", cloth ? t("Rounded") : t("Uses the finish’s font")));
    }
    grid.append(face);
    options.push(face);
    face.onclick = () => { choose(select, key, beforeChange); dialog.close(); };
  }
  dialog.append(css, head, grid);
  document.body.append(dialog);
  button.setAttribute("aria-expanded", "true");
  const measure = document.createElement("canvas").getContext("2d");
  function sizeWords() {
    for (const { word, font } of samples) if (font) {
      measure.font = font;
      const m = measure.measureText(word.textContent), width = Math.max(m.width, m.actualBoundingBoxLeft + m.actualBoundingBoxRight);
      word.style.fontSize = Math.max(15, Math.min(34, Math.floor(100 * (word.parentNode.clientWidth - 8) / width))) + "px";
    }
  }
  const sizing = new ResizeObserver(sizeWords);
  sizing.observe(grid);
  close.onclick = () => dialog.close();
  dialog.onclick = e => {
    const r = dialog.getBoundingClientRect();
    if (e.target === dialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) dialog.close();
  };
  dialog.onclose = () => {
    sizing.disconnect();
    dialog.remove();
    button.setAttribute("aria-expanded", "false");
    button.focus({ preventScroll: true });
  };
  dialog.onkeydown = e => {
    e.stopPropagation();
    const i = options.indexOf(document.activeElement);
    if (i < 0) return;
    // Auto takes a whole row above the two columns of typefaces.
    const next = { ArrowRight:i + 1, ArrowLeft:i - 1, ArrowUp:video && i === 1 ? 0 : i - 2,
      ArrowDown:video && i === 0 ? 1 : i + 2, Home:0, End:options.length - 1 }[e.key];
    if (typeof next !== "number") return;
    e.preventDefault();
    if (!options[next]) return;
    options[i].tabIndex = -1;
    options[next].tabIndex = 0;
    options[next].focus();
  };
  dialog.showModal();
  (options.find(b => b.tabIndex === 0) || options[0]).focus();

  // Leave every option selectable on a partial download. Never label a system face as a loaded font.
  const failed = t("Preview unavailable");
  grid.setAttribute("aria-busy", "true");
  previewWords(text, video, loadFilm).then(async words => {
    if (!dialog.open) return;
    if (!words) note.textContent = t(text == null ? "Sample until the connected words are ready" : "Sample text");
    await Promise.all(samples.map(async sample => {
      const { face, key, word } = sample;
      let value = words || "Maple";
      if (video && (cloth ? key === "varsity" : /^(snow|train)$/i.test(finish))) value = value.toUpperCase();
      const missing = borrowedLetters(key, value);
      try {
        let font = await loadFont(key, value);
        // Video lettering borrows from Rounded before the device's own fonts.
        if (video && key !== "rounded") font = font.replace('", ', '", "Lettering rounded", ');
        if (!dialog.open) return;
        sample.font = font;
        word.style.font = font.replace("100px", "15px/1.55");
        word.textContent = value.slice(0, 120).replace(/[\ud800-\udbff]$/, "") + (value.length > 120 ? "…" : "");
        if (missing.length) {
          const letters = missing.slice(0, 6).join(" ") + (missing.length > 6 ? "…" : "");
          const other = element("span", "lf-other", t("From another font · {letters}").replace("{letters}", () => letters));
          face.append(other);
        }
      } catch { word.textContent = failed; }
    }));
    sizeWords();
  }).catch(() => {
    for (const { word } of samples) word.textContent = failed;
  }).finally(() => grid.removeAttribute("aria-busy"));
}

// A cleared optional Text wire leaves the card's own value in place. An unresolved wire
// shows a labelled example, never the old words hidden behind the connection.
export function previewField(n, port, links, byId, sureText, result) {
  const wires = links.filter(l => l.to.node === n.id && l.to.port === port);
  const own = n.fields[port] ?? "";
  if (!wires.length) return own;
  if (wires.length > 1) return undefined;
  const value = sureText(wires[0], links, byId);
  if (value === null) return own;
  if (value !== undefined) return value;
  return result?.(wires[0]);
}

// The player's three cloth finishes need no additional files. The editor has a larger
// shelf for films, and uses its first row for the still card.
export function clothChoices(select, image, t, previews) {
  if (!image) return;
  const group = element("div", "cloth-choices");
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", t("Finish"));
  for (const opt of select.options) {
    const choice = element("button", "cloth-choice"), picture = element("span", "cloth-pic");
    choice.type = "button";
    choice.setAttribute("aria-label", opt.textContent);
    picture.style.backgroundImage = 'url("' + image + '")';
    picture.style.backgroundPosition = (opt.index * 50) + "% 0";
    if (previews?.[opt.value]) {
      const loop = new Image();
      loop.alt = "";
      loop.onerror = () => loop.remove();
      loop.src = previews[opt.value];
      picture.append(loop);
    }
    choice.append(picture, opt.textContent);
    choice.onclick = () => choose(select, opt.value);
    group.append(choice);
  }
  const label = select.previousElementSibling;
  const refresh = () => [...group.children].forEach((b, i) => {
    b.setAttribute("aria-pressed", String(i === select.selectedIndex));
    if (i === select.selectedIndex && label?.tagName === "LABEL") {
      b.id = select.id + "-choice-" + i;
      label.htmlFor = b.id;
    }
  });
  select.addEventListener("change", refresh);
  select.after(group);
  select.hidden = true;
  if (group.querySelector("img")) {
    const control = element("label", "setbool"), toggle = element("input", "");
    toggle.type = "checkbox";
    toggle.checked = !matchMedia("(prefers-reduced-motion: reduce)").matches && !navigator.connection?.saveData;
    toggle.onchange = () => { for (const img of group.querySelectorAll("img")) img.hidden = !toggle.checked; };
    toggle.onchange();
    control.append(toggle, t("Animate previews"));
    group.after(control);
  }
  refresh();
}
