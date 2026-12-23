"""Cały odczyt (pipeline/run.py) w warunkach serwera GitHuba: bez modelu, tylko część sklepów, reszta z poprzedniego pliku."""
import datetime as dt
import json
import pathlib
import shutil

import pytest

from pipeline import conditions, run
from pipeline import llm as llm_module
from pipeline.llm import LLMError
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


def no_model(*args, **kw):
    raise LLMError("bez modelu")


TEXT = "Brokuł róża, kasza jęczmienna"  # tekst strony wspomina składniki, więc strona idzie do odczytu modelem


@pytest.fixture
def model(server, monkeypatch):
    """Gazetki-obrazy (Biedronka) i udawany model. model.leaflet(id, *produkty): strona i ma produkt nr i (None = model
    jej nie odczytał); model(*gazetki, github=True): aktualizacja Biedronki, zwraca plik ofert."""
    pages, asked, models = {}, [], []

    def extract_page(self, jpeg, store, hint=None):
        url = jpeg.decode()
        asked.append(url)
        models.append(tuple(self.models))
        if pages[url] is None:
            raise LLMError("model nie odpowiedział")
        name, price = pages[url]
        return {"offers": [{"name": name, "price": price, "is_food": True}]}
    monkeypatch.setattr(run.VisionLLM, "extract_page", extract_page)
    monkeypatch.setattr(run.VisionLLM, "not_food", no_model)
    monkeypatch.setattr(run, "load_jpeg", lambda page, net: page.image_url.encode())

    def leaflet(lid, *products):
        urls = [f"https://example.com/{lid}/{i}.jpg" for i in range(1, len(products) + 1)]
        pages.update(zip(urls, products))
        return Leaflet(store="biedronka", id=lid, title=f"Biedronka: {lid}", url="https://example.com", valid_from=TODAY,
                       valid_to=TODAY + dt.timedelta(days=5), has_text=True,
                       pages=[Page(i, image_url=u, text=TEXT) for i, u in enumerate(urls, 1)])

    def update(*found, github=True):
        monkeypatch.setitem(run.AUTO, "biedronka", lambda net, cfg, today: list(found))
        asked.clear()
        assert run.main(["--only", "biedronka"] + (["--github"] if github else [])) == 0
        return json.loads(server.file.read_text(encoding="utf-8"))
    update.leaflet, update.pages, update.asked, update.models, update.file = leaflet, pages, asked, models, server.file
    return update


def marks(data):
    return {m["id"]: m.get("read") for m in data["stores"]["biedronka"]["leaflets"]}


def test_github_reads_with_the_model_only_leaflets_nobody_read(model):
    old = model.leaflet("stara", BROKUL, USZKA)
    assert marks(model(old, github=False)) == {"stara": True}  # laptop
    after = model(old, model.leaflet("nowa", ("Brokuł mrożony 450g", 3.99)))
    assert model.asked == ["https://example.com/nowa/1.jpg"]
    assert set(names(after, "biedronka")) == {BROKUL[0], USZKA[0], "Brokuł mrożony 450g"}
    assert marks(after) == {"stara": True, "nowa": True}
    cfg = json.loads((run.ROOT / "config.json").read_text(encoding="utf-8"))
    assert model.models[-1] == tuple(cfg["llm_github"]["models"])


def test_leaflet_read_in_part_is_read_again(model):
    lf = model.leaflet("nowa", BROKUL, None)  # drugiej strony model nie odczytał (np. skończył się dzienny limit)
    first = model(lf)
    assert marks(first) == {"nowa": False} and set(names(first, "biedronka")) == {BROKUL[0]}
    model.pages["https://example.com/nowa/2.jpg"] = USZKA
    again = model(lf)
    assert sorted(model.asked) == ["https://example.com/nowa/1.jpg", "https://example.com/nowa/2.jpg"]
    assert marks(again) == {"nowa": True} and set(names(again, "biedronka")) == {BROKUL[0], USZKA[0]}


def test_file_from_before_the_reading_marks(model):
    old = model.leaflet("stara", BROKUL)
    data = model(old, github=False)
    for m in data["stores"]["biedronka"]["leaflets"]:
        del m["read"]
    model.file.write_text(json.dumps(data), encoding="utf-8")
    assert set(names(model(old), "biedronka")) == {BROKUL[0]}
    assert model.asked == []  # są w pliku oferty z tej gazetki, więc uchodzi za odczytaną


def test_model_refusing_every_request_is_reported_on_github(server, monkeypatch):
    class Refused:
        status_code, text = 403, "API key not valid"
    monkeypatch.setattr(llm_module.requests, "post", lambda *a, **k: Refused())
    monkeypatch.setattr(llm_module.time, "sleep", lambda s: None)
    monkeypatch.setattr(run, "load_jpeg", lambda page, net: page.image_url.encode())
    lf = Leaflet(store="biedronka", id="b", title="Biedronka: b", url="https://example.com", valid_from=TODAY,
                 valid_to=TODAY + dt.timedelta(days=5), has_text=True,
                 pages=[Page(1, image_url="https://example.com/b/1.jpg", text=TEXT)])
    monkeypatch.setitem(run.AUTO, "biedronka", lambda net, cfg, today: [lf])
    monkeypatch.setitem(run.AUTO, "dino", lambda net, cfg, today: [leaflet("dino", BROKUL)])
    assert run.main(["--only", "biedronka,dino", "--github"]) == 4
    data = json.loads(server.file.read_text(encoding="utf-8"))
    assert list(names(data)) == ["Brokuł róża Mroźny Ogród"] and marks(data) == {"b": False}  # Dino zapisane mimo to
    assert run.main(["--only", "biedronka"]) == 0  # laptop: jak dotąd, błąd widać w logu


def test_on_github_dino_conditions_come_from_ocr_even_with_a_model(server, monkeypatch):
    monkeypatch.setattr(run.VisionLLM, "read_conditions", lambda *a, **k: pytest.fail("warunki cen Dino czyta OCR"))
    monkeypatch.setattr(run.VisionLLM, "not_food", no_model)
    monkeypatch.setitem(run.AUTO, "dino", lambda net, cfg, today: [leaflet("dino", BROKUL, USZKA)])
    assert run.main(["--only", "dino", "--github"]) == 0
    d = names(json.loads(server.file.read_text(encoding="utf-8")))
    assert d["Brokuł róża Mroźny Ogród"]["min_qty"] == 2 and "Kasza jęczmienna" not in d


def test_file_has_the_same_format_on_every_system(server):
    server(dino=[leaflet("dino", BROKUL)])
    raw = server.file.read_bytes()
    assert raw.count(b"\r\n") == raw.count(b"\n") > 10
