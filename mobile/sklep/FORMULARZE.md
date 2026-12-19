# Odpowiedzi do formularzy w sklepach

Stan na 19.12.2026 (wersja 1.0.0). Każda odpowiedź ma powód, żeby dało się ją obronić przed recenzentem. Gdy aplikacja się zmieni (reklamy, konto, statystyki, lokalizacja), te odpowiedzi trzeba przejrzeć od nowa.

## App Store Connect

| Pole | Odpowiedź | Dlaczego |
|---|---|---|
| Główny język | polski | interfejs jest tylko po polsku |
| Bundle ID | `pl.obiadzpromki.app` | po pierwszej wysyłce nie da się go zmienić |
| SKU | `obiad-z-promki` | dowolny własny symbol, nikt go nie widzi |
| Kategoria | Jedzenie i napoje (Food & Drink) | |
| Cena | bezpłatna | |
| Dostępność | tylko Polska | gazetki dotyczą polskich sklepów |
| Prawa autorskie | `2026 <imię i nazwisko>` | znak © dopisuje Apple |
| Logowanie dla recenzenta | nie jest potrzebne (Sign-in required: odznaczone) | aplikacja nie ma kont |
| Wydanie wersji | ręczne (Manually release) | dzień premiery wybierasz Ty |

**App Privacy:** „No, we do not collect data from this app”. Etykieta w sklepie: *Data Not Collected*.
Powód: aplikacja pobiera pliki z GitHub Pages, ale nie wysyła ustawień, planu ani identyfikatorów. Serwer widzi adres IP, jak przy każdej stronie; GitHub zapisuje go dla bezpieczeństwa i nie mamy do tego dostępu. [Definicja zbierania danych u Apple](https://developer.apple.com/app-store/app-privacy-details/), [co zapisuje GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages).

**Age Rating:** wszędzie „None” / „No”, z jednym wyjątkiem:
- *Health or Wellness Topics* → **Yes** (aplikacja podaje kalorie i białko, ma filtry diety). Wynik: 9+.
- *Unrestricted Web Access* → No: otwierają się tylko strony z gazetkami i nasza pomoc, nie ma paska adresu.
- *Advertising* → No: gazetki to dane, a nie płatna promocja.

[Opis pytań i progów wieku](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions).

**Export Compliance:** pytanie nie powinno się pojawić, bo aplikacja deklaruje to w pliku `Info.plist` (`ITSAppUsesNonExemptEncryption = NO`; używa tylko zwykłego HTTPS systemu).

**Content Rights** (czy aplikacja pokazuje treści innych firm): to oświadczenie składa właściciel konta. Fakty: aplikacja pokazuje nazwę produktu, cenę i daty z publicznych gazetek oraz link do gazetki; nie pokazuje stron gazetek, zdjęć ani logo sieci. Przepisy, ikony i opisy są własne. Odpowiednia zasada: punkt 5.2 [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/).

**DSA: czy jesteś przedsiębiorcą (trader)?** Oceniasz to samodzielnie. Apple podaje, że hobbysta, który nie zamierza zarabiać na aplikacji, może nie być przedsiębiorcą; znaczenie mają przychody, reklama produktów, VAT i działalność gospodarcza. Przedsiębiorcy Apple pokazuje w sklepie adres, telefon i e-mail. [Kryteria](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements).

**App Accessibility** (ułatwienia dostępu): dobrowolne, a [opublikować to można dopiero przy wydanej aplikacji](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/manage-accessibility-nutrition-labels) (menu aplikacji → *App Accessibility*). Zaznacza się tylko to, z czym [da się zrobić wszystko, co w aplikacji najważniejsze](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/overview-of-accessibility-nutrition-labels).

| Funkcja | Odpowiedź | Dlaczego |
|---|---|---|
| Dark Interface | tak | ciemny motyw włącza się razem z telefonem |
| Sufficient Contrast | tak | [wymóg](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/sufficient-contrast-evaluation-criteria) 4,5 spełnia każdy zwykły tekst we wszystkich widokach i obu motywach (duże napisy i ikony co najmniej 3) |
| Reduced Motion | tak | animacje znikają, gdy telefon ma ograniczony ruch |
| Larger Text | dopiero po próbie na iPhonie | tekst rośnie z czcionką telefonu do 200%, czyli tyle, ile [wymaga Apple](https://developer.apple.com/help/app-store-connect/manage-app-accessibility/larger-text-evaluation-criteria), ale w symulatorze sprawdzone jest 135% |
| VoiceOver, Voice Control | dopiero po próbie na iPhonie | przyciski mają opisy, nikt nie przeszedł jednak całej aplikacji z czytnikiem |
| Differentiate Without Color Alone | nie | zaznaczone posiłki, sprzęt i sklepy odróżnia tylko kolor tła |
| Captions, Audio Descriptions | nie dotyczy | nie ma filmów ani dźwięku |

## Google Play Console

Przy tworzeniu: język polski (pl-PL), typ *Aplikacja*, *Bezpłatna* (bezpłatnej nie da się potem zmienić na płatną).

**Zawartość aplikacji (App content):**

| Formularz | Odpowiedź | Dlaczego |
|---|---|---|
| Polityka prywatności | `https://sankii444.github.io/obiad-z-promki/prywatnosc.html` | link jest też w aplikacji, w zakładce Info |
| Dostęp do aplikacji | wszystko dostępne bez logowania | |
| Reklamy | nie zawiera reklam | |
| Ocena treści | kategoria „Wszystkie inne typy aplikacji”, na wszystkie pytania „Nie” | brak przemocy, hazardu, alkoholu, treści użytkowników, lokalizacji i zakupów |
| Grupa docelowa | 18 lat i więcej | aplikacja dla studentów i dorosłych; młodsze grupy oznaczają dodatkowe [zasady dla dzieci](https://support.google.com/googleplay/android-developer/answer/9867159) |
| Bezpieczeństwo danych | nie zbiera i nie udostępnia danych; nie ma kont | jak w App Privacy; adresu IP do niczego nie używamy |
| Identyfikator wyświetlania reklam | nie | w paczce nie ma uprawnienia `AD_ID` |
| Aplikacje rządowe, finansowe, wiadomości | nie | |
| **Aplikacje zdrowotne** | zaznacz **Nutrition and Weight Management** (odżywianie i kontrola wagi) | Google wymienia tam wprost [planowanie posiłków](https://support.google.com/googleplay/android-developer/answer/14738291) |

Z ostatniej odpowiedzi wynika obowiązek: opis musi mówić, że aplikacja nie jest wyrobem medycznym ([zasady](https://support.google.com/googleplay/android-developer/answer/16679511)). To zdanie jest już w opisie.

**Ustawienia sklepu:** kategoria *Jedzenie i napoje*; e-mail kontaktowy jest obowiązkowy i publiczny; kraje: Polska.

**Uprawnienia w paczce:** internet, wibracje, powiadomienia, uruchomienie po restarcie i podtrzymanie na chwilę (dwa ostatnie: żeby przypomnienia przetrwały restart telefonu). Żadne nie wymaga osobnego uzasadnienia.

**Wniosek o dostęp do wersji produkcyjnej** (po teście zamkniętym: [co najmniej 12 osób przez 14 dni bez przerwy](https://support.google.com/googleplay/android-developer/answer/14151465)). Google pyta o przebieg testu, o aplikację i o gotowość do premiery. Zapisuj w trakcie:
- skąd są testerzy i czy przypominają przyszłych użytkowników (studenci, osoby, które same gotują),
- z czego korzystali: plan, lista zakupów, ustawienia, przypomnienia,
- co zgłosili i co się przez to zmieniło (data, wersja),
- dlaczego aplikacja jest już gotowa.

## Grafiki

Powstają z prawdziwych zrzutów: `node skrypty/grafiki.mjs --pobierz`.

| Gdzie | Pliki | Wymagania |
|---|---|---|
| App Store, iPhone 6,9" | `sklep/app-store/1-…7-*.png`, 1320×2868 | [1–10 obrazów bez przezroczystości](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications); mniejsze iPhone'y biorą ten sam zestaw |
| Google Play, telefon | `sklep/google-play/1-…7-*.png`, 1080×1920 | [2–8 obrazów](https://support.google.com/googleplay/android-developer/answer/9866151) |
| Google Play, grafika główna | `sklep/google-play/grafika-glowna.png`, 1024×500 | |
| Google Play, ikona | `sklep/google-play/ikona-512.png`, 512×512 | ikona iPhone'a jest w paczce |
