import { colorKey, isBlank, keyRgb } from './render';
import type { AsciiFrame } from './types';

export interface SvgStyle {
  /** Cell size and baseline in px, from the same font metrics the picture was converted with. */
  cellW: number;
  cellH: number;
  baseline: number;
  /** CSS font-family list, used for editable text. */
  fontFamily: string;
  fontWeight: number;
  fontSize: number;
  fg: string;
  bg: string;
  title?: string;
}

/**
 * Outline path data for one character drawn centred on `cx` with its baseline at `baselineY`,
 * in SVG coordinates (y grows downwards). Returns null when the font has no such glyph, and
 * an empty string for a glyph with no ink.
 */
export type GlyphOutline = (char: string, cx: number, baselineY: number) => string | null;

export interface SvgResult {
  svg: string;
  /** Characters left out because the outline font has no glyph for them. */
  missing: number;
}

/** Shade characters drawn as rectangles in outline mode, by how much of the cell they fill. */
const SHADES: Record<number, number> = { 0x2588: 1, 0x2593: 0.75, 0x2592: 0.5, 0x2591: 0.25 };

/** Braille dot bits by column and row inside the 2 × 4 cell. */
const BRAILLE_DOTS: Array<[number, number, number]> = [
  [0x01, 0, 0], [0x02, 0, 1], [0x04, 0, 2], [0x40, 0, 3],
  [0x08, 1, 0], [0x10, 1, 1], [0x20, 1, 2], [0x80, 1, 3],
];

const num = (value: number) => String(Math.round(value * 100) / 100);

const XML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
const xml = (text: string) => text.replace(/[&<>"']/g, (ch) => XML_ESCAPES[ch]);

function hex(key: number): string {
  return `#${keyRgb(key).map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** Collects path data by paint, so each colour is one element however many shapes use it. */
class Paths {
  private byPaint = new Map<string, string[]>();
  add(fill: string, d: string, opacity = 1): void {
    const paint = opacity === 1 ? `fill="${xml(fill)}"` : `fill="${xml(fill)}" fill-opacity="${opacity}"`;
    let list = this.byPaint.get(paint);
    if (!list) this.byPaint.set(paint, (list = []));
    list.push(d);
  }
  render(): string {
    let out = '';
    for (const [paint, parts] of this.byPaint) out += `<path ${paint} d="${parts.join('')}"/>\n`;
    return out;
  }
}

/**
 * A frame as an SVG document. Without `outline`, characters stay text that design tools can
 * edit, each one placed on the cell grid so a substitute font cannot shift the picture.
 * With `outline`, every character becomes a filled path and the file needs no font at all,
 * which is what print shops, cutters and embroidery software want. Braille is always drawn
 * as dots, since few fonts space braille evenly.
 */
export function frameToSvg(frame: AsciiFrame, style: SvgStyle, outline?: GlyphOutline): SvgResult {
  const { cols, rows, codes, colors } = frame;
  const { cellW, cellH, baseline } = style;
  const width = cols * cellW;
  const height = rows * cellH;
  const fillOf = (cell: number) => (colors ? hex(colorKey(colors, cell)) : style.fg);
  let missing = 0;
  let body = '';

  const braille = codes.length > 0 && codes[0] >= 0x2800 && codes[0] <= 0x28ff;
  if (braille) {
    const stepX = cellW / 2;
    const stepY = cellH / 4;
    const r = Math.min(stepX, stepY) * 0.4;
    const dots = new Paths();
    for (let row = 0, i = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++, i++) {
        const bits = codes[i] & 0xff;
        if (!bits) continue;
        let d = '';
        for (const [bit, dx, dy] of BRAILLE_DOTS) {
          if (!(bits & bit)) continue;
          const cx = col * cellW + (dx + 0.5) * stepX;
          const cy = row * cellH + (dy + 0.5) * stepY;
          d += `M${num(cx - r)} ${num(cy)}a${num(r)} ${num(r)} 0 1 0 ${num(2 * r)} 0a${num(r)} ${num(r)} 0 1 0 ${num(-2 * r)} 0`;
        }
        dots.add(fillOf(i), d);
      }
    }
    body = dots.render();
  } else if (outline) {
    const glyphs = new Paths();
    const shades = new Paths();
    // The same character in the same spot always has the same outline; most frames repeat a lot.
    const cache = new Map<string, string | null>();
    for (let row = 0, i = 0; row < rows; row++) {
      const y = row * cellH + baseline;
      for (let col = 0; col < cols; col++, i++) {
        const code = codes[i];
        if (isBlank(code)) continue;
        const shade = SHADES[code];
        if (shade !== undefined) {
          const rect = `M${num(col * cellW)} ${num(row * cellH)}h${num(cellW)}v${num(cellH)}h${num(-cellW)}z`;
          shades.add(fillOf(i), rect, shade);
          continue;
        }
        const char = String.fromCharCode(code);
        const cx = col * cellW + cellW / 2;
        const key = `${char}|${num(cx)}|${num(y)}`;
        let d = cache.get(key);
        if (d === undefined) {
          d = outline(char, cx, y);
          cache.set(key, d);
        }
        if (d === null) missing++;
        else if (d) glyphs.add(fillOf(i), d);
      }
    }
    body = shades.render() + glyphs.render();
  } else {
    const lines: string[] = [];
    for (let row = 0; row < rows; row++) {
      let line = '';
      let run = '';
      let xs: string[] = [];
      let runFill = '';
      const flush = () => {
        if (run) line += `<tspan x="${xs.join(' ')}"${colors ? ` fill="${xml(runFill)}"` : ''}>${xml(run)}</tspan>`;
        run = '';
        xs = [];
      };
      for (let col = 0, i = row * cols; col < cols; col++, i++) {
        const code = codes[i];
        // Blank cells are simply skipped: every character carries its own position.
        if (isBlank(code)) {
          flush();
          continue;
        }
        const fill = fillOf(i);
        if (fill !== runFill) {
          flush();
          runFill = fill;
        }
        run += String.fromCharCode(code);
        xs.push(num(col * cellW + cellW / 2));
      }
      flush();
      if (line) lines.push(`<text y="${num(row * cellH + baseline)}">${line}</text>`);
    }
    body =
      `<g font-family="${xml(style.fontFamily)}" font-weight="${style.fontWeight}" font-size="${num(style.fontSize)}"` +
      ` fill="${xml(style.fg)}" text-anchor="middle">\n${lines.join('\n')}\n</g>\n`;
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}" height="${num(height)}" viewBox="0 0 ${num(width)} ${num(height)}">`,
    `<title>${xml(style.title ?? 'ASCII art')}</title>`,
    `<rect width="${num(width)}" height="${num(height)}" fill="${xml(style.bg)}"/>`,
    body.trimEnd(),
    '</svg>',
    '',
  ].join('\n');
  return { svg, missing };
}
