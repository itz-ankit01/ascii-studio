declare module 'opentype.js' {
  export interface PathCommand {
    type: 'M' | 'L' | 'C' | 'Q' | 'Z';
    x?: number;
    y?: number;
    x1?: number;
    y1?: number;
    x2?: number;
    y2?: number;
  }
  export interface PathData {
    commands: PathCommand[];
  }
  export interface Glyph {
    /** 0 is the "missing glyph" box. */
    index: number;
    advanceWidth: number;
    getPath(x: number, y: number, fontSize: number): PathData;
  }
  export interface Font {
    unitsPerEm: number;
    hasChar(char: string): boolean;
    charToGlyph(char: string): Glyph;
  }
  export function parse(buffer: ArrayBuffer): Font;
}
