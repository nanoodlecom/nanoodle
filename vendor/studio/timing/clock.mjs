// Showcase timing. Adapted for a continuous arc, without a sampled spatial path.
const roles = ['pickup', 'glide', 'settle']
const bounds = [0, 0.46, 0.54, 1]
const trend = Array.from({ length: 12 }, (_, i) => (5.5 - i) / 6)
const clamp = (u, a = 0, b = 1) => Math.max(a, Math.min(b, u))
const sig = (x) => 1 / (1 + Math.exp(-x))
const sum = a => a.reduce((v, x) => v + x, 0)

function ratesForShare(logs, share) {
  // Invert the measured split into a half-share and ten within-take deviations.
  const goal = Math.log(share / (1 - share))
  let u = goal
  for (let n = 0; n < 4; n++) {
    let first = 0,
      last = 0,
      left = 0,
      right = 0
    for (let i = 0; i < 12; i++) {
      const value = Math.exp(logs[i] + u * trend[i])
      if (i < 6) {
        first += value
        left += value * trend[i]
      } else {
        last += value
        right += value * trend[i]
      }
    }
    u -= (Math.log(first) - Math.log(last) - goal) / (left / first - right / last)
  }
  const rates = logs.map((v, i) => Math.exp(v + u * trend[i]))
  const total = sum(rates)
  return rates.map((v) => (12 * v) / total)
}

function valid(rates, duration, label) {
  if (!(duration >= 1.5 && duration <= 8.5)) return false
  if (!rates.every((v) => v >= 0.06 && v <= 2.65)) return false
  for (let i = 1; i < 12; i++) {
    const a = rates[i],
      b = rates[i - 1]
    if (Math.abs(a - b) > 0.75 || Math.max(a / b, b / a) > 2.8) return false
  }
  const share = sum(rates.slice(0, 6)) / 12
  return label === (share < 0.46 ? 0 : share > 0.54 ? 2 : 1)
}

/** Return the clock alone. Angle is the 3D endpoint separation in degrees. */
export function sampleClock(model, angle, dolly, role = 'glide', row = 0) {
  if (
    model?.metadata?.task !== 'showcase-clock-v1' ||
    model.metadata.options?.codec !== 'slope' ||
    model.inDim !== 5 ||
    model.outDim !== 14 ||
    model.count !== 512 ||
    typeof model.draw !== 'function'
  )
    throw new TypeError('Load the showcase timing model')
  if (!Number.isInteger(row) || row < 0 || row >= model.count)
    throw new RangeError('Invalid timing particle row')
  const label = roles.indexOf(role)
  if (label < 0) throw new TypeError('Use pickup, glide or settle')
  if (!Number.isFinite(angle) || angle < 6 - 1e-8 || angle > 60 + 1e-8)
    throw new RangeError('Showcase timing requires 6–60 degrees between endpoint rays')
  if (!Number.isFinite(dolly) || dolly < 0.67 - 1e-8 || dolly > 1.48 + 1e-8)
    throw new RangeError('Showcase timing requires a final radius ratio of 0.67–1.48')
  const radius = Math.log(dolly)
  const x = [Math.log(angle), radius, Math.abs(radius), +(label === 0), +(label === 2)]
  for (let j = 0; j < 16; j++) {
    const id = (row + j * 379) % model.count
    const code = Array.from(model.draw(x, id))
    if (code.length !== 14 || !code.every(Number.isFinite)) throw new TypeError('Invalid timing response')
    const duration = 1.45 + 7.1 * sig(code[0])
    const share = bounds[label] + (bounds[label + 1] - bounds[label]) * sig(code[1])
    const rates = ratesForShare(code.slice(2), clamp(share, 1e-7, 1 - 1e-7))
    if (valid(rates, duration, label))
      return { duration, rates, role, row: id, requestedRow: row, draws: j + 1 }
  }
  throw new RangeError('No valid showcase clock in 16 rows. Try another timing row.')
}

// Monotone cubic progress spans the measured distances in 12 time bins.
export function positionFraction(r, time) {
  if (time <= 0 || time >= 1) return clamp(time)
  const p = r.length * time,
    i = Math.floor(p),
    x = p - i
  const a = r[i],
    l = i ? r[i - 1] : a,
    h = i < r.length - 1 ? r[i + 1] : a
  const left = (2 * l * a) / (l + a),
    right = (2 * a * h) / (a + h)
  const span = a * x * x * (3 - 2 * x) + x * (1 - x) * ((1 - x) * left - x * right)
  let prev = 0
  for (let k = 0; k < i; k++) prev += r[k]
  return clamp((prev + span) / r.length)
}
