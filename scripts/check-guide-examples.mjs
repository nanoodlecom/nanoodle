#!/usr/bin/env node
// Keep the small example catalog honest: generated pages, reachable results,
// current share graphs, local assets and no credentials or tracking requests.
// Offline; no model calls.
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import vm from "node:vm";
import { archivedGallery, archiveBySlug as archived } from "./lib/workflow-catalog.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const GALLERY = join(ROOT, "examples", "gallery");
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const fail = (message) => { throw new Error("check-guide-examples: " + message); };
const check = (condition, message) => { if (!condition) fail(message); };
const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));
const decode = (value) => value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const sameSet = (actual, expected) => actual.length === expected.length
  && new Set(actual).size === actual.length && actual.every((value) => expected.includes(value));
const savedSlugs = [
  "character-sprites", "storyboard-relay", "tiny-world-film", "image-model-arena",
  "grok-heygen-minimax-video-arena", "carve-a-pumpkin", "composer-watches-your-film", "sketch-to-svg",
  "creator-ad", "one-prompt-looping-gif", "swap-the-character", "radio-play",
  "add-snow-to-a-clip", "bilingual-tea-poster", "stitched-holiday-cards", "build-a-3d-game",
  "idea-to-playable-game", "day-to-night", "mix-the-references", "same-shot-three-looks",
  "blockout-to-shot", "idea-to-3d-model", "photo-to-video", "subject-anywhere",
  "edit-with-references", "one-photo-whole-campaign", "photo-to-game-ready-mesh", "mesh-diet",
  "talking-photo", "photo-to-editable-layers", "slice-3d", "restore-the-photo",
];
const guideSlugs = ["iron-verdict", ...savedSlugs];
const retired = JSON.parse(read("scripts/evidence/2026-12-27/ratings.json")).filter(r => r.retired);
check(archived.size === archivedGallery.length && sameSet([...archived.keys()], ["story-to-shot", ...retired.map(r => r.slug)]), "check the saved guide before changing archived links");

for (const script of ["sync-gallery-samples.mjs", "sync-guide-examples.mjs"]) {
  execFileSync(process.execPath, [join(ROOT, "scripts", script), "--check"], { stdio: "inherit" });
}

const samples = JSON.parse(read("examples/gallery/samples.json"));
const reruns = JSON.parse(read("examples/gallery/reruns.json"));
const galleryPage = read("examples/gallery/index.html");
for (const slug of Object.keys(reruns)) check(savedSlugs.includes(slug), slug + " is an unknown rerun");
check(sameSet(samples.map((sample) => sample.slug), savedSlugs), "expected the approved saved gallery runs plus the separate playable Iron Verdict guide");
check(sameSet(readdirSync(join(ROOT, "guide/examples")).filter((name) => name.endsWith(".html")),
  ["index.html", ...[...guideSlugs, ...archived.keys()].map((slug) => slug + ".html")]), "unexpected or missing generated guide page");

const index = read("index.html");
const examplesSource = index.match(/const EXAMPLES = \[[\s\S]*?\n\];/)?.[0];
check(examplesSource, "homepage EXAMPLES array is missing");
const examples = vm.runInNewContext(examplesSource + "\nEXAMPLES;", {}, { timeout: 1000 });
const localOnly = new Set([...(index.match(/const LOCAL_ONLY_EXAMPLE_SLUGS = new Set\(\[([^\]]*)\]\)/)?.[1].matchAll(/"([^"]+)"/g) || [])].map(m => m[1]));
const curatedExamples = examples.filter((example) => !localOnly.has(example.slug));
check(sameSet(curatedExamples.map((example) => example.slug), savedSlugs), "homepage EXAMPLES curated shelf must match the approved saved gallery workflows");
for (const slug of localOnly) check(examples.some((e) => e.slug === slug), `teaching slug ${slug} missing from EXAMPLES`);

const hub = read("guide/examples/index.html");
const cards = [...hub.matchAll(/class="howto-card" href="\/guide\/examples\/([^"]+)"/g)].map((match) => match[1]);
check(sameSet(cards, guideSlugs), "hub cards do not match the guide set");
const sitemapPaths = [...read("sitemap.xml").matchAll(/<loc>https:\/\/nanoodle.com(\/guide\/examples\/[^<]*)<\/loc>/g)].map((match) => match[1]);
check(sameSet(sitemapPaths, ["/guide/examples/", ...guideSlugs.map((slug) => "/guide/examples/" + slug)]), "sitemap has missing or retired example URLs");
check(/href="\/guide\/examples\/?"/.test(read("guide/index.html")), "guide index must link the example hub");
check(read("llms.txt").includes("https://nanoodle.com/guide/examples/"), "llms.txt must link the example hub");

function localAsset(file) {
  check(typeof file === "string" && /^[\w/-]+\.[\w]+$/.test(file) && !file.includes(".."), "invalid gallery asset path");
  const path = join(GALLERY, file);
  check(existsSync(path) && statSync(path).isFile() && statSync(path).size > 0, "missing or empty asset: " + file);
  return readFileSync(path);
}

function graphIsPortable(graph, label) {
  check(graph.v === 1 && Array.isArray(graph.nodes) && Array.isArray(graph.links), label + " is not a graph");
  const ids = new Set(graph.nodes.map((node) => node.id));
  check(ids.size === graph.nodes.length, label + " has duplicate node IDs");
  check(graph.links.every((link) => ids.has(link.from?.node) && ids.has(link.to?.node)), label + " has a dangling connection");
  const inspect = (value) => {
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (/^(api[_-]?key|authorization|access[_-]?token|refresh[_-]?token|password|client[_-]?secret)$/i.test(key)) {
        check(child === "" || child === null, label + " contains credentials");
      }
      if (typeof child === "string") check(!/\bsk-nano-[A-Za-z0-9_-]{12,}/.test(child), label + " contains an API key");
      else inspect(child);
    }
  };
  inspect(graph);
}

function graphFromPage(page, label) {
  const links = [...page.matchAll(/<a\b[^>]*class="primary"[^>]*href="(https:\/\/nanoodle.com\/#g=[A-Za-z0-9_-]+)"/g)];
  check(links.length === 1, label + " must have one primary Open workflow share link");
  const bytes = gunzipSync(Buffer.from(links[0][1].split("#g=")[1], "base64url"));
  const graph = JSON.parse(bytes);
  graphIsPortable(graph, label);
  return { bytes, graph };
}

const recordingHash = "sha256-" + createHash("sha256").update(readFileSync(join(GALLERY, "recording.js"))).digest("base64");
const player = `<script defer src="/examples/gallery/recording.js" integrity="${recordingHash}"></script>`;
const policy = read("_headers").split("\n/guide/*\n")[1].split("\n")[0];
const searchHash = "sha256-" + createHash("sha256").update(readFileSync(join(ROOT, "examples/library/search.js"))).digest("base64");
check(policy.includes(`default-src 'none'; script-src '${recordingHash}' '${searchHash}'; connect-src 'self';`), "guide scripts must be restricted to playback and search");
check(read("guide/field-notes/index.html").includes(`<script defer src="/examples/library/search.js" integrity="${searchHash}"></script>`), "field notes need the pinned search control");
check(policy.includes("media-src 'self' data:;"), "guide recordings need native and inline playback");

function checkPageLinks(page, route) {
  const hasMedia = /<(?:audio|video)\b/.test(page);
  check(page.includes(player) === hasMedia, route + " needs the pinned control only for saved recordings");
  const staticContent = page.replace(player, "");
  check(!/<(?:script|iframe|form)\b|\son\w+\s*=|\sping\s*=/i.test(staticContent), route + " must remain a static page without tracking or key collection");
  check(!/<style\b|\sstyle\s*=/i.test(page), route + " contains styles blocked by the site security policy");
  for (const match of page.matchAll(/\b(href|src|poster)="([^"]+)"/g)) {
    const [, attr, raw] = match;
    const url = new URL(decode(raw), "https://nanoodle.com" + route);
    check(!["javascript:", "data:"].includes(url.protocol), route + " contains an executable URL");
    if (attr !== "href") check(url.origin === "https://nanoodle.com", route + " loads remote media");
    if (url.origin !== "https://nanoodle.com") continue;
    const target = resolve(ROOT, "." + decodeURIComponent(url.pathname));
    check(target === ROOT || target.startsWith(ROOT + "/"), route + " links outside the site");
    const candidates = [target, target + ".html", join(target, "index.html")];
    const file = candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
    check(file, route + " has a broken local link: " + url.pathname);
    if (attr === "src" && /\.(mp4|mp3)$/.test(url.pathname)) {
      check(url.pathname.startsWith("/examples/gallery/") && statSync(file).size <= 16 * 1024 * 1024, route + " has an unsupported recording");
    }
    if (url.pathname === "/examples/gallery/" && url.hash) {
      check(readFileSync(file, "utf8").includes(`id="${decodeURIComponent(url.hash.slice(1))}"`), route + " links a missing gallery result");
    }
  }
}

checkPageLinks(hub, "/guide/examples/");
checkPageLinks(read("guide/index.html"), "/guide/");
checkPageLinks(read("guide/run-headless.html"), "/guide/run-headless");
checkPageLinks(read("guide/local-edits.html"), "/guide/local-edits");
const drawing = read("guide/check-a-drawing.html");
checkPageLinks(drawing, "/guide/check-a-drawing");
check(read("guide/index.html").includes('href="/guide/check-a-drawing"'), "guide must link the drawing exercise");
const historical = JSON.parse(read("scripts/fixtures/previous-library.json"));
for (const [slug, name, anchor] of [["bst-check", "tree", "#L18"], ["dijkstra-check", "map", ""]]) {
  const graph = JSON.parse(read("examples/library/" + slug + ".json"));
  const saved = historical[slug];
  graphIsPortable(graph, "archived " + name);
  check(saved?.archived && createHash("sha256").update(JSON.stringify(graph)).digest("hex") === saved.digest,
    "the drawing exercise needs the archived " + name);
  check(drawing.includes(`href="/#library=${slug}">Open the archived ${name} workflow</a>`) &&
    drawing.includes(`href="https://github.com/nanoodlecom/awesome-noodles/blob/${saved.recipeRef}/graphs/${slug}.NOTE.txt${anchor}"`),
    "identify the archived " + name + " and link the original drawing");
}
for (const sample of [...samples, ...archivedGallery.map(row => row.sample)]) {
  const page = read(`guide/examples/${sample.slug}.html`);
  const route = "/guide/examples/" + sample.slug;
  checkPageLinks(page, route);
  check(page.includes(`<link rel="canonical" href="https://nanoodle.com${route}"`), sample.slug + " has the wrong canonical URL");
  check(page.includes('class="input-list"') && page.includes("Make it yours"), sample.slug + " needs run instructions");
  check(page.includes("NanoGPT key") && page.includes("Reported saved run:"), sample.slug + " must explain BYO-key and saved costs");
  const archive = archived.get(sample.slug);
  const card = archive?.card ?? examples.find(e => e.slug === sample.slug);
  for (const value of [card.title, card.desc ?? card.task, card.edit, card.check]) {
    check(value && page.includes(esc(value)), sample.slug + " instructions have drifted from the editor");
  }
  if (Object.keys(card.photos || {}).length) check(page.includes("Use sample"), sample.slug + " needs a path to the saved inputs");
  check(page.includes(esc(sample.note)), sample.slug + " omits the saved review note");
  if (sample.workflowNote) check(page.includes(esc(sample.workflowNote)), sample.slug + " omits the difference between current and sampled workflows");
  check(sample.review && !/cover still|not reviewed|pending/i.test(sample.review), sample.slug + " is a placeholder instead of a saved run");
  check(!sample.proof, sample.slug + " must not present detector scores as proof");
  check(Array.isArray(sample.outputs) && sample.outputs.length > 0, sample.slug + " has no saved outputs");
  for (const output of sample.outputs) {
    check(["image", "video", "audio", "text", "game"].includes(output.kind), sample.slug + " has an unknown output type");
    const bytes = localAsset(output.src);
    check(!/NOTE\.txt$/i.test(output.src), sample.slug + " lists a note as an output");
    if (output.kind === "text") check(bytes.toString("utf8").trim() !== sample.note.trim(), sample.slug + " repeats its note as an output");
    check(page.includes('/examples/gallery/' + esc(output.src)), sample.slug + " hides a saved output");
  }
  if (sample.preview) localAsset(sample.preview);
  if (sample.audioReview?.src) localAsset(sample.audioReview.src);
  const graphBytes = localAsset(sample.slug + "/graph.json");
  const workflowBytes = localAsset(sample.workflow);
  check(createHash("sha256").update(graphBytes).digest("hex") === sample.graphSha256, sample.slug + " original graph hash changed");
  check(createHash("sha256").update(workflowBytes).digest("hex") === sample.workflowSha256, sample.slug + " current workflow hash changed");
  graphIsPortable(JSON.parse(graphBytes), sample.slug + " original");
  const { bytes, graph } = graphFromPage(page, sample.slug);
  check(bytes.equals(workflowBytes), sample.slug + " share link differs from Download workflow");
  check(page.includes(`href="/examples/gallery/${sample.slug}/graph.json"`), sample.slug + " must retain its original sampled graph");
  if (archive) {
    check(!galleryPage.includes(`id="${sample.slug}"`) && !hub.includes(`href="${route}"`), sample.slug + " must stay unlisted");
    check(page.includes('<meta name="robots" content="noindex"') && page.includes('id="result"') &&
      page.includes("Archived example") && page.includes(esc(archive.reason)) && !page.includes('/examples/gallery/#' + sample.slug),
      sample.slug + " must show the saved result without linking back to the redirect");
    const { slug, label } = archive.tryNext;
    const suggestion = `<a href="/examples/gallery/#${esc(slug)}">${esc(label)}</a>`;
    check(savedSlugs.includes(slug) && page.slice(page.indexOf('id="result"')).includes(suggestion),
      sample.slug + " needs a link from the saved result to a listed example");
    // The two earliest clips predate run.json. Their prompts, graphs and
    // recording hashes are checked here like every other archived sample.
    const run = sample.slug + "/run.json";
    const standalone = ["talking-avatar", "neon-shrine-duel"].includes(sample.slug);
    if (standalone) check(!archive.runSha256 && !existsSync(join(GALLERY, run)), run + " needs review");
    else check(createHash("sha256").update(localAsset(run)).digest("hex") === archive.runSha256,
      sample.slug + " archived run changed");
  } else {
    check(page.includes(`href="/examples/gallery/#${sample.slug}"`), sample.slug + " must link its saved result");
  }
  const rerun = reruns[sample.slug];
  if (rerun) {
    check(page.includes('id="previous"') && page.includes(esc(rerun.note)), sample.slug + " needs the original and current runs");
    check(sample.workflowSha256 === rerun.workflowSha256 && rerun.outputs.length > 0, sample.slug + " mismatched rerun");
    localAsset(rerun.preview);
    if (rerun.outputs.length === 1) {
      const result = page.split('id="result">')[1]?.split('id="previous">')[0];
      check(result?.includes('<div class="media">'), sample.slug + " must use the full width for a single result");
    }
    for (const output of rerun.outputs) {
      check(createHash("sha256").update(localAsset(output.src)).digest("hex") === output.sha256, "changed " + output.src);
      check(page.includes('/examples/gallery/' + esc(output.src)) && galleryPage.includes(esc(output.src)), "missing " + output.src);
    }
    const uploads = graph.nodes.filter(n => n.type === "upload");
    check(uploads.length === Object.keys(rerun.uploads || {}).length, sample.slug + " saved photo count changed");
    for (const node of uploads) {
      const file = rerun.uploads[node.id];
      check(file && createHash("sha256").update(localAsset(file.src)).digest("hex") === file.sha256, sample.slug + " changed source photo");
      check(page.includes('/examples/gallery/' + esc(file.src)) && galleryPage.includes(esc(file.src)), "missing " + file.src);
      check(!sample.inputs.some(i => i.src === file.src), sample.slug + " reused an earlier upload without review");
    }
    for (const view of [page, galleryPage]) {
      const price = Number(rerun.costUsd.toFixed(5));
      check(view.includes("$" + price) && view.includes(esc(rerun.date)), sample.slug + " hides the rerun date or cost");
      for (const node of graph.nodes) {
        if (node.type === "text") check(view.includes(esc(node.fields.text)), sample.slug + " needs prompt " + node.name);
        if (node.fields?.model) check(view.includes(esc(node.fields.model)), sample.slug + " needs model " + node.fields.model);
      }
    }
  }
  const recorded = rerun ? JSON.parse(graphBytes) : graph;
  for (const input of sample.inputs) {
    if (input.src) {
      localAsset(input.src);
      if (rerun) check(page.split('id="previous">')[1]?.includes('/examples/gallery/' + esc(input.src)),
        sample.slug + " lost the old source photo");
    }
    if (input.text) {
      check(recorded.nodes.some((node) => node.name === input.label && [node.fields?.text, node.fields?.prompt].includes(input.text)), sample.slug + " saved input no longer matches its current workflow");
      check(page.includes(`<em>${esc(input.label)}</em>`), sample.slug + " instructions omit input " + input.label);
    }
  }
}

const iron = read("guide/examples/iron-verdict.html");
checkPageLinks(iron, "/guide/examples/iron-verdict");
// Readers who use the still image count left to right across the second row.
// The same positions must select the same drawings in the interactive viewer.
const atlas = JSON.parse(read("examples/iron-verdict/assets/atlas.json"));
const walk = atlas.animations.walk.frames;
check(Object.keys(atlas.frames).length === 32 && walk.length === 8, "expected 32 poses and eight walking frames");
for (const [i, name] of walk.entries()) {
  const rect = atlas.frames[name]?.frame;
  check(rect?.x === i * 256 && rect.y === 256 && rect.w === 256 && rect.h === 256,
    `walking frame ${i + 1} no longer matches the still image instructions`);
}
const ironUrl = read("scripts/fixtures/iron-verdict-open-url.txt").trim();
check(iron.includes(`href="${ironUrl}"`), "Iron Verdict share link drifted from its fixture");
const { graph: character } = graphFromPage(iron, "character-sprites");
check(character.nodes.some((node) => node.name === "Character"), "character-sprites must open the artwork workflow");
check(iron.includes("Node.js") && iron.includes("ffmpeg") && iron.includes("companion skill"), "Iron Verdict must explain local animation baking");
check(iron.includes('href="https://nanoodle.com/examples/iron-verdict/"') && iron.includes('href="/examples/iron-verdict/iron-verdict.zip"'), "Iron Verdict needs the playable result and downloadable source");
check(iron.includes("selected source images") && iron.includes("separate coding work"), "Iron Verdict must distinguish artwork cost and game coding");

console.log(`✓ check-guide-examples: ${guideSlugs.length} workflows, reachable results and current share graphs; all assets local`);
