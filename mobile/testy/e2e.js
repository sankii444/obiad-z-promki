// Test w symulatorze iPhone'a i emulatorze Androida: przechodzi przez aplikację, sprawdza część natywną i prosi
// serwer testu (serwer.mjs) o zrzuty ekranu. Trafia tylko do paczki budowanej z --test, nigdy do sklepu.
import { Capacitor, registerPlugin } from "./vendor/capacitor-core.js";

const HOST = "http://127.0.0.1:8099";
const post = (path, body = {}) => fetch(HOST + path, { method: "POST", body: JSON.stringify(body) }).then((r) => r.text());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
async function until(what, fn, ms = 25000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`nie doczekano się: ${what}`);
    await sleep(100);
  }
}
/** Jedno sprawdzenie; zawieszone (np. wtyczka nie odpowiada) jest błędem po limicie, a test idzie dalej. */
async function check(name, fn) {
  const t = performance.now(), took = () => Math.round(performance.now() - t);
  const limit = new Promise((_, stop) => setTimeout(() => stop(new Error(`brak odpowiedzi przez ${CHECK_LIMIT / 1000} s`)), CHECK_LIMIT));
  try { const info = String((await Promise.race([fn(), limit])) ?? ""); await post("/wynik", { name, ok: true, info, ms: took() }); }
  catch (e) { await post("/wynik", { name, ok: false, info: String(e?.message || e), ms: took() }); }
}
// symulator potrafi robić zrzut prawie minutę, a tyle WebView czeka na odpowiedź: dlatego pytamy, czy już gotowy
const snap = async (name) => { await post(`/zrzut/${name}`); while ((await post("/gotowe")) !== "tak") await sleep(200); };
const shot = async (name) => { document.activeElement?.blur(); await sleep(android ? 1200 : 500); await snap(name); };
const act = (name) => post(`/akcja/${name}`);
const must = (cond, msg) => { if (!cond) throw new Error(msg); };
const tab = async (id) => { $(`[data-tab=${id}]`).click(); await sleep(300); };
const rows = () => $$("#planDays .meal-row").length;
/** Dane pobrane ze strony, w pamięci telefonu (IndexedDB, jak w platform.js). */
const stored = (mode, run) => new Promise((ok) => {
  const r = indexedDB.open("ozp", 1);
  r.onerror = () => ok(null);
  r.onsuccess = () => {
    if (!r.result.objectStoreNames.contains("pliki")) { r.result.close(); return ok(null); }
    const q = run(r.result.transaction("pliki", mode).objectStore("pliki"));
    q.onsuccess = () => { r.result.close(); ok(q.result); };
    q.onerror = () => { r.result.close(); ok(null); };
  };
});
/** Czeka na pobrane dane; pierwsze pobieranie może się urwać po 30 s, aplikacja próbuje wtedy dalej, najrzadziej co minutę. */
async function downloaded() {
  const times = () => performance.getEntriesByType("resource").filter((r) => r.name.startsWith("https://sankii444.github.io/"))
    .map((r) => `${Math.round(r.startTime)}+${Math.round(r.duration)}`).join(", ") || "brak";
  const set = await until("zapis danych", () => stored("readonly", (s) => s.get("dane")), android ? 80000 : 150000)
    .catch((e) => { throw new Error(`${e.message}; pobieranie (start + czas, ms): ${times()}`); });
  return `${set[0].recipes.length} przepisów, ${set[2].offers.length} ofert z ${set[2].generated_at}; pobieranie (start + czas, ms): ${times()}`;
}

const Preferences = registerPlugin("Preferences");
const Notifications = registerPlugin("LocalNotifications");
const android = Capacitor.getPlatform() === "android";
const CHECK_LIMIT = android ? 90000 : 300000; // symulator iPhone'a na GitHubie potrafi stanąć na kilka minut
// etap testu jest w ustawieniach aplikacji, bo ma przetrwać zamknięcie i ponowne uruchomienie
const stage = Number((await Preferences.get({ key: "e2e" })).value || 0);
const next = async (n, how) => {
  await Preferences.set({ key: "e2e", value: String(n) });
  if (!how) location.reload();
  else await act(how); // serwer testu zamyka aplikację i uruchamia ją od nowa
  await new Promise(() => {});
};

/** Lista zdarzeń wtyczki, uzupełniana od tej chwili, np. „pause”, gdy aplikację przykryje inne okno. */
async function watch(plugin, ...events) {
  const seen = [];
  for (const e of events) await registerPlugin(plugin).addListener(e, () => seen.push(e));
  return seen;
}
/** Włącza trzy przypomnienia i czeka, aż system je zaplanuje. */
async function remind() {
  // szybko, jeden po drugim: sprawdzanie zgody nie może zgubić przełącznika włączonego chwilę wcześniej
  for (const id of ["zakupy", "rano", "koniec"]) {
    const box = $(`[data-rem=${id}]`);
    if (!box.checked) box.click();
    await sleep(150);
  }
  const list = await until("zaplanowane powiadomienia (poranne i o końcu planu)", async () => {
    const { notifications: n } = await Notifications.getPending();
    return n.some((x) => x.id === 300) && n.some((x) => x.id >= 200 && x.id < 300) && n;
  }, android ? 15000 : 60000);
  must($$("[data-rem]").every((x) => x.checked), "przełącznik sam się wyłączył");
  return list.map((n) => `${n.id} ${n.schedule?.at || ""} ${n.title}: ${n.body.replaceAll("\n", " / ")}`).join(" || ");
}
/** Próbne powiadomienie za kilka sekund, takie jak przypomnienie o zakupach. */
const probe = (after) => Notifications.schedule({ notifications: [{
  id: 900, title: "Dziś zakupy", body: "Test: lista czeka w aplikacji.", channelId: "plan", extra: { open: "lista" },
  schedule: { at: new Date(Date.now() + after), allowWhileIdle: true }, isExactNotification: false,
}] });
async function arrives(after) {
  const t = Date.now();
  let seen = false;
  await Notifications.addListener("localNotificationReceived", () => { seen = true; });
  await probe(after);
  const listed = async () => (await Notifications.getDeliveredNotifications()).notifications.some((n) => n.id === 900);
  await until("powiadomienie", async () => (await listed()) || (!android && seen), 60000);
  const info = `po ${Date.now() - t} ms od zaplanowania na za ${after / 1000} s`;
  return android ? info : `${info}; w Centrum powiadomień: ${(await listed()) ? "tak" : "nie"}`;
}

async function online() {
  await check("pierwszy start", async () => {
    await until("plan", rows);
    return `plan po ${Math.round(performance.now())} ms, ${$("#subtitle").textContent}`;
  });
  await shot("1-plan");
  await check("część natywna", () => {
    must(Capacitor.isNativePlatform(), "to nie jest aplikacja natywna");
    const missing = ["App", "Share", "Browser", "Haptics", "Preferences", "LocalNotifications"].filter((p) => !Capacitor.isPluginAvailable(p));
    must(!missing.length, `brak wtyczek: ${missing}`);
    must(navigator.language.startsWith("pl"), `telefon testowy nie jest po polsku: ${navigator.language}`);
    return `${Capacitor.getPlatform()}, ${navigator.userAgent.match(/(Chrome|Version)\/[\d.]+|OS [\d_]+/g)}, ${new Date(2026, 11, 19, 15).toLocaleTimeString([], { timeStyle: "short" })}`;
  });
  await check("świeże dane ze strony w pamięci telefonu", downloaded);
  await check("marginesy ekranu", () => {
    const d = document.createElement("div");
    d.style.cssText = "position:fixed;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)";
    document.body.append(d);
    const s = getComputedStyle(d), top = s.paddingTop, bottom = s.paddingBottom;
    d.remove();
    const bar = $(".tabbar").getBoundingClientRect(), brand = $(".brand").getBoundingClientRect();
    must(bar.bottom <= innerHeight - parseFloat(bottom), `pasek zakładek pod krawędzią: ${bar.bottom} > ${innerHeight} - ${bottom}`);
    must(brand.top >= parseFloat(top), "nagłówek pod paskiem stanu");
    must(document.documentElement.scrollWidth <= innerWidth, `strona szersza niż ekran: ${document.documentElement.scrollWidth} > ${innerWidth}`);
    return `ekran ${innerWidth}×${innerHeight} @${devicePixelRatio}, góra ${top}, dół ${bottom}`;
  });
  await check("lista zakupów i zapis w ustawieniach aplikacji", async () => {
    $("#openList").click();
    await until("lista", () => $("#sheet").open);
    const boxes = $$("#sheet [data-line]");
    must(boxes.length, "pusta lista");
    boxes[0].click();
    const { value } = await until("kopia planu", async () => {
      const r = await Preferences.get({ key: "ozp-plan-v1" });
      return r.value && Object.keys(JSON.parse(r.value).checked).length ? r : null;
    }, 5000);
    return `${boxes.length} rzeczy, ${$("#listCount").textContent}, kopia ${value.length} B`;
  });
  await shot("2-lista");
  await check("kopiowanie listy", async () => {
    // system pozwala kopiować tylko po dotknięciu: Android dostaje prawdziwy klawisz, a na iPhonie liczy się jako
    // dotknięcie wszystko, co dzieje się tuż po odpowiedzi wtyczki
    for (let i = 0; android && i < 3 && $("#toast").hidden; i++) { $("#copyList").focus(); await act("enter"); await sleep(700); }
    if (!android) { await Preferences.get({ key: "e2e" }); $("#copyList").click(); }
    await until("komunikat", () => !$("#toast").hidden, 3000);
    const box = $("#toast").getBoundingClientRect(), msg = $("#toast").textContent;
    must(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === $("#toast"), "komunikat jest zasłonięty");
    must(msg === "Skopiowano listę zakupów", msg);
    if (android) { await snap("13-schowek"); return `${msg}; podgląd schowka na zrzucie`; }
    const clip = await act("schowek");
    must(/Plan [\s\S]+Obiad z Promki/.test(clip), `${msg}, a w schowku: ${clip.slice(0, 80) || "nic"}`);
    return `${msg}, ${clip.split("\n").length} wierszy w schowku`;
  });
  await check("„Wstecz” zamyka listę", async () => {
    if (android) await act("wstecz"); else history.back();
    await until("zamknięta lista", () => !$("#sheet").open, 5000);
  });
  await check("przepisy i ulubione", async () => {
    await tab("recipes");
    const row = await until("przepisy", () => $("#list .meal-row"));
    row.click();
    const fav = await until("przycisk ulubionych", () => $("#list [data-fav]"), 5000);
    fav.click();
    await until("kopia ulubionych", async () => JSON.parse((await Preferences.get({ key: "ozp-fav-v1" })).value || "[]").length, 5000);
    return `${$("#countInfo").textContent}; ulubione: ${localStorage.getItem("ozp-fav-v1")}`;
  });
  await shot("3-przepisy");
  await check("promocje", async () => { await tab("deals"); return $("#deals").innerText.split("\n").slice(0, 3).join(" | "); });
  await shot("4-promocje");
  await check("„Wstecz” wraca do planu", async () => {
    if (!android) return "tylko Android";
    await act("wstecz");
    await until("zakładka Plan", () => !$("#view-plan").hidden, 5000);
  });
  await check("informacje", async () => {
    await tab("info");
    const t = $("#info").innerText;
    must(/Wersja \d+\.\d+\.\d+ \(\d+\)/.test(t), "brak numeru wersji");
    must(!/Safari|Chrome/.test(t), "tekst o instalacji ze strony");
    return t.match(/Wersja .*/)[0];
  });
  await check("polityka prywatności w oknie nad aplikacją", async () => {
    const page = await watch("Browser", "browserPageLoaded"), app = await watch("App", "pause", "resume");
    const start = Date.now(), times = [], mark = (what) => times.push(`${what} ${((Date.now() - start) / 1000).toFixed(1)} s`);
    $('#info a[href$="prywatnosc.html"]').click();
    if (android) await until("okno nad aplikacją", () => app.includes("pause"), 20000);
    const loaded = await until("wczytana strona", () => page.length, android ? 20000 : 60000).catch((e) => { if (!android) throw e; });
    mark(loaded ? "strona wczytana" : "okno otwarte, strona do obejrzenia na zrzucie");
    await sleep(2000);
    await snap("14-prywatnosc");
    mark("zrzut");
    const back = () => app.includes("resume");
    // pierwsze „Wstecz” zamyka czasem tylko jednorazową podpowiedź Chrome'a
    for (let i = 0; android && i < 3 && !back(); i++) { await act("wstecz"); await until("", back, 6000).catch(() => {}); }
    if (android) must(back(), "„Wstecz” nie wraca do aplikacji");
    else await registerPlugin("Browser").close();
    mark("powrót");
    must(!$("#view-info").hidden, "po powrocie inna zakładka");
    return times.join(", "); // symulator iPhone'a pierwsze okno Safari otwiera nawet kilka minut
  });
  await check("zgoda na powiadomienia", async () => {
    await tab("plan");
    $("#filtersBtn").click();
    $("#nativeRow").scrollIntoView({ block: "center" });
    const consent = async () => (await Notifications.checkPermissions()).display;
    const before = await consent();
    must(before === "prompt", `przed włączeniem przypomnień: ${before}`);
    if (!android) return "aplikacja nie pyta przed włączeniem przypomnień";
    // prawdziwe okno systemu: najpierw odmowa, potem zgoda
    const box = () => $("[data-rem=zakupy]");
    box().click();
    await sleep(2500);
    await snap("15-zgoda");
    await act("odmow");
    await until("wyłączony przełącznik po odmowie", () => !box().checked, 10000);
    const why = `${$("#toast").textContent} | ${$("#nativeRow .f-hint")?.textContent}`;
    must(/włącz powiadomienia.*wyłączone w ustawieniach telefonu/i.test(why), `po odmowie: ${why}`);
    box().click();
    await act("zezwol");
    await until("zgoda", async () => (await consent()) === "granted", 10000);
    await sleep(500);
    must(box().checked, "przełącznik wyłączony mimo zgody");
    return "odmowa wyłącza przełącznik i mówi dlaczego, zgoda go włącza";
  });
  if (android) await check("przypomnienia", remind);
  await shot("5-przypomnienia");
  if (android) {
    await check("powiadomienie przychodzi", async () => {
      const info = await arrives(3000);
      await act("powiadomienia");
      await sleep(4000); // powolny emulator rysuje nowe powiadomienie na pasku dopiero po chwili
      await snap("6-powiadomienie");
      return info;
    });
    await check("dotknięte powiadomienie otwiera listę", async () => {
      await act("dotknij");
      await until("lista", () => $("#sheet").open, 15000);
      history.back();
      await until("zamknięta lista", () => !$("#sheet").open, 5000);
    });
    await act("zwin");
  }
  $("#filtersDone").click();
  // symulator pyta o zgodę na otwarcie adresu z zewnątrz, więc na iPhonie skrót sprawdza tylko zimny start (niżej)
  if (android) await check("skrót z ikony otwiera listę", async () => {
    await tab("recipes");
    await act("lista");
    await until("lista", () => $("#sheet").open, 10000);
    history.back();
    await until("zamknięta lista", () => !$("#sheet").open, 5000);
  });
  await check("tryb ciemny", async () => {
    await act("ciemny");
    await until("ciemny motyw", () => matchMedia("(prefers-color-scheme: dark)").matches, 10000);
    window.scrollTo(0, 0);
    await shot("7-ciemny");
    await act("jasny");
    await until("jasny motyw", () => !matchMedia("(prefers-color-scheme: dark)").matches, 10000);
  });
  // na Androidzie skala działa dopiero po ponownym uruchomieniu: zrzuty przy 130% robi tam aplikacje-test.yml
  if (!android) await check("większa czcionka telefonu", async () => {
    const root = document.documentElement, scale = () => parseInt(root.style.getPropertyValue("-webkit-text-size-adjust"), 10);
    const before = scale(), wide = [];
    const look = async (name, el = root) => { await sleep(400); if (el.scrollWidth > el.clientWidth) wide.push(name); };
    try {
      await act("tekst135");
      await until("większy tekst", () => scale() === 135, 15000);
      await look("plan");
      $("#openList").click(); await until("lista", () => $("#sheet").open); await look("lista", $("#sheet"));
      history.back(); await until("zamknięta lista", () => !$("#sheet").open);
      $("#filtersBtn").click(); await look("ustawienia"); await shot("10-czcionka-ustawienia"); $("#filtersDone").click();
      await tab("deals"); await look("promocje"); window.scrollTo(0, 1200); await shot("11-czcionka-promocje");
    } finally {
      await act("tekst100");
      await tab("plan");
    }
    await until("zwykły tekst", () => scale() === before, 15000);
    must(before === 100, `na początku ${before}%`);
    must(!wide.length, `szersze niż ekran: ${wide.join(", ")}`);
    return "100% → 135% → 100%, wszystko mieści się w ekranie";
  });
  await act("offline");
  await sleep(1500);
  // ostatnia zmiana tuż przed zamknięciem: po ponownym uruchomieniu ma być na miejscu (sprawdza to offline())
  $("#openList").click();
  await until("lista", () => $("#sheet").open);
  $$("#sheet [data-line]").find((b) => !b.checked).click();
  await next(1, "restart");
}

async function offline() {
  await check("zimny start bez internetu", async () => {
    await until("plan", rows);
    const ms = Math.round(performance.now());
    const net = await fetch("https://sankii444.github.io/obiad-z-promki/data/ingredients.json", { cache: "no-store" }).then(() => true, () => false);
    must(!net, "sieć wciąż działa, test nic nie sprawdza");
    return `plan po ${ms} ms, ${$("#subtitle").textContent}`;
  });
  await check("zmiana tuż przed zamknięciem aplikacji", () => {
    const n = Object.keys(JSON.parse(localStorage.getItem("ozp-plan-v1") || "{}").checked || {}).length;
    must(n === 2, `odhaczonych rzeczy: ${n}, a przed zamknięciem były 2`);
    const rem = JSON.parse(localStorage.getItem("ozp-przypomnienia-v1") || "{}");
    if (android) must(rem.zakupy && rem.rano && rem.koniec, `przypomnienia: ${JSON.stringify(rem)}`);
    return `odhaczone ${n} rzeczy${android ? ", trzy przypomnienia włączone" : ""}`;
  });
  await shot("8-bez-internetu");
  await check("internet wraca przy otwartej aplikacji: dane same", async () => {
    const told = [`navigator.onLine bez sieci: ${navigator.onLine}`];
    addEventListener("online", () => told.push("zdarzenie online"));
    await stored("readwrite", (s) => s.delete("dane"));
    await act("online");
    const t = performance.now(), info = await downloaded();
    return `po ${Math.round((performance.now() - t) / 1000)} s; ${told.join(", ")}; ${info}`;
  });
  localStorage.clear(); // telefon wyczyścił pamięć strony
  await next(2);
}

async function restored() {
  await check("ustawienia wracają po wyczyszczeniu pamięci strony", async () => {
    await until("plan", rows);
    const fav = JSON.parse(localStorage.getItem("ozp-fav-v1") || "[]");
    must(fav.length === 1, `ulubione: ${localStorage.getItem("ozp-fav-v1")}`);
    must(Object.keys(JSON.parse(localStorage.getItem("ozp-plan-v1") || "{}").checked || {}).length, "odhaczone rzeczy zniknęły");
    return `ulubione ${fav}, odhaczone zostało`;
  });
  // plan do zrzutów sklepowych: 5 dni, 2 osoby, zwykłe ustawienia
  const put = (key, v) => { const value = JSON.stringify(v); localStorage.setItem(key, value); return Preferences.set({ key, value }); };
  await put("ozp-prefs-v1", { days: 5, servings: 2 });
  await put("ozp-fav-v1", []);
  await put("ozp-plan-v1", null);
  await next(3, "skrot");
}

/** Czyste zrzuty do sklepów (skrypty/grafiki.mjs): zwykłe użycie aplikacji, pasek stanu 9:41. */
async function scenes() {
  await check("zimny start skrótem z ikony", async () => {
    await until("lista", () => $("#sheet").open, 15000);
    history.back();
    await until("zamknięta lista", () => !$("#sheet").open, 5000);
    return `lista po ${Math.round(performance.now())} ms`;
  });
  // okna z pytaniem o zgodę test nie dotknie, więc do tego uruchomienia iPhone dostał cichą zgodę (AppDelegate.swift)
  if (!android) await check("przypomnienia po zgodzie", async () => {
    await until("plan", rows);
    const { display } = await Notifications.checkPermissions();
    must(display === "granted", `zgoda: ${display}`);
    $("#filtersBtn").click();
    const list = await remind();
    $("#filtersDone").click();
    return list;
  });
  const top = async () => { window.scrollTo(0, 0); await sleep(700); };
  await check("zrzuty do sklepów", async () => {
    await act("sklep");
    await until("plan", rows);
    await top();
    await shot("sklep-1-plan");
    // rozwinięty przepis z dzisiejszego obiadu
    const meal = $$("#planDays .meal-row")[1];
    meal.click();
    await until("przepis", () => $("#planDays [data-fav]"), 5000);
    window.scrollTo(0, $$("#planDays .meal-row")[1].getBoundingClientRect().top + scrollY - $(".top").offsetHeight - 10);
    await shot("sklep-2-przepis");
    $$("#planDays .meal-row")[1].click();
    $("#openList").click();
    await until("lista", () => $("#sheet").open);
    $("#sheet [data-line]").click(); // jedna rzecz w koszyku, reszta do kupienia
    await sleep(300);
    await shot("sklep-3-lista");
    history.back();
    await until("zamknięta lista", () => !$("#sheet").open, 5000);
    $("#filtersBtn").click();
    await top();
    await shot("sklep-4-ustawienia");
    $("#nativeRow").scrollIntoView({ block: "center" });
    await shot("sklep-5-przypomnienia");
    $("#filtersDone").click();
    await tab("recipes");
    await top();
    await shot("sklep-6-przepisy");
    await tab("deals");
    await top();
    await shot("sklep-7-promocje");
    await tab("plan");
    await act("ciemny");
    await until("ciemny motyw", () => matchMedia("(prefers-color-scheme: dark)").matches, 10000);
    await top();
    await shot("sklep-8-ciemny");
    await act("jasny");
    return `${rows()} posiłków, ${$("#planHead")?.innerText.replace(/\s+/g, " ").slice(0, 160)}`;
  });
  if (!android) await check("powiadomienie przychodzi", () => arrives(10000)); // symulator bywa wolny: zapas, żeby chwila nie minęła
  // na końcu, bo na iPhonie test nie umie zamknąć okna systemu
  await check("systemowe okno „Udostępnij”", async () => {
    $("#openList").click();
    await until("lista", () => $("#sheet").open);
    const seen = await watch("App", "pause", "resume");
    $("#shareList").click();
    await sleep(android ? 5000 : 12000);
    await snap("12-udostepnianie");
    if (!android) return "do obejrzenia na zrzucie";
    must(seen.join() === "pause", `okno się nie otworzyło (${seen})`);
    await act("wstecz");
    await until("powrót do aplikacji", () => seen.includes("resume"), 8000);
    must($("#sheet").open, "„Wstecz” zamknął też listę");
    return "otwarte, „Wstecz” wraca do listy";
  });
  if (!android) return post("/koniec");
  await probe(15000);
  await next(4, "przypomnienie");
}

/** Jak w życiu: system zamknął aplikację, przyszło przypomnienie, a jego dotknięcie właśnie ją uruchomiło. */
async function reminded() {
  await check("przypomnienie przy zamkniętej aplikacji", async () => {
    await until("lista", () => $("#sheet").open, 30000);
    return `dotknięcie otworzyło listę po ${Math.round(performance.now())} ms`;
  });
  await post("/koniec");
}

if (!stage) await Preferences.set({ key: "e2e", value: "0" });
await [online, offline, restored, scenes, reminded][stage]().catch((e) => post("/koniec", { error: String(e?.stack || e) }));
