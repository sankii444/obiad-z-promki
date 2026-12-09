"""Żabka: gazetki na gazetka.zabka.pl (Publitas). spreads.json ma obraz i tekst każdej strony."""
from __future__ import annotations

import datetime as dt
import re

from ..net import Leaflet, Page
from ..offers import parse_range

LISTINGS = {
    "https://www.zabka.pl/gazetka-promocyjna/": "Gazetka promocyjna",
    "https://www.zabka.pl/gazetka-spozywcza/": "Gazetka spożywcza",
}
VIEW = "https://view.publitas.com"


def _weeks(slug: str) -> tuple[dt.date, dt.date] | None:
    m = re.search(r"-(\d{1,2})-(\d{1,2})-(20\d\d)", slug)
    if not m:
        return None
    w1, w2, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
    try:
        return dt.date.fromisocalendar(y, w1, 1), dt.date.fromisocalendar(y, w2, 7)
    except ValueError:
        return None


def leaflets(net, cfg: dict, today: dt.date) -> list[Leaflet]:
    out = []
    for listing, label in LISTINGS.items():
        html = net.text(listing)
        m = re.search(r'src="(https://gazetka\.zabka\.pl/([a-z0-9-]+))/?\?publitas_embed', html)
        if not m:
            continue
        base, slug = m.group(1), m.group(2)
        spreads = net.json(f"{base}/spreads.json")
        pages = []
        for sp in spreads:
            for p in sp.get("pages", []):
                img = (p.get("images") or {}).get("at1600") or (p.get("images") or {}).get("at2000")
                if not img:
                    continue
                n = int(p.get("number") or len(pages) + 1)
                pages.append(Page(number=n, image_url=VIEW + img if img.startswith("/") else img,
                                  text=p.get("text") or "", view_url=f"{base}/page/{n}"))
        start = end = None
        for p in pages[:4]:  # "obowiązuje ... od 02.12 do 15.12.2026 r."
            mm = re.search(r"od\s+(\d{1,2}\.\d{1,2}(?:\.\d{4})?)\s+do\s+(\d{1,2}\.\d{1,2}\.\d{4})", p.text or "")
            if mm:
                start, end = parse_range(f"od {mm.group(1)} do {mm.group(2)}", today)
                if start and end:
                    break
        confirmed = bool(start and end)
        if not confirmed:
            wk = _weeks(slug)
            if not wk:
                continue
            start, end = wk
        if end < today:
            continue
        out.append(Leaflet(store="zabka", id=f"zabka-{slug}", title=f"Żabka: {label} {start:%d.%m}–{end:%d.%m}",
                           url=f"{base}/", valid_from=start, valid_to=end, pages=pages, has_text=True,
                           dates_confirmed=confirmed))
    return out
