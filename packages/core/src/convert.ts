import { sanitizeCharset } from './charsets';
import { equalizeMap, quantize, sobel, toneLut } from './filters';
import type { AsciiFrame, ConvertEnv, GlyphSet, RasterImage, Settings } from './types';

export const MIN_COLS = 8;
export const MAX_COLS = 400;

/** Line characters by Sobel direction bin (see `sobel`). */
const EDGE_CHARS = '|/-\\';
/** Share of a cell's samples that must sit on an edge before the cell becomes a line. */
const EDGE_MIN_SHARE = 0.25;

const BRAILLE_BASE = 0x2800;
/** Unicode dot bit for the sample at [row][column] inside a 2×4 cell. */
const BRAILLE_BITS = [0x01, 0x08, 0x02, 0x10, 0x04, 0x20, 0x40, 0x80];

export function parseColor(input: string): [number, number, number] {
  let hex = input.trim().replace(/^#/, '');
  if (hex.length === 3) hex = hex.replace(/./g, '$&$&');
  if (!/^[0-9a-f]{6}$/i.test(hex)) return [0, 0, 0];
  const n = parseInt(hex, 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

export function isLight(rgb: readonly [number, number, number]): boolean {
  return rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114 > 140;
}

/**
 * Character grid for an image. `cellAspect` (about 0.5) corrects for characters
 * being taller than they are wide, so the output keeps the image's proportions.
 */
export function gridSize(
  imgW: number,
  imgH: number,
  width: number,
  cellAspect: number,
): { cols: number; rows: number } {
  const cols = Math.max(MIN_COLS, Math.min(MAX_COLS, Math.round(width) || MIN_COLS));
  const rows = Math.max(1, Math.round(cols * (imgH / imgW) * cellAspect));
  return { cols, rows };
}

/** Samples taken per character cell, horizontally and vertically. */
function subGrid(mode: Settings['mode'], glyphs?: GlyphSet): [number, number] {
  if (mode === 'braille' || mode === 'edges') return [2, 4];
  if (mode === 'shape' && glyphs) return [glyphs.gw, glyphs.gh];
  return [1, 1];
}

/** Area-average the image into sw × sh RGB samples, compositing transparency over `bg`. */
function sampleRgb(
  img: RasterImage,
  sw: number,
  sh: number,
  bg: readonly [number, number, number],
): Uint8ClampedArray {
  const { data, width: W, height: H } = img;
  const out = new Uint8ClampedArray(sw * sh * 3);
  const xEdges = new Int32Array(sw + 1);
  for (let i = 0; i <= sw; i++) xEdges[i] = Math.floor((i * W) / sw);

  for (let y = 0, o = 0; y < sh; y++) {
    const y0 = Math.min(H - 1, Math.floor((y * H) / sh));
    const y1 = Math.min(H, Math.max(y0 + 1, Math.floor(((y + 1) * H) / sh)));
    for (let x = 0; x < sw; x++, o += 3) {
      const x0 = Math.min(W - 1, xEdges[x]);
      const x1 = Math.min(W, Math.max(x0 + 1, xEdges[x + 1]));
      let r = 0, g = 0, b = 0;
      for (let py = y0; py < y1; py++) {
        let p = (py * W + x0) * 4;
        for (let px = x0; px < x1; px++, p += 4) {
          const a = data[p + 3];
          if (a === 255) {
            r += data[p];
            g += data[p + 1];
            b += data[p + 2];
          } else {
            const t = a / 255;
            r += data[p] * t + bg[0] * (1 - t);
            g += data[p + 1] * t + bg[1] * (1 - t);
            b += data[p + 2] * t + bg[2] * (1 - t);
          }
        }
      }
      const n = (x1 - x0) * (y1 - y0);
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
    }
  }
  return out;
}

/** Mean of each cell's sx × sy samples. */
function cellMeans(v: Float32Array, cols: number, rows: number, sx: number, sy: number): Float32Array {
  if (sx === 1 && sy === 1) return v;
  const out = new Float32Array(cols * rows);
  const sw = cols * sx;
  const n = sx * sy;
  for (let r = 0, i = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++, i++) {
      let sum = 0;
      for (let dy = 0; dy < sy; dy++) {
        const base = (r * sy + dy) * sw + c * sx;
        for (let dx = 0; dx < sx; dx++) sum += v[base + dx];
      }
      out[i] = sum / n;
    }
  }
  return out;
}

function cellColors(
  rgb: Uint8ClampedArray,
  cols: number,
  rows: number,
  sx: number,
  sy: number,
  boost: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(cols * rows * 3);
  const sw = cols * sx;
  const n = sx * sy;
  const k = Math.max(0, Math.min(1, boost));
  for (let row = 0, o = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++, o += 3) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < sy; dy++) {
        let p = ((row * sy + dy) * sw + col * sx) * 3;
        for (let dx = 0; dx < sx; dx++, p += 3) {
          r += rgb[p];
          g += rgb[p + 1];
          b += rgb[p + 2];
        }
      }
      r /= n;
      g /= n;
      b /= n;
      if (k > 0) {
        // Lift towards full brightness while keeping the hue; capped so sensor noise in
        // near-black cells does not turn into saturated speckle.
        const peak = Math.max(r, g, b);
        if (peak > 0) {
          const gain = Math.min(8, 1 + k * (255 / peak - 1));
          r *= gain;
          g *= gain;
          b *= gain;
        }
      }
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
    }
  }
  return out;
}

function mapRamp(
  cell: Float32Array,
  cols: number,
  rows: number,
  charset: string,
  dither: Settings['dither'],
  codes: Uint16Array,
): void {
  const idx = quantize(cell, cols, rows, charset.length, dither);
  for (let i = 0; i < codes.length; i++) codes[i] = charset.charCodeAt(idx[i]);
}

/** Replace cells that sit on a strong gradient with a line character following the edge. */
function overlayEdges(
  v: Float32Array,
  cols: number,
  rows: number,
  sx: number,
  sy: number,
  cellAspect: number,
  threshold: number,
  codes: Uint16Array,
): void {
  const sw = cols * sx;
  const sh = rows * sy;
  // Sample height ÷ sample width in image space is sx / (cellAspect × sy).
  const { mag, bin } = sobel(v, sw, sh, (cellAspect * sy) / sx);
  const need = Math.max(1, Math.round(sx * sy * EDGE_MIN_SHARE));
  // Neighbour offsets along the gradient for each direction bin. A sample only counts
  // when it is the local maximum across the edge, which keeps lines one cell thick.
  const across = [1, sw + 1, sw, sw - 1];
  const votes = new Float32Array(4);
  for (let r = 0, i = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++, i++) {
      votes.fill(0);
      let strong = 0;
      for (let dy = 0; dy < sy; dy++) {
        const base = (r * sy + dy) * sw + c * sx;
        for (let dx = 0; dx < sx; dx++) {
          const s = base + dx;
          const m = mag[s];
          if (m < threshold) continue;
          const step = across[bin[s]];
          // Out-of-range reads are undefined and compare false, so border samples pass.
          if (mag[s + step] > m || mag[s - step] >= m) continue;
          strong++;
          votes[bin[s]] += m;
        }
      }
      if (strong < need) continue;
      let best = 0;
      for (let k = 1; k < 4; k++) if (votes[k] > votes[best]) best = k;
      codes[i] = EDGE_CHARS.charCodeAt(best);
    }
  }
}

function mapBraille(
  v: Float32Array,
  cols: number,
  rows: number,
  dither: Settings['dither'],
  codes: Uint16Array,
): void {
  const sw = cols * 2;
  const dots = quantize(v, sw, rows * 4, 2, dither);
  for (let r = 0, i = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++, i++) {
      let bits = 0;
      for (let dy = 0; dy < 4; dy++) {
        const base = (r * 4 + dy) * sw + c * 2;
        if (dots[base]) bits |= BRAILLE_BITS[dy * 2];
        if (dots[base + 1]) bits |= BRAILLE_BITS[dy * 2 + 1];
      }
      codes[i] = BRAILLE_BASE | bits;
    }
  }
}

/**
 * How much matching a cell's average brightness outweighs matching its internal shape,
 * unless a glyph set is built with its own value.
 * At 1 this is a plain per-pixel distance, under which thin-stroked glyphs lose to a blank
 * cell for every mid grey (their ink is concentrated, the grey is not) and tone collapses
 * to blank-or-heavy. Weighting the mean restores a full tonal ramp in flat areas while the
 * shape term still decides between glyphs of similar weight along edges.
 */
export const DEFAULT_TONE_WEIGHT = 3;

/**
 * Turn `dims` coverage values into a match vector of `dims + 1`: each value minus the mean,
 * then the mean itself scaled by the tone weight. Squared distance between two such vectors
 * is the per-pixel distance with the mean term counted `weight` times.
 */
function toMatchVector(
  values: ArrayLike<number>,
  from: number,
  dims: number,
  weight: number,
  out: Float32Array,
  to: number,
): void {
  let mean = 0;
  for (let k = 0; k < dims; k++) mean += values[from + k];
  mean /= dims;
  for (let k = 0; k < dims; k++) out[to + k] = values[from + k] - mean;
  out[to + dims] = mean * Math.sqrt(weight * dims);
}

/**
 * Every glyph's distance to one cell, nearest first. `samples` holds the cell's gw × gh
 * brightness values. This is the search `shape` mode runs, exposed so it can be shown.
 */
export function rankGlyphs(
  samples: ArrayLike<number>,
  glyphs: GlyphSet,
  count = glyphs.chars.length,
): Array<{ char: string; index: number; distance: number }> {
  const dims = glyphs.gw * glyphs.gh;
  const stride = dims + 1;
  const target = new Float32Array(stride);
  toMatchVector(samples, 0, dims, glyphs.toneWeight, target, 0);
  const ranked = Array.from(glyphs.chars, (char, index) => {
    let distance = 0;
    for (let k = 0, off = index * stride; k < stride; k++) {
      const e = target[k] - glyphs.vectors[off + k];
      distance += e * e;
    }
    return { char, index, distance };
  });
  return ranked.sort((a, b) => a.distance - b.distance).slice(0, count);
}

/** One glyph's gw × gh ink bitmap on the 0..1 scale it is matched at (values can pass 1). */
export function glyphBitmap(glyphs: GlyphSet, index: number): Float32Array {
  const dims = glyphs.gw * glyphs.gh;
  const off = index * (dims + 1);
  const mean = glyphs.vectors[off + dims] / Math.sqrt(glyphs.toneWeight * dims);
  return Float32Array.from({ length: dims }, (_, k) => glyphs.vectors[off + k] + mean);
}

/** Pick, per cell, the glyph whose bitmap is closest to the cell's own pixels. */
function mapShapes(
  v: Float32Array,
  cols: number,
  rows: number,
  glyphs: GlyphSet,
  codes: Uint16Array,
): void {
  const { gw, gh, vectors, chars } = glyphs;
  const dims = gw * gh;
  const stride = dims + 1;
  const count = chars.length;
  const sw = cols * gw;
  const cell = new Float32Array(dims);
  const target = new Float32Array(stride);
  // Flat cells are common (backgrounds), so their answer is cached by brightness.
  const flatCache = new Int16Array(65).fill(-1);

  for (let r = 0, i = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++, i++) {
      let lo = 1, hi = 0, sum = 0;
      for (let dy = 0, k = 0; dy < gh; dy++) {
        const base = (r * gh + dy) * sw + c * gw;
        for (let dx = 0; dx < gw; dx++, k++) {
          const s = v[base + dx];
          cell[k] = s;
          sum += s;
          if (s < lo) lo = s;
          if (s > hi) hi = s;
        }
      }
      const flat = hi - lo < 0.02;
      const slot = Math.round((sum / dims) * 64);
      if (flat && flatCache[slot] >= 0) {
        codes[i] = chars.charCodeAt(flatCache[slot]);
        continue;
      }
      toMatchVector(cell, 0, dims, glyphs.toneWeight, target, 0);
      let best = 0;
      let bestDist = Infinity;
      for (let g = 0, off = 0; g < count; g++, off += stride) {
        let dist = 0;
        for (let k = 0; k < stride && dist < bestDist; k++) {
          const e = target[k] - vectors[off + k];
          dist += e * e;
        }
        if (dist < bestDist) {
          bestDist = dist;
          best = g;
        }
      }
      if (flat) flatCache[slot] = best;
      codes[i] = chars.charCodeAt(best);
    }
  }
}

/**
 * Build the lookup `shape` mode searches, from raw glyph coverage (0..1 per bitmap pixel,
 * `chars.length × gw × gh` values). Coverage is first rescaled to span the same 0..1 range
 * as the image: raw ink tops out around 40% even for the heaviest glyph, so unscaled
 * bitmaps could never match a bright cell.
 */
export function makeGlyphSet(
  chars: string,
  coverage: Float32Array,
  gw: number,
  gh: number,
  toneWeight = DEFAULT_TONE_WEIGHT,
): GlyphSet {
  const dims = gw * gh;
  const scaled = Float32Array.from(coverage);
  const peak = new Float32Array(dims);
  let globalPeak = 0;
  for (let g = 0; g < chars.length; g++) {
    for (let k = 0; k < dims; k++) {
      const value = scaled[g * dims + k];
      if (value > peak[k]) peak[k] = value;
      if (value > globalPeak) globalPeak = value;
    }
  }
  if (globalPeak > 0) {
    for (let k = 0; k < dims; k++) {
      // Positions hardly any glyph reaches keep a floor, so they add little to the
      // distance instead of amplifying anti-aliasing noise.
      const scale = Math.max(peak[k], globalPeak * 0.35);
      for (let g = 0; g < chars.length; g++) scaled[g * dims + k] /= scale;
    }
    // Then stretch so the densest glyph averages 1. Otherwise every cell brighter than
    // that glyph's mean coverage maps to it and the top of the tonal range is lost.
    let densest = 0;
    for (let g = 0; g < chars.length; g++) {
      let sum = 0;
      for (let k = 0; k < dims; k++) sum += scaled[g * dims + k];
      if (sum > densest) densest = sum;
    }
    const gain = dims / densest;
    for (let i = 0; i < scaled.length; i++) scaled[i] *= gain;
  }
  const vectors = new Float32Array(chars.length * (dims + 1));
  for (let g = 0; g < chars.length; g++) {
    toMatchVector(scaled, g * dims, dims, toneWeight, vectors, g * (dims + 1));
  }
  return { chars, gw, gh, vectors, toneWeight };
}

/** The image reduced to the samples a conversion works from. */
export interface SampleGrid {
  cols: number;
  rows: number;
  /** Samples per cell, across and down. */
  sx: number;
  sy: number;
  /** cols × sx by rows × sy samples: average colour, then brightness after the tone settings (0..1). */
  rgb: Uint8ClampedArray;
  v: Float32Array;
}

/**
 * The first half of a conversion: lay the character grid over the image, average the pixels
 * under each sample, and apply the tone settings. `convert` continues from here; it is
 * exported so the values behind any one character can be inspected.
 */
export function sampleImage(img: RasterImage, settings: Settings, env: ConvertEnv): SampleGrid {
  const { cols, rows } = gridSize(img.width, img.height, settings.width, env.cellAspect);
  const [sx, sy] = subGrid(effectiveMode(settings, env), env.glyphs);
  const sw = cols * sx;
  const sh = rows * sy;

  const bg = parseColor(settings.bg);
  const rgb = sampleRgb(img, sw, sh, bg);

  const lum = new Uint8Array(sw * sh);
  for (let i = 0, p = 0; i < lum.length; i++, p += 3) {
    lum[i] = (rgb[p] * 77 + rgb[p + 1] * 150 + rgb[p + 2] * 29) >> 8;
  }

  // On a light background ink is dark, so the ramp flips to keep the picture positive.
  const lut = toneLut({
    brightness: settings.brightness,
    contrast: settings.contrast,
    gamma: settings.gamma,
    invert: settings.invert !== isLight(bg),
  });
  const remap = settings.equalize ? equalizeMap(lum) : null;
  const v = new Float32Array(sw * sh);
  for (let i = 0; i < v.length; i++) v[i] = lut[remap ? remap[lum[i]] : lum[i]];
  return { cols, rows, sx, sy, rgb, v };
}

/** The sx × sy brightness samples under one character cell, row by row. */
export function cellSamples(grid: SampleGrid, col: number, row: number): Float32Array {
  const { sx, sy, cols, v } = grid;
  const out = new Float32Array(sx * sy);
  for (let dy = 0, k = 0; dy < sy; dy++) {
    const base = (row * sy + dy) * cols * sx + col * sx;
    for (let dx = 0; dx < sx; dx++, k++) out[k] = v[base + dx];
  }
  return out;
}

/** Shape matching needs glyph bitmaps; without them the conversion falls back to the ramp. */
function effectiveMode(settings: Settings, env: ConvertEnv): Settings['mode'] {
  const usable = env.glyphs !== undefined && env.glyphs.chars.length > 0;
  return settings.mode === 'shape' && !usable ? 'luminance' : settings.mode;
}

/** Pixels → character grid (plus per-cell colours in colour mode). */
export function convert(img: RasterImage, settings: Settings, env: ConvertEnv): AsciiFrame {
  const mode = effectiveMode(settings, env);
  const charset = sanitizeCharset(settings.charset);
  const { cols, rows, sx, sy, rgb, v } = sampleImage(img, settings, env);

  const codes = new Uint16Array(cols * rows);
  switch (mode) {
    case 'braille':
      mapBraille(v, cols, rows, settings.dither, codes);
      break;
    case 'shape':
      mapShapes(v, cols, rows, env.glyphs!, codes);
      break;
    case 'edges':
      mapRamp(cellMeans(v, cols, rows, sx, sy), cols, rows, charset, settings.dither, codes);
      overlayEdges(v, cols, rows, sx, sy, env.cellAspect, settings.edgeThreshold, codes);
      break;
    default:
      mapRamp(v, cols, rows, charset, settings.dither, codes);
  }

  const frame: AsciiFrame = { cols, rows, codes, delayMs: env.delayMs ?? 0 };
  if (settings.color) frame.colors = cellColors(rgb, cols, rows, sx, sy, settings.colorBoost);
  return frame;
}
