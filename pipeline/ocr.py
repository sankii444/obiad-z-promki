"""Warunki cen z obrazu strony odczytane zwykłym rozpoznawaniem znaków (RapidOCR), gdy nie ma modelu.

Używa tego zapasowa aktualizacja na GitHubie (tools/github_update.py), żeby nowe produkty Dino nie musiały czekać na
laptop. Bibliotekę rapidocr-onnxruntime instaluje tylko zadanie GitHuba; bez niej available() zwraca False.

OCR nie wie, który napis należy do którego zdjęcia, a nazwy na stronie różnią się od nazw w danych sklepu. Dlatego
produkt rozpoznajemy po liczbach: cena i cena za kg (l) z danych sklepu muszą zgadzać się z wydrukowanymi. Liczbę sztuk
gazetka podaje dwa razy: w czerwonej zakładce nad ceną ("PRZY ZAKUPIE 2 SZTUK") i w opisie ("2 szt. - 4,49 zł
(7,48 zł/kg)"). Gdy napisy sobie przeczą albo ceny nie widać, odpowiedzi nie ma (None) i produkt czeka na model.
"""
from __future__ import annotations

import importlib.util
import io
import re
from dataclasses import dataclass

from .offers import num, parse_package
from .textnorm import norm

MONEY = r"(\d{1,3}),(\d\d)z"
SET = re.compile(r"(?<!\d)(\d{1,2})(?:szt|opak|but)\D{0,3}" + MONEY)  # "2 szt. - 4,49 zł"
PIECES = re.compile(r"(?<!\d)(\d{1,2})(?:szt|opak|but)")
OLD = re.compile(r"przedobnizk\D{0,4}" + MONEY)  # "Cena przed obniżką: 5,99 zł"


def available() -> bool:
    return importlib.util.find_spec("rapidocr_onnxruntime") is not None


_engine = None


def recognize(image: bytes) -> list[tuple]:
    """Napisy ze strony: [(4 rogi ramki, tekst)]. Najlepiej z oryginału: JPEG dla modelu gubi drobny druk."""
    global _engine
    import numpy as np
    from PIL import Image
    from rapidocr_onnxruntime import RapidOCR
    if _engine is None:
        _engine = RapidOCR()
    found, _ = _engine(np.asarray(Image.open(io.BytesIO(image)).convert("RGB"))[:, :, ::-1])
    return [(box, text) for box, text, *_ in found or []]


def squeeze(text: str) -> str:
    """'2 szt.-4,49z+（7,48zt/kg)' -> '2szt4,49zt7,48ztkg': OCR gubi spacje i polskie znaki, więc szukamy bez nich.
    Zakres ("26,53-41,46 zł/kg") dostaje x w miejsce kreski, żeby liczby się nie skleiły."""
    text = re.sub(r"(?<=\d)\s?[-–]\s?(?=\d)", "x", text.replace("，", ",").replace("（", " ").replace("+", "t"))
    return norm(text).replace(" ", "")


def money(m: re.Match, at: int) -> float:
    return round(int(m[at]) + int(m[at + 1]) / 100, 2)


@dataclass
class Line:
    x0: float
    y0: float
    x1: float
    y1: float
    t: str
    raw: str

    @property
    def h(self) -> float:
        return self.y1 - self.y0


@dataclass
class Set:
    """Zestaw z opisu: "Cena przy zakupie 1 szt. - 6,09 zł / Cena za szt. przy zakupie 2 szt. - 4,49 zł (7,48 zł/kg)"."""
    n: int | None         # None = liczba bez słów "przy zakupie" w pobliżu, więc niepewna
    price: float
    unit: tuple | None    # cena za kg albo l: (od, do)
    single: float | None  # cena przy zakupie 1 sztuki
    line: Line


@dataclass
class Tag:
    """Duża cena przy zdjęciu: n = liczba sztuk z zakładki (1 = bez zakładki, None = zakładka nieczytelna)."""
    price: float
    n: int | None
    percent: int | None   # "-33%" nad ceną
    line: Line


class PageText:
    def __init__(self, rows):
        lines = []
        for box, text, *_ in rows:
            xs, ys = [p[0] for p in box], [p[1] for p in box]
            lines.append(Line(min(xs), min(ys), max(xs), max(ys), squeeze(text), text))
        heights = sorted(ln.h for ln in lines)
        self.typical = heights[len(heights) // 2] if heights else 1
        self.lines = self._join(lines)
        self.sets = [s for ln in self.lines for s in self._sets(ln)]
        self.tags = [self._tag(ln) for ln in self.lines if ln.h >= 2.2 * self.typical and re.fullmatch(r"\d{3,5}", ln.t)]
        self.old = [o for ln in self.lines for o in self._old(ln)]  # (cena, czy z 30 dni, linia)
        self.unread = sum(map(self._announces_set, self.lines)) > len(self.sets)  # jest zestaw, którego liczb nie widać

    def _join(self, lines):
        """Kawałki jednej linii druku ("1 szt. -" i "6,09 zł (10,15 zł/kg)") sklejone od lewej do prawej; duże ceny osobno."""
        out = []
        for ln in sorted(lines, key=lambda r: r.x0):
            for o in out:
                lo, hi = sorted((ln.h, o.h))
                if (hi < 1.8 * lo and hi < 2.2 * self.typical and -hi < ln.x0 - o.x1 < hi
                        and min(ln.y1, o.y1) - max(ln.y0, o.y0) > 0.5 * lo):
                    o.y0, o.x1, o.y1 = min(o.y0, ln.y0), max(o.x1, ln.x1), max(o.y1, ln.y1)
                    o.t, o.raw = o.t + ln.t, o.raw + ln.raw
                    break
            else:
                out.append(ln)
        return sorted(out, key=lambda r: r.y0)

    def column(self, ln: Line, up: bool = False, steps: int = 6) -> list[Line]:
        """Kolejne linie tego samego akapitu pod (albo nad) ln: wyrównane do lewej lub do prawej, bez przerw."""
        out, cur = [], ln
        for _ in range(steps):
            near_by = [o for o in self.lines if 0.4 * self.typical < (cur.y0 - o.y0 if up else o.y0 - cur.y0) < 2 * self.typical
                       and o.h < 2 * self.typical and min(abs(o.x0 - cur.x0), abs(o.x1 - cur.x1)) < 1.3 * min(o.h, cur.h)]
            if not near_by:
                break
            cur = min(near_by, key=lambda o: abs(o.y0 - cur.y0))
            out.append(cur)
        return out

    def _sets(self, ln: Line):
        for m in SET.finditer(ln.t):
            if int(m[1]) < 2:
                continue
            unit = re.search(r"(?:(\d{1,3}),(\d\d)x)?" + MONEY, ln.t[m.end():])
            unit = unit and (money(unit, 1) if unit[1] else money(unit, 3), money(unit, 3))
            above = self.column(ln, up=True, steps=4)  # w wąskiej kolumnie: przy zakupie / Cena za szt. / (zł/kg) / 1 szt.
            one = next((money(k, 2) for o in above for k in SET.finditer(o.t) if int(k[1]) == 1), None)
            sure = "zakup" in ln.t[:m.start()] or any("zakup" in o.t for o in above[:1])
            yield Set(int(m[1]) if sure else None, money(m, 2), unit, one, ln)

    def unit_alone(self, unit: float | None) -> list[Line]:
        """Linie z samą ceną za kg (l), bez słów o zestawie w pobliżu: tak wygląda opis produktu bez warunku."""
        out = []
        for ln in self.lines:
            found = list(re.finditer(MONEY, ln.t))
            if len(found) == 1 and near(money(found[0], 1), unit) and not PIECES.search(ln.t) and "obnizk" not in ln.t:
                if not any("zakup" in o.t or SET.search(o.t) for o in self.column(ln, up=True, steps=2)):
                    out.append(ln)
        return out

    def _announces_set(self, ln: Line) -> bool:
        """"Cena za szt. przy zakupie" - w jednej linii albo w dwóch."""
        if ln.h > 1.5 * self.typical or "przyzakup" not in ln.t:
            return False
        above = self.column(ln, up=True, steps=1) if ln.t.startswith("przyzakup") else []
        return bool(re.search(r"za(szt|opak|but)\w*?przyzakup", "".join(o.t for o in above) + ln.t))

    def _tag(self, ln: Line) -> Tag:
        above = [o for o in self.lines if 0 < ln.y0 - o.y0 < ln.h and o.y1 < ln.y0 + 0.3 * ln.h and o.x0 < ln.x1 and o.x1 > ln.x0
                 and not re.search(MONEY, o.t)]
        n = next((int(k[1]) for o in above for k in [PIECES.search(o.t)] if k), None)
        percent = next((int(k[1]) for o in above for k in [re.fullmatch(r"\W{0,2}(\d\d)\s?%", o.raw.strip())] if k), None)
        tab = any("zakup" in o.t for o in above)
        return Tag(int(ln.t) / 100, n if tab else None if n else 1, percent, ln)

    def _old(self, ln: Line):
        before = "".join(o.t for o in reversed(self.column(ln, up=True, steps=1)))
        text = before + ln.t
        for m in OLD.finditer(text):
            if m.end() > len(before):
                yield money(m, 1), "30dni" in text[max(0, m.start() - 12):m.start()], ln


def near(a, b, tol: float = 0.011) -> bool:
    """Czy liczby są równe z dokładnością do zaokrągleń w druku; a może być zakresem (od, do)."""
    if a is None or b is None:
        return False
    low, high = a if isinstance(a, tuple) else (a, a)
    return low - tol <= b <= high + tol


def unit_price(offer: dict) -> float | None:
    """Cena za kg albo l, jaką gazetka drukuje przy produkcie."""
    if offer.get("price_per") == "kg":
        return num(offer["price"])
    size = parse_package(offer.get("package"))
    return num(offer["price"]) / size[0] * 1000 if size and size[1] in ("g", "ml") else None


def quantity(offer: dict, on_page: list[dict], pg: PageText) -> tuple[int | None, Set | None]:
    """Liczba sztuk, od której obowiązuje cena oferty, i zestaw z opisu; (None, None), gdy nie wynika to na pewno."""
    price, unit = num(offer["price"]), unit_price(offer)
    tags = {t.n for t in pg.tags if near(t.price, price, 0.001)}
    sets = [s for s in pg.sets if near(s.price, price, 0.001)]
    tabs = tags - {1} - {s.n for s in sets}  # zakładka z warunkiem, którego nie ma w żadnym opisie
    if tabs - {None} and sets:
        return None, None
    mine = [s for s in sets if near(s.unit, unit)]
    if not mine:
        # Cena za kg nie pomogła (nie ma jej, OCR ją pomylił). Gdy taką samą cenę ma na stronie jeszcze inny produkt,
        # zestaw jest "mój" tylko wtedy, gdy nie da się tego sprawdzić: to zwykle warianty jednego produktu.
        others = [unit_price(o) for o in on_page if o is not offer and near(num(o.get("price")), price, 0.001)]
        mine = [s for s in sets if not others or not (s.unit and unit or any(near(s.unit, u) for u in others))]
        if mine and 1 in tags:
            return None, None
    if mine:
        n = mine[0].n
        ok = n and all(s.n == n for s in mine) and (not tags or n in tags or None in tags)
        return (n, next((s for s in mine if s.single), mine[0])) if ok else (None, None)
    if tabs:
        return (tags.pop(), None) if len(tags) == 1 and not sets else (None, None)
    return (1, None) if (1 in tags or pg.unit_alone(unit)) and not pg.unread else (None, None)


def read(offers: list[dict], rows, on_page: list[dict] | None = None) -> list[dict | None]:
    """Warunki cen ofert w formacie odpowiedzi modelu (conditions.apply); None = nie wiadomo.

    on_page: wszystkie oferty tej strony, także niespożywcze - masło i papier do pieczenia mogą kosztować tyle samo.
    """
    pg = PageText(rows)
    out = []
    for o in offers:
        n, found = quantity(o, on_page or offers, pg)
        prev, low = old_prices(o, found, pg) if n else (None, None)
        out.append({"found": True, "min_qty": n, "single_price": found.single if found else None, "before_price": prev,
                    "lowest_30d": low} if n else None)
    return out


def old_prices(offer: dict, found: Set | None, pg: PageText) -> tuple[float | None, float | None]:
    """(cena przed obniżką, najniższa z 30 dni): z akapitu produktu albo po "-33%" nad ceną."""
    price, unit = num(offer["price"]), unit_price(offer)
    if found:
        anchors = [found.line]
    elif offer.get("price_per") == "kg":  # na wagę: akapit zaczyna się od "1 kg" pod dużą ceną albo obok niej
        anchors = [ln for t in pg.tags if near(t.price, price, 0.001) for ln in pg.lines
                   if ln.t.startswith("1kg") and t.line.y0 < ln.y0 < t.line.y1 + 7 * pg.typical
                   and ln.x0 < t.line.x1 + 2 * pg.typical and ln.x1 > t.line.x0 - 2 * pg.typical]
    else:
        anchors = pg.unit_alone(unit)
    answers = set()
    for ln in anchors:
        below = pg.column(ln)
        got = {low: x for x, low, at in reversed(pg.old) if any(at is o for o in below)}
        if got:
            answers.add((got.get(False), got.get(True)))
    if answers:  # dwa różne akapity przy tej samej cenie: nie wiadomo, który jest tego produktu
        return answers.pop() if len(answers) == 1 else (None, None)
    percents = {t.percent for t in pg.tags if near(t.price, price, 0.001) and t.percent}
    if len(percents) == 1:
        pct = percents.pop()
        fits = {x for x, low, _ in pg.old if x > price and abs(100 * (1 - price / x) - pct) < 1}
        if len(fits) == 1:
            return fits.pop(), None
    return None, None
