/**
 * gptdiff-js core: generateDiff + smartapply.
 *
 * A browser-first port of the gptdiff Python package, scoped to the two main
 * APIs. LLM access is injectable (`opts.callLlm` / `opts.callLlmForApply`) so
 * the logic is fully unit-testable without network access.
 */

import { mapLimit, throwIfAborted, withSignal } from './async.js';
import {
  anchoredUpdate,
  parsePatchGroups,
  applyChangesOnly,
  applyExact,
  checkOperation,
  fileLookup,
  replayPatch,
  diffOutputViolatesIntent,
} from './applydiff.js';
import {
  swallowReasoning,
  stripBadOutput,
  stripThinkTags,
  extractDiffBlocks,
} from './text.js';
import {
  callLlm as defaultCallLlm,
  rejectIncompleteReason,
  resolveApiKey,
  resolveBaseUrl,
} from './llm.js';
import { isParsedEditBlock, readEditBlocks } from './editblocks.js';
import { applyPartial } from './partial.js';
import { PatchError, checkArguments, safeMapPath, safePath } from './patch-syntax.js';
import { diffToolPrompt, applySystemPrompt, applyRegionPrompt, applyReminder, modelUserPrompt } from './prompts.js';
import { repairWithWindows } from './repair-window.js';
import { getEnv, DEFAULT_MODEL } from './env.js';
import { backgroundClient, retrieveBackground } from './background.js';
import { countTokens } from './filter.js';

/**
 * Thrown by {@link smartapply} when the patch is refused or the model rewrite
 * fails validation. The Python package raises the same error. Provider and
 * network errors propagate unchanged. `code` and `path` match PatchError for
 * a local refusal, and are null for a rejected model rewrite.
 */
export class SmartApplyError extends Error {
  /**
   * @param {string} message
   * @param {{code?: import('./patch-syntax.js').PatchErrorCode | null, path?: string | null}} [refusal]
   */
  constructor(message, { code = null, path = null } = {}) {
    super(message);
    this.name = 'SmartApplyError';
    /** @type {import('./patch-syntax.js').PatchErrorCode | null} */
    this.code = code;
    /** @type {string | null} */
    this.path = path;
  }
}

/**
 * Run a local step, and report its PatchError as a SmartApplyError. Never wrap a model call.
 * @template T
 * @param {string | null} path
 * @param {(error: PatchError) => string} message
 * @param {() => T} step
 * @returns {T}
 */
function refusing(path, message, step) {
  try {
    return step();
  } catch (error) {
    if (!(error instanceof PatchError)) throw error;
    throw new SmartApplyError(message(error), { code: error.code, path: path ?? error.path });
  }
}

function tokensUntilAbort(onToken, signal) {
  if (!signal || !onToken) return onToken;
  return (text) => {
    if (!signal.aborted) onToken(text);
  };
}

/**
 * Rebuild the environment string from a `{ path: content }` map.
 *
 * Opt-in relevance filter: pass `{ decisions }` from `filterRelevant` and
 * only files whose decision is `"yes"` are included. An array of those
 * decisions is also accepted as the second argument. Omit it and every file
 * is included, in insertion order. Every other file stays out of the
 * string that `generateDiff` sees.
 *
 * `onTokenEstimate` receives the estimated tokens in the serialized string.
 * Above `tokenBudget` (default 128,000, null disables), the builder warns
 * or throws a RangeError when `onOverBudget` is "error".
 *
 * @param {Record<string, string>} filesDict
 * @param {{
 *   decisions?: Array<{ path?: string, decision?: string }>,
 *   tokenBudget?: number | null,
 *   onOverBudget?: 'warn' | 'error',
 *   onTokenEstimate?: (estimatedTokens: number) => void
 * } | Array<{ path?: string, decision?: string }>} [opts]
 * @returns {string}
 */
export function buildEnvironment(filesDict, opts) {
  const { decisions, tokenBudget = 128_000, onOverBudget = 'warn', onTokenEstimate } =
    Array.isArray(opts) ? { decisions: opts } : (opts || {});
  if (tokenBudget !== null && (!Number.isSafeInteger(tokenBudget) || tokenBudget < 0)) {
    throw new RangeError('tokenBudget must be a non-negative safe integer or null');
  }
  if (onOverBudget !== 'warn' && onOverBudget !== 'error') {
    throw new TypeError('onOverBudget must be "warn" or "error"');
  }
  if (onTokenEstimate != null && typeof onTokenEstimate !== 'function') {
    throw new TypeError('onTokenEstimate must be a function');
  }
  let entries = Object.entries(filesDict || {});
  if (Array.isArray(decisions)) {
    const yes = new Set();
    for (const decision of decisions) {
      if (decision && decision.decision === 'yes' && decision.path) yes.add(decision.path);
    }
    entries = entries.filter(([path]) => yes.has(path));
  }
  const env = [];
  for (const [path, content] of entries) {
    env.push(`File: ${path}`);
    env.push('Content:');
    env.push(content);
  }
  const environment = env.join('\n');
  if (tokenBudget !== null || onTokenEstimate) {
    const estimatedTokens = countTokens(environment);
    onTokenEstimate?.(estimatedTokens);
    if (tokenBudget !== null && estimatedTokens > tokenBudget) {
      const message = `Environment is estimated at ${estimatedTokens} tokens, exceeding the budget of ${tokenBudget}. `
        + 'Use filterRelevant to select files for the task.';
      if (onOverBudget === 'error') throw new RangeError(message);
      console.warn(message);
    }
  }
  return environment;
}

function resolveModel(model) {
  return model || getEnv('PATCHLING_MODEL', DEFAULT_MODEL) || DEFAULT_MODEL;
}

/** A key from the environment is for the built-in client only. */
function clientKey(client, apiKey) {
  return client === defaultCallLlm ? resolveApiKey(apiKey) : apiKey;
}

function assistantText(response) {
  const choice = response?.choices?.[0];
  rejectIncompleteReason(choice?.finish_reason, choice?.message);
  if (typeof choice?.message?.content !== 'string') {
    throw new Error('The model returned no assistant text. Check the model and chat endpoint.');
  }
  return choice.message.content;
}

function usageFrom(response) {
  const usage = response && response.usage;
  if (!usage) return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  const promptTokens = usage.prompt_tokens ?? usage.input_tokens ?? 0;
  const completionTokens = usage.completion_tokens ?? usage.output_tokens ?? 0;
  const totalTokens = usage.total_tokens ?? promptTokens + completionTokens;
  return { promptTokens, completionTokens, totalTokens };
}

/**
 * Build the prompt, call the LLM, and extract the unified diff from the
 * ```diff fenced blocks of the response.
 *
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {string} filesContent
 * @param {string} model
 * @param {object} [opts]
 * @param {number} [opts.temperature]
 * @param {string | null} [opts.reasoningEffort] Optional reasoning effort for generation
 * @param {number} [opts.maxTokens]
 * @param {string} [opts.apiKey]
 * @param {string} [opts.baseUrl]
 * @param {number} [opts.budgetTokens]
 * @param {Array} [opts.images]
 * @param {(text: string) => void} [opts.onToken] stream callback, called per content delta
 * @param {AbortSignal} [opts.signal] cancels the operation
 * @param {Function} [opts.callLlm]
 * @returns {Promise<{ fullResponse: string, diff: string, promptTokens: number,
 *   completionTokens: number, totalTokens: number }>}
 */
export async function callLlmForDiff(systemPrompt, userPrompt, filesContent, model, opts = {}) {
  const {
    temperature = 1.0,
    maxTokens = null,
    apiKey,
    baseUrl,
    budgetTokens = null,
    images = null,
    onToken = null,
    callLlm = defaultCallLlm,
  } = opts;

  const fullSystemPrompt = systemPrompt + '\n' + diffToolPrompt;

  const effectiveUserPrompt = modelUserPrompt(model, fullSystemPrompt, userPrompt);
  const userText = effectiveUserPrompt + '\n' + filesContent;
  /** @type {string | Array<{type: string, text?: string, image_url?: {url: string}}>} */
  let userContent = userText;
  if (images && images.length) {
    /** @type {Array<{type: string, text?: string, image_url?: {url: string}}>} */
    const blocks = [{ type: 'text', text: userText }];
    for (const image of images) {
      const dataUrl = `data:${image.media_type};base64,${image.data}`;
      blocks.push({ type: 'image_url', image_url: { url: dataUrl } });
    }
    userContent = blocks;
  }

  const messages = [
    { role: 'system', content: fullSystemPrompt },
    { role: 'user', content: userContent },
  ];

  const response = await withSignal(opts.signal, () => callLlm({
    signal: opts.signal,
    apiKey: clientKey(callLlm, apiKey),
    baseUrl: resolveBaseUrl(baseUrl),
    model,
    messages,
    maxTokens,
    temperature,
    budgetTokens,
    ...(opts.reasoningEffort != null ? { reasoningEffort: opts.reasoningEffort } : {}),
    onToken: tokensUntilAbort(onToken, opts.signal),
  }));

  return parseProposal(response);
}

function parseProposal(response) {
  let fullResponse = assistantText(response).trim();
  const { promptTokens, completionTokens, totalTokens } = usageFrom(response);
  const [stripped] = swallowReasoning(fullResponse);
  fullResponse = stripped;

  const diff = extractDiffBlocks(fullResponse).join('\n');

  return { fullResponse, diff, promptTokens, completionTokens, totalTokens };
}

/**
 * Retrieve an accepted proposal using GET only. The token counts belong
 * to the original generation. Repeated retrievals report the same usage.
 * @param {string} responseId private value saved by openAIBackground.onAccepted
 * @param {{ apiKey: string, baseUrl: string, signal?: AbortSignal,
 *   completionWindow?: 'soonest'|'2h'|'8h', timeoutMs?: number }} opts
 * @returns {Promise<{ diff: string, promptTokens: number, completionTokens: number, totalTokens: number }>}
 */
export async function reconnectOpenAIDiff(responseId, opts) {
  const result = await retrieveBackground(responseId, opts);
  const { diff, promptTokens, completionTokens, totalTokens } = parseProposal(result);
  return { diff, promptTokens, completionTokens, totalTokens };
}

/**
 * Generate a git diff from an environment string and a goal.
 *
 * @param {string} environment  the codebase as a string (see buildEnvironment)
 * @param {string} goal         natural-language instruction
 * @param {object} [opts]
 * @param {string} [opts.model]
 * @param {number} [opts.temperature]
 * @param {string | null} [opts.reasoningEffort] Generation only, e.g. "xhigh" on GPT-6.3 Astra
 * @param {number} [opts.maxTokens]
 * @param {string} [opts.apiKey]
 * @param {string} [opts.baseUrl]
 * @param {{completionWindow?: 'soonest'|'2h'|'8h', timeoutMs?: number,
 *   onAccepted?: (responseId: string) => void | Promise<void>}} [opts.openAIBackground]
 *   Poll one direct OpenAI proposal. Save its private ID in onAccepted before the first poll.
 * @param {string} [opts.prepend]    text prepended to the system prompt
 * @param {number} [opts.budgetTokens]
 * @param {Array}  [opts.images]
 * @param {(text: string) => void} [opts.onToken] stream callback — when
 *   provided, the LLM response is streamed and this is called once per token
 *   (content delta) as it arrives. Tokens are the raw model output (which may
 *   include prose around the ```diff block); the resolved value is still the
 *   extracted diff.
 * @param {AbortSignal} [opts.signal] cancels the operation
 * @param {Function} [opts.callLlm]  a client of your own. It gets `apiKey` only if you pass one.
 * @param {(usage: { promptTokens: number, completionTokens: number,
 *   totalTokens: number }) => void} [opts.onUsage]  optional callback invoked
 *   with token usage after the LLM call completes, so callers can surface
 *   cost/usage without changing the return type of this function.
 * @returns {Promise<string>} the unified diff text
 */
export async function generateDiff(environment, goal, opts = {}) {
  const model = resolveModel(opts.model);
  const prepend = opts.prepend ? opts.prepend + '\n' : '';
  const systemPrompt = prepend + 'Output a full unified git diff into a "```diff" block.';

  const { diff, promptTokens, completionTokens, totalTokens } = await callLlmForDiff(
    systemPrompt,
    goal,
    environment,
    model,
    {
      temperature: opts.temperature ?? 1.0,
      reasoningEffort: opts.reasoningEffort,
      // No default cap: let the model emit its full diff (avoids silent truncation
      // that produces an unparseable diff). Callers may still pass an explicit maxTokens.
      maxTokens: opts.maxTokens ?? null,
      apiKey: opts.apiKey,
      baseUrl: opts.baseUrl,
      budgetTokens: opts.budgetTokens ?? null,
      images: opts.images ?? null,
      onToken: opts.onToken ?? null,
      callLlm: opts.openAIBackground == null ? opts.callLlm : backgroundClient(opts),
      signal: opts.signal,
    },
  );

  if (typeof opts.onUsage === 'function') {
    opts.onUsage({ promptTokens, completionTokens, totalTokens });
  }

  return diff;
}

/**
 * AI-powered application of a single-file diff. Returns the full LLM response
 * (before think/reasoning stripping).
 *
 * @param {string} filePath
 * @param {string} originalContent
 * @param {string} fileDiff
 * @param {string} model
 * @param {object} [opts]
 * @param {string} [opts.apiKey]
 * @param {string} [opts.baseUrl]
 * @param {boolean} [opts.windowed] the supplied text is a hunk neighborhood
 * @param {string | null} [opts.reasoningEffort] Optional reasoning effort for this repair
 * @param {string} [opts.extraPrompt] appended to the user prompt
 * @param {number} [opts.maxTokens]
 * @param {(text: string) => void} [opts.onToken] stream callback, called once
 *   per token of the rewritten file as it arrives. Note the streamed text is
 *   the raw model output — `<think>` blocks are only stripped from the final
 *   result by {@link callLlmForApplyWithThink}.
 * @param {AbortSignal} [opts.signal] cancels the operation
 * @param {Function} [opts.callLlm] a client of your own. It gets `apiKey` only if you pass one.
 * @returns {Promise<string>}
 */
export async function callLlmForApply(filePath, originalContent, fileDiff, model, opts = {}) {
  const {
    apiKey,
    baseUrl,
    extraPrompt = null,
    maxTokens = null,
    onToken = null,
    callLlm = defaultCallLlm,
  } = opts;

  const systemPrompt = opts.windowed ? applyRegionPrompt : applySystemPrompt;
  let userPrompt = `File: ${filePath}
${opts.windowed ? 'Excerpt' : 'File contents'}:
\`\`\`
${originalContent}
\`\`\`

Diff to apply:
\`\`\`diff
${fileDiff}
\`\`\``;
  userPrompt += `\n\n${applyReminder}`;
  if (extraPrompt) userPrompt += `\n\n${extraPrompt}`;

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: modelUserPrompt(model, systemPrompt, userPrompt) },
  ];

  const response = await withSignal(opts.signal, () => callLlm({
    signal: opts.signal,
    apiKey: clientKey(callLlm, apiKey),
    baseUrl: resolveBaseUrl(baseUrl),
    model,
    messages,
    maxTokens,
    temperature: 0.0,
    ...(opts.reasoningEffort != null ? { reasoningEffort: opts.reasoningEffort } : {}),
    onToken: tokensUntilAbort(onToken, opts.signal),
  }));
  return assistantText(response);
}

/**
 * Apply a diff to a single file's content, stripping `<think>` blocks and
 * reasoning preambles from the LLM response.
 *
 * @param {string} filePath
 * @param {string} originalContent
 * @param {string} fileDiff
 * @param {string} model
 * @param {object} [opts]
 * @returns {Promise<string>} the cleaned file content
 */
export async function callLlmForApplyWithThink(filePath, originalContent, fileDiff, model, opts = {}) {
  const applyFn = opts.callLlmForApply || callLlmForApply;
  const clientOpts = opts.callLlmForApply
    ? { ...opts, onToken: tokensUntilAbort(opts.onToken, opts.signal) }
    : opts;
  const fullResponse = await withSignal(opts.signal, () => applyFn(filePath, originalContent, fileDiff, model, clientOpts));
  return stripThinkTags(fullResponse, opts.windowed || opts.preserveWhitespace);
}

/**
 * Apply unified diffs or path-labelled Aider edit blocks to a map of file contents. Handles creations,
 * modifications, and deletions. Returns a new map (the input is not mutated).
 * Deleted files are omitted.
 *
 * Each file is processed in parallel. By default, every file is first applied
 * deterministically (no LLM call) via {@link applyPatchToFile}; only files
 * whose patch does not apply cleanly fall back to AI-powered conflict
 * resolution. A uniquely located hunk sends its neighborhood (up to 60 extra
 * lines on each side). Ambiguous locations use the full file. Set `opts.forceLlm`
 * to skip the deterministic fast path and send every full file to the LLM, or
 * `opts.localOnly` to work offline and refuse what does not fit.
 *
 * As in Python, a model rewrite that changes lines outside the diff or
 * collapses a nonblank file causes an immediate SmartApplyError. This
 * also applies with forceLlm. The caller's file map is preserved.
 *
 * @param {string} diffText
 * @param {Record<string, string>} files
 * @param {object} [opts]
 * @param {string} [opts.model]
 * @param {string} [opts.apiKey]
 * @param {string} [opts.baseUrl]
 * @param {number} [opts.maxTokens]
 * @param {string | null} [opts.reasoningEffort] Effort for model-assisted repairs only
 * @param {boolean} [opts.forceLlm] skip the deterministic fast path
 * @param {boolean} [opts.localOnly] never ask a model. An edit that no local step can place is refused
 *   as `no_match` or `ambiguous`. Neither a provider nor `callLlmForApply` gets a request.
 * @param {boolean} [opts.anchoredContext] try unique comment gaps and complete postimages before repair
 * @param {(text: string, path: string) => void} [opts.onToken] stream
 *   callback for LLM-resolved files. Files are processed concurrently, so
 *   token calls for different files interleave; the second argument is the
 *   file path the token belongs to, letting callers demultiplex. Files taken
 *   by the deterministic fast path emit no tokens (no LLM call is made).
 * @param {number} [opts.concurrency] maximum files processed at once (default 8)
 * @param {AbortSignal} [opts.signal] cancels active requests and skips queued files
 * @param {Function} [opts.callLlmForApply] injectable single-file applier
 * @returns {Promise<Record<string, string>>}
 * @throws {SmartApplyError} when a model rewrite is refused (see above).
 *   Provider and network errors propagate unchanged.
 */
export async function smartapply(diffText, files, opts = {}) {
  return (await runSmartapply(diffText, files, opts, false)).files;
}

/**
 * @typedef {'clean' | 'adapted' | 'llm' | 'deleted'} SmartApplySuccessStatus
 * @typedef {{path: string, status: SmartApplySuccessStatus, error: null} |
 *           {path: string, status: 'failed', error: string, code?: import('./patch-syntax.js').PatchErrorCode}} SmartApplyFileResult
 * @typedef {{files: Record<string, string>, results: SmartApplyFileResult[]}} SmartApplyDetailedResult
 */

/**
 * Apply every parsed file and return its outcome in diff order. Failed paths
 * retain their original contents or stay absent if they were new. A failure
 * decided locally, without a model, also has the `code` of a PatchError.
 * @param {string} diffText
 * @param {Record<string, string>} files
 * @param {Parameters<typeof smartapply>[2]} [opts]
 * @returns {Promise<SmartApplyDetailedResult>}
 */
export async function smartapplyDetailed(diffText, files, opts = {}) {
  return runSmartapply(diffText, files, opts, true);
}

/** Why no local step can place a patch. The report on its first refused hunk says most. */
function needsModel(path, original, patch) {
  const hunk = applyPartial(patch, { [path]: original }).hunks.find(({ code }) => code === 'no_match' || code === 'ambiguous');
  return new SmartApplyError(`smartapply: cannot place ${hunk ? 'hunk ' + hunk.index : 'an edit'} in ${JSON.stringify(path)} without a model.`
    + (hunk ? ' ' + hunk.message : ''), { code: hunk?.code ?? 'no_match', path });
}

/** @returns {Promise<SmartApplyDetailedResult>} */
async function runSmartapply(diffText, files, opts, detailed) {
  checkArguments('smartapply(diffText, files)', diffText, files ?? {});
  if (opts.localOnly && opts.forceLlm) throw new TypeError('smartapply: use localOnly or forceLlm, not both');
  const model = resolveModel(opts.model);
  throwIfAborted(opts.signal);
  const concurrency = opts.concurrency === undefined ? 8 : opts.concurrency;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError('concurrency must be a positive integer');
  }
  /** @type {Set<string>} */
  const ambiguous = new Set();
  const known = fileLookup(files ?? {});
  const parsedDiffs = refusing(null, error => 'smartapply: ' + error.message,
    () => parsePatchGroups(diffText, { anchored: opts.anchoredContext, lookup: known, ambiguous }));
  if (!parsedDiffs.length && readEditBlocks(diffText) !== null) {
    throw new SmartApplyError('smartapply: incomplete or unlabelled edit block', { code: 'invalid_patch' });
  }
  for (const [path] of parsedDiffs) known(path); // Refuse contents that are not text.
  const result = new Map(Object.entries(files ?? {}));

  // Stop in-flight streams if a sibling fails the whole operation. Injected
  // clients with a caller-supplied signal must still receive that same object.
  const batch = new AbortController();
  const signal = !opts.signal ? batch.signal : opts.callLlmForApply
    ? opts.signal : AbortSignal.any([opts.signal, batch.signal]);
  let rejectedStatus;
  const applyOpts = {
    signal,
    apiKey: opts.apiKey,
    baseUrl: opts.baseUrl,
    maxTokens: opts.maxTokens,
    ...(opts.reasoningEffort != null ? { reasoningEffort: opts.reasoningEffort } : {}),
    callLlmForApply: opts.callLlmForApply,
  };

  /** @returns {Promise<SmartApplySuccessStatus>} */
  async function applyFile(path, patch) {
    const name = JSON.stringify(path);
    if (!(opts.anchoredContext ? safePath(path) : safeMapPath(path, known(path) !== undefined))) {
      throw new SmartApplyError(`Unsafe patch path ${name}`, { code: 'unsafe_path', path });
    }
    if (opts.anchoredContext && ambiguous.has(path)) {
      throw new SmartApplyError(`${name}: header names two existing files`, { code: 'ambiguous', path });
    }
    const action = refusing(path, error => ['already_exists', 'incomplete_deletion'].includes(error.code)
      ? `smartapply: creation or deletion conflicts with current contents of ${name}`
      : `${path}: ${error.message}`,
      () => checkOperation(result.get(path), patch, { anchored: opts.anchoredContext, additionsCreate: true }));
    if (action === 'keep') return 'clean';
    if (action === 'delete') {
      result.delete(path);
      return 'deleted';
    }
    const original = result.get(path) ?? '';
    // Both runtimes try strict context, then consistent renames and anchored +/- edits.
    // A hunk whose added rows may already be there is refused. A repair cannot tell either.
    const block = isParsedEditBlock(patch);
    const local = step => refusing(path, error => `smartapply: ${error.message} in ${path}`, () => step(original, patch));
    // Check for competing spans and complete postimages before another matcher
    // can choose a nearby copy or duplicate an insertion.
    const anchored = opts.anchoredContext && !opts.forceLlm && !block && result.has(path)
      ? refusing(path, error => path + ': ' + error.message, () => anchoredUpdate(original, patch)) : null;
    const clean = local(block ? replayPatch : applyExact);
    if (anchored !== null) {
      result.set(path, anchored);
      return anchored === clean ? 'clean' : 'adapted';
    }
    const text = clean ?? local(applyChangesOnly);
    if (text !== null && !opts.forceLlm) {
      result.set(path, text);
      return clean === null ? 'adapted' : 'clean';
    }
    if (opts.localOnly) throw needsModel(path, original, patch);
    // Fallback: the patch did not apply cleanly, let the LLM resolve it.
    // Bind the file path into the stream callback so concurrent per-file
    // streams can be told apart by the caller: onToken(text, path).
    const fileOpts = opts.onToken
      ? { ...applyOpts, onToken: tokensUntilAbort(text => opts.onToken(text, path), batch.signal) }
      : applyOpts;
    // File bytes matter for full-file repairs as well as windowed repairs.
    const repair = (source, diff, windowed) => {
      throwIfAborted(batch.signal);
      if (rejectedStatus) throw new Error(`Repair skipped after a provider rejection (HTTP ${rejectedStatus}).`);
      return callLlmForApplyWithThink(path, source, diff, model, { ...fileOpts, windowed, preserveWhitespace: true });
    };
    const cleaned = opts.forceLlm
      ? stripBadOutput(await repair(original, patch, false), original)
      : await repairWithWindows(original, patch, repair);
    if (cleaned === null) {
      throw new SmartApplyError(`smartapply: invalid hunk neighborhood for ${JSON.stringify(path)}`);
    }
    if (block) {
      // The model response cleaner trims the envelope. Keep the edit block's exact bytes.
      if (cleaned.trim() !== clean.trim()) {
        throw new SmartApplyError(`smartapply: model output differs from the edit block for ${path}`);
      }
      result.set(path, clean);
      return 'llm';
    }
    if (diffOutputViolatesIntent(original, cleaned, patch)) {
      throw new SmartApplyError(
        `smartapply: refusing to write ${JSON.stringify(path)}: the model omitted requested edits or changed lines the diff did not add or remove`,
      );
    }
    result.set(path, cleaned);
    return 'llm';
  }


  /** @type {SmartApplyFileResult[]} */
  const results = [];
  await mapLimit(parsedDiffs, concurrency, async ([path, sections], index) => {
    throwIfAborted(opts.signal);
    const original = result.get(path);
    try {
      /** @type {SmartApplySuccessStatus} */
      let status = 'clean';
      for (const patch of sections) {
        throwIfAborted(opts.signal);
        const step = await applyFile(path, patch);
        if (step === 'deleted' || status === 'deleted' || status === 'clean' || step === 'llm') status = step;
      }
      if (detailed) results[index] = { path, status, error: null };
    } catch (reason) {
      throwIfAborted(opts.signal);
      if (!detailed) throw reason;
      const status = reason?.status ?? reason?.statusCode;
      if ([401, 402, 403].includes(status)) rejectedStatus ??= status;
      if (original === undefined) result.delete(path);
      else result.set(path, original);
      const error = reason instanceof Error ? reason.message : String(reason);
      const code = reason instanceof SmartApplyError ? reason.code : null;
      results[index] = { path, status: 'failed', error, ...(code && { code }) };
    }
  }).catch(error => {
    batch.abort();
    throw error;
  });
  throwIfAborted(opts.signal);
  return { files: Object.fromEntries(result), results };
}
