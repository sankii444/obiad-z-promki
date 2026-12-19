import datetime as dt
import json
import pathlib

from pipeline.offers import (effective_price, explicit_days, mechanic, parse_package, parse_range, parse_unit_price,
                             resolve_dates, revealed, unit_price)
from pipeline.run import dedupe
from pipeline.textnorm import NAME_REVEALS, IngredientMatcher

ROOT = pathlib.Path(__file__).resolve().parents[1]
ITEMS = json.loads((ROOT / "app/data/ingredients.json").read_text(encoding="utf-8"))["items"]
M = IngredientMatcher(ITEMS)
ING = {i["id"]: i for i in ITEMS}
D = dt.date


def test_package():
    assert parse_package("500 g") == (500, "g")
    assert parse_package("1,5 l") == (1500, "ml")
    assert parse_package("4 x 100 g") == (400, "g")
    assert parse_package("10 szt.") == (10, "szt")
    assert parse_package("kg") == (1000, "g")
    assert parse_package("1 kg") == (1000, "g")
    assert parse_package(None) is None


def test_unit_price_text():
    assert abs(parse_unit_price("44,40 zł/kg")[0] - 0.0444) < 1e-9
    assert parse_unit_price("100 g = 5,50")[1] == "g"


def test_mechanic():
    assert mechanic("1+1 gratis")["factor"] == 0.5
    assert abs(mechanic("2+1 gratis")["factor"] - 2 / 3) < 1e-9 and mechanic("2+1 gratis")["min_qty"] == 3
    assert mechanic("drugi za 1 zł")["second_for"] == 1.0
    assert mechanic("druga sztuka -50%")["factor"] == 0.75
    assert abs(mechanic("-30%")["factor"] - 0.7) < 1e-9
    assert mechanic("taniej o 5 zł")["minus"] == 5.0
    assert mechanic("przy zakupie 2 szt.")["min_qty"] == 2


def test_effective_price():
    assert effective_price({"price": 9.99, "regular_price": 19.99, "mechanic": "1+1 gratis"})[0] == 9.99
    p, reg, est = effective_price({"price": None, "regular_price": 79.99, "mechanic": "1+1 gratis"})
    assert abs(p - 40.0) < 0.01 and est
    p, _, est = effective_price({"price": 19.99, "regular_price": 19.99, "mechanic": "1+1 gratis"})
    assert abs(p - 10.0) < 0.01 and est
    # „drugi za 5 zł/kg”: model wpisał w cenę kwotę za drugą sztukę -> średnia z dwóch
    p, reg, est = effective_price({"price": 5.0, "regular_price": 13.49, "mechanic": "drugi za 5 zł/kg"})
    assert abs(p - 9.25) < 0.01 and reg == 13.49 and est
    # cena za sztukę przy „drugi za 1 zł” podana już jako średnia zostaje bez zmian
    assert effective_price({"price": 5.5, "regular_price": 9.99, "mechanic": "drugi za 1 zł"})[0] == 5.5


def test_dates():
    lf = (D(2026, 12, 10), D(2026, 12, 16))
    assert resolve_dates("czwartek 10.12", *lf) == (D(2026, 12, 10), D(2026, 12, 10))
    assert resolve_dates("od 11.12 do 13.12", *lf) == (D(2026, 12, 11), D(2026, 12, 13))
    assert resolve_dates("11-13.12", *lf) == (D(2026, 12, 11), D(2026, 12, 13))
    assert resolve_dates("10.12-13.12", *lf) == (D(2026, 12, 10), D(2026, 12, 13))
    assert resolve_dates("Od czwartku", D(2026, 12, 7), D(2026, 12, 13)) == (D(2026, 12, 10), D(2026, 12, 13))
    assert resolve_dates("weekend", *lf) == (D(2026, 12, 12), D(2026, 12, 13))
    assert resolve_dates(None, *lf) == lf
    assert parse_range("od 30.12 do 03.01.2027", D(2026, 12, 29)) == (D(2026, 12, 30), D(2027, 1, 3))


def test_revealed():
    cases = {
        ("Makaron krajanka 5-jajeczny Tradycyjny Smak", "makaron"): ["jajka"],
        ("Makaron spaghetti Lubella", "makaron"): [],
        ("Parówki z serem Krakus", "parowki"): ["nabial"],
        ("Chleb żytni z orzechami", "chleb"): ["orzechy"],  # gluten ma już sam składnik
        ("Mięso mielone wieprzowe z łopatki", "mieso_mielone"): [],
        ("Ser gouda", None): [],  # bez składnika oferta i tak nie wchodzi do liczenia
    }
    for (name, iid), want in cases.items():
        assert revealed(name, ING.get(iid)) == want, name
    # klucze to grupy „Nie jem” z aplikacji, inaczej filtr by ich nie znalazł
    groups = json.loads((ROOT / "app/data/ingredients.json").read_text(encoding="utf-8"))["contains"]
    assert set(NAME_REVEALS) <= set(groups)


def test_matcher():
    cases = {
        "Rzeźnik Polski Kurczak – Filety Piersi XXL": "filet_drobiowy",
        "Filet z piersi kurczaka": "filet_drobiowy",
        "Szynka z kurcząt Drobimex": "szynka",
        "Pomidory krojone w puszce": "pomidory_puszka",
        "Pomidory malinowe": "pomidory",
        "Mleko kokosowe": "mleko_kokosowe",
        "Mleko UHT 3,2%": "mleko",
        "Pierogi ze szpinakiem": "pierogi",
        "Makaron spaghetti Lubella": "makaron",
        "Wafle ryżowe": None,
        "Ryż basmati": "ryz",
        "Kiełbasa krakowska sucha Olewnik": None,
        "Kiełbasa śląska": "kielbasa",
        "Schab wieprzowy bez kości Sztuka Mięsa": "wieprzowina",
        "Karkówka, 5 plastrów": "wieprzowina",
        "Mięso na gulasz z szynki wieprzowej Kraina Mięs": "wieprzowina",
        "Wołowina – mięso na gulasz": None,
        "Schab Ciemno Wędzony Kraina Wędlin": None,
        "Krakus Schab/Szynka krucha od szwagra wieprzowa": "szynka",  # wędlina w plastrach, nie surowe mięso
        "Schab lub szynka na soli morskiej Madej Wróbel": "szynka",
        "Mięso wieprzowe mielone": "mieso_mielone",
        "Makrela wędzona na gorąco": "makrela",
        "Sałatka pikantna z makrelą Dega": None,
        "Śledź filety a'la matjas w oleju rzepakowym Marinero": "sledz",
        "Krajanka śledziowa Marinero": "sledz",
        "Koreczki śledziowe po giżycku Marinero": None,
        "Filety śledziowe w sosie śmietanowym Lisner": None,
        "Śledź filety po kaszubsku z zasmażaną cebulą Marinero": None,
        "Płaty śledziowe marynowane w zalewie octowej z cebulą Bismarck": None,
        "Filety z makreli w sosie pomidorowym Graal": "makrela_puszka",
        "Szprot w sosie pomidorowym Marinero": "makrela_puszka",
        "Wątróbka z kurczaka Sztuka Mięsa": "watrobka",
        "Wątróbki z dorsza King Oscar": None,
        "Ser topiony Światowid": "ser_topiony",
        "Serek topiony z szynką bloczek Hochland": "ser_topiony",
        "Tofu naturalne Vemondo": "tofu",
        "Buraki gotowane Tradycyjny Smak": "buraki",
        "Buraczki wiórki": None,
        "BIO Zakwas z buraków": None,
        "Jabłko Polskie Gala luz": "jablka",
        "Kaczka z jabłkami Prosto do piekarnika": None,
        "Sok jabłkowy Wosana": None,
        "Kapusta czerwona z jabłkiem": None,
        "Banany na wagę": "banany",
        "Mus jabłko banan gruszka Tymbark": None,
        "Jogurt naturalny Primo Zott": "jogurt_naturalny",
        "Ser żółty Hochland gouda": "ser_zolty",
        "Ser topiony bloczek Hochland": "ser_topiony",  # od 2026-12-11 osobny składnik (nie ser żółty)
        "Masło Ekstra Pilos 83%": "maslo",
        "Papryka czerwona": "papryka",
        "Papryka słodka mielona": None,
        "Karma mokra dla kota, filety rybne": None,
        "Czosnek polski": "czosnek",
        "Bułka grahamka XXL": "bulki",
        # nazwa zaczyna się od produktu: wygrywa słowo najbliżej początku
        "Pierogi po ruskich z ziemniakami i cebulą": "pierogi",
        "Groszek z marchewką mrożony": "warzywa_mrozone",
        "Ser edam w plastrach, XXL Pilos": "ser_zolty",
        "Indyk – filet, XXL Rzeźnik": "filet_drobiowy",
        # gotowe dania i surowe mięso to nie składniki z listy
        "Pierogi po zbóju z ziemniakami, bryndzą": None,
        "Zupa po zbóju z ziemniakami i boczkiem": None,
        "Kanapka z szynką i serem": None,
        "Szynka wieprzowa, XXL Rzeźnik": None,
        "Szynka wieprzowa bez kości": None,
        "Szynka klasyczna Pikok": "szynka",
        # boczek wędzony tak, surowy boczek (z kością, do pieczenia, na wagę) i mięso w słoju nie (gazetki z 17.12.2026)
        "Boczek wędzony Stół Sołtysa": "boczek",
        "Boczek surowy wędzony": "boczek",  # surowy wędzony = wędzony do smażenia
        "Boczek parzony Krakus": "boczek",
        "Boczek wieprzowy wędzony parzony": "boczek",
        "Boczek wieprzowy z kością, ze skórą, schłodzony": None,
        "Boczek wieprzowy bez kości i skóry pakowany próżniowo Kraina Mięs": None,
        "Boczek wieprzowy": None,
        "Boczek do pieczenia": None,
        "Boczek, XXL": None,
        "Boczek lub łopatka w słoju Kraina Wędlin": None,
        # szynka to wędlina w plastrach: surowe mięso, dania do podgrzania i ryby odpadają (gazetki z 19.12.2026)
        "Szynka wieprzowa Sztuka Mięsa Mega Paka": None,
        "Szynka wieprzowa Wolno Gotowane Kraina Mięs": None,
        "Szynka świąteczna wieprzowa Prosto do piekarnika": None,
        "Szynka z osełką w marynacie korzenno-pomarańczowej do odpieku Dolina Dobra": None,
        "Polędwica wołowa vacum, schłodzona": None,
        "Polędwica z mintaja": "ryba_biala",
        "Polędwica z dorsza atlantyckiego Ocean Blue": "ryba_biala",
        "Polędwica sopocka Pekpol": "szynka",
        "Szynka wieprzowa eksportowa Krakus": "szynka",
        "Szynka konserwowa Kraina Wędlin": "szynka",
        "Karkówka wieprzowa do pieczenia Prosto do piekarnika": None,
        "Kotlet schabowy lub kotlet de volaille Nasze Smaki": None,
        "Schab wieprzowy kotlety, Mega Paka, Kraina Mięs": "wieprzowina",
        "Karkówka po myśliwsku do pieczenia Skiba": None,
        "Łosoś w oleju MK": None,
        "Pan Łosoś": None,
        # słoiki i susz to nie mrożonki ani świeże warzywa
        "Marchewka z groszkiem Tradycyjny Smak": None,
        "Marchewka z groszkiem mrożona": "warzywa_mrozone",
        "Mieszanka warzywna Nasza Spiżarnia": None,
        "Mieszanka kompotowa": None,
        "Mieszanka kompotowa mrożona Hortex": "owoce_mrozone",
        "Pieczarki Tradycyjny Smak": None,
        "Ogórki Krakus": None,
        "Ogórki kanapkowe Tradycyjny Smak": None,
        "Ogórek gruntowy": "ogorek",
        "Papryka krojona jalapeño Premieur": None,
        # sucha fasola wymaga moczenia i godziny gotowania, w przepisach jest puszka
        "Fasola jaś karłowy Harvest Best": None,
        "Fasola Nasza Spiżarnia biała": "fasola",
        "Sos pomidorowy boloński, spaghetti lub słodko-kwaśny": None,
        "Łazanki z kapustą i grzybami Smakmak": None,
        "Makaron łazanki 4-jajeczny Tradycyjny Smak": "makaron",
        "Bagietka z masłem i czosnkiem": None,
        "Kefir pieczone jabłko z cynamonem Hej!": None,
        "Tortilla pszenna 6 szt.": "tortilla",
        # nadzienie musi zgadzać się z przepisem (pierogi ruskie, tortellini z serem): bez mięsa i bez grzybów
        "Pierogi z kapustą i grzybami Smakmak": None,
        "Nasze Smaki Pierogi z mięsem i cebulką": None,
        "Pierogi ruskie Twoje Bistro": "pierogi",
        "Pierogi Nowy Wiśnicz": "pierogi",
        "Pierogi (ruskie, z serem, z mięsem, ze szpinakiem i serem lub z jagodami)": "pierogi",
        "Tortelloni z ricottą i szpinakiem lub z grzybami": "tortellini",
        "Ravioli z mięsem": None,
        "SERENADA Ser gouda z kurkami i cebulką w plastrach": None,
        "Bułka serowo-cebulowa": None,
        "Bułka z żółtym serem": None,
        # nadzienie, smak i przeznaczenie po przyimku to nie produkt (pomyłki z gazetek z 10.12.2026)
        "Uszka z kapustą i grzybami": None,
        "Wiejskie filety śledziowe z cebulą": "sledz",  # filety w oleju z cebulą; smakowe (żurawina) i w sosach nie
        "Śledź filety z żurawiną i limonką": None,
        "Kurczak sweet chili z papryką": None,
        "Mięso na gulasz z szynki wieprzowej": "wieprzowina",  # od 2026-12-11 jest składnik wieprzowina (nie szynka)
        "Sos do spaghetti": None,
        "Chipsy o smaku papryki": None,
        # ...chyba że przed przyimkiem jest kawałek mięsa lub ryby
        "Kostka z fileta mintaja": "ryba_biala",
        "Dzwonko z łososia": "losos",
        "Filet z łososia z koperkiem": "losos",
        "Fileciki z piersi kurczaka": "filet_drobiowy",
        # "mielony" i "twarogowe" w nazwach innych produktów
        "Twaróg sernikowy mielony Piątnica": None,
        "Pieprz czarny mielony": None,
        "Mięso mielone wieprzowe Kraina Mięs": "mieso_mielone",
        "Mini pączki twarogowe z nadzieniem": None,
        "Kozi serek twarogowy Delikatesy": None,
        "Twaróg półtłusty Piątnica": "twarog",
        # rodzaje kaszy to osobne składniki: promocja na gryczaną nie trafia do kuskusu
        "Kasza gryczana prażona Plony Natury": "kasza_gryczana",
        "Kasza jęczmienna wiejska gruba Kuchnia Smaku": "kasza_jeczmienna",
        "Kasza jęczmienna pęczak": "kasza_jeczmienna",
        "Pęczak jęczmienny Sonko": "kasza_jeczmienna",
        "Kasza jaglana Melvit": "kasza_jaglana",
        "Kasza kuskus Melvit": "kuskus",
        "Kuskus perłowy": "kuskus",
        "Kasza bulgur Sonko": "bulgur",
        "Kasza manna błyskawiczna": None,
        "Płatki jaglane": None,
        "Mąka gryczana": None,
        "Kaszka mleczna dla dzieci": None,
        "Sałatka z kuskusem": None,
        "Danie jarzynowa z cielęciną i kaszą jęczmienną Bobovita": None,
        # owoce morza (filtr „Owoce morza”)
        "Krewetki białe, surowe, w pancerzu, mrożone": "krewetki",
        "Krewetki gotowane w pancerzach bez głowy Norso": "krewetki",
        "Krewetki w oleju o smaku czosnku i chili": None,
        "Makaron z krewetkami": None,
        "Owoce morza mrożone Frosta": "owoce_morza",
        "Mieszanka owoców morza": "owoce_morza",
        "Koktajl z owoców morza": "owoce_morza",
        "Frutti di mare mrożone": "owoce_morza",
        "Praliny Frutti di Mare Vobro": None,
        "Risotto z owocami morza": None,
        "Kalmary krążki mrożone": "kalmary",
        "Krążki z kalmarów w panierce": None,
        "Tuby kalmarów": "kalmary",
        "Paluszki surimi Graal": "surimi",
        "Paluszki krabowe": "surimi",
        "Surimi w kształcie krewetek w oleju VICI": None,
        "Sałatka z paluszkami krabowymi": None,
        # trendy z TikToka: bataty, ramen z masłem orzechowym
        "Bataty": "bataty",
        "Batat luz": "bataty",
        "Słodkie ziemniaki": "bataty",
        "Frytki z batatów mrożone": None,
        "Chipsy z batatów": None,
        "Masło orzechowe kremowe": "maslo_orzechowe",
        "Masło orzechowe crunchy Lubella": "maslo_orzechowe",
        "Krem z orzeszków ziemnych 100%": "maslo_orzechowe",
        "Krem czekoladowo-orzechowy": None,
        "Baton z masłem orzechowym": None,
        "Zupy błyskawiczne Vifon": "makaron_instant",
        "Zupa Vifon różne rodzaje": "makaron_instant",
        "Zupa barszcz czerwony Krakus": None,
        "Bagietki Tomcio Paluch, różne rodzaje": None,  # kanapki z nadzieniem
        "Bagietka pszenna": "bagietka",
        "Zupa błyskawiczna o smaku kurczaka Ko-Lee": "makaron_instant",
        "Zupka chińska łagodna": "makaron_instant",
        "Makaron instant Oyakata": "makaron_instant",
        "Zupa barszcz czerwony instant Winiary": None,
        "Gorący kubek zupa błyskawiczna pomidorowa": None,
        "Zupa pomidorowa z makaronem": None,
        "Danie kurczak klasyczny Oyakata": None,
    }
    for name, want in cases.items():
        assert M.match(name)[0] == want, (name, M.match(name))


def test_unit_price():
    assert unit_price({"price_per": "kg"}, 12.99, ING["filet_drobiowy"]) == 12.99 / 1000
    assert unit_price({"package": "500 g", "price_per": "opak"}, 3.99, ING["makaron"]) == 3.99 / 500
    assert unit_price({"package": "10 szt.", "price_per": "opak"}, 9.99, ING["jajka"]) == 0.999
    assert unit_price({"price_per": "szt"}, 2.99, ING["papryka"]) == 2.99 / 200


def test_unit_price_piece_items():
    bulki = {"unit": "szt", "pack": {"qty": 1, "price": 0.69}}
    # bułka sprzedawana na sztuki, w gazetce podana waga sztuki
    assert unit_price({"package": "80 g", "price_per": "szt"}, 0.99, bulki) == 0.99


def test_explicit_days():
    ref = dt.date(2026, 12, 2)
    assert explicit_days("TYLKO W ŚRODĘ 02.12, 09.12", ref) == [dt.date(2026, 12, 2), dt.date(2026, 12, 9)]
    assert explicit_days("od 02.12 do 15.12", ref) is None
    assert explicit_days("10.12-13.12", ref) is None
    assert explicit_days("czwartek 10.12", ref) is None


def test_dedupe_same_product_on_two_pages():
    def o(name, brand="Pilos", price=1.49, package="100 g", valid_to="2026-12-20"):
        return {"store": "lidl", "name": name, "brand": brand, "package": package, "price": price, "unit_price": None,
                "regular_price": None, "valid_from": "2026-12-17", "valid_to": valid_to}

    # raz z marką w nazwie, raz obok: zostaje krótsza nazwa, bez względu na kolejność stron
    pair = [o("Kabanos Boczek góralski", "Kabanos"), o("Boczek góralski", "KABANOS")]
    assert [x["name"] for x in dedupe(pair)] == [x["name"] for x in dedupe(pair[::-1])] == ["Boczek góralski"]
    # raz bez ceny: zostaje ta z ceną
    assert [x["price"] for x in dedupe([o("Masło", price=None), o("Pilos Masło")])] == [1.49]
    # inny rozmiar, inne dni albo inny produkt to nie powtórka
    assert len(dedupe([o("Masło"), o("Masło", package="200 g"), o("Masło", valid_to="2026-12-19"), o("Masło osełka")])) == 4
