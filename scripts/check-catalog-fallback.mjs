#!/usr/bin/env node
// Pins index.html's MODEL-CATALOG fetch/fallback/default-resolution layer — the
// code that decides what the editor shows on first paint, offline, and when
// NanoGPT's catalog endpoint 500s, plus which model a fresh node defaults to.
//
// Why this is load-bearing (money + first-run):
//  - A wrong first-paint / offline path shows a blank or broken picker to a
//    returning visitor who is 30 seconds past pasting their key.
//  - defModelFor() feeds the default model of every new node. The wrong default
//    is the wrong PRICE — a node that silently charges for a pricier model.
//  - The empty catalog must stay PERMISSIVE (typed-in / unknown model ids are
//    never blocked) — a signed-off product decision (2026-07-04). A future
//    "helpful" strictness change here must trip this check.
//
// No browser, no network, no inference. Following the house pattern
// (check-share-link.mjs), we lift the SHIPPED catalog code out of index.html as
// TEXT and run it in a node:vm-style sandbox against stubbed fetch/localStorage —
// this check exists precisely to pin OFFLINE behavior, so every fetch is stubbed.
//
// Invariants pinned (see runChecks):
//  1. FAILURE FALLBACK  — fetch 500/throw ⇒ fetchCatalog→null, loadCatalog→stable
//     [] without throwing, and does NOT re-fetch in a loop (empty is cached).
//  2. CACHE PRIME       — a seeded localStorage cache primes CATALOG synchronously
//     (instant first paint, before any network).
//  3. SWR REVALIDATE    — refreshCatalog with a working fetch writes fresh data
//     back to the cache (writeCatCache called with the live list).
//  4. DEFAULT RESOLUTION— over a real fetched+sorted catalog, defModelFor(type)
//     returns the NEWEST entry that passes the node's filter, and NEVER one that
//     fails passesFilter for that node kind.
//  5. PERMISSIVE-EMPTY  — with an empty catalog, the capability gate that consumes
//     CATALOG (modelSupportsImages) stays permissive: an unknown model id is not
//     blocked.
//  6. STALE SWR         — refreshCatalog stamps catalogFetchedAt; once that stamp
//     is older than CATALOG_STALE_MS, refreshCatalogsIfStale refetches so long-lived
//     tabs surface same-day NanoGPT launches without a hard reload.

import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// ---- brace/string/template-aware matcher (verbatim from check-share-link.mjs) --
function matchBrace(src, openIdx) {
  let depth = 0;
  const tmpl = [];
  let mode = "code";
  for (let i = openIdx; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (mode === "code") {
      if (c === "/" && n === "/") { mode = "line"; i++; }
      else if (c === "/" && n === "*") { mode = "block"; i++; }
      else if (c === "'") mode = "sq";
      else if (c === '"') mode = "dq";
      else if (c === "`") mode = "tpl";
      else if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (tmpl.length && depth === tmpl[tmpl.length - 1]) { tmpl.pop(); mode = "tpl"; }
        else if (depth === 0) return i;
      }
    } else if (mode === "line") { if (c === "\n") mode = "code"; }
    else if (mode === "block") { if (c === "*" && n === "/") { mode = "code"; i++; } }
    else if (mode === "sq") { if (c === "\\") i++; else if (c === "'") mode = "code"; }
    else if (mode === "dq") { if (c === "\\") i++; else if (c === '"') mode = "code"; }
    else if (mode === "tpl") {
      if (c === "\\") i++;
      else if (c === "`") mode = "code";
      else if (c === "$" && n === "{") { mode = "code"; tmpl.push(depth); depth++; i++; }
    }
  }
  throw new Error("unbalanced braces from index " + openIdx);
}

// pull `function <name>(...) { ... }` out as text
function extractFunction(src, name) {
  const sig = new RegExp("function\\s+" + name + "\\s*\\([^)]*\\)\\s*\\{");
  const m = sig.exec(src);
  if (!m) throw new Error(`could not find function ${name}()`);
  const open = src.indexOf("{", m.index);
  const close = matchBrace(src, open);
  return src.slice(m.index, close + 1);
}

// pull a contiguous verbatim slab from a start anchor through the close of a
// named function that ends the region — so the ACTUAL shipped catalog code runs.
function extractSlab(src, startAnchor, endFnName) {
  const start = src.indexOf(startAnchor);
  if (start === -1) throw new Error(`could not find slab start anchor: ${startAnchor}`);
  const sig = new RegExp("function\\s+" + endFnName + "\\s*\\([^)]*\\)\\s*\\{");
  const m = sig.exec(src.slice(start));
  if (!m) throw new Error(`could not find slab end function ${endFnName}()`);
  const at = start + m.index;
  const open = src.indexOf("{", at);
  const close = matchBrace(src, open);
  return src.slice(start, close + 1);
}

// Build a runnable sandbox from the shipped catalog pieces + minimal stubs. The
// returned object exposes the module-level catalog surface plus mutable stubs so
// each invariant can drive fetch/localStorage independently. NODE_TYPES is a
// fixture (we test the resolver's rule, not the real node table).
function buildSandbox(src, opts = {}) {
  const normChat = extractFunction(src, "normChat");
  const normDecision = extractFunction(src, "normDecision");
  // CATALOG .. modelSupportsAudio, verbatim (CATALOG, catalogs, cache fns,
  // fetch/load/refresh, catItem, passesFilter, defModelFor, modelSupports*).
  const slab = extractSlab(src, "const CATALOG = {", "modelSupportsAudio");

  // localStorage stub (in-memory) — seeded per test.
  const store = new Map(Object.entries(opts.seedStore || {}));
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
  };
  // fetch stub — behaviour set per test; counts calls.
  let fetchCount = 0;
  const fetchState = { mode: opts.fetchMode || "throw", data: opts.fetchData || [] };
  const fetch = async (url) => {
    fetchCount++;
    if (fetchState.mode === "throw") throw new Error("stub: network down");
    if (fetchState.mode === "500") {
      // Also model a malformed HTTP 200 with no .data.
      return { ok:true, json: async () => ({ error: "server error" }) };
    }
    const data = url.includes("/decision-models")
      ? [{ id:"test/decision", architecture:{ output_modalities:["decisions"] }, decision_input:{ image_input:true } }]
      : fetchState.data;
    return { ok:true, json: async () => ({ data }) };
  };

  // Deps the catalog slab references but that live elsewhere in index.html.
  const EST = { llmInTokens: 1000, llmOutTokens: 500 };   // matches the shipped EST keys normChat reads
  const getKey = () => null;                              // offline: no auth header
  const NANOGPT = "https://nano-gpt.test";
  // Only the chat norm is exercised; the other three exist so `const CATALOG`
  // (which references them) constructs. They are never invoked in these tests.
  const normImg = (x) => x, normVideo = (x) => x, normAudio = (x) => x, norm3d = (x) => x;
  const NODE_TYPES = opts.nodeTypes || {};

  const names = ["localStorage", "fetch", "EST", "getKey", "NANOGPT",
    "normChat", "normImg", "normVideo", "normAudio", "norm3d", "NODE_TYPES"];
  const program =
    extractSlab(src, "const MAGIXX_VIDEO =", "videoCatalogItem") + "\n" +
    ["chatRate", "chatPromptCap", "chatUnitUsd"].map(name => extractFunction(src, name)).join("\n") + "\n" +
    `${normChat}\n${normDecision}\n` +
    `${slab}\n${extractFunction(src, "lackedInput")}\n` +
    `return { catalogs, CATALOG, primeCatalogsFromCache, fetchCatalog, loadCatalog,` +
    ` refreshCatalog, refreshCatalogsIfStale, catalogIsStale, catalogFetchedAt, CATALOG_STALE_MS, CATALOG_KINDS,` +
    ` readCatCache, writeCatCache, catCacheKey, catItem, passesFilter,` +
    ` defModelFor, modelSupportsImages };`;

  const fn = new Function(...names, program);
  const api = fn(localStorage, fetch, EST, getKey, NANOGPT,
    normChat, normImg, normVideo, normAudio, norm3d, NODE_TYPES);
  return { api, store, get fetchCount() { return fetchCount; }, fetchState, localStorage };
}

// A raw NanoGPT-shaped chat catalog (UNSORTED). Newest overall (new-plain, 500)
// FAILS the vision filter — so a correct defModelFor must skip it to the newest
// vision model, which pins both "newest-passing" and "never returns a failing one".
const RAW_CHAT = [
  { id: "old-vision", name: "Old Vision", created: 100, capabilities: { vision: true }, pricing: { prompt: 1, completion: 2 } },
  { id: "mid-vision", name: "Mid Vision", created: 200, capabilities: { vision: true }, pricing: { prompt: 1, completion: 2 } },
  { id: "newest-vision", name: "Newest Vision", created: 400, capabilities: { vision: true }, pricing: { prompt: 1, completion: 2 } },
  { id: "new-plain", name: "New Plain (no vision)", created: 500, capabilities: {}, pricing: { prompt: 1, completion: 2 } },
];
const NODE_TYPES = {
  vis: { modelKind: "chat", modelFilter: "vision", imageInputs: "vision" },
  plain: { modelKind: "chat", modelFilter: "" },
};

async function runChecks(src) {
  const failures = [];
  const fail = (msg) => failures.push(msg);

  // ---- Invariant 1: FAILURE FALLBACK (throw) --------------------------------
  try {
    const s = buildSandbox(src, { fetchMode: "throw", nodeTypes: NODE_TYPES });
    const nul = await s.api.fetchCatalog("chat");
    if (nul !== null) fail(`INV1 fetchCatalog should return null on network failure, got ${JSON.stringify(nul)}`);
    const list1 = await s.api.loadCatalog("chat");
    if (!Array.isArray(list1) || list1.length !== 0)
      fail(`INV1 loadCatalog should resolve to a stable [] on failure, got ${JSON.stringify(list1)}`);
    if (s.api.catalogs.chat !== list1)
      fail("INV1 loadCatalog should stash the empty list in catalogs (so it isn't re-fetched)");
    const before = s.fetchCount;
    const list2 = await s.api.loadCatalog("chat");   // second call must NOT re-fetch
    if (s.fetchCount !== before)
      fail(`INV1 loadCatalog re-fetched after a cached failure (fetchCount ${before}→${s.fetchCount}) — offline re-hammer`);
    if (list2 !== list1) fail("INV1 second loadCatalog returned a different list object (unstable empty cache)");
    // a failure must NOT poison the persistent cache (a later success should win)
    if (s.store.has(s.api.catCacheKey("chat")))
      fail("INV1 a failed fetch wrote an empty list into the localStorage cache (would mask a later good fetch)");
  } catch (e) { fail("INV1 threw: " + (e && e.message ? e.message : e)); }

  // ---- Invariant 1b: FAILURE FALLBACK (malformed 200 body, no .data) --------
  // A 200 whose body lacks a usable model array must behave EXACTLY like the offline
  // path: a stable empty catalog for this session and — critically — NO persisted cache
  // entry. A cached [] would poison every future page load until it self-heals.
  try {
    const s = buildSandbox(src, { fetchMode: "500", nodeTypes: NODE_TYPES });
    const list = await s.api.loadCatalog("chat");
    if (!Array.isArray(list) || list.length !== 0)
      fail(`INV1b a malformed 200 (no .data) body should yield an empty list, got ${JSON.stringify(list)}`);
    if (s.store.has(s.api.catCacheKey("chat")))
      fail("INV1b a malformed 200 (no .data) wrote an empty catalog into the localStorage cache — it would poison every future session until it self-heals");
    // stable for this session: the next lazy call must not re-hammer the endpoint
    const before = s.fetchCount;
    await s.api.loadCatalog("chat");
    if (s.fetchCount !== before)
      fail(`INV1b loadCatalog re-fetched after a malformed 200 (fetchCount ${before}→${s.fetchCount}) — the empty result should be cached in-memory like the offline path`);
  } catch (e) { fail("INV1b threw: " + (e && e.message ? e.message : e)); }

  // ---- Invariant 2: CACHE PRIME (synchronous first paint) -------------------
  try {
    const seeded = JSON.stringify({ t: Date.now(), list: [{ id: "cached-a" }, { id: "cached-b" }] });
    const s = buildSandbox(src, { fetchMode: "throw", seedStore: { "nn_catalog_chat": seeded } });
    // no await, no network:
    s.api.primeCatalogsFromCache();
    if (s.fetchCount !== 0) fail("INV2 primeCatalogsFromCache touched the network (must be synchronous, cache-only)");
    const primed = s.api.catalogs.chat;
    if (!Array.isArray(primed) || primed.length !== 2 || primed[0].id !== "cached-a")
      fail(`INV2 primeCatalogsFromCache did not populate CATALOG from the localStorage cache, got ${JSON.stringify(primed)}`);
  } catch (e) { fail("INV2 threw: " + (e && e.message ? e.message : e)); }

  // ---- Invariant 3: SWR REVALIDATE (working fetch writes fresh cache) -------
  try {
    const s = buildSandbox(src, { fetchMode: "ok", fetchData: RAW_CHAT, nodeTypes: NODE_TYPES });
    const ok = await s.api.refreshCatalog("chat");
    if (ok !== true) fail(`INV3 refreshCatalog should report success with a working fetch, got ${JSON.stringify(ok)}`);
    if (!Array.isArray(s.api.catalogs.chat) || s.api.catalogs.chat.length !== RAW_CHAT.length)
      fail("INV3 refreshCatalog did not update the in-memory catalog with the live list");
    const raw = s.store.get(s.api.catCacheKey("chat"));
    if (!raw) { fail("INV3 refreshCatalog did not write the fresh list to the localStorage cache"); }
    else {
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.list) || parsed.list.length !== RAW_CHAT.length)
        fail(`INV3 the cache was written but not with the fresh list, got ${raw.slice(0, 120)}`);
      // sorted newest-first by fetchCatalog → the top of the written cache is the newest id
      if (parsed.list[0].id !== "new-plain")
        fail(`INV3 the written cache is not sorted newest-first (top=${parsed.list[0].id}, expected new-plain)`);
    }
  } catch (e) { fail("INV3 threw: " + (e && e.message ? e.message : e)); }

  // ---- Invariant 4: DEFAULT RESOLUTION (newest passing, never a failing one) -
  try {
    const s = buildSandbox(src, { fetchMode: "ok", fetchData: RAW_CHAT, nodeTypes: NODE_TYPES });
    await s.api.loadCatalog("chat");   // populate via the real fetch+normalize+sort pipeline
    const visDef = s.api.defModelFor("vis");
    if (visDef !== "newest-vision")
      fail(`INV4 defModelFor('vis') should pick the newest vision model 'newest-vision', got ${JSON.stringify(visDef)} (newest-overall 'new-plain' has no vision and must be skipped)`);
    // the resolved default must itself pass the node's filter
    const item = s.api.catItem("chat", visDef);
    if (!item || !s.api.passesFilter(item, NODE_TYPES.vis.modelFilter))
      fail(`INV4 defModelFor('vis') returned a model that fails passesFilter('vision')`);
    // unfiltered node → newest overall
    const plainDef = s.api.defModelFor("plain");
    if (plainDef !== "new-plain")
      fail(`INV4 defModelFor('plain') (no filter) should pick the newest overall 'new-plain', got ${JSON.stringify(plainDef)}`);
    // empty catalog → "" (no crash)
    const empty = buildSandbox(src, { fetchMode: "throw", nodeTypes: NODE_TYPES });
    if (empty.api.defModelFor("vis") !== "")
      fail("INV4 defModelFor over an empty catalog should return '' (no default), not crash or invent one");
  } catch (e) { fail("INV4 threw: " + (e && e.message ? e.message : e)); }

  // ---- Invariant 5: PERMISSIVE-EMPTY (unknown id not blocked) ---------------
  // Signed-off product decision (2026-07-04): an empty/unknown catalog stays
  // permissive so a typed-in model id is never blocked. Pin it so a future
  // strictness change is flagged here.
  try {
    const s = buildSandbox(src, { fetchMode: "throw", nodeTypes: NODE_TYPES });
    await s.api.loadCatalog("chat");   // failure ⇒ catalogs.chat === []
    if (s.api.catalogs.chat.length !== 0) fail("INV5 setup: expected an empty catalog");
    const nodeUnknown = { type: "vis", fields: { model: "some-model-nobody-has-in-catalog" } };
    if (s.api.modelSupportsImages(nodeUnknown) !== true)
      fail("INV5 an unknown model id over an EMPTY catalog must stay permissive (image ports not blocked) — the signed-off keep-permissive decision regressed");
    // and permissive too when the catalog is populated but the id is absent from it
    const s2 = buildSandbox(src, { fetchMode: "ok", fetchData: RAW_CHAT, nodeTypes: NODE_TYPES });
    await s2.api.loadCatalog("chat");
    const nodeTyped = { type: "vis", fields: { model: "typed-in-brand-new-model" } };
    if (s2.api.modelSupportsImages(nodeTyped) !== true)
      fail("INV5 a typed-in id absent from a populated catalog must stay permissive (never blocked)");
    // sanity (not the pinned decision, just guards the gate isn't a constant-true):
    const nodeKnownNoVision = { type: "vis", fields: { model: "new-plain" } };
    if (s2.api.modelSupportsImages(nodeKnownNoVision) !== false)
      fail("INV5 sanity: a KNOWN non-vision model should gate OFF (else the permissive check is vacuous)");
  } catch (e) { fail("INV5 threw: " + (e && e.message ? e.message : e)); }

  // A saved MAGIXX id may predate the current list and an offline cache
  // may predate a new graph. Never offer both versions of the same model.
  try {
    const id = "magixx", old = "wavespeed-ai/magixx";
    const current = { id, name:"Current" }, previous = { id:old, name:"Previous" };
    for(const rows of [[previous], [current], [previous,current], [current,previous]]){
      const { api } = buildSandbox(src, { fetchMode:"ok", fetchData:rows });
      const list = await api.loadCatalog("video");
      if(list.length!==1 || list[0].id!==id || list[0].name!==(rows.includes(current) ? current.name : previous.name)
        || api.catItem("video", id)!==api.catItem("video", old) || api.catItem("video", id)!==list[0])
        fail("the video picker needs one current MAGIXX entry with the current terms when available");
      if(api.catItem("video", old+"-other") || api.catItem("video", "MAGIXX")) fail("MAGIXX matched another id");
      api.catalogs.chat = [previous];
      if(api.catItem("chat", id)) fail("MAGIXX renamed a chat model");
    }
    const { api } = buildSandbox(src);
    api.writeCatCache("video", [previous]);
    api.primeCatalogsFromCache();
    if(api.catItem("video", id)?.id!==id || previous.id!==old) fail("MAGIXX lost a cached catalog entry or changed the original row");
  } catch (e) { fail("MAGIXX model lookup threw: " + e.message); }

  // ---- Invariant 6: STALE SWR (long-lived tabs revalidate) --------------------
  // First-run UX pass (2026-09-23): a tab left open for days kept a boot-time catalog
  // and hid same-day NanoGPT launches (Grok 4.7, MiMo V2.6, H3 Singularity) from the
  // picker until a hard reload. refreshCatalog must stamp catalogFetchedAt, and
  // refreshCatalogsIfStale must refetch when that stamp is older than CATALOG_STALE_MS.
  const KINDS = ["chat", "decision", "image", "video", "audio"];
  try {
    const s = buildSandbox(src, { fetchMode: "ok", fetchData: RAW_CHAT, nodeTypes: NODE_TYPES });
    if (typeof s.api.refreshCatalogsIfStale !== "function")
      fail("INV6 refreshCatalogsIfStale is missing — long-lived tabs will never see new NanoGPT models");
    if (!(s.api.CATALOG_STALE_MS > 0) || s.api.CATALOG_STALE_MS > 6 * 60 * 60 * 1000)
      fail("INV6 CATALOG_STALE_MS must be a positive duration of at most 6h (a day-long window hid same-day launches)");
    if (JSON.stringify(s.api.CATALOG_KINDS) !== JSON.stringify(KINDS))
      fail(`INV6 CATALOG_KINDS must be ${JSON.stringify(KINDS)} so every picker revalidates, got ${JSON.stringify(s.api.CATALOG_KINDS)}`);
    const ok = await s.api.refreshCatalog("chat");
    if (ok !== true) fail("INV6 setup refreshCatalog failed");
    const stamped = s.api.catalogFetchedAt && s.api.catalogFetchedAt.chat;
    if (!(stamped > 0))
      fail("INV6 refreshCatalog did not stamp catalogFetchedAt.chat (stale watch cannot work)");
    if (s.api.catalogIsStale("chat") !== false)
      fail("INV6 a just-fetched catalog must not report stale");
    // Force stale and ensure refreshCatalogsIfStale refetches.
    s.api.catalogFetchedAt.chat = Date.now() - s.api.CATALOG_STALE_MS - 1;
    if (s.api.catalogIsStale("chat") !== true)
      fail("INV6 catalogIsStale should be true after rewinding catalogFetchedAt past CATALOG_STALE_MS");
    const before = s.fetchCount;
    const did = await s.api.refreshCatalogsIfStale();
    if (did !== true) fail(`INV6 refreshCatalogsIfStale should refetch when stale, got ${JSON.stringify(did)}`);
    if (s.fetchCount <= before)
      fail("INV6 refreshCatalogsIfStale reported success but did not call fetch");
  } catch (e) { fail("INV6 threw: " + (e && e.message ? e.message : e)); }

  // Cache-primed only (catalogFetchedAt=0): the returning-visitor / offline-boot case.
  // primeCatalogsFromCache paints the last-good list without stamping a fetch time.
  // Treating !at as fresh would skip the post-boot revalidate and hide same-day ids.
  try {
    const seeded = JSON.stringify({ t: Date.now() - 5 * 86400000, list: [{ id: "five-day-stale" }] });
    const s = buildSandbox(src, {
      fetchMode: "ok",
      fetchData: RAW_CHAT,
      seedStore: { nn_catalog_chat: seeded },
      nodeTypes: NODE_TYPES,
    });
    s.api.primeCatalogsFromCache();
    if ((s.api.catalogFetchedAt.chat || 0) !== 0)
      fail("INV6 primeCatalogsFromCache must not stamp catalogFetchedAt (SWR paint is not a network fetch)");
    if (s.api.catalogIsStale("chat") !== true)
      fail("INV6 a cache-primed catalog with catalogFetchedAt=0 must report stale so the first online moment refetches");
    const before = s.fetchCount;
    const did = await s.api.refreshCatalogsIfStale();
    if (did !== true)
      fail(`INV6 refreshCatalogsIfStale must refetch a never-fetched-this-session catalog, got ${JSON.stringify(did)}`);
    if (s.fetchCount <= before)
      fail("INV6 cache-primed stale path reported success but did not call fetch");
    if (!s.api.catalogs.chat || s.api.catalogs.chat[0]?.id !== "new-plain")
      fail("INV6 cache-primed stale revalidate must replace the last-good list with the live catalog");
  } catch (e) { fail("INV6 cache-primed stale threw: " + (e && e.message ? e.message : e)); }

  // All-fresh: do not hammer NanoGPT. A dropped early-return re-fetches all catalogs on
  // every picker open / visibilitychange / 15m tick.
  try {
    const s = buildSandbox(src, { fetchMode: "ok", fetchData: RAW_CHAT, nodeTypes: NODE_TYPES });
    for (const k of KINDS) {
      const ok = await s.api.refreshCatalog(k);
      if (ok !== true) fail(`INV6 fresh-path setup refreshCatalog(${k}) failed`);
    }
    const before = s.fetchCount;
    const did = await s.api.refreshCatalogsIfStale();
    if (did !== false)
      fail(`INV6 refreshCatalogsIfStale must return false when every kind is fresh, got ${JSON.stringify(did)}`);
    if (s.fetchCount !== before)
      fail(`INV6 a fresh catalog must not refetch (fetchCount ${before}→${s.fetchCount})`);
  } catch (e) { fail("INV6 fresh-path threw: " + (e && e.message ? e.message : e)); }

  // Failed revalidate keeps the last-good in-memory list and does NOT stamp a
  // fetch time (stamping on failure would mark the tab "fresh" for an hour and
  // skip retry after the laptop comes back online).
  try {
    const s = buildSandbox(src, { fetchMode: "ok", fetchData: RAW_CHAT, nodeTypes: NODE_TYPES });
    if ((await s.api.refreshCatalog("chat")) !== true) fail("INV6 fail-keep setup refreshCatalog failed");
    const kept = s.api.catalogs.chat;
    const keptIds = (kept || []).map((m) => m.id);
    s.api.catalogFetchedAt.chat = Date.now() - s.api.CATALOG_STALE_MS - 1;
    const staleAt = s.api.catalogFetchedAt.chat;
    s.fetchState.mode = "throw";
    const did = await s.api.refreshCatalogsIfStale();
    if (did !== false)
      fail(`INV6 a failed revalidate must report false, got ${JSON.stringify(did)}`);
    const afterIds = (s.api.catalogs.chat || []).map((m) => m.id);
    if (JSON.stringify(afterIds) !== JSON.stringify(keptIds))
      fail(`INV6 a failed revalidate must keep the last-good catalog, got ${JSON.stringify(afterIds)}`);
    if (s.api.catalogFetchedAt.chat !== staleAt)
      fail("INV6 a failed revalidate must not stamp catalogFetchedAt (would skip retry for CATALOG_STALE_MS)");
    if (s.api.catalogIsStale("chat") !== true)
      fail("INV6 after a failed revalidate the catalog must still be stale so the next visibility/picker retry fires");
  } catch (e) { fail("INV6 fail-keep threw: " + (e && e.message ? e.message : e)); }

  // Concurrent kicks (picker open + visibilitychange + interval) share one in-flight
  // wave. Without coalescing, a stale tab would triple-fetch all catalogs.
  try {
    const s = buildSandbox(src, { fetchMode: "ok", fetchData: RAW_CHAT, nodeTypes: NODE_TYPES });
    for (const k of KINDS) s.api.catalogFetchedAt[k] = Date.now() - s.api.CATALOG_STALE_MS - 1;
    const before = s.fetchCount;
    const p1 = s.api.refreshCatalogsIfStale();
    const p2 = s.api.refreshCatalogsIfStale();
    const [a, b] = await Promise.all([p1, p2]);
    if (a !== true || b !== true)
      fail(`INV6 coalesced refresh should succeed once, got ${JSON.stringify([a, b])}`);
    // async wrappers make p1!==p2 even when they share _catRefreshInflight; the
    // load-bearing pin is one fetch wave, not promise identity.
    if (s.fetchCount !== before + KINDS.length)
      fail(`INV6 overlapping refreshCatalogsIfStale must fetch each kind once (${KINDS.length} calls), got ${s.fetchCount - before}`);
  } catch (e) { fail("INV6 inflight threw: " + (e && e.message ? e.message : e)); }

  // Wiring: the helpers above are load-bearing only if boot, visibility, the
  // interval, and picker-open actually call them. Orphan functions would hide
  // same-day launches exactly like the 2026-09-23 incident.
  try {
    if (!/startCatalogStaleWatch\s*\(\s*\)\s*;/.test(src))
      fail("INV6 startCatalogStaleWatch() is never called — long-lived tabs will not revalidate");
    const watch = extractFunction(src, "startCatalogStaleWatch");
    if (!/visibilitychange/.test(watch))
      fail("INV6 startCatalogStaleWatch must revalidate on visibilitychange (laptop wake)");
    if (!/setInterval/.test(watch))
      fail("INV6 startCatalogStaleWatch must revalidate on an interval (tab left open across a workday)");
    if (!/visibilityState\s*===\s*["']visible["']/.test(watch))
      fail("INV6 stale watch must only fetch when the tab is visible");
    if (!/15\s*\*\s*60\s*\*\s*1000/.test(watch))
      fail("INV6 interval must be capped at 15 minutes (Math.min(CATALOG_STALE_MS, 15*60*1000))");
    const openPicker = extractFunction(src, "openPicker");
    if (!/refreshCatalogsIfStale\s*\(/.test(openPicker))
      fail("INV6 openPicker must kick refreshCatalogsIfStale so a stale picker can gain newly shipped ids");
    const refreshIf = extractFunction(src, "refreshCatalogsIfStale");
    if (!/if\s*\(_catRefreshInflight\)\s*return _catRefreshInflight/.test(refreshIf))
      fail("INV6 refreshCatalogsIfStale must coalesce overlapping kicks onto one in-flight wave");
    if (!/renderPicker\s*\(\s*\)/.test(refreshIf))
      fail("INV6 refreshCatalogsIfStale must re-render an open picker when fresh data lands");
    if (!/refreshAllPrices\s*\(\s*\)/.test(refreshIf))
      fail("INV6 refreshCatalogsIfStale must refresh prices when fresh data lands");
  } catch (e) { fail("INV6 wiring threw: " + (e && e.message ? e.message : e)); }

  return failures;
}

// ---- self-test: mutate a sandbox copy to confirm each guard actually bites ---
async function selfTest() {
  const src = readFileSync(join(ROOT, "index.html"), "utf8");
  const cases = [
    {
      name: "INV1 broken (fetchCatalog re-throws instead of returning null)",
      mutate: (s) => s.replace("catch{ return null; }        // offline",
                               "catch{ throw new Error('boom'); }  // offline"),
    },
    {
      name: "INV1b broken (a malformed 200 persists an empty catalog — poisons future sessions)",
      mutate: (s) => s.replace("if(!list.length) return null;", "if(false) return null; /* mutation: cache the empty list */"),
    },
    {
      name: "INV4 broken (defModelFor ignores the node filter)",
      mutate: (s) => s.replace(/\.find\(x=> passesFilter\(x, t\.modelFilter\)[^\n]*\)/,
                               "[0]"),
    },
    {
      name: "INV5 broken (modelSupportsImages turns strict — blocks unknown ids)",
      mutate: (s) => s.replace("return !m || !!m[t.imageInputs];   // permissive when the id isn't in the catalog",
                               "return !!m && !!m[t.imageInputs];   // STRICT (mutation)"),
    },
    {
      name: "INV6 broken (cache-primed never-fetched looks fresh)",
      mutate: (s) => s.replace("if(!at) return true;                            // never fetched this session (cache-primed only)",
                               "if(!at) return false;                           // MUTATION: cache-primed looks fresh"),
    },
    {
      name: "INV6 broken (failed refresh stamps catalogFetchedAt)",
      mutate: (s) => s.replace(
        "if(!list) return false;\n  catalogs[kind] = list; writeCatCache(kind, list);\n  catalogFetchedAt[kind] = Date.now();",
        "catalogFetchedAt[kind] = Date.now();\n  if(!list) return false;\n  catalogs[kind] = list; writeCatCache(kind, list);"
      ),
    },
    {
      name: "INV6 broken (openPicker no longer kicks a stale revalidate)",
      mutate: (s) => s.replace("try{ refreshCatalogsIfStale(); }catch(_){}",
                               "try{ /* mutation: picker open no longer revalidates */ }catch(_){}"),
    },
  ];
  let allBit = true;
  for (const c of cases) {
    const mutated = c.mutate(src);
    if (mutated === src) { console.log(`  ✗ self-test could not apply mutation: ${c.name}`); allBit = false; continue; }
    let fails;
    try { fails = await runChecks(mutated); }
    catch (e) { fails = ["harness threw: " + e.message]; }
    if (fails.length) console.log(`  ✓ caught: ${c.name}\n      → ${fails[0]}`);
    else { console.log(`  ✗ MISSED: ${c.name} (mutation did not fail the check)`); allBit = false; }
  }
  process.exit(allBit ? 0 : 1);
}

if (process.argv.includes("--selftest")) {
  await selfTest();
} else {
  let failures;
  try {
    const src = readFileSync(join(ROOT, "index.html"), "utf8");
    failures = await runChecks(src);
  } catch (e) {
    process.stderr.write("✗ check-catalog-fallback harness error: " + (e && e.stack ? e.stack : e) + "\n");
    process.exit(1);
  }
  if (failures.length) {
    process.stderr.write("✗ model-catalog fetch/fallback/default layer regressed:\n\n- " + failures.join("\n- ") + "\n");
    process.exit(1);
  }
  process.stdout.write("✓ catalog fallback holds: offline→stable [] (no re-hammer), cache primes first paint, SWR revalidates, defModelFor picks newest-passing, empty stays permissive, stale SWR revalidates (cache-primed/fresh/fail-keep/inflight/wiring).\n");
}
