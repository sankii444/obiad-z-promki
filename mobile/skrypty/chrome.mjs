// Chrome bez okna, sterowany przez DevTools: ikony, zrzuty, grafiki i klatki filmów (Node 24, bez dodatkowych pakietów).
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PATHS = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];

export async function chrome() {
  const bin = PATHS.find((p) => p && existsSync(p));
  if (!bin) throw new Error("Nie ma Chrome (ustaw zmienną CHROME)");
  const dir = mkdtempSync(join(tmpdir(), "ozp-chrome-"));
  const proc = spawn(bin, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--no-first-run", "--no-default-browser-check",
    "--hide-scrollbars", "--force-color-profile=srgb", "--lang=pl", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const url = await new Promise((ok, no) => {
    let out = "";
    proc.stderr.on("data", (d) => { out += d; const m = out.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
    proc.on("exit", () => no(new Error("Chrome się nie uruchomił")));
    setTimeout(() => no(new Error("Chrome nie odpowiada")), 20000).unref();
  });
  const ws = new WebSocket(url);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0;
  const wait = new Map();
  const listeners = new Set();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (!m.id) { for (const l of listeners) l(m); return; }
    const { ok, no, method } = wait.get(m.id);
    wait.delete(m.id);
    if (m.error) no(new Error(`${method}: ${m.error.message}`)); else ok(m.result);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    wait.set(++id, { ok, no, method });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

  /** Nowa karta: rozmiar w punktach CSS, scale = piksele na punkt, window = osobne okno (karta w tle jest „ukryta”). */
  async function page({ width, height, scale = 1, mobile = false, dark = false, transparent = false, window = false }) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank", newWindow: window });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const cmd = (method, params) => send(method, params, sessionId);
    const errors = [];
    listeners.add((m) => {
      if (m.sessionId !== sessionId) return;
      if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
    });
    await Promise.all([cmd("Page.enable"), cmd("Runtime.enable"), cmd("Network.enable")]);
    await cmd("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile });
    if (mobile) await cmd("Emulation.setTouchEmulationEnabled", { enabled: true });
    await cmd("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
    if (transparent) await cmd("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    /** userGesture: licz jak dotknięcie użytkownika (bez niego przeglądarka nie pozwala np. kopiować). */
    const evaluate = async (expression, userGesture = false) => {
      const r = await cmd("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const loaded = () => new Promise((ok) => { const l = (m) => { if (m.sessionId === sessionId && m.method === "Page.loadEventFired") { listeners.delete(l); ok(); } }; listeners.add(l); });
    return {
      cmd, evaluate, errors,
      on(method, fn) { listeners.add((m) => { if (m.sessionId === sessionId && m.method === method) fn(m.params); }); },
      /** Odcina podane adresy, np. stronę z danymi: aplikacja zostaje przy danych z paczki. */
      async block(urlPattern) {
        this.on("Fetch.requestPaused", ({ requestId }) => cmd("Fetch.failRequest", { requestId, errorReason: "InternetDisconnected" }).catch(() => {}));
        await cmd("Fetch.enable", { patterns: [{ urlPattern }] });
      },
      async goto(u) { const done = loaded(); await cmd("Page.navigate", { url: u }); await done; },
      async html(text) {
        const { frameTree } = await cmd("Page.getFrameTree");
        await cmd("Page.setDocumentContent", { frameId: frameTree.frame.id, html: text });
        await evaluate("document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {})))).then(() => 1)");
      },
      async waitFor(expr, ms = 15000) {
        const end = Date.now() + ms;
        while (Date.now() < end) { if (await evaluate(`Boolean(${expr})`)) return; await new Promise((r) => setTimeout(r, 50)); }
        throw new Error(`Nie doczekano się: ${expr}`);
      },
      async shot(file, opts = {}) {
        const { data } = await cmd("Page.captureScreenshot", { format: "png", optimizeForSpeed: true, ...opts });
        const buf = Buffer.from(data, "base64");
        if (file) writeFileSync(file, buf);
        return buf;
      },
      close: () => send("Target.closeTarget", { targetId }),
    };
  }
  return {
    page,
    async close() {
      await send("Browser.close").catch(() => {});
      await new Promise((r) => { if (proc.exitCode !== null) r(); else { proc.once("exit", r); setTimeout(r, 4000); } });
      try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* profil tymczasowy: system posprząta */ }
    },
  };
}
