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
import { archivedGallery, archiveBySlug as archived, briefs, galleryStarters } from "./lib/workflow-catalog.mjs";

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
  "character-sprites", "storyboard-relay", "tiny-world-film", "sketch-to-svg",
  "creator-ad", "one-prompt-looping-gif", "radio-play",
  "add-snow-to-a-clip", "bilingual-tea-poster", "stitched-holiday-cards", "build-a-3d-game",
  "idea-to-playable-game", "day-to-night", "same-shot-three-looks",
  "blockout-to-shot", "idea-to-3d-model", "photo-to-video",
  "edit-with-references", "one-photo-whole-campaign", "photo-to-game-ready-mesh", "mesh-diet",
  "photo-to-editable-layers", "slice-3d", "restore-the-photo",
];
const guideSlugs = ["iron-verdict", ...savedSlugs];
const ratings = JSON.parse(read("scripts/evidence/2026-12-27/ratings.json"));
const utility = JSON.parse(read("scripts/evidence/2026-12-27/utility/reviews.json"));
const slugs = rows => rows.map(r => r.slug);
check(ratings.length === 44 && utility.length === 32 && sameSet(slugs(utility), slugs(ratings.filter(r => !r.retired))),
  "the utility review must cover every example left after the first review");
check(sameSet(slugs(utility.filter(r => !r.retired)), savedSlugs), "the guide list disagrees with the utility review");
const retired = [...ratings, ...utility].filter(r => r.retired);
check(archived.size === archivedGallery.length && sameSet([...archived.keys()], ["story-to-shot", ...retired.map(r => r.slug)]), "check the saved guide before changing archived links");
for (const { slug, reason } of retired) check(archived.get(slug).reason === reason, slug + " retirement reason changed");

for (const script of ["sync-gallery-samples.mjs", "sync-guide-examples.mjs"]) {
  execFileSync(process.execPath, [join(ROOT, "scripts", script), "--check"], { stdio: "inherit" });
}

const samples = JSON.parse(read("examples/gallery/samples.json"));
const reruns = JSON.parse(read("examples/gallery/reruns.json"));
const previous = JSON.parse(read("scripts/fixtures/previous-gallery.json"));
const galleryPage = read("examples/gallery/index.html");
check(sameSet(Object.keys(reruns), [
  "image-model-arena", "grok-heygen-minimax-video-arena", "same-shot-three-looks", "photo-to-video",
  "add-snow-to-a-clip", "blockout-to-shot", "one-photo-whole-campaign", "one-prompt-looping-gif",
]), "keep both the original and current captures for all eight reruns");
check(sameSet(slugs(galleryStarters), [
  "add-snow-to-a-clip", "bilingual-tea-poster", "creator-ad", "day-to-night", "mesh-diet",
  "photo-to-game-ready-mesh", "photo-to-video", "radio-play", "sketch-to-svg", "tiny-world-film",
]), "expected the ten practical starters");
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

function checkExtraWorkflow(html, path, label) {
  const links = [...html.matchAll(/href="https:\/\/nanoodle\.com\/#g=([\w-]+)"/g)];
  check(links.length === 1, label + " needs one Open link");
  const bytes = gunzipSync(Buffer.from(links[0][1], "base64url"));
  check(bytes.equals(localAsset(path)) && html.includes(`href="/examples/gallery/${path}" download`),
    label + " must open the same workflow it offers for download");
  graphIsPortable(JSON.parse(bytes), label);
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
      const starter = route === "/guide/last-crossing" && ["/demo-sample.mp4", "/demo-narration.mp3"].includes(url.pathname);
      check((starter || url.pathname.startsWith("/examples/gallery/")) && statSync(file).size <= 16 * 1024 * 1024, route + " has an unsupported recording");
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
const crossing = read("guide/last-crossing.html");
checkPageLinks(crossing, "/guide/last-crossing");
check(read("guide/index.html").includes('href="/guide/last-crossing"'), "guide must link the recorded starter");
const capture = JSON.parse(read("scripts/evidence/2026-12-30/last-crossing.json"));
for (const [id, step] of Object.entries(capture.steps)) {
  if (step.asset) {
    const attr = step.asset === "demo-sample.jpg" ? "poster" : "src";
    check(crossing.includes(`${attr}="/${step.asset}"`), "missing starter recording " + step.asset);
  } else {
    const name = { n3:"description", n4:"transcript" }[id];
    const text = crossing.match(new RegExp(`id="${name}">([^<]+)<`))?.[1];
    check(text && createHash("sha256").update(decode(text)).digest("hex") === step.captureSha256,
      "the guide's " + name + " must match the recording");
  }
}
const speech = capture.voiceEstimate;
const estimate = capture.reportedUsd + speech.characters * speech.usdPerThousand / 1000;
check(crossing.includes("$" + estimate.toFixed(2)) && crossing.includes('href="/noodle-graph.json" download'),
  "link the starter and show the price of the original run");
const crop = graphFromPage(crossing, "ferry cover");
check(crop.bytes.equals(readFileSync(join(ROOT, "guide/crossing-cover.json"))) &&
  crossing.includes('href="/guide/crossing-cover.json" download'), "open and download the same crop workflow");
const print = crop.graph.nodes.find(n => n.id === "print");
check(print?.type === "upload" && print.fields.url === "https://nanoodle.com/demo-sample.jpg" &&
  crop.graph.nodes.every(n => ["comment", "upload", "resize"].includes(n.type)),
  "crop the saved print without any paid steps");
for (const [id, width, height] of [["cover", 640, 640], ["press", 840, 630]]) {
  const node = crop.graph.nodes.find(n => n.id === id);
  check(node?.type === "resize" && node.fields.mode === "fill" && node.fields.width === width &&
    node.fields.height === height && (node.fields.focusX ?? 50) === 50 &&
    crop.graph.links.some(l => l.from.node === print.id && l.from.port === "image" &&
      l.to.node === id && l.to.port === "image"), "start " + id + " with a centered crop of the print");
}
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
  const starter = galleryStarters.find(s => s.slug === sample.slug);
  const sections = [...page.matchAll(/<aside\b[^>]*id="starter"[^>]*>([\s\S]*?)<\/aside>/g)];
  check(sections.length === (starter ? 1 : 0), sample.slug + " starter missing or unexpected");
  if (starter) {
    const { graph, copy } = starter;
    const first = graph.nodes.find(n => n.id === copy.first)?.name;
    const section = sections[0][1];
    const note = briefs[sample.slug] ? "The recorded run below used a different brief." : "The saved result below came from the full workflow.";
    check(!archive && sections[0].index < page.indexOf('id="result"') && section.includes(note), sample.slug + " distinguish the shortcut from the saved run");
    for (const { src, name } of starter.inputs)
      check(section.includes(`href="/examples/gallery/${src}" download`) && section.includes(esc(name)), sample.slug + " missing starter reference");
    for (const value of [copy.title, copy.task, first, copy.edit, copy.check])
      check(value && section.includes(esc(value)), sample.slug + " starter instructions drifted");
    checkExtraWorkflow(section, sample.slug + "/starter.json", sample.slug + " starter");
  }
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
    // The first poster comparison shipped without a run.json or per-image
    // hashes. Keep the original sample intact and pin those files separately.
    if (sample.slug === "image-model-arena") {
      check(createHash("sha256").update(bytes).digest("hex") === archive.originalOutputSha256[output.src],
        "archived poster changed: " + output.src);
    }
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
  const { bytes } = graphFromPage(page, sample.slug);
  const graph = JSON.parse(workflowBytes);
  const brief = briefs[sample.slug];
  if (brief) {
    const [intro, run] = page.split('id="result">');
    check(bytes.equals(localAsset(brief.workflow)) && intro.includes('href="/examples/gallery/' + brief.workflow + '" download'),
      sample.slug + " brief share and download disagree");
    checkExtraWorkflow(run.split('id="previous">')[0].split('<details class="alternate"')[0], sample.workflow, sample.slug + " recorded version");
    for (const n of JSON.parse(bytes).nodes.filter(n => n.type === "text"))
      check(intro.includes(esc(n.fields.text)) && galleryPage.includes(esc(n.fields.text)), sample.slug + " missing prompt " + n.name);
    check(intro.includes(`<summary>Saved result · ${esc(brief.recordedCard.title)}</summary>`) &&
      run.includes(esc(brief.recordedCard.task)) && !intro.includes("Reported saved run:"),
      sample.slug + " must keep the recorded price with its original brief");
  } else check(bytes.equals(workflowBytes), sample.slug + " share link differs from Download workflow");
  check(page.includes(`href="/examples/gallery/${sample.slug}/graph.json"`), sample.slug + " must retain its original sampled graph");
  if (archive) {
    // Old links can expose a single fallback anchor with scripting disabled.
    // They must not turn into a sample, a directory result or a guide card.
    const fallback = `<a class="archive-link" id="${sample.slug}" href="${route}#result">`;
    check(galleryPage.includes(fallback) && !galleryPage.replace(fallback, "").includes(`id="${sample.slug}"`) &&
      !galleryPage.includes(`href="#${sample.slug}"`) && !hub.includes(`href="${route}"`),
      sample.slug + " must only appear at its archived bookmark");
    check(page.includes('<meta name="robots" content="noindex"') && page.includes('id="result"') &&
      page.includes("Archived example") && page.includes(esc(archive.reason)) && !page.includes('/examples/gallery/#' + sample.slug),
      sample.slug + " must show the saved result without linking back to the redirect");
    const { slug, label } = archive.tryNext;
    const suggestion = `<a href="/examples/gallery/#${esc(slug)}">${esc(label)}</a>`;
    check(savedSlugs.includes(slug) && page.slice(page.indexOf('id="result"')).includes(suggestion),
      sample.slug + " needs a link from the saved result to a listed example");
    // These early captures shipped without a standalone run record.
    const run = sample.slug + "/run.json";
    const standalone = ["talking-avatar", "neon-shrine-duel", "image-model-arena"].includes(sample.slug);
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
    const [current, earlier] = page.split('id="previous">');
    const old = previous[sample.slug];
    if (archive) {
      check(current.endsWith('<details class="run-note" open ') && earlier.includes(esc(old.card.title)),
        sample.slug + " earlier bookmarks must land on an expanded result with the old title");
      // Each recorded clip can have its own nested transcript disclosure.
      checkExtraWorkflow(earlier, old.workflow, sample.slug + " earlier version");
      check(createHash("sha256").update(localAsset(old.workflow)).digest("hex") === old.sha256,
        sample.slug + " earlier workflow changed");
    }
    for (const output of sample.outputs) check(earlier.includes("/examples/gallery/" + esc(output.src)),
      sample.slug + " lost an earlier output " + output.src);
    for (const input of sample.inputs) if (input.text) check(earlier.includes(esc(input.text)),
      sample.slug + " lost an earlier prompt " + input.label);
    const listed = path => galleryPage.includes(esc(path)) === !archive;
    localAsset(rerun.preview);
    if (rerun.outputs.length === 1) {
      const result = page.split('id="result">')[1]?.split('id="previous">')[0];
      check(result?.includes('<div class="media">'), sample.slug + " must use the full width for a single result");
    }
    for (const output of rerun.outputs) {
      check(createHash("sha256").update(localAsset(output.src)).digest("hex") === output.sha256, "changed " + output.src);
      check(current.includes('/examples/gallery/' + esc(output.src)) && listed(output.src), "wrong result placement for " + output.src);
    }
    const uploads = graph.nodes.filter(n => n.type === "upload");
    check(uploads.length === Object.keys(rerun.uploads || {}).length, sample.slug + " saved photo count changed");
    for (const node of uploads) {
      const file = rerun.uploads[node.id];
      check(file && createHash("sha256").update(localAsset(file.src)).digest("hex") === file.sha256, sample.slug + " changed source photo");
      check(page.includes('/examples/gallery/' + esc(file.src)) && listed(file.src), "wrong photo placement for " + file.src);
      check(!sample.inputs.some(i => i.src === file.src), sample.slug + " reused an earlier upload without review");
    }
    for (const view of archive ? [page] : [page, galleryPage]) {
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

// The instructions below are measurements of these files, not defaults for a new run.
const layers = read("guide/examples/photo-to-editable-layers.html");
const positions = JSON.parse(localAsset("photo-to-editable-layers/layers.json"));
const [x, y, right, bottom] = positions.find(row => row.name === "statue pedestal").bounding_box.absolute;
check(layers.includes('href="/examples/gallery/photo-to-editable-layers/layers.json" download') &&
  layers.includes(`${right - x} × ${bottom - y}`) && layers.includes(`x = ${x}, y = ${y}`), "check the pedestal size and position");
const sprites = read("guide/examples/character-sprites.html");
check(createHash("sha256").update(localAsset("character-sprites/Rig_parts.webp")).digest("hex") ===
  "0bd3ca8e1c08e46252128be550f9fbc7a4fe281d81616da78e719b7a3d0a8536" &&
  sprites.includes("x = 800") && sprites.includes("y = 930"), "check both cuts against the sheet’s magenta gaps");
const game = read("guide/examples/build-a-3d-game.html");
for (const [model, clips] of [["knight", ["idle", "walk", "attack", "cheer"]], ["windmill", ["turn"]]]) {
  const file = "build-a-3d-game/" + model + ".glb";
  const glb = localAsset(file);
  const doc = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
  check(game.includes(`href="/examples/gallery/${file}" download>Download ${model} GLB</a>`) &&
    sameSet(doc.animations.map(a => a.name), clips), "check the " + model + " download and clip names");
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
