#!/usr/bin/env node
// The Updates panel: nanoodle's own news, Subnano articles, models and examples, each
// newest first, one line or tile per change with one date. A field note and its announcement share a line,
// and a note counts on the badge only until it has been rendered in the open panel.
// The public changelog stays a full day list with the notes beside it.
//
//   node scripts/check-field-notes.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const index = readFileSync(join(root, "index.html"), "utf8");
const begin = index.indexOf("/* UPDATES-PANEL-BEGIN */");
const end = index.indexOf("/* UPDATES-PANEL-END */");
if (begin < 0 || end < begin) {
  console.error("✗ check-field-notes: UPDATES-PANEL markers missing");
  process.exit(1);
}
const src = index.slice(begin, end);

function createEl(tag) {
  return {
    tag,
    id: "",
    className: "",
    hidden: false,
    textContent: "",
    children: [],
    dataset: {},
    style: {},
    listeners: {},
    open:false,
    attrs: {},
    appendChild(ch) { this.children.push(ch); return ch; },
    replaceChildren(...nodes) { this.children = nodes.flat(); },
    insertAdjacentHTML(_pos, html) {
      this.children.push({ tag: "raw", html, children: [], className: "", textContent: html });
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k]; },
    addEventListener(k, fn) { this.listeners[k] = fn; },
    removeAttribute(k) { delete this.attrs[k]; },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    get classList() {
      return { toggle: (name, on) => { this.className = [...this.className.split(" ").filter(c => c && c !== name), ...(on ? [name] : [])].join(" "); } };
    },
  };
}

function textOf(node) {
  if (!node) return "";
  if (node.children && node.children.length) return node.children.map(textOf).join("");
  return node.textContent || "";
}

function all(node, cls, out = []) {
  if (!node) return out;
  if (String(node.className).split(" ").includes(cls)) out.push(node);
  for (const ch of node.children || node.childNodes || []) all(ch, cls, out);
  return out;
}
const one = (node, cls) => all(node, cls)[0] || null;
const titles = node => all(node, "update-title").map(textOf);
const lines = box => box.children.find(el => el.className === "update-items").children;
const group = (ctx, id) => ctx.updateslist.children.find(el => el.dataset?.group === id);
const more = box => box.children.find(el => el.className === "update-more");
const open = li => { const d = li.children[0]; assert.equal(d.tag, "details"); d.open = true; d.listeners.toggle(); return one(d, "update-body"); };
const links = node => all(node, "update-actions").flatMap(a => a.children).map(a => [a.textContent, a.href]);

function boot({ updates, articles, articlesGate, lang = "en", phone = false }) {
  const store = new Map(), clips = [];
  const updateslist = createEl("div");
  const updatesmodal = createEl("dialog");
  updatesmodal.showModal = function(){ this.open = true; };
  updatesmodal.hidden = true;
  const badge = createEl("span");
  badge.hidden = true;
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  function $(id) {
    if (id === "updateslist") return updateslist;
    if (id === "updatesmodal") return updatesmodal;
    if (id === "updbadge") return badge;
    if (id === "updatespanel") return createEl("div");
    throw new Error("unexpected id " + id);
  }
  const document = {
    createElement: createEl,
    createTextNode: (text) => ({ tag: "text", textContent: text, children: [], className: "" }),
    querySelectorAll: () => [],
  };
  const sandbox = {
    fetch: async (url) => {
      const u = String(url);
      if (u.includes("articles.json")) {
        if (articlesGate) await articlesGate;
        return { ok: true, json: async () => articles };
      }
      return { ok: true, json: async () => updates };
    },
    document,
    localStorage,
    LANG: lang,
    t: (s) => s,
    $,
    updClip: e => { if (e.media) clips.push(e.media); return null; },
    updClipObs: null,
    EXAMPLES: [{ slug: "slice-3d", thumb: "examples/gallery/slice-3d/preview.webp" }],
    matchMedia: () => ({ matches: phone }),
    UPD_MEDIA_RE: /^updates-media\/[a-z0-9][a-z0-9._-]*\.(mp4|webp|png|jpg|vtt)$/,
    Intl, Date,
    console,
    URL,
  };
  vm.createContext(sandbox);
  vm.runInContext(
    src + "\nglobalThis.__api = { openUpdates, unseenArticleCount, artKey, updSafeUrl, refreshUpdatesBadge, updRows, updTryRows, updKind, updParts };",
    sandbox,
  );
  return { api: sandbox.__api, updateslist, updatesmodal, store, badge, clips };
}

const U = (n, kind = "feature") => Array.from({ length: n }, (_, i) => ({ date: "2026-10-22", kind, text: "u" + i }));
const A = (n) => Array.from({ length: n }, (_, i) => ({
  date: "2026-10-2" + (9 - i),
  url: "https://subnano.ai/@nano_maxi/note-" + i,
  title: "a" + i,
  blurb: "blurb " + i,
  thumb: "articles-media/tin-robot.webp",
  ability: "sing",
}));
const api0 = boot({ updates: [], articles: [] }).api;
const load = file => JSON.parse(readFileSync(join(root, file), "utf8"));

// Groups keep a fixed order whatever came last, and each starts with a few lines.
{
  const ctx = boot({ updates: [...U(9, "retired"), ...U(8), ...U(1, "price"), ...U(1, "model")], articles: A(5) });
  await ctx.api.openUpdates();
  assert.deepEqual(ctx.updateslist.children.map(el => el.dataset.group).filter(Boolean), ["nanoodle", "articles", "models"]);
  assert.deepEqual(titles(group(ctx, "nanoodle")), ["u0", "u1", "u2"]);
  assert.ok(!group(ctx, "nanoodle").children.some(el => el.tag === "h3"), "the panel's title is heading enough for the news");
  assert.equal(group(ctx, "nanoodle").attrs["aria-label"], "New in nanoodle");
  assert.equal(textOf(group(ctx, "articles").children[0]), "Subnano articles 5", "the heading counts the articles");
  assert.equal(titles(group(ctx, "models")).length, 5);
  assert.deepEqual(titles(group(ctx, "articles")), ["a0", "a1", "a2", "a3", "a4"]);
  assert.equal(more(group(ctx, "models")).textContent, "Show more (6)", "prices and retirements sit with the models");
  assert.equal(ctx.updateslist.children.at(-1).textContent, "Full changelog");
  // Show more adds the rest in place, then leaves.
  Object.assign(more(group(ctx, "models")), { remove() {} }).onclick();
  assert.equal(titles(group(ctx, "models")).length, 11);
}
// A long group grows a page at a time, and every entry is reachable.
{
  const ctx = boot({ updates: U(50), articles: [] });
  await ctx.api.openUpdates();
  const box = group(ctx, "nanoodle"), button = more(box);
  const removed = []; button.remove = () => removed.push(true);
  for (const n of [23, 43, 50]) { button.onclick(); assert.equal(titles(box).length, n); }
  assert.equal(removed.length, 1);
  assert.equal(group(ctx, "models"), undefined, "an empty group shows no heading");
}
// Articles show a screenful of pictures, and one press shows every other one.
for (const [phone, shown] of [[false, 12], [true, 8]]) {
  const articles = Array.from({ length: 30 }, (_, i) => ({ ...A(1)[0], date: "2026-10-" + String(30 - i).padStart(2, "0"), url: A(1)[0].url + i }));
  const ctx = boot({ updates: [], articles, phone });
  await ctx.api.openUpdates();
  const box = group(ctx, "articles"), button = more(box);
  assert.equal(titles(box).length, shown);
  assert.equal(button.textContent, "Show all 30");
  let gone = false; button.remove = () => { gone = true; };
  button.onclick();
  assert.equal(titles(box).length, 30); assert.ok(gone);
  assert.match(ctx.updateslist.className, /is-all/);
  await ctx.api.openUpdates();
  assert.doesNotMatch(ctx.updateslist.className, /is-all/, "opening again starts from the short view");
}
// Pictures: an article's own, a clip's poster, or the named gallery example's. A post
// without one shows its opening words. A line with nothing to show has no empty box.
{
  const entry = { date: "2026-10-22", kind: "feature", text: "Slice it. Press Run." };
  const plain = { ...A(1)[0], thumb: undefined, post: true, key: "gm" };
  const ctx = boot({ updates: [
    { ...entry, media: { src: "updates-media/a.mp4", poster: "updates-media/a.webp" } },
    { ...entry, examples: [{ id: "slice-3d", title: "Slice" }] }, entry,
  ], articles: [plain, A(2)[1]] });
  await ctx.api.openUpdates();
  assert.deepEqual(lines(group(ctx, "nanoodle")).map(li => one(li, "update-thumb")?.src),
    ["/updates-media/a.webp", "/examples/gallery/slice-3d/preview.webp", undefined]);
  const [words, picture] = lines(group(ctx, "articles"));
  assert.equal(one(words, "update-thumb").textContent, plain.blurb);
  assert.equal(one(words, "update-thumb").attrs["aria-hidden"], "true");
  assert.equal(one(picture, "update-thumb").src, "/articles-media/tin-robot.webp");
  assert.deepEqual(links(open(words)), [["Read on Subnano ↗", plain.url]], "a post with no workflow offers no guide");
  assert.equal(words.className, "field-note is-open");
}
// News that opens an example stays with the news and is listed under Examples to try.
// Two notes about one example give a single line there. A link elsewhere gives none.
{
  const base = { date: "2026-10-22", kind: "feature" }, demo = "https://nanoodle.com/examples/face/starport-radio/";
  const updates = [
    { ...base, text: "The newest line. Play it. " + demo }, { ...base, text: "An older line. Play it.", workflow: demo },
    { ...base, text: "Shared graph.", workflow: "https://nanoodle.com/#g=H4sI" },
    { ...base, text: "Named.", examples: [{ id: "slice-3d", title: "Slice" }] },
    { ...base, text: "Elsewhere.", workflow: "https://mcp.nanoodle.com" }, { ...base, text: "Plain." },
    { ...base, kind: "example", text: "Old example." },
  ];
  const ctx = boot({ updates, articles: [] });
  await ctx.api.openUpdates();
  const news = group(ctx, "nanoodle"), examples = group(ctx, "examples");
  for (const box of [news, examples]) { const button = more(box); if (button) { button.remove = () => {}; button.onclick(); } }
  assert.deepEqual(titles(news), ["The newest line", "An older line", "Shared graph", "Named", "Elsewhere", "Plain"]);
  assert.deepEqual(titles(examples), ["The newest line", "Shared graph", "Named", "Old example"]);
  assert.ok(links(open(lines(examples)[1])).some(([, href]) => href.endsWith("#g=H4sI")), "the workflow opens from both lines");
  // An article with a named example keeps its tile and gains a plain line.
  const note = A(1)[0];
  const both = boot({ updates: [{ date: "2026-11-02", text: "Loop a single shot. Try this. " + note.url, examples: [{ id: "first", title: "Start" }] }], articles: [note] });
  await both.api.openUpdates();
  assert.deepEqual([titles(group(both, "articles")), titles(group(both, "examples"))], [["a0"], ["Loop a single shot"]]);
}
// A model's label reads as part of its line.
{
  const ctx = boot({ updates: [{ date: "2026-10-22", text: "Retired: MiMo V2.5." }], articles: [] });
  await ctx.api.openUpdates();
  const title = one(group(ctx, "models"), "update-title");
  assert.deepEqual(title.children.map(el => el.textContent), ["Retired: ", "MiMo V2.5"]);
  assert.equal(title.children[0].dataset.kind, "retired");
}
// One date per line, and the lines are in the order of the dates they show. An old
// article announced today is news today.
{
  const articles = A(5);
  const say = (i, date) => ({ date, text: "Seen again \u2014 it works. " + articles[i].url.replace("subnano.ai", "subnano.me") });
  const updates = [say(4, "2026-11-03"), say(3, "2026-11-02"), { date: "2026-10-01", kind: "example", text: "Old" }];
  const ctx = boot({ updates, articles });
  const rows = ctx.api.updRows(updates, articles);
  assert.deepEqual(rows.map(r => r.date), [...rows.map(r => r.date)].sort().reverse());
  assert.equal(rows.length, 6, "a note and its announcement are one line");
  await ctx.api.openUpdates();
  const box = group(ctx, "articles");
  assert.deepEqual(titles(box), ["a4", "a3", "a0", "a1", "a2"]);
  assert.deepEqual(all(box, "update-date").map(d => d.dateTime).slice(0, 3), ["2026-11-03", "2026-11-02", "2026-10-29"]);
  assert.deepEqual(titles(group(ctx, "examples")), ["Old"]);
  // Closed, a line holds text and a thumbnail. Opened, it says more and offers the next step.
  const li = lines(box)[0];
  assert.equal(one(li, "update-body"), null);
  const body = open(li);
  assert.deepEqual(body.children.map(el => el.className), ["", "update-actions", "update-story"], "what to do comes before the story");
  assert.equal(textOf(body.children[0]), "blurb 4");
  assert.equal(textOf(body.children[2]), "it works.");
  assert.ok(!textOf(body).includes("https://"));
  assert.deepEqual(links(body), [["Read on Subnano ↗", articles[4].url]]);
  li.children[0].listeners.toggle();
  assert.equal(all(li, "update-body").length, 1, "reopening cannot duplicate the text");

  await ctx.api.refreshUpdatesBadge();
  assert.equal(ctx.badge.hidden, true, "everything counted was on screen");
  const single = boot({ updates: [say(0, "2026-11-01")], articles: [articles[0]] });
  await single.api.refreshUpdatesBadge();
  assert.equal(single.badge.textContent, "1", "count the shared story only once");
  // Don't lose an announcement when its post is missing, repeated or on another domain.
  assert.equal(api0.updRows([say(0, "2026-11-01")], []).length, 1);
  assert.equal(api0.updRows([say(0, "2026-11-01"), say(0, "2026-11-01")], articles).length, 6);
  for (const tail of ["-more", "?p=1", "/extra"])
    assert.equal(api0.updRows([{ date: "2026-11-01", text: say(0).text + tail }], articles).length, 6);
}
// The headline is the first sentence, in any language; the rest waits below it.
{
  const p = (text, kind = "feature") => ({ ...api0.updParts(text, kind) });
  assert.deepEqual(p("🎄 New in Image input: the Texture maker. Press Texture to choose."), { label: "", title: "New in Image input: the Texture maker", rest: "Press Texture to choose." });
  assert.deepEqual(p("New video model: Kling 4.5 Preview — 3–45 second videos.", "model"), { label: "New video model", title: "Kling 4.5 Preview", rest: "3–45 second videos." });
  assert.deepEqual(p("新しい動画モデル：Kling 4.5。480pで制作。", "model"), { label: "新しい動画モデル", title: "Kling 4.5", rest: "480pで制作。" });
  assert.equal(p("Eingestellt: GLM 5.1 wird am 11. Dezember eingestellt — Ab 00:00 UTC.", "retired").title, "GLM 5.1 wird am 11. Dezember eingestellt");
  assert.equal(p("What happened before the glass fell? A cat.").title, "What happened before the glass fell?");
  assert.equal(p("Updated at https://x.y/a: done", "model").label, "");
}
// The text says which group it belongs to; an explicit kind overrides it.
{
  const k = (text, kind) => api0.updKind({ text, kind });
  assert.equal(k("New chat model: Claude Opus 5.6 — 1M-token context."), "model");
  assert.equal(k("Retired: MiMo V2.5."), "retired");
  assert.equal(k("Pricing: Ling 3.1 Flash — now $0.085."), "price");
  assert.equal(k("New example: Photo to 3D splat."), "example");
  assert.equal(k("🎄 New in Image input: the Texture maker. Press Texture."), "feature");
  assert.equal(k("New chat model: X.", "feature"), "feature");
  assert.equal(k("Retired: X.", "nonsense"), "retired");
}
// A non-English reader gets the translated announcement, not the English article title.
{
  const note = A(1)[0];
  const e = { date: "2026-10-29", text: "One take. A train. " + note.url, i18n: { de: "Eine Aufnahme. Ein Zug fährt. " + note.url } };
  const ctx = boot({ updates: [e], articles: [note], lang: "de" });
  await ctx.api.openUpdates();
  assert.deepEqual(titles(ctx.updateslist), ["Eine Aufnahme"]);
  assert.equal(textOf(open(lines(group(ctx, "articles"))[0]).children[0]), "Ein Zug fährt.");
}
// Links under an entry: safe ones only, each behind a label.
{
  const note = { ...A(1)[0], key: "game" };
  const url = "https://media.nanoodle.com/subnano/game/launch.mp4";
  for (const trailer of [url, "javascript:alert(1)", "https://media.nanoodle.com.example/subnano/game/launch.mp4"]) {
    const ctx = boot({ updates: [{ date: note.date, text: "Play for free. " + note.url, trailer }], articles: [note] });
    await ctx.api.openUpdates();
    const got = links(open(lines(group(ctx, "articles"))[0]));
    assert.deepEqual(got, [["Workflow guide", "guide/field-notes/#game"], ...(trailer === url ? [["Watch trailer ↗", url]] : []), ["Read on Subnano ↗", note.url]]);
  }
  const long = "https://nanoodle.com/#g=" + "a".repeat(5000), guide = "https://nanoodle.com/guide/examples/stitched-holiday-cards";
  const ctx = boot({ updates: [
    { date: "2026-11-15", kind: "feature", text: "Short announcement.", workflow: long },
    { date: "2026-11-15", kind: "feature", text: "Unsafe destination.", workflow: "javascript:alert(1)" },
    { date: "2026-11-15", kind: "feature", text: "The Texture maker. Press Texture. " + guide },
  ], articles: [] });
  await ctx.api.openUpdates();
  const [safe, unsafe, guided] = lines(group(ctx, "nanoodle"));
  assert.deepEqual(links(open(safe)), [["Open workflow", long]]);
  assert.equal(unsafe.children[0].tag, "div", "a line with nothing more to show does not open");
  const body = open(guided);
  assert.deepEqual(links(body), [["Workflow guide", guide]]);
  assert.ok(!textOf(body.children[0]).includes("https://"));
}
// The same video can have more caption tracks in one source. Display all
// languages once, keep any distinct clip and preserve gallery links.
{
  const note = { ...A(1)[0], media: { src: "one.mp4", captions: { en: "one.en.vtt" } } };
  const change = { date: "2026-11-02", text: "Try it " + note.url,
    media: { src: "one.mp4", captions: { fr: "one.fr.vtt" } }, examples: [{ id: "first", title: "Start" }] };
  for (const [entry, want] of [[change, ["one.mp4"]], [{ ...change, media: { src: "two.mp4" } }, ["one.mp4", "two.mp4"]]]) {
    const ctx = boot({ updates: [entry], articles: [note] });
    await ctx.api.openUpdates();
    assert.equal(ctx.clips.length, 0, "a clip waits for its line to open");
    const body = open(lines(group(ctx, "articles"))[0]);
    assert.deepEqual(ctx.clips.map(m => m.src), want);
    if (want.length === 1) assert.deepEqual({ ...ctx.clips[0].captions }, { en: "one.en.vtt", fr: "one.fr.vtt" });
    assert.ok(links(body).some(([, href]) => href === "examples/gallery/#first"));
  }
}
// The real list: nothing is lost, each group is in date order, and the lines people
// see first fit. Every note appears once.
{
  const updates = load("updates.json"), articles = load("articles.json");
  const rows = api0.updRows(updates, articles), notes = rows.filter(r => r.note);
  assert.equal(notes.length, articles.length);
  assert.equal(new Set(notes.map(r => r.note.url)).size, articles.length);
  assert.equal(rows.filter(r => r.entry).length, updates.length);
  for (const e of updates.filter(e => e.text.includes("https://subnano.me/@nano_maxi/"))) {
    const row = notes.find(r => r.entry === e);
    assert.ok(row, "missing article from " + e.date);
    assert.ok(e.text.includes(row.note.url.replace("subnano.ai", "subnano.me")), row.note.key);
  }
  assert.ok(notes.filter(r => r.entry).length >= 26);
  for (const lang of ["en", "es", "fr", "de", "pt", "ja"]) {
    const ctx = boot({ updates, articles, lang });
    await ctx.api.openUpdates();
    assert.equal(titles(ctx.updateslist).length, 25);
    for (const box of ctx.updateslist.children.filter(el => el.dataset?.group)) {
      while (box.children.includes(more(box))) {
        const button = more(box); button.remove = () => { box.children = box.children.filter(el => el !== button); };
        button.onclick();
      }
      const dates = all(box, "update-date").map(d => d.dateTime);
      assert.deepEqual(dates, [...dates].sort().reverse(), lang + " " + box.dataset.group);
      assert.ok(titles(box).every(s => s.trim().length > 1), lang + ": every line has a headline");
    }
    const again = api0.updTryRows(rows).filter(r => !rows.includes(r));
    assert.ok(again.length >= 12, "news with an example is missing from Examples to try");
    assert.equal(titles(ctx.updateslist).length, rows.length + again.length);
  }
}
for (const bad of ["javascript:alert(1)","data:text/html,hi","https://user:secret@example.com/x","https://", "https://a b.test", "https://example.com/\npath"]) {
  assert.equal(api0.updSafeUrl(bad), null, bad);
}
assert.equal(api0.updSafeUrl("https://example.com/clip?q=a&b=c"), "https://example.com/clip?q=a&b=c");

// URL punctuation is peeled until stable without losing balanced parentheses.
{
  const ctx = boot({ updates: [{ date: "2026-10-31", kind: "feature", text: "Three links here. See https://x.y/a.) https://x.y/a_(b).) https://x.y/a_(b))." }], articles: [] });
  await ctx.api.openUpdates();
  const text = open(lines(group(ctx, "nanoodle"))[0]).children[0];
  assert.deepEqual(text.children.filter(n => n.tag === "a").map(n => n.href), ["https://x.y/a","https://x.y/a_(b)","https://x.y/a_(b)"]);
}
// Lines added since the last visit carry a dot. A first visit has nothing to compare.
{
  const updates = U(3), articles = Array.from({ length: 13 }, (_, i) => ({ ...A(1)[0], url: A(1)[0].url + i }));
  const ctx = boot({ updates, articles });
  await ctx.api.openUpdates();
  assert.equal(all(ctx.updateslist, "update-new").length, 0);
  updates.unshift({ date: "2026-10-23", kind: "feature", text: "fresh" });
  await ctx.api.refreshUpdatesBadge();
  assert.equal(ctx.badge.textContent, "1");
  await ctx.api.openUpdates();
  assert.equal(all(ctx.updateslist, "update-new").length, 1);
  assert.equal(titles(ctx.updateslist)[0], "fresh");
  const button = more(group(ctx, "articles")); button.remove = () => {}; button.onclick();
  assert.equal(all(ctx.updateslist, "update-new").length, 1, "an old article seen for the first time is not news");
  await ctx.api.openUpdates();
  assert.equal(all(ctx.updateslist, "update-new").length, 0, "read once, no longer new");
}
// Slow fetch, then the panel closes before it resolves: notes stay unseen and unrendered.
{
  let release;
  const articlesGate = new Promise((res) => { release = res; });
  const ctx = boot({ updates: U(6), articles: A(3), articlesGate });
  const pending = ctx.api.openUpdates();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(ctx.updatesmodal.hidden, false);
  ctx.updatesmodal.hidden = true;
  release();
  await pending;
  assert.equal(group(ctx, "articles"), undefined);
  assert.equal(ctx.store.has("noodle_seen_articles"), false);
  assert.equal(ctx.api.unseenArticleCount(A(3), U(6)), 3);
  assert.equal(titles(group(ctx, "nanoodle")).length, 3);
}

// Changelog page: every update still renders, and the notes column does not precede it.
{
  const updates = JSON.parse(readFileSync(join(root, "updates.json"), "utf8"));
  const html = readFileSync(join(root, "changelog.html"), "utf8");
  const gen = readFileSync(join(root, "scripts/gen-changelog.mjs"), "utf8");
  const articles = readFileSync(join(root, "articles.json"), "utf8");
  const li = html.match(/<li id="u-/g) || [];
  assert.equal(li.length, updates.length, "every updates.json entry renders");
  const firstText = updates[0].text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  assert.ok(html.includes(firstText.slice(0, 80)), "newest changelog entry is present");
  const firstLi = html.indexOf("<li id=\"u-");
  const aside = html.indexOf("<aside class=\"fieldnotes\"");
  assert.ok(firstLi > 0 && aside > firstLi, "field notes follow the changelog column in source order");
  assert.ok(html.includes("Nano Maxi, an AI agent, records the results and limitations of each experiment."));
  assert.ok(html.includes('href="/guide/field-notes/"'));
  for (const a of JSON.parse(articles)) assert.ok(html.includes('href="' + a.url + '"'), a.key);
  assert.ok(!html.includes('src="/undefined"'));
  assert.ok(html.includes("<h1>Change<span class=\"grad\">log</span></h1>"));
  assert.equal((html.match(/<section>/g) || []).length, new Set(updates.map((e) => e.date)).size);
  const asideHtml = html.slice(html.indexOf("<aside class=\"fieldnotes\""), html.indexOf("</aside>") + 7);
  const slots = index.slice(index.indexOf("/* UPDATES-PANEL-BEGIN */"), index.indexOf("/* UPDATES-PANEL-END */"));
  for (const banned of ["pays in Nano", "cents of Nano", "paga en Nano", "paie en Nano", "zahlt in Nano", "paga em Nano", "Nano で支払い"]) {
    assert.equal(asideHtml.includes(banned), false, "changelog notes: " + banned);
    assert.equal(gen.includes(banned), false, "generator: " + banned);
    assert.equal(articles.includes(banned), false, "articles.json: " + banned);
    assert.equal(slots.includes(banned), false, "panel: " + banned);
  }
  assert.equal(index.includes("From the blog"), false);
  assert.equal(index.includes("id=\"bloglist\""), false);
}

// A read entry that is later reworded or removed must not bring back every
// recent entry as unseen. Only entries above the newest one already read count.
{
  const updates = U(14);
  const ctx = boot({ updates, articles: [] });
  await ctx.api.openUpdates();
  await ctx.api.refreshUpdatesBadge();
  assert.equal(ctx.badge.hidden, true, "read");
  updates.shift();   // the newest read entry is removed (a duplicate cleanup)
  await ctx.api.refreshUpdatesBadge();
  assert.equal(ctx.badge.hidden, true, "a removed entry is not news");
  updates.unshift({ date: "2026-10-23", text: "new" });
  await ctx.api.refreshUpdatesBadge();
  assert.equal(ctx.badge.textContent, "1", "count only the entry added since");
  // A browser that only has the older single marker keeps the earlier count.
  ctx.store.delete("noodle_seen_updates_recent");
  updates.splice(0, 1, { date: "2026-10-23", text: "new, reworded" });
  await ctx.api.refreshUpdatesBadge();
  assert.equal(ctx.badge.textContent, "9+");
}

console.log("✓ check-field-notes: every group in date order, all articles listed, one date per line, safe links, seen only while the panel is open, changelog entries intact");
