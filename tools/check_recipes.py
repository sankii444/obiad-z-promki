"""Sprawdza przepisy i (z --merge) scala szkice z tools/drafts do app/data/recipes.json.

Użycie:
  python tools/check_recipes.py            # sprawdź app/data/recipes.json
  python tools/check_recipes.py --merge    # scal szkice + sprawdź
  python tools/check_recipes.py --list     # zwięzły podgląd wszystkich przepisów
"""
import json
import pathlib
import re
import sys
import unicodedata

sys.stdout.reconfigure(encoding="utf-8")
ROOT = pathlib.Path(__file__).resolve().parents[1]
REC = ROOT / "app" / "data" / "recipes.json"
ING = json.loads((ROOT / "app" / "data" / "ingredients.json").read_text(encoding="utf-8"))
ITEMS = {i["id"]: i for i in ING["items"]}

# rozsądne widełki ilości na 2 porcje (w jednostce bazowej)
LIMITS = {"g": (3, 1500), "ml": (5, 1500), "szt": (0.25, 12)}


def slug(s):
    s = unicodedata.normalize("NFKD", s.translate(str.maketrans("łŁ", "lL"))).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")


def cost(r):
    total = 0.0
    for x in r["ingredients"]:
        it = ITEMS.get(x["id"])
        if not it or not isinstance(x.get("qty"), (int, float)):
            continue
        total += x["qty"] * it["pack"]["price"] / it["pack"]["qty"]
    return total


def check(recipes):
    problems = []
    ids = set()
    for r in recipes:
        p = []
        if r["id"] in ids:
            p.append("powtórzone id")
        ids.add(r["id"])
        if not (5 <= int(r.get("time", 0)) <= 60):
            p.append(f"czas {r.get('time')}")
        if r.get("servings") != 2:
            p.append(f"porcje {r.get('servings')}")
        if r.get("diet") not in ("mieso", "ryba", "wege"):
            p.append(f"dieta {r.get('diet')}")
        if not set(r.get("meal", [])) <= {"obiad", "kolacja"} or not r.get("meal"):
            p.append(f"posiłek {r.get('meal')}")
        if not (3 <= len(r.get("steps", [])) <= 10):
            p.append(f"kroków {len(r.get('steps', []))}")
        for x in r.get("ingredients", []):
            it = ITEMS.get(x.get("id"))
            if not it:
                p.append(f"nieznany składnik {x.get('id')}")
                continue
            lo, hi = LIMITS[it["unit"]]
            q = x.get("qty")
            if not isinstance(q, (int, float)) or not (lo <= q <= hi):
                p.append(f"{x['id']} qty={q}{it['unit']}")
        if r.get("diet") == "wege":
            meat = [x["id"] for x in r["ingredients"] if ITEMS.get(x["id"], {}).get("cat") in ("mieso", "ryby")]
            if meat or any(x["id"] == "tunczyk" for x in r["ingredients"]):
                p.append(f"wege z mięsem/rybą: {meat}")
        if p:
            problems.append((r["id"], p))
    return problems


def merge():
    """Dopisuje na końcu recipes.json przepisy ze szkiców, których tam jeszcze nie ma (po id).

    Przepisy, które już są w recipes.json, zostają bez zmian: część ma ręczne poprawki
    (np. 4 przepisy z pierwszej partii), których nie ma w szkicach.
    """
    out = json.loads(REC.read_text(encoding="utf-8"))["recipes"] if REC.exists() else []
    seen = {r["id"] for r in out}
    added = 0
    for f in sorted((ROOT / "tools" / "drafts").glob("batch_*.json")):
        for r in json.loads(f.read_text(encoding="utf-8"))["recipes"]:
            r["id"] = slug(r.get("id") or r["name"])
            if r["id"] in seen:
                continue
            seen.add(r["id"])
            for x in r["ingredients"]:
                x.setdefault("optional", False)
            out.append(r)
            added += 1
    REC.write_text(json.dumps({"version": 1, "recipes": out}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"dopisano {added} nowych przepisów, razem {len(out)} -> {REC}")


def main():
    if "--merge" in sys.argv:
        merge()
    recipes = json.loads(REC.read_text(encoding="utf-8"))["recipes"]
    if "--list" in sys.argv:
        for r in recipes:
            ing = ", ".join(f"{x['id']}:{x['qty']:g}{'?' if x.get('optional') else ''}" for x in r["ingredients"])
            print(f"[{r['time']:>2}min {cost(r):5.1f}zł {r['diet'][:4]} {'/'.join(m[0] for m in r['meal'])}] {r['name']} :: {ing} | szafka: {', '.join(r.get('pantry', []))}")
    probs = check(recipes)
    for rid, p in probs:
        print("PROBLEM", rid, "->", "; ".join(p))
    costs = sorted(cost(r) / 2 for r in recipes)
    print(f"{len(recipes)} przepisów, problemów: {len(probs)}; koszt porcji (ceny bazowe): min {costs[0]:.2f} / mediana {costs[len(costs)//2]:.2f} / max {costs[-1]:.2f} zł")


if __name__ == "__main__":
    main()
