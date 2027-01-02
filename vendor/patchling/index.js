/**
 * Patchling: apply patches from people or language models to a map of files.
 *
 * Portable and offline: applyAnchored and planAnchored. The Python and Rust
 * apply_anchored and plan_anchored give the same files or the same
 * PatchError code. See docs/executor-contract.md.
 * Offline, in JavaScript and Python: applyPartial applies what fits and reports on every hunk.
 * Local, JavaScript rules: applyDiff, applyPatchToFile, parseDiffPerFile.
 * May call a paid model: generateDiff, transform, filterRelevant, and
 * smartapply when no local match is found.
 */

export { generateDiff, reconnectOpenAIDiff, smartapply, smartapplyDetailed, buildEnvironment, callLlmForDiff, callLlmForApply, callLlmForApplyWithThink, SmartApplyError } from './gptdiff.js';
export { transform } from './transform.js';
export {
  filterRelevant,
  planSourceFilter,
  selectSources,
  RelevanceCache,
  createMemoryCache,
  parseRelevanceAnswer,
  isBinaryContent,
  isIgnoredPath,
  countTokens,
  formatFilterSummary,
  dumpDecisions,
  DEFAULT_FILTER_MODEL,
  DEFAULT_FILTER_MAX_BYTES,
  DEFAULT_FILTER_MAX_TOKENS,
  DEFAULT_FILTER_MAX_OUTPUT_TOKENS,
  DEFAULT_FILTER_REASONING_EFFORT,
  DEFAULT_FILTER_CONCURRENCY,
  FILTER_PROMPT_VERSION,
  PROMPT_VERSION,
  DEFAULT_IGNORE_PATTERNS,
} from './filter.js';

/**
 * @typedef {import('./gptdiff.js').SmartApplyDetailedResult} SmartApplyDetailedResult
 * @typedef {import('./gptdiff.js').SmartApplyFileResult} SmartApplyFileResult
 * @typedef {import('./applydiff.js').AnchoredPlan} AnchoredPlan
 * @typedef {import('./patch-syntax.js').PatchErrorCode} PatchErrorCode
 * @typedef {import('./partial.js').PartialResult} PartialResult
 * @typedef {import('./partial.js').PartialMethod} PartialMethod
 * @typedef {import('./partial.js').HunkReport} HunkReport
 * @typedef {import('./anchored.js').HunkDecision} HunkDecision
 * @typedef {import('./filter.js').RelevanceDecision} RelevanceDecision
 * @typedef {import('./filter.js').FilterRelevantResult} FilterRelevantResult
 */
export { parseDiffPerFile, applyDiff, applyAnchored, planAnchored, applyPatchToFile } from './applydiff.js';
export { applyPartial } from './partial.js';
export { PatchError } from './patch-syntax.js';
export { colorCodeDiff, swallowReasoning, stripBadOutput, extractDiffBlocks, stripThinkTags } from './text.js';
export { callLlm, openAIOptions, resolveApiKey, resolveBaseUrl } from './llm.js';
export { getEnv, setEnv, DEFAULT_MODEL, DEFAULT_BASE_URL } from './env.js';
export * as oauth from './oauth.js';
