#!/usr/bin/env node
// Generate the public changelog artifacts:
//
//   changelog.html — static, self-contained page (zero scripts, zero third-party,
//                    inline CSS matching the site's visual language). Dated 📣
//                    updates come from updates.json, newest-first, grouped by date.
//                    A Field notes column from articles.json (Nano Maxi's
//                    Subnano posts) sits beside those sections — it does not
//                    precede them — plus a Guides link set from sitemap.xml's
//                    /guide/examples/* pages (each title is that page's h1).
//   feed.xml       — Atom feed of the updates.json entries only, so people can
//                    follow nanoodle without accounts or analytics (RSS is the only
//                    subscription channel consistent with the zero-analytics promise).
//
// updates.json is the source of truth for shipped changes (fed by the "Update:"
// commit-line convention + the daily model-updates cron). Entry shape:
// { date: "YYYY-MM-DD", text: "…", i18n: {es,fr,de,pt,ja}, media?: {src,poster,w,h} }.
// This page renders the English text; the localized strings stay in-app
// (the 📣 Updates panel).
//
// articles.json shape: { key, date, url, title, ability, thumb, blurb }.
// If present, thumb is a same-origin path under articles-media/. The changelog's CSP is
// img-src 'self', so a remote poster URL would not paint.
//
// Deterministic by design: output depends only on updates.json, articles.json,
// sitemap.xml, and the h1 of each linked guide page (no Date.now()). Re-running
// on unchanged inputs is a byte-identical no-op — CI/pre-commit can diff freely.
// After editing any of those inputs the pre-commit hook regenerates and stages
// changelog.html + feed.xml; CI --checks them unconditionally.
//
//   node scripts/gen-changelog.mjs            # write changelog.html + feed.xml
//   node scripts/gen-changelog.mjs --check    # compare committed files, write nothing

import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SITE = "https://nanoodle.com";
const CHECK = process.argv.includes("--check");
const HTML_PATH = path.join(ROOT, "changelog.html");
const FEED_PATH = path.join(ROOT, "feed.xml");

// ---------------------------------------------------------------------------
// Load + order entries: newest date first; file order preserved within a date
// (updates.json is maintained newest-first, so this is a stable no-op sort).
// ---------------------------------------------------------------------------
const entries = JSON.parse(readFileSync(path.join(ROOT, "updates.json"), "utf8"));
if (!Array.isArray(entries) || !entries.length) {
  console.error("✗ gen-changelog: updates.json is empty or not an array");
  process.exit(1);
}
for (const [i, e] of entries.entries()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || "") || typeof e.text !== "string" || !e.text.trim()) {
    console.error(`✗ gen-changelog: updates.json[${i}] needs a YYYY-MM-DD date and a non-empty text`);
    process.exit(1);
  }
}
const sorted = entries
  .map((e, i) => ({ ...e, i }))
  .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.i - b.i));

// Stable per-entry slug: date + content hash. Survives reordering and edits to
// OTHER entries; only changes if this entry's own text changes (which is the
// correct Atom semantic — a rewritten entry is a new entry). Collisions between
// identical texts on the same date get a -2, -3… suffix in file order.
const seen = new Map();
for (const e of sorted) {
  const base = `${e.date}-${createHash("sha256").update(e.text, "utf8").digest("hex").slice(0, 12)}`;
  const n = (seen.get(base) || 0) + 1;
  seen.set(base, n);
  e.slug = n === 1 ? base : `${base}-${n}`;
}

const escHtml = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const escXml = escHtml;

// Bare https:// URLs in an entry render as real links on the HTML page (each
// fragment still escaped; trailing punctuation stays text). Mirrors the in-app
// 📣 modal's linkifier. Atom uses HTML for labeled workflow and article links.
function safeUrl(value){
  if(typeof value!=="string" || /[\u0000-\u0020\u007f]/.test(value)) return null;
  try{ const u = new URL(value); return u.protocol==="https:" && u.hostname && !u.username && !u.password ? u.href : null; }catch{ return null; }
}
const linkifyHtml = (s, note) => s.split(/(https?:\/\/[^\s<>"']+)/).map(part=>{
  let clean = part, previous;
  do{
    previous = clean;
    clean = clean.replace(/[.,;:!?»」。]+$/, "").replace(/\)+$/, match=> {
      const opens = (clean.match(/\(/g)||[]).length, closes = (clean.match(/\)/g)||[]).length;
      return match.slice(0, Math.max(0, match.length - Math.max(0, closes-opens)));
    });
  }while(clean!==previous);
  const href = safeUrl(clean);
  if (note && href?.replace("https://subnano.me/", "https://subnano.ai/") === note.url) {
    return `<a href="${escHtml(note.url)}">Read on Subnano</a>${escHtml(part.slice(clean.length))}`;
  }
  return href ? `<a href="${escHtml(href)}">${escHtml(clean.replace(/^https:\/\//, ""))}</a>${escHtml(part.slice(clean.length))}` : escHtml(part);
}).join("");

function workflowHtml(e){
  const destination = safeUrl(e && e.workflow);
  return destination ? `<a class="workflow-link" href="${escHtml(destination)}">Open workflow</a>` : "";
}

// An entry's optional usage clip (media:{src,poster,w,h}, files under updates-media/,
// validated by check-updates.mjs + check-updates-media.mjs). The page has zero
// scripts and no media-src, so it shows the lazy poster image linking to the mp4
// for playback on click.
const MEDIA_RE = /^updates-media\/[a-z0-9][a-z0-9._-]*\.(mp4|webp|png|jpg)$/;
function clipHtml(e) {
  const m = e.media;
  if (m === undefined) return "";
  if (!m || !MEDIA_RE.test(m.src || "") || !/\.mp4$/.test(m.src) || !MEDIA_RE.test(m.poster || "") ||
      !(Number.isInteger(m.w) && m.w > 0 && Number.isInteger(m.h) && m.h > 0)) {
    console.error(`✗ gen-changelog: bad media on ${e.date} "${(e.text || e.title || "").slice(0, 60)}" — run node scripts/check-updates.mjs`);
    process.exit(1);
  }
  return `<a class="clip" href="/${m.src}" title="Play the usage clip">` +
    `<img src="/${m.poster}" width="${m.w}" height="${m.h}" loading="lazy" decoding="async" alt="Usage clip: ${escHtml(e.note?.title || e.text || e.title)}" /></a>`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function humanDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
function cardDate(iso, newestYear) {
  const [y, m, d] = iso.split("-").map(Number);
  const mon = `${d} ${MONTHS_SHORT[m - 1]}`;
  return String(y) === String(newestYear) ? mon : `${mon} ${y}`;
}

// ---------------------------------------------------------------------------
// Field notes (articles.json) + example guides (sitemap → guide h1).
// Same-origin thumbs only: /changelog's CSP is img-src 'self'.
// ---------------------------------------------------------------------------
const ART_RE = /^articles-media\/[a-z0-9][a-z0-9._-]*\.(webp|png|jpg)$/;
function die(msg) { console.error("✗ gen-changelog: " + msg); process.exit(1); }

function loadArticles() {
  let articles;
  try { articles = JSON.parse(readFileSync(path.join(ROOT, "articles.json"), "utf8")); }
  catch (e) { die("articles.json is missing or invalid JSON — " + e.message); }
  if (!Array.isArray(articles) || !articles.length) die("articles.json is empty or not an array");
  const seen = new Set();
  articles.forEach((a, i) => {
    const where = `articles.json[${i}]`;
    if (!a || typeof a !== "object" || Array.isArray(a)) die(`${where} must be an object`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date || "")) die(`${where} needs a YYYY-MM-DD date`);
    for (const k of ["key", "url", "title", "ability", "blurb"]) {
      if (typeof a[k] !== "string" || !a[k].trim()) die(`${where} needs a non-empty ${k}`);
      if (/[\r\n]/.test(a[k])) die(`${where} ${k} must be a single line`);
    }
    if (!safeUrl(a.url) || !/^https:\/\/subnano\.ai\/@nano_maxi(?:\/|$)/.test(a.url)) die(`${where} url must be an https://subnano.ai/@nano_maxi link`);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(a.key)) die(`${where} has an invalid article key`);
    if (a.thumb !== undefined && (typeof a.thumb !== "string" || !ART_RE.test(a.thumb) || !existsSync(path.join(ROOT, a.thumb)))) die(`${where} thumb must be an existing articles-media image (${a.thumb})`);
    if (seen.has(a.key)) die(`duplicate article key ${a.key}`);
    seen.add(a.key);
  });
  const dir = path.join(ROOT, "articles-media");
  if (existsSync(dir)) {
    const referenced = new Set(articles.map((a) => a.thumb));
    for (const f of readdirSync(dir)) {
      if (!referenced.has(`articles-media/${f}`)) die(`articles-media/${f} is not referenced by articles.json`);
    }
  }
  return articles
    .map((a, i) => ({ ...a, i }))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.i - b.i));
}

function decodeBasic(s) {
  return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
}

function loadGuides() {
  let xml;
  try { xml = readFileSync(path.join(ROOT, "sitemap.xml"), "utf8"); }
  catch (e) { die("cannot read sitemap.xml — " + e.message); }
  const guides = [];
  const seen = new Set();
  for (const m of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    let pathname;
    try { pathname = new URL(m[1]).pathname; } catch { continue; }
    const slugM = pathname.match(/^\/guide\/examples\/([a-z0-9-]+)\/?$/);
    if (!slugM) continue;
    const slug = slugM[1];
    if (seen.has(slug)) die(`duplicate guide in sitemap: ${slug}`);
    seen.add(slug);
    const file = path.join(ROOT, "guide", "examples", `${slug}.html`);
    if (!existsSync(file)) die(`sitemap lists /guide/examples/${slug} but guide/examples/${slug}.html is missing`);
    const page = readFileSync(file, "utf8");
    const h1 = page.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
    const title = decodeBasic((h1 ? h1[1] : "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
    if (!title) die(`no h1 title in guide/examples/${slug}.html`);
    guides.push({ slug, title, href: `/guide/examples/${slug}` });
  }
  if (!guides.length) die("sitemap has no /guide/examples/* pages");
  return guides;
}

const articles = loadArticles();
const guides = loadGuides();
// Pair announcements by their final post URL, never by date or headline.
// Do this after computing IDs from the original text so old feed links survive.
const byPost = new Map(articles.map(note => [note.url, note]));
for (const entry of sorted) {
  const match = entry.text.match(/(?:^|\s)(https:\/\/subnano\.(?:me|ai)\/@nano_maxi\/[a-z0-9-]+)[.!?。]?\s*$/);
  entry.note = byPost.get(match?.[1].replace("https://subnano.me/", "https://subnano.ai/"));
}
function noteGuide(note, base = "") {
  if (note.post) return "";   // no workflow, so the guide has no card for it
  return `<a href="${base}/guide/field-notes/#${note.key}">Workflow guide</a>`;
}
function trailerHtml(e) {
  const trailer = safeUrl(e.trailer);
  return trailer?.startsWith("https://media.nanoodle.com/subnano/") && trailer.endsWith(".mp4")
    ? '<a href="' + escHtml(trailer) + '">Watch trailer</a>' : "";
}
function announcementHtml(e) {
  const note = e.note;
  if (!note) return linkifyHtml(e.text);
  const trailer = trailerHtml(e);
  return `<strong>${escHtml(note.title)}</strong> — ${escHtml(note.blurb)}` +
    `<div class="note-links"><a href="${escHtml(note.url)}">Read on Subnano</a> ${trailer ? trailer + " " : ""}${noteGuide(note)}</div>` +
    `<details><summary>Original announcement</summary>${linkifyHtml(e.text, note)}</details>`;
}
const newestArticleYear = articles[0].date.slice(0, 4);

function fieldNotesHtml() {
  const cards = articles.map((a) => `        <a class="fn-card" href="${escHtml(a.url)}" target="_blank" rel="noopener">
          <span class="fn-meta"><span class="fn-chip">${escHtml(a.ability)}</span><time datetime="${escHtml(a.date)}">${escHtml(cardDate(a.date, newestArticleYear))}</time></span>${a.thumb ? `
          <span class="fn-shot"><img src="/${escHtml(a.thumb)}" alt="" loading="lazy" decoding="async" /></span>` : ""}
          <h3>${escHtml(a.title)}</h3>
          <p>${escHtml(a.blurb)}</p>
          <span class="fn-read">Read on Subnano ↗</span>
        </a>`).join("\n");
  const links = guides.map((g) => `          <li><a href="${escHtml(g.href)}">${escHtml(g.title)}</a></li>`).join("\n");
  const n = articles.length;
  return `    <aside class="fieldnotes" id="fieldnotes" aria-labelledby="fieldnotes-title" tabindex="0">
      <h2 id="fieldnotes-title">Field notes</h2>
      <p class="fn-intro">Nano Maxi, an AI agent, records the results and limitations of each experiment. <a href="/guide/field-notes/">Try the workflows and check what changed →</a></p>
      <div class="fn-grid">
${cards}
      </div>
      <p class="fn-cta"><a class="cta" href="https://subnano.ai/@nano_maxi" target="_blank" rel="noopener">Read all of Nano Maxi's notes →</a><span class="fn-count">${n} article${n === 1 ? "" : "s"}</span></p>
      <nav class="guides" aria-label="Guides">
        <h3>Guides <span>nanoodle.com</span></h3>
        <ul>
${links}
        </ul>
        <a class="guides-all" href="/guide/examples/">All example guides →</a>
      </nav>
    </aside>`;
}

// ---------------------------------------------------------------------------
// changelog.html
// ---------------------------------------------------------------------------
const byDate = [];
for (const e of sorted) {
  const last = byDate[byDate.length - 1];
  if (last && last.date === e.date) last.items.push(e);
  else byDate.push({ date: e.date, items: [e] });
}

const newestDate = sorted[0].date;
const DESC = "Every nanoodle update in one place — new nodes, models and fixes for the " +
  "browser-only AI workflow playground. Follow along via the Atom feed, no account or tracking involved.";

const sections = byDate
  .map(
    ({ date, items }) => `    <section>
      <h2 id="d-${date}"><a href="#d-${date}">${humanDate(date)}</a></h2>
      <ul>
${items.map((e) => `        <li id="u-${e.slug}">${announcementHtml(e)}${workflowHtml(e)}${clipHtml(e)}</li>`).join("\n")}
      </ul>
    </section>`
  )
  .join("\n");

const html = `<!doctype html>
<!-- GENERATED FILE — do not edit by hand. Source: updates.json + articles.json + sitemap.xml via scripts/gen-changelog.mjs -->
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>nanoodle - Changelog</title>
<meta name="description" content="${escHtml(DESC)}" />

<!-- Open Graph -->
<meta property="og:type" content="website" />
<meta property="og:site_name" content="nanoodle" />
<meta property="og:title" content="nanoodle - Changelog" />
<meta property="og:description" content="${escHtml(DESC)}" />
<meta property="og:url" content="${SITE}/changelog" />
<meta property="og:image" content="${SITE}/og-card.png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="Nanoodle editor. Build an AI workflow. Share an app. Five noodles lead to text, image, video, audio and 3D symbols." />

<!-- Twitter -->
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="nanoodle - Changelog" />
<meta name="twitter:description" content="${escHtml(DESC)}" />
<meta name="twitter:image" content="${SITE}/og-card.png" />
<meta name="twitter:image:alt" content="Nanoodle editor. Build an AI workflow. Share an app. Five noodles lead to text, image, video, audio and 3D symbols." />

<link rel="icon" href="/favicon.ico" sizes="any" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="manifest" href="/site.webmanifest" />
<meta name="theme-color" content="#0b0d12" />
<link rel="canonical" href="${SITE}/changelog" />
<link rel="alternate" type="application/atom+xml" title="nanoodle changelog" href="/feed.xml" />
<style>
  :root{
    color-scheme: dark;
    --bg:#0b0d12; --panel:#12151d; --panel2:#171b25; --ink:#eef1f7; --dim:#9aa3b2;
    --line:#262c3a; --accent:#7c8cff; --accent2:#ff79c6; --cyan:#67e8f9;
  }
  *{box-sizing:border-box}
  html,body{margin:0; height:100%}
  body{ background:radial-gradient(1100px 540px at 70% -10%, #1a1f3a55, transparent), var(--bg);
        color:var(--ink); font:16px/1.65 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
        min-height:100vh; display:flex; flex-direction:column; }
  a{color:var(--accent); text-decoration:none}
  a:hover{text-decoration:underline}
  .wrap{ max-width:1120px; margin:0 auto; padding:1.4rem 1.2rem; flex:1; display:flex; flex-direction:column; width:100%; }

  header{ display:flex; align-items:center; gap:.5rem; }
  .logo{ font-weight:800; letter-spacing:-.02em; font-size:1.25rem; }
  .logo .nano{ background:linear-gradient(90deg,var(--cyan),var(--accent) 70%); -webkit-background-clip:text; background-clip:text;
        color:transparent; font-weight:900; filter:drop-shadow(0 0 9px #7c8cff77); }
  .spacer{flex:1}
  .ghost{ font:inherit; font-size:.85rem; color:var(--dim); border:1px solid var(--line); border-radius:.55rem; padding:.35rem .7rem; }
  .ghost:hover{ border-color:#3a425a; color:var(--ink); text-decoration:none }

  main{ flex:1; padding:2.4rem 0; }
  h1{ font-size:clamp(1.8rem, 5vw, 2.6rem); line-height:1.08; letter-spacing:-.03em; margin:0 0 .4rem; font-weight:850; }
  h1 .grad{ background:linear-gradient(90deg,var(--cyan),var(--accent) 55%,var(--accent2)); -webkit-background-clip:text; background-clip:text; color:transparent; }
  .sub{ color:var(--dim); font-size:.95rem; margin:0 0 .8rem; max-width:720px; }
  .feedrow{ display:flex; flex-wrap:wrap; gap:.45rem; margin:0 0 1rem; max-width:720px; }
  .feedrow a{ display:inline-flex; align-items:center; min-height:44px; font-size:.85rem; border:1px solid var(--line);
              padding:.32rem .7rem; border-radius:2rem; background:var(--panel2); color:var(--ink); }
  .sub a,.fn-intro a,.log li a:not(.clip),footer a{ text-decoration:underline; text-underline-offset:.15em }
  .fieldnotes:focus-visible{ outline:2px solid var(--accent); outline-offset:3px }
  .feedrow a:hover{ border-color:#3a425a; text-decoration:none }

  /* Changelog column keeps the original 720px measure. Field notes sit in the
     other column, starting on the same row, so no day is pushed down. */
  .news{ display:grid; grid-template-columns:minmax(0,720px) minmax(240px,320px); column-gap:2rem; align-items:start; justify-content:space-between; }
  .log{ min-width:0; }
  .fieldnotes{ position:sticky; top:1rem; max-height:calc(100vh - 2rem); overflow:auto; scrollbar-width:thin;
               padding-bottom:.4rem; }
  section{ border-top:1px solid var(--line); padding:1.6rem 0 .4rem; }
  section:first-of-type{ border-top:none; padding-top:0; }
  .fieldnotes h2{ font-size:1rem; margin:0 0 .45rem; }
  .fn-intro{ color:var(--dim); font-size:.8rem; line-height:1.45; margin:0 0 .75rem; }
  .fn-grid{ display:flex; flex-direction:column; gap:.55rem; }
  a.fn-card{ display:grid; grid-template-columns:4rem minmax(0,1fr); gap:.4rem .6rem; align-items:center; min-width:0;
             background:var(--panel); border:1px solid var(--line); border-radius:.75rem; overflow-wrap:anywhere;
             color:inherit; text-decoration:none; padding:.72rem; }
  .fn-card > *{ grid-column:1/-1 }
  a.fn-card:hover{ border-color:#3a425a; text-decoration:none; }
  a.fn-card:focus-visible{ outline:2px solid var(--accent); outline-offset:2px; }
  .fn-shot{ grid-column:1; width:4rem; height:3rem; border-radius:.4rem; overflow:hidden; background:#0e1218; }
  .fn-shot img{ display:block; width:100%; height:100%; object-fit:cover; }
  .fn-meta{ display:flex; flex-wrap:wrap; justify-content:space-between; align-items:center; gap:.35rem; }
  .fn-chip{ min-width:0; color:var(--cyan); font-size:.78rem; line-height:1.35; }
  .fn-meta time{ font-size:.76rem; color:var(--dim); }
  .fn-card h3{ font-size:.92rem; line-height:1.35; margin:0; font-weight:700; color:var(--ink); }
  .fn-shot + h3{ grid-column:2 }
  .fn-card p{ margin:0; color:var(--dim); font-size:.85rem; line-height:1.45; }
  .fn-read{ color:var(--nano-color-accent-ink,#a9b6ff); font-size:.82rem; text-decoration:underline; }
  .fn-cta{ display:flex; flex-direction:column; align-items:flex-start; gap:.4rem; margin:.85rem 0 0; }
  a.cta{ display:inline-block; background:linear-gradient(90deg,var(--cyan),var(--accent) 55%,var(--accent2)); color:#081018;
         font-weight:750; font-size:.78rem; padding:.42rem .7rem; border-radius:.6rem; text-decoration:none; }
  a.cta:hover{ text-decoration:none; filter:brightness(1.06); }
  .fn-count{ color:var(--dim); font-size:.75rem; }
  .guides{ margin-top:1rem; padding-top:.75rem; border-top:1px solid var(--line); }
  .guides h3{ margin:0 0 .4rem; font-size:.85rem; letter-spacing:-.01em; font-weight:750; }
  .guides h3 span{ color:var(--dim); font-weight:550; font-size:.72rem; margin-left:.3rem; }
  .guides ul{ list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.22rem; }
  .guides li{ margin:0; min-width:0; }
  .guides li a{ color:var(--dim); font-size:.75rem; }
  .guides li a:hover{ color:var(--accent); }
  a.guides-all{ display:inline-block; margin-top:.55rem; font-size:.75rem; font-weight:700; }
  @media (max-width:900px){
    .wrap{ max-width:760px; }
    .sub, .feedrow{ max-width:none; }
    .news{ display:block; }
    .fieldnotes{ position:static; max-height:none; overflow:visible; margin-top:1.75rem; padding-top:1.1rem; border-top:1px solid var(--line); }
  }
  h2{ font-size:1.15rem; letter-spacing:-.01em; margin:0 0 .7rem; font-weight:800; scroll-margin-top:1rem; }
  h2 a{ color:var(--ink); }
  h2 a:hover{ color:var(--accent); text-decoration:none }
  ul{ margin:0 0 1rem; padding-left:1.2rem; }
  li{ margin:.45rem 0; color:#cdd3df; scroll-margin-top:1rem; }
  .log li{ overflow-wrap:anywhere }
  .log .note-links{ display:flex; flex-wrap:wrap; gap:0 1.1rem }
  .note-links a,.log summary{ padding:.6rem 0; font-size:.9rem }
  .log summary{ cursor:pointer }
  .log details{ font-size:.9rem; color:var(--dim) }
  .log details[open]{ margin-bottom:.65rem }
  .workflow-link{ display:block; max-width:100%; margin-top:.3rem; font-size:.85rem }
  li:target{ color:var(--ink); }
  a.clip{ display:block; position:relative; width:min(100%,320px); margin:.5rem 0 .2rem; border:1px solid var(--line);
          border-radius:.55rem; overflow:hidden; line-height:0; background:#000; }
  a.clip:hover{ border-color:var(--accent); }
  a.clip img{ display:block; width:100%; height:auto; }
  a.clip::after{ content:"▶"; position:absolute; left:50%; top:50%; transform:translate(-50%,-50%); width:2.6rem; height:2.6rem;
          border-radius:50%; background:#0b0d12cc; border:1px solid #3a425a; color:var(--ink); font-size:1rem; line-height:2.6rem;
          text-align:center; }
  a.clip:hover::after{ border-color:var(--accent); }

  footer{ border-top:1px solid var(--line); color:var(--dim); font-size:.82rem; padding:1.1rem 0 .3rem;
          display:flex; gap:.4rem 1rem; flex-wrap:wrap; align-items:center; }
  footer .spacer{flex:1}
</style>
<link rel="stylesheet" href="/brand/nanoodle-v1.0.0/public-pages.css" />
</head>
<body>
<div class="wrap">

  <header>
    <a class="logo" href="/"><span><span class="nano">nano</span>odle</span></a>
    <div class="spacer"></div>
    <a class="ghost" href="/editor">Open editor →</a>
  </header>

  <main>
    <h1>Change<span class="grad">log</span></h1>
    <p class="sub">Read the latest changes or open a workflow guide to try an experiment. Last updated ${humanDate(newestDate)}.</p>
    <nav class="feedrow" aria-label="Changelog links">
      <a href="#fieldnotes">Field notes</a>
      <a href="/guide/examples/">Example guides</a>
      <a href="/feed.xml" type="application/atom+xml">Atom feed</a>
      <a href="https://github.com/nanoodlecom/nanoodle" target="_blank" rel="noopener">Source on GitHub</a>
    </nav>
    <p class="sub">Open <strong>Updates</strong> in the editor for announcements in <a href="/es/">Español</a>, <a href="/fr/">Français</a>, <a href="/de/">Deutsch</a>, <a href="/pt/">Português</a> or <a href="/ja/">日本語</a>.</p>

    <div class="news">
      <div class="log">
${sections}
      </div>
${fieldNotesHtml()}
    </div>
  </main>

  <footer>
    <span>Made with <a href="https://nano-gpt.com/r/mgzwtqjw" target="_blank" rel="noopener">NanoGPT</a></span>
    <a href="/guide/local-edits">Free local edits</a>
    <div class="spacer"></div>
    <a href="/feed.xml">Atom feed</a>
    <a href="https://github.com/nanoodlecom/nanoodle" target="_blank" rel="noopener">GitHub</a>
    <a href="/legal">Legal</a>
    <a href="/">Home</a>
  </footer>

</div>
</body>
</html>
`;

// ---------------------------------------------------------------------------
// feed.xml (Atom, RFC 4287)
// ---------------------------------------------------------------------------
// Dates in updates.json are day-granular; Atom wants RFC3339 instants, so every
// entry is stamped at UTC midnight of its date — stable across regenerations.
const rfc3339 = (isoDate) => `${isoDate}T00:00:00Z`;

// Stable Atom ids use the tag: URI scheme (RFC 4151): the domain + the entry's
// own date as the taggingdate, so the id never changes once published.
const tagId = (e) => `tag:nanoodle.com,${e.date}:changelog/${e.slug}`;

function feedContent(e) {
  if (e.note) return [linkifyHtml(e.text, e.note), trailerHtml(e), noteGuide(e.note, SITE), workflowHtml(e)].filter(Boolean).join(" ");
  if (safeUrl(e.workflow)) return escHtml(e.text) + " " + workflowHtml(e);
  return e.text;
}

const feedEntries = sorted
  .map(
    (e) => `  <entry>
    <id>${tagId(e)}</id>
    <title type="text">${escXml(e.note?.title || e.text)}</title>
    <link rel="alternate" type="text/html" href="${SITE}/changelog#u-${e.slug}"/>
    <updated>${rfc3339(e.date)}</updated>
    <content type="${e.note || safeUrl(e.workflow) ? "html" : "text"}">${escXml(feedContent(e))}</content>
  </entry>`
  )
  .join("\n");

const feed = `<?xml version="1.0" encoding="utf-8"?>
<!-- GENERATED FILE - do not edit by hand. Source: updates.json via scripts/gen-changelog.mjs -->
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${SITE}/changelog</id>
  <title>nanoodle changelog</title>
  <subtitle>Updates from nanoodle - wire AI models into workflows in your browser, then turn one into a shareable app. No server, no accounts, no analytics.</subtitle>
  <link rel="self" type="application/atom+xml" href="${SITE}/feed.xml"/>
  <link rel="alternate" type="text/html" href="${SITE}/changelog"/>
  <updated>${rfc3339(newestDate)}</updated>
  <author><name>nanoodle</name><uri>${SITE}/</uri></author>
  <icon>${SITE}/icon-192.png</icon>
  <logo>${SITE}/og-card.png</logo>
${feedEntries}
</feed>
`;

// ---------------------------------------------------------------------------
// Well-formedness gate for the feed: a tiny stack parser (node has no built-in
// DOM). Catches unbalanced tags, unquoted attributes, raw & / < in text — the
// failure modes an escaping bug here would actually produce. Not a full XML
// parser; it doesn't need to be (we control the vocabulary).
// ---------------------------------------------------------------------------
function assertWellFormedXml(xml, label) {
  let s = xml;
  if (s.startsWith("﻿")) s = s.slice(1);
  s = s.replace(/^<\?xml[^?]*\?>\s*/, "");
  s = s.replace(/<!--[\s\S]*?-->/g, ""); // comments (generator emits none nested)
  const stack = [];
  const re = /<[^>]*>|[^<]+/g;
  let m;
  const bad = (why) => { throw new Error(`${label} is not well-formed XML: ${why}`); };
  while ((m = re.exec(s))) {
    const tok = m[0];
    if (tok[0] !== "<") {
      // text node: only entity-escaped & allowed, no stray <
      const t = tok.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, "");
      if (t.includes("&")) bad(`raw '&' in text near ${JSON.stringify(tok.slice(0, 60))}`);
      continue;
    }
    if (!tok.endsWith(">")) bad(`unterminated tag ${JSON.stringify(tok.slice(0, 60))}`);
    if (tok.startsWith("</")) {
      const name = tok.slice(2, -1).trim();
      const open = stack.pop();
      if (open !== name) bad(`</${name}> closes <${open}>`);
    } else {
      const inner = tok.slice(1, tok.endsWith("/>") ? -2 : -1);
      const name = (inner.match(/^[A-Za-z_][\w:.-]*/) || [])[0];
      if (!name) bad(`bad tag ${JSON.stringify(tok.slice(0, 60))}`);
      // attributes must be name="quoted" pairs
      const attrs = inner.slice(name.length);
      if (!/^(\s+[A-Za-z_][\w:.-]*="[^"<]*")*\s*$/.test(attrs))
        bad(`malformed attributes in <${name}${attrs.slice(0, 60)}>`);
      if (!tok.endsWith("/>")) stack.push(name);
    }
  }
  if (stack.length) bad(`unclosed <${stack.join("> <")}>`);
}
assertWellFormedXml(feed, "feed.xml");

// Sanity: every id unique (Atom hard requirement).
const ids = sorted.map(tagId);
if (new Set(ids).size !== ids.length) {
  console.error("✗ gen-changelog: duplicate Atom entry ids");
  process.exit(1);
}

function firstDiff(have, want, label) {
  const a = have.split("\n"), b = want.split("\n");
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) {
      return `  ${label}: first difference at line ${i + 1}\n` +
             `    on disk:   ${a[i] === undefined ? "<end of file>" : JSON.stringify(a[i].slice(0, 160))}\n` +
             `    generated: ${b[i] === undefined ? "<end of file>" : JSON.stringify(b[i].slice(0, 160))}`;
    }
  }
  return `  ${label}: files are identical`;
}

if (CHECK) {
  const haveHtml = existsSync(HTML_PATH) ? readFileSync(HTML_PATH, "utf8") : "";
  const haveFeed = existsSync(FEED_PATH) ? readFileSync(FEED_PATH, "utf8") : "";
  const htmlOk = haveHtml === html;
  const feedOk = haveFeed === feed;
  if (htmlOk && feedOk) {
    console.log(`✓ gen-changelog: changelog.html + feed.xml match updates.json + articles.json (updated ${newestDate}, ${articles.length} field notes, ${guides.length} guides)`);
    process.exit(0);
  }
  console.error("✗ gen-changelog: changelog.html / feed.xml are stale vs updates.json + articles.json + the guide sitemap.");
  console.error("  Regenerate with:  node scripts/gen-changelog.mjs");
  if (!htmlOk) console.error(firstDiff(haveHtml, html, "changelog.html"));
  if (!feedOk) console.error(firstDiff(haveFeed, feed, "feed.xml"));
  process.exit(1);
}

writeFileSync(HTML_PATH, html);
writeFileSync(FEED_PATH, feed);
console.log(`✓ gen-changelog: wrote changelog.html (${byDate.length} days, ${articles.length} field notes, ${guides.length} guides) + feed.xml (${sorted.length} entries, well-formed, updated ${newestDate})`);
