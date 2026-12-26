// The motion steps share this preflight in the editor, player and saved app.
import { readPlan, readLayout, poseAt, frameAt } from "./plan.mjs";
import { drawSea, drawJelly } from "./sea.mjs";
import { readParticles, makeParticles } from "./particles.mjs";
import { checkDirection, directMotion } from "./director.mjs";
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

function planFor(value, path) {
  return readPlan(typeof value === "string" ? value.trim() || path : value ?? path);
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
    if (!ids.has(n.id) || !["motiondirector", "animate2d", "particles"].includes(n.type)) continue;
    try {
      const value = (port) => known(graph, n, port), raw = value("plan");
      const plan = n.type === "particles" || raw === unknown ? null : planFor(raw, n.type === "animate2d" ? n.fields?.path : "");
      if (n.type === "motiondirector") {
        const prompt = value("prompt"), model = value("model");
        checkDirection(prompt === unknown ? undefined : prompt, model === unknown ? undefined : model);
        await loadPatchling();
        continue;
      }
      const effect = value("effect");
      // A generated choice may replace even a broken saved effect. Validate the
      // numeric settings now and check the actual choice again at render time.
      readParticles(n.fields || {}, effect === unknown ? "fireflies" : effect, n.type === "particles", plan?.effect ?? "fireflies");
      const size = movie(n.fields || {});
      if (n.type === "animate2d") {
        const image = incoming(graph, n.id, "image"), layout = value("layout"), clip = value("clip");
        const rows = incoming(graph, n.id, "layout");
        if (rows && image?.node === rows.node && image.port === "image" && node.get(image.node)?.type === "draw2d")
          throw new Error("Connect the sprite sheet output of Draw 2D to the cutout or sheet input.");
        if (layout !== unknown) {
          if (readLayout(layout, clip === unknown ? "" : clip) && !image)
            throw new Error("Connect a sprite sheet with its layout.");
          if (!String(layout).trim() && image?.port === "sheet" && node.get(image.node)?.type === "draw2d")
            throw new Error("Connect the layout output from Draw 2D as well as the sprite sheet.");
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
export function particlePreview(fields, effect, background) {
  const size = movie(fields);
  const particles = readParticles(fields, effect, true);
  const height = size.width < size.height ? 320 : 324;
  size.width = Math.round(height * size.width / size.height);
  size.height = height;
  return { size, build() {
    const scene = { size, particles, background, overlay: !!background, color: fields.color || "#101522" };
    return (ctx, phase) => paint(ctx, phase, phase * size.seconds, scene);
  } };
}

// Both hosts pass their own billing, file access and cancellation hooks.
export async function runMotion(n, inp, { model, ctx, signal, loadMedia, loadPatchling, toData, progress }) {
  signal?.throwIfAborted();
  if (n.type === "motiondirector") {
    const patchling = await loadPatchling();
    const text = await directMotion({ prompt: inp.prompt ?? n.fields.prompt, plan: inp.plan ?? n.fields.plan, model, patchling, signal,
      chat: (messages, id, opts) => ctx.genChat(messages, id, { ...opts, motionDiff: true }) });
    return { text };
  }
  return animate(n, inp, { ...await loadMedia(), toData, signal, progress });
}

export async function animate(n, inp, { media, mp4, toData, signal, progress }) {
  const fields = n.fields || {}, size = movie(fields), standalone = n.type === "particles";
  const plan = standalone ? null : planFor(inp.plan ?? fields.plan, fields.path);
  const particles = readParticles(fields, inp.effect, standalone, plan?.effect);
  const layout = standalone ? "" : inp.layout ?? fields.layout, name = standalone ? "" : inp.clip ?? fields.clip;
  const atlas = readLayout(layout, name);
  if (atlas && !inp.image) throw new Error("Connect a sprite sheet with its layout.");
  if (!standalone && inp.drawSheet && !atlas) throw new Error("Connect the layout output from Draw 2D as well as the sprite sheet.");
  signal?.throwIfAborted();
  await media.animationReady(size);
  const open = (src) => src ? media.readPicture(src, toData, signal) : null;
  const [image, background] = await Promise.all([standalone ? null : open(inp.image), open(inp.background)]);
  const clip = readLayout(layout, name, image);
  const base = standalone ? "auto" : fields.backdrop || "auto";
  const sea = !background && (base === "sea" || (!image && !particles && base === "auto"));
  const overlay = !!background || base !== "auto";
  const recipe = { plan, clip, sea, particles, overlay, color: fields.color || "#101522", image: !!image, background: !!background };
  const scene = { ...recipe, size, image, background };
  const video = await media.animateFrames(size, (ctx, phase, time) => paint(ctx, phase, time, scene),
    { mp4, signal, recipe, pictures: [image, background].filter(Boolean), progress: (fraction) => progress?.(Math.round(fraction * 100) + "%") });
  return { video };
}
