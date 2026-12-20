"""Próba: jaki obraz strony najlepiej czyta RapidOCR (na 29 stronach Dino, dla których jest odczyt modelu).

Zapisuje rozpoznane napisy dla każdego wariantu; porównanie z odczytem modelu robi się potem na komputerze.
"""
import datetime as dt
import gzip
import io
import json
import pathlib
import time

import numpy as np
from PIL import Image
from rapidocr_onnxruntime import RapidOCR

from pipeline.net import Net, to_jpeg
from pipeline.sources import dino

ROOT = pathlib.Path(__file__).resolve().parent
OUT = ROOT / "wynik"
OUT.mkdir(exist_ok=True)
cfg = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
net = Net(cfg["user_agent"], ROOT / "cache" / "img", 0.5)
wanted = json.loads((ROOT / "strony_proby.json").read_text(encoding="utf-8"))


def rgb(raw):
    return Image.open(io.BytesIO(raw)).convert("RGB")


def shrink(im, side):
    s = side / max(im.size)
    return im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS) if s < 1 else im


VARIANTS = {
    "jpeg1600": ({}, lambda raw: rgb(to_jpeg(raw, 1600))),       # tak czyta dziś zadanie
    "czysty1600": ({}, lambda raw: shrink(rgb(raw), 1600)),      # tak było w pierwszym pomiarze
    "pelny": ({}, rgb),                                          # oryginał, RapidOCR sam zmniejsza do 2000 px
    "jpegpelny": ({}, lambda raw: rgb(to_jpeg(raw, 100000))),    # oryginał zapisany jako JPEG 85
    "pelny2600": ({"max_side_len": 2600}, rgb),                  # oryginał bez zmniejszania
}
leaflets = dino.leaflets(net, cfg["stores"].get("dino", {}), dt.date.today())
pages = {f"{lf.id}/{p.number}": p for lf in leaflets for p in lf.pages if p.offers and p.image_url}
pages = {k: pages[k] for k in wanted if k in pages}
raws = {k: net.get(p.image_url, timeout=120).content for k, p in pages.items()}
print(len(raws), "stron", sorted({rgb(r).size for r in raws.values()}))
for name, (kw, load) in VARIANTS.items():
    try:
        eng, t0, res = RapidOCR(**kw), time.monotonic(), {}
        for k, raw in raws.items():
            im, full = load(raw), rgb(raw)
            s = im.width / full.width
            out, _ = eng(np.asarray(im)[:, :, ::-1])
            res[k] = {"w": full.width, "h": full.height, "rows": [[[[round(x / s) for x in pt] for pt in box], text, round(float(score), 3)]
                                                                  for box, text, score in (out or [])]}
        with gzip.open(OUT / f"{name}.json.gz", "wt", encoding="utf-8") as f:
            json.dump(res, f, ensure_ascii=False)
        print(f"{name}: {(time.monotonic() - t0) / len(raws):.1f} s na stronę, napisów {sum(len(r['rows']) for r in res.values())}")
    except Exception as e:  # noqa: BLE001 - jeden wariant nie może zatrzymać reszty
        print(f"{name}: BŁĄD {type(e).__name__}: {e}")
