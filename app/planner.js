// Planer posiłków „Obiad z Promki”: plan na 1–7 dni (śniadanie, obiad, kolacja) z promocji w gazetkach
// i jedna lista zakupów. Czyste funkcje bez DOM — testy: node --test tests/planner.test.mjs
//
// engine.js importujemy jako przestrzeń nazw: gdy telefon poda z pamięci starszy engine.js, brak nowej funkcji
// nie zatrzyma wczytywania aplikacji, a app.js wykryje różnicę wersji (API) i pobierze pliki od nowa.
import * as E from "./engine.js";

/** Wersja zestawu plików: engine.js, planner.js, app.js, index.html i styles.css muszą mieć tę samą. */
export const API = 14;

export const MEALS = ["sniadanie", "obiad", "kolacja"];
export const MEAL_NAMES = { sniadanie: "śniadanie", obiad: "obiad", kolacja: "kolacja" };
export const EQUIPMENT = ["kuchenka", "piekarnik", "mikrofalowka", "airfryer"];
export const EQUIPMENT_NAMES = { kuchenka: "kuchenka", piekarnik: "piekarnik", mikrofalowka: "mikrofalówka", airfryer: "airfryer" };

/**
 * Wagi planu (reszta jak w rankingu dnia, SCORE w engine.js):
 * - leftover: kara za złotówkę kupioną ponad danie × WASTE kategorii (śmietana więcej niż kasza),
 *   reuse: premia za złotówkę zapasu zużytą w kolejnym posiłku × WASTE — plan sam dobiera dania na resztki,
 *   cash: kara za każdą złotówkę wydaną przy kasie ponad danie (2 paczki mrożonek do jednej owsianki);
 * - similar: podobne nazwy dań blisko siebie; base / protein: ta sama baza (makaron, ryż, pieczywo…) albo to samo
 *   białko w kolejnych dniach — kary sumują się, więc piąty makaron w tygodniu przegrywa nawet z droższym daniem;
 *   sameDay: ta sama baza (poza pieczywem) albo białko tego samego dnia (dal i krem z soczewicy) — takie danie plan
 *   bierze tylko wtedy, gdy nie ma innego (pick), a kara wybiera wtedy danie z najmniejszą liczbą powtórek;
 * - quickBreakfast: śniadanie w dzień roboczy, kara za minutę ponad 15;
 * - sklep, w którym plan oszczędza mniej niż max(minStoreSaving, minStoreShare × koszt planu), wypada;
 * - spare: sztuki z promocji „przy zakupie N szt.”, których plan nie zje, są warte tyle × (1 − WASTE) ich ceny
 *   (może zjesz je później, a może nie) — gdy to za mało, plan kupuje tylko potrzebne sztuki (withSingles);
 * - favorite: premia dla ulubionego dania (serduszko w aplikacji), trochę ponad losowość rankingu: przy 5 losowych
 *   ulubionych ich udział w planach rośnie z 3% do 8%, przy 15 z 6% do 23%, a kwota przy kasie o 0–5% (17.12);
 *   różnorodność i zakaz powtórek w planie działają jak zwykle;
 * - homeItem / home / homeFirst: „Mam w domu” — premia za składnik wzięty z domu (ułamek ilości do dania), za
 *   złotówkę jego ceny regularnej i za pierwsze danie z tym składnikiem; zapas z domu kosztuje 0 zł, więc danie jest
 *   też tańsze (perServing w rankingu). Bez premii plan sięgał po zapas, tylko gdy danie i tak wygrywało (kurczak
 *   z domu w 1 planie na 40); z nimi każdy zaznaczony składnik trafia do planu, zwykle pierwszego dnia (kasza gryczana,
 *   która jest w 7 daniach, nie trafiła do 3 z 40 planów 3-dniowych), a kwota przy kasie spada: 12 rzeczy z szafki
 *   (ryż, makaron, jajka, ziemniaki…) 68 → 50 zł na 3 dni, 152 → 124 zł na tydzień (17.12).
 */
export const PLAN = {
  leftover: 1.0, reuse: 0.85, cash: 0.15, similar: 3.5, base: 2.6, protein: 1.2, sameDay: 6, quickBreakfast: 0.12, minStoreSaving: 4, minStoreShare: 0.04,
  spare: 0.5, bulkGain: 1, bulkTries: 4, favorite: 3, homeItem: 2, home: 0.3, homeFirst: 5,
};

/** Jaka część resztek po planie to realna strata: mięso i pieczywo szybko się psują, kasza i puszki poczekają. */
export const WASTE = { mieso: 0.55, ryby: 0.7, nabial: 0.45, pieczywo: 0.6, warzywa: 0.35, puszki: 0.08, zboza: 0.05, mrozonki: 0.05, dodatki: 0.1 };
// mrożone owoce morza (frozen w ingredients.json) są na liście przy rybach, ale psują się jak mrożonki: otwarta paczka
// poczeka w zamrażarce (to samo w engine.js, LEFTOVER_WASTE)
const kindOf = (ing) => (ing.frozen ? "mrozonki" : ing.cat);
const waste = (ing) => WASTE[kindOf(ing)] ?? 0.4;

/** Ile dni da się zjeść resztki po zakupie: otwarte opakowanie (KEEP) i całe, nieotwarte (SEALED). */
export const KEEP_DAYS = { mieso: 2, ryby: 1, nabial: 4, pieczywo: 3, warzywa: 5, puszki: 4, zboza: 60, mrozonki: 60, dodatki: 30 };
const KEEP_ING = {
  jajka: 21, ser_zolty: 10, maslo: 21, ser_topiony: 10, feta: 5, makrela: 4, sledz: 4, kielbasa: 7, parowki: 5, boczek: 7, szynka: 5,
  ziemniaki: 14, cebula: 21, czosnek: 30, marchew: 14, jablka: 14, kapusta: 10, buraki: 10, cytryna: 14, ogorki_kiszone: 10,
  kapusta_kiszona: 7, tortilla: 14, koncentrat: 7, mleko_kokosowe: 3, pesto: 7, majonez: 30, dzem: 21, surimi: 3,
};
const SEALED_DAYS = { mieso: 4, ryby: 2, nabial: 10, pieczywo: 3, warzywa: 7, puszki: 365, zboza: 365, mrozonki: 365, dodatki: 180 };
const SEALED_ING = {
  szynka: 10, kielbasa: 14, parowki: 14, boczek: 14, ser_zolty: 30, feta: 30, mozzarella: 14, jogurt_naturalny: 14, smietana: 14, maslo: 45,
  surimi: 21,
};
export const keepDays = (ing) => KEEP_ING[ing.id] ?? KEEP_DAYS[kindOf(ing)] ?? 3;
const sealedDays = (ing) => Math.max(keepDays(ing), SEALED_ING[ing.id] ?? SEALED_DAYS[kindOf(ing)] ?? 3);

// ------------------------------------------------------------------ filtry
/** Czy przepis zrobisz swoim sprzętem: z każdej grupy equipment masz coś (brak pola = kuchenka). */
export function canCook(r, have) {
  return (r.equipment ?? [["kuchenka"]]).every((g) => g.some((x) => have.includes(x)));
}

/**
 * Dieta z filtrów: "wege", "mieso" (mięso, ryba albo owoce morza) albo "morze" (dania z owocami morza: krewetki,
 * mieszanka, kalmary, surimi); pusta = wszystko.
 */
export function dietOk(r, diet) {
  if (!diet) return true;
  if (diet === "wege") return r.diet === "wege";
  if (diet === "morze") return r.diet === "morze";
  return r.diet !== "wege";
}

/** Dieta dla danego posiłku: „Owoce morza” dotyczy obiadów i kolacji, śniadania są wtedy jak przy „Wszystko”. */
export const dietFor = (diet, meal) => (diet === "morze" && meal === "sniadanie" ? "" : diet);

const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/ł/g, "l").trim();

/**
 * „Nie jem”: grupy (contains w ingredients.json: gluten, nabiał…) i pojedyncze składniki → { ids, pantry }:
 * składniki do pominięcia i rzeczy z szafki z tych grup (mąka i bułka tarta to gluten, masło to nabiał).
 * defs = definicje grup (ingredients.json, contains); nieznane grupy pomijamy.
 */
export function noEat(ingredients, defs, groups = [], ids = []) {
  const list = Array.isArray(ingredients) ? ingredients : Object.values(ingredients || {});
  const g = new Set(groups.filter((x) => defs?.[x]));
  const out = new Set(ids);
  for (const ing of list) if ((ing.contains || []).some((x) => g.has(x))) out.add(ing.id);
  return { ids: out, pantry: [...new Set([...g].flatMap((x) => defs[x].pantry || []).map(fold))] };
}

/**
 * Składniki dania z „Nie jem” (ex z noEat): { ings: [id, …], pantry: [„mąka”, …] }. Opcjonalnych nie liczymy —
 * te można pominąć (aplikacja pisze przy nich „pomiń”).
 */
export function noEatIn(r, ex) {
  if (!ex) return { ings: [], pantry: [] };
  const ings = [...new Set(r.ingredients.filter((x) => !x.optional && ex.ids.has(x.id)).map((x) => x.id))];
  const pantry = ex.pantry.length ? (r.pantry || []).filter((p) => {
    const f = fold(p);
    return ex.pantry.some((w) => f === w || f.startsWith(`${w} `));
  }) : [];
  return { ings, pantry };
}

/** Czy danie nie ma niczego z „Nie jem” (brak ex = wszystko wolno). */
export function eats(r, ex) {
  if (!ex || (!ex.ids.size && !ex.pantry.length)) return true;
  const n = noEatIn(r, ex);
  return !n.ings.length && !n.pantry.length;
}

/** Czy przepis pasuje do filtrów { meals, diet, equipment, maxTime, exclude } (brak pola = bez ograniczeń; exclude z noEat). */
export function fits(r, f) {
  return (!f.meals?.length || r.meal.some((m) => f.meals.includes(m))) && (!f.maxTime || r.time <= f.maxTime) &&
    dietOk(r, f.diet) && (!f.equipment || canCook(r, f.equipment)) && eats(r, f.exclude);
}

/** „kuchenka + piekarnik lub airfryer”, a bez gotowania: „bez gotowania”. */
export function equipmentText(r) {
  const eq = r.equipment ?? [["kuchenka"]];
  return eq.length ? eq.map((g) => g.map((x) => EQUIPMENT_NAMES[x] || x).join(" lub ")).join(" + ") : "bez gotowania";
}

/**
 * Notki o sprzęcie dla tego, co masz: gdy nie masz sprzętu z kroków (pierwszego w grupie, instead), wskazówka dla
 * zamiennika (needed: true, najpierw), a gdy masz, inne Twoje zamienniki tylko dla informacji (needed: false).
 */
export function equipmentNotes(r, have) {
  const out = [];
  for (const g of r.equipment ?? []) {
    const own = g.filter((x) => have.includes(x));
    if (!own.length) continue;
    if (own[0] !== g[0]) {
      if (r.alt?.[own[0]]) out.push({ device: own[0], instead: g[0], text: r.alt[own[0]], needed: true });
    } else {
      for (const x of own.slice(1)) if (r.alt?.[x]) out.push({ device: x, text: r.alt[x], needed: false });
    }
  }
  return out.sort((a, b) => b.needed - a.needed);
}

// ------------------------------------------------------------------ daty
const noon = (iso) => Date.parse(`${iso}T12:00:00Z`);
export const dayDiff = (a, b) => Math.round((noon(b) - noon(a)) / 86400000);
const workday = (iso) => { const d = new Date(noon(iso)).getUTCDay(); return d >= 1 && d <= 5; };
const maxIso = (...xs) => xs.filter(Boolean).reduce((a, b) => (b > a ? b : a));
const byIso = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Posiłki planu po kolei: [{ key: "2026-12-15|obiad", date, meal }]. */
export function planSlots(start, days, meals) {
  const out = [];
  for (let d = 0; d < days; d++) {
    const date = E.addDays(start, d);
    for (const meal of MEALS) if (meals.includes(meal)) out.push({ key: `${date}|${meal}`, date, meal });
  }
  return out;
}

/**
 * Najwcześniejszy dzień zakupu składnika na posiłek w dniu date: od startu planu i od początku promocji,
 * ale nie wcześniej, niż pozwala świeżość (ryba dzień wcześniej, makaron na starcie).
 */
function buyDate(start, offer, date, keep) {
  const lo = maxIso(start, offer?.valid_from, E.addDays(date, -keep));
  if (lo > date) return date;
  if (offer?.days) return offer.days.find((x) => x >= lo && x <= date) || date; // „tylko w środy”
  return lo;
}

// ------------------------------------------------------------------ zapas i zakupy
/** Ile zapłacisz przy kasie za zakup p (wynik purchase) — tak samo jak shoppingList w engine.js. */
function payFor(p, ing, deal, qty, unit, base) {
  const o = deal?.offer || null;
  if (!p.packs) return qty * unit;
  if (!o && p.pack === ing.pack.qty) return p.packs * ing.pack.price;
  if (o && o.price != null && !p.piece && !/^(kg|l)$/.test(o.price_per || "")) return p.packs * o.price;
  return p.packs * p.pack * (o ? Math.min(deal.unit, base) : base);
}

/**
 * Jak pickDeal w engine.js, ale resztki ważone WASTE planu i gotówką przy kasie: 2 opakowania szynki do kanapki
 * to zwykle strata, a 1,5 kg mrożonek do owsianki to 20 zł wydane dziś.
 */
function pickDeal(cands, qty, ing) {
  const base = E.basePrice(ing);
  const w = waste(ing) * PLAN.leftover + PLAN.cash;
  const eff = (unit, o) => qty * unit + Math.max(0, E.purchase(qty, ing, o).buy - qty) * unit * w;
  let best = null, bestEff = eff(base, null);
  for (const d of cands) {
    const e = eff(Math.min(d.unit, base), d.offer);
    if (e < bestEff - 1e-9) {
      best = d;
      bestEff = e;
    }
  }
  return best;
}

function pickFrom(idx, id, qty, ing) {
  const byStore = idx.get(id);
  // bez sztuk po cenie regularnej (engine.js, singleOf): przy układaniu planu nie wiadomo, czy resztę promocji
  // zjedzą kolejne posiłki — o tym decyduje withSingles, gdy plan jest gotowy
  return byStore ? pickDeal([...byStore.values()].flatMap((e) => e.all || [e]).filter((d) => !d.offer.single), qty, ing) : null;
}

function addLot(pantry, id, lot) {
  if (lot.qty <= 1e-9) return;
  const lots = pantry.get(id) || [];
  lots.push(lot);
  lots.sort((a, b) => byIso(a.expires, b.expires)); // najpierw to, co się wcześniej zepsuje
  pantry.set(id, lots);
}

/** Ile składnika zakładamy przy „Mam w domu”: typowa ilość (home w ingredients.json) albo 1 opakowanie. */
export const homeQty = (ing) => ing.home ?? ing.pack.qty;

/**
 * Zapas planu na start: „Mam w domu” (o.home, id składników) — typowa ilość każdego składnika, od dziś (minione
 * posiłki już zjedzone), bez ceny (już zapłacone), ważna tyle, ile otwarte opakowanie (keepDays: kurczak 2 dni,
 * ryż 60). Na liście zakupów go nie ma; summarize mówi, ile z niego wziąć.
 */
function homePantry(o, ingredients) {
  const pantry = new Map();
  for (const id of o.home || []) {
    const ing = ingredients[id];
    if (!ing) continue;
    const qty = homeQty(ing), keep = keepDays(ing);
    addLot(pantry, id, {
      ing, home: true, qty, have: qty, after: o.today, keep, expires: E.addDays(o.today, keep), value: E.basePrice(ing),
      unit: 0, reg: 0, deal: null, from: null, purchase: null,
    });
  }
  return pantry;
}

/**
 * Wycena posiłku w dniu date przy danym zapasie: najpierw resztki z wcześniejszych zakupów (jeszcze dobre), resztę
 * kupujesz w najlepszej promocji z dozwolonych sklepów ważnej tego dnia albo w cenie regularnej. commit = zapisz
 * zakupy i zużycie w zapasie. Zwraca linie składników, koszt dania (zużyte ilości), kwotę przy kasie (till),
 * wartość nowych resztek (newLeft ważone WASTE, extraPay w złotych), zużytego zapasu (reuse), zapasu z domu
 * (homeUse w złotych ceny regularnej, homeItems = suma ułamków ilości z domu) oraz zakupy.
 */
function priceSlot(r, date, ctx, pantry, commit, slotKey = null) {
  const idx = ctx.idxFor(date);
  const scale = ctx.servings / r.servings;
  const lines = [];
  const purchases = [];
  const stores = new Set();
  let cost = 0, baseCost = 0, till = 0, promoCount = 0, newLeft = 0, extraPay = 0, reuse = 0, homeUse = 0, homeItems = 0, homeFirst = 0;
  for (const item of r.ingredients) {
    const ing = ctx.ingredients[item.id];
    if (!ing) continue;
    const qty = item.qty * scale;
    const base = E.basePrice(ing);
    const w = waste(ing);
    if (item.optional) {
      // opcjonalne pokazujemy z ceną, ale ich nie kupujemy i nie liczymy (jak priceRecipe)
      const d = pickFrom(idx, item.id, qty, ing);
      lines.push({ item, ing, qty, cost: qty * (d ? Math.min(d.unit, base) : base), baseCost: qty * base, deal: d, optional: true, pantry: 0, home: 0 });
      continue;
    }
    let left = qty, lineCost = 0, lineBase = 0, deal = null, from = null, home = 0;
    const srcs = []; // zakupy, z których resztek bierze ten posiłek (lista zakupów: „na: …”)
    for (const lot of pantry.get(item.id) || []) {
      if (left <= 1e-9) break;
      if (lot.qty <= 1e-9 || lot.expires < date || (lot.home && date < lot.after)) continue;
      const q = Math.min(left, lot.qty);
      left -= q;
      if (lot.home) {
        // z domu: już zapłacone (0 zł w koszcie dania i bez „oszczędności”), premia w pick
        if (lot.qty >= lot.have - 1e-9) homeFirst++; // pierwsze danie z tym składnikiem z domu
        home += q;
        homeUse += q * lot.value;
        if (commit) lot.qty -= q;
        continue;
      }
      lineCost += q * lot.unit;
      lineBase += q * lot.reg;
      reuse += q * lot.unit * w;
      deal ||= lot.deal;
      from ||= lot.from;
      srcs.push(lot.purchase);
      if (commit) {
        lot.qty -= q;
        // resztę zjesz w dniu date, więc ten zakup nie może być wcześniej niż date − trwałość
        lot.purchase.need = maxIso(lot.purchase.need, E.addDays(date, -lot.keep));
      }
    }
    homeItems += home / qty;
    const fromPantry = qty - Math.max(0, left) - home;
    let buy = null;
    if (left > 1e-9) {
      // withSingles: zamiast promocji na N sztuk tyle, ile zjedzą ten i późniejsze posiłki (1 sztuka po cenie
      // regularnej z gazetki albo zwykłe opakowanie, sg.one = null); sg.addon: dokupka do tej promocji kupowanej
      // na tym samym wyjściu, w jej cenie i bez warunku N sztuk
      const sg = slotKey ? ctx.singles?.get(`${slotKey}|${item.id}`) : null;
      const d = sg ? sg.one : pickFrom(idx, item.id, left, ing);
      const target = sg ? Math.max(left, sg.qty) : left;
      const unit = d ? Math.min(d.unit, base) : base;
      const reg = d ? E.regularUnit(d, base) : base;
      const p = E.purchase(target, ing, sg?.addon || d?.offer || null);
      const pay = payFor(p, ing, d, target, unit, base);
      const extra = Math.max(0, p.buy - left);
      const lotUnit = p.buy > 0 ? pay / p.buy : unit;
      lineCost += left * unit;
      lineBase += left * reg;
      till += pay;
      newLeft += extra * lotUnit * w;
      extraPay += extra * lotUnit;
      if (d) deal = d;
      buy = { qty: left, pack: p.pack, packs: p.packs, piece: p.piece, buyQty: p.buy, pay, deal: d, extra, addon: !!sg?.addon };
      if (commit) {
        const keep = keepDays(ing), sealedKeep = sealedDays(ing);
        const buyOn = buyDate(ctx.start, d?.offer, date, keep);
        // najpóźniej w dniu posiłku (promocję „tylko w środy” dokładnie w ten dzień); need = najwcześniej, podnosi
        // się, gdy resztę zjesz później (wtedy kupisz bliżej, a wyjścia na zakupy liczy shoppingTrips)
        const latest = d?.offer?.days ? buyOn : date;
        const purchase = { ing, slot: slotKey, date, buyOn, latest, need: buyOn, ...buy };
        // całe nieotwarte opakowania (druga puszka, druga szynka) poczekają dłużej niż otwarta reszta
        const sealed = p.pack ? Math.floor(extra / p.pack + 1e-9) * p.pack : 0;
        const lot = { ing, unit: lotUnit, reg, deal: d, from: slotKey, purchase };
        addLot(pantry, item.id, { ...lot, qty: extra - sealed, keep, expires: E.addDays(latest, keep) });
        addLot(pantry, item.id, { ...lot, qty: sealed, keep: sealedKeep, expires: E.addDays(latest, sealedKeep) });
        purchases.push(purchase);
      }
    }
    if (deal) {
      if (!deal.offer.single) promoCount++; // 1 sztuka po cenie regularnej (engine.js, singleOf) to nie promocja
      stores.add(deal.offer.store);
    }
    cost += lineCost;
    baseCost += lineBase;
    lines.push({ item, ing, qty, cost: lineCost, baseCost: lineBase, deal, optional: false, pantry: fromPantry, home, from, srcs, buy });
  }
  return {
    lines, cost, baseCost, saved: Math.max(0, baseCost - cost), perServing: cost / ctx.servings, promoCount,
    stores: [...stores], till, newLeft, extraPay, reuse, homeUse, homeItems, homeFirst, purchases,
  };
}

// ------------------------------------------------------------------ różnorodność
// Rodzaje kaszy to osobne składniki (ceny i promocje), ale dla różnorodności jedna baza. Lista jak w engine.js:
// celowo nie importujemy jej stamtąd, bo stary engine.js z pamięci telefonu nie miałby tego eksportu.
const KASZE = ["kasza_gryczana", "kasza_jeczmienna", "kasza_jaglana", "kuskus", "bulgur"];
const BASE_GROUPS = [
  ["makaron", ["makaron", "tortellini"]], ["ryz", ["ryz"]], ["kasza", KASZE], ["ziemniaki", ["ziemniaki"]],
  ["pierogi", ["pierogi"]], ["kopytka", ["kopytka_gnocchi"]], ["tortilla", ["tortilla"]], ["ciasto", ["ciasto_francuskie"]],
  ["platki", ["platki_owsiane"]], ["pieczywo", ["chleb", "bulki", "bagietka"]],
];
const PROTEIN_GROUPS = [
  ["kurczak", ["filet_drobiowy", "udka_kurczaka"]], ["mielone", ["mieso_mielone"]], ["wieprzowina", ["wieprzowina"]],
  ["watrobka", ["watrobka"]], ["ryba", ["ryba_biala", "losos", "makrela", "makrela_puszka", "tunczyk", "sledz"]],
  ["owoce_morza", ["krewetki", "owoce_morza", "kalmary", "surimi"]],
  ["wedliny", ["kielbasa", "parowki", "boczek", "szynka"]], ["straczki", ["soczewica", "ciecierzyca", "fasola", "tofu"]],
  ["jajka", ["jajka"]], ["twarog", ["twarog", "serek_wiejski"]],
];
const SOUP_RX = /^(zupa|krem|kapuśniak|kartoflanka|barszcz|krupnik|minestrone|rosół|szybki rosół|żurek)/i;
const KINDS = new WeakMap();

/** Baza dania (zupa, makaron, ryż, pieczywo…) i główne białko — do pilnowania różnorodności planu. */
export function dishKind(r) {
  let k = KINDS.get(r);
  if (!k) {
    const ids = new Set(r.ingredients.filter((x) => !x.optional).map((x) => x.id));
    const first = (groups) => groups.find(([, list]) => list.some((id) => ids.has(id)))?.[0] || null;
    k = { base: SOUP_RX.test(r.name) ? "zupa" : first(BASE_GROUPS), protein: first(PROTEIN_GROUPS) };
    KINDS.set(r, k);
  }
  return k;
}

const NEAR = [0, 0.7, 0.5]; // dzień obok, dwa dni; dalej 0.3 (piąty makaron w tygodniu też boli)
const SIM_NEAR = [1, 0.8, 0.5, 0.5]; // podobna nazwa; dalej 0.3

/** Czy dwa dania jednego dnia to powtórka: ta sama baza (poza pieczywem) albo to samo białko. */
const sameDayClash = (k, kc) => (!!k.protein && k.protein === kc.protein) || (!!k.base && k.base !== "pieczywo" && k.base === kc.base);

/** Kara za podobieństwo do dań już w planie: nazwa (największa), baza i białko (sumowane, tego samego dnia sameDay). */
function varietyPenalty(r, date, chosen) {
  const k = dishKind(r);
  let sim = 0, sum = 0;
  for (const [key, c] of chosen) {
    const dd = Math.abs(dayDiff(key.slice(0, 10), date));
    const sc = E.similarity(r, c);
    sim = Math.max(sim, (SIM_NEAR[dd] ?? 0.3) * sc);
    const kc = dishKind(c);
    const sameBase = !!k.base && k.base === kc.base;
    const sameProtein = !!k.protein && k.protein === kc.protein;
    if (dd === 0) {
      if (sameDayClash(k, kc)) sum += PLAN.sameDay;
      else if (sameBase) sum += PLAN.base * 0.3; // kanapki rano i zupa z pieczywem wieczorem to norma
      // ten sam smak dwa razy jednego dnia (owsianka z jabłkiem rano, kasza z jabłkiem wieczorem)
      if (sc >= 0.35) sum += PLAN.sameDay * 0.5;
      continue;
    }
    const w = NEAR[dd] ?? 0.3;
    if (sameBase) sum += w * PLAN.base * (k.base === "pieczywo" ? 0.3 : 1);
    if (sameProtein) sum += w * PLAN.protein;
  }
  return sim * PLAN.similar + sum;
}

// ------------------------------------------------------------------ wybór dań
/** Najlepsze danie na posiłek s przy tym, co już jest w planie (chosen) i w zapasie. */
function pick(s, pool, chosen, pantry, ctx, o, spare) {
  const used = new Set([...chosen.values()].map((r) => r.id));
  const skip = new Set(o.skip?.[s.key] || []);
  const near = (r) => [...chosen].some(([k, c]) => c.id === r.id && Math.abs(dayDiff(k.slice(0, 10), s.date)) <= 2);
  let cands = pool.filter((r) => !used.has(r.id) && !skip.has(r.id));
  // „Owoce morza”: gdy zabraknie nowych dań z owocami morza (sprzęt, czas), zwykłe danie zamiast powtórki
  if (!cands.length && spare) cands = spare.filter((r) => !used.has(r.id) && !skip.has(r.id));
  if (!cands.length) cands = pool.filter((r) => !skip.has(r.id) && !near(r)); // za mało przepisów: powtórka, ale nie w ciągu 2 dni
  if (!cands.length) cands = pool.filter((r) => !used.has(r.id)); // „Inny” obszedł wszystkie: od początku
  if (!cands.length) cands = pool.filter((r) => !near(r));
  if (!cands.length) cands = pool;
  // ta sama baza albo to samo białko co inne danie tego dnia tylko wtedy, gdy nie ma innego wyjścia: sama kara sameDay
  // przegrywała z mocną promocją (krewetki „1+1 gratis” po 9,99 zł dwa razy dziennie w 13 z 80 planów od 23.12);
  // przy „Owoce morza” obiad i kolacja mają zwykle to samo białko i wtedy wybiera kara
  const day = [...chosen].filter(([k]) => k.slice(0, 10) === s.date).map(([, c]) => dishKind(c));
  if (day.length) {
    const calm = cands.filter((r) => !day.some((kc) => sameDayClash(dishKind(r), kc)));
    if (calm.length) cands = calm;
  }
  const S = E.SCORE;
  let best = null, bestScore = -Infinity;
  for (const r of cands) {
    const p = priceSlot(r, s.date, ctx, pantry, false);
    const savedShare = p.saved / Math.max(1, p.cost + p.saved);
    // losowość zależna od ziarna planu, posiłku i przepisu: zmiana sklepów nie miesza całego planu
    const rnd = E.seededRandom(`${o.seed}|${s.key}|${r.id}`)();
    let score = p.saved * S.saved + p.promoCount * S.promo + savedShare * S.share - p.perServing * S.perServing +
      (60 - r.time) * S.time + rnd * S.random - p.newLeft * PLAN.leftover -
      p.extraPay * PLAN.cash + p.reuse * PLAN.reuse - varietyPenalty(r, s.date, chosen);
    if (s.meal === "sniadanie" && workday(s.date)) score -= Math.max(0, r.time - 15) * PLAN.quickBreakfast;
    if (o.favorites?.has(r.id)) score += PLAN.favorite;
    score += p.homeItems * PLAN.homeItem + p.homeUse * PLAN.home + p.homeFirst * PLAN.homeFirst;
    if (score > bestScore) {
      best = r;
      bestScore = score;
    }
  }
  return best;
}

function runPlan(recipes, ingredients, offers, o, slots, stores) {
  const cache = new Map();
  const ctx = {
    ingredients, servings: o.servings, start: o.start, singles: o.singles || null,
    idxFor(date) {
      if (!cache.has(date)) cache.set(date, E.indexOffers(E.offersForDate(offers, date, { stores, withApps: o.withApps }), ingredients));
      return cache.get(date);
    },
  };
  const filt = (meal) => ({ diet: dietFor(o.diet, meal), equipment: o.equipment, maxTime: o.maxTime, exclude: o.exclude });
  const pools = Object.fromEntries(MEALS.map((m) => [m, recipes.filter((r) => r.meal.includes(m) && fits(r, filt(m)))]));
  // „Owoce morza”: zwykłe dania na posiłki, dla których zabraknie dań z owocami morza (np. tylko mikrofalówka)
  const spares = Object.fromEntries(MEALS.map((m) => [m, dietFor(o.diet, m) === "morze"
    ? recipes.filter((r) => r.meal.includes(m) && r.diet !== "morze" && fits(r, { ...filt(m), diet: "" })) : null]));
  const byId = new Map(recipes.map((r) => [r.id, r]));
  // dania zapisane w planie (także te z „Inny”) zostają, jeśli dalej pasują do filtrów (minione zawsze)
  const chosen = new Map();
  const spareFixed = new Map();
  for (const s of slots) {
    const r = byId.get(o.fixed?.[s.key]);
    if (!r || !r.meal.includes(s.meal)) continue;
    if (s.date < o.today || fits(r, filt(s.meal))) chosen.set(s.key, r);
    else if (spares[s.meal]?.includes(r)) spareFixed.set(s.key, r);
  }
  // powtórka zapisana, gdy dań było za mało (np. „Nie jem: gluten” — 4 śniadania na tydzień): gdy teraz jest danie,
  // którego w planie nie ma, wybieramy od nowa (minione zostają)
  const seen = new Set();
  for (const s of slots) {
    const r = chosen.get(s.key);
    if (!r) continue;
    if (seen.has(r.id) && s.date >= o.today) {
      const used = new Set([...chosen.values()].map((x) => x.id));
      const skip = new Set(o.skip?.[s.key] || []);
      if (pools[s.meal].some((x) => !used.has(x.id) && !skip.has(x.id))) {
        chosen.delete(s.key);
        continue;
      }
    }
    seen.add(r.id);
  }
  const fixedKeys = new Set(chosen.keys());
  // zapisane zwykłe danie przy „Owoce morza” zostaje, gdy nie ma dla niego nowego dania z owocami morza; danie
  // odrzucone przez „Inny” gdzie indziej nie wraca na miejsce innego posiłku
  const released = new Set(Object.values(o.skip || {}).flat());
  const seaLeft = (s) => pools[s.meal].some((r) => !released.has(r.id) && ![...chosen.values()].includes(r));
  const pantry = homePantry(o, ingredients);
  const out = [];
  for (const s of slots) {
    // lock: dania gotowego planu, gdy withSingles liczy tylko inne zakupy
    let r = o.lock?.get(s.key) || chosen.get(s.key);
    const keepSpare = !r && spareFixed.has(s.key) && !seaLeft(s);
    if (keepSpare) r = spareFixed.get(s.key);
    r ||= pick(s, pools[s.meal], chosen, pantry, ctx, o, spares[s.meal]);
    if (r) chosen.set(s.key, r);
    const priced = r ? priceSlot(r, s.date, ctx, pantry, true, s.key) : { lines: [], purchases: [] };
    out.push({ ...s, recipe: r || null, kept: fixedKeys.has(s.key) || keepSpare, past: s.date < o.today, ...priced });
  }
  return { slots: out, stores, pantry, pools };
}

/** Oszczędność planu w każdym sklepie (posiłki od dziś): ile dają jego promocje. */
function storeSavings(slots) {
  const m = new Map();
  for (const s of slots) {
    if (!s.recipe || s.past) continue;
    for (const l of s.lines) {
      if (l.optional || !l.deal) continue;
      const st = l.deal.offer.store;
      m.set(st, (m.get(st) || 0) + Math.max(0, l.baseCost - l.cost));
    }
  }
  return m;
}

// ------------------------------------------------------------------ plan
/**
 * Plan posiłków. opts: { start: "RRRR-MM-DD", days: 1–7, meals: ["sniadanie", "obiad", "kolacja"],
 *   diet: ""|"wege"|"mieso"|"morze", equipment: ["kuchenka", …], maxTime, servings, stores, withApps,
 *   exclude: wynik noEat („Nie jem”), favorites: [id, …] (ulubione, PLAN.favorite), home: [id, …] („Mam w domu”, homePantry),
 *   fixed: { "data|posiłek": idPrzepisu }, skip: { "data|posiłek": [id, …] }, seed, today }
 * Zapisane dania (fixed), które nie pasują już do filtrów — także do „Nie jem” — planer wybiera od nowa.
 * Dania wybiera po kolei, dzień po dniu, z zapasem resztek z wcześniejszych zakupów; potem odrzuca sklepy, które
 * dają za małą oszczędność, i liczy plan jeszcze raz bez nich. Posiłki przed today są „minione”: nie wchodzą
 * do listy zakupów ani do sum.
 */
export function planMeals(recipes, ingredientsList, offers, opts) {
  const ingredients = Object.fromEntries(ingredientsList.map((i) => [i.id, i]));
  const o = {
    servings: 2, withApps: true, seed: 0, ...opts,
    days: Math.min(7, Math.max(1, Math.round(opts.days || 1))),
    meals: MEALS.filter((m) => (opts.meals?.length ? opts.meals : MEALS).includes(m)),
    today: opts.today || opts.start,
    stores: opts.stores?.length ? opts.stores : Object.keys(E.STORES),
    favorites: new Set(opts.favorites || []),
    home: [...new Set(opts.home || [])],
  };
  const slots = planSlots(o.start, o.days, o.meals);
  let stores = [...o.stores];
  let res = runPlan(recipes, ingredients, offers, o, slots, stores);
  for (let i = 0; i < o.stores.length; i++) {
    const sav = storeSavings(res.slots);
    if (sav.size <= 1) break;
    const [weak, amount] = [...sav].sort((a, b) => a[1] - b[1])[0];
    const cost = res.slots.reduce((t, s) => t + (s.recipe && !s.past ? s.cost : 0), 0);
    if (amount >= Math.max(PLAN.minStoreSaving, PLAN.minStoreShare * cost)) break;
    stores = stores.filter((s) => s !== weak);
    res = runPlan(recipes, ingredients, offers, o, slots, stores);
  }
  const bulk = withBulk(res, recipes, ingredients, offers, o, slots);
  return summarize(withSingles(bulk.res, recipes, ingredients, offers, { ...o, singles: bulk.singles }, slots), o);
}

const planTill = (r) => r.slots.reduce((t, s) => t + (s.recipe && !s.past ? s.till : 0), 0);
const dealStores = (r) => new Set(r.slots.flatMap((s) => (s.recipe && !s.past ? s.lines : []))
  .filter((l) => l.deal && !l.optional).map((l) => l.deal.offer.store));

/**
 * Zakupy na zapas — odwrotnie niż withSingles. Danie po daniu planer nie widzi dwóch rzeczy: promocji na kilka
 * opakowań („drugi 60% taniej”, „przy zakupie 2 szt.”), która przy jednym daniu przegrywa ze zwykłym opakowaniem
 * (resztki i gotówka dziś, pickDeal), choć resztę zjadłyby kolejne dania (krewetki na tydzień z owocami morza,
 * makaron na kilka obiadów), i promocji, która kończy się przed kolejnym daniem z tym składnikiem (krewetki
 * z zamrażarki w poniedziałek po cenie z niedzieli). Gotowy plan sprawdzamy: składnik kupowany kilka razy, a w dniu
 * pierwszego zakupu jest promocja, za którą wszystkie te zakupy wyszłyby taniej. Liczymy te same dania jeszcze raz
 * z pierwszym zakupem w tej promocji na potrzeby kolejnych posiłków (trwałość pilnuje zapas planu) i bierzemy wynik,
 * gdy kwota przy kasie spada — z nowego sklepu co najmniej o tyle, ile musi dać sklep w planie (minStoreSaving,
 * minStoreShare). Zwraca plan i zakupy do zachowania przy withSingles (klucz posiłek|składnik, jak ctx.singles).
 */
function withBulk(res, recipes, ingredients, offers, o, slots) {
  const buys = new Map(); // składnik -> zakupy w kolejności posiłków
  for (const s of res.slots) {
    if (!s.recipe || s.past) continue;
    for (const p of s.purchases) buys.set(p.ing.id, [...(buys.get(p.ing.id) || []), p]);
  }
  const kept = new Map(); // zakup -> ile z niego zostało po planie
  for (const lots of res.pantry.values()) for (const lot of lots) if (lot.purchase) kept.set(lot.purchase, (kept.get(lot.purchase) || 0) + lot.qty);
  const idx = new Map();
  const idxFor = (date) => {
    if (!idx.has(date)) idx.set(date, E.indexOffers(E.offersForDate(offers, date, { stores: o.stores, withApps: o.withApps }), ingredients));
    return idx.get(date);
  };
  const cost = res.slots.reduce((t, s) => t + (s.recipe && !s.past ? s.cost : 0), 0);
  const newStore = Math.max(PLAN.minStoreSaving, PLAN.minStoreShare * cost); // jak przy odrzucaniu sklepów w planMeals
  const have = dealStores(res);
  const cands = [];
  for (const [id, ps] of buys) {
    if (ps.length < 2) continue;
    const first = ps[0], ing = first.ing, base = E.basePrice(ing);
    // ile zjedzą posiłki z tych zakupów, także te, które biorą resztki z zapasu
    const need = Math.max(ps.reduce((t, p) => t + p.qty, 0), ps.reduce((t, p) => t + p.buyQty - (kept.get(p) || 0), 0));
    const paid = ps.reduce((t, p) => t + p.pay, 0);
    let best = null;
    for (const d of [...(idxFor(first.date).get(id)?.values() || [])].flatMap((e) => e.all || [e])) {
      if (d.offer.single) continue;
      let qty = need, q = E.purchase(need, ing, d.offer);
      // „drugi 60% taniej”, „1+1 gratis”: cena promocji tylko za pełne pary i zestawy
      if (q.pack && q.packs % d.offer.min_qty && PER_GROUP.test(d.offer.mechanic || "")) {
        qty = Math.ceil(q.packs / d.offer.min_qty) * d.offer.min_qty * q.pack;
        q = E.purchase(qty, ing, d.offer);
      }
      const gain = paid - payFor(q, ing, d, qty, Math.min(d.unit, base), base);
      // nowy sklep musi dać tyle, ile każdy sklep w planie — inaczej szkoda na niego próby
      if (gain <= (have.has(d.offer.store) ? PLAN.bulkGain : newStore)) continue;
      if (!best || gain > best.gain) best = { key: `${first.slot}|${id}`, d, qty, gain };
    }
    if (best) cands.push(best);
  }
  let out = res;
  const singles = new Map(o.singles || []);
  if (!cands.length) return { res, singles };
  const lock = new Map(res.slots.filter((s) => s.recipe).map((s) => [s.key, s.recipe]));
  for (const c of cands.sort((a, b) => b.gain - a.gain).slice(0, PLAN.bulkTries)) {
    const more = new Map(singles).set(c.key, { one: c.d, qty: c.qty });
    const alt = runPlan(recipes, ingredients, offers, { ...o, lock, singles: more }, slots, res.stores);
    const min = dealStores(out).has(c.d.offer.store) ? 0.005 : newStore;
    if (planTill(alt) < planTill(out) - min) {
      out = alt;
      singles.set(c.key, more.get(c.key));
    }
  }
  return { res: out, singles };
}

/**
 * Promocja „przy zakupie N szt.” opłaca się, gdy zjesz te sztuki. Plan układamy z promocjami (jogurt z trójpaku
 * często trafia do kolejnych śniadań), a gotowy plan sprawdzamy: ile z każdego takiego zakupu zjadły ten i późniejsze
 * posiłki. Gdy sztuki ponad potrzebę zostają, liczymy te same dania jeszcze raz z zakupem tylko potrzebnych sztuk —
 * po cenie regularnej z gazetki (engine.js, singleOf) albo w zwykłym opakowaniu — jeśli przy kasie wychodzi taniej
 * niż promocja pomniejszona o wartość zbędnych sztuk (PLAN.spare). Wynik bierzemy tylko wtedy, gdy kwota spada.
 */
function withSingles(res, recipes, ingredients, offers, o, slots) {
  const kept = new Map(); // zakup -> ile z niego zostało po planie (zepsute też, bo nikt ich nie zjadł)
  for (const lots of res.pantry.values()) for (const lot of lots) if (lot.purchase) kept.set(lot.purchase, (kept.get(lot.purchase) || 0) + lot.qty);
  const promoStores = new Set(); // sklepy, do których i tak idziesz po promocje
  const cands = [];
  for (const s of res.slots) {
    if (!s.recipe || s.past) continue;
    for (const p of s.purchases) {
      if (!p.deal) continue;
      const alts = p.deal.offer.min_qty > 1 && p.packs ? cheaperThan(p, kept.get(p) || 0) : [];
      if (alts.length) cands.push({ key: `${s.key}|${p.ing.id}`, alts });
      else promoStores.add(p.deal.offer.store);
    }
  }
  const singles = new Map(o.singles || []); // zakupy z withBulk zostają
  let added = 0;
  for (const { key, alts } of cands) {
    // sklep tylko po sztuki w cenie regularnej to zbędne wyjście, gdy po promocje idziesz do innych
    const a = alts.find((x) => !x.one || !promoStores.size || promoStores.has(x.one.offer.store));
    if (a) {
      singles.set(key, a);
      added++;
    }
  }
  if (!added) return res;
  const lock = new Map(res.slots.filter((s) => s.recipe).map((s) => [s.key, s.recipe]));
  const alt = runPlan(recipes, ingredients, offers, { ...o, lock, singles }, slots, res.stores);
  const till = (r) => r.slots.reduce((t, s) => t + (s.recipe && !s.past ? s.till : 0), 0);
  if (!(till(alt) < till(res) - 0.005)) return res;
  // sztuka na tym samym wyjściu co zakup tej promocji „przy zakupie N szt.”: razem i tak co najmniej N sztuk, więc
  // dokupka w cenie promocji (przepis pokazuje promocję, a summarize łączy oba zakupy w jedną pozycję listy)
  const add = twins(alt, o);
  if (!add.size) return alt;
  const more = new Map(singles);
  for (const [key, a] of add) more.set(key, { ...singles.get(key), ...a });
  const alt2 = runPlan(recipes, ingredients, offers, { ...o, lock, singles: more }, slots, res.stores);
  return twins(alt2, o, true) && till(alt2) < till(alt) - 0.005 ? alt2 : alt;
}

/**
 * Sztuki bez promocji (withSingles) kupione na tym samym wyjściu co ta sama promocja „przy zakupie N szt.”:
 * klucz posiłek|składnik → { one: promocja, addon: jej oferta bez warunku N sztuk, w tym samym opakowaniu }.
 * Cenę promocji od N sztuk wzwyż zakłada też E.purchase. Przy „1+1 gratis”, „drugi 50% taniej” (PER_GROUP)
 * promocja obejmuje pełne pary i zestawy, więc trzecia sztuka zostaje osobną pozycją po cenie regularnej.
 * Z check: czy każda dokupka nadal trafia na wyjście z zakupem promocji (inaczej jej cena nie obowiązuje).
 */
const PER_GROUP = /gratis|drug|grosz/i;
function twins(r, o, check = false) {
  const buys = [];
  for (const s of r.slots) {
    if (!s.recipe || s.past) continue;
    for (const p of s.purchases) {
      const lo = maxIso(p.need, o.today);
      buys.push({ p, lo, hi: p.latest < lo ? lo : p.latest });
    }
  }
  shoppingTrips(buys);
  const multi = new Map(); // oferta|wyjście → zakup promocji (co najmniej N sztuk)
  for (const { p, trip } of buys) {
    if (p.deal && !p.deal.offer.single && !p.addon && p.deal.offer.min_qty > 1 && p.packs >= p.deal.offer.min_qty) {
      multi.set(`${p.deal.offer.id}|${trip}`, p);
    }
  }
  if (check) return buys.every(({ p, trip }) => !p.addon || multi.has(`${p.deal.offer.id}|${trip}`));
  const out = new Map();
  for (const { p, trip } of buys) {
    const d = p.deal?.offer.single ? p.deal.of : null;
    const t = d && multi.get(`${d.offer.id}|${trip}`);
    if (!t || !t.pack || t.piece || d.offer.price == null || /^(kg|l)$/.test(d.offer.price_per || "") ||
      PER_GROUP.test(d.offer.mechanic || "")) continue;
    out.set(`${p.slot}|${p.ing.id}`, { one: d, addon: { ...d.offer, min_qty: 1, pack_qty: t.pack } });
  }
  return out;
}

/**
 * Zamiast zakupu p (promocja na N sztuk, po planie zostało z niego leftAfter) tyle, ile zjadły posiłki: 1 sztuka
 * po cenie regularnej (deal.one) albo zwykłe opakowanie (one = null). Tylko tańsze przy kasie niż promocja
 * pomniejszona o wartość zbędnych sztuk; najpierw największy zysk. [{ one, qty, gain }]
 */
function cheaperThan(p, leftAfter) {
  const ing = p.ing, base = E.basePrice(ing);
  const need = Math.max(p.qty, p.buyQty - leftAfter); // ten posiłek i późniejsze z tego zakupu
  const out = [];
  for (const a of p.deal.one ? [p.deal.one, null] : [null]) {
    const unit = a ? Math.min(a.unit, base) : base;
    const q = E.purchase(need, ing, a?.offer || null);
    const spare = Math.max(0, p.buyQty - q.buy) * unit * (1 - waste(ing)) * PLAN.spare;
    const gain = p.pay - spare - payFor(q, ing, a, need, unit, base);
    if (gain > 0.005) out.push({ one: a, qty: need, gain });
  }
  return out.sort((x, y) => y.gain - x.gain);
}

/**
 * Wyjścia na zakupy: każdy zakup ma okno [lo, hi] — od najwcześniejszego dnia (świeżość do posiłku i do ostatniego
 * dnia, w którym zjesz resztę, początek promocji, dziś) do dnia posiłku. Najmniej wyjść daje zachłanne pokrycie: wyjście w ostatni dzień okna, które kończy się
 * najwcześniej, a każdy zakup trafia na pierwsze wyjście w swoim oknie.
 */
function shoppingTrips(buys) {
  const trips = [];
  for (const b of [...buys].sort((a, c) => byIso(a.hi, c.hi))) {
    if (!trips.some((t) => t >= b.lo && t <= b.hi)) trips.push(b.hi);
  }
  trips.sort(byIso);
  for (const b of buys) b.trip = trips.find((t) => t >= b.lo && t <= b.hi);
  return trips;
}

function summarize(res, o) {
  const future = res.slots.filter((s) => s.recipe && !s.past);
  const buys = [];
  for (const s of future) {
    for (const p of s.purchases) {
      const lo = maxIso(p.need, o.today);
      buys.push({ ...p, src: p, lo, hi: p.latest < lo ? lo : p.latest });
    }
  }
  const tripDays = shoppingTrips(buys);
  for (const b of buys) b.src.trip = b.trip; // resztki: trwałość od prawdziwego dnia zakupu
  // ten sam składnik z tej samej oferty na tym samym wyjściu to jedna pozycja (także promocja i dokupka do niej)
  const lines = new Map();
  const lineOf = new Map(); // zakup -> pozycja listy
  for (const p of buys) {
    const key = `${p.ing.id}|${p.deal?.offer.id || "-"}|${p.trip}`;
    let l = lines.get(key);
    if (!l) {
      l = { key, ing: p.ing, deal: p.deal, store: p.deal?.offer.store || null, trip: p.trip, pack: p.pack, piece: p.piece, packs: 0, buyQty: 0, qty: 0, pay: 0, uses: [] };
      lines.set(key, l);
    }
    l.packs += p.packs || 0;
    l.buyQty += p.buyQty;
    l.qty += p.qty;
    l.pay += p.pay;
    if (!l.uses.includes(p.slot)) l.uses.push(p.slot);
    if (l.pack !== p.pack) l.pack = null; // różne opakowania tej samej oferty: pokażemy samą ilość
    lineOf.set(p.src, l);
  }
  // „na: …” to też posiłki, które zjedzą resztę zakupu z zapasu (krewetki z zamrażarki na kilka obiadów)
  const order = new Map(res.slots.map((s, i) => [s.key, i]));
  for (const s of future) {
    for (const ln of s.lines) {
      for (const src of ln.srcs || []) {
        const l = lineOf.get(src);
        if (l && !l.uses.includes(s.key)) l.uses.push(s.key);
      }
    }
  }
  for (const l of lines.values()) l.uses.sort((a, b) => order.get(a) - order.get(b));
  const shopping = [...lines.values()].sort((a, b) =>
    byIso(a.trip, b.trip) || (a.store || "~").localeCompare(b.store || "~") || a.ing.cat.localeCompare(b.ing.cat) ||
    a.ing.name.localeCompare(b.ing.name, "pl"));
  const trips = tripDays.map((date) => {
    const ls = shopping.filter((l) => l.trip === date);
    return { date, lines: ls, pay: ls.reduce((t, l) => t + l.pay, 0), stores: [...new Set(ls.map((l) => l.store).filter(Boolean))] };
  });
  const sum = (xs, f) => xs.reduce((t, x) => t + f(x), 0);
  const cost = sum(future, (s) => s.cost);
  const totals = {
    till: sum(shopping, (l) => l.pay), cost, saved: sum(future, (s) => s.saved), meals: future.length,
    perServing: future.length ? cost / (future.length * o.servings) : 0, promoCount: sum(future, (s) => s.promoCount),
  };
  const days = [];
  for (const s of res.slots) {
    if (!days.length || days[days.length - 1].date !== s.date) days.push({ date: s.date, past: s.past, slots: [] });
    days[days.length - 1].slots.push(s);
  }
  const end = E.addDays(o.start, o.days - 1);
  return {
    start: o.start, end, today: o.today, servings: o.servings, slots: res.slots, days, shopping, trips, totals,
    pantryItems: [...new Set(future.flatMap((s) => s.recipe.pantry || []))],
    home: homeUsage(res.pantry),
    stores: [...new Set(shopping.map((l) => l.store).filter(Boolean))],
    // sklepy planu; withBulk może wrócić do sklepu odrzuconego wcześniej za małą oszczędność
    allowedStores: [...new Set([...res.stores, ...shopping.map((l) => l.store).filter(Boolean)])],
    leftovers: leftoversAfter(res.pantry, o, end),
    poolSizes: Object.fromEntries(Object.entries(res.pools).map(([m, p]) => [m, p.length])),
  };
}

/**
 * „Mam w domu” po planie: [{ ing, qty, have }] — qty = ile plan bierze z domu (0 = żadne danie go nie użyło,
 * np. kurczak przy diecie wege albo po 2 dniach), have = ile zakładaliśmy (homeQty). Kolejność jak w o.home.
 */
function homeUsage(pantry) {
  const out = [];
  for (const lots of pantry.values()) for (const lot of lots) if (lot.home) out.push({ ing: lot.ing, qty: lot.have - lot.qty, have: lot.have });
  return out;
}

/** Co zostanie po planie z zakupów od dziś: [{ ing, qty, value, keeps }], keeps = poczeka na kolejne dni. */
function leftoversAfter(pantry, o, end) {
  const out = [];
  for (const lots of pantry.values()) {
    for (const lot of lots) {
      if (lot.home || lot.qty <= 1e-6 || !lot.from || lot.from.slice(0, 10) < o.today) continue;
      const exp = lot.purchase.trip ? E.addDays(lot.purchase.trip, lot.keep) : lot.expires;
      const keeps = exp > E.addDays(end, 2);
      const prev = out.find((x) => x.ing === lot.ing && x.keeps === keeps);
      if (prev) {
        prev.qty += lot.qty;
        prev.value += lot.qty * lot.unit;
      } else out.push({ ing: lot.ing, qty: lot.qty, value: lot.qty * lot.unit, keeps });
    }
  }
  return out.sort((a, b) => b.value - a.value);
}
