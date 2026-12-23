"""Zapasowa aktualizacja ofert na serwerze GitHuba, gdy laptop nie zrobił dziś swojej (.github/workflows/oferty.yml).

Wszystkie sklepy odczytuje codziennie laptop (tools/daily_update.py). Tutaj odświeżamy sklepy, które podają oferty wprost
(DIRECT); warunki cen nowych produktów Dino czyta z obrazów stron zwykłe OCR (pipeline/ocr.py). Gazetki Biedronki, Lidla
i Żabki (WITH_MODEL) to obrazy, więc czyta je model Gemini, ale tylko gdy repozytorium ma sekret GEMINI_API_KEY (klucz
właściciela, darmowy plan; config.json llm_github). Bez klucza zostają z ostatniego odczytu na laptopie, dopóki ich
promocje trwają, a nowe nazwy produktów czekają na ocenę modelu na laptopie.

Zegar GitHuba jest niedokładny: w małych repozytoriach uruchamia zadanie parę razy na dobę o przypadkowych porach, choć
terminów jest 48. Dlatego o tym, czy jest co robić, decyduje ten skrypt, a nie godzina w oferty.yml.

1. Wybiera sklepy, których dziś nikt nie sprawdził (pole checked w app/data/offers.json), ale dopiero po 11:00, żeby nie
   wyręczać laptopa; wcześniej tylko wtedy, gdy ostatni odczyt ma ponad 26 godzin. Po 11:00 także sklepy z gazetką,
   której ktoś nie doczytał (read: false, np. gdy skończył się dzienny limit modelu). Gdy nie ma żadnego, przechodzi do 4.
2. Odczyt: python -m pipeline.run --only <wybrane> --github (bez klucza z --cache-only, czyli bez modelu). Gazetek
   odczytanych już w całości model nie czyta drugi raz, a jego odpowiedzi zadanie przechowuje między uruchomieniami.
3. Commit, push i start publikacji strony (pages.yml): push z zadania GitHuba sam jej nie uruchamia. Gdy w tym czasie
   oferty zapisał laptop, zostaje jego wersja.
4. Gdy nie ma czego wysyłać, sprawdza stronę: oferty starsze niż w repozytorium znaczą, że poprzednia publikacja się nie
   udała, więc uruchamia ją jeszcze raz (także po laptopie).

Wybór sklepów (sama biblioteka standardowa; zadanie GitHuba instaluje resztę dopiero, gdy jest co czytać), a potem odczyt:
    python tools/github_update.py --sprawdz
    python tools/github_update.py --sklepy netto,dino
Próba, która niczego nie zmienia na stronie (wynik na podanej gałęzi, przebieg odczytu w opisie commita); produkty Dino
udają w niej nowe, żeby sprawdzić też OCR, a z kluczem model czyta pierwsze strony najnowszej gazetki każdego sklepu:
    python tools/github_update.py --proba testy/promocje-1
Kody wyjścia: 0 = w porządku (także "nic do zrobienia"), 1 = błąd (GitHub wyśle wtedy e-mail do właściciela).
Sklepy, które nie odpowiadają, dają błąd tylko trzeciego dnia, bo prób jest wiele na dobę. Model, który odrzuca każde
zapytanie (zły klucz, wycofany model), daje błąd przy pierwszym odczycie dnia, ale oferty pozostałych sklepów i tak
trafiają na stronę.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import subprocess
import sys
import time
import urllib.request

import daily_update as du

DIRECT = ("netto", "aldi", "dino")            # oferty wprost ze stron sklepów
WITH_MODEL = ("biedronka", "lidl", "zabka")   # gazetki-obrazy: tylko z kluczem do modelu
KEY = "GEMINI_API_KEY"
TRIAL_PAGES = 6
LAPTOP_DONE = 11  # laptop czyta gazetki o 9:30, zwykle do kilkunastu minut
MAX_AGE = dt.timedelta(hours=26)
ALARM = dt.timedelta(days=3)
SITE = "https://sankii444.github.io/obiad-z-promki/data/offers.json"
AUTHOR = ("-c", "user.name=github-actions[bot]",
          "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com")


def load() -> dict:
    return json.loads((du.ROOT / du.OFFERS).read_text(encoding="utf-8"))


def save(data: dict) -> None:
    (du.ROOT / du.OFFERS).write_text(json.dumps(data, ensure_ascii=False, indent=0), encoding="utf-8", newline="\r\n")


def model() -> bool:
    """Czy repozytorium ma klucz do modelu (sekret GEMINI_API_KEY)."""
    return bool(os.environ.get(KEY, "").strip())


def stores() -> tuple[str, ...]:
    return DIRECT + (WITH_MODEL if model() else ())


def unread(data: dict, store: str, day: dt.date) -> bool:
    """Czy sklep ma ważną gazetkę, której odczytu ktoś nie skończył (read: false)."""
    return any(m.get("read") is False and m.get("valid_to", "") >= day.isoformat()
               for m in data["stores"].get(store, {}).get("leaflets", []))


def last_check(data: dict, store: str) -> dt.datetime:
    checked = data["stores"].get(store, {}).get("checked")
    return dt.datetime.fromisoformat(checked) if checked else dt.datetime.min


def to_refresh(data: dict, now: dt.datetime | None = None) -> list[str]:
    """Sklepy, których dziś nikt nie sprawdził, i te z niedoczytaną gazetką. Przed 11:00 czekamy na laptop, chyba że
    wczoraj też nikt nie czytał."""
    now = now or dt.datetime.now()
    late = now.hour >= LAPTOP_DONE
    return [s for s in stores() if ((at := last_check(data, s)).date() < now.date() and (late or now - at > MAX_AGE))
            or (late and unread(data, s, now.date()))]


def alarm(data: dict, stores: list[str]) -> bool:
    """Czy nieudany odczyt zgłosić e-mailem: tylko trzeciego dnia z rzędu, a nie przy każdej z wielu prób na dobę."""
    return max(last_check(data, s) for s in stores).date() == (dt.datetime.now() - ALARM).date()


def forget(store: str) -> None:
    """Tylko w próbie: sklep bez zapisanych ofert, więc wszystkie warunki jego cen trzeba odczytać od nowa (OCR)."""
    data = load()
    data["offers"] = [o for o in data["offers"] if o["store"] != store]
    save(data)


def forget_read(store: str) -> None:
    """Tylko w próbie z kluczem: najnowsza gazetka sklepu udaje nową, więc model czyta jej pierwsze strony (TRIAL_PAGES)."""
    data = load()
    metas = data["stores"].get(store, {}).get("leaflets", [])
    if metas:
        newest = max(metas, key=lambda m: m.get("valid_from", ""))
        newest["read"] = False
        data["offers"] = [o for o in data["offers"] if not (o["store"] == store and o.get("leaflet") == newest["title"])]
        save(data)


def read(todo: list[str], trial: bool = False) -> tuple[int, str]:
    cmd = [sys.executable, "-X", "utf8", "-m", "pipeline.run", "--only", ",".join(todo), "--github"]
    if not model():
        cmd.append("--cache-only")  # bez klucza model nie odpowie: nowe nazwy i niepewne warunki czekają na laptop
    elif trial:
        cmd += ["--max-pages", str(TRIAL_PAGES)]
    r = subprocess.run(cmd, cwd=du.ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                       errors="replace", timeout=25 * 60)
    print(r.stdout, flush=True)
    return r.returncode, r.stdout


def push(branch: str) -> bool:
    """False: w czasie odczytu oferty zapisał laptop (ma wszystkie sklepy), więc naszych już nie wysyłamy."""
    r = du.git("push", "origin", f"HEAD:refs/heads/{branch}", check=False)
    if r.returncode == 0:
        return True
    du.log("Push odrzucony: " + (r.stderr or "").strip()[:300])
    base = du.git("rev-parse", "HEAD~1").stdout.strip()
    du.git("fetch", "origin", branch)
    if du.git("diff", "--quiet", base, "FETCH_HEAD", "--", du.OFFERS, check=False).returncode != 0:
        du.log("W międzyczasie oferty zapisał laptop - zostaje jego wersja")
        return False
    du.git(*AUTHOR, "rebase", "FETCH_HEAD")  # ktoś zmienił inne pliki: nasz commit idzie na wierzch
    du.git("push", "origin", f"HEAD:refs/heads/{branch}")
    return True


def publish_site() -> None:
    subprocess.run(["gh", "workflow", "run", "pages.yml", "--ref", "main"], cwd=du.ROOT, check=True, timeout=120)


def site_time() -> str:
    """Czas odczytu ofert, które pokazuje strona; "" = strona nie odpowiada."""
    try:
        with urllib.request.urlopen(f"{SITE}?t={time.time():.0f}", timeout=30) as r:
            return json.load(r)["generated_at"]
    except (OSError, ValueError, KeyError) as e:
        du.log(f"Nie udało się sprawdzić strony: {e}")
        return ""


def publish_if_behind() -> int:
    shown, ready = site_time(), load()["generated_at"]
    if shown and shown < ready:
        du.log(f"Strona pokazuje oferty z {shown}, a w repozytorium są z {ready} - publikuję ją jeszcze raz")
        publish_site()
    return 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Zapasowa aktualizacja ofert na GitHubie")
    ap.add_argument("--proba", metavar="GAŁĄŹ", help="odśwież wszystko mimo dzisiejszych danych, wynik wyślij na tę gałąź")
    ap.add_argument("--sprawdz", action="store_true", help="tylko wypisz sklepy do odświeżenia (i podaj je krokom zadania)")
    ap.add_argument("--sklepy", help="lista z --sprawdz; pusta: sprawdź tylko stronę")
    args = ap.parse_args(argv)
    du._log = sys.stdout
    du.log("Model: " + ("jest klucz, więc czytam też gazetki Biedronki, Lidla i Żabki" if model()
                        else f"brak klucza {KEY}, więc czytam tylko Netto, Aldi i Dino"))
    if args.proba:
        todo = list(stores())
    elif args.sklepy is not None:  # wybór z poprzedniego kroku, bo według niego zainstalowano biblioteki
        todo = [s for s in args.sklepy.split(",") if s]
    else:
        todo = to_refresh(load())
    if args.sprawdz:
        du.log("Do odświeżenia: " + (", ".join(todo) or "nic"))
        if os.environ.get("GITHUB_OUTPUT"):
            with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as f:
                f.write(f"sklepy={','.join(todo)}\n")
        return 0
    if not todo:
        du.log("Nie ma czego odświeżać, sprawdzam stronę")
        return publish_if_behind()
    if args.proba:
        forget("dino")
        for s in WITH_MODEL if model() else ():
            forget_read(s)
    before = load()
    rc, out = read(todo, trial=bool(args.proba))
    if rc not in (0, 3, 4):  # 3 = nic nie odczytano, 4 = model odrzuca zapytania (reszta odczytu jest w pliku)
        du.log(f"Odczyt zakończył się błędem (kod {rc})")
        return 1
    code = 0
    if rc == 4:  # e-mail raz na dzień: później tego dnia sklepy wracają tylko po niedoczytane gazetki (to_refresh)
        code = int(bool(args.proba) or any(last_check(before, s).date() < dt.date.today() for s in todo))
        du.log(f"Model odrzuca zapytania: sprawdź sekret {KEY} (README, „Dni bez laptopa”)"
               + ("" if code else " - zgłoszone już dziś"))
    data = load()
    fresh = [s for s in todo if last_check(data, s).date() == dt.date.today()] if rc != 3 else []
    if not fresh:
        du.log("Żaden sklep nie odpowiedział - dane na stronie zostają bez zmian")
        if not args.proba:
            return max(code, int(alarm(data, todo)))
    changed = du.changed_files()
    if not changed and not args.proba:
        du.log("Nic do wysłania")
        return max(code, publish_if_behind())
    subject = du.message(changed) + f" (GitHub: {', '.join(fresh) or 'brak odczytu'})"
    du.git(*AUTHOR, "commit", "--allow-empty", "-m", subject, *(["-m", out[-20000:]] if args.proba else []), "--", *changed)
    if push(args.proba or "main"):
        publish_site()
        du.log("Wysłano - strona odświeży się w ciągu paru minut")
    return code


if __name__ == "__main__":
    sys.exit(main())
