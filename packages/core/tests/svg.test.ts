import { describe, expect, it } from 'vitest';
import { convert, frameToSvg, type AsciiFrame, type SvgStyle } from '../src';
import { env, image, settings } from './helpers';

function frameOf(lines: string[], colors?: number[]): AsciiFrame {
  const cols = lines[0].length;
  const codes = Uint16Array.from(lines.join(''), (ch) => ch.charCodeAt(0));
  return { cols, rows: lines.length, codes, colors: colors && Uint8ClampedArray.from(colors), delayMs: 0 };
}

const style: SvgStyle = {
  cellW: 6,
  cellH: 12,
  baseline: 9,
  fontFamily: '"JetBrains Mono", monospace',
  fontWeight: 700,
  fontSize: 10,
  fg: '#ffffff',
  bg: '#000000',
  title: 'a < b & c',
};

const RED = [255, 0, 0];
const BLUE = [0, 0, 255];

describe('frameToSvg as editable text', () => {
  it('sizes the document to the grid and fills the background', () => {
    const { svg } = frameToSvg(frameOf(['ab', 'cd']), style);
    expect(svg).toContain('width="12" height="24" viewBox="0 0 12 24"');
    expect(svg).toContain('<rect width="12" height="24" fill="#000000"/>');
    expect(svg).toContain('<title>a &lt; b &amp; c</title>');
  });

  it('pins every character to the centre of its cell and skips blank cells', () => {
    const { svg } = frameToSvg(frameOf(['a b', '   ', '  c']), style);
    expect(svg).toContain('<text y="9"><tspan x="3">a</tspan><tspan x="15">b</tspan></text>');
    expect(svg).toContain('<text y="33"><tspan x="15">c</tspan></text>');
    // The empty middle row produces no element at all.
    expect(svg.match(/<text /g)).toHaveLength(2);
  });

  it('keeps one run per colour and escapes markup characters', () => {
    const { svg } = frameToSvg(frameOf(['<<&'], [...RED, ...RED, ...BLUE]), style);
    expect(svg).toContain('<tspan x="3 9" fill="#ff0000">&lt;&lt;</tspan><tspan x="15" fill="#0000ff">&amp;</tspan>');
  });

  it('quotes the font list safely inside an attribute', () => {
    const { svg } = frameToSvg(frameOf(['a']), style);
    expect(svg).toContain('font-family="&quot;JetBrains Mono&quot;, monospace" font-weight="700" font-size="10"');
  });
});

describe('frameToSvg as outlines', () => {
  const calls: Array<[string, number, number]> = [];
  const outline = (char: string, cx: number, y: number) => {
    calls.push([char, cx, y]);
    return char === '?' ? null : `M${cx} ${y}h1`;
  };

  it('asks for each glyph at the centre of its cell on the baseline and merges paths by colour', () => {
    calls.length = 0;
    const { svg, missing } = frameToSvg(frameOf(['ab', ' a'], [...RED, ...BLUE, ...RED, ...RED]), style, outline);
    expect(calls).toEqual([
      ['a', 3, 9],
      ['b', 9, 9],
      ['a', 9, 21],
    ]);
    expect(missing).toBe(0);
    expect(svg).toContain('<path fill="#ff0000" d="M3 9h1M9 21h1"/>');
    expect(svg).toContain('<path fill="#0000ff" d="M9 9h1"/>');
    expect(svg).not.toContain('<text');
  });

  it('counts characters the font cannot draw instead of failing', () => {
    const { missing } = frameToSvg(frameOf(['a?a?']), style, outline);
    expect(missing).toBe(2);
  });

  it('draws shade characters as rectangles with matching opacity', () => {
    const { svg } = frameToSvg(frameOf(['█░']), style, outline);
    expect(svg).toContain('<path fill="#ffffff" d="M0 0h6v12h-6z"/>');
    expect(svg).toContain('<path fill="#ffffff" fill-opacity="0.25" d="M6 0h6v12h-6z"/>');
  });
});

describe('frameToSvg for braille', () => {
  it('draws one dot per set bit, whatever the mode', () => {
    const img = image(16, 4, (x, y) => (x < 2 && y < 2 ? 255 : 0));
    const frame = convert(img, settings({ width: 8, mode: 'braille' }), env);
    for (const outline of [undefined, () => null]) {
      const { svg } = frameToSvg(frame, style, outline);
      // The first cell has its top four dots set; every other cell is blank.
      expect(svg.match(/a1\.2 1\.2 0 1 0 2\.4 0/g)).toHaveLength(4);
      expect(svg).not.toContain('<text');
    }
  });
});
