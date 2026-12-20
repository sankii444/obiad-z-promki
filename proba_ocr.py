"""Próba: jak dobrze darmowe OCR na serwerze GitHuba czyta warunki cen ze stron Dino.

Dla każdej strony z produktami zapisuje rozpoznane napisy z położeniem (Tesseract i RapidOCR). Porównanie z odczytem
modelu robi się potem na komputerze.
"""
import concurrent.futures as cf
import csv
import datetime as dt
import gzip
import io
import json
import pathlib
import subprocess
import time

from PIL import Image

from pipeline.net import Net
from pipeline.sources import dino

ROOT = pathlib.Path(__file__).resolve().parent
OUT = ROOT / "wynik"
OUT.mkdir(exist_ok=True)
cfg = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
net = Net(cfg["user_agent"], ROOT / "cache" / "img", 0.5)


def save(name, data):
    with gzip.open(OUT / f"{name}.json.gz", "wt", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)


def tess(args):
    key, raw, psm, height = args
    im = Image.open(io.BytesIO(raw)).convert("RGB")
    s = height / im.height
    im = im.resize((round(im.width * s), height), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "PNG")
    t = time.monotonic()
    r = subprocess.run(["tesseract", "-", "-", "-l", "pol", "--psm", str(psm), "--dpi", "300", "tsv"], input=buf.getvalue(),
                       capture_output=True, env={"OMP_THREAD_LIMIT": "1", "PATH": "/usr/bin:/bin"})
    rows = []
    for row in csv.DictReader(io.StringIO(r.stdout.decode("utf-8", "replace")), delimiter="\t", quoting=csv.QUOTE_NONE):
        if (row.get("text") or "").strip() and float(row["conf"]) > 20:
            x, y, w, h = (int(row[k]) / s for k in ("left", "top", "width", "height"))
            rows.append([round(x), round(y), round(w), round(h), round(float(row["conf"])), row["text"],
                         f"{row['block_num']}.{row['par_num']}.{row['line_num']}"])
    return key, {"w": round(im.width / s), "h": round(im.height / s), "rows": rows, "t": round(time.monotonic() - t, 2)}


leaflets = dino.leaflets(net, cfg["stores"].get("dino", {}), dt.date.today())
pages = [(f"{lf.id}/{p.number}", p) for lf in leaflets for p in lf.pages if p.offers and p.image_url]
print(len(pages), "stron z produktami")
t0 = time.monotonic()
raws = {k: net.get(p.image_url, timeout=120).content for k, p in pages}
print(f"obrazy: {time.monotonic() - t0:.0f} s, {sum(map(len, raws.values())) / 1e6:.0f} MB, rozmiary",
      sorted({Image.open(io.BytesIO(r)).size for r in raws.values()})[:6])
save("strony", {k: {"offers": p.offers, "url": p.image_url} for k, p in pages})

for name, psm, height in (("tess3_2400", 3, 2400), ("tess11_2400", 11, 2400), ("tess11_3200", 11, 3200)):
    t0 = time.monotonic()
    with cf.ThreadPoolExecutor(4) as ex:
        res = dict(ex.map(tess, [(k, raws[k], psm, height) for k, _ in pages]))
    save(name, res)
    print(f"{name}: {time.monotonic() - t0:.0f} s, średnio {sum(r['t'] for r in res.values()) / len(res):.1f} s na stronę, słów {sum(len(r['rows']) for r in res.values())}")

import numpy as np  # noqa: E402
from rapidocr_onnxruntime import RapidOCR  # noqa: E402

eng = RapidOCR()
t0 = time.monotonic()
res = {}
for i, (k, _) in enumerate(pages):
    im = Image.open(io.BytesIO(raws[k])).convert("RGB")
    s = 1600 / max(im.size)
    small = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS) if s < 1 else im
    s = small.width / im.width
    out, _ = eng(np.asarray(small)[:, :, ::-1])
    res[k] = {"w": im.width, "h": im.height, "rows": [[[[round(x / s) for x in pt] for pt in box], text, round(float(score), 3)] for box, text, score in (out or [])]}
    if i == 4:
        print(f"RapidOCR: {(time.monotonic() - t0) / 5:.1f} s na stronę")
save("rapid", res)
print(f"RapidOCR: {time.monotonic() - t0:.0f} s, napisów {sum(len(r['rows']) for r in res.values())}")
