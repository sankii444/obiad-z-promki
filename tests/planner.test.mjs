import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as E from "../app/engine.js";
import {
  API, PLAN, planMeals, planSlots, canCook, dietOk, fits, equipmentText, equipmentNotes, dishKind, keepDays, MEALS, noEat, noEatIn, eats,
  homeQty,
} from "../app/planner.js";

const load = (f) => JSON.parse(readFileSync(new URL(`../app/data/${f}`, import.meta.url)));
const ingData = load("ingredients.json");
const ingList = ingData.items;
const recipesData = load("recipes.json");
const recipes = recipesData.recipes;
const offers = load("offers.json").offers;

const offer = (o) => ({
  id: o.id || Math.random().toString(36).slice(2), store: "lidl", name: "x", price: 1, regular_price: null,
  factor: null, min_qty: 1, requires: null, valid_from: "2026-12-14", valid_to: "2026-12-27", unit_price: null, ...o,
});
const rec = (id, items, o = {}) => ({
  id, name: o.name || id, meal: o.meal || ["obiad", "kolacja"], diet: o.diet || "wege", time: o.time || 20, servings: 2,
  level: "łatwe", equipment: o.equipment || [["kuchenka"]], ingredients: items.map(([i, qty]) => ({ id: i, qty })), steps: ["x"],
  pantry: o.pantry || [],
});
const base = { start: "2026-12-15", today: "2026-12-15", servings: 2, maxTime: 60, seed: 1, stores: ["lidl", "biedronka"] };

test("wersja API taka sama w engine.js, planner.js, platform.js, app.js, index.html i styles.css; wersje danych jak w app.js", () => {
  assert.equal(API, 14);
  assert.equal(E.API, 14);
  assert.equal(recipesData.version, 4);
  assert.equal(ingData.version, 3);
  const file = (f) => readFileSync(new URL(`../app/${f}`, import.meta.url), "utf8");
  const app = file("app.js");
  assert.equal(Number(app.match(/const API = (\d+);/)[1]), API, "app.js");
  assert.equal(Number(file("index.html").match(/<body data-v="(\d+)">/)[1]), API, "index.html");
  assert.equal(Number(file("styles.css").match(/--api: (\d+);/)[1]), API, "styles.css");
  assert.equal(Number(app.match(/const RECIPES_VERSION = (\d+);/)[1]), recipesData.version, "app.js czyta tę wersję przepisów");
  assert.equal(Number(app.match(/const INGREDIENTS_VERSION = (\d+);/)[1]), ingData.version, "app.js czyta tę wersję składników");
  assert.equal(file("sw.js").match(/const VERSION = "ozp-v(\d+)";/)[1], String(API), "sw.js: nowa pamięć podręczna z nową wersją");
  for (const f of ["platform.js", "../mobile/src/platform.js"]) assert.equal(Number(file(f).match(/export const API = (\d+);/)[1]), API, f);
  // strona i aplikacja ze sklepu mają te same funkcje, a app.js nie używa innych
  const names = (f) => [...file(f).matchAll(/^export (?:const|async function|function) (\w+)/gm)].map((m) => m[1]).sort();
  assert.deepEqual(names("../mobile/src/platform.js"), names("platform.js"));
  for (const [, n] of app.matchAll(/\bOS\.(\w+)/g)) assert.ok(names("platform.js").includes(n), `app.js: OS.${n}`);
  // pliki importowane przez app.js są w pamięci podręcznej strony (praca bez internetu)
  for (const [, f] of app.matchAll(/^import .* from "\.\/(\w+\.js)";/gm)) assert.ok(file("sw.js").includes(`"${f}"`), `sw.js: ${f}`);
});

test("„Nie jem”: grupy składników w danych", () => {
  const defs = ingData.contains;
  for (const g of ["grzyby", "ryby", "owoce_morza", "wieprzowina", "nabial", "jajka", "gluten", "orzechy", "soja"]) {
    assert.ok(defs[g]?.name && defs[g]?.gen, g);
  }
  for (const i of ingList) for (const g of i.contains || []) assert.ok(defs[g], `${i.id}: nieznana grupa ${g}`);
  const has = (id, g) => Boolean(ingList.find((i) => i.id === id).contains?.includes(g));
  for (const i of ingList.filter((x) => x.sea)) assert.ok(has(i.id, "owoce_morza"), `${i.id}: owoce morza`);
  for (const i of ingList.filter((x) => x.cat === "ryby" && !x.sea)) assert.ok(has(i.id, "ryby"), `${i.id}: ryby`);
  for (const [id, g] of [["pieczarki", "grzyby"], ["tunczyk", "ryby"], ["makrela_puszka", "ryby"], ["boczek", "wieprzowina"],
    ["kielbasa", "wieprzowina"], ["maslo", "nabial"], ["ser_zolty", "nabial"], ["pesto", "nabial"], ["majonez", "jajka"],
    ["chleb", "gluten"], ["makaron", "gluten"], ["platki_owsiane", "gluten"], ["sos_sojowy", "gluten"], ["maslo_orzechowe", "orzechy"]]) {
    assert.ok(has(id, g), `${id} → ${g}`);
  }
  for (const [id, g] of [["tofu", "nabial"], ["ryz", "gluten"], ["kasza_gryczana", "gluten"], ["kasza_jaglana", "gluten"],
    ["filet_drobiowy", "wieprzowina"], ["watrobka", "wieprzowina"]]) {
    assert.ok(!has(id, g), `${id} nie należy do ${g}`);
  }
});

test("„Nie jem”: składniki, rzeczy z szafki i opcjonalne", () => {
  const ex = noEat(ingList, ingData.contains, ["gluten", "nabial"], ["cebula"]);
  assert.ok(ex.ids.has("makaron") && ex.ids.has("mleko") && ex.ids.has("cebula") && !ex.ids.has("ryz"));
  assert.deepEqual([...ex.pantry].sort(), ["bulka tarta", "maka", "maslo"]);
  assert.ok(eats(rec("a", [["ryz", 100]]), ex));
  assert.ok(!eats(rec("b", [["ryz", 100], ["makaron", 100]]), ex));
  assert.ok(!eats(rec("c", [["ryz", 100]], { pantry: ["sól", "Mąka"] }), ex), "mąka z szafki to gluten");
  assert.ok(!eats(rec("d", [["ryz", 100]], { pantry: ["mąka pszenna"] }), ex), "„mąka …” też");
  assert.ok(eats(rec("e", [["ryz", 100]], { pantry: ["sól", "musztarda"] }), ex));
  const opt = { ...rec("f", []), ingredients: [{ id: "ryz", qty: 100 }, { id: "ser_zolty", qty: 30, optional: true }] };
  assert.ok(eats(opt, ex), "opcjonalny składnik z „Nie jem” można pominąć");
  assert.deepEqual(noEatIn(rec("g", [["makaron", 1], ["cebula", 1], ["makaron", 2]], { pantry: ["masło", "sól"] }), ex),
    { ings: ["makaron", "cebula"], pantry: ["masło"] });
  assert.ok(fits(rec("h", [["ryz", 100]]), { exclude: ex }) && !fits(rec("i", [["mleko", 100]]), { exclude: ex }));
  assert.ok(fits(rec("i", [["mleko", 100]]), {}) && eats(rec("i", [["mleko", 100]]), null), "bez „Nie jem” bez ograniczeń");
  assert.equal(noEat(ingList, ingData.contains, ["nieznana"], []).ids.size, 0, "nieznana grupa nic nie wyklucza");
});

test("„Nie jem” w planie: bez wykluczonych składników, zapisane dania z nimi wybrane od nowa", () => {
  const equipment = ["kuchenka", "piekarnik", "mikrofalowka"];
  const ex = noEat(ingList, ingData.contains, ["grzyby", "wieprzowina", "jajka"], ["cebula"]);
  const plan = planMeals(recipes, ingList, offers, { ...base, days: 7, meals: MEALS, equipment, exclude: ex });
  assert.equal(plan.slots.length, 21);
  for (const s of plan.slots) assert.ok(s.recipe && eats(s.recipe, ex), `${s.key}: ${s.recipe?.id}`);
  assert.ok(plan.shopping.every((l) => !ex.ids.has(l.ing.id)), "lista zakupów bez wykluczonych składników");
  // zapisany plan, potem „Nie jem: gluten”: dania z glutenem wymienione, reszta zostaje
  const free = planMeals(recipes, ingList, offers, { ...base, days: 3, meals: MEALS, equipment });
  const fixed = Object.fromEntries(free.slots.map((s) => [s.key, s.recipe.id]));
  const gf = noEat(ingList, ingData.contains, ["gluten"], []);
  const again = planMeals(recipes, ingList, offers, { ...base, days: 3, meals: MEALS, equipment, exclude: gf, fixed });
  let swapped = 0;
  for (const s of again.slots) {
    assert.ok(s.recipe && eats(s.recipe, gf), `${s.key}: ${s.recipe?.id}`);
    if (eats(recipes.find((r) => r.id === fixed[s.key]), gf)) assert.equal(s.recipe.id, fixed[s.key], `${s.key}: pasujące danie zostaje`);
    else swapped++;
  }
  assert.ok(swapped > 0, "któreś zapisane danie miało gluten");
  // bez glutenu i nabiału są śniadania na cały tydzień
  const gfdf = noEat(ingList, ingData.contains, ["gluten", "nabial"], []);
  const gfdfWeek = planMeals(recipes, ingList, offers, { ...base, days: 7, meals: MEALS, equipment, exclude: gfdf });
  assert.ok(gfdfWeek.slots.every((s) => s.recipe && eats(s.recipe, gfdf)), "bez glutenu i nabiału plan bez dziur");
  const ids = (p) => p.slots.map((s) => s.recipe.id);
  assert.equal(new Set(ids(gfdfWeek)).size, ids(gfdfWeek).length, "bez glutenu i nabiału tydzień bez powtórek");
  // bez glutenu, nabiału i jajek śniadań jest mniej niż dni: tydzień ma śniadania, ale się powtarzają
  const strict = noEat(ingList, ingData.contains, ["gluten", "nabial", "jajka"], []);
  const fewBreakfasts = recipes.filter((r) => fits(r, { meals: ["sniadanie"], equipment, maxTime: 60, exclude: strict })).length;
  assert.ok(fewBreakfasts >= 1 && fewBreakfasts < 7, `scenariusz potrzebuje 1–6 śniadań (jest ${fewBreakfasts}) — zmień wykluczenia w teście`);
  const week = planMeals(recipes, ingList, offers, { ...base, days: 7, meals: MEALS, equipment, exclude: strict });
  assert.ok(week.slots.every((s) => s.recipe && eats(s.recipe, strict)));
  assert.ok(new Set(ids(week)).size < ids(week).length, "przy kilku śniadaniach śniadania się powtarzają");
  // „Nie jem” wyczyszczone: zapisane powtórki wybrane od nowa, bo teraz jest z czego wybierać; reszta dań zostaje
  const saved = Object.fromEntries(week.slots.map((s) => [s.key, s.recipe.id]));
  const back = planMeals(recipes, ingList, offers, { ...base, days: 7, meals: MEALS, equipment, fixed: saved });
  assert.equal(new Set(ids(back)).size, ids(back).length, "bez powtórek po wyczyszczeniu „Nie jem”");
  const firsts = new Set();
  for (const s of week.slots) {
    if (firsts.has(s.recipe.id)) continue;
    firsts.add(s.recipe.id);
    assert.equal(back.slots.find((x) => x.key === s.key).recipe.id, s.recipe.id, `${s.key}: pierwsze wystąpienie zostaje`);
  }
  // śniadań wcale nie ma (wykluczone też wszystko, z czego są te kilka): puste śniadania, obiady i kolacje są
  const left = recipes.filter((r) => fits(r, { meals: ["sniadanie"], equipment, maxTime: 60, exclude: strict }));
  const none = noEat(ingList, ingData.contains, ["gluten", "nabial", "jajka"], left.flatMap((r) => r.ingredients.map((x) => x.id)));
  const empty = planMeals(recipes, ingList, offers, { ...base, days: 3, meals: MEALS, equipment, exclude: none });
  assert.ok(empty.slots.every((s) => (s.meal === "sniadanie" ? !s.recipe : s.recipe && eats(s.recipe, none))));
});

test("ulubione: premia w planie, ulubione dania trafiają do planu częściej", () => {
  assert.ok(PLAN.favorite > 0);
  const equipment = ["kuchenka", "piekarnik", "mikrofalowka"];
  const pool = recipes.filter((r) => fits(r, { meals: MEALS, equipment, maxTime: 60 }));
  const favorites = pool.filter((_, i) => i % 18 === 0).map((r) => r.id);
  const count = (p) => p.slots.filter((s) => favorites.includes(s.recipe?.id)).length;
  let without = 0, withFav = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const o = { ...base, seed, days: 3, meals: MEALS, equipment };
    without += count(planMeals(recipes, ingList, offers, o));
    const p = planMeals(recipes, ingList, offers, { ...o, favorites });
    withFav += count(p);
    const ids = p.slots.map((s) => s.recipe.id);
    assert.equal(new Set(ids).size, ids.length, "bez powtórek także z ulubionymi");
  }
  assert.ok(withFav >= without * 1.5 && withFav > without + 3, `ulubione w 8 planach: ${without} → ${withFav}`);
});

test("dania z trendów (TikTok, Instagram): źródło, rok i opis; plan może je wybrać", () => {
  const trends = recipes.filter((r) => r.trend);
  assert.ok(trends.length >= 18, `trendów: ${trends.length}`);
  for (const r of trends) {
    assert.ok(["TikTok", "Instagram", "TikTok i Instagram"].includes(r.trend.src), r.id);
    assert.ok(Number.isInteger(r.trend.year) && r.trend.what.length >= 40 && r.trend.what.endsWith("."), r.id);
  }
  // z pełnym sprzętem dania z trendów pasują do planu jak każde inne (bez dodatkowej premii w rankingu)
  const plan = planMeals(recipes, ingList, offers, { ...base, days: 7, meals: MEALS, equipment: ["kuchenka", "piekarnik", "mikrofalowka", "airfryer"] });
  assert.equal(plan.slots.length, 21);
  assert.ok(plan.slots.every((s) => s.recipe), "każdy posiłek ma danie");
});

test("sprzęt, dieta i filtry", () => {
  const r = rec("r", [["makaron", 100]], { equipment: [["kuchenka"], ["piekarnik", "airfryer"]], diet: "ryba" });
  assert.ok(canCook(r, ["kuchenka", "airfryer"]));
  assert.ok(!canCook(r, ["kuchenka"]));
  assert.ok(!canCook(r, ["piekarnik"]));
  assert.ok(canCook(rec("z", [], { equipment: [] }), []), "bez gotowania = bez sprzętu");
  assert.ok(canCook({ ...r, equipment: undefined }, ["kuchenka"]), "brak pola = kuchenka");
  assert.ok(dietOk(r, "") && dietOk(r, "mieso") && !dietOk(r, "wege"), "ryba liczy się jako mięsne");
  const m = rec("m", [["krewetki", 200]], { diet: "morze" });
  assert.ok(dietOk(m, "morze") && dietOk(m, "mieso") && dietOk(m, "") && !dietOk(m, "wege"), "owoce morza są też mięsne");
  assert.ok(!dietOk(r, "morze") && !dietOk(rec("w", []), "morze"), "„Owoce morza” to tylko dania z owocami morza");
  assert.ok(fits(r, { meals: ["kolacja"], diet: "mieso", equipment: ["kuchenka", "piekarnik"], maxTime: 20 }));
  assert.ok(!fits(r, { meals: ["sniadanie"] }));
  assert.ok(!fits(r, { maxTime: 15 }));
  assert.equal(equipmentText(r), "kuchenka + piekarnik lub airfryer");
  assert.equal(equipmentText(rec("z", [], { equipment: [] })), "bez gotowania");
});

test("notki o sprzęcie: zamiennik, gdy nie masz sprzętu z kroków", () => {
  const r = { equipment: [["kuchenka"], ["piekarnik", "airfryer", "mikrofalowka"]], alt: { airfryer: "AF 180°C", mikrofalowka: "MW 800 W" } };
  assert.deepEqual(equipmentNotes(r, ["kuchenka", "airfryer"]), [{ device: "airfryer", instead: "piekarnik", text: "AF 180°C", needed: true }]);
  const both = equipmentNotes(r, ["kuchenka", "piekarnik", "mikrofalowka"]);
  assert.deepEqual(both.map((n) => [n.device, n.needed]), [["mikrofalowka", false]]);
  assert.deepEqual(equipmentNotes({ equipment: [] }, ["kuchenka"]), []);
});

test("posiłki planu po kolei: dni, potem śniadanie, obiad, kolacja", () => {
  const s = planSlots("2026-12-30", 3, ["kolacja", "sniadanie"]);
  assert.deepEqual(s.map((x) => x.key), [
    "2026-12-30|sniadanie", "2026-12-30|kolacja", "2026-12-31|sniadanie", "2026-12-31|kolacja", "2027-01-01|sniadanie", "2027-01-01|kolacja",
  ]);
});

test("plan na prawdziwych danych: filtry, bez powtórek, sumy i szybkość", () => {
  const t0 = performance.now();
  const plan = planMeals(recipes, ingList, offers, { ...base, stores: null, days: 7, meals: MEALS, equipment: ["kuchenka", "piekarnik", "mikrofalowka"] });
  const ms = performance.now() - t0;
  assert.ok(ms < 3000, `tydzień liczony ${ms.toFixed(0)} ms`);
  assert.equal(plan.slots.length, 21);
  assert.equal(plan.days.length, 7);
  assert.ok(plan.slots.every((s) => s.recipe && s.recipe.meal.includes(s.meal)));
  const ids = plan.slots.map((s) => s.recipe.id);
  assert.equal(new Set(ids).size, ids.length, "bez powtórek w tygodniu");
  // tego samego dnia nie ma dwóch dań z tą samą bazą (poza pieczywem) ani z tym samym białkiem
  for (const d of plan.days) {
    const kinds = d.slots.map((s) => dishKind(s.recipe));
    for (let i = 0; i < kinds.length; i++) {
      for (let j = i + 1; j < kinds.length; j++) {
        assert.ok(!(kinds[i].protein && kinds[i].protein === kinds[j].protein), `${d.date}: to samo białko ${kinds[i].protein}`);
        assert.ok(!(kinds[i].base && kinds[i].base !== "pieczywo" && kinds[i].base === kinds[j].base), `${d.date}: ta sama baza ${kinds[i].base}`);
      }
    }
  }
  const t = plan.totals;
  assert.equal(t.meals, 21);
  assert.ok(Math.abs(t.till - plan.shopping.reduce((x, l) => x + l.pay, 0)) < 1e-6);
  assert.ok(Math.abs(t.till - plan.trips.reduce((x, tr) => x + tr.pay, 0)) < 1e-6);
  assert.ok(t.till >= t.cost - 1e-6, "przy kasie co najmniej tyle, ile zjesz");
  assert.ok(t.perServing > 0.5 && t.perServing < 15, `porcja ${t.perServing}`);
  assert.ok(plan.trips.length >= 1 && plan.trips[0].date === "2026-12-15");
  assert.ok(plan.shopping.every((l) => l.trip >= "2026-12-15" && l.trip <= plan.end));
});

test("dieta, sprzęt i czas na prawdziwych przepisach", () => {
  const wege = planMeals(recipes, ingList, offers, { ...base, days: 3, meals: MEALS, diet: "wege", equipment: ["kuchenka"] });
  assert.ok(wege.slots.every((s) => s.recipe.diet === "wege"));
  const mieso = planMeals(recipes, ingList, offers, { ...base, days: 3, meals: ["obiad", "kolacja"], diet: "mieso", equipment: ["kuchenka"] });
  assert.ok(mieso.slots.every((s) => s.recipe.diet !== "wege"));
  const mw = planMeals(recipes, ingList, offers, { ...base, days: 3, meals: MEALS, equipment: ["mikrofalowka"] });
  assert.ok(mw.slots.every((s) => s.recipe && canCook(s.recipe, ["mikrofalowka"])), "tylko mikrofalówka");
  const none = planMeals(recipes, ingList, offers, { ...base, days: 2, meals: MEALS, equipment: [] });
  assert.ok(none.slots.every((s) => s.recipe && s.recipe.equipment.length === 0), "bez sprzętu: tylko bez gotowania");
  const quick = planMeals(recipes, ingList, offers, { ...base, days: 3, meals: MEALS, maxTime: 20, equipment: ["kuchenka"] });
  assert.ok(quick.slots.every((s) => s.recipe.time <= 20));
  // „Owoce morza”: obiady i kolacje z owocami morza, bez powtórek przez tydzień; śniadania jak przy „Wszystko”
  const morze = planMeals(recipes, ingList, offers, { ...base, days: 7, meals: MEALS, diet: "morze", equipment: ["kuchenka", "piekarnik"] });
  const main = morze.slots.filter((s) => s.meal !== "sniadanie");
  assert.ok(main.every((s) => s.recipe?.diet === "morze"), "obiady i kolacje z owocami morza");
  assert.equal(new Set(main.map((s) => s.recipe.id)).size, main.length, "14 różnych dań z owocami morza");
  const br = morze.slots.filter((s) => s.meal === "sniadanie");
  assert.ok(br.every((s) => s.recipe) && br.some((s) => s.recipe.diet !== "morze"), "śniadania bez zmian");
});

test("„Owoce morza” przy małym wyborze: zwykłe danie zamiast pustego miejsca, „Inny” nie przestawia reszty", () => {
  const mw = { equipment: [["mikrofalowka"]] };
  const rs = [
    rec("s1", [["krewetki", 200]], { diet: "morze", ...mw }),
    rec("r1", [["makaron", 100]], mw), rec("r2", [["ryz", 100]], mw), rec("r3", [["kuskus", 100]], mw), rec("r4", [["makaron", 120]], mw),
  ];
  const o = { ...base, days: 3, meals: ["obiad"], diet: "morze", equipment: ["mikrofalowka"] };
  const ids = (p) => p.slots.map((s) => s.recipe?.id);
  const plan = planMeals(rs, ingList, [], o);
  assert.ok(ids(plan).every(Boolean), "bez pustych miejsc");
  assert.equal(ids(plan).filter((x) => x === "s1").length, 1, "jedyne danie z owocami morza raz");
  const fixed = Object.fromEntries(plan.slots.map((s) => [s.key, s.recipe.id]));
  assert.deepEqual(ids(planMeals(rs, ingList, [], { ...o, fixed })), ids(plan), "zapisany plan zostaje");
  // „Inny” na daniu z owocami morza: zwykłe danie w tym miejscu, inne posiłki bez zmian
  const k = plan.slots.find((s) => s.recipe.id === "s1").key;
  const swapped = planMeals(rs, ingList, [], { ...o, fixed: { ...fixed, [k]: undefined }, skip: { [k]: ["s1"] } });
  for (const s of swapped.slots) {
    if (s.key === k) assert.ok(s.recipe.id !== "s1" && s.recipe.diet !== "morze", "w tym miejscu zwykłe danie");
    else assert.equal(s.recipe.id, fixed[s.key], `${s.key} bez zmian`);
  }
  // zmiana diety z „Wszystko” na „Owoce morza”: danie z owocami morza wchodzi w jedno miejsce, reszta zostaje
  const regular = { "2026-12-15|obiad": "r1", "2026-12-16|obiad": "r2", "2026-12-17|obiad": "r3" };
  const sw = ids(planMeals(rs, ingList, [], { ...o, fixed: regular }));
  assert.equal(sw.filter((x) => x === "s1").length, 1);
  assert.equal(sw.filter((x, i) => x === Object.values(regular)[i]).length, 2);
});

test("mrożone owoce morza czekają w zamrażarce: pół paczki dziś, druga połowa za kilka dni", () => {
  const ing = Object.fromEntries(ingList.map((i) => [i.id, i]));
  for (const id of ["krewetki", "owoce_morza", "kalmary"]) assert.equal(keepDays(ing[id]), keepDays(ing.groszek), id);
  assert.equal(keepDays(ing.surimi), 3, "paluszki surimi z lodówki");
  assert.equal(keepDays(ing.ryba_biala), 1, "świeża ryba bez zmian");
  const rs = [
    rec("s1", [["owoce_morza", 200]], { diet: "morze" }), rec("s2", [["owoce_morza", 200]], { diet: "morze" }),
    rec("f1", [["makaron", 100]]), rec("f2", [["ryz", 100]]), rec("f3", [["kuskus", 100]]),
  ];
  const fixed = { "2026-12-15|obiad": "s1", "2026-12-19|obiad": "s2" };
  const plan = planMeals(rs, ingList, [], { ...base, days: 5, meals: ["obiad"], fixed });
  assert.equal(plan.trips.length, 1, "jedno wyjście do sklepu");
  const line = plan.shopping.filter((l) => l.ing.id === "owoce_morza");
  assert.equal(line.length, 1);
  assert.equal(line[0].packs, 1, "jedna paczka 400 g na dwa dania");
  assert.equal(plan.slots.find((s) => s.recipe.id === "s2").lines[0].pantry, 200, "druga połowa z zamrażarki");
});

test("„Mam w domu”: plan najpierw zużywa to, co masz, i nie dopisuje tego do listy zakupów", () => {
  const ings = [
    { id: "ryz", name: "Ryż", cat: "zboza", unit: "g", pack: { qty: 1000, price: 7 } },
    { id: "makaron", name: "Makaron", cat: "zboza", unit: "g", pack: { qty: 500, price: 4 } },
    { id: "cebula", name: "Cebula", cat: "warzywa", unit: "g", pack: { qty: 1000, price: 4 } },
  ];
  // makaron w promocji: bez „Mam w domu” wygrywa makaron, z ryżem w domu — ryż
  const deals = [offer({ ingredient: "makaron", price: 2, regular_price: 4, unit_price: 0.004, package: "500 g", pack_qty: 500 })];
  const rs = [rec("ryz-z-cebula", [["ryz", 200], ["cebula", 100]]), rec("makaron-z-cebula", [["makaron", 200], ["cebula", 100]])];
  const o = { ...base, days: 1, meals: ["obiad"] };
  assert.equal(planMeals(rs, ings, deals, o).slots[0].recipe.id, "makaron-z-cebula");
  const p = planMeals(rs, ings, deals, { ...o, home: ["ryz"] });
  const s = p.slots[0];
  assert.equal(s.recipe.id, "ryz-z-cebula");
  const ryz = s.lines.find((l) => l.ing.id === "ryz");
  assert.equal(ryz.home, 200);
  assert.equal(ryz.pantry, 0, "z domu to nie resztki z zakupów planu");
  assert.equal(ryz.cost, 0, "ryż z domu jest już zapłacony");
  assert.ok(Math.abs(s.cost - 0.4) < 1e-9, "koszt dania = sama cebula");
  assert.equal(s.saved, 0, "zapas z domu to nie oszczędność z promocji");
  assert.deepEqual(p.shopping.map((l) => l.ing.id), ["cebula"]);
  assert.deepEqual(p.home.map((x) => [x.ing.id, x.qty, x.have]), [["ryz", 200, 1000]]);
  assert.equal(p.leftovers.length, 1, "reszta ryżu z domu to nie „Zostanie po planie”");
  assert.equal(p.leftovers[0].ing.id, "cebula");
  // nieznany składnik pomijamy
  assert.deepEqual(planMeals(rs, ings, deals, { ...o, home: ["nie-ma-takiego"] }).home, []);
});

test("„Mam w domu”: typowa ilość, potem plan dokupuje; minione posiłki i zepsute zapasy się nie liczą", () => {
  assert.equal(homeQty({ pack: { qty: 10 } }), 10, "bez home: 1 opakowanie");
  assert.equal(homeQty({ pack: { qty: 1000 }, home: 500 }), 500);
  for (const i of ingList) assert.ok(homeQty(i) > 0 && homeQty(i) <= Math.max(i.pack.qty, 4), i.id);
  const ings = [{ id: "jajka", name: "Jajka", cat: "nabial", unit: "szt", pack: { qty: 10, price: 13 } }];
  const rs = ["a", "b", "c"].map((id) => rec(id, [["jajka", 4]]));
  // 3 dania po 4 jajka: 10 z domu, 2 trzeba dokupić (1 opakowanie)
  const p = planMeals(rs, ings, [], { ...base, days: 3, meals: ["obiad"], home: ["jajka"] });
  assert.deepEqual(p.slots.map((s) => s.lines[0].home), [4, 4, 2]);
  assert.equal(p.home[0].qty, 10);
  assert.equal(p.shopping.length, 1);
  assert.equal(p.shopping[0].packs, 1);
  assert.deepEqual(p.shopping[0].uses, ["2026-12-17|obiad"]);
  // plan trwa od wczoraj: wczorajszy obiad już zjedzony (całe opakowanie, bez resztek), z domu bierze dopiero dzisiejszy
  const p2 = planMeals([rec("dziesiec", [["jajka", 10]]), rec("cztery", [["jajka", 4]])], ings, [], {
    ...base, start: "2026-12-14", days: 2, meals: ["obiad"], home: ["jajka"],
    fixed: { "2026-12-14|obiad": "dziesiec", "2026-12-15|obiad": "cztery" },
  });
  assert.ok(p2.slots[0].past);
  assert.equal(p2.slots[0].lines[0].home, 0);
  assert.equal(p2.slots[1].lines[0].home, 4);
  assert.equal(p2.home[0].qty, 4);
  // kurczak z domu poleży 2 dni: na obiad za 3 dni trzeba kupić świeży
  const meat = [{ id: "kurczak", name: "Kurczak", cat: "mieso", unit: "g", pack: { qty: 500, price: 12 } }];
  assert.equal(keepDays(meat[0]), 2);
  const p3 = planMeals([rec("k", [["kurczak", 300]])], meat, [], {
    ...base, days: 4, meals: ["obiad"], home: ["kurczak"], fixed: { "2026-12-18|obiad": "k" },
  });
  const late = p3.slots.find((s) => s.date === "2026-12-18");
  assert.equal(late.lines[0].home, 0, "kurczak z domu zepsułby się do czwartku");
});

test("resztki z jednego posiłku idą do następnego, a lista zakupów ma jedno opakowanie", () => {
  const ings = [{ id: "a", name: "A", cat: "zboza", unit: "g", pack: { qty: 500, price: 5 } }];
  const rs = [rec("r1", [["a", 200]]), rec("r2", [["a", 200]])];
  const plan = planMeals(rs, ings, [], { ...base, days: 2, meals: ["obiad"] });
  assert.deepEqual(plan.slots.map((s) => s.recipe.id).sort(), ["r1", "r2"]);
  assert.equal(plan.slots[1].lines[0].pantry, 200);
  assert.equal(plan.shopping.length, 1);
  assert.equal(plan.shopping[0].packs, 1);
  assert.equal(plan.totals.till, 5);
  assert.ok(Math.abs(plan.totals.cost - 4) < 1e-9, "zjesz 400 g z 500 g");
  assert.equal(plan.leftovers.length, 1);
  assert.equal(plan.leftovers[0].qty, 100);
  assert.ok(plan.leftovers[0].keeps, "makaron poczeka");
});

test("świeża ryba na koniec planu: drugie wyjście do sklepu", () => {
  const ings = [
    { id: "a", name: "A", cat: "zboza", unit: "g", pack: { qty: 500, price: 5 } },
    { id: "f", name: "Ryba", cat: "ryby", unit: "g", pack: { qty: 300, price: 12 } },
  ];
  const rs = [rec("r1", [["a", 250]]), rec("r2", [["a", 250]]), rec("r3", [["f", 300]], { diet: "ryba" })];
  const fixed = { "2026-12-15|obiad": "r1", "2026-12-16|obiad": "r2", "2026-12-17|obiad": "r3" };
  const plan = planMeals(rs, ings, [], { ...base, days: 3, meals: ["obiad"], fixed });
  assert.deepEqual(plan.trips.map((t) => t.date), ["2026-12-15", "2026-12-17"]);
  assert.equal(plan.shopping.find((l) => l.ing.id === "f").trip, "2026-12-17");
  assert.equal(keepDays(ings[1]), 1);
});

test("promocja od czwartku: zakup dopiero wtedy, minione posiłki poza sumami", () => {
  const ings = [{ id: "a", name: "A", cat: "zboza", unit: "g", pack: { qty: 500, price: 5 } }];
  const rs = [rec("r1", [["a", 500]]), rec("r2", [["a", 500]]), rec("r3", [["a", 500]])];
  const offs = [offer({ id: "o1", ingredient: "a", price: 2.5, unit_price: 0.005, pack_qty: 500, valid_from: "2026-12-17" })];
  const fixed = { "2026-12-15|obiad": "r1", "2026-12-16|obiad": "r2", "2026-12-17|obiad": "r3" };
  const plan = planMeals(rs, ings, offs, { ...base, days: 3, meals: ["obiad"], fixed, today: "2026-12-16" });
  assert.ok(plan.slots[0].past && !plan.slots[1].past);
  assert.equal(plan.totals.meals, 2);
  const promo = plan.shopping.find((l) => l.deal);
  assert.equal(promo.trip, "2026-12-17");
  assert.equal(promo.pay, 2.5);
  assert.equal(plan.totals.till, 7.5);
});

test("zapisane dania zostają, „Inny” pomija odrzucone i wraca do początku, gdy nie ma innych", () => {
  const ings = [{ id: "a", name: "A", cat: "zboza", unit: "g", pack: { qty: 500, price: 5 } }];
  const rs = ["r1", "r2", "r3"].map((id) => rec(id, [["a", 100]]));
  const p1 = planMeals(rs, ings, [], { ...base, days: 1, meals: ["obiad"], fixed: { "2026-12-15|obiad": "r2" } });
  assert.equal(p1.slots[0].recipe.id, "r2");
  assert.ok(p1.slots[0].kept);
  const p2 = planMeals(rs, ings, [], { ...base, days: 1, meals: ["obiad"], skip: { "2026-12-15|obiad": ["r1", "r2"] } });
  assert.equal(p2.slots[0].recipe.id, "r3");
  const p3 = planMeals(rs, ings, [], { ...base, days: 1, meals: ["obiad"], skip: { "2026-12-15|obiad": ["r1", "r2", "r3"] } });
  assert.ok(p3.slots[0].recipe, "po przejściu przez wszystkie znowu coś jest");
  // zapisane danie, które nie pasuje już do filtrów, zostaje wymienione
  const p4 = planMeals(rs, ings, [], { ...base, days: 1, meals: ["obiad"], maxTime: 10, fixed: { "2026-12-15|obiad": "r2" } });
  assert.equal(p4.slots[0].recipe, null, "żaden przepis nie mieści się w 10 minutach");
});

test("dwa dania z soczewicy nie trafiają na ten sam dzień, gdy jest wybór", () => {
  const ings = [
    { id: "soczewica", name: "Soczewica", cat: "zboza", unit: "g", pack: { qty: 400, price: 6 } },
    { id: "ziemniaki", name: "Ziemniaki", cat: "warzywa", unit: "g", pack: { qty: 1000, price: 3 }, loose: true },
    { id: "jajka", name: "Jajka", cat: "nabial", unit: "szt", pack: { qty: 10, price: 9 } },
  ];
  const rs = [
    rec("dal", [["soczewica", 200]], { name: "Dal z soczewicy" }), rec("krem", [["soczewica", 200]], { name: "Krem z soczewicy" }),
    rec("ziem", [["ziemniaki", 600], ["jajka", 4]], { name: "Ziemniaki z jajkiem sadzonym" }),
  ];
  const plan = planMeals(rs, ings, [], { ...base, days: 1, meals: ["obiad", "kolacja"] });
  const kinds = plan.slots.map((s) => dishKind(s.recipe).protein);
  assert.ok(!(kinds[0] === "straczki" && kinds[1] === "straczki"), plan.slots.map((s) => s.recipe.id).join(","));
});

test("mocna promocja nie daje dwóch dań z tym samym białkiem jednego dnia, gdy jest inne danie", () => {
  // krewetki za 1/4 ceny przebijały karę sameDay: w grudniu krewetki „1+1 gratis” obiad i kolację w 13 z 80 planów
  const promo = offer({ store: "biedronka", ingredient: "krewetki", name: "Krewetki koktajlowe", price: 4.99, price_per: "opak",
    package: "250 g", pack_qty: 250, regular_price: 19.99, unit_price: 4.99 / 250 });
  const k1 = rec("k1", [["krewetki", 250], ["makaron", 200]], { name: "Makaron z krewetkami", diet: "morze" });
  const k2 = rec("k2", [["krewetki", 250], ["ryz", 150]], { name: "Ryż z krewetkami curry", diet: "morze" });
  const ziem = rec("ziem", [["ziemniaki", 600], ["jajka", 4]], { name: "Ziemniaki z jajkiem sadzonym" });
  const day = (rs) => planMeals(rs, ingList, [promo], { ...base, days: 1, meals: ["obiad", "kolacja"] }).slots.map((s) => s.recipe?.id);
  const ids = day([k1, k2, ziem]);
  assert.ok(ids.includes("ziem") && ids.some((id) => id === "k1" || id === "k2"), `krewetki raz, a do tego inne danie: ${ids}`);
  // bez innego dania plan dalej wypełnia oba posiłki
  assert.deepEqual(day([k1, k2]).sort(), ["k1", "k2"]);
});

test("promocja „przy zakupie 3 szt.”: plan kupuje tyle sztuk, ile zjedzą posiłki", () => {
  const ings = [{ id: "j", name: "Jogurt", cat: "nabial", unit: "g", pack: { qty: 400, price: 4 } }];
  const tri = offer({ ingredient: "j", name: "Jogurt Krasula", price: 0.8, price_per: "szt", package: "200 g", pack_qty: 200,
    min_qty: 3, regular_price: 1.2, unit_price: 0.004, mechanic: "przy zakupie 3 szt." });
  const plan = (grams) => planMeals(grams.map((g, i) => rec(`r${i}`, [["j", g]])), ings, [tri], { ...base, days: grams.length, meals: ["obiad"] });
  // jeden posiłek ze 100 g: 1 sztuka po cenie regularnej (1,20 zł), a nie trzy w promocji (2,40 zł)
  const one = plan([100]);
  assert.equal(one.shopping.length, 1);
  assert.ok(one.shopping[0].deal.offer.single);
  assert.deepEqual([one.shopping[0].packs, one.shopping[0].pay, one.shopping[0].store], [1, 1.2, "lidl"]);
  assert.equal(one.totals.till, 1.2);
  assert.equal(one.totals.promoCount, 0);
  assert.ok(Math.abs(one.totals.saved) < 1e-9);
  assert.ok(one.slots[0].lines[0].deal.offer.single, "przepis pokazuje ten sam zakup co lista");
  // dwa posiłki po 100 g: jedna sztuka na oba (drugi bierze resztę z lodówki)
  const two = plan([100, 100]);
  assert.deepEqual([two.shopping.length, two.shopping[0].packs, two.totals.till], [1, 1, 1.2]);
  assert.equal(two.slots[1].lines[0].pantry, 100);
  // trzy posiłki po 200 g: promocja się opłaca, zjesz wszystkie trzy
  const three = plan([200, 200, 200]);
  assert.equal(three.shopping.length, 1);
  assert.ok(!three.shopping[0].deal.offer.single);
  assert.deepEqual([three.shopping[0].packs, three.totals.promoCount], [3, 3]);
  assert.ok(Math.abs(three.totals.till - 2.4) < 1e-9);
  // trzy sztuki na pierwszy dzień i jedna na drugi, kupione na jednym wyjściu: cztery w cenie promocyjnej
  const four = plan([600, 100]);
  assert.equal(four.trips.length, 1);
  assert.equal(four.shopping.length, 1);
  assert.ok(!four.shopping[0].deal.offer.single);
  assert.equal(four.shopping[0].packs, 4);
  assert.ok(Math.abs(four.totals.till - 3.2) < 1e-9, String(four.totals.till));
  assert.deepEqual(four.shopping[0].uses, ["2026-12-15|obiad", "2026-12-16|obiad"]);
  // przepis drugiego dnia pokazuje to samo co lista: czwartą sztukę z promocji (withBulk: cztery sztuki jednym
  // zakupem, drugi dzień bierze ją z lodówki), nie cenę regularną
  const line = four.slots[1].lines[0];
  assert.ok(line.deal && !line.deal.offer.single && !line.buy);
  assert.equal(line.pantry, 100);
  assert.ok(Math.abs(line.cost - 0.4) < 1e-9, String(line.cost));
  assert.deepEqual([four.slots[1].promoCount, four.totals.promoCount], [1, 2]);
  assert.ok(Math.abs(four.slots.reduce((t, s) => t + s.till, 0) - four.totals.till) < 1e-9, "posiłki i lista: ta sama kwota");
});

test("„drugi 60% taniej” na krewetki: na kilka dań jedna para z promocji, na jedno danie zwykła paczka", () => {
  const pair = offer({ store: "biedronka", ingredient: "krewetki", name: "Krewetki białe", price: 27.99, price_per: "opak",
    package: "450 g", pack_qty: 450, min_qty: 2, regular_price: 39.99, factor: 0.7, unit_price: 27.99 / 450, mechanic: "drugi 60% taniej" });
  const rs = [1, 2, 3, 4].map((i) => rec(`k${i}`, [["krewetki", 200]], { diet: "morze" }));
  const plan = (days) => planMeals(rs, ingList, [pair], { ...base, days, meals: ["obiad"], diet: "morze" });
  const one = plan(1);
  assert.deepEqual(one.shopping.map((l) => [l.store, l.packs, l.pay]), [[null, 1, 19.99]], "jedno danie: zwykła paczka 225 g");
  const four = plan(4); // 800 g krewetek: para z promocji (900 g, 55,98 zł) zamiast 4 paczek po 19,99 zł
  assert.equal(four.shopping.length, 1);
  assert.deepEqual([four.shopping[0].store, four.shopping[0].packs], ["biedronka", 2]);
  assert.ok(Math.abs(four.totals.till - 55.98) < 1e-9, String(four.totals.till));
  assert.equal(four.shopping[0].uses.length, 4, "lista: na wszystkie cztery obiady");
  assert.ok(four.slots.slice(1).every((s) => s.lines[0].pantry === 200 && s.lines[0].deal), "reszta z zamrażarki, z ceną promocji");
  assert.ok(Math.abs(four.slots.reduce((t, s) => t + s.till, 0) - four.totals.till) < 1e-9, "posiłki i lista: ta sama kwota");
});

test("promocja kończy się przed kolejnym daniem: krewetki na zapas do zamrażarki, nie po cenie regularnej", () => {
  const promo = offer({ store: "biedronka", ingredient: "krewetki", name: "Krewetki koktajlowe", price: 9.99, price_per: "opak",
    package: "250 g", pack_qty: 250, regular_price: 19.99, unit_price: 9.99 / 250, valid_to: "2026-12-16" });
  const rs = [rec("k1", [["krewetki", 200]], { diet: "morze" }), rec("k2", [["krewetki", 200]], { diet: "morze" }),
    rec("m1", [["ryz", 100]]), rec("m2", [["ryz", 100]])];
  const fixed = { "2026-12-15|obiad": "k1", "2026-12-16|obiad": "m1", "2026-12-17|obiad": "m2", "2026-12-18|obiad": "k2" };
  const plan = planMeals(rs, ingList, [promo], { ...base, days: 4, meals: ["obiad"], fixed });
  assert.deepEqual(plan.slots.map((s) => s.recipe.id), ["k1", "m1", "m2", "k2"]);
  // promocja do środy: 2 paczki po 9,99 zł we wtorek, a nie 1 we wtorek i w piątek paczka 225 g za 19,99 zł
  const shrimp = plan.shopping.filter((l) => l.ing.id === "krewetki");
  assert.deepEqual(shrimp.map((l) => [l.store, l.packs, l.pay]), [["biedronka", 2, 19.98]]);
  assert.deepEqual(shrimp[0].uses, ["2026-12-15|obiad", "2026-12-18|obiad"]);
  assert.equal(plan.slots[3].lines[0].pantry, 200, "piątek: z zamrażarki");
  assert.ok(Math.abs(plan.slots.reduce((t, s) => t + s.till, 0) - plan.totals.till) < 1e-9, "posiłki i lista: ta sama kwota");
});

test("„drugi 50% taniej” obejmuje pary: trzecia sztuka na tym samym wyjściu kosztuje cenę regularną", () => {
  const ings = [{ id: "j", name: "Jogurt", cat: "nabial", unit: "g", pack: { qty: 400, price: 4 } }];
  const pair = offer({ ingredient: "j", name: "Jogurt Krasula", price: 0.9, price_per: "szt", package: "200 g", pack_qty: 200,
    min_qty: 2, regular_price: 1.2, unit_price: 0.0045, mechanic: "drugi 50% taniej", factor: 0.75 });
  const plan = planMeals([rec("r0", [["j", 400]]), rec("r1", [["j", 100]])], ings, [pair], { ...base, days: 2, meals: ["obiad"] });
  // przy kasie: 1,20 + 0,60 za parę i 1,20 za trzecią sztukę, a nie 3 × 0,90 zł
  assert.equal(plan.trips.length, 1);
  assert.deepEqual(plan.shopping.map((l) => [l.packs, !!l.deal.offer.single]).sort(), [[1, true], [2, false]]);
  assert.ok(Math.abs(plan.totals.till - 3) < 1e-9, String(plan.totals.till));
  assert.ok(plan.slots[1].lines[0].deal.offer.single && !plan.slots[1].lines[0].buy.addon);
});

test("sklep z małą oszczędnością wypada z planu", () => {
  const ings = [
    { id: "a", name: "A", cat: "zboza", unit: "g", pack: { qty: 500, price: 5 } },
    { id: "b", name: "B", cat: "zboza", unit: "g", pack: { qty: 1000, price: 20 } },
  ];
  const rs = [rec("r1", [["a", 500], ["b", 1000]])];
  const offs = [
    offer({ store: "lidl", ingredient: "a", price: 4, unit_price: 0.008, pack_qty: 500 }), // 1 zł taniej
    offer({ store: "biedronka", ingredient: "b", price: 10, unit_price: 0.01, pack_qty: 1000 }), // 10 zł taniej
  ];
  const plan = planMeals(rs, ings, offs, { ...base, days: 1, meals: ["obiad"] });
  assert.deepEqual(plan.stores, ["biedronka"]);
  assert.ok(!plan.allowedStores.includes("lidl"));
  assert.equal(plan.totals.till, 15);
});
