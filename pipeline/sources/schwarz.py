"""Lidl i Kaufland: publiczne API gazetek grupy Schwarz (to samo, z którego korzysta przeglądarka gazetek).

Lidl: lista gazetek z /v4/overview, bez klucza.
Kaufland: jego strona www jest chroniona przed robotami (Cloudflare) i tego nie obchodzimy. Gazetkę Kauflandu
przetwarzamy tylko z linku, który użytkownik wklei do config.json (stores.kaufland.links), np.
https://leaflets.kaufland.com/pl-PL/<identyfikator>/... skopiowanego ze swojej przeglądarki.
"""
from __future__ import annotations

import datetime as dt
import re

from ..net import Leaflet, Page

API = "https://endpoints.leaflets.schwarz/v4"


def _d(s: str) -> dt.date:
    return dt.date.fromisoformat(s[:10])


def _walk_flyers(o, acc):
    if isinstance(o, dict):
        if "offerStartDate" in o and "flyerUrlAbsolute" in o:
            acc.append(o)
        for v in o.values():
            _walk_flyers(v, acc)
    elif isinstance(o, list):
        for v in o:
            _walk_flyers(v, acc)
    return acc


def _pages(flyer: dict, view_base: str) -> list[Page]:
    pages = []
    for p in flyer.get("pages", []):
        img = p.get("zoom") or p.get("image")
        if not img:
            continue
        n = int(p.get("number") or len(pages) + 1)
        text = " ".join(x for x in (p.get("altText"), p.get("keyWords")) if x)
        pages.append(Page(number=n, image_url=img, text=text, view_url=f"{view_base}/view/flyer/page/{n}"))
    return pages


def lidl(net, cfg: dict, today: dt.date) -> list[Leaflet]:
    ov = net.json(f"{API}/overview?client_locale=lidl/pl-PL")
    out = []
    for f in _walk_flyers(ov, []):
        name = (f.get("name") or "").strip().lower()
        if name not in ("gazetka",):  # "Katalog" = artykuły przemysłowe; pozostałe to katalogi tematyczne
            continue
        start, end = _d(f["offerStartDate"]), _d(f["offerEndDate"])
        if end < today:
            continue
        m = re.search(r"/gazetki/([^/?#]+)", f.get("flyerUrlAbsolute", ""))
        if not m:
            continue
        slug = m.group(1)
        flyer = net.json(f"{API}/flyer?flyer_identifier={slug}&region_id=0&region_code=0")["flyer"]
        view_base = f"https://www.lidl.pl/l/pl/gazetki/{slug}"
        out.append(Leaflet(
            store="lidl", id=f"lidl-{flyer['id']}", title=f"Gazetka Lidl od {start:%d.%m}",
            url=f"{view_base}/view/flyer/page/1", valid_from=start, valid_to=end,
            pages=_pages(flyer, view_base), has_text=True))
    return out


def kaufland(net, cfg: dict, today: dt.date) -> list[Leaflet]:
    out = []
    for link in cfg.get("links") or []:
        m = re.search(r"leaflets\.kaufland\.com/([a-z]{2}-[A-Z]{2})/([^/?#]+)", link)
        if not m:
            raise ValueError(f"to nie jest link do gazetki Kaufland (leaflets.kaufland.com): {link}")
        locale, ident = m.groups()
        sid = re.search(r"/store/(\d+)", link)
        q = f"flyer_identifier={ident}" + (f"&store_id={sid.group(1)}" if sid else "")
        flyer = net.json(f"{API}/flyer?{q}")["flyer"]
        start, end = _d(flyer["offerStartDate"]), _d(flyer["offerEndDate"])
        if end < today:
            continue
        view_base = f"https://leaflets.kaufland.com/{locale}/{ident}"
        out.append(Leaflet(
            store="kaufland", id=f"kaufland-{flyer['id']}", title=f"Gazetka Kaufland od {start:%d.%m}",
            url=link, valid_from=start, valid_to=end, pages=_pages(flyer, view_base), has_text=True))
    return out
