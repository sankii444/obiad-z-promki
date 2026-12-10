// Silnik "Obiad z Promki": dobiera przepisy do promocji z danego dnia.
// Czyste funkcje bez DOM — testy: node --test tests/engine.test.mjs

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
      (withApps || !requiresApp(o)) &&
      (o.unit_price != null || o.factor != null),
  );
}

/** Indeks: składnik -> sklep -> najlepsza oferta (najniższa cena jednostkowa). */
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
    const cur = byStore.get(o.store);
    if (!cur || unit < cur.unit) byStore.set(o.store, { offer: o, unit });
  }
  return idx;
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
    let deal = null;
    const byStore = idx.get(item.id);
    if (byStore) {
      if (store === "mix") {
        for (const d of byStore.values()) if (!deal || d.unit < deal.unit) deal = d;
      } else {
        deal = byStore.get(store) || null;
      }
    }
    const unit = deal ? Math.min(deal.unit, base) : base;
    const cost = qty * unit;
    const regular = deal ? regularUnit(deal, base) : base;
    const line = { item, ing, qty, cost, baseCost: qty * regular, deal, optional: !!item.optional };
    lines.push(line);
    if (item.optional) continue;
    total += cost;
    baseTotal += qty * regular;
    if (deal) {
      promoCount++;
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

/**
 * Ranking pomysłów na dany dzień.
 * opts: { date, stores, meal: "obiad"|"kolacja"|null, maxTime, diet: null|"wege"|"mieso"|"ryba",
 *         servings, withApps, onlyPromo, seed }
 */
export function suggest(recipes, ingredientsList, offers, opts) {
  const ingredients = Object.fromEntries(ingredientsList.map((i) => [i.id, i]));
  const today = offersForDate(offers, opts.date, { stores: opts.stores, withApps: opts.withApps });
  const idx = indexOffers(today, ingredients);
  const rnd = seededRandom(`${opts.date}|${opts.seed || 0}`);
  const out = [];
  for (const r of recipes) {
    if (opts.meal && !r.meal.includes(opts.meal)) continue;
    if (opts.maxTime && r.time > opts.maxTime) continue;
    if (opts.diet && r.diet !== opts.diet) continue;
    const plans = bestPlan(r, ingredients, idx, opts.stores, opts.servings || r.servings);
    const p = plans.best;
    if (opts.onlyPromo && p.promoCount === 0) continue;
    const savedShare = p.saved / Math.max(1, p.total + p.saved);
    const score =
      p.saved * 0.9 + p.promoCount * 1.2 + savedShare * 6 - p.perServing * 0.6 + (60 - r.time) / 25 + rnd() * 2.2;
    out.push({ ...p, plans, score });
  }
  out.sort((a, b) => b.score - a.score);
  return { items: out, idx, offersToday: today };
}

/**
 * Lista zakupów: ile opakowań kupić i ile to kosztuje przy kasie.
 * pack = wielkość opakowania (z gazetki albo bazowa), null gdy kupuje się na wagę lub nie wiadomo.
 */
export function shoppingList(plan) {
  return plan.lines
    .filter((l) => !l.optional)
    .map((l) => {
      const o = l.deal?.offer;
      const byWeight = !!(o && /^(kg|l)$/.test(o.price_per || ""));
      const pack = byWeight ? null : o ? o.pack_qty || null : l.ing.pack.qty;
      let packs = pack ? Math.max(1, Math.ceil(l.qty / pack - 0.05)) : null;
      if (packs && o?.min_qty > 1) packs = Math.max(packs, o.min_qty); // "przy zakupie 3 szt."
      let pay = l.cost; // na wagę / nieznane opakowanie: płacisz za to, co zużyjesz
      if (packs) pay = o ? (o.price != null ? packs * o.price : l.cost) : packs * l.ing.pack.price;
      return { line: l, pack, packs, store: o ? o.store : null, pay };
    });
}

/** Ile zapłacisz przy kasie za całe opakowania (część zostanie na kolejne posiłki). */
export function checkoutCost(plan) {
  return shoppingList(plan).reduce((sum, s) => sum + s.pay, 0);
}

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
