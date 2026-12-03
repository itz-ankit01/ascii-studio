import { CHARSETS } from '@ascii-studio/core';
import { create } from 'zustand';
import { ensureFont } from '../lib/glyphs';
import { decodeImage } from '../lib/media';
import { sampleScene } from '../lib/sample';
import { BrailleFigure, EdgesFigure, RampFigure, ShapeFigure, TwinsFigure } from './figures';
import { BASE, makeSource, type Source } from './lab';

/**
 * The explainer's text is plain HTML, so every crawler can read it. Only the figures and the
 * picture picker are React, mounted into their places by main.tsx; they share this state.
 */
interface ExplainerState {
  /** The drawn scene, kept so the reader can go back to it. */
  scene: Source | null;
  /** The picture every figure works on. */
  source: Source | null;
  problem: string | null;
}

export const useExplainer = create<ExplainerState>(() => ({ scene: null, source: null, problem: null }));

/** Load the font the figures are measured in, then draw the scene. Figures mount after this. */
export async function prepare(): Promise<void> {
  await ensureFont({ ...BASE, charset: CHARSETS.ascii });
  const scene = makeSource(sampleScene(), 'the drawn scene');
  useExplainer.setState({ scene, source: scene });
}

function choosePicture(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      useExplainer.setState({ source: makeSource(await decodeImage(file), file.name), problem: null });
    } catch {
      useExplainer.setState({ problem: `${file.name} could not be opened as a picture in this browser.` });
    }
  };
  input.click();
}

export function SourcePicker() {
  const { scene, source, problem } = useExplainer();
  const own = source !== null && source !== scene;
  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span>
          The figures use {own ? <span className="text-ink">{source.name}</span> : 'a drawn scene'}.
        </span>
        <button type="button" onClick={choosePicture} className="text-accent underline underline-offset-4 hover:text-accent-hi">
          Use your own picture
        </button>
        {own && (
          <button type="button" onClick={() => useExplainer.setState({ source: scene })} className="underline underline-offset-4 hover:text-ink">
            Back to the scene
          </button>
        )}
        <span>It stays on this device.</span>
      </div>
      {problem && (
        <p role="alert" className="mt-3 text-danger">
          {problem}
        </p>
      )}
    </div>
  );
}

const FIGURES = {
  ramp: RampFigure,
  twins: TwinsFigure,
  shape: ShapeFigure,
  edges: EdgesFigure,
  braille: BrailleFigure,
} as const;

export type FigureName = keyof typeof FIGURES;

export function isFigureName(name: string | undefined): name is FigureName {
  return name !== undefined && name in FIGURES;
}

export function FigureIsland({ name }: { name: FigureName }) {
  const source = useExplainer((state) => state.source);
  const Figure = FIGURES[name];
  return source ? <Figure source={source} /> : null;
}
