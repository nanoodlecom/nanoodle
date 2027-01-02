// Shared parser for scripts/sync-nanogpt-model-updates.mjs.
//
// NanoGPT's public changelog is JSON at GET /api/updates (paginated). Each card
// has markdown `text` with links to conversation?model= (chat/LLM) or
// /media?mode=image|video|audio&model= (media). NanoGPT's own `category` field
// is messy (Wan 3.0 Prime is category=models but links to /media?mode=video),
// so we classify by those URLs — never by category.
//
// Body links are not always the subject. Retirement cards often name the
// dropped models in the title / opening sentence, then point at still-live
// alternatives with "try [Gemma 4 12B](...)". Those replacement links must
// not become the "Retired: …" headline or date|slug seen keys — that is how
// 2026-09-10's Ornith / Qwen 3.6 retirement shipped as Gemma 4 12B & Qwen 3.8
// 27B Uncensored (the suggested substitutes). Retired headlines prefer the
// API title unless a remaining subject link's name also appears in the title.
//
// The HTML dump-dom path is a fallback only: same card shape, no API id. This
// module is the source of truth for classify / compose / seen-walk so the
// checker can pin behaviour against a fixture with zero network.

export const MEDIA_FLOOR_DATE = "2026-08-01";
export const BOOTSTRAP_FLOOR_SLUG = "tencent/hy3";
export const ID_PREFIX = "id:";

export const MONTHS = {
  January: "01", February: "02", March: "03", April: "04", May: "05", June: "06",
  July: "07", August: "08", September: "09", October: "10", November: "11", December: "12",
};

// NanoGPT also links new launches as /chat?model= (GPT-6.1 Terra, 2026-10-26) and
// /studio/image|video|audio?model= (Qwen Image 3 Uncensored, 2026-10-25); the
// classifier used to skip those cards, so the launches never reached 📣.
// 2026-11-05 (#1435 GPT Image 2.6 Flare & Sunburst): NanoGPT also links bare
// /media?model= with no mode=. Those parse as kind "media" and classifyCard
// resolves image/video/audio from the card's own words (mediaKindFromText).
const MODEL_PATH_RE = /(?:https?:\/\/nano-gpt\.com)?\/?((?:conversation|chat)\?model=|media\?mode=(image|video|audio)&(?:amp;)?model=|studio\/(image|video|audio)\?model=|media\?model=)([^)\s"'&]+)/i;

export function seenKeyForId(id) {
  return id != null && String(id) !== "" ? `${ID_PREFIX}${id}` : null;
}

export function seenKeyForSlug(date, slug) {
  return `${date}|${slug}`;
}

export function hasSeenApiIds(seen) {
  return (seen || []).some(k => typeof k === "string" && k.startsWith(ID_PREFIX));
}

export function parseDate(raw) {
  if (!raw) return null;
  const iso = String(raw).match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  const m = String(raw).match(/(\w+)\s+(\d+),\s+(\d+)/);
  if (!m) return null;
  const mon = MONTHS[m[1]];
  if (!mon) return null;
  return `${m[3]}-${mon}-${String(m[2]).padStart(2, "0")}`;
}

export function stripTags(s) {
  return String(s || "").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').trim();
}

export function markdownToPlain(text) {
  return String(text || "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function decodeSlug(raw) {
  const cleaned = String(raw || "").replace(/&amp;/g, "&").replace(/&quot;/g, "").trim();
  try { return decodeURIComponent(cleaned); } catch { return cleaned; }
}

export function isProviderCard(text) {
  const t = String(text || "");
  return /nano-gpt\.com\/provider\//i.test(t) || /\bprovider (?:selector|option|picker)\b/i.test(t);
}

export function titleIntent(title) {
  const t = String(title || "").toLowerCase();
  // "remov" must be the verb (removed/removal/removing), not a product noun:
  // 2026-10-01's "HeyGen Video 1 and Video Music Remover" launch shipped as
  // "Retired: …" because /remov/ matched "Remover".
  // "availability changes" (NanoGPT #1423 / #1417) is retirement guidance, not a
  // launch — distinct from "now available" product nouns, which stay "new".
  if (/retir|deprecat|\bremov(?:e|ed|es|al|ing)\b|sunset|\bavailability changes?\b/.test(t)) return "retired";
  if (/\bnow uses?\b|\bincluded in (?:the )?subscription\b|^animated gifs? with\b|\bmodels get their own ids\b|\bdefault\b|\bupgraded\b|\breturns\b/.test(t)) return "updated";
  if (/\bpric(?:e|es|ing)\b|\bcheaper\b|\bdiscount\b|\b\d+%\s*off\b/.test(t)) return "pricing";
  return "new";
}

// "For X, try [Y]" / "try [A] or [B]" / "recommend switching to [Y]" —
// Y/A/B are substitutes, not the subject. NanoGPT #1423 said "deprecated …
// recommend switching to [MiMo V2.6 Pro]"; without the switch(ing) to prefix
// that recommendation became the "New LLM model" headline.
export function isReplacementLinkPrefix(prefix) {
  const plain = String(prefix || "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trimEnd();
  if (/\btry(?:\s+the)?$/i.test(plain)) return true;
  if (/\b(?:recommend(?:ed)?\s+)?switch(?:ing)?\s+to$/i.test(plain)) return true;
  if (!/\btry\b/i.test(plain) || !/(?:,|and|or|&)$/i.test(plain)) return false;
  const afterTry = plain.slice(plain.toLowerCase().lastIndexOf("try"));
  return !/[.!?]\s+\S/.test(afterTry);
}

export function extractMarkdownModelLinks(text) {
  const models = [];
  const raw = String(text || "");
  const re = /\[([^\]]+)\]\(([^)]+)\)/g;
  let m;
  while ((m = re.exec(raw))) {
    const parsed = parseModelUrl(m[2]);
    if (parsed) {
      models.push({
        name: m[1].trim() || parsed.slug,
        slug: parsed.slug,
        kind: parsed.kind,
        replacement: isReplacementLinkPrefix(raw.slice(0, m.index)),
      });
    }
  }
  return models;
}

export function extractHtmlModelLinks(html) {
  const models = [];
  const raw = String(html || "");
  const re = /<a\s+[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(raw))) {
    const parsed = parseModelUrl(m[1]);
    if (parsed) {
      const name = stripTags(m[2]) || parsed.slug;
      models.push({
        name,
        slug: parsed.slug,
        kind: parsed.kind,
        replacement: isReplacementLinkPrefix(raw.slice(0, m.index)),
      });
    }
  }
  return models;
}

export function parseModelUrl(url) {
  const m = String(url || "").match(MODEL_PATH_RE);
  if (!m) return null;
  const kind = /^(conversation|chat)\?/i.test(m[1]) ? "chat" : (m[2] || m[3] || "media").toLowerCase();
  const slug = decodeSlug(m[4]);
  if (!slug) return null;
  return { slug, kind };
}

// A bare /media?model= link carries no mode, so read the card: the title wins,
// then the body. Video before audio before image, because video cards often say
// "turns an image into video" and audio cards rarely mention video. Default image.
export function mediaKindFromText(title, text) {
  const pick = (t) => {
    const s = String(t || "");
    if (/\b(video|videos|footage|clip|clips|film|films|movie|movies|animation)\b/i.test(s)) return "video";
    if (/\b(audio|music|song|songs|voice|speech|sound|sfx|tts)\b/i.test(s)) return "audio";
    if (/\b(image|images|photo|photos|picture|pictures|gif|gifs)\b/i.test(s)) return "image";
    return null;
  };
  return pick(title) || pick(text) || "image";
}

function cardKindFromModels(models) {
  if (!models.length) return null;
  const kinds = models.map(m => m.kind);
  const first = kinds[0];
  if (kinds.every(k => k === first)) return first;
  return first; // mixed (rare): first link wins
}

function fallbackTitleKey(date, intent, title) {
  const slug = String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "untitled";
  return `${date}|${intent}|${slug}`;
}

function stripRetiredSuffix(title) {
  return String(title || "").replace(/\s+(retired|deprecated|removed|sunset)s?\s*$/i, "").trim();
}

function nameInTitle(title, name) {
  const n = String(name || "").trim().toLowerCase();
  return Boolean(n) && String(title || "").toLowerCase().includes(n);
}

function subjectModels(title, models, intent) {
  const list = (models || []).filter(m => !m.replacement);
  if (intent !== "retired") return list;
  const cleaned = stripRetiredSuffix(title) || title;
  const mentioned = list.filter(m => nameInTitle(cleaned, m.name));
  return mentioned.length ? mentioned : [];
}

// Generic "Model Availability Changes" cards (#1417 / #1423) often have no
// subject-model links — only list pages or a replacement. Pull the retired
// subjects from the body bullets so the changelog headline names them.
export function availabilitySubjectTitles(title, description) {
  if (!/\bavailability changes?\b/i.test(String(title || ""))) return null;
  const text = String(description || "");
  let raw = [];
  // Prefer real newline bullets. A single flattened line matching ^- … must NOT
  // win here: markdownToPlain turns "- A. - B." into one line, and .+? would
  // swallow the later bullets.
  if (/\n/.test(text)) {
    for (const line of text.split(/\n+/)) {
      const m = line.match(/^\s*[-•*]\s+(.+?)\s*$/);
      if (m) raw.push(m[1]);
    }
  }
  if (!raw.length) {
    // Flattened: "lead-in: - item - item" or "- item - item"
    const parts = text.split(/(?:^|\s)-\s+/).map(s => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      raw = /\bfollowing models\b/i.test(parts[0]) || /:\s*$/.test(parts[0])
        ? parts.slice(1)
        : parts;
    }
  }
  const subjects = [];
  for (const b of raw) {
    let s = String(b || "").trim();
    s = s.replace(/\s+(?:If your app|Perplexity)\b[\s\S]*$/i, "").trim();
    const sentence = s.match(/^(.+?[.!?])(?:\s+[A-Z][\s\S]*)?$/);
    if (sentence) s = sentence[1];
    s = s
      .replace(/\s+(?:is|are)\s+no longer available\.?$/i, "")
      .replace(/\s+(?:is|are|has been|have been)\s+deprecated\b[\s\S]*$/i, "")
      .replace(/,?\s+following\b[\s\S]*$/i, "")
      .replace(/\.?\s*$/, "")
      .trim();
    if (s && !/^if your app\b/i.test(s) && !/^perplexity\b/i.test(s) && !/\bfollowing models\b/i.test(s)) subjects.push(s);
  }
  return subjects.length ? subjects : null;
}

function displayTitles(card, models, intent) {
  const title = String(card && card.title || "").trim();
  if (intent === "retired") {
    const cleaned = stripRetiredSuffix(title) || title;
    const mentioned = (models || []).filter(m => nameInTitle(cleaned, m.name));
    if (mentioned.length) return mentioned.map(m => m.name);
    const fromBody = availabilitySubjectTitles(title, card && card.description);
    if (fromBody && fromBody.length) return fromBody;
    return [cleaned];
  }
  if (models.length) return models.map(m => m.name);
  return [title];
}

const LAUNCH_RE = /\b(new|introduc\w*|launch\w*|releas\w*|debut\w*|added|adding|now available|now live|just landed)\b/i;
// The one phrase a provider card is allowed: "<provider> is now available
// through the provider selector" / "added as a (new) provider". Only that
// phrase is neutralised; every sentence, provider sentences included, is then
// scanned for launch wording ("… selector for the new Zeta 9" is a launch).
const PROVIDER_PHRASE_RE = /\b(?:(?:is|are|has been|have been)\s+)?(?:now\s+)?(?:available|added|live)\s+(?:as|through|via|on|in)\s+(?:the\s+|a\s+|an\s+)?(?:new\s+)?(?:inference\s+)?provider(?:\s+(?:selector|option|picker))?\b/gi;
const NEW_PROVIDER_RE = /\b(?:a|an)\s+new\s+(?:inference\s+)?provider\b/gi;
// NanoGPT /api/v1/models → Map(slug → YYYY-MM-DD created).
export function catalogCreatedMap(json) {
  const list = Array.isArray(json) ? json : (json && Array.isArray(json.data) ? json.data : []);
  const out = new Map();
  for (const m of list) {
    if (!m || typeof m.id !== "string" || !Number.isFinite(Number(m.created)) || !Number(m.created)) continue;
    out.set(modelSlugKey(m.id), new Date(Number(m.created) * 1000).toISOString().slice(0, 10));
  }
  return out;
}
export function modelSlugKey(slug) {
  return String(slug || "").toLowerCase();
}
export function addsNewModels(title, rawText, models, knownSlugs) {
  const launch = (t) => LAUNCH_RE.test(String(t || "").replace(PROVIDER_PHRASE_RE, " ").replace(NEW_PROVIDER_RE, " provider "));
  if (launch(title)) return true;
  const sentences = markdownToPlain(String(rawText || "")).split(/(?<=[.!?])\s+|\n+/).filter(Boolean);
  if (sentences.some(launch)) return true;
  if (knownSlugs) {
    const known = new Set([...knownSlugs].map(modelSlugKey));
    if ((models || []).some(m => m && m.slug && !known.has(modelSlugKey(m.slug)))) return true;
  }
  return false;
}

export function classifyCard(card) {
  const date = parseDate(card && card.date);
  const title = card && card.title ? String(card.title).trim() : "";
  const rawText = card && card.text != null ? String(card.text) : "";
  const extracted = Array.isArray(card && card.models) ? card.models : extractMarkdownModelLinks(rawText);
  let intent = titleIntent(title);
  // A removed UI label is not a retired model. This product-only card has no
  // model links and should remain outside the model announcements feed.
  if (!extracted.length && /^quantization removed from auto$/i.test(title)) intent = "updated";
  // 2026-10-27 (#1379): "RunAnywhere … is now available through the provider
  // selector for [GLM 5.3] …" links seven EXISTING models. It adds a NanoGPT
  // inference provider, not models, so it must not read "New LLM models: …".
  // Narrow: provider-only when the card adds NO new models — no launch wording
  // in the title or in any sentence outside the provider sentence, and (when the
  // caller passes card.knownSlugs) every linked model is already known.
  if (intent === "new" && isProviderCard(rawText) && !addsNewModels(title, rawText, extracted, card && card.knownSlugs)) intent = "provider";
  const models = subjectModels(title, extracted, intent);
  const description = markdownToPlain(rawText);
  // "Try it at [nano-gpt.com/media](…?model=longstories%2Fstory-fast)" (#1433):
  // link text that is a URL is not a model name — use the title head instead.
  // Require an alphabetic TLD (…\.com) so dotted version names like Qwen3.8 /
  // GLM-5.3 are not treated as hosts (that used to rewrite "New Model: Qwen3.8"
  // into "New LLM model: New Model").
  for (const m of models) {
    if (/^(?:https?:\/\/)?(?:www\.)?[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:\/\S*)?$/i.test(String(m.name || "").trim())) {
      const head = title.split(/\s*[:—–]\s+|\s+-\s+/)[0].trim();
      m.name = models.length === 1 && head ? head : m.slug;
    }
  }
  let linkKind = cardKindFromModels(models);
  if (linkKind === "media") {
    linkKind = mediaKindFromText(title, description);
    for (const m of models) if (m.kind === "media") m.kind = linkKind;
  }

  let skip = false;
  let kind = linkKind;
  if (/^\d+ new image templates$/i.test(title) && /image templates.{0,100}\bin Studio\b/i.test(description)) {
    // The linked model is already available. These presets are in NanoGPT Studio.
    skip = true;
  } else if (!linkKind) {
    if (intent === "retired") kind = "retired";
    else if (intent === "pricing") kind = "pricing";
    else skip = true;
  }

  const idKey = seenKeyForId(card && card.id);
  const keys = [];
  if (idKey) keys.push(idKey);
  if (!skip && date) {
    // A launch and a price or retirement event can link the same model on the
    // same day. Keep ID-free fallback keys specific to the event in those cases.
    if (!models.length || intent === "pricing" || intent === "retired") {
      keys.push(fallbackTitleKey(date, intent, title));
    } else {
      for (const m of models) keys.push(seenKeyForSlug(date, m.slug));
    }
  }

  return {
    id: card && card.id != null ? String(card.id) : null,
    date,
    title,
    description,
    models,
    kind,       // chat | image | video | audio | retired | pricing | null
    intent,     // new | updated | retired | pricing
    skip,
    keys,
    category: card && (card.category || card.kind) || null,
  };
}

export function isExpansionCard(info) {
  return info.kind === "image" || info.kind === "video" || info.kind === "audio"
    || info.intent === "retired" || info.intent === "pricing";
}

export function isChatPath(info) {
  return info.kind === "chat" && info.intent !== "retired" && info.intent !== "pricing";
}

// Newest-first walk. After the first media expansion (seen file has id: keys)
// already-seen API ids are skipped so a missing older card (e.g. NanoGPT #1417
// sitting between seen neighbors) can still backfill. Until expansion, chat uses
// the existing "stop adding historical chat once we hit a seen date|slug" rule,
// and media/retired/pricing cards are only ingested from MEDIA_FLOOR_DATE onward.
export function selectPending(cards, seen, opts = {}) {
  const seenList = Array.isArray(seen) ? seen : [];
  const seenSet = new Set(seenList);
  const expanded = hasSeenApiIds(seenList);
  const isBootstrap = opts.isBootstrap != null ? opts.isBootstrap : seenList.length === 0;
  const pending = [];
  let hitSeenChat = false;

  // Known models for the provider check (production source): every model a
  // strictly OLDER card in the feed linked (cards arrive newest-first), plus
  // every date|slug in the seen file dated before the card, plus (sync passes
  // opts.catalogCreated from NanoGPT's public /api/v1/models) every catalog
  // model whose `created` date is before the card's date. A provider card
  // linking anything outside that is announcing a model, not just a provider.
  const seenDated = seenList.filter(k => typeof k === "string" && /^\d{4}-\d\d-\d\d\|/.test(k))
    .map(k => ({ date: k.slice(0, 10), slug: modelSlugKey(k.slice(11)) }));
  const olderSlugs = new Array(cards.length);
  { const acc = new Set();
    for (let i = cards.length - 1; i >= 0; i--) {
      olderSlugs[i] = new Set(acc);
      const c = cards[i];
      const links = Array.isArray(c && c.models) ? c.models : extractMarkdownModelLinks(c && c.text != null ? String(c.text) : "");
      for (const m of links) if (m && m.slug) acc.add(modelSlugKey(m.slug));
    } }
  for (let ci = 0; ci < cards.length; ci++) {
    const card = cards[ci];
    const d = parseDate(card && card.date) || "";
    const known = olderSlugs[ci];
    for (const k of seenDated) if (k.date < d) known.add(k.slug);
    if (opts.catalogCreated) for (const [slug, created] of opts.catalogCreated) if (created && created < d) known.add(modelSlugKey(slug));
    const info = classifyCard(card && card.knownSlugs ? card : { ...card, knownSlugs: known });
    if (!info.date) continue;

    const idKey = seenKeyForId(info.id);
    // Skip (do not break): a hard stop at the first seen id blocked backfill of
    // gaps like #1417 when newer neighbors were already recorded.
    if (expanded && idKey && seenSet.has(idKey)) continue;

    if (info.skip) continue;

    const eventHasId = idKey && (info.intent === "pricing" || info.intent === "retired");
    if (!eventHasId && info.keys.some(k => seenSet.has(k))) {
      if (isChatPath(info)) hitSeenChat = true;
      continue;
    }

    if (!expanded) {
      if (isExpansionCard(info) && info.date < MEDIA_FLOOR_DATE) continue;
      if (isChatPath(info)) {
        if (hitSeenChat) continue;
        if (isBootstrap && info.models.some(m => m.slug === BOOTSTRAP_FLOOR_SLUG)) {
          pending.push(info);
          hitSeenChat = true;
          continue;
        }
      }
    }

    pending.push(info);
  }
  return pending;
}

export function trimDetail(description) {
  const parts = (description || "").trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  while (parts.length && /^.{0,80}?\b(?:is|are)(?: now)? available(?: again)?[.!]$/.test(parts[0])) parts.shift();
  const kept = [];
  for (const s of parts) {
    if (kept.length && (kept.join(" ").length + s.length + 1 > 200 || /…$/.test(s))) break;
    kept.push(s);
  }
  let detail = kept.join(" ").replace(/^(?:It(?:'s| is)|They(?:'re| are))\s+/, "");
  if (detail.length > 220) detail = detail.slice(0, 217).replace(/\s+\S*$/, "") + "…";
  return detail;
}

function kindNoun(kind) {
  return kind === "chat" ? "LLM" : kind;
}

function fallbackSentence(titles, intent, kind) {
  const title = titles.join(" & ");
  const plural = titles.length > 1;
  if (intent === "retired") return `${title} ${plural ? "are" : "is"} no longer available.`;
  if (intent === "updated") return `${title} ${plural ? "were" : "was"} updated.`;
  if (intent === "pricing") return `${title} pricing was updated.`;
  const noun = kindNoun(kind) || "LLM";
  return `${title} ${plural ? "are" : "is"} now available for the ${noun} node.`;
}

export function changelogLabel(intent, kind, count) {
  if (intent === "provider") return "NanoGPT provider update";
  if (intent === "retired") return "Retired";
  if (intent === "updated") return "Updated";
  if (intent === "pricing") return "Pricing";
  const noun = kindNoun(kind) || "LLM";
  return count > 1 ? `New ${noun} models` : `New ${noun} model`;
}

export function toChangelogText(titles, description, intent = "new", kind = "chat") {
  const detail = trimDetail(description);
  const title = titles.join(" & ");
  const label = changelogLabel(intent, kind, titles.length);
  if (intent === "provider") {
    // The models already exist; the news is the provider. Say where the choice lives.
    const body = detail || `a new provider option for ${title}.`;
    return `${label}: ${body} The provider selector is part of NanoGPT, not nanoodle; no new models were added.`.replace(/\s+/g, " ").trim();
  }
  const text = detail
    ? `${label}: ${title} — ${detail}`
    : `${label}: ${fallbackSentence(titles, intent, kind)}`;
  return text.replace(/\s+/g, " ").trim();
}

export function groupPending(pending) {
  const groups = [];
  for (const info of pending) {
    const titles = displayTitles(info, info.models, info.intent);
    const g = groups.find(g => g.date === info.date && g.description === info.description &&
      g.intent === info.intent && g.kind === info.kind);
    if (g) {
      g.titles.push(...titles);
      g.keys.push(...info.keys);
    } else {
      groups.push({
        date: info.date,
        description: info.description,
        titles: [...titles],
        intent: info.intent,
        kind: info.kind,
        keys: [...info.keys],
        titles_source: info.title,
      });
    }
  }
  return groups.map(g => ({
    ...g,
    text: toChangelogText(g.titles, g.description, g.intent, g.kind),
  }));
}

// A hand-written updates.json entry can announce a NanoGPT card before the sync
// runs (e.g. "New chat model: GPT-6.3 Astra …" in a product PR). Those PRs don't
// touch nanogpt-model-updates-seen.json, so the next sync would add a second line
// for the same model. A group counts as already announced when every display
// title appears in one model-news entry (New/Updated/Retired/Pricing/provider
// lines, never field notes or feature entries that merely mention a model) dated
// a few days before to a week after the card, with the same intent family.
const MODEL_NEWS_RE = /^(New\b|Updated\b|Retired\b|Retirement\b|Pricing\b|Price\b|NanoGPT provider\b)/i;
const INTENT_RE = { retired: /retir|no longer available|removed|deprecat/i, pricing: /pric|cheaper|discount/i };
function dayOffset(a, b) { return Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86400000); }
export function alreadyAnnounced(group, entries, { daysBefore = 3, daysAfter = 7 } = {}) {
  const titles = (group && group.titles || []).map(t => String(t).trim().toLowerCase()).filter(t => t.length >= 4);
  if (!titles.length || !group.date) return null;
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e || typeof e.text !== "string" || !e.date) continue;
    if (!MODEL_NEWS_RE.test(e.text.trim())) continue;
    const off = dayOffset(e.date, group.date);
    if (Number.isNaN(off) || off < -daysBefore || off > daysAfter) continue;
    const intentRe = INTENT_RE[group.intent];
    if (intentRe && !intentRe.test(e.text)) continue;
    const text = e.text.toLowerCase();
    if (titles.every(t => text.includes(t))) return e;
  }
  return null;
}

export function enclosingParagraphText(html, nearIndex) {
  const pOpen = html.lastIndexOf("<p", nearIndex);
  const pClose = html.indexOf("</p>", nearIndex);
  if (pOpen === -1 || pClose === -1) return null;
  const gt = html.indexOf(">", pOpen);
  if (gt === -1 || gt > pClose) return null;
  return stripTags(html.slice(gt + 1, pClose));
}

// Card-oriented HTML parse (dump-dom fallback). Anchored on Mantine data-size
// attributes, not per-deploy hashed class names. Extracts media + chat links
// from the card HTML so classification still works after stripTags.
export function cardsFromHtml(html) {
  const cards = [];
  const re = /data-size="lg"/g;
  const positions = [];
  let m;
  while ((m = re.exec(html))) positions.push(m.index);
  for (let i = 0; i < positions.length; i++) {
    const start = positions[i];
    const end = i + 1 < positions.length ? positions[i + 1] : html.length;
    const chunk = html.slice(start, end);
    const title = enclosingParagraphText(html, start);
    const smRel = chunk.indexOf('data-size="sm"');
    const xsRel = chunk.indexOf('data-size="xs"');
    const rawSm = smRel !== -1 ? (() => {
      const abs = start + smRel;
      const pOpen = html.lastIndexOf("<p", abs);
      const pClose = html.indexOf("</p>", abs);
      if (pOpen === -1 || pClose === -1) return "";
      return html.slice(pOpen, pClose + 4);
    })() : "";
    const textPlain = rawSm ? stripTags(rawSm) : "";
    const models = extractHtmlModelLinks(rawSm || chunk);
    const dateRaw = xsRel !== -1 ? enclosingParagraphText(html, start + xsRel) : null;
    const date = parseDate(dateRaw);
    if (!title || !date) continue;
    cards.push({
      id: null,
      title,
      text: textPlain,
      date,
      category: null,
      models,
    });
  }
  return cards;
}

// Incremental API pagination helper: newest-first pages until `shouldStop`
// says we have enough, or the endpoint reports no more.
export async function fetchApiUpdates(fetchImpl, opts = {}) {
  const fetchFn = fetchImpl || globalThis.fetch;
  if (typeof fetchFn !== "function") throw new Error("fetch is not available");
  const limit = opts.limit || 50;
  const maxPages = opts.maxPages || 40;
  const shouldStop = opts.shouldStop;
  const base = opts.url || "https://nano-gpt.com/api/updates";
  const headers = { Accept: "application/json", "User-Agent": "nanoodle-changelog-sync" };
  const all = [];
  for (let page = 0; page < maxPages; page++) {
    const offset = page * limit;
    const url = `${base}?offset=${offset}&limit=${limit}`;
    const ac = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(opts.timeoutMs || 15000) : undefined;
    const res = await fetchFn(url, { headers, signal: ac });
    if (!res.ok) throw new Error(`GET ${url} → HTTP ${res.status}`);
    const data = await res.json();
    const batch = data && Array.isArray(data.updates) ? data.updates : [];
    if (!batch.length) {
      if (page === 0) throw new Error("API returned no updates");
      break;
    }
    all.push(...batch);
    if (shouldStop && shouldStop(all, batch, data)) break;
    if (data.hasMore === false) break;
  }
  return all;
}

export function shouldStopFetching(cards, seen, batch) {
  const seenSet = new Set(seen || []);
  if (hasSeenApiIds(seen || [])) {
    // A known card on page one can come from a hand-written update. Check at
    // least the next page and look for an anchor on that page or a later one.
    return cards.length > batch.length && batch.some(c => seenSet.has(seenKeyForId(c && c.id)));
  }
  if (!cards.length) return false;
  const last = cards[cards.length - 1];
  const date = parseDate(last && last.date);
  return date != null && date < MEDIA_FLOOR_DATE;
}
