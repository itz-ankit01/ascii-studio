import { describe, expect, it } from 'vitest';
import {
  CHARSETS,
  cellSamples,
  convert,
  equalizeMap,
  glyphBitmap,
  gridSize,
  makeGlyphSet,
  parseColor,
  rankGlyphs,
  sampleImage,
  toneLut,
} from '../src';
import { env, image, settings, text } from './helpers';

const gradient = image(100, 20, (x) => Math.floor(x * 2.56));

describe('gridSize', () => {
  it('halves the row count so characters twice as tall as wide keep the picture square', () => {
    expect(gridSize(200, 200, 100, 0.5)).toEqual({ cols: 100, rows: 50 });
    expect(gridSize(200, 100, 100, 0.5)).toEqual({ cols: 100, rows: 25 });
  });

  it('follows the measured cell aspect of the output font', () => {
    expect(gridSize(300, 300, 60, 0.6).rows).toBe(36);
  });

  it('clamps the width and never returns zero rows', () => {
    expect(gridSize(1000, 1, 2, 0.5)).toEqual({ cols: 8, rows: 1 });
    expect(gridSize(10, 10, 9999, 0.5).cols).toBe(400);
  });
});

describe('luminance mode', () => {
  it('maps dark to sparse and bright to dense characters', () => {
    expect(text(convert(gradient, settings({ width: 10 }), env))).toBe(' .:-=+*#%@');
  });

  it('reverses the ramp when inverted', () => {
    expect(text(convert(gradient, settings({ width: 10, invert: true }), env))).toBe('@%#*+=-:. ');
  });

  it('flips on a light background so dark ink still draws a positive picture', () => {
    expect(text(convert(gradient, settings({ width: 10, bg: '#ffffff' }), env))).toBe('@%#*+=-:. ');
    expect(text(convert(gradient, settings({ width: 10, bg: '#ffffff', invert: true }), env))).toBe(' .:-=+*#%@');
  });

  it('upsamples images smaller than the grid without leaving holes', () => {
    const tiny = image(4, 4, (x) => (x < 2 ? 0 : 255));
    const frame = convert(tiny, settings({ width: 16 }), env);
    expect(frame.rows).toBe(8);
    expect(text(frame).split('\n')[0]).toBe('        @@@@@@@@');
  });

  it('composites transparent pixels over the background colour', () => {
    const clear = image(32, 8, () => [255, 255, 255, 0]);
    expect(text(convert(clear, settings({ width: 8 }), env))).toBe('        ');
    expect(text(convert(clear, settings({ width: 8, bg: '#fff', invert: true }), env))).toBe('@@@@@@@@');
  });

  it('falls back to the classic ramp when the charset is empty', () => {
    const frame = convert(gradient, settings({ width: 10, charset: '' }), env);
    for (const code of frame.codes) expect(CHARSETS.classic).toContain(String.fromCharCode(code));
  });
});

describe('tone', () => {
  it('is the identity curve at neutral settings', () => {
    const lut = toneLut({ brightness: 0, contrast: 0, gamma: 1, invert: false });
    expect(lut[0]).toBe(0);
    expect(lut[255]).toBe(1);
    expect(lut[128]).toBeCloseTo(128 / 255, 5);
  });

  it('stays monotonic and inside 0..1 at extreme settings', () => {
    const lut = toneLut({ brightness: 0.7, contrast: 0.9, gamma: 2.5, invert: false });
    for (let i = 1; i < 256; i++) {
      expect(lut[i]).toBeGreaterThanOrEqual(lut[i - 1]);
      expect(lut[i]).toBeLessThanOrEqual(1);
    }
  });

  it('equalisation stretches a narrow range across the whole scale', () => {
    const map = equalizeMap(Uint8Array.from([100, 101, 102, 103]));
    expect(map[100]).toBe(0);
    expect(map[103]).toBe(255);
    expect(map[101]).toBeGreaterThan(0);
    expect(map[101]).toBeLessThan(map[102]);
  });

  it('equalisation leaves a flat image alone', () => {
    const map = equalizeMap(Uint8Array.from([80, 80, 80]));
    expect(map[80]).toBe(80);
  });
});

describe('dithering', () => {
  const grey = image(80, 80, () => 128);
  const inked = (dither: 'none' | 'floyd' | 'ordered') => {
    const frame = convert(grey, settings({ width: 40, charset: ' #', dither }), env);
    return Array.from(frame.codes).filter((c) => c === 35).length / frame.codes.length;
  };

  it('renders mid grey as one flat character without dithering', () => {
    expect(inked('none')).toBe(1);
  });

  it('keeps the average tone with error diffusion', () => {
    expect(inked('floyd')).toBeGreaterThan(0.45);
    expect(inked('floyd')).toBeLessThan(0.55);
  });

  it('keeps the average tone with ordered dithering', () => {
    expect(inked('ordered')).toBeGreaterThan(0.4);
    expect(inked('ordered')).toBeLessThan(0.6);
  });
});

describe('braille mode', () => {
  it('sets the Unicode dot that matches each sample position', () => {
    // Eight cells of 2×4 samples; cell k lights only its k-th sample (row-major).
    const img = image(16, 4, (x, y) => (y * 2 + (x % 2) === Math.floor(x / 2) ? 255 : 0));
    const frame = convert(img, settings({ width: 8, mode: 'braille' }), env);
    expect(frame.rows).toBe(1);
    expect(Array.from(frame.codes, (c) => c - 0x2800)).toEqual([0x01, 0x08, 0x02, 0x10, 0x04, 0x20, 0x40, 0x80]);
  });

  it('uses the blank braille cell rather than a space, so columns stay aligned', () => {
    const frame = convert(image(16, 4, () => 0), settings({ width: 8, mode: 'braille' }), env);
    expect(text(frame)).toBe('⠀'.repeat(8));
  });
});

describe('edges mode', () => {
  const edge = (pixel: (x: number, y: number) => number) =>
    text(convert(image(64, 128, pixel), settings({ width: 16, mode: 'edges' }), env));

  it('draws vertical boundaries with |', () => {
    const out = edge((x) => (x < 32 ? 0 : 255));
    expect(out.split('\n')[8]).toContain('|');
    expect(out).not.toMatch(/[-/\\]/);
  });

  it('draws horizontal boundaries with -', () => {
    const out = edge((_, y) => (y < 64 ? 0 : 255));
    expect(out).toContain('-');
    expect(out).not.toMatch(/[|/\\]/);
  });

  it('follows the slope of diagonals', () => {
    const falling = edge((x, y) => (x > y - 32 ? 255 : 0));
    expect(falling).toContain('\\');
    expect(falling).not.toContain('/');
    const rising = edge((x, y) => (x + y > 96 ? 255 : 0));
    expect(rising).toContain('/');
    expect(rising).not.toContain('\\');
  });

  it('leaves flat areas to the luminance ramp', () => {
    expect(edge(() => 255)).toMatch(/^[@\n]+$/);
  });
});

describe('shape mode', () => {
  const coverage = Float32Array.from([
    0, 0, 0, 0, // blank
    1, 0, 1, 0, // left bar
    0, 1, 0, 1, // right bar
    1, 1, 1, 1, // full block
  ]);
  const glyphs = makeGlyphSet(' LR#', coverage, 2, 2);
  // Cells are 4 px wide: two black, two white, two lit on the left, two lit on the right.
  const img = image(32, 8, (x) => {
    const cell = Math.floor(x / 4);
    const leftHalf = x % 4 < 2;
    if (cell < 2) return 0;
    if (cell < 4) return 255;
    return (cell < 6 ? leftHalf : !leftHalf) ? 255 : 0;
  });

  it('picks the glyph whose shape fits the cell, not just its brightness', () => {
    const frame = convert(img, settings({ width: 8, mode: 'shape' }), { ...env, glyphs });
    expect(text(frame)).toBe('  ##LLRR');
  });

  it('falls back to luminance when no glyph bitmaps are supplied', () => {
    const frame = convert(img, settings({ width: 8, mode: 'shape' }), env);
    expect(text(frame)).toBe('  @@++++');
  });

  it('stretches faint glyph bitmaps so the heaviest glyph still matches white', () => {
    // Real glyphs cover well under half their cell; unscaled, mid grey would be the closest match.
    const faint = makeGlyphSet(' :#', Float32Array.from([0, 0, 0, 0, 0.2, 0.2, 0.2, 0.2, 0.4, 0.4, 0.4, 0.4]), 2, 2);
    const ramp = image(96, 8, (x) => (x < 32 ? 0 : x < 64 ? 128 : 255));
    const frame = convert(ramp, settings({ width: 12, mode: 'shape' }), { ...env, glyphs: faint });
    expect(text(frame)).toBe('    ::::####');
  });

  it('keeps a tonal ramp in flat areas instead of collapsing to blank or heavy', () => {
    // A thin stroke: all of its ink in one of four positions. Per-pixel distance alone
    // would call a blank cell the better match for mid grey.
    const thin = makeGlyphSet(' |#', Float32Array.from([0, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0.5, 0.5]), 2, 2);
    const grey = image(32, 8, () => 128);
    const frame = convert(grey, settings({ width: 8, mode: 'shape' }), { ...env, glyphs: thin });
    expect(text(frame)).toBe('||||||||');
  });
});

describe('inspecting a conversion', () => {
  const coverage = Float32Array.from([0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1]);
  const glyphs = makeGlyphSet(' LR#', coverage, 2, 2);
  // Cell 4 of 8 is lit on its left half only.
  const img = image(32, 8, (x) => (Math.floor(x / 4) === 4 && x % 4 < 2 ? 255 : 0));
  const shape = settings({ width: 8, mode: 'shape' });

  it('exposes the samples under a cell', () => {
    const grid = sampleImage(img, shape, { ...env, glyphs });
    expect([grid.cols, grid.rows, grid.sx, grid.sy]).toEqual([8, 1, 2, 2]);
    expect(Array.from(cellSamples(grid, 4, 0))).toEqual([1, 0, 1, 0]);
    expect(Array.from(cellSamples(grid, 0, 0))).toEqual([0, 0, 0, 0]);
  });

  it('ranks glyphs nearest first, and its winner is the character convert picks', () => {
    const grid = sampleImage(img, shape, { ...env, glyphs });
    const ranked = rankGlyphs(cellSamples(grid, 4, 0), glyphs);
    expect(ranked.map((entry) => entry.char).join('')).toBe('L #R');
    expect(ranked[0].distance).toBe(0);
    expect(text(convert(img, shape, { ...env, glyphs }))[4]).toBe(ranked[0].char);
    expect(rankGlyphs(cellSamples(grid, 4, 0), glyphs, 2)).toHaveLength(2);
  });

  it('gives back each glyph bitmap on the scale it is matched at', () => {
    // Rebuilt from 32-bit match values, so compare to three decimal places.
    const rounded = (index: number) => Array.from(glyphBitmap(glyphs, index), (value) => Math.round(value * 1000) / 1000 + 0);
    expect(rounded(1)).toEqual([1, 0, 1, 0]);
    expect(rounded(3)).toEqual([1, 1, 1, 1]);
  });

  it('lets a glyph set weight tone differently, which changes what wins', () => {
    // Mid grey against a thin stroke and a blank: by plain per-pixel distance the blank is nearer.
    const thin = Float32Array.from([0, 0, 0, 0, 1, 0, 0, 0, 0.5, 0.5, 0.5, 0.5]);
    const grey = [0.5, 0.5, 0.5, 0.5];
    expect(rankGlyphs(grey, makeGlyphSet(' |#', thin, 2, 2, 1))[0].char).toBe(' ');
    expect(rankGlyphs(grey, makeGlyphSet(' |#', thin, 2, 2, 3))[0].char).toBe('|');
  });
});

describe('colour', () => {
  const halves = image(32, 8, (x) => (x < 16 ? [200, 20, 20] : [20, 20, 200]));

  it('gives each cell the average colour of the pixels it covers', () => {
    const frame = convert(halves, settings({ width: 8, color: true, colorBoost: 0 }), env);
    expect(Array.from(frame.colors!.slice(0, 3))).toEqual([200, 20, 20]);
    expect(Array.from(frame.colors!.slice(-3))).toEqual([20, 20, 200]);
  });

  it('omits colours in monochrome mode', () => {
    expect(convert(halves, settings({ width: 8 }), env).colors).toBeUndefined();
  });

  it('boost brightens a colour without changing its hue', () => {
    const frame = convert(halves, settings({ width: 8, color: true, colorBoost: 1 }), env);
    expect(Array.from(frame.colors!.slice(0, 3))).toEqual([255, 26, 26]);
  });

  it('parses short and long hex colours', () => {
    expect(parseColor('#fff')).toEqual([255, 255, 255]);
    expect(parseColor('#0a141e')).toEqual([10, 20, 30]);
    expect(parseColor('nonsense')).toEqual([0, 0, 0]);
  });
});

describe('fixed image snapshot', () => {
  // A lit sphere on a dark ground: smooth gradients, a hard silhouette and a highlight.
  const sphere = image(120, 120, (x, y) => {
    const dx = (x - 60) / 50;
    const dy = (y - 60) / 50;
    const d2 = dx * dx + dy * dy;
    if (d2 > 1) return 12;
    const z = Math.sqrt(1 - d2);
    const light = Math.max(0, -0.5 * dx - 0.5 * dy + 0.7 * z);
    return Math.round(20 + 235 * light);
  });

  it.each(['luminance', 'edges', 'braille'] as const)('%s', (mode) => {
    expect(text(convert(sphere, settings({ width: 40, mode, charset: CHARSETS.classic }), env))).toMatchSnapshot();
  });

  it('luminance with error diffusion', () => {
    expect(text(convert(sphere, settings({ width: 40, dither: 'floyd' }), env))).toMatchSnapshot();
  });
});
