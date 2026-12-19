// Paczka www w zwykłym Chrome, bez telefonu: jak aplikacja startuje przy szybkiej, wolnej i żadnej sieci.
// Użycie (w folderze mobile): node skrypty/zbuduj_www.mjs && node testy/paczka.mjs
// Stronę z danymi (github.io) udaje ten skrypt, więc test nie zależy od internetu ani od dzisiejszych gazetek.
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

const c = await chrome();
const servers = [];
const results = [];
let port = 8820;
/** Osobny port = osobna pamięć przeglądarki dla każdego przypadku. */
async function run(name, { shipped = offers(0, "09:30"), remote = site(), delay = 40, touch = 0, after = 0 }, check) {
  const origin = `http://127.0.0.1:${port}`;
  const srv = http.createServer((q, r) => {
    const path = new URL(q.url, origin).pathname.replace(/\/$/, "/index.html");
    const file = join(WWW, path);
    if (path !== "/data/offers.json" && !existsSync(file)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
    r.end(path === "/data/offers.json" ? JSON.stringify(shipped) : readFileSync(file));
  }).listen(port++, "127.0.0.1");
  servers.push(srv);
  const p = await c.page({ width: 402, height: 874, mobile: true, window: true });
  let asked = 0;
  await p.cmd("Fetch.enable", { patterns: [{ urlPattern: "https://sankii444.github.io/*" }] });
  p.on("Fetch.requestPaused", async ({ requestId, request }) => {
    asked += 1;
    if (!remote) return p.cmd("Fetch.failRequest", { requestId, errorReason: "InternetDisconnected" });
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
    await p.evaluate("document.querySelector('[data-tab=info]').click()");
    const info = await p.evaluate("document.querySelector('#info').innerText");
    await p.evaluate("document.querySelector('[data-tab=deals]').click()");
    const deals = await p.evaluate("document.querySelectorAll('#deals .deal, #deals li, #deals article').length");
    const seen = { first, last, fresh: info.includes("09:31"), asked, deals };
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
    run("strona z nowszym formatem przepisów", { remote: future, after: 1500 }, ({ first, fresh, deals }) =>
      need([first.promo > 0, "plan bez promocji"], [fresh, "oferty nie weszły"], [deals > 0, "puste Promocje"])),
  ]);
} finally {
  await c.close();
  servers.forEach((s) => s.close());
}
const bad = results.filter((r) => r.bad.length).length;
console.log(`\npaczka: ${results.length - bad} z ${results.length} przypadków przeszło`);
process.exit(bad ? 1 : 0);
