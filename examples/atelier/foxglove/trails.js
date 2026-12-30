// The Living Worlds map stores rows north to south, heights in centimetres.
// Choose one connected region, including on islands with no bridge.
function foxgloveTrails({ origin, step, heights, tiles, bridge }, island) {
  const [ox, oz] = origin;
  const cells = tiles.map((row, j) => Array.from(row, (tile, i) => {
    if (tile !== "." && tile !== "=") return null;
    return { i, j, x: ox + i * step, z: oz + j * step, y: heights[j][i] / 100, tile };
  }));
  const cell = (i, j) => cells[j]?.[i];
  const at = (x, z) => cell(Math.round((x - ox) / step), Math.round((z - oz) / step));
  const crossing = bridge && at(bridge[0], bridge[2]);

  // Walk back from the destination so every reachable tile has a guide.
  // Prefer a slightly longer visible route to walking behind a roof.
  function routes(goal) {
    const next = new Map([[goal, null]]), costs = new Map([[goal, 0]]);
    const queue = new Set([goal]);
    const steps = [[1,0], [-1,0], [0,1], [0,-1], [1,1], [1,-1], [-1,1], [-1,-1]];
    while (queue.size) {
      let here;
      for (const t of queue) if (!here || costs.get(t) < costs.get(here)) here = t;
      queue.delete(here);
      const { i, j } = here;
      for (const [dx, dz] of steps) {
        const tile = cell(i + dx, j + dz);
        // A diagonal must clear both adjacent obstacles.
        if (!tile || !cell(i + dx, j) || !cell(i, j + dz)) continue;
        const cost = costs.get(here) + Math.hypot(dx, dz) + 2 * (tile.shade || 0);
        if (cost >= (costs.get(tile) ?? Infinity)) continue;
        costs.set(tile, cost);
        queue.add(tile);
        next.set(tile, here);
      }
    }
    return next;
  }

  function largestBank() {
    const unseen = new Set(cells.flat().filter(Boolean));
    let biggest = [];
    while (unseen.size) {
      const bank = [...routes(unseen.values().next().value).keys()];
      for (const tile of bank) unseen.delete(tile);
      if (bank.length > biggest.length) biggest = bank;
    }
    return biggest;
  }
  const ground = crossing ? [...routes(crossing).keys()] : largestBank();
  const land = ground.filter(t => t.tile === ".");
  if (land.length < 4) throw Error("No connected ground");
  const deck = ground.filter(t => t.tile === "=");
  const west = deck.length ? Math.min(...deck.map(t => t.x)) : null;
  const east = deck.length ? Math.max(...deck.map(t => t.x)) : null;
  const left = Math.min(...land.map(t => t.x)), right = Math.max(...land.map(t => t.x));
  const middle = (left + right) / 2;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  // Keep the hero visible under the cherry canopy. Project static scenery
  // towards the ground along the play camera's sight line. A nearby crown
  // in front of a potential gate counts even if its trunk is several tiles away.
  const tilt = 54 * Math.PI / 180, cos = Math.cos(tilt), sin = Math.sin(tilt);
  const scenery = island.parts.reduce((a, b) => a.pos.length > b.pos.length ? a : b).pos;
  const columns = Array.from({ length: tiles[0].length }, () => []);
  for (const site of ground) {
    site.shade = site.cover = site.rim = 0;
    columns[site.i].push(site);
  }
  for (let i = 0; i < scenery.length; i += 3) {
    const x = scenery[i], z = scenery[i + 2];
    const first = Math.max(0, Math.ceil((x - .56 - ox) / step));
    const last = Math.min(columns.length - 1, Math.floor((x + .56 - ox) / step));
    for (let j = first; j <= last; j++) {
      for (const site of columns[j]) {
        const dz = z - site.z, dy = scenery[i + 1] - site.y;
        if (dz < -.5 || dz > 2.2 || dy < .12) continue;
        const sy = dy * cos - dz * sin;
        // The spell stands just north of its launch point. Keep branches
        // clear of the full ring and the landing point.
        if (.375 * (dy - .5) + .927 * (dz + .2) > 0) {
          const radius = Math.hypot((x - site.x) / .56, (sy - .456) / .46);
          site.rim = Math.max(site.rim, 1 - radius);
        }
        if (dz < .13) continue;
        // A lower camera sees the title portrait from the south-east.
        if (dz < .91 && dy < .76 + .3 * dz && dy > .3 * dz - .04) {
          const side = Math.abs(x - site.x - dz * .27);
          site.cover = Math.max(site.cover, 1 - side / .36);
        }
        if (dy < .36) continue;
        if (sy > -.1 && sy < .63) {
          const dx = Math.abs(x - site.x);
          site.shade = Math.max(site.shade, (1 - dx / .46) * (1 - Math.abs(sy - .2) / .55));
        }
      }
    }
  }
  const best = (sites, cost) => sites.reduce((a, b) => cost(a) < cost(b) ? a : b);
  const start = crossing || best(land, t => Math.hypot(t.x - middle, t.z - 1) + t.shade * 2);
  const title = best(land, t => Math.hypot(t.x - (crossing ? east + .5 : middle), t.z - 1) + 8 * t.cover);
  const gates = [];
  function place(x, z, side = () => true) {
    // A very dense forest can leave just a few clearings on a single
    // riverbank. Shorten the route before accepting a hidden landing.
    const room = (t, fromStart, gap) => distance(start, t) >= fromStart &&
      gates.every(g => distance(t, g) >= gap);
    const open = land.filter(t => room(t, .65, .78));
    if (!open.length) throw Error("No space for three gates");
    const visible = open.filter(t => t.shade < .4 && t.rim < .35);
    const spacious = visible.filter(t => room(t, .84, 1.1));
    const pool = spacious.length ? spacious : visible.length ? visible : open;
    const sites = pool.filter(t => side(t.x));
    function cost(t) {
      // Prefer a flat, open patch, with space on the south (camera) side.
      let cost = Math.hypot(x - t.x, z - t.z) + t.shade * 4 + t.rim * 4;
      for (const other of gates) cost += 5 * Math.max(0, 2.4 - distance(other, t));
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 2; dz++) {
          const q = cell(t.i + dx, t.j + dz);
          cost += q ? Math.abs(q.y - t.y) * .23 : dz === 2 ? .08 : .2;
        }
      }
      return cost;
    }
    const site = best(sites.length ? sites : pool, cost);
    gates.push({ ...site, routes: routes(site) });
  }
  if (crossing) {
    place(2.15, -.63, x => x > east);
    place(east + 1.35, 2.6, x => x > east);
    place(-4, .95, x => x < west);
  } else {
    place(right - .4, .7);
    place(middle, 2.8);
    place(left + .4, .7);
  }

  // Bilinear sampling keeps paws on the slopes, even between map points.
  function height(x, z) {
    const tile = at(x, z);
    const a = (x - ox) / step, b = (z - oz) / step;
    const i = Math.floor(a), j = Math.floor(b);
    const h = (dx, dz) => cell(i + dx, j + dz)?.y ?? tile.y;
    const row = dz => h(0, dz) * (i + 1 - a) + h(1, dz) * (a - i);
    return row(0) * (j + 1 - b) + row(1) * (b - j);
  }

  function path(from, next) {
    const points = [];
    for (let t = next.get(at(from.x, from.z)); t; t = next.get(t)) points.push(t);
    return points;
  }
  return { start, title, ground, gates, at, height, distance, routes, path, east, west, step };
}
