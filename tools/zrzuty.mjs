// Zrzuty ekranu aplikacji jak na telefonie (390x844 @2x) przez Chrome DevTools Protocol.
// Użycie: node tools/zrzuty.mjs <katalog poza repo> <zadania.json>
// Zadanie: {name, url, scheme: "light"|"dark", wait?: selektor (domyślnie .card), eval?: kod JS, delay?: ms}
// Zwykłe `chrome --headless --screenshot` się nie nadaje: okno headless ma min. ok. 500 px szerokości.
import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";

const [outDir, jobsFile] = process.argv.slice(2);
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9333;
const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${outDir}/_cdp`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 100 && !ws; i++) {
  try {
    const page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === "page");
    if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
  } catch { await sleep(150); }
}
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
});
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++seq;
  pending.set(id, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result)));
  ws.send(JSON.stringify({ id, method, params }));
});
try {
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  for (const j of JSON.parse(await readFile(jobsFile, "utf8"))) {
    await send("Emulation.setEmulatedMedia", { features: [
      { name: "prefers-color-scheme", value: j.scheme || "light" }, { name: "prefers-reduced-motion", value: "reduce" }] });
    await send("Page.navigate", { url: j.url });
    await sleep(300);
    let ok = false;
    for (let i = 0; i < 80 && !ok; i++) {
      const r = await send("Runtime.evaluate", { expression: `!!document.querySelector(${JSON.stringify(j.wait || ".card")})`, returnByValue: true });
      ok = r.result.value === true;
      if (!ok) await sleep(100);
    }
    if (j.eval) {
      const ev = await send("Runtime.evaluate", { expression: j.eval, awaitPromise: true, returnByValue: true });
      if (ev.result?.value !== undefined) console.log(j.name, "eval:", JSON.stringify(ev.result.value));
      if (ev.exceptionDetails) console.log(j.name, "eval error:", ev.exceptionDetails.exception?.description || ev.exceptionDetails.text);
    }
    await sleep(j.delay ?? 500);
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(`${outDir}/${j.name}.png`, Buffer.from(data, "base64"));
    console.log(j.name, ok ? "ok" : "BRAK " + (j.wait || ".card"));
  }
} finally {
  ws.close();
  chrome.kill();
}
