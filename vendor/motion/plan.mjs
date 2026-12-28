// The director and the renderer use the same small data format. Nothing from a plan runs as code.
import { particleScenes } from "./particles.mjs";

const defaults = { path: "drift", x: 50, y: 50, size: 42, travel: 18, tilt: 0, cycles: 1, trail: 0, effect: "none", points: [] };
const paths = ["drift", "orbit", "figure8", "bounce", "still", "custom"];
const inRange = (v, a, b) => Number.isFinite(v) && v >= a && v <= b;
const record = (v) => !!v && typeof v === "object" && !Array.isArray(v);

function json(text, what) {
  if (text.length > 16384) throw new Error(what + " is too long. Keep it under 16 KB.");
  const raw = text.match(/^```(?:json)?([\s\S]*)```$/i)?.[1] ?? text;
  try { return JSON.parse(raw); }
  catch { throw new Error(what + " needs valid JSON."); }
}

// A Choice can supply just a path. An LLM can supply a subset of the fields.
export function resolvePlan(value, fields = {}) {
  const raw = typeof value === "string" ? value.trim() : "", key = raw.toLowerCase();
  if (value != null && typeof value !== "string" && !record(value)) throw new Error("Use a motion plan or a path name.");
  const input = record(value) ? value : !raw ? {} : paths.includes(key) ? { path: key } : json(raw, "The motion plan");
  if (!record(input) || Object.keys(input).some((k) => !Object.hasOwn(defaults, k)))
    throw new Error("Use a motion plan with path, x, y, size, travel, tilt, cycles, trail, effect or points.");
  // Only these controls supply motion defaults. In particular, fields.cycles
  // is the particle loop count and fields.effect can turn off a plan's effect.
  const plan = { ...defaults, points: [], ...input };
  for (const key of ["path", "size", "travel"]) {
    const v = fields[key];
    if (Object.hasOwn(input, key) || v == null || v === "") continue;
    if (key === "path") plan.path = typeof v === "string" ? v.trim().toLowerCase() || defaults.path : v;
    else plan[key] = typeof v === "string" && v.trim() ? Number(v) : v;
  }
  if (!paths.includes(plan.path)) throw new Error("Choose drift, orbit, figure8, bounce, still or custom.");
  if (plan.effect !== "none" && (typeof plan.effect !== "string" || !Object.hasOwn(particleScenes, plan.effect)))
    throw new Error("Set the motion plan effect to none, fireflies, current, stars, aurora, petals, galaxy or rain.");
  for (const [name, min, max, whole] of [["x", 0, 100], ["y", 0, 100], ["size", 1, 100], ["travel", 0, 45],
    ["tilt", -360, 360], ["cycles", 1, 6, true], ["trail", 0, 8, true]]) {
    if (!inRange(plan[name], min, max) || (whole && !Number.isInteger(plan[name])))
      throw new Error("Set " + name + " to a " + (whole ? "whole " : "") + "number from " + min + " to " + max + ".");
  }
  const p = plan.points;
  if (!Array.isArray(p) || (plan.path !== "custom" && p.length))
    throw new Error("Only a custom path takes a list of points.");
  if (plan.path === "custom" && (p.length < 2 || p.length > 16 || p.some((a, i) =>
    !Array.isArray(a) || a.length !== 3 || !inRange(a[0], 0, 100) || a[0] === 100 ||
    (i ? a[0] <= p[i - 1][0] : a[0] !== 0) || !inRange(a[1], 0, 100) || !inRange(a[2], 0, 100))))
    throw new Error("Use 2 to 16 [time %, x %, y %] points. Start at 0 and increase time to less than 100. The last part returns to the start.");
  return { plan, overrides: Object.keys(input) };
}

export function readPlan(value, fields) {
  return resolvePlan(value, fields).plan;
}

// A transition plan controls the movement only. Art and text stay on their
// own wires. A partial JSON plan replaces just the corresponding controls.
const transitionDefaults = {
  particlemorph: { scatter: 83, duration: 8, playback: "loop", hold: 10, seed: 1 },
  inktransition: { detail: 74, direction: "right", duration: 8, playback: "loop", hold: 6, seed: 42 }
};

export function readTransitionPlan(type, value, fields = {}) {
  // Property lookup would coerce ["inktransition"] to a name that the director's prompt does not recognize.
  if (typeof type !== "string" || !Object.hasOwn(transitionDefaults, type)) throw new Error("Choose Animate 2D, Particle morph or Ink transition.");
  const base = transitionDefaults[type];
  const raw = typeof value === "string" ? value.trim() : value;
  const input = raw == null || raw === "" ? {} : typeof raw === "string" ? json(raw, "The motion plan") : raw;
  if (!record(input) || Object.keys(input).some(k => !Object.hasOwn(base, k)))
    throw new Error(type === "particlemorph" ? "Use scatter, duration, playback, hold or seed for Particle morph."
      : "Use detail, direction, duration, playback, hold or seed for Ink transition.");
  const plan = { ...base };
  for (const [key, fallback] of Object.entries(base)) {
    // Numeric HTML fields arrive as strings. JSON plans must use real numbers.
    const v = fields[key];
    if (Object.hasOwn(input, key)) plan[key] = input[key];
    else if (v != null && v !== "") plan[key] = typeof fallback === "number" && typeof v === "string" && v.trim() ? Number(v) : v;
  }
  if (!inRange(plan.duration, 1, 30)) throw new Error("Set the animation length from 1 to 30 seconds.");
  if (!["loop", "once"].includes(plan.playback)) throw new Error("Choose one way or a return loop.");
  if (!inRange(plan.hold, 0, 40)) throw new Error("Set the hold at each end from 0 to 40 percent.");
  if (!Number.isInteger(plan.seed) || !inRange(plan.seed, 0, 9999)) throw new Error("Set the pattern seed to a whole number from 0 to 9999.");
  if (type === "particlemorph") {
    if (!inRange(plan.scatter, 0, 150)) throw new Error("Set scatter from 0 to 150 percent.");
  } else {
    if (!inRange(plan.detail, 0, 150)) throw new Error("Set edge detail from 0 to 150 percent.");
    if (!["right", "left", "up", "down", "center"].includes(plan.direction)) throw new Error("Choose an ink direction or spread from the center.");
  }
  return plan;
}

export function directorPlan(target = "animate2d", value) {
  return target === "animate2d" ? readPlan(value) : readTransitionPlan(target, value);
}

// Percentages keep the choreography intact across aspect ratios. The last frame of a loop
// is at (N - 1) / N. Sampling phase 1 here would double the first frame at the join.
export function poseAt(plan, phase) {
  const t = phase * plan.cycles - Math.floor(phase * plan.cycles);
  const a = 2 * Math.PI * t, d = plan.travel, s = Math.sin(a), c = Math.cos(a);
  let { x, y, tilt } = plan;
  switch (plan.path) {
    case "drift":
      x += d * s; y += d * (.32 * c + .08 * Math.sin(3 * a)); tilt += .45 * d * c;
      break;
    case "orbit":
      x += d * c; y += d * s;
      break;
    case "figure8":
      x += d * s; y += d * s * c; tilt += .6 * d * c;
      break;
    case "bounce":
      y += d * (2 * (2 * t - 1) ** 2 - 1);
      break;
    case "custom": {
      const p = plan.points, time = t * 100;
      let i = 1;
      while (i < p.length && time >= p[i][0]) i++;
      const left = p[i - 1], right = p[i % p.length];
      const u = (time - left[0]) / ((i === p.length ? 100 : right[0]) - left[0]);
      const ease = u * u * (3 - 2 * u);
      x = left[1] + (right[1] - left[1]) * ease;
      y = left[2] + (right[2] - left[2]) * ease;
      break;
    }
  }
  return { x, y, tilt };
}

// Draw 2D exports one horizontal row per clip, padded to the widest row.
// A non-looping clip holds its final frame while the path continues.
export function readLayout(value, name, image) {
  const raw = record(value) ? JSON.stringify(value) : String(value ?? "").trim(), clip = String(name ?? "").trim();
  if (!raw) {
    if (clip) throw new Error("Connect the Draw 2D layout to choose a clip.");
    return null;
  }
  const { cell, clips } = json(raw, "The sprite layout") ?? {};
  if (!Array.isArray(cell) || cell.length !== 2 || !cell.every((n) => Number.isInteger(n) && inRange(n, 1, 8192)) ||
      !record(clips) || !Object.keys(clips).length || Object.keys(clips).length > 16)
    throw new Error("Use the layout output from Draw 2D with its sprite sheet.");
  const [w, h] = cell;
  for (const c of Object.values(clips)) {
    if (!record(c) || !Number.isInteger(c.row) || !inRange(c.row, 0, 15) || !Number.isInteger(c.frames) || !inRange(c.frames, 1, 32)
      || !Number.isFinite(c.seconds) || c.seconds < .05 || (c.loop !== undefined && typeof c.loop !== "boolean"))
      throw new Error("Check the row, frames, seconds and loop values in the sprite layout.");
    const width = w * c.frames, height = (c.row + 1) * h;
    if (width > 8192 || height > 8192 || (image && (image.naturalWidth < width || image.naturalHeight < height)))
      throw new Error("The layout doesn’t fit the picture. Connect the sprite sheet and layout from the same Draw 2D step.");
  }
  const chosen = clip || Object.keys(clips).sort((a, b) => clips[a].row - clips[b].row)[0];
  if (!Object.hasOwn(clips, chosen)) throw new Error("Clip not found. Use a clip name from the layout or leave it blank for the first row.");
  const { row, frames, seconds, loop } = clips[chosen];
  return { w, h, row, frames, seconds, loop: loop !== false };
}

export function frameAt(clip, seconds) {
  const frame = Math.floor(Math.max(0, seconds) * clip.frames / clip.seconds + 1e-8);
  return clip.loop ? frame % clip.frames : Math.min(clip.frames - 1, frame);
}
