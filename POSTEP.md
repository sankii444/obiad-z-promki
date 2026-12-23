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

## 2026-12-10 — pierwszy pełny odczyt, poprawki, rozpoznanie innych sieci

- Pełny odczyt (9.12 wieczorem): 211 stron w ok. 20 min (flash-lite 214 wywołań, 2 błędy; gpt-6-luna 2),
  904 oferty. Zadanie z Harmonogramu uruchomione ręcznie 10.12 o 00:12 przeszło całą drogę: wszystko z cache
  w 25 s, commit „Oferty z gazetek 2026-12-10: Biedronka 443, Lidl 162, Żabka 90” wysłany, LastTaskResult 0.
- Dopasowanie składników: słowa kluczowe po przyimku („z”, „w”, „na”, „do”, „o”) to nadzienie lub smak, nie
  produkt („Uszka z kapustą”, „Filety śledziowe z cebulą”), chyba że tuż przed przyimkiem jest kawałek mięsa
  lub ryby („Filet z łososia”, „Kostka z fileta mintaja”) — `head_end()` w `textnorm.py`. Dodatkowe wykluczenia
  dla mięsa mielonego (twaróg sernikowy mielony, pieprz mielony) i twarogu (pączki, serki).
- Oszczędność z promocji (`regularUnit()` w `engine.js`) liczona od ceny regularnej tego produktu z gazetki,
  a dopiero bez niej od ceny orientacyjnej składnika: pierogi 1 kg za 6,49 zł (normalnie 8,99) wychodziły
  „−11,17 zł dzięki promocjom” na danie za 4,54 zł, bo cena orientacyjna to 400 g za 8,99.
- Testy: 18 w pytest, 7 w node (doszły przypadki dopasowania i test oszczędności).
- Rozpoznanie innych sieci (strona główna, robots.txt, strona z gazetkami, po kilka zapytań):

  | Sieć | Jak publikuje gazetki | Ocena |
  |---|---|---|
  | Netto | platforma Tjek: `squid-api.tjek.com/v2/catalogs/<id>` (daty, liczba stron) i `/pages` (obrazy); robots bez ograniczeń | łatwe, jak Żabka |
  | Aldi | gazetki w iPaper (`files.cdn.ipaper.io` zabrania robotom), ale `aldi.pl/oferty.html` ma oferty z cenami w HTML | łatwe, bez modelu |
  | Dino | `marketdino.pl/gazetki/lista/standard/_payload.json`: daty, PDF i obrazy stron; robots bez ograniczeń dla gazetek | łatwe |
  | Intermarché | `intermarche.pl/gazetka/<id>` → PDF na `mobile.intermarche.pl`; robots bez ograniczeń | średnie (daty z okładki) |
  | POLOmarket | FlippingBook na `gazetki.polomarket.pl` (strony `./2/`, `./3/`…); brak robots.txt | średnie |
  | Delikatesy Centrum | `delikatesy.pl/gazetki`, obrazy stron na `static.delikatesy.pl` | średnie |
  | Carrefour | Cloudflare „Just a moment…” (403) na każdej stronie | tylko ręcznie (PDF) |
  | Kaufland | API Schwarz: „non-regionalized endpoint has been disabled” — tylko dla regionu | zostaje link/PDF |
  | Lewiatan | regionalne gazetki u pośredników (mojagazetka, gazetkowo) | pominąć |

## 2026-12-10 (rano) — Netto, Aldi i Dino

Decyzja użytkownika: dodać wszystkie trzy. Każda z tych sieci podaje ceny wprost, więc **nie ma odczytu modelem**
(`Leaflet.direct` + `Page.offers` w `net.py`; `run.py` pomija wtedy wybór stron i model). Pierwszy odczyt:
Netto 551 ofert, Dino 330, Aldi 68 (Aldi ma w ofercie tygodnia głównie rzeczy niespożywcze); całość < 5 s.

- **Netto** (`sources/tjek.py`): API Tjek, dealer `acc54D` (`config.json`). Katalogi bez „NonFood”, win,
  alkoholi i zabawek; „Katalog Xmass” zostaje, bo to głównie jedzenie (makaron, cukier, przyprawy). Z oferty:
  cena, `pre_price` (cena przed obniżką), gramatura (`quantity`), minimalna liczba sztuk (`pieces.min`),
  cena za kg/l z opisu, daty `run_from`/`run_till` w czasie polskim (`pl_time()`, bez tzdata). „2+2 gratis”,
  „druga sztuka -50%”: podana cena to cena sztuki poza zestawem → liczymy cenę efektywną, a podaną traktujemy
  jak regularną. Jedzenie od chemii/kosmetyków odróżnia lista `NON_FOOD` w `textnorm.py` (API nie ma kategorii;
  świąteczne zestawy Nivea/Old Spice itp.).
- **Aldi** (`sources/aldi.py`): kafelki z `aldi.pl/oferty.html` (pola po `data-testid`). „-50% PRZY ZAKUPIE
  2 SZT.” = kwota to już cena za sztukę przy zakupie 2; „-50% CO DRUGA SZT.” = kwota to cena drugiej sztuki,
  więc cena za sztukę to średnia z regularną. Cena regularna z przekreślenia albo z „CENA REGULARNA: …”.
  Daty z nagłówków zakładek („Poniedziałek-Niedziela 7-13.12”, „Od środy 9.12” → do niedzieli). Jedzenie
  po kategorii zdjęcia (`/dam/products/01..11_`), zdjęć nie pobieramy. Link oferty = strona produktu.
- **Dino** (`sources/dino.py`): dane Nuxt ze strony listy gazetek (`__NUXT_DATA__`, zapas: `_payload.json`),
  `hydrate()` rozwija format devalue. Przy produktach na stronach („hotspoty”) jest nazwa z gramaturą i cena —
  sprawdzone z obrazem strony 1 (twaróg 8,49, jaja 17,99, dorsz 26,99, ziemniaki 3,99: zgodne). Ceny sprzed
  obniżki brak → oszczędność od ceny orientacyjnej; produkty bez dopasowanego składnika mają `promo: false`
  (nie widać ich na liście „wszystkie”). Bez gramatury w nazwie (wędliny, mięso, „Jabłko kg”) = cena za kg.
  „1kg/800g” = masa netto 800 g. Gazetki alkoholowe pomijamy. Link oferty = obraz strony gazetki.
- Aplikacja: kolory Aldi #1E3A8A, Netto #FFD950 (z API Tjek), Dino #7AB51D; kto zapisał filtry wcześniej,
  dostaje nowe sieci zaznaczone (`known` w ustawieniach, `FIRST_STORES` w `app.js`). Opis w Info poprawiony.
- Przegląd dopasowań z nowych sieci → wykluczenia: łosoś/ryba „w galarecie”, ryba panierowana, kwas chlebowy,
  radler cytrynowy, pasztet „pomidor”, „Pomidory La Campagna” (puszka), mak mielony, jaja przepiórcze
  (wygrywały danie dnia: 18 szt. za 8,99 zł wyglądało na tanie jajka), bagietka czosnkowa; bagietka ma wagę
  250 g (ciabatta 80 g to nie cała bagietka). Gramy i mililitry liczą się zamiennie (śmietana 200 g).
- Testy: 31 w pytest (13 nowych w `tests/test_direct_sources.py`, dane o kształcie prawdziwych odpowiedzi),
  7 w node. `offers.json` przebudowany z cache (`--cache-only`) z nowymi wykluczeniami.

## 2026-12-10 (przed południem) — pierwszy przebieg z nowymi sieciami, Info bez zakończonych gazetek

- Zadanie o 9:30 przeszło (LastTaskResult 0): 174 strony, 2 wywołania modelu (brakujące strony Żabki),
  commit 4fb4075 wysłany. W Aldi doszły 2 sekcje („Od czwartku do niedzieli”, „Od soboty do niedzieli”),
  razem 94 oferty; dopasowania z nowych sekcji przejrzane — w porządku.
- Info: gazetki, które już się skończyły, są ukryte (`notEnded()` w `engine.js`), bo sklepy wciąż je wystawiają
  (Biedronka „Festiwal wędlin” 8–9.12 widoczny 10.12). Licznik przy sklepie liczy tylko oferty, które się nie
  skończyły; sklep z samymi zakończonymi gazetkami ma „brak aktualnych gazetek”. Odmiana: „443 oferty”,
  „551 ofert”. Testy w node: 8.
- Publikacja tej zmiany dwa razy nie przeszła (przebiegi 8 i 9): „No artifacts named github-pages”, choć
  artefakt powstał. Znany błąd akcji deploy-pages (https://github.com/actions/deploy-pages/issues/451): tuż
  po wgraniu artefaktu w tym samym zadaniu GitHub czasem go jeszcze nie widzi (opóźnienie bywa do ~1 min,
  potrafi się powtarzać). Ponowne uruchomienie przebiegu nie pomaga (drugi artefakt o tej samej nazwie).
  `pages.yml`: zadanie `build` wgrywa `app/`, osobne zadanie `deploy` publikuje, a gdy artefaktu nie widać,
  próbuje ponownie po 60 s. Przebieg 10 przeszedł (29 s, bez drugiego podejścia). Przy okazji `sw.js`:
  wersja `ozp-v3`. Gdyby publikacja kiedyś nie przeszła: nowy push zmieniający `app/` (albo codzienna
  aktualizacja ofert) publikuje wszystko od nowa.

## 2026-12-10 (po południu) — ikona i nazwa

- Nazwa zostaje „Obiad z Promki” (wybór użytkownika spośród: Promobiad, Tani Talerz, Micha z Promki).
  Żadna z tych nazw nie była zajęta przez aplikację; „Gazetkowo” jest zajęte (aplikacja z gazetkami).
  Najbliższa konkurencja: Moja Gazetka (gazetki + dział przepisów, ale bez układania obiadów z promocji).
- Nowa ikona (wariant „B2” z czterech szkiców): znak „%” z dwóch talerzy (białe, środek #FBD3C2) i żółtego
  widelca (#FFC93C) jako kreski, na pomarańczowym tle #E8552B. Odrzucone: garnek z %, ten sam znak
  z białym widelcem, miska z naklejką promocyjną; metka ze sztućcami i talerz-zegar źle wyglądały w małym rozmiarze.
- `tools/make_icons.py`: jedna geometria dla SVG i PNG (ścieżki SVG zamieniane na wielokąty, widelec rysowany
  pionowo i obracany o 45° na osobnej warstwie, rysunek 4x większy i zmniejszany). Maskable: rysunek
  zmniejszony do 0,8 (sięga 165 z 205 px koła bezpieczeństwa). `tests/test_icons.py`: rozmiary,
  strefa maskable, zgodność `icon.svg` z geometrią w skrypcie. Pytest: 35.
- `sw.js`: wersja `ozp-v4`. Na iPhonie ikona na ekranie głównym zapisuje się przy „Dodaj do ekranu
  początkowego”, więc po zmianie ikony trzeba usunąć aplikację z ekranu i dodać ją ponownie; Android
  i komputer podmieniają ikonę same po aktualizacji manifestu.

## 2026-12-11 — nowy wygląd: kolory „Bazylia” i pasek-kapsuła

- Prośba: „bardziej estetyczny i inna kolorystyka”, potem „inny rozstaw ikonek” na dolnym pasku. Wybór
  użytkownika („Tak, polecany”) spośród 4 zestawów kolorów (Bazylia, Bakłażan, Limonka, Malina)
  i 4 układów paska (dotychczasowy, Kapsuła, Środek, Zwarty): **Bazylia + Kapsuła**.
- Kolory są w zmiennych CSS (`styles.css`): tło #F3F0E8, karty #FFF, marka #1E5A44, akcent #F5C542
  (główny przycisk i oszczędność w karcie dnia, znaczniki rabatów); ciemny tryb: tło #0E1411,
  marka #3F9A72, karta dnia #1C4A39. Kolory sklepów (kropki) bez zmian.
- Wygląd: lżejsze fonty (600–700 zamiast 800–900), cienie zamiast obwódek, karta „Pomysł na dziś”
  w jednolitym kolorze marki z żółtym przyciskiem, spokojniejsze kafelki dni.
- Ikony interfejsu to obrysy SVG (`ICONS` i `icon()` w `app.js`, pasek w `index.html`); emoji zostały tylko
  przy jedzeniu (dania, kategorie). `offerConditions()` zwraca `{t, app}` zamiast tekstu z 🔑, a `condTags()`
  rysuje znaczniki (warunek z aplikacją sklepu dostaje ikonę klucza).
- Dolny pasek: wyśrodkowana, pływająca kapsuła; otwarta sekcja wypełniona kolorem marki z podpisem,
  pozostałe same ikony (podpis ukryty tylko wizualnie, czytnik ekranu go odczyta; `title` na przyciskach).
  `--tabbar: 70px` (kapsuła 56 px + 14 px od dołu): od tego liczą się dolny odstęp treści i toast.
- Ikona przekolorowana (`make_icons.py`: tło #1E5A44, środek talerzy #CFE3D7, widelec #F5C542). Manifest:
  `theme_color` i `background_color` #F3F0E8; `theme-color` w `index.html` osobno dla jasnego (#F3F0E8)
  i ciemnego trybu (#0E1411). `sw.js`: `ozp-v5`. Na iPhonie nowa ikona pojawi się dopiero po usunięciu
  i ponownym dodaniu aplikacji do ekranu początkowego.
- Sprawdzone: pytest 35, testy silnika 8/8, zrzuty wszystkich ekranów w obu trybach, strona na żywo
  w czystym Chrome (SW aktywny, cache `ozp-v5`). W panelu przeglądarki Claude rejestracja SW na stronie
  na żywo kończy się błędem „An unknown error occurred when fetching the script”: to sprawa panelu,
  bo lokalnie i w zwykłym Chrome działa.
- `tools/zrzuty.mjs`: `node tools/zrzuty.mjs <katalog poza repo> <zadania.json>` robi zrzuty 390x844 @2x
  przez Chrome DevTools (zadanie: `name`, `url`, `scheme` light/dark, opcjonalnie `wait`, `eval`, `delay`).
  Zwykłe `chrome --headless --screenshot` się nie nadaje (okno ma min. ok. 500 px szerokości), a zrzut
  strony z kilkoma iframe'ami bywa pusty.
- Uwaga przy edycji skryptem: `Path.write_text` w Windows zapisuje CRLF. `styles.css` i `app.js` mają CRLF,
  reszta plików LF, więc zapisywać `write_bytes` albo narzędziem Edit.

## 2026-12-11 (wieczór) — prawdziwe zdjęcia dań zamiast emoji

- Prośba: zamiast ikonek jedzenia prawdziwe zdjęcia, zrobione innym AI (nie kredytami Higgsfield, bo te są
  na Shortsy Price Decoded). Sprawdzone przez OmniRoute: ChatGPT (codex) odmawia, „Codex image_generation is
  unavailable on free-plan accounts” (konto jest darmowe); Gemini z klucza AI Studio: obrazy
  `gemini-2.5-flash-image` i `gemini-3.1-flash-image-preview` zwracają 429 (darmowy limit na obrazy wyczerpany
  lub zerowy). Zostało generowanie lokalne, za darmo, na RTX 4060.
- `tools/zdjecia_dan.py` + `tools/zdjecia_dan.json`: ComfyUI z `Spiderfoot\LocalVideo` (start:
  `Spiderfoot\LocalVideoTools\start_comfyui.cmd` przez Eksplorator) i model Wan 2.2 TI2V-5B, jedna klatka
  1280x704, 20 kroków uni_pc, cfg 5, shift 5, dekodowanie kafelkami; ok. 17 s na zdjęcie. Wersja z LoRA
  FastWan (4 kroki) daje rozmyte, „szyte” zdjęcia, więc odpada. Wspólny styl (biały talerz, jasny dębowy stół,
  światło z okna, kąt 45°) + opis każdego dania po angielsku; seed z crc32 id (stały, powtarzalny).
- Wynik: `app/img/dania/<id>.webp` 960x528 i `<id>-m.webp` 192x192 (kwadrat ze środka), surowe PNG
  w `cache/zdjecia/` (poza gitem). `app/data/photos.json` = lista dań ze zdjęciem; danie bez zdjęcia
  (albo gdy obrazek się nie wczyta, np. offline) pokazuje emoji. Zdjęcie ma 56/56 dań, razem 2,1 MB
  (średnio 34 KB duże + 4,5 KB miniatura, największe 52 KB); całość ok. 17 minut.
- Przejrzane wszystkie: trzy wymagały dokładniejszego opisu i drugiego podejścia (`--only`): pizza na tortilli
  wyszła złożona jak wrap, naleśniki z pomarańczowym nadzieniem zamiast twarogu, tortellini jak świderki.
  Przy nowym daniu zawsze obejrzeć zdjęcie, zanim trafi do aplikacji. Podgląd wszystkich naraz:
  `cache/zdjecia_wszystkie.jpg` (poza gitem).
- Aplikacja: zdjęcie na całą szerokość u góry karty dnia (16:9, na szerokim ekranie 2:1), miniatura 84 px
  na liście, zaokrąglone zdjęcie nad tytułem przepisu. W Info dopisek, że zdjęcia są poglądowe (z AI).
  `sw.js` `ozp-v6`: zdjęcia „najpierw pamięć” (nie ma ich w SHELL, pobierają się, gdy danie pojawi się
  na ekranie), `data/photos.json` w SHELL. Test `tests/test_photos.py` (lista ⊆ przepisy, oba rozmiary,
  brak osieroconych plików, rozmiary plików).
- Nowy przepis: dopisz opis w `zdjecia_dan.json`, uruchom ComfyUI i `tools/zdjecia_dan.py` (robi tylko
  brakujące). Inne ujęcie dania: `"seed": <liczba>` przy opisie i `--only <id>`; potem podbić `VERSION`
  w `sw.js`, bo zdjęcia są w pamięci telefonu na stałe. Po wszystkim zamknąć ComfyUI (trzyma kilka GB VRAM).
- Sprawdzone: pytest 39 (w tym 4 nowe), testy silnika 8/8, zrzuty w obu trybach (karta dnia, lista, przepis,
  Info), szeroki ekran (dwie kolumny, zdjęcie 2:1), konsola bez błędów; commit 7e5a35c, strona na żywo
  w czystym Chrome: zdjęcia się wczytują, SW aktywny z pamięcią `ozp-v6`.

## 2026-12-11 (wieczór) — 40 nowych przepisów (razem 96) i dwa nowe składniki

- Prośba: „to tylko 56 przepisów?”. Doszło 40 dań: więcej szybkich (do 20 min: 5 → 14), więcej ryb
  (4 → 11), dania z 7 nieużywanych dotąd składników (parówki, kalafior, kapusta kiszona, por, groszek,
  majonez, ciasto francuskie) i z wieprzowiny. Teraz każdy z 63 składników jest w co najmniej jednym przepisie.
  Razem: 44 mięsne, 41 wege, 11 rybnych; 80 na obiad, 48 na kolację.
- Nowe składniki: `wieprzowina` (schab, karkówka, łopatka, mięso na gulasz, polędwiczka; bez wędzonych,
  pieczonych, „na soli”, mielonego i wołowiny) i `makrela` (wędzona; bez sałatek, past i konserw).
  Testy dopasowania w `tests/test_offers.py`.
- Szkice: `tools/draft_recipes.py` (OmniRoute `auto`, odpowiadał gpt-6-luna; partie 09–14), sprawdzone
  przez `tools/check_recipes.py` bez uwag. `--merge` teraz tylko dopisuje nowe przepisy na końcu i nie rusza
  istniejących (4 przepisy z pierwszej partii mają ręczne poprawki, których nie ma w szkicach).
- Przejrzane ręcznie wszystkie 40: „Kluski śląskie” z gotowych kopytek → „Kopytka z sosem pieczarkowym”;
  w schabowych, kotletach jajecznych i szpinaku z jajkiem smażenie „w tym samym garnku” zamienione na patelnię.
- Poprawka w `pipeline/offers.py`: przy „drugi za 5 zł/kg” model wpisywał w cenę kwotę za drugą sztukę
  (łopatka w Biedronce wychodziła 5 zł/kg zamiast średnio 9,25 zł/kg przy zakupie dwóch). Teraz liczy
  średnią z dwóch sztuk i oznacza cenę jako szacowaną; test w `tests/test_offers.py`.
- Uwaga na `--cache-only`: pomija strony bez zapisanego odczytu, a pamięć jest po skrócie obrazu. Gdy sklep
  podmieni obrazki stron albo dojdzie nowa gazetka, przebudowa gubi oferty (tu np. dorsz i mintaj z Lidla).
  Przed publikacją porównać z poprzednim plikiem; w razie strat zrobić zwykły przebieg z modelem.
- offers.json z ręcznego, zwykłego przebiegu o 18:57 (19 wywołań gemini-3.1-flash-lite: nowa gazetka
  „Biek” Biedronki od 11.12, strony Lidla podmienione w ciągu dnia, strony wybrane przez nowe słowa):
  2017 ofert, 454 dopasowane (rano 1982 / 432), w tym 14 wieprzowiny (od 9,25 zł/kg) i 1 makreli.
  Wędlina „Schab/Szynka krucha” w plasterkach liczy się jako szynka, nie surowa wieprzowina.
- Zdjęcia: 40 nowych opisów w `zdjecia_dan.json`, wygenerowane tak samo jak poprzednie (18 s na zdjęcie,
  ok. 13 minut). Przejrzane wszystkie; poprawione dwa: bigos (wyszedł gulasz z całymi parówkami, prawie bez
  kapusty) i kopytka (wyszły jak pierogi; opis jako gnocchi + `"seed"`). Zdjęcie ma 96/96 dań: 192 pliki
  WebP, razem 3,6 MB (duże średnio 34 KB, największe 55 KB). `sw.js` bez zmiany wersji: nowe zdjęcia mają
  nowe adresy, a przepisy i `photos.json` idą „najpierw sieć”.
- Sprawdzone: pytest 39, testy silnika 8/8, `check_recipes.py` 0 uwag; zrzuty (karta dnia, filtr
  „do 20 min” = 14 dań, wszystkie z miniaturą, przepisy kotletów jajecznych i hot dogów w obu trybach).
  Nowe dania w rankingu: dziś 3 w pierwszej dwunastce, jutro 6.
- Na żywo (commit 221e7a1, wdrożenie ok. 25 s): 96 przepisów, 96 zdjęć, 63 składniki, 2017 ofert;
  w czystym Chrome karta dnia ze zdjęciem, filtr „do 20 min” — 12 miniatur wczytanych, pierwsze hot dogi, SW aktywny.

## 2026-12-11 (wieczór, 2) — 109 nowych przepisów (razem 205) i 8 nowych składników

- Prośba: „dodaj więcej przepisów, ma być ich mnóstwo, żeby nie było monotonii”. Doszło 109 dań: 15 zup,
  15 makaronów i gnocchi, 13 z kaszą lub ryżem (kuskus, kaszotto, jambalaya, tikka masala, risotto, curry
  z tofu), 18 polskich (śledzie, placek po węgiersku, kopytka z kapustą, racuchy, naleśniki, kluski
  kładzione, gzik, bitki, wątróbka), 10 z drobiu, 6 z mielonego i pizze, 12 rybnych, 20 szybkich kolacji
  (sałatki, kanapki, tosty, jajecznica, hummus, tofucznica). Razem 205: 91 wege, 86 mięsnych, 28 rybnych;
  167 na obiad, 94 na kolację; do 20 min 36 (było 14), 21–30 min 45, 31–45 min 90, 46–60 min 34.
- Nowe składniki (71 zamiast 63): `sledz` (filety, matjasy, krajanka; bez koreczków, sałatek, śledzi
  w sosach i zalewach), `watrobka` (drobiowa), `makrela_puszka` (makrela lub szproty w pomidorach),
  `ser_topiony`, `tofu`, `buraki`, `jablka`, `banany`. Kasza ma w nazwie też jaglaną i kuskus (słowa
  kluczowe już były). 23 nowe przypadki w `tests/test_offers.py`; „Ser topiony bloczek” i „Wiejskie filety
  śledziowe z cebulą” mają teraz swoje składniki (wcześniej test oczekiwał braku dopasowania).
- Oferty: zwykły przebieg z modelem o 19:43 (7 wywołań gemini-3.1-flash-lite): 2020 ofert, 503 dopasowane
  (było 454): śledź 22 (od 19,99 zł/kg), ser topiony 11, jabłka 7, buraki 4, makrela/szproty w pomidorach 2,
  wątróbka 1, banany 1, tofu 0. Zniknęło 15 ofert z podmienionych stron Lidla, żadna nie pasowała do składnika.
- Szkice: w `tools/draft_recipes.py` linia „---” zaczyna nową serię partii (stara partia 14 ma 5 dań
  i wchłonęłaby nowe); partie 15–30, odpowiadał gpt-6-luna. Przejrzane ręcznie wszystkie 109. Poprawki:
  model zamienił kuskus i kaszę jaglaną na bulgur i jęczmienną (nazwa składnika ich nie wymieniała) —
  przywrócone; czosnek wpisany do „szafki” → składnik; kumin (spoza listy przypraw) → chili/oregano;
  mąka, bułka tarta i musztarda jako składniki → szafka; tortellini i pierogi w daniach wege doprecyzowane
  („z serem lub szpinakiem”, „ruskich”, także w starym przepisie z tortellini); sos serowy z brokułem na
  serze topionym; smażenie „w tym samym garnku” po odcedzeniu ziemniaków → patelnia; wrap grzany przed
  nałożeniem sałaty; jajka gotowane razem z ziemniakami opisane wprost; id skrócone do ≤ 50 znaków.
- Koszt porcji (ceny bazowe): od 1,10 zł (aglio e olio) do 15,55 zł (krewetki), mediana 5,58 zł.
- Zdjęcia: 109 nowych opisów w `zdjecia_dan.json` (bez dodatków, których nie ma w przepisie), wygenerowane
  lokalnie (18 s na zdjęcie, ok. 35 min). Przejrzane wszystkie; 14 poprawionych opisem i `"seed"`:
  gołąbki bez zawijania (wychodziły zawinięte; pomogło dopiero niewspominanie o „cabbage roll”), dwie
  wątróbki (wyglądały jak cała pierś), śledź z cebulką (cała ryba), sałatka śledziowa (bez śledzia),
  zapiekanka rybna (rybia głowa; „no fish head” w opisie nie pomaga, pomogła zapiekanka typu gratin
  z „small cubes of white fish fillet”), kurczak z kopytkami (raz tortellini, raz pierogi; opis jako
  gnocchi), caprese (bez mozzarelli), sałatka z tortellini (wyszedł świderek), jambalaya (nie było ryżu),
  shepherd's pie, jajka w sosie musztardowym, kopytka z kiszoną kapustą, sałatka z makrelą wędzoną.
  Zdjęcie ma 205/205 dań: 410 plików WebP, razem 7,95 MB (duże średnio 33 KB, największe 55 KB).
- Sprawdzone: pytest 39, testy silnika 8/8, `check_recipes.py` 0 uwag; zrzuty (karta dnia z nowym
  daniem, „Pokaż wszystkie” — 204 karty, wszystkie z miniaturą, filtr „do 20 min” — 35 kart + karta
  dnia, przepisy śledzia w śmietanie i sałatki gyros w obu trybach). Nowe dania w rankingu: dziś 9
  w pierwszej dwunastce, jutro 8.
- Na żywo (commit 65d5ac0, wdrożenie ok. 15 s): 205 przepisów, 205 zdjęć w `photos.json`, 71 składników,
  2020 ofert; w czystym Chrome karta dnia ze zdjęciem (kurczak w sosie koperkowym), „Pokaż wszystkie” —
  204 karty z miniaturą, 0 emoji, widoczne miniatury wczytane, SW aktywny; przepis gołąbków ze zdjęciem.
  Podglądy: `cache/zdjecia_nowe109.jpg`, `cache/zrzuty_205_przepisow.jpg`.

## 2026-12-11 (noc) — analiza wszystkich 205 przepisów

- Audyt skryptem: kroki ↔ składniki ↔ szafka, ilości na porcję, czasy, dieta, tekst, szacunek kcal
  i białka, podobne składy. Skrypt był jednorazowy i nie trafił do repo. Starsze 96 przepisów przeczytane w całości, z nowszych 109 te, które
  audyt oznaczył.
- Poprawione (commit d4c47c5, 49 zmian w 35 przepisach):
  - 14 dań wege miało w szafce zwykłą kostkę rosołową, a popularne kostki są z kurczaka →
    „kostka warzywna” w szafce i w krokach;
  - szafka zgodna z krokami:
    - sól w 3 przepisach z ryżem lub brokułem „w osolonej wodzie”;
    - usunięty nieużywany kumin (2 przepisy) i olej (zupa szpinakowa);
    - „czosnek” i „czosnek suszony” → „czosnek granulowany” (3 przepisy);
    - „natka/koperek suszony” → „natka suszona”;
  - kroki:
    - liść laurowy w kapuśniaku, cukier w pomidorowej, kostka w zupie kokosowej;
    - przyprawy po imieniu w gulaszu z kiełbasy;
    - w zapiekance makaronowej brokuł „na ostatnie 4 minuty” i „1 łyżka mąki”;
  - ilości:
    - z gramami: ogórkowa, krem z soczewicy, pierogi z boczkiem, placki z cukinii, sałatka gyros,
      placki ziemniaczane;
    - „1 czubata łyżka majonezu” zamiast „1⅓ łyżki”;
  - schabowe 45 min zamiast 60, bo ziemniaki gotują się w czasie panierowania;
  - dwie wskazówki (leczo, sałatka grecka).
- Bez zmian (fałszywe alarmy audytu):
  - „około 3 minut” to poprawny dopełniacz;
  - „koperty” w naleśnikach;
  - czasy z krokami równoległymi (burrito, udka, ziemniaki z kiełbasą, sałatka ziemniaczana);
  - ilości typu „2 papryki (ok. 200 g każda)”.

  Tagi przepisów nie są nigdzie wyświetlane, więc ich niespójność nie przeszkadza (np. „szybkie” przy 25–35 min).
- Do decyzji — lekkie obiady:
  - 11 przepisów oznaczonych jako obiad ma tylko ok. 210–360 kcal na porcję:
    - zupy bez pieczywa: kalafiorowa, szpinakowa, ogórkowa, barszcz, z ciecierzycy, krem z pora,
      krem z kalafiora, krem z papryki;
    - placki z cukinii, kotlety z ciecierzycy, kalafior zapiekany.
  - 2 kolacje mają ok. 260–290 kcal (sałatki z burakami i z ciecierzycą).
  - Pomysł: pieczywo albo inny dodatek jako stały składnik, albo zostawić im tylko „kolacja”.
- Do decyzji — monotonia propozycji. Symulacja 11–17.12 (wszystkie sklepy, bez filtrów):
  - karta dnia: tylko 4 różne dania w 7 dni (ryba w sosie koperkowym 3 razy, pierogi zapiekane 2 razy);
  - pierwsza dwunastka: 41 różnych dań z 205;
  - powód: losowość w wyniku to najwyżej 2,2 pkt, a oszczędność z gazetek ważnych cały tydzień daje
    kilkanaście punktów.
- Statystyki — główna baza (stały składnik):

  | Baza | Liczba przepisów |
  |---|---|
  | ziemniaki | 50 |
  | makaron | 37 |
  | ryż | 35 |
  | pieczywo | 23 |
  | bez bazy | 21 |
  | kasza | 16 |
  | tortilla | 9 |
  | kopytka i pierogi | 8 |
  | ciasto francuskie | 6 |

- Statystyki — główne białko:

  | Białko | Liczba przepisów |
  |---|---|
  | kurczak | 33 |
  | wędliny | 29 |
  | ser i twaróg | 29 |
  | ryby | 28 |
  | jajka | 24 |
  | same warzywa | 22 |
  | strączki i tofu | 16 |
  | mięso mielone | 14 |
  | wieprzowina | 8 |
  | wątróbka | 2 |

- Statystyki — pozostałe:
  - zup jest 23;
  - kolacji do 20 min jest 36;
  - porcja ma w medianie ok. 600 kcal i 27 g białka (szacunek bez soli, przypraw i części mąki).

## 2026-12-11 (noc, 2) — rotacja propozycji

- Problem z analizy przepisów: przy gazetkach ważnych cały tydzień wygrywały te same dania. Bez rotacji
  w tygodniu 7–13.12 były tylko 4–6 różnych kart dnia (zależnie od filtrów), a pierwsza trzynastka
  pokazywała w tygodniu 24–41 dań z 205.
- `engine.js`:
  - `suggest()` liczy dni po kolei od poniedziałku tego tygodnia, z tymi samymi filtrami. Dania z karty
    dnia tracą 3,5 pkt, a z pierwszej trzynastki 1,6 pkt; kara maleje ×0,7 z każdym dniem.
  - „Pomysł na dziś” nie powtarza się w tym samym tygodniu, chyba że nie ma innych dań.
  - `diversify()` rozsuwa podobne dania w pierwszej trzynastce: 3,5 pkt × podobieństwo.
  - `similarity()` liczy podobieństwo: wspólne rdzenie słów z nazwy; ta sama baza i to samo białko = 0,6;
    te same pierogi, kopytka, tortellini, tortilla lub ciasto = 0,4; dwie zupy = 0,3.
  - Wagi są w `ROTATION`. `rotate: false` przywraca stary ranking (używa go test).
  - Wynik jest powtarzalny: każdy dzień przelicza poprzednie dni, więc telefon nic nie zapamiętuje.
    Czas liczenia ok. 9,5 ms w niedzielę (7 dni) wobec 0,8 ms bez rotacji.
- Symulacja (wszystkie sklepy, 6 zestawów filtrów, tygodnie 7.12 i 14.12):

  | Wskaźnik | Przed | Po |
  |---|---|---|
  | różne karty dnia w tygodniu | 3–6 z 7 | 7 z 7 |
  | różne dania w pierwszej trzynastce przez tydzień | 24–41 | 45–61 |
  | pary podobnych dań w trzynastce dziennie | 5–19 | 0,7–4,7 |

  Karty dnia mają nadal 3–5 promocji. Średnia oszczędność karty dnia spadła o 0–1,7 zł, bo nie zawsze
  wygrywa danie z największą oszczędnością.
- Ponowny start rotacji co poniedziałek. Wtedy i tak zmienia się większość gazetek, więc powtórka
  z niedzieli jest mało prawdopodobna.
- Testy silnika: 11/11. Nowe testy:
  - przez tydzień tych samych promocji 7 różnych kart dnia (bez rotacji są powtórki);
  - wynik jest powtarzalny;
  - `diversify` i `similarity`;
  - daty.
- Lokalnie: brak błędów w konsoli; dziś karta dnia to kurczak w sosie koperkowym (nie był kartą od
  poniedziałku), jutro ryba w panierce zamiast ryby w sosie koperkowym.
- Na żywo (commit 836747f, w czystym Chrome przez `tools/zrzuty.mjs`):
  - `engine.js` z `ROTATION`, service worker aktywny i steruje stroną;
  - dziś kurczak w sosie koperkowym, jutro ryba w panierce, 12 kart.

  W panelu przeglądarki aplikacji Claude service worker strony na GitHub Pages się nie rejestruje („An unknown error
  occurred when fetching the script”, choć sw.js zwraca 200). Na localhost rejestruje się normalnie, więc to
  ograniczenie panelu, a nie aplikacji.

## 2026-12-11 (noc, 3) — sycące obiady

- 11 lekkich obiadów (ok. 210–360 kcal na porcję) dostało tani dodatek pasujący do dania. Id przepisów bez
  zmian (od nich zależą zdjęcia), zmieniły się nazwy:

  | Danie (nowa nazwa) | Dodatek | kcal | Białko | Koszt porcji* |
  |---|---|---|---|---|
  | Zupa ogórkowa z ziemniakami | 4 kromki chleba, ziemniaki 350 → 400 g | 307 → 576 | 5 → 14 g | 2,10 → 3,18 zł |
  | Placki z cukinii z fetą i sosem czosnkowym | 100 g fety w masie, mąka w gramach | 240 → 475 | 12 → 23 g | 4,39 → 5,76 zł |
  | Kotlety z ciecierzycy z kuskusem i sosem jogurtowym | 120 g kuskusu | 340 → 550 | 15 → 22 g | 2,49 → 3,24 zł |
  | Zupa krem z kalafiora z serem i grzankami | ser topiony, 3 kromki na grzanki | 350 → 515 | 12 → 19 g | 3,14 → 4,73 zł |
  | Kalafior zapiekany z ziemniakami i serem | 400 g ziemniaków w naczyniu | 324 → 535 | 18 → 24 g | 4,59 → 5,29 zł |
  | Zupa krem z pora i ziemniaków z grzanką z serem | grzanki z serem z patelni | 334 → 588 | 7 → 19 g | 2,78 → 4,33 zł |
  | Barszcz czerwony z ziemniakami i fasolą | puszka fasoli, śmietana | 329 → 512 | 7 → 16 g | 1,50 → 3,11 zł |
  | Zupa z ciecierzycy z makaronem i szpinakiem | 100 g drobnego makaronu | 307 → 482 | 13 → 19 g | 3,93 → 4,38 zł |
  | Krem z pieczonej papryki z fetą i grzankami | 100 g fety | 363 → 493 | 10 → 17 g | 5,56 → 6,93 zł |
  | Zupa kalafiorowa z kurczakiem i ziemniakami | 300 g filetu, śmietana zamiast mleka | 209 → 472 | 9 → 44 g | 2,62 → 7,04 zł |
  | Zupa szpinakowa z jajkiem na twardo | 2 jajka na osobę, 4 kromki chleba | 234 → 512 | 15 → 28 g | 3,66 → 5,75 zł |

  \* ceny regularne z `ingredients.json` (bez promocji).
- Przy okazji:
  - kotlety z ciecierzycy miały błędną radę o „połowie ciecierzycy” (240 g po odsączeniu to cała puszka);
    teraz rada o kuskusie;
  - kalafiorowa jest teraz mięsna (wege 91 → 90, mięsne 86 → 87).
  - Kroki i spiżarnie dopasowane do dodatków: woda do kuskusu, kostka rosołowa w kalafiorowej, grzanki
    z serem robione w czasie gotowania zupy.
  - Czasy: kalafior zapiekany 45 → 50 min, zupa z ciecierzycy 25 → 30, kalafiorowa 40 → 45.
- Zdjęcia: 7 dań wygląda teraz inaczej (kuskus, ziemniaki w zapiekance, grzanka, fasola i śmietana, feta,
  kurczak), więc zrobiłem nowe zdjęcia lokalnie (ComfyUI + Wan 2.2, ok. 17 s na zdjęcie; ComfyUI potem
  zamknięty).
  - Przy trzech zdjęciach pierwsza próba nie wyszła:
    - krem z pora: ser na grzance wyszedł jak żółtko; poprawione dokładniejszym opisem;
    - kalafiorowa: jeden wielki kawałek kurczaka, a kalafiora nie było widać; poprawione dokładniejszym opisem;
    - zupa z ciecierzycy: w trzech próbach model rysował tylko ciecierzycę, bez makaronu; zostało zdjęcie
      z pomidorami i szpinakiem.
  - Pozostałe 4 zdjęcia pasują bez zmian: feta jest w środku placków, ser topiony rozpuszczony w zupie,
    chleb leży obok zupy.
  - `sw.js` `ozp-v7`, bo zdjęcia są w pamięci telefonu „najpierw pamięć”.
- Sprawdzone:
  - audyt: wszystkie 11 ma 472–588 kcal i 14–44 g białka; kolejne uwagi audytu przy nich to tylko
    „ziemniaki 75–125 g na porcję” w zupach i „makaron 50 g na porcję” w zupie, czyli fałszywe alarmy
    (ziemniaki zagęszczają, makaron do zupy);
  - `check_recipes` 0 problemów (mediana kosztu porcji 5,58 → 5,69 zł), pytest 39, testy silnika 11/11;
  - lokalnie: nowe nazwy, kroki i zdjęcia w przepisach, stara pamięć `ozp-v6` usunięta, konsola bez błędów;
  - na żywo (commit 84506cf, czysty Chrome przez `tools/zrzuty.mjs`): service worker `ozp-v7` aktywny,
    przepisy z nowymi nazwami i zdjęciami; pliki zdjęć na stronie identyczne z lokalnymi (SHA-256).
- Lekko poniżej progu 430 kcal zostały: krem z brokułu (426), nuggetsy (421), krem z soczewicy (417)
  i zupa rybna (408). Do tego kilka obiadów ma mało białka (10–13 g): risotto, gnocchi z pesto, aglio e olio,
  placki ziemniaczane, pomidorowa, kartoflanka, pieczarki w śmietanie, ziemniaki pieczone. To normalne
  porcje tych dań, więc zostawione.

## 2026-12-11 (noc, 4) — dopracowanie z każdej strony

- Silnik: przy wyborze promocji liczy się to, ile trzeba kupić (`purchase`, `pickDeal`, `LEFTOVER_WASTE`
  w `engine.js`).
  - Wcześniej zawsze wygrywała promocja z najniższą ceną za kg, nawet 6 l mleka („przy zakupie 6 szt.”)
    do 100 ml sosu, 4 kg worek cebuli do jednej cebuli albo masło klarowane jako „masło”.
  - Teraz koszt zużytej ilości plus część resztek porównujemy ze zwykłym zakupem. Jako stratę liczymy:
    kasza, puszki, mrożonki, dodatki 15%; mięso i ryby 25%; nabiał i warzywa 30%; pieczywo 50%.
    Indeks trzyma wszystkie promocje sklepu dla składnika (`all`), nie tylko najtańszą za kg.
  - Bez promocji: warzywa kupujesz w całych sztukach (`piece`), mięso, ryby i ziemniaki na wagę (nowa flaga
    `loose` przy 8 składnikach w `ingredients.json`), resztę w opakowaniu z cennika.
  - „2+1 gratis” albo „drugi 50% taniej” bez gramatury (36 ofert): zakładamy zwykłe opakowanie (mięso ok. 500 g)
    razy wymaganą liczbę sztuk; wcześniej kwota przy kasie tych zakupów była zaniżona.
  - Efekt na 13 pierwszych propozycjach z 4 dni (52 dania, wszystkie sklepy):
    - mediana „przy kasie / koszt dania”: 4,16 → 3,03;
    - dania, przy których kasa przewyższa koszt dania o ponad 15 zł: 41 → 24;
    - najwyższa kwota przy kasie: 58 → 34 zł; kurczak w sosie koperkowym 35,86 → 10,85 zł.
    - `suggest` trwa ok. 15 ms.
  - Zmienił się ranking, więc i „Pomysł na dziś”: 11.12 makaron z krewetkami (5,20 zł/porcja), 12.12 sałatka
    jarzynowa z pieczywem, 13.12 szpinak z jajkiem sadzonym, 14.12 kotlety jajeczne.
- Wyszukiwarka przepisów nad listą: szuka w nazwie, składnikach, tagach, posiłku i diecie. Działa bez polskich
  znaków, od początku słowa („sos” nie znajduje „łosoś”) i z ucinaniem końcówek („ziemniaki” znajduje
  „ziemniakami”). Wyniki: kurczak 34, łosoś/losos 4, „makaron szpinak” 3, ziemniaki 53, ryby 28, „kolacja wege” 57.
- Z promocji do przepisów: przy każdej promocji przycisk „N przepisów” (przy obecnych filtrach, bez składników
  opcjonalnych). Przenosi do listy przepisów z tym składnikiem.
- Filtry:
  - przyciski „Gotowe” i „Wyczyść filtry” (ten drugi widać, gdy coś zmieniono);
  - przy każdym sklepie liczba promocji, także 0; sklepy bez promocji idą na koniec;
  - porcje do 8, jak w przepisie;
  - podtytuł pokazuje wybrany czas.
- Przepis:
  - tytuł karty przeglądarki to nazwa dania;
  - zły albo stary link `#p/...` zamyka przepis, czyści adres i pokazuje „Nie znaleziono tego przepisu”;
  - karty na liście są linkami (Ctrl+klik otwiera nową kartę);
  - kroki da się odhaczać z klawiatury;
  - na liście zakupów warzywa są w sztukach: „Papryka — 100 g (kup 1 szt.)”.
- Info:
  - nazwy gazetek bez powtórzeń: „Biedronka: Codziennie niskie ceny P - oferta od 10.12” → „Codziennie niskie
    ceny”, a Netto „Gazetka T51A Food 2026” → „Gazetka spożywcza”;
  - bez notatek technicznych (np. „wklej link w config.json”);
  - sieci bez gazetek mają plakietkę „bez gazetki” i zdanie wyjaśnienia;
  - przycisk „Zainstaluj aplikację” na Androidzie (`beforeinstallprompt`); w zainstalowanej aplikacji karty
    instalacji nie ma;
  - „Jak to działa?” wspomina o rotacji.
- Manifest: skrót „Promocje” (przytrzymanie ikony na Androidzie). `?tab=promocje` i `?tab=info` działają też jako
  zwykłe linki.
- Aplikacja w tle:
  - po powrocie po północy przechodzi na nowy dzień;
  - po 30 min od wczytania pobiera świeże dane;
  - gdy nie da się wczytać danych, pokazuje „Sprawdź połączenie z internetem” z przyciskiem „Spróbuj ponownie”
    i sama ponawia po powrocie sieci.
- Dostępność:
  - `aria-pressed` w filtrach i sklepach przepisu, `aria-current` w dolnym pasku;
  - opisy dni dla czytnika („Dziś 11.12, 59 składników w promocji”) i nazwane grupy filtrów;
  - widoczna ramka fokusu i `<noscript>`.
- Laptop (od 900 px szerokości): zdjęcie dania po lewej, opis po prawej; promocje w dwóch kolumnach.
- Drobne:
  - „Nadziś” → „Na dziś”;
  - wspólna odmiana liczebników (`plural`);
  - licznik „205 przepisów” bez dopisku, gdy wszystkie mają promocje;
  - komunikaty w jednej linii.
- Aktualizacja bez ryzyka: przy wolnej sieci service worker może podać nowy `app.js` ze starym `engine.js` albo
  `index.html` z pamięci.
  - Dlatego `app.js` importuje z `engine.js` tylko to, co już było, a nowe elementy strony obsługuje warunkowo
    (`on`, `show`, `text`).
  - `sw.js` bez zmian (`ozp-v7`).
- Sprawdzone:
  - pytest 39; testy silnika 12/12, w tym nowe: duże opakowanie i „przy zakupie 6 szt.” przegrywają przy małej
    ilości, 30 jajek wygrywa, „2+1” boczku tylko przy 400 g;
  - `check_recipes` 0 problemów;
  - lokalnie w panelu: konsola bez błędów, wyszukiwarka, filtry, północ, klawiatura, laptop 1280×800;
  - zrzuty telefonu w obu motywach;
  - na żywo (commit f8dff7e, czysty Chrome przez `tools/zrzuty.mjs`): service worker `ozp-v7` aktywny;
    „kurczak” → 34 przepisy; `?tab=promocje` → Promocje z czystym adresem; 360 promocji z linkiem do przepisów;
    „Parówki” → 3 przepisy; sklepy z liczbami; zły link → komunikat; nazwy gazetek w Info; tytuł karty z nazwą
    dania.

## 2026-12-12 — kwota przy kasie w rankingu

- Na prośbę „Tak, uwzględnij”: kolejność propozycji bierze pod uwagę, ile zapłacisz przy kasie.
  - Wszystkie wagi oceny są w stałej `SCORE` w `engine.js`.
  - Nowa waga `leftovers: 0.2` to kara za każdą złotówkę zapłaconą przy kasie ponad koszt dania (resztki: całe
    opakowania, „przy zakupie 3 szt.”, 1+1 gratis).
  - Każda propozycja ma pole `checkout`.
- Wybór wagi: porównałem 0–0,4 na 4 i 7 dniach w trzech ustawieniach (wszystkie sklepy, Biedronka+Lidl, wege).
  - Przy 0,15 oszczędność prawie się nie zmienia.
  - Przy 0,2 kwota przy kasie spada wyraźniej, a po doliczeniu 30% resztek jako straty to najtańszy wariant.
  - 0,25 niewiele już dodaje.
- Uczciwa kwota przy kasie (bez tego ranking promowałby dania z zaniżoną kwotą):
  - oferta bez gramatury, ale z ceną za sztukę i ceną jednostkową: opakowanie = cena / cena jednostkowa
    (13 ofert: jaja „Od Kokoszki” 14,99 zł po 0,75 zł = 20 jaj, feta 200 g, tuńczyk 120 g, ogórki 405 g,
    śledzie 540 g). Wcześniej przy kasie liczyła się tylko zużyta ilość, np. 3 zł za 4 jajka;
  - cena za kg z „Mega/Maxi Paka”, XXL, „porcja rodzinna” albo „pakowany próżniowo” w nazwie oznacza co najmniej
    1 kg (9 ofert: filety Mega Paka i XXL, łosoś „porcja rodzinna”, schab, łopatka i podudzie próżniowo).
    Wcześniej taka oferta była liczona na wagę: 250 g filetu z Mega Paki to 3,25 zł przy kasie;
  - reszta mięsa za kilogram (kiełbasa z lady w Dino, filety w Aldi) dalej na wagę, bo gazetki nie podają wagi
    tacki (w `offers.json` jest tylko „kg” albo „1 kg”).
- Karta „Pomysł na dziś”: „przy kasie ok. X zł” zamiast „razem X zł”. Bez podpowiedzi `title`, bo czytnik ekranu
  czytał ją zamiast kwoty.
- Efekt na tygodniu 12–18.12 (13 pierwszych propozycji dziennie = 91 dań, wszystkie sklepy, w obu wariantach
  już z uczciwą kwotą przy kasie):

  | | stary ranking | nowy |
  |---|---|---|
  | kwota przy kasie (mediana / średnia) | 21,96 / 21,65 zł | 16,46 / 16,58 zł |
  | ponad koszt dania (mediana / średnia) | 15,06 / 14,42 zł | 9,19 / 9,81 zł |
  | dania z resztkami za ponad 15 zł | 46 | 22 |
  | oszczędność (mediana / średnia) | 4,22 / 3,88 zł | 3,13 / 3,45 zł |
  | koszt porcji (średnia) | 3,62 zł | 3,38 zł |

  „Pomysł na dziś” w nowym rankingu:
  - 12.12 ryż z kurczakiem i mrożonymi warzywami (3,11 zł/porcja, przy kasie 8,32 zł). Stary ranking dawał tu
    schab w sosie pieczarkowym z całym schabem próżniowo, czyli 24,64 zł przy kasie;
  - 13.12 leczo z kiełbasą (12,83 zł);
  - 14.12 ryba w sosie koperkowym (18,02 zł);
  - 15.12 ryba w panierce (26,60 zł);
  - 16.12 pierogi zapiekane (20,76 zł);
  - 17.12 leniwa lasagne (28,62 zł);
  - 18.12 domowe burgery (13,84 zł).

  `suggest` trwa ok. 9–12 ms.
- Sprawdzone:
  - testy silnika 13/13, w tym nowe: ranking na własnych składnikach (bez kary wygrywa danie z resztkami, z karą
    to bez resztek); Mega Paka do 100 g nie, do 250 g tak, przy kasie 12,99 zł; 20 jaj za 14,99 zł; schab
    próżniowo 1 kg, a kiełbasa z lady na wagę;
  - pytest 39;
  - lokalnie: kwota na karcie dnia równa kwocie w przepisie, konsola bez błędów;
  - na żywo (commity f48d4a3 i b9210dc, czysty Chrome przez `tools/zrzuty.mjs`): service worker `ozp-v7`,
    karta dnia „przy kasie ok. 8,32 zł” i ta sama kwota w przepisie, oba motywy.

## 2026-12-15 — plan posiłków na 1–7 dni, sprzęt, bez zdjęć

Prośba: filtry planowania (śniadanie, obiad, kolacja), plan od 1 dnia do tygodnia, wege / mięsne, sprzęt
(mikrofalówka, piekarnik, airfryer, kuchenka), całkiem bez obrazków — same nazwy, a opis po rozwinięciu.

- Dane:
  - 4 nowe składniki (płatki owsiane, serek wiejski, dżem, owoce mrożone) = 75; 13 ofert z dziś dopasowanych
    na nowo;
  - przepisy dostały sprzęt: `equipment` = grupy (AND) zamienników (OR), np. `[["kuchenka"], ["piekarnik",
    "airfryer"]]`, `[]` = bez gotowania (16 przepisów); kroki opisują pierwszy sprzęt z grupy, a `alt`
    (45 przepisów) mówi, jak zrobić to w zamienniku; 18 dawnych przepisów oznaczonych też jako śniadanie;
    emoji usunięte;
  - 28 nowych przepisów (szkice gpt-6-luna, batch_31–34, każdy przeczytany i poprawiony: ilości owsianki
    na noc i serka, jajka na miękko od wrzątku 4–6 min, parówki w mikrofalówce nakłute, mąka do „z szafki”);
    razem 233: 35 śniadań, 178 obiadów, 107 kolacji; `check_recipes.py`: 0 problemów, koszt porcji 1,10 /
    5,53 / 15,55 zł (min / mediana / max).
- `app/planner.js` (nowy): plan dzień po dniu z zapasem resztek, ocena dania (ranking silnika + zapas − nowe
  resztki ważone `WASTE` − gotówka − podobieństwo: ta sama baza / białko / nazwa, najmocniej tego samego dnia −
  długie śniadanie w dzień roboczy), odrzucanie sklepów z małą oszczędnością, wyjścia na zakupy (okna zakupów,
  najmniej wyjść), resztki po planie. Resztka jest dobra do „ostatni możliwy dzień zakupu + trwałość”, a jej
  zjedzenie przesuwa zakup bliżej (okno `need`). Na 100 planach (4 warianty × 25 losowań) to dało 103,72 zł
  przy kasie zamiast 105,37, psujące się resztki 8,99 zł zamiast 12,64, ale 1,98 wyjścia zamiast 1,72.
- Interfejs (wersja plików 8):
  - zakładki Plan / Przepisy / Promocje / Info; ustawienia: posiłki, dni 1–7 od dziś albo od jutra,
    dieta Wszystko / Mięsne (z rybami) / Wege, sprzęt (domyślnie kuchenka, piekarnik, mikrofalówka; airfryer
    wyłączony), czas, porcje, aplikacje, sklepy;
  - Plan: zielona karta (kasa za plan, oszczędność, sklepy, dni zakupów, „Zmień”, „Lista zakupów”, „Nowy plan”)
    i dni z wierszami dań; po dotknięciu opis w miejscu (fakty, sprzęt z notą „Bez piekarnika?”, koszt, składniki
    z promocjami i „z zapasu”, z szafki, kroki, wskazówka, „Inny przepis”, „Udostępnij”);
  - plan w `localStorage` `ozp-plan-v1` (`slots`, `skip`, `checked`, `seed`): sklepy / porcje / aplikacje
    tylko przeliczają ceny, inne ustawienia zachowują pasujące dania, skończony plan losuje się od nowa;
  - lista zakupów: wyjścia → sklepy, odhaczanie, „z szafki”, co zostanie (zjedz w kilka dni / poczeka),
    kopiowanie i udostępnianie z jadłospisem; skrót „Lista zakupów” w manifeście (`#lista`);
  - Przepisy: ranking `suggest` na wybrany dzień (przepisy przefiltrowane sprzętem, dietą i posiłkami), wyszukiwarka
    też po sprzęcie, link `#p/<id>` otwiera przepis na górze listy, rozwinięty;
  - wersje plików: `API = 8` w `engine.js`, `planner.js`, `app.js`, `<body data-v="8">`, `--api: 8`
    w CSS, `recipes.json` `version: 2`; przy niezgodności (część plików z pamięci telefonu) aplikacja czyści
    pamięć i przeładowuje się raz na minutę, a skrypt zapasowy w `index.html` robi to samo, gdy `app.js`
    w ogóle nie wystartuje (12 s); `sw.js` `ozp-v8` pobiera pliki przy instalacji z `cache: "reload"`.
- Bez obrazków: usunięte `app/img/dania` (410 zdjęć, 8,7 MB), `photos.json`, `tools/zdjecia_dan.py/.json`,
  `tests/test_photos.py`, emoji kategorii w `ingredients.json`. Surowe zdjęcia w `cache/zdjecia` (233 MB, poza
  gitem) zostały na dysku.
- Sprawdzone: testy node 25 (silnik 13, planer 12), pytest 35; podgląd lokalny: telefon i laptop, jasny i ciemny,
  „Inny przepis”, zmiana ustawień (7 dni, wege, tylko mikrofalówka), lista zakupów z odhaczaniem, Przepisy
  z wyszukiwarką, link z promocji, `#p/`, konsola bez błędów.
- Na żywo (commit 7558c47, wdrożenie ok. 30 s, Chrome przez `tools/zrzuty.mjs` na profilu, który miał wersję v7):
  strona v8 od razu, bez samonaprawy; service worker `ozp-v8`, pamięć `ozp-v7` razem ze zdjęciami usunięta, na stronie
  0 obrazków, stare adresy zdjęć dają 404; plan na 3 dni 51,68 zł przy kasie (Biedronka, Lidl, Netto), lista zakupów
  18 pozycji, Przepisy 233 (232 z promocjami), link `#p/nalesniki-z-dzemem`, oba motywy. Poprawione po tym: link
  `#p/` zostaje w adresie, przepis z linku nie chowa się pod paskiem dni, przyciski karty planu mieszczą się na 375 px.

## 2026-12-15 (wieczór) — kasza w pięciu rodzajach

Prośba: „Tak, rozdziel kasze” (na pytanie, czy rozdzielić kaszę, żeby promocja na gryczaną nie trafiała do kuskusu).

- `ingredients.json`: zamiast jednego składnika `kasza` jest pięć — `kasza_gryczana` (400 g / 3,99 zł, cena regularna
  z gazetki Biedronki), `kasza_jeczmienna` (też pęczak; 400 g / 2,99 zł), `kasza_jaglana` (400 g / 4,99 zł), `kuskus`
  (400 g / 3,99 zł), `bulgur` (400 g / 4,49 zł); razem 79 składników. Ceny poza gryczaną to szacunek. Słowa kluczowe
  bez samego „kasza”, więc kasza manna, płatki jaglane, mąka gryczana i kaszki dla dzieci dalej nie pasują.
- `recipes.json`: 19 przepisów ma właściwy rodzaj (gryczana 6, jęczmienna 4, jaglana 1, kuskus 5, bulgur 3), wzięty
  z opisu ilości. „Pulpety w sosie pomidorowym z kaszą” nie mówiły, jaka kasza — teraz „150 g kaszy jęczmiennej”.
- `engine.js`, `planner.js`: dla różnorodności to dalej jedna baza „kasza” (lista `KASZE` w obu plikach; planner nie
  importuje jej z engine.js, bo stary engine.js z pamięci telefonu nie miałby takiego eksportu — API zostaje 8).
- `offers.json` dopasowane od nowa bez pobierania gazetek: dwie gryczane (Biedronka „drugi za 1 zł”, Netto 900 g) →
  `kasza_gryczana`. Dino „Kasza jęczmienna wiejska gruba Kuchnia Smaku 2,5 kg” za 3,89 zł dotąd odpadała jako za
  tania (1,56 zł/kg, a próg to 15% ceny bazowej 12,48 zł/kg), teraz pasuje do jęczmiennej. Gazetka to potwierdza:
  3,89 zł za sztukę przy zakupie 3 szt., 4,79 zł za 1 szt. Pozostałe dopasowania bez zmian.
- `check_recipes.py`: opis ilości musi wymieniać rodzaj kaszy zgodny ze składnikiem. `test_offers.py`: 14 nowych
  przypadków (każdy rodzaj, pęczak, kasza manna, płatki jaglane, mąka gryczana, kaszka, sałatka, danie gotowe).
- Skutek na 200 planach (5 ustawień × 20 ziaren × start dziś i jutro): wcześniej 206 z 225 użyć kaszy brało
  promocję na INNY rodzaj (najczęściej kasza jaglana na śniadanie z gryczanej Biedronki — 160 razy), teraz 0.
  Średnio: kasa 106,12 → 105,43 zł, koszt dań 75,36 → 76,93 zł (kasze nie są już sztucznie tanie), psujące się
  resztki 8,42 → 8,21 zł, trwałe 22,33 → 20,29 zł, wyjścia 2,04 → 2,00. Bitki i wątróbka z gryczaną trafiały do
  planów głównie dzięki gryczanej kupionej „do jaglanej”; teraz w tych 200 planach ich nie ma, choć w rankingu
  dnia stoją podobnie jak wcześniej (wątróbka 25. → 32., bitki 120. → 117.).
- Sprawdzone: pytest 35, node 25, check_recipes 0 problemów. Podgląd: Promocje → gryczana „6 przepisów” (było 19),
  po kliknięciu tylko 6 dań z gryczaną; „Kuskus z fetą” liczy kuskus po cenie bazowej; konsola bez błędów.
- Znalezione przy okazji: dane Dino mają tylko nazwę i cenę, a warunek „przy zakupie 3 sztuk” jest wyłącznie na
  obrazku strony, więc cena z Dino bywa ceną przy zakupie kilku sztuk (tu 3,89 zamiast 4,79 zł za 1 szt.).
- Poprawione przy sprawdzaniu: znaczek „przy zakupie 3 szt.” pokazywał się dwa razy, gdy gazetka podała ten warunek
  jako mechanikę promocji (np. bułka XXL w Żabce). Teraz raz — w podglądzie 0 powtórzeń na 284 ofertach.

## 2026-12-16 (noc) — warunki promocji Dino z obrazów stron

Prośba: „Tak, odczytuj” (na pytanie, czy odczytywać z obrazków gazetek Dino warunki „przy zakupie N sztuk”).

- Dane Dino (hotspoty w `__NUXT_DATA__`) mają tylko nazwę i cenę. „PRZY ZAKUPIE 3 SZTUK”, „Cena przy zakupie 1 szt.”,
  „Cena przed obniżką” i „Najniższa cena z 30 dni” są wyłącznie na obrazie strony.
- `pipeline/conditions.py` (nowy): po zwykłym odczycie gazetek (ten ma pierwszeństwo w dziennym limicie modelu)
  `read_all` bierze strony Dino z co najmniej jednym produktem do przepisów, od tych z największą liczbą, i pyta
  model o warunki cen produktów z listy (`VisionLLM.read_conditions`, pytanie `CONDITIONS_PROMPT`, wersja `w3`
  osobno od `PROMPT_VERSION`, pamięć `cache/llm` po obrazie + liście produktów). Strony z pamięci nic nie kosztują;
  nowych odczytów najwyżej `stores.dino.conditions_max_calls` = 40 na uruchomienie, reszta następnym razem.
  Błąd modelu = oferta zostaje z samą ceną. W `--cache-only` tylko odpowiedzi z pamięci.
- `apply`: „przy zakupie N” → `min_qty` N i mechanika „przy zakupie N szt.” (cena z danych to już cena za sztukę
  przy warunku; też „1+1 gratis”, gdy cena to połowa). Cena regularna: cena 1 sztuki → cena przed obniżką (jak
  Biedronka i Lidl) → najniższa z 30 dni, ale dopiero od 5% różnicy (bez „−1%”). Odrzucane: N > 12, cena
  regularna ponad 3× wyższa, „przy zakupie 3” z ceną 1 sztuki równą cenie promocyjnej, `found: false`.
- Sprawdzone okiem na obrazach: gazetka 51 str. 65 (masło 3 szt., Rama 2, mleko UHT 12, Kasia 2, papier 2, jaja
  2 opak. — 6/6 z ceną 1 szt. i z 30 dni) i str. 28 (Goldmak 2, Lubella 3, Abak −20% — 4/4); wcześniej gazetka 50
  str. 32 (fasola, bułka tarta, kasza po 3 szt.) i str. 27 („1+1 gratis” 4,19 zł przy 8,39 zł za 1 szt.).
- Gazetka 51/2026: 31 stron, 31 wywołań gemini-3.1-flash-lite, ok. 2 min; uzupełnione 97 ofert. Dino 327 ofert:
  48 z „przy zakupie N” (N: 2×23, 3×15, 4×7, 5×2, 12×1; do przepisów 23 z 56), 96 z ceną regularną (rabaty
  10–58%, mediana 22%), promocji 98 zamiast 36.
- 200 planów (5 ustawień × 20 ziaren × start 16.12 i 17.12), te same oferty bez warunków i z warunkami: kasa
  99,75 → 99,76 zł, koszt dań 76,38 → 75,55 zł, psujące się resztki 10,00 → 8,48 zł, trwałe 13,36 → 15,73 zł,
  wyjścia 2,55 → 1,92. Pozycji z Dino w listach 2977 → 1698 (445 z warunkiem). Mleko UHT za 2,45 zł (dopiero
  przy 12 szt.) było w 210 listach jak cena za 1 l — teraz w żadnej; śmietana „przy 2 szt.” kupowana po 2.
- Znalezione przy okazji: „Pasztet wieprzowy Podlaski Drosed” pasował do sera żółtego (słowo „podlaski”) i trafiał
  do list zakupów zamiast sera — teraz `pasztet*` w wykluczeniach sera. „Pierogownica plastikowa” pasowała do
  pierogów; ona, papier i rękaw do pieczenia są teraz niespożywcze (po odczycie miały −50/−33/−23% i wskoczyłyby
  na górę listy promocji). Info w aplikacji mówi, że warunki Dino czyta model.
- Testy: pytest 47 (`test_conditions.py` 10, `test_llm.py` +2, przypadki pasztetu i akcesoriów), node 25.
  Podgląd: karta „Masło ekstra 82% Polskie 3,99 zł, ~~5,99~~, −33%, przy zakupie 3 szt.”, lista zakupów planu na
  7 dni: ciasto francuskie 3 × 300 g i jogurt 3 × 200 g „przy zakupie 3 szt.”, śmietana 2 × 200 ml; konsola czysta.
- Lekcja: `sed -i` w Git Bash zdjął CR z całego `config.json` (CRLF), a `grep -c $'\r'` w Git Bash CR nie widzi —
  końce linii sprawdzać i zmieniać Pythonem (bajty).

## 2026-12-16 — zakup 1 sztuki zamiast promocji na N sztuk

Prośba: „Tak, licz” (na pytanie, czy liczyć w planie zakup 1 sztuki po cenie regularnej, gdy promocja wymaga kilku).
Dzienna aktualizacja o 9:30 przeszła już z warunkami Dino (32 z 32 stron, 98 ofert, 110 wywołań flash-lite
razem z innymi sklepami, commit 5d7000f); wszystkie liczby niżej na tych ofertach (1750).

- `engine.js` `singleOf`: dla oferty z `min_qty` > 1, ceną jednostkową i `regular_price` > ceny — ta sama oferta
  po cenie regularnej, bez warunku (`id` z „~1”, `single` = cena i N promocji do opisu, to samo opakowanie).
  `indexOffers` dokłada ją do `all` (gdy tańsza niż cena orientacyjna) i jako `deal.one` (z `one.of` z powrotem).
  `regularUnit` = 0 oszczędności, `priceRecipe` i planer nie liczą jej jako promocji. Przepis liczony osobno
  (Przepisy) wybiera ją w `pickDeal`: 171 z 466 wycen (233 przepisy × 2 dni), przy kasie średnio −1,59 zł, koszt dania
  +0,09 zł (np. 1 karton mleka 3,29 zł zamiast 6 × 1,99 zł, brokuł 4,99 zł zamiast 2 × 3,90 zł).
- Pierwsza próba — 1 sztuka jako zwykły kandydat także w planerze — wyszła gorzej: przy tych samych daniach kasa
  +2,98 ± 0,14 zł na plan (1000 planów). Planer wybiera zachłannie, posiłek po posiłku: brał 1 jogurt do
  pierwszej owsianki, a potem dokupował kolejne, zamiast zjeść trójpak. W planerze 1 sztuki więc nie ma przy
  wyborze (`pickFrom` ją pomija).
- `planner.js` `withSingles` (po odrzuceniu słabych sklepów): dla każdego zakupu z promocji na N sztuk liczy, ile
  zjadły ten i późniejsze posiłki (to, co zostało w zapasie po planie, nie jest potrzebne). `cheaperThan`: 1 sztuka
  po cenie regularnej albo zwykłe opakowanie w tej ilości, jeśli przy kasie taniej niż promocja minus wartość
  zbędnych sztuk = ilość × cena × (1 − `WASTE`) × `PLAN.spare` (0,5: może zjesz później, może nie). Sztuka w sklepie,
  do którego nie idziesz po żadną promocję, gdy po promocje idziesz do innych → tylko zwykłe opakowanie. Potem
  te same dania (`lock`) liczy od nowa (`singles` w `priceSlot`: tyle, ile trzeba z późniejszymi posiłkami) i bierze
  wynik tylko, gdy kwota przy kasie spada.
- Dokupka (`twins`): 85 z 918 sztuk bez promocji trafiało na to samo wyjście co zakup tej samej promocji (np. 2
  śmietany w promocji w poniedziałek i 1 bez na wtorek, kupowane razem). Wtedy i tak bierzesz co najmniej N sztuk,
  więc `withSingles` liczy plan trzeci raz z dokupką w cenie promocji (`sg.addon`: oferta bez warunku N sztuk,
  w tym samym opakowaniu) i bierze go, gdy każda dokupka nadal jest na wyjściu z promocją. Lista łączy oba zakupy
  w jedną pozycję (3 śmietany za 4,77 zł zamiast 3,18 + 1,99 zł), a przepis pokazuje promocję. Pierwsza wersja
  (fd63d82) łączyła pozycje dopiero na liście, więc opis dania mówił „bez promocji”, a lista „w promocji”.
- Tylko „przy zakupie N szt.” (cena od N sztuk wzwyż, jak w `E.purchase`). „1+1 gratis”, „drugi 50% taniej”,
  „drugi za 1 zł”, „2+1 za grosz” (`PER_GROUP`) obejmują pełne pary i zestawy: trzecia mozzarella przy „drugi za
  1 zł” kosztuje 2,99 zł, więc zostaje osobną pozycją (2 za 4,00 zł + 1 za 2,99 zł = tyle co w sklepie), a nie
  3 × 2,00 zł, jak liczyło łączenie z fd63d82.
- 1000 planów: 78 dokupek, 7 sztuk przy promocjach na pary osobno; w każdym planie przepisy zgadzają się z listą,
  posiłki sumują się do kwoty przy kasie i żadna pozycja promocji nie ma mniej niż N sztuk; plan liczy się ok. 49 ms.
- 1000 planów, te same dania: kasa −1,30 ± 0,05 zł (105,63 → 104,33 zł), trwałe resztki −1,73 zł, psujące się
  +0,10 zł (otwarte opakowanie zamiast zamkniętej sztuki), koszt dań +0,32 zł, promocji w planie −1,2, wyjścia bez
  zmian. Nowa wersja od zera: dania te same co przed zmianą (200/200), 110 z 200 planów taniej, żaden drożej.
  Promocja zostaje, gdy dodatkowa sztuka jest tania i poczeka (trzecie ciasto francuskie za 0,29 zł, druga puszka
  kukurydzy za 0,99 zł, bulgur); znika przy nabiale, gdy plan nie zje reszty (jogurt, śmietana, mozzarella).
- Aplikacja: znaczki „bez promocji” i „0,79 zł dopiero przy 3 szt.” na liście zakupów i w opisie dania (ramka
  `.promo.single` szara zamiast zielonej), w tekście listy „(bez promocji, 0,79 zł dopiero przy 3 szt., do 22.12)”.
  API 9 (engine, planner, app, `data-v`, `--api`, `sw.js` `ozp-v9`), bo silnik oddaje nowe pola, które czyta app.js.
- Podgląd (plan z 16.12 na 7 dni): jogurt 3 × 200 g na niedzielę i wtorek, we wtorek brakujące 100 g z 1 sztuki
  za 1,03 zł zamiast drugiego trójpaku; ciasto 3 × 300 g zostaje (piątek i poniedziałek zjadają 800 g), śmietana
  2 × 200 ml cała zjedzona. Przepisy: łosoś z brokułem 20,27 zł przy kasie zamiast 23,08 zł. Konsola czysta.
  Plan z dokupką (ziarno 9): „Śmietana 3 × 200 ml · na: pon obiad, wt obiad · 1,59 zł · przy zakupie 2 szt. ·
  4,77 zł”; wtorkowa zapiekanka: 120 ml z zapasu i reszta z dokupki, zielona ramka „−20% przy zakupie 2 szt.”.
  Na żywo (fd63d82, ok. 20 s po wysłaniu): `data-v` 9, `ozp-v9`, na liście mozzarella, jogurt i śmietana
  „bez promocji”. W panelu przeglądarki Claude service worker na github.io się nie rejestruje (każdy plik, także
  planner.js, ten sam błąd „unknown error when fetching the script”); lokalnie działa — to ograniczenie panelu.
- Testy: node 28 (silnik: wariant 1 sztuki, 100/400/600 g; planer: 1, 2 i 3 posiłki, dokupka na tym samym wyjściu,
  „drugi 50% taniej” z trzecią sztuką osobno),
  pytest 47, przepisy 0 problemów. Porównania liczyły tymczasowe skrypty spoza repozytorium (stara wersja z
  `git show HEAD:app/...` obok nowej; plany starej wersji z daniami przypiętymi przez `fixed` rozdzielają efekt
  zakupów od wyboru dań).

## 2026-12-16 (wieczór) — dieta „Owoce morza” i zakupy na zapas

Prośba: „dodaj jeszcze filtr owocy morza bo czasami w biedronce -50%”, plan zatwierdzony („tak”): nowe składniki,
przepisy na obiad i kolację, „Owoce morza” w ustawieniach diety (obiady i kolacje z owocami morza, śniadania zwykłe).

- Składniki (82): `owoce_morza` (mrożona mieszanka, 400 g / 19,99 zł), `kalmary` (krążki albo tuby, 400 g /
  21,99 zł), `surimi` (paluszki, 250 g / 6,99 zł). `sea: true` przy nich i przy krewetkach, `frozen: true` przy
  mrożonych (krewetki, mieszanka, kalmary): kategoria zostaje „ryby”, ale trwałość i straty liczą się jak mrożonek
  (`kindOf` w planerze, `pickDeal` w silniku), więc otwarta paczka czeka w zamrażarce na kolejne danie. Surimi:
  3 dni po otwarciu, 21 w zamkniętym opakowaniu. Wykluczenia: praliny „Owoce morza”, risotto, paella, gotowe
  sałatki, kalmary w panierce, surimi w oleju, „Makaron z krewetkami” (gotowe danie; to jedyna zmiana w dzisiejszych
  ofertach po ponownym dopasowaniu — wcześniej trafiał do makaronu). 17 nowych przypadków w `tests/test_offers.py`.
- Przepisy: 27 nowych (20 na kuchenkę i piekarnik, 7 na mikrofalówkę, airfryer i bez gotowania) i 2 dotychczasowe
  z krewetkami przeniesione z `ryba` na `morze` → 29 dań `morze`, razem 260 przepisów. Szkice z modelu
  (`tools/draft_recipes.py`, partie 35–38) poprawione ręcznie: krewetki i mieszanka po 200 g (reszta paczki do
  zamrażarki), rozmrażanie w pierwszym kroku, sprzęt (kuskus i wrap bez gotowania, airfryer z piekarnikiem jako
  zamiennikiem), czasy, przyprawy spoza szafki, ½ cytryny = 0,5. `check_recipes.py`: dieta `morze` wtedy i tylko
  wtedy, gdy danie ma owoce morza (nie opcjonalnie); `RECIPES_VERSION` 3 w `app.js`, w pliku i w `check_recipes.py`.
- Planer: `dietFor` — przy „morze” śniadania jak przy „Wszystko”; `dietOk` — „morze” tylko dania `morze`, „mięsne”
  jak dotąd wszystko poza wege (czyli też owoce morza); osobna grupa białka `owoce_morza` (kara za to samo białko).
  Za mało dań z owocami morza na wybrany sprzęt i czas (tylko mikrofalówka albo tylko airfryer: przed nowymi
  przepisami 549 z 1680 obiadów i kolacji zostawało pustych) → `pick` bierze zwykłe danie z zapasowej puli
  (`spares`), a karta planu pisze „w 9 z 14 obiadów i kolacji są zwykłe dania”. Zapisane zwykłe danie zostaje
  w planie tylko wtedy, gdy pula nie ma już nieużytego dania z owocami morza (`keepSpare`), więc po przełączeniu
  diety na „Owoce morza” dania z owocami morza wchodzą na pierwsze miejsca.
- 280 planów na dietę (sprzęt, czas, dni, posiłki różne): „morze” — 1449 z 1680 obiadów i kolacji z owocami morza
  (86%), reszta to zwykłe dania przy samej mikrofalówce albo samym airfryerze, 0 pustych, 0 powtórek, mediana
  kwoty przy kasie na porcję 10,26 zł („Wszystko” 4,47 zł). Owoce morza przy „Wszystko” w 2,6% obiadów i kolacji,
  przy „mięsne” w 12,1% (paluszki surimi też w śniadaniach), przy „wege” 0%.
- `withBulk` — zakupy na zapas, odwrotność `withSingles`, przed nim. Planer wybiera danie po daniu, więc nie
  widział promocji „drugi 60% taniej” na krewetki w Biedronce (jedna para na 4 obiady 55,98 zł zamiast 4 paczek
  po 19,99 zł) ani końca promocji przed kolejnym daniem (piątkowe krewetki po cenie regularnej, choć we wtorek
  były w promocji, a poczekałyby w zamrażarce). Gotowy plan sprawdza każdy składnik kupowany kilka razy: czy
  w dniu pierwszego zakupu jakaś promocja pokryje wszystkie te zakupy taniej (`need` = ile zjedzą posiłki, także
  z resztek; pary w pełnych parach). Najlepsze (`PLAN.bulkTries` = 4) liczy jeszcze raz z tymi samymi daniami
  (`lock`, `singles` z ilością na kolejne posiłki) i bierze wynik, gdy kwota przy kasie spada; promocja z nowego
  sklepu musi dać tyle, ile każdy sklep w planie (max(4 zł, 4% kosztu)), a próby, które tego progu nie przejdą,
  odpadają przed liczeniem.
- 600 planów (z krokiem i bez, `PLAN.bulkTries` 0): 164 taniej (średnio o 4,02 zł, najwięcej o 23,18 zł), żaden
  drożej, wszędzie te same dania, posiłki sumują się do kwoty przy kasie, pary w pełnych parach, nowy sklep w 15;
  3,5 → 3,6 ms na plan. Najwięcej dają chleb, krewetki, ser żółty, tuńczyk i makaron. Wcześniejsze wersje: tylko
  promocje na kilka sztuk i próg 4 zł — 153 taniej; każda promocja i próg 4 zł — 167 taniej, ale nowy sklep
  w 38 planach (dodatkowe wyjście za kilka złotych, czego zwykłe odrzucanie sklepów nie przepuszcza).
  Przeliczone `dokupki` (2000 planów: 33 dokupki, przepisy zgodne z listą, nic poniżej N sztuk) i `pary` (1000
  planów, 1274 promocje na pary, wszystkie w pełnych parach). Plan 7 dni z owocami morza, 5 ziaren: krewetki na
  cały tydzień jednym zakupem (Netto 6–7 × 250 g albo Biedronka 4 × 450 g bez Netto), 314–335 zł przy kasie.
- Lista zakupów: „na: …” wymienia też posiłki, które jedzą resztę zakupu z zapasu (`srcs` w `priceSlot`, `uses`
  w `summarize`), np. „Krewetki 5 × 250 g · na: śr obiad, pt kolacja, sob obiad +3”. „Pominięte sklepy” nie
  pokazują sklepu, do którego plan wrócił przez zakup na zapas (`allowedStores` = sklepy planu + sklepy z listy).
- Aplikacja: „Owoce morza” w Ustawieniach (Dieta) i w filtrze zakładki Przepisy, opis w Info, notka na karcie planu
  w stylu wiersza z wyjściami (beżowa ramka na zielonej karcie była nieczytelna). API 10 (engine, planner, app,
  `data-v`, `--api`, `sw.js` `ozp-v10`); przy różnicy wersji aplikacja dociąga też `data/ingredients.json`.
- Podgląd (375 px): przycisk „Owoce morza” mieści się w rzędzie diety (4 przyciski, 315 px). Plan 7 dni od 16.12
  (kuchenka, piekarnik, mikrofalówka): 14 obiadów i kolacji z owocami morza, zwykłe śniadania, 330,17 zł, sam
  Netto. Sama mikrofalówka: 221,65 zł, Biedronka, Dino i Netto, 5 dań z owocami morza (ryż z krewetkami, kuskus
  z surimi, wrap, krewetki w maśle, kuskus z mieszanką) i notka o 9 zwykłych. Konsola czysta.
- Testy: node 32 (dieta „morze” na prawdziwych danych, mały wybór dań, mrożonki w zamrażarce, para krewetek na
  kilka dań, zakup na zapas przed końcem promocji), pytest 47, przepisy 260 / 0 problemów.
- Na żywo (640ec3d, ok. 40 s po wysłaniu): `data-v` 10, `ozp-v10`, przepisy w wersji 3, „Owoce morza” w diecie;
  plan na 3 dni: obiady i kolacje z krewetkami i paluszkami, zwykłe śniadania, 154,53 zł w Netto. Wtedy wyszło,
  że dwa nowe dania mają w nazwie „z airfryera”, choć piekarnik jest zamiennikiem — przy samym piekarniku plan
  pokazywał „Krewetki z airfryera”. Nowe nazwy (083412c, id bez zmian): „Krewetki czosnkowe z papryką
  i bagietką”, „Pieczone kalmary z kuskusem i sosem jogurtowym”. Nazwa dania nie mówi o sprzęcie, który ma
  zamiennik.

## 2026-12-16 (późny wieczór) — dania z trendów TikToka i Instagrama

Prośba: „wyszukuj trendy jedzeniowe na TikToku lub Instagramie i je dodawaj”. Commit d3d65d7.

- **Skąd trendy.** Bez czytania TikToka i Instagrama wprost (logowanie, ochrona przed botami): wyszukiwarka
  i artykuły z zestawieniami z 2026 r. — Canadian Grocer (05.02 i 28.05.2026), tracker buzzabout.ai (wzrosty
  wyszukiwań do 09.10.2026), YPulse 20.10.2026 (prognoza Whole Foods na 2027), Chowhound, Kitchen Divas (święta
  2026), Curly Tales 01.07.2026 (Instagram), AOL („cabbage-core”), Wikipedia „TikTok food trends” (seafood boil
  2025). Desery, napoje i dania restauracyjne pominięte; zostały dania na obiad, kolację lub śniadanie.
- **18 przepisów** (szkice batch 39–41 przez OmniRoute `auto`, potem pełna poprawka ręczna skryptem
  scratchpad `trendy/popraw_trendy.py`, który nadpisuje szkice): tacos z serka wiejskiego, batat z serem
  i kiełbasą (mikrofalówka pierwsza, piekarnik/airfryer w `alt`), zupa lazania, kremowa zupa z tortellini,
  białe chili z kurczakiem, ramen z masłem orzechowym, smash burger tacos, gęsta sałatka z fasoli
  i ciecierzycy, steki z kapusty, chrupiące gniecione ziemniaki, kurczak z fetą i ostrym miodem, makaron
  z pieczoną fetą, jajka na peście, seafood boil (dieta „morze”, 200 g krewetek jak w innych daniach), pizza
  z chleba i jajek, kurczak „marry me”, grzanki z karmelizowaną cebulą, słona deska na kolację.
  Błędy szkiców: nieistniejący składnik „pomidor”, cyrylickie „е” w id białego chili (slug by je zgubił),
  ½ cytryny jako 1 szt., ramen z jajkami gotowanymi po makaronie, tacos z serka na 2 placki dla dwóch osób.
- **Pole `trend`** = `{src, year, what}`; `src` to „TikTok”, „Instagram” albo „TikTok i Instagram”, `what` —
  jedno-dwa zdania własnymi słowami (bez cytatów), także co zmieniliśmy (np. zamiast awokado jajko).
  Uczciwie z rokiem: baked feta pasta i pesto eggs to hity z 2021 r., które wróciły w zestawieniach 2026 r.
  (tak napisane w `what`), seafood boil ma rok 2025. `check_recipes.py` sprawdza pole (`check_trend`),
  `RECIPES_VERSION` 4 (app.js, check_recipes.py, test w planner.test.mjs czyta stałą z app.js).
- **Składniki** (85): `bataty` (luzem, sztuka 300 g), `maslo_orzechowe`, `makaron_instant` (70 g = kostka).
  Nowe pole `ready_ok` w `IngredientMatcher`: „Zupy błyskawiczne Vifon” i „Krem z orzeszków ziemnych” omijają
  filtr gotowych dań (READY_MEALS: „zupa”, „krem z”) tylko dla tego składnika. offers.json dopasowany na
  miejscu (scratchpad `dopasuj_trendy.py`): 2 oferty Biedronki (Vifon 4+2 gratis, krem z orzeszków Go Vege).
- **Aplikacja**: ikona `trend`, znacznik „trend” w `.mm` wierszy planu i przepisów (`trendTag`), notka
  `.note.trend` na początku opisu („Trend z TikToka (2026): …”), przełącznik `#recQuick` pod wyszukiwarką
  (`state.trendOnly`, łączy się z wyszukiwaniem i filtrami; nagłówek „Trendy z TikToka i Instagrama”),
  wyszukiwarka zna słowa „trend”, „tiktok”, „instagram”, akapit w Info. API bez zmian (10), sw.js bez zmian
  (sieć najpierw).
- **Plan bez premii za trend** (najpierw koszt): 1225 planów (wszystkie diety, sprzęty, posiłki) — 5,0%
  posiłków z trendów przy 6,5% udziału w bazie, 341 planów z co najmniej jednym; najczęściej gniecione ziemniaki
  i batat, 8 droższych (np. kurczak z fetą 6,85 zł/porcja, miejsce 181/210 obiadów) nie trafiło do żadnego planu —
  są w Przepisach pod przyciskiem. 0 pustych posiłków, posiłki = lista.
- **Testy**: node 33/33 (nowy test danych z trendów + plan 7 dni z pełnym sprzętem), pytest 47 (przypadki
  dopasowania batatów, masła orzechowego, zupek), check_recipes 278 / 0 problemów.
- **Podgląd** (375 px, jasny i ciemny motyw): przełącznik, znaczniki, notka, „makaron” + Trendy = 4, „tiktok” =
  16, „instagram” = 5, bez błędów w konsoli. **Na żywo** (d3d65d7): recipes v4, 278/18, przełącznik i notki
  działają; nowy plan pokazał „trend” przy gniecionych ziemniakach.
- Zakładka na żywo w panelu przeglądarki miała zapisany plan z testu diety „Owoce morza” (same krewetki,
  154,53 zł, choć dieta już „Wszystko” — zapisane dania wciąż pasowały do filtrów); wylosowany od nowa: 49,76 zł.
- **Kolejne trendy**: nowa seria w DISHES `tools/draft_recipes.py` (od batch 42), w linii dania opis trendu
  w nawiasie; potem poprawka skryptem z polem `trend`, `check_recipes.py --merge`, test planów
  (scratchpad `trendy/plany_trendy.mjs`, `trendy/ceny_trendy.mjs`).

## 2026-12-16 (noc) — nowe trendy co 2 tygodnie

- **Zadanie cykliczne** w aplikacji Claude (Zaplanowane): `obiad-z-promki-trendy`.
  - Kiedy: 1. i 15. dnia miesiąca o 14:00; pierwsze uruchomienie 1.01.2027. Cron nie umie „co 14 dni”, więc
    odstęp wynosi 13–17 dni.
  - Tryb Auto.
  - Działa, gdy aplikacja Claude jest otwarta. Spóźnione uruchomienie rusza po jej włączeniu (do 7 dni).
  - Szuka trendów przez wyszukiwarkę i artykuły, dopisuje od 0 do 6 dań, a gdy kontrole przejdą, robi commit
    i push. Raport po polsku i powiadomienie.
  - Użytkownik zgodził się na to 16.12 („co 2 tygodnie”).
- **Procedura** `tools/TRENDY.md`: zasady (źródła, uczciwy rok, co pasuje, bez deserów i napojów, bez
  duplikatów, 0–6 dań, tylko dane, bez zmiany wersji) i kroki od `git status` do sprawdzenia na żywo. Jest też
  wycofanie zmian, gdy kontrola nie przejdzie: codzienna aktualizacja ofert commituje `offers.json` z tego samego
  katalogu, więc pół roboty nie może zostać w plikach.
- **Rejestr** `tools/trendy_rejestr.md`: 18 dodanych dań i odrzuceni kandydaci z 16.12 (desery, napoje, odżywka
  białkowa, nie-dania), a także odłożone (serek z dynią, pizza z serka wiejskiego, onion boil).
- **Narzędzia** zamiast skryptów ze scratchpada:
  - `tools/dopasuj_oferty.py <id...> [--write]` dopasowuje dzisiejsze oferty do nowych składników na miejscu.
    Zapisuje tylko zmiany z tymi składnikami; inne różnice wypisuje. Dziś inne różnice to 3 oferty, które
    pipeline liczył z tekstu ceny jednostkowej z gazetki, a tego tekstu nie ma w zapisanej ofercie. Format zapisu
    jest bajt w bajt jak w `pipeline/run.py`.
  - `tools/trendy_statystyki.mjs [N] [--ids a,b]`: plany hurtem z udziałem dań z trendów, puste posiłki,
    posiłki≠lista, a do tego koszt każdego dania z trendów dziś i jego miejsce wśród dań tego posiłku.
- **Wspólny kod**: `pipeline/offers.py` ma `ingredient_fields()` (składnik, cena za jednostkę, cena bazowa,
  ilość w opakowaniu) i `is_promo()`. Używają ich `build_offer` i `dopasuj_oferty.py`, więc dopasowanie na miejscu
  liczy się tak samo jak codzienne.
- `check_recipes.py --merge` ostrzega („UWAGA”) przed literami spoza alfabetu łacińskiego w id nowych szkiców:
  cyrylickie „е” w szkicu zamieniłoby „bialе-chili” na „bial-chili”.
- Testy: pytest 47, node 33, check_recipes 278 / 0 problemów; `trendy_statystyki.mjs 350`: 0 pustych,
  0 rozbieżności, 5,4% posiłków z trendów.

## 2026-12-17 — ulubione i „Nie jem”

- **Dane**: `ingredients.json` w wersji 2 (`INGREDIENTS_VERSION` w `app.js`, w `versionOk`). Na górze `contains`
  = 9 grup (grzyby, ryby, owoce morza, wieprzowina, nabiał, jajka, gluten, orzechy, soja) z nazwą, dopełniaczem
  („bez glutenu”) i rzeczami z szafki (mąka, bułka tarta = gluten; masło = nabiał). W składnikach pole `contains`
  (47 z 85). Przy wątpliwości do grupy: pierogi i tortellini = gluten + jajka + nabiał, surimi = ryby + owoce morza
  + gluten + jajka, pesto = nabiał + orzechy, mięso mielone, parówki, szynka = wieprzowina. Tofu = soja.
- **Planer** (API 11): `noEat()` → `{ids, pantry}`, `noEatIn()`, `eats()`, `fits(..., {exclude})`. Danie odpada
  przez składnik nieopcjonalny albo rzecz z szafki („mąka” łapie też „mąka …”). Opcja `favorites` i
  `PLAN.favorite` = 3, skalibrowane skryptem (40 planów × wagi 0–4): przy 5 losowych ulubionych udział 3% → 8%,
  przy 15: 6% → 23%, kwota przy kasie −2% do +5%; przy wadze 4 kwota rosła już o 9%.
- **Powtórki zapisane z braku dań** (wyszło w podglądzie): plan z „Nie jem: gluten” na 7 dni ma 4 śniadania
  powtarzane, a po wyczyszczeniu „Nie jem” zapisane powtórki zostawały. Teraz zapisaną powtórkę planer wybiera
  od nowa, gdy w puli posiłku jest danie spoza planu (pierwsze wystąpienie i minione zostają).
- **Aplikacja**: w ustawieniach wiersz „Nie jem” po diecie — grupy (czerwone z krzyżykiem), „Pojedyncze
  składniki” (85 według kategorii; składnik z zaznaczonej grupy przygaszony, dotknięcie mówi, którą grupę
  odznaczyć), „Wyczyść”. Poza `DEFAULTS`: „Przywróć domyślne” go nie czyści. Karta planu: „bez glutenu
  i 1 składnika” oraz notka „Za mało różnych śniadań…”, gdy plan powtarza dania. Opis dania: „Do ulubionych” /
  „W ulubionych”, przy opcjonalnym składniku z „Nie jem” „pomiń”, a przy daniu spoza filtrów czerwona ramka
  „Masz to w »Nie jem«”. Przepisy: przycisk „Ulubione” z liczbą (obok „Trendy” — skrócone, żeby oba mieściły się
  w jednej linii na 375 px), ulubione spoza filtrów na końcu z dopiskiem. Info: dwa akapity.
- **Testy**: node 37 (wersje we wszystkich plikach, grupy w danych, wykluczenia, plan z wykluczeniami i zapisane
  dania, powtórki po wyczyszczeniu, premia ulubionych), pytest 47, check_recipes 0 problemów,
  `trendy_statystyki.mjs 350`: 0 pustych, 0 rozbieżności.
- **Podgląd** (375 px, jasny i ciemny): gluten + cebula → plan bez nich, notka o powtórkach na 7 dni, toast
  przy składniku z grupy, „Wyczyść”, ulubione z planu i spoza filtrów, pusty stan „Nie masz jeszcze ulubionych”.
- **Luka w przepisach**: bez glutenu zostają 4 śniadania (większość śniadań to pieczywo i płatki owsiane), bez
  glutenu i nabiału 0, bez nabiału 11, bez jajek 14. Obiadów i kolacji wystarcza (bez glutenu 71 i 26).
  Uzupełniona tego samego dnia (następna sekcja).

## 2026-12-17 — śniadania bez glutenu i nabiału

Prośba: „Tak, dodaj” (śniadania do luki z poprzedniej sekcji).

- **9 nowych śniadań** (szkice `draft_recipes.py`, partie 42–43, model gpt-6-luna; każdy przeczytany
  i przepisany): jaglanka i ryż na mleczku kokosowym (oba też bez jajek), omlet ze szpinakiem i pomidorami,
  smażone bataty z papryką i jajkiem, jajecznica na boczku z pomidorami, kasza gryczana z jajkiem sadzonym,
  batatowe grzanki z masłem orzechowym i bananem (bez jajek), fasola w pomidorach z jajkiem i parówkami,
  jajecznica ze szpinakiem z mikrofalówki. Poprawki szkiców: 6 jajek zamiast 4 tam, gdzie nie ma pieczywa;
  „dwa wgłębienia” na 4 jajka; puszka fasoli 400 g (było 480 g, więcej niż puszka w danych); batat 450 g zamiast
  300 g na dwie osoby; zwykłe tagi zamiast „bez glutenu” (wyszukiwarka znalazłaby wtedy tylko nowe dania — do tego
  jest „Nie jem”).
- **Omlet hiszpański** ze szkicu odpadł: to ta sama potrawa co „Frittata ziemniaczana z cebulą” (ziemniaki,
  cebula, jajka, ser opcjonalny), więc frittata dostała w `meal` także śniadanie. Omlet usunięty też ze szkicu
  i z `DISHES`, żeby kolejne `--merge` go nie dodało. Zapisany plan z omletem wybiera w jego miejsce inne danie.
- **Ile śniadań zostaje** (287 przepisów, 49 śniadań): bez glutenu 4 → 14, bez nabiału 11 → 21, bez jajek
  14 → 17, bez glutenu i nabiału 0 → 10, bez glutenu, nabiału i jajek 0 → 3.
- **Plany** (60 na 7 dni): bez glutenu powtórki 224 → 0 i kasa 183,42 → 174,45 zł; bez glutenu i nabiału
  zamiast 420 pustych śniadań 7 różnych na tydzień; sama mikrofalówka bez glutenu i nabiału ma 2 śniadania
  (powtarzają się). Zwykłe plany: 7 dni bez zmian (151,62 → 151,80 zł), 3 dni 64,40 → 67,98 zł — ryż kokosowy
  trafia do 35 z 60 planów, bo banany są po 2,99 zł/kg (zwykle 6,99) i ryż w promocji: ranking bierze dania
  z większą oszczędnością (+4,95 zł na plan), a część kasy zostaje w szafce (paczka ryżu, pół puszki mleczka).
- **Testy**: tydzień bez glutenu i nabiału bez dziur i powtórek; powtórki i ich wybór od nowa po wyczyszczeniu
  „Nie jem” sprawdzane teraz na „bez glutenu, nabiału i jajek” (test pilnuje, żeby zostało 1–6 śniadań — jeśli
  dojdzie ich więcej, zmienić wykluczenia w teście); puste śniadania, gdy wykluczone jest też wszystko, z czego są
  te trzy. node 37, pytest 47, check_recipes 287 / 0 problemów, `trendy_statystyki.mjs 350`: 0 pustych,
  0 rozbieżności.
- **Podgląd**: tydzień bez glutenu i nabiału = 7 różnych śniadań, bez notki o powtórkach; opis jaglanki z notką
  „Albo: W mikrofalówce…”, bez błędów w konsoli.

## 2026-12-17 (wieczór) — kalorie, „Dużo białka”, „Mam w domu” i boczek

Prośby: „dodaj mam w domu oraz kalorie”, potem „Tak, dokończ” (ten wpis, TRENDY.md i boczek z Dino).

- **Dane** (`ingredients.json` v3, API 12): `kcal` i `protein` dla 85 składników na 100 g/ml albo na sztukę,
  w postaci z przepisów (udka z kością, puszki po odsączeniu, suche ziarno). Drugie zdanie modelu (OmniRoute)
  poprawiło tylko udka: 140 → 130 kcal i 12,5 → 12 g (USDA, ok. 27% kości). `home` przy 13 składnikach (kurczak
  500 g, 4 bułki…), `pantry_nutrition` dla 8 rzeczy z szafki. Fasola w śniadaniu z parówkami 400 → 240 g (kroki
  mówią „odsącz”, inne przepisy liczą fasolę po odsączeniu).
- **Kalorie** (`engine.js` `nutrition`, `pantryGrams`): ilość z szafki z kroków („2 łyżki oleju”, „1–2 łyżeczki
  miodu”, „60 g mąki”) w 106 miejscach, typowa (`usual`) w 191. Na porcję: śniadania 278–710 kcal (mediana 467),
  obiady 364–1085 (608), kolacje 253–1085 (541).
- **„Dużo białka”** (`highProtein`): co najmniej 25 g na porcję i 22% kalorii z białka = 89 z 287 (10 śniadań,
  71 obiadów, 36 kolacji, 11 wege). Sam próg w gramach wpuszczał carbonarę, bolognese i tortellini.
- **„Mam w domu”** (planer, opcja `home`): premia `homeItem` 2 / `home` 0,3 / `homeFirst` 5. Bez premii kurczak
  z domu trafiał do 1 z 40 planów, kasza gryczana do żadnego; z premią każdy zaznaczony składnik, zwykle
  pierwszego dnia (kasza gryczana: 3 ze 120 niezużyte). Kasa za 3 / 7 dni (40 planów, 3 posiłki, kuchenka,
  piekarnik, mikrofalówka): bez domu 68,42 / 152,39 zł; ryż, makaron, jajka 58,85 / 148,41; kurczak
  61,81 / 149,75; ziemniaki, cebula, marchew 60,88 / 142,60; 12 rzeczy 50,04 / 123,73. Premia za danie podnosi
  trochę kasę przy samych tanich zbożach (7 dni z ryżem, makaronem i jajkami: 137,00 bez premii, 145,77 z nią),
  ale wtedy rzeczy z domu w ogóle się zużywają, a kasa i tak jest niższa niż bez „Mam w domu”. Hurtem 280 planów
  z losowymi 1–12 składnikami (56 zaczętych wczoraj): 0 błędów ilości i sum, 0 pustych miejsc, do planu idzie 46%
  zaznaczonych, kasa −4,4%; powtórki tylko przy wege z samą mikrofalówką albo airfryerem na 7 dni (6 → 8, za mało
  dań, zmienia się tylko kolejność wyboru).
- **Interfejs**: wiersz „Mam w domu” w ustawieniach (12 szybkich + „Inne składniki”, „Wyczyść”; zmiana układa
  plan od dziś od nowa, „Przywróć domyślne” jej nie czyści), „z domu” w wierszu dania i przy składniku („masz”
  zamiast ceny), „Z domu: …” na karcie planu, sekcja „Z domu — nie kupujesz” na liście i w kopiowanym tekście;
  kalorie w wierszach, w opisie i pod dniem („ok. 1740 kcal na osobę”); przycisk „Dużo białka” (hantle; pierwsza
  ikona wyglądała w 15 px jak „↔”); opis w Info.
- **Boczek**: do „Boczek wędzony” trafiał surowy boczek — Dino „z kością, ze skórą, schłodzony” 11,49 zł/kg,
  Biedronka „bez kości i skóry… próżniowo” 9,99 zł/kg i „gotowy do pieczenia”, Lidl „do pieczenia” i „Boczek, XXL”
  9,99 zł/kg — oraz „Boczek lub łopatka w słoju”. Zaniżało to koszt dań z boczkiem, a na liście zakupów stał
  surowy boczek z kością. Nowe wykluczenia `not` jak przy szynce (z kością, bez kości, do pieczenia, XXL, Rzeźnik,
  w słoju…) i wyjątki po „!” (`textnorm.compile_not`): `"wieprzow* !wedz* !parzon*"`. Zostały wędzone, parzone,
  „surowy wędzony” (wędzony do smażenia) i góralski. Dzisiejsze oferty przepięte `dopasuj_oferty.py boczek
  --write` (7 zmian). TRENDY.md: nowy składnik potrzebuje `kcal`/`protein` (i `home`, gdy trzeba), opis „!”.
- **Testy**: node 43 (kalorie i białko w danych, łyżki i łyżeczki z kroków, „Dużo białka”, „Mam w domu”: lista
  zakupów, typowa ilość, minione posiłki, zepsuty kurczak), pytest 47 (boczek w `test_matcher`), check_recipes
  287 / 0 (składnik bez `kcal`/`protein` to teraz błąd), `trendy_statystyki.mjs 140`: 0 pustych, 0 rozbieżności.
- **Podgląd** (375 px, jasny i ciemny): ryż i jajka z domu → „Ryż smażony z jajkiem” pierwszego dnia, oba poza
  listą zakupów; „Dużo białka” = 89 przepisów; bez błędów w konsoli. Na żywo od commitu 928d359.

## 2026-12-19 — aplikacje do App Store i Google Play, reklamy

Prośba: przygotować aplikację pod App Store, sklep Androida i reklamy. Ustalenia: reklamy to filmy i grafiki
promujące aplikację (w samej aplikacji reklam nie ma), kont programisty jeszcze nie ma.

- **Opakowanie** (`mobile/`, Capacitor 9.2, id `pl.obiadzpromki.app`, wersja 1.0.0, iOS 16+, Android 8+): ten sam
  kod co strona. Różnice są w jednym pliku: strona ładuje `app/platform.js`, paczka `mobile/src/platform.js`.
  Natywnie działają przypomnienia (dzień zakupów, co dziś w planie, koniec planu), skróty z ikony, systemowe
  udostępnianie, wibracje, gazetki w przeglądarce wewnątrz aplikacji i kopia ustawień w pamięci systemu (przetrwa
  wyczyszczenie pamięci strony). Wersja plików 14. Paczki: AAB 1,8 MB, APK 1,2 MB, iPhone 3,1 MB.
- **Dane w telefonie**: paczka ma przepisy, składniki i oferty, więc działa bez internetu od pierwszego
  uruchomienia, a nowsze pliki bierze ze strony. Najpierw start czekał na sieć do 6 s nawet przy świeżych danych
  (iPhone: plan po 6,3 s), a przy bardzo wolnej sieci spóźnione dane wywoływały kolejne pobieranie, w kółko. Teraz
  dane młodsze niż 72 h widać najpóźniej po 1,2 s, nowsze wchodzą, gdy dotrą, a na starsze aplikacja czeka do 6 s;
  plan ułożony z nich i jeszcze nieruszony układa się od nowa. Nieudane pobieranie jest powtarzane (po 5, 10, 20, 40
  i dalej co 60 s): wcześniej urwana pierwsza próba zostawiała stare promocje do następnego uruchomienia. Na zdarzenie
  `online` nie ma co liczyć: Android go nie wysyła, a `navigator.onLine` ma tam `true` także w trybie samolotowym.
  `testy/paczka.mjs`: 16 przypadków w Chrome, pięć z udawaną częścią natywną (całość ok. 12 s, więc to pierwszy test po
  zmianie w `mobile/src`).
- **Zgodność w przód**: telefony czytają te same `data/*.json` co strona, także po latach. Ofertę składnika, którego
  starsza wersja nie zna, pokazuje jako zwykłą promocję (wcześniej Promocje się wywracały), a przy nowszym formacie
  przepisów zostaje przy swoich. Dlatego w `offers.json` wolno tylko dodawać pola.
- **Przypomnienia na Androidzie** nie działały wcale, co wyszło dopiero w emulatorze: wtyczka domyślnie żąda dokładnych
  budzików i zamiast zaplanować powiadomienie otwierała systemowe „Alarmy i przypomnienia”. Teraz planujemy je z
  `isExactNotification: false`; system może pokazać przypomnienie do godziny później, o czym mówi strona pomocy.
  Drugi błąd: przełącznik włączony, zanim przyszła odpowiedź o zgodzie, kasował poprzedni (z trzech zostawał jeden).
  Trzeci: wtyczka przy planowaniu bez zgody sama o nią pyta, na pytanie zadane w trakcie innego Android odpowiada odmową
  bez okna, a odpowiedź dostaje zawsze najstarsze wywołanie. Przełącznik gasł więc mimo „Zezwól”, a po przeniesieniu
  ustawień na nowy telefon nic nie było zaplanowane. Teraz pytamy raz naraz (wszystkie przełączniki czekają na tę samą
  odpowiedź), a bez zgody nic nie planujemy.
- **Ustawienia po zamknięciu**: strona utrwala `localStorage` z opóźnieniem, więc zmiana tuż przed zamknięciem mogła
  zginąć, a kopia w ustawieniach telefonu służyła tylko do pustej pamięci. Teraz przy starcie rozstrzyga kopia
  (`Preferences`, system utrwala ją przy wyjściu z aplikacji), o ile przyjdzie w 1,5 s.
- **Budowanie i testy** na GitHubie (tu nie ma Maca, Javy ani Android SDK): `aplikacje-test.yml` przechodzi aplikację
  w emulatorze i symulatorze, wyniki i zrzuty są na gałęziach `testy/<system>-<numer>`. Przebieg 27 (20.12,
  ostateczna wersja): Android 26 z 26, iPhone 24 z 24.
  Pułapki: `--` w komentarzu XML Androida; `yes | sdkmanager` pod `pipefail` kończy blok przed startem emulatora;
  `avdmanager` zapisuje telefon w `~/.config`, a emulator szuka w `~/.android` (`ANDROID_AVD_HOME`); język
  symulatora działa dopiero po jego ponownym uruchomieniu; na Macu nie ma `head -n -2`; Maven Central odmawia
  GitHubowi (429), gdy każdy przebieg pobiera wszystko, stąd pamięć podręczna bibliotek i `skrypty/gradle.sh`;
  symulator potrafi robić zrzut prawie minutę, więc zrzuty idą w tle, a strona pyta, czy już; `am force-stop` od razu
  po zapisie gubi go (zapis na dysk trwa w emulatorze do sekundy), przez co test kręcił się w kółko 20 razy: teraz
  najpierw wychodzi na ekran główny, a powtórzone sprawdzenie kończy test; kolejka (`concurrency`) musi być jedna na cały
  przebieg, bo przy osobnych dla Androida i iPhone'a po przerwaniu testu startował poprzedni czekający, a nie najnowszy;
  kroki po teście mają `!cancelled()`, bo przy `always()` przerwany przebieg budował jeszcze wydanie i zastępował
  ostatnie dobre wyniki pustymi; kopiować wolno tylko po dotknięciu, więc kliknięcie ze skryptu niczego nie dowodzi:
  Android dostaje prawdziwy Enter z `adb` (podgląd schowka jest na zrzucie), a na iPhonie schowek czyta
  `simctl pbpaste`; Gradle zajmuje procesor, gdy emulator startuje, więc okno „System UI isn't responding” wisiało już
  przed testem i przejmowało klawisze: `hide_error_dialogs` trzeba ustawić od razu po starcie i zmienić konfigurację;
  otwarcie systemowego okna poznajemy po `pause`/`resume`, bo `document.hasFocus()` zostaje `true`; pierwsze „Wstecz”
  w oknie Chrome'a zamyka czasem tylko jego podpowiedź.
- **Przypomnienia w teście**: Android sprawdza całą drogę, jak w życiu: w prawdziwym oknie systemu najpierw odmowa, potem
  zgoda (wcześniej nadawał ją `pm grant`, więc błąd z odpowiedziami był niewidoczny), system zamyka aplikację (`am kill`, bo
  `force-stop` kasuje też budziki), przychodzi przypomnienie, a dotknięcie uruchamia aplikację z otwartą listą. Na
  iPhonie test nie dotknie okna z pytaniem o zgodę, więc wersja DEBUG z argumentem `-zgoda` prosi system o cichą
  (`.provisional`), o którą nie pyta; dotknięcia powiadomienia na iPhonie test nie sprawdza.
- **Duża czcionka telefonu**: Android powiększa każdy tekst aplikacji razem z czcionką systemu. Przy 130% na ekranie
  360 px przełącznik diety rozpychał ustawienia poza ekran, a nagłówek po przewinięciu zasłaniał pasek dni (położenie
  pasków było wpisane na sztywno). Teraz wiersze się łamią, a `measureBars()` w `app.js` podaje stylom zmierzone
  wysokości (`--top-h`, `--dates-h`). Sprawdzone do 200%; przypadek 130% jest w `testy/paczka.mjs`. iPhone sam tekstu
  aplikacji nie powiększa, więc `mobile/src/platform.js` mierzy czcionkę systemu (`-apple-system-body`) i w tej samej
  proporcji ustawia `-webkit-text-size-adjust` (85–200%), także od razu po zmianie w telefonie.
- **Czytelność**: pomiar każdego tekstu w działającej aplikacji znalazł 58 miejsc z kontrastem poniżej 4,5 (WCAG): biały
  tekst na zieleni ciemnego motywu (3,5), odhaczone zakupy (2,1) i minione dni planu (2,3) przygaszone przez `opacity`.
  Teraz odhaczone i minione to szary tekst (`--muted`) na płaskiej karcie, a zieleń ciemnego motywu jest ciemniejsza.
  `tests/kontrast.mjs` sprawdza oba motywy w 15 s. Tekstu do czytania nie przygaszamy przezroczystością.
- **Dotknięcia bez skutku**: przycisk ustawień w nagłówku otwierał panel na górze strony bez przewijania, więc w połowie
  planu nie było widać nic, a „Gotowe” zostawiało w środku planu; „Skopiowano listę zakupów” pojawiało się pod oknem
  listy (`showModal` przykrywa całą stronę). Teraz przycisk pokazuje panel (`filtersSeen`), „Gotowe” wraca na początek,
  a komunikaty trafiają do otwartego okna (`onTop`). Oba przypadki są w `testy/paczka.mjs`. „Skopiowano” było widać
  nawet po nieudanym kopiowaniu, a odmowa systemowego „Udostępnij” (przeglądarki wbudowane w inne aplikacje) kończyła
  się ciszą: teraz komunikat mówi prawdę, a link się kopiuje (`tests/platform.test.mjs`). Linki „gazetka” i „16
  przepisów” mają pole dotyku 31 px zamiast 19. Dwa szybkie dotknięcia linku na iPhonie otwierały
  jednocześnie okno nad aplikacją i osobne Safari (wtyczka odrzuca drugie, a wtedy działał wariant zapasowy): teraz
  drugie w ciągu sekundy jest pomijane. Komunikaty mają stałe miejsca `role="status"` (na stronie i w oknie
  listy), bo miejsca tworzonego razem z tekstem czytnik ekranu może nie przeczytać, a po otwarciu listy fokus dostaje
  jej tytuł zamiast „×”.
- **Sklepy**: `mobile/INSTRUKCJA.md` (konta, klucze, wysyłka), `mobile/sklep/` (teksty z licznikiem znaków, odpowiedzi
  do formularzy z powodami, także dobrowolne „App Accessibility”), `wydanie.yml` (podpisany AAB, wysyłka do TestFlight), polityka prywatności i pomoc na
  stronie. Grafiki: `skrypty/grafiki.mjs --pobierz` z prawdziwych zrzutów. Podpis i wysyłka na iPhone'a są
  niesprawdzone, bo wymagają konta Apple.
- **Reklamy** (`mobile/reklamy/`): trzy filmy 1080×1920 (17–22 s, lektor, muzyka z kodu) i osiem grafik z działającej
  aplikacji i dzisiejszych promocji. Cena w reklamie to środkowy z 15 planów (131,72 zł; od 117,55 do 148,15 za 5 dni
  dla 2 osób; losowania są za każdym razem inne), obiadów poniżej 5 zł za porcję jest 147 z 210. Film bierze dane tylko
  z paczki: raz pobrał starsze ze strony i pokazał słoik jako mrożonkę. Film „Nie masz piekarnika?” losuje plan bez dań
  „zapiekanych” w nazwie.
- **Dopasowanie ofert** (błędy wyszły na klatkach filmu i zrzutach): do szynki trafiała surowa szynka i polędwica
  z mintaja, do mrożonych warzyw słoiki, do makaronu sos, do fasoli z puszki sucha, a do wegetariańskiego dania
  z pierogami ruskimi pierogi z grzybami. Nowe wykluczenia w `ingredients.json` i 47 przypadków w testach. Oferta
  dostaje `contains`, gdy nazwa zdradza skład („Makaron 4-jajeczny” → jajka), i nie wchodzi do liczenia u osób,
  które zaznaczyły to w „Nie jem”.
- **Żabka bez promocji od 16 grudnia**: po zmianie gazetki strona podaje dwie, starą (usuniętą, 404) i nową, a kod brał
  pierwszą. Teraz czyta każdą, która się otwiera: 106 ofert zamiast 5. Cen „dobierz do zakupów za min. 10 zł” plan
  nie liczy, bo nie wie, czy warunek będzie spełniony.
- **Promocje tylko z jedzeniem**: formularze sklepów mówią „brak alkoholu”, a w „wszystkie spożywcze” były 42 oferty
  alkoholu oraz petardy, choinki i odkurzacz (gotowe dane Netto, Dino i Aldi obejmują całą gazetkę). Alkohol odpada po
  nazwie (`is_alcohol`), a nazwy bez składnika ocenia model, raz na nazwę (`pipeline/food.py`, `cache/nazwy.json`);
  odpowiedź, w której odpada ponad połowa dużej grupy, jest odrzucana (pamięć jest na stałe).
  Z 1850 ofert zostało 1666, te używane w przepisach bez zmian. Ten sam produkt z okładki i ze środka gazetki (raz
  z marką w nazwie, raz obok) liczy się raz: `dedupe` porównuje zestaw słów z nazwy i marki.
- **Strona**: lista zakupów ma na górze stały pasek z zamknięciem i licznikiem; w ustawieniach przycisk mają tylko
  sieci, z których są dziś promocje (Kaufland, Stokrotka i Auchan wrócą same z pierwszą gazetką). Opakowania na wagę
  mają rozmiar z etykiety („500 g” cytryn zamiast „4,2 szt.”), a „42% taniej” z gazetki nie powtarza znaczka „−43%”.

## 2026-12-20 — promocje także w dni bez laptopa

Prośba: codzienna aktualizacja na GitHubie na dni, gdy laptop jest wyłączony (13 i 17 grudnia nie było żadnej).

- **Co da się bez klucza**: wszystkie sześć sklepów odpowiada serwerom GitHuba, ale darmowe modele GitHuba (GitHub
  Models) wyłączono 30 lipca 2026. Zostają sklepy, które podają oferty wprost: Netto, Aldi i Dino.
- **Zadanie** (`oferty.yml` + `tools/github_update.py`): `offers.json` ma przy każdym sklepie `checked`, czas ostatniego
  udanego sprawdzenia. Gdy do 11:00 nikt nie sprawdził dziś Netto, Aldi albo Dino, GitHub czyta je przy najbliższym
  starcie; przed 11:00 tylko wtedy, gdy ostatni odczyt ma ponad 26 godzin. W innym razie kończy po paru sekundach.
  Pozostałe sklepy zostają z poprzedniego pliku, a Info pisze przy nich „Ostatnio sprawdzone 18.12”.
- **Zegar GitHuba nie trzyma godzin**: od 16:52 do 18:38 nie ruszył żaden z ośmiu próbnych terminów, choć ręczny start
  działał. To samo zgłaszają inni: https://github.com/orgs/community/discussions/185355 oraz
  https://github.com/orgs/community/discussions/201738. W publicznym repozytorium z pierwszego wątku
  (Birnify/Albion_Crafting_Calculator) pierwszy start przyszedł 17 godzin po dodaniu zadania, a potem każdy wpis
  `cron` ruszał 1–6 razy na dobę (mediana przerwy 8 h, najdłuższa 26 h), obojętnie, czy miał termin co 5 minut, czy co
  godzinę. Dlatego są dwa wpisy co godzinę, a o odczycie decyduje skrypt. Policzone na tamtych godzinach: przy laptopie
  wyłączonym przez 25 dni oferty odświeżyłyby się w 24, zwykle około 14:00, najpóźniej o 20:06.
- **Skutki wielu startów**: pierwszy odczyt dnia zapisuje się także bez nowych ofert (inaczej GitHub czytałby sklepy przy
  każdym starcie), a sklepy, które nie odpowiadają, dają e-mail o błędzie tylko trzeciego dnia.
- **Warunki Dino bez modelu** (`pipeline/ocr.py`): „przy zakupie 2 szt.” jest tylko na obrazie strony. RapidOCR czyta
  napisy, a produkt rozpoznajemy po liczbach (cena i cena za kg), bo nazwy na stronie są inne niż w danych. Liczba sztuk
  stoi w druku dwa razy, więc gdy oba miejsca sobie przeczą, odpowiedzi nie ma i produkt czeka ukryty na laptop.
  Na 113 produktach odczytanych wcześniej przez model: 111 zgodnych (w dwóch przypadkach model się mylił, co widać na
  stronie), 2 bez odpowiedzi, żadnej błędnej liczby sztuk; cena sprzed obniżki zgodna w 89 przypadkach, brakuje jej w 4.
  Zgubienie dowolnego jednego napisu ani pomylenie jednej cyfry nie usuwa warunku. Obraz musi być oryginalny: z JPEG-a
  1600 px, który dostaje model, OCR zostawiało bez odpowiedzi 7 produktów.
- **Nazwy** (`pipeline/nazwy.json`, wcześniej `cache/nazwy.json`): oceny „jedzenie / nie jedzenie” są w repozytorium, bo
  GitHub nie ma kogo zapytać. Nowe nazwy czekają ukryte na laptop.
- **Laptop i GitHub razem**: laptop przed odczytem dołącza zmiany z GitHuba (`sync()`), a gdy obie strony zapisały oferty,
  zostaje jego wersja. `.gitattributes` wyłącza łączenie tych plików linia po linii (wyszłaby mieszanka dwóch odczytów).
- **Publikacja strony**: push z zadania GitHuba nie uruchamia innych zadań, więc publikację trzeba wystartować osobno
  (`gh workflow run pages.yml`, uprawnienie `actions: write`). Jeden z takich przebiegów utknął w kolejce GitHuba, choć
  następne już się skończyły. Dlatego `pages.yml` bierze zawsze najnowszy `main` (spóźniony przebieg nie cofnie strony),
  a zadanie, gdy nie ma czego czytać, porównuje stronę z repozytorium i w razie potrzeby publikuje ją ponownie.
  Przebieg ofert też raz utknął w kolejce, ale następnego nie zablokował.
- **Netto gubiło po jednym produkcie**: API oddaje po 100 ofert, a ich kolejność zmienia się między zapytaniami, więc
  produkt ze styku dwóch porcji bywał dwa razy, a inny wcale (3 z 8 odczytów katalogu świątecznego). Porcje zachodzą
  teraz na siebie (`STEP` w `pipeline/sources/tjek.py`). Wyszło z porównania odczytu GitHuba i laptopa.
- **Laptop bez internetu**: zadanie Windows rusza zaraz po włączeniu laptopa, kiedy Wi-Fi może jeszcze nie działać,
  a wtedy odczyt przepadał na cały dzień. Teraz czeka na połączenie do 15 minut (`NET_WAIT_S`), tak samo przy wysyłce,
  a ofert, których nie udało się wysłać, nie zostawia już na laptopie do następnej zmiany (`unsent()`).
- **Pułapki**: harmonogram wyłącza się po 60 dniach bez zmian w repozytorium; `offers.json` musi mieć z Windowsa
  i z Linuksa te same końce linii (CRLF wpisany wprost), inaczej każdy odczyt przepisywałby cały plik.
- **Sprawdzone na GitHubie**: osiem prób na gałęziach `testy/promocje-*` (ostatnia: 29 z 29 stron Dino
  w minutę, 435 ofert w przepisach, tyle samo co z modelem, i dwa produkty spoza przepisów ukryte do odczytu na
  laptopie; dwie ostatnie dały identyczne oferty). Prawdziwe odświeżenie na `main`, uruchomione ręcznie: od startu do
  nowej strony minęło 1,5 minuty. Zaraz po nim laptop dołączył commit GitHuba, odczytał wszystkie sklepy i wysłał swoją
  wersję. Gdy nie ma czego czytać, zadanie kończy bez zmian. Testy telefonów: Android 26 z 26, iPhone 24 z 24.
  Start z samego zegara: pierwszy 20.12 o 21:48, czyli 3 godziny po ostatniej zmianie zadania, potem 6–7 na dobę.

## 2026-12-23 — Biedronka, Lidl i Żabka także na GitHubie (klucz Gemini)

Prośba: zapasowa aktualizacja ma czytać też gazetki-obrazy, z kluczem do modelu właściciela.

- **Ostatnie dni**: laptop spał od 20.12 22:02 do 23.12 17:31, więc zadanie z 9:30 nie ruszyło trzy razy (nie budzi
  komputera). GitHub ruszał w tym czasie 20 razy i co dzień odświeżał Netto, Aldi i Dino. Biedronce i Lidlowi wygasały
  promocje: Lidl spadł z 344 do 181 ofert, Biedronka z 241 do 170. Dino 23.12 miało 61 ofert, bo w nowej gazetce
  nowe nazwy czekały na ocenę modelu. Kwadrans po wybudzeniu zadanie Windows nadal nie ruszyło samo (StartWhenAvailable),
  więc uruchomione ręcznie; po trzech dniach do odczytu było 172 strony.
- **Model na GitHubie** (`pipeline/run.py --github`, `config.json` `llm_github`): Gemini API przez adres zgodny z OpenAI
  (`generativelanguage.googleapis.com/v1beta/openai`), klucz z sekretu `GEMINI_API_KEY`. Modele z darmowego planu
  według cennika z 23.12: `gemini-3.1-flash-lite` (ten sam, którego laptop używa przez OmniRoute), `gemini-3.5-flash-lite`,
  `gemini-3.6-flash`; każdy ma własny dzienny limit, widoczny tylko w AI Studio. Najwyżej 120 zapytań na uruchomienie
  (`max_calls`) i 4 s odstępu (`min_interval_s`), dwa wątki. Wyczerpany limit nie obciąża modelu (`VisionLLM._turn`).
- **Tylko nowe gazetki**: każda gazetka w `offers.json` ma `read`: czy odczytano wszystkie jej wybrane strony.
  Z `--github` gazetka odczytana (laptop albo GitHub) nie idzie do modelu, a jej wciąż ważne oferty przechodzą
  z poprzedniego pliku; w plikach sprzed tego pola wystarczą oferty z tej gazetki. Po trzech dniach snu laptopa to
  oszczędza ponad sto zapytań. Gazetka z `read: false` (limit, błąd strony) jest po 11:00 doczytywana jeszcze tego
  samego dnia (`github_update.unread`), także gdy zaczął ją laptop.
- **Pamięć odpowiedzi**: `cache/llm` w pamięci podręcznej GitHub Actions (osobne kroki restore i save, zapis także po
  błędzie; odpowiedzi starsze niż 60 dni są kasowane), więc przerwany odczyt nie zaczyna od nowa.
- **Dino** czyta warunki dalej przez OCR (`ocr_first`), bo tak już działa, a model zużyłby limit. Nowe nazwy z kluczem
  ocenia model na GitHubie, więc nie czekają na laptop.
- **Zły klucz**: model, który odrzuca każde zapytanie kodem 400–404 (Gemini bez klucza odpowiada 400), daje kod 4
  z `pipeline.run`; zadanie zapisuje wtedy pozostałe sklepy i kończy błędem, czyli e-mailem, ale tylko przy pierwszym
  odczycie dnia (później sklepy wracają już tylko po niedoczytane gazetki). 429 i 5xx mijają same.
- **Próba**: `workflow_dispatch` ma pole `proba`. Z kluczem próba czyta modelem pierwsze 6 stron najnowszej gazetki
  każdej z trzech sieci (`forget_read`, `--max-pages`).
- **Próba bez klucza** (przebieg 34, 23.12 18:10, po pełnym odczycie laptopa): jak dotąd tylko Netto, Aldi i Dino,
  warunki Dino przez OCR (30 z 30 stron), kroki pamięci modelu pominięte, Biedronka, Lidl i Żabka z pliku, strona
  bez zmian. Testy: Python 93 + 46, node 48 z 49 (planer na danych z 23.12, poprawiony w następnej części).
- **Niesprawdzone**: prawdziwe zapytanie do Gemini, bo klucza jeszcze nie ma (bez klucza adres odpowiada 400
  „Missing or invalid Authorization header”).

## 2026-12-23 (wieczór) — planer: inne białko w ciągu dnia także przy mocnej promocji

Prośba: plan nie może dawać krewetek dwa razy jednego dnia.

- **Przyczyna**: ta sama baza (poza pieczywem) albo to samo białko tego samego dnia było tylko karą
  (`PLAN.sameDay` = 6). Krewetki w Biedronce po 9,99 zł „1+1 gratis” dawały daniu więcej punktów za oszczędność,
  więc obiad i kolacja z krewetkami wygrywały mimo kary.
- **Zmiana** (`pick` w `app/planner.js`): danie, które powtarza bazę albo białko innego dania z tego dnia (także
  zapisanego na późniejszy posiłek), wchodzi do wyboru tylko wtedy, gdy nie ma innego kandydata. Wtedy kara wybiera
  danie z najmniejszą liczbą powtórek, więc przy „Owoce morza” obiad i kolacja dalej mogą mieć to samo białko.
  Warunek jest w jednym miejscu (`sameDayClash`) dla filtra i dla kary.
- **Pomiar** (80 planów: tydzień z 3 posiłkami i całym sprzętem, 3 dni obiad + kolacja na kuchence, 5 dni wege,
  7 dni mięsnych z kuchenką i airfryerem, po 20 ziaren): od 23.12 powtórka jednego dnia 13 → 0 planów (12 razy
  krewetki, raz jajka), od 15.12 29 → 0. Zmieniły się tylko plany z powtórką. Przy kasie razem +0,5% od 23.12
  i −2,6% od 15.12; pojedyncze plany od −30,22 do +35,85 zł (najwięcej plan mięsny na 7 dni, w którym zmieniło się
  14 z 21 dań: krewetki z promocji rozeszły się na trzy dni). Czas planu bez zmian (60–90 ms).
- **Zapisane plany**: dania zapisane w planie zostają (mogły już być kupione), więc plan ułożony przed poprawką może
  nadal mieć dwa dania z krewetkami jednego dnia; „Inny przepis” albo „Nowy plan” układa je według nowej zasady.
- **Testy**: node 50 z 50; nowy test „mocna promocja nie daje dwóch dań z tym samym białkiem jednego dnia, gdy jest
  inne danie” nie przechodzi na starym planerze. W podglądzie 25 nowych planów po 3 dni: owoce morza w 51 z 75 dni,
  ani razu dwa dania z tym samym białkiem albo bazą jednego dnia, konsola czysta. API 14 i wersja service workera
  bez zmian: service worker pyta najpierw sieć, więc nowy `planner.js` trafia do telefonów przy następnym otwarciu.

## Do zrobienia / pomysły

- Gdyby zegar GitHuba zawodził całymi dniami: start z zewnątrz (np. automatyzacja w Skrótach na iPhonie), który woła
  `workflow_dispatch` zadania „Promocje (zapas)”. Wymaga klucza do repozytorium, który tworzy właściciel.
- Przed wysyłką do sklepów: publiczny e-mail kontaktowy w `app/pomoc.html` i `app/prywatnosc.html` (dziś GitHub Issues).
- Planer: liczba wyjść na zakupy w ocenie dania; mrożenie mięsa z dwupaków.
- Planer: resztka z otwartej puszki liczy się jak zamknięta (`WASTE.puszki` = 0.08), choć np. mleczko kokosowe
  po otwarciu wytrzymuje 3 dni (`KEEP_ING`). Liczone jak nabiał (0.45) dało na 60 planach 7-dniowych −1,2 zł
  przy kasie (sprawdzone 17.12, tylko mleczko).
- Silnik: „1+1 gratis”, „drugi 50% taniej” `E.purchase` liczy jak „od N sztuk”: 3 sztuki przy „1+1 gratis” to
  1,5 ceny regularnej, a w sklepie 2 (czwarta gratis) — zaokrąglać do pełnych par albo resztę po cenie regularnej.
  Na razie bez skutków: 1000 planów z 16.12 miało 1262 pozycje takich promocji, wszystkie w pełnych parach/zestawach.
- Dino: strony bez oznaczonych produktów (ok. 10%) nie mają danych — można by je czytać modelem jak Biedronkę.
- „Mam w domu”: własna ilość zamiast typowej (np. pół paczki ryżu) i odhaczanie, co z domu już zużyte.
- Kaufland: wklejać link do aktualnej gazetki co tydzień (`stores.kaufland.links`).
- Składniki do rozważenia: karp (sezonowo), indyk, mandarynki/gruszki (od 2026-12-11 są już m.in. schab,
  śledź, wątróbka, tofu, buraki, jabłka i banany).

## Znane drobiazgi

- Surowy boczek od 17.12 nie liczy się jako „boczek” (wędzony). Surowy bez żadnego znaku w nazwie (sam „Boczek”
  na wagę) nadal może się dopasować — zdradza go tylko cena za kilogram.
- Model czasem podaje cenę bez opakowania → brak ceny jednostkowej → oferta widoczna w Promocjach, ale nie
  wpływa na koszt przepisów.
- Mięso w cenie za kilogram bez „Mega Paka”, XXL, „porcja rodzinna” ani „próżniowo” w nazwie liczymy na wagę
  (tyle, ile trzeba). Tacka w sklepie bywa większa, ale gazetki nie podają jej wagi, więc kwota przy kasie może
  wyjść trochę za niska.
