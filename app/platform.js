// Co różni stronę od aplikacji ze sklepu. Ten plik jest dla strony (PWA). W aplikacji na iPhone'a i Androida skrypt
// mobile/skrypty/zbuduj_www.mjs wkłada w jego miejsce mobile/src/platform.js: te same funkcje, tylko natywnie.
export const API = 13;
export const NATIVE = false;

/** Adres aplikacji do linków z przepisami (#p/<id>). */
export const shareBase = () => `${location.origin}${location.pathname}`;
/** Adres strony obok aplikacji, np. prywatnosc.html. */
export const page = (name) => name;
export const versionText = () => "";

/** Dane: [przepisy, składniki, oferty]. Zawsze najpierw sieć; bez internetu kopię podaje service worker (sw.js). */
export function loadFiles() {
  const get = (u) => fetch(u, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(u); return r.json(); });
  return Promise.all([
    get("data/recipes.json"), get("data/ingredients.json"),
    get("data/offers.json").catch(() => ({ offers: [], stores: {}, generated_at: null })),
  ]);
}

/** Systemowe okno „Udostępnij”; false = przeglądarka go nie ma albo odmówiła, jak bywa w tych wbudowanych w inne
    aplikacje (wtedy app.js kopiuje tekst). Zamknięcie okna bez wysłania (AbortError) to nie błąd. */
export async function share(data) {
  if (!navigator.share) return false;
  return navigator.share(data).then(() => true, (e) => e?.name === "AbortError");
}

// Tylko w aplikacji ze sklepu: kopia ustawień w pamięci telefonu, wibracja, przypomnienia o planie, wiersz w ustawieniach,
// przycisk „Wstecz” i skróty z ikony.
export const saved = () => {};
export const tap = () => {};
export const planChanged = () => {};
export const settings = () => {};
export const start = () => {};
