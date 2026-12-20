"""Codzienna aktualizacja ofert na stronie aplikacji.

1. Sprawdza, czy model (lokalny OmniRoute) odpowiada; jeśli nie, uruchamia go (start-omniroute.cmd) i czeka.
   Gdy model nie wstanie, odczyt idzie tylko z pamięci (--cache-only): nowe strony poczekają do następnego dnia.
2. Pobiera zmiany z GitHuba: gdy laptop był wyłączony, oferty Netto, Aldi i Dino mógł odświeżyć GitHub
   (tools/github_update.py). Zadanie rusza zaraz po włączeniu laptopa, więc czeka też na internet (do NET_WAIT_S).
3. Odczytuje gazetki: python -m pipeline.run (model czyta tylko nowe strony, reszta jest w cache).
4. Jeśli oferty się zmieniły albo to pierwszy odczyt tego dnia: commit samych plików z FILES i git push,
   a GitHub Actions publikuje stronę.

Uruchamia go zadanie Harmonogramu zadań "Obiad z Promki - oferty" (tools/install_daily_task.ps1) przez pythonw.exe,
więc nie otwiera żadnego okna; wszystko trafia do logs/daily-RRRR-MM-DD.log.
Ręcznie (z folderu projektu):
    .venv\\Scripts\\python tools\\daily_update.py            # odczyt + commit + push
    .venv\\Scripts\\python tools\\daily_update.py --no-push  # odczyt + commit, bez wysyłki
Kody wyjścia: 0 = w porządku (także "bez zmian"), 1 = błąd (szczegóły w logu).
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import pathlib
import shutil
import subprocess
import sys
import time
import traceback
import urllib.error
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
OFFERS = "app/data/offers.json"
NAMES = "pipeline/nazwy.json"  # oceny nazw (pipeline/food.py): bez nich GitHub nie odróżniłby fajerwerków od jedzenia
FILES = (OFFERS, NAMES)
LOG_DIR = ROOT / "logs"
KEEP_LOGS = 30
LLM_WAIT_S = 240
NET_WAIT_S = 15 * 60
PIPELINE_TIMEOUT_S = 4 * 3600
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
START_CMD = pathlib.Path(os.environ.get("OBIAD_OMNIROUTE_START")
                         or pathlib.Path.home() / ".omniroute" / "start-omniroute.cmd")
GIT = shutil.which("git") or r"C:\Program Files\Git\cmd\git.exe"

_log = None
_echo = False  # przy ręcznym uruchomieniu w konsoli komunikaty idą też na ekran


def log(msg: str) -> None:
    line = f"{dt.datetime.now():%H:%M:%S} {msg}"
    _log.write(line + "\n")
    _log.flush()
    if _echo:
        print(line, flush=True)


# ------------------------------------------------------------------ model
def llm_up(base_url: str) -> bool:
    """Każda odpowiedź HTTP (także 401 bez klucza) znaczy, że serwer działa."""
    try:
        urllib.request.urlopen(base_url.rstrip("/") + "/models", timeout=5)
        return True
    except urllib.error.HTTPError:
        return True
    except (urllib.error.URLError, OSError):
        return False


def omniroute_starting() -> bool:
    """Czy OmniRoute już się uruchamia (np. włączył go autopilot innego projektu)."""
    ps = ("@(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | "
          "Where-Object { $_.CommandLine -like '*run-next.mjs*' }).Count")
    try:
        out = subprocess.run(["powershell.exe", "-NoProfile", "-Command", ps], capture_output=True, text=True,
                             timeout=60, creationflags=NO_WINDOW).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return False
    return out.isdigit() and int(out) > 0


def ensure_llm(base_url: str) -> bool:
    if llm_up(base_url):
        return True
    if omniroute_starting():
        log("OmniRoute już się uruchamia - czekam")
    elif START_CMD.exists():
        log(f"Model nie odpowiada - uruchamiam {START_CMD}")
        # Przez explorer.exe: OmniRoute dostaje własne okno i działa dalej po zakończeniu tego zadania.
        subprocess.Popen(["explorer.exe", str(START_CMD)], creationflags=NO_WINDOW)
    else:
        log(f"Model nie odpowiada, a nie ma {START_CMD}")
        return False
    deadline = time.monotonic() + LLM_WAIT_S
    while time.monotonic() < deadline:
        time.sleep(5)
        if llm_up(base_url):
            log("Model odpowiada")
            return True
    log(f"Model nie odpowiedział w {LLM_WAIT_S} s")
    return False


# ------------------------------------------------------------------ odczyt gazetek
def run_pipeline(cache_only: bool) -> int:
    python = pathlib.Path(sys.executable)
    if python.name.lower() == "pythonw.exe":
        python = python.with_name("python.exe")  # pipeline pisze na stdout, a pythonw go nie ma
    cmd = [str(python), "-X", "utf8", "-m", "pipeline.run"] + (["--cache-only"] if cache_only else [])
    log("Odczyt gazetek: " + " ".join(cmd[1:]))
    r = subprocess.run(cmd, cwd=ROOT, stdout=_log, stderr=subprocess.STDOUT, timeout=PIPELINE_TIMEOUT_S,
                       creationflags=NO_WINDOW)
    return r.returncode


# ------------------------------------------------------------------ git
def git(*args: str, check: bool = True) -> subprocess.CompletedProcess:
    env = dict(os.environ, GCM_INTERACTIVE="never", GIT_TERMINAL_PROMPT="0")
    r = subprocess.run([GIT, *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace",
                       env=env, timeout=300, creationflags=NO_WINDOW)
    if check and r.returncode != 0:
        raise RuntimeError(f"git {' '.join(args)}: {(r.stderr or r.stdout).strip()[:500]}")
    return r


def only_hour_changed() -> bool:
    """True, gdy nowy plik różni się od zapisanego w repo tylko godziną odczytu. Nowa data to już zmiana: aplikacja
    pokazuje ją przy ofertach, a zadanie GitHuba poznaje po niej, że dzisiejszy odczyt już był."""
    r = git("show", f"HEAD:{OFFERS}", check=False)
    if r.returncode != 0:
        return False
    try:
        old = json.loads(r.stdout)
        new = json.loads((ROOT / OFFERS).read_text(encoding="utf-8"))
    except ValueError:
        return False
    for d in (old, new):
        d["generated_at"] = (d.get("generated_at") or "")[:10]
        for st in d.get("stores", {}).values():
            st["checked"] = (st.get("checked") or "")[:10]
    return old == new


def summary() -> str:
    """Np. 'Biedronka 120, Lidl 85, Żabka 31' do opisu commita."""
    try:
        d = json.loads((ROOT / OFFERS).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return ""
    names = {k: v.get("name", k) for k, v in d.get("stores", {}).items()}
    counts: dict[str, int] = {}
    for o in d.get("offers", []):
        counts[o["store"]] = counts.get(o["store"], 0) + 1
    return ", ".join(f"{names.get(s, s)} {n}" for s, n in sorted(counts.items(), key=lambda kv: -kv[1]))


def changed_files() -> list[str]:
    """Pliki z FILES z prawdziwymi zmianami; oferty ze zmienioną samą godziną odczytu wracają do wersji z repo."""
    changed = [f for f in FILES if git("status", "--porcelain", "--", f).stdout.strip()]
    if OFFERS in changed and only_hour_changed():
        git("checkout", "--", OFFERS)
        log("Zmieniła się tylko godzina odczytu - oferty bez zmian")
        changed.remove(OFFERS)
    return changed


def message(changed: list[str]) -> str:
    """Opis commita, np. 'Oferty z gazetek 2026-12-20: Netto 599, Lidl 344'."""
    if OFFERS not in changed:
        return f"Nazwy produktów z gazetek {dt.date.today():%Y-%m-%d}"
    s = summary()
    return f"Oferty z gazetek {dt.date.today():%Y-%m-%d}" + (f": {s}" if s else "")


def fetch() -> bool:
    """Pobiera stan GitHuba. Bez połączenia (Wi-Fi po włączeniu laptopa, chwilowa przerwa) ponawia przez NET_WAIT_S."""
    deadline = time.monotonic() + NET_WAIT_S
    waiting = False
    while (r := git("fetch", "origin", "main", check=False)).returncode != 0:
        if time.monotonic() > deadline:
            log("Nie ma połączenia z GitHubem: " + (r.stderr or "").strip()[:300])
            return False
        if not waiting:
            log(f"Nie ma połączenia z GitHubem, próbuję przez {NET_WAIT_S // 60} min")
            waiting = True
        time.sleep(20)
    return True


def sync() -> None:
    """Dołącza commity z GitHuba przed odczytem. Samo przewinięcie: niewysłanych zmian w plikach nie rusza."""
    if not fetch():
        return
    n = git("rev-list", "--count", "HEAD..origin/main").stdout.strip()
    if n == "0" or git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip() != "main":
        return
    r = git("merge", "--ff-only", "origin/main", check=False)
    if r.returncode == 0:
        log(f"Dołączono zmiany z GitHuba (commity: {n}): " + git("log", "-1", "--format=%h %s").stdout.strip())
    else:
        log("Zmian z GitHuba nie da się teraz dołączyć, spróbuję przy wysyłce: " + (r.stderr or r.stdout).strip()[:300])


def rebase_on_remote() -> bool:
    """Nakłada nasze commity na zmiany z GitHuba. Gdy ten sam plik z FILES zapisał tam ktoś inny (zapasowa aktualizacja
    bez modelu), zostaje nasza wersja, bo jest pełniejsza. Konflikt w innym pliku przerywa: to decyzja dla człowieka."""
    r = git("pull", "--rebase", "--autostash", "origin", "main", check=False)
    for _ in range(30):  # najwyżej jeden konflikt na każdy niewysłany commit
        if r.returncode == 0:
            return True
        conflict = git("diff", "--name-only", "--diff-filter=U").stdout.split()
        if not conflict or not set(conflict) <= set(FILES):
            break
        git("checkout", "--theirs", "--", *conflict)  # przy rebase "theirs" to nakładany, czyli nasz commit
        git("add", "--", *conflict)
        r = git("-c", "core.editor=true", "rebase", "--continue", check=False)
    git("rebase", "--abort", check=False)
    log("Nie udało się połączyć ze zmianami z GitHuba: " + (r.stderr or r.stdout).strip()[:500])
    return False


def unsent() -> bool:
    """Czy są oferty zapisane poprzednim razem, których nie udało się wysłać."""
    return bool(git("log", "--format=%h", "origin/main..HEAD", "--", *FILES, check=False).stdout.strip())


def publish(push: bool) -> int:
    changed = changed_files()
    if not changed and not (push and unsent()):
        log("Nic do wysłania")
        return 0
    branch = git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
    if branch != "main":
        log(f"Bieżąca gałąź to {branch}, nie main - nie commituję ofert")
        return 1
    if changed:
        git("commit", "-m", message(changed), "--", *changed)
    log("Commit: " + git("log", "-1", "--format=%h %s").stdout.strip())
    if not push:
        log("--no-push: bez wysyłki na GitHuba")
        return 0
    r = git("push", "origin", "main", check=False)
    if r.returncode != 0:
        log("Push odrzucony, pobieram zmiany z GitHuba i próbuję jeszcze raz: " + (r.stderr or "").strip()[:300])
        if not fetch() or not rebase_on_remote():
            return 1
        git("push", "origin", "main")
    log("Wysłano na GitHuba - strona odświeży się w ciągu ok. minuty")
    return 0


# ------------------------------------------------------------------ main
def main(argv=None) -> int:
    global _log, _echo
    ap = argparse.ArgumentParser(description="Codzienna aktualizacja ofert (odczyt gazetek + publikacja)")
    ap.add_argument("--no-push", action="store_true", help="zrób commit, ale nie wysyłaj na GitHuba")
    args = ap.parse_args(argv)

    LOG_DIR.mkdir(exist_ok=True)
    log_path = LOG_DIR / f"daily-{dt.date.today():%Y-%m-%d}.log"
    _log = open(log_path, "a", encoding="utf-8")
    if sys.stdout is None or pathlib.Path(sys.executable).name.lower() == "pythonw.exe":
        sys.stdout = sys.stderr = _log  # pythonw nie ma konsoli: nieprzewidziane wyjątki też do logu
    else:
        _echo = True
        print(f"Szczegóły odczytu gazetek: {log_path}", flush=True)
    for old in sorted(LOG_DIR.glob("daily-*.log"))[:-KEEP_LOGS]:
        old.unlink(missing_ok=True)

    lock = LOG_DIR / "daily.lock"
    try:
        fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError:
        if time.time() - lock.stat().st_mtime < PIPELINE_TIMEOUT_S:
            log("Inna aktualizacja jeszcze trwa (logs/daily.lock) - kończę")
            return 0
        lock.unlink(missing_ok=True)  # pozostałość po przerwanym uruchomieniu
        fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    os.write(fd, str(os.getpid()).encode())
    os.close(fd)

    log("=== Obiad z Promki: codzienna aktualizacja ofert")
    try:
        cfg = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
        up = ensure_llm(cfg["llm"]["base_url"])
        if not up:
            log("Czytam tylko z pamięci (--cache-only): nowe strony gazetek poczekają do następnego razu")
        sync()
        rc = run_pipeline(cache_only=not up)
        if rc == 3:
            log("Brak nowych ofert - zostały poprzednie (szczegóły wyżej)")
            return 0
        if rc != 0:
            log(f"Odczyt gazetek zakończył się błędem (kod {rc})")
            return 1
        return publish(push=not args.no_push)
    except Exception:  # noqa: BLE001 - zadanie z harmonogramu: wszystko ma trafić do logu
        log("BŁĄD:\n" + traceback.format_exc())
        return 1
    finally:
        lock.unlink(missing_ok=True)
        log("=== koniec")
        _log.flush()


if __name__ == "__main__":
    sys.exit(main())
