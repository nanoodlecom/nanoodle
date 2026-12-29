// Untangles the layered layout that "Describe changes" produces. Plain geometry, no model weights.
//
// A seeded search moves cards up and down inside their columns: it swaps, rotates and reverses
// neighbours, slides cards or whole columns into free space, and levels single wires. Early on it
// may accept a worse layout to get out of a dead end. The best layout it saw is then straightened
// and checked again by the engine. Cards never overlap, change column or leave the original height.
//
// The same graph always gives the same result: the random numbers have a fixed seed and the search
// stops after a fixed amount of work, not after a time. STOP_MS only guards against a stalled device.
export const MAX_NODES = 64;
export const MAX_LINKS = 96;
const WORK = 4e5;         // wire-against-wire and wire-against-card looks; sets the running time
const MAX_MOVES = 5000;
const EXTRA_MOVES = 1500;   // further moves once no wire crosses another or runs behind a card
const STOP_MS = 1500;
const SEED = 20261222;
const HEAT = [1.2, 0.04];   // how much worse a move may be, first and last
const BEHIND = 0.4;         // cost of a wire running behind a card; a crossing costs 1
const LENGTH = 1.5;         // cost of doubling the mean wire length
const MAX_LONGER = 1.1;     // mean wire length may grow by a tenth
const CARD_GAP = 24;        // vertical room between cards; the layered layout leaves 30
const WIRE_GAP = 10;        // horizontal room a wire needs between its two cards
const STEPS = 14;           // segments per wire, as in the engine's crossing count

const EASE = Float64Array.from({length: STEPS + 1}, (_, i) => {
  const t = i / STEPS;
  return 3 * (1 - t) * t * t + t ** 3;
});
const round = (y) => Math.round(y * 10) / 10;

function randomNumbers(seed) {   // mulberry32
  let a = seed;
  return () => {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function side(ax, ay, bx, by, cx, cy) {
  const v = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  return v > 1e-9 ? 1 : v < -1e-9 ? -1 : 0;
}

// Everything that stays fixed while cards move vertically.
function describe({nodes, links}, baseline) {
  const n = nodes.length, m = links.length, index = new Map(nodes.map((node, i) => [node.id, i]));
  const x = nodes.map(({id}) => baseline[id][0]), w = nodes.map((node) => node.w), h = nodes.map((node) => node.h);
  const from = links.map((l) => index.get(l.from)), to = links.map((l) => index.get(l.to));
  const fromY = links.map((l, k) => l.fy ?? h[from[k]] / 2), toY = links.map((l, k) => l.ty ?? h[to[k]] / 2);
  const xs = links.map((_, k) => {
    const a = x[from[k]] + w[from[k]], b = x[to[k]], bend = Math.max(40, Math.abs(b - a) * 0.5);
    return Float64Array.from({length: STEPS + 1}, (_, i) => {
      const t = i / STEPS, u = 1 - t;
      return u ** 3 * a + 3 * u * u * t * (a + bend) + 3 * u * t * t * (b - bend) + t ** 3 * b;
    });
  });
  const monotone = xs.every((p) => p.every((v, i) => !i || v >= p[i - 1]));
  // Wires that share a card, or never share an x, cannot cross.
  const rivals = links.map((_, i) => links.map((_, j) => j).filter((j) => j !== i &&
    from[i] !== from[j] && from[i] !== to[j] && to[i] !== from[j] && to[i] !== to[j] &&
    xs[i][0] <= xs[j][STEPS] && xs[j][0] <= xs[i][STEPS]));
  const passes = links.map((_, k) => nodes.map((_, i) => i).filter((i) => i !== from[k] && i !== to[k] &&
    xs[k][STEPS] > x[i] + 1 && xs[k][0] < x[i] + w[i] - 1));
  const passedBy = nodes.map((_, i) => links.map((_, k) => k).filter((k) => passes[k].includes(i)));
  const wires = nodes.map((_, i) => links.map((_, k) => k).filter((k) => from[k] === i || to[k] === i));
  const stacked = nodes.map((_, i) => nodes.map((_, j) => j).filter((j) => j !== i &&
    Math.min(x[i] + w[i], x[j] + w[j]) > Math.max(x[i], x[j])));
  // Cards without wires, notes above all, stay where the layered layout put them.
  const byX = new Map();
  x.forEach((at, i) => { if (wires[i].length) byX.set(at, [...(byX.get(at) || []), i]); });
  const y = Float64Array.from(nodes, ({id}) => baseline[id][1]);
  return {n, m, x, w, h, y, from, to, fromY, toY, xs, monotone, rivals, passes, passedBy, wires, stacked,
    columns: [...byX.values()], top: Math.min(...y), bottom: Math.max(...y.map((v, i) => v + h[i]))};
}

// Current card heights with crossings, wires behind cards and wire length kept up to date per move.
class Canvas {
  constructor(shape) {
    this.shape = shape;
    this.work = 0;
    const {m, n} = shape;
    this.y = Float64Array.from(shape.y);
    this.ys = Array.from({length: m}, () => new Float64Array(STEPS + 1));
    this.length = new Float64Array(m);
    this.crossed = new Uint8Array(m * m);
    this.hidden = new Uint8Array(m * n);
    this.touched = new Int32Array(m);
    this.turn = 0;
    this.load(shape.y);
  }

  load(y) {
    const {m, rivals, passes} = this.shape;
    this.y.set(y);
    this.crossings = this.behind = this.total = 0;
    for (let k = 0; k < m; k++) { this.bend(k); this.total += this.length[k]; }
    for (let k = 0; k < m; k++) {
      for (const j of rivals[k]) if (j > k) this.crossings += this.setCrossed(k, j, this.cross(k, j));
      for (const i of passes[k]) this.behind += this.hidden[k * this.shape.n + i] = this.runsBehind(k, i);
    }
  }

  setCrossed(a, b, value) {
    const {m} = this.shape;
    return this.crossed[a * m + b] = this.crossed[b * m + a] = value;
  }

  bend(k) {
    const {from, to, fromY, toY, xs} = this.shape;
    const a = this.y[from[k]] + fromY[k], b = this.y[to[k]] + toY[k], p = xs[k], q = this.ys[k];
    let length = 0;
    q[0] = a;
    for (let i = 1; i <= STEPS; i++) {
      q[i] = a + (b - a) * EASE[i];
      const dx = p[i] - p[i - 1], dy = q[i] - q[i - 1];
      length += Math.sqrt(dx * dx + dy * dy);
    }
    this.length[k] = length;
  }

  cross(k, l) {
    this.work++;
    const a = Math.min(k, l), b = Math.max(k, l);
    const ax = this.shape.xs[a], bx = this.shape.xs[b], ay = this.ys[a], by = this.ys[b];
    if (Math.min(ay[0], ay[STEPS]) > Math.max(by[0], by[STEPS]) || Math.min(by[0], by[STEPS]) > Math.max(ay[0], ay[STEPS])) return 0;
    const {monotone} = this.shape;
    let first = 0;
    for (let i = 0; i < STEPS; i++) {
      if (monotone) while (first < STEPS && bx[first + 1] < ax[i]) first++;
      for (let j = first; j < STEPS; j++) {
        if (monotone && bx[j] > ax[i + 1]) break;
        if (side(ax[i], ay[i], ax[i + 1], ay[i + 1], bx[j], by[j]) * side(ax[i], ay[i], ax[i + 1], ay[i + 1], bx[j + 1], by[j + 1]) < 0 &&
            side(bx[j], by[j], bx[j + 1], by[j + 1], ax[i], ay[i]) * side(bx[j], by[j], bx[j + 1], by[j + 1], ax[i + 1], ay[i + 1]) < 0) return 1;
      }
    }
    return 0;
  }

  runsBehind(k, i) {
    this.work++;
    const {x, w, h, xs} = this.shape, p = xs[k], q = this.ys[k];
    const left = x[i] + 1, top = this.y[i] + 1, right = x[i] + w[i] - 1, bottom = this.y[i] + h[i] - 1;
    if (Math.max(q[0], q[STEPS]) <= top || Math.min(q[0], q[STEPS]) >= bottom) return 0;
    for (let s = 0; s < STEPS; s++) {
      const ax = p[s], bx = p[s + 1], ay = q[s], by = q[s + 1];
      if (Math.max(ax, bx) <= left || Math.min(ax, bx) >= right || Math.max(ay, by) <= top || Math.min(ay, by) >= bottom) continue;
      let start = 0, end = 1;
      if (ax !== bx) {
        const u = (left - ax) / (bx - ax), v = (right - ax) / (bx - ax);
        start = Math.max(start, Math.min(u, v)); end = Math.min(end, Math.max(u, v));
      }
      if (ay !== by) {
        const u = (top - ay) / (by - ay), v = (bottom - ay) / (by - ay);
        start = Math.max(start, Math.min(u, v)); end = Math.min(end, Math.max(u, v));
      }
      if (start < end) return 1;
    }
    return 0;
  }

  // Room for card i at height y, ignoring the cards that move with it.
  fits(i, y) {
    const {h, top, bottom, stacked} = this.shape;
    if (y < top - 0.01 || y + h[i] > bottom + 0.01) return false;
    return stacked[i].every((j) => y + h[i] + CARD_GAP <= this.y[j] + 0.01 || this.y[j] + h[j] + CARD_GAP <= y + 0.01);
  }

  // Moves cards ([[card, y], ...]) and returns an undo function, or null if they do not fit.
  move(cards) {
    const {n, wires, rivals, passes, passedBy} = this.shape, before = cards.map(([i]) => this.y[i]);
    for (const [i, y] of cards) this.y[i] = y;
    if (!cards.every(([i, y]) => this.fits(i, y))) {
      cards.forEach(([i], c) => { this.y[i] = before[c]; });
      return null;
    }
    const totals = [this.crossings, this.behind, this.total], changedWires = [], flips = [], turn = ++this.turn;
    for (const [i] of cards) for (const k of wires[i]) {
      if (this.touched[k] === turn) continue;
      this.touched[k] = turn;
      changedWires.push(k);
      this.total -= this.length[k];
      this.bend(k);
      this.total += this.length[k];
    }
    const lookBehind = (k, i) => {
      const at = k * n + i, now = this.runsBehind(k, i);
      if (now !== this.hidden[at]) { this.hidden[at] = now; this.behind += now ? 1 : -1; flips.push(-1 - at); }
    };
    for (const k of changedWires) {
      for (const j of rivals[k]) {
        if (this.touched[j] === turn && j < k) continue;
        const now = this.cross(k, j);
        if (now !== this.crossed[k * this.shape.m + j]) {
          this.setCrossed(k, j, now);
          this.crossings += now ? 1 : -1;
          flips.push(k * this.shape.m + j);
        }
      }
      for (const i of passes[k]) lookBehind(k, i);
    }
    for (const [i] of cards) for (const k of passedBy[i]) if (this.touched[k] !== turn) lookBehind(k, i);
    return () => {
      const {m} = this.shape;
      for (const f of flips) {
        if (f < 0) this.hidden[-1 - f] ^= 1;
        else this.setCrossed(Math.floor(f / m), f % m, this.crossed[f] ^ 1);
      }
      cards.forEach(([i], c) => { this.y[i] = before[c]; });
      for (const k of changedWires) this.bend(k);
      [this.crossings, this.behind, this.total] = totals;
    };
  }
}

function anneal(shape, limits, cost) {
  const canvas = new Canvas(shape), random = randomNumbers(SEED), pick = (list) => list[Math.floor(random() * list.length)];
  const {h, columns, wires, from, to, fromY, toY, top, bottom} = shape;
  const started = performance.now(), multi = columns.filter((column) => column.length > 1);
  let energy = cost(canvas), best = null, bestCost = energy - 1e-6, last = MAX_MOVES;
  const sorted = (column) => column.slice().sort((a, b) => canvas.y[a] - canvas.y[b]);

  const reorder = () => {
    const column = sorted(pick(multi));
    let i = Math.floor(random() * column.length), j = Math.floor(random() * (column.length - 1));
    if (j >= i) j++; else [i, j] = [j, i];
    const cards = column.slice(i, j + 1), kind = random();
    const order = kind < 0.45 ? [cards.at(-1), ...cards.slice(1, -1), cards[0]]
      : kind < 0.65 ? [...cards.slice(1), cards[0]]
      : kind < 0.85 ? [cards.at(-1), ...cards.slice(0, -1)] : cards.slice().reverse();
    let y = canvas.y[cards[0]];
    return order.map((card, c) => {
      const at = y;
      if (c + 1 < cards.length) y += h[card] + canvas.y[cards[c + 1]] - canvas.y[cards[c]] - h[cards[c]];
      return [card, at];
    });
  };
  const slide = () => {
    const column = sorted(pick(columns)), one = random();
    let i = 0, j = column.length - 1;
    if (one < 0.7) {
      i = Math.floor(random() * column.length);
      j = one < 0.35 ? i : i + Math.floor(random() * (column.length - i));
    }
    const up = (i ? canvas.y[column[i - 1]] + h[column[i - 1]] + CARD_GAP : top) - canvas.y[column[i]];
    const down = (j + 1 < column.length ? canvas.y[column[j + 1]] - CARD_GAP : bottom) - canvas.y[column[j]] - h[column[j]];
    if (down - up < 0.2) return null;
    let by = up + random() * (down - up);
    if (random() < 0.5) {   // level one of its wires instead
      const card = column[i + Math.floor(random() * (j - i + 1))], k = pick(wires[card]);
      const gap = canvas.y[to[k]] + toY[k] - canvas.y[from[k]] - fromY[k];
      by = Math.min(down, Math.max(up, from[k] === card ? gap : -gap));
    }
    return Math.abs(by) < 0.1 ? null : column.slice(i, j + 1).map((card) => [card, canvas.y[card] + by]);
  };

  for (let move = 0; move < last && canvas.work < WORK; move++) {
    if ((move & 127) === 127 && performance.now() - started > STOP_MS) break;
    const cards = multi.length && random() < 0.7 ? reorder() : slide();
    const undo = cards && canvas.move(cards);
    if (!undo) continue;
    const next = cost(canvas), done = Math.max(move / MAX_MOVES, canvas.work / WORK);
    if (next > energy && random() >= Math.exp((energy - next) / (HEAT[0] * (HEAT[1] / HEAT[0]) ** done))) { undo(); continue; }
    energy = next;
    if (energy < bestCost && canvas.crossings <= limits.crossings && canvas.behind <= limits.behind && canvas.total <= limits.total) {
      bestCost = energy;
      best = Float64Array.from(canvas.y);
      if (!canvas.crossings && !canvas.behind) last = Math.min(last, move + EXTRA_MOVES);
    }
  }
  if (!best) return null;
  canvas.load(best);
  return canvas;
}

// Levels wires where that costs nothing, so the search leaves no needless kinks.
function straighten(shape, canvas, limits, cost) {
  const {h, columns, wires, from, to, fromY, toY} = shape;
  let energy = cost(canvas);
  for (let round = 0; round < 4; round++) {
    let better = false;
    for (const column of columns) {
      const cards = column.slice().sort((a, b) => canvas.y[a] - canvas.y[b]);
      for (const group of [cards, ...cards.map((card) => [card])]) {
        const shifts = new Set();
        for (const card of group) for (const k of wires[card]) {
          const gap = canvas.y[to[k]] + toY[k] - canvas.y[from[k]] - fromY[k];
          shifts.add(from[k] === card ? gap : -gap);
        }
        if (group.length === 1) {   // or close up to a neighbour
          const c = cards.indexOf(group[0]), y = canvas.y[group[0]];
          if (c) shifts.add(canvas.y[cards[c - 1]] + h[cards[c - 1]] + 30 - y);
          if (c + 1 < cards.length) shifts.add(canvas.y[cards[c + 1]] - 30 - h[group[0]] - y);
        }
        for (const by of shifts) {
          if (Math.abs(by) < 0.1) continue;
          const undo = canvas.move(group.map((card) => [card, canvas.y[card] + by]));
          if (!undo) continue;
          const next = cost(canvas);
          if (next < energy - 1e-6 && canvas.crossings <= limits.crossings && canvas.behind <= limits.behind && canvas.total <= limits.total) {
            energy = next;
            better = true;
            break;
          }
          undo();
        }
      }
    }
    if (!better) break;
  }
}

// graph: {nodes: [{id, w, h}], links: [{id, from, to, fy, ty}]}; fy and ty say how far below the top of
// each card the wire attaches (its middle if absent). positions: {id: [x, y]}.
// The optional ranker suggests a second starting order. It never gets to relax the geometry checks.
// Returns `baseline` itself when there is nothing to improve or the graph is too large.
export function refineLayout(graph, engine, baseline, rank) {
  const {nodes, links} = graph;
  if (nodes.length < 2 || nodes.length > MAX_NODES || links.length < 2 || links.length > MAX_LINKS) return baseline;
  const shape = describe(graph, baseline);
  if (shape.from.some((a, k) => shape.x[shape.to[k]] - shape.x[a] - shape.w[a] < WIRE_GAP)) return baseline;
  const start = new Canvas(shape);
  if (!start.crossings && !start.behind) return baseline;
  const limits = {crossings: start.crossings, behind: start.behind, total: start.total * MAX_LONGER};
  const cost = ({crossings, behind, total}) => crossings + BEHIND * behind + LENGTH * total / start.total;
  const search = (seed) => {
    const bounds = {...limits, crossings: seed.crossings, behind: seed.behind};
    const result = anneal({...shape, y: seed.y}, bounds, cost) || seed;
    if (result !== start) straighten(shape, result, bounds, cost);
    return result;
  };
  let canvas = search(start);
  if (rank && start.crossings) {
    try {
      const suggestion = rank(graph, engine, baseline);
      if (suggestion !== baseline) {
        // The ranker estimates wires from card centres. Recheck using the actual sockets, especially on tall cards.
        const seed = new Canvas(shape);
        if (seed.move(nodes.map(({id}, i) => [i, suggestion[id][1]])) && seed.crossings < start.crossings &&
            seed.behind <= limits.behind && seed.total <= limits.total) {
          const other = search(seed);
          if (other.crossings <= canvas.crossings && other.behind <= canvas.behind && cost(other) < cost(canvas) - 1e-6) canvas = other;
        }
      }
    } catch (_) { /* Keep the independent geometry search. */ }
  }
  if (canvas.crossings >= start.crossings && canvas.behind >= start.behind) return baseline;

  const positions = {};
  nodes.forEach(({id}, i) => { positions[id] = [baseline[id][0], round(canvas.y[i])]; });
  const before = engine.layoutMetrics(graph, baseline), after = engine.layoutMetrics(graph, positions);
  return after.overlap_pairs || after.backward_edges || after.edge_crossings > before.edge_crossings ||
    after.bounds_height > before.bounds_height + 0.51 ? baseline : positions;
}
