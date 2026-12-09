"""Normalizacja tekstu z gazetek i dopasowanie nazw produktów do składników."""
from __future__ import annotations

import re
import unicodedata

_PL = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ", "acelnoszzACELNOSZZ")


def norm(s: str | None) -> str:
    """Małe litery, bez polskich znaków i akcentów, same litery/cyfry/spacje."""
    s = (s or "").translate(_PL).lower()
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"[^a-z0-9%,.]+", " ", s)
    s = re.sub(r"(?<![0-9])[,.]|[,.](?![0-9])", " ", s)  # kropki/przecinki tylko w liczbach
    return re.sub(r"\s+", " ", s).strip()


def compile_kw(kw: str) -> re.Pattern | None:
    """'filet* z piersi' -> regex dopasowujący całe słowa; * = dowolna końcówka."""
    parts = []
    for tok in kw.split():
        star = tok.endswith("*")
        base = norm(tok.rstrip("*"))
        if not base:
            continue
        parts.append(re.escape(base) + (r"[a-z0-9]*" if star else ""))
    if not parts:
        return None
    return re.compile(r"(?<![a-z0-9])" + r"\s+".join(parts) + r"(?![a-z0-9])")


# Gotowe dania i przekąski: to nie są składniki do gotowania, nawet jeśli w nazwie jest "ziemniak" czy "szynka".
READY_MEALS = [
    "po zboju", "zupa", "zupy", "krem z", "salatka", "kanapka", "kanapki", "hot dog", "hotdog", "burger*",
    "zapiekanka", "pizza", "lunchbox", "danie", "dania", "obiad", "wrap z", "kebab*",
    "karma", "dla psa", "dla kota", "przysmak*",
]


class IngredientMatcher:
    """Przypisuje produktowi z gazetki id składnika z app/data/ingredients.json."""

    def __init__(self, ingredients: list[dict]):
        self.items = []
        for it in ingredients:
            kws = [(compile_kw(k), len(norm(k.replace("*", "")))) for k in it.get("kw", [])]
            nots = [compile_kw(k) for k in it.get("not", [])]
            self.items.append((it, [k for k in kws if k[0]], [n for n in nots if n]))
        self.stop = [rx for rx in map(compile_kw, READY_MEALS) if rx]

    def match(self, name: str) -> tuple[str | None, int]:
        """Zwraca (id, siła dopasowania).

        Wygrywa słowo kluczowe najbliżej początku nazwy (w polskich nazwach produkt jest na początku:
        "Pierogi ... z ziemniakami" to pierogi), a przy remisie dłuższe ("kapusta kiszona" > "kapusta").
        """
        text = norm(name)
        if any(rx.search(text) for rx in self.stop):
            return None, 0
        best, best_key = None, None
        for it, kws, nots in self.items:
            hits = [(m.start(), -ln) for rx, ln in kws for m in [rx.search(text)] if m]
            if not hits or any(n.search(text) for n in nots):
                continue
            key = min(hits)
            if best_key is None or key < best_key:
                best, best_key = it["id"], key
        return best, (-best_key[1] if best_key else 0)

    def mentions_any(self, text: str) -> bool:
        """Czy tekst strony w ogóle wspomina któryś składnik (filtr stron przed modelem)."""
        t = norm(text)
        return any(rx.search(t) for _, kws, _ in self.items for rx, _ in kws)
