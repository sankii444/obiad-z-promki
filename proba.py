"""Próba z serwera GitHuba: które sklepy odpowiadają i czy PDF-y gazetek Dino mają zwykły tekst.

Nic nie zapisuje w danych aplikacji. Wynik w folderze wynik/ trafia na gałąź testy/oferty-<numer>.
"""
import datetime as dt
import gzip
import json
import pathlib
import sys
import time
import traceback
from urllib.parse import urlparse

import pymupdf

from pipeline.net import Net
from pipeline.run import AUTO
from pipeline.sources import dino

ROOT = pathlib.Path(__file__).resolve().parent
OUT = ROOT / "wynik"
OUT.mkdir(exist_ok=True)
cfg = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
net = Net(cfg["user_agent"], ROOT / "cache" / "img", cfg.get("min_request_interval_s", 1.0))
today = dt.date.today()
print("dziś", today, "teraz", dt.datetime.now().isoformat(timespec="minutes"), sys.version.split()[0])


def dump(name, data):
    with gzip.open(OUT / f"{name}.json.gz", "wt", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)


for store in ("netto", "aldi", "dino", "lidl", "biedronka", "zabka"):
    t = time.monotonic()
    try:
        found = AUTO[store](net, cfg["stores"].get(store, {}), today)
    except Exception as e:  # noqa: BLE001
        print(f"{store}: BŁĄD {type(e).__name__}: {str(e)[:300]}")
        traceback.print_exc()
        continue
    print(f"{store}: {len(found)} gazetek, {sum(len(p.offers or []) for lf in found for p in lf.pages)} ofert wprost, {time.monotonic() - t:.1f} s")
    for lf in found:
        print(f"   {lf.title} ({lf.valid_from}–{lf.valid_to}), {len(lf.pages)} str.")
    if store in ("lidl", "biedronka", "zabka", "dino") and found:
        url = next(p.image_url for p in found[0].pages if p.image_url)
        try:
            print("   obraz strony:", urlparse(url).netloc, len(net.page_jpeg(url)), "B")
        except Exception as e:  # noqa: BLE001
            print("   obraz strony: BŁĄD", urlparse(url).netloc, type(e).__name__, str(e)[:200])

# ---------------------------------------------------------------- PDF-y Dino
html = net.text(dino.LIST)
import re  # noqa: E402

m = re.search(r'<script[^>]*id="__NUXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
lists = dino.find_list(dino.hydrate(json.loads(m.group(1)))) if m else None
if not lists:
    p = re.search(r"/gazetki/lista/standard/_payload\.json\?[\w-]+", html)
    lists = dino.find_list(dino.hydrate(net.json(dino.BASE + p.group(0))))
dump("gazetki", lists)
for lf in lists:
    if dino.SKIP.search(lf.get("name") or ""):
        continue
    url = (lf.get("pdf") or {}).get("file")
    t = time.monotonic()
    try:
        raw = net.get(url, timeout=180).content
    except Exception as e:  # noqa: BLE001
        print("PDF", lf.get("name"), "BŁĄD", type(e).__name__, str(e)[:200])
        continue
    t1 = time.monotonic()
    doc = pymupdf.open(stream=raw, filetype="pdf")
    pages = []
    for pg in doc:
        spans = []
        for b in pg.get_text("dict")["blocks"]:
            for ln in b.get("lines", []):
                for s in ln["spans"]:
                    if s["text"].strip():
                        spans.append([round(x, 1) for x in s["bbox"]] + [round(s["size"], 1), s["text"], s["font"], s["color"]])
        pages.append({"w": pg.rect.width, "h": pg.rect.height, "rot": pg.rotation, "spans": spans, "img": len(pg.get_images())})
    dump(f"pdf_{lf['id']}", pages)
    chars = sum(len(s[5]) for p in pages for s in p["spans"])
    print(f"PDF {lf['id']} {lf.get('name')}: {len(raw) / 1e6:.1f} MB, pobranie {t1 - t:.1f} s, odczyt {time.monotonic() - t1:.1f} s, "
          f"{len(pages)} str. (lista: {len(lf['pages'])}), znaków tekstu {chars}, stron z tekstem {sum(bool(p['spans']) for p in pages)}, "
          f"pierwsza strona {pages[0]['w']:.0f}x{pages[0]['h']:.0f}")
