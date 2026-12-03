import type { Settings } from '@ascii-studio/core';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_PRESET, PRESETS } from './lib/presets';

export interface SourceInfo {
  kind: 'image' | 'animation' | 'video';
  name: string;
  width: number;
  height: number;
  frames: number;
  /** Shown under the file name when not all of the input could be used. */
  note?: string;
}

/** `blocked`: permission denied. `missing`: no camera, or the browser cannot provide one. */
export type CameraState = 'off' | 'starting' | 'live' | 'blocked' | 'missing';

export interface Progress {
  label: string;
  done: number;
  total: number;
}

interface Data {
  settings: Settings;
  /** Id of the preset the settings still match, or null once anything was changed by hand. */
  preset: string | null;
  input: 'file' | 'camera';
  source: SourceInfo | null;
  camera: CameraState;
  mirror: boolean;
  playing: boolean;
  zoom: 'fit' | 'actual';
  grid: { cols: number; rows: number } | null;
  progress: Progress | null;
  /** Milliseconds the last conversion took. */
  timing: number | null;
  error: string | null;
  notice: string | null;
}

interface Actions {
  update: (patch: Partial<Settings>) => void;
  applyPreset: (id: string) => void;
  set: (patch: Partial<Data>) => void;
}

export const useStore = create<Data & Actions>()(
  persist(
    (set) => ({
      settings: DEFAULT_PRESET.settings,
      preset: DEFAULT_PRESET.id,
      input: 'file',
      source: null,
      camera: 'off',
      mirror: true,
      playing: true,
      zoom: 'fit',
      grid: null,
      progress: null,
      timing: null,
      error: null,
      notice: null,
      update: (patch) => set((state) => ({ settings: { ...state.settings, ...patch }, preset: null })),
      applyPreset: (id) => {
        const preset = PRESETS.find((p) => p.id === id);
        if (preset) set({ settings: preset.settings, preset: id });
      },
      set: (patch) => set(patch),
    }),
    {
      name: 'ascii-studio',
      version: 1,
      partialize: (state) => ({ settings: state.settings, preset: state.preset, mirror: state.mirror }),
      // Settings added in a later version fall back to their defaults.
      merge: (saved, current) => {
        const stored = (saved ?? {}) as Partial<Data>;
        return { ...current, ...stored, settings: { ...current.settings, ...stored.settings } };
      },
    },
  ),
);

let noticeTimer = 0;

/** Brief confirmation in the status bar. */
export function notify(text: string): void {
  window.clearTimeout(noticeTimer);
  useStore.getState().set({ notice: text });
  noticeTimer = window.setTimeout(() => useStore.getState().set({ notice: null }), 2600);
}
