import { drawFrame, frameToHtml, frameToSvg, type AsciiFrame, type Settings } from '@ascii-studio/core';
import { notify, useStore } from '../store';
import { engine } from './engine';
import { drawOptions, layoutFor } from './glyphs';
import { glyphOutliner } from './outlines';

const PNG_SCALE = 2;
const PNG_MAX_DIM = 8192;
const GIF_MAX_DIM = 720;
/** Palette entries per frame. 128 is indistinguishable from 256 for coloured text and about 10% smaller. */
const GIF_COLORS = 128;
/** One colour of text only needs enough entries for its anti-aliasing. */
const GIF_COLORS_MONO = 16;
/** Largest per-channel colour change (of 255) a cell may make between GIF frames and be held still. */
const GIF_COLOR_HOLD = 10;

/**
 * Returns a function that steadies colours from one frame to the next for GIF export.
 * Lossy sources shimmer: a cell keeps its character but its colour wobbles by a few levels
 * every frame. Holding the earlier colour until the change is visible makes those cells
 * identical pixel for pixel, which is what lets the encoder skip them.
 */
function colorSteadier(): (frame: AsciiFrame) => AsciiFrame {
  let heldCodes: Uint16Array | null = null;
  let held: Uint8ClampedArray | null = null;
  return (frame) => {
    const { codes, colors } = frame;
    if (!colors) return frame;
    const out = Uint8ClampedArray.from(colors);
    if (held && heldCodes && heldCodes.length === codes.length) {
      for (let cell = 0, p = 0; cell < codes.length; cell++, p += 3) {
        if (
          codes[cell] === heldCodes[cell] &&
          Math.abs(out[p] - held[p]) <= GIF_COLOR_HOLD &&
          Math.abs(out[p + 1] - held[p + 1]) <= GIF_COLOR_HOLD &&
          Math.abs(out[p + 2] - held[p + 2]) <= GIF_COLOR_HOLD
        ) {
          out[p] = held[p];
          out[p + 1] = held[p + 1];
          out[p + 2] = held[p + 2];
        }
      }
    }
    heldCodes = codes;
    held = out;
    return { ...frame, colors: out };
  };
}

/** Paint a frame onto a new canvas. `scale` multiplies the size set by the font settings. */
export function renderFrame(
  frame: AsciiFrame,
  settings: Settings,
  scale: number,
  target?: HTMLCanvasElement,
): HTMLCanvasElement {
  const layout = layoutFor(settings);
  const logicalW = frame.cols * layout.cellW;
  const logicalH = frame.rows * layout.cellH;
  const canvas = target ?? document.createElement('canvas');
  const width = Math.max(1, Math.round(logicalW * scale));
  const height = Math.max(1, Math.round(logicalH * scale));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: target !== undefined })!;
  // Scale each axis to the rounded pixel size so the picture reaches every edge.
  ctx.setTransform(width / logicalW, 0, 0, height / logicalH, 0, 0);
  drawFrame(ctx, frame, drawOptions(settings, layout));
  return canvas;
}

function baseName(): string {
  const { source, input } = useStore.getState();
  if (input === 'camera' || !source) return 'ascii';
  return `${source.name.replace(/\.[^.]+$/, '') || 'ascii'}-ascii`;
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** For an animation, a still export takes the frame on screen; say which, and where the rest is. */
function frameNote(): string {
  const total = engine.frames.length;
  return total > 1 ? `, frame ${(engine.cursor % total) + 1} of ${total} only. Use .gif for the animation` : '';
}

function fail(what: string): void {
  useStore.getState().set({ error: `${what} failed. Try a smaller width or font size and export again.`, progress: null });
}

/** Save text under the source's name with the given extension. */
export function saveTextFile(text: string, extension: string): string {
  const filename = `${baseName()}.${extension}`;
  download(new Blob([text, '\n'], { type: 'text/plain;charset=utf-8' }), filename);
  return filename;
}

export function saveHtml(): void {
  const frame = engine.current();
  if (!frame) return;
  const s = useStore.getState().settings;
  const html = frameToHtml(frame, {
    font: s.font,
    fontWeight: s.fontWeight,
    fontSize: s.fontSize,
    lineHeight: s.lineHeight,
    spacing: s.spacing,
    fg: s.fg,
    bg: s.bg,
    title: baseName(),
  });
  download(new Blob([html], { type: 'text/html;charset=utf-8' }), `${baseName()}.html`);
  notify(`Saved .html${frameNote()}`);
}

/** PNG sizes: twice the size set by the font settings, or a fixed length for the longer side. */
export type PngSize = 'screen' | 4000 | 8000;

/** Pixel size a PNG of the current frame would have, or null when there is nothing to export. */
export function pngDimensions(size: PngSize): { width: number; height: number } | null {
  const frame = engine.current();
  if (!frame) return null;
  const layout = layoutFor(useStore.getState().settings);
  const logicalW = frame.cols * layout.cellW;
  const logicalH = frame.rows * layout.cellH;
  const scale = pngScale(size, Math.max(logicalW, logicalH));
  return { width: Math.max(1, Math.round(logicalW * scale)), height: Math.max(1, Math.round(logicalH * scale)) };
}

function pngScale(size: PngSize, longest: number): number {
  return size === 'screen' ? Math.min(PNG_SCALE, PNG_MAX_DIM / longest) : size / longest;
}

export function savePng(size: PngSize = 'screen'): void {
  const frame = engine.current();
  if (!frame) return;
  const settings = useStore.getState().settings;
  const layout = layoutFor(settings);
  const longest = Math.max(frame.cols * layout.cellW, frame.rows * layout.cellH);
  const canvas = renderFrame(frame, settings, pngScale(size, longest));
  canvas.toBlob((blob) => {
    // Browsers refuse canvases past their size limit, Safari's being the smallest.
    if (!blob) return fail('PNG export');
    download(blob, `${baseName()}.png`);
    notify(`Saved PNG, ${canvas.width} × ${canvas.height} px${frameNote()}`);
  }, 'image/png');
}

export type SvgKind = 'text' | 'outlines';

export async function saveSvg(kind: SvgKind): Promise<void> {
  const frame = engine.current();
  if (!frame) return;
  const settings = useStore.getState().settings;
  const layout = layoutFor(settings);
  try {
    const outline = kind === 'outlines' ? await glyphOutliner(settings) : undefined;
    const { svg, missing } = frameToSvg(
      frame,
      {
        cellW: layout.cellW,
        cellH: layout.cellH,
        baseline: layout.baseline,
        fontFamily: settings.font,
        fontWeight: settings.fontWeight,
        fontSize: settings.fontSize,
        fg: settings.fg,
        bg: settings.bg,
        title: baseName(),
      },
      outline,
    );
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    download(blob, `${baseName()}.svg`);
    const skipped = missing ? `. ${missing} characters have no outline in this font and were left out` : '';
    notify(`Saved SVG, ${Math.max(1, Math.round(blob.size / 1024)).toLocaleString('en-US')} KB${skipped}${frameNote()}`);
  } catch {
    fail('SVG export');
  }
}

export async function saveGif(): Promise<void> {
  const frames = engine.frames;
  if (frames.length < 2) return;
  const store = useStore.getState();
  const settings = store.settings;
  const layout = layoutFor(settings);
  const first = frames[0];
  const scale = Math.min(1, GIF_MAX_DIM / Math.max(first.cols * layout.cellW, first.rows * layout.cellH));
  const canvas = renderFrame(first, settings, scale, document.createElement('canvas'));
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const total = frames.length;

  store.set({ progress: { label: 'Encoding GIF', done: 0, total }, error: null });
  // GIF stores delays in hundredths of a second. Rounding each frame on its own would
  // drift (66 ms frames would all become 70 ms), so the remainder is carried forward.
  const steady = colorSteadier();
  let owed = 0;
  const gifDelay = (ms: number) => {
    const wanted = ms + owed;
    // Below 20 ms browsers substitute 100 ms.
    const delay = Math.max(20, Math.round(wanted / 10) * 10);
    owed = wanted - delay;
    return delay;
  };
  try {
    const bytes = await engine.encodeGif(width, height, settings.color ? GIF_COLORS : GIF_COLORS_MONO, (index) => {
      const frame = frames[index];
      if (!frame) return null;
      renderFrame(steady(frame), settings, scale, canvas);
      useStore.getState().set({ progress: { label: 'Encoding GIF', done: index + 1, total } });
      return { data: ctx.getImageData(0, 0, width, height).data, delayMs: gifDelay(frame.delayMs || 100) };
    });
    download(new Blob([bytes as BlobPart], { type: 'image/gif' }), `${baseName()}.gif`);
    notify(`Saved GIF, ${total} frames, ${(bytes.length / 1_048_576).toFixed(1)} MB`);
  } catch {
    fail('GIF export');
  } finally {
    useStore.getState().set({ progress: null });
  }
}
