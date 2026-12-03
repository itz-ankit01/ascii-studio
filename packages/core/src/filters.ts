import type { Dither } from './types';

/** 4×4 Bayer thresholds in (0, 1). */
export const BAYER4 = new Float32Array(
  [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16),
);

export interface Tone {
  brightness: number;
  contrast: number;
  gamma: number;
  invert: boolean;
}

/** 8-bit luminance → adjusted value in 0..1 (contrast, brightness, gamma, then invert). */
export function toneLut(t: Tone): Float32Array {
  const lut = new Float32Array(256);
  const c = Math.max(-0.99, Math.min(0.99, t.contrast));
  // tan(π/4) is not exactly 1 in floating point; neutral contrast must be a true identity.
  const slope = c === 0 ? 1 : Math.tan(((c + 1) * Math.PI) / 4);
  const exponent = 1 / Math.max(0.05, t.gamma);
  for (let i = 0; i < 256; i++) {
    let v = (i / 255 - 0.5) * slope + 0.5 + t.brightness * 0.5;
    v = v < 0 ? 0 : v > 1 ? 1 : v;
    v = Math.pow(v, exponent);
    lut[i] = t.invert ? 1 - v : v;
  }
  return lut;
}

/** Histogram equalisation as a 256-entry remap table. */
export function equalizeMap(lum: Uint8Array): Uint8Array {
  const hist = new Uint32Array(256);
  for (let i = 0; i < lum.length; i++) hist[lum[i]!]!++;
  const map = new Uint8Array(256);
  let first = 0;
  while (first < 255 && hist[first] === 0) first++;
  const span = lum.length - hist[first]!;
  if (span <= 0) {
    for (let i = 0; i < 256; i++) map[i] = i;
    return map;
  }
  let cdf = 0;
  for (let i = 0; i < 256; i++) {
    cdf += hist[i]!;
    map[i] = Math.max(0, Math.round(((cdf - hist[first]!) / span) * 255));
  }
  return map;
}

/**
 * Reduce values in 0..1 to `levels` steps, returning the step index per sample.
 * Dithering trades spatial noise for smoother apparent tone.
 */
export function quantize(
  v: Float32Array,
  w: number,
  h: number,
  levels: number,
  dither: Dither,
): Uint16Array {
  const out = new Uint16Array(w * h);
  if (levels <= 1) return out;
  const top = levels - 1;

  if (dither === 'none') {
    for (let i = 0; i < out.length; i++) out[i] = Math.min(top, (v[i]! * levels) | 0);
    return out;
  }

  if (dither === 'ordered') {
    for (let y = 0, i = 0; y < h; y++) {
      const row = (y & 3) << 2;
      for (let x = 0; x < w; x++, i++) {
        out[i] = Math.min(top, Math.floor(v[i]! * top + BAYER4[row | (x & 3)]!));
      }
    }
    return out;
  }

  // Floyd–Steinberg error diffusion.
  const buf = Float32Array.from(v);
  for (let y = 0, i = 0; y < h; y++) {
    const below = y + 1 < h;
    for (let x = 0; x < w; x++, i++) {
      const value = buf[i]!;
      let q = Math.round(value * top);
      q = q < 0 ? 0 : q > top ? top : q;
      out[i] = q;
      const err = value - q / top;
      if (x + 1 < w) buf[i + 1]! += err * 0.4375;
      if (below) {
        if (x > 0) buf[i + w - 1]! += err * 0.1875;
        buf[i + w]! += err * 0.3125;
        if (x + 1 < w) buf[i + w + 1]! += err * 0.0625;
      }
    }
  }
  return out;
}

/**
 * Sobel gradient. `mag` is 0..~1.4; `bin` is the gradient direction folded into
 * four 45° sectors: 0 → horizontal gradient, 1 → down-right, 2 → vertical, 3 → down-left.
 * `yScale` corrects for samples that are not square in image space.
 */
export function sobel(
  v: Float32Array,
  w: number,
  h: number,
  yScale = 1,
): { mag: Float32Array; bin: Uint8Array } {
  const mag = new Float32Array(w * h);
  const bin = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const tl = v[i - w - 1]!, tc = v[i - w]!, tr = v[i - w + 1]!;
      const ml = v[i - 1]!, mr = v[i + 1]!;
      const bl = v[i + w - 1]!, bc = v[i + w]!, br = v[i + w + 1]!;
      const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
      const gy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * yScale;
      mag[i] = Math.hypot(gx, gy) / 4;
      let angle = Math.atan2(gy, gx);
      if (angle < 0) angle += Math.PI;
      bin[i] = Math.round(angle / (Math.PI / 4)) & 3;
    }
  }
  return { mag, bin };
}
