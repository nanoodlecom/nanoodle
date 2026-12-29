/** Author inks. Raw samples and the editor's post-sampling contrast check are separate.
 * Oklab matrices after Björn Ottosson, revised 2021. See README.md.
 */
import { Dense } from '../../core/reader.mjs'
import { sampler, clamp } from '../../core/sample.mjs'

export function parseInk(value) {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value) || value.length !== 7)
    throw TypeError('Provide six hexadecimal digits after #.')
  return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16))
}
function css(channels) {
  return (
    '#' +
    channels
      .map((v) =>
        Math.round(clamp(v, 0, 255))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
function linear(value) {
  return parseInk(value).map((v) =>
    v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
  )
}
function light(color) {
  const [r, g, b] = linear(color)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function ratio(a, b) {
  const x = light(a) + 0.05,
    y = light(b) + 0.05
  return Math.max(x, y) / Math.min(x, y)
}
export function readableInk(ground) {
  return ratio('#ffffff', ground) > ratio('#000000', ground) ? '#ffffff' : '#000000'
}
export function oklab(color) {
  const [r, g, b] = linear(color)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
export function fromOklab([l, a, b]) {
  if (![l, a, b].every(Number.isFinite)) throw TypeError('Expected Oklab coordinates.')
  const u = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const v = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const w = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return css(
    [
      4.0767416621 * u - 3.3077115913 * v + 0.2309699292 * w,
      -1.2684380046 * u + 2.6097574011 * v - 0.3413193965 * w,
      -0.0041960863 * u - 0.7034186147 * v + 1.707614701 * w,
    ].map((x) => 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)),
  )
}
function summary(background, title, support) {
  const a = oklab(title),
    b = oklab(support)
  const gap = Math.hypot(...a.map((v, i) => v - b[i]))
  const contrast = [ratio(title, background), ratio(support, background)]
  return {
    background,
    title,
    support,
    contrast,
    distance: gap,
    same: title === support,
    clear: Math.min(...contrast) >= 4.5,
  }
}
function pair(y, code) {
  const marked = code.includes('point'),
    tied = y[6] >= 0.5
  const output = [0, 1].map((i) => {
    if (marked) {
      const black = y[7 + i],
        white = y[9 + i]
      if (black >= 0.5 && black >= white) return '#000000'
      if (white >= 0.5 && white > black) return '#ffffff'
    }
    const coords = Array.from(y.slice(i * 3, i * 3 + 3))
    return code.endsWith('raw') ? css(coords.map((c) => c * 255)) : fromOklab(coords)
  })
  if (tied) output[1] = output[0]
  return output
}
export function createPosterInks(pack) {
  const net = pack instanceof Dense ? pack : new Dense(pack)
  const { encoding, study, run } = net.metadata
  const accent = study === 'accentink',
    shared = study === 'sharedink',
    sized = encoding?.startsWith('sized')
  const hasState = ['sameok', 'sameraw', 'pointok', 'pointraw', 'sizedok', 'sizedpoint'].includes(encoding)
  const valid = shared
    ? hasState
    : accent
      ? encoding === 'spotsimple'
      : study === 'ink' && encoding === 'duosimple'
  if (
    !valid ||
    net.count !== 512 ||
    net.inDim !== (sized ? 8 : accent ? 6 : 3) ||
    net.outDim !== (shared ? (encoding.includes('point') ? 11 : 7) : accent ? 3 : 6)
  )
    throw TypeError('Expected a poster ink model.')
  function input(request) {
    const background = css(parseInk(request.background))
    const context = oklab(background)
    if (accent) context.push(...oklab(request.support))
    if (sized) {
      const values = ['aspect', 'titleSize', 'supportSize', 'titleChars', 'supportChars'].map(
        (k) => request[k],
      )
      if (!values.every((v) => Number.isFinite(v) && v > 0))
        throw RangeError('Include aspect, relative font sizes and nonspace character counts.')
      context.push(...values.map(Math.log))
    }
    return { context, background }
  }
  function sample(request) {
    const { context, background } = input(request)
    const row = request.row ?? sampler(request.seed ?? 1)(net.count)
    const y = net.draw(context, row)
    const [title, support] = accent ? [fromOklab(y), css(parseInk(request.support))] : pair(y, encoding)
    return { run, row, ...summary(background, title, support) }
  }
  function suggest(request, { tries = 64 } = {}) {
    if (!Number.isInteger(tries) || tries < 1 || tries > net.count) throw RangeError('Choose 1 to 512 draws.')
    if (accent && ratio(request.support, request.background) < 4.5)
      throw RangeError(
        'The locked supporting ink needs more contrast. Try ' +
          readableInk(request.background) +
          ' or change the paper.',
      )
    const first = sample(request)
    let close
    for (let i = 0; i < tries; i++) {
      const q = i ? sample({ ...request, row: (first.row + i * 163) % net.count }) : first
      if (!q.clear) continue
      if (!accent || q.distance >= 0.04) return { ...q, first, checked: i + 1, source: 'model' }
      close ??= q
    }
    if (close) return { ...close, first, checked: tries, source: 'similar' }
    const title = readableInk(first.background)
    return {
      run,
      row: null,
      ...summary(first.background, title, accent ? first.support : title),
      first,
      checked: tries,
      source: 'contrast rule',
    }
  }
  return { sample, suggest, input, run, count: net.count, accent, shared, sized }
}
