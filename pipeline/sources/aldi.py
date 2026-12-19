"""Aldi: oferty tygodnia ze strony aldi.pl/oferty.html.

Każdy kafelek produktu podaje nazwę, markę, cenę, gramaturę, cenę za kg/l, opis promocji ("-50% PRZY ZAKUPIE 2 SZT.",
"-50% CO DRUGA SZT.", "24% TANIEJ") i zwykle cenę regularną, a nagłówki zakładek ("Poniedziałek-Niedziela 7-13.12",
"Od środy 9.12") - okres ważności. Oferty bierzemy wprost, bez modelu. Zdjęć nie pobieramy: nie są potrzebne,
a robots.txt serwerów ze zdjęciami Aldi tego zabrania.
"""
from __future__ import annotations

import datetime as dt
import re
from html.parser import HTMLParser

from ..net import Leaflet, Page
from ..offers import _date
from ..textnorm import looks_non_food, norm

URL = "https://www.aldi.pl/oferty.html"
TILE = re.compile(r'<div[^>]*\bclass="product-tile[" ]')
TAB = re.compile(r'data-testid="offers-tabs-heading"[^>]*>(.*?)</', re.S)
CATEGORY = re.compile(r"/dam/products/(\d\d)_")  # 01 alkohole ... 11 przekąski = jedzenie; 13 moda, 15 dom, 16 chemia...
FIELDS = {"brand-name", "product-name", "tag-current-price-amount", "tag-current-price", "tag-sales-unit",
          "tag-base-price", "tag-promo-label", "tag-cross-price-label", "tag-additional-info"}
VOID = {"img", "br", "hr", "input", "meta", "link", "source", "wbr", "area", "col", "embed", "track", "param"}
_PL = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ–—", "acelnoszzACELNOSZZ--")


class _Tile(HTMLParser):
    """Teksty kafelka pogrupowane po najbliższym data-testid oraz link do strony produktu."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack: list[tuple[str, str]] = []
        self.fields: dict[str, list[str]] = {}
        self.href: str | None = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "a" and "produkt-szczegoly" in (a.get("href") or "") and not self.href:
            self.href = a["href"]
        if tag not in VOID:
            self.stack.append((tag, a.get("data-testid") or ""))

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag("img" if tag not in VOID else tag, attrs)

    def handle_endtag(self, tag):
        if any(t == tag for t, _ in self.stack):
            while self.stack and self.stack.pop()[0] != tag:
                pass

    def handle_data(self, data):
        data = data.strip()
        tid = next((t for _, t in reversed(self.stack) if t), "")
        if data and tid in FIELDS:
            self.fields.setdefault(tid, []).append(data)


def _clean(s: str | None) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", s or "")).strip()


def _num(s: str | None) -> float | None:
    m = re.search(r"\d+(?:[.,]\d+)?", s or "")
    return float(m.group(0).replace(",", ".")) if m else None


def sales_unit(text: str | None) -> tuple[str | None, str]:
    """'opak. 400 g' -> ('400 g', 'szt'); 'cena za kg' -> (None, 'kg'); 'litr' -> ('1 l', 'szt')."""
    t = re.sub(r"\s+", " ", (text or "").lower()).strip()
    if re.search(r"cena za (1 )?kg|^(1 )?kg$", t):
        return None, "kg"
    m = re.search(r"(\d+(?:,\d+)?)\s*(?:x\s*(\d+(?:,\d+)?)\s*)?(kg|g|ml|l|szt)\b", t)
    if m:
        if m.group(2):
            return f"{m.group(1)} x {m.group(2)} {m.group(3)}", "szt"
        return f"{m.group(1)} {m.group(3)}", "szt"
    if t.startswith("litr"):
        return "1 l", "szt"
    if t.startswith("sztuka"):
        return "1 szt.", "szt"
    return None, "szt"


def base_price_text(parts: list[str]) -> str | None:
    """['1 kg', '=', '17,48'] -> '17,48 zł/kg'; ['Szt.', '=', '0,57'] -> '0,57 zł/szt'."""
    if len(parts) < 2 or _num(parts[-1]) is None:
        return None
    unit = norm(parts[0]).replace(" ", "")
    unit = {"1kg": "kg", "1l": "l", "szt": "szt", "1szt": "szt"}.get(unit, unit)
    if unit not in ("kg", "l", "szt", "100g", "100ml"):
        return None
    return f"{parts[-1]} zł/{unit.replace('100', '100 ')}"


def section_dates(label: str, today: dt.date) -> tuple[dt.date | None, dt.date | None]:
    """'Poniedziałek-Niedziela 7-13.12' -> 7.12-13.12; 'Od środy 9.12' -> 9.12 do niedzieli; 'Tylko w piątek 11.12' -> 11.12."""
    t = re.sub(r"\s+", " ", (label or "").translate(_PL).lower())
    m = re.search(r"(\d{1,2})(?:\.(\d{1,2}))?\.?\s*-\s*(\d{1,2})\.(\d{1,2})", t)
    if m:
        b = _date(int(m.group(3)), int(m.group(4)), None, today)
        a = _date(int(m.group(1)), int(m.group(2) or m.group(4)), None, today)
        if a and b and a > b:
            a = a.replace(year=a.year - 1)  # "29.12-4.01"
        return a, b
    m = re.search(r"(\d{1,2})\.(\d{1,2})", t)
    if m:
        a = _date(int(m.group(1)), int(m.group(2)), None, today)
        if a:
            return a, a if "tylko" in t else a + dt.timedelta(days=6 - a.weekday())
    return None, None


def tile_offer(seg: str) -> tuple[dict, str | None] | None:
    """Kafelek produktu -> (oferta w formacie odczytu gazetki, link do strony produktu)."""
    p = _Tile()
    p.feed(seg)
    f = {k: " ".join(v) for k, v in p.fields.items()}
    name, brand = _clean(f.get("product-name")), _clean(f.get("brand-name")) or None
    amount = _num((p.fields.get("tag-current-price-amount") or [""])[0])
    if not name or not amount:
        return None
    pkg, per = sales_unit(f.get("tag-sales-unit"))
    label = _clean(f.get("tag-promo-label"))
    info = f.get("tag-additional-info") or ""
    reg = _num(f.get("tag-cross-price-label"))
    if reg is None:
        m = re.search(r"cena regularna:\s*(\d+(?:,\d+)?)", info, re.I)
        reg = _num(m.group(1)) if m else None
    pct = re.search(r"(\d+)\s*%", label)
    pct = int(pct.group(1)) if pct else None
    qty = re.search(r"przy zakupie\s*(\d+)", label, re.I)
    price, mech, min_qty = amount, None, 1
    unit_text = base_price_text(p.fields.get("tag-base-price") or [])
    if "co druga" in (f.get("tag-current-price") or "").lower() or re.search(r"co drug", label, re.I):
        # Podana kwota to cena drugiej sztuki; liczymy średnią za sztukę przy zakupie dwóch.
        if reg is None and pct and pct < 100:
            reg = round(amount / (1 - pct / 100), 2)
        price = round((reg + amount) / 2, 2) if reg else None
        mech, min_qty, unit_text = (f"druga sztuka -{pct}%" if pct else "druga sztuka taniej"), 2, None
    elif qty:
        min_qty = int(qty.group(1))  # kwota to już cena za sztukę przy zakupie N sztuk
    # Rabat z ceny regularnej i "przy zakupie N szt." aplikacja pokazuje osobno; sam procent tylko bez ceny regularnej.
    if pct and not mech and reg is None:
        mech = f"-{pct}%"
    if reg is not None and price is not None and reg <= price:
        reg = None
    cat = CATEGORY.search(seg)
    # kategoria z adresu zdjęcia bywa myląca (storczyk w jedzeniu), więc nazwa też się liczy
    is_food = (not cat or int(cat.group(1)) <= 11) and not looks_non_food(f"{name} {brand or ''}")
    raw = {"name": name, "brand": brand, "package": pkg, "price": price, "price_per": per, "regular_price": reg,
           "unit_price_text": unit_text, "mechanic": mech, "min_qty": min_qty, "requires": None, "day_text": None,
           "is_food": is_food}
    return raw, p.href


def leaflets(net, cfg: dict, today: dt.date) -> list[Leaflet]:
    url = cfg.get("url", URL)
    html = net.text(url)
    starts = [m.start() for m in TILE.finditer(html)]
    if not starts:
        raise RuntimeError("na stronie ofert Aldi nie ma kafelków produktów (zmienił się układ strony?)")
    tabs = [(m.start(), _clean(m.group(1))) for m in TAB.finditer(html)]
    monday = today - dt.timedelta(days=today.weekday())
    groups: dict[tuple, list] = {}
    for k, st in enumerate(starts):
        end = starts[k + 1] if k + 1 < len(starts) else min(len(html), st + 30000)
        end = next((pos for pos, _ in tabs if st < pos < end), end)
        label = next((lab for pos, lab in reversed(tabs) if pos < st), "")
        a, b = section_dates(label, today)
        if not a or not b:
            a, b = monday, monday + dt.timedelta(days=6)
        if b < today:
            continue
        item = tile_offer(html[st:end])
        if item:
            groups.setdefault((a, b, label or "oferty tygodnia"), []).append(item)
    out = []
    for (a, b, label), items in groups.items():
        slug = re.sub(r"[^a-z0-9]+", "-", norm(label)).strip("-")[:30]
        pages = [Page(number=i, view_url=link or url, offers=[raw]) for i, (raw, link) in enumerate(items, 1)]
        out.append(Leaflet(store="aldi", id=f"aldi-{a:%Y%m%d}-{b:%Y%m%d}-{slug}", title=f"Aldi: {label}", url=url,
                           valid_from=a, valid_to=b, pages=pages, direct=True))
    return out
