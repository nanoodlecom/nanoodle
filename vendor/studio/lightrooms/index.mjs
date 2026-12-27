// Measured Poly Haven environment responses, baked offline by bake.py.
// No network, application globals, GPU or neural weights are needed here.
const layers = [[1, 17], [4, 17], [16, 25], [64, 33]];
const byteLength = layers.reduce((n, [, edge]) => n + 3 * edge * edge, 0);

function plane(value, n, name) {
  if (!(value instanceof Uint8Array || value instanceof Uint8ClampedArray) || value.length !== n)
    throw new RangeError("Expected " + n + " bytes of " + name);
}
function range(x, min, max, name) {
  if (!Number.isFinite(x) || x < min || x > max) throw new RangeError("Invalid " + name);
}
function basis(azimuth, elevation, roll) {
  range(azimuth, -1e6, 1e6, "azimuth");
  range(elevation, 0, 90, "elevation");
  range(roll, -1e6, 1e6, "roll");
  const a = azimuth * Math.PI / 180, b = elevation * Math.PI / 180, c = roll * Math.PI / 180;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  const cc = Math.cos(c), sc = Math.sin(c);
  // World to the measured frame. The peak always points along the authored key.
  return [
    -sa*cc-ca*sb*sc, ca*cc-sa*sb*sc, cb*sc,
     sa*sc-ca*sb*cc,-ca*sc-sa*sb*cc, cb*cc,
     ca*cb,          sa*cb,          sb
  ];
}

function decode(row) {
  const bytes = atob(row.data);
  if (bytes.length !== byteLength) throw new Error("Incomplete room " + row.id);
  let start = 0;
  return layers.map(([, edge], k) => {
    const data = new Float32Array(3 * edge * edge);
    const scale = row.scales[k] / 65025;
    for (let i = 0; i < data.length; i++) {
      const code = bytes.charCodeAt(start++);
      data[i] = code * code * scale;
    }
    return { data, edge };
  });
}

// Bilinear octahedral sampling. Only direction matters, magnitude cancels out.
// Shared boundary vertices meet at the same directions on the back hemisphere.
function lookup({ data, edge }, x, y, z, out) {
  const size = edge - 1, inv = 1 / (Math.abs(x) + Math.abs(y) + Math.abs(z));
  let u = x * inv, v = y * inv;
  if (z < 0) {
    const s = (1 - Math.abs(v)) * (u < 0 ? -1 : 1);
    v = (1 - Math.abs(u)) * (v < 0 ? -1 : 1);
    u = s;
  }
  const a = (u + 1) * .5 * size, b = (v + 1) * .5 * size;
  const i = Math.min(size - 1, a | 0), j = Math.min(size - 1, b | 0);
  const t = a - i, f = b - j, p = (j * edge + i) * 3, q = p + edge * 3;
  for (let c = 0; c < 3; c++) {
    const upper = data[p+c] * (1-t) + data[p+c+3] * t;
    const lower = data[q+c] * (1-t) + data[q+c+3] * t;
    out[c] = upper * (1-f) + lower * f;
  }
}

// Blend between prefiltered lobes in square-root space to preserve wide
// highlights, with exact responses at the four stored angular widths.
function blend(power) {
  let layer = 0;
  while (layer < layers.length - 1 && power >= layers[layer + 1][0]) layer++;
  const low = layers[layer][0];
  return { layer, weight:Math.sqrt(power / low) - 1 };
}
const gloss = Array.from({ length:256 }, (_, q) =>
  blend(Math.min(64, Math.max(1, .5 / (q / 255)**4 - .5))));
function sample(tables, x, y, z, curve, out, next) {
  lookup(tables[curve.layer], x, y, z, out);
  if (curve.weight > 0) {
    lookup(tables[curve.layer + 1], x, y, z, next);
    for (let c = 0; c < 3; c++) {
      const a = Math.sqrt(out[c]);
      const value = a + (Math.sqrt(next[c]) - a) * curve.weight;
      out[c] = value * value;
    }
  }
  return out;
}

function render({width, height, rgb, normalGL, roughness, alpha}, tables, orientation, mix, exposure) {
  const n = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || n > 16777216)
    throw new RangeError("Expected a positive image up to 16 megapixels");
  plane(rgb, 3*n, "albedo RGB");
  plane(normalGL, 3*n, "OpenGL normal RGB");
  plane(roughness, n, "roughness");
  if (alpha != null) plane(alpha, n, "alpha");
  range(mix, 0, 1, "room mix");
  range(exposure, -4, 4, "exposure");
  const [u0,u1,u2,v0,v1,v2,lx,ly,lz] = orientation;
  const gain = 2**exposure;
  const invH = 1 / Math.hypot(lx, ly, lz + 1);
  const result = new Uint8ClampedArray(4*n);
  const matte = [0,0,0], glossRGB = [0,0,0], scratch = [0,0,0];
  for (let i = 0, p = 0, t = 0; i < n; i++, p += 3, t += 4) {
    const x = normalGL[p] - 127.5, y = normalGL[p+1] - 127.5, z = normalGL[p+2] - 127.5;
    const invN = 1 / Math.sqrt(x*x + y*y + z*z);
    const d = x*lx + y*ly + z*lz;
    let coeff = 0, spec = 0;
    if (mix < 1) {
      // Keep the prior materials renderer exactly at the single-light endpoint.
      const l = Math.min(1, Math.max(0, d * invN));
      const h = Math.min(1, Math.max(0, (d + z) * invN * invH));
      const r = Math.max(.04, roughness[i] / 255);
      const power = Math.min(512, Math.max(1, 2 / (r*r*r*r) - 2));
      spec = .04 * (power+2) / 8 * l * Math.pow(h, power) * 65025;
      coeff = .18 + 1.2 * l;
    }
    if (mix > 0) {
      // Sample irradiance at N and a rough dielectric highlight at reflect(-V,N).
      const a = (x*u0 + y*u1 + z*u2) * invN, b = (x*v0 + y*v1 + z*v2) * invN;
      const c = d * invN, k = 2 * z * invN;
      lookup(tables[0], a, b, c, matte);
      sample(tables, k*a-u2, k*b-v2, k*c-lz, gloss[roughness[i]], glossRGB, scratch);
    }
    for (let c = 0; c < 3; c++) {
      const base = rgb[p+c];
      const single = coeff * base * base + spec;
      const room = matte[c] * base * base + .04 * glossRGB[c] * 65025;
      result[t+c] = Math.sqrt(gain * (single * (1 - mix) + room * mix));
    }
    result[t+3] = alpha == null ? 255 : alpha[i];
  }
  return result;
}

export function createRooms(pack) {
  if (pack?.version !== 1 || !Array.isArray(pack.presets) || !pack.presets.length ||
      JSON.stringify(pack.layers) !== JSON.stringify(layers)) throw new Error("Unsupported lighting pack");
  const rows = new Map(), decoded = new Map();
  const presets = pack.presets.map(row => {
    const id = row.id;
    if (!/^[a-z_0-9]+$/.test(id) || id === "single" || rows.has(id) ||
        row.url !== "https://polyhaven.com/a/" + id || !/^[a-f0-9]{64}$/.test(row.sha256) ||
        !Array.isArray(row.profile) || row.profile.length !== 48 ||
        !row.profile.every(v => v?.length === 3 && v.every(q => Number.isFinite(q) && q >= 0)) ||
        row.scales?.length !== layers.length || !row.scales.every(x => Number.isFinite(x) && x > 0) ||
        typeof row.data !== "string" || row.data.length !== 4 * Math.ceil(byteLength / 3))
      throw new Error("Invalid room " + id);
    range(row.fill, 0, 1, "fill");
    rows.set(id, row);
    const {name, author, url, environment, contrast, fill, sha256, profile} = row;
    return Object.freeze({id, name, author, url, environment, contrast, fill, sha256, profile});
  });
  function load(id) {
    if (!rows.has(id)) throw new Error("Unknown room " + id);
    if (!decoded.has(id)) decoded.set(id, decode(rows.get(id)));
    return decoded.get(id);
  }
  return Object.freeze({
    presets:Object.freeze(presets),
    // Canonical measured frame by default. Supply a rotation to sample a world direction.
    sample(id, [x,y,z], power = 1, rotation) {
      range(power, 1, 64, "lobe width exponent");
      if (![x,y,z].every(Number.isFinite) || !(Math.abs(x) + Math.abs(y) + Math.abs(z) > 0))
        throw new RangeError("Expected a nonzero unit direction");
      if (rotation) {
        const m = basis(rotation.azimuth ?? 45, rotation.elevation ?? 32, rotation.roll ?? 0);
        [x,y,z] = [m[0]*x+m[1]*y+m[2]*z, m[3]*x+m[4]*y+m[5]*z, m[6]*x+m[7]*y+m[8]*z];
      }
      return sample(load(id), x, y, z, blend(power), [0,0,0], [0,0,0]);
    },
    relight(maps, {room = "single", azimuth = 45, elevation = 32, roll = 0, mix = 1, exposure = 0} = {}) {
      const tables = room === "single" ? null : load(room);
      return render(maps, tables, basis(azimuth, elevation, roll), tables ? mix : 0, exposure);
    }
  });
}
