// Role-conditioned alternatives and reformatting, in artboard fractions. No document copy is stored.
import { Dense } from '../core/reader.mjs'
import { sampler, clamp, argmax } from '../core/sample.mjs'

export const roles = ['photo', 'title', 'support', 'accent']
const zero = [0, 0, 0, 0]
const vector = (b) => (b ? [b.left, b.top, b.width, b.height] : null)
const box = (a) => (a ? { left: a[0], top: a[1], width: a[2], height: a[3] } : null)
function valid(a) {
  return (
    a?.length === 4 &&
    a.every(Number.isFinite) &&
    a[0] >= 0 &&
    a[1] >= 0 &&
    a[2] > 0.001 &&
    a[3] > 0.001 &&
    a[0] + a[2] <= 1.00001 &&
    a[1] + a[3] <= 1.00001
  )
}
function lengths(text, optional) {
  if (optional && (text == null || text === '')) return [0, 0]
  if (typeof text !== 'string' || !text.trim()) throw new TypeError('Expected non-empty copy')
  const lines = text.trim().split(/\r\n?|\n/)
  const width = Math.max(...lines.map((t) => Array.from(t.trim()).length))
  if (width > 100 || lines.length > 6 || Array.from(text.replace(/\s/g, '')).length > 180)
    throw new RangeError('Use up to 100 characters per line, six lines and 180 letters per role')
  return [width, lines.length]
}
function brief(data) {
  const { aspect, title, support, photo, background, accent } = data
  if (!Number.isFinite(aspect) || aspect < 0.45 || aspect > 2.5)
    throw new RangeError('Aspect must be between .45 and 2.5')
  return [aspect, ...lengths(title, false), ...lengths(support, true), +!!photo, +!!background, +!!accent]
}
function features(b) {
  const [ratio, n, h, m, k, ...rest] = b
  return [Math.log(ratio), Math.log1p(n), Math.log(h), Math.log1p(m), Math.log1p(k), ...rest]
}
const encode = ([x, y, w, h]) => [x + w / 2, y + h / 2, Math.log(w), Math.log(h)]
function relation(b, title, r, signed = false) {
  const [x, y, w, h] = b
  const a = [w < 0.998 ? x / (1 - w) : 0.5, h < 0.998 ? y / (1 - h) : 0.5, w, h].map((u) =>
    Math.asin(clamp(2 * u - 1, -1, 1)),
  )
  if (r < 2) return a.concat(new Array(9).fill(0))
  const [l, t, m, n] = title
  const gaps = [t - y - h, y - t - n, l - x - w, x - l - m],
    side = argmax(gaps)
  const offsets = [0, 0.5, 1].map((q) => (side < 2 ? x + q * w - l - q * m : y + q * h - t - q * n))
  const j = argmax(offsets.map((v) => -Math.abs(v)))
  return [
    ...a,
    ...gaps.map((_, i) => +(i === side)),
    Math.asinh(15 * (signed ? gaps[side] : Math.max(0, gaps[side]))),
    ...offsets.map((_, i) => +(i === j)),
    Math.asinh(35 * offsets[j]),
  ]
}
function related(boxes, r) {
  return r === 1 && boxes[0] ? relation(boxes[1], boxes[0], 2, true) : relation(boxes[r], boxes[1], r)
}
function unpack(z, placed, r, connected = false) {
  const [rx, ry, a, b] = z.slice(0, 4).map((v) => 0.5 + 0.5 * Math.sin(clamp(v, -Math.PI / 2, Math.PI / 2)))
  const w = Math.max(0.008, a),
    h = Math.max(0.008, b)
  let x = rx * (1 - w),
    y = ry * (1 - h)
  if (r >= 2 || (connected && r === 1 && placed[0])) {
    const [tx, ty, tw, th] = placed[r === 1 ? 0 : 1]
    const side = argmax(z.slice(4, 8))
    const gap = Math.sinh(clamp(z[8], r === 1 ? -3.5 : 0, 3.5)) / 15
    const q = argmax(z.slice(9, 12)) * 0.5
    const shift = Math.sinh(clamp(z[12], -4, 4)) / 35
    const xx = side < 2 ? tx + q * (tw - w) + shift : side === 2 ? tx - w - gap : tx + tw + gap
    const yy = side < 2 ? (side === 0 ? ty - h - gap : ty + th + gap) : ty + q * (th - h) + shift
    if (xx >= -0.05 && yy >= -0.05 && xx + w <= 1.05 && yy + h <= 1.05) {
      x = clamp(xx, 0, 1 - w)
      y = clamp(yy, 0, 1 - h)
    }
  }
  return [x, y, w, h]
}
function bound([x, y, w, h]) {
  w = clamp(w, 0.007, 1)
  h = clamp(h, 0.007, 1)
  return [clamp(x, 0, 1 - w), clamp(y, 0, 1 - h), w, h]
}
function clearOfPicture(slots, i) {
  if (!slots?.[0] || !slots[i]) return false
  const [x, y, w, h] = slots[0],
    [l, t, a, b] = slots[i]
  const overlap =
    Math.max(0, Math.min(x + w, l + a) - Math.max(x, l)) *
    Math.max(0, Math.min(y + h, t + b) - Math.max(y, t))
  return overlap <= 0.025 * a * b
}
function project(slots, margin, pad, protectedBox, original, locked = false) {
  // A caller may protect one absolute subject rectangle. A picture itself may sit behind foreground copy.
  const obstacles = protectedBox ? [protectedBox] : [],
    out = [slots[0]]
  for (let i = 1; i < 4; i++) {
    if (!slots[i]) {
      out.push(null)
      continue
    }
    let [x, y, w, h] = slots[i]
    const lo = margin,
      hi = 1 - lo
    w = clamp(w, 0.008, hi - lo)
    h = clamp(h, 0.008, hi - lo)
    x = clamp(x, lo, hi - w)
    y = clamp(y, lo, hi - h)
    let rects = [[lo, lo, hi, hi]]
    const planes = (locked && i < 3) || clearOfPicture(original, i) ? [...obstacles, slots[0]] : obstacles
    for (const [l, t, a, b] of planes) {
      const end = l + a + pad,
        bot = t + b + pad,
        left = l - pad,
        top = t - pad,
        next = []
      for (const [L, T, R, B] of rects) {
        if (left >= R || end <= L || top >= B || bot <= T) {
          next.push([L, T, R, B])
          continue
        }
        const choices = [
          [L, T, Math.min(left, R), B],
          [Math.max(L, end), T, R, B],
          [L, T, R, Math.min(top, B)],
          [L, Math.max(T, bot), R, B],
        ]
        next.push(...choices.filter(([l, t, r, b]) => r - l > 0.008 && b - t > 0.008))
      }
      rects = next
    }
    let best = null,
      value = Infinity
    for (const [L, T, R, B] of rects) {
      const width = Math.min(w, R - L),
        height = Math.min(h, B - T)
      const left = clamp(x + (w - width) / 2, L, R - width),
        top = clamp(y + (h - height) / 2, T, B - height)
      const cost = (left - x) ** 2 + (top - y) ** 2 + 0.45 * ((1 - width / w) ** 2 + (1 - height / h) ** 2)
      if (cost < value) {
        value = cost
        best = [left, top, width, height]
      }
    }
    if (!best) return null
    out.push(best)
    obstacles.push(best)
  }
  return out
}
function modelOf(m) {
  return m instanceof Dense ? m : new Dense(m)
}
function proposal(net, data, prior, options) {
  const {
    seed = 1,
    margin = 0.024,
    pad = 0.012,
    subject = null,
    preservePhoto = false,
    rows = null,
    picture = null,
  } = options
  const next = sampler(seed),
    key = net.metadata.encoding
  if (![margin, pad].every((v) => Number.isFinite(v) && v >= 0 && v <= 0.2))
    throw new RangeError('Use fractional margins and spacing from 0 to .2')
  if (subject && !valid(vector(subject)))
    throw new RangeError('Expected a subject rectangle within the artboard')
  const target = brief(data),
    base = features(target)
  const fixed = picture == null ? null : vector(picture)
  if (picture != null && (prior || !data.photo || !valid(fixed))) {
    throw new RangeError('Lock a valid picture rectangle only when composing a new layout with a picture')
  }
  if (fixed && (Math.min(fixed[2],fixed[3])<.13 || fixed[2]*fixed[3]<.075 || fixed[2]*fixed[3]>.84)) {
    throw new RangeError('Use a picture covering 7.5% to 84% of the design with each side at least 13%')
  }
  if(fixed && rows?.[0]!=null) throw new RangeError('A locked picture does not use a particle row')
  const active = [!!target[5], true, !!target[4], !!target[7]]
  const old = prior && roles.map((name) => vector(prior.slots[name]))
  const source = prior && features(brief(prior.content))
  if (old && old.some((b, i) => !!b !== active[i] || (b && !valid(b))))
    throw new RangeError('Keep the same roles when changing the canvas')
  for (let attempt = 0; attempt < (rows ? 1 : 24); attempt++) {
    const boxes = Array(4).fill(null),
      used = Array(4).fill(null)
    for (let r = 0; r < 4; r++) {
      if (!active[r]) continue
      if (!r && fixed) {
        boxes[0]=fixed
        continue
      }
      const seen = boxes.slice(0, 3).flatMap((b) => b || zero)
      const role = roles.map((_, i) => +(i === r))
      const x = old
        ? [
            ...base,
            ...source.slice(0, 5),
            base[0] - source[0],
            ...role,
            ...encode(old[r]),
            ...old.flatMap((b) => b || zero),
            ...seen,
          ]
        : [...base, ...role, ...seen]
      const connected = ['framed', 'retarget', 'offset','anchor'].includes(key)
      const first = old && (connected ? related(old, r) : relation(old[r], old[1], r))
      if (old && (key === 'reflow' || connected)) x.push(...first)
      used[r] = rows ? rows[r] : next(net.count)
      const output = Array.from(net.draw(x, used[r]))
      let b
      if (key === 'offset')
        for (const i of [0, 1, 2, 3, 8, 12]) output[i] = first[i] + Math.sinh(clamp(output[i], -4, 4)) / 3
      if (key === 'structure' || key === 'reflow' || connected) b = unpack(output, boxes, r, connected)
      else {
        const [u, v, s, t] = key === 'delta' ? encode(old[r]).map((q, j) => q + output[j]) : output
        const w = key === 'direct' ? s : Math.exp(clamp(s, -10, 2)),
          h = key === 'direct' ? t : Math.exp(clamp(t, -10, 2))
        b = key === 'relative' ? [u * (1 - w), v * (1 - h), w, h] : [u - w / 2, v - h / 2, w, h]
      }
      boxes[r] = bound(b)
    }
    const safe = project(boxes, margin, pad, vector(subject), preservePhoto ? old : null, !!fixed)
    if (!safe) continue
    const adjusted = roles.filter((_, i) => safe[i]?.some((a, j) => Math.abs(a - boxes[i][j]) > 1e-5))
    const shape = (arr) => Object.fromEntries(roles.map((role, j) => [role, box(arr[j])]))
    return {
      content: { ...data },
      slots: shape(safe),
      proposals: shape(boxes),
      adjusted,
      seed,
      rows: used,
      attempts: attempt + 1,
      run: net.metadata.run,
      ...(fixed ? {lockedPicture:true}:{}),
    }
  }
  throw new RangeError('No free rectangle for this copy. Reduce padding or the protected area.')
}
export function createLayouts({ layout, reformat, anchor }) {
  const all = modelOf(layout),
    pairs = modelOf(reformat),
    fixed = anchor == null ? null : modelOf(anchor)
  if(fixed && (fixed.metadata.encoding!=='anchor'||fixed.inDim!==24||fixed.outDim!==13))
    throw new TypeError('Expected a fixed-picture model')
  return {
    compose: (content, options = {}) =>
      proposal(options.picture!=null && fixed && !options.useBroad ? fixed : all, content, null, options),
    adapt: (original, changes, options = {}) =>
      proposal(pairs, { ...original.content, ...changes }, original, options),
  }
}
