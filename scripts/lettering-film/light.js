// How light a place is, and what the words need there.
const unit = (x) => Math.min(1, Math.max(0, x));
export const ease = (x) => unit(x) ** 2 * (3 - 2 * unit(x));

// A finish on its own: a dark bed in its colours, one lamp up and to the left. 32 x 18 dots, from which the strands take their two colours.
export function ownLight(tone, flare) {
  const rgb = new Uint8Array(32 * 18 * 3);
  for (let y = 0; y < 18; y++) for (let x = 0; x < 32; x++) {
    const g = Math.exp(-((x - 9) ** 2 + (y - 4) ** 2 * 2) / 26), h = Math.exp(-((x - 25) ** 2 + (y - 12) ** 2 * 2) / 30);
    for (let c = 0; c < 3; c++) rgb[3 * (32 * y + x) + c] = 255 * unit(.05 + .1 * flare[c] + g * tone[c] * .95 + h * flare[c] * .5);
  }
  return { rgb };
}
let small;
// ground: what shows through a see-through picture
function dots(source, x, y, w, h, across, down, ground) {
  small ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (small.canvas.width !== across || small.canvas.height !== down) Object.assign(small.canvas, { width: across, height: down });
  small.fillStyle = `rgb(${ground})`; small.fillRect(0, 0, across, down);
  small.imageSmoothingQuality = 'high'; small.drawImage(source, x, y, w, h, 0, 0, across, down);
  return small.getImageData(0, 0, across, down).data;
}
export function meter(source, width, height, ground) {
  const d = dots(source, 0, 0, width, height, 32, 18, ground);
  return { rgb: Uint8Array.from({ length: 1728 }, (_, i) => d[4 * Math.floor(i / 3) + (i % 3)]) };
}
export const luma = (rgb) => (.25 * rgb[0] + .59 * rgb[1] + .16 * rgb[2]) / 255;
// How light it is inside a box of a picture, 0..1. The lighter parts count more: that is where glowing letters get lost.
export function behindWords(source, box, ground) {
  const d = dots(source, ...box, 24, 12, ground), all = Float32Array.from({ length: 288 }, (_, i) => luma(d.subarray(4 * i))).sort();
  let sum = 0; for (const v of all) sum += v;
  let high = 0; for (let i = 192; i < 288; i++) high += all[i];
  return .5 * (sum / 288) + .5 * (high / 96);
}

// From how light it is to how much of the treatment for light places the letters get. Glowing finishes stand up to a middling sky.
export const need = (seen) => ease((seen - .54) / .18);
// Letters nearly as light, or as dark, as the place behind them need an edge.
export const edgeFor = (seen, letters) => ease((.62 - Math.abs(seen - letters)) / .45);

// Where the place is not light, but the letters are about as light as it is, a weak shadow in their shape parts the two. None on a dark place.
export const shadeFor = (seen, letters) => ease((.3 - Math.abs(seen - letters)) / .2) * ease((seen - .22) / .16);

// Black haze that sets glowing letters off is a dirty cloud on anything but a dark place.
export const thinFor = (seen) => ease((seen - .2) / .2);

// On a nearly white place even an edge does not help letters that are thin and white: they take on a colour.
export const paintFor = (seen) => ease((seen - .76) / .16);

// Readings of one page, step seconds apart -> how much treatment at any moment. Never a flicker or a sudden change: when the clip cuts to a
// light scene the letters have been changing slowly for a second and a half before it, and where little changes they do not change at all.
export function steady(seen, step) {
  const r = Math.max(1, Math.round(.8 / step)), n = seen.length, at = (a, i) => a[Math.min(n - 1, Math.max(0, i))];
  const high = seen.map((_, i) => { let v = 0; for (let k = -r; k <= r; k++) v = Math.max(v, need(at(seen, i + k))); return v; });
  const calm = high.map((_, i) => { let s = 0, w = 0; for (let k = -r; k <= r; k++) { const q = r + 1 - Math.abs(k); s += q * at(high, i + k); w += q; } return s / w; });
  const lo = Math.min(...calm), hi = Math.max(...calm);
  if (hi - lo < .3) return () => hi;
  return (t) => { const x = t / step, i = Math.floor(x), q = ease(x - i); return at(calm, i) + (at(calm, i + 1) - at(calm, i)) * q; };
}
