// Silnik "Obiad z Promki": dobiera przepisy do promocji z danego dnia.
// Czyste funkcje bez DOM — testy: node --test tests/engine.test.mjs

/** Wersja zestawu plików (jak w planner.js i app.js): inna = telefon podał z pamięci stary plik. */
export const API = 14;

export const STORES = {
  biedronka: { name: "Biedronka", color: "#E2231A" },
  lidl: { name: "Lidl", color: "#0050AA" },
  aldi: { name: "Aldi", color: "#1E3A8A" },
  netto: { name: "Netto", color: "#FFD950" },
  dino: { name: "Dino", color: "#7AB51D" },
  kaufland: { name: "Kaufland", color: "#A61E22" },
  stokrotka: { name: "Stokrotka", color: "#E8A100" },
  auchan: { name: "Auchan", color: "#7A3E9D" },
  zabka: { name: "Żabka", color: "#00A651" },
};

const APP_RX = /aplikac|kart|kupon|app|żappk|zappk|lidl plus/i;

export function requiresApp(o) {
  return !!(o.requires && APP_RX.test(o.requires));
}

/** Czy oferta obowiązuje w dniu YYYY-MM-DD (także "tylko w środy 2.12 i 9.12" = lista days). */
export function validOn(o, date) {
  return o.valid_from <= date && o.valid_to >= date && (!o.days || o.days.includes(date));
}

/** Czy gazetka (albo oferta) jeszcze trwa lub dopiero się zacznie w dniu YYYY-MM-DD; bez daty końca = trwa. */
export function notEnded(x, date) {
  return !x.valid_to || x.valid_to >= date;
}

/** Oferty ważne w danym dniu (YYYY-MM-DD) w wybranych sklepach, przydatne do liczenia. */
export function offersForDate(offers, date, { stores = null, withApps = true } = {}) {
  return offers.filter(
    (o) =>
      o.ingredient &&
      validOn(o, date) &&
      (!stores || stores.includes(o.store)) &&
      // inny warunek niż aplikacja lub karta („dobierz do zakupów za min. 10 zł”) może nie być spełniony, więc go nie liczymy
      (!o.requires || (withApps && requiresApp(o))) &&
      (o.unit_price != null || o.factor != null),
  );
}

/**
 * Indeks: składnik -> sklep -> najlepsza oferta (najniższa cena jednostkowa), a w all wszystkie oferty tego sklepu
 * tańsze niż zwykle: przy małej ilości w przepisie mniejsze opakowanie bywa lepsze niż najtańszy kilogram (pickDeal).
 * Promocja „przy zakupie N szt.” ma w all także zakup 1 sztuki po cenie regularnej z gazetki (singleOf).
 */
export function indexOffers(offers, ingredients) {
  const idx = new Map();
  for (const o of offers) {
    const ing = ingredients[o.ingredient];
    if (!ing) continue;
    const unit = offerUnitPrice(o, ing);
    if (unit == null) continue;
    const base = basePrice(ing);
    if (unit >= base * 0.98) continue; // nie taniej niż zwykła cena w dyskoncie: dla studenta to żadna okazja
    let byStore = idx.get(o.ingredient);
    if (!byStore) idx.set(o.ingredient, (byStore = new Map()));
    const d = { offer: o, unit };
    const one = singleOf(o, ing);
    if (one) [d.one, one.of] = [one, d]; // planer sięga po nią, gdy sztuki z promocji zostają nietknięte (withSingles)
    const ds = one && one.unit < base * 0.98 ? [d, one] : [d];
    const cur = byStore.get(o.store);
    if (!cur) byStore.set(o.store, { ...d, all: ds });
    else {
      cur.all.push(...ds);
      if (unit < cur.unit) byStore.set(o.store, { ...d, all: cur.all });
    }
  }
  return idx;
}

const BIG_PACK_RX = /\b(mega|maxi)\s*pak|\bxxl\b|duża paka|rodzinn|próżniow/i; // „schab pakowany próżniowo” = cały kawałek
const packFromPrice = (o) =>
  /^(szt|opak)$/.test(o.price_per || "") && o.price > 0 && o.unit_price > 0 ? Math.round((o.price / o.unit_price) * 10) / 10 : null;

/**
 * Ile trzeba kupić, żeby mieć qty składnika. Z promocją: opakowania z gazetki (także „przy zakupie 3 szt.”),
 * a na wagę — całe sztuki warzyw. Bez promocji: opakowanie z cennika, całe sztuki warzyw (piece: papryka ok. 200 g)
 * albo dokładnie tyle, ile trzeba (loose: mięso, ryby, ziemniaki na wagę).
 * Wynik: pack (null = na wagę), packs, buy = ile zabierasz do domu, piece = liczone w sztukach warzyw.
 */
export function purchase(qty, ing, o = null) {
  const byPiece = ing.unit === "g" && !!ing.piece && !ing.loose;
  let pack;
  if (!o) pack = ing.loose ? null : byPiece ? ing.piece : ing.pack.qty;
  // cena za kg „Mega Paka” / XXL: w opakowaniu jest co najmniej kilogram, a nie tyle, ile potrzebujesz
  else if (/^(kg|l)$/.test(o.price_per || "")) pack = byPiece ? ing.piece : BIG_PACK_RX.test(o.name || "") ? 1000 : null;
  // bez gramatury: z ceny za sztukę i ceny jednostkowej (jaja za 14,99 zł po 0,75 zł = 20 jaj), a przy „2+1 gratis”,
  // „drugi 50% taniej” bez żadnej z nich zwykłe opakowanie (mięso na wagę: ok. 500 g)
  else pack = o.pack_qty || packFromPrice(o) || (o.min_qty > 1 ? (ing.loose ? 500 : ing.pack.qty) : null);
  const piece = byPiece && pack === ing.piece;
  // sztuki warzyw bywają większe (cebula 120–150 g), opakowania mają stałą wagę
  let packs = pack ? Math.max(1, Math.ceil(qty / pack - (piece ? 0.25 : 0.05))) : null;
  if (packs && o?.min_qty > 1) packs = Math.max(packs, o.min_qty); // "przy zakupie 3 szt."
  return { pack, packs, buy: packs ? packs * pack : qty, piece };
}

/**
 * Ten sam produkt co promocja „przy zakupie N szt.”, ale 1 sztuka po cenie regularnej z gazetki: do jednego dania
 * jeden jogurt za 1,03 zł bywa lepszy niż trzy za 2,37 zł (dla przepisu wybiera pickDeal, licząc resztki; planer
 * dopiero po ułożeniu planu, gdy sztuki z promocji nie są potrzebne). To nie promocja: regularUnit daje zero
 * oszczędności, a offer.single opisuje promocję („0,79 zł dopiero przy 3 szt.”).
 */
function singleOf(o, ing) {
  if (!(o.min_qty > 1) || o.unit_price == null || !(o.price > 0) || !(o.regular_price > o.price)) return null;
  const unit = o.unit_price * (o.regular_price / o.price);
  // to samo opakowanie co w promocji (purchase), tylko bez warunku liczby sztuk
  const pack = /^(kg|l)$/.test(o.price_per || "") ? o.pack_qty : o.pack_qty || packFromPrice(o) || (ing.loose ? 500 : ing.pack.qty);
  return {
    unit,
    offer: {
      ...o, id: `${o.id}~1`, price: o.regular_price, unit_price: unit, regular_price: null, discount: null, min_qty: 1,
      mechanic: null, factor: null, requires: null, estimated: false, days: null, pack_qty: pack ?? null, promo: false,
      single: { price: o.price, min_qty: o.min_qty, mechanic: o.mechanic || null, requires: o.requires || null },
    },
  };
}

/**
 * Jaką część resztek (kupionych ponad przepis) liczymy jako stratę przy wyborze promocji: kasza czy puszka
 * poczeka do następnego obiadu, mięso można zamrozić, śmietana i pieczywo szybko się psują.
 */
export const LEFTOVER_WASTE = {
  zboza: 0.15, puszki: 0.15, mrozonki: 0.15, dodatki: 0.15, mieso: 0.25, ryby: 0.25, nabial: 0.3, warzywa: 0.3, pieczywo: 0.5,
};

/**
 * Najlepsza z promocji (cands) dla qty składnika albo null, gdy lepiej kupić bez promocji. Porównujemy koszt
 * zużytej ilości plus część resztek (LEFTOVER_WASTE): 6 litrów mleka („przy zakupie 6 szt.”) do 100 ml sosu
 * albo 4 kg cebuli do jednej cebuli to dla studenta gorszy wybór niż zwykłe małe opakowanie.
 */
export function pickDeal(cands, qty, ing) {
  const base = basePrice(ing);
  // mrożone owoce morza (frozen) są na liście przy rybach, ale otwarta paczka poczeka w zamrażarce jak mrożonki
  const w = LEFTOVER_WASTE[ing.frozen ? "mrozonki" : ing.cat] ?? 0.3;
  const eff = (unit, o) => qty * unit + Math.max(0, purchase(qty, ing, o).buy - qty) * unit * w;
  let best = null;
  let bestEff = eff(base, null);
  for (const d of cands) {
    const e = eff(Math.min(d.unit, base), d.offer);
    if (e < bestEff - 1e-9) {
      best = d;
      bestEff = e;
    }
  }
  return best;
}

export function basePrice(ing) {
  return ing.pack.price / ing.pack.qty;
}

export function offerUnitPrice(o, ing) {
  if (o.unit_price != null) return o.unit_price;
  if (o.factor != null) return basePrice(ing) * o.factor; // np. "1+1 gratis" bez ceny: szacunek od ceny bazowej
  return null;
}

/**
 * Cena jednostkowa "bez promocji" do liczenia oszczędności. Gdy gazetka podaje cenę regularną tego produktu,
 * liczymy od niej (pierogi 1 kg za 6,49 zamiast 8,99 to 2,50 zł/kg taniej), a nie od ceny orientacyjnej
 * składnika - ta bywa dla innego opakowania (pierogi 400 g za 8,99) i zawyżałaby oszczędność.
 * Nigdy więcej niż cena orientacyjna.
 */
export function regularUnit(deal, base) {
  const o = deal.offer;
  const unit = Math.min(deal.unit, base);
  if (o.single) return unit; // 1 sztuka po cenie regularnej (singleOf): nic nie oszczędzasz
  if (o.unit_price != null && o.price > 0 && o.regular_price != null) {
    return Math.min(base, Math.max(unit, unit * (o.regular_price / o.price)));
  }
  return base;
}

/**
 * Wycena przepisu. store = id sklepu (zakupy w jednym sklepie) albo "mix" (najtaniej z wybranych).
 * Zwraca linie składników, koszt całkowity, za porcję i oszczędność względem cen regularnych.
 */
export function priceRecipe(recipe, ingredients, idx, { store = "mix", servings = recipe.servings } = {}) {
  const scale = servings / recipe.servings;
  const lines = [];
  let total = 0, baseTotal = 0, promoCount = 0;
  const usedStores = new Set();
  for (const item of recipe.ingredients) {
    const ing = ingredients[item.id];
    if (!ing) continue;
    const qty = item.qty * scale;
    const base = basePrice(ing);
    // "mix" = oferty ze wszystkich wybranych sklepów, inaczej tylko z jednego; wybór z uwzględnieniem opakowań
    const byStore = idx.get(item.id);
    const entries = !byStore ? [] : store === "mix" ? [...byStore.values()] : byStore.has(store) ? [byStore.get(store)] : [];
    const deal = pickDeal(entries.flatMap((e) => e.all || [e]), qty, ing);
    const unit = deal ? Math.min(deal.unit, base) : base;
    const cost = qty * unit;
    const regular = deal ? regularUnit(deal, base) : base;
    const line = { item, ing, qty, cost, baseCost: qty * regular, deal, optional: !!item.optional };
    lines.push(line);
    if (item.optional) continue;
    total += cost;
    baseTotal += qty * regular;
    if (deal) {
      if (!deal.offer.single) promoCount++;
      usedStores.add(deal.offer.store);
    }
  }
  return {
    recipe,
    store,
    servings,
    lines,
    total,
    perServing: total / servings,
    saved: Math.max(0, baseTotal - total),
    promoCount,
    stores: [...usedStores],
  };
}

/** Najlepszy plan zakupów: najpierw jeden sklep (wygodniej), "mix" tylko gdy wyraźnie taniej. */
export function bestPlan(recipe, ingredients, idx, stores, servings) {
  let best = null;
  for (const s of stores) {
    const p = priceRecipe(recipe, ingredients, idx, { store: s, servings });
    if (!best || p.total < best.total - 0.005 || (Math.abs(p.total - best.total) < 0.005 && p.promoCount > best.promoCount)) best = p;
  }
  const mix = priceRecipe(recipe, ingredients, idx, { store: "mix", servings });
  if (!best || (mix.stores.length > 1 && mix.total < best.total - 2.0)) return { best: mix, single: best, mix };
  return { best, single: best, mix };
}

/** Pseudolosowość zależna od ziarna — ta sama kolejność przez cały dzień, inna po "Losuj". */
export function seededRandom(seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ rotacja i różnorodność
/**
 * Rotacja propozycji, żeby przez tydzień tej samej gazetki nie wygrywały codziennie te same dania.
 * Co było „Pomysłem na dziś” (hero) albo w pierwszej trzynastce (shown) w poprzednich dniach tego samego
 * tygodnia, traci punkty; kara maleje z każdym dniem (decay). Podobne dania w pierwszych `visible` miejscach
 * rozsuwa kara similar × podobieństwo (0–1).
 */
export const ROTATION = { visible: 13, hero: 3.5, shown: 1.6, decay: 0.7, similar: 3.5 };

/** Przesunięcie daty YYYY-MM-DD o n dni (w UTC, więc bez kłopotów ze zmianą czasu). */
export function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Poniedziałek tygodnia, w którym leży data YYYY-MM-DD. */
export function weekStart(iso) {
  return addDays(iso, -((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7));
}

/** Rodzaje kaszy to osobne składniki (promocja na gryczaną nie trafia do kuskusu), ale dla różnorodności to jedna baza. */
const KASZE = ["kasza_gryczana", "kasza_jeczmienna", "kasza_jaglana", "kuskus", "bulgur"];
const BASES = [
  ["makaron", ["makaron"]], ["tortellini", ["tortellini"]], ["pierogi", ["pierogi"]], ["kopytka", ["kopytka_gnocchi"]],
  ["ryż", ["ryz"]], ["kasza", KASZE], ["ziemniaki", ["ziemniaki"]], ["tortilla", ["tortilla"]],
  ["ciasto", ["ciasto_francuskie"]], ["pieczywo", ["chleb", "bulki", "bagietka"]],
];
const DISTINCT_BASES = new Set(["tortellini", "pierogi", "kopytka", "tortilla", "ciasto"]);
const PROTEINS = [
  ["kurczak", ["filet_drobiowy", "udka_kurczaka"]], ["mielone", ["mieso_mielone"]], ["wieprzowina", ["wieprzowina"]],
  ["wątróbka", ["watrobka"]], ["ryba", ["ryba_biala", "losos", "makrela", "makrela_puszka", "tunczyk", "sledz", "krewetki"]],
  ["wędliny", ["kielbasa", "parowki", "boczek", "szynka"]], ["strączki", ["soczewica", "ciecierzyca", "fasola", "tofu"]],
  ["ser", ["twarog", "feta", "mozzarella", "ser_zolty", "ser_topiony"]], ["jajka", ["jajka"]],
];
const SOUP_RX = /^(zupa|krem|kapuśniak|kartoflanka|barszcz|krupnik|minestrone|rosół|szybki rosół|żurek)/i;
const PROFILES = new WeakMap();

/** Rdzenie słów z nazwy (6 liter: „ziemniakami” = „ziemniaki”), baza dania, główne białko, czy to zupa. */
function profile(r) {
  let p = PROFILES.get(r);
  if (!p) {
    const ids = new Set(r.ingredients.filter((x) => !x.optional).map((x) => x.id));
    const first = (groups) => groups.find(([, list]) => list.some((id) => ids.has(id)))?.[0] || null;
    const words = new Set(
      r.name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2).map((w) => w.slice(0, 6)),
    );
    p = { words, base: first(BASES), protein: first(PROTEINS), soup: SOUP_RX.test(r.name) };
    PROFILES.set(r, p);
  }
  return p;
}

/** Podobieństwo dwóch przepisów 0–1: wspólne słowa w nazwie, ta sama baza i to samo białko, dwie zupy. */
export function similarity(a, b) {
  const p = profile(a), q = profile(b);
  let common = 0;
  for (const w of p.words) if (q.words.has(w)) common++;
  let s = common / Math.max(1, p.words.size + q.words.size - common);
  if (p.base && p.base === q.base) {
    if (p.protein && p.protein === q.protein) s = Math.max(s, 0.6);
    else if (DISTINCT_BASES.has(p.base)) s = Math.max(s, 0.4);
  }
  if (p.soup && q.soup) s = Math.max(s, 0.3);
  return s;
}

/**
 * Kolejność z rozrzuceniem podobnych dań: pierwsze n miejsc wybierane po kolei, a każde danie traci
 * weight × największe podobieństwo do już wybranych. score w wyniku to wynik po tej karze, a od drugiego
 * miejsca nierosnący. notFirst = id przepisów, które nie mogą być pierwsze (chyba że nie ma innych).
 */
export function diversify(items, n = ROTATION.visible, weight = ROTATION.similar, notFirst = null) {
  const pool = [...items].sort((a, b) => b.score - a.score);
  const eff = pool.map((x) => x.score);
  const taken = pool.map(() => false);
  const out = [];
  for (let k = 0; k < Math.min(n, pool.length); k++) {
    let bi = -1;
    for (let i = 0; i < pool.length; i++) {
      if (taken[i] || (k === 0 && notFirst?.has(pool[i].recipe.id))) continue;
      if (bi < 0 || eff[i] > eff[bi]) bi = i;
    }
    if (bi < 0) bi = pool.findIndex((_, i) => !taken[i]); // każde danie było już pierwsze
    taken[bi] = true;
    out.push({ ...pool[bi], score: eff[bi] });
    for (let i = 0; i < pool.length; i++) {
      if (!taken[i]) eff[i] = Math.min(eff[i], pool[i].score - weight * similarity(pool[i].recipe, pool[bi].recipe));
    }
  }
  const rest = pool.map((x, i) => i).filter((i) => !taken[i]).sort((a, b) => eff[b] - eff[a]);
  for (const i of rest) out.push({ ...pool[i], score: eff[i] });
  return out;
}

/**
 * Wagi oceny dania (rankDay): punkty za każdą zaoszczędzoną złotówkę, za każdą promocję i za udział oszczędności
 * w cenie; kara za koszt porcji; premia za każdą minutę poniżej 60; losowość (inna kolejność po „Inny pomysł”);
 * kara za każdą złotówkę, którą przy kasie zapłacisz ponad koszt dania (całe opakowania, „przy zakupie 3 szt.”,
 * 1+1 gratis) — resztki zjesz później, ale pieniądze wydajesz dziś.
 */
export const SCORE = { saved: 0.9, promo: 1.2, share: 6, perServing: 0.6, time: 0.04, random: 2.2, leftovers: 0.2 };

/** Ranking jednego dnia bez rotacji; penalty = kary z poprzednich dni (id przepisu -> punkty). */
function rankDay(recipes, ingredients, offers, opts, date, penalty) {
  const S = SCORE;
  const today = offersForDate(offers, date, { stores: opts.stores, withApps: opts.withApps });
  const idx = indexOffers(today, ingredients);
  const rnd = seededRandom(`${date}|${opts.seed || 0}`);
  const out = [];
  for (const r of recipes) {
    if (opts.meal && !r.meal.includes(opts.meal)) continue;
    if (opts.maxTime && r.time > opts.maxTime) continue;
    if (opts.diet && r.diet !== opts.diet) continue;
    const plans = bestPlan(r, ingredients, idx, opts.stores, opts.servings || r.servings);
    const p = plans.best;
    if (opts.onlyPromo && p.promoCount === 0) continue;
    const savedShare = p.saved / Math.max(1, p.total + p.saved);
    const checkout = checkoutCost(p);
    const score = p.saved * S.saved + p.promoCount * S.promo + savedShare * S.share - p.perServing * S.perServing +
      (60 - r.time) * S.time + rnd() * S.random - Math.max(0, checkout - p.total) * S.leftovers;
    out.push({ ...p, plans, checkout, score: score - (penalty?.get(r.id) || 0) });
  }
  return { items: out, idx, offersToday: today };
}

/**
 * Ranking pomysłów na dany dzień.
 * opts: { date, stores, meal: "obiad"|"kolacja"|null, maxTime, diet: null|"wege"|"mieso"|"ryba"|"morze" (dokładnie ta dieta),
 *         servings, withApps, onlyPromo, seed, rotate (domyślnie true) }
 * Z rotacją liczy po kolei dni od poniedziałku: każdy dzień widzi to samo, co pokazały poprzednie dni
 * tygodnia (przy tych samych filtrach), więc wynik jest powtarzalny i nie wymaga pamięci w telefonie.
 */
export function suggest(recipes, ingredientsList, offers, opts) {
  const ingredients = Object.fromEntries(ingredientsList.map((i) => [i.id, i]));
  if (opts.rotate === false || !/^\d{4}-\d{2}-\d{2}$/.test(opts.date || "")) {
    const res = rankDay(recipes, ingredients, offers, opts, opts.date, null);
    res.items.sort((a, b) => b.score - a.score);
    return res;
  }
  const R = ROTATION;
  const penalty = new Map();
  const heroes = new Set(); // „Pomysł na dziś” może się powtórzyć najwcześniej w następnym tygodniu
  for (let d = weekStart(opts.date); ; d = addDays(d, 1)) {
    const res = rankDay(recipes, ingredients, offers, opts, d, penalty);
    res.items = diversify(res.items, R.visible, R.similar, heroes);
    if (d >= opts.date) return res;
    if (res.items.length) heroes.add(res.items[0].recipe.id);
    for (const [id, v] of penalty) penalty.set(id, v * R.decay);
    res.items.slice(0, R.visible).forEach((it, i) => {
      penalty.set(it.recipe.id, (penalty.get(it.recipe.id) || 0) + (i === 0 ? R.hero : R.shown));
    });
  }
}

/**
 * Lista zakupów: ile opakowań (albo sztuk warzyw) kupić i ile to kosztuje przy kasie.
 * pack = wielkość opakowania lub sztuki, null gdy kupuje się na wagę lub nie wiadomo (patrz purchase).
 */
export function shoppingList(plan) {
  return plan.lines
    .filter((l) => !l.optional)
    .map((l) => {
      const o = l.deal?.offer || null;
      const { pack, packs, piece } = purchase(l.qty, l.ing, o);
      const base = basePrice(l.ing);
      let pay = l.cost; // na wagę / nieznane opakowanie: płacisz za to, co zużyjesz
      if (packs) {
        if (!o && pack === l.ing.pack.qty) pay = packs * l.ing.pack.price;
        else if (o && o.price != null && !piece && !/^(kg|l)$/.test(o.price_per || "")) pay = packs * o.price;
        else pay = packs * pack * (o ? Math.min(l.deal.unit, base) : base);
      }
      return { line: l, pack, packs, piece, store: o ? o.store : null, pay };
    });
}

/** Ile zapłacisz przy kasie za całe opakowania (część zostanie na kolejne posiłki). */
export function checkoutCost(plan) {
  return shoppingList(plan).reduce((sum, s) => sum + s.pay, 0);
}

// ------------------------------------------------------------------ kalorie i białko
const NUM_WORDS = { "pół": 0.5, "½": 0.5, dwie: 2, dwa: 2, trzy: 3, cztery: 4 };
const num = (s) => parseFloat(s.replace(",", "."));
const pantryRx = new Map();

/**
 * Ile gramów rzeczy z szafki (p z pantry_nutrition) podają kroki przepisu: „2 łyżki oliwy”, „łyżkę oleju”,
 * „1–2 łyżeczki miodu” (średnio), „60 g mąki”, „szczypta cukru” (1 g). null = kroki nie podają ilości.
 */
export function pantryGrams(steps, p) {
  let rx = pantryRx.get(p.gen);
  if (!rx) {
    rx = new RegExp(String.raw`(?<![\p{L}\d])(?:(\d+(?:[.,]\d+)?)(?:\s*[–-]\s*(\d+(?:[.,]\d+)?))?|(pół|½|jedn\p{L}*|dwie|dwa|trzy|cztery))?\s*` +
      String.raw`(łyżecz\p{L}*|łyż\p{L}*|g|ml|szczypt\p{L}*)\s+${p.gen}(?![\p{L}])`, "giu");
    pantryRx.set(p.gen, rx);
  }
  let g = null;
  for (const m of steps.matchAll(rx)) {
    const n = m[1] ? (num(m[1]) + num(m[2] || m[1])) / 2 : NUM_WORDS[m[3]?.toLowerCase()] ?? 1;
    const u = m[4].toLowerCase();
    if (u === "g" || u === "ml") {
      if (!m[1]) continue;
      g += n;
    } else if (u.startsWith("łyżecz")) g += n * p.tsp;
    else if (u.startsWith("łyż")) g += n * p.spoon;
    else g += n; // szczypta
  }
  return g;
}

const nutMemo = new WeakMap();

/**
 * Kalorie i białko na porcję (w przybliżeniu): składniki z kcal i protein z ingredients.json (na 100 g / 100 ml albo
 * na sztukę) bez opcjonalnych, plus tłuszcz, mąka, cukier, miód, bułka tarta i ketchup z szafki (pantry_nutrition):
 * tyle, ile podają kroki, a bez ilości typowo na porcję (usual). { kcal, protein } albo null, gdy brak danych.
 */
export function nutrition(r, ingredients, pantry = {}) {
  if (nutMemo.has(r)) return nutMemo.get(r);
  let kcal = 0, protein = 0, out = null;
  if (r.ingredients.every((x) => x.optional || ingredients[x.id]?.kcal != null)) {
    for (const x of r.ingredients) {
      if (x.optional) continue;
      const i = ingredients[x.id];
      const f = i.unit === "szt" ? x.qty : x.qty / 100;
      kcal += i.kcal * f;
      protein += (i.protein || 0) * f;
    }
    const steps = r.steps.join(" ");
    for (const w of r.pantry || []) {
      const key = Object.keys(pantry).find((k) => w === k || w.startsWith(`${k} `));
      if (!key) continue;
      const p = pantry[key];
      const g = pantryGrams(steps, p) ?? p.usual * r.servings;
      kcal += (p.kcal * g) / 100;
      protein += (p.protein * g) / 100;
    }
    out = { kcal: kcal / r.servings, protein: protein / r.servings };
  }
  nutMemo.set(r, out);
  return out;
}

/**
 * „Dużo białka” (filtr w Przepisach): co najmniej 25 g białka na porcję i co najmniej 22% kalorii z białka —
 * kurczak z ryżem albo twarożek tak, carbonara i bolognese (dużo białka, ale jeszcze więcej kalorii) nie.
 */
export const HIGH_PROTEIN = { grams: 25, share: 0.22 };
export const highProtein = (n) => Boolean(n && n.protein >= HIGH_PROTEIN.grams && (4 * n.protein) / n.kcal >= HIGH_PROTEIN.share);

export function fmtPLN(v) {
  return (Math.round(v * 100) / 100).toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " zł";
}

/** "300 g", "1,5 l", "2 szt." */
export function fmtQty(qty, unit) {
  const r = (x) => (Math.round(x * 10) / 10).toLocaleString("pl-PL");
  if (unit === "g") return qty >= 1000 ? `${r(qty / 1000)} kg` : `${Math.round(qty)} g`;
  if (unit === "ml") return qty >= 1000 ? `${r(qty / 1000)} l` : `${Math.round(qty)} ml`;
  return `${r(qty)} szt.`;
}

/** Cena jednostkowa do wyświetlenia: zł/kg, zł/l albo zł/szt. */
export function fmtUnitPrice(unitPrice, unit) {
  if (unit === "g") return `${fmtPLN(unitPrice * 1000)}/kg`;
  if (unit === "ml") return `${fmtPLN(unitPrice * 1000)}/l`;
  return `${fmtPLN(unitPrice)}/szt.`;
}

export function isoDate(d) {
  const z = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
