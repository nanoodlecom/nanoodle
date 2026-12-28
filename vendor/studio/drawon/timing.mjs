// Pure timing. Original points, their order and the renderer belong to the caller.
const finite = Number.isFinite
export const bins = 16
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))

export function geometry(paths) {
  if (!Array.isArray(paths) || !paths.length || paths.length > 64)
    throw new RangeError('Provide 1 to 64 ordered polylines')
  const raw = paths.map(points => {
    if (!Array.isArray(points) || !points.length || points.length > 1024)
      throw new RangeError('A stroke needs 1 to 1024 points')
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
    const arc = [0]
    for (let j = 0; j < points.length; j++) {
      const point = points[j]
      if (!Array.isArray(point) || point.length !== 2 || !point.every(finite))
        throw new TypeError('Use finite [x, y] points')
      const [x, y] = point
      x0 = Math.min(x0, x); x1 = Math.max(x1, x)
      y0 = Math.min(y0, y); y1 = Math.max(y1, y)
      if (j) arc.push(arc[j-1] + Math.hypot(x-points[j-1][0], y-points[j-1][1]))
    }
    return { x0, x1, y0, y1, points, arc, length: arc.at(-1) }
  })
  const x0 = Math.min(...raw.map(s => s.x0)), y0 = Math.min(...raw.map(s => s.y0))
  const width = Math.max(...raw.map(s => s.x1)) - x0
  const height = Math.max(...raw.map(s => s.y1)) - y0
  const span = Math.max(width, height) || 1
  const distance = raw.reduce((v,s) => v+s.length, 0)
  if (!finite(span) || !finite(distance)) throw new RangeError('Path coordinates are out of range')
  const strokes = raw.map(s => {
    const dot = Math.max(s.x1-s.x0, s.y1-s.y0) <= span * 0.001
    const points = s.points.map(([x,y]) => [(x-x0)/span, (y-y0)/span])
    const arc = s.arc.map(v => v/span)
    return { points, arc, dot, length: s.length/span, weight: dot ? 0.012 : s.length/span }
  })
  return { strokes, distance, span, width: width/span, height: height/span }
}

function settings(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new TypeError('Expected timing options')
  const {duration=1, seed=1, strength=1, variation=1, pauseScale=1} = options
  if (!finite(duration) || duration <= 0) throw new RangeError('Duration must be positive and finite')
  if (!Number.isSafeInteger(seed)) throw new TypeError('Seed must be a safe integer')
  if (![strength, variation].every(v=>finite(v) && v>=0 && v<=1))
    throw new RangeError('Strength and variation must be in [0, 1]')
  if (!finite(pauseScale) || pauseScale < 0 || pauseScale > 4)
    throw new RangeError('Pause scale must be in [0, 4]')
  return {duration, seed, strength, variation, pauseScale}
}

// One row per stroke: sixteen positive elapsed intervals at equal ink distances, then a lift.
export function planner(sample) {
  return (paths, options={}) => {
    const config = settings(options)
    const { duration, strength, pauseScale } = config
    const shape = geometry(paths)
    const { strokes: curves, distance } = shape
    const count = curves.length
    const raw = strength ? sample(shape, config) : curves.map(() => Array(bins+1).fill(1))
    if (!Array.isArray(raw) || raw.length !== count) throw new TypeError('Expected one clock per path')
    let sum = 0
    const elapsed = raw.map((row, i) => {
      if (row?.length !== bins+1) throw new TypeError('Invalid clock width')
      return Array.from(row, (v,j) => {
        if (!finite(v) || (j === bins ? v < 0 : v <= 0)) throw new RangeError('Invalid clock interval')
        const dt = j < bins ? v : i+1 < count ? v*pauseScale : 0
        sum += dt
        return dt
      })
    })
    const mass = curves.reduce((a,c)=>a+c.weight,0)
    const ink = curves.reduce((a,c)=>a+c.length,0)
    let now = 0, drawn = 0, pause = 0
    const strokes = elapsed.map((row,i) => {
      const {dot, length, weight} = curves[i]
      const start = now, before = drawn
      const keys = [[start, 0]]
      for (let j=0; j<bins; j++) {
        const interval = strength * (row[j]/sum) + (1-strength)*(weight/mass/bins)
        const next = i === count-1 && j === bins-1 ? duration : now + interval*duration
        if (!(next > now && finite(next))) throw new RangeError('Duration has insufficient numerical precision')
        now = next
        keys.push([now, (j+1)/bins])
      }
      const end = now
      now += (strength * (row[bins]/sum)) * duration
      const lift = now - end
      pause += lift
      drawn += ink ? length/ink : 1/count
      return {start, end, lift, keys, dot, before, after: i === count-1 ? 1 : drawn}
    })
    function at(t) {
      if (!finite(t)) throw new TypeError('Time must be finite')
      if (t < 0) return {index: 0, fraction: 0, down: false, progress: 0}
      if (t >= duration) return {index: count-1, fraction: 1, down: false, progress: 1}
      let index = 0
      while (index+1<count && t>=strokes[index+1].start) index++
      const {end, keys, before, after} = strokes[index]
      if (t >= end) return {index, fraction: 1, down: false, progress: after}
      let j = 1
      while (j<bins && t>=keys[j][0]) j++
      const t0=keys[j-1][0], t1=keys[j][0]
      const fraction = (j-1+(t-t0)/(t1-t0))/bins
      return {index, fraction, down: true, progress: before + fraction*(after-before)}
    }
    function reveal(t) {
      const {index, fraction} = at(t)
      return strokes.map((_,i)=>i<index ? 1 : i===index ? fraction : 0)
    }
    function timeAt(index, fraction) {
      if (!Number.isInteger(index) || index<0 || index>=count || !finite(fraction) || fraction<0 || fraction>1)
        throw new RangeError('Expected a known stroke and a fraction in [0, 1]')
      const {keys,end} = strokes[index]
      if (fraction===1) return end
      const u = fraction*bins, j = Math.floor(u)
      return keys[j][0] + (keys[j+1][0]-keys[j][0])*(u-j)
    }
    return {duration, strokes, pause, distance, at, reveal, timeAt}
  }
}
