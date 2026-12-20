"""Warunki cen Dino bez modelu (pipeline/ocr.py): dopasowanie po liczbach na napisach z prawdziwych stron gazetki 51/2026.

tests/dino_ocr.json: strona -> [x0, y0, x1, y1, tekst] dokładnie tak, jak odczytał je RapidOCR na serwerze GitHuba.
Oczekiwane wartości są spisane z obrazów stron.
"""
import json
import pathlib

import pytest

from pipeline import conditions as C
from pipeline import ocr
from pipeline.sources import dino

PAGES = json.loads((pathlib.Path(__file__).parent / "dino_ocr.json").read_text(encoding="utf-8"))


def rows(n, without=""):
    return [([[a, b], [c, b], [c, d], [a, d]], t) for a, b, c, d, t in PAGES[n] if not without or without not in ocr.squeeze(t)]


def raw(name, price):
    return dino.to_raw({"product": {"name": name, "price": str(price)}, "isActive": True})


def read(n, *products, without=""):
    """[(sztuk, cena 1 szt., cena przed obniżką, najniższa z 30 dni) albo None]"""
    return [a and (a["min_qty"], a["single_price"], a["before_price"], a["lowest_30d"])
            for a in ocr.read([raw(*p) for p in products], rows(n, without))]


def test_multibuy_single_price_and_old_prices():
    assert read("41", ("Pizza na ostro z boczkiem Proste Historie 400g", 9.99), ("Brokuł róża Mroźny Ogród 600g", 4.49),
                ("Frytki Zig Zag Aviko 750g", 6.99), ("Uszka z kapustą i grzybami Kuchnia Smaku 600g", 5.89),
                ("Podgrzybek mrożony plastry Devaldano 250g", 8.99)) == [
        (1, None, None, None), (2, 6.09, None, 4.75), (2, 8.69, None, 7.79), (1, None, 6.99, 6.29), (1, None, 9.99, 9.99)]


def test_many_products_and_packs_on_one_page():
    assert read("64", ("Masło ekstra 82% Polskie 200g", 3.99), ("Margaryna Rama classic 400g", 5.99),
                ("Mleko UHT 3,2% Wypasione 1l", 2.45), ("Margaryna Kasia 500g", 3.95),
                ("Papier do pieczenia w arkuszach Liff 38x42cm 30szt", 3.99), ("Jaja świeże L wolny wybieg Farmio 10szt", 9.99)) == [
        (3, 5.99, None, None), (2, 9.99, None, 6.99), (12, 3.99, None, 2.49), (2, 6.39, None, 3.99),
        (2, 5.99, None, 5.99), (2, 12.99, None, 12.35)]


def test_same_price_with_and_without_condition():
    # str. 1: panga 8,99 zł/kg bez warunku, majonez 8,99 zł przy zakupie 2 szt. - rozróżnia je cena za litr w opisie
    assert read("1", ("Masa makowa z bakaliami Helio puszka 850g", 5.99), ("Filet panga b/s 20% glazury kg", 8.99),
                ("Majonez dekoracyjny Winiary 0,7l", 8.99), ("Kiełbasa biała parzona kg", 21.99)) == [
        (2, 9.99, None, 6.85), (1, None, 9.99, 9.99), (2, 12.79, None, 9.99), (1, None, 25.99, None)]


def test_products_by_weight_and_percent_labels():
    assert read("53", ("Marchew kg", 2.99), ("Papryka słodka szpiczasta kg", 11.99), ("Ziemniaki jadalne pakowane myte 2,6kg", 5.99),
                ("Pomidor malinowy Polski kg", 17.99), ("Kapusta na gołąbki kg", 2.49)) == [
        (1, None, 3.99, None), (1, None, 14.99, None), (1, None, 8.99, None), (1, None, 24.99, None), (1, None, 5.99, None)]


def test_price_not_seen_on_the_page_gives_no_answer():
    # 39,99 zł OCR pominął; filet w danych sklepu kosztuje 32,99 zł, a na obrazie 38,99 zł
    assert read("45", ("Kiełbasa Jałowcowa", 39.99), ("Mortadela", 15.99), ("Filet maślany z indyka", 32.99)) == [
        None, (1, None, None, None), None]


@pytest.mark.parametrize("without, expected", [
    ("przyzakupie", None),     # ani zakładki, ani słów "przy zakupie": "2 szt. - 4,49 zł" samo nie wystarczy
    ("2szt", None),            # zniknęła liczba sztuk w zakładce i w opisie
    ("449", (2, 6.09)),        # duża cena nieczytelna: wystarcza opis
    ("7,48", (2, None)),       # opis nieczytelny: wystarcza zakładka
])
def test_damaged_readout_never_becomes_a_price_without_condition(without, expected):
    got = read("41", ("Brokuł róża Mroźny Ogród 600g", 4.49), without=without)[0]
    assert (got and got[:2]) == expected


@pytest.mark.parametrize("n, products", [
    ("1", [("Masa makowa z bakaliami Helio puszka 850g", 5.99), ("Filet panga b/s 20% glazury kg", 8.99),
           ("Majonez dekoracyjny Winiary 0,7l", 8.99), ("Kiełbasa biała parzona kg", 21.99)]),
    ("64", [("Masło ekstra 82% Polskie 200g", 3.99), ("Mleko UHT 3,2% Wypasione 1l", 2.45),
            ("Papier do pieczenia w arkuszach Liff 38x42cm 30szt", 3.99), ("Jaja świeże L wolny wybieg Farmio 10szt", 9.99)]),
])
def test_losing_any_single_line_gives_the_same_answer_or_none(n, products):
    offers, everything = [raw(*p) for p in products], rows(n)
    full = [a["min_qty"] for a in ocr.read(offers, everything)]
    for i in range(len(everything)):
        for a, want in zip(ocr.read(offers, everything[:i] + everything[i + 1:]), full):
            assert a is None or a["min_qty"] == want, everything[i]


def column(x, y, *texts, h=40):
    """Akapit wyrównany do lewej: każdy napis w następnej linii druku."""
    return [([[x, y + i * h], [x + 18 * len(t), y + i * h], [x + 18 * len(t), y + i * h + h], [x, y + i * h + h]], t)
            for i, t in enumerate(texts)]


def test_condition_of_another_product_with_the_same_price():
    # str. 64: masło 3,99 zł (3 szt.) i papier do pieczenia 3,99 zł (2 opak.); z opisu masła zginęło "3 szt. -"
    maslo, papier = raw("Masło ekstra 82% Polskie 200g", 3.99), raw("Papier do pieczenia w arkuszach Liff 38x42cm 30szt", 3.99)
    lost = [(b, t) for b, t in rows("64") if t != "3szt.-"]
    assert len(lost) == len(rows("64")) - 1
    assert ocr.read([maslo], lost) == [None]  # zakładka nad masłem mówi o 3 sztukach, a jedyny opis o 2
    no_tab = [(b, t) for b, t in lost if t != "3SZTUK"]
    assert ocr.read([maslo], no_tab, [maslo, papier]) == [None]


def test_unit_price_printed_under_the_set_is_not_a_price_without_condition():
    # str. 5: cena za kg jest w osobnej linii pod zestawem, a w "1,99" OCR pomylił cyfrę
    text = column(100, 100, "Baton Kit Kat chunky", "40g", "Cena przy zakupie 1szt.- 3,99zt", "Cenazaszt.przyzakupie4szt.-2,99zt",
                  "(49,75zt/kg)")
    baton = raw("Baton Kit Kat chunky 40g", 1.99)
    assert ocr.read([baton], text) == [None]
    plain = column(100, 100, "Baton Kit Kat chunky", "40g", "49,75zt/kg", "Cena przed obnizkq:2,49zt")
    assert [(a["min_qty"], a["before_price"]) for a in ocr.read([baton], plain)] == [(1, 2.49)]


@pytest.mark.parametrize("name, price, old, boxes", [  # fragmenty str. 43 i 66
    ("Parówki delikatesowe kg", 27.99, 30.99, [
        (1083, 119, 1372, 302, "2799"), (1377, 134, 1555, 177, "Parowki"), (1378, 183, 1671, 224, "delikatesowe"),
        (1371, 223, 1449, 267, "1 kg"), (1373, 264, 1564, 303, "Cena przed"), (1373, 302, 1666, 342, "obnizkq:30,99zt")]),
    ("Twaróg półtłusty próżnia kg", 13.49, 14.99, [
        (754, 915, 1026, 1089, "1349"), (327, 930, 698, 984, "Twarog potttusty"), (624, 976, 702, 1018, "1kg"),
        (227, 1020, 702, 1053, "Cenaprzed obnizkq:14,99zt"), (326, 1058, 701, 1092, "Najnizszacenaz30dni"),
        (316, 1095, 701, 1133, "przed obnizkq:14,99zt")]),
])
def test_old_price_printed_beside_the_price(name, price, old, boxes):
    # "1 kg / Cena przed obniżką" stoi na prawo albo na lewo od dużej ceny, a nie pod nią
    text = [([[a, b], [c, b], [c, d], [a, d]], t) for a, b, c, d, t in boxes]
    got = ocr.read([raw(name, price)], text)[0]
    assert (got["min_qty"], got["before_price"]) == (1, old)
    if price == 13.49:  # drugi opis "1 kg" z drugiej strony ceny: nie wiadomo, który jest tego produktu
        got = ocr.read([raw(name, price)], text + column(1040, 930, "1 kg", "Cena przed obnizkq:19,99zt"))[0]
        assert (got["min_qty"], got["before_price"]) == (1, None)


def test_single_price_in_a_narrow_column():
    # str. 55: każda część opisu w osobnej linii, więc "1 szt. - 2,99 zł" jest cztery linie nad zestawem
    text = column(688, 2073, "Bagietka", "Cena przy zakupie", "1szt.-2,99zt", "(18,12zt/kg)", "Cena za szt.", "przyzakupie",
                  "2szt.-2,69zt", "(16,30zt/kg)")
    got = ocr.read([raw("Bagietka z masłem i czosnkiem 165g", 2.69)], text)[0]
    assert (got["min_qty"], got["single_price"]) == (2, 2.99)
    text = column(1375, 966, "Cena przy zakupie", "1szt.-1,14zt", "(14,25zt/kg)", "Cena za szt.", "przyzakupie", "5szt.-0,99zt")
    assert ocr.read([raw("Bułka ziemniaczana 80g", 0.99)], text)[0]["single_price"] == 1.14  # nie 1.1400000000000001


def test_contradictory_numbers_give_no_answer():
    changed = [(b, t.replace("2SZTUK", "3SZTUK")) for b, t in rows("41")]
    assert ocr.read([raw("Brokuł róża Mroźny Ogród 600g", 4.49)], changed) == [None]  # zakładka: 3, opis: 2


def test_answers_fit_conditions_apply():
    class Page:
        offers = [raw("Brokuł róża Mroźny Ogród 600g", 4.49), raw("Uszka z kapustą i grzybami Kuchnia Smaku 600g", 5.89)]
    assert C.apply(Page, ocr.read(C.food(Page), rows("41"))) == 2
    b, u = Page.offers
    assert (b["price"], b["min_qty"], b["mechanic"], b["regular_price"]) == (4.49, 2, "przy zakupie 2 szt.", 6.09)
    assert (u["price"], u["min_qty"], u["mechanic"], u["regular_price"]) == (5.89, 1, None, 6.99)
