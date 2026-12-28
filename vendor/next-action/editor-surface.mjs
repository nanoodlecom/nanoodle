/**
 * Headless next-action engine for the real editor.
 *
 * Suggested adds come from two places: count tables, ready soon after mount, and the
 * branch engine's votes for the canvas as it is, which lead once that engine is ready.
 * branch.mjs and its data load in idle slices, so mount() never waits for them.
 * `branches` also offers short wired chains; see README.md.
 *
 * There is no panel, no ghost, and no ?product= surface. The old "wire" tip
 * only recorded the token — it never called connect() — so a wire suggestion
 * is not an action button. Menus rank add:/set:model/open:examples rows;
 * while a wire drag is active the editor may emphasize the best-fitting ports,
 * and dropping still goes through connect().
 *
 * ?na=0 or ?product=off (or nano.nextAction=off) disables the engine. A failed
 * load leaves the cache empty, so menus stay as they are.
 */
import { ACTION_VOCAB, sketchFromGraph, schema } from "./encode.mjs";
import { MAX_ADDS, chooseHints } from "./hints.mjs";
import { createSuggestionMemory } from "./suggestion-memory.mjs";
import { applyAntiSlop, isShallowTextLlm, rerankShallowAdds } from "./anti-slop.mjs";
import { pickRingTarget, rankDropTypes } from "./port-suggest.mjs";
import { pickRunFailPort } from "./run-fail-port.mjs";
import { rankRingTargets } from "./port-highlight.mjs";
import { rankQuickaddAfterAbort as rankQuickaddAfterAbortPure } from "./quickadd-after-abort.mjs";
import { pickDropAutoWire } from "./drop-on-node-auto-wire.mjs";
import { pickDblclickDanglingAddWire } from "./dblclick-dangling-add-wire.mjs";
import { pickDanglingNudge as pickDanglingNudgePure } from "./dangling-nudge.mjs";
import { pickContinuePort as pickContinuePortPure } from "./continue-port.mjs";
import { pickDualSelectBridge } from "./dual-select-bridge.mjs";
import { confidentRecipe, mergeRecipeHint, liftRecipeType as liftRecipeTypePure } from "./recipe.mjs";
import { mergeFirstNodeRows, firstNodeSeat, isEmptyCanvas } from "./first-node.mjs";
import { rankModelSuggestions as rankModelSuggestionsPure, liftChangedModels as liftChangedModelsPure } from "./model-suggest.mjs";
import { pickSearchLift as pickSearchLiftPure } from "./add-search-popular.mjs";
import { rankSelectedOutputConsumers as rankSelectedOutputConsumersPure, applyConsumerLift as applyConsumerLiftPure } from "./selected-output-consumer.mjs";
import { rankRecentTypeRecency as rankRecentTypeRecencyPure, applyRecentTypeLift as applyRecentTypeLiftPure } from "./recent-type-recency.mjs";

const BASE = new URL(".", import.meta.url);

export function predictorDisabled(search) {
  const raw = search != null
    ? String(search)
    : (typeof location !== "undefined" ? location.search : "");
  const q = new URLSearchParams(raw.charAt(0) === "?" ? raw.slice(1) : raw);
  const off = (v) => v === "0" || v === "off" || v === "false";
  if (off((q.get("na") || "").toLowerCase())) return true;
  if (off((q.get("product") || "").toLowerCase())) return true;
  if (search == null) {
    try {
      if (typeof localStorage !== "undefined" && localStorage.getItem("nano.nextAction") === "off") return true;
    } catch (_) {}
  }
  return false;
}

async function loadJSON(rel) {
  const res = await fetch(new URL(rel, BASE));
  if (!res.ok) throw new Error(`fetch ${rel} ${res.status}`);
  return res.json();
}

/** One idle slice, or a short timer where the browser has no idle callback. */
const slice = () => new Promise((go) => {
  if (typeof requestIdleCallback === "function") requestIdleCallback(go, { timeout: 2000 });
  else setTimeout(go, 200);
});

function disabledApi() {
  return {
    disabled: true,
    peek() { return null; },
    record() {},
    refresh() {},
    isEmptyCanvas() { return false; },
    firstSeat(view) { return firstNodeSeat(view || {}); },
  };
}

/**
 * @param {{
 *   getGraph: () => {nodes?:any[], links?:any[], selectedId?:string|null},
 *   nodeTypes?: string[],
 *   onHints?: () => void,
 * }} api
 */
export async function mount(api) {
  if (predictorDisabled()) {
    window.__nextAction = disabledApi();
    return window.__nextAction;
  }

  /** @type {string[]} */
  let history = [];
  /** @type {ReturnType<typeof chooseHints> | null} */
  let cache = null;
  let sig = "";
  let tables = null;
  let slopPriors = null;
  let portTables = null;
  let recipes = null;
  let modelPriors = null;
  let recommendFrequency = null;
  /** @type {ReturnType<typeof import("./branch.mjs").createBranchEngine> | null} */
  let engine = null;
  let voteFloor = 1;
  let seen = "";
  /** What the rows depend on. Deleting, undo and loading a graph change it without a record() call. */
  const stateOf = (g) => JSON.stringify([g.selectedId, (g.nodes || []).map((n) => [n.id, n.type]), (g.links || []).map((l) => [l.from, l.to])]);
  const known = api.nodeTypes && api.nodeTypes.length ? new Set(api.nodeTypes) : null;
  const memory = createSuggestionMemory();

  function publish(next, quiet) {
    const s = next && next.confident ? JSON.stringify(next) : "";
    cache = next && next.confident ? next : null;
    if (s === sig) return;
    sig = s;
    if (quiet) return;
    try { api.onHints && api.onHints(); } catch (_) {}
  }

  /**
   * The branch engine's votes lead and today's rows follow. A vote the user keeps
   * passing over drops out. An empty canvas keeps the first-node rows.
   */
  function withVotes(hints, graph, sketch) {
    if (!engine || !sketch.numNodes) return hints;
    const { votes, shown } = engine.compute(graph, { mode: "next", selectedId: graph.selectedId || null });
    const adds = votes.slice(0, shown)
      .filter((v) => (!known || known.has(v.type)) && v.share * Math.min(1, memory.boost("add:" + v.type)) >= voteFloor)
      .map((v) => ({ type: v.type, action: "add:" + v.type, share: v.share, reason: "often added next", source: "votes" }));
    if (!adds.length) return hints;
    for (const a of hints.adds) if (adds.length < MAX_ADDS && !adds.some((v) => v.type === a.type)) adds.push(a);
    return { ...hints, confident: true, adds };
  }

  function recompute(quiet) {
    if (!tables || !recommendFrequency) {
      publish(null);
      return;
    }
    let graph = {}, sketch = {};
    try { graph = (api.getGraph && api.getGraph()) || {}; sketch = sketchFromGraph(graph); seen = stateOf(graph); }
    catch (_) { sketch = {}; }
    // After a reload nothing is recorded yet: the newest card stands in for the last action.
    const newest = (graph.nodes || []).filter((n) => n.type !== "comment").pop();
    const past = history.length || !newest ? history : ["add:" + newest.type];
    try {
      let rows = memory.reweightRows(
        recommendFrequency(tables, past, sketch, ACTION_VOCAB.length)
      );
      // Product · 20: empty-canvas firstNode + firstTrio follow-ups inside menus.
      rows = mergeFirstNodeRows(rows, tables, history, sketch);
      const shallow = slopPriors && isShallowTextLlm(sketch, slopPriors);
      if (shallow) rows = applyAntiSlop(rows, past, sketch, { priors: slopPriors, tables, expand: true });
      let hints = chooseHints({ frequencyRows: rows, nodeTypes: known, sketch, coldStart: past.length === 0 });
      if (shallow) hints = rerankShallowAdds(hints, rows, sketch, slopPriors);
      const recipe = recipes ? confidentRecipe(recipes, sketch, { nodeTypes: known, suggested: hints.adds }) : null;
      publish(withVotes(mergeRecipeHint(hints, recipe), graph, sketch), quiet === true);
    } catch (e) {
      console.warn("[next-action] hint recompute failed", e);
      publish(null);
    }
  }

  /** Fetch, parse, decode and first use each get their own idle slice. A failure leaves today's rows as they are. */
  async function loadBranches() {
    try {
      await slice();
      const { createBranchEngine } = await import("./branch.mjs");
      await slice();
      const data = (await import("./branch-data.mjs")).default;
      await slice();
      engine = createBranchEngine(data);
      voteFloor = data.thresholds.next;
      await slice();
      recompute(true);   // a menu that is already open keeps its rows
      return true;
    } catch (e) {
      console.warn("[next-action] branch engine unavailable", e);
      engine = null;
      return false;
    }
  }

  function record(action) {
    if (!ACTION_VOCAB.includes(action)) return;
    history = history.concat(action).slice(-schema.K * 3);
    recompute();
  }

  window.__nextAction = {
    disabled: false,
    peek() {
      try { if (tables && stateOf(api.getGraph()) !== seen) recompute(true); } catch (_) {}
      return cache;
    },
    record,
    refresh() { recompute(); },
    noteChoice(action, shown) {
      if (memory.noteChoice(action, shown)) recompute();
    },
    // Wired chains to add: see README.md for queries and results. Null until the engine is ready.
    branches: {
      ready: null,   // set below: a promise of true, or false when it could not load
      compute(graph, query) { return engine && engine.compute(graph, query); },
      prepare(graph, query) { if (engine) engine.prepare(graph, query); },
      peek(graph, query) { return engine && engine.peek(graph, query); },
      validate(branch, graph, query) { return engine ? engine.validate(branch, graph, query) : { ok: false, reason: "not ready" }; },
    },
    isEmptyCanvas(sketch) { return isEmptyCanvas(sketch || {}); },
    firstSeat(view) { return firstNodeSeat(view || {}); },
    hasPortPriors() { return !!portTables; },
    rankDropTypes(query) {
      if (!portTables) return null;
      try { return rankDropTypes(portTables, query); }
      catch (_) { return null; }
    },
    pickRingTarget(query) {
      if (!portTables) return null;
      try { return pickRingTarget(portTables, query); }
      catch (_) { return null; }
    },
    // Product · 49: actual missing-input errors lead; priors only resolve ambiguous ports.
    pickRunFailPort(ctx) {
      try {
        return pickRunFailPort(portTables, ctx || {});
      } catch (_) { return null; }
    },
    rankRingTargets(query) {
      if (!portTables) return null;
      try { return rankRingTargets(portTables, query); }
      catch (_) { return null; }
    },
    // Product · 48: after aborted wire drag opens #quickadd, origin-fit Suggested re-rank.
    rankQuickaddAfterAbort(query) {
      if (!portTables) return null;
      try {
        return rankQuickaddAfterAbortPure(portTables, {
          ...(query || {}),
          memory,
        });
      } catch (_) { return null; }
    },
    pickDropAutoWire(query) {
      if (!portTables) return null;
      try {
        const g = (api.getGraph && api.getGraph()) || {};
        const graph = {
          nodes: (query && query.nodes) || g.nodes || [],
          links: (query && query.links) || g.links || [],
        };
        return pickDropAutoWire(portTables, graph, {
          draggedId: query && query.draggedId,
          targetId: query && query.targetId,
        });
      } catch (_) { return null; }
    },
    pickDblclickDanglingAddWire(query) {
      if (!portTables) return null;
      try {
        const g = (api.getGraph && api.getGraph()) || {};
        const graph = {
          nodes: (query && query.nodes) || g.nodes || [],
          links: (query && query.links) || g.links || [],
          selectedId: (query && query.selectedId) != null ? query.selectedId : g.selectedId,
          selectedIds: (query && query.selectedIds) || g.selectedIds || [],
        };
        return pickDblclickDanglingAddWire(portTables, graph, {
          nodeId: query && query.nodeId,
          port: query && query.port,
          dir: query && query.dir,
          type: query && query.type,
          candidates: query && query.candidates,
          nodeW: query && query.nodeW,
          nodeH: query && query.nodeH,
          gap: query && query.gap,
        });
      } catch (_) { return null; }
    },
    // Product · 22: after idle, one confident dangling output that still has a live partner.
    pickDanglingNudge(query) {
      if (!portTables) return null;
      try {
        const g = (api.getGraph && api.getGraph()) || {};
        const graph = {
          nodes: (query && query.nodes) || g.nodes || [],
          links: (query && query.links) || g.links || [],
          selectedId: query && "selectedId" in query ? query.selectedId : g.selectedId,
          selectedIds: (query && query.selectedIds) || g.selectedIds || [],
        };
        return pickDanglingNudgePure(portTables, graph, {
          dragging: !!(query && query.dragging),
          disabled: false,
        });
      } catch (_) { return null; }
    },
    // Product · 33: after a wire lands, one leftover port on those two nodes with a live partner.
    pickContinuePort(query) {
      if (!portTables) return null;
      try {
        const g = (api.getGraph && api.getGraph()) || {};
        const graph = {
          nodes: (query && query.nodes) || g.nodes || [],
          links: (query && query.links) || g.links || [],
          selectedId: query && "selectedId" in query ? query.selectedId : g.selectedId,
          selectedIds: (query && query.selectedIds) || g.selectedIds || [],
        };
        return pickContinuePortPure(portTables, graph, {
          fromNodeId: query && (query.fromNodeId || query.fromId),
          toNodeId: query && (query.toNodeId || query.toId),
        });
      } catch (_) { return null; }
    },
    // Product · 24: gallery-common models, tagged only when the picker order changes.
    rankModelSuggestions(nodeType, catalogIds, opts = {}) {
      if (!modelPriors) return [];
      try { return rankModelSuggestionsPure(nodeType, catalogIds, modelPriors, opts || {}); }
      catch (_) { return []; }
    },
    liftChangedModels(list, suggestions) {
      try { return liftChangedModelsPure(list, suggestions); }
      catch (_) { return null; }
    },
    // Product · 26: a typed add-search query lifts one confident popular match.
    pickSearchLift(query, typeMeta, naturalIds) {
      if (!tables) return null;
      try { return pickSearchLiftPure(query, tables, typeMeta || {}, naturalIds || []); }
      catch (_) { return null; }
    },
    // A confident recipe's next type, pinned only when that type is already a hit.
    liftRecipeType(ids, nextType) {
      try { return liftRecipeTypePure(ids, nextType); }
      catch (_) { return null; }
    },
    // Product · 27: one selected node's free output → fitting consumer types in Add.
    rankSelectedOutputConsumers(graph) {
      if (!portTables) return [];
      try {
        const g = (api.getGraph && api.getGraph()) || {};
        return rankSelectedOutputConsumersPure(portTables, {
          nodes: (graph && graph.nodes) || g.nodes || [],
          links: (graph && graph.links) || g.links || [],
          selectedId: graph && "selectedId" in graph ? graph.selectedId : g.selectedId,
          selectedIds: (graph && graph.selectedIds) || g.selectedIds || [],
        }, { nodeTypes: known, priorAdds: graph && graph.priorAdds });
      } catch (_) { return []; }
    },
    applyConsumerLift(prior, hits) {
      try { return applyConsumerLiftPure(prior, hits); }
      catch (_) { return { adds: Array.isArray(prior) ? prior : [], changed: false, tagged: [] }; }
    },
    // Product · 38: session add:* history → one clear recent type when strong sources are quiet.
    rankRecentTypeRecency(opts = {}) {
      try {
        return rankRecentTypeRecencyPure(history, {
          nodeTypes: known,
          memory,
          priorAdds: opts.priorAdds,
          disabled: !!opts.disabled,
          k: opts.k,
        });
      } catch (_) { return []; }
    },
    applyRecentTypeLift(prior, hits) {
      try { return applyRecentTypeLiftPure(prior, hits); }
      catch (_) { return { adds: Array.isArray(prior) ? prior : [], changed: false, tagged: [] }; }
    },
    pickDualSelectBridge(query) {
      if (!portTables) return null;
      try {
        const g = (api.getGraph && api.getGraph()) || {};
        const graph = {
          nodes: (query && query.nodes) || g.nodes || [],
          links: (query && query.links) || g.links || [],
          selectedId: query && "selectedId" in query ? query.selectedId : (g.selectedId ?? null),
          selectedIds: query && "selectedIds" in query ? query.selectedIds : (g.selectedIds ?? undefined),
        };
        return pickDualSelectBridge(portTables, graph);
      } catch (_) { return null; }
    },
  };

  try {
    modelPriors = await loadJSON("corpus/model-suggest.json");
    if (!modelPriors || !modelPriors.byNodeType) modelPriors = null;
  } catch (e) {
    console.warn("[next-action] model-suggest prior unavailable", e);
    modelPriors = null;
  }

  try {
    portTables = await loadJSON("corpus/port-suggest.json");
    if (!portTables || !portTables.topTargets) portTables = null;
  } catch (e) {
    console.warn("[next-action] port priors unavailable", e);
    portTables = null;
  }

  try {
    const freqMod = await import("./frequency.mjs");
    recommendFrequency = freqMod.recommendFrequency;
    tables = await loadJSON("corpus/frequency-tables.json");
    try { slopPriors = await loadJSON("corpus/anti-slop.json"); }
    catch (err) {
      console.warn("[next-action] anti-slop prior unavailable", err);
      slopPriors = null;
    }
    if (!slopPriors || !Array.isArray(slopPriors.slopActions)) slopPriors = null;
    try { recipes = await loadJSON("corpus/recipes.json"); }
    catch (err) {
      console.warn("[next-action] recipe corpus unavailable", err);
      recipes = null;
    }
    if (!recipes || !Array.isArray(recipes.recipes)) recipes = null;
  } catch (e) {
    console.warn("[next-action] frequency prior unavailable", e);
    tables = null;
  }

  if (tables && recommendFrequency) recompute();
  else publish(null);
  window.__nextAction.branches.ready = loadBranches();
  return window.__nextAction;
}
