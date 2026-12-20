# Dania z trendów TikToka i Instagrama — procedura

Zadanie cykliczne (co około 2 tygodnie) szuka nowych trendów jedzeniowych z TikToka i Instagrama i dopisuje
z nich przepisy do aplikacji. Ta sama procedura obowiązuje przy dodawaniu ręcznym. Rozpatrzone trendy (dodane
i odrzucone) są w `tools/trendy_rejestr.md` — przeczytaj go przed szukaniem i uzupełnij na końcu.

Ścieżki są względem katalogu projektu. Polecenia w Git Bash; Python z `.venv/Scripts/python.exe -X utf8`.

## Zasady

- **Źródła.** Tylko wyszukiwarka i artykuły o trendach: media, serwisy kulinarne, branża spożywcza, trackery
  trendów. Nie otwieraj TikToka ani Instagrama, nie loguj się, nie obchodź blokad ani CAPTCHA. Najlepiej co
  najmniej jeden artykuł z ostatnich ~2 miesięcy. Zapisz adresy źródeł do raportu.
- **Uczciwy rok.** `trend.year` to rok, w którym danie było popularne. Stary hit, który wrócił, opisz tak w `what`
  (jak makaron z pieczoną fetą: hit z 2021, wrócił w zestawieniach na 2026).
- **Co pasuje.** Śniadanie, obiad albo kolacja do 60 minut, 2 porcje, z produktów z polskich dyskontów, tanie
  (koszt porcji po cenach bazowych zwykle do ~10 zł; mediana bazy ok. 5,8 zł). Sprzęt: kuchenka, piekarnik,
  mikrofalówka, airfryer (czajnik zawsze jest).
- **Czego nie dodajemy.** Deserów i słodyczy, napojów, przekąsek, samych sosów i dodatków. Odpadają też
  „trendy” bez konkretnego dania (ruchy dietetyczne, wyzwania restauracyjne, triki kuchenne), dania z odżywką
  białkową oraz z drogimi albo trudno dostępnymi składnikami.
- **Polska wersja.** Zamienniki z bazy składników (np. jajko sadzone zamiast awokado, koncentrat zamiast suszonych
  pomidorów); co zmieniliśmy, piszemy w `what`. Tekst przepisu i opisu trendu własnymi słowami — nie kopiuj
  przepisów ani opisów z artykułów. Bez nazwisk i nicków twórców.
- **Bez duplikatów.** Sprawdź rejestr i istniejące przepisy (nazwy i składniki). Jeśli to samo danie już jest
  w bazie bez oznaczenia, nie dodawaj kopii: zapisz w rejestrze „już jest jako <id>”. Możesz dopisać mu pole
  `trend` małym skryptem, który zmienia tylko to pole w `app/data/recipes.json`.
- **Ile.** Od 0 do 6 nowych dań na raz. Lepiej nic niż danie na siłę. Gdy nic nie pasuje, uzupełnij tylko rejestr.
- **Zakres zmian.** Tylko dane (przepisy, ewentualnie składniki i dopasowanie dzisiejszych ofert), przypadki
  testowe dopasowania i dokumentacja. Nie zmieniaj planera, wyglądu ani logiki aplikacji (planer celowo nie
  daje trendom premii). Pomysły na zmiany w aplikacji wpisz do raportu.
- **Wersje.** Nie zmieniaj `version` w `app/data/recipes.json` ani `RECIPES_VERSION`. To wersja formatu, nie
  liczba przepisów: sama zmiana danych bez aplikacji kończy się przeładowaniem strony u użytkowników.
- **Aplikacje ze sklepów** (`mobile/`) czytają te same `app/data/*.json` ze strony, także starsze wersje
  w telefonach. Dodawaj przepisy, składniki i pola, ale nie zmieniaj znaczenia istniejących pól.
- **Codzienna aktualizacja ofert** (9:30, `tools/daily_update.py`) używa tego samego katalogu. Póki istnieje
  `logs/daily.lock`, nie zapisuj `app/data/offers.json` i nie rób commita. Nigdy nie uruchamiaj ręcznie
  `pipeline.run`.
- **Końce linii.** Pliki CRLF (`app/data/recipes.json`, `README.md`, `tests/test_offers.py`,
  `tools/check_recipes.py`) edytuj narzędziem do edycji albo z Pythona. Nie używaj `sed -i` z Git Bash, bo usuwa
  CR. Pliki LF: `app/data/ingredients.json`, `tools/draft_recipes.py`, `POSTEP.md`, ten plik i rejestr.

## Krok po kroku

1. **Przygotowanie.**
   - `git status --short` ma być pusty (`tools/drafts/` jest ignorowany).
   - `git fetch -q` i `git status -sb`; gdy gałąź jest za `origin/main`, zrób `git pull --ff-only`.
   - Gdy jest `logs/daily.lock`, czekaj, aż zniknie (sprawdzaj co kilka minut, najwyżej godzinę).
2. **Szukanie.** Kilka wyszukiwań z bieżącym miesiącem i rokiem, np.:
   - „viral TikTok recipes <miesiąc> <rok>”, „TikTok food trends <miesiąc> <rok>”,
     „Instagram viral recipe <miesiąc> <rok>”;
   - po polsku: „przepis z TikToka hit <rok>”, „viralowy przepis TikTok”.

   Sprawdź też zestawienia, które były dobre poprzednio (rejestr). Zbierz kandydatów z datą i źródłem.
   Pomiń te, które rejestr już rozstrzygnął, chyba że wpis mówi „odłożone” i coś się zmieniło.
3. **Wybór.** Dla każdego kandydata zapisz decyzję i powód (do rejestru). Sprawdź składniki w
   `app/data/ingredients.json`. Nowy składnik dodawaj tylko wtedy, gdy to zwykły produkt z dyskontów, który przyda
   się też innym daniom.

   Istniejące dania z trendów wypiszesz tak:

   ```bash
   .venv/Scripts/python.exe -X utf8 -c "import json; [print(r['trend']['year'], r['trend']['src'], r['id']) for r in json.load(open('app/data/recipes.json', encoding='utf-8'))['recipes'] if r.get('trend')]"
   ```
4. **Nowy składnik** (jeśli trzeba).
   - Dodaj wpis w `app/data/ingredients.json`. Wzoruj się na podobnych: `kw`, `not`, czasem `ready_ok` (opis
     w README, „Dane”). Cena `pack` to zwykła cena w dyskoncie, nie promocyjna.
   - Dopisz grupy „Nie jem” w `contains` (lista z góry pliku: grzyby, ryby, owoce_morza, wieprzowina, nabial,
     jajka, gluten, orzechy, soja), np. `"contains": ["gluten", "jajka"]` dla makaronu jajecznego. Przy
     wątpliwości dopisz grupę: lepiej pominąć danie, niż podsunąć komuś alergen. Składnik bez żadnej grupy
     (warzywa, owoce) nie ma pola `contains`. Nie zmieniaj `version` pliku.
   - Dopisz `"kcal"` i `"protein"` (kalorie i gramy białka) zaraz po `pack`: na 100 g/ml, a przy `"unit": "szt"`
     na 1 sztukę, w takiej postaci, w jakiej przepisy podają ilość (suche ziarno, puszka po odsączeniu, mięso
     z kością). Weź wartości z tabel wartości odżywczych i porównaj z podobnym składnikiem z pliku. Bez nich
     `check_recipes.py` i testy zgłoszą błąd, bo aplikacja liczy z nich kalorie i „Dużo białka”. Gdy w domu
     zwykle jest inna ilość niż 1 opakowanie (np. warzywo na wagę), dopisz `"home"` (np. 500), na potrzeby
     „Mam w domu”.
   - Dopisz przypadki do `tests/test_offers.py::test_matcher`: co ma się dopasować i co nie (gotowe dania,
     przekąski, słodycze z tą nazwą). Wykluczenie z `not` może mieć wyjątki po „!”: `"wieprzow* !wedz*"` wyklucza
     „Boczek wieprzowy”, ale nie „Boczek wieprzowy wędzony”.
   - Uruchom `.venv/Scripts/python.exe -m pytest -q`.
   - Potem `.venv/Scripts/python.exe -X utf8 tools/dopasuj_oferty.py <id> [<id>...]` (podgląd) i to samo
     z `--write` (zapis). Dzisiejsze promocje dopasują się do nowego składnika bez czekania na jutro.
5. **Szkice.**
   - Na końcu `DISHES` w `tools/draft_recipes.py` dopisz linię `---` i po jednej linii na danie, jak w ostatnich
     seriach: `Nazwa (trend z TikToka „…”: na czym polega) | posiłek | wege | szybkie | sprzęt: …`.
   - Uruchom `.venv/Scripts/python.exe -X utf8 tools/draft_recipes.py`. Nowe partie dostają kolejne numery
     w `tools/drafts/` (gotowe są pomijane).
   - Model to lokalny OmniRoute (`http://127.0.0.1:20128`); każda odpowiedź HTTP z `/v1/models` znaczy, że działa.
   - Gdy nie odpowiada, uruchom go z PowerShella przez explorer (tak jak `tools/daily_update.py`):
     `explorer.exe "$env:USERPROFILE\.omniroute\start-omniroute.cmd"`, i czekaj do 4 minut. Nie zatrzymuj
     OmniRoute. Jeśli dalej nie działa, napisz szkic sam w tym samym formacie (`tools/drafts/batch_NN.json`).
6. **Poprawki — najważniejszy krok.** Każdy szkic przeczytaj w całości i popraw.
   - Typowe błędy szkiców:
     - nieistniejące id składników (np. „pomidor” zamiast „pomidory”) i litery spoza alfabetu łacińskiego w id;
     - ilości niezgodne z opisem („½ cytryny” przy `qty` 1) i za małe porcje (2 głodne osoby);
     - zła kolejność kroków, kroki niejasne albo niezgodne ze sprzętem, brak `alt` dla zamienników;
     - przesadny czas albo za długa nazwa.
   - Każdy przepis dostaje pole `trend`:
     `{"src": "TikTok" | "Instagram" | "TikTok i Instagram", "year": <rok>, "what": "<40–300 znaków, kropka na końcu>"}`.
     `what` mówi, na czym polega trend i co zmieniliśmy.
   - Dieta `morze`, gdy danie ma krewetki, owoce_morza, kalmary albo surimi.
7. **Scalenie.** `.venv/Scripts/python.exe -X utf8 tools/check_recipes.py --merge`.
   - Ma dodać dokładnie tyle przepisów, ile nowych dań. Więcej znaczy, że wróciły stare szkice: przerwij,
     wyjaśnij i nie publikuj.
   - Na końcu ma być `problemów: 0`.
   - Ostrzeżenia `UWAGA` o literach w id popraw w szkicu.
8. **Testy i kontrola.**
   - `node --test tests/engine.test.mjs tests/planner.test.mjs` i `.venv/Scripts/python.exe -m pytest -q`:
     wszystko zielone.
   - `node tools/trendy_statystyki.mjs 700`: 0 pustych posiłków, 0 rozbieżności posiłki≠lista, każdy koszt jest
     liczbą.
   - Danie wyraźnie droższe od innych (np. 2× mediana) przemyśl jeszcze raz.
9. **Dokumentacja.**
   - README, sekcja „Dane”: liczba przepisów, posiłków, diet, dań z trendów i składników.
   - Krótka sekcja w `POSTEP.md` przed „Do zrobienia”: data, dania, źródła, testy.
   - Wiersze w `tools/trendy_rejestr.md`: dodane i odrzucone, z powodem.
10. **Publikacja.**
    - Jeszcze raz sprawdź, czy nie ma `logs/daily.lock`.
    - `git add` tylko zmienionych plików, commit po polsku (np. „Nowe dania z trendów: …”), `git push -q origin
      main` bez `--force`. Gdy push jest odrzucony, bo w tym czasie oferty zapisał GitHub (`oferty.yml`):
      `git pull --rebase` i jeszcze raz; przy konflikcie `git rebase --abort` i nie publikuj (krok 11).
    - Po 1–2 minutach sprawdź stronę: `curl -s "https://sankii444.github.io/obiad-z-promki/data/recipes.json?t=$RANDOM"`
      ma pokazać nową liczbę przepisów i dań z `trend`.
11. **Gdy coś poszło źle** i nie publikujesz:
    - cofnij swoje zmiany w śledzonych plikach (`git restore` tylko na plikach zmienionych w tym uruchomieniu),
      żeby codzienna aktualizacja ofert nie opublikowała połowy pracy;
    - szkice w `tools/drafts/` zostaw;
    - w raporcie napisz, co nie przeszło.

## Raport

Krótko po polsku:
- dodane dania (nazwa, źródło trendu, rok);
- odrzuceni kandydaci z powodem;
- nowe składniki i dopasowane dziś promocje;
- wynik testów, commit i sprawdzenie na żywo;
- linki do źródeł.
