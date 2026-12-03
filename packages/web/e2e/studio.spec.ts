import { expect, test, type Download, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const fixture = (name: string) => path.join(import.meta.dirname, 'fixtures', name);
const CLASSIC = ' .,:;i1tfLCG08@';

async function open(page: Page, file: string): Promise<void> {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Choose a file' }).first().click(),
  ]);
  await chooser.setFiles(fixture(file));
}

async function save(page: Page, button: string): Promise<{ download: Download; bytes: Buffer }> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: button, exact: true }).click(),
  ]);
  return { download, bytes: await readFile(await download.path()) };
}

/** Save through the Image dialog, after choosing the given options in it. */
async function saveImage(page: Page, choices: string[]): Promise<{ download: Download; bytes: Buffer }> {
  await page.getByRole('button', { name: 'Image', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Save as image' });
  for (const choice of choices) await dialog.getByRole('radio', { name: choice, exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: /^Download/ }).click()]);
  return { download, bytes: await readFile(await download.path()) };
}

/** Width and height an image file decodes to in the browser: proof it is a valid image. */
function decodedSize(page: Page, bytes: Buffer, type: string): Promise<[number, number]> {
  return page.evaluate(
    async ({ base64, type }) => {
      const image = new Image();
      image.src = `data:${type};base64,${base64}`;
      await image.decode();
      return [image.naturalWidth, image.naturalHeight] as [number, number];
    },
    { base64: bytes.toString('base64'), type },
  );
}

/** Per-frame delays in ms, read by walking the GIF's block structure. */
function gifDelays(gif: Buffer): number[] {
  const delays: number[] = [];
  const tableSize = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  let at = 13 + tableSize(gif[10]);
  const skipSubBlocks = () => {
    while (gif[at] !== 0) at += gif[at] + 1;
    at++;
  };
  while (at < gif.length && gif[at] !== 0x3b) {
    if (gif[at] === 0x21) {
      // Extension. 0xF9 is the graphic control block that carries the frame delay.
      if (gif[at + 1] === 0xf9) delays.push(gif.readUInt16LE(at + 4) * 10);
      at += 2;
      skipSubBlocks();
    } else if (gif[at] === 0x2c) {
      // Image: descriptor, optional local colour table, LZW code size, then the pixel data.
      at += 10 + tableSize(gif[at + 9]) + 1;
      skipSubBlocks();
    } else {
      throw new Error(`Unexpected GIF block 0x${gif[at].toString(16)} at byte ${at}`);
    }
  }
  return delays;
}

const grid = (page: Page) => page.getByTestId('grid');
const status = (page: Page) => page.getByTestId('status');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('starts empty, with exports disabled', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Nothing to convert yet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Image', exact: true })).toBeDisabled();
});

/** Open the text dialog and choose where the text is going. */
async function textFor(page: Page, destination: string): Promise<Locator> {
  const dialog = page.getByRole('dialog', { name: 'Copy as text' });
  if (!(await dialog.isVisible())) await page.getByRole('button', { name: 'Text', exact: true }).click();
  await dialog.getByRole('radio', { name: destination, exact: true }).click();
  return dialog;
}

async function copied(page: Page, dialog: Locator, button = 'Copy'): Promise<string> {
  await dialog.getByRole('button', { name: button, exact: true }).click();
  await expect(dialog.getByTestId('text-status')).toContainText('Copied');
  return page.evaluate(() => navigator.clipboard.readText());
}

test('converts an uploaded image and saves it as plain text', async ({ page }) => {
  await open(page, 'ramp.png');
  await expect(grid(page)).toHaveText(/^80 × \d+ characters$/);

  const dialog = await textFor(page, 'Plain text');
  // 200 × 100 px at 80 columns in cells half as wide as tall: 80 × 20.
  await expect(dialog.getByTestId('text-size')).toHaveText(/^80 × 20 · /);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Download .txt' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('ramp-ascii.txt');
  const lines = (await readFile(await download.path())).toString('utf8').trimEnd().split('\n');
  expect(lines).toHaveLength(20);
  // A black-to-white ramp must walk the character set from its sparsest to its densest end.
  const first = lines[0];
  expect(first).toHaveLength(80);
  expect(first[0]).toBe(' ');
  expect(first.at(-1)).toBe('@');
  const ranks = Array.from(first, (ch) => CLASSIC.indexOf(ch));
  expect(ranks).not.toContain(-1);
  expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
});

test('reconverts when a setting changes', async ({ page }) => {
  await open(page, 'ramp.png');
  await expect(grid(page)).toHaveText(/^80 ×/);

  await page.getByRole('button', { name: 'Terminal', exact: true }).click();
  await expect(grid(page)).toHaveText(/^110 ×/);

  await page.getByRole('slider', { name: 'Width' }).fill('40');
  await expect(grid(page)).toHaveText(/^40 ×/);

  await page.getByRole('switch', { name: 'Invert' }).click();
  const dialog = await textFor(page, 'Plain text');
  await expect(dialog.getByTestId('text-size')).toHaveText(/^40 × /);
  // Inverted, the dark left-hand side is now the dense one.
  expect((await copied(page, dialog)).split('\n')[0][0]).toBe('@');
});

test('fits text to where it will be pasted', async ({ page }) => {
  await page.getByRole('button', { name: 'Load the sample', exact: true }).click();
  await expect(grid(page)).toHaveText(/^80 ×/);

  // Discord: one message holds 2,000 characters, so the text is narrowed and arrives fenced.
  const dialog = await textFor(page, 'Discord');
  await expect(dialog.getByText(/^Narrowed to \d+ columns to fit Discord/)).toBeVisible();
  const discord = await copied(page, dialog);
  expect(discord.length).toBeLessThanOrEqual(2000);
  expect(discord.startsWith('```\n')).toBe(true);
  expect(discord.endsWith('\n```')).toBe(true);

  // The narrowing was for Discord only: GitHub has no limit and gets the full width, on a light page.
  await textFor(page, 'GitHub');
  await expect(dialog.getByTestId('text-size')).toHaveText(/^80 × /);
  const github = await copied(page, dialog);
  expect(github.startsWith('```text\n')).toBe(true);
  // The top of the sample is dark sky: sparse characters for Discord's dark page, dense ones here.
  expect(discord.split('\n')[2].trim().length).toBeLessThan(github.split('\n')[2].trim().length);

  // Terminal: colour travels as escape codes inside a command that printf can expand.
  await textFor(page, 'Terminal');
  const command = await copied(page, dialog, 'Copy command');
  expect(command.startsWith("printf '%b\\n' '")).toBe(true);
  expect(command).toContain('\\033[38;2;');

  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});

test('exports a PNG and a coloured HTML page', async ({ page }) => {
  await page.getByRole('button', { name: 'Load the sample', exact: true }).click();
  await expect(grid(page)).toBeVisible();

  const png = await saveImage(page, ['PNG', 'Screen']);
  expect(png.bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
  expect(png.bytes.length).toBeGreaterThan(20_000);

  // Print size sets the longer side exactly.
  const print = await saveImage(page, ['PNG', '4,000 px']);
  const [width, height] = await decodedSize(page, print.bytes, 'image/png');
  expect(Math.max(width, height)).toBe(4000);

  const html = (await save(page, '.html')).bytes.toString('utf8');
  expect(html).toContain('<pre>');
  expect(html).toMatch(/<span style="color:#[0-9a-f]{6}">/);
});

test('saves SVG as editable text or as outlines that need no font', async ({ page }) => {
  await page.getByRole('button', { name: 'Load the sample', exact: true }).click();
  await expect(grid(page)).toHaveText(/^80 × 74/);

  const text = await saveImage(page, ['SVG', 'Editable text']);
  expect(text.download.suggestedFilename()).toBe('sample-scene-ascii.svg');
  const textSvg = text.bytes.toString('utf8');
  expect(textSvg).toContain('<text ');
  expect(textSvg).toMatch(/<tspan x="[\d. ]+" fill="#[0-9a-f]{6}">/);

  const outlines = await saveImage(page, ['SVG', 'Outlines']);
  const outlineSvg = outlines.bytes.toString('utf8');
  expect(outlineSvg).not.toContain('<text');
  // A NaN anywhere in path data stops the browser drawing the rest of that path.
  expect(outlineSvg).not.toContain('NaN');
  expect(outlineSvg).toMatch(/<path fill="#[0-9a-f]{6}" d="M/);
  await expect(status(page)).toHaveText(/^Saved SVG, [\d,]+ KB$/);

  // Both are valid images of the same size.
  const [a, b] = [await decodedSize(page, text.bytes, 'image/svg+xml'), await decodedSize(page, outlines.bytes, 'image/svg+xml')];
  expect(a).toEqual(b);
  expect(a[0]).toBeGreaterThan(400);

  // A system font cannot be outlined from a web page, so the choice is withheld and explained.
  await page.getByLabel('Font', { exact: true }).selectOption({ label: 'System mono' });
  await page.getByRole('button', { name: 'Image', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Save as image' });
  await expect(dialog.getByRole('radio', { name: 'Outlines' })).toBeDisabled();
  await expect(dialog.getByTestId('image-note')).toContainText('Outlines need one of the bundled fonts');
});

test('converts every frame of a GIF and exports an animated GIF with the same timing', async ({ page }) => {
  await open(page, 'ball.gif');
  await expect(page.locator('aside dl')).toContainText('Frames12');
  await expect(page.getByRole('progressbar')).toHaveCount(0);

  const { download, bytes } = await save(page, 'Animated .gif');
  expect(download.suggestedFilename()).toBe('ball-ascii.gif');
  expect(bytes.subarray(0, 6).toString('latin1')).toBe('GIF89a');
  await expect(status(page)).toHaveText(/^Saved GIF, 12 frames/);

  expect(gifDelays(bytes)).toEqual([120, 60, 120, 60, 120, 60, 120, 60, 120, 60, 120, 60]);
});

test('reads every frame of an animated WebP, which sites often serve in place of a GIF', async ({ page }) => {
  await open(page, 'ball.webp');
  await expect(page.locator('aside dl')).toContainText('Frames12');
  await expect(page.getByRole('progressbar')).toHaveCount(0);

  const { bytes } = await save(page, 'Animated .gif');
  expect(gifDelays(bytes)).toEqual([120, 60, 120, 60, 120, 60, 120, 60, 120, 60, 120, 60]);
});

test('says which frame a still export of an animation took', async ({ page }) => {
  await open(page, 'ball.gif');
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  await page.getByRole('button', { name: 'Pause' }).click();
  await saveImage(page, ['PNG']);
  await expect(status(page)).toHaveText(/frame \d+ of 12 only\. Use \.gif for the animation$/);
});

test('shows the webcam live and freezes a snapshot for editing', async ({ page }) => {
  await page.getByRole('radio', { name: 'Webcam' }).click();
  await expect(page.getByRole('heading', { name: 'The camera is off' })).toBeVisible();

  await page.getByRole('button', { name: 'Turn on camera' }).click();
  await expect(grid(page)).toHaveText(/^80 × \d+ characters$/);
  await expect(page.getByTestId('statusbar')).toContainText('ms per frame');

  await page.getByRole('button', { name: 'Take snapshot' }).click();
  await expect(page.getByRole('radio', { name: 'File' })).toBeChecked();
  await expect(page.locator('aside dl')).toContainText(/selfie-.*\.png/);
  await expect(grid(page)).toBeVisible();
});

test('explains why a file that is not a picture was rejected', async ({ page }) => {
  await open(page, 'notes.txt');
  await expect(page.getByRole('alert')).toContainText('notes.txt is not an image, GIF or video.');
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('remembers the chosen look after a reload', async ({ page }) => {
  await page.getByRole('button', { name: 'Braille', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Braille', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('radio', { name: 'Braille' })).toBeChecked();
});

test('explains the four methods with live figures, linked from the tool', async ({ page }) => {
  await page.getByRole('link', { name: 'How it works' }).first().click();
  await expect(page).toHaveURL(/\/how-it-works\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Four ways to turn a picture into text');
  await expect(page.locator('figure')).toHaveCount(5);
  // Figure 2 found a pair that makes its point: one ramp character, two different shape characters.
  await expect(page.locator('figure').nth(1).getByText(/^average brightness/)).toHaveCount(2);

  // The figures react: moving the selected cell changes what figure 1 reports.
  const first = page.locator('figure').first();
  const readout = first.getByText(/of the way along 15 characters/);
  const before = await readout.textContent();
  const view = first.getByRole('application');
  await view.focus();
  for (let i = 0; i < 12; i++) await view.press('ArrowUp');
  await expect(readout).not.toHaveText(before!);

  // A reader's own picture replaces the scene, on the device.
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Use your own picture' }).click()]);
  await chooser.setFiles(fixture('ramp.png'));
  await expect(page.getByText('ramp.png')).toBeVisible();
  await expect(first.getByText(/^\d+ × \d+ characters for a 200 × 100 picture\.$/)).toBeVisible();

  await page.getByRole('link', { name: 'Open ASCII Studio' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing to convert yet' })).toBeVisible();
});
