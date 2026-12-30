// Foxglove Crossing — a local game made from Nanoodle's three Atelier nodes.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const stage = $("stage"), petals = $("petals"), ink = petals.getContext("2d");
  const status = $("play").querySelector("span");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const touch = matchMedia("(pointer: coarse), (max-width: 600px)");
  const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
  const mix = (a, b, t) => a + (b - a) * t;
  const angle = Math.PI / 180;
  const ease = t => t * t * (3 - t * 2);
  const drawSoon = () => new Promise(resolve => requestAnimationFrame(resolve));

  const types = { hare: "creaturebreeder", fox: "creaturebreeder", child: "creaturebreeder",
    portal: "spellforge", island: "livingworlds" };
  // A workshop link can supply settings only. Always regenerate both parents.
  // In particular, a URL cannot supply art, parent DNA or a second design plan.
  function readKit(E, encoded) {
    if (typeof encoded !== "string" || encoded.length > 16384 || !/^[\w-]+={0,2}$/.test(encoded)) {
      throw Error("Invalid remix");
    }
    const text = atob(encoded.replaceAll("-", "+").replaceAll("_", "/"));
    const bytes = Uint8Array.from(text, c => c.charCodeAt(0));
    const input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const object = value => value && typeof value === "object" && !Array.isArray(value);
    const read = (name, type) => {
      if (!object(input) || !object(input[name])) throw Error("Missing recipe");
      const fields = {};
      for (const key of Object.keys(E.designSettings(type))) {
        if (Object.hasOwn(input[name], key)) fields[key] = input[name][key];
      }
      if (!Object.keys(fields).length) throw Error("Empty recipe");
      // The plan path enforces numeric JSON values and the exact option lists.
      return E.designSettings(type, { plan: JSON.stringify(fields) });
    };
    return Object.fromEntries(Object.keys(types).map(id => [id, read(id, types[id])]));
  }

  // Use exactly the generators, parents, model builder and sprite painter behind
  // the local examples. The recorded Art Director edits never need an API key.
  function grow(E, recipe) {
    const breed = (fields, parents) => E.generateCreature({
      ...E.designSettings("creaturebreeder", fields), ...parents,
    }).dna;
    const child = breed(recipe.child, {
      parentA: JSON.stringify(breed(recipe.hare)),
      parentB: JSON.stringify(breed(recipe.fox)),
    });
    E.stageKit();
    const kit = window.kit3d;
    const fox = kit.model(E.buildCreature(kit, child));
    const world = E.generateWorld(E.designSettings("livingworlds", recipe.island));
    const island = kit.model(world.model);
    const magic = E.designSettings("spellforge", recipe.portal);
    const spell = E.generateSpell(magic);
    const frames = [];
    function portal(time) {
      const index = Math.floor((time % magic.duration) * magic.frames / magic.duration);
      if (!frames[index]) {
        const c = document.createElement("canvas");
        c.width = c.height = 384;
        E.drawSpell(c.getContext("2d", { willReadFrequently: true }), index / magic.frames, spell);
        frames[index] = c;
      }
      return frames[index];
    }
    // A remixed fireball or frost cast still needs a recognisable gate.
    // Draw its frame separately so the original Spell Forge pixels stay intact.
    let rim;
    if (magic.spell !== "portal" || magic.intensity < 15 ||
        (magic.blendWith !== "portal" && magic.blend > 50)) {
      rim = document.createElement("canvas");
      rim.width = rim.height = 256;
      const ctx = rim.getContext("2d");
      ctx.shadowColor = "#0b9fa9";
      ctx.shadowBlur = 12;
      ctx.strokeStyle = "#91fff1";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(128, 128, 96, 0, 2 * Math.PI);
      ctx.stroke();
    }
    return { kit, fox, island, portal, rim, map: foxgloveTrails(world.map, island) };
  }

  function game({ kit, fox, island, portal, rim, map, fallback }) {
    const view = kit.view(8, 8);
    stage.append(view.canvas);
    const clipLength = fox.clips.find(c => c.name === "Jump").seconds;
    const pressed = new Set();
    const hero = {}, camera = {}, shots = [];
    const { at, distance, gates, height, step } = map;
    const keyDir = { ArrowRight: [1, 0], KeyD: [1, 0], ArrowLeft: [-1, 0], KeyA: [-1, 0],
      ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1] };
    const jumpDuration = .72, reach = .5;
    const scale = Math.min(.67 / fox.size[1], .84 / fox.size[0], .84 / fox.size[2]);
    // In the Run clip LeftFoot starts planted. Match ground travel to that
    // paw's initial backwards velocity, including the size of this offspring.
    const run = fox.clips.find(c => c.name === "Run");
    const foot = run.tracks.find(t => t.path === "translation" && fox.nodes[t.node].name === "LeftFoot");
    const strideSpeed = scale * (foot.values[2] - foot.values[5]) / (foot.times[1] - foot.times[0]);
    const speed = clamp(strideSpeed * 2.7, .94, 1.2);
    let scene, width, tall, ratio, portrait, now = 0, previous = 0;
    let quality = 0, pressure = 0;
    let count, elapsed, end, collection, path, gatePosition, hintTime, lastHint;
    let clip = "Idle", motion = 0, from, blend = 1;
    const goal = () => gates[count];
    const close = () => goal() && distance(hero, goal()) <= reach;

    function menu(name) {
      pressed.clear();
      scene = document.body.dataset.scene = name;
      $("welcome").hidden = name !== "title";
      $("hud").hidden = name !== "play";
      $("rest").hidden = name !== "pause";
      $("finish").hidden = name !== "finish";
      if (name === "pause") $("resume").focus({ preventScroll: true });
      if (name === "finish") $("replay").focus({ preventScroll: true });
      if (name === "play") document.activeElement?.blur();
    }

    function score() {
      $("count").textContent = count + " / 3 gates";
      $("score").querySelectorAll("svg").forEach((flower, i) => {
        flower.classList.toggle("collected", i < count);
      });
    }

    function begin() {
      Object.assign(hero, { x: map.start.x, z: map.start.z, yaw: 35, jump: 0 });
      path = [];
      clip = "Idle";
      motion = 0;
      from = undefined;
      shots.length = elapsed = count = 0;
      end = collection = -4;
      hintTime = 6;
      lastHint = "";
      camera.playing = false;
      score();
      menu("play");
    }

    function walkTo(tile) {
      path = map.path(hero, map.routes(tile));
      if (!path.length) path.push(tile);
    }

    // Stop on the near side of the gate so jumping actually carries Apricot
    // through the ring. Keyboard players can choose their own launch point.
    function approach() {
      if (!goal()) return;
      const g = goal();
      const launch = at(g.x, g.z + step);
      if (launch && g.routes.has(launch) && launch.shade < .55) {
        walkTo(launch);
      } else {
        path = map.path(hero, g.routes);
        if (path.length > 1) path.pop();
      }
    }

    function jump() {
      if (scene !== "play" || hero.jump || !goal()) return;
      hero.jump = .001;
      if (close()) walkTo(at(goal().x, goal().z));
    }

    function collect() {
      const { x, y, z } = goal();
      shots.push({ x, y, z, when: now });
      path = [];
      collection = now;
      count++;
      score();
      hintTime = elapsed + 3.4;
      if (!goal()) {
        end = elapsed;
        $("result").textContent = "Three gates in " + end.toFixed(1) + " seconds.";
      }
    }

    function steer(dt) {
      let dx = 0, dz = 0;
      const { x, z } = hero;
      const pursue = path.length && hero.jump && close();
      if (!pursue) {
        for (const code of pressed) {
          dx += keyDir[code][0];
          dz += keyDir[code][1];
        }
      }
      if (dx || dz) {
        path = [];
        // Guide a horizontal approach onto the narrow bridge between its rails.
        const mouth = dx < 0 ? map.east : map.west;
        const offset = map.start.z - z;
        if (mouth !== null && !dz && Math.abs(x - mouth) < .48 && Math.abs(offset) < .49) dz = offset * 9;
      } else if (path.length) {
        while (path.length && distance(path[0], hero) < .012) path.shift();
        if (path.length) {
          dx = path[0].x - x;
          dz = path[0].z - z;
        }
      }
      const size = Math.hypot(dx, dz);
      if (!size) return 0;
      const d = Math.min(speed * dt, size) / size;
      const xx = x + dx * d, zz = z + dz * d;
      const passX = at(xx, z), passZ = at(x, zz);
      if (passX && passZ && at(xx, zz)) {
        hero.x = xx;
        hero.z = zz;
      } else if (pressed.size && ((!passX && !dz) || (!passZ && !dx))) {
        // Ease around a single blocked corner. Both the sideways tile and
        // the next one must be open, so this never skips a rail or a river.
        const toward = (dx ? goal().z - z : goal().x - x) < 0 ? -1 : 1;
        for (const side of [toward, -toward]) {
          const sx = dz ? side : 0, sz = dx ? side : 0;
          if (at(x + sx * step, z + sz * step) && at(xx + sx * step, zz + sz * step)) {
            hero.x += sx * speed * dt;
            hero.z += sz * speed * dt;
            break;
          }
        }
      } else if (passX && (!passZ || Math.abs(dx) >= Math.abs(dz))) {
        hero.x = xx;
      } else if (passZ) hero.z = zz;
      const moved = Math.hypot(hero.x - x, hero.z - z);
      if (moved > 1e-6 && !pursue) {
        const turn = Math.atan2(hero.x - x, hero.z - z) / angle;
        hero.yaw += ((turn - hero.yaw + 540) % 360 - 180) * (1 - Math.exp(-23 * dt));
        hero.yaw = (hero.yaw + 360) % 360;
      }
      return moved;
    }

    function animate(next, dt, moved) {
      if (next !== clip) {
        from = { clip, time: motion };
        blend = motion = 0;
        clip = next;
      }
      blend = Math.min(1, blend + dt * 10);
      if (clip === "Run") motion += moved / strideSpeed;
      else if (clip === "Jump") motion = clipLength * hero.jump / jumpDuration;
      else motion += dt;
    }

    function advance(dt) {
      now += dt;
      if (scene !== "play") return;
      elapsed += dt;
      const moved = goal() ? steer(dt) : 0;
      if (!moved && !hero.jump && close()) {
        const face = ((10 - hero.yaw + 540) % 360) - 180;
        hero.yaw = (hero.yaw + face * (1 - Math.exp(-11 * dt)) + 360) % 360;
      }
      if (hero.jump) {
        hero.jump += dt;
        const phase = hero.jump / jumpDuration;
        if (phase >= .42 && phase < .74 && close() && now - collection > jumpDuration) collect();
        if (phase >= 1) hero.jump = 0;
      }
      animate(hero.jump ? "Jump" : !goal() ? "Cast" : moved ? "Run" : "Idle", dt, moved);
      if (!goal() && elapsed - end > 1.15) menu("finish");
    }

    function tap(event) {
      if (scene !== "play" || !goal() || event.button !== 0) return;
      const px = event.clientX, py = event.clientY;
      if (gatePosition && Math.hypot(gatePosition[0] - px, gatePosition[1] - py) < Math.max(36, .13 * tall)) {
        approach();
        return;
      }
      let best, nearest = Infinity;
      for (const tile of map.ground) {
        const [x, y] = project(tile.x, tile.y, tile.z);
        const d = Math.hypot(px - x, py - y);
        if (d < nearest) { nearest = d; best = tile; }
      }
      if (best) walkTo(best);
    }

    function bind() {
      $("play").onclick = $("restart").onclick = $("replay").onclick = begin;
      $("resume").onclick = () => menu("play");
      $("pause").onclick = () => menu("pause");
      $("jump").onclick = jump;
      $("guide").onclick = approach;
      stage.addEventListener("pointerdown", tap);
      document.addEventListener("keydown", e => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.code === "Escape" || e.code === "KeyP") {
          if (!e.repeat && (scene === "pause" || scene === "play")) menu(scene === "play" ? "pause" : "play");
          return;
        }
        if (e.code === "Enter" && scene === "title") { e.preventDefault(); begin(); }
        if (scene !== "play") return;
        if (keyDir[e.code]) { e.preventDefault(); pressed.add(e.code); }
        if (e.code === "Space" && e.target.tagName !== "BUTTON") {
          e.preventDefault();
          if (!e.repeat) jump();
        }
      });
      document.addEventListener("keyup", e => pressed.delete(e.code));
      window.addEventListener("blur", () => pressed.clear());
      document.addEventListener("visibilitychange", () => {
        if (document.hidden && scene === "play") menu("pause");
        previous = 0;
      });
      window.addEventListener("resize", resize);
      reduce.addEventListener("change", () => { previous = 0; });
    }

    function resize() {
      width = Math.max(1, stage.clientWidth);
      tall = Math.max(1, stage.clientHeight);
      portrait = width <= tall;
      ratio = Math.min(devicePixelRatio, 2, Math.sqrt(1800000 / (width * tall))) * [1, .8, .62][quality];
      for (const c of [view.canvas, petals]) {
        c.width = Math.max(1, Math.round(width * ratio));
        c.height = Math.max(1, Math.round(tall * ratio));
      }
      ink.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (scene === "pause" || (scene && scene !== "play" && reduce.matches)) frame(0);
    }
    function project(x, y, z) {
      const p = view.project([x, y, z]);
      return [p[0] / ratio, p[1] / ratio];
    }

    // The opening portrait looks across the river. During play the camera
    // faces north so keys and pointer destinations stay aligned with the map.
    function frame(dt) {
      const aspect = width / tall, title = scene === "title", win = scene === "finish";
      const { x, z } = title ? map.title : hero;
      const y = height(x, z), left = portrait ? 0 : .2;
      let yaw = 0, tilt = 54, h = portrait ? Math.max(4.5, 2.45 / aspect) : 4.22, lens = 6;
      let aimX = x, aimY = y + .09, aimZ = z, side = 0;
      if (title) {
        yaw = 15 + (reduce.matches ? 0 : Math.sin(now * .48) * 3);
        tilt = 17;
        h = portrait ? Math.max(1.52, .98 / aspect) : 1.08;
        lens = portrait ? 2.12 : 1.7;
        side = -h * aspect * left;
        aimY = y + .285 - (portrait ? .21 * h : 0);
      } else if (win) {
        yaw = -17;
        tilt = 32;
        h = portrait ? Math.max(21, 16.3 / aspect) : Math.max(9, 24 / aspect);
        lens = 19;
        side = -h * aspect * left;
        aimX = aimZ = 0;
        aimY = 1.4 - (portrait ? .25 * h : 0);
      } else {
        if (goal()) {
          aimX += clamp((goal().x - x) * .41, -.19 * aspect * h, .19 * aspect * h);
          aimZ += clamp((goal().z - z) * .25, -.5, .5);
        }
        const follow = reduce.matches ? 1 : 1 - Math.exp(-7 * dt);
        if (!reduce.matches) tilt += Math.max(0, at(x, z).shade - .25) * 17;
        for (const [key, v] of [["x", aimX], ["y", aimY], ["z", aimZ], ["tilt", tilt]]) {
          camera[key] = camera.playing ? mix(camera[key], v, follow) : v;
        }
        aimX = camera.x; aimY = camera.y; aimZ = camera.z; tilt = camera.tilt;
      }
      camera.playing = !win && !title;
      const a = yaw * angle, b = tilt * angle;
      const look = [aimX + side * Math.cos(a), aimY, aimZ - side * Math.sin(a)];
      const eye = [look[0] + lens * Math.sin(a) * Math.cos(b), look[1] + lens * Math.sin(b),
        look[2] + lens * Math.cos(a) * Math.cos(b)];
      const screens = [];
      if (title || (!win && goal())) {
        const g = title ? { x: x - Math.sin(a) * .45, z: z - Math.cos(a) * .45, y: y - .14 } : goal();
        const size = title ? 1.35 : 1.32;
        const alpha = title ? .95 : Math.min(.997, (now - collection) * 3);
        screens.push({ at: title ? [g.x, g.y + .425, g.z] : [g.x, g.y + .50, g.z - .20],
          size: [size, size], turn: [title ? -tilt : -22, yaw, 0],
          picture: portal(reduce.matches ? .5 : now), alpha });
        if (rim && !title) screens.push({ ...screens[0], picture: rim });
      }
      const phase = title ? 0 : hero.jump / jumpDuration;
      const lift = .17 * Math.max(0, 1 - ((phase - .5) / .3) ** 2);
      const actor = {
        model: fox, at: [x, y + .01 + lift, z], scale, turn: title ? -11 : hero.yaw,
        ...(title ? { clip: "Idle", time: reduce.matches ? 0 : now } : { clip, time: motion, from, blend }),
      };
      view.draw({
        eye, look, fov: 2 * Math.atan(h / (2 * lens)) / angle,
        flat: win && portrait ? h : undefined, near: title ? lens - (portrait ? .84 : .58) : .05, far: 80,
        sun: { from: [4, 6, 4], color: "#fff0d7", power: 1.64 },
        light: ["#c0c7e1", "#a67c78"], shadowSize: win ? 8.5 : 5, shadows: quality < 2,
        fog: win ? null : { color: "#ffcebc", near: lens + .22, far: lens + (title ? 5.5 : 10) },
        things: [{ model: island, clip: "Breeze", time: reduce.matches ? 0 : now }, actor], screens,
      });
      gatePosition = !title && screens.length ? project(...screens[0].at) : null;
      ink.clearRect(0, 0, width, tall);
      if (!title && !win && goal()) {
        gateLight();
        trail();
        headsUp();
      }
      if (!win && !goal()) { $("guide").hidden = true; $("hint").textContent = ""; }
      flourish(win);
    }

    function headsUp() {
      const [x, y] = gatePosition, ready = close();
      const arrow = $("guide"), pad = 42;
      const off = x < pad || x > width - pad || y < pad || y > tall - pad;
      arrow.hidden = !off;
      if (off) {
        arrow.style.left = clamp(x, pad, width - pad) - 24 + "px";
        arrow.style.top = clamp(y, 97, tall - 118) - 24 + "px";
        arrow.firstElementChild.style.transform = "rotate(" + Math.atan2(x - width / 2, tall / 2 - y) + "rad)";
      }
      $("jump").classList.toggle("ready", ready);
      const hint = ready ? (touch.matches ? "Tap Jump!" : "Jump through the gate!")
        : elapsed >= hintTime ? ""
        : count === 0 ? (touch.matches ? off ? "Tap the arrow or path" : "Tap to move" : "WASD, arrows or click to move")
        : count === 1 ? "Follow the sparks" : map.west !== null && goal().x < map.west ? "Cross the bridge!" : "One gate left!";
      if (hint !== lastHint) $("hint").textContent = lastHint = hint;
    }

    function glint(x, y, size, color, alpha = 1) {
      ink.globalAlpha = alpha;
      ink.fillStyle = color;
      ink.beginPath();
      ink.moveTo(x, y - size * 1.38);
      ink.quadraticCurveTo(x + size * .13, y - size * .08, x + size, y);
      ink.quadraticCurveTo(x + size * .13, y + size * .08, x, y + size * 1.38);
      ink.quadraticCurveTo(x - size * .13, y + size * .08, x - size, y);
      ink.quadraticCurveTo(x - size * .13, y - size * .08, x, y - size * 1.38);
      ink.fill();
    }

    function gateLight() {
      const [x, y] = gatePosition;
      const g = goal();
      const r = project(g.x + .6, g.y + .50, g.z - .20)[0] - x;
      if (x < -r || x > width + r) return;
      const pulse = reduce.matches ? 0 : now;
      ink.save();
      const aura = ink.createRadialGradient(x, y, 0, x, y, r * 1.32);
      aura.addColorStop(0, "#52e5ff00");
      aura.addColorStop(.58, "#41fffc22");
      aura.addColorStop(1, "#53dfff00");
      ink.fillStyle = aura;
      ink.fillRect(x - r * 1.4, y - r * 1.4, r * 2.8, r * 2.8);
      if (!reduce.matches) {
        for (let i = 0; i < 12; i++) {
          const a = i * 2.4 - pulse * .52;
          const radius = r * (.76 + .16 * Math.cos(i + pulse * 2));
          glint(x + radius * Math.cos(a), y + radius * Math.sin(a),
            2.4 + 1.8 * Math.sin(pulse * 2 + i), "#ddfff9", .86);
        }
      }
      ink.restore();
    }

    function trail() {
      const t = reduce.matches ? 0 : now;
      const route = map.path(hero, goal().routes);
      ink.save();
      ink.shadowColor = "#605342";
      ink.shadowBlur = 3;
      for (let i = 1; i < route.length - 1; i++) {
        const { x, y, z } = route[i];
        const pulse = Math.sin(i * 1.04 - t * 5);
        const [px, py] = project(x, y + .09 + .024 * pulse, z);
        glint(px, py, clamp(tall / 115, 4, 9) + 2 * pulse, "#fff4ab");
        glint(px, py, 2.3, "white");
      }
      if (path.length) {
        const { x, y, z } = path[path.length - 1];
        const [px, py] = project(x, y + .02, z);
        ink.strokeStyle = "#fffde3";
        ink.lineWidth = 2;
        ink.beginPath();
        ink.ellipse(px, py, 13, 10, 0, 0, Math.PI * 2);
        ink.stroke();
      }
      ink.restore();
    }

    function flourish(win) {
      if (reduce.matches) return;
      ink.save();
      const n = win ? 88 : scene === "title" ? 45 : 13;
      for (let i = 0; i < n; i++) {
        const life = (i * .271 + now * (.035 + (i % 7) * .008)) % 1;
        const phase = i * 3.78 + now;
        const x = width * ((i * .618 + life * .23) % 1) + Math.cos(phase) * 17;
        const y = (tall + 30) * life - 15;
        const size = (i % 5 + 2) * (scene === "title" ? 1.32 : .93);
        ink.save();
        ink.globalAlpha = .48 + .25 * Math.sin(phase);
        ink.translate(x, y);
        ink.rotate(phase);
        ink.scale(size, size * (.54 + .28 * Math.sin(phase * 2)));
        ink.fillStyle = i % 3 ? "#ffafbf" : "#ffe2da";
        ink.beginPath();
        ink.moveTo(-1, 0);
        ink.quadraticCurveTo(0, -1.7, 1.05, -.45);
        ink.lineTo(.77, 0);
        ink.lineTo(1.05, .45);
        ink.quadraticCurveTo(0, 1.7, -1, 0);
        ink.fill();
        ink.restore();
      }
      while (shots.length && now - shots[0].when > .88) shots.shift();
      for (const shot of shots) {
        const life = (now - shot.when) / .88;
        const [x, y] = project(shot.x, shot.y + .5, shot.z - .2);
        for (let i = 0; i < 30; i++) {
          const d = 28 + (1 - (1 - life) ** 3) * (tall * .09 + i % 5 * 18);
          const a = i * 2.4 + life * .63;
          glint(x + Math.sin(a) * d, y + Math.cos(a) * d + life * life * 70,
            (1 - life) * (4 + i % 6), i % 2 ? "#ffeb8b" : "#78fff7", 1 - life * life);
        }
      }
      ink.restore();
    }

    function render(ms) {
      const delta = previous ? Math.max(0, (ms - previous) / 1000) : 0;
      const dt = Math.min(.24, delta);
      if (scene !== "pause" && !document.hidden && (!reduce.matches || scene === "play" || !previous)) {
        // Prefer responsive movement on slower devices. Recover the original
        // resolution when there has been a sustained spell of fast frames.
        pressure = clamp(pressure + (delta > .15 ? 5 : delta > .055 ? 1 : delta < .023 ? -.25 : -.05), -20, 20);
        if ((pressure >= 20 && quality < 2) || (pressure <= -20 && quality > 0)) {
          quality += Math.sign(pressure);
          pressure = 0;
          resize();
        }
        for (let t = dt; t > 0; t -= 1 / 90) advance(Math.min(1 / 90, t));
        frame(dt);
      }
      previous = ms;
      requestAnimationFrame(render);
    }
    resize();
    menu("title");
    frame(0);
    bind();
    status.textContent = fallback ? "Play original" : "Play";
    $("play").disabled = false;
    requestAnimationFrame(render);
  }

  async function boot() {
    try {
      await drawSoon();
      const E = window.NanoodleEngine;
      const original = JSON.parse($("recipes").textContent);
      const encoded = location.hash.startsWith("#kit=") ? location.hash.slice(5) : window.FOXGLOVE_KIT;
      let assets, recipe;
      if (encoded != null) {
        for (const link of document.querySelectorAll(".making")) {
          link.hidden = false;
          link.textContent = "Back to workshop";
        }
        try {
          recipe = readKit(E, encoded);
          assets = grow(E, recipe);
          const changed = Object.keys(types).some(id =>
            JSON.stringify(recipe[id]) !== JSON.stringify(E.designSettings(types[id], original[id])));
          document.body.dataset.recipe = changed ? "remix" : "original";
          if (changed) $("goal").replaceChildren("Your workshop remix is ready.", document.createElement("br"),
            "Leap through three magic gates.");
        } catch {
          document.body.dataset.recipe = "fallback";
          $("goal").replaceChildren(recipe ? "No route fits that island." : "That remix link is invalid.",
            document.createElement("br"), "The original island is ready to play.");
        }
      } else {
        document.body.dataset.recipe = "original";
      }
      game(assets || { ...grow(E, original), fallback: encoded != null });
    } catch (error) {
      console.error("Foxglove Crossing", error);
      document.body.dataset.scene = "error";
      $("goal").textContent = "The island could not open. Use a browser with WebGL 2 and try again.";
      status.textContent = "Try again";
      $("play").disabled = false;
      $("play").onclick = () => location.reload();
    }
  }
  boot();
})();
