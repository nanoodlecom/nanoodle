/**
 * Environment access that works in both Node and the browser.
 *
 * In Node, reads from `process.env`. In the browser there is no `process`, so
 * callers can register overrides (e.g. values obtained via OAuth sign-in)
 * through `setEnv`, which are consulted first.
 *
 * Configuration variables carry the `PATCHLING_` prefix (for example
 * `PATCHLING_MODEL`). The historical `GPTDIFF_` spellings from the project's
 * gptdiff days remain as legacy aliases: when a `PATCHLING_*` variable is
 * unset, its `GPTDIFF_*` spelling is consulted, and the `PATCHLING_`
 * spelling always wins when both are set.
 */

const overrides = Object.create(null);

// A user can set a key and sign out while a callback is pending.
// Comparing only the previous and current strings misses that transition.
export let keyRevision = 0;

const PREFIX = 'PATCHLING_';
const LEGACY_PREFIX = 'GPTDIFF_';

/**
 * Return the spellings to try for `name`, most preferred first.
 * @param {string} name
 * @returns {string[]}
 */
function candidateNames(name) {
  if (name.startsWith(PREFIX)) {
    return [name, LEGACY_PREFIX + name.slice(PREFIX.length)];
  }
  if (name.startsWith(LEGACY_PREFIX)) {
    return [PREFIX + name.slice(LEGACY_PREFIX.length), name];
  }
  return [name];
}

/**
 * Set an environment-style override (used in the browser where there is no
 * `process.env`). Pass `undefined` to clear an override.
 * @param {string} name
 * @param {string | undefined} value
 */
export function setEnv(name, value) {
  if (name === 'PATCHLING_LLM_API_KEY' || name === 'GPTDIFF_LLM_API_KEY') keyRevision++;
  if (value === undefined) {
    delete overrides[name];
  } else {
    overrides[name] = value;
  }
}

/**
 * Read an environment variable. Overrides take precedence over `process.env`.
 * `PATCHLING_*` variables also resolve through their legacy `GPTDIFF_*`
 * alias (and vice versa), with the `PATCHLING_` spelling taking precedence.
 * @param {string} name
 * @param {string} [fallback]
 * @returns {string | undefined}
 */
export function getEnv(name, fallback = undefined) {
  const names = candidateNames(name);
  for (const candidate of names) {
    if (candidate in overrides) return overrides[candidate];
  }
  if (typeof process !== 'undefined' && process.env) {
    for (const candidate of names) {
      if (candidate in process.env) return process.env[candidate];
    }
  }
  return fallback;
}

export const DEFAULT_MODEL = 'tencent/hy4-flash';
export const DEFAULT_BASE_URL = 'https://nano-gpt.com/api/v1/';
