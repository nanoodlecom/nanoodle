// The reader predicts measured relative paths. These routines restore coordinates,
// reject failed geometry and place an accepted path on a caller-supplied target.
export function restore(values, beta) {
  const a = Array.from(values), mid = Math.floor(a.length / 2)
  for (let i = mid - 1; i >= 0; --i) a[i] += beta * a[i + 1]
  for (let i = mid + 1; i < a.length; ++i) a[i] += beta * a[i - 1]
  return a
}
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
export function positive(value, key) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError('Expected positive ' + key)
  return value
}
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
function integrate(v, total) {
  const bias = (total - v.reduce((s, q) => s + q, 0)) / v.length
  let a = 0
  return Array.from(v, n => (a += n + bias))
}
function distances(q) {
  return q.slice(1).map(([x, y], j) => Math.hypot(x - q[j][0], y - q[j][1]))
}
const sum = a => a.reduce((s, n) => s + n, 0)
const sign = n => n < 0 ? -1 : 1

// Exact minimum distance to the origin in the max norm, including the implied closing chord.
// A segment's minimum occurs at an endpoint or where its two absolute coordinates tie.
export function clearance(q) {
  let value = Infinity
  for (let i = 0; i < q.length; ++i) {
    const [a, b] = q[i], [c, d] = q[(i + 1) % q.length]
    value = Math.min(value, Math.max(Math.abs(a), Math.abs(b)))
    for (const k of [-1, 1]) {
      const h = (k * b - a) / ((c - a) - k * (d - b))
      if (h > 0 && h < 1) value = Math.min(value,
        Math.max(Math.abs(a + h * (c - a)), Math.abs(b + h * (d - b))))
    }
  }
  return value
}

function loop(y) {
  const ms = Math.exp(y[98])
  const angle = [0, ...integrate(y.slice(0, 47), y[99])]
  const r = restore(y.slice(47, 95), .9).map(Math.exp)
  const start = Math.atan2(y[96], y[95]), spin = sign(y[97])
  const mean = sum(r) / r.length
  const sd = Math.sqrt(sum(r.map(v => (v - mean) ** 2)) / r.length)
  const q = r.map((v, i) => [v * Math.cos(start + spin * angle[i]), v * Math.sin(start + spin * angle[i])])
  const turn = Math.abs(angle[47]) / (2 * Math.PI)
  const speed = angle.slice(1).map((a, i) => (a - angle[i]) * sign(angle[47]))
  if (!(ms >= 200 && ms <= 8500 && turn >= .88 && turn <= 1.2 &&
        Math.min(...r) >= .56 && Math.max(...r) <= 1.47 && sd < .22 &&
        Math.min(...speed) > -.28 && Math.max(...speed) < 1.08 &&
        Math.max(...distances(q)) < 1.10 && clearance(q) > .35)) return null
  return { ms, q }
}

function shaft(y) {
  const ms = Math.exp(y[48])
  const x = integrate(y.slice(0, 24), 1), v = integrate(y.slice(24, 48), 0)
  const q = [[0, 0], ...x.slice(0, 23).map((u, i) => [u, v[i]]), [1, 0]]
  const lengths = distances(q)
  if (!(ms >= 55 && ms <= 3300 && q.every((z, i) => Math.abs(z[1]) < .21 &&
        (i === 0 || z[0] - q[i - 1][0] > -.045)) && sum(lengths) < 1.22 &&
        Math.max(...lengths) < .32)) return null
  return { ms, q }
}

function head(y, representation) {
  if (representation !== 'legs') throw new TypeError('Unknown V stroke representation')
  const x1 = restore(y.slice(0, 11), .82)
  const v1 = restore(y.slice(11, 22), .82)
  const x2 = restore(y.slice(22, 33), .82)
  const v2 = restore(y.slice(33, 44), .82)
  const side = sign(y[48]), apex = y[49], gap = Math.exp(y[50]), ms = Math.exp(y[51])
  const a = [-Math.exp(y[44]), side * Math.exp(y[46])]
  const b = [-Math.exp(y[45]), -side * Math.exp(y[47])]
  const l = Math.hypot(...a), r = Math.hypot(...b)
  const leg = (x, v, [u, w]) => x.map((q, i) => [q * u - side * v[i] * w, q * w + side * v[i] * u])
  const q = [a, ...leg(x1, v1, a), [0, 0], ...leg(x2, v2, b), b]
  const lengths = distances(q)
  const angle = Math.abs(Math.atan2(a[1] * b[0] - a[0] * b[1], a[0] * b[0] + a[1] * b[1]))
  if (!(ms >= 55 && ms <= 2700 && apex > .14 && apex < .87 && gap >= 4 && gap < 1900 &&
        Math.min(l, r) > .055 && Math.max(l, r) < .85 && a[0] < -.035 && b[0] < -.035 &&
        a[1] * b[1] < 0 && Math.min(Math.abs(a[1]), Math.abs(b[1])) > .019 &&
        angle > .255 && angle < 2.42 && l / r > .32 && l / r < 3.1 &&
        Math.max(...q.map(p => p[0])) < .03 && sum(lengths.slice(0, 12)) / l < 1.74 &&
        sum(lengths.slice(12)) / r < 1.74)) return null
  return { ms, q, gap, apex }
}

export function drawValid(model, x, next, read) {
  // Every pack has a power-of-two particle count, so an odd step visits every row.
  const start = Math.floor(next() * model.count)
  const stride = Math.floor(next() * model.count) | 1
  for (let retry = 0; retry < model.count; ++retry) {
    const row = (start + stride * retry) % model.count
    const result = read(model.draw(x, row), model.metadata.adapter.representation)
    if (result) return { ...result, row, retry }
  }
  throw new RangeError('No plausible path in this particle table for the given target')
}

export function callout(models, kind, options = {}) {
  const next = rng(options.seed), strokes = [], rows = [], retries = []
  const save = (trace, convert, start) => {
    rows.push(trace.row)
    retries.push(trace.retry)
    const pts = trace.q.map((q, i) => {
      const [x, y] = convert(...q)
      const t = trace.apex == null ? i / (trace.q.length - 1)
        : i <= 12 ? trace.apex * i / 12 : trace.apex + (1 - trace.apex) * (i - 12) / 12
      return { x, y, timeMs: start + t * trace.ms }
    })
    strokes.push(pts)
  }
  if (kind === 'circle') {
    const { x, y, width, height, padding = 6 } = options
    if (![x, y, padding].every(Number.isFinite) || padding < 0) throw new TypeError('Invalid target box')
    const w = positive(width, 'width') + 2 * padding
    const h = positive(height, 'height') + 2 * padding
    const size = positive(options.canvasSize ?? Math.max(w, h) / .39, 'canvasSize')
    const cond = [Math.log(clamp(Math.max(w, h) / size, .15, 1.02)),
      Math.log(clamp(Math.max(w, h) / Math.min(w, h), 1, 3.85))]
    const result = drawValid(models.loop, cond, next, loop)
    const scale = (1 + 1e-9) / clearance(result.q)
    save(result, (a, b) => {
      const [u, v] = w < h ? [-b, a] : [a, b]
      return [x + width / 2 + w / 2 * scale * u, y + height / 2 + h / 2 * scale * v]
    }, 0)
  } else if (kind === 'line' || kind === 'underline' || kind === 'arrow') {
    const { x1, y1, x2, y2 } = options
    if (![x1, y1, x2, y2].every(Number.isFinite)) throw new TypeError('Invalid endpoints')
    const dx = x2 - x1, dy = y2 - y1, len = positive(Math.hypot(dx, dy), 'line length')
    const arrow = kind === 'arrow'
    const scale = len / positive(options.canvasSize ?? len / .265, 'canvasSize')
    const axis = [dx / len, dy / len]
    const body = drawValid(models.shaft, [Math.log(clamp(scale, .085, 1.31)), ...axis, +arrow], next, shaft)
    const place = (x, y) => (u, v) => [x + dx * u - dy * v, y + dy * u + dx * v]
    save(body, place(x1, y1), 0)
    // Preserve the user's endpoint exactly even under floating point cancellation.
    strokes[0][24].x = x2
    strokes[0][24].y = y2
    if (arrow) {
      const mids = [body.q[6], body.q[12], body.q[18]]
      const x = [Math.log(clamp(scale, .092, .94)), ...axis, Math.log(body.ms),
        ...mids.map(q => q[0]), ...mids.map(q => q[1])]
      const tip = drawValid(models.head, x, next, head)
      save(tip, place(x2, y2), body.ms + tip.gap)
    }
  } else throw new RangeError('Expected circle, line, underline or arrow')
  const originalMs = strokes.at(-1).at(-1).timeMs
  const durationMs = positive(options.durationMs ?? originalMs, 'durationMs')
  if (durationMs !== originalMs) {
    for (const points of strokes) for (const p of points) p.timeMs = p.timeMs / originalMs * durationMs
  }
  return { strokes, durationMs, rows, retries }
}
