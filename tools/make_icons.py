"""Ikony aplikacji: znak „%” z dwóch talerzy i żółtego widelca (wybrany 2026-12-10, kolory „Bazylia” od 2026-12-11).

Z jednej geometrii (układ 512 x 512) powstają:
  app/icons/icon.svg              strona, favicon, ikona w nagłówku
  icon-192.png, icon-512.png      zaokrąglone rogi, przezroczyste tło
  icon-maskable-512.png           pełne tło, rysunek zmniejszony do koła bezpieczeństwa (Android)
  apple-touch-icon.png (180)      pełne tło bez przezroczystości (iOS sam zaokrągla rogi)

Uruchom:  .venv\\Scripts\\python.exe tools\\make_icons.py
"""
import re
from pathlib import Path

from PIL import Image, ImageColor, ImageDraw

OUT = Path(__file__).resolve().parents[1] / "app" / "icons"
BG, PLATE, WELL, FORK = "#1E5A44", "#FFFFFF", "#CFE3D7", "#F5C542"
CORNER = 112                         # promień rogów
PLATES = ((166, 166), (346, 346))    # talerze = kółka znaku %
PLATE_R, WELL_R = 76, 44
FORK_ANGLE = 45                      # widelec = kreska znaku %: obrót zgodnie ze wskazówkami zegara wokół środka
TINES = [(219 + i * 29, 62, 16, 96) for i in range(3)]  # zęby: x, y, szerokość, wysokość (zaokrąglone na całej szerokości)
FORK_PATHS = (
    "M219 140H293V156C293 192 272 204 266 220V240H246V220C240 204 219 192 219 156Z",  # nasada zębów
    "M246 236H266L276 416Q277 448 256 448Q235 448 236 416Z",                          # trzonek
)
# Rysunek sięga ok. 198 px od środka, a koło bezpieczeństwa maskable ma 40% boku (205 px):
# zmniejszamy, żeby w okrągłej masce nie dotykał krawędzi.
MASKABLE_SCALE = 0.8


def svg():
    plates = "".join(
        f'<circle cx="{x}" cy="{y}" r="{PLATE_R}" fill="{PLATE}"/><circle cx="{x}" cy="{y}" r="{WELL_R}" fill="{WELL}"/>'
        for x, y in PLATES
    )
    tines = "".join(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{w // 2}"/>' for x, y, w, h in TINES)
    paths = "".join(f'<path d="{d}"/>' for d in FORK_PATHS)
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">\n'
        f'<rect width="512" height="512" rx="{CORNER}" fill="{BG}"/>\n'
        f"{plates}\n"
        f'<g transform="rotate({FORK_ANGLE} 256 256)" fill="{FORK}">{tines}{paths}</g>\n'
        "</svg>\n"
    )


def flatten(d, steps=32):
    """Ścieżka SVG z bezwzględnymi poleceniami M L H V C Q Z -> lista wielokątów (krzywe na odcinki)."""
    toks = re.findall(r"[MLHVCQZ]|-?\d+(?:\.\d+)?", d)
    polys, pts, i, cmd, x, y = [], [], 0, None, 0.0, 0.0

    def nums(n):
        nonlocal i
        vals = [float(t) for t in toks[i:i + n]]
        i += n
        return vals

    while i < len(toks):
        if toks[i].isalpha():
            cmd = toks[i]
            i += 1
            if cmd == "Z":
                polys.append(pts)
                pts = []
                continue
        if cmd == "M":
            x, y = nums(2)
            pts = [(x, y)]
            cmd = "L"  # kolejne pary liczb po M to odcinki
        elif cmd == "L":
            x, y = nums(2)
            pts.append((x, y))
        elif cmd == "H":
            (x,) = nums(1)
            pts.append((x, y))
        elif cmd == "V":
            (y,) = nums(1)
            pts.append((x, y))
        elif cmd == "C":
            x1, y1, x2, y2, x3, y3 = nums(6)
            for s in range(1, steps + 1):
                t = s / steps
                a, b, c, e = (1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t ** 3
                pts.append((a * x + b * x1 + c * x2 + e * x3, a * y + b * y1 + c * y2 + e * y3))
            x, y = x3, y3
        elif cmd == "Q":
            x1, y1, x2, y2 = nums(4)
            for s in range(1, steps + 1):
                t = s / steps
                a, b, c = (1 - t) ** 2, 2 * (1 - t) * t, t * t
                pts.append((a * x + b * x1 + c * x2, a * y + b * y1 + c * y2))
            x, y = x2, y2
        else:
            raise ValueError(f"nieobsługiwane polecenie ścieżki: {cmd}")
    if pts:
        polys.append(pts)
    return polys


def png(size, maskable=False, square=False):
    ss = 4  # rysujemy 4x większe i zmniejszamy: gładkie krawędzie
    S = size * ss
    k = S / 512
    scale = MASKABLE_SCALE if maskable else 1.0

    def P(x, y):  # punkt z układu 512 -> piksele, z ewentualnym zmniejszeniem wokół środka
        return ((256 + (x - 256) * scale) * k, (256 + (y - 256) * scale) * k)

    def L(v):
        return v * scale * k

    # przezroczyste piksele w kolorze tła/widelca, żeby przy skalowaniu i obrocie nie powstały ciemne obwódki
    img = Image.new("RGBA", (S, S), ImageColor.getrgb(BG) + (0,))
    dr = ImageDraw.Draw(img)
    if maskable or square:
        dr.rectangle((0, 0, S, S), fill=BG)
    else:
        dr.rounded_rectangle((0, 0, S - 1, S - 1), radius=CORNER * k, fill=BG)
    for c in PLATES:
        cx, cy = P(*c)
        for r, color in ((PLATE_R, PLATE), (WELL_R, WELL)):
            dr.ellipse((cx - L(r), cy - L(r), cx + L(r), cy + L(r)), fill=color)

    # widelec: rysowany pionowo na osobnej warstwie i obracany wokół środka (PIL obraca przeciwnie do wskazówek)
    layer = Image.new("RGBA", (S, S), ImageColor.getrgb(FORK) + (0,))
    ld = ImageDraw.Draw(layer)
    for x, y, w, h in TINES:
        a, b = P(x, y), P(x + w, y + h)
        ld.rounded_rectangle((a[0], a[1], b[0], b[1]), radius=L(w / 2), fill=FORK)
    for d in FORK_PATHS:
        for poly in flatten(d):
            ld.polygon([P(*p) for p in poly], fill=FORK)
    img.alpha_composite(layer.rotate(-FORK_ANGLE, resample=Image.BICUBIC, center=(S / 2, S / 2)))
    return img.resize((size, size), Image.LANCZOS)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "icon.svg").write_text(svg(), encoding="utf-8")
    png(192).save(OUT / "icon-192.png", optimize=True)
    png(512).save(OUT / "icon-512.png", optimize=True)
    png(512, maskable=True).save(OUT / "icon-maskable-512.png", optimize=True)
    png(180, square=True).convert("RGB").save(OUT / "apple-touch-icon.png", optimize=True)  # iOS: bez przezroczystości
    print("ikony ->", OUT)


if __name__ == "__main__":
    main()
