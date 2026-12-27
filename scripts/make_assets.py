#!/usr/bin/env python3
"""Generate the launcher icon (512x512) and the Android TV banner (320x180) for Trivial Matters."""
import math
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "app", "res", "drawable")
os.makedirs(OUT, exist_ok=True)

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
]


def load_font(size):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    print("WARNING: no TrueType bold font found, using default bitmap font")
    return ImageFont.load_default()


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def gradient(w, h, stops):
    """Diagonal gradient. stops = [(pos, (r,g,b)), ...] with pos in 0..1."""
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            t = 0.45 * (x / max(1, w - 1)) + 0.55 * (y / max(1, h - 1))
            c = stops[-1][1]
            for i in range(len(stops) - 1):
                p0, c0 = stops[i]
                p1, c1 = stops[i + 1]
                if p0 <= t <= p1:
                    c = lerp(c0, c1, (t - p0) / max(1e-6, p1 - p0))
                    break
            px[x, y] = c
    return img.convert("RGBA")


def add_glow(img, ellipses, blur):
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for box, col in ellipses:
        d.ellipse(box, fill=col)
    layer = layer.filter(ImageFilter.GaussianBlur(blur))
    img.alpha_composite(layer)


def draw_text(img, xy, text, fnt, fill, anchor="mm", glow=None, glow_radius=0, glow_alpha=190):
    if glow is not None:
        layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
        ImageDraw.Draw(layer).text(xy, text, font=fnt, fill=glow + (glow_alpha,), anchor=anchor)
        img.alpha_composite(layer.filter(ImageFilter.GaussianBlur(glow_radius)))
    ImageDraw.Draw(img).text(xy, text, font=fnt, fill=fill, anchor=anchor)


def make_icon():
    S = 1024  # draw at 2x, save at 512
    img = gradient(S, S, [(0.0, (27, 20, 101)), (0.5, (74, 32, 168)), (1.0, (190, 24, 122))])
    add_glow(img, [
        ([-S * 0.25, -S * 0.3, S * 0.75, S * 0.6], (76, 201, 240, 120)),
        ([S * 0.35, S * 0.45, S * 1.35, S * 1.35], (255, 77, 157, 120)),
    ], 130)
    d = ImageDraw.Draw(img)
    cx, cy, r = S // 2, S // 2 - 24, int(S * 0.365)
    wdt = int(S * 0.05)
    # soft ring glow
    ring = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(ring).ellipse([cx - r, cy - r, cx + r, cy + r], outline=(255, 210, 63, 255), width=wdt)
    img.alpha_composite(ring.filter(ImageFilter.GaussianBlur(22)))
    d = ImageDraw.Draw(img)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(255, 214, 80, 255), width=wdt)
    # arrow dots at up / right / down / left
    for ang in (0, 90, 180, 270):
        a = math.radians(ang)
        x = cx + math.cos(a) * (r + wdt * 0.55)
        y = cy + math.sin(a) * (r + wdt * 0.55)
        d.ellipse([x - 20, y - 20, x + 20, y + 20], fill=(255, 255, 255, 240))
    draw_text(img, (cx, cy - S * 0.02), "TM", load_font(int(S * 0.34)), (255, 255, 255, 255),
              glow=(76, 201, 240), glow_radius=26)
    draw_text(img, (cx, int(S * 0.905)), "TRIVIAL MATTERS", load_font(int(S * 0.078)), (255, 228, 150, 255),
              glow=(255, 160, 40), glow_radius=14, glow_alpha=120)
    img.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT, "ic_launcher.png"))


def make_banner():
    W, H = 1280, 720  # 4x of 320x180
    img = gradient(W, H, [(0.0, (20, 16, 80)), (0.5, (58, 28, 150)), (1.0, (160, 22, 110))])
    add_glow(img, [
        ([-200, -260, 620, 480], (76, 201, 240, 120)),
        ([820, 300, 1500, 980], (255, 77, 157, 120)),
    ], 150)
    d = ImageDraw.Draw(img)
    cx, cy, r, wdt = 235, 350, 165, 24
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(255, 214, 80, 255), width=wdt)
    for ang in (0, 90, 180, 270):
        a = math.radians(ang)
        x = cx + math.cos(a) * (r + wdt * 0.55)
        y = cy + math.sin(a) * (r + wdt * 0.55)
        d.ellipse([x - 9, y - 9, x + 9, y + 9], fill=(255, 255, 255, 240))
    draw_text(img, (cx, cy - 6), "TM", load_font(150), (255, 255, 255, 255), glow=(76, 201, 240), glow_radius=16)
    draw_text(img, (415, 250), "TRIVIAL", load_font(140), (255, 255, 255, 255), anchor="lm",
              glow=(76, 201, 240), glow_radius=20)
    draw_text(img, (415, 405), "MATTERS", load_font(140), (255, 214, 80, 255), anchor="lm",
              glow=(255, 120, 20), glow_radius=20)
    draw_text(img, (420, 580), "THE DAILY SIX  \u2022  TV TRIVIA", load_font(46), (200, 228, 255, 255), anchor="lm")
    img.resize((320, 180), Image.LANCZOS).save(os.path.join(OUT, "banner.png"))


if __name__ == "__main__":
    make_icon()
    make_banner()
    print("wrote", os.path.join(OUT, "ic_launcher.png"))
    print("wrote", os.path.join(OUT, "banner.png"))
