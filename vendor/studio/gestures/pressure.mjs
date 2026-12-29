import { restore, clamp, rng } from './paths.mjs'

function timed(points) {
  if (!Array.isArray(points) || points.length < 2)
    throw new TypeError('Expected a stroke with at least two timed pen positions')
  for (let j = 0; j < points.length; ++j) {
    const p = points[j]
    if (![p?.x, p?.y, p?.timeMs].every(Number.isFinite) || (j && points[j - 1].timeMs >= p.timeMs))
      throw new RangeError('Expected finite positions and strictly increasing timestamps')
  }
  const start = points[0].timeMs
  const duration = points.at(-1).timeMs - start
  let i = 1
  const grid = Array.from({ length: 25 }, (_, j) => {
    const t = j === 24 ? points.at(-1).timeMs : start + duration * j / 24
    while (i + 1 < points.length && points[i].timeMs < t) ++i
    const a = points[i - 1], b = points[i]
    const f = (t - a.timeMs) / (b.timeMs - a.timeMs)
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, timeMs: t }
  })
  return { start, duration, grid }
}
function geometry(points, duration, variant) {
  const delta = points.slice(1).map((p, i) => [p.x - points[i].x, p.y - points[i].y])
  const speed = delta.map(d => Math.hypot(...d))
  const length = speed.reduce((a, b) => a + b, 0)
  if (!Number.isFinite(length) || length < 1e-9) throw new RangeError('The stroke must travel a measurable distance')
  const rel = speed.map(a => a / length)
  const pairs = [], net = [0, 0], coarse = []
  for (let i = 0; i < 24; i += 2) {
    for (let axis = 0; axis < 2; ++axis) {
      const a = (delta[i][axis] + delta[i + 1][axis]) / length
      pairs.push(a)
      net[axis] += a
    }
    coarse.push(rel[i] + rel[i + 1])
  }
  const base = [Math.log(clamp(duration, 30, 3600)), Math.hypot(...net)]
  if (variant === 'full') return [...base, ...pairs, ...rel]
  if (variant === 'mixed') return [...base, ...net, ...pairs,
    ...coarse.map(Math.sqrt), ...rel.slice(0, 2).map(Math.sqrt), ...rel.slice(-2).map(Math.sqrt),
    rel.reduce((a, b) => a + b * b, 0), rel.slice(1).reduce((a, b, i) => a + Math.abs(b - rel[i]), 0)]
  throw new TypeError('Unknown pressure context')
}

function interpolate(v, f) {
  const i = clamp(f, 0, 1) * (v.length - 1)
  const j = Math.min(v.length - 2, Math.floor(i))
  return v[j] + (v[j + 1] - v[j]) * (i - j)
}
export function pressure(model, points, options = {}) {
  const { start, duration, grid } = timed(points)
  const { inputs, power, beta, tiltDelta, sensor } = model.metadata.adapter
  const x = geometry(grid, duration, inputs)
  const row = options.row ?? Math.floor(rng(options.seed)() * model.count)
  const values = model.draw(x, row)
  const p = restore(values.slice(0, 25), beta).map(v => clamp(v, 0, 1) ** (1 / power))
  const tilt = index => {
    const v = Array.from(values.slice(index, index + 5), q => q * sensor)
    let raw = v
    if (tiltDelta) {
      raw = [0]
      for (let i = 1; i <= 4; ++i) raw.push(raw[i - 1] + 90 * Math.sinh(clamp(v[i], -4.38, 4.38)))
      const center = raw.reduce((a, b) => a + b, 0) / 5
      raw = raw.map(q => q + v[0] - center)
    }
    return raw.map(q => clamp(q / 7500, -1, 1))
  }
  const xTilt = tilt(25), yTilt = tilt(30)
  return (options.uniform ? grid : points).map(({ x, y, timeMs }) => {
    const t = (timeMs - start) / duration
    return { x, y, timeMs, pressure: interpolate(p, t), tiltX: interpolate(xTilt, t), tiltY: interpolate(yTilt, t) }
  })
}
