"""Źródła z gotowymi ofertami (bez modelu): Netto (API Tjek), Aldi (kafelki aldi.pl), Dino (dane Nuxt marketdino.pl).
Dane testowe mają kształt prawdziwych odpowiedzi z 10.12.2026."""
import datetime as dt
import json
import pathlib

import pytest
import requests

from pipeline.net import Leaflet, Page
from pipeline.offers import build_offer, unit_price
from pipeline.sources import aldi, dino, tjek, zabka
from pipeline.textnorm import IngredientMatcher, is_alcohol, looks_non_food

ROOT = pathlib.Path(__file__).resolve().parents[1]
ITEMS = json.loads((ROOT / "app/data/ingredients.json").read_text(encoding="utf-8"))["items"]
M = IngredientMatcher(ITEMS)
ING = {i["id"]: i for i in ITEMS}
TODAY = dt.date(2026, 12, 10)


class FakeNet:
    def __init__(self, pages: dict):
        self.pages, self.asked = pages, []

    def _get(self, url):
        self.asked.append(url)
        for key, val in self.pages.items():
            if key in url:
                return val(url) if callable(val) else val
        raise AssertionError(f"nieoczekiwany adres {url}")

    def text(self, url):
        return self._get(url)

    def json(self, url):
        return self._get(url)


def offer(raw, store, vf=TODAY, vt=TODAY + dt.timedelta(days=3)):
    lf = Leaflet(store=store, id="t", title="t", url="https://example.test", valid_from=vf, valid_to=vt, direct=True)
    return build_offer(raw, store=store, leaflet=lf, page=Page(1), matcher=M, ingredients=ING)


# ------------------------------------------------------------------ Netto

def tjek_offer(heading, price, pre, desc, unit="g", size=(400, 400), pmin=None, page=3):
    return {"heading": heading, "pricing": {"price": price, "pre_price": pre, "currency": "PLN"},
            "description": desc, "catalog_page": page,
            "quantity": {"unit": {"symbol": unit}, "size": {"from": size[0], "to": size[1]},
                         "pieces": {"from": 1, "to": 1, "min": pmin, "max": None}},
            "run_from": "2026-12-09T23:00:00+0000", "run_till": "2026-12-13T22:59:59+0000"}


WODA = tjek_offer("Woda mineralna Krystalia Muszyna", 1.49, 1.95,
                  "1,5 l\nPrzy zakupie 6 szt. 1,49/1 szt.\n(0,99/1 l)\n*w odniesieniu do najniższej ceny z 30 dni przed "
                  "wprowadzeniem obniżki: 1,95\nCENA ZA 1 SZT. PRZY ZAKUPIE 6 SZT.\n23% TANIEJ*", unit="l", size=(1.5, 1.5), pmin=6)
KEFIR = tjek_offer("Kefir naturalny Miletto", 1.99, 2.49,
                   "400 g\n*w odniesieniu do ceny regularnej\nPrzy zakupie 2 szt. 1,99/1 szt. (4,98/1 kg)", pmin=2)
JOGURT = tjek_offer("Jogurt Fantasia", 2.49, 3.5500000000000003,
                    "(różne rodzaje)\n99–118 g\n*w odniesieniu do ceny regularnej\nPrzy zakupie 2 szt. 2,49/1 szt.\n(21,10–25,15/1 kg)",
                    size=(99, 118), pmin=2)
POMARANCZA = tjek_offer("Pomarańcza", 3.49, 7.15, "51% TANIEJ\nluz 1 kg", unit="kg", size=(1, 1))
SKILLZ = tjek_offer("Cukierki Skillz", 3.99, None, "2+2 GRATIS MIKSUJ DOWOLNIE > multiwitaminowe 90 g; 44,33/1 kg > o smaku "
                    "coli 77 g; 51,82/1 kg Cena regularna: 3,99 za 1 szt.", size=(77, 90))
MYDLO = tjek_offer("Mydło w kostce Palmolive Naturals", 2, 2.99, "33% TANIEJ!\n(różne rodzaje)\n90 g; 22,22/1 kg", size=(90, 90))
FILET = tjek_offer("Filet z piersi kurczaka Sztuka Mięsa Mega Paka", 14.99, 25.990000000000002, "1 kg\n42% TANIEJ*", unit="kg", size=(1, 1))


def test_netto_dates_in_polish_time():
    assert tjek.local_date("2026-12-09T23:00:00+0000") == dt.date(2026, 12, 10)
    assert tjek.local_date("2026-12-13T22:59:59+0000") == dt.date(2026, 12, 13)
    assert tjek.local_date("2026-07-01T22:30:00+0000") == dt.date(2026, 7, 2)  # czas letni: +2 h
    assert tjek.local_date("2026-07-01T21:30:00+0000") == dt.date(2026, 7, 1)
    assert tjek.local_date(None) is None


def test_netto_multibuy_offer():
    r = tjek.to_raw(WODA)
    assert (r["price"], r["regular_price"], r["min_qty"], r["package"]) == (1.49, 1.95, 6, "1,5 l")
    assert r["unit_price_text"] == "0,99 zł/l"  # cena za litr, nie "1,49/1 szt."
    assert r["mechanic"] is None  # rabat (z ceny regularnej) i "przy zakupie 6 szt." aplikacja pokazuje osobno
    assert r["day_text"] == "od 10.12 do 13.12" and r["is_food"] is True
    r = tjek.to_raw(KEFIR)
    assert (r["price"], r["regular_price"], r["min_qty"], r["package"], r["mechanic"]) == (1.99, 2.49, 2, "400 g", None)
    r = tjek.to_raw(tjek_offer("Ser Gouda Miletto", 5.99, None, "30% TANIEJ\n300 g", size=(300, 300)))
    assert (r["mechanic"], r["regular_price"]) == ("-30%", None)  # bez ceny regularnej procent zostaje w opisie


def test_netto_range_loose_and_gratis():
    r = tjek.to_raw(JOGURT)
    assert r["package"] is None and r["unit_price_text"] == "21,10–25,15 zł/kg" and r["regular_price"] == 3.55
    r = tjek.to_raw(POMARANCZA)
    assert (r["price_per"], r["package"], r["mechanic"], r["regular_price"]) == ("kg", None, None, 7.15)
    r = tjek.to_raw(SKILLZ)  # 2+2 gratis: podana cena to cena sztuki poza zestawem
    assert r["mechanic"] == "2+2 gratis" and r["regular_price"] == 3.99 and r["price"] in (1.99, 2.0)
    assert r["unit_price_text"] == "44,33 zł/kg"
    assert tjek.to_raw(MYDLO)["is_food"] is False
    assert offer(tjek.to_raw(MYDLO), "netto") is None
    r = tjek.to_raw(FILET)
    assert r["regular_price"] == 25.99 and r["package"] == "1 kg"
    o = offer(r, "netto")
    assert o["ingredient"] == "filet_drobiowy" and o["discount"] == 42 and o["promo"] is True


def test_netto_catalogs_and_paging():
    cats = [
        {"id": "food1", "label": "Netto Gazetka T50B Food 2026", "run_from": "2026-12-09T23:00:00+0000",
         "run_till": "2026-12-13T22:59:59+0000", "offer_count": 150},
        {"id": "nf", "label": "Netto Gazetka T50B NonFood 2026", "run_from": "2026-12-09T23:00:00+0000",
         "run_till": "2026-12-13T22:59:59+0000", "offer_count": 46},
        {"id": "wina", "label": "Netto_MK_Wina_50-51/26", "run_from": "2026-12-06T23:00:00+0000",
         "run_till": "2026-12-20T22:59:59+0000", "offer_count": 69},
        {"id": "old", "label": "Netto Gazetka T49A Food 2026", "run_from": "2026-11-29T23:00:00+0000",
         "run_till": "2026-12-06T22:59:59+0000", "offer_count": 10},
        {"id": "xmas", "label": "Katalog Xmass 2026", "run_from": "2026-12-02T23:00:00+0000",
         "run_till": "2026-12-23T22:59:59+0000", "offer_count": 1},
    ]
    food = [dict(KEFIR, id=f"k{i}", heading=f"Kefir {i}", catalog_page=1 + i % 3) for i in range(150)]

    def offers(url):
        cid = url.split("catalog_ids=")[1].split("&")[0]
        off = int(url.split("offset=")[1])
        data = {"food1": food, "xmas": [dict(WODA, id="w")]}[cid]
        return data[off:off + 100]

    net = FakeNet({"/catalogs?": cats, "/offers?": offers})
    lfs = tjek.netto(net, {}, TODAY)
    assert [lf.id for lf in lfs] == ["netto-food1", "netto-xmas"]
    lf = lfs[0]
    assert lf.title == "Netto: Gazetka T50B Food 2026" and lf.direct
    assert (lf.valid_from, lf.valid_to) == (dt.date(2026, 12, 10), dt.date(2026, 12, 13))
    assert [p.number for p in lf.pages] == [1, 2, 3] and sum(len(p.offers) for p in lf.pages) == 150
    assert lf.pages[1].view_url == "https://www.netto.pl/gazetka-netto/?leafletid=food1&page=2"
    assert sum("catalog_ids=food1" in u for u in net.asked) == 2  # 1-100 i 71-150


def test_netto_product_between_two_batches_is_not_lost():
    # 20.12: kolejność ofert zmienia się między zapytaniami, więc jeden produkt był w dwóch porcjach, a inny w żadnej
    cat = {"id": "x", "label": "Katalog Xmass 2026", "run_from": "2026-12-02T23:00:00+0000",
           "run_till": "2026-12-23T22:59:59+0000", "offer_count": 175}
    order = [dict(KEFIR, id=f"k{i}", heading=f"Kefir {i}") for i in range(163)]

    def offers(url):
        off = int(url.split("offset=")[1])
        batch = order[off:off + 100]
        order[99], order[101] = order[101], order[99]
        return batch

    lf = tjek.netto(FakeNet({"/catalogs?": [cat], "/offers?": offers}), {}, TODAY)[0]
    assert sorted(o["name"] for p in lf.pages for o in p.offers) == sorted(f"Kefir {i}" for i in range(163))


# ------------------------------------------------------------------ Aldi

def aldi_tile(n, cat, name, amount, unit, *, brand="", promo="", current="", cross="", base=("1 kg", "=", "1,00"), info=""):
    return f"""
<div class="product-tile" tabindex="0" role="link" data-testid="product-tile-grid-product-tile-{n}">
 <div class="product-tile__image-section" data-testid="image-section"><img data-testid="image" loading="lazy"
  src="https://prd.an-pcm.com/dam/products/{cat}/x{n}.jpg"></div>
 <a href="https://www.aldi.pl/produkt-szczegoly/produkt-{n}.html" class="product-tile__link">
  <p data-testid="brand-name">{brand}</p><h2 data-testid="product-name">{name}</h2></a>
 {f'<div data-testid="tag-promo-label"><span>{promo}</span></div>' if promo else ''}
 <div data-testid="tag-current-price">{f'<span>{current}</span>' if current else ''}<span data-testid="tag-current-price-amount">{amount}</span></div>
 {f'<span data-testid="tag-cross-price-label">{cross}</span>' if cross else ''}
 <div data-testid="tag-sales-unit">{unit}</div>
 <div data-testid="tag-base-price"><span>{base[0]}</span><span>{base[1]}</span><span>{base[2]}</span></div>
 {f'<div data-testid="tag-additional-info">{info}</div>' if info else ''}
</div>"""


ALDI_HTML = (
    '<html><body><h2>Oferty</h2><h2>Poniedziałek-Niedziela 7-13.12</h2>'
    '<div class="tabs"><span data-testid="offers-tabs-heading">Poniedziałek-Niedziela 7-13.12</span></div>'
    + aldi_tile(1, "06_fresh-meat-fish", "Mięso mielone wieprzowo-wołowe", "6,99", "opak. 400 g", brand="MIĘSNE SPECJAŁY",
                promo="-50% PRZY ZAKUPIE 2 SZT.", current="szt.", base=("1 kg", "=", "17,48"),
                info="CENA REGULARNA: 13,99 zł/szt. (17,48 zł/kg) 13,99 zł to najniższa cena sprzed pierwszej obniżki")
    + aldi_tile(2, "04_dairy", "Jaja ściółkowe L", "5,69", "opak. 10 szt.", brand="WESOŁY KURNIK", promo="-50% CO DRUGA SZT.",
                current="co druga", base=("Szt.", "=", "0,57"), info="CENA REGULARNA: 11,49 zł/opak. (szt. =1,15 zł)")
    + aldi_tile(3, "08_fruits-vegetables", "Mandarynki", "18,99", "opak. 2,3 kg", promo="24% TANIEJ", cross="24,99",
                base=("1 kg", "=", "8,26"))
    + aldi_tile(4, "16_household", "Ręcznik papierowy 2-warstwowy GIGA ROLKA", "8,99", "rolka", brand="KOKETT",
                promo="-40% PRZY ZAKUPIE 2 SZT.", current="szt.", base=("Szt.", "=", "8,99"))
    + aldi_tile(5, "06_fresh-meat-fish", "Boczek rolowany pieczony", "29,90", "cena za kg", promo="25% TANIEJ", cross="39,90")
    + '<h2>Od środy 9.12</h2><span data-testid="offers-tabs-heading">Od środy 9.12</span>'
    + aldi_tile(6, "04_dairy", "Jaja  ekologiczne bio", "19,99", "opak. 20  szt.", brand="WESOŁY KURNIK", promo="AKCJA",
                base=("Szt.", "=", "1,00"))
    + '<h2>Co znajdziesz w ofercie tygodnia ALDI?</h2><footer>ALDI Newsletter</footer></body></html>'
)


def test_aldi_section_dates():
    assert aldi.section_dates("Poniedziałek-Niedziela 7-13.12", TODAY) == (dt.date(2026, 12, 7), dt.date(2026, 12, 13))
    assert aldi.section_dates("Nowości 7-13.12", TODAY) == (dt.date(2026, 12, 7), dt.date(2026, 12, 13))
    assert aldi.section_dates("Od środy 9.12", TODAY) == (dt.date(2026, 12, 9), dt.date(2026, 12, 13))
    assert aldi.section_dates("Od soboty 12.12", TODAY) == (dt.date(2026, 12, 12), dt.date(2026, 12, 13))
    assert aldi.section_dates("Tylko w piątek 11.12", TODAY) == (dt.date(2026, 12, 11), dt.date(2026, 12, 11))
    assert aldi.section_dates("Poniedziałek-Niedziela 28.12-3.01", dt.date(2026, 12, 30)) == (dt.date(2026, 12, 28), dt.date(2027, 1, 3))
    assert aldi.section_dates("Oferty", TODAY) == (None, None)


def test_aldi_sales_unit_and_base_price():
    assert aldi.sales_unit("opak. 400 g") == ("400 g", "szt")
    assert aldi.sales_unit("sztuka 80 g - 100 g") == ("80 g", "szt")
    assert aldi.sales_unit("cena za kg") == (None, "kg")
    assert aldi.sales_unit("litr") == ("1 l", "szt")
    assert aldi.sales_unit("butelka 1,5 l") == ("1,5 l", "szt")
    assert aldi.sales_unit("opak. 2 x 150 g") == ("2 x 150 g", "szt")
    assert aldi.sales_unit("rolka") == (None, "szt")
    assert aldi.base_price_text(["1 kg", "=", "17,48"]) == "17,48 zł/kg"
    assert aldi.base_price_text(["Szt.", "=", "0,57"]) == "0,57 zł/szt"
    assert aldi.base_price_text(["l", "=", "1,19"]) == "1,19 zł/l"


def test_aldi_tiles():
    lfs = aldi.leaflets(FakeNet({"aldi.pl/oferty": ALDI_HTML}), {}, TODAY)
    assert [(lf.title, lf.valid_from, lf.valid_to, len(lf.pages)) for lf in lfs] == [
        ("Aldi: Poniedziałek-Niedziela 7-13.12", dt.date(2026, 12, 7), dt.date(2026, 12, 13), 5),
        ("Aldi: Od środy 9.12", dt.date(2026, 12, 9), dt.date(2026, 12, 13), 1)]
    week = [p.offers[0] for p in lfs[0].pages]
    mielone, jaja, mandarynki, recznik, boczek = week
    assert (mielone["price"], mielone["regular_price"], mielone["min_qty"]) == (6.99, 13.99, 2)
    assert mielone["mechanic"] is None and mielone["package"] == "400 g"
    assert mielone["unit_price_text"] == "17,48 zł/kg" and mielone["brand"] == "MIĘSNE SPECJAŁY"
    assert lfs[0].pages[0].view_url == "https://www.aldi.pl/produkt-szczegoly/produkt-1.html"
    # "co druga": 5,69 to cena drugiej sztuki -> średnio (11,49 + 5,69) / 2 za sztukę przy zakupie dwóch
    assert (jaja["price"], jaja["regular_price"], jaja["min_qty"], jaja["mechanic"]) == (8.59, 11.49, 2, "druga sztuka -50%")
    assert jaja["unit_price_text"] is None and jaja["package"] == "10 szt"
    assert (mandarynki["price"], mandarynki["regular_price"], mandarynki["mechanic"]) == (18.99, 24.99, None)
    assert recznik["is_food"] is False and mielone["is_food"] is True
    assert (boczek["price_per"], boczek["package"]) == ("kg", None)
    akcja = lfs[1].pages[0].offers[0]
    assert (akcja["name"], akcja["price"], akcja["regular_price"], akcja["mechanic"]) == ("Jaja ekologiczne bio", 19.99, None, None)
    o = offer(mielone, "aldi")
    assert o["ingredient"] == "mieso_mielone" and abs(o["unit_price"] - 6.99 / 400) < 1e-6 and o["discount"] == 50
    o = offer(jaja, "aldi")
    assert o["ingredient"] == "jajka" and o["factor"] == 0.75 and o["min_qty"] == 2


# ------------------------------------------------------------------ Dino

class R:  # węzeł opakowany jak w danych Nuxt: ["Reactive", indeks]
    def __init__(self, v):
        self.v = v


def devalue(obj) -> list:
    arr = []

    def add(v):
        i = len(arr)
        arr.append(None)
        if isinstance(v, R):
            arr[i] = ["Reactive", add(v.v)]
        elif isinstance(v, dict):
            arr[i] = {k: add(x) for k, x in v.items()}
        elif isinstance(v, list):
            arr[i] = [add(x) for x in v]
        else:
            arr[i] = v
        return i

    add(obj)
    return arr


def hotspot(name, price, active=True):
    return {"id": 1, "ean": "590", "product": {"id": 2, "name": name, "price": price, "slug": "x"}, "isActive": active,
            "isAlcohol": False}


def dino_leaflet(lid, name, a, b, pages):
    return R({"id": lid, "name": name, "activeFrom": a, "activeTo": b, "pdf": {"file": "https://api.marketdino.pl/x.pdf"},
              "pages": [{"id": 10 + n, "no": n, "file": {"file": f"https://api.marketdino.pl/media/p{lid}_{n}.webp"},
                         "hotspots": hs} for n, hs in enumerate(pages, 1)]})


DINO_DATA = {"data": R({"leaflets-list": {"alcohol": [], "standard": [
    dino_leaflet(380, "Gazetka 50 / 2026", "2026-12-09 00:00:00", "2026-12-15 22:30:00", [
        [hotspot("Twaróg sernikowy President 1kg", "8.49"), hotspot("Jaja świeże M 30szt", "17.99"),
         hotspot("Filet dorsz czarny b/s Abramczyk 789/750g", "26.99")],
        [],
        [hotspot("Kiełbasa Zwyczajna", "17.99"), hotspot("Jabłko kg", "2.49"), hotspot("Zabawka klocki Rastar mix", "74.99"),
         hotspot("Filety mintaj b/s Superfish 1kg/800g", "9.99"), hotspot("Stary produkt 1kg", "1.00", active=False)],
    ]),
    dino_leaflet(381, "Katalog alkoholowy", "2026-12-07 00:00:00", "2026-12-13 20:30:00", [[hotspot("Wódka 0,5l", "29.99")]]),
    dino_leaflet(370, "Gazetka 49 / 2026", "2026-12-02 00:00:00", "2026-12-08 22:30:00", [[hotspot("Mleko 1l", "2.99")]]),
]}}), "prerenderedAt": 1}


def test_dino_split_package():
    assert dino.split_package("Twaróg sernikowy President 1kg") == ("Twaróg sernikowy President", "1 kg", "szt")
    assert dino.split_package("Filet dorsz czarny b/s Abramczyk 789/750g") == ("Filet dorsz czarny b/s Abramczyk", "750 g", "szt")
    assert dino.split_package("Kapusta kiszona Stan 1kg/800g") == ("Kapusta kiszona Stan", "800 g", "szt")
    assert dino.split_package("Cebula szt 1kg") == ("Cebula", "1 kg", "szt")
    assert dino.split_package("Napój energet. grizzly Black zero 0,5l puszka") == ("Napój energet. grizzly Black zero puszka", "0,5 l", "szt")
    assert dino.split_package("Woda niegaz. witamin wit+min 20% soku Oshee 0,555l")[1] == "0,555 l"
    assert dino.split_package("Jogurt naturalny 4x125g") == ("Jogurt naturalny", "4 x 125 g", "szt")
    assert dino.split_package("Jabłko kg") == ("Jabłko", None, "kg")
    assert dino.split_package("Kiełbasa Zwyczajna") == ("Kiełbasa Zwyczajna", None, "kg")  # wędliny na wagę
    assert dino.split_package("Ser Gouda 2 rodzaje") == ("Ser Gouda 2 rodzaje", None, "szt")


def test_dino_inline_nuxt_data():
    html = f'<html><script type="application/json" data-nuxt-data="nuxt-app" id="__NUXT_DATA__">{json.dumps(devalue(DINO_DATA))}</script></html>'
    lfs = dino.leaflets(FakeNet({"gazetki/lista/standard": html}), {}, TODAY)
    assert [(lf.id, lf.title, lf.valid_from, lf.valid_to) for lf in lfs] == [
        ("dino-380", "Dino: Gazetka 50 / 2026", dt.date(2026, 12, 9), dt.date(2026, 12, 15))]
    lf = lfs[0]
    assert lf.direct and [len(p.offers) for p in lf.pages] == [3, 0, 4]
    assert lf.pages[0].view_url == "https://api.marketdino.pl/media/p380_1.webp"
    tw, jaja, dorsz = lf.pages[0].offers
    assert (tw["name"], tw["package"], tw["price"], tw["regular_price"]) == ("Twaróg sernikowy President", "1 kg", 8.49, None)
    assert jaja["package"] == "30 szt" and dorsz["package"] == "750 g"
    kielbasa, jablko, zabawka, mintaj = lf.pages[2].offers
    assert (kielbasa["price_per"], jablko["name"], jablko["price_per"]) == ("kg", "Jabłko", "kg")
    assert zabawka["is_food"] is False
    assert offer(mintaj, "dino")["ingredient"] == "ryba_biala"
    assert offer(jaja, "dino")["ingredient"] == "jajka"


def test_dino_payload_fallback():
    html = '<html><a href="/gazetki/lista/standard">Gazetki</a><link rel="modulepreload" href="/gazetki/lista/standard/_payload.json?f851a130-b146-4f77-83fb-ad28487d9305"></html>'
    net = FakeNet({"_payload.json": devalue(DINO_DATA), "gazetki/lista/standard": html})
    lfs = dino.leaflets(net, {}, TODAY)
    assert [lf.id for lf in lfs] == ["dino-380"]
    assert net.asked[-1] == "https://marketdino.pl/gazetki/lista/standard/_payload.json?f851a130-b146-4f77-83fb-ad28487d9305"


# ------------------------------------------------------------------ wspólne

def test_non_food_filter():
    for name in ["Mydło w kostce Palmolive", "Płyn do naczyń Ludwik", "Płyn uniwersalny morski Liff", "Karma dla kota Whiskas",
                 "Kiełbasa dla psów Bobik", "Zestaw Winter Dreams Nivea", "Zestaw Head & Shoulders + Old Spice", "Poinsecja",
                 "Pomadki do ust Nivea", "Produkty do włosów Skrzypovita", "Zabawka klocki Rastar mix", "Serwetki",
                 "Pierogownica plastikowa 9cm", "Papier do pieczenia w arkuszach Liff 38x42cm", "Rękaw do pieczenia Stella 5m",
                 "Kapsułki do zmywarki Finish", "Suplement diety wit. D 2000 j.m. Vitrum D3", "Tabletki musujące Vita Fizz Forte",
                 "Zestaw prezentowy Fiołek", "Kapsułki Witamina C 1000mg Eubioco"]:
        assert looks_non_food(name), name
    for name in ["Warzywa na patelnię Hortex", "Ocet balsamiczny", "Krem do smarowania orzechowy", "Jogurt naturalny w kubku",
                 "Przyprawa uniwersalna Kucharek", "Świeży filet z kurczaka", "Piwo Żubr", "Ozdoby cukrowe do ciast",
                 "Kawa kapsułki Dolce Gusto Nescafe", "Proszek do pieczenia Gellwe"]:
        assert not looks_non_food(name), name


def test_alcohol_is_left_out():
    for name in ["Piwo Żubr", "Piwo Lech Free smoczy owoc 0% puszka", "Wszystkie piwa w butelce bezzwrotnej",
                 "Napój piwny Garage hard lemo 4,5% but. bzzw.", "Piwo lub napój piwny Heineken Ultimate 0,0%",
                 "Wino czerwone Carlo Rossi", "Wódka 0,5l", "Nalewka Soplica", "Miód pitny trójniak", "Grzaniec galicyjski"]:
        assert is_alcohol(name), name
    for name in ["Czekoladki Jamaica Rum RITTER SPORT", "Herbatka grzaniec malinowy Loyd", "Paluszki piwne Morliny",
                 "Przyprawa do piernika i grzanego wina Gellwe", "Delicje Szampańskie", "Winogrona białe", "Ocet winny",
                 "Napój niegaz. z nutą jabłka Żywiec Zdrój", "Woda Żywiec Zdrój", "Szynka w winie", "Napój musujący Piccolo",
                 "Imbir", "Rumianek", "Kwas chlebowy", "Majonez Winiary", "Pieczarki", "Pizza Guseppe"]:
        assert not is_alcohol(name), name


def test_matcher_exclusions_found_in_new_stores():
    cases = {
        "Pstrąg/łosoś w galarecie Targ Rybny mix": None,
        "Kwas chlebowy": None,
        "Piwo Warka radler cytryna 0% puszka": None,
        "Pasztet drobiowy pomidor Profi": None,
        "Pasztet wieprzowy Podlaski Drosed": None,  # "podlaski" to też ser, ale pasztet nie jest serem żółtym
        "Ser Podlaski Mlekpol": "ser_zolty",
        "Bagietka czosnkowa": None,
        "Filety mintaj b/s Superfish": "ryba_biala",
        "Łosoś atlantycki filet ze skórą SuperFish": "losos",
        "Chleb pszeniczny z zakwasem": "chleb",
        "Cytryna siatka": "cytryna",
    }
    for name, want in cases.items():
        assert M.match(name)[0] == want, name


def test_grams_and_millilitres_are_interchangeable():
    # Śmietana bywa w gramach, a składnik liczymy w ml (i odwrotnie): gęstość ~1, więc cena za g = cena za ml
    assert abs(unit_price({"package": "200 g", "price_per": "szt"}, 2.29, ING["smietana"]) - 2.29 / 200) < 1e-9
    o = offer({"name": "Śmietana 18% OSM Piątnica", "package": "200 g", "price": 2.29, "price_per": "szt"}, "dino")
    assert o["ingredient"] == "smietana" and o["pack_qty"] == 200


# ------------------------------------------------------------------ Żabka (tu tylko lista gazetek, ceny czyta model)

def zabka_net(new):
    """Strona gazetki w tygodniu zmiany: osadzone są dwie, a stara jest już skasowana."""
    def gone(url):
        raise requests.HTTPError(f"404 Client Error: Not Found for url: {url}")
    html = "".join(f'<iframe src="https://gazetka.zabka.pl/gazetka-promocyjna-{w}-2026/?publitas_embed=maximized"></iframe>' for w in ("49-50", "51-52"))
    return FakeNet({"www.zabka.pl/gazetka-promocyjna": html, "www.zabka.pl/gazetka-spozywcza": "<p>przerwa</p>",
                    "49-50": gone, "51-52": new or gone})


def test_zabka_takes_the_new_leaflet_next_to_a_deleted_one():
    page = {"number": 1, "text": "Informacja handlowa obowiązuje\n\nod 16.12 do 29.12.2026 r.", "images": {"at1600": "/1/a.jpg"}}
    lf, = zabka.leaflets(zabka_net([{"pages": [page]}]), {}, dt.date(2026, 12, 19))
    assert (lf.id, lf.valid_from, lf.valid_to) == ("zabka-gazetka-promocyjna-51-52-2026", dt.date(2026, 12, 16), dt.date(2026, 12, 29))
    assert lf.pages[0].image_url == "https://view.publitas.com/1/a.jpg"


def test_zabka_reports_an_error_when_no_leaflet_opens():  # pipeline zostawia wtedy poprzednie oferty
    with pytest.raises(requests.HTTPError):
        zabka.leaflets(zabka_net(None), {}, dt.date(2026, 12, 19))
