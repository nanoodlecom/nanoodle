/** @param {AbortSignal} [signal] */
function abortError(signal) {
  return signal.reason?.name === 'AbortError'
    ? signal.reason
    : new DOMException('The operation was aborted.', 'AbortError');
}

/** @param {AbortSignal} [signal] */
export function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError(signal);
}

/** Stop waiting on abort, including when an injected client ignores the signal.
 * @template T
 * @param {AbortSignal | undefined} signal
 * @param {() => Promise<T>} start
 * @returns {Promise<T>}
 */
export async function withSignal(signal, start) {
  throwIfAborted(signal);
  if (!signal) return start();
  let onAbort;
  try {
    return await new Promise((resolve, reject) => {
      onAbort = () => reject(abortError(signal));
      signal.addEventListener('abort', onAbort, { once: true });
      Promise.resolve(start()).then(resolve, reject);
    });
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

/**
 * @param {number} ms
 * @param {AbortSignal} [signal]
 */
export async function waitForRetry(ms, signal) {
  let timer;
  try {
    await withSignal(signal, () => new Promise((resolve) => { timer = setTimeout(resolve, ms); }));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @template T
 * @param {T[]} items
 * @param {number} limit
 * @param {(item: T, index: number) => Promise<void>} fn
 * @returns {Promise<void>}
 */
export async function mapLimit(items, limit, fn) {
  if (!items.length) return;
  let cursor = 0;
  const workers = Math.min(limit, items.length);
  const run = async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      try {
        await fn(items[index], index);
      } catch (err) {
        cursor = items.length;
        throw err;
      }
    }
  };
  await Promise.all(Array.from({ length: workers }, () => run()));
}
