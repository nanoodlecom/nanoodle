#!/usr/bin/env node
/**
 * Leftover #622 edges: close recipe rivals that disagree stay quiet, an
 * unknown next type is dropped, comments-only is empty, and the engine
 * merges a recipe after anti-slop so a unique completion can lead.
 * The production check pins the gallery rebuild + one sprites completion.
 */
import { readFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { CLOSE_BAND, MIN_COVERED, confidentRecipe, mergeRecipeHint, recommendRecipes } from "../vendor/next-action/recipe.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NA = join(ROOT, "vendor", "next-action");

function fail(msg) {
  console.error(`✗ next-action-recipe-band: ${msg}`);
  process.exit(1);
}
function assert(cond, msg) {
  if (!cond) fail(msg);
}

const sketch = { numNodes: 2, nodeTypeCounts: { text: 1, llm: 1 } };

{
  const corpus = {
    recipes: [
      { id: "a", slug: "a", title: "A", sequence: ["text", "llm", "music"], multiset: { text: 1, llm: 1, music: 1 } },
      { id: "b", slug: "b", title: "B", sequence: ["text", "llm", "image"], multiset: { text: 1, llm: 1, image: 1 } },
    ],
  };
  const rec = recommendRecipes(corpus, sketch, 8);
  assert(rec.length === 2 && rec[0].score === rec[1].score, "tied rivals share a score");
  assert(confidentRecipe(corpus, sketch) === null, "tied rivals that want different next nodes stay quiet");
  assert(CLOSE_BAND === 0.95 && MIN_COVERED === 2, "the quiet-band constants stay the shipped floor");
}

{
  const corpus = {
    recipes: [
      { id: "a", slug: "a", title: "A", sequence: ["text", "llm", "music"], multiset: { text: 1, llm: 1, music: 1 } },
      { id: "b", slug: "b", title: "B", sequence: ["text", "llm", "image"], multiset: { text: 1, llm: 1, image: 1 } },
    ],
  };
  const agree = {
    recipes: [
      corpus.recipes[0],
      { id: "c", slug: "c", title: "C", sequence: ["text", "llm", "music", "tts"], multiset: { text: 1, llm: 1, music: 1, tts: 1 } },
    ],
  };
  const hit = confidentRecipe(agree, sketch);
  assert(hit && hit.type === "music" && hit.action === "add:music", `agreeing rivals still complete, got ${JSON.stringify(hit)}`);
}

{
  const far = {
    recipes: [
      { id: "a", slug: "a", title: "A", sequence: ["text", "llm", "music"], multiset: { text: 1, llm: 1, music: 1 } },
      { id: "long", slug: "long", title: "Long", sequence: ["text", "llm", "image", "edit", "resize", "ivideo", "vedit"], multiset: { text: 1, llm: 1, image: 1, edit: 1, resize: 1, ivideo: 1, vedit: 1 } },
    ],
  };
  const hit = confidentRecipe(far, sketch);
  assert(hit && hit.type === "music", `a far rival does not veto the leader, got ${JSON.stringify(hit)}`);
  const matches = recommendRecipes(far, sketch, 8);
  assert(matches[1] && matches[1].score < matches[0].score * CLOSE_BAND, "the far rival sits below the close band");
}

{
  const corpus = {
    recipes: [
      { id: "ghost", slug: "ghost", title: "Ghost", sequence: ["text", "llm", "notatype"], multiset: { text: 1, llm: 1, notatype: 1 } },
    ],
  };
  assert(confidentRecipe(corpus, sketch, { nodeTypes: new Set(["text", "llm", "image"]) }) === null, "an unknown next type is not a completion");
  const raw = confidentRecipe(corpus, sketch);
  assert(raw && raw.type === "notatype", "without a vocab filter the leftover type is still returned");
}

{
  const corpus = {
    recipes: [
      { id: "a", slug: "a", title: "A", sequence: ["text", "llm", "music"], multiset: { text: 1, llm: 1, music: 1 } },
    ],
  };
  assert(recommendRecipes(corpus, { numNodes: 3, nodeTypeCounts: { comment: 3 } }, 5).length === 0, "comments-only is not a partial");
  assert(confidentRecipe(corpus, { numNodes: 3, nodeTypeCounts: { comment: 3 } }) === null, "comments-only is not a completion");
  assert(confidentRecipe(corpus, { numNodes: 1, nodeTypeCounts: { text: 1 } }) === null, "one covered node stays under MIN_COVERED");
}

{
  const hint = {
    confident: true,
    adds: [{ type: "image", action: "add:image", share: 0.4, reason: "often added next" }],
    wire: { reason: "often wired next" },
    setModel: null,
    openExamples: null,
  };
  const recipe = { slug: "script", title: "Script", type: "llm", action: "add:llm", reason: "from Script recipe" };
  const merged = mergeRecipeHint(hint, recipe);
  assert(merged.adds[0].type === "llm" && merged.adds[0].reason === recipe.reason, "a unique recipe can lead even when anti-slop preferred image");
  assert(merged.adds[1] && merged.adds[1].type === "image", "the previous add stays behind the recipe");
  assert(merged.wire && merged.wire.reason === "often wired next", "a recipe does not invent or drop a wire hint");
}

{
  const only = [{
    id: "demo", slug: "demo", title: "Demo", sequence: ["text", "llm", "image", "edit"],
    multiset: { text: 1, llm: 1, image: 1, edit: 1 },
  }];
  assert(confidentRecipe(only, sketch) === null, "a single half-finished recipe can't introduce an image");
  assert(confidentRecipe(only, sketch, { suggested: [{ type: "music" }] }) === null,
    "unrelated suggestions do not support the match");
  const supported = confidentRecipe(only, sketch, { suggested: [{ type: "image" }] });
  assert(supported?.type === "image", "a second signal supports the image step");
  const nearEnd = confidentRecipe(only, ["text", "llm", "image"]);
  assert(nearEnd?.type === "edit", "one remaining step is a useful completion");
}

{
  const corpus = JSON.parse(readFileSync(join(NA, "corpus/recipes.json"), "utf8"));
  const start = ["text", "text", "text", "image"];
  const parallel = [...start, "resize"];
  const next = confidentRecipe(corpus, parallel);
  assert(next?.slug === "storyboard-relay" && next.type === "join",
    "an early resize on the image branch still leaves the storyboard prompts to join");
  assert(confidentRecipe(corpus, [...parallel, "join", "join"])?.type === "edit",
    "a half-built storyboard can suggest the edit after both joins");
  assert(confidentRecipe(corpus, ["text", "text", "text", "join", "join"]) === null,
    "a string of joins on text alone is weak evidence for an image");
}

{
  const only = [{
    id: "parallel", slug: "parallel", title: "Parallel",
    sequence: ["text", "text", "image", "edit", "llm", "join", "music", "resize"],
    multiset: { text: 2, image: 1, edit: 1, llm: 1, join: 1, music: 1, resize: 1 },
  }];
  assert(confidentRecipe(only, ["image", "text", "llm", "text"])?.type === "edit",
    "node order on the canvas does not change which opening steps are present");
  assert(confidentRecipe(only, ["image", "text", "llm", "music"]) === null,
    "later steps cannot substitute for a missing second text input");
  assert(confidentRecipe(only, ["text", "text", "image", "comment"]) === null,
    "repeats and comments do not establish a third distinct type");
}

{
  const surface = readFileSync(join(NA, "editor-surface.mjs"), "utf8");
  const anti = surface.indexOf("rerankShallowAdds");
  const rec = surface.indexOf("mergeRecipeHint");
  assert(anti !== -1 && rec !== -1 && anti < rec, "engine merges a recipe after anti-slop, not before");
}

console.log("✓ next-action-recipe-band: close disagreements stay quiet, unknown types drop, comments are not a match");
