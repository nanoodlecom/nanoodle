#!/usr/bin/env node
// Watch NanoGPT's public changelog for new model announcements (chat/LLM, image,
// video, audio) plus retirements and pricing notes, and mirror them into
// nanoodle's own 📣 updates.json — because nanoodle's nodes pull their model
// lists straight from NanoGPT's catalogs, so a model NanoGPT adds is a model
// nanoodle users can use *today*, and they should hear about it without us
// shipping a code change.
//
// Classification is by markdown/HTML model links, NOT by NanoGPT's category
// field (Wan 3.0 Prime is category=models but links to /media?mode=video):
//   conversation?model=          → chat / LLM
//   /media?mode=image|video|audio → image / video / audio
//   no subject-model link + title matches retir/deprecat/remov/sunset → retired
//   no model link + title matches price/pricing/cheaper/discount → pricing
//   community / infra / developers / news with no model link → skip
//   "try [replacement]" links are substitutes, never the Retired: headline
//
// Intent comes from the TITLE before the line is composed:
//   retired/deprecated/removed  → "Retired: …"
//   now use / default / upgraded / returns → "Updated: …" (not "New LLM models")
//   price/pricing/cheaper/discount → "Pricing: …"
//   a /provider/ link or "provider selector" in the body → "NanoGPT provider update: …"
//     (a new NanoGPT inference provider for existing models, never "New … models")
//   else → "New LLM/image/video/audio model(s): …" matching the link kind
//
// Source of truth is GET https://nano-gpt.com/api/updates (public JSON, paginated
// with ?offset=&limit=). The updates *page* is a Next.js client-rendered app, so
// if the JSON endpoint fails or returns empty we fall back to a real headless
// browser (--dump-dom) rather than silently no-op — a NanoGPT deploy must not
// stop the cron.
//
// State: scripts/nanogpt-model-updates-seen.json tracks API ids and fallback
// keys for cards already covered in the nanoodle changelog, so reruns never
// double-add (an id: key also survives a title edit). Existing chat date|slug
// keys are kept. The first run that understands media/retired/pricing only
// ingests those cards with date >= 2026-08-01 (the chat path stays as-is,
// already walked); after that we walk newest-first, skipping already-seen API
// ids so a missing card between seen neighbors can still backfill.
//
// Usage (safe to run repeatedly / on a cron):
//   node scripts/sync-nanogpt-model-updates.mjs                 # writes+commits if anything new; no-op otherwise
//   node scripts/sync-nanogpt-model-updates.mjs --check         # read-only; fail if announcements are missing
//   node scripts/sync-nanogpt-model-updates.mjs --dry-run       # never writes/commits, just reports
//   node scripts/sync-nanogpt-model-updates.mjs --no-translate  # skip the i18n backfill (no API spend)
//   node scripts/sync-nanogpt-model-updates.mjs --no-commit     # write updates.json + changelog artifacts but don't touch git
//   node scripts/sync-nanogpt-model-updates.mjs --push          # also push, after a clean rebase onto origin
//
// Translation spends NanoGPT credits (see scripts/translate-updates.mjs) — set
// NANOGPT_API_KEY in the environment for that step, or pass --no-translate.
// Pushing is opt-in (--push, or NOODLE_SYNC_AUTO_PUSH=1 for cron use) and only
// ever fast-rebases onto origin first; a non-clean rebase aborts and leaves the
// commit local instead of forcing anything.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  alreadyAnnounced,
  cardsFromHtml,
  fetchApiUpdates,
  groupPending,
  selectPending,
  catalogCreatedMap,
  shouldStopFetching,
} from "./lib/nanogpt-updates.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// Test hooks (used by scripts/check-sync-nanogpt-model-updates.mjs with --dry-run):
// NANOGPT_SEEN_FILE swaps the seen file, NANOGPT_UPDATES_FIXTURE replaces the
// network fetch with a JSON array of cards. Neither is set in production.
const SEEN_FILE = process.env.NANOGPT_SEEN_FILE || join(root, "scripts", "nanogpt-model-updates-seen.json");
const FIXTURE_FILE = process.env.NANOGPT_UPDATES_FIXTURE || "";
const CATALOG_FIXTURE = process.env.NANOGPT_CATALOG_FIXTURE || "";
const CATALOG_URL = "https://nano-gpt.com/api/v1/models";

// Known models for the provider-only check: NanoGPT's public catalog with
// each model's `created` date. No key is sent. On failure we fall back to the
// feed + seen file only, which errs toward "new models" (never hides a launch).
async function loadCatalogCreated() {
  try {
    const json = CATALOG_FIXTURE ? JSON.parse(readFileSync(CATALOG_FIXTURE, "utf8"))
      : await (await fetch(CATALOG_URL, { signal: AbortSignal.timeout(20000) })).json();
    const map = catalogCreatedMap(json);
    log(`catalog: ${map.size} model(s) with created dates`);
    return map;
  } catch (e) {
    log(`catalog unavailable (${e.message}) — provider check uses feed + seen only`);
    return null;
  }
}
const UPDATES_URL = "https://nano-gpt.com/updates";
const API_URL = "https://nano-gpt.com/api/updates";

const argv = process.argv.slice(2);
const usage = "Usage: node scripts/sync-nanogpt-model-updates.mjs [--check | --dry-run] [--no-translate] [--no-commit] [--push] [--include-announced]";
if (argv.includes("--help") || argv.includes("-h")) {
  console.log(usage);
  process.exit(0);
}
const unknown = argv.find(arg => !["--check", "--dry-run", "--no-translate", "--no-commit", "--push", "--include-announced"].includes(arg));
if (unknown !== undefined) {
  console.error("Unknown argument:", unknown);
  console.error(usage);
  process.exit(2);
}
const checkOnly = argv.includes("--check");
const dryRun = checkOnly || argv.includes("--dry-run");
const noTranslate = argv.includes("--no-translate");
const noCommit = argv.includes("--no-commit");
const includeAnnounced = argv.includes("--include-announced");
const doPush = argv.includes("--push") || process.env.NOODLE_SYNC_AUTO_PUSH === "1";

function log(msg) { console.log(`[sync-nanogpt-model-updates] ${msg}`); }

// --- 1. Load cards: JSON first, dump-dom only if that fails -------------------
const BROWSERS = [
  "google-chrome", "google-chrome-stable", "chromium-browser", "chromium",
  "/opt/microsoft/msedge/msedge", "microsoft-edge",
];

function findBrowser() {
  for (const bin of BROWSERS) {
    try {
      execFileSync(bin, ["--version"], { stdio: ["ignore", "ignore", "ignore"] });
      return bin;
    } catch { /* try next */ }
  }
  return null;
}

function renderUpdatesPage() {
  const bin = findBrowser();
  if (!bin) {
    throw new Error(
      "No headless browser found (tried: " + BROWSERS.join(", ") + "). " +
      "JSON /api/updates failed and the HTML page is client-rendered — a real browser is required for the fallback."
    );
  }
  log(`rendering ${UPDATES_URL} via ${bin} (JSON fallback) …`);
  const html = execFileSync(bin, [
    "--headless", "--disable-gpu", "--no-sandbox",
    "--virtual-time-budget=15000", "--dump-dom", UPDATES_URL,
  ], { maxBuffer: 20 * 1024 * 1024, timeout: 45000, encoding: "utf8" });
  if (!html || html.length < 1000) throw new Error("rendered page came back empty/too small — site may have changed");
  return html;
}

async function loadCards(seen) {
  if (FIXTURE_FILE) {
    const cards = JSON.parse(readFileSync(FIXTURE_FILE, "utf8"));
    log(`loaded ${cards.length} card(s) from fixture`);
    return { source: "fixture", cards };
  }
  try {
    const cards = await fetchApiUpdates(fetch, {
      url: API_URL,
      shouldStop: (all, batch) => shouldStopFetching(all, seen, batch),
    });
    if (cards.length) {
      log(`fetched ${cards.length} card(s) from ${API_URL}`);
      return { source: "api", cards };
    }
    log("API returned no cards — falling back to dump-dom");
  } catch (e) {
    log(`API unavailable (${e.message}) — falling back to dump-dom`);
  }
  const html = renderUpdatesPage();
  const cards = cardsFromHtml(html);
  log(`parsed ${cards.length} card(s) from the rendered page`);
  return { source: "html", cards };
}

// --- 2. State (seen set) ------------------------------------------------------
function loadSeen() {
  if (!existsSync(SEEN_FILE)) return { seen: [] };
  try {
    const data = JSON.parse(readFileSync(SEEN_FILE, "utf8"));
    return { seen: Array.isArray(data.seen) ? data.seen : [] };
  } catch {
    log(`WARNING: ${SEEN_FILE} is corrupt — treating as empty (first-run bootstrap rules apply)`);
    return { seen: [] };
  }
}

function saveSeen(seenSet, keptKeys) {
  // Newest-known first; cap growth — we only ever need enough history to find
  // the walk-stop point, not a full permanent audit log (git history has that).
  const merged = [...keptKeys, ...seenSet].filter((k, i, a) => a.indexOf(k) === i).slice(0, 500);
  writeFileSync(SEEN_FILE, JSON.stringify({
    _comment: "Tracks NanoGPT /updates entries already folded into ../updates.json. " +
      "Uses id:<api-id> plus date|slug for launches and date|intent|title for price and retirement events. " +
      "See scripts/sync-nanogpt-model-updates.mjs. Do not hand-edit unless backfilling/correcting history.",
    seen: merged,
  }, null, 2) + "\n");
}

// --- main ---------------------------------------------------------------------
async function main() {
  const { seen } = loadSeen();
  const { source, cards } = await loadCards(seen);
  log(`found ${cards.length} announcement(s) via ${source}`);
  if (!cards.length) {
    if (checkOnly) throw new Error("Freshness audit incomplete: upstream returned no announcement cards.");
    log("nothing to do — either NanoGPT posted none recently, or both the JSON API and the page markup failed.");
    process.exit(0);
  }

  const pending = selectPending(cards, seen, { catalogCreated: await loadCatalogCreated() });
  if (!pending.length) {
    log("no new model / retirement / pricing cards since the last check. Nothing to do.");
    process.exit(0);
  }

  const allGroups = groupPending(pending);
  // Cards a hand-written entry already announced are recorded as seen below but
  // not added again (pass --include-announced to add them anyway).
  // Fixture runs (CI pins) compare against NANOGPT_UPDATES_JSON only, never the live file.
  const UPDATES_FILE = process.env.NANOGPT_UPDATES_JSON || (FIXTURE_FILE ? null : join(root, "updates.json"));
  let existing = [];
  if (UPDATES_FILE) try { existing = JSON.parse(readFileSync(UPDATES_FILE, "utf8")); } catch { existing = []; }
  const groups = [];
  for (const g of allGroups) {
    const hit = includeAnnounced ? null : alreadyAnnounced(g, existing);
    if (hit) log(`  [already announced] ${g.date} — ${g.titles.join(" & ")} (updates.json ${hit.date}: "${hit.text.slice(0, 60)}…")`);
    else groups.push(g);
  }
  if (!groups.length) {
    if (dryRun) {
      log(`all ${allGroups.length} pending line(s) are already announced in updates.json; a real run only records them as seen.`);
      process.exit(0);
    }
    saveSeen(seen, pending.flatMap(p => p.keys));
    log(`all ${allGroups.length} pending line(s) were already announced; recorded them in ${SEEN_FILE} (nothing to add).`);
    process.exit(0);
  }
  log(`${pending.length} new card(s) → ${groups.length} changelog line(s): ${groups.map(g => g.titles.join(" & ")).join("; ")}`);

  if (dryRun) {
    for (const g of groups) log(`  [dry-run] ${g.date} — ${g.text}`);
    if (checkOnly) log("Freshness audit failed: run the sync and publish the missing announcements.");
    process.exit(checkOnly ? 1 : 0);
  }

  // Oldest-of-the-batch first so newest ends up on top; --day-end keeps mirrored
  // model news below any hand-written product update sharing the same date.
  for (const g of [...groups].reverse()) {
    execFileSync("node", [join(root, "scripts", "add-update.mjs"), "--day-end", g.date, g.text], { stdio: "inherit" });
  }

  saveSeen(seen, pending.flatMap(p => p.keys));
  log(`wrote ${groups.length} line(s) to updates.json and updated ${SEEN_FILE}`);

  // --- 3. Validate + regenerate public /changelog artifacts --------------------
  // The in-app 📣 panel reads updates.json live; the public page and Atom feed
  // are generated. Skipping this is how /changelog froze at 5 August while
  // updates.json kept growing.
  execFileSync("node", [join(root, "scripts", "check-updates.mjs")], { stdio: "inherit" });
  execFileSync("node", [join(root, "scripts", "gen-changelog.mjs")], { stdio: "inherit" });

  // --- 4. Translate (spends credits) -------------------------------------------
  if (!noTranslate) {
    if (!process.env.NANOGPT_API_KEY) {
      log("NANOGPT_API_KEY not set — skipping translation (entries ship English-only for now). Run scripts/translate-updates.mjs by hand later.");
    } else {
      log("backfilling translations …");
      execFileSync("node", [join(root, "scripts", "translate-updates.mjs")], { stdio: "inherit" });
    }
  } else {
    log("--no-translate: skipping i18n backfill.");
  }

  // --- 5. Commit --------------------------------------------------------------
  if (noCommit) {
    log("--no-commit: leaving changes uncommitted.");
    process.exit(0);
  }

  const NOODLE_SKIP_UPDATE_HOOK = { ...process.env, NOODLE_SKIP_UPDATE_HOOK: "1" }; // our own commit already carries updates.json — don't let post-commit re-fire
  execFileSync("git", ["add", "updates.json", SEEN_FILE, "changelog.html", "feed.xml"], { cwd: root, stdio: "inherit" });
  const summary = groups.map(g => g.titles.join(" & ")).join(", ");
  const message = `chore(updates): NanoGPT model sync — ${summary}\n\nAuto-generated by scripts/sync-nanogpt-model-updates.mjs from ${source === "api" ? API_URL : UPDATES_URL}.`;
  execFileSync("git", ["commit", "-m", message], { cwd: root, stdio: "inherit", env: NOODLE_SKIP_UPDATE_HOOK });
  log("committed.");

  // --- 6. Push (opt-in: --push or NOODLE_SYNC_AUTO_PUSH=1) --------------------
  // Only ever fast-forwards onto origin/main first — if main has moved in a way
  // that doesn't cleanly rebase, we bail and leave the commit local rather than
  // force anything or risk clobbering concurrent work.
  if (!doPush) {
    log("not pushing (pass --push or set NOODLE_SYNC_AUTO_PUSH=1 to push automatically). Commit is local on this branch.");
    process.exit(0);
  }

  try {
    // NOODLE_SYNC_PUSH_BRANCH pins the push target regardless of the checked-out
    // branch name — the cron worktree sits on a local "cron-sync" branch but must
    // land its commits on origin/main.
    const branch = process.env.NOODLE_SYNC_PUSH_BRANCH
      || execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    execFileSync("git", ["fetch", "origin", branch], { cwd: root, stdio: "inherit" });
    execFileSync("git", ["rebase", `origin/${branch}`], { cwd: root, stdio: "inherit" });
    execFileSync("git", ["push", "origin", `HEAD:${branch}`], { cwd: root, stdio: "inherit" });
    log(`pushed to origin/${branch}.`);
  } catch (e) {
    try { execFileSync("git", ["rebase", "--abort"], { cwd: root, stdio: "ignore" }); } catch { /* nothing to abort */ }
    log(`WARNING: push failed (${e.message.split("\n")[0]}) — commit remains local; resolve and push by hand.`);
    process.exit(1);
  }
}

main().catch(err => {
  console.error(`[sync-nanogpt-model-updates] ${err && err.stack || err}`);
  process.exit(1);
});
