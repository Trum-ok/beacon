"""Скриншоты для LeStore: кадры render --desktop (store/raw) + подпись шрифтом игры.

Кадры: bash .claude/skills/lecodes/scripts/lq.sh lecodes render --desktop \
  --script tests/video-night.flow.json --width 1688 --height 780 --out-dir store/raw
Потом: python3 -I store/caption.py  → store/screenshots/NN-*.png
"""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(ROOT, "raw")
OUT = os.path.join(ROOT, "screenshots")
FONT = os.path.join(ROOT, "..", "assets", "fonts", "yanone-700.ttf")

# (кадр, имя, подпись, тема): night — светлый текст на тёмной подложке снизу, dawn — тёмный на кремовом
SHOTS = [
    ("video-intro-sweep.png", "01-cover", None, None),
    ("video-flash.png", "02-storm", "Молния на миг показывает весь залив", "night"),
    ("video-lit.png", "03-beam", "Наклоняй телефон — луч скользит по заливу", "night"),
    ("video-fog.png", "04-fog", "Корабли идут на свет, скалы прячутся во тьме", "night"),
    ("video-rain.png", "05-rain", "Дождь сносит корабли — веди их лучом", "night"),
    ("video-docked.png", "06-harbor", "Проведи корабли в гавань", "night"),
    ("video-dawn-page1.png", "07-dawn", "Утром капитаны пишут тебе записки", "dawn"),
]


def caption(img: Image.Image, text: str, theme: str) -> Image.Image:
    w, h = img.size
    img = img.convert("RGBA")
    size = round(h * 0.075)
    font = ImageFont.truetype(FONT, size)
    x, y = round(w * 0.04), round(h * 0.92) - size
    if theme == "night":
        band = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        d = ImageDraw.Draw(band)
        top = round(h * 0.68)
        for row in range(top, h):
            a = int(200 * ((row - top) / (h - top)) ** 1.3)
            d.line([(0, row), (w, row)], fill=(8, 14, 36, a))
        img = Image.alpha_composite(img, band)
        d = ImageDraw.Draw(img)
        d.text((x + 2, y + 3), text, font=font, fill=(0, 0, 0, 140))
        d.text((x, y), text, font=font, fill=(255, 236, 196, 255))
    else:
        d = ImageDraw.Draw(img)
        d.text((x, y), text, font=font, fill=(150, 62, 22, 255))
    return img.convert("RGB")


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    for src, name, text, theme in SHOTS:
        img = Image.open(os.path.join(RAW, src))
        if text:
            img = caption(img, text, theme)
        else:
            img = img.convert("RGB")
        path = os.path.join(OUT, name + ".png")
        img.save(path, optimize=True)
        print(path, img.size)


main()
