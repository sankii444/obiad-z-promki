// Strona „telefonu” w teście: node testy/serwer.mjs <ios|android> <folder>. Robi zrzuty ekranu, wykonuje akcje systemu
// (wstecz, tryb ciemny, brak sieci) i zapisuje wyniki z e2e.js. Kończy się kodem 1, gdy coś nie przeszło.
import http from "node:http";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const [platform, out] = process.argv.slice(2);
const LIMIT = 14 * 60 * 1000;
mkdirSync(out, { recursive: true });
const run = (cmd, ...args) => execFileSync(cmd, args, { maxBuffer: 1 << 26, timeout: 40000 });
const runAsync = async (cmd, ...args) => (await promisify(execFile)(cmd, args, { maxBuffer: 1 << 26, timeout: 100000, encoding: "buffer" })).stdout;
const sim = (...a) => run("xcrun", "simctl", ...a);
const adb = (...a) => run("adb", ...a);
const HOSTS = "127.0.0.1 sankii444.github.io";
const demo = (...a) => adb("shell", "am", "broadcast", "-a", "com.android.systemui.demo", "-e", "command", ...a);
const APP = "pl.obiadzpromki.app";
/**
 * Zamyka aplikację na Androidzie jak człowiek: najpierw ekran główny, potem koniec procesu. Przy wyjściu system utrwala
 * ustawienia; zabita od razu po zmianie aplikacja na wolnym emulatorze traciła ostatni zapis (trwa do sekundy).
 */
const leave = () => { adb("shell", "input", "keyevent", "HOME"); adb("shell", "sleep", "3"); adb("shell", "am", "force-stop", APP); };
/** Dotyka tego, co na ekranie Androida pasuje do wzoru; miejsce podaje opis ekranu z uiautomatora. */
const touch = (what, pattern) => {
  const at = new RegExp(`${pattern}[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`);
  for (let i = 0; i < 12; i++) {
    const f = `/sdcard/ekran-${Date.now()}.xml`; // za każdym razem nowy plik: po nieudanym opisie zostałby w nim stary ekran
    try {
      adb("shell", "uiautomator", "dump", f);
      const m = at.exec(String(adb("exec-out", "cat", f)));
      if (m) return adb("shell", "input", "tap", String((+m[1] + +m[3]) >> 1), String((+m[2] + +m[4]) >> 1));
    } catch { /* ekran się jeszcze rusza */ }
    adb("shell", "sleep", "3");
  }
  throw new Error(`nie widać na ekranie: ${what}`);
};
const ios = {
  zrzut: (f) => runAsync("xcrun", "simctl", "io", "booted", "screenshot", "--type=png", f),
  restart: () => sim("launch", "--terminate-running-process", "booted", APP),
  skrot: () => sim("launch", "--terminate-running-process", "booted", APP, "-skrot", "obiadzpromki://lista", "-zgoda", "YES"),
  ciemny: () => sim("ui", "booted", "appearance", "dark"),
  jasny: () => sim("ui", "booted", "appearance", "light"),
  tekst135: () => sim("ui", "booted", "content_size", "extra-extra-extra-large"), // 23 px zamiast 17
  tekst100: () => sim("ui", "booted", "content_size", "large"),
  schowek: () => sim("pbpaste", "booted"),
  // symulator używa sieci Maca: adres strony z danymi kierujemy donikąd
  offline: () => run("sudo", "sh", "-c", `echo '${HOSTS}' >> /etc/hosts && dscacheutil -flushcache && killall -HUP mDNSResponder`),
  online: () => run("sudo", "sh", "-c", `sed -i '' '/sankii444/d' /etc/hosts && dscacheutil -flushcache && killall -HUP mDNSResponder`),
};
const android = {
  zrzut: async (f) => writeFileSync(f, await runAsync("adb", "exec-out", "screencap", "-p")),
  lista: () => adb("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "obiadzpromki://lista", "-n", `${APP}/.MainActivity`),
  restart: () => { leave(); adb("shell", "am", "start", "-n", `${APP}/.MainActivity`); },
  skrot: () => { leave(); android.lista(); },
  wstecz: () => adb("shell", "input", "keyevent", "4"),
  enter: () => adb("shell", "input", "keyevent", "66"),
  powiadomienia: () => adb("shell", "cmd", "statusbar", "expand-notifications"),
  zwin: () => adb("shell", "cmd", "statusbar", "collapse"),
  dotknij: () => touch("powiadomienie", 'text="Dziś zakupy"'),
  odmow: () => touch("odmowa w pytaniu o powiadomienia", 'resource-id="[^"]*:id/permission_deny_button"'),
  zezwol: () => touch("zgoda w pytaniu o powiadomienia", 'resource-id="[^"]*:id/permission_allow_button"'),
  // system zamyka aplikację w tle; force-stop skasowałby też zaplanowane przypomnienia
  przypomnienie: () => {
    demo("exit");
    adb("shell", "input", "keyevent", "HOME");
    adb("shell", "sleep", "4");
    adb("shell", "am", "kill", APP);
    adb("shell", "sleep", "1");
    if (String(adb("shell", "ps", "-A", "-o", "NAME")).split(/\s+/).includes(APP)) throw new Error("aplikacja dalej działa, test nic nie sprawdza");
    android.powiadomienia();
    android.dotknij();
  },
  ciemny: () => adb("shell", "cmd", "uimode", "night", "yes"),
  jasny: () => adb("shell", "cmd", "uimode", "night", "no"),
  offline: () => adb("shell", "cmd", "connectivity", "airplane-mode", "enable"),
  online: () => adb("shell", "cmd", "connectivity", "airplane-mode", "disable"),
  // czysty pasek stanu do zrzutów (iPhone ma go od początku testu)
  sklep: () => {
    adb("shell", "settings", "put", "global", "sysui_demo_allowed", "1");
    demo("enter");
    demo("clock", "-e", "hhmm", "0941");
    demo("battery", "-e", "level", "100", "-e", "plugged", "false");
    demo("network", "-e", "wifi", "show", "-e", "level", "4", "-e", "fully", "true");
    demo("network", "-e", "mobile", "hide"); // pokazany zasięg ma zawsze biały napis „3G”, nieczytelny na jasnym tle
    demo("notifications", "-e", "visible", "false");
  },
};
const phone = platform === "ios" ? ios : android;
const results = [];
let shooting = false;
/** Zrzut ekranu w tle (strona pyta o /gotowe), z jedną powtórką. */
async function shoot(name) {
  shooting = true;
  const f = join(out, `${name}.png`);
  try { await phone.zrzut(f).catch(() => phone.zrzut(f)); }
  catch (e) { failed(`zrzut ${name}`, e); }
  shooting = false;
}
const failed = (name, e) => { results.push({ name, ok: false, info: String(e.message || e).slice(0, 500) }); console.log(`BŁĄD ${name}: ${e.message}`); };
const finish = (error) => {
  if (error) results.push({ name: "koniec testu", ok: false, info: error });
  const bad = results.filter((r) => !r.ok);
  writeFileSync(join(out, "wyniki.json"), JSON.stringify(results, null, 1));
  console.log(`\n${platform}: ${results.length - bad.length} z ${results.length} sprawdzeń przeszło`);
  process.exit(bad.length || !results.length ? 1 : 0);
};
http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => { body += d; }).on("end", () => {
    const [, what, name] = req.url.split("/");
    let data = {};
    try { data = JSON.parse(body || "{}"); } catch { /* puste */ }
    res.setHeader("access-control-allow-origin", "*");
    res.setHeader("access-control-allow-headers", "*");
    res.setHeader("access-control-allow-private-network", "true");
    try {
      if (what === "akcja" && ["restart", "skrot", "przypomnienie"].includes(name)) res.end("ok"); // strona zaraz zniknie
      if (what === "zrzut") shoot(name);
      else if (what === "gotowe") res.end(shooting ? "nie" : "tak");
      else if (what === "akcja") {
        const text = phone[name]?.();
        if (name === "schowek") res.end(text);
      }
      else if (what === "wynik") {
        // etap testu nie przetrwał zamknięcia aplikacji: bez tego test kręciłby się w kółko do końca czasu
        if (results.some((r) => r.name === data.name)) setTimeout(() => finish(`test zaczął się od początku („${data.name}” drugi raz)`), 200);
        results.push(data);
        console.log(`${data.ok ? "OK  " : "BŁĄD"} ${data.name} (${data.ms} ms) ${data.info}`);
      }
    } catch (e) {
      failed(`${what} ${name}`, e);
      if (name === "przypomnienie") setTimeout(finish, 200); // aplikacja zamknięta, nikt już nie zgłosi końca
    }
    if (!res.writableEnded) res.end("ok");
    if (what === "koniec") setTimeout(() => finish(data.error), 200);
  });
}).listen(8099, "127.0.0.1", () => console.log("serwer testu czeka"));
setTimeout(() => finish("przekroczony czas testu"), LIMIT);
