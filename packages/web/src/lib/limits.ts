/** Longer animations keep every n-th frame; the dropped frames' time is added to the kept one. */
export const MAX_FRAMES = 240;
/** Decoded RGBA pixels kept across all frames of an animation (×4 bytes). */
const PIXEL_BUDGET = 40_000_000;
const MAX_FRAME_PIXELS = 640 * 640;

export interface FramePlan {
  /** Keep one frame in every `step`. */
  step: number;
  /** Size the kept frames are stored at. */
  width: number;
  height: number;
}

/** Decide how many frames of an animation to keep, and at what size, to stay within memory. */
export function planFrames(total: number, width: number, height: number): FramePlan {
  const step = Math.max(1, Math.ceil(total / MAX_FRAMES));
  const kept = Math.ceil(total / step);
  const scale = Math.min(1, Math.sqrt(Math.min(MAX_FRAME_PIXELS, PIXEL_BUDGET / kept) / (width * height)));
  return {
    step,
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Browsers play frame delays of 10 ms or less at 100 ms; match them so timing is preserved. */
export function frameDelay(ms: number): number {
  return ms < 20 ? 100 : ms;
}
