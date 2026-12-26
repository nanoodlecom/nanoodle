// Effects are data, never code. Choice and Text can override the menu.
import { makeMeadow } from "./meadow.mjs";
import { makeCurrent } from "./current.mjs";
import { makeStars } from "./stars.mjs";
import { makeAurora } from "./aurora.mjs";
import { makePetals } from "./petals.mjs";
import { makeGalaxy } from "./galaxy.mjs";
import { makeRain } from "./rain.mjs";

export const particleScenes = {
  fireflies: { label:"Fireflies", make:makeMeadow },
  current: { label:"Silk current", make:makeCurrent },
  stars: { label:"Star trails", make:makeStars },
  aurora: { label:"Aurora lake", make:makeAurora },
  petals: { label:"Cherry blossoms", make:makePetals },
  galaxy: { label:"Spiral galaxy", make:makeGalaxy },
  rain: { label:"Neon rain", make:makeRain }
};
const particleAmounts = { light: .55, medium: 1, dense: 1.7 };

export function readParticles(fields, override, standalone, planned = "none") {
  // The host omits optional blank wires. An explicit empty value replaces
  // the menu and selects the default, just as it does on the running card.
  const key = override ?? fields.effect;
  const choice = key != null && typeof key !== "string" ? null : (key?.trim().toLowerCase() || (standalone ? "fireflies" : "plan"));
  // A wire wins over the menu. An explicit None lets the user turn off a
  // director's particles without making another request.
  const effect = choice === "plan" && !standalone ? planned
    : Object.keys(particleScenes).find(id => particleScenes[id].label.toLowerCase() === choice) ?? choice;
  if (effect === "none" && !standalone) return null;
  if (typeof effect !== "string" || !Object.hasOwn(particleScenes, effect)) throw new Error("Choose fireflies, current, stars, aurora, petals, galaxy or rain for the particles.");
  const density = fields.density === "" ? "medium" : fields.density ?? "medium";
  if (typeof density !== "string" || !Object.hasOwn(particleAmounts, density)) throw new Error("Choose light, medium or dense for the particles.");
  const integer = (v, min, max, error) => {
    if (v == null || v === "") return 1;
    if (!["number", "string"].includes(typeof v) || !String(v).trim() || !Number.isInteger(+v) || +v < min || +v > max)
      throw new Error(error);
    return +v;
  };
  const seed = integer(fields.seed, 0, 9999, "Set the pattern seed to a whole number from 0 to 9999.");
  const cycles = integer(fields.cycles, 1, 4, "Choose 1 to 4 whole particle loops.");
  return { effect, density, seed, cycles };
}

// Each clip gets its own generator. Artists sample it during construction only.
// Seeking, retrying and rendering in a different tab all give the same poses.
export function makeParticles(width, height, { effect, density, seed, cycles }, overlay) {
  let state = Math.imul(seed + 1, 0x9e3779b1) >>> 0;
  function random() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  const draw = particleScenes[effect].make(width, height, { seed, density: particleAmounts[density], random, overlay });
  return (ctx, phase) => {
    const at = phase * cycles;
    draw(ctx, at - Math.floor(at));
  };
}
