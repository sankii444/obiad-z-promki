// Dania z trendów (recipe.trend): jak często trafiają do planów i ile kosztują dziś.
//
// 1) Plany hurtem (różne diety, sprzęt, posiłki, 1–7 dni) z dzisiejszymi ofertami: udział dań z trendów,
//    puste posiłki (ma być 0) i zgodność posiłków z listą zakupów (ma być 0 rozbieżności).
// 2) Każde danie z trendów: koszt porcji dziś (wszystkie sklepy) i miejsce wśród dań tego samego posiłku.
//
// Użycie: node tools/trendy_statystyki.mjs [liczba planów, domyślnie 700] [--ids id1,id2]  (--ids = tylko te w części 2)
import { readFileSync } from "node:fs";

const ROOT = new URL("../app/", import.meta.url);
const P = await import(new URL("planner.js", ROOT));
const E = await import(new URL("engine.js", ROOT));
const load = (f) => JSON.parse(readFileSync(new URL(`data/${f}`, ROOT), "utf8"));
const ingList = load("ingredients.json").items;
const ing = Object.fromEntries(ingList.map((i) => [i.id, i]));
const recipes = load("recipes.json").recipes;
const allOffers = load("offers.json").offers;
const args = process.argv.slice(2);
const N = Number(args.find((a) => /^\d+$/.test(a)) || 700);
const onlyIds = (args[args.indexOf("--ids") + 1] || "").split(",").filter((x) => args.includes("--ids") && x);
const d = new Date();
const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const STORES = ["biedronka", "lidl", "aldi", "netto", "dino", "kaufland", "stokrotka", "auchan", "zabka"];
const EQ = [["kuchenka"], ["kuchenka", "piekarnik"], ["kuchenka", "piekarnik", "mikrofalowka"], ["mikrofalowka"], ["airfryer"],
  ["kuchenka", "airfryer"], ["kuchenka", "piekarnik", "mikrofalowka", "airfryer"]];
const MEALSETS = [["sniadanie", "obiad", "kolacja"], ["obiad"], ["obiad", "kolacja"], ["kolacja"], ["sniadanie"]];
const DIETS = ["", "wege", "mieso", "morze"];
const trends = recipes.filter((r) => r.trend);

// 1) plany
const picked = new Map(trends.map((r) => [r.id, 0]));
let slots = 0, trendSlots = 0, empty = 0, mismatch = 0, withTrend = 0, ms = 0;
for (let i = 0; i < N; i++) {
  const opts = {
    start: today, today, days: 1 + (i % 7), equipment: EQ[Math.floor(i / 7) % EQ.length],
    meals: MEALSETS[Math.floor(i / 49) % MEALSETS.length], diet: DIETS[Math.floor(i / 245) % DIETS.length],
    maxTime: 60, servings: 2, seed: i + 1, stores: STORES, withApps: true,
  };
  const t0 = performance.now();
  const p = P.planMeals(recipes, ingList, allOffers, opts);
  ms += performance.now() - t0;
  let any = false;
  for (const s of p.slots) {
    if (!s.recipe) { empty++; continue; }
    slots++;
    if (s.recipe.trend) { trendSlots++; any = true; picked.set(s.recipe.id, picked.get(s.recipe.id) + 1); }
  }
  if (any) withTrend++;
  if (Math.abs(p.slots.reduce((t, s) => t + (s.till || 0), 0) - p.totals.till) > 1e-6) mismatch++;
}
console.log(`Dzień ${today}: ${N} planów, ${(ms / N).toFixed(1)} ms/plan; posiłków ${slots}, pustych ${empty} (ma być 0), ` +
  `posiłki≠lista ${mismatch} (ma być 0)`);
console.log(`Dania z trendów: ${trends.length} z ${recipes.length} (${(100 * trends.length / recipes.length).toFixed(1)}% bazy), ` +
  `w planach ${trendSlots} posiłków (${(100 * trendSlots / Math.max(slots, 1)).toFixed(1)}%), plany z co najmniej jednym: ${withTrend}`);

// 2) ceny dziś
const offers = E.offersForDate(allOffers, today, { stores: STORES, withApps: true });
const idx = E.indexOffers(offers, ing);
const cost = new Map(recipes.map((r) => [r.id, E.bestPlan(r, ing, idx, STORES, 2).best]));
console.log("\nzł/porcja  posiłek    miejsce  w planach  danie (promocje)");
for (const r of trends.filter((x) => !onlyIds.length || onlyIds.includes(x.id))) {
  const b = cost.get(r.id);
  const meal = r.meal.includes("obiad") ? "obiad" : r.meal[0];
  const same = recipes.filter((x) => x.meal.includes(meal)).map((x) => cost.get(x.id).perServing).sort((a, c) => a - c);
  const rank = same.findIndex((c) => c >= b.perServing) + 1;
  const promos = b.lines.filter((l) => l.deal).map((l) => `${l.ing.id}@${l.deal.offer.store}`);
  const bad = Number.isFinite(b.perServing) ? "" : "  BŁĄD: koszt nie jest liczbą!";
  console.log(`${b.perServing.toFixed(2).padStart(9)}  ${meal.padEnd(9)} ${String(rank).padStart(3)}/${String(same.length).padEnd(4)} ` +
    `${String(picked.get(r.id)).padStart(6)}     ${r.id}${promos.length ? ` (${promos.join(", ")})` : ""}${bad}`);
}
