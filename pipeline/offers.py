"""Zamiana surowych ofert odczytanych z gazetki na rekordy z ceną jednostkową i datami."""
from __future__ import annotations

import datetime as dt
import hashlib
import re

from .textnorm import NAME_REVEALS, compile_kw, is_alcohol, norm

_REVEALS = {g: [compile_kw(k) for k in kws] for g, kws in NAME_REVEALS.items()}

WEEKDAYS = {
    "poniedzial": 0, "pon": 0, "wtor": 1, "wt": 1, "srod": 2, "sr": 2, "czwart": 3, "czw": 3,
    "piat": 4, "pt": 4, "sobot": 5, "sob": 5, "niedziel": 6, "niedz": 6, "nd": 6,
}


# ---------------------------------------------------------------- liczby i opakowania

def num(x) -> float | None:
    if x is None:
        return None
    if isinstance(x, (int, float)):
        return float(x) if x > 0 else None
    m = re.search(r"\d+(?:[.,]\d+)?", str(x))
    if not m:
        return None
    v = float(m.group(0).replace(",", "."))
    return v if v > 0 else None


def parse_package(text: str | None) -> tuple[float, str] | None:
    """'500 g' -> (500,'g'); '1,5 l' -> (1500,'ml'); '4 x 100 g' -> (400,'g'); '10 szt.' -> (10,'szt')."""
    if not text:
        return None
    t = norm(text)
    m = re.search(r"(\d+)\s*x\s*(\d+(?:[.,]\d+)?)\s*(kg|g|dag|ml|l|cl)(?![a-z])", t)
    if m:
        mult = float(m.group(1))
        q, u = _unit(float(m.group(2).replace(",", ".")), m.group(3))
        return mult * q, u
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(kg|g|dag|ml|l|cl)(?![a-z])", t)
    if m:
        return _unit(float(m.group(1).replace(",", ".")), m.group(2))
    m = re.search(r"(\d+)\s*(szt|sztuk|sztuki|jaj|jajek|plastr|kawalk)", t)
    if m:
        return float(m.group(1)), "szt"
    if re.fullmatch(r"(1\s*)?kg|na wage|luz", t):
        return 1000.0, "g"
    return None


def _unit(q: float, u: str) -> tuple[float, str]:
    return {"kg": (q * 1000, "g"), "g": (q, "g"), "dag": (q * 10, "g"),
            "l": (q * 1000, "ml"), "ml": (q, "ml"), "cl": (q * 10, "ml")}[u]


def parse_unit_price(text: str | None) -> tuple[float, str] | None:
    """'44,40 zł/kg' -> (0.0444, 'g'); '3,20 zł/l' -> (0.0032,'ml'); '1,30 zł/szt' -> (1.3,'szt')."""
    if not text:
        return None
    t = norm(text)
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(?:zl)?\s*(?:/|za)?\s*(?:1\s*)?(kg|l|szt|100\s*g|100\s*ml)\b", t)
    if not m:
        m2 = re.search(r"(1\s*kg|1\s*l|100\s*g|100\s*ml)\s*=?\s*(\d+(?:[.,]\d+)?)", t)
        if not m2:
            return None
        unit, val = m2.group(1).replace(" ", ""), float(m2.group(2).replace(",", "."))
    else:
        val, unit = float(m.group(1).replace(",", ".")), m.group(2).replace(" ", "")
    return {"kg": (val / 1000, "g"), "1kg": (val / 1000, "g"), "l": (val / 1000, "ml"), "1l": (val / 1000, "ml"),
            "100g": (val / 100, "g"), "100ml": (val / 100, "ml"), "szt": (val, "szt")}.get(unit)


# ---------------------------------------------------------------- mechaniki promocji

def mechanic(text: str | None) -> dict:
    """Zwraca {'factor': mnożnik ceny regularnej, 'min_qty': ile sztuk, 'second_for': kwota, 'minus': kwota}."""
    out = {"factor": None, "min_qty": 1, "second_for": None, "minus": None}
    if not text:
        return out
    t = str(text).translate(str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ", "acelnoszzACELNOSZZ")).lower()
    t = re.sub(r"\s+", " ", re.sub(r"[^a-z0-9%,.+\- ]+", " ", t)).strip()
    m = re.search(r"(\d+)\s*\+\s*(\d+)", t)  # 1+1, 2+1, 5+5 gratis
    if m:
        a, b = int(m.group(1)), int(m.group(2))
        if a > 0 and b > 0:
            out.update(factor=a / (a + b), min_qty=a + b)
            return out
    m = re.search(r"(\d+)\s*za\s*(\d+)(?![.,]\d)", t)  # 3 za 2
    if m and "zl" not in t[m.end():m.end() + 4]:
        a, b = int(m.group(1)), int(m.group(2))
        if a > b > 0:
            out.update(factor=b / a, min_qty=a)
            return out
    m = re.search(r"(drug\w*|2\.?\s*szt\w*|trzeci\w*)[^0-9%]*?(\d+)\s*%", t)  # druga sztuka -50%
    if m:
        pct = int(m.group(2)) / 100
        n = 3 if m.group(1).startswith("trzeci") else 2
        out.update(factor=(n - pct) / n, min_qty=n)
        return out
    m = re.search(r"(drug\w*|2\.?\s*szt\w*)[^0-9]*?za\s*(\d+(?:[.,]\d+)?)\s*zl", t)  # drugi za 1 zł
    if m:
        out.update(second_for=float(m.group(2).replace(",", ".")), min_qty=2)
        return out
    m = re.search(r"(\d+)\s*%", t)  # -30%
    if m and int(m.group(1)) < 95:
        out["factor"] = 1 - int(m.group(1)) / 100
        m2 = re.search(r"przy zakupie\s*(\d+)", t)
        if m2:
            out["min_qty"] = int(m2.group(1))
        return out
    m = re.search(r"taniej o\s*(\d+(?:[.,]\d+)?)\s*zl", t)
    if m:
        out["minus"] = float(m.group(1).replace(",", "."))
        return out
    m = re.search(r"przy zakupie\s*(\d+)", t)
    if m:
        out["min_qty"] = int(m.group(1))
    return out


def effective_price(raw: dict) -> tuple[float | None, float | None, bool]:
    """(cena za sztukę/kg przy spełnieniu warunku, cena regularna, czy szacowana)."""
    price, reg = num(raw.get("price")), num(raw.get("regular_price"))
    mech = mechanic(raw.get("mechanic"))
    estimated = False
    if price and reg and mech["factor"] and abs(price - reg) / reg < 0.02:
        price, estimated = round(reg * mech["factor"], 2), True  # model podał cenę regularną zamiast efektywnej
    if price and reg and mech["second_for"] is not None and abs(price - mech["second_for"]) < 0.01 < reg - price:
        price, estimated = (reg + mech["second_for"]) / 2, True  # „drugi za 5 zł”: model wpisał cenę drugiej sztuki
    if price is None and reg:
        if mech["factor"]:
            price = reg * mech["factor"]
        elif mech["second_for"] is not None:
            price = (reg + mech["second_for"]) / 2
        elif mech["minus"]:
            price = reg - mech["minus"]
        estimated = price is not None
    if price is not None and reg is not None and price > reg * 1.02:
        reg = None  # pomylone pola; nie pokazujemy fałszywego rabatu
    return (round(price, 2) if price else None), reg, estimated


def unit_price(raw: dict, price: float, ing: dict) -> float | None:
    """Cena za jednostkę bazową składnika (zł za g / ml / szt)."""
    unit, piece = ing["unit"], ing.get("piece")
    per = norm(raw.get("price_per") or "")
    if per in ("kg", "l"):
        if unit in ("g", "ml"):
            return price / 1000
        if unit == "szt" and piece:
            return price / 1000 * piece
    up = parse_unit_price(raw.get("unit_price_text"))
    pkg = parse_package(raw.get("package"))
    if pkg:
        q, u = pkg
        if u == unit or {u, unit} == {"g", "ml"}:  # śmietana 200 g, jogurt 400 ml: gęstość ~1
            return price / q
        if u == "g" and unit == "szt":
            # "Bułka grahamka 80 g – 0,99 zł/szt": bez wagi sztuki w bazie opakowanie = 1 sztuka
            return price / (q / piece) if piece else price
        if u == "szt" and unit == "g" and piece:
            return price / (q * piece)
    if up and up[1] == unit and not raw.get("mechanic"):
        return up[0]  # cena jednostkowa z gazetki (wiarygodna tylko bez mechaniki wielosztuk)
    if not pkg and per in ("szt", "opak", ""):
        if unit == "szt":
            return price
        if piece:
            return price / piece
    return None


# ---------------------------------------------------------------- daty

def _date(d: int, m: int, y: int | None, ref: dt.date) -> dt.date | None:
    try:
        if y is None:
            y = ref.year
            cand = dt.date(y, m, d)
            if (cand - ref).days > 180:
                cand = dt.date(y - 1, m, d)
            elif (ref - cand).days > 180:
                cand = dt.date(y + 1, m, d)
            return cand
        if y < 100:
            y += 2000
        return dt.date(y, m, d)
    except ValueError:
        return None


def parse_range(text: str | None, ref: dt.date) -> tuple[dt.date | None, dt.date | None]:
    """'od 02.12 do 15.12.2026' / '10.12-13.12' / '11-13.12' / 'czwartek 10.12' -> (od, do)."""
    if not text:
        return None, None
    t = re.sub(r"\s+", " ", str(text).translate(str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ–—", "acelnoszzACELNOSZZ--")).lower())
    t = re.sub(r"(\d)\s*\.\s*(\d)", r"\1.\2", t)
    m = re.search(r"(?<![.\d])(\d{1,2})\s*[-–]\s*(\d{1,2})[.](\d{1,2})(?:[.](\d{2,4}))?", t)  # 11-13.12
    if m:
        y = int(m.group(4)) if m.group(4) else None
        a = _date(int(m.group(1)), int(m.group(3)), y, ref)
        b = _date(int(m.group(2)), int(m.group(3)), y, ref)
        if a and b and a <= b:
            return a, b
    found = re.findall(r"(\d{1,2})[.](\d{1,2})(?:[.](\d{2,4}))?", t)
    dates = []
    for d, mth, y in found:
        x = _date(int(d), int(mth), int(y) if y else None, ref)
        if x:
            dates.append(x)
    if len(dates) >= 2:
        a, b = dates[0], dates[1]
        if a <= b:
            return a, b
    if len(dates) == 1:
        if re.search(r"(^|\s)od(\s|$)", t):
            return dates[0], None
        if re.search(r"(^|\s)do(\s|$)", t):
            return None, dates[0]
        return dates[0], dates[0]
    return None, None


def weekday_range(text: str | None, lf_from: dt.date, lf_to: dt.date) -> tuple[dt.date | None, dt.date | None]:
    """'od czwartku' / 'piątek' / 'weekend' bez dat -> dni w zakresie gazetki."""
    if not text:
        return None, None
    t = norm(text)
    days = []
    for w in t.split():
        for k, v in WEEKDAYS.items():
            if w.startswith(k):
                days.append(v)
                break
    if "weekend" in t:
        days = [5, 6]
    if not days:
        return None, None
    span = [lf_from + dt.timedelta(days=i) for i in range((lf_to - lf_from).days + 1)]
    hits = [d for d in span if d.weekday() in days]
    if not hits:
        return None, None
    if re.search(r"(^|\s)od(\s|$)", t):
        return hits[0], lf_to
    if len(days) >= 2 and re.search(r"[-–]", text or ""):  # 'poniedziałek-sobota'
        lo, hi = min(days), max(days)
        rng = [d for d in span if lo <= d.weekday() <= hi]
        return (rng[0], rng[-1]) if rng else (None, None)
    return hits[0], hits[-1] if len(days) > 1 else hits[0]


def explicit_days(text: str | None, ref: dt.date) -> list[dt.date] | None:
    """'TYLKO W ŚRODĘ 02.12, 09.12' -> [2.12, 9.12]: wyliczone dni zamiast przedziału (bez 'od'/'do'/myślnika)."""
    if not text:
        return None
    t = re.sub(r"\s+", " ", str(text).translate(str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ–—", "acelnoszzACELNOSZZ--")).lower())
    t = re.sub(r"(\d)\s*\.\s*(\d)", r"\1.\2", t)
    if re.search(r"(^|\s)(od|do)(\s|$)|-", t):
        return None
    found = re.findall(r"(\d{1,2})[.](\d{1,2})(?:[.](\d{2,4}))?", t)
    days = sorted({x for d, m, y in found if (x := _date(int(d), int(m), int(y) if y else None, ref))})
    return days if len(days) >= 2 else None


def resolve_dates(day_text: str | None, lf_from: dt.date, lf_to: dt.date) -> tuple[dt.date, dt.date]:
    a, b = parse_range(day_text, lf_from)
    if a is None and b is None:
        a, b = weekday_range(day_text, lf_from, lf_to)
    a = a or lf_from
    b = b or lf_to
    if b < a:
        b = a
    return a, b


# ---------------------------------------------------------------- rekord oferty

def offer_id(store: str, name: str, price, vf: dt.date) -> str:
    h = hashlib.sha1(f"{store}|{norm(name)}|{price}|{vf}".encode()).hexdigest()[:10]
    return f"{store}-{h}"


def ingredient_fields(raw: dict, full: str, price, matcher, ingredients: dict):
    """Składnik oferty i pola od niego zależne: (id, cena za jednostkę składnika, cena bazowa za jednostkę,
    ilość w opakowaniu). Wspólne dla build_offer i tools/dopasuj_oferty.py (dopasowanie na miejscu)."""
    ing_id, _ = matcher.match(full)
    upr = base = None
    if ing_id:
        base = ingredients[ing_id]["pack"]["price"] / ingredients[ing_id]["pack"]["qty"]
    if ing_id and price:
        upr = unit_price(raw, price, ingredients[ing_id])
        if upr is not None and not (0.15 * base <= upr <= 3.0 * base):
            # Cena za kg/szt. zupełnie nie pasuje do składnika: to raczej inny produkt
            # ("Bagietka po zbóju" za 13,99 zł to danie, nie pieczywo) - nie wiążemy go z przepisami.
            ing_id, upr, base = None, None, None
    pack_qty = None
    if ing_id:
        pkg = parse_package(raw.get("package"))
        ing = ingredients[ing_id]
        if pkg and norm(raw.get("price_per") or "") not in ("kg", "l"):
            q, u = pkg
            if u == ing["unit"] or {u, ing["unit"]} == {"g", "ml"}:
                pack_qty = q
            elif u == "g" and ing["unit"] == "szt":
                pack_qty = round(q / ing["piece"], 2) if ing.get("piece") else 1
            elif u == "szt" and ing["unit"] == "g" and ing.get("piece"):
                pack_qty = q * ing["piece"]
    return ing_id, upr, base, pack_qty


def revealed(full: str, ing: dict | None) -> list[str]:
    """Grupy „Nie jem”, które zdradza nazwa oferty, a których nie ma jej składnik (makaron 4-jajeczny → jajka)."""
    text = norm(full)
    return [g for g, rxs in _REVEALS.items()
            if ing and g not in ing.get("contains", []) and any(rx.search(text) for rx in rxs)]


def is_promo(discount, mech: dict, upr, base) -> bool:
    """Czy to w ogóle promocja: gazetka Żabki "spożywcza" pokazuje też zwykłe ceny bez rabatu."""
    return bool(discount or mech["factor"] or mech["second_for"] is not None or mech["minus"]
                or (upr is not None and base and upr < 0.98 * base))


def build_offer(raw: dict, *, store: str, leaflet, page, matcher, ingredients: dict) -> dict | None:
    if raw.get("is_food") is False:
        return None
    name = (raw.get("name") or "").strip()
    if not name:
        return None
    brand = (raw.get("brand") or "").strip() or None
    full = f"{name} {brand}" if brand and norm(brand) not in norm(name) else name
    if is_alcohol(full):
        return None
    price, reg, estimated = effective_price(raw)
    mech = mechanic(raw.get("mechanic"))
    min_qty = max(int(num(raw.get("min_qty")) or 1), mech["min_qty"] or 1)
    days = explicit_days(raw.get("day_text"), leaflet.valid_from)
    if days:
        vf, vt = days[0], days[-1]
    else:
        vf, vt = resolve_dates(raw.get("day_text"), leaflet.valid_from, leaflet.valid_to)
    ing_id, upr, base, pack_qty = ingredient_fields(raw, full, price, matcher, ingredients)
    discount = None
    if price and reg and reg > price:
        discount = round(100 * (1 - price / reg))
    elif mech["factor"] and not price:
        discount = round(100 * (1 - mech["factor"]))
    promo = is_promo(discount, mech, upr, base)
    contains = revealed(full, ingredients.get(ing_id))
    return {
        "id": offer_id(store, full, price, vf),
        "store": store,
        "name": name,
        "brand": brand,
        "package": raw.get("package"),
        "price": price,
        "price_per": raw.get("price_per"),
        "regular_price": reg,
        "estimated": estimated,
        "mechanic": raw.get("mechanic"),
        "factor": mech["factor"],
        "min_qty": min_qty,
        "requires": raw.get("requires"),
        "valid_from": vf.isoformat(),
        "valid_to": vt.isoformat(),
        "days": [d.isoformat() for d in days] if days else None,
        "promo": promo,
        "day_text": raw.get("day_text"),
        "ingredient": ing_id,
        **({"contains": contains} if contains else {}),
        "unit_price": round(upr, 6) if upr else None,
        "pack_qty": pack_qty,
        "discount": discount,
        "leaflet": leaflet.title,
        "url": page.view_url or leaflet.url,
        "page": page.number,
    }
