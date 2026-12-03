import { useEffect, useId, useRef, useState } from 'react';
import { pngDimensions, savePng, saveSvg, type PngSize, type SvgKind } from '../lib/export';
import { OUTLINE_FONTS, outlineFontName } from '../lib/outlines';
import { useStore } from '../store';
import { Button, Segmented } from './ui';

export interface ImageChoice {
  format: 'png' | 'svg';
  size: PngSize;
  kind: SvgKind;
}

const SIZES: ReadonlyArray<{ value: PngSize; label: string }> = [
  { value: 'screen', label: 'Screen' },
  { value: 4000, label: '4,000 px' },
  { value: 8000, label: '8,000 px' },
];

const KINDS: ReadonlyArray<{ value: SvgKind; label: string }> = [
  { value: 'text', label: 'Editable text' },
  { value: 'outlines', label: 'Outlines' },
];

const list = (names: string[]) => `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;

/**
 * The dialog for saving the picture as an image. Mount it to open it. `initial` and
 * `onChange` let the caller remember the last choice between openings.
 */
export function ImageExport({
  initial,
  onChange,
  onClose,
}: {
  initial: ImageChoice;
  onChange: (choice: ImageChoice) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const settings = useStore((s) => s.settings);
  const animated = useStore((s) => s.input === 'file' && (s.source?.frames ?? 0) > 1);
  const [choice, setChoice] = useState(initial);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const update = (patch: Partial<ImageChoice>) => {
    const next = { ...choice, ...patch };
    setChoice(next);
    onChange(next);
  };

  const braille = settings.mode === 'braille';
  const canOutline = braille || outlineFontName(settings) !== null;
  const kind: SvgKind = choice.kind === 'outlines' && !canOutline ? 'text' : choice.kind;
  const dimensions = pngDimensions(choice.size);
  const huge = dimensions !== null && dimensions.width * dimensions.height > 16_000_000;

  const save = async () => {
    setBusy(true);
    try {
      if (choice.format === 'png') savePng(choice.size);
      else await saveSvg(kind);
    } finally {
      setBusy(false);
    }
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      className="m-auto w-[min(460px,calc(100vw-24px))] max-w-none rounded-[4px] border border-line bg-panel p-0 text-ink backdrop:bg-black/70"
    >
      <header className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 id={titleId} className="text-[11px] font-bold uppercase tracking-[0.16em]">
          Save as image
        </h2>
        <button type="button" onClick={onClose} className="text-[11px] text-muted underline underline-offset-4 hover:text-ink">
          Close
        </button>
      </header>

      <div className="space-y-4 px-4 py-4">
        <Segmented
          label="Format"
          value={choice.format}
          options={[
            { value: 'png', label: 'PNG' },
            { value: 'svg', label: 'SVG' },
          ]}
          onChange={(format) => update({ format })}
        />

        {choice.format === 'png' ? (
          <div className="space-y-2">
            <Segmented label="Size" value={choice.size} options={SIZES} onChange={(size) => update({ size })} />
            <p className="text-[11px] leading-relaxed text-muted" data-testid="image-note">
              {dimensions && `${dimensions.width.toLocaleString('en-US')} × ${dimensions.height.toLocaleString('en-US')} px. `}
              {choice.size === 'screen'
                ? 'Twice the size the font settings give, for screens.'
                : 'The longer side, for printing. A larger size redraws the characters, so they stay sharp.'}
              {huge && ' Some browsers, Safari in particular, cannot make an image this large; if saving fails, pick a smaller size.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <Segmented label="Characters as" value={kind} options={KINDS} disabled={!canOutline} onChange={(value) => update({ kind: value })} />
            <p className="text-[11px] leading-relaxed text-muted" data-testid="image-note">
              {braille
                ? 'Braille is drawn as dots either way, so the file looks the same everywhere.'
                : kind === 'text'
                  ? 'Characters stay text, for design tools that edit text in SVG files. Each one is pinned to its cell, so the picture holds together in another font, though the letter shapes change.'
                  : 'Every character becomes a shape, so the file looks the same everywhere and needs no font: for print, and for cutting or embroidery software that works from vector shapes.'}
              {!canOutline && ` Outlines need one of the bundled fonts (${list(OUTLINE_FONTS)}); a web page cannot read the fonts installed on your computer.`}
            </p>
          </div>
        )}

        {animated && <p className="text-[11px] text-muted">This saves the frame on screen. Use the animated .gif for the whole animation.</p>}
      </div>

      <footer className="flex justify-end border-t border-line px-4 py-3">
        <Button variant="solid" disabled={busy} onClick={() => void save()}>
          {busy ? 'Preparing…' : `Download .${choice.format}`}
        </Button>
      </footer>
    </dialog>
  );
}
