"""Netto: gazetki w serwisie Tjek (z niego korzysta też netto.pl/gazetka-netto).

API Tjek podaje gotowe oferty: nazwę, cenę, cenę przed obniżką, gramaturę, minimalną liczbę sztuk, opis promocji
("CENA ZA 1 SZT. PRZY ZAKUPIE 6 SZT.", "23% TANIEJ", "2+2 GRATIS") i daty. Oferty bierzemy więc wprost, bez
odczytu stron modelem.
"""
from __future__ import annotations

import datetime as dt
import re

from ..net import Leaflet, Page
from ..offers import mechanic as parse_mechanic
from ..textnorm import looks_non_food

API = "https://squid-api.tjek.com/v2"
NETTO_DEALER = "acc54D"
VIEW = "https://www.netto.pl/gazetka-netto/?leafletid={id}&page={page}"
# API oddaje maks. 100 ofert naraz, a ich kolejność zmienia się między zapytaniami (zmierzone: do 10 miejsc).
# Bez zakładki jeden produkt ze styku porcji bywał dwa razy, a inny wcale.
BATCH, STEP = 100, 70
# Katalogi bez jedzenia do obiadu: chemia i dom, alkohole, zabawki. Świąteczny "Katalog Xmass" to głównie jedzenie.
SKIP = re.compile(r"non\s*food|wina|wino|mocne|alkohol|zabawk", re.I)
UNIT = re.compile(r"(\d+(?:,\d+)?(?:\s*[-–]\s*\d+(?:,\d+)?)?)\s*/\s*1\s*(kg|l|szt)\b", re.I)
PACK = re.compile(r"^(\d+(?:,\d+)?)\s*(g|kg|ml|l|szt)\.?(?=$|[\s;,(])", re.I)


def _last_sunday(year: int, month: int) -> dt.date:
    d = (dt.date(year, month + 1, 1) if month < 12 else dt.date(year + 1, 1, 1)) - dt.timedelta(days=1)
    return d - dt.timedelta(days=(d.weekday() + 1) % 7)


def pl_time(t: dt.datetime) -> dt.datetime:
    """Czas z API -> czas polski (CET/CEST; zmiana w ostatnie niedziele marca i października o 1:00 UTC)."""
    u = t.astimezone(dt.timezone.utc).replace(tzinfo=None)
    summer = dt.datetime.combine(_last_sunday(u.year, 3), dt.time(1)) <= u < dt.datetime.combine(_last_sunday(u.year, 10), dt.time(1))
    return u + dt.timedelta(hours=2 if summer else 1)


def local_date(stamp: str | None) -> dt.date | None:
    """'2026-12-09T23:00:00+0000' -> 10.12.2026 (doba według czasu polskiego)."""
    if not stamp:
        return None
    try:
        return pl_time(dt.datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%S%z")).date()
    except ValueError:
        return None


def _fmt(x: float) -> str:
    return f"{x:g}".replace(".", ",")


def package(quantity: dict | None, lines: list[str]) -> str | None:
    q = quantity or {}
    unit = ((q.get("unit") or {}).get("symbol") or "").lower()
    size, pieces = q.get("size") or {}, q.get("pieces") or {}
    if unit in ("g", "kg", "ml", "l") and size.get("from") and size.get("from") == size.get("to"):
        txt = f"{_fmt(float(size['from']))} {unit}"
        n = pieces.get("from") or 1
        if n > 1 and pieces.get("from") == pieces.get("to"):
            txt = f"{n} x {txt}"
        return txt
    for ln in lines:  # "400 g", "1,5 l; 0,99/1 l" (zakres "99–118 g" pomijamy - liczy się wtedy cena za kg)
        m = PACK.match(ln)
        if m and not re.search(r"[-–]", ln.split(";")[0]):
            return f"{m.group(1)} {m.group(2)}"
    return None


def promo_text(text: str, has_regular: bool) -> str | None:
    """Krótki opis promocji: "2+2 gratis", "druga sztuka -50%" albo "-23%" (gdy nie znamy ceny regularnej).
    Rabat liczony z ceny regularnej i "przy zakupie N szt." (min_qty) aplikacja pokazuje osobno."""
    parts = []
    m = re.search(r"(\d+)\s*\+\s*(\d+)\s*gratis", text, re.I)
    if m:
        parts.append(f"{m.group(1)}+{m.group(2)} gratis")
    m = re.search(r"drug\w*[^0-9%;\n]{0,30}?(\d+)\s*%|(\d+)\s*%\s*(?:taniej\s*)?na\s+drug", text, re.I)
    if m:
        parts.append(f"druga sztuka -{m.group(1) or m.group(2)}%")
    if not parts and not has_regular:
        m = re.search(r"(\d+)\s*%\s*taniej", text, re.I)
        if m:
            parts.append(f"-{m.group(1)}%")
    return ", ".join(parts) or None


def to_raw(o: dict) -> dict | None:
    """Oferta z API Tjek -> słownik w formacie odczytu gazetki (jak z modelu), gotowy dla build_offer."""
    name = re.sub(r"\s+", " ", o.get("heading") or "").strip(" *")  # "Ser sałatkowy Apetina**" (przypis)
    pricing = o.get("pricing") or {}
    try:
        price = round(float(pricing.get("price")), 2)
    except (TypeError, ValueError):
        return None
    if not name or price <= 0:
        return None
    pre = pricing.get("pre_price")
    reg = round(float(pre), 2) if pre and float(pre) > price else None  # API podaje np. 25.990000000000002
    lines = [ln.strip() for ln in (o.get("description") or "").split("\n") if ln.strip()]
    text = " ".join(lines)
    quantity = o.get("quantity") or {}
    qty = re.search(r"przy zakupie\s+(\d+)\s*szt", text, re.I)
    min_qty = int(((quantity.get("pieces") or {}).get("min")) or (qty.group(1) if qty else 1))
    units = list(UNIT.finditer(text))
    unit = next((m for m in units if m.group(2).lower() != "szt"), units[0] if units else None)
    q_unit = ((quantity.get("unit") or {}).get("symbol") or "").lower()
    q_size = (quantity.get("size") or {}).get("from")
    per_kg = q_unit == "kg" and q_size == 1 and re.search(r"luz|na wag|cena za (1 )?kg", text, re.I)
    mech = promo_text(text, reg is not None)
    parsed = parse_mechanic(mech)
    if reg is None and parsed["factor"] and re.search(r"\+|druga", mech or ""):
        reg, price = price, round(price * parsed["factor"], 2)  # podana cena to cena jednej sztuki poza zestawem
    start, end = local_date(o.get("run_from")), local_date(o.get("run_till"))
    return {
        "name": name,
        "brand": None,
        "package": None if per_kg else package(quantity, lines),
        "price": price,
        "price_per": "kg" if per_kg else "szt",
        "regular_price": reg,
        "unit_price_text": f"{unit.group(1)} zł/{unit.group(2).lower()}" if unit else None,
        "mechanic": mech,
        "min_qty": min_qty,
        "requires": next((ln for ln in lines if re.search(r"aplikac|kupon", ln, re.I)), None),
        "day_text": f"od {start:%d.%m} do {end:%d.%m}" if start and end else None,
        "is_food": not looks_non_food(name),
    }


def catalog_leaflet(cat: dict, offers: list[dict], today: dt.date) -> Leaflet | None:
    start, end = local_date(cat.get("run_from")), local_date(cat.get("run_till"))
    if not start or not end or end < today:
        return None
    pages: dict[int, Page] = {}
    for o in offers:
        raw = to_raw(o)
        if raw is None:
            continue
        n = int(o.get("catalog_page") or 0)
        page = pages.setdefault(n, Page(number=n, view_url=VIEW.format(id=cat["id"], page=max(n, 1)), offers=[]))
        page.offers.append(raw)
    label = re.sub(r"^netto[\s_]*", "", cat.get("label") or "gazetka", flags=re.I)
    return Leaflet(store="netto", id=f"netto-{cat['id']}", title=f"Netto: {label}", url=VIEW.format(id=cat["id"], page=1),
                   valid_from=start, valid_to=end, pages=[pages[k] for k in sorted(pages)], direct=True)


def netto(net, cfg: dict, today: dt.date) -> list[Leaflet]:
    out = []
    for cat in net.json(f"{API}/catalogs?dealer_ids={cfg.get('dealer_id', NETTO_DEALER)}&limit=24"):
        start, end = local_date(cat.get("run_from")), local_date(cat.get("run_till"))
        if SKIP.search(cat.get("label") or "") or not start or not end or end < today or start > today + dt.timedelta(days=7):
            continue
        offers = {}
        for offset in range(0, 2000, STEP):
            batch = net.json(f"{API}/offers?catalog_ids={cat['id']}&limit={BATCH}&offset={offset}")
            offers.update((o["id"], o) for o in batch)
            if len(batch) < BATCH:
                break
        lf = catalog_leaflet(cat, list(offers.values()), today)
        if lf:
            out.append(lf)
    return out
