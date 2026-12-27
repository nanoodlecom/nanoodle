import { clamp } from "../ui.mjs";
import { relight } from "./relight.mjs";

// Preserve aspect ratio and resolution for small images. Wrap-pad the right and
// bottom to meet the network's stride, then crop away every padding pixel.
export function inputFor(rgba, width, height) {
  const w = Math.max(32, Math.ceil(width / 4) * 4), h = Math.max(32, Math.ceil(height / 4) * 4);
  const rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = ((y % height) * width + x % width) * 4, q = (y * w + x) * 3;
    for (let c = 0; c < 3; c++) rgb[q + c] = rgba[p + 3] ? rgba[p + c] : 128;
  }
  return { width: w, height: h, rgb };
}

export function cropMaps({ width, height, data }, stride, prediction) {
  const rgb = new Uint8Array(width * height * 3);
  const normalGL = new Uint8Array(rgb.length);
  const roughness = new Uint8Array(width * height);
  const alpha = new Uint8Array(roughness.length);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const q = j * width + i, p = j * stride + i;
    const a = alpha[q] = data[q * 4 + 3];
    roughness[q] = a ? prediction.roughness[p] : 255;
    for (let c = 0; c < 3; c++) {
      rgb[3 * q + c] = data[4 * q + c];
      normalGL[3 * q + c] = a ? prediction.normalGL[3 * p + c] : c < 2 ? 128 : 255;
    }
  }
  return { width, height, rgb, normalGL, roughness, alpha, finish: prediction.finish };
}

// Scale tangent slopes and restore unit normals. At neutral settings the
// exported map bytes are exactly the network output, with no requantization.
export function adjusted(raw, depth, matte) {
  const { normalGL: base, roughness: source, alpha } = raw;
  let normalGL = base, roughness = source;
  if (depth !== 100) {
    normalGL = new Uint8Array(base.length);
    for (let i = 0; i < base.length; i += 3) {
      if (!alpha[i / 3]) { normalGL.set([128,128,255],i); continue; }
      const x = (base[i] - 127.5) * depth / 100, y = (base[i + 1] - 127.5) * depth / 100;
      const z = Math.max(.5, base[i + 2] - 127.5);
      const k = 127.5 / Math.sqrt(x * x + y * y + z * z);
      normalGL[i] = Math.round(127.5 + x * k);
      normalGL[i + 1] = Math.round(127.5 + y * k);
      normalGL[i + 2] = Math.round(127.5 + z * k);
    }
  }
  if (matte !== 0) roughness = source.map((v, i) => alpha[i] ? clamp(Math.round(v + matte * 2.55), 0, 255) : 255);
  return { ...raw, normalGL, roughness };
}

export function pixels(maps, view, light, rooms) {
  const { width, height, alpha, normalGL, roughness } = maps;
  if (view === "lit") {
    if (rooms) return rooms.relight(maps, light);
    const result = relight(maps, light);
    for (let i = 0; i < alpha.length; i++) result[i * 4 + 3] = alpha[i];
    return result;
  }
  const result = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < roughness.length; i++) {
    for (let c = 0; c < 3; c++) result[i * 4 + c] = view === "normal" ? normalGL[i * 3 + c] : roughness[i];
    result[i * 4 + 3] = 255;
  }
  return result;
}
