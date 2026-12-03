import { convert, type AsciiFrame, type RasterImage } from '@ascii-studio/core';
import { GIFEncoder, applyPalette, quantize, type Encoder } from 'gifenc';
import { decodeGif } from '../lib/gif';
import type { Request, Response, SourceFrame } from '../lib/protocol';

// Typed as a Worker so the DOM lib's postMessage(message, transfer) signature applies.
const scope = self as unknown as Worker;

let frames: SourceFrame[] = [];
/** The most recent webcam frame, kept so it can be converted again for a text export. */
let lastLive: RasterImage | null = null;
/** Id of the convert job allowed to keep running; anything else stops at its next check. */
let activeJob = 0;
let gif: {
  encoder: Encoder;
  width: number;
  height: number;
  colors: number;
  /** Pixels of the frame written last, as 32-bit RGBA words. */
  previous: Uint32Array | null;
} | null = null;

function post(message: Response, transfer: Transferable[] = []): void {
  scope.postMessage(message, transfer);
}

function buffers(frame: AsciiFrame): Transferable[] {
  return frame.colors ? [frame.codes.buffer, frame.colors.buffer] : [frame.codes.buffer];
}

/** Let messages that are already queued run before continuing. */
function tick(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(0);
  });
}

async function runJob(msg: Extract<Request, { type: 'convert' }>): Promise<void> {
  activeJob = msg.jobId;
  // While a slider is dragged several jobs queue up; yielding once lets the newest one win
  // before any work is done for the stale ones.
  await tick();
  if (activeJob !== msg.jobId) return;

  const started = performance.now();
  let lastYield = started;
  const total = frames.length;
  const count = Math.min(msg.count, total);
  for (let n = 0; n < count; n++) {
    const index = (msg.first + n) % total;
    const source = frames[index];
    const frame = convert(source, msg.settings, {
      cellAspect: msg.cellAspect,
      glyphs: msg.glyphs,
      delayMs: source.delayMs,
    });
    post({ type: 'frame', jobId: msg.jobId, index, frame }, buffers(frame));
    if (n + 1 < count && performance.now() - lastYield > 12) {
      await tick();
      if (activeJob !== msg.jobId) return;
      lastYield = performance.now();
    }
  }
  post({ type: 'done', jobId: msg.jobId, ms: performance.now() - started });
}

scope.onmessage = (event: MessageEvent<Request>) => {
  const msg = event.data;
  switch (msg.type) {
    case 'setFrames':
      activeJob = 0;
      lastLive = null;
      frames = msg.frames;
      post({
        type: 'source',
        sourceId: msg.sourceId,
        width: frames[0]?.width ?? 0,
        height: frames[0]?.height ?? 0,
        frameCount: frames.length,
        totalFrames: frames.length,
      });
      break;

    case 'loadGif':
      try {
        const decoded = decodeGif(msg.buffer);
        activeJob = 0;
        lastLive = null;
        frames = decoded.frames;
        post({
          type: 'source',
          sourceId: msg.sourceId,
          width: decoded.width,
          height: decoded.height,
          frameCount: frames.length,
          totalFrames: decoded.totalFrames,
        });
      } catch (error) {
        const detail = error instanceof Error && error.message ? error.message : 'The file may be damaged.';
        post({ type: 'error', sourceId: msg.sourceId, message: `That GIF could not be decoded. ${detail}` });
      }
      break;

    case 'convert':
      void runJob(msg);
      break;

    case 'live': {
      // Going live replaces whatever file was loaded.
      if (frames.length) {
        frames = [];
        activeJob = 0;
      }
      lastLive = msg.image;
      const started = performance.now();
      const frame = convert(msg.image, msg.settings, { cellAspect: msg.cellAspect, glyphs: msg.glyphs });
      post({ type: 'live', frame, ms: performance.now() - started }, buffers(frame));
      break;
    }

    case 'still': {
      const source = frames.length ? frames[msg.index % frames.length] : lastLive;
      const frame = source ? convert(source, msg.settings, { cellAspect: msg.cellAspect, glyphs: msg.glyphs }) : null;
      post({ type: 'still', requestId: msg.requestId, frame }, frame ? buffers(frame) : []);
      break;
    }

    case 'gifStart':
      gif = { encoder: GIFEncoder(), width: msg.width, height: msg.height, colors: msg.colors, previous: null };
      break;

    case 'gifFrame':
      if (gif) {
        // One palette slot is kept for "same as the frame before". Most of an ASCII frame is
        // identical to the last one pixel for pixel, and long runs of that one index compress
        // to almost nothing, where repainting every glyph would not.
        const palette = quantize(msg.data, gif.colors - 1);
        const index = applyPalette(msg.data, palette);
        const unchanged = palette.length;
        palette.push([0, 0, 0]);
        const pixels = new Uint32Array(msg.data.buffer, msg.data.byteOffset, msg.data.length >> 2);
        const previous = gif.previous;
        if (previous) {
          for (let i = 0; i < pixels.length; i++) if (pixels[i] === previous[i]) index[i] = unchanged;
        }
        gif.previous = pixels;
        gif.encoder.writeFrame(index, gif.width, gif.height, {
          palette,
          delay: msg.delayMs,
          transparent: previous !== null,
          transparentIndex: unchanged,
          // Leave each frame in place so the next one can draw over it.
          dispose: 1,
        });
      }
      post({ type: 'gifFrameDone' });
      break;

    case 'gifEnd': {
      let bytes: Uint8Array = new Uint8Array(0);
      if (gif) {
        gif.encoder.finish();
        bytes = gif.encoder.bytes();
        gif = null;
      }
      post({ type: 'gif', bytes }, [bytes.buffer as ArrayBuffer]);
      break;
    }
  }
};
