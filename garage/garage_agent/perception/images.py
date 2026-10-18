"""Photo normalisation, light-colour reading and box drawing (PIL + numpy only)."""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps

COLOURS_RGB = {"red": (220, 38, 38), "amber": (234, 140, 0), "green": (22, 163, 74), "blue": (37, 99, 235),
               "white": (120, 120, 120), None: (100, 100, 100)}


def normalise_photo(src, dst, max_side=1600):
    """Apply the phone's EXIF rotation, convert to RGB JPEG and cap the size. Returns (path, (w, h))."""
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        im.thumbnail((max_side, max_side))
        im.save(dst, "JPEG", quality=90)
        return str(dst), im.size


def light_colour(img: Image.Image, box, min_pixels=12):
    """Colour of a lit warning light inside `box` (x1, y1, x2, y2): red | amber | green | blue | white.

    Lit pixels are the bright ones; saturated lit pixels vote by hue, bright unsaturated ones count as
    white. Returns (colour or None, share of the winning colour among lit pixels, lit pixels)."""
    x1, y1, x2, y2 = [int(round(v)) for v in box]
    crop = img.crop((max(0, x1), max(0, y1), max(x1 + 1, x2), max(y1 + 1, y2))).convert("HSV")
    hsv = np.asarray(crop, dtype=np.int32).reshape(-1, 3)
    if hsv.size == 0:
        return None, 0.0, 0
    h, s, v = hsv[:, 0], hsv[:, 1], hsv[:, 2]
    vmax = max(int(v.max()), 1)
    lit = v >= max(120, int(vmax * 0.6))
    coloured = lit & (s >= 80)
    whiteish = lit & (s < 45)
    hh = h[coloured]                         # PIL hue 0-255 for 0-360 degrees
    votes = {"red": int(((hh < 12) | (hh >= 232)).sum()), "amber": int(((hh >= 12) & (hh < 45)).sum()),
             "green": int(((hh >= 45) & (hh < 125)).sum()), "blue": int(((hh >= 125) & (hh < 195)).sum()),
             "white": int(whiteish.sum()) // 2}  # white counts half: glare on any light looks white
    total = sum(votes.values())
    if total < min_pixels:
        return None, 0.0, int(lit.sum())
    best = max(votes, key=votes.get)
    return best, round(votes[best] / total, 3), int(lit.sum())


def draw_boxes(src, dst, detections):
    with Image.open(src) as im:
        im = im.convert("RGB")
        d = ImageDraw.Draw(im)
        w = max(2, im.width // 300)
        try:
            font = ImageFont.load_default(size=max(14, im.width // 60))
        except TypeError:   # Pillow < 10.1
            font = ImageFont.load_default()
        for det in detections:
            if not det.get("box"):
                continue
            col = COLOURS_RGB.get(det.get("colour"), COLOURS_RGB[None])
            x1, y1, x2, y2 = det["box"]
            d.rectangle([x1, y1, x2, y2], outline=col, width=w)
            label = f'{det.get("short", det.get("light_id"))} {det.get("confidence", 0):.2f}'
            tb = d.textbbox((x1, y1), label, font=font)
            ty = y1 - (tb[3] - tb[1]) - 4 if y1 > (tb[3] - tb[1]) + 4 else y2 + 2
            d.rectangle([x1, ty, x1 + (tb[2] - tb[0]) + 6, ty + (tb[3] - tb[1]) + 4], fill=col)
            d.text((x1 + 3, ty), label, fill=(255, 255, 255), font=font)
        im.save(dst, "JPEG", quality=88)
    return str(dst)


def file_ok(path):
    return bool(path) and Path(path).exists()
