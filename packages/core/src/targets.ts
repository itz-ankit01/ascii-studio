import { colorKey, isBlank, keyRgb } from './render';
import type { AsciiFrame } from './types';

export type TextTargetId = 'plain' | 'discord' | 'slack' | 'github' | 'terminal';

/**
 * A place ASCII text gets pasted. Each one shows monospace text in cells of a different
 * shape, on a different background, and some cap the length, so the same characters do
 * not look the same everywhere. Converting for the destination is what keeps the picture
 * from arriving stretched, inverted or cut off.
 */
export interface TextTarget {
  id: TextTargetId;
  label: string;
  /** Width ÷ height of one character cell where the text will be read. */
  cellAspect: number;
  /** The background most readers see there. Decides whether dense characters mean light or dark. */
  background: 'dark' | 'light';
  /** Longest single message, in UTF-16 code units, which is how these services count. */
  limit?: number;
  /** Whether the destination can show a colour per character. */
  color: boolean;
  extension: string;
}

export const TEXT_TARGETS: readonly TextTarget[] = [
  { id: 'plain', label: 'Plain text', cellAspect: 0.5, background: 'dark', color: false, extension: 'txt' },
  // Code blocks are 14 px monospace on 18 px lines. Longer messages are turned into a file attachment.
  { id: 'discord', label: 'Discord', cellAspect: 0.47, background: 'dark', limit: 2000, color: false, extension: 'txt' },
  // Code blocks are 12 px monospace on 18 px lines, dark text on a pale block in the default theme.
  { id: 'slack', label: 'Slack', cellAspect: 0.4, background: 'light', limit: 40000, color: false, extension: 'txt' },
  // Rendered Markdown sets code at 85% size with a line height of 1.45.
  { id: 'github', label: 'GitHub', cellAspect: 0.41, background: 'light', color: false, extension: 'md' },
  { id: 'terminal', label: 'Terminal', cellAspect: 0.5, background: 'dark', color: true, extension: 'ans' },
];

export function textTarget(id: TextTargetId): TextTarget {
  return TEXT_TARGETS.find((target) => target.id === id) ?? TEXT_TARGETS[0];
}

const ESC = '\x1b';

/** Where each row's ink ends: trailing blank cells carry nothing and only add length. */
function rowEnds(frame: AsciiFrame): number[] {
  const { cols, rows, codes } = frame;
  const ends: number[] = [];
  for (let r = 0; r < rows; r++) {
    const start = r * cols;
    let end = start + cols;
    while (end > start && isBlank(codes[end - 1])) end--;
    ends.push(end);
  }
  return ends;
}

function plainRows(frame: AsciiFrame): string[] {
  return rowEnds(frame).map((end, r) => String.fromCharCode(...frame.codes.subarray(r * frame.cols, end)));
}

/** 24-bit colour escapes, one per run of same-coloured characters, reset at the end of each row. */
function ansiRows(frame: AsciiFrame): string[] {
  const { cols, codes, colors } = frame;
  if (!colors) return plainRows(frame);
  return rowEnds(frame).map((end, r) => {
    let line = '';
    let last = -1;
    for (let i = r * cols; i < end; i++) {
      const code = codes[i];
      // A blank cell shows no colour, so it never needs an escape of its own.
      if (!isBlank(code)) {
        const key = colorKey(colors, i);
        if (key !== last) {
          line += `${ESC}[38;2;${keyRgb(key).join(';')}m`;
          last = key;
        }
      }
      line += String.fromCharCode(code);
    }
    return last < 0 ? line : `${line}${ESC}[0m`;
  });
}

function longestRun(text: string, ch: string): number {
  let best = 0;
  let run = 0;
  for (const c of text) {
    run = c === ch ? run + 1 : 0;
    if (run > best) best = run;
  }
  return best;
}

/**
 * The text to paste into a destination, wrapped and adjusted the way that destination needs.
 * The frame should already have been converted with the target's cell aspect and background.
 */
export function formatForTarget(frame: AsciiFrame, id: TextTargetId): string {
  switch (id) {
    case 'discord': {
      // Three backticks end the block, and Discord has no longer fence to fall back on, so a
      // backtick in the art becomes the nearest plain mark.
      const body = plainRows(frame).join('\n').replaceAll('`', "'");
      return `\`\`\`\n${body}\n\`\`\``;
    }
    case 'github': {
      const body = plainRows(frame).join('\n');
      // Markdown lets a fence be any length, so use one longer than any backtick run in the art.
      const fence = '`'.repeat(Math.max(3, longestRun(body, '`') + 1));
      return `${fence}text\n${body}\n${fence}`;
    }
    case 'terminal':
      return ansiRows(frame).join('\n');
    // For Slack the dependable route is to open a code block there first and paste into it,
    // so the rows go out bare, like plain text.
    case 'slack':
    case 'plain':
    default:
      return plainRows(frame).join('\n');
  }
}

/**
 * A command that prints terminal text when pasted at a shell prompt. Escape codes cannot be
 * pasted directly (the shell would treat them as keystrokes), so they travel as `\033`
 * sequences for `printf %b` to expand.
 */
export function shellCommand(text: string): string {
  const body = text
    .replaceAll('\\', '\\\\')
    .replaceAll(ESC, '\\033')
    .replaceAll('\n', '\\n')
    .replaceAll("'", "'\\''");
  return `printf '%b\\n' '${body}'`;
}
