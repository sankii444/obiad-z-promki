"""Zdjęcia dań z tools/zdjecia_dan.py: lista w app/data/photos.json zgadza się z plikami i przepisami."""
import json
import pathlib

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[1]
DANIA = ROOT / "app" / "img" / "dania"
IDS = json.loads((ROOT / "app" / "data" / "photos.json").read_text(encoding="utf-8"))["ids"]
RECIPES = {r["id"] for r in json.loads((ROOT / "app" / "data" / "recipes.json").read_text(encoding="utf-8"))["recipes"]}


def test_lista_tylko_istniejacych_przepisow():
    assert len(IDS) == len(set(IDS))
    assert set(IDS) <= RECIPES, set(IDS) - RECIPES


def test_kazde_zdjecie_w_obu_rozmiarach():
    for i in IDS:
        assert Image.open(DANIA / f"{i}.webp").size == (960, 528), i
        assert Image.open(DANIA / f"{i}-m.webp").size == (192, 192), i


def test_brak_osieroconych_plikow():
    # plik po usuniętym przepisie albo zdjęcie spoza listy (aplikacja by go nie pokazała)
    names = {p.name.removesuffix("-m.webp").removesuffix(".webp") for p in DANIA.glob("*.webp")}
    assert names == set(IDS), names ^ set(IDS)


def test_lekkie_pliki():
    # 56 dań ma się mieścić w kilku MB; pojedyncze duże zdjęcie ok. 50-120 KB
    for i in IDS:
        assert (DANIA / f"{i}.webp").stat().st_size < 200_000, i
        assert (DANIA / f"{i}-m.webp").stat().st_size < 30_000, i
