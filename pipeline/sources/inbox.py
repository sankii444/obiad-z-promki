"""Import ręczny: PDF-y lub zdjęcia gazetek wrzucone do inbox/<sklep>/.

Dla sieci, których nie pobieramy automatycznie (Stokrotka - pliki zablokowane w robots.txt, Auchan - dane tylko
przez prywatne API, Kaufland - strona chroniona przed robotami): pobierasz gazetkę w przeglądarce i wrzucasz plik.
Daty ważności: z nazwy pliku (np. "stokrotka 10.12-16.12.pdf"), z tekstu PDF albo z okładki (odczyt modelu).
"""
from __future__ import annotations

import datetime as dt
import hashlib
import pathlib
import re

from ..net import Leaflet, Page, to_jpeg
from ..offers import parse_range

KNOWN = {"biedronka", "lidl", "aldi", "netto", "dino", "kaufland", "stokrotka", "auchan", "zabka"}
IMG = {".jpg", ".jpeg", ".png", ".webp"}


def _pdf_pages(path: pathlib.Path) -> list[Page]:
    import pymupdf

    pages = []
    with pymupdf.open(path) as doc:
        for i, pg in enumerate(doc):
            zoom = 1600 / max(pg.rect.width, pg.rect.height)
            pix = pg.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
            jpeg = to_jpeg(pix.tobytes("png"), 1600)
            pages.append(Page(number=i + 1, jpeg=jpeg, text=pg.get_text() or ""))
    return pages


def leaflets(inbox: pathlib.Path, today: dt.date) -> dict[str, list[Leaflet]]:
    out: dict[str, list[Leaflet]] = {}
    if not inbox.exists():
        return out
    for d in sorted(p for p in inbox.iterdir() if p.is_dir() and p.name.lower() in KNOWN):
        store = d.name.lower()
        files = sorted(f for f in d.iterdir() if f.suffix.lower() in IMG | {".pdf"})
        pdfs = [f for f in files if f.suffix.lower() == ".pdf"]
        groups = [[f] for f in pdfs]
        imgs = [f for f in files if f.suffix.lower() in IMG]
        if imgs:  # wszystkie zdjęcia z folderu traktujemy jak jedną gazetkę
            groups.append(imgs)
        for group in groups:
            h = hashlib.sha1(b"".join(f.read_bytes()[:200000] for f in group)).hexdigest()[:10]
            if group[0].suffix.lower() == ".pdf":
                pages = _pdf_pages(group[0])
                name = group[0].stem
            else:
                pages = [Page(number=i + 1, jpeg=to_jpeg(f.read_bytes(), 1600)) for i, f in enumerate(group)]
                name = f"{len(group)} zdjęć"
            start, end = parse_range(group[0].stem.replace("_", " "), today)
            if not (start and end):
                for p in pages[:3]:
                    mm = re.search(r"od\s+(\d{1,2}\.\d{1,2}(?:\.\d{2,4})?)\s+do\s+(\d{1,2}\.\d{1,2}(?:\.\d{2,4})?)", p.text or "", re.I)
                    if mm:
                        start, end = parse_range(f"od {mm.group(1)} do {mm.group(2)}", today)
                        break
            confirmed = bool(start and end)
            if not confirmed:
                mtime = dt.date.fromtimestamp(group[0].stat().st_mtime)
                start, end = mtime, mtime + dt.timedelta(days=6)
            if end < today:
                continue
            out.setdefault(store, []).append(Leaflet(
                store=store, id=f"inbox-{store}-{h}", title=f"{store.capitalize()}: {name}", url="",
                valid_from=start, valid_to=end, pages=pages, has_text=any(p.text for p in pages),
                dates_confirmed=confirmed))
    return out
