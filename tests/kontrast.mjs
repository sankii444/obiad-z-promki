// Czy każdy tekst da się przeczytać: przechodzi całą aplikację w Chrome, w jasnym i ciemnym motywie, i liczy kontrast
// widocznych tekstów oraz ikon do tła (WCAG: zwykły tekst 4,5; duży tekst i ikony 3). Trwa kilkanaście sekund.
//   node tests/kontrast.mjs
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome } from "../mobile/skrypty/chrome.mjs";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..", "app");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
const srv = http.createServer((q, r) => {
  const file = join(APP, new URL(q.url, "http://x").pathname.replace(/\/$/, "/index.html"));
  if (!existsSync(file)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream" });
  r.end(readFileSync(file));
});
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${srv.address().port}/`;

// ------------------------------------------------------------------ pomiar (działa w stronie)
function measure() {
  const num = (c) => { const m = c.match(/[\d.]+(?:e-?\d+)?/g).map(Number), k = c.startsWith("color(") ? 255 : 1; return [m[0] * k, m[1] * k, m[2] * k, m[3] ?? 1]; };
  // warstwy jak w przeglądarce: kolor z przezroczystością na tle, potem przezroczystość całego elementu
  const over = (top, under) => {
    const a = top[3] + under[3] * (1 - top[3]);
    return a ? [0, 1, 2].map((i) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / a).concat(a) : [0, 0, 0, 0];
  };
  const paint = (el, ink = [0, 0, 0, 0]) => {
    let layer = ink;
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      layer = over(layer, num(s.backgroundColor));
      layer[3] *= parseFloat(s.opacity);
    }
    return over(layer, [255, 255, 255, 1]);
  };
  const lum = (c) => {
    const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && !e.closest(".sr, [hidden]") && e.checkVisibility({ visibilityProperty: true }); };
  const low = new Map();
  let n = 0;
  const check = (el, text, ink, need, kind) => {
    n++;
    const r = ratio(paint(el, ink), paint(el));
    if (r >= need) return;
    const named = el.closest("[class]"), cls = named?.className?.baseVal ?? named?.className ?? el.tagName;
    low.set(`${kind}|${cls}|${r.toFixed(2)}`, { kind, cls, need, r, text: text.trim().replace(/\s+/g, " ").slice(0, 40) });
  };
  const root = document.querySelector("dialog[open]") || document.body;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    if (!walk.currentNode.data.trim() || /^(SCRIPT|STYLE|OPTION)$/.test(el.tagName) || !shown(el) || el.closest("[aria-disabled=true]")) continue;
    const s = getComputedStyle(el), size = parseFloat(s.fontSize), big = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
    check(el, walk.currentNode.data, num(s.color), big ? 3 : 4.5, "tekst");
  }
  for (const i of root.querySelectorAll("input[placeholder]")) if (shown(i)) {
    const s = getComputedStyle(i, "::placeholder"), c = num(s.color);
    check(i, i.placeholder, [c[0], c[1], c[2], c[3] * parseFloat(s.opacity)], 4.5, "podpowiedź w polu");
  }
  for (const i of root.querySelectorAll("svg")) if (shown(i)) {
    const s = getComputedStyle(i.querySelector("path, circle, line, rect") || i), c = s.stroke !== "none" ? s.stroke : s.fill;
    if (/^(rgb|color)/.test(c)) check(i.parentElement, i.parentElement.innerText || i.parentElement.ariaLabel || "", num(c), 3, "ikona");
  }
  return { n, low: [...low.values()] };
}

// ------------------------------------------------------------------ przejście przez aplikację
const tomorrow = `{ const D = Date, day = 864e5; globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + day); } static now() { return D.now() + day; } }; }`;
const STEPS = [
  ["plan", ""],
  ["przepisy w planie", `document.querySelectorAll("#planDays .meal-row").forEach((r, i) => { if (i < 6) r.click(); })`],
  ["odhaczone kroki", `document.querySelectorAll("#planDays .steps li").forEach((l, i) => { if (i % 2) l.click(); })`],
  ["lista zakupów", `document.querySelector("#openList").click()`],
  ["odhaczone zakupy", `document.querySelectorAll("#sheet .buy input").forEach((x, i) => { if (i % 2) x.click(); })`],
  ["ustawienia", `history.back(); setTimeout(() => { document.querySelector("#filtersBtn").click(); document.querySelectorAll("details").forEach((d) => { d.open = true; }); }, 200)`],
  ["zaznaczone ustawienia", `[...document.querySelectorAll("#view-plan .chip")].filter((b) => /Grzyby|Ryż/.test(b.textContent)).forEach((b) => b.click())`],
  ["przepisy", `document.querySelector("#filtersDone").click(); document.querySelector("[data-tab=recipes]").click()`],
  ["przepisy z filtrem", `[...document.querySelectorAll("#view-recipes .chip")].find((b) => /Trendy/.test(b.textContent)).click()`],
  ["promocje", `document.querySelector("[data-tab=deals]").click()`],
  ["wszystkie spożywcze", `document.querySelector("#view-deals input[type=checkbox]").click()`],
  ["informacje", `document.querySelector("[data-tab=info]").click()`],
];

async function run(dark) {
  const p = await c.page({ width: 402, height: 874, mobile: true, window: true, dark }), found = [];
  let n = 0;
  const look = async (view) => {
    await new Promise((r) => setTimeout(r, 900)); // przejścia i animacje
    const m = await p.evaluate(`(${measure})()`);
    n += m.n;
    for (const x of m.low) if (!found.some((y) => y.kind === x.kind && y.cls === x.cls)) found.push({ ...x, view });
  };
  const open = async () => { await p.goto(url); await p.waitFor(`document.querySelector("#planDays .meal")`, 20000); };
  await open();
  for (const [view, js] of STEPS) { if (js) await p.evaluate(js); await look(view); }
  // dzień później: pierwszy dzień planu już minął
  await p.evaluate(`document.querySelector("[data-tab=plan]").click()`);
  await p.cmd("Page.addScriptToEvaluateOnNewDocument", { source: tomorrow });
  await open();
  await p.evaluate(`document.querySelector(".pday.past .meal-row").click()`); // brak takiego dnia = błąd testu
  await look("dzień, który minął");
  // strony, do których prowadzą linki w sklepach
  for (const page of ["prywatnosc.html", "pomoc.html"]) { await p.goto(url + page); await look(page); }
  await p.close();
  console.log(`${found.length ? "BŁĄD" : "OK  "} ${dark ? "ciemny" : "jasny"} motyw: ${n} tekstów i ikon, poniżej progu ${found.length}`);
  for (const x of found.sort((a, b) => a.r - b.r)) console.log(`     ${x.r.toFixed(2)} zamiast ${x.need}: ${x.kind} .${x.cls} „${x.text}” (${x.view})`);
  return found.length;
}

const c = await chrome();
let bad = 1;
try { bad = (await Promise.all([run(false), run(true)])).reduce((a, b) => a + b); } finally { await c.close(); srv.close(); }
process.exit(bad ? 1 : 0);
