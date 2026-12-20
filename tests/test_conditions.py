"""Warunki cen Dino odczytane z obrazu strony (pipeline/conditions.py): łączenie z ofertami, limit wywołań modelu
i odczyt bez modelu (OCR, warunki z poprzedniej aktualizacji).
Przykłady z gazetki Dino 50/2026, str. 32: kasza jęczmienna 3,89 zł przy zakupie 3 szt., 1 szt. 4,79 zł."""
import datetime as dt
import json
import pathlib

from pipeline import conditions as C
from pipeline.llm import LLMError
from pipeline.net import Leaflet, Page
from pipeline.offers import build_offer
from pipeline.sources import dino
from pipeline.textnorm import IngredientMatcher

ROOT = pathlib.Path(__file__).resolve().parents[1]
ITEMS = json.loads((ROOT / "app/data/ingredients.json").read_text(encoding="utf-8"))["items"]
M = IngredientMatcher(ITEMS)
ING = {i["id"]: i for i in ITEMS}
TODAY = dt.date(2026, 12, 10)


def raw(name, price):
    return dino.to_raw({"id": 1, "ean": "590", "product": {"id": 2, "name": name, "price": price, "slug": "x"},
                        "isActive": True})


def page(n, *offers, image=True):
    return Page(n, image_url=f"https://api.marketdino.pl/media/p{n}.webp" if image else None, offers=list(offers))


def leaflet(*pages, store="dino"):
    return Leaflet(store=store, id=f"{store}-1", title="Dino: Gazetka 50 / 2026", url="https://marketdino.pl",
                   valid_from=TODAY, valid_to=TODAY + dt.timedelta(days=5), pages=list(pages), direct=True)


def offer(o, p):
    return build_offer(o, store="dino", leaflet=leaflet(p), page=p, matcher=M, ingredients=ING)


def test_labels_number_only_food_with_price():
    p = page(32, raw("Fasola piękny Jaś Kuchnia Smaku 500g", "4.99"), raw("Zabawka klocki Rastar mix", "74.99"),
             raw("Kiełbasa Zwyczajna", "17.99"), raw("Kasza jęczmienna wiejska gruba Kuchnia Smaku 2,5kg", "3.89"))
    assert C.labels(p) == ["Fasola piękny Jaś Kuchnia Smaku 500 g — 4,99 zł",
                           "Kiełbasa Zwyczajna — 17,99 zł/kg",
                           "Kasza jęczmienna wiejska gruba Kuchnia Smaku 2,5 kg — 3,89 zł"]
    assert C.matched(p, M) == 2  # kiełbasa i kasza są składnikami przepisów; sucha fasola (w przepisach jest z puszki) i zabawka nie


def test_multibuy_condition_and_single_price():
    kasza = raw("Kasza jęczmienna wiejska gruba Kuchnia Smaku 2,5kg", "3.89")
    bulka = raw("Bułka tarta Kuchnia Smaku 500g", "2.95")
    p = page(32, kasza, bulka)
    changed = C.apply(p, [{"n": 1, "found": True, "min_qty": 3, "single_price": 4.79, "lowest_30d": 3.95},
                          {"n": 2, "found": True, "min_qty": "3 szt.", "single_price": "3,89 zł", "lowest_30d": None}])
    assert changed == 2
    assert (kasza["min_qty"], kasza["mechanic"], kasza["regular_price"], kasza["price"]) == (3, "przy zakupie 3 szt.", 4.79, 3.89)
    assert (bulka["min_qty"], bulka["regular_price"]) == (3, 3.89)
    o = offer(kasza, p)
    assert o["ingredient"] == "kasza_jeczmienna" and o["promo"]
    assert (o["price"], o["min_qty"], o["regular_price"], o["discount"]) == (3.89, 3, 4.79, 19)


def test_one_plus_one_where_price_is_per_piece_in_the_pair():
    # "1+1 GRATIS", w danych 4,19 zł, na obrazie: 1 szt. 8,39 zł, przy zakupie 2 szt. 4,19 zł za sztukę
    dzem = raw("Produkt owocowy truskawkowy 100% 320g", "4.19")
    p = page(27, dzem)
    C.apply(p, [{"n": 1, "found": True, "min_qty": 2, "single_price": 8.39, "lowest_30d": 8.39, "other": "1+1 GRATIS"}])
    assert (dzem["min_qty"], dzem["mechanic"], dzem["regular_price"]) == (2, "przy zakupie 2 szt.", 8.39)
    assert offer(dzem, p)["discount"] == 50


def test_lowest_30_day_price_when_no_single_price():
    tw = raw("Twaróg sernikowy President 1kg", "8.49")
    jaja = raw("Jaja świeże M 30szt", "17.99")
    p = page(1, tw, jaja)
    C.apply(p, [{"n": 1, "found": True, "min_qty": 1, "single_price": None, "lowest_30d": 12.99},
                {"n": 2, "found": True, "min_qty": 1, "single_price": None, "lowest_30d": 17.49}])
    assert (tw["min_qty"], tw["mechanic"], tw["regular_price"]) == (1, None, 12.99)
    assert jaja["regular_price"] is None  # niższa niż cena z gazetki: to nie rabat


def test_price_before_discount_goes_before_the_30_day_lowest():
    # Dino 51/2026 str. 64: "Cena przed obniżką: 3,85 zł", "Najniższa cena z 30 dni przed obniżką: 3,45 zł"
    smietana = raw("Śmietana 18% Krasula 400g", "3.39")
    konfitura = raw("Konfitura brzoskwiniowa Konshurt 280g", "6.75")
    p = page(64, smietana, konfitura)
    C.apply(p, [{"n": 1, "found": True, "min_qty": 1, "before_price": 3.85, "lowest_30d": 3.45},
                {"n": 2, "found": True, "min_qty": 1, "lowest_30d": 6.79}])
    assert smietana["regular_price"] == 3.85 and offer(smietana, p)["discount"] == 12
    assert konfitura["regular_price"] is None  # 6,79 zł sprzed miesiąca to nie promocja (−1%)


def test_doubtful_answers_change_nothing():
    names = ["Twaróg półtłusty 250g", "Mleko 2% 1l", "Ser Gouda plastry 150g", "Masło extra 200g", "Śmietana 18% 400g",
             "Jogurt naturalny 400g"]
    offers = [raw(n, "4.00") for n in names]
    p = page(5, *offers)
    before = json.dumps(offers)
    changed = C.apply(p, [
        {"n": 1, "found": False, "min_qty": 3, "single_price": 5.0},     # model nie znalazł produktu
        {"n": 2, "found": True, "min_qty": 50},                          # 50 sztuk to pomyłka odczytu
        {"n": 3, "found": True, "min_qty": 2, "single_price": 40.0},     # cena 1 szt. 10 razy wyższa: inny produkt
        {"n": 4, "found": True, "min_qty": 3, "single_price": 4.0},      # "przy zakupie 3" z tą samą ceną 1 szt.
        None,                                                            # brak odpowiedzi
    ])                                                                   # i brak szóstej odpowiedzi
    assert changed == 0 and json.dumps(offers) == before


def test_condition_pages_need_image_and_recipe_product():
    lf = leaflet(page(1, raw("Kasza jęczmienna 400g", "2.49")),
                 page(2, raw("Zabawka klocki Rastar mix", "74.99"), raw("Bułka tarta Kuchnia Smaku 500g", "2.95")),
                 page(3, raw("Kasza jęczmienna 400g", "2.49"), image=False),
                 page(4))
    assert [p.number for p in C.condition_pages(lf, M)] == [1]


class FakeLLM:
    def __init__(self, cached=(), broken=(), offline=False):
        self.cached, self.broken, self.offline, self.asked = set(cached), set(broken), offline, []

    def has_conditions(self, jpeg, store, products):
        return jpeg in self.cached

    def read_conditions(self, jpeg, store, products):
        if jpeg not in self.cached:
            if self.offline:
                raise LLMError("tryb tylko z pamięci")
            self.asked.append(jpeg)
            if jpeg in self.broken:
                raise LLMError("żaden model nie odpowiedział")
        return [{"n": i, "found": True, "min_qty": 3, "single_price": None} for i in range(1, len(products) + 1)]


def cond_leaflets():
    one = page(1, raw("Kasza jęczmienna 400g", "2.49"))
    two = page(2, raw("Mleko 2% 1l", "2.99"), raw("Masło extra 200g", "5.99"))
    three = page(3, raw("Ser Gouda plastry 150g", "3.99"), raw("Twaróg półtłusty 250g", "3.49"), raw("Jaja świeże M 10szt", "8.99"))
    netto = leaflet(page(9, raw("Kasza jęczmienna 400g", "2.49")), store="netto")
    return [leaflet(one, two, three), netto], (one, two, three)


def run(llm, max_calls):
    lfs, pages = cond_leaflets()
    st = C.read_all(lfs, {"dino": {"conditions_max_calls": max_calls}, "netto": {}}, M, llm,
                    lambda p: f"img{p.number}", {"dino": "Dino"}, workers=2, log=lambda *a: None)
    return st, pages


def test_read_all_reads_pages_with_most_recipe_products_first_within_the_limit():
    llm = FakeLLM(cached={"img1"})
    st, (one, two, three) = run(llm, 1)
    assert llm.asked == ["img3"]  # strona z trzema produktami przed stroną z dwoma; strona 1 z pamięci, bez wywołania
    assert st == {"dino": {"pages": 3, "read": 2, "ocr": 0, "known": 0, "changed": 4, "errors": 0, "left": 1}}
    assert one.offers[0]["min_qty"] == 3 and all(o["min_qty"] == 3 for o in three.offers)
    assert all(o["min_qty"] == 1 for o in two.offers)  # odłożona na następną aktualizację


def test_read_all_keeps_offers_when_the_model_fails_and_skips_other_stores():
    llm = FakeLLM(broken={"img3"})
    st, (one, two, three) = run(llm, 40)
    assert sorted(llm.asked) == ["img1", "img2", "img3"]  # Netto bez "conditions_max_calls": bez odczytu
    assert st["dino"]["errors"] == 1 and st["dino"]["read"] == 2 and "netto" not in st
    assert all(o["min_qty"] == 1 and o["mechanic"] is None for o in three.offers)


def test_read_all_offline_uses_only_saved_answers(monkeypatch):
    monkeypatch.setattr(C.ocr, "available", lambda: False)
    llm = FakeLLM(cached={"img2"}, offline=True)
    st, (one, two, three) = run(llm, 40)
    assert llm.asked == [] and st["dino"]["read"] == 1 and st["dino"]["left"] == 2
    assert all(o["min_qty"] == 3 for o in two.offers) and one.offers[0]["min_qty"] == 1


def by_ocr(monkeypatch, answers, *, broken=()):
    """Serwer GitHuba: bez modelu, za to z OCR. answers: obraz -> odpowiedzi; zwraca listę obrazów, które OCR czytał."""
    seen = []

    def recognize(jpeg):
        seen.append(jpeg)
        if jpeg in broken:
            raise RuntimeError("uszkodzony obraz")
        return jpeg
    monkeypatch.setattr(C.ocr, "available", lambda: True)
    monkeypatch.setattr(C.ocr, "recognize", recognize)
    monkeypatch.setattr(C.ocr, "read", lambda offers, rows, on_page: answers.get(rows, [None] * len(offers)))
    return seen


def test_without_model_ocr_reads_only_pages_with_new_products(monkeypatch):
    three = {"found": True, "min_qty": 3, "single_price": None}
    seen = by_ocr(monkeypatch, {"img2": [three, None]}, broken={"img3"})
    lfs, (one, two, p3) = cond_leaflets()
    loaded = []
    st = C.read_all(lfs, {"dino": {"conditions_max_calls": 40}}, M, FakeLLM(offline=True),
                    lambda p: loaded.append(p.number) or f"img{p.number}", {"dino": "Dino"},
                    is_known=lambda lf, p: p is one, log=lambda *a: None)
    assert seen == ["img3", "img2"] and loaded == [3, 2]  # strony 1 nawet nie pobieramy
    assert st == {"dino": {"pages": 3, "read": 0, "ocr": 1, "known": 1, "changed": 1, "errors": 1, "left": 0}}
    mleko, maslo = two.offers
    assert (mleko["min_qty"], mleko["conditions_from"]) == (3, "ocr")
    assert (maslo["min_qty"], maslo["conditions_from"]) == (1, "unsure")  # czeka na odczyt modelem
    assert {o["conditions_from"] for o in one.offers} == {"unsure"}  # strona znana: czego brak w pliku, nadal czeka
    assert all("conditions_from" not in o for o in p3.offers)


def test_the_model_goes_before_ocr(monkeypatch):
    seen = by_ocr(monkeypatch, {})
    st, (one, *_) = run(FakeLLM(), 40)  # laptop: model działa, więc OCR nie jest potrzebny, nawet gdy jest zainstalowany
    assert seen == [] and st["dino"]["read"] == 3 and one.offers[0]["conditions_from"] == "model"


def test_offers_not_read_by_the_model_keep_earlier_conditions_or_wait():
    kasza, pizza = raw("Kasza jęczmienna 400g", "2.49"), raw("Pizza Bacon 400g", "9.99")
    p = page(1, kasza, pizza)
    now, other = offer(kasza, p), offer(pizza, p)
    assert now["ingredient"] and not other["ingredient"]
    C.apply(p, [{"found": True, "min_qty": 3, "single_price": 3.19}])
    before = offer(kasza, p)  # ta sama oferta z poprzedniej aktualizacji, z warunkiem
    assert before["id"] == now["id"] and before["min_qty"] == 3
    assert C.without_model(now, {before["id"]: before}) == before
    assert C.without_model(now, {}) is None            # nowy produkt do przepisów: "2,49 zł" bez warunku by kłamało
    assert C.without_model(now, {}, "ocr") == now
    assert C.without_model(other, {}) == other         # poza przepisami, strony nikt nie czytał: sama cena, jak dotąd
    assert C.without_model(other, {}, "unsure") is None  # OCR widziało stronę i nie wie, czy to cena za 1 sztukę
    assert C.without_model(now, {before["id"]: before}, "unsure") == before
    by_ocr = {**now, "min_qty": 2, "mechanic": "przy zakupie 2 szt."}
    assert C.without_model(by_ocr, {before["id"]: before}, "ocr") == before  # odczyt modelu z laptopa zostaje
    assert C.without_model(by_ocr, {now["id"]: now}, "ocr") == by_ocr  # strony nie odczytał wtedy nikt: sama cena
