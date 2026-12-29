// A directory card promises a specific graph, working samples, a cost class
// and the option to open the exact workflow in the agent runner.
import assert from "node:assert/strict";
import {readFileSync, statSync} from "node:fs";
import {join} from "node:path";
import {apps, appNamed} from "../apps/catalog.mjs";
import {translate} from "../apps/languages.mjs";
import {displayedSamples} from "./lib/workflow-catalog.mjs";
import {edits} from "./lib/practice.mjs";
import {ROOT, loadEngine, terminalNodeCheck} from "./play-engine.mjs";

const engine = loadEngine();
const player = readFileSync(join(ROOT, "play.html"), "utf8");
const blocked = terminalNodeCheck(player);
const [runner] = player.match(/npx nanoodle@\d+\.\d+\.\d+/);
assert(readFileSync(join(ROOT, "apps/apps.mjs"), "utf8").includes(runner + " run "),
  "Keep the directory's local command on the same CLI release as the player");
assert(apps.length > 0);
assert.equal(appNamed("../index.html"), undefined);
for (const app of apps) {
  const {slug, graph, files, previews, thumb} = app;
  assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.equal(appNamed(slug), app, slug + " must be unique");
  for (const path of [graph, thumb, ...Object.values(files), ...previews.map(p => p.src)]) {
    assert.match(path, /^\/examples\/(?:[\w-]+\/)+[\w.-]+\.[a-z0-9]+$/);
    assert(statSync(join(ROOT, path)).size > 0, path);
  }
  const source = displayedSamples.find(s => s.slug === slug);
  const raw = JSON.parse(readFileSync(join(ROOT, graph)));
  if (source) {
    const base = "/examples/gallery/";
    assert.equal(graph, base + source.workflow);
    assert(previews.length, slug);
    for (const {src} of previews) assert(source.outputs.some(o => src === base + o.src), src);
    for (const [id, path] of Object.entries(files)) {
      const node = raw.nodes.find(n => n.id === id);
      assert(source.inputs.some(i => path === base + i.src) ||
        (node.type === "mupload" && path === "/" + node.fields.model), path);
    }
  } else {
    const edit = edits.find(e => e.slug === slug);
    assert(edit, slug + " is missing a gallery or practice entry");
    assert.equal(graph, "/examples/library/" + slug + ".json");
    assert.deepEqual(raw, edit.graph);
    assert.deepEqual(previews, edit.preview ? [{id:edit.sink, src:"/examples/gallery/local-edits/"+edit.preview+".mp4"}] : []);
    for (const [id, path] of Object.entries(edit.paths)) assert.equal(files[id], "/" + path);
  }
  const g = engine.materialize(raw);
  const req = engine.runRequirements(g);
  assert.equal(req.local, app.local, slug + " cost changed");
  assert.equal(req.models, !app.local, slug + " model requirements changed");
  assert(!req.endpoint && !req.blocked && !blocked(...raw.nodes), slug + " cannot run in both players");
  const inputs = engine.deriveInputs(g);
  for (const id of app.details || []) {
    const detail = inputs.find(i => i.nodeId === id);
    assert(detail?.kind === "textarea" && detail.node.fields[detail.field]?.trim(), slug + " needs a prefilled direction " + id);
  }
  const uploads = inputs.filter(i => ["image","video","audio","model3d"].includes(i.kind));
  for (const i of uploads) if (!i.optional) assert(files[i.nodeId], slug + " needs " + i.nodeId);
  for (const id of Object.keys(files)) assert(uploads.some(i => i.nodeId === id), slug + " has no input " + id);
  for (const {id} of previews) assert(g.nodes.some(n => n.id === id), slug + " has no step " + id);
  for (const lang of ["es","fr","de","pt","ja"]) {
    const intro = raw.nodes.find(n=>n.type==="comment" && n.name==="Start here")?.fields.text.split("\n\n")[1];
    for (const key of [app.title, intro].filter(Boolean)) assert.notEqual(translate(key, lang), key, slug + " missing " + lang);
  }
}
console.log("App directory verified", apps.length, "workflows,", apps.filter(a => a.local).length, "on device.");
