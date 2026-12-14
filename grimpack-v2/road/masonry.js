/* Build one walkable floor from 40 continuous parameters. Symmetric
   building customs survive the damage and the peculiarities of each site.
   The same plan drives the little survey, Matter bodies and live routing. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("../balance.js"), require("../cathedral.js"));
  else root.RoadMasonry = build(root.GRIM, root.Cathedral);
})(globalThis, function (G, Floor) {
  "use strict";
  const { COLS: W, ROWS: H, TILE: L, WORLD } = G;
  const size = 40;
  const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
  const tile = (x, y) => ({ x: L * (x + 0.5), y: L * (y + 0.5) });
  const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const directions = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  const forms = ["court", "locks", "works", "crypt", "bridge", "steps", "rib", "crown"];
  const climates = {
    wood: { art: "wood", accent: "#a9ae74", field: "echo" },
    gate: { art: "gate", accent: "#bc9a82", field: "none" },
    fen: { art: "fen", accent: "#46ac9e", field: "mire" },
    kiln: { art: "kiln", accent: "#e46834", field: "vent" },
    tomb: { art: "tomb", accent: "#c8bd8f", field: "echo" },
    abbey: { art: "abbey", accent: "#7e95c1", field: "echo" },
    ice: { art: "ice", accent: "#709dcc", field: "mire" },
    rust: { art: "rust", accent: "#c7473d", field: "vent" },
    spire: { art: "spire", accent: "#ad79bd", field: "echo" },
    heart: { art: "heart", accent: "#cf845c", field: "vent" },
  };

  // Connect components by opening seams, never by teleporting the knight.
  // Every open tile must be reachable without destroying rubble.
  function stitch(grid, center) {
    const origin = (center.y / L) * W + center.x / L;
    const seen = new Uint8Array(W * H),
      q = new Int16Array(W * H);
    let cuts = 0;
    for (;;) {
      seen.fill(0);
      q[0] = origin;
      seen[origin] = 1;
      let count = 1;
      for (let i = 0; i < count; i++) {
        const id = q[i],
          c = id % W,
          r = Math.floor(id / W);
        for (const [dx, dy] of directions) {
          const x = c + dx,
            y = r + dy,
            index = y * W + x;
          if (x < 0 || y < 0 || x >= W || y >= H || seen[index] || grid[y][x] !== ".") continue;
          seen[index] = 1;
          q[count++] = index;
        }
      }
      let closest = W + H,
        openX,
        openY;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          if (grid[y][x] !== "." || seen[y * W + x]) continue;
          for (const [dx, dy] of directions) {
            for (let t = 1; t < closest; t++) {
              const a = x + dx * t,
                b = y + dy * t;
              if (a < 0 || b < 0 || a >= W || b >= H) break;
              if (!seen[b * W + a]) continue;
              closest = t;
              openX = a - dx;
              openY = b - dy;
              break;
            }
          }
        }
      if (openX == null) return cuts;
      grid[openY][openX] = ".";
      cuts++;
    }
  }
  // A traversable floor can still strand an entire wing on a long walk
  // around the outside. Open the fewest doors on a shortest route when
  // the nearest fire or gate would cost four extra turns or worse.
  function causeways(grid, circle, objectives) {
    const cx = circle.x / L,
      cy = circle.y / L;
    const d = new Uint16Array(W * H).fill(9999),
      queue = [];
    for (const y of [cy - 1, cy])
      for (const x of [cx - 1, cx]) {
        d[y * W + x] = 0;
        queue.push(y * W + x);
      }
    for (let j = 0; j < queue.length; j++) {
      const id = queue[j],
        x = id % W,
        y = Math.floor(id / W);
      for (const [dx, dy] of directions) {
        const a = x + dx,
          b = y + dy,
          i = b * W + a;
        if (a < 0 || b < 0 || a >= W || b >= H || grid[b][a] !== "." || d[i] !== 9999) continue;
        d[i] = d[id] + 1;
        queue.push(i);
      }
    }
    let cuts = 0;
    const value = new Float32Array(W * H),
      back = new Int16Array(W * H);
    for (const p of objectives) {
      const tx = Floor.col(p.x),
        ty = Floor.row(p.y);
      const sx = tx < cx ? -1 : 1,
        sy = ty < cy ? -1 : 1;
      const x0 = cx - (sx < 0),
        y0 = cy - (sy < 0);
      const nx = Math.abs(tx - x0),
        ny = Math.abs(ty - y0);
      if (d[ty * W + tx] < nx + ny + 4) continue;
      for (let j = 0; j <= ny; j++)
        for (let i = 0; i <= nx; i++) {
          const x = x0 + i * sx,
            y = y0 + j * sy,
            k = y * W + x;
          if (i + j === 0) {
            value[k] = 0;
            back[k] = -1;
            continue;
          }
          back[k] = !i || (j && value[k - W * sy] < value[k - sx]) ? k - W * sy : k - sx;
          value[k] = value[back[k]] + (grid[y][x] === "." ? 0 : 1) + 0.0005 * Math.abs(j * nx - i * ny);
        }
      for (let k = ty * W + tx; k >= 0; k = back[k]) {
        const x = k % W,
          y = Math.floor(k / W);
        if (grid[y][x] !== ".") {
          grid[y][x] = ".";
          cuts++;
        }
      }
    }
    return cuts;
  }
  function create(site, z, seed) {
    if (z.length !== size || !forms.includes(site.form) || !Object.hasOwn(climates, site.region))
      throw Error("Invalid road plan");
    const climate = climates[site.region],
      arch = forms.indexOf(site.form);
    const grid = Array.from({ length: H }, () => Array(W).fill("."));
    const rand = G.rng(seed ^ 0x61bf115f);
    const jitter = (i, span) => Math.round(clamp(z[i], -1, 1) * span);
    const intro = site.region === "gate";
    const circle = {
      ...WORLD.circle,
      x: (12 + jitter(4, intro ? 0 : site.form === "bridge" ? 2 : 3)) * L,
      y: (8 + jitter(5, intro || site.form === "bridge" ? 0 : 1)) * L,
    };
    const gates = ["North", "East", "South", "West"].map((name, side) => {
      const step = side % 2 ? 8 + jitter(side, 3) : 12 + jitter(side, 5);
      return {
        name,
        side,
        x: (side % 2 ? (side === 1 ? W : 0) : step) * L,
        y: (side % 2 ? step : side ? H : 0) * L,
      };
    });
    const fires = [],
      seats = [],
      smoke = [];
    const mirrorX = (q, x) => (q & 1 ? W - 1 - x : x),
      mirrorY = (q, y) => (q & 2 ? H - 1 - y : y);
    for (let q = 0; q < 4; q++) {
      // Quadrant order never changes — the same four embers travel with you.
      const deep = site.form === "locks" || site.form === "steps";
      let x = (deep ? 5 : 4) + jitter(6 + q, intro ? 1 : 2),
        y = 3 + jitter(10 + q, intro ? 1 : 2);
      if (site.form === "bridge") {
        x = 2 + jitter(6 + q, 1);
        y = 4 + jitter(10 + q, 1);
      }
      if (site.form === "crown") {
        x = 6 + jitter(6 + q, 2);
        y = 2 + jitter(10 + q, 1);
      }
      // Leave room for the wick, thief and its label in both directions.
      let pos;
      for (let i = 0; i < 12; i++) {
        pos = tile(mirrorX(q, x), mirrorY(q, y));
        if (gap(pos, circle) >= 196 && !gates.some((g) => gap(g, pos) < 150)) break;
        if (gap(pos, circle) < 196) x = Math.max(2, x - 1);
        else if (y < 3) y++;
        else x = 3;
      }
      fires.push(pos);
    }
    const far = (a, list, r) => !list.some((b) => gap(a, b) < r);
    const legal = (x, y) => {
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) return false;
      const p = tile(x, y);
      return gap(p, circle) > (intro ? 149 : 119) && far(p, gates, 94) && far(p, fires, 61);
    };
    function wall(x, y, ch = "#") {
      if (legal(x, y)) grid[y][x] = ch;
    }
    // Local orientation and masonry lengths vary independently in each
    // quadrant. Long ribs, stepped diagonals and broken cloister walls
    // produce recognisable silhouettes even before the floor is painted.
    for (let q = 0; q < 4; q++) {
      const dx = jitter(14 + q, 1),
        dy = jitter(18 + q, 1),
        w = jitter(22 + q, 2);
      const turn = z[26 + q] + (q === 0 || q === 3 ? z[38] : z[39]) * 0.55 > 0;
      const stone = (x, y, ch) => wall(mirrorX(q, x), mirrorY(q, y), ch);
      const h = (a, b, y) => {
        for (let x = a; x <= b; x++) stone(x, y);
      };
      const v = (x, a, b) => {
        for (let y = a; y <= b; y++) stone(x, y);
      };
      const arc = (x, y, dx, dy, n) => {
        for (let i = 0; i < n; i++) {
          stone(x + i * dx, y + i * dy);
          stone(x + i * dx + dx, y + i * dy);
        }
      };
      switch (site.form) {
        case "court": // A wide nave with a pair of forward screens.
          h(6 + dx, 11, 1);
          v(5 + dx, 3, 6 + dy);
          h(1, 3, 4 + dy);
          stone(8 + dx, 5 + dy);
          stone(3 + dx, 6);
          if (turn) h(6, 7 + w, 3);
          else v(9 + dx, 2, 4);
          break;
        case "locks": {
          // Parallel weirs with alternating breaks.
          const y = turn ? 4 : 5;
          h(1, 6 + dx, y + dy);
          h(6 + dx, 11, 2 + dy);
          if (turn) v(6 + dx, 1, 4);
          else v(4 + dx, 5, 7);
          h(6 + w, 9 + dx, 6 + dy);
          stone(9 + dx, 3 + dy, "r");
          break;
        }
        case "works": // Open hearths divided by thick L-shaped flues.
          v(6 + dx, 2, 6 + dy);
          h(3 + dx, 6 + dx, 6 + dy);
          if (turn) {
            h(7 + dx, 10, 3 + dy);
            v(9 + dx, 1, 3 + dy);
          } else {
            h(4 + dx, 7 + dx, 2);
            v(8 + dx, 2, 5);
          }
          v(2, 4, 6 + dy);
          h(9 + dx, 11, 1);
          stone(7 + dx, 6 + dy, "r");
          stone(5 + dx, 4 + dy);
          break;
        case "crypt": // Isolated tombs admit sightlines down both axes.
          for (let x = 2 + (turn ? 1 : 0); x <= 11; x += 3) {
            for (const y of [2 + dy, 5 + dy]) {
              stone(x, y);
              if ((x + y) % 2) stone(x + dx, y + 1);
              else stone(x + 1, y);
            }
          }
          v(6 + dx, 6, 7);
          h(8 + dx, 11, 1);
          stone(4 + dx, 5 + dy, "r");
          break;
        case "bridge": // A wide crossing flanked by broken balustrades.
          h(1, 5 + dx, 5);
          h(7 + dx, 11, 5);
          v(5 + dx, 2 + dy, 5);
          h(6 + dx, 9 + dx, 2 + dy);
          v(2, 1, 2);
          v(10 + dx, 1, 3 + dy);
          stone(6 + dx, 5, "r");
          if (turn) h(7, 9 + w, 4);
          break;
        case "steps": // Stair flights turn towards the heart.
          if (turn) {
            arc(3 + dx, 6 + dy, 1, -1, 5);
            arc(8 + dx, 6 + dy, 1, -1, 4);
          } else {
            arc(3 + dx, 2 + dy, 1, 1, 5);
            arc(7 + dx, 1 + dy, 1, 1, 4);
          }
          v(2, 5, 6);
          h(8 + dx, 10 + w, 1);
          stone(5 + dx, 6, "r");
          break;
        case "rib": // Arches funnel the two outer aisles together.
          v(4 + dx, 1, 4 + dy);
          h(1, 4 + dx, 5 + dy);
          v(7 + dx, 3, 7);
          h(7 + dx, 10, 3 + dy);
          h(10 + dx, 11, 1);
          if (turn) {
            v(9 + dx, 1, 3 + dy);
            h(5 + dx, 6 + dx, 6);
          } else {
            v(2 + dx, 5 + dy, 7);
            stone(5 + dx, 5 + dy, "r");
          }
          break;
        case "crown": // A fractured ambulatory around a shifting apse.
          arc(5 + dx, 6 + dy, 1, -1, 4);
          v(5 + dx, 6 + dy, 7);
          h(8 + dx, 11, 2 + dy);
          h(1, 3 + dx, 5 + dy);
          v(4 + dx, 2, 4);
          if (turn) v(8 + dx, 4, 6);
          else h(7 + dx, 9 + dx, 5 + dy);
          stone(6 + dx, 6 + dy, "r");
          break;
      }
      // A few pillars reach into a lane, or can be broken to change it.
      const extensions = [];
      for (let j = 1; j < 8; j++)
        for (let i = 1; i < 12; i++) {
          const x = mirrorX(q, i),
            y = mirrorY(q, j);
          if (grid[y][x] === "." && legal(x, y) && directions.some(([a, b]) => grid[y + b][x + a] === "#"))
            extensions.push([x, y]);
        }
      const n = Math.max(0, w + 1),
        order = G.shuffle(extensions, rand);
      for (const [i, [x, y]] of order.slice(0, n + 1 + (z[34 + q] > 0)).entries()) wall(x, y, i < n ? "#" : "r");
    }
    const cuts = causeways(grid, circle, [...fires, ...gates]) + stitch(grid, circle);
    for (let q = 0; q < 4; q++) {
      const target = tile(mirrorX(q, 7 + jitter(30 + q, 2)), mirrorY(q, 5 - jitter(30 + q, 2)));
      let best = Infinity,
        where = null;
      const fog = [];
      for (let j = 1; j < 8; j++)
        for (let i = 1; i < 12; i++) {
          const x = mirrorX(q, i),
            y = mirrorY(q, j),
            p = tile(x, y);
          if (
            grid[y][x] !== "." ||
            !far(p, fires, 68) ||
            !far(p, gates, 90) ||
            !far(p, seats, 87) ||
            gap(p, circle) < 155
          )
            continue;
          const value = gap(p, target) + Math.abs(gap(p, circle) - 206) * 0.32 + rand() * 21;
          if (value < best) {
            where = p;
            best = value;
          }
          if (gap(p, circle) > 193) fog.push(p);
        }
      if (!where) throw Error("No perch in quadrant " + q + " of " + site.form + " at " + seed);
      seats.push(where);
      const bank = G.shuffle(fog, rand).find((o) => far(o, seats, 62) && far(o, smoke, 103));
      if (bank) smoke.push(bank);
    }
    for (const p of smoke) {
      const neighbors = [[0, 0], ...G.shuffle(directions, rand).slice(0, 2)];
      for (const [dx, dy] of neighbors) {
        const x = Floor.col(p.x) + dx,
          y = Floor.row(p.y) + dy,
          a = tile(x, y);
        if (legal(x, y) && far(a, seats, 58) && far(a, fires, 84) && gap(circle, a) > 154 && grid[y][x] === ".")
          grid[y][x] = "f";
      }
    }
    const name = site.name || site.region;
    const map = Floor.create(null, { arch: arch % 4, name, circle, fires, seats, gates, grid });
    Object.assign(map, { site, climate, cuts });
    return map;
  }
  // The generator emits forty tanh controls. Stretch the middle of
  // each axis when these continuous values are divided into tile bins.
  const controls = values => Array.from(values, x => Math.tanh(x * 2.25));
  return { size, forms, climates, create, controls };
});
