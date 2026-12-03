import { decompressFrames, parseGIF } from 'gifuct-js';
import { frameDelay, planFrames } from './limits';
import type { SourceFrame } from './protocol';

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function clearRect(canvas: Uint8ClampedArray, W: number, H: number, rect: Rect): void {
  const x0 = Math.max(0, rect.left);
  const x1 = Math.min(W, rect.left + rect.width);
  const y1 = Math.min(H, rect.top + rect.height);
  if (x1 <= x0) return;
  for (let y = Math.max(0, rect.top); y < y1; y++) canvas.fill(0, (y * W + x0) * 4, (y * W + x1) * 4);
}

/** Draw a frame patch onto the canvas, leaving the canvas untouched where the patch is transparent. */
function blit(canvas: Uint8ClampedArray, W: number, H: number, patch: Uint8ClampedArray, rect: Rect): void {
  for (let py = 0; py < rect.height; py++) {
    const y = rect.top + py;
    if (y < 0 || y >= H) continue;
    for (let px = 0; px < rect.width; px++) {
      const x = rect.left + px;
      if (x < 0 || x >= W) continue;
      const s = (py * rect.width + px) * 4;
      if (patch[s + 3] === 0) continue;
      const d = (y * W + x) * 4;
      canvas[d] = patch[s];
      canvas[d + 1] = patch[s + 1];
      canvas[d + 2] = patch[s + 2];
      canvas[d + 3] = 255;
    }
  }
}

/** Area-average RGBA down to w × h, weighting colour by alpha. */
export function downscale(src: Uint8ClampedArray, W: number, H: number, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0, o = 0; y < h; y++) {
    const y0 = Math.floor((y * H) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * H) / h));
    for (let x = 0; x < w; x++, o += 4) {
      const x0 = Math.floor((x * W) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * W) / w));
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = y0; sy < y1; sy++) {
        let p = (sy * W + x0) * 4;
        for (let sx = x0; sx < x1; sx++, p += 4) {
          const alpha = src[p + 3];
          r += src[p] * alpha;
          g += src[p + 1] * alpha;
          b += src[p + 2] * alpha;
          a += alpha;
        }
      }
      if (a > 0) {
        out[o] = r / a;
        out[o + 1] = g / a;
        out[o + 2] = b / a;
        out[o + 3] = a / ((x1 - x0) * (y1 - y0));
      }
    }
  }
  return out;
}

export interface DecodedGif {
  frames: SourceFrame[];
  width: number;
  height: number;
  /** Frames in the file, before any were dropped to stay within the frame limit. */
  totalFrames: number;
}

/**
 * Decode a GIF into full frames. GIF frames are patches over the previous picture with a
 * disposal rule each, so they have to be composited in order before they can be converted.
 */
export function decodeGif(buffer: ArrayBuffer): DecodedGif {
  const gif = parseGIF(buffer);
  const raw = decompressFrames(gif, true);
  const W = gif.lsd.width;
  const H = gif.lsd.height;
  if (!raw.length || !W || !H) throw new Error('This GIF has no frames to convert.');

  const { step, width: w, height: h } = planFrames(raw.length, W, H);
  const shrink = w < W || h < H;

  const canvas = new Uint8ClampedArray(W * H * 4);
  let restore: Uint8ClampedArray | null = null;
  let previous: (typeof raw)[number] | null = null;
  let delay = 0;
  const frames: SourceFrame[] = [];

  raw.forEach((frame, i) => {
    if (previous) {
      if (previous.disposalType === 2) clearRect(canvas, W, H, previous.dims);
      else if (previous.disposalType === 3 && restore) canvas.set(restore);
    }
    restore = frame.disposalType === 3 ? canvas.slice() : null;
    blit(canvas, W, H, frame.patch, frame.dims);
    previous = frame;

    delay += frameDelay(frame.delay);
    if (i % step === step - 1 || i === raw.length - 1) {
      frames.push({
        data: shrink ? downscale(canvas, W, H, w, h) : canvas.slice(),
        width: w,
        height: h,
        delayMs: delay,
      });
      delay = 0;
    }
  });

  return { frames, width: W, height: H, totalFrames: raw.length };
}
