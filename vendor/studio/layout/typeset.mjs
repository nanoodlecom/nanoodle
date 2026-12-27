// Optional production guard, kept separate from training and from the learned geometry scores.
// The caller supplies real glyph widths at 1px or the browser measures them at a 100px reference.
import { roles } from './index.mjs'
export function textMetrics(context, fonts = {}) {
  if (!context?.measureText) throw new TypeError('A 2D canvas context is required')
  return (text, role) => {
    context.save()
    context.font = fonts[role] || (role === 'title' ? '700 ' : '500 ') + '100px sans-serif'
    const m = context.measureText(text)
    const width = Math.max(m.width, (m.actualBoundingBoxLeft || 0) + (m.actualBoundingBoxRight || 0))
    context.restore()
    return width / 100
  }
}
export function fitText(plan, width, height, measure) {
  if (typeof measure !== 'function' || ![width, height].every((x) => x > 0 && Number.isFinite(x)))
    throw new TypeError('Provide canvas size and glyph measurements')
  const out = {}
  for (const k of ['title', 'support']) {
    const box = plan.slots[k]
    if (!box) continue
    const lines = plan.content[k]
      .trim()
      .split(/\r\n?|\n/)
      .map((l) => l.trim())
    const maxWidth = Math.max(...lines.map((l) => measure(l, k)))
    if (!(maxWidth > 0 && Number.isFinite(maxWidth))) throw new RangeError('No measurable copy')
    const lineHeight = k === 'title' ? 1.08 : 1.22
    const fontSize = Math.min(
      (box.width * width) / maxWidth,
      (box.height * height) / (lineHeight * lines.length),
    )
    out[k] = {
      lines,
      lineHeight: fontSize * lineHeight,
      fontSize,
      centerX: width * (box.left + box.width / 2),
      centerY: height * (box.top + box.height / 2),
    }
  }
  return out
}
function space(box, aside) {
  if (!box || !aside) return 0
  return (
    (Math.max(0, Math.min(box.left + box.width, aside.left + aside.width) - Math.max(box.left, aside.left)) *
      Math.max(0, Math.min(box.top + box.height, aside.top + aside.height) - Math.max(box.top, aside.top))) /
    (box.width * box.height)
  )
}
// Keep one actual proposal with its selected particle rows and exact guard results.
// Minimizing sum of L1 distances to all peers is the sample medoid for box coordinates.
export function representative(plans) {
  if (!Array.isArray(plans) || !plans.length || plans.length > 128)
    throw new RangeError('Supply 1 to 128 proposals')
  const keys = roles.filter((name) => plans[0].slots[name])
  const coordinates = plans.map((p) => {
    if (!keys.length || roles.some((k) => !!p.slots[k] !== keys.includes(k)))
      throw new TypeError('Keep the same roles')
    const values = keys.flatMap((k) => {
      const b = p.slots[k]
      return [b.left, b.top, b.width, b.height]
    })
    if (!values.every(Number.isFinite)) throw new TypeError('Expected finite box coordinates')
    return values
  })
  const costs = new Float64Array(plans.length)
  for (let i = 1; i < plans.length; i++)
    for (let j = 0; j < i; j++) {
      let d = 0
      for (let k = 0; k < coordinates[i].length; k++) d += Math.abs(coordinates[i][k] - coordinates[j][k])
      costs[i] += d
      costs[j] += d
    }
  return plans[costs.indexOf(Math.min(...costs))]
}
export function readable(layouts, input, options) {
  const {
    original = null,
    width,
    height,
    measure,
    seed = 1,
    tries = 64,
    minimumTitle = 26,
    minimumSupport = 14,
    minimumMark = 14,
    minimumRatio = 1.4,
    noPhotoText = false,
    shortlist = 1,
    ...geometry
  } = options
  if (!Number.isSafeInteger(tries) || tries < 1 || tries > 512 || !Number.isSafeInteger(seed))
    throw new RangeError('Choose a seed and a finite draw budget')
  if (![minimumTitle, minimumSupport, minimumMark, minimumRatio].every((v) => Number.isFinite(v) && v > 0))
    throw new RangeError('Expected positive limits')
  if (!Number.isSafeInteger(shortlist) || shortlist < 1 || shortlist > 128)
    throw new RangeError('Use a shortlist of 1 to 128')
  const brief = { ...input, aspect: width / height }
  const accepted = []
  let result = null
  for (let i = 0; i < tries; i++) {
    const args = { ...geometry, seed: shortlist === 1 ? seed + i : (seed + i * 1000003) >>> 0 }
    const plan = original ? layouts.adapt(original, brief, args) : layouts.compose(brief, args)
    const text = fitText(plan, width, height, measure)
    const { accent, photo, title, support } = plan.slots
    const flags = []
    if (text.title.fontSize < minimumTitle) flags.push('small title')
    if (text.support?.fontSize < minimumSupport) flags.push('small support')
    if (text.support && text.title.fontSize < minimumRatio * text.support.fontSize)
      flags.push('weak hierarchy')
    if (
      accent &&
      (Math.min(accent.width * width, accent.height * height) < minimumMark ||
        Math.abs(Math.log((accent.width * width) / (accent.height * height))) > 1.65)
    )
      flags.push('small or narrow accent')
    if (
      photo &&
      (photo.width * photo.height < 0.075 ||
        Math.min(photo.width * width, photo.height * height) < minimumTitle * 2)
    )
      flags.push('small picture')
    if (noPhotoText && (space(title, photo) > 0.025 || space(support, photo) > 0.025))
      flags.push('caption over picture')
    const p = { ...plan, text, flags, readable: !flags.length, examined: i + 1 }
    if (p.readable) {
      accepted.push(p)
      if (accepted.length === shortlist)
        return { ...representative(accepted), examined: i + 1, shortlisted: accepted.length }
    }
    if (!result || flags.length < result.flags.length) result = p
  }
  return {
    ...(accepted.length ? representative(accepted) : result),
    examined: tries,
    shortlisted: accepted.length,
  }
}
export function rectInPixels(plan, width, height) {
  return Object.fromEntries(
    roles
      .filter((k) => plan.slots[k])
      .map((k) => {
        const b = plan.slots[k]
        return [
          k,
          { x: b.left * width, y: b.top * height, width: b.width * width, height: b.height * height },
        ]
      }),
  )
}
