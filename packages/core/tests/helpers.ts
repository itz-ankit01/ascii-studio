import { DEFAULT_SETTINGS, frameToLines, type AsciiFrame, type RasterImage, type Settings } from '../src';

type Rgba = [number, number, number, number?];

/** Build an image from a per-pixel function returning a grey level or an RGB(A) tuple. */
export function image(width: number, height: number, pixel: (x: number, y: number) => number | Rgba): RasterImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0, p = 0; y < height; y++) {
    for (let x = 0; x < width; x++, p += 4) {
      const value = pixel(x, y);
      const [r, g, b, a = 255] = typeof value === 'number' ? [value, value, value] : value;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = b;
      data[p + 3] = a;
    }
  }
  return { data, width, height };
}

/** Neutral settings: no tone changes, monochrome, the 10-step ramp. */
export function settings(overrides: Partial<Settings> = {}): Settings {
  return {
    ...DEFAULT_SETTINGS,
    charset: ' .:-=+*#%@',
    contrast: 0,
    color: false,
    ...overrides,
  };
}

export const env = { cellAspect: 0.5 };

export function text(frame: AsciiFrame): string {
  return frameToLines(frame).join('\n');
}
