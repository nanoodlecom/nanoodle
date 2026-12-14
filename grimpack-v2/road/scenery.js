/* Artwork for the journey, loaded as the road becomes visible. The same
   geometry drives the preview, the actor layer and the builder. */
window.RoadScenery = function (settings, retry, invalidate, actors) {
  "use strict";
  const W = 960,
    H = 640,
    tau = 2 * Math.PI;
  const photos = new Map(),
    sketches = new Map(),
    crowns = [];
  const regions = ["gate", "fen", "kiln", "tomb", "wood", "abbey", "ice", "rust", "spire"];
  const district = (id) => (id === "heart" ? 9 : regions.indexOf(id));
  function sculpture(id) {
    request(district(id) < 5 ? "frieze-a" : "frieze-b");
    request("frieze-v");
    request("frieze-u");
    request("frieze-s");
    request("reliquaries");
  }
  // Hand measured source rectangles in the transparent 1254px sheet.
  const pieces = [
    [43, 6, 339, 397],
    [456, 22, 337, 384],
    [866, 0, 362, 397],
    [45, 412, 348, 401],
    [435, 411, 391, 404],
    [857, 406, 367, 405],
    [36, 819, 358, 424],
    [439, 821, 388, 425],
    [858, 815, 372, 427],
  ];
  // A comparison can have two previews or a sheet of eight. Redraw
  // all connected previews together as their shared plates arrive.
  // A canvas may still be detached when its first survey is drawn.
  const previews = new Map();
  let frame, repaint = false;
  function refresh(dirty) {
    repaint ||= dirty;
    if (frame != null) return;
    frame = requestAnimationFrame(() => {
      for (const [canvas, args] of previews) {
        if (!canvas.isConnected) previews.delete(canvas);
        else if (repaint) survey(canvas, ...args);
      }
      frame = null;
      repaint = false;
    });
  }
  function request(name, priority = "auto") {
    if (photos.has(name)) return photos.get(name);
    const img = new Image();
    photos.set(name, img);
    img.decoding = "async";
    img.fetchPriority = priority;
    img.onerror = retry;
    img.onload = () => {
      if (name === "reliquaries") {
        for (const [x, y, w, h] of pieces) {
          const tile = document.createElement("canvas");
          tile.width = 120;
          tile.height = 144;
          const g = tile.getContext("2d");
          g.imageSmoothingQuality = "high";
          g.drawImage(img, x, y, w, h, 0, 0, 120, 144);
          crowns.push(tile);
        }
      }
      invalidate?.();
      if (previews.size) refresh(true);
    };
    img.src = name === "rubble" ? "assets/spr/spr-rubble.webp" : "assets/road/" + name + ".webp";
    const sketch = window.RoadSketches?.["assets/road/" + name + ".webp"];
    if (sketch) {
      const small = new Image();
      sketches.set(name, small);
      small.onload = () => {
        if (img.complete && img.naturalWidth) return;
        invalidate?.();
        if (previews.size) refresh(true);
      };
      small.src = sketch.url;
    }
    return img;
  }
  function prepare(plan, priority) {
    request(plan.site.region, priority);
    sculpture(plan.site.region);
    request("sigils");
    request("rubble");
  }
  function plate(g, map) {
    if (!map.site) return false;
    const full = request(map.site.region, "high");
    const image = full.complete && full.naturalWidth ? full : sketches.get(map.site.region);
    sculpture(map.site.region);
    request("sigils");
    if (!image?.complete || !image.naturalWidth) return false;
    g.drawImage(image, 0, 0, W, H);
    g.fillStyle = map.site.region === "ice" ? "#05080f44" : "#04030415";
    g.fillRect(0, 0, W, H);
    return true;
  }
  function color(g, x, y, r, light, dark) {
    const gradient = g.createRadialGradient(x, y, 0, x, y, r);
    gradient.addColorStop(0, light);
    gradient.addColorStop(1, dark);
    g.fillStyle = gradient;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  function ring(g, p, r, ink, width, amount = 1, fill = null) {
    g.beginPath();
    g.arc(p.x, p.y, r, -tau / 4, (amount - 0.25) * tau);
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    g.lineWidth = width;
    g.strokeStyle = ink;
    g.stroke();
  }
  function crown(g, map, x, y, small = false) {
    if (!map.site || !crowns.length) return false;
    const c = x / 40,
      r = y / 40;
    const has = (dx, dy) => map.tile(c + dx, r + dy) === "#";
    const south = has(0, 1),
      through = (has(-1, 0) && has(1, 0)) || (has(0, -1) && south);
    const key = (c * 53 + r * 137 + map.arch * 31 + map.site.seed) % 41;
    const heart = map.site.region === "heart";
    let n = regions.indexOf(map.site.region);
    if (heart) n = key % 5 === 0 ? 2 : key % 3 === 1 ? 3 : 8;
    if (!small) {
      g.fillStyle = map.climate.accent + (south ? "38" : "28");
      g.fillRect(x + 1, y, 38, 37);
      if (through || key % 5 === 1) return false;
      if (n === 2 && key % 3 === 0) n = 7;
      if (n === 6 && key % 5 === 0) n = 5;
    }
    g.save();
    g.globalAlpha = key % 3 ? 0.99 : 0.82;
    const h = (south ? 44 : 50) + (n === 4 || n === 8 ? 5 : 0);
    const w = n === 4 ? 52 : 44;
    g.translate(x + 20, y + 41);
    if (key % 2) g.scale(-1, 1);
    g.drawImage(crowns[n], -w / 2, -h, w, h + 1);
    g.restore();
    return true;
  }

  // Group adjacent solid cells into sculptural units. Long walls get
  // first pick at a corner. A foothold, patch of mist or breakable stone
  // can never wind up inside a statue. No gameplay randomness is spent.
  const carvings = new WeakMap();
  function carve(map) {
    if (carvings.has(map)) return carvings.get(map);
    const used = new Set(),
      pieces = [];
    const next = [map.site.seed & 1, (map.site.seed >> 3) & 1];
    const verticalFirst = map.site.seed % 3 === 0;
    for (const n of [4, 3, 2]) {
      for (const vertical of [verticalFirst, !verticalFirst]) {
        const dx = vertical ? 0 : 1,
          dy = vertical ? 1 : 0;
        for (let r = 0; r + (n - 1) * dy < 16; r++)
          for (let c = 0; c + (n - 1) * dx < 24; c++) {
            const free = (i) => {
              const x = c + i * dx,
                y = r + i * dy;
              return x < 24 && y < 16 && map.tile(x, y) === "#" && !used.has(x + 24 * y);
            };
            let k = 0;
            while (k < n && free(k)) k++;
            if (k !== n) continue;
            // Avoid one-tile remnants in a straight run of five.
            if (n === 4 && free(4) && !free(5)) continue;
            const seed = (map.site.seed + 31 * c + 71 * r + 187 * n) % 997;
            if (n === 2 && (vertical || seed % 5 === 0)) continue;
            for (let i = 0; i < n; i++) used.add(c + i * dx + 24 * (r + i * dy));
            pieces.push({ x: c * 40, y: r * 40, vertical, n, seed });
          }
      }
    }
    pieces.sort((a, b) => a.y - b.y);
    let small = 0;
    for (const p of pieces) p.variant = p.n === 2 ? small++ % 3 : next[+p.vertical]++ % 2;
    const layout = { pieces, used };
    carvings.set(map, layout);
    return layout;
  }
  // Crop the transparent gutters, then pin the foot of the stone to
  // its collision edge. The last sheet is 1024 wide, the rest 1254.
  const horizontal = [
    [16, 236],
    [248, 480],
    [493, 725],
    [741, 978],
    [997, 1226],
    [0, 241],
    [249, 480],
    [497, 725],
    [738, 981],
    [991, 1234],
  ];
  const vertical = [
    [62, 244],
    [295, 483],
    [533, 724],
    [774, 964],
    [1010, 1196],
    [58, 244],
    [288, 490],
    [522, 730],
    [771, 964],
    [1008, 1197],
  ];
  const ruins = [
    [49, 247],
    [284, 494],
    [531, 724],
    [766, 967],
    [991, 1213],
    [50, 247],
    [280, 485],
    [522, 731],
    [766, 970],
    [1001, 1204],
  ];
  const short = [
    [14, 295],
    [321, 584],
    [611, 873],
    [899, 1161],
    [1189, 1472],
  ];
  function frieze(g, map) {
    if (!map.site) return;
    const d = district(map.site.region);
    const lintel = request(d < 5 ? "frieze-a" : "frieze-b"),
      plinth = request("frieze-v"),
      second = request("frieze-u"),
      relief = request("frieze-s");
    if (!lintel.naturalWidth || !lintel.complete || !plinth.naturalWidth || !plinth.complete) return;
    const layout = carve(map);
    const covered = new Set(layout.used);
    g.save();
    g.imageSmoothingQuality = "high";
    const usable = (img) => img.complete && img.naturalWidth;
    for (const { x, y, vertical: long, n, seed, variant } of layout.pieces) {
      let img, l, r, top, base;
      if (long) {
        const alt = variant && usable(second);
        img = alt ? second : plinth;
        [l, r] = alt ? ruins[d] : vertical[d];
        [top, base] = alt ? (d < 5 ? [0, 595] : [614, 1242]) : d < 5 ? [6, 610] : [627, 1242];
      } else if (n === 2 && variant === 0) {
        if (!usable(relief)) {
          covered.delete(x / 40 + (24 * y) / 40);
          covered.delete(x / 40 + (24 * y) / 40 + 1);
          continue;
        }
        img = relief;
        [l, r] = d % 2 ? [521, 1014] : [10, 501];
        [top, base] = short[d >> 1];
      } else if (n === 2) {
        // Tight views of architectural details. Keep whole figures.
        img = lintel;
        [top, base] = horizontal[d];
        const panel = d === 5;
        l = (panel ? 630 : 4) + (variant === 1 ? 0 : 215);
        r = l + 403;
      } else {
        img = lintel;
        [l, r] = variant ? [630, 1249] : [4, 621];
        [top, base] = horizontal[d];
      }
      const scale = img.naturalWidth / (img === relief ? 1024 : 1254);
      const w = long ? 40 : 40 * n,
        h = long ? 40 * n : 40;
      g.save();
      g.translate(x + w / 2, y + h);
      if (seed % 2) g.scale(-1, 1);
      const high = long ? h + 5 : 51 + (n - 2) * 5 + (seed % 5);
      g.shadowColor = "#050208";
      g.shadowBlur = 6;
      g.shadowOffsetY = 4;
      g.drawImage(
        img,
        l * scale,
        top * scale,
        (r - l) * scale,
        (base - top) * scale,
        -w / 2 - 1.5,
        1 - high,
        w + 3,
        high,
      );
      g.shadowColor = "transparent";
      const shade = g.createLinearGradient(0, -24, 0, 2);
      shade.addColorStop(0, "#0c091500");
      shade.addColorStop(0.65, "#100d1628");
      shade.addColorStop(1, "#0804088a");
      g.fillStyle = shade;
      g.fillRect(-w / 2, -24, w, 26);
      g.restore();
    }
    g.restore();
    return covered;
  }

  // Each circle was painted on alpha, including the figure below the ice.
  // The bright combat rim always uses the simulated radius.
  function disk(g, i, r, opacity = 1) {
    const image = request("sigils");
    if (!image.complete || !image.naturalWidth) return false;
    const [x, y, w, h] = [
      [9, 4, 304, 308],
      [322, 5, 308, 308],
      [7, 317, 305, 311],
      [316, 316, 320, 314],
    ][i];
    g.save();
    g.globalAlpha *= opacity;
    g.drawImage(image, x, y, w, h, -r, -r, 2 * r, 2 * r);
    g.restore();
    return true;
  }
  function seal(g, p, lit, t) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 2 + p.y);
    const ink = lit ? "#fff3b3" : "#d1ecf6";
    color(g, p.x, p.y, 52, lit ? "#ffbb4e88" : "#abdcfe74", "#afdaff00");
    ring(g, p, 27, "#070c1bdb", 5, 1, "#11141ed9");
    ring(g, p, 27, ink, 1.7);
    ring(g, p, 23, ink + "88", 1);
    g.save();
    g.translate(p.x, p.y);
    for (let i = 0; i < 8; i++) {
      g.rotate(tau / 8);
      g.beginPath();
      g.moveTo(-4, -27);
      g.lineTo(0, -32);
      g.lineTo(4, -27);
      g.fillStyle = ink;
      g.fill();
    }
    if (disk(g, 1, 27)) {
      color(g, 0, 0, 28, lit ? "#fff2bb8e" : "#e1ffff46", "#8be5fc00");
      g.restore();
      return;
    }
    g.beginPath();
    g.moveTo(0, -19);
    for (const [x, y] of [
      [5, -4],
      [17, 0],
      [5, 4],
      [0, 19],
      [-5, 4],
      [-17, 0],
      [-5, -4],
    ])
      g.lineTo(x, y);
    g.closePath();
    g.fillStyle = ink;
    g.globalAlpha = 0.74 + pulse * 0.26;
    g.fill();
    g.strokeStyle = "#f9faff";
    g.stroke();
    g.restore();
  }
  function vent(g, p, field, i, tick, prep, t) {
    const time = field.remaining(tick, i);
    const active = !prep && time <= 60,
      hit = !prep && time > field.period - 23;
    const power = active ? 1 - time / 60 : hit ? (time + 23 - field.period) / 23 : 0;
    const r = field.radius;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(-0.21);
    const o = { x: 0, y: 0 };
    color(g, 0, 0, r + 18, active || hit ? "#ff4d00dd" : "#fc290078", "#f1380400");
    ring(g, o, r, "#140406ad", 5, 1, hit ? "#ff831f55" : active ? "#f51b083c" : "#58050024");
    ring(g, o, r, active ? "#ff4d24" : "#ef683398", 1.8);
    if (!prep) ring(g, o, r, active ? "#fff2b3" : "#ff9c52", active ? 4.5 : 2.2, 1 - time / field.period);
    if (disk(g, 0, r - 2, hit || active ? 1 : 0.82)) {
      if (active || hit) {
        g.globalCompositeOperation = "lighter";
        color(g, 0, 0, r, hit ? "#ffdc7def" : "#ff4e18d8", "#ffa20000");
        g.globalCompositeOperation = "source-over";
      }
    } else {
      ring(g, o, 24, "#190f10", 7, 1, hit ? "#fffad8" : active ? "#ff8734" : "#ac300f");
      ring(g, o, 26, "#b88d6b", 1.8);
      for (let x = -18; x <= 18; x += 9) {
        const h = Math.sqrt(24 * 24 - x * x);
        g.fillStyle = "#1e1011";
        g.fillRect(x - 2.7, -h, 5.4, h * 2);
        g.fillStyle = "#cc895577";
        g.fillRect(x - 2.7, -h, 1.3, h * 2);
      }
    }
    for (let j = 0; j < 12; j++) {
      g.rotate(tau / 12);
      g.beginPath();
      g.moveTo(-3, -r - 1);
      g.lineTo(0, -r + (active ? 12 : 5));
      g.lineTo(3, -r - 1);
      g.fillStyle = active ? "#fff6ad" : "#f07447";
      g.fill();
    }
    if (active || hit) {
      color(g, 0, 0, r * 1.12, hit ? "#fff7a1e0" : "#ff7a114d", "#ff990000");
      if (!settings.reduced) {
        for (let j = 0; j < 22; j++) {
          const f = (t * 1.6 + j * 0.23) % 1;
          g.globalAlpha = (1 - f) * power;
          g.fillStyle = j % 2 ? "#ff7d21" : "#fff5b0";
          g.fillRect(Math.sin(j * 8.2 + t) * 26, -43 * f - 3, 2, 3 + 18 * f);
        }
      }
    }
    g.restore();
    if (active && time > 0) {
      g.save();
      g.strokeStyle = "#280400";
      g.fillStyle = "#fff3db";
      g.lineWidth = 4;
      g.font = "700 25px Source, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.strokeText("!", p.x, p.y);
      g.fillText("!", p.x, p.y);
      g.restore();
    }
  }
  function mire(g, p, r, t, ice) {
    const ink = ice ? "#9cdcff" : "#58f1d7";
    color(g, p.x, p.y, r + 12, ice ? "#094777dc" : "#045657e8", "#24555900");
    ring(g, p, r, "#05090999", 4, 1, "#08192861");
    ring(g, p, r, ink + "a8", 1.5);
    g.save();
    g.translate(p.x, p.y);
    const painted = disk(g, ice ? 3 : 2, r + 1, 0.84);
    g.lineWidth = 1.4;
    g.strokeStyle = ink;
    for (let i = 0; i < (painted ? 5 : 12); i++) {
      const a = i * 1.31;
      const f = (t * 0.26 + i * 0.41) % 1;
      g.globalAlpha = (1 - f) * (painted ? 0.5 : 0.75);
      g.beginPath();
      g.ellipse(32 * Math.sin(a), 38 * Math.cos(a), 3 + 21 * f, 1 + 8 * f, 0.04, a, a + 4.94);
      g.stroke();
    }
    if (painted) {
      g.globalAlpha = 1;
      g.globalCompositeOperation = "screen";
      color(g, 0, 0, r, ice ? "#489ee036" : "#2edcb629", "#12dde000");
      g.restore();
      return;
    }
    g.globalAlpha = 0.84;
    g.lineWidth = 2.8;
    for (const y of [-6, 2, 10]) {
      g.beginPath();
      g.moveTo(-18, y);
      g.bezierCurveTo(-8, y - 9, 2, y + 8, 18, y - 1);
      g.stroke();
    }
    g.restore();
  }
  function terrain(g, map, tick, prep, t, towers) {
    const field = map.field;
    for (const [i, p] of field.marks.entries()) {
      if (field.kind === "echo")
        seal(
          g,
          p,
          towers.some((o) => Math.hypot(p.x - o.x, p.y - o.y) <= field.radius),
          t,
        );
      if (field.kind === "vent") vent(g, p, field, i, tick, prep, t);
      if (field.kind === "mire") mire(g, p, field.radius, t, map.site.region === "ice");
    }
  }
  // Wind the thin filaments of the grave fog around a denser core.
  // Bake density once. Drifting the two layers costs two draws per
  // tile, and the center stays over the real break in line of sight.
  const drifts = [];
  function vapour(i) {
    if (drifts[i]) return drifts[i];
    const tile = document.createElement("canvas");
    tile.width = 144;
    tile.height = 104;
    const g = tile.getContext("2d");
    const mist = g.createImageData(144, 104);
    const random = GRIM.rng(1151 + i * 731);
    const values = Float32Array.from({ length: 4096 }, () => random() - 0.5);
    const at = (x, y) => values[(x & 63) + ((y & 63) << 6)];
    const smooth = (f) => f * f * (3 - 2 * f);
    function noise(x, y) {
      const a = Math.floor(x),
        b = Math.floor(y);
      const u = smooth(x - a),
        v = smooth(y - b);
      return (
        ((1 - u) * at(a, b) + u * at(a + 1, b)) * (1 - v) + ((1 - u) * at(a, b + 1) + u * at(a + 1, b + 1)) * v
      );
    }
    function eddy(x, y) {
      return noise(x, y) + 0.52 * noise(-1.82 * y + 0.9 * x, 1.82 * x + 0.9 * y) + 0.24 * noise(x * 4.1, y * 4.1);
    }
    for (let y = 0; y < 104; y++)
      for (let x = 0; x < 144; x++) {
        const u = (x - 71.5) / 72,
          v = (y - 51.5) / 52;
        const r = u * u + v * v;
        if (r >= 1) continue;
        const a = u * 2.35,
          b = v * 3.1;
        const h = eddy(a, b),
          k = eddy(a + 0.4, b + 16);
        const z = eddy(a + h, b + k);
        const w = eddy(a + 3.4 * z, b + 0.8 * h + 1.7 * z);
        const curl = (1 - Math.min(1, Math.abs(w) * 1.55)) ** 4;
        const crest = 0.4 + 0.48 * h + 0.26 * k + 0.52 * z + 0.34 * curl;
        const j = (y * 144 + x) * 4;
        mist.data[j] = 159 + 57 * crest;
        mist.data[j + 1] = 183 + 45 * crest;
        mist.data[j + 2] = 197 + 45 * crest;
        mist.data[j + 3] = Math.max(0, (0.24 + crest) * (1 - r) ** 2 * 218);
      }
    g.putImageData(mist, 0, 0);
    drifts[i] = tile;
    return tile;
  }
  function mist(g, x, y, t, inside = false) {
    const k = (x + y * 3) / 40;
    const drift = settings.reduced ? 0 : t * 0.61;
    const lift = Math.sin(k * 0.94 + drift);
    const wind = Math.cos(k * 3.12 + drift);
    const layer = Math.abs((x * 3 + y * 11) / 40) % 3;
    g.save();
    g.translate(x, y);
    if (k % 2) g.scale(-1, 1);
    g.rotate(0.23 * lift);
    g.globalAlpha = inside ? 0.44 : 0.73;
    g.drawImage(vapour(layer), -51, -39, 102, 78);
    g.globalAlpha = inside ? 0.62 : 0.39;
    g.translate(13 * wind, -7 * lift);
    g.rotate(-0.4 * lift);
    g.scale(-1, 1);
    g.drawImage(vapour((layer + 1) % 3), -69, -38, 138, 76);
    g.restore();
  }
  const sigil = new Map();
  function advice(g, tips, mouse, compact, clock) {
    if (!tips?.length) return;
    for (const h of tips) {
      const d = mouse.inside ? Math.hypot(mouse.x - h.x, mouse.y - h.y) : 9999;
      if (d < 26) continue;
      const r = compact ? 24 : 17,
        accent = h.icon === "flame" ? "#ffca70" : h.icon === "skull" ? "#eee6d3" : "#ff9a9c";
      if (!sigil.has(h.icon)) {
        const paths = document.querySelectorAll("#i-" + h.icon + " path");
        sigil.set(
          h.icon,
          Array.from(paths, (p) => [new Path2D(p.getAttribute("d")), p.hasAttribute("fill")]),
        );
      }
      g.save();
      const on = !settings.reduced ? 2 * Math.sin(clock * 2.2) : 0;
      color(g, h.x, h.y, 2 * r + on, accent + "77", accent + "00");
      ring(g, h, r + 4 + 0.7 * on, accent + "b8", 1.3);
      ring(g, h, r, "#160e0abc", 5);
      ring(g, h, r, accent, 1.6, 1, "#0c0805ef");
      g.translate(h.x, h.y);
      g.scale(r / 16, r / 16);
      g.translate(-12, -12);
      g.fillStyle = g.strokeStyle = accent;
      g.lineWidth = 2;
      g.lineCap = "round";
      g.lineJoin = "round";
      for (const [path, fill] of sigil.get(h.icon))
        if (fill) g.fill(path);
        else g.stroke(path);
      g.restore();
    }
  }
  function binding(g, s, t, labels, compact) {
    if (!s.cords?.length) return;
    g.save();
    for (const [i, c] of s.cords.entries()) {
      const a = c.from,
        b = c.tower,
        dx = b.x - a.x,
        dy = b.y - a.y;
      const n = Math.hypot(dx, dy),
        alarm = !b.bound;
      const progress = alarm ? (s.tick - c.first) / (c.ties - c.first) : (c.end - s.tick) / (c.end - c.ties);
      const pulse = settings.reduced ? 0 : Math.sin(7 * t);
      if (!labels) {
        // A cut is tested against the exact straight segment. The braided
        // silk winds around it, never distorting the endpoints or hit area.
        g.save();
        g.translate(a.x, a.y);
        g.rotate(Math.atan2(dy, dx));
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(n, 0);
        g.strokeStyle = "#210306ef";
        g.lineWidth = alarm ? 7 : 9;
        g.stroke();
        g.lineWidth = alarm ? 3 : 5;
        g.strokeStyle = alarm ? "#ff4e3b" : "#ce0f2f";
        g.stroke();
        const shift = settings.reduced ? 0 : -t * 44;
        g.setLineDash([6, 10]);
        g.lineDashOffset = shift;
        g.lineWidth = 2.2;
        g.strokeStyle = alarm ? "#ffd5b9" : "#ff7060";
        g.stroke();
        g.setLineDash([]);
        for (let x = 17; x < n - 11; x += 29) {
          g.fillStyle = x / n < progress ? "#ffac73" : "#862134";
          g.beginPath();
          g.moveTo(x - 3, 0);
          g.lineTo(x - 5, 6);
          g.lineTo(x + 3, 0);
          g.lineTo(x + 5, -6);
          g.fill();
        }
        g.restore();
        color(g, b.x, b.y, 58, alarm ? "#ff6d3045" : "#df091799", "#91001500");
        ring(g, b, 31, "#210510", 6);
        ring(g, b, 31, "#c4202a", 3);
        ring(g, b, 31, alarm ? "#fff2c9" : "#ff8173", 3.4, progress);
        continue;
      }
      // Bell seal at a silenced tower. The cut instruction follows the
      // rope and disappears on contact, including before silence starts.
      if (b.bound) {
        g.save();
        g.translate(b.x, b.y - 19);
        ring(g, { x: 0, y: 0 }, 15, "#f65d48", 2, 1, "#280509ed");
        g.fillStyle = "#ffbc89";
        g.beginPath();
        g.moveTo(-9, 5);
        g.quadraticCurveTo(-5, 3, -5, -4);
        g.quadraticCurveTo(0, -11, 5, -4);
        g.quadraticCurveTo(5, 3, 9, 5);
        g.fill();
        ring(g, { x: 0, y: 7 }, 1.5, "#ffbc89", 1);
        g.beginPath();
        g.moveTo(9, -10);
        g.lineTo(-9, 10);
        g.lineWidth = 5;
        g.strokeStyle = "#290006";
        g.stroke();
        g.strokeStyle = "#fa4e4a";
        g.lineWidth = 2;
        g.stroke();
        g.restore();
      }
      if (i === 0 && (s.tick - c.first < 154 || s.wave === 2)) {
        const x = Math.max(62, Math.min(898, a.x + 0.54 * dx));
        const y = Math.max(28, Math.min(604, a.y + 0.54 * dy));
        const align = y < 70 ? 27 : -22;
        g.save();
        g.translate(x, y);
        if (Math.hypot(s.player.x - x, s.player.y - y - align) > 66) {
          g.textAlign = "center";
          g.textBaseline = "middle";
          g.font = "bold " + (compact ? 18 : 15) + "px Source, sans-serif";
          g.lineWidth = 4;
          g.strokeStyle = "#1a0404";
          g.fillStyle = "#ffdfbf";
          g.strokeText("Cross to cut", 0, align);
          g.fillText("Cross to cut", 0, align);
          g.strokeStyle = "#390103";
          g.lineWidth = 6;
          const h = 7 + 1.6 * pulse;
          g.beginPath();
          g.moveTo(-5, -h - 4);
          g.lineTo(0, -h);
          g.lineTo(5, -h - 4);
          g.moveTo(-5, h + 4);
          g.lineTo(0, h);
          g.lineTo(5, h + 4);
          g.stroke();
          g.strokeStyle = "#ffe5b1";
          g.lineWidth = 2.5;
          g.stroke();
        }
        g.restore();
      }
    }
    g.restore();
  }
  function animation(g, s, time) {
    const map = s.map;
    if (!map.site) return;
    const t = settings.reduced ? 0 : time;
    g.save();
    terrain(g, map, s.tick, s.phase !== "wave", t, s.towers);
    const region = map.site.region;
    if (!settings.reduced) {
      const snow = region === "ice",
        water = region === "fen" || region === "abbey",
        ash = region === "kiln" || region === "rust" || region === "heart";
      const n = snow ? 107 : water ? 88 : 42;
      g.fillStyle = snow ? "#d6eefc" : water ? "#a8d3da" : ash ? "#ff9b4a" : map.climate.accent;
      g.strokeStyle = "#9fd2e2";
      g.lineWidth = 1;
      for (let i = 0; i < n; i++) {
        const k = (i * 337.27) % 1;
        const y = (i * 67.14 + t * (water ? 350 + 154 * k : ash ? -34 - 25 * k : 18 + 28 * k)) % H;
        const x = (i * 221.24 + t * (water ? 112 : 8 + k * 17) + (!water ? Math.sin(i * 37 + t) * 15 : 0)) % W;
        g.globalAlpha = (settings.subdued ? 0.34 : 0.76) * (0.23 + k * 0.77);
        if (water) {
          g.globalAlpha *= 0.4;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + 3, y + 11);
          g.stroke();
        } else {
          const size = snow ? 0.94 + k * 1.75 : 1.33;
          g.fillRect(x, (y + H) % H, size, ash ? 3 : size);
        }
      }
    }
    g.restore();
  }
  // A small, skimmable drawing of the offered floor. Use the real wall
  // tiles, fired gates, walking routes and curved thief path. No labels
  // inside the picture, so the same drawing works in the small preview.
  function survey(canvas, s, plan, layer, approaches) {
    if (!previews.has(canvas)) refresh(false);
    previews.set(canvas, [s, plan, layer, approaches]);
    const { map, forecast } = plan;
    const g = canvas.getContext("2d");
    g.save();
    g.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
    g.fillStyle = "#211c1b";
    g.fillRect(0, 0, W, H);
    plate(g, map);
    g.fillStyle = "#03060a33";
    g.fillRect(0, 0, W, H);
    const covered = frieze(g, map);
    for (let r = 0; r < 16; r++)
      for (let c = 0; c < 24; c++) {
        const tile = map.tile(c, r),
          x = c * 40,
          y = r * 40;
        if (tile === "f" || tile === "r") {
          if (tile === "f") mist(g, x + 20, y + 20, 0);
          else {
            const rubble = request("rubble");
            if (rubble.naturalWidth) {
              g.save();
              g.translate(x + 20, y + 20);
              g.rotate(0.23 * Math.sin(x + y));
              g.scale(c % 2 ? 1 : -1, 1);
              g.drawImage(rubble, -25, -25, 50, 50);
              g.restore();
            } else ring(g, { x: x + 20, y: y + 20 }, 14, "#847369", 2, 1, "#453e39");
          }
          continue;
        }
        if (tile !== "#" || covered?.has(c + 24 * r)) continue;
        g.fillStyle = "#080610";
        g.fillRect(x - 3, y + 4, 46, 42);
        g.fillStyle = "#544b46";
        g.fillRect(x, y, 40, 40);
        if (!crown(g, map, x, y, true)) {
          g.fillStyle = map.climate.accent;
          g.fillRect(x + 1, y, 38, 13);
        }
      }
    ring(g, map.circle, map.circle.r, "#f0ba6599", 5, 1, "#ddb66612");
    ring(g, map.circle, map.circle.r - 11, "#f0ba6573", 3);
    terrain(g, map, 0, true, 0, []);
    function lane(path, ink, w) {
      g.beginPath();
      for (const p of path) g.lineTo(p.x, p.y);
      g.strokeStyle = "#000a";
      g.lineWidth = w + 5;
      g.stroke();
      g.lineWidth = w;
      g.strokeStyle = ink;
      g.stroke();
      g.setLineDash([5, 14]);
      g.lineWidth = 3;
      g.strokeStyle = "#fff9dfdf";
      g.stroke();
      g.setLineDash([]);
    }
    g.lineCap = "round";
    g.lineJoin = "round";
    for (const d of forecast.busy) {
      if (d.total > (d.types.thief || 0) + (d.types.wraith || 0))
        lane((approaches || map.approaches())[d.side], "#ea5748df", d.total > 25 ? 10 : 6);
      else if (d.types.wraith) lane([d, map.circle], "#9fd8ff", 6);
      ring(g, d, d.boss ? 37 : 25, "#ffab81", 5, 1, "#bd2b0d");
    }
    for (const p of map.seats) {
      color(g, p.x, p.y, 44, "#00dfff99", "#003aff00");
      g.save();
      g.translate(p.x, p.y);
      g.rotate(tau / 8);
      g.fillStyle = "#143651";
      g.fillRect(-14, -14, 28, 28);
      g.strokeStyle = "#8eebff";
      g.lineWidth = 5;
      g.strokeRect(-14, -14, 28, 28);
      g.restore();
    }
    const w = forecast.watch;
    if (w) lane(w.path, "#ffbd3d", 10);
    for (const [i, p] of map.fires.entries()) {
      if (!s.lights[i]) {
        ring(g, p, 13, "#9c9085", 3, 1, "#040310");
        continue;
      }
      color(g, p.x, p.y, 68, "#ff990ad6", "#e14b0700");
      ring(g, p, 14, "#ffb817", 5, 1, "#fff6b7");
      if (i === w?.id) ring(g, p, 36, "#ffde75", 6);
    }
    layer?.(g, actors);
    // Only the enlarged inspector has room for compass marks. Keep
    // their names aligned with the timeline, even when a gate is quiet.
    if (canvas.width >= W) {
      g.font = "700 27px Source, system-ui";
      g.textBaseline = "middle";
      g.textAlign = "center";
      for (const d of forecast.busy) {
        const x = Math.max(23, Math.min(W - 23, d.x)),
          y = Math.max(23, Math.min(H - 23, d.y));
        ring(g, { x, y }, 20, "#ffd395", 2, 1, "#260905f0");
        g.fillStyle = "#ffeabc";
        g.fillText(d.abbr, x, y);
      }
    }

    g.restore();
  }
  return {
    prepare,
    plate,
    frieze,
    mist,
    crown,
    animation,
    binding,
    advice,
    survey,
    release() {
      previews.clear();
    },
  };
};
