// Przypomnienia o planie: z planu (planner.js) i ustawień robi listę powiadomień. Czysta funkcja bez telefonu,
// testy w tests/przypomnienia.test.mjs; wysyłaniem do systemu zajmuje się platform.js.
export const DEFAULTS = { zakupy: false, rano: false, koniec: false, hZakupy: "15:00", hRano: "08:00" };
const H_KONIEC = "17:00";
const MEAL = { sniadanie: "Śniadanie", obiad: "Obiad", kolacja: "Kolacja" };

/** Zapisane ustawienia z poprawkami: złe wartości = domyślne. */
export function clean(c) {
  const out = { ...DEFAULTS };
  for (const k of ["zakupy", "rano", "koniec"]) if (typeof c?.[k] === "boolean") out[k] = c[k];
  for (const k of ["hZakupy", "hRano"]) if (/^([01]\d|2[0-3]):[0-5]\d$/.test(c?.[k] || "")) out[k] = c[k];
  return out;
}

const rzeczy = (n) => `${n} ${n === 1 ? "rzecz" : "rzeczy"}`;
const listed = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} i ${xs[xs.length - 1]}` : xs[0] || "");

/**
 * Powiadomienia na czas planu: [{ id, at (ms), title, body, open }]. Minione godziny pomijamy.
 * plan = wynik planera, checked = odhaczone pozycje listy, cfg = ustawienia, names = { store(id), money(zł) }.
 */
export function reminders(plan, checked, cfg, names, now = Date.now()) {
  const out = [];
  const add = (id, date, hour, title, body, open) => {
    const at = new Date(`${date}T${hour}:00`).getTime(); // czas telefonu
    if (at > now) out.push({ id, at, title, body, open });
  };
  if (cfg.zakupy) {
    plan.trips.forEach((t, i) => {
      const left = t.lines.filter((l) => !checked[l.key]);
      if (!left.length) return; // wszystko już w koszyku
      const stores = [...new Set(left.map((l) => l.store).filter(Boolean))].map(names.store);
      const sum = left.reduce((s, l) => s + l.pay, 0);
      add(100 + i, t.date, cfg.hZakupy, "Dziś zakupy", `${stores.length ? `${listed(stores)}: ` : ""}${rzeczy(left.length)}, ok. ${names.money(sum)}. Lista czeka w aplikacji.`, "lista");
    });
  }
  if (cfg.rano) {
    plan.days.forEach((d, i) => {
      const meals = d.slots.filter((s) => s.recipe);
      if (meals.length) add(200 + i, d.date, cfg.hRano, "Dziś w planie", meals.map((s) => `${MEAL[s.meal]}: ${s.recipe.name}`).join("\n"), "plan");
    });
  }
  const last = plan.days[plan.days.length - 1];
  if (cfg.koniec && last) add(300, last.date, H_KONIEC, "Plan się dziś kończy", "Zobacz nowe promocje i ułóż kolejny.", "plan");
  return out;
}
