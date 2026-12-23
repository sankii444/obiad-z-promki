"""Pobiera aktualne gazetki, odczytuje oferty i zapisuje app/data/offers.json.

Uruchomienie (z folderu projektu):
    .venv\\Scripts\\python -m pipeline.run                 # wszystkie sklepy
    .venv\\Scripts\\python -m pipeline.run --only lidl     # jeden sklep
    .venv\\Scripts\\python -m pipeline.run --max-pages 10  # test: tylko pierwsze strony gazetek
    .venv\\Scripts\\python -m pipeline.run --list          # tylko lista gazetek, bez modelu
    .venv\\Scripts\\python -m pipeline.run --cache-only    # przebudowa z już odczytanych stron (np. po zmianie słów kluczowych)

Na serwerze GitHuba (tools/github_update.py): model z config.json llm_github (klucz w zmiennej GEMINI_API_KEY),
gazetek odczytanych już w całości nie czytamy drugi raz, a warunki cen Dino czyta OCR:
    python -m pipeline.run --github --only biedronka,dino
"""
from __future__ import annotations

import argparse
import collections
import concurrent.futures as cf
import datetime as dt
import json
import pathlib
import sys
import time
import traceback

from . import conditions, food
from .llm import LLMError, VisionLLM
from .net import Net, thumb
from .offers import build_offer, parse_range
from .sources import aldi, biedronka, dino, inbox, schwarz, tjek, zabka
from .textnorm import IngredientMatcher, norm

ROOT = pathlib.Path(__file__).resolve().parents[1]
DATA = ROOT / "app" / "data"
STORE_NAMES = {"biedronka": "Biedronka", "lidl": "Lidl", "aldi": "Aldi", "netto": "Netto", "dino": "Dino",
               "kaufland": "Kaufland", "stokrotka": "Stokrotka", "auchan": "Auchan", "zabka": "Żabka"}
AUTO = {"lidl": schwarz.lidl, "biedronka": biedronka.leaflets, "zabka": zabka.leaflets, "kaufland": schwarz.kaufland,
        "aldi": aldi.leaflets, "netto": tjek.netto, "dino": dino.leaflets}
MANUAL_NOTE = {
    "kaufland": "Strona Kauflandu blokuje roboty. Wklej link do gazetki (leaflets.kaufland.com) w config.json albo wrzuć PDF do inbox/kaufland.",
    "stokrotka": "Pliki gazetek Stokrotki są wyłączone dla robotów (robots.txt). Pobierz PDF ze stokrotka.pl i wrzuć do inbox/stokrotka.",
    "auchan": "Auchan udostępnia gazetki tylko przez prywatne API. Wrzuć PDF lub zdjęcia stron do inbox/auchan.",
}


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def select_pages(lf, matcher, llm, net, max_pages):
    pages = lf.pages[:max_pages] if max_pages else lf.pages
    if lf.has_text:
        keep = [p for p in pages if matcher.mentions_any(p.text or "")]
    else:
        keep = []
        for i in range(0, len(pages), 8):
            chunk = pages[i:i + 8]
            thumbs = [thumb(load_jpeg(p, net)) for p in chunk]
            try:
                picked = llm.triage(thumbs, STORE_NAMES[lf.store])
            except (LLMError, ValueError) as e:
                log(f"  selekcja stron {lf.title} {i + 1}-{i + len(chunk)} nieudana ({e}); biorę wszystkie")
                picked = list(range(1, len(chunk) + 1))
            keep += [chunk[n - 1] for n in picked]
    if not lf.dates_confirmed and pages and pages[0] not in keep:
        keep.insert(0, pages[0])  # okładka zwykle podaje okres ważności
    return keep


def note(status, lf, **fields):
    """Dopisuje pola do opisu gazetki w pliku (np. read: czy odczytano wszystkie wybrane strony)."""
    for meta in status.get(lf.store, {}).get("leaflets", []):
        if meta["id"] == lf.id:
            meta.update(fields)


def read_before(prev: dict, lf, today) -> tuple[dict, list] | None:
    """Gazetka odczytana w całości przy poprzedniej aktualizacji (laptop albo GitHub): jej opis i wciąż ważne oferty.
    Pliki sprzed pola "read" go nie mają: wtedy za odczytaną uchodzi gazetka, z której są oferty."""
    meta = next((m for m in prev.get("stores", {}).get(lf.store, {}).get("leaflets", []) if m.get("id") == lf.id), None)
    if meta is None:
        return None
    kept = [o for o in prev.get("offers", []) if o["store"] == lf.store and o.get("leaflet") == lf.title
            and o["valid_to"] >= today.isoformat()]
    return (meta, kept) if meta.get("read", bool(kept)) else None


def dedupe(offers):
    """Ten sam produkt z tej samej gazetki bywa na dwóch stronach (raz z ceną, raz bez; raz z marką w nazwie, raz obok):
    zostaw pełniejszy, a z równie pełnych ten z krótszą nazwą."""
    best = {}
    for o in offers:
        words = frozenset(norm(f"{o['name']} {o['brand'] or ''}").split())
        key = (o["store"], words, norm(o["package"] or ""), o["valid_from"], o["valid_to"])
        score = (o["price"] is not None, o["unit_price"] is not None, o["regular_price"] is not None, -len(o["name"]))
        if key not in best or score > best[key][0]:
            best[key] = (score, o)
    keep = {id(v[1]) for v in best.values()}
    return [o for o in offers if id(o) in keep]


def load_jpeg(page, net):
    if page.jpeg is None:
        page.jpeg = net.page_jpeg(page.image_url)
    return page.jpeg


def load_original(page, net):
    return net.get(page.image_url, timeout=120).content


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", help="lista sklepów po przecinku, np. lidl,zabka")
    ap.add_argument("--max-pages", type=int, default=0, help="limit stron na gazetkę (test)")
    ap.add_argument("--list", action="store_true", help="pokaż gazetki i wyjdź")
    ap.add_argument("--today", help="data odniesienia RRRR-MM-DD (domyślnie dziś)")
    ap.add_argument("--cache-only", action="store_true", help="bez wywołań modelu: tylko strony odczytane wcześniej")
    ap.add_argument("--github", action="store_true",
                    help="serwer GitHuba: model z llm_github, bez ponownego czytania gazetek, warunki cen przez OCR")
    args = ap.parse_args(argv)
    sys.stdout.reconfigure(encoding="utf-8")

    cfg = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
    today = dt.date.fromisoformat(args.today) if args.today else dt.date.today()
    only = set(args.only.split(",")) if args.only else None
    ing_items = json.loads((DATA / "ingredients.json").read_text(encoding="utf-8"))["items"]
    ingredients = {i["id"]: i for i in ing_items}
    matcher = IngredientMatcher(ing_items)
    net = Net(cfg["user_agent"], ROOT / "cache" / "img", cfg.get("min_request_interval_s", 1.0))
    llm_cfg = {**cfg["llm"], **cfg.get("llm_github", {})} if args.github else cfg["llm"]
    llm = VisionLLM(llm_cfg, ROOT / "cache" / "llm")
    llm.offline = args.cache_only
    max_pages = args.max_pages or cfg.get("max_pages_per_leaflet", 0)
    prev_path = DATA / "offers.json"
    prev = json.loads(prev_path.read_text(encoding="utf-8")) if prev_path.exists() else {}

    # ------------------------------------------------------------ 1. gazetki
    status, leaflets = {}, []
    manual = inbox.leaflets(ROOT / "inbox", today)
    for store, name in STORE_NAMES.items():
        scfg = cfg["stores"].get(store, {})
        if (only and store not in only) or not scfg.get("enabled", True):
            continue
        st = {"name": name, "mode": "auto" if store in AUTO else "manual", "leaflets": [], "error": None}
        found = []
        if store in AUTO:
            try:
                found = AUTO[store](net, scfg, today)
            except Exception as e:  # noqa: BLE001 - jeden sklep nie może zatrzymać reszty
                st["error"] = f"{type(e).__name__}: {e}"
                log(f"{name}: BŁĄD {st['error']}")
                traceback.print_exc()
        found += manual.get(store, [])
        if store == "kaufland" and not (scfg.get("links") or manual.get(store)):
            st["mode"] = "manual"
        if not found and store in MANUAL_NOTE:
            st["note"] = MANUAL_NOTE[store]
        st["leaflets"] = [{"id": lf.id, "title": lf.title, "url": lf.url, "valid_from": lf.valid_from.isoformat(),
                           "valid_to": lf.valid_to.isoformat(), "pages": len(lf.pages)} for lf in found]
        status[store] = st
        leaflets += found
        log(f"{name}: {len(found)} gazetek" + "".join(f"\n    - {lf.title} ({lf.valid_from:%d.%m}–{lf.valid_to:%d.%m}, {len(lf.pages)} str.)" for lf in found))
    if args.list:
        return 0

    # ------------------------------------------------------------ 2. wybór stron i odczyt
    tasks, results, selected, reused = [], {}, [], []
    for lf in leaflets:
        if lf.direct:  # Netto, Aldi, Dino: sklep podaje oferty wprost (warunki Dino doczytuje conditions.read_all)
            for p in lf.pages:
                results[(lf.id, p.number)] = {"offers": p.offers or []}
            log(f"{lf.title}: {sum(len(p.offers or []) for p in lf.pages)} ofert wprost ze strony sklepu")
            continue
        if args.github and (old := read_before(prev, lf, today)):
            meta, kept = old  # na serwerze limit modelu jest mały: dzień w dzień czytamy tylko nowe gazetki
            note(status, lf, valid_from=meta["valid_from"], valid_to=meta["valid_to"], read=True)
            reused += kept
            log(f"{lf.title}: odczytana wcześniej, {len(kept)} ofert z poprzedniego pliku")
            continue
        try:
            keep = select_pages(lf, matcher, llm, net, max_pages)
        except Exception as e:  # noqa: BLE001
            log(f"{lf.title}: nie udało się wybrać stron: {e}")
            note(status, lf, read=False)
            continue
        log(f"{lf.title}: do odczytu {len(keep)} z {len(lf.pages)} stron")
        selected.append((lf, keep))
        tasks += [(lf, p) for p in keep]

    def work(item):
        lf, p = item
        jpeg = load_jpeg(p, net)
        return llm.extract_page(jpeg, STORE_NAMES[lf.store], p.text if lf.has_text else None)

    done, skipped = 0, collections.Counter()  # skipped: strony sklepu, których bez modelu nie da się odczytać
    with cf.ThreadPoolExecutor(max_workers=llm_cfg.get("concurrency", 3)) as ex:
        futs = {ex.submit(work, t): t for t in tasks}
        for fut in cf.as_completed(futs):
            lf, p = futs[fut]
            done += 1
            try:
                results[(lf.id, p.number)] = fut.result()
            except Exception as e:  # noqa: BLE001
                if args.cache_only:
                    skipped[lf.store] += 1
                    continue
                log(f"  [{done}/{len(tasks)}] {lf.title} str. {p.number}: BŁĄD {e}")
                status[lf.store].setdefault("page_errors", 0)
                status[lf.store]["page_errors"] += 1
                continue
            if done % 5 == 0 or done == len(tasks):
                log(f"  odczytano {done}/{len(tasks)} stron (wywołań modelu: {llm.calls})")
    if skipped:
        log(f"  pominięto {skipped.total()} stron bez zapisanego odczytu (--cache-only)")
    for lf, keep in selected:  # read: false = przy następnej okazji gazetkę trzeba doczytać (tools/github_update.py)
        note(status, lf, read=all((lf.id, p.number) in results for p in keep))

    # Warunki cen ("przy zakupie 3 szt.") z obrazów stron sklepów, których dane ich nie mają (Dino). Po zwykłym
    # odczycie gazetek: ten ma pierwszeństwo w dziennym limicie modelu.
    known = {o["id"]: o for o in prev.get("offers", [])}

    def build(raw, lf, p):
        return build_offer(raw, store=lf.store, leaflet=lf, page=p, matcher=matcher, ingredients=ingredients)

    def all_known(lf, p):
        """Czy wszystko, co z tej strony pokazujemy, było już w poprzednim pliku (z warunkami cen)."""
        offers = [o for o in (build(raw, lf, p) for raw in conditions.food(p)) if o]
        return all(o["id"] in known for o in food.only_food(offers, llm, log=lambda *_: None))

    cond = conditions.read_all(leaflets, cfg["stores"], matcher, llm, lambda p: load_jpeg(p, net), STORE_NAMES,
                               load_original=lambda p: load_original(p, net), is_known=all_known,
                               workers=llm_cfg.get("concurrency", 3), ocr_first=args.github, log=log)
    for store, st in cond.items():
        log(f"{STORE_NAMES[store]}: warunki z obrazów - {st['read'] + st['ocr']} z {st['pages']} stron z produktami do przepisów,"
            f" uzupełnione oferty: {st['changed']}" + (f", przez OCR: {st['ocr']} stron" if st["ocr"] else "")
            + (f", znane z poprzedniej aktualizacji: {st['known']}" if st["known"] else "")
            + (f", błędy: {st['errors']}" if st["errors"] else "")
            + (f", odłożone na następną aktualizację: {st['left']}" if st["left"] else ""))
    if llm.calls or any(llm.failed.values()):
        log(f"  modele: {llm.usage()}")

    # ------------------------------------------------------------ 3. daty z okładek i oferty
    offers, seen, waiting = [], set(), set()
    for o in reused:
        if o["id"] not in seen:
            seen.add(o["id"])
            offers.append(o)
    for lf in leaflets:
        if not lf.dates_confirmed:
            for p in lf.pages[:3]:
                txt = (results.get((lf.id, p.number)) or {}).get("leaflet_valid_text")
                a, b = parse_range(txt, lf.valid_from)
                if a and b and b >= a and (b - a).days <= 45:
                    lf.valid_from, lf.valid_to = a, b
                    for meta in status[lf.store]["leaflets"]:
                        if meta["id"] == lf.id:
                            meta["valid_from"], meta["valid_to"] = a.isoformat(), b.isoformat()
                    break
        for p in lf.pages:
            data = results.get((lf.id, p.number))
            if not data:
                continue
            for raw in data.get("offers", []):
                try:
                    o = build(raw, lf, p)
                except Exception as e:  # noqa: BLE001
                    log(f"  pominięto ofertę {raw.get('name')}: {e}")
                    continue
                if not o or o["id"] in seen or o["valid_to"] < today.isoformat():
                    continue
                oid = o["id"]
                if lf.store in cond and raw.get("conditions_from") != "model":
                    o = conditions.without_model(o, known, raw.get("conditions_from"))
                    if not o:
                        waiting.add(oid)
                        continue
                seen.add(oid)
                offers.append(o)
    waiting -= seen  # ten sam produkt bywa na dwóch stronach, a odczytana jest jedna
    if waiting:
        log(f"  {len(waiting)} nowych produktów czeka na odczyt warunków ceny z obrazu strony")
    offers = dedupe(offers)

    # checked: kiedy ostatnio udało się przejrzeć gazetki sklepu. Aplikacja pokazuje to przy sklepach, które zostały
    # w tyle za resztą, a tools/github_update.py odświeża te, których dziś jeszcze nikt nie sprawdził.
    now = dt.datetime.now().isoformat(timespec="minutes")
    for store, st in status.items():
        st["checked"] = prev.get("stores", {}).get(store, {}).get("checked") if st["error"] or skipped[store] else now

    # Poprzednie oferty sklepów, których tym razem nie udało się pobrać, zostają (jeśli wciąż ważne).
    if prev:
        for store, st in status.items():
            if st.get("error") and not st["leaflets"]:
                kept = [o for o in prev.get("offers", []) if o["store"] == store and o["valid_to"] >= today.isoformat()]
                offers += kept
                if kept:
                    st["stale"] = True
                    st["leaflets"] = [l for l in prev.get("stores", {}).get(store, {}).get("leaflets", [])]
        if only:  # przy --only zachowaj pozostałe sklepy z poprzedniego pliku
            for store, st in prev.get("stores", {}).items():
                if store not in status:
                    status[store] = st
                    offers += [o for o in prev.get("offers", []) if o["store"] == store and o["valid_to"] >= today.isoformat()]

    offers = food.only_food(offers, llm, log=log)  # fajerwerki i kwiaty z gazetek Netto, Dino i Aldi
    offers.sort(key=lambda o: (o["store"], o["ingredient"] or "~", o["name"]))
    matched = sum(1 for o in offers if o["ingredient"])
    if not offers and prev:
        still_valid = [o for o in prev.get("offers", []) if o["valid_to"] >= today.isoformat()]
        if still_valid:  # np. brak sieci albo wszystkie modele niedostępne: nie kasuj działających danych
            log(f"Brak nowych ofert, a poprzedni plik ma {len(still_valid)} wciąż ważnych - zostawiam go bez zmian.")
            return 3
    out = {"generated_at": now, "today": today.isoformat(), "stores": status, "offers": offers}
    # CRLF wprost, a nie z systemu: ten sam plik zapisuje laptop (Windows) i serwer GitHuba (Linux)
    prev_path.write_text(json.dumps(out, ensure_ascii=False, indent=0), encoding="utf-8", newline="\r\n")
    log(f"Zapisano {len(offers)} ofert spożywczych ({matched} dopasowanych do składników) -> {prev_path}")
    for store, st in status.items():
        n = sum(1 for o in offers if o["store"] == store)
        log(f"  {st['name']}: {n} ofert" + (f"  BŁĄD: {st['error']}" if st.get("error") else "") + (f"  ({st['note']})" if st.get("note") else ""))
    if llm.refused():
        log("Model odrzuca zapytania (" + ", ".join(f"HTTP {c}: {n}" for c, n in sorted(llm.http.items()))
            + ") - sprawdź klucz i nazwy modeli w config.json")
        if args.github:
            return 4  # tools/github_update.py zapisze resztę, ale zgłosi błąd (e-mail do właściciela)
    return 0


if __name__ == "__main__":
    sys.exit(main())
