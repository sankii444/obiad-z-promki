"""Cały odczyt (pipeline/run.py) w warunkach serwera GitHuba: bez modelu, tylko część sklepów, reszta z poprzedniego pliku."""
import datetime as dt
import json
import pathlib
import shutil

import pytest

from pipeline import conditions, run
from pipeline.net import Leaflet, Page
from pipeline.sources import dino

ROOT = pathlib.Path(__file__).resolve().parents[1]
TODAY = dt.date.today()
OLD = (TODAY - dt.timedelta(days=2)).isoformat() + "T09:35"
PAGE = json.loads((pathlib.Path(__file__).parent / "dino_ocr.json").read_text(encoding="utf-8"))["41"]
ROWS = [([[a, b], [c, b], [c, d], [a, d]], t) for a, b, c, d, t in PAGE]
BROKUL, USZKA, PIZZA = ("Brokuł róża Mroźny Ogród 600g", 4.49), ("Kasza jęczmienna 400g", 2.49), ("Pizza na ostro z boczkiem Proste Historie 400g", 9.99)


def leaflet(store, *products):
    offers = [dino.to_raw({"product": {"name": n, "price": str(p)}, "isActive": True}) for n, p in products]
    return Leaflet(store=store, id=f"{store}-1", title=f"{store}: gazetka", url="https://example.com", valid_from=TODAY,
                   valid_to=TODAY + dt.timedelta(days=5), direct=True,
                   pages=[Page(1, image_url="https://example.com/1.webp", offers=offers)])


@pytest.fixture
def server(tmp_path, monkeypatch):
    """Folder projektu z config.json i składnikami; update(sklep=[gazetki] albo wyjątek) robi aktualizację i zwraca plik."""
    data = tmp_path / "app" / "data"
    data.mkdir(parents=True)
    shutil.copy(ROOT / "config.json", tmp_path)
    shutil.copy(ROOT / "app/data/ingredients.json", data)
    monkeypatch.setattr(run, "ROOT", tmp_path)
    monkeypatch.setattr(run, "DATA", data)
    monkeypatch.setattr(run, "load_original", lambda page, net: b"obraz")
    monkeypatch.setattr(conditions.ocr, "available", lambda: True)
    monkeypatch.setattr(conditions.ocr, "recognize", lambda jpeg: ROWS)

    def update(**stores):
        for name, found in stores.items():
            def source(net, cfg, today, found=found):
                if isinstance(found, Exception):
                    raise found
                return found
            monkeypatch.setitem(run.AUTO, name, source)
        assert run.main(["--only", ",".join(stores), "--cache-only"]) == 0
        return json.loads((data / "offers.json").read_text(encoding="utf-8"))

    def age(**checked):
        """Poprzednia aktualizacja była dawno: podmienia czas sprawdzenia sklepów."""
        f = data / "offers.json"
        d = json.loads(f.read_text(encoding="utf-8"))
        for s, t in checked.items():
            d["stores"][s]["checked"] = t
        f.write_text(json.dumps(d), encoding="utf-8")
    update.age = age
    update.file = data / "offers.json"
    return update


def names(data, store="dino"):
    return {o["name"]: o for o in data["offers"] if o["store"] == store}


def test_new_products_get_conditions_from_ocr_and_unsure_ones_wait(server, capsys):
    d = names(server(dino=[leaflet("dino", BROKUL, USZKA, PIZZA)]))
    brokul = d["Brokuł róża Mroźny Ogród"]
    assert (brokul["price"], brokul["min_qty"], brokul["regular_price"], brokul["promo"]) == (4.49, 2, 6.09, True)
    assert "Kasza jęczmienna" not in d  # na stronie jej nie widać, więc nie wiadomo, czy cena nie wymaga kilku sztuk
    assert d["Pizza na ostro z boczkiem Proste Historie"]["min_qty"] == 1
    assert "1 nowych produktów czeka na odczyt" in capsys.readouterr().out


def test_page_is_read_until_everything_shown_from_it_is_known(server, monkeypatch):
    pages = []
    monkeypatch.setattr(conditions.ocr, "recognize", lambda jpeg: pages.append(1) or ROWS)
    unsure = ("Pizza na ostro z boczkiem Proste Historie 400g", 8.88)  # poza przepisami, takiej ceny na stronie nie ma
    for day in (1, 2):
        assert list(names(server(dino=[leaflet("dino", BROKUL, unsure)]))) == ["Brokuł róża Mroźny Ogród"]
        assert len(pages) == day
    # fajerwerków i nazw jeszcze nieocenionych (food.py) i tak nie pokazujemy, więc nie ma na co czekać
    server(dino=[leaflet("dino", BROKUL, ("Rakiety Kometa 12 szt.", 8.88), ("Nazwa bez oceny 100g", 8.88))])
    assert len(pages) == 2


def test_conditions_read_by_the_laptop_stay(server, monkeypatch):
    server(dino=[leaflet("dino", BROKUL)])
    data = json.loads(server.file.read_text(encoding="utf-8"))
    data["offers"][0].update(min_qty=4, mechanic="przy zakupie 4 szt.", regular_price=7.0)  # odczyt modelu na laptopie
    server.file.write_text(json.dumps(data), encoding="utf-8")
    monkeypatch.setattr(conditions.ocr, "recognize", lambda jpeg: pytest.fail("strona jest już znana"))
    after = server(dino=[leaflet("dino", BROKUL)])["offers"][0]
    assert (after["min_qty"], after["mechanic"], after["regular_price"]) == (4, "przy zakupie 4 szt.", 7.0)


def test_same_product_on_an_unread_and_a_read_page(server, monkeypatch):
    lf = leaflet("dino", BROKUL)
    lf.pages.append(Page(2, image_url="https://example.com/2.webp", offers=leaflet("dino", BROKUL).pages[0].offers))
    answers = iter([[], ROWS])  # pierwszej strony OCR nie odczytał, drugą tak
    monkeypatch.setattr(conditions.ocr, "recognize", lambda jpeg: next(answers))
    d = server(dino=[lf])["offers"]
    assert [(o["name"], o["min_qty"], o["page"]) for o in d] == [("Brokuł róża Mroźny Ogród", 2, 2)]


def test_checked_tells_which_stores_were_really_read(server):
    first = server(dino=[leaflet("dino", BROKUL)], netto=[leaflet("netto", BROKUL)], aldi=[leaflet("aldi", BROKUL)])
    assert {s["checked"][:10] for s in first["stores"].values()} == {TODAY.isoformat()}
    server.age(dino=OLD, netto=OLD, aldi=OLD)
    after = server(dino=[leaflet("dino", BROKUL, PIZZA)], netto=ConnectionError("brak sieci"))
    checked = {s: v["checked"] for s, v in after["stores"].items()}
    assert checked["dino"] == after["generated_at"]
    assert checked["netto"] == OLD and after["stores"]["netto"]["error"]  # nie odpowiedział
    assert checked["aldi"] == OLD                                        # nikt go teraz nie czytał
    assert len(names(after)) == 2 and len(names(after, "netto")) == 1 and len(names(after, "aldi")) == 1


def test_file_has_the_same_format_on_every_system(server):
    server(dino=[leaflet("dino", BROKUL)])
    raw = server.file.read_bytes()
    assert raw.count(b"\r\n") == raw.count(b"\n") > 10
