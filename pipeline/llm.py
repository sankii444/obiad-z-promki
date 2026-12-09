"""Odczyt ofert ze stron gazetek modelem wizyjnym (endpoint zgodny z OpenAI, domyślnie lokalny OmniRoute).

Wyniki są cache'owane po skrócie obrazu, więc każdą stronę model czyta tylko raz.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import pathlib
import re
import threading
import time

import requests

PROMPT_VERSION = "v3"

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

TRIAGE_PROMPT = """Na obrazach są kolejne strony gazetki sieci {store}, ponumerowane w kolejności od 1 do {n}.
Wskaż strony, na których są promocje produktów spożywczych przydatnych do ugotowania obiadu lub kolacji:
mięso, wędliny, ryby, jajka, nabiał (ser, mleko, śmietana, masło, twaróg, jogurt), warzywa, owoce, makaron, ryż, kasze,
pieczywo, tortille, konserwy warzywne i rybne, pomidory z puszki, mrożonki, gotowe pierogi/kopytka, sosy.
NIE wskazuj stron wyłącznie ze słodyczami, napojami, alkoholem, kawą, chemią, kosmetykami, zabawkami, ubraniami lub sprzętem.
Zwróć wyłącznie JSON: {{"pages": [numery stron]}}"""


class LLMError(RuntimeError):
    pass


class VisionLLM:
    def __init__(self, cfg: dict, cache_dir: pathlib.Path):
        self.url = cfg["base_url"].rstrip("/") + "/chat/completions"
        self.model = cfg.get("model", "auto")
        self.timeout = cfg.get("timeout_s", 300)
        self.reasoning = cfg.get("reasoning_effort")
        key = os.environ.get(cfg.get("api_key_env", ""), "") if cfg.get("api_key_env") else ""
        self.headers = {"Authorization": f"Bearer {key}"} if key else {}
        self.cache_dir = cache_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.calls = 0
        self.offline = False  # True = tylko wyniki z pamięci (--cache-only), bez wywołań modelu
        self._lock = threading.Lock()

    # ------------------------------------------------------------------ wywołanie modelu
    def _chat(self, content: list, max_tokens: int = 16000) -> str:
        body = {"model": self.model, "messages": [{"role": "user", "content": content}],
                "max_tokens": max_tokens, "temperature": 0}
        if self.reasoning:
            body["reasoning_effort"] = self.reasoning
        if self.offline:
            raise LLMError("tryb tylko z pamięci: strona jeszcze nieodczytana")
        last = None
        for attempt in range(5):
            try:
                r = requests.post(self.url, json=body, headers=self.headers, timeout=self.timeout)
                if r.status_code in (408, 429, 500, 502, 503, 504):
                    raise LLMError(f"HTTP {r.status_code}: {r.text[:200]}")
                j = r.json()
                if "choices" not in j:
                    raise LLMError(str(j)[:300])
                with self._lock:
                    self.calls += 1
                return j["choices"][0]["message"]["content"] or ""
            except (requests.RequestException, ValueError, LLMError) as e:
                last = e
                time.sleep(min(120, 15 * 2 ** attempt))
        raise LLMError(f"model nie odpowiedział: {last}")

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
