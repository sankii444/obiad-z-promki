// Część natywna aplikacji na iPhone'a i Androida. Skrypt skrypty/zbuduj_www.mjs wkłada ten plik w miejsce
// app/platform.js (te same funkcje, wersja dla strony). Wtyczki Capacitora: ../package.json.
import { Capacitor, registerPlugin } from "./vendor/capacitor-core.js";
import { STORES, fmtPLN } from "./engine.js";
import { clean, reminders } from "./przypomnienia.js";

export const API = 14;
export const NATIVE = true;
const SITE = "https://sankii444.github.io/obiad-z-promki/"; // stąd świeże oferty; tu też prowadzą linki z przepisów
// Tyle czekamy na sieć, zanim pokażemy dane z telefonu. Świeże (do 3 dni, promocje trwają zwykle tydzień) widać prawie
// od razu; na stare, np. z paczki sprzed miesiąca, nie ma sensu patrzeć, póki jest szansa na nowe.
const FRESH_HOURS = 72, WAIT_FRESH_MS = 1200, WAIT_STALE_MS = 6000;

const App = registerPlugin("App");
const Share = registerPlugin("Share");
const Browser = registerPlugin("Browser");
const Haptics = registerPlugin("Haptics");
const Preferences = registerPlugin("Preferences");
const Notifications = registerPlugin("LocalNotifications");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = () => {};

// ------------------------------------------------------------------ ustawienia
// Strona utrwala swoją pamięć (localStorage) z opóźnieniem, a telefon może ją wyczyścić, gdy brakuje miejsca. Każdy zapis
// trafia więc też do ustawień aplikacji (Preferences), które system utrwala najpóźniej przy wyjściu z aplikacji. Przy
// starcie to one decydują: oddajemy je stronie, zanim app.js odczyta ustawienia (import czeka na ten plik).
const REM_KEY = "ozp-przypomnienia-v1";
const KEYS = ["ozp-prefs-v1", "ozp-plan-v1", "ozp-fav-v1", REM_KEY];
let early = true; // spóźniona odpowiedź nie może nadpisać tego, co aplikacja zdążyła już zmienić
const restore = async (key) => {
  const { value } = await Preferences.get({ key });
  if (early && value !== null && value !== localStorage.getItem(key)) localStorage.setItem(key, value);
};
await Promise.race([Promise.all(KEYS.map(restore)), sleep(1500)]).catch(quiet);
early = false;

export const saved = (key, value) => { Preferences.set({ key, value }).catch(quiet); };

// ------------------------------------------------------------------ wielkość tekstu
// Android sam powiększa tekst strony razem z czcionką telefonu, iPhone nie. Tam mierzymy systemową czcionkę (zwykłe
// ustawienie to 17 px) i w tej samej proporcji powiększamy tekst aplikacji, do 200%. Zmiana w telefonie działa od razu.
if (Capacitor.getPlatform() === "ios") {
  const probe = document.createElement("span");
  probe.textContent = "a";
  probe.ariaHidden = "true";
  probe.style.cssText = "position: absolute; visibility: hidden; font: -apple-system-body; -webkit-text-size-adjust: 100%";
  document.body.append(probe);
  const fit = () => {
    const scale = Math.min(2, Math.max(0.85, parseFloat(getComputedStyle(probe).fontSize) / 17 || 1));
    document.documentElement.style.setProperty("-webkit-text-size-adjust", `${Math.round(scale * 100)}%`);
  };
  fit();
  new ResizeObserver(fit).observe(probe);
}

// ------------------------------------------------------------------ dane
// Paczka ma komplet danych z dnia budowania, więc aplikacja działa od pierwszego uruchomienia bez internetu.
// Codziennie świeże oferty (i nowe przepisy, jeśli ta wersja aplikacji je rozumie) pobieramy ze strony.
const NAMES = ["recipes", "ingredients", "offers"];
const json = (url, opts) => fetch(url, opts).then((r) => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); });

const db = () => new Promise((ok, no) => {
  const r = indexedDB.open("ozp", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("pliki");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function store(mode, run) {
  const base = await db();
  try {
    return await new Promise((ok, no) => {
      const t = base.transaction("pliki", mode);
      const q = run(t.objectStore("pliki"));
      t.oncomplete = () => ok(q.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  } finally { base.close(); }
}

/** Czy przepisy i składniki pasują do tej wersji aplikacji (strona może mieć już nowsze). */
function fits([rec, ing], versions) {
  if (rec?.version !== versions.recipes || ing?.version !== versions.ingredients) return false;
  const known = new Set(ing.items.map((i) => i.id));
  return rec.recipes.length > 0 && rec.recipes.every((r) => r.ingredients.every((x) => known.has(x.id)));
}

/** Dane z telefonu: z ostatniego pobrania albo z paczki, zależnie od tego, które oferty są nowsze. */
async function localSet(versions) {
  const [shipped, last] = await Promise.all([
    Promise.all(NAMES.map((n) => json(`data/${n}.json`))),
    store("readonly", (s) => s.get("dane")).catch(() => null),
  ]);
  if (!last || String(last[2]?.generated_at || "") <= String(shipped[2].generated_at || "")) return shipped;
  return fits(last, versions) ? last : [shipped[0], shipped[1], last[2]];
}

async function download(versions) {
  const got = await Promise.all(NAMES.map((n) => json(`${SITE}data/${n}.json`, { cache: "no-cache", signal: AbortSignal.timeout(30000) })));
  if (!Array.isArray(got[2]?.offers)) throw new Error("offers.json");
  const set = fits(got, versions) ? got : [...(await localSet(versions)).slice(0, 2), got[2]];
  store("readwrite", (s) => s.put(set, "dane")).catch(quiet);
  return set;
}

let round = 0; // numer wczytywania: nowsze przerywa powtórki poprzedniego
/**
 * Kolejne próby po nieudanym pobieraniu: po 5, 10, 20, 40 i dalej co 60 s, gdy aplikację widać. Słaby zasięg potrafi
 * urwać pierwszą, a o tym, że internet wrócił (zdarzenie „online”), telefon nie zawsze mówi stronie.
 */
async function again(versions) {
  const mine = round;
  for (let wait = 5000; ; wait = Math.min(2 * wait, 60000)) {
    await sleep(wait);
    if (mine !== round) throw new Error("trwa nowsze wczytywanie");
    const set = document.hidden ? null : await download(versions).catch(() => null);
    if (set) return set;
  }
}

/** Co odróżnia zestawy danych: czas odczytu gazetek, data składników i liczba przepisów. */
const stamp = ([rec, ing, off]) => `${off.generated_at}|${ing.updated}|${rec.recipes.length}`;
let late = null; // { set, at }: dane, które dotarły po czasie; odbiera je najbliższe loadFiles, bez drugiego pobierania

export async function loadFiles(versions) {
  if (late && Date.now() - late.at < 60000) {
    const { set } = late;
    late = null;
    return set;
  }
  round += 1;
  const first = download(versions), net = first.catch(() => again(versions));
  net.catch(quiet);
  const local = await localSet(versions).catch(() => null);
  const stale = !(Date.now() - Date.parse(local?.[2].generated_at) < FRESH_HOURS * 36e5);
  const quick = await Promise.race([first, sleep(stale ? WAIT_STALE_MS : WAIT_FRESH_MS)]).catch(() => null);
  if (quick || !local) return quick || first;
  net.then((set) => {
    if (stamp(set) === stamp(local)) return;
    late = { set, at: Date.now() };
    dispatchEvent(new CustomEvent("ozp-dane", { detail: { stale } })); // app.js odświeży widok
  }, quiet);
  return local;
}

// ------------------------------------------------------------------ drobiazgi
export const shareBase = () => SITE;
export const page = (name) => SITE + name;
let version = "";
App.getInfo().then((i) => { version = `Wersja ${i.version} (${i.build})`; }).catch(quiet);
export const versionText = () => version;

export async function share({ title, text, url }) {
  await Share.share({ title, text, url, dialogTitle: title }).catch(quiet); // zamknięcie okna bez wysłania to nie błąd
  return true;
}
export const tap = () => { Haptics.impact({ style: "LIGHT" }).catch(quiet); };

// ------------------------------------------------------------------ przypomnienia
const CHANNEL = "plan"; // kategoria powiadomień w ustawieniach Androida
const names = { store: (id) => STORES[id]?.name || id, money: fmtPLN };
let cfg = clean(read(REM_KEY));
let denied = false;
let toast = quiet;
let last = null; // ostatni plan z app.js
let timer = 0;
let sent = null; // co już czeka w systemie
let queue = Promise.resolve();

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

export function planChanged(plan, checked) {
  last = { plan, checked };
  clearTimeout(timer);
  timer = setTimeout(() => { queue = queue.then(sync).catch(quiet); }, 600);
}

/** Ustawia w systemie powiadomienia dla bieżącego planu (stare kasuje); bez zmian nic nie robi. */
async function sync() {
  if (!last) return;
  const list = reminders(last.plan, last.checked, cfg, names);
  const sig = JSON.stringify(list);
  if (sig === sent) return;
  // Bez zgody nie planujemy: wtyczka sama by o nią zapytała, a gdy nasze pytanie jest jeszcze na ekranie, Android myli
  // odpowiedzi i przełącznik gaśnie mimo „Zezwól”. Po zgodzie plan przychodzi tu jeszcze raz.
  if (list.length && (await Notifications.checkPermissions()).display !== "granted") return;
  const { notifications } = await Notifications.getPending();
  if (notifications.length) await Notifications.cancel({ notifications: notifications.map(({ id }) => ({ id })) });
  if (list.length) {
    // isExactNotification: domyślne true na Androidzie 12+ nic nie planuje, tylko otwiera systemowe „Alarmy i przypomnienia”
    // (o dokładne budziki nie prosimy, patrz AndroidManifest.xml). Z false system pokazuje przypomnienie do godziny później.
    await Notifications.schedule({ notifications: list.map((n) => ({
      id: n.id, title: n.title, body: n.body, largeBody: n.body, channelId: CHANNEL, extra: { open: n.open },
      schedule: { at: new Date(n.at), allowWhileIdle: true }, isExactNotification: false,
    })) });
  }
  sent = sig;
}

let asking = null;
/** Zgoda na powiadomienia. Pytamy raz naraz: na drugie pytanie, zadane w trakcie, Android odpowiada od razu odmową. */
const allowed = () => (asking ??= ask().finally(() => { asking = null; }));
async function ask() {
  let { display } = await Notifications.checkPermissions();
  if (display.startsWith("prompt")) ({ display } = await Notifications.requestPermissions());
  denied = display !== "granted";
  return !denied;
}

const ROWS = [
  ["zakupy", "W dniu zakupów", "sklepy, liczba rzeczy i kwota", "hZakupy"],
  ["rano", "Co dziś w planie", "śniadanie, obiad i kolacja", "hRano"],
  ["koniec", "Gdy plan się kończy", "żeby ułożyć kolejny z nowych promocji", ""],
];
/** Wiersz „Przypomnienia” w ustawieniach planu. */
export function settings(el) {
  if (!el) return;
  el.hidden = false;
  el.innerHTML = `<span class="f-label">Przypomnienia</span>${ROWS.map(([id, name, note, h]) => `<div class="rem">
    <label class="switch"><input type="checkbox" data-rem="${id}" ${cfg[id] ? "checked" : ""}><span class="track"><span class="thumb"></span></span>
      <span>${name}<br><small>${note}</small></span></label>
    ${h ? `<input type="time" data-rem-h="${h}" value="${cfg[h]}" aria-label="Godzina: ${name.toLowerCase()}" ${cfg[id] ? "" : "hidden"}>` : ""}</div>`).join("")}
    ${denied ? `<small class="f-hint">Powiadomienia są wyłączone w ustawieniach telefonu. Włącz je dla aplikacji Obiad z Promki.</small>` : ""}`;
  if (el.dataset.on) return;
  el.dataset.on = "1";
  el.addEventListener("change", async (e) => {
    const { rem, remH } = e.target.dataset;
    if (rem) {
      const want = e.target.checked;
      cfg = clean({ ...cfg, [rem]: want }); // od razu: zanim przyjdzie odpowiedź o zgodzie, może się zmienić inny przełącznik
      if (want && !(await allowed().catch(() => false))) {
        cfg = clean({ ...cfg, [rem]: false });
        toast("Najpierw włącz powiadomienia w ustawieniach telefonu");
      }
    } else if (remH) cfg = clean({ ...cfg, [remH]: e.target.value });
    else return;
    const value = JSON.stringify(cfg);
    try { localStorage.setItem(REM_KEY, value); } catch { /* pełna pamięć: zostaje kopia w ustawieniach aplikacji */ }
    saved(REM_KEY, value);
    settings(el);
    if (last) planChanged(last.plan, last.checked);
  });
}

// ------------------------------------------------------------------ start
export function start(app) {
  toast = app.toast;
  const android = Capacitor.getPlatform() === "android";
  if (android) {
    App.addListener("backButton", () => { if (!app.back()) App.minimizeApp(); });
    Notifications.createChannel({ id: CHANNEL, name: "Plan i zakupy", description: "Dzień zakupów, posiłki na dziś i koniec planu", importance: 3 }).catch(quiet);
  }
  // skróty z ikony: obiadzpromki://lista, obiadzpromki://promocje
  const openUrl = (url) => { const m = /^obiadzpromki:\/\/([a-z]+)/.exec(url || ""); if (m) app.open(m[1]); };
  App.addListener("appUrlOpen", ({ url }) => openUrl(url));
  // aplikacja uruchomiona skrótem: na iPhonie adres przychodzi przed startem wtyczki, więc trzeba o niego zapytać
  // (raz na uruchomienie; po przeładowaniu strony lista nie ma się otwierać drugi raz)
  if (!sessionStorage.getItem("ozp-start")) {
    sessionStorage.setItem("ozp-start", "1");
    App.getLaunchUrl().then((r) => openUrl(r?.url)).catch(quiet);
  }
  Notifications.addListener("localNotificationActionPerformed", ({ notification }) => app.open(notification?.extra?.open || "plan"));
  // przypomnienia włączone, np. przywrócone na nowym telefonie: tam zgodę trzeba wyrazić jeszcze raz
  if (cfg.zakupy || cfg.rano || cfg.koniec) allowed().then((ok) => { if (ok && last) planChanged(last.plan, last.checked); }).catch(quiet);
  // gazetki i strony pomocy otwieramy w oknie nad aplikacją (z przyciskiem zamknięcia), nie w osobnej przeglądarce;
  // drugie dotknięcie z rozpędu pomijamy: iPhone je odrzuca i wtedy otworzyłaby się właśnie osobna
  let opened = -1000;
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.('a[target="_blank"]');
    if (!a) return;
    e.preventDefault();
    if (e.timeStamp - opened < 1000) return;
    opened = e.timeStamp;
    Browser.open({ url: a.href }).catch(() => window.open(a.href, "_blank"));
  }, true);
}
