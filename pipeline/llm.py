"""Odczyt ofert ze stron gazetek modelem wizyjnym (endpoint zgodny z OpenAI, domyślnie lokalny OmniRoute).

Wyniki są cache'owane po skrócie obrazu, więc każdą stronę model czyta tylko raz.
Modele z listy config.json llm.models są próbowane po kolei: darmowe limity (np. dzienny limit Gemini)
potrafią się skończyć w trakcie odczytu, więc model, który kilka razy z rzędu zawiedzie, odpoczywa,
a zapytania idą do następnego. Odpoczynek rośnie: 1, 2, 4, 8 minut... do MODEL_COOLDOWN_S - chwilowy limit
na minutę mija szybko, wyczerpany limit dzienny nie.
Na serwerze GitHuba (config.json llm_github) zapytań na jedno uruchomienie jest najwyżej max_calls, a między kolejnymi
mija co najmniej min_interval_s sekund: darmowy plan Gemini ma limity na minutę i na dobę.
"""
from __future__ import annotations

import base64
import collections
import hashlib
import json
import os
import pathlib
import re
import threading
import time

import requests

PROMPT_VERSION = "v3"
MAX_FAILS = 2            # tyle porażek z rzędu i model odpoczywa
FIRST_COOLDOWN_S = 60    # pierwszy odpoczynek; każdy następny dwa razy dłuższy
MODEL_COOLDOWN_S = 900   # najdłuższy odpoczynek
ROUNDS = 3               # tyle przejść przez listę modeli na jedno zapytanie

EXTRACT_PROMPT = """Jesteś precyzyjnym ekstraktorem danych z polskich gazetek promocyjnych sklepów spożywczych.
Na obrazie jest jedna strona gazetki sieci {store}. Wypisz WSZYSTKIE oferty produktów widoczne na stronie.
Zwróć wyłącznie JSON: {{"leaflet_valid_text": ..., "offers": [ ... ]}} bez komentarzy.
"leaflet_valid_text": ogólny okres ważności całej gazetki, jeśli jest wydrukowany (np. "oferta ważna od 10.12 do 16.12.2026"), inaczej null.
Każda oferta:
{{
 "name": pełna nazwa produktu po polsku, jak w gazetce (bez ceny),
 "brand": marka lub null,
 "package": wielkość opakowania z gazetki np. "500 g", "1 l", "10 szt.", "kg" (towar na wagę) lub null,
 "price": cena promocyjna jednej sztuki/opakowania/kg, którą płaci klient przy spełnieniu warunku (liczba, np. 9.99) lub null gdy nie podano,
 "price_per": "szt" | "opak" | "kg" | "l" | null  (za co jest cena "price"),
 "regular_price": cena regularna / przed obniżką / poza promocją / poza zestawem jednej sztuki (liczba) lub null,
 "unit_price_text": cena jednostkowa z gazetki np. "44,40 zł/kg" lub null,
 "mechanic": mechanika promocji, np. "1+1 gratis", "2+1 gratis", "drugi za 1 zł", "-30%", "taniej o 5 zł", "przy zakupie 2 szt." lub null,
 "min_qty": ile sztuk trzeba kupić, aby dostać tę cenę (liczba, domyślnie 1),
 "requires": warunek typu "karta/aplikacja Moja Biedronka", "aplikacja Lidl Plus", "kupon", "aplikacja Żappka" lub null,
 "day_text": dzień/data ważności wydrukowana przy tej ofercie lub w nagłówku jej sekcji (np. "czwartek 10.12", "od 11.12 do 13.12") lub null,
 "is_food": true jeśli to żywność/napój, false dla chemii, kosmetyków, ubrań, sprzętu, karmy dla zwierząt
}}
Zasady: ceny zapisane jak "9⁹⁹" lub "9,99" to 9.99. "Każda z 2 sztuk 9,99" oznacza price 9.99, min_qty 2.
Nie zgaduj cen, których nie widać. Pomiń reklamy bez produktów. Jeśli na stronie nie ma ofert, zwróć pustą listę."""

HINT_PROMPT = """
Pomocniczo: tekst odczytany automatycznie z tej strony (może być niepełny i pomieszany; cyfry cen bywają sklejone, np. 1299 = 12,99):
<<<
{hint}
>>>"""

CONDITIONS_VERSION = "w3"  # zmiana pytania o warunki = nowa wersja (osobno od PROMPT_VERSION, żeby nie czytać gazetek od nowa)
CONDITIONS_PROMPT = """Na obrazie jest strona gazetki sieci {store}. Dane sklepu podają te produkty z tej strony i ich duże ceny z gazetki:
{products}
Znajdź każdy z nich na obrazie i odczytaj warunki tej ceny. Zwróć wyłącznie JSON bez komentarzy:
{{"products": [{{
 "n": numer produktu z listy,
 "found": true, jeśli widzisz ten produkt z tą ceną na obrazie, inaczej false,
 "min_qty": ile sztuk trzeba kupić, żeby płacić podaną cenę za sztukę: 3 przy "PRZY ZAKUPIE 3 SZTUK" albo "cena za szt. przy zakupie 3 szt.", 2 przy "1+1 gratis", jeśli podana cena to cena sztuki w takim zestawie; 1, gdy podana cena obowiązuje już przy jednej sztuce,
 "single_price": cena za sztukę przy zakupie 1 sztuki, jeśli wydrukowano ją osobno (np. "Cena przy zakupie 1 szt. – 4,79 zł"), inaczej null,
 "before_price": cena przed obniżką, jeśli wydrukowano ją przy produkcie (np. "Cena przed obniżką: 3,85 zł"), inaczej null,
 "lowest_30d": najniższa cena z 30 dni przed obniżką, jeśli wydrukowano ją przy produkcie, inaczej null,
 "other": inny warunek tej ceny dosłownie z gazetki (np. "1+1 gratis", "drugi produkt -50%", "-20%"), inaczej null
}}]}}
Ceny zapisane jak "4⁷⁹" lub "4,79" to 4.79. Nie zgaduj: czego nie widać, to null. Odpowiedz dla każdego numeru z listy."""

TRIAGE_PROMPT = """Na obrazach są kolejne strony gazetki sieci {store}, ponumerowane w kolejności od 1 do {n}.
Wskaż strony, na których są promocje produktów spożywczych przydatnych do ugotowania obiadu lub kolacji:
mięso, wędliny, ryby, jajka, nabiał (ser, mleko, śmietana, masło, twaróg, jogurt), warzywa, owoce, makaron, ryż, kasze,
pieczywo, tortille, konserwy warzywne i rybne, pomidory z puszki, mrożonki, gotowe pierogi/kopytka, sosy.
NIE wskazuj stron wyłącznie ze słodyczami, napojami, alkoholem, kawą, chemią, kosmetykami, zabawkami, ubraniami lub sprzętem.
Zwróć wyłącznie JSON: {{"pages": [numery stron]}}"""


FOOD_PROMPT = """Poniżej są ponumerowane nazwy produktów z gazetek sklepów spożywczych.
Wypisz numery tych, które NIE są jedzeniem ani napojem (chemia, kosmetyki, leki, suplementy diety, kwiaty, choinki, ubrania,
zabawki, dekoracje, naczynia, sprzęt, narzędzia, fajerwerki, karma dla zwierząt, wyroby tytoniowe), oraz tych, które są alkoholem.
Przyprawy, słodycze, napoje, kawa, herbata, lód i dodatki do pieczenia to jedzenie. Gdy nie masz pewności, nie wypisuj.
Zwróć wyłącznie JSON bez komentarzy: {{"nie": [numery]}}

{products}"""


class LLMError(RuntimeError):
    pass


class VisionLLM:
    def __init__(self, cfg: dict, cache_dir: pathlib.Path):
        self.url = cfg["base_url"].rstrip("/") + "/chat/completions"
        self.models = list(cfg.get("models") or [cfg.get("model", "auto")])
        self.timeout = cfg.get("timeout_s", 180)
        self.reasoning = cfg.get("reasoning_effort")
        key = os.environ.get(cfg.get("api_key_env", ""), "") if cfg.get("api_key_env") else ""
        self.headers = {"Authorization": f"Bearer {key}"} if key else {}
        self.cache_dir = cache_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.calls = 0
        self.used = collections.Counter()   # udane wywołania na model
        self.failed = collections.Counter()  # nieudane wywołania na model
        self.offline = False  # True = tylko wyniki z pamięci (--cache-only), bez wywołań modelu
        self.max_calls = cfg.get("max_calls")  # najwięcej zapytań na jedno uruchomienie (None = bez limitu)
        self.min_interval = float(cfg.get("min_interval_s") or 0)  # odstęp między zapytaniami, wspólny dla wątków
        self.asked = 0      # wszystkie zapytania, także nieudane
        self.http = collections.Counter()  # odpowiedzi serwera inne niż 200, według kodu
        self._next = 0.0    # najwcześniejszy czas następnego zapytania (time.monotonic)
        self._streak = collections.Counter()  # porażki z rzędu
        self._rests = collections.Counter()   # ile razy model już odpoczywał
        self._resting = {}  # model -> czas, do którego odpoczywa
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ wywołanie modelu
    def _available(self) -> list[str]:
        now = time.monotonic()
        with self._lock:
            return [m for m in self.models if self._resting.get(m, 0) <= now]

    def _note(self, model: str, ok: bool) -> None:
        with self._lock:
            if ok:
                self.calls += 1
                self.used[model] += 1
                self._streak[model] = 0
                return
            self.failed[model] += 1
            self._streak[model] += 1
            if self._streak[model] >= MAX_FAILS:
                rest = min(MODEL_COOLDOWN_S, FIRST_COOLDOWN_S * 2 ** self._rests[model])
                self._rests[model] += 1
                self._resting[model] = time.monotonic() + rest
                self._streak[model] = 0

    def _turn(self) -> None:
        """Pozwolenie na kolejne zapytanie: pilnuje limitu na uruchomienie i odstępu między zapytaniami."""
        with self._lock:
            if self.max_calls is not None and self.asked >= self.max_calls:
                raise LLMError(f"wykorzystany limit {self.max_calls} zapytań na jedno uruchomienie")
            self.asked += 1
            now = time.monotonic()
            start = max(now, self._next)
            self._next = start + self.min_interval
        if start > now:
            time.sleep(start - now)

    def _chat(self, content: list, max_tokens: int = 16000) -> str:
        if self.offline:
            raise LLMError("tryb tylko z pamięci: strona jeszcze nieodczytana")
        last = None
        for rnd in range(ROUNDS):
            models = self._available()
            if not models:
                break  # wszystkie modele odpoczywają: lepiej szybko oddać błąd niż wisieć godzinami
            for model in models:
                self._turn()  # wyczerpany limit to nie wina modelu: błąd wychodzi od razu, bez odpoczynku modelu
                body = {"model": model, "messages": [{"role": "user", "content": content}],
                        "max_tokens": max_tokens, "temperature": 0}
                if self.reasoning:
                    body["reasoning_effort"] = self.reasoning
                try:
                    r = requests.post(self.url, json=body, headers=self.headers, timeout=self.timeout)
                    if r.status_code != 200:
                        with self._lock:
                            self.http[r.status_code] += 1
                        raise LLMError(f"{model}: HTTP {r.status_code}: {r.text[:200]}")
                    j = r.json()
                    if "choices" not in j:
                        raise LLMError(f"{model}: {str(j)[:300]}")
                    text = j["choices"][0]["message"]["content"] or ""
                except (requests.RequestException, ValueError, LLMError, KeyError, IndexError, TypeError) as e:
                    last = e
                    self._note(model, False)
                    continue
                self._note(model, True)
                return text
            if rnd + 1 < ROUNDS:
                time.sleep(10 * 2 ** rnd)
        raise LLMError(f"żaden model nie odpowiedział: {last}")

    def usage(self) -> str:
        """Krótkie podsumowanie do logu, np. 'gemini/gemini-3.1-flash-lite 41, codex/gpt-6-luna 3 (2 błędy)'."""
        parts = []
        for m in self.models:
            if self.used[m] or self.failed[m]:
                parts.append(f"{m} {self.used[m]}" + (f" ({self.failed[m]} błędów)" if self.failed[m] else ""))
        if self.max_calls is not None and self.asked >= self.max_calls:
            parts.append(f"wykorzystany limit {self.max_calls} zapytań")
        return ", ".join(parts) or "brak wywołań"

    def refused(self) -> bool:
        """Żaden model nie odpowiedział, a serwer odrzucał zapytania jak przy złym kluczu albo nazwie modelu (400-404),
        a nie jak przy wyczerpanym limicie (429) czy awarii (5xx), które mijają same."""
        return not self.calls and any(code in (400, 401, 403, 404) for code in self.http)

    @staticmethod
    def _img_part(jpeg: bytes) -> dict:
        return {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(jpeg).decode()}}

    @staticmethod
    def parse_json(text: str) -> dict:
        m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
        if m:
            text = m.group(1)
        a, b = text.find("{"), text.rfind("}")
        if a < 0 or b < 0:
            raise LLMError("brak JSON w odpowiedzi")
        return json.loads(text[a:b + 1])

    # ------------------------------------------------------------------ cache
    def _cache_path(self, kind: str, key: str) -> pathlib.Path:
        h = hashlib.sha1(f"{kind}|{PROMPT_VERSION}|{key}".encode()).hexdigest()
        return self.cache_dir / f"{kind}_{h}.json"

    def cached(self, kind: str, key: str) -> dict | None:
        p = self._cache_path(kind, key)
        if p.exists():
            try:
                return json.loads(p.read_text(encoding="utf-8"))
            except ValueError:
                return None
        return None

    def _store(self, kind: str, key: str, data: dict) -> None:
        self._cache_path(kind, key).write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")

    # ------------------------------------------------------------------ zadania
    def extract_page(self, jpeg: bytes, store: str, hint: str | None = None) -> dict:
        key = hashlib.sha1(jpeg).hexdigest() + "|" + store
        hit = self.cached("page", key)
        if hit is not None:
            return hit
        text = EXTRACT_PROMPT.format(store=store)
        if hint:
            text += HINT_PROMPT.format(hint=hint[:6000])
        last = None
        for _ in range(2):
            try:
                data = self.parse_json(self._chat([{"type": "text", "text": text}, self._img_part(jpeg)]))
                if not isinstance(data.get("offers"), list):
                    raise LLMError("brak listy offers")
                self._store("page", key, data)
                return data
            except (LLMError, ValueError) as e:
                last = e
        raise LLMError(f"nie udało się odczytać strony: {last}")

    @staticmethod
    def _listing(products: list[str]) -> str:
        return "\n".join(f"{i}. {p}" for i, p in enumerate(products, 1))

    def _cond_key(self, jpeg: bytes, store: str, products: list[str]) -> str:
        listing = self._listing(products).encode()
        return f"{CONDITIONS_VERSION}|{hashlib.sha1(jpeg).hexdigest()}|{store}|{hashlib.sha1(listing).hexdigest()}"

    def has_conditions(self, jpeg: bytes, store: str, products: list[str]) -> bool:
        """Czy warunki tej strony są już w pamięci (odczyt nie zużyje wywołania modelu)."""
        return self.cached("cond", self._cond_key(jpeg, store, products)) is not None

    def read_conditions(self, jpeg: bytes, store: str, products: list[str]) -> list[dict | None]:
        """Warunki cen produktów, które sklep podał bez nich (Dino): element i dotyczy products[i] (None = brak odpowiedzi)."""
        key = self._cond_key(jpeg, store, products)
        hit = self.cached("cond", key)
        if hit is not None:
            return hit["products"]
        text = CONDITIONS_PROMPT.format(store=store, products=self._listing(products))
        last = None
        for _ in range(2):
            # LLMError z _chat = żaden model nie odpowiedział: drugi raz nie pytamy, ponawiamy tylko nieczytelną odpowiedź
            reply = self._chat([{"type": "text", "text": text}, self._img_part(jpeg)], max_tokens=8000)
            try:
                data = self.parse_json(reply)
                rows = data.get("products") if isinstance(data, dict) else None
                if not isinstance(rows, list):
                    raise LLMError("brak listy products")
                out = [None] * len(products)
                for row in rows:
                    n = row.get("n") if isinstance(row, dict) else None
                    if isinstance(n, (int, str)) and str(n).strip().isdigit() and 1 <= int(n) <= len(products):
                        out[int(n) - 1] = row
                if not any(out) and len(rows) == len(products):  # bez numerów, ale w kolejności z listy
                    out = [r if isinstance(r, dict) else None for r in rows]
                self._store("cond", key, {"products": out})
                return out
            except (LLMError, ValueError) as e:
                last = e
        raise LLMError(f"nie udało się odczytać warunków: {last}")

    def not_food(self, names: list[str]) -> set[int]:
        """Numery (1..n) nazw, które nie są jedzeniem. Sam tekst, jedno wywołanie; pamięć odpowiedzi jest w food.py."""
        reply = self._chat([{"type": "text", "text": FOOD_PROMPT.format(products=self._listing(names))}], max_tokens=4000)
        nums = self.parse_json(reply).get("nie")
        if not isinstance(nums, list):
            raise LLMError("brak listy nie")
        return {int(n) for n in nums if str(n).strip().isdigit() and 1 <= int(n) <= len(names)}

    def triage(self, thumbs: list[bytes], store: str) -> list[int]:
        """Zwraca numery (1..n) stron z produktami do gotowania. Jedno wywołanie na paczkę miniatur."""
        key = "|".join(hashlib.sha1(t).hexdigest() for t in thumbs) + "|" + store
        hit = self.cached("triage", key)
        if hit is not None:
            return hit["pages"]
        content = [{"type": "text", "text": TRIAGE_PROMPT.format(store=store, n=len(thumbs))}]
        for i, t in enumerate(thumbs, 1):
            content.append({"type": "text", "text": f"Strona {i}:"})
            content.append(self._img_part(t))
        data = self.parse_json(self._chat(content, max_tokens=4000))
        pages = sorted({int(p) for p in data.get("pages", []) if str(p).isdigit() and 1 <= int(p) <= len(thumbs)})
        self._store("triage", key, {"pages": pages})
        return pages
