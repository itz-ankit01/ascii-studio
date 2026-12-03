import { frameDelay, planFrames } from './limits';
import type { SourceFrame } from './protocol';

/** Stills are reduced to this before conversion; no output grid needs more. */
const MAX_IMAGE_DIM = 2000;
const VIDEO_FPS = 12;
export const VIDEO_MAX_SECONDS = 10;
const VIDEO_MAX_DIM = 480;

export type FileKind = 'image' | 'video';

/** Coarse sorting by name and type. For images, `sniffImage` then decides how to decode. */
export function fileKind(file: File): FileKind | null {
  const name = file.name.toLowerCase();
  if (file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/.test(name)) return 'video';
  if (file.type.startsWith('image/') || /\.(jpe?g|png|gif|webp|avif|bmp|svg)$/.test(name)) return 'image';
  return null;
}

export interface Sniffed {
  format: 'gif' | 'webp' | 'png' | 'avif' | 'unknown';
  /** More than one frame. Always true for GIF, whose own decoder copes with single frames. */
  animated: boolean;
  mime: string;
}

/** APNG marks itself with an acTL chunk ahead of the first image data. */
async function hasAnimationChunk(file: Blob): Promise<boolean> {
  let at = 8;
  for (let chunk = 0; chunk < 64 && at + 8 <= file.size; chunk++) {
    const header = new DataView(await file.slice(at, at + 8).arrayBuffer());
    const type = String.fromCharCode(header.getUint8(4), header.getUint8(5), header.getUint8(6), header.getUint8(7));
    if (type === 'acTL') return true;
    if (type === 'IDAT' || type === 'IEND') return false;
    at += 12 + header.getUint32(0);
  }
  return false;
}

/**
 * Identify an image from its first bytes. File names and MIME types are not reliable here:
 * "GIFs" saved from the web are very often animated WebP.
 */
export async function sniffImage(file: Blob): Promise<Sniffed> {
  const head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const tag = (at: number, length = 4) => String.fromCharCode(...head.subarray(at, at + length));
  if (tag(0, 3) === 'GIF') return { format: 'gif', animated: true, mime: 'image/gif' };
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    // Animated files open with a VP8X chunk whose flags have the animation bit set.
    return { format: 'webp', animated: tag(12) === 'VP8X' && (head[20] & 0x02) !== 0, mime: 'image/webp' };
  }
  if (head[0] === 0x89 && tag(1, 3) === 'PNG') {
    return { format: 'png', animated: await hasAnimationChunk(file), mime: 'image/png' };
  }
  if (tag(4) === 'ftyp' && (tag(8) === 'avif' || tag(8) === 'avis')) {
    return { format: 'avif', animated: tag(8) === 'avis', mime: 'image/avif' };
  }
  return { format: 'unknown', animated: false, mime: file.type };
}

function canvasOf(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

function fit(width: number, height: number, max: number): [number, number] {
  const scale = Math.min(1, max / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

async function loadDrawable(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; release: () => void }> {
  try {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
  } catch {
    // Some formats (SVG without intrinsic size handling, for one) only decode through <img>.
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
    return {
      source: img,
      width: img.naturalWidth || 1024,
      height: img.naturalHeight || 1024,
      release: () => URL.revokeObjectURL(url),
    };
  }
}

export async function decodeImage(file: Blob): Promise<SourceFrame> {
  const drawable = await loadDrawable(file);
  try {
    const [width, height] = fit(drawable.width, drawable.height, MAX_IMAGE_DIM);
    const ctx = canvasOf(width, height);
    ctx.drawImage(drawable.source, 0, 0, width, height);
    return { data: ctx.getImageData(0, 0, width, height).data, width, height, delayMs: 0 };
  } finally {
    drawable.release();
  }
}

export interface DecodedAnimation {
  frames: SourceFrame[];
  width: number;
  height: number;
  /** Frames in the file, before any were dropped to stay within the frame limit. */
  totalFrames: number;
}

/**
 * Decode every frame of an animated WebP, APNG or AVIF with the browser's own decoder,
 * which also composites each frame over the ones before it. Resolves to null where the
 * browser has no ImageDecoder or cannot decode this type, so the caller can fall back.
 */
export async function decodeAnimation(
  file: Blob,
  mime: string,
  onProgress: (done: number, total: number) => void,
): Promise<DecodedAnimation | null> {
  if (typeof ImageDecoder === 'undefined' || !(await ImageDecoder.isTypeSupported(mime))) return null;
  const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: mime, preferAnimation: true });
  try {
    // `completed` only says the bytes are in; the frame count is known once the tracks are parsed.
    await Promise.all([decoder.completed, decoder.tracks.ready]);
    const total = decoder.tracks.selectedTrack?.frameCount ?? 0;
    if (total < 1) return null;

    let plan = null;
    let ctx: CanvasRenderingContext2D | null = null;
    let width = 0;
    let height = 0;
    let delay = 0;
    const frames: SourceFrame[] = [];
    // Frames are decoded in order even when some are dropped: each one's duration is needed.
    for (let i = 0; i < total; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      try {
        if (!plan || !ctx) {
          width = image.displayWidth;
          height = image.displayHeight;
          plan = planFrames(total, width, height);
          ctx = canvasOf(plan.width, plan.height);
        }
        delay += frameDelay((image.duration ?? 0) / 1000);
        if (i % plan.step === plan.step - 1 || i === total - 1) {
          ctx.clearRect(0, 0, plan.width, plan.height);
          ctx.drawImage(image, 0, 0, plan.width, plan.height);
          frames.push({
            data: ctx.getImageData(0, 0, plan.width, plan.height).data,
            width: plan.width,
            height: plan.height,
            delayMs: Math.round(delay),
          });
          delay = 0;
        }
      } finally {
        image.close();
      }
      onProgress(i + 1, total);
    }
    return { frames, width, height, totalFrames: total };
  } finally {
    decoder.close();
  }
}

function once(target: EventTarget, event: string, failure = 'error'): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      target.removeEventListener(event, done);
      target.removeEventListener(failure, fail);
      resolve();
    };
    const fail = () => {
      target.removeEventListener(event, done);
      target.removeEventListener(failure, fail);
      reject(new Error('The video could not be decoded.'));
    };
    target.addEventListener(event, done);
    target.addEventListener(failure, fail);
  });
}

export interface DecodedVideo {
  frames: SourceFrame[];
  width: number;
  height: number;
  /** True when the clip was longer than VIDEO_MAX_SECONDS and was cut. */
  trimmed: boolean;
}

/** Sample the start of a video by seeking through it frame by frame. */
export async function decodeVideo(
  file: Blob,
  onProgress: (done: number, total: number) => void,
): Promise<DecodedVideo> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;
  try {
    await once(video, 'loadeddata');
    // Recordings straight from MediaRecorder report an infinite duration.
    const known = Number.isFinite(video.duration) && video.duration > 0;
    const seconds = known ? Math.min(video.duration, VIDEO_MAX_SECONDS) : VIDEO_MAX_SECONDS;
    const total = Math.max(1, Math.floor(seconds * VIDEO_FPS));
    const [width, height] = fit(video.videoWidth, video.videoHeight, VIDEO_MAX_DIM);
    const ctx = canvasOf(width, height);
    const frames: SourceFrame[] = [];
    for (let i = 0; i < total; i++) {
      const time = i / VIDEO_FPS;
      if (i > 0) {
        video.currentTime = time;
        await once(video, 'seeked');
        // Past the end of a clip of unknown length the seek clamps; stop there.
        if (video.currentTime < time - 0.5 / VIDEO_FPS) break;
      }
      ctx.drawImage(video, 0, 0, width, height);
      frames.push({
        data: ctx.getImageData(0, 0, width, height).data,
        width,
        height,
        delayMs: Math.round(1000 / VIDEO_FPS),
      });
      onProgress(i + 1, total);
    }
    return {
      frames,
      width: video.videoWidth,
      height: video.videoHeight,
      trimmed: known ? video.duration > VIDEO_MAX_SECONDS + 0.05 : frames.length === total,
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
