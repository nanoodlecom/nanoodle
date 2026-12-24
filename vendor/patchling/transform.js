import { buildEnvironment, generateDiff, smartapply, SmartApplyError } from './gptdiff.js';
import { throwIfAborted, withSignal } from './async.js';

/**
 * @typedef {{ round: number, diff: string, error: string | null }} TransformRound
 * @typedef {boolean | string | void} Verdict
 */

/**
 * Generate and apply diffs until the caller verifies the candidate or the round
 * budget runs out. The verifier gets a snapshot. Return true or nothing to pass,
 * false or a diagnostic string to fail, or throw with a diagnostic.
 *
 * @param {Record<string, string>} files
 * @param {string} goal
 * @param {object} options
 * @param {(files: Record<string, string>) => Verdict | Promise<Verdict>} options.verify
 * @param {number} [options.maxRounds=3]
 * @param {AbortSignal} [options.signal] Stop generation, repair, or waiting on verification.
 * @param {Parameters<typeof generateDiff>[2]} [options.generate]
 * @param {Parameters<typeof smartapply>[2]} [options.apply]
 * @returns {Promise<{ files: Record<string, string>, verified: boolean, log: TransformRound[] }>}
 */
export async function transform(files, goal, { verify, maxRounds = 3, generate, apply, signal }) {
  if (typeof verify !== 'function') throw new TypeError('verify must be a function');
  if (!Number.isSafeInteger(maxRounds) || maxRounds < 1) {
    throw new RangeError('maxRounds must be a positive integer');
  }

  throwIfAborted(signal);
  if (signal) {
    generate = { ...generate, signal: generate?.signal ? AbortSignal.any([signal, generate.signal]) : signal };
    apply = { ...apply, signal: apply?.signal ? AbortSignal.any([signal, apply.signal]) : signal };
  }
  let current = { ...files };
  let prompt = goal;
  /** @type {TransformRound[]} */
  const log = [];
  for (let round = 1; round <= maxRounds; round++) {
    throwIfAborted(signal);
    const diff = await generateDiff(buildEnvironment(current), prompt, generate);
    let error = null;
    try {
      current = await smartapply(diff, current, apply);
    } catch (cause) {
      if (!(cause instanceof SmartApplyError)) throw cause;
      error = String(cause);
    }

    if (error === null) error = await withSignal(signal, () => verificationError(verify, current));
    throwIfAborted(signal);

    log.push({ round, diff, error });
    if (error === null) return { files: current, verified: true, log };
    prompt = `${goal}\n\nPrevious round failed:\n${error}`;
  }
  return { files: current, verified: false, log };
}

/**
 * @param {(files: Record<string, string>) => Verdict | Promise<Verdict>} verify
 * @param {Record<string, string>} files
 * @returns {Promise<string | null>}
 */
async function verificationError(verify, files) {
  let verdict;
  try {
    verdict = await verify({ ...files });
  } catch (cause) {
    return String(cause) || 'Verification failed';
  }
  if (verdict === undefined || verdict === true) return null;
  if (verdict === false || typeof verdict === 'string') return verdict || 'Verification failed';
  throw new TypeError('verify must return true, false, a diagnostic string, or undefined');
}
