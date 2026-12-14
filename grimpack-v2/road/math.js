/* Bell Road arithmetic for browsers and importScripts. Leaves the
   native window.Math alone. The v23 replay is a frozen artifact with
   its own hash. Keep its geometry here unchanged, and use the same
   rounding for ParticleGAN inference and tower scoring as the study.
   Adapted from V8 in Node 24.22.1 at
   https://github.com/nodejs/node/blob/v24.22.1/deps/v8/src/base/ieee754.cc
   The source blob is af206ce9495e14e38e49515ee6cbece89333d74e.
*/
// The following is adapted from fdlibm (http://www.netlib.org/fdlibm).
//
// ====================================================
// Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
//
// Developed at SunSoft, a Sun Microsystems, Inc. business.
// Permission to use, copy, modify, and distribute this
// software is freely granted, provided that this notice
// is preserved.
// ====================================================
//
// The original source code covered by the above license above has been
// modified significantly by Google Inc.
// Copyright 2016 the V8 project authors. All rights reserved.
/*
Copyright 2014, the V8 project authors. All rights reserved.
Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

    * Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.
    * Redistributions in binary form must reproduce the above
      copyright notice, this list of conditions and the following
      disclaimer in the documentation and/or other materials provided
      with the distribution.
    * Neither the name of Google Inc. nor the names of its
      contributors may be used to endorse or promote products derived
      from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

*/
const Math = ((native) => {
  "use strict";
  const bits = new DataView(new ArrayBuffer(8));
  function upper(x) {
    bits.setFloat64(0, x);
    return bits.getUint32(0) & 0x7fffffff;
  }
  function splitPart(word) {
    bits.setUint32(0, word);
    bits.setUint32(4, 0);
    return bits.getFloat64(0);
  }
  const s = [
      -0.16666666666666632, 0.00833333333332249, -0.0001984126982985795, 0.0000027557313707070068,
      -2.5050760253406863e-8, 1.58969099521155e-10,
    ],
    c = [
      0.0416666666666666, -0.001388888888887411, 0.00002480158728947673, -2.7557314351390663e-7,
      2.087572321298175e-9, -1.1359647557788195e-11,
    ];
  // Preserve the order of operations. An ulp of drift can change a turn
  // after a collision and eventually a whole campaign.
  function smallSin(x, tail, reduced) {
    if (upper(x) < 0x3e400000) return x;
    const z = x * x,
      v = z * x,
      r = s[1] + z * (s[2] + z * (s[3] + z * (s[4] + z * s[5])));
    return reduced ? x - (z * (0.5 * tail - v * r) - tail - v * s[0]) : x + v * (s[0] + z * r);
  }
  function smallCos(x, tail) {
    const hi = upper(x);
    if (hi < 0x3e400000) return 1;
    const z = x * x,
      r = z * (c[0] + z * (c[1] + z * (c[2] + z * (c[3] + z * (c[4] + z * c[5])))));
    const q = hi < 0x3fd33333 ? 0 : hi > 0x3fe90000 ? 0.28125 : splitPart(hi - 0x200000);
    return 1 - q - (0.5 * z - q - (z * r - x * tail));
  }
  const halves = Array.from({ length: 32 }, (_, i) => upper(((i + 1) * native.PI) / 2));
  function turn(x, cosine) {
    const hi = upper(x);
    if (hi <= 0x3fe921fb) return cosine ? smallCos(x, 0) : smallSin(x, 0, false);
    if (hi > 0x413921fb) return cosine ? native.cos(x) : native.sin(x);
    const a = native.abs(x),
      n = hi < 0x4002d97c ? 1 : native.floor(a * (2 / native.PI) + 0.5);
    let r = a - n * 1.57079632673412561417,
      w = n * 6.07710050650619224932e-11;
    if (hi < 0x4002d97c) {
      if (hi === halves[0]) {
        r -= 6.0771005063039659766e-11;
        w = 2.02226624879595063154e-21;
      }
    } else if (n >= 32 || hi === halves[n - 1]) {
      const exp = hi >>> 20;
      if (exp - (upper(r - w) >>> 20) > 16) {
        let prev = r;
        w = n * 6.0771005063039659766e-11;
        r = prev - w;
        w = n * 2.02226624879595063154e-21 - (prev - r - w);
        if (exp - (upper(r - w) >>> 20) > 49) {
          prev = r;
          w = n * 2.0222662487111664558e-21;
          r = prev - w;
          w = n * 8.47842766036889956997e-32 - (prev - r - w);
        }
      }
    }
    const head = r - w,
      tail = r - head - w;
    const phase = (n + Number(cosine)) & 3;
    const value = phase & 1 ? smallCos(head, tail) : smallSin(head, tail, true);
    return phase >= 2 !== (!cosine && x < 0) ? -value : value;
  }
  const hi = [0.4636476090008061, 0.7853981633974483, 0.982793723247329, 1.5707963267948966],
    lo = [2.2698777452961687e-17, 3.061616997868383e-17, 1.3903311031230998e-17, 6.123233995736766e-17],
    a = [
      0.3333333333333293, -0.19999999999876483, 0.14285714272503466, -0.11111110405462356, 0.09090887133436507,
      -0.0769187620504483, 0.06661073137387531, -0.058335701337905735, 0.049768779946159324, -0.036531572744216916,
      0.016285820115365782,
    ];
  function positiveAtan(x) {
    let bin = -1;
    if (x < 0.4375) {
      if (x < 2 ** -27) return x;
    } else if (x < 0.6875) {
      bin = 0;
      x = (2 * x - 1) / (2 + x);
    } else if (x < 1.1875) {
      bin = 1;
      x = (x - 1) / (x + 1);
    } else if (x < 2.4375) {
      bin = 2;
      x = (x - 1.5) / (1 + 1.5 * x);
    } else {
      bin = 3;
      x = -1 / x;
    }
    const z = x * x,
      w = z * z;
    const first = z * (a[0] + w * (a[2] + w * (a[4] + w * (a[6] + w * (a[8] + w * a[10])))));
    const second = w * (a[1] + w * (a[3] + w * (a[5] + w * (a[7] + w * a[9]))));
    const p = x * (first + second);
    return bin < 0 ? x - p : hi[bin] - (p - lo[bin] - x);
  }
  function atan2(y, x) {
    if (!x || !y || !Number.isFinite(x) || !Number.isFinite(y)) return native.atan2(y, x);
    const delta = (upper(y) - upper(x)) >> 20;
    if (delta > 60) return ((y < 0 ? -1 : 1) * native.PI) / 2;
    const base = x < 0 && delta < -60 ? 0 : positiveAtan(native.abs(y / x));
    const angle = x < 0 ? native.PI - (base - 1.2246467991473532e-16) : base;
    return y < 0 ? -angle : angle;
  }
  function hypot(x, y) {
    if (arguments.length !== 2 || !Number.isFinite(x) || !Number.isFinite(y)) return native.hypot(...arguments);
    const scale = native.max(native.abs(x), native.abs(y));
    if (!scale) return 0;
    const u = x / scale,
      v = y / scale;
    return scale * native.sqrt(u * u + v * v);
  }
  // Changing a particle weight by one last bit can send the knight
  // down a different path after many collisions. Reduce to a small
  // interval around zero and keep the two parts of ln(2) separate.
  const lnHi = 6.93147180369123816490e-1;
  const lnLo = 1.90821492927058770002e-10;
  function shift(x, h) {
    const sign = x < 0 ? -1 : 1;
    return h < 0x3ff0a2b2 ? sign : native.trunc(1.442695040888963387 * x + 0.5 * sign);
  }
  const power = k => splitPart((0x3ff + k) << 20);
  function exp(x) {
    const h = upper(x);
    if (h >= 0x40862e42) {
      if (x > 709.782712893384) return Infinity;
      if (x < -745.1332191019411) return 0;
      if (x !== x) return NaN;
    }
    if (h < 0x3e300000) return 1 + x;
    let k = 0, hi, lo;
    if (h > 0x3fd62e42) {
      if (x === 1) return native.E;
      k = shift(x, h);
      hi = x - k * lnHi;
      lo = k * lnLo;
      x = hi - lo;
    }
    const t = x * x;
    const c = x - t * (1.66666666666666019037e-1 + t * (-2.77777777770155933842e-3 +
        t * (6.61375632143793436117e-5 + t * (-1.65339022054652515390e-6 +
        t * 4.13813679705723846039e-8))));
    if (k === 0) return 1 - (x * c / (c - 2) - x);
    const y = 1 - (lo - x * c / (2 - c) - hi);
    if (k < -1021) return y * power(k + 1000) * power(-1000);
    if (k === 1024) return y * 2 * power(1023);
    return y * power(k);
  }
  // Only used by tanh, with -2 < x < 44 and |x| >= 2^-27.
  function minusOne(x) {
    const h = upper(x);
    let k = 0, carry = 0;
    if (h > 0x3fd62e42) {
      k = shift(x, h);
      const hi = x - k * lnHi, lo = k * lnLo;
      x = hi - lo;
      carry = hi - x - lo;
    }
    const half = 0.5 * x, z = x * half;
    const r = 1 + z * (-3.33333333333331316428e-2 + z * (1.58730158725481460165e-3 +
        z * (-7.93650757867487942473e-5 + z * (4.00821782732936239552e-6 -
        z * 2.01099218183624371326e-7))));
    const t = 3 - r * half;
    let e = z * ((r - t) / (6 - x * t));
    if (k === 0) return x - (x * e - z);
    e = x * (e - carry) - carry - z;
    if (k === -1) return 0.5 * (x - e) - 0.5;
    if (k === 1) return x < -0.25 ? -2 * (e - (x + 0.5)) : 1 + 2 * (x - e);
    if (k <= -2 || k > 56) return (1 - (e - x)) * power(k) - 1;
    const y = k < 20 ? 1 - power(-k) - (e - x) : x - (e + power(-k)) + 1;
    return y * power(k);
  }
  function tanh(x) {
    const magnitude = native.abs(x);
    if (magnitude < 2 ** -28 || x !== x) return x;
    const sign = x < 0 ? -1 : 1;
    if (magnitude >= 22) return sign;
    if (magnitude >= 1) return sign * (1 - 2 / (minusOne(2 * magnitude) + 2));
    const t = minusOne(-2 * magnitude);
    return sign * (-t / (t + 2));
  }
  function log(x) {
    if (x <= 0 || !Number.isFinite(x)) return native.log(x);
    let k = 0;
    if (x < 2 ** -1022) {
      x *= 2 ** 54;
      k -= 54;
    }
    const h = upper(x);
    k += (h >>> 20) - 1023;
    const m = h & 0xfffff;
    const adjust = (m + 0x95f64) & 0x100000;
    // Keep the original low word of x after reading its exponent.
    bits.setUint32(0, m | (adjust ^ 0x3ff00000));
    const f = bits.getFloat64(0) - 1;
    k += adjust >>> 20;
    if (((m + 2) & 0xfffff) < 3) {
      if (f === 0) return k * lnHi + k * lnLo;
      const r = f * f * (0.5 - (1 / 3) * f);
      return !k ? f - r : k * lnHi - (r - k * lnLo - f);
    }
    const s = f / (2 + f), z = s * s, w = z * z;
    const even = w * (3.999999999940941908e-1 +
        w * (2.222219843214978396e-1 + w * 1.531383769920937332e-1));
    const odd = z * (6.666666666666735130e-1 +
        w * (2.857142874366239149e-1 +
        w * (1.818357216161805012e-1 + w * 1.479819860511658591e-1)));
    const r = odd + even;
    if (((m - 0x6147a) | (0x6b851 - m)) > 0) {
      const sq = 0.5 * f * f;
      return !k ? f - (sq - s * (sq + r)) : k * lnHi - (sq - (s * (sq + r) + k * lnLo) - f);
    }
    return !k ? f - s * (f - r) : k * lnHi - (s * (f - r) - k * lnLo - f);
  }
  return Object.freeze(
    Object.assign(Object.create(native), { sin: (x) => turn(x, false), cos: (x) => turn(x, true), atan2, hypot, exp, tanh, log }),
  );
})(globalThis.Math);
if (typeof module !== "undefined" && module.exports) module.exports = Math;
