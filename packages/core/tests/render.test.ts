import { describe, expect, it } from 'vitest';
import { convert, drawFrame, frameToHtml, frameToText, type AsciiFrame, type HtmlStyle } from '../src';
import { env, image, settings } from './helpers';

const style: HtmlStyle = {
  font: 'monospace',
  fontWeight: 400,
  fontSize: 12,
  lineHeight: 1.2,
  spacing: 0,
  fg: '#ffffff',
  bg: '#000000',
};

function frameOf(lines: string[], colors?: number[]): AsciiFrame {
  const cols = lines[0].length;
  const codes = Uint16Array.from(lines.join(''), (ch) => ch.charCodeAt(0));
  return { cols, rows: lines.length, codes, colors: colors && Uint8ClampedArray.from(colors), delayMs: 0 };
}

describe('frameToText', () => {
  it('joins rows with newlines and keeps every column', () => {
    expect(frameToText(frameOf(['ab ', ' cd']))).toBe('ab \n cd');
  });
});

describe('frameToHtml', () => {
  it('escapes markup characters', () => {
    const html = frameToHtml(frameOf(['<&>"']), style);
    expect(html).toContain('<pre>&lt;&amp;&gt;&quot;</pre>');
  });

  it('wraps each run of one colour in a single span', () => {
    const red = [255, 0, 0];
    const blue = [0, 0, 255];
    const html = frameToHtml(frameOf(['aabb'], [...red, ...red, ...blue, ...blue]), style);
    expect(html).toContain('<pre><span style="color:#ff0000">aa</span><span style="color:#0000ff">bb</span></pre>');
  });

  it('lets spaces ride along with the surrounding run', () => {
    const red = [255, 0, 0];
    const green = [0, 255, 0];
    const html = frameToHtml(frameOf(['a a'], [...red, ...green, ...red]), style);
    expect(html).toContain('<pre><span style="color:#ff0000">a a</span></pre>');
  });

  it('carries the type settings and title into the page', () => {
    const html = frameToHtml(frameOf(['x']), { ...style, spacing: 0.2, title: 'cat & dog' });
    expect(html).toContain('font:400 12px/1.2 monospace');
    expect(html).toContain('letter-spacing:0.2em');
    expect(html).toContain('<title>cat &amp; dog</title>');
  });
});

describe('drawFrame', () => {
  function recorder() {
    const calls: Array<[string, ...unknown[]]> = [];
    const ctx = {
      fillStyle: '',
      font: '',
      textBaseline: '',
      textAlign: '',
      fillRect: (...a: unknown[]) => calls.push(['fillRect', ...a]),
      fillText: (...a: unknown[]) => calls.push(['fillText', ...a]),
      beginPath: () => calls.push(['beginPath']),
      moveTo: () => {},
      arc: (...a: unknown[]) => calls.push(['arc', ...a]),
      rect: (...a: unknown[]) => calls.push(['rect', ...a]),
      fill: () => calls.push(['fill']),
      getTransform: () => ({ a: 2 }),
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
  }
  const options = { cellW: 6, cellH: 12, baseline: 9, font: '12px monospace', fg: '#fff', bg: '#000' };

  it('fills the background and centres every non-blank glyph in its cell', () => {
    const { ctx, calls } = recorder();
    drawFrame(ctx, frameOf(['a b', '  c']), options);
    expect(calls[0]).toEqual(['fillRect', 0, 0, 18, 24]);
    expect(calls.filter((c) => c[0] === 'fillText')).toEqual([
      ['fillText', 'a', 3, 9],
      ['fillText', 'b', 15, 9],
      ['fillText', 'c', 15, 21],
    ]);
  });

  it('draws braille cells as dots instead of relying on a font', () => {
    const { ctx, calls } = recorder();
    const img = image(16, 4, (x, y) => (x < 2 && y === 0 ? 255 : 0));
    drawFrame(ctx, convert(img, settings({ width: 8, mode: 'braille' }), env), options);
    expect(calls.filter((c) => c[0] === 'fillText')).toHaveLength(0);
    // Top-left cell has both top dots lit: centres at a quarter and three quarters of the cell width.
    const arcs = calls.filter((c) => c[0] === 'arc');
    expect(arcs.map((c) => [c[1], c[2]])).toEqual([[1.5, 1.5], [4.5, 1.5]]);
  });
});
