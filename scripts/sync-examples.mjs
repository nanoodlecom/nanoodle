#!/usr/bin/env node
// The editor shelf is a selection with saved results, plus teaching
// workflows. The larger community library is fetched one graph at a time.
//   node scripts/sync-examples.mjs                       rebuild the inline cards
//   node scripts/sync-examples.mjs --previews            refresh video stills (FFmpeg)
//   node scripts/sync-examples.mjs --check               offline parity check
//   node scripts/sync-examples.mjs --graphs ../awesome-noodles/graphs [--check]
// The last form explicitly imports (or compares) an upstream snapshot. No
// implicit network access or dependency on a sibling checkout during CI.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { alternateEdits } from "./lib/gallery-editorial.mjs";
import { allSamples, archivedGallery, archiveBySlug, beforeRunning, briefs, displayedSamples as samples,
  galleryStarters, openWorkflow, recordedCards } from "./lib/workflow-catalog.mjs";
import { previousGallery, previousLibrary as previous } from "./lib/earlier-guides.mjs";
import { mcpWorkflows } from "./lib/mcp-workflows.mjs";
import { announced, buildExampleBrowser, workshop, starters, tutorials, libraryInputPhotos } from "./lib/example-browser.mjs";
import { buildRecipes } from "../vendor/next-action/recipe.mjs";
import { gunzipSync, gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const EX = join(ROOT, "examples");
const LIB = join(EX, "library");
const LOCAL_ONLY_EXAMPLE_SLUGS = new Set(["custom-endpoint", "product-shot-to-3d", "toast-flip", "moon-scout", "foxglove"]);
const check = process.argv.includes("--check");
const arg = process.argv.indexOf("--graphs");
const upstream = arg === -1 ? null : resolve(process.argv[arg + 1]);
const read = file => readFileSync(file, "utf8");
const json = file => JSON.parse(read(file));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const validSlug = name => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name);
const files = {};
function sync(file, text) {
  if (existsSync(file) && read(file) === text) return;
  assert(!check, file + " is stale. Run scripts/sync-examples.mjs with the same inputs.");
  files[file] = text;
}

function checkGraph(slug, graph, copy) {
  assert(validSlug(slug) && graph.v === 1 && graph.nodes.length && Array.isArray(graph.links), slug);
  // This article pairs two independent works. Neither uses the other as input.
  if (slug === "call-the-noodles") {
    assert.deepEqual(graph.nodes.filter(n => n.type !== "comment").map(n => n.type), ["music", "image"]);
    assert.equal(graph.links.length, 0);
  } else assert(graph.links.length || graph.nodes.filter(n => n.type !== "comment").length === 1, slug + " has no wires");
  const ids = new Set();
  for (const node of graph.nodes) {
    assert(node.id && !ids.has(node.id), slug + " has duplicate node ids");
    assert(Number.isFinite(node.x) && Number.isFinite(node.y), slug + " has an unplaced node");
    ids.add(node.id);
  }
  for (const l of graph.links) {
    assert(ids.has(l.from.node) && ids.has(l.to.node) && l.from.port && l.to.port, slug + " has a dangling link");
  }
  assert(ids.has(copy.first) && copy.title && copy.task && copy.check, slug + " needs readable instructions");
  const { first, also } = copy;
  if (also) {
    assert(Array.isArray(also) && also.length && new Set([first, ...also]).size === 1 + also.length,
      slug + " needs distinct edit steps");
    for (const id of [first, ...also]) {
      const node = graph.nodes.find(n => n.id === id);
      assert(["text", "upload", "aupload", "vupload"].includes(node?.type) &&
        !graph.links.some(link => link.to.node === id), slug + " edit must use an independent input " + id);
    }
  }
}

function checkStartNote(slug, graph, copy) {
  const note = graph.nodes.find(n => n.type === "comment" && n.name === "Start here");
  assert(note?.fields.text.endsWith(copy.check), slug + " needs the same result check in its card and graph");
}

// Comment copy, layout and a preview of an earlier result can differ. Public
// input names, models, prompts, settings and wires must match in shared tasks.
function behavior(graph) {
  return {
    nodes: graph.nodes.filter(n => n.type !== "comment").map(({ id, type, name, fields }) => {
      const { sample, ...rest } = fields || {};
      return { id, type, name, fields: rest };
    }),
    links: graph.links.map(({ from, to }) => ({ from, to })),
  };
}

// Index the graph itself, independent of JSON indentation and gzip version.
// This lets a downloaded file or portable link get its walkthrough offline.
// Avoid embedding a second copy of every library and article description.
const exampleLinks = {};
function register(graph, record) {
  const key = sha(JSON.stringify(graph));
  const prior = exampleLinks[key];
  if (prior) assert.equal(prior.slug, record.slug, "Ambiguous example " + record.slug);
  if (!prior?.kind) exampleLinks[key] = record;
  return key;
}
function registerGuide(graph, slug, copy, kind) {
  const { title, task, first, also, edit, check, worked } = copy;
  assert(edit?.trim() && ![title, task, check].some(s => /\n/.test(s)), slug + " needs a first edit and three short lines");
  if (kind === "library" && !copy.practice) {
    for (const key of ["observation", "try"]) {
      const value = worked?.[key];
      assert(typeof value === "string" && value.trim() && value.length <= 270 && !/[\r\n]/.test(value),
        slug + " needs a short worked example for " + key);
    }
  } else assert(!worked, slug + " unexpected worked example");
  const step = graph.nodes.find(n => n.id === first);
  const note = graph.nodes.find(n => n.type === "comment" && n.name === "Start here");
  const prefix = kind === "library" ? "Start with " + step.name + ". " : "";
  assert.equal(note?.fields.text, [title, task, prefix + check].join("\n\n"), slug + " Start here note differs from catalog");
  let clips, sampleFields;
  if (copy.practice) {
    assert(kind === "library" && copy.practice.result?.trim(), slug + " needs a sample check");
    sampleFields = Object.fromEntries(graph.nodes.filter(n => n.type !== "comment" && !copy.practice.files[n.id])
      .map(n => [n.id, n.fields]));
    clips = Object.fromEntries(Object.entries(copy.practice.files).map(([id, url]) => {
      const input = graph.nodes.find(n => n.id === id);
      const name = url.split("/").at(-1);
      assert(/^[a-z0-9-]+\.(mp3|mp4)$/.test(name) && input?.type === (name.endsWith(".mp3") ? "aupload" : "vupload"));
      return [id, "examples/practice/" + name];
    }));
  }
  // Carry the published comparison with its exact graph, including file
  // imports and offline workspaces. Never take a URL from a loaded file.
  let article;
  if (kind === "field" && copy.workflowOnly === true) {
    assert(!copy.url && !copy.articleTitle && !copy.date, slug + " has article metadata on a standalone graph");
  } else if (kind === "field") {
    assert(/^https:\/\/subnano\.ai\/@nano_maxi\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(copy.url) &&
      copy.articleTitle?.trim() && copy.change?.trim(), slug + " needs the original article and version note");
    article = { title: copy.articleTitle, url: copy.url, change: copy.change };
  }
  // Like the photo samples, the reviewed document is optional and never
  // part of the graph download. Keep the tiny public brief usable offline.
  let samplePdf;
  if (copy.samplePdf) {
    assert(kind === "field" && step.type === "dupload" && !step.fields.document);
    assert(/^\d{2}-[a-z0-9-]+\.pdf$/.test(copy.samplePdf));
    const folder = join(EX, "field-notes/media");
    const source = json(join(folder, "sources.json"))[copy.samplePdf];
    const file = readFileSync(join(folder, copy.samplePdf));
    assert(source.article === slug && sha(file) === source.sha256 && file.length === source.bytes);
    assert(file.length <= 8192 && file.subarray(0, 5).toString() === "%PDF-", slug + " needs a small sample PDF");
    samplePdf = "data:application/pdf;name=" + copy.samplePdf + ";base64," + file.toString("base64");
  }
  const photos = kind === "library" ? libraryInputPhotos(slug) : undefined;
  if (photos) assert(photos[first] && step.type === "upload" && !step.fields.image && !step.fields.url, slug);
  const current = register(graph, { kind, slug, first, also, edit, worked, clips, sampleFields, article, samplePdf, photos,
    result: copy.practice?.result, caution: beforeRunning(copy) });
  // Some articles published an inline share and a JSON download before
  // they had a named link. Recognize only the reviewed original. Reuse
  // its guide and sample without giving a second file the named address.
  if (copy.published) {
    assert(article && /^https:\/\/media\.nanoodle\.com\/subnano\/[a-z0-9-]+\/graph\.json$/.test(copy.published.url));
    const bytes = read(join(ROOT, "scripts/fixtures/subnano", slug + ".json"));
    assert.equal(sha(bytes), copy.published.sha256, slug + " original download changed");
    const original = JSON.parse(bytes);
    assert(original.version === 1 && original.v == null);
    const imported = behavior(original);
    for (const node of imported.nodes) {
      if (node.type !== "image" || node.fields.model !== "meta/muse-image-2" || node.fields.size != null) continue;
      const { aspect, ...fields } = node.fields;
      node.fields = { ...fields, size:aspect };
    }
    assert.deepEqual(imported, behavior(graph), slug + " no longer matches the published steps");
    assert.notEqual(register(original, { slug, published:current, title, task, check }), current);
  }
}

const library = new Map();
// The recipe repository checks the source passage against the original
// run notes. Import only the two short paragraphs shown to readers.
const checks = upstream && new Map(Object.entries(json(join(upstream, "../recipe-checks.json"))));
const source = json(upstream ? join(upstream, "../catalog.json") : join(LIB, "catalog.json"));
for (const [group, items] of Object.entries(source)) {
  for (const [slug, copy] of Object.entries(items)) {
    assert(validSlug(slug) && !library.has(slug), "Invalid or duplicate library slug " + slug);
    const file = join(LIB, slug + ".json");
    const bytes = read(upstream ? join(upstream, slug + ".noodle-graph.json") : file);
    const graph = JSON.parse(bytes);
    checkGraph(slug, graph, copy);
    library.set(slug, { graph, copy, group, slug, kind: "library" });
    if (upstream && !copy.practice) {
      assert(checks.has(slug), slug + " is missing a worked example");
      const { observation, try: exercise, measured } = checks.get(slug);
      if (measured) {
        assert(existsSync(join(upstream, '../evidence', slug, 'README.md')), slug + " needs its sample results");
        copy.measured = true;
      }
      copy.worked = { observation, try: exercise };
      checks.delete(slug);
    }
    registerGuide(graph, slug, copy, 'library');
    if (upstream) {
      copy.sha256 = sha(bytes);
      sync(file, bytes);
    } else {
      assert.equal(sha(bytes), copy.sha256, slug + " differs from the reviewed awesome-noodles copy");
    }
  }
}
if (upstream) {
  assert.equal(checks.size, 0, "Unknown worked examples " + [...checks.keys()]);
  const expected = [...library.keys()].map(slug => slug + ".noodle-graph.json").sort();
  assert.deepEqual(readdirSync(upstream).filter(name => name.endsWith(".json")).sort(), expected);
  sync(join(LIB, "catalog.json"), JSON.stringify(source, null, 2) + "\n");
}
// Unlisted downloads keep their original paths for existing bookmarks.
// For a replaced workflow only its new digest may be fetched by name. An old
// file or portable share gets its own instructions and charge warning.
for (const [slug, saved] of Object.entries(previous)) {
  const { digest, first, also, edit, worked, archived, recipeRef } = saved;
  assert(validSlug(slug) && library.has(slug) === !archived, slug + " review the previous version");
  assert(/^[0-9a-f]{64}$/.test(digest) && !exampleLinks[digest], slug + " invalid or repeated digest");
  if (archived) {
    const graph = json(join(LIB, slug + ".json"));
    assert.equal(sha(JSON.stringify(graph)), digest, slug + " archived download changed");
    for (const id of [first, ...(also || [])]) assert(graph.nodes.some(n => n.id === id), slug + " missing input " + id);
  }
  exampleLinks[digest] = { kind: archived ? "library" : "previous", slug, previous: true, recipeRef,
    first, also, earlierFirst: first, edit, worked, caution: beforeRunning(saved) };
}
if (existsSync(LIB)) {
  for (const name of readdirSync(LIB).filter(name => name.endsWith(".json") && name !== "catalog.json")) {
    const slug = name.slice(0, -5);
    assert(library.has(slug) || previous[slug]?.archived, "Review obsolete library file before removing it: " + name);
  }
}

function samplePhotos(slug, sample, graph) {
  const photos = {};
  for (const input of sample?.inputs || []) {
    if (!input.src) continue;
    const node = graph.nodes.find(n => n.type === "upload" && n.name === input.label);
    assert(node && !photos[node.id], slug + " cannot match the saved photo " + input.label);
    const path = "examples/gallery/" + input.src;
    assert(!path.includes("..") && existsSync(join(ROOT, path)), path);
    photos[node.id] = path;
  }
  return photos;
}

const bySlug = new Map(samples.map(s => [s.slug, s]));
const cards = json(join(EX, "cards.json"));
assert.deepEqual(Object.keys(alternateEdits).sort(), allSamples.flatMap(s => (s.alternates || []).map(a => a.id)).sort(),
  "Each saved variation needs its own edit");
assert.deepEqual(Object.keys(cards).sort(), [...samples.map(s => s.slug), ...LOCAL_ONLY_EXAMPLE_SLUGS].sort());
const built = [], recipes = [], editorCards = [], notes = [];
for (const [group, items] of Object.entries(json(join(EX, "field-notes/catalog.json")))) {
  for (const [slug, copy] of Object.entries(items)) {
    if (copy.workflowOnly === true) assert(copy.sha256, slug + " needs a verified graph file");
    if (!copy.sha256) continue;
    assert(validSlug(slug), slug);
    const bytes = read(join(EX, "field-notes", slug + ".json"));
    assert.equal(sha(bytes), copy.sha256, slug + " article graph hash");
    const graph = JSON.parse(bytes);
    checkGraph(slug, graph, copy);
    registerGuide(graph, slug, copy, "field");
    if (!copy.workflowOnly && !copy.postOnly) notes.push({ kind: "field", slug, copy, graph, group });
  }
}
// Workshop links point at the same files as the individual demo pages.
for (const { slug, file, graph, copy } of workshop) {
  checkGraph(slug, graph, copy);
  register(graph, { ...copy, slug, exampleFile: file });
}
// A gallery card can leave the shelf while its library recipe stays active.
// Check both copies even when they differ only in layout or JSON formatting.
function pairedRecipe(slug, graph, copy) {
  const recipe = library.get(slug);
  if (!recipe) return;
  assert.deepEqual(behavior(graph), behavior(recipe.graph), slug + " disagrees with the reviewed library workflow");
  for (const field of ["title", "task", "first", "also", "edit", "check"]) {
    assert.deepEqual(copy[field], recipe.copy[field], slug + " card disagrees with the recipe on " + field);
  }
  return recipe;
}
const earlier = json(join(ROOT, "scripts/fixtures/earlier-guides.json"));
let shared = 0;
for (const [slug, copy] of Object.entries(cards)) {
  const { em, title, task, first, thumb, edit, check: inspect } = copy;
  assert(validSlug(slug) && edit, slug);
  const teaching = LOCAL_ONLY_EXAMPLE_SLUGS.has(slug);
  const sample = bySlug.get(slug);
  const current = sample && openWorkflow(sample);
  const path = teaching ? join(EX, "teaching", slug + ".json") : join(EX, "gallery", current.workflow);
  const bytes = read(path);
  if (sample) assert.equal(sha(bytes), current.workflowSha256, slug + " current graph hash");
  const graph = JSON.parse(bytes);
  checkGraph(slug, graph, copy);
  editorCards.push({ kind: "example", slug, graph, copy });
  if (teaching) register(graph, { slug });
  const brief = briefs[slug];
  let previousKey = earlier.teaching[slug]?.digest;
  if (brief) {
    // The graph a review refers to can still be the published library
    // recipe. Check the entire pairing before registering the new brief.
    const saved = read(join(EX, "gallery", sample.workflow));
    assert.equal(sha(saved), sample.workflowSha256, slug + " recorded graph hash");
    const capture = JSON.parse(saved);
    const archivedCopy = recordedCards[slug];
    checkGraph(slug, capture, archivedCopy);
    checkStartNote(slug, capture, archivedCopy);
    if (pairedRecipe(slug, capture, archivedCopy)) shared++;
    previousKey = register(capture, { slug, ...archivedCopy });
  }
  const recipe = brief ? undefined : pairedRecipe(slug, graph, copy);
  if (recipe) shared++;
  if (sample) {
    if (current.workflow !== slug + "/graph.json") checkStartNote(slug, graph, copy);
    recipes.push({ slug, title, graph });
    register(graph, { slug });
    for (const alt of sample.alternates || []) {
      const hash = sha(read(join(EX, "gallery", alt.graph)));
      assert.equal(hash, alt.graphSha256);
      const current = read(join(EX, "gallery", alt.workflow));
      assert.equal(sha(current), alt.workflowSha256);
      const edit = alternateEdits[alt.id];
      assert(edit?.trim() && edit !== copy.edit, alt.id + " needs its own first edit");
      const version = JSON.parse(current);
      checkStartNote(alt.id, version, recordedCards[slug]);
      for (const data of [JSON.parse(read(join(EX, "gallery", alt.graph))), version]) {
        checkGraph(slug, data, recordedCards[slug]);
        const variation = { slug, title: alt.title, edit };
        register(data, brief ? { ...recordedCards[slug], ...variation, thumb: "examples/gallery/" + alt.preview } : variation);
      }
    }
  }
  const photos = samplePhotos(slug, sample, graph);
  // Do not allow a literal </script> in a user-editable prompt to close the
  // enclosing script. Keep one node per line to make prompt changes reviewable.
  const j = value => JSON.stringify(value).replaceAll("<", "\\u003c");
  const { nodes, links, ...rest } = graph;
  const props = [`em:${j(em)}`, `slug:${j(slug)}`, `title:${j(title)}`, `desc:${j(task)}`];
  if (brief) props.push("brief:" + j(brief.name));
  // A tab opened from the old chooser stores just the slug, even after
  // edits. Give the replacement the same identity as its portable file.
  if (previousKey) {
    const sourceKey = sha(JSON.stringify(graph));
    assert.notEqual(sourceKey, previousKey, slug + " needs distinct example versions");
    props.push("sourceKey:" + j(sourceKey), "previousKey:" + j(previousKey));
  }
  if (copy.demo) {
    assert(teaching && copy.demo === (slug === "foxglove" ? "examples/atelier/" : `examples/motion/${slug}/`) && existsSync(join(ROOT, copy.demo, "index.html")),
      slug + " needs a local demo");
    props.push("demo:" + j(copy.demo));
  }
  if (copy.also) props.push("also:" + j(copy.also));
  if (recipe?.copy.worked) props.push("worked:" + j(recipe.copy.worked));
  const parts = Object.entries(rest).map(([k,v]) => j(k) + ":" + j(v));
  const array = items => "[\n      " + items.map(j).join(",\n      ") + " ]";
  built.push(` { ${props.join(", ")},
   thumb:${j(thumb)}, first:${j(first)}, edit:${j(edit)}, check:${j(inspect)}, photos:${j(photos)},
   graph:{${parts.join(",")},nodes:${array(nodes)},links:${array(links)} } },`);
}
// File and #g links from the previous public build still contain their
// original prompts. Recognize only the exact graphs. Never add an earlier
// digest to the set accepted by the current named download route.
function remember(key, record) {
  assert(/^[0-9a-f]{64}$/.test(key) && !exampleLinks[key] && !record.kind, "Duplicate or invalid earlier graph " + key);
  exampleLinks[key] = record;
}
for (const [slug, { digest, ...guide }] of Object.entries(earlier.teaching)) {
  assert(LOCAL_ONLY_EXAMPLE_SLUGS.has(slug), slug);
  remember(digest, { slug, ...guide });
}
// Pasted graphs and downloaded JSON keep their original instructions. Only
// the public workflow download can also be opened by its old #example name.
for (const { sample, card } of archivedGallery) {
  const { slug, workflow, workflowSha256, graphSha256 } = sample;
  assert(validSlug(slug) && !cards[slug] && !bySlug.has(slug), slug + " still listed");
  const { title, task, first, also, edit, check, thumb } = card;
  const guide = { slug, title, task, first, also, edit, check, thumb };
  assert(thumb.startsWith("examples/gallery/" + slug + "/") && !thumb.includes("..") && existsSync(join(ROOT, thumb)), thumb);
  const save = (path, hash, copy, named = false) => {
    const bytes = read(join(EX, "gallery", path));
    assert.equal(sha(bytes), hash, path + " archived graph changed");
    const graph = JSON.parse(bytes);
    checkGraph(slug, graph, copy);
    const key = sha(JSON.stringify(graph));
    const record = { slug, ...copy };
    const photos = samplePhotos(slug, sample, graph);
    if (Object.keys(photos).length) record.photos = photos;
    if (named) {
      assert(path.startsWith(slug + "/") && /^(?:[a-z0-9-]+\/)+workflow\.json$/.test(path), path);
      checkStartNote(slug, graph, copy);
      record.unlisted = path;
      const recipe = pairedRecipe(slug, graph, card);
      if (recipe) {
        const recipeKey = sha(JSON.stringify(recipe.graph));
        const current = exampleLinks[recipeKey];
        assert(current?.kind === "library" && current.slug === slug && !current.unlisted, slug + " invalid paired recipe");
        current.thumb = thumb;
        if (record.photos) current.photos = record.photos;
        record.worked = recipe.copy.worked;
        // The composer has two valid named downloads of the same graph.
        // Keep the library registration and add the old #example route.
        if (key === recipeKey) {
          Object.assign(current, record);
          return;
        }
      }
    }
    remember(key, record);
  };
  save(workflow, workflowSha256, guide, true);
  // Keep the original bicycle and ramen instructions with their captures.
  save(slug + "/graph.json", graphSha256, previousGallery.get(slug)?.copy || guide);
  for (const alt of sample.alternates || []) {
    const variation = { ...guide, title: alt.title, edit: alternateEdits[alt.id], thumb: "examples/gallery/" + alt.preview };
    assert(variation.edit?.trim() && variation.edit !== guide.edit && existsSync(join(ROOT, variation.thumb)), alt.id);
    save(alt.workflow, alt.workflowSha256, variation);
    save(alt.graph, alt.graphSha256, previousGallery.get(slug + "--" + alt.id)?.copy || variation);
  }
}
assert.equal(previousGallery.size, 10, 'Keep all earlier gallery downloads and their instructions');
// Match retained downloads by the parsed graph, so a share link with
// different whitespace gets the same guidance. Never resolve these by name.
for (const [name, { graph, copy, previous: sharedRecipe }] of previousGallery) {
  const [slug, id] = name.split("--");
  checkGraph(slug, graph, copy);
  const first = graph.nodes.find(n => n.id === copy.first);
  const note = graph.nodes.find(n => n.type === "comment" && n.name === "Start here");
  const prefix = id ? "" : "Start with " + first.name + ". ";
  assert.equal(note?.fields.text, [copy.title, copy.task, prefix + copy.check].join("\n\n"), name + " changed earlier guidance");
  assert(copy.edit?.trim(), name + " missing original edit");
  const key = sha(JSON.stringify(graph));
  if (sharedRecipe) {
    const registered = exampleLinks[key];
    assert(registered?.kind === "previous" && registered.slug === name, name + " shared download lost its recipe");
  } else {
    remember(key, { slug, ...copy });
  }
}
for (const [slug, saved] of Object.entries(earlier.library)) {
  const predecessor = previous[slug]?.digest;
  if (!predecessor) assert(library.get(slug).graph.nodes.some(n => n.id === saved.first), slug + " earlier start moved");
  // Only the new version has the longer report budget. Keep the original
  // warnings. One spelling exercise also uses older names for both inputs.
  const record = { slug, predecessor, earlierFirst: saved.first, caution: beforeRunning(saved) || null };
  if (saved.edit) record.edit = saved.edit;
  remember(saved.digest, record);
}
for (const [name, key] of Object.entries(earlier.gallery)) {
  const [slug, id] = name.split("--");
  const archived = archiveBySlug.get(slug);
  assert(bySlug.has(slug) || archived, name);
  const prior = previousGallery.get(name);
  if (prior) {
    remember(key, { slug, ...prior.copy });
    continue;
  }
  if (archived) {
    assert(!id, name);
    const { title, task, first, also, edit, check, thumb } = archived.card;
    remember(key, { slug, title, task, first, also, edit, check, thumb });
    continue;
  }
  const alt = id && bySlug.get(slug).alternates.find(a => a.id === id);
  remember(key, id ? { slug, title: alt.title, edit: alternateEdits[id] } : { slug });
}

// Keep the original name for the full workflow. The starter gets a
// separate address and still recognizes its portable link and exact file.
for (const { slug, graph, copy, file, href } of galleryStarters) {
  assert(bySlug.has(slug) && file === "gallery/" + slug + "/starter.json", file);
  checkGraph(slug, graph, copy);
  const key = sha(JSON.stringify(graph));
  assert(!exampleLinks[key], slug + " starter duplicates another workflow");
  assert.equal(sha(gunzipSync(Buffer.from(href.slice(4), "base64url"))), sha(read(join(EX, file))), file);
  registerGuide(graph, slug, copy, "starter");
  exampleLinks[key].exampleFile = "examples/" + file;
  assert.equal(exampleLinks[key].kind, "starter", slug + " missing starter guide");
}

// Suggestions in the add menu use the same names and steps as the chooser.
sync(join(ROOT, "vendor/next-action/corpus/recipes.json"), JSON.stringify(buildRecipes(recipes), null, 2) + "\n");
const file = join(ROOT, "index.html");
let src = read(file);
// Limit click-to-play to the reviewed files. A new video needs a still
// from those exact bytes before it can appear in a walkthrough.
const previews = {};
const posters = join(EX, "input-previews");
const refresh = process.argv.includes("--previews");
assert(!(check && refresh), "Run --previews separately from --check");
if (refresh) mkdirSync(posters, { recursive: true });
for (const folder of ["practice", "field-notes/media"]) {
  const manifestPath = join(EX, folder, "sources.json");
  const manifest = json(manifestPath);
  for (const name of Object.keys(manifest).sort()) {
    if (!/\.(?:mp4|mp3|wav)$/.test(name)) continue;
    assert(/^[a-z0-9-]+\.\w+$/.test(name));
    const path = "examples/" + folder + "/" + name;
    const { sha256, bytes } = manifest[name];
    assert(bytes <= 16 * 1024 * 1024 && /^[0-9a-f]{64}$/.test(sha256), path);
    const file = join(ROOT, path);
    if (refresh) {
      assert.equal(sha(readFileSync(file)), sha256, path);
      manifest[name].seconds = Number(execFileSync("ffprobe", ["-v", "error", "-of", "csv=p=0",
        "-show_entries", "format=duration", file], { encoding: "utf8" }));
    }
    const seconds = manifest[name].seconds;
    assert(Number.isFinite(seconds) && seconds > 0, path + " needs a length. Run node scripts/sync-examples.mjs --previews");
    previews[path] = { seconds };
    if (!name.endsWith(".mp4")) continue;
    const poster = name.slice(0, -4) + "-" + sha256.slice(0, 12) + ".webp";
    if (refresh) {
      execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", "0.5", "-i", file, "-frames:v", "1",
        "-vf", "scale=480:-2", "-c:v", "libwebp", "-quality", "74", join(posters, poster)]);
    }
    assert(existsSync(join(posters, poster)), path + " needs a still. Run node scripts/sync-examples.mjs --previews");
    previews[path].poster = "examples/input-previews/" + poster;
  }
  if (refresh) sync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
}
assert.deepEqual(readdirSync(posters).sort(), Object.values(previews).filter(p => p.poster).map(p => p.poster.split("/").pop()).sort(),
  "Review obsolete input previews");
const snippet = /const INPUT_PREVIEWS = \{[\s\S]*?\n\};/;
assert(snippet.test(src), "Missing INPUT_PREVIEWS declaration");
const rows = Object.entries(previews).map(([path, input]) => '  "' + path + '": ' + JSON.stringify(input));
src = src.replace(snippet, "const INPUT_PREVIEWS = {\n" + rows.join(",\n") + "\n};");
// Keep the community builders' bylines in the shelf. The new models and links
// come from readable files, including the play app's wrapper and display name.
for (const [slug, copy] of Object.entries(json(join(EX, "community/catalog.json")))) {
  const bytes = read(join(EX, "community", slug + ".json"));
  const data = JSON.parse(bytes);
  checkGraph(slug, data.graph || data, copy);
  const url = (data.graph ? "play#a=" : "#g=") + gzipSync(bytes).toString("base64url");
  if (!data.graph) register(data, { ...copy, slug });
  const entry = src.indexOf('title:' + JSON.stringify(copy.title) + ', by:', src.indexOf("const COMMUNITY_NOODLES"));
  const begin = src.indexOf("blurb:", entry);
  const end = src.indexOf('" }', src.indexOf("link:", begin));
  assert(entry > 0 && begin > entry && end > begin && end - entry < 10000, "Community link " + slug);
  const nodes = (data.graph || data).nodes;
  const models = [...new Set(nodes.filter(n => n.type !== "mupload").map(n => n.fields?.model).filter(Boolean))];
  const category = nodes.some(n => n.type === "upload") ? "photo" : "text";
  const topics = slug === "retro-handheld" ? "design game" : "design";
  src = src.slice(0, begin) + 'blurb:' + JSON.stringify(copy.task).replaceAll("<", "\\u003c") +
    ',\n      category:"' + category + '", topics:"' + topics + '", models:' + JSON.stringify(models).replaceAll("<", "\\u003c") +
    ',\n      link:"https://nanoodle.com/' + url + src.slice(end);
}
// Only these exact tutorial files and share links get custom outline tips.
for (const { slug, file, graph, copy } of tutorials) {
  checkGraph(slug, graph, copy);
  const steps = graph.nodes.filter(n => n.type !== "comment");
  for (const id of Object.keys(copy.tips)) assert(steps.some(n => n.id === id), slug + " unknown step " + id);
  register(graph, { slug, ...copy, exampleFile:file });
  // The standalone decision link omits the compatibility and test cases.
  if (graph.cases) {
    const { cases, legacy, ...linked } = graph;
    register(linked, { slug, ...copy });
  }
}
// The public MCP links and JSON downloads contain the same data. Recognize
// only an exact file, outside the current named-download allowlist.
for (const { slug, graph, copy } of mcpWorkflows) {
  const key = sha(JSON.stringify(graph));
  // The published MCP duel is also the exact original gallery capture.
  // Keep its earlier-version notice for both ways of opening those bytes.
  const existing = exampleLinks[key];
  if (existing) {
    assert(!existing.kind && !existing.unlisted && existing.slug === slug, "Ambiguous public download " + slug);
    for (const field of ["title", "task", "first", "also", "edit", "check"]) {
      assert.deepEqual(existing[field], copy[field], slug + " MCP instructions changed");
    }
    Object.assign(existing, copy);
  } else remember(key, { slug, ...copy });
}
const iron = read(join(ROOT, "scripts/fixtures/iron-verdict-open-url.txt")).trim();
register(JSON.parse(gunzipSync(Buffer.from(iron.split("#g=")[1], "base64url"))), { slug: "character-sprites" });
const browser = buildExampleBrowser([...editorCards, ...notes, ...workshop, ...starters, ...library.values(), ...tutorials, ...announced],
  previews, json(join(ROOT, 'updates.json')));
const browserSource = /const EXAMPLE_BROWSER = \[[\s\S]*?\n\];/;
assert(browserSource.test(src), "Missing EXAMPLE_BROWSER declaration");
src = src.replace(browserSource, () => "const EXAMPLE_BROWSER = [\n" + browser.map(row =>
  "  " + JSON.stringify(row).replaceAll("<", "\\u003c")).join(",\n") + "\n];");
const start = src.indexOf("const EXAMPLES = [");
const end = src.indexOf("\n];", start);
const after = src.slice(end + 3).replace(/^\nconst EXAMPLE_LINKS = \{[\s\S]*?\n?\};\n/, "\n");
const links = Object.entries(exampleLinks).map(([key, record]) =>
  "  " + JSON.stringify(key) + ":" + JSON.stringify(record).replaceAll("<", "\\u003c") + ",").join("\n");
assert(start >= 0 && end > start, "Missing EXAMPLES declaration");
sync(file, src.slice(0, start) + "const EXAMPLES = [\n" + built.join("\n") + "\n];\nconst EXAMPLE_LINKS = {\n" + links + "\n};" + after);
for (const [file, text] of Object.entries(files)) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
console.log(`Checked ${samples.length} saved workflows, ${LOCAL_ONLY_EXAMPLE_SLUGS.size} lessons and ${library.size} library graphs (${shared} shared)`);
