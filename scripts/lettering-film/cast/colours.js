// The colours of a finish. A ParticleGAN fitted to one scene of a screensaver painted 32 strands: koi skin, a groove, the
// edge of a petal. Four colours of each were kept, 384 bytes for a finish. The network itself is not needed here.
export const strands = 32,
  along = 48,
  across = 16;

// The two colours of a place, from 32 x 18 dots of it: what is light there, and what is dark.
export function context(rgb, out = new Float32Array(8)) {
  const ink = [0, 0, 0],
    bed = [0, 0, 0];
  let p = 0,
    q = 0;
  for (let i = 0; i < rgb.length; i += 3) {
    const lum = (0.25 * rgb[i] + 0.59 * rgb[i + 1] + 0.16 * rgb[i + 2]) / 255;
    const a = lum ** 3 + 1e-6,
      b = (1 - lum) ** 3 + 1e-6;
    p += a;
    q += b;
    for (let k = 0; k < 3; k++) {
      ink[k] += (a * rgb[i + k]) / 255;
      bed[k] += (b * rgb[i + k]) / 255;
    }
  }
  for (let k = 0; k < 3; k++) {
    out[k] = (2 * ink[k]) / p - 1;
    out[3 + k] = (2 * bed[k]) / q - 1;
  }
  return out;
}

// Any strand's own luck: the same number for the same strand and stop, whatever was asked before.
const luck = (seed) => (k, n) => {
  let h = Math.imul(seed + 1, 0x9e3779b1) ^ Math.imul(k + 11, 0x85ebca6b) ^ Math.imul(n + 101, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
};
export const seedOf = (name) => name.length * 7919 + name.charCodeAt(0);
// Where strand k is at this time: between its n-th stop and the next. It rests, then moves on, once in 4 to 10 seconds.
export const start = 20; // the clock of the first picture of a film
function walk(draw, k, time) {
  const run = 50 + draw(k, -1) + time * (0.1 + 0.13 * draw(k, -2)), n = Math.floor(run), q = Math.min(1, Math.max(0, (run - n - 0.35) / 0.65));
  return [n, q * q * (3 - 2 * q)];
}

// The strands drift: at every stop a strand takes on the colours of another strand of its kind (every fourth one is a dark one).
// A pure function of the time, so a picture looks the same however you reach it.
export const stops = 4;
export function dye(colours, seed) {
  const draw = luck(seed), wide = strands * across, texels = new Uint8Array(4 * wide * along), line = new Uint32Array(texels.buffer), mixed = new Float32Array(3 * stops);
  const own = Array.from({ length: strands }, (_, k) => walk(draw, k, start)[0]);
  const stop = (k, n) => 3 * stops * (n === own[k] ? k : 4 * Math.floor(8 * draw(k, 16 * n)) + (k % 4));
  return {
    texels,
    at(time) {
      for (let k = 0; k < strands; k++) {
        const [n, q] = walk(draw, k, time), a = stop(k, n), b = stop(k, n + 1);
        for (let i = 0; i < 3 * stops; i++) mixed[i] = colours[a + i] + (colours[b + i] - colours[a + i]) * q;
        for (let y = 0; y < along; y++) {
          const u = Math.min(stops - 1, Math.max(0, ((y + 0.5) * stops) / along - 0.5)), i = Math.min(stops - 2, Math.floor(u)), t = u - i, at = y * wide + k * across;
          const [r, g, b] = [0, 1, 2].map((c) => mixed[3 * i + c] + (mixed[3 * i + 3 + c] - mixed[3 * i + c]) * t);
          texels[4 * at] = r + 0.5; texels[4 * at + 1] = g + 0.5; texels[4 * at + 2] = b + 0.5; texels[4 * at + 3] = 0.25 * r + 0.59 * g + 0.16 * b + 0.5;
          line.fill(line[at], at + 1, at + across);
        }
      }
      return texels;
    },
  };
}
