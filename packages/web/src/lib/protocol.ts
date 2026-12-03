import type { AsciiFrame, GlyphSet, RasterImage, Settings } from '@ascii-studio/core';

/** A decoded input frame held by the worker. */
export interface SourceFrame extends RasterImage {
  delayMs: number;
}

export interface ConvertParams {
  settings: Settings;
  cellAspect: number;
  glyphs?: GlyphSet;
}

export type Request =
  | { type: 'setFrames'; sourceId: number; frames: SourceFrame[] }
  | { type: 'loadGif'; sourceId: number; buffer: ArrayBuffer }
  /** Convert `count` stored frames starting at `first`. A newer job cancels an older one. */
  | ({ type: 'convert'; jobId: number; first: number; count: number } & ConvertParams)
  /** Convert one frame that is not stored (webcam). */
  | ({ type: 'live'; image: RasterImage } & ConvertParams)
  /**
   * Convert one frame again with its own settings and hand it back, leaving the result on
   * screen alone. Uses stored frame `index`, or the last webcam frame when nothing is stored.
   */
  | ({ type: 'still'; requestId: number; index: number } & ConvertParams)
  | { type: 'gifStart'; width: number; height: number; colors: number }
  | { type: 'gifFrame'; data: Uint8ClampedArray; delayMs: number }
  | { type: 'gifEnd' };

export type Response =
  | { type: 'source'; sourceId: number; width: number; height: number; frameCount: number; totalFrames: number }
  | { type: 'frame'; jobId: number; index: number; frame: AsciiFrame }
  | { type: 'done'; jobId: number; ms: number }
  | { type: 'live'; frame: AsciiFrame; ms: number }
  | { type: 'still'; requestId: number; frame: AsciiFrame | null }
  | { type: 'gifFrameDone' }
  | { type: 'gif'; bytes: Uint8Array }
  | { type: 'error'; sourceId?: number; message: string };
