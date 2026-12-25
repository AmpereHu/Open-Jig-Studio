#!/usr/bin/env python3
"""Regenerate PNG icons from the design in assets/icon.svg.

The SVG is the source of truth; this script redraws the same geometry
with Pillow (supersampled 4x) for environments without an SVG
rasterizer. Pillow is only needed to regenerate icons — the app and
server.py have no third-party dependencies.

Usage: python3 tools/make_icons.py
Outputs: assets/icon-512.png, assets/icon-192.png, assets/icon-maskable-512.png,
         assets/apple-touch-icon.png (180), favicon.ico (16/32/48)
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "frontend"  # the web app
S = 4  # supersample factor; design space is 512


def xy(*pts):
    return [(x * S, y * S) for x, y in pts]


def render(size=512, full=False):
    """full: to the edges, without corners or border, for systems that cut the shape themselves."""
    img = Image.new("RGBA", (512 * S, 512 * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img, "RGBA")
    # background tile with vertical gradient
    tile = Image.new("RGBA", (512 * S, 512 * S), (0, 0, 0, 0))
    td = ImageDraw.Draw(tile)
    top, bot = (35, 43, 54), (17, 22, 30)
    for y in range(512 * S):
        t = y / (512 * S)
        td.line([(0, y), (512 * S, y)],
                fill=tuple(int(top[i] + (bot[i] - top[i]) * t) for i in range(3)) + (255,))
    mask = Image.new("L", (512 * S, 512 * S), 0)
    if full:
        mask.paste(255, (0, 0, 512 * S, 512 * S))
    else:
        ImageDraw.Draw(mask).rounded_rectangle(
            [16 * S, 16 * S, 496 * S, 496 * S], radius=112 * S, fill=255)
    img.paste(tile, (0, 0), mask)
    d = ImageDraw.Draw(img, "RGBA")
    # carbon-weave hint: diagonal stripes clipped to tile
    weave = Image.new("RGBA", (512 * S, 512 * S), (0, 0, 0, 0))
    wd = ImageDraw.Draw(weave)
    for i in range(-512, 1024, 36):
        wd.line(xy((i, 512), (i + 512, 0)), fill=(255, 255, 255, 14), width=9 * S)
        wd.line(xy((i, 0), (i + 512, 512)), fill=(0, 0, 0, 26), width=9 * S)
    weave.putalpha(Image.composite(weave.getchannel("A"),
                                   Image.new("L", img.size, 0), mask))
    img.alpha_composite(weave)
    d = ImageDraw.Draw(img, "RGBA")

    def dashed(p1, p2, fill, width, dash, gap):
        import math
        x1, y1 = p1; x2, y2 = p2
        length = math.hypot(x2 - x1, y2 - y1)
        ux, uy = (x2 - x1) / length, (y2 - y1) / length
        t = 0
        while t < length:
            e = min(t + dash, length)
            d.line(xy((x1 + ux * t, y1 + uy * t), (x1 + ux * e, y1 + uy * e)),
                   fill=fill, width=width * S)
            t = e + gap

    # guide lines
    dashed((356, 72), (356, 440), (255, 122, 26, 255), 9, 24, 17)
    dashed((64, 142), (448, 142), (134, 176, 212, 217), 7, 20, 16)
    # carbon plate
    plate = [(92, 198), (352, 198), (438, 256), (352, 314), (92, 314), (54, 256)]
    d.polygon(xy(*plate), fill=(26, 33, 44, 255))
    # highlighted cut-off piece right of orange guide line
    piece = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(piece).rectangle(
        [356 * S, 186 * S, 452 * S, 326 * S], fill=(255, 122, 26, 71))
    pmask = Image.new("L", img.size, 0)
    ImageDraw.Draw(pmask).polygon(xy(*plate), fill=255)
    piece.putalpha(Image.composite(piece.getchannel("A"),
                                   Image.new("L", img.size, 0), pmask))
    img.alpha_composite(piece)
    d = ImageDraw.Draw(img, "RGBA")
    d.line(xy(*plate, plate[0]), fill=(157, 185, 214, 255), width=11 * S, joint="curve")
    # holes + slot
    for cx in (122, 196, 270):
        d.ellipse([ (cx - 19) * S, 237 * S, (cx + 19) * S, 275 * S],
                  fill=(17, 22, 30, 255), outline=(199, 216, 234, 255), width=8 * S)
    d.rounded_rectangle([312 * S, 237 * S, 384 * S, 275 * S], radius=19 * S,
                        fill=(17, 22, 30, 255), outline=(199, 216, 234, 255), width=8 * S)
    # datum crosshair
    d.ellipse([339 * S, 125 * S, 373 * S, 159 * S], fill=(17, 22, 30, 255),
              outline=(255, 122, 26, 255), width=9 * S)
    d.ellipse([351.5 * S, 137.5 * S, 360.5 * S, 146.5 * S], fill=(255, 122, 26, 255))
    if not full:
        d.rounded_rectangle([16 * S, 16 * S, 496 * S, 496 * S], radius=112 * S,
                            outline=(58, 70, 86, 255), width=4 * S)
    return img.resize((size, size), Image.LANCZOS)


def main():
    assets = WEB / "assets"
    assets.mkdir(exist_ok=True)
    render(512).save(assets / "icon-512.png")
    render(192).save(assets / "icon-192.png")
    render(512, full=True).save(assets / "icon-maskable-512.png")
    render(180, full=True).convert("RGB").save(assets / "apple-touch-icon.png")
    render(256).save(WEB / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    print("wrote assets/icon-512.png, assets/icon-192.png, assets/icon-maskable-512.png, "
          "assets/apple-touch-icon.png, favicon.ico")


if __name__ == "__main__":
    main()
