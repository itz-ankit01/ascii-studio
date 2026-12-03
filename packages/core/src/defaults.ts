import { CHARSETS } from './charsets';
import type { Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  width: 100,
  charset: CHARSETS.classic,
  mode: 'luminance',
  invert: false,
  brightness: 0,
  contrast: 0.15,
  gamma: 1,
  equalize: false,
  dither: 'none',
  edgeThreshold: 0.18,
  color: true,
  colorBoost: 0.35,
  font: '"JetBrains Mono", ui-monospace, Menlo, Consolas, monospace',
  fontWeight: 700,
  fontSize: 12,
  lineHeight: 1.2,
  spacing: 0,
  fg: '#f2f0e9',
  bg: '#000000',
};
