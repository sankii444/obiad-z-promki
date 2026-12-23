"""Warunki promocji odczytane z obrazu strony dla źródeł, które podają oferty wprost, ale bez warunków (Dino).

Dane Dino mają przy produkcie tylko nazwę i dużą cenę z gazetki. Napis "PRZY ZAKUPIE 3 SZTUK", cena przy
zakupie 1 sztuki i najniższa cena z 30 dni są wyłącznie na obrazie strony, więc odczytuje je model - tylko na
stronach z produktami do przepisów. Cena z danych sklepu zostaje; z obrazu bierzemy to, czego dane nie mają.
Na GitHubie modelu nie ma: tam nowe produkty czyta OCR (pipeline/ocr.py), a resztę warunków bierzemy z poprzedniego pliku.
"""
from __future__ import annotations

import concurrent.futures as cf
import re

from . import ocr
from .offers import num

FROM_IMAGE = ("min_qty", "mechanic", "regular_price", "discount", "promo")  # pola gotowej oferty, które zmienia apply
MAX_QTY = 12  # więcej sztuk "przy zakupie" w gazetce spożywczej nie bywa: większa liczba to pomyłka odczytu
MAX_REG = 3.0  # cena regularna ponad 3 razy wyższa od promocyjnej to raczej cena innego produktu z tej strony
MIN_OMNIBUS = 1.05  # najniższa cena z 30 dni jako cena regularna dopiero od 5% różnicy


def condition_pages(lf, matcher) -> list:
    """Strony z obrazem i co najmniej jednym produktem spożywczym pasującym do składnika."""
    return [p for p in lf.pages if p.image_url and matched(p, matcher)]


def matched(page, matcher) -> int:
    """Ile produktów strony pasuje do składników przepisów."""
    return sum(1 for o in food(page) if matcher.match(o["name"])[0])


def food(page) -> list[dict]:
    """Oferty spożywcze z ceną - o te pytamy model (kolejność = numeracja w pytaniu)."""
    return [o for o in page.offers or [] if o.get("is_food") is not False and num(o.get("price"))]


def labels(page) -> list[str]:
    """'Kasza jęczmienna wiejska gruba Kuchnia Smaku 2,5 kg — 3,89 zł' dla każdej oferty z food(page)."""
    out = []
    for o in food(page):
        price = f"{num(o['price']):.2f}".replace(".", ",") + (" zł/kg" if o.get("price_per") == "kg" else " zł")
        out.append(f"{o['name']}{' ' + o['package'] if o.get('package') else ''} — {price}")
    return out


def _qty(v) -> int:
    m = re.search(r"\d+", str(v or ""))
    n = int(m.group()) if m else 1
    return n if 1 <= n <= MAX_QTY else 1


def apply(page, answers: list) -> int:
    """Dopisuje warunki z odpowiedzi modelu (answers[i] dotyczy food(page)[i]); zwraca liczbę zmienionych ofert.

    - "przy zakupie N sztuk" (też "1+1 gratis", gdy cena z gazetki to cena sztuki w zestawie): min_qty N i mechanika
      "przy zakupie N szt."; cena z gazetki to już cena za sztukę przy tym warunku, więc bez przeliczania,
    - cena regularna: cena przy zakupie 1 sztuki, inaczej cena przed obniżką (jak u Biedronki i Lidla), a dopiero
      gdy nie ma żadnej z nich - najniższa cena z 30 dni przed obniżką, o ile jest co najmniej 5% wyższa
      ("−1%" od ceny sprzed miesiąca to nie promocja).
    Innych warunków nie przenosimy: cena z gazetki dotyczy wtedy jednej sztuki, więc kwota przy kasie się zgadza,
    najwyżej nie policzymy gratisu. Daty zostają z gazetki.
    """
    changed = 0
    for o, a in zip(food(page), answers or []):
        if not isinstance(a, dict) or a.get("found") is False:
            continue
        price = num(o["price"])
        before = (o.get("min_qty"), o.get("mechanic"), o.get("regular_price"))
        single, prev, low = (num(a.get(k)) for k in ("single_price", "before_price", "lowest_30d"))
        single, prev, low = (x if x and price * 1.005 < x <= price * MAX_REG else None for x in (single, prev, low))
        if low and low < price * MIN_OMNIBUS:
            low = None
        n = _qty(a.get("min_qty"))
        # "przy zakupie 3 szt." z ceną 1 sztuki równą cenie z gazetki przeczy sam sobie: bez warunku
        if n > 1 and (single or num(a.get("single_price")) is None):
            o["min_qty"], o["mechanic"] = n, f"przy zakupie {n} szt."
        reg = single or prev or low
        if reg and not o.get("regular_price"):
            o["regular_price"] = reg
        if (o.get("min_qty"), o.get("mechanic"), o.get("regular_price")) != before:
            changed += 1
    return changed


def without_model(offer: dict, known: dict, source: str | None = None) -> dict | None:
    """Oferta ze strony, której warunków tym razem nie odczytał model (nie ma go, błąd, limit wywołań).

    Warunki tej samej oferty z poprzedniej aktualizacji (known: id -> oferta; id to sklep, nazwa, cena i początek
    ważności) zostają, chyba że nie było żadnych, a teraz odczytało je OCR (source "ocr"). Nowa oferta wchodzi z tym,
    co odczytało OCR, a gdy nie było ono pewne ("unsure"), czeka na następną aktualizację (None): "4,49 zł" bez dopisku
    "przy zakupie 2 szt." to kwota, której przy kasie nie będzie. Z tego samego powodu czekają produkty do przepisów ze
    strony, której nikt nie czytał (source None); reszta takich stron zostaje z samą ceną, jak strony bez produktów do
    przepisów, których nigdy nie czytamy.
    """
    old = known.get(offer["id"])
    if old and (source != "ocr" or old["mechanic"] or old["regular_price"]):
        return {**offer, **{k: old[k] for k in FROM_IMAGE}}
    return offer if source == "ocr" or (source is None and not offer["ingredient"]) else None


def read_all(leaflets, stores_cfg: dict, matcher, llm, load_jpeg, store_names: dict, *, workers: int = 3,
             load_original=None, is_known=lambda leaflet, page: False, ocr_first: bool = False, log=print) -> dict:
    """Czyta warunki stron sklepów z "conditions_max_calls" > 0 w config.json (Dino) i dopisuje je do ofert stron.

    Najpierw strony z największą liczbą produktów do przepisów. Strony odczytane wcześniej biorą odpowiedź
    z pamięci; nowych wywołań modelu jest najwyżej conditions_max_calls na uruchomienie, a resztę stron
    odczyta następna aktualizacja. Bez modelu (llm.offline), a na serwerze GitHuba także z modelem (ocr_first), zastępuje
    go OCR, o ile jest zainstalowane, i tylko na stronach z produktami, których nie było w poprzednim pliku (is_known). Czyta oryginał obrazu (load_original), bo
    po zmniejszeniu i kompresji dla modelu gubi drobny druk (20.12.2026: 7 ze 113 produktów bez odpowiedzi zamiast 2).
    Oferty z odczytanych stron dostają w danych "conditions_from": "model", "ocr" albo "unsure" (OCR nie było pewne);
    wszystkie poza "model" przechodzą potem przez without_model.
    Zwraca {sklep: {"pages", "read", "ocr", "known", "changed", "errors", "left"}}.
    """
    stats = {}
    use_ocr = (llm.offline or ocr_first) and ocr.available()
    for store in sorted({lf.store for lf in leaflets if lf.direct}):
        budget = int((stores_cfg.get(store) or {}).get("conditions_max_calls") or 0)
        if budget <= 0:
            continue
        name = store_names.get(store, store)
        pages = [(lf, p) for lf in leaflets if lf.store == store and lf.direct for p in condition_pages(lf, matcher)]
        pages.sort(key=lambda item: -matched(item[1], matcher))
        st = stats[store] = {"pages": len(pages), "read": 0, "ocr": 0, "known": 0, "changed": 0, "errors": 0, "left": 0}
        jobs = []
        for lf, p in pages:
            if use_ocr and is_known(lf, p):
                st["known"] += 1
                continue
            try:
                image = load_original(p) if use_ocr else load_jpeg(p)
            except Exception as e:  # noqa: BLE001 - brak obrazu strony to brak warunków, nie błąd całej aktualizacji
                st["errors"] += 1
                log(f"  {name} str. {p.number}: nie udało się pobrać obrazu ({e})")
                continue
            labs = labels(p)
            if use_ocr:
                try:
                    answers = ocr.read(food(p), ocr.recognize(image), p.offers)
                except Exception as e:  # noqa: BLE001 - jak przy modelu: strona zostaje bez warunków
                    st["errors"] += 1
                    log(f"  {name} str. {p.number}: OCR nie odczytał strony ({type(e).__name__}: {e})")
                    continue
                st["ocr"] += 1
                st["changed"] += apply(p, answers)
                for o, a in zip(food(p), answers):
                    o["conditions_from"] = "ocr" if a else "unsure"
            elif llm.has_conditions(image, name, labs):
                jobs.append((p, image, labs))
            elif budget > 0 and not llm.offline:
                budget -= 1
                jobs.append((p, image, labs))
            else:
                st["left"] += 1
        with cf.ThreadPoolExecutor(max_workers=max(1, workers)) as ex:
            futs = {ex.submit(llm.read_conditions, jpeg, name, labs): p for p, jpeg, labs in jobs}
            for fut in cf.as_completed(futs):
                p = futs[fut]
                try:
                    answers = fut.result()
                except Exception as e:  # noqa: BLE001 - zwykle LLMError; strona zostaje bez warunków
                    st["errors"] += 1
                    log(f"  {name} str. {p.number}: warunków nie odczytano ({e})")
                    continue
                st["read"] += 1
                st["changed"] += apply(p, answers)
                for o in p.offers:
                    o["conditions_from"] = "model"
    return stats
