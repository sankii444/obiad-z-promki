// Strona „telefonu” w teście: node testy/serwer.mjs <ios|android> <folder>. Robi zrzuty ekranu, wykonuje akcje systemu
// (wstecz, tryb ciemny, brak sieci) i zapisuje wyniki z e2e.js. Kończy się kodem 1, gdy coś nie przeszło.
import http from "node:http";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [platform, out] = process.argv.slice(2);
const LIMIT = 5 * 60 * 1000;
mkdirSync(out, { recursive: true });
const run = (cmd, ...args) => execFileSync(cmd, args, { maxBuffer: 1 << 26, timeout: 40000 });
const sim = (...a) => run("xcrun", "simctl", ...a);
const adb = (...a) => run("adb", ...a);
const HOSTS = "127.0.0.1 sankii444.github.io";
const ios = {
  zrzut: (f) => sim("io", "booted", "screenshot", "--type=png", f),
  lista: () => sim("openurl", "booted", "obiadzpromki://lista"),
  ciemny: () => sim("ui", "booted", "appearance", "dark"),
  jasny: () => sim("ui", "booted", "appearance", "light"),
  // symulator używa sieci Maca: adres strony z danymi kierujemy donikąd
  offline: () => run("sudo", "sh", "-c", `echo '${HOSTS}' >> /etc/hosts && dscacheutil -flushcache && killall -HUP mDNSResponder`),
  online: () => run("sudo", "sh", "-c", `sed -i '' '/sankii444/d' /etc/hosts && dscacheutil -flushcache && killall -HUP mDNSResponder`),
};
const android = {
  zrzut: (f) => writeFileSync(f, adb("exec-out", "screencap", "-p")),
  lista: () => adb("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "obiadzpromki://lista", "-n", "pl.obiadzpromki.app/.MainActivity"),
  wstecz: () => adb("shell", "input", "keyevent", "4"),
  powiadomienia: () => adb("shell", "cmd", "statusbar", "expand-notifications"),
  zwin: () => adb("shell", "cmd", "statusbar", "collapse"),
  ciemny: () => adb("shell", "cmd", "uimode", "night", "yes"),
  jasny: () => adb("shell", "cmd", "uimode", "night", "no"),
  offline: () => adb("shell", "cmd", "connectivity", "airplane-mode", "enable"),
  online: () => adb("shell", "cmd", "connectivity", "airplane-mode", "disable"),
};
const phone = platform === "ios" ? ios : android;
const results = [];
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
      if (what === "zrzut") phone.zrzut(join(out, `${name}.png`));
      else if (what === "akcja") phone[name]?.();
      else if (what === "wynik") { results.push(data); console.log(`${data.ok ? "OK  " : "BŁĄD"} ${data.name} (${data.ms} ms) ${data.info}`); }
    } catch (e) { results.push({ name: `${what} ${name}`, ok: false, info: String(e.message || e).slice(0, 500) }); console.log(`BŁĄD ${what} ${name}: ${e.message}`); }
    res.end("ok");
    if (what === "koniec") setTimeout(() => finish(data.error), 200);
  });
}).listen(8099, "127.0.0.1", () => console.log("serwer testu czeka"));
setTimeout(() => finish("przekroczony czas testu"), LIMIT);
