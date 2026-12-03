import {
  CHARSETS,
  DEFAULT_TONE_WEIGHT,
  cellSamples,
  frameToLines,
  glyphBitmap,
  rankGlyphs,
  sanitizeCharset,
  sobel,
  type Settings,
} from '@ascii-studio/core';
import { useMemo, useState } from 'react';
import { Segmented, Slider, Toggle } from '../components/ui';
import {
  AsciiView,
  BASE,
  Figure,
  Glyph,
  Patch,
  Readout,
  Squares,
  busiestCell,
  cellNearLevel,
  useConversion,
  useSelection,
  type Source,
} from './lab';

const percent = (value: number) => `${Math.round(value * 100)}%`;

/** Figure 1: grid, cell aspect and the brightness ramp. */
export function RampFigure({ source }: { source: Source }) {
  const [width, setWidth] = useState(56);
  const [corrected, setCorrected] = useState(true);
  const settings: Settings = useMemo(() => ({ ...BASE, width, mode: 'luminance' }), [width]);
  // Without the correction every pixel row becomes a character row, and characters are twice as tall.
  const conversion = useConversion(source, settings, { cellAspect: corrected ? undefined : 1 });
  const { frame, grid } = conversion;
  const [cell, select] = useSelection(grid, cellNearLevel(grid, 0.55));

  const ramp = sanitizeCharset(settings.charset);
  const level = grid.v[cell.row * grid.cols + cell.col];
  const index = Math.min(ramp.length - 1, Math.floor(level * ramp.length));
  const char = String.fromCharCode(frame.codes[cell.row * frame.cols + cell.col]);

  return (
    <Figure
      number={1}
      view={
        <AsciiView
          frame={frame}
          settings={settings}
          selected={cell}
          onSelect={select}
          label="The picture drawn with the brightness ramp"
        />
      }
      caption={
        <>
          The brightness ramp. Point at any character to see the pixels it stands for. Turn the cell correction off to
          see what happens when rows are counted as if characters were square.
        </>
      }
    >
      <Readout label="Under this character">
        <div className="flex items-center gap-3">
          <Patch source={source} grid={grid} cell={cell} />
          <div className="leading-relaxed text-soft">
            average brightness
            <div className="text-lg font-bold text-ink">{percent(level)}</div>
          </div>
        </div>
      </Readout>
      <Readout label={`The ramp: ${ramp.length} characters, sparse to dense`}>
        <div className="flex flex-wrap gap-1" role="img" aria-label={`Character ${index + 1} of ${ramp.length} is chosen: ${char}`}>
          {Array.from(ramp, (ch, i) => (
            <span
              key={i}
              className={`grid h-7 w-5 place-items-center rounded-[2px] border text-[15px] font-bold ${
                i === index ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-black text-soft'
              }`}
            >
              {ch === ' ' ? '␣' : ch}
            </span>
          ))}
        </div>
        <p className="mt-2 leading-relaxed text-muted">
          {percent(level)} of the way along {ramp.length} characters is number {index + 1}.
        </p>
      </Readout>
      <Slider label="Width" value={width} min={24} max={110} step={2} format={(v) => `${v} cols`} onChange={setWidth} />
      <Toggle label="Correct for tall characters" checked={corrected} onChange={setCorrected} />
      <p className="leading-relaxed text-muted">
        {frame.cols} × {frame.rows} characters for a {source.image.width} × {source.image.height} picture.
      </p>
    </Figure>
  );
}

/** Figure 2: why shape matters. Two cells the ramp treats alike, with differently placed light. */
export function TwinsFigure({ source }: { source: Source }) {
  const shape: Settings = useMemo(() => ({ ...BASE, width: 64, charset: CHARSETS.ascii, mode: 'shape' }), []);
  const ramp: Settings = useMemo(() => ({ ...BASE, width: 64, mode: 'luminance' }), []);
  const { grid, glyphs } = useConversion(source, shape);
  const ramped = useConversion(source, ramp);

  // Of the mid-grey cells that get the same ramp character, the pair whose light is laid out
  // most differently and whose shape matches differ.
  const pair = useMemo(() => {
    if (!glyphs) return null;
    const cells: Array<{
      col: number;
      row: number;
      mean: number;
      values: Float32Array;
      ramp: number;
      shape: string;
      index: number;
      distance: number;
    }> = [];
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < grid.cols; col++) {
        const values = cellSamples(grid, col, row);
        const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
        if (mean < 0.25 || mean > 0.75) continue;
        const nearest = rankGlyphs(values, glyphs, 1)[0];
        cells.push({
          col,
          row,
          mean,
          values,
          ramp: ramped.frame.codes[row * ramped.frame.cols + col],
          shape: nearest.char,
          index: nearest.index,
          distance: nearest.distance,
        });
      }
    }
    let best: [number, number] | null = null;
    let bestScore = 0;
    const stride = Math.max(1, Math.floor(cells.length / 500));
    for (let a = 0; a < cells.length; a += stride) {
      for (let b = a + 1; b < cells.length; b += stride) {
        const [p, q] = [cells[a], cells[b]];
        if (p.ramp !== q.ramp || p.shape === q.shape || Math.abs(p.mean - q.mean) > 0.03) continue;
        let difference = 0;
        for (let k = 0; k < p.values.length; k++) difference += (p.values[k] - q.values[k]) ** 2;
        // Prefer pairs whose chosen glyphs also fit them closely, so the example is a clear one.
        const score = difference - 2 * (p.distance + q.distance);
        if (score > bestScore) {
          bestScore = score;
          best = [a, b];
        }
      }
    }
    return best ? [cells[best[0]], cells[best[1]]] : null;
  }, [grid, glyphs, ramped]);

  return (
    <Figure
      number={2}
      caption={
        <>
          Two cells from the picture with nearly the same average brightness, so the ramp gives them the same character.
          Their light falls in different places, and shape matching gives each the character whose ink map, shown beside
          it, has the same layout.
        </>
      }
      view={
        pair ? (
          <div className="grid gap-6 sm:grid-cols-2">
            {pair.map((cell, i) => (
              <div key={i} className="space-y-3 font-mono text-xs">
                <div className="flex items-end gap-3">
                  <Patch source={source} grid={grid} cell={cell} size={72} />
                  <Squares values={cell.values} columns={grid.sx} size={22} label="The cell's eight brightness samples" />
                </div>
                <div className="text-soft">average brightness {percent(cell.mean)}</div>
                <div className="flex items-center gap-6">
                  <span className="flex items-center gap-2 text-muted">
                    ramp <Glyph char={String.fromCharCode(cell.ramp)} dim />
                  </span>
                  <span className="flex items-center gap-2 text-muted">
                    shape <Glyph char={cell.shape} />
                    <Squares
                      values={glyphBitmap(glyphs!, cell.index)}
                      columns={grid.sx}
                      size={9}
                      label={`Ink map of ${cell.shape}`}
                    />
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="font-mono text-xs text-muted">This picture has no two mid-grey cells that show the difference. Try another.</p>
        )
      }
    />
  );
}

/** Figure 3: the shape match, cell by cell, with the tone weight exposed. */
export function ShapeFigure({ source }: { source: Source }) {
  const [toneWeight, setToneWeight] = useState(DEFAULT_TONE_WEIGHT);
  const [view, setView] = useState<'shape' | 'ramp'>('shape');
  const shape: Settings = useMemo(() => ({ ...BASE, width: 64, charset: CHARSETS.ascii, mode: 'shape' }), []);
  const ramp: Settings = useMemo(() => ({ ...BASE, width: 64, charset: CHARSETS.ascii, mode: 'luminance' }), []);
  const shaped = useConversion(source, shape, { toneWeight });
  const ramped = useConversion(source, ramp);
  const { grid, glyphs } = shaped;
  const [cell, select] = useSelection(grid, busiestCell(grid));
  const shown = view === 'shape' ? shaped : ramped;

  if (!glyphs) return null;
  const samples = cellSamples(grid, cell.col, cell.row);
  const ranked = rankGlyphs(samples, glyphs, 4);

  return (
    <Figure
      number={3}
      view={
        <AsciiView
          frame={shown.frame}
          settings={view === 'shape' ? shape : ramp}
          selected={cell}
          onSelect={select}
          label={view === 'shape' ? 'The picture drawn by shape matching' : 'The same picture and characters drawn with the ramp'}
        />
      }
      caption={
        <>
          Shape matching with all 95 printable ASCII characters. Point at a cell to see its eight samples and the four
          glyphs nearest to them. Lower the tone weight to see why brightness has to count for more than shape.
        </>
      }
    >
      <Segmented
        label="Draw with"
        hideLabel
        value={view}
        options={[
          { value: 'shape', label: 'Shape match' },
          { value: 'ramp', label: 'Ramp' },
        ]}
        onChange={setView}
      />
      <Readout label="This cell, as 2 × 4 samples">
        <div className="flex items-end gap-3">
          <Patch source={source} grid={grid} cell={cell} size={56} />
          <Squares values={samples} columns={grid.sx} size={18} label="The cell's eight brightness samples" />
        </div>
      </Readout>
      <Readout label="Nearest glyphs, and their ink maps">
        <ol className="space-y-1.5">
          {ranked.map((entry, i) => (
            <li key={entry.index} className="flex items-center gap-2.5">
              <Glyph char={entry.char} dim={i > 0} />
              <Squares
                values={glyphBitmap(glyphs, entry.index)}
                columns={glyphs.gw}
                size={9}
                label={`Ink map of ${entry.char === ' ' ? 'space' : entry.char}`}
              />
              <span className={i === 0 ? 'text-accent' : 'text-muted'}>
                {i === 0 ? 'chosen, ' : ''}distance {entry.distance.toFixed(2)}
              </span>
            </li>
          ))}
        </ol>
      </Readout>
      <Slider
        label="Tone weight"
        value={toneWeight}
        min={1}
        max={8}
        step={0.5}
        format={(v) => `${v}×`}
        onChange={setToneWeight}
      />
    </Figure>
  );
}

/** Figure 4: edge tracing. */
export function EdgesFigure({ source }: { source: Source }) {
  const [threshold, setThreshold] = useState(0.16);
  const settings: Settings = useMemo(
    () => ({ ...BASE, width: 64, mode: 'edges', charset: ' .:', edgeThreshold: threshold }),
    [threshold],
  );
  const { frame, grid, cellAspect } = useConversion(source, settings);
  // The same gradient the converter computes, kept to show what each sample voted for.
  const gradient = useMemo(
    () => sobel(grid.v, grid.cols * grid.sx, grid.rows * grid.sy, (cellAspect * grid.sy) / grid.sx),
    [grid, cellAspect],
  );
  const [cell, select] = useSelection(grid, busiestCell(grid));
  const lines = '|/-\\';

  const samples = cellSamples(grid, cell.col, cell.row);
  // The converter's own rule: a sample counts when it clears the threshold and is the
  // strongest point across the edge, which is what keeps lines one character thick.
  const sw = grid.cols * grid.sx;
  const across = [1, sw + 1, sw, sw - 1];
  const marks: Array<string | null> = [];
  for (let dy = 0; dy < grid.sy; dy++) {
    for (let dx = 0; dx < grid.sx; dx++) {
      const index = (cell.row * grid.sy + dy) * sw + cell.col * grid.sx + dx;
      const strength = gradient.mag[index];
      const step = across[gradient.bin[index]];
      const counts = strength >= threshold && !(gradient.mag[index + step] > strength || gradient.mag[index - step] >= strength);
      marks.push(counts ? lines[gradient.bin[index]] : null);
    }
  }
  const counted = marks.filter(Boolean).length;
  const char = frameToLines(frame)[cell.row][cell.col];

  return (
    <Figure
      number={4}
      view={<AsciiView frame={frame} settings={settings} selected={cell} onSelect={select} label="The picture with edges traced" />}
      caption={
        <>
          Edge tracing. Where the brightness changes sharply, a line character is drawn across the change; everywhere
          else gets a faint ramp. Raise the threshold to keep only the strongest edges.
        </>
      }
    >
      <Readout label="This cell's samples, and the edges found in them">
        <div className="flex items-end gap-3">
          <Patch source={source} grid={grid} cell={cell} size={56} />
          <Squares values={samples} columns={grid.sx} size={22} marks={marks} label="Samples with detected edge directions" />
          <span className="flex items-center gap-2 text-muted">
            → <Glyph char={char} />
          </span>
        </div>
        <p className="mt-2 leading-relaxed text-muted">
          {counted} of 8 samples sit on an edge; a line needs 2.
        </p>
      </Readout>
      <Slider
        label="Edge threshold"
        value={threshold}
        min={0.04}
        max={0.5}
        step={0.01}
        format={(v) => v.toFixed(2)}
        onChange={setThreshold}
      />
    </Figure>
  );
}

/** Figure 5: Braille, one dot per sample. */
export function BrailleFigure({ source }: { source: Source }) {
  const [dither, setDither] = useState<Settings['dither']>('floyd');
  const settings: Settings = useMemo(() => ({ ...BASE, width: 64, mode: 'braille', dither }), [dither]);
  const { frame, grid } = useConversion(source, settings);
  const [cell, select] = useSelection(grid, busiestCell(grid));
  const code = frame.codes[cell.row * frame.cols + cell.col];
  // Unicode numbers the dots down the left column, then the right, with the bottom pair last.
  const order = [0x01, 0x08, 0x02, 0x10, 0x04, 0x20, 0x40, 0x80];
  const dots = order.map((bit) => (code & bit ? 1 : 0));

  return (
    <Figure
      number={5}
      view={<AsciiView frame={frame} settings={settings} selected={cell} onSelect={select} label="The picture drawn in Braille" />}
      caption={
        <>
          Braille. Each character is a 2 × 4 grid of dots, and every dot is one sample, set or not. Diffusion spreads
          the rounding error to neighbouring dots so grey survives as a density of dots.
        </>
      }
    >
      <Readout label="This cell: samples, dots, character">
        <div className="flex items-end gap-3">
          <Squares values={cellSamples(grid, cell.col, cell.row)} columns={2} size={18} label="The cell's eight brightness samples" />
          <span className="text-muted">→</span>
          <Squares values={dots} columns={2} size={18} label="Which of the eight dots are set" />
          <span className="text-muted">→</span>
          <Glyph char={String.fromCharCode(code)} />
        </div>
        <p className="mt-2 leading-relaxed text-muted">U+{code.toString(16).toUpperCase().padStart(4, '0')}</p>
      </Readout>
      <Segmented
        label="Dither"
        value={dither}
        options={[
          { value: 'none', label: 'Off' },
          { value: 'floyd', label: 'Diffuse' },
          { value: 'ordered', label: 'Ordered' },
        ]}
        onChange={setDither}
      />
    </Figure>
  );
}
