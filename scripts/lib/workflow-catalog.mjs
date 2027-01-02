// Public, editable workflows. A saved graph records what produced a sample.
// Only the published "Open" target is promised to accept today's inputs.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { alternateEdits } from "./gallery-editorial.mjs";

export const root = fileURLToPath(new URL("../../examples/", import.meta.url));
export const read = name => readFileSync(join(root, name), "utf8");
export const json = name => JSON.parse(read(name));
export const samples = json("gallery/samples.json");
export const cards = json("cards.json");
// A design brief changes the editable prompts, never a provider's recorded
// inputs, cost, review or outputs. Rankings, recipes and older links use the
// recorded card. The editor, downloads and runner fixtures use the new graph.
export const briefs = json("gallery/briefs.json");
export const recordedCards = { ...cards };
for (const [slug, brief] of Object.entries(briefs)) {
  if (!samples.some(s => s.slug === slug) || !cards[slug] ||
      !brief.workflow.startsWith(slug + "/") || !/^[a-z0-9-]+\/[a-z0-9-]+\/workflow\.json$/.test(brief.workflow))
    throw new Error("Invalid gallery brief " + slug);
  recordedCards[slug] = brief.recordedCard;
}
export const openWorkflow = sample => briefs[sample.slug] ?? sample;
export const briefRecordings = Object.values(briefs).flatMap(b => b.art.filter(item => item.kind === "video"));
// Additional entry points use the visitor's inputs in place of the demo's
// setup steps. Keep the recorded run and its exact workflow available.
export const galleryStarters = Object.entries(json("gallery/starters.json")).map(([slug, copy]) => {
  if (!samples.some(sample => sample.slug === slug)) throw new Error("Starter needs a listed example: " + slug);
  const file = "gallery/" + slug + "/starter.json";
  const bytes = read(file);
  const graph = JSON.parse(bytes);
  const inputs = (briefs[slug]?.art ?? []).filter(o => o.starterInput).map(o => {
    const node = graph.nodes.find(n => n.id === o.starterInput && n.type === "upload");
    if (!node?.name) throw new Error("Unknown starter input for " + o.src);
    return { src: o.src, label: o.label, name: node.name };
  });
  return { slug, kind: "starter", file, copy, graph, inputs, href: "/#g=" + gzipSync(bytes).toString("base64url") };
});
// Keep the saved evidence and walkthrough for old links out of all discovery lists.
export const archivedGallery = readdirSync(join(root, "gallery")).sort()
  .map(slug => "gallery/" + slug + "/archive.json")
  .filter(path => existsSync(join(root, path)))
  .map(json);
export const archiveBySlug = new Map(archivedGallery.map(row => [row.sample.slug, row]));
export const allSamples = [...samples, ...archivedGallery.map(row => row.sample)];

// Preserve the original capture (including observations, inputs and costs).
// Guides also need the run that matches the current Open link after retirement.
export const reruns = json("gallery/reruns.json");
const previous = json("../scripts/fixtures/previous-gallery.json");
export const allDisplayedSamples = allSamples.map(original => {
  const current = reruns[original.slug];
  if (!current) return original;
  if (current.workflowSha256 !== original.workflowSha256)
    throw new Error("Review the saved run after changing " + original.slug);
  const { nodes } = json("gallery/" + original.workflow);
  // Keep a replacement photo with the run it belongs to. The earlier run
  // can use the very same input label for a completely different product.
  const inputs = nodes.filter(n => n.type === "text" || n.type === "upload").map(n => {
    if (n.type === "text") return { label: n.name, text: n.fields.text };
    const photo = current.uploads?.[n.id];
    if (!photo?.src || !photo.sha256) throw new Error("Missing saved input for " + original.slug + "." + n.id);
    return { label: n.name, src: photo.src };
  });
  const models = [...new Set(nodes.map(n => n.fields?.model).filter(Boolean))];
  const evidence = `https://github.com/nanoodlecom/nanoodle/blob/main/scripts/evidence/${current.date}/${original.slug}/README.md`;
  const earlier = previous[original.slug];
  return { ...original, ...current, inputs, models, original, evidence, previousTitle: earlier.card.title,
    previousWorkflow: earlier.workflow };
});
// Lead with the same projects in the editor and the public directory.
const order = Object.keys(cards);
export const displayedSamples = allDisplayedSamples.filter(s => !archiveBySlug.has(s.slug))
  .sort((a, b) => order.indexOf(a.slug) - order.indexOf(b.slug));
// Steps in which a model writes code run in the JavaScript executor only (nanoodle-js docs/SPEC-report.md, "Known differences").
export const codeStep = node => ["game", "draw2d", "build3d", "circuit", "case", "program", "animated", "facerig"].includes(node.type);
export const fieldNotes = json("field-notes/catalog.json");
export const library = json("library/catalog.json");

// These are the separate ratings verified by awesome-noodles. Distinguish
// an extra request from a branch that can skip one of the paid steps.
const revisions = {
  edit: "A full run requests an image edit even if the first attempt passes.",
  music: "A full run requests a second music track even if the first attempt passes.",
  tts: "A full run requests a second reading even if the first attempt passes.",
  ivideo: "A full run requests a second video even if the first attempt passes.",
};
export function beforeRunning({ revision, caution }) {
  if (revision && !Object.hasOwn(revisions, revision)) throw new Error("Unknown revision type " + revision);
  return [revision && revisions[revision], caution].filter(Boolean).join(" ") || undefined;
}

function entries(catalog, kind, dir) {
  return Object.entries(catalog).flatMap(([group, items]) =>
    Object.entries(items).map(([slug, copy]) => {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error("Invalid workflow name " + slug);
      const file = copy.sha256 && `${dir}/${slug}.json`;
      return { group, kind, slug, copy, file, graph: file && json(file),
        href: file ? `/#${kind}=${slug}` : copy.open };
    })
  );
}
export const libraryWorkflows = entries(library, "library", "library");
// A game credit can link to a reviewed graph before its story has a permalink.
// Keep the editor and replay checks available without listing an unpublished article.
const fields = entries(fieldNotes, "field", "field-notes");
export const articles = fields.filter(a => a.copy.workflowOnly !== true && a.copy.postOnly !== true);
// Posts about Nano or Subnano with no workflow to open. Updates and the changelog list
// them beside the others, so every Nano Maxi article is there; the guide leaves them out.
export const posts = fields.filter(a => a.copy.postOnly === true);
export const fieldWorkflows = fields.filter(a => a.file);
// Some field notes link to older variations. Retain their guides without
// advertising them as current workflows in the catalog or model audit.
export const allAlternates = allSamples.flatMap(s => (s.alternates || []).map(a => {
  const file = "gallery/" + a.workflow;
  return { slug: s.slug + "--" + a.id, kind: "alternate", sample: s, alt: a, file, graph: json(file),
    copy: { ...(recordedCards[s.slug] || archiveBySlug.get(s.slug).card), title: a.title, edit: alternateEdits[a.id] }, href: "/#g=" + gzipSync(read(file)).toString("base64url") };
}));
export const alternates = allAlternates.filter(a => samples.includes(a.sample));
export const community = Object.entries(json("community/catalog.json")).map(([slug, copy]) => {
  const file = "community/" + slug + ".json";
  const data = json(file);
  const kind = data.graph ? "player" : "community";
  const href = (data.graph ? "/play#a=" : "/#g=") + gzipSync(read(file)).toString("base64url");
  return { slug, copy, kind, file, graph: data.graph || data, href };
});
const ironLink = read("../scripts/fixtures/iron-verdict-open-url.txt").trim();
export const iron = { slug: "iron-verdict", kind: "artwork", copy: cards["character-sprites"],
  href: ironLink.replace("https://nanoodle.com", ""),
  graph: JSON.parse(gunzipSync(Buffer.from(ironLink.split("#g=")[1], "base64url"))) };
export const otherWorkflows = [...libraryWorkflows, ...fieldWorkflows, ...alternates, ...community, iron];
