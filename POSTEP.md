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

## Do zrobienia / pomysły

- Codzienne uruchamianie pipeline'u (Harmonogram zadań Windows, np. 6:30) — wymaga włączonego komputera
  i OmniRoute.
- Publikacja dla studentów: `app/` na GitHub Pages (HTTPS → instalacja na iPhonie i offline) + codzienny push
  `offers.json`. Nie zrobione — czeka na decyzję użytkownika.
- Kaufland: wklejać link do aktualnej gazetki co tydzień (`stores.kaufland.links`).
- Składniki do rozważenia: schab/karkówka (częste promocje mięsa wieprzowego w Lidlu), karp, owoce.
- Ranking mógłby karać przepisy wymagające drogich opakowań XXL (teraz tylko informacja „przy kasie”).

## Znane drobiazgi

- Boczek surowy (Rzeźnik) liczy się jako „boczek” — przepisy z boczkiem działają z oboma.
- Model czasem podaje cenę bez opakowania → brak ceny jednostkowej → oferta widoczna w Promocjach, ale nie
  wpływa na koszt przepisów.
