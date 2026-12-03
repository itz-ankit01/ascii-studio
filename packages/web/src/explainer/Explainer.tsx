import { CHARSETS } from '@ascii-studio/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ensureFont } from '../lib/glyphs';
import { decodeImage } from '../lib/media';
import { sampleScene } from '../lib/sample';
import { BrailleFigure, EdgesFigure, RampFigure, ShapeFigure, TwinsFigure } from './figures';
import { BASE, makeSource, type Source } from './lab';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-16">
      <h2 className="mb-5 font-mono text-[19px] font-bold tracking-[0.01em] text-ink">{title}</h2>
      {children}
    </section>
  );
}

/** A paragraph of the article. */
function P({ children }: { children: ReactNode }) {
  return <p className="prose-p mb-5">{children}</p>;
}

/** Characters as they appear in the output. */
function K({ children }: { children: ReactNode }) {
  return <code className="rounded-[2px] bg-black px-1 py-px font-mono text-[0.86em] text-accent">{children}</code>;
}

const METHODS: Array<[string, string, string, string]> = [
  ['Ramp', '1 brightness', 'Photographs and soft gradients; text that has to look right in any font', 'Edges and fine detail blur'],
  ['Edges', '8 samples, as lines', 'Line art, logos, outlines and high-contrast pictures', 'Busy textures turn into scattered lines'],
  ['Shape', '8 samples', 'Detail and silhouettes, with a large character set', 'The result is tuned to the font it was matched in'],
  ['Braille', '8 dots', 'The most detail in the fewest characters', 'Pasted text needs a font that spaces braille evenly; one colour per cell'],
];

export function Explainer() {
  const [ready, setReady] = useState(false);
  const [source, setSource] = useState<Source | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const scene = useRef<Source | null>(null);

  useEffect(() => {
    // Glyph shapes are measured from the font, so nothing is drawn until it has loaded.
    void ensureFont({ ...BASE, charset: CHARSETS.ascii }).then(() => {
      scene.current = makeSource(sampleScene(), 'the drawn scene');
      setSource(scene.current);
      setReady(true);
    });
  }, []);

  const pick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        setSource(makeSource(await decodeImage(file), file.name));
        setProblem(null);
      } catch {
        setProblem(`${file.name} could not be opened as a picture in this browser.`);
      }
    };
    input.click();
  };

  return (
    <div className="min-h-full bg-night">
      <header className="border-b border-line bg-panel">
        <div className="mx-auto flex max-w-[1080px] items-center justify-between px-5 py-3">
          <a href="/" className="font-mono text-[14px] font-bold tracking-[0.2em] text-ink">
            ASCII<span className="text-accent">/</span>STUDIO
          </a>
          <a
            href="/"
            className="rounded-[3px] bg-accent px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-accent-ink hover:bg-accent-hi"
          >
            Open the tool
          </a>
        </div>
      </header>

      <main className="mx-auto max-w-[1080px] px-5 pb-24">
        <div className="mx-auto max-w-[680px] pt-16">
          <p className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-accent">How it works</p>
          <h1 className="mt-3 font-mono text-[34px] font-bold leading-[1.15] tracking-[-0.01em] text-ink sm:text-[40px]">
            Four ways to turn a picture into text
          </h1>
          <p className="prose-p mt-6 text-[19px]">
            A character is a tiny picture with a fixed shape. Converting an image to ASCII means choosing, for every cell
            of a grid, the character that best stands in for the pixels under it. ASCII Studio offers four ways to
            choose. Every figure on this page runs the tool's own code, in your browser.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-xs text-muted">
            <span>
              The figures use {source && source !== scene.current ? <span className="text-ink">{source.name}</span> : 'a drawn scene'}.
            </span>
            <button type="button" onClick={pick} className="text-accent underline underline-offset-4 hover:text-accent-hi">
              Use your own picture
            </button>
            {source && source !== scene.current && (
              <button type="button" onClick={() => setSource(scene.current)} className="underline underline-offset-4 hover:text-ink">
                Back to the scene
              </button>
            )}
            <span>It stays on this device.</span>
          </div>
          {problem && (
            <p role="alert" className="mt-3 font-mono text-xs text-danger">
              {problem}
            </p>
          )}
        </div>

        {!ready || !source ? (
          <p className="mx-auto mt-16 max-w-[680px] font-mono text-xs text-muted">Loading the font the figures are measured in…</p>
        ) : (
          <>
            <div className="mx-auto max-w-[680px]">
              <Section title="Laying the grid">
                <P>
                  The first decision is how many characters wide the result should be. Everything else follows from that
                  number and from the shape of a character cell. In the font used here every character advances 0.6 em
                  and lines are 1.2 em apart, so a cell is exactly half as wide as it is tall. A picture drawn 56
                  characters across therefore needs half as many rows as square cells would give it, or everything in it
                  comes out twice as tall. ASCII Studio measures the cell of the font, line height and letter spacing it
                  is drawing with, rather than assuming one half.
                </P>
                <P>
                  The pixels under each cell are averaged into one colour and then one brightness, weighted roughly 30%
                  red, 59% green and 11% blue, because the eye is most sensitive to green. The tool's contrast, gamma and
                  other tone controls adjust that number before anything else happens.
                </P>
                <P>
                  The simplest way to choose a character is a ramp: a list ordered from least ink to most, indexed by
                  brightness. With the 15-character ramp <K>{CHARSETS.classic}</K>, a cell at 55% brightness lands on
                  the ninth character. It is fast, it works in any font, and it is what most converters do.
                </P>
              </Section>
            </div>
            <RampFigure source={source} />

            <div className="mx-auto max-w-[680px]">
              <Section title="What brightness cannot say">
                <P>
                  A ramp knows how much light a cell holds but not where it is. A cell with a bright left half and a cell
                  with a bright bottom half get the same character when their averages match, although one of them is
                  plainly a vertical edge and the other a horizontal one. At this scale much of the picture's information
                  lives inside cells: outlines, edges and fine detail.
                </P>
              </Section>
            </div>
            <TwinsFigure source={source} />

            <div className="mx-auto max-w-[680px]">
              <Section title="Matching shapes">
                <P>
                  Shape matching treats every character as a picture in its own right. Each of the 95 printable ASCII
                  characters is drawn in the font the result will be shown in and reduced to a 2 × 4 map of how much ink
                  lands in each region. The image is sampled at the same resolution, eight brightness values per cell,
                  and each cell gets the character whose map is nearest to its samples.
                </P>
                <P>
                  Two details decide whether that works. First, characters are mostly empty: even <K>@</K> and{' '}
                  <K>M</K> cover well under half of their cell. The maps are stretched until the heaviest character
                  counts as solid, or no character could ever match a bright area. They are drawn over the band from just
                  above the capitals to just below the baseline, because the space between lines is space no character
                  can fill.
                </P>
                <P>
                  Second, "nearest" has to favour tone. Measured as a plain difference region by region, a character
                  with the right outline but too little ink can beat one with the right amount of ink, and a thin stroke
                  concentrates its ink where an even grey has none. ASCII Studio splits the distance into two parts,
                  whether the average matches and whether the light falls in the same places, and counts the first three
                  times. Lower the tone weight in the figure and watch the lake: its rows of characters thin out and the
                  water darkens as the match leans on outline over weight.
                </P>
                <P>
                  The price is that the result belongs to its font. A cell matched to the slope of <K>/</K> in one
                  typeface may not read as the same slope in another, so shape-matched text looks best in a font like the
                  one it was matched in.
                </P>
              </Section>
            </div>
            <ShapeFigure source={source} />

            <div className="mx-auto max-w-[680px]">
              <Section title="Tracing edges">
                <P>
                  Edge tracing attacks the same problem differently. It keeps a faint ramp for tone and looks for places
                  where brightness changes sharply, then draws a line character across them. The picture is sampled at
                  2 × 4 per cell, and at every sample a Sobel filter measures how steeply the brightness changes and in
                  which direction. The direction is folded into four, one each for <K>|</K>, <K>/</K>, <K>-</K> and{' '}
                  <K>\</K>.
                </P>
                <P>
                  Two rules keep the lines clean. A sample only counts if it is the strongest point across the edge, so a
                  soft edge gives one line rather than a band. And a cell becomes a line only when at least two of its
                  eight samples count; the line follows the direction most of them point, weighted by how strong each
                  one is.
                </P>
              </Section>
            </div>
            <EdgesFigure source={source} />

            <div className="mx-auto max-w-[680px]">
              <Section title="Braille">
                <P>
                  Unicode has a block of 256 braille patterns, from U+2800 to U+28FF: every combination of eight dots in
                  two columns of four. That makes each character exactly eight samples, each one on or off, which is the
                  most detail per character of the four methods.
                </P>
                <P>
                  Because a dot is either there or not, grey has to come from how many dots there are. Diffusion
                  (Floyd–Steinberg) carries each sample's rounding error on to its neighbours. Ordered dithering uses a
                  fixed 4 × 4 pattern of thresholds instead, which looks more regular and does not shimmer from one frame
                  of an animation to the next.
                </P>
                <P>
                  Two cautions. Empty cells use the blank pattern U+2800 rather than a space, which keeps columns aligned
                  in fonts that draw braille as wide as other characters, but many fonts do not, so pasted braille can
                  drift. And each cell still has one colour. The tool draws the dots itself in its previews and image
                  exports, so those do not depend on the font.
                </P>
              </Section>
            </div>
            <BrailleFigure source={source} />

            <div className="mx-auto max-w-[680px]">
              <Section title="Which one to use">
                <div className="-mx-1 overflow-x-auto">
                  <table className="w-full min-w-[560px] border-collapse font-mono text-xs">
                    <thead>
                      <tr className="border-b border-line text-left text-[10.5px] uppercase tracking-[0.12em] text-muted">
                        <th className="px-1 py-2 font-bold">Method</th>
                        <th className="px-1 py-2 font-bold">Per character</th>
                        <th className="px-1 py-2 font-bold">Best for</th>
                        <th className="px-1 py-2 font-bold">Watch for</th>
                      </tr>
                    </thead>
                    <tbody>
                      {METHODS.map(([name, detail, best, watch]) => (
                        <tr key={name} className="border-b border-line align-top">
                          <td className="px-1 py-2.5 font-bold text-ink">{name}</td>
                          <td className="px-1 py-2.5 text-soft">{detail}</td>
                          <td className="px-1 py-2.5 text-soft">{best}</td>
                          <td className="px-1 py-2.5 text-muted">{watch}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-10 rounded-[4px] border border-line bg-panel p-5">
                  <p className="prose-p mb-4">
                    Every figure here is the tool itself. ASCII Studio applies these four methods to your own images, GIFs,
                    short videos and webcam, with colour, dithering, and exports to text, HTML, PNG and animated GIF.
                    Everything runs in your browser. Nothing you load is uploaded.
                  </p>
                  <a
                    href="/"
                    className="inline-flex h-9 items-center rounded-[3px] bg-accent px-4 font-mono text-[12px] font-bold uppercase tracking-[0.08em] text-accent-ink hover:bg-accent-hi"
                  >
                    Open ASCII Studio
                  </a>
                </div>
              </Section>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
