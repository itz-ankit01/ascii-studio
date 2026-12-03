import type { AsciiFrame } from './types';

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface DrawOptions {
  /** Cell size in CSS px. Must come from the same font the text is drawn with. */
  cellW: number;
  cellH: number;
  /** Distance from the top of a cell to the text baseline. */
  baseline: number;
  /** CSS font shorthand, e.g. `700 12px "JetBrains Mono", monospace`. */
  font: string;
  fg: string;
  bg: string;
}

export interface HtmlStyle {
  font: string;
  fontWeight: number;
  fontSize: number;
  lineHeight: number;
  spacing: number;
  fg: string;
  bg: string;
  title?: string;
}

const CHAR_CACHE: string[] = [];
const COLOR_CACHE: string[] = [];

function charOf(code: number): string {
  return (CHAR_CACHE[code] ??= String.fromCharCode(code));
}

/** Colours are quantised to 5 bits per channel: fewer style changes and longer runs in text output. */
export function colorKey(colors: Uint8ClampedArray, cell: number): number {
  const p = cell * 3;
  return ((colors[p] >> 3) << 10) | ((colors[p + 1] >> 3) << 5) | (colors[p + 2] >> 3);
}

/** The 8-bit red, green and blue a colour key stands for. */
export function keyRgb(key: number): [number, number, number] {
  const expand = (v: number) => (v << 3) | (v >> 2);
  return [expand(key >> 10), expand((key >> 5) & 31), expand(key & 31)];
}

function cssColor(key: number): string {
  let css = COLOR_CACHE[key];
  if (!css) {
    css = `#${keyRgb(key).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    COLOR_CACHE[key] = css;
  }
  return css;
}

/** A cell with no ink: a space, or the empty braille pattern. */
export function isBlank(code: number): boolean {
  return code === 32 || code === 0x2800;
}

export function isBraille(frame: AsciiFrame): boolean {
  const code = frame.codes[0];
  return code >= 0x2800 && code <= 0x28ff;
}

export function frameToLines(frame: AsciiFrame): string[] {
  const lines: string[] = [];
  for (let r = 0; r < frame.rows; r++) {
    let line = '';
    for (let c = 0, i = r * frame.cols; c < frame.cols; c++, i++) line += charOf(frame.codes[i]);
    lines.push(line);
  }
  return lines;
}

export function frameToText(frame: AsciiFrame): string {
  return frameToLines(frame).join('\n');
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (ch) => HTML_ESCAPES[ch]);
}

/**
 * The frame as escaped HTML for the inside of a `<pre>`: one line per row, and in colour
 * mode one span per run of same-coloured characters.
 */
export function frameToHtmlBody(frame: AsciiFrame): string {
  const { cols, rows, codes, colors } = frame;
  const out: string[] = [];
  for (let r = 0; r < rows; r++) {
    let run = '';
    let runKey = -1;
    let line = '';
    const flush = () => {
      if (run) line += runKey < 0 ? run : `<span style="color:${cssColor(runKey)}">${run}</span>`;
      run = '';
    };
    for (let c = 0, i = r * cols; c < cols; c++, i++) {
      const code = codes[i];
      const ch = escapeHtml(charOf(code));
      // Blank cells show no colour, so they extend whichever run is open.
      if (colors && !isBlank(code)) {
        const key = colorKey(colors, i);
        if (key !== runKey) {
          flush();
          runKey = key;
        }
      }
      run += ch;
    }
    flush();
    out.push(line);
  }
  return out.join('\n');
}

/** A standalone HTML page that keeps the colours and type settings. */
export function frameToHtml(frame: AsciiFrame, style: HtmlStyle): string {

  const css = [
    `font:${style.fontWeight} ${style.fontSize}px/${style.lineHeight} ${style.font}`,
    `letter-spacing:${style.spacing}em`,
    `color:${style.fg}`,
    'margin:0',
    'padding:24px',
    'white-space:pre',
  ].join(';');
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(style.title ?? 'ASCII art')}</title>`,
    `<style>html{background:${style.bg}}body{margin:0;display:flex;justify-content:center}pre{${css}}</style>`,
    '</head>',
    '<body>',
    `<pre>${frameToHtmlBody(frame)}</pre>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

function drawBraille(ctx: Ctx2D, frame: AsciiFrame, o: DrawOptions): void {
  const { cols, rows, codes, colors } = frame;
  const stepX = o.cellW / 2;
  const stepY = o.cellH / 4;
  const radius = Math.min(stepX, stepY) * 0.4;
  // Below about a device pixel a circle is indistinguishable from a square, and squares are far cheaper.
  const square = radius * Math.abs(ctx.getTransform().a) < 1.25;
  // Bit → [column, row] inside the 2×4 cell.
  const dots: Array<[number, number, number]> = [
    [0x01, 0, 0], [0x02, 0, 1], [0x04, 0, 2], [0x40, 0, 3],
    [0x08, 1, 0], [0x10, 1, 1], [0x20, 1, 2], [0x80, 1, 3],
  ];
  let lastKey = -1;
  if (!colors) ctx.beginPath();
  for (let r = 0, i = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++, i++) {
      const bits = codes[i] & 0xff;
      if (!bits) continue;
      if (colors) {
        const key = colorKey(colors, i);
        if (key !== lastKey) {
          ctx.fillStyle = cssColor(key);
          lastKey = key;
        }
        ctx.beginPath();
      }
      for (const [bit, dx, dy] of dots) {
        if (!(bits & bit)) continue;
        const cx = c * o.cellW + (dx + 0.5) * stepX;
        const cy = r * o.cellH + (dy + 0.5) * stepY;
        if (square) {
          ctx.rect(cx - radius, cy - radius, radius * 2, radius * 2);
        } else {
          ctx.moveTo(cx + radius, cy);
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        }
      }
      if (colors) ctx.fill();
    }
  }
  if (!colors) ctx.fill();
}

/**
 * Paint a frame at the context's current transform. Every glyph is placed on the cell
 * grid individually, so fallback fonts with a different advance cannot shear the picture.
 */
export function drawFrame(ctx: Ctx2D, frame: AsciiFrame, o: DrawOptions): void {
  const { cols, rows, codes, colors } = frame;
  ctx.fillStyle = o.bg;
  ctx.fillRect(0, 0, cols * o.cellW, rows * o.cellH);
  ctx.fillStyle = o.fg;

  if (isBraille(frame)) {
    drawBraille(ctx, frame, o);
    return;
  }

  ctx.font = o.font;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  const half = o.cellW / 2;
  let lastKey = -1;
  for (let r = 0, i = 0; r < rows; r++) {
    const y = r * o.cellH + o.baseline;
    for (let c = 0; c < cols; c++, i++) {
      const code = codes[i];
      if (code === 32) continue;
      if (colors) {
        const key = colorKey(colors, i);
        if (key !== lastKey) {
          ctx.fillStyle = cssColor(key);
          lastKey = key;
        }
      }
      ctx.fillText(charOf(code), c * o.cellW + half, y);
    }
  }
}
