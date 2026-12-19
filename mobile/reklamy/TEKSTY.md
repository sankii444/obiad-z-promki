# Teksty do reklam

Filmy i grafiki powstają z działającej aplikacji i promocji z danego dnia. Ceny szybko się starzeją, więc **przed każdą publikacją odśwież materiały** (kilka minut, w folderze `mobile`):

```powershell
node skrypty/zbuduj_www.mjs
node reklamy/reklamy.mjs dane
node reklamy/reklamy.mjs film
node reklamy/reklamy.mjs grafiki
```

Gotowe pliki są w `reklamy/gotowe/`. Plan w reklamie to środkowy z 15 wylosowanych, a nie najtańszy. Na filmach i grafikach z cenami jest data oraz informacja, co obejmuje cena. Nie usuwaj tych dopisków i nie publikuj materiałów ze starą datą.

Wszystko, co trzeba przeczytać, leży w środku kadru (x 120–960, y 270–1250 z 1080×1920), bo niżej i na brzegach TikTok i Reels rysują przyciski i opis. Przed płatną emisją sprawdź podgląd w menedżerze reklam: strefy bywają zmieniane.

## Filmy (1080×1920, 17–22 s, lektor i muzyka)

### film-plan.mp4: „Jedzenie na 5 dni dla dwóch osób”
Okładka: `relacja-1-plan-5-dni.png`
```
Ile kosztuje jedzenie na 5 dni dla dwóch osób?
Śniadania, obiady i kolacje z dzisiejszych gazetek, razem z listą zakupów. Plan układa aplikacja Obiad z Promki.
#taniegotowanie #studenckiezycie #planposilkow #zakupy #promocje #obiad
```

### film-piatka.mp4: „Obiad za mniej niż 5 zł?”
Okładka: `relacja-2-obiad-ponizej-5-zl.png`
```
Obiad za mniej niż 5 zł? Dziś naprawdę się da
Spaghetti, risotto, racuchy, naleśniki. Koszt składników na porcję, gdy gotujesz dla dwóch osób i korzystasz z promocji. Który robisz pierwszy?
#tanieobiady #przepisy #studenckiezycie #gotowaniewdomu #promocje
```

### film-kuchnia.mp4: „Nie jesz mięsa? Nie masz piekarnika?”
Okładka: `relacja-3-co-zostalo-w-domu.png`
```
Został ryż i jajka? Plan zużyje je najpierw
Zaznaczasz, czego nie jesz, jaki masz sprzęt i co leży w szafce. Resztę układa aplikacja.
#niemarnuje #zerowaste #wege #gotowaniewdomu #planposilkow
```

## Karuzela na Instagram i Facebook (4 obrazy `post-*.png`, 1080×1350)
```
Plan, obiady i lista zakupów z dzisiejszych gazetek
1. Jedzenie na 5 dni dla dwóch osób
2. Obiady poniżej 5 zł za porcję
3. Najpierw to, co masz w domu
4. Lista zakupów podzielona na sklepy
Za darmo, bez konta i bez reklam. Link w bio.
#taniegotowanie #planposilkow #studenckiezycie #tanieobiady #listazakupow
```

## Płatna reklama: krótkie teksty
| Nagłówek | Tekst |
|---|---|
| Plan posiłków z gazetek | Wybierz liczbę dni i dietę. Dostaniesz przepisy i listę zakupów z dzisiejszych promocji. |
| Co dziś ugotować taniej? | Śniadania, obiady i kolacje z tego, co jest teraz w promocji. Każdy przepis do 60 minut. |
| Najpierw to, co masz w domu | Zaznacz ryż, jajka albo ziemniaki. Plan zużyje je, zanim dopisze coś do listy. |

## Zanim opublikujesz
- Konta na TikToku, Instagramie i Facebooku zakładasz i prowadzisz Ty; nic nie zostało nigdzie wysłane.
- Adres w filmach to strona aplikacji. Po premierze w sklepach zmień go w `reklamy/filmy.js` (pole `url`) i w `reklamy/film.html` (pasek `#brand`), a potem wyrenderuj filmy jeszcze raz.
- Muzyka i odgłosy są policzone w `dzwiek.py`, więc nie mają cudzych praw. Lektor pochodzi z nieoficjalnego dostępu do głosów Microsoft Edge, a warunki użycia komercyjnego nie są jasne. Do płatnej kampanii bezpieczniej nagrać własny głos (podmień pliki `robocze/glos-*.wav`) albo wyciszyć lektora: napisy na ekranie wystarczają.
- Nazwy sieci widać tylko na ekranie aplikacji. Nie oznaczaj profili sklepów i nie sugeruj współpracy.
