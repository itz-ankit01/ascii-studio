import type { GlyphOutline, Settings } from '@ascii-studio/core';
import ibm400 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff?url';
import ibm700 from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-700-normal.woff?url';
import jbm400 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff?url';
import jbm700 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff?url';
import space400 from '@fontsource/space-mono/files/space-mono-latin-400-normal.woff?url';
import space700 from '@fontsource/space-mono/files/space-mono-latin-700-normal.woff?url';
import type { Font, PathCommand } from 'opentype.js';
import { FONTS } from './presets';

/**
 * Font files whose outlines can be read, by font name and weight. These are the bundled
 * fonts; a web page cannot read the files of fonts installed on the computer. The WOFF
 * versions are used because the outline reader cannot unpack WOFF2.
 */
const FILES: Record<string, Record<400 | 700, string>> = {
  'JetBrains Mono': { 400: jbm400, 700: jbm700 },
  'IBM Plex Mono': { 400: ibm400, 700: ibm700 },
  'Space Mono': { 400: space400, 700: space700 },
};

export const OUTLINE_FONTS = Object.keys(FILES);

const loaded = new Map<string, Promise<Font>>();

const num = (value: number) => String(Math.round(value * 100) / 100);

/**
 * SVG path data from glyph drawing commands. opentype.js has its own formatter, but in
 * version 2.0 it writes NaN for any coordinate carrying floating-point residue (163 plus
 * 3e-14, say), which breaks the rest of the path it lands in.
 */
export function pathData(commands: PathCommand[]): string {
  let d = '';
  for (const c of commands) {
    switch (c.type) {
      case 'M':
      case 'L':
        d += `${c.type}${num(c.x!)} ${num(c.y!)}`;
        break;
      case 'Q':
        d += `Q${num(c.x1!)} ${num(c.y1!)} ${num(c.x!)} ${num(c.y!)}`;
        break;
      case 'C':
        d += `C${num(c.x1!)} ${num(c.y1!)} ${num(c.x2!)} ${num(c.y2!)} ${num(c.x!)} ${num(c.y!)}`;
        break;
      case 'Z':
        d += 'Z';
        break;
    }
  }
  return d;
}

/** The bundled font the settings draw with, or null when it is a system font. */
export function outlineFontName(settings: Settings): string | null {
  const label = FONTS.find((font) => font.value === settings.font)?.label;
  return label && label in FILES ? label : null;
}

/** Glyph outlines for the font and weight in the settings. Loads the outline reader on first use. */
export async function glyphOutliner(settings: Settings): Promise<GlyphOutline> {
  const name = outlineFontName(settings);
  if (!name) throw new Error('Outlines need one of the bundled fonts.');
  const url = FILES[name][settings.fontWeight >= 550 ? 700 : 400];
  let font = loaded.get(url);
  if (!font) {
    font = (async () => {
      const [{ parse }, response] = await Promise.all([import('opentype.js'), fetch(url)]);
      if (!response.ok) throw new Error(`The font file could not be loaded (${response.status}).`);
      return parse(await response.arrayBuffer());
    })();
    loaded.set(url, font);
    font.catch(() => loaded.delete(url));
  }
  const ready = await font;
  const size = settings.fontSize;
  return (char, cx, baselineY) => {
    const glyph = ready.charToGlyph(char);
    if (!glyph || glyph.index === 0) return null;
    // Centred on the cell by its advance, as the canvas centres text.
    const x = cx - (glyph.advanceWidth / ready.unitsPerEm) * size / 2;
    return pathData(glyph.getPath(x, baselineY, size).commands);
  };
}
