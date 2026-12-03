import {
  CHARSETS,
  DEFAULT_SETTINGS,
  convert,
  drawFrame,
  sampleImage,
  type AsciiFrame,
  type GlyphSet,
  type RasterImage,
  type SampleGrid,
  type Settings,
} from '@ascii-studio/core';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { drawOptions, glyphSetFor, layoutFor } from '../lib/glyphs';
import { FONTS } from '../lib/presets';

/** The picture every figure works on, as pixels and as something a canvas can draw from. */
export interface Source {
  image: RasterImage;
  canvas: HTMLCanvasElement;
  name: string;
}

export interface Cell {
  col: number;
  row: number;
}

/**
 * Settings shared by the teaching figures: one colour, and a line height that makes a cell
 * exactly half as wide as it is tall, so the numbers in the text come out round.
 */
export const BASE: Settings = {
  ...DEFAULT_SETTINGS,
  font: FONTS[0].value,
  fontWeight: 700,
  fontSize: 12,
  lineHeight: 1.2,
  spacing: 0,
  width: 64,
  charset: CHARSETS.classic,
  color: false,
  contrast: 0.15,
  fg: '#ecebe6',
  bg: '#000000',
};

export function makeSource(image: RasterImage, name: string): Source {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const pixels = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
  canvas.getContext('2d')!.putImageData(pixels, 0, 0);
  return { image: { data: image.data, width: image.width, height: image.height }, canvas, name };
}

export interface Conversion {
  frame: AsciiFrame;
  /** The samples the frame was chosen from. */
  grid: SampleGrid;
  glyphs?: GlyphSet;
  cellAspect: number;
}

/** Run the tool's own conversion, keeping the intermediate samples for inspection. */
export function useConversion(
  source: Source,
  settings: Settings,
  options: { cellAspect?: number; toneWeight?: number } = {},
): Conversion {
  const { cellAspect, toneWeight } = options;
  return useMemo(() => {
    const aspect = cellAspect ?? layoutFor(settings).aspect;
    const glyphs = settings.mode === 'shape' ? glyphSetFor(settings, toneWeight) : undefined;
    const env = { cellAspect: aspect, glyphs };
    return {
      frame: convert(source.image, settings, env),
      grid: sampleImage(source.image, settings, env),
      glyphs,
      cellAspect: aspect,
    };
  }, [source, settings, cellAspect, toneWeight]);
}

/** The cell whose samples differ most: the most informative one to show before anyone points. */
export function busiestCell(grid: SampleGrid): Cell {
  const { cols, rows, sx, sy, v } = grid;
  let best: Cell = { col: Math.floor(cols / 2), row: Math.floor(rows / 2) };
  let bestSpread = -1;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      let lo = 1;
      let hi = 0;
      for (let dy = 0; dy < sy; dy++) {
        const base = (row * sy + dy) * cols * sx + col * sx;
        for (let dx = 0; dx < sx; dx++) {
          const value = v[base + dx];
          if (value < lo) lo = value;
          if (value > hi) hi = value;
        }
      }
      if (hi - lo > bestSpread) {
        bestSpread = hi - lo;
        best = { col, row };
      }
    }
  }
  return best;
}

/** The cell whose brightness is nearest `level`, for figures about tone. */
export function cellNearLevel(grid: SampleGrid, level: number): Cell {
  const { cols, rows, v } = grid;
  let best = 0;
  for (let i = 1; i < cols * rows; i++) if (Math.abs(v[i] - level) < Math.abs(v[best] - level)) best = i;
  return { col: best % cols, row: Math.floor(best / cols) };
}

/**
 * Keep a selected cell that stays inside the grid. Until the reader points at one, it
 * follows `initial`, so a new picture or setting still opens on an informative cell.
 */
export function useSelection(grid: SampleGrid, initial: Cell): [Cell, (cell: Cell) => void] {
  const [picked, setPicked] = useState<Cell | null>(null);
  const cell = picked ?? initial;
  const clamped = {
    col: Math.min(grid.cols - 1, Math.max(0, cell.col)),
    row: Math.min(grid.rows - 1, Math.max(0, cell.row)),
  };
  return [clamped, setPicked];
}

/** A converted frame on a canvas. Pointing at it, tapping it or using the arrow keys selects a cell. */
export function AsciiView({
  frame,
  settings,
  label,
  selected,
  onSelect,
}: {
  frame: AsciiFrame;
  settings: Settings;
  label: string;
  selected?: Cell;
  onSelect?: (cell: Cell) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layout = layoutFor(settings);
  const width = frame.cols * layout.cellW;
  const height = frame.rows * layout.cellH;

  useEffect(() => {
    const canvas = canvasRef.current!;
    // Drawn at twice its natural size so it stays sharp when the layout stretches it.
    const scale = 2 * Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d', { alpha: false })!;
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
    drawFrame(ctx, frame, drawOptions(settings, layout));
  }, [frame, settings, layout, width, height]);

  const cellAt = (event: PointerEvent<HTMLDivElement>): Cell => {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      col: Math.min(frame.cols - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * frame.cols))),
      row: Math.min(frame.rows - 1, Math.max(0, Math.floor(((event.clientY - box.top) / box.height) * frame.rows))),
    };
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!selected || !onSelect) return;
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const move = step[event.key];
    if (!move) return;
    event.preventDefault();
    onSelect({
      col: Math.min(frame.cols - 1, Math.max(0, selected.col + move[0])),
      row: Math.min(frame.rows - 1, Math.max(0, selected.row + move[1])),
    });
  };

  const interactive = onSelect !== undefined;
  return (
    <div
      className={`relative w-full overflow-hidden rounded-[3px] border border-line bg-black ${interactive ? 'cursor-crosshair' : ''}`}
      style={{ aspectRatio: `${width} / ${height}` }}
      role={interactive ? 'application' : undefined}
      aria-label={interactive ? `${label}. Use the arrow keys to move between cells.` : undefined}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={interactive ? onKey : undefined}
      onPointerMove={interactive ? (event) => event.pointerType === 'mouse' && onSelect(cellAt(event)) : undefined}
      onPointerDown={interactive ? (event) => onSelect(cellAt(event)) : undefined}
    >
      <canvas ref={canvasRef} role="img" aria-label={label} className="block h-full w-full" />
      {selected && (
        <div
          aria-hidden
          className="pointer-events-none absolute outline outline-2 outline-accent"
          style={{
            left: `${(selected.col / frame.cols) * 100}%`,
            top: `${(selected.row / frame.rows) * 100}%`,
            width: `${100 / frame.cols}%`,
            height: `${100 / frame.rows}%`,
          }}
        />
      )}
    </div>
  );
}

/** The pixels of the original picture that fall under one cell, enlarged. */
export function Patch({ source, grid, cell, size = 64 }: { source: Source; grid: SampleGrid; cell: Cell; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const cropW = source.image.width / grid.cols;
  const cropH = source.image.height / grid.rows;
  const height = Math.round((size * cropH) / cropW);

  useEffect(() => {
    const canvas = ref.current!;
    canvas.width = size * 2;
    canvas.height = height * 2;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source.canvas, cell.col * cropW, cell.row * cropH, cropW, cropH, 0, 0, canvas.width, canvas.height);
  }, [source, cell.col, cell.row, cropW, cropH, size, height]);

  return (
    <canvas
      ref={ref}
      role="img"
      aria-label="The part of the picture under the selected cell"
      className="rounded-[2px] border border-line"
      style={{ width: size, height }}
    />
  );
}

/** A small grid of grey squares: a cell's samples, or a glyph's ink map. */
export function Squares({
  values,
  columns,
  size = 20,
  marks,
  label,
}: {
  values: ArrayLike<number>;
  columns: number;
  size?: number;
  /** A character to print on each square, for example the direction of an edge. */
  marks?: ReadonlyArray<string | null>;
  label: string;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className="grid w-fit gap-px rounded-[2px] border border-line bg-line"
      style={{ gridTemplateColumns: `repeat(${columns}, ${size}px)` }}
    >
      {Array.from(values, (value, index) => {
        const level = Math.round(Math.min(1, Math.max(0, value)) * 255);
        return (
          <span
            key={index}
            className="grid place-items-center text-[12px] font-bold leading-none text-accent"
            style={{ width: size, height: size, background: `rgb(${level},${level},${level})` }}
          >
            {marks?.[index]}
          </span>
        );
      })}
    </div>
  );
}

/** A figure: the picture on the left, what explains it on the right, and a caption underneath. */
export function Figure({
  number,
  caption,
  view,
  children,
}: {
  number: number;
  caption: ReactNode;
  view: ReactNode;
  children?: ReactNode;
}) {
  return (
    <figure className="my-10 rounded-[4px] border border-line bg-panel p-4 sm:p-5">
      <div className={`grid gap-5 ${children ? 'md:grid-cols-[minmax(0,1fr)_minmax(0,300px)]' : ''}`}>
        <div className="min-w-0">{view}</div>
        {children && <div className="min-w-0 space-y-4 font-mono text-xs">{children}</div>}
      </div>
      <figcaption className="mt-4 border-t border-line pt-3 font-mono text-[11px] leading-relaxed text-muted">
        <span className="font-bold text-accent">Figure {number}.</span> {caption}
      </figcaption>
    </figure>
  );
}

/** A labelled value inside a figure's side panel. */
export function Readout({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-muted">{label}</div>
      {children}
    </div>
  );
}

/** One character, large, as it appears in the output. */
export function Glyph({ char, dim = false }: { char: string; dim?: boolean }) {
  const shown = char === ' ' ? '␣' : char;
  return (
    <span
      className={`grid h-9 w-7 shrink-0 place-items-center rounded-[2px] border border-line bg-black text-[20px] font-bold leading-none ${
        dim || char === ' ' ? 'text-muted' : 'text-ink'
      }`}
      title={char === ' ' ? 'space' : undefined}
    >
      {shown}
    </span>
  );
}
