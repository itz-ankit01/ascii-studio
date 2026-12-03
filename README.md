# ASCII Studio

Turn images, GIFs, short videos and your webcam into ASCII art. Everything runs in the
browser tab: no file or camera frame is uploaded anywhere.

## Run it

Needs Node 20.19+ or 22.12+ (what Vite 8 requires).

```sh
npm install
npm run dev        # http://localhost:5173
```

Drop a file anywhere in the window, paste one from the clipboard, switch to the webcam,
or click "Load the sample".

The page at `/how-it-works/` explains the four conversion methods with live figures that
run the engine in the browser, on a drawn scene or the reader's own picture.

## What it does

- **Inputs**: JPG, PNG, WebP and other still images; animated GIF, WebP, APNG and AVIF;
  MP4 and WebM clips (and any other video the browser can play); a live webcam feed with
  a snapshot button. Files are identified by their content, not their name: "GIFs" saved
  from the web are often animated WebP.
- **Looks**: six presets. "Neon" is bold coloured glyphs on black, "Dense mono" is fine
  white-on-black grain; the others are Terminal, Paper, Braille and Outline.
- **Controls**: width in columns, conversion method, character set (five built in, or type
  your own), brightness, contrast, gamma, dithering, invert, histogram equalisation,
  colour from the image or one colour, background, font, weight, size, line height and
  letter spacing. Settings are remembered between visits.
- **Exports**: text, `.html` (keeps the colours), images, and an animated `.gif` for
  animated and video sources with the original frame timing. For an animation the first
  three export the frame on screen.
- **Images**: PNG at screen size or with the longer side at 4,000 or 8,000 px for print,
  and SVG in two forms. Editable text keeps characters as text for design tools, each
  pinned to its cell. Outlines turn every character into a filled shape that needs no
  font, for print and for cutting or embroidery software; they are read from the bundled
  fonts with opentype.js, so system fonts can only be exported as editable text.
- **Text that survives pasting**: the Text button converts again for where the text is
  going. Discord, Slack, GitHub and terminals each show monospace text in cells of a
  different shape and on a different background, so text made for one looks stretched or
  inverted in another. Discord output is narrowed to fit its 2,000-character message
  limit and fenced as a code block; terminal output carries 24-bit colour and can be
  copied as a ready-to-paste `printf` command.

## How the conversion works

Every input goes through one pipeline in `packages/core`:

```
decode → area-average to the character grid → grayscale → tone → map to characters → render
```

The grid has `rows = cols × (height / width) × cell aspect`, where the cell aspect is
measured from the output font (about 0.5), so pictures are not stretched.

| Method  | Samples per cell | How a character is chosen |
| ------- | ---------------- | ------------------------- |
| Ramp    | 1                | Brightness indexes into the character set, optionally dithered. |
| Edges   | 2 × 4            | Ramp, with `\| / - \` drawn where a thinned Sobel gradient is strong. |
| Shape   | 2 × 4            | The glyph whose rasterised shape is closest to the cell's pixels. |
| Braille | 2 × 4            | Each sample is one dot of a Unicode braille cell. |

Shape matching compares each cell with a bitmap of every glyph, drawn by the browser in
the chosen font. Matching the cell's average brightness is weighted above matching its
internal shape (`TONE_WEIGHT` in `convert.ts`); without that, thin-stroked glyphs lose to
a blank cell for every mid grey and the picture collapses to blank-or-heavy.

On a light background the ramp flips automatically, so dark ink still draws a positive
picture. "Invert" then gives the negative.

## Layout

```
packages/core/          conversion engine: pure TypeScript, no DOM access, unit tested
  src/convert.ts          pixels → character grid (+ colours)
  src/filters.ts          tone curve, equalisation, dithering, Sobel
  src/render.ts           grid → canvas / HTML / text
  src/targets.ts          text formats for Discord, Slack, GitHub and terminals
  src/svg.ts              grid → SVG, as editable text or outlines
  src/charsets.ts         built-in character ramps
packages/web/           React + Vite + Tailwind app
  src/workers/ascii.worker.ts   conversion, GIF decode and GIF encode, off the main thread
  src/lib/engine.ts             owns the worker, the source and the converted frames
  src/lib/glyphs.ts             font measurement and glyph bitmaps
  src/lib/gif.ts                GIF frame compositing (gifuct-js)
  src/lib/media.ts              format detection; image, animation and video decoding
  src/lib/limits.ts             frame-count and size caps for animations
  src/lib/export.ts             HTML, PNG, SVG and GIF export
  src/lib/outlines.ts           glyph outlines from the bundled fonts, for SVG
  src/components/               Upload, Webcam, Settings, Preview, Export, TextExport, ImageExport
  src/explainer/                the /how-it-works/ page and its live figures
  e2e/                          Playwright tests
cli/ascii_studio.py     Python command line version (Pillow)
```

Converted frames are kept out of the React store. The preview polls the engine once per
animation frame and repaints only when something changed, which is what lets the webcam
run at the camera's frame rate.

## Commands

```sh
npm test             # core unit tests (Vitest)
npm run typecheck    # both packages
npm run build        # production build in packages/web/dist
npm run test:e2e     # browser tests against the production build
```

The browser tests use Playwright's Chromium (`npx playwright install chromium` once), or
an installed Chrome with `PW_CHANNEL=chrome npm run test:e2e`.

## Search and AI answer engines

Every page's text is plain HTML, so crawlers that never run JavaScript (most AI answer
engines' crawlers among them) can read it; the tool and the explainer's figures are
JavaScript mounted into those pages. `packages/web/seo.ts` lists the pages and adds
canonical links, social preview tags, `robots.txt` and `sitemap.xml` at build time.
The site address comes from `VITE_SITE_URL` in `packages/web/.env`.

| Page | Aimed at |
| ---- | -------- |
| `/` | ASCII art converter |
| `/image-to-ascii/` | image, photo or picture to ASCII |
| `/gif-to-ascii/` | GIF and video to ASCII |
| `/braille-art/` | braille art, image to braille |
| `/ascii-art-for-discord/` | pasting ASCII art into Discord, Slack and GitHub |
| `/how-it-works/` | how ASCII art conversion works |

To add a page: write its HTML (title, description, one `<h1>`, the shared footer links),
add it to `PAGES` in `seo.ts`, and make a 1200 × 630 preview image in `public/og/`.

## Deploy

Live at https://ascii-studio.ascii-studio-web.workers.dev, served by Cloudflare as static
files (no server code runs). `packages/web/wrangler.jsonc` holds the settings and
`packages/web/public/_headers` the security and caching headers.

```sh
npm run deploy     # build, then upload to Cloudflare (needs `npx wrangler login` once)
```

## Command line

```sh
pip install pillow
python cli/ascii_studio.py photo.jpg                    # print to the terminal
python cli/ascii_studio.py photo.jpg -w 120 --color     # 24-bit colour
python cli/ascii_studio.py photo.jpg -o out.png         # also .txt and .html
python cli/ascii_studio.py clip.gif -w 80 --color -o out.gif
```

A GIF given without `-o` plays in the terminal until you press Ctrl+C. The CLI implements
the Ramp method only.

## Limits

| What | Limit | Why |
| ---- | ----- | --- |
| Still images | reduced to 2000 px on the long side | No output grid needs more. |
| Animations | 240 frames; longer ones keep every n-th frame and its time | Memory. |
| Video | first 10 s, sampled at 12 fps, 480 px | Frames are read by seeking, which is slow. |
| Width | slider covers 20 to 300 columns; the engine accepts 8 to 400 | |
| GIF export | 720 px on the long side | File size. |

Animated WebP, APNG and AVIF are decoded with the browser's `ImageDecoder` (Chrome, Edge,
Firefox). Where that is missing they load as their first frame, with a note saying so.
GIFs are decoded by gifuct-js and work everywhere.

Exported GIFs store only the pixels that changed since the previous frame, and cell
colours that wobble by a few levels between frames are held steady so that more of each
frame counts as unchanged. Coloured output is still large: about 9 MB for 120 frames at
80 columns. One-colour looks and narrower widths are much smaller.

## Not built

The server side of the original plan: a conversion API for long videos, share links, a
gallery and accounts. Nothing in the app depends on it.
