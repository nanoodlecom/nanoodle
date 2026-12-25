/* data-hash=4421825bdddce395 */
/* nanoodle-js browser engine — generated from nanoodle-js@src-aa73b524d098 (73 modules) */
(function () {
  "use strict";
  var __mods = {};
  function __def(name, fn) { __mods[name] = { fn: fn, x: null }; }
  function __req(name) {
    var m = __mods[name];
    if (!m) throw new Error("njs-engine: missing module " + name);
    if (!m.x) { m.x = {}; m.fn(m.x, __req); }
    return m.x;
  }
__def("browser.mjs", function (__x, __req) {
/**
 * Browser-oriented package entry (`import … from "nanoodle/browser"`).
 *
 * Goal: one engine for play/export/CLI. No module on this surface top-level
 * imports Node builtins (Phase D): the pure local-media paths (MP4CAT remux,
 * PCM-WAV trim, PNG resize/mask composite) and share-link decoding run in a
 * browser as-is — zlib work goes through Compression/DecompressionStream
 * there. Only the ffmpeg fallback and file-path helpers dynamically import
 * Node builtins when those code paths actually run.
 * See docs/DESIGN.md § "Replacing the browser executor".
 *
 * Prefer `Workflow.fromJSON(obj, { apiKey, fetch, payment })` in the browser;
 * `Workflow.load(path)` and `mediaFromFile` remain Node-only (dynamic `node:fs`).
 */
{ const __m = __req("workflow.mjs"); __x.Workflow = __m.Workflow; __x.RunResult = __m.RunResult; }
{ const __m = __req("errors.mjs"); __x.NanoodleError = __m.NanoodleError; __x.UnsupportedNodeError = __m.UnsupportedNodeError; __x.RunError = __m.RunError; }
{ const __m = __req("media.mjs"); __x.MediaRef = __m.MediaRef; __x.MEDIA_INLINE_MAX = __m.MEDIA_INLINE_MAX; __x.coerceMediaInput = __m.coerceMediaInput; __x.assertInlineMediaSize = __m.assertInlineMediaSize; __x.bytesToDataUrl = __m.bytesToDataUrl; __x.dataUrlBytes = __m.dataUrlBytes; __x.bytesToBase64 = __m.bytesToBase64; __x.base64ToBytes = __m.base64ToBytes; __x.sniffMime = __m.sniffMime; __x.b64ImageMime = __m.b64ImageMime; __x.extForMime = __m.extForMime; }
{ const __m = __req("client.mjs"); __x.NanoClient = __m.NanoClient; __x.httpError = __m.httpError; __x.costFromJson = __m.costFromJson; __x.costFromHeaders = __m.costFromHeaders; __x.costWithHeaders = __m.costWithHeaders; __x.sleep = __m.sleep; }
{ const __m = __req("chat-stream.mjs"); __x.isChatStream = __m.isChatStream; __x.readChatStream = __m.readChatStream; }
{ const __m = __req("resumable-media.mjs"); __x.runResumableMedia = __m.runResumableMedia; }
{ const __m = __req("graph.mjs"); __x.NODE_TYPES = __m.NODE_TYPES; __x.displayName = __m.displayName; __x.materialize = __m.materialize; __x.topoSort = __m.topoSort; __x.wiredFramesFloor = __m.wiredFramesFloor; __x.MAX_FRAMES = __m.MAX_FRAMES; }
{ const __m = __req("nodes.mjs"); __x.RUNNERS = __m.RUNNERS; __x.IMG_INPUT_ROLES = __m.IMG_INPUT_ROLES; } // per-node executors — the play delegation shim drives these directly
{ const __m = __req("model-rules.mjs"); __x.CRAFT_EFFORT = __m.CRAFT_EFFORT; __x.CRAFT_ROUNDS = __m.CRAFT_ROUNDS; __x.GAME_BUILDERS = __m.GAME_BUILDERS; __x.GAME_ROUNDS = __m.GAME_ROUNDS; } // the model picker marks these
{ const __m = __req("live-panel.mjs"); __x.liveLine = __m.liveLine; __x.livePanel = __m.livePanel; } // how one of these steps is coming along
{ const __m = __req("craft-view.mjs"); __x.modelStage = __m.modelStage; __x.sheetStage = __m.sheetStage; } // moving previews of Build 3D and Draw 2D
{ const __m = __req("catalog.mjs"); __x.catItem = __m.catItem; __x.chatModelCan = __m.chatModelCan; }
{ const __m = __req("io.mjs"); __x.deriveInputs = __m.deriveInputs; __x.deriveOutputs = __m.deriveOutputs; __x.deriveSettings = __m.deriveSettings; __x.INPUT_SPECS = __m.INPUT_SPECS; __x.SETTING_SPECS = __m.SETTING_SPECS; }
{ const __m = __req("branches.mjs"); __x.planBranches = __m.planBranches; }
{ const __m = __req("share.mjs"); __x.decodeShareUrl = __m.decodeShareUrl; __x.decodeShareFragment = __m.decodeShareFragment; __x.isShareRef = __m.isShareRef; __x.shareFragmentOf = __m.shareFragmentOf; }
{ const __m = __req("local-media.mjs"); __x.resizePlan = __m.resizePlan; __x.maskToSource = __m.maskToSource; __x.resizeCropImage = __m.resizeCropImage; __x.encodeWavMono = __m.encodeWavMono; }
{ const __m = __req("x402.mjs"); __x.parseNanoInvoice = __m.parseNanoInvoice; }
{ const __m = __req("qr.mjs"); __x.qrTerminal = __m.qrTerminal; __x.qrModules = __m.qrModules; }
{ const __m = __req("browser-media.mjs"); __x.mediaArrayBuffer = __m.mediaArrayBuffer; __x.watchLocalVideo = __m.watchLocalVideo; __x.extractBrowserFrames = __m.extractBrowserFrames; __x.recordCombinedVideo = __m.recordCombinedVideo; __x.combineBrowserVideos = __m.combineBrowserVideos; __x.tryTimedSoundtrack = __m.tryTimedSoundtrack; }
{ const __m = __req("mp4cat.mjs"); __x.MP4CAT = __m.MP4CAT; }

});
__def("workflow.mjs", function (__x, __req) {
const { NanoodleError, RunError, UnsupportedNodeError, fileErrorCode } = __req("errors.mjs");
const { enforceDeadline, normalizeTimeoutMs, reportedAbort, startDeadline } = __req("deadline.mjs");
const { NODE_TYPES, assertNodeRecord, displayName, isFieldWire, lockedNode, materialize, topoSort, wireIssue } = __req("graph.mjs");
const { COMPETING_INPUT_WIRES, conditionalNodes, linksBy, staticCompetingInputIssues } = __req("input-wires.mjs");
const { endpointOutPort } = __req("endpoint.mjs");
const { deriveInputs, deriveOutputs, deriveSettings, inputLookup, resolveInputKey, resolveSettingKey, settingLookup } = __req("io.mjs");
const { NanoClient } = __req("client.mjs");
const { DEFAULT_MAX_CONCURRENCY, executeGraph } = __req("engine.mjs");
const { missingTool, neededTools } = __req("tools.mjs");
const { isDataUrl, MediaRef, MEDIA_INLINE_MAX } = __req("media.mjs");
const { checkRequirements, REQUIRED_MEDIA_FIELD, soundTooLong } = __req("requirements.mjs");
const { RunResult } = __req("run-result.mjs");
const { decodeShareUrl, isShareRef } = __req("share.mjs");
const { planBranches } = __req("branches.mjs");
const { coerceInput, coerceSetting, normalizeFields, settingValueProblem } = __req("values.mjs");

__x.RunResult = RunResult;

/** Env / process access — safe when `process` is missing (browsers, some workers). */
function envApiKey() {
  try {
    return typeof process !== "undefined" && process.env ? process.env.NANOGPT_API_KEY : undefined;
  } catch {
    return undefined;
  }
}

function warnGraph(msg) {
  try {
    if (typeof process !== "undefined" && typeof process.emitWarning === "function") {
      process.emitWarning(msg, { code: "NANOODLE_GRAPH" });
      return;
    }
  } catch { /* ignore */ }
  if (typeof console !== "undefined" && console.warn) console.warn("[nanoodle]", msg);
}

/** Parse a saved graph, naming where it came from when the JSON is broken. */
function parseGraphJson(text, where) {
  try {
    return JSON.parse(text.replace(/^\ufeff/, "")); // editors on Windows add a byte-order mark
  } catch (e) {
    // V8 quotes the start of the text in some messages; the file name says where instead.
    const why = String(text).trim() === "" ? "it is empty"
      : String(e.message).replace(/, ".*" is not valid JSON$/s, "");
    throw new NanoodleError(`${where} is not valid JSON — ${why}`, { code: "invalid-json", cause: e });
  }
}

/** Graph file bytes as text. Replacing broken characters would quietly change a prompt someone pays for. */
function decodeGraphFile(bytes, path) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (e) {
    throw new NanoodleError(`${path} is not valid UTF-8 text — save it as UTF-8`, { code: "invalid-json", cause: e });
  }
}

/** A file-system failure reading a graph, in the caller's terms. */
function graphFileError(path, e) {
  const code = e && e.code;
  let message;
  if (code === "ENOENT") {
    message = `graph not found: ${path} (ENOENT)`;
    // A share link pasted without its scheme reads as a file name.
    if (/#(?:g|j|a)=/.test(String(path)) && !/^https?:/i.test(String(path))) {
      message += " — to open a share link, include https:// at the start";
    }
  } else if (code === "EISDIR") {
    message = `${path} is a folder — pass the noodle-graph.json file inside it (EISDIR)`;
  } else {
    message = `cannot read graph ${path} — ${e && e.message ? e.message : String(e)}`;
  }
  return new NanoodleError(message, { code: fileErrorCode(e), cause: e });
}

function isPlainObject(v) {
  if (v == null || typeof v !== "object") return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/**
 * Does this clip only feed Trim steps, whose output is what reaches a request, or avatars, for which
 * soundOverLimit looks?
 */
function isCheckedLater(entry, outbound, byId) {
  if (entry.kind !== "audio" || byId.get(entry.nodeId)?.type !== "aupload") return false;
  const destinations = outbound.get(entry.nodeId);
  return destinations.length > 0 && destinations.every(({ from, to }) =>
    from.port === "audio" && to.port === "audio" && ["trim", "lipsync"].includes(byId.get(to.node)?.type));
}

/** An optional media input left empty: its wire will deliver a blank, not a file. */
function isEmptyUpload(node, fields, pending) {
  const [field] = REQUIRED_MEDIA_FIELD[node.type] ?? [];
  return !!field && !pending.get(node.id).has(field) && String(fields.get(node.id)[field] ?? "").trim() === "";
}

/**
 * The first avatar whose sound is over the limit of a request by itself, where that is known now: { node, picture }.
 * A sound that was given for this run counts even for a step that may not run or whose failure would be skipped.
 */
function soundOverLimit(nodes, certain, supplied, inbound, held) {
  const tooLong = (wire) => { const url = held(wire); return isDataUrl(url) && url.length > MEDIA_INLINE_MAX; };
  for (const node of nodes) {
    if (node.type !== "lipsync") continue;
    const wires = (port) => inbound.get(node.id).filter((l) => l.to.port === port);
    const sounds = wires("audio");
    const sure = certain.includes(node) && sounds.length > 0 && sounds.every(tooLong);
    if (!sure && !sounds.some((wire) => supplied.has(wire.from.node) && tooLong(wire))) continue;
    const [picture] = wires("image");
    return { node, picture: picture ? held(picture) : null };
  }
  return null;
}

/** What a wire will deliver, when that is known now: the clip an upload step holds. */
function heldMedia({ from }, byId, fields, pending) {
  const [field] = REQUIRED_MEDIA_FIELD[byId.get(from.node).type] ?? [];
  return field && !pending.get(from.node).has(field) ? fields.get(from.node)[field] : undefined;
}

/** The same failure, saying which step it belongs to. */
function atNode(e, node) {
  const named = [`(node ${node.id})`, `node ${node.id} `, `"${node.id}.`].some((words) => e.message.includes(words));
  return new NanoodleError(named ? e.message : `${e.message} (node ${node.id})`, { code: e.code, nodeId: node.id });
}

/** Do the work for one node, and have a failure name it. */
function forNode(id, work) {
  try { return work(); } catch (e) { throw e instanceof NanoodleError ? atNode(e, { id }) : e; }
}

/**
 * The code a failed run goes by: that of the first step, in graph order, that broke by itself. A
 * failure that onError "skip" tolerated counts only when there is no other.
 */
function rootCode(errors, nodes) {
  const own = errors.filter((e) => e.code !== "upstream-failed");
  // A step whose inputs were all skipped only passes on an earlier failure.
  const caused = own.filter((e) => e.code !== "inputs-skipped");
  const causes = caused.length ? caused : own;
  const code = (causes.find((e) => nodes[e.nodeId]?.status === "error") ?? causes[0])?.code;
  return code ? { code } : {};
}

/** Refuse the run when a step that is sure to run lacks a program. A run that is stopped meanwhile is left to the engine. */
async function checkTools(tools, signal) {
  const answers = new Map();
  for (const { node, tool } of tools) {
    if (signal.aborted) return;
    if (!answers.has(tool)) {
      try { answers.set(tool, await missingTool(tool, { signal })); }
      catch (e) {
        if (signal.aborted) return;
        throw e;
      }
    }
    const error = answers.get(tool);
    if (error) throw atNode(error, node);
  }
}

function assertConcurrency(value) {
  if (Number.isSafeInteger(value) && value > 0) return value;
  throw new NanoodleError("maxConcurrency expects a whole number of steps, 1 or more", { code: "invalid-setting" });
}

class Workflow {
  /**
   * @param {object} graphData parsed noodle-graph.json
   * @param {{ apiKey?, payment?, baseUrl?, fetch?, pollIntervals?, timeouts?, maxPollFailures?, quiet?, catalog? }} [opts]
   *   quiet: do not print warnings; read them from loadWarnings and the run's result
   *   catalog: opt-in raw model-catalog arrays ({ chat, image, video, audio, model3d }) enabling
   *   the same payload gates play RUNTIME_JS applies (see src/catalog.mjs) — data only,
   *   never fetched by the library
   */
  constructor(graphData, opts = {}) {
    const { nodes, links, warnings, issues } = materialize(graphData);
    this.graph = { nodes, links };
    this.catalog = opts.catalog || null;
    /**
     * Prompt character caps learned from live 400s ("kind:id" → cap), on top of the probed table in
     * prompt-caps.mjs. Per-instance and in-memory: a run that hits an unknown model's limit teaches
     * the next run of the same Workflow, which is where a retry actually happens.
     */
    this._promptCaps = new Map();
    /** Load-time graph warnings as text: unknown node types, invalid wires, placeholders in media fields. */
    this.warnings = warnings;
    /**
     * The same as [{ code, message, nodeId? }], and also "cycle", which run() refuses by itself, and
     * "share-link-recovered" when the link was damaged. Those are not in `warnings`, which hosts
     * read as their own reasons not to run a graph.
     */
    this.loadWarnings = issues;
    this._quiet = !!opts.quiet;
    this.client = new NanoClient({
      apiKey: opts.apiKey !== undefined ? opts.apiKey : envApiKey(),
      baseUrl: opts.baseUrl,
      fetch: opts.fetch,
      pollIntervals: opts.pollIntervals,
      timeouts: opts.timeouts,
      maxPollFailures: opts.maxPollFailures,
      payment: opts.payment, // accountless x402: a callback that sends the Nano invoice (never a seed)
    });
    /** [{ key, nodeId, field, kind, label, optional, def, options? }] */
    this.inputs = deriveInputs(this.graph, this.catalog);
    /** [{ key, nodeId, type, ports }] */
    this.outputs = deriveOutputs(this.graph);
    /** [{ key, nodeId, field, kind, def, options?, locked? }] */
    this.settings = deriveSettings(this.graph);
    for (const { message } of issues) this._say(message);
  }

  _say(message) {
    if (!this._quiet) warnGraph(message);
  }

  /**
   * Load a workflow from a noodle-graph.json file on disk, or from any nanoodle
   * share link — a full URL (nanoodle.com/#g=…, /play.html#a=…, a da.gd/TinyURL
   * short link) or a bare #g=/#j=/#a= fragment. Direct fragment links decode
   * offline; only fragment-less short links touch the network (redirect-header
   * reads, no credentials attached).
   *
   * File paths use Node's `fs` (dynamic import). In browsers, pass a parsed
   * object / JSON string to `Workflow.fromJSON`, or a share URL/fragment.
   */
  static async load(src, opts = {}) {
    if (isShareRef(src)) {
      const { graph, recovered } = await decodeShareUrl(src, { fetch: opts.fetch });
      const wf = new Workflow(graph, opts);
      if (recovered) {
        const message = "share link was damaged (usually a copy/paste artifact) — recovered the graph's nodes and wires best-effort; re-copy the link from the editor for a pristine version";
        wf.loadWarnings.push({ code: "share-link-recovered", message });
        wf._say(message);
      }
      return wf;
    }
    if (typeof src === "string" && /^\s*[\[{]/.test(src)) {
      return Workflow.fromJSON(src, opts);
    }
    const { readFile } = await import("node:fs/promises");
    let bytes;
    try {
      bytes = await readFile(src);
    } catch (e) {
      throw graphFileError(src, e);
    }
    return new Workflow(parseGraphJson(decodeGraphFile(bytes, String(src)), String(src)), opts);
  }

  /** Build from a parsed object or a JSON string. */
  static fromJSON(objOrString, opts = {}) {
    const data = typeof objOrString === "string" ? parseGraphJson(objOrString, "graph JSON") : objOrString;
    return new Workflow(data, opts);
  }

  /**
   * Execute the whole graph.
   * @param {object|string|Uint8Array|MediaRef} inputs friendly-keyed values, or a bare scalar
   *   when the workflow has exactly one required input
   * @param {{ settings?, defaults?, timeoutMs?, signal?, maxConcurrency?, onProgress? }} [runOpts]
   *   defaults: false treats graph fields as authoritative — no def backfill for
   *   unsupplied inputs (the play UI materializes defs into fields itself, so a
   *   deliberately blank field must stay blank when it delegates to this engine)
   *   maxConcurrency: steps in flight at once (default 32)
   * @returns {Promise<RunResult>} rejects with NanoodleError when the run cannot start, before
   *   anything is sent, and with RunError (carrying .result) when it started and an output failed
   */
  async run(inputs = {}, runOpts = {}) {
    const { settings = {}, defaults = true, timeoutMs, signal, maxConcurrency = DEFAULT_MAX_CONCURRENCY, onProgress } = runOpts;
    const plan = this._plan(inputs, settings, defaults);
    // How much of the sound would fit depends on the picture, and reading that has to wait.
    if (plan.tooLong) throw atNode(await soundTooLong(plan.tooLong.picture, { fetch: this.client.fetch }), plan.tooLong.node);
    const runTimeoutMs = normalizeTimeoutMs(timeoutMs, "run timeoutMs");
    assertConcurrency(maxConcurrency);

    const controller = new AbortController();
    const onOuterAbort = () => controller.abort(signal.reason);
    if (signal?.aborted) onOuterAbort();
    else signal?.addEventListener("abort", onOuterAbort, { once: true });
    const timer = runTimeoutMs == null ? null : startDeadline(controller, runTimeoutMs, `run timed out after ${runTimeoutMs}ms`);
    let ran;
    try {
      // Looking for programs is the one check that has to wait, so only wait when needed.
      if (plan.tools.length) await checkTools(plan.tools, controller.signal);
      // API key (or an x402 payment callback) required only when the graph actually calls NanoGPT
      if (!this.client.apiKey && !this.client.payment && plan.hasNetwork) {
        throw new NanoodleError("no API key — pass { apiKey } to Workflow.load/fromJSON, set NANOGPT_API_KEY, or pass { payment } for accountless x402 runs (this workflow calls the NanoGPT API)", { code: "no-key" });
      }
      if (plan.hasNetwork) {
        this.client._assertKey();
        this.client._assertBaseUrl();
      }
      ran = await executeGraph({
        client: this.client, catalog: this.catalog, promptCaps: this._promptCaps, warn: (message) => this._say(message),
        plan, controller, maxConcurrency, onProgress,
      });
    } finally {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener("abort", onOuterAbort);
    }
    return this._finish(ran, plan, controller.signal);
  }

  /**
   * Everything that can be settled before the first request: the graph's shape, every name and
   * value the caller gave, and whether any step is already certain to fail. Throws, or returns
   * what the engine needs.
   */
  _plan(inputs, settings, defaults) {
    const graph = this.graph;
    for (const [index, n] of graph.nodes.entries()) {
      // Workflow.graph can be edited after materialize; validate before scheduling it.
      assertNodeRecord(n, index);
      if (n.unknown || !Object.hasOwn(NODE_TYPES, n.type)) {
        throw new UnsupportedNodeError(
          `node ${n.id}: unknown node type '${n.type}' — this graph needs a newer nanoodle library`,
          { code: "unknown-node-type", nodeId: n.id, nodeType: n.type });
      }
    }
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    for (const link of graph.links) {
      const issue = wireIssue(link, byId);
      if (issue) throw new NanoodleError(issue.message, { code: issue.code });
    }

    // Resolve every key before running or spending anything.
    const suppliedInputs = this._resolveInputs(inputs);
    const suppliedSettings = this._resolveSettings(settings, byId);

    const order = topoSort(graph); // throws naming cyclic nodes
    const branches = planBranches(graph, order.map(n => n.id));
    const inbound = linksBy("to", graph), outbound = linksBy("from", graph);
    const hasNetwork = graph.nodes.some((n) => NODE_TYPES[n.type].network);

    // effective fields: graph fields + settings overrides + user inputs
    const fields = new Map(graph.nodes.map((n) => [n.id, { ...n.fields }]));
    const fieldsFor = (node) => fields.get(node.id);
    for (const { entry, value } of suppliedSettings) {
      const own = fields.get(entry.nodeId);
      own[entry.field] = coerceSetting(entry, value);
      if (entry.field === "language") own.languagePicked = own.language; // a choice (speechLanguage)
    }
    const conditional = conditionalNodes(graph, order, branches, fieldsFor);
    const inputConflict = staticCompetingInputIssues(graph, order, branches, fieldsFor, conditional)[0];
    if (inputConflict) throw new NanoodleError(inputConflict, { code: COMPETING_INPUT_WIRES });
    for (const { entry, value } of suppliedInputs) {
      // Mixed/network graphs keep the ~4 MB inline cap so we fail before spending on an
      // oversize body. Local-only graphs never POST media.
      const enforceInlineMax = hasNetwork && !isCheckedLater(entry, outbound, byId);
      fields.get(entry.nodeId)[entry.field] = forNode(entry.nodeId, () => coerceInput(entry, value, { enforceInlineMax }));
    }
    const pending = new Map(graph.nodes.map((n) =>
      [n.id, new Set(inbound.get(n.id).filter((l) => isFieldWire(n, l)).map((l) => l.to.port))]));
    for (const n of graph.nodes) normalizeFields(n, fields.get(n.id), pending.get(n.id));
    this._fillInputs(fields, new Set(suppliedInputs.map(({ entry }) => entry)), defaults);

    // A wired timeout is read when it arrives.
    for (const n of graph.nodes) if (!pending.get(n.id).has("timeoutMs")) forNode(n.id, () => normalizeTimeoutMs(fields.get(n.id).timeoutMs, `node ${n.id} timeoutMs`));

    // Steps the run is sure to reach, and whose failure is sure to fail it.
    const certain = graph.nodes.filter((n) => !conditional.has(n.id) && fields.get(n.id).onError !== "skip");
    const tools = [];
    for (const n of certain) {
      const wires = inbound.get(n.id).filter((l) => !isFieldWire(n, l));
      const ports = new Map(wires.map((l) => [l.to.port, !isEmptyUpload(byId.get(l.from.node), fields, pending)]));
      const media = new Map(wires.map((l) => [l.to.port, heldMedia(l, byId, fields, pending)]));
      const given = { ports, media, pending: pending.get(n.id), catalog: this.catalog };
      try {
        checkRequirements(n.type, { ...n, fields: fields.get(n.id) }, given);
      } catch (e) {
        throw atNode(e, n);
      }
      for (const tool of neededTools(n.type, fields.get(n.id), given)) tools.push({ node: n, tool });
    }
    const supplied = new Set(suppliedInputs.map(({ entry }) => entry.nodeId));
    const tooLong = soundOverLimit(graph.nodes, certain, supplied, inbound, (wire) => heldMedia(wire, byId, fields, pending));
    return { graph, byId, order, branches, inbound, outbound, fields, tools, tooLong, hasNetwork, defaults };
  }

  _resolveInputs(inputs) {
    // bare scalar → the single required input
    if (!isPlainObject(inputs)) {
      const required = this.inputs.filter((i) => !i.optional);
      if (required.length !== 1) {
        throw new NanoodleError(
          `a bare input value needs exactly one required input; this workflow has ${required.length} ` +
          `(${required.map((i) => `"${i.key}"`).join(", ")}) — pass an object instead`, { code: "invalid-input" });
      }
      return [{ entry: required[0], value: inputs }];
    }
    const given = Object.entries(inputs);
    if (!given.length) return [];
    const lookup = inputLookup(this.graph, this.inputs, this.catalog);
    return given.map(([key, value]) => ({ entry: resolveInputKey(this.graph, this.inputs, key, lookup), value }));
  }

  _resolveSettings(settings, byId) {
    const given = Object.entries(settings);
    if (!given.length) return [];
    const lookup = settingLookup(this.graph, this.settings);
    const problems = [], problemNodes = new Set();
    const resolved = given.map(([key, value]) => {
      const entry = resolveSettingKey(this.graph, this.settings, key, lookup);
      const target = byId.get(entry.nodeId);
      if (lockedNode(target)) {
        throw new NanoodleError(
          `setting "${key}" targets locked node ${entry.nodeId} (${displayName(target)}) — ` +
          `a locked node always runs with its stored fields, so settings can't override ${entry.nodeId}.${entry.field}`,
          { code: "locked", nodeId: entry.nodeId });
      }
      // Check the value now: a runner drops a number it can't parse, so a typo would
      // otherwise run (and bill) with the graph's own value instead.
      const problem = settingValueProblem(entry, value, target);
      if (problem) { problems.push(problem); problemNodes.add(entry.nodeId); }
      return { entry, value };
    });
    if (problems.length) {
      throw new NanoodleError(problems.length === 1 ? problems[0]
        : `${problems.length} settings are invalid — ${problems.join("; ")}`,
        { code: "invalid-setting", ...(problemNodes.size === 1 ? { nodeId: [...problemNodes][0] } : {}) });
    }
    return resolved;
  }

  /** Backfill input defaults and refuse a required input that is still empty. */
  _fillInputs(fields, explicit, defaults) {
    for (const entry of this.inputs) {
      const own = fields.get(entry.nodeId);
      const v = own[entry.field];
      if (v != null && String(v).trim() !== "") continue;
      // an EXPLICIT empty value clears an optional input (e.g. run with no system prompt) —
      // the def only backfills when the key wasn't supplied at all (the app's prefilled textarea)
      if (entry.optional && (explicit.has(entry) || !defaults)) continue;
      if (defaults && entry.def != null && String(entry.def) !== "") own[entry.field] = entry.def;
      else if (!entry.optional) {
        throw new NanoodleError(`missing required input "${entry.key}" (${entry.nodeId}.${entry.field})`,
          { code: "missing-input", nodeId: entry.nodeId });
      }
    }
  }

  /** Turn what the engine did into a RunResult, or a RunError when an output failed. */
  _finish(ran, { byId }, signal) {
    const { nodes, errors, gated, cost } = ran;
    const outputEntries = [];
    for (const o of this.outputs) {
      const rec = nodes[o.nodeId];
      if (!rec || !(rec.status === "done" || (rec.status === "gated" && rec.out))) continue;
      let primary = o.ports[0];
      if (o.type === "endpoint") primary = endpointOutPort(byId.get(o.nodeId), rec.out);
      else if (o.type === "render3d") {
        // Render 3D emits only one port. Settings and wires can change its mode after inspection.
        primary = o.ports.find(p => Object.hasOwn(rec.out, p.name)) ?? primary;
      }
      const value = this._wrapValue(rec.out?.[primary.name], primary.type);
      outputEntries.push([o.key, value], [o.nodeId, value]);
    }
    const result = new RunResult({
      outputs: Object.fromEntries(outputEntries),
      nodes, errors, gated,
      payments: ran.payments.map(p => ({ ...p })), // an injected fetch may still settle after abort
      promptTrims: ran.promptTrims,
      warnings: ran.warnings,
      costUsd: cost.total,
      costExact: cost.exact,
      remainingBalance: cost.balance,
    });
    // sinks a closed gate skipped: get() names the gate instead of "no output"
    Object.defineProperty(result, "_gatedOutputs", {
      enumerable: false,
      value: this.outputs.filter((o) => nodes[o.nodeId]?.gatedBy)
        .map((o) => ({ key: o.key, nodeId: o.nodeId, gateName: displayName(byId.get(nodes[o.nodeId].gatedBy)) })),
    });

    // timeout/abort must fail the run even when local media finished after the deadline
    // (or nodes never observed the signal). Prefer the abort reason when present.
    enforceDeadline(signal);
    if (signal.aborted) {
      const reason = reportedAbort(signal);
      const unsettled = result.payments.filter(p => !p.redeemed);
      const recovery = unsettled.length ? ` Check the original payment status before paying again (${unsettled.map(p => p.paymentId).join(", ")}).` : "";
      throw new RunError(reason.message + recovery, result, { code: reason.code, ...(reason.cause ? { cause: reason.cause } : {}) });
    }

    const named = (outputs) => outputs.map((o) => `"${o.key}": ${nodes[o.nodeId].error}`).join("; ");
    const failedSinks = this.outputs.filter((o) => nodes[o.nodeId]?.status === "error");
    if (failedSinks.length) {
      // "upstream failed: X" only names the sink's neighbor — name the node(s) that actually broke
      const sinkIds = new Set(failedSinks.map((o) => o.nodeId));
      const roots = errors.filter((e) => !sinkIds.has(e.nodeId) && e.code !== "upstream-failed");
      const cause = roots.length ? ` (root cause — ${roots.map((e) => `"${e.name}": ${e.message}`).join("; ")})` : "";
      throw new RunError("run failed — " + named(failedSinks) + cause, result, rootCode(errors, nodes));
    }
    // onError:"skip" never makes a run succeed with nothing: if every output skipped, fail.
    const skippedSinks = this.outputs.filter((o) => nodes[o.nodeId]?.skipReason === "error");
    if (this.outputs.length && skippedSinks.length === this.outputs.length) {
      throw new RunError("run failed — every output was skipped after failing: " + named(skippedSinks), result, rootCode(errors, nodes));
    }
    return result;
  }

  _wrapValue(value, portType) {
    if (portType !== "text" && typeof value === "string" && value) {
      return new MediaRef(value, { fetch: this.client.fetch });
    }
    return value;
  }
}

__x.Workflow = Workflow;
});
__def("errors.mjs", function (__x, __req) {
/** Base error for everything nanoodle throws deliberately. */
class NanoodleError extends Error {
  /**
   * @param {string} message
   * @param {object} [props] extra fields (e.g. { code: "auth" | "blocked" | "funds" | "http", status })
   */
  constructor(message, props = {}) {
    super(message);
    this.name = "NanoodleError";
    Object.assign(this, props);
  }
}

/** A node in the graph cannot be executed by this library (browser-only media op / unknown type). */
class UnsupportedNodeError extends NanoodleError {
  constructor(message, props = {}) {
    super(message, props);
    this.name = "UnsupportedNodeError";
  }
}

/**
 * run() rejects with this when a sink (output) node failed.
 * `.result` carries the partial RunResult (successful lanes, per-node errors, cost so far).
 */
class RunError extends NanoodleError {
  constructor(message, result, props = {}) {
    super(message, props);
    this.name = "RunError";
    this.result = result;
  }
}

/**
 * The shared code for a file that could not be read. Which system error it was stays on the cause.
 * The file is missing, or it is there and unusable: a folder, or no permission.
 */
function fileErrorCode(e) {
  return e?.code === "ENOENT" ? "file-not-found" : "file-unreadable";
}

__x.NanoodleError = NanoodleError; __x.UnsupportedNodeError = UnsupportedNodeError; __x.RunError = RunError; __x.fileErrorCode = fileErrorCode;
});
__def("media.mjs", function (__x, __req) {
const { NanoodleError } = __req("errors.mjs");
const { throwIfAborted } = __req("deadline.mjs");
const { discard, download, retryGet } = __req("http.mjs");

/** NanoGPT's edge rejects request bodies over ~4.5 MB; media rides inline as base64 (no upload endpoint). */
const MEDIA_INLINE_MAX = 4.4 * 1024 * 1024;
/** A clip to transcribe goes out as a file, which has its own limit. */
const TRANSCRIBE_MAX_BYTES = 3.5 * 1024 * 1024;

/* ---------- base64 (browser + Node; no hard Buffer dependency) ------------ */

/** @param {Uint8Array|ArrayBuffer|number[]} bytes */
function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof Buffer !== "undefined") return Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString("base64");
  // chunked to avoid call-stack / arg limits on large media
  const CH = 0x8000;
  let bin = "";
  for (let i = 0; i < u8.length; i += CH) {
    bin += String.fromCharCode.apply(null, u8.subarray(i, i + CH));
  }
  return btoa(bin);
}

/** @param {string} b64 @returns {Uint8Array} */
function base64ToBytes(b64) {
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(b64, "base64");
    // Large buffers own their memory, so they need no second copy. Small ones share a pool.
    return buf.buffer.byteLength === buf.length ? new Uint8Array(buf.buffer) : new Uint8Array(buf);
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Sniff an image's format from its base64 magic bytes (mirrors the nanoodle app runtime). */
/** What follows a BOM, the XML declaration and comments. One pass: one pattern for it all can take forever. */
function afterProlog(text) {
  let at = text.startsWith("\xef\xbb\xbf") ? 3 : 0;
  const skipBlank = () => { while (/\s/.test(text[at] ?? "")) at++; };
  skipBlank();
  if (/^<\?xml/i.test(text.slice(at, at + 5))) {
    const end = text.indexOf(">", at);
    if (end < 0) return "";
    at = end + 1;
    skipBlank();
  }
  while (text.startsWith("<!--", at)) {
    const end = text.indexOf("-->", at + 4);
    if (end < 0) return "";
    at = end + 3;
    skipBlank();
  }
  return text.slice(at);
}

function b64ImageMime(b64) {
  if (b64.startsWith("/9j/")) return "image/jpeg";
  if (b64.startsWith("iVBOR")) return "image/png";
  if (b64.startsWith("R0lG")) return "image/gif";
  if (b64.startsWith("UklG")) return "image/webp";
  // SVG may start with a BOM, XML declaration, or comments. Inspect a bounded
  // prefix as text only; no XML parsing or execution.
  try {
    const head = atob(b64.slice(0, 8192));
    if (/^<svg(?:\s|\/?>)/i.test(afterProlog(head))) return "image/svg+xml";
  } catch { /* malformed/unknown base64 keeps the raster fallback */ }
  return "image/png";
}

const EXT_MIME = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
  ".webp": "image/webp", ".bmp": "image/bmp", ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".opus": "audio/ogg",
  ".aac": "audio/aac", ".flac": "audio/flac", ".m4a": "audio/mp4",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".mkv": "video/x-matroska",
  ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".ply": "model/ply",
  ".txt": "text/plain", ".json": "application/json", ".html": "text/html",
};

const MIME_EXT = {
  "image/svg+xml": "svg", "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp",
  "audio/mpeg": "mp3", "audio/wav": "wav", "audio/ogg": "ogg", "audio/aac": "aac",
  "audio/flac": "flac", "audio/mp4": "m4a",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
  "model/gltf-binary": "glb", "model/gltf+json": "gltf", "model/ply": "ply", "application/ply": "ply", "application/x-ply": "ply",
  "text/plain": "txt", "application/json": "json", "text/html": "html",
};

/**
 * A URL safe to put in an error or log line: origin + path only.
 * Presigned query strings (and any other search/fragment) are dropped, so a
 * signature or a key that rode along in the query cannot leak via an error.
 */
function redactUrl(url) {
  const s = String(url || "");
  try {
    const u = new URL(s);
    return u.origin + u.pathname;
  } catch {
    const cut = s.search(/[?#]/);
    return (cut >= 0 ? s.slice(0, cut) : s).slice(0, 120);
  }
}

/** Best-effort file extension for a MIME type (used by the CLI --out saver). */
function extForMime(mime) {
  return MIME_EXT[String(mime || "").split(";")[0].trim().toLowerCase()] || "bin";
}

/** Extension → MIME (for mediaFromFile and friends). */
function mimeFromExt(ext) {
  return EXT_MIME[String(ext || "").toLowerCase()] || null;
}

/** Sniff a MIME type from magic bytes of common media containers. */
function sniffMime(bytes) {
  const b = bytes;
  const ascii = (off, s) => {
    for (let i = 0; i < s.length; i++) if (b[off + i] !== s.charCodeAt(i)) return false;
    return true;
  };
  if (b.length >= 8 && b[0] === 0x89 && ascii(1, "PNG")) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (ascii(0, "GIF8")) return "image/gif";
  if (ascii(0, "RIFF") && b.length >= 12 && ascii(8, "WEBP")) return "image/webp";
  if (ascii(0, "RIFF") && b.length >= 12 && ascii(8, "WAVE")) return "audio/wav";
  if (ascii(0, "ID3") || (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  if (ascii(0, "OggS")) return "audio/ogg";
  if (ascii(0, "fLaC")) return "audio/flac";
  if (b.length >= 12 && ascii(4, "ftyp")) return "video/mp4";
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  if (b.length >= 4 && ascii(0, "glTF")) return "model/gltf-binary";
  if (/^ply\r?\nformat (?:ascii|binary_little_endian|binary_big_endian) 1\.0\r?\n/.test(new TextDecoder().decode(b.subarray(0, 64)))) return "model/ply";
  return "application/octet-stream";
}

/** Encode bytes as a data: URL, sniffing the MIME when not given. */
function bytesToDataUrl(bytes, mime) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return "data:" + (mime || sniffMime(u8)) + ";base64," + bytesToBase64(u8);
}

/** A data: URL, in any letter case. */
function isDataUrl(value) {
  return typeof value === "string" && /^data:/i.test(value);
}

/** The media type an answer declares, "" when it names none or only says "binary". */
function mediaTypeOf(response) {
  const type = (response?.headers?.get?.("content-type") || "").split(";")[0].trim().toLowerCase();
  return type === "application/octet-stream" || type === "binary/octet-stream" ? "" : type;
}

/** application/json and its relatives, but not model/gltf+json, which is a file. */
function isJsonType(type) {
  return /^(?:application|text)\/(?:[\w.+-]+\+)?json$/.test(type);
}

/** What a server sends when it has no file to give: a web page or a message. */
function isPageType(type) {
  return type === "text/html" || type === "application/xhtml+xml" || isJsonType(type);
}

/** Decode a data: URL into { bytes, mime }. */
function dataUrlBytes(url) {
  const comma = url.indexOf(",");
  if (!isDataUrl(url) || comma < 0) throw new NanoodleError("not a data: URL", { code: "invalid-input" });
  const head = url.slice(5, comma);
  const mime = (head.split(";")[0] || "application/octet-stream") || "application/octet-stream";
  const body = url.slice(comma + 1);
  if (/;base64$/i.test(head) || /;base64;/i.test(head + ";")) return { bytes: base64ToBytes(body), mime };
  try {
    return { bytes: new TextEncoder().encode(decodeURIComponent(body)), mime };
  } catch (e) {
    throw new NanoodleError("a data: URL has a broken percent escape", { code: "invalid-input", cause: e });
  }
}

/**
 * Internal hosted-media GET, without credentials. A busy host, a lost connection or a cut-off body
 * is tried again from scratch. Errors have code "download" and stay redacted even when fetch puts a
 * signed URL in its exception. More than `maxBytes` is refused as soon as it is known.
 */
async function downloadMedia(url, { fetch: fetchFn = globalThis.fetch, signal, what = "media", maxBytes, idleMs, noPage = false } = {}) {
  if (typeof fetchFn !== "function") throw new NanoodleError("can't download media: no fetch available", { code: "download" });
  try {
    return await retryGet(() => download(async (get) => {
      const r = await fetchFn(url, { signal: get.signal, ...get.options });
      if (!r.ok) {
        throw new NanoodleError(`couldn't download ${what} (${r.status}): ${redactUrl(url)}`, { code: "download", status: r.status });
      }
      if (maxBytes && Number(r.headers?.get?.("content-length")) > maxBytes) {
        await discard(r);
        throw tooLarge(what, maxBytes);
      }
      const bytes = await get.read(r, (total) => { if (total > maxBytes) throw tooLarge(what, maxBytes); });
      // For a file that goes into a request: a page is what a server sends when it has no file to give.
      if (noPage && (!bytes.length || isPageType(mediaTypeOf(r)))) {
        throw new NanoodleError(`couldn't download ${what}: ${redactUrl(url)} answered with ${bytes.length ? "a page or message" : "nothing"} instead of a file`, { code: "download" });
      }
      return { bytes, response: r };
    }, { fetch: fetchFn, signal, what: `${what} from ${redactUrl(url)}`, idleMs }), signal);
  } catch (e) {
    throwIfAborted(signal);
    if (e?.code === "download") throw Object.assign(e, { url: String(url) });
    if (e instanceof NanoodleError || e?.name === "AbortError" || e?.code === "aborted") throw e;
    throw new NanoodleError(`couldn't download ${what}: ${redactUrl(url)}`, { code: "download", url: String(url) });
  }
}

const tooLarge = (what, maxBytes) =>
  new NanoodleError(`${what} exceeds ${Math.round(maxBytes / 1024 / 1024)} MiB`, { code: "media-failed", tooLarge: true });

/** The bytes behind a media value: a data: URL, a web link (fetched without credentials) or a MediaRef. */
async function mediaBytes(value, { fetch, signal, what = "media", maxBytes } = {}) {
  const url = value?.url ?? value;
  if (url == null || url === "") throw new NanoodleError("no media input", { code: "missing-input" });
  if (isDataUrl(url)) {
    if (maxBytes && url.length > maxBytes * 3 + 256) throw tooLarge(what, maxBytes);
    const { bytes } = dataUrlBytes(url);
    if (maxBytes && bytes.length > maxBytes) throw tooLarge(what, maxBytes);
    return bytes;
  }
  if (typeof url !== "string" || !/^https?:/i.test(url)) {
    throw new NanoodleError(`${what} must be a data: or http(s) URL`, { code: "invalid-input" });
  }
  return (await downloadMedia(url, { ...(fetch ? { fetch } : {}), signal, what, maxBytes })).bytes;
}

/**
 * A media output value: a data: or https URL plus lazy byte access.
 * String-coerces to the URL so it drops into templates / JSON naturally.
 *
 * `.save(path)` is Node-only (dynamic `node:fs`); browsers should use `.bytes()` + download.
 */
class MediaRef {
  /**
   * @param {string} url data: or http(s) URL
   * @param {{ mime?: string, fetch?: typeof fetch }} [opts]
   */
  constructor(url, opts = {}) {
    this.url = url;
    this._mime = opts.mime || null;
    this._fetch = opts.fetch || globalThis.fetch;
    if (!this._mime && isDataUrl(url)) {
      const head = url.slice(5, url.indexOf(","));
      this._mime = head.split(";")[0] || null;
    }
  }

  get mime() { return this._mime; }

  toString() { return this.url; }
  toJSON() { return this.url; }

  /** Read the raw media bytes, optionally cancelling the download with a signal. */
  async bytes({ signal } = {}) {
    signal?.throwIfAborted();
    let bytes;
    if (isDataUrl(this.url)) bytes = dataUrlBytes(this.url).bytes;
    else {
      const downloaded = await downloadMedia(this.url, { fetch: this._fetch, signal });
      bytes = downloaded.bytes;
      if (!this._mime) {
        const r = downloaded.response;
        const ct = r.headers && r.headers.get && r.headers.get("content-type");
        if (ct) this._mime = ct.split(";")[0].trim();
      }
    }
    // CDNs commonly serve model assets as generic binary. Sniff their actual
    // format before the CLI or save() chooses a filename extension.
    if (!this._mime || /^(?:application|binary)\/octet-stream$/i.test(this._mime)) this._mime = sniffMime(bytes);
    return bytes;
  }

  /** Write bytes (Node only); append a media extension if absent, and return the saved path. */
  async save(path) {
    const { writeFile } = await import("node:fs/promises");
    const { extname } = await import("node:path");
    const bytes = await this.bytes();
    if (typeof path === "string" && !extname(path)) path += "." + extForMime(this.mime);
    await writeFile(path, bytes);
    return path;
  }
}

/**
 * Read a local file as a media input value: `{ data, mime }` (Node only).
 * MIME comes from the extension, else magic-byte sniffing.
 */
async function mediaFromFile(path, mime) {
  const { readFile } = await import("node:fs/promises");
  const { extname } = await import("node:path");
  const data = await readFile(path);
  const u8 = new Uint8Array(data);
  // A name such as photo.txt says nothing about a picture. The caller wants media, so look inside.
  const named = mimeFromExt(extname(path));
  return { data: u8, mime: mime || (/^(?:image|audio|video|model)\//.test(named) ? named : sniffMime(u8)) };
}

/**
 * Refuse a data: URL that exceeds NanoGPT's inline body cap.
 * Used at network send sites and when coercing inputs for graphs that call NanoGPT.
 * Local-only graphs (resize/combine/vframes/…) skip this — they never POST media.
 */
function assertInlineMediaSize(url, what = "media") {
  if (isDataUrl(url) && url.length > MEDIA_INLINE_MAX) {
    throw new NanoodleError(
      what + ": media is too large to send inline (~4 MB max). nanoodle sends media as base64 in the request body " +
      "(NanoGPT has no upload endpoint) — use a smaller file.", { code: "body-too-large" });
  }
}

/**
 * Coerce a user-supplied media input into a URL string (data: or http(s)).
 * Accepts: data:/https URL strings, MediaRef, Uint8Array/Buffer, { data, mime }.
 *
 * @param {*} value
 * @param {string} what label for errors
 * @param {{ enforceInlineMax?: boolean }} [opts] when true (default), refuse data: URLs
 *   over MEDIA_INLINE_MAX. Pass false for local-only workflows that never hit NanoGPT.
 */
function coerceMediaInput(value, what, opts = {}) {
  const enforceInlineMax = opts.enforceInlineMax !== false;
  let url;
  if (value instanceof MediaRef) url = value.url;
  else if (typeof value === "string") {
    if (/^data:/i.test(value) || /^https?:/i.test(value)) url = value;
    else {
      throw new NanoodleError(
        what + ": expected a data: URL, an http(s) URL, bytes, or mediaFromFile(path) — got a plain string. " +
        "For a local file use mediaFromFile(\"" + value.slice(0, 60) + "\").", { code: "invalid-input" });
    }
  } else if (value instanceof Uint8Array) url = bytesToDataUrl(value);
  else if (typeof Buffer !== "undefined" && Buffer.isBuffer && Buffer.isBuffer(value)) {
    url = bytesToDataUrl(new Uint8Array(value));
  } else if (value && typeof value === "object" && value.data != null) {
    const data = typeof value.data === "string"
      ? base64ToBytes(value.data)
      : new Uint8Array(value.data);
    url = bytesToDataUrl(data, value.mime);
  } else {
    throw new NanoodleError(what + ": unsupported media value (" + typeof value + ")", { code: "invalid-input" });
  }
  if (enforceInlineMax) assertInlineMediaSize(url, what);
  return url;
}

__x.MEDIA_INLINE_MAX = MEDIA_INLINE_MAX; __x.TRANSCRIBE_MAX_BYTES = TRANSCRIBE_MAX_BYTES; __x.bytesToBase64 = bytesToBase64; __x.base64ToBytes = base64ToBytes; __x.b64ImageMime = b64ImageMime; __x.redactUrl = redactUrl; __x.extForMime = extForMime; __x.mimeFromExt = mimeFromExt; __x.sniffMime = sniffMime; __x.bytesToDataUrl = bytesToDataUrl; __x.isDataUrl = isDataUrl; __x.mediaTypeOf = mediaTypeOf; __x.isJsonType = isJsonType; __x.isPageType = isPageType; __x.dataUrlBytes = dataUrlBytes; __x.downloadMedia = downloadMedia; __x.mediaBytes = mediaBytes; __x.MediaRef = MediaRef; __x.mediaFromFile = mediaFromFile; __x.assertInlineMediaSize = assertInlineMediaSize; __x.coerceMediaInput = coerceMediaInput;
});
__def("client.mjs", function (__x, __req) {
const { resolveProviderMediaUrl } = __req("content-url.mjs");
const { costFromHeaders, costWithHeaders } = __req("cost.mjs");
const { abortReason, normalizeTimeoutMs, orAborted, throwIfAborted } = __req("deadline.mjs");
const { isChatStream, readChatStream } = __req("chat-stream.mjs");
const { NanoodleError } = __req("errors.mjs");
const { answerError, discard, fetchAtHome, isNode, isPassingStatus, networkError, patientOptions, sleep, SUBMIT_TIMEOUT_MS, Trip, withinLimit } = __req("http.mjs");
const { imageModelOpts } = __req("image-options.mjs");
const { failureReason, jobStage, model3dStatusUrl, parseStatusAssets, statusOf } = __req("job-status.mjs");
const { b64ImageMime, bytesToDataUrl, dataUrlBytes, downloadMedia, isDataUrl, isJsonType, isPageType, mediaTypeOf, MEDIA_INLINE_MAX, TRANSCRIBE_MAX_BYTES } = __req("media.mjs");
const { AUDIO_PROMPT_MODEL_RE, AUDIO_STYLE_MODEL_RE, FIXED_SAMPLING_MODELS, ruleFor } = __req("model-rules.mjs");
const { stringifyInOrder } = __req("ordered-json.mjs");
const { isUnset } = __req("unset.mjs");
const { jsNumber, wiredText } = __req("values.mjs");
const { VERSION } = __req("version.mjs");
const { assertPaymentOption, parseNanoInvoice, looksLikeResult } = __req("x402.mjs");

// Long-standing import path of these helpers.
{ const __m = __req("cost.mjs"); __x.costFromHeaders = __m.costFromHeaders; __x.costFromJson = __m.costFromJson; __x.costWithHeaders = __m.costWithHeaders; }
{ const __m = __req("http.mjs"); __x.httpError = __m.httpError; __x.networkError = __m.networkError; __x.neverSent = __m.neverSent; __x.sleep = __m.sleep; }
{ const __m = __req("job-status.mjs"); __x.assetOutputs = __m.assetOutputs; __x.model3dStatusUrl = __m.model3dStatusUrl; __x.parseStatusAssets = __m.parseStatusAssets; }
{ const __m = __req("model-rules.mjs"); __x.AUDIO_PROMPT_MODEL_RE = __m.AUDIO_PROMPT_MODEL_RE; __x.AUDIO_STYLE_MODEL_RE = __m.AUDIO_STYLE_MODEL_RE; }
{ const __m = __req("content-url.mjs"); __x.resolveProviderMediaUrl = __m.resolveProviderMediaUrl; }

const AUDIO_MIME = { mp3: "audio/mpeg", opus: "audio/ogg", aac: "audio/aac", flac: "audio/flac", wav: "audio/wav", pcm: "audio/wav" };

/** Error statuses with which the provider refuses a request before doing any work for it. */
const REFUSED_BEFORE_WORK = new Set([401, 402, 403, 404]);

/** Status checks in a row that may fail, or name a stage nobody knows, before a job is given up. */
const MAX_POLL_FAILURES = 60;

/** How long to wait, in ms, by job kind and for a submit. 0 and Infinity are no limit. */
function waitLimits(given) {
  // video: no default deadline — NanoGPT jobs keep running server-side and long renders
  // routinely exceed 10 min. Pass timeouts.video (ms) to cap a headless/CI run. Audio keeps
  // a 5-min default (shorter jobs; still overridable). 3D stops at 25 min (the editor's
  // MODEL3D_DEADLINE_MS); the job may still be running after that.
  const limits = { video: Infinity, audio: 300000, model3d: 25 * 60 * 1000, submit: SUBMIT_TIMEOUT_MS };
  for (const [name, value] of Object.entries(given || {})) {
    if (value === undefined) continue;
    limits[name] = value === Infinity ? value : normalizeTimeoutMs(value, `timeouts.${name}`) ?? Infinity;
  }
  return limits;
}

/** The provider answered, and billed, but there is nothing usable in it. */
const emptyResult = (message) => new NanoodleError(message, { code: "empty-result" });

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** The JSON object in the text of an error answer, or null. */
function recordIn(text) {
  try { const value = JSON.parse(text); return isRecord(value) ? value : null; } catch { return null; }
}

/**
 * The io of one request that can bill, with its Trip. At most one cost is reported for it. When the
 * final answer names no price, or never ends, the last one seen on the way counts: from a redirect,
 * or from the headers of an answer whose body did not arrive.
 */
function submitCall(io) {
  let price = null, forget = null, told = false;
  const drop = () => { forget?.(); forget = null; };
  const onPrice = (stated) => {
    drop();
    price = stated;
    if (!told) forget = io.onPrice?.(stated) ?? null;
    return drop;
  };
  const onCost = (cost) => {
    drop();
    if (told) return;
    told = true;
    io.onCost?.(cost.usd == null && price?.usd != null ? { usd: price.usd, balance: cost.balance ?? price.balance } : cost);
  };
  return { ...io, trip: new Trip(onPrice), onPrice, onCost, priced: () => price?.usd != null, settle: () => { if (price?.usd != null) onCost(price); } };
}

/** Does this text take more bytes than a request body may have? Counting is only needed near the limit. */
function overInlineMax(text) {
  if (text.length > MEDIA_INLINE_MAX) return true;
  return text.length * 3 > MEDIA_INLINE_MAX && new TextEncoder().encode(text).length > MEDIA_INLINE_MAX;
}

/** The text of a chat reply: a string, or the text parts of a list. Null when there is none. */
function replyText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  return content.map((part) => (typeof part?.text === "string" ? part.text : "")).join("");
}

function notePaymentResponse(payment, response) {
  const requestId = response.headers?.get?.("x-request-id");
  payment.httpStatus = response.status;
  payment.requestId = typeof requestId === "string" && /^[a-z0-9][a-z0-9._:-]{0,127}$/i.test(requestId) ? requestId : null;
}

function paymentError(payment, message, code = "x402") {
  const { paymentId, statusUrl, completeUrl, stage, httpStatus, requestId } = payment;
  const uncertain = payment.status === "callback-failed" ? " The wallet callback failed and may already have sent a transfer." : "";
  return new NanoodleError(
    `${message}${uncertain} Payment ${paymentId}. Check ${statusUrl || "the payment status"} before paying again.`,
    { code, paymentId, statusUrl, completeUrl, stage, status: httpStatus, requestId },
  );
}

function paidResponseError(response, payment) {
  // The recovery reference is available from headers even if the body hangs.
  response.body?.cancel?.().catch(() => {});
  const { stage, httpStatus, requestId } = payment;
  return paymentError(payment, `NanoGPT x402 ${stage} failed (HTTP ${httpStatus}${requestId ? `, request ${requestId}` : ""}).`);
}

/**
 * NanoGPT transport. Each call takes `io` hooks: onSend(neverLeft) just before a request that can
 * bill leaves (it may return a function, called if the request turns out to have cost nothing;
 * neverLeft() tells at any time whether it is certain that nothing has left yet), onCost
 * with what the answer said it cost, onPrice with a price in the headers while the rest is still
 * under way (it may return a function, called right before the onCost that counts), onRunId and
 * onPoll for jobs, and an abort `signal`.
 * `baseUrl` and `fetch` are injectable (that's how the offline test harness runs);
 * pollIntervals / timeouts are knobs in ms: per media kind, and `timeouts.submit` for how long a
 * request that can bill may take to answer (0: no limit, for all of them). `maxPollFailures` is
 * how many status checks in a row may fail before a job is given up.
 */
/** How base64 begins. Text that begins otherwise holds no picture. */
const BASE64_START = /^\s*[\w+/-]\s*[\w+/-]/;

class NanoClient {
  constructor({ apiKey, baseUrl = "https://nano-gpt.com", fetch = globalThis.fetch, pollIntervals = {}, timeouts = {}, maxPollFailures = MAX_POLL_FAILURES, payment } = {}) {
    // non-enumerable: console.log/util.inspect/JSON.stringify of a client (or a Workflow holding
    // one) must never print the key
    Object.defineProperty(this, "apiKey", { value: typeof apiKey === "string" ? apiKey.trim() : apiKey, writable: true, enumerable: false, configurable: true });
    assertPaymentOption(payment); // a callback or nothing — never a seed/private key
    this.payment = payment || null;
    this.baseUrl = String(baseUrl).trim().replace(/\/+$/, "");
    this.fetch = fetch;
    this.pollIntervals = { video: 5000, audio: 3000, x402: 3000, ...pollIntervals };
    this.timeouts = waitLimits(timeouts);
    this.submitTimeoutMs = this.timeouts.submit === Infinity ? null : this.timeouts.submit;
    this.maxPollFailures = maxPollFailures;
  }

  /** Refuse a key that no request can carry. fetch would fail on it and quote it. */
  _assertKey() {
    if (this.apiKey && !/^[\x20-\x7e]*$/.test(String(this.apiKey).trim())) {
      throw new NanoodleError("the API key holds a line break or a character that no key has — check your NanoGPT key / NANOGPT_API_KEY", { code: "auth" });
    }
  }

  /** Refuse an address that is not http(s). It is not quoted: it may hold a login. */
  _assertBaseUrl() {
    let url = null;
    try { url = new URL(this.baseUrl); } catch { /* reported below */ }
    if (!url || !/^https?:$/.test(url.protocol) || !/^https?:\/\//i.test(this.baseUrl)) {
      throw new NanoodleError("the base URL is not an http(s) address — check baseUrl / NANOGPT_BASE_URL", { code: "invalid-setting" });
    }
    if (url.username || url.password) {
      throw new NanoodleError("the base URL holds a user name or password, which cannot be sent — check baseUrl / NANOGPT_BASE_URL", { code: "invalid-setting" });
    }
  }

  _auth() {
    this._assertKey();
    if (this.apiKey) return { Authorization: "Bearer " + this.apiKey, "x-api-key": this.apiKey };
    if (this.payment) return { "x-x402": "true" }; // keyless: opt into accountless 402 invoices
    return {};
  }

  /** What every request to the provider carries. A browser sets its own user agent. */
  _headers() {
    return { ...this._auth(), ...(isNode() ? { "User-Agent": "nanoodle-js/" + VERSION } : {}) };
  }

  /**
   * fetch that settles HTTP 402 via the x402 flow when running keyless with a
   * `payment` callback: parse the Nano invoice → callback sends XNO (its own
   * wallet/signer — the library never touches funds) → poll the complete URL
   * until the deposit is seen → return the replayed result, or re-send the
   * original request stamped with the settled payment id. Each API call pays
   * at most once; a second 402 after settling is an error, never a second send.
   * `call.unsent` takes back onSend's count: nothing was billed. An answer of 402 costs nothing
   * until the wallet is asked. After that every ending without a price is an unknown cost.
   */
  async _paidFetch(url, init, call) {
    const { signal, limit, trackPayment, trip } = call;
    throwIfAborted(signal);
    const takeBack = call.onSend?.(() => trip.neverLeft());
    let counted = true;
    call.unsent = () => { if (counted) takeBack?.(); counted = false; };
    let r;
    try {
      r = await fetchAtHome(this.fetch, url, init, { trip });
    } catch (e) {
      if (trip.neverLeft(e?.cause)) call.unsent();
      throw e;
    }
    if (r.status !== 402 || !this.payment || this.apiKey || trip.handled) return r;
    const free = !trip.redirected;
    if (free) call.unsent();
    let body = null;
    try { body = await r.json(); } catch { /* fall through to the generic funds error */ }
    const invoice = body && parseNanoInvoice(body, this.baseUrl);
    if (typeof invoice?.paymentId !== "string" || !invoice.paymentId || !invoice.completeUrl) {
      throw new NanoodleError(
        "payment required, but the 402 response offered no usable Nano option" +
        (body ? " — " + JSON.stringify(body).slice(0, 200) : ""), { code: "x402", status: 402 });
    }
    throwIfAborted(signal);
    if (invoice.expiresAt && invoice.expiresAt <= Date.now()) {
      throw new NanoodleError("payment window expired before payment (" + invoice.paymentId + ", to " + invoice.payTo + ") — request a fresh invoice",
        { code: "x402-expired", paymentId: invoice.paymentId, statusUrl: invoice.statusUrl, completeUrl: invoice.completeUrl, stage: "payment" });
    }
    const payment = {
      paymentId: invoice.paymentId, statusUrl: invoice.statusUrl, completeUrl: invoice.completeUrl,
      stage: "payment", status: "callback-pending", redeemed: false, httpStatus: null, requestId: null,
    };
    throwIfAborted(signal);
    if (free) call.onSend?.();
    // From here on every ending has to name the payment, and paying takes as long as it takes.
    limit.release();
    try {
      // Register before calling user code, which can synchronously cancel the run.
      let finish;
      const drained = new Promise(resolve => { finish = resolve; });
      try {
        trackPayment?.(payment, drained);
        await this.payment(invoice);
        payment.status = "callback-returned";
      } catch (cause) {
        payment.status = "callback-failed";
        const error = paymentError(payment, "Cannot confirm the x402 transfer.");
        Object.defineProperty(error, "cause", { value: cause, configurable: true });
        throw error;
      } finally {
        finish();
      }

      throwIfAborted(signal);
      const result = await orAborted(this._paidResult(url, init, invoice, payment, call), signal);
      limit.resume();
      return result;
    } catch (e) {
      if (e?.paymentId === payment.paymentId) throw e;
      if (signal?.aborted) {
        const reason = abortReason(signal);
        throw paymentError(payment, reason.message, reason.code || "aborted");
      }
      throw paymentError(payment, `NanoGPT x402 ${payment.stage} could not be verified.`);
    }
  }

  /** After the wallet has paid: the answer that the payment bought. */
  async _paidResult(url, init, invoice, payment, call) {
    const { signal, limit, trip } = call;
    payment.stage = "completion";
    const result = await this._settle402(invoice, payment, call, init.dispatcher);
    if (result) {
      payment.redeemed = true;
      throwIfAborted(signal);
      return result;
    }

    throwIfAborted(signal);
    payment.stage = "replay";
    payment.httpStatus = null;
    payment.requestId = null;
    limit.restart();
    const replay = await fetchAtHome(this.fetch, url, { ...init, headers: { ...init.headers, "x-x402-payment-id": invoice.paymentId } }, { trip });
    notePaymentResponse(payment, replay);
    if (!replay.ok) {
      call.onPrice(costFromHeaders(replay));
      throw paidResponseError(replay, payment);
    }
    payment.redeemed = true;
    throwIfAborted(signal);
    return replay;
  }

  async _settle402(invoice, payment, { signal, limit, onPrice }, dispatcher) {
    // The complete endpoint doubles as the poll: 402 = not seen on-chain yet. Asking again never pays
    // again, so whatever may pass is asked again until the invoice ends.
    const { fetch } = this; // unbound: a browser's fetch refuses to be called as a method
    const deadline = invoice.expiresAt || Date.now() + 15 * 60 * 1000;
    while (true) {
      throwIfAborted(signal);
      limit.restart(); // this call can carry the whole result, so it may take as long as a submit
      let cr;
      try {
        cr = await fetch(invoice.completeUrl, {
          method: "POST", headers: { "Content-Type": "application/json", "x-x402": "true" }, body: "{}", signal,
          ...(dispatcher ? { dispatcher } : {}),
        });
      } catch (e) {
        throwIfAborted(signal);
        if (Date.now() >= deadline) throw e;
        await sleep(this.pollIntervals.x402, signal);
        continue;
      }
      notePaymentResponse(payment, cr);
      if (cr.ok) {
        const ct = ((cr.headers && cr.headers.get && cr.headers.get("content-type")) || "");
        const mime = ct.split(";")[0].trim().toLowerCase();
        // A binary 2xx IS the replayed result: TTS (/api/v1/audio/speech) replays raw audio bytes,
        // typed audio/* or a generic application/octet-stream. It's the only paid call that answers
        // binary — images, video, chat and decisions all answer JSON — so image/* and video/* are
        // not accepted here. The payment is now completed and can't be reused, so dropping this
        // body and re-POSTing only gets a 402.
        if (mime.startsWith("audio/") || mime === "application/octet-stream") {
          return cr;
        }
        // Any other non-JSON 2xx (a text/plain settlement ack, a text/html error page) is neither
        // the result nor a settle receipt we can act on. The complete call may already have
        // consumed the payment, so re-POSTing could get a second 402 and paying again would
        // double-charge: fail with the payment id instead. No second payment, no re-POST.
        if (mime && !mime.includes("json")) {
          const snippet = String(await cr.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 160);
          throw paymentError(payment, "The complete call answered HTTP " + cr.status +
            " with " + mime + " instead of a result" + (snippet ? " (" + snippet + ")." : "."));
        }
        let cj = null;
        if (mime.includes("json")) { try { cj = await cr.json(); } catch { /* fail closed below */ } }
        if (!cj || typeof cj !== "object") {
          throw paymentError(payment, "Completion returned no readable JSON receipt.");
        }
        if (looksLikeResult(cj)) {
          // wrap so call sites keep their Response contract (ok/json/text/headers)
          return { ok: true, status: 200, headers: cr.headers, json: async () => cj, text: async () => JSON.stringify(cj) };
        }
        return null;
      }
      if (cr.status !== 402) {
        if (!isPassingStatus(cr.status) || Date.now() >= deadline) {
          onPrice(costFromHeaders(cr));
          throw paidResponseError(cr, payment);
        }
        await discard(cr);
        await sleep(this.pollIntervals.x402, signal);
        continue;
      }
      await cr.text().catch(() => {}); // drain the "not verified yet" body
      if (Date.now() >= deadline) {
        throw paymentError(payment, "Payment window expired before the Nano deposit was detected.", "x402-expired");
      }
      await sleep(this.pollIntervals.x402, signal);
    }
  }

  /**
   * One POST that can bill, sent once and never repeated. read(response) takes a good answer,
   * with the io to report its cost to, within the same time limit. `startsJob`: the answer names a job.
   */
  async _submit(path, { headers, body }, io, read, { startsJob = false } = {}) {
    const call = submitCall(io);
    const patience = await patientOptions(this.fetch, call.trip);
    const seconds = this.submitTimeoutMs / 1000;
    return withinLimit(async (limit) => {
      Object.assign(call, { signal: limit.signal, limit });
      const r = await this._paidFetch(this.baseUrl + path,
        { method: "POST", headers: { ...headers, ...this._headers() }, body, signal: limit.signal, ...patience }, call);
      if (r.ok) return await read(r, call);
      throw await this._refusal(r, call, startsJob);
    }, {
      signal: io.signal, ms: this.submitTimeoutMs,
      message: () => (call.trip.neverLeft() ? `could not connect to ${this.baseUrl} within ${seconds}s — nothing was sent`
        : `no complete answer from ${this.baseUrl} within ${seconds}s — the request may have been billed`),
    }).catch((e) => {
      if (call.trip.neverLeft()) call.unsent?.();
      call.settle();
      throw e;
    });
  }

  /** An error answer to a submit, as an error. Its price is counted, wherever it stands. */
  async _refusal(r, call, startsJob) {
    const stated = costFromHeaders(r);
    if (stated.usd != null) call.onPrice(stated);
    const said = await r.text().catch(() => "");
    const body = recordIn(said);
    const cost = costWithHeaders(body, r);
    // After a redirect the status speaks for the new address, not for the one that took the request.
    const free = REFUSED_BEFORE_WORK.has(r.status) && !call.trip.redirected;
    if (cost.usd != null || call.priced()) call.onCost(cost);
    else if (free) call.unsent?.();
    const error = await answerError(r, this.apiKey, said);
    if (cost.usd > 0) error.costUsd = cost.usd;
    if (call.trip.redirected) error.redirected = true;
    const runId = startsJob ? body?.runId ?? body?.id : null;
    if (typeof runId === "string" && runId) {
      error.runId = runId;
      call.onRunId?.(runId);
    }
    return error;
  }

  async _postJson(path, body, io, read, { stringify = JSON.stringify, startsJob } = {}) {
    const payload = stringify(body);
    if (overInlineMax(payload)) {
      throw new NanoodleError("request body is too large (~4 MB max) — nanoodle sends media inline as base64; use smaller/shorter media", { code: "body-too-large" });
    }
    return this._submit(path, { headers: { "Content-Type": "application/json" }, body: payload }, io, read, { startsJob });
  }

  /** The JSON object in a billed answer. Its price counts even when the body cannot be used. */
  async _billedJson(r, { onCost, onPrice, signal }, { usageCost = false } = {}) {
    let body;
    // A price in the headers is known now, also when the caller stops waiting for the body.
    const stated = costFromHeaders(r);
    const counted = stated.usd != null ? onPrice?.(stated) : undefined;
    try {
      body = await r.json();
    } catch (e) {
      if (signal?.aborted) throw e;
      if (e instanceof TypeError) throw networkError(e, this.baseUrl); // the body broke off
      throw new NanoodleError(`the answer is not readable JSON (${e?.message ?? e})`, { code: "empty-result", cause: e });
    } finally {
      const usage = usageCost && typeof body?.usage?.cost === "number" ? body.usage.cost : null;
      counted?.();
      onCost?.(costWithHeaders(usage != null ? { ...body, cost: usage } : body, r));
    }
    return isRecord(body) ? body : {};
  }

  /** The same for an answer that arrives in pieces. onText hears { text, reasoning } so far. */
  async _billedStream(r, call, onText) {
    const { onCost, onPrice, signal } = call, stated = costFromHeaders(r);
    const counted = stated.usd != null ? onPrice?.(stated) : undefined;
    const { json, error } = await readChatStream(r, onText);
    counted?.();
    onCost?.(costWithHeaders(json, r));
    if (error && !signal?.aborted && !(error instanceof NanoodleError)) throw networkError(error, this.baseUrl); // the body broke off
    if (error) throw error;
    return json;
  }

  /** One status check. Throws unless the answer is a JSON object. */
  async _status(path, signal) {
    const r = await fetchAtHome(this.fetch, this.baseUrl + path, { headers: this._headers(), signal });
    if (!r.ok) throw await answerError(r, this.apiKey);
    const s = await r.json();
    if (!isRecord(s)) throw new NanoodleError("the status is not a JSON object");
    return s;
  }

  /**
   * Check a job until it has finished and return its last status. The job is paid for, so a check
   * that fails for a passing reason, or is sent to another host, is only repeated later.
   */
  async _pollJob({ path, runId, label, every, cap, signal, report }) {
    const t0 = Date.now();
    const elapsed = () => Date.now() - t0;
    const left = () => cap - elapsed();
    const mayRun = `job ${runId} may still be running on NanoGPT's side`;
    let failed = 0, unknown = 0;
    while (true) {
      await sleep(Math.min(every, Math.max(0, left())), signal);
      if (left() <= 0) break;
      let s;
      try {
        s = await withinLimit((limit) => this._status(path, limit.signal),
          { signal, ms: Number.isFinite(cap) ? left() : null, message: "poll deadline reached" });
      } catch (e) {
        if (signal?.aborted) throw abortReason(signal);
        if (left() <= 0) break;
        if (typeof e?.status === "number" && !isPassingStatus(e.status)) throw e;
        if (++failed < this.maxPollFailures) continue;
        throw new NanoodleError(`${label}: ${failed} status checks in a row failed (${e?.message ?? e}) — ${mayRun}`, { code: "poll-timeout", cause: e });
      }
      failed = 0;
      const status = statusOf(s), stage = jobStage(status);
      report?.(status, elapsed(), s);
      if (stage === "done") return s;
      if (stage === "failed") throw new NanoodleError(`${label} failed: ${failureReason(s) || status}`, { code: "job-failed" });
      unknown = stage === "unknown" ? unknown + 1 : 0;
      if (unknown === this.maxPollFailures) {
        throw new NanoodleError(`${label}: ${unknown} status checks in a row gave no known status (last: "${status}") — ${mayRun}`, { code: "poll-timeout" });
      }
    }
    throw new NanoodleError(`${label} timed out (${Math.round(cap / 1000)}s) — ${mayRun}`, { code: "timeout" });
  }

  /** Run what follows an accepted submit, so that whatever goes wrong names the job. */
  async _withJob(runId, signal, work) {
    try {
      return await work();
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new NanoodleError(e?.message ? e.message : String(e), {
        ...(e?.code ? { code: e.code } : {}), ...(e?.status ? { status: e.status } : {}), runId, cause: e,
      });
    }
  }

  /** POST /api/v1/chat/completions. Returns the assistant text. With io.onText the answer is streamed, and onText hears it grow. */
  async chat(messages, model, opts = {}, io = {}) {
    const body = { model, messages };
    const adjustable = !FIXED_SAMPLING_MODELS.has(model);
    if (adjustable) body.temperature = jsNumber(opts.temperature) ?? 0.8;
    if (opts.response_format) body.response_format = opts.response_format;
    if (adjustable && opts.reasoning_effort) body.reasoning_effort = opts.reasoning_effort;
    // max_tokens is the one token budget forwarded, and only when a runner
    // explicitly opts in via opts (the graph's maxTokens field, D1 ruling).
    // The legacy spellings (max_completion_tokens, max_output_tokens,
    // maxTokens) are never read here, so they can never leak into the body.
    if (opts.max_tokens != null) body.max_tokens = opts.max_tokens;
    if (io.onText) Object.assign(body, { stream: true, stream_options: { include_usage: true } });
    const j = await this._postJson("/api/v1/chat/completions", body, io, (r, call) => (io.onText && isChatStream(r) ? this._billedStream(r, call, io.onText) : this._billedJson(r, call)));
    const msg = j.choices?.[0]?.message || {};
    // empty-string content is a billed-but-empty reply, not a protocol failure — return it
    // (showThinking can still surface msg.reasoning), matching the editor/play built-in parsers
    let out = replyText(msg.content);
    if (out == null) throw emptyResult("no text in response");
    if (opts.showThinking && msg.reasoning) {
      out = "```thinking\n" + msg.reasoning + "\n```\n\n" + out;
    }
    return out;
  }

  /**
   * POST /api/v1/decisions (⚖️ Decide). Returns the JSON ({ answers, usage:{ input_tokens, output_tokens, cost } }).
   * Decision models bill input tokens only; the real price rides usage.cost. The labels go out in
   * their author's order, because decision models lean on it.
   */
  async decide(body, io = {}) {
    return this._postJson("/api/v1/decisions", body, io, (r, call) => this._billedJson(r, call, { usageCost: true }), { stringify: stringifyInOrder });
  }

  /** POST /v1/images/generations (NOTE: not /api/v1). Returns data: / https URL(s).
   * With multi + items, returns { urls, layers } instead: layers is the per-item
   * `layer` metadata aligned by index with urls (layer-decomposition models return
   * { z_index, name, description, bounding_box } per item), or null when no item
   * carries any. Items with neither b64_json nor url drop out of both arrays. */
  async image({ prompt, model, size, imageDataUrl, maskDataUrl, extra, n = 1, multi = false, items = false }, io = {}) {
    // A blank or zero size (isUnset: " ", "0") is no size: the default goes out, as the estimate prices it.
    const body = { model, size: isUnset(size) ? "1024x1024" : size, n, response_format: "b64_json" };
    if (prompt) body.prompt = prompt; // omit when blank — upscalers run with no instruction
    if (imageDataUrl) body.imageDataUrl = imageDataUrl; // string OR array (edit multi-reference)
    if (maskDataUrl) body.maskDataUrl = maskDataUrl; // white = repaint
    Object.assign(body, imageModelOpts(extra));
    const j = await this._postJson("/v1/images/generations", body, io, (r, call) => this._billedJson(r, call));
    // One unusable item does not lose the others, which are billed all the same.
    const pairs = (Array.isArray(j.data) ? j.data : []).filter(isRecord)
      .map((d) => {
        const inline = typeof d.b64_json === "string" && BASE64_START.test(d.b64_json) && d.b64_json;
        const url = inline ? "data:" + b64ImageMime(inline) + ";base64," + inline : d.url;
        return typeof url === "string" && url ? { url, layer: d.layer != null ? d.layer : null } : null;
      })
      .filter(Boolean);
    const urls = pairs.map((p) => p.url);
    if (!urls.length) throw emptyResult("no image in response");
    if (!multi) return urls[0];
    if (items) {
      const layers = pairs.map((p) => p.layer);
      return { urls, layers: layers.some((l) => l != null) ? layers : null };
    }
    return urls;
  }

  /** POST /api/generate-video then poll GET /api/video/status?requestId= until COMPLETED. */
  // io.onRunId(runId) fires the moment a FRESH submit returns its job id — a caller
  // keeping a resume registry (play's PENDING_VIDEO) records it before any await.
  // io.resume (a runId) skips the submit — and its charge — and goes straight to
  // polling: how a timed-out job is picked back up without paying twice.
  async video(model, prompt, opts = {}, imageDataUrl, io = {}) {
    const { onPoll, onRunId, resume, signal } = io;
    const is3d = opts.mediaKind === "model3d";
    const body = { model };
    // 3D omits an empty prompt (image-only models). Video still sends a blank prompt.
    if (!(is3d && !String(prompt || "").trim())) body.prompt = prompt;
    if (opts.duration) body.duration = opts.duration;
    if (opts.aspect_ratio) body.aspect_ratio = opts.aspect_ratio;
    if (opts.resolution) body.resolution = opts.resolution;
    // catalog-declared wire names (videoDims with an opt-in catalog): Sora-style seconds/orientation
    if (opts.seconds) body.seconds = opts.seconds;
    if (opts.orientation) body.orientation = opts.orientation;
    if (opts.resolution_ratio) body.resolution_ratio = opts.resolution_ratio;
    // The frame rate alone gives way to a modelOpts copy: for long that was the only way to set one,
    // while the step's own holds the model's default until somebody changes it.
    if (opts.fps) body.fps = opts.fps;
    if (opts.frames_per_second) body.frames_per_second = opts.frames_per_second;
    if (imageDataUrl) body.imageDataUrl = imageDataUrl;
    if (opts.last_image) body.last_image = opts.last_image;
    if (opts.videoUrl) body.videoUrl = opts.videoUrl;
    if (opts.videoDataUrl) body.videoDataUrl = opts.videoDataUrl;
    if (opts.audioUrl) body.audioUrl = opts.audioUrl;
    if (opts.audioDataUrl) body.audioDataUrl = opts.audioDataUrl;
    if (opts.lora) Object.assign(body, opts.lora); // LoRA params (lora_url_1.. for LTX video)
    if (opts.extra) Object.assign(body, opts.extra); // fields.modelOpts — per-model knobs incl. seed
    // node-owned dims win over stale modelOpts copies (twin of the app runtime)
    if (opts.duration) body.duration = opts.duration;
    if (opts.aspect_ratio) body.aspect_ratio = opts.aspect_ratio;
    if (opts.resolution) body.resolution = opts.resolution;
    if (opts.seconds) body.seconds = opts.seconds;
    if (opts.orientation) body.orientation = opts.orientation;
    if (opts.resolution_ratio) body.resolution_ratio = opts.resolution_ratio;
    if (opts.refImages && opts.refImages.length) body[opts.refKey || "reference_images"] = opts.refImages; // wired refs win last
    if (opts.keyframes && opts.keyframes.length) body.keyframes = opts.keyframes; // wired keyframes win last (over any stored modelOpts copy)
    let runId = resume || null;
    if (!runId) {
      runId = await this._postJson("/api/generate-video", body, io, async (r, call) => {
        const j = await this._billedJson(r, call);
        if (!j.runId && !j.id) throw emptyResult("no runId returned");
        const id = String(j.runId || j.id);
        // Told here, where it still happens when the caller stopped waiting: the job is paid for.
        if (onRunId) onRunId(id);
        return id;
      }, { startsJob: true });
    }

    return this._withJob(runId, signal, async () => {
      const s = await this._pollJob({
        path: "/api/video/status?requestId=" + encodeURIComponent(runId), runId, signal,
        label: is3d ? "3D" : "video",
        every: is3d ? (this.pollIntervals.model3d || this.pollIntervals.video) : this.pollIntervals.video,
        cap: is3d ? this.timeouts.model3d : this.timeouts.video, // Infinity = wait forever (the video default)
        report: onPoll && ((status, elapsedMs) => onPoll({ status, elapsedMs, runId })),
      });
      const out = s.data?.output || s.output || {};
      const url = is3d ? model3dStatusUrl(s, model)
        : out.video?.url || out.url || (Array.isArray(out.video) ? out.video[0]?.url : null);
      if (!url) throw emptyResult(is3d ? "completed but no model url" : "completed but no video url");
      // S1: callers that ask (opts.wantAssets) get the payload's labeled companion assets alongside
      // the primary URL; everyone else keeps the standing string contract.
      return opts.wantAssets ? { url, assets: parseStatusAssets(s) } : url;
    });
  }

  /**
   * POST /api/v1/audio/speech (music + tts + remix). Returns an audio URL (https or data:).
   * io.onRunId(job) fires when an async job enters the poll branch (job = the submit
   * response — runId + refund metadata the status poll needs); io.resume (that same job
   * object) skips the submit + charge and resumes polling a prior run's job.
   */
  async audio(model, input, extra = {}, io = {}) {
    const { onPoll, onRunId, resume, signal } = io;
    if (resume) return this._pollAudio(model, resume, { onPoll, signal });
    const body = Object.assign({ model, input }, extra);
    if (AUDIO_PROMPT_MODEL_RE.test(String(model || "").trim())) {
      if (body.prompt == null || String(body.prompt).trim() === "") body.prompt = input;
      delete body.input;
    } else if (AUDIO_STYLE_MODEL_RE.test(String(model || "").trim())) {
      if (body.style == null || String(body.style).trim() === "") body.style = input;
      delete body.input;
      delete body.prompt;
    }
    const { url, job } = await this._postJson("/api/v1/audio/speech", body, io, async (r, call) => {
      const answer = await this._readAudio(r, extra, call);
      if (answer.job && onRunId) onRunId(answer.job); // also when the caller stopped waiting, as for video
      return answer;
    }, { startsJob: true });
    return url || this._pollAudio(model, job, { onPoll, signal });
  }

  /** A speech answer: { url } of the audio, which may be the answer itself, or the { job } that makes it. */
  async _readAudio(r, extra, io) {
    let mime = mediaTypeOf(r);
    if (isJsonType(mime)) {
      const j = await this._billedJson(r, io);
      const url = j.url || j.audioUrl || j.data?.url || j.data?.audioUrl;
      if (url) return { url };
      if (!j.runId && !j.id) throw emptyResult("no audio url in response");
      return { job: j };
    }
    if (io.onCost) io.onCost(costFromHeaders(r));
    const bytes = new Uint8Array(await r.arrayBuffer().catch((e) => {
      if (io.signal?.aborted || !(e instanceof TypeError)) throw e;
      throw networkError(e, this.baseUrl); // the body broke off
    }));
    if (!bytes.length || isPageType(mime)) throw emptyResult(`no audio in response (${bytes.length ? mime : "empty"})`);
    // Unnamed bytes have the format that was asked for.
    if (!mime) mime = ruleFor(AUDIO_MIME, extra?.output_format || extra?.response_format || "mp3") || "audio/mpeg";
    return { url: bytesToDataUrl(bytes, mime) };
  }

  async _pollAudio(model, j, { onPoll, signal } = {}) {
    const runId = String(j.runId || j.id);
    const qs = new URLSearchParams({ runId, model });
    if (j.cost != null) qs.set("cost", String(j.cost)); // lets the server auto-refund on failure
    if (j.paymentSource) qs.set("paymentSource", String(j.paymentSource));
    if (j.isApiRequest != null) qs.set("isApiRequest", String(j.isApiRequest));
    return this._withJob(runId, signal, async () => {
      const s = await this._pollJob({
        path: "/api/tts/status?" + qs, runId, signal, label: "audio",
        every: this.pollIntervals.audio, cap: this.timeouts.audio,
        report: onPoll && ((status, elapsedMs, { queuePosition }) => onPoll({ status: status.toLowerCase(), elapsedMs, runId, queuePosition })),
      });
      const url = s.audioUrl || s.url || s.data?.audioUrl || s.data?.url;
      if (!url) throw emptyResult("completed but no audio url");
      return url;
    });
  }

  /** POST /api/v1/audio/transcriptions (multipart; the audio form field MUST be "file"). */
  async transcribe(model, audioUrl, language, io = {}) {
    let bytes, mime;
    if (isDataUrl(audioUrl)) {
      ({ bytes, mime } = dataUrlBytes(audioUrl));
    } else {
      const downloaded = await downloadMedia(audioUrl, { fetch: this.fetch, signal: io.signal, what: "the audio to transcribe", noPage: true });
      const r = downloaded.response;
      bytes = downloaded.bytes;
      mime = ((r.headers && r.headers.get && r.headers.get("content-type")) || "audio/mpeg").split(";")[0];
    }
    if (bytes.length > TRANSCRIBE_MAX_BYTES) {
      throw new NanoodleError("this clip is too big to transcribe directly (~3.5 MB max) — nanoodle sends audio inline; use a shorter clip", { code: "body-too-large" });
    }
    const ext = ((mime || "audio/mp3").split("/")[1] || "mp3").split(";")[0];
    const fd = new FormData();
    fd.append("file", new Blob([bytes], { type: mime || "audio/mpeg" }), "audio." + ext);
    fd.append("model", model);
    if (language) fd.append("language", language);
    // no explicit Content-Type — fetch sets the multipart boundary
    const j = await this._submit("/api/v1/audio/transcriptions", { body: fd }, io, (r, call) => this._billedJson(r, call));
    const text = j.transcription ?? j.text ?? j.data?.transcription ?? j.data?.text;
    if (text == null) throw emptyResult("no transcription in response");
    return Array.isArray(text) ? text.join(",") : wiredText(text);
  }

  /**
   * Download hosted media (CDN — no auth headers) and inline it as a data: URL.
   * Used when a chat audio part needs base64 bytes but the upstream node produced an https URL.
   */
  async fetchMediaDataUrl(url, { signal } = {}) {
    const { bytes, response: r } = await downloadMedia(url, { fetch: this.fetch, signal, what: "media to inline", noPage: true });
    return bytesToDataUrl(bytes, mediaTypeOf(r) || undefined); // sniffs magic bytes when the CDN's content-type is generic
  }

  /**
   * Make a provider media URL usable outside this client (see content-url.mjs). `runId` names the
   * paid job in an error.
   */
  async resolveContentUrl(url, { signal, runId } = {}) {
    const { Authorization, "User-Agent": agent } = this._headers();
    return resolveProviderMediaUrl(url, {
      baseUrl: this.baseUrl, fetch: this.fetch, apiKey: this.apiKey, signal, runId,
      // The one header a file host needs to know the caller by.
      authHeaders: { ...(Authorization ? { Authorization } : {}), ...(agent ? { "User-Agent": agent } : {}) },
    });
  }

  /** Optional helper: POST /api/check-balance → { usd_balance }. */
  async checkBalance(signal) {
    return this._postJson("/api/check-balance", {}, { signal }, (r) => r.json());
  }
}


__x.NanoClient = NanoClient;
});
__def("chat-stream.mjs", function (__x, __req) {
/** Chat answers that arrive in pieces (server-sent events). Pages with a client of their own use this as well. */
const { NanoodleError } = __req("errors.mjs");

const isRecord = (value) => !!value && typeof value === "object" && !Array.isArray(value);

/** A provider may answer in one piece although a stream was asked for. */
const isChatStream = (r) => !!r.body && /^text\/event-stream\b/i.test(r.headers?.get?.("content-type") || "");

/**
 * Put the pieces together into the JSON object that the same request gives without streaming.
 * onText hears { text, reasoning } so far. It never throws: whatever goes wrong comes back as `error`,
 * beside the part that arrived, because that part can hold the price.
 */
async function readChatStream(r, onText) {
  const json = {}, said = { text: "", reasoning: "" }, decoder = new TextDecoder();
  let finish = null, ended = false, refused = null, rest = "", error = null;
  const line = (text) => {
    if (!text.startsWith("data:")) return; // a comment keeps the line open
    const data = text.slice(5).trim();
    if (data === "[DONE]") { ended = true; return; }
    let piece;
    try { piece = JSON.parse(data); } catch { return; }
    if (!isRecord(piece)) return;
    const { choices, ...other } = piece, choice = choices?.[0];
    // The price and the usage come with the last pieces. An empty field does not wipe out a known one.
    for (const [key, value] of Object.entries(other)) if (value != null) json[key] = value;
    if (piece.error) refused = piece.error;
    if (typeof choice?.delta?.content === "string") said.text += choice.delta.content;
    const thought = choice?.delta?.reasoning ?? choice?.delta?.reasoning_content;
    if (typeof thought === "string") said.reasoning += thought;
    finish = choice?.finish_reason ?? finish;
  };
  try {
    const reader = r.body.getReader();
    for (let part; !(part = await reader.read()).done;) {
      const lines = (rest + decoder.decode(part.value, { stream: true })).split(/\r?\n/), before = said.text.length + said.reasoning.length;
      rest = lines.pop();
      lines.forEach(line);
      if (said.text.length + said.reasoning.length > before) try { onText?.({ ...said }); } catch { /* a listener never disturbs what is paid for */ }
    }
    line(rest);
  } catch (e) { error = e; }
  if (refused) error = new NanoodleError("the provider stopped the answer: " + String(refused.message ?? refused).slice(0, 300), { code: "http" });
  else if (!error && !ended && !finish) error = new NanoodleError("the answer broke off before its end. It may have been billed", { code: "network" });
  json.choices = [{ message: { content: said.text, ...(said.reasoning && { reasoning: said.reasoning }) }, finish_reason: finish }];
  return { json, error };
}

__x.isChatStream = isChatStream; __x.readChatStream = readChatStream;
});
__def("resumable-media.mjs", function (__x, __req) {
// Track the newest attempt separately from accepted jobs. A new attempt cannot
// discard a paid job merely by starting, but older callbacks lose write authority.
const attemptsByRegistry = new WeakMap();

/**
 * Run or resume a provider media job using the browser host's job registry.
 * `idField` is "runId" for video or "job" for audio's full submission record.
 * Retain accepted work through poll failures and finished URLs through delivery
 * failures. Only a terminal provider job failure or successful delivery retires it.
 */
async function runResumableMedia({
  jobs, key, sig, idField, signal, run, resolve, onTerminalFailure,
}) {
  let attempts;
  let owner;
  const attempt = {};
  if (key) {
    attempts = attemptsByRegistry.get(jobs);
    if (!attempts) {
      attempts = new Map();
      attemptsByRegistry.set(jobs, attempts);
    }
    attempts.set(key, attempt);
    owner = jobs.get(key);
  }
  const ownsSlot = () => attempts?.get(key) === attempt && jobs.get(key) === owner;
  let accepted = owner?.njs && owner.sig === sig ? owner : undefined;
  function remember(entry) {
    accepted = entry;
    if (ownsSlot()) {
      jobs.set(key, entry);
      owner = entry;
    }
  }

  try {
    let url = accepted?.resultUrl;
    let assets = accepted?.resultAssets;
    if (!url) {
      try {
        const output = await run({
          resume: accepted?.[idField],
          onRunId: id => remember({ sig, njs: true, [idField]: id }),
        });
        // Video and 3D runners can opt into { url, assets }. Browser delivery
        // still takes a URL, and a retry needs the original companion list.
        if (Array.isArray(output?.assets)) {
          url = output.url;
          assets = output.assets;
        } else {
          url = output;
        }
      } catch (error) {
        if (accepted && error?.code === "job-failed" && !signal?.aborted && ownsSlot()) {
          jobs.delete(key);
          onTerminalFailure?.();
        }
        throw error;
      }
    }
    const ready = { ...accepted, sig, njs: true, resultUrl: url };
    if (assets) ready.resultAssets = assets;
    remember(ready);
    const result = await resolve(url);
    // The host may drop a result that finishes after Stop. Keep it resumable.
    if (!signal?.aborted && ownsSlot()) jobs.delete(key);
    return assets ? { url: result, assets } : result;
  } finally {
    if (attempts?.get(key) === attempt) attempts.delete(key);
  }
}

__x.runResumableMedia = runResumableMedia;
});
__def("graph.mjs", function (__x, __req) {
const { NanoodleError } = __req("errors.mjs");
const { INPUT_SPECS, SETTING_SPECS } = __req("io-specs.mjs");
const { planBranches } = __req("branches.mjs");
const { COMPETING_INPUT_WIRES, competingInputIssues, staticCompetingInputIssues } = __req("input-wires.mjs");

/* Dynamic input-port families also used by the runners to collect their values. */
const IMG_PORT_RE = /^img\d*$/;      // llm vision references, decide candidates
const EDIT_IMG_RE = /^image\d*$/;    // edit multi-reference: image, image2, ...
const MESH_PORT_RE = /^mesh\d*$/;    // a game's 3D models: mesh, mesh2, ... (`model` is the chat model)
const VID_PORT_RE = /^vid\d*$/;
const CLIP_PORT_RE = /^clip\d*$/;    // combine clips
const REF_PORT_RE = /^ref\d*$/;      // tvideo reference images
const FRAME_PORT_RE = /^frame[1-9]\d*$/;  // vframes outputs
const MAX_FRAMES = 48;

const DYNAMIC_INPUTS = new Map([
  ["llm", [IMG_PORT_RE]],
  ["decide", [IMG_PORT_RE]],
  ["edit", [EDIT_IMG_RE]],
  ["composite", [EDIT_IMG_RE]],
  ["game", [EDIT_IMG_RE, MESH_PORT_RE, VID_PORT_RE]],
  ["draw2d", [EDIT_IMG_RE]],
  ["build3d", [EDIT_IMG_RE]],
  ["model3d", [/^image(?:[2-9]|[1-9][0-9]+)$/]],
  ["tvideo", [REF_PORT_RE]],
  ["vedit", [REF_PORT_RE]],
  ["combine", [VID_PORT_RE, CLIP_PORT_RE]],
]);

// Runtime-consumed fields that aren't surfaced as workflow inputs or settings.
const LORA_FIELDS = ["loras", "loraUrl", "loraStrength"];
const IMAGE_FIELDS = ["modelOpts", "aspect", "customCivitaiAir", "negativePrompt", ...LORA_FIELDS];
const VIDEO_FIELDS = ["fps", "modelOpts", ...LORA_FIELDS];
const AUDIO_FIELDS = ["response_format", "extraJson"];
const EXTRA_WIRED_FIELDS = new Map([
  ["upload", ["optional"]],
  ["aupload", ["optional"]],
  ["vupload", ["optional"]],
  ["mupload", ["optional"]],
  ["choice", ["options", "selected"]],
  ["image", ["sel", ...IMAGE_FIELDS]],
  ["edit", IMAGE_FIELDS],
  ["inpaint", ["prompt", ...IMAGE_FIELDS]],
  ["tvideo", VIDEO_FIELDS],
  ["ivideo", VIDEO_FIELDS],
  ["vedit", ["aspect", "duration", ...VIDEO_FIELDS]],
  ["lipsync", ["aspect", "duration", "fps", "modelOpts"]],
  ["model3d", ["modelOpts"]],
  ["music", AUDIO_FIELDS],
  ["remix", AUDIO_FIELDS],
  ["tts", ["language", ...AUDIO_FIELDS]],
  ["endpoint", ["system", "size"]],
]);

/**
 * Highest frameN port wired OUT of a vframes node. fields.frames is shape-affecting:
 * run() emits frame1..frameN and downstream links read fixed frameK ports. A count below
 * the highest wired port starves consumers mid-run (after upstream paid steps). Mirrors
 * play.html wiredFramesFloor — floor is raised at run and in deriveSettings.
 */
function wiredFramesFloor(graph, nodeId) {
  let floor = 1;
  for (const l of (graph && graph.links) || []) {
    if (l.from.node !== nodeId) continue;
    const port = String(l.from.port);
    if (FRAME_PORT_RE.test(port)) floor = Math.max(floor, Number(port.slice(5)));
  }
  return Math.min(floor, MAX_FRAMES);
}

/**
 * Node-type registry (execution-relevant subset of the app's NODE_TYPES).
 * flags: local (pure logic / on-device media) | network (calls NanoGPT) | note.
 * defaultModel: runs without a chosen model; every other network step needs one.
 * extraSourcePorts lists runtime outputs that are absent from the standard port list.
 * Local media: pure-JS first (MP4CAT / PCM-WAV / PNG); ffmpeg on PATH is the heavy fallback.
 */
const NODE_TYPES = {
  text:    { title: "Text",            inputs: [], outputs: [{ name: "text", type: "text" }], local: true },
  upload:  { title: "Image input",     inputs: [], outputs: [{ name: "image", type: "image" }], local: true },
  aupload: { title: "Audio input",     inputs: [], outputs: [{ name: "audio", type: "audio" }], local: true },
  vupload: { title: "Video input",     inputs: [], outputs: [{ name: "video", type: "video" }], local: true },
  "slice-3d": { title: "Slice 3D", inputs: ["model", "paletteImage"], outputs: [{ name: "sheet", type: "image" }, { name: "layout", type: "text" }, { name: "image", type: "image" }], local: true },
  "sprite-stack-render": { title: "Sprite stack render", inputs: ["sheet"], outputs: [{ name: "image", type: "image" }, { name: "video", type: "video" }], local: true },
  mupload: { title: "3D input",        inputs: [], outputs: [{ name: "model", type: "model3d" }], local: true },
  choice:  { title: "Choice",          inputs: [], outputs: [{ name: "text", type: "text" }], local: true },
  join:    { title: "Join",            inputs: ["a", "b"], outputs: [{ name: "text", type: "text" }], local: true },
  llm:     { title: "LLM",             inputs: ["audio", "video"], outputs: [{ name: "text", type: "text" }], network: true },
  game:    { title: "Game",            inputs: ["game", "audio"], outputs: [{ name: "game", type: "game" }, { name: "image", type: "image" }, { name: "map", type: "image" }, { name: "cast", type: "image" }, { name: "report", type: "text" }], network: true }, // image, image2, … pictures to use (EDIT_IMG_RE), mesh, mesh2, … 3D models (MESH_PORT_RE), vid1, vid2, … videos (VID_PORT_RE)
  draw2d:  { title: "Draw 2D",         inputs: ["drawing"], outputs: [{ name: "image", type: "image" }, { name: "sheet", type: "image" }, { name: "layout", type: "text" }, { name: "report", type: "text" }], network: true }, // image, image2, … what it should look like (EDIT_IMG_RE)
  build3d: { title: "Build 3D",        inputs: ["mesh"], outputs: [{ name: "model", type: "model3d" }, { name: "image", type: "image" }, { name: "sheet", type: "image" }, { name: "report", type: "text" }], network: true }, // image, image2, … what it should look like (EDIT_IMG_RE)
  image:   { title: "Image",           inputs: [], outputs: [{ name: "image", type: "image" }], extraSourcePorts: ["images"], network: true },
  edit:    { title: "Edit",            inputs: [], outputs: [{ name: "image", type: "image" }], extraSourcePorts: ["images", "layers"], network: true },
  inpaint: { title: "Inpaint",         inputs: ["image", "mask"], outputs: [{ name: "image", type: "image" }], extraSourcePorts: ["images", "layers"], network: true },
  resize:  { title: "Resize / crop",   inputs: ["image"], outputs: [{ name: "image", type: "image" }], local: true },
  vision:  { title: "Vision",          inputs: ["image"], outputs: [{ name: "text", type: "text" }], network: true },
  decide:  { title: "Decide",          inputs: ["text"], outputs: [{ name: "text", type: "text" }, { name: "image", type: "image" }], extraSourcePorts: ["yes", "no", "decision"], network: true }, // img1… candidates (IMG_PORT_RE)
  tvideo:  { title: "Text→Video",      inputs: [], outputs: [{ name: "video", type: "video" }, { name: "matte", type: "video" }, { name: "cutout", type: "video" }, { name: "assets", type: "text" }], network: true },
  ivideo:  { title: "Image→Video",     inputs: ["image", "endframe"], outputs: [{ name: "video", type: "video" }, { name: "matte", type: "video" }, { name: "cutout", type: "video" }, { name: "assets", type: "text" }], network: true },
  model3d: { title: "3D model",        inputs: ["image", "model"], outputs: [{ name: "model", type: "model3d" }, { name: "depth", type: "image" }, { name: "normals", type: "image" }, { name: "mask", type: "image" }, { name: "points", type: "model3d" }, { name: "assets", type: "text" }], network: true, defaultModel: true },
  vedit:   { title: "Video edit",      inputs: ["video", "image", "keyframe", "background"], outputs: [{ name: "video", type: "video" }, { name: "matte", type: "video" }, { name: "cutout", type: "video" }, { name: "assets", type: "text" }], network: true },
  vframes: { title: "Video → frames",  inputs: ["video"], outputs: [{ name: "frame1", type: "image" }], local: true, framesOut: true }, // dynamic frame1..N
  render3d: { title: "Render 3D",      inputs: ["model"], outputs: [{ name: "image", type: "image" }, { name: "video", type: "video" }], local: true },
  combine: { title: "Combine videos",  inputs: [], outputs: [{ name: "video", type: "video" }], local: true },
  composite: { title: "Composite images", inputs: [], outputs: [{ name: "image", type: "image" }], local: true }, // image, image2, … (EDIT_IMG_RE)
  soundtrack: { title: "Soundtrack",   inputs: ["video", "audio"], outputs: [{ name: "video", type: "video" }], local: true },
  depthshift: { title: "Depth Shift",   inputs: ["image", "depth"], outputs: [{ name: "video", type: "video" }], local: true },
  lipsync: { title: "Avatar / lipsync", inputs: ["image", "audio"], outputs: [{ name: "video", type: "video" }], network: true },
  music:   { title: "Music",           inputs: [], outputs: [{ name: "audio", type: "audio" }], network: true },
  remix:   { title: "Remix audio",     inputs: ["audio"], outputs: [{ name: "audio", type: "audio" }], network: true },
  tts:     { title: "Speech",          inputs: [], outputs: [{ name: "audio", type: "audio" }], network: true },
  trim:    { title: "Trim audio",      inputs: ["audio"], outputs: [{ name: "audio", type: "audio" }], local: true },
  extractaudio: { title: "Extract audio", inputs: ["video"], outputs: [{ name: "audio", type: "audio" }], local: true },
  transcribe: { title: "Transcribe",   inputs: ["audio"], outputs: [{ name: "text", type: "text" }], network: true },
  cleanvoice: { title: "Clean voice", inputs: ["audio", "video"], outputs: [{ name: "audio", type: "audio" }], network: true, defaultModel: true },
  // Custom URL — not a NanoGPT call, so `network` stays unset (no API key required).
  // Output port follows the selected route mode (see deriveOutputs / endpointOutPort).
  endpoint: { title: "Custom endpoint", inputs: ["text", "image", "audio", "video"], outputs: [{ name: "text", type: "text" }], extraSourcePorts: ["image", "audio", "video", "images"] },
  comment: { title: "Comment",         inputs: [], outputs: [], note: true, local: true },
};

/** The author's own name for a node, trimmed. "" when it has none. */
function nodeName(node) {
  return typeof node.name === "string" ? node.name.trim() : "";
}

/** Display name: node.name (trimmed) → type title → type → "?". */
function displayName(node) {
  const nm = nodeName(node);
  if (nm) return nm;
  const t = NODE_TYPES[node.type];
  return (t && t.title) || node.type || "?";
}

/**
 * Author-marked optional node: fields.optional (the editor's "optional" checkbox on
 * input nodes) makes every input this node surfaces skippable — the run proceeds and
 * the node yields an empty value instead of failing. Serialized inside fields so it
 * survives save/share/materialize with zero format changes.
 */
function optionalNode(node) {
  const v = node && node.fields && node.fields.optional;
  return v === true || v === "true";
}

/** Author-locked node: fields.locked keeps every field at its stored value (no inputs derived). */
function lockedNode(node) {
  const v = node && node.fields && node.fields.locked;
  return v === true || v === "true";
}

/** Is a wire landing on `port` of `node` a data input (vs a field override)? */
function isInputPort(node, port) {
  const t = NODE_TYPES[node.type];
  return t?.inputs?.includes(port) || DYNAMIC_INPUTS.get(node.type)?.some((re) => re.test(port));
}

/** Does this wire set a field of its target, rather than supply one of its data inputs? */
function isFieldWire(target, { from, to }) {
  if (!isInputPort(target, to.port)) return true;
  // The editor uses the same name for a mesh input and the model picker.
  // A text/Choice wire selects a generator, a 3D output supplies geometry.
  return target.type === "model3d" && to.port === "model" && from.port === "text";
}

/** Check the possible source ports without depending on what a particular run emits. */
function isSourcePort(source, port) {
  const type = NODE_TYPES[source.type];
  return type?.outputs?.some(output => output.name === port) || type?.extraSourcePorts?.includes(port) ||
    (source.type === "model3d" && /^model(?:[2-9]|[1-9]\d+)$/.test(port)) ||
    (type?.framesOut && FRAME_PORT_RE.test(port) && Number(port.slice(5)) <= MAX_FRAMES);
}

function isTargetPort(target, port) {
  return isInputPort(target, port) ||
    INPUT_SPECS[target.type]?.some(spec => spec.f === port) ||
    SETTING_SPECS[target.type]?.some(spec => spec.f === port) ||
    EXTRA_WIRED_FIELDS.get(target.type)?.includes(port) ||
    (port === "timeoutMs" && !NODE_TYPES[target.type].note);
}

/** Report the first problem with a link, using the same checks on load and before a run. */
function wireIssue({ from, to }, byId) {
  const source = byId.get(from.node);
  const target = byId.get(to.node);
  const wire = `wire ${from.node ?? "(missing)"}.${from.port} → ${to.node ?? "(missing)"}.${to.port}`;
  if (!source) return { code: "missing-wire-node", message: `${wire} references missing source node "${from.node ?? ""}"` };
  if (!target) return { code: "missing-wire-node", message: `${wire} references missing target node "${to.node ?? ""}"` };
  if (!source.unknown && !isSourcePort(source, from.port)) {
    return { code: "invalid-source-port", message: `${wire} uses undeclared source port "${from.port}" on ${displayName(source)}` };
  }
  // Both decide how the run is planned, before any wire has delivered.
  if (!target.unknown && (to.port === "onError" || (to.port === "branch" && target.type === "decide"))) {
    return { code: "unsupported-target-port", message: `${wire} uses unsupported target port "${to.port}" — it has to be fixed in the graph and cannot come from a wire` };
  }
  if (!target.unknown && !isTargetPort(target, to.port)) {
    return { code: "invalid-target-port", message: `${wire} uses undeclared target port "${to.port}" on ${displayName(target)}` };
  }
  if (target.type === "llm" && to.port === "video") {
    return {
      code: "unsupported-target-port",
      message: `${wire} uses unsupported LLM input "video" in the JavaScript executor. Run this workflow in the nanoodle editor or player to use the clip.`,
    };
  }
}

/**
 * Media fields (upload image, inpaint image/mask, audio/video clips) hold a data: or
 * http(s) URL — the editor writes data: URLs, hand-authored graphs may inline either.
 * Agents authoring graphs sometimes leave a prose placeholder instead ("[image will be
 * provided at run time]") or a bare file path: those LOOK filled (inspect prints a
 * default, run() skips the required-input check) but post garbage to the API. Anything
 * that isn't a real media URL is treated as EMPTY at load, with a warning that says how
 * to actually supply the media.
 */
const MEDIA_FIELD_KEYS = ["image", "mask", "audio", "video"];
const MEDIA_URL_RE = /^(data:|https?:)/i;

function scrubMediaPlaceholders(n, warn) {
  // mupload stores the .glb on fields.model. That key is an AI model id on every
  // other node, so it is only treated as media here.
  const keys = n.type === "mupload" ? MEDIA_FIELD_KEYS.concat(["model"]) : MEDIA_FIELD_KEYS;
  for (const k of keys) {
    const v = n.fields[k];
    // Built-in editor examples store their same-origin assets as relative paths.
    if (typeof v === "string" && /^examples\/[A-Za-z0-9_./-]+$/.test(v) && !v.includes("..")) {
      const origin = globalThis.location?.origin;
      n.fields[k] = (/^https?:\/\//.test(origin || "") ? origin : "https://nanoodle.com") + "/" + v;
      continue;
    }
    if (v == null || v === "" || (typeof v === "string" && MEDIA_URL_RE.test(v.trim()))) continue;
    const shown = typeof v === "string"
      ? `"${v.length > 60 ? v.slice(0, 57) + "…" : v}"`
      : Array.isArray(v) ? "an array" : typeof v === "object" ? "an object" : `a ${typeof v}`;
    n.fields[k] = "";
    warn("media-placeholder",
      `node ${n.id} (${displayName(n)}): fields.${k} held ${shown} — not a data: or http(s) URL, so it was ` +
      `treated as empty. Leave media fields "" in the graph and supply the ${k} at run time ` +
      `(CLI: --input "<key>=@file", library: run({ "<key>": mediaFromFile(path) }), key from inspect/wf.inputs), ` +
      `or inline a data: URL.`, n.id);
  }
}

function nonblankString(value) {
  return typeof value === "string" && value.trim() !== "";
}

/** Reject structurally invalid records before normalizing their IDs or types. */
function assertNodeRecord(node, index) {
  let issue;
  if (!node || typeof node !== "object" || Array.isArray(node)) {
    issue = "must be an object";
  } else if (!Object.hasOwn(node, "id") || !(nonblankString(node.id) || Number.isFinite(node.id))) {
    issue = "has a missing or invalid id (expected a non-empty string or finite number)";
  } else if (!Object.hasOwn(node, "type") || !nonblankString(node.type)) {
    issue = "has a missing or invalid type (expected a non-empty string)";
  } else if (node.fields != null && (typeof node.fields !== "object" || Array.isArray(node.fields))) {
    issue = "has invalid fields (expected an object)";
  }
  if (issue) throw new NanoodleError(`node at position ${index + 1} ${issue}`, { code: "invalid-node-record" });
}

/**
 * Load raw parsed graph JSON into an executable graph (mirrors the app's applyGraphData):
 * - a links value that is not an array is rejected; missing or null means no wires
 * - malformed node records are rejected with their position in the nodes array
 * - `audio` type aliases to `tts` (legacy saves)
 * - unknown node types are KEPT but flagged (`unknown: true`) + a warning; run() fails fast on them
 * - media fields that aren't a data:/http(s) URL (prose placeholders, file paths) are blanked + a warning
 * - links into music/tts port "text" migrate to "prompt"
 * - links with missing nodes or undeclared ports are kept with a warning so they can be repaired
 * - a cycle is a warning, so that the graph can still be inspected; run() refuses it
 * @returns {{ nodes, links, warnings: string[], issues: { code: string, message: string, nodeId?: string }[] }}
 *   issues are the warnings with a code to branch on. A cycle is only there: hosts read `warnings`
 *   as reasons of their own, and run() already refuses the graph for it.
 */
function materialize(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.nodes)) {
    throw new NanoodleError("not a nanoodle graph: expected an object with a nodes array (the noodle-graph.json save)", { code: "invalid-graph" });
  }
  // Treating a keyed or broken list as "no wires" would run, and bill, disconnected steps.
  if (data.links != null && !Array.isArray(data.links)) {
    throw new NanoodleError("not a nanoodle graph: links must be an array", { code: "invalid-graph" });
  }
  const issues = [];
  const warn = (code, message, nodeId) => issues.push({ code, message, ...(nodeId == null ? {} : { nodeId }) });
  const nodes = [];
  const seenIds = new Set();
  for (const [index, raw] of data.nodes.entries()) {
    assertNodeRecord(raw, index);
    const id = String(raw.id);
    if (seenIds.has(id)) throw new NanoodleError(`duplicate node id "${id}" — every node must have a unique id`, { code: "invalid-graph" });
    seenIds.add(id);
    const type = raw.type === "audio" ? "tts" : raw.type === "decide-branch" ? "decide" : raw.type;
    // A numeric name is a name someone typed. Nothing else but text is one.
    const name = Number.isFinite(raw.name) ? String(raw.name) : typeof raw.name === "string" ? raw.name : undefined;
    const n = { id, type, name, fields: { ...(raw.fields || {}) } };
    if (raw.type === "decide-branch") n.fields.branch = true;
    if (!Object.hasOwn(NODE_TYPES, type)) {
      n.unknown = true;
      warn("unknown-node-type", `unknown node type "${raw.type}" (node ${n.id}) — kept, but running this workflow will fail; you may need a newer nanoodle library`, n.id);
    } else {
      scrubMediaPlaceholders(n, warn);
    }
    nodes.push(n);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const links = [];
  const validLinks = [];
  for (const l of data.links || []) {
    const from = normalizeEndpoint(l?.from);
    const to = normalizeEndpoint(l?.to);
    const toNode = byId.get(to.node);
    if ((toNode?.type === "music" || toNode?.type === "tts") && to.port === "text") to.port = "prompt"; // legacy port migration
    const link = { id: l?.id, from, to };
    const issue = wireIssue(link, byId);
    if (issue) warn(issue.code, issue.message);
    else validLinks.push(link);
    links.push(link);
  }
  const validGraph = { nodes, links: validLinks };
  try {
    const order = topoSort(validGraph);
    if (competingInputIssues(validLinks).length) {
      const branches = planBranches(validGraph, order.map(node => node.id));
      for (const message of staticCompetingInputIssues(validGraph, order, branches)) warn(COMPETING_INPUT_WIRES, message);
    }
  } catch (error) {
    if (!(error instanceof NanoodleError)) throw error;
    // Invalid routing is reported by run's graph preflight.
    if (error.code === "cycle") warn("cycle", error.message);
  }
  return { nodes, links, warnings: issues.filter((issue) => issue.code !== "cycle").map((issue) => issue.message), issues };
}

function normalizeEndpoint(endpoint) {
  return { node: endpoint?.node == null ? null : String(endpoint.node), port: String(endpoint?.port ?? "") };
}

/**
 * Kahn topological sort. Throws naming the cyclic nodes.
 * @returns node array in dependency order
 */
function topoSort(graph) {
  const indeg = new Map(graph.nodes.map((n) => [n.id, 0]));
  const outAdj = new Map(graph.nodes.map((n) => [n.id, []]));
  for (const l of graph.links) {
    // Inspection still sorts the existing nodes when a retained wire dangles.
    if (!indeg.has(l.from.node) || !indeg.has(l.to.node)) continue;
    indeg.set(l.to.node, indeg.get(l.to.node) + 1);
    outAdj.get(l.from.node).push(l.to.node);
  }
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const queue = graph.nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const order = [];
  // Read the queue by index: shift() and includes() made large graphs quadratic.
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head];
    order.push(byId.get(id));
    for (const next of outAdj.get(id)) {
      indeg.set(next, indeg.get(next) - 1);
      if (indeg.get(next) === 0) queue.push(next);
    }
  }
  if (order.length !== graph.nodes.length) {
    const sorted = new Set(order);
    const cyclic = graph.nodes.filter((n) => !sorted.has(n)).map((n) => `${displayName(n)} (${n.id})`);
    throw new NanoodleError("workflow has a cycle involving: " + cyclic.join(", "), { code: "cycle" });
  }
  return order;
}

__x.IMG_PORT_RE = IMG_PORT_RE; __x.EDIT_IMG_RE = EDIT_IMG_RE; __x.MESH_PORT_RE = MESH_PORT_RE; __x.VID_PORT_RE = VID_PORT_RE; __x.CLIP_PORT_RE = CLIP_PORT_RE; __x.REF_PORT_RE = REF_PORT_RE; __x.FRAME_PORT_RE = FRAME_PORT_RE; __x.MAX_FRAMES = MAX_FRAMES; __x.wiredFramesFloor = wiredFramesFloor; __x.NODE_TYPES = NODE_TYPES; __x.nodeName = nodeName; __x.displayName = displayName; __x.optionalNode = optionalNode; __x.lockedNode = lockedNode; __x.isInputPort = isInputPort; __x.isFieldWire = isFieldWire; __x.wireIssue = wireIssue; __x.assertNodeRecord = assertNodeRecord; __x.materialize = materialize; __x.topoSort = topoSort;
});
__def("nodes.mjs", function (__x, __req) {
const { slice3d, renderSpriteStack } = __req("sprite-stack.mjs");
const { imageModelOpts } = __req("image-options.mjs");
const { isUnset } = __req("unset.mjs");
const { NanoodleError } = __req("errors.mjs");
const { airParams } = __req("air.mjs");
const { audioParams, extraParams, filledText, speechLanguage } = __req("audio-params.mjs");
const { catItem, chatModelCan, frameRateKey, listsAspectRatio, modelId: mdl, pricingAdvertisesRefs, model3dInputMods, MODEL3D_IMAGE_DEFAULT, vEditTakesImage } = __req("catalog.mjs");
const { loraParams } = __req("lora.mjs");
const { ASPECT_RATIO_MODELS, AUDIO_URL_MODELS, CRAFT_EFFORT, CRAFT_ROUNDS, GAME_BUILDERS, GAME_ROUNDS, ruleFor } = __req("model-rules.mjs");
const { NODE_TYPES, IMG_PORT_RE, EDIT_IMG_RE, MESH_PORT_RE, REF_PORT_RE, CLIP_PORT_RE, VID_PORT_RE } = __req("graph.mjs");
const { avatarNeedsPortrait, checkRequirements, decideLimits, deliveredPorts, soundTooLong } = __req("requirements.mjs");
const { choiceOptions, jsNumber, wholeNumber } = __req("values.mjs");
const { bytesToDataUrl, dataUrlBytes, isDataUrl, MEDIA_INLINE_MAX } = __req("media.mjs");
const { resizeCropImage, trimAudioToWav, extractAudioToWav, extractVideoFrames, concatVideos, muxSoundtrack, maskToSource, fitImageInline, fitImageJpeg, INLINE_IMAGE_BUDGET, compositeImages, depthShiftVideo, videoStills } = __req("local-media.mjs");
const { dropsSeam } = __req("video-ops.mjs");
const { assetOutputs } = __req("job-status.mjs");
const { decideRun } = __req("decide.mjs");
const { cleanVoiceRun, CLEANVOICE_DEFAULT_MODEL } = __req("cleanvoice.mjs");
const { runEndpoint } = __req("endpoint.mjs");
const { framePlayer } = __req("game-frame.mjs");
const { buildGame, GAME_ROUNDS_MAX, gameFinished, gameReport } = __req("game.mjs");
const { gamePage, modelNames, unpackGame, videoNames } = __req("game-kit.mjs");
const { browserStills } = __req("browser-media.mjs");
const { craft, craftFinished, craftReport, CRAFT_ROUNDS_MAX } = __req("craft.mjs");
const { craftPage } = __req("craft-kit.mjs");
const { readNote, writeNote } = __req("png-note.mjs");
const { unpackGlb } = __req("gltf-scene.mjs");

{ const __m = __req("model-rules.mjs"); __x.IMG_INPUT_ROLES = __m.IMG_INPUT_ROLES; }
{ const __m = __req("lora.mjs"); __x.loraParams = __m.loraParams; }
{ const __m = __req("catalog.mjs"); __x.vEditTakesImage = __m.vEditTakesImage; }

/**
 * Did the provider turn the request down before taking it on? Only then may it be sent again.
 * A gateway's 5xx, a lost connection, a timeout, a redirect, a job id or a payment leave that open,
 * whatever they say, and a refusal with a price was billed.
 */
function submitRefused(e) {
  if (!e || e.runId != null || e.paymentId != null || e.redirected || e.costUsd > 0) return false;
  return [400, 413, 415, 422].includes(e.status);
}

/** Match a refusal's words whole: "enlarge" is not "large". The words of an ERROR_CODE count too. */
const words = (source) => new RegExp(`(?<![a-z0-9])(?:${source})(?![a-z0-9])`, "i");
const AUDIO_CAP_RE = words("up to\\s+(\\d+(?:\\.\\d+)?)\\s*seconds?");
const AUDIO_DURATION_RE = words("audio.{0,15}duration");
const TWO_VOICES_RE = words("left.{0,6}audio|right.{0,6}audio|left and right");

/** Say that a wired extra was left out. A run also reports it as a warning; other hosts may only show progress. */
function noteDropped(ctx, message) {
  if (ctx?.inputDropped) ctx.inputDropped(message);
  else ctx?.progress?.(message);
}

/** Say what was sent instead of what was wired or set. A run keeps it as a warning; other hosts may only show progress. */
function noteChanged(ctx, code, message) {
  if (ctx?.note) ctx.note(code, message);
  else ctx?.progress?.(message);
}

/** Local-media opts from the workflow ctx (custom fetch + AbortSignal). */
function mediaOpts(ctx) {
  if (!ctx) return {};
  return {
    ...(ctx.fetch ? { fetch: ctx.fetch } : {}),
    ...(ctx.signal ? { signal: ctx.signal } : {}),
  };
}

function portIdx(name) {
  const m = /(\d+)$/.exec(name);
  return m ? +m[1] : 1;
}

/**
 * Shrink an inline image under the ~4.4 MB request-body budget before a paid send —
 * over it, NanoGPT 413s (FUNCTION_PAYLOAD_TOO_LARGE, verified live; there is no upload
 * endpoint), so a downscaled image beats a dead node. Modern image models routinely
 * return 4K PNGs (~13 MB as base64), which killed every generate→animate/edit chain.
 * Hosts may inject ctx.fitImage(url, { budget, onShrink, fetch, signal }); the default is
 * fitImageInline. http(s) URLs and already-fitting images pass through untouched.
 */
async function fitImage(url, ctx, what, budget = INLINE_IMAGE_BUDGET) {
  if (url == null) return url;
  let sizes = null;
  const options = { ...mediaOpts(ctx), budget, onShrink: ({ from, to }) => { sizes = { from: sizes?.from ?? from, to }; } };
  let out = await (ctx?.fitImage || fitImageInline)(url, options);
  // A host that only knows the usual budget may leave more than there is room for here.
  if (budget < INLINE_IMAGE_BUDGET) out = await fitImageInline(out, options);
  if (out === url) return out;
  const { from, to } = sizes ?? {};
  if (!sizes) ctx?.progress?.(what + " resized to fit the ~4 MB send limit");
  else if (from.w === to.w && from.h === to.h) ctx?.progress?.(`${what} compressed to fit the ~4 MB send limit, still ${to.w}×${to.h}`);
  else noteChanged(ctx, "image-resized", `${what} made smaller to fit the ~4 MB send limit: ${to.w}×${to.h} instead of ${from.w}×${from.h}`);
  return out;
}

/** The characters that a file takes in a request. A link takes next to none. */
const inlineLength = (url) => (isDataUrl(url) ? url.length : 0);
/** The bytes that a text takes in a request. */
const textLength = (text) => new TextEncoder().encode(JSON.stringify(String(text ?? ""))).length;
/** A picture is not worth sending in fewer characters than this. */
const MIN_PICTURE = 16 * 1024;

/**
 * The most characters that each picture may have when they have to share the room. One that needs less than an
 * equal part leaves the rest to the others. Infinity when all fit as they are.
 */
function equalShare(lengths, room) {
  const sorted = lengths.filter(Boolean).sort((a, b) => a - b);
  for (const [i, length] of sorted.entries()) {
    const share = Math.floor(room / (sorted.length - i));
    if (length > share) return share;
    room -= length;
  }
  return room < 0 ? room : Infinity;
}

const filesTooLarge = (cause) => new NanoodleError("the files of this step are too large to send in one request (~4 MB limit) — "
  + "use fewer, smaller or shorter ones, or hosted links", { code: "body-too-large", ...(cause ? { cause } : {}) });

/**
 * Send a request with pictures in it. They go out as they are when everything fits. Otherwise the originals are
 * made to fit into the room that the rest of the request leaves, each into the same share of it.
 * @param {{ url: string|null, what: string }[]} pictures
 * @param {number} other characters of the sound, clips and long texts beside them, which are never made smaller
 * @param {(urls: string[]) => Promise} send posts the request
 * @param {(cause?: Error) => Promise<Error>} [refused] the error when it cannot be made to fit
 */
async function sendPictures(pictures, other, ctx, send, refused) {
  const inline = pictures.some((p) => inlineLength(p.url) > 0);
  const share = equalShare(pictures.map((p) => inlineLength(p.url)), INLINE_IMAGE_BUDGET - other);
  const fit = (budget) => Promise.all(pictures.map((p) => fitImage(p.url, ctx, p.what, budget)));
  let cause;
  if (pictures.every((p) => inlineLength(p.url) <= INLINE_IMAGE_BUDGET)) {
    const urls = await fit(INLINE_IMAGE_BUDGET);
    if (!inline || urls.reduce((sum, url) => sum + inlineLength(url), other) <= MEDIA_INLINE_MAX) {
      try { return await send(urls); }
      catch (e) {
        // Only our own check of the size came before anything was sent. Files that fit are not what it is about.
        if (e?.code !== "body-too-large" || e.status != null || share === Infinity) throw e;
        cause = e;
      }
    }
  }
  if (share < MIN_PICTURE) throw (await refused?.(cause)) ?? (inline ? filesTooLarge(cause) : cause);
  let urls;
  try { urls = await fit(Math.min(share, INLINE_IMAGE_BUDGET)); }
  catch (e) {
    if (e?.code !== "body-too-large" || share >= INLINE_IMAGE_BUDGET) throw e;
    // One that could not be redrawn at all has a cause, and says so itself.
    throw (await refused?.(e)) ?? (e.cause ? e : filesTooLarge(e));
  }
  return send(urls);
}

function collectPorts(inp, re) {
  return Object.keys(inp)
    .filter((k) => re.test(k))
    .sort((a, b) => portIdx(a) - portIdx(b))
    .flatMap((k) => inp[k])
    .filter(Boolean);
}

/**
 * edit/inpaint surface EVERY image a model returns. `image` stays the first — the
 * long-standing single-output contract, unchanged for existing graphs — `images`
 * carries them all in response order (mirroring the image node's variations
 * output), and when response items carry layer metadata (layer-decomposition
 * models), `layers` carries it aligned by index with `images`. Fixed-batch
 * models (midjourney fixed_image_count: 4) surface their variants the same way;
 * nothing a model returns is dropped silently anymore.
 */
function multiOut(res) {
  if (typeof res === "string") return { image: res, images: [res] }; // a host-injected ctx.image that ignores multi/items → already one url
  const urls = Array.isArray(res) ? res : res.urls; // …or one that honors multi but not `items` → bare urls
  const out = { image: urls[0], images: urls };
  if (!Array.isArray(res) && res.layers) out.layers = res.layers;
  return out;
}

function promptOf(n, inp) {
  return String(inp.prompt ?? n.fields.prompt ?? "").trim();
}

/**
 * Wired audio data: URL → OpenAI-style inline input_audio part (base64 body, no data: prefix).
 * Callers must inline https URLs first (ctx.fetchMedia) — the spec mandates base64 bytes, and
 * shipping a raw URL string as "base64 data" makes a paid call with garbage audio.
 */
function audioInputPart(url) {
  if (typeof url !== "string" || !url) return null;
  if (!isDataUrl(url)) {
    throw new NanoodleError("audio input must be a data: URL — download the clip and inline it before building the chat part", { code: "invalid-input" });
  }
  if (url.length > MEDIA_INLINE_MAX) {
    throw new NanoodleError("audio clip is too large to inline (~4 MB send limit) — use a shorter clip", { code: "body-too-large" });
  }
  const comma = url.indexOf(",");
  const head = comma >= 0 ? url.slice(0, comma) : "";
  const data = comma >= 0 ? url.slice(comma + 1) : url;
  const mt = head.match(/data:([^;]+)/i);
  let fmt = ((mt && mt[1] ? mt[1].split("/")[1] : "") || "wav").toLowerCase();
  if (fmt === "mpeg" || fmt === "mp3") fmt = "mp3";
  else if (fmt === "x-wav" || fmt === "wave") fmt = "wav";
  return { type: "input_audio", input_audio: { data, format: fmt } };
}

function llmOpts(n) {
  const f = n.fields, o = {};
  o.temperature = jsNumber(f.temperature);
  // maxTokens is opt-in (D1 ruling, 2026-11-18): absent by default, honored
  // exactly when the node sets it — twin of nanoodle-py _run_llm (truthy +
  // numeric → int(float(v)); non-numeric degrades gracefully, sends nothing).
  // A blank or zero cap (" ", "0") is no cap, as the estimate prices it (isUnset).
  if (!isUnset(f.maxTokens) && Number.isFinite(+f.maxTokens)) o.max_tokens = Math.trunc(+f.maxTokens);
  if (f.format === "JSON") o.response_format = { type: "json_object" };
  const effort = f.reasoningEffort == null || typeof f.reasoningEffort === "object" ? "" : String(f.reasoningEffort);
  if (effort && effort !== "default") o.reasoning_effort = effort;
  if (f.showThinking === true || f.showThinking === "true") o.showThinking = true;
  return o;
}

/** Bytes of 3D files that one page can carry. */
const MESH_MAX = 30 * 1024 * 1024, VIDEO_MAX = 60 * 1024 * 1024;

/** Wired 3D files as data: URLs, checked before anything is paid for. */
async function meshes(urls, ctx) {
  const files = [];
  let total = 0;
  for (const url of urls) {
    const { bytes } = dataUrlBytes(isDataUrl(url) ? url : await ctx.fetchMedia(url));
    try { unpackGlb(bytes); } catch (cause) { throw new NanoodleError("the wired 3D model is not a GLB file. Convert it to .glb first", { code: "invalid-input", cause }); }
    total += bytes.length;
    if (total > MESH_MAX) throw new NanoodleError(`the wired 3D models are too large (${Math.ceil(total / 1048576)} MB, 30 MB fit). Use smaller textures or fewer triangles`, { code: "body-too-large" });
    files.push({ bytes, url: bytesToDataUrl(bytes, "model/gltf-binary") });
  }
  return files;
}

/** What the game's videos are, with still pictures of each, and one labelled sheet of them for the model. */
async function surveyVideos(host, art, names, ctx, sees) {
  const videos = {}, clips = [], inPage = typeof document === "object" && document.body;
  for (const name of names) {
    ctx.signal?.throwIfAborted();
    videos[name] = inPage ? await browserStills(art[name], { signal: ctx.signal }) : await videoStills(art[name], { fetch: ctx.fetch, signal: ctx.signal });
    if (!sees) continue;
    const { stills, seconds } = videos[name], every = Math.max(1, Math.ceil(stills.length / 6));
    const tiles = stills.map((src, i) => [`art.${name} at ${(seconds * i / stills.length).toFixed(1)} s`, src]).filter((_, i) => i % every === 0);
    const sheet = await host.play(gamePage("", { playtest: true }), "sheet", [tiles, 340]);
    if (sheet) clips.push(sheet);
  }
  return { videos, clips };
}

/** ctx.live for one step. Nothing follows once the step has ended. */
function liveOf(ctx) {
  let over = false;
  return { live: (info) => { if (!over) ctx.live?.(info); }, hush: () => { over = true; } };
}

/** What is in the 3D files, in words and as a picture for the model. */
async function surveyMeshes(host, art, names, sees) {
  const { models = {}, look, errors = [] } = (await host.play(craftPage("", { art: Object.fromEntries(names.map((n) => [n, art[n]])), three: true }), "survey", [names])) || {};
  const broken = names.find((name) => !models[name]);
  if (broken) throw new NanoodleError("the wired 3D model could not be read: " + (errors[0] || "no answer"), { code: "invalid-input" });
  return { look: sees && /^data:image\/jpeg;base64,/.test(look) ? look : null, words: names.map((name) => {
    const m = models[name];
    return `- art.${name}: ${m.size.join(" × ")} units (width, height, depth), its lowest point at y = ${m.floor}, ${m.triangles} triangles. Clips: ${m.clips.map((c) => `"${c.name}" (${c.seconds} s)`).join(", ") || "none"}. Parts: ${m.parts.map((p) => JSON.stringify(p)).join(", ") || "without names"}`;
  }).join("\n") };
}

/** Draw 2D and Build 3D (craft.mjs). A finished file carries its code, so a later step can change it. */
async function runCraft(kind, n, inp, ctx) {
  const model = mdl(n), say = (message) => ctx.progress?.(message), three = kind === "build3d", art = {};
  const inline = async (url) => (isDataUrl(url) ? url : ctx.fetchMedia(url));
  let start, about = "", base = false;
  if (!three && inp.drawing) {
    const kept = readNote(dataUrlBytes(await inline(inp.drawing)).bytes, "nanoodle");
    try { ({ code: start } = JSON.parse(kept)); Object.assign(art, JSON.parse(kept).art); } catch { /* said below */ }
    if (typeof start !== "string") throw new NanoodleError("the wired drawing holds no code to change. Wire the image of a Draw 2D step here, and any other picture into image", { code: "invalid-input" });
  }
  if (three && inp.mesh) {
    const [file] = await meshes([inp.mesh], ctx), kept = unpackGlb(file.bytes).json.asset?.extras?.nanoodle?.code;
    if (typeof kept === "string") start = kept; else { base = true; art.model = file.url; }
  }
  const images = await Promise.all(collectPorts(inp, EDIT_IMG_RE).map(async (url) => inline(await fitImage(url, ctx, "reference picture"))));
  let slot = 1;
  if (!three) for (const url of images) { while (Object.hasOwn(art, slot === 1 ? "image" : "image" + slot)) slot++; art[slot === 1 ? "image" : "image" + slot] = url; }
  const asked = jsNumber(n.fields.rounds), opts = llmOpts(n), sees = chatModelCan(ctx.catalog, model, "vision");
  if (isUnset(n.fields.reasoningEffort)) opts.reasoning_effort = CRAFT_EFFORT;
  const { live, hush } = liveOf(ctx), host = ctx.playGame ? { play: ctx.playGame, close() {} } : await openHost(ctx, NODE_TYPES[n.type].title, three);
  try {
    const looks = [...images];
    if (base) {
      const { words, look } = await surveyMeshes(host, art, ["model"], sees);
      about = "\n\nTHE WIRED MODEL\nbase() is a finished model. Put base() into your group, keep its size and place, and add to it. Do not build it again.\n" + words +
        '\nA new part whose how has on: "part name" follows that part of base(): { on: "head", at: [x, y, z] }. Its place is still given in the space of the whole model at rest. Clips can move the named parts of base() and your own. The clips it has stay.' +
        (look ? "\nThe last attached picture shows it from the front, from the side, and in its clips." : "");
      if (look) looks.push(look);
    }
    const keep = (code) => (three ? { nanoodle: base ? null : { code } } : undefined);
    const { code, result, stopped } = await craft({
      kind, brief: promptOf(n, inp), start, about, art, images: looks, pictures: images.length, sees, signal: ctx.signal, progress: say, live, play: host.play, extras: keep,
      rounds: asked == null ? CRAFT_ROUNDS : Math.max(start ? 1 : 0, Math.min(CRAFT_ROUNDS_MAX, Math.trunc(asked))),
      chat: (messages, other, onText) => ctx.chat(messages, other || model, other ? { temperature: 0, reasoning_effort: "none" } : opts, onText),
      patchling: ctx.patchling || (() => import("./patchling/index.js")),
    });
    const report = (craftFinished(result) ? "finished: every check holds\n" : "not finished\n") + craftReport(result, kind) + (stopped ? "\nstopped early: " + stopped : "");
    if (three) return { model: "data:model/gltf-binary;base64," + result.model, image: result.image, sheet: result.sheet, report };
    const used = Object.fromEntries(Object.entries(art).filter(([name]) => new RegExp(`\\b${name}\\b`).test(code)));
    const image = bytesToDataUrl(writeNote(dataUrlBytes(result.image).bytes, "nanoodle", JSON.stringify({ code, ...(Object.keys(used).length && { art: used }) })), "image/png");
    return { image, sheet: result.sheet, layout: JSON.stringify(result.layout), report };
  } finally { hush(); await host.close(); }
}

async function openHost(ctx, step = "game", three = false) {
  if (typeof document === "object" && document.body) return { play: framePlayer({ document, signal: ctx.signal }), close() {} };
  // The driver stays out of the classic browser bundle.
  if (!globalThis.process?.versions?.node) throw new NanoodleError(step + ": this page has no way to run what the model wrote", { code: "missing-tool" });
  return (await import("./game-host.mjs")).openGameHost({ signal: ctx.signal, step, three });
}

/** The model's own keys. Only an object has any: spreading text would send each character as a key. */
function modelOpts(n) {
  const opts = n.fields.modelOpts;
  return opts && typeof opts === "object" && !Array.isArray(opts) ? opts : {};
}

/** The size an image request sends: the node's, else 1024x1024 when it is blank or zero (isUnset), as the estimate prices it. */
function imageSize(n) { return isUnset(n.fields.size) ? "1024x1024" : n.fields.size; }

/** Per-call image extras: model knobs, LoRA, seed, AIR and shape. A shape in the knobs wins over the step's. */
function imgExtra(n, ctx) {
  const e = { ...imageModelOpts(n.fields.modelOpts), ...loraParams(n) };
  const seed = jsNumber(n.fields.seed);
  if (seed != null) e.seed = seed;
  Object.assign(e, airParams(n));
  const standard = ruleFor(ASPECT_RATIO_MODELS, mdl(n));
  if (!filledText(e.aspect_ratio) && (standard || listsAspectRatio(ctx?.catalog, mdl(n)))) {
    const shape = isUnset(n.fields.aspect) ? standard : String(n.fields.aspect);
    if (shape) e.aspect_ratio = shape;
  }
  return e;
}

/**
 * Video dims. Standard wire names by default; with a catalog, the chosen model's
 * declared param names win (aspect → aspect_ratio | orientation | resolution_ratio,
 * duration → duration | seconds, fps → fps | frames_per_second) and a blank aspect or
 * duration backfills from the catalog default — mirrors play's videoDimParams so
 * Sora/WAN-style models honour the chosen dims.
 */
function videoDims(n, ctx) {
  const out = {};
  const f = n.fields;
  const m = catItem(ctx && ctx.catalog, "video", f.model);
  const p = (m && m.supported_parameters && m.supported_parameters.parameters) || {};
  const aP = p.aspect_ratio || p.orientation || p.resolution_ratio;
  const aWire = p.aspect_ratio ? "aspect_ratio" : p.orientation ? "orientation" : p.resolution_ratio ? "resolution_ratio" : "aspect_ratio";
  const dP = p.duration || p.seconds;
  const dWire = p.duration ? "duration" : p.seconds ? "seconds" : "duration";
  // tvideo/ivideo soft-send aspect+duration (those nodes always show the knobs).
  // vedit/lipsync, resolution and fps never forward a leftover the model did not list.
  // Gallery: Omni v1 has duration+aspect only; leftover 720p/4k from v1.1 must not POST.
  // Matches play videoDimParams (pack.resolution / dimDefs) — including catalog-miss omit.
  const soft = n.type !== "vedit" && n.type !== "lipsync";
  // An empty, false or zero dim (isUnset: 0, "0", " ", …) is no setting: it backfills the
  // catalog default like a blank one, and never goes out. The estimate prices it the same way.
  let asp = f.aspect, dur = f.duration;
  if (isUnset(asp) && aP && !isUnset(aP.default)) asp = aP.default;
  if (isUnset(dur) && dP && !isUnset(dP.default)) dur = dP.default;
  if (p.resolution && !isUnset(f.resolution)) out.resolution = f.resolution;
  if ((aP || soft) && !isUnset(asp)) out[aWire] = asp;
  if ((dP || soft) && !isUnset(dur)) out[dWire] = dur;
  const fWire = frameRateKey(p);
  if (fWire && !isUnset(f.fps)) out[fWire] = f.fps;
  return out;
}

/* ---------- reference-image wire key + cap (mirrors play's modelAllowsRefs) ----------
   Video models disagree on the ref-array param name AND its size limit; sending the wrong
   key silently degrades to a plain video, sending too many can over-bill. Resolve the
   model's REAL key from the catalog and clamp to its declared max. */
function refMaxFor(model, pricing) {
  const id = String(model || "");
  if (/seedance/i.test(id)) return 9;
  if (/minimax-h3/i.test(id)) return 9; // upstream cap; the first 5 are included, 6-9 bill extra_reference_image each
  if (/gemini-omni-flash\/v1\.2/i.test(id)) return 6;
  if (/luma|ray/i.test(id)) return 4;
  const inc = pricing && +pricing.included_reference_images;
  if (inc > 0) return inc; // no family entry: the included count is the only number the catalog gives us
  return 4;
}

/**
 * {key, cap} for the model's reference-image param, or null when the model is KNOWN
 * not to take refs. Catalog-absent / no-catalog models honor authored wires under the
 * most common spelling (a wrong guess degrades the render, it never double-charges).
 */
function modelRefSpec(model, ctx) {
  const keys = ["reference_images", "reference_image_urls", "referenceImages"];
  const m = catItem(ctx && ctx.catalog, "video", model);
  if (!m) return { key: "reference_images", cap: refMaxFor(model) };
  const sp = m.supported_parameters || {}, pp = sp.parameters || sp;
  const modeOptions = pp.mode && pp.mode.options;
  const referenceMode = Array.isArray(modeOptions) && modeOptions.some((o) =>
    o && /^reference\b/i.test(String(o.value != null ? o.value : "")));
  const key = keys.find((k) => k in pp) ||
    (referenceMode || pricingAdvertisesRefs(m.pricing) ? "reference_images" : null);
  if (!key) return null; // known model with no ref-image param, reference mode, or ref pricing
  const d = pp[key];
  let cap = null;
  if (d && typeof d === "object") {
    const mx = d.max != null ? d.max : d.maxItems != null ? d.maxItems : d.max_items;
    if (mx != null && +mx > 0) cap = +mx;
  }
  return { key, cap: cap != null ? cap : refMaxFor(model, m.pricing) };
}

/**
 * Multi-view spec for a 3D model: {key, cap, min} or null. Catalog-driven
 * like modelRefSpec — Tripo's line declares `images` (array, 2–4, "use
 * instead of image_url", ordered front/left/back/right), Hyper3D declares
 * `image_urls` (1–5). No catalog entry or no declared array param → null:
 * for 3D we never guess a param name.
 */
function model3dViewSpec(model, ctx) {
  const m = catItem(ctx && ctx.catalog, "model3d", model);
  if (!m) return null;
  const sp = m.supported_parameters || {}, pp = sp.parameters || sp;
  const key = ["images", "image_urls"].find((k) => pp[k]?.type === "array");
  if (!key) return null;
  const d = pp[key];
  const cap = Number.isSafeInteger(d.maxItems) ? d.maxItems : 4;
  const min = Number.isSafeInteger(d.minItems) ? Math.max(1, d.minItems) : 2;
  return cap >= Math.max(2, min) ? { key, cap, min } : null;
}

/** Attach wired refs to video opts under the model's real key, clamped to its cap (twin of the app runtimes: say so, never silently discard). */
function applyRefs(opts, refs, n, ctx) {
  if (!refs.length) return;
  const spec = modelRefSpec(mdl(n), ctx);
  if (!spec?.key) return noteDropped(ctx, "reference image(s) ignored — this model doesn't support them");
  opts.refImages = refs.slice(0, spec.cap);
  opts.refKey = spec.key;
  if (refs.length > spec.cap) {
    noteDropped(ctx, "dropped " + (refs.length - spec.cap) + " reference image(s) over this model's limit of " + spec.cap);
  }
}

function videoSourceOpts(url) {
  return /^https?:/i.test(url) ? { videoUrl: url } : { videoDataUrl: url };
}

function audioSourceOpts(url) {
  return /^https?:/i.test(url) ? { audioUrl: url } : { audioDataUrl: url };
}

function chatMessages(n, prompt, imgs, audioPart) {
  const messages = [];
  if ((n.fields.system || "").trim()) messages.push({ role: "system", content: n.fields.system.trim() });
  messages.push(imgs.length || audioPart
    ? {
        role: "user",
        content: [
          { type: "text", text: prompt },
          ...imgs.map((url) => ({ type: "image_url", image_url: { url } })),
          ...(audioPart ? [audioPart] : []),
        ],
      }
    : { role: "user", content: prompt });
  return messages;
}

/** Most seconds of mono sound at 24 kHz that ride in one request beside a picture. */
const MAX_TRIM_SECONDS = 60;

/** The first part of a sound, just under the longest that the provider said this model takes. */
async function trimSound(url, cap, trim, ctx) {
  const seconds = Math.min(MAX_TRIM_SECONDS, Math.max(1, cap - 0.1));
  const shown = Math.round(seconds * 10) / 10;
  ctx.progress?.("trimming audio to " + Math.round(seconds) + "s…");
  let out;
  try { out = await trim(url, 0, seconds, 24000); }
  catch (e) {
    // a hosted song's CDN may refuse byte downloads (browser CORS) — surface the model's
    // cap and the way out instead of a bare "Failed to fetch"
    if (/^https?:/i.test(url)) {
      throw new NanoodleError("This avatar model accepts about " + Math.round(seconds) + "s of audio, but the source track can't be downloaded to trim (the provider's audio CDN blocks it). Shorten it at the source — e.g. set the Music node's length to " + Math.round(seconds) + "s or less — or use a Speech node (its audio can be trimmed).", { code: "download", url, cause: e });
    }
    throw e;
  }
  noteChanged(ctx, "audio-trimmed", `only the first ${shown} s of the audio were used: the provider takes at most ${cap} s for this model`
    + (seconds < cap - 0.1 ? `, and about ${MAX_TRIM_SECONDS} s fit into a request` : ""));
  return out;
}

/**
 * S1: shape a video-kind result (string URL, or {url, assets} when the runner
 * asked for companion assets) into the node's output map — primary port plus
 * any role ports the payload's labeled assets earn (matte / cutout / assets).
 */
function videoOut(result) {
  if (typeof result === "string") return { video: result };
  return { video: result.url, ...assetOutputs(result.assets, result.url, "video") };
}

// Article downloads keep same-origin paths to avoid tracking on import. Only
// resolve this narrow set of public samples when a run consumes the input.
function articleMedia(value) {
  return typeof value === "string" && /^examples\/field-notes\/media\/\d{2}-[a-z0-9-]+\.(?:wav|mp3|mp4|jpg|png|webp)$/.test(value)
    ? "https://nanoodle.com/" + value : value;
}

const STEPS = {
  "slice-3d": slice3d,
  "sprite-stack-render": renderSpriteStack,
  async text(n) { return { text: n.fields.text || "" }; },

  // An empty optional upload yields "", which consumers drop (collectPorts).
  async upload(n) { return { image: articleMedia(n.fields.image || "") }; },
  async aupload(n) { return { audio: articleMedia(n.fields.audio || "") }; },
  async vupload(n) { return { video: articleMedia(n.fields.video || "") }; },
  async mupload(n) { return { model: n.fields.model || "" }; },

  async choice(n) {
    const options = choiceOptions(n.fields), selected = String(n.fields.selected ?? "");
    return { text: options.includes(selected) ? selected : options[0] };
  },

  async join(n, inp) {
    const sep = (n.fields.sep != null ? n.fields.sep : " ").replace(/\\n/g, "\n");
    return { text: [inp.a, inp.b].filter((v) => v != null && v !== "").join(sep) };
  },

  // ---- local media (pure-JS first like the browser; ffmpeg soft fallback) ----

  async resize(n, inp, ctx) {
    const media = mediaOpts(ctx);
    return {
      image: await resizeCropImage(inp.image, n.fields.mode || "fit", n.fields.width, n.fields.height, media),
    };
  },

  async vframes(n, inp, ctx) {
    const media = mediaOpts(ctx);
    return extractVideoFrames(inp.video, {
      count: n.fields.frames,
      gap: n.fields.gap,
      dir: n.fields.dir || "end",
      stride: n.fields.stride,
      startSec: n.fields.startSec,
      endSec: n.fields.endSec,
      ...media,
      onProgress: ctx && ctx.progress,
    });
  },

  async composite(n, inp, ctx) {
    const urls = collectPorts(inp, EDIT_IMG_RE);
    const media = mediaOpts(ctx);
    return {
      image: await compositeImages(urls, {
        layout: n.fields.layout || "over",
        gap: jsNumber(n.fields.gap) ?? 0,
        background: n.fields.background || "transparent",
      }, media),
    };
  },

  async render3d(n, inp, ctx) {
    // Keep the headless driver and its module-relative assets out of the classic browser bundle.
    if (!globalThis.process?.versions?.node) throw new NanoodleError("render3d requires a Node.js executor with Chromium", { code: "missing-tool" });
    const { render3dMedia } = await import("./render3d.mjs");
    const media = mediaOpts(ctx);
    return render3dMedia(inp.model, n.fields || {}, { ...media, onProgress: ctx && ctx.progress });
  },

  async combine(n, inp, ctx) {
    // Browser wires vid1..; some docs/saves use clip1.. — accept both, ordered by port number
    // (not CLIP-then-VID, which reorders mixed graphs).
    const keys = Object.keys(inp)
      .filter((k) => CLIP_PORT_RE.test(k) || VID_PORT_RE.test(k))
      .sort((a, b) => portIdx(a) - portIdx(b) || a.localeCompare(b));
    // Repeating a take on a later port is an edit. Keep every wired clip.
    const clips = keys.map(k => inp[k]).filter(Boolean);
    const media = mediaOpts(ctx);
    return { video: await concatVideos(clips, dropsSeam(n.fields.dedup), { ...media, onProgress: ctx && ctx.progress }) };
  },

  async soundtrack(n, inp, ctx) {
    const loop = /^(true|1)$/i.test(String(n.fields.loop));
    const media = mediaOpts(ctx);
    return { video: await muxSoundtrack(inp.video, inp.audio, loop, { ...media, onProgress: ctx && ctx.progress }) };
  },

  async depthshift(n, inp, ctx) {
    const media = mediaOpts(ctx);
    const { frames, fps, shiftX, shiftY } = n.fields;
    const video = await depthShiftVideo(inp.image, inp.depth, { frames, fps, shiftX, shiftY },
      { ...media, onProgress: ctx && ctx.progress });
    return { video };
  },

  async trim(n, inp, ctx) {
    return { audio: await trimAudioToWav(inp.audio, n.fields.start, n.fields.length, 16000, mediaOpts(ctx)) };
  },

  async extractaudio(n, inp, ctx) {
    return { audio: await extractAudioToWav(inp.video, n.fields.start, n.fields.length, 16000, mediaOpts(ctx)) };
  },

  async llm(n, inp, ctx) {
    const prompt = promptOf(n, inp);
    const pictures = collectPorts(inp, IMG_PORT_RE).map((url) => ({ url, what: "wired image" }));
    // The chat input_audio part carries bytes, never a URL, so a hosted track is downloaded first.
    const audioPart = inp.audio
      ? audioInputPart(/^https?:/i.test(inp.audio) ? await ctx.fetchMedia(inp.audio) : inp.audio) : null;
    // JSON response_format on a non-structured_output model bills but returns empty — strip it
    const opts = llmOpts(n);
    if (opts.response_format && !chatModelCan(ctx.catalog, mdl(n), "structured_output")) delete opts.response_format;
    // A chat model reads whole documents, so here the text needs room of its own.
    const other = (audioPart?.input_audio.data.length ?? 0) + textLength(prompt) + textLength(n.fields.system);
    const text = await sendPictures(pictures, other, ctx,
      (imgs) => ctx.chat(chatMessages(n, prompt, imgs, audioPart), mdl(n), opts));
    return { text };
  },

  /**
   * A model builds a browser game, the host plays it, and the model repairs its page (game.mjs).
   * With a game wired in or kept in fields.game, the prompt is a change to make to it. A host brings ctx.playGame
   * and ctx.patchling when it cannot start Chromium or import modules, as in a downloaded app.
   */
  async game(n, inp, ctx) {
    const model = mdl(n), say = (message) => ctx.progress?.(message);
    const inline = async (url) => (isDataUrl(url) ? url : ctx.fetchMedia(url));
    // The game to change is wired in, or kept in the step: as a data URL, or as the text of a saved page.
    const start = inp.game || (filledText(n.fields.game) ? String(n.fields.game) : "");
    const page = /^\s*</.test(start) ? start : start && new TextDecoder().decode(dataUrlBytes(await inline(start)).bytes);
    const before = page ? unpackGame(page) : null;
    const images = await Promise.all(collectPorts(inp, EDIT_IMG_RE).map(async (url) => inline(await fitImage(url, ctx, "game picture"))));
    const art = { ...before?.art };
    // A change may bring new files. They must not take the names that the page already uses.
    let slot = 1;
    for (const url of images) { while (Object.hasOwn(art, slot === 1 ? "image" : "image" + slot)) slot++; art[slot === 1 ? "image" : "image" + slot] = url; }
    if (inp.audio) art.audio = await inline(inp.audio);
    const wired = await meshes(collectPorts(inp, MESH_PORT_RE), ctx);
    let place = 1;
    for (const { url } of wired) { while (Object.hasOwn(art, place === 1 ? "model" : "model" + place)) place++; art[place === 1 ? "model" : "model" + place] = url; }
    const films = await Promise.all(collectPorts(inp, VID_PORT_RE).map(inline)), size = films.reduce((sum, url) => sum + url.length * 0.75, 0);
    if (size > VIDEO_MAX) throw new NanoodleError(`the wired videos are too large (${Math.ceil(size / 1048576)} MB, 60 MB fit in a game). Trim them or make them smaller first`, { code: "body-too-large" });
    let reel = 1;
    for (const url of films) { while (Object.hasOwn(art, reel === 1 ? "video" : "video" + reel)) reel++; art[reel === 1 ? "video" : "video" + reel] = url; }
    const models = modelNames(art), sees = chatModelCan(ctx.catalog, model, "vision");
    const known = Object.hasOwn(GAME_BUILDERS, model) ? GAME_BUILDERS[model] : null;
    if (!known) say(`${model} is not on the list of models that finish a game on their own`);
    const asked = jsNumber(n.fields.rounds);
    const opts = llmOpts(n);
    if (known?.effort) opts.reasoning_effort ??= known.effort;
    const { live, hush } = liveOf(ctx), host = ctx.playGame ? { play: ctx.playGame, close() {} } : await openHost(ctx, "game", models.length > 0);
    try {
      if (films.length) say("looking at the videos…");
      const { videos, clips } = await surveyVideos(host, art, videoNames(art), ctx, sees);
      const three = models.length ? await surveyMeshes(host, art, models, sees) : null;
      const { html, result, stopped } = await buildGame({
        brief: promptOf(n, inp), start: before?.html, art, images, three, videos, clips, signal: ctx.signal, progress: say, live, play: host.play,
        rounds: asked == null ? GAME_ROUNDS : Math.max(before ? 1 : 0, Math.min(GAME_ROUNDS_MAX, Math.trunc(asked))),
        sees,
        chat: (messages, other, onText) => ctx.chat(messages, other || model, other ? { temperature: 0, reasoning_effort: "none" } : opts, onText),
        patchling: ctx.patchling || (() => import("./patchling/index.js")),
      });
      return {
        game: bytesToDataUrl(new TextEncoder().encode(gamePage(html, { art, videos })), "text/html"),
        image: result.basics.start || result.basics.title, map: result.map.picture, cast: result.cast.picture,
        report: (gameFinished(result) ? "finished: every check holds\n" : "not finished\n") + gameReport(result) + (stopped ? "\nstopped early: " + stopped : ""),
      };
    } finally { hush(); await host.close(); }
  },

  /** A model draws a picture or an animated sprite sheet as code, sees it, and improves it. */
  draw2d: (n, inp, ctx) => runCraft("draw2d", n, inp, ctx),

  /** A model builds an animated 3D model as code, or adds to a wired one, sees it, and improves it. */
  build3d: (n, inp, ctx) => runCraft("build3d", n, inp, ctx),

  async vision(n, inp, ctx) {
    const q = String(n.fields.q ?? "").trim() || "Describe this image.";
    const text = await sendPictures([{ url: inp.image, what: "image" }], textLength(q), ctx, ([url]) => ctx.chat([{
      role: "user",
      content: [{ type: "text", text: q }, { type: "image_url", image_url: { url } }],
    }], mdl(n), {}));
    return { text };
  },

  // ⚖️ Decide: one typed question to a NanoGPT decision model (twin of the editor/play node).
  // A closed yes/no gate throws a NanoodleError with code "decide-gate" — downstream skips, unbilled.
  async decide(n, inp, ctx) {
    const model = mdl(n);
    const lim = decideLimits(ctx.catalog, model);
    const fit = (u, maxDim, budget) => fitImageJpeg(u, maxDim, budget, mediaOpts(ctx));
    return decideRun(n.fields || {}, model, inp.text, collectPorts(inp, IMG_PORT_RE), lim, (body) => ctx.decide(body), fit,
      { stopOnFailure: ctx.paysPerCall === true });
  },

  async image(n, inp, ctx) {
    const prompt = promptOf(n, inp);
    let want = Math.max(1, wholeNumber(n.fields.variations, 1));
    // clamp to the model's real max output (catalog item present but silent → 1, the
    // conservative default; absent → unclamped) so we never bill for surplus images
    const catIt = catItem(ctx.catalog, "image", mdl(n));
    if (catIt) want = Math.min(want, (catIt.supported_parameters && catIt.supported_parameters.max_output_images) || 1);
    const urls = await ctx.image({ prompt, model: mdl(n), size: imageSize(n), extra: imgExtra(n, ctx), n: want, multi: true });
    const sel = Math.min(Math.max(0, wholeNumber(n.fields.sel, 0)), urls.length - 1);
    return { image: urls[sel], images: urls };
  },

  async edit(n, inp, ctx) {
    let imgs = collectPorts(inp, EDIT_IMG_RE);
    // cap to the model's max_input_images (item present but silent → 1; absent → no cap):
    // a baked graph can carry more refs than a later-swapped model composites
    const m = catItem(ctx.catalog, "image", mdl(n));
    if (m) {
      const mi = m.supported_parameters && m.supported_parameters.max_input_images;
      const cap = mi > 0 ? mi : 1;
      if (imgs.length > cap) {
        noteDropped(ctx, `dropped ${imgs.length - cap} image(s) over this model's limit of ${cap}`);
        imgs = imgs.slice(0, cap);
      }
    }
    const prompt = promptOf(n, inp);
    return multiOut(await sendPictures(imgs.map((url) => ({ url, what: "source image" })), 0, ctx, (urls) => {
      const src = urls.length > 1 ? urls : urls[0]; // array → multi-image composite; string → single edit
      return ctx.image({ prompt, model: mdl(n), size: imageSize(n), imageDataUrl: src, extra: imgExtra(n, ctx), multi: true, items: true });
    }));
  },

  async inpaint(n, inp, ctx) {
    const source = inp.image != null ? inp.image : n.fields.image;
    const rawMask = inp.mask != null ? inp.mask : n.fields.mask;
    const prompt = promptOf(n, inp);
    // Match play.html maskToSource: composite mask onto black at the source's pixel size.
    // ctx.maskToSource lets a browser host inject its canvas compositor (handles JPEG/WebP
    // sources the pure-PNG path can't, where ffmpeg isn't an option).
    const mask = await (ctx.maskToSource || maskToSource)(rawMask, source, mediaOpts(ctx));
    return multiOut(await ctx.image({ prompt, model: mdl(n), size: imageSize(n), imageDataUrl: source, maskDataUrl: mask, extra: imgExtra(n, ctx), multi: true, items: true }));
  },

  async tvideo(n, inp, ctx) {
    const prompt = promptOf(n, inp);
    const opts = { ...videoDims(n, ctx), lora: loraParams(n), extra: modelOpts(n), wantAssets: true };
    applyRefs(opts, collectPorts(inp, REF_PORT_RE), n, ctx);
    return videoOut(await ctx.video(mdl(n), prompt, opts, null));
  },

  async ivideo(n, inp, ctx) {
    const prompt = promptOf(n, inp);
    const opts = { ...videoDims(n, ctx), lora: loraParams(n), extra: modelOpts(n), wantAssets: true };
    const pictures = [{ url: inp.image, what: "source image" }, { url: inp.endframe || null, what: "end frame" }];
    return videoOut(await sendPictures(pictures, 0, ctx, ([image, end]) =>
      ctx.video(mdl(n), prompt, end ? { ...opts, last_image: end } : opts, image)));
  },

  async vedit(n, inp, ctx) {
    const prompt = promptOf(n, inp);
    const extra = { ...modelOpts(n) };
    const item = catItem(ctx && ctx.catalog, "video", n.fields.model);
    const sp = item?.supported_parameters || {};
    if (item && !(sp.parameters || sp).background_image) {
      delete extra.background_image;
      if (inp.background) noteDropped(ctx, "background image ignored — this model doesn't take one");
    } else if (inp.background) {
      if ((extra.output_format || "mp4") !== "mp4") throw new NanoodleError("Choose MP4 to use a background image.", { code: "invalid-setting" });
      if (!/^https:\/\/\S+$/i.test(inp.background)) throw new NanoodleError("Use the sample background or connect an image with a public HTTPS URL.", { code: "invalid-input" });
      extra.background_image = inp.background;
    }
    // A model the catalog KNOWS lacks the keyframes param never receives one —
    // neither the wire (below) nor a stored modelOpts copy from an earlier
    // keyframes model. Catalog miss: unknowable, the blob rides as authored.
    if (catItem(ctx && ctx.catalog, "video", n.fields.model) && !vEditTakesKeyframes(ctx && ctx.catalog, n.fields.model)) delete extra.keyframes;
    const opts = { ...videoSourceOpts(inp.video), ...videoDims(n, ctx), lora: loraParams(n), extra };
    applyRefs(opts, collectPorts(inp, REF_PORT_RE), n, ctx); // ref wires (seedance video-edit family) — same key/cap resolution as tvideo
    // Character image (image+video->video motion-control / replace models, e.g. Wan 2.2 Animate):
    // the wired still rides as imageDataUrl next to the driver video. A model the catalog says
    // takes no image was refused by checkRequirements; catalog miss → send.
    const character = { url: null, what: "character image" }, still = { url: null, what: "keyframe image" };
    if (inp.image) {
      if (vEditTakesImage(ctx && ctx.catalog, n.fields.model)) character.url = inp.image;
      else noteDropped(ctx, "character image ignored — this model would make a new video from it instead of editing the clip");
    }
    // Keyframe still (models whose catalog declares a `keyframes` array param — LTX-2.5
    // Shot Edit REQUIRES one): the wired still and the node's keyframeTime field become
    // keyframes:[{time, image_url}] on the request; client.video applies them after
    // modelOpts, so the wire wins over any stored copy. Gated on the catalog so a stale
    // wire left after a swap to a model without the param is never sent; catalog miss →
    // send (the wire was authored deliberately, same stance as the character still).
    if (inp.keyframe) {
      if (vEditTakesKeyframes(ctx && ctx.catalog, n.fields.model)) still.url = inp.keyframe;
      else noteDropped(ctx, "keyframe image ignored — this model doesn't take keyframes");
    }
    opts.wantAssets = true;
    const other = [inp.video, ...(opts.refImages ?? [])].reduce((sum, url) => sum + inlineLength(url), 0);
    return videoOut(await sendPictures([character, still], other, ctx, ([image, keyframe]) =>
      ctx.video(mdl(n), prompt, keyframe ? { ...opts, keyframes: [{ time: keyframeTimeOf(n), image_url: keyframe }] } : opts, image)));
  },

  async lipsync(n, inp, ctx) {
    // Portrait required only for image_to_video avatars. Preset-only talking avatars (audio→video,
    // catalog image_to_video false — e.g. HeyGen Avatar V) run from the preset + audio alone, and
    // checkRequirements refuses a wired image. Catalog miss / no catalog keeps the requirement.
    // Twin of play's built-in lipsync runner (nanoodle #733).
    const needsPortrait = avatarNeedsPortrait(ctx && ctx.catalog, n.fields.model);
    const prompt = promptOf(n, inp);
    // Avatar models cap audio length (LongCat = 30s) and the cap isn't reliably in the catalog,
    // so submit the audio as-is first (a remote song rides full-length as a url). If the model
    // REJECTS the submit (HTTP error — not yet charged) and names its real cap, trim to fit
    // (mono WAV) and retry ONCE. NEVER auto-retry after a post-submit job failure ("video failed:
    // …"): that path already reserved credits, and a second submit would double-charge.
    // ctx.trimAudio lets a browser host inject its Web Audio trimmer so the retry bytes match
    // its built-in runner exactly; default is the local-media trimmer (pure-JS WAV, ffmpeg).
    const trim = ctx.trimAudio || ((url, start, len, rate) => trimAudioToWav(url, start, len, rate, mediaOpts(ctx)));
    if (inp.image && !needsPortrait) noteDropped(ctx, "portrait image ignored — the catalog doesn't say this model animates one");

    // Inline sound and picture share one request. The picture gives way; the sound is never cut to
    // make it fit, because the video would end in the middle of a sentence and be paid for.
    const picture = needsPortrait ? inp.image : null;
    let portrait; // as it went out last
    const post = (sound) => ctx.video(mdl(n), prompt, { ...audioSourceOpts(sound), ...videoDims(n, ctx), extra: modelOpts(n) }, portrait);
    const submit = (sound, refused) => sendPictures([{ url: picture, what: "portrait image" }], inlineLength(sound), ctx, ([image]) => {
      portrait = image;
      return post(sound);
    }, refused);
    try {
      return { video: await submit(inp.audio, (cause) => soundTooLong(picture, mediaOpts(ctx), cause)) };
    } catch (e) {
      if (!submitRefused(e)) throw e; // it may have been accepted, or paid for: no second job
      const msg = e.message || "";
      const cap = AUDIO_CAP_RE.exec(msg);
      if (cap && AUDIO_DURATION_RE.test(msg)) {
        const sound = await trimSound(inp.audio, parseFloat(cap[1]), trim, ctx); // the model told us its real cap
        // The same picture again, unless this sound leaves less room for it than the first did.
        if (inlineLength(portrait) + inlineLength(sound) <= INLINE_IMAGE_BUDGET) return { video: await post(sound) };
        return { video: await submit(sound, () => e) };
      }
      if (TWO_VOICES_RE.test(msg)) {
        throw new NanoodleError("This avatar model needs two separate audio tracks (multi-speaker). Pick a single-speaker avatar model.", { code: "unsupported-model-input" });
      }
      throw e;
    }
  },

  async music(n, inp, ctx) {
    const text = promptOf(n, inp);
    return { audio: await ctx.audio(mdl(n), text, audioParams(n, ctx?.catalog)) };
  },

  async tts(n, inp, ctx) {
    const text = promptOf(n, inp);
    const { ignored } = speechLanguage(n.fields, ctx?.catalog);
    if (ignored && !Object.hasOwn(extraParams(n.fields), "language")) noteChanged(ctx, "setting-dropped", ignored);
    return { audio: await ctx.audio(mdl(n), text, audioParams(n, ctx?.catalog)) };
  },

  async remix(n, inp, ctx) {
    const text = promptOf(n, inp);
    const model = mdl(n);
    const params = audioParams(n, ctx?.catalog);
    const hosted = /^https?:/i.test(inp.audio);
    if (AUDIO_URL_MODELS.has(model.toLowerCase()) && (hosted || filledText(params.audio_url))) {
      // MiniMax Cover takes a hosted source in audio_url. Keep the manual
      // override used by saved graphs and avoid sending competing sources.
      if (!filledText(params.audio_url)) params.audio_url = inp.audio;
      delete params.audio;
    } else {
      // Leave the generic Remix/inline-audio transport unchanged.
      if (!hosted && inp.audio.length > MEDIA_INLINE_MAX) {
        throw new NanoodleError("source audio is too large to inline (~4 MB send limit) — use a shorter clip", { code: "body-too-large" });
      }
      params.audio = inp.audio;
    }
    return { audio: await ctx.audio(model, text, params) };
  },

  async transcribe(n, inp, ctx) {
    return { text: await ctx.transcribe(mdl(n), inp.audio, String(n.fields.language ?? "").trim() || "auto") };
  },

  // 🎧 Clean voice: hosted audio or video → voice-only audio. data:/blob: refused before any request.
  async cleanvoice(n, inp, ctx) {
    const model = String((n.fields && n.fields.model) || "").trim() || CLEANVOICE_DEFAULT_MODEL;
    return cleanVoiceRun(model, inp, n.fields, (m, extra) => ctx.audio(m, "", extra));
  },

  // 🧊 3D model: image and/or text → model asset via the video submit/poll API.
  // Mesh-processing models (e.g. Hyper3D Rigging) instead take an existing
  // model on the `model` wire and receive it as the `model_url` parameter.
  async model3d(n, inp, ctx) {
    const model = String((n.fields && n.fields.model) || "").trim() || MODEL3D_IMAGE_DEFAULT;
    const mods = model3dInputMods(ctx && ctx.catalog, model);
    const prompt = promptOf(n, inp);
    const image = mods.image ? (inp.image || n.fields.image || "") : "";
    const mesh = mods.mesh ? (inp.model || "") : "";
    if (inp.model && !mods.mesh) {
      noteDropped(ctx, "This model generates from scratch — the model wire stays, but this run ignores it.");
    }
    if (prompt && !mods.text && ctx && ctx.progress) {
      ctx.progress("This model takes an image only — the prompt stays, but this run ignores it.");
    }
    const extra = { ...modelOpts(n) };
    if (mesh) extra.model_url = mesh; // the wire wins over a static modelOpts copy
    // Multi-view (Edge Styles S4): image2… wires are ordered views for the
    // models whose catalog declares an images/image_urls array. The array
    // REPLACES the single image (the catalog's own "use instead of"
    // wording; verified live on tripo3d/v2.5). Below the declared minimum
    // or on a single-image model the extra wires are ignored, with a note.
    let pictures = [{ url: image || null, what: "source image" }], viewKey = null;
    const views = collectPorts(inp, EDIT_IMG_RE);
    if (!mesh && mods.image && views.length > 1) {
      const spec = model3dViewSpec(model, ctx);
      if (spec && views.length >= spec.min) {
        // Do not mix wired views with a stale input saved under another model.
        for (const key of ["images", "image_urls", "imageDataUrl", "image_url"]) delete extra[key];
        viewKey = spec.key;
        pictures = views.slice(0, spec.cap).map((url) => ({ url, what: "view image" }));
        if (views.length > spec.cap) {
          noteDropped(ctx, "dropped " + (views.length - spec.cap) + " view image(s) over this model's limit of " + spec.cap);
        }
      } else {
        noteDropped(ctx, spec
          ? "this model needs at least " + spec.min + " views for multi-view — using the first image only"
          : "extra view image(s) ignored — this model takes a single image");
      }
    }
    const result = await sendPictures(pictures, inlineLength(mesh), ctx, (urls) => ctx.video(model, mods.text ? prompt : "", {
      extra: viewKey ? { ...extra, [viewKey]: urls } : extra,
      mediaKind: "model3d",
      wantAssets: true,
    }, viewKey ? null : urls[0]));
    if (typeof result === "string") return { model: result };
    return { model: result.url, ...assetOutputs(result.assets, result.url, "model3d") };
  },

  // 🔌 Custom endpoint: POST to the graph's own URL. ctx.fetch so tests can point it at a mock.
  async endpoint(n, inp, ctx) {
    return runEndpoint(n, inp, ctx ?? {});
  },
};

/**
 * Per-node executors. Each: async run(node, inp, ctx) → out map keyed by output port name.
 * `node.fields` already carries wired field overrides + user inputs + settings.
 * ctx = { chat, image, video, audio, transcribe, progress } (cost/poll wired by the engine).
 * Every runner checks its requirements first, so callers that drive one directly are covered too.
 */
const RUNNERS = Object.fromEntries(Object.entries(STEPS).map(([type, run]) => [type, async (n, inp = {}, ctx) => {
  checkRequirements(type, n, { ports: deliveredPorts(inp), catalog: ctx?.catalog });
  if (NODE_TYPES[type].network || type === "endpoint") return run(n, inp, ctx);
  try {
    return await run(n, inp, ctx);
  } catch (e) {
    // The media readers throw plain errors about files they cannot read.
    if (ctx?.signal?.aborted || (e instanceof NanoodleError && typeof e.code === "string")) throw e;
    throw new NanoodleError(e?.message ?? String(e), { code: "media-failed", cause: e });
  }
}]));

/**
 * Does this video-edit model take a wired keyframe still? True when its catalog entry
 * declares a `keyframes` array param (LTX-2.5 Shot Edit — the param is REQUIRED there:
 * 1–10 {time, image_url} objects, one per edited frame). Catalog miss → true (the
 * long-standing stance for wired media on this node: the wire was authored deliberately).
 */
function vEditTakesKeyframes(catalog, model) {
  const m = catItem(catalog, "video", model);
  if (!m) return true;
  const sp = m.supported_parameters || {};
  const pp = sp.parameters || sp;
  const kf = pp.keyframes;
  return !!(kf && kf.type === "array");
}

/** The node's keyframe timestamp in seconds (fields.keyframeTime; default 0). */
function keyframeTimeOf(n) {
  const t = Number(n && n.fields && n.fields.keyframeTime);
  return Number.isFinite(t) && t > 0 ? t : 0;
}

__x.RUNNERS = RUNNERS; __x.vEditTakesKeyframes = vEditTakesKeyframes; __x.keyframeTimeOf = keyframeTimeOf;
});
__def("model-rules.mjs", function (__x, __req) {
/**
 * What single models need that no catalog says. Data only: how it is used is in the module named
 * at each table. The Python and Rust executors carry the same tables under the same names; keep
 * the order, so they can be compared line by line. (Prompt lengths: prompt-caps.mjs.)
 */

/**
 * The row of a table for a word out of a graph. "constructor" and "__proto__" are words too, and
 * looked up directly they would find what every object inherits.
 */
function ruleFor(table, word) {
  return Object.hasOwn(table, word) ? table[word] : undefined;
}

/* ---- chat (client.mjs) ---- */

/** Chat models without sampling or thinking controls: temperature and reasoning_effort are left out. */
const FIXED_SAMPLING_MODELS = new Set(["google/gemini-4-carbon"]);

/* ---- games (nodes.mjs, game.mjs) ---- */

/** Repairs a Game step asks for at most, when the step sets none. It stops as soon as every check holds. */
const GAME_ROUNDS = 3;

/** Draw 2D and Build 3D look at their own work and improve it at most this often, when the step sets no number. */
const CRAFT_ROUNDS = 2;
/** Their reasoning effort when the step sets none. More made our four test pieces six times as expensive and only a little richer. */
const CRAFT_EFFORT = "low";
/**
 * Models that build a whole game on their own: they plan the map, draw and animate the characters,
 * write the rules, and prove by playing that the game can be won. No catalog says so. A model gets
 * a row by doing it: `node scripts/mark-game-builders.mjs <model>` (it spends money) builds the
 * test games and prints the row. `games` counts the finished ones and `repairs` is the most that
 * one of them took. `effort` is the reasoning effort of the test, sent when the step has none: at
 * their own default some models think until the reply has no room left for a game.
 * Not marked, tested 2026-12-25: Claude Opus 5.6 and 5.5 finished one game of two each. Opus 5.6
 * sends nothing while it thinks. NanoGPT gives up on a silent attempt after about 6 minutes and
 * makes two. A small game, then a second Game step that adds one part, came through.
 * Any other chat model may be used. The step then says that nobody has seen it finish a game.
 */
const GAME_BUILDERS = {
  "moonshotai/kimi-k3.1-pro": { games: 2, repairs: 1 },
  "google/gemini-4-helium": { games: 2, repairs: 2 },
  "openai/gpt-6.3-astra": { games: 2, repairs: 1 },
};

/* ---- images (nodes.mjs, requirements.mjs) ---- */

/**
 * Image models that take their shape as aspect_ratio beside the size, also when no catalog says so →
 * the shape sent when the step has none. For the others see listsAspectRatio (catalog.mjs): a leftover
 * fields.aspect must not go to a model that is not known to take it.
 */
const ASPECT_RATIO_MODELS = { "bria/fibo-generate-1.5/text-to-image": "1:1" };

/**
 * Edit models that demand a FIXED, ORDERED set of input images. Nothing in the live catalog
 * declares a minimum — a full 215-model scan (2026-07-31) found no min_items/min_input_images
 * field, only free text — so the roles live here. The order IS the slot order: role 1 = the
 * `image` port, role 2 = `image2`, … (flux vto auto-detects the wearer either way, but a
 * garment-first send drifts the identity toward the garment photo's model).
 */
const IMG_INPUT_ROLES = {
  "flux-pro/v1/vto": ["person", "garment"],
};

/* ---- LoRA (lora.mjs) ---- */

/** Words that must all be in a model id → the way it takes LoRAs, null for none. The first row that fits decides. */
const LORA_FAMILIES = [
  [["spicy"], null],
  [["p-h3-image"], "ph3"],
  [["p-image"], "pimage"],
  [["klein"], "flux2klein"],
  [["flux-2"], "flux2dev"],
  [["z-image"], "zimage"],
  [["ltx"], "ltx"],
  [["minimax-h3"], "h3"],
  [["anima", "lora"], "anima"],
  [["qwen-image-2.1", "lora"], "qwen21"],
  [["lora", "krea"], "krea"],
  [["lora"], "flux"],
];
/** Families that take several, as lora_url_1, lora_scale_1, … The others take one. */
const LORA_SLOTS = { flux2dev: 4, flux2klein: 3, zimage: 3, ltx: 3, krea: 3, h3: 3, anima: 3, qwen21: 3, ph3: 3 };
/**
 * A video model of a known family takes LoRAs. An image model must also be one of these: some of a
 * family's edit and base models refuse the parameters.
 */
const IMAGE_LORA_RE = /flux-2-klein|flux-3\/klein\/(?:base\/)?text-to-image|minimax-h3\/(?:text-to-image|image-edit)|p-h3-image|(?:^|[-/])lora(?:$|[-/])/i;
const IMAGE_NO_LORA_RE = /inpaint/i;

/* ---- AIR ids: custom-civitai, and catalog models named by their AIR (air.mjs) ---- */

const CUSTOM_AIR_MODEL = "custom-civitai";
const AIR_MODEL_RE = /^(?:persona|civitai|runware):/i;
/**
 * FLUX-family models are guidance-distilled (CFG=1), so a negative prompt has no effect and is left
 * out: 100/101 FLUX.1, 103/104 depth and canny, 106 kontext, 107 krea, 111 SRPO, 160 Flex.1,
 * 400 FLUX.2 and klein.
 */
const AIR_NO_NEGATIVE_RE = /^runware:(?:100|101|103|104|106|107|111|160|400)@/i;

/* ---- audio (client.mjs, audio-params.mjs, nodes.mjs) ---- */

/** Native music endpoints take the text as prompt; lyrics stay separate. */
const AUDIO_PROMPT_MODEL_RE = /(?:^|\/)(?:prompt-to-song|generate-bgm)$|(?:^|\/)mureka-ai\/[^/]+\/generate-song$|^minimax\/music-3$/i;
/** Yue2 takes it as style, beside lyrics (and audio for music-to-music). */
const AUDIO_STYLE_MODEL_RE = /yue2-3b\/(?:text|music)-to-music$/i;
/** Keys that order more than one track. The steps keep one, so none is ever sent. */
const SONG_COUNT_RE = /^n$|^number_of_songs$|generation_count|num_?songs|song_?count/i;
/** Covers a hosted source given as audio_url; other remix models take it as audio. */
const AUDIO_URL_MODELS = new Set(["minimax/music-cover"]);

__x.ruleFor = ruleFor; __x.FIXED_SAMPLING_MODELS = FIXED_SAMPLING_MODELS; __x.GAME_ROUNDS = GAME_ROUNDS; __x.CRAFT_ROUNDS = CRAFT_ROUNDS; __x.CRAFT_EFFORT = CRAFT_EFFORT; __x.GAME_BUILDERS = GAME_BUILDERS; __x.ASPECT_RATIO_MODELS = ASPECT_RATIO_MODELS; __x.IMG_INPUT_ROLES = IMG_INPUT_ROLES; __x.LORA_FAMILIES = LORA_FAMILIES; __x.LORA_SLOTS = LORA_SLOTS; __x.IMAGE_LORA_RE = IMAGE_LORA_RE; __x.IMAGE_NO_LORA_RE = IMAGE_NO_LORA_RE; __x.CUSTOM_AIR_MODEL = CUSTOM_AIR_MODEL; __x.AIR_MODEL_RE = AIR_MODEL_RE; __x.AIR_NO_NEGATIVE_RE = AIR_NO_NEGATIVE_RE; __x.AUDIO_PROMPT_MODEL_RE = AUDIO_PROMPT_MODEL_RE; __x.AUDIO_STYLE_MODEL_RE = AUDIO_STYLE_MODEL_RE; __x.SONG_COUNT_RE = SONG_COUNT_RE; __x.AUDIO_URL_MODELS = AUDIO_URL_MODELS;
});
__def("live-panel.mjs", function (__x, __req) {
/**
 * Shows in a web page how a step is coming along in which a model writes code: the stage, a bar with
 * the time so far and the usual time, the code as it grows, and what a playtest sees. The editor and the
 * app player both use it. A model wrote the code and the names of the plays, so they go in as text only.
 */
const { liveFraction } = __req("live.mjs");

const STYLE = `.nn-live{display:grid;gap:.5em;font-size:.8rem;line-height:1.4;text-align:left;--nn-soft:color-mix(in srgb,currentColor 16%,transparent);--nn-ink:var(--accent,#7c8cff)}
.nn-live>*{min-width:0;margin:0}.nn-live [hidden]{display:none!important}
.nn-live-head{display:flex;gap:.6em;align-items:baseline;justify-content:space-between}.nn-live-head b{font-weight:600;overflow-wrap:anywhere}
.nn-live-clock{font-variant-numeric:tabular-nums;white-space:nowrap}
.nn-live-bar{height:.5em;border-radius:1em;background:var(--nn-soft);overflow:hidden}.nn-live-bar i{display:block;height:100%;width:0;border-radius:inherit;background:var(--nn-ink);transition:width 1s linear}
.nn-live-steps{display:flex;gap:.3em .9em;flex-wrap:wrap;padding:0;list-style:none;opacity:.6}.nn-live-steps li::before{content:"○ "}.nn-live-steps li[data-at=done]::before{content:"✓ "}.nn-live-steps li[data-at=now]{font-weight:600}.nn-live-steps li[data-at=now]::before{content:"● ";color:var(--nn-ink)}
.nn-live-text{height:9.8em;overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end;padding:.5em .6em;border-radius:.5em;background:var(--nn-soft);font:.68rem/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre;direction:ltr}
.nn-live-pics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.4em;padding:0;list-style:none}.nn-live-pics img{display:block;width:100%;aspect-ratio:16/9;object-fit:contain;border-radius:.35em;background:#0006}.nn-live-pics span{display:block;font-size:.65rem;opacity:.7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nn-live-pics[data-wide]{grid-template-columns:minmax(0,1fr)}.nn-live-pics[data-wide] img{aspect-ratio:auto;max-height:16em}
.nn-live-note{opacity:.7}
@media (prefers-reduced-motion:reduce){.nn-live-bar i{transition:none}}`;

const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/** What a step is doing, in one line. t translates a text that may hold {places}. */
function liveLine(info, type, t = (text) => text) {
  const game = type === "game", { stage, round, rounds, passed, checks, lines, thinking } = info;
  const put = (text, values = {}) => t(text).replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all);
  const doing = stage === "look" ? put(game ? "Playing the game to test it" : "Looking at the result")
    : stage === "again" ? put(game ? "Playing it again" : "Looking at it again")
    : stage === "change" ? put("Making the change")
    : stage === "repair" ? put(game ? "Repair {n} of {m}" : "Improvement {n} of {m}", { n: round, m: rounds }) + (checks ? " · " + put("{n} of {m} checks hold", { n: passed, m: checks }) : "")
    : lines ? put("Writing the code") : put("Planning");
  return doing + (lines ? " · " + put("{n} lines", { n: lines }) : thinking ? " · " + put("{n} words of thought", { n: thinking }) : "");
}

/** → { update(info), close() }. host: an empty element. It keeps its own time until it is closed or taken out of the page. */
function livePanel(host, { type = "game", t = (text) => text, since = Date.now() } = {}) {
  const doc = host.ownerDocument, view = doc.defaultView, make = (tag, name, text) => { const el = doc.createElement(tag); if (name) el.className = name; if (text) el.textContent = text; return el; };
  if (!doc.getElementById("nn-live-style")) { const style = make("style"); style.id = "nn-live-style"; style.textContent = STYLE; doc.head.append(style); }
  const box = make("div", "nn-live"), head = make("div", "nn-live-head"), title = make("b"), time = make("span", "nn-live-clock"), bar = make("div", "nn-live-bar"), fill = make("i");
  const steps = make("ol", "nn-live-steps"), text = make("pre", "nn-live-text"), pics = make("ul", "nn-live-pics"), note = make("p", "nn-live-note");
  const names = { write: t("Write"), look: t("Test"), repair: t("Improve") }, stops = {};
  for (const key in names) steps.append(stops[key] = make("li", "", names[key]));
  bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-label", t("Progress")); bar.append(fill); text.setAttribute("aria-hidden", "true"); text.hidden = pics.hidden = true;
  title.setAttribute("aria-live", "polite"); if (type !== "game") pics.dataset.wide = ""; head.append(title, time); box.append(head, bar, steps, text, pics, note); host.replaceChildren(box);
  let now = { stage: "write" }, began = Date.now(), high = 0, fresh = false;
  function tick() {
    if (!box.isConnected) return close();
    const passed = Date.now() - since, [from, to] = now.usual || [];
    high = Math.max(high, liveFraction(now, Date.now() - began)); fill.style.width = (high * 100).toFixed(1) + "%"; bar.setAttribute("aria-valuenow", Math.round(high * 100));
    time.textContent = clock(passed);
    note.textContent = (to && passed > to * 1000 ? t("This one takes longer than usual.") : to ? t("Usually {n} to {m} minutes.").replace("{n}", Math.max(1, Math.round(from / 60))).replace("{m}", Math.ceil(to / 60)) : "") + " " + t("Keep this page open.");
  }
  function update(info) {
    if (info.stage !== now.stage || info.round !== now.round) { began = Date.now(); fresh = info.stage === "look" || info.stage === "again"; if (fresh) text.hidden = true; else text.textContent = ""; }
    now = info;
    const line = liveLine({ ...info, lines: 0, thinking: 0 }, type, t), whole = liveLine(info, type, t);
    if (title.dataset.line !== line) { title.dataset.line = line; title.setAttribute("aria-live", "polite"); } else title.setAttribute("aria-live", "off"); // read the stages out, not each line
    title.textContent = whole;
    const order = ["write", "look", "repair"], at = order.indexOf({ change: "write", again: "repair" }[info.stage] || info.stage);
    order.forEach((key, i) => { stops[key].dataset.at = i < at ? "done" : i === at ? "now" : "next"; });
    if (info.code) { text.hidden = false; text.textContent = info.code; }
    if (/^data:image\/(?:jpeg|png);base64,/.test(info.picture || "")) {
      if (fresh) { pics.replaceChildren(); fresh = false; }
      const item = make("li"), image = make("img"); image.src = info.picture; image.alt = String(info.label || ""); item.append(image); if (type === "game") item.append(make("span", "", String(info.label || "")));
      pics.append(item); pics.hidden = false;
    }
    tick();
  }
  const timer = view.setInterval(tick, 1000), close = () => view.clearInterval(timer);
  return { update, close };
}

__x.liveLine = liveLine; __x.livePanel = livePanel;
});
__def("craft-view.mjs", function (__x, __req) {
/**
 * Shows the results of Draw 2D and Build 3D moving, in the editor and the app player: a sprite sheet or a
 * 3D model, with a list of its clips. All 3D stages share one WebGL canvas, because a page may only have a few.
 */
const { stageKit } = __req("stage-kit.mjs");

const mounted = new WeakMap();
let shared;

/** Draws on a canvas inside host while it is on the screen. draw(ctx, w, h, clip, seconds) */
function stage(host, { clips, label, words = {}, size, draw, turnable }) {
  mounted.get(host)?.close();
  const doc = host.ownerDocument, view = doc.defaultView, canvas = doc.createElement("canvas"), ctx = canvas.getContext("2d");
  const still = view.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", label);
  canvas.style.cssText = `display:block;width:100%;height:100%;object-fit:contain;touch-action:none;${turnable ? "cursor:grab" : ""}`;
  const box = doc.createElement("div"), bar = doc.createElement("div"), pick = doc.createElement("select"), button = doc.createElement("button");
  box.style.cssText = "position:relative;width:100%;height:100%"; bar.style.cssText = "position:absolute;left:8px;bottom:8px;display:flex;gap:6px;max-width:calc(100% - 16px)";
  pick.setAttribute("aria-label", words.clip || "animation");
  pick.style.cssText = "min-width:0;max-width:100%;width:auto"; pick.dataset.noI18n = "";
  for (const { name } of clips) { const option = doc.createElement("option"); option.value = option.textContent = name; pick.append(option); }
  button.type = "button";
  bar.append(button, pick);
  box.append(canvas);
  if (clips.length) box.append(bar);
  host.replaceChildren(box);
  let playing = !still && clips.length > 0, at = 0, last = 0, frame = 0, seen = true, closed = false, away = 0;
  const say = () => { button.textContent = playing ? "⏸" : "▶"; button.setAttribute("aria-label", playing ? words.pause || "pause" : words.play || "play"); };
  const paint = (now) => {
    frame = 0;
    if (closed) return;
    // A page may take its cards out and put them back. After two seconds only coming into view wakes this one.
    if (!host.isConnected) return void (++away < 120 && again());
    away = 0;
    if (playing) at += Math.min(.1, (now - (last || now)) / 1000);
    last = now;
    const [w, h] = size(canvas);
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.clearRect(0, 0, w, h);
    draw(ctx, w, h, clips.find((c) => c.name === pick.value) || null, at);
    if (playing && seen) again();
  };
  const again = () => { if (!frame && !closed) frame = view.requestAnimationFrame(paint); };
  const watch = view.IntersectionObserver ? new view.IntersectionObserver((all) => { seen = all.at(-1).isIntersecting; last = 0; if (seen) again(); }) : null;
  const resize = view.ResizeObserver ? new view.ResizeObserver(again) : null;
  function close() { closed = true; if (frame) view.cancelAnimationFrame(frame); watch?.disconnect(); resize?.disconnect(); if (mounted.get(host) === handle) mounted.delete(host); }
  const handle = { close, destroy: close, again };
  // The card moves when someone drags it. These controls are not a handle for that.
  for (const el of [bar, ...(turnable ? [canvas] : [])]) el.addEventListener("pointerdown", (e) => e.stopPropagation());
  pick.addEventListener("change", () => { at = 0; last = 0; again(); });
  button.addEventListener("click", () => { playing = !playing; last = 0; say(); again(); });
  if (turnable) turnable(canvas, again);
  say(); watch?.observe(host); resize?.observe(host); mounted.set(host, handle); again();
  return handle;
}

/** A clip that plays once rests for a moment before it starts again. */
const phase = (clip, seconds) => { const rest = clip.loop === false ? .6 : 0, t = seconds % (clip.seconds + rest); return Math.min(t, clip.seconds * .999); };

/** A GLB file that can be turned with the pointer. → { close, clips } */
function modelStage(host, glb, { label = "3D model", words } = {}) {
  const view = host.ownerDocument.defaultView;
  if (!view.kit3d) stageKit();
  const kit = view.kit3d, model = kit.model(glb);
  shared ??= kit.view(16, 16);
  const lo = [...model.min], hi = [...model.max];
  for (const c of model.clips.slice(0, 12)) for (const t of [.25, .5, .75]) { const b = kit.bounds(model, { clip: c.name, time: t * c.seconds }); for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], b.min[i]); hi[i] = Math.max(hi[i], b.max[i]); } }
  const middle = lo.map((v, i) => (v + hi[i]) / 2), reach = Math.hypot(...hi.map((v, i) => v - lo[i])) / 2 || 1, b = kit.build;
  const floor = kit.make(b.tube(reach * 1.05, reach * 1.05, reach * .02, { color: "#8792a5", rough: 1 }, { at: [0, -reach * .0105, 0], detail: 64 }));
  let turn = .6, lift = .25, away = 1;
  const handle = stage(host, {
    label, words, clips: model.clips,
    size: (canvas) => { const r = canvas.getBoundingClientRect(), dense = Math.min(2, view.devicePixelRatio || 1); return [Math.max(64, Math.min(1400, Math.round(canvas.clientWidth * dense || r.width))), Math.max(64, Math.min(1400, Math.round(canvas.clientHeight * dense || r.height)))]; },
    draw(ctx, w, h, clip, at) {
      if (shared.canvas.width !== w || shared.canvas.height !== h) { shared.canvas.width = w; shared.canvas.height = h; }
      const far = reach / Math.sin(15 * Math.PI / 180) * Math.max(1, h / w) * .92 * away;
      shared.draw({ eye: [middle[0] + far * Math.sin(turn) * Math.cos(lift), middle[1] + far * Math.sin(lift), middle[2] + far * Math.cos(turn) * Math.cos(lift)], look: middle, fov: 30, near: far / 100, far: far * 4, sky: ["#dfe7f2", "#b9c3d3"], shadowSize: reach * 1.3,
        sun: { from: [Math.sin(turn + .7) * 5, 7, Math.cos(turn + .7) * 5] }, things: [{ model, ...(clip && { clip: clip.name, time: phase(clip, at) }) }, { model: floor, at: [middle[0], model.min[1], middle[2]] }] });
      ctx.drawImage(shared.canvas, 0, 0);
    },
    turnable(canvas, again) {
      const held = new Map(); let gap = 0;
      canvas.addEventListener("pointerdown", (e) => { held.set(e.pointerId, e); gap = 0; canvas.setPointerCapture?.(e.pointerId); });
      canvas.addEventListener("pointermove", (e) => {
        const was = held.get(e.pointerId); if (!was) return; held.set(e.pointerId, e);
        if (held.size === 1) { turn -= (e.clientX - was.clientX) * .01; lift = Math.max(-.3, Math.min(1.5, lift + (e.clientY - was.clientY) * .01)); }
        else { const [p, q] = [...held.values()], now = Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY); if (gap) away = Math.max(.25, Math.min(3, away * gap / now)); gap = now; }
        again();
      });
      for (const end of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(end, (e) => { held.delete(e.pointerId); gap = 0; });
      canvas.addEventListener("wheel", (e) => { e.preventDefault(); e.stopPropagation(); away = Math.max(.25, Math.min(3, away * Math.exp(e.deltaY * .001))); again(); }, { passive: false });
    },
  });
  // Its pictures arrive a moment later than its shape.
  for (const part of model.parts) if (part.look.picture && !part.look.picture.complete) part.look.picture.addEventListener("load", handle.again, { once: true });
  return { ...handle, clips: model.clips.map((c) => c.name) };
}

/** A sprite sheet, clip by clip. layout: { cell: [w, h], clips: { name: { row, frames, seconds, loop } } } */
function sheetStage(host, sheet, layout, { label = "drawing", words } = {}) {
  const image = new (host.ownerDocument.defaultView.Image)(), [cw, ch] = layout.cell;
  const clips = Object.entries(layout.clips).map(([name, c]) => ({ name, ...c }));
  const handle = stage(host, { label, words, clips, size: () => [cw, ch], draw(ctx, w, h, clip, at) {
    if (!clip || !image.complete || !image.naturalWidth) return;
    ctx.drawImage(image, Math.floor(phase(clip, at) / clip.seconds * clip.frames) * cw, clip.row * ch, cw, ch, 0, 0, cw, ch);
  } });
  image.addEventListener("load", handle.again, { once: true });
  image.src = sheet;
  return { ...handle, clips: clips.map((c) => c.name) };
}

__x.modelStage = modelStage; __x.sheetStage = sheetStage;
});
__def("catalog.mjs", function (__x, __req) {
/**
 * Opt-in model catalog (replace-prep: catalog gates behave like play RUNTIME_JS).
 *
 * Data-only: pass `{ catalog: { chat, image, video, audio, model3d } }` to Workflow with
 * the raw arrays the NanoGPT public catalog endpoints return (/api/v1/models,
 * /api/v1/image-models, …) — the library never fetches them itself. Every gate
 * is permissive: no catalog, or a model absent from it, changes nothing, so
 * authored graphs keep their behavior offline. A KNOWN-incapable model has the
 * gated knob stripped (mirrors play's chatModelCan / rawCatItem). Wired media it
 * cannot take is refused before paying when the step is about it, else left out
 * with a warning.
 */

function catItem(catalog, kind, id) {
  const wanted = String(id ?? "").trim();
  if (!catalog || !wanted) return null;
  const raw = catalog[kind];
  return (Array.isArray(raw) && raw.find((m) => m && m.id === wanted)) || null;
}

/** A node's model id, trimmed and otherwise verbatim. */
function modelId(node) {
  return String(node.fields?.model ?? "").trim();
}

/**
 * True when a video model's PRICING block prices reference images even though its
 * supported_parameters never names the param (minimax-h3 ships that way). A billing
 * line for refs is the catalog stating the model takes them, so the ref gates accept
 * it as evidence; models with neither the param nor the pricing stay "no refs",
 * because an ignored-but-sent ref array is still charged.
 *
 * Also true for a billed `reference_to_video` MODE under per_second_by_mode or
 * per_second_by_mode_and_resolution (Gemini Omni Flash v1 / v1.1) — same class of
 * evidence as extra_reference_image. Exact key only; kling-o1's
 * reference_to_video_image / _video stay on the mode gate (different shape).
 */
function pricingAdvertisesRefs(pricing) {
  if (!pricing) return false;
  if (pricing.included_reference_images != null || pricing.extra_reference_image != null) return true;
  const mm = pricing.per_second_by_mode || pricing.per_second_by_mode_and_resolution;
  return !!(mm && mm.reference_to_video != null);
}

/**
 * Does this image model take a shape as aspect_ratio beside its size? True when its row lists two or
 * more ratios and they are not just its sizes over again: then `size` carries the shape already
 * (FIBO Edit 1.5). A blank entry stands for "not set".
 */
function listsAspectRatio(catalog, model) {
  const { aspect_ratio: listed, resolutions } = catItem(catalog, "image", model)?.supported_parameters || {};
  const ratios = Array.isArray(listed) ? listed.filter((r) => typeof r === "string" && r !== "") : [];
  return ratios.length > 1 && !(Array.isArray(resolutions) && ratios.every((r) => resolutions.includes(r)));
}

/** The key under which a video model lists its frame rate, or null. `params`: supported_parameters.parameters. */
function frameRateKey(params) {
  return params?.fps ? "fps" : params?.frames_per_second ? "frames_per_second" : null;
}

/** Permissive capability probe: false only when the catalog lists the model's capabilities without the flag. */
function chatModelCan(catalog, model, flag) {
  const capabilities = catItem(catalog, "chat", model)?.capabilities;
  return !capabilities || !!capabilities[flag];
}

// Image→3D (Tripo) takes a photo only. Hunyuan Rapid takes text and an optional image.
// Mesh processors can be run offline from a saved graph without fetching the model list.
const MODEL3D_IMAGE_DEFAULT = "tripo3d/v2.5";
const MODEL3D_TEXT_DEFAULT = "wavespeed-ai/hunyuan-3d-v3.1-rapid";

function model3dInputMods(catalog, id) {
  const it = catItem(catalog, "model3d", id);
  const raw = it && (
    (Array.isArray(it.modalities) && it.modalities)
    || (it.architecture && Array.isArray(it.architecture.input_modalities) && it.architecture.input_modalities)
  );
  if (raw && raw.length) {
    const mods = raw.filter((x) => x === "image" || x === "text" || x === "3d");
    if (mods.length) return { image: mods.includes("image"), text: mods.includes("text"), mesh: mods.includes("3d") };
  }
  if (id === "hyper3d/rigging") return { image: true, text: false, mesh: true };
  if (id === "hyper3d/lowpoly") return { image: true, text: true, mesh: true };
  if (id === "tripo3d/segment") return { image: false, text: false, mesh: true };
  if (id === MODEL3D_IMAGE_DEFAULT) return { image: true, text: false, mesh: false };
  if (id === MODEL3D_TEXT_DEFAULT) return { image: true, text: true, mesh: false };
  return { image: true, text: true, mesh: false };
}

/** The input kinds the catalog states for a video model, or null when it says nothing about them. */
function videoInputMods(catalog, model) {
  const a = catItem(catalog, "video", model)?.architecture || {};
  if (Array.isArray(a.input_modalities)) return a.input_modalities;
  return a.modality ? String(a.modality).split("->")[0].split("+") : null;
}

// Video-edit models that take a character/reference still AND a driver video but no text prompt
// (architecture image+video->video: Wan 2.2 Animate replace/animate, Kling / PixVerse motion
// control, P-Video Animate). Text+image+video "unified" models are excluded: for them an image
// usually switches the job to image→video and drops the source clip. Catalog miss → true.
function vEditTakesImage(catalog, model) {
  if (!catItem(catalog, "video", model)) return true;
  const mods = videoInputMods(catalog, model) ?? [];
  return mods.includes("image") && mods.includes("video") && !mods.includes("text");
}

__x.catItem = catItem; __x.modelId = modelId; __x.pricingAdvertisesRefs = pricingAdvertisesRefs; __x.listsAspectRatio = listsAspectRatio; __x.frameRateKey = frameRateKey; __x.chatModelCan = chatModelCan; __x.MODEL3D_IMAGE_DEFAULT = MODEL3D_IMAGE_DEFAULT; __x.model3dInputMods = model3dInputMods; __x.videoInputMods = videoInputMods; __x.vEditTakesImage = vEditTakesImage;
});
__def("io.mjs", function (__x, __req) {
const { model3dInputMods } = __req("catalog.mjs");
const { NanoodleError } = __req("errors.mjs");
const { NODE_TYPES, displayName, lockedNode, nodeName, optionalNode, topoSort, wiredFramesFloor, MAX_FRAMES } = __req("graph.mjs");
const { endpointOutPort } = __req("endpoint.mjs");
const { CHARACTER_SLICE_DEFAULTS } = __req("sprite-slices.mjs");
const { INPUT_SPECS, SETTING_SPECS } = __req("io-specs.mjs");
const { MEDIA_INPUT_KINDS, choiceOptions, scalarText, wholeNumber } = __req("values.mjs");

__x.INPUT_SPECS = INPUT_SPECS; __x.SETTING_SPECS = SETTING_SPECS; __x.MEDIA_INPUT_KINDS = MEDIA_INPUT_KINDS;

// Allocate the final key, not just a count of the unsuffixed name: an authored
// "Out 2" can otherwise collide with the suffix generated for a second "Out".
//
// Each key is the first of "Base", "Base 2", "Base 3", … that is not used yet
// and not reserved for another owner. `reserved` maps a lowercase key to the
// owner allowed to take it, or to null when nobody may. Trying the suffixes
// one by one for every entry made a graph that repeats one name thousands of
// times quadratic to load, so the allocator remembers, per lowercase name,
// the first suffix that is neither used nor reserved at all. Keys reserved for
// this owner are checked separately: there are at most a couple per owner.
function keyAllocator(reserved) {
  const used = new Set();
  const next = new Map();
  const owned = new Map();
  for (const [key, owner] of reserved) {
    if (owner == null) continue;
    if (!owned.has(owner)) owned.set(owner, []);
    owned.get(owner).push(key);
  }
  return (base, owner) => {
    const lower = base.toLowerCase();
    const candidate = (suffix) => (suffix === 1 ? base : base + " " + suffix);
    let suffix = next.get(lower) || 1;
    for (let key = candidate(suffix).toLowerCase(); used.has(key) || reserved.has(key); key = candidate(++suffix).toLowerCase());
    next.set(lower, suffix);
    for (const key of owned.get(owner) || []) {
      if (used.has(key)) continue;
      let s = key === lower ? 1 : null;
      const tail = key.startsWith(lower + " ") ? key.slice(lower.length + 1) : "";
      if (/^[1-9]\d*$/.test(tail) && String(Number(tail)) === tail && Number(tail) >= 2) s = Number(tail);
      if (s != null && s < suffix && candidate(s).toLowerCase() === key) suffix = s;
    }
    const key = candidate(suffix);
    used.add(key.toLowerCase());
    return key;
  };
}

/** Lookups for the wires of a graph, so per-node questions do not rescan every link. */
function wireIndex(graph) {
  const into = new Map(), from = new Map();
  for (const l of graph.links) {
    if (!into.has(l.to.node)) into.set(l.to.node, new Set());
    into.get(l.to.node).add(l.to.port);
    if (!from.has(l.from.node)) from.set(l.from.node, []);
    from.get(l.from.node).push(l);
  }
  return {
    fed: (id, port) => into.has(id) && into.get(id).has(port),
    hasOutgoing: (id) => from.has(id),
    /** The graph restricted to wires leaving `id`, for wiredFramesFloor. */
    outgoing: (id) => ({ links: from.get(id) || [] }),
  };
}

/* ============================== INPUTS ============================== */

/**
 * Derive the workflow's user inputs: INPUT_SPECS fields not fed by a wire, plus the
 * inpaint / choice special cases. Each entry gets a unique friendly `key`.
 * @returns [{ key, nodeId, field, kind, label, optional, def, options?, title }]
 */
function deriveInputs(graph, catalog = null) {
  const { fed } = wireIndex(graph);
  const entries = [];
  const mk = (n, field, label, kind, optional, specDef) => {
    const cur = n.fields[field];
    return {
      nodeId: n.id, field, label, kind, optional: !!optional || optionalNode(n),
      def: cur != null && String(cur) !== "" ? scalarText(cur) : specDef,
      title: displayName(n), _node: n,
    };
  };
  for (const n of graph.nodes) {
    if (n.unknown) continue;
    // fields.locked: the node's fields are fixed by the graph — never surfaced as inputs,
    // so runs use the stored values.
    if (lockedNode(n)) continue;
    if (n.type === "model3d") {
      const mods = model3dInputMods(catalog, n.fields.model);
      if (mods.image && !fed(n.id, "image") && (mods.mesh || !mods.text || catalog || n.fields.image)) {
        entries.push(mk(n, "image", "Image", "image", mods.text || mods.mesh));
      }
      if (mods.text && !fed(n.id, "prompt")) entries.push(mk(n, "prompt", "Prompt", "textarea", mods.image));
      continue;
    }
    if (n.type === "inpaint") {
      if (!fed(n.id, "prompt")) entries.push(mk(n, "prompt", "What to paint in", "textarea", false));
      // image and/or mask surface whenever not wired (SPEC-io). The app's combined brush widget
      // captures both at once when neither is wired; the library derives two plain image inputs —
      // dropping the mask half would make such graphs un-runnable (the sink needs a mask, and
      // "n.mask" wouldn't even resolve as an input key).
      const imgFed = fed(n.id, "image"), maskFed = fed(n.id, "mask");
      if (!imgFed) entries.push(mk(n, "image", maskFed ? "Image" : "Image — the picture to repaint", "image", false));
      if (!maskFed) entries.push(mk(n, "mask", "Mask (white = repaint)", "image", false));
      continue;
    }
    if (n.type === "choice") {
      // Options that arrive on a wire are not known yet, so neither is the choice.
      const wiredOptions = fed(n.id, "options");
      const options = wiredOptions ? [] : choiceOptions(n.fields);
      const e = { ...mk(n, "selected", "Choice", "choice", wiredOptions), options };
      if (wiredOptions) { entries.push(e); continue; }
      // The play page renders this input as a <select>, which always holds a value: an unset or
      // stale `selected` shows (and submits) the FIRST option — mirror that here, matching the
      // choice runner's own fallback, instead of tripping the upfront required-input check.
      if (e.def == null || !options.includes(e.def)) e.def = options[0];
      entries.push(e);
      continue;
    }
    const specs = INPUT_SPECS[n.type];
    if (!specs) continue;
    for (const s of specs) {
      if (fed(n.id, s.f)) continue;
      const optional = s.optional || (n.type === "endpoint" && s.f === "prompt" && fed(n.id, "text"));
      entries.push(mk(n, s.f, s.label, s.kind, optional, s.def));
    }
  }
  // Friendly keys: a node's custom name labels its input when it contributes exactly one
  // REQUIRED input (app PR #138) — or exactly one input at all, so an author-optional
  // renamed node (e.g. an optional "Style reference" upload) keeps its name as the key.
  // Otherwise the generic spec label. Suffix collisions with other names or addresses.
  const byNode = new Map();
  for (const e of entries) {
    if (!byNode.has(e.nodeId)) byNode.set(e.nodeId, []);
    byNode.get(e.nodeId).push(e);
  }
  const reserved = new Map();
  const reserve = (address, owner) => {
    const key = address.trim().toLowerCase();
    reserved.set(key, reserved.has(key) && reserved.get(key) !== owner ? null : owner);
  };
  for (const e of entries) {
    reserve(`${e.nodeId}.${e.field}`, e);
    if (byNode.get(e.nodeId).length === 1) reserve(e.nodeId, e);
  }
  for (const { to } of graph.links) {
    if (to.node != null) reserve(`${to.node}.${to.port}`, null);
  }
  const allocate = keyAllocator(reserved);
  for (const e of entries) {
    const nodeEntries = byNode.get(e.nodeId);
    const required = nodeEntries.filter((x) => !x.optional);
    const custom = nodeName(e._node);
    const names = (required.length === 1 && required[0] === e) ||
                  (required.length === 0 && nodeEntries.length === 1);
    e.key = allocate(custom && names ? custom : e.label, e);
  }
  for (const e of entries) delete e._node;
  return entries;
}

const ambiguousName = (message) => new NanoodleError(message, { code: "ambiguous-name" });

function ambiguous(userKey, candidates) {
  return ambiguousName(
    `input "${userKey}" is ambiguous — matches ${candidates.map((c) => `${c.nodeId}.${c.field} ("${c.key}")`).join(", ")}; ` +
    "use the nodeId.field form to disambiguate");
}

function groupBy(items, ...keysOf) {
  const groups = new Map();
  for (const item of items) {
    for (const key of new Set(keysOf.map((keyOf) => keyOf(item)))) {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
  }
  return groups;
}

const clean = (text) => String(text).trim().toLowerCase();

/**
 * A photo input for a text-or-image 3D step. It is not listed, so that the step's one listed
 * input keeps its name as the key, but the runner takes it and `nodeId.image` addresses it.
 */
function unlistedInputs(graph, inputs, catalog) {
  const steps = graph.nodes.filter((n) => n.type === "model3d" && !lockedNode(n));
  if (!steps.length) return [];
  const taken = new Set(inputs.filter((i) => i.field === "image").map((i) => i.nodeId));
  for (const { to } of graph.links) if (to.port === "image") taken.add(to.node);
  return steps.filter((n) => !taken.has(n.id) && model3dInputMods(catalog, n.fields.model).image).map((n) => ({
    key: `${n.id}.image`, nodeId: n.id, field: "image", label: "Image", kind: "image", optional: true, title: displayName(n),
  }));
}

/** Everything resolveInputKey looks up, built once so that many keys cost one pass over the graph. */
function inputLookup(graph, inputs, catalog = null) {
  return {
    byKey: groupBy(inputs, (i) => i.key.toLowerCase()),
    byAddress: groupBy([...inputs, ...unlistedInputs(graph, inputs, catalog)], (i) => clean(`${i.nodeId}.${i.field}`)),
    wiredTo: groupBy(graph.links.filter(({ to }) => to.node != null).map(({ to }) => to), (to) => clean(`${to.node}.${to.port}`)),
    byNode: groupBy(inputs, (i) => clean(i.nodeId)),
    byName: groupBy(inputs, ((names) => (i) => names.get(i.nodeId))(new Map(graph.nodes.map((n) => [n.id, nodeName(n).toLowerCase()])))),
    byLabel: groupBy(inputs, (i) => i.label.toLowerCase(), (i) => i.field.toLowerCase()),
  };
}

/**
 * Resolve a user-supplied input name to a derived input entry (case-insensitive, trimmed).
 * Order: derived key → nodeId.field / bare nodeId → node custom name → label/field if unique.
 * Resolving many names: pass one `lookup` from inputLookup.
 */
function resolveInputKey(graph, inputs, userKey, lookup = inputLookup(graph, inputs)) {
  const spelling = String(userKey).trim();
  const norm = spelling.toLowerCase();
  const found = (group) => group.get(norm) || [];
  const byKey = found(lookup.byKey);
  if (byKey.length === 1) return byKey[0];

  const dot = spelling.lastIndexOf(".");
  if (dot > 0) {
    const head = spelling.slice(0, dot);
    const field = spelling.slice(dot + 1).toLowerCase();
    const canonical = new Map(found(lookup.byAddress).map((i) => [i.nodeId, i]));
    for (const to of found(lookup.wiredTo)) canonical.set(to.node, null);
    const addressed = canonical.has(head) ? [head] : [...canonical.keys()];
    if (addressed.length === 1) {
      const input = canonical.get(addressed[0]);
      if (input) return input;
      throw new NanoodleError(`"${userKey}" is wired from another node in this workflow and can't be supplied as an input (node ${addressed[0]})`,
        { code: "wired", nodeId: addressed[0] });
    }
    if (addressed.length > 1) {
      const keys = addressed.map(id => {
        const input = canonical.get(id);
        return input ? `${id}.${input.field}` : `${id}.${field} (wired)`;
      });
      throw ambiguousName(`input "${userKey}" is ambiguous — matches ${keys.join(", ")}`);
    }
  }
  const byNode = found(lookup.byNode);
  const exact = byNode.filter(i => i.nodeId === spelling);
  const addressed = exact.length ? exact : byNode;
  if (addressed.length === 1) return addressed[0];
  if (addressed.length > 1) throw ambiguous(userKey, addressed);

  for (const named of [norm ? found(lookup.byName) : [], found(lookup.byLabel)]) {
    if (named.length === 1) return named[0];
    if (named.length > 1) throw ambiguous(userKey, named);
  }

  const locked = lockedInput(graph, userKey);
  if (locked) {
    throw new NanoodleError(
      `input "${userKey}" targets locked node ${locked.nodeId} (${locked.title}) — a locked node always runs with its stored fields`,
      { code: "locked", nodeId: locked.nodeId });
  }
  const avail = inputs.map((i) => `"${i.key}"`).join(", ") || "(none)";
  throw new NanoodleError(`unknown input "${userKey}" — available inputs: ${avail}`, { code: "unknown-input" });
}

/** The input this name would address if its node were not locked, or null. */
function lockedInput(graph, userKey) {
  const nodes = graph.nodes.filter(lockedNode).map((n) => ({ ...n, fields: { ...n.fields, locked: false } }));
  if (!nodes.length) return null;
  const unlocked = { nodes, links: graph.links };
  try { return resolveInputKey(unlocked, deriveInputs(unlocked), userKey); } catch { return null; }
}

/* ============================== OUTPUTS ============================== */

/**
 * Output nodes = nodes with outputs and no outgoing link (sinks).
 * Keyed by display name; duplicates suffixed " 2", " 3" in topological order. Always also
 * addressable by node id (handled at result-build time).
 * @returns [{ key, nodeId, type, ports }]
 */
function deriveOutputs(graph) {
  let ordered;
  try { ordered = topoSort(graph); } catch { ordered = graph.nodes; } // cyclic graphs still get keys; run() errors properly
  const wires = wireIndex(graph);
  const sinks = ordered.filter((n) => {
    if (n.unknown) return false;
    const t = NODE_TYPES[n.type];
    if (!t.outputs || !t.outputs.length) return false;
    return !wires.hasOutgoing(n.id);
  });
  // Every sink's id addresses it, so no other sink may take that id as its key.
  const reserved = new Map();
  for (const n of sinks) {
    const id = String(n.id).toLowerCase();
    reserved.set(id, reserved.has(id) && reserved.get(id) !== n.id ? null : n.id);
  }
  const allocate = keyAllocator(reserved);
  return sinks.map((n) => {
    const key = allocate(displayName(n), n.id);
    const t = NODE_TYPES[n.type];
    let ports = t.outputs.map((p) => ({ ...p }));
    // vframes grows frame1..frameN from max(fields.frames, wired floor) (mirrors browser)
    if (n.type === "vframes") {
      const authored = Math.max(1, Math.min(MAX_FRAMES, wholeNumber(n.fields?.frames, 1)));
      const count = Math.max(authored, wiredFramesFloor(wires.outgoing(n.id), n.id));
      ports = [];
      for (let i = 1; i <= count; i++) ports.push({ name: "frame" + i, type: "image" });
    }
    // The authored endpoint route predicts the port before run-time wires or settings.
    if (n.type === "endpoint") ports = [endpointOutPort(n)];
    if (n.type === "render3d" && n.fields?.mode === "video") ports = [ports[1], ports[0]];
    return { key, nodeId: n.id, type: n.type, ports };
  });
}

/* ============================== SETTINGS ============================== */

/**
 * Derive overridable settings: SETTING_SPECS fields that aren't wired.
 * @returns [{ key, nodeId, field, kind, label, def, options?, open?, min?, max?, title, locked? }]
 */
function deriveSettings(graph) {
  const out = [];
  const wires = wireIndex(graph);
  for (const n of graph.nodes) {
    if (n.unknown) continue;
    const specs = SETTING_SPECS[n.type];
    if (!specs) continue;
    const preset = n.type === "slice-3d" && n.fields.preset === "character" ? CHARACTER_SLICE_DEFAULTS : {};
    for (const s of specs) {
      if (wires.fed(n.id, s.f)) continue; // wired knob is decided upstream
      const cur = n.fields[s.f];
      const fallback = s.kind === "number" && preset[s.f] != null ? String(preset[s.f]) : preset[s.f] ?? s.def;
      // vframes frames is shape-affecting — never offer a floor below the highest wired frameK
      const min = (n.type === "vframes" && s.f === "frames")
        ? Math.max(s.min || 1, wiredFramesFloor(wires.outgoing(n.id), n.id))
        : s.min;
      out.push({
        key: `${n.id}.${s.f}`, nodeId: n.id, field: s.f, kind: s.kind, label: s.label,
        def: cur != null && String(cur) !== "" ? cur : fallback,
        ...(s.options ? { options: [...s.options] } : {}),
        ...(s.open ? { open: true } : {}),
        ...(min != null ? { min } : {}),
        ...(s.max != null ? { max: s.max } : {}),
        title: displayName(n),
        ...(lockedNode(n) ? { locked: true } : {}), // listed for reading; run() refuses to override it
      });
    }
    if (n.type === "image" && n.fields && n.fields.model === "custom-civitai") {
      out.push({ key: `${n.id}.customCivitaiAir`, nodeId: n.id, field: "customCivitaiAir", kind: "text", label: "CivitAI model", def: n.fields.customCivitaiAir || "", title: displayName(n) });
    }
  }
  return out;
}

/** Everything resolveSettingKey looks up, built once so that many keys cost one pass over the graph. */
function settingLookup(graph, settings) {
  const titles = new Map(graph.nodes.map((n) => [n.id, displayName(n).toLowerCase()]));
  return {
    byKey: groupBy(settings, (s) => s.key.toLowerCase()),
    byTitle: groupBy(settings, (s) => `${titles.get(s.nodeId)}.${s.field.toLowerCase()}`),
    byField: groupBy(settings, (s) => s.field.toLowerCase(), (s) => s.label.toLowerCase()),
    wiredTo: groupBy(graph.links.map(({ to }) => to), (to) => `${to.node}.${to.port}`.toLowerCase()),
    wiredTitles: new Set(graph.links.map(({ to }) => `${titles.get(to.node)}.${to.port.toLowerCase()}`)),
  };
}

/**
 * Resolve a settings key: "nodeId.field" → "customName.field" / "Title.field" → bare field/label if unique.
 * Refuses wired fields with a clear error. Resolving many names: pass one `lookup` from settingLookup.
 */
function resolveSettingKey(graph, settings, userKey, lookup = settingLookup(graph, settings)) {
  const spelling = String(userKey).trim();
  const norm = spelling.toLowerCase();
  const found = (group) => group.get(norm) || [];
  const several = (keys) => ambiguousName(`setting "${userKey}" is ambiguous — matches ${keys.join(", ")}`);
  const dot = spelling.lastIndexOf(".");
  if (dot >= 0) {
    const head = spelling.slice(0, dot), field = norm.slice(dot + 1);
    const wired = (nodeId) => new NanoodleError(`setting "${userKey}": that field is wired from another node and can't be overridden${nodeId == null ? "" : ` (node ${nodeId})`}`, { code: "wired", nodeId });
    // A wire reserves the canonical address even when the settings list omits it.
    const canonical = new Map(found(lookup.byKey).map((s) => [s.nodeId, s]));
    for (const to of found(lookup.wiredTo)) canonical.set(to.node, null);

    const addressed = canonical.has(head) ? [head] : [...canonical.keys()];
    if (addressed.length === 1) {
      const spec = canonical.get(addressed[0]);
      if (spec) return spec;
      throw wired(addressed[0]);
    }
    if (addressed.length > 1) throw several(addressed.map((id) => canonical.get(id)?.key ?? `${id}.${field} (wired)`));

    const titled = found(lookup.byTitle);
    if (titled.length === 1) return titled[0];
    if (titled.length > 1) throw several(titled.map((s) => s.key));
    if (lookup.wiredTitles.has(norm)) throw wired();
  }

  const byField = found(lookup.byField);
  if (byField.length === 1) return byField[0];
  if (byField.length > 1) throw several(byField.map((s) => s.key));

  const avail = settings.map((s) => s.key).join(", ") || "(none)";
  throw new NanoodleError(`unknown setting "${userKey}" — available settings: ${avail}`, { code: "unknown-setting" });
}

__x.deriveInputs = deriveInputs; __x.inputLookup = inputLookup; __x.resolveInputKey = resolveInputKey; __x.deriveOutputs = deriveOutputs; __x.deriveSettings = deriveSettings; __x.settingLookup = settingLookup; __x.resolveSettingKey = resolveSettingKey;
});
__def("branches.mjs", function (__x, __req) {
const { NanoodleError } = __req("errors.mjs");

function isBranchDecider(node) {
  return node.type === "decide" && node.fields?.branch === true;
}

const branchPort = (port) => port === "yes" || port === "no";

/**
 * Build per-run routing over a topologically ordered set of node IDs.
 * Explicit Yes/No wires control entry to a branch. Further downstream, any
 * active routed input opens a join. Ordinary dependencies never open a branch.
 */
function planBranches(graph, order) {
  const deciders = new Map(graph.nodes.filter(n => n.type === "decide").map(n => [n.id, n]));
  const direct = new Set();
  for (const link of graph.links) {
    const source = deciders.get(link.from.node);
    if (!source || !branchPort(link.from.port)) continue;
    if (!isBranchDecider(source)) {
      throw new NanoodleError(`node ${source.id}: enable branching on Decide to wire ${link.from.port}`, { code: "decide-branch" });
    }
    direct.add(link);
  }
  if (!direct.size) return null;

  const inbound = new Map(order.map(id => [id, []]));
  for (const link of graph.links) inbound.get(link.to.node)?.push(link);
  const selectors = new Map();
  for (const id of order) {
    const links = inbound.get(id);
    const fromDeciders = links.filter(link => direct.has(link));
    const controls = fromDeciders.length ? fromDeciders : links.filter(link => selectors.has(link.from.node));
    if (controls.length) selectors.set(id, controls);
  }
  const skipped = new Set();
  return {
    isRouted: id => selectors.has(id),
    // Call after this node's upstreams have settled. A failed router is left
    // to the usual upstream-error handling, which must also prevent execution.
    activeLinks(id, outFor) {
      const closed = (link) => {
        if (skipped.has(link.from.node)) return true;
        if (!direct.has(link)) return false;
        const branch = outFor(link.from.node)?.decision?.branch;
        return branchPort(branch) && branch !== link.from.port;
      };
      const controls = selectors.get(id);
      if (controls?.every(closed)) {
        skipped.add(id);
        return null;
      }
      return inbound.get(id).filter(link => !closed(link));
    },
  };
}

__x.isBranchDecider = isBranchDecider; __x.planBranches = planBranches;
});
__def("share.mjs", function (__x, __req) {
const { gunzip, gunzipLax } = __req("zlib.mjs");
const { base64ToBytes } = __req("media.mjs");
const { NanoodleError } = __req("errors.mjs");

/**
 * Decode-only codec for nanoodle share links — the editor stays the single
 * encoder of record; these functions only ever read.
 *
 * Wire formats (mirrors index.html's loadFromHash / buildShareUrl, locked by
 * the golden fixtures in tests/fixtures/share/ — regenerate them from a real
 * editor with tests/harness/gen-share-fixtures.mjs when the encoder changes):
 *   #g=<b64url(gzip(graph JSON))>          workflow link (editor 🔗 Share)
 *   #j=<b64url(graph JSON)>                uncompressed fallback (no CompressionStream)
 *   #a=<b64url(gzip(app payload))>         app link (play.html); payload = { v, graph, files?, name?, lang?, ... }
 *   #a=u<b64url(app payload)>              uncompressed app fallback ('u' tag inside the value)
 *   #ga=…                                  editor↔play handoff — internal transport, deliberately NOT supported
 */

const URL_RE = /^https?:\/\//i;
const FRAG_RE = /^#?(ga|[gja])=/;

/** True when a string is addressable as a share link: an http(s) URL, or a bare #g=/#j=/#a= fragment. */
function isShareRef(s) {
  return typeof s === "string" && (URL_RE.test(s) || FRAG_RE.test(s));
}

/** The link itself is no good: nothing about the machine or the network would change that. */
const badLink = (message) => new NanoodleError("share link: " + message, { code: "invalid-graph" });

function b64urlToBytes(s, what) {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) {
    throw badLink(`${what} payload is not base64url data — is the URL complete?`);
  }
  try { return base64ToBytes(s.replace(/-/g, "+").replace(/_/g, "/")); }
  catch { throw badLink(`${what} payload is not base64url data — is the URL complete?`); }
}

const utf8 = new TextDecoder();

function parseJson(text, what) {
  try { return JSON.parse(text); }
  catch { throw badLink(`${what} payload decoded but is not valid JSON — the link may be truncated`); }
}

async function gunzipText(buf, what) {
  try { return utf8.decode(await gunzip(buf)); }
  catch { throw badLink(`${what} payload is not valid gzip data — the link may be truncated`); }
}

/* ---- best-effort salvage for damaged links ----------------------------------
   Links get mangled in transit all the time — chat apps, line wraps, and manual
   copy/paste flip or drop a character, which breaks the gzip CRC (and often a
   few JSON characters) while leaving most of the payload intact. Executors only
   need `nodes` and `links`, so when strict decoding fails we lax-decompress
   (trailer ignored, partial output kept) and pull those two arrays out of the
   damaged text. Cosmetic editor state (view, nid/lid) is sacrificed; damage
   inside the graph itself still fails with the original error. Results carry
   `recovered: true` so callers can warn. */

/** Index of the bracket closing text[i] (a "[" or "{"), string-aware; -1 when unbalanced,
 *  -2 when the scan budget ran out first. Every character scanned is taken from budget.left. */
function matchBracket(text, i, budget) {
  const open = text[i];
  if (open !== "[" && open !== "{") return -1;
  let depth = 0, inStr = false;
  for (let j = i; j < text.length; j++) {
    if (--budget.left < 0) return -2;
    const c = text[j];
    if (inStr) {
      if (c === "\\") j++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") { depth--; if (!depth) return j; }
  }
  return -1;
}

// Each occurrence of the key is tried in turn, and a damaged one can scan to
// the end of the text. A link that repeats the key thousands of times would
// then cost the square of its length (a 600-character link stalled a server
// for seconds), so all attempts together may scan only this many times the
// text. An honest damaged link needs one or two scans.
const SALVAGE_SCANS = 4;

/** Parse the value of `"key": …` out of possibly-damaged JSON text; null when no occurrence parses. */
function extractJsonValue(text, key) {
  const needle = `"${key}"`;
  const budget = { left: SALVAGE_SCANS * text.length + 1024 };
  for (let from = 0; ;) {
    const at = text.indexOf(needle, from);
    if (at === -1) return null;
    from = at + 1;
    let j = at + needle.length;
    while (j < text.length && /\s/.test(text[j])) j++;
    if (text[j] !== ":") continue;
    j++;
    while (j < text.length && /\s/.test(text[j])) j++;
    const end = matchBracket(text, j, budget);
    if (end === -2) return null;
    if (end === -1) continue;
    try { return JSON.parse(text.slice(j, end + 1)); } catch { /* damaged here — try the next occurrence */ }
  }
}

function salvageGraph(text) {
  if (!text) return null;
  const nodes = extractJsonValue(text, "nodes");
  if (!Array.isArray(nodes) || !nodes.length || !nodes.every((n) => n && typeof n === "object" && typeof n.type === "string")) return null;
  const links = extractJsonValue(text, "links");
  return { v: 1, nodes, links: Array.isArray(links) ? links : [] };
}

const laxText = (bytes) => (bytes && bytes.length ? utf8.decode(bytes) : null);

/**
 * Decode a share fragment ("#g=…", "g=…", "#a=…", …) to its graph.
 * Async since v0.4: gzip decoding goes through DecompressionStream in the
 * browser, which has no synchronous form.
 * @param {string} fragment
 * @param {{ salvage?: boolean }} [opts]  salvage:false decodes strictly: a payload
 *   that is not valid gzip and JSON is refused instead of salvaged. A server that
 *   reads links from strangers should pass it; damaged links are a feature for
 *   people pasting their own links, not for anonymous input.
 * @returns {Promise<{ graph: object, kind: "g"|"j"|"a", app: { name?, lang?, hasFiles: boolean }|null, recovered?: true }>}
 *   `recovered: true` marks a damaged link whose graph was salvaged best-effort
 *   (nodes + links only — cosmetic editor state is dropped); warn the user and
 *   suggest re-copying the link.
 */
async function decodeShareFragment(fragment, opts = {}) {
  // Only true, or leaving the option out, salvages: a "false" or 0 read from
  // a server's configuration must not quietly turn salvage back on.
  const salvage = opts.salvage === undefined || opts.salvage === true;
  let f = String(fragment);
  if (f.startsWith("#")) f = f.slice(1);
  if (f.startsWith("ga=")) {
    throw badLink("#ga= is the editor↔app-builder handoff — an internal, unstable format. " +
      "Open the link in a browser and use 🔗 Share to mint a #g= workflow link instead.");
  }
  if (f.startsWith("g=")) {
    const buf = b64urlToBytes(f.slice(2), "#g=");
    let text = null, strictErr;
    try { text = await gunzipText(buf, "#g="); } catch (e) { strictErr = e; }
    if (text !== null) {
      try { return { graph: parseJson(text, "#g="), kind: "g", app: null }; }
      catch (e) { strictErr = e; }
    } else if (salvage) {
      text = laxText(await gunzipLax(buf));
    }
    if (!salvage) throw strictErr;
    const graph = salvageGraph(text);
    if (!graph) throw strictErr;
    return { graph, kind: "g", app: null, recovered: true };
  }
  if (f.startsWith("j=")) {
    const text = utf8.decode(b64urlToBytes(f.slice(2), "#j="));
    try { return { graph: parseJson(text, "#j="), kind: "j", app: null }; }
    catch (e) {
      if (!salvage) throw e;
      const graph = salvageGraph(text);
      if (!graph) throw e;
      return { graph, kind: "j", app: null, recovered: true };
    }
  }
  if (f.startsWith("a=")) {
    const tag = f.slice(2);
    let json = null, strictErr;
    if (tag[0] === "u") {
      json = utf8.decode(b64urlToBytes(tag.slice(1), "#a=u"));
    } else {
      const buf = b64urlToBytes(tag, "#a=");
      try { json = await gunzipText(buf, "#a="); }
      catch (e) { strictErr = e; if (salvage) json = laxText(await gunzipLax(buf)); }
    }
    if (!strictErr) {
      let payload;
      try { payload = parseJson(json, "#a="); } catch (e) { strictErr = e; payload = null; }
      if (payload) {
        if (typeof payload !== "object" || !payload.graph) {
          throw badLink("#a= app payload has no graph in it");
        }
        // files/samples/lang are play.html presentation — executors run graphs, not apps.
        return {
          graph: payload.graph,
          kind: "a",
          app: {
            ...(typeof payload.name === "string" && payload.name ? { name: payload.name } : {}),
            ...(typeof payload.lang === "string" && payload.lang ? { lang: payload.lang } : {}),
            hasFiles: !!payload.files && Object.keys(payload.files).length > 0,
          },
        };
      }
    }
    // A payload that parsed to null/false has no graph; there is no parse error to report.
    const noGraph = () => strictErr || badLink("#a= app payload has no graph in it");
    if (!salvage) throw noGraph();
    // salvage: the app payload nests its graph — prefer the intact "graph" object, else its nodes/links
    const nested = json != null ? extractJsonValue(json, "graph") : null;
    const graph = nested && typeof nested === "object" && Array.isArray(nested.nodes) ? nested : salvageGraph(json);
    if (!graph) throw noGraph();
    return { graph, kind: "a", app: { hasFiles: false }, recovered: true };
  }
  throw badLink(`no #g=/#j=/#a= fragment found in "${fragment}"`);
}

function fragmentOf(url) {
  const i = url.indexOf("#");
  return i === -1 ? null : url.slice(i);
}

/**
 * The share fragment `decodeShareUrl` reads from `input` without any network
 * request, or null when it would resolve `input` as a short link instead.
 * This is the one fragment rule; a caller that must never fetch should test
 * with it (or pass followShortLinks:false) rather than with its own pattern.
 * A bare #g=/#j=/#a= fragment counts, and so does an http(s) URL whose FIRST
 * "#" starts one: "…/x##g=…" and "…/x#y#g=…" are short links, not share links.
 * @param {string} input
 * @returns {string|null}
 */
function shareFragmentOf(input) {
  if (input == null) return null;
  const s = String(input).trim();
  if (!URL_RE.test(s)) return FRAG_RE.test(s) ? s : null;
  const frag = fragmentOf(s);
  return frag && FRAG_RE.test(frag) ? frag : null;
}

/**
 * Decode any nanoodle share reference — a full URL, a bare fragment, or a
 * shortener link (da.gd/TinyURL/…) whose redirect target carries the fragment.
 *
 * Direct fragment links decode with ZERO network calls. Only fragment-less
 * http(s) URLs trigger fetches, and those are redirect-header reads with no
 * credentials attached (the codec never sees an API key by construction).
 *
 * A server decoding links from strangers should pass followShortLinks:false.
 * Resolving a short link makes the caller's process request whatever URL the
 * link names, and then follow its redirects, so the link is refused (code
 * "short-link") before any request. salvage:false is passed on to
 * decodeShareFragment.
 *
 * @param {string} input
 * @param {{ fetch?: typeof fetch, maxHops?: number, followShortLinks?: boolean, salvage?: boolean }} [opts]
 * @returns {Promise<{ graph: object, kind: "g"|"j"|"a", app: object|null, url: string, recovered?: true }>}
 */
async function decodeShareUrl(input, opts = {}) {
  const s = String(input).trim();
  const decodeOpts = { salvage: opts.salvage };
  if (!URL_RE.test(s)) return { ...(await decodeShareFragment(s, decodeOpts)), url: s };

  let url = s;
  const frag = shareFragmentOf(url);
  if (frag) return { ...(await decodeShareFragment(frag, decodeOpts)), url };

  // Only true, or leaving the option out, follows short links (as for salvage).
  if (opts.followShortLinks !== undefined && opts.followShortLinks !== true) {
    throw new NanoodleError("share link: this link has no #g=, #j= or #a= fragment right after its first \"#\", and short links " +
      "are not followed here; pass the full share link instead", { code: "short-link" });
  }

  // No fragment on the URL itself → treat it as a short link and follow
  // redirects by hand: fragments ride in the Location header, which automatic
  // redirect handling would consume before we could read it.
  const f = opts.fetch ?? globalThis.fetch;
  const maxHops = opts.maxHops ?? 5;
  for (let hop = 0; hop < maxHops; hop++) {
    let res;
    try { res = await f(url, { method: "GET", redirect: "manual" }); }
    catch (e) { throw new NanoodleError(`share link: could not resolve ${url}: ${e.message}`, { code: "network", cause: e }); }
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (!loc) {
      throw badLink(`${url} answered ${res.status} with no #g=/#j=/#a= fragment and no redirect — ` +
        "open it in a browser and share the long nanoodle.com URL instead");
    }
    url = new URL(loc, url).href;
    const hopFrag = shareFragmentOf(url);
    if (hopFrag) return { ...(await decodeShareFragment(hopFrag, decodeOpts)), url };
  }
  throw badLink(`gave up after ${maxHops} redirects without finding a share fragment`);
}

__x.isShareRef = isShareRef; __x.decodeShareFragment = decodeShareFragment; __x.shareFragmentOf = shareFragmentOf; __x.decodeShareUrl = decodeShareUrl;
});
__def("local-media.mjs", function (__x, __req) {
/**
 * Local media ops that the browser runs with canvas / Web Audio / MediaRecorder / MP4CAT.
 *
 * Common formats are handled in JavaScript with the algorithms of the app (matching MP4 joins, WAV
 * trims, PNG pictures). Anything else goes through ffmpeg/ffprobe on PATH: a soft dependency, not
 * an npm package. Outputs are data: URLs, like the results of the network steps.
 *
 * This is the one entry for callers. The work is in the modules below.
 */
{ const __m = __req("deadline.mjs"); __x.throwIfAborted = __m.throwIfAborted; }
{ const __m = __req("graph.mjs"); __x.MAX_FRAMES = __m.MAX_FRAMES; }
{ const __m = __req("mp4cat.mjs"); __x.MP4CAT = __m.MP4CAT; }
{ const __m = __req("image-ops.mjs"); __x.compositeImages = __m.compositeImages; __x.compositePlan = __m.compositePlan; __x.fitImageJpeg = __m.fitImageJpeg; __x.maskToSource = __m.maskToSource; __x.MAX_IMAGE_DIM = __m.MAX_IMAGE_DIM; __x.resizeCropImage = __m.resizeCropImage; __x.resizePlan = __m.resizePlan; }
{ const __m = __req("image-fit.mjs"); __x.fitImageInline = __m.fitImageInline; __x.INLINE_IMAGE_BUDGET = __m.INLINE_IMAGE_BUDGET; }
{ const __m = __req("audio-ops.mjs"); __x.encodeWavMono = __m.encodeWavMono; __x.extractAudioToWav = __m.extractAudioToWav; __x.trimAudioToWav = __m.trimAudioToWav; }
{ const __m = __req("video-ops.mjs"); __x.concatVideos = __m.concatVideos; __x.depthShiftFrame = __m.depthShiftFrame; __x.depthShiftVideo = __m.depthShiftVideo; __x.extractVideoFrames = __m.extractVideoFrames; __x.muxSoundtrack = __m.muxSoundtrack; __x.videoStills = __m.videoStills; }
// PNG codec internals — used by the nanoodle repo's dual-engine parity harness
// (pixel-level mask comparison + headless canvas shim). Not part of the stable API.
{ const __m = __req("image-ops.mjs"); __x.catBytes = __m.catBytes; __x.crc32 = __m.crc32; __x.decodePng = __m.decodePng; __x.encodePngRgba = __m.encodePngRgba; __x.pngChunk = __m.pngChunk; }

});
__def("x402.mjs", function (__x, __req) {
const { NanoodleError } = __req("errors.mjs");

/**
 * x402 accountless payments (NanoGPT) — request with `x-x402: true` and no key,
 * get HTTP 402 with payment options, pay in Nano (XNO), call the complete URL,
 * receive the original response.
 *
 * The library NEVER holds funds or keys: the actual send happens inside the
 * user-supplied `payment` callback (their own wallet, signer, or a human
 * scanning a QR). Wire shape live-verified against nano-gpt.com 2026-07-12
 * (tests/fixtures/x402/402.json is a real captured response).
 */

/** Reject anything that isn't a callback — a seed/private key must never reach this library. */
function assertPaymentOption(payment) {
  if (payment == null) return;
  if (typeof payment !== "function") {
    throw new NanoodleError(
      "payment must be a callback function — nanoodle never accepts wallet seeds or private keys. " +
      "Do the send inside your callback with your own wallet/signer (it receives the invoice: " +
      "{ payTo, amountRaw, uri, ... }).", { code: "x402" });
  }
}

/** ISO string or unix seconds → epoch ms (null when absent/unparsable). */
function toMs(v) {
  if (v == null) return null;
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v; // seconds vs ms
  const t = Date.parse(v);
  return isNaN(t) ? null : t;
}

/**
 * Pull the Nano payment option out of a 402 response body.
 * Looks in the x402-standard `accepts` array first, then the NanoGPT
 * `payment.accepted` list. Returns a frozen invoice for the payment callback.
 */
function parseNanoInvoice(body, baseUrl) {
  const pay = body && body.payment;
  const pool = [
    ...(Array.isArray(body && body.accepts) ? body.accepts : []),
    ...(Array.isArray(pay && pay.accepted) ? pay.accepted : []),
  ];
  const nano = pool.find((a) => a && a.scheme === "nano" && /^nano_[a-z0-9]+$/.test(String(a.payTo || "")));
  if (!nano) return null;
  const paymentId = nano.paymentId || (pay && pay.paymentId) || null;
  // What fetch cannot open is null. Nobody should be asked to pay when the answer could not be collected.
  const abs = (u) => {
    if (typeof u !== "string" || !u.trim()) return null;
    let url;
    try { url = new URL(u, baseUrl); } catch { return null; }
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : null;
  };
  const amountRaw = String(nano.maxAmountRequired || nano.amount || "");
  const usd = nano.maxAmountRequiredUSD != null ? Number(nano.maxAmountRequiredUSD)
    : nano.amountUsd != null ? Number(nano.amountUsd)
    : pay && pay.amountUsd != null ? Number(pay.amountUsd) : null;
  return Object.freeze({
    scheme: "nano",
    paymentId,
    payTo: nano.payTo,
    /** integer raw units (1 XNO = 10^30 raw), as a string */
    amountRaw,
    /** human string, e.g. "0.00018406 XNO" */
    amount: nano.maxAmountRequiredFormatted || nano.amountFormatted || null,
    amountUsd: usd != null && isFinite(usd) ? usd : null,
    /** ready-to-scan/click nano: URI */
    uri: "nano:" + nano.payTo + (amountRaw ? "?amount=" + amountRaw : ""),
    expiresAt: toMs(nano.expiresAt != null ? nano.expiresAt : pay && pay.expiresAt),
    /** null when the provider gave none that can be opened */
    statusUrl: abs(nano.statusUrl || nano.callbackUrl || (pay && pay.statusUrl) || (paymentId && "/api/x402/status/" + paymentId)),
    completeUrl: abs(nano.completeUrl || (pay && pay.completeUrl) || (paymentId && "/api/x402/complete/" + paymentId)),
    explorerUrl: (nano.extra && nano.extra.explorerUrl) || null,
    description: nano.description || null,
    requestHash: (pay && pay.requestHash) || body.requestHash || null,
  });
}

const RESULT_KEYS = ["choices", "data", "output", "runId", "url", "audioUrl", "transcription", "text"];

/**
 * Does a complete-endpoint body already carry the replayed API result?
 * A paid decision comes back as { answers, usage }. That is success. Treating
 * it as a bare receipt makes the client resend the original request, and the
 * API answers 402 because the payment was already consumed.
 */
function looksLikeResult(j) {
  if (!j || typeof j !== "object") return false;
  if (RESULT_KEYS.some((k) => j[k] != null)) return true;
  return j.answers != null && j.usage != null && typeof j.usage === "object";
}

__x.assertPaymentOption = assertPaymentOption; __x.parseNanoInvoice = parseNanoInvoice; __x.looksLikeResult = looksLikeResult;
});
__def("qr.mjs", function (__x, __req) {
/*
 * qrModules — self-contained QR code generator (module matrix output).
 *
 * Derived from the "QR Code generator library" by Project Nayuki
 * (https://www.nayuki.io/page/qr-code-generator-library), trimmed to
 * byte mode + ECC level M + automatic mask selection. Algorithm unmodified.
 *
 * Copyright (c) Project Nayuki. (MIT License)
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 * - The Software is provided "as is", without warranty of any kind, express or
 *   implied, including but not limited to the warranties of merchantability,
 *   fitness for a particular purpose and noninfringement. In no event shall the
 *   authors or copyright holders be liable for any claim, damages or other
 *   liability, whether in an action of contract, tort or otherwise, arising from,
 *   out of or in connection with the Software or the use or other dealings in the
 *   Software.
 */
function qrModules(text) {
  // ---- UTF-8 encode the text into bytes ----
  var data = [];
  var enc = encodeURIComponent(text);
  for (var ei = 0; ei < enc.length; ei++) {
    var ch = enc.charAt(ei);
    if (ch === "%") { data.push(parseInt(enc.substr(ei + 1, 2), 16)); ei += 2; }
    else data.push(ch.charCodeAt(0));
  }

  // ---- Tables for ECC level M (index = version; index 0 unused) ----
  var ECC_PER_BLOCK = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
  var NUM_BLOCKS = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];

  function numRawDataModules(ver) {
    var result = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      var numAlign = Math.floor(ver / 7) + 2;
      result -= (25 * numAlign - 10) * numAlign - 55;
      if (ver >= 7) result -= 36;
    }
    return result;
  }
  function numDataCodewords(ver) {
    return Math.floor(numRawDataModules(ver) / 8) - ECC_PER_BLOCK[ver] * NUM_BLOCKS[ver];
  }

  // ---- Choose the smallest version that fits (byte mode) ----
  var version = -1;
  for (var v = 1; v <= 40; v++) {
    var used = 4 + (v < 10 ? 8 : 16) + data.length * 8;
    if (used <= numDataCodewords(v) * 8) { version = v; break; }
  }
  if (version < 0) throw new RangeError("Data too long");

  // ---- Bit buffer: mode + char count + data, terminator, padding ----
  var bb = [];
  function appendBits(val, len) {
    for (var i = len - 1; i >= 0; i--) bb.push((val >>> i) & 1);
  }
  appendBits(4, 4); // byte-mode indicator
  appendBits(data.length, version < 10 ? 8 : 16);
  for (var di = 0; di < data.length; di++) appendBits(data[di], 8);
  var capacityBits = numDataCodewords(version) * 8;
  appendBits(0, Math.min(4, capacityBits - bb.length));
  appendBits(0, (8 - bb.length % 8) % 8);
  for (var padByte = 0xEC; bb.length < capacityBits; padByte ^= 0xEC ^ 0x11)
    appendBits(padByte, 8);
  var dataCodewords = [];
  for (var ci = 0; ci * 8 < bb.length; ci++) dataCodewords.push(0);
  for (var bi = 0; bi < bb.length; bi++)
    dataCodewords[bi >>> 3] |= bb[bi] << (7 - (bi & 7));

  // ---- Reed-Solomon over GF(2^8/0x11D) ----
  function rsMultiply(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }
  function rsDivisor(degree) {
    var result = [];
    for (var i = 0; i < degree - 1; i++) result.push(0);
    result.push(1);
    var root = 1;
    for (var d = 0; d < degree; d++) {
      for (var j = 0; j < result.length; j++) {
        result[j] = rsMultiply(result[j], root);
        if (j + 1 < result.length) result[j] ^= result[j + 1];
      }
      root = rsMultiply(root, 0x02);
    }
    return result;
  }
  function rsRemainder(dat, divisor) {
    var result = divisor.map(function () { return 0; });
    for (var i = 0; i < dat.length; i++) {
      var factor = dat[i] ^ result.shift();
      result.push(0);
      for (var j = 0; j < divisor.length; j++)
        result[j] ^= rsMultiply(divisor[j], factor);
    }
    return result;
  }

  // ---- Split into blocks, append ECC, interleave ----
  var numBlocks = NUM_BLOCKS[version];
  var blockEccLen = ECC_PER_BLOCK[version];
  var rawCodewords = Math.floor(numRawDataModules(version) / 8);
  var numShortBlocks = numBlocks - rawCodewords % numBlocks;
  var shortBlockLen = Math.floor(rawCodewords / numBlocks);
  var blocks = [];
  var rsDiv = rsDivisor(blockEccLen);
  for (var b = 0, k = 0; b < numBlocks; b++) {
    var dat = dataCodewords.slice(k, k + shortBlockLen - blockEccLen + (b < numShortBlocks ? 0 : 1));
    k += dat.length;
    var ecc = rsRemainder(dat, rsDiv);
    if (b < numShortBlocks) dat.push(0);
    blocks.push(dat.concat(ecc));
  }
  var allCodewords = [];
  for (var p = 0; p < blocks[0].length; p++) {
    for (var q = 0; q < blocks.length; q++) {
      if (p != shortBlockLen - blockEccLen || q >= numShortBlocks)
        allCodewords.push(blocks[q][p]);
    }
  }

  // ---- Module grid ----
  var size = version * 4 + 17;
  var modules = [];
  var isFunction = [];
  for (var r = 0; r < size; r++) {
    var row = [], frow = [];
    for (var c = 0; c < size; c++) { row.push(false); frow.push(false); }
    modules.push(row);
    isFunction.push(frow);
  }

  function setFunctionModule(x, y, isDark) {
    modules[y][x] = isDark;
    isFunction[y][x] = true;
  }
  function getBitOf(x, i) {
    return ((x >>> i) & 1) != 0;
  }
  function drawFinderPattern(x, y) {
    for (var dy = -4; dy <= 4; dy++) {
      for (var dx = -4; dx <= 4; dx++) {
        var dist = Math.max(Math.abs(dx), Math.abs(dy));
        var xx = x + dx, yy = y + dy;
        if (0 <= xx && xx < size && 0 <= yy && yy < size)
          setFunctionModule(xx, yy, dist != 2 && dist != 4);
      }
    }
  }
  function drawAlignmentPattern(x, y) {
    for (var dy = -2; dy <= 2; dy++) {
      for (var dx = -2; dx <= 2; dx++)
        setFunctionModule(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) != 1);
    }
  }
  function alignmentPatternPositions() {
    if (version == 1) return [];
    var numAlign = Math.floor(version / 7) + 2;
    var step = (version == 32) ? 26 :
      Math.ceil((version * 4 + 4) / (numAlign * 2 - 2)) * 2;
    var result = [6];
    for (var pos = size - 7; result.length < numAlign; pos -= step)
      result.splice(1, 0, pos);
    return result;
  }
  // ECC level M has formatBits = 0, so format data = mask alone.
  function drawFormatBits(mask) {
    var fdata = 0 << 3 | mask;
    var rem = fdata;
    for (var i = 0; i < 10; i++)
      rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    var bits = (fdata << 10 | rem) ^ 0x5412;
    for (var a = 0; a <= 5; a++)
      setFunctionModule(8, a, getBitOf(bits, a));
    setFunctionModule(8, 7, getBitOf(bits, 6));
    setFunctionModule(8, 8, getBitOf(bits, 7));
    setFunctionModule(7, 8, getBitOf(bits, 8));
    for (var i2 = 9; i2 < 15; i2++)
      setFunctionModule(14 - i2, 8, getBitOf(bits, i2));
    for (var i3 = 0; i3 < 8; i3++)
      setFunctionModule(size - 1 - i3, 8, getBitOf(bits, i3));
    for (var i4 = 8; i4 < 15; i4++)
      setFunctionModule(8, size - 15 + i4, getBitOf(bits, i4));
    setFunctionModule(8, size - 8, true); // always dark
  }
  function drawVersion() {
    if (version < 7) return;
    var rem = version;
    for (var i = 0; i < 12; i++)
      rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
    var bits = version << 12 | rem;
    for (var j = 0; j < 18; j++) {
      var color = getBitOf(bits, j);
      var a = size - 11 + j % 3;
      var bpos = Math.floor(j / 3);
      setFunctionModule(a, bpos, color);
      setFunctionModule(bpos, a, color);
    }
  }
  function drawFunctionPatterns() {
    for (var i = 0; i < size; i++) {
      setFunctionModule(6, i, i % 2 == 0);
      setFunctionModule(i, 6, i % 2 == 0);
    }
    drawFinderPattern(3, 3);
    drawFinderPattern(size - 4, 3);
    drawFinderPattern(3, size - 4);
    var alignPatPos = alignmentPatternPositions();
    var numAlign = alignPatPos.length;
    for (var i5 = 0; i5 < numAlign; i5++) {
      for (var j = 0; j < numAlign; j++) {
        if (!(i5 == 0 && j == 0 || i5 == 0 && j == numAlign - 1 || i5 == numAlign - 1 && j == 0))
          drawAlignmentPattern(alignPatPos[i5], alignPatPos[j]);
      }
    }
    drawFormatBits(0); // dummy; overwritten after mask choice
    drawVersion();
  }
  function drawCodewords(cw) {
    var i = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right == 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = right - j;
          var upward = ((right + 1) & 2) == 0;
          var y = upward ? size - 1 - vert : vert;
          if (!isFunction[y][x] && i < cw.length * 8) {
            modules[y][x] = getBitOf(cw[i >>> 3], 7 - (i & 7));
            i++;
          }
        }
      }
    }
  }
  function applyMask(mask) {
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var invert;
        switch (mask) {
          case 0: invert = (x + y) % 2 == 0; break;
          case 1: invert = y % 2 == 0; break;
          case 2: invert = x % 3 == 0; break;
          case 3: invert = (x + y) % 3 == 0; break;
          case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 == 0; break;
          case 5: invert = x * y % 2 + x * y % 3 == 0; break;
          case 6: invert = (x * y % 2 + x * y % 3) % 2 == 0; break;
          default: invert = ((x + y) % 2 + x * y % 3) % 2 == 0; break;
        }
        if (!isFunction[y][x] && invert)
          modules[y][x] = !modules[y][x];
      }
    }
  }
  var PENALTY_N1 = 3, PENALTY_N2 = 3, PENALTY_N3 = 40, PENALTY_N4 = 10;
  function finderPenaltyCountPatterns(runHistory) {
    var n = runHistory[1];
    var core = n > 0 && runHistory[2] == n && runHistory[3] == n * 3 && runHistory[4] == n && runHistory[5] == n;
    return (core && runHistory[0] >= n * 4 && runHistory[6] >= n ? 1 : 0)
      + (core && runHistory[6] >= n * 4 && runHistory[0] >= n ? 1 : 0);
  }
  function finderPenaltyAddHistory(currentRunLength, runHistory) {
    if (runHistory[0] == 0) currentRunLength += size; // light border on initial run
    runHistory.pop();
    runHistory.unshift(currentRunLength);
  }
  function finderPenaltyTerminateAndCount(currentRunColor, currentRunLength, runHistory) {
    if (currentRunColor) {
      finderPenaltyAddHistory(currentRunLength, runHistory);
      currentRunLength = 0;
    }
    currentRunLength += size; // light border on final run
    finderPenaltyAddHistory(currentRunLength, runHistory);
    return finderPenaltyCountPatterns(runHistory);
  }
  function getPenaltyScore() {
    var result = 0;
    var x, y, runColor, run, runHistory;
    for (y = 0; y < size; y++) {
      runColor = false; run = 0; runHistory = [0, 0, 0, 0, 0, 0, 0];
      for (x = 0; x < size; x++) {
        if (modules[y][x] == runColor) {
          run++;
          if (run == 5) result += PENALTY_N1;
          else if (run > 5) result++;
        } else {
          finderPenaltyAddHistory(run, runHistory);
          if (!runColor) result += finderPenaltyCountPatterns(runHistory) * PENALTY_N3;
          runColor = modules[y][x];
          run = 1;
        }
      }
      result += finderPenaltyTerminateAndCount(runColor, run, runHistory) * PENALTY_N3;
    }
    for (x = 0; x < size; x++) {
      runColor = false; run = 0; runHistory = [0, 0, 0, 0, 0, 0, 0];
      for (y = 0; y < size; y++) {
        if (modules[y][x] == runColor) {
          run++;
          if (run == 5) result += PENALTY_N1;
          else if (run > 5) result++;
        } else {
          finderPenaltyAddHistory(run, runHistory);
          if (!runColor) result += finderPenaltyCountPatterns(runHistory) * PENALTY_N3;
          runColor = modules[y][x];
          run = 1;
        }
      }
      result += finderPenaltyTerminateAndCount(runColor, run, runHistory) * PENALTY_N3;
    }
    for (y = 0; y < size - 1; y++) {
      for (x = 0; x < size - 1; x++) {
        var color = modules[y][x];
        if (color == modules[y][x + 1] && color == modules[y + 1][x] && color == modules[y + 1][x + 1])
          result += PENALTY_N2;
      }
    }
    var dark = 0;
    for (y = 0; y < size; y++) {
      for (x = 0; x < size; x++) {
        if (modules[y][x]) dark++;
      }
    }
    var total = size * size;
    var kk = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
    result += kk * PENALTY_N4;
    return result;
  }

  // ---- Assemble: function patterns, codewords, best-of-8 mask ----
  drawFunctionPatterns();
  drawCodewords(allCodewords);
  var bestMask = 0;
  var minPenalty = Infinity;
  for (var m = 0; m < 8; m++) {
    applyMask(m);
    drawFormatBits(m);
    var penalty = getPenaltyScore();
    if (penalty < minPenalty) { bestMask = m; minPenalty = penalty; }
    applyMask(m); // undo (XOR)
  }
  applyMask(bestMask);
  drawFormatBits(bestMask);

  return modules;
}

/**
 * Render a QR as terminal text using half-block characters (two module rows per
 * text line), with a 2-module quiet zone. Dark modules are "on" (background),
 * matching how phone cameras expect QR contrast on a dark terminal is inverted —
 * so this emits LIGHT blocks for light modules over the terminal default, which
 * scans reliably on both dark and light terminals.
 */
function qrTerminal(text) {
  const m = qrModules(text);
  const size = m.length, border = 2, dim = size + border * 2;
  const at = (x, y) => x >= border && x < size + border && y >= border && y < size + border
    ? m[y - border][x - border] : false;
  const lines = [];
  for (let y = 0; y < dim; y += 2) {
    let line = "";
    for (let x = 0; x < dim; x++) {
      const top = at(x, y), bot = at(x, y + 1);
      // light modules are drawn (block chars), dark modules are terminal background
      line += top && bot ? " " : top ? "\u2584" : bot ? "\u2580" : "\u2588";
    }
    lines.push(line);
  }
  return lines.join("\n");
}

__x.qrModules = qrModules; __x.qrTerminal = qrTerminal;
});
__def("browser-media.mjs", function (__x, __req) {
// Browser-only media helpers used by the editor, the player and offline exports.
// No DOM objects are created when importing the engine.
const { MAX_FRAMES } = __req("graph.mjs");
const { dataUrlBytes } = __req("media.mjs");
const { MP4CAT: mp4 } = __req("mp4cat.mjs");
const { editMp4Timeline, MediaStallError, waitForMedia } = __req("browser-mp4.mjs");

/** An uploaded data URL is already local. fetch(data:...) can violate connect-src. */
async function mediaArrayBuffer(url, signal) {
  signal?.throwIfAborted();
  if (url.startsWith("data:")) {
    const { bytes } = dataUrlBytes(url);
    return bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
  }
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`could not read media (HTTP ${response.status})`);
  return response.arrayBuffer();
}

/**
 * Some browsers fail to read a local MP4 through a temporary URL, or
 * suspend it before metadata arrives. Retry that preview once with the
 * same bytes. Keep the download and the next step on the original URL.
 */
function watchLocalVideo(video) {
  const src = video?.getAttribute("src");
  // WebKit can keep showing time zero when a local clip has native loop
  // enabled. Starting again on "ended" also lets a viewer pause mid-cycle.
  if (video?.loop && /^(blob:|data:video\/)/.test(src)) {
    video.loop = false;
    video.addEventListener("ended", () => {
      if (video.isConnected && video.ended && video.currentTime !== 0) video.play().catch(() => {});
    });
  }
  // A blob can report HAVE_ENOUGH_DATA and even "playing" with a
  // zero-size picture. WebKit then ends it immediately at time zero.
  // Conversely, WebKit can expose a nonzero size after a load error.
  // Wait for both dimensions and HAVE_CURRENT_DATA.
  const dimensions = () => video.videoWidth > 0 && video.videoHeight > 0;
  const picture = () => !video.error && video.readyState >= 2 && dimensions();
  if (!src?.startsWith("blob:") || video.preload === "none") return;
  // A failure after genuine playback must not rewind the viewer.
  const pending = () => video.isConnected && video.getAttribute("src") === src &&
    video.currentTime === 0 && !picture();
  const timer = setTimeout(() => {
    // A paused, metadata-only preview can wait for Play. Keep watching
    // for the first picture or an error without copying those bytes now.
    if (video.paused && !video.error && video.readyState === 1 && dimensions()) return;
    return retry();
  }, 3000);
  function inspect() {
    if (picture()) {
      // WebKit can report a full-size picture and then fail at time zero
      // on Play. Don't copy a healthy paused clip, but keep the error
      // listener until the clock moves so the first Play can recover.
      clearTimeout(timer);
      if (video.currentTime > 0) stop();
    } else if (video.readyState >= 2) retry();
  }
  function stop() {
    clearTimeout(timer);
    video.removeEventListener("loadedmetadata", inspect);
    video.removeEventListener("loadeddata", inspect);
    video.removeEventListener("timeupdate", inspect);
    video.removeEventListener("error", retry);
  }
  async function retry() {
    stop();
    if (!pending()) return;
    try {
      const response = await fetch(src, { credentials:"omit" });
      // Avoid making large base64 copies for long recordings.
      const limit = 32 * 1024 * 1024;
      if (!response.ok || Number(response.headers.get("content-length")) > limit) return;
      const blob = await response.blob();
      if (blob.type !== "video/mp4" || blob.size > limit || !pending()) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (!pending()) return;
        const playing = !video.paused || (video.ended && video.currentTime === 0);
        video.src = reader.result;
        if (playing) video.play().catch(() => {});
      };
      reader.readAsDataURL(blob);
    } catch {
      // A closed tab or replaced result may already have released the URL.
    }
  }
  video.addEventListener("loadedmetadata", inspect);
  video.addEventListener("loadeddata", inspect);
  video.addEventListener("timeupdate", inspect);
  video.addEventListener("error", retry);
  if (picture()) inspect();
}

// A paused video can report seeked and HAVE_ENOUGH_DATA while drawImage
// still sees black or the previous picture. Listen before seeking because
// the new frame may reach the compositor before the seeked event.
async function seekPicture(video, time, signal) {
  signal?.throwIfAborted();
  const start = video.currentTime;
  let callback, fallback;
  try {
    await waitForMedia(new Promise((resolve, reject) => {
      let sought = false, presented = false;
      function frame(now, { mediaTime }) {
        // A callback for the old position can already be in flight.
        if (mediaTime > time + 1e-6 || (time > start && mediaTime <= start)) {
          callback = video.requestVideoFrameCallback(frame);
          return;
        }
        presented = true;
        if (sought) resolve();
      }
      function seeked() {
        video.onseeked = null;
        sought = true;
        if (presented) resolve();
        // The target may share the same picture as the old position.
        // Older browsers and background tabs may send no callback.
        else fallback = setTimeout(resolve, 200);
      }
      video.onerror = () => reject(new Error("The browser could not decode this video frame."));
      callback = video.requestVideoFrameCallback?.(frame);
      if (Math.abs(start - time) < 1e-6 && !video.seeking && video.readyState >= 2) seeked();
      else {
        video.onseeked = seeked;
        video.currentTime = time;
      }
    }), signal, 10000);
    if (video.seeking || video.readyState < 2) throw new Error("The video frame is not ready. Try opening the clip again.");
  } finally {
    video.onseeked = video.onerror = null;
    if (callback != null) video.cancelVideoFrameCallback(callback);
    clearTimeout(fallback);
  }
}

// Some WebKit video surfaces report ready but paint a transparent canvas.
// An opaque codec must give us opaque pixels, even for an all-black scene.
// Keep the ordinary path for browsers without a VideoFrame constructor.
function paintPicture(ctx, video, width, height) {
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(video, 0, 0, width, height);
  const transparent = () => ctx.getImageData(0, 0, 1, 1).data[3] === 0;
  if (typeof VideoFrame === "undefined" || !transparent()) return;
  const frame = new VideoFrame(video);
  try {
    ctx.drawImage(frame, 0, 0, width, height);
    if (frame.format && !frame.format.includes("A") && transparent()) {
      throw new Error("The browser could not draw this video. Try uploading an H.264 MP4 or using the Nanoodle CLI.");
    }
  } finally {
    frame.close();
  }
}

/** One download for the editor, shared player and offline app. Exact
 * ranges go straight to the bounded reader. By-time sampling tries
 * that reader on a local handle, then reuses the handle for native seeks. */
async function extractBrowserFrames(url, fields, {
  count, localize, indexedFrames, exact, onProgress, signal,
}) {
  signal?.throwIfAborted();
  if (!Number.isInteger(count) || count < 1 || count > MAX_FRAMES) throw new Error("Choose between 1 and " + MAX_FRAMES + " frames.");
  const media = exact ? { src:url } : await localize(url);
  let video;
  try {
    signal?.throwIfAborted();
    if (indexedFrames) {
      const frames = await indexedFrames(media.src, fields, {
        parseMp4:mp4.parseMp4, decodeData:dataUrlBytes, count, signal, progress:onProgress || (() => {}),
      });
      if (frames) return frames;
    }
    if (exact) throw new Error("The video reader could not load. Refresh Nanoodle and try again.");
    signal?.throwIfAborted();
    video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";
    await waitForMedia(new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error("Could not load that video."));
      video.src = media.src;
    }), signal);
    return await sampleByTime(video, fields, { count, onProgress, signal });
  } finally {
    media.revoke?.();
    if (video) {
      video.onloadedmetadata = video.onerror = null;
      video.removeAttribute("src");
      video.load();
    }
  }
}

// A zero gap or a time beyond either end repeats the boundary picture.
async function sampleByTime(video, fields, { count, onProgress, signal }) {
  const { duration, videoWidth:width, videoHeight:height } = video;
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Video has no readable duration.");
  if (!width || !height) throw new Error("Choose a video with a picture track.");
  const gap = parseFloat(fields.gap);
  const step = Number.isFinite(gap) ? Math.max(0, gap) : 0.5;
  const fromEnd = (fields.dir || "end") === "end";
  // Stay inside the last picture even at 60 or 120 fps.
  const end = Math.max(0, duration - 0.001);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently:true });
  const out = {};
  let previous, picture;
  for (let i = 0; i < count; i++) {
    signal?.throwIfAborted();
    onProgress?.("Extracting frame " + (i + 1) + "/" + count + "…");
    const time = fromEnd ? Math.max(0, end - i * step) : Math.min(end, i * step);
    if (time !== previous) {
      await seekPicture(video, time, signal);
      paintPicture(ctx, video, width, height);
      picture = canvas.toDataURL("image/jpeg", 0.9);
      if (picture === "data:,") throw new Error("This video frame is too large for the browser. Try a smaller clip.");
      previous = time;
    }
    out["frame" + (i + 1)] = picture;
  }
  return out;
}

/** Still pictures spread evenly over a clip, small, with what a page has to know of it. The twin of videoStills (video-ops.mjs). */
async function browserStills(url, { count = 16, side = 480, signal } = {}) {
  signal?.throwIfAborted();
  const { bytes, mime } = dataUrlBytes(url), src = URL.createObjectURL(new Blob([bytes], { type: mime || "video/mp4" })), video = document.createElement("video");
  try {
    video.muted = true; video.playsInline = true; video.preload = "auto";
    await waitForMedia(new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = () => reject(new Error("This browser cannot read the wired video. Use an MP4 file with H.264 video."));
      video.src = src;
    }), signal);
    const { duration, videoWidth, videoHeight } = video;
    if (!Number.isFinite(duration) || duration <= 0) throw new Error("Video has no readable duration.");
    if (!videoWidth || !videoHeight) throw new Error("Choose a video with a picture track.");
    const scale = Math.min(1, side / Math.max(videoWidth, videoHeight)), canvas = document.createElement("canvas"), stills = [];
    canvas.width = Math.max(1, Math.round(videoWidth * scale)); canvas.height = Math.max(1, Math.round(videoHeight * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    for (let i = 0; i < count; i++) {
      signal?.throwIfAborted();
      await seekPicture(video, duration * i / count, signal);
      paintPicture(ctx, video, canvas.width, canvas.height);
      stills.push(canvas.toDataURL("image/jpeg", 0.8));
    }
    return { width: videoWidth, height: videoHeight, seconds: Math.round(duration * 100) / 100, stills };
  } finally {
    video.onloadeddata = video.onerror = null; video.removeAttribute("src"); video.load();
    URL.revokeObjectURL(src);
  }
}

/** Paint one prepared clip onto the shared recording canvas, fitting the first
 * clip's aspect ratio without stretching the next shot. The editor can start a
 * decoded audio buffer here. The player mixes audio from the element directly. */
function recordCanvasClip(video, ctx, track, { skipFirst, onFirstFrame, signal } = {}) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const { width, height } = ctx.canvas;
    const scale = Math.min(width / video.videoWidth, height / video.videoHeight);
    const w = video.videoWidth * scale, h = video.videoHeight * scale;
    let finished = false, frame, timer;
    const finish = error => {
      if (finished) return;
      finished = true;
      signal?.removeEventListener("abort", abort);
      clearTimeout(timer);
      video.onended = video.onerror = video.ontimeupdate = null;
      if (frame != null) video.cancelVideoFrameCallback(frame);
      video.pause();
      if (error) reject(error);
      else resolve();
    };
    const abort = () => finish(signal.reason || new Error("recording cancelled"));
    const paint = () => {
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(video, (width-w)/2, (height-h)/2, w, h);
      track.requestFrame();
    };
    const next = (_, metadata) => {
      if (finished) return;
      try {
        if (!skipFirst || metadata.mediaTime > 0) paint();
        frame = video.requestVideoFrameCallback(next);
      } catch (error) { finish(error); }
    };
    video.ontimeupdate = () => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(new Error("The clip stopped playing. Keep this tab visible and try again.")), 30000);
    };
    video.ontimeupdate();
    video.onended = () => finish();
    video.onerror = () => finish(new Error("could not play a clip"));
    signal?.addEventListener("abort", abort, { once:true });
    try {
      // loadeddata already supplied the first frame. A short, static clip can
      // finish before its first requestVideoFrameCallback is delivered.
      if (!skipFirst) paint();
      onFirstFrame?.();
      frame = video.requestVideoFrameCallback(next);
      video.play().catch(finish);
    } catch (error) { finish(error); }
  });
}


// A successful MediaRecorder stop can produce a valid audio-only file when
// the browser never painted the canvas. Don't publish that as a finished cut.
async function verifiedVideoUrl(blob, signal) {
  const url = URL.createObjectURL(blob);
  const video = document.createElement("video");
  try {
    await new Promise((resolve, reject) => {
      const fail = () => reject(new Error("No video frames were recorded. Keep this tab visible during Combine, or join the downloads with the Nanoodle CLI."));
      signal?.throwIfAborted();
      const abort = () => done(() => reject(signal.reason));
      const timer = setTimeout(() => done(fail), 10000);
      const done = fn => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        fn();
      };
      video.onloadedmetadata = () => done(video.videoWidth && video.videoHeight ? resolve : fail);
      video.onerror = () => done(fail);
      signal?.addEventListener("abort", abort, { once:true });
      video.preload = "metadata";
      video.src = url;
    });
    return url;
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  } finally {
    video.onloadedmetadata = video.onerror = null;
    video.removeAttribute("src");
    video.load();
  }
}

/** Join preloaded clips in real time. A silent keep-alive on the destination
 * guarantees the audio clock runs even across shots with no soundtrack. */
async function recordCombinedVideo(clips, { mime, destination, buffers, dedup, onProgress, signal }) {
  signal?.throwIfAborted();
  const canvas = document.createElement("canvas");
  canvas.width = clips[0].videoWidth;
  canvas.height = clips[0].videoHeight;
  const ctx = canvas.getContext("2d", { alpha:false });
  if (!ctx || !canvas.captureStream) throw new Error("This browser can’t record a canvas.");
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0];
  let recorder;
  try {
    const audio = destination?.stream.getAudioTracks()[0];
    if (audio) stream.addTrack(audio);
    // ~0.2 bits/pixel/frame keeps the encoder running in real time at 720p.
    const rate = Math.round(canvas.width * canvas.height * 30 * 0.2);
    recorder = new MediaRecorder(stream, { mimeType:mime, videoBitsPerSecond:Math.max(3e6, Math.min(12e6, rate)) });
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
    let failure;
    recorder.onerror = e => { failure = e.error || new Error("Recording failed"); };
    const stopped = new Promise(resolve => { recorder.onstop = resolve; });
    recorder.start();
    for (const [i, video] of clips.entries()) {
      onProgress?.(`combining clip ${i + 1}/${clips.length}…`);
      let source;
      const onFirstFrame = buffers?.[i] && audio ? () => {
        source = destination.context.createBufferSource();
        source.buffer = buffers[i];
        source.connect(destination);
        source.start();
      } : null;
      try {
        await recordCanvasClip(video, ctx, track, { skipFirst:dedup && i > 0, onFirstFrame, signal });
      } finally { source?.disconnect(); }
      if (failure) throw failure;
    }
    recorder.stop();
    await waitForMedia(stopped, signal);
    if (failure) throw failure;
    return verifiedVideoUrl(new Blob(chunks, { type:mime.split(";")[0] }), signal);
  } finally {
    if (recorder?.state === "recording") recorder.stop();
    for (const t of stream.getTracks()) t.stop();
  }
}


const localSource = src => /^(?:data|blob):/.test(src);
const videoUrl = bytes => URL.createObjectURL(new Blob([bytes], { type:"video/mp4" }));

// On browsers without a recorder, give a stalled codec one fresh attempt.
// Reuse the local bytes. Never repeat a workflow step or download a clip.
async function editLocalTimeline(inputs, options) {
  try {
    return await editMp4Timeline(mp4, inputs, options);
  } catch (error) {
    if (!(error instanceof MediaStallError) || globalThis.MediaRecorder || options.signal?.aborted) throw error;
    options.onProgress?.("retrying the local edit…");
    // A second probe may report the stalled codec as unsupported. Keep
    // the original guidance instead of blaming a missing MediaRecorder.
    try {
      const bytes = await editMp4Timeline(mp4, inputs, options);
      if (bytes) return bytes;
    } catch (retryError) {
      if (options.signal?.aborted || retryError?.name === "AbortError") throw retryError;
    }
    throw error;
  }
}

function canRecordInstead(error, signal) {
  if (signal?.aborted || error?.name === "AbortError") return false;
  return !(error instanceof MediaStallError) || !!globalThis.MediaRecorder;
}

// A sandboxed player may only be allowed to play a provider URL with a
// media element. Keep it on that path. Never refetch clips on fallback.
async function combineBrowserVideos(urls, { localize, record, dedup, onProgress, signal }) {
  const handles = [];
  try {
    for (const url of urls) {
      signal?.throwIfAborted();
      handles.push(await localize(url));
    }
    if (handles.every(h => localSource(h.src))) {
      try {
        const inputs = [];
        for (const h of handles) inputs.push(new Uint8Array(await mediaArrayBuffer(h.src, signal)));
        if (inputs.every(b => mp4.isMp4(b))) {
          if (!dedup && mp4.mp4ParamsMatch(inputs)) {
            // Never drop a keyframe on the lossless path.
            onProgress?.("combining clips…");
            return videoUrl(mp4.concatMp4(inputs, { dedup:false }));
          }
          const bytes = await editLocalTimeline(inputs, { dedup, onProgress, signal });
          if (bytes) return videoUrl(bytes);
        }
      } catch (error) {
        if (!canRecordInstead(error, signal)) throw error;
        // Unsupported sample table or codec. The recorder may still play it.
      }
    }
    signal?.throwIfAborted();
    return await record(handles, dedup, onProgress);
  } finally { for (const h of handles) h.revoke?.(); }
}

async function tryTimedSoundtrack(video, audio, loop, signal) {
  signal?.throwIfAborted();
  if (!localSource(video) || !localSource(audio) || !globalThis.AudioEncoder) return null;
  try {
    const input = new Uint8Array(await mediaArrayBuffer(video, signal));
    if (!mp4.isMp4(input)) return null;
    const music = new Uint8Array(await mediaArrayBuffer(audio, signal));
    const bytes = await editLocalTimeline([input], { music, loop, signal });
    if (bytes) return videoUrl(bytes);
  } catch (error) {
    if (!canRecordInstead(error, signal)) throw error;
  }
  return null;
}

__x.mediaArrayBuffer = mediaArrayBuffer; __x.watchLocalVideo = watchLocalVideo; __x.extractBrowserFrames = extractBrowserFrames; __x.browserStills = browserStills; __x.recordCombinedVideo = recordCombinedVideo; __x.combineBrowserVideos = combineBrowserVideos; __x.tryTimedSoundtrack = tryTimedSoundtrack;
});
__def("mp4cat.mjs", function (__x, __req) {
/**
 * MP4 reader and writer shared by the CLI, editor, player and offline apps.
 * Copy compressed samples without decoding when the track settings match
 * and all frames should be kept. The edit list says where a track starts:
 * a picture track with B-frames and an AAC track both begin a little late.
 */
const MP4CAT = (()=>{
const fourcc = (dv, p) => String.fromCharCode(dv.getUint8(p), dv.getUint8(p+1), dv.getUint8(p+2), dv.getUint8(p+3));

function walk(dv, start, end){
  const out = [];
  let p = start;
  while(p + 8 <= end){
    let size = dv.getUint32(p);
    const type = fourcc(dv, p+4);
    let hs = 8;
    if(size === 1){ size = Number(dv.getBigUint64(p+8)); hs = 16; }
    else if(size === 0){ size = end - p; }
    if(size < 8 || p + size > end) break;
    out.push({ type, start: p, end: p+size, body: p+hs });
    p += size;
  }
  return out;
}
const find = (boxes, type) => boxes.find(b => b.type === type);

// Scan a byte range for a box of the given 4cc and return its bytes (used to pull avcC/esds out of
// an stsd for the match gate — the surrounding sample entry can carry clip-specific boxes like btrt).
function scanForBox(u8, type){
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  for(let p=0; p+8<=u8.length; p++){
    if(fourcc(dv, p+4) === type){
      const size = dv.getUint32(p);
      if(size >= 8 && p + size <= u8.length) return u8.slice(p, p+size);
    }
  }
  return null;
}

// The part of a track that plays, in its own ticks: { start, end }, null without an edit list, or
// { complex: true } for edits this file does not carry over (a pause before the track, cuts, speed).
function readEdit(dv, trakBoxes, moovBoxes, timescale){
  const edts = find(trakBoxes, "edts");
  const list = edts && find(walk(dv, edts.body, edts.end), "elst");
  if(!list) return null;
  const v = dv.getUint8(list.body);
  const mvhd = find(moovBoxes, "mvhd");
  const movieScale = mvhd && dv.getUint32(mvhd.body + (dv.getUint8(mvhd.body) === 1 ? 20 : 12));
  if(v > 1 || dv.getUint32(list.body + 4) !== 1 || !movieScale) return { complex: true };
  const duration = v ? Number(dv.getBigUint64(list.body + 8)) : dv.getUint32(list.body + 8);
  const start = v ? Number(dv.getBigInt64(list.body + 16)) : dv.getInt32(list.body + 12);
  const rate = dv.getInt32(list.body + (v ? 24 : 16));
  if(start < 0 || rate !== 65536 || !Number.isSafeInteger(duration) || !Number.isSafeInteger(start)) return { complex: true };
  // Zero is how a file written in one go says "to the end".
  return { start, end: duration ? start + duration * timescale / movieScale : Infinity };
}
function simpleEdit(track){
  if(track.edit?.complex) throw new Error("complex MP4 edits are not supported");
  return track.edit || { start: -Infinity, end: Infinity };
}
// Where a track starts playing, for a join that keeps every frame.
function joinStart(track){
  const { start, end } = simpleEdit(track);
  if(track.kind === "video"){
    let at = 0;
    for(const s of track.samples){
      const shown = at + s.cts;
      if(shown < start || shown >= end) throw new Error("the MP4 hides some of its frames");
      at += s.dur;
    }
  }
  return Math.max(0, start);
}

// Parse one mp4 into { tracks:[{kind, timescale, stsdRaw, samples:[{offset,size,dur,cts,sync}], width, height, edit}] }
function parseMp4(u8, indexed){
  // Array.map passes an index as its second argument. Only the exact-frame path opts in.
  indexed = indexed === true;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const top = walk(dv, 0, u8.byteLength);
  if(top.some(b=>b.type==="moof")) throw new Error("fragmented MP4 is not supported");
  const moov = find(top, "moov");
  if(!moov) throw new Error("no moov");
  const moovBoxes = walk(dv, moov.body, moov.end);
  const traks = moovBoxes.filter(b => b.type === "trak");
  const tracks = [];
  for(const trak of traks){
    const tb = walk(dv, trak.body, trak.end);
    const mdia = find(tb, "mdia"); if(!mdia) continue;
    const mb = walk(dv, mdia.body, mdia.end);
    const mdhd = find(mb, "mdhd");
    const hdlr = find(mb, "hdlr");
    const mdhdV1 = dv.getUint8(mdhd.body) === 1;
    // v0: [ver/flags 4][ctime 4][mtime 4][timescale 4]; v1: [ver/flags 4][ctime 8][mtime 8][timescale 4]
    const timescale = dv.getUint32(mdhd.body + (mdhdV1 ? 20 : 12));
    const handler = fourcc(dv, hdlr.body + 8); // after ver/flags(4)+pre_defined(4)
    const kind = handler === "vide" ? "video" : handler === "soun" ? "audio" : handler;
    if(indexed && kind!=="video") continue;
    const minf = find(mb, "minf"); const minfB = walk(dv, minf.body, minf.end);
    const stbl = find(minfB, "stbl"); const sb = walk(dv, stbl.body, stbl.end);
    const stsd = find(sb, "stsd");
    const stsdRaw = u8.slice(stsd.start, stsd.end); // whole stsd box, copied verbatim into output
    // codec config only (SPS/PPS or audio decoder config) — the equality signal for the match gate,
    // excluding clip-specific sample-entry boxes (btrt etc) that differ by content.
    const codecCfg = scanForBox(stsdRaw, kind==="video" ? "avcC" : "esds")
                  || scanForBox(stsdRaw, "hvcC") || scanForBox(stsdRaw, "vpcC") || scanForBox(stsdRaw, "av1C");
    // video dims from tkhd
    let width = 0, height = 0;
    const tkhd = find(tb, "tkhd");
    // Our writer emits an identity display matrix. Decode rotated phone video
    // with a player or FFmpeg so a portrait shot does not turn sideways.
    const transformed = kind === "video" && (!tkhd || tkhd.end - tkhd.body < 44 ||
      [65536,0,0,0,65536,0,0,0,1073741824].some((v,i)=>dv.getInt32(tkhd.end - 44 + 4*i) !== v));
    if(tkhd && kind === "video"){ width = dv.getUint16(tkhd.end - 8) ; height = dv.getUint16(tkhd.end - 4); }
    // audio rate/channels from the mp4a sample entry (esds carries clip-specific bitrate, so it's not
    // a stable equality signal — rate+channels is what decides concat compatibility).
    let channels = 0, sampleRate = 0;
    if(kind === "audio"){ const mp4a = scanForBox(stsdRaw, "mp4a"); if(mp4a){ const adv = new DataView(mp4a.buffer, mp4a.byteOffset, mp4a.byteLength); channels = adv.getUint16(24); sampleRate = adv.getUint16(32); } }

    // --- sample tables ---
    const stts = find(sb, "stts"), stsc = find(sb, "stsc"), stsz = find(sb, "stsz");
    const stco = find(sb, "stco"), co64 = find(sb, "co64"), ctts = find(sb, "ctts"), stss = find(sb, "stss");

    // stsz
    const stszSampleSize = dv.getUint32(stsz.body + 4);
    const sampleCount = dv.getUint32(stsz.body + 8);
    if(indexed && sampleCount > 20000) throw new Error("video exceeds 20,000 source frames");
    if(!sampleCount || sampleCount > 1000000 || sampleCount > u8.length ||
       (stszSampleSize === 0 && stsz.body + 12 + sampleCount*4 > stsz.end))
      throw new Error("unsupported MP4 sample table");
    const sizes = new Array(sampleCount);
    if(stszSampleSize === 0){ for(let i=0;i<sampleCount;i++) sizes[i] = dv.getUint32(stsz.body + 12 + i*4); }
    else sizes.fill(stszSampleSize);

    // stts -> per-sample duration
    const sttsN = dv.getUint32(stts.body + 4);
    const durs = new Array(sampleCount); let si = 0;
    for(let e=0;e<sttsN;e++){ const cnt = dv.getUint32(stts.body + 8 + e*8); const delta = dv.getUint32(stts.body + 12 + e*8); for(let k=0;k<cnt && si<sampleCount;k++) durs[si++] = delta; }
    while(si < sampleCount) durs[si++] = durs[si-2] || 0;

    // ctts -> per-sample composition offset (may be signed in v1; treat as int32)
    const cts = new Array(sampleCount).fill(0);
    if(ctts){ const n = dv.getUint32(ctts.body + 4); let ci = 0; for(let e=0;e<n;e++){ const cnt = dv.getUint32(ctts.body + 8 + e*8); const off = dv.getInt32(ctts.body + 12 + e*8); for(let k=0;k<cnt && ci<sampleCount;k++) cts[ci++] = off; } }

    // stss -> sync set (1-based). absent => all sync
    let syncSet = null;
    if(stss){ syncSet = new Set(); const n = dv.getUint32(stss.body + 4); for(let e=0;e<n;e++) syncSet.add(dv.getUint32(stss.body + 8 + e*4)); }

    // chunk offsets
    const co = stco || co64; const is64 = !!co64;
    const coN = dv.getUint32(co.body + 4);
    if(!coN || coN > sampleCount || co.body + 8 + coN*(is64 ? 8 : 4) > co.end) throw new Error("invalid MP4 chunk count");
    const chunkOffsets = new Array(coN);
    for(let e=0;e<coN;e++) chunkOffsets[e] = is64 ? Number(dv.getBigUint64(co.body + 8 + e*8)) : dv.getUint32(co.body + 8 + e*4);

    // stsc -> samples per chunk
    const stscN = dv.getUint32(stsc.body + 4);
    if(!stscN || stscN > coN || stsc.body + 8 + stscN*12 > stsc.end) throw new Error("invalid MP4 sample mapping");
    const stscEntries = [];
    for(let e=0;e<stscN;e++) stscEntries.push({ first: dv.getUint32(stsc.body + 8 + e*12), spc: dv.getUint32(stsc.body + 12 + e*12) });

    // compute per-sample file offset
    const samples = [];
    let sIdx = 0, run = 0;
    for(let c=0;c<coN;c++){
      // samples in this chunk = spc from the applicable stsc entry
      while(run + 1 < stscEntries.length && stscEntries[run+1].first <= c+1) run++;
      const spc = stscEntries[run].spc;
      let off = chunkOffsets[c];
      for(let k=0;k<spc && sIdx<sampleCount;k++){
        if(off + sizes[sIdx] > u8.length) throw new Error("incomplete MP4 footage");
        samples.push({ offset: off, size: sizes[sIdx], dur: durs[sIdx], cts: cts[sIdx], sync: syncSet ? syncSet.has(sIdx+1) : true });
        off += sizes[sIdx];
        sIdx++;
      }
    }
    if(samples.length !== sampleCount) throw new Error("sample count mismatch " + samples.length + "/" + sampleCount);
    tracks.push({ kind, timescale, stsdRaw, codecCfg, samples, width, height, channels, sampleRate, transformed });
    const track = tracks.at(-1);
    track.edit = readEdit(dv, tb, moovBoxes, timescale);
    if(indexed){
      const { start, end } = simpleEdit(track);
      track.editStart = start; track.editEnd = end;
      break;
    }
  }
  return { tracks };
}

// ---- box writers ----
const enc = (s) => Uint8Array.from(s, c => c.charCodeAt(0));
function u32(n){ const a = new Uint8Array(4); new DataView(a.buffer).setUint32(0, n>>>0); return a; }
function u16(n){ const a = new Uint8Array(2); new DataView(a.buffer).setUint16(0, n & 0xffff); return a; }
function concat(arrs){ let len=0; for(const a of arrs) len += a.length; const out = new Uint8Array(len); let p=0; for(const a of arrs){ out.set(a, p); p += a.length; } return out; }
function box(type, ...payload){ const body = concat(payload); return concat([u32(body.length + 8), enc(type), body]); }
function fullbox(type, version, flags, ...payload){ return box(type, Uint8Array.from([version, (flags>>16)&255, (flags>>8)&255, flags&255]), ...payload); }

function rle(values){ // -> [count,val] runs, returns entries array of Uint8Array pairs
  const runs = []; let i=0;
  while(i<values.length){ let j=i+1; while(j<values.length && values[j]===values[i]) j++; runs.push([j-i, values[i]]); i=j; }
  return runs;
}

// When the last picture or sound ends. With B-frames that is later than the sum of the lengths.
function shownUntil(samples){
  let at = 0, end = 0;
  for(const s of samples){ end = Math.max(end, at + s.cts + s.dur); at += s.dur; }
  return end;
}
const ticks = (samples) => samples.reduce((sum, s) => sum + s.dur, 0);

// Start each clip's sound with its picture. Sound comes in packets that never end exactly where the
// picture does, and each AAC clip begins with a silent one, so without this the delay grows with
// every clip. Packets past the end of a picture go; a sound that ends early leaves a pause.
function followPicture(sound, video){
  let shown = 0, at = 0;
  for(let i=0; i<sound.clips.length; i++){
    if(i){
      const wanted = Math.round(shown * sound.timescale / video.timescale) + sound.start - sound.clips[i].start;
      const before = sound.clips[i-1].samples;
      while(before.length > 1 && at - wanted > before.at(-1).dur / 2) at -= before.pop().dur;
      const last = before.at(-1);
      if(wanted - at > last.dur / 2){ last.dur += wanted - at; at = wanted; }
    }
    at += ticks(sound.clips[i].samples);
    shown += ticks(video.clips[i].samples);
  }
}

// Concatenate. buffers: array of Uint8Array (whole mp4 files). opts.dedup drops each later clip's first video sample.
function concatMp4(buffers, opts){
  const dedup = !!(opts && opts.dedup);
  const parsed = buffers.map(parseMp4);
  // gather track kinds present in clip0
  const base = parsed[0];
  const outTracks = [];
  for(let ti=0; ti<base.tracks.length; ti++){
    const kind = base.tracks[ti].kind;
    if(kind !== "video" && kind !== "audio") continue;
    const outTs = base.tracks[ti].timescale;
    const merged = { kind, timescale: outTs, stsdRaw: base.tracks[ti].stsdRaw, width: base.tracks[ti].width, height: base.tracks[ti].height,
      start: joinStart(base.tracks[ti]), clips: [] };
    for(let ci=0; ci<parsed.length; ci++){
      const t = parsed[ci].tracks.find(x => x.kind === kind);
      if(!t){ throw new Error("clip "+ci+" missing "+kind+" track"); }
      const scale = outTs / t.timescale;
      const start = Math.round(joinStart(t)*scale);
      // Pictures of every clip are shown as late after decoding as those of the first.
      const shift = kind==="video" ? merged.start - start : 0;
      let list = t.samples;
      if(dedup && kind==="video" && ci>0) list = list.slice(1);
      merged.clips.push({ start, samples: list.map(s => (
        { bufIdx: ci, offset: s.offset, size: s.size, dur: Math.round(s.dur*scale), cts: Math.round(s.cts*scale) + shift, sync: s.sync })) });
    }
    outTracks.push(merged);
  }

  const video = outTracks.find(t => t.kind === "video");
  for(const t of outTracks) if(t !== video && video) followPicture(t, video);
  for(const t of outTracks) t.samples = t.clips.flatMap(c => c.samples);
  return muxTracks(buffers, outTracks);
}

// Both a lossless concat and a newly encoded sprite track use the same muxer.
function muxTracks(buffers, outTracks, fastStart = false) {
  // Build mdat first so chunk offsets are known. Layout: ftyp + mdat + moov.
  const ftyp = box("ftyp", enc("isom"), u32(0x200), enc("isomiso2avc1mp41"));
  // assemble mdat data, recording each sample's absolute offset
  const mdatParts = [];
  let cursor = ftyp.length + 8; // 8 = mdat header
  for(const t of outTracks){
    for(const s of t.samples){
      s.newOffset = cursor;
      const src = buffers[s.bufIdx].subarray(s.offset, s.offset + s.size);
      mdatParts.push(src);
      cursor += s.size;
    }
  }
  if(cursor > 0xffffffff) throw new Error("MP4 exceeds 32-bit chunk offsets");
  const mdatHeader = concat([u32(cursor - ftyp.length), enc("mdat")]);

  let moov = movieBox(outTracks, 0);
  if (cursor + moov.length > 0xffffffff) throw new Error("MP4 exceeds 32-bit file size");
  if (fastStart) {
    // All chunk offsets are fixed-width stco entries. Moving moov in
    // front of mdat shifts each entry by exactly the size of moov.
    moov = movieBox(outTracks, moov.length);
    return concat([ftyp, moov, mdatHeader, ...mdatParts]);
  }
  return concat([ftyp, mdatHeader, ...mdatParts, moov]);
}

function movieBox(outTracks, chunkShift) {
  const mvTimescale = 1000;
  let maxDurMs = 0;
  const trakBoxes = [];
  let trackId = 1;
  for(const t of outTracks){
    const totalTicks = ticks(t.samples);
    const start = t.start || 0;
    const durMs = Math.round((start ? shownUntil(t.samples) - start : totalTicks) / t.timescale * mvTimescale);
    if(durMs > maxDurMs) maxDurMs = durMs;

    // stbl children
    const sttsRuns = rle(t.samples.map(s=>s.dur));
    const stts = fullbox("stts", 0, 0, u32(sttsRuns.length), ...sttsRuns.map(r=>concat([u32(r[0]), u32(r[1])])));
    const stsz = fullbox("stsz", 0, 0, u32(0), u32(t.samples.length), ...t.samples.map(s=>u32(s.size)));
    const stsc = fullbox("stsc", 0, 0, u32(1), concat([u32(1), u32(1), u32(1)]));
    const stco = fullbox("stco", 0, 0, u32(t.samples.length), ...t.samples.map(s=>u32(s.newOffset + chunkShift)));
    const children = [t.stsdRaw, stts];
    if(t.kind==="video"){
      const anyCts = t.samples.some(s=>s.cts!==0);
      if(anyCts){ const cttsRuns = rle(t.samples.map(s=>s.cts)); children.push(fullbox("ctts", t.samples.some(s=>s.cts<0) ? 1 : 0, 0, u32(cttsRuns.length), ...cttsRuns.map(r=>concat([u32(r[0]), u32(r[1]>>>0)])))); }
      const syncIdx = []; t.samples.forEach((s,i)=>{ if(s.sync) syncIdx.push(i+1); });
      if(syncIdx.length && syncIdx.length !== t.samples.length) children.push(fullbox("stss", 0, 0, u32(syncIdx.length), ...syncIdx.map(u32)));
    }
    children.push(stsc, stsz, stco);
    const stbl = box("stbl", ...children);

    const mediaHeader = t.kind==="video"
      ? box("vmhd", Uint8Array.from([0,0,0,1]), new Uint8Array(8))
      : box("smhd", new Uint8Array(8));
    const dref = fullbox("dref", 0, 0, u32(1), fullbox("url ", 0, 1));
    const dinf = box("dinf", dref);
    const minf = box("minf", mediaHeader, dinf, stbl);

    const hdlrName = enc(t.kind==="video" ? "VideoHandler\0" : "SoundHandler\0");
    const hdlr = fullbox("hdlr", 0, 0, u32(0), enc(t.kind==="video"?"vide":"soun"), new Uint8Array(12), hdlrName);
    const mdhd = fullbox("mdhd", 0, 0, u32(0), u32(0), u32(t.timescale), u32(totalTicks), Uint8Array.from([0x55,0xc4,0,0]));
    const mdia = box("mdia", mdhd, hdlr, minf);

    // tkhd (enabled+in_movie flags=7)
    const w = (t.width||0), h = (t.height||0);
    const tkhdBody = concat([
      u32(0), u32(0), u32(trackId), u32(0), u32(durMs),
      new Uint8Array(8), u16(0), u16(0), u16(t.kind==="audio"?0x0100:0), u16(0),
      // matrix
      concat([u32(0x00010000),u32(0),u32(0),u32(0),u32(0x00010000),u32(0),u32(0),u32(0),u32(0x40000000)]),
      u32(w<<16), u32(h<<16)
    ]);
    const tkhd = fullbox("tkhd", 0, 7, tkhdBody);
    const edts = start ? [box("edts", fullbox("elst", 0, 0, u32(1), u32(durMs), u32(start), u32(0x00010000)))] : [];
    trakBoxes.push(box("trak", tkhd, ...edts, mdia));
    trackId++;
  }
  const mvhd = fullbox("mvhd", 0, 0, u32(0), u32(0), u32(mvTimescale), u32(maxDurMs),
    u32(0x00010000), u16(0x0100), u16(0), new Uint8Array(8),
    concat([u32(0x00010000),u32(0),u32(0),u32(0),u32(0x00010000),u32(0),u32(0),u32(0),u32(0x40000000)]),
    new Uint8Array(24), u32(trackId));
  return box("moov", mvhd, ...trakBoxes);
}

// quick sniff
function isMp4(u8){ if(u8.length<12) return false; const dv=new DataView(u8.buffer,u8.byteOffset,u8.byteLength); return fourcc(dv,4)==="ftyp"; }

function bytesEqual(a, b){ if(!a || !b || a.length !== b.length) return false; for(let i=0;i<a.length;i++) if(a[i]!==b[i]) return false; return true; }

// Strict gate: every clip must have the same track shape and byte-identical codec config
// (avcC / esds live in stsd). A false positive silently corrupts output, so default to NO on any doubt.
function mp4ParamsMatch(bufs){
  try{
    if(bufs.length < 2) return false;
    const ps = bufs.map(parseMp4);
    const sig = (p)=>{
      const vids = p.tracks.filter(t=>t.kind==="video");
      const auds = p.tracks.filter(t=>t.kind==="audio");
      if(vids.length !== 1 || vids[0].transformed) return null;
      if(auds.length > 1) return null;
      [...vids, ...auds].forEach(joinStart);
      return { v: vids[0], a: auds[0] || null, na: auds.length };
    };
    const base = sig(ps[0]); if(!base) return false;
    for(let i=1;i<ps.length;i++){
      const s = sig(ps[i]); if(!s) return false;
      if(s.na !== base.na) return false;                 // all-or-none audio
      if(s.v.width !== base.v.width || s.v.height !== base.v.height) return false;
      if(!bytesEqual(s.v.codecCfg, base.v.codecCfg)) return false;   // same video SPS/PPS (avcC)
      if(base.a && (s.a.sampleRate !== base.a.sampleRate || s.a.channels !== base.a.channels)) return false; // audio concat-compatible
    }
    return true;
  }catch(e){ return false; }
}
// A single AVC track, with one length-prefixed NAL per sample. Keep the
// visual sample entry and AVC decoder configuration in the sample table.
function muxAvc(samples, width, height, seconds, sps, pps) {
  const avcC = box("avcC", Uint8Array.of(1, sps[1], sps[2], sps[3], 0xff, 0xe1),
    u16(sps.length), sps, Uint8Array.of(1), u16(pps.length), pps);
  const avc1 = box("avc1", new Uint8Array(6), u16(1), new Uint8Array(16),
    u16(width), u16(height), u32(0x00480000), u32(0x00480000), u32(0),
    u16(1), new Uint8Array(32), u16(24), u16(0xffff), avcC);
  // Long source animations must also fit the version-0 mdhd duration field.
  const timescale = Math.min(90000, Math.floor(0xffffffff / seconds));
  const total = Math.round(seconds * timescale);
  const buffers = samples.map(s => s.bytes);
  const entries = samples.map((s, i) => ({
    bufIdx: i, offset: 0, size: s.bytes.length, cts: 0, sync: s.sync,
    dur: Math.round((i + 1) * total / samples.length) - Math.round(i * total / samples.length)
  }));
  return muxTracks(buffers, [{kind:"video", width, height, timescale,
    stsdRaw:fullbox("stsd", 0, 0, u32(1), avc1), samples:entries}], true);
}
  return { concatMp4, isMp4, mp4ParamsMatch, parseMp4, muxAvc,
    writer:{ box, fullbox, u16, u32, writeMp4:muxTracks } };
})();


__x.MP4CAT = MP4CAT;
__x.default = MP4CAT;
});
__def("deadline.mjs", function (__x, __req) {
const { NanoodleError } = __req("errors.mjs");

const MAX_TIMEOUT_MS = 2_147_483_647;

function normalizeTimeoutMs(value, label) {
  const ms = typeof value === "string" ? Number(value) : value ?? 0;
  // A nonzero decimal string can round down to zero during conversion.
  const underflow = ms === 0 && typeof value === "string" && /[1-9]/.test(value.split(/[eE]/, 1)[0]);
  if (!Number.isFinite(ms) || ms < 0 || ms > MAX_TIMEOUT_MS || underflow) {
    throw new NanoodleError(`${label} expects milliseconds between 0 and ${MAX_TIMEOUT_MS}`, { code: "invalid-timeout" });
  }
  return ms === 0 ? null : ms;
}

// Keep the absolute deadline alongside the real signal. The timer wakes idle
// work, while I/O and completion checks also catch an overdue timer when
// synchronous code or a chain of microtasks keeps the event loop busy.
const checks = new WeakMap();

function startDeadline(controller, timeoutMs, message, parentSignal, code = "timeout") {
  const until = timeoutMs == null ? Infinity : performance.now() + timeoutMs;
  const expire = () => controller.abort(new NanoodleError(typeof message === "function" ? message() : message, { code }));
  const signal = controller.signal;
  checks.set(signal, () => {
    enforceDeadline(parentSignal);
    if (!signal.aborted && performance.now() >= until) expire();
  });
  return timeoutMs == null ? null : setTimeout(expire, Math.ceil(timeoutMs));
}

function enforceDeadline(signal) {
  checks.get(signal)?.();
}

/** Why the signal aborted, to throw from interrupted work. A caller's own Error is passed on as it is. */
function abortReason(signal) {
  const { reason } = signal;
  if (reason instanceof Error) return reason;
  return new NanoodleError(reason != null && reason !== "" ? String(reason) : "run aborted", { code: "aborted" });
}

/**
 * The same, as a run reports it: always with a word for a code. An error that already carries one
 * (the run's own timeout, a host's own limit) is kept. A DOMException's numeric code is not one, so
 * a plain abort() becomes "aborted" and AbortSignal.timeout() "timeout", with the reason as cause.
 */
function reportedAbort(signal) {
  const reason = abortReason(signal);
  if (typeof reason.code === "string") return reason;
  return new NanoodleError(reason.message || "run aborted",
    { code: reason.name === "TimeoutError" ? "timeout" : "aborted", cause: reason });
}

function throwIfAborted(signal) {
  enforceDeadline(signal);
  if (signal?.aborted) throw abortReason(signal);
}

/** The promise, or the abort when that comes first. For work that may ignore its signal. */
function orAborted(promise, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortReason(signal));
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

/**
 * For long loops over pixels: await the returned function every row or picture. It lets timers and
 * other steps run when the loop has held the thread for a frame's time, and throws once the signal
 * has aborted.
 */
function breather(signal) {
  let since = performance.now();
  return async () => {
    if (performance.now() - since >= 16) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      since = performance.now();
    }
    throwIfAborted(signal);
  };
}

__x.normalizeTimeoutMs = normalizeTimeoutMs; __x.startDeadline = startDeadline; __x.enforceDeadline = enforceDeadline; __x.abortReason = abortReason; __x.reportedAbort = reportedAbort; __x.throwIfAborted = throwIfAborted; __x.orAborted = orAborted; __x.breather = breather;
});
__def("input-wires.mjs", function (__x, __req) {
const { isBranchDecider } = __req("branches.mjs");

const COMPETING_INPUT_WIRES = "competing-input-wires";

/** One logical input can receive one value. Repeated copies of a wire share a supplier. */
function competingInputIssues(links) {
  const inputs = new Map();
  for (const { from, to } of links) {
    const inputKey = JSON.stringify([to.node, to.port]);
    if (!inputs.has(inputKey)) inputs.set(inputKey, { to, sources: new Set() });
    inputs.get(inputKey).sources.add(`${from.node}.${from.port}`);
  }
  const issues = [];
  for (const { to, sources } of inputs.values()) {
    if (sources.size < 2) continue;
    const suppliers = [...sources].sort().join(", ");
    issues.push(`input ${to.node}.${to.port} has competing wires from ${suppliers}. Leave one active wire for this input.`);
  }
  return issues.sort();
}

function canOmitOutput(node, port) {
  if (node.type === "endpoint" || node.type === "render3d" || node.type === "vframes") return true;
  if (node.type === "model3d") return port !== "model";
  if (["tvideo", "ivideo", "vedit"].includes(node.type)) return port !== "video";
  if (node.type === "sprite-stack-render") return port === "video";
  return port === "layers" && (node.type === "edit" || node.type === "inpaint");
}

/**
 * Steps a run may never reach, because a closed gate or an unchosen branch upstream can switch
 * them off. The Decide that does the switching always runs, so it is not one of them.
 */
function conditionalNodes(graph, order, branches, fieldsFor = node => node.fields) {
  const inbound = linksBy("to", graph, order);
  const conditional = new Set(), gates = new Set();
  for (const node of order) {
    const links = inbound.get(node.id);
    if (branches?.isRouted(node.id) || links.some(({ from }) => gates.has(from.node) || conditional.has(from.node))) {
      conditional.add(node.id);
      continue;
    }
    if (node.type !== "decide" || isBranchDecider(node)) continue;
    const fields = fieldsFor(node);
    const canEnable = fields.gate === true || fields.gate === "true" || links.some(link => link.to.port === "gate");
    const canBeYesNo = fields.mode === "yesno" || links.some(link => link.to.port === "mode");
    if (canEnable && canBeYesNo) gates.add(node.id);
  }
  return conditional;
}

/** node id → the wires that arrive at it ("to") or leave it ("from"), in graph order. */
function linksBy(end, graph, nodes = graph.nodes) {
  const byNode = new Map(nodes.map(node => [node.id, []]));
  for (const link of graph.links) byNode.get(link[end].node)?.push(link);
  return byNode;
}

/** Defer to the run when an upstream output or the consumer can be inactive. */
function staticCompetingInputIssues(graph, order, branches, fieldsFor = node => node.fields,
  conditional = conditionalNodes(graph, order, branches, fieldsFor)) {
  const byId = new Map(order.map(node => [node.id, node]));
  return competingInputIssues(graph.links.filter(link => {
    const supplier = byId.get(link.from.node);
    return byId.has(link.to.node) && !conditional.has(link.to.node) && supplier && !supplier.unknown
      && fieldsFor(supplier).onError !== "skip" && !canOmitOutput(supplier, link.from.port);
  }));
}

__x.COMPETING_INPUT_WIRES = COMPETING_INPUT_WIRES; __x.competingInputIssues = competingInputIssues; __x.conditionalNodes = conditionalNodes; __x.linksBy = linksBy; __x.staticCompetingInputIssues = staticCompetingInputIssues;
});
__def("endpoint.mjs", function (__x, __req) {
/**
 * 🔌 Custom endpoint — POST a NanoGPT-shaped body to a URL the graph names.
 * Twin of the editor/play helpers (index.html runEndpoint). The request goes
 * straight to that URL: never the NanoGPT client, never the API key.
 * Custom auth is only fields.auth. http is allowed for loopback and LAN;
 * a public host must be https.
 */
const { NanoodleError } = __req("errors.mjs");
const { throwIfAborted } = __req("deadline.mjs");
const { fetchAtHome, patientOptions, SUBMIT_TIMEOUT_MS, withinLimit } = __req("http.mjs");
const { b64ImageMime, bytesToBase64, bytesToDataUrl, downloadMedia, isPageType, sniffMime } = __req("media.mjs");
const { wiredText } = __req("values.mjs");

const ENDPOINT_DEF_URL = "http://127.0.0.1:8787/v1/chat/completions";
/** The endpoint answered, but with nothing this mode can use. */
const noResult = (message) => new NanoodleError(message, { code: "empty-result" });

const ENDPOINT_MODES = ["chat", "image", "video", "audio", "json"];

function endpointOutPort(n, out) {
  // Inspection knows the authored route. At runtime the parser already selected
  // the primary port, including mode/URL wires and per-run settings overrides.
  const emitted = out && ["text", "image", "video", "audio"].find(name => Object.hasOwn(out, name));
  const mode = emitted || endpointResolveTarget(n).mode;
  const name = mode === "chat" || mode === "json" ? "text" : mode;
  return { name, type: name };
}

function endpointIsLoopbackHost(host) {
  const h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "127.0.0.1" || h === "::1";
}

function endpointIsPrivateIPv4(host) {
  const p = String(host || "").split(".");
  if (p.length !== 4) return false;
  if (!p.every((x) => /^\d+$/.test(x) && +x >= 0 && +x <= 255)) return false;
  const a = +p[0], b = +p[1];
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

function endpointUrlOk(url) {
  const s = String(url || "").trim();
  if (!s) return "URL required — set the custom endpoint URL";
  let u;
  try { u = new URL(s); } catch {
    return "that URL isn’t allowed — use http://localhost, 127.0.0.1, a LAN host, or https";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return "that URL isn’t allowed — use http://localhost, 127.0.0.1, a LAN host, or https";
  }
  if (u.username || u.password) {
    return "that URL isn’t allowed — don’t put credentials in the URL; use the Authorization field";
  }
  if (u.protocol === "https:") return true;
  const host = u.hostname;
  if (endpointIsLoopbackHost(host) || endpointIsPrivateIPv4(host) || /\.local$/i.test(host)) return true;
  return "that URL isn’t allowed — http is only for localhost, 127.0.0.1, or a LAN host; use https for a public host";
}

function endpointHeaders(auth) {
  const headers = { "Content-Type": "application/json" };
  const a = String(auth || "").trim();
  if (a) headers.Authorization = /\s/.test(a) ? a : ("Bearer " + a);
  return headers;
}

function endpointPrompt(n, inp) {
  inp = inp || {};
  const v = inp.prompt != null ? inp.prompt : (inp.text != null ? inp.text : (n.fields && n.fields.prompt));
  return String(v == null ? "" : v).trim();
}

function endpointIsPath(s) {
  const raw = String(s == null ? "" : s).trim();
  if (!raw || raw.charAt(0) !== "/") return false;
  if (raw.length < 2) return false;
  if (/[\s\u00b7|\u2022]/.test(raw)) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) return false;
  return true;
}

function endpointJoinPath(base, path) {
  const u = new URL(String(base || "").trim());
  let p = String(path || "").trim();
  if (p.charAt(0) !== "/") p = "/" + p;
  const q = p.indexOf("?");
  if (q >= 0) { u.pathname = p.slice(0, q); u.search = p.slice(q); }
  else { u.pathname = p; u.search = ""; }
  return u.toString();
}

/** Without a trailing note, as in "/post (default)". Loops, because a pattern takes ages on many spaces. */
function withoutNote(s) {
  const text = s.trim();
  if (!text.endsWith(")")) return text;
  const inside = text.lastIndexOf(")", text.length - 2) + 1;
  for (let i = text.indexOf("(", inside); i >= 0; i = text.indexOf("(", i + 1)) {
    if (i > 0 && /\s/.test(text[i - 1])) return text.slice(0, i).trim();
  }
  return text;
}

function withoutEndMarks(s) {
  let end = s.length;
  while (end > 0 && ".,;".includes(s[end - 1])) end--;
  return s.slice(0, end);
}

function endpointParseRoute(s) {
  const raw = String(s == null ? "" : s).trim();
  const out = {};
  if (!raw) return out;
  const low = raw.toLowerCase();
  if (ENDPOINT_MODES.includes(low)) { out.mode = low; return out; }
  let mode = "", rest = raw;
  for (const prefix of ENDPOINT_MODES) {
    if (!low.startsWith(prefix)) continue;
    const after = raw.slice(prefix.length);
    const ch = after.charAt(0);
    if (ch === "\u00b7" || ch === "|" || ch === ":" || ch === "\u2022" || ch === "-" || /\s/.test(ch)) {
      mode = prefix;
      rest = after.replace(/^[\s\u00b7|\u2022:\-]+/, "");
      break;
    }
  }
  rest = withoutNote(rest);
  let url = "";
  const m = rest.match(/https?:\/\/[^\s)]+/i);
  if (m) url = withoutEndMarks(m[0]);
  if (mode) out.mode = mode;
  if (url) out.url = url;
  else if (endpointIsPath(rest)) out.path = rest;
  else if (!mode && endpointIsPath(raw)) out.path = raw;
  return out;
}

function endpointResolveTarget(n, inp) {
  inp = inp || {};
  const hasFieldUrl = n && n.fields && Object.prototype.hasOwnProperty.call(n.fields, "url");
  const fieldUrl = hasFieldUrl ? n.fields.url : ENDPOINT_DEF_URL;
  const urlRaw = (inp.url != null && String(inp.url).trim() !== "") ? inp.url : fieldUrl;
  const modeRaw = (inp.mode != null && String(inp.mode).trim() !== "") ? inp.mode : (n && n.fields && n.fields.mode);
  const parsedUrl = endpointParseRoute(urlRaw);
  const parsedMode = endpointParseRoute(modeRaw);
  const parsedField = endpointParseRoute(fieldUrl);
  const path = parsedUrl.path || parsedMode.path;
  let resolvedUrl = parsedUrl;
  if (path && !parsedUrl.url) {
    const base = parsedField.url || String(fieldUrl == null ? "" : fieldUrl).trim();
    if (base && !endpointIsPath(base)) {
      try { resolvedUrl = { mode: parsedUrl.mode, url: endpointJoinPath(base, path) }; } catch { /* leave the raw path to fail urlOk */ }
    }
  }
  let url = resolvedUrl.url || String(urlRaw == null ? "" : urlRaw).trim();
  let mode;
  if (resolvedUrl.url && resolvedUrl.mode) mode = resolvedUrl.mode;
  else if (parsedMode.url && parsedMode.mode) { url = parsedMode.url; mode = parsedMode.mode; }
  else mode = parsedMode.mode || resolvedUrl.mode || (n && n.fields && n.fields.mode) || "chat";
  mode = ENDPOINT_MODES.includes(String(mode).toLowerCase()) ? String(mode).toLowerCase() : "chat";
  return { url, mode };
}

function endpointModel(n) {
  const m = String((n.fields && n.fields.model) || "").trim();
  return m || "local";
}

function endpointRequestBody(mode, n, inp) {
  inp = inp || {};
  const model = endpointModel(n);
  if (mode === "chat") {
    const prompt = endpointPrompt(n, inp);
    const messages = [];
    const sys = String((n.fields && n.fields.system) || "").trim();
    if (sys) messages.push({ role: "system", content: sys });
    const imgs = inp.image ? (Array.isArray(inp.image) ? inp.image : [inp.image]) : [];
    const aud = inp.audio
      ? { type: "input_audio", input_audio: { data: String(inp.audio).replace(/^data:[^,]*,/, ""), format: "wav" } }
      : null;
    if (imgs.length || aud) {
      const parts = [{ type: "text", text: prompt || "" }];
      for (const url of imgs) parts.push({ type: "image_url", image_url: { url } });
      if (aud) parts.push(aud);
      messages.push({ role: "user", content: parts });
    } else {
      messages.push({ role: "user", content: prompt });
    }
    return { model, messages, temperature: 0.8 };
  }
  if (mode === "image") {
    const ib = { model, size: (n.fields && n.fields.size) || "1024x1024", n: 1, response_format: "b64_json" };
    const ip = endpointPrompt(n, inp);
    if (ip) ib.prompt = ip;
    if (inp.image) ib.imageDataUrl = inp.image;
    return ib;
  }
  if (mode === "video") {
    const vb = { model, prompt: endpointPrompt(n, inp) };
    if (inp.image) vb.imageDataUrl = inp.image;
    if (inp.video) {
      if (/^https?:/i.test(inp.video)) vb.videoUrl = inp.video;
      else vb.videoDataUrl = inp.video;
    }
    return vb;
  }
  if (mode === "audio") {
    const ab = { model, input: endpointPrompt(n, inp) };
    if (inp.audio) {
      if (/^https?:/i.test(inp.audio)) ab.audioUrl = inp.audio;
      else ab.audioDataUrl = inp.audio;
    }
    return ab;
  }
  const jb = {};
  if (inp.text != null && inp.text !== "") jb.text = inp.text;
  else {
    const tp = endpointPrompt(n, inp);
    if (tp) jb.text = tp;
  }
  if (inp.image) jb.image = inp.image;
  if (inp.video) jb.video = inp.video;
  if (inp.audio) jb.audio = inp.audio;
  return jb;
}

function endpointShapeHint(mode) {
  if (mode === "chat") return "OpenAI chat JSON { choices:[{ message:{ content } }] }";
  if (mode === "image") return "{ data:[{ b64_json }] } or { data:[{ url }] }";
  if (mode === "video") return '{ "url" } or NanoGPT { output: { video: { url } } }';
  if (mode === "audio") return '{ "url" } or a binary audio body';
  return '{ "text" } or { "data": ... }';
}

function endpointApiMessage(body) {
  try {
    const j = JSON.parse(String(body || "").replace(/^\d{3}:\s*/, ""));
    const err = j && j.error;
    let msg = (typeof err === "string" && err)
      || (err && typeof err.message === "string" && err.message)
      || (j && typeof j.message === "string" && j.message)
      || (j && typeof j.detail === "string" && j.detail)
      || (j && typeof j.title === "string" && j.title);
    msg = String(msg || "").replace(/\s+/g, " ").trim();
    return msg || null;
  } catch { return null; }
}

function endpointHttpError(status, body) {
  const extracted = endpointApiMessage(body);
  let hint = "";
  if (status === 404) hint = "check the custom endpoint URL";
  else if (status === 401 || status === 403) hint = "check the Authorization field";
  else if (status === 405) hint = "this endpoint must accept POST";
  else if (status === 413) hint = "payload too large; send a smaller body";
  else if (status === 415) hint = "send JSON (Content-Type: application/json)";
  if (extracted) return extracted + (hint ? " — " + hint : "");
  if (/<html|<body|<!doctype/i.test(String(body || ""))) {
    return status + " — the URL returned a web page, not JSON; check the custom endpoint URL";
  }
  if (hint) return status + " — " + hint;
  if (!String(body || "").replace(/\s+/g, "").trim()) {
    return status + " — the endpoint returned an error with no body; check the URL and mode";
  }
  if (/^\s*[{\[]/.test(String(body || ""))) {
    return status + " — the endpoint rejected the request (check URL, mode, and the posted JSON)";
  }
  return status + ": " + String(body).replace(/\s+/g, " ").trim().slice(0, 160);
}

function endpointNotJsonError(mode, ct, raw) {
  const sample = String(raw || "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (/<html|<body|<!doctype/i.test(raw || "") || /text\/html/i.test(ct || "")) {
    return "the endpoint returned a web page, not JSON — check the URL (it must POST " + endpointShapeHint(mode) + ")";
  }
  return "response is not JSON — return " + endpointShapeHint(mode) + (sample ? " (got: " + sample + ")" : "");
}

function endpointParseChat(j) {
  const msg = (j && j.choices && j.choices[0] && j.choices[0].message) || {};
  const txt = msg.content;
  if (txt == null) throw noResult("no text in response — return " + endpointShapeHint("chat"));
  return { text: Array.isArray(txt) ? txt.map((p) => p?.text || "").join("") : wiredText(txt) };
}

/**
 * A link in the endpoint's answer. A relative one belongs to the endpoint, never to NanoGPT, whose
 * key it could otherwise be fetched with.
 */
function endpointLink(link, base) {
  if (/^data:/i.test(link)) return link;
  let u = null;
  try { u = new URL(String(link), base); } catch { /* reported below */ }
  if (u?.protocol !== "http:" && u?.protocol !== "https:") throw new NanoodleError("the endpoint's result is not an http(s) link", { code: "download" });
  return /^https?:/i.test(link) ? link : u.href;
}

function endpointParseImage(j, base) {
  const items = Array.isArray(j?.data) ? j.data : [];
  const urls = items.map((d) => {
    if (d?.b64_json) return "data:" + b64ImageMime(d.b64_json) + ";base64," + d.b64_json;
    return d?.url ? endpointLink(d.url, base) : null;
  }).filter(Boolean);
  if (!urls.length) throw noResult("no image in response — return " + endpointShapeHint("image"));
  return { image: urls[0], images: urls };
}

function endpointParseVideo(j, base) {
  const out = (j && j.data && j.data.output) || (j && j.output) || {};
  const url = (j && (j.url || j.videoUrl))
    || (out.video && out.video.url)
    || out.url
    || (Array.isArray(out.video) ? (out.video[0] && out.video[0].url) : null)
    || (j && j.data && j.data.url);
  if (!url) throw noResult('no video url in response — return { "url" } or NanoGPT { output: { video: { url } } }');
  return { video: endpointLink(url, base) };
}

function endpointParseAudioJson(j, base) {
  const url = (j && (j.url || j.audioUrl)) || (j && j.data && (j.data.url || j.data.audioUrl));
  if (!url) throw noResult('no audio url in response — return { "url" } or a binary audio body');
  return { audio: endpointLink(url, base) };
}

function endpointLooksLikeEcho(j) {
  if (!j || typeof j !== "object") return false;
  const h = j.headers;
  if (!h || typeof h !== "object" || Array.isArray(h)) return false;
  if (!Object.prototype.hasOwnProperty.call(j, "data") && !Object.prototype.hasOwnProperty.call(j, "json")) return false;
  return j.url != null || j.origin != null || j.method != null;
}

/** A value as text: structure becomes indented JSON. */
const endpointText = (v) => (v !== null && typeof v === "object" ? JSON.stringify(v, null, 2) : String(v));

function endpointJsonModeText(v) {
  if (typeof v === "string") {
    const s = v.trim();
    if (s) {
      try {
        const p = JSON.parse(s);
        if (p && typeof p === "object") return endpointJsonModeText(p);
      } catch { /* plain text */ }
    }
    return v;
  }
  if (v && typeof v === "object") {
    if (endpointLooksLikeEcho(v)) {
      const inner = (Object.prototype.hasOwnProperty.call(v, "json") && v.json != null) ? v.json : v.data;
      if (inner !== v) return endpointJsonModeText(inner);
    }
    return endpointText(v.text ?? v);
  }
  return v == null ? "" : String(v);
}

function endpointParseJsonMode(j) {
  if (j && j.text != null && !endpointLooksLikeEcho(j)) return { text: endpointText(j.text) };
  if (endpointLooksLikeEcho(j)) {
    return { text: endpointJsonModeText((Object.prototype.hasOwnProperty.call(j, "json") && j.json != null) ? j.json : j.data) };
  }
  if (j && Object.prototype.hasOwnProperty.call(j, "data")) return { text: endpointJsonModeText(j.data) };
  throw noResult('json mode expected { "text" } or { "data": ... } — not a chat/completions wrapper');
}

async function endpointParseResponse(mode, r, base) {
  const ct = (r.headers && r.headers.get && r.headers.get("content-type")) || "";
  if (mode === "audio" && !/json/i.test(ct)) {
    const bytes = new Uint8Array(await r.arrayBuffer());
    const mime = ct.split(";")[0].trim().toLowerCase();
    if (!bytes.length || isPageType(mime)) throw noResult(`no audio in response (${bytes.length ? mime : "empty"}) — return ` + endpointShapeHint(mode));
    if (mime && !/^(?:application|binary)\/octet-stream$/.test(mime)) return { audio: bytesToDataUrl(bytes, mime) };
    const sniffed = sniffMime(bytes);
    return { audio: bytesToDataUrl(bytes, /^audio\//.test(sniffed ?? "") ? sniffed : "audio/mpeg") };
  }
  const raw = await r.text();
  if (!raw.trim()) throw noResult("empty response — the endpoint returned no body; check the URL and mode");
  let j;
  try { j = JSON.parse(raw); } catch { throw noResult(endpointNotJsonError(mode, ct, raw)); }
  try {
    if (mode === "chat") return endpointParseChat(j);
    if (mode === "image") return endpointParseImage(j, base);
    if (mode === "video") return endpointParseVideo(j, base);
    if (mode === "audio") return endpointParseAudioJson(j, base);
    return endpointParseJsonMode(j);
  } catch (e) {
    // Some servers report an error with status 200. Theirs says more than ours.
    const said = e?.code === "empty-result" && j?.error ? endpointApiMessage(raw) : null;
    throw said ? noResult(`the endpoint answered with an error: ${said}`) : e;
  }
}

function endpointUrlIsLocal(url) {
  try {
    const u = new URL(String(url || "").trim());
    const host = u.hostname;
    return endpointIsLoopbackHost(host) || endpointIsPrivateIPv4(host) || /\.local$/i.test(host);
  } catch { return false; }
}

/** A browser reports CORS and network failures alike, without a reason. Node keeps one in `cause`. */
function browserHidesReason(e) {
  if (e?.cause) return false;
  const m = ((e && e.message) || String(e)).trim();
  if (/^(TypeError: )?(Failed to fetch|Load failed|NetworkError)/i.test(m)) return true;
  return !!(e && e.name === "TypeError" && /fetch|network|cors/i.test(m));
}

function endpointFetchError(e, url) {
  if (!browserHidesReason(e)) return (e && e.message) || String(e);
  if (!endpointUrlIsLocal(url)) return "blocked by CORS — your server needs Access-Control-Allow-Origin";
  return "blocked — CORS (Access-Control-Allow-Origin + OPTIONS) or Chrome local-network permission";
}

/** Chat messages carry a sound's bytes, so a hosted one is fetched first, without anyone's login. */
async function inlineHostedAudio(inp, { fetch, signal }) {
  if (!/^https?:/i.test(String(inp.audio ?? ""))) return inp;
  const { bytes } = await downloadMedia(inp.audio, { fetch, signal, what: "the audio for the endpoint", noPage: true });
  return { ...inp, audio: "data:;base64," + bytesToBase64(bytes) };
}

/**
 * POST the mode's body and parse the reply. What the user's own server costs is not part of a run,
 * so nothing here counts towards one.
 * @param {{ fetch?: typeof fetch, signal?: AbortSignal, submitTimeoutMs?: number|null }} [io]
 */
async function runEndpoint(n, inp, io = {}) {
  inp = inp || {};
  const { url, mode } = endpointResolveTarget(n, inp);
  const ok = endpointUrlOk(url);
  if (ok !== true) throw new NanoodleError(ok, { code: "invalid-setting" });
  const doFetch = io.fetch || globalThis.fetch;
  const given = mode === "chat" ? await inlineHostedAudio(inp, { fetch: doFetch, signal: io.signal }) : inp;
  const payload = JSON.stringify(endpointRequestBody(mode, n, given));
  const headers = endpointHeaders(n.fields && n.fields.auth);
  const patience = await patientOptions(doFetch);
  const ms = io.submitTimeoutMs === undefined ? SUBMIT_TIMEOUT_MS : io.submitTimeoutMs;
  return withinLimit(async ({ signal }) => {
    try {
      const r = await fetchAtHome(doFetch, url, { method: "POST", headers, body: payload, signal, ...patience }, { keepMethod: true });
      if (!r.ok) {
        const errBody = (await r.text().catch(() => "")).slice(0, 800);
        throw new NanoodleError(endpointHttpError(r.status, errBody), { code: "http", status: r.status });
      }
      return await endpointParseResponse(mode, r, url);
    } catch (e) {
      throwIfAborted(signal);
      if (e instanceof NanoodleError && !browserHidesReason(e.cause)) throw e;
      if (e?.name === "AbortError") throw e;
      throw new NanoodleError(endpointFetchError(e.cause ?? e, url), { code: "network", cause: e });
    }
  }, { signal: io.signal, ms, message: `no answer from ${new URL(url).origin} within ${ms / 1000}s — the endpoint may have done the work` });
}

__x.ENDPOINT_DEF_URL = ENDPOINT_DEF_URL; __x.ENDPOINT_MODES = ENDPOINT_MODES; __x.endpointOutPort = endpointOutPort; __x.endpointUrlOk = endpointUrlOk; __x.endpointResolveTarget = endpointResolveTarget; __x.endpointRequestBody = endpointRequestBody; __x.runEndpoint = runEndpoint;
});
__def("engine.mjs", function (__x, __req) {
/**
 * Runs a prepared graph: each step starts when everything it depends on has settled, at most
 * `maxConcurrency` at a time. Workflow.run() resolves names, values and preflight checks first
 * (workflow.mjs); what a step does is in nodes.mjs.
 */
const { isBranchDecider } = __req("branches.mjs");
const { absoluteLink } = __req("content-url.mjs");
const { abortReason, enforceDeadline, normalizeTimeoutMs, reportedAbort, startDeadline, throwIfAborted } = __req("deadline.mjs");
const { NanoodleError } = __req("errors.mjs");
const { EDIT_IMG_RE, NODE_TYPES, MAX_FRAMES, displayName, isFieldWire, wiredFramesFloor } = __req("graph.mjs");
const { COMPETING_INPUT_WIRES, competingInputIssues } = __req("input-wires.mjs");
const { RUNNERS } = __req("nodes.mjs");
const { learnPromptCap, withFittedPrompt } = __req("prompt-caps.mjs");
const { storedFieldValue, wiredFieldValue, wiredText, wholeNumber } = __req("values.mjs");

/** Steps in flight at once unless the caller says otherwise. The same in every executor. */
const DEFAULT_MAX_CONCURRENCY = 32;

/** Ports whose value is media a later node will fetch or inline. */
const HANDED_MEDIA_PORT = /^(?:video|audio|image|mask|depth|endframe|keyframe|background|model|sheet|paletteImage|game|drawing)$|^(?:img|image|vid|clip|ref|frame|mesh)\d*$/;
const MEDIA_OUT_TYPES = new Set(["image", "audio", "video", "model3d", "game"]);

function mediaOutputKeys(node, out) {
  const keys = [];
  const add = (k) => { if (k && !keys.includes(k)) keys.push(k); };
  if (!out || typeof out !== "object") return keys;
  if (node.type === "vframes") {
    for (const k of Object.keys(out)) if (/^frame\d+$/.test(k)) add(k);
  } else {
    for (const p of NODE_TYPES[node.type]?.outputs || []) {
      if (MEDIA_OUT_TYPES.has(p.type)) add(p.name);
    }
  }
  if (node.type === "model3d") {
    for (const k of Object.keys(out)) if (/^model\d+$/.test(k)) add(k);
  }
  if (Array.isArray(out.images)) add("images");
  return keys;
}

/**
 * Resolve provider-relative content URLs on a node's media outputs before they
 * are stored or wired onward. One fetch per distinct URL (image + images[]).
 * `runId` names the paid job when its result cannot be collected. `foreign` values are left alone.
 *
 * All of it was paid for, so what can be collected is kept: a companion file or one picture of
 * several that cannot is left out and `leftOut(message, link)` is told. Only without the main result
 * the step fails.
 */
async function publishNodeMedia(client, node, out, { signal, runId, foreign, leftOut }) {
  if (foreign || !out || typeof out !== "object" || Array.isArray(out)) return out;
  const keys = mediaOutputKeys(node, out).filter((key) => out[key] != null);
  if (!keys.length) return out;
  const { network } = NODE_TYPES[node.type];
  const seen = new Map();
  /** { value } or, when the link leads nowhere, { error }. */
  const collect = async (link) => {
    if (typeof link !== "string" || !link) return { value: link };
    if (!seen.has(link)) seen.set(link, await resolve(link));
    return seen.get(link);
  };
  const resolve = async (link) => {
    throwIfAborted(signal);
    try {
      const value = await client.resolveContentUrl(link, { signal, runId });
      // Whatever a provider calls a result, only a web link or the file itself may become an output.
      if (network && !/^(?:https?|data|blob):/i.test(value)) {
        throw new NanoodleError("the result is not an http(s) link" + (runId == null ? "" : ` — NanoGPT job ${runId}`),
          { code: "download", url: absoluteLink(link, client.baseUrl) });
      }
      return { value };
    } catch (error) {
      throwIfAborted(signal);
      return { error };
    }
  };

  const published = { ...out };
  if (Array.isArray(out.images)) {
    const pictures = [];
    for (const link of out.images) pictures.push(await collect(link));
    const kept = pictures.filter((p) => !p.error);
    const lost = pictures.filter((p) => p.error);
    if (lost.length && (!kept.length || !network)) throw lost[0].error;
    if (lost.length) {
      published.images = kept.map((p) => p.value);
      // The layer notes are read by position, beside the pictures.
      if (Array.isArray(out.layers)) published.layers = out.layers.filter((_, i) => !pictures[i].error);
      const chosen = await collect(out.image);
      published.image = chosen.error ? kept[0].value : chosen.value;
      pictures.forEach(({ error }, i) => {
        if (error) leftOut(`picture ${i + 1} of ${pictures.length} could not be collected and is left out (${error.message})`, error.url);
      });
      return published;
    }
    published.images = pictures.map((p) => p.value);
  }
  const [main] = keys;
  for (const key of keys) {
    if (key === "images") continue;
    const { value, error } = await collect(out[key]);
    if (!error) published[key] = value;
    else if (key === main || !network) throw error;
    else {
      delete published[key];
      leftOut(`the ${key} file could not be collected and is left out (${error.message})`, error.url);
    }
  }
  return published;
}

/**
 * The steps whose output a custom endpoint wrote, also when a local step only passes it on. Their
 * links are never read with the user's NanoGPT key: the endpoint would choose what the key opens.
 */
function foreignSteps(order, inbound) {
  const foreign = new Set();
  for (const n of order) {
    const { network } = NODE_TYPES[n.type];
    if (n.type === "endpoint" || (!network && inbound.get(n.id).some((l) => foreign.has(l.from.node)))) foreign.add(n.id);
  }
  return foreign;
}

const isMediaValue = (value) => /^(?:https?|data|blob):/i.test(value);
const isBlank = (value) => value == null || (typeof value === "string" && value.trim() === "");

function foreignLink(value) {
  if (isMediaValue(value)) return value;
  throw new NanoodleError("a custom endpoint's answer is wired in as media, but it is not a web link or a file", { code: "invalid-input" });
}

/** Bound an async stage even when injected I/O ignores AbortSignal. Always observe late rejection. */
function withSignal(work, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortReason(signal));
    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve().then(async () => {
      throwIfAborted(signal);
      const value = await work();
      throwIfAborted(signal);
      return value;
    }).then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

/** A listener that throws, or an async one that rejects, never disturbs a run that may have been paid for. */
function progressEmitter(onProgress) {
  if (!onProgress) return () => {};
  return (evt) => {
    try {
      const pending = onProgress(evt);
      if (typeof pending?.then === "function") pending.then(undefined, () => {});
    } catch { /* see above */ }
  };
}

/** A counting semaphore. Steps hold a slot only while they work, never while they wait for each other. */
function slots(limit) {
  let free = limit, next = 0;
  const waiting = [];
  return {
    /** undefined when a slot was free, else a promise for one. */
    take() {
      if (free > 0) { free--; return undefined; }
      return new Promise((resolve) => waiting.push(resolve));
    },
    give() {
      if (next < waiting.length) waiting[next++]();
      else free++;
    },
  };
}

const newRecord = (status) => ({ status, out: null, error: null, costUsd: null, ms: null, runId: null });

class GraphRun {
  constructor({ client, catalog, promptCaps, warn, plan, controller, maxConcurrency, onProgress }) {
    Object.assign(this, plan, { client, catalog, promptCaps, warn });
    this.controller = controller;
    this.signal = controller.signal;
    this.foreign = foreignSteps(this.order, this.inbound);
    this.emit = progressEmitter(onProgress);
    this.slots = slots(maxConcurrency);
    // Without a key every paid call settles its own invoice, which needs its own abort signal.
    this.canPay = !client.apiKey && !!client.payment;
    this.nodes = Object.fromEntries(plan.graph.nodes.map((n) => [n.id, null]));
    this.settled = new Map();
    this.closedGates = new Map();
    this.errors = [];
    this.gated = [];
    this.payments = [];
    this.promptTrims = [];
    this.warnings = [];
    this.cost = { total: 0, exact: true, balance: null };
    this.over = false;
  }

  async execute() {
    for (const n of this.order) {
      if (NODE_TYPES[n.type].note) { this.nodes[n.id] = newRecord("skipped"); continue; }
      this.nodes[n.id] = newRecord("pending");
      this.settled.set(n.id, this.runNode(n));
    }
    const ends = await Promise.allSettled(this.settled.values());
    // Late callbacks from a runner that ignored its abort signal must not change the result.
    this.over = true;
    // runNode settles its own record. If it could not, the step still failed.
    let i = 0;
    for (const id of this.settled.keys()) {
      const { reason } = ends[i++];
      if (this.nodes[id].status !== "pending") continue;
      const n = this.byId.get(id), message = reason?.message ?? "the step stopped without a result";
      Object.assign(this.nodes[id], { status: "error", error: message });
      this.errors.push({ nodeId: id, name: displayName(n), message });
    }
    const place = new Map(this.order.map((n, index) => [n.id, index]));
    const inGraphOrder = (a, b) => place.get(a.nodeId) - place.get(b.nodeId);
    for (const list of [this.errors, this.gated, this.promptTrims, this.warnings]) list.sort(inGraphOrder);
    for (const gate of this.gated) gate.skipped.sort((a, b) => place.get(a) - place.get(b));
  }

  /** Run one step to a settled record. Dependents read the record, so this does not reject. */
  async runNode(n) {
    const rec = this.nodes[n.id];
    const step = {
      n, rec, name: displayName(n), final: false, unpriced: 0, startedAt: 0,
      signal: this.signal, controller: null, timer: null, unlink: null,
      waiting: new Set(), payments: [], openPayments: new Set(), stated: new Set(), node: n,
    };
    let holding = false;
    try {
      throwIfAborted(this.signal);
      const supplied = await this.gather(step);
      if (!supplied) return;
      const turn = this.slots.take();
      holding = true;
      if (turn) await turn;
      throwIfAborted(this.signal);
      await this.work(step, supplied);
    } catch (e) {
      await this.fail(step, e);
    } finally {
      if (holding) this.slots.give();
      step.final = true;
      // What had not left when the step ended never will: its signal has aborted.
      const unsent = [...step.waiting].filter((neverLeft) => neverLeft()).length;
      if (step.unpriced > unsent) this.cost.exact = false;
      if (step.timer) clearTimeout(step.timer);
      step.unlink?.();
    }
  }

  skip({ n, rec, name }, reason, detail = {}) {
    rec.status = "skipped";
    rec.skipReason = reason;
    this.emit({ type: "node-skipped", nodeId: n.id, name, reason, ...detail });
  }

  /** Wait for the step's wires. Returns the values they carry, or null when the step is skipped. */
  async gather(step) {
    const { n, rec } = step;
    let inbound = this.inbound.get(n.id);
    for (const l of inbound) await this.settled.get(l.from.node);
    if (this.branches) {
      inbound = this.branches.activeLinks(n.id, (id) => (this.nodes[id]?.status === "done" ? this.nodes[id].out : null));
      if (inbound === null) { this.skip(step, "branch"); return null; }
    }
    const supplied = [], skipped = [];
    let failed = null, gatedBy = null;
    for (const link of inbound) {
      const source = this.nodes[link.from.node];
      if (source.status === "done") {
        const value = source.out?.[link.from.port];
        if (value != null) supplied.push({ link, value });
      } else if (source.skipReason === "error") skipped.push(link.from.node);
      else if (source.status === "gated") gatedBy ??= link.from.node;
      else if (source.gatedBy) gatedBy ??= source.gatedBy;
      else if (source.status === "error") failed ??= link.from.node;
    }
    throwIfAborted(this.signal);
    // a real failure upstream wins over a gate (the browser runners agree): that is an error
    if (failed) throw new NanoodleError("upstream failed: " + this.nameOf(failed), { code: "upstream-failed" });
    // onError:"skip" upstreams leave their ports undefined. A node whose EVERY wire comes from
    // a skipped node has nothing left to work with — fail clearly.
    if (inbound.length && skipped.length === inbound.length) {
      throw new NanoodleError("all inputs were skipped after failing: " +
        [...new Set(skipped.map((id) => this.nameOf(id)))].join(", "), { code: "inputs-skipped" });
    }
    if (gatedBy) {
      rec.gatedBy = gatedBy;
      this.closedGates.get(gatedBy)?.skipped.push(n.id);
      this.skip(step, "gated", { gatedBy });
      return null;
    }
    const conflict = competingInputIssues(supplied.map(({ link }) => link))[0];
    if (conflict) throw new NanoodleError(conflict, { code: COMPETING_INPUT_WIRES });
    return supplied;
  }

  /** Sort wired values into port inputs and field overrides. */
  async resolveInputs(n, supplied) {
    const inp = {};
    let fields = this.fields.get(n.id);
    // Wires that brought nothing leave the stored value, read as if they were not there.
    const brought = new Set(supplied.map(({ link }) => link.to.port));
    for (const link of this.inbound.get(n.id)) {
      const { port } = link.to;
      if (isFieldWire(n, link) && !brought.has(port)) fields = { ...fields, [port]: storedFieldValue(n, port, fields[port], this) };
    }
    for (const { link, value } of supplied) {
      const port = link.to.port;
      if (!isFieldWire(n, link)) inp[port] = HANDED_MEDIA_PORT.test(port) ? await this.wiredMedia(n, link, value) : wiredText(value);
      // Custom endpoint url/mode: a Choice path like "/post" must ride inp so
      // endpointResolveTarget can join it onto the typed host.
      else if (n.type === "endpoint" && (port === "url" || port === "mode")) inp[port] = wiredText(value);
      else {
        fields = { ...fields, [port]: wiredFieldValue(n, port, value) };
        if (port === "language") fields.languagePicked = fields.language; // a choice (speechLanguage)
      }
    }
    // The floor applies to the resolved frame count, which a wire can override.
    // The extractor still uses the requested stride and range.
    if (n.type === "vframes") {
      const floor = wiredFramesFloor({ links: this.outbound.get(n.id) }, n.id);
      const count = Math.max(1, Math.min(MAX_FRAMES, wholeNumber(fields.frames, 1)));
      if (floor > count) fields = { ...fields, frames: String(floor) };
    }
    // Whether a Decide routes is fixed by the graph: the plan was built on it.
    if (n.type === "decide" && fields.branch !== n.fields.branch) fields = { ...fields, branch: n.fields.branch };
    return { inp, fields };
  }

  /**
   * The media a wire brings. A list of pictures (`images`) goes on whole to the steps that take
   * several on one port; the others get the first.
   */
  async wiredMedia(n, link, value) {
    const read = async (item) => {
      if (isBlank(item)) return "";
      // Resolve an upstream provider's content URL before the consumer builds its payload.
      const media = typeof item !== "string" ? null
        : this.foreign.has(link.from.node) ? foreignLink(item)
        : await withSignal(() => this.client.resolveContentUrl(item, { signal: this.signal }), this.signal);
      if (media != null && isMediaValue(media)) return media;
      throw new NanoodleError(`the ${link.to.port} port needs a link to a file or the file itself, but ${this.nameOf(link.from.node)} gave something else`, { code: "invalid-input" });
    };
    if (!Array.isArray(value)) return read(value);
    const list = value.filter((item) => !isBlank(item));
    const takesList = n.type === "endpoint" || (n.type === "edit" && EDIT_IMG_RE.test(link.to.port));
    if (!takesList || list.length < 2) return read(list[0]);
    const media = [];
    for (const item of list) media.push(await read(item));
    return media;
  }

  async work(step, supplied) {
    const { n, rec, name } = step;
    const resolved = await this.resolveInputs(n, supplied);
    throwIfAborted(this.signal);
    // Prompt length caps (see prompt-caps.mjs). Many image/video models reject an over-long
    // prompt at the route, and in a graph the prompt is WRITTEN by an upstream LLM — so a
    // caller has nothing to shorten. Trim it to fit rather than send a request certain to 400,
    // and report it below. The graph's own prompts are never rewritten to avoid this.
    const { fields, trimmed } = withFittedPrompt(n, resolved.fields, { catalog: this.catalog, learned: this.promptCaps });
    this.startStep(step, fields.timeoutMs);
    // A fitted prompt changed what this run pays for — never silent, even headless.
    if (trimmed) {
      this.promptTrims.push({ nodeId: n.id, name, ...trimmed });
      this.emit({ type: "prompt-trimmed", nodeId: n.id, name, ...trimmed });
      this.warn(`node ${n.id}: prompt trimmed ${trimmed.from} → ${trimmed.to} characters — ` +
        `${fields.model} rejects prompts over ${trimmed.cap}`);
      throwIfAborted(step.signal);
    }
    const nodeForRun = step.node = { ...n, fields };
    const out = await withSignal(async () => {
      const rawOut = await RUNNERS[n.type](nodeForRun, resolved.inp, this.contextFor(step));
      throwIfAborted(step.signal);
      return publishNodeMedia(this.client, nodeForRun, rawOut, { signal: step.signal, runId: rec.runId, foreign: this.foreign.has(n.id),
        leftOut: (message, url) => this.note(step, "download", message, url) });
    }, step.signal);
    throwIfAborted(step.signal);
    step.final = true;
    rec.status = "done";
    rec.out = out;
    rec.ms = Date.now() - step.startedAt;
    this.emit({ type: "node-done", nodeId: n.id, name, ms: rec.ms, costUsd: rec.costUsd });
  }

  /** Start the step's clock. Its deadline covers progress callbacks, the runner and media publication. */
  startStep(step, storedTimeout) {
    const { n, rec, name } = step;
    step.startedAt = Date.now();
    // Incoming wires can override the stored timeout after preflight.
    const timeoutMs = normalizeTimeoutMs(storedTimeout, `node ${n.id} timeoutMs`);
    if (timeoutMs != null || this.canPay) {
      step.controller = new AbortController();
      const onRunAbort = () => step.controller.abort(this.signal.reason);
      this.signal.addEventListener("abort", onRunAbort, { once: true });
      step.unlink = () => this.signal.removeEventListener("abort", onRunAbort);
      step.signal = step.controller.signal;
      step.timer = startDeadline(step.controller, timeoutMs, `node timed out after ${timeoutMs}ms`, this.signal);
    }
    rec.started = true;
    this.emit({ type: "node-start", nodeId: n.id, name });
    throwIfAborted(step.signal);
  }

  /** Something was left out: the run goes on, and its result says so. */
  note({ n, name, final, signal }, code, message, url) {
    if (this.over || final) return;
    this.warnings.push({ code, message, nodeId: n.id, ...(url ? { url } : {}) });
    this.emit({ type: "node-progress", nodeId: n.id, name, message });
    throwIfAborted(signal);
  }

  /** Count what an answer said its request cost, or that it did not say. */
  count(step, c) {
    const { rec } = step, { cost } = this;
    if (step.unpriced > 0) step.unpriced--;
    // A host can report costs through its own ctx hooks, so the total checks
    // them too: only a finite, non-negative figure is money spent.
    if (typeof c.usd === "number" && Number.isFinite(c.usd) && c.usd >= 0) {
      rec.costUsd = (rec.costUsd || 0) + c.usd;
      cost.total += c.usd;
    } else cost.exact = false;
    if (c.balance != null) cost.balance = c.balance;
  }

  /** What a runner may use: the provider calls, wired to this step's cost, job id, events and signal. */
  contextFor(step) {
    const { n, rec, name, signal } = step;
    const { client } = this;
    const frozen = () => this.over || step.final;
    const report = (evt) => {
      if (frozen()) return;
      this.emit(evt);
      throwIfAborted(signal);
    };
    const io = {
      signal,
      onSend: (neverLeft) => {
        if (frozen()) return undefined;
        step.unpriced++;
        if (neverLeft) step.waiting.add(neverLeft);
        return () => {
          if (frozen()) return;
          step.unpriced--;
          step.waiting.delete(neverLeft);
        };
      },
      onCost: (c) => {
        if (c && !frozen()) this.count(step, c);
      },
      onPrice: (c) => {
        step.stated.add(c);
        return () => step.stated.delete(c);
      },
      onPoll: (info) => report({ type: "poll", nodeId: n.id, name, ...info }),
      onRunId: (job) => {
        if (frozen()) return;
        const id = job && typeof job === "object" ? (job.runId || job.id) : job;
        if (id == null) return;
        const runId = String(id);
        rec.runId = runId;
        report({ type: "node-run-id", nodeId: n.id, name, runId });
      },
      ...(this.canPay ? {
        trackPayment: (record, drained) => {
          record.nodeId = n.id;
          step.payments.push(record);
          this.payments.push(record);
          step.openPayments.add(drained);
          drained.then(() => step.openPayments.delete(drained));
        },
      } : {}),
    };
    return {
      // onText hears the answer grow. A payment for one request at a time (x402) is not streamed.
      chat: (messages, model, opts, onText) => client.chat(messages, model, opts, onText && !this.canPay ? { ...io, onText } : io),
      decide: (body) => client.decide(body, io),
      image: (args) => client.image(args, io),
      video: (model, prompt, opts, imageDataUrl) => client.video(model, prompt, opts, imageDataUrl, io),
      audio: (model, input, extra) => client.audio(model, input, extra, io),
      transcribe: (model, audioUrl, language) => client.transcribe(model, audioUrl, language, io),
      fetchMedia: (url) => client.fetchMediaDataUrl(url, io),
      // local media (resize/combine/…) and custom endpoints — same fetch + signal as network I/O
      fetch: client.fetch,
      signal,
      submitTimeoutMs: client.submitTimeoutMs,
      paysPerCall: this.canPay,
      catalog: this.catalog,
      progress: (message) => report({ type: "node-progress", nodeId: n.id, name, message }),
      // How a long step is coming along: live.mjs. Not a remark, so a log can leave it out.
      live: (info) => report({ type: "node-live", nodeId: n.id, name, ...info }),
      // Something else went out than what was wired or set. It stays in the result.
      note: (code, message) => this.note(step, code, message),
      // A wired extra the model cannot take.
      inputDropped: (message) => this.note(step, "input-dropped", message),
    };
  }

  async fail(step, failure) {
    const { n, rec, name } = step;
    let e = failure;
    // Prices that came with answers this step no longer waits for.
    if (!step.final) for (const c of step.stated) this.count(step, c);
    step.final = true;
    if (rec.started) rec.ms = Date.now() - step.startedAt;
    enforceDeadline(step.signal);
    if (this.signal.aborted) e = reportedAbort(this.signal);
    else if (step.signal.aborted) e = reportedAbort(step.signal);
    // A node can make concurrent paid calls. Close the losing branch's
    // transport, then wait only for any wallet callbacks already entered.
    if (this.canPay && step.controller && !step.signal.aborted) step.controller.abort(e);
    if (step.openPayments.size) {
      await Promise.all(step.openPayments);
      enforceDeadline(this.signal);
      if (this.signal.aborted) e = reportedAbort(this.signal);
    }
    // ⚖️ Decide gate answered no: a settled, billed decision — not an error. Downstream skips.
    if (e?.gate === true && !this.signal.aborted) return this.closeGate(step, e);

    // A prompt-length rejection is free (nothing generated) and, once banked, preventable: the
    // next run budgets the LLM above this node and fits whatever is left. Say that, rather than
    // relaying "please shorten it" about a prompt the caller never wrote.
    let message = e?.message ?? String(e);
    if (learnPromptCap(this.promptCaps, step.node, message)) {
      message += " — noted: nanoodle keeps this model's prompt inside that limit from now on, so running again should succeed";
    }
    const code = typeof e?.code === "string" ? { code: e.code } : {};
    // The lost link may be signed, so it is in no message.
    const lost = code.code === "download" && typeof e.url === "string" ? { url: e.url } : {};
    const error = { nodeId: n.id, name, ...code, ...lost, ...this.paymentReference(step, failure) };
    message += paymentAdvice(step.payments, e);
    rec.error = message;
    this.errors.push({ ...error, message });
    // fields.onError:"skip" — a failed (or timed-out) node is recorded and skipped; its
    // dependents see undefined ports. A run-level abort/timeout is never skipped.
    if (this.fields.get(n.id).onError === "skip" && !isBranchDecider(n) && !this.signal.aborted) {
      rec.skippedOnError = true; // older name for skipReason "error"; nanoodle-mcp bills by it
      rec.out = {};
      this.skip(step, "error", { error: message, ...code });
      return;
    }
    rec.status = "error";
    this.emit({ type: "node-error", nodeId: n.id, name, error: message, ...code });
  }

  closeGate({ n, rec, name }, e) {
    rec.status = "gated";
    rec.out = e.out || null;
    rec.gate = { yes: typeof e.decision?.yes === "number" ? e.decision.yes : null, message: e.message };
    const gate = { nodeId: n.id, name, ...rec.gate, skipped: [] };
    this.gated.push(gate);
    this.closedGates.set(n.id, gate);
    this.emit({ type: "node-gated", nodeId: n.id, name, message: e.message, yes: rec.gate.yes, costUsd: rec.costUsd });
  }

  /** The x402 payment a failed step should be traced by, as fields for its errors[] entry. */
  paymentReference({ payments }, failure) {
    const reference = this.canPay && typeof failure?.paymentId === "string" ? failure : null;
    const payment = reference ? payments.find((p) => p.paymentId === reference.paymentId)
      : payments.length === 1 ? payments[0] : null;
    if (!payment && !reference) return {};
    const { paymentId, statusUrl, completeUrl, stage, status, requestId } = reference || {};
    return {
      paymentId: paymentId ?? payment?.paymentId,
      statusUrl: statusUrl ?? payment?.statusUrl,
      completeUrl: completeUrl ?? payment?.completeUrl,
      stage: stage ?? payment?.stage,
      status: status ?? payment?.httpStatus ?? null,
      requestId: requestId ?? payment?.requestId ?? null,
    };
  }

  nameOf(id) { return displayName(this.byId.get(id)); }
}

function paymentAdvice(payments, e) {
  let advice = "";
  for (const p of payments) {
    if (e?.paymentId === p.paymentId) continue; // the typed transport error already gives that reference
    if (p.status === "callback-failed") advice += " The wallet callback failed and may already have sent a transfer.";
    advice += ` Payment ${p.paymentId}. Check ${p.statusUrl || "the payment status"} before paying again.`;
  }
  return advice;
}

/**
 * Execute a prepared plan and return what happened: { nodes, errors, gated, payments, promptTrims,
 * warnings, cost }. Never rejects for a failed step; the caller decides what a failure means.
 */
async function executeGraph(options) {
  const run = new GraphRun(options);
  await run.execute();
  return run;
}

__x.DEFAULT_MAX_CONCURRENCY = DEFAULT_MAX_CONCURRENCY; __x.executeGraph = executeGraph;
});
__def("tools.mjs", function (__x, __req) {
/** Which programs a local step needs on this computer, and whether they are there. */
const { findProgram, h264Args, missingProgram } = __req("ffmpeg.mjs");
const { IMG_PORT_RE, VID_PORT_RE } = __req("graph.mjs");
const { dropsSeam } = __req("video-ops.mjs");

const H264 = "an H.264 encoder", CHROMIUM = "chromium";

/** Step type → the programs it cannot do without. A step not listed may still use one for unusual files. */
const NEEDS = {
  extractaudio: () => ["ffmpeg"],
  soundtrack: () => ["ffmpeg"],
  vframes: () => ["ffmpeg", "ffprobe"],
  depthshift: () => ["ffmpeg", H264],
  // Matching clips are joined without ffmpeg when every picture stays.
  combine: (f, { known }) => (known("dedup") && dropsSeam(f.dedup) ? ["ffmpeg", "ffprobe", H264] : []),
  render3d: (f, { known }) => [CHROMIUM, ...(known("mode") && f.mode === "video" ? ["ffmpeg", H264] : [])],
  // The model and the playtest see still pictures of a video.
  game: (f, { ports }) => [CHROMIUM, ...([...ports.keys()].some((port) => VID_PORT_RE.test(port)) ? ["ffmpeg", "ffprobe"] : [])],
  draw2d: () => [CHROMIUM],
  build3d: () => [CHROMIUM],
  // Pictures are made smaller for the decision model.
  decide: (f, { ports }) => ([...ports].some(([port, ok]) => ok && IMG_PORT_RE.test(port)) ? ["ffmpeg", "ffprobe"] : []),
};

/**
 * @param {string} type node type
 * @param {object} fields as they will run
 * @param {{ ports: Map<string, boolean>, pending?: Set<string> }} given as for checkRequirements
 */
function neededTools(type, fields, { ports, pending = new Set() }) {
  return NEEDS[type]?.(fields, { ports, known: (field) => !pending.has(field) }) ?? [];
}

/** The error a step would end in without this tool, or null when it is there. */
async function missingTool(tool, { signal } = {}) {
  // The driver and its assets stay out of the classic browser bundle.
  if (tool === CHROMIUM) return (await import("./render3d.mjs")).missingChromium();
  if (tool !== H264) return (await findProgram(tool)) ? null : missingProgram(tool);
  try {
    await h264Args({}, { signal });
    return null;
  } catch (e) {
    if (e.code === "missing-tool") return e;
    if (signal?.aborted) throw e;
    return null; // no answer in time: let the step find out
  }
}

__x.neededTools = neededTools; __x.missingTool = missingTool;
});
__def("requirements.mjs", function (__x, __req) {
/**
 * What each step must be given before it can work. One set of rules, asked twice: by the preflight,
 * before a run sends anything, and by the step itself once its wires have delivered.
 */
const { airParams } = __req("air.mjs");
const { extraParams, filledText } = __req("audio-params.mjs");
const { catItem, chatModelCan, model3dInputMods, modelId, MODEL3D_IMAGE_DEFAULT, videoInputMods } = __req("catalog.mjs");
const { cleanVoiceSource } = __req("cleanvoice.mjs");
const { decideImageLimits, decideQuestionFor, decideMode } = __req("decide.mjs");
const { endpointResolveTarget, endpointUrlOk } = __req("endpoint.mjs");
const { NanoodleError } = __req("errors.mjs");
const { EDIT_IMG_RE, CLIP_PORT_RE, IMG_PORT_RE, NODE_TYPES, VID_PORT_RE, optionalNode } = __req("graph.mjs");
const { loraParams } = __req("lora.mjs");
const { INLINE_IMAGE_BUDGET, smallestInline } = __req("image-fit.mjs");
const { isDataUrl, MEDIA_INLINE_MAX, TRANSCRIBE_MAX_BYTES } = __req("media.mjs");
const { AUDIO_URL_MODELS, IMG_INPUT_ROLES, ruleFor } = __req("model-rules.mjs");
const { resizeTarget } = __req("image-ops.mjs");
const { SETTING_SPECS } = __req("io-specs.mjs");
const { render3dPlan, RENDER3D_CHECKED } = __req("render3d-plan.mjs");
const { flag, slicePlan, startYaw, turntablePlan, viewSettings } = __req("sprite-projection.mjs");
const { choiceOptions, jsNumber } = __req("values.mjs");
const { depthShiftPlan, frameRequest } = __req("video-ops.mjs");

const IMAGE = "no image input", VIDEO = "no video input", AUDIO = "no audio input";

/** Ports that must carry a value, with the message when one does not. */
const REQUIRED_PORTS = {
  resize: { image: IMAGE },
  vision: { image: IMAGE },
  ivideo: { image: IMAGE },
  vedit: { video: VIDEO },
  vframes: { video: VIDEO },
  extractaudio: { video: VIDEO },
  soundtrack: { video: VIDEO, audio: AUDIO },
  trim: { audio: AUDIO },
  transcribe: { audio: AUDIO },
  lipsync: { audio: AUDIO },
  remix: { audio: "no audio — wire a source track into the audio port" },
  depthshift: { image: IMAGE, depth: "no depth input — wire a depth map (e.g. model3d's depth port from MoGe)" },
  render3d: { model: "render3d: connect a model first" },
  "slice-3d": { model: "Wire a 3D model into Slice 3D." },
  "sprite-stack-render": { sheet: "Wire the Slice 3D sheet into Sprite stack render." },
};

/** Fields that must hold a value unless the author marked the node optional. */
const REQUIRED_MEDIA_FIELD = {
  upload: ["image", "no image — this Image input has no image"],
  aupload: ["audio", "no audio — this Audio input has no clip"],
  vupload: ["video", "no video — this Video input has no clip"],
  mupload: ["model", "no 3D file — drop a .glb first"],
};

const NO_PROMPT = {
  game: "no game idea — describe the game to build, or the change to make",
  draw2d: "nothing to draw — describe the drawing, or the change to make",
  build3d: "nothing to build — describe the 3D model, or the change to make",
  inpaint: "no prompt — say what to paint into the masked area",
  music: "no prompt — describe the track",
  tts: "no text — give the Speech node something to say",
  remix: "no prompt — describe the cover / extension first",
};
const LORA_STEPS = new Set(["image", "edit", "inpaint", "tvideo", "ivideo", "vedit"]);
const IMAGE_STEPS = new Set(["image", "edit", "inpaint"]);
const EXTRA_JSON_STEPS = new Set(["music", "tts", "remix"]);
const PROMPT_STEPS = new Set(["llm", "game", "image", "tvideo", ...Object.keys(NO_PROMPT)]);

/** Local steps that can tell from their settings alone that they will fail: the fields, and the check. */
const SETTINGS_CHECK = {
  resize: [["width", "height"], (f) => resizeTarget(f.width, f.height)],
  vframes: [["stride", "startSec", "endSec"], frameRequest],
  depthshift: [["shiftX", "shiftY"], depthShiftPlan],
  render3d: [RENDER3D_CHECKED, render3dPlan],
  "slice-3d": [["preset", "resolution", "slices", "palette", "frames"], slicePlan],
  "sprite-stack-render": [["yaw", "pitch", "scale", "spacing", "turntable", "fps", "duration", "yawStart", "yawEnd"], (f) => {
    startYaw(f);
    viewSettings(f);
    if (flag(f.turntable, false)) turntablePlan(f);
  }],
};

const imgSlot = (i) => (i === 1 ? "image" : "image" + i); // slot index → EDIT_IMG_RE port name

const filled = (value) => value != null && String(value).trim() !== "";
const missing = (message) => new NanoodleError(message, { code: "missing-input" });
const unsupported = (message) => new NanoodleError(message, { code: "unsupported-model-input" });

/**
 * Does this avatar/lipsync model need a portrait image? True unless the model is in the
 * opt-in catalog and is preset-only (no image_to_video — audio→video talking avatars such as
 * HeyGen Avatar V). Catalog miss → true (the long-standing portrait requirement).
 * Mirrors play's built-in lipsync runner: raw `capabilities.image_to_video` or a normalized `i2v`.
 */
function avatarNeedsPortrait(catalog, model) {
  const m = catItem(catalog, "video", String(model ?? "").trim());
  return !m || !!((m.capabilities || {}).image_to_video) || !!m.i2v;
}

/** Does the catalog say that this avatar model takes no portrait? A row that lists nothing about it does not. */
function avatarRefusesPortrait(catalog, model) {
  const m = catItem(catalog, "video", String(model ?? "").trim());
  return !avatarNeedsPortrait(catalog, model) && (!!m.capabilities || m.i2v === false);
}

/** Characters of a request that are kept free for an avatar's picture. Enough for any JPEG at its smallest. */
const PORTRAIT_SHARE = 512 * 1024;
/** Characters that a second of sound takes as a Trim step makes it: 16-bit mono WAV at 16 kHz, in base64. */
const TRIMMED_SECOND = 16000 * 2 * 4 / 3;
/** More than the characters before the first sample. */
const WAV_HEAD = 100;

/**
 * The error for an avatar whose sound cannot go out, not even with the picture as small as it gets. It says how
 * much of the sound would fit, and that much then does.
 * @param {string|null|undefined} picture null when there is none, undefined when it is not known yet
 */
async function soundTooLong(picture, media, cause) {
  let taken = picture === undefined ? PORTRAIT_SHARE : isDataUrl(picture) ? picture.length : 0;
  // A see-through picture stays a PNG, and may need more than that share.
  if (taken > PORTRAIT_SHARE) taken = Math.max(PORTRAIT_SHARE, await smallestInline(picture, media));
  const seconds = Math.floor((INLINE_IMAGE_BUDGET - WAV_HEAD - taken) / TRIMMED_SECOND);
  if (seconds < 1) return cause ?? new NanoodleError("the picture leaves no room for sound (~4 MB limit of one request) — use a smaller picture", { code: "body-too-large" });
  return new NanoodleError(`the audio is too long to send${taken ? " together with the picture" : ""} (~4 MB limit of one request). `
    + `About ${seconds} seconds fit: put a Trim audio step with a length of ${seconds} or less before this one, or use a hosted link`,
    { code: "body-too-large", ...(cause ? { cause } : {}) });
}

/** The image limits of a Decide model, or null when the catalog says it takes none. */
function decideLimits(catalog, model) {
  const input = catItem(catalog, "chat", String(model ?? "").trim())?.decision_input;
  // a catalog row WITHOUT decision_input (e.g. the non-detailed /api/v1/models list) is "unknown", not text-only
  return decideImageLimits(input, !!input);
}

/** The ports a run delivered, for checkRequirements: port → whether its value is usable. */
function deliveredPorts(inp) {
  return new Map(Object.entries(inp || {}).filter(([, value]) => value != null).map(([port, value]) => [port, filled(value)]));
}

/**
 * Throw when a step cannot work with what it has.
 * @param {string} type node type
 * @param {object} node its `fields` as they will run
 * @param {{ ports: Map<string, boolean>, media?: Map<string, string>, pending?: Set<string>, catalog?: object }} given
 *   media: what a port will carry, where the graph already holds it.
 *   ports: which data ports carry a value. pending: fields a wire will decide later, so nothing
 *   about them is known yet.
 */
function checkRequirements(type, node, { ports, media = new Map(), pending = new Set(), catalog = null }) {
  const f = node.fields || {};
  const known = (...fields) => fields.every((field) => !pending.has(field));
  const has = (port) => ports.get(port) === true;
  const count = (...families) => [...ports].filter(([port, ok]) => ok && families.some((re) => re.test(port))).length;
  // A wire decides the value even when it delivers a blank; only an unwired port falls back to the field.
  const hasPortOrField = (name) => !known(name) || (ports.get(name) ?? filled(f[name]));

  const spec = NODE_TYPES[type];
  if (spec?.network && !spec.defaultModel && known("model") && !filled(f.model)) {
    throw new NanoodleError(`pick a model first (node ${node.id})`, { code: "no-model" });
  }

  const field = REQUIRED_MEDIA_FIELD[type];
  if (field && known("optional", field[0]) && !filled(f[field[0]]) && !optionalNode(node)) throw missing(field[1]);

  if (type === "lipsync" && known("model") && has("image") && avatarRefusesPortrait(catalog, f.model)) {
    throw unsupported(`${modelId({ fields: f })} takes no portrait — remove the image wire, or pick a model that animates one`);
  }
  if (type === "vedit" && known("model") && has("image") && videoInputMods(catalog, f.model)?.includes("image") === false) {
    throw unsupported(`${modelId({ fields: f })} takes no character image — remove the image wire, or pick a model that does`);
  }
  if (type === "lipsync" && known("model") && avatarNeedsPortrait(catalog, f.model) && !has("image")) throw missing(IMAGE);
  if (type === "edit") checkEditImages(f, { known, has, count });
  for (const [port, message] of Object.entries(REQUIRED_PORTS[type] || {})) if (!has(port)) throw missing(message);
  if (type === "composite" && count(EDIT_IMG_RE) < 2) throw missing("composite: wire at least two images");
  if (type === "combine" && count(CLIP_PORT_RE, VID_PORT_RE) < 2) throw missing("wire at least two clips to combine");
  if (type === "inpaint") {
    if (!hasPortOrField("image")) throw missing("no image — supply the image to repaint");
    if (!hasPortOrField("mask")) throw missing("no mask — supply a B/W mask (white = repaint)");
  }
  if (type === "choice" && known("options") && !choiceOptions(f).length) {
    throw missing("no options — this Choice has no options to pick from");
  }
  // A wired address is checked when it arrives.
  if (type === "endpoint" && known("url", "mode") && !ports.has("url") && !ports.has("mode")) {
    const ok = endpointUrlOk(endpointResolveTarget({ ...node, fields: f }).url);
    if (ok !== true) throw new NanoodleError(ok, { code: "invalid-setting" });
  }
  if (type === "cleanvoice") {
    const source = ["audio", "video"].find(has);
    if (source ? media.get(source) : known("url")) cleanVoiceSource({ [source]: media.get(source) }, f);
  }
  checkHeldMedia(type, f, { media, ports, known });
  if (type === "decide") checkDecide(f, { known, has, images: count(IMG_PORT_RE), catalog });
  if (type === "model3d" && known("model")) checkModel3d(f, { known, has, count, hasPortOrField, catalog });
  if (PROMPT_STEPS.has(type) && !hasPortOrField("prompt")) throw missing(NO_PROMPT[type] || "no prompt");

  const step = { ...node, type, fields: f };
  // A chat model that cannot see or hear would be paid for an answer about nothing.
  if (known("model") && (type === "vision" || (type === "llm" && count(IMG_PORT_RE)) || (["game", "draw2d", "build3d"].includes(type) && count(EDIT_IMG_RE))) && !chatModelCan(catalog, f.model, "vision")) {
    throw unsupported(`${modelId(step)} cannot see images — pick a model that can, or remove the image wire`);
  }
  if (known("model") && type === "llm" && has("audio") && !chatModelCan(catalog, f.model, "audio_input")) {
    throw unsupported(`${modelId(step)} cannot hear audio — pick a model that can, or remove the audio wire`);
  }

  // Building these keys refuses values that no request can carry.
  if (LORA_STEPS.has(type) && known("model", "loras", "loraUrl", "loraStrength")) loraParams(step);
  if (IMAGE_STEPS.has(type) && known("model", "customCivitaiAir")) airParams(step);
  if (EXTRA_JSON_STEPS.has(type) && known("extraJson")) extraParams(f);

  checkLimits(type, f, known);
  const [fields, check] = SETTINGS_CHECK[type] || [];
  if (check && known(...fields)) check(f);
}

/**
 * The clips and pictures the graph itself holds that no request can carry. The steps refuse them too,
 * but by then an earlier step may have been paid for.
 */
function checkHeldMedia(type, f, { media, ports, known }) {
  const held = (port) => { const v = media.get(port); return typeof v === "string" && /^data:/i.test(v) ? v : ""; };
  const tooLarge = (message) => new NanoodleError(message, { code: "body-too-large" });
  if (type === "remix" && held("audio").length > MEDIA_INLINE_MAX && known("model", "extraJson") && !sendsAudioLink(f)) {
    throw tooLarge("source audio is too large to inline (~4 MB send limit) — use a shorter clip");
  }
  if (type === "llm" && held("audio").length > MEDIA_INLINE_MAX) throw tooLarge("audio clip is too large to inline (~4 MB send limit) — use a shorter clip");
  if (type === "transcribe" && /;base64,/i.test(held("audio")) && held("audio").length > TRANSCRIBE_MAX_BYTES / 3 * 4 + 200) {
    throw tooLarge("this clip is too big to transcribe directly (~3.5 MB max) — nanoodle sends audio inline; use a shorter clip");
  }
  // Other steps make a picture smaller. This one's has to keep the size of its mask.
  const source = ports.has("image") ? held("image") : known("image") && /^data:/i.test(f.image) ? f.image : "";
  if (type === "inpaint" && source.length > MEDIA_INLINE_MAX) throw tooLarge("the image to repaint is too large to inline (~4 MB send limit) — use a smaller image");
}

/** Does this Remix send a pasted link instead of the clip that is wired in? */
function sendsAudioLink(f) {
  return AUDIO_URL_MODELS.has(modelId({ fields: f }).toLowerCase()) && filledText(extraParams(f).audio_url);
}

/** The limits every reader of the node table is told about. */
function checkLimits(type, f, known) {
  for (const { f: field, kind, min = -Infinity, max = Infinity } of SETTING_SPECS[type] || []) {
    if (kind !== "number" || !known(field)) continue;
    const value = jsNumber(f[field]);
    if (value == null || (value >= min && value <= max)) continue;
    const range = max === Infinity ? `at least ${min}` : `between ${min} and ${max}`;
    throw new NanoodleError(`${field} must be ${range} — got ${value}`, { code: "invalid-setting" });
  }
}

function checkEditImages(f, { known, has, count }) {
  // Read the slots themselves: compacting them would promote a lone `image2` garment into the
  // person slot and buy a silently wrong result.
  const roles = known("model") && ruleFor(IMG_INPUT_ROLES, String(f.model || "").trim());
  if (roles) {
    const holes = roles.filter((_, i) => !has(imgSlot(i + 1)));
    if (holes.length) {
      const slots = roles.map((role, i) => `${role} (${imgSlot(i + 1)})`).join(", ");
      throw missing(`${f.model} needs ${roles.length} images: ${slots} — ${roles.length - holes.length} wired (missing: ${holes.join(", ")})`);
    }
  }
  if (!count(EDIT_IMG_RE)) throw missing(IMAGE);
  // Upscalers and vector conversion work without an instruction.
  if (known("model", "modelOpts", "prompt") && !has("prompt") && !filled(f.prompt) && !/upscal/i.test(f.model || "")
      && !(f.model === "ideogram/vector" && f.modelOpts?.vector_operation === "convert")) {
    throw missing("no edit instruction");
  }
}

function checkDecide(f, { known, has, images, catalog }) {
  if (images && known("model")) {
    const limits = decideLimits(catalog, f.model);
    if (!limits) throw unsupported("this decision model can’t see images — pick one that can (e.g. PPLX Decider or Clef)");
    if (images > limits.maxImages) throw unsupported("this decision model takes at most " + limits.maxImages + " images — unwire the extras");
  }
  // The question builder already knows which setups cannot be asked.
  if (known("mode", "branch", "options", "levels")) decideQuestionFor(decideMode(f), f, images);
  if (known("question") && !has("text") && !images && !filled(f.question)) {
    throw missing("nothing to judge — wire text or an image into Decide");
  }
}

function checkModel3d(f, { has, count, hasPortOrField, catalog }) {
  const takes = model3dInputMods(catalog, String(f.model || "").trim() || MODEL3D_IMAGE_DEFAULT);
  if (takes.mesh) {
    if (!has("model")) throw missing("Connect a model first.");
    return;
  }
  if (!takes.image && count(EDIT_IMG_RE)) {
    throw unsupported("this 3D model takes text only — remove the image wire, or pick a model that takes pictures");
  }
  const image = takes.image && hasPortOrField("image"), prompt = takes.text && hasPortOrField("prompt");
  if (!image && !prompt) {
    throw missing(!takes.text ? "Connect an image first." : !takes.image ? "Add a prompt first." : "Add a prompt or connect an image first.");
  }
  if (takes.image && !image && count(EDIT_IMG_RE)) {
    throw missing("connect the first view to the image port before adding other views");
  }
}

__x.REQUIRED_MEDIA_FIELD = REQUIRED_MEDIA_FIELD; __x.avatarNeedsPortrait = avatarNeedsPortrait; __x.avatarRefusesPortrait = avatarRefusesPortrait; __x.soundTooLong = soundTooLong; __x.decideLimits = decideLimits; __x.deliveredPorts = deliveredPorts; __x.checkRequirements = checkRequirements;
});
__def("run-result.mjs", function (__x, __req) {
const { NanoodleError } = __req("errors.mjs");

/** The outcome of Workflow.run(). Media values are MediaRef; text values plain strings. */
class RunResult {
  constructor({ outputs, nodes, errors, gated = [], payments = [], promptTrims = [], warnings = [], costUsd, costExact, remainingBalance }) {
    /** { [friendlyKey | nodeId]: value } — sink node primary outputs (a sink skipped by a closed gate has none) */
    this.outputs = outputs;
    /**
     * per-node { status: "done"|"error"|"gated"|"skipped", out, error, costUsd, ms, runId, skipReason? }.
     * runId: the provider's async video/3D/audio job ID, or null when none was returned.
     * Retained on failure/timeout too, so an accepted job can be traced without resubmitting.
     * "gated": a ⚖️ Decide yes/no gate that answered no — it ran and billed, `out` holds its answer
     * ({ text: "no", decision }), and it carries `gate: { yes, message }`. Not an error.
     * "skipped" + `gatedBy: <decide node id>`: downstream of a closed gate — never ran, never billed.
     * skipReason: "gated" (above), "branch" (a Decide routed the run elsewhere) or "error" (it failed,
     * and its onError is "skip"). Annotation notes are "skipped" with neither.
     */
    this.nodes = nodes;
    /**
     * [{ nodeId, name, code?, message }] for every node that failed (incl. non-sink warnings) — never
     * gates. In graph (topological) order, whichever failed first.
     */
    this.errors = errors;
    /**
     * [{ nodeId, name, message, yes, skipped: [nodeId…] }] — every Decide gate that closed this run.
     * A closed gate is a deliberate, successful outcome: run() resolves, it never throws for one.
     */
    this.gated = gated;
    /** summed USD cost of all calls that reported one */
    this.costUsd = costUsd;
    /** false when a request that can bill was sent and no price came back for it (total is a floor) */
    this.costExact = costExact;
    /** last remaining-balance the API reported, or null */
    this.remainingBalance = remainingBalance;
    /** x402 wallet attempts and provider acknowledgement/recovery details for this run */
    this.payments = payments;
    /** [{ nodeId, name, from, to, cap }] — prompts shortened to fit a model's limit, in characters */
    this.promptTrims = promptTrims;
    /** [{ code, message, nodeId }] — what the run left out, such as a reference image its model cannot take */
    this.warnings = warnings;
  }

  /** Output lookup by friendly key or node id (case-insensitive). */
  get(key) {
    // own-key check: `in` would leak Object.prototype members (get("toString") → a function)
    if (Object.hasOwn(this.outputs, key)) return this.outputs[key];
    const norm = String(key).trim().toLowerCase();
    for (const k of Object.keys(this.outputs)) {
      if (k.toLowerCase() === norm) return this.outputs[k];
    }
    const g = (this._gatedOutputs || []).find((o) => o.key.toLowerCase() === norm || o.nodeId.toLowerCase() === norm);
    if (g) throw new NanoodleError(`output "${g.key}" was skipped — the gate "${g.gateName}" answered no, so it never ran (see result.gated)`, { code: "gated" });
    throw new NanoodleError(`no output "${key}" — available outputs: ${Object.keys(this.outputs).map((k) => `"${k}"`).join(", ") || "(none)"}`);
  }
}

__x.RunResult = RunResult;
});
__def("values.mjs", function (__x, __req) {
/**
 * How a field's value is read, in one place: text fields carry strings, number fields carry a
 * finite number or nothing. Inspection, overrides, wires and runners all go through here.
 */
const { normalizeTimeoutMs } = __req("deadline.mjs");
const { NanoodleError } = __req("errors.mjs");
const { INPUT_SPECS, SETTING_SPECS } = __req("io-specs.mjs");
const { coerceMediaInput } = __req("media.mjs");

const MEDIA_INPUT_KINDS = new Set(["image", "audio", "video", "model3d", "inpaint"]);
const TEXT_KINDS = new Set(["textarea", "text", "model", "choice"]);

// Text the runners read that is not listed as an input or a setting.
const UNLISTED_TEXT = { choice: ["options", "selected"], inpaint: ["prompt"], endpoint: ["system"] };

/** type → Map(field → "text" | "number"). Other kinds keep whatever the graph stores. */
const FIELD_KINDS = new Map();
for (const type of new Set([...Object.keys(INPUT_SPECS), ...Object.keys(SETTING_SPECS), ...Object.keys(UNLISTED_TEXT)])) {
  const kinds = new Map((UNLISTED_TEXT[type] || []).map((field) => [field, "text"]));
  for (const { f, kind } of [...(INPUT_SPECS[type] || []), ...(SETTING_SPECS[type] || [])]) {
    if (TEXT_KINDS.has(kind)) kinds.set(f, "text");
    else if (kind === "number") kinds.set(f, "number");
  }
  FIELD_KINDS.set(type, kinds);
}

const isObject = (value) => value !== null && typeof value === "object" && !(value instanceof String);
const describe = (value) => (Array.isArray(value) ? "an array" : "an object");

/** A scalar in JavaScript spelling (0 → "0", true → "true"). Missing stays missing, objects pass through. */
function scalarText(value) {
  return value == null || typeof value === "string" || isObject(value) ? value : String(value);
}

/** A number in JavaScript syntax, trimmed and finite, else null. Blank text is not zero. */
function jsNumber(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** A stored count, rounded down, or `fallback` when it is not a number. */
function wholeNumber(value, fallback) {
  const n = jsNumber(value);
  return n == null ? fallback : Math.trunc(n);
}

/** The options of a Choice node, one per line. */
function choiceOptions(fields) {
  return String(fields?.options || "").split("\n").map((s) => s.trim()).filter(Boolean);
}

/**
 * Bring a node's stored fields to the types its runner expects, in place. A stored number that
 * does not parse counts as unset. A list or object where text belongs has no single meaning, so
 * it is refused. Fields in `wired` are left alone: their value is decided upstream.
 */
function normalizeFields(node, fields, wired) {
  const kinds = FIELD_KINDS.get(node.type);
  if (!kinds) return;
  for (const [field, kind] of kinds) {
    const value = fields[field];
    if (value === undefined || wired?.has(field)) continue;
    if (kind === "number") {
      const n = jsNumber(value);
      if (n == null) delete fields[field];
      else fields[field] = n;
    } else if (isObject(value)) {
      throw new NanoodleError(`node ${node.id}: fields.${field} expects text — got ${describe(value)}`,
        { code: "invalid-input", nodeId: node.id });
    } else {
      fields[field] = scalarText(value);
    }
  }
}

/**
 * A stored value whose wire brought nothing, as it would have been read without the wire: with the
 * default of an input when it is unset. The run is under way, so what cannot be read counts as unset
 * instead of stopping it.
 */
function storedFieldValue(node, field, value, { defaults = true } = {}) {
  const read = readableValue(node, field, value);
  if (!defaults || (read != null && read !== "")) return read;
  const { def } = INPUT_SPECS[node.type]?.find(({ f }) => f === field) ?? {};
  return def != null && String(def) !== "" ? def : read;
}

function readableValue(node, field, value) {
  if (field === "timeoutMs") {
    try { normalizeTimeoutMs(value, field); return value; } catch { return undefined; }
  }
  const kind = FIELD_KINDS.get(node.type)?.get(field);
  if (kind === "number") return jsNumber(value) ?? undefined;
  if (kind === "text") return isObject(value) ? undefined : scalarText(value);
  return value;
}

/**
 * A value arriving on a wire that overrides `field`. Unlike a stored value, a number that does not
 * parse is an error: something upstream produced it, and dropping it would bill for another setting.
 */
function wiredFieldValue(node, field, value) {
  const kind = FIELD_KINDS.get(node.type)?.get(field);
  if (!kind) return value;
  const text = wiredText(value);
  if (kind === "text" || text.trim() === "") return kind === "text" ? text : undefined;
  const n = jsNumber(text);
  if (n == null) {
    throw new NanoodleError(`${field} expects a number — got ${JSON.stringify(text.slice(0, 60))}`, { code: "invalid-setting" });
  }
  return n;
}

/** Text ports carry strings, so an object such as a Decide's `decision` arrives as compact JSON. */
function wiredText(value) {
  return isObject(value) ? JSON.stringify(value) : String(value);
}

/* ---- values supplied by the caller ---- */

const BOOLEAN_WORDS = new Map([
  ["true", "true"], ["1", "true"], ["yes", "true"], ["on", "true"],
  ["false", "false"], ["0", "false"], ["no", "false"], ["off", "false"],
]);

/**
 * Why a setting override can't run as given, or null. Only what is knowable offline:
 * a number that doesn't parse or is outside its limits, a flag that isn't yes/no, and a value outside a closed
 * option list. Model ids and model-dependent lists (sizes, durations) are left to the
 * provider. The value the graph already stores is always accepted.
 */
function settingValueProblem(entry, value, node) {
  if (value == null) return null;
  if (isObject(value)) return `setting "${entry.key}" expects a scalar — got ${describe(value)}`;
  const s = String(value).trim();
  if (s === "" || s === String(node?.fields?.[entry.field] ?? "").trim()) return null;
  const shown = JSON.stringify(String(value));
  if (entry.kind === "number" && jsNumber(s) == null) {
    return `setting "${entry.key}" expects a number — got ${shown}`;
  }
  if (entry.kind === "number" && (jsNumber(s) < entry.min || jsNumber(s) > entry.max)) {
    return `setting "${entry.key}" expects ${jsNumber(s) < entry.min ? `at least ${entry.min}` : `at most ${entry.max}`} — got ${shown}`;
  }
  if (entry.kind === "boolean" && !BOOLEAN_WORDS.has(s.toLowerCase())) {
    return `setting "${entry.key}" expects true or false — got ${shown}`;
  }
  if (entry.kind === "select" && entry.options && !entry.open
      && !entry.options.some((o) => o.toLowerCase() === s.toLowerCase())) {
    return `setting "${entry.key}" expects one of ${entry.options.join(", ")} — got ${shown}`;
  }
  return null;
}

/** An override in the form the graph stores it. Check it with settingValueProblem first. */
function coerceSetting(entry, value) {
  if (value == null) return value;
  const s = String(value);
  if (s.trim() === "") return s;
  // Runners read a flag as true only when it is true or "true".
  if (entry.kind === "boolean") return BOOLEAN_WORDS.get(s.trim().toLowerCase()) ?? s;
  // A closed select matches its options without regard to case ("json" → "JSON").
  if (entry.kind === "select" && entry.options && !entry.open) {
    return entry.options.find((o) => o.toLowerCase() === s.trim().toLowerCase()) ?? s;
  }
  return s;
}

/** A supplied input in the form the graph stores it. */
function coerceInput(entry, value, mediaOpts) {
  if (MEDIA_INPUT_KINDS.has(entry.kind)) {
    // Blank is no file: an optional input runs without one, a required one keeps the saved file.
    if (value == null || (typeof value === "string" && value.trim() === "")) return "";
    // Images may shrink before sending. A model can stay local in Slice 3D
    // even when another branch uses NanoGPT. The client caps actual POST bodies.
    const localOrResizable = entry.kind === "model3d" || entry.kind === "image";
    return coerceMediaInput(value, `input "${entry.key}"`, localOrResizable ? { ...mediaOpts, enforceInlineMax: false } : mediaOpts);
  }
  if (entry.kind === "choice") {
    const v = String(value);
    if (entry.options?.length && !entry.options.includes(v)) {
      throw new NanoodleError(`input "${entry.key}": "${v}" is not one of the choices (${(entry.options || []).join(", ")})`, { code: "invalid-input" });
    }
    return v;
  }
  if (isObject(value)) {
    throw new NanoodleError(`input "${entry.key}" expects text — got ${describe(value)}`, { code: "invalid-input" });
  }
  return value == null ? value : String(value);
}

__x.MEDIA_INPUT_KINDS = MEDIA_INPUT_KINDS; __x.scalarText = scalarText; __x.jsNumber = jsNumber; __x.wholeNumber = wholeNumber; __x.choiceOptions = choiceOptions; __x.normalizeFields = normalizeFields; __x.storedFieldValue = storedFieldValue; __x.wiredFieldValue = wiredFieldValue; __x.wiredText = wiredText; __x.settingValueProblem = settingValueProblem; __x.coerceSetting = coerceSetting; __x.coerceInput = coerceInput;
});
__def("http.mjs", function (__x, __req) {
/**
 * How requests travel: redirects, time limits, retries, and what a failure means. What is asked
 * and how answers are read is in client.mjs, content-url.mjs and endpoint.mjs.
 *
 * Two rules protect money and keys. A POST that can bill is sent once and never repeated here.
 * A request that carries the API key never leaves the origin it was meant for.
 */
const { costFromHeaders } = __req("cost.mjs");
const { abortReason, startDeadline, throwIfAborted } = __req("deadline.mjs");
const { NanoodleError } = __req("errors.mjs");

// Connection failures where the request never left this machine, and failures
// on a connection that was already open, where a POST may have arrived.
const NOT_DELIVERED = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);
const MAYBE_DELIVERED = new Set(["ECONNRESET", "EPIPE", "UND_ERR_SOCKET", "UND_ERR_CLOSED", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"]);
const CERTIFICATE_CODE = /CERT|SELF_SIGNED|UNABLE_TO_(?:GET|VERIFY)|HOSTNAME_MISMATCH/;
// fetch refuses to build such a request, and its message can quote the whole header, key included.
const BAD_HEADER = "INVALID_HEADER";
// fetch refuses some port numbers outright, in browsers and in Node, and gives that no code.
const BLOCKED_PORT = "BLOCKED_PORT";
const BAD_HEADER_RE = /invalid header value|\bByteString\b|ISO-8859-1/i;

function envValue(name) {
  try { return typeof process !== "undefined" && process.env ? process.env[name] : undefined; } catch { return undefined; }
}

const isNode = () => !!globalThis.process?.versions?.node;

/** Did this fetch failure happen before the request left the machine? Then nothing can have billed. */
function neverSent(e) {
  const cause = e?.cause, code = typeof cause?.code === "string" ? cause.code : "";
  return code === BAD_HEADER || cause?.message === "bad port" || NOT_DELIVERED.has(code) || CERTIFICATE_CODE.test(code)
    || BEFORE_TLS_RE.test(cause?.message) || PROXY_REFUSED_RE.test(cause?.message) || whileConnecting(cause);
}

const BEFORE_TLS_RE = /before secure TLS connection was established/;
const PROXY_REFUSED_RE = /^Proxy response \(\d+\)/;

/** Did the system give up on the connection itself? With several addresses to try, on each of them. */
function whileConnecting(cause) {
  return cause?.syscall === "connect" || (Array.isArray(cause?.errors) && cause.errors.length > 0 && cause.errors.every(whileConnecting));
}

/**
 * Node's fetch reports every connection failure as TypeError("fetch failed") and
 * keeps the reason on `cause`. Say which host, what went wrong and, where the code
 * tells, whether the request could have arrived. Code "network"; `causeCode` keeps
 * the system code.
 */
function networkError(e, url) {
  if (e && !e.cause && BAD_HEADER_RE.test(e.message)) {
    // The original is not kept as the cause either: printing an error prints its causes.
    e = Object.assign(new TypeError("invalid header value"), { cause: { code: BAD_HEADER } });
  }
  const cause = e && e.cause;
  const code = (cause && typeof cause.code === "string" && cause.code) || (cause?.message === "bad port" ? BLOCKED_PORT : "");
  let origin = String(url);
  try { origin = new URL(url).origin; } catch { /* keep the raw string */ }
  let message;
  if (neverSent(e)) {
    const why = code === "ENOTFOUND" || code === "EAI_AGAIN" ? `the host name did not resolve (${code})`
      : code === BAD_HEADER ? "a header (the key, for one) holds a line break or another character that cannot be sent"
      : code === BLOCKED_PORT ? "fetch does not allow this port. Use another one"
      : code === "ECONNREFUSED" ? "the connection was refused (ECONNREFUSED)"
      : code === "UND_ERR_CONNECT_TIMEOUT" || code === "ETIMEDOUT" ? `the connection timed out (${code})`
      : PROXY_REFUSED_RE.test(cause?.message) ? `the proxy did not connect: ${cause.message}`
      : BEFORE_TLS_RE.test(cause?.message) ? `the connection closed before TLS was set up (${code})`
      : CERTIFICATE_CODE.test(code) ? `the TLS certificate was not accepted (${code}) — behind a proxy that inspects TLS, set NODE_EXTRA_CA_CERTS to its certificate`
      : `the network is unreachable (${code})`;
    message = `could not reach ${origin} — ${why}`;
  } else {
    const why = (cause && cause.message) || (e && e.message) || "fetch failed";
    message = `network error talking to ${origin} — ${why}${code ? ` (${code})` : ""}`;
    if (MAYBE_DELIVERED.has(code)) message += "; the request may have reached it";
  }
  if (!MAYBE_DELIVERED.has(code) && (envValue("HTTPS_PROXY") || envValue("https_proxy")) && !envValue("NODE_USE_ENV_PROXY")) {
    message += ". HTTPS_PROXY is set, but Node's fetch uses it only when NODE_USE_ENV_PROXY=1";
  }
  return new NanoodleError(message, { code: "network", ...(code ? { causeCode: code } : {}), cause: e });
}

/** Map an HTTP failure to an actionable error (mirrors the app's httpRunError). Never leaks the key. */
function httpError(status, bodyText, headers) {
  if (status === 403 && (headers?.get?.("x-vercel-mitigated") === "challenge" ||
      (/^\s*<(?:!doctype\s+html\b|html\b)/i.test(bodyText) &&
       /<title>\s*Vercel Security Checkpoint\s*<\/title>/i.test(bodyText)))) {
    return new NanoodleError("NanoGPT's automated traffic protection challenged this request (HTTP 403).", { code: "blocked", status });
  }
  if (status === 401 || status === 403) {
    return new NanoodleError(`API key rejected (HTTP ${status}) — check your NanoGPT key / NANOGPT_API_KEY`, { code: "auth", status });
  }
  // Words count only in a refusal: a 502 from a "load balancer" says nothing about credit.
  if (status === 402 || (status >= 400 && status < 500 && /insufficient|balance|funds|not enough|payment required/i.test(String(bodyText || "")))) {
    return new NanoodleError("out of balance — this run needs more credit. Top up at nano-gpt.com, then run again.", { code: "funds", status });
  }
  return new NanoodleError(status + ": " + String(bodyText).slice(0, 160), { code: "http", status });
}

/** An error answer as an error. `key` is taken out of what it says. */
async function answerError(response, key, said) {
  said ??= await response.text().catch(() => "");
  return httpError(response.status, withoutKey(said, key), response.headers);
}

/** Text without the API key. A very short key is left, because it could be part of any word. */
function withoutKey(text, key) {
  return key && String(key).length >= 4 ? String(text).split(String(key)).join("[redacted]") : String(text);
}

/** fetch, with a connection failure (not an abort) explained by networkError. */
async function fetchExplained(fetchFn, url, init) {
  try {
    return await fetchFn(url, init);
  } catch (e) {
    if (init?.signal?.aborted || !(e instanceof TypeError)) throw e;
    throw networkError(e, url);
  }
}

/* ---- redirects ---- */

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);
/** Requests one call may take when its server keeps redirecting it. */
const MAX_HOPS = 5;

/** Where a redirect leads as a URL, null when the answer is not one. An unusable Location is an error. */
function redirectTarget(response, from) {
  if (response.type === "opaqueredirect") {
    throw new NanoodleError(`${new URL(from).origin} redirected the request, and a browser does not say where`, { code: "redirect" });
  }
  const location = response.headers?.get?.("location");
  if (!location || !REDIRECT_STATUS.has(response.status)) return null;
  try { return new URL(location, from); }
  catch { throw new NanoodleError(`${new URL(from).origin} redirected to no usable location`, { code: "redirect" }); }
}

/** Let go of an answer nobody reads, so its connection can be used again. */
async function discard(response) {
  try { await response.body?.cancel?.(); } catch { /* already consumed, or the peer hung up */ }
}

/**
 * What is known about one request that can bill, for whoever counts its cost.
 * left: false until it starts to go out, undefined where nobody can tell (an injected fetch).
 * redirected: the first address answered with a redirect, so a later refusal says nothing about it.
 * handled: that redirect turned the POST into a GET. The server took it; the rest fetches its answer.
 */
class Trip {
  left = undefined;
  redirected = false;
  handled = false;

  /** onPrice(cost) hears of a price that came with a redirect. */
  constructor(onPrice) { this.onPrice = onPrice; }

  /** Nothing of the request has left this computer. `error`: what fetch said, if it failed. */
  neverLeft(error) {
    return !this.redirected && (this.left === false || (this.left === undefined && neverSent(error)));
  }
}

/**
 * fetch for requests that carry a credential or can bill. Redirects within the origin are followed
 * here, as fetch would. One to another host is an error, code "redirect": fetch would take the
 * x-api-key header along. `keepMethod` also refuses a redirect that would turn a POST into a GET.
 * Nothing is sent once the signal has aborted, whatever fetch was injected.
 */
async function fetchAtHome(fetchFn, url, init = {}, { keepMethod = false, trip = new Trip() } = {}) {
  let request = { ...init, redirect: "manual" };
  let from = url;
  for (let hop = 1; ; hop++) {
    throwIfAborted(init.signal);
    const response = await fetchExplained(fetchFn, from, request);
    const redirect = REDIRECT_STATUS.has(response.status) || response.type === "opaqueredirect";
    if (redirect) {
      trip.redirected = true;
      const price = costFromHeaders(response);
      if (price.usd != null) trip.onPrice?.(price);
    }
    const target = redirectTarget(response, from);
    if (!target) return response;
    await discard(response);
    const becomesGet = (request.method || "GET") !== "GET" && response.status !== 307 && response.status !== 308;
    if (target.origin !== new URL(from).origin) {
      const { protocol, hostname } = new URL(from);
      const where = protocol === "http:" && target.protocol === "https:" && target.hostname === hostname
        ? `redirected to ${target.origin}, which was not followed — use the https address in the first place`
        : `redirected to another host (${target.origin}), so the request was not followed`;
      throw new NanoodleError(where, { code: "redirect" });
    }
    if (becomesGet && keepMethod) {
      throw new NanoodleError(`HTTP ${response.status} redirect to ${target.origin}${target.pathname} was not followed, because it would drop the request body`, { code: "redirect" });
    }
    if (hop === MAX_HOPS) throw new NanoodleError(`${target.origin} redirected the request ${MAX_HOPS} times`, { code: "redirect" });
    if (becomesGet) {
      trip.handled = true;
      const { body, method, headers, ...rest } = request;
      request = { ...rest, headers: Object.fromEntries(Object.entries(headers || {}).filter(([name]) => !/^content-/i.test(name))) };
    }
    from = target.href;
  }
}

/* ---- time limits ---- */

/** How long a POST that can bill may take to answer. Long, because giving up loses a paid answer. */
const SUBMIT_TIMEOUT_MS = 30 * 60 * 1000;

/**
 * Run work(limit) under `signal` and a limit of `ms` (null: none) whose error says `message` (text,
 * or a function that gives it) with `code`. Also ends when an injected fetch ignores its signal.
 * `limit.signal` is what the work passes on. `limit.restart()` starts the time again for the next
 * request. `limit.release()` stops it and leaves ending to the work itself, which then has
 * something to finish or to say (a payment under way), until `limit.resume()`.
 */
async function withinLimit(work, { signal, ms, message, code }) {
  throwIfAborted(signal);
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort(abortReason(signal));
  let timer = null, ending = true, end;
  const limit = {
    signal: controller.signal,
    restart() {
      clearTimeout(timer);
      timer = startDeadline(controller, ms, message, signal, code);
      // The default is there to end a stuck run, not to keep a program alive that nothing else does.
      if (ms === SUBMIT_TIMEOUT_MS) timer.unref?.();
    },
    release() {
      clearTimeout(timer);
      timer = startDeadline(controller, null, message, signal);
      ending = false;
    },
    resume() { ending = true; },
  };
  const ended = new Promise((_, reject) => { end = () => { if (ending) reject(controller.signal.reason); }; });
  controller.signal.addEventListener("abort", end, { once: true });
  signal?.addEventListener("abort", onOuterAbort, { once: true });
  limit.restart();
  try {
    return await Promise.race([Promise.resolve(limit).then(work), ended]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onOuterAbort);
  }
}

/** The dispatcher Node's own fetch uses now, including one the program or NODE_USE_ENV_PROXY installed. */
function globalDispatcher() {
  // undici 8 moved its slot. A bundled fetch only understands the one of its own version.
  const slots = parseInt(process.versions.undici, 10) >= 8 ? [2, 1] : [1];
  return slots.map((n) => globalThis[Symbol.for("undici.globalDispatcher." + n)]).find((d) => typeof d?.dispatch === "function");
}

/** The dispatcher tells its handler when a request goes out on an open connection. Pass that on to the trip. */
function watched(handler, trip) {
  const watcher = {};
  for (let proto = handler; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name !== "constructor" && !Object.hasOwn(watcher, name) && typeof handler[name] === "function") {
        watcher[name] = (...args) => handler[name](...args);
      }
    }
  }
  // Older handlers get onConnect(abort), newer ones onRequestStart(controller). An aborted request is not written.
  if (watcher.onConnect) {
    watcher.onConnect = (abort, ...rest) => {
      let aborted = false;
      const result = handler.onConnect((reason) => { aborted = true; abort(reason); }, ...rest);
      if (!aborted) trip.left = true;
      return result;
    };
  }
  if (watcher.onRequestStart) {
    watcher.onRequestStart = (controller, ...rest) => {
      const result = handler.onRequestStart(controller, ...rest);
      if (!controller?.aborted) trip.left = true;
      return result;
    };
  }
  return watcher;
}

/** The same connections, but without undici's own five minutes for the headers and between body parts. */
const patient = (trip) => ({
  dispatch: (options, handler) =>
    globalDispatcher().dispatch({ ...options, headersTimeout: 0, bodyTimeout: 0 }, trip ? watched(handler, trip) : handler),
});

/**
 * Extra fetch options for a request limited by withinLimit alone. Node's fetch gives up after five
 * minutes; an injected fetch and other runtimes keep their own rules. `trip` learns whether the
 * request has left.
 */
async function patientOptions(fetchFn, trip) {
  if (fetchFn !== globalThis.fetch || !isNode() || !process.versions.undici) return {};
  // The dispatcher appears with the first fetch.
  if (!globalDispatcher()) await fetchFn("data:,").catch(() => {});
  if (!globalDispatcher()) return {};
  if (trip) trip.left = false;
  return { dispatcher: patient(trip) };
}

/* ---- downloads ---- */

/** A download that brings nothing for this long is given up. */
const DOWNLOAD_IDLE_MS = 5 * 60 * 1000;

/**
 * Run work({ signal, options, read }) for a download of `what`, which may take as long as it takes
 * while data arrives. `options` are extra fetch options, read(response) gives the bytes and calls
 * check(total) as they come in. Silence has the code "download" and is not tried again.
 */
async function download(work, { fetch, signal, what, idleMs = DOWNLOAD_IDLE_MS }) {
  const options = await patientOptions(fetch);
  return withinLimit((limit) => work({
    signal: limit.signal, options,
    read: (response, check) => readBytes(response, (total) => { limit.restart(); check?.(total); }, limit.signal),
  }), { signal, ms: idleMs, code: "download", message: `couldn't download ${what}: no data for ${Math.round(idleMs / 1000)} seconds` });
}

async function readBytes(response, onData, signal) {
  if (typeof response.body?.getReader !== "function") return new Uint8Array(await response.arrayBuffer());
  const reader = response.body.getReader();
  const parts = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      throwIfAborted(signal);
      if (done) break;
      total += value.byteLength;
      onData(total);
      parts.push(value);
    }
  } catch (e) {
    reader.cancel().catch(() => {});
    throw e;
  }
  // A part may be a window on a larger buffer, which some readers of the bytes do not expect.
  if (parts.length === 1 && parts[0].byteLength === parts[0].buffer.byteLength) return parts[0];
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const part of parts) { bytes.set(part, at); at += part.byteLength; }
  return bytes;
}

/* ---- retries, for requests that can safely be repeated ---- */

/** Statuses after which the same question may be answered a moment later. */
function isPassingStatus(status) {
  return status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;
}

const TRIES = 3;
const RETRY_DELAY_MS = 200;

function isPassing(e) {
  if (typeof e?.status === "number") return isPassingStatus(e.status);
  if (e instanceof NanoodleError) return e.code === "network";
  return e?.name !== "AbortError" && e?.code !== "aborted";
}

/** Try a GET up to three times: a busy answer, a lost connection or a cut-off body may pass. */
async function retryGet(attempt, signal) {
  for (let n = 1; ; n++) {
    throwIfAborted(signal);
    try {
      return await attempt();
    } catch (e) {
      throwIfAborted(signal);
      if (n === TRIES || !isPassing(e)) throw e;
    }
    await sleep(RETRY_DELAY_MS * n * n, signal);
  }
}

/** Abortable sleep. */
function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(abortReason(signal));
    const t = setTimeout(() => {
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() { clearTimeout(t); reject(abortReason(signal)); }
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
  });
}

__x.isNode = isNode; __x.neverSent = neverSent; __x.networkError = networkError; __x.httpError = httpError; __x.answerError = answerError; __x.withoutKey = withoutKey; __x.fetchExplained = fetchExplained; __x.MAX_HOPS = MAX_HOPS; __x.redirectTarget = redirectTarget; __x.discard = discard; __x.Trip = Trip; __x.fetchAtHome = fetchAtHome; __x.SUBMIT_TIMEOUT_MS = SUBMIT_TIMEOUT_MS; __x.withinLimit = withinLimit; __x.patientOptions = patientOptions; __x.DOWNLOAD_IDLE_MS = DOWNLOAD_IDLE_MS; __x.download = download; __x.isPassingStatus = isPassingStatus; __x.retryGet = retryGet; __x.sleep = sleep;
});
__def("content-url.mjs", function (__x, __req) {
/**
 * Links to results: which are fetched with the key, and which are handed on as they are.
 *
 * The provider answers with three kinds. A content path on its own host needs the key, so nobody
 * else can open it: it is fetched here and either leads to a file host, whose link is handed on, or
 * answers with the file. Any other API address is refused, because its answer would be fetched with
 * the caller's key and end up in an output. Every other link is public and is not touched.
 */
const { throwIfAborted } = __req("deadline.mjs");
const { NanoodleError } = __req("errors.mjs");
const { discard, download, isPassingStatus, MAX_HOPS, redirectTarget, retryGet } = __req("http.mjs");
const { bytesToDataUrl, isPageType, mediaTypeOf, redactUrl } = __req("media.mjs");

/** The exact paths that answer with a file. A prefix is not enough. */
const CONTENT_PATHS = new Set([
  "/api/generate-video/content",
  "/api/images/content",
  "/v1/audio/content",
  "/v1/media/content",
]);

/** Drop the API key, bearer tokens, and query strings from text that may be shown. */
function scrubSecrets(text, apiKey) {
  let s = String(text || "").slice(0, 500);
  if (apiKey && String(apiKey).length >= 4) s = s.split(String(apiKey)).join("[redacted]");
  s = s.replace(/bearer\s+\S+/gi, "Bearer [redacted]");
  s = s.replace(/[?#][^\s)"']*/g, "");
  s = s.replace(/(?:X-Amz-[A-Za-z-]*|Signature|sig|token|api_key|apikey)\s*[:=]\s*\S+/gi, (m) => m.split(/[:=]/)[0] + "=[redacted]");
  return s.replace(/\s+/g, " ").trim().slice(0, 160);
}

/** Which file a content link names, from its id alone: the rest of the query may be a signature. */
function fileId(url) {
  if (!CONTENT_PATHS.has(url.pathname)) return null;
  const id = url.searchParams.get("id");
  return id && /^[\w.-]{1,128}$/.test(id) ? id : null;
}

/** A result's link as an address anybody can place: a relative one belongs to the provider. */
function absoluteLink(link, baseUrl) {
  return parseLink(String(link).trim(), baseUrl)?.href ?? String(link);
}

/** True for a content path, false for a public link. Throws for the rest of the provider's API. */
function needsKey(url, origin) {
  if (url.origin !== origin || !/^\/(?:api|v1)(?:\/|$)/.test(url.pathname)) return false;
  if (CONTENT_PATHS.has(url.pathname)) return true;
  throw new NanoodleError(`${redactUrl(url)} is not a provider content file, so it was not fetched`, { code: "download" });
}

/** The link as a browser on the provider's site reads it, or null when it is no web link at all. */
function parseLink(link, baseUrl) {
  if (!/^https?:/i.test(link) && !(link.startsWith("/") && !link.startsWith("//"))) return null;
  try { return new URL(link, baseUrl + "/"); } catch { return null; }
}

/**
 * Turn a provider link into one anybody can open, or into a data: URL with the file. data:, blob:
 * and public links come back unchanged; a path outside the API becomes an absolute URL.
 *
 * The file's size does not matter here: only a request body has a limit, and the client checks it.
 * Errors have code "download", name the address without its query, and the job when `runId` is
 * given, so a result that was paid for can still be found. The whole link, which may be signed, is
 * only in their `url`.
 */
async function resolveProviderMediaUrl(url, { baseUrl, fetch: fetchFn = globalThis.fetch, authHeaders, apiKey, signal, runId, idleMs } = {}) {
  if (typeof url !== "string") return url;
  const link = url.trim();
  if (!link || /^(?:data|blob):/i.test(link)) return link;
  const base = String(baseUrl || "https://nano-gpt.com").replace(/\/+$/, "");
  const start = parseLink(link, base);
  if (!start) return link;
  const { origin } = new URL(base);

  const read = (current) => download(async (get) => {
    let response;
    try {
      response = await fetchFn(current.href, { method: "GET", headers: { ...authHeaders }, redirect: "manual", signal: get.signal, ...get.options });
      if (response.ok && !redirectTarget(response, current.href)) {
        // The body is part of the attempt: a connection can drop halfway.
        return { response, bytes: await get.read(response) };
      }
    } catch (e) {
      throwIfAborted(signal);
      if (e instanceof NanoodleError || e?.name === "AbortError") throw e;
      const detail = scrubSecrets(e?.message, apiKey);
      throw new NanoodleError(`couldn't fetch ${redactUrl(current)}${detail ? ` (${detail})` : ""}`, { code: "network", cause: e });
    }
    if (isPassingStatus(response.status)) throw await refused(response, current);
    return { response };
  }, { fetch: fetchFn, signal, what: redactUrl(current), idleMs });
  const refused = async (response, current) => {
    const said = scrubSecrets(await response.text().catch(() => ""), apiKey);
    return new NanoodleError(`couldn't fetch ${redactUrl(current)} (HTTP ${response.status})${said ? ": " + said : ""}`,
      { code: "download", status: response.status });
  };

  try {
    if (!needsKey(start, origin)) return /^https?:/i.test(link) ? link : start.href;
    let current = start;
    for (let hop = 0; hop < MAX_HOPS; hop++) {
      const { response, bytes } = await retryGet(() => read(current), signal);
      if (bytes) {
        const type = mediaTypeOf(response);
        if (!bytes.length || isPageType(type)) {
          throw new NanoodleError(`${redactUrl(current)} answered with ${bytes.length ? type : "nothing"} instead of a file`, { code: "download" });
        }
        return bytesToDataUrl(bytes, type || undefined);
      }
      const next = redirectTarget(response, current.href);
      if (!next) throw await refused(response, current);
      await discard(response);
      if (!/^https?:$/.test(next.protocol) || next.username || next.password) {
        throw new NanoodleError(`${redactUrl(current)} redirects to no usable location`, { code: "download" });
      }
      // The file host's link keeps its signature, which the next reader needs. It is not opened here.
      if (!needsKey(next, origin)) return next.href;
      current = next;
    }
    throw new NanoodleError(`${redactUrl(start)} keeps redirecting and did not lead to a file`, { code: "download" });
  } catch (e) {
    if (!(e instanceof NanoodleError) || signal?.aborted) throw e;
    const file = runId == null ? fileId(start) : null;
    const where = runId != null ? ` — the finished result is NanoGPT job ${runId}` : file ? ` — NanoGPT file id ${file}` : "";
    throw new NanoodleError(e.message + where,
      { code: "download", url: start.href, ...(e.status ? { status: e.status } : {}), cause: e });
  }
}

__x.absoluteLink = absoluteLink; __x.resolveProviderMediaUrl = resolveProviderMediaUrl;
});
__def("cost.mjs", function (__x, __req) {
/** What a provider answer says a request cost, and the balance left. */

/**
 * A reported cost as money, or null when it is not one. A run can only spend,
 * so a negative, NaN or infinite figure is unknown rather than a refund: added
 * to the run total it would lower what a paid server charges while the total
 * still looked exact. Blank strings and non-numbers (true, [0.1]) are not
 * figures either, although Number() turns them into one, and neither is text
 * that is not a plain decimal number ("0x10", "12abc"), of which Number() or
 * parseFloat() would read a figure the provider never wrote. The pattern has
 * one way to match each digit (the point is not optional between two digit
 * runs), so a long string that fails is rejected in linear time.
 */
const DECIMAL_RE = /^\s*\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?\s*$/i;
function reportedUsd(v) {
  if (typeof v !== "number" && !(typeof v === "string" && DECIMAL_RE.test(v))) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Cost extraction (mirrors the app's costFromJson). USD priority:
 * j.cost (>0) → x_nanogpt_pricing.(costUsd|cost|amount) → metadata.cost → j.cost even when 0.
 * Present-but-zero = known-free (kept); absent = unknown. A figure that is not
 * a cost (see reportedUsd) counts as absent, so the next source is read.
 */
function costFromJson(j) {
  if (!j) return { usd: null, balance: null };
  const p = j.x_nanogpt_pricing;
  const pUsd = pricedUsd(p);
  const mUsd = j.metadata ? reportedUsd(j.metadata.cost) : null;
  const jUsd = typeof j.cost === "number" ? reportedUsd(j.cost) : null;
  const usd = jUsd != null && jUsd > 0 ? jUsd
    : pUsd != null ? pUsd
    : mUsd != null ? mUsd
    : jUsd;
  const balance = Number.isFinite(j.remainingBalance) ? j.remainingBalance
    : p && Number.isFinite(p.remainingBalance) ? p.remainingBalance
    : null;
  return { usd, balance };
}

function pricedUsd(p) {
  return p ? reportedUsd(p.costUsd) ?? reportedUsd(p.cost) ?? reportedUsd(p.amount) : null;
}

/** x-nanogpt-pricing holds the same object as x_nanogpt_pricing in a body, as JSON text. */
function pricingHeaderUsd(text) {
  if (!text) return null;
  try { return pricedUsd(JSON.parse(text)); } catch { return null; }
}

/**
 * Header-borne cost/balance: x-cost, x-nano-cost, then x-nanogpt-pricing; x-remaining-balance.
 * A figure that is not a cost counts as absent, so the next header is read, as in costFromJson.
 */
function costFromHeaders(r) {
  const g = (k) => (r && r.headers && r.headers.get ? r.headers.get(k) : null);
  const b = parseFloat(g("x-remaining-balance") || "");
  return {
    usd: reportedUsd(g("x-cost")) ?? reportedUsd(g("x-nano-cost")) ?? pricingHeaderUsd(g("x-nanogpt-pricing")),
    balance: Number.isFinite(b) ? b : null,
  };
}

/** JSON cost wins for usd; the x-remaining-balance header wins for balance. */
function costWithHeaders(j, r) {
  const fromJson = costFromJson(j);
  const fromHeaders = costFromHeaders(r);
  return {
    usd: fromJson.usd != null ? fromJson.usd : fromHeaders.usd,
    balance: fromHeaders.balance != null ? fromHeaders.balance : fromJson.balance,
  };
}

__x.costFromJson = costFromJson; __x.costFromHeaders = costFromHeaders; __x.costWithHeaders = costWithHeaders;
});
__def("image-options.mjs", function (__x, __req) {
// Model knobs may tune generation, but cannot replace node-owned request fields
// or smuggle routing/authentication settings into an image request.
function imageModelOpts(opts) {
  const out = {};
  if (!opts || typeof opts !== "object" || Array.isArray(opts)) return out;
  for (const [key, value] of Object.entries(opts)) {
    if (/^(?:model|prompt|size|n|responseformat|image|images|imageurl|imagedataurl|mask|maskurl|maskdataurl|key|apikey|xapikey|token|accesstoken|authorization|auth|headers|url|endpoint|baseurl|method|body|credentials|proxy|runid|requestid|isapirequest|paymentsource|paymentid|tojson|proto|prototype|constructor)$/i.test(key.replace(/[_-]/g, ""))) continue;
    out[key] = value;
  }
  return out;
}

__x.imageModelOpts = imageModelOpts;
});
__def("job-status.mjs", function (__x, __req) {
/** Reading the status answers of the job queue (video, 3D and audio). */

const DONE = new Set(["COMPLETED", "SUCCEEDED"]);
const FAILED = new Set(["FAILED", "ERROR", "CANCELED", "CANCELLED", "CONTENT_POLICY_VIOLATION"]);
/** Stages of a job that is still on its way. Any other word is waited for too, but not forever. */
const PENDING = new Set([
  "PENDING", "QUEUED", "IN_QUEUE", "WAITING", "SCHEDULED", "SUBMITTED", "CREATED", "ACCEPTED", "NOT_STARTED",
  "STARTING", "STARTED", "INITIALIZING", "PREPARING", "PROCESSING", "IN_PROGRESS", "RUNNING", "ACTIVE",
  "GENERATING", "RENDERING", "UPLOADING", "FINALIZING",
]);

const filledText = (value) => (typeof value === "string" && value.trim() ? value : "");

/** The status word of an answer, in capitals; "" when it has none. */
function statusOf(s) {
  return String(s.data?.status || s.status || "").trim().toUpperCase();
}

/** "done", "failed", "pending" or "unknown". */
function jobStage(status) {
  return DONE.has(status) ? "done" : FAILED.has(status) ? "failed" : PENDING.has(status) ? "pending" : "unknown";
}

/** Why a job failed, in the provider's words; "" when it does not say. */
function failureReason(s) {
  const from = (error) => filledText(error) || filledText(error?.message);
  return from(s.data?.error) || from(s.error) || filledText(s.message);
}

/**
 * Model URL from a 3D status poll. A completed payload is 3D only when
 * output.kind is "3d" or output.format is "glb" — a bare video url is not a model.
 * Idol's model_url is only a point-cloud preview: its real Gaussian splat is
 * model_mesh.url. Other models retain model_url, model.url, video.url, videoUrls[0].
 */
function model3dStatusUrl(s, model) {
  const out = (s && s.data && s.data.output) || (s && s.output) || {};
  const kind = String(out.kind || "").toLowerCase();
  const format = String(out.format || "").toLowerCase();
  if (kind !== "3d" && format !== "glb") return "";
  if (model === "speridlabs/idol") return (out.model_mesh && out.model_mesh.url) || "";
  const list = Array.isArray(out.videoUrls) ? out.videoUrls : [];
  const first = list.length ? list[0] : null;
  const fromList = typeof first === "string" ? first : (first && first.url) || "";
  return out.model_url || (out.model && out.model.url) || (out.video && out.video.url) || fromList || "";
}

/**
 * Labeled companion assets from a completed job's status payload (Edge Styles
 * S1). Providers return more than the primary output: MoGe-3 ships a depth map,
 * normals, a validity mask and a point cloud next to its GLB; LTX AlphaGen
 * ships an alpha matte and a ProRes cutout next to its video. They arrive as
 * `output.model3d_assets[]` / `output.processing_assets[]` — arrays of
 * {label, url, filename?, contentType?}. Until now every executor reduced the
 * payload to the primary URL and dropped the rest. Returns a normalized
 * [{label, url, kind}] list (kind: model3d | image | video | audio | file),
 * or [] when the payload carries no assets array.
 */
function parseStatusAssets(s) {
  const out = (s && s.data && s.data.output) || (s && s.output) || {};
  const raw = [];
  if (Array.isArray(out.model3d_assets)) raw.push(...out.model3d_assets);
  if (Array.isArray(out.processing_assets)) raw.push(...out.processing_assets);
  const assets = [];
  for (const a of raw) {
    if (!a || typeof a.url !== "string" || !a.url) continue;
    assets.push({ label: String(a.label || a.filename || ""), url: a.url, kind: assetKindOf(a) });
  }
  return assets;
}

function assetKindOf(a) {
  const ct = String(a.contentType || "").toLowerCase();
  if (ct.startsWith("image/")) return "image";
  if (ct.startsWith("video/")) return "video";
  if (ct.startsWith("audio/")) return "audio";
  if (ct.includes("gltf") || ct.includes("model/")) return "model3d";
  const path = String(a.url || "").split(/[?#]/)[0].toLowerCase();
  if (/\.(glb|gltf|fbx|obj|stl|ply|usdz|3mf)$/.test(path)) return "model3d";
  if (/\.(png|jpe?g|webp|gif|avif)$/.test(path)) return "image";
  if (/\.(mp4|mov|webm|mkv)$/.test(path)) return "video";
  if (/\.(mp3|wav|ogg|flac|m4a)$/.test(path)) return "audio";
  return "file";
}

/**
 * Role outputs for a node's companion assets (Edge Styles S1). The `assets`
 * port always carries the full normalized list as JSON, so nothing is ever
 * dropped; canonical roles additionally surface as typed ports a graph can
 * wire directly. First match wins per role; the primary URL never reappears
 * as an extra model port. Returns {} when there are no assets.
 * mediaKind "model3d": depth / normals / mask (image), points (model3d),
 *   model2..N for further 3D assets beyond the primary.
 * mediaKind "video": matte / cutout (video).
 */
function assetOutputs(assets, primaryUrl, mediaKind) {
  if (!assets || !assets.length) return {};
  const out = { assets: JSON.stringify(assets) };
  const taken = new Set();
  const claim = (role, test) => {
    const hit = assets.find((a) => !taken.has(a) && test(a));
    if (hit) { taken.add(hit); out[role] = hit.url; }
  };
  const labelHas = (a, word) => a.label.toLowerCase().includes(word);
  if (mediaKind === "model3d") {
    claim("depth", (a) => a.kind === "image" && labelHas(a, "depth"));
    claim("normals", (a) => a.kind === "image" && labelHas(a, "normal"));
    claim("mask", (a) => a.kind === "image" && labelHas(a, "mask"));
    claim("points", (a) => a.kind === "model3d" && (labelHas(a, "point") || /\.ply$/i.test(a.url.split(/[?#]/)[0])));
    let n = 2;
    for (const a of assets) {
      if (a.kind !== "model3d" || taken.has(a) || a.url === primaryUrl) continue;
      taken.add(a);
      out["model" + n++] = a.url;
    }
  } else if (mediaKind === "video") {
    claim("matte", (a) => a.kind === "video" && labelHas(a, "matte"));
    claim("cutout", (a) => a.kind === "video" && a.url !== primaryUrl && (labelHas(a, "cutout") || labelHas(a, "alpha")));
  }
  return out;
}

__x.statusOf = statusOf; __x.jobStage = jobStage; __x.failureReason = failureReason; __x.model3dStatusUrl = model3dStatusUrl; __x.parseStatusAssets = parseStatusAssets; __x.assetOutputs = assetOutputs;
});
__def("ordered-json.mjs", function (__x, __req) {
/**
 * JSON objects whose key order matters. JavaScript moves keys that look like whole numbers ("10")
 * to the front of an object, so the wanted order is kept beside it.
 */
const keyOrder = new WeakMap();

/** An object with `value` under each key, that stringifyInOrder writes in the order of `keys`. */
function orderedObject(keys, value) {
  const object = Object.fromEntries(keys.map((key) => [key, value]));
  keyOrder.set(object, keys);
  return object;
}

/** The keys of an object, in orderedObject's order when it has one. */
const orderedKeys = (object) => keyOrder.get(object) ?? Object.keys(object);

/** JSON.stringify for plain data, except that orderedObject's order is kept. */
function stringifyInOrder(value) {
  if (Array.isArray(value)) return "[" + value.map((item) => stringifyInOrder(item) ?? "null").join(",") + "]";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const parts = [];
  for (const key of orderedKeys(value)) {
    const text = stringifyInOrder(value[key]);
    if (text !== undefined) parts.push(JSON.stringify(key) + ":" + text);
  }
  return "{" + parts.join(",") + "}";
}

__x.orderedObject = orderedObject; __x.orderedKeys = orderedKeys; __x.stringifyInOrder = stringifyInOrder;
});
__def("unset.mjs", function (__x, __req) {
// Whether a node setting counts as left empty. The runner (nodes.mjs,
// client.mjs) and the estimate (estimate.mjs) both ask this one question, so a
// setting the run leaves out of its request is priced exactly as an empty one:
// one rule, not two kept in step by hand.
//
// A length, size, resolution, aspect or token cap is empty when it is missing,
// false, NaN, blank, or zero: 0, -0, "0", " 0 ", "00", "0.0". No request asks
// for a zero-second clip or a zero size. The runner used to drop some of these
// (the number 0) and send others (the string "0"), and the provider then billed
// its own default length while the estimate priced the shortest one. Any other
// value ("5", "5s", "auto", "720p") is a setting and goes out as given.
//
// Only text or a number can be a setting. Anything else (a list such as [0] or
// ["5"], an object, true, an infinite number that a JSON request cannot carry)
// is empty too: the run leaves it out rather than send something whose meaning
// is up to the provider. A list used to go out as written while the estimate
// read [0] as 0 and priced the shortest length.
function isUnset(v) {
  if (typeof v === "number") return !Number.isFinite(v) || v === 0;   // NaN, ±Infinity, 0, -0
  if (typeof v !== "string") return true;                             // missing, null, false, true, a list, an object
  const t = v.trim();
  return t === "" || Number(t) === 0;
}

__x.isUnset = isUnset;
});
__def("version.mjs", function (__x, __req) {
/** This package's version, for the user agent. A test keeps it equal to package.json. */
const VERSION = "0.18.1";

__x.VERSION = VERSION;
});
__def("io-specs.mjs", function (__x, __req) {
const { CRAFT_EFFORT, CRAFT_ROUNDS, GAME_ROUNDS } = __req("model-rules.mjs");

/** Which node types contribute user inputs, and with what fields (mirrors play.html INPUT_SPECS). */
const INPUT_SPECS = {
  text:    [{ f: "text",   label: "Text",  kind: "textarea" }],
  upload:  [{ f: "image",  label: "Image", kind: "image" }],
  aupload: [{ f: "audio",  label: "Audio", kind: "audio" }],
  vupload: [{ f: "video",  label: "Video", kind: "video" }],
  mupload: [{ f: "model",  label: "3D file", kind: "model3d" }],
  llm:     [{ f: "prompt", label: "Prompt", kind: "textarea" },
            { f: "system", label: "System prompt", kind: "textarea", optional: true, def: "You are a helpful, concise assistant." }],
  game:    [{ f: "prompt", label: "Game idea", kind: "textarea" },
            { f: "game", label: "Game to change", kind: "textarea", optional: true }],
  draw2d:  [{ f: "prompt", label: "Drawing", kind: "textarea" }],
  build3d: [{ f: "prompt", label: "3D model", kind: "textarea" }],
  image:   [{ f: "prompt", label: "Image prompt", kind: "textarea" }],
  tvideo:  [{ f: "prompt", label: "Video prompt", kind: "textarea" }],
  music:   [{ f: "prompt", label: "Style / prompt", kind: "textarea" }],
  remix:   [{ f: "prompt", label: "Style / direction", kind: "textarea" }],
  tts:     [{ f: "prompt", label: "Text to speak", kind: "textarea" }],
  // Optional: image-only 3D models run with a photo and no prompt.
  model3d: [{ f: "prompt", label: "3D prompt", kind: "textarea", optional: true }],
  endpoint:[{ f: "prompt", label: "Prompt", kind: "textarea" }],
};

// Option lists verbatim from play.html (SIZES line 897, DURATIONS line 3232).
// Sizes, aspect ratios and durations depend on the chosen model ("2k", "8"…), so
// those lists are suggestions (open: true), as are provider-defined reasoning efforts
// and endpoint modes that may carry a route. Every other select accepts only its options.
const SIZES = ["1024x1024", "1024x1536", "1536x1024", "auto"];
const DURATIONS = ["5", "10"];

const CRAFT_SETTINGS = [
  { f: "model", label: "Model", kind: "model" },
  { f: "rounds", label: "Improvements at most", kind: "number", def: String(CRAFT_ROUNDS) },
  { f: "reasoningEffort", label: "Reasoning effort", kind: "select", options: ["default", "low", "medium", "high"], open: true, def: CRAFT_EFFORT },
];

/** Per-node knobs that are not part of the IO shape (mirrors play.html SETTING_SPECS). */
const SETTING_SPECS = {
  llm: [
    { f: "model", label: "Model", kind: "model" },
    { f: "temperature", label: "Temperature", kind: "number", def: "0.8" },
    { f: "maxTokens", label: "Max tokens", kind: "number" },
    { f: "format", label: "Output format", kind: "select", options: ["Text", "JSON"], def: "Text" },
    { f: "reasoningEffort", label: "Reasoning effort", kind: "select", options: ["default", "low", "medium", "high"], open: true, def: "default" },
    { f: "showThinking", label: "Show thinking", kind: "boolean" },
  ],
  game: [
    { f: "model", label: "Model", kind: "model" },
    { f: "rounds", label: "Repairs at most", kind: "number", def: String(GAME_ROUNDS) },
    { f: "reasoningEffort", label: "Reasoning effort", kind: "select", options: ["default", "low", "medium", "high"], open: true, def: "default" },
  ],
  draw2d: CRAFT_SETTINGS,
  build3d: CRAFT_SETTINGS,
  vision: [
    { f: "model", label: "Model", kind: "model" },
    { f: "q", label: "Question", kind: "textarea", def: "Describe this image." },
  ],
  decide: [
    { f: "model", label: "Model", kind: "model" },
    { f: "mode", label: "Decide", kind: "select", options: ["pick", "choose", "score", "yesno"], def: "pick" },
    { f: "question", label: "Question", kind: "textarea" },
    { f: "options", label: "Labels (one per line)", kind: "textarea" },
    { f: "levels", label: "Scale (worst → best, one per line)", kind: "textarea", def: "poor\nokay\ngood\ngreat" },
    { f: "gate", label: "Gate: stop downstream on no", kind: "boolean" },
  ],
  image: [
    { f: "model", label: "Model", kind: "model" },
    { f: "size", label: "Image size", kind: "select", options: SIZES, open: true, def: "1024x1024" },
    { f: "variations", label: "Variations", kind: "number", def: "1" },
    { f: "seed", label: "Seed", kind: "number" },
  ],
  edit: [
    { f: "model", label: "Model", kind: "model" },
    { f: "prompt", label: "Edit instruction", kind: "textarea" },
    { f: "size", label: "Image size", kind: "select", options: SIZES, open: true, def: "1024x1024" },
    { f: "seed", label: "Seed", kind: "number" },
  ],
  tvideo: [
    { f: "model", label: "Model", kind: "model" },
    { f: "resolution", label: "Resolution", kind: "select", def: "" },
    { f: "aspect", label: "Aspect ratio", kind: "select", options: ["16:9", "9:16", "1:1", "4:3", "3:4"], open: true, def: "16:9" },
    { f: "duration", label: "Duration", kind: "select", options: DURATIONS, open: true, def: "5" },
  ],
  ivideo: [
    { f: "model", label: "Model", kind: "model" },
    { f: "prompt", label: "Motion prompt", kind: "textarea" },
    { f: "resolution", label: "Resolution", kind: "select", def: "" },
    { f: "aspect", label: "Aspect ratio", kind: "select", options: ["16:9", "9:16", "1:1", "4:3", "3:4"], open: true, def: "16:9" },
    { f: "duration", label: "Duration", kind: "select", options: DURATIONS, open: true, def: "5" },
  ],
  vedit: [
    { f: "model", label: "Model", kind: "model" },
    { f: "prompt", label: "Edit instruction", kind: "textarea" },
    { f: "resolution", label: "Resolution", kind: "select", def: "" },
  ],
  lipsync: [
    { f: "model", label: "Model", kind: "model" },
    { f: "prompt", label: "Guidance prompt", kind: "textarea" },
    { f: "resolution", label: "Resolution", kind: "select", def: "" },
  ],
  music: [
    { f: "model", label: "Model", kind: "model" },
    { f: "lyrics", label: "Lyrics", kind: "textarea" },
    { f: "instrumental", label: "Instrumental", kind: "boolean" },
    { f: "duration", label: "Duration (s)", kind: "number" },
    { f: "negative_prompt", label: "Negative prompt", kind: "textarea" },
    { f: "seed", label: "Seed", kind: "number" },
  ],
  remix: [
    { f: "model", label: "Model", kind: "model" },
    { f: "lyrics", label: "Lyrics", kind: "textarea" },
    { f: "duration", label: "Duration (s)", kind: "number" },
  ],
  tts: [
    { f: "model", label: "Model", kind: "model" },
    { f: "voice", label: "Voice", kind: "text" },
    { f: "speed", label: "Speed", kind: "number", def: "1" },
    { f: "instructions", label: "Voice instructions", kind: "textarea" },
  ],
  transcribe: [
    { f: "model", label: "Model", kind: "model" },
    { f: "language", label: "Language", kind: "text", def: "auto" },
  ],
  cleanvoice: [
    { f: "model", label: "Model", kind: "model" },
    { f: "url", label: "Public link (when nothing is wired)", kind: "text" },
  ],
  model3d: [
    { f: "model", label: "Model", kind: "model" },
  ],
  endpoint: [
    { f: "url", label: "URL", kind: "text", def: "http://127.0.0.1:8787/v1/chat/completions" },
    { f: "mode", label: "Mode", kind: "select", options: ["chat", "image", "video", "audio", "json"], open: true, def: "chat" },
    { f: "model", label: "Model", kind: "text", def: "local" },
    { f: "auth", label: "Authorization (optional)", kind: "text", def: "" },
  ],
  join: [{ f: "sep", label: "Separator (use \\n for a line break)", kind: "text", def: " " }],
  inpaint: [
    { f: "model", label: "Model", kind: "model" },
    { f: "size", label: "Image size", kind: "select", options: SIZES, open: true, def: "1024x1024" },
    { f: "seed", label: "Seed", kind: "number" },
  ],
  // local media knobs (play.html SETTING_SPECS) — shape-affecting fields for vframes/combine
  "slice-3d": [
    { f: "preset", label: "Preset", kind: "select", options: ["default", "character"], def: "default" },
    { f: "clip", label: "Animation clip", kind: "text", def: "" },
    { f: "frames", label: "Pose frames", kind: "number", min: 1, max: 64, def: "1" },
    { f: "slices", label: "Slices", kind: "number", min: 8, max: 128, def: "48" },
    { f: "resolution", label: "Tile resolution", kind: "number", min: 16, max: 128, def: "48" },
    { f: "palette", label: "Palette colors", kind: "number", min: 0, max: 64, def: "16" },
    { f: "outline", label: "Outline", kind: "boolean", def: true },
    { f: "upAxis", label: "Up axis", kind: "select", options: ["auto", "x", "y", "z"], def: "auto" },
  ],
  "sprite-stack-render": [
    { f: "yaw", label: "Yaw (degrees)", kind: "number", def: "35" },
    { f: "pitch", label: "Pitch (degrees)", kind: "number", min: 0, max: 90, def: "30" },
    { f: "spacing", label: "Layer spacing", kind: "number", min: 0, max: 4, def: "1" },
    { f: "scale", label: "Pixel scale", kind: "number", min: 1, max: 8, def: "3" },
    { f: "turntable", label: "Record turntable", kind: "boolean", def: false },
    { f: "duration", label: "Duration (s)", kind: "number", min: 0.25, max: 30, def: "3" },
    { f: "fps", label: "Frames per second", kind: "number", min: 1, max: 60, def: "24" },
    { f: "yawStart", label: "Start yaw", kind: "number", def: "0" },
    { f: "yawEnd", label: "End yaw", kind: "number", def: "360" },
  ],
  resize: [
    { f: "mode", label: "Mode", kind: "select", options: ["fit", "fill", "exact"], def: "fit" },
    { f: "width", label: "Width", kind: "number" },
    { f: "height", label: "Height", kind: "number" },
  ],
  vframes: [
    { f: "dir", label: "Start from", kind: "select", options: ["end", "start"], def: "end" },
    { f: "frames", label: "Frames", kind: "number", def: "1", min: 1, max: 48 },
    { f: "gap", label: "Gap (s)", kind: "number", def: "0.5" },
    // Unset uses gap in seconds. An explicit 1 selects consecutive frames.
    { f: "stride", label: "Stride (every Nth frame)", kind: "number", min: 1 },
    { f: "startSec", label: "Range start (s)", kind: "number" },
    { f: "endSec", label: "Range end (s)", kind: "number" },
  ],
  render3d: [
    { f: "mode", label: "Output", kind: "select", options: ["image", "video"], def: "image" },
    { f: "azimuth", label: "Azimuth (deg)", kind: "number", def: "35" },
    { f: "elevation", label: "Elevation (deg)", kind: "number", def: "18" },
    { f: "distance", label: "Distance (× size)", kind: "number", def: "1.9" },
    { f: "width", label: "Width", kind: "number", def: "800" },
    { f: "height", label: "Height", kind: "number", def: "600" },
    { f: "background", label: "Background", kind: "select", options: ["dark", "light", "transparent"], def: "dark" },
    { f: "clipAxis", label: "Slice axis", kind: "select", options: ["none", "x", "y", "z"], def: "none" },
    { f: "clipPos", label: "Slice position (-1..1)", kind: "number", def: "0" },
    { f: "clipSweep", label: "Video: sweep the slice", kind: "boolean" },
    { f: "explode", label: "Explode parts (0..1)", kind: "number", def: "0" },
    { f: "isolate", label: "Isolate part (index, name, or largest)", kind: "text" },
    { f: "animClip", label: "Animation clip (name or index)", kind: "text" },
    { f: "animTime", label: "Animation time (s)", kind: "number", def: "0" },
    { f: "turntable", label: "Video: turntable (deg)", kind: "number", def: "360" },
    { f: "duration", label: "Video: duration (s)", kind: "number", def: "2" },
    { f: "fps", label: "Video: fps", kind: "number", def: "24" },
  ],
  combine: [
    { f: "dedup", label: "Trim duplicate seam frame", kind: "boolean", def: true },
  ],
  composite: [
    { f: "layout", label: "Layout", kind: "select", options: ["over", "row", "grid"], def: "over" },
    { f: "gap", label: "Gap (px)", kind: "number", def: "0" },
    { f: "background", label: "Background", kind: "select", options: ["transparent", "dark", "light"], def: "transparent" },
  ],
  soundtrack: [
    { f: "loop", label: "Loop audio to fill video", kind: "boolean", def: false },
  ],
  depthshift: [
    { f: "shiftX", label: "Horizontal shift (px at nearest depth)", kind: "number", def: "24" },
    { f: "shiftY", label: "Vertical shift (px at nearest depth)", kind: "number", def: "0" },
    { f: "frames", label: "Frames (one seamless loop)", kind: "number", def: "24" },
    { f: "fps", label: "FPS", kind: "number", def: "24" },
  ],
  trim: [
    { f: "start", label: "Start (s)", kind: "number", def: "0" },
    { f: "length", label: "Length (s)", kind: "number", def: "30" },
  ],
  extractaudio: [
    { f: "start", label: "Start (s)", kind: "number", def: "0" },
    { f: "length", label: "Length (s)", kind: "number" },
  ],
};

__x.INPUT_SPECS = INPUT_SPECS; __x.SETTING_SPECS = SETTING_SPECS;
});
__def("sprite-stack.mjs", function (__x, __req) {
const { breather } = __req("deadline.mjs");
const { NanoodleError } = __req("errors.mjs");
const { viewPlan, softwareView, flag, turntablePlan, slicePlan, startYaw } = __req("sprite-projection.mjs");
const { encodePngRgba } = __req("image-ops.mjs");
const { encodeSpriteMp4 } = __req("sprite-video.mjs");
const { MediaRef, bytesToDataUrl } = __req("media.mjs");
const { gaussianModel, trianglePoses } = __req("sprite-model.mjs");
const { expandModelBounds, slicePixels } = __req("sprite-slices.mjs");
const { readStackApng, writeStackApng } = __req("sprite-sequence.mjs");
const { collectPoses, poseReader } = __req("sprite-poses.mjs");
const { decodePngPixels } = __req("png-decoder.mjs");

function canvas(width, height) {
  if (typeof document === "undefined") throw new Error("Sprite stacking requires a browser with Canvas 2D.");
  const el = document.createElement("canvas");
  el.width = width;
  el.height = height;
  return el;
}
async function bitmap(blob) {
  if (typeof createImageBitmap === "function") return createImageBitmap(blob);
  const url = URL.createObjectURL(blob),
    img = new Image();
  try {
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function imagePixels(blob) {
  const img = await bitmap(blob);
  try {
    const ctx = canvas(img.width, img.height).getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, img.width, img.height);
  } finally {
    img.close?.();
  }
}
async function readMedia(value, ctx) {
  const media = new MediaRef(String(value), { fetch: ctx?.fetch });
  return media.bytes({ signal: ctx?.signal });
}
function png(el) {
  const result = el.toDataURL("image/png");
  if (!result.startsWith("data:image/png")) throw new Error("The atlas exceeds this browser’s canvas limit.");
  return result;
}

function stackView(sheet, fields) {
  const { tile, layers, scale, rise, squash, w, h } = viewPlan(sheet, fields);
  const el = canvas(w, h),
    ctx = el.getContext("2d", { willReadFrequently: flag(fields.turntable, false) });
  function draw(yaw) {
    ctx.resetTransform();
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    const a = (yaw * Math.PI) / 180,
      c = Math.cos(a) * scale,
      s = Math.sin(a) * scale;
    for (let l = 0; l < layers; l++) {
      ctx.setTransform(c, s * squash, -s, c * squash, w / 2, h / 2 + ((layers - 1) / 2 - l) * rise * scale);
      ctx.drawImage(sheet, l * tile, 0, tile, tile, -tile / 2, -tile / 2, tile, tile);
    }
    ctx.resetTransform();
  }
  return { el, ctx, draw };
}

async function frameUrl(frame) {
  return bytesToDataUrl(await encodePngRgba(frame.width, frame.height, frame.data), "image/png");
}

async function encodeViews(count, duration, drawFrame, signal) {
  const check = breather(signal);
  async function* frames() {
    for (let i = 0; i < count; i++) {
      await check();
      yield drawFrame(i);
    }
  }
  return bytesToDataUrl(await encodeSpriteMp4(frames(), duration), "video/mp4");
}

function encodeTurntable(draw, fields, signal) {
  const { duration, from, to, count } = turntablePlan(fields);
  return encodeViews(count, duration, (i) => draw(from + ((to - from) * i) / (count - 1)), signal);
}

async function slice3d(node, inp, ctx) {
  const fields = node.fields || {};
  const { size, layers, palette, frames } = slicePlan(fields);
  const clip = fields.clip ?? "";
  const headless = typeof document === "undefined";
  const pixels = headless
    ? (await import("./sprite-image.mjs")).decodeSpriteBytes
    : (raw, mime) => imagePixels(new Blob([raw], { type: mime }));
  const bytes = await readMedia(inp.model, ctx);
  let poses;
  if (bytes[0] === 112 && bytes[1] === 108 && bytes[2] === 121) {
    if (frames > 1 || clip)
      throw new NanoodleError("Gaussian PLY has no animation clips. Clear clip and set frames to 1 for a static sheet.", { code: "invalid-setting" });
    const model = gaussianModel(bytes);
    poses = { pose: () => model };
  } else {
    poses = await trianglePoses(bytes, pixels, { clip, frames });
  }
  const check = breather(ctx?.signal);
  const firstModel = poses.pose(0);
  const bounds = expandModelBounds(firstModel);
  for (let i = 1; i < frames; i++) {
    await check();
    expandModelBounds(poses.pose(i), bounds);
  }
  const supplied = palette && inp.paletteImage ? await pixels(await readMedia(inp.paletteImage, ctx)) : null;
  const options = { size, layers, axis: fields.upAxis || "auto", outline: flag(fields.outline, true), palette };
  await check();
  const first = slicePixels(firstModel, options, supplied, bounds);
  const sheet = { width: first.width, height: first.height, data: first.rgba };
  if (frames > 1) {
    const pending = collectPoses(ctx);
    async function* pngFrames() {
      pending?.add(first.rgba);
      yield encodePngRgba(first.width, first.height, first.rgba);
      for (let i = 1; i < frames; i++) {
        await check();
        const frame = slicePixels(poses.pose(i), options, supplied, bounds);
        pending?.add(frame.rgba);
        yield encodePngRgba(frame.width, frame.height, frame.rgba);
      }
    }
    const animation = poses.animation;
    const encoded = await writeStackApng(frames, animation.duration / frames, pngFrames());
    const url = bytesToDataUrl(encoded, "image/png");
    const image = await frameUrl(softwareView(sheet, {})(35));
    pending?.save(url);
    return {
      sheet: url,
      image,
      layout: JSON.stringify({ ...first.layout, animation }),
    };
  }
  if (headless) {
    return {
      sheet: await frameUrl(sheet),
      layout: JSON.stringify(first.layout),
      image: await frameUrl(softwareView(sheet, {})(35)),
    };
  }
  const el = canvas(size * layers, size);
  el.getContext("2d").putImageData(new ImageData(first.rgba, first.width, first.height), 0, 0);
  const view = stackView(el, {});
  view.draw(35);
  return { sheet: png(el), layout: JSON.stringify(first.layout), image: png(view.el) };
}

// Keep only the current decoded atlas. Long gait loops can reuse one pose for
// several output frames, or skip poses when the turntable fps is lower.
async function renderSequence(sequence, fields, yaw, signal, readPose) {
  let previous = -1, draw;
  async function pose(index, angle) {
    if (previous !== index) {
      const data = readPose ? readPose(index) :
        (await decodePngPixels(sequence.png(index), { maxDim: 128, allowSpriteStrip: true })).rgba;
      draw = softwareView({ width: sequence.width, height: sequence.height, data }, fields);
      previous = index;
    }
    return draw(angle);
  }
  const first = await pose(0, yaw);
  const image = await frameUrl(first);
  if (!flag(fields.turntable, false)) {
    const video = await encodeViews(sequence.length, sequence.duration, i => i === 0 ? first : pose(i, yaw), signal);
    return { image, video };
  }
  const { duration, from, to, count } = turntablePlan(fields);
  const video = await encodeViews(count, duration, i => {
    const time = i * duration / count;
    const index = Math.floor(time * sequence.length / sequence.duration) % sequence.length;
    return pose(index, from + (to - from) * i / (count - 1));
  }, signal);
  return { image, video };
}

async function renderSpriteStack(node, inp, ctx) {
  const fields = node.fields || {},
    bytes = await readMedia(inp.sheet, ctx);
  const yaw = startYaw(fields);
  const sequence = readStackApng(bytes);
  if (sequence) return renderSequence(sequence, fields, yaw, ctx?.signal, poseReader(ctx, inp.sheet, sequence));
  if (typeof document === "undefined") {
    const { decodeSpriteBytes } = await import("./sprite-image.mjs");
    const sheet = await decodeSpriteBytes(bytes);
    const draw = softwareView(sheet, fields);
    const image = await frameUrl(draw(yaw));
    if (!flag(fields.turntable, false)) return { image };
    return { image, video: await encodeTurntable(draw, fields, ctx?.signal) };
  }
  const sheet = await bitmap(new Blob([bytes]));
  try {
    const view = stackView(sheet, fields);
    view.draw(yaw);
    const image = png(view.el);
    if (!flag(fields.turntable, false)) return { image };
    const draw = (angle) => {
      view.draw(angle);
      return view.ctx.getImageData(0, 0, view.el.width, view.el.height);
    };
    return { image, video: await encodeTurntable(draw, fields, ctx?.signal) };
  } finally {
    sheet.close?.();
  }
}

__x.slice3d = slice3d; __x.renderSpriteStack = renderSpriteStack;
});
__def("air.mjs", function (__x, __req) {
/** Models named by an AIR (civitai:MODEL@VERSION, runware:id@rev, persona:MODEL@VERSION). */
const { modelId } = __req("catalog.mjs");
const { NanoodleError } = __req("errors.mjs");
const { AIR_MODEL_RE, AIR_NO_NEGATIVE_RE, CUSTOM_AIR_MODEL } = __req("model-rules.mjs");

/** The AIR in what an author pastes: an AIR, a bare MODEL@VERSION, or a CivitAI page link. */
function normalizeAir(raw) {
  const s = String(raw ?? "").trim();
  if (/^civitai:\d+@\d+/i.test(s)) return s.replace(/^civitai:/i, "civitai:");
  if (/^persona:\d+@\d+/i.test(s)) return s.replace(/^persona:/i, "persona:");
  if (/^runware:[^\s@]+@[^\s@]+$/i.test(s)) return s.replace(/^runware:/i, "runware:");
  const bare = /^(\d+)@(\d+)$/.exec(s);
  if (bare) return "civitai:" + bare[1] + "@" + bare[2];
  const mid = /civitai\.com\/models\/(\d+)/i.exec(s);
  const vid = /[?&]modelVersionId=(\d+)/i.exec(s);
  if (mid && vid) return "civitai:" + mid[1] + "@" + vid[1];
  return s;
}

/** The request keys of an image step whose model is an AIR: {} for any other model. Refuses an unusable AIR. */
function airParams(n) {
  const model = modelId(n), out = {};
  let air = model;
  if (model === CUSTOM_AIR_MODEL) {
    air = normalizeAir(n.fields.customCivitaiAir);
    if (!air) throw new NanoodleError("select a CivitAI model — pick a preset or paste an AIR (civitai:/runware:/persona:…)", { code: "invalid-setting" });
    if (!/^(?:civitai:\d+@\d+|persona:\d+@\d+|runware:[^\s@]+@[^\s@]+)$/i.test(air)) {
      throw new NanoodleError("AIR must look like civitai:MODEL@VERSION, runware:id@rev, or persona:MODEL@VERSION", { code: "invalid-setting" });
    }
    out.customCivitaiAir = air;
  } else if (!AIR_MODEL_RE.test(model)) return out;
  // snake_case only — negativePrompt (camelCase) is silently dropped by the API; a same-seed
  // probe on persona:376130@2456367 confirmed negative_prompt reaches the sampler (2026-07-18)
  const negative = String(n.fields.negativePrompt ?? "").trim();
  if (negative && !AIR_NO_NEGATIVE_RE.test(air)) out.negative_prompt = negative;
  return out;
}

__x.airParams = airParams;
});
__def("audio-params.mjs", function (__x, __req) {
/** The settings of a Music, Speech or Remix step as request keys. */
const { catItem, modelId } = __req("catalog.mjs");
const { NanoodleError } = __req("errors.mjs");
const { SONG_COUNT_RE } = __req("model-rules.mjs");
const { isUnset } = __req("unset.mjs");
const { jsNumber } = __req("values.mjs");

const filledText = (v) => v != null && String(v).trim() !== "";

/** fields.extraJson, the author's own request keys: JSON text, or an object a tool already parsed. */
function extraParams(f) {
  let extra = f.extraJson;
  if (!extra || !filledText(extra)) return {};
  if (typeof extra === "string") {
    try { extra = JSON.parse(extra); }
    catch { throw new NanoodleError("advanced params: invalid JSON in extraJson", { code: "invalid-setting" }); }
  }
  if (extra === null || typeof extra !== "object" || Array.isArray(extra)) {
    throw new NanoodleError("advanced params: extraJson must be a JSON object", { code: "invalid-setting" });
  }
  return extra;
}

/**
 * The spoken language of a Speech step: { send } when it goes out, { ignored } with the reason when a
 * filled-in one does not, else {}. It goes out only to a model whose row lists languages.
 *
 * Until December 2026 the editor filled in the first language of the list where the row names no
 * default, or says that the model detects the language by itself: "ar" for HeyGen. Nobody chose that
 * one, and an English text must not be read as Arabic. So there the first one goes out only when it was
 * picked: the editor saves a picked language as `languagePicked` too, and a wire or a setting counts.
 */
function speechLanguage(f, catalog) {
  const listed = catItem(catalog, "audio", modelId({ fields: f }))?.supported_parameters?.language;
  const language = typeof f.language === "string" ? f.language.trim() : "";
  if (!Array.isArray(listed?.values) || !listed.values.length || !language) return {};
  if (language.toLowerCase() === "auto" || language === listed.default) return {};
  const byHand = `To ask for it, put {"language": ${JSON.stringify(language)}} into extraJson.`;
  if (!listed.values.includes(language)) {
    return { ignored: `the language "${language}" was not sent, because this model does not list it. ${byHand}` };
  }
  if (language === listed.values[0] && String(f.languagePicked ?? "").trim() !== language && (listed.default == null || listed.autodetect_when_omitted === true)) {
    return { ignored: `the language "${language}" was not sent, because the editor used to fill it in by itself. The model detects the language. ${byHand}` };
  }
  return { send: language };
}

/**
 * Faithful to the app's collectAudioParams: only what is filled in, defaults left out, extraJson
 * last. With an opt-in catalog the app's cat:* gates apply: a setting is left out only when the
 * model is IN the catalog and does not list it. No catalog: everything goes out.
 */
function audioParams(n, catalog) {
  const f = n.fields, body = {};
  const put = (key, value) => { if (value != null) body[key] = value; };
  const putText = (key) => { if (filledText(f[key])) body[key] = f[key]; };
  const m = catItem(catalog, "audio", modelId(n));
  const sp = m?.supported_parameters || null;
  const hasRange = !sp || (sp.min_duration != null && sp.max_duration != null);       // cat:duration
  const pricedBySecond = !sp || +(m.pricing || {}).per_second > 0;                      // cat:secduration
  const hasVoices = !sp || (Array.isArray(sp.voices) && sp.voices.length > 0);         // cat:voices
  const formats = Array.isArray(sp?.output_format?.values) ? sp.output_format.values : null;
  // A zero or false length (isUnset) is no length: left out, as the estimate prices it.
  const putDuration = () => { if (!isUnset(f.duration)) put("duration", jsNumber(f.duration)); };
  // Yue2 catalogs the file type as output_format (mp3/wav/flac). The OpenAI response_format key is
  // ignored there, so a wav or flac choice came back as mp3.
  const putFormat = () => {
    const format = f.response_format;
    if (!filledText(format)) return;
    if (!formats) { if (format !== "mp3") body.response_format = format; }
    else if (formats.includes(format) && format !== (sp.output_format.default ?? "mp3")) body.output_format = format;
  };

  if (n.type === "music") {
    putText("lyrics");
    if (f.instrumental === true || f.instrumental === "true") body.instrumental = true;
    if (hasRange) putDuration();
    putText("negative_prompt");
    put("seed", jsNumber(f.seed));
    putFormat();
  } else if (n.type === "tts") {
    if (hasVoices) putText("voice");
    const speed = jsNumber(f.speed);
    if (speed !== 1) put("speed", speed);
    putText("instructions");
    put("language", speechLanguage(f, catalog).send);
    putFormat();
  } else if (n.type === "remix") {
    putText("lyrics");
    if (hasRange && pricedBySecond) putDuration();
    // A cover model whose catalog row lists no formats must not receive a stale response_format.
    if (!sp || formats?.length) putFormat();
  }
  Object.assign(body, extraParams(f));
  // After extraJson, which could ask for (and bill) several songs while the step keeps one link:
  // no count means one track at the model's default.
  if (n.type === "music" || n.type === "remix") {
    for (const key of Object.keys(body)) if (SONG_COUNT_RE.test(key)) delete body[key];
  }
  return body;
}

__x.filledText = filledText; __x.extraParams = extraParams; __x.speechLanguage = speechLanguage; __x.audioParams = audioParams;
});
__def("lora.mjs", function (__x, __req) {
/**
 * LoRA style adapters for image and video models. The provider pulls the file itself from
 * HuggingFace or any direct .safetensors link. Links it cannot open are refused with guidance
 * before the paid call, instead of buying a charged 422.
 */
const { modelId } = __req("catalog.mjs");
const { NanoodleError } = __req("errors.mjs");
const { IMAGE_LORA_RE, IMAGE_NO_LORA_RE, LORA_FAMILIES, LORA_SLOTS } = __req("model-rules.mjs");
const { jsNumber } = __req("values.mjs");

const IMAGE_STEPS = new Set(["image", "edit", "inpaint"]);

const refuse = (message) => { throw new NanoodleError(message, { code: "invalid-setting" }); };

function normalizeLoraUrl(u) {
  if (/\b(civitai\.com|civitai\.red|civit\.ai)\b/i.test(u)) {
    refuse("CivitAI links can't be fetched directly — download the .safetensors and re-host it (e.g. on HuggingFace), then paste that URL.");
  }
  if (/(^|\/\/|\.)huggingface\.co\//i.test(u)) {
    const direct = u.replace("/blob/", "/resolve/");
    if (!/\/resolve\/.+\.safetensors(\?|$)/i.test(direct)) {
      refuse("Link the .safetensors file on HuggingFace: open it and use Copy download link (…/resolve/main/your-lora.safetensors).");
    }
    return direct;
  }
  if (/^[\w.-]+\/[\w.-]+$/.test(u)) {
    refuse("That looks like a HuggingFace repo id — open the .safetensors file and copy its download link (…/resolve/main/your-lora.safetensors).");
  }
  if (!/^https?:\/\//i.test(u)) {
    refuse("LoRA must be a direct https URL to a .safetensors file (HuggingFace or any host).");
  }
  return u;
}

function loraFamily(model) {
  const id = model.toLowerCase();
  return LORA_FAMILIES.find(([words]) => words.every((word) => id.includes(word)))?.[1] ?? null;
}

/** The adapters a step names, without blank rows. */
function nodeLoras(f) {
  // Older graphs have one adapter in two fields.
  const rows = Array.isArray(f.loras) ? f.loras : [{ url: f.loraUrl, strength: f.loraStrength }];
  return rows.map((row) => ({ url: String(row?.url ?? "").trim(), scale: jsNumber(row?.strength) ?? 1 })).filter((row) => row.url);
}

/** The LoRA keys of a step's request: {} when it names none or its model takes none. */
function loraParams(n) {
  const model = modelId(n), family = loraFamily(model);
  if (!family || (IMAGE_STEPS.has(n.type) && (IMAGE_NO_LORA_RE.test(model) || !IMAGE_LORA_RE.test(model)))) return {};
  const slots = LORA_SLOTS[family];
  const items = nodeLoras(n.fields).slice(0, slots ?? 1).map(({ url, scale }) => ({ url: normalizeLoraUrl(url), scale }));
  if (!items.length) return {};
  if (slots) return Object.fromEntries(items.flatMap(({ url, scale }, i) => [[`lora_url_${i + 1}`, url], [`lora_scale_${i + 1}`, scale]]));
  const [{ url, scale }] = items;
  return family === "pimage" ? { lora_weights: url, lora_scale: scale } : { lora_url: url, lora_strength: scale };
}

__x.loraParams = loraParams;
});
__def("video-ops.mjs", function (__x, __req) {
/**
 * Video: taking frames out, joining clips, replacing the sound, and the depth-shift loop. Matching
 * MP4 files are joined here; everything else needs ffmpeg.
 */
const { breather, throwIfAborted } = __req("deadline.mjs");
const { NanoodleError } = __req("errors.mjs");
const { ffmpeg, ffprobe, h264Args, isFinal, readOutput, withTemp, writeInput } = __req("ffmpeg.mjs");
const { MAX_FRAMES } = __req("graph.mjs");
const { encodePngRgba, loadPixels } = __req("image-ops.mjs");
const { bytesToDataUrl, mediaBytes } = __req("media.mjs");
const { MP4CAT } = __req("mp4cat.mjs");
const { jsNumber, wholeNumber } = __req("values.mjs");

const JPEG = "image/jpeg", MP4 = "video/mp4";
const failed = (message) => new NanoodleError(message, { code: "media-failed" });
const badSetting = (message) => new NanoodleError(message, { code: "invalid-setting" });
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

const linkOf = (value) => String(value?.url ?? value);
const inputFile = async (dir, name, url, io) => writeInput(dir, name, await mediaBytes(url, io), linkOf(url));
const outputUrl = async (file, mime) => bytesToDataUrl(await readOutput(file), mime);

/* ---------- vframes ---------- */

const DEFAULT_GAP = 0.5;
/** Up to this many frames, jumping to each one is cheaper than reading the whole clip. */
const SEEK_FRAMES = 2;

/** What a frame step asks for, checked. stride, start and end are undefined when not set. */
function frameRequest({ count, gap, dir, stride, startSec, endSec } = {}) {
  const seconds = (value, name) => {
    if (value == null || String(value).trim() === "") return undefined;
    const n = jsNumber(value);
    if (n == null || n < 0) throw badSetting(`${name} must be a non-negative time in seconds`);
    return n;
  };
  const start = seconds(startSec, "startSec"), end = seconds(endSec, "endSec");
  let step;
  if (stride != null && String(stride).trim() !== "") {
    step = jsNumber(stride);
    if (!Number.isSafeInteger(step) || step < 1) throw badSetting("stride must be a positive integer");
  }
  if (end !== undefined && end < (start ?? 0)) throw badSetting("endSec must be at or after startSec");
  return {
    count: clamp(wholeNumber(count, 1), 1, MAX_FRAMES),
    gap: Math.max(0, jsNumber(gap) ?? DEFAULT_GAP),
    fromEnd: (dir || "end") === "end",
    stride: step, start, end,
  };
}

/**
 * Every picture of a clip in display order as { ticks, time }: its timestamp, and seconds since the
 * first picture. `tick` is the length of one tick in seconds.
 */
async function readFrameTimes(file, signal) {
  const { streams, frames = [] } = await ffprobe(["-select_streams", "V:0", "-show_frames",
    "-show_entries", "stream=time_base:frame=best_effort_timestamp"], file, { signal });
  const [units, scale] = String(streams?.[0]?.time_base || "").split("/").map(Number);
  const origin = frames[0]?.best_effort_timestamp;
  if (!(units > 0 && scale > 0) || !Number.isSafeInteger(origin)) throw failed("video has no readable frame timestamps");
  let previous = origin;
  const times = frames.map(({ best_effort_timestamp: ticks }) => {
    if (!Number.isSafeInteger(ticks) || ticks < previous) throw failed("video frame timestamps are missing or out of order");
    previous = ticks;
    return { ticks, time: (ticks - origin) * units / scale };
  });
  return { frames: times, tick: units / scale };
}

/** Frame numbers for a request with a range or a stride: real times decide, whatever the frame rate. */
function framesInRange(frames, { count, stride, gap, start = 0, end = Infinity, fromEnd }) {
  const inside = frames.map(({ time }, index) => ({ index, time })).filter(({ time }) => time + 1e-9 >= start && time <= end + 1e-9);
  if (!inside.length) throw failed("no video frames in the requested time range");
  if (fromEnd) inside.reverse();
  const picked = [];
  let last;
  for (const [offset, { index, time }] of inside.entries()) {
    if (stride ? offset % stride !== 0 : last !== undefined && Math.abs(time - last) + 1e-9 < gap) continue;
    picked.push(index);
    last = time;
    if (picked.length === count) break;
  }
  return picked;
}

/** How long the picture lasts, and the times a request without a range asks for, in port order. */
async function seekTimes(file, { count, gap, fromEnd }, signal) {
  const { streams, format } = await ffprobe(["-select_streams", "V:0",
    "-show_entries", "stream=duration,avg_frame_rate:format=duration,start_time"], file, { signal });
  const stream = streams?.[0] ?? {};
  // Prefer the VIDEO stream's duration: the container's includes the audio track, which routinely
  // outlasts the last picture (-shortest muxes, padded AAC). Nothing is left to decode near THAT end.
  const duration = Math.min(...[stream.duration, format?.duration].map(parseFloat).filter((d) => d > 0));
  if (!Number.isFinite(duration)) throw failed("video has no readable duration");
  // The last picture starts a full frame before the end, so step back by more than one frame:
  // 1.5 at the stated rate, 0.1 s when there is none.
  const [n, d] = String(stream.avg_frame_rate || "").split("/").map(Number);
  const last = Math.max(0, duration - (n > 0 && d > 0 ? 1.5 * d / n : 0.1));
  const times = Array.from({ length: count }, (_, i) => clamp(fromEnd ? last - i * gap : i * gap, 0, last));
  return { times, startTime: parseFloat(format?.start_time) || 0 };
}

/** The frame that ffmpeg shows first after "-ss time": the first one at or after it. -1 when there is none. */
function frameAt(frames, tick, time) {
  const wanted = Math.round(time / tick);
  let low = 0, high = frames.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (frames[middle].ticks < wanted) low = middle + 1; else high = middle;
  }
  return low < frames.length ? low : -1;
}

/**
 * Frame numbers for times past which there is no picture: some files only state the length of their
 * sound. Counting back, go on from the real last picture; forward, repeat it.
 */
function framesFromTail(frames, count, { gap, fromEnd }) {
  if (!fromEnd || !gap) return Array(count).fill(frames.length - 1);
  const picked = framesInRange(frames, { count, gap, fromEnd });
  while (picked.length < count) picked.push(picked.at(-1));
  return picked;
}

/** Save pictures by their number in one pass over the clip. A number may come up more than once. */
async function saveFrames(file, dir, numbers, { onProgress, signal }) {
  const wanted = [...new Set(numbers)].sort((a, b) => a - b);
  onProgress?.(`extracting ${numbers.length} frames…`);
  await ffmpeg(["-i", file, "-map", "0:V:0", "-vf", `select='${wanted.map((n) => `eq(n,${n})`).join("+")}'`,
    "-fps_mode", "passthrough", "-frames:v", String(wanted.length), "-pix_fmt", "yuvj420p", "-q:v", "2",
    "-start_number", "0", `${dir}/frame-%d.jpg`], { signal });
  const urls = await Promise.all(wanted.map((_, i) => outputUrl(`${dir}/frame-${i}.jpg`, JPEG)));
  return numbers.map((n) => urls[wanted.indexOf(n)]);
}

/** Jump to one time and save the picture there: its data: URL, or null when nothing is left to show. */
async function grabFrame(file, dir, time, signal) {
  const out = `${dir}/grab.jpg`;
  const grab = (t) => ffmpeg(["-ss", String(t), "-i", file, "-map", "0:V:0",
    // FFmpeg 8 needs an explicit JPEG format when a late seek has no picture to take one from.
    "-frames:v", "1", "-pix_fmt", "yuvj420p", "-q:v", "2", out], { signal });
  try {
    await grab(time);
  } catch (e) {
    if (isFinal(e) || time <= 0) throw e;
    // Reported durations can overshoot the last decodable frame: step back once before giving up.
    await grab(Math.max(0, time - 0.5));
  }
  const bytes = await readOutput(out).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  return bytes?.length ? bytesToDataUrl(bytes, JPEG) : null;
}

/** Take pictures out of a video: { frame1, frame2, … } as JPEG data: URLs. */
async function extractVideoFrames(url, { fetch, onProgress, signal, ...asked } = {}) {
  throwIfAborted(signal);
  const want = frameRequest(asked);
  return withTemp(async (dir) => {
    const file = await inputFile(dir, "video", url, { fetch, signal });
    const publish = (urls) => Object.fromEntries(urls.map((frame, i) => [`frame${i + 1}`, frame]));
    const readTimes = () => {
      onProgress?.("reading frame timestamps…");
      return readFrameTimes(file, signal);
    };
    if (want.stride !== undefined || want.start !== undefined || want.end !== undefined) {
      const { frames } = await readTimes();
      return publish(await saveFrames(file, dir, framesInRange(frames, want), { onProgress, signal }));
    }

    // Without a range the clip's stated length decides the times, as the app does it.
    const { times, startTime } = await seekTimes(file, want, signal);
    const grabbed = [];
    if (times.length <= SEEK_FRAMES) {
      for (const [i, time] of times.entries()) {
        onProgress?.(`extracting frame ${i + 1}/${times.length}…`);
        const frame = await grabFrame(file, `${dir}`, time, signal);
        if (!frame) break;
        grabbed.push(frame);
      }
      if (grabbed.length === times.length) return publish(grabbed);
    }
    const { frames, tick } = await readTimes();
    const numbers = times.slice(grabbed.length).map((time) => frameAt(frames, tick, startTime + time));
    const missing = numbers.indexOf(-1);
    if (missing >= 0) numbers.splice(missing, Infinity, ...framesFromTail(frames, numbers.length - missing, want));
    return publish([...grabbed, ...await saveFrames(file, dir, numbers, { onProgress, signal })]);
  });
}

/**
 * Still pictures spread evenly over a clip, small and in one pass, with what a page has to know of it:
 * { width, height, seconds, sound, stills }. The browser's twin is browserStills (browser-media.mjs).
 */
async function videoStills(url, { count = 16, side = 480, fetch, signal } = {}) {
  throwIfAborted(signal);
  return withTemp(async (dir) => {
    const file = await inputFile(dir, "video", url, { fetch, signal });
    const { streams = [], format } = await ffprobe(["-show_entries", "stream=codec_type,width,height,duration:stream_disposition=attached_pic:format=duration"], file, { signal });
    const picture = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
    if (!picture) throw failed("the file has no picture track");
    const seconds = Math.min(...[picture.duration, format?.duration].map(parseFloat).filter((d) => d > 0));
    if (!Number.isFinite(seconds)) throw failed("video has no readable duration");
    // Each picture shows the middle of its share of the clip, so that the last one is never past the end.
    await ffmpeg(["-i", file, "-map", "0:V:0", "-vf", `fps=${count}/${seconds}:round=near,scale=${side}:${side}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
      "-frames:v", String(count), "-pix_fmt", "yuvj420p", "-q:v", "4", "-start_number", "0", `${dir}/still-%d.jpg`], { signal });
    const stills = [];
    for (let i = 0; i < count; i++) {
      const bytes = await readOutput(`${dir}/still-${i}.jpg`).catch((e) => { if (e.code !== "ENOENT") throw e; });
      if (bytes?.length) stills.push(bytesToDataUrl(bytes, JPEG));
    }
    if (!stills.length) throw failed("no picture could be read from the video");
    // A phone stores an upright clip lying down. The pictures stand right.
    const still = (await ffprobe(["-select_streams", "v:0", "-show_entries", "stream=width,height"], `${dir}/still-0.jpg`, { signal })).streams[0];
    const size = [picture.width, picture.height]; if ((size[0] - size[1]) * (still.width - still.height) < 0) size.reverse();
    return { width: size[0], height: size[1],
      seconds: Math.round(seconds * 100) / 100, sound: streams.some((s) => s.codec_type === "audio"), stills };
  });
}

/* ---------- combine ---------- */

/** Does a join leave out the first picture of each later clip? Yes unless the step says no. */
const dropsSeam = (dedup) => dedup == null || String(dedup).trim() === "" || /^(true|1)$/i.test(String(dedup).trim());

/**
 * Concatenate clips in order — same dispatcher shape as play.html concatVideos.
 * Matching MP4s are copied when every frame stays. Trimming a seam means
 * decoding the next keyframe before dropping it, so ffmpeg makes that edit.
 */
async function concatVideos(urls, dedup = true, { fetch, onProgress, signal } = {}) {
  if (!urls || urls.length < 2) throw new NanoodleError("wire at least two clips to combine", { code: "missing-input" });
  throwIfAborted(signal);
  const load = (i) => {
    onProgress?.(`loading clip ${i + 1}/${urls.length}…`);
    return mediaBytes(urls[i], { fetch, signal });
  };
  let clips = null;
  if (!dedup) {
    clips = [];
    for (const i of urls.keys()) clips.push(await load(i));
    const joined = copyJoin(clips);
    if (joined) return bytesToDataUrl(joined, MP4);
  }
  return withTemp(async (dir) => {
    const files = [];
    for (const [i, url] of urls.entries()) {
      // One clip in memory at a time; each is only fetched once.
      files.push(await writeInput(dir, `clip${i + 1}`, clips?.[i] ?? await load(i), linkOf(url)));
      if (clips) clips[i] = null;
    }
    onProgress?.("combining…");
    return encodeJoin(files, dedup, dir, signal);
  });
}

/** Join without encoding, or null when these clips need ffmpeg. */
function copyJoin(clips) {
  if (!clips.every((bytes) => MP4CAT.isMp4(bytes)) || !MP4CAT.mp4ParamsMatch(clips)) return null;
  try { return MP4CAT.concatMp4(clips, { dedup: false }); }
  catch { return null; } // tables this reader does not know
}

async function probeClip(file, signal) {
  const { streams = [], format } = await ffprobe(["-show_entries",
    "stream=codec_type,width,height,duration,avg_frame_rate:stream_disposition=attached_pic:stream_side_data=rotation:format=duration",
  ], file, { signal });
  const v = streams.find((s) => s.codec_type === "video" && !s.disposition?.attached_pic);
  if (!v?.width || !v.height) throw failed("clip has no video track");
  const rotated = v.side_data_list?.some((s) => Math.abs(s.rotation) % 180 === 90);
  const [width, height] = rotated ? [v.height, v.width] : [v.width, v.height];
  const [n, d] = String(v.avg_frame_rate).split("/").map(Number);
  return {
    width, height,
    duration: Number(v.duration) || Number(format?.duration),
    frame: n > 0 && d > 0 ? d / n : 1 / 30,
    audio: streams.some((s) => s.codec_type === "audio"),
  };
}

const EVEN = "pad=ceil(iw/2)*2:ceil(ih/2)*2";
const AAC = ["-c:a", "aac", "-b:a", "128k"];
const FAST_H264 = { crf: 18, preset: "ultrafast" };

// The concat demuxer can succeed with truncated audio when sample rates differ.
// Decode each input on its own clock, then join equal-sized pictures and PCM.
async function encodeJoin(files, dedup, dir, signal) {
  const args = ["-filter_complex_threads", "1"], info = [];
  for (const file of files) {
    info.push(await probeClip(file, signal));
    args.push("-threads", "2", "-i", file);
  }
  const w = info[0].width + (info[0].width % 2);
  const h = info[0].height + (info[0].height % 2);
  const audio = info.some((c) => c.audio);
  const filters = [], parts = [];
  for (const [i, c] of info.entries()) {
    const skip = dedup && i > 0 && c.duration > c.frame;
    filters.push(`[${i}:V:0]${skip ? "trim=start_frame=1," : ""}setpts=PTS-STARTPTS,` +
      `scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2,` +
      `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[v${i}]`);
    parts.push(`[v${i}]`);
    if (audio) {
      if (!Number.isFinite(c.duration) || c.duration <= 0) throw failed("clip has no readable duration");
      const length = (c.duration - (skip ? c.frame : 0)).toFixed(6);
      // A silent clip must still occupy its place on the audio timeline.
      const src = c.audio
        ? `[${i}:a:0]${skip ? "atrim=start=" + c.frame.toFixed(6) + "," : ""}asetpts=PTS-STARTPTS,` +
          "aresample=48000,aformat=channel_layouts=stereo,apad"
        : "anullsrc=r=48000:cl=stereo";
      filters.push(`${src},atrim=duration=${length}[a${i}]`);
      parts.push(`[a${i}]`);
    }
  }
  filters.push(`${parts.join("")}concat=n=${info.length}:v=1:a=${audio ? 1 : 0}[v]${audio ? "[a]" : ""}`);
  args.push("-filter_complex", filters.join(";"), "-map", "[v]");
  // setpts drops the length of each picture. With one rate for all clips ffmpeg can fill it in;
  // otherwise the last picture would get none and be lost, so give it its own.
  const { frame } = info[0];
  if (frame >= 1 / 240 && frame <= 1 && info.every((c) => c.frame === frame)) args.push("-r", String(1 / frame));
  else args.push("-fps_mode", "vfr", "-bsf:v", `setts=duration=if(eq(NEXT_PTS\\,NOPTS)\\,${info.at(-1).frame}/TB\\,NEXT_PTS-PTS)`);
  args.push(...await h264Args({ ...FAST_H264, width: w, height: h, fps: 1 / frame }, { signal }), "-threads", "4");
  if (audio) args.push("-map", "[a]", ...AAC);
  const out = `${dir}/out.mp4`;
  await ffmpeg([...args, "-movflags", "+faststart", out], { signal });
  return outputUrl(out, MP4);
}

/* ---------- soundtrack ---------- */

// An old audio track may run past the last picture. Count only the video
// stream, ignoring attached covers. Streaming Matroska can omit duration, so
// take the end of the last picture in that case. A null pass is the last
// resort: before ffmpeg 7 its clock stops where the last picture begins.
async function pictureDuration(file, signal) {
  try {
    const { streams } = await ffprobe(["-select_streams", "V:0", "-show_entries", "stream=duration"], file, { signal });
    const duration = parseFloat(streams?.[0]?.duration);
    if (duration > 0) return duration;
    const end = await lastPictureEnd(file, signal);
    if (end > 0) return end;
  } catch (e) {
    if (isFinal(e) && e.code !== "missing-tool") throw e;
  }
  const report = await ffmpeg(["-i", file, "-map", "0:V:0", "-fps_mode", "passthrough", "-f", "null", "-", "-progress", "pipe:1"], { signal });
  const micros = Number([...report.matchAll(/^out_time_us=(\d+)/gm)].at(-1)?.[1]);
  if (!(micros > 0)) throw failed("video has no readable duration");
  return micros / 1e6;
}

/** When the last picture ends, counted from the start of the file, or NaN when its pictures carry no times. */
async function lastPictureEnd(file, signal) {
  const { packets, format } = await ffprobe(["-select_streams", "V:0", "-show_entries", "packet=pts_time,duration_time:format=start_time"], file, { signal });
  let last = -Infinity, before = -Infinity, length = NaN;
  for (const packet of packets ?? []) {
    const at = parseFloat(packet.pts_time);
    if (at > last) { before = last; last = at; length = parseFloat(packet.duration_time); }
    else if (at > before) before = at;
  }
  if (!(length > 0)) length = last - before;
  const end = last + length - (parseFloat(format?.start_time) || 0);
  return Number.isFinite(end) ? end : NaN;
}

/** Keep the complete picture. After the replacement track ends, loop or play silence. */
async function muxSoundtrack(videoUrl, audioUrl, loop = false, { fetch, onProgress, signal } = {}) {
  return withTemp(async (dir) => {
    onProgress?.("adding soundtrack…");
    const video = await inputFile(dir, "video", videoUrl, { fetch, signal });
    const audio = await inputFile(dir, "audio", audioUrl, { fetch, signal });
    const out = `${dir}/out.mp4`;
    const duration = String(await pictureDuration(video, signal));
    // A repeated MP3 can include encoder delay in its timestamps on every
    // pass. Count decoded samples instead so the AAC clock has no holes.
    const clock = "asettb=1/sr,asetpts=N" + (loop ? "" : ",apad=whole_dur=" + duration);
    const mux = (picture) => ffmpeg([
      "-i", video, ...(loop ? ["-stream_loop", "-1"] : []), "-i", audio,
      "-map", "0:V:0", "-map", "1:a:0", ...picture,
      "-af", clock, ...AAC, "-t", duration, "-movflags", "+faststart", out,
    ], { signal });
    try {
      await mux(["-c:v", "copy"]);
    } catch (e) {
      if (isFinal(e)) throw e;
      if (/matches no streams/i.test(e.message)) throw failed("the audio input has no sound in it");
      // MP4 cannot hold this picture format, so encode it.
      const { width, height, frame } = await probeClip(video, signal);
      const encoder = await h264Args({ ...FAST_H264, width, height, fps: 1 / frame }, { signal });
      await mux(["-vf", `${EVEN},format=yuv420p`, ...encoder]);
    }
    return outputUrl(out, MP4);
  });
}

/* ---------- depth shift (Edge Styles S6) ---------- */

/** Rows [from, to) of a depth-shifted frame; see depthShiftFrame. */
function shiftRows(out, src, depth, shiftX, shiftY, from, to) {
  const { w, h, rgba } = src;
  for (let y = from; y < to; y++) {
    const line = Math.min(depth.h - 1, Math.floor(y * depth.h / h)) * depth.w;
    for (let x = 0; x < w; x++) {
      const di = (line + Math.min(depth.w - 1, Math.floor(x * depth.w / w))) * 4;
      const lum = (depth.rgba[di] * 299 + depth.rgba[di + 1] * 587 + depth.rgba[di + 2] * 114) / 1000;
      const d = (lum / 255) * 2 - 1;
      const sx = clamp(x - d * shiftX, 0, w - 1), sy = clamp(y - d * shiftY, 0, h - 1);
      const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
      const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
      const i00 = (y0 * w + x0) * 4, i10 = (y0 * w + x1) * 4, i01 = (y1 * w + x0) * 4, i11 = (y1 * w + x1) * 4;
      const o = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) {
        out[o + c] = Math.round(rgba[i00 + c] * (1 - fx) * (1 - fy) + rgba[i10 + c] * fx * (1 - fy) +
          rgba[i01 + c] * (1 - fx) * fy + rgba[i11 + c] * fx * fy);
      }
    }
  }
}

/**
 * One depth-shifted frame (pure): every output pixel samples the source
 * offset by -(depthNorm × shift), where depthNorm is the depth map's
 * luma mapped to [-1, 1] — bright (near) content travels the full shift,
 * dark (far) content counter-travels, mid-gray stays. Bilinear sampling,
 * edges clamp. A specified pixel loop (not ffmpeg's `displace` filter,
 * whose measured gain is ~1.19× the map offset with a constant sampling
 * bias — calibrated 2026-11-21) so "shiftX px" means exactly shiftX px
 * and every surface porting this loop produces the same frames.
 */
function depthShiftFrame(src, depth, shiftX, shiftY) {
  const rgba = new Uint8ClampedArray(src.w * src.h * 4);
  shiftRows(rgba, src, depth, shiftX, shiftY, 0, src.h);
  return { w: src.w, h: src.h, rgba };
}

/** What a depth-shift step asks for. Frames, fps and shifts outside their limits are moved to them. */
function depthShiftPlan({ frames, fps, shiftX, shiftY } = {}) {
  const plan = {
    frames: clamp(Math.round(jsNumber(frames) || 24), 2, 240),
    fps: clamp(Math.round(jsNumber(fps) || 24), 1, 60),
    shiftX: clamp(jsNumber(shiftX) ?? 24, -512, 512),
    shiftY: clamp(jsNumber(shiftY) ?? 0, -512, 512),
  };
  if (!plan.shiftX && !plan.shiftY) throw badSetting("depthshift needs a non-zero shiftX or shiftY");
  return plan;
}

/**
 * Depth-Slice Parallax: a seamless looping video where
 * the virtual camera sways on a sine ramp and each pixel travels by its
 * depth — near content sweeps ±shiftX/shiftY px while far content
 * counter-sweeps. Frames are PNG-encoded per frame and muxed with
 * ffmpeg, like the other local video nodes.
 */
async function depthShiftVideo(imageUrl, depthUrl, opts = {}, { fetch, signal, onProgress } = {}) {
  const { frames, fps, shiftX, shiftY } = depthShiftPlan(opts);
  throwIfAborted(signal);
  const breathe = breather(signal);
  const src = await loadPixels(imageUrl, { fetch, signal }, breathe);
  const depth = await loadPixels(depthUrl, { fetch, signal }, breathe);
  return withTemp(async (dir) => {
    const rgba = new Uint8ClampedArray(src.w * src.h * 4);
    const band = Math.max(1, Math.ceil(65536 / src.w)); // rows between looks at the clock
    for (let t = 0; t < frames; t++) {
      // At two frames, sampling at 0 and π would return two stationary frames.
      const s = frames === 2 ? (t ? -1 : 1) : Math.sin((t / frames) * Math.PI * 2);
      for (let y = 0; y < src.h; y += band) {
        await breathe();
        shiftRows(rgba, src, depth, shiftX * s, shiftY * s, y, Math.min(src.h, y + band));
      }
      await writeInput(dir, "f" + String(t).padStart(4, "0"), await encodePngRgba(src.w, src.h, rgba));
      if (t === 0 || t === frames - 1) onProgress?.(`rendering frame ${t + 1}/${frames}…`);
    }
    const encoder = await h264Args({ crf: 18, width: src.w, height: src.h, fps }, { signal });
    const out = `${dir}/out.mp4`;
    await ffmpeg(["-framerate", String(fps), "-i", `${dir}/f%04d.png`, "-vf", EVEN, ...encoder, "-pix_fmt", "yuv420p", out], { signal });
    return outputUrl(out, MP4);
  });
}

__x.frameRequest = frameRequest; __x.extractVideoFrames = extractVideoFrames; __x.videoStills = videoStills; __x.dropsSeam = dropsSeam; __x.concatVideos = concatVideos; __x.muxSoundtrack = muxSoundtrack; __x.depthShiftFrame = depthShiftFrame; __x.depthShiftPlan = depthShiftPlan; __x.depthShiftVideo = depthShiftVideo;
});
__def("decide.mjs", function (__x, __req) {
// ⚖️ Decide — typed judgments from NanoGPT decision models (POST /api/v1/decisions).
// Port of the editor/play twin block (nanoodle index.html / play.html "⚖️ DECIDE"): same
// question shapes, same image state parts, same in-order + reversed pick debias, same
// outputs. Only the on-device image shrink differs: browsers use canvas, this library
// uses ffmpeg (fitImageJpeg) — text-only decisions need no ffmpeg at all.
const { NanoodleError } = __req("errors.mjs");
const { orderedKeys, orderedObject } = __req("ordered-json.mjs");

const DECIDE_DEFAULT_MODEL = "perplexity/pplx-decider-v1.2";
const DECIDE_SCALE_DEFAULT = "poor\nokay\ngood\ngreat";
/** The live limits of every image-capable decision model at launch (catalog decision_input.image_limits). */
const DECIDE_IMG_FALLBACK = { maxImages: 4, maxDimension: 512, maxEncodedBytes: 240000 };

function decideMode(f) {
  if (f?.branch === true) return "yesno";
  const m = f && f.mode;
  return (m === "choose" || m === "score" || m === "yesno") ? m : "pick";
}
function decideLines(s) {
  return String(s == null ? "" : s).split("\n").map((x) => x.trim()).filter(Boolean);
}
function decideDefaultQuestion(mode) {
  if (mode === "pick") return "Which image best matches the brief?";
  if (mode === "choose") return "Which label fits best?";
  if (mode === "score") return "How good is it?";
  return "Is it good enough to use?";
}
/** Image limits from a catalog decision_input; known=false (absent / offline) → permissive launch limits; known text-only → null. */
function decideImageLimits(di, known) {
  if (!known) return DECIDE_IMG_FALLBACK;
  if (!di || !di.image_input) return null;
  const l = di.image_limits || {};
  return {
    maxImages: l.maxImages > 0 ? l.maxImages : DECIDE_IMG_FALLBACK.maxImages,
    maxDimension: l.maxDimension > 0 ? l.maxDimension : DECIDE_IMG_FALLBACK.maxDimension,
    maxEncodedBytes: l.maxEncodedBytes > 0 ? l.maxEncodedBytes : DECIDE_IMG_FALLBACK.maxEncodedBytes,
  };
}
/** The one typed question this node asks. Throws (before any request) on an unanswerable setup. */
function decideQuestionFor(mode, f, nImgs) {
  const q = String((f && f.question) || "").trim() || decideDefaultQuestion(mode);
  if (mode === "pick") {
    if (nImgs < 2) throw new NanoodleError("pick needs at least two images — wire 2 or more into the image ports", { code: "missing-input" });
    const c = {};
    for (let i = 1; i <= nImgs; i++) c["image_" + i] = "image " + i;
    return { type: "choice", instructions: q, criteria: c };
  }
  if (mode === "choose") {
    const labels = decideLines(f && f.options).filter((x, i, a) => a.indexOf(x) === i);
    if (labels.length < 2) throw new NanoodleError("add at least two labels to choose from (one per line)", { code: "missing-input" });
    if (labels.length > 255) throw new NanoodleError("too many labels — 255 at most", { code: "invalid-setting" });
    return { type: "choice", instructions: q, criteria: orderedObject(labels, null) };
  }
  if (mode === "score") {
    const lv = decideLines((f && f.levels != null && String(f.levels).trim()) ? f.levels : DECIDE_SCALE_DEFAULT);
    if (lv.length < 2 || lv.length > 10) {
      throw new NanoodleError("the scale needs 2 to 10 levels, worst first (one per line)", { code: lv.length < 2 ? "missing-input" : "invalid-setting" });
    }
    return { type: "score", instructions: q, criteria: lv };
  }
  return { type: "noul", instructions: q };
}
/** state: plain text, or (with images) text + labelled inline image_url parts. */
function decideState(text, imgs) {
  if (!imgs.length) return text;
  const s = [];
  if (text) s.push(text);
  imgs.forEach((u, i) => {
    if (imgs.length > 1) s.push("image_" + (i + 1) + ":");
    s.push({ type: "image_url", image_url: { url: u } });
  });
  return s;
}
const noAnswer = () => new NanoodleError("the decision model returned no answer", { code: "empty-result" });
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isFigure = (value) => (typeof value === "number" || (typeof value === "string" && value.trim() !== "")) && Number.isFinite(+value);
/** Does the answer hold what its mode reads? Without it a made-up verdict would go downstream. */
function isUsable(mode, ans) {
  if (!isRecord(ans) || !ans.type) return false;
  if (mode === "pick" || mode === "choose") return ["string", "number"].includes(typeof ans.choice) && ans.choice !== "";
  return isFigure(mode === "score" ? ans.score : ans.noul);
}
/** API answer → node outputs: text, image (pick: the winner; else the first image, passed through), decision detail. */
function decideOutputs(mode, ans, q, imgs, usage, model) {
  if (!isUsable(mode, ans)) throw noAnswer();
  const d = { mode, model, cost: (usage && typeof usage.cost === "number") ? usage.cost : null, rows: [] };
  const probs = ans.probabilities || {};
  if (mode === "pick") {
    const k = String(ans.choice || ""), idx = parseInt(k.replace(/^image_/, ""), 10) || 1;
    d.pick = idx; d.confidence = ans.confidence;
    d.rows = Object.keys(q.criteria).map((key, i) => ({ label: "image " + (i + 1), p: +probs[key] || 0, win: key === k }));
    return { text: "image " + idx, image: imgs[idx - 1] || "", decision: d };
  }
  if (mode === "choose") {
    d.confidence = ans.confidence;
    d.rows = orderedKeys(q.criteria).map((key) => ({ label: key, p: +probs[key] || 0, win: key === ans.choice }));
    return { text: String(ans.choice || ""), image: imgs[0] || "", decision: d };
  }
  if (mode === "score") {
    const sc = (+ans.score || 0) + 1; // 1 = the first (worst) level
    d.score = sc; d.levels = q.criteria.length; d.confidence = ans.confidence;
    let top = 0;
    q.criteria.forEach((x, i) => { if ((+probs[String(i)] || 0) > (+probs[String(top)] || 0)) top = i; });
    d.rows = q.criteria.map((x, i) => ({ label: (i + 1) + " · " + x, p: +probs[String(i)] || 0, win: i === top }));
    return { text: String(Math.round(sc * 100) / 100), image: imgs[0] || "", decision: d };
  }
  const py = Math.max(0, Math.min(1, +ans.noul || 0));
  d.yes = py;
  d.rows = [{ label: "yes", p: py, win: py >= 0.5 }, { label: "no", p: 1 - py, win: py < 0.5 }];
  return { text: py >= 0.5 ? "yes" : "no", image: imgs[0] || "", decision: d };
}
/**
 * A closed yes/no gate: a deliberate stop, not a failure. The runner throws this (so the browser
 * twin and any direct RUNNERS caller see err.gate), and Workflow.run() settles it as node status
 * "gated" — the decision ran and billed, `out` carries its answer, everything downstream is
 * "skipped" unbilled, and the run itself succeeds.
 */
function decideGateError(d, out) {
  return new NanoodleError(
    "gate closed — the answer was no (yes " + Math.round(d.yes * 100) + "%), so nothing downstream ran",
    { code: "decide-gate", gate: true, decision: d, out: out || null });
}
/** Average pick probabilities across runs that saw the candidates in different orders; costs add up. */
function decideMergeOrders(js, orders) {
  const n = orders[0].length, sum = new Array(n).fill(0);
  let cost = 0, costKnown = true;
  js.forEach((j, r) => {
    const a = j && j.answers && j.answers.answer;
    if (!isRecord(a) || !isRecord(a.probabilities) || !Object.values(a.probabilities).some(isFigure)) throw noAnswer();
    orders[r].forEach((orig, k) => { sum[orig] += (+a.probabilities["image_" + (k + 1)] || 0) / js.length; });
    if (j.usage && typeof j.usage.cost === "number") cost += j.usage.cost; else costKnown = false;
  });
  let best = 0;
  const probs = {};
  sum.forEach((p, i) => { probs["image_" + (i + 1)] = p; if (p > sum[best]) best = i; });
  return {
    answers: { answer: { type: "choice", choice: "image_" + (best + 1), confidence: sum[best], probabilities: probs } },
    usage: { cost: costKnown ? cost : null }, runs: js.length,
  };
}
/**
 * The whole run, after checkRequirements has accepted the setup. send(body) POSTs /api/v1/decisions and returns the JSON; fit(url, maxDim, budget)
 * returns a data: URL that fits (inlining remote URLs as needed). stopOnFailure: give up on the
 * other request as soon as one fails. A wallet that pays per call can then still be stopped; with
 * a key both requests are already billed, so by default each one's cost is heard first.
 */
async function decideRun(f, model, text, imgs, lim, send, fit, { stopOnFailure = false } = {}) {
  const mode = decideMode(f);
  text = String(text == null ? "" : text).trim();
  imgs = (imgs || []).filter(Boolean);
  const q = decideQuestionFor(mode, f, imgs.length);
  const sent = [];
  if (imgs.length) {
    const budget = Math.floor(lim.maxEncodedBytes * 0.95 / imgs.length);
    for (const u of imgs) sent.push(await fit(u, lim.maxDimension, budget));
  }
  let j;
  if (mode === "pick") {
    // decision models lean toward the first image they see: ask in order and reversed, average
    const fwd = sent.map((x, i) => i), rev = fwd.slice().reverse();
    const asked = [fwd, rev].map((ord) =>
      send({ model, state: decideState(text, ord.map((i) => sent[i])), questions: { answer: q } }));
    if (!stopOnFailure) await Promise.allSettled(asked);
    j = decideMergeOrders(await Promise.all(asked), [fwd, rev]);
  } else {
    j = await send({ model, state: decideState(text, sent), questions: { answer: q } });
  }
  const answer = j?.answers?.answer;
  const branching = f?.branch === true;
  if (branching && (answer?.type !== "noul" || !Number.isFinite(answer.noul) || answer.noul < 0 || answer.noul > 1)) {
    throw new NanoodleError("Decide needs a valid yes/no answer to select a branch", { code: "decide-branch" });
  }
  const out = decideOutputs(mode, answer, q, imgs, j && j.usage, model);
  if (branching) {
    out.decision.branch = out.text;
    out[out.text] = text || out.text;
    return out;
  }
  if (mode === "yesno" && (f.gate === true || f.gate === "true") && out.decision.yes < 0.5) throw decideGateError(out.decision, out);
  return out;
}

__x.DECIDE_DEFAULT_MODEL = DECIDE_DEFAULT_MODEL; __x.DECIDE_SCALE_DEFAULT = DECIDE_SCALE_DEFAULT; __x.DECIDE_IMG_FALLBACK = DECIDE_IMG_FALLBACK; __x.decideMode = decideMode; __x.decideLines = decideLines; __x.decideDefaultQuestion = decideDefaultQuestion; __x.decideImageLimits = decideImageLimits; __x.decideQuestionFor = decideQuestionFor; __x.decideState = decideState; __x.decideOutputs = decideOutputs; __x.decideGateError = decideGateError; __x.decideMergeOrders = decideMergeOrders; __x.decideRun = decideRun;
});
__def("cleanvoice.mjs", function (__x, __req) {
/**
 * 🎧 Clean voice — strip background noise / music, keep the voice.
 * Twin of the editor/play block (nanoodle #709). NanoGPT's noise_reduction
 * models (ElevenLabs Audio Isolation, VEED Clean Audio) ride
 * POST /api/v1/audio/speech with { model, audio:<public URL>, duration }
 * and answer 202 + runId (charged up front) → GET /api/tts/status → hosted audio.
 * The source MUST be a public http(s) URL: data: and blob: are refused before
 * any request. duration is only a quote; the server re-measures and bills that.
 */
const { NanoodleError } = __req("errors.mjs");
const { isUnset } = __req("unset.mjs");

const CLEANVOICE_DEFAULT_MODEL = "elevenlabs/audio-isolation"; // $0.121/min
const CLEANVOICE_FALLBACK_SECS = 60; // length unknown → quote a minute
const CLEANVOICE_VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|avi)(\?|#|$)/i;

/** Which file to clean: a wired audio clip, else a wired video, else the pasted link. */
function cleanVoiceSource(inp, f) {
  const a = inp && typeof inp.audio === "string" ? inp.audio.trim() : "";
  const v = inp && typeof inp.video === "string" ? inp.video.trim() : "";
  const link = String((f && f.url) || "").trim();
  const url = a || v || link;
  const video = a ? false : (v ? true : CLEANVOICE_VIDEO_EXT.test(link));
  if (!url) throw new NanoodleError("no audio — wire audio or a video in, or paste a public link to the recording", { code: "missing-input" });
  if (!/^https?:\/\//i.test(url)) {
    throw new NanoodleError(
      "Clean voice needs a hosted file — NanoGPT downloads it from a public link, and a clip uploaded or made in your browser has none. Wire a generated video or track, or paste a public https link to the recording.", { code: "invalid-input" });
  }
  return { url, video };
}

/** Duration quote NanoGPT requires (0.6–3600 s); unknown → CLEANVOICE_FALLBACK_SECS. */
function cleanVoiceSeconds(secs) {
  const s = +secs;
  if (!isFinite(s) || s <= 0) return CLEANVOICE_FALLBACK_SECS;
  return Math.min(3600, Math.max(0.6, Math.round(s * 100) / 100));
}

function cleanVoiceExtra(url, secs) {
  return { audio: url, duration: cleanVoiceSeconds(secs) };
}

/** Seconds the cost forecast assumes: the wired source node's duration knob, else 30 s.
 * A knob the source's runner does not send (isUnset: a list, true, 0) counts as none. */
function cleanVoiceEstSeconds(srcFields) {
  const knob = srcFields && srcFields.duration;
  const d = isUnset(knob) ? NaN : parseFloat(knob);
  return (isFinite(d) && d > 0) ? d : 30;
}

/** NanoGPT's 400s, reworded into the fix. Unrelated errors (and aborts) pass through. */
function cleanVoiceError(e) {
  if (e && (e.name === "AbortError" || e.code === "aborted")) return e;
  const m = String((e && e.message) || e || "");
  // The better words keep what the failure is known by: its code, status and job id.
  const reworded = (message) => new NanoodleError(message, { ...e, cause: e });
  if (/verify the source (audio )?duration/i.test(m)) {
    return reworded("NanoGPT couldn't read this file's length — use MP3, WAV, M4A/AAC or MP4 (OGG isn't accepted).");
  }
  if (/unable to download/i.test(m)) {
    return reworded("NanoGPT couldn't download the file — the link must be public (no sign-in, not expired).");
  }
  if (/public http\(?s?\)? source/i.test(m)) {
    return reworded("Clean voice needs a public https link — clips uploaded in the browser can't reach it.");
  }
  return e;
}

/**
 * The source's length from media metadata. Browsers can read it without CORS;
 * Node has no media element, so this resolves null and the quote falls back to
 * CLEANVOICE_FALLBACK_SECS (the server re-measures before billing).
 */
function cleanVoiceMediaSeconds(url, isVideo) {
  return new Promise((res) => {
    const doc = globalThis.document;
    if (!doc || typeof doc.createElement !== "function") { res(null); return; }
    let el = null;
    let done = false;
    const fin = (v) => {
      if (done) return;
      done = true;
      try { el.removeAttribute("src"); el.load(); } catch { /* element may already be gone */ }
      res(v);
    };
    try { el = doc.createElement(isVideo ? "video" : "audio"); }
    catch { res(null); return; }
    el.preload = "metadata";
    el.muted = true;
    el.onloadedmetadata = () => {
      const d = el.duration;
      fin(isFinite(d) && d > 0 ? d : null);
    };
    el.onerror = () => fin(null);
    setTimeout(() => fin(null), 10000);
    el.src = url;
  });
}

/** send(model, extra) → audio URL (the runtime's audio submit + poll). */
async function cleanVoiceRun(model, inp, f, send) {
  const src = cleanVoiceSource(inp, f);
  const secs = await cleanVoiceMediaSeconds(src.url, src.video);
  try {
    return { audio: await send(model || CLEANVOICE_DEFAULT_MODEL, cleanVoiceExtra(src.url, secs)) };
  } catch (e) {
    throw cleanVoiceError(e);
  }
}

__x.CLEANVOICE_DEFAULT_MODEL = CLEANVOICE_DEFAULT_MODEL; __x.CLEANVOICE_FALLBACK_SECS = CLEANVOICE_FALLBACK_SECS; __x.cleanVoiceSource = cleanVoiceSource; __x.cleanVoiceSeconds = cleanVoiceSeconds; __x.cleanVoiceExtra = cleanVoiceExtra; __x.cleanVoiceEstSeconds = cleanVoiceEstSeconds; __x.cleanVoiceError = cleanVoiceError; __x.cleanVoiceMediaSeconds = cleanVoiceMediaSeconds; __x.cleanVoiceRun = cleanVoiceRun;
});
__def("game-frame.mjs", function (__x, __req) {
/**
 * Plays a game inside a web page, for the editor and the app player. A model wrote the game, so every
 * play gets a frame of its own that may run scripts and nothing else: no access to this page, its
 * storage or its key, and GAME_CSP keeps it off the network. It answers over postMessage.
 *
 * A frame cannot be stopped from outside while it is busy. In a browser that runs it in this page's
 * own process, a game with an endless loop holds the page up, as any such script does.
 */
const { abortReason } = __req("deadline.mjs");

const PLAY_TIMEOUT_MS = 120_000;

/** → play(html, method, args) for playtestGame(). The frames are drawn, but off the screen. */
function framePlayer({ document, signal }) {
  const view = document.defaultView;
  let last = Promise.resolve();
  const one = (html, method, args) => new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    const finish = (settle, value) => {
      view.clearTimeout(timer);
      view.removeEventListener("message", hear);
      signal?.removeEventListener("abort", stop);
      frame.remove();
      settle(value);
    };
    const hear = ({ source, data }) => {
      if (source !== frame.contentWindow || !data) return;
      if (data.kit === "ready") frame.contentWindow.postMessage({ kit: method, args }, "*");
      else if (data.kit === "done") finish(resolve, data.value);
      else if (data.kit === "failed") finish(reject, new Error(String(data.message).slice(0, 400)));
    };
    const stop = () => finish(reject, abortReason(signal));
    const timer = view.setTimeout(() => finish(reject, new Error("the page stopped answering (an endless loop?)")), PLAY_TIMEOUT_MS);
    if (signal?.aborted) return stop();
    signal?.addEventListener("abort", stop, { once: true });
    view.addEventListener("message", hear);
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:fixed;left:-20000px;top:0;width:1100px;height:700px;border:0;pointer-events:none";
    frame.srcdoc = html;
    document.body.append(frame);
  });
  // One after another: the frames may share this page's thread, where side by side is no faster.
  return (html, method, args) => {
    const run = last.then(() => one(html, method, args));
    last = run.catch(() => {});
    return run;
  };
}

__x.framePlayer = framePlayer;
});
__def("game.mjs", function (__x, __req) {
/**
 * The Game step: a model builds a whole browser game, the host plays it, and the model repairs its own
 * page from what the playtest saw. Edits are Patchling diffs. The best version so far is kept, so a
 * repair can never make the result worse.
 *
 * The host supplies two things (ctx): `chat`, and `play(html, method, args)`, which opens the page
 * fresh, with the play kit in front, and returns what `window.__kit[method](...args)` answers.
 */
const { NanoodleError } = __req("errors.mjs");
const { gamePage, modelNames, videoNames } = __req("game-kit.mjs");
const { liveReport } = __req("live.mjs");
const { GAME_ROUNDS } = __req("model-rules.mjs");
const { CLIPS, SOLIDS } = __req("stage-kit.mjs");
const { VIDEO_KIT } = __req("video-kit.mjs");

const GAME_ROUNDS_MAX = 8;
/** Mends a hunk that no longer fits its place. It gets a few lines, never the whole job. */
const GAME_REPAIR_MODEL = "tencent/hy4-flash";

const CONTRACT = `HOW THE PAGE MUST WORK
1. One HTML document with everything inline. No network, libraries, web fonts, storage, alert or prompt.
2. One <canvas id="game" width="960" height="540">. CSS scales it to fit the window and keeps its shape. Draw everything on it. Text is at least 16 px.
3. Arrow keys and WASD move, Space is the main action, Enter starts and restarts. Touch also works. Text never touches other text, a picture or the edge of its box: measure it with measureText first, also in show().
4. requestAnimationFrame drives the game. Movement uses elapsed time, capped at 50 ms per frame. Use performance.now, setTimeout and Math.random normally.
5. Set window.game before the first frame:
   window.game = {
     state(),     // plain JSON: { scene: "title" | "play" | "won" | "lost", player: { x, y, ... }, ... } with everything the plays need
     show(name),  // stops the loop and draws one picture that fills the canvas.
                  // "map": the whole world, scaled to fit, using the game's own drawing code.
                  // "cast": every character, creature and moving object, one labelled row each, with the frames of each animation side by side.
     plays: [     // 4 to 6 scripted playtests. Each runs on a freshly loaded page with a virtual clock and a fixed random seed.
       { name: "walls stop the player", steps: [["tap","Enter"],["ArrowRight",800],["wait",300],["ArrowUp+Space",200]],
         check: (before, after) => after.player.x < 400 || "walked through the wall, x = " + after.player.x },
       { name: "win", seconds: 240, steps: (state, tick) => ["ArrowRight"], check: (before, after) => after.scene === "won" || "stuck at ..." }
     ]
   };
   Each play may take up to 300 seconds of game time. Steps are holds [keys, milliseconds], ["tap", key], ["wait", ms] or ["click", x, y] in canvas pixels.
   Keys use KeyboardEvent.code names.
   Steps can also be an autopilot function. It gets a copy of state() every 100 ms and returns the keys to hold, or null to stop. It runs for at most \`seconds\`.
   One play named "win" must use an autopilot that starts on the title screen and really wins by pressing keys. Its key presses are recorded and replayed without it, so it cannot touch the game's variables. Give it path finding over the map if it needs to steer.
   Also test movement, a wall or edge, the main action and a way to lose.`;

const BUILD = `You build small, finished browser games and do the whole job yourself. Plan the world as real map data. Draw the terrain, characters and objects in code, with a consistent style, light and depth. Animate them with real poses: legs that step, bodies that lean, squash and settle, water and plants that move. Then write the rules, the feedback and the ending, and scripted plays that prove it works.

${CONTRACT}

Reply with the complete page in one \`\`\`html block and nothing after it.`;

const EMPTY = "the model sent an empty answer. It may have thought for too long. Ask for less and add the rest with another step, lower the reasoning effort, or choose a model that is marked for games";

const CHECKS = {
  runs: "the page loads and answers",
  clean: "no errors",
  painted: "the canvas is painted",
  alive: "something moves without input",
  answers: "the arrow keys change something after Enter and Space",
  map: 'show("map") draws a picture',
  cast: 'show("cast") draws a picture',
  plays: "at least 3 plays, all pass",
  winnable: "the recorded keys of the win play win again on a fresh page",
};

const KIT_3D = `3D KIT
The page already has window.kit3d. Draw the world in 3D with it and copy its picture onto the canvas. Text, bars and buttons go on top in 2D.
  const hero = kit3d.model(art.model);      // { size: [w, h, d], min, max, clips: [{ name, seconds }] }. Read each file once
  const view = kit3d.view(960, 540);      // one for the whole game
  ctx.drawImage(view.draw({ eye: [x, y, z], look: [x, y, z], fov: 45, sky: ["#top", "#bottom"], sun: { from: [4, 7, 5], color: "#fff1dc", power: 2.2 }, light: ["#from above", "#from below"],
    fog: { color: "#hex", near, far }, shadowSize: 20,      // how far around look shadows reach
    things: [{ model: hero, at: [x, y, z], turn: degrees, scale: 1, clip: "walk", time: seconds, from: { clip: "idle", time }, blend: 0..1, tint: "#hex", alpha: 1, hide: false }] }), 0, 0);
  view.project([x, y, z])      // [x, y, in front of the camera] on the canvas after the last draw, for labels and bars
  kit3d.make(root, clips)      // a new model out of solids: ground, trees, walls, coins, enemies
y is up. turn: 0 faces +z and turn: 90 faces +x, so a thing that moves by (dx, dz) has turn = Math.atan2(dx, dz) * 180 / Math.PI. from and blend fade from one clip into the next: raise blend from 0 to 1 in about 0.2 s.
Give things the size they need with scale, from model.size. Build everything that stands still as one model, and use one model for all things that look the same. At most 60 things and 150000 triangles in a picture.
The hero stays inside the picture everywhere, also next to walls and in corners: if the camera has to stop, look still follows the hero.
Never lose the hero behind something: when a wall, a roof or a tall thing stands between the camera and the hero, raise or turn the camera, or draw that thing with alpha 0.3. For that it has to be a model of its own.
The playtest measures both, so state().player has the hero's x, y and z in the world.
const { group, box, ball, tube, lathe, extrude, pipe, ring, mesh } = kit3d.build. ${SOLIDS}
${CLIPS}
show("map") draws the world with this kit from high above (flat: metres makes a view without perspective), and show("cast") places the characters in rows.`;

/** Videos, as the model reads about them. It sees a few pictures of each, never the file. */
function videoNote(videos, looks, three) {
  const names = Object.keys(videos);
  return names.length ? `\n\nVIDEOS\nwindow.art also holds videos. Use every one of them:\n${names.map((name) => { const v = videos[name];
    return `- art.${name}: ${v.seconds} s, ${v.width} × ${v.height}${v.sound == null ? "" : v.sound ? ", with sound" : ", without sound"}`; }).join("\n")}${looks ? `\n${looks === 1 ? "The picture" : "The pictures"} labelled with these names show${looks === 1 ? "s" : ""} what happens in them, from left to right and top to bottom.` : ""}\n\n${VIDEO_KIT}${three ? "\nOn a screen in the 3D world: view.draw({ ..., screens: [{ picture: clip.picture, at: [x, y, z], turn, size: [w, h] }] }). A screen is flat, faces +z at turn 0, stands centred on `at` and shines by itself. Put its frame or wall at least 0.02 behind it." : ""}` : "";
}

/** The files a game can use, as the model reads about them. three: what surveying the 3D ones found. */
function artNote(art, three) {
  const names = Object.keys(art).filter((name) => !/^(?:model|video)\d*$/.test(name));
  const models = three ? `\n\n3D MODELS\nwindow.art also holds finished 3D models as data: URLs. Use every one of them, with its clips:\n${three.words}${three.look ? "\nThe last attached picture shows them." : ""}\n\n${KIT_3D}` : "";
  if (!names.length) return models;
  return `\n\nFILES\nThe page already has window.art, an object of data: URLs. Use every one of these:\n${names.map((name) =>
    `- art.${name}: ${name === "audio" ? "a sound file. Loop it quietly as music after the first key press." : "a picture, attached in this order. Draw it in the game (as a sprite, a background or a texture), or cut parts out of it. If its background is one flat color, make that color transparent."}`).join("\n")}\nWait until pictures are decoded before the first frame. Never copy the data into the page.${models}`;
}

/** The page inside a reply: the longest fenced block that looks like one, or a bare document. */
function gamePageOf(reply) {
  const blocks = [...String(reply).matchAll(/```(?:html)?[ \t]*\r?\n([\s\S]*?)(?:\r?\n```|$)/g)].map((m) => m[1])
    .filter((block) => /<canvas|<script/i.test(block)).sort((a, b) => b.length - a.length);
  if (blocks[0]) return blocks[0];
  const at = String(reply).search(/<!doctype html|<html[\s>]/i);
  return at < 0 ? null : String(reply).slice(at);
}

/** Play a page and say what holds. `play` is the host's. seen(label, picture) hears of each picture as it comes in. */
async function playtestGame(play, html, { art = {}, videos = {}, signal, seen } = {}) {
  const page = gamePage(html, { art, videos, playtest: true });
  const call = async (method, ...args) => {
    signal?.throwIfAborted();
    try { return (await play(page, method, args)) || { failed: true, errors: ["the page gave no answer"] }; }
    catch (error) {
      signal?.throwIfAborted();
      if (error?.code === "missing-tool") throw error;
      return { failed: true, errors: [String(error?.message || error).slice(0, 300)] };
    }
  };
  const info = await call("info");
  // The page is a model's work: take pictures from it only as pictures.
  const picture = (src) => (typeof src === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(src) ? src : null);
  const none = { basics: {}, map: {}, cast: {}, plays: [], passed: 0, winLog: null };
  if (info.failed) return { ...none, checks: { runs: false }, score: 0, info, errors: info.errors || [] };
  const count = Math.min(8, info.plays?.length || 0);
  const show = (label, key) => (r) => { seen?.(label, picture(r[key])); return r; };
  const [basics, map, cast, ...plays] = await Promise.all([call("basics").then(show("title", "title")), call("view", "map").then(show("map", "picture")), call("view", "cast").then(show("cast", "picture")),
    ...Array.from({ length: count }, (_, i) => call("play", i).then(show(String(info.plays[i]).slice(0, 60), "picture")))]);
  for (const r of [basics, map, cast, ...plays]) for (const key of ["title", "start", "end", "picture"]) if (key in r) r[key] = picture(r[key]);
  plays.forEach((p, i) => { p.name = String(p.name ?? info.plays[i]).slice(0, 80); if (p.failed) { p.ok = false; p.why = p.errors?.[0]; } });
  // A win counts when its recorded keys win again without the autopilot.
  const pilot = plays.find((p) => p.log?.length && p.after?.scene === "won");
  const again = pilot && await call("replay", pilot.log);
  const winnable = again?.state?.scene === "won";
  const errors = [...new Set([info, basics, map, cast, ...plays].flatMap((r) => r.errors || []))].slice(0, 12);
  if (art.audio && !basics.failed && ![basics, ...plays].some((r) => r.sound)) errors.push("art.audio is there and no playtest heard it: play it in a loop after the first key press");
  for (const name of modelNames(art)) if (!basics.failed && ![basics, ...plays].some((r) => r.shown?.includes(name))) errors.push(`art.${name} is there and no playtest saw it: draw it with kit3d`);
  for (const name of videoNames(art)) if (!basics.failed && ![basics, ...plays].some((r) => r.shown?.includes(name))) errors.push(`art.${name} is there and no playtest saw it: show it with kitVideo(art.${name}) and draw its picture`);
  const part = (share, name) => `for ${Math.round(share * 100)}% of the play "${name}"`;
  for (const p of plays) {
    if (p.lost > .1) errors.push(`the hero was outside the picture ${part(p.lost, p.name)}. Point the camera's look at the hero, and check it at every wall and corner of the world`);
    if (p.hidden > .15) errors.push(`something stood between the camera and the hero ${part(p.hidden, p.name)}. Move the camera, leave out walls, floors and roofs on its side, or draw them with alpha 0.3 while they are in the way`);
  }
  const checks = {
    runs: !basics.failed, clean: !errors.length, painted: (basics.colors || 0) >= 12, alive: (basics.idle || 0) > 0.002,
    answers: (basics.moved || 0) > 0 || (basics.seen || 0) > 0,
    map: !!map.ok && map.colors >= 8, cast: !!cast.ok && cast.colors >= 6,
    plays: count >= 3 && plays.every((p) => p.ok), winnable,
  };
  const passed = plays.filter((p) => p.ok).length;
  return { checks, score: Object.values(checks).filter(Boolean).length + (count ? passed / count : 0), info, basics, map, cast, plays, passed, errors, winLog: winnable ? pilot.log : null };
}

const gameFinished = (result) => Object.keys(CHECKS).every((name) => result.checks[name]);

/** What the playtest found, in words. The model reads it, and it is the step's `report`. */
function gameReport(result) {
  return [
    ...Object.keys(result.checks).map((name) => `${result.checks[name] ? "ok  " : "FAIL"}  ${CHECKS[name]}`),
    ...result.plays.map((p) => `${p.ok ? "ok  " : "FAIL"}  play "${p.name}"${p.ok ? "" : ": " + p.why}${p.log ? ` (autopilot, ${Math.round(p.seconds)} s, ended in scene ${p.after?.scene})` : ""}`),
    ...result.errors.map((error) => "error: " + error),
  ].join("\n");
}

function pictures(result, max = 9) {
  const all = [["title screen", result.basics.title], ["after Enter + Space", result.basics.start],
    ...result.plays.map((p) => [(p.ok ? "PASS " : "FAIL ") + p.name, p.picture]),
    ["show(map)", result.map.picture], ["show(cast)", result.cast.picture]].filter(([, src]) => src);
  return all.length > max ? [...all.slice(0, max - 2), ...all.slice(-2)] : all;
}

const fixGoal = (brief, files, result, trouble, wish, sees) => `This page is a game made for the brief below. It was played in a real browser. ${wish ? "Make the requested change." : "Improve it."}

BRIEF
${brief}${files}

${CONTRACT}

PLAYTEST
${gameReport(result)}${result.plays.filter((p) => !p.ok && p.after).map((p) => `\nstate after "${p.name}": ${JSON.stringify(p.after).slice(0, 700)}`).join("")}${trouble}
${wish ? `\nREQUESTED CHANGE\n${wish}\n` : ""}
${sees ? "The picture shows what the playtest saw. Look at it as a player would. " : ""}${wish ? "Make the requested change completely, and add or adjust the plays so that they prove it. Fix every failure." : "First fix every failure. Then improve the one or two things that hurt the game most: a map that is hard to read, stiff or missing animation, weak drawing, unclear goals, poor feel."} Keep what already works. Change index.html with small hunks and copy the context lines exactly. If nothing is worth changing, answer DONE without a diff.`;

/**
 * Apply a diff to the page. When one part does not fit, the others go in without it, and a small
 * model gets the page and the parts that are left, to quote their lines again as they stand there.
 * It never writes the page itself. → the page, and the parts that fit nowhere.
 */
async function applyParts(diff, html, smartapply, ask, file = "index.html") {
  const refuse = async () => { throw new Error("does not fit"); };
  const apply = async (patch, page) => (await smartapply(patch, { [file]: page }, { model: GAME_REPAIR_MODEL, apiKey: "host", callLlmForApply: refuse }))[file] || page;
  try {
    const whole = await apply(diff, html);
    if (whole !== html) return { html: whole, missed: [] };
  } catch { /* part by part */ }
  const partsOf = (text) => text.split(/^(?=@@ )/m).filter((part) => part.startsWith("@@ ")).map((part) => part.replace(/\n(?:```|diff --git |--- )[\s\S]*$/, "\n"));
  const each = async (parts) => {
    const missed = [];
    for (const part of parts) {
      try { html = await apply(`--- a/${file}\n+++ b/${file}\n${part.trimEnd()}\n`, html); } catch { missed.push(part.trimEnd()); }
    }
    return missed;
  };
  let missed = await each(partsOf(diff));
  if (!missed.length) return { html, missed };
  const content = `The parts of a diff below do not fit the file, because their context lines or removed lines are not quoted exactly. Write them again as a unified diff of ${file}. Copy every context line and removed line from the file character by character, and keep each change as it was meant. Leave out a part whose change is already in the file. Reply with the diff only.

FILE ${file}
${html}

PARTS THAT DO NOT FIT
${missed.join("\n")}`;
  try {
    const reply = await ask({ messages: [{ role: "user", content }] });
    const again = partsOf(reply.choices[0].message.content);
    // Nothing usable came back: the parts are still open.
    if (again.length) missed = await each(again);
  } catch { /* the main model hears of them */ }
  return { html, missed };
}

/**
 * @param {object} job
 * @param {string} job.brief what to build. With `start`, what to change.
 * @param {string} [job.start] a finished page to change instead of building one
 * @param {Record<string, string>} [job.art] name → data: URL, for the page
 * @param {string[]} [job.images] what the model sees of them
 * @param {{ words: string, look: string | null }} [job.three] what the 3D models in art hold. The page then has the 3D kit
 * @param {Record<string, { width: number, height: number, seconds: number, sound?: boolean, stills: string[] }>} [job.videos] what the videos in art are. The page then has the video kit
 * @param {string[]} [job.clips] pictures that show the model what happens in them
 * @param {(info: object) => void} [job.live] hears how it is coming along (live.mjs)
 * @param {boolean} [job.sees] the model can look at pictures
 * @param {number} [job.rounds] how many repairs at most. It stops as soon as every check holds.
 * @param {(messages: object[], model?: string, onText?: (said: { text: string, reasoning: string }) => void) => Promise<string>} job.chat
 * @param {(html: string, method: string, args: any[]) => Promise<any>} job.play
 * @param {() => Promise<object>} job.patchling
 */
async function buildGame({ brief, start, art = {}, images = [], three = null, videos = {}, clips = [], rounds = GAME_ROUNDS, sees = true, chat: send, play, patchling, progress = () => {}, live: tell, signal }) {
  const files = artNote(art, three) + videoNote(videos, clips.length, three), changing = !!start, look = [...images, ...clips, three?.look].filter(Boolean), live = liveReport(tell, "game", { signal });
  const chat = (...request) => send(...request).catch((error) => {
    if (error?.code === "empty-result") error.message = EMPTY; // it keeps what the error knows about the bill
    throw error;
  });
  let html = start;
  if (!html) {
    progress("building the game…"); live.stage("write");
    const text = "BRIEF\n" + brief + files;
    const reply = await chat([{ role: "system", content: BUILD }, { role: "user", content: look.length
      ? [{ type: "text", text }, ...look.map((url) => ({ type: "image_url", image_url: { url } }))] : text }], undefined, live.text);
    html = gamePageOf(reply);
    if (!html) throw new NanoodleError(reply.trim() ? "the model answered without a page. Choose a model that builds games on its own" : EMPTY, { code: "empty-result" });
  }
  const test = async (page) => {
    const result = await playtestGame(play, page, { art, videos, signal, seen: live.picture });
    result.sheet = await Promise.resolve(play(gamePage("", { playtest: true }), "sheet", [pictures(result)])).catch(() => null);
    return result;
  };
  progress("playing it…"); live.stage("look");
  let best = { html, result: await test(html) }, trouble = "", wish = changing ? brief : "";
  let stopped = "";
  for (let round = 1; round <= rounds && (wish || !gameFinished(best.result)); round++) {
    signal?.throwIfAborted();
    const failing = Object.values(best.result.checks).filter((ok) => !ok).length;
    progress(wish ? "making the change…" : `repair ${round} of ${rounds}: ${failing} check${failing === 1 ? "" : "s"} left…`);
    const at = { round, rounds, passed: Object.keys(CHECKS).length - failing, checks: Object.keys(CHECKS).length }; live.stage(wish && round === 1 ? "change" : "repair", at);
    const { buildEnvironment, generateDiff, smartapply } = await patchling();
    const answers = [], ask = (model) => async ({ messages }) => {
      const text = await chat(messages, model, model ? undefined : live.text);
      answers.push(text);
      return { choices: [{ message: { content: text } }] };
    };
    const seen = sees ? [best.result.sheet, ...(wish ? [...clips, three?.look] : [])].filter(Boolean).map((url) => ({ media_type: "image/jpeg", data: url.split(",")[1] })) : [];
    let diff;
    try {
      diff = await generateDiff(buildEnvironment({ "index.html": best.html }), fixGoal(changing ? "Keep the game as it is, except for the requested change." : brief, files, best.result, trouble, wish, sees),
      { model: "game", apiKey: "host", callLlm: ask(), signal, images: seen.length ? seen : null });
    } catch (error) {
      signal?.throwIfAborted();
      // The game so far is paid for. A repair that cannot be asked for does not lose it.
      if (wish) throw error;
      stopped = String(error?.message || error).slice(0, 240);
      break;
    }
    if (!diff.trim()) {
      if (/\bDONE\b/.test(answers[0] || "")) break;
      trouble = "\nYour last reply held no diff.";
      continue;
    }
    const { html: next, missed } = await applyParts(diff, best.html, smartapply, ask(GAME_REPAIR_MODEL));
    signal?.throwIfAborted();
    const left = missed.length ? "\nThese parts of your last diff match no lines of the file and are not in it. Copy the lines from the file exactly:\n" + missed.join("\n").slice(0, 6000) : "";
    if (left && next === best.html) { trouble = left; continue; }
    if (!next || next === best.html) { trouble = "\nYour last diff changed nothing in index.html."; continue; }
    progress("playing it again…"); live.stage(wish && round === 1 ? "look" : "again", at);
    const result = await test(next);
    // A wish may cost a check for one round; the repairs that follow bring it back.
    if (result.score >= best.result.score || (wish && result.checks.runs)) { best = { html: next, result }; trouble = left; wish = ""; }
    else trouble = "\nYour last diff made it worse and was undone:\n" + gameReport(result).split("\n").filter((line) => /^(?:FAIL|error)/.test(line)).join("\n");
  }
  live.end();
  if (wish) throw new NanoodleError("the change could not be made: " + (trouble.trim() || "the model sent no edit"), { code: "empty-result" });
  return { ...best, stopped };
}

__x.GAME_ROUNDS_MAX = GAME_ROUNDS_MAX; __x.GAME_REPAIR_MODEL = GAME_REPAIR_MODEL; __x.EMPTY = EMPTY; __x.gamePageOf = gamePageOf; __x.playtestGame = playtestGame; __x.gameFinished = gameFinished; __x.gameReport = gameReport; __x.applyParts = applyParts; __x.buildGame = buildGame;
});
__def("game-kit.mjs", function (__x, __req) {
const { stageKit } = __req("stage-kit.mjs");
const { videoKit } = __req("video-kit.mjs");

/**
 * The play kit: runs inside a game's page, before the game's own code. It collects errors, and for a
 * playtest it replaces the clock, the timers and Math.random, so that a minute of play takes about a
 * second and gives the same result every time. It presses keys, reads window.game and takes pictures.
 *
 * It is sent to the page as text, so it can use nothing from outside this function.
 */
function playKit(playtest) {
  const errors = [], real = { raf: requestAnimationFrame.bind(window), now: performance.now.bind(performance), st: setTimeout.bind(window), DateNow: Date.now };
  const note = m => { m = String(m).slice(0, 400); if (errors.length < 12 && !errors.includes(m)) errors.push(m); };
  addEventListener("error", e => note(e.target && e.target !== window ? "failed to load " + (e.target.src || e.target.href || e.target.tagName).slice(0, 120) : (e.message || e.error) + (e.lineno ? " (line " + e.lineno + ":" + e.colno + ")" : "")), true);
  addEventListener("unhandledrejection", e => note("unhandled rejection: " + (e.reason?.stack || e.reason)));
  const ce = console.error; console.error = (...a) => { note("console.error: " + a.join(" ")); ce.apply(console, a); };
  if (!playtest) return;
  let now = 0, id = 1, seed = 1234567; const t0 = 1.8e12, timers = new Map(), frames = new Map(), images = new Set();
  Math.random = () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  performance.now = () => now; Date.now = () => t0 + now;
  window.requestAnimationFrame = f => (frames.set(id, f), id++); window.cancelAnimationFrame = i => frames.delete(i);
  const later = every => (f, ms = 0, ...a) => (timers.set(id, { f: typeof f === "function" ? f : () => (0, eval)(f), at: now + Math.max(every ? 1 : 0, +ms || 0), every: every ? Math.max(1, +ms || 0) : 0, a }), id++);
  window.setTimeout = later(false); window.setInterval = later(true); window.clearTimeout = window.clearInterval = i => timers.delete(i);
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  Object.defineProperty(HTMLImageElement.prototype, "src", { ...src, set(v) { images.add(this); src.set.call(this, v); } });
  // A scripted key is not a person's, so the browser would refuse to play sound. Stay silent and note that the game plays a file.
  let sound = false; HTMLMediaElement.prototype.play = async () => { sound = true; };
  const decode = BaseAudioContext.prototype.decodeAudioData; BaseAudioContext.prototype.decodeAudioData = function (...a) { sound = true; return decode.apply(this, a); };
  window.alert = m => note("alert(): " + m); window.confirm = () => true; window.prompt = () => "";
  const guard = (f, ...a) => { try { f(...a); } catch (e) { note(e?.stack ? e.stack.split("\n").slice(0, 3).join(" | ") : e); } };
  const breathe = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
  const DT = 1000 / 60, MAX = 300000; let ticks = 0;
  // Nobody sees most frames of a long play. Skip painting the visible canvas until just before a picture.
  let quiet = false, driving = false; const seen = canvasOf => quiet && canvasOf === canvas(); window.__nanoodleQuiet = () => quiet;
  for (const m of ["fillRect", "strokeRect", "clearRect", "fill", "stroke", "drawImage", "fillText", "strokeText", "putImageData"]) { const f = CanvasRenderingContext2D.prototype[m]; CanvasRenderingContext2D.prototype[m] = function (...a) { if (!seen(this.canvas)) return f.apply(this, a); }; }
  // Long waits and autopilots use longer frames, never above the 50 ms that a game has to accept.
  async function step(ms, dt = ms > 3000 ? 50 : DT) {
    const end = now + ms;
    while (now < end - .01) {
      if (ms > 1000) quiet = end - now > 250; else if (window.kit3d && !driving) quiet = end - now > 60; // 3D is slow to paint without a graphics card
      now += Math.min(dt, end - now);
      for (const [i, t] of [...timers]) if (timers.has(i) && t.at <= now) { if (t.every) t.at += t.every; else timers.delete(i); guard(t.f, ...t.a); }
      const due = [...frames.values()]; frames.clear(); for (const f of due) guard(f, now);
      if (++ticks % 6 === 0) await breathe();
    }
  }
  const canvas = () => document.querySelector("canvas#game") || document.querySelector("canvas");
  const LEGACY = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Space: 32, Enter: 13, Escape: 27, ShiftLeft: 16 };
  function key(type, code) {
    const k = code === "Space" ? " " : /^Key/.test(code) ? code.slice(3).toLowerCase() : /^Digit/.test(code) ? code.slice(5) : code.replace(/(Left|Right)$/, m => /^Arrow/.test(code) ? m : "");
    const e = new KeyboardEvent(type, { key: k, code, bubbles: true, cancelable: true }), kc = LEGACY[code] || (/^Key/.test(code) ? code.charCodeAt(3) : 0);
    Object.defineProperty(e, "keyCode", { get: () => kc }); Object.defineProperty(e, "which", { get: () => kc });
    guard(() => (document.activeElement && document.activeElement !== document.body ? document.activeElement : canvas() || document.body).dispatchEvent(e));
  }
  function pointer(type, x, y) {
    const c = canvas(); if (!c) return; const r = c.getBoundingClientRect(), o = { clientX: r.left + x / c.width * r.width, clientY: r.top + y / c.height * r.height, bubbles: true, cancelable: true, button: 0, buttons: /up|click/.test(type) ? 0 : 1, pointerId: 1, pointerType: "mouse", isPrimary: true };
    guard(() => c.dispatchEvent(/^pointer/.test(type) ? new PointerEvent(type, o) : new MouseEvent(type, o)));
  }
  async function act(steps) {
    for (const s of Array.isArray(steps) ? steps : []) {
      const [a, b, c] = Array.isArray(s) ? s : [s];
      if (a === "wait") await step(Math.min(MAX, +b || 0));
      else if (a === "tap") { key("keydown", b); await step(80); key("keyup", b); await step(60); }
      else if (a === "click") { for (const t of ["pointerdown", "mousedown"]) pointer(t, b, c); await step(60); for (const t of ["pointerup", "mouseup", "click"]) pointer(t, b, c); await step(60); }
      else { const ks = String(a).split("+"); ks.forEach(k => key("keydown", k)); await step(Math.min(MAX, +b || 100)); ks.forEach(k => key("keyup", k)); await step(DT); }
    }
  }
  // An autopilot: called every 100 ms of game time with the state, returns the keys to hold, null to stop.
  // How often the hero of a 3D game could not be seen: looks, outside the picture, looks for something in the way, behind something.
  const saw = [0, 0, 0, 0];
  function watch(i) {
    const s = state(), p = s?.player; if (!window.kit3d || s?.scene !== "play" || !Number.isFinite(p?.x) || !Number.isFinite(p?.z)) return;
    const behind = i % 3 === 0, r = window.kit3d.sight([p.x, +p.y || 0, p.z], behind); if (r === null) return;
    saw[0]++; if (r === "outside") saw[1]++; else if (behind) { saw[2]++; if (r) saw[3]++; }
  }
  async function drive(next, seconds, film) {
    quiet = !film; driving = true; const held = new Set(), log = [], n = Math.min(MAX / 100, Math.round((+seconds || 120) * 10));
    for (let i = 0; i < n; i++) {
      let want = next(i); if (want === null || want === undefined) break; want = [].concat(want).flatMap(k => String(k).split("+")).filter(Boolean); log.push(want.join("+"));
      for (const k of [...held]) if (!want.includes(k)) { held.delete(k); key("keyup", k); } for (const k of want) if (!held.has(k)) { held.add(k); key("keydown", k); }
      quiet = !film || film > 2 && (i + 1) % film > 0 && (i + 1) % film < film - 1; // of a film, only what leads up to a picture is painted
      await step(100, 100 / 3); watch(i);
    }
    for (const k of held) key("keyup", k); quiet = driving = false; await step(200); return log;
  }
  function shot(w = 640) { const c = canvas(); if (!c || !c.width) return null; const o = document.createElement("canvas"); o.width = w; o.height = Math.round(w * c.height / c.width); const x = o.getContext("2d"); x.fillStyle = "#000"; x.fillRect(0, 0, o.width, o.height); x.imageSmoothingEnabled = c.width > w; try { x.drawImage(c, 0, 0, o.width, o.height); } catch (e) { note(e); } return o; }
  function look(o) { if (!o) return { colors: 0 }; const s = document.createElement("canvas"); s.width = 96; s.height = 54; const x = s.getContext("2d", { willReadFrequently: true }); x.drawImage(o, 0, 0, 96, 54); const d = x.getImageData(0, 0, 96, 54).data, set = new Set(); for (let i = 0; i < d.length; i += 4) set.add(d[i] >> 4 << 8 | d[i + 1] >> 4 << 4 | d[i + 2] >> 4); return { colors: set.size, d }; }
  const differ = (a, b) => { if (!a.d || !b.d) return 0; let n = 0; for (let i = 0; i < a.d.length; i += 4) if (Math.abs(a.d[i] - b.d[i]) + Math.abs(a.d[i + 1] - b.d[i + 1]) + Math.abs(a.d[i + 2] - b.d[i + 2]) > 24) n++; return n / (a.d.length / 4); };
  const clone = v => { try { return v === undefined ? null : JSON.parse(JSON.stringify(v)); } catch (e) { return { unreadable: String(e) }; } };
  const state = () => { let s = null; guard(() => { s = clone(window.game?.state?.()); }); return s; };
  async function ready() {
    for (let i = 0; i < 100 && document.readyState !== "complete"; i++) await new Promise(r => real.st(r, 20));
    for (let i = 0; i < 100 && [...images].some(m => !m.complete); i++) await new Promise(r => real.st(r, 20));
    await breathe(); await step(400);
  }
  // The 3D files and videos that the game has shown so far, by their names in window.art.
  const shown = () => Object.keys(window.art || {}).filter(name => window.kit3d?.drawn.has(window.art[name]) || window.kitVideo?.used.has(name));
  window.__kit = {
    async info() { await ready(); const g = window.game || {}; return { canvas: canvas() ? [canvas().width, canvas().height] : null, state: state(), plays: (Array.isArray(g.plays) ? g.plays : []).map(p => String(p?.name || "play")), views: ["map", "cast"].filter(() => typeof g.show === "function"), errors }; },
    // The page's own checks, which the game cannot influence: painted, moves by itself, answers the keys.
    async basics() {
      await ready(); const a = shot(), la = look(a), s0 = state(); await step(700); const lb = look(shot());
      const out = { title: a?.toDataURL("image/jpeg", .85), colors: la.colors, idle: differ(la, lb) };
      await act([["tap", "Enter"], ["wait", 300], ["tap", "Space"], ["wait", 900]]); const b = shot(), l0 = look(b), s1 = state(); out.start = b?.toDataURL("image/jpeg", .85); out.colors = Math.max(out.colors, l0.colors);
      const px = s => { const p = s?.player; return p && Number.isFinite(p.x) ? [p.x, p.y] : null; }; let moved = 0, seen = 0;
      for (const k of ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"]) { const p = px(state()), l = look(shot()); await act([[k, 500]]); const q = px(state()); if (p && q && Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-3) moved++; if (differ(l, look(shot())) > .01) seen++; }
      return { ...out, moved, seen, sound, shown: shown(), end: shot()?.toDataURL("image/jpeg", .85), s0, s1, s2: state(), errors };
    },
    async play(i) {
      await ready(); const p = window.game?.plays?.[i]; const before = state(), t = real.now(); let ok = false, why = "";
      let log = null; if (typeof p?.steps === "function") log = await drive(i => { try { return p.steps(state(), i); } catch (e) { note("autopilot threw " + e); return null; } }, p.seconds); else await act(p?.steps); const after = state();
      try { const r = p.check(before, after); ok = r === true; why = ok ? "" : String(r).slice(0, 300); } catch (e) { why = "check threw " + e; }
      return { name: String(p?.name), log, ok, why, sound, shown: shown(), lost: saw[0] > 10 ? saw[1] / saw[0] : 0, hidden: saw[2] > 5 ? saw[3] / saw[2] : 0, before, after, picture: shot()?.toDataURL("image/jpeg", .85), seconds: now / 1000, realMs: Math.round(real.now() - t), errors };
    },
    // The recorded keys again on a fresh page, without the autopilot: a win that was not played does not repeat.
    async replay(log, every = 0) { await ready(); const film = []; await drive(i => { if (every && i % every === 0) film.push(shot().toDataURL("image/jpeg", .8)); return i < log.length ? log[i] : null; }, log.length / 10 + 1, every); return { state: state(), picture: shot()?.toDataURL("image/jpeg", .85), film, errors }; },
    async view(name) { await ready(); let ok = true; try { const r = window.game.show(name); if (r?.then) await r; } catch (e) { ok = false; note("show(" + name + ") threw " + e); } if (frames.size && ok) { /* the picture is what show() left on the canvas */ } return { name, ok, picture: shot(960)?.toDataURL("image/jpeg", .88), colors: look(shot()).colors, errors }; },
    // One picture of everything a playtest saw: [label, data URL] pairs.
    async sheet(tiles, width = 520) {
      const all = (await Promise.all(tiles.map(async ([label, src]) => { const image = new Image(); image.src = src; try { await image.decode(); return { label, image }; } catch { return null; } }))).filter(Boolean);
      if (!all.length) return null;
      const cols = Math.min(3, all.length), tall = i => Math.round(width * i.height / i.width), h = Math.max(...all.map(t => tall(t.image))) + 24;
      const c = document.createElement("canvas"); c.width = width * cols; c.height = h * Math.ceil(all.length / cols);
      const x = c.getContext("2d"); x.fillStyle = "#111"; x.fillRect(0, 0, c.width, c.height); x.font = "15px sans-serif";
      all.forEach(({ label, image }, k) => { const left = k % cols * width, top = Math.floor(k / cols) * h; x.drawImage(image, left + 2, top + 22, width - 4, tall(image) - 4); x.fillStyle = /^FAIL/.test(label) ? "#f77" : "#fff"; x.fillText(label.slice(0, 64), left + 6, top + 16); });
      return c.toDataURL("image/jpeg", .85);
    },
  };
  // In a frame the player asks by message. In a page of its own it calls the kit itself.
  if (parent !== window) {
    const kit = window.__kit, tell = m => parent.postMessage(m, "*");
    addEventListener("message", async e => {
      if (e.source !== parent || !Object.hasOwn(kit, e.data?.kit)) return;
      try { tell({ kit: "done", value: await kit[e.data.kit](...e.data.args) }); } catch (error) { tell({ kit: "failed", message: String(error) }); }
    });
    tell({ kit: "ready" });
  }
}

/** Nothing in a game's page may load or send anything. */
const GAME_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:";

/** The names in window.art that hold 3D files. A page that has any also gets the 3D kit. */
const modelNames = (art) => Object.keys(art).filter((name) => /^model\d*$/.test(name));
const KIT_3D = /<script id="nanoodle-3d">[\s\S]*?<\/script>/, KIT_VIDEO = /<script id="nanoodle-video">[\s\S]*?<\/script>/;
/** The names in window.art that hold videos. */
const videoNames = (art) => Object.keys(art).filter((name) => /^video\d*$/.test(name));

/**
 * The page with the kit, or only its wired files under window.art, in front of everything else.
 * videos: name → { width, height, seconds, stills }, for the videos in art. A playtest shows the stills and never gets the files.
 */
function gamePage(html, { art = {}, videos = {}, playtest = false } = {}) {
  const text = (value) => JSON.stringify(value).replace(/</g, "\\u003c"), clips = videoNames(art).filter((name) => videos[name]);
  const files = text(playtest ? { ...art, ...Object.fromEntries(clips.map((name) => [name, "data:video/mp4;base64," + name])) } : art);
  const facts = Object.fromEntries(clips.map((name) => { const { stills, ...plain } = videos[name]; return [name, playtest ? { ...plain, stills } : plain]; }));
  const head = `<meta http-equiv="Content-Security-Policy" content="${GAME_CSP}"><script id="nanoodle-files">window.art=${files};${playtest ? `(${playKit})(true)` : ""}<\/script>${modelNames(art).length ? `<script id="nanoodle-3d">(${stageKit})()<\/script>` : ""}${clips.length ? `<script id="nanoodle-video">(${videoKit})(${text(facts)})<\/script>` : ""}`;
  const doctype = /^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i.exec(html);
  const cut = doctype ? doctype[0].length : 0;
  return (cut ? html.slice(0, cut) : "<!doctype html>") + head + html.slice(cut);
}

/** A page from gamePage() taken apart again: what the model wrote, and the files that came with it. */
function unpackGame(page) {
  const head = /<meta http-equiv="Content-Security-Policy" content="[^"]*"><script id="nanoodle-files">window\.art=(.*?);<\/script>/s.exec(page);
  if (!head) return { html: page, art: {} };
  let art = {};
  try { art = JSON.parse(head[1]); } catch { /* not ours after all */ }
  return { html: page.replace(head[0], () => "").replace(modelNames(art).length ? KIT_3D : "", "").replace(videoNames(art).length ? KIT_VIDEO : "", ""), art };
}

__x.playKit = playKit; __x.GAME_CSP = GAME_CSP; __x.modelNames = modelNames; __x.videoNames = videoNames; __x.gamePage = gamePage; __x.unpackGame = unpackGame;
});
__def("craft.mjs", function (__x, __req) {
/**
 * Draw 2D and Build 3D: a chat model writes a drawing or a 3D model as a small program, the host runs it,
 * and the model sees the result and improves its code with a Patchling diff. The result carries its code,
 * so a later step can change it with one more diff.
 *
 * The host supplies `chat` and `play(html, method, args)`, as for the Game step (game.mjs).
 */
const { NanoodleError } = __req("errors.mjs");
const { craftPage } = __req("craft-kit.mjs");
const { applyParts, EMPTY, GAME_REPAIR_MODEL } = __req("game.mjs");
const { liveReport } = __req("live.mjs");
const { CRAFT_ROUNDS } = __req("model-rules.mjs");
const { CLIPS, SOLIDS } = __req("stage-kit.mjs");

const CRAFT_ROUNDS_MAX = 6;
const FILE = "art.js";

const KINDS = {
  draw2d: {
    method: "drawing", what: "drawing",
    build: `You are an illustrator who draws with code on a canvas. Plan the shapes, the light and one limited palette. Build figures from filled curves with a clear outline shape, shade them, and give them detail where the eye goes. Animate with real poses: legs that step, bodies that lean, squash and settle, cloth and tails that follow.`,
    contract: `HOW THE CODE MUST WORK
1. Plain JavaScript, no HTML. No network, libraries, fonts from the web, clock or Math.random in draw. If you need chance, use your own seeded function.
2. It sets
   window.drawing = {
     width: 512, height: 512,      // pixels, 16 to 2048
     clips: { idle: { frames: 8, seconds: 1 }, walk: { frames: 8, seconds: 0.8 } },      // the first clip's first frame is the picture. A still picture has one clip with frames: 1
     draw(ctx, clip, t) {}      // paints the whole picture for moment t of a clip, 0 <= t < 1. The canvas starts empty. The same clip and t always give the same picture
   };
3. A clip repeats: the moment after its last frame is its first. Set loop: false on a clip that plays once.
4. A figure, an object or an icon stands on a see-through background, does not touch the edge in any frame, and keeps its feet on the same line. A scene fills the whole picture.
5. All clips show the same figure at the same size. Up to 16 clips of up to 32 frames.`,
    checks: { runs: "the code runs", clean: "no errors", painted: "something is painted", steady: "the same moment gives the same picture", inside: "nothing is cut off at the edge", moves: "every clip moves", loops: "every clip repeats without a jump" },
    look: "The picture shows your drawing, one row for each clip. Look at it as a demanding art director: the outline of the figure, its proportions, limbs that join well, the poses, light, color, and detail.",
  },
  build3d: {
    method: "sculpture", what: "3D model", three: true,
    build: `You are a 3D artist who models with code. Plan the proportions first. Build the figure from many well-placed solids that overlap, so that no gaps show, with large, middle and small shapes and one limited palette. Give everything that can move its own named group, placed at its joint. Animate with weight: hips and body move too, and everything follows with a delay.`,
    contract: `HOW THE CODE MUST WORK
1. Plain JavaScript, no HTML. No network, libraries, clock or Math.random.
2. It sets
   window.sculpture = {
     build({ group, box, ball, tube, lathe, extrude, pipe, ring, mesh, base }) { return group({ name: "robot" }, ...); },
     clips: { idle: { ... }, walk: { ... } }      // {} for a model that does not move
   };
3. ${SOLIDS}
4. ${CLIPS}
5. Every part that a clip moves has a name of its own. The model stands on y = 0 around x = 0, z = 0. Under 60000 triangles.
6. \`detail: 8\` to 32 sets how round a solid is.`,
    checks: { runs: "the code runs", clean: "no errors", solid: "it has a surface and not too many triangles", grounded: "it stands on the ground", parts: "clips move parts that exist, and names are used once", moves: "every clip moves", loops: "every clip repeats without a jump" },
    look: "The picture shows your model from four sides, then one row for each clip. Look at it as a demanding art director: proportions, gaps between parts, limbs that join well, poses, silhouette, color, and detail.",
  },
};

/** The code inside a reply: the longest fenced block that sets what we need, or bare code. */
function craftCodeOf(reply, kind) {
  const sets = kind === "draw2d" ? /\bdrawing\s*=/ : /\bsculpture\s*=/;
  const blocks = [...String(reply).matchAll(/```[a-z]*[ \t]*\r?\n([\s\S]*?)(?:\r?\n```|$)/gi)].map((m) => m[1]).filter((b) => sets.test(b)).sort((a, b) => b.length - a.length);
  if (blocks[0]) return blocks[0];
  return !/```/.test(reply) && sets.test(reply) ? String(reply) : null;
}

/** Run the code and say what holds. */
async function inspectCraft(play, code, kind, { art = {}, extras } = {}) {
  const k = KINDS[kind];
  let out;
  try { out = (await play(craftPage(code, { art, three: !!k.three }), k.method, [extras])) || {}; } catch (error) {
    if (error?.code === "missing-tool" || error?.name === "AbortError") throw error;
    out = { errors: [String(error?.message || error).slice(0, 300)] };
  }
  const errors = out.errors || [], made = !!(out.image && (k.three ? out.model : out.sheet)), checks = { runs: made, clean: !errors.length }, why = {};
  for (const name of Object.keys(k.checks).slice(2)) { checks[name] = out.found?.[name]?.ok === true; if (!checks[name]) why[name] = out.found?.[name]?.why || ""; }
  return { ...out, errors, checks, why, score: Object.values(checks).filter(Boolean).length };
}
const craftFinished = (r) => Object.values(r.checks).every(Boolean);

function craftReport(r, kind) {
  const lines = Object.entries(KINDS[kind].checks).map(([name, text]) => `${r.checks[name] ? "ok   " : "FAIL "} ${text}${r.checks[name] || !r.why[name] ? "" : ": " + r.why[name]}`);
  for (const e of r.errors) lines.push("error " + e);
  if (r.info) lines.push(`size ${r.info.size.join(" × ")} m, ${r.info.triangles} triangles`, ...r.info.clips.map((c) => `clip ${c.name}, ${c.seconds} s${c.loop === false ? ", plays once" : ""}`));
  if (r.layout) lines.push(`sheet: each frame is ${r.layout.cell.join(" × ")} pixels`, ...Object.entries(r.layout.clips).map(([name, c]) => `clip ${name}: row ${c.row + 1}, ${c.frames} frame${c.frames === 1 ? "" : "s"}, ${c.seconds} s${c.loop === false ? ", plays once" : ""}`));
  return lines.join("\n");
}

function picturesNote(count, inArt) {
  if (!count) return "";
  const many = count > 1, names = Array.from({ length: count }, (_, i) => "art.image" + (i ? i + 1 : "")).join(", ");
  const [show, them, are] = many ? ["s show", "them", "are"] : [" shows", "it", "is"];
  return `\n\nThe attached picture${show} what it should look like.` + (inArt ? ` The code can also draw ${them}: ${names} ${are} in window.art as a data: URL for an Image.` : "");
}
const goal = (k, brief, result, kind, { wish, failing, about, trouble, sees }) => `${FILE} makes a ${k.what} for the brief below. It was run, and this is what came out.

BRIEF
${brief}${about}

${k.contract}

RESULT
${craftReport(result, kind)}${trouble}
${wish ? `\nREQUESTED CHANGE\n${wish}\n\nMake the requested change completely and keep everything else as it is. Fix every failure.` : failing ? "\nFix every failure. Then improve what looks weakest." : "\nEverything runs. Now make it better to look at."}
${sees ? k.look + (wish ? "" : " Name for yourself the three weakest things, then change exactly those.") : ""}
Send small diffs of ${FILE}. If nothing needs to change, reply DONE.`;

/**
 * @param {object} job
 * @param {"draw2d"|"build3d"} job.kind
 * @param {string} job.brief what to make. With `start`, what to change.
 * @param {string} [job.start] code to change instead of writing new code
 * @param {string} [job.about] what the wired file holds, for the prompt
 * @param {Record<string, string>} [job.art] name → data: URL, for the page
 * @param {string[]} [job.images] pictures the model sees
 * @param {number} [job.pictures] how many of them, from the front, show what it should look like
 * @param {number} [job.rounds] looks and repairs at most
 * @param {(info: object) => void} [job.live] hears how it is coming along (live.mjs)
 * @param {(messages: object[], model?: string, onText?: Function) => Promise<string>} job.chat
 */
async function craft({ kind, brief, start, about = "", art = {}, images = [], pictures = images.length, rounds = CRAFT_ROUNDS, sees = true, chat: send, play, patchling, progress = () => {}, live: tell, signal, extras }) {
  const live = liveReport(tell, kind, { signal }), k = KINDS[kind], see = images.map((url) => ({ type: "image_url", image_url: { url } }));
  const chat = async (messages, other) => {
    try { return await send(messages, other, other ? undefined : live.text); } catch (error) { throw error?.code === "empty-result" ? new NanoodleError(EMPTY, { code: error.code, cause: error }) : error; }
  };
  const seen = picturesNote(pictures, kind === "draw2d");
  const test = async (code) => { const result = await inspectCraft(play, code, kind, { art, extras: extras?.(code) }); live.picture(k.what, result.look); return result; };
  let code = start;
  if (!code) {
    progress(`making the ${k.what}…`); live.stage("write");
    const text = "BRIEF\n" + brief + about + seen;
    const system = `${k.build}\n\n${k.contract}\n\nReply with the complete code in one \`\`\`js block and nothing after it.`;
    const reply = await chat([
      { role: "system", content: system },
      { role: "user", content: see.length ? [{ type: "text", text }, ...see] : text },
    ]);
    code = craftCodeOf(reply, kind);
    if (!code) throw new NanoodleError(`the model answered without code for a ${k.what}. Try again, or choose a stronger model`, { code: "empty-result" });
  }
  progress("looking at it…"); live.stage("look");
  let best = { code, result: await test(code) }, wish = start ? brief : "", reviewed = !!start, trouble = "", stopped = "";
  for (let round = 1; round <= rounds; round++) {
    signal?.throwIfAborted();
    const failing = !craftFinished(best.result);
    if (!wish && !failing && reviewed) break;
    if (!wish && !failing) reviewed = true;
    progress(wish ? "making the change…" : failing ? `repair ${round} of ${rounds}…` : "improving it…"); live.stage(wish && round === 1 ? "change" : "repair", { round, rounds });
    const { buildEnvironment, generateDiff, smartapply } = await patchling();
    const answers = [], ask = (model) => async ({ messages }) => { const text = await chat(messages, model); answers.push(text); return { choices: [{ message: { content: text } }] }; };
    let diff;
    try {
      const look = sees && best.result.look ? [{ media_type: "image/jpeg", data: best.result.look.split(",")[1] }] : [];
      const refs = sees ? images.map((url) => ({ media_type: /^data:([^;,]+)/.exec(url)?.[1] || "image/png", data: url.split(",")[1] })) : [];
      diff = await generateDiff(buildEnvironment({ [FILE]: best.code }), goal(k, start ? "Keep it as it is, except for the requested change." : brief, best.result, kind, { wish, failing, about: about + seen, trouble, sees }),
        { model: "craft", apiKey: "host", callLlm: ask(), signal, images: look.length + refs.length ? [...look, ...refs] : null });
    } catch (error) {
      signal?.throwIfAborted();
      if (wish) throw error;
      stopped = String(error?.message || error).slice(0, 240); // what is there so far is paid for and stays
      break;
    }
    if (!diff.trim()) { if (/\bDONE\b/.test(answers[0] || "") && !wish) break; trouble = "\nYour last reply held no diff."; continue; }
    const { html: next, missed } = await applyParts(diff, best.code, smartapply, ask(GAME_REPAIR_MODEL), FILE);
    signal?.throwIfAborted();
    const left = missed.length ? "\nThese parts of your last diff match no lines of the file and are not in it. Copy the lines from the file exactly:\n" + missed.join("\n").slice(0, 6000) : "";
    if (!next || next === best.code) { trouble = left || "\nYour last diff changed nothing."; continue; }
    progress("looking at it again…"); live.stage(wish && round === 1 ? "look" : "again", { round, rounds });
    const result = await test(next);
    if (result.score >= best.result.score || (wish && result.checks.runs)) { best = { code: next, result }; trouble = left; wish = ""; }
    else trouble = "\nYour last diff made it worse and was undone:\n" + craftReport(result, kind).split("\n").filter((line) => /^(?:FAIL|error)/.test(line)).join("\n");
  }
  live.end();
  if (wish) throw new NanoodleError("the change could not be made: " + (trouble.trim() || "the model sent no edit"), { code: "empty-result" });
  if (!best.result.checks.runs) throw new NanoodleError(`the ${k.what} does not run: ` + (best.result.errors[0] || "unknown error"), { code: "empty-result" });
  return { ...best, stopped };
}

__x.CRAFT_ROUNDS_MAX = CRAFT_ROUNDS_MAX; __x.craftCodeOf = craftCodeOf; __x.inspectCraft = inspectCraft; __x.craftFinished = craftFinished; __x.craftReport = craftReport; __x.craft = craft;
});
__def("craft-kit.mjs", function (__x, __req) {
/**
 * The page of Draw 2D and Build 3D: it runs the drawing or the model that a chat model wrote as code,
 * says what holds, and takes the finished files out. craftKit is sent to the page as text, so it can
 * use nothing from outside itself.
 */
const { GAME_CSP } = __req("game-kit.mjs");
const { stageKit } = __req("stage-kit.mjs");

function craftKit() {
  const errors = [], images = new Set(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const note = (m) => { m = String(m?.stack ? m.stack.split("\n").slice(0, 3).join(" | ") : m).slice(0, 400); if (errors.length < 12 && !errors.includes(m)) errors.push(m); };
  addEventListener("error", (e) => note((e.message || e.error) + (e.lineno ? " (line " + e.lineno + ":" + e.colno + ")" : "")), true);
  addEventListener("unhandledrejection", (e) => note("unhandled rejection: " + (e.reason?.stack || e.reason)));
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  Object.defineProperty(HTMLImageElement.prototype, "src", { ...src, set(v) { images.add(this); src.set.call(this, v); } });
  const ready = async () => { for (let i = 0; i < 100 && (document.readyState !== "complete" || [...images].some((m) => !m.complete)); i++) await wait(20); };
  const surface = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  const base64 = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
  /** A labelled picture of rows of tiles, for the model to look at. */
  function board(rows, w, h) {
    const cols = Math.max(...rows.map((r) => r.tiles.length)), c = surface(Math.max(320, cols * (w + 6) + 6), rows.length * (h + 28) + 6), x = c.getContext("2d");
    x.fillStyle = "#3a4152"; x.fillRect(0, 0, c.width, c.height); x.font = "14px sans-serif";
    rows.forEach(({ label, tiles }, r) => { const y = r * (h + 28) + 6; x.fillStyle = "#fff"; x.fillText(label.slice(0, 90), 8, y + 14); tiles.forEach((t, i) => { const left = 6 + i * (w + 6); for (let a = 0; a < w; a += 12) for (let b = 0; b < h; b += 12) { x.fillStyle = (a + b) / 12 % 2 ? "#59627a" : "#4d556b"; x.fillRect(left + a, y + 20 + b, Math.min(12, w - a), Math.min(12, h - b)); } x.drawImage(t, left, y + 20, w, h); }); });
    return c.toDataURL("image/jpeg", .86);
  }
  const several = (n, most) => Array.from({ length: Math.min(n, most) }, (_, i) => Math.round(i * n / Math.min(n, most)));

  const kit = {
    /** window.drawing → { image, sheet, layout, look, found, errors } */
    async drawing() {
      await ready(); const d = window.drawing, found = {}, out = { found, errors };
      if (!d || typeof d.draw !== "function") { note("window.drawing with a draw(ctx, clip, t) function is missing"); return out; }
      const w = Math.round(+d.width), h = Math.round(+d.height), names = Object.keys(d.clips || {}); if (!(w >= 16 && h >= 16 && w <= 2048 && h <= 2048)) { note("width and height must be from 16 to 2048, not " + d.width + " × " + d.height); return out; }
      if (!names.length || names.length > 16) { note("clips must name 1 to 16 clips"); return out; }
      const paint = (clip, t) => { const c = surface(w, h), x = c.getContext("2d", { willReadFrequently: true }); try { d.draw(x, clip, t); } catch (e) { note(e); } return c; };
      const small = (c) => { const s = surface(Math.min(160, w), Math.max(1, Math.round(Math.min(160, w) * h / w))), x = s.getContext("2d", { willReadFrequently: true }); x.drawImage(c, 0, 0, s.width, s.height); return x.getImageData(0, 0, s.width, s.height); };
      const differ = (a, b) => { let n = 0; for (let i = 0; i < a.data.length; i += 4) { const o = Math.max(a.data[i + 3], b.data[i + 3]) / 255; n += (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2])) / 765 * o + Math.abs(a.data[i + 3] - b.data[i + 3]) / 255; } return n / (a.data.length / 4); };
      const clips = names.map((name) => { const c = d.clips[name] || {}, frames = Math.max(1, Math.min(32, Math.round(+c.frames) || 1)); return { name, frames, seconds: Math.max(.05, +c.seconds || 1), loop: c.loop !== false, art: Array.from({ length: frames }, (_, i) => paint(name, i / frames)) }; });
      const first = small(clips[0].art[0]), data = first.data; let covered = 0, tones = new Set(); for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 20) { covered++; tones.add(data[i] >> 4 << 8 | data[i + 1] >> 4 << 4 | data[i + 2] >> 4); } covered /= data.length / 4;
      found.painted = { ok: covered > .003 && tones.size > 1, why: Math.round(covered * 100) + "% of the picture is painted, in " + tones.size + " tones" };
      found.steady = { ok: [1, 2, 3].every(() => differ(small(paint(names[0], 0)), first) < .002), why: "the same clip and t gave two different pictures. Use no Math.random, clock or counters in draw" };
      const see = [0, w - 1].flatMap((x) => [0, h - 1].map((y) => clips[0].art[0].getContext("2d").getImageData(x, y, 1, 1).data[3])), sprite = see.every((a) => a < 20), cut = [];
      if (sprite) for (const c of clips) { const hit = c.art.findIndex((p) => { const x = p.getContext("2d"), any = (...r) => { const a = x.getImageData(...r).data; for (let i = 3; i < a.length; i += 4) if (a[i] > 60) return true; return false; }; return any(0, 0, w, 1) || any(0, h - 1, w, 1) || any(0, 0, 1, h) || any(w - 1, 0, 1, h); }); if (hit >= 0) cut.push(c.name + " frame " + (hit + 1)); }
      found.inside = { ok: !cut.length, why: "the figure is cut off at the edge in " + cut.join(", ") };
      const still = [], jump = []; for (const c of clips) if (c.frames > 1) { const s = c.art.map(small), steps = s.slice(1).map((f, i) => differ(f, s[i])), most = Math.max(...steps); if (most < .0008) still.push(c.name); else if (c.loop && differ(s[s.length - 1], s[0]) > most * 2.2 + .004) jump.push(c.name); }
      found.moves = { ok: !still.length, why: "nothing visible changes in " + still.join(", ") }; found.loops = { ok: !jump.length, why: "the last frame jumps back to the first in " + jump.join(", ") + ". Set loop: false if it plays once" };
      const cols = Math.max(...clips.map((c) => c.frames)), fit = Math.min(1, 8192 / (cols * w), 8192 / (clips.length * h)), cw = Math.floor(w * fit), ch = Math.floor(h * fit), sheet = surface(cw * cols, ch * clips.length), sx = sheet.getContext("2d"); clips.forEach((c, r) => c.art.forEach((p, i) => sx.drawImage(p, i * cw, r * ch, cw, ch)));
      const tw = Math.round(Math.min(230, 230 * w / h)), th = Math.round(tw * h / w), rows = [{ label: "the picture", tiles: [clips[0].art[0]] }], big = clips.length === 1 && clips[0].frames === 1;
      const look = big ? board(rows, Math.min(900, w), Math.round(Math.min(900, w) * h / w)) : board(clips.map((c) => ({ label: c.name + ", " + c.frames + (c.frames === 1 ? " frame" : " frames, " + c.seconds + " s"), tiles: several(c.frames, 6).map((i) => c.art[i]) })), tw, th);
      return { ...out, image: clips[0].art[0].toDataURL("image/png"), sheet: sheet.toDataURL("image/png"), look, layout: { cell: [cw, ch], clips: Object.fromEntries(clips.map((c, row) => [c.name, { row, frames: c.frames, seconds: c.seconds, ...(!c.loop && { loop: false }) }])) } };
    },
    /** window.sculpture → { model (GLB in base64), image, sheet, info, look, found, errors } */
    async sculpture(extras) {
      await ready(); const s = window.sculpture, k = window.kit3d, found = {}, out = { found, errors }; if (!s || typeof s.build !== "function") { note("window.sculpture with a build() function is missing"); return out; }
      let made, m; try { made = k.write(s.build(k.build), { clips: s.clips || {}, base: window.art?.model, extras }); m = k.model(made.bytes); await ready(); } catch (e) { note(e); return out; }
      const tall = Math.max(...m.size) || 1, at = (clip, time, loop = true) => { const w = k.pose(m, { clip, time, loop }); return m.parts.flatMap((p) => { const b = w[p.node], q = []; for (let i = 0; i < p.pos.length; i += Math.max(3, Math.floor(p.pos.length / 90) * 3)) { const [x, y, z] = p.pos.subarray(i, i + 3); q.push([0, 1, 2].map((r) => b[r] * x + b[4 + r] * y + b[8 + r] * z + b[12 + r])); } return q; }); };
      const far = (a, b) => a.reduce((n, p, i) => Math.max(n, Math.hypot(p[0] - b[i][0], p[1] - b[i][1], p[2] - b[i][2])), 0) / tall, skinned = m.parts.some((p) => p.joints), old = new Set(window.art?.model ? k.model(window.art.model).clips.map((c) => c.name) : []), mine = m.clips.filter((c) => !old.has(c.name));
      found.solid = { ok: m.triangles > 0 && m.triangles <= (old.size || window.art?.model ? 2e6 : 1e5), why: m.triangles + " triangles. Stay under 100000" };
      found.grounded = { ok: m.min[1] > -.04 * tall, why: "the lowest point is at y = " + m.min[1].toFixed(2) + ". The ground is y = 0" };
      found.parts = { ok: !made.missing.length && !made.twice.length, why: [made.missing.length && "clips move parts that do not exist: " + made.missing.join(", "), made.twice.length && "several parts are called " + made.twice.join(", ")].filter(Boolean).join("; ") };
      const rest = new Map(mine.map((c) => [c, at(c.name, 0)])), asleep = skinned ? [] : mine.filter((c) => Math.max(...[.13, .25, .5, .75, .9].map((t) => far(rest.get(c), at(c.name, t * c.seconds)))) < .004), jump = skinned ? [] : mine.filter((c) => c.loop && far(rest.get(c), at(c.name, c.seconds, false)) > .02);
      const lost = Object.keys(s.clips || {}).filter((n) => !m.clips.some((c) => c.name === n)); found.moves = { ok: !asleep.length && !lost.length, why: "nothing visible moves in " + [...asleep.map((c) => c.name), ...lost].join(", ") }; found.loops = { ok: !jump.length, why: "the end does not meet the start in " + jump.map((c) => c.name).join(", ") + ". Set loop: false if it plays once" };
      const near = photos(m, false), image = near({ w: 1024, h: 1024, turn: 35, sky: ["#dfe7f2", "#b9c3d3"] }), photo = photos(m), sides = [["front", 0], ["side", 90], ["back", 180], ["from above", 35, 50]].map(([, turn, lift]) => photo({ w: 300, h: 300, turn, lift })), rows = [{ label: "front, side, back, from above", tiles: sides }];
      for (const c of m.clips.slice(0, 7)) rows.push({ label: c.name + ", " + c.seconds.toFixed(2) + " s", tiles: [0, 1, 2, 3, 4, 5].map((i) => photo({ w: 220, h: 220, turn: 50, clip: c.name, time: c.seconds * i / (c.loop ? 6 : 5) * .999, loop: c.loop })) }); const look = board(rows, 230, 230); photo.close(); near.close();
      return { ...out, model: base64(made.bytes), image: image.toDataURL("image/png"), sheet: look, look, info: about(m) };
    },
    /** The 3D files in window.art, for a prompt: what is in them, and a picture of each. */
    async survey(names) {
      await ready(); const rows = [], models = {}; for (const name of names) { const m = window.kit3d.model(window.art[name]); await ready(); const photo = photos(m), clips = m.clips.slice(0, 4); rows.push({ label: "art." + name, tiles: [photo({ w: 300, h: 300, turn: 0 }), photo({ w: 300, h: 300, turn: 90 }), ...clips.map((c) => photo({ w: 300, h: 300, turn: 50, clip: c.name, time: c.seconds * .3 }))] }); photo.close(); models[name] = about(m); }
      return { models, look: board(rows, 230, 230), errors };
    },
  };
  const about = (m) => ({ size: m.size.map((v) => +v.toFixed(3)), floor: +m.min[1].toFixed(3), triangles: m.triangles, clips: m.clips.map((c) => ({ name: c.name, seconds: +c.seconds.toFixed(3), ...(c.loop === false && { loop: false }) })), parts: [...new Set(m.names)].slice(0, 60) });
  /** Pictures of one model. The camera stands so that every pose of every clip fits, or only the model at rest. */
  function photos(m, moving = true) {
    const v = window.kit3d.view(16, 16), lo = [...m.min], hi = [...m.max]; if (moving) for (const c of m.clips.slice(0, 7)) for (const t of [.25, .5, .75]) { const b = window.kit3d.bounds(m, { clip: c.name, time: c.seconds * t }); for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], b.min[i]); hi[i] = Math.max(hi[i], b.max[i]); } }
    const mid = lo.map((x, i) => (x + hi[i]) / 2), reach = Math.hypot(...hi.map((x, i) => x - lo[i])) / 2 || 1, b = window.kit3d.build, floor = window.kit3d.make(b.tube(reach * 1.05, reach * 1.05, reach * .02, { color: "#8792a5", rough: 1 }, { at: [0, -reach * .0105, 0], detail: 64 }));
    const photo = ({ w, h, turn = 0, lift = 14, sky = null, clip, time, loop }) => { v.canvas.width = w; v.canvas.height = h; const a = turn * Math.PI / 180, e = lift * Math.PI / 180, slope = Math.tan(15 * Math.PI / 180) * .92; let far = reach * 1.2; for (let i = 0; i < 8; i++) { const [x, y, z] = [0, 1, 2].map((k) => (i >> k & 1 ? hi : lo)[k] - mid[k]), back = x * Math.sin(a) + z * Math.cos(a), near = y * Math.sin(e) + back * Math.cos(e); far = Math.max(far, near + Math.abs(x * Math.cos(a) - z * Math.sin(a)) / slope * h / w, near + Math.abs(y * Math.cos(e) - back * Math.sin(e)) / slope); }
       v.draw({ eye: [mid[0] + far * Math.sin(a) * Math.cos(e), mid[1] + far * Math.sin(e), mid[2] + far * Math.cos(a) * Math.cos(e)], look: mid, fov: 30, near: far / 100, far: far * 4, sky, shadowSize: reach * 1.3, sun: { from: [Math.sin(a + .7) * 5, 7, Math.cos(a + .7) * 5] }, things: [{ model: m, clip, time, loop }, sky && { model: floor, at: [mid[0], m.min[1], mid[2]] }] }); const c = surface(w, h); c.getContext("2d").drawImage(v.canvas, 0, 0); return c; };
    photo.close = v.close; return photo;
  }
  window.__kit = kit;
  if (parent !== window) { // in a frame the player asks by message
    const tell = (m) => parent.postMessage(m, "*");
    addEventListener("message", async (e) => { if (e.source !== parent || !Object.hasOwn(kit, e.data?.kit)) return; try { tell({ kit: "done", value: await kit[e.data.kit](...e.data.args) }); } catch (error) { tell({ kit: "failed", message: String(error) }); } });
    tell({ kit: "ready" });
  }
}

/** The page that runs the code. three: with the 3D kit. */
const craftPage = (code, { art = {}, three = false } = {}) => `<!doctype html><meta http-equiv="Content-Security-Policy" content="${GAME_CSP}"><script>window.art=${JSON.stringify(art).replace(/</g, "\\u003c")};(${craftKit})()<\/script>${
  three ? `<script>(${stageKit})()<\/script>` : ""}<script>\n${String(code).replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--")}\n<\/script>`;

__x.craftKit = craftKit; __x.craftPage = craftPage;
});
__def("png-note.mjs", function (__x, __req) {
/** Text kept inside a PNG file, in an iTXt chunk. Programs that do not know it leave it alone or drop it. */
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const isPng = (bytes) => SIGNATURE.every((b, i) => bytes[i] === b);

let table;
function crc(bytes) {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  let c = 0xffffffff;
  for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function* chunks(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 8; at + 12 <= bytes.length;) {
    const size = view.getUint32(at), end = at + 12 + size;
    if (end > bytes.length) return;
    yield { type: String.fromCharCode(...bytes.subarray(at + 4, at + 8)), data: bytes.subarray(at + 8, at + 8 + size), at, end };
    at = end;
  }
}

/** The PNG with the note in it, in place of an older one under the same key. */
function writeNote(bytes, key, text) {
  if (!isPng(bytes)) throw new Error("Not a PNG file.");
  const enc = new TextEncoder(), body = enc.encode(key + "\0\0\0\0\0" + text), chunk = new Uint8Array(12 + body.length), view = new DataView(chunk.buffer);
  view.setUint32(0, body.length); chunk.set(enc.encode("iTXt"), 4); chunk.set(body, 8);
  view.setUint32(8 + body.length, crc(chunk.subarray(4, 8 + body.length)));
  const kept = [bytes.subarray(0, 8)];
  for (const c of chunks(bytes)) {
    if (c.type === "IEND") kept.push(chunk);
    if (!(c.type === "iTXt" && noteOf(c.data, key) !== null)) kept.push(bytes.subarray(c.at, c.end));
  }
  const out = new Uint8Array(kept.reduce((n, k) => n + k.length, 0));
  let at = 0;
  for (const k of kept) { out.set(k, at); at += k.length; }
  return out;
}

function noteOf(data, key) {
  const head = new TextEncoder().encode(key + "\0\0\0\0\0");
  return head.every((b, i) => data[i] === b) ? new TextDecoder().decode(data.subarray(head.length)) : null;
}

/** The text under this key, or null. */
function readNote(bytes, key) {
  if (!isPng(bytes)) return null;
  for (const c of chunks(bytes)) if (c.type === "iTXt") { const text = noteOf(c.data, key); if (text !== null) return text; }
  return null;
}

__x.writeNote = writeNote; __x.readNote = readNote;
});
__def("gltf-scene.mjs", function (__x, __req) {
// The editor also embeds these helpers in its standalone GLB viewer.
function ident() {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}
function mul(a, b) {
  var o = new Array(16),
    c,
    r;
  for (c = 0; c < 4; c++)
    for (r = 0; r < 4; r++)
      o[c * 4 + r] =
        a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
function trs(t, r, s) {
  var x = r[0],
    y = r[1],
    z = r[2],
    w = r[3];
  var sx = s[0],
    sy = s[1],
    sz = s[2];
  var x2 = x + x,
    y2 = y + y,
    z2 = z + z;
  var xx = x * x2,
    xy = x * y2,
    xz = x * z2,
    yy = y * y2,
    yz = y * z2,
    zz = z * z2;
  var wx = w * x2,
    wy = w * y2,
    wz = w * z2;
  return [
    (1 - (yy + zz)) * sx,
    (xy + wz) * sx,
    (xz - wy) * sx,
    0,
    (xy - wz) * sy,
    (1 - (xx + zz)) * sy,
    (yz + wx) * sy,
    0,
    (xz + wy) * sz,
    (yz - wx) * sz,
    (1 - (xx + yy)) * sz,
    0,
    t[0],
    t[1],
    t[2],
    1,
  ];
}
function xform(m, x, y, z, dir) {
  var w = dir ? 0 : 1;
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12] * w,
    m[1] * x + m[5] * y + m[9] * z + m[13] * w,
    m[2] * x + m[6] * y + m[10] * z + m[14] * w,
  ];
}
function unpackGlb(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 20 || view.getUint32(4, true) !== 2 || view.getUint32(8, true) !== bytes.length)
    throw new Error("Invalid GLB v2 header or length.");
  let json,
    bin = new Uint8Array(0);
  for (let p = 12; p < bytes.length; ) {
    if (p + 8 > bytes.length) throw new Error("Truncated GLB chunk header.");
    const length = view.getUint32(p, true),
      type = view.getUint32(p + 4, true);
    p += 8;
    if (p + length > bytes.length) throw new Error("Truncated GLB chunk.");
    const chunk = bytes.subarray(p, p + length);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
    if (type === 0x004e4942) bin = chunk;
    p += length;
  }
  return { json, bin };
}

__x.ident = ident; __x.mul = mul; __x.trs = trs; __x.xform = xform; __x.unpackGlb = unpackGlb;
});
__def("live.mjs", function (__x, __req) {
/**
 * What a step in which a model writes code tells the person who waits. Such a step takes minutes, so it
 * reports where it is, how the code grows and what a playtest sees: { stage, … } to ctx.live, and from
 * there as a "node-live" event. It only ever informs: nothing in a run depends on it.
 */
const EVERY_MS = 400, TAIL_LINES = 7, TAIL_WIDTH = 100;

/** The usual time from start to finish in seconds, from and to: measured on models that finish. The wait for a playtest is in it. */
const USUAL_SECONDS = { game: [100, 420], draw2d: [40, 150], build3d: [40, 150] };

/** The stages that a step goes through, and the part of the bar that each one fills. Repairs share the last part. */
const SPAN = { write: [0, 0.66], look: [0.66, 0.74], repair: [0.74, 0.97], again: [0.74, 0.97], change: [0, 0.66] };
/** How long a stage usually takes, as a part of the usual time of the whole step. */
const SHARE = { write: 0.7, change: 0.7, look: 0.1, repair: 0.25, again: 0.08 };

/**
 * How far the bar of a step stands, from 0 to 1, for an event that arrived `since` ms ago. It keeps
 * moving while a stage lasts, ever more slowly, and never claims to be done before the step is.
 */
function liveFraction({ stage, usual, round = 1, rounds = 1 }, since = 0) {
  let [from, to] = SPAN[stage] || [0, 0.5];
  if (stage === "repair" || stage === "again") { // each round takes half of what is left
    const width = to - from, start = from + width * (1 - 0.5 ** (round - 1)), end = from + width * (1 - 0.5 ** round);
    const middle = start + (end - start) * 0.75;
    [from, to] = round > rounds ? [to, to] : stage === "repair" ? [start, middle] : [middle, end];
  }
  const typical = (usual ? (usual[0] + usual[1]) / 2 : 200) * 1000 * (SHARE[stage] || 0.5);
  return from + (to - from) * (1 - Math.exp(-1.6 * since / typical));
}

/** @param {(info: object) => void} [send] @param {"game" | "draw2d" | "build3d"} type */
function liveReport(send, type, { signal } = {}) {
  let now = { stage: null, usual: USUAL_SECONDS[type] }, last = 0, timer = null, waiting = null;
  const out = (info) => { last = Date.now(); if (!signal?.aborted) send?.(info); };
  const flush = () => { clearTimeout(timer); timer = null; if (waiting) { const info = waiting; waiting = null; out(info); } };
  return {
    /** A new stage begins. more: { round, rounds, passed, checks }. */
    stage(stage, more = {}) { flush(); now = { usual: now.usual, stage, ...more }; out(now); },
    /** The answer so far. The thinking is only counted. At most a few times a second. */
    text({ text, reasoning }) {
      if (!send) return;
      const code = /```[a-z]*[ \t]*\r?\n([\s\S]*)$/i.exec(text)?.[1] ?? text, lines = code.split("\n");
      waiting = text ? { ...now, lines: lines.length, code: lines.filter((line) => line.trim()).slice(-TAIL_LINES).map((line) => line.slice(0, TAIL_WIDTH)).join("\n") }
        : { ...now, thinking: reasoning.split(/\s+/).length - 1 };
      const left = last + EVERY_MS - Date.now();
      if (left <= 0) flush(); else timer ??= setTimeout(flush, left);
    },
    /** A picture from a playtest, as a data: URL. */
    picture(label, src) { if (src) out({ ...now, picture: src, label }); },
    /** Nothing more follows. */
    end() { clearTimeout(timer); timer = waiting = null; },
  };
}

__x.USUAL_SECONDS = USUAL_SECONDS; __x.liveFraction = liveFraction; __x.liveReport = liveReport;
});
__def("stage-kit.mjs", function (__x, __req) {
/**
 * The 3D kit: runs inside a page that a model wrote (Game, Build 3D) and in the editor's own preview.
 * It reads GLB files with their skeletons and clips, draws them with one sun and its shadow, builds
 * new models out of simple solids, and writes them as GLB files with named, animated parts.
 *
 * It is sent to a page as text, so it can use nothing from outside this function. It sets window.kit3d.
 */
function stageKit() {
  const { PI, sin, cos, hypot, max, min, abs, floor, round, sqrt, acos } = Math;
  const RAD = PI / 180;

  /* ---- vectors and matrices, column by column as in glTF ---- */
  const unit = (v) => { const l = hypot(...v) || 1; return v.map((x) => x / l); };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  function mul(a, b) {
    const o = new Array(16);
    for (let c = 0; c < 16; c += 4) for (let r = 0; r < 4; r++) o[c + r] = a[r] * b[c] + a[4 + r] * b[c + 1] + a[8 + r] * b[c + 2] + a[12 + r] * b[c + 3];
    return o;
  }
  const at = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
  function trs([x, y, z], [a, b, c, w], [sx, sy, sz]) {
    return [(1 - 2 * (b * b + c * c)) * sx, 2 * (a * b + c * w) * sx, 2 * (a * c - b * w) * sx, 0,
      2 * (a * b - c * w) * sy, (1 - 2 * (a * a + c * c)) * sy, 2 * (b * c + a * w) * sy, 0,
      2 * (a * c + b * w) * sz, 2 * (b * c - a * w) * sz, (1 - 2 * (a * a + b * b)) * sz, 0, x, y, z, 1];
  }
  const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  /** Degrees to a quaternion: first about x, then y, then z. One number turns about y, the way a character faces. */
  function quat(turn) {
    const [x, y, z] = (typeof turn === "number" ? [0, turn, 0] : turn || [0, 0, 0]).map((d) => (+d || 0) * RAD / 2);
    return qmul([0, 0, sin(z), cos(z)], qmul([0, sin(y), 0, cos(y)], [sin(x), 0, 0, cos(x)]));
  }
  function slerp(a, b, u) {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    if (d < 0) { b = b.map((v) => -v); d = -d; }
    const t = acos(min(1, d)), [p, q] = t < 1e-4 ? [1 - u, u] : [sin((1 - u) * t) / sin(t), sin(u * t) / sin(t)];
    return unit(a.map((v, i) => p * v + q * b[i]));
  }
  const scaleOf = (s) => (typeof s === "number" ? [s, s, s] : s || [1, 1, 1]);
  function invert(m) { // affine, which every node and camera here is
    const [a, b, c, , d, e, f, , g, h, i, , x, y, z] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = 1 / (a * A + b * B + c * C || 1e-12);
    const r = [A * D, (c * h - b * i) * D, (b * f - c * e) * D, B * D, (a * i - c * g) * D, (c * d - a * f) * D, C * D, (b * g - a * h) * D, (a * e - b * d) * D];
    return [r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, -(r[0] * x + r[3] * y + r[6] * z), -(r[1] * x + r[4] * y + r[7] * z), -(r[2] * x + r[5] * y + r[8] * z), 1];
  }

  /* ---- colors: #hex in, linear light inside, as glTF wants ---- */
  const linear = (v) => (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  function rgb(color, otherwise = [1, 1, 1]) {
    if (Array.isArray(color)) return color.slice(0, 3).map((v) => linear(min(1, max(0, +v || 0))));
    let h = /^#([0-9a-f]{3,8})$/i.exec(String(color ?? "").trim())?.[1];
    if (!h) { if (color != null && color !== "") throw new Error("kit3d: a color must be #rrggbb, not " + color); return otherwise; }
    if (h.length < 6) h = [...h].map((x) => x + x).join("");
    return [0, 2, 4].map((i) => linear(parseInt(h.slice(i, i + 2), 16) / 255));
  }

  /* ---- reading a GLB ---- */
  const KINDS = { 5120: [Int8Array, 127], 5121: [Uint8Array, 255], 5122: [Int16Array, 32767], 5123: [Uint16Array, 65535], 5125: [Uint32Array, 1], 5126: [Float32Array, 1] };
  const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const bytesOf = (url) => {
    if (typeof url !== "string") return new Uint8Array(url);
    const text = atob(url.slice(url.indexOf(",") + 1)), out = new Uint8Array(text.length);
    for (let i = 0; i < out.length; i++) out[i] = text.charCodeAt(i);
    return out;
  };
  function unpack(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length < 20 || v.getUint32(0, true) !== 0x46546c67) throw new Error("kit3d: this is not a GLB file");
    let json, bin = new Uint8Array(0);
    for (let p = 12; p + 8 <= bytes.length;) {
      const size = v.getUint32(p, true), kind = v.getUint32(p + 4, true), part = bytes.subarray(p + 8, p + 8 + size);
      if (kind === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(part)); else if (kind === 0x004e4942) bin = part;
      p += 8 + size;
    }
    const needs = (json.extensionsRequired || []).filter((x) => !/^(EXT_texture_webp|KHR_materials_\w+|KHR_texture_transform|KHR_mesh_quantization)$/.test(x));
    if (needs.length) throw new Error("kit3d: this model is packed in a way the kit cannot read (" + needs.join(", ") + ")");
    return { json, bin };
  }
  function numbers({ json, bin }, index) {
    const a = json.accessors[index], [Type, full] = KINDS[a.componentType], w = WIDTHS[a.type], n = a.count * w, size = Type.BYTES_PER_ELEMENT;
    const out = a.componentType === 5125 || (!a.normalized && full > 1 && w === 1) ? new Uint32Array(n) : new Float32Array(n);
    const fill = (acc, view, count, put) => {
      const bv = json.bufferViews[view], start = (bv.byteOffset || 0) + (acc.byteOffset || 0), stride = bv.byteStride || size * put.width, dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
      const get = { 1: put.T === Int8Array ? "getInt8" : "getUint8", 2: put.T === Int16Array ? "getInt16" : "getUint16", 4: put.T === Float32Array ? "getFloat32" : "getUint32" }[put.T.BYTES_PER_ELEMENT];
      for (let i = 0; i < count; i++) for (let k = 0; k < put.width; k++) put.set(i, k, dv[get](start + i * stride + k * put.T.BYTES_PER_ELEMENT, true));
    };
    const scale = a.normalized ? 1 / full : 1;
    if (a.bufferView != null) fill(a, a.bufferView, a.count, { T: Type, width: w, set: (i, k, v) => { out[i * w + k] = v * scale; } });
    if (a.sparse) {
      const { count, indices, values } = a.sparse, where = new Uint32Array(count);
      fill(indices, indices.bufferView, count, { T: KINDS[indices.componentType][0], width: 1, set: (i, _, v) => { where[i] = v; } });
      fill(values, values.bufferView, count, { T: Type, width: w, set: (i, k, v) => { out[where[i] * w + k] = v * scale; } });
    }
    return out;
  }
  function smooth(pos, idx) { // normals for a file that has none
    const n = new Float32Array(pos.length), p = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]], f = cross(sub(p(b), p(a)), sub(p(c), p(a))); for (const v of [a, b, c]) for (let k = 0; k < 3; k++) n[v * 3 + k] += f[k]; }
    for (let i = 0; i < n.length; i += 3) { const l = hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
    return n;
  }

  const files = new Map(), drawn = new Set(); // read once, however often it is asked for; and which files a view has shown
  let sight = () => null; // for the playtest: see standing()
  /** Read a GLB (a data URL or bytes). Its shape is ready at once; pictures on it appear when they are decoded. */
  function model(source) {
    if (source && source.parts && source.nodes) return source; if (typeof source === "string" && files.has(source)) return files.get(source);
    const file = unpack(bytesOf(source)), { json } = file, read = (i) => numbers(file, i), pictures = [];
    const picture = (texture) => {
      const t = json.textures?.[texture?.index], image = json.images?.[t?.extensions?.EXT_texture_webp?.source ?? t?.source];
      if (!image) return null;
      const which = json.images.indexOf(image);
      if (pictures[which]) return pictures[which];
      const bv = json.bufferViews[image.bufferView] || {}, bits = file.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + (bv.byteLength || 0));
      let text = ""; for (let i = 0; i < bits.length; i += 8192) text += String.fromCharCode(...bits.subarray(i, i + 8192));
      const el = new Image(); el.src = image.uri?.startsWith("data:") ? image.uri : `data:${image.mimeType || "image/png"};base64,${btoa(text)}`;
      return pictures[which] = el;
    };
    const nodes = (json.nodes || []).map((n) => ({ name: n.name || "", matrix: n.matrix, t: n.translation || [0, 0, 0], r: n.rotation || [0, 0, 0, 1], s: n.scale || [1, 1, 1], parent: -1, mesh: n.mesh, skin: n.skin }));
    (json.nodes || []).forEach((n, i) => (n.children || []).forEach((c) => { nodes[c].parent = i; }));
    const order = [], visit = (i) => { order.push(i); (json.nodes[i].children || []).forEach(visit); };
    (json.scenes?.[json.scene || 0]?.nodes || nodes.map((_, i) => i).filter((i) => nodes[i].parent < 0)).forEach(visit);
    const parts = [];
    for (const i of order) for (const p of json.meshes?.[nodes[i].mesh]?.primitives || []) {
      if ((p.mode ?? 4) !== 4 || p.attributes.POSITION == null) continue;
      const pos = Float32Array.from(read(p.attributes.POSITION)), count = pos.length / 3, idx = p.indices != null ? Uint32Array.from(read(p.indices)) : Uint32Array.from({ length: count }, (_, k) => k);
      const m = json.materials?.[p.material] || {}, pbr = m.pbrMetallicRoughness || {}, map = pbr.baseColorTexture || m.extensions?.KHR_materials_pbrSpecularGlossiness?.diffuseTexture, a = p.attributes;
      let color = a.COLOR_0 != null ? read(a.COLOR_0) : null;
      if (color && json.accessors[a.COLOR_0].type === "VEC3") color = Float32Array.from({ length: count * 4 }, (_, k) => (k % 4 === 3 ? 1 : color[floor(k / 4) * 3 + k % 4]));
      parts.push({ node: i, pos, idx, nor: a.NORMAL != null ? read(a.NORMAL) : smooth(pos, idx), uv: map && a["TEXCOORD_" + (map.texCoord || 0)] != null ? read(a["TEXCOORD_" + (map.texCoord || 0)]) : null, color,
        joints: nodes[i].skin != null && a.JOINTS_0 != null ? Float32Array.from(read(a.JOINTS_0)) : null, weights: a.WEIGHTS_0 != null ? read(a.WEIGHTS_0) : null,
        look: { color: pbr.baseColorFactor || [1, 1, 1, 1], metal: pbr.metallicFactor ?? (pbr.metallicRoughnessTexture ? 0 : 1), rough: pbr.roughnessFactor ?? 1, glow: (m.emissiveFactor || [0, 0, 0]).map((v) => v * (m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1)),
          picture: picture(map), alpha: m.alphaMode || "OPAQUE", cut: m.alphaCutoff ?? .5, both: !!m.doubleSided } });
    }
    const skins = (json.skins || []).map((s) => { const inv = s.inverseBindMatrices != null ? read(s.inverseBindMatrices) : null; return { joints: s.joints, inverse: s.joints.map((_, i) => (inv ? Array.from(inv.subarray(i * 16, i * 16 + 16)) : IDENT)) }; });
    const clips = (json.animations || []).map((a, i) => {
      let seconds = 0;
      const tracks = a.channels.filter((c) => c.target.node != null && /^(translation|rotation|scale)$/.test(c.target.path)).map((c) => {
        const s = a.samplers[c.sampler], times = read(s.input), values = read(s.output), w = c.target.path === "rotation" ? 4 : 3; seconds = max(seconds, times[times.length - 1] || 0);
        return { node: c.target.node, path: c.target.path, times, w, step: s.interpolation === "STEP", values: s.interpolation === "CUBICSPLINE" ? Float32Array.from({ length: times.length * w }, (_, k) => values[(floor(k / w) * 3 + 1) * w + k % w]) : values };
      });
      return { name: a.name || "clip" + (i + 1), seconds: seconds || 1, loop: a.extras?.loop !== false, tracks };
    });
    const made = { nodes, order, parts: joined(nodes, order, parts, clips), skins, clips, json, bin: file.bin, triangles: parts.reduce((n, p) => n + p.idx.length / 3, 0), names: nodes.map((n) => n.name).filter(Boolean) };
    Object.assign(made, bounds(made)); if (typeof source === "string") { files.set(source, made); made.source = source; } return made;
  }

  /** Fewer, larger pieces to draw: everything that no clip moves on its own is laid into what carries it. */
  function joined(nodes, order, parts, clips) {
    const moves = new Set(clips.flatMap((c) => c.tracks.map((t) => t.node))), world = new Array(nodes.length).fill(IDENT), carrier = [], here = [];
    for (const i of order) { const n = nodes[i], local = n.matrix || trs(n.t, n.r, n.s); world[i] = n.parent >= 0 ? mul(world[n.parent], local) : local; carrier[i] = moves.has(i) ? i : n.parent >= 0 ? carrier[n.parent] : -1; here[i] = moves.has(i) ? IDENT : n.parent >= 0 ? mul(here[n.parent], local) : local; }
    let root = -1; const out = [], groups = new Map();
    for (const p of parts) {
      if (p.joints) { out.push(p); continue; }
      const c = carrier[p.node], { picture, ...plain } = p.look, key = [c, picture ? parts.findIndex((q) => q.look.picture === picture) : "", !!p.uv, !!p.color, JSON.stringify(plain)].join("|"), blend = p.look.alpha === "BLEND"; // see-through parts are sorted one by one
      if (!groups.has(key) || blend) { const g = []; groups.set(key, g); out.push(g); g.carrier = c; } groups.get(key).push(p);
    }
    return out.map((g) => {
      if (!Array.isArray(g)) return g; if (g.carrier < 0 && root < 0) { root = nodes.length; nodes.push({ name: "", t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], parent: -1 }); order.push(root); }
      const total = (k) => g.reduce((n, p) => n + p[k].length, 0), pos = new Float32Array(total("pos")), nor = new Float32Array(pos.length), idx = new Uint32Array(total("idx")), uv = g[0].uv && new Float32Array(total("uv")), color = g[0].color && new Float32Array(total("color")); let v = 0, f = 0;
      for (const p of g) {
        const m = here[p.node], side = [cross(m.slice(4, 7), m.slice(8, 11)), cross(m.slice(8, 11), m.slice(0, 3)), cross(m.slice(0, 3), m.slice(4, 7))], flip = dot(m.slice(0, 3), side[0]) < 0, n = p.pos.length / 3;
        for (let i = 0; i < n; i++) { const q = at(m, p.pos.subarray(i * 3, i * 3 + 3)), a = p.nor.subarray(i * 3, i * 3 + 3), e = unit([0, 1, 2].map((r) => (side[0][r] * a[0] + side[1][r] * a[1] + side[2][r] * a[2]) * (flip ? -1 : 1))); pos.set(q, (v + i) * 3); nor.set(e, (v + i) * 3); }
        if (uv) uv.set(p.uv, v * 2); if (color) color.set(p.color, v * 4); for (let i = 0; i < p.idx.length; i++) idx[f + i] = v + p.idx[flip ? i - i % 3 + [0, 2, 1][i % 3] : i]; v += n; f += p.idx.length;
      }
      return { ...g[0], node: g.carrier < 0 ? root : g.carrier, pos, nor, idx, uv, color };
    });
  }

  /** Where every node is at one moment of a clip. Two clips can be blended. */
  function pose(m, { clip, time = 0, loop: asked, from, blend = 1 } = {}) {
    const moved = (name, t) => {
      const c = name == null ? null : m.clips.find((x) => x.name === name) || null, out = new Map(); if (!c) return out; const loop = asked ?? c.loop;
      t = loop ? ((t % c.seconds) + c.seconds) % c.seconds : min(max(0, t), c.seconds);
      for (const k of c.tracks) {
        const n = k.times.length; let hi = 0; while (hi < n && k.times[hi] <= t) hi++;
        const a = max(0, hi - 1), b = min(n - 1, hi), span = k.times[b] - k.times[a], u = k.step || span <= 0 ? 0 : min(1, max(0, (t - k.times[a]) / span)), v = (i) => Array.from(k.values.subarray(i * k.w, i * k.w + k.w));
        if (!out.has(k.node)) out.set(k.node, {}); out.get(k.node)[k.path] = u === 0 ? v(a) : k.w === 4 ? slerp(v(a), v(b), u) : v(a).map((x, i) => x + u * (v(b)[i] - x));
      }
      return out;
    };
    const now = moved(clip, time), before = from && blend < 1 ? moved(from.clip, from.time || 0) : null, world = new Array(m.nodes.length).fill(IDENT);
    for (const i of m.order) {
      const n = m.nodes[i], a = now.get(i), b = before?.get(i); let local;
      if (n.matrix && !a && !b) local = n.matrix; else {
        let [t, r, s] = [a?.translation || n.t, a?.rotation || n.r, a?.scale || n.s];
        if (before) { const [t0, r0, s0] = [b?.translation || n.t, b?.rotation || n.r, b?.scale || n.s], mix = (x, y) => x.map((v, k) => v + blend * (y[k] - v)); t = mix(t0, t); s = mix(s0, s); r = slerp(r0, r, blend); }
        local = trs(t, r, s);
      }
      world[i] = n.parent >= 0 ? mul(world[n.parent], local) : local;
    }
    return world;
  }
  const bones = (m, world, skin) => m.skins[skin].joints.map((j, i) => mul(world[j], m.skins[skin].inverse[i]));
  function* points(m, world) { // every corner as it stands in this pose
    for (const p of m.parts) {
      const b = p.joints && bones(m, world, m.nodes[p.node].skin);
      for (let i = 0; i < p.pos.length / 3; i++) {
        const v = [p.pos[i * 3], p.pos[i * 3 + 1], p.pos[i * 3 + 2]];
        if (!b) { yield at(world[p.node], v); continue; }
        const o = [0, 0, 0]; for (let k = 0; k < 4; k++) { const w = p.weights[i * 4 + k]; if (w) { const q = at(b[p.joints[i * 4 + k]], v); for (let r = 0; r < 3; r++) o[r] += w * q[r]; } } yield o;
      }
    }
  }
  function bounds(m, how) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of points(m, pose(m, how))) for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; }
    return lo[0] === Infinity ? { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0] } : { min: lo, max: hi, size: sub(hi, lo) };
  }

  /* ---- drawing ---- */
  const VERTEX = `#version 300 es
precision highp float; in vec3 aPos, aNor; in vec2 aUv; in vec4 aCol, aJoint, aWeight; uniform mat4 uModel, uView, uSun; uniform bool uSkin; uniform highp sampler2D uBones; out vec3 vPos, vNor; out vec2 vUv; out vec4 vCol, vSun;
mat4 bone(float j) { int r = int(j + .5); return mat4(texelFetch(uBones, ivec2(0, r), 0), texelFetch(uBones, ivec2(1, r), 0), texelFetch(uBones, ivec2(2, r), 0), texelFetch(uBones, ivec2(3, r), 0)); }
void main() { mat4 m = uSkin ? uModel * (bone(aJoint.x) * aWeight.x + bone(aJoint.y) * aWeight.y + bone(aJoint.z) * aWeight.z + bone(aJoint.w) * aWeight.w) : uModel;
  vec4 p = m * vec4(aPos, 1.); vPos = p.xyz; vNor = transpose(inverse(mat3(m))) * aNor; vUv = aUv; vCol = aCol; vSun = uSun * p; gl_Position = uView * p; }`;
  const FRAGMENT = `#version 300 es
precision highp float; in vec3 vPos, vNor; in vec2 vUv; in vec4 vCol, vSun; out vec4 color; uniform bool uShade, uHasMap, uShadows, uShine; uniform vec4 uColor; uniform vec3 uGlow, uEye, uToSun, uSunColor, uSkyLight, uGroundLight, uFog, uTint; uniform vec2 uFogRange; uniform float uMetal, uRough, uCut, uSolid; uniform sampler2D uMap; uniform highp sampler2DShadow uShadow;
void main() { vec4 base = uColor * vCol; if (uHasMap) { vec4 t = texture(uMap, vUv); base *= vec4(pow(t.rgb, vec3(2.2)), t.a); } if (uCut > 0. && base.a < uCut) discard; if (!uShade) { color = vec4(1.); return; } if (uShine) { color = vec4(pow(base.rgb * uTint, vec3(1. / 2.2)) * mix(1., base.a, uSolid), mix(1., base.a, uSolid)); return; }
  vec3 n = normalize(vNor), v = normalize(uEye - vPos); if (!gl_FrontFacing) n = -n; vec3 l = uToSun, h = normalize(l + v); float nl = max(dot(n, l), 0.), lit = 1.;
  if (uShadows && nl > 0.) { vec3 s = vSun.xyz / vSun.w * .5 + .5; if (all(greaterThan(s, vec3(0.))) && all(lessThan(s, vec3(1.)))) { lit = 0.; float px = 1. / float(textureSize(uShadow, 0).x); for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) lit += texture(uShadow, vec3(s.xy + vec2(i, j) * px, s.z - max(.0035 * (1. - nl), .0008))); lit /= 9.; } }
  vec3 albedo = base.rgb * uTint, f0 = mix(vec3(.04), albedo, uMetal); float a = max(uRough * uRough, .02), nh = max(dot(n, h), 0.), d = nh * nh * (a * a - 1.) + 1., spec = a * a / (4. * d * d * max(max(dot(l, h), 0.) * max(dot(l, h), 0.), .1) * (a + .5));
  vec3 around = mix(uGroundLight, uSkyLight, n.y * .5 + .5), c = albedo * (1. - uMetal * .85) * (around + uSunColor * nl * lit) + f0 * (uSunColor * nl * lit * min(spec, 8.) + around * (.25 + .75 * uMetal) * (1. - uRough * .6)) + uSkyLight * .12 * pow(1. - max(dot(n, v), 0.), 3.) + uGlow;
  if (uFogRange.y > 0.) c = mix(c, uFog, smoothstep(uFogRange.x, uFogRange.y, distance(uEye, vPos)));
  c = c / (1. + max(max(c.r, max(c.g, c.b)) - .8, 0.) * .6); float alpha = mix(1., base.a, uSolid); color = vec4(pow(max(c, 0.), vec3(1. / 2.2)) * alpha, alpha); }`;
  const LIGHT = { from: [4, 7, 5], color: "#fff1dc", power: 2.2 };

  /** A flat square that faces +z, for the screens of a scene. */
  const PANE = { pos: [-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0], nor: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uv: [0, 1, 1, 1, 1, 0, 0, 0], idx: new Uint32Array([0, 1, 2, 0, 2, 3]), look: { color: [1, 1, 1, 1], glow: [0, 0, 0], metal: 0, rough: 1, alpha: "OPAQUE" } };
  /** A canvas to draw 3D scenes on. A game copies it with drawImage. */
  function view(width = 960, height = 540) {
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error("kit3d: this browser cannot draw 3D (no WebGL 2)");
    const shader = (kind, text) => { const s = gl.createShader(kind); gl.shaderSource(s, text); gl.compileShader(s); return s; };
    const program = gl.createProgram(); gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX)); gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
    ["aPos", "aNor", "aUv", "aCol", "aJoint", "aWeight"].forEach((n, i) => gl.bindAttribLocation(program, i, n)); gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("kit3d: " + (gl.getProgramInfoLog(program) || "the shader does not link"));
    const u = {}; for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) { const { name } = gl.getActiveUniform(program, i); u[name] = gl.getUniformLocation(program, name); }
    const SIDE = 1024, depth = gl.createTexture(), frame = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, depth); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SIDE, SIDE);
    for (const [k, v] of [[gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0); gl.drawBuffers([gl.NONE]); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const boneMap = gl.createTexture(), ready = new WeakMap(), maps = new WeakMap();
    function upload(part) {
      if (ready.has(part)) return ready.get(part);
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const put = (slot, data, size, otherwise) => { if (!data) { gl.disableVertexAttribArray(slot); gl.vertexAttrib4f(slot, ...otherwise); return; } gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data instanceof Float32Array ? data : Float32Array.from(data), gl.STATIC_DRAW); gl.enableVertexAttribArray(slot); gl.vertexAttribPointer(slot, size, gl.FLOAT, false, 0, 0); };
      put(0, part.pos, 3); put(1, part.nor, 3); put(2, part.uv, 2, [0, 0, 0, 0]); put(3, part.color, 4, [1, 1, 1, 1]); put(4, part.joints, 4, [0, 0, 0, 0]); put(5, part.weights, 4, [1, 0, 0, 0]);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, part.idx, gl.STATIC_DRAW); ready.set(part, vao); return vao;
    }
    function pictureOf(image) {
      if (image?.getContext) { // a canvas: its picture changes from frame to frame
        if (!image.width || !image.height) return null; const known = maps.get(image), t = known || gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
        if (!known) { for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); maps.set(image, t); } return t;
      }
      if (!image || !image.complete || !image.naturalWidth) return null;
      if (maps.has(image)) return maps.get(image);
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); maps.set(image, t); return t;
    }
    const cube = (r) => [1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -1 / (r * 4), 0, 0, 0, 0, 1];
    function camera(eye, look) { const z = unit(sub(eye, look)), x = unit(cross(abs(z[1]) > .999 ? [0, 0, 1] : [0, 1, 0], z)), y = cross(z, x); return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]; }
    let last = IDENT;
    /**
     * scene: { eye, look, fov, flat (a flat view this many units tall), sky: "#hex" | [top, bottom] | null, sun: { from, color, power }, light: "#hex" | [above, below],
     *   fog: { color, near, far }, shadows, shadowSize, screens: [{ picture, at, turn, scale, size: [w, h], tint, alpha, hide }], things: [{ model, at, turn, scale, clip, time, loop, from, blend, tint, alpha, hide }] }
     */
    function draw(scene = {}) {
      for (const thing of scene.things || []) if (thing?.model?.source && !thing.hide) drawn.add(thing.model.source);
      const eye = scene.eye || [4, 3, 6], look = scene.look || [0, 1, 0], aspect = canvas.width / canvas.height, far = scene.far || 400, near = scene.near || .05, f = 1 / Math.tan((scene.fov || 45) * RAD / 2);
      const lens = scene.flat ? [2 / (scene.flat * aspect), 0, 0, 0, 0, 2 / scene.flat, 0, 0, 0, 0, -2 / (far - near), 0, 0, 0, -(far + near) / (far - near), 1] : [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0];
      last = mul(lens, camera(eye, look)); sight = (spot, behind) => standing(scene.things || [], spot, eye, behind);
      if (window.__nanoodleQuiet?.()) return canvas; // nobody looks at this frame of a playtest
      const sun = { ...LIGHT, ...scene.sun }, toSun = unit(sun.from), reach = scene.shadowSize || max(3, min(60, hypot(...sub(eye, look)) * 1.1));
      const sunView = mul(cube(reach), camera(look.map((v, i) => v + toSun[i] * reach * 2), look)); // looks at the same spot, from the sun
      const [above, below] = Array.isArray(scene.light) ? scene.light : scene.light ? [scene.light, scene.light] : ["#a9b9d6", "#6b5d50"], shadows = scene.shadows !== false;
      const jobs = []; for (const thing of scene.things || []) {
        if (!thing || thing.hide || !thing.model) continue; const m = thing.model, place = trs(thing.at || [0, 0, 0], quat(thing.turn), scaleOf(thing.scale)), world = pose(m, thing), skins = new Map();
        for (const part of m.parts) { const skin = part.joints ? m.nodes[part.node].skin : null; if (skin != null && !skins.has(skin)) skins.set(skin, Float32Array.from(bones(m, world, skin).flat())); const clear = part.look.alpha === "BLEND" || (thing.alpha ?? 1) < 1, where = skin == null ? mul(place, world[part.node]) : place;
          jobs.push({ part, thing, where, bones: skins.get(skin), clear, away: clear ? hypot(...sub([where[12], where[13], where[14]], eye)) : 0 }); }
      }
      for (const s of scene.screens || []) if (s && !s.hide && s.picture) {
        const [w, h] = s.size || [1.6, .9], where = mul(trs(s.at || [0, 0, 0], quat(s.turn), scaleOf(s.scale)), [w, 0, 0, 0, 0, h, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]), clear = (s.alpha ?? 1) < 1;
        jobs.push({ part: PANE, thing: s, where, picture: s.picture, clear, away: clear ? hypot(...sub([where[12], where[13], where[14]], eye)) : 0 });
      }
      jobs.sort((a, b) => a.clear - b.clear || b.away - a.away); gl.useProgram(program); gl.enable(gl.DEPTH_TEST); gl.uniform1i(u.uMap, 0); gl.uniform1i(u.uShadow, 1); gl.uniform1i(u.uBones, 2); gl.uniformMatrix4fv(u.uSun, false, sunView);
      const pass = (shade) => { for (const { part, thing, where, bones: b, clear, picture } of jobs) {
        if (!shade && clear) continue; const k = part.look; gl.bindVertexArray(upload(part)); gl.uniformMatrix4fv(u.uModel, false, where); gl.uniform1i(u.uSkin, b ? 1 : 0);
        if (b) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, boneMap); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4, b.length / 16, 0, gl.RGBA, gl.FLOAT, b); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); }
        gl.activeTexture(gl.TEXTURE0); const map = pictureOf(picture || k.picture); gl.bindTexture(gl.TEXTURE_2D, map); gl.uniform1i(u.uHasMap, map ? 1 : 0); gl.uniform1i(u.uShine, picture ? 1 : 0); gl.uniform4f(u.uColor, k.color[0], k.color[1], k.color[2], k.color[3] * (thing.alpha ?? 1)); gl.uniform3fv(u.uTint, rgb(thing.tint)); gl.uniform3fv(u.uGlow, k.glow); gl.uniform1f(u.uMetal, k.metal); gl.uniform1f(u.uRough, k.rough); gl.uniform1f(u.uCut, k.alpha === "MASK" ? k.cut : 0); gl.uniform1f(u.uSolid, clear ? 1 : 0);
        if (k.both || !shade) gl.disable(gl.CULL_FACE); else { gl.enable(gl.CULL_FACE); const d = where[0] * (where[5] * where[10] - where[6] * where[9]) - where[4] * (where[1] * where[10] - where[2] * where[9]) + where[8] * (where[1] * where[6] - where[2] * where[5]); gl.frontFace(d < 0 ? gl.CW : gl.CCW); }
        if (clear) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); } gl.drawElements(gl.TRIANGLES, part.idx.length, gl.UNSIGNED_INT, 0); if (clear) { gl.disable(gl.BLEND); gl.depthMask(true); }
      } };
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null); gl.uniform1i(u.uShade, 0);
      if (shadows) { gl.bindFramebuffer(gl.FRAMEBUFFER, frame); gl.viewport(0, 0, SIDE, SIDE); gl.clear(gl.DEPTH_BUFFER_BIT); gl.uniformMatrix4fv(u.uView, false, sunView); pass(false); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
      gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (scene.sky) { const tones = [].concat(scene.sky), rows = 48; gl.enable(gl.SCISSOR_TEST); for (let i = 0; i < rows; i++) { const y0 = floor(i * canvas.height / rows), y1 = floor((i + 1) * canvas.height / rows), a = rgb(tones[tones.length - 1]), b = rgb(tones[0]), t = i / (rows - 1), c = a.map((v, k) => (v + (b[k] - v) * t) ** (1 / 2.2)); gl.scissor(0, y0, canvas.width, y1 - y0); gl.clearColor(...c, 1); gl.clear(gl.COLOR_BUFFER_BIT); } gl.disable(gl.SCISSOR_TEST); }
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, depth); gl.uniform1i(u.uShade, 1); gl.uniform1i(u.uShadows, shadows ? 1 : 0); gl.uniformMatrix4fv(u.uView, false, last); gl.uniform3fv(u.uEye, eye); gl.uniform3fv(u.uToSun, toSun); gl.uniform3fv(u.uSunColor, rgb(sun.color).map((v) => v * sun.power)); gl.uniform3fv(u.uSkyLight, rgb(above)); gl.uniform3fv(u.uGroundLight, rgb(below).map((v) => v * .8));
      gl.uniform3fv(u.uFog, rgb(scene.fog?.color)); gl.uniform2f(u.uFogRange, scene.fog?.near ?? 0, scene.fog ? scene.fog.far ?? 60 : 0); pass(true); gl.bindVertexArray(null); return canvas;
    }
    /** Where a point of the world is on the canvas: [x, y, true when it is in front of the camera]. */
    const project = ([x, y, z]) => { const w = last[3] * x + last[7] * y + last[11] * z + last[15], p = at(last, [x, y, z]); return [(p[0] / w * .5 + .5) * canvas.width, (.5 - p[1] / w * .5) * canvas.height, w > 0]; };
    /** Can the hero be seen? Looks for the thing that stands at this point of the world → null when nothing does, "outside" the picture, "behind" something, or "". */
    function standing(things, spot, eye, behind) {
      const there = things.filter((t) => t?.model && !t.hide && t.at && hypot(t.at[0] - spot[0], t.at[2] - spot[2]) < .05), hero = there.find((t) => t.model.source) || there.sort((a, b) => hypot(...(a.model.size || [0])) - hypot(...(b.model.size || [0])))[0]; if (!hero) return null;
      const tall = (hero.model.size?.[1] || 0) * scaleOf(hero.scale)[1], [middle, head] = [.5, .85].map((up) => [hero.at[0], (hero.at[1] || 0) + tall * up, hero.at[2]]), [x, y, front] = project(middle);
      if (!(front && x >= 0 && y >= 0 && x <= canvas.width && y <= canvas.height)) return "outside";
      const others = behind ? things.filter((t) => t?.model && t !== hero && !t.hide && (t.alpha ?? 1) > .6) : []; return behind && covered(others, eye, middle) && covered(others, eye, head) ? "behind" : "";
    }
    /** Is there a surface between two points? Characters with a skin and see-through parts do not count. */
    const covered = (things, from, to) => things.some((thing) => {
      const m = thing.model, place = trs(thing.at || [0, 0, 0], quat(thing.turn), scaleOf(thing.scale)), world = pose(m, thing);
      return m.parts.some((part) => {
        if (part.joints || part.look.alpha === "BLEND") return false; const { pos, idx } = part;
        if (!part.box) { const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < pos.length; i++) { const k = i % 3; low[k] = min(low[k], pos[i]); high[k] = max(high[k], pos[i]); } part.box = [low, high]; }
        // The line in the part's own space, where its corners need no turning.
        const w = mul(place, world[part.node]), c = [0, 4, 8].map((k) => [w[k], w[k + 1], w[k + 2]]), n = [cross(c[1], c[2]), cross(c[2], c[0]), cross(c[0], c[1])], size = dot(c[0], n[0]); if (!size) return false;
        const back = (p) => n.map((v) => dot(v, sub(p, [w[12], w[13], w[14]])) / size), o = back(from), d = sub(back(to), o); let near = 0, far = 1;
        for (let k = 0; k < 3; k++) { if (abs(d[k]) < 1e-9) { if (o[k] < part.box[0][k] || o[k] > part.box[1][k]) return false; continue; } const a = (part.box[0][k] - o[k]) / d[k], b = (part.box[1][k] - o[k]) / d[k]; near = max(near, min(a, b)); far = min(far, max(a, b)); if (near > far) return false; }
        for (let i = 0; i < idx.length; i += 3) {
          const a = idx[i] * 3, b = idx[i + 1] * 3, e = idx[i + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[e] - pos[a], vy = pos[e + 1] - pos[a + 1], vz = pos[e + 2] - pos[a + 2];
          const px = d[1] * vz - d[2] * vy, py = d[2] * vx - d[0] * vz, pz = d[0] * vy - d[1] * vx, det = ux * px + uy * py + uz * pz; if (part.look.both ? !det : det <= 0) continue; // the back of a surface is not drawn
          const sx = o[0] - pos[a], sy = o[1] - pos[a + 1], sz = o[2] - pos[a + 2], g = (sx * px + sy * py + sz * pz) / det; if (g < 0 || g > 1) continue;
          const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux, h = (d[0] * qx + d[1] * qy + d[2] * qz) / det; if (h < 0 || g + h > 1) continue;
          const t = (vx * qx + vy * qy + vz * qz) / det; if (t > .001 && t < .97) return true;
        }
        return false;
      });
    });
    return { canvas, draw, project, close() { gl.getExtension("WEBGL_lose_context")?.loseContext(); } };
  }

  /* ---- building ---- */
  const turned = (idx, flip) => idx.map((_, i) => idx[flip(i / 3 | 0) ? i - i % 3 + [0, 2, 1][i % 3] : i]);
  /** Six times the volume inside these triangles. Below zero when they face inward. */
  const inside = (pos, idx, tris) => tris.reduce((sum, t) => { const [a, b, c] = [0, 1, 2].map((k) => { const v = idx[t * 3 + k] * 3; return [pos[v], pos[v + 1], pos[v + 2]]; }); return sum + dot(a, cross(b, c)); }, 0);
  const solid = (geo, mat, how = {}) => { const { pos, idx } = geo, out = inside(pos, idx, Array.from({ length: idx.length / 3 }, (_, i) => i)) >= 0; return { ...how, geo: out ? geo : { ...geo, idx: turned(idx, () => true) }, mat: mat || {}, kids: [] }; };
  /** Triangles written by hand often face both ways. Neighbours are turned alike, closed shapes outward. → open: some edge has no neighbour */
  function sorted(pos, idx) {
    const ids = new Map(), corner = Array.from(idx, (v) => { const k = [0, 1, 2].map((i) => round(pos[v * 3 + i] * 1e4)).join(); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); }), edges = new Map(), n = idx.length / 3, flip = new Uint8Array(n), seen = new Uint8Array(n); let open = false;
    const sides = (t) => [0, 1, 2].map((k) => { const a = corner[t * 3 + k], b = corner[t * 3 + (k + 1) % 3]; return [a < b ? a + "|" + b : b + "|" + a, a < b]; });
    for (let t = 0; t < n; t++) for (const [e, way] of sides(t)) { if (!edges.has(e)) edges.set(e, []); edges.get(e).push([t, way]); }
    for (let first = 0; first < n; first++) {
      if (seen[first]) continue; const piece = [first]; seen[first] = 1; let closed = true;
      for (let i = 0; i < piece.length; i++) for (const [e, way] of sides(piece[i])) { const pair = edges.get(e); if (pair.length !== 2) { closed = false; continue; } const [t, other] = pair[0][0] === piece[i] ? pair[1] : pair[0]; if (!seen[t]) { seen[t] = 1; flip[t] = +((way === other) !== !!flip[piece[i]]); piece.push(t); } }
      if (!closed) open = true; const wrong = closed ? inside(pos, turned(idx, (t) => flip[t]), piece) < 0 : piece.reduce((sum, t) => sum + flip[t], 0) * 2 > piece.length; if (wrong) for (const t of piece) flip[t] ^= 1;
    }
    return { idx: turned(idx, (t) => flip[t]), open };
  }
  /** A grid of rows × cols points, joined into a skin. */
  function sheet(rows, cols, point, wrap) {
    const pos = [], idx = [], w = wrap ? cols : cols - 1;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) pos.push(...point(r, c));
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < w; c++) { const a = r * cols + c, b = r * cols + (c + 1) % cols, d = a + cols, e = b + cols; idx.push(a, d, b, b, d, e); }
    return { pos, idx };
  }
  const join = (...all) => { const pos = [], idx = []; for (const g of all) { const n = pos.length / 3; for (const v of g.pos) pos.push(v); for (const i of g.idx) idx.push(i + n); } return { pos, idx }; };
  function flatEnd(ring, up) { // a lid over a ring of points
    const mid = [0, 1, 2].map((k) => ring.reduce((n, p) => n + p[k], 0) / ring.length), pos = [...mid, ...ring.flat()], idx = [];
    for (let i = 0; i < ring.length; i++) { const a = 1 + i, b = 1 + (i + 1) % ring.length; idx.push(0, ...(up ? [b, a] : [a, b])); } return { pos, idx };
  }
  function lathed(profile, sides) {
    const ring = (r, y) => Array.from({ length: sides }, (_, i) => [r * cos(i / sides * 2 * PI), y, r * sin(i / sides * 2 * PI)]), all = [sheet(profile.length, sides, (r, c) => ring(...profile[r])[c], true)];
    const [r0, y0] = profile[0], [r1, y1] = profile[profile.length - 1]; if (r0 > 1e-6) all.push(flatEnd(ring(r0, y0), false)); if (r1 > 1e-6) all.push(flatEnd(ring(r1, y1), true));
    return join(...all);
  }
  function ears(points) { // cuts a flat outline into triangles
    const left = points.map((_, i) => i), out = [], area = points.reduce((n, p, i) => { const q = points[(i + 1) % points.length]; return n + p[0] * q[1] - q[0] * p[1]; }, 0); if (area < 0) left.reverse();
    const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (let guard = 0; left.length > 3 && guard < 9999; guard++) { let cut = false;
      for (let i = 0; i < left.length; i++) { const [ia, ib, ic] = [left[(i + left.length - 1) % left.length], left[i], left[(i + 1) % left.length]], [a, b, c] = [points[ia], points[ib], points[ic]]; if (turn(a, b, c) <= 1e-12) continue;
        if (left.some((j) => j !== ia && j !== ib && j !== ic && turn(a, b, points[j]) >= 0 && turn(b, c, points[j]) >= 0 && turn(c, a, points[j]) >= 0)) continue; out.push(ia, ib, ic); left.splice(i, 1); cut = true; break; }
      if (!cut) break; }
    if (left.length === 3) out.push(...left); return { tris: out, order: area < 0 ? points.map((_, i) => points.length - 1 - i) : points.map((_, i) => i) };
  }
  const build = {
    /** Parts that move together. how: { name, at, turn (degrees), scale }. */
    group: (how, ...kids) => ({ ...(how || {}), kids: kids.flat(9).filter(Boolean) }),
    /** A box, its edges rounded by `round`. */
    box([w, h, d], mat, how = {}) {
      const r = min(how.round ?? min(w, h, d) * .08, min(w, h, d) / 2), half = [w / 2 - r, h / 2 - r, d / 2 - r], faces = [];
      // Along each side of a face: which end, and how far the surface has bent toward the next face there.
      const line = r > 0 ? [[-1, 1], [-1, .5], [-1, 0], [1, 0], [1, .5], [1, 1]] : [[-1, 0], [1, 0]], n = line.length;
      for (const [a, b, c] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) for (const s of [1, -1]) faces.push(sheet(n, n, (i, j) => {
        const [su, u] = line[i], [sv, v] = line[s > 0 ? j : n - 1 - j], p = [0, 0, 0], way = [0, 0, 0]; way[a] = s; way[b] = su * u; way[c] = sv * v;
        const e = unit(way); p[a] = s * half[a] + e[a] * r; p[b] = su * half[b] + e[b] * r; p[c] = sv * half[c] + e[c] * r; return p;
      }));
      return solid({ ...join(...faces), crease: r > 0 ? 50 : 20 }, mat, how);
    },
    /** A ball, or an egg with three radii. */
    ball(r, mat, how = {}) { const [x, y, z] = scaleOf(r), n = how.detail || 20; return solid({ ...sheet(floor(n * .7) + 1, n, (i, j) => { const a = i / floor(n * .7) * PI, b = j / n * 2 * PI; return [x * sin(a) * cos(b), -y * cos(a), z * sin(a) * sin(b)]; }, true), crease: 180 }, mat, how); },
    /** A round post along y, centred: top radius, bottom radius, height. A radius of 0 makes a cone, `round: true` a capsule. */
    tube(top, bottom, height, mat, how = {}) {
      const n = how.detail || 20, h = height / 2, cap = (r, y, s) => Array.from({ length: 6 }, (_, i) => { const a = i / 5 * PI / 2; return s < 0 ? [r * sin(a), y - r * cos(a)] : [r * cos(a), y + r * sin(a)]; });
      return solid({ ...lathed(how.round === true ? [...cap(bottom, -h, -1), ...cap(top, h, 1)] : [[bottom, -h], [top, h]], n), crease: 50 }, mat, how);
    },
    /** An outline [[radius, y], …] from bottom to top, turned about the y axis: vases, wheels, hats, tree trunks. */
    lathe: (profile, mat, how = {}) => solid({ ...lathed(profile, how.detail || 28), crease: how.crease ?? 40 }, mat, how),
    /** A flat outline [[x, y], …] with thickness: stars, wings, signs, roofs. */
    extrude(outline, depth, mat, how = {}) {
      const { tris, order } = ears(outline), z = depth / 2, n = outline.length, face = (s) => ({ pos: outline.flatMap(([x, y]) => [x, y, s * z]), idx: s > 0 ? tris : tris.map((_, i) => tris[i - i % 3 + [0, 2, 1][i % 3]]) }), side = { pos: [], idx: [] };
      for (let i = 0; i < n; i++) { const [a, b] = [outline[order[i]], outline[order[(i + 1) % n]]], k = side.pos.length / 3; side.pos.push(...a, -z, ...b, -z, ...b, z, ...a, z); side.idx.push(k, k + 1, k + 2, k, k + 2, k + 3); }
      return solid({ ...join(face(1), face(-1), side), crease: how.crease ?? 30 }, mat, how);
    },
    /** A hose along points [[x, y, z], …]. radius: one number, or one for each point. Tails, branches, arms, cables. */
    pipe(path, radius, mat, how = {}) {
      const steps = max(2, (path.length - 1) * 6 + 1), sides = how.detail || 12, spot = (t) => { const f = t * (path.length - 1), i = min(path.length - 2, floor(f)), v = f - i, g = (k) => path[max(0, min(path.length - 1, k))]; return [0, 1, 2].map((k) => { const [a, b, c, d] = [g(i - 1)[k], g(i)[k], g(i + 1)[k], g(i + 2)[k]]; return .5 * (2 * b + (c - a) * v + (2 * a - 5 * b + 4 * c - d) * v * v + (3 * b - a - 3 * c + d) * v * v * v); }); };
      const wide = (t) => { if (!Array.isArray(radius)) return radius; const f = t * (radius.length - 1), i = min(radius.length - 2, floor(f)); return radius[i] + (radius[i + 1] - radius[i]) * (f - i); }, rings = []; let side = null;
      for (let i = 0; i < steps; i++) { const t = i / (steps - 1), p = spot(t), way = unit(sub(spot(min(1, t + .01)), spot(max(0, t - .01)))); side = unit(cross(side ? cross(way, side) : abs(way[1]) > .9 ? [1, 0, 0] : [0, 1, 0], way)); const up = cross(way, side), r = wide(t); rings.push(Array.from({ length: sides }, (_, j) => { const a = j / sides * 2 * PI; return [0, 1, 2].map((k) => p[k] + r * (cos(a) * side[k] + sin(a) * up[k])); })); }
      return solid({ ...join(sheet(steps, sides, (r, c) => rings[r][sides - 1 - c], true), flatEnd(rings[0].slice().reverse(), false), flatEnd(rings[steps - 1].slice().reverse(), true)), crease: 60 }, mat, how);
    },
    /** A ring lying flat: outer radius to the middle of the hose, and the hose's own radius. */
    ring(r, hose, mat, how = {}) { const n = how.detail || 28, k = 12; return solid({ ...sheet(k + 1, n, (i, j) => { const a = i / k * 2 * PI, b = j / n * 2 * PI, d = r + hose * cos(a); return [d * cos(b), hose * sin(a), d * sin(b)]; }, true), crease: 180 }, mat, how); },
    /** Your own triangles: { pos: [x, y, z, …], idx: [a, b, c, …], colors?: ["#hex" for each point] }. */
    mesh(data, mat, how = {}) {
      const pos = [...data.pos].flat(), count = pos.length / 3, { idx, open } = sorted(pos, data.idx ? [...data.idx].flat() : Array.from({ length: count }, (_, i) => i)); if (count % 1 || idx.length % 3 || idx.some((i) => !(i >= 0 && i < count))) throw new Error("kit3d: a mesh needs three numbers for each point, and three points that exist for each triangle");
      return { ...how, geo: { pos, idx, colors: data.colors, crease: how.crease ?? 40 }, mat: { ...mat, both: mat?.both ?? open }, kids: [] };
    },
    /** The wired model, to stand among new parts. */
    base: (how = {}) => ({ ...how, base: true, kids: [] }),
  };
  /** Gives every corner its normal. Faces that meet at more than `crease` degrees keep a hard edge. */
  function finish({ pos, idx, colors, crease }) {
    const face = [], spots = new Map(), id = (i) => [0, 1, 2].map((k) => round(pos[i * 3 + k] * 1e4)).join(), p = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], use = [];
    for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]], n = cross(sub(p(b), p(a)), sub(p(c), p(a))); if (!(hypot(...n) > 1e-14)) continue; face.push(n); const f = face.length - 1; use.push([a, b, c]); for (const v of [a, b, c]) { const k = id(v); if (!spots.has(k)) spots.set(k, []); spots.get(k).push(f); } }
    const edge = cos(min(179.9, crease ?? 40) * RAD), out = { pos: [], nor: [], idx: [], colors: colors ? [] : null }, seen = new Map(), units = face.map(unit);
    use.forEach((tri, f) => { for (const v of tri) { const n = [0, 0, 0]; for (const g of new Set(spots.get(id(v)))) if (dot(units[f], units[g]) >= edge) for (let k = 0; k < 3; k++) n[k] += face[g][k]; const e = unit(n), key = id(v) + "|" + e.map((x) => round(x * 200)).join() + (colors ? "|" + colors[v] : ""); let at = seen.get(key); if (at === undefined) { at = out.pos.length / 3; seen.set(key, at); out.pos.push(...p(v)); out.nor.push(...e); if (colors) out.colors.push(...rgb(colors[v]), 1); } out.idx.push(at); } });
    return out;
  }

  /**
   * Write a model as a GLB file. root is a group or a solid. clips: { walk: { seconds, move: { partName: keys or a function } } }.
   * keys: { turn: [[when, [x, y, z]], …], at: …, scale: … }, `when` from 0 to 1. A function gets `when` and returns { turn, at, scale }.
   * Everything a clip says is added to how the part stands at rest. Scale is multiplied.
   */
  function write(root, { clips = {}, base = null, extras } = {}) {
    if (!root || typeof root !== "object") throw new Error("kit3d: there is no model. Return { root: group(…), clips: { … } }");
    const old = base && model(base), json = old ? JSON.parse(JSON.stringify(old.json)) : { asset: { version: "2.0" } }, chunks = old ? [old.bin.slice(0, old.json.buffers?.[0]?.byteLength ?? old.bin.length)] : []; let size = 0; const looks = new Map();
    for (const k of ["nodes", "meshes", "materials", "accessors", "bufferViews", "animations"]) json[k] ??= [];
    const pad = () => { const n = (4 - size % 4) % 4; if (n) { chunks.push(new Uint8Array(n)); size += n; } }; if (old) { size = chunks[0].length; pad(); }
    json.asset = { ...json.asset, generator: "nanoodle", ...(extras && { extras: { ...json.asset.extras, ...extras } }) };
    const store = (data, type, kind, target, span) => { const bits = new Uint8Array(data.buffer, data.byteOffset, data.byteLength); pad(); json.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: bits.length, ...(target && { target }) }); chunks.push(bits); size += bits.length; json.accessors.push({ bufferView: json.bufferViews.length - 1, componentType: kind, count: data.length / WIDTHS[type], type, ...span }); return json.accessors.length - 1; };
    const material = (m) => {
      const key = JSON.stringify(m); if (looks.has(key)) return looks.get(key); const glow = m.glow ? rgb(m.glow) : [0, 0, 0], alpha = m.alpha ?? 1;
      json.materials.push({ name: m.name || "look" + (json.materials.length + 1), pbrMetallicRoughness: { baseColorFactor: [...rgb(m.color, [.6, .6, .6]), alpha], metallicFactor: m.metal ?? 0, roughnessFactor: m.rough ?? .75 }, emissiveFactor: glow, ...(alpha < 1 && { alphaMode: "BLEND" }), ...(m.both && { doubleSided: true }) }); looks.set(key, json.materials.length - 1); return json.materials.length - 1;
    };
    const rest = new Map(), twice = new Set(); if (old) old.nodes.forEach((n, i) => n.name && rest.set(n.name, { node: i, t: n.t, r: n.r, s: n.s, fixed: !!n.matrix }));
    let count = 0, carried = null;
    function add(part, depth = 0) {
      if (Array.isArray(part)) part = build.group({}, part); if (!part || typeof part !== "object" || (!part.kids && !part.geo)) throw new Error("kit3d: a part must come from group, box, ball, tube, lathe, extrude, pipe, ring, mesh or base");
      if (depth > 40 || ++count > 4000) throw new Error("kit3d: the model has too many parts (more than 4000) or contains itself");
      const node = json.nodes.length, t = (part.at || [0, 0, 0]).map(Number), r = quat(part.turn), s = scaleOf(part.scale).map(Number); if (![...t, ...r, ...s].every(Number.isFinite)) throw new Error("kit3d: part " + (part.name || node) + " has a place, turn or scale that is not a number");
      json.nodes.push({ ...(part.name && { name: String(part.name) }), translation: t, rotation: r, scale: s });
      if (part.name) { if (rest.has(part.name)) twice.add(part.name); rest.set(String(part.name), { node, t, r, s }); }
      let holder = null;
      if (part.on) { // stands where it says in the wired model at rest, and then follows that part
        const to = old ? old.nodes.findIndex((n) => n.name === part.on) : -1; if (to < 0) throw new Error("kit3d: the wired model has no part called " + part.on);
        if (!depth) throw new Error("kit3d: put a part with `on` inside the group that also holds base()"); carried ??= pose(old); holder = json.nodes.push({ matrix: invert(carried[to]), children: [node] }) - 1; (json.nodes[to].children ??= []).push(holder);
      }
      if (part.geo) {
        const g = finish(part.geo); if (!g.idx.length) throw new Error("kit3d: part " + (part.name || node) + " has no surface"); if (!g.pos.every(Number.isFinite)) throw new Error("kit3d: part " + (part.name || node) + " has a corner that is not a number");
        const lo = [0, 1, 2].map((k) => g.pos.reduce((m, v, i) => (i % 3 === k ? min(m, v) : m), Infinity)), hi = [0, 1, 2].map((k) => g.pos.reduce((m, v, i) => (i % 3 === k ? max(m, v) : m), -Infinity)), f = Float32Array.from(g.pos); // the file holds 32-bit numbers, and so must the span
        json.meshes.push({ ...(part.name && { name: String(part.name) }), primitives: [{ attributes: { POSITION: store(f, "VEC3", 5126, 34962, { min: lo.map(Math.fround), max: hi.map(Math.fround) }), NORMAL: store(Float32Array.from(g.nor), "VEC3", 5126, 34962), ...(g.colors && { COLOR_0: store(Float32Array.from(g.colors), "VEC4", 5126, 34962) }) }, indices: store(Uint32Array.from(g.idx), "SCALAR", 5125, 34963), material: material(part.mat || {}) }] });
        json.nodes[node].mesh = json.meshes.length - 1;
      }
      const kids = (part.kids || []).map((k) => add(k, depth + 1)).filter((k) => k !== null); if (part.base) { if (!old) throw new Error("kit3d: base() needs a model wired into the step"); kids.push(...(old.json.scenes?.[old.json.scene || 0]?.nodes || [])); } if (kids.length) json.nodes[node].children = kids; return holder === null ? node : null;
    }
    json.scenes = [{ nodes: [add(root)] }]; json.scene = 0;
    const missing = new Set();
    for (const [name, clip] of Object.entries(clips || {})) {
      const seconds = max(.05, +clip?.seconds || 1), n = max(2, min(240, round(seconds * 24) + 1)), animation = { name, ...(clip?.loop === false && { extras: { loop: false } }), samplers: [], channels: [] }, times = Float32Array.from({ length: n }, (_, i) => i / (n - 1) * seconds); let input;
      for (const [part, keys] of Object.entries(clip?.move || {})) {
        const from = rest.get(part); if (!from) { missing.add(part); continue; } if (from.fixed) throw new Error("kit3d: " + part + " in the wired model cannot move on its own. Move a group around base() instead");
        const soft = (list, u, zero) => { // through the keys in a smooth line, and around the end when the clip closes
          if (!list?.length) return zero; const k = list.map(([w, v]) => [min(1, max(0, +w)), typeof v === "number" ? [v, v, v] : v.map(Number)]).sort((a, b) => a[0] - b[0]), m = k.length; if (m === 1) return k[0][1]; let i = 0; while (i < m - 2 && u >= k[i + 1][0]) i++;
          const closed = k[0][1].every((v, j) => abs(v - k[m - 1][1][j]) < 1e-6), get = (j) => (j < 0 ? (closed ? k[m - 2] : k[0]) : j >= m ? (closed ? k[1] : k[m - 1]) : k[j])[1], [a, b] = [k[i], k[i + 1]], v = min(1, max(0, (u - a[0]) / (b[0] - a[0] || 1))); return a[1].map((_, j) => { const [p, q, r, s] = [get(i - 1)[j], a[1][j], b[1][j], get(i + 2)[j]], x = .5 * (2 * q + (r - p) * v + (2 * p - 5 * q + 4 * r - s) * v * v + (3 * q - p - 3 * r + s) * v * v * v), slack = abs(r - q) * .15; return min(max(q, r) + slack, max(min(q, r) - slack, x)); }); };
        const poses = Array.from(times, (_, i) => { const u = i / (n - 1), p = typeof keys === "function" ? keys(u) || {} : { turn: keys.turn && soft(keys.turn, u, [0, 0, 0]), at: keys.at && soft(keys.at, u, [0, 0, 0]), scale: keys.scale && soft(keys.scale, u, [1, 1, 1]) }; return p; });
        const track = (path, type, used, value) => { if (!poses.some(used)) return; const data = Float32Array.from(poses.flatMap(value)); if (!data.every(Number.isFinite)) throw new Error("kit3d: clip " + name + " moves " + part + " by something that is not a number"); input ??= store(times, "SCALAR", 5126, 0, { min: [0], max: [times[n - 1]] }); animation.samplers.push({ input, output: store(data, type, 5126), interpolation: "LINEAR" }); animation.channels.push({ sampler: animation.samplers.length - 1, target: { node: from.node, path } }); };
        track("rotation", "VEC4", (p) => p.turn != null, (p) => qmul(from.r, quat(p.turn))); track("translation", "VEC3", (p) => p.at != null, (p) => from.t.map((v, k) => v + (+(p.at || [0, 0, 0])[k] || 0))); track("scale", "VEC3", (p) => p.scale != null, (p) => scaleOf(p.scale ?? 1).map((v, k) => v * from.s[k]));
      }
      if (animation.channels.length) { json.animations = json.animations.filter((a) => a.name !== name); json.animations.push(animation); }
    }
    pad(); json.buffers = [{ byteLength: size }]; for (const k of ["meshes", "materials", "accessors", "bufferViews", "animations"]) if (!json[k].length) delete json[k];
    const text = new TextEncoder().encode(JSON.stringify(json)), head = text.length + (4 - text.length % 4) % 4, out = new Uint8Array(28 + head + size), v = new DataView(out.buffer);
    [0x46546c67, 2, out.length, head, 0x4e4f534a].forEach((n, i) => v.setUint32(i * 4, n, true)); out.fill(32, 20, 20 + head); out.set(text, 20); v.setUint32(20 + head, size, true); v.setUint32(24 + head, 0x004e4942, true); let p = 28 + head; for (const c of chunks) { out.set(c, p); p += c.length; }
    return { bytes: out, missing: [...missing], twice: [...twice] };
  }

  window.kit3d = {
    build, model, view, bounds, pose, write, drawn, sight: (spot, behind) => sight(spot, behind),
    /** A model made in the page, ready to draw: make(root, clips). */
    make: (root, clips) => { const { bytes, missing } = write(root, { clips }); if (missing.length) throw new Error("kit3d: a clip moves parts that do not exist: " + missing.join(", ")); return model(bytes); },
  };
}

/** What kit3d.build offers. The Game step shows it as well. */
const SOLIDS = `Sizes are in metres. y is up, the ground is y = 0, and a figure faces +z. Turns are degrees [x, y, z]; one number turns about y.
  Two surfaces at the same height flicker: let water, a path or a carpet end at least 0.02 above what it lies on.
  group({ name, at: [x, y, z], turn, scale }, ...parts)      parts that move together, turning about \`at\`: put a leg's group at the hip
  box([w, h, d], look, how)      how = { name, at, turn, scale }, and round: how far the edges are rounded
  ball(radius or [rx, ry, rz], look, how)
  tube(topRadius, bottomRadius, height, look, how)      centred, along y. Radius 0 makes a cone, how.round: true a capsule
  lathe([[radius, y], ...], look, how)      an outline from bottom to top, turned about y
  extrude([[x, y], ...], depth, look, how)      a flat outline with thickness along z
  pipe([[x, y, z], ...], radius or [r, r, ...], look, how)      a smooth hose through the points
  ring(radius, hoseRadius, look, how)      lies flat
  mesh({ pos: [x, y, z, ...], idx: [a, b, c, ...], colors: ["#hex" for each point] }, look, how)
  look = { color: "#rrggbb", rough: 0..1, metal: 0..1, glow: "#rrggbb", alpha: 0..1 }`;
/** How a clip is written. */
const CLIPS = `clips = { walk: { seconds: 1, move: { partName: { turn: [[0, [30, 0, 0]], [0.5, [-30, 0, 0]], [1, [30, 0, 0]]], at: [[when, [x, y, z]], ...], scale: [[when, 1.1], ...] } } } }
  \`when\` runs from 0 to 1. The motion is smooth through the keys, is added to how the part stands at rest, and scale is multiplied.
  Instead of keys a part can have a function: (when) => ({ turn, at, scale }). A clip repeats, so its end must meet its start. Set loop: false on a clip that plays once.`;

__x.stageKit = stageKit; __x.SOLIDS = SOLIDS; __x.CLIPS = CLIPS;
});
__def("sprite-slices.mjs", function (__x, __req) {
const { NanoodleError } = __req("errors.mjs");

const CHARACTER_SLICE_DEFAULTS = { resolution: 128, slices: 80, palette: 0, outline: true };

// A clip uses one world-space grid across its poses so feet, scale and root
// motion stay aligned. Only the bounds need to be retained between poses.
function expandModelBounds(model, bounds = {
  min: [Infinity, Infinity, Infinity],
  max: [-Infinity, -Infinity, -Infinity],
}) {
  const { min, max } = bounds;
  function grow(x, y, z) {
    min[0] = Math.min(min[0], x);
    min[1] = Math.min(min[1], y);
    min[2] = Math.min(min[2], z);
    max[0] = Math.max(max[0], x);
    max[1] = Math.max(max[1], y);
    max[2] = Math.max(max[2], z);
  }
  for (const m of model.meshes || []) {
    const p = m.positions;
    for (let i = 0; i < p.length; i += 3) grow(p[i], p[i + 1], p[i + 2]);
  }
  for (const s of model.splats || []) {
    const [x, y, z] = s.center,
      [a, b, c] = s.extent;
    grow(x - a, y - b, z - c);
    grow(x + a, y + b, z + c);
  }
  return bounds;
}

// Grid coordinates are (column, row, layer). Each square tile has the same
// world-to-pixel scale in both directions; layer thickness is recorded separately.
function gridFor({ min, max }, axis, size, layers) {
  const axes = { x: [1, 2, 0, -1], y: [0, 2, 1, 1], z: [0, 1, 2, -1] }[axis];
  if (!axes) throw new NanoodleError("Up axis must be auto, x, y or z.", { code: "invalid-setting" });
  const [u, v, h, sign] = axes;
  const span = Math.max(...min.map((n, i) => max[i] - n));
  if (!(span > 0) || !Number.isFinite(span)) throw new Error("Model bounds have no usable extent.");
  const unit = span / (size - 2),
    step = span / layers,
    cu = (max[u] + min[u]) / 2,
    cv = (max[v] + min[v]) / 2;
  return {
    size,
    layers,
    unit,
    step,
    axes,
    min,
    max,
    project(p) {
      return [(p[u] - cu) / unit + size / 2, (sign * (p[v] - cv)) / unit + size / 2, (p[h] - min[h]) / step];
    },
    world(x, y, l) {
      const p = [];
      p[u] = (x - size / 2) * unit + cu;
      p[v] = sign * (y - size / 2) * unit + cv;
      p[h] = min[h] + l * step;
      return p;
    },
  };
}

function wrap(t, mode) {
  if (mode === 33071) return Math.min(1, Math.max(0, t));
  if (mode === 33648) return 1 - Math.abs((((t % 2) + 2) % 2) - 1);
  return t - Math.floor(t);
}
function srgb(v) {
  return v < 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}
function linear(v) {
  return v < 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function sample(mesh, ids, weights) {
  const color = mesh.factor.slice();
  function interpolate(attr, channel) {
    return weights.reduce((sum, w, j) => sum + w * attr.data[ids[j] * attr.n + channel], 0);
  }
  if (mesh.color) for (let k = 0; k < mesh.color.n; k++) color[k] *= interpolate(mesh.color, k);
  if (mesh.texture) {
    const { pixels, sampler } = mesh.texture;
    const x = Math.min(
      pixels.width - 1,
      Math.floor(wrap(interpolate(mesh.uv, 0), sampler.wrapS) * pixels.width),
    );
    const y = Math.min(
      pixels.height - 1,
      Math.floor(wrap(interpolate(mesh.uv, 1), sampler.wrapT) * pixels.height),
    );
    const p = (y * pixels.width + x) * 4;
    for (let k = 0; k < 3; k++) color[k] *= linear(pixels.data[p + k] / 255);
    color[3] *= pixels.data[p + 3] / 255;
  }
  const alpha =
    mesh.alphaMode === "OPAQUE" ? 1 : mesh.alphaMode === "MASK" ? Number(color[3] >= mesh.cutoff) : color[3];
  return [srgb(color[0]) * 255, srgb(color[1]) * 255, srgb(color[2]) * 255, alpha * 255];
}

// Scan a triangle in an axis-aligned projection at cell centers. The dominant
// projection catches vertical walls and flat caps. A floor projection also
// supplies signed ray intersections for filling closed interiors.
function scanTriangle(verts, a, b, width, height, visit) {
  const [p, q, r] = verts;
  const dx = q[a] - p[a],
    dy = q[b] - p[b],
    ex = r[a] - p[a],
    ey = r[b] - p[b];
  const det = dx * ey - dy * ex;
  if (Math.abs(det) < 1e-12) return;
  const startX = Math.max(0, Math.ceil(Math.min(p[a], q[a], r[a]) - 0.5));
  const startY = Math.max(0, Math.ceil(Math.min(p[b], q[b], r[b]) - 0.5));
  const endX = Math.min(width - 1, Math.floor(Math.max(p[a], q[a], r[a]) - 0.5));
  const endY = Math.min(height - 1, Math.floor(Math.max(p[b], q[b], r[b]) - 0.5));
  for (let y = startY; y <= endY; y++)
    for (let x = startX; x <= endX; x++) {
      const px = x + 0.5 - p[a],
        py = y + 0.5 - p[b];
      const v = (px * ey - py * ex) / det,
        w = (dx * py - dy * px) / det,
        u = 1 - v - w;
      if (Math.min(u, v, w) >= -1e-8) visit(x, y, [u, v, w], Math.sign(det));
    }
}

function paintMesh(grid, model, put) {
  const { size, layers } = grid,
    dims = [size, size, layers],
    rays = new Array(size * size);
  for (const mesh of model.meshes) {
    const points = [];
    for (let i = 0; i < mesh.positions.length; i += 3)
      points.push(grid.project(mesh.positions.subarray(i, i + 3)));
    for (let i = 0; i + 2 < mesh.length; i += mesh.mode === 4 ? 3 : 1) {
      const corners =
        mesh.mode === 6
          ? [0, i + 1, i + 2]
          : mesh.mode === 5 && i % 2
            ? [i + 1, i, i + 2]
            : [i, i + 1, i + 2];
      const ids = mesh.idx ? corners.map((k) => mesh.idx[k]) : corners,
        verts = ids.map((k) => points[k]);
      const [p, q, r] = verts,
        planes = [
          [0, 1, 2],
          [1, 2, 0],
          [2, 0, 1],
        ];
      const areas = planes.map(([a, b]) =>
        Math.abs((q[a] - p[a]) * (r[b] - p[b]) - (q[b] - p[b]) * (r[a] - p[a])),
      );
      const dominant = areas.indexOf(Math.max(...areas));
      if (!areas[dominant]) continue;
      let painted = false;
      for (const j of dominant === 0 ? [0] : [dominant, 0]) {
        const [a, b, c] = planes[j];
        scanTriangle(verts, a, b, dims[a], dims[b], (x, y, weights, sign) => {
          const depth = weights.reduce((s, w, k) => s + w * verts[k][c], 0);
          const color = sample(mesh, ids, weights);
          if (j === dominant) {
            const cell = [];
            cell[a] = x;
            cell[b] = y;
            cell[c] = Math.min(dims[c] - 1, Math.max(0, Math.floor(depth)));
            put(...cell, color);
            painted = true;
          }
          if (j === 0) (rays[y * size + x] ||= []).push({ depth, sign, color });
        });
      }
      // A subpixel triangle may cover no cell center in any projection.
      if (!painted) {
        const cell = dims.map((d, k) => Math.min(d - 1, Math.max(0, Math.floor((p[k] + q[k] + r[k]) / 3))));
        put(...cell, sample(mesh, ids, [1 / 3, 1 / 3, 1 / 3]));
      }
    }
  }
  for (let i = 0; i < rays.length; i++) {
    const ray = rays[i];
    if (!ray || ray.length < 2) continue;
    ray.sort((a, b) => a.depth - b.depth);
    // Collapse shared triangle edges before counting volume crossings.
    const hits = [];
    for (const hit of ray) {
      const prev = hits.at(-1);
      if (prev && Math.abs(prev.depth - hit.depth) < 1e-6) prev.sum += hit.sign;
      else hits.push({ ...hit, sum: hit.sign });
    }
    if (hits.reduce((n, h) => n + Math.sign(h.sum), 0) !== 0) continue;
    let winding = 0;
    for (let k = 0; k + 1 < hits.length; k++) {
      const a = hits[k],
        b = hits[k + 1];
      winding += Math.sign(a.sum);
      if (!winding) continue;
      for (let l = Math.max(0, Math.ceil(a.depth - 0.5)); l < layers && l + 0.5 < b.depth; l++)
        put(i % size, Math.floor(i / size), l, l + 0.5 < (a.depth + b.depth) / 2 ? a.color : b.color, true);
    }
  }
}

function paintSplats(grid, model, rgba, index) {
  const { size, layers, axes, unit, step } = grid,
    weights = new Float32Array(rgba.length / 4);
  const dims = [size, size, layers];
  for (const s of model.splats) {
    const center = grid.project(s.center);
    const radius = [s.extent[axes[0]] / unit, s.extent[axes[1]] / unit, s.extent[axes[2]] / step];
    const lo = center.map((n, i) => Math.max(0, Math.floor(n - radius[i])));
    const hi = center.map((n, i) => Math.min(dims[i] - 1, Math.floor(n + radius[i])));
    const peak = center.map((n, i) => Math.min(dims[i] - 1, Math.max(0, Math.floor(n))));
    for (let l = lo[2]; l <= hi[2]; l++)
      for (let y = lo[1]; y <= hi[1]; y++)
        for (let x = lo[0]; x <= hi[0]; x++) {
          const d = grid.world(x + 0.5, y + 0.5, l + 0.5).map((v, k) => v - s.center[k]);
          const atCenter = x === peak[0] && y === peak[1] && l === peak[2];
          let distance = 0;
          for (let k = 0; k < 3; k++)
            distance +=
              ((d[0] * s.rotation[k * 4] + d[1] * s.rotation[k * 4 + 1] + d[2] * s.rotation[k * 4 + 2]) /
                s.scales[k]) **
              2;
          if (distance > 9 && !atCenter) continue;
          const alpha = s.alpha * Math.exp(-0.5 * (atCenter ? 0 : distance));
          if (alpha < 0.5 / 255) continue;
          const p = index(x, y, l),
            old = weights[p / 4],
            sum = old + alpha;
          for (let k = 0; k < 3; k++) rgba[p + k] = (rgba[p + k] * old + s.color[k] * alpha) / sum;
          rgba[p + 3] += alpha * (255 - rgba[p + 3]);
          weights[p / 4] = sum;
        }
  }
}

// Weighted median-cut over 5-bit RGB bins. Small supplied palettes keep their
// exact colors, including near-neighbors in the same histogram bin.
function paletteOf(data, limit) {
  const exact = new Set(),
    hist = new Map();
  for (let p = 0; p < data.length; p += 4) {
    if (!data[p + 3]) continue;
    const r = data[p],
      g = data[p + 1],
      b = data[p + 2],
      key = (r >> 3) * 1024 + (g >> 3) * 32 + (b >> 3);
    if (exact.size <= limit) exact.add(r * 65536 + g * 256 + b);
    const bin = hist.get(key) || [0, 0, 0, 0];
    bin[0] += r;
    bin[1] += g;
    bin[2] += b;
    bin[3]++;
    hist.set(key, bin);
  }
  if (!exact.size) throw new Error("Palette source has no visible pixels.");
  if (exact.size <= limit) return [...exact].map((c) => [c >> 16, (c >> 8) & 255, c & 255]);
  const bins = [...hist.values()].map(([r, g, b, n]) => [r / n, g / n, b / n, n]);
  function box(colors) {
    const low = [255, 255, 255],
      high = [0, 0, 0];
    let count = 0;
    for (const c of colors) {
      for (let k = 0; k < 3; k++) {
        low[k] = Math.min(low[k], c[k]);
        high[k] = Math.max(high[k], c[k]);
      }
      count += c[3];
    }
    const range = high.map((v, k) => v - low[k]),
      span = Math.max(...range);
    return { colors, count, axis: range.indexOf(span), score: colors.length > 1 ? span * count : 0 };
  }
  const boxes = [box(bins)];
  while (boxes.length < limit) {
    boxes.sort((a, b) => b.score - a.score);
    if (!boxes[0].score) break;
    const { colors, count, axis } = boxes.shift();
    colors.sort((a, b) => a[axis] - b[axis]);
    let cut = 0,
      weight = 0;
    do {
      weight += colors[cut++][3];
    } while (cut < colors.length - 1 && weight < count / 2);
    boxes.push(box(colors.slice(0, cut)), box(colors.slice(cut)));
  }
  return boxes.map(({ colors, count }) =>
    [0, 1, 2].map((k) => Math.round(colors.reduce((n, c) => n + c[k] * c[3], 0) / count)),
  );
}

function slicePixels(model, { size, layers, axis, palette, outline }, supplied, bounds = expandModelBounds(model)) {
  if (axis === "auto") axis = model.kind === "splat" ? "z" : "y";
  const grid = gridFor(bounds, axis, size, layers),
    width = size * layers,
    rgba = new Uint8ClampedArray(width * size * 4);
  const index = (x, y, l) => (y * width + l * size + x) * 4;
  if (model.kind === "splat") paintSplats(grid, model, rgba, index);
  else
    paintMesh(grid, model, (x, y, l, c, onlyEmpty = false) => {
      const p = index(x, y, l);
      if (c[3] && (!onlyEmpty || !rgba[p + 3])) rgba.set(c, p);
    });
  let ink = [24, 24, 24];
  if (palette && (supplied || rgba.some((v, i) => i % 4 === 3 && v))) {
    // Reserve one ink color for generated palettes. An explicit reference
    // palette supplies its own darkest color for the outline.
    const reserveInk = outline && !supplied && palette > 1;
    const colors = paletteOf(supplied?.data || rgba, palette - Number(reserveInk));
    if (!reserveInk) ink = colors.reduce((a, b) => (a[0] + a[1] + a[2] <= b[0] + b[1] + b[2] ? a : b));
    const cache = new Map();
    for (let p = 0; p < rgba.length; p += 4) {
      if (!rgba[p + 3]) continue;
      const key = rgba[p] * 65536 + rgba[p + 1] * 256 + rgba[p + 2];
      let color = cache.get(key);
      if (!color) {
        let best = Infinity;
        for (const c of colors) {
          const d = (c[0] - rgba[p]) ** 2 + (c[1] - rgba[p + 1]) ** 2 + (c[2] - rgba[p + 2]) ** 2;
          if (d < best) {
            best = d;
            color = c;
          }
        }
        cache.set(key, color);
      }
      rgba.set(color, p);
    }
  }
  if (outline) {
    const before = rgba.slice();
    for (let l = 0; l < layers; l++)
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const p = index(x, y, l);
          if (before[p + 3]) continue;
          const alpha = Math.max(
            x > 0 ? before[p - 4 + 3] : 0,
            x + 1 < size ? before[p + 4 + 3] : 0,
            y > 0 ? before[p - width * 4 + 3] : 0,
            y + 1 < size ? before[p + width * 4 + 3] : 0,
          );
          if (alpha) {
            rgba.set(ink, p);
            rgba[p + 3] = alpha;
          }
        }
  }
  return {
    rgba,
    width,
    height: size,
    layout: {
      version: 1,
      order: "bottom-to-top",
      columns: layers,
      rows: 1,
      tileWidth: size,
      tileHeight: size,
      upAxis: axis,
      source: model.kind,
      bounds: { min: grid.min, max: grid.max },
      pixelSize: grid.unit,
      layerHeight: grid.step,
    },
  };
}

__x.CHARACTER_SLICE_DEFAULTS = CHARACTER_SLICE_DEFAULTS; __x.expandModelBounds = expandModelBounds; __x.slicePixels = slicePixels;
});
__def("zlib.mjs", function (__x, __req) {
/**
 * Env-adaptive zlib: node:zlib in Node (dynamic import, cached), Compression/
 * DecompressionStream in the browser. Everything is async because browsers have
 * no synchronous form — callers (PNG codec, share links) are async paths anyway.
 */

let _zlib; // undefined = untried, null = unavailable (browser)
async function nodeZlib() {
  // Browsers report a policy violation even when a blocked import is caught.
  if (typeof process === "undefined" || !process?.versions?.node || process.browser) return null;
  if (_zlib === undefined) {
    try { _zlib = await import("node:zlib"); } catch { _zlib = null; }
  }
  return _zlib;
}

// The PNG decoder already has the bytes. Skip the asynchronous Blob read
// for each pose of an animation, where WebKit can stall during playback.
// Snapshot the input before returning and feed the codec in bounded chunks.
function byteStream(bytes) {
  const data = ArrayBuffer.isView(bytes)
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength).slice()
    : new Uint8Array(bytes).slice();
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset < data.length) {
        const part = data.subarray(offset, offset + 65536);
        offset += part.length;
        controller.enqueue(part);
      }
      if (offset === data.length) controller.close();
    },
  });
}

async function pipeThrough(bytes, stream, maxOutputLength) {
  const out = byteStream(bytes).pipeThrough(stream);
  if (maxOutputLength === undefined) return new Uint8Array(await new Response(out).arrayBuffer());
  const reader = out.getReader();
  const data = new Uint8Array(maxOutputLength);
  let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) return data.subarray(0, size);
      if (value.length > data.length-size) {
        await reader.cancel();
        throw new Error("Decompressed data exceeds the declared image size");
      }
      data.set(value, size);
      size += value.length;
    }
  } finally {
    reader.releaseLock();
  }
}

/** Large data goes to zlib's worker threads, so that other steps keep running. Small data is faster in place. */
async function nodeRun(z, method, bytes, options, size) {
  const out = size < 256 * 1024 ? z[method + "Sync"](bytes, options)
    : await new Promise((resolve, reject) => z[method](bytes, options, (e, data) => (e ? reject(e) : resolve(data))));
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}

async function inflate(bytes, maxOutputLength) {
  const z = await nodeZlib();
  if (z) return nodeRun(z, "inflate", bytes, { maxOutputLength }, maxOutputLength ?? bytes.length);
  return streamZlib.inflate(bytes, maxOutputLength);
}

async function deflate(bytes, { level = 9 } = {}) {
  const z = await nodeZlib();
  if (z) return nodeRun(z, "deflate", bytes, { level }, bytes.length);
  return streamZlib.deflate(bytes); // level is a Node-only hint
}

async function gunzip(bytes) {
  const z = await nodeZlib();
  if (z) return new Uint8Array(z.gunzipSync(bytes));
  return streamZlib.gunzip(bytes);
}

/** Offset of the deflate body inside a gzip member, or -1 when the header is not gzip. */
function gzipBodyStart(b) {
  if (b.length < 11 || b[0] !== 0x1f || b[1] !== 0x8b || b[2] !== 8) return -1;
  const flg = b[3];
  let i = 10;
  if (flg & 4) { if (i + 2 > b.length) return -1; i += 2 + (b[i] | (b[i + 1] << 8)); } // FEXTRA
  if (flg & 8) { while (i < b.length && b[i] !== 0) i++; i++; }                        // FNAME
  if (flg & 16) { while (i < b.length && b[i] !== 0) i++; i++; }                       // FCOMMENT
  if (flg & 2) i += 2;                                                                 // FHCRC
  return i < b.length ? i : -1;
}

async function streamInflateRawPartial(body) {
  const chunks = [];
  try {
    const reader = byteStream(body).pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
    } catch { /* keep whatever decompressed before the stream errored */ }
  } catch { return null; }
  let len = 0;
  for (const c of chunks) len += c.length;
  if (!len) return null;
  const out = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/**
 * Best-effort gunzip for damaged members: inflates the raw deflate body and
 * ignores the CRC32/ISIZE trailer entirely, returning partial output on
 * truncation. null when nothing decompressible remains.
 */
async function gunzipLax(bytes) {
  const start = gzipBodyStart(bytes);
  if (start < 0) return null;
  // The 8-byte trailer is junk to a raw-deflate decoder; dropping it up front
  // keeps strict stream implementations from erroring on trailing garbage.
  // (When the payload is truncated mid-body this trims real data — the
  // partial-output paths below still salvage everything before the cut.)
  const body = bytes.subarray(start, Math.max(start + 1, bytes.length - 8));
  const z = await nodeZlib();
  if (z) {
    try { return new Uint8Array(z.inflateRawSync(body, { finishFlush: z.constants.Z_SYNC_FLUSH })); }
    catch { return null; }
  }
  return streamInflateRawPartial(body);
}

// The browser implementations, exported so tests can exercise them in Node
// (which also ships Compression/DecompressionStream) without hiding node:zlib.
const streamZlib = {
  inflate: (b, limit) => pipeThrough(b, new DecompressionStream("deflate"), limit),
  deflate: (b) => pipeThrough(b, new CompressionStream("deflate")),
  gunzip: (b) => pipeThrough(b, new DecompressionStream("gzip")),
  gunzipLax: (b) => {
    const start = gzipBodyStart(b);
    return start < 0 ? Promise.resolve(null) : streamInflateRawPartial(b.subarray(start, Math.max(start + 1, b.length - 8)));
  },
};

__x.inflate = inflate; __x.deflate = deflate; __x.gunzip = gunzip; __x.gunzipLax = gunzipLax; __x.streamZlib = streamZlib;
});
__def("image-ops.mjs", function (__x, __req) {
/**
 * Pictures: the PNG codec, resizing, masks and composites. Shrinking one to fit a request is in image-fit.
 *
 * PNG is read, drawn and written here, with the same geometry as a browser canvas. Other formats go
 * through ffmpeg. Camera orientation counts everywhere, as it does in a browser.
 */
const { breather, throwIfAborted } = __req("deadline.mjs");
const { NanoodleError } = __req("errors.mjs");
const { ffmpeg, ffprobe, isFinal, readOutput, withTemp, writeInput } = __req("ffmpeg.mjs");
const { bytesToDataUrl, mediaBytes, sniffMime } = __req("media.mjs");
const { decodePngPixels } = __req("png-decoder.mjs");
const { orientImage, pngOrientation, takeJpegOrientation } = __req("sprite-orientation.mjs");
const { wholeNumber } = __req("values.mjs");
const { deflate } = __req("zlib.mjs");

/** Longest side of a picture that is read or made here. */
const MAX_IMAGE_DIM = 8192;

const PNG = "image/png", JPEG = "image/jpeg";
const unreadable = (message, cause) => new NanoodleError(message, { code: "media-failed", ...(cause ? { cause } : {}) });

/* ---------- PNG codec ---------- */

const CRC32_TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  return c;
});

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC32_TABLE[(c ^ buf[i]) & 0xff];
  return (~c) >>> 0;
}

function catBytes(parts) {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** Decode a PNG to straight-alpha 8-bit RGBA: { w, h, rgba }. */
async function decodePng(bytes, allowSpriteStrip = false, breathe) {
  return decodePngPixels(bytes, { maxDim: MAX_IMAGE_DIM, allowSpriteStrip, breathe });
}

async function encodePngRgba(w, h, rgba) {
  // Filter type 0 (None) per row — simple, correct.
  const stride = w * 4;
  const raw = new Uint8Array(h * (1 + stride));
  for (let y = 0; y < h; y++) raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (1 + stride) + 1);
  const compressed = await deflate(raw, { level: 9 });
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return catBytes([
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", new Uint8Array(0)),
  ]);
}

/* ---------- reading any picture ---------- */

/** The ffmpeg filters that turn a stored picture upright, by orientation tag. */
const UPRIGHT = [[], [], ["hflip"], ["hflip", "vflip"], ["vflip"], ["transpose=0"], ["transpose=1"], ["transpose=3"], ["transpose=2"]];

/** Write a picture for ffmpeg. Returns its path, its upright size, and the filters that turn it upright. */
async function writePicture(dir, name, stored, url, signal) {
  const { tag, bytes } = sniffMime(stored) === JPEG ? takeJpegOrientation(stored) : { tag: 1, bytes: stored };
  const file = await writeInput(dir, name, bytes, url);
  const { streams } = await ffprobe(["-select_streams", "v:0", "-show_entries", "stream=width,height"], file, { signal });
  const { width, height } = streams?.[0] ?? {};
  if (!(width > 0 && height > 0)) throw unreadable("couldn't read that image");
  return { file, turn: UPRIGHT[tag], ...(tag >= 5 ? { w: height, h: width } : { w: width, h: height }) };
}

/** Upright pixels of a PNG: { w, h, rgba }. */
async function pngPixels(bytes, breathe) {
  const { w, h, rgba } = await decodePng(bytes, false, breathe);
  const { width, height, data } = orientImage({ width: w, height: h, data: rgba }, pngOrientation(bytes));
  return { w: width, h: height, rgba: data };
}

/** Upright pixels of any picture. */
async function loadPixels(url, { fetch, signal } = {}, breathe = breather(signal)) {
  const bytes = await mediaBytes(url, { fetch, signal });
  if (sniffMime(bytes) === PNG) {
    try {
      return await pngPixels(bytes, breathe);
    } catch (e) {
      // ffmpeg reads some damaged files
      if (e.tooLarge || isFinal(e)) throw e;
    }
  }
  return withTemp(async (dir) => {
    const { file, turn } = await writePicture(dir, "image", bytes, String(url?.url ?? url), signal);
    const out = file + ".out.png";
    await ffmpeg(["-i", file, ...(turn.length ? ["-vf", turn.join(",")] : []), "-frames:v", "1", out], { signal });
    return decodePng(await readOutput(out), false, breathe);
  });
}

/* ---------- drawing ---------- */

/**
 * canvas.drawImage(img, x, y, w, h) with smoothing: sample img at pixel centres, blending the four
 * nearest pixels. `over` lays it on top of what is there; without it the canvas must be empty there.
 */
async function drawImage(canvas, img, { x, y, w, h }, { over = false, breathe }) {
  const { data: out } = canvas, { rgba: src } = img;
  // Destination pixels whose centre falls inside the drawn picture, with their source columns.
  const columns = [];
  for (let px = Math.max(0, Math.floor(x)); px < Math.min(canvas.w, Math.ceil(x + w)); px++) {
    const u = (px + 0.5 - x) / w * img.w - 0.5;
    if (u < -0.5 || u > img.w - 0.5) continue;
    const at = Math.max(0, Math.min(img.w - 1, u)), left = Math.floor(at);
    columns.push(px * 4, left * 4, Math.min(img.w - 1, left + 1) * 4, at - left);
  }
  for (let py = Math.max(0, Math.floor(y)); py < Math.min(canvas.h, Math.ceil(y + h)); py++) {
    await breathe();
    const v = (py + 0.5 - y) / h * img.h - 0.5;
    if (v < -0.5 || v > img.h - 0.5) continue;
    const at = Math.max(0, Math.min(img.h - 1, v)), top = Math.floor(at), fy = at - top;
    const row0 = top * img.w * 4, row1 = Math.min(img.h - 1, top + 1) * img.w * 4, line = py * canvas.w * 4;
    for (let c = 0; c < columns.length; c += 4) {
      const o = line + columns[c], x0 = columns[c + 1], x1 = columns[c + 2], fx = columns[c + 3];
      const a = row0 + x0, b = row0 + x1, d = row1 + x0, e = row1 + x1;
      const wa = (1 - fx) * (1 - fy), wb = fx * (1 - fy), wd = (1 - fx) * fy, we = fx * fy;
      const red = Math.round(src[a] * wa + src[b] * wb + src[d] * wd + src[e] * we);
      const green = Math.round(src[a + 1] * wa + src[b + 1] * wb + src[d + 1] * wd + src[e + 1] * we);
      const blue = Math.round(src[a + 2] * wa + src[b + 2] * wb + src[d + 2] * wd + src[e + 2] * we);
      const alpha = Math.round(src[a + 3] * wa + src[b + 3] * wb + src[d + 3] * wd + src[e + 3] * we);
      if (!over) {
        out[o] = red; out[o + 1] = green; out[o + 2] = blue; out[o + 3] = alpha;
        continue;
      }
      const sa = alpha / 255;
      if (sa <= 0) continue;
      const da = out[o + 3] / 255 * (1 - sa), oa = sa + da;
      out[o] = (red * sa + out[o] * da) / oa;
      out[o + 1] = (green * sa + out[o + 1] * da) / oa;
      out[o + 2] = (blue * sa + out[o + 2] * da) / oa;
      out[o + 3] = oa * 255;
    }
  }
}

/** An empty canvas, optionally filled with one [r, g, b, a] colour. */
function newCanvas(w, h, fill) {
  const data = new Uint8ClampedArray(w * h * 4);
  if (fill) {
    const [r, g, b, a] = fill;
    data[0] = r; data[1] = g; data[2] = b; data[3] = a;
    for (let done = 4; done < data.length; done *= 2) data.copyWithin(done, 0, done);
  }
  return { w, h, data };
}

const canvasPng = async ({ w, h, data }) => bytesToDataUrl(await encodePngRgba(w, h, data), PNG);

/* ---------- resize ---------- */

/**
 * Geometry of a resize (verbatim from index.html / play.html).
 * @returns {{ cw, ch, dx, dy, dw, dh }|null}
 */
function resizePlan(sw, sh, mode, tw, th) {
  if (!(tw > 0) && !(th > 0)) return null;
  if (mode === "fit") {
    let scale;
    if (tw > 0 && th > 0) scale = Math.min(tw / sw, th / sh);
    else if (tw > 0) scale = tw / sw;
    else scale = th / sh;
    if (scale > 1) scale = 1; // never upscale
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    return { cw: w, ch: h, dx: 0, dy: 0, dw: w, dh: h };
  }
  const bw = tw > 0 ? tw : Math.max(1, Math.round(th * sw / sh));
  const bh = th > 0 ? th : Math.max(1, Math.round(tw * sh / sw));
  if (mode === "exact") return { cw: bw, ch: bh, dx: 0, dy: 0, dw: bw, dh: bh };
  // fill & crop: cover, centered
  const scale = Math.max(bw / sw, bh / sh);
  const dw = sw * scale, dh = sh * scale;
  return { cw: bw, ch: bh, dx: (bw - dw) / 2, dy: (bh - dh) / 2, dw, dh };
}

/** The size a resize asks for, checked: { width, height }, where 0 means "not set". */
function resizeTarget(width, height) {
  const target = { width: Math.max(0, wholeNumber(width, 0)), height: Math.max(0, wholeNumber(height, 0)) };
  if (!target.width && !target.height) throw new NanoodleError("set a width or height to resize to", { code: "invalid-setting" });
  assertOutputSize(target.width, target.height);
  return target;
}

function assertOutputSize(w, h) {
  if (w > MAX_IMAGE_DIM || h > MAX_IMAGE_DIM) {
    throw new NanoodleError(`the resized image would be ${w || "?"}×${h || "?"} — at most ${MAX_IMAGE_DIM} pixels a side`, { code: "invalid-setting" });
  }
}

/**
 * Resize/crop an image URL. mode: fit | fill | exact. A PNG stays a PNG and needs no other program;
 * anything else comes back as a JPEG. The size is only limited in pixels: whether the result fits
 * into a request is up to the step that sends it.
 */
async function resizeCropImage(url, mode, width, height, { fetch, signal } = {}) {
  throwIfAborted(signal);
  const target = resizeTarget(width, height);
  const bytes = await mediaBytes(url, { fetch, signal });
  const planFor = (w, h) => {
    const plan = resizePlan(w, h, mode || "fit", target.width, target.height);
    assertOutputSize(plan.cw, plan.ch);
    return plan;
  };
  if (sniffMime(bytes) === PNG) {
    const breathe = breather(signal);
    const img = await pngPixels(bytes, breathe);
    const p = planFor(img.w, img.h);
    const canvas = newCanvas(p.cw, p.ch);
    await drawImage(canvas, img, { x: p.dx, y: p.dy, w: p.dw, h: p.dh }, { breathe });
    return canvasPng(canvas);
  }
  return withTemp(async (dir) => {
    const { file, turn, w, h } = await writePicture(dir, "image", bytes, String(url?.url ?? url), signal);
    const { cw, ch, dw, dh } = planFor(w, h);
    const scale = dw === cw && dh === ch ? [`scale=${cw}:${ch}`]
      : [`scale=${cw}:${ch}:force_original_aspect_ratio=increase`, `crop=${cw}:${ch}:exact=1`];
    const out = file + ".out.jpg";
    await ffmpeg(["-i", file, "-vf", [...turn, ...scale].join(","), "-frames:v", "1", "-q:v", "2", out], { signal });
    return bytesToDataUrl(await readOutput(out), JPEG);
  });
}

/* ---------- fitting a picture into a request (more in image-fit.mjs) ---------- */

/**
 * Shrink an image to fit a decision model's limits (⚖️ Decide): long edge ≤ maxDim and the
 * data: URL ≤ budget characters. JPEG on white (a transparent PNG can't turn black), stepping
 * quality down, then size, until it fits — the twin of the browser's canvas decideFitImage.
 * Needs ffmpeg (decisions without images never touch this).
 */
async function fitImageJpeg(url, maxDim, budget, { fetch, signal } = {}) {
  const bytes = await mediaBytes(url, { fetch, signal });
  return withTemp(async (dir) => {
    const { file, turn, w: sw, h: sh } = await writePicture(dir, "image", bytes, String(url?.url ?? url), signal);
    let s = Math.min(1, maxDim / Math.max(sw, sh));
    const qs = [3, 5, 8, 12]; // mjpeg -q:v (2 = best … 31 = worst) ≈ canvas quality 0.85 → 0.48
    for (let round = 0; round < 6; round++) {
      const w = Math.max(2, Math.round(sw * s / 2) * 2), h = Math.max(2, Math.round(sh * s / 2) * 2);
      for (const q of qs) {
        const out = `${file}.${round}-${q}.jpg`;
        await ffmpeg([
          "-i", file, "-filter_complex",
          `color=c=white:s=${w}x${h}[bg];[0:v]${[...turn, `scale=${w}:${h}`].join(",")},format=rgba[fg];[bg][fg]overlay=shortest=1,format=yuvj420p`,
          "-frames:v", "1", "-q:v", String(q), out,
        ], { signal });
        const result = bytesToDataUrl(await readOutput(out), JPEG);
        if (result.length <= budget) return result;
      }
      s *= 0.75;
    }
    throw new NanoodleError("couldn’t shrink an image small enough for the decision model", { code: "body-too-large" });
  });
}

/* ---------- inpaint mask ---------- */

/**
 * Inpaint mask prep (play.html `maskToSource` / index.html canvas path):
 * composite the mask onto opaque black at the **source image's** exact pixel size
 * so maskDataUrl dimensions always match imageDataUrl. White (or opaque white-on-
 * transparent brush strokes) = repaint; black = keep. Two PNGs need no other program.
 *
 * @param {string} maskUrl data: or http(s)
 * @param {string} sourceUrl data: or http(s) — dimensions only (pixels not sent as mask)
 * @returns {Promise<string>} data:image/png;base64,…
 */
async function maskToSource(maskUrl, sourceUrl, { fetch, signal } = {}) {
  throwIfAborted(signal);
  if (!maskUrl) throw new NanoodleError("couldn't read the mask", { code: "missing-input" });
  if (!sourceUrl) throw new NanoodleError("couldn't read the source image", { code: "missing-input" });
  const source = await mediaBytes(sourceUrl, { fetch, signal });
  const mask = await mediaBytes(maskUrl, { fetch, signal });
  /** Name the picture that failed, unless something else ended the work. */
  const reading = async (what, work) => {
    try { return await work(); }
    catch (e) {
      if (isFinal(e) || e.tooLarge) throw e;
      throw unreadable(`couldn't read ${what}`, e);
    }
  };

  if (sniffMime(source) === PNG && sniffMime(mask) === PNG) {
    const breathe = breather(signal);
    const { w, h } = await reading("the source image", () => pngPixels(source, breathe));
    const img = await reading("the mask", () => pngPixels(mask, breathe));
    const canvas = newCanvas(w, h, [0, 0, 0, 255]); // black = keep
    await drawImage(canvas, img, { x: 0, y: 0, w, h }, { over: true, breathe });
    return canvasPng(canvas);
  }
  return withTemp(async (dir) => {
    const { w, h } = await reading("the source image", () => writePicture(dir, "source", source, String(sourceUrl), signal));
    const { file, turn } = await reading("the mask", () => writePicture(dir, "mask", mask, String(maskUrl), signal));
    const out = file + ".out.png";
    // ffmpeg makes a plain picture in even sizes only: 3x5 would come out as 2x4.
    await reading("the mask", () => ffmpeg([
      "-f", "lavfi", "-i", `color=c=black:s=${w + w % 2}x${h + h % 2}:d=1`, "-i", file, "-filter_complex",
      `[1:v]${[...turn, `scale=${w}:${h}:flags=bilinear`].join(",")},format=rgba[m];[0:v]format=rgba[b];` +
      `[b][m]overlay=0:0:format=rgb,crop=${w}:${h}:0:0:exact=1`,
      "-frames:v", "1", out,
    ], { signal }));
    return bytesToDataUrl(await readOutput(out), PNG);
  });
}

/* ---------- composite (Edge Styles S3) ---------- */

/**
 * Layout geometry for composite: given source sizes, a layout
 * (over = vertical stack, row = horizontal strip, grid = near-square
 * cells) and a gap, return the canvas size and each image's dest rect.
 * over/row scale every image to the shared cross-axis size; grid
 * contain-fits each image into the largest cell, centered.
 */
function compositePlan(sizes, layout = "over", gap = 0) {
  const n = sizes.length;
  if (!n) return null;
  const g = Math.max(0, Math.round(gap) || 0);
  const placements = [];
  if (layout === "row") {
    const H = Math.max(...sizes.map((s) => s.h));
    let x = 0;
    for (const s of sizes) {
      const w = Math.max(1, Math.round((s.w * H) / s.h));
      placements.push({ x, y: 0, w, h: H });
      x += w + g;
    }
    return { width: x - g, height: H, placements };
  }
  if (layout === "grid") {
    const cols = Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(n / cols);
    const cw = Math.max(...sizes.map((s) => s.w));
    const ch = Math.max(...sizes.map((s) => s.h));
    sizes.forEach((s, i) => {
      const scale = Math.min(cw / s.w, ch / s.h);
      const w = Math.max(1, Math.round(s.w * scale));
      const h = Math.max(1, Math.round(s.h * scale));
      const cx = (i % cols) * (cw + g);
      const cy = Math.floor(i / cols) * (ch + g);
      placements.push({ x: cx + Math.round((cw - w) / 2), y: cy + Math.round((ch - h) / 2), w, h });
    });
    return { width: cols * cw + (cols - 1) * g, height: rows * ch + (rows - 1) * g, placements };
  }
  // over (default): vertical stack, every image scaled to the widest width
  const W = Math.max(...sizes.map((s) => s.w));
  let y = 0;
  for (const s of sizes) {
    const h = Math.max(1, Math.round((s.h * W) / s.w));
    placements.push({ x: 0, y, w: W, h });
    y += h + g;
  }
  return { width: W, height: y - g, placements };
}

function compositeBackground(background) {
  if (!background || background === "transparent") return null;
  if (background === "dark") return [24, 26, 32, 255];
  if (background === "light") return [242, 243, 245, 255];
  const m = /^#?([0-9a-f]{6})$/i.exec(String(background).trim());
  if (m) {
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255, 255];
  }
  return null;
}

/**
 * Composite 2+ images into one PNG (data URL): contact sheets, view
 * boards, before/after stacks. Source-over alpha compositing.
 */
async function compositeImages(urls, { layout = "over", gap = 0, background = "transparent" } = {}, { fetch, signal } = {}) {
  if (!urls || urls.length < 2) throw new NanoodleError("composite: wire at least two images", { code: "missing-input" });
  throwIfAborted(signal);
  const tooLarge = () => unreadable("composite: result would exceed the max image dimension");
  const breathe = breather(signal);
  const images = [];
  let pixels = 0;
  for (const url of urls) {
    const image = await loadPixels(url, { fetch, signal }, breathe);
    images.push(image);
    // Scaling is never below 1 here. Reject an impossible canvas while
    // collecting inputs instead of retaining every decoded image first.
    pixels += image.w * image.h;
    if (pixels > MAX_IMAGE_DIM * MAX_IMAGE_DIM) throw tooLarge();
  }
  const { width, height, placements } = compositePlan(images, layout, gap);
  if (!(width <= MAX_IMAGE_DIM && height <= MAX_IMAGE_DIM)) throw tooLarge();
  const canvas = newCanvas(width, height, compositeBackground(background));
  for (const [i, image] of images.entries()) await drawImage(canvas, image, placements[i], { over: true, breathe });
  return canvasPng(canvas);
}

__x.MAX_IMAGE_DIM = MAX_IMAGE_DIM; __x.crc32 = crc32; __x.catBytes = catBytes; __x.pngChunk = pngChunk; __x.decodePng = decodePng; __x.encodePngRgba = encodePngRgba; __x.loadPixels = loadPixels; __x.resizePlan = resizePlan; __x.resizeTarget = resizeTarget; __x.resizeCropImage = resizeCropImage; __x.fitImageJpeg = fitImageJpeg; __x.maskToSource = maskToSource; __x.compositePlan = compositePlan; __x.compositeImages = compositeImages;
});
__def("image-fit.mjs", function (__x, __req) {
/**
 * Making a picture small enough to ride in a request, while keeping as much of it as possible.
 *
 * A browser does this with its own canvas, Node with sharp. Where neither can read the picture,
 * resizeCropImage does: PNG without another program, anything else with ffmpeg (Node only).
 */
const { throwIfAborted } = __req("deadline.mjs");
const { NanoodleError } = __req("errors.mjs");
const { isFinal } = __req("ffmpeg.mjs");
const { isNode } = __req("http.mjs");
const { loadPixels, MAX_IMAGE_DIM, resizeCropImage, resizePlan } = __req("image-ops.mjs");
const { bytesToDataUrl, isDataUrl, mediaBytes, MEDIA_INLINE_MAX, sniffMime } = __req("media.mjs");

/** Room for one picture in a request, less some for the rest of the JSON around it (model, prompt, options). */
const INLINE_IMAGE_BUDGET = MEDIA_INLINE_MAX - 128 * 1024;

/** Long sides to try after the picture's own size. Each step halves the pixels. */
const SIDES = [4096, 2896, 2048, 1448, 1024, 724, 512];
/** JPEG qualities to try at each size, out of 100. */
const QUALITIES = [92, 80];
const PNG = "image/png", JPEG = "image/jpeg";

/** The sizes to try, largest first: its own, unless that is more than any decoder here takes, then smaller ones. */
function sizesFor({ w, h }) {
  const own = Math.min(MAX_IMAGE_DIM, Math.max(w, h));
  return [own, ...SIDES.filter((side) => side < own)].map((side) => {
    const { cw, ch } = resizePlan(w, h, "fit", side, side);
    return { w: cw, h: ch };
  });
}

/* ---------- three ways to read and redraw a picture ----------
   Each gives { w, h, opaque, draw(size, quality) }: the upright size, whether no pixel is see-through,
   and the picture as a data: URL at a size, as JPEG when a quality is given and as PNG otherwise.
   draw gives null for a size it cannot make. */

const hasCanvas = () => typeof createImageBitmap === "function"
  && (typeof OffscreenCanvas === "function" || typeof document !== "undefined");

async function canvasPicture(bytes) {
  const mime = sniffMime(bytes);
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
  const natural = { w: bitmap.width, h: bitmap.height };
  const paint = ({ w, h }) => {
    const canvas = typeof OffscreenCanvas === "function" ? new OffscreenCanvas(w, h)
      : Object.assign(document.createElement("canvas"), { width: w, height: h });
    const pen = canvas.getContext("2d");
    if (!pen) return null;
    // Over its limit a phone browser hands out a canvas that ignores every stroke, and the picture
    // would come out blank. See whether one dot stays.
    pen.fillRect(w - 1, h - 1, 1, 1);
    if (pen.getImageData(w - 1, h - 1, 1, 1).data[3] !== 255) return null;
    pen.clearRect(w - 1, h - 1, 1, 1);
    pen.imageSmoothingQuality = "high";
    pen.drawImage(bitmap, 0, 0, w, h);
    return { canvas, pen };
  };
  const seeThrough = () => {
    for (const size of sizesFor(natural)) {
      const painted = paint(size);
      if (!painted) continue;
      for (let y = 0; y < size.h; y += 256) {
        const { data } = painted.pen.getImageData(0, y, size.w, Math.min(256, size.h - y));
        for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return true;
      }
      return false;
    }
    return true;
  };
  return {
    ...natural,
    opaque: mime === JPEG || !seeThrough(),
    async draw(size, quality) {
      const canvas = paint(size)?.canvas;
      if (!canvas) return null;
      const type = quality ? JPEG : PNG, q = quality && quality / 100;
      const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type, quality: q })
        : await new Promise((done) => canvas.toBlob(done, type, q));
      return blob && bytesToDataUrl(new Uint8Array(await blob.arrayBuffer()), type);
    },
  };
}

async function sharpPicture(bytes) {
  const { default: sharp } = await import("sharp");
  const open = () => sharp(bytes, { failOn: "error" });
  const { autoOrient: { width: w, height: h }, hasAlpha } = await open().metadata();
  return {
    w, h,
    opaque: !hasAlpha || (await open().stats()).isOpaque,
    async draw(size, quality) {
      const image = open().autoOrient().resize(size.w, size.h, { fit: "fill" });
      const made = await (quality ? image.jpeg({ quality }) : image.png({ compressionLevel: 9 })).toBuffer();
      return bytesToDataUrl(made, quality ? JPEG : PNG);
    },
  };
}

/** This one keeps the kind of file: a PNG stays a PNG, anything else becomes a JPEG. So one try at each size. */
async function plainPicture(bytes, url, io) {
  const { w, h } = await loadPixels(url, io);
  return { w, h, opaque: false, draw: (size) => resizeCropImage(url, "exact", size.w, size.h, io) };
}

/** The ways to read this picture here, best first. */
function waysToOpen(bytes) {
  const ways = hasCanvas() ? [canvasPicture] : isNode() ? [sharpPicture] : [];
  // In a browser only the PNG code works. The rest would ask for Node modules, which a page may not even try to load.
  if (isNode() || sniffMime(bytes) === PNG) ways.push(plainPicture);
  return ways;
}

/** The largest version within the budget: { url, from, to }, or null when even the smallest is over it. */
async function shrink(picture, budget, signal) {
  const from = { w: picture.w, h: picture.h };
  for (const to of sizesFor(from)) {
    for (const quality of picture.opaque ? QUALITIES : [null]) {
      throwIfAborted(signal);
      const url = await picture.draw(to, quality);
      if (url && url.length <= budget) return { url, from, to };
    }
  }
  return null;
}

/**
 * Return `url` unchanged when it already fits the inline send budget; otherwise a version that does.
 * NanoGPT has no upload endpoint: media rides base64 inside a request body of about 4.4 MB (verified
 * live: 413 FUNCTION_PAYLOAD_TOO_LARGE at 4.5 MB). A picture without see-through parts becomes a JPEG at
 * its own size, and loses pixels only when that is still too large. One with see-through parts stays a
 * PNG. http(s) URLs pass through, because they ride by reference.
 *
 * @param {{ budget?: number, fetch?: typeof fetch, signal?: AbortSignal,
 *   onShrink?: (sizes: { from: { w: number, h: number }, to: { w: number, h: number } }) => void }} [options]
 *   budget: most characters the data: URL may have. onShrink hears the size before and after, also when they are equal.
 */
async function fitImageInline(url, { budget = INLINE_IMAGE_BUDGET, fetch, signal, onShrink } = {}) {
  if (!isDataUrl(url) || url.length <= budget) return url;
  const bytes = await mediaBytes(url);
  let failure = new NanoodleError("this browser cannot redraw pictures", { code: "media-failed" });
  for (const open of waysToOpen(bytes)) {
    let made;
    try {
      made = await shrink(await open(bytes, url, { fetch, signal }), budget, signal);
    } catch (e) {
      throwIfAborted(signal);
      failure = e;
      continue;
    }
    if (!made) throw new NanoodleError("image is too large to send inline even after resizing (~4 MB max) — use a smaller image", { code: "body-too-large" });
    onShrink?.({ from: made.from, to: made.to });
    return made.url;
  }
  throw new NanoodleError(
    `image is too large to send inline (~4 MB max) and couldn't be resized down (${failure?.message ?? failure}) — use a smaller image`,
    { code: typeof failure?.code === "string" && isFinal(failure) ? failure.code : "body-too-large", cause: failure });
}

/** The length of the smallest data: URL that fitImageInline can make of a picture. One that it cannot redraw stays as long as it is. */
async function smallestInline(url, { fetch, signal } = {}) {
  let bytes;
  try { bytes = await mediaBytes(url); } catch { return url.length; }
  for (const open of waysToOpen(bytes)) {
    try {
      const picture = await open(bytes, url, { fetch, signal });
      const made = await picture.draw(sizesFor(picture).at(-1), picture.opaque ? QUALITIES.at(-1) : null);
      if (made) return Math.min(made.length, url.length);
    } catch { throwIfAborted(signal); }
  }
  return url.length;
}

__x.INLINE_IMAGE_BUDGET = INLINE_IMAGE_BUDGET; __x.fitImageInline = fitImageInline; __x.smallestInline = smallestInline;
});
__def("audio-ops.mjs", function (__x, __req) {
/**
 * Sound: cutting a piece out of a clip as mono 16-bit WAV. Common WAV files are read here, with the
 * same slice as play.html; everything else, and the sound of a video, goes through ffmpeg.
 */
const { throwIfAborted } = __req("deadline.mjs");
const { NanoodleError } = __req("errors.mjs");
const { ffmpeg, ffprobe, isFinal, readOutput, withTemp, writeInput } = __req("ffmpeg.mjs");
const { bytesToDataUrl, mediaBytes, sniffMime } = __req("media.mjs");
const { jsNumber } = __req("values.mjs");

/** Refuse a WAV above this many interleaved samples (~17 min mono @ 48 kHz). */
const MAX_WAV_SAMPLES = 50_000_000;
const DEFAULT_TRIM_SECONDS = 30;
const MIN_SECONDS = 0.05;

const failed = (message, cause) => new NanoodleError(message, { code: "media-failed", ...(cause ? { cause } : {}) });

/** encodeWavMono from play.html — Float32 mono samples → PCM16 WAV bytes. */
function encodeWavMono(samples, sampleRate) {
  const n = samples.length, dataLen = n * 2;
  const ab = new ArrayBuffer(44 + dataLen);
  const dv = new DataView(ab);
  const ws = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, "RIFF"); dv.setUint32(4, 36 + dataLen, true); ws(8, "WAVE");
  ws(12, "fmt "); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true); dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  ws(36, "data"); dv.setUint32(40, dataLen, true);
  let off = 44;
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    dv.setInt16(off, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    off += 2;
  }
  return new Uint8Array(ab);
}

/** Sample readers by "format/bits": 1 is integer PCM, 3 is floating point. */
const SAMPLES = {
  "1/8": { bytes: 1, read: (dv, at) => (dv.getUint8(at) - 128) / 128 },
  "1/16": { bytes: 2, read: (dv, at) => dv.getInt16(at, true) / 0x8000 },
  "1/32": { bytes: 4, read: (dv, at) => dv.getInt32(at, true) / 0x80000000 },
  "3/32": { bytes: 4, read: (dv, at) => dv.getFloat32(at, true) },
  "3/64": { bytes: 8, read: (dv, at) => dv.getFloat64(at, true) },
};

/** Parse a WAV → { sampleRate, channels, samples: interleaved Float32Array }, or null when ffmpeg must read it. */
function parseWav(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const id = (at) => String.fromCharCode(...u8.subarray(at, at + 4));
  let sampleRate = 0, channels = 0, format = null;
  for (let p = 12; p + 8 <= u8.length;) {
    const size = dv.getUint32(p + 4, true), body = p + 8;
    if (id(p) === "fmt ") {
      if (size < 16 || body + 16 > u8.length) return null;
      channels = dv.getUint16(body + 2, true);
      sampleRate = dv.getUint32(body + 4, true);
      format = SAMPLES[`${dv.getUint16(body, true)}/${dv.getUint16(body + 14, true)}`];
    } else if (id(p) === "data") {
      if (!format || !(sampleRate > 0) || !(channels > 0)) return null;
      // A header may claim more than the file holds.
      const n = Math.floor(Math.min(size, u8.length - body) / format.bytes);
      if (n > MAX_WAV_SAMPLES) throw failed("audio is too long to trim in-process — use a shorter clip");
      const samples = new Float32Array(n);
      for (let i = 0; i < n; i++) samples[i] = format.read(dv, body + i * format.bytes);
      return { sampleRate, channels, samples };
    }
    p = body + size + (size & 1); // word-align
  }
  return null;
}

function downmixMono(samples, channels) {
  if (channels === 1) return samples;
  const frames = Math.floor(samples.length / channels);
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < channels; c++) s += samples[i * channels + c];
    out[i] = s / channels;
  }
  return out;
}

/** Linear resample mono Float32 to target rate (OfflineAudioContext stand-in). */
function resampleMono(samples, fromRate, toRate) {
  if (fromRate === toRate) return samples;
  const ratio = fromRate / toRate;
  const n = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * ratio;
    const i0 = Math.floor(x);
    const i1 = Math.min(samples.length - 1, i0 + 1);
    const f = x - i0;
    out[i] = samples[i0] * (1 - f) + samples[i1] * f;
  }
  return out;
}

/**
 * Which part to take: { start, seconds }. A start before 0 is 0. Without a length above 0 it is
 * `fallback` seconds, or all the rest when that is null; `seconds` is then null while the clip's
 * duration is not known either.
 */
function slice(start, length, duration, fallback) {
  const from = Math.max(0, jsNumber(start) ?? 0);
  const known = Number.isFinite(duration);
  if (known && from >= duration) {
    throw failed(`the start point (${Math.round(from * 10) / 10}s) is past the end of this clip, which is only ${duration.toFixed(1)}s long — pick an earlier start`);
  }
  const wanted = jsNumber(length) > 0 ? jsNumber(length) : fallback;
  if (!known) return { start: from, seconds: wanted };
  const at = Math.min(from, Math.max(0, duration - MIN_SECONDS));
  return { start: at, seconds: Math.max(MIN_SECONDS, Math.min(wanted ?? Infinity, duration - at)) };
}

function cutWav({ sampleRate, channels, samples }, start, length, rate, fallback) {
  const mono = downmixMono(samples, channels);
  const { start: at, seconds } = slice(start, length, mono.length / sampleRate, fallback);
  const first = Math.floor(at * sampleRate), count = Math.max(1, Math.floor(seconds * sampleRate));
  return encodeWavMono(resampleMono(mono.subarray(first, first + count), sampleRate, rate), rate);
}

async function cutWithFfmpeg(bytes, url, start, length, rate, fallback, signal) {
  return withTemp(async (dir) => {
    const file = await writeInput(dir, "sound", bytes, url);
    let duration = NaN;
    try {
      const { format } = await ffprobe(["-show_entries", "format=duration"], file, { signal });
      duration = parseFloat(format?.duration);
    } catch (e) {
      // Without ffprobe, or for a file that does not say, ffmpeg still cuts what there is.
      if (isFinal(e) && e.code !== "missing-tool") throw e;
    }
    const { start: at, seconds } = slice(start, length, duration, fallback);
    const out = file + ".out.wav";
    try {
      await ffmpeg(["-ss", String(at), "-i", file, ...(seconds == null ? [] : ["-t", String(seconds)]),
        "-vn", "-ac", "1", "-ar", String(rate), "-f", "wav", out], { signal });
    } catch (e) {
      if (isFinal(e)) throw e;
      if (/does not contain any stream|no audio|matches no streams/i.test(e.message)) {
        throw failed("this video is silent — generated videos usually have no audio track to extract", e);
      }
      if (/Invalid data|could not find codec/i.test(e.message)) {
        throw failed("couldn't decode that audio for trimming (unsupported format?)", e);
      }
      throw e;
    }
    const piece = await readOutput(out);
    if (piece.length <= 100) throw failed("there is no sound at the start point — pick an earlier start"); // only a header
    return piece;
  });
}

async function cut(url, start, length, rate, fallback, { fetch, signal }) {
  throwIfAborted(signal);
  const bytes = await mediaBytes(url, { fetch, signal });
  throwIfAborted(signal);
  const wav = sniffMime(bytes) === "audio/wav" ? parseWav(bytes) : null;
  const piece = wav ? cutWav(wav, start, length, rate, fallback)
    : await cutWithFfmpeg(bytes, String(url?.url ?? url), start, length, rate, fallback, signal);
  return bytesToDataUrl(piece, "audio/wav");
}

/**
 * Slice [start, start+length] of a sound as mono WAV at `rate` Hz. No length, or 0, means 30
 * seconds, as in play.html; `wholeIfBlank` makes it the rest of the clip.
 */
function trimAudioToWav(url, start, length, rate = 16000, { wholeIfBlank = false, ...io } = {}) {
  return cut(url, start, length, rate || 16000, wholeIfBlank ? null : DEFAULT_TRIM_SECONDS, io);
}

/** The same for the sound of a video, up to its end unless a length is given. */
function extractAudioToWav(url, start, length, rate = 16000, io = {}) {
  return trimAudioToWav(url, start, length, rate, { ...io, wholeIfBlank: true });
}

__x.encodeWavMono = encodeWavMono; __x.trimAudioToWav = trimAudioToWav; __x.extractAudioToWav = extractAudioToWav;
});
__def("browser-mp4.mjs", function (__x, __req) {
// For short H.264 edits, take timing from the sample tables. Replaying each
// source into a real-time MediaRecorder can stretch a 15 s sequence to 20 s
// on a busy computer. The caller keeps that fallback for other formats.
// Leave the recorder available if a browser advertises a codec that stalls.
const STALL_MS = 30000;

class MediaStallError extends Error {
  constructor() {
    super("The browser stopped processing the video. Keep this tab visible and try again with a shorter clip.");
  }
}

// A platform codec can stop responding before it settles its promise. Abort
// promptly on Stop and release listeners on success, failure or timeout.
async function waitForMedia(work, signal, timeout = STALL_MS, progress) {
  let timer, abort;
  const limit = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    if (signal?.aborted) return abort();
    signal?.addEventListener("abort", abort, { once:true });
    // A slow flush may still be delivering frames. Only expire an idle codec.
    let last = progress?.();
    function check() {
      const count = progress?.();
      if (count === last) return reject(new MediaStallError());
      last = count;
      timer = setTimeout(check, timeout);
    }
    timer = setTimeout(check, timeout);
  });
  try { return await Promise.race([work, limit]); }
  finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

// Yield while the codec drains. Do not wait for output before flush, since
// codecs may hold a few frames internally until the end of the stream.
async function waitForRoom(full, signal) {
  const start = performance.now();
  while (full()) {
    if (performance.now() - start > STALL_MS) throw new MediaStallError();
    await new Promise(resolve => setTimeout(resolve, 4));
    signal?.throwIfAborted();
  }
}

const RATE = 48000;
const opus = { codec:"opus", sampleRate:RATE, numberOfChannels:2, bitrate:128000 };

function indexClip(mp4, bytes, skip) {
  const [track] = mp4.parseMp4(bytes, true).tracks;
  const { width, height, timescale, codecCfg:cfg, samples } = track;
  const ticks = samples[0]?.dur;
  if (track.transformed || !timescale || !ticks || !samples[0].sync || timescale / ticks > 60 ||
      !width || !height || width % 2 || height % 2 || width * height > 1920 * 1080 ||
      !cfg || String.fromCharCode(...cfg.subarray(4, 8)) !== "avcC") throw new Error("Unsupported video track");
  // Accept only complete constant-rate tracks. An edit list may account for
  // B-frame preroll but must not cut the start or end of the shot.
  const start = samples[0].cts;
  const indices = new Set();
  for (const [i, s] of samples.entries()) {
    const pts = i * ticks + s.cts;
    const frame = (pts - start) / ticks;
    if (s.dur !== ticks || !Number.isInteger(frame) || frame < 0 || frame >= samples.length ||
        indices.has(frame) || pts < track.editStart || pts >= track.editEnd ||
        s.offset + s.size > bytes.length) throw new Error("Unsupported frame timing");
    indices.add(frame);
  }
  const codec = "avc1." + Array.from(cfg.subarray(9, 12), n => n.toString(16).padStart(2, "0")).join("");
  const drop = skip && samples.length > 1 ? 1 : 0;
  return { bytes, track, config:{codec, description:cfg.subarray(8)}, drop, count:samples.length - drop,
    fps:timescale / ticks, ticks };
}

function append(buffers, chunk, dur) {
  const bytes = new Uint8Array(chunk.byteLength);
  chunk.copyTo(bytes);
  return { bufIdx:buffers.push(bytes)-1, offset:0, size:bytes.length, dur, cts:0, sync:chunk.type === "key" };
}

async function encodeShots(clips, buffers, writer, signal, progress) {
  const { fps, ticks, track:{width, height, timescale} } = clips[0];
  const settings = { codec:"avc1.42E034", width, height, framerate:fps,
    bitrate:Math.max(200000, width * height * fps / 5), avc:{format:"avc"}, latencyMode:"quality" };
  if (!(await waitForMedia(VideoEncoder.isConfigSupported(settings), signal)).supported) throw new Error("No H.264 encoder");
  const output = [], canvas = new OffscreenCanvas(width,height);
  const ctx = canvas.getContext("2d", {alpha:false});
  let failure, description, frames = 0;
  const error = e => { failure = e; };
  const time = n => Math.round(n * 1e6 / fps);
  const encoder = new VideoEncoder({ error, output(chunk, meta) {
    if (meta.decoderConfig?.description) description = new Uint8Array(meta.decoderConfig.description);
    // WebKit may truncate 1041667 µs to 1041666 on a 24 fps clip.
    // Check the sequence here. The output durations still use exact MP4 ticks.
    if (!Number.isSafeInteger(chunk.timestamp) || Math.abs(chunk.timestamp - time(output.length)) > 1)
      return error(new Error("Unexpected encoder frame order"));
    output.push(append(buffers, chunk, ticks));
  }});
  try {
    encoder.configure(settings);
    for (const [i,clip] of clips.entries()) {
      signal?.throwIfAborted();
      progress?.(`combining clip ${i+1}/${clips.length}…`);
      const { samples } = clip.track;
      let shown = 0;
      const decoder = new VideoDecoder({ error, output(frame) {
        try {
          if (signal?.aborted || failure || shown++ < clip.drop) return;
          const w = frame.displayWidth, h = frame.displayHeight;
          if (w !== clip.track.width || h !== clip.track.height) throw new Error("Unexpected display size");
          if (w !== width || h !== height) {
            const scale = Math.min(width / w, height / h);
            ctx.fillRect(0,0,width,height);
            ctx.drawImage(frame,(width-w*scale)/2,(height-h*scale)/2,w*scale,h*scale);
          }
          const source = w === width && h === height ? frame : canvas;
          const next = new VideoFrame(source, { timestamp:time(frames), duration:time(frames+1)-time(frames) });
          try { encoder.encode(next, { keyFrame:shown === clip.drop + 1 }); }
          finally { next.close(); }
          frames++;
        } catch (e) { error(e); }
        finally { frame.close(); }
      }});
      try {
        decoder.configure(clip.config);
        const full = () => !failure && (decoder.decodeQueueSize > 8 || encoder.encodeQueueSize > 8);
        for (const [index,s] of samples.entries()) {
          signal?.throwIfAborted();
          // Limit memory on long shots. Never keep decoded frames in JS.
          if (full()) await waitForRoom(full, signal);
          if (failure) throw failure;
          const ts = time(index + (s.cts - samples[0].cts) / ticks);
          decoder.decode(new EncodedVideoChunk({timestamp:ts, type:s.sync ? "key" : "delta",
            data:clip.bytes.subarray(s.offset, s.offset+s.size)}));
        }
        await waitForMedia(decoder.flush(), signal, STALL_MS, () => shown);
        if (failure) throw failure;
        if (shown !== samples.length) throw new Error("Some frames did not decode");
      } finally { if (decoder.state !== "closed") decoder.close(); }
    }
    await waitForMedia(encoder.flush(), signal, STALL_MS, () => output.length);
  } finally { if (encoder.state !== "closed") encoder.close(); }
  if (failure) throw failure;
  if (output.length !== frames || !description) throw new Error("Incomplete video");
  const { box, fullbox, u16, u32 } = writer;
  const avc1 = box("avc1", new Uint8Array(6), u16(1), new Uint8Array(16),
    u16(width), u16(height), u32(0x480000), u32(0x480000), u32(0), u16(1),
    new Uint8Array(32), u16(24), u16(0xffff), box("avcC",description));
  return { kind:"video", width, height, timescale, samples:output,
    stsdRaw:fullbox("stsd",0,0,u32(1),avc1) };
}


async function encodeSound(clips, music, loop, duration, buffers, writer, signal) {
  const context = new OfflineAudioContext(2, Math.round(duration * RATE), RATE);
  let start = 0;
  for (const clip of clips) {
    signal?.throwIfAborted();
    const length = clip.count / clip.fps;
    if (music || clip.audio) {
      const src = context.createBufferSource();
      const data = music || clip.bytes;
      src.buffer = await waitForMedia(context.decodeAudioData(data.slice().buffer), signal);
      src.loop = !!music && loop;
      src.connect(context.destination);
      src.start(start, clip.drop / clip.fps, length);
    }
    start += length;
  }
  const mix = await waitForMedia(context.startRendering(), signal);
  const samples = [];
  let failure, preSkip;
  const encoder = new AudioEncoder({ error:e => { failure = e; }, output(chunk, meta) {
    const header = meta.decoderConfig?.description;
    if (header) preSkip = new DataView(header).getUint16(10, true); // OpusHead is little endian.
    const ticks = Math.min(960, mix.length - samples.length * 960);
    if (ticks > 0) samples.push(append(buffers, chunk, ticks));
  }});
  try {
    encoder.configure(opus);
    // One 20 ms Opus packet per block. The final packet may contain padding.
    const pcm = new Float32Array(1920);
    // A minute of audio is 3,000 packets. Submit at most 640 ms at a time.
    const full = () => !failure && encoder.encodeQueueSize >= 32;
    for (let offset = 0; offset < mix.length; offset += 960) {
      signal?.throwIfAborted();
      if (full()) await waitForRoom(full, signal);
      if (failure) throw failure;
      pcm.fill(0);
      for (let c = 0; c < 2; c++) mix.copyFromChannel(pcm.subarray(960*c,960*(c+1)), c, offset);
      const data = new AudioData({ format:"f32-planar", sampleRate:RATE, numberOfFrames:960, numberOfChannels:2,
        timestamp:offset * 1e6 / RATE, data:pcm });
      try { encoder.encode(data); } finally { data.close(); }
    }
    await waitForMedia(encoder.flush(), signal, STALL_MS, () => samples.length);
  } finally { if (encoder.state !== "closed") encoder.close(); }
  if (failure) throw failure;
  if (preSkip == null || samples.length !== Math.ceil(mix.length / 960)) throw new Error("Incomplete audio");
  // Stereo mapping family 0. https://opus-codec.org/docs/opus_in_isobmff.html
  const { box, fullbox, u16, u32 } = writer;
  const dOps = box("dOps", Uint8Array.of(0,2), u16(preSkip), u32(RATE), u16(0), Uint8Array.of(0));
  const entry = box("Opus", new Uint8Array(6), u16(1), new Uint8Array(8),
    u16(2), u16(16), u32(0), u32(RATE*65536), dOps);
  return { kind:"audio", timescale:RATE, stsdRaw:fullbox("stsd",0,0,u32(1),entry), samples };
}

/** Return a timed MP4, or null when this job needs the real-time recorder. */
async function editMp4Timeline(mp4, inputs, { dedup, music, loop, signal, onProgress } = {}) {
  signal?.throwIfAborted();
  if (!inputs.length || !globalThis.VideoDecoder || !globalThis.VideoEncoder || !globalThis.OffscreenCanvas ||
      inputs.reduce((sum,b) => sum+b.length, music?.length || 0) > 64 * 1024 * 1024) return null;
  const clips = inputs.map((b,i) => indexClip(mp4, b, dedup && i > 0));
  const { fps,track } = clips[0];
  const duration = clips.reduce((sum,c) => sum + c.count / c.fps, 0);
  if (duration > 60 || clips.some(c => c.fps !== fps)) return null;
  if (!music) for (const c of clips) {
    c.audio = mp4.parseMp4(c.bytes).tracks.some(t => t.kind === "audio");
  }
  // A soundtrack can reuse one picture track with no leading edit.
  if (music && (clips.length !== 1 || track.samples[0].cts !== 0)) return null;
  const buffers = [], tracks = [];
  if (music || clips.some(c => c.audio)) {
    if (!globalThis.AudioEncoder || !document.createElement("video").canPlayType('video/mp4;codecs="avc1.42E01E,opus"') ||
        !(await waitForMedia(AudioEncoder.isConfigSupported(opus), signal)).supported) return null;
    tracks.push(await encodeSound(clips, music, !!loop, duration, buffers, mp4.writer, signal));
  }
  if (music) {
    // Soundtrack can retain the picture without a second generation loss.
    const bufIdx = buffers.push(inputs[0])-1;
    for (const s of track.samples) s.bufIdx = bufIdx;
    tracks.unshift(track);
  } else {
    tracks.unshift(await encodeShots(clips, buffers, mp4.writer, signal, onProgress));
  }
  signal?.throwIfAborted();
  return mp4.writer.writeMp4(buffers, tracks);
}

__x.MediaStallError = MediaStallError; __x.waitForMedia = waitForMedia; __x.editMp4Timeline = editMp4Timeline;
});
__def("prompt-caps.mjs", function (__x, __req) {
/**
 * Prompt length caps — the wired prompt nobody can shorten.
 *
 * Many image and video models reject an over-long prompt at NanoGPT's route, before the provider is
 * called and before anything is charged:
 *
 *     400 {"error":"Your prompt is too long for Qwen Image 3. Please shorten it to 800 characters
 *          or less (current: 831 characters).","code":"prompt_too_long"}
 *
 * Free, but a dead end. In a graph the prompt is generated, not typed — an LLM node writes it and a
 * wire carries it into the image node — so "please shorten it" names something no caller controls
 * directly. For a headless or agent-driven run that's the whole workflow lost to a limit nobody was
 * told about.
 *
 * So: trim it to fit at a sentence boundary (fitPromptText) and REPORT it — a `prompt-trimmed`
 * progress event plus a process warning. A silent trim would be a bug; the report is what makes the
 * trim defensible. A cap we didn't know is learned from the live 400 (promptCapFromError) and kept
 * on the Workflow, so a retry states the limit instead of rediscovering it.
 *
 * What this deliberately does NOT do is edit the graph's own prompts to avoid the trim. An llm
 * node's system prompt goes to the model exactly as its author wrote it — injecting a "keep it
 * under N characters" directive on their behalf would silently change what their workflow produces.
 *
 * The image/video catalogs advertise no prompt limit at all (checked live 2026-07-26), hence the
 * probed table below. Audio's caps ARE catalog metadata (supported_parameters.max_chars) and are
 * read from the opt-in catalog instead — never listed here. Absent id = no cap found, or never
 * probed: unknown stays unconstrained, matching this library's permissive-gate rule everywhere else.
 *
 * Table generated by nanoodle's scripts/probe-prompt-caps.mjs; keep it in step with the copies in
 * nanoodle's index.html / play.html.
 */
const { catItem, modelId } = __req("catalog.mjs");
const { ruleFor } = __req("model-rules.mjs");

const PROMPT_CAPS = {
  generated: "2026-07-26",
  image: {
    "step-image-edit-2": 512,
    "qwen-image-3": 800,
    "z-image-turbo": 1200,
    "z-image-turbo-image-to-image": 1200,
    "z-image-turbo-lora": 1200,
    "2dn-pony-v2": 3000,
    "aniflatmix-anime": 3000,
    "aniflatmix-anime-sfwnsfw": 3000,
    "animagine-xl-31": 3000,
    "artiwaifu-diffusion": 3000,
    "atomix-xl": 3000,
    "boltning": 3000,
    "crystal-clear-xl": 3000,
    "crystal-clear-xlightning": 3000,
    "cyberrealistic-pony-v9": 3000,
    "cyberrealistic-xl": 3000,
    "dreamshaper-v1": 3000,
    "dreamshaper-xl": 3000,
    "fluently-xl": 3000,
    "flux-schnell": 3000,
    "hassaku-hentai": 3000,
    "hidream": 3000,
    "hidream-i1-fast": 3000,
    "ideogram:4@0": 3000,
    "infinite-illustrious": 3000,
    "juggernaut-lightning-flux": 3000,
    "juggernaut-pro-flux": 3000,
    "juggernaut-z": 3000,
    "miusmius-xl": 3000,
    "nsfw-gen-illustrious": 3000,
    "persona:376130@2456367": 3000,
    "pixelwave": 3000,
    "proteus": 3000,
    "prunaai:1@1": 3000,
    "qwen-image": 3000,
    "realpony-xl": 3000,
    "rev-animated": 3000,
    "riverflow-2-fast": 3000,
    "riverflow-2-max": 3000,
    "riverflow-2-standard": 3000,
    "runware:106@1": 3000,
    "runware:107@1": 3000,
    "stable-diffusion-xl-turbo": 3000,
    "stoiqo-new-reality": 3000,
    "wai-illustrious-sdxl": 3000,
  },
  video: {
    "minimax-hailuo-02": 2000,
    "lightricks-ltx-2-fast": 3000,
  },
};

// node type → which catalog its model comes from. Same split as estimate.mjs's PRICE_KIND, minus
// the types that take no prompt (transcribe) — chat is present so promptCap can say "no" for it:
// an LLM's own limit is tokens, and it is never the node being fitted.
const CAP_KIND = {
  llm: "chat", vision: "chat", game: "chat", draw2d: "chat", build3d: "chat",
  image: "image", edit: "image", inpaint: "image",
  tvideo: "video", ivideo: "video", vedit: "video", lipsync: "video",
  music: "audio", remix: "audio", tts: "audio",
};

/**
 * The prompt character cap for a node, or null when the model has none / we don't know one.
 * `learned` (a Map of "kind:id" → cap) wins over the table: it came from this account hitting this
 * model today, and the table is a snapshot.
 */
function promptCap(node, { catalog, learned } = {}) {
  const kind = CAP_KIND[node && node.type];
  const id = node && modelId(node);
  if (!kind || !id || kind === "chat") return null;
  const hit = learned && learned.get(kind + ":" + id);
  if (hit) return hit;
  if (kind === "audio") {
    const m = catItem(catalog, "audio", id);
    return (m && m.supported_parameters && m.supported_parameters.max_chars) || null;
  }
  return ruleFor(PROMPT_CAPS[kind], id) || null;
}

/**
 * Cut to the last sentence end inside the cap, then the last word — never mid-word, and never below
 * 70% of the cap, where honouring a boundary would throw away more than the overflow did.
 */
function fitPromptText(s, cap) {
  if (s.length <= cap) return s;
  // Never end on half of a surrogate pair, such as an emoji.
  const end = /[\uD800-\uDBFF]/.test(s[cap - 1]) ? cap - 1 : cap;
  const head = s.slice(0, end), floor = Math.floor(cap * 0.7);
  const sent = Math.max(head.lastIndexOf(". "), head.lastIndexOf("! "), head.lastIndexOf("? "), head.lastIndexOf("\n"));
  if (sent >= floor) return head.slice(0, sent + 1).trim();
  const word = head.lastIndexOf(" ");
  return (word >= floor ? head.slice(0, word) : head).trim();
}

/**
 * Fit the prompt rather than lose the run to a 400 the caller can't act on. Returns
 * { fields, trimmed } — `trimmed` is non-null exactly when the caller owes the user an explanation,
 * and reporting it is not optional.
 */
function withFittedPrompt(node, fields, opts = {}) {
  const cap = promptCap({ ...node, fields }, opts);
  const p = fields && fields.prompt;
  if (!cap || typeof p !== "string" || p.length <= cap) return { fields, trimmed: null };
  const prompt = fitPromptText(p, cap);
  return { fields: { ...fields, prompt }, trimmed: { from: p.length, to: prompt.length, cap } };
}

/**
 * NanoGPT phrases the rejection three ways (all live-verified 2026-07-26):
 *   {"error":"…Please shorten it to 800 characters or less (current: 831 characters).","code":"prompt_too_long"}
 *   {"error":{"message":"…512 characters or less…","code":"prompt_too_long"}}   ← nested
 *   {"error":"Prompt is too long. Please keep it under 3000 characters."}        ← no code at all
 * so match the sentence, not the envelope. "current: N" is deliberately unmatched — that's the
 * length we SENT, and learning it as the cap would grow the limit with every failure.
 */
const PROMPT_TOO_LONG_RE = /(?:shorten (?:it )?to|keep it under|at most|maximum of|limit of)\s*([\d,]{2,})\s*characters/i;

const isPromptTooLong = (msg) => /prompt_too_long/i.test(String(msg || "")) || /prompt is too long/i.test(String(msg || ""));

function promptCapFromError(msg) {
  const m = PROMPT_TOO_LONG_RE.exec(String(msg || ""));
  const v = m ? +m[1].replace(/,/g, "") : 0;
  return v > 0 ? v : null;
}

/** Bank a cap learned from a live rejection. Returns true when it's new information. */
function learnPromptCap(learned, node, msg) {
  const cap = promptCapFromError(msg);
  const kind = CAP_KIND[node && node.type];
  const id = node && modelId(node);
  if (!cap || !kind || !id || learned.get(kind + ":" + id) === cap) return false;
  learned.set(kind + ":" + id, cap);
  return true;
}

__x.PROMPT_CAPS = PROMPT_CAPS; __x.promptCap = promptCap; __x.fitPromptText = fitPromptText; __x.withFittedPrompt = withFittedPrompt; __x.isPromptTooLong = isPromptTooLong; __x.promptCapFromError = promptCapFromError; __x.learnPromptCap = learnPromptCap;
});
__def("ffmpeg.mjs", function (__x, __req) {
/**
 * ffmpeg and ffprobe: finding them, running them in a private folder, and choosing an H.264 encoder.
 * What they are asked to do is in image-ops, audio-ops, video-ops and render3d.
 *
 * Node builtins load on first use, so importing this in a browser is harmless.
 */
const { abortReason, throwIfAborted } = __req("deadline.mjs");
const { NanoodleError } = __req("errors.mjs");
const { sniffMime } = __req("media.mjs");

const STDOUT_MAX = 32 * 1024 * 1024;
const STDERR_TAIL = 64 * 1024;
const PROGRAM_TIMEOUT_MS = 120_000;
const TEMP_PREFIX = "nanoodle-media-";

let cp, fsp, os, path, loading;
function builtins() {
  return loading ??= Promise.all([
    import("node:child_process"), import("node:fs/promises"), import("node:os"), import("node:path"),
  ]).then((modules) => { [cp, fsp, os, path] = modules; });
}

/* ---------- files ---------- */

/** Give work(dir) a folder of its own, which is gone when it settles. */
async function withTemp(work) {
  await builtins();
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), TEMP_PREFIX));
  try { return await work(dir); }
  finally { await fsp.rm(dir, { recursive: true, force: true }).catch(() => {}); }
}

const EXTENSIONS = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif",
  "audio/wav": "wav", "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/flac": "flac",
  "video/mp4": "mp4", "video/webm": "webm",
};

/** Write one input and return its path. The bytes decide the extension; `url` only helps with unknown ones. */
async function writeInput(dir, name, bytes, url = "") {
  await builtins();
  const known = EXTENSIONS[sniffMime(bytes)];
  const named = !known && /^https?:/i.test(url) && /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(url)?.[1].toLowerCase();
  const file = path.join(dir, `${name}.${known || named || "bin"}`);
  await fsp.writeFile(file, bytes);
  return file;
}

/** Read what a program wrote. */
const readOutput = (file) => fsp.readFile(file);

/* ---------- programs ---------- */

/** Full path of a program on PATH, or null. */
async function findProgram(name) {
  await builtins();
  const extensions = process.platform === "win32" ? (process.env.PATHEXT || ".EXE").split(";") : [""];
  for (const dir of (process.env.PATH || "").split(path.delimiter).filter(Boolean)) {
    for (const ext of extensions) {
      const file = path.join(dir, name + ext);
      try {
        await fsp.access(file, fsp.constants.X_OK);
        if ((await fsp.stat(file)).isFile()) return file;
      } catch { /* look further */ }
    }
  }
  return null;
}

function missingProgram(name) {
  return new NanoodleError(`local media nodes need ffmpeg on PATH (not found: ${name}). ` +
    "Install ffmpeg, or run this graph in the nanoodle browser app.", { code: "missing-tool" });
}

// Temporary folders have a new name every time and mean nothing to a reader.
const TEMP_PATH = new RegExp(`[^\\s'"\\[]*${TEMP_PREFIX}[^/\\\\\\s'"]+[/\\\\]`, "g");

/**
 * Run a program to its end and return what it printed. When the signal aborts or the time is up it
 * is killed, and the promise settles once it is gone, so its folder can be removed.
 */
async function runProgram(name, args, { signal, timeoutMs = PROGRAM_TIMEOUT_MS, cwd } = {}) {
  await builtins();
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    const child = cp.spawn(name, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    const out = [];
    let outBytes = 0, err = Buffer.alloc(0), stopped = null;
    const stop = (reason) => { stopped ??= reason; child.kill("SIGKILL"); };
    const onAbort = () => stop(abortReason(signal));
    const timer = setTimeout(() => stop(new NanoodleError(`${name} timed out after ${timeoutMs}ms`, { code: "timeout" })), timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    const settle = (finish) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      finish();
    };
    child.stdout.on("data", (part) => {
      if (outBytes < STDOUT_MAX) out.push(part.subarray(0, STDOUT_MAX - outBytes));
      outBytes += part.length;
    });
    child.stderr.on("data", (part) => { err = Buffer.concat([err, part]).subarray(-STDERR_TAIL); });
    child.on("error", (e) => {
      if (child.pid !== undefined) return; // a failed kill; the exit still comes
      settle(() => reject(e.code === "ENOENT" ? missingProgram(name)
        : new NanoodleError(`could not start ${name} (${e.code || e.message})`, { code: "missing-tool", cause: e })));
    });
    // A killed program may leave a grandchild holding its pipes open, so do not wait for "close" then.
    child.on("exit", () => {
      if (!stopped) return;
      child.stdout.destroy();
      child.stderr.destroy();
      settle(() => reject(stopped));
    });
    child.on("close", (status, killedBy) => settle(() => {
      if (stopped) return reject(stopped);
      if (status === 0) return resolve(Buffer.concat(out).toString("utf8"));
      const said = err.toString("utf8").replace(TEMP_PATH, "").trim().slice(-400);
      reject(new NanoodleError(`${name} failed (exit ${status ?? killedBy}): ${said || "no message"}`, { code: "media-failed" }));
    }));
  });
}

/**
 * ffmpeg reads a % anywhere in the path of a picture as the place of a frame number. When the
 * temporary folder has one in its own path, work inside it and name its files without the folder.
 */
function insideFolder(args) {
  const [dir] = args.map((arg) => new RegExp(`^.*${TEMP_PREFIX}[^/\\\\]+(?=[/\\\\])`).exec(arg)?.[0]).filter(Boolean);
  if (!dir?.includes("%")) return { args };
  return { cwd: dir, args: args.map((arg) => (arg.startsWith(dir) ? arg.slice(dir.length + 1) : arg)) };
}

/** Run ffmpeg. Only errors are printed, so the message holds the cause and not the build banner. */
function ffmpeg(given, options) {
  const { args, cwd } = insideFolder(given);
  return runProgram("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { ...options, cwd });
}

/** Ask ffprobe about a file: its JSON answer. */
async function ffprobe(asked, file, options) {
  const { args, cwd } = insideFolder([...asked, "-of", "json", file]);
  const text = await runProgram("ffprobe", ["-v", "error", ...args], { ...options, cwd });
  try { return JSON.parse(text); }
  catch (e) { throw new NanoodleError("ffprobe gave no readable answer about this file", { code: "media-failed", cause: e }); }
}

/** Did the program end because it was told to, or because it is not there? Then no other way of asking helps. */
function isFinal(error) {
  return error?.code !== "media-failed";
}

/* ---------- H.264 ---------- */

// Encoders without a constant-quality mode we can rely on get a bit rate that suits the picture.
const byBitrate = (name) => ({ width = 1280, height = 720, fps = 30 }) =>
  ["-c:v", name, "-b:v", String(Math.round(Math.max(1e6, width * height * fps * 0.5)))];

// In order of preference. The encoder list of a build says nothing about whether one works on this
// computer, so each is tried. "libopenh264" alone aims at a fixed 2 Mbit/s, which ruins large pictures.
const H264_ENCODERS = [
  { name: "libx264", args: ({ crf = 18, preset }) => ["-c:v", "libx264", ...(preset ? ["-preset", preset] : []), "-crf", String(crf)] },
  { name: "libopenh264", args: () => ["-c:v", "libopenh264", "-rc_mode", "off"] },
  { name: "libopenh264", args: byBitrate("libopenh264") }, // ffmpeg builds from before rc_mode
  ...["h264_videotoolbox", "h264_mf", "h264_nvenc", "h264_qsv", "h264_amf"].map((name) => ({ name, args: byBitrate(name) })),
];
const TRY_TIMEOUT_MS = 20_000;

async function firstWorkingEncoder(signal) {
  for (const encoder of H264_ENCODERS) {
    try {
      await ffmpeg(["-f", "lavfi", "-i", "color=s=256x256:d=0.1", "-frames:v", "1", "-pix_fmt", "yuv420p",
        ...encoder.args({ preset: "ultrafast" }), "-f", "null", "-"], { signal, timeoutMs: TRY_TIMEOUT_MS });
      return encoder;
    } catch (e) {
      if (isFinal(e)) throw e;
    }
  }
  const tried = [...new Set(H264_ENCODERS.map((e) => e.name))].join(", ");
  throw new NanoodleError(`this ffmpeg has no working H.264 encoder (tried ${tried}). Install an ffmpeg build with libx264.`, { code: "missing-tool" });
}

/** ffmpeg file → the search for its encoder, shared by the steps that need it at the same time. */
const searches = new Map();

/**
 * Arguments that encode H.264 with this computer's ffmpeg.
 * @param {{ crf?: number, preset?: string, width?: number, height?: number, fps?: number }} want
 *   crf and preset are for libx264. The size and rate are for encoders that need a bit rate.
 */
async function h264Args(want = {}, { signal } = {}) {
  throwIfAborted(signal);
  const file = await findProgram("ffmpeg");
  if (!file) throw missingProgram("ffmpeg");
  const key = `${file} ${(await fsp.stat(file)).mtimeMs}`; // a replaced ffmpeg is a new one
  throwIfAborted(signal); // an abort during the lookup would not reach the listener below
  let search = searches.get(key);
  const forget = () => { if (searches.get(key) === search) searches.delete(key); };
  if (!search) {
    const controller = new AbortController();
    search = { controller, waiting: 0, settled: false, found: firstWorkingEncoder(controller.signal) };
    searches.set(key, search);
    // A failure to find out is not an answer to keep.
    search.found.then(() => { search.settled = true; }, (e) => {
      search.settled = true;
      if (e.code !== "missing-tool") forget();
    });
  }
  search.waiting++;
  let onAbort;
  const aborted = new Promise((_, reject) => { onAbort = () => reject(abortReason(signal)); });
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    return (await Promise.race([search.found, aborted])).args(want);
  } finally {
    signal?.removeEventListener("abort", onAbort);
    // Nobody is left to use the answer: stop the program instead of leaving it behind.
    if (--search.waiting === 0 && !search.settled) {
      forget();
      search.controller.abort();
    }
  }
}

__x.withTemp = withTemp; __x.writeInput = writeInput; __x.readOutput = readOutput; __x.findProgram = findProgram; __x.missingProgram = missingProgram; __x.runProgram = runProgram; __x.ffmpeg = ffmpeg; __x.ffprobe = ffprobe; __x.isFinal = isFinal; __x.h264Args = h264Args;
});
__def("render3d-plan.mjs", function (__x, __req) {
/**
 * What a Render 3D step asks for, read and checked without a browser, so that a run can refuse a
 * bad size or length before it pays for the model. render3d.mjs does the drawing.
 */
const { NanoodleError } = __req("errors.mjs");
const { jsNumber } = __req("values.mjs");

const MIN_SIDE = 16, MAX_SIDE = 2048, MAX_FRAMES = 240, MAX_VIDEO_PIXELS = 200_000_000;
const AXES = ["x", "y", "z"];

const badSetting = (message) => new NanoodleError(message, { code: "invalid-setting" });
const text = (value) => (value == null ? "" : String(value).trim());
/** A part or clip given by number or by name. */
const nameOrIndex = (value) => (/^-?\d+$/.test(value) ? parseInt(value, 10) : value);

/** Node fields (strings) → scene fields (typed). */
function render3dSceneFields(fields = {}) {
  const num = (field, fallback) => jsNumber(fields[field]) ?? fallback;
  const out = {
    azimuth: num("azimuth", 35),
    elevation: num("elevation", 18),
    distance: num("distance", 1.9),
    width: Math.max(MIN_SIDE, Math.round(num("width", 800))),
    height: Math.max(MIN_SIDE, Math.round(num("height", 600))),
    background: fields.background || "dark",
    explode: num("explode", 0),
    animTime: num("animTime", 0),
  };
  const axis = text(fields.clipAxis);
  if (axis && axis !== "none") {
    if (!AXES.includes(axis)) throw badSetting("render3d clipAxis must be none, x, y or z");
    out.clipAxis = axis;
    out.clipPos = num("clipPos", 0);
  }
  if (text(fields.isolate)) out.isolate = nameOrIndex(text(fields.isolate));
  if (text(fields.animClip)) out.animClip = nameOrIndex(text(fields.animClip));
  return out;
}

/** The fields render3dPlan decides by. */
const RENDER3D_CHECKED = ["mode", "width", "height", "clipAxis", "fps", "duration"];

/** Scene, mode and frames of a render, or an invalid-setting error. */
function render3dPlan(fields = {}) {
  const scene = render3dSceneFields(fields);
  const { width, height } = scene;
  if (width > MAX_SIDE || height > MAX_SIDE) throw badSetting(`render3d dimensions must be ${MIN_SIDE}–${MAX_SIDE} pixels`);
  if (fields.mode !== "video") return { mode: "image", scene };
  const fps = Math.round(jsNumber(fields.fps) ?? 24), duration = jsNumber(fields.duration) ?? 2;
  const frames = Math.round(fps * duration);
  if (fps < 1 || fps > 60 || duration < 0.1 || duration > 10 || frames > MAX_FRAMES ||
      width * height * frames > MAX_VIDEO_PIXELS || width % 2 || height % 2) {
    throw badSetting("render3d video needs even dimensions, 1–60 fps, 0.1–10 seconds, at most 240 frames and 200 million pixels");
  }
  if (fps * duration < 1) throw badSetting("render3d video duration must be at least one frame at the selected fps");
  return {
    mode: "video", scene, fps, duration, frames,
    turntable: jsNumber(fields.turntable) ?? 360,
    clipSweep: fields.clipSweep === true || fields.clipSweep === "true",
  };
}

__x.render3dSceneFields = render3dSceneFields; __x.RENDER3D_CHECKED = RENDER3D_CHECKED; __x.render3dPlan = render3dPlan;
});
__def("sprite-projection.mjs", function (__x, __req) {
const { NanoodleError } = __req("errors.mjs");
const { CHARACTER_SLICE_DEFAULTS } = __req("sprite-slices.mjs");

function number(fields, key, fallback, min, max, integer = false) {
  const value = fields[key] == null || fields[key] === "" ? fallback : Number(fields[key]);
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value)))
    throw new NanoodleError(
      key + " must be " + (integer ? "an integer " : "") + "between " + min + " and " + max + ".",
      { code: "invalid-setting" },
    );
  return value;
}

/** What a Slice 3D step asks for, checked: { size, layers, palette, frames }. */
function slicePlan(fields) {
  const defaults = fields.preset === "character" ? CHARACTER_SLICE_DEFAULTS : {};
  return {
    size: number(fields, "resolution", defaults.resolution ?? 48, 16, 128, true),
    layers: number(fields, "slices", defaults.slices ?? 48, 8, 128, true),
    palette: number(fields, "palette", defaults.palette ?? 16, 0, 64, true),
    frames: number(fields, "frames", 1, 1, 64, true),
  };
}

/** How a sheet is looked at, checked: { pitch, scale, spacing }. */
function viewSettings(fields) {
  return {
    pitch: number(fields, "pitch", 30, 0, 90),
    scale: number(fields, "scale", 3, 1, 8),
    spacing: number(fields, "spacing", 1, 0, 4),
  };
}
const startYaw = (fields) => number(fields, "yaw", 35, -3600, 3600);

function viewPlan(sheet, fields) {
  const tile = sheet.height,
    layers = sheet.width / tile;
  if (!Number.isInteger(layers) || layers < 8 || layers > 128 || tile < 16 || tile > 128)
    throw new Error("Expected a horizontal Slice 3D sheet with 8–128 square tiles of 16–128 pixels.");
  const settings = viewSettings(fields);
  const pitch = (settings.pitch * Math.PI) / 180, { scale } = settings;
  const spacing = (settings.spacing * (tile - 2)) / layers;
  const rise = spacing * Math.cos(pitch),
    squash = Math.max(1 / tile, Math.sin(pitch));
  // Fixed even bounds for every yaw, including both turntable endpoints.
  const floor = tile * Math.SQRT2;
  const w = 2 * Math.ceil((floor * scale + 4) / 2),
    h = 2 * Math.ceil(((floor * squash + rise * (layers - 1)) * scale + 4) / 2);
  return { tile, layers, scale, rise, squash, w, h };
}

// Scan transparency once per sheet. Empty sky and empty layers are common in a sliced mesh.
function occupiedLayers(sheet, plan) {
  const { tile, layers, rise, scale, h } = plan;
  const result = [];
  for (let layer = 0; layer < layers; layer++) {
    let left = tile, top = tile, right = 0, bottom = 0;
    for (let y = 0; y < tile; y++) {
      let alpha = (y * sheet.width + layer * tile) * 4 + 3;
      for (let x = 0; x < tile; x++, alpha += 4) {
        if (!sheet.data[alpha]) continue;
        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        top = Math.min(top, y);
        bottom = y + 1;
      }
    }
    if (right === 0) continue;
    result.push({
      offset: layer * tile,
      x: (left + right - tile) / 2, y: (top + bottom - tile) / 2,
      halfWidth: (right - left) / 2, halfHeight: (bottom - top) / 2,
      cy: h / 2 + ((layers - 1) / 2 - layer) * rise * scale,
    });
  }
  return result;
}

// Invert the orthographic transform at each output pixel center, then composite
// layers in ground-to-top order. draw() can be reused for every turntable angle.
function softwareView(sheet, fields) {
  const plan = viewPlan(sheet, fields);
  const { tile, scale, squash, w, h } = plan;
  const layers = occupiedLayers(sheet, plan);
  return function draw(yaw) {
    const data = new Uint8ClampedArray(w * h * 4);
    const angle = (yaw * Math.PI) / 180, c = Math.cos(angle), s = Math.sin(angle);
    const cosX = new Float64Array(w), sinX = new Float64Array(w);
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / scale;
      cosX[x] = c * dx;
      sinX[x] = -s * dx;
    }
    for (const layer of layers) {
      const cx = w / 2 + scale * (c * layer.x - s * layer.y);
      const cy = layer.cy + scale * squash * (s * layer.x + c * layer.y);
      const rx = scale * (Math.abs(c) * layer.halfWidth + Math.abs(s) * layer.halfHeight);
      const ry = scale * squash * (Math.abs(s) * layer.halfWidth + Math.abs(c) * layer.halfHeight);
      const left = Math.max(0, Math.floor(cx - rx)), right = Math.min(w, Math.ceil(cx + rx));
      const top = Math.max(0, Math.floor(cy - ry)), bottom = Math.min(h, Math.ceil(cy + ry));
      for (let y = top; y < bottom; y++) {
        const dy = (y + 0.5 - layer.cy) / (scale * squash);
        const sinY = s * dy, cosY = c * dy;
        for (let x = left; x < right; x++) {
          const u = Math.floor(cosX[x] + sinY + tile / 2), v = Math.floor(sinX[x] + cosY + tile / 2);
          if (u < 0 || u >= tile || v < 0 || v >= tile) continue;
          const src = (v * sheet.width + layer.offset + u) * 4, alpha = sheet.data[src + 3];
          if (!alpha) continue;
          const dst = (y * w + x) * 4;
          if (alpha === 255 || !data[dst + 3]) {
            data[dst] = sheet.data[src];
            data[dst + 1] = sheet.data[src + 1];
            data[dst + 2] = sheet.data[src + 2];
            data[dst + 3] = alpha;
          } else {
            const under = data[dst + 3] * (1 - alpha / 255), a = alpha + under;
            for (let k = 0; k < 3; k++)
              data[dst + k] = (sheet.data[src + k] * alpha + data[dst + k] * under) / a;
            data[dst + 3] = a;
          }
        }
      }
    }
    return { width: w, height: h, data };
  };
}

function flag(value, fallback) {
  return value == null ? fallback : value === true || value === "true";
}
function turntablePlan(fields) {
  const fps = number(fields, "fps", 24, 1, 60, true),
    duration = number(fields, "duration", 3, 0.25, 30);
  const from = number(fields, "yawStart", 0, -3600, 3600),
    to = number(fields, "yawEnd", 360, -3600, 3600);
  return { fps, duration, from, to, count: Math.max(2, Math.round(fps * duration)) };
}

__x.number = number; __x.slicePlan = slicePlan; __x.viewSettings = viewSettings; __x.startYaw = startYaw; __x.viewPlan = viewPlan; __x.softwareView = softwareView; __x.flag = flag; __x.turntablePlan = turntablePlan;
});
__def("sprite-video.mjs", function (__x, __req) {
// A small H.264 Baseline encoder for software-rendered pixel art. I_PCM
// preserves changed macroblocks; P_Skip cheaply repeats stationary areas.
// These are standard H.264 macroblock types. MP4CAT supplies the container.
const { MP4CAT } = __req("mp4cat.mjs");

const GOP = 60;
const BLOCK_BYTES = 16 * 16 + 2 * 8 * 8;

class Bits {
  constructor() {
    this.buffer = new Uint8Array(128);
    this.size = 0;
    this.partial = 0;
    this.used = 0;
  }

  reserve(count) {
    if (this.size + count <= this.buffer.length) return;
    const next = new Uint8Array(Math.max(this.buffer.length * 2, this.size + count));
    next.set(this.buffer.subarray(0, this.size));
    this.buffer = next;
  }

  bit(value) {
    this.partial = (this.partial << 1) | Number(value);
    if (++this.used === 8) this.align();
  }

  align() {
    if (!this.used) return;
    this.reserve(1);
    this.buffer[this.size++] = this.partial << (8 - this.used);
    this.partial = 0;
    this.used = 0;
  }

  uint(value, length) {
    for (let i = length - 1; i >= 0; i--) this.bit((value >>> i) & 1);
  }

  ue(value) {
    const code = value + 1;
    const length = 32 - Math.clz32(code);
    this.uint(0, length - 1);
    this.uint(code, length);
  }

  bytes(bytes) {
    this.align();
    this.reserve(bytes.length);
    this.buffer.set(bytes, this.size);
    this.size += bytes.length;
  }

  finish() {
    this.bit(1);
    this.align();
    return this.buffer.subarray(0, this.size);
  }
}

// H.264 7.4.1: escape start-code emulation even inside raw PCM. MP4 video
// samples carry a four-byte length; avcC stores the parameter sets separately.
function nal(header, rbsp, lengthPrefixed = false) {
  let extra = 0, zeros = 0;
  for (const b of rbsp) {
    if (zeros === 2 && b <= 3) { extra++; zeros = 0; }
    zeros = b === 0 ? zeros + 1 : 0;
  }
  const length = 1 + rbsp.length + extra;
  const out = new Uint8Array((lengthPrefixed ? 4 : 0) + length);
  let pos = lengthPrefixed ? 4 : 0;
  if (lengthPrefixed) new DataView(out.buffer).setUint32(0, length);
  out[pos++] = header;
  if (!extra) {
    out.set(rbsp, pos);
    return out;
  }
  zeros = 0;
  for (const b of rbsp) {
    if (zeros === 2 && b <= 3) { out[pos++] = 3; zeros = 0; }
    out[pos++] = b;
    zeros = b === 0 ? zeros + 1 : 0;
  }
  return out;
}

// Annex A, Tables A-1/A-2: frame size in macroblocks, MB/s, baseline kb/s.
// Start at level 3, supported by conventional mobile and desktop AVC players.
function avcLevel(cols, rows, fps, kbps) {
  const levels = [
    [30, 1620, 40500, 10000], [31, 3600, 108000, 14000], [32, 5120, 216000, 20000],
    [40, 8192, 245760, 20000], [41, 8192, 245760, 50000], [42, 8704, 522240, 50000],
    [50, 22080, 589824, 135000], [51, 36864, 983040, 240000], [52, 36864, 2073600, 240000],
    [60, 139264, 4177920, 240000], [61, 139264, 8355840, 480000], [62, 139264, 16711680, 800000],
  ];
  const blocks = cols * rows;
  const level = levels.find(([, fs, mbps, br]) => blocks <= fs && Math.max(cols, rows) ** 2 <= 8 * fs &&
    blocks * fps <= mbps && kbps <= br);
  if (!level) throw new Error("Sprite video exceeds H.264 Baseline level limits.");
  return level[0];
}

function parameterSets(width, height, cols, rows, level) {
  const s = new Bits();
  s.bytes(Uint8Array.of(66, 0xc0, level));
  s.ue(0); s.ue(0); s.ue(2); s.ue(1); // SPS id, four frame_num bits, POC type 2, one reference
  s.bit(0); s.ue(cols - 1); s.ue(rows - 1);
  s.bit(1); s.bit(1);                 // progressive, direct_8x8_inference
  const right = (cols * 16 - width) / 2;
  const bottom = (rows * 16 - height) / 2;
  s.bit(!!(right || bottom));
  if (right || bottom) { s.ue(0); s.ue(right); s.ue(0); s.ue(bottom); }
  // Square pixels, limited-range BT.601 matrix applied to sRGB primaries
  // and transfer. Explicit metadata keeps large and small clips consistent.
  s.bit(1);                            // VUI present
  s.bit(1); s.uint(1, 8);              // 1:1 sample aspect ratio
  s.bit(0);                            // no overscan information
  s.bit(1); s.uint(5, 3); s.bit(0); s.bit(1);
  s.uint(1, 8); s.uint(13, 8); s.uint(6, 8);
  s.bit(1); s.ue(1); s.ue(1);          // centred 2x2 chroma samples
  s.uint(0, 5);                        // timing, NAL/VCL HRD, pic_struct, restrictions
  const p = new Bits();
  p.ue(0); p.ue(0); p.bit(0); p.bit(0); // CAVLC, one slice group
  p.ue(0); p.ue(0); p.ue(0);
  p.bit(0); p.uint(0, 2);             // weighted prediction
  p.ue(0); p.ue(0); p.ue(0);         // signed Exp-Golomb zero QP offsets
  p.bit(1); p.bit(0); p.bit(0);       // deblock control present
  return [nal(0x67, s.finish()), nal(0x68, p.finish())];
}

// BT.601 limited-range Y'CbCr. Composite onto black before subsampling;
// repeat the outermost pixel for partial right/bottom macroblocks. Store
// each block contiguously in H.264's Y, Cb, Cr order for direct I_PCM writes.
function packBlocks(frame, cols, rows, blocks) {
  const { data, width, height } = frame;
  for (let by = 0; by < rows; by++) for (let bx = 0; bx < cols; bx++) {
    const start = (by * cols + bx) * BLOCK_BYTES;
    let chroma = 0;
    for (let y = 0; y < 16; y += 2) for (let x = 0; x < 16; x += 2) {
      let red = 0, green = 0, blue = 0;
      for (let dy = 0; dy < 2; dy++) {
        const sy = Math.min(by * 16 + y + dy, height - 1);
        for (let dx = 0; dx < 2; dx++) {
          const sx = Math.min(bx * 16 + x + dx, width - 1);
          const pixel = (sy * width + sx) * 4;
          const alpha = data[pixel + 3];
          let r = 0, g = 0, b = 0;
          if (alpha === 255) {
            r = data[pixel]; g = data[pixel + 1]; b = data[pixel + 2];
          } else if (alpha) {
            r = Math.floor((data[pixel] * alpha + 127) / 255);
            g = Math.floor((data[pixel + 1] * alpha + 127) / 255);
            b = Math.floor((data[pixel + 2] * alpha + 127) / 255);
          }
          blocks[start + (y + dy) * 16 + x + dx] = 16 + ((66 * r + 129 * g + 25 * b + 128) >> 8);
          red += r; green += g; blue += b;
        }
      }
      blocks[start + 256 + chroma] = 128 + ((-38 * red - 74 * green + 112 * blue + 512) >> 10);
      blocks[start + 320 + chroma] = 128 + ((112 * red - 94 * green - 18 * blue + 512) >> 10);
      chroma++;
    }
  }
}

// A flat block can use an Intra_16x16 directional prediction when its
// left or top neighbour is the same colour. No transform coefficients then
// need transmitting. Record a colour only when every sample matches.
function flatColor(words, offset) {
  const y = words[offset], cb = words[offset + 64], cr = words[offset + 80];
  if (y !== (y >>> 24) * 0x01010101 || cb !== (cb >>> 24) * 0x01010101 ||
      cr !== (cr >>> 24) * 0x01010101) return -1;
  for (let i = 1; i < 64; i++) if (words[offset + i] !== y) return -1;
  for (let i = 1; i < 16; i++) {
    if (words[offset + 64 + i] !== cb || words[offset + 80 + i] !== cr) return -1;
  }
  return ((y & 255) << 16) | ((cb & 255) << 8) | (cr & 255);
}

function encodeSlice(index, current, previous, cols) {
  const idr = index % GOP === 0;
  const s = new Bits();
  s.ue(0); s.ue(idr ? 2 : 0); s.ue(0); // first macroblock, I/P slice, PPS id
  s.uint((index % GOP) & 15, 4);
  if (idr) {
    s.ue(Math.floor(index / GOP) & 1);  // alternate idr_pic_id
    s.bit(0); s.bit(0);                // no_output_of_prior_pics, long_term_reference
  } else {
    s.bit(0); s.bit(0); s.bit(0);      // default reference list and sliding reference window
  }
  s.ue(0); s.ue(1);                    // zero QP delta, disabled deblocking (exact P_Skip)
  const curWords = new Uint32Array(current.buffer);
  const refWords = new Uint32Array(previous.buffer);
  const colors = new Int32Array(cols);
  const pcm = new Uint8Array(cols);
  let skipped = 0;
  for (let offset = 0, block = 0; offset < current.length; offset += BLOCK_BYTES, block++) {
    const x = block % cols;
    const hasLeft = x !== 0, hasTop = block >= cols;
    const color = flatColor(curWords, offset / 4);
    const matchLeft = color >= 0 && hasLeft && colors[x - 1] === color;
    const matchTop = color >= 0 && hasTop && colors[x] === color;
    colors[x] = color;
    if (!idr) {
      let word = offset / 4;
      const end = word + BLOCK_BYTES / 4;
      while (word < end && curWords[word] === refWords[word]) word++;
      if (word === end) { pcm[x] = 0; skipped++; continue; }
      s.ue(skipped);
      skipped = 0;
    }
    if (matchLeft || matchTop) {
      const horizontal = matchLeft;
      s.ue((idr ? 1 : 6) + Number(horizontal)); // zero AC/chroma, luma vertical or horizontal
      s.ue(horizontal ? 1 : 2);                 // chroma horizontal or vertical
      s.ue(0);                                 // no QP delta
      // A PCM neighbour contributes 16 to nC. With our only other modes
      // (skipped or zero residual), the CAVLC nC table is either 0 or >=8.
      if ((hasLeft && pcm[x - 1]) || (hasTop && pcm[x])) s.uint(3, 6);
      else s.bit(1);                           // coeff_token for zero luma DC coefficients
      pcm[x] = 0;
    } else {
      s.ue(idr ? 25 : 30);                    // I_PCM in the I/P mb_type tables
      s.bytes(current.subarray(offset, offset + BLOCK_BYTES));
      pcm[x] = 1;
    }
  }
  if (skipped) s.ue(skipped);
  return { bytes: nal(idr ? 0x65 : 0x41, s.finish(), true), sync: idr };
}

async function encodeSpriteMp4(frames, duration) {
  if (!(Number.isFinite(duration) && duration > 0)) throw new Error("Invalid sprite video duration.");
  let width, height, cols, rows, current, previous;
  const samples = [];
  let totalBytes = 0;
  for await (const frame of frames) {
    if (!samples.length) {
      ({ width, height } = frame);
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 2 || height < 2 ||
          width > 65534 || height > 65534 || (width & 1) || (height & 1))
        throw new Error("Sprite video requires even pixel dimensions.");
      cols = Math.ceil(width / 16); rows = Math.ceil(height / 16);
      current = new Uint8Array(cols * rows * BLOCK_BYTES);
      previous = new Uint8Array(current.length);
    }
    if (frame.width !== width || frame.height !== height || frame.data.length !== width * height * 4)
      throw new Error("Sprite video frames have inconsistent dimensions.");
    packBlocks(frame, cols, rows, current);
    const sample = encodeSlice(samples.length, current, previous, cols);
    samples.push(sample);
    totalBytes += sample.bytes.length;
    // One 32-bit chunk offset per frame. Reject before accumulating further
    // samples; muxTracks also checks the final layout before allocating it.
    if (totalBytes + 40 > 0xffffffff) throw new Error("Sprite video exceeds the 32-bit MP4 size limit.");
    [current, previous] = [previous, current];
  }
  if (!samples.length) throw new Error("Sprite video needs at least one frame.");
  const level = avcLevel(cols, rows, samples.length / duration, totalBytes * 8 / duration / 1000);
  return MP4CAT.muxAvc(samples, width, height, duration, ...parameterSets(width, height, cols, rows, level));
}

__x.encodeSpriteMp4 = encodeSpriteMp4;
});
__def("sprite-model.mjs", function (__x, __req) {
const { dataUrlBytes, sniffMime } = __req("media.mjs");

const { trs, unpackGlb } = __req("gltf-scene.mjs");
const { prepareClip } = __req("gltf-animation.mjs");
const { sceneNodes, readSkin, skinInfluences, skinMatrices, posedPositions } = __req("gltf-skin.mjs");

const decodeText = (bytes) => new TextDecoder().decode(bytes);
const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const glTypes = {
  5120: [1, "getInt8", 127],
  5121: [1, "getUint8", 255],
  5122: [2, "getInt16", 32767],
  5123: [2, "getUint16", 65535],
  5125: [4, "getUint32", 4294967295],
  5126: [4, "getFloat32", 1],
};

function unpack(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 4 || view.getUint32(0, true) !== 0x46546c67) {
    try {
      return { json: JSON.parse(decodeText(bytes)) };
    } catch {
      throw new Error("Expected a GLB, a self-contained glTF 2 mesh, or a Gaussian PLY.");
    }
  }
  return unpackGlb(bytes);
}

function embedded(uri) {
  if (!uri?.startsWith("data:"))
    throw new Error("External glTF buffers and images require a self-contained .gltf or .glb export.");
  return dataUrlBytes(uri);
}

async function triangleModel(bytes, imagePixels) {
  return (await trianglePoses(bytes, imagePixels)).pose(0);
}

async function trianglePoses(bytes, imagePixels, { clip = "", frames = 1 } = {}) {
  const { json, bin } = unpack(bytes);
  if (json?.asset?.version !== "2.0") throw new Error("Expected glTF 2.0.");
  const unsupported = (json.extensionsRequired || []).filter((name) => name !== "EXT_texture_webp");
  if (unsupported.length) throw new Error("Unsupported required glTF extensions: " + unsupported.join(", "));
  const buffers = (json.buffers || []).map((b, i) => {
    const data = b.uri ? embedded(b.uri).bytes : i === 0 && bin;
    if (!data || data.length < b.byteLength) throw new Error("Missing or truncated glTF buffer.");
    return data;
  });
  function bufferView(index) {
    const bv = json.bufferViews?.[index],
      buffer = buffers[bv?.buffer],
      start = bv?.byteOffset ?? 0;
    if (
      !buffer ||
      !Number.isSafeInteger(bv.byteLength) ||
      !Number.isSafeInteger(start) ||
      start < 0 ||
      bv.byteLength < 0 ||
      start + bv.byteLength > buffer.length
    )
      throw new Error("Invalid glTF buffer view.");
    if (bv.extensions?.EXT_meshopt_compression)
      throw new Error("Meshopt-compressed buffers are unsupported.");
    return buffer.subarray(start, start + bv.byteLength);
  }
  const cache = new Map();
  function accessor(index, shapes, count) {
    const a = json.accessors?.[index],
      spec = glTypes[a?.componentType];
    if (!spec || !shapes.includes(a.type)) throw new Error("Unsupported glTF accessor type.");
    if (!Number.isSafeInteger(a.count) || a.count < 1 || (count != null && a.count !== count))
      throw new Error("Invalid glTF accessor count.");
    if (cache.has(index)) return cache.get(index);
    const n = components[a.type],
      [size, get, max] = spec;
    function source(viewIndex, offset, stride, length, elements, bytes) {
      const buf = bufferView(viewIndex);
      if (
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        !Number.isSafeInteger(stride) ||
        stride < elements * bytes ||
        offset + (length - 1) * stride + elements * bytes > buf.length
      )
        throw new Error("Invalid glTF accessor bounds.");
      return new DataView(buf.buffer, buf.byteOffset + offset, buf.byteLength - offset);
    }
    function row(view, offset, data, output) {
      for (let c = 0; c < n; c++) {
        const v = view[get](offset + c * size, true);
        if (!Number.isFinite(v)) throw new Error("Non-finite glTF attribute.");
        data[output + c] = a.normalized ? Math.max(-1, v / max) : v;
      }
    }
    const stride = json.bufferViews?.[a.bufferView]?.byteStride ?? n * size;
    const base =
      a.bufferView == null ? null : source(a.bufferView, a.byteOffset ?? 0, stride, a.count, n, size);
    // Sparse-only accessors can expand far beyond the size of the uploaded file.
    if (!base && a.count * n > 16_777_216) throw new Error("glTF sparse accessor is too large.");
    const data = new Float64Array(n * a.count);
    if (base) for (let i = 0; i < a.count; i++) row(base, i * stride, data, i * n);
    if (a.sparse) {
      const { indices, values, count: length } = a.sparse;
      if (
        !Number.isSafeInteger(length) ||
        length < 1 ||
        length > a.count ||
        ![5121, 5123, 5125].includes(indices?.componentType) ||
        !values
      )
        throw new Error("Invalid glTF sparse accessor.");
      const [indexSize, indexGet] = glTypes[indices.componentType];
      const indicesView = source(
        indices.bufferView,
        indices.byteOffset ?? 0,
        indexSize,
        length,
        1,
        indexSize,
      );
      const valuesView = source(values.bufferView, values.byteOffset ?? 0, n * size, length, n, size);
      let previous = -1;
      for (let i = 0; i < length; i++) {
        const target = indicesView[indexGet](i * indexSize, true);
        if (target <= previous || target >= a.count) throw new Error("Invalid glTF sparse index.");
        row(valuesView, i * n * size, data, target * n);
        previous = target;
      }
    }
    const result = { data, n, count: a.count };
    cache.set(index, result);
    return result;
  }
  const textures = new Map();
  async function texture(info) {
    const tex = json.textures?.[info.index];
    const useWebp = Object.hasOwn(tex?.extensions || {}, "EXT_texture_webp");
    const source = useWebp ? tex.extensions.EXT_texture_webp?.source : tex?.source;
    const img = json.images?.[source];
    if (useWebp && (!Number.isSafeInteger(source) || source < 0 || !img))
      throw new Error("Invalid EXT_texture_webp image source.");
    if (!img || info.extensions?.KHR_texture_transform)
      throw new Error("Unsupported base-color texture encoding or transform.");
    if (useWebp && !img.uri && img.mimeType !== "image/webp")
      throw new Error("EXT_texture_webp bufferView requires image/webp.");
    if (!textures.has(source)) {
      const image = img.uri ? embedded(img.uri) : { bytes: bufferView(img.bufferView), mime: img.mimeType };
      const webp = sniffMime(image.bytes) === "image/webp";
      if (useWebp && !webp) throw new Error("EXT_texture_webp source must contain a WebP image.");
      textures.set(source, { pixels: await imagePixels(image.bytes, image.mime), webp });
    }
    const cached = textures.get(source);
    if (useWebp && !cached.webp) throw new Error("EXT_texture_webp source must contain a WebP image.");
    return { pixels: cached.pixels, sampler: json.samplers?.[tex.sampler] || {} };
  }
  const meshes = [],
    skins = new Map(),
    scene = sceneNodes(json);
  async function emit(index, nodeIndex) {
    const node = json.nodes?.[nodeIndex] ?? {};
    if (node.skin != null && !skins.has(node.skin)) {
      skins.set(node.skin, readSkin(json, node.skin, accessor, scene));
    }
    if (!json.meshes?.[index]) throw new Error("Missing glTF mesh.");
    for (const p of json.meshes[index].primitives) {
      const mode = p.mode ?? 4;
      if (![4, 5, 6].includes(mode))
        throw new Error(
          "Slice 3D requires triangles. For a point-cloud preview, supply the original Gaussian PLY.",
        );
      if (p.extensions?.KHR_draco_mesh_compression)
        throw new Error("Draco-compressed meshes are unsupported.");
      const pos = accessor(p.attributes.POSITION, ["VEC3"]);
      const targets = (p.targets || []).map((target) =>
        target.POSITION == null ? null : accessor(target.POSITION, ["VEC3"], pos.count).data,
      );
      const influences =
        node.skin == null
          ? null
          : skinInfluences(json, p.attributes, pos.count, skins.get(node.skin), accessor);
      if (p.indices != null) {
        const indexSpec = json.accessors?.[p.indices];
        if (!indexSpec || ![5121, 5123, 5125].includes(indexSpec.componentType) || indexSpec.normalized)
          throw new Error("glTF triangle indices must be unsigned integers.");
      }
      const idx = p.indices != null ? accessor(p.indices, ["SCALAR"]).data : null;
      if (idx?.some((v) => !Number.isInteger(v) || v < 0 || v >= pos.count))
        throw new Error("Invalid triangle index.");
      const length = idx?.length ?? pos.count;
      if (length < 3 || (mode === 4 && length % 3)) throw new Error("Incomplete triangle primitive.");
      const mat = json.materials?.[p.material] || {},
        pbr = mat.pbrMetallicRoughness || {},
        info = pbr.baseColorTexture;
      const factor = pbr.baseColorFactor ?? [1, 1, 1, 1];
      if (
        !Array.isArray(factor) ||
        factor.length !== 4 ||
        !factor.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)
      )
        throw new Error("Invalid glTF base color factor.");
      if (mat.alphaMode != null && !["OPAQUE", "MASK", "BLEND"].includes(mat.alphaMode))
        throw new Error("Invalid glTF alpha mode.");
      const color =
        p.attributes.COLOR_0 == null ? null : accessor(p.attributes.COLOR_0, ["VEC3", "VEC4"], pos.count);
      const uv = info
        ? accessor(p.attributes["TEXCOORD_" + (info.texCoord ?? 0)], ["VEC2"], pos.count)
        : null;
      meshes.push({
        base: pos.data,
        targets,
        influences,
        nodeIndex,
        skin: node.skin,
        weights: node.weights ?? json.meshes[index].weights,
        material: {
          idx,
          mode,
          length,
          color,
          uv,
          factor,
          texture: info && (await texture(info)),
          alphaMode: mat.alphaMode || "OPAQUE",
          cutoff: mat.alphaCutoff ?? 0.5,
        },
      });
    }
  }
  if (json.nodes?.length) {
    for (const i of scene.active) {
      const node = json.nodes[i];
      if (node.mesh != null) await emit(node.mesh, i);
    }
  } else for (let i = 0; i < (json.meshes || []).length; i++) await emit(i);
  if (!meshes.length) throw new Error("No triangles in the selected glTF scene.");
  const sampler = prepareClip(json, accessor, clip, frames);
  const animation = sampler?.info ?? null;
  function pose(index) {
    if (!Number.isInteger(index) || index < 0 || index >= frames) throw new Error("Invalid frame index.");
    const overrides = sampler?.sample(animation.times[index]);
    const world = scene.worldMatrices(overrides),
      palettes = new Map();
    for (const [id, joints] of skins) palettes.set(id, skinMatrices(joints, world));
    return {
      kind: "mesh",
      meshes: meshes.map((mesh) => ({
        ...mesh.material,
        positions: posedPositions(
          mesh,
          world.get(mesh.nodeIndex),
          overrides?.get(mesh.nodeIndex)?.weights ?? mesh.weights,
          palettes.get(mesh.skin),
        ),
      })),
    };
  }
  return {
    pose,
    animation,
    count: frames,
    clip: animation?.clip ?? "",
    start: animation?.times[0] ?? 0,
    duration: animation?.duration ?? 0,
  };
}

const plyTypes = {
  char: glTypes[5120],
  int8: glTypes[5120],
  uchar: glTypes[5121],
  uint8: glTypes[5121],
  short: glTypes[5122],
  int16: glTypes[5122],
  ushort: glTypes[5123],
  uint16: glTypes[5123],
  int: [4, "getInt32"],
  int32: [4, "getInt32"],
  uint: glTypes[5125],
  uint32: glTypes[5125],
  float: glTypes[5126],
  float32: glTypes[5126],
  double: [8, "getFloat64"],
  float64: [8, "getFloat64"],
};

function gaussianModel(bytes) {
  const head = decodeText(bytes.subarray(0, 65536)),
    end = /^end_header\r?\n/m.exec(head);
  if (!end) throw new Error("Missing PLY header terminator.");
  const header = head.slice(0, end.index + end[0].length),
    offset = new TextEncoder().encode(header).length;
  let format,
    count,
    stride = 0,
    element;
  const props = new Map();
  for (const line of header.trim().split(/\r?\n/)) {
    const [key, a, b, version] = line.trim().split(/\s+/);
    if (key === "format") {
      if (b !== "1.0" || !["ascii", "binary_little_endian"].includes(a))
        throw new Error("Supported Gaussian PLY formats are ASCII and binary little-endian 1.0.");
      format = a;
    }
    if (key === "element") {
      element = a;
      if (a !== "vertex" && Number(b) !== 0)
        throw new Error("Expected an uncompressed vertex-only Gaussian PLY.");
      if (a === "vertex") count = Number(b);
    }
    if (key === "property" && element === "vertex") {
      if (!plyTypes[a] || version || props.has(b))
        throw new Error("Unsupported Gaussian PLY property encoding.");
      props.set(b, { type: plyTypes[a], offset: stride, index: props.size });
      stride += plyTypes[a][0];
    }
  }
  const required = [
    "x",
    "y",
    "z",
    "opacity",
    "scale_0",
    "scale_1",
    "scale_2",
    "rot_0",
    "rot_1",
    "rot_2",
    "rot_3",
  ];
  const dc = ["f_dc_0", "f_dc_1", "f_dc_2"],
    rgb = ["red", "green", "blue"];
  const hasDC = dc.every((p) => props.has(p));
  if (!format || !required.every((p) => props.has(p)) || !(hasDC || rgb.every((p) => props.has(p))))
    throw new Error(
      "Expected Gaussian PLY positions, log scales, quaternion, opacity logit, and DC or RGB colors. Ordinary point clouds are unsupported.",
    );
  if (!hasDC && rgb.some((name) => props.get(name).type !== glTypes[5121]))
    throw new Error(
      "Gaussian RGB properties must be unsigned bytes, or supply floating-point DC coefficients.",
    );
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("Invalid Gaussian PLY vertex count.");
  const rows = format === "ascii" ? decodeText(bytes.subarray(offset)).trim().split(/\r?\n/) : null;
  if (rows ? rows.length !== count : count * stride !== bytes.length - offset)
    throw new Error("Gaussian PLY payload does not match its declared vertex count.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    splats = [];
  for (let i = 0; i < count; i++) {
    const row = rows && rows[i].trim().split(/\s+/);
    if (row && row.length !== props.size) throw new Error("Invalid ASCII PLY vertex.");
    const read = (key) => {
      const p = props.get(key);
      const v = row ? Number(row[p.index]) : view[p.type[1]](offset + i * stride + p.offset, true);
      if (!Number.isFinite(v)) throw new Error("Non-finite Gaussian PLY attribute.");
      return v;
    };
    const center = ["x", "y", "z"].map(read),
      scales = ["scale_0", "scale_1", "scale_2"].map((p) => Math.exp(read(p)));
    const quaternion = ["rot_0", "rot_1", "rot_2", "rot_3"].map(read),
      norm = Math.hypot(...quaternion);
    if (!norm || !scales.every((s) => Number.isFinite(s) && s > 0))
      throw new Error("Invalid Gaussian scale or rotation.");
    const [w, x, y, z] = quaternion.map((v) => v / norm);
    const rotation = trs([0, 0, 0], [x, y, z, w], [1, 1, 1]);
    const extent = center.map((_, k) => 3 * Math.hypot(...scales.map((s, j) => rotation[j * 4 + k] * s)));
    const color = hasDC ? dc.map((p) => 255 * (0.5 + 0.2820947918 * read(p))) : rgb.map(read);
    splats.push({ center, scales, rotation, extent, color, alpha: 1 / (1 + Math.exp(-read("opacity"))) });
  }
  return { kind: "splat", splats };
}

__x.triangleModel = triangleModel; __x.trianglePoses = trianglePoses; __x.gaussianModel = gaussianModel;
});
__def("sprite-sequence.mjs", function (__x, __req) {
// A Nanoodle pose sequence is an ordinary APNG whose frames are full RGBA
// sprite strips. Only the private nsTA marker opts a sheet into pose playback.
const { NanoodleError } = __req("errors.mjs");
const { catBytes, crc32, pngChunk } = __req("image-ops.mjs");

const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const END = pngChunk("IEND", new Uint8Array());
const MAX_FILE_BYTES = 544 * 1024 * 1024;
const MAX_CHUNKS = 65_536;

function check(ok, detail) {
  if (!ok) throw new NanoodleError("Invalid sprite stack PNG: " + detail);
}

function view(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function countValid(n) {
  return Number.isInteger(n) && n >= 2 && n <= 64;
}

// Probe just chunk headers so unmarked stills and ordinary APNGs keep their
// existing decode path. Recognition does not depend on the marker's validity.
function isMarked(bytes) {
  if (!SIGNATURE.every((b, i) => bytes[i] === b)) return false;
  const data = view(bytes);
  for (let p = 8, count = 0; p + 8 <= bytes.length && count < MAX_CHUNKS; count++) {
    if (data.getUint32(p + 4) === 0x6e735441) return true; // nsTA
    if (data.getUint32(p + 4) === 0x49454e44) return false; // IEND
    p += 12 + data.getUint32(p);
  }
  return false;
}

function* chunks(bytes) {
  check(
    SIGNATURE.every((b, i) => bytes[i] === b),
    "signature",
  );
  check(bytes.length <= MAX_FILE_BYTES, "file too large");
  const data = view(bytes);
  let p = 8,
    count = 0;
  while (p < bytes.length) {
    check(++count <= MAX_CHUNKS && p + 12 <= bytes.length, "excessive or truncated chunks");
    const length = data.getUint32(p);
    const stop = p + 8 + length;
    check(stop + 4 <= bytes.length, "truncated chunk data");
    const type = String.fromCharCode(...bytes.subarray(p + 4, p + 8));
    check(/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type), "chunk type");
    check(crc32(bytes.subarray(p + 4, stop)) === data.getUint32(stop), "CRC of " + type);
    check(count !== 1 || type === "IHDR", "missing IHDR");
    check(type !== "IHDR" || count === 1, "duplicate IHDR");
    if (type === "IEND") check(!length && stop + 4 === bytes.length, "IEND or trailing bytes");
    yield { type, payload: bytes.subarray(p + 8, stop) };
    if (type === "IEND") return;
    p = stop + 4;
  }
  check(false, "missing IEND");
}

function header(payload) {
  check(payload.length === 13, "IHDR size");
  const data = view(payload);
  const width = data.getUint32(0),
    height = data.getUint32(4);
  const layers = width / height;
  check(height >= 16 && height <= 128 && Number.isInteger(layers) && layers >= 8 && layers <= 128, "strip dimensions");
  check(
    payload[8] === 8 && payload[9] === 6 && !payload[10] && !payload[11] && !payload[12],
    "expected noninterlaced RGBA8",
  );
  return { width, height, maxCompressed: (width * 4 + 1) * height + 65_536 };
}

function ancillary(type) {
  // PLTE is permitted in truecolor images as a suggested palette.
  check(type === "PLTE" || type[0] >= "a", "unsupported critical chunk " + type);
}

function appendData(frame, payload, limit) {
  frame.size += payload.length;
  check(frame.size <= limit, "compressed frame too large");
  frame.parts.push(payload);
}

/** Return null for an unmarked image, or validate and index all compressed poses. */
function readStackApng(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!isMarked(bytes)) return null;
  let ihdr,
    shape,
    marked = false,
    count = 0,
    seq = 0,
    frame;
  let num, den, previous;
  const frames = [];
  for (const { type, payload } of chunks(bytes)) {
    const data = view(payload);
    switch (type) {
      case "IHDR":
        shape = header(payload);
        ihdr = pngChunk("IHDR", payload);
        break;
      case "nsTA":
        check(!marked && !count && payload.length === 1 && payload[0] === 1, "nsTA version or order");
        marked = true;
        break;
      case "acTL":
        check(marked && !count && payload.length === 8, "acTL order or size");
        count = data.getUint32(0);
        check(countValid(count) && !data.getUint32(4), "pose count or loop count");
        break;
      case "fcTL": {
        check(
          frames.length < count && (!frame || frame.size) && payload.length === 26,
          "frame control or missing frame data",
        );
        check(data.getUint32(0) === seq++, "frame sequence number");
        check(
          data.getUint32(4) === shape.width &&
            data.getUint32(8) === shape.height &&
            !data.getUint32(12) &&
            !data.getUint32(16) &&
            !payload[24] &&
            !payload[25],
          "frame geometry or operations",
        );
        const n = data.getUint16(20),
          d = data.getUint16(22);
        check(n && d && (!frame || n * den === num * d), "nonpositive or unequal pose delays");
        num = n;
        den = d;
        frame = { parts: [], size: 0 };
        frames.push(frame);
        break;
      }
      case "IDAT":
        check(frames.length === 1 && (!frame.parts.length || previous === "IDAT"), "unexpected IDAT");
        appendData(frame, payload, shape.maxCompressed);
        break;
      case "fdAT":
        check(
          frames.length > 1 && payload.length >= 4 && data.getUint32(0) === seq++,
          "unexpected fdAT or sequence number",
        );
        appendData(frame, payload.subarray(4), shape.maxCompressed);
        break;
      case "IEND":
        check(count && frames.length === count && frame.size, "missing poses or image data");
        break;
      default:
        ancillary(type);
    }
    previous = type;
  }
  const delay = num / den;
  return {
    length: count,
    width: shape.width,
    height: shape.height,
    duration: delay * count,
    delays: Array(count).fill(delay),
    png(index) {
      check(Number.isInteger(index) && index >= 0 && index < count, "pose index");
      return catBytes([SIGNATURE, ihdr, ...frames[index].parts.map((part) => pngChunk("IDAT", part)), END]);
    },
  };
}

// Slice 3D already PNG-encodes tiles. Reuse its deflate stream instead of
// expanding it into RGBA again when all we're doing is wrapping each pose.
function stillFrame(bytes) {
  let ihdr, shape, previous;
  const frame = { parts: [], size: 0 };
  for (const { type, payload } of chunks(bytes)) {
    if (type === "IHDR") {
      ihdr = payload;
      shape = header(payload);
    } else if (type === "IDAT") {
      check(!frame.parts.length || previous === "IDAT", "nonconsecutive IDAT");
      appendData(frame, payload, shape.maxCompressed);
    } else if (type === "IEND") {
      check(frame.size, "empty pose");
    } else {
      check(!["nsTA", "acTL", "fcTL", "fdAT"].includes(type), "expected a still image per pose");
      ancillary(type);
    }
    previous = type;
  }
  return { ...shape, ihdr, compressed: frame.parts.length === 1 ? frame.parts[0] : catBytes(frame.parts) };
}

function u32(number) {
  const bytes = new Uint8Array(4);
  view(bytes).setUint32(0, number);
  return bytes;
}

/** Pack a sync/async iterable of independently encoded PNG strips. Delay is seconds per pose. */
async function writeStackApng(frameCount, frameDuration, frames) {
  check(countValid(frameCount), "expected 2 to 64 poses");
  check(Number.isFinite(frameDuration) && frameDuration > 0 && frameDuration <= 65_535, "invalid pose duration");
  const den = Math.max(1, Math.min(60_000, Math.floor(65_535 / frameDuration)));
  const num = Math.max(1, Math.min(65_535, Math.round(frameDuration * den)));
  const chunksOut = [SIGNATURE];
  let width,
    height,
    seq = 0,
    i = 0;
  for await (const bytes of frames) {
    check(i < frameCount && bytes instanceof Uint8Array, "unexpected pose");
    const frame = stillFrame(bytes);
    if (i === 0) {
      width = frame.width;
      height = frame.height;
      chunksOut.push(
        pngChunk("IHDR", frame.ihdr),
        pngChunk("nsTA", Uint8Array.of(1)),
        pngChunk("acTL", catBytes([u32(frameCount), u32(0)])),
      );
    }
    check(frame.width === width && frame.height === height, "poses must have the same dimensions");
    const control = new Uint8Array(26);
    const data = view(control);
    data.setUint32(0, seq++);
    data.setUint32(4, width);
    data.setUint32(8, height);
    data.setUint16(20, num);
    data.setUint16(22, den);
    chunksOut.push(
      pngChunk("fcTL", control),
      i ? pngChunk("fdAT", catBytes([u32(seq++), frame.compressed])) : pngChunk("IDAT", frame.compressed),
    );
    i++;
  }
  check(i === frameCount, "pose count mismatch");
  return catBytes([...chunksOut, END]);
}

__x.readStackApng = readStackApng; __x.writeStackApng = writeStackApng;
});
__def("sprite-poses.mjs", function (__x, __req) {
// A freshly sliced pose is mostly transparent. Keep the nonzero pixels long
// enough to render it without inflating the same PNG again. Decompressing a
// dozen 5 MiB strips back to back can stall WebKit. The APNG is still the
// portable output and the sole input for imported or larger animations.
const sessions = new WeakMap();
const MAX_POSE_BYTES = 4 * 1024 * 1024;
const MAX_URL_CHARS = 1024 * 1024;

// The player shares one abort signal across the steps in a local run.
// An editor with independent step signals can supply a workspace instead.
function owner(ctx) {
  return ctx?.spriteSession ?? (typeof document !== "undefined" && ctx?.signal);
}

function collectPoses(ctx) {
  const key = owner(ctx);
  if (!key || typeof key !== "object") return;
  sessions.delete(key);
  let poses = [], remaining = MAX_POSE_BYTES;
  return {
    add(rgba) {
      if (!poses) return;
      // Store pixel index and RGBA together. The view is local to this
      // machine and restored with the same byte order. No atlas is retained.
      const words = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.byteLength / 4);
      let count = 0;
      for (let i = 0; i < words.length; i++) {
        if (words[i] && ++count * 8 > remaining) {
          poses = null;
          return;
        }
      }
      const pairs = new Uint32Array(2 * count);
      for (let i = 0, at = 0; i < words.length; i++) {
        if (!words[i]) continue;
        pairs[at++] = i;
        pairs[at++] = words[i];
      }
      remaining -= pairs.byteLength;
      poses.push(pairs);
    },
    save(sheet) {
      if (poses && sheet.length <= MAX_URL_CHARS) sessions.set(key, {sheet, poses});
    },
  };
}

function poseReader(ctx, sheet, sequence) {
  const saved = sessions.get(owner(ctx));
  if (!saved || saved.sheet !== sheet || saved.poses.length !== sequence.length) return;
  // A draw is synchronous. Each renderer can reuse one buffer across all
  // its poses, including when it loops around again on a turntable.
  const words = new Uint32Array(sequence.width * sequence.height);
  const rgba = new Uint8ClampedArray(words.buffer);
  return index => {
    const pairs = saved.poses[index];
    words.fill(0);
    for (let i = 0; i < pairs.length; i += 2) words[pairs[i]] = pairs[i + 1];
    return rgba;
  };
}

__x.collectPoses = collectPoses; __x.poseReader = poseReader;
});
__def("png-decoder.mjs", function (__x, __req) {
// PNG scanlines share their filtering and sample reconstruction across Adam7
// passes. The atlas can be wider than an ordinary texture (128 x 128 tiles).
const { inflate } = __req("zlib.mjs");
const { NanoodleError } = __req("errors.mjs");

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const DEPTHS = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

function check(condition, detail) {
  if (!condition) throw new NanoodleError("Invalid PNG: " + detail, { code: "media-failed" });
}

function unfilter(row, prev, step, mode) {
  check(mode <= 4, "unknown scanline filter");
  if (!mode) return;
  for (let x = 0; x < row.length; x++) {
    const a = x >= step ? row[x - step] : 0;
    const b = prev ? prev[x] : 0;
    if (mode === 1) row[x] += a;
    else if (mode === 2) row[x] += b;
    else if (mode === 3) row[x] += (a + b) >> 1;
    else {
      const c = prev && x >= step ? prev[x - step] : 0;
      const da = Math.abs(b - c),
        db = Math.abs(a - c),
        dc = Math.abs(a + b - 2 * c);
      row[x] += da <= db && da <= dc ? a : db <= dc ? b : c;
    }
  }
}

function sample(row, n, depth) {
  if (depth === 8) return row[n];
  if (depth === 16) return row[2 * n] * 256 + row[2 * n + 1];
  const bit = n * depth;
  return (row[bit >> 3] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
}

async function decodePngPixels(bytes, { maxDim, allowSpriteStrip, firstAnimationFrame = false, breathe }) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  check(
    SIGNATURE.every((v, i) => u[i] === v),
    "signature",
  );
  const view = new DataView(u.buffer, u.byteOffset, u.byteLength);
  let w,
    h,
    depth,
    type,
    interlace,
    palette,
    trns,
    ended = false,
    compressedSize = 0;
  let animated = false,
    sawIdat = false,
    controlCount = 0,
    firstFrame;
  const chunks = [];
  for (let p = 8; p + 12 <= u.length; ) {
    const length = view.getUint32(p),
      start = p + 8;
    check(start + length + 4 <= u.length, "truncated chunk");
    const name = String.fromCharCode(...u.subarray(p + 4, start));
    const data = u.subarray(start, start + length);
    check(name === "IHDR" || w, "missing header");
    if (name === "IHDR") {
      check(p === 8 && length === 13, "header");
      w = view.getUint32(start);
      h = view.getUint32(start + 4);
      depth = data[8];
      type = data[9];
      interlace = data[12];
      const maxWidth = allowSpriteStrip && h <= 128 ? 16384 : maxDim;
      check(w > 0 && h > 0, "empty dimensions");
      if (w > maxWidth || h > maxDim)
        throw new NanoodleError(
          `image is too large to resize in-process (${w}×${h}; max ${maxDim}px) — use smaller source dimensions`,
          { code: "media-failed", tooLarge: true },
        );
      check(DEPTHS[type]?.includes(depth) && !data[10] && !data[11] && interlace <= 1, "header encoding");
    } else if (name === "PLTE") {
      check(!sawIdat && length > 0 && length <= 768 && length % 3 === 0, "palette");
      palette = data;
    } else if (name === "tRNS") {
      check(
        !sawIdat &&
          ((type === 3 && palette && length <= palette.length / 3) ||
            (type === 0 && length === 2) ||
            (type === 2 && length === 6)),
        "transparency",
      );
      trns = data;
    } else if (firstAnimationFrame && name === "acTL") {
      check(!sawIdat && !animated && length === 8 && view.getUint32(start), "animation control");
      animated = true;
    } else if (animated && name === "fcTL") {
      check(length === 26, "animation frame control");
      if (++controlCount === 1) {
        const width = view.getUint32(start + 4),
          height = view.getUint32(start + 8);
        const x = view.getUint32(start + 12),
          y = view.getUint32(start + 16);
        check(
          width && height && x + width <= w && y + height <= h && data[24] <= 2 && data[25] <= 1,
          "animation frame bounds or operation",
        );
        check(sawIdat || (width === w && height === h && !x && !y), "animated IDAT dimensions");
        firstFrame = { width, height, x, y, poster: sawIdat, over: data[25] === 1 };
        // With fcTL after IDAT, IDAT is a separate poster outside the animation.
        if (sawIdat) {
          chunks.length = 0;
          compressedSize = 0;
        }
      }
    } else if (animated && name === "fdAT") {
      check(firstFrame && sawIdat && length >= 4, "animation frame data");
      if (controlCount === 1 && firstFrame.poster) {
        chunks.push(data.subarray(4));
        compressedSize += length - 4;
      }
    } else if (name === "IDAT") {
      check(!firstFrame?.poster, "IDAT after animation frame data");
      sawIdat = true;
      compressedSize += length;
      chunks.push(data);
    } else if (name === "IEND") {
      check(length === 0, "end chunk");
      ended = true;
      break;
    } else check((u[p + 4] & 32) !== 0, "unsupported critical chunk " + name);
    p = start + length + 4;
  }
  check(ended && chunks.length && (type !== 3 || palette), "missing image data or palette");
  const frame = firstFrame || { width: w, height: h, x: 0, y: 0 };
  const channels = CHANNELS[type],
    bpp = channels * depth;
  const passes = [];
  let expected = 0;
  for (const [x0, y0, dx, dy] of interlace ? ADAM7 : [[0, 0, 1, 1]]) {
    const cols = Math.ceil((frame.width - x0) / dx),
      rows = Math.ceil((frame.height - y0) / dy);
    if (cols <= 0 || rows <= 0) continue;
    const stride = Math.ceil((cols * bpp) / 8);
    passes.push({ x0, y0, dx, dy, cols, rows, stride });
    expected += rows * (stride + 1);
  }
  let compressed = chunks[0];
  if (chunks.length > 1) {
    compressed = new Uint8Array(compressedSize);
    let at = 0;
    for (const chunk of chunks) {
      compressed.set(chunk, at);
      at += chunk.length;
    }
  }
  const raw = await inflate(compressed, expected);
  check(raw.length === expected, "unexpected decompressed length");
  const rgba = new Uint8ClampedArray(w * h * 4);
  const max = (1 << depth) - 1;
  const uint8 = depth === 8 ? (v) => v : (v) => Math.round((v * 255) / max);
  const key = [];
  if (trns && type !== 3) {
    for (let i = 0; i < trns.length; i += 2) key.push(trns[i] * 256 + trns[i + 1]);
  }
  let p = 0;
  for (const { x0, y0, dx, dy, cols, rows, stride } of passes) {
    let prev;
    for (let y = 0; y < rows; y++) {
      if (breathe) await breathe();
      const filter = raw[p++];
      const row = raw.subarray(p, p + stride);
      p += stride;
      unfilter(row, prev, Math.ceil(bpp / 8), filter);
      prev = row;
      let dst = ((frame.y + y0 + y * dy) * w + frame.x + x0) * 4;
      if (type === 6 && depth === 8 && dx === 1) {
        rgba.set(row, dst);
        continue;
      }
      for (let col = 0, n = 0; col < cols; col++, n += channels, dst += dx * 4) {
        const first = sample(row, n, depth);
        if (type === 3) {
          check(3 * first + 2 < palette.length, "palette index");
          rgba[dst] = palette[3 * first];
          rgba[dst + 1] = palette[3 * first + 1];
          rgba[dst + 2] = palette[3 * first + 2];
          rgba[dst + 3] = trns?.[first] ?? 255;
        } else if (type === 0 || type === 4) {
          rgba[dst] = rgba[dst + 1] = rgba[dst + 2] = uint8(first);
          rgba[dst + 3] = type === 4 ? uint8(sample(row, n + 1, depth)) : first === key[0] ? 0 : 255;
        } else {
          const g = sample(row, n + 1, depth),
            b = sample(row, n + 2, depth);
          rgba[dst] = uint8(first);
          rgba[dst + 1] = uint8(g);
          rgba[dst + 2] = uint8(b);
          rgba[dst + 3] =
            type === 6
              ? uint8(sample(row, n + 3, depth))
              : first === key[0] && g === key[1] && b === key[2]
                ? 0
                : 255;
        }
      }
    }
  }
  // The first animation frame blends onto transparent black. Only fully
  // transparent samples differ between SOURCE and OVER on an empty canvas.
  if (frame.over)
    for (let y = frame.y; y < frame.y + frame.height; y++) {
      for (let x = frame.x; x < frame.x + frame.width; x++) {
        const dst = (y * w + x) * 4;
        if (!rgba[dst + 3]) rgba.fill(0, dst, dst + 3);
      }
    }
  return { w, h, rgba };
}

__x.decodePngPixels = decodePngPixels;
});
__def("video-kit.mjs", function (__x, __req) {
/**
 * Videos in a game: runs inside the game's page, before the game's own code, and gives it
 * window.kitVideo. In real play a <video> element shows the file. In a playtest the clock is not the
 * real one and Chromium may lack the decoder, so still pictures taken beforehand stand in for it and
 * fade into each other: the same moment always looks the same.
 *
 * It is sent to the page as text, so it can use nothing from outside this function.
 *
 * info: { video: { width, height, seconds, stills?: [data URL, …] }, … } by the names in window.art.
 * With stills, they are spread evenly over the clip, the first one at 0.
 */
function videoKit(info) {
  const used = new Set(), files = new Map(), nameOf = (src) => (Object.hasOwn(info, src) ? src : Object.keys(info).find((name) => window.art[name] === src));
  const pictures = {}; for (const name in info) if (info[name].stills) pictures[name] = info[name].stills.map((src) => { const image = new Image(); image.src = src; return image; });
  function fileOf(name) {
    if (files.has(name)) return files.get(name);
    const [head, data] = window.art[name].split(","), text = atob(data), bytes = new Uint8Array(text.length); for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: head.slice(5).split(";")[0] })); files.set(name, url); return url;
  }
  /** The clip on the playtest's clock. */
  function still(name) {
    const { width, height, seconds } = info[name], list = pictures[name], canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
    canvas.width = list[0]?.naturalWidth || 480; canvas.height = list[0]?.naturalHeight || Math.round(480 * height / width);
    let from = 0, since = null, loop = false;
    const time = () => { const t = from + (since === null ? 0 : (performance.now() - since) / 1000); return loop ? t % seconds : Math.min(seconds, t); };
    const clip = {
      name, width, height, seconds,
      get time() { return time(); }, get playing() { return since !== null && (loop || time() < seconds); }, get ended() { return !loop && time() >= seconds; },
      play(how = {}) { const t = clip.ended ? 0 : time(); loop = !!how.loop; from = t; since = performance.now(); return clip; },
      pause() { from = time(); since = null; return clip; },
      seek(t) { from = Math.max(0, Math.min(seconds, +t || 0)); if (since !== null) since = performance.now(); return clip; },
      get picture() {
        used.add(name); if (window.__nanoodleQuiet?.()) return canvas;
        const at = time() / seconds * list.length, i = Math.min(list.length - 1, Math.floor(at)), next = list[i + 1] || (loop ? list[0] : null);
        ctx.globalAlpha = 1; if (list[i]) ctx.drawImage(list[i], 0, 0, canvas.width, canvas.height); if (next && at > i) { ctx.globalAlpha = Math.min(1, at - i); ctx.drawImage(next, 0, 0, canvas.width, canvas.height); } return canvas;
      },
    };
    return clip;
  }
  /** The clip as a person sees and hears it. */
  function real(name) {
    const { width, height, seconds } = info[name], video = document.createElement("video");
    video.playsInline = true; video.preload = "auto"; video.src = fileOf(name); video.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none"; (document.body || document.documentElement).append(video); // some browsers decode only what is in the page
    // The last frame stays: a clip that has ended, or is being sought, still gives a picture.
    const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d"); let wanted = false; canvas.width = width; canvas.height = height;
    const clip = {
      name, width, height, seconds,
      get time() { return video.currentTime; }, get playing() { return wanted && !video.ended; }, get ended() { return video.ended; },
      play(how = {}) {
        wanted = true; video.loop = !!how.loop; video.muted = how.sound === false; video.volume = Math.max(0, Math.min(1, how.volume ?? 1)); if (video.ended) video.currentTime = 0;
        // A browser refuses sound before the first key press or click. Then the picture runs without it.
        video.play().catch(() => { if (!wanted) return; video.muted = true; video.play().catch(() => {}); }); return clip;
      },
      pause() { wanted = false; video.pause(); return clip; },
      seek(t) { video.currentTime = Math.max(0, Math.min(seconds, +t || 0)); return clip; },
      get picture() { used.add(name); if (video.readyState >= 2 && !video.seeking) ctx.drawImage(video, 0, 0, width, height); return canvas; },
    };
    return clip;
  }
  window.kitVideo = Object.assign((src) => { const name = nameOf(src); if (!name) throw new Error("kitVideo: this is not a video of window.art. Use kitVideo(art.video)"); return (pictures[name] ? still : real)(name); }, { used });
}

/** How the model reads about it. */
const VIDEO_KIT = `VIDEO KIT
The page already has window.kitVideo. It plays these videos. Never make a <video> element yourself.
  const clip = kitVideo(art.video);      // { width, height, seconds, time, playing, ended }. One for each place that shows it, made once
  clip.play({ loop: false, sound: true, volume: 1 }); clip.pause(); clip.seek(seconds);      // sound can start only after a key press or click
  ctx.drawImage(clip.picture, x, y, w, h);      // in every frame that shows it: clip.picture is a canvas with the current picture. Keep the clip's shape
Pick the use that the brief asks for. Without a word about it, use a video where it fits what it shows: behind the title, as a cutscene before the start or after the win, as a living background, or on a screen in the world.
A cutscene runs once, the game waits until it has ended, and Enter or Space skips it. state().scene names it, for example "intro", and the plays get through it too. Dark or blur nothing that the player has to see: text over a video stands on a box of its own.`;

__x.videoKit = videoKit; __x.VIDEO_KIT = VIDEO_KIT;
});
__def("sprite-orientation.mjs", function (__x, __req) {
// Camera orientation is tag 0x0112 in TIFF IFD0 (a single SHORT). An invalid
// optional metadata block leaves the decoded image in its stored orientation.
// Returns where the value is stored and what it says, or null.
function orientationTag(view, start, end) {
  if (end - start < 8) return null;
  const order = view.getUint16(start);
  if (order !== 0x4949 && order !== 0x4d4d) return null;
  const little = order === 0x4949;
  if (view.getUint16(start + 2, little) !== 42) return null;
  const ifd = view.getUint32(start + 4, little);
  if (ifd < 8 || start + ifd + 2 > end) return null;
  const count = view.getUint16(start + ifd, little);
  if (start + ifd + 2 + count * 12 > end) return null;
  for (let i = 0, p = start + ifd + 2; i < count; i++, p += 12) {
    if (view.getUint16(p, little) !== 0x0112) continue;
    if (view.getUint16(p + 2, little) !== 3 || view.getUint32(p + 4, little) !== 1) return null;
    const value = view.getUint16(p + 8, little);
    return value >= 1 && value <= 8 ? { value, at: p + 8, little } : null;
  }
  return null;
}

function pngOrientation(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let p = 8; p + 12 <= bytes.length; ) {
    const size = view.getUint32(p);
    if (p + size + 12 > bytes.length) break;
    const tag = view.getUint32(p + 4);
    if (tag === 0x65584966) return orientationTag(view, p + 8, p + 8 + size)?.value ?? 1; // eXIf
    if (tag === 0x49454e44) break;
    p += size + 12;
  }
  return 1;
}

/**
 * Split a JPEG's orientation from its picture: { tag, bytes }, where the bytes say "as stored". A
 * program that reads them then neither turns the picture itself nor copies the tag to its output,
 * which ffmpeg versions do differently.
 */
function takeJpegOrientation(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Segments before the picture data: FF, marker, big-endian size that counts itself.
  for (let p = 2; p + 4 <= bytes.length && bytes[p] === 0xff && bytes[p + 1] !== 0xda; ) {
    if (bytes[p + 1] === 0xff) { p++; continue; } // padding
    const end = Math.min(bytes.length, p + 2 + view.getUint16(p + 2));
    const isExif = bytes[p + 1] === 0xe1 && p + 10 <= end && view.getUint32(p + 4) === 0x45786966 && view.getUint16(p + 8) === 0;
    const found = isExif ? orientationTag(view, p + 10, end) : null;
    if (found) {
      const plain = bytes.slice();
      new DataView(plain.buffer).setUint16(found.at, 1, found.little);
      return { tag: found.value, bytes: plain };
    }
    if (end <= p + 2) break;
    p = end;
  }
  return { tag: 1, bytes };
}

function orientImage(image, tag) {
  if (tag === 1) return image;
  const { width: w, height: h, data } = image;
  const transpose = tag >= 5;
  const width = transpose ? h : w,
    height = transpose ? w : h;
  const output = new Uint8ClampedArray(data.length);
  const to = new Uint32Array(output.buffer);
  const from = new Uint32Array(data.buffer, data.byteOffset, data.length / 4);
  // Destination position of source (0,0) and the increments for source x/y.
  // Multiplying the row count by dy places each source row in its destination.
  const steps = [
    null,
    null,
    [w - 1, -1, w],
    [w * h - 1, -1, -w],
    [(h - 1) * w, 1, -w],
    [0, h, 1],
    [h - 1, h, -1],
    [w * h - 1, -h, -1],
    [(w - 1) * h, -h, 1],
  ];
  const [origin, dx, dy] = steps[tag];
  let pos = 0;
  for (let y = 0; y < h; y++) {
    let dst = origin + y * dy;
    for (let x = 0; x < w; x++, dst += dx) to[dst] = from[pos++];
  }
  return { width, height, data: output };
}

__x.pngOrientation = pngOrientation; __x.takeJpegOrientation = takeJpegOrientation; __x.orientImage = orientImage;
});
__def("gltf-animation.mjs", function (__x, __req) {
const { NanoodleError } = __req("errors.mjs");

const badSetting = (message) => new NanoodleError(message, { code: "invalid-setting" });

// Sample each channel on its own keyframe timeline. glTF quaternions are xyzw.
function unitRotation(values) {
  const length = Math.hypot(...values);
  if (!length || !Number.isFinite(length)) throw new Error("Invalid glTF rotation quaternion.");
  return values.map((v) => v / length);
}

function slerp(a, b, u) {
  a = unitRotation(a);
  b = unitRotation(b);
  const dot = a.reduce((sum, v, i) => sum + v * b[i], 0);
  if (dot < 0) b = b.map((v) => -v);
  const angle = Math.acos(Math.min(1, Math.abs(dot)));
  let left = 1 - u,
    right = u;
  if (angle > 0.00001) {
    left = Math.sin(left * angle) / Math.sin(angle);
    right = Math.sin(right * angle) / Math.sin(angle);
  }
  return unitRotation(a.map((v, i) => left * v + right * b[i]));
}

function sampleTrack(track, time) {
  const { times, values, width, interpolation, path } = track;
  const cubic = interpolation === "CUBICSPLINE";
  const read = (key, part = cubic ? 1 : 0) => {
    const at = (key * (cubic ? 3 : 1) + part) * width;
    return values.slice(at, at + width);
  };
  let lo = 0,
    hi = times.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (times[mid] <= time) lo = mid + 1;
    else hi = mid;
  }
  const key = Math.max(0, lo - 1);
  const a = read(key);
  if (!lo || lo === times.length || time === times[key] || interpolation === "STEP") {
    return path === "rotation" ? unitRotation(a) : a;
  }
  const b = read(lo),
    dt = times[lo] - times[key],
    u = (time - times[key]) / dt;
  if (!cubic) {
    return path === "rotation" ? slerp(a, b, u) : a.map((v, i) => v + u * (b[i] - v));
  }
  const u2 = u * u,
    u3 = u2 * u;
  const outgoing = read(key, 2),
    incoming = read(lo, 0);
  const value = a.map(
    (v, i) =>
      (2 * u3 - 3 * u2 + 1) * v +
      (u3 - 2 * u2 + u) * dt * outgoing[i] +
      (3 * u2 - 2 * u3) * b[i] +
      (u3 - u2) * dt * incoming[i],
  );
  return path === "rotation" ? unitRotation(value) : value;
}

function prepareClip(json, accessor, clip, frames) {
  if (!Number.isInteger(frames) || frames < 1 || frames > 64)
    throw badSetting("Slice 3D requires an integer frame count from 1 to 64.");
  if (!clip && frames === 1) return null;
  const clips = json.animations || [];
  const labels = clips.map((a, i) => a.name || "Animation " + (i + 1));
  const selected = clip ? labels.indexOf(clip) : 0;
  if (!clips[selected]) {
    throw badSetting(
      labels.length
        ? "Unknown glTF clip " + clip + ". Available clips: " + labels.join(", ")
        : "No animation clips in this model. Use one frame for the rest pose.",
    );
  }
  const animation = clips[selected];
  const tracks = [];
  let start = Infinity,
    end = -Infinity;
  for (const channel of animation.channels || []) {
    const { node, path } = channel.target;
    if (node == null) continue; // Extension-only animation targets have no core glTF node.
    const target = json.nodes?.[node],
      sampler = animation.samplers?.[channel.sampler];
    if (!target || !sampler || !["translation", "scale", "rotation", "weights"].includes(path))
      throw new Error("Invalid glTF animation channel.");
    if (target.matrix && path !== "weights") throw new Error("Cannot animate TRS on a glTF matrix node.");
    const interpolation = sampler.interpolation ?? "LINEAR";
    if (!["STEP", "LINEAR", "CUBICSPLINE"].includes(interpolation))
      throw new Error("Unsupported glTF interpolation: " + interpolation);
    const times = accessor(sampler.input, ["SCALAR"]).data;
    if (times[0] < 0 || times.some((t, i) => i > 0 && t <= times[i - 1]))
      throw new Error("glTF keyframe times must be nonnegative and strictly increasing.");
    const morph = path === "weights",
      rotation = path === "rotation";
    const width = morph ? json.meshes?.[target.mesh]?.primitives?.[0]?.targets?.length : rotation ? 4 : 3;
    if (!width) throw new Error("Animation weights require morph targets.");
    const count = times.length * (interpolation === "CUBICSPLINE" ? 3 : 1) * (morph ? width : 1);
    const values = accessor(sampler.output, [morph ? "SCALAR" : rotation ? "VEC4" : "VEC3"], count).data;
    tracks.push({ node, path, times, values, width, interpolation });
    start = Math.min(start, times[0]);
    end = Math.max(end, times[times.length - 1]);
  }
  if (!tracks.length) throw new Error("Selected glTF clip has no supported node animation channels.");
  const duration = end - start;
  if (duration === 0 && frames > 1) throw badSetting("This glTF clip has zero duration. Use one frame.");
  const times = Array.from({ length: frames }, (_, i) => start + (duration * i) / frames);
  return {
    info: { clip: labels[selected], frames, duration, times },
    sample(time) {
      const overrides = new Map();
      for (const track of tracks) {
        if (!overrides.has(track.node)) overrides.set(track.node, {});
        overrides.get(track.node)[track.path] = sampleTrack(track, time);
      }
      return overrides;
    },
  };
}

__x.prepareClip = prepareClip;
});
__def("gltf-skin.mjs", function (__x, __req) {
const { ident, mul, trs, xform } = __req("gltf-scene.mjs");

function sceneNodes(json) {
  const nodes = json.nodes || [],
    parents = new Map();
  for (let i = 0; i < nodes.length; i++) {
    for (const child of nodes[i].children || []) {
      if (!nodes[child] || parents.has(child)) throw new Error("Invalid glTF node hierarchy.");
      parents.set(child, i);
    }
  }
  const roots =
    json.scenes?.[json.scene ?? 0]?.nodes ?? nodes.map((_, i) => i).filter((i) => !parents.has(i));
  const stack = roots.slice().reverse(),
    active = new Set();
  while (stack.length) {
    const i = stack.pop();
    if (!nodes[i] || active.has(i)) throw new Error("Invalid or cyclic glTF node tree.");
    active.add(i);
    const children = nodes[i].children || [];
    for (let j = children.length - 1; j >= 0; j--) stack.push(children[j]);
  }
  return {
    active,
    worldMatrices(overrides) {
      const world = new Map();
      for (const i of active) {
        const node = nodes[i],
          pose = overrides?.get(i);
        let local = node.matrix;
        if (!local) {
          const q = pose?.rotation ?? node.rotation ?? [0, 0, 0, 1];
          const norm = Math.hypot(...q);
          if (!norm || !Number.isFinite(norm)) throw new Error("Invalid glTF rotation.");
          local = trs(
            pose?.translation ?? node.translation ?? [0, 0, 0],
            q.map((v) => v / norm),
            pose?.scale ?? node.scale ?? [1, 1, 1],
          );
        }
        const parent = world.get(parents.get(i));
        world.set(i, parent ? mul(parent, local) : local);
      }
      return world;
    },
  };
}

function readSkin(json, skinIndex, accessor, scene) {
  const skin = json.skins?.[skinIndex];
  if (!skin?.joints?.length || skin.joints.some((j) => !scene.active.has(j)))
    throw new Error("glTF skin references missing joints in the scene.");
  const matrices = skin.inverseBindMatrices == null ? null : accessor(skin.inverseBindMatrices, ["MAT4"]);
  if (matrices && matrices.count < skin.joints.length) throw new Error("Missing glTF inverse bind matrices.");
  return skin.joints.map((node, i) => ({ node, bind: matrices?.data.subarray(i * 16, i * 16 + 16) }));
}

function skinInfluences(json, attributes, count, joints, accessor) {
  const sets = [];
  const indices = Object.keys(attributes)
    .filter((name) => /^(JOINTS|WEIGHTS)_\d+$/.test(name))
    .map((name) => Number(name.split("_")[1]));
  if (!indices.includes(0)) throw new Error("A skinned glTF mesh requires JOINTS_0 and WEIGHTS_0.");
  for (const i of new Set(indices)) {
    const jointIndex = attributes["JOINTS_" + i],
      weightIndex = attributes["WEIGHTS_" + i];
    const jointType = json.accessors?.[jointIndex],
      weightType = json.accessors?.[weightIndex];
    if (
      !jointType ||
      ![5121, 5123].includes(jointType.componentType) ||
      jointType.normalized ||
      !weightType ||
      !(
        weightType.componentType === 5126 ||
        ([5121, 5123].includes(weightType.componentType) && weightType.normalized)
      )
    )
      throw new Error("Invalid glTF joint or weight attributes.");
    const joint = accessor(jointIndex, ["VEC4"], count).data,
      weight = accessor(weightIndex, ["VEC4"], count).data;
    if (joint.some((v) => v >= joints.length) || weight.some((w) => w < 0))
      throw new Error("Invalid glTF skin influence.");
    sets.push({ joint, weight });
  }
  return sets;
}

function skinMatrices(joints, world) {
  return joints.map(({ node, bind }) => (bind ? mul(world.get(node), bind) : world.get(node)));
}

function posedPositions(mesh, nodeMatrix, weights, jointMatrices) {
  const { base, targets, influences } = mesh;
  const positions = new Float64Array(base.length);
  if (weights && (weights.length !== targets.length || !weights.every(Number.isFinite)))
    throw new Error("Invalid glTF morph weights.");
  const matrix = nodeMatrix ?? ident();
  for (let p = 0; p < positions.length; p += 3) {
    let x = base[p],
      y = base[p + 1],
      z = base[p + 2];
    for (let m = 0; m < targets.length; m++) {
      const w = weights?.[m],
        delta = targets[m];
      if (!w || !delta) continue;
      x += w * delta[p];
      y += w * delta[p + 1];
      z += w * delta[p + 2];
    }
    if (!jointMatrices) positions.set(xform(matrix, x, y, z, false), p);
    else {
      // Joint matrices already contain the scene transform; the skinned mesh node's transform cancels out.
      let dx = 0,
        dy = 0,
        dz = 0,
        total = 0;
      for (const { joint, weight } of influences) {
        const offset = (p / 3) * 4;
        for (let k = offset; k < offset + 4; k++) {
          const w = weight[k];
          if (!w) continue;
          const j = jointMatrices[joint[k]];
          dx += w * (j[0] * x + j[4] * y + j[8] * z + j[12]);
          dy += w * (j[1] * x + j[5] * y + j[9] * z + j[13]);
          dz += w * (j[2] * x + j[6] * y + j[10] * z + j[14]);
          total += w;
        }
      }
      if (!total) throw new Error("A skinned glTF vertex has zero total joint weight.");
      positions[p] = dx / total;
      positions[p + 1] = dy / total;
      positions[p + 2] = dz / total;
    }
  }
  if (positions.some((v) => !Number.isFinite(v))) throw new Error("Invalid glTF scene transform.");
  return positions;
}

__x.sceneNodes = sceneNodes; __x.readSkin = readSkin; __x.skinInfluences = skinInfluences; __x.skinMatrices = skinMatrices; __x.posedPositions = posedPositions;
});
  window.NanoodleEngine = __req("browser.mjs");
  window.NanoodleEngine.version = "src-aa73b524d098";
})();
