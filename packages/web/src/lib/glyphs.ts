import { makeGlyphSet, sanitizeCharset, type DrawOptions, type GlyphSet, type Settings } from '@ascii-studio/core';

/** Cell geometry for a font. The same numbers size the grid and place every glyph. */
export interface Layout {
  cellW: number;
  cellH: number;
  baseline: number;
  font: string;
  /** cellW ÷ cellH */
  aspect: number;
}

interface FontMetrics {
  advance: number;
  ascent: number;
  descent: number;
}

/** Samples per glyph. Two columns stay balanced however much letter spacing is added. */
const GLYPH_W = 2;
const GLYPH_H = 4;
/** Width in px each glyph is rasterised at before it is reduced to GLYPH_W × GLYPH_H. */
const RASTER_W = 32;
/** The ink box, in cap heights above and below the baseline. */
const INK_ABOVE = 1.08;
const INK_BELOW = 0.2;

const metricsCache = new Map<string, FontMetrics>();
const glyphCache = new Map<string, GlyphSet>();
const loadedFonts = new Set<string>();
let scratch: HTMLCanvasElement | null = null;

function scratchContext(width: number, height: number): CanvasRenderingContext2D {
  scratch ??= document.createElement('canvas');
  if (scratch.width !== width || scratch.height !== height) {
    scratch.width = width;
    scratch.height = height;
  }
  return scratch.getContext('2d', { willReadFrequently: true })!;
}

/** Metrics in em units. */
function fontMetrics(family: string, weight: number): FontMetrics {
  const key = `${weight}|${family}`;
  let metrics = metricsCache.get(key);
  if (!metrics) {
    const ctx = scratchContext(RASTER_W, RASTER_W * 2);
    ctx.font = `${weight} 100px ${family}`;
    const m = ctx.measureText('M');
    metrics = {
      advance: m.width / 100,
      ascent: m.fontBoundingBoxAscent / 100,
      descent: m.fontBoundingBoxDescent / 100,
    };
    metricsCache.set(key, metrics);
  }
  return metrics;
}

export function layoutFor(s: Settings): Layout {
  const m = fontMetrics(s.font, s.fontWeight);
  const cellW = s.fontSize * (m.advance + s.spacing);
  const cellH = s.fontSize * s.lineHeight;
  // Centre the font's own line box in the cell, as CSS line-height does.
  const baseline = (cellH - (m.ascent + m.descent) * s.fontSize) / 2 + m.ascent * s.fontSize;
  return { cellW, cellH, baseline, font: `${s.fontWeight} ${s.fontSize}px ${s.font}`, aspect: cellW / cellH };
}

export function drawOptions(s: Settings, layout: Layout = layoutFor(s)): DrawOptions {
  return { cellW: layout.cellW, cellH: layout.cellH, baseline: layout.baseline, font: layout.font, fg: s.fg, bg: s.bg };
}

/**
 * Wait until the font is usable on a canvas. Canvas text never waits for a web font, so
 * measuring or drawing before this resolves silently uses the fallback and misaligns the grid.
 * Returns true when cached measurements were discarded.
 */
export async function ensureFont(s: Settings): Promise<boolean> {
  const key = `${s.fontWeight}|${s.font}|${s.charset}`;
  if (loadedFonts.has(key)) return false;
  try {
    await document.fonts.load(`${s.fontWeight} 16px ${s.font}`, `M${s.charset}`);
  } catch {
    // An unloadable font falls back to the next family in the stack.
  }
  loadedFonts.add(key);
  metricsCache.clear();
  glyphCache.clear();
  return true;
}

/**
 * Coverage bitmaps for every character of the charset, as drawn by the current font.
 *
 * Each glyph is rasterised over the font's ink box (just above cap height to just below the
 * baseline, one advance wide), not the whole line cell. The gaps between lines and letters
 * are space no glyph can fill, so comparing them against the image would only reward the
 * few characters that overshoot, like $ and |.
 */
export function glyphSetFor(s: Settings, toneWeight?: number): GlyphSet {
  const chars = Array.from(new Set(sanitizeCharset(s.charset))).join('');
  const key = [s.font, s.fontWeight, chars, toneWeight ?? ''].join('|');
  let set = glyphCache.get(key);
  if (set) return set;

  const metrics = fontMetrics(s.font, s.fontWeight);
  const fontSize = RASTER_W / metrics.advance;
  const font = `${s.fontWeight} ${fontSize}px ${s.font}`;
  const probe = scratchContext(RASTER_W, RASTER_W * 2);
  probe.font = font;
  const capHeight = probe.measureText('H').actualBoundingBoxAscent || fontSize * 0.7;
  const baseline = Math.round(capHeight * INK_ABOVE);
  const width = RASTER_W;
  const height = Math.max(GLYPH_H, Math.round(capHeight * (INK_ABOVE + INK_BELOW)));
  const ctx = scratchContext(width, height);
  const dims = GLYPH_W * GLYPH_H;
  const coverage = new Float32Array(chars.length * dims);

  for (let g = 0; g < chars.length; g++) {
    ctx.clearRect(0, 0, width, height);
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#fff';
    ctx.fillText(chars[g], width / 2, baseline);
    const { data } = ctx.getImageData(0, 0, width, height);
    for (let gy = 0; gy < GLYPH_H; gy++) {
      const y0 = Math.floor((gy * height) / GLYPH_H);
      const y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * height) / GLYPH_H));
      for (let gx = 0; gx < GLYPH_W; gx++) {
        const x0 = (gx * width) / GLYPH_W;
        const x1 = ((gx + 1) * width) / GLYPH_W;
        let sum = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += data[(y * width + x) * 4 + 3];
        coverage[g * dims + gy * GLYPH_W + gx] = sum / (255 * (x1 - x0) * (y1 - y0));
      }
    }
  }

  set = makeGlyphSet(chars, coverage, GLYPH_W, GLYPH_H, toneWeight);
  glyphCache.set(key, set);
  return set;
}
