// The motion steps share this preflight in the editor, player and saved app.
import { readPlan, resolvePlan, readLayout, poseAt, frameAt, directorPlan, readTransitionPlan } from "./plan.mjs";
import { drawSea, drawJelly } from "./sea.mjs";
import { readParticles, makeParticles } from "./particles.mjs";
import { checkDirection, directMotion } from "./director.mjs";
import { makeInk } from "./ink.mjs";
import { makeMorph } from "./morph.mjs";
export { directMotion };

function movie(fields) {
  const shape = fields.aspect || "16:9", seconds = Number(fields.duration === "" ? 5 : fields.duration ?? 5);
  if (!["16:9", "9:16", "1:1"].includes(shape)) throw new Error("Choose a landscape, portrait or square frame.");
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 30) throw new Error("Set the animation length from 1 to 30 seconds.");
  const [width, height] = shape === "1:1" ? [960, 960] : shape === "9:16" ? [720, 1280] : [1280, 720];
  if (!["auto", "sea", "solid"].includes(fields.backdrop || "auto")) throw new Error("Choose Auto, Sea or Solid for the background.");
  if (fields.color && !/^#[0-9a-f]{6}$/i.test(fields.color)) throw new Error("Choose a six-digit background color.");
  return { width, height, seconds: Math.round(seconds * 24) / 24, fps: 24 };
}

const unknown = Symbol("not known before the run");
function incoming(graph, id, port) {
  return graph.links?.find((l) => l.to?.node === id && (!port || l.to.port === port))?.from;
}

// A generated value is checked when it arrives. Never use the old typed value underneath its wire.
function known(graph, n, port) {
  const wire = incoming(graph, n.id, port);
  if (!wire) return n.fields?.[port] ?? "";
  const from = graph.nodes.find((m) => m.id === wire.node), f = from?.fields || {};
  if (!from || incoming(graph, from.id)) return unknown;
  if (from.type === "text") return f.text ?? "";
  if (from.type !== "choice") return unknown;
  const choices = String(f.options ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
  return choices.includes(f.selected) ? f.selected : choices[0] ?? "";
}

function isTransition(type) {
  return type === "transitionimage" || type === "particlemorph" || type === "inktransition";
}

// The two original step IDs are also the renderer and Motion director IDs.
// Old graphs keep their effect even if they saved an unrelated effect field.
export function transitionEffect(type, value) {
  if (type !== "transitionimage") return type;
  if (value == null || value === "") return "particlemorph";
  if (value === "particlemorph" || value === "inktransition") return value;
  throw new Error("Choose Particle morph or Ink transition.");
}

// Saved workflows can connect controls in addition to the effect, word and plan.
// The live preview passes these in inp. During a run the host applies them to fields.
const transitionControls = new Set("mode scatter morphFit direction detail fit backdrop color playback duration aspect hold seed".split(" "));
function transitionSpec(node, inp) {
  const fields = { ...node.fields }, type = transitionEffect(node.type, inp.effect ?? fields.effect);
  for (const key of transitionControls) if (inp[key] != null) fields[key] = inp[key];
  const plan = readTransitionPlan(type, inp.plan ?? fields.plan, fields);
  const { aspect, color } = fields;
  const size = movie({ aspect, color, duration:plan.duration });
  // Remember which slots were connected, including the case where just
  // the second picture is provided. The encoder hashes the pictures in order.
  const recipe = { type, ...plan, start:!!inp.image, end:!!inp.image2 };
  if (type === "inktransition") {
    recipe.fit = fields.fit || "cover";
    if (!["cover", "contain"].includes(recipe.fit)) throw new Error("Choose Fill frame or Fit picture.");
    recipe.color = color || "#0a1320";
  } else {
    recipe.mode = fields.mode || "morph";
    if (!["morph", "scatter", "gather"].includes(recipe.mode)) throw new Error("Choose Morph, Scatter or Gather.");
    if (recipe.mode !== "morph" && inp.image2) throw new Error("Only Morph uses an end image. Choose Morph or disconnect that picture.");
    if (inp.image2) {
      // Missing on existing compositions. Keep their intentional padding.
      recipe.fit = fields.morphFit || (node.type==="particlemorph" ? fields.fit : "") || "original";
      if (!["auto", "original"].includes(recipe.fit)) throw new Error("Choose Auto-fit both or Original.");
    }
    if (recipe.mode === "morph" && !inp.image2) {
      const word = inp.word ?? fields.word ?? "";
      if (typeof word !== "string" || word.length > 256 || [...word.trim()].length > 64 || /[\r\n]/.test(word.trim()))
        throw new Error("Use one line of up to 64 characters for the end word.");
      recipe.word = word.trim() || "BLOOM";
    }
    if (fields.backdrop === "solid") recipe.color = color || "#101522";
    else if (fields.backdrop && fields.backdrop !== "night") throw new Error("Choose Night sky or Solid.");
  }
  return { size, recipe };
}

// One-way exports show the exact destination on the last encoded frame.
// Loops return to the start without repeating frame zero at the seam.
export function transitionProgress(phase, frames, { playback, hold }) {
  const at = phase * frames, turn = Math.round(frames / 2);
  const leg = playback === "once" ? at / (frames - 1)
    : at <= turn ? at / turn : (frames - at) / (frames - turn);
  return Math.max(0, Math.min(1, (leg - hold/100) / (1 - hold/50)));
}

function transitionPainter({ width, height, seconds, fps }, recipe, start, end) {
  const ink = recipe.type === "inktransition";
  const draw = (ink ? makeInk : makeMorph)(width, height, { ...recipe, start, end });
  const frames = Math.round(seconds * fps);
  return (ctx, phase) => {
    const p = transitionProgress(phase, frames, recipe);
    draw(ctx, ink ? p*p*(3 - 2*p) : p);
  };
}

// Match directorPlan's default for older workflows. An explicit null is invalid at run time.
function directorTarget(node) {
  const { target = "animate2d" } = node.fields || {};
  return target;
}

export async function blocked(graph, ids, { loadMedia, loadPatchling, leftEmpty }) {
  // An optional source left blank doesn't replace the receiving card's own setting.
  const node = new Map(graph.nodes.map((n) => [n.id, n]));
  if (leftEmpty) {
    // An imported graph may fill the blank Text card itself from another wire.
    const fed = new Set((graph.links || []).filter(l => l.to.port !== "runIf").map(l => l.to.node));
    graph = { ...graph, links: (graph.links || []).filter(l => fed.has(l.from.node) || !leftEmpty(node.get(l.from.node))) };
  }
  for (const n of graph.nodes) {
    if (!ids.has(n.id) || !(isTransition(n.type) || ["motiondirector", "animate2d", "particles"].includes(n.type))) continue;
    try {
      const value = (port) => known(graph, n, port), raw = value("plan");
      const selected = n.type === "transitionimage" ? value("effect") : null;
      const target = n.type === "motiondirector" ? directorTarget(n)
        : selected === unknown ? unknown : transitionEffect(n.type, selected);
      for (const { from, to } of graph.links || []) {
        if (to.node !== n.id || !ids.has(from.node)) continue;
        const source = node.get(from.node);
        if (source?.type !== "motiondirector") continue;
        if (["word", "effect", "layout", "clip"].includes(to.port))
          throw new Error("Connect Motion director to Motion plan.");
        if (to.port === "plan" && target !== unknown && directorTarget(source) !== target)
          throw new Error("Choose the matching animation in Motion director before running.");
      }
      if (n.type === "motiondirector") {
        directorPlan(target, raw === unknown ? undefined : raw);
        const prompt = value("prompt"), model = value("model");
        checkDirection(prompt === unknown ? undefined : prompt, model === unknown ? undefined : model);
        await loadPatchling();
        continue;
      }
      if (isTransition(n.type)) {
        const word = value("word"), fields = { ...n.fields };
        for (const { from, to } of graph.links || []) {
          if (to.node !== n.id || !transitionControls.has(to.port)) continue;
          const setting = value(to.port);
          if (setting !== unknown) fields[to.port] = setting;
          else {
            // Do not reject a stale value under a generated wire. A director's
            // result is always object text, so a control that will read it can
            // be checked now. A plan can still replace individual controls.
            delete fields[to.port];
            if (ids.has(from.node) && node.get(from.node)?.type === "motiondirector" &&
                (raw !== unknown || /^(mode|aspect|color|fit|morphFit|backdrop)$/.test(to.port)))
              fields[to.port] = "{}";
          }
        }
        // A director supplies every motion setting. A stale value underneath
        // that wire cannot affect the movie. Other sources can be partial.
        const source = node.get(incoming(graph, n.id, "plan")?.node);
        // A generated effect may still choose either set of controls.
        const check = (type) => transitionSpec({ ...n, fields }, {
          effect:type,
          plan: raw !== unknown ? raw : source?.type === "motiondirector" ? readTransitionPlan(type) : "",
          word: word === unknown || value("mode") === unknown ? "" : word, image2: incoming(graph, n.id, "image2")
        });
        let spec;
        if (target !== unknown) spec = check(target);
        else {
          try { spec = check("particlemorph"); }
          catch { spec = check("inktransition"); }
        }
        const { size } = spec;
        const { media } = await loadMedia();
        await media.animationReady(size);
        continue;
      }
      const plan = n.type === "particles" || raw === unknown ? null : readPlan(raw, n.fields);
      // A director always replaces every control. Other generated plans
      // can be partial, so check the controls before buying a request.
      if (n.type === "animate2d" && raw === unknown && node.get(incoming(graph, n.id, "plan")?.node)?.type !== "motiondirector")
        readPlan("", n.fields);
      const effect = value("effect");
      // A generated choice may replace even a broken saved effect. Validate the
      // numeric settings now and check the actual choice again at render time.
      readParticles(n.fields || {}, effect === unknown ? "fireflies" : effect, n.type === "particles", plan?.effect ?? "fireflies");
      const size = movie(n.fields || {});
      if (n.type === "animate2d") {
        const image = incoming(graph, n.id, "image"), layout = value("layout"), clip = value("clip");
        const rows = incoming(graph, n.id, "layout");
        const source = image && node.get(image.node)?.type;
        const maker = source === "draw2d" ? "Draw 2D" : source === "spellforge" ? "Spell Forge" : "";
        if (rows && image?.node === rows.node && image.port === "image" && maker)
          throw new Error("Connect the sprite sheet output of " + maker + " to the cutout or sheet input.");
        if (layout !== unknown) {
          if (readLayout(layout, clip === unknown ? "" : clip) && !image)
            throw new Error("Connect a sprite sheet with its layout.");
          if (!String(layout).trim() && image?.port === "sheet" && maker)
            throw new Error("Connect the layout output from " + maker + " as well as the sprite sheet.");
        } else if (!image) throw new Error("Connect a sprite sheet with its layout.");
      }
      const { media } = await loadMedia();
      await media.animationReady(size);
    } catch (e) { return { id: n.id, message: e.message }; }
  }
  return null;
}

function paint(ctx, phase, time, scene) {
  const { plan, size, image, background, clip, sea, color, particles, overlay } = scene;
  const { width, height, seconds } = size;
  if (sea) drawSea(ctx, width, height, phase);
  else if (!particles || overlay) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, width, height);
    if (background) {
      const scale = Math.max(width / background.naturalWidth, height / background.naturalHeight);
      const w = scale * background.naturalWidth, h = scale * background.naturalHeight;
      ctx.drawImage(background, (width - w) / 2, (height - h) / 2, w, h);
    }
  }
  if (particles) {
    // Build the scene only on the first frame of a cache miss.
    scene.draw ??= makeParticles(width, height, particles, overlay);
    scene.draw(ctx, phase);
  }
  if (!plan) return;
  const extent = Math.min(width, height) * plan.size / 100;
  for (let i = plan.trail; i >= 0; i--) {
    const age = i / 24, at = phase - age / seconds, { x, y, tilt } = poseAt(plan, at);
    if (clip && !clip.loop && age > time) continue;
    ctx.save();
    ctx.globalAlpha = i ? .32 * (1 - i / (plan.trail + 1)) : 1;
    ctx.translate(width * x / 100, height * y / 100);
    ctx.rotate(tilt * Math.PI / 180);
    if (image) {
      const w = clip ? clip.w : image.naturalWidth, h = clip ? clip.h : image.naturalHeight;
      const scale = extent / Math.max(w, h);
      const frame = clip ? frameAt(clip, time - age < 0 ? time - age + seconds : time - age) : 0;
      ctx.drawImage(image, w * frame, h * (clip?.row || 0), w, h, -w * scale / 2, -h * scale / 2, w * scale, h * scale);
    } else {
      const pulse = at * Math.max(1, Math.round(seconds * .65));
      drawJelly(ctx, extent, pulse - Math.floor(pulse));
    }
    ctx.restore();
  }
}

// Use the movie's timing, crop and painter at card resolution. Each play
// gets a fresh painter so an idle preview needn't retain the scene buffers.
function previewSize(size) {
  const height = size.width < size.height ? 320 : 324;
  return { ...size, width:Math.round(height * size.width / size.height), height };
}

export function transitionPreview(n, inp = {}) {
  const spec = transitionSpec(n, inp), size = previewSize(spec.size);
  const frames = Math.round(size.seconds * size.fps);
  // Show the actual destination, including a loop's turn on an odd frame count.
  const endPhase = spec.recipe.mode === "morph"
    ? (spec.recipe.playback === "once" ? frames-1 : Math.round(frames/2)) / frames : null;
  return { size, endPhase, build:() => transitionPainter(size, spec.recipe, inp.image, inp.image2) };
}

// Show the first frame until asked. One pass at the movie's own timing,
// without running the graph, downloading a model or encoding a video.
export function particlePlayback(button, { size, build, endPhase }, t) {
  const canvas = button.querySelector("canvas"), frames = Math.round(size.fps * size.seconds);
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext("2d");
  let draw, tick;
  function playing(on){
    button.toggleAttribute("data-playing", on);
    button.title = on ? t("Stop preview") : t("Play preview");
    button.setAttribute("aria-label", button.title);
  }
  function stop(){
    cancelAnimationFrame(tick);
    draw(ctx, 0);
    draw = null;
    playing(false);
  }
  function toggle(){
    if(draw) return stop();
    draw = build();
    playing(true);
    const start = performance.now();
    let last = 0;
    function render(now){
      // Rewiring or changing the scene replaces the handler.
      if(!button.isConnected || button.onclick!==toggle) return;
      const frame = Math.max(0, Math.floor((now-start)*size.fps/1000));
      if(frame>=frames) return stop();
      if(frame!==last) draw(ctx, frame/frames);
      last = frame;
      tick = requestAnimationFrame(render);
    }
    tick = requestAnimationFrame(render);
  }
  const still = build();
  still(ctx, 0);
  button.toggleAttribute("data-pair", endPhase!=null);
  if(endPhase!=null){
    let end = button.querySelector("[data-morph-end]");
    if(!end){
      end = document.createElement("canvas");
      end.dataset.morphEnd = "";
      end.setAttribute("aria-hidden", "true");
      const caption = name=>Object.assign(document.createElement("small"), { textContent:t(name) });
      canvas.after(end, caption("Start image"), caption("End image"));
    }
    end.width = size.width;
    end.height = size.height;
    still(end.getContext("2d"), endPhase);
  }
  playing(false);
  button.onclick = toggle;
}

export function particlePreview(fields, effect, background) {
  const size = previewSize(movie(fields));
  const particles = readParticles(fields, effect, true);
  return { size, build() {
    const scene = { size, particles, background, overlay: !!background, color: fields.color || "#101522" };
    return (ctx, phase) => paint(ctx, phase, phase * size.seconds, scene);
  } };
}

// The same settings, sprite validation and painter drive the card and the MP4.
function animationSpec(n, inp) {
  const fields = n.fields || {}, size = movie(fields), standalone = n.type === "particles";
  const plan = standalone ? null : readPlan(inp.plan ?? fields.plan, fields);
  const particles = readParticles(fields, inp.effect, standalone, plan?.effect);
  const layout = standalone ? "" : inp.layout ?? fields.layout, name = standalone ? "" : inp.clip ?? fields.clip;
  const atlas = readLayout(layout, name);
  if (atlas && !inp.image) throw new Error("Connect a sprite sheet with its layout.");
  if (!standalone && inp.drawSheet && !atlas) throw new Error("Connect the layout output from " + (inp.drawSheet === "Spell Forge" ? "Spell Forge" : "Draw 2D") + " as well as the sprite sheet.");
  const base = standalone ? "auto" : fields.backdrop || "auto";
  return { size, standalone, layout, name, plan, particles, base, color: fields.color || "#101522" };
}

function animationRecipe({ layout, name, plan, particles, base, color }, image, background) {
  const clip = readLayout(layout, name, image);
  const sea = !background && (base === "sea" || (!image && !particles && base === "auto"));
  const overlay = !!background || base !== "auto";
  return { plan, clip, sea, particles, overlay, color, image: !!image, background: !!background };
}

export function animatePreview(n, inp = {}) {
  const spec = animationSpec(n, inp), size = previewSize(spec.size);
  const { image, background } = inp;
  const recipe = animationRecipe(spec, image, background);
  return { size, build() {
    const scene = { ...recipe, size, image, background };
    return (ctx, phase) => paint(ctx, phase, phase * size.seconds, scene);
  } };
}

// A plan can own just one control. Show that value without writing it to
// the graph. Clearing it or changing a Choice restores the saved value.
function showAnimateControls(n, inp, { root, field, t, planPending }) {
  const summary = root.querySelector("[data-motion-summary]");
  let plan, overrides;
  try {
    if (!planPending) ({ plan, overrides } = resolvePlan(inp.plan ?? n.fields.plan, n.fields));
  } finally {
    // An invalid or unresolved plan must not leave the previous plan on screen.
    summary.textContent = "";
    const labels = { drift:"Drift", orbit:"Orbit", figure8:"Figure eight", bounce:"Bounce", still:"Stay in place", custom:"Custom path" };
    const noTravel = plan?.path === "still" || plan?.path === "custom";
    for (const name of ["path", "size", "travel"]) {
      const control = field(name);
      if (!control) continue;
      const unused = name === "travel" && noTravel, fromPlan = overrides?.includes(name);
      const label = control.parentElement.querySelector("label");
      let badge = label.querySelector("[data-from-plan]");
      if (fromPlan && !unused) {
        if (!badge) {
          badge = document.createElement("small");
          badge.dataset.fromPlan = "";
          badge.textContent = " · " + t("From plan");
          label.append(badge);
        }
        if (name === "path" && plan.path === "custom" && !control.querySelector('[value="custom"]')) {
          const custom = new Option(t(labels.custom), "custom");
          custom.disabled = custom.hidden = true;
          control.add(custom);
        }
      } else badge?.remove();
      if (fromPlan || unused) {
        control.disabled = true;
        control.value = unused ? "" : plan[name];
      } else if (control.disabled) {
        control.disabled = false;
        const saved = n.fields[name];
        control.value = name === "path" ? String(saved || "drift").trim().toLowerCase() : saved ?? (name === "size" ? 42 : 18);
      }
    }
    if (plan) {
      const parts = [t(labels[plan.path]), t("Size {n}%").replace("{n}", plan.size)];
      if (!noTravel) parts.push(t("Travel {n}%").replace("{n}", plan.travel));
      summary.textContent = parts.join(" · ");
    }
  }
}

// Only the host can decide which inputs are safe to preview. Never fetch a
// linked picture or run a generator here. A newer request cancels old decodes.
export async function showMotionPreview(n, inp, view) {
  const { root, hint, t } = view, button = root.querySelector("[data-play-particles]");
  const note = root.querySelector("[data-motion-hint]");
  const values = [hint, view.planPending, view.invalid, ...Object.entries(n.fields).flat(), ...Object.entries(inp).flat()];
  const last = root._motionPreview;
  if (last?.length === values.length && values.every((v, i) => last[i] === v)) return;
  root._motionPreview = values;
  const current = () => root.isConnected && root._motionPreview === values;
  button.onclick = null;
  button.hidden = true;
  button.removeAttribute("data-playing");
  note.textContent = hint || "";
  // Keep only the pictures still in use. Editing a number or a word
  // shouldn't decode a large sprite sheet or backdrop on every keystroke.
  const cache = root._motionPictures ??= {};
  for (const port of Object.keys(cache)) if (cache[port].src !== inp[port]) delete cache[port];
  try {
    if (n.type === "animate2d") showAnimateControls(n, inp, view);
    if (hint || view.invalid) return;
    const inputs = { ...inp };
    async function decode(port, src) {
      const image = new Image();
      image.src = view.picture ? await view.picture(port, src) : src;
      try { await image.decode(); }
      catch { throw new Error("Couldn’t read one of the pictures."); }
      return image;
    }
    await Promise.all(["image", "image2", "background"].map(async port => {
      const src = inp[port];
      if (!src) return;
      cache[port] ??= { src, image: decode(port, src) };
      inputs[port] = await cache[port].image;
    }));
    if (!current()) return;
    const clip = n.type === "animate2d" ? animatePreview(n, inputs)
      : n.type === "particles" ? particlePreview(n.fields, inp.effect, inputs.background)
      : transitionPreview(n, inputs);
    particlePlayback(button, clip, t);
    button.hidden = false;
  } catch (e) {
    if (current()) note.textContent = t(e.message);
  }
}

// Both hosts pass their own billing, file access and cancellation hooks.
export async function runMotion(n, inp, { model, ctx, signal, loadMedia, loadPatchling, toData, progress }) {
  signal?.throwIfAborted();
  if (n.type === "motiondirector") {
    const patchling = await loadPatchling();
    const text = await directMotion({ prompt: inp.prompt ?? n.fields.prompt, plan: inp.plan ?? n.fields.plan, target:n.fields.target, model, patchling, signal,
      chat: (messages, id, opts) => ctx.genChat(messages, id, { ...opts, motionDiff: true }) });
    return { text };
  }
  return animate(n, inp, { ...await loadMedia(), toData, signal, progress });
}

export async function animate(n, inp, { media, mp4, toData, signal, progress }) {
  if (isTransition(n.type)) {
    const { size, recipe } = transitionSpec(n, inp);
    signal?.throwIfAborted();
    await media.animationReady(size);
    const [start, end] = await Promise.all([inp.image, inp.image2].map(src => src ? media.readPicture(src, toData, signal) : null));
    let draw;
    const video = await media.animateFrames(size, (ctx, phase) => {
      draw ??= transitionPainter(size, recipe, start, end);
      draw(ctx, phase);
    }, { mp4, signal, recipe, pictures:[start, end].filter(Boolean), progress:f => progress?.(Math.round(f * 100) + "%") });
    return { video };
  }
  const spec = animationSpec(n, inp), { size, standalone } = spec;
  signal?.throwIfAborted();
  await media.animationReady(size);
  const open = (src) => src ? media.readPicture(src, toData, signal) : null;
  const [image, background] = await Promise.all([standalone ? null : open(inp.image), open(inp.background)]);
  const recipe = animationRecipe(spec, image, background);
  const scene = { ...recipe, size, image, background };
  const video = await media.animateFrames(size, (ctx, phase, time) => paint(ctx, phase, time, scene),
    { mp4, signal, recipe, pictures: [image, background].filter(Boolean), progress: (fraction) => progress?.(Math.round(fraction * 100) + "%") });
  return { video };
}
