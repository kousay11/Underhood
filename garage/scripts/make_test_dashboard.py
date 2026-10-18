"""Synthetic dashboard photo for smoke tests: Kia warning-light icons pasted on a dark instrument
cluster (the YOLO model was also trained on flat icon sheets, so it should find most of them).

  python scripts/make_test_dashboard.py [--icons ../../handoff/icons/kia_warning_lights] [--out tests/assets/dashboard.jpg]
"""
import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ICONS = [("W218_6736_W218_transparent.png", (220, 30, 30)),     # oil pressure, red
         ("W225_5810_W026.png", (240, 150, 0)),                  # ABS, amber
         ("W227_5812_W028.png", (220, 30, 30)),                  # charging, red
         ("W229_5814_W030.png", (240, 150, 0))]                  # tyre pressure, amber


def tint(icon: Image.Image, rgb):
    """Recolour an icon to a lit LED colour, keeping its alpha (icons may be black, white or coloured)."""
    icon = icon.convert("RGBA")
    alpha = icon.getchannel("A")
    if alpha.getextrema()[1] == 0 or alpha.getextrema()[0] == 255:   # no transparency: use darkness as alpha
        g = icon.convert("L")
        alpha = g.point(lambda v: 255 - v if g.getextrema()[1] > 200 else v)
    solid = Image.new("RGBA", icon.size, rgb + (255,))
    solid.putalpha(alpha)
    return solid


def main():
    ap = argparse.ArgumentParser()
    here = Path(__file__).resolve().parent
    ap.add_argument("--icons", default=str(here.parents[2] / "handoff" / "icons" / "kia_warning_lights"))
    ap.add_argument("--out", default=str(here.parent / "tests" / "assets" / "dashboard.jpg"))
    a = ap.parse_args()
    W, H = 1280, 720
    img = Image.new("RGB", (W, H), (12, 14, 18))
    d = ImageDraw.Draw(img)
    for cx in (360, 920):                                         # two dial rings
        d.ellipse([cx - 230, 110, cx + 230, 570], outline=(55, 60, 70), width=6)
    x = 300
    for name, rgb in ICONS:
        p = Path(a.icons) / name
        if not p.exists():
            continue
        ic = tint(Image.open(p), rgb).resize((84, 84), Image.LANCZOS)
        glow = ic.filter(ImageFilter.GaussianBlur(6))
        img.paste(glow, (x, 610), glow)
        img.paste(ic, (x, 610), ic)
        x += 180
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    img.save(a.out, "JPEG", quality=92)
    print(a.out)


if __name__ == "__main__":
    main()
