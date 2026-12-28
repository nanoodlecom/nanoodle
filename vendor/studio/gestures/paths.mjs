// Shared OUHD-L pressure decoding and seeded row selection from the gesture study.
export function restore(values, beta) {
  const a = Array.from(values), mid = Math.floor(a.length / 2)
  for (let i = mid - 1; i >= 0; --i) a[i] += beta * a[i + 1]
  for (let i = mid + 1; i < a.length; ++i) a[i] += beta * a[i - 1]
  return a
}
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
export function rng(seed = 1) {
  if (!Number.isSafeInteger(seed)) throw new TypeError('Expected an integer seed')
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let v = Math.imul(a ^ (a >>> 15), a | 1)
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61)
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296
  }
}
