"""Normalizacja tekstu z gazetek i dopasowanie nazw produktów do składników."""
from __future__ import annotations

import re
import unicodedata

_PL = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ", "acelnoszzACELNOSZZ")


def norm(s: str | None) -> str:
    """Małe litery, bez polskich znaków i akcentów, same litery/cyfry/spacje."""
    s = (s or "").translate(_PL).lower()
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r"[^a-z0-9%,.]+", " ", s)
    s = re.sub(r"(?<![0-9])[,.]|[,.](?![0-9])", " ", s)  # kropki/przecinki tylko w liczbach
    return re.sub(r"\s+", " ", s).strip()


def compile_kw(kw: str) -> re.Pattern | None:
    """'filet* z piersi' -> regex dopasowujący całe słowa; * = dowolna końcówka."""
    parts = []
    for tok in kw.split():
        star = tok.endswith("*")
        base = norm(tok.rstrip("*"))
        if not base:
            continue
        parts.append(re.escape(base) + (r"[a-z0-9]*" if star else ""))
    if not parts:
        return None
    return re.compile(r"(?<![a-z0-9])" + r"\s+".join(parts) + r"(?![a-z0-9])")


def compile_not(kw: str) -> tuple[re.Pattern, list[re.Pattern]] | None:
    """Wykluczenie z `not`: 'wieprzow* !wedz* !parzon*' wyklucza nazwę ze słowem „wieprzowy”, chyba że jest w niej
    też „wędzony” albo „parzony” (słowa z „!” to wyjątki: „Boczek wieprzowy” to surowy boczek, „Boczek wieprzowy
    wędzony” to boczek wędzony)."""
    toks = kw.split()
    rx = compile_kw(" ".join(t for t in toks if not t.startswith("!")))
    unless = [u for u in (compile_kw(t[1:]) for t in toks if t.startswith("!")) if u]
    return (rx, unless) if rx else None


# Gotowe dania i przekąski: to nie są składniki do gotowania, nawet jeśli w nazwie jest "ziemniak" czy "szynka".
# „Bagietki Tomcio Paluch” i „Bułka Tomcio Paluch” to kanapki z nadzieniem.
READY_MEALS = [
    "po zboju", "zupa", "zupy", "krem z", "salatka", "kanapka", "kanapki", "hot dog", "hotdog", "burger*",
    "zapiekanka", "pizza", "lunchbox", "danie", "dania", "obiad", "wrap z", "kebab*", "tomcio paluch",
    "karma", "dla psa", "dla kota", "przysmak*",
]


# Skład, który zdradza nazwa produktu, a nie ma go składnik z listy: „Makaron 4-jajeczny” to zwykły makaron, ale nie
# dla kogoś, kto w „Nie jem” zaznaczył jajka. Klucze to grupy „Nie jem” (contains w ingredients.json). Aplikacja pomija
# takie oferty przy liczeniu (pole contains oferty, app.js offersNow).
NAME_REVEALS = {
    "jajka": ["jajeczn*", "z jajk*"],
    "grzyby": ["grzyb*", "pieczark*", "borowik*", "z kurkami", "trufl*"],
    "nabial": ["serow*", "z serem", "zoltym serem", "smietan*", "mleczn*", "maslan*", "jogurt*", "twarog*", "mozzarell*"],
    "orzechy": ["orzech*", "orzeszk*", "migdal*", "pistacj*"],
    "soja": ["sojow*", "z soja"],
    "gluten": ["pszenn*", "orkisz*", "zytni*"],
    "ryby": ["losos*", "tunczyk*", "makrel*", "dorsz*", "sledz*"],
    "owoce_morza": ["krewet*", "kalmar*", "malz*", "owocami morza", "surimi"],
    "wieprzowina": ["wieprzow*", "szynk*", "boczk*", "boczek"],
}


# Produkty, które nie są jedzeniem - dla źródeł z gotowymi ofertami (Netto), gdzie nie ocenia tego model.
NON_FOOD = [
    "mydl*", "szampon*", "odzywk* do wlosow", "zel* pod prysznic", "dezodorant*", "antyperspirant*", "pasta do zebow",
    "szczoteczk*", "plyn* do", "proszek do prania", "proszek do bial*", "proszek do kolor*", "kapsulk* do", "kapsulk* witamin*", "tabletk*", "suplement* diety", "zestaw prezentow*", "floslek", "papier toaletowy",
    "recznik*", "chusteczk*", "pieluch*", "podpask*", "wkladk*", "worki na smieci", "folia", "odswiezacz*",
    "swiec*", "swieczk*", "znicz*", "bateri*", "zarowk*", "karma", "zwirek", "dla ps*", "dla kot*", "zabawk*",
    "skarpet*", "rajstop*", "kosmetyczk*", "balsam do", "perfum*", "woda toaletowa", "lakier*",
    "farba do", "zmywak*", "gabk*", "sciereczk*", "kubek", "talerz*", "garnek", "serwetk*", "kokard*",
    "plyn* uniwersal*", "plyn* myjac*", "odplamiacz*", "wybielacz*", "nawilzacz*", "ozdob* choinkow*", "bombk* choinkow*",
    "pomadk*", "blyszczyk*", "krem* do rak", "krem* do twarzy", "do wlosow", "pielegnac*", "kosmety*", "do golenia",
    "maszynk*", "poinsecj*", "storczyk*", "lampk*", "nivea", "old spice", "dove", "head shoulders", "gillette",
    "palmolive", "colgate", "foxy", "bobini", "skrzypovita", "ziaja", "garnier", "rexona", "fanabe", "sentio", "bi es",
    "bebiko", "bebilon", "barber*", "pierogownic*", "papier do pieczenia", "rekaw* do pieczenia",
]


def looks_non_food(name: str | None) -> bool:
    text = norm(name)
    return any(rx.search(text) for rx in _NON_FOOD)


# Po tych przyimkach w nazwie zwykle stoi nadzienie, smak albo przeznaczenie, a nie sam produkt:
# "Uszka z kapustą", "Filety śledziowe z cebulą", "Sos do spaghetti", "Chipsy o smaku papryki".
PREPOSITIONS = {"z", "ze", "w", "we", "na", "do", "o"}
# Wyjątek: tuż przed przyimkiem jest kawałek mięsa lub ryby ("Filet z łososia", "Kostka z fileta mintaja") -
# wtedy produktem są jedno-dwa słowa po przyimku.
CUT_WORD = re.compile(r"(filet|filec|piers|udk|udziec|udzc|podudz|cwiart|poledwic|kostk|dzwon|kawal|porcj|medalion|stek|plat)")


def head_end(text: str) -> int:
    """Pozycja w znormalizowanej nazwie, od której zaczyna się dodatek lub nadzienie (len(text), gdy go nie ma)."""
    words = [(m.start(), m.group()) for m in re.finditer(r"\S+", text)]
    end = len(text)
    for i, (pos, word) in enumerate(words):
        if i == 0 or word not in PREPOSITIONS:
            continue
        if CUT_WORD.match(words[i - 1][1]):
            if i + 3 < len(words):
                end = min(end, words[i + 3][0])
        else:
            return min(end, pos)
    return end


_NON_FOOD = [rx for rx in map(compile_kw, NON_FOOD) if rx]


# Alkohol, także piwo 0%: takich ofert aplikacja nie pokazuje wcale. Promocję napojów alkoholowych ogranicza w Polsce
# ustawa o wychowaniu w trzeźwości (art. 13¹), a w formularzach App Store i Google Play deklarujemy, że alkoholu nie ma.
ALCOHOL = [
    "piwo", "piwa", "piw", "napoj* piwn*", "radler*", "wino", "wina", "prosecco", "szampan", "cydr*", "sangria", "grzaniec",
    "wodka", "wodki", "whisky", "whiskey", "bourbon", "likier", "likiery", "nalewka", "nalewki", "gin", "rum", "brandy",
    "koniak", "tequila", "aperol", "martini", "campari", "wermut", "vermouth", "miod pitny", "miody pitne", "alkohol*",
    "soplica", "zoladkowa", "jack daniel*", "ballantine*", "jagermeister", "somersby", "desperados", "heineken",
]
# „Czekoladki Jamaica Rum”, „Herbatka grzaniec malinowy” to nie alkohol, tylko smak.
ONLY_FLAVOUR = [
    "czekolad*", "cukier*", "pralin*", "ciast*", "lody", "herbat*", "kawa", "przypraw*", "ocet", "syrop*", "aromat*",
    "sos", "ser", "szynk*", "kielbas*",
]
_ALCOHOL = [rx for rx in map(compile_kw, ALCOHOL) if rx]
_ONLY_FLAVOUR = [rx for rx in map(compile_kw, ONLY_FLAVOUR) if rx]


def is_alcohol(name: str | None) -> bool:
    """Czy produkt jest alkoholem. Liczy się produkt, nie dodatek (head_end): „Szynka w winie” zostaje."""
    text = norm(name)
    head = text[:head_end(text)]
    return any(rx.search(head) for rx in _ALCOHOL) and not any(rx.search(head) for rx in _ONLY_FLAVOUR)


class IngredientMatcher:
    """Przypisuje produktowi z gazetki id składnika z app/data/ingredients.json."""

    def __init__(self, ingredients: list[dict]):
        self.items = []
        for it in ingredients:
            kws = [(compile_kw(k), len(norm(k.replace("*", "")))) for k in it.get("kw", [])]
            nots = [compile_not(k) for k in it.get("not", [])]
            # nazwy, które dla tego składnika są produktem, choć wyglądają jak gotowe danie (READY_MEALS):
            # „Zupy błyskawiczne Vifon” to makaron instant
            oks = [compile_kw(k) for k in it.get("ready_ok", [])]
            self.items.append((it, [k for k in kws if k[0]], [n for n in nots if n], [o for o in oks if o]))
        self.stop = [rx for rx in map(compile_kw, READY_MEALS) if rx]

    def match(self, name: str) -> tuple[str | None, int]:
        """Zwraca (id, siła dopasowania).

        Wygrywa słowo kluczowe najbliżej początku nazwy (w polskich nazwach produkt jest na początku:
        "Pierogi ... z ziemniakami" to pierogi), a przy remisie dłuższe ("kapusta kiszona" > "kapusta").
        Słowa z nadzienia lub smaku (head_end) się nie liczą: "Uszka z kapustą" to nie kapusta.
        """
        text = norm(name)
        ready = any(rx.search(text) for rx in self.stop)
        end = head_end(text)
        best, best_key = None, None
        for it, kws, nots, oks in self.items:
            if ready and not any(o.search(text) for o in oks):
                continue
            hits = [(m.start(), -ln) for rx, ln in kws for m in [rx.search(text)] if m and m.start() < end]
            if not hits or any(rx.search(text) and not any(u.search(text) for u in unless) for rx, unless in nots):
                continue
            key = min(hits)
            if best_key is None or key < best_key:
                best, best_key = it["id"], key
        return best, (-best_key[1] if best_key else 0)

    def mentions_any(self, text: str) -> bool:
        """Czy tekst strony w ogóle wspomina któryś składnik (filtr stron przed modelem)."""
        t = norm(text)
        return any(rx.search(t) for _, kws, *_ in self.items for rx, _ in kws)
