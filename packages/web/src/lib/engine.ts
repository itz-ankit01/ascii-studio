import type { AsciiFrame, Settings } from '@ascii-studio/core';
import { useStore, type SourceInfo } from '../store';
import { ensureFont, glyphSetFor, layoutFor } from './glyphs';
import { decodeAnimation, decodeImage, decodeVideo, fileKind, sniffImage, VIDEO_MAX_SECONDS } from './media';
import type { ConvertParams, Request, Response, SourceFrame } from './protocol';

/** Settings that change how a frame is painted but not which characters it holds. */
const PAINT_ONLY: ReadonlySet<keyof Settings> = new Set(['fg', 'fontSize']);
/** Pause after the last settings change before an animation is converted in full. */
const FULL_JOB_DELAY = 220;

type Reply<T extends Response['type']> = Extract<Response, { type: T }>;

/** What is known about a source before the worker reports its frames. */
interface PendingSource {
  kind: SourceInfo['kind'];
  name: string;
  note?: string;
  /** Original pixel size, when the stored frames were reduced. */
  width?: number;
  height?: number;
}

const FORMAT_NAMES = { gif: 'GIF', webp: 'WebP', png: 'PNG', avif: 'AVIF', unknown: 'image' } as const;

/**
 * Owns the worker and the converted frames. Frame data stays out of the React store:
 * the preview polls `version` once per animation frame and repaints when it moves.
 */
class Engine {
  /** The finished result for the current source (one frame for stills and the webcam). */
  frames: AsciiFrame[] = [];
  /** A single frame shown while an animation is being reconverted. */
  preview: AsciiFrame | null = null;
  /** Bumps whenever the picture on screen may be out of date. */
  version = 0;
  /** Index of the animation frame the preview is showing. */
  cursor = 0;
  liveBusy = false;

  private worker = new Worker(new URL('../workers/ascii.worker.ts', import.meta.url), { type: 'module' });
  private sourceId = 0;
  private sourceFrames = 0;
  private sourceInfo: PendingSource | null = null;
  private live = false;
  private jobId = 0;
  private jobIsFull = false;
  private pending: AsciiFrame[] = [];
  private pendingCount = 0;
  private fullTimer = 0;
  private queued: (() => void) | null = null;
  private waiters: Array<(reply: Response) => void> = [];
  private stills = new Map<number, (frame: AsciiFrame | null) => void>();
  private stillId = 0;
  private lastTiming = 0;

  constructor() {
    this.worker.onmessage = (event: MessageEvent<Response>) => this.onMessage(event.data);
    this.worker.onerror = () => {
      useStore.getState().set({ error: 'The conversion worker stopped. Reload the page to continue.', progress: null });
    };
    useStore.subscribe((state, previous) => {
      if (state.settings === previous.settings) return;
      const keys = Object.keys(state.settings) as Array<keyof Settings>;
      void this.onSettings(keys.filter((key) => state.settings[key] !== previous.settings[key]));
    });
    void ensureFont(useStore.getState().settings).then(() => this.requestConvert());
  }

  /** The frame a still export should use. */
  current(): AsciiFrame | null {
    return this.preview ?? this.frames[this.cursor] ?? this.frames[0] ?? null;
  }

  async open(file: File): Promise<void> {
    const store = useStore.getState();
    const kind = fileKind(file);
    if (!kind) {
      store.set({ error: `${file.name} is not an image, GIF or video.` });
      return;
    }
    const id = this.beginSource({ kind, name: file.name });
    const info = this.sourceInfo!;
    const current = () => id === this.sourceId;
    const progress = (label: string) => (done: number, total: number) => {
      if (current()) useStore.getState().set({ progress: { label, done, total } });
    };
    try {
      if (kind === 'video') {
        const video = await decodeVideo(file, progress('Reading video'));
        if (!current()) return;
        if (video.trimmed) info.note = `First ${VIDEO_MAX_SECONDS} s only`;
        info.width = video.width;
        info.height = video.height;
        this.sendFrames(id, video.frames);
        return;
      }

      // Decide by content: a ".gif" from the web is often an animated WebP, and vice versa.
      const sniffed = await sniffImage(file);
      if (!current()) return;
      if (sniffed.format === 'gif') {
        const buffer = await file.arrayBuffer();
        if (current()) this.send({ type: 'loadGif', sourceId: id, buffer }, [buffer]);
        return;
      }
      if (sniffed.animated) {
        const animation = await decodeAnimation(file, sniffed.mime, progress('Reading frames'));
        if (!current()) return;
        if (animation) {
          if (animation.frames.length < animation.totalFrames) {
            info.note = `${animation.frames.length} of ${animation.totalFrames} frames kept`;
          }
          info.width = animation.width;
          info.height = animation.height;
          this.sendFrames(id, animation.frames);
          return;
        }
        info.note = `Only the first frame: this browser cannot read animated ${FORMAT_NAMES[sniffed.format]}. Chrome, Edge and Firefox can.`;
      }
      const frame = await decodeImage(file);
      if (current()) this.sendFrames(id, [frame]);
    } catch {
      if (!current()) return;
      useStore.getState().set({
        error: `${file.name} could not be opened. It may be damaged or in a format this browser cannot decode.`,
        progress: null,
      });
    }
  }

  /** Use already-decoded pixels (a webcam snapshot, the sample scene) as the source. */
  setStill(image: ImageData, name: string): void {
    const id = this.beginSource({ kind: 'image', name });
    this.sendFrames(id, [{ data: image.data, width: image.width, height: image.height, delayMs: 0 }]);
  }

  /** Switch to webcam frames; anything loaded from a file is dropped. */
  beginLive(): void {
    this.sourceId++;
    this.sourceFrames = 0;
    this.sourceInfo = null;
    this.live = true;
    this.liveBusy = false;
    this.frames = [];
    this.preview = null;
    this.cursor = 0;
    this.queued = null;
    window.clearTimeout(this.fullTimer);
    useStore.getState().set({ source: null, grid: null, progress: null, error: null });
    this.version++;
  }

  endLive(): void {
    if (!this.live) return;
    this.live = false;
    this.frames = [];
    useStore.getState().set({ grid: null, timing: null });
    this.version++;
  }

  /** Convert one webcam frame. Returns false when the previous one is still in flight. */
  pushLive(image: ImageData): boolean {
    if (!this.live || this.liveBusy) return false;
    this.liveBusy = true;
    this.send(
      { type: 'live', image: { data: image.data, width: image.width, height: image.height }, ...this.params() },
      [image.data.buffer],
    );
    return true;
  }

  /**
   * Convert the frame on screen again with some settings changed, without disturbing the
   * preview. Text exports use this: a destination's character cells and background differ
   * from the preview's, so its text has to be converted for it. Resolves to null when there
   * is nothing to convert.
   */
  convertStill(overrides: Partial<Settings>, cellAspect: number): Promise<AsciiFrame | null> {
    const settings = { ...useStore.getState().settings, ...overrides };
    const requestId = ++this.stillId;
    return new Promise((resolve) => {
      this.stills.set(requestId, resolve);
      this.send({
        type: 'still',
        requestId,
        index: this.cursor,
        settings,
        cellAspect,
        glyphs: settings.mode === 'shape' ? glyphSetFor(settings) : undefined,
      });
    });
  }

  /** Encode already-rendered RGBA frames into a GIF. `next` yields null when there are no more. */
  async encodeGif(
    width: number,
    height: number,
    colors: number,
    next: (index: number) => { data: Uint8ClampedArray; delayMs: number } | null,
  ): Promise<Uint8Array> {
    this.send({ type: 'gifStart', width, height, colors });
    for (let i = 0; ; i++) {
      const frame = next(i);
      if (!frame) break;
      this.send({ type: 'gifFrame', data: frame.data, delayMs: frame.delayMs }, [frame.data.buffer]);
      await this.reply('gifFrameDone');
    }
    this.send({ type: 'gifEnd' });
    return (await this.reply('gif')).bytes;
  }

  private beginSource(info: PendingSource): number {
    this.live = false;
    this.sourceInfo = info;
    window.clearTimeout(this.fullTimer);
    useStore.getState().set({ input: 'file', error: null, progress: null });
    return ++this.sourceId;
  }

  private sendFrames(sourceId: number, frames: SourceFrame[]): void {
    this.send(
      { type: 'setFrames', sourceId, frames },
      frames.map((frame) => frame.data.buffer),
    );
  }

  private send(message: Request, transfer: Transferable[] = []): void {
    this.worker.postMessage(message, transfer);
  }

  private reply<T extends Response['type']>(type: T): Promise<Reply<T>> {
    return new Promise((resolve, reject) => {
      this.waiters.push((reply) => {
        if (reply.type === type) resolve(reply as Reply<T>);
        else reject(new Error(`Expected ${type} from the worker, got ${reply.type}.`));
      });
    });
  }

  private params(): ConvertParams {
    const { settings } = useStore.getState();
    return {
      settings,
      cellAspect: layoutFor(settings).aspect,
      glyphs: settings.mode === 'shape' ? glyphSetFor(settings) : undefined,
    };
  }

  private async onSettings(changed: Array<keyof Settings>): Promise<void> {
    if (changed.some((key) => key === 'font' || key === 'fontWeight' || key === 'charset')) {
      await ensureFont(useStore.getState().settings);
    }
    this.version++;
    if (changed.every((key) => PAINT_ONLY.has(key))) return;
    this.requestConvert();
  }

  /** Reconvert the stored source with the current settings. */
  private requestConvert(): void {
    if (!this.sourceFrames) return;
    window.clearTimeout(this.fullTimer);
    if (this.sourceFrames > 1) useStore.getState().set({ progress: null });
    // Sliders fire faster than the screen refreshes; one request per frame is plenty.
    this.onNextFrame(() => {
      this.postJob(1);
      if (this.sourceFrames <= 1) return;
      // The frame on screen updates at once; the rest follow when the control settles.
      // The timer is armed only here, after the single-frame job has gone out, so the
      // full job is always the last one posted and the animation cannot be left frozen.
      window.clearTimeout(this.fullTimer);
      this.fullTimer = window.setTimeout(() => this.postJob(this.sourceFrames), FULL_JOB_DELAY);
    });
  }

  private onNextFrame(task: () => void): void {
    const idle = this.queued === null;
    this.queued = task;
    if (!idle) return;
    requestAnimationFrame(() => {
      const run = this.queued;
      this.queued = null;
      run?.();
    });
  }

  private postJob(count: number): void {
    if (!this.sourceFrames) return;
    this.jobId++;
    this.jobIsFull = count >= this.sourceFrames;
    if (this.jobIsFull && this.sourceFrames > 1) {
      this.pending = new Array<AsciiFrame>(this.sourceFrames);
      this.pendingCount = 0;
    }
    this.send({
      type: 'convert',
      jobId: this.jobId,
      first: this.cursor % this.sourceFrames,
      count,
      ...this.params(),
    });
  }

  private onMessage(msg: Response): void {
    const store = useStore.getState();
    switch (msg.type) {
      case 'source': {
        if (msg.sourceId !== this.sourceId || !this.sourceInfo) return;
        this.sourceFrames = msg.frameCount;
        this.frames = [];
        this.preview = null;
        this.cursor = 0;
        // A conversion queued for the previous source must not run against this one.
        this.queued = null;
        window.clearTimeout(this.fullTimer);
        const info = this.sourceInfo;
        const note =
          info.note ?? (msg.totalFrames > msg.frameCount ? `${msg.frameCount} of ${msg.totalFrames} frames kept` : undefined);
        store.set({
          source: {
            kind: info.kind === 'image' && msg.frameCount > 1 ? 'animation' : info.kind,
            name: info.name,
            note,
            width: info.width ?? msg.width,
            height: info.height ?? msg.height,
            frames: msg.frameCount,
          },
          playing: true,
          progress: null,
        });
        this.postJob(this.sourceFrames);
        break;
      }

      case 'frame': {
        if (msg.jobId !== this.jobId) return;
        const { cols, rows } = msg.frame;
        if (store.grid?.cols !== cols || store.grid?.rows !== rows) store.set({ grid: { cols, rows } });
        if (this.sourceFrames <= 1) {
          this.frames = [msg.frame];
        } else if (this.jobIsFull) {
          if (this.pendingCount === 0) this.preview = msg.frame;
          this.pending[msg.index] = msg.frame;
          this.pendingCount++;
          store.set({ progress: { label: 'Converting frames', done: this.pendingCount, total: this.sourceFrames } });
        } else {
          this.preview = msg.frame;
        }
        this.version++;
        break;
      }

      case 'done': {
        if (msg.jobId !== this.jobId) return;
        if (this.jobIsFull && this.sourceFrames > 1) {
          this.frames = this.pending;
          this.pending = [];
          this.preview = null;
          store.set({ progress: null });
          this.version++;
        }
        if (this.jobIsFull) store.set({ timing: msg.ms });
        break;
      }

      case 'live': {
        this.liveBusy = false;
        if (!this.live) return;
        const { cols, rows } = msg.frame;
        if (store.grid?.cols !== cols || store.grid?.rows !== rows) store.set({ grid: { cols, rows } });
        // The readout would otherwise re-render thirty times a second.
        const now = performance.now();
        if (now - this.lastTiming > 500) {
          this.lastTiming = now;
          store.set({ timing: msg.ms });
        }
        this.frames = [msg.frame];
        this.version++;
        break;
      }

      case 'still':
        this.stills.get(msg.requestId)?.(msg.frame);
        this.stills.delete(msg.requestId);
        break;

      case 'gifFrameDone':
      case 'gif':
        this.waiters.shift()?.(msg);
        break;

      case 'error':
        if (msg.sourceId !== undefined && msg.sourceId !== this.sourceId) return;
        store.set({ error: msg.message, progress: null });
        break;
    }
  }
}

export const engine = new Engine();
