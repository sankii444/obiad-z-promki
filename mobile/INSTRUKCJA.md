# Jak wydać aplikację w App Store i Google Play

Aplikacja, testy, teksty i grafiki są gotowe. Zostały kroki, które musi zrobić właściciel kont: założenie kont, opłaty, zgody i wklejenie kluczy. Mac nie jest potrzebny: obie wersje buduje GitHub.

**Kolejność, która oszczędza czas:** najpierw Google Play, bo test zamknięty trwa co najmniej 14 dni. Apple można załatwiać równolegle.

## 0. Decyzje na początek

- [ ] **E-mail do kontaktu.** Oba sklepy pokazują go publicznie. Najlepiej założyć osobny adres tylko do aplikacji i wpisać go na stronie [pomoc.html](../app/pomoc.html) oraz w polityce prywatności. Dziś jest tam tylko formularz GitHuba, który wymaga konta, a Apple oczekuje łatwego kontaktu (punkt 1.5 zasad).
- [ ] **Czy jesteś przedsiębiorcą** w rozumieniu przepisów UE (pytają oba sklepy). Kryteria: [FORMULARZE.md](sklep/FORMULARZE.md).
- [ ] **Identyfikator** `pl.obiadzpromki.app`. Po pierwszej wysyłce nie da się go zmienić. Jeśli ma być inny, to teraz.

## 1. Google Play

1. **Konto:** [play.google.com/console/signup](https://play.google.com/console/signup), typ osobisty. [Jednorazowo 25 USD](https://support.google.com/googleplay/android-developer/answer/6112435), potem weryfikacja tożsamości. [Google pokaże w sklepie](https://support.google.com/googleplay/android-developer/answer/13628312) imię i nazwisko, kraj i e-mail programisty.
2. **Klucz wysyłki** (raz, na tym komputerze, w folderze projektu):
   ```powershell
   node mobile/skrypty/klucz_android.mjs
   ```
   Powstaje folder `ObiadZPromki-klucz` w Twoim folderze użytkownika. Skopiuj go też w bezpieczne miejsce i nikomu nie wysyłaj.
3. **Sekrety w GitHubie:** [Settings → Secrets and variables → Actions → New repository secret](https://github.com/sankii444/obiad-z-promki/settings/secrets/actions/new)
   | Nazwa | Zawartość |
   |---|---|
   | `ANDROID_KLUCZ` | cała treść pliku `ANDROID_KLUCZ.txt` |
   | `ANDROID_HASLO` | cała treść pliku `ANDROID_HASLO.txt` |
4. **Plik do sklepu:** [Actions → Wydanie do sklepów](https://github.com/sankii444/obiad-z-promki/actions/workflows/wydanie.yml) → *Run workflow* → zaznacz „Google Play”. Po kilku minutach na dole strony przebiegu jest plik `google-play` do pobrania, a w nim `.aab`.
5. **Aplikacja w Play Console:** *Utwórz aplikację*, potem formularze i strona w sklepie. Wszystkie odpowiedzi: [FORMULARZE.md](sklep/FORMULARZE.md), teksty: [TEKSTY.md](sklep/TEKSTY.md), grafiki: `sklep/google-play/`.
6. **Test wewnętrzny** (na rozgrzewkę): wgraj `.aab`, dodaj siebie jako testera, zainstaluj z linku. Przy pierwszym wgraniu zgódź się na *Play App Signing*.
7. **Test zamknięty:** [co najmniej 12 osób zapisanych przez 14 dni bez przerwy](https://support.google.com/googleplay/android-developer/answer/14151465). Zaproś 15–20, bo ktoś zawsze odpadnie. Gotowa wiadomość do testerów jest w [TEKSTY.md](sklep/TEKSTY.md). Zapisuj uwagi, Google o nie zapyta.
8. **Wniosek o dostęp do wersji produkcyjnej** w panelu aplikacji, a po zgodzie wydanie produkcyjne dla Polski.

## 2. App Store

1. **Konto:** [developer.apple.com/programs/enroll](https://developer.apple.com/programs/enroll/), jako osoba prywatna, [99 USD rocznie](https://developer.apple.com/support/enrollment/). Potrzebny jest Apple Account z dwuskładnikowym logowaniem; najprościej zapisać się z iPhone'a w aplikacji *Apple Developer*. W sklepie widać imię i nazwisko.
2. **Umowy:** w [App Store Connect](https://appstoreconnect.apple.com) zaakceptuj umowę (Business / Agreements) i uzupełnij status DSA.
3. **Identyfikator:** [Certificates, Identifiers & Profiles → Identifiers → +](https://developer.apple.com/account/resources/identifiers/list) → App IDs → App → Bundle ID *Explicit*: `pl.obiadzpromki.app`. Żadnych dodatkowych uprawnień.
4. **Aplikacja:** App Store Connect → *Apps* → **+** → *New App*: iOS, nazwa `Obiad z Promki`, język polski, Bundle ID z listy, SKU `obiad-z-promki`.
5. **Klucz do wysyłki:** App Store Connect → *Users and Access* → *Integrations* → *App Store Connect API* → **+**, rola *App Manager* (jeśli podpis się nie uda, utwórz nowy klucz z rolą *Admin*). Plik `.p8` można pobrać tylko raz.
6. **Sekrety w GitHubie** (tam gdzie wyżej):
   | Nazwa | Zawartość |
   |---|---|
   | `APPLE_KLUCZ_P8` | cała treść pliku `.p8`, razem z wierszami BEGIN i END |
   | `APPLE_KLUCZ_ID` | Key ID z listy kluczy |
   | `APPLE_ISSUER_ID` | Issuer ID znad listy kluczy |
   | `APPLE_ZESPOL` | Team ID z [Membership details](https://developer.apple.com/account#MembershipDetailsCard) |
7. **Wysyłka:** [Actions → Wydanie do sklepów](https://github.com/sankii444/obiad-z-promki/actions/workflows/wydanie.yml) → *Run workflow* → zaznacz „App Store”, odznacz „Google Play”. Po kilku–kilkunastu minutach wydanie pojawi się w zakładce *TestFlight*.
8. **Próba na iPhonie:** TestFlight → *Internal Testing* → dodaj siebie, zainstaluj aplikację *TestFlight* i sprawdź aplikację na telefonie.
9. **Strona w sklepie:** teksty i uwagi dla recenzenta z [TEKSTY.md](sklep/TEKSTY.md), odpowiedzi z [FORMULARZE.md](sklep/FORMULARZE.md), zrzuty z `sklep/app-store/`.
10. Wybierz wydanie, *Add for Review* → *Submit*.

> **Uczciwie:** podpisu i wysyłki na iPhone'a nie dało się sprawdzić bez konta Apple. Budowanie, archiwum i działanie w symulatorze są sprawdzone. Jeśli krok „Podpis i wysyłka” pokaże błąd, skopiuj go do Claude'a.

## 3. Gdy recenzent ma pytania

| Pytanie | Odpowiedź |
|---|---|
| Skąd są dane o promocjach? (Apple 5.2) | Z publicznych gazetek. Aplikacja pokazuje fakty: produkt, cenę, daty i link do gazetki. Nie pokazuje stron gazetek, zdjęć ani logo sieci. |
| Co aplikacja daje ponad stronę? (Apple 4.2) | Plan liczy się w telefonie, działa bez internetu, ma przypomnienia, skróty z ikony, udostępnianie i wibracje. Lista jest w uwagach dla recenzenta. |
| Jak się skontaktować? (Apple 1.5) | Adres e-mail na stronie pomocy (punkt 0). |
| Za mało aktywnych testerów (Google) | Test trwa dalej; poproś testerów o ponowne uruchomienie aplikacji i krótką opinię. |

## 4. Kolejne wersje

- **Promocje i przepisy** aktualizują się same ze strony, bez nowej wersji w sklepie. Aplikacje w telefonach czytają te same pliki `app/data/*.json` co strona, więc:
  - w `offers.json` można tylko dodawać pola; znaczenia istniejących nie wolno zmieniać, bo starsze wersje ich używają,
  - zmiana formatu `recipes.json` lub `ingredients.json` wymaga podniesienia `version` w pliku (i stałej w `app.js`): starsze wersje zostaną wtedy przy przepisach z paczki, a promocje nadal będą miały świeże.
- **Zmiany w programie** (pliki `app/*.js`, `*.css`, `index.html` albo `mobile/`): podnieś `version` w [package.json](package.json), poczekaj na zielony przebieg *Aplikacje - test*, uruchom „Wydanie do sklepów” i wyślij nowe wydanie w obu sklepach.
- **Zrzuty i grafiki** po większej zmianie wyglądu: `node skrypty/grafiki.mjs --pobierz`.
- **Raz w roku:** opłata Apple i podniesienie wersji systemów (oba sklepy wymagają świeżych narzędzi; podnosi się wersje w `package.json`, `android/variables.gradle` i nazwę maszyny `xcode-…` w `.github/workflows/`).
