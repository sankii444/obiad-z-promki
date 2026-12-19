// Przypomnienia w aplikacji ze sklepu (mobile/src/przypomnienia.js): co i kiedy ma przyjść do telefonu.
import test from "node:test";
import assert from "node:assert/strict";
import { clean, reminders, DEFAULTS } from "../mobile/src/przypomnienia.js";

const names = { store: (id) => ({ lidl: "Lidl", biedronka: "Biedronka" })[id], money: (v) => `${v.toFixed(2).replace(".", ",")} zł` };
const line = (key, store, pay) => ({ key, store, pay });
const slot = (meal, name) => ({ meal, recipe: name ? { name } : null });
const plan = {
  trips: [
    { date: "2026-12-19", lines: [line("a", "lidl", 10), line("b", "biedronka", 5.5), line("c", null, 2)] },
    { date: "2026-12-21", lines: [line("d", "lidl", 7)] },
  ],
  days: [
    { date: "2026-12-19", slots: [slot("sniadanie", "Owsianka"), slot("obiad", "Makaron z pesto"), slot("kolacja", null)] },
    { date: "2026-12-20", slots: [slot("sniadanie", null)] },
    { date: "2026-12-21", slots: [slot("obiad", "Gulasz")] },
  ],
};
const all = { ...DEFAULTS, zakupy: true, rano: true, koniec: true };
const at = (s) => new Date(s).getTime();

test("bez włączonych przypomnień nic nie wysyłamy", () => {
  assert.deepEqual(reminders(plan, {}, DEFAULTS, names, at("2026-12-19T06:00:00")), []);
});

test("zakupy, posiłki na dziś i koniec planu o wybranych godzinach", () => {
  const out = reminders(plan, {}, { ...all, hZakupy: "16:30" }, names, at("2026-12-19T06:00:00"));
  assert.deepEqual(out.map((n) => [n.id, n.at, n.open]), [
    [100, at("2026-12-19T16:30:00"), "lista"], [101, at("2026-12-21T16:30:00"), "lista"],
    [200, at("2026-12-19T08:00:00"), "plan"], [202, at("2026-12-21T08:00:00"), "plan"], // 20.12 bez posiłków: bez powiadomienia
    [300, at("2026-12-21T17:00:00"), "plan"],
  ]);
  assert.equal(out[0].body, "Lidl i Biedronka: 3 rzeczy, ok. 17,50 zł. Lista czeka w aplikacji.");
  assert.equal(out[1].body, "Lidl: 1 rzecz, ok. 7,00 zł. Lista czeka w aplikacji.");
  assert.equal(out[2].body, "Śniadanie: Owsianka\nObiad: Makaron z pesto");
});

test("minione godziny i odhaczone zakupy pomijamy", () => {
  const out = reminders(plan, { a: true, d: true }, all, names, at("2026-12-19T12:00:00"));
  assert.deepEqual(out.map((n) => n.id), [100, 202, 300]); // 21.12 wszystko w koszyku, a 8:00 dziś już minęła
  assert.equal(out[0].body, "Biedronka: 2 rzeczy, ok. 7,50 zł. Lista czeka w aplikacji.");
  assert.deepEqual(reminders(plan, {}, all, names, at("2026-12-22T00:00:00")), []);
});

test("identyfikatory są różne, a uszkodzone ustawienia wracają do domyślnych", () => {
  const ids = reminders(plan, {}, all, names, 0).map((n) => n.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(clean(null), DEFAULTS);
  assert.deepEqual(clean({ zakupy: "tak", hZakupy: "25:00", hRano: "7:5", rano: true }), { ...DEFAULTS, rano: true });
  assert.equal(clean({ hRano: "06:45" }).hRano, "06:45");
});
