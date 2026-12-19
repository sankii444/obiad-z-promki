# Teksty do sklepów

Gotowe do wklejenia. Limity znaków sprawdza `node skrypty/sprawdz_teksty.mjs` (uruchamiaj po każdej zmianie).
Zasady, których trzymają się te teksty: w nazwie, podtytule i słowach kluczowych nie ma cen, nazw sieci handlowych ani cudzych marek; w tekstach do App Store nie ma wzmianki o Androidzie, a w Google Play o iPhonie.

## App Store

### Nazwa (do 30 znaków)
```
Obiad z Promki
```

### Podtytuł (do 30 znaków)
```
Plan posiłków i lista zakupów
```

### Tekst promocyjny (do 170 znaków, można zmieniać bez nowej wersji)
```
Wybierz liczbę dni i porcji, a aplikacja ułoży śniadania, obiady i kolacje z promocji, które trwają dzisiaj. Lista zakupów i przepisy są od razu gotowe.
```

### Słowa kluczowe (do 100 bajtów; polskie litery liczą się podwójnie)
```
przepisy,gazetki,promocje,student,tanie,gotowanie,jadłospis,kolacja,śniadanie,dieta,wege,kalorie
```

### Opis (do 4000 znaków)
```
Obiad z Promki układa plan posiłków z promocji, które właśnie trwają w sklepach spożywczych. Wybierasz, na ile dni, dla ilu osób i na czym gotujesz. Dostajesz śniadania, obiady i kolacje z cenami, przepisami i gotową listą zakupów.

PLAN Z AKTUALNYCH GAZETEK
• od 1 do 7 dni: śniadania, obiady i kolacje albo tylko wybrane posiłki
• kwota przy kasie i to, ile dają promocje
• uwzględnia dni, w które promocja obowiązuje, i świeżość produktów
• nie pasuje Ci danie? Wymienisz je jednym dotknięciem

GOTUJESZ PO SWOJEMU
• dieta: wszystko, mięsne, wege albo owoce morza
• „Nie jem”: grzyby, ryby, nabiał, gluten i inne składniki znikają z planu
• „Mam w domu”: plan najpierw zużywa to, co już masz
• sprzęt: kuchenka, piekarnik, mikrofalówka, airfryer
• najdłuższy czas gotowania, liczba porcji i sklepy w pobliżu

PROSTE PRZEPISY
• prawie 300 dań opisanych krok po kroku, każde do 60 minut
• przy składniku widać cenę, sklep i dzień, do którego trwa promocja
• przybliżone kalorie i białko na porcję, ulubione i dania, o których jest teraz głośno w sieci

LISTA ZAKUPÓW
• składniki zsumowane i podzielone na sklepy i wyjścia na zakupy
• odhaczasz w sklepie, także bez internetu
• listę wyślesz domownikom

PRZYPOMNIENIA
• w dniu zakupów, rano o tym, co dziś w planie, i gdy plan się kończy

BEZ KONTA I BEZ REKLAM
• ustawienia, plan i lista zostają w telefonie, nic o Tobie nie zbieramy
• bez internetu aplikacja działa z ostatnio pobranymi promocjami

WARTO WIEDZIEĆ
Ceny pochodzą z gazetek sklepów. Mogą się różnić w zależności od miasta, a część jest szacunkowa, dlatego przy promocji jest link do gazetki. Aplikacja jest niezależna i nie jest powiązana z żadną siecią handlową. Kalorie i białko są przybliżone. Aplikacja nie jest wyrobem medycznym: nie diagnozuje, nie leczy i nie zapobiega chorobom. Przy alergii zawsze czytaj etykiety.
```

### Uwagi dla recenzenta (do 4000 bajtów, po angielsku)
```
Obiad z Promki ("Dinner from a Deal") is a meal planner for grocery shoppers in Poland. The interface is in Polish.

WHAT IT DOES
The app builds a 1-7 day plan of breakfasts, lunches and dinners from our own recipes, choosing dishes whose ingredients are on promotion right now, and turns the plan into a shopping list. All planning, pricing and filtering is calculated on the device. The recipes, the interface and a copy of the data are bundled, so the app works from the first launch without a network connection. When online, it downloads fresh data (JSON files over HTTPS) from our own site.

HOW TO TEST (no account needed)
1. Open the app: a 3-day plan is shown on the "Plan" tab.
2. Tap "Zmień" (Change) or the round button at the top: set days, diet, foods to avoid, food at home and kitchen equipment. The plan updates at once.
3. Tap "Lista zakupów" (Shopping list): tick items, copy or share the list.
4. Tap any meal: ingredients with prices and step-by-step instructions. "Inny przepis" swaps the dish.
5. At the bottom of the settings, turn on "Przypomnienia" (Reminders). iOS asks for notification permission only then; notifications are scheduled locally.
6. Touch and hold the app icon for quick actions. Turn on Airplane Mode: the app keeps working.

NATIVE FEATURES
Local notifications, Home Screen quick actions, share sheet, haptics, offline use, Dark Mode, Dynamic Type (text follows the system text size).

DATA AND THIRD PARTIES
No account, no purchases, no ads, no analytics, no tracking, no data collection. Promotions are facts (product, price, dates) read from public leaflets of Polish grocery chains; we do not show leaflet pages or product photos. Each promotion links to the chain's own leaflet, which opens in Safari View. Chain names are used only to say where a promotion is valid. The app is independent and not affiliated with any chain.

Calories and protein are approximate values per serving. The app gives no medical advice.
```

### Adresy
- Pomoc (Support URL): `https://sankii444.github.io/obiad-z-promki/pomoc.html`
- Strona (Marketing URL): `https://sankii444.github.io/obiad-z-promki/`
- Polityka prywatności: `https://sankii444.github.io/obiad-z-promki/prywatnosc.html`

## Google Play

### Nazwa aplikacji (do 30 znaków)
```
Obiad z Promki: plan posiłków
```

### Krótki opis (do 80 znaków)
```
Plan posiłków z promocji w sklepach, proste przepisy i gotowa lista zakupów.
```

### Pełny opis (do 4000 znaków)
Ten sam co „Opis” wyżej. Zdanie o wyrobie medycznym musi w nim zostać: Google wymaga go od aplikacji z planowaniem posiłków, które nie są wyrobem medycznym.

### Informacje o wersji (do 500 znaków)
```
Pierwsza wersja aplikacji: plan posiłków na 1–7 dni z aktualnych promocji, przepisy do 60 minut, lista zakupów i przypomnienia.
```

### Wiadomość do testerów (test zamknięty)
```
Cześć! Testuję aplikację Obiad z Promki: układa plan posiłków z promocji w sklepach i robi z niego listę zakupów. Google wymaga, żeby co najmniej 12 osób miało ją zainstalowaną przez 14 dni bez przerwy.
1. Otwórz link, zaakceptuj udział w teście i zainstaluj aplikację z Google Play.
2. Nie wypisuj się z testu i nie odinstalowuj aplikacji przez 14 dni.
3. Ułóż plan, otwórz listę zakupów, zmień dietę, włącz przypomnienia.
4. Napisz mi, co nie działa, czego brakuje i czy ceny zgadzają się ze sklepem. Wystarczą dwa zdania.
Dzięki!
```
