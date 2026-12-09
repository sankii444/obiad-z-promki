"""Szkicuje przepisy przez lokalny OmniRoute (model `auto`) na podstawie listy dań.

Użycie:  .venv\\Scripts\\python tools\\draft_recipes.py [plik_z_daniami.txt]
Wynik:   tools/drafts/batch_XX.json  (potem: python tools/merge_recipes.py)

Szkice zawsze trzeba sprawdzić (tools/check_recipes.py) — model potrafi się pomylić.
"""
import concurrent.futures as cf
import json
import pathlib
import re
import sys
import time

import requests

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "tools" / "drafts"
LLM_URL = "http://127.0.0.1:20128/v1/chat/completions"

DISHES = """
Spaghetti bolognese | obiad
Makaron carbonara z boczkiem | obiad
Makaron z kurczakiem i szpinakiem w sosie śmietanowym | obiad
Makaron z tuńczykiem w sosie pomidorowym | obiad, kolacja
Makaron z cukinią, czosnkiem i fetą | obiad, kolacja | wege
Penne z pesto i kurczakiem | obiad
Zapiekanka makaronowa z brokułem i serem | obiad | wege
Łazanki z kapustą i kiełbasą | obiad
Makaron z pieczarkami w sosie śmietanowym | obiad | wege
Tortellini w sosie pomidorowym z mozzarellą | obiad, kolacja | wege
Kurczak curry z mleczkiem kokosowym i ryżem | obiad
Ryż smażony z jajkiem i warzywami | obiad, kolacja | wege
Kurczak w sosie słodko-kwaśnym z ryżem | obiad
Kurczak teriyaki z ryżem i brokułem | obiad
Risotto z pieczarkami | obiad | wege
Kasza gryczana z pieczarkami, cebulą i jajkiem sadzonym | obiad | wege
Pulpety w sosie pomidorowym z kaszą | obiad
Dal z czerwonej soczewicy z ryżem | obiad | wege
Curry z ciecierzycy i szpinaku z ryżem | obiad | wege
Chili con carne z ryżem | obiad
Kotlety mielone z ziemniakami i mizerią | obiad
Pieczone udka z kurczaka z ziemniakami z jednej blachy | obiad
Placki ziemniaczane ze śmietaną | obiad, kolacja | wege
Leczo z kiełbasą i cukinią | obiad, kolacja
Gulasz z kiełbasy z papryką i ziemniakami | obiad
Szybka fasolka po bretońsku | obiad
Kapusta zasmażana z kiełbasą i ziemniakami | obiad
Ryba w panierce z ziemniakami i surówką z marchewki | obiad
Łosoś z piekarnika z ryżem i brokułem | obiad
Kurczak z warzywami z jednej blachy | obiad
Shakshuka z pieczywem | kolacja, obiad | wege
Omlet z warzywami i serem | kolacja | wege
Wrapy z kurczakiem i warzywami | kolacja, obiad
Quesadilla z fasolą, kukurydzą i serem | kolacja | wege
Pizza na tortilli z szynką i pieczarkami | kolacja
Zapiekanki z bagietki z pieczarkami i serem | kolacja | wege
Tosty z szynką i serem z sałatką z pomidorów | kolacja
Jajecznica z kiełbasą i pomidorami z pieczywem | kolacja
Sałatka z kurczakiem w stylu cezar | kolacja, obiad
Sałatka grecka z fetą i pieczywem | kolacja | wege
Zupa pomidorowa z makaronem | obiad
Zupa krem z brokułu z grzankami | obiad, kolacja | wege
Zupa ogórkowa z ziemniakami | obiad
Krem z czerwonej soczewicy i marchewki | obiad, kolacja | wege
Pierogi ze sklepu podsmażane z cebulką i boczkiem | obiad, kolacja
Leniwe pierogi z masłem i bułką tartą | obiad, kolacja | wege
Naleśniki z twarogiem | kolacja, obiad | wege
Placki z cukinii z sosem czosnkowym | kolacja, obiad | wege
Kopytka lub gnocchi z masłem, szpinakiem i serem | obiad, kolacja | wege
Domowe burgery z mięsa mielonego | obiad, kolacja
Gyros z kurczaka w tortilli z sosem czosnkowym | obiad, kolacja
Makaron z krewetkami, czosnkiem i natką | obiad, kolacja
Kotlety z ciecierzycy z sosem jogurtowym | obiad | wege
Frittata ziemniaczana z cebulą | kolacja, obiad | wege
Ryż z kurczakiem i mrożonymi warzywami z jednej patelni | obiad
Zapiekanka ziemniaczana z boczkiem i serem | obiad
"""

SCHEMA_HINT = """{
 "recipes": [
  {
   "id": "slug-bez-polskich-znakow",
   "name": "Nazwa dania",
   "meal": ["obiad"] lub ["kolacja"] lub ["obiad","kolacja"],
   "diet": "mieso" | "ryba" | "wege",
   "time": łączny czas w minutach (liczba całkowita, max 60, realistycznie),
   "servings": 2,
   "level": "łatwe" | "średnie",
   "emoji": jedno emoji,
   "tags": ["krótkie tagi np. makaron, jednogarnkowe, meal-prep, piekarnik"],
   "ingredients": [
     {"id": "ID z listy", "qty": liczba w jednostce bazowej składnika, "amount": "ilość po ludzku, np. 1 cebula (ok. 120 g)", "optional": false}
   ],
   "pantry": ["olej", "sól", "pieprz", ...],
   "steps": ["Krok 1 ...", "Krok 2 ..."],
   "tip": "jedna praktyczna rada dla studenta (oszczędność, zamiennik, przechowywanie)"
  }
 ]
}"""


def ingredient_table():
    data = json.loads((ROOT / "app" / "data" / "ingredients.json").read_text(encoding="utf-8"))
    rows = []
    for it in data["items"]:
        extra = f", 1 szt ≈ {it['piece']} g" if it.get("piece") else ""
        rows.append(f"- {it['id']}: {it['name']} (jednostka: {it['unit']}{extra})")
    return "\n".join(rows)


def make_prompt(dishes):
    lines = "\n".join(f"{i+1}. {d}" for i, d in enumerate(dishes))
    return f"""Piszesz przepisy do darmowej aplikacji dla studentów: tanie, smaczne obiady i kolacje z promocji w dyskontach.
Napisz po jednym przepisie dla każdego dania z listy (format linii: nazwa | posiłek | ewentualnie wege):
{lines}

Wymagania:
- Realistyczny łączny czas przygotowania (krojenie + gotowanie) NAJWYŻEJ 60 minut; podaj uczciwie.
- 2 porcje, sprzęt studenta: kuchenka, jeden garnek/patelnia, ewentualnie piekarnik.
- Płatne składniki WYŁĄCZNIE z poniższej listy (pole "id" musi być dokładnie jednym z ID). Ilość "qty" podawaj w jednostce bazowej tego składnika (g, ml albo szt). Dla jajek, tortilli, bułek, bagietki, cytryny i sałaty jednostka to sztuki.
- Rzeczy z szafki (nie liczymy ich ceny) wpisz tylko do "pantry": sól, pieprz, olej, oliwa, cukier, mąka, bułka tarta, kostka rosołowa, suszone przyprawy i zioła, ocet, ketchup, musztarda, miód, woda, chili, curry, kurkuma, papryka mielona, oregano, majeranek, natka/koperek suszony.
- Nie używaj składników spoza listy i spoza szafki. Jeśli danie zwykle tego wymaga, zaproponuj zamiennik z listy.
- Kroki: 4–9 krótkich, konkretnych kroków po polsku, z czasami (np. "smaż 5 minut"). Bez lania wody.
- Porcje i ilości jak dla dwóch głodnych osób (np. 200 g suchego makaronu na 2 porcje, 150 g ryżu na 2 porcje, 300 g mięsa na 2 porcje).

Lista składników (id: nazwa (jednostka)):
{ingredient_table()}

Zwróć WYŁĄCZNIE poprawny JSON w formacie:
{SCHEMA_HINT}"""


def parse_json(text):
    text = text.strip()
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if m:
        text = m.group(1)
    start = text.find("{")
    end = text.rfind("}")
    return json.loads(text[start:end + 1])


def draft(batch_no, dishes, attempts=4):
    out = OUT / f"batch_{batch_no:02d}.json"
    if out.exists():
        return f"batch {batch_no}: już jest"
    body = {
        "model": "auto",
        "messages": [{"role": "user", "content": make_prompt(dishes)}],
        "max_tokens": 32000,
        "temperature": 0.4,
    }
    last = None
    for a in range(attempts):
        try:
            r = requests.post(LLM_URL, json=body, timeout=600)
            j = r.json()
            if "choices" not in j:
                raise RuntimeError(str(j)[:300])
            data = parse_json(j["choices"][0]["message"]["content"])
            n = len(data.get("recipes", []))
            if n < len(dishes) - 1:
                raise RuntimeError(f"za mało przepisów: {n}/{len(dishes)}")
            out.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
            return f"batch {batch_no}: {n} przepisów ({j.get('model')})"
        except Exception as e:  # noqa: BLE001 - retry on anything
            last = e
            time.sleep(10 * (a + 1))
    return f"batch {batch_no}: BŁĄD {last}"


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    src = sys.argv[1] if len(sys.argv) > 1 else None
    text = pathlib.Path(src).read_text(encoding="utf-8") if src else DISHES
    dishes = [l.strip() for l in text.splitlines() if l.strip()]
    batches = [dishes[i:i + 7] for i in range(0, len(dishes), 7)]
    with cf.ThreadPoolExecutor(max_workers=3) as ex:
        for msg in ex.map(lambda p: draft(p[0] + 1, p[1]), enumerate(batches)):
            print(msg, flush=True)


if __name__ == "__main__":
    main()
