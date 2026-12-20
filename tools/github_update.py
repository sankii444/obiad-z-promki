"""Zapasowa aktualizacja ofert na serwerze GitHuba, gdy laptop nie zrobił dziś swojej (.github/workflows/oferty.yml).

Wszystkie sklepy odczytuje codziennie laptop (tools/daily_update.py), bo tylko tam jest model czytający obrazy gazetek.
Tutaj odświeżamy sklepy, które podają oferty wprost (STORES); warunki cen nowych produktów Dino czyta z obrazów stron
zwykłe OCR (pipeline/ocr.py). Biedronka, Lidl i Żabka zostają z ostatniego odczytu na laptopie, dopóki ich promocje trwają.

Zegar GitHuba jest niedokładny: w małych repozytoriach uruchamia zadanie parę razy na dobę o przypadkowych porach, choć
terminów jest 48. Dlatego o tym, czy jest co robić, decyduje ten skrypt, a nie godzina w oferty.yml.

1. Wybiera sklepy, których dziś nikt nie sprawdził (pole checked w app/data/offers.json), ale dopiero po 11:00, żeby nie
   wyręczać laptopa; wcześniej tylko wtedy, gdy ostatni odczyt ma ponad 26 godzin. Gdy nie ma żadnego, przechodzi do 4.
2. Odczyt: python -m pipeline.run --only <wybrane> --cache-only (bez modelu).
3. Commit, push i start publikacji strony (pages.yml): push z zadania GitHuba sam jej nie uruchamia. Gdy w tym czasie
   oferty zapisał laptop, zostaje jego wersja.
4. Gdy nie ma czego wysyłać, sprawdza stronę: oferty starsze niż w repozytorium znaczą, że poprzednia publikacja się nie
   udała, więc uruchamia ją jeszcze raz (także po laptopie).

Wybór sklepów (sama biblioteka standardowa; zadanie GitHuba instaluje resztę dopiero, gdy jest co czytać), a potem odczyt:
    python tools/github_update.py --sprawdz
    python tools/github_update.py --sklepy netto,dino
Próba, która niczego nie zmienia na stronie (wynik na podanej gałęzi, przebieg odczytu w opisie commita); produkty Dino
udają w niej nowe, żeby sprawdzić też OCR:
    python tools/github_update.py --proba testy/promocje-1
Kody wyjścia: 0 = w porządku (także "nic do zrobienia"), 1 = błąd (GitHub wyśle wtedy e-mail do właściciela).
Sklepy, które nie odpowiadają, dają błąd tylko trzeciego dnia, bo prób jest wiele na dobę.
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

STORES = ("netto", "aldi", "dino")
LAPTOP_DONE = 11  # laptop czyta gazetki o 9:30, zwykle do kilkunastu minut
MAX_AGE = dt.timedelta(hours=26)
ALARM = dt.timedelta(days=3)
SITE = "https://sankii444.github.io/obiad-z-promki/data/offers.json"
AUTHOR = ("-c", "user.name=github-actions[bot]",
          "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com")


def load() -> dict:
    return json.loads((du.ROOT / du.OFFERS).read_text(encoding="utf-8"))


def last_check(data: dict, store: str) -> dt.datetime:
    checked = data["stores"].get(store, {}).get("checked")
    return dt.datetime.fromisoformat(checked) if checked else dt.datetime.min


def to_refresh(data: dict, now: dt.datetime | None = None) -> list[str]:
    """Sklepy, których dziś nikt nie sprawdził. Przed 11:00 czekamy na laptop, chyba że wczoraj też nikt nie czytał."""
    now = now or dt.datetime.now()
    return [s for s in STORES if (at := last_check(data, s)).date() < now.date()
            and (now.hour >= LAPTOP_DONE or now - at > MAX_AGE)]


def alarm(data: dict, stores: list[str]) -> bool:
    """Czy nieudany odczyt zgłosić e-mailem: tylko trzeciego dnia z rzędu, a nie przy każdej z wielu prób na dobę."""
    return max(last_check(data, s) for s in stores).date() == (dt.datetime.now() - ALARM).date()


def forget(store: str) -> None:
    """Tylko w próbie: sklep bez zapisanych ofert, więc wszystkie warunki jego cen trzeba odczytać od nowa (OCR)."""
    data = load()
    data["offers"] = [o for o in data["offers"] if o["store"] != store]
    (du.ROOT / du.OFFERS).write_text(json.dumps(data, ensure_ascii=False, indent=0), encoding="utf-8", newline="\r\n")


def read(stores: list[str]) -> tuple[int, str]:
    cmd = [sys.executable, "-X", "utf8", "-m", "pipeline.run", "--only", ",".join(stores), "--cache-only"]
    r = subprocess.run(cmd, cwd=du.ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                       errors="replace", timeout=20 * 60)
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
    if args.proba:
        todo = list(STORES)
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
    rc, out = read(todo)
    if rc not in (0, 3):  # 3 = nic nie odczytano
        du.log(f"Odczyt zakończył się błędem (kod {rc})")
        return 1
    data = load()
    fresh = [s for s in todo if last_check(data, s).date() == dt.date.today()] if rc == 0 else []
    if not fresh:
        du.log("Żaden sklep nie odpowiedział - dane na stronie zostają bez zmian")
        if not args.proba:
            return int(alarm(data, todo))
    changed = du.changed_files()
    if not changed and not args.proba:
        du.log("Nic do wysłania")
        return publish_if_behind()
    subject = du.message(changed) + f" (GitHub: {', '.join(fresh) or 'brak odczytu'})"
    du.git(*AUTHOR, "commit", "--allow-empty", "-m", subject, *(["-m", out[-20000:]] if args.proba else []), "--", *changed)
    if push(args.proba or "main"):
        publish_site()
        du.log("Wysłano - strona odświeży się w ciągu paru minut")
    return 0


if __name__ == "__main__":
    sys.exit(main())
