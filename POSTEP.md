# Postęp — Obiad z Promki

## 2026-12-09 — pierwsza wersja

Zrobione:
- Źródła gazetek: Lidl (API Schwarz, tekst stron), Biedronka (obrazy stron z leaflet-api), Żabka (Publitas,
  tekst), Kaufland (tylko z linku `leaflets.kaufland.com` w `config.json` lub PDF), Stokrotka i Auchan (PDF/zdjęcia
  w `inbox/`). Kaufland www ma weryfikację Cloudflare, Stokrotka blokuje pliki w robots.txt, Auchan tylko
  prywatne API — tego nie obchodzimy.
- Odczyt stron modelem przez OmniRoute (`auto`, `reasoning_effort: low`), cache w `cache/llm/` (klucz: skrót
  obrazu + wersja promptu `v3`), obrazy stron 1600 px w `cache/img/`.
- Normalizacja ofert: ceny z mechanik, cena za jednostkę, daty (dni tygodnia, „tylko w środy 2.12, 9.12” → `days`),
  dopasowanie do 61 składników: wygrywa słowo kluczowe najbliżej początku nazwy, gotowe dania pomijane,
  cena jednostkowa poza 0,15–3× ceny bazowej = to nie ten produkt; duplikaty z dwóch stron łączone.
- 56 przepisów do 60 minut (szkice z modelu + walidacja + ręczne poprawki ilości).
- Aplikacja PWA (`app/`): pomysł dnia + lista, filtry (sklepy, posiłek, czas, dieta, porcje, „mam aplikacje
  sklepów”), 7 dni do przodu, arkusz przepisu z zakładkami sklepów, promocje z warunkami i linkiem do gazetki,
  koszt przy kasie za całe opakowania, lista zakupów do schowka/udostępnienia, zakładki Promocje i Info,
  tryb ciemny, service worker (najpierw sieć, offline z pamięci), ikony.
- Testy: `tests/test_offers.py` (pytest, 9) i `tests/engine.test.mjs` (node:test, 6).
- Sprawdzone w przeglądarce (widok telefonu, jasny i ciemny): bez błędów w konsoli.

Próbny odczyt (Lidl + Żabka, 10 pierwszych stron): 57 ofert, 30 dopasowanych do składników.

## 2026-12-09 (wieczór) — publikacja i codzienna aktualizacja

- Publiczne repozytorium https://github.com/sankii444/obiad-z-promki (commity jako
  sankii444@users.noreply.github.com), strona https://sankii444.github.io/obiad-z-promki/ — GitHub Actions
  (`pages.yml`) publikuje folder `app/` po każdej zmianie w `app/` na `main`. Service worker działa pod
  podścieżką `/obiad-z-promki/` (wszystkie ścieżki względne).
- Limit Gemini: `auto` wysyłał zapytania z obrazami do gemini-3.8-flash, którego darmowy limit to ok. 20
  zapytań dziennie (429 po 19 udanych). Potem OmniRoute trzymał każde zapytanie 30 s w kolejce i oddawał 502
  „queue budget”, a stary klient ponawiał to samo do ~30 min na paczkę. Teraz `llm.models` =
  gemini-3.1-flash-lite → codex/gpt-6-luna → auto; model po 2 porażkach z rzędu odpoczywa 1, 2, 4… do 15 min
  (flash-lite ma dzienny limit wyraźnie większy niż 20, ale łapie 429/502 z limitu na minutę przy 3 wątkach).
  Porównanie na tych samych stronach Lidla: flash-lite i gpt-6-luna odczytały je identycznie jak 3.8-flash
  (bez podpowiedzi tekstowej), w 10–15 s zamiast 40–100 s; na stronach Biedronki selekcja miniatur
  i odczyt też zgodne (flash-lite wybrał dodatkowo stronę z olejem).
- `tools/daily_update.py` + `tools/install_daily_task.ps1`: zadanie „Obiad z Promki - oferty” codziennie o 9:30
  (po odnowieniu limitów Gemini o 9:00), pythonw bez okna, log w `logs/`. Uruchamia OmniRoute przez explorer.exe,
  jeśli nie działa i nikt go właśnie nie startuje. Commituje tylko `offers.json` i tylko przy zmianie ofert.
- Testy: doszły `tests/test_llm.py` (przełączanie i odpoczynek modeli) i `tests/test_daily_update.py` (publikacja
  na tymczasowym repo: sam znacznik czasu = brak commita, commit tylko z `offers.json`, inna gałąź = stop)
  — razem 17 w pytest, 6 w node.

## Do zrobienia / pomysły

- Kaufland: wklejać link do aktualnej gazetki co tydzień (`stores.kaufland.links`).
- Składniki do rozważenia: schab/karkówka (częste promocje mięsa wieprzowego w Lidlu), karp, owoce.
- Ranking mógłby karać przepisy wymagające drogich opakowań XXL (teraz tylko informacja „przy kasie”).

## Znane drobiazgi

- Boczek surowy (Rzeźnik) liczy się jako „boczek” — przepisy z boczkiem działają z oboma.
- Model czasem podaje cenę bez opakowania → brak ceny jednostkowej → oferta widoczna w Promocjach, ale nie
  wpływa na koszt przepisów.
