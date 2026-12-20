// Paczka www w zwykłym Chrome, bez telefonu: jak aplikacja startuje przy szybkiej, wolnej i żadnej sieci.
// Użycie (w folderze mobile): node skrypty/zbuduj_www.mjs && node testy/paczka.mjs
// Stronę z danymi (github.io) udaje ten skrypt, więc test nie zależy od internetu ani od dzisiejszych gazetek.
// Przypadki z „phone” mają też udawaną część natywną (fakePhone): ustawienia aplikacji i przypomnienia.
import http from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome } from "../skrypty/chrome.mjs";

const WWW = join(dirname(fileURLToPath(import.meta.url)), "..", "www");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
const read = (n) => JSON.parse(readFileSync(join(WWW, "data", `${n}.json`), "utf8"));
const base = { recipes: read("recipes"), ingredients: read("ingredients"), offers: read("offers") };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (days, time = "09:30") => {
  const d = new Date(Date.now() + days * 864e5);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}${time ? `T${time}` : ""}`;
};
/** Te same oferty z podanego dnia: ważne od 3 dni przed nim do 3 dni po nim. */
const offers = (days, time) => ({
  ...base.offers, generated_at: iso(days, time), today: iso(days, ""),
  offers: base.offers.offers.map((o) => ({ ...o, valid_from: iso(days - 3, ""), valid_to: iso(days + 3, ""), days: null })),
});
const site = (over = {}) => ({ recipes: base.recipes, ingredients: base.ingredients, offers: offers(0, "09:31"), ...over });
const future = { // strona ma już nowszy format przepisów i składnik, którego ta wersja nie zna
  recipes: { ...base.recipes, version: 99 }, ingredients: { ...base.ingredients, version: 99 },
  offers: { ...offers(0, "09:31"), offers: [{ ...offers(0).offers.find((o) => o.ingredient), id: "nowe-1", ingredient: "zupelnie_nowy" }, ...offers(0).offers] },
};

/**
 * Udawana część natywna (Android): ustawienia aplikacji, powolna zgoda na powiadomienia i lista zaplanowanych.
 * answers = co użytkownik odpowiada w kolejnych oknach z pytaniem o zgodę, dialog = po ilu ms.
 */
function fakePhone({ settings = {}, page = {}, answers = ["granted"], dialog = 600 }) {
  const store = { ...settings }, pending = new Map(), opened = [], outside = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  // Jak w prawdziwej wtyczce: planowanie bez zgody samo o nią pyta, na pytanie w trakcie innego Android od razu odpowiada
  // odmową bez okna, a każdą odpowiedź dostaje najstarsze czekające wywołanie, nawet jeśli pytało inne.
  let consent = "prompt", open = false;
  const calls = [];
  const ask = (o, then) => new Promise((ok, no) => {
    calls.push({ o, ok, no });
    const answer = () => then(calls.shift());
    if (open) return answer();
    open = true;
    setTimeout(() => { open = false; consent = answers.shift(); answer(); }, dialog);
  });
  const told = ({ ok }) => ok({ display: consent === "granted" ? "granted" : "denied" });
  const plan = ({ o, ok, no }) => {
    if (consent !== "granted" || !o.notifications) return no(new Error("Notifications are not enabled on this device"));
    o.notifications.forEach((n) => pending.set(n.id, n));
    ok({});
  };
  const methods = {
    Preferences: ["get", "set"], App: ["getInfo", "getLaunchUrl", "minimizeApp"], Haptics: ["impact"], Share: ["share"], Browser: ["open"],
    LocalNotifications: ["checkPermissions", "requestPermissions", "getPending", "cancel", "schedule", "createChannel"],
  };
  for (const [k, v] of Object.entries(page)) localStorage.setItem(k, v);
  window.androidBridge = {};
  window.open = (url) => { outside.push(url); return null; };
  window.Capacitor = {
    PluginHeaders: Object.entries(methods).map(([name, list]) => ({ name, methods: [
      ...list.map((m) => ({ name: m, rtype: "promise" })), { name: "addListener", rtype: "callback" }, { name: "removeListener", rtype: "callback" }] })),
    nativeCallback: () => "1",
    async nativePromise(plugin, method, o = {}) {
      await wait(plugin === "LocalNotifications" ? 250 : 5);
      if (plugin === "Preferences" && method === "set") store[o.key] = o.value;
      if (plugin === "Preferences" && method === "get") return { value: store[o.key] ?? null };
      if (method === "checkPermissions") return { display: consent };
      if (method === "requestPermissions") return consent === "granted" ? { display: consent } : ask(o, told);
      if (method === "schedule") return consent === "granted" ? new Promise((ok, no) => plan({ o, ok, no })) : ask(o, plan);
      if (method === "getPending") return { notifications: [...pending.values()] };
      if (method === "cancel") o.notifications.forEach((n) => pending.delete(n.id));
      if (plugin === "Browser") {
        opened.push(performance.now());
        if (opened.length > 1 && opened.at(-1) - opened.at(-2) < 900) throw new Error("Unable to display URL"); // tak robi iPhone
      }
      return method === "getInfo" ? { name: "Obiad z Promki", build: "1", version: "1.0.0" } : {};
    },
  };
  window.phone = { store, pending, opened, outside };
}

/** Czcionka telefonu 130%: Android mnoży nią każdy tekst na stronie. Czy widoki mieszczą się w ekranie, a paski w sobie. */
async function bigText(width) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const box = (s) => document.querySelector(s).getBoundingClientRect();
  const wide = [];
  const look = async (name, el = document.documentElement) => {
    await wait(150);
    const all = [...document.querySelectorAll("body, body *")].filter((e) => !(e instanceof SVGElement));
    all.forEach((e) => e.style.removeProperty("font-size"));
    const sizes = all.map((e) => parseFloat(getComputedStyle(e).fontSize));
    all.forEach((e, i) => e.style.setProperty("font-size", `${sizes[i] * 1.3}px`, "important"));
    await wait(150);
    if (el.scrollWidth > width) wide.push(`${name} ${el.scrollWidth}`);
  };
  const tap = (s) => document.querySelector(s).click();
  await look("plan");
  tap("#planDays .meal-row"); await look("przepis");
  tap("#openList"); await look("lista", document.querySelector("#sheet"));
  history.back(); await wait(200);
  tap("#filtersBtn"); await look("ustawienia"); tap("#filtersDone");
  for (const tab of ["info", "recipes", "deals"]) { tap(`[data-tab=${tab}]`); await look(tab); }
  window.scrollTo(0, 1200); await wait(200);
  return { wide, gaps: [box("#dates").top - box(".top").bottom, box(".deals-tools").top - box("#dates").bottom].map(Math.round) };
}

const c = await chrome();
const servers = [];
const results = [];
let port = 8820;
/** Osobny port = osobna pamięć przeglądarki dla każdego przypadku. */
async function run(name, { shipped = offers(0, "09:30"), remote = site(), delay = 40, lost = 0, touch = 0, after = 0, width = 402, phone = null, act = "" }, check) {
  const origin = `http://127.0.0.1:${port}`;
  const srv = http.createServer((q, r) => {
    const path = new URL(q.url, origin).pathname.replace(/\/$/, "/index.html");
    const file = join(WWW, path);
    if (path !== "/data/offers.json" && !existsSync(file)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
    r.end(path === "/data/offers.json" ? JSON.stringify(shipped) : readFileSync(file));
  }).listen(port++, "127.0.0.1");
  servers.push(srv);
  const p = await c.page({ width, height: 874, mobile: true, window: true });
  if (phone) await p.cmd("Page.addScriptToEvaluateOnNewDocument", { source: `(${fakePhone})(${JSON.stringify(phone)})` });
  let asked = 0;
  await p.cmd("Fetch.enable", { patterns: [{ urlPattern: "https://sankii444.github.io/*" }] });
  p.on("Fetch.requestPaused", async ({ requestId, request }) => {
    asked += 1;
    if (!remote || asked <= lost) return p.cmd("Fetch.failRequest", { requestId, errorReason: "InternetDisconnected" });
    await sleep(delay);
    const body = remote[request.url.match(/data\/(\w+)\.json/)?.[1]];
    await p.cmd("Fetch.fulfillRequest", {
      requestId, responseCode: body ? 200 : 404, body: Buffer.from(JSON.stringify(body || {})).toString("base64"),
      responseHeaders: [{ name: "access-control-allow-origin", value: "*" }, { name: "content-type", value: "application/json" }],
    }).catch(() => {}); // karta już zamknięta
  });
  const view = () => p.evaluate(`({
    at: Math.round(performance.now()), promo: Number(document.querySelector("#subtitle").textContent.match(/(\\d+) składnik/)?.[1] || 0),
    meals: JSON.stringify(JSON.parse(localStorage.getItem("ozp-plan-v1") || "{}").slots),
  })`);
  try {
    await p.goto(`${origin}/index.html`);
    await p.waitFor("document.querySelectorAll('#planDays .meal-row').length > 0", 20000);
    const first = await view();
    if (touch) await p.evaluate("document.querySelector('#openList').click(); document.querySelector('#sheet [data-line]').click(); history.back()");
    if (after) await sleep(Math.max(0, after - first.at));
    const last = await view();
    const done = act ? await p.evaluate(act, true) : null;
    await p.evaluate("document.querySelector('[data-tab=info]').click()");
    const info = await p.evaluate("document.querySelector('#info').innerText");
    await p.evaluate("document.querySelector('[data-tab=deals]').click()");
    const deals = await p.evaluate("document.querySelectorAll('#deals .deal, #deals li, #deals article').length");
    const seen = { first, last, fresh: info.includes("09:31"), asked, deals, done };
    const bad = check(seen);
    // w Chrome nie ma wtyczek telefonu, a przypadek „bez sieci” celowo odrzuca zapytania
    const errors = p.errors.filter((e) => !/Failed to load|ERR_|plugin is not implemented on web/.test(e));
    if (errors.length) bad.push(`błędy: ${errors.join(" | ")}`);
    results.push({ name, bad });
    console.log(`${bad.length ? "BŁĄD" : "OK  "} ${name}: plan po ${first.at} ms, promocje ${first.promo} → ${last.promo}, pobrań ${asked}${bad.length ? `; ${bad.join("; ")}` : ""}`);
  } catch (e) {
    results.push({ name, bad: [String(e)] });
    console.log(`BŁĄD ${name}: ${e.message}`);
  }
  await p.close();
}
const need = (...rules) => rules.filter(([ok]) => !ok).map(([, text]) => text);
const old = offers(-30);

try {
  await Promise.all([
    run("szybka sieć", { after: 1500 }, ({ first, fresh, asked }) =>
      need([first.at < 2500, "za wolno"], [fresh, "brak danych ze strony"], [asked === 3, "zła liczba pobrań"])),
    run("wolna sieć, świeża paczka: plan od razu, dane później", { delay: 4000, after: 6500 }, ({ first, last, fresh, asked }) =>
      need([first.at < 3500, "za wolno"], [fresh, "dane nie weszły"], [first.meals === last.meals, "dania się zmieniły"], [asked === 3, "zła liczba pobrań"])),
    run("wolna sieć, stara paczka: czeka na dane", { shipped: old, delay: 3000, after: 4500 }, ({ first, fresh, asked }) =>
      need([first.at > 2900 && first.at < 5500, "zły moment"], [first.promo > 0, "plan bez promocji"], [fresh, "brak danych ze strony"], [asked === 3, "zła liczba pobrań"])),
    run("bardzo wolna sieć, stara paczka: plan układa się od nowa", { shipped: old, delay: 8500, after: 11000 }, ({ first, last, fresh, asked }) =>
      need([first.at > 5900 && first.at < 8400, "zły moment"], [first.promo === 0 && last.promo > 0, "promocje nie weszły"], [first.meals !== last.meals, "plan ze starych cen"], [fresh, "brak danych ze strony"], [asked === 3, "zła liczba pobrań"])),
    run("to samo, ale plan już ruszony: dania zostają", { shipped: old, delay: 8500, after: 11000, touch: 1 }, ({ first, last, fresh, asked }) =>
      need([first.meals === last.meals, "dania się zmieniły"], [fresh, "brak danych ze strony"], [asked === 3, "zła liczba pobrań"])),
    run("bez sieci", { remote: null, after: 1500 }, ({ first, fresh }) => need([first.at < 2500, "za wolno"], [first.promo > 0, "brak promocji z paczki"], [!fresh, "skąd te dane?"])),
    run("pierwsze pobieranie się urywa: aplikacja próbuje jeszcze raz", { lost: 3, after: 7500 }, ({ first, last, fresh, asked }) =>
      need([first.at < 2500, "za wolno"], [fresh, "dane nie weszły"], [first.meals === last.meals, "dania się zmieniły"], [asked === 6, "zła liczba pobrań"])),
    run("strona z nowszym formatem przepisów", { remote: future, after: 1500 }, ({ first, fresh, deals }) =>
      need([first.promo > 0, "plan bez promocji"], [fresh, "oferty nie weszły"], [deals > 0, "puste Promocje"])),
    run("czcionka telefonu 130%, ekran 360 px", { width: 360, act: `(${bigText})(360)` }, ({ done }) =>
      need([!done.wide.length, `szersze niż ekran: ${done.wide.join(", ")}`], [done.gaps.every((g) => Math.abs(g) < 4), `odstępy pasków: ${done.gaps}`])),
    // panel ustawień jest na górze strony: przycisk z nagłówka ma go pokazać także z połowy planu, a „Gotowe” wrócić na początek
    run("przycisk ustawień z połowy planu", { act: `(async () => {
      const wait = () => new Promise((r) => setTimeout(r, 120)), tap = (s) => document.querySelector(s).click(), out = [];
      const note = () => out.push(Math.round(scrollY) + (document.querySelector("#filters").hidden ? " zamknięty" : " otwarty"));
      for (const [y, button] of [[600, "#filtersBtn"], [2000, "#filtersBtn"], [900, "#filtersDone"]]) { scrollTo(0, y); await wait(); tap(button); await wait(); note(); }
      tap("#filtersBtn"); await wait(); tap("#filtersBtn"); await wait(); note();
      return out.join(", ");
    })()` }, ({ done }) => need([done === "0 otwarty, 0 otwarty, 0 zamknięty, 0 zamknięty", done])),
    // okno listy przykrywa całą stronę: komunikat musi być w nim, nie pod spodem
    run("potwierdzenie kopiowania widać nad listą", { act: `(async () => {
      document.querySelector("#openList").click(); await new Promise((r) => setTimeout(r, 200));
      const focus = document.activeElement.id;
      [...document.querySelectorAll("#sheet button")].find((b) => /Kopiuj/.test(b.innerText)).click(); await new Promise((r) => setTimeout(r, 300));
      const t = document.querySelector("#toast"), r = t.getBoundingClientRect();
      const seen = !t.hidden && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === t, text = t.textContent;
      history.back(); await new Promise((r) => setTimeout(r, 200));
      document.querySelector("#resetFiltersPanel").click();
      return { seen, text, focus, later: document.querySelector("#toast").checkVisibility() };
    })()` }, ({ done }) => need([done.focus === "sheetTitle", `fokus po otwarciu listy: ${done.focus}`], [done.seen, "komunikat jest zasłonięty"], [/Skopiowano/.test(done.text), done.text], [done.later, "po zamknięciu listy brak komunikatów"])),
    // użytkownik zgadza się po 850 ms, a przełączniki są klikane co 100 ms: żaden nie może zniknąć
    run("przypomnienia: trzy przełączniki szybko po kolei", { phone: {}, act: `(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector("#filtersBtn").click();
      for (const id of ["zakupy", "rano", "koniec"]) { document.querySelector("[data-rem=" + id + "]").click(); await wait(100); }
      await wait(2500);
      return { on: [...document.querySelectorAll("[data-rem]")].filter((x) => x.checked).length, cfg: phone.store["ozp-przypomnienia-v1"], ids: [...phone.pending.keys()] };
    })()` }, ({ done }) => {
      const cfg = JSON.parse(done.cfg || "{}");
      return need([done.on === 3, `włączone ${done.on} z 3`], [cfg.zakupy && cfg.rano && cfg.koniec, `zapisane: ${done.cfg}`],
        [done.ids.includes(300) && done.ids.filter((x) => x >= 200 && x < 300).length >= 2, `zaplanowane: ${done.ids}`]);
    }),
    // plan jest układany tuż po odmowie, więc planowanie powiadomień trafia w drugie okno z pytaniem
    // („Co dziś w planie”, bo „W dniu zakupów” po godzinie 15 nie ma już czego zaplanować na dziś)
    run("przypomnienia: odmowa, a zaraz potem zgoda", { phone: { answers: ["prompt-with-rationale", "granted"], dialog: 1500 }, act: `(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)), box = () => document.querySelector("[data-rem=rano]");
      document.querySelector("#filtersBtn").click();
      box().click();
      for (let i = 0; i < 80 && box().checked; i++) await wait(50);
      const refused = !box().checked, why = document.querySelector("#toast").textContent;
      box().click();
      await wait(4000);
      return { refused, why, on: box().checked, ids: [...phone.pending.keys()] };
    })()` }, ({ done }) => need([done.refused && /włącz powiadomienia/.test(done.why), `po odmowie: ${done.refused}, ${done.why}`],
      [done.on, "przełącznik wyłączony mimo zgody"], [done.ids.length > 0, "nic nie zaplanowane"])),
    run("przypomnienia przeniesione na nowy telefon: zgoda na nowo", {
      phone: { dialog: 2000, settings: { "ozp-przypomnienia-v1": JSON.stringify({ zakupy: true, rano: true, koniec: true }) } }, act: `(async () => {
        document.querySelector("#filtersBtn").click();
        await new Promise((r) => setTimeout(r, 4500));
        return { on: [...document.querySelectorAll("[data-rem]")].filter((x) => x.checked).length, ids: [...phone.pending.keys()] };
      })()` }, ({ done }) => need([done.on === 3, `włączone ${done.on} z 3`], [done.ids.includes(300) && done.ids.length >= 3, `zaplanowane: ${done.ids}`])),
    run("link dotknięty dwa razy otwiera jedno okno nad aplikacją", { phone: {}, act: `(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      document.querySelector("[data-tab=info]").click(); await wait(200);
      const a = document.querySelector('#info a[href$="prywatnosc.html"]');
      a.click(); await wait(150); a.click(); await wait(1200);
      const once = phone.opened.length;
      a.click(); await wait(200);
      return { once, again: phone.opened.length, outside: phone.outside };
    })()` }, ({ done }) => need([done.once === 1, `otwarte okna: ${done.once}`], [done.again === 2, "po chwili link już nie działa"],
      [!done.outside.length, `w osobnej przeglądarce: ${done.outside}`])),
    // aplikacja zamknięta tuż po zmianie: strona ma stary zapis, ustawienia telefonu nowy
    run("nowszy zapis w ustawieniach telefonu wygrywa", {
      phone: { settings: { "ozp-prefs-v1": JSON.stringify({ days: 5, servings: 4 }) }, page: { "ozp-prefs-v1": JSON.stringify({ days: 1, servings: 1 }) } },
      act: "({ days: new Set(Object.keys(JSON.parse(localStorage.getItem('ozp-plan-v1')).slots).map((k) => k.split('|')[0])).size, servings: JSON.parse(localStorage.getItem('ozp-prefs-v1')).servings })",
    }, ({ done }) => need([done.days === 5, `dni planu: ${done.days}`], [done.servings === 4, `porcje: ${done.servings}`])),
  ]);
} finally {
  await c.close();
  servers.forEach((s) => s.close());
}
const bad = results.filter((r) => r.bad.length).length;
console.log(`\npaczka: ${results.length - bad} z ${results.length} przypadków przeszło`);
process.exit(bad ? 1 : 0);
