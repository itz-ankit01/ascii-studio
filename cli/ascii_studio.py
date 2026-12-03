#!/usr/bin/env python3
"""ASCII Studio CLI: turn images and GIFs into ASCII art.

    python ascii_studio.py photo.jpg                      print to the terminal
    python ascii_studio.py photo.jpg -w 120 --color       24-bit colour in the terminal
    python ascii_studio.py photo.jpg -o out.txt           also .html and .png
    python ascii_studio.py clip.gif -w 80 --color -o out.gif

Needs Pillow (pip install pillow). This is the luminance pipeline of the web app's
engine: resize, grayscale, tone, then map brightness onto a ramp of characters.
"""
from __future__ import annotations

import argparse
import html
import math
import sys
import time
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps, ImageSequence

CHARSETS = {
    "classic": " .,:;i1tfLCG08@",
    "simple": " .:-=+*#%@",
    "detailed": " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
    "blocks": " ░▒▓█",
}

# Monospace fonts to try, in order, when rendering .png and .gif output.
FONTS = [
    "/System/Library/Fonts/Menlo.ttc",
    "/System/Library/Fonts/Monaco.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
    "/usr/share/fonts/TTF/DejaVuSansMono.ttf",
    "C:/Windows/Fonts/consola.ttf",
    "C:/Windows/Fonts/cour.ttf",
]

Grid = tuple[list[str], list[list[tuple[int, int, int]]]]


def to_grid(img: Image.Image, width: int, charset: str, invert: bool, contrast: float, aspect: float) -> Grid:
    """Convert one image to rows of characters and the average colour under each."""
    rgba = img.convert("RGBA")
    rgb = Image.alpha_composite(Image.new("RGBA", rgba.size, (0, 0, 0, 255)), rgba).convert("RGB")
    # Characters are about twice as tall as wide, so use about half as many rows.
    rows = max(1, round(width * rgb.height / rgb.width * aspect))
    small = rgb.resize((width, rows), Image.Resampling.BOX)
    gray = small.convert("L")  # L = 0.299 R + 0.587 G + 0.114 B

    slope = 1.0 if contrast == 0 else math.tan((max(-0.99, min(0.99, contrast)) + 1) * math.pi / 4)
    lut = [min(255, max(0, round(((i / 255 - 0.5) * slope + 0.5) * 255))) for i in range(256)]
    if invert:
        lut = [255 - v for v in lut]
    levels = gray.point(lut).tobytes()

    n = len(charset)
    colors = small.tobytes()
    lines, palette = [], []
    for r in range(rows):
        row = levels[r * width : (r + 1) * width]
        lines.append("".join(charset[v * n // 256] for v in row))
        base = r * width * 3
        palette.append([(colors[base + c * 3], colors[base + c * 3 + 1], colors[base + c * 3 + 2]) for c in range(width)])
    return lines, palette


def to_ansi(grid: Grid) -> str:
    """Text with 24-bit colour escapes, one escape per run of equal colour."""
    out = []
    for line, colors in zip(*grid):
        last = None
        for ch, color in zip(line, colors):
            if ch != " " and color != last:
                out.append("\x1b[38;2;%d;%d;%dm" % color)
                last = color
            out.append(ch)
        out.append("\x1b[0m\n")
    return "".join(out)


def to_html(grid: Grid, color: bool, title: str) -> str:
    body = []
    for line, colors in zip(*grid):
        if not color:
            body.append(html.escape(line))
            continue
        row, run, run_color = [], "", None
        for ch, c in zip(line, colors):
            if ch != " " and c != run_color:
                if run:
                    row.append(run if run_color is None else '<span style="color:#%02x%02x%02x">%s</span>' % (*run_color, run))
                run, run_color = "", c
            run += html.escape(ch)
        row.append(run if run_color is None else '<span style="color:#%02x%02x%02x">%s</span>' % (*run_color, run))
        body.append("".join(row))
    return (
        '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
        f"<title>{html.escape(title)}</title>\n"
        "<style>html{background:#000}body{margin:0;display:flex;justify-content:center}"
        "pre{font:700 12px/1.2 Menlo,Consolas,monospace;color:#f2f0e9;margin:0;padding:24px}</style>\n"
        "</head>\n<body>\n<pre>" + "\n".join(body) + "</pre>\n</body>\n</html>\n"
    )


def load_font(path: str | None, size: int) -> ImageFont.FreeTypeFont:
    for candidate in [path] if path else FONTS:
        try:
            return ImageFont.truetype(candidate, size)
        except OSError:
            continue
    sys.exit("No monospace font found for image output. Pass one with --font /path/to/font.ttf")


def render(grid: Grid, font: ImageFont.FreeTypeFont, color: bool) -> Image.Image:
    """Paint the grid. Every character is placed on the cell grid by hand, so the picture
    stays aligned whatever the font's own spacing is."""
    lines, colors = grid
    cell_w = font.getlength("M")
    ascent, descent = font.getmetrics()
    cell_h = (ascent + descent) * 1.02
    img = Image.new("RGB", (round(cell_w * len(lines[0])), round(cell_h * len(lines))), (0, 0, 0))
    draw = ImageDraw.Draw(img)
    for r, line in enumerate(lines):
        for c, ch in enumerate(line):
            if ch != " ":
                draw.text((c * cell_w, r * cell_h), ch, font=font, fill=colors[r][c] if color else (242, 240, 233))
    return img


def main() -> None:
    parser = argparse.ArgumentParser(description="Turn an image or GIF into ASCII art.")
    parser.add_argument("input", type=Path)
    parser.add_argument("-w", "--width", type=int, default=100, help="output width in characters (default 100)")
    parser.add_argument("-o", "--output", type=Path, help="write .txt, .html, .png or .gif instead of printing")
    parser.add_argument("--charset", default="classic", help=f"one of {', '.join(CHARSETS)}, or your own characters from sparse to dense")
    parser.add_argument("--color", action="store_true", help="colour each character from the image")
    parser.add_argument("--invert", action="store_true", help="swap dark and light (for light backgrounds)")
    parser.add_argument("--contrast", type=float, default=0.15, help="-1 to 1 (default 0.15)")
    parser.add_argument("--aspect", type=float, default=0.5, help="character width divided by height (default 0.5)")
    parser.add_argument("--font", help="monospace .ttf/.ttc used for .png and .gif output")
    parser.add_argument("--font-size", type=int, default=12)
    args = parser.parse_args()

    if not 8 <= args.width <= 400:
        parser.error("--width must be between 8 and 400")
    charset = CHARSETS.get(args.charset, args.charset)
    try:
        source = Image.open(args.input)
    except (OSError, ValueError) as error:
        sys.exit(f"Could not open {args.input}: {error}")

    def convert(frame: Image.Image) -> Grid:
        return to_grid(ImageOps.exif_transpose(frame), args.width, charset, args.invert, args.contrast, args.aspect)

    kind = args.output.suffix.lower() if args.output else ""
    animated = getattr(source, "n_frames", 1) > 1

    if kind == ".gif":
        font = load_font(args.font, args.font_size)
        frames, delays = [], []
        for frame in ImageSequence.Iterator(source):
            delays.append(frame.info.get("duration") or 100)
            frames.append(render(convert(frame), font, args.color))
        frames[0].save(args.output, save_all=True, append_images=frames[1:], duration=delays, loop=0)
        print(f"Wrote {args.output}: {len(frames)} frames, {frames[0].width} x {frames[0].height} px")
        return

    if not args.output and animated and sys.stdout.isatty():
        # Play the animation in place until interrupted.
        frames = [(to_ansi(g) if args.color else "\n".join(g[0]) + "\n", f.info.get("duration") or 100)
                  for f in ImageSequence.Iterator(source) for g in [convert(f)]]
        try:
            sys.stdout.write("\x1b[2J\x1b[?25l")
            while True:
                for text, delay in frames:
                    sys.stdout.write("\x1b[H" + text)
                    sys.stdout.flush()
                    time.sleep(delay / 1000)
        except KeyboardInterrupt:
            pass
        finally:
            sys.stdout.write("\x1b[0m\x1b[?25h\n")
        return

    grid = convert(source)
    if not args.output:
        sys.stdout.write(to_ansi(grid) if args.color else "\n".join(grid[0]) + "\n")
    elif kind == ".png":
        image = render(grid, load_font(args.font, args.font_size), args.color)
        image.save(args.output)
        print(f"Wrote {args.output}: {image.width} x {image.height} px")
    elif kind in (".html", ".htm"):
        args.output.write_text(to_html(grid, args.color, args.input.stem), encoding="utf-8")
        print(f"Wrote {args.output}")
    elif kind == ".txt":
        args.output.write_text("\n".join(grid[0]) + "\n", encoding="utf-8")
        print(f"Wrote {args.output}")
    else:
        parser.error("--output must end in .txt, .html, .png or .gif")


if __name__ == "__main__":
    main()
