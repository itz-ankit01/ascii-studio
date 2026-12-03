export type Mode = 'luminance' | 'edges' | 'braille' | 'shape';
export type Dither = 'none' | 'floyd' | 'ordered';

export interface Settings {
  /** Output width in characters. */
  width: number;
  /** Ramp of characters ordered from least ink to most ink. */
  charset: string;
  mode: Mode;
  invert: boolean;
  /** -1..1 */
  brightness: number;
  /** -1..1 */
  contrast: number;
  /** 0.2..3, above 1 lifts the midtones */
  gamma: number;
  /** Histogram equalisation before the tone curve. */
  equalize: boolean;
  dither: Dither;
  /** Gradient magnitude (0..1) a cell needs before `edges` mode draws a line. */
  edgeThreshold: number;
  /** Each character takes the average colour of the pixels it covers. */
  color: boolean;
  /** 0 keeps the raw pixel colour, 1 lifts every cell to full brightness. */
  colorBoost: number;
  /** CSS font-family stack. */
  font: string;
  fontWeight: number;
  /** px */
  fontSize: number;
  /** Multiple of fontSize. */
  lineHeight: number;
  /** Extra letter spacing in em. */
  spacing: number;
  /** Text colour when `color` is off. */
  fg: string;
  bg: string;
}

/** RGBA pixels, row-major — the same layout as ImageData. */
export interface RasterImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Glyph lookup used by `shape` mode. Build it with `makeGlyphSet`. */
export interface GlyphSet {
  chars: string;
  /** Bitmap size per glyph, which is also the number of image samples taken per cell. */
  gw: number;
  gh: number;
  /** chars.length × (gw × gh + 1) match values: the centred bitmap, then its weighted mean. */
  vectors: Float32Array;
  /** How many times matching average brightness counts for, against matching shape. */
  toneWeight: number;
}

export interface ConvertEnv {
  /** Cell width ÷ cell height of the font the output is rendered with (about 0.5). */
  cellAspect: number;
  /** Required for `shape` mode; without it the conversion falls back to luminance. */
  glyphs?: GlyphSet;
  delayMs?: number;
}

export interface AsciiFrame {
  cols: number;
  rows: number;
  /** cols × rows UTF-16 code units, row-major. */
  codes: Uint16Array;
  /** cols × rows × 3 RGB bytes, present in colour mode. */
  colors?: Uint8ClampedArray;
  delayMs: number;
}

/** Every exporter takes one of these; a still image is a result with one frame. */
export interface AsciiResult {
  frames: AsciiFrame[];
  cols: number;
  rows: number;
}
