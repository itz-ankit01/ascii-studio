import { useEffect, useState } from 'react';
import { Export } from './components/Export';
import { Preview } from './components/Preview';
import { Settings } from './components/Settings';
import { Section, Segmented } from './components/ui';
import { Upload } from './components/Upload';
import { Webcam } from './components/Webcam';
import { engine } from './lib/engine';
import { fileFrom } from './lib/picker';
import { DEFAULT_PRESET } from './lib/presets';
import { useStore } from './store';

const INPUTS = [
  { value: 'file', label: 'File' },
  { value: 'camera', label: 'Webcam' },
] as const;

/** Accept a file dropped or pasted anywhere in the window. Returns whether a drag is over it. */
function useWindowDrop(): boolean {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth++;
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const over = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      depth = 0;
      setDragging(false);
      if (!hasFiles(event)) return;
      event.preventDefault();
      const file = fileFrom(event.dataTransfer);
      if (file) void engine.open(file);
    };
    const paste = (event: ClipboardEvent) => {
      const file = fileFrom(event.clipboardData);
      if (!file) return;
      event.preventDefault();
      void engine.open(file);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
      window.removeEventListener('paste', paste);
    };
  }, []);
  return dragging;
}

function Toolbar() {
  const zoom = useStore((s) => s.zoom);
  const playing = useStore((s) => s.playing);
  const animated = useStore((s) => s.input === 'file' && (s.source?.frames ?? 0) > 1);
  const set = useStore((s) => s.set);
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-panel px-3 py-2">
      <div className="w-[132px]">
        <Segmented
          label="Zoom"
          hideLabel
          value={zoom}
          options={[
            { value: 'fit', label: 'Fit' },
            { value: 'actual', label: '100%' },
          ]}
          onChange={(value) => set({ zoom: value })}
        />
      </div>
      {animated && (
        <button
          type="button"
          aria-pressed={!playing}
          onClick={() => set({ playing: !playing })}
          className="h-7 rounded-[3px] border border-line px-2.5 text-[11px] font-bold uppercase tracking-[0.08em] text-soft hover:border-muted hover:text-ink"
        >
          {playing ? 'Pause' : 'Play'}
        </button>
      )}
      <div className="ml-auto">
        <Export />
      </div>
    </div>
  );
}

function StatusBar() {
  const grid = useStore((s) => s.grid);
  const timing = useStore((s) => s.timing);
  const progress = useStore((s) => s.progress);
  const notice = useStore((s) => s.notice);
  const live = useStore((s) => s.camera === 'live');
  return (
    <footer data-testid="statusbar" className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-panel px-3 py-1.5 text-[11px] text-muted">
      {grid && (
        <span className="tabular-nums text-soft" data-testid="grid">
          {grid.cols} × {grid.rows} characters
        </span>
      )}
      {grid && timing !== null && !progress && (
        <span className="tabular-nums">
          {timing < 10 ? timing.toFixed(1) : Math.round(timing)} ms{live ? ' per frame' : ''}
        </span>
      )}
      <span role="status" data-testid="status" className="text-accent">
        {progress ? `${progress.label} ${progress.done} / ${progress.total}` : notice}
      </span>
      <span className="ml-auto">Runs in this tab. Nothing is uploaded.</span>
    </footer>
  );
}

function ErrorBanner() {
  const error = useStore((s) => s.error);
  const set = useStore((s) => s.set);
  if (!error) return null;
  return (
    <div role="alert" className="flex items-start gap-3 border-b border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
      <span className="flex-1 leading-relaxed">{error}</span>
      <button type="button" onClick={() => set({ error: null })} className="font-bold uppercase tracking-[0.08em] underline underline-offset-4">
        Dismiss
      </button>
    </div>
  );
}

export function App() {
  const input = useStore((s) => s.input);
  const preset = useStore((s) => s.preset);
  const set = useStore((s) => s.set);
  const applyPreset = useStore((s) => s.applyPreset);
  const dragging = useWindowDrop();

  return (
    <div className="flex min-h-full flex-col lg:grid lg:h-dvh lg:grid-cols-[336px_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col border-line bg-panel lg:border-r">
        <header className="flex items-end justify-between px-4 pb-3.5 pt-4">
          <div>
            {/* The page's own <h1> is in the static text below the app, where crawlers read it. */}
            <a href="/" className="block text-[15px] font-bold leading-none tracking-[0.2em] text-ink">
              ASCII<span className="text-accent">/</span>STUDIO
              <span aria-hidden className="cursor ml-1 text-accent">
                █
              </span>
            </a>
            <p className="mt-2 text-[11px] text-muted">
              Pictures, GIFs and your webcam, in characters.{' '}
              <a href="/how-it-works/" className="text-soft underline underline-offset-4 hover:text-accent">
                How it works
              </a>
            </p>
          </div>
        </header>

        <div className="min-h-0 flex-1 lg:overflow-y-auto">
          <Section title="Source">
            <Segmented
              label="Input"
              hideLabel
              value={input}
              options={INPUTS}
              onChange={(value) => set({ input: value, error: null })}
            />
            {input === 'camera' ? <Webcam /> : <Upload />}
          </Section>
          <Settings />
          <div className="border-t border-line px-4 py-4">
            <button
              type="button"
              disabled={preset === DEFAULT_PRESET.id}
              onClick={() => applyPreset(DEFAULT_PRESET.id)}
              className="text-[11px] text-muted underline underline-offset-4 hover:text-ink disabled:no-underline disabled:opacity-40"
            >
              Reset all settings
            </button>
          </div>
        </div>
      </aside>

      {/* On narrow screens the picture stays pinned while the controls scroll beneath it. */}
      <main className="sticky top-0 z-20 order-first flex h-[54dvh] min-h-0 min-w-0 flex-col border-b border-line bg-panel lg:static lg:order-none lg:h-auto lg:border-b-0">
        <Toolbar />
        <ErrorBanner />
        <Preview />
        <StatusBar />
      </main>

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-night/85">
          <div className="rounded-[4px] border border-dashed border-accent px-10 py-8 text-center">
            <p className="text-sm font-bold text-accent">Drop to convert</p>
            <p className="mt-1 text-xs text-muted">Image, GIF or short video</p>
          </div>
        </div>
      )}
    </div>
  );
}
