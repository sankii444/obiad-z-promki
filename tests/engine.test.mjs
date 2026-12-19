import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  offersForDate, indexOffers, priceRecipe, suggest, shoppingList, checkoutCost, fmtPLN, fmtQty, validOn, notEnded,
  addDays, weekStart, similarity, diversify, SCORE, purchase, nutrition, pantryGrams, highProtein, HIGH_PROTEIN,
} from "../app/engine.js";

const ingData = JSON.parse(readFileSync(new URL("../app/data/ingredients.json", import.meta.url)));
const ingList = ingData.items;
const recipes = JSON.parse(readFileSync(new URL("../app/data/recipes.json", import.meta.url))).recipes;
const ING = Object.fromEntries(ingList.map((i) => [i.id, i]));

const offer = (o) => ({
  id: o.id || Math.random().toString(36).slice(2), store: "lidl", name: "x", price: 1, regular_price: null,
  factor: null, min_qty: 1, requires: null, valid_from: "2026-12-10", valid_to: "2026-12-13", unit_price: null, ...o,
});

test("offersForDate filtruje po dacie, sklepie i aplikacji", () => {
  const offers = [
    offer({ ingredient: "makaron", unit_price: 0.006 }),
    offer({ ingredient: "makaron", unit_price: 0.005, valid_from: "2026-12-14", valid_to: "2026-12-20" }),
    offer({ ingredient: "makaron", unit_price: 0.004, store: "biedronka", requires: "karta/aplikacja Moja Biedronka" }),
    offer({ ingredient: null, unit_price: 0.004 }),
    // „dobierz do zakupów za min. 10 zł”: plan nie wie, czy warunek będzie spełniony
    offer({ ingredient: "makaron", unit_price: 0.001, store: "zabka", requires: "zakupy za min. 10 zł" }),
  ];
  assert.equal(offersForDate(offers, "2026-12-11").length, 2);
  assert.equal(offersForDate(offers, "2026-12-11", { stores: ["lidl"] }).length, 1);
  assert.equal(offersForDate(offers, "2026-12-11", { withApps: false }).length, 1);
});

test("priceRecipe liczy promocje i oszczędność", () => {
  const r = recipes.find((x) => x.id === "spaghetti-bolognese");
  const offers = [
    offer({ ingredient: "mieso_mielone", unit_price: 0.015 }), // 15 zł/kg zamiast ~26
    offer({ ingredient: "makaron", unit_price: 0.006, store: "biedronka" }),
  ];
  const idx = indexOffers(offersForDate(offers, "2026-12-11"), ING);
  const lidl = priceRecipe(r, ING, idx, { store: "lidl" });
  const mix = priceRecipe(r, ING, idx, { store: "mix" });
  assert.equal(lidl.promoCount, 1);
  assert.equal(mix.promoCount, 2);
  assert.ok(mix.total < lidl.total);
  assert.ok(lidl.saved > 3, `saved ${lidl.saved}`);
  const four = priceRecipe(r, ING, idx, { store: "lidl", servings: 4 });
  assert.ok(Math.abs(four.total - 2 * lidl.total) < 1e-9);
});

test("oszczędność liczona od ceny regularnej z gazetki, nie od ceny orientacyjnej", () => {
  const r = { id: "t", servings: 2, ingredients: [{ id: "pierogi", qty: 500 }] };
  // pierogi 1 kg: 6,49 zł zamiast 8,99 zł (cena orientacyjna to 400 g za 8,99, ok. 22,5 zł/kg)
  const known = indexOffers([offer({ ingredient: "pierogi", price: 6.49, regular_price: 8.99, unit_price: 0.00649 })], ING);
  const p = priceRecipe(r, ING, known);
  assert.ok(Math.abs(p.total - 3.245) < 1e-9);
  assert.ok(Math.abs(p.saved - 1.25) < 1e-9, `saved ${p.saved}`);
  // bez ceny regularnej: jak dotąd, względem ceny orientacyjnej
  const unknown = indexOffers([offer({ ingredient: "pierogi", price: 6.49, unit_price: 0.00649 })], ING);
  assert.ok(priceRecipe(r, ING, unknown).saved > 7);
  // "-50%" bez ceny: połowa ceny orientacyjnej
  const half = indexOffers([offer({ ingredient: "pierogi", price: null, factor: 0.5 })], ING);
  const h = priceRecipe(r, ING, half);
  assert.ok(Math.abs(h.saved - h.total) < 1e-9);
});

test("oferta droższa niż cena bazowa jest ignorowana", () => {
  const idx = indexOffers([offer({ ingredient: "makaron", unit_price: 0.05 })], ING);
  assert.equal(idx.size, 0);
});

test("suggest zwraca posortowane pomysły z filtrami", () => {
  const offers = [offer({ ingredient: "filet_drobiowy", unit_price: 0.012 }), offer({ ingredient: "ryz", unit_price: 0.004 })];
  const res = suggest(recipes, ingList, offers, {
    date: "2026-12-11", stores: ["lidl", "biedronka"], meal: "obiad", maxTime: 45, diet: null, servings: 2, withApps: true, onlyPromo: true,
  });
  assert.ok(res.items.length > 0);
  for (const it of res.items) {
    assert.ok(it.recipe.time <= 45);
    assert.ok(it.recipe.meal.includes("obiad"));
    assert.ok(it.promoCount > 0);
  }
  // pierwsze miejsce może być wymuszone rotacją, dalej wynik nie rośnie
  for (let i = 2; i < res.items.length; i++) assert.ok(res.items[i - 1].score >= res.items[i].score);
  const old = suggest(recipes, ingList, offers, {
    date: "2026-12-11", stores: ["lidl", "biedronka"], meal: "obiad", maxTime: 45, servings: 2, withApps: true, rotate: false,
  });
  for (let i = 1; i < old.items.length; i++) assert.ok(old.items[i - 1].score >= old.items[i].score);
  const wege = suggest(recipes, ingList, offers, { date: "2026-12-11", stores: ["lidl"], diet: "wege", servings: 2, withApps: true });
  assert.ok(wege.items.every((x) => x.recipe.diet === "wege"));
});

test("kwota przy kasie: danie, do którego kupujesz dużo na zapas, spada w rankingu", () => {
  // własne składniki, żeby test nie zależał od cennika: litrowe opakowanie za 10 zł i mięso na wagę
  const ings = [
    { id: "duze", name: "Duże", unit: "g", cat: "nabial", pack: { qty: 1000, price: 10 } },
    { id: "waga", name: "Na wagę", unit: "g", cat: "mieso", pack: { qty: 1000, price: 12 }, loose: true },
  ];
  const rec = (id, ing) => ({ id, name: id, time: 20, meal: ["obiad"], diet: "wege", servings: 2, ingredients: [{ id: ing, qty: 100 }] });
  const list = [rec("resztki", "duze"), rec("bez-resztek", "waga")];
  const run = () => suggest(list, ings, [], { date: "2026-12-11", stores: ["lidl"], servings: 2, withApps: true, rotate: false }).items;
  const saved = { ...SCORE };
  try {
    SCORE.random = 0;
    const withKasa = run();
    assert.deepEqual(withKasa.map((x) => x.recipe.id), ["bez-resztek", "resztki"]);
    const a = withKasa.find((x) => x.recipe.id === "resztki");
    assert.ok(Math.abs(a.checkout - 10) < 1e-9 && Math.abs(a.total - 1) < 1e-9); // płacisz 10 zł za danie za 1 zł
    SCORE.leftovers = 0;
    const without = run(); // bez tej kary tańsze danie byłoby pierwsze
    assert.deepEqual(without.map((x) => x.recipe.id), ["resztki", "bez-resztek"]);
    const a0 = without.find((x) => x.recipe.id === "resztki");
    assert.ok(Math.abs(a0.score - a.score - saved.leftovers * 9) < 1e-9);
  } finally {
    Object.assign(SCORE, saved);
  }
});

test("daty: addDays i poniedziałek tygodnia", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-29", 1), "2026-03-30"); // zmiana czasu
  assert.equal(weekStart("2026-12-13"), "2026-12-07"); // niedziela -> poniedziałek
  assert.equal(weekStart("2026-12-14"), "2026-12-14");
});

test("rotacja: przez tydzień tych samych promocji codziennie inny „Pomysł na dziś”", () => {
  const week = { valid_from: "2026-12-14", valid_to: "2026-12-20" };
  const offers = ["filet_drobiowy", "ziemniaki", "makaron", "jajka", "smietana"].map((ingredient) =>
    offer({ ingredient, price: null, factor: 0.6, ...week }));
  const opts = { stores: ["lidl"], servings: 2, withApps: true };
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays("2026-12-14", i));
  const heroes = days.map((date) => suggest(recipes, ingList, offers, { ...opts, date }).items[0].recipe.id);
  assert.equal(new Set(heroes).size, 7, heroes.join(", "));
  // bez rotacji te same promocje dają powtórki, więc test sprawdza coś prawdziwego
  const old = days.map((date) => suggest(recipes, ingList, offers, { ...opts, date, rotate: false }).items[0].recipe.id);
  assert.ok(new Set(old).size < 7, old.join(", "));
  // ten sam dzień liczony drugi raz daje tę samą kolejność (bez pamięci w telefonie)
  const once = suggest(recipes, ingList, offers, { ...opts, date: "2026-12-17" }).items.map((x) => x.recipe.id);
  const twice = suggest(recipes, ingList, offers, { ...opts, date: "2026-12-17" }).items.map((x) => x.recipe.id);
  assert.deepEqual(once, twice);
  // wczorajszy „Pomysł na dziś” nie jest dziś pierwszy
  assert.notEqual(once[0], heroes[2]);
});

test("różnorodność: podobne dania rozsunięte, wykluczone nie trafia na pierwsze miejsce", () => {
  const R = (id) => recipes.find((x) => x.id === id);
  const a = R("kurczak-w-sosie-koperkowym-z-ziemniakami"), b = R("ryba-w-sosie-koperkowym-z-ziemniakami");
  const c = R("spaghetti-bolognese");
  assert.ok(similarity(a, b) >= 0.5, `${similarity(a, b)}`);
  assert.ok(similarity(a, c) < 0.3, `${similarity(a, c)}`);
  const items = [{ recipe: a, score: 10 }, { recipe: b, score: 9.9 }, { recipe: c, score: 9 }];
  assert.deepEqual(diversify(items, 3, 3).map((x) => x.recipe.id), [a.id, c.id, b.id]);
  assert.deepEqual(diversify(items, 3, 3, new Set([a.id])).map((x) => x.recipe.id), [b.id, c.id, a.id]);
  assert.deepEqual(diversify(items, 3, 0).map((x) => x.recipe.id), [a.id, b.id, c.id]); // bez kary = zwykły ranking
});

test("shoppingList i formatowanie", () => {
  const r = recipes.find((x) => x.id === "spaghetti-bolognese");
  const plan = priceRecipe(r, ING, new Map(), {});
  const list = shoppingList(plan);
  const mak = list.find((x) => x.line.item.id === "makaron");
  assert.equal(mak.packs, 1);
  assert.equal(mak.pay, ING.makaron.pack.price); // przy kasie całe opakowanie
  assert.ok(checkoutCost(plan) >= plan.total - 1e-9);
  // promocja "przy zakupie 3 szt." wymusza 3 sztuki przy kasie (makaron poczeka w szafce, więc to się opłaca)
  const promo = { offer: { store: "lidl", price: 1.99, price_per: "opak", pack_qty: 500, min_qty: 3 }, unit: 0.00398 };
  const p2 = priceRecipe(r, ING, new Map([["makaron", new Map([["lidl", promo]])]]), { store: "lidl" });
  const m2 = shoppingList(p2).find((x) => x.line.item.id === "makaron");
  assert.equal(m2.packs, 3);
  assert.ok(Math.abs(m2.pay - 5.97) < 1e-9);
  assert.equal(fmtPLN(12.5).replace(/\s/g, " "), "12,50 zł");
  assert.equal(fmtQty(1500, "g"), "1,5 kg");
  assert.equal(fmtQty(2, "szt"), "2 szt.");
});

test("duże opakowanie albo „przy zakupie 6 szt.” przegrywa, gdy przepis potrzebuje mało", () => {
  const r = (qty) => ({ id: "t", servings: 2, ingredients: [{ id: "mleko", qty }] });
  const six = offer({ ingredient: "mleko", price: 2.25, price_per: "szt", pack_qty: 1000, min_qty: 6, unit_price: 0.00225 });
  const milk = indexOffers([six], ING);
  assert.equal(priceRecipe(r(100), ING, milk).promoCount, 0); // 6 l mleka do 100 ml sosu: lepiej zwykły karton
  assert.equal(priceRecipe(r(2000), ING, milk).promoCount, 1); // przy 2 l promocja się opłaca
  // ten sam sklep ma też pojedynczy karton w promocji: wybieramy go, choć litr wychodzi drożej niż w szóstce
  const one = offer({ ingredient: "mleko", price: 2.99, price_per: "szt", pack_qty: 1000, unit_price: 0.00299 });
  const p = priceRecipe(r(500), ING, indexOffers([six, one], ING), { store: "lidl" });
  assert.equal(p.lines[0].deal.offer.price, 2.99);
  assert.ok(Math.abs(checkoutCost(p) - 2.99) < 1e-9);
  // 30 jajek za 17,99 zamiast 10 za 12,99: przy 4 jajkach dalej warto (jajka długo postoją)
  const eggs = indexOffers([offer({ ingredient: "jajka", price: 17.99, price_per: "szt", pack_qty: 30, unit_price: 17.99 / 30 })], ING);
  assert.equal(priceRecipe({ id: "t", servings: 2, ingredients: [{ id: "jajka", qty: 4 }] }, ING, eggs).promoCount, 1);
  // „2+1 gratis” bez gramatury: 3 opakowania boczku do 100 g nie, do 400 g tak
  const twoPlusOne = indexOffers([offer({ ingredient: "boczek", price: null, factor: 2 / 3, min_qty: 3 })], ING);
  const bocz = (qty) => priceRecipe({ id: "t", servings: 2, ingredients: [{ id: "boczek", qty }] }, ING, twoPlusOne);
  assert.equal(bocz(100).promoCount, 0);
  assert.equal(bocz(400).promoCount, 1);
  assert.equal(shoppingList(bocz(400))[0].packs, 3);
  // gazetka bez gramatury, ale z ceną jednostkową: 14,99 zł po 0,75 zł to 20 jaj, płacisz za całe opakowanie
  const kokoszki = indexOffers([offer({ ingredient: "jajka", store: "netto", price: 14.99, price_per: "szt", unit_price: 0.75 })], ING);
  const jaj = shoppingList(priceRecipe({ id: "t", servings: 2, ingredients: [{ id: "jajka", qty: 4 }] }, ING, kokoszki))[0];
  assert.deepEqual([jaj.pack, jaj.packs, jaj.pay], [20, 1, 14.99]);
  // filet „Mega Paka” za kilogram: kupujesz cały kilogram, więc do 100 g się nie opłaca, do 250 g tak
  const mega = indexOffers([offer({ ingredient: "filet_drobiowy", name: "Świeży filet z piersi kurczaka, Mega Paka",
    price: 12.99, price_per: "kg", unit_price: 0.01299 })], ING);
  const fil1 = (qty) => priceRecipe({ id: "t", servings: 2, ingredients: [{ id: "filet_drobiowy", qty }] }, ING, mega);
  assert.equal(fil1(100).promoCount, 0);
  assert.equal(fil1(250).promoCount, 1);
  assert.deepEqual([shoppingList(fil1(250))[0].pack, shoppingList(fil1(250))[0].packs], [1000, 1]);
  assert.ok(Math.abs(checkoutCost(fil1(250)) - 12.99) < 1e-9);
  // schab pakowany próżniowo to cały kawałek (co najmniej kilogram), kiełbasa z lady za kilogram — tyle, ile trzeba
  assert.equal(purchase(300, ING.wieprzowina, { price_per: "kg", name: "Schab wieprzowy bez kości pakowany próżniowo" }).pack, 1000);
  assert.equal(purchase(200, ING.kielbasa, { price_per: "kg", name: "Kiełbasa Podwawelska" }).pack, null);
  // warzywa kupujesz w całych sztukach, mięso na wagę
  const veg = priceRecipe({ id: "t", servings: 2, ingredients: [{ id: "papryka", qty: 100 }, { id: "filet_drobiowy", qty: 300 }] },
    ING, new Map());
  const [pap, fil] = shoppingList(veg);
  assert.equal(pap.piece, true);
  assert.equal(pap.packs, 1);
  assert.ok(Math.abs(pap.pay - (ING.papryka.piece * ING.papryka.pack.price) / ING.papryka.pack.qty) < 1e-9);
  assert.equal(fil.pack, null);
  assert.ok(Math.abs(fil.pay - fil.line.cost) < 1e-9);
});

test("promocja „przy zakupie 3 szt.”: do małej ilości 1 sztuka po cenie regularnej, ale to nie promocja", () => {
  const tri = offer({ store: "dino", ingredient: "jogurt_naturalny", name: "Jogurt naturalny Krasula", price: 0.79, price_per: "szt",
    package: "200 g", pack_qty: 200, min_qty: 3, regular_price: 1.03, unit_price: 0.79 / 200, mechanic: "przy zakupie 3 szt.",
    requires: "karta Moje Dino" });
  const idx = indexOffers([tri], ING);
  const all = idx.get("jogurt_naturalny").get("dino").all;
  const one = all.find((d) => d.offer.single);
  assert.equal(all.length, 2);
  assert.equal(all[0].one, one, "promocja zna swój wariant 1 sztuki (planer)");
  assert.equal(one.of, all[0], "a wariant swoją promocję (lista zakupów łączy je na jednym wyjściu)");
  assert.deepEqual([one.offer.price, one.offer.min_qty, one.offer.regular_price, one.offer.requires], [1.03, 1, null, null]);
  assert.deepEqual(one.offer.single, { price: 0.79, min_qty: 3, mechanic: "przy zakupie 3 szt.", requires: "karta Moje Dino" });
  assert.notEqual(one.offer.id, tri.id);
  const r = (qty) => ({ id: "t", servings: 2, ingredients: [{ id: "jogurt_naturalny", qty }] });
  // 100 g: jeden jogurt za 1,03 zł zamiast trzech za 2,37 zł (resztki nabiału szybko się psują)
  const p = priceRecipe(r(100), ING, idx);
  assert.ok(p.lines[0].deal.offer.single);
  assert.equal(p.promoCount, 0);
  assert.ok(Math.abs(p.saved) < 1e-9, "cena regularna to żadna oszczędność");
  assert.deepEqual(p.stores, ["dino"]);
  const [s] = shoppingList(p);
  assert.deepEqual([s.packs, s.pay, s.store], [1, 1.03, "dino"]);
  // 400 g i 600 g: promocja (przy 400 g trzeci jogurt prawie za darmo)
  for (const qty of [400, 600]) {
    const pq = priceRecipe(r(qty), ING, idx);
    assert.ok(!pq.lines[0].deal.offer.single, `${qty} g`);
    assert.equal(pq.promoCount, 1);
    assert.equal(shoppingList(pq)[0].packs, 3);
  }
  // bez ceny regularnej z gazetki albo bez warunku liczby sztuk nie ma wariantu 1 sztuki
  assert.equal(indexOffers([{ ...tri, regular_price: null }], ING).get("jogurt_naturalny").get("dino").all.length, 1);
  assert.equal(indexOffers([{ ...tri, min_qty: 1 }], ING).get("jogurt_naturalny").get("dino").all.length, 1);
});

test("validOn obsługuje wyliczone dni (tylko w środy)", () => {
  const o = { valid_from: "2026-12-02", valid_to: "2026-12-09", days: ["2026-12-02", "2026-12-09"] };
  assert.equal(validOn(o, "2026-12-02"), true);
  assert.equal(validOn(o, "2026-12-05"), false);
  assert.equal(validOn(o, "2026-12-09"), true);
  assert.equal(validOn({ valid_from: "2026-12-07", valid_to: "2026-12-09" }, "2026-12-08"), true);
});

test("notEnded chowa gazetki, które skończyły się przed danym dniem", () => {
  const today = "2026-12-10";
  assert.equal(notEnded({ valid_from: "2026-12-08", valid_to: "2026-12-09" }, today), false); // „Festiwal wędlin” 8–9.12
  assert.equal(notEnded({ valid_from: "2026-12-07", valid_to: "2026-12-10" }, today), true); // kończy się dziś
  assert.equal(notEnded({ valid_from: "2026-12-12", valid_to: "2026-12-13" }, today), true); // dopiero się zacznie
  assert.equal(notEnded({ valid_from: "2026-12-08", valid_to: null }, today), true); // bez daty końca
});

test("kalorie i białko: dane dla każdego składnika i rzeczy z szafki", () => {
  for (const i of ingList) {
    assert.ok(Number.isFinite(i.kcal) && i.kcal > 0 && i.kcal <= 900, `${i.id}: kcal`);
    assert.ok(Number.isFinite(i.protein) && i.protein >= 0 && i.protein <= 40, `${i.id}: białko`);
    assert.ok(4 * i.protein <= i.kcal * 1.05, `${i.id}: białko daje więcej kalorii niż całość`);
  }
  for (const [k, p] of Object.entries(ingData.pantry_nutrition)) {
    assert.ok(p.kcal > 0 && p.gen && p.spoon > 0 && p.tsp > 0 && p.usual > 0, k);
    assert.ok(recipes.some((r) => (r.pantry || []).includes(k)), `${k}: jest w jakimś przepisie`);
  }
});

test("ilość z szafki z kroków przepisu: łyżki, łyżeczki, gramy, zakresy", () => {
  const olej = ingData.pantry_nutrition.olej, cukier = ingData.pantry_nutrition.cukier, maka = ingData.pantry_nutrition["mąka"];
  assert.equal(pantryGrams("Rozgrzej łyżkę oleju na patelni.", olej), 10);
  assert.equal(pantryGrams("Wlej 2 łyżki oleju, potem jeszcze łyżkę oleju.", olej), 30);
  assert.equal(pantryGrams("Smaż na 1–2 łyżkach oleju.", olej), 15);
  assert.equal(pantryGrams("Dodaj pół łyżeczki cukru i szczyptę cukru.", cukier), 3);
  assert.equal(pantryGrams("Wsyp 60 g mąki i łyżkę mąki do podsypania.", maka), 70);
  assert.equal(pantryGrams("Smaż na oleju.", olej), null, "bez ilości: typowa ilość z usual");
  assert.equal(pantryGrams("Posyp 2 łyżkami bułki tartej.", olej), null, "inna rzecz z szafki");
});

test("kalorie i białko na porcję: składniki bez opcjonalnych, szafka z kroków albo typowa", () => {
  const ing = {
    ryz: { unit: "g", kcal: 350, protein: 7 }, jajka: { unit: "szt", kcal: 75, protein: 6 }, ser: { unit: "g", kcal: 350, protein: 25 },
  };
  const pantry = { olej: { kcal: 900, protein: 0, gen: "oleju", spoon: 10, tsp: 4, usual: 7 } };
  const r = {
    servings: 2, pantry: ["sól", "olej"], steps: ["Rozgrzej 2 łyżki oleju."],
    ingredients: [{ id: "ryz", qty: 200 }, { id: "jajka", qty: 4 }, { id: "ser", qty: 100, optional: true }],
  };
  const n = nutrition(r, ing, pantry);
  assert.ok(Math.abs(n.kcal - (700 + 300 + 180) / 2) < 1e-9);
  assert.ok(Math.abs(n.protein - (14 + 24) / 2) < 1e-9);
  assert.equal(nutrition(r, ing, pantry), n, "liczone raz na przepis");
  const bez = nutrition({ ...r, steps: ["Smaż na oleju."] }, ing, pantry);
  assert.ok(Math.abs(bez.kcal - (700 + 300 + 7 * 2 * 9) / 2) < 1e-9, "typowo 7 g oleju na porcję");
  assert.equal(nutrition({ ...r, ingredients: [{ id: "nieznany", qty: 1 }] }, ing, pantry), null);
  // wszystkie przepisy: dane są i mieszczą się w rozsądnych granicach
  const ING2 = Object.fromEntries(ingList.map((i) => [i.id, i]));
  for (const x of recipes) {
    const v = nutrition(x, ING2, ingData.pantry_nutrition);
    assert.ok(v, x.id);
    assert.ok(v.kcal >= 200 && v.kcal <= 1300, `${x.id}: ${Math.round(v.kcal)} kcal na porcję`);
    assert.ok(v.protein >= 5 && v.protein <= 80, `${x.id}: ${Math.round(v.protein)} g białka`);
  }
});

test("„Dużo białka”: co najmniej 25 g na porcję i 22% kalorii z białka", () => {
  assert.deepEqual(HIGH_PROTEIN, { grams: 25, share: 0.22 });
  assert.equal(highProtein({ protein: 30, kcal: 500 }), true);
  assert.equal(highProtein({ protein: 35, kcal: 850 }), false, "dużo białka, ale jeszcze więcej kalorii");
  assert.equal(highProtein({ protein: 20, kcal: 250 }), false, "za mało gramów");
  assert.equal(highProtein(null), false);
  const ING2 = Object.fromEntries(ingList.map((i) => [i.id, i]));
  const hp = recipes.filter((x) => highProtein(nutrition(x, ING2, ingData.pantry_nutrition)));
  assert.ok(hp.length >= 40 && hp.length <= recipes.length / 2, `${hp.length} dań z dużą ilością białka`);
  for (const m of ["sniadanie", "obiad", "kolacja"]) assert.ok(hp.some((x) => x.meal.includes(m)), m);
  assert.ok(hp.some((x) => x.diet === "wege"), "są też dania wege");
});
