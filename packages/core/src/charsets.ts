/** Character ramps, each ordered from least ink to most ink. */
export const CHARSETS = {
  classic: ' .,:;i1tfLCG08@',
  simple: ' .:-=+*#%@',
  detailed: ' .\'`^",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$',
  blocks: ' ░▒▓█',
  ascii: Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(''),
} as const;

export type CharsetName = keyof typeof CHARSETS;

export const CHARSET_LABELS: Record<CharsetName, string> = {
  classic: 'Classic',
  simple: 'Simple',
  detailed: 'Detailed',
  blocks: 'Blocks',
  ascii: 'Full ASCII',
};

/** Keeps single-code-unit characters and drops control characters, so one cell is always one glyph. */
export function sanitizeCharset(input: string): string {
  let out = '';
  for (const ch of input) {
    if (ch.length !== 1) continue;
    const code = ch.charCodeAt(0);
    if (code < 32 || code === 127) continue;
    out += ch;
  }
  return out.length ? out : CHARSETS.classic;
}
