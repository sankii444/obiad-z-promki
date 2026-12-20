// Obiad z Promki — interfejs. Plan posiłków na 1–7 dni (planner.js), przepisy z rankingiem na wybrany dzień
// i promocje z gazetek (engine.js), źródła w zakładce Info. Bez obrazków: nazwy dań, a opis po rozwinięciu.
//
// engine.js i planner.js importujemy jako przestrzenie nazw i najpierw sprawdzamy wersję (API). Przy wolnej sieci
// service worker może podać część plików z pamięci (np. stary engine.js do nowego app.js): wtedy czyścimy pamięć
// i wczytujemy stronę jeszcze raz, zamiast zatrzymać aplikację na brakującej funkcji.
import * as E from "./engine.js";
import * as P from "./planner.js";
import * as OS from "./platform.js"; // strona albo aplikacja ze sklepu (mobile/src/platform.js)

const API = 14;
const RECIPES_VERSION = 4;
const INGREDIENTS_VERSION = 3; // 2: grupy „Nie jem” (contains); 3: kalorie i białko, ilość „w domu”, szafka (pantry_nutrition)

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
/** Podpina zdarzenie, jeśli element jest na stronie. */
const on = (sel, ev, fn) => $(sel)?.addEventListener(ev, fn);
const show = (sel, visible) => { const el = $(sel); if (el) el.hidden = !visible; };
/** Polska odmiana: plural(1, "przepis", "przepisy", "przepisów") → "1 przepis"; 3 i 22 → „przepisy”; 5, 12–14, 112 → „przepisów”. */
function plural(n, one, few, many) {
  const a = Math.abs(n);
  const word = a === 1 ? one : a % 10 >= 2 && a % 10 <= 4 && (a % 100 < 12 || a % 100 > 14) ? few : many;
  return `${n} ${word}`;
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/g, "l");
const WD = ["ndz", "pon", "wt", "śr", "czw", "pt", "sob"];
const WDL = ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"];
const ddmm = (iso) => `${+iso.slice(8, 10)}.${iso.slice(5, 7)}`;
const wday = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();
const porcje = (n) => plural(n, "porcja", "porcje", "porcji");
const oferty = (n) => plural(n, "oferta", "oferty", "ofert");
const przepisy = (n) => plural(n, "przepis", "przepisy", "przepisów");
const promocje = (n) => plural(n, "promocja", "promocje", "promocji");
const skladniki = (n) => plural(n, "składnik", "składniki", "składników");
const posilki = (n) => plural(n, "posiłek", "posiłki", "posiłków");
const dni = (n) => plural(n, "dzień", "dni", "dni");
const wyjscia = (n) => plural(n, "wyjście", "wyjścia", "wyjść");
/** Krótka nazwa składnika: „Filet z piersi kurczaka lub indyka” → „Filet z piersi kurczaka”. */
const shortName = (ing) => ing.name.split(" (")[0].split(" lub ")[0].split(" / ")[0];
const todayIso = () => E.isoDate(new Date());
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
/** „dziś”, „jutro”, „pt 18.12”. */
function dayShort(iso) {
  const t = todayIso();
  return iso === t ? "dziś" : iso === E.addDays(t, 1) ? "jutro" : `${WD[wday(iso)]} ${ddmm(iso)}`;
}
/** „Dziś · wtorek 15.12”, „Czwartek 17.12”. */
function dayTitle(iso) {
  const t = todayIso();
  const rel = iso === t ? "Dziś" : iso === E.addDays(t, 1) ? "Jutro" : iso === E.addDays(t, -1) ? "Wczoraj" : "";
  const name = WDL[wday(iso)];
  return rel ? `${rel} · ${name} ${ddmm(iso)}` : `${name[0].toUpperCase()}${name.slice(1)} ${ddmm(iso)}`;
}
/** "tylko 9.12" / "tylko 2.12, 9.12" / "7.12–13.12" albo w wersji krótkiej "do 13.12". */
const validText = (o, short = false) =>
  o.days?.length ? `tylko ${o.days.map(ddmm).join(", ")}`
    : o.valid_from === o.valid_to ? `tylko ${ddmm(o.valid_from)}`
      : short ? `do ${ddmm(o.valid_to)}` : `${ddmm(o.valid_from)}–${ddmm(o.valid_to)}`;

const MEALS = ["sniadanie", "obiad", "kolacja"];
const MEAL_NAME = { sniadanie: "śniadanie", obiad: "obiad", kolacja: "kolacja" };
const MEAL_LABEL = { sniadanie: "Śniadanie", obiad: "Obiad", kolacja: "Kolacja" };
const TABS = { plan: "plan", przepisy: "recipes", promocje: "deals", info: "info" }; // nazwy w linkach i skrótach z ikony
const MEAL_GEN_PL = { sniadanie: "śniadań", obiad: "obiadów", kolacja: "kolacji" };
const EQUIP = ["kuchenka", "piekarnik", "mikrofalowka", "airfryer"];
const EQUIP_NAME = { kuchenka: "kuchenka", piekarnik: "piekarnik", mikrofalowka: "mikrofalówka", airfryer: "airfryer" };
const EQUIP_GEN = { kuchenka: "kuchenki", piekarnik: "piekarnika", mikrofalowka: "mikrofalówki", airfryer: "airfryera" };
const DIET = { mieso: "mięsne", wege: "wege", ryba: "ryba", morze: "owoce morza" };
const DIET_FILTER = { wege: "wege", mieso: "mięsne", morze: "owoce morza" };
// dania z trendów w mediach społecznościowych (recipes.json: trend = { src, year, what })
const TREND_FROM = { TikTok: "z TikToka", Instagram: "z Instagrama", "TikTok i Instagram": "z TikToka i Instagrama" };
const trendTag = () => `<b class="tr">${icon("trend")}trend</b>`;
const favTag = () => `<b class="fv" title="W ulubionych">${icon("heart")}<span class="sr">w ulubionych</span></b>`;
const slotShort = (key) => { const [d, m] = key.split("|"); return `${WD[wday(d)]} ${MEAL_NAME[m]}`; };

// Ikony interfejsu: obrys w kolorze tekstu.
const ICONS = {
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  people: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c.7-3 2.9-4.5 5.5-4.5s4.8 1.5 5.5 4.5M15.5 5.8a3 3 0 0 1 0 5.4M17 14.7c1.8.5 3 1.9 3.5 4.3"/>',
  tag: '<path d="M3.5 12.6V4.5a1 1 0 0 1 1-1h8.1l7.9 7.9a1.4 1.4 0 0 1 0 2l-7.1 7.1a1.4 1.4 0 0 1-2 0z"/><circle cx="8.2" cy="8.2" r="1.3"/>',
  shuffle: '<path d="M16 4h4v4M4 20 20 4M20 16v4h-4M14.5 14.5 20 20M4 4l5 5"/>',
  list: '<path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
  share: '<path d="M12 3.5v11M7.5 8 12 3.5 16.5 8M5 12.5v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  basket: '<path d="M4 10h16l-1.5 8.3a2 2 0 0 1-2 1.7h-9a2 2 0 0 1-2-1.7z"/><path d="M8.5 10 12 4.5l3.5 5.5"/>',
  leaflet: '<path d="M5 4.5h11v14a2 2 0 0 0 2 2H7a2 2 0 0 1-2-2z"/><path d="M16 8.5h3v10a2 2 0 0 1-2 2M8.5 9h4M8.5 12.5h4M8.5 16h2.5"/>',
  key: '<circle cx="8" cy="15" r="3.8"/><path d="M10.8 12.2 19.5 3.5M16.5 6.5 19 9M14 9l2 2"/>',
  bulb: '<path d="M9.5 17.5h5M10.5 20.5h3M12 3.5a5.8 5.8 0 0 0-3.4 10.5c.6.5.9 1.1.9 1.9v.1h5v-.1c0-.8.3-1.4.9-1.9A5.8 5.8 0 0 0 12 3.5z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  level: '<path d="M5.5 19.5v-5M12 19.5v-9M18.5 19.5v-14"/>',
  bowl: '<path d="M3.5 11h17A8.5 7.5 0 0 1 3.5 11z"/><path d="M9.5 20.5h5M9 7.5c0-1.3 1.2-1.7 1.2-3M13.6 7.5c0-1.3 1.2-1.7 1.2-3"/>',
  download: '<path d="M12 3.5v11M7.5 10 12 14.5 16.5 10M5 17.5v1a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-1"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/>',
  chevron: '<path d="M6.5 9.5 12 15l5.5-5.5"/>',
  trend: '<path d="M3.5 16.5 9 11l4 4 7.5-7.5"/><path d="M15 7.5h5v5"/>',
  sliders: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  box: '<path d="M4 8.5 12 4.5l8 4v7l-8 4-8-4z"/><path d="M4 8.5l8 4 8-4M12 12.5v7"/>',
  pot: '<path d="M4.5 10.5h15v5a4 4 0 0 1-4 4h-7a4 4 0 0 1-4-4z"/><path d="M2.5 10.5h19M9 7.5c0-1 .8-1.5.8-2.5M14.2 7.5c0-1 .8-1.5.8-2.5"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',
  heart: '<path d="M12 20.2 4.6 12.9a4.6 4.6 0 0 1 6.5-6.5l.9.9.9-.9a4.6 4.6 0 0 1 6.5 6.5z"/>',
  home: '<path d="M4 11.5 12 4.5l8 7"/><path d="M6 10v9.5h12V10M10 19.5v-5h4v5"/>',
  flame: '<path d="M12 20.5c-3.5 0-6-2.4-6-5.7 0-3.5 2.6-5.1 3.4-8.3 2.6 1.4 3.2 3.6 3.1 5.3 1-.6 1.6-1.6 1.8-2.8 1.8 1.4 3.7 3.6 3.7 6 0 3.1-2.5 5.5-6 5.5z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
};
const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

// ------------------------------------------------------------------ ustawienia
const PREF_KEY = "ozp-prefs-v1";
const PLAN_KEY = "ozp-plan-v1";
const FAV_KEY = "ozp-fav-v1"; // ulubione przepisy: lista id
// Sklepy z pierwszej wersji aplikacji: kto zapisał filtry wcześniej, dostaje później dodane sieci od razu zaznaczone.
const FIRST_STORES = ["biedronka", "lidl", "kaufland", "stokrotka", "auchan", "zabka"];
const MAX_SERVINGS = 8;
const DEFAULTS = {
  stores: Object.keys(E.STORES), meals: [...MEALS], days: 3, from: 0, maxTime: 60, diet: "",
  equip: ["kuchenka", "piekarnik", "mikrofalowka"], servings: 2, withApps: true,
};

function loadJSON(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function saveJSON(key, v) {
  const json = JSON.stringify(v);
  try { localStorage.setItem(key, json); } catch { /* tryb prywatny */ }
  OS.saved(key, json);
}

/** Zapisane filtry z poprawkami: nowe sieci zaznaczone, dawna dieta „Ryby” = „Mięsne”, złe wartości = domyślne. */
function readPrefs() {
  const p = loadJSON(PREF_KEY) || {};
  const out = { ...DEFAULTS, meals: [...DEFAULTS.meals], equip: [...DEFAULTS.equip] };
  if (Array.isArray(p.stores)) {
    const known = Array.isArray(p.known) ? p.known : FIRST_STORES;
    const added = Object.keys(E.STORES).filter((s) => !known.includes(s) && !p.stores.includes(s));
    out.stores = [...p.stores, ...added].filter((s) => E.STORES[s]);
    if (!out.stores.length) out.stores = [...DEFAULTS.stores];
  }
  if (Array.isArray(p.meals)) { const m = MEALS.filter((x) => p.meals.includes(x)); if (m.length) out.meals = m; }
  if (Number.isInteger(p.days)) out.days = Math.min(7, Math.max(1, p.days));
  if (p.from === 0 || p.from === 1) out.from = p.from;
  if ([20, 30, 45, 60].includes(p.maxTime)) out.maxTime = p.maxTime;
  out.diet = p.diet === "wege" || p.diet === "morze" ? p.diet : p.diet === "mieso" || p.diet === "ryba" ? "mieso" : "";
  if (Array.isArray(p.equip)) out.equip = EQUIP.filter((x) => p.equip.includes(x));
  if (Number.isInteger(p.servings)) out.servings = Math.min(MAX_SERVINGS, Math.max(1, p.servings));
  if (typeof p.withApps === "boolean") out.withApps = p.withApps;
  // „Nie jem” (grupy z ingredients.json i pojedyncze składniki) nie należy do DEFAULTS: „Przywróć domyślne”
  // go nie czyści — to ograniczenie, nie filtr (np. alergia); ma własny przycisk „Wyczyść”
  const strs = (a) => (Array.isArray(a) ? [...new Set(a.filter((x) => typeof x === "string"))] : []);
  out.noEat = strs(p.noEat);
  out.noEatIng = strs(p.noEatIng);
  out.home = strs(p.home); // „Mam w domu”: też poza DEFAULTS, z własnym „Wyczyść”
  return out;
}

function readFav() {
  const a = loadJSON(FAV_KEY);
  return new Set(Array.isArray(a) ? a.filter((x) => typeof x === "string") : []);
}

const state = {
  ...readPrefs(), tab: "plan", date: todayIso(), data: null, loadedAt: 0,
  result: null, resultKey: "", plan: null, planKey: "", ps: null, // ps = zapisany plan (localStorage)
  query: "", queryIng: null, showAll: false, focus: null, focusItem: null,
  quick: "", // Przepisy: "trend" = tylko dania z trendów (TikTok, Instagram), "fav" = ulubione, "protein" = dużo białka
  fav: readFav(), favExtra: new Map(), // ulubione; favExtra = ulubione spoza filtrów, wycenione osobno
  open: new Set(), done: new Map(), // rozwinięte wiersze i odhaczone kroki przepisów
};
let installEvt = null; // Android/Chrome: zdarzenie „można zainstalować”, przycisk w zakładce Info

function savePrefs() {
  const { stores, meals, days, from, maxTime, diet, equip, servings, withApps, noEat, noEatIng, home } = state;
  saveJSON(PREF_KEY, { stores, meals, days, from, maxTime, diet, equip, servings, withApps, noEat, noEatIng, home, known: Object.keys(E.STORES) });
}

// ------------------------------------------------------------------ kalorie i białko
/** Kalorie i białko na porcję (engine.js, nutrition): { kcal, protein } albo null. */
const nut = (r) => E.nutrition(r, state.data.ing, state.data.pantryNut);
const kcalText = (kcal) => `${Math.round(kcal / 10) * 10} kcal`;
const proteinText = (n) => `${Math.round(n.protein)} g białka`;

// ------------------------------------------------------------------ „Nie jem” i ulubione
let exMemo = { key: null, ex: null };
/** Wykluczenia z „Nie jem” (P.noEat): składniki i rzeczy z szafki; liczone raz na zmianę ustawień lub danych. */
function exclusion() {
  const key = JSON.stringify([state.noEat, state.noEatIng, state.loadedAt]);
  if (exMemo.key !== key) exMemo = { key, ex: P.noEat(state.data.ingredients, state.data.contains, state.noEat, state.noEatIng) };
  return exMemo.ex;
}
const noEatOn = () => state.noEat.length > 0 || state.noEatIng.length > 0;

/** Oferty do liczenia: bez produktów, których nazwa zdradza coś z „Nie jem” (contains oferty: makaron 4-jajeczny → jajka). */
let offersMemo = { key: null, offers: [] };
function offersNow() {
  const no = [...state.noEat, ...state.noEatIng];
  const key = JSON.stringify([no, state.loadedAt]);
  if (offersMemo.key !== key) offersMemo = { key, offers: state.data.offers.filter((o) => !o.contains?.some((g) => no.includes(g))) };
  return offersMemo.offers;
}
/** „bez glutenu, ryb i 2 składników”: grupy w dopełniaczu (gen w ingredients.json) i liczba pojedynczych składników. */
function noEatText() {
  const defs = state.data.contains;
  const parts = Object.keys(defs).filter((g) => state.noEat.includes(g)).map((g) => defs[g].gen || defs[g].name.toLowerCase());
  const n = state.noEatIng.filter((id) => state.data.ing[id]).length;
  if (n) parts.push(n === 1 ? "1 składnika" : `${n} składników`);
  if (!parts.length) return "";
  return `bez ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} i ${parts[parts.length - 1]}` : parts[0]}`;
}

function toggleFav(id) {
  const on = !state.fav.has(id);
  OS.tap();
  if (on) state.fav.add(id);
  else state.fav.delete(id);
  saveJSON(FAV_KEY, [...state.fav]);
  // plan się nie przelicza (zapisane dania zostają): premia działa przy losowaniu nowych dań
  if (state.tab === "recipes") renderRecipes();
  else if (state.tab === "plan") renderPlan();
  toast(on ? "Dodano do ulubionych — częściej trafi do planu" : "Usunięto z ulubionych");
}
/** Otwarta lista przykrywa całą stronę, więc komunikat i pole do kopiowania muszą trafić do niej, a nie pod spód. */
const onTop = () => ($("#sheet").open ? $("#sheet") : document.body);
function toast(msg) {
  const t = $("#toast");
  onTop().querySelector(":scope > [role=status]").append(t); // stałe miejsce: inaczej czytnik ekranu nie przeczyta
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 2400);
}
const storeDot = (id) => `<span class="storedot"><i style="background:${E.STORES[id]?.color || "#999"}"></i>${esc(E.STORES[id]?.name || id)}</span>`;
const storePill = (id) => `<span class="pill store"><i style="background:${E.STORES[id]?.color || "#999"}"></i>${esc(E.STORES[id]?.name || id)}</span>`;
const selectedStores = () => (state.stores.length ? state.stores : Object.keys(E.STORES));
/** Sieci, z których mamy promocje. Pozostałe (np. bez dostępnej gazetki) nie mają przycisku w ustawieniach, wrócą same z gazetką. */
function liveStores() {
  const has = new Set(state.data.offers.map((o) => o.store));
  const live = Object.keys(E.STORES).filter((id) => has.has(id));
  return live.length ? live : Object.keys(E.STORES);
}

// ------------------------------------------------------------------ dane
async function loadData() {
  const [rec, ing, off] = await OS.loadFiles({ recipes: RECIPES_VERSION, ingredients: INGREDIENTS_VERSION });
  const ingMap = Object.fromEntries(ing.items.map((i) => [i.id, i]));
  const pantryNut = ing.pantry_nutrition || {};
  // stary engine.js z pamięci telefonu nie ma nutrition: versionOk i tak przeładuje stronę
  const strong = (r) => typeof E.nutrition === "function" && E.highProtein(E.nutrition(r, ingMap, pantryNut));
  // oferta składnika, którego ta wersja nie zna (starsza aplikacja w telefonie, nowsze dane ze strony): zwykła promocja
  const offers = (off.offers || []).map((o) => (o.ingredient && !ingMap[o.ingredient] ? { ...o, ingredient: null } : o));
  return {
    version: rec.version || 1, ingVersion: ing.version || 1, recipes: rec.recipes, ingredients: ing.items, cats: ing.categories,
    contains: ing.contains || {}, ing: ingMap, pantryNut, file: off, offers,
    // tekst do wyszukiwarki: nazwa, składniki, tagi, posiłek, dieta i sprzęt bez polskich znaków (szukamy od początku słowa)
    hay: new Map(rec.recipes.map((r) => [r.id, ` ${fold([r.name, ...r.ingredients.map((x) => ingMap[x.id]?.name || x.id),
      ...(r.tags || []), ...r.meal.map((m) => MEAL_NAME[m] || m), DIET[r.diet] || "", ...(r.equipment || []).flat().map((x) => EQUIP_NAME[x] || x),
      ...(r.trend ? ["trend", "trendy", "viral", r.trend.src] : []), ...(strong(r) ? ["dużo białka", "białkowe", "proteinowe", "high protein"] : []),
    ].join(" ")).replace(/[^a-z0-9]+/g, " ")}`])),
  };
}

// ------------------------------------------------------------------ wersja plików
/** Czy wszystkie pliki są z tej samej wersji (app.js, engine.js, planner.js, platform.js, index.html, styles.css, przepisy). */
async function versionOk() {
  let css = getComputedStyle(document.documentElement).getPropertyValue("--api").trim();
  if (!css && document.readyState !== "complete") {
    await new Promise((r) => addEventListener("load", r, { once: true }));
    css = getComputedStyle(document.documentElement).getPropertyValue("--api").trim();
  }
  return E.API === API && P.API === API && OS.API === API && document.body.dataset.v === String(API) && css === String(API) &&
    state.data.version === RECIPES_VERSION && state.data.ingVersion === INGREDIENTS_VERSION;
}

/** Część plików z pamięci telefonu jest starsza: pobieramy je od nowa i przeładowujemy (najwyżej raz na minutę). */
async function heal(box) {
  const k = "ozp-heal";
  let last = null; // bez sessionStorage nie przeładowujemy, bo nie da się zapamiętać próby (pętla)
  try { last = Number(sessionStorage.getItem(k) || 0); } catch { /* tryb prywatny */ }
  if (last !== null && navigator.onLine && Date.now() - last > 60000) {
    try {
      sessionStorage.setItem(k, String(Date.now()));
      const files = ["./", "index.html", "styles.css", "app.js", "engine.js", "planner.js", "platform.js", "data/recipes.json", "data/ingredients.json"];
      await Promise.all(files.map((f) => fetch(f, { cache: "reload" }).catch(() => {})));
      if (window.caches) for (const key of await caches.keys()) await caches.delete(key);
    } catch { /* i tak przeładowujemy */ }
    location.reload();
    return;
  }
  box.innerHTML = `<div class="empty"><b>Aktualizujemy aplikację</b>Część plików w telefonie jest jeszcze w starej wersji. Odśwież stronę, gdy będziesz online.
    <div><button class="btn primary" id="retry" style="margin-top:14px;flex:none">${icon("refresh")}Odśwież</button></div></div>`;
  box.querySelector("#retry").addEventListener("click", () => { try { sessionStorage.removeItem(k); } catch { /* tryb prywatny */ } location.reload(); });
}

// ------------------------------------------------------------------ plan
const planSig = () => JSON.stringify([state.days, state.meals, state.diet, state.equip, state.maxTime, state.from]);
const freshPlan = () => ({
  v: 1, start: E.addDays(todayIso(), state.from), seed: Math.floor(Math.random() * 1e9), sig: planSig(),
  slots: {}, skip: {}, checked: {}, created: todayIso(),
});

/**
 * Zapisany plan: inne ustawienia planu (dni, posiłki, dieta, sprzęt, czas, „od”) zaczynają go od dziś albo jutra,
 * a pasujące dania zostają; plan, który się skończył, losujemy od nowa.
 */
function ensurePlan() {
  let ps = state.ps || loadJSON(PLAN_KEY);
  const had = ps;
  if (!ps || ps.v !== 1 || !ps.start) ps = freshPlan();
  else if (ps.sig !== planSig()) Object.assign(ps, { sig: planSig(), start: E.addDays(todayIso(), state.from) });
  else if (E.addDays(ps.start, state.days - 1) < todayIso()) ps = freshPlan();
  if (ps !== had) state.newPlan = true; // ułożony przy tym uruchomieniu
  ps.slots ||= {};
  ps.skip ||= {};
  ps.checked ||= {};
  state.ps = ps;
}

// „Nie jem” zmienia plan bez nowego startu (planSig): minione posiłki zostają, a przyszłe dania z wykluczonymi
// składnikami planer wybiera od nowa. Ulubione nie są w kluczu — zapisane dania zostają, premia działa przy losowaniu.
// „Mam w domu” jest w kluczu (zapas zmienia ceny i listę zakupów), a dania od dziś wybiera od nowa homeChanged.
const planKeyNow = () => JSON.stringify([state.ps.start, state.ps.seed, state.ps.slots, state.ps.skip, state.days, state.meals, state.diet,
  state.equip, state.maxTime, state.servings, selectedStores(), state.withApps, state.noEat, state.noEatIng, state.home, todayIso(), state.loadedAt]);

function runPlanner() {
  const ps = state.ps;
  return P.planMeals(state.data.recipes, state.data.ingredients, offersNow(), {
    start: ps.start, today: todayIso(), days: state.days, meals: state.meals, diet: state.diet, equipment: state.equip,
    maxTime: state.maxTime, servings: state.servings, stores: selectedStores(), withApps: state.withApps,
    exclude: exclusion(), favorites: [...state.fav], home: state.home.filter((id) => state.data.ing[id]),
    fixed: ps.slots, skip: ps.skip, seed: ps.seed,
  });
}

/**
 * „Mam w domu” się zmieniło: dania od dziś planer wybiera od nowa (minione zostają), z tym samym losowaniem —
 * plan zmienia się tam, gdzie danie z tego, co masz, wygrywa. „Inny” odrzucone dania dalej pomija.
 */
function homeChanged() {
  if (state.ps) {
    for (const k of Object.keys(state.ps.slots)) if (k.slice(0, 10) >= todayIso()) delete state.ps.slots[k];
    state.planKey = "";
  }
  changed();
}

/** Liczy plan, gdy zmieniło się coś, od czego zależy; wybrane dania zapisuje, więc kolejne liczenie tylko je wycenia. */
function computePlan() {
  ensurePlan();
  if (state.plan && state.planKey === planKeyNow()) return;
  const ps = state.ps;
  let plan = runPlanner();
  const slots = {}, skip = {};
  for (const s of plan.slots) {
    if (!s.recipe) continue;
    slots[s.key] = s.recipe.id;
    const sk = ps.skip[s.key];
    if (sk?.length) skip[s.key] = sk.includes(s.recipe.id) ? [] : sk; // „Inny” obszedł wszystkie przepisy: od nowa
  }
  const picked = plan.slots.some((s) => s.recipe && !s.kept);
  Object.assign(ps, { slots, skip });
  // nowe dania: drugi raz z zapisanymi, żeby ceny były te same co przy każdym następnym liczeniu
  if (picked) plan = runPlanner();
  state.plan = plan;
  state.planKey = planKeyNow();
  saveJSON(PLAN_KEY, ps);
  OS.planChanged(plan, ps.checked);
}

function newPlan() {
  state.ps = freshPlan();
  state.open = new Set([...state.open].filter((id) => !id.startsWith("plan:")));
  state.planKey = "";
  renderPlan();
  renderSubtitle();
  toast("Nowy plan gotowy");
}

function swapMeal(key) {
  const ps = state.ps;
  const cur = ps.slots[key];
  if (cur) ps.skip[key] = [...new Set([...(ps.skip[key] || []), cur])];
  delete ps.slots[key];
  state.planKey = "";
  computePlan();
  renderPlan();
  const s = state.plan.slots.find((x) => x.key === key);
  if (s?.recipe) toast(`${MEAL_LABEL[s.meal]}: ${s.recipe.name}`);
  $(`[data-row="plan:${CSS.escape(key)}"]`)?.scrollIntoView({ block: "nearest" });
}

const rangeText = (p) => (p.start === p.end ? dayShort(p.start) : `${ddmm(p.start)}–${ddmm(p.end)}`);

function planHeroHTML(p) {
  const t = p.totals;
  const running = p.start < todayIso();
  const meta = [`${icon("people")}${porcje(state.servings)}`, `${icon("clock")}do ${state.maxTime} min`];
  if (state.diet) meta.push(esc(DIET_FILTER[state.diet]));
  if (noEatOn()) meta.push(esc(noEatText()));
  meta.push(`${icon("pot")}${state.equip.length ? state.equip.map((x) => EQUIP_NAME[x]).join(", ") : "bez gotowania"}`);
  const trips = p.trips.map((x) => dayShort(x.date));
  // „Owoce morza”: planer bierze zwykłe danie, gdy dań z owocami morza na ten sprzęt i czas jest za mało
  const main = state.diet === "morze" ? p.slots.filter((s) => s.recipe && !s.past && s.meal !== "sniadanie") : [];
  const plain = main.filter((s) => s.recipe.diet !== "morze").length;
  // za mało różnych dań na któryś posiłek (np. „Nie jem”: gluten i nabiał zostawiają mało śniadań): planer powtarza dania
  const repeats = MEALS.filter((m) => {
    const ids = p.slots.filter((s) => s.recipe && !s.past && s.meal === m).map((s) => s.recipe.id);
    return ids.length > new Set(ids).size;
  });
  const home = homeUse(p);
  return `<article class="hero plan-hero">
    <div class="hero-top"><div class="kicker">Twój plan · ${rangeText(p)}${running ? " · trwa" : ""}</div>
      <button class="hero-edit" id="editPlan" aria-label="Zmień plan: dni, posiłki, dieta, sprzęt">${icon("sliders")}Zmień</button></div>
    <h2>${dni(state.days)} · ${state.meals.map((m) => MEAL_NAME[m]).join(", ")}</h2>
    <div class="meta">${meta.map((m) => `<span>${m}</span>`).join("")}</div>
    <div class="price-line"><span class="price-big">${E.fmtPLN(t.till)} <small>przy kasie</small></span>
      ${t.saved > 0.05 ? `<span class="pill save">−${E.fmtPLN(t.saved)} dzięki promocjom</span>` : ""}</div>
    <div class="price-line tight">${p.stores.length ? p.stores.map(storePill).join("") : `<span class="pill warn">ceny regularne</span>`}
      <span class="muted">${running ? "zostało: " : ""}${posilki(t.meals)} · ${E.fmtPLN(t.perServing)} / porcja</span></div>
    ${trips.length ? `<p class="trips">${icon("basket")}${trips.length > 1 ? `${wyjscia(trips.length)} na zakupy: ` : "Zakupy: "}${trips.join(", ")}</p>` : ""}
    ${home.used.length ? `<p class="trips">${icon("home")}Z domu: ${esc(home.used.map((x) => shortName(x.ing).toLowerCase()).join(", "))}</p>` : ""}
    ${home.unused.length ? `<p class="trips">${icon("bulb")}${esc(homeUnusedText(home.unused))}</p>` : ""}
    ${plain ? `<p class="trips">${icon("bulb")}Na Twój sprzęt i czas jest za mało dań z owocami morza: w ${plain} z ${main.length} obiadów i kolacji są zwykłe dania.</p>` : ""}
    ${repeats.length ? `<p class="trips">${icon("bulb")}Za mało różnych ${repeats.map((m) => MEAL_GEN_PL[m]).join(" i ")} na te ustawienia${noEatOn() ? ` (${esc(noEatText())})` : ""}, więc część się powtarza.</p>` : ""}
    <div class="actions">
      <button class="btn primary" id="openList">${icon("list")}Lista zakupów</button>
      <button class="btn ghost" id="newPlan" title="Wylosuj inne dania">${icon("shuffle")}Nowy plan</button>
    </div>
  </article>`;
}

function emptyAdvice() {
  if (!state.equip.length) return "Bez zaznaczonego sprzętu zostają tylko dania bez gotowania. Zaznacz kuchenkę albo mikrofalówkę.";
  return noEatOn() ? "Wydłuż maksymalny czas, zmień dietę, zaznacz więcej sprzętu albo odznacz coś w „Nie jem”."
    : "Wydłuż maksymalny czas, zmień dietę albo zaznacz więcej sprzętu.";
}

function slotHTML(s) {
  if (!s.recipe) {
    return `<div class="meal none"><div class="meal-row"><span class="mt">${MEAL_LABEL[s.meal]}</span>
      <span class="mn">Brak przepisu dla tych filtrów</span><span class="mm"><span>${esc(emptyAdvice())}</span></span></div></div>`;
  }
  const r = s.recipe;
  const stock = s.lines.some((l) => !l.optional && l.pantry > 0);
  const fromHome = s.lines.some((l) => !l.optional && l.home > 0);
  const n = nut(r);
  const meta = [`${r.time} min`, n ? kcalText(n.kcal) : "", s.promoCount ? promocje(s.promoCount) : "ceny regularne"];
  if (fromHome) meta.push(`${icon("home")}z domu`);
  if (stock) meta.push(`${icon("box")}z zapasu`);
  if (state.fav.has(r.id)) meta.push(favTag());
  if (r.trend) meta.push(trendTag());
  return rowHTML(`plan:${s.key}`, { type: MEAL_LABEL[s.meal], name: r.name, meta, cost: E.fmtPLN(s.cost) });
}

function dayHTML(d) {
  const filled = d.slots.filter((s) => s.recipe);
  const cost = filled.reduce((t, s) => t + s.cost, 0);
  // kalorie dnia na osobę (porcja każdego dania), gdy wszystkie dania mają dane
  const ns = filled.map((s) => nut(s.recipe));
  const kcal = ns.every(Boolean) ? ns.reduce((t, n) => t + n.kcal, 0) : 0;
  return `<section class="pday ${d.past ? "past" : ""}">
    <h3><span>${dayTitle(d.date)}</span><small>${d.past ? "minęło" : filled.length ? `${posilki(filled.length)} · ${E.fmtPLN(cost)}` : ""}</small></h3>
    ${!d.past && kcal ? `<p class="pday-kcal">${icon("flame")}ok. ${kcalText(kcal)} na osobę${filled.length < d.slots.length ? ` (${posilki(filled.length)})` : ""}</p>` : ""}
    ${d.slots.map(slotHTML).join("")}
  </section>`;
}

/** „Mam w domu” w gotowym planie: { used: [{ ing, qty, have }], unused: [ing] } (planner.js, home). */
function homeUse(p) {
  const xs = (p.home || []).filter((x) => state.data.ing[x.ing.id]);
  return { used: xs.filter((x) => x.qty > 1e-6), unused: xs.filter((x) => x.qty <= 1e-6).map((x) => x.ing) };
}
const homeUnusedText = (ings) => `Nie trafiło do planu: ${ings.map((i) => shortName(i).toLowerCase()).join(", ")} — brak pasujących dań przy tych ustawieniach albo lepiej wypadły promocje.`;

function renderPlan() {
  computePlan();
  const p = state.plan;
  if (!p.slots.some((s) => s.recipe)) {
    $("#planHead").innerHTML = `<div class="empty"><b>Brak przepisów dla tych ustawień</b>${esc(emptyAdvice())}
      <div><button class="btn primary" id="editPlan" style="margin-top:14px;flex:none">${icon("sliders")}Zmień ustawienia</button></div></div>`;
    $("#planDays").innerHTML = "";
    return;
  }
  $("#planHead").innerHTML = planHeroHTML(p);
  $("#planDays").innerHTML = p.days.map(dayHTML).join("");
}

// ------------------------------------------------------------------ wiersz dania i opis po rozwinięciu
const rowDom = (id) => `r-${id.replace(/[^a-z0-9]+/gi, "-")}`;

/** Wiersz z nazwą dania; opis wstawiamy dopiero przy rozwinięciu (bodyFor). */
function rowHTML(id, o) {
  const open = state.open.has(id);
  const bid = rowDom(id);
  return `<div class="meal" data-row="${esc(id)}">
    <button class="meal-row" aria-expanded="${open}" aria-controls="${bid}">
      ${o.type ? `<span class="mt">${esc(o.type)}</span>` : ""}
      <span class="mn">${esc(o.name)}</span>
      <span class="mm">${o.meta.filter(Boolean).map((m) => `<span>${m}</span>`).join("")}</span>
      <span class="mc"><span class="cost">${o.cost}${o.costSub ? `<small>${o.costSub}</small>` : ""}</span>${icon("chevron")}</span>
    </button>
    <div class="meal-body" id="${bid}" ${open ? "" : "hidden"}>${open ? bodyFor(id) : ""}</div>
  </div>`;
}

function offerPriceText(o) {
  if (o.price == null) return o.mechanic ? esc(o.mechanic) : "promocja";
  const per = o.price_per === "kg" ? "/kg" : o.price_per === "l" ? "/l" : o.package ? ` / ${esc(o.package)}` : "";
  return `<b>${E.fmtPLN(o.price)}${per}</b>`;
}

function offerConditions(o) {
  // 1 sztuka po cenie regularnej zamiast promocji „przy zakupie N szt.” (engine.js, singleOf): dlaczego bez promocji
  if (o.single) {
    const per = o.price_per === "kg" ? "/kg" : o.price_per === "l" ? "/l" : "";
    return [{ t: "bez promocji" }, { t: `${E.fmtPLN(o.single.price)}${per} dopiero przy ${o.single.min_qty} szt.` }];
  }
  const c = [];
  // „-33%” czy „42% taniej” powtarza znaczek rabatu, więc pokazujemy to tylko tam, gdzie znaczka nie ma (nieznana cena regularna)
  const plain = o.discount && /^[\s−–-]*\d+(?:[.,]\d+)?\s*(?:%|zł)(?:\s+taniej)?\s*$/i.test(o.mechanic || "");
  const mech = o.mechanic && o.price != null && !plain ? o.mechanic : "";
  if (mech) c.push({ t: esc(mech) });
  // bez drugiego „przy zakupie 3 szt.”, gdy gazetka podała dokładnie ten warunek jako mechanikę
  if (o.min_qty > 1 && !/przy\s+zakupie/i.test(mech)) c.push({ t: `przy zakupie ${o.min_qty} szt.` });
  if (E.requiresApp(o)) c.push({ t: esc(o.requires), app: true });
  if (o.estimated) c.push({ t: "cena szacunkowa" });
  return c;
}
const condTags = (conds) => conds.map((c) => `<span class="tag ${c.app ? "app" : ""}">${c.app ? icon("key") : ""}${c.t}</span>`).join("");

function promoBoxHTML(o) {
  return `<div class="promo${o.single ? " single" : ""}">${storeDot(o.store)}<span>${esc(o.name)}${o.brand && !o.name.includes(o.brand) ? " " + esc(o.brand) : ""}</span>
    <span>${offerPriceText(o)}${o.regular_price ? ` <s>${E.fmtPLN(o.regular_price)}</s>` : ""}${o.discount ? ` <span class="tag hot">−${o.discount}%</span>` : ""}</span>
    ${condTags(offerConditions(o))}<span class="muted">${validText(o, true)}</span>
    ${o.url ? `<a class="link" href="${esc(o.url)}" target="_blank" rel="noopener">gazetka ↗</a>` : ""}</div>`;
}

function ingHTML(l, sameAmount, skip = false) {
  const o = l.deal?.offer;
  const amount = sameAmount && l.item.amount ? esc(l.item.amount) : E.fmtQty(l.qty, l.ing.unit);
  let stock = "";
  if (!l.optional && l.pantry > 0) {
    const all = l.pantry >= l.qty - 1e-6;
    stock = `<span class="tag stock">${icon("box")}${all ? "z zapasu" : `${E.fmtQty(l.pantry, l.ing.unit)} z zapasu`}${l.from ? ` (${slotShort(l.from)})` : ""}</span>`;
  }
  // „Mam w domu”: już zapłacone, więc 0 zł w koszcie dania
  const homeAll = !l.optional && l.home > 0 && l.home >= l.qty - 1e-6;
  if (!l.optional && l.home > 0) stock += `<span class="tag home">${icon("home")}${homeAll ? "z domu" : `${E.fmtQty(l.home, l.ing.unit)} z domu`}</span>`;
  return `<div class="ing ${l.optional ? "opt" : ""}">
    <div><div class="n">${esc(l.ing.name)}${l.optional ? ` <span class="muted">(opcjonalnie${skip ? " — pomiń, jest w „Nie jem”" : ""})</span>` : ""}</div><div class="a">${amount} ${stock}</div></div>
    <div class="c">${homeAll ? `<span class="muted">masz</span>` : E.fmtPLN(l.cost)}${o && l.baseCost - l.cost > 0.01 ? `<s>${E.fmtPLN(l.baseCost)}</s>` : ""}</div>
    ${o ? promoBoxHTML(o) : ""}
  </div>`;
}

/** Opis dania: fakty, sprzęt (z zamiennikiem dla Twojego sprzętu), koszt, składniki, kroki, wskazówka, akcje. */
function recipeBodyHTML(r, lines, o) {
  const notes = P.equipmentNotes(r, state.equip);
  const done = state.done.get(r.id) || new Set();
  const sameAmount = o.servings === r.servings;
  const ex = exclusion();
  // danie spoza filtrów (link, ulubione) z czymś z „Nie jem”: ostrzeżenie na górze opisu
  const bad = P.noEatIn(r, ex);
  const badNames = [...bad.ings.map((id) => shortName(state.data.ing[id]).toLowerCase()), ...bad.pantry];
  const fav = state.fav.has(r.id);
  const checkout = o.checkout != null && o.checkout > o.cost + 0.5
    ? `<p class="muted small">Przy kasie zapłacisz ok. <b>${E.fmtPLN(o.checkout)}</b> za całe opakowania; resztę wykorzystasz w kolejnych posiłkach.</p>` : "";
  const n = nut(r);
  return `
    <div class="facts">
      <span>${icon("clock")}${r.time} min</span><span>${icon("level")}${esc(r.level || "łatwe")}</span><span>${esc(DIET[r.diet] || "")}</span>
      <span>${icon("pot")}${esc(P.equipmentText(r))}</span><span>${icon("people")}${porcje(o.servings)}</span>
      ${n ? `<span title="Wartości przybliżone, z tabel dla składników i typowej ilości oleju">${icon("flame")}ok. ${kcalText(n.kcal)} · ${proteinText(n)} na porcję${E.highProtein(n) ? ` <b class="hp">dużo białka</b>` : ""}</span>` : ""}
    </div>
    ${badNames.length ? `<div class="note noeat">${icon("close")}<span><b>Masz to w „Nie jem”:</b> ${esc(badNames.join(", "))}.</span></div>` : ""}
    ${r.trend ? `<div class="note trend">${icon("trend")}<span><b>Trend ${TREND_FROM[r.trend.src] || ""} (${r.trend.year}):</b> ${esc(r.trend.what)}</span></div>` : ""}
    ${notes.map((n) => `<div class="note ${n.needed ? "need" : ""}">${icon(n.needed ? "pot" : "bulb")}<span><b>${n.needed ? `Bez ${EQUIP_GEN[n.instead]}?` : "Albo:"}</b> ${esc(n.text)}</span></div>`).join("")}
    <div class="price-line cost-line">
      <span class="price-mid">${E.fmtPLN(o.cost)}</span><span class="muted">${E.fmtPLN(o.perServing)} / porcja</span>
      ${o.saved > 0.05 ? `<span class="pill save">−${E.fmtPLN(o.saved)}</span>` : `<span class="pill warn">ceny regularne</span>`}
      ${(o.stores || []).map(storePill).join("")}
    </div>
    ${checkout}
    <div class="sec-h"><span>Składniki</span><span>koszt zużytej ilości</span></div>
    ${lines.map((l) => ingHTML(l, sameAmount, l.optional && ex.ids.has(l.ing.id))).join("")}
    ${r.pantry?.length ? `<div class="sec-h"><span>Z szafki (nie liczymy)</span></div><div class="pantry">${r.pantry.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : ""}
    <div class="sec-h"><span>Przygotowanie</span><span>dotknij krok = zrobione</span></div>
    <ol class="steps">${r.steps.map((s, i) => `<li data-step="${i}" data-rid="${esc(r.id)}" tabindex="0" class="${done.has(i) ? "done" : ""}">${esc(s)}</li>`).join("")}</ol>
    ${r.tip ? `<div class="tip">${icon("bulb")}<span>${esc(r.tip)}</span></div>` : ""}
    <div class="row-actions">
      <button class="btn ghost fav" data-fav="${esc(r.id)}" aria-pressed="${fav}">${icon("heart")}${fav ? "W ulubionych" : "Do ulubionych"}</button>
      ${o.slotKey && !o.past ? `<button class="btn ghost" data-swap="${esc(o.slotKey)}">${icon("shuffle")}Inny przepis</button>` : ""}
      ${o.slotKey ? "" : `<button class="btn ghost" data-copy-recipe="${esc(r.id)}">${icon("list")}Lista zakupów</button>`}
      <button class="btn ghost" data-share="${esc(r.id)}">${icon("share")}Udostępnij</button>
    </div>`;
}

function recItem(rid) {
  return state.result?.items.find((x) => x.recipe.id === rid) || (state.focusItem?.recipe.id === rid ? state.focusItem : null) ||
    state.favExtra.get(rid) || null;
}

function bodyFor(id) {
  if (id.startsWith("plan:")) {
    const s = state.plan?.slots.find((x) => `plan:${x.key}` === id);
    if (!s?.recipe) return "";
    return recipeBodyHTML(s.recipe, s.lines, {
      servings: state.plan.servings, cost: s.cost, perServing: s.perServing, saved: s.saved, stores: s.stores, slotKey: s.key, past: s.past,
    });
  }
  const it = recItem(id.slice(4));
  if (!it) return "";
  return recipeBodyHTML(it.recipe, it.lines, {
    servings: it.servings, cost: it.total, perServing: it.perServing, saved: it.saved, stores: it.stores, checkout: it.checkout ?? E.checkoutCost(it),
  });
}

function toggleRow(row) {
  const id = row.dataset.row;
  const btn = $(".meal-row", row);
  const body = $(".meal-body", row);
  if (!btn || !body) return;
  const open = !state.open.has(id);
  if (open) state.open.add(id);
  else state.open.delete(id);
  btn.setAttribute("aria-expanded", String(open));
  if (open && !body.innerHTML.trim()) body.innerHTML = bodyFor(id);
  body.hidden = !open;
}

// ------------------------------------------------------------------ przepisy (ranking na wybrany dzień)
function computeResult() {
  const key = JSON.stringify([state.date, selectedStores(), state.meals, state.diet, state.equip, state.maxTime, state.servings, state.withApps,
    state.noEat, state.noEatIng, state.loadedAt]);
  if (state.result && state.resultKey === key) return;
  const recipes = state.data.recipes.filter((r) => P.fits(r, {
    meals: state.meals, diet: state.diet, equipment: state.equip, maxTime: state.maxTime, exclude: exclusion(),
  }));
  state.result = E.suggest(recipes, state.data.ingredients, offersNow(), {
    date: state.date, stores: selectedStores(), meal: null, maxTime: state.maxTime, diet: null,
    servings: state.servings, withApps: state.withApps, onlyPromo: false,
  });
  state.resultKey = key;
  state.favExtra = new Map(); // ceny ulubionych spoza filtrów liczymy od nowa (inny dzień, sklepy, porcje)
}

/**
 * Ulubione do filtra „Ulubione”: najpierw te z rankingu (pasują do filtrów), potem pozostałe — wycenione osobno,
 * z dopiskiem, że nie pasują do filtrów albo mają coś z „Nie jem”.
 */
function favItems(items) {
  const inList = items.filter((x) => state.fav.has(x.recipe.id));
  const seen = new Set(inList.map((x) => x.recipe.id));
  const ex = exclusion();
  const extra = [];
  for (const r of state.data.recipes) {
    if (!state.fav.has(r.id) || seen.has(r.id)) continue;
    let it = state.favExtra.get(r.id);
    if (!it) {
      it = { ...E.bestPlan(r, state.data.ing, state.result.idx, selectedStores(), state.servings).best, outside: true, noEat: !P.eats(r, ex) };
      state.favExtra.set(r.id, it);
    }
    extra.push(it);
  }
  return [...inList, ...extra];
}

function renderDates() {
  const base = new Date();
  base.setHours(12, 0, 0, 0);
  let html = "";
  for (let i = 0; i < 7; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const iso = E.isoDate(d);
    // ile składników jest tego dnia naprawdę taniej niż zwykle (te same zasady co przy liczeniu przepisów)
    const n = E.indexOffers(E.offersForDate(offersNow(), iso, { stores: selectedStores(), withApps: state.withApps }), state.data.ing).size;
    const label = i === 0 ? "Dziś" : i === 1 ? "Jutro" : WD[d.getDay()];
    html += `<button class="day ${iso === state.date ? "on" : ""}" data-date="${iso}" aria-pressed="${iso === state.date}"
      aria-label="${label} ${ddmm(iso)}, ${n ? `${skladniki(n)} w promocji` : "bez promocji"}">
      <b>${label}</b><small>${ddmm(iso)}</small>${n ? `<span class="n">${n} w promo</span>` : ""}</button>`;
  }
  $("#dates").innerHTML = html;
}

/** Rdzeń słowa do wyszukiwania: „ziemniaki” → „ziemnia”, „ryby” → „ryb”, „ser” bez zmian (polskie końcówki się odmieniają). */
const stem = (w) => (w.length >= 7 ? w.slice(0, -2) : w.length >= 4 ? w.slice(0, -1) : w);
/** Każde słowo musi wystąpić w nazwie, składnikach, tagach, posiłku, diecie albo sprzęcie (bez polskich znaków). */
function matchesQuery(r, q) {
  const hay = state.data.hay.get(r.id) || "";
  return q.split(/[^a-z0-9]+/).filter(Boolean).every((w) => hay.includes(` ${stem(w)}`));
}

function filtersChanged() {
  const d = DEFAULTS;
  return Boolean(state.diet || state.maxTime !== d.maxTime || !state.withApps || state.servings !== d.servings ||
    liveStores().some((id) => !selectedStores().includes(id)) || state.meals.length !== d.meals.length ||
    state.equip.join() !== d.equip.join() || state.days !== d.days || state.from !== d.from);
}

function recRowHTML(it) {
  const r = it.recipe;
  const n = nut(r);
  // przy „Dużo białka” najpierw białko, potem kalorie
  const nutMeta = !n ? [] : state.quick === "protein" ? [`<b class="hp">${proteinText(n)}</b>`, kcalText(n.kcal)] : [kcalText(n.kcal)];
  return rowHTML(`rec:${r.id}`, {
    type: r.meal.map((m) => MEAL_NAME[m]).join(" · "), name: r.name,
    meta: [`${r.time} min`, ...nutMeta, esc(DIET[r.diet] || ""), it.promoCount ? promocje(it.promoCount) : "", state.fav.has(r.id) ? favTag() : "",
      r.trend ? trendTag() : "", it.noEat ? "masz to w „Nie jem”" : it.outside ? "poza Twoimi filtrami" : ""],
    cost: E.fmtPLN(it.perServing), costSub: "/ porcja",
  });
}

function renderRecipes() {
  computeResult();
  const items = state.result.items;
  const q = fold(state.query.trim());
  state.focusItem = null;
  const favMode = state.quick === "fav";
  let list = favMode ? favItems(items) : items;
  if (state.queryIng) list = list.filter((x) => x.recipe.ingredients.some((i) => i.id === state.queryIng && !i.optional));
  else if (q) list = list.filter((x) => matchesQuery(x.recipe, q));
  if (state.quick === "trend") list = list.filter((x) => x.recipe.trend);
  if (state.quick === "protein") list = list.filter((x) => E.highProtein(nut(x.recipe)));
  pressed("#recQuick [data-quick]", (b) => b.dataset.quick === state.quick);
  const favN = state.data.recipes.filter((r) => state.fav.has(r.id)).length;
  $("#favN").textContent = favN ? String(favN) : "";
  if (state.focus) {
    // przepis z linku: na górze i rozwinięty, także gdy nie pasuje do filtrów
    let it = list.find((x) => x.recipe.id === state.focus) || items.find((x) => x.recipe.id === state.focus);
    const r = state.data.recipes.find((x) => x.id === state.focus);
    if (!it && r) {
      it = { ...E.bestPlan(r, state.data.ing, state.result.idx, selectedStores(), state.servings).best, outside: true, noEat: !P.eats(r, exclusion()) };
      state.focusItem = it;
    }
    if (it) {
      list = [it, ...list.filter((x) => x !== it)];
      state.open.add(`rec:${state.focus}`);
    }
  }
  const searching = Boolean(q || state.queryIng || state.quick);
  $("#listTitle").textContent = q || state.queryIng ? "Wyniki wyszukiwania" : state.quick === "trend" ? "Trendy z TikToka i Instagrama"
    : state.quick === "protein" ? "Dużo białka" : favMode ? "Ulubione przepisy" : `Przepisy na ${dayShort(state.date)}`;
  const withPromo = items.filter((x) => x.promoCount).length;
  $("#countInfo").textContent = searching ? (list.length ? przepisy(list.length) : "")
    : items.length ? (withPromo === items.length ? przepisy(items.length) : `${przepisy(items.length)} · ${withPromo} z promocjami`) : "";
  $("#recNote").innerHTML = !items.length || searching || withPromo ? ""
    : `<div class="info-card"><p>${icon("search")} Na ${dayShort(state.date)} nie mamy jeszcze promocji z wybranych sklepów — koszt liczymy z cen regularnych.</p></div>`;
  if (!items.length && !state.focusItem && !(favMode && list.length)) {
    $("#list").innerHTML = `<div class="empty"><b>Brak przepisów dla tych filtrów</b>${esc(emptyAdvice())}
      <div><button class="btn ghost" id="resetFilters" style="margin-top:14px">Wyczyść filtry</button></div></div>`;
    return;
  }
  if (!list.length) {
    const loosen = `poluzuj filtry (posiłki, dieta, sprzęt, czas${noEatOn() ? ", „Nie jem”" : ""})`;
    $("#list").innerHTML = favMode && !favN
      ? `<div class="empty"><b>Nie masz jeszcze ulubionych</b>Rozwiń przepis i dotknij „Do ulubionych”. Ulubione zostają na tym telefonie i częściej trafiają do planu.</div>`
      : state.quick === "trend" && !q && !state.queryIng
        ? `<div class="empty"><b>Żaden trend nie pasuje do Twoich filtrów</b>${loosen[0].toUpperCase()}${loosen.slice(1)}.</div>`
        : state.quick === "protein" && !q && !state.queryIng
          ? `<div class="empty"><b>Żadne danie z dużą ilością białka nie pasuje do Twoich filtrów</b>${loosen[0].toUpperCase()}${loosen.slice(1)}.</div>`
          : `<div class="empty"><b>Nic nie znaleziono</b>Spróbuj innego słowa${filtersChanged() || noEatOn() ? ` albo ${loosen}` : ""}.</div>`;
    return;
  }
  const shown = searching || state.showAll ? list : list.slice(0, 20);
  $("#list").innerHTML = shown.map(recRowHTML).join("") +
    (list.length > shown.length ? `<button class="btn ghost more" id="more">Pokaż wszystkie (${list.length})</button>` : "");
}

function recipeShoppingText(it) {
  const r = it.recipe;
  const groups = new Map();
  for (const x of E.shoppingList(it)) {
    const key = x.store ? E.STORES[x.store].name : "Dowolny sklep";
    const l = x.line;
    const o = l.deal?.offer;
    let line = `• ${l.ing.name} — ${E.fmtQty(l.qty, l.ing.unit)}`;
    if (x.packs && x.pack) {
      if (x.piece) line += ` (kup ${x.packs} szt.)`;
      else if (!(l.ing.unit === "szt" && x.pack === 1)) line += ` (kup ${x.packs} × ${packSize(x.pack, l.ing.unit, o)})`;
      else if (x.packs > Math.ceil(l.qty - 0.05)) line += ` (kup ${x.packs} szt.)`;
    }
    if (o) line += `\n   ↳ ${o.single ? "" : "promocja: "}${offerLine(o)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(line);
  }
  let txt = `🛒 ${r.name} (${porcje(it.servings)})\nDanie ok. ${E.fmtPLN(it.total)}, przy kasie ok. ${E.fmtPLN(E.checkoutCost(it))}\n`;
  for (const [k, lines] of groups) txt += `\n${k}:\n${lines.join("\n")}\n`;
  if (r.pantry?.length) txt += `\nZ szafki: ${r.pantry.join(", ")}\n`;
  return `${txt}\nObiad z Promki`;
}

/** „Twaróg półtłusty Piątnica — 3,99 zł za 250 g (przy zakupie 2 szt., do 20.12)”. */
function offerLine(o) {
  const price = o.price != null
    ? `${E.fmtPLN(o.price)}${o.price_per === "kg" ? "/kg" : o.price_per === "l" ? "/l" : o.package ? ` za ${o.package}` : ""}`
    : o.mechanic || "promocja";
  const single = o.single ? `bez promocji, ${E.fmtPLN(o.single.price)}${o.price_per === "kg" ? "/kg" : o.price_per === "l" ? "/l" : ""} dopiero przy ${o.single.min_qty} szt.` : "";
  const extra = [single, o.min_qty > 1 ? `przy zakupie ${o.min_qty} szt.` : "", E.requiresApp(o) ? o.requires : "", validText(o, true)].filter(Boolean);
  const brand = o.brand && !o.name.toLowerCase().includes(o.brand.toLowerCase()) ? ` ${o.brand}` : "";
  return `${o.name}${brand} — ${price} (${extra.join(", ")})`;
}

async function copyText(txt, msg = "Skopiowano listę zakupów") {
  let ok = true;
  try {
    await navigator.clipboard.writeText(txt);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = txt;
    onTop().append(ta);
    ta.select();
    ok = document.execCommand("copy");
    ta.remove();
  }
  toast(ok ? msg : "Nie udało się skopiować");
}

async function shareRecipe(id) {
  const r = state.data.recipes.find((x) => x.id === id);
  if (!r) return;
  const url = `${OS.shareBase()}#p/${encodeURIComponent(id)}`;
  const shared = await OS.share({ title: r.name, text: `${r.name} (${r.time} min) — przepis z Obiad z Promki`, url });
  if (!shared) copyText(`${r.name} (${r.time} min)\n${url}`, "Skopiowano link do przepisu");
}

// ------------------------------------------------------------------ lista zakupów planu
/** Wielkość opakowania. Sztuki policzone z wagi wychodzą ułamkowe (500 g cytryn to 4,2 szt.), więc wtedy to, co na etykiecie. */
const packSize = (pack, unit, offer) => (unit === "szt" && pack % 1 && offer?.package) || E.fmtQty(pack, unit);

function buyAmount(l) {
  const u = l.ing.unit;
  if (l.packs && l.pack) {
    if (l.piece || (u === "szt" && l.pack === 1)) return `${l.packs} szt.`;
    const size = packSize(l.pack, u, l.deal?.offer);
    return l.packs > 1 ? `${l.packs} × ${size}` : size;
  }
  return E.fmtQty(l.buyQty, u);
}

function groupByStore(lines) {
  const m = new Map();
  for (const l of lines) {
    const k = l.store || "";
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(l);
  }
  return [...m].sort((a, b) => (a[0] === "") - (b[0] === "") || (E.STORES[a[0]]?.name || "").localeCompare(E.STORES[b[0]]?.name || "", "pl"));
}

function buyHTML(l) {
  const o = l.deal?.offer;
  const uses = l.uses.slice(0, 3).map(slotShort).join(", ") + (l.uses.length > 3 ? ` +${l.uses.length - 3}` : "");
  return `<label class="buy">
    <input type="checkbox" data-line="${esc(l.key)}" ${state.ps.checked[l.key] ? "checked" : ""}>
    <span class="bt"><span class="bn">${esc(shortName(l.ing))}</span><span class="ba">${buyAmount(l)} · na: ${esc(uses)}</span>
      ${o ? `<span class="bo">${esc(o.name)} · ${offerPriceText(o)}${condTags(offerConditions(o))}</span>` : ""}</span>
    <span class="bp">${E.fmtPLN(l.pay)}</span>
  </label>`;
}

function tripHTML(t, i, all) {
  return `<section class="trip">
    <h3><span>${all.length > 1 ? `${i + 1}. zakupy` : "Zakupy"} · ${dayShort(t.date)}</span><small>${E.fmtPLN(t.pay)}</small></h3>
    ${groupByStore(t.lines).map(([st, ls]) => `<div class="shop-store">${st ? storeDot(st) : `<span class="storedot">${icon("basket")}Dowolny sklep</span>`}
      <small>${E.fmtPLN(ls.reduce((a, l) => a + l.pay, 0))}</small></div>${ls.map(buyHTML).join("")}`).join("")}
  </section>`;
}

/** Sklepy z promocjami, które planer pominął, bo dawały za małą oszczędność. */
function droppedStores(p) {
  const today = todayIso();
  return selectedStores().filter((s) => !p.allowedStores.includes(s) && state.data.offers.some((o) => o.store === s && E.notEnded(o, today)));
}

const leftText = (xs) => xs.map((x) => `${shortName(x.ing).toLowerCase()} ${E.fmtQty(x.ing.unit === "szt" ? Math.max(0.5, Math.round(x.qty * 2) / 2) : x.qty, x.ing.unit)}`).join(", ");

function listCount() {
  const p = state.plan;
  const n = p.shopping.filter((l) => state.ps.checked[l.key]).length;
  return `${n} z ${p.shopping.length} w koszyku`;
}

function renderList() {
  computePlan();
  const p = state.plan;
  const t = p.totals;
  const rest = t.till - t.cost;
  const dropped = droppedStores(p);
  const soon = p.leftovers.filter((x) => !x.keeps && x.value >= 0.3);
  const later = p.leftovers.filter((x) => x.keeps && x.value >= 0.3);
  const home = homeUse(p);
  $("#sheetBody").innerHTML = `
    <div class="sheet-top">
      <button class="close" id="closeSheet" aria-label="Zamknij">${icon("close")}</button>
      <span class="muted small" id="listCount">${listCount()}</span>
    </div>
    <h2 id="sheetTitle" class="sheet-h" tabindex="-1">Lista zakupów</h2>
    <p class="muted sheet-sub">Plan ${rangeText(p)} · ${posilki(t.meals)} · ${porcje(state.servings)}</p>
    <div class="summary">
      <div class="price-line" style="margin-top:0"><span class="price-big">${E.fmtPLN(t.till)}</span><span class="muted">razem przy kasie</span>
        ${t.saved > 0.05 ? `<span class="pill save">−${E.fmtPLN(t.saved)} dzięki promocjom</span>` : ""}</div>
      ${rest > 1 ? `<p class="muted small">Zjesz za ok. ${E.fmtPLN(t.cost)}, a za ok. ${E.fmtPLN(rest)} zostanie zapas na kolejne posiłki (lista na dole).</p>` : ""}
      ${p.trips.length > 1 ? `<p class="muted small">Świeże rzeczy kupisz później, żeby się nie zepsuły — stąd ${wyjscia(p.trips.length)} na zakupy.</p>` : ""}
      ${dropped.length ? `<p class="muted small">Pominięte sklepy: ${dropped.map((s) => E.STORES[s].name).join(", ")} — oszczędność byłaby tam za mała, żeby iść do kolejnego sklepu.</p>` : ""}
    </div>
    ${p.trips.map(tripHTML).join("")}
    ${home.used.length ? `<div class="sec-h"><span>Z domu — nie kupujesz</span><span>sprawdź, czy tyle masz</span></div><div class="pantry home">${home.used.map((x) => `<span>${icon("home")}${esc(leftText([x]))}</span>`).join("")}</div>` : ""}
    ${home.unused.length ? `<p class="muted small">${esc(homeUnusedText(home.unused))}</p>` : ""}
    ${p.pantryItems.length ? `<div class="sec-h"><span>Z szafki — sprawdź, czy masz</span></div><div class="pantry">${p.pantryItems.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : ""}
    ${soon.length || later.length ? `<div class="sec-h"><span>Zostanie po planie</span></div><div class="info-card left">
      ${soon.length ? `<p><b>Zjedz w kilka dni:</b> ${esc(leftText(soon))}</p>` : ""}
      ${later.length ? `<p><b>Poczeka na później:</b> ${esc(leftText(later))}</p>` : ""}</div>` : ""}
    <div class="sheet-actions">
      <button class="btn primary" id="copyList">${icon("copy")}Kopiuj listę</button>
      <button class="btn ghost" id="shareList">${icon("share")}Udostępnij</button>
    </div>`;
}

function planShoppingText() {
  const p = state.plan;
  let txt = `🛒 Plan ${rangeText(p)} (${dni(state.days)}, ${porcje(state.servings)})\nPrzy kasie ok. ${E.fmtPLN(p.totals.till)} · ${posilki(p.totals.meals)}\n`;
  p.trips.forEach((t, i) => {
    txt += `\n${p.trips.length > 1 ? `${i + 1}. zakupy` : "Zakupy"} ${dayShort(t.date)} (ok. ${E.fmtPLN(t.pay)}):\n`;
    for (const [st, ls] of groupByStore(t.lines)) {
      txt += `${st ? E.STORES[st].name : "Dowolny sklep"}:\n`;
      for (const l of ls) {
        const o = l.deal?.offer;
        txt += `${state.ps.checked[l.key] ? "✓" : "•"} ${shortName(l.ing)} — ${buyAmount(l)} (${E.fmtPLN(l.pay)})${o ? `\n   ↳ ${offerLine(o)}` : ""}\n`;
      }
    }
  });
  const home = homeUse(p);
  if (home.used.length) txt += `\nZ domu (nie kupujesz): ${leftText(home.used)}\n`;
  if (p.pantryItems.length) txt += `\nZ szafki (sprawdź): ${p.pantryItems.join(", ")}\n`;
  txt += "\nJadłospis:\n";
  for (const d of p.days) {
    if (d.past) continue;
    txt += `${dayShort(d.date)}: ${d.slots.filter((s) => s.recipe).map((s) => `${MEAL_NAME[s.meal]} — ${s.recipe.name}`).join("; ")}\n`;
  }
  return `${txt}\nObiad z Promki`;
}

function openList(push = true) {
  renderList();
  const dlg = $("#sheet");
  if (!dlg.open) {
    dlg.showModal();
    $("#sheetTitle").focus({ preventScroll: true }); // nie na „×”: bez obwódki na starcie, a czytnik ekranu zaczyna od tytułu
  }
  dlg.scrollTop = 0;
  if (push) history.pushState({ list: 1 }, "", "#lista");
}

function closeList() {
  const dlg = $("#sheet");
  if (dlg.open) dlg.close();
}

// ------------------------------------------------------------------ promocje
function renderDeals() {
  computeResult();
  const q = fold($("#dealSearch").value.trim());
  const all = $("#allFood").checked;
  const { ing, cats } = state.data;
  const list = state.data.offers.filter((o) =>
    E.validOn(o, state.date) && o.promo !== false && selectedStores().includes(o.store) &&
    (state.withApps || !E.requiresApp(o)) && (all || o.ingredient) &&
    (!q || fold(`${o.name} ${o.brand || ""} ${o.ingredient ? ing[o.ingredient].name : ""}`).includes(q)));
  if (!list.length) {
    const none = !state.data.offers.length;
    $("#deals").innerHTML = `<div class="empty"><b>${none ? "Brak danych o promocjach" : "Nic nie znaleziono"}</b>${none ? "Dane jeszcze się nie pobrały — zajrzyj do zakładki Info." : "Zmień wyszukiwanie, dzień albo sklepy w filtrach."}</div>`;
    return;
  }
  const groups = new Map();
  for (const o of list) {
    const cat = o.ingredient ? ing[o.ingredient].cat : "inne";
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(o);
  }
  // ile przepisów (przy obecnych filtrach) używa składnika: link „N przepisów” przy promocji
  const uses = new Map();
  for (const it of state.result.items) {
    for (const id of new Set(it.recipe.ingredients.filter((x) => !x.optional).map((x) => x.id))) uses.set(id, (uses.get(id) || 0) + 1);
  }
  let html = "";
  for (const cat of [...Object.keys(cats), "inne"]) {
    const g = groups.get(cat);
    if (!g) continue;
    g.sort((a, b) => (b.discount || 0) - (a.discount || 0) || (a.price || 99) - (b.price || 99));
    html += `<section class="group"><h3>${esc(cats[cat]?.name || "Inne spożywcze")} <small>${g.length}</small></h3>` + g.map((o) => {
      const conds = offerConditions(o);
      const n = o.ingredient ? uses.get(o.ingredient) || 0 : 0;
      return `<div class="deal">
        <div><div class="name">${esc(o.name)}${o.brand && !o.name.toLowerCase().includes(o.brand.toLowerCase()) ? ` <span class="muted">${esc(o.brand)}</span>` : ""}</div>
          <div class="sub2">${storeDot(o.store)}${o.package ? `<span>${esc(o.package)}</span>` : ""}<span>${validText(o)}</span>
          ${o.url ? `<a class="link" href="${esc(o.url)}" target="_blank" rel="noopener">gazetka ↗</a>` : ""}
          ${n ? `<button class="link linkbtn" data-recipes-for="${esc(o.ingredient)}">${icon("bowl")}${przepisy(n)}</button>` : ""}</div></div>
        <div class="pr">${o.price != null ? `<b>${E.fmtPLN(o.price)}${o.price_per === "kg" ? "<small>/kg</small>" : ""}</b>` : `<b style="font-size:14px">${esc(o.mechanic || "promo")}</b>`}${o.regular_price ? `<s>${E.fmtPLN(o.regular_price)}</s>` : ""}</div>
        ${o.discount || conds.length ? `<div class="tags">${o.discount ? `<span class="tag hot">−${o.discount}%</span>` : ""}${condTags(conds)}</div>` : ""}
      </div>`;
    }).join("") + "</section>";
  }
  $("#deals").innerHTML = html;
}

// ------------------------------------------------------------------ info
/** Nazwa gazetki bez powtórzeń: sklep i daty są obok, więc „Biedronka: Codziennie niskie ceny P - oferta od 10.12”
 *  → „Codziennie niskie ceny”, „Żabka: Gazetka promocyjna 02.12–15.12” → „Gazetka promocyjna”. */
function leafletTitle(t) {
  const s = String(t || "")
    .replace(/^[^:]{2,20}:\s*/, "") // „Biedronka: …”
    .replace(/\s*-?\s*(?:oferta\s+)?od\s+\d{1,2}\.\d{1,2}\.?$/i, "") // „… - oferta od 11.12”, „Gazetka Lidl od 10.12”
    .replace(/\s+\d{1,2}(?:\.\d{1,2})?\s*[–-]\s*\d{1,2}\.\d{1,2}(?:\.\d{2,4})?$/, "") // „… 7-13.12”, „… 02.12–15.12”
    .replace(/\s+\d{1,2}\.\d{1,2}$/, "") // „Od środy 9.12”
    .replace(/\bT\d{2}[A-Z]?\s+Food\s+\d{4}$/i, "spożywcza") // Netto „Gazetka T51A Food 2026”
    .replace(/\s+[A-ZĄĆĘŁŃÓŚŹŻ]$/, "") // ucięte przez sklep „… ceny P”
    .trim();
  return s.length >= 5 ? s : "Gazetka"; // „Biek” (ucięta nazwa) → „Gazetka”
}

function renderInfo() {
  const f = state.data.file;
  const st = f.stores || {};
  const when = f.generated_at ? new Date(f.generated_at).toLocaleString("pl-PL", { dateStyle: "medium", timeStyle: "short" }) : "jeszcze nie pobrano";
  const today = todayIso();
  const rows = Object.keys(E.STORES).map((id) => {
    const s = st[id];
    // gazetki, które już się skończyły (sklep wciąż je wystawia, np. „Festiwal wędlin” 8–9.12), chowamy
    const current = (s?.leaflets || []).filter((l) => E.notEnded(l, today));
    const n = state.data.offers.filter((o) => o.store === id && E.notEnded(o, today)).length;
    let badge = `<span class="badge manual">brak danych</span>`;
    let why = "";
    if (s?.error) {
      badge = `<span class="badge err">błąd pobierania</span>`;
      why = s.stale ? "Nie udało się pobrać nowej gazetki — pokazujemy wcześniej pobrane oferty." : "Nie udało się pobrać gazetki. Spróbujemy przy następnej aktualizacji.";
    } else if (current.length) badge = `<span class="badge">${oferty(n)}</span>`;
    else if (s?.mode === "manual") {
      badge = `<span class="badge manual">bez gazetki</span>`;
      why = "Ta sieć nie udostępnia gazetek automatycznie, więc na razie nie pokazujemy jej promocji.";
    } else if (s) {
      badge = `<span class="badge manual">${s.leaflets?.length ? "brak aktualnych gazetek" : "brak gazetek"}</span>`;
    }
    // Gdy laptop z modelem jest wyłączony, GitHub odświeża tylko część sklepów (pipeline/run.py: checked sklepu)
    if (!why && s?.mode === "auto" && s.checked && s.checked.slice(0, 10) < (f.generated_at || "").slice(0, 10)) {
      why = `Ostatnio sprawdzone ${ddmm(s.checked)} — nowszej gazetki tego sklepu możemy jeszcze nie mieć.`;
    }
    const lfs = current.map((l) => `<small>${icon("leaflet")}${l.url ? `<a class="link" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(leafletTitle(l.title))}</a>` : esc(leafletTitle(l.title))} · ${ddmm(l.valid_from)}–${ddmm(l.valid_to)}</small>`).join("");
    return `<div class="src"><div class="st">${storeDot(id)}${badge}</div>${lfs}${why ? `<small>${why}</small>` : ""}</div>`;
  }).join("");
  $("#info").innerHTML = `
    <div class="info-card"><h3>Jak to działa?</h3>
      <p>Codziennie pobieramy aktualne gazetki sklepów, odczytujemy z nich ceny produktów spożywczych i dopasowujemy je do ${state.data.recipes.length} szybkich przepisów (maks. 60 minut): śniadań, obiadów i kolacji.</p>
      <p>W ustawieniach planu wybierz, na ile dni (od 1 do 7) i które posiłki planujesz, dietę i sprzęt, który masz (kuchenka, piekarnik, mikrofalówka, airfryer). Dieta „Owoce morza” daje obiady i kolacje z krewetkami, kalmarami, mrożoną mieszanką albo paluszkami surimi (przydaje się, gdy są w promocji), a śniadania zostają zwykłe. Plan dobiera dania z promocji tak, żeby resztki z jednego posiłku poszły do następnego, i liczy jedną listę zakupów — świeże rzeczy na później, żeby się nie zepsuły.</p>
      <p>Dotknij nazwy dania, żeby zobaczyć składniki, ceny i przepis. „Inny przepis” wymienia jedno danie, „Nowy plan” losuje cały plan od nowa.</p>
      <p>Dania oznaczone „trend” to nasze wersje przepisów popularnych na TikToku i Instagramie, przerobione na składniki z polskich dyskontów; w opisie dania jest krótko, na czym polega trend. Wszystkie znajdziesz w zakładce Przepisy pod przyciskiem „Trendy”.</p>
      <p>Przepis, który Ci smakował, dodaj do ulubionych (przycisk „Do ulubionych” pod przepisem). Ulubione zostają na tym telefonie, w zakładce Przepisy są pod przyciskiem „Ulubione”, a plan wybiera je trochę częściej.</p>
      <p>Czego nie jesz, zaznacz w ustawieniach planu w „Nie jem”: całe grupy (grzyby, ryby, owoce morza, wieprzowina, nabiał, jajka, gluten, orzechy, soja) albo pojedyncze składniki. Plan i lista przepisów pomijają wtedy dania, które je zawierają; składnik opcjonalny możesz po prostu pominąć. Przy alergii zawsze czytaj etykiety — przyprawy, kostki rosołowe, sosy i gotowe produkty mogą mieć alergeny, których nie widać w nazwie.</p>
      <p>Co już masz, zaznacz w „Mam w domu” (ryż, makaron, jajka, kurczak…). Plan najpierw dobiera dania z tych rzeczy — świeże, jak mięso czy mleko, na pierwsze dni — i nie dopisuje ich do listy zakupów. Zakładamy typową ilość (np. 1 kg ryżu, 10 jajek, 500 g kurczaka); na liście zakupów zobaczysz, ile wziąć z domu, a gdy zabraknie, plan dokupi resztę.</p>
      <p>Przy każdym daniu podajemy kalorie i białko na porcję, a w planie także kalorie na cały dzień. W zakładce Przepisy przycisk „Dużo białka” pokazuje dania z co najmniej ${E.HIGH_PROTEIN.grams} g białka na porcję, w których białko daje co najmniej ${Math.round(E.HIGH_PROTEIN.share * 100)}% kalorii — przydaje się, gdy trenujesz.</p></div>
    <div class="info-card"><h3>Źródła promocji</h3><p class="muted" style="font-size:13px">Ostatnia aktualizacja: ${esc(when)}</p>${rows}</div>
    <div class="info-card"><h3>Dobrze wiedzieć</h3><ul>
      <li>Ceny z gazetek Biedronki, Lidla i Żabki odczytuje automatycznie model AI z obrazów stron — może się pomylić. Netto, Aldi i Dino podają ceny wprost na swoich stronach (warunki promocji Dino, np. „przy zakupie 3 szt.”, też odczytujemy z obrazu strony). Przed zakupem rzuć okiem na gazetkę (link przy każdej promocji).</li>
      <li>Część promocji wymaga aplikacji sklepu lub zakupu kilku sztuk — oznaczamy to przy cenie. Możesz je wyłączyć w filtrach.</li>
      <li>Ceny regularne składników są orientacyjne (dyskonty, grudzień 2026). Przyprawy, olej, mąkę i sól traktujemy jak zapas z szafki. Czajnik, garnek i patelnię zakładamy w każdym planie.</li>
      <li>Kalorie i białko są przybliżone: liczymy je z tabel wartości odżywczych dla składników (bez dodatków opcjonalnych) i z oleju, mąki czy miodu z szafki — tyle, ile podaje przepis, a gdy nie podaje, typową ilość (np. ok. 7 g oleju na porcję). Konkretne produkty mogą się różnić, więc przy diecie sprawdzaj etykiety.</li>
      <li>Ceny mogą się różnić w zależności od regionu i sklepu. Aplikacja nie jest powiązana z żadną siecią handlową.</li></ul></div>
    <div class="info-card"><h3>Prywatność i kontakt</h3>
      <p>Nie zakładasz konta i nic o Tobie nie zbieramy. Ustawienia, plan, lista zakupów i ulubione zostają w ${OS.NATIVE ? "Twoim telefonie" : "tej przeglądarce"}.</p>
      <p><a class="link" href="${esc(OS.page("prywatnosc.html"))}" target="_blank" rel="noopener">Polityka prywatności</a> · <a class="link" href="${esc(OS.page("pomoc.html"))}" target="_blank" rel="noopener">Pomoc i kontakt</a></p>
      ${OS.versionText() ? `<p class="muted small">${esc(OS.versionText())}</p>` : ""}</div>
    ${OS.NATIVE || standalone() ? "" : `<div class="info-card"><h3>Na telefonie jak aplikacja</h3>
      ${installEvt ? `<p><button class="btn primary" id="installApp">${icon("download")}Zainstaluj aplikację</button></p>` : ""}
      <p>iPhone: Safari → <b>Udostępnij</b> → <b>Do ekranu początkowego</b>. Android: Chrome → menu ⋮ → <b>Zainstaluj aplikację</b>.</p></div>`}`;
}

// ------------------------------------------------------------------ filtry
function pressed(sel, isOn) {
  $$(sel).forEach((b) => { const v = isOn(b); b.classList.toggle("on", v); b.setAttribute("aria-pressed", String(v)); });
}

function renderFilters() {
  const counts = {};
  for (const o of state.data.offers) if (E.validOn(o, state.date) && o.ingredient && o.promo !== false) counts[o.store] = (counts[o.store] || 0) + 1;
  // liczba przy sklepie = promocje na wybrany dzień; sieci bez promocji tego dnia idą na koniec. Gdy wybrana jest tylko
  // sieć, której gazetki dziś nie ma, zostaje widoczna: inaczej nie byłoby widać, skąd brak promocji w planie
  const live = liveStores();
  const ids = [...live, ...(live.some((id) => state.stores.includes(id)) ? [] : state.stores.filter((id) => !live.includes(id)))]
    .sort((a, b) => (counts[b] ? 1 : 0) - (counts[a] ? 1 : 0));
  $("#storeChips").innerHTML = ids.map((id) => [id, E.STORES[id]]).map(([id, s]) =>
    `<button class="chip ${state.stores.includes(id) ? "on" : ""} ${counts[id] ? "" : "nodata"}" data-store="${id}" aria-pressed="${state.stores.includes(id)}"
      title="${counts[id] ? `${promocje(counts[id])} na ${dayShort(state.date)}` : "Brak promocji z tej sieci na ten dzień"}"><i style="background:${s.color}"></i>${s.name} <small>${counts[id] || 0}</small></button>`).join("");
  pressed("#mealChips [data-meal]", (b) => state.meals.includes(b.dataset.meal));
  pressed("#equipChips [data-eq]", (b) => state.equip.includes(b.dataset.eq));
  pressed("#daysSeg button", (b) => Number(b.dataset.v) === state.days);
  pressed("#fromSeg button", (b) => Number(b.dataset.v) === state.from);
  pressed("#dietSeg button", (b) => b.dataset.v === state.diet);
  pressed("#timeSeg button", (b) => Number(b.dataset.v) === state.maxTime);
  $("#servingsOut").textContent = state.servings;
  $("#appsToggle").checked = state.withApps;
  $("#filtersDot").hidden = !filtersChanged();
  show("#resetFiltersPanel", filtersChanged());
  renderNoEat();
  OS.settings($("#nativeRow")); // aplikacja ze sklepu: przypomnienia
}

/** „Nie jem”: grupy (contains w ingredients.json), a pod „Pojedyncze składniki” wszystkie składniki według kategorii. */
function renderNoEat() {
  const defs = state.data.contains;
  const chip = (attr, id, label, on, via = "") =>
    `<button class="chip no ${on ? "on" : ""} ${via ? "via" : ""}" ${attr}="${esc(id)}" aria-pressed="${on}"${via ? ` aria-disabled="true" title="${esc(via)}"` : ""}>${on ? icon("close") : ""}${esc(label)}</button>`;
  $("#noEatChips").innerHTML = Object.entries(defs).map(([id, g]) => chip("data-noeat", id, g.name, state.noEat.includes(id))).join("");
  const ex = exclusion();
  // składnik z zaznaczonej grupy jest wykluczony przez grupę: pokazujemy go jako zaznaczony, ale odznacza się grupę
  $("#noEatIngs").innerHTML = Object.entries(state.data.cats).map(([cat, c]) => {
    const xs = state.data.ingredients.filter((i) => i.cat === cat);
    if (!xs.length) return "";
    return `<div class="ig"><span class="ig-h">${esc(c.name)}</span><div class="chips">${xs.map((i) => {
      const own = state.noEatIng.includes(i.id);
      const groups = own ? [] : (i.contains || []).filter((g) => state.noEat.includes(g) && defs[g]).map((g) => defs[g].name);
      const via = own || !ex.ids.has(i.id) || !groups.length ? ""
        : `${shortName(i)}: ${groups.length > 1 ? `w grupach „${groups.join("”, „")}” — odznacz je wyżej` : `w grupie „${groups[0]}” — odznacz ją wyżej`}`;
      return chip("data-noeat-ing", i.id, shortName(i), own || Boolean(via), via);
    }).join("")}</div></div>`;
  }).join("");
  const n = state.noEatIng.filter((id) => state.data.ing[id]).length;
  $("#noEatIngN").textContent = n ? `· ${n}` : "";
  show("#noEatClear", noEatOn());
  renderHome();
}

// „Mam w domu”: najczęstsze rzeczy na wierzchu, pozostałe składniki pod „Inne składniki” według kategorii
const HOME_QUICK = ["ryz", "makaron", "kasza_gryczana", "platki_owsiane", "ziemniaki", "cebula", "czosnek", "jajka", "mleko", "maslo", "ser_zolty", "pomidory_puszka"];
function renderHome() {
  const chip = (i) => {
    const on = state.home.includes(i.id);
    return `<button class="chip have ${on ? "on" : ""}" data-home="${esc(i.id)}" aria-pressed="${on}">${on ? icon("check") : ""}${esc(shortName(i))}</button>`;
  };
  $("#homeChips").innerHTML = HOME_QUICK.map((id) => state.data.ing[id]).filter(Boolean).map(chip).join("");
  $("#homeIngs").innerHTML = Object.entries(state.data.cats).map(([cat, c]) => {
    const xs = state.data.ingredients.filter((i) => i.cat === cat && !HOME_QUICK.includes(i.id));
    return xs.length ? `<div class="ig"><span class="ig-h">${esc(c.name)}</span><div class="chips">${xs.map(chip).join("")}</div></div>` : "";
  }).join("");
  const more = state.home.filter((id) => state.data.ing[id] && !HOME_QUICK.includes(id)).length;
  $("#homeIngN").textContent = more ? `· ${more}` : "";
  show("#homeClear", state.home.length > 0);
}

function resetFilters() {
  Object.assign(state, { ...DEFAULTS, stores: Object.keys(E.STORES), meals: [...DEFAULTS.meals], equip: [...DEFAULTS.equip] });
  savePrefs();
  renderAll();
  toast("Przywrócono domyślne ustawienia");
}

/** Panel ustawień jest na górze strony. Czy widać choć jego kawałek pod nagłówkiem? */
const filtersSeen = () => !$("#filters").hidden && $("#filters").getBoundingClientRect().bottom > $(".top").getBoundingClientRect().bottom;

function openFilters() {
  $("#filters").hidden = false;
  $("#filtersBtn").setAttribute("aria-expanded", "true");
  window.scrollTo({ top: 0 });
}

function closeFilters() {
  const seen = filtersSeen();
  $("#filters").hidden = true;
  $("#filtersBtn").setAttribute("aria-expanded", "false");
  if (seen) window.scrollTo({ top: 0 }); // plan od początku, a nie od środka
}

function renderSubtitle() {
  const n = E.indexOffers(E.offersForDate(offersNow(), todayIso(), { stores: selectedStores(), withApps: state.withApps }), state.data.ing).size;
  $("#subtitle").textContent = n ? `${skladniki(n)} dziś taniej · do ${state.maxTime} min` : "tanio · do 60 minut · z gazetek";
}

function renderAll() {
  renderFilters();
  const dated = state.tab === "recipes" || state.tab === "deals";
  show("#dates", dated);
  if (dated) renderDates();
  if (state.tab === "plan") renderPlan();
  if (state.tab === "recipes") renderRecipes();
  if (state.tab === "deals") renderDeals();
  if (state.tab === "info") renderInfo();
  renderSubtitle();
}

function setTab(tab) {
  if (tab !== state.tab && state.focus) {
    state.focus = null;
    if (location.hash.startsWith("#p/")) history.replaceState(null, "", location.pathname);
  }
  state.tab = tab;
  for (const v of ["plan", "recipes", "deals", "info"]) $(`#view-${v}`).hidden = v !== tab;
  $$(".tabbar button").forEach((b) => {
    b.classList.toggle("on", b.dataset.tab === tab);
    b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false");
  });
  renderAll();
  window.scrollTo({ top: 0 });
}

/** Przepis z linku (#p/<id>): zakładka Przepisy, przepis na górze i rozwinięty. */
function focusRecipe(id) {
  if (!state.data.recipes.some((r) => r.id === id)) {
    toast("Nie znaleziono tego przepisu");
    history.replaceState(null, "", location.pathname);
    return;
  }
  state.query = "";
  state.queryIng = null;
  if ($("#recipeSearch")) $("#recipeSearch").value = "";
  if (state.tab === "recipes") {
    state.focus = id;
    renderAll();
  } else {
    // focus dopiero po zmianie zakładki: setTab z ustawionym focusem czyści go i zdejmuje #p/ z adresu
    state.focus = null;
    state.tab = "";
    setTab("recipes");
    state.focus = id;
    renderRecipes();
  }
  requestAnimationFrame(() => {
    measureBars();
    $(`[data-row="rec:${CSS.escape(id)}"]`)?.scrollIntoView({ block: "start" });
  });
}

/** Wysokość nagłówka i paska dni dla stylów: przy większej czcionce telefonu rosną, a pod nimi przyklejają się kolejne. */
function measureBars() {
  for (const [name, sel] of [["--top-h", ".top"], ["--dates-h", "#dates"]]) {
    const h = Math.floor($(sel)?.getBoundingClientRect().height || 0);
    if (h) document.documentElement.style.setProperty(name, `${h}px`);
  }
}

/** Przycisk „Wstecz” w aplikacji na Androida: zamyka listę, potem ustawienia, potem wraca do planu; false = wyjście. */
function goBack() {
  if ($("#sheet").open) history.back();
  else if (!$("#filters").hidden) closeFilters();
  else if (state.tab !== "plan") setTab("plan");
  else return false;
  return true;
}

/** Skrót z ikony albo dotknięte powiadomienie (aplikacja ze sklepu): „lista”, „plan”, „przepisy”, „promocje”. */
function openView(name) {
  if ($("#sheet").open) { if (name === "lista") return; history.back(); }
  setTab(TABS[name] || "plan");
  if (name === "lista") openList();
}

// ------------------------------------------------------------------ zdarzenia
/** Zmiana ustawienia: zapis, nowe liczenie, ponowne rysowanie. */
function changed() {
  savePrefs();
  renderAll();
}

function bind() {
  $("#dates").addEventListener("click", (e) => {
    const b = e.target.closest(".day");
    if (!b) return;
    state.date = b.dataset.date;
    renderAll();
  });
  // otwarty panel, którego nie widać (strona przewinięta niżej), przycisk pokazuje, zamiast po cichu zamknąć
  $("#filtersBtn").addEventListener("click", () => (filtersSeen() ? closeFilters() : openFilters()));
  $("#storeChips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-store]");
    if (!b) return;
    const id = b.dataset.store;
    state.stores = state.stores.includes(id) ? state.stores.filter((s) => s !== id) : [...state.stores, id];
    if (!liveStores().some((s) => state.stores.includes(s))) state.stores = [...state.stores, id]; // ostatniego sklepu nie da się wyłączyć
    changed();
  });
  $("#mealChips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-meal]");
    if (!b) return;
    const m = b.dataset.meal;
    if (state.meals.includes(m) && state.meals.length === 1) return toast("Zostaw co najmniej jeden posiłek");
    state.meals = MEALS.filter((x) => (x === m ? !state.meals.includes(m) : state.meals.includes(x)));
    changed();
  });
  $("#equipChips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-eq]");
    if (!b) return;
    const x = b.dataset.eq;
    state.equip = EQUIP.filter((y) => (y === x ? !state.equip.includes(x) : state.equip.includes(y)));
    if (!state.equip.length) toast("Bez sprzętu: tylko dania bez gotowania (czajnik zostaje)");
    changed();
  });
  for (const [sel, key, num] of [["#daysSeg", "days", true], ["#fromSeg", "from", true], ["#dietSeg", "diet", false], ["#timeSeg", "maxTime", true]]) {
    $(sel).addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      state[key] = num ? Number(b.dataset.v) : b.dataset.v;
      changed();
    });
  }
  $("#servingsStep").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    state.servings = Math.min(MAX_SERVINGS, Math.max(1, state.servings + Number(b.dataset.d)));
    changed();
  });
  $("#appsToggle").addEventListener("change", (e) => {
    state.withApps = e.target.checked;
    changed();
  });
  // „Nie jem”: grupa albo pojedynczy składnik; plan wybiera od nowa tylko dania, które teraz nie pasują
  $("#noEatChips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-noeat]");
    if (!b) return;
    const g = b.dataset.noeat;
    state.noEat = state.noEat.includes(g) ? state.noEat.filter((x) => x !== g) : [...state.noEat, g];
    changed();
  });
  $("#noEatIngs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-noeat-ing]");
    if (!b) return;
    if (b.getAttribute("aria-disabled") === "true") return toast(b.title);
    const id = b.dataset.noeatIng;
    state.noEatIng = state.noEatIng.includes(id) ? state.noEatIng.filter((x) => x !== id) : [...state.noEatIng, id];
    changed();
  });
  on("#noEatClear", "click", () => {
    state.noEat = [];
    state.noEatIng = [];
    changed();
    toast("Wyczyszczono „Nie jem”");
  });
  // „Mam w domu”: plan od dziś wybiera dania od nowa (homeChanged), żeby najpierw zużyć to, co masz
  const homeClick = (e) => {
    const b = e.target.closest("[data-home]");
    if (!b) return;
    const id = b.dataset.home;
    const on = !state.home.includes(id);
    state.home = on ? [...state.home, id] : state.home.filter((x) => x !== id);
    homeChanged();
    toast(on ? `${shortName(state.data.ing[id])}: plan najpierw zużyje to, co masz` : `${shortName(state.data.ing[id])}: usunięto z „Mam w domu”`);
  };
  on("#homeChips", "click", homeClick);
  on("#homeIngs", "click", homeClick);
  on("#homeClear", "click", () => {
    state.home = [];
    homeChanged();
    toast("Wyczyszczono „Mam w domu”");
  });
  on("#filtersDone", "click", () => {
    closeFilters();
    $("#filtersBtn").focus();
  });
  on("#resetFiltersPanel", "click", resetFilters);
  on("#recipeSearch", "input", (e) => {
    state.query = e.target.value;
    state.queryIng = null;
    state.focus = null;
    renderRecipes();
  });
  on("#recQuick", "click", (e) => {
    const b = e.target.closest("[data-quick]");
    if (!b) return;
    // „Ulubione”, „Trendy” albo „Dużo białka” (jedno naraz); działa razem z wyszukiwarką: „makaron” + Trendy = makarony z trendów
    state.quick = state.quick === b.dataset.quick ? "" : b.dataset.quick;
    state.focus = null;
    renderRecipes();
  });
  document.addEventListener("click", (e) => {
    const row = e.target.closest(".meal-row");
    if (row && row.closest("[data-row]")) return toggleRow(row.closest("[data-row]"));
    const step = e.target.closest("[data-step]");
    if (step) {
      const set = state.done.get(step.dataset.rid) || new Set();
      const i = Number(step.dataset.step);
      if (set.has(i)) set.delete(i);
      else set.add(i);
      state.done.set(step.dataset.rid, set);
      step.classList.toggle("done", set.has(i));
      OS.tap();
      return;
    }
    const swap = e.target.closest("[data-swap]");
    if (swap) return swapMeal(swap.dataset.swap);
    const fav = e.target.closest("[data-fav]");
    if (fav) return toggleFav(fav.dataset.fav);
    const share = e.target.closest("[data-share]");
    if (share) return shareRecipe(share.dataset.share);
    const copyRec = e.target.closest("[data-copy-recipe]");
    if (copyRec) {
      const it = recItem(copyRec.dataset.copyRecipe);
      if (it) copyText(recipeShoppingText(it));
      return;
    }
    if (e.target.closest("#openList")) return openList();
    if (e.target.closest("#newPlan")) return newPlan();
    if (e.target.closest("#editPlan")) return openFilters();
    if (e.target.closest("#more")) {
      state.showAll = true;
      return renderRecipes();
    }
    if (e.target.closest("#resetFilters")) return resetFilters();
    const forIng = e.target.closest("[data-recipes-for]");
    if (forIng) {
      // z promocji do przepisów z tym składnikiem
      const id = forIng.dataset.recipesFor;
      state.query = shortName(state.data.ing[id]);
      state.queryIng = id;
      if ($("#recipeSearch")) $("#recipeSearch").value = state.query;
      setTab("recipes");
      return;
    }
    if (e.target.closest("#installApp") && installEvt) {
      installEvt.prompt();
      installEvt.userChoice.finally(() => { installEvt = null; renderInfo(); });
    }
  });
  // kroki przepisu da się odhaczać z klawiatury (Enter lub spacja)
  document.addEventListener("keydown", (e) => {
    const step = e.target.closest?.("[data-step]");
    if (step && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); step.click(); }
  });
  $(".tabbar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) setTab(b.dataset.tab);
  });
  $("#dealSearch").addEventListener("input", renderDeals);
  $("#allFood").addEventListener("change", renderDeals);

  const dlg = $("#sheet");
  dlg.addEventListener("click", async (e) => {
    if (e.target === dlg || e.target.closest("#closeSheet")) return history.back();
    if (e.target.closest("#copyList")) return copyText(planShoppingText());
    if (e.target.closest("#shareList")) {
      const txt = planShoppingText();
      if (!(await OS.share({ title: "Lista zakupów — Obiad z Promki", text: txt }))) copyText(txt);
    }
  });
  dlg.addEventListener("change", (e) => {
    const cb = e.target.closest("[data-line]");
    if (!cb) return;
    if (cb.checked) state.ps.checked[cb.dataset.line] = true;
    else delete state.ps.checked[cb.dataset.line];
    saveJSON(PLAN_KEY, state.ps);
    $("#listCount").textContent = listCount();
    OS.tap();
    OS.planChanged(state.plan, state.ps.checked);
  });
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); history.back(); });
  window.addEventListener("popstate", () => {
    if (location.hash === "#lista") return openList(false);
    closeList();
    const m = location.hash.match(/^#p\/(.+)$/);
    if (m) focusRecipe(decodeURIComponent(m[1]));
  });
  // Aplikacja wraca z tła (telefon trzyma ją otwartą godzinami): po północy przechodzimy na nowy dzień
  // (minione posiłki, koniec planu), a po pół godzinie pobieramy świeże dane (nowe gazetki ok. 9:30).
  const refresh = async (maxAge) => {
    if (document.hidden) return;
    let dirty = false;
    if (state.date < todayIso()) { state.date = todayIso(); dirty = true; }
    if (state.plan && state.plan.today !== todayIso()) dirty = true;
    if (Date.now() - state.loadedAt > maxAge) {
      try { state.data = await loadData(); state.loadedAt = Date.now(); dirty = true; } catch { /* offline: zostają dane z pamięci */ }
    }
    if (!dirty) return;
    renderAll();
    if ($("#sheet").open) renderList();
  };
  document.addEventListener("visibilitychange", () => refresh(30 * 60 * 1000));
  window.addEventListener("online", () => refresh(60 * 1000)); // start bez internetu: świeże oferty, gdy wróci
  // Aplikacja ze sklepu: nowsze dane dotarły po czasie (platform.js). Dania zostają, zmieniają się ceny. Tylko plan
  // ułożony przed chwilą ze starych promocji (stale), którego nikt nie ruszał, układamy od nowa.
  window.addEventListener("ozp-dane", (e) => {
    const ps = state.ps;
    if (e.detail?.stale && state.newPlan && ps && !Object.keys(ps.checked).length && !Object.keys(ps.skip).length) ps.slots = {};
    state.loadedAt = 0; // w tle refresh nic nie robi: dane wejdą po powrocie na ekran
    refresh(0);
  });
  if (window.ResizeObserver) {
    const bars = new ResizeObserver(measureBars);
    for (const el of [$(".top"), $("#dates")]) if (el) bars.observe(el);
  }
  window.addEventListener("beforeinstallprompt", (e) => { installEvt = e; if (state.tab === "info") renderInfo(); });
  window.addEventListener("appinstalled", () => { installEvt = null; if (state.tab === "info") renderInfo(); });
}

// ------------------------------------------------------------------ start
async function start() {
  window.__ozp = true; // moduły się wczytały: zapasowy skrypt z index.html nie jest potrzebny
  const box = $("#planHead") || $("main") || document.body;
  // index.html z innej wersji niż app.js (np. jeden z pamięci telefonu, drugi z sieci)
  if (document.body.dataset.v !== String(API) || !$("#planHead")) return heal(box);
  box.innerHTML = `<div class="skeleton" aria-label="Wczytywanie"></div>`;
  try {
    state.data = await loadData();
    state.loadedAt = Date.now();
  } catch (e) {
    console.error(e);
    // bez sieci i bez kopii w pamięci telefonu (pierwsze uruchomienie offline)
    $("#planHead").innerHTML = `<div class="empty"><b>Nie udało się wczytać danych</b>Sprawdź połączenie z internetem i spróbuj ponownie.
      <div><button class="btn primary" id="retry" style="margin-top:14px;flex:none">${icon("refresh")}Spróbuj ponownie</button></div></div>`;
    $("#retry").addEventListener("click", () => location.reload());
    window.addEventListener("online", () => location.reload(), { once: true });
    return;
  }
  if (!(await versionOk())) return heal(box);
  try { sessionStorage.removeItem("ozp-heal"); } catch { /* tryb prywatny */ }
  bind();
  // skrót z ikony aplikacji (manifest „shortcuts”): ?tab=promocje / ?tab=przepisy; potem czyścimy adres
  const tab = TABS[new URLSearchParams(location.search).get("tab")];
  if (location.search) history.replaceState(null, "", location.pathname + location.hash);
  state.tab = "";
  const m = location.hash.match(/^#p\/(.+)$/);
  if (m) focusRecipe(decodeURIComponent(m[1]));
  else setTab(tab || "plan");
  if (location.hash === "#lista") {
    // pod spodem plan, żeby „wstecz” zamykało listę
    history.replaceState(null, "", location.pathname);
    history.pushState({ list: 1 }, "", "#lista");
    openList(false);
  }
  OS.start({ back: goBack, open: openView, toast });
  if (!OS.NATIVE && "serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

start();
