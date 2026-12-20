"""Co w ofertach jest jedzeniem.

Netto, Dino i Aldi podają gotowe dane całej gazetki, razem z chemią, kwiatami, zabawkami i fajerwerkami, a lista słów
(textnorm.NON_FOOD) nigdy nie będzie pełna: 19.12.2026 pod „wszystkie spożywcze” było ponad 130 takich rzeczy. Nazwy
ofert bez składnika ocenia więc model (sam tekst, GROUP nazw na pytanie). Odpowiedzi zostają w pipeline/nazwy.json, więc
codziennie pytamy tylko o nowe. Plik jest w repozytorium, bo korzysta z niego też zapasowa aktualizacja na GitHubie
(tools/github_update.py), która modelu nie ma. Nazwa jeszcze nieoceniona (nowa, a model nie odpowiada) czeka ukryta:
do przepisów i tak nic nie wnosi, a mogłaby być petardą albo alkoholem. Oferty ze składnikiem nie czekają na nic.

Dzisiejsze dane bez pobierania gazetek:
    .venv\\Scripts\\python -m pipeline.food            # podgląd: co zniknie
    .venv\\Scripts\\python -m pipeline.food --write    # zapis (nie wtedy, gdy trwa aktualizacja: logs/daily.lock)
"""
from __future__ import annotations

import json
import pathlib
import sys

from .llm import LLMError, VisionLLM
from .textnorm import is_alcohol, looks_non_food, norm

ROOT = pathlib.Path(__file__).resolve().parents[1]
CACHE = ROOT / "pipeline" / "nazwy.json"
GROUP = 150      # nazw na jedno pytanie
MAX_CALLS = 12   # pytań na aktualizację (pierwsza miała ok. 1200 nazw, zwykle nowych jest 100-300)
MOST_BAD = 0.5   # nie-jedzenie to ok. 10% nazw (w najgorszej grupie 23%); ponad połowa znaczy, że model odwrócił listę
DIRECT = ("aldi", "dino", "netto")  # gotowe dane sklepu: co jest jedzeniem, ocenia nazwa, a nie odczyt strony


def label(o: dict) -> str:
    return f"{o['name']} {o['brand']}" if o.get("brand") and norm(o["brand"]) not in norm(o["name"]) else o["name"]


def load(path: pathlib.Path) -> dict[str, bool]:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def learn(offers: list[dict], llm, path: pathlib.Path, log=print) -> dict[str, bool]:
    """Pyta model o nazwy, których jeszcze nie ma w pamięci, i zwraca całą pamięć: nazwa -> czy to jedzenie."""
    known = load(path)
    new = sorted({label(o) for o in offers if not o.get("ingredient") and norm(label(o)) not in known})
    asked = 0
    for i in range(0, min(len(new), GROUP * MAX_CALLS), GROUP):
        group = new[i:i + GROUP]
        try:
            bad = llm.not_food(group)
            if len(group) >= 30 and len(bad) > MOST_BAD * len(group):  # pamięć jest na stałe, więc takiej odpowiedzi nie bierzemy
                raise LLMError(f"model odrzucił {len(bad)} z {len(group)} nazw")
        except (LLMError, ValueError) as e:
            log(f"  nazwy produktów: {len(new) - asked} nowych bez oceny, te oferty poczekają ({e})")
            break
        known.update({norm(n): k not in bad for k, n in enumerate(group, 1)})
        asked += len(group)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(known, ensure_ascii=False, indent=0), encoding="utf-8", newline="\n")
    return known


def is_food(o: dict, known: dict[str, bool]) -> bool:
    name, direct = label(o), o["store"] in DIRECT
    if is_alcohol(name) or (direct and looks_non_food(name)):
        return False
    # Biedronkę, Lidla i Żabkę czyta model, który od razu ocenia, co jest jedzeniem: tam brak oceny nazwy nie ukrywa.
    return bool(o.get("ingredient")) or known.get(norm(name), not direct)


def only_food(offers: list[dict], llm, path: pathlib.Path = CACHE, log=print) -> list[dict]:
    known = learn(offers, llm, path, log)
    keep = [o for o in offers if is_food(o, known)]
    if len(keep) < len(offers):
        log(f"Usunięte oferty, które nie są jedzeniem albo czekają na ocenę nazwy: {len(offers) - len(keep)}")
    return keep


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    sys.stdout.reconfigure(encoding="utf-8")
    if "--write" in argv and (ROOT / "logs" / "daily.lock").exists():
        print("Trwa codzienna aktualizacja ofert (logs/daily.lock) - spróbuj później")
        return 3
    path = ROOT / "app" / "data" / "offers.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    cfg = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
    keep = only_food(data["offers"], VisionLLM(cfg["llm"], ROOT / "cache" / "llm"))
    for o in data["offers"]:
        if o not in keep:
            print("  -", o["store"], label(o))
    if "--write" in argv and len(keep) < len(data["offers"]):
        data["offers"] = keep
        path.write_text(json.dumps(data, ensure_ascii=False, indent=0), encoding="utf-8")
        print("Zapisano", path)
    return 0


if __name__ == "__main__":
    sys.exit(main())
