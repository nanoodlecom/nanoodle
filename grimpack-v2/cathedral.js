/* Cathedral generation and navigation. The tile map is also the source of
   the Matter.js statics, targeting tests and placement previews. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build(require("./balance.js"));
  else root.Cathedral = build(root.GRIM);
})(globalThis, function (G) {
  "use strict";
  const { COLS, ROWS, TILE, WORLD } = G;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi));
  const col = x => clamp(Math.floor(x / TILE), 0, COLS - 1);
  const row = y => clamp(Math.floor(y / TILE), 0, ROWS - 1);
  const index = (c, r) => c + r * COLS;
  const inBounds = (c, r) => c >= 0 && c < COLS && r >= 0 && r < ROWS;
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  function connected(grid, circle = WORLD.circle) {
    const cx=col(circle.x), cy=row(circle.y);
    const seen = new Uint8Array(COLS * ROWS), queue = [[cx, cy]];
    seen[index(cx, cy)] = 1;
    for (let i = 0; i < queue.length; i++) {
      const [c, r] = queue[i];
      for (const [dc, dr] of dirs) {
        const x = c + dc, y = r + dr;
        if (!inBounds(x, y) || seen[index(x, y)] || grid[y][x] === "#" || grid[y][x] === "r") continue;
        seen[index(x, y)] = 1;
        queue.push([x, y]);
      }
    }
    return grid.every((line, r) => line.every((ch, c) => ch === "#" || ch === "r" || seen[index(c, r)]));
  }
  // Four hand-laid floor plans. A mouth sits across two tiles and the
  // two flanks of each entrance stay open for the first rank. Coordinates
  // in the design are tile boundaries (doors) or tile centres (roosts).
  const plans = [
    {
      name: "The Colonnade", doors: [12,8,12,8],
      seats: [[8,4],[16,5],[15,11],[7,10]],
      stones(h, v, rubble) {
        for (const mirror of [0,1]) {
          const y = r => mirror ? 15 - r : r;
          h(6,10,y(1)); h(13,17,y(1)); rubble(7,y(2));
          for (const c of [2,5,9,14,18,21]) v(c,y(5),y(5));
          for (const c of [5,18]) v(c,y(3),y(4));
          h(1,2,y(3)); h(21,22,y(3));
        }
      },
    },
    {
      name: "The Crooked Choir", doors: [8,10,16,6],
      seats: [[5,6],[13,3],[18,9],[10,12]],
      stones(h, v) {
        h(5,6,1); h(9,16,1); h(7,14,14); h(17,18,14);
        h(2,4,4); h(19,21,11);
        h(6,9,3); v(6,4,6); h(14,17,12); v(17,9,11);
        v(16,3,6); h(17,20,6); v(7,9,12); h(3,6,9);
        v(20,3,4); v(3,11,12); h(10,10,5); h(13,13,10);
      },
    },
    {
      name: "The Cloister", doors: [14,6,10,10],
      seats: [[8,5],[15,4],[15,10],[8,11]],
      stones(h, v) {
        h(5,12,2); h(15,18,2); h(11,18,13); h(5,8,13);
        v(5,3,7); v(5,10,12); v(18,3,5); v(18,8,12);
        h(8,9,4); v(8,6,7); h(14,15,11); v(15,8,9);
        h(1,2,7); h(21,22,8); h(16,17,8); h(6,7,7);
      },
    },
    {
      name: "The Shattered Nave", doors: [10,9,14,7],
      seats: [[9,4],[17,6],[14,11],[6,9]],
      stones(h, v) {
        h(5,8,1); h(15,18,14); h(12,16,2); h(7,11,13);
        v(8,3,7); v(15,8,12); h(6,7,5); h(16,17,10);
        v(4,7,10); v(19,5,8); h(2,3,10); h(20,21,5);
        h(11,13,4); h(10,12,11); v(17,3,4); v(6,11,12);
      },
    },
  ];

  function generate(rand) {
    const arch = Math.floor(rand() * plans.length), plan = plans[arch];
    const flipX = rand() > .5, flipY = rand() < .5;
    const colAt = c => flipX ? COLS - 1 - c : c, rowAt = r => flipY ? ROWS - 1 - r : r;
    const grid = Array.from({ length: ROWS }, () => Array(COLS).fill("."));
    const seats = plan.seats.map(([c,r]) => ({x:(colAt(c)+.5)*TILE, y:(rowAt(r)+.5)*TILE}));
    const [n,e,s,w] = plan.doors;
    const gates = [
      [flipY ? s : n, 0], [COLS, flipX ? w : e], [flipY ? n : s, ROWS], [0, flipX ? e : w],
    ].map(([x,y],i) => ({
      name: ["North","East","South","West"][i], side: i,
      x: clamp((flipX && !(i%2) ? COLS-x : x)*TILE, 32, WORLD.w-32),
      y: clamp((flipY && i%2 ? ROWS-y : y)*TILE, 32, WORLD.h-32),
    }));
    const h = (a, b, r) => { for (let c=a; c<=b; c++) grid[rowAt(r)][colAt(c)] = "#"; };
    const v = (c, a, b) => { for (let r=a; r<=b; r++) h(c,c,r); };
    plan.stones(h, v, (c,r) => { grid[rowAt(r)][colAt(c)] = "r"; });
    // Vary the cover and concealed approaches within the architecture.
    // Keep the crossing open for dodges, and the perches and fires usable.
    const near = (x,y,points,d) => points.some(pt => Math.hypot(pt.x-x,pt.y-y)<d);
    function eligible(c,r) {
      const x=(c+.5)*TILE, y=(r+.5)*TILE;
      return c>0 && c<COLS-1 && r>0 && r<ROWS-1 && grid[r][c]==="." &&
        Math.hypot(x-480,y-320)>166 && !near(x,y,seats,52) && !near(x,y,gates,106) &&
        !near(x,y,WORLD.braziers,72) && (arch!==0 || (r!==2 && r!==13));
    }
    for (let q=0;q<4;q++) {
      const choices=[];
      for (let y=1;y<8;y++) for(let x=1;x<12;x++) {
        const c=q&1?23-x:x, r=q&2?15-y:y;
        if (eligible(c,r)) choices.push([c,r]);
      }
      let pieces=0, bank=false;
      for (const [c,r] of G.shuffle(choices,rand)) {
        if (pieces<2) {
          if (pieces===0 && !dirs.some(([dc,dr]) => grid[r+dr][c+dc]==="#")) continue;
          grid[r][c]=pieces===0?"#":"r";
          if (!connected(grid)) { grid[r][c]="."; continue; }
          pieces++;
        } else if (!bank) {
          const adjacent=dirs.map(([dc,dr])=>[c+dc,r+dr]).filter(([x,y])=>eligible(x,y));
          if (!adjacent.length) continue;
          grid[r][c]="f";
          for (const [x,y] of G.shuffle(adjacent,rand).slice(0,2)) grid[y][x]="f";
          bank=true;
          break;
        }
      }
    }
    return { arch, name:plan.name, grid, seats, gates };
  }

  function overlaps(x, y, radius, c, r) {
    const dx = x - clamp(x, c * TILE, (c + 1) * TILE);
    const dy = y - clamp(y, r * TILE, (r + 1) * TILE);
    return dx * dx + dy * dy < radius * radius;
  }
  function create(rand, plan) {
    const { arch, name, grid, seats, gates } = plan || generate(rand);
    const circle=plan?.circle || WORLD.circle, fires=plan?.fires || WORLD.braziers;
    const barriers = [], blocks = new Map();
    let version = 0, routes;
    const perch = (x,y,reach=G.TERRAIN.perchRadius) => seats.find(o => Math.hypot(o.x-x,o.y-y) <= reach);
    const entrance = (x,y) => gates.find(o => Math.hypot(o.x-x,o.y-y) < 62);
    const tile = (c, r) => inBounds(c, r) ? grid[r][c] : "#";
    const block = (c, r) => blocks.get(index(c, r));
    const solid = (c, r) => tile(c, r) === "#" || !!block(c, r);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (tile(c, r) === "r") {
        blocks.set(index(c, r), { c, r, kind: "rubble", hp: G.TERRAIN.rubbleHp });
      }
    }
    function addBarrier(c, r) {
      const b = { c, r, kind: "barrier", hp: G.TERRAIN.barrierHp, max: G.TERRAIN.barrierHp };
      barriers.push(b); blocks.set(index(c, r), b); dirty = true; routes = null; version++;
      return b;
    }
    function removeBlock(b) {
      blocks.delete(index(b.c, b.r)); dirty = true; routes = null; version++;
      if (b.kind === "barrier") barriers.splice(barriers.indexOf(b), 1);
      else grid[b.r][b.c] = ".";
    }
    function fog(x, y) {
      return tile(col(x), row(y)) === "f" && !fires.some(b => Math.hypot(x - b.x, y - b.y) < WORLD.brazierR);
    }
    // Grid traversal, including the end tile. Shots can pass above rubble
    // and barricades. Bodies have to walk around them or break through.
    function trace(x, y, tx, ty, movement, perimeter = false) {
      let c = col(x), r = row(y);
      const ec = perimeter ? Math.floor(tx / TILE) : col(tx);
      const er = perimeter ? Math.floor(ty / TILE) : row(ty);
      const dx = tx - x, dy = ty - y, sx = Math.sign(dx), sy = Math.sign(dy);
      const stepX = dx ? TILE / Math.abs(dx) : Infinity;
      const stepY = dy ? TILE / Math.abs(dy) : Infinity;
      let crossX = dx ? ((c + +(dx > 0)) * TILE - x) / dx : Infinity;
      let crossY = dy ? ((r + +(dy > 0)) * TILE - y) / dy : Infinity;
      const check = movement ? solid : (a, b) => tile(a, b) === "#";
      while (c !== ec || r !== er) {
        if (r === er || (c !== ec && crossX < crossY)) {
          c += sx;
          if (check(c, r)) return crossX;
          crossX += stepX;
        } else {
          r += sy;
          if (check(c, r)) return crossY;
          crossY += stepY;
        }
      }
      return Infinity;
    }
    function blocked(x, y, tx, ty, movement = false) {
      return trace(x, y, tx, ty, movement) !== Infinity;
    }
    // Rays just to each side of a solid corner trace the boundary of
    // the exposed floor. The pulse and its preview share the same grid
    // traversal, including newly raised and freshly broken barricades.
    function exposed({ x, y }) {
      const rays = [];
      for (let r = 0; r <= ROWS; r++) for (let c = 0; c <= COLS; c++) {
        const n = +solid(c, r) + solid(c-1, r) + solid(c-1, r-1) + solid(c, r-1);
        if (n === 0 || n === 4) continue;
        const a = Math.atan2(r * TILE - y, c * TILE - x);
        rays.push(a - 1e-6, a + 1e-6);
      }
      return rays.sort((a, b) => a - b).map(a => {
        const dx = 1200 * Math.cos(a), dy = 1200 * Math.sin(a);
        const t = Math.min(1, trace(x, y, x + dx, y + dy, true, true));
        return { x: x + t * dx, y: y + t * dy };
      });
    }
    function open(x, y, radius, vault = false) {
      if (x < radius || y < radius || x > WORLD.w - radius || y > WORLD.h - radius) return false;
      for (let r = row(y - radius); r <= row(y + radius); r++) {
        for (let c = col(x - radius); c <= col(x + radius); c++) {
          if (solid(c, r) && !(vault && block(c, r)?.kind === "barrier") && overlaps(x, y, radius, c, r)) return false;
        }
      }
      return true;
    }
    // Send a spark along a walkable path when the golden brazier lights.
    // The knight has a body, so checking only the centre ray here would
    // point through the corners of pillars. The knight can vault defenses.
    function route(from, to) {
      const start = index(col(from.x), row(from.y)), end = index(col(to.x), row(to.y));
      const back = new Int16Array(COLS * ROWS).fill(-1);
      back[start] = start;
      const queue = [start];
      for (let n = 0; n < queue.length && back[end] === -1; n++) {
        const c = queue[n] % COLS, r = Math.floor(queue[n] / COLS);
        for (const [dx, dy] of dirs) {
          const i = index(c + dx, r + dy), ch = tile(c + dx, r + dy);
          if (ch === "#" || ch === "r" || back[i] !== -1) continue;
          back[i] = queue[n]; queue.push(i);
        }
      }
      if (back[end] === -1) return [];
      const steps = [{ x: to.x, y: to.y }];
      // Keep both end cells until smoothing. A knight standing flush
      // against a wall may need to step away before turning a corner.
      for (let i = end;; i = back[i]) {
        steps.push({ x: (i % COLS + 0.5) * TILE, y: (Math.floor(i / COLS) + 0.5) * TILE });
        if (i === start) break;
      }
      const clear = (a, b) => {
        const dx = b.x - a.x, dy = b.y - a.y, n = Math.ceil(Math.hypot(dx, dy) / 8);
        for (let j = 1; j < n; j++) if (!open(a.x + dx*j/n, a.y + dy*j/n, 17, true)) return false;
        return true;
      };
      const path = [];
      for (let i = steps.length - 1; i >= 0; i--) {
        const a = path.at(-1) || from;
        while (i > 0 && clear(a, steps[i-1])) i--;
        path.push(steps[i]);
      }
      return path;
    }
    // March toward the crossing until a knight draws pursuit. The same
    // field supplies previews (including a tentative wall) and waypoints.
    // A rank can turn a corner but can't shortcut a block diagonally.
    function approaches(extra) {
      if (!extra && routes) return routes;
      const cost = new Float32Array(COLS * ROWS).fill(Infinity);
      const next = new Int16Array(COLS * ROWS).fill(-1);
      const obstacle = (c, r) => extra && c===extra.c && r===extra.r ? extra : block(c,r);
      const center = i => ({ x:(i%COLS+.5)*TILE, y:(Math.floor(i/COLS)+.5)*TILE });
      const cx=col(circle.x), cy=row(circle.y);
      const queue = [index(cx-1,cy-1),index(cx,cy-1),index(cx-1,cy),index(cx,cy)];
      for (const i of queue) cost[i]=0;
      for (let n=0;n<queue.length;n++) {
        const i=queue[n], c=i%COLS, r=Math.floor(i/COLS), b=obstacle(c,r);
        const price=cost[i]+(!b?0:b.kind==="rubble"?30:60);
        for (let dy=-1;dy<=1;dy++) for (let dx=-1;dx<=1;dx++) {
          const x=c+dx,y=r+dy,j=index(x,y), diagonal=dx && dy;
          const value=price+(diagonal?14:10);
          if (tile(x,y)==="#" || cost[j]<=value) continue;
          if (diagonal && (solid(x,r)||solid(c,y)||obstacle(x,r)||obstacle(c,y))) continue;
          next[j]=i; cost[j]=value; queue.push(j);
        }
      }
      const lanes = gates.map(g => {
        const points=[{x:g.x,y:g.y}];
        let i=index(col(g.x),row(g.y));
        // Don't send a rank backwards to the centre of its spawn tile.
        while ((i=next[i])>=0) {
          const c=i%COLS,r=Math.floor(i/COLS), b=obstacle(c,r);
          const point=center(i);
          if(b) point.block=b;
          points.push(point);
        }
        points.push({x:circle.x,y:circle.y});
        return points;
      });
      if (!extra) routes=lanes;
      return lanes;
    }

    // A weighted flow field. Breaking a barrier costs several steps, so a
    // short detour is attractive. A sealed-in knight is always reachable.
    const costs = new Float32Array(COLS * ROWS);
    const turn = new Int16Array(COLS * ROWS);
    let dirty = true, last = -1;
    function updateFlow(player) {
      const start = index(col(player.x), row(player.y));
      if (!dirty && start === last) return;
      last = start; dirty = false;
      const q = [start];
      costs.fill(Infinity); costs[start] = 0; turn.fill(-1);
      for (let head = 0; head < q.length; head++) {
        const i = q[head], c = i % COLS, r = Math.floor(i / COLS);
        const obstacle = block(c, r);
        const next = costs[i] + (obstacle ? (obstacle.kind === "barrier" ? 7 : 4) : 1);
        for (const [dc, dr] of dirs) {
          const j = index(c + dc, r + dr);
          if (tile(c + dc, r + dr) === "#" || costs[j] <= next) continue;
          costs[j] = next; turn[j] = i; q.push(j);
        }
      }
    }
    function waypoint(x, y) {
      const i = index(col(x), row(y));
      let j = turn[i];
      if (j === -1) return null;
      // Cut across open floor, never across the inside corner of a wall.
      const k = turn[j];
      if (k >= 0 && !block(j % COLS, Math.floor(j / COLS))) {
        const other = i + k - j;
        if (other === j || !solid(other % COLS, Math.floor(other / COLS))) j = k;
      }
      const c = j % COLS, r = Math.floor(j / COLS);
      return { x: c * TILE + 20, y: r * TILE + 20, obstacle: block(c, r) };
    }
    return { arch, name, grid, seats, gates, circle, fires, perch, entrance, approaches, get version() { return version; },
      tile, barriers, blocks, block, addBarrier, removeBlock, solid, fog, blocked, exposed, open, route, updateFlow, waypoint };
  }
  return { names: plans.map(plan=>plan.name), col, row, index, overlaps, connected, create };
});
