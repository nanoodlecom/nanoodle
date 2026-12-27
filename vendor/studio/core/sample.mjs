// Seeded row selection for reproducible offline studies. Used only to address a learned table.
export function sampler(seed = 1) {
  if (!Number.isSafeInteger(seed)) throw new TypeError('Seed must be an integer')
  let k = seed | 0
  return (n) => {
    if (!Number.isInteger(n) || n < 1) throw new TypeError('Missing particle count')
    let t = (k = (k + 0x6d2b79f5) | 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
  }
}
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
export function argmax(a) {
  if (!a?.length) throw new TypeError('Expected scores')
  let best = 0
  for (let j = 1; j < a.length; j++) if (a[j] > a[best]) best = j
  return best
}
