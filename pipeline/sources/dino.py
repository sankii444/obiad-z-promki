"""Dino: gazetki z marketdino.pl/gazetki.

Strona listy gazetek (Nuxt) zawiera dane wszystkich stron gazetki, a przy oznaczonych produktach na stronach
("hotspoty") nazwę z gramaturą i cenę promocyjną - zgodną z ceną wydrukowaną na stronie. Bierzemy je wprost,
bez odczytu modelem. Ceny sprzed obniżki w danych nie ma (jest tylko na obrazie strony), więc oszczędność liczy
aplikacja od ceny orientacyjnej składnika. Strony bez oznaczonych produktów (np. reklamy) pomijamy.
"""
from __future__ import annotations

import datetime as dt
import json
import re

from ..net import Leaflet, Page
from ..textnorm import looks_non_food

BASE = "https://marketdino.pl"
LIST = BASE + "/gazetki/lista/standard"
SKIP = re.compile(r"alkohol", re.I)  # "Katalog alkoholowy", "Oferta alkoholowa"
_WRAP = {"Reactive", "ShallowReactive", "Ref", "ShallowRef"}
PKG = re.compile(r"(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?)(?:\s*/\s*(\d+(?:[.,]\d+)?))?\s*(kg|g|ml|l|szt)\.?(?![\wąćęłńóśźż])", re.I)


def hydrate(arr: list):
    """Dane Nuxt (format devalue: płaska lista, w której kontenery wskazują indeksy) -> słowniki i listy."""
    memo: dict[int, object] = {}

    def h(i, depth=0):
        if not isinstance(i, int) or i < 0 or i >= len(arr):
            return None  # -1 = undefined itp.
        if i in memo:
            return memo[i]
        if depth > 100:
            raise ValueError("dane Nuxt zbyt głęboko zagnieżdżone")
        v = arr[i]
        if isinstance(v, list):
            if v and isinstance(v[0], str):  # typ specjalny: ["Reactive", 7], ["Date", "2026-12-09T..."]
                if v[0] in _WRAP and len(v) > 1:
                    out = h(v[1], depth + 1)
                elif v[0] == "Date" and len(v) > 1:
                    out = v[1]
                elif v[0] == "Set":
                    out = [h(x, depth + 1) for x in v[1:]]
                else:
                    out = None
            else:
                out = [h(x, depth + 1) for x in v]
        elif isinstance(v, dict):
            out = {k: h(x, depth + 1) for k, x in v.items()}
        else:
            out = v
        memo[i] = out
        return out

    return h(0)


def find_list(node, depth=0) -> list[dict] | None:
    """Lista gazetek ("leaflets-list" -> "standard") w danych strony."""
    if depth > 8 or not isinstance(node, dict):
        return None
    ll = node.get("leaflets-list")
    if isinstance(ll, dict) and isinstance(ll.get("standard"), list):
        return [x for x in ll["standard"] if isinstance(x, dict)]
    for v in node.values():
        found = find_list(v, depth + 1)
        if found is not None:
            return found
    return None


def split_package(name: str) -> tuple[str, str | None, str]:
    """'Twaróg sernikowy President 1kg' -> ('Twaróg sernikowy President', '1 kg', 'szt');
    'Filet dorsz Abramczyk 789/750g' -> (..., '750 g', 'szt') (masa netto); 'Jabłko kg' / 'Kiełbasa Zwyczajna'
    (bez gramatury: wędliny, mięso i warzywa na wagę) -> (nazwa, None, 'kg')."""
    found = list(PKG.finditer(name))
    if found:
        m = found[-1]
        qty, unit = m.group(3) or m.group(2), m.group(4).lower()
        pkg = f"{m.group(1)} x {qty} {unit}" if m.group(1) else f"{qty} {unit}"
        gross = re.search(r"\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l)\s*/\s*$", name[:m.start()], re.I)  # "1kg/800g": brutto/netto
        start = gross.start() if gross else m.start()
        rest = re.sub(r"\s+", " ", name[:start] + " " + name[m.end():])
        rest = re.sub(r"(?<!\S)szt\.?(?!\S)", " ", rest)  # "Cebula szt 1kg", "Cytryna siatka szt 500g"
        rest = re.sub(r"\s+", " ", rest).strip(" ,;-/")
        return rest or name, pkg.replace(".", ","), "szt"
    m = re.search(r"[\s,/]+kg$", name, re.I)
    if m:
        return name[:m.start()].strip(), None, "kg"
    if not re.search(r"\d", name):
        return name, None, "kg"
    return name, None, "szt"


def to_raw(hotspot: dict) -> dict | None:
    if not isinstance(hotspot, dict) or hotspot.get("isActive") is False:
        return None
    product = hotspot.get("product") or {}
    name = re.sub(r"\s+", " ", product.get("name") or "").strip()
    try:
        price = float(str(product.get("price")).replace(",", "."))
    except ValueError:
        return None
    if not name or price <= 0:
        return None
    short, pkg, per = split_package(name)
    return {"name": short, "brand": None, "package": pkg, "price": price, "price_per": per, "regular_price": None,
            "unit_price_text": None, "mechanic": None, "min_qty": 1, "requires": None, "day_text": None,
            "is_food": not looks_non_food(name)}


def _day(s) -> dt.date | None:
    try:
        return dt.date.fromisoformat(str(s)[:10])
    except ValueError:
        return None


def leaflets(net, cfg: dict, today: dt.date) -> list[Leaflet]:
    html = net.text(cfg.get("url", LIST))
    found = None
    m = re.search(r'<script[^>]*id="__NUXT_DATA__"[^>]*>(.*?)</script>', html, re.S)
    if m:
        try:
            found = find_list(hydrate(json.loads(m.group(1))))
        except (ValueError, TypeError):
            found = None
    if not found:
        m = re.search(r"/gazetki/lista/standard/_payload\.json\?[\w-]+", html)
        if m:
            found = find_list(hydrate(net.json(BASE + m.group(0))))
    if found is None:
        raise RuntimeError("na stronie gazetek Dino nie ma danych gazetek (zmieniła się strona?)")
    out = []
    for lf in found:
        name = re.sub(r"\s+", " ", lf.get("name") or "gazetka").strip()
        a, b = _day(lf.get("activeFrom")), _day(lf.get("activeTo"))
        if SKIP.search(name) or not a or not b or b < today or a > today + dt.timedelta(days=7):
            continue
        pages = []
        for n, pg in enumerate(lf.get("pages") or [], 1):
            if not isinstance(pg, dict):
                continue
            img = (pg.get("file") or {}).get("file")
            offers = [r for r in map(to_raw, pg.get("hotspots") or []) if r]
            pages.append(Page(number=int(pg.get("no") or n), image_url=img, view_url=img or LIST, offers=offers))
        out.append(Leaflet(store="dino", id=f"dino-{lf.get('id')}", title=f"Dino: {name}", url=LIST,
                           valid_from=a, valid_to=b, pages=pages, direct=True))
    return out
