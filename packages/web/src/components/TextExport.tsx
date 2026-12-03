import {
  MIN_COLS,
  TEXT_TARGETS,
  formatForTarget,
  frameToHtmlBody,
  shellCommand,
  textTarget,
  type AsciiFrame,
  type TextTarget,
  type TextTargetId,
} from '@ascii-studio/core';
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { engine } from '../lib/engine';
import { saveTextFile } from '../lib/export';
import { useStore } from '../store';
import { Button, Segmented, Slider } from './ui';

/** Text wider than this is unreadable in every destination offered here. */
const MAX_WIDTH = 200;
const MIN_WIDTH = 16;
/** Upper bound on conversions while searching for a width that fits a length limit. */
const FIT_ATTEMPTS = 10;

/** Horizontal padding inside the preview, in px. The text is sized to fit between it. */
const PREVIEW_PADDING = 12;

/** Stand-ins for a dark and a light reader, close to what chat apps and code hosts use. */
const READER = {
  dark: { background: '#1e1f22', color: '#dbdee1', convertAs: '#000000' },
  light: { background: '#f6f8fa', color: '#1f2328', convertAs: '#ffffff' },
} as const;

const HINTS: Record<TextTargetId, string> = {
  plain: 'For anywhere that shows text in a fixed-width font with ordinary line spacing.',
  discord: 'Paste it straight into a message. It arrives as a code block.',
  slack: 'In Slack, type ``` to start a code block, then paste into it.',
  github: 'Paste into a README, issue or comment. GitHub shows no text colour; use the PNG for that.',
  terminal: 'Save the file and run cat on it, or paste the command at a prompt. Colour needs a 24-bit colour terminal.',
};

const TARGET_OPTIONS = TEXT_TARGETS.map((target) => ({ value: target.id, label: target.label }));
const READER_OPTIONS = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
] as const;

interface Result {
  frame: AsciiFrame;
  text: string;
  width: number;
}

const count = (n: number) => n.toLocaleString('en-US');

/**
 * The dialog for taking the picture out as text. Mount it to open it; it asks to be
 * unmounted through `onClose`. `initialTarget` and `onTarget` let the caller remember the
 * destination between openings.
 */
export function TextExport({
  initialTarget,
  onTarget,
  onClose,
}: {
  initialTarget: TextTargetId;
  onTarget: (id: TextTargetId) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const settings = useStore((s) => s.settings);
  const animated = useStore((s) => s.input === 'file' && (s.source?.frames ?? 0) > 1);

  const [targetId, setTargetId] = useState<TextTargetId>(initialTarget);
  const [reader, setReader] = useState<'dark' | 'light'>(textTarget(initialTarget).background);
  const [width, setWidth] = useState(() => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, useStore.getState().settings.width)));
  const [result, setResult] = useState<Result | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  // Set when the destination changes: its first result is checked against the length limit once.
  const fitPending = useRef(true);
  const latest = useRef(0);
  // The width the person asked for. Narrowing to fit one destination must not carry over to the next.
  const wanted = useRef(width);

  const target = textTarget(targetId);
  const colored = target.color && settings.color;

  const convertAt = useCallback(
    async (columns: number, forTarget: TextTarget, forReader: 'dark' | 'light'): Promise<Result | null> => {
      const frame = await engine.convertStill(
        { width: columns, color: forTarget.color && settings.color, bg: READER[forReader].convertAs },
        forTarget.cellAspect,
      );
      return frame ? { frame, text: formatForTarget(frame, forTarget.id), width: columns } : null;
    },
    [settings],
  );

  /** The widest text, starting from `from` columns, that the destination will take as one message. */
  const fit = useCallback(
    async (from: number, forTarget: TextTarget, forReader: 'dark' | 'light'): Promise<Result | null> => {
      const limit = forTarget.limit;
      let columns = from;
      let best: Result | null = null;
      for (let attempt = 0; attempt < FIT_ATTEMPTS; attempt++) {
        const candidate = await convertAt(columns, forTarget, forReader);
        if (!candidate) return null;
        best = candidate;
        if (!limit || candidate.text.length <= limit || columns <= MIN_COLS) break;
        // Length grows with the square of the width, so this lands close in one or two steps.
        const estimate = Math.floor(columns * Math.sqrt(limit / candidate.text.length));
        columns = Math.max(MIN_COLS, Math.min(columns - 1, estimate));
      }
      return best;
    },
    [convertAt],
  );

  // The native dialog supplies the focus trap, the backdrop and Escape handling.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  // Convert for the chosen destination whenever it, the width or the look changes.
  useEffect(() => {
    const request = ++latest.current;
    void (async () => {
      let next = await convertAt(width, target, reader);
      if (request !== latest.current) return;
      if (next && fitPending.current) {
        fitPending.current = false;
        if (target.limit && next.text.length > target.limit) {
          const fitted = await fit(width, target, reader);
          if (request !== latest.current) return;
          if (fitted && fitted.width !== width) {
            next = fitted;
            setNote(`Narrowed to ${fitted.width} columns to fit ${target.label}'s ${count(target.limit)}-character limit.`);
            setWidth(fitted.width);
          }
        }
      }
      setResult(next);
    })();
  }, [width, target, reader, convertAt, fit]);

  const chooseTarget = (id: TextTargetId) => {
    setTargetId(id);
    onTarget(id);
    setReader(textTarget(id).background);
    setWidth(wanted.current);
    setNote(null);
    setFlash(null);
    fitPending.current = true;
  };

  const widest = async () => {
    const fitted = await fit(MAX_WIDTH, target, reader);
    if (!fitted) return;
    setNote(null);
    setWidth(fitted.width);
  };

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setFlash(done);
    } catch {
      setFlash('The browser blocked the clipboard. Use the download instead.');
    }
  };

  const over = result !== null && target.limit !== undefined && result.text.length > target.limit;
  const look = READER[reader];
  const previewStyle = result
    ? ({
        background: look.background,
        color: look.color,
        // JetBrains Mono advances 0.6 em per character, so these two lines reproduce the
        // destination's cell shape and scale the text to the width of the pane.
        lineHeight: 0.6 / target.cellAspect,
        fontSize: `min(13px, calc((100cqw - ${PREVIEW_PADDING * 2 + 2}px) / ${result.frame.cols} / 0.6))`,
      } satisfies CSSProperties)
    : undefined;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        // A click on the backdrop lands on the dialog element itself.
        if (event.target === dialogRef.current) onClose();
      }}
      className="m-auto w-[min(780px,calc(100vw-24px))] max-w-none rounded-[4px] border border-line bg-panel p-0 text-ink backdrop:bg-black/70"
    >
      <div className="flex max-h-[calc(100dvh-48px)] flex-col">
        <header className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 id={titleId} className="text-[11px] font-bold uppercase tracking-[0.16em]">
            Copy as text
          </h2>
          <button type="button" onClick={onClose} className="text-[11px] text-muted underline underline-offset-4 hover:text-ink">
            Close
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <div>
            <Segmented label="Where it is going" value={targetId} options={TARGET_OPTIONS} onChange={chooseTarget} />
            <p className="mt-2 text-[11px] leading-relaxed text-muted">{HINTS[targetId]}</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <Slider
              label="Width"
              value={width}
              min={MIN_WIDTH}
              max={MAX_WIDTH}
              step={1}
              format={(value) => `${value} cols`}
              onChange={(value) => {
                wanted.current = value;
                setNote(null);
                setWidth(value);
              }}
            />
            {target.limit !== undefined && (
              <Button onClick={() => void widest()} title={`Use the widest text that fits in one ${target.label} message`}>
                Widest that fits
              </Button>
            )}
            <div className="w-[150px]">
              <Segmented
                label="Reader's background"
                value={reader}
                options={READER_OPTIONS}
                onChange={(value) => {
                  setNote(null);
                  setReader(value);
                }}
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-[3px] border border-line" style={{ containerType: 'inline-size' }}>
            {result ? (
              <pre
                data-testid="text-preview"
                aria-label={`Preview for ${target.label}`}
                className="m-0 max-h-[44dvh] overflow-auto py-2"
                style={{
                  ...previewStyle,
                  paddingInline: PREVIEW_PADDING,
                  fontFamily: '"JetBrains Mono", ui-monospace, Menlo, monospace',
                }}
                dangerouslySetInnerHTML={{ __html: frameToHtmlBody(result.frame) }}
              />
            ) : (
              <p className="px-3 py-6 text-center text-xs text-muted">Nothing to convert yet.</p>
            )}
          </div>

          {result && (
            <div className="space-y-1 text-[11px] leading-relaxed">
              <p className={over ? 'text-danger' : 'text-soft'} data-testid="text-size">
                {result.frame.cols} × {result.frame.rows}
                {/* With colour codes mixed in, the length of terminal text says nothing useful. */}
                {target.id !== 'terminal' && ` · ${count(result.text.length)}`}
                {target.limit !== undefined && ` of ${count(target.limit)}`} characters
                {over && `. Too long for one ${target.label} message: narrow it, or use "Widest that fits".`}
              </p>
              {note && <p className="text-accent">{note}</p>}
              {animated && <p className="text-muted">This is the frame on screen. Use the animated .gif for the whole animation.</p>}
              {settings.mode === 'braille' && (
                <p className="text-muted">Braille dots stay aligned only where the reader's font draws them as wide as other characters.</p>
              )}
              {target.color && !colored && <p className="text-muted">Colour is off in the settings, so this is plain text.</p>}
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
          <span role="status" data-testid="text-status" className="mr-auto text-[11px] text-accent">
            {flash}
          </span>
          {result && (
            <>
              <Button onClick={() => setFlash(`Saved ${saveTextFile(result.text, target.extension)}`)}>
                Download .{target.extension}
              </Button>
              {target.id === 'terminal' ? (
                <Button variant="solid" onClick={() => void copy(shellCommand(result.text), 'Copied. Paste it at a shell prompt.')}>
                  Copy command
                </Button>
              ) : (
                <Button variant="solid" onClick={() => void copy(result.text, `Copied ${count(result.text.length)} characters`)}>
                  Copy
                </Button>
              )}
            </>
          )}
        </footer>
      </div>
    </dialog>
  );
}
