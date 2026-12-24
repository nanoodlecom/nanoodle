/**
 * gptdiff-js — generate and apply git diffs using LLMs, in the browser.
 *
 * Public API mirrors the gptdiff Python package, scoped to generateDiff +
 * smartapply and their building blocks.
 */

export { generateDiff, smartapply, smartapplyDetailed, buildEnvironment, callLlmForDiff, callLlmForApply, callLlmForApplyWithThink, SmartApplyError } from './gptdiff.js';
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
 * @typedef {import('./anchored.js').HunkDecision} HunkDecision
 * @typedef {import('./filter.js').RelevanceDecision} RelevanceDecision
 * @typedef {import('./filter.js').FilterRelevantResult} FilterRelevantResult
 */
export { parseDiffPerFile, applyDiff, applyAnchored, planAnchored, applyPatchToFile } from './applydiff.js';
export { colorCodeDiff, swallowReasoning, stripBadOutput, extractDiffBlocks, stripThinkTags } from './text.js';
export { callLlm, openAIOptions, resolveApiKey, resolveBaseUrl } from './llm.js';
export { getEnv, setEnv, DEFAULT_MODEL, DEFAULT_BASE_URL } from './env.js';
export * as oauth from './oauth.js';
