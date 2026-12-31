#!/usr/bin/env node
// Offline pins for scripts/sync-nanogpt-model-updates.mjs / lib/nanogpt-updates.mjs.
//
// The live sync hits GET https://nano-gpt.com/api/updates (Chrome dump-dom only
// if that fails). CI must not need that network, a browser, or NANOGPT_API_KEY.
// This checker runs the same classify / compose / seen-walk against a captured
// fixture: image/video/audio cards, Claw-style "now use" updates, retirements
// with no model link, retirements whose only links are "try [replacement]",
// community skips, and Wan (category=models, /media video).
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  cardsFromHtml,
  classifyCard,
  fetchApiUpdates,
  groupPending,
  MEDIA_FLOOR_DATE,
  selectPending,
  shouldStopFetching,
  toChangelogText,
  trimDetail,
} from "./lib/nanogpt-updates.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixture = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "nanogpt-updates.json"), "utf8"));
const byId = Object.fromEntries(fixture.updates.map(u => [u.id, u]));

let fail = 0;
function check(name, cond, detail) {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    fail++;
    console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`);
  }
}

function lineFor(card, seen = []) {
  const pending = selectPending([card], seen);
  if (!pending.length) return null;
  const [g] = groupPending(pending);
  return g ? g.text : null;
}

console.log("sync-nanogpt-model-updates (fixture)");

// Help and misspelled options must exit before even loading the feed.
for (const [arg, status] of [["--help", 0], ["--dryrun", 2]]) {
  const result = spawnSync(process.execPath, [join(root, "scripts", "sync-nanogpt-model-updates.mjs"), arg], {
    encoding: "utf8",
    env: { NANOGPT_UPDATES_FIXTURE: join(root, "scripts", "fixtures", "does-not-exist.json") },
  });
  check(arg + " exits with usage before starting a sync",
    result.status === status && (result.stdout + result.stderr).includes("Usage:"));
}

// A recent hand-written card can be seen ahead of both a missing price event
// and the older sync checkpoint. Pruned history past that overlap stays out.
{
  const latest = { id: "latest", date: "2026-11-10" };
  const manual = { id: "manual", date: "2026-11-09" };
  const missing = { id: "missing", date: "2026-11-08" };
  const checkpoint = { id: "retained", date: "2026-11-05" };
  const pruned = { id: "pruned-september", date: "2026-09-02" };
  const offsets = [];
  const seen = ["id:manual", "id:retained"];
  const pages = [[latest, manual], [missing, checkpoint], [pruned]];
  const cards = await fetchApiUpdates(async url => {
    const offset = Number(new URL(url).searchParams.get("offset"));
    offsets.push(offset);
    return { ok: true, json: async () => ({ updates: pages[offset / 2] || [], hasMore: true }) };
  }, { limit: 2, shouldStop: (all, batch) => shouldStopFetching(all, seen, batch) });
  check("a page-one seen ID does not hide missing cards on page two", cards.some(card => card.id === missing.id));
  check("retained checkpoint stops before pruned history", offsets.join(",") === "0,2");
  check("pruned history cannot enter this pending batch", !cards.some(card => card.id === pruned.id));
}

{
  const date = "2026-11-23";
  const text = "[Sample](https://nano-gpt.com/conversation?model=sample) now has a different price.";
  const launch = { id: "launch", title: "Sample", date, text };
  const firstPrice = { id: "price1", title: "Price update for Sample", date, text };
  const secondPrice = { id: "price2", title: "Sample cached input price", date, text };
  const retirement = { id: "retired", title: "Sample retired", date, text };
  const seen = [...classifyCard(launch).keys, ...classifyCard(firstPrice).keys];
  const cards = [retirement, secondPrice, firstPrice, launch];
  check("a same-day launch and price card cannot hide distinct pricing or retirement events",
    selectPending(cards, seen).map(card => card.id).join(",") === "retired,price2");
  check("two API price events may have the same date and title",
    selectPending([{ ...firstPrice, id: "price3" }], seen)[0]?.id === "price3");
  check("a seen price still deduplicates its ID-free HTML counterpart",
    selectPending([{ ...firstPrice, id: null }], seen).length === 0);
  check("Studio image template cards do not announce a new model", classifyCard({
    id: "studio-templates", title: "25 new image templates", date,
    text: "[Image templates](https://nano-gpt.com/studio/image?model=sample) in Studio include new presets.",
  }).skip);
}

// (a) a video /media card becomes "New video model"
{
  const line = lineFor(byId["1023"]);
  check(
    "video /media card → New video model",
    typeof line === "string" && line.startsWith("New video model: MiniMax H3 Max"),
    line
  );
}

// (a2) 2026-10 link formats: /chat?model= (GPT-6.1 Terra) and /studio/image?model=
// (Qwen Image 3 Uncensored) are launches too, not skips.
{
  const terra = lineFor({ id: "t-1378", date: "2026-10-26", title: "GPT-6.1 Terra",
    text: "[GPT-6.1 Terra](https://nano-gpt.com/chat?model=openai%2Fgpt-6.1-terra) is now available." });
  check("/chat?model= card → New LLM model", typeof terra === "string" && terra.startsWith("New LLM model: GPT-6.1 Terra"), terra);
  const qwen = lineFor({ id: "t-1365", date: "2026-10-25", title: "Qwen Image 3 Uncensored and Qwen Edit Uncensored",
    text: "[Qwen Image 3 Uncensored](https://nano-gpt.com/studio/image?model=qwen-image-3-uncensored) and [Qwen Edit Uncensored](https://nano-gpt.com/studio/image?model=qwen-edit-uncensored) are now available." });
  check("/studio/image?model= card → New image models", typeof qwen === "string" && qwen.startsWith("New image models: Qwen Image 3 Uncensored & Qwen Edit Uncensored"), qwen);
}

// (b) Claw/Hermes-style "now use GLM 5.3" becomes "Updated" not "New LLM models"
{
  const line = lineFor(byId["1016"]);
  check("Claw/Hermes now-use → Updated", typeof line === "string" && line.startsWith("Updated:"), line);
  check("Claw/Hermes now-use is not New LLM", typeof line === "string" && !/New LLM/.test(line), line);
}

// (c) a retirement with no model link becomes "Retired"
{
  const info = classifyCard(byId["1013"]);
  const line = lineFor(byId["1013"]);
  check("retirement has no model links", info.models.length === 0, JSON.stringify(info.models));
  check("retirement is not skipped", info.skip === false, `skip=${info.skip}`);
  check("retirement → Retired", typeof line === "string" && line.startsWith("Retired:"), line);
}

// (d) community posts with no model link are skipped
{
  const info = classifyCard(byId["community-110"]);
  const line = lineFor(byId["community-110"]);
  check("community has no model links", info.models.length === 0);
  check("community is skipped", info.skip === true, `kind=${info.kind} intent=${info.intent}`);
  check("community produces no changelog line", line == null, line);
}

// (e) Wan-style category=models + media video link is still video
{
  const info = classifyCard(byId["1007"]);
  const line = lineFor(byId["1007"]);
  check("Wan category=models is ignored", byId["1007"].category === "models" && info.kind === "video", `kind=${info.kind}`);
  check(
    "Wan → New video model",
    typeof line === "string" && line.startsWith("New video model: Wan 3.0 Prime"),
    line
  );
}

// (c2) a retirement whose only model links are "try [replacement]" uses the
// API title, not the substitutes — NanoGPT #1117 named Gemma/Qwen 3.8 in the
// body as alternatives while retiring Ornith 1.5 9B / Qwen 3.6 35B Uncensored.
{
  const info = classifyCard(byId["1117"]);
  const line = lineFor(byId["1117"]);
  const headline = typeof line === "string" ? line.split("—")[0] : "";
  check("try-link retirement has no subject models", info.models.length === 0, JSON.stringify(info.models));
  check("try-link retirement is not skipped", info.skip === false, `skip=${info.skip} kind=${info.kind}`);
  check("try-link retirement kind is retired", info.kind === "retired", `kind=${info.kind}`);
  check(
    "try-link retirement headline uses API title",
    typeof line === "string" && line.startsWith("Retired: Ornith 1.5 9B and Qwen 3.6 35B Uncensored —"),
    line
  );
  check("try-link retirement headline omits replacements", !/Gemma 4 12B|Qwen 3\.8 27B Uncensored/.test(headline), headline);
  check(
    "try-link retirement body keeps retired models",
    typeof line === "string" && /Ornith 1\.5 9B and Qwen 3\.6 35B A3B Uncensored/.test(line),
    line
  );
  check(
    "try-link retirement does not record replacement slugs",
    !info.keys.includes("2026-09-10|gemma-4-12b-it") && !info.keys.includes("2026-09-10|qwen/qwen3.8-27b-uncensored"),
    JSON.stringify(info.keys)
  );
}

// (c3) a retirement that links the dropped model still uses that name, and
// still drops a trailing "try [replacement]" from titles / seen slugs.
{
  const info = classifyCard(byId["retire-linked-subject"]);
  const line = lineFor(byId["retire-linked-subject"]);
  check(
    "linked-subject retirement keeps the retired model",
    info.models.length === 1 && info.models[0].name === "Yi Lightning",
    JSON.stringify(info.models)
  );
  check(
    "linked-subject retirement → Retired: Yi Lightning",
    typeof line === "string" && line.startsWith("Retired: Yi Lightning —"),
    line
  );
  check(
    "linked-subject retirement records the retirement event key",
    info.keys.includes("2026-09-10|retired|yi-lightning-retired") && info.keys.length === 2,
    JSON.stringify(info.keys)
  );
}

// extras that guard the rest of the walk / compose rules
{
  const audio = lineFor(byId["977"]);
  check(
    "audio /media card → New audio model",
    typeof audio === "string" && audio.startsWith("New audio model: MiniMax Music 3"),
    audio
  );

  const image = lineFor(byId["1024"]);
  check(
    "image /media card → New image models",
    typeof image === "string" && image.startsWith("New image models: Recraft V4 Style"),
    image
  );

  const pricing = lineFor(byId["990"]);
  check("no-link pricing title → Pricing", typeof pricing === "string" && pricing.startsWith("Pricing:"), pricing);

  const devs = classifyCard(byId["1006"]);
  check("developers / no model link is skipped", devs.skip === true);
}

// First-expansion floor: media/retired/pricing older than 2026-08-01 stay out
{
  const pending = selectPending(fixture.updates, []);
  const ids = pending.map(p => p.id);
  check("floor keeps July media out", !ids.includes("928"), ids.join(","));
  check("floor keeps August video in", ids.includes("1023"), ids.join(","));
  check("floor date is 2026-08-01", MEDIA_FLOOR_DATE === "2026-08-01");
}

// Chat already-seen slugs are not re-added; media still is (first expansion)
{
  const seen = [
    "2026-08-26|claw-high",
    "2026-08-26|alibaba/qwen3.8-flash",
  ];
  const pending = selectPending(fixture.updates, seen);
  const ids = pending.map(p => p.id);
  check("seen chat slug skips Claw", !ids.includes("1016"), ids.join(","));
  check("seen chat slug skips Qwen3.8 Flash", !ids.includes("1015"), ids.join(","));
  check("first expansion still adds Wan", ids.includes("1007"), ids.join(","));
  check("first expansion still adds Ling retired", ids.includes("1013"), ids.join(","));
}

// After expansion, already-seen API ids are skipped (not a hard stop) so a gap
// between seen neighbors can still backfill. Seen cards are never re-added.
{
  const seen = ["id:1016"];
  const pending = selectPending(fixture.updates, seen);
  const ids = pending.map(p => p.id);
  check("seen-id skip still adds cards above 1016", ids.includes("1023"), ids.join(","));
  check("seen-id skip does not re-add 1016", !ids.includes("1016"), ids.join(","));
  check("seen-id skip backfills older unseen Wan below 1016", ids.includes("1007"), ids.join(","));
}

// Gap backfill: missing middle id between two seen neighbors is pending
{
  const seen = ["id:1023", "id:1013"];
  const pending = selectPending(fixture.updates, seen);
  const ids = pending.map(p => p.id);
  check("gap backfill adds unseen 1016 between seen neighbors", ids.includes("1016"), ids.join(","));
  check("gap backfill skips seen 1023 and 1013", !ids.includes("1023") && !ids.includes("1013"), ids.join(","));
}

// Title edit of a seen API id must not double-post
{
  const renamed = { ...byId["1023"], title: "MiniMax H3 Max (renamed)" };
  const line = lineFor(renamed, ["id:1023"]);
  check("seen API id skips title-edited card", line == null, line);
}

// HTML dump-dom fallback: media href survives stripTags and classifies as video
{
  const html = `
    <div>
      <p data-size="lg">Wan 3.0 Prime</p>
      <p data-size="sm"><a href="https://nano-gpt.com/media?mode=video&model=alibaba%2Fwan-3.0-prime">Wan 3.0 Prime</a> is now available!</p>
      <p data-size="xs">August 24, 2026</p>
    </div>
    <div>
      <p data-size="lg">Ling and Ring 2.6 Retired</p>
      <p data-size="sm">Ling 2.6 Flash, Ling 2.6 1T, and Ring 2.6 1T have been retired because they are no longer available from any provider.</p>
      <p data-size="xs">August 25, 2026</p>
    </div>
    <div>
      <p data-size="lg">Ornith 1.5 9B and Qwen 3.6 35B Uncensored Retired</p>
      <p data-size="sm">Ornith 1.5 9B and Qwen 3.6 35B A3B Uncensored are no longer available. For Ornith 1.5 9B, try <a href="https://nano-gpt.com/conversation?model=gemma-4-12b-it">Gemma 4 12B</a>.</p>
      <p data-size="xs">September 10, 2026</p>
    </div>
    <div>
      <p data-size="lg">CharacterVault official site migration</p>
      <p data-size="sm">CharacterVault now has an official home at <a href="https://charactervault.app/">charactervault.app</a>.</p>
      <p data-size="xs">August 25, 2026</p>
    </div>
  `;
  const cards = cardsFromHtml(html);
  check("HTML fallback found 4 cards", cards.length === 4, `got ${cards.length}`);
  const wan = cards.find(c => c.title === "Wan 3.0 Prime");
  const wanLine = wan ? toChangelogText(
    wan.models.map(m => m.name),
    wan.text,
    classifyCard(wan).intent,
    classifyCard(wan).kind
  ) : null;
  check("HTML Wan link is video", wan && classifyCard(wan).kind === "video", wan && classifyCard(wan).kind);
  check("HTML Wan → New video model", typeof wanLine === "string" && wanLine.startsWith("New video model:"), wanLine);
  const retired = cards.find(c => c.title === "Ling and Ring 2.6 Retired");
  check("HTML retirement with no model link → Retired", retired && !classifyCard(retired).skip && classifyCard(retired).intent === "retired");
  const tryRetire = cards.find(c => /Ornith/.test(c.title || ""));
  const tryInfo = tryRetire && classifyCard(tryRetire);
  const tryLine = tryRetire ? lineFor(tryRetire) : null;
  check("HTML try-link retirement drops replacement models", tryInfo && tryInfo.models.length === 0, tryInfo && JSON.stringify(tryInfo.models));
  check(
    "HTML try-link retirement uses API title",
    typeof tryLine === "string" && tryLine.startsWith("Retired: Ornith 1.5 9B and Qwen 3.6 35B Uncensored —"),
    tryLine
  );
  const community = cards.find(c => /CharacterVault/.test(c.title || ""));
  check("HTML community with no model link is skipped", community && classifyCard(community).skip === true);
}

// (c4) a launch whose title contains a product noun like "Remover" is a new
// model, not a retirement (2026-10-01 HeyGen Video 1 and Video Music Remover).
{
  const line = lineFor(byId["heygen-remover-launch"]);
  check("Remover launch is not Retired", typeof line === "string" && !line.startsWith("Retired:"), line);
  check("Remover launch → New video models", typeof line === "string" && line.startsWith("New video models: HeyGen Video 1"), line);
}

// grouping: same date + same description → one line (Recraft's two image links)
{
  const pending = selectPending([byId["1024"]], []);
  const groups = groupPending(pending);
  check("Recraft stays one grouped line", groups.length === 1, `groups=${groups.length}`);
  check(
    "Recraft joins both model names",
    groups[0] && /Recraft V4 Style & Recraft V4 Style Pro/.test(groups[0].text),
    groups[0] && groups[0].text
  );
}

// 1379: a NanoGPT provider added for existing models is not "New LLM models".
{
  const card = { id: "1379", date: "2026-10-27", category: "news", title: "RunAnywhere: Fast Inference and More Model Choices",
    text: "[RunAnywhere (Wally)](https://nano-gpt.com/provider/runanywhere) is now available through the provider selector for [GLM 5.3](https://nano-gpt.com/conversation?model=z-ai%2Fglm-5.3) and [Kimi K3](https://nano-gpt.com/conversation?model=moonshotai%2Fkimi-k3)." };
  const info = classifyCard(card);
  check("provider card → intent provider", info.intent === "provider", info.intent);
  // Real feed shape: the models were launched by OLDER cards (newest-first list).
  const launchGlm = { id: "1300", date: "2026-10-01", category: "models", title: "GLM 5.3",
    text: "[GLM 5.3](https://nano-gpt.com/conversation?model=z-ai%2Fglm-5.3) is new." };
  const launchKimi = { id: "1301", date: "2026-10-02", category: "models", title: "Kimi K3",
    text: "[Kimi K3](https://nano-gpt.com/conversation?model=moonshotai%2Fkimi-k3) is new." };
  const groups = groupPending(selectPending([card, launchKimi, launchGlm], ["id:1301", "id:1300", "2026-10-02|moonshotai/kimi-k3", "2026-10-01|z-ai/glm-5.3"]));
  const line = groups[0] && groups[0].text;
  check("provider card → NanoGPT provider update line", typeof line === "string" && line.startsWith("NanoGPT provider update: ") && !/New LLM model/.test(line) && /part of NanoGPT/.test(line), line);

  // Same card alone, with no history: its models are unknown, so it is not provider-only.
  const lone = groupPending(selectPending([card], []));
  check("provider card with unknown models via selectPending → not a provider line", lone[0] && !/^NanoGPT provider update/.test(lone[0].text), lone[0] && lone[0].text);
}
// (a) A launch claim inside the provider sentence itself is still a launch.
{
  const inside = { id: "9010", date: "2026-10-27", category: "news", title: "RunAnywhere: More Model Choices",
    text: "[RunAnywhere](https://nano-gpt.com/provider/runanywhere) is now available through the provider selector for the newly launched [Zeta 9](https://nano-gpt.com/conversation?model=zeta%2Fzeta-9)." };
  check("launch wording inside the provider sentence → intent new", classifyCard({ ...inside, knownSlugs: ["zeta/zeta-9"] }).intent === "new", classifyCard({ ...inside, knownSlugs: ["zeta/zeta-9"] }).intent);
}

// Mixed case: provider info AND a newly launched model must stay "new".
{
  const mixed = { id: "9001", date: "2026-10-27", category: "news", title: "RunAnywhere: Fast Inference and More Model Choices",
    text: "[RunAnywhere](https://nano-gpt.com/provider/runanywhere) is now available through the provider selector for [GLM 5.3](https://nano-gpt.com/conversation?model=z-ai%2Fglm-5.3). We also launched [Zeta 9](https://nano-gpt.com/conversation?model=zeta%2Fzeta-9), a new model." };
  check("mixed provider + new model → intent new", classifyCard(mixed).intent === "new", classifyCard(mixed).intent);
  const newTitle = { ...mixed, id: "9002", title: "New: Zeta 9 via RunAnywhere", text: "[RunAnywhere](https://nano-gpt.com/provider/runanywhere) is now available through the provider selector for [Zeta 9](https://nano-gpt.com/conversation?model=zeta%2Fzeta-9)." };
  check("provider card with launch title → intent new", classifyCard(newTitle).intent === "new", classifyCard(newTitle).intent);
  const unseen = { ...newTitle, id: "9003", title: "RunAnywhere: More Model Choices", knownSlugs: ["z-ai/glm-5.3"] };
  check("provider card linking an unseen model → intent new", classifyCard(unseen).intent === "new", classifyCard(unseen).intent);
  const known = { ...unseen, id: "9004", knownSlugs: ["zeta/zeta-9"] };
  check("provider card linking only known models → provider", classifyCard(known).intent === "provider", classifyCard(known).intent);
}

// Through the real sync entry point (--dry-run, fixtures via env; no network,
// no writes): the production path must feed known models into the classifier.
{
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync: wf } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "nanogpt-sync-"));
  const SYNC = join(dirname(fileURLToPath(import.meta.url)), "sync-nanogpt-model-updates.mjs");
  const ts = (d) => Math.floor(Date.parse(d + "T00:00:00Z") / 1000);
  const catalog = { data: [
    { id: "z-ai/glm-5.3", created: ts("2026-08-14") },
    { id: "minimax/MiniMax-M3:thinking", created: ts("2026-06-01") },
    { id: "zeta/zeta-9", created: ts("2026-10-27") },   // created the same day: a launch
  ] };
  const providerText = (extra) => "[RunAnywhere (Wally)](https://nano-gpt.com/provider/runanywhere) is now available through the provider selector for "
    + (extra || "") + "[GLM 5.3](https://nano-gpt.com/conversation?model=z-ai%2Fglm-5.3) and [MiniMax M3 Thinking](https://nano-gpt.com/conversation?model=minimax%2FMiniMax-M3%3Athinking).";
  const runSync = (name, cards, cat) => {
    const cf = join(dir, name + ".cards.json"), sf = join(dir, name + ".seen.json"), kf = join(dir, name + ".catalog.json");
    wf(cf, JSON.stringify(cards)); wf(sf, JSON.stringify({ seen: ["id:1000", "2026-09-01|old/model"] }));
    wf(kf, cat === undefined ? JSON.stringify(catalog) : cat);
    return execFileSync(process.execPath, [SYNC, "--dry-run", "--no-translate"], { encoding: "utf8",
      env: { ...process.env, NANOGPT_UPDATES_FIXTURE: cf, NANOGPT_SEEN_FILE: sf, NANOGPT_CATALOG_FIXTURE: kf, NOODLE_SYNC_AUTO_PUSH: "" } });
  };
  const base = { date: "2026-10-27", category: "news", title: "RunAnywhere: Fast Inference and More Model Choices" };
  const dry = (out) => (out.match(/\[dry-run\] 2026-10-27 — (.*)/) || [])[1] || "";
  let out = runSync("provider", [{ ...base, id: "1379", text: providerText() }]);
  check("sync entry: 1379-shaped card with catalog-known models → NanoGPT provider update", /^NanoGPT provider update: /.test(dry(out)), dry(out) || out);
  out = runSync("inside", [{ ...base, id: "1380", text: providerText("the newly launched [Zeta 9](https://nano-gpt.com/conversation?model=zeta%2Fzeta-9), ") }]);
  check("sync entry: launch wording inside the provider sentence → not provider", dry(out) && !/^NanoGPT provider update/.test(dry(out)), dry(out) || out);
  out = runSync("unseen", [{ ...base, id: "1381", text: providerText("[Zeta 9](https://nano-gpt.com/conversation?model=zeta%2Fzeta-9), ") }]);
  check("sync entry: provider card linking a model the catalog dates to the card's day → not provider", dry(out) && !/^NanoGPT provider update/.test(dry(out)), dry(out) || out);
  out = runSync("nocatalog", [{ ...base, id: "1382", text: providerText() }], "not json");
  check("sync entry: catalog unavailable → errs toward new models", dry(out) && !/^NanoGPT provider update/.test(dry(out)), dry(out) || out);
}

// Current upstream wording must not turn changes to existing models into launches.
{
  const model = "[Existing Model](https://nano-gpt.com/conversation?model=existing)";
  for (const title of ["Fable Latest Now Uses Claude Fable 5.2", "Artemis 31B v1.2 Included in Subscription", "Animated GIFs With GPT Image 2.6 in Studio", "OrcaCyber Models Get Their Own IDs"]) {
    const line = lineFor({ id: title, date: "2026-11-10", title, text: `${model} now supports this feature.` });
    check(`${title} is an update, not a launch`, line?.startsWith("Updated:"), line);
  }
  check("removed quantization UI label is not a model retirement", classifyCard({
    id: "1448", date: "2026-11-07", title: "Quantization Removed From Auto",
    text: "The Auto row in provider lists no longer shows a quantization label."
  }).skip === true);
}

// The scheduled freshness mode fails closed and never writes, even with auto-push set.
{
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "nanogpt-freshness-"));
  const paths = ["updates.json", "changelog.html", "feed.xml", "scripts/nanogpt-model-updates-seen.json"];
  const before = paths.map(p => readFileSync(join(root, p), "utf8"));
  try {
    const cards = join(dir, "cards.json"), seen = join(dir, "seen.json"), catalog = join(dir, "catalog.json");
    writeFileSync(catalog, JSON.stringify({ data: [] }));
    const card = { id: "freshness-test", date: "2026-11-10", title: "New test model", text: "[Test](https://nano-gpt.com/conversation?model=test) is now available." };
    const run = (items, keys) => {
      writeFileSync(cards, JSON.stringify(items)); writeFileSync(seen, JSON.stringify({ seen: keys }));
      return spawnSync(process.execPath, [join(root, "scripts/sync-nanogpt-model-updates.mjs"), "--check", "--no-translate"], { encoding: "utf8", env: { ...process.env, NANOGPT_UPDATES_FIXTURE: cards, NANOGPT_SEEN_FILE: seen, NANOGPT_CATALOG_FIXTURE: catalog, NOODLE_SYNC_AUTO_PUSH: "1" } });
    };
    check("freshness check fails for pending cards", run([card], []).status === 1);
    check("freshness check succeeds when caught up", run([card], ["id:freshness-test"]).status === 0);
    check("freshness check fails for empty upstream", run([], []).status === 1);
    check("freshness check never changes feed artifacts", paths.every((p, i) => readFileSync(join(root, p), "utf8") === before[i]));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

// Long announcements should stop between list items, not mid-phrase.
{
  const qwen = "Built on Qwen4 35B A3B (35B total, 3B active parameters) with runtime FP8 abliteration, it supports text and image inputs, tool calling, parallel tool calls, structured outputs, prompt caching, and toggleable reasoning (off by default; low, medium, high, or max effort) across a 1,048,576-token context window and up to 32,768 output tokens.";
  const expected = "Built on Qwen4 35B A3B (35B total, 3B active parameters) with runtime FP8 abliteration, it supports text and image inputs, tool calling, parallel tool calls, structured outputs, prompt caching…";
  const got = trimDetail(qwen);
  check("long description stops between complete list items", got === expected, got);

  const numeric = "This model generates detailed images with a maximum context of 1,048,576 tokens and accepts reference images, sketches, and layouts, while producing " + "very ".repeat(30) + "long output.";
  const numericExpected = "This model generates detailed images with a maximum context of 1,048,576 tokens and accepts reference images, sketches, and layouts…";
  const numericGot = trimDetail(numeric);
  check("long description keeps complete clauses", numericGot === numericExpected, numericGot);

  const paren = "Create cinematic videos from text prompts or reference images using a unified generation pipeline that supports " + "native audio and camera controls ".repeat(2) + "(including slow motion, tracking shots, dramatic lighting, and many other camera movements with detailed control over every frame) and saves the result.";
  const parenGot = trimDetail(paren);
  check("long description does not cut inside a parenthetical", (parenGot.match(/\(/g) || []).length === (parenGot.match(/\)/g) || []).length && parenGot.length <= 218 && parenGot.endsWith("…"), parenGot);

  const plainLong = "Generate detailed illustrations from written descriptions while preserving the appearance of characters clothing locations lighting and artistic styles across many different scenes" + " additional scenes".repeat(8);
  const plainGot = trimDetail(plainLong);
  const plainPrefix = plainGot.slice(0, -1);
  check("long description without clauses falls back to a word boundary", plainGot.length <= 218 && plainGot.endsWith("…") && plainLong.startsWith(plainPrefix) && /\s/.test(plainLong[plainPrefix.length]), plainGot);

  const edge = "Start " + "x".repeat(105) + " " + "y".repeat(99) + " and " + "z".repeat(30);
  const edgeGot = trimDetail(edge);
  check("fallback removes a dangling conjunction", edgeGot === "Start " + "x".repeat(105) + " " + "y".repeat(99) + "…", edgeGot);

  const short = "Generate images with native transparent backgrounds. Edit existing pictures.";
  check("short description stays unchanged", trimDetail(short) === short);
  const exact = "a".repeat(109) + " " + "b".repeat(109) + ".";
  check("description at the length limit stays unchanged", trimDetail(exact) === exact);
  const sentences = "A".repeat(120) + ". " + "B".repeat(120) + ".";
  check("later sentences are dropped when they do not fit", trimDetail(sentences) === "A".repeat(120) + ".");
}

if (fail) {
  console.error(`\n✗ sync-nanogpt-model-updates: ${fail} assertion(s) failed.`);
  process.exit(1);
}
console.log("✓ sync-nanogpt-model-updates");
