import {
  STORES, suggest, priceRecipe, offersForDate, indexOffers, shoppingList, checkoutCost, fmtPLN, fmtQty, isoDate, requiresApp, validOn,
  notEnded,
} from "./engine.js";
// Importujemy z engine.js tylko to, co już było w poprzedniej wersji: przy wolnej sieci service worker może
// podać nowy app.js ze starym engine.js z pamięci, a brakujący import zatrzymałby całą aplikację.

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
/** Podpina zdarzenie, jeśli element jest na stronie (stary index.html z pamięci może go jeszcze nie mieć). */
const on = (sel, ev, fn) => $(sel)?.addEventListener(ev, fn);
const show = (sel, visible) => { const el = $(sel); if (el) el.hidden = !visible; };
const text = (sel, t) => { const el = $(sel); if (el) el.textContent = t; };
/** Polska odmiana: plural(1, "przepis", "przepisy", "przepisów") → "1 przepis"; 3 i 22 → „przepisy”; 5, 12–14, 112 → „przepisów”. */
function plural(n, one, few, many) {
  const a = Math.abs(n);
  const word = a === 1 ? one : a % 10 >= 2 && a % 10 <= 4 && (a % 100 < 12 || a % 100 > 14) ? few : many;
  return `${n} ${word}`;
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/g, "l");
const WD = ["ndz", "pon", "wt", "śr", "czw", "pt", "sob"];
const ddmm = (iso) => `${+iso.slice(8, 10)}.${iso.slice(5, 7)}`;
const DIET = { mieso: "mięsne", wege: "wege", ryba: "ryba" };
const porcje = (n) => plural(n, "porcja", "porcje", "porcji");
/** "1 oferta", "443 oferty", "551 ofert". */
const oferty = (n) => plural(n, "oferta", "oferty", "ofert");
const przepisy = (n) => plural(n, "przepis", "przepisy", "przepisów");
const promocje = (n) => plural(n, "promocja", "promocje", "promocji");
const skladniki = (n) => plural(n, "składnik", "składniki", "składników");
/** Krótka nazwa składnika: „Filet z piersi kurczaka lub indyka” → „Filet z piersi kurczaka”. */
const shortName = (ing) => ing.name.split(" (")[0].split(" lub ")[0].split(" / ")[0];
const todayIso = () => isoDate(new Date());
const dayWord = (iso) => (iso === todayIso() ? "dziś" : ddmm(iso));
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
/** "tylko 9.12" / "tylko 2.12, 9.12" / "7.12–13.12" albo w wersji krótkiej "do 13.12". */
const validText = (o, short = false) =>
  o.days?.length ? `tylko ${o.days.map(ddmm).join(", ")}`
    : o.valid_from === o.valid_to ? `tylko ${ddmm(o.valid_from)}`
      : short ? `do ${ddmm(o.valid_to)}` : `${ddmm(o.valid_from)}–${ddmm(o.valid_to)}`;

// Ikony interfejsu: obrys w kolorze tekstu. Emoji zostają tylko przy jedzeniu (dania, kategorie produktów).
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
};
const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const PREF_KEY = "ozp-prefs-v1";
// Sklepy z pierwszej wersji aplikacji: kto zapisał filtry wcześniej, dostaje później dodane sieci od razu zaznaczone.
const FIRST_STORES = ["biedronka", "lidl", "kaufland", "stokrotka", "auchan", "zabka"];
const DEFAULTS = { stores: Object.keys(STORES), meal: "", maxTime: 60, diet: "", servings: 2, withApps: true };
const state = {
  ...DEFAULTS, ...withNewStores(loadPrefs()), date: isoDate(new Date()), pick: 0, showAll: false, tab: "ideas", data: null, result: null,
  query: "", queryIng: null, loadedAt: 0,
};
const sheet = { recipe: null, store: "mix", servings: 2, done: new Set() };
const MAX_SERVINGS = 8;
let installEvt = null; // Android/Chrome: zdarzenie „można zainstalować”, przycisk w zakładce Info

function loadPrefs() {
  try { return JSON.parse(localStorage.getItem(PREF_KEY)) || {}; } catch { return {}; }
}
function withNewStores(p) {
  if (!Array.isArray(p.stores)) return p;
  const known = Array.isArray(p.known) ? p.known : FIRST_STORES;
  const added = Object.keys(STORES).filter((s) => !known.includes(s) && !p.stores.includes(s));
  return { ...p, stores: [...p.stores, ...added] };
}
function savePrefs() {
  const { stores, meal, maxTime, diet, servings, withApps } = state;
  const known = Object.keys(STORES);
  try { localStorage.setItem(PREF_KEY, JSON.stringify({ stores, meal, maxTime, diet, servings, withApps, known })); } catch { /* tryb prywatny */ }
}
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.hidden = true), 2200);
}
const storeDot = (id) => `<span class="storedot"><i style="background:${STORES[id]?.color || "#999"}"></i>${esc(STORES[id]?.name || id)}</span>`;

// Zdjęcia dań (poglądowe, z AI; robi je tools/zdjecia_dan.py): duże w karcie dnia i w przepisie,
// kwadratowe na liście. Danie bez zdjęcia dostaje emoji (tak samo, gdy obrazek się nie wczyta).
const dishEmoji = (r) => `<div class="emoji" aria-hidden="true">${esc(r.emoji || "🍽️")}</div>`;
function dishPhoto(r, cls, { small = false, first = false } = {}) {
  if (!state.data.photos.has(r.id)) return "";
  const [w, h] = small ? [192, 192] : [960, 528];
  return `<img class="${cls}" src="img/dania/${encodeURIComponent(r.id)}${small ? "-m" : ""}.webp" width="${w}" height="${h}" alt=""
    data-emoji="${esc(r.emoji || "🍽️")}" decoding="async" ${first ? 'fetchpriority="high"' : 'loading="lazy"'}>`;
}

// ------------------------------------------------------------------ dane
async function loadData() {
  const get = (u) => fetch(u, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(u); return r.json(); });
  const [rec, ing, off, ph] = await Promise.all([
    get("data/recipes.json"), get("data/ingredients.json"),
    get("data/offers.json").catch(() => ({ offers: [], stores: {}, generated_at: null })),
    get("data/photos.json").catch(() => ({ ids: [] })),
  ]);
  const ingMap = Object.fromEntries(ing.items.map((i) => [i.id, i]));
  return {
    recipes: rec.recipes, ingredients: ing.items, cats: ing.categories,
    ing: ingMap, file: off, offers: off.offers || [],
    photos: new Set(ph.ids || []),
    // tekst do wyszukiwarki przepisów: nazwa + składniki + tagi + posiłek + dieta, bez polskich znaków,
    // same słowa rozdzielone spacją (szukamy od początku słowa)
    hay: new Map(rec.recipes.map((r) => [r.id, ` ${fold([r.name, ...r.ingredients.map((x) => ingMap[x.id]?.name || x.id),
      ...(r.tags || []), ...r.meal, DIET[r.diet] || ""].join(" ")).replace(/[^a-z0-9]+/g, " ")}`])),
  };
}

function selectedStores() {
  return state.stores.length ? state.stores : Object.keys(STORES);
}

function compute() {
  state.result = suggest(state.data.recipes, state.data.ingredients, state.data.offers, {
    date: state.date, stores: selectedStores(), meal: state.meal || null, maxTime: state.maxTime,
    diet: state.diet || null, servings: state.servings, withApps: state.withApps, onlyPromo: false,
  });
}

// ------------------------------------------------------------------ dni
function renderDates() {
  const base = new Date();
  base.setHours(12, 0, 0, 0);
  let html = "";
  for (let i = 0; i < 7; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const iso = isoDate(d);
    // ile składników jest tego dnia naprawdę taniej niż zwykle (te same zasady co przy liczeniu przepisów)
    const n = indexOffers(offersForDate(state.data.offers, iso, { stores: selectedStores(), withApps: state.withApps }), state.data.ing).size;
    const label = i === 0 ? "Dziś" : i === 1 ? "Jutro" : WD[d.getDay()];
    html += `<button class="day ${iso === state.date ? "on" : ""}" data-date="${iso}" aria-pressed="${iso === state.date}"
      aria-label="${label} ${ddmm(iso)}, ${n ? `${skladniki(n)} w promocji` : "bez promocji"}">
      <b>${label}</b><small>${d.getDate()}.${String(d.getMonth() + 1).padStart(2, "0")}</small>${n ? `<span class="n">${n} w promo</span>` : ""}</button>`;
  }
  $("#dates").innerHTML = html;
}

// ------------------------------------------------------------------ pomysły
function promoChips(plan, max = 4) {
  const deals = plan.lines.filter((l) => l.deal && !l.optional);
  return deals.slice(0, max).map((l) => {
    const o = l.deal.offer;
    const pct = o.discount ? ` −${o.discount}%` : "";
    return `<span class="promo-chip">${esc(l.ing.name.split(" (")[0].split(" lub ")[0])}<b>${pct || " promo"}</b></span>`;
  }).join("") + (deals.length > max ? `<span class="promo-chip">+${deals.length - max}</span>` : "");
}

function storePills(plan) {
  if (!plan.promoCount) return `<span class="pill warn">ceny regularne</span>`;
  return plan.stores.map((s) => `<span class="pill store"><i style="background:${STORES[s].color}"></i>${STORES[s].name}</span>`).join("");
}

function heroHTML(it) {
  const r = it.recipe;
  const photo = dishPhoto(r, "hero-photo", { first: true });
  return `<article class="hero">
    ${photo}
    <div class="kicker">${state.pick ? "Inny pomysł" : `Pomysł na ${dayWord(state.date)}`} · ${r.meal.join(" / ")}</div>
    <div class="row">
      ${photo ? "" : dishEmoji(r)}
      <div>
        <h2>${esc(r.name)}</h2>
        <div class="meta"><span>${icon("clock")}${r.time} min</span><span>${icon("people")}${porcje(it.servings)}</span><span>${esc(DIET[r.diet] || "")}</span></div>
      </div>
    </div>
    <div class="price-line">
      <span class="price-big">${fmtPLN(it.perServing)} <small>/ porcja</small></span>
      ${it.saved > 0.05 ? `<span class="pill save">−${fmtPLN(it.saved)} dzięki promocjom</span>` : ""}
    </div>
    <div class="price-line" style="margin-top:8px">${storePills(it)}<span class="muted" style="font-size:13px">przy kasie ok. ${fmtPLN(it.checkout ?? checkoutCost(it))}</span></div>
    ${it.promoCount ? `<div class="promo-chips">${promoChips(it)}</div>` : ""}
    <div class="actions">
      <button class="btn primary" data-open="${esc(r.id)}">Pokaż przepis</button>
      <button class="btn ghost" id="another" title="Inny pomysł">${icon("shuffle")}Inny</button>
    </div>
  </article>`;
}

// Karta to link (#p/<id>): poprawny HTML z nagłówkiem w środku, a „otwórz w nowej karcie” też działa.
function cardHTML(it) {
  const r = it.recipe;
  return `<a class="card" href="#p/${encodeURIComponent(r.id)}" data-open="${esc(r.id)}">
    ${dishPhoto(r, "thumb", { small: true }) || dishEmoji(r)}
    <div style="min-width:0">
      <h3>${esc(r.name)}</h3>
      <div class="meta"><span>${icon("clock")}${r.time} min</span><span>${esc(DIET[r.diet] || "")}</span>${it.promoCount ? `<span>${icon("tag")}${it.promoCount} w promocji</span>` : ""}</div>
      <div class="bottom"><span class="cost">${fmtPLN(it.perServing)} <small>/ porcja</small></span>
        ${it.saved > 0.05 ? `<span class="pill save">−${fmtPLN(it.saved)}</span>` : ""}${storePills(it)}</div>
    </div>
  </a>`;
}

function filtersChanged() {
  return Boolean(state.meal || state.diet || state.maxTime !== DEFAULTS.maxTime || !state.withApps ||
    state.stores.length !== Object.keys(STORES).length || state.servings !== DEFAULTS.servings);
}

/** Rdzeń słowa do wyszukiwania: „ziemniaki” → „ziemnia”, „ryby” → „ryb”, „ser” bez zmian (polskie końcówki się odmieniają). */
const stem = (w) => (w.length >= 7 ? w.slice(0, -2) : w.length >= 4 ? w.slice(0, -1) : w);

/** Wyszukiwanie przepisów: każde słowo musi wystąpić w nazwie, składnikach, tagach, posiłku albo diecie (bez polskich znaków). */
function matchesQuery(r, q) {
  const hay = state.data.hay.get(r.id) || "";
  return q.split(/[^a-z0-9]+/).filter(Boolean).every((w) => hay.includes(` ${stem(w)}`));
}

function renderIdeas() {
  const items = state.result.items;
  const q = fold(state.query.trim());
  if (!items.length) {
    $("#hero").innerHTML = `<div class="empty"><b>Brak przepisów dla tych filtrów</b>Zwiększ maksymalny czas albo zmień dietę lub posiłek.
      <div><button class="btn ghost" id="resetFilters" style="margin-top:14px">Wyczyść filtry</button></div></div>`;
    $("#list").innerHTML = "";
    $("#countInfo").textContent = "";
    show("#listHead", false);
    return;
  }
  show("#listHead", true);
  const pick = Math.min(state.pick, items.length - 1);
  const hero = items[pick];
  const rest = items.filter((_, i) => i !== pick);
  const promoDay = items.some((x) => x.promoCount > 0);
  let html = heroHTML(hero);
  if (!promoDay) {
    html += `<div class="info-card"><p>${icon("search")} Na ${dayWord(state.date)} nie mamy jeszcze promocji z wybranych sklepów — pokazujemy koszt przy cenach regularnych. Sprawdź inny dzień albo zakładkę <b>Info</b>.</p></div>`;
  }
  $("#hero").innerHTML = html;
  if (q || state.queryIng) {
    // z zakładki Promocje („N przepisów”) szukamy dokładnie po składniku, a z pola wyszukiwania po słowach
    const found = state.queryIng
      ? items.filter((x) => x.recipe.ingredients.some((i) => i.id === state.queryIng && !i.optional))
      : items.filter((x) => matchesQuery(x.recipe, q));
    text("#listTitle", "Wyniki wyszukiwania");
    $("#countInfo").textContent = found.length ? przepisy(found.length) : "";
    $("#list").innerHTML = found.length ? found.map(cardHTML).join("")
      : `<div class="empty" style="grid-column:1/-1"><b>Nic nie znaleziono</b>Spróbuj innego słowa${filtersChanged() ? " albo poluzuj filtry (czas, dieta, posiłek)" : ""}.</div>`;
    return;
  }
  text("#listTitle", "Więcej pomysłów");
  const shown = state.showAll ? rest : rest.slice(0, 12);
  $("#list").innerHTML = shown.map(cardHTML).join("") +
    (rest.length > shown.length ? `<button class="btn ghost" id="more" style="grid-column:1/-1">Pokaż wszystkie (${rest.length})</button>` : "");
  const withPromo = items.filter((x) => x.promoCount).length;
  $("#countInfo").textContent = withPromo === items.length ? przepisy(items.length) : `${przepisy(items.length)} · ${withPromo} z promocjami`;
}

// ------------------------------------------------------------------ arkusz przepisu
const APP_TITLE = document.title;

function openRecipe(id, push = true) {
  const recipe = state.data.recipes.find((r) => r.id === id);
  if (!recipe) {
    // stary albo błędny link: zamiast pustego ekranu wracamy na stronę główną (i zamykamy otwarty przepis)
    if (location.hash.startsWith("#p/")) history.replaceState(null, "", location.pathname + location.search);
    closeSheet();
    if (id) toast("Nie znaleziono tego przepisu");
    return;
  }
  document.title = `${recipe.name} · ${APP_TITLE}`;
  const it = state.result.items.find((x) => x.recipe.id === id);
  sheet.recipe = recipe;
  sheet.servings = state.servings;
  sheet.store = it ? it.store : "mix";
  sheet.done = new Set();
  renderSheet();
  const dlg = $("#sheet");
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  if (push) history.pushState({ sheet: id }, "", `#p/${id}`);
}

function closeSheet() {
  const dlg = $("#sheet");
  if (dlg.open) dlg.close();
  document.title = APP_TITLE;
}

function offerPriceText(o) {
  if (o.price == null) return o.mechanic ? esc(o.mechanic) : "promocja";
  const per = o.price_per === "kg" ? "/kg" : o.price_per === "l" ? "/l" : o.package ? ` / ${esc(o.package)}` : "";
  return `<b>${fmtPLN(o.price)}${per}</b>`;
}

function offerConditions(o) {
  const c = [];
  // "-33%" czy "-15 zł" to już widać w cenie i znaczku rabatu; pokazujemy tylko warunki typu "1+1", "przy zakupie 2"
  const plain = /^[\s−–-]*\d+(?:[.,]\d+)?\s*(?:%|zł)\s*$/i.test(o.mechanic || "");
  if (o.mechanic && o.price != null && !plain) c.push({ t: esc(o.mechanic) });
  if (o.min_qty > 1) c.push({ t: `przy zakupie ${o.min_qty} szt.` });
  if (requiresApp(o)) c.push({ t: esc(o.requires), app: true });
  if (o.estimated) c.push({ t: "cena szacunkowa" });
  return c;
}

const condTags = (conds) => conds.map((c) => `<span class="tag ${c.app ? "app" : ""}">${c.app ? icon("key") : ""}${c.t}</span>`).join("");

function renderSheet() {
  const r = sheet.recipe;
  const { ing } = state.data;
  const idx = state.result.idx;
  const stores = selectedStores();
  const plan = priceRecipe(r, ing, idx, { store: sheet.store, servings: sheet.servings });
  const tabs = [...stores.map((s) => ({ id: s, p: priceRecipe(r, ing, idx, { store: s, servings: sheet.servings }) })),
    { id: "mix", p: priceRecipe(r, ing, idx, { store: "mix", servings: sheet.servings }) }]
    .filter((t) => t.id === "mix" || t.p.promoCount > 0 || t.id === sheet.store);
  const sameAmount = sheet.servings === r.servings;
  const photo = dishPhoto(r, "sheet-photo", { first: true });

  const ingRows = plan.lines.map((l) => {
    const o = l.deal?.offer;
    const amount = sameAmount && l.item.amount ? esc(l.item.amount) : fmtQty(l.qty, l.ing.unit);
    const conds = o ? offerConditions(o) : [];
    return `<div class="ing ${l.optional ? "opt" : ""}">
      <div><div class="n">${esc(l.ing.name)}${l.optional ? ` <span class="muted">(opcjonalnie)</span>` : ""}</div><div class="a">${amount}</div></div>
      <div class="c">${fmtPLN(l.cost)}${o && l.baseCost - l.cost > 0.01 ? `<s>${fmtPLN(l.baseCost)}</s>` : ""}</div>
      ${o ? `<div class="promo">${storeDot(o.store)}<span>${esc(o.name)}${o.brand && !o.name.includes(o.brand) ? " " + esc(o.brand) : ""}</span>
        <span>${offerPriceText(o)}${o.regular_price ? ` <s>${fmtPLN(o.regular_price)}</s>` : ""}${o.discount ? ` <span class="tag hot">−${o.discount}%</span>` : ""}</span>
        ${condTags(conds)}
        <span class="muted">${validText(o, true)}</span>
        ${o.url ? `<a class="link" href="${esc(o.url)}" target="_blank" rel="noopener">gazetka ↗</a>` : ""}</div>` : ""}
    </div>`;
  }).join("");

  $("#sheetBody").innerHTML = `
    <div class="sheet-top">
      <button class="close" id="closeSheet" aria-label="Zamknij">${icon("close")}</button>
      <div class="stepper" aria-label="Porcje"><button data-sd="-1" aria-label="Mniej porcji">−</button><output>${sheet.servings}</output><button data-sd="1" aria-label="Więcej porcji">+</button></div>
    </div>
    ${photo}
    <div class="sheet-title">
      ${photo ? "" : dishEmoji(r)}
      <div><h2 id="sheetTitle">${esc(r.name)}</h2>
        <div class="meta"><span>${icon("clock")}${r.time} min</span><span>${icon("level")}${esc(r.level || "łatwe")}</span><span>${esc(DIET[r.diet] || "")}</span><span>${r.meal.join(" / ")}</span></div></div>
    </div>
    <div class="summary">
      <div class="price-line" style="margin-top:0"><span class="price-big">${fmtPLN(plan.total)}</span>
        <span class="muted">${fmtPLN(plan.perServing)} / porcja · ${porcje(sheet.servings)}</span></div>
      <div class="price-line" style="margin-top:6px">${plan.saved > 0.05 ? `<span class="pill save">Oszczędzasz ${fmtPLN(plan.saved)} (${promocje(plan.promoCount)})</span>` : `<span class="pill warn">Bez promocji — ceny regularne</span>`}</div>
      <div class="storetabs" role="group" aria-label="Gdzie kupić">${tabs.map((t) => `<button data-store="${t.id}" class="${t.id === sheet.store ? "on" : ""}" aria-pressed="${t.id === sheet.store}">
        ${t.id === "mix" ? `${icon("basket")}Najtaniej` :`<i style="background:${STORES[t.id].color}"></i>${STORES[t.id].name}`} <small>${fmtPLN(t.p.total)}</small></button>`).join("")}</div>
      <p class="muted" style="font-size:12.5px;margin:8px 2px 0">${(() => {
        const pay = checkoutCost(plan);
        return pay > plan.total + 0.5
          ? `Przy kasie zapłacisz ok. <b>${fmtPLN(pay)}</b> za całe opakowania — resztę wykorzystasz w kolejnych posiłkach. `
          : "";
      })()}Koszt dania liczymy za zużytą ilość; ceny regularne są orientacyjne.</p>
    </div>
    <div class="sec-h"><span>Składniki</span></div>
    ${ingRows}
    ${r.pantry?.length ? `<div class="sec-h"><span>Z szafki (nie liczymy)</span></div><div class="pantry">${r.pantry.map((p) => `<span>${esc(p)}</span>`).join("")}</div>` : ""}
    <div class="sec-h"><span>Przygotowanie</span><span>dotknij krok = zrobione</span></div>
    <ol class="steps">${r.steps.map((s, i) => `<li data-step="${i}" tabindex="0" class="${sheet.done.has(i) ? "done" : ""}">${esc(s)}</li>`).join("")}</ol>
    ${r.tip ? `<div class="tip">${icon("bulb")}<span>${esc(r.tip)}</span></div>` : ""}
    <div class="sheet-actions">
      <button class="btn primary" id="copyList">${icon("list")}Lista zakupów</button>
      <button class="btn ghost" id="shareRecipe">${icon("share")}Udostępnij</button>
    </div>`;
}

function shoppingText() {
  const r = sheet.recipe;
  const plan = priceRecipe(r, state.data.ing, state.result.idx, { store: sheet.store, servings: sheet.servings });
  const groups = new Map();
  for (const it of shoppingList(plan)) {
    const key = it.store ? STORES[it.store].name : "Dowolny sklep";
    const l = it.line;
    const o = l.deal?.offer;
    let line = `• ${l.ing.name} — ${fmtQty(l.qty, l.ing.unit)}`;
    if (it.packs && it.pack) {
      if (it.piece) line += ` (kup ${it.packs} szt.)`; // warzywa na sztuki: „Papryka — 100 g (kup 1 szt.)”
      else if (!(l.ing.unit === "szt" && it.pack === 1)) line += ` (kup ${it.packs} × ${fmtQty(it.pack, l.ing.unit)})`;
      else if (it.packs > Math.ceil(l.qty - 0.05)) line += ` (kup ${it.packs} szt.)`;
    }
    if (o) {
      const price = o.price != null
        ? `${fmtPLN(o.price)}${o.price_per === "kg" ? "/kg" : o.price_per === "l" ? "/l" : o.package ? ` za ${o.package}` : ""}`
        : o.mechanic || "promocja";
      const extra = [o.min_qty > 1 ? `przy zakupie ${o.min_qty} szt.` : "", requiresApp(o) ? o.requires : "", validText(o, true)].filter(Boolean);
      const brand = o.brand && !o.name.toLowerCase().includes(o.brand.toLowerCase()) ? ` ${o.brand}` : "";
      line += `\n   ↳ promocja: ${o.name}${brand} — ${price} (${extra.join(", ")})`;
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(line);
  }
  let txt = `🛒 ${r.name} (${porcje(sheet.servings)})\nDanie ok. ${fmtPLN(plan.total)}, przy kasie ok. ${fmtPLN(checkoutCost(plan))}\n`;
  for (const [k, lines] of groups) txt += `\n${k}:\n${lines.join("\n")}\n`;
  if (r.pantry?.length) txt += `\nZ szafki: ${r.pantry.join(", ")}\n`;
  txt += `\nObiad z Promki`;
  return txt;
}

async function copyText(txt) {
  try {
    await navigator.clipboard.writeText(txt);
    toast("Skopiowano listę zakupów");
  } catch {
    const ta = document.createElement("textarea");
    ta.value = txt;
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    toast("Skopiowano listę zakupów");
  }
}

// ------------------------------------------------------------------ promocje
function renderDeals() {
  const q = fold($("#dealSearch").value.trim());
  const all = $("#allFood").checked;
  const { ing, cats } = state.data;
  const list = state.data.offers.filter((o) =>
    validOn(o, state.date) && o.promo !== false && selectedStores().includes(o.store) &&
    (state.withApps || !requiresApp(o)) && (all || o.ingredient) &&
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
  const order = [...Object.keys(cats), "inne"];
  // Ile przepisów (przy obecnych filtrach) używa danego składnika: link „N przepisów” przy promocji.
  const uses = new Map();
  for (const it of state.result.items) {
    for (const id of new Set(it.recipe.ingredients.filter((x) => !x.optional).map((x) => x.id))) uses.set(id, (uses.get(id) || 0) + 1);
  }
  let html = "";
  for (const cat of order) {
    const g = groups.get(cat);
    if (!g) continue;
    g.sort((a, b) => (b.discount || 0) - (a.discount || 0) || (a.price || 99) - (b.price || 99));
    const meta = cats[cat] || { name: "Inne spożywcze", emoji: "🛍️" };
    html += `<section class="group"><h3>${meta.emoji} ${esc(meta.name)} <small>${g.length}</small></h3>` + g.map((o) => {
      const conds = offerConditions(o);
      const n = o.ingredient ? uses.get(o.ingredient) || 0 : 0;
      return `<div class="deal">
        <div><div class="name">${esc(o.name)}${o.brand && !o.name.toLowerCase().includes(o.brand.toLowerCase()) ? ` <span class="muted">${esc(o.brand)}</span>` : ""}</div>
          <div class="sub2">${storeDot(o.store)}${o.package ? `<span>${esc(o.package)}</span>` : ""}<span>${validText(o)}</span>
          ${o.url ? `<a class="link" href="${esc(o.url)}" target="_blank" rel="noopener">gazetka ↗</a>` : ""}
          ${n ? `<button class="link linkbtn" data-recipes-for="${esc(o.ingredient)}">${icon("bowl")}${przepisy(n)}</button>` : ""}</div></div>
        <div class="pr">${o.price != null ? `<b>${fmtPLN(o.price)}${o.price_per === "kg" ? "<small>/kg</small>" : ""}</b>` : `<b style="font-size:14px">${esc(o.mechanic || "promo")}</b>`}${o.regular_price ? `<s>${fmtPLN(o.regular_price)}</s>` : ""}</div>
        ${o.discount || conds.length ? `<div class="tags">${o.discount ? `<span class="tag hot">−${o.discount}%</span>` : ""}${condTags(conds)}</div>` : ""}
      </div>`;
    }).join("") + `</section>`;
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
  const today = isoDate(new Date());
  const rows = Object.keys(STORES).map((id) => {
    const s = st[id];
    // Gazetki, które już się skończyły (sklep wciąż je wystawia, np. „Festiwal wędlin” 8–9.12), chowamy.
    const current = (s?.leaflets || []).filter((l) => notEnded(l, today));
    const n = state.data.offers.filter((o) => o.store === id && notEnded(o, today)).length;
    // Notatki z pobierania (np. „wklej link w config.json”) są dla prowadzącego aplikację, nie dla użytkownika.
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
    const lfs = current.map((l) => `<small>${icon("leaflet")}${l.url ? `<a class="link" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(leafletTitle(l.title))}</a>` : esc(leafletTitle(l.title))} · ${ddmm(l.valid_from)}–${ddmm(l.valid_to)}</small>`).join("");
    return `<div class="src"><div class="st">${storeDot(id)}${badge}</div>${lfs}${why ? `<small>${why}</small>` : ""}</div>`;
  }).join("");
  $("#info").innerHTML = `
    <div class="info-card"><h3>Jak to działa?</h3>
      <p>Codziennie pobieramy aktualne gazetki sklepów, odczytujemy z nich ceny produktów spożywczych i dopasowujemy je do ${state.data.recipes.length} szybkich przepisów (maks. 60 minut). Na górze widzisz danie, na którym dziś najwięcej zaoszczędzisz — codziennie inne, bez powtórek w tym samym tygodniu.</p>
      <p>Wybierz w filtrach sklepy, które masz blisko — wtedy dostaniesz plan zakupów w jednym sklepie.</p></div>
    <div class="info-card"><h3>Źródła promocji</h3><p class="muted" style="font-size:13px">Ostatnia aktualizacja: ${esc(when)}</p>${rows}</div>
    <div class="info-card"><h3>Dobrze wiedzieć</h3><ul>
      <li>Ceny z gazetek Biedronki, Lidla i Żabki odczytuje automatycznie model AI z obrazów stron — może się pomylić. Netto, Aldi i Dino podają ceny wprost na swoich stronach. Przed zakupem rzuć okiem na gazetkę (link przy każdej promocji).</li>
      <li>Część promocji wymaga aplikacji sklepu lub zakupu kilku sztuk — oznaczamy to przy cenie. Możesz je wyłączyć w filtrach.</li>
      <li>Ceny regularne składników są orientacyjne (dyskonty, grudzień 2026). Przyprawy, olej, mąkę i sól traktujemy jak zapas z szafki.</li>
      <li>Zdjęcia dań są poglądowe: wygenerowała je sztuczna inteligencja, więc Twoje danie może wyglądać trochę inaczej.</li>
      <li>Ceny mogą się różnić w zależności od regionu i sklepu. Aplikacja nie jest powiązana z żadną siecią handlową.</li></ul></div>
    ${standalone() ? "" : `<div class="info-card"><h3>Na telefonie jak aplikacja</h3>
      ${installEvt ? `<p><button class="btn primary" id="installApp">${icon("download")}Zainstaluj aplikację</button></p>` : ""}
      <p>iPhone: Safari → <b>Udostępnij</b> → <b>Do ekranu początkowego</b>. Android: Chrome → menu ⋮ → <b>Zainstaluj aplikację</b>.</p></div>`}`;
}

// ------------------------------------------------------------------ filtry
function renderFilters() {
  const counts = {};
  for (const o of state.data.offers) if (validOn(o, state.date) && o.ingredient && o.promo !== false) counts[o.store] = (counts[o.store] || 0) + 1;
  // Liczba przy sklepie = promocje na wybrany dzień; „0” od razu mówi, że ta sieć nic dziś nie wnosi (te idą na koniec).
  const ids = Object.keys(STORES).sort((a, b) => (counts[b] ? 1 : 0) - (counts[a] ? 1 : 0));
  $("#storeChips").innerHTML = ids.map((id) => [id, STORES[id]]).map(([id, s]) =>
    `<button class="chip ${state.stores.includes(id) ? "on" : ""} ${counts[id] ? "" : "nodata"}" data-store="${id}" aria-pressed="${state.stores.includes(id)}"
      title="${counts[id] ? `${promocje(counts[id])} na ${dayWord(state.date)}` : "Brak promocji z tej sieci na ten dzień"}"><i style="background:${s.color}"></i>${s.name} <small>${counts[id] || 0}</small></button>`).join("");
  for (const [sel, val] of [["#mealSeg", state.meal], ["#timeSeg", String(state.maxTime)], ["#dietSeg", state.diet]]) {
    $$(`${sel} button`).forEach((b) => { const pressed = b.dataset.v === val; b.classList.toggle("on", pressed); b.setAttribute("aria-pressed", String(pressed)); });
  }
  $("#servingsOut").textContent = state.servings;
  $("#appsToggle").checked = state.withApps;
  $("#filtersDot").hidden = !filtersChanged();
  show("#resetFiltersPanel", filtersChanged());
}

function resetFilters() {
  Object.assign(state, { ...DEFAULTS, stores: Object.keys(STORES) }, { pick: 0 });
  savePrefs();
  renderAll();
  toast("Przywrócono domyślne filtry");
}

function renderAll() {
  compute();
  renderDates();
  renderFilters();
  if (state.tab === "ideas") renderIdeas();
  if (state.tab === "deals") renderDeals();
  if (state.tab === "info") renderInfo();
  const n = state.result.idx.size;
  $("#subtitle").textContent = n ? `${skladniki(n)} taniej · do ${state.maxTime} min` : "tanio · do 60 minut · z gazetek";
}

function setTab(tab) {
  state.tab = tab;
  for (const v of ["ideas", "deals", "info"]) $(`#view-${v}`).hidden = v !== tab;
  $$(".tabbar button").forEach((b) => {
    b.classList.toggle("on", b.dataset.tab === tab);
    b.setAttribute("aria-current", b.dataset.tab === tab ? "page" : "false");
  });
  renderAll();
  window.scrollTo({ top: 0 });
}

// ------------------------------------------------------------------ zdarzenia
function bind() {
  $("#dates").addEventListener("click", (e) => {
    const b = e.target.closest(".day");
    if (!b) return;
    state.date = b.dataset.date;
    state.pick = 0;
    renderAll();
  });
  $("#filtersBtn").addEventListener("click", () => {
    const f = $("#filters");
    f.hidden = !f.hidden;
    $("#filtersBtn").setAttribute("aria-expanded", String(!f.hidden));
  });
  $("#storeChips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-store]");
    if (!b) return;
    const id = b.dataset.store;
    state.stores = state.stores.includes(id) ? state.stores.filter((s) => s !== id) : [...state.stores, id];
    if (!state.stores.length) state.stores = [id];
    state.pick = 0;
    savePrefs();
    renderAll();
  });
  for (const [sel, key, num] of [["#mealSeg", "meal", false], ["#timeSeg", "maxTime", true], ["#dietSeg", "diet", false]]) {
    $(sel).addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      state[key] = num ? Number(b.dataset.v) : b.dataset.v;
      state.pick = 0;
      savePrefs();
      renderAll();
    });
  }
  $("#servingsStep").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    state.servings = Math.min(MAX_SERVINGS, Math.max(1, state.servings + Number(b.dataset.d)));
    savePrefs();
    renderAll();
  });
  on("#filtersDone", "click", () => {
    $("#filters").hidden = true;
    $("#filtersBtn").setAttribute("aria-expanded", "false");
    $("#filtersBtn").focus();
  });
  on("#resetFiltersPanel", "click", resetFilters);
  on("#recipeSearch", "input", (e) => {
    state.query = e.target.value;
    state.queryIng = null;
    renderIdeas();
  });
  $("#appsToggle").addEventListener("change", (e) => {
    state.withApps = e.target.checked;
    savePrefs();
    renderAll();
  });
  // Zdjęcie się nie wczytało (np. offline, a nie było go w pamięci): w jego miejsce wraca emoji.
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.dataset.emoji) return;
    const em = document.createElement("div");
    em.className = "emoji";
    em.setAttribute("aria-hidden", "true");
    em.textContent = img.dataset.emoji;
    if (img.classList.contains("thumb")) return img.replaceWith(em);
    img.closest(".hero, .sheet-inner")?.querySelector(".row, .sheet-title")?.prepend(em);
    img.remove();
  }, true);
  document.addEventListener("click", (e) => {
    const open = e.target.closest("[data-open]");
    if (open) {
      if (open.tagName === "A" && (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0)) return; // nowa karta przeglądarki
      e.preventDefault();
      return openRecipe(open.dataset.open);
    }
    if (e.target.closest("#another")) {
      state.pick = (state.pick + 1) % Math.min(10, state.result.items.length);
      renderIdeas();
      return;
    }
    if (e.target.closest("#more")) {
      state.showAll = true;
      renderIdeas();
      return;
    }
    if (e.target.closest("#resetFilters")) return resetFilters();
    const forIng = e.target.closest("[data-recipes-for]");
    if (forIng) {
      // z promocji do przepisów z tym składnikiem
      const id = forIng.dataset.recipesFor;
      state.query = shortName(state.data.ing[id]);
      state.queryIng = id;
      if ($("#recipeSearch")) $("#recipeSearch").value = state.query;
      setTab("ideas");
      $("#listHead")?.scrollIntoView({ block: "start" });
      return;
    }
    if (e.target.closest("#installApp") && installEvt) {
      installEvt.prompt();
      installEvt.userChoice.finally(() => { installEvt = null; renderInfo(); });
    }
  });
  $(".tabbar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (b) setTab(b.dataset.tab);
  });
  $("#dealSearch").addEventListener("input", renderDeals);
  $("#allFood").addEventListener("change", renderDeals);

  const dlg = $("#sheet");
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) return history.back();
    if (e.target.closest("#closeSheet")) return history.back();
    const tab = e.target.closest("[data-store]");
    if (tab) { sheet.store = tab.dataset.store; return renderSheet(); }
    const sd = e.target.closest("[data-sd]");
    if (sd) { sheet.servings = Math.min(MAX_SERVINGS, Math.max(1, sheet.servings + Number(sd.dataset.sd))); return renderSheet(); }
    const step = e.target.closest("[data-step]");
    if (step) {
      const i = Number(step.dataset.step);
      sheet.done.has(i) ? sheet.done.delete(i) : sheet.done.add(i);
      step.classList.toggle("done");
      return;
    }
    if (e.target.closest("#copyList")) return copyText(shoppingText());
    if (e.target.closest("#shareRecipe")) {
      const url = `${location.origin}${location.pathname}#p/${sheet.recipe.id}`;
      if (navigator.share) navigator.share({ title: sheet.recipe.name, text: shoppingText(), url }).catch(() => {});
      else copyText(`${shoppingText()}\n${url}`);
    }
  });
  // Kroki przepisu da się też odhaczać z klawiatury (Enter lub spacja).
  dlg.addEventListener("keydown", (e) => {
    const step = e.target.closest?.("[data-step]");
    if (step && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); step.click(); }
  });
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); history.back(); });
  window.addEventListener("popstate", () => {
    const m = location.hash.match(/^#p\/(.+)$/);
    if (m) openRecipe(decodeURIComponent(m[1]), false);
    else closeSheet();
  });
  // Aplikacja wraca z tła (telefon trzyma ją otwartą godzinami): po północy przechodzimy na nowy dzień,
  // a po pół godzinie pobieramy świeże dane (nowe gazetki wchodzą codziennie ok. 9:30).
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden) return;
    let changed = false;
    if (state.date < todayIso()) { state.date = todayIso(); state.pick = 0; changed = true; }
    if (Date.now() - state.loadedAt > 30 * 60 * 1000) {
      try { state.data = await loadData(); state.loadedAt = Date.now(); changed = true; } catch { /* offline: zostają dane z pamięci */ }
    }
    if (!changed) return;
    renderAll();
    if ($("#sheet").open && sheet.recipe) renderSheet();
  });
  window.addEventListener("beforeinstallprompt", (e) => { installEvt = e; if (state.tab === "info") renderInfo(); });
  window.addEventListener("appinstalled", () => { installEvt = null; if (state.tab === "info") renderInfo(); });
}

// ------------------------------------------------------------------ start
async function start() {
  $("#hero").innerHTML = `<div class="skeleton" aria-label="Wczytywanie"></div>`;
  try {
    state.data = await loadData();
    state.loadedAt = Date.now();
  } catch (e) {
    console.error(e);
    // bez sieci i bez kopii w pamięci telefonu (pierwsze uruchomienie offline)
    $("#hero").innerHTML = `<div class="empty"><b>Nie udało się wczytać danych</b>Sprawdź połączenie z internetem i spróbuj ponownie.
      <div><button class="btn primary" id="retry" style="margin-top:14px;flex:none">${icon("refresh")}Spróbuj ponownie</button></div></div>`;
    show("#listHead", false);
    $("#retry").addEventListener("click", () => location.reload());
    window.addEventListener("online", () => location.reload(), { once: true });
    return;
  }
  state.stores = state.stores.filter((s) => STORES[s]);
  if (!state.stores.length) state.stores = Object.keys(STORES);
  bind();
  // skrót z ikony aplikacji (manifest „shortcuts”): ?tab=promocje / ?tab=info; potem czyścimy adres
  const tab = { promocje: "deals", info: "info" }[new URLSearchParams(location.search).get("tab")];
  if (location.search) history.replaceState(null, "", location.pathname + location.hash);
  if (tab) setTab(tab);
  else renderAll();
  // link do przepisu (#p/<id>): pod spodem strona główna, żeby „wstecz” zamykało przepis
  const m = location.hash.match(/^#p\/(.+)$/);
  if (m) {
    const id = decodeURIComponent(m[1]);
    if (state.data.recipes.some((r) => r.id === id)) {
      history.replaceState(null, "", location.pathname);
      history.pushState({ sheet: id }, "", `#p/${m[1]}`);
    }
    openRecipe(id, false);
  }
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

start();
