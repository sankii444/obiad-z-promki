"""Dopasowuje oferty z app/data/offers.json do podanych składników na miejscu, bez pobierania gazetek.

Nowy składnik (albo zmiana jego kw / not / ready_ok w app/data/ingredients.json) trafia do ofert dopiero przy
następnej codziennej aktualizacji. Ten skrypt dopasowuje wszystkie dzisiejsze oferty od nowa, tak jak zrobi to
pipeline (pipeline/offers.py ingredient_fields i is_promo), i zapisuje tylko zmiany, w których przed albo po
występuje któryś z podanych składników. Inne różnice dopasowania tylko wypisuje (do przejrzenia).

Ograniczenie: zapisana oferta nie ma tekstu ceny jednostkowej z gazetki (unit_price_text), więc cena za jednostkę
liczy się tylko z ceny, opakowania i „za kg”. Gdy wyjdzie pusta, oferta jest dopasowana, ale bez ceny jednostkowej
(w aplikacji widać ją w Promocjach, a koszt przepisów jej nie używa) — jutrzejsza aktualizacja policzy ją w pełni.

Użycie:
  python tools/dopasuj_oferty.py bataty maslo_orzechowe            # podgląd zmian
  python tools/dopasuj_oferty.py bataty maslo_orzechowe --write    # zapis
Nie zapisuj, gdy istnieje logs/daily.lock (trwa codzienna aktualizacja ofert).
"""
import json
import pathlib
import sys

sys.stdout.reconfigure(encoding="utf-8")
ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from pipeline.offers import ingredient_fields, is_promo, mechanic, revealed  # noqa: E402
from pipeline.textnorm import IngredientMatcher, norm  # noqa: E402


def main(argv):
    write = "--write" in argv
    ids = {a for a in argv if not a.startswith("--")}
    items = json.loads((ROOT / "app/data/ingredients.json").read_text(encoding="utf-8"))["items"]
    ingredients = {i["id"]: i for i in items}
    unknown = sorted(ids - set(ingredients))
    if not ids or unknown:
        print(f"Podaj id składników z app/data/ingredients.json (nieznane: {', '.join(unknown) or '-'})")
        return 2
    if write and (ROOT / "logs/daily.lock").exists():
        print("Trwa codzienna aktualizacja ofert (logs/daily.lock) — spróbuj później")
        return 3
    matcher = IngredientMatcher(items)
    path = ROOT / "app/data/offers.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    changed, other, marked = [], [], []
    for o in data["offers"]:
        full = f"{o['name']} {o['brand']}" if o.get("brand") and norm(o["brand"]) not in norm(o["name"]) else o["name"]
        raw = {k: o.get(k) for k in ("price", "price_per", "package", "mechanic")}
        new_id, upr, base, pack_qty = ingredient_fields(raw, full, o.get("price"), matcher, ingredients)
        old_id = o.get("ingredient")
        if old_id not in ids and new_id not in ids:
            if new_id != old_id:
                other.append((o["store"], o["name"], old_id, new_id))
            continue
        if new_id == old_id and upr is None and o.get("unit_price") is not None:
            continue  # ten sam składnik, a tu ceny jednostkowej nie da się policzyć: zostaje ta z gazetki
        promo = is_promo(o.get("discount"), mechanic(o.get("mechanic")), upr, base)
        before = {k: o.get(k) for k in ("ingredient", "unit_price", "pack_qty", "promo")}
        after = {"ingredient": new_id, "unit_price": round(upr, 6) if upr else None, "pack_qty": pack_qty, "promo": promo}
        if before != after:
            o.update(after)
            changed.append((o["store"], o["name"], o.get("package"), o.get("price"), o["valid_from"], o["valid_to"], before, after))

    for o in data["offers"]:  # „Nie jem” z nazwy produktu (NAME_REVEALS): zawsze dla wszystkich ofert
        full = f"{o['name']} {o['brand']}" if o.get("brand") else o["name"]
        new = revealed(full, ingredients.get(o.get("ingredient")))
        if new != o.get("contains", []):
            marked.append((o["store"], o["name"], o.get("ingredient"), o.pop("contains", []), new))
            if new:
                o["contains"] = new

    print(f"Skład z nazwy („Nie jem”): {len(marked)} zmian")
    for c in marked:
        print("  +", c)
    print(f"Zmienione oferty ({', '.join(sorted(ids))}): {len(changed)}")
    for c in changed:
        print("  *", c[:6])
        print("     przed:", c[6])
        print("     po:   ", c[7])
    # Zwykle to oferty, które pipeline policzył z tekstu ceny jednostkowej z gazetki (tu go nie ma) i odrzucił za
    # cenę albo dopasował inaczej, rzadziej świeże zmiany kw/not innych składników. Do przejrzenia, nie do zapisu.
    print(f"Inne różnice dopasowania (nie zapisuję; zwykle brak tekstu ceny jednostkowej z gazetki): {len(other)}")
    for c in other:
        print("  ~", c)
    if write and (changed or marked):
        # tak jak pipeline/run.py: write_text na Windows daje CRLF, jak w repozytorium
        path.write_text(json.dumps(data, ensure_ascii=False, indent=0), encoding="utf-8")
        print("Zapisano", path)
    elif changed or marked:
        print("To był podgląd — dopisz --write, żeby zapisać")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
