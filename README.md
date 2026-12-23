# Obiad z Promki

Aplikacja dla studentów: codziennie sprawdza promocje w gazetkach sklepów (Biedronka, Lidl, Aldi, Netto, Dino,
Żabka, Kaufland, Stokrotka, Auchan) i układa z nich **plan tanich posiłków na 1–7 dni**: śniadania, obiady
i kolacje do 60 minut z bazy 287 przepisów (w tym 18 dań z trendów TikToka i Instagrama), z wybraną dietą (wege, mięsne albo owoce morza) i sprzętem, który masz (kuchenka,
piekarnik, mikrofalówka, airfryer). Pokazuje koszt porcji, ile oszczędzasz dzięki promocjom, gdzie kupić składniki,
warunki promocji (aplikacja sklepu, „przy zakupie 3 szt.”) i jedną listę zakupów na cały plan.

**Aplikacja: https://sankii444.github.io/obiad-z-promki/**

Telefon: strona działa jak aplikacja (PWA) — iPhone: Safari → Udostępnij → **Do ekranu początkowego**;
Android: Chrome → ⋮ → **Zainstaluj aplikację**. Po pierwszym otwarciu działa też bez internetu.

Wersje do App Store i Google Play są gotowe do wydania: folder `mobile/`, instrukcja w `mobile/INSTRUKCJA.md`.

## Jak to działa

```
gazetki sklepów ──► pipeline (Python) ──► app/data/offers.json ──► aplikacja (HTML/JS w przeglądarce)
   strony WWW         model AI czyta strony     oferty z ceną za kg/szt.     dopasowanie do przepisów,
   PDF z inbox/       (OmniRoute, cache)        i datami ważności            ranking, lista zakupów
```

1. **Pobranie gazetek** (`pipeline/sources/`): oficjalne strony z gazetkami, 1 zapytanie/s, z poszanowaniem
   robots.txt i bez obchodzenia zabezpieczeń przed robotami.
2. **Wybór stron**: gazetki z tekstem (Lidl, Żabka) filtrowane po słowach kluczowych składników; gazetki-obrazki
   (Biedronka) — model ogląda miniatury po 8 i wskazuje strony z jedzeniem.
3. **Odczyt ofert**: model z obsługą obrazów (przez lokalny OmniRoute) zwraca JSON: nazwa, marka,
   opakowanie, cena, cena regularna, mechanika („1+1 gratis”, „-30% przy zakupie 2”), wymagana aplikacja, dni.
   Wynik każdej strony trafia do `cache/llm/`, więc strona jest czytana tylko raz. Modele z listy
   `config.json` → `llm.models` są próbowane po kolei: darmowe limity potrafią się skończyć w trakcie odczytu
   (np. ok. 20 zapytań dziennie do gemini-3.8-flash), więc model, który dwa razy z rzędu zawiedzie, odpoczywa
   (1, 2, 4, 8 i najwyżej 15 minut — limit na minutę mija szybko, dzienny nie), a strony czyta następny.
   Dino podaje produkty i ceny wprost, ale warunki są tylko na obrazie strony: po zwykłym odczycie model dostaje
   stronę z listą jej produktów i zwraca „przy zakupie N szt.”, cenę 1 sztuki, cenę przed obniżką i najniższą cenę
   z 30 dni (`pipeline/conditions.py`). Tylko strony z produktami do przepisów (ok. 30 na tydzień), najwyżej
   `stores.dino.conditions_max_calls` nowych odczytów na uruchomienie. Bez odpowiedzi zostają warunki z poprzedniej
   aktualizacji, a nowy produkt do przepisów czeka na następną.
4. **Normalizacja** (`pipeline/offers.py`): cena efektywna z mechaniki, cena za g/ml/szt., daty („tylko w czwartek
   10.12”, „od piątku”, „tylko w środy 2.12, 9.12”), dopasowanie do 85 składników z `app/data/ingredients.json`
   (słowa kluczowe + wykluczenia; gotowe dania typu „Pierogi po zbóju” są pomijane). Alkoholu (także piwa 0%) aplikacja
   nie pokazuje. Gazetki Netto, Dino i Aldi mają też chemię, kwiaty i fajerwerki, więc nazwy bez składnika ocenia model
   (sam tekst, 150 na pytanie; odpowiedzi w `pipeline/nazwy.json`, codziennie pyta tylko o nowe): `pipeline/food.py`.
5. **Ranking przepisów** (`app/engine.js`, zakładka Przepisy): dla wybranego dnia i sklepów liczy koszt każdego przepisu w każdym sklepie
   („Najtaniej” = mieszane zakupy tylko gdy wychodzi ≥2 zł taniej), układa ranking (oszczędność, liczba promocji,
   koszt porcji, kwota przy kasie ponad koszt dania, czas + odrobina losowości; wagi w `SCORE`) i pokazuje
   „Pomysł na dziś”. Rotacja: dania pokazane wcześniej
   w tym tygodniu tracą punkty, „Pomysł na dziś” nie powtarza się w tym samym tygodniu, a podobne dania
   (np. dwa „w sosie koperkowym”) są rozsunięte w pierwszej trzynastce (`ROTATION` w `engine.js`).
   Promocję dla składnika silnik wybiera z uwzględnieniem tego, ile trzeba kupić (`pickDeal`, `purchase`): całe
   opakowania, „przy zakupie 6 szt.”, całe sztuki warzyw. Część resztek liczy jako stratę (`LEFTOVER_WASTE`:
   kasza i puszki 15%, mięso i ryby 25%, nabiał i warzywa 30%, pieczywo 50%), więc 6 litrów mleka do 100 ml sosu
   przegrywa ze zwykłym kartonem, a 30 jajek za cenę 15 wygrywa z dziesiątką. Gdy gazetka nie podaje gramatury,
   opakowanie liczymy z ceny i ceny jednostkowej (14,99 zł po 0,75 zł = 20 jaj), a „Mega Paka”, XXL, „porcja
   rodzinna” i mięso pakowane próżniowo w cenie za kilogram to co najmniej 1 kg. Promocja „przy zakupie N szt.”
   z ceną regularną z gazetki ma też wariant 1 sztuki po tej cenie (`singleOf`): do 100 g jogurtu jeden kubek za
   1,03 zł wygrywa z trzema za 2,37 zł. Taki zakup nie liczy się jako promocja ani oszczędność.
6. **Plan** (`app/planner.js`): dzień po dniu wybiera danie na każdy posiłek spośród przepisów pasujących do
   ustawień (posiłek, dieta, sprzęt, czas) i prowadzi zapas: resztki z wcześniejszych zakupów (pół twarogu, druga
   puszka pomidorów) idą do kolejnych posiłków, dopóki są dobre (`KEEP_DAYS` po otwarciu: mięso 2 dni, ryby 1,
   nabiał 4, pieczywo 3; `SEALED_DAYS` dla całych opakowań). Ocena dania = ranking z `engine.js` + wykorzystany
   zapas − nowe resztki (ważone tym, jak szybko się psują, `WASTE`) − gotówka przy kasie − kara za podobieństwo
   (ta sama baza: makaron, ryż, zupa…; to samo białko; podobna nazwa; najmocniej tego samego dnia) − długie śniadanie
   w dzień roboczy (wagi w `PLAN`). Sklep, który daje za małą oszczędność (poniżej 4 zł i 4% kosztu), wypada z planu.
   Gotowy plan sprawdza zakupy „przy zakupie N szt.” (`withSingles`): gdy sztuki ponad potrzebę zostają nietknięte,
   te same dania liczy jeszcze raz z zakupem tylko potrzebnych sztuk — po cenie regularnej z gazetki albo w zwykłym
   opakowaniu — jeśli przy kasie wychodzi taniej niż promocja pomniejszona o wartość zbędnych sztuk (połowa ich
   ceny × (1 − `WASTE`), `PLAN.spare`). Trzecie ciasto francuskie za 0,29 zł zostaje, trzy jogurty do jednej
   owsianki już nie. Przy układaniu planu wariantu 1 sztuki nie ma: jogurt z trójpaku często idzie na kolejne
   śniadania, a wybór 1 sztuki przy pierwszym posiłku podnosił kwotę o 3 zł na plan. Sztuka kupowana na tym samym
   wyjściu co ta promocja to dokupka w cenie promocji (`twins`: razem i tak co najmniej N sztuk, jedna pozycja
   listy, przepis pokazuje promocję) — ale nie przy „1+1 gratis” czy „drugi 50% taniej” (`PER_GROUP`), które
   obejmują pełne pary i zestawy: tam trzecia sztuka zostaje osobno po cenie regularnej.
   Wcześniej ten sam gotowy plan sprawdza odwrotny przypadek (`withBulk`, zakupy na zapas): składnik kupowany kilka
   razy, a w dniu pierwszego zakupu jest promocja, za którą wszystkie te zakupy wyszłyby taniej — na kilka opakowań
   („drugi 60% taniej” na krewetki, makaron „przy zakupie 2 szt.”), która przy jednym daniu przegrywa (resztki,
   gotówka dziś), albo taka, która kończy się przed kolejnym daniem (krewetki do zamrażarki we wtorek zamiast paczki
   po cenie regularnej w piątek). Te same dania liczy jeszcze raz z pierwszym zakupem w promocji na potrzeby
   kolejnych posiłków (trwałość pilnuje zapas, pary w pełnych parach) i bierze wynik, gdy kwota przy kasie spada;
   promocja z nowego sklepu musi dać tyle, ile każdy sklep w planie. Na 600 planach: 164 taniej (średnio o 4 zł,
   najwięcej o 23 zł), żaden drożej, te same dania.
   Dieta „Owoce morza” dotyczy obiadów i kolacji (`dietFor`; śniadania jak przy „Wszystko”). Gdy dań z owocami
   morza na wybrany sprzęt i czas zabraknie (tylko mikrofalówka, tylko airfryer), planer bierze zwykłe danie
   zamiast powtórki albo pustego miejsca, a karta planu to mówi. Zapisane takie danie zostaje przy „Inny przepis”
   na innym posiłku; po przełączeniu diety na „Owoce morza” dania z owocami morza mają pierwszeństwo.
   „Nie jem” (`noEat`, `eats`, opcja `exclude`): grupy z `contains` w `ingredients.json` i pojedyncze składniki;
   danie odpada, gdy ma taki składnik nieopcjonalny albo rzecz z szafki z tej grupy (mąka i bułka tarta to gluten,
   masło to nabiał). Z liczenia wypadają też oferty, których nazwa zdradza coś z „Nie jem” (pole `contains` oferty:
   „Makaron 4-jajeczny” → jajka; `offersNow` w app.js). Zapisane dania, które przestały pasować, planer wybiera od
   nowa (minione zostają), a zapisaną
   powtórkę — gdy teraz jest danie spoza planu (np. po wyczyszczeniu „Nie jem: gluten”). Ulubione (`favorites`)
   dostają premię `PLAN.favorite` = 3: przy 15 ulubionych ich udział w planach rośnie z 6% do 23%, kwota przy kasie
   prawie się nie zmienia, a różnorodność i zakaz powtórek działają jak zwykle.
   „Mam w domu” (opcja `home`, `homePantry`): każdy zaznaczony składnik to zapas od dziś w typowej ilości (`home`
   w `ingredients.json`, inaczej 1 opakowanie) z tą samą trwałością co zakupy (kurczak z domu 2 dni). Danie bierze
   najpierw z niego, bez kosztu i bez pozycji na liście zakupów; brakującą resztę planer dokupuje. Premia przy
   wyborze dania: `PLAN.homeItem` = 2 za ułamek ilości wziętej z domu, `PLAN.home` = 0,3 za każdy złoty jej ceny
   regularnej i `PLAN.homeFirst` = 5 za pierwsze danie z tym składnikiem. Bez premii kurczak z domu trafiał do
   1 planu na 40, a kasza gryczana do żadnego; z nią każdy zaznaczony składnik zwykle idzie do planu już pierwszego
   dnia (kasza gryczana, 7 dań, nie trafiła do 3 z 40 planów na 3 dni). 12 rzeczy z domu: kwota przy kasie
   68 → 50 zł za 3 dni i 152 → 124 zł za 7 dni. Losowe zestawy 1–12 składników na 280 planach: do planu idzie 46%
   zaznaczonych (część nie pasuje do diety czy sprzętu), kasa średnio o 4,4% niższa, ilości z domu + resztki
   + zakupy zgadzają się z przepisami. Minione posiłki nie biorą z domu, a reszta zapasu z domu nie trafia do
   „Zostanie po planie”.
   Zakupy dzieli na wyjścia: każdy zakup ma okno od najwcześniejszego dnia (świeżość aż do ostatniego posiłku z tą
   resztą, początek promocji, dziś) do dnia posiłku, a wyjść jest najmniej, ile się da (świeża ryba na piątek =
   osobne wyjście w czwartek albo piątek).

W aplikacji są cztery zakładki. **Plan**: zielona karta z kwotą przy kasie za cały plan, oszczędnością, sklepami
i dniami zakupów oraz przyciskami „Lista zakupów” i „Nowy plan”; pod nią dni z posiłkami — same nazwy dań, a po
dotknięciu opis: czas, poziom, sprzęt (z zamiennikiem, gdy nie masz np. piekarnika), koszt, składniki z promocjami
i dopiskiem „z zapasu” albo „z domu”, kroki do odhaczania, wskazówka, „Inny przepis” i „Udostępnij”. Lista zakupów
jest podzielona na wyjścia i sklepy, pozycje się odhacza, na dole „Z domu — nie kupujesz” (ile wziąć z domu),
„z szafki” i co zostanie po planie; „na: …” przy
pozycji to wszystkie posiłki, które z niej jedzą (także resztę z zapasu, np. krewetki z zamrażarki). Zakup 1 sztuki
zamiast promocji ma szare znaczki „bez promocji” i „0,79 zł dopiero przy 3 szt.” (w opisie dania szara ramka
zamiast zielonej). Plan i odhaczone
pozycje zostają w telefonie (`localStorage` `ozp-plan-v1`): zmiana sklepów, porcji czy aplikacji tylko przelicza
ceny, inna zmiana ustawień zachowuje pasujące dania, a plan, który się skończył, losuje się od nowa. **Przepisy**:
ranking na wybrany dzień z wyszukiwarką (po nazwie, składnikach, posiłku, diecie i sprzęcie, z odmianą końcówek),
z tym samym opisem po rozwinięciu; link `#p/<id>` otwiera tu przepis. **Promocje**: oferty z wybranych sklepów
z linkiem „N przepisów”. **Info**: źródła i daty gazetek, przycisk „Zainstaluj aplikację” na Androidzie.
Dania z trendów (pole `trend` w przepisie) mają w wierszu znacznik „trend”, a w opisie notkę, skąd jest trend i na
czym polega; przycisk „Trendy” pod wyszukiwarką Przepisów pokazuje tylko je (razem
z wpisanym słowem: „makaron” + Trendy = makarony z trendów). Plan traktuje je jak każde inne danie (bez premii).
Przycisk „Do ulubionych” w opisie dania zapisuje je w telefonie (`localStorage` `ozp-fav-v1`); ulubione mają
w wierszu serduszko, przycisk „Ulubione” obok „Trendy” pokazuje wszystkie (także te spoza filtrów, z dopiskiem),
a plan wybiera je częściej. Plan się przy tym nie przelicza: premia działa przy losowaniu nowych dań.
Kalorie i białko na porcję (`nutrition` w `engine.js`) są w wierszu dania („460 kcal”), w opisie („ok. 460 kcal ·
15 g białka na porcję”, zielona odznaka „dużo białka”) i pod nagłówkiem dnia planu („ok. 1740 kcal na osobę”).
Przycisk „Dużo białka” obok „Trendy” pokazuje dania z co najmniej 25 g białka na porcję, w których białko daje co
najmniej 22% kalorii (`highProtein`; 89 z 287, wśród nich 10 śniadań i 11 dań wege), w wierszu najpierw gramy
białka. Próg odcina dania sycące, ale tłuste (carbonara, bolognese, tortellini).
Ustawienia (przycisk w nagłówku): posiłki, liczba dni (1–7) od dziś albo od jutra, dieta, „Nie jem” (grupy:
grzyby, ryby, owoce morza, wieprzowina, nabiał, jajka, gluten, orzechy, soja, a pod „Pojedyncze składniki”
wszystkie 85 składników), „Mam w domu” (12 częstych rzeczy na wierzchu — ryż, makaron, kasza gryczana, płatki,
ziemniaki, cebula, czosnek, jajka, mleko, masło, ser żółty, pomidory z puszki — a reszta pod „Inne składniki”;
zapis w `ozp-prefs-v1`, każda zmiana układa plan od dziś od nowa), sprzęt, maks. czas, porcje, aplikacje sklepów
i sklepy (przycisk mają tylko sieci, z których są promocje; `liveStores`). „Przywróć domyślne” nie czyści „Nie jem” (to nie filtr, tylko ograniczenie, np. alergia) ani „Mam
w domu”; oba mają własne przyciski „Wyczyść”. Składnik opcjonalny z „Nie jem” zostaje w przepisie z dopiskiem „pomiń”, a danie spoza filtrów (link, ulubione) ma na górze opisu
czerwoną ramkę „Masz to w »Nie jem«”. Gdy dań na któryś posiłek jest za mało (np. bez glutenu, nabiału
i jajek są 3 śniadania), karta planu mówi, że część się powtarza, a puste miejsce ma radę, co zmienić.
Bez zdjęć i emoji. Skróty z ikony aplikacji: „Lista zakupów” i „Promocje”. Aplikacja zostawiona otwarta w tle
po powrocie sama przechodzi na nowy dzień i co pół godziny pobiera świeże dane. Na laptopie
(od 900 px) dni planu, przepisy i promocje są w dwóch kolumnach.

Wersja plików: `API` w `engine.js`, `planner.js` i `app.js`, `<body data-v>` w `index.html` i `--api`
w `styles.css` muszą być równe (a `version` w `recipes.json` równe `RECIPES_VERSION` w `app.js`, `version`
w `ingredients.json` równe `INGREDIENTS_VERSION`; 2 = grupy „Nie jem”, 3 = kalorie, białko i „Mam w domu”). Inaczej
aplikacja uzna, że telefon podał część plików z pamięci, wyczyści ją i wczyta stronę od nowa (najwyżej raz na
minutę). Przy niezgodnej zmianie podbij wszystkie naraz, razem z `VERSION` w `sw.js`.

### Źródła

| Sklep | Tryb | Skąd |
|---|---|---|
| Lidl | automatycznie | API gazetek Lidl (te same dane co lidl.pl/gazetki), tekst + obrazy stron |
| Biedronka | automatycznie | biedronka.pl/gazetki → obrazy stron (bez tekstu, czyta model) |
| Żabka | automatycznie | gazetka.zabka.pl (Publitas), tekst + obrazy stron |
| Netto | automatycznie, bez modelu | API Tjek (te same dane co netto.pl/gazetka-netto): gotowe oferty z ceną, ceną sprzed obniżki, gramaturą i warunkami; katalogi NonFood, wina, alkohole i zabawki pomijamy (pojedyncze oferty alkoholu odpadają we wszystkich sieciach: `is_alcohol` w `pipeline/textnorm.py`) |
| Aldi | automatycznie, bez modelu | kafelki produktów z aldi.pl/oferty.html (cena, cena regularna, gramatura, „przy zakupie 2 szt.”, „co druga sztuka”); daty z nagłówków zakładek; zdjęć nie pobieramy |
| Dino | automatycznie, model tylko do warunków | marketdino.pl/gazetki: oznaczone produkty na stronach gazetki (nazwa z gramaturą i cena promocyjna); „przy zakupie N szt.”, cenę 1 sztuki i cenę przed obniżką model doczytuje z obrazu strony (tylko strony z produktami do przepisów); strony bez oznaczeń pomijamy |
| Kaufland | półautomatycznie | strona chroniona przed robotami → wklej link `leaflets.kaufland.com/...` do `config.json` (`stores.kaufland.links`) albo wrzuć PDF do `inbox/kaufland/` |
| Stokrotka | ręcznie | pliki gazetek wyłączone dla robotów w robots.txt → pobierz PDF ze stokrotka.pl do `inbox/stokrotka/` |
| Auchan | ręcznie | gazetki tylko przez prywatne API → PDF/zdjęcia stron do `inbox/auchan/` |

Plik w `inbox/<sklep>/` może mieć daty w nazwie, np. `stokrotka 10.12-16.12.pdf`; inaczej daty biorą się
z tekstu PDF albo z okładki.

## Uruchomienie

Wymagania: Python 3.12, działający OmniRoute (`http://127.0.0.1:20128`) albo inny serwer zgodny z OpenAI API
obsługujący obrazy — adres, lista modeli i nazwa zmiennej z kluczem są w `config.json` → `llm`.

W folderze projektu:

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
```

Odczyt gazetek (zapisuje `app/data/offers.json`):

```powershell
.venv\Scripts\python -m pipeline.run                         # wszystkie sklepy
.venv\Scripts\python -m pipeline.run --only lidl,zabka       # wybrane sklepy (reszta zostaje z poprzedniego pliku)
.venv\Scripts\python -m pipeline.run --list                  # tylko lista aktualnych gazetek
.venv\Scripts\python -m pipeline.run --max-pages 10          # szybki test: pierwsze strony gazetek
.venv\Scripts\python -m pipeline.run --cache-only            # przebudowa z już odczytanych stron, bez modelu
```

Pierwszy pełny odczyt trwa najdłużej (strona ok. 10–20 s, 3 naraz, do tego pobieranie obrazów stron);
kolejne dni czytają tylko nowe gazetki. Po zmianie słów kluczowych w `ingredients.json` wystarczy `--cache-only`.
Gdy nie uda się nic odczytać, a poprzedni plik ma wciąż ważne oferty, plik zostaje bez zmian (kod wyjścia 3).

### Codzienna aktualizacja i strona

Strona to folder `app/` publikowany przez GitHub Actions (`.github/workflows/pages.yml`) po każdej zmianie
w `app/` na gałęzi `main`. Oferty odświeża ten komputer:

```powershell
.venv\Scripts\python tools\daily_update.py             # OmniRoute (uruchamia, jeśli trzeba) -> odczyt -> commit + push ofert
.venv\Scripts\python tools\daily_update.py --no-push   # to samo bez wysyłki na GitHuba
.\tools\install_daily_task.ps1                         # zadanie w Harmonogramie zadań: codziennie 9:30 (inna: -At '07:00')
```

Skrypt commituje tylko `app/data/offers.json` i `pipeline/nazwy.json`, i tylko wtedy, gdy coś się w nich zmieniło
albo to pierwszy odczyt tego dnia. Zadanie działa po zalogowaniu do Windowsa; jeśli komputer był wyłączony o 9:30, rusza po
włączeniu i czeka na internet do 15 minut. Oferty, których nie udało się wysłać, wysyła następnym razem.
Log: `logs/daily-RRRR-MM-DD.log`. Wyłączenie:
`Unregister-ScheduledTask -TaskName 'Obiad z Promki - oferty'`.

**Dni bez laptopa.** Zadanie GitHuba „Promocje (zapas)” (`.github/workflows/oferty.yml`) zagląda do danych kilka razy
na dobę. Jeśli do 11:00 nikt nie sprawdził dziś Netto, Aldi albo Dino (pole `checked` sklepów w `offers.json`), czyta
je na serwerze przy najbliższej okazji, zapisuje w repozytorium i publikuje stronę (`tools/github_update.py`). Godziny
nie da się ustawić: zegar GitHuba rusza w małych repozytoriach o przypadkowych porach, zwykle po południu, a czasem
omija dzień. Po aktualizacji laptopa zadanie kończy od razu; sprawdza tylko, czy strona pokazuje najnowsze oferty,
a jeśli publikacja się nie udała, uruchamia ją jeszcze raz. Różnice wobec laptopa:

- Biedronka, Lidl i Żabka wymagają modelu czytającego obrazy. Bez klucza do modelu (niżej) zostają z ostatniego
  odczytu na laptopie, dopóki ich promocje trwają, a aplikacja pisze w zakładce Info, kiedy ostatnio sprawdzono sklep.
  Z kluczem GitHub czyta modelem Gemini tylko gazetki, których nikt jeszcze w całości nie odczytał (pole `read`
  gazetki w `offers.json`), a oferty z pozostałych bierze z poprzedniego pliku.
- Warunki cen nowych produktów Dino czyta zwykłe OCR (`pipeline/ocr.py`, biblioteka `rapidocr-onnxruntime` tylko na
  serwerze), także z kluczem. Produkt, którego nie jest pewne, czeka na laptop. Warunki odczytane wcześniej przez model
  zostają.
- Nowa nazwa bez składnika (może to być fajerwerk albo kwiat) czeka na ocenę modelu: na laptopie albo, z kluczem,
  na GitHubie.

**Klucz do modelu na GitHubie** (dla Biedronki, Lidla i Żabki; darmowy):

1. W Google AI Studio (https://aistudio.google.com/apikey) utwórz klucz API. Najlepiej w projekcie bez płatności: wtedy
   działa darmowy plan i nic nie kosztuje, ale Google może używać przesłanych stron gazetek do ulepszania usług.
2. Na GitHubie w repozytorium: Settings → Secrets and variables → Actions → New repository secret. Nazwa
   `GEMINI_API_KEY`, wartość: klucz.

Od następnego uruchomienia zadanie czyta też te trzy sieci. Modele i limity są w `config.json` (`llm_github`): darmowe
modele Gemini po kolei, najwyżej 120 zapytań na uruchomienie, co najmniej 4 s odstępu. Dzienne limity darmowego planu
widać tylko w AI Studio (liczą się na projekt). Odpowiedzi modelu zostają w pamięci podręcznej GitHub Actions, więc
gazetka przerwana przez limit nie zaczyna się od nowa, a jej resztę zadanie doczytuje tego samego dnia. Zły klucz albo
wycofany model daje raz dziennie e-mail o nieudanym przebiegu, choć oferty pozostałych sklepów i tak trafiają na stronę.
Usunięcie sekretu przywraca odświeżanie samych Netto, Aldi i Dino.

Laptop przed odczytem dołącza zmiany z GitHuba, a gdy obie strony zapisały oferty, zostaje jego pełniejsza wersja.
Ręczny start: na GitHubie Actions → „Promocje (zapas)” → Run workflow; wyłączenie: tamże menu „…” → Disable workflow.
Zmiana `oferty.yml`, `tools/github_update.py`, `pipeline/run.py`, `pipeline/llm.py`, `pipeline/conditions.py` albo
`pipeline/ocr.py` uruchamia próbę, która strony nie rusza: oferty i przebieg odczytu (w opisie commita) są na gałęzi
`testy/promocje-<numer>`. Próbę da się też uruchomić ręcznie (Run workflow → „Próba”). Z kluczem model czyta w niej
pierwsze strony najnowszej gazetki Biedronki, Lidla i Żabki.

Podgląd aplikacji na komputerze:

```powershell
.venv\Scripts\python -m http.server 8765 --directory app
```

i otwórz http://127.0.0.1:8765. Na telefonie w tej samej sieci Wi-Fi działa podgląd po adresie IP komputera,
ale instalacja jako aplikacja i tryb offline wymagają HTTPS (np. GitHub Pages).

### Nowe dania z trendów

Co około 2 tygodnie (1. i 15. dnia miesiąca o 14:00) zadanie w aplikacji Claude na tym komputerze szuka nowych
trendów jedzeniowych z TikToka i Instagrama. Korzysta z wyszukiwarki i artykułów, a nie z samych serwisów.
Dopisuje od 0 do 6 dań według procedury `tools/TRENDY.md` i publikuje je, gdy przejdą testy. Rozpatrzone
trendy, dodane i odrzucone, są w `tools/trendy_rejestr.md`.

```powershell
.venv\Scripts\python tools\dopasuj_oferty.py bataty          # nowy składnik: dopasuj dzisiejsze oferty (podgląd; --write zapisuje)
node tools\trendy_statystyki.mjs 700                        # dania z trendów w planach i ich dzisiejszy koszt
```

## Aplikacje na iPhone'a i Androida

Folder `mobile/` to ta sama aplikacja w opakowaniu [Capacitor](https://capacitorjs.com/) (identyfikator
`pl.obiadzpromki.app`, iOS 16+, Android 8+). Konta, klucze i wysyłka krok po kroku: `mobile/INSTRUKCJA.md`.

- **Jeden kod.** `app/app.js`, silnik i planer są wspólne. Różnice są w jednym pliku: strona bierze
  `app/platform.js`, a paczka `mobile/src/platform.js` (przypomnienia, systemowe udostępnianie, wibracje, skróty
  z ikony, gazetki w przeglądarce wewnątrz aplikacji, kopia ustawień w pamięci systemu).
- **Dane.** Paczka ma przepisy, składniki i oferty z dnia budowania, więc działa od pierwszego uruchomienia bez
  internetu. Przy starcie pobiera świeże `data/*.json` ze strony. Pola w tych plikach można dodawać, ale nie wolno
  zmieniać ich znaczenia: czytają je też starsze wersje w telefonach.
- **Budowanie i testy** robi GitHub Actions, Mac nie jest potrzebny. `aplikacje-test.yml` po zmianie w programie
  buduje obie wersje, przechodzi przez nie w emulatorze i symulatorze (`mobile/testy/e2e.js`) i odkłada wyniki ze
  zrzutami na gałęziach `testy/android-N` i `testy/ios-N`. `wydanie.yml` (uruchamiany ręcznie) robi podpisany plik
  dla Google Play i wysyła wersję na iPhone'a do TestFlight.
- **Sklepy i reklamy.** Teksty i odpowiedzi do formularzy są w `mobile/sklep/`, teksty i źródła filmów w
  `mobile/reklamy/`. Same obrazy i filmy nie są w repozytorium: robi się je od nowa z dzisiejszych promocji.

W folderze `mobile` (pierwszy raz: `npm ci`):

```powershell
node skrypty/zbuduj_www.mjs           # paczka strony do mobile/www
node testy/paczka.mjs                 # paczka w Chrome: szybka, wolna, urwana i żadna sieć, przypomnienia (ok. 15 s)
node skrypty/sprawdz_teksty.mjs       # limity znaków tekstów do sklepów
node skrypty/grafiki.mjs --pobierz    # grafiki do sklepów ze zrzutów z ostatniego testu
node reklamy/reklamy.mjs dane         # świeże promocje do reklam; potem „film” i „grafiki”
```

## Testy

```powershell
.venv\Scripts\python -m pytest -q tests
node --test tests/engine.test.mjs tests/planner.test.mjs tests/przypomnienia.test.mjs tests/platform.test.mjs
node tests/kontrast.mjs                # czy każdy tekst i ikona są czytelne w obu motywach (Chrome, ok. 15 s)
.venv\Scripts\python tools\check_recipes.py
.venv\Scripts\python mobile\testy\sprawdz_xml.py
```

## Dane

- `app/data/ingredients.json` — 85 składników (kasza w pięciu rodzajach: gryczana, jęczmienna z pęczakiem, jaglana,
  kuskus, bulgur — promocja na jedną nie trafia do przepisu z inną; owoce morza: krewetki, mrożona mieszanka,
  kalmary i paluszki surimi z `sea: true`, mrożone z `frozen: true` — na liście przy rybach, ale planer liczy ich
  trwałość i straty jak mrożonek): kategoria, jednostka (g/ml/szt), orientacyjna cena regularna
  w dyskoncie (`pack`), waga sztuki (`piece`; bez promocji kupujesz całe sztuki), `loose` = sprzedawane na wagę
  (mięso, ryby, ziemniaki: kupujesz tyle, ile trzeba), słowa kluczowe `kw` (bez polskich znaków, `*` = dowolna
  końcówka) i wykluczenia `not` (słowa po „!” to wyjątki: `"wieprzow* !wedz* !parzon*"` przy boczku wyklucza
  surowy „Boczek wieprzowy”, ale nie „Boczek wieprzowy wędzony”). `ready_ok` = nazwy, które dla tego składnika są produktem, choć wyglądają jak
  gotowe danie („Zupy błyskawiczne Vifon” to makaron instant, „Krem z orzeszków ziemnych” to masło orzechowe).
  `contains` = grupy „Nie jem” (definicje w `contains` na górze pliku: nazwa, dopełniacz do „bez …”, rzeczy
  z szafki z tej grupy). Przy wątpliwości składnik należy do grupy: pierogi i tortellini to gluten, jajka i nabiał,
  paluszki surimi to ryby, owoce morza, gluten i jajka, pesto to nabiał i orzechy, mięso mielone to wieprzowina.
  Tofu to soja, nie nabiał; kasza gryczana, jaglana i ryż są bez glutenu, płatki owsiane liczymy jako gluten.
  `kcal` i `protein` = kalorie i gramy białka na 100 g/ml albo na 1 sztukę (jajko, tortilla, bułka), w takiej
  postaci, w jakiej przepisy podają ilość: udka z kością, banany i jabłka ze skórką, fasola, ciecierzyca, kukurydza
  i tuńczyk z puszki po odsączeniu, makaron, ryż i kasze suche (tabele wartości odżywczych, zaokrąglone).
  `home` = typowa ilość w domu do „Mam w domu”, gdy inna niż 1 opakowanie (kurczak 500 g, 4 bułki).
  `pantry_nutrition` = kalorie i białko rzeczy z szafki, które się liczą (olej, oliwa, masło, mąka, cukier, miód,
  bułka tarta, ketchup): `gen` to dopełniacz z kroków („2 łyżki oleju”), `spoon`/`tsp` gramy w łyżce i łyżeczce,
  `usual` gramy na porcję, gdy kroki nie podają ilości („smaż na oleju” = 7 g). Bez przypraw i składników
  opcjonalnych. Rozkład na porcję: śniadania 278–710 kcal (mediana 467, białko 22 g), obiady 364–1085 (608, 29 g),
  kolacje 253–1085 (541, 26 g).
- `app/data/recipes.json` — 287 przepisów (maks. 60 min, 2 porcje bazowo; 49 śniadań, 210 obiadów, 141 kolacji;
  dieta `wege` 124, `mieso` 103, `ryba` 30, `morze` 30 — dieta „morze” wtedy i tylko wtedy, gdy danie ma owoce morza;
  18 z polem `trend` = `{src: "TikTok" | "Instagram" | "TikTok i Instagram", year, what}` — `what` to jedno-dwa
  zdania własnymi słowami, czym jest trend i co zmieniliśmy):
  składniki z ilościami w jednostce bazowej, „z szafki” (sól, olej, przyprawy — nie liczone), kroki, wskazówka,
  sprzęt `equipment` = lista grup, w grupie zamienniki (`[["kuchenka"], ["piekarnik", "airfryer"]]` = kuchenka
  i piekarnik albo airfryer; `[]` = bez gotowania, czajnik i garnek są zawsze). Kroki opisują pierwszy sprzęt
  z grupy, a `alt` mówi, jak zrobić to w zamienniku. Szkice przygotował model (`tools/draft_recipes.py`),
  sprawdza je `tools/check_recipes.py` (czasy, ilości, dieta, posiłki, sprzęt, znane składniki z `kcal`
  i `protein`, pole `trend`).
- `app/data/offers.json` — wynik pipeline'u: status sklepów i gazetek + oferty (`price`, `regular_price`,
  `unit_price` za jednostkę składnika, `pack_qty`, `min_qty`, `requires`, `valid_from`/`valid_to`/`days`,
  `promo`, link do strony gazetki; `contains` = grupy „Nie jem”, które zdradza nazwa produktu, a których nie ma jego
  składnik — wzorce w `NAME_REVEALS`, `pipeline/textnorm.py`).

## Ograniczenia

- Ceny odczytuje model AI — może się pomylić. Każda promocja ma link do strony gazetki.
- Ceny regularne składników to szacunek (dyskonty, grudzień 2026); koszt dania liczony za zużytą ilość, a osobno
  pokazujemy, ile zapłacisz przy kasie za całe opakowania.
- Plan nie zakłada mrożenia: mięso z dwupaku, którego nie zjesz w 2 dni, liczy jako resztkę do zjedzenia od razu.
- Kalorie i białko są przybliżone: tabele dla składników, typowa ilość oleju, gdy przepis jej nie podaje, bez
  przypraw i dodatków opcjonalnych. Konkretne produkty mogą się różnić.
- „Mam w domu” zakłada typową ilość (1 kg ryżu, 10 jajek, 500 g kurczaka), a mięso i mleko z domu traktuje jak
  świeże zakupy z dziś; lista zakupów pokazuje, ile wziąć z domu, żeby to sprawdzić.
- Dino: warunki („przy zakupie 3 szt.”) i cenę przed obniżką czyta model z obrazu strony, tylko na stronach
  z produktami do przepisów; reszta produktów ma w Promocjach samą cenę. Gdy odczyt się nie uda (np. skończy się
  darmowy limit), nowy produkt do przepisów pojawia się dopiero po następnej aktualizacji. Strony bez oznaczonych
  produktów (ok. 10%) pomijamy.
- Dni bez laptopa: GitHub odświeża Netto, Aldi i Dino, a z kluczem do modelu także Biedronkę, Lidla i Żabkę (wyżej:
  „Dni bez laptopa”).
- Gazetki mogą różnić się regionalnie. Aplikacja nie jest powiązana z żadną siecią handlową.
