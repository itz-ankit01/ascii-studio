import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { TEXT_TARGETS, formatForTarget, shellCommand, textTarget, type AsciiFrame } from '../src';

function frameOf(lines: string[], colors?: number[]): AsciiFrame {
  const cols = lines[0].length;
  const codes = Uint16Array.from(lines.join(''), (ch) => ch.charCodeAt(0));
  return { cols, rows: lines.length, codes, colors: colors && Uint8ClampedArray.from(colors), delayMs: 0 };
}

const RED = [255, 0, 0];
const BLUE = [0, 0, 255];

describe('text targets', () => {
  it('knows the limits the destinations enforce', () => {
    expect(textTarget('discord').limit).toBe(2000);
    expect(textTarget('slack').limit).toBe(40000);
    expect(textTarget('github').limit).toBeUndefined();
    expect(TEXT_TARGETS.filter((target) => target.color).map((target) => target.id)).toEqual(['terminal']);
  });

  it('gives every destination a cell that is taller than it is wide', () => {
    for (const target of TEXT_TARGETS) {
      expect(target.cellAspect).toBeGreaterThan(0.3);
      expect(target.cellAspect).toBeLessThan(0.6);
    }
  });
});

describe('formatForTarget', () => {
  it('drops blank cells at the end of a row and keeps the ones inside it', () => {
    expect(formatForTarget(frameOf(['  a b  ', '       ', 'c      ']), 'plain')).toBe('  a b\n\nc');
  });

  it('treats the empty braille pattern as blank too', () => {
    expect(formatForTarget(frameOf(['⠁⠀⠀', '⠀⠂⠀']), 'plain')).toBe('⠁\n⠀⠂');
  });

  it('wraps Discord text in a code block and counts the wrapper in its length', () => {
    const text = formatForTarget(frameOf(['ab', 'cd']), 'discord');
    expect(text).toBe('```\nab\ncd\n```');
    expect(text.length).toBe(13);
  });

  it('keeps backticks in the art from closing a Discord code block', () => {
    const text = formatForTarget(frameOf(['a```b']), 'discord');
    expect(text).toBe("```\na'''b\n```");
    expect(text.match(/```/g)).toHaveLength(2);
  });

  it('fences GitHub text with more backticks than the art contains', () => {
    expect(formatForTarget(frameOf(['a`b']), 'github')).toBe('```text\na`b\n```');
    expect(formatForTarget(frameOf(['a````b']), 'github')).toBe('`````text\na````b\n`````');
  });

  it('sends Slack the bare rows, for pasting into a code block opened there', () => {
    expect(formatForTarget(frameOf(['ab ', ' c ']), 'slack')).toBe('ab\n c');
  });

  it('writes terminal text without escape codes when there are no colours', () => {
    expect(formatForTarget(frameOf(['ab']), 'terminal')).toBe('ab');
  });

  it('colours terminal text with one escape per run and resets at the end of each row', () => {
    const text = formatForTarget(frameOf(['aab', 'c  '], [...RED, ...RED, ...BLUE, ...BLUE, ...RED, ...RED]), 'terminal');
    expect(text).toBe('\x1b[38;2;255;0;0maa\x1b[38;2;0;0;255mb\x1b[0m\n\x1b[38;2;0;0;255mc\x1b[0m');
  });

  it('does not spend an escape on a blank cell between two characters of one colour', () => {
    const text = formatForTarget(frameOf(['a a'], [...RED, ...BLUE, ...RED]), 'terminal');
    expect(text).toBe('\x1b[38;2;255;0;0ma a\x1b[0m');
  });

  it('leaves an all-blank row empty, with no reset code', () => {
    expect(formatForTarget(frameOf(['   ', 'a  '], [...RED, ...RED, ...RED, ...RED, ...RED, ...RED]), 'terminal')).toBe(
      '\n\x1b[38;2;255;0;0ma\x1b[0m',
    );
  });
});

describe('shellCommand', () => {
  const print = (command: string) => execFileSync('bash', ['-c', command], { encoding: 'utf8' });

  it('prints exactly the terminal text when run in a shell', () => {
    const text = formatForTarget(frameOf(['aab', 'c  '], [...RED, ...RED, ...BLUE, ...BLUE, ...RED, ...RED]), 'terminal');
    expect(print(shellCommand(text))).toBe(`${text}\n`);
  });

  it('survives every character a shell or printf would otherwise interpret', () => {
    const awkward = 'it\'s 100% \\n $HOME `id` "q" \\\\ %s !';
    expect(print(shellCommand(awkward))).toBe(`${awkward}\n`);
  });
});
