"""Ikony z tools/make_icons.py: rozmiary, strefa bezpieczeństwa maskable i zgodność icon.svg z geometrią w skrypcie."""
import importlib.util
import math
import pathlib

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[1]
ICONS = ROOT / "app" / "icons"
spec = importlib.util.spec_from_file_location("make_icons", ROOT / "tools" / "make_icons.py")
mi = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mi)


def test_rozmiary_i_tryby():
    for name, size in (("icon-192.png", 192), ("icon-512.png", 512), ("icon-maskable-512.png", 512),
                       ("apple-touch-icon.png", 180)):
        assert Image.open(ICONS / name).size == (size, size), name
    assert Image.open(ICONS / "apple-touch-icon.png").mode == "RGB"  # iOS: bez przezroczystości


def test_maskable_rysunek_w_kole_bezpieczenstwa():
    im = Image.open(ICONS / "icon-maskable-512.png").convert("RGB")
    px, bg = im.load(), im.getpixel((0, 0))
    outside = [(x, y) for y in range(512) for x in range(512)
               if math.hypot(x - 255.5, y - 255.5) > 0.4 * 512 and px[x, y] != bg]
    assert not outside, outside[:5]


def test_svg_wygenerowany_z_aktualnej_geometrii():
    # zmiana geometrii w skrypcie bez ponownego uruchomienia go zostawiłaby stare pliki
    assert (ICONS / "icon.svg").read_text(encoding="utf-8") == mi.svg()


def test_flatten_odcinki_i_krzywe():
    assert mi.flatten("M0 0H10V10Z") == [[(0.0, 0.0), (10.0, 0.0), (10.0, 10.0)]]
    (poly,) = mi.flatten("M0 0Q5 10 10 0Z", steps=2)
    assert poly == [(0.0, 0.0), (5.0, 5.0), (10.0, 0.0)]
