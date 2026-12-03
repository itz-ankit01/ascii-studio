import { CHARSETS, DEFAULT_SETTINGS, type Settings } from '@ascii-studio/core';

export interface Preset {
  id: string;
  name: string;
  hint: string;
  settings: Settings;
}

const FALLBACK = 'ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace';

export const FONTS = [
  { label: 'JetBrains Mono', value: `"JetBrains Mono", ${FALLBACK}` },
  { label: 'IBM Plex Mono', value: `"IBM Plex Mono", ${FALLBACK}` },
  { label: 'Space Mono', value: `"Space Mono", ${FALLBACK}` },
  { label: 'System mono', value: FALLBACK },
  { label: 'Courier', value: '"Courier New", Courier, monospace' },
];

const base: Settings = { ...DEFAULT_SETTINGS, font: FONTS[0].value };

export const PRESETS: Preset[] = [
  {
    id: 'neon',
    name: 'Neon',
    hint: 'Bold coloured glyphs on black',
    settings: {
      ...base,
      width: 80,
      charset: CHARSETS.classic,
      color: true,
      colorBoost: 0.3,
      contrast: 0.15,
      fontWeight: 700,
      lineHeight: 1.05,
      spacing: 0.18,
    },
  },
  {
    id: 'dense',
    name: 'Dense mono',
    hint: 'Fine white-on-black grain',
    settings: {
      ...base,
      width: 200,
      charset: CHARSETS.detailed,
      color: false,
      fg: '#ffffff',
      dither: 'floyd',
      contrast: 0.3,
      fontSize: 6,
      lineHeight: 1.1,
    },
  },
  {
    id: 'terminal',
    name: 'Terminal',
    hint: 'Green phosphor',
    settings: {
      ...base,
      width: 110,
      charset: CHARSETS.simple,
      color: false,
      fg: '#3dff7a',
      bg: '#020904',
      contrast: 0.2,
      fontWeight: 400,
    },
  },
  {
    id: 'paper',
    name: 'Paper',
    hint: 'Shape-matched ink on paper',
    settings: {
      ...base,
      width: 110,
      charset: CHARSETS.ascii,
      mode: 'shape',
      color: false,
      fg: '#16150f',
      bg: '#f3efe4',
      fontWeight: 400,
    },
  },
  {
    id: 'braille',
    name: 'Braille',
    hint: '2×4 dots per character',
    settings: {
      ...base,
      width: 110,
      mode: 'braille',
      dither: 'floyd',
      color: false,
      contrast: 0.1,
    },
  },
  {
    id: 'outline',
    name: 'Outline',
    hint: 'Edges traced with line characters',
    settings: {
      ...base,
      width: 110,
      mode: 'edges',
      charset: ' .:',
      color: false,
      edgeThreshold: 0.14,
      fontWeight: 400,
    },
  },
];

export const DEFAULT_PRESET = PRESETS[0];

export const FG_SWATCHES = ['#ffffff', '#f2f0e9', '#3dff7a', '#f0b64c', '#6ad4ff', '#16150f'];
export const BG_SWATCHES = ['#000000', '#0b0b0d', '#020904', '#0a1020', '#f3efe4', '#ffffff'];
