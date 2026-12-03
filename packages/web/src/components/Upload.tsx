import { useState } from 'react';
import { engine } from '../lib/engine';
import { chooseFile, fileFrom, loadSample } from '../lib/picker';
import { useStore } from '../store';

export function Upload() {
  const source = useStore((s) => s.source);
  const [over, setOver] = useState(false);

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={chooseFile}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOver(false);
          const file = fileFrom(event.dataTransfer);
          if (file) void engine.open(file);
        }}
        className={`block w-full rounded-[3px] border border-dashed px-3 py-4 text-left transition-colors ${
          over ? 'border-accent bg-accent/10' : 'border-line hover:border-muted'
        }`}
      >
        <span className="block text-xs font-bold text-ink">{source ? 'Replace file' : 'Choose a file'}</span>
        <span className="mt-1 block text-[11px] leading-relaxed text-muted">
          Image, GIF or short video. You can also drop one anywhere, or paste from the clipboard.
        </span>
      </button>

      {source && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
          <dt className="text-muted">File</dt>
          <dd className="truncate text-ink" title={source.name}>
            {source.name}
          </dd>
          <dt className="text-muted">Size</dt>
          <dd className="tabular-nums text-ink">
            {source.width} × {source.height} px
          </dd>
          {source.frames > 1 && (
            <>
              <dt className="text-muted">Frames</dt>
              <dd className="tabular-nums text-ink">{source.frames}</dd>
            </>
          )}
          {source.note && (
            <>
              <dt className="text-muted">Note</dt>
              <dd className="text-accent">{source.note}</dd>
            </>
          )}
        </dl>
      )}

      <button type="button" onClick={loadSample} className="text-[11px] text-muted underline underline-offset-4 hover:text-ink">
        Load the sample scene
      </button>
    </div>
  );
}
