// Offline ordered pen clock. The only geometry sent to the generator consists of
// the same equal-arc descriptors as features.py. Original paths stay with the renderer.
import { bins, clamp, planner } from './timing.mjs'

const sum = values => values.reduce((a, b) => a + b, 0)
const mean = values => sum(values) / values.length
const delta = (a, b) => [a[0] - b[0], a[1] - b[1]]
const norm = pair => Math.hypot(...pair)
const span = a => Math.max(...a) - Math.min(...a)
const f32 = Math.fround

function describe({points, arc, weight, dot}) {
  // Exactly 65 equal-distance samples, independent of the input vertex density.
  let edge = 1
  const sampled = Array.from({length: 4 * bins + 1}, (_, i) => {
    if (i === 0 || dot) return points[0].map(f32)
    if (i === 4 * bins) return points.at(-1).map(f32)
    const t = i * weight / (4 * bins)
    while (edge + 1 < arc.length && arc[edge] <= t) edge++
    const a = points[edge - 1], b = points[edge]
    const h = arc[edge] - arc[edge - 1]
    const u = h > 0 ? (t - arc[edge - 1]) / h : 1
    return [f32(a[0] + u * (b[0] - a[0])), f32(a[1] + u * (b[1] - a[1]))]
  })
  const length = f32(weight)
  const p = sampled[0], q = sampled.at(-1)
  const wide = span(sampled.map(a => a[0])), tall = span(sampled.map(a => a[1]))
  const direction = Array.from({length: bins}, (_, i) =>
    delta(sampled[4*i+4], sampled[4*i]).map(x => bins * x / length))
  const loss = direction.map(v => dot ? 0 : Math.sqrt(Math.max(0, .999 - norm(v))))
  const bend = Array(bins).fill(0)
  for (let j = 1; j < bins; j++) {
    const turn = norm(delta(direction[j], direction[j-1])) / 4
    bend[j-1] += turn
    bend[j] += turn
  }
  return {dot, length, p, q, wide, tall, direction, loss, bend}
}

function conditions({strokes, width, height}) {
  const curves = strokes.map(describe)
  const n = curves.length
  const total = sum(curves.map(v => v.length))
  const peak = Math.max(...curves.map(v => v.length))
  const moves = curves.map((v,i) => i+1 < n ? delta(curves[i+1].p, v.q) : [0,0])
  const whole = [mean(curves.map(v => mean(v.bend))), mean(curves.map(v => mean(v.loss))),
    mean(moves.map(norm)), Math.log(peak*n/total)]
  let done = 0
  return curves.map(({length, p, q, wide, tall, direction, loss, bend}, i) => {
    const first = i === 0, last = i+1 === n
    const incoming = first ? [0,0] : moves[i-1]
    const outgoing = moves[i]
    const share = length/total, before = done/total
    const net = delta(q,p).map(v => v/length)
    done += length
    return [
      Math.log(n), Math.log(total), f32(width), f32(height), (i+.5)/n, +first, +last,
      Math.log(i+1), Math.log(n-i), share, before, 1-before-share,
      Math.log(length), Math.log(n*share), Math.log(curves[first ? i : i-1].length),
      Math.log(curves[last ? i : i+1].length), Math.log(norm(incoming)+.02),
      Math.log(norm(outgoing)+.02), ...incoming, ...outgoing, ...p, ...q, ...net,
      norm(net), wide/length, tall/length, Math.log((wide+tall+.001)/length),
      mean(bend), Math.max(...bend), mean(loss), Math.max(...loss), ...whole,
      ...direction.map(v => v[0]), ...direction.map(v => v[1]), ...loss, ...bend,
    ]
  })
}

// Adapted from the particle lab's portable reader. All weights are embedded f32 little-endian.
function tensor(model, name, shape) {
  const item = model.arrays[name]
  const length = shape.reduce((a,v) => a*v, 1)
  if (!Array.isArray(item?.shape) || item.shape.length !== shape.length ||
      shape.some((n,j) => n !== item.shape[j]) || typeof item.f32le !== 'string' ||
      item.f32le.length !== 4 * Math.ceil(length * 4 / 3))
    throw new TypeError('Invalid draw-on tensor ' + name)
  const binary = atob(item.f32le)
  if (binary.length !== length*4) throw new TypeError('Unexpected tensor size')
  const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0))
  const view = new DataView(bytes.buffer)
  const result = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    result[i] = view.getFloat32(4*i,true)
    if (!Number.isFinite(result[i])) throw new TypeError('Non-finite weights')
  }
  return result
}

function forward(input, weights) {
  let v = input
  for (const [i, {w,b}] of weights.entries()) {
    const y = new Float32Array(b.length)
    let k = 0
    for (let r=0; r<b.length; r++) {
      let value = b[r]
      for (let j=0; j<v.length; j++) value += w[k++] * v[j]
      y[r] = i+1 < weights.length && value < 0 ? .2 * value : value
    }
    v = y
  }
  return v
}

function network(model) {
  if (model?.format !== 'pg-lab-dense-1' || model.metadata?.task !== 'ordered-clock-v1' ||
      model.metadata.variant !== 'conditional-particle-clock' || !model.arrays)
    throw new TypeError('Expected a draw-on ParticleGAN pack')
  const { particles, z, shared, width, layers, schema, shuffle, basis } = model.metadata.options
  const inputs = {full:104, shape:40, short:18}[schema]
  const outputs = 2 + bins
  if (![inputs, particles, z, shared, width, layers].every(Number.isInteger) ||
      particles < 1 || particles > 8192 || z < 1 || z > 128 || shared < 0 || shared > z ||
      width < 1 || width > 512 || layers < 1 || layers > 8 || shuffle)
    throw new TypeError('Unsupported draw-on architecture')
  const prior = tensor(model,'prior',[particles,z])
  const xm = tensor(model,'xmean',[inputs]), xs = tensor(model,'xsd',[inputs])
  const ym = tensor(model,'ymean',[outputs]), ys = tensor(model,'ysd',[outputs])
  if (xs.some(v => v <= 0) || ys.some(v => v <= 0)) throw new TypeError('Invalid model scales')
  const load = (w,b,d,h,l,target=outputs) => {
    if (![h,l].every(Number.isInteger) || h<1 || h>512 || l<1 || l>8)
      throw new TypeError('Invalid network dimensions')
    return Array.from({length: l+1}, (_,j) => {
      const rows = j === l ? target : h
      return {w: tensor(model,w+j,[rows, j ? h : d]), b: tensor(model,b+j,[rows])}
    })
  }
  const weights = basis
    ? load('W','b',inputs,width,layers,outputs*(z+1))
    : load('W','b',inputs+z,width,layers)
  const extra = model.metadata.anchor
  if (!!extra !== !!model.metadata.options.anchor) throw new TypeError('Missing anchor')
  const anchor = extra ? load('C','d',inputs,extra.width,extra.layers) : null
  return { particles, predict(context, global, local, variation) {
    const v = new Float32Array(inputs + z)
    for (let j=0; j<inputs; j++) v[j] = clamp(f32(f32(context[j])-xm[j])/xs[j],-8,8)
    for (let j=0; j<z; j++) v[inputs+j] = prior[(j < shared ? global : local)*z+j] * variation
    let out
    if (basis) {
      const coefficients = forward(v.subarray(0,inputs),weights)
      out = new Float32Array(outputs)
      for (let i=0; i<outputs; i++) {
        const start = i*(z+1)
        let delta = 0
        for (let j=0; j<z; j++) delta += coefficients[start+1+j]*v[inputs+j]
        out[i] = coefficients[start]+delta/Math.sqrt(z)
      }
    } else out = forward(v,weights)
    if (anchor) {
      const base = forward(v.subarray(0,inputs),anchor)
      for (let i=0; i<outputs; i++) out[i] += base[i]
    }
    for (let i=0; i<outputs; i++) out[i] = f32(out[i]*ys[i])+ym[i]
    return out
  }}
}

// Mulberry32 addresses learned particles only. Timing is predicted by the network.
function address(seed, size) {
  let k = seed | 0
  return () => {
    let t = (k = (k + 0x6d2b79f5) | 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * size)
  }
}

function intervals(output, dot) {
  const elapsed = Math.exp(clamp(output[0],-4.8,4))
  const lift = Math.exp(clamp(output[1],-5,4))
  // Single-point taps have no internal trajectory to time. They were excluded
  // during training and get a short, uniform hold as a rendering convenience.
  if (dot) return [...Array(bins).fill(Math.min(.28,elapsed)/bins), lift]
  const parts = Array.from(output.subarray(2), x => Math.exp(clamp(x,-3.6,3)))
  const scale = elapsed/sum(parts)
  return [...parts.map(x => x*scale), lift]
}

export function createDrawOn(pack) {
  const net = network(pack)
  return planner((shape,{seed,variation}) => {
    const next = address(seed,net.particles)
    const global = next()
    return conditions(shape).map((context,i) =>
      intervals(net.predict(context,global,next(),variation),shape.strokes[i].dot))
  })
}
