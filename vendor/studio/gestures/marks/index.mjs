/** Read a finished red pencil profile. The borrowed clock and the optional renderer are separate. */
import { rng } from '../paths.mjs'
const K = 25
export const tones = ['light', 'medium', 'heavy']
function basis(n) {
  return Array.from({ length: n }, (_, i) =>
    Float64Array.from(
      { length: n },
      (_, k) => Math.sqrt((k ? 2 : 1) / n) * Math.cos((Math.PI * (i + 0.5) * k) / n),
    ),
  )
}
const shape = basis(23),
  visible = basis(25)
const decode = (v, first, table) => table.map((r) => r.reduce((a, w, j) => a + w * v[first + j], 0))

export function readMark(model, span, tone, row) {
  if (!Number.isFinite(span) || span < 269 || span > 1497)
    throw new RangeError('Use a reference span from 269 to 1497 scan pixels.')
  if (!tones.includes(tone)) throw new RangeError('Choose light, medium or heavy pencil.')
  if (
    model?.metadata?.study !== 'marks' ||
    model.metadata.encoding !== 'spectrum' ||
    model.inDim !== 3 ||
    model.outDim !== 73
  )
    throw new TypeError('Expected the red pencil model.')
  const v = model.draw([Math.log(span / 1811), tones.indexOf(tone) - 1, +(tone === 'medium')], row)
  const y = [0, ...decode(v, 0, shape), 0]
  const response = decode(v, 23, visible).map(Math.exp)
  const width = decode(v, 48, visible).map(Math.exp)
  const average = response.reduce((s, x) => s + x, 0) / K
  const band = tones[+(average >= 130) + +(average >= 170)]
  return { y, response, width, span, tone, band, row, average }
}

function valid(p) {
  return (
    p.y.every((y) => Math.abs(y) <= 0.055 * p.span) &&
    p.width.every((w) => w > 0 && w <= 8) &&
    p.response.every((x) => x > 0 && x <= 910)
  )
}

export function sampleMark(model, { span = 995, tone = 'medium', seed = 1 } = {}) {
  const next = rng(seed),
    first = Math.floor(next() * model.count)
  for (let retry = 0; retry < model.count; ++retry) {
    const p = readMark(model, span, tone, (first + retry * 173) % model.count)
    if (valid(p)) return { ...p, retry }
  }
  throw new RangeError('No usable pencil span under these settings.')
}

// Equal arc steps on a measured-time connector. The scan itself supplies no clock.
export function clockForMark(stroke) {
  if (!Array.isArray(stroke) || stroke.length < 2) throw new TypeError('Provide a timed connector.')
  const arc = [0]
  for (let i = 0; i < stroke.length; ++i) {
    const a = stroke[i - 1],
      b = stroke[i]
    if (![b.x, b.y, b.timeMs].every(Number.isFinite) || b.timeMs < 0 || (a && a.timeMs >= b.timeMs))
      throw new RangeError('Expected increasing connector times and finite positions.')
    if (a) arc.push(arc.at(-1) + Math.hypot(b.x - a.x, b.y - a.y))
  }
  const total = arc.at(-1)
  if (!(Number.isFinite(total) && total > 0)) throw new RangeError('The connector must move.')
  let j = 1
  return Array.from({ length: K }, (_, i) => {
    if (i === 0) return stroke[0].timeMs
    if (i === K - 1) return stroke.at(-1).timeMs
    const s = (total * i) / (K - 1)
    while (arc[j] < s) ++j
    return (
      stroke[j - 1].timeMs +
      ((s - arc[j - 1]) / (arc[j] - arc[j - 1])) * (stroke[j].timeMs - stroke[j - 1].timeMs)
    )
  })
}

export function placeMark(p, { x1, y1, x2, y2, clock }) {
  const dx = x2 - x1,
    dy = y2 - y1
  if (![x1, y1, x2, y2, dx, dy].every(Number.isFinite) || Math.hypot(dx, dy) === 0)
    throw new RangeError('Choose distinct endpoints.')
  if (
    !valid(p) ||
    p.y.length !== K ||
    p.response.length !== K ||
    p.width.length !== K ||
    p.y[0] !== 0 ||
    p.y.at(-1) !== 0
  )
    throw new TypeError('Expected a complete qualified profile.')
  if (
    clock !== undefined &&
    (!Array.isArray(clock) ||
      clock.length !== K ||
      !clock.every((t, j) => Number.isFinite(t) && t >= 0 && (!j || t > clock[j - 1])))
  )
    throw new TypeError('Expected 25 increasing times.')
  return p.y.map((a, i) => ({
    x: i === K - 1 ? x2 : x1 + (dx * i) / (K - 1) - (dy * a) / p.span,
    y: i === K - 1 ? y2 : y1 + (dy * i) / (K - 1) + (dx * a) / p.span,
    response: p.response[i],
    spread: p.width[i],
    ...(clock ? { timeMs: clock[i] } : {}),
  }))
}
