import { drawFrame, type AsciiFrame } from '@ascii-studio/core';
import { useEffect, useRef } from 'react';
import { engine } from '../lib/engine';
import { drawOptions, layoutFor } from '../lib/glyphs';
import { chooseFile, loadSample } from '../lib/picker';
import { useStore } from '../store';
import { Button } from './ui';

/** Space kept clear around the canvas, in CSS px. */
const MARGIN = 24;
/** Backing-store limits. Live frames are repainted constantly, so they get a smaller budget. */
const MAX_PIXELS = 9_000_000;
const MAX_PIXELS_LIVE = 3_500_000;

function EmptyState() {
  const input = useStore((s) => s.input);
  const camera = useStore((s) => s.camera);
  const loading = useStore((s) => s.progress !== null);
  if (loading) return null;

  const waitingForCamera = input === 'camera';
  return (
    <div className="m-auto max-w-[400px] px-6 text-center">
      <p aria-hidden className="mb-5 select-none text-[13px] font-bold tracking-[0.5em] text-muted">
        <span className="opacity-40">.:-</span>
        <span className="opacity-70">=+*</span>
        <span className="text-accent">#%@</span>
      </p>
      <h2 className="text-sm font-bold text-ink">
        {waitingForCamera ? (camera === 'starting' ? 'Waiting for the camera' : 'The camera is off') : 'Nothing to convert yet'}
      </h2>
      <p className="mt-2 text-xs leading-relaxed text-muted">
        {waitingForCamera
          ? 'Turn the camera on in the panel to see yourself in characters, live.'
          : 'Drop an image, GIF or short video anywhere in this window, paste one from the clipboard, or start with the sample.'}
      </p>
      {!waitingForCamera && (
        <div className="mt-5 flex justify-center gap-2">
          <Button variant="solid" onClick={chooseFile}>
            Choose a file
          </Button>
          <Button onClick={loadSample}>Load the sample</Button>
        </div>
      )}
    </div>
  );
}

export function Preview() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hasPicture = useStore((s) => s.grid !== null);
  const zoom = useStore((s) => s.zoom);
  const progress = useStore((s) => s.progress);

  useEffect(() => {
    const wrap = wrapRef.current!;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d', { alpha: false })!;
    let box = { width: wrap.clientWidth, height: wrap.clientHeight };
    const observer = new ResizeObserver(() => {
      box = { width: wrap.clientWidth, height: wrap.clientHeight };
    });
    observer.observe(wrap);

    let raf = 0;
    let index = 0;
    let due = 0;
    let painted: { frame: AsciiFrame | null; version: number; key: string } = { frame: null, version: -1, key: '' };

    const paint = (frame: AsciiFrame) => {
      const { settings, zoom: mode, input } = useStore.getState();
      const layout = layoutFor(settings);
      const logicalW = frame.cols * layout.cellW;
      const logicalH = frame.rows * layout.cellH;
      const fit = Math.min((box.width - MARGIN * 2) / logicalW, (box.height - MARGIN * 2) / logicalH);
      const cssScale = mode === 'fit' ? Math.max(0.05, fit) : 1;
      let pixelScale = cssScale * (window.devicePixelRatio || 1);
      const budget = input === 'camera' ? MAX_PIXELS_LIVE : MAX_PIXELS;
      const area = logicalW * logicalH * pixelScale * pixelScale;
      if (area > budget) pixelScale *= Math.sqrt(budget / area);

      const width = Math.max(1, Math.round(logicalW * pixelScale));
      const height = Math.max(1, Math.round(logicalH * pixelScale));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      canvas.style.width = `${logicalW * cssScale}px`;
      canvas.style.height = `${logicalH * cssScale}px`;
      ctx.setTransform(width / logicalW, 0, 0, height / logicalH, 0, 0);
      drawFrame(ctx, frame, drawOptions(settings, layout));
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const { frames, preview } = engine;
      let frame: AsciiFrame | undefined;
      if (preview) {
        frame = preview;
        due = 0;
      } else if (frames.length > 1) {
        if (index >= frames.length) index = 0;
        if (useStore.getState().playing) {
          if (!due) due = now + (frames[index].delayMs || 100);
          if (now >= due) {
            index = (index + 1) % frames.length;
            // After a stall (hidden tab, long task) resume from now rather than racing to catch up.
            due = Math.max(due, now - 100) + (frames[index].delayMs || 100);
          }
        } else {
          due = 0;
        }
        frame = frames[index];
        engine.cursor = index;
      } else {
        frame = frames[0];
        index = 0;
        due = 0;
      }
      if (!frame) return;

      const key = `${box.width}x${box.height}@${window.devicePixelRatio}:${useStore.getState().zoom}`;
      if (frame === painted.frame && engine.version === painted.version && key === painted.key) return;
      painted = { frame, version: engine.version, key };
      paint(frame);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, []);

  return (
    <div className="stage relative min-h-0 flex-1">
      {progress && (
        <div
          role="progressbar"
          aria-label={progress.label}
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
          className="absolute inset-x-0 top-0 z-10 h-[2px] bg-line"
        >
          <div className="h-full bg-accent transition-[width] duration-150" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
        </div>
      )}
      {/* `m-auto` on the children centres them and, unlike justify-center, keeps an oversized canvas scrollable. */}
      <div ref={wrapRef} className={`absolute inset-0 flex ${zoom === 'fit' ? 'overflow-hidden' : 'overflow-auto'}`}>
        <canvas
          ref={canvasRef}
          data-testid="preview"
          aria-label="ASCII art preview"
          role="img"
          className={`m-auto shrink-0 shadow-[0_0_0_1px_var(--color-line),0_24px_60px_-20px_#000] ${hasPicture ? '' : 'hidden'}`}
          style={zoom === 'actual' ? { margin: `${MARGIN}px auto` } : undefined}
        />
        {!hasPicture && <EmptyState />}
      </div>
    </div>
  );
}
