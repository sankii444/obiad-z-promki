"""Biedronka: lista gazetek z biedronka.pl/pl/gazetki, strony z publicznego API przeglądarki gazetek.

Strony to same obrazy (bez tekstu), więc przed odczytem robimy szybką selekcję stron miniaturami.
Daty: początek z adresu gazetki ("...-od-10-12"), koniec domyślnie +6 dni; okładka (odczyt modelu) może to poprawić.
"""
from __future__ import annotations

import datetime as dt
import html as htmllib
import re

from ..net import Leaflet, Page
from ..offers import _date

LISTING = "https://www.biedronka.pl/pl/gazetki"
API = "https://leaflet-api.prod.biedronka.cloud/api/leaflets/{}?ctx=web"

FOOD = ("codziennie-niskie-ceny", "oferta-od", "festiwal", "kraina", "mies", "nabia", "warzyw", "owoc", "ryb",
        "swiat", "swiet", "wigil")
NON_FOOD = ("home", "zabaw", "inspiracj", "dania-gotowe", "good-to-go", "przemysl", "kosmet", "drogeri", "ogrod",
            "dzieci", "moda", "alkohol", "wino", "piwn", "piwnicz", "zwierz")


def leaflets(net, cfg: dict, today: dt.date) -> list[Leaflet]:
    listing = net.text(LISTING)
    seen, out = set(), []
    for url, pid, slug in re.findall(r'href="(https://www\.biedronka\.pl/pl/press,id,([a-z0-9]+),title,([a-z0-9-]+))', listing):
        if pid in seen:
            continue
        seen.add(pid)
        if not any(k in slug for k in FOOD) or any(k in slug for k in NON_FOOD):
            continue
        m = re.search(r"od-(\d{1,2})-(\d{1,2})", slug)
        start = _date(int(m.group(1)), int(m.group(2)), None, today) if m else None
        if not start:
            continue
        end = start + dt.timedelta(days=6)
        if end < today:
            continue
        page_html = net.text(url)
        uuid = re.search(r'galleryLeaflet\.init\("([0-9a-f-]{36})"\)', page_html)
        if not uuid:
            continue
        t = re.search(r"<title>(.*?)</title>", page_html, re.S)
        title = htmllib.unescape(t.group(1)).split(" - Gazetka")[0].strip() if t else slug
        data = net.json(API.format(uuid.group(1)))
        imgs = [x["image"] for x in data.get("images_mobile") or [] if x.get("image")]
        if not imgs:
            imgs = [u for x in data.get("images_desktop") or [] for u in x.get("images", [])]
        pages = [Page(number=i + 1, image_url=u, view_url=url) for i, u in enumerate(imgs)]
        out.append(Leaflet(store="biedronka", id=f"biedronka-{pid}", title=f"Biedronka: {title}", url=url,
                           valid_from=start, valid_to=end, pages=pages, has_text=False, dates_confirmed=False))
    return out
