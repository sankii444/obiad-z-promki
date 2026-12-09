"""Ikony aplikacji: app/icons/icon.svg + PNG 192/512 + maskable 512 (Pillow).

Uruchom:  .venv\\Scripts\\python.exe tools\\make_icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parents[1] / "app" / "icons"
BG, WHITE, BADGE, INK = "#E8552B", "#FFFFFF", "#FFC93C", "#5A2410"

# geometria w układzie 512 x 512 (ta sama dla SVG i PNG)
BOWL = (88, 262, 424, 150)            # x1, y (krawędź), x2, ry półelipsy
FOOT = (196, 398, 316, 426, 14)       # stopka miski
STEAM_X, STEAM_Y0, STEAM_Y1, STEAM_W = (196, 256, 316), 214, 136, 22
BADGE_C, BADGE_R = (404, 112), 62
PCT_LINE = ((428, 84), (380, 140))
PCT_RINGS = (((382, 92), 13), ((426, 132), 13))
PCT_W = 12


def steam_ctrl(x0):
    return [(x0, STEAM_Y0), (x0 - 26, 188), (x0 + 26, 162), (x0, STEAM_Y1)]


def svg():
    x1, y, x2, ry = BOWL
    rx = (x2 - x1) / 2
    steam = "".join(
        f'<path d="M{p[0][0]} {p[0][1]} C{p[1][0]} {p[1][1]} {p[2][0]} {p[2][1]} {p[3][0]} {p[3][1]}"/>'
        for p in map(steam_ctrl, STEAM_X)
    )
    (lx1, ly1), (lx2, ly2) = PCT_LINE
    rings = "".join(f'<circle cx="{c[0]}" cy="{c[1]}" r="{r}"/>' for c, r in PCT_RINGS)
    fx1, fy1, fx2, fy2, frx = FOOT
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" rx="112" fill="{BG}"/>
<g fill="none" stroke="{WHITE}" stroke-width="{STEAM_W}" stroke-linecap="round">{steam}</g>
<path d="M{x1} {y}H{x2}A{rx} {ry} 0 0 1 {x1} {y}Z" fill="{WHITE}"/>
<rect x="{fx1}" y="{fy1}" width="{fx2 - fx1}" height="{fy2 - fy1}" rx="{frx}" fill="{WHITE}"/>
<circle cx="{BADGE_C[0]}" cy="{BADGE_C[1]}" r="{BADGE_R}" fill="{BADGE}"/>
<g fill="none" stroke="{INK}" stroke-width="{PCT_W}" stroke-linecap="round"><path d="M{lx1} {ly1}L{lx2} {ly2}"/>{rings}</g>
</svg>
"""


def bezier(p, n=80):
    pts = []
    for i in range(n + 1):
        t = i / n
        a, b, c, d = (1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t ** 3
        pts.append((a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0],
                    a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]))
    return pts


def png(size, maskable=False, square=False):
    ss = 4
    S = size * ss
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    dr = ImageDraw.Draw(img)
    k = S / 512
    scale = 0.74 if maskable else 1.0

    def P(x, y):  # punkt z układu 512 -> piksele (z ewentualnym zmniejszeniem do strefy maskable)
        return ((256 + (x - 256) * scale) * k, (256 + (y - 256) * scale) * k)

    def L(v):
        return v * scale * k

    if maskable or square:
        dr.rectangle((0, 0, S, S), fill=BG)
    else:
        dr.rounded_rectangle((0, 0, S - 1, S - 1), radius=112 * k, fill=BG)

    def stroke(points, width, color):
        r = width / 2
        for (x0, y0), (x1, y1) in zip(points, points[1:]):
            dr.line((x0, y0, x1, y1), fill=color, width=int(width))
        for x, y in points:
            dr.ellipse((x - r, y - r, x + r, y + r), fill=color)

    for x0 in STEAM_X:
        stroke([P(*q) for q in bezier(steam_ctrl(x0))], L(STEAM_W), WHITE)

    x1, y, x2, ry = BOWL
    a, b = P(x1, y - ry), P(x2, y + ry)
    dr.pieslice((a[0], a[1], b[0], b[1]), 0, 180, fill=WHITE)
    fx1, fy1, fx2, fy2, frx = FOOT
    a, b = P(fx1, fy1), P(fx2, fy2)
    dr.rounded_rectangle((a[0], a[1], b[0], b[1]), radius=L(frx), fill=WHITE)

    cx, cy = P(*BADGE_C)
    r = L(BADGE_R)
    dr.ellipse((cx - r, cy - r, cx + r, cy + r), fill=BADGE)
    stroke([P(*PCT_LINE[0]), P(*PCT_LINE[1])], L(PCT_W), INK)
    for c, rr in PCT_RINGS:
        x, y0 = P(*c)
        R = L(rr) + L(PCT_W) / 2
        dr.ellipse((x - R, y0 - R, x + R, y0 + R), outline=INK, width=int(L(PCT_W)))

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
