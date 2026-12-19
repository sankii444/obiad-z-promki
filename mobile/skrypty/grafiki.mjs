// Grafiki do App Store i Google Play z prawdziwych zrzutów aplikacji (robi je test: gałęzie testy/ios-N i testy/android-N).
// node skrypty/grafiki.mjs --pobierz            — bierze zrzuty z najnowszych gałęzi testu
// node skrypty/grafiki.mjs <ios> <android>      — bierze zrzuty z podanych folderów
// Wyniki: sklep/app-store (1320×2868) i sklep/google-play (1080×1920 oraz grafika główna 1024×500).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome } from "./chrome.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const shop = join(root, "sklep");
const args = process.argv.slice(2);
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });

/** Zrzuty z najnowszej gałęzi testy/<system>-N do wyniki/<system>. */
function fetchShots(system) {
  const last = git("ls-remote", "origin", `refs/heads/testy/${system}-*`).split("\n").filter(Boolean)
    .map((l) => l.split("\t")[1]).sort((a, b) => Number(b.match(/\d+$/)[0]) - Number(a.match(/\d+$/)[0]))[0];
  if (!last) throw new Error(`Nie ma gałęzi testy/${system}-*`);
  git("fetch", "-q", "origin", last);
  const dir = join(root, "wyniki", system);
  mkdirSync(dir, { recursive: true });
  const tar = execFileSync("git", ["archive", "FETCH_HEAD"], { cwd: join(root, ".."), maxBuffer: 1 << 28 });
  execFileSync("tar", ["-x", "-C", "."], { cwd: dir, input: tar });
  console.log(`${system}: zrzuty z ${last.replace("refs/heads/", "")}`);
  return dir;
}
const fromGit = args.includes("--pobierz");
const ios = fromGit ? fetchShots("ios") : args[0];
const android = fromGit ? fetchShots("android") : args[1];

// [zrzut, podpis, kolory, tylko w sklepie]; w podpisach nie ma cen, nazw sieci ani innych systemów (zasady obu sklepów).
// App Store zamiast listy promocji dostaje przepisy: przegląd samych gazetek wygląda tam jak zbiór cudzych treści.
const SLIDES = [
  ["sklep-1-plan", "Plan posiłków ułożony z&nbsp;gazetek", "zielony"],
  ["sklep-3-lista", "Lista zakupów układa się sama", "krem"],
  ["sklep-2-przepis", "Proste przepisy do&nbsp;60&nbsp;minut", "zolty"],
  ["sklep-4-ustawienia", "Dieta, sprzęt i&nbsp;to, czego nie jesz", "krem"],
  ["sklep-5-przypomnienia", "Przypomni o&nbsp;zakupach i&nbsp;o&nbsp;obiedzie", "zielony"],
  ["sklep-6-przepisy", "Przepisy z&nbsp;tego, co&nbsp;dziś tańsze", "krem", "app-store"],
  ["sklep-7-promocje", "Gazetki wielu sklepów w&nbsp;jednym miejscu", "krem", "google-play"],
  ["sklep-8-ciemny", "Działa też bez&nbsp;internetu", "ciemny"],
];
const COLORS = {
  zielony: { bg: "#1e5a44", blob: "#2c6a53", ink: "#ffffff" },
  krem: { bg: "#e9e3d4", blob: "#f3f0e8", ink: "#16211b" },
  zolty: { bg: "#f5c542", blob: "#f8d46f", ink: "#1e2416" },
  ciemny: { bg: "#16211b", blob: "#22312a", ink: "#edf3ef" },
};
const uri = (file) => `data:image/png;base64,${readFileSync(file).toString("base64")}`;
const FONT = `"Segoe UI", system-ui, -apple-system, Roboto, sans-serif`;

/** Jeden obraz: podpis u góry, pod nim zrzut ucięty dolną krawędzią. */
function slide({ w, h, head, side, text, image, color, size }) {
  const c = COLORS[color];
  return `<!doctype html><meta charset="utf-8"><style>
    * { margin: 0; box-sizing: border-box; }
    body { width: ${w}px; height: ${h}px; overflow: hidden; position: relative; background: ${c.bg}; color: ${c.ink}; font-family: ${FONT}; }
    .blob { position: absolute; width: ${w * 1.1}px; height: ${w * 1.1}px; border-radius: 50%; background: ${c.blob}; right: ${-w * 0.45}px; top: ${h * 0.1}px; }
    h1 { position: absolute; left: ${side * 0.8}px; right: ${side * 0.8}px; top: 0; height: ${head}px; display: grid; place-items: center; align-content: center;
      text-align: center; font-size: ${size}px; line-height: 1.12; font-weight: 700; letter-spacing: -0.025em; text-wrap: balance; }
    img { position: absolute; left: ${side}px; top: ${head}px; width: ${w - 2 * side}px; border-radius: ${w * 0.06}px; box-shadow: 0 ${w * 0.02}px ${w * 0.07}px rgba(10, 25, 18, 0.35), 0 0 0 ${Math.round(w * 0.003)}px rgba(10, 25, 18, 0.14); }
  </style><div class="blob"></div><h1><span>${text}</span></h1><img src="${uri(image)}">`;
}

const mark = readFileSync(join(root, "..", "app", "icons", "icon.svg"), "utf8");
/** Grafika główna Google Play: znak, nazwa i kawałek planu (bez cen i bez telefonu). */
function feature() {
  const meals = [["Śniadanie", "Naleśniki z dżemem", true], ["Obiad", "Spaghetti bolognese", true], ["Kolacja", "Shakshuka z pieczywem", false]]; // nazwy przepisów z aplikacji
  const tick = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
  return `<!doctype html><meta charset="utf-8"><style>
    * { margin: 0; box-sizing: border-box; }
    body { width: 1024px; height: 500px; overflow: hidden; position: relative; background: #1e5a44; color: #fff; font-family: ${FONT}; }
    .blob { position: absolute; width: 620px; height: 620px; border-radius: 50%; background: #2c6a53; right: -120px; top: -90px; }
    .left { position: absolute; left: 70px; top: 0; height: 500px; width: 500px; display: flex; flex-direction: column; justify-content: center; }
    .left svg { width: 92px; height: 92px; border-radius: 22px; box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.16); margin-bottom: 22px; }
    h1 { font-size: 62px; letter-spacing: -0.03em; line-height: 1.05; }
    p { margin-top: 14px; font-size: 29px; line-height: 1.3; color: rgba(255, 255, 255, 0.86); }
    .cards { position: absolute; right: 66px; top: 50%; transform: translateY(-50%) rotate(-3deg); display: grid; gap: 15px; width: 372px; }
    .card { display: flex; align-items: center; gap: 16px; padding: 19px 20px; border-radius: 24px; background: #fff; color: #16211b; box-shadow: 0 16px 36px rgba(8, 25, 17, 0.28); }
    .card small { display: block; font-size: 15px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #1e6b4e; }
    .card b { font-size: 24px; letter-spacing: -0.01em; white-space: nowrap; }
    .box { flex: 0 0 36px; height: 36px; border-radius: 11px; display: grid; place-items: center; background: #1f7a4d; }
    .box.no { background: none; box-shadow: inset 0 0 0 3px #cfd8d1; }
  </style><div class="blob"></div>
  <div class="left">${mark}<h1>Obiad z&nbsp;Promki</h1><p>Plan posiłków i&nbsp;lista zakupów z&nbsp;gazetek sklepów</p></div>
  <div class="cards">${meals.map(([m, n, ok]) => `<div class="card"><span class="box${ok ? "" : " no"}">${ok ? tick : ""}</span><span><small>${m}</small><b>${n}</b></span></div>`).join("")}</div>`;
}

const jobs = [];
const add = (dir, name, w, h, html) => jobs.push({ file: join(shop, dir, name), w, h, html });
for (const [dir, from, size] of [["app-store", ios, { w: 1320, h: 2868, head: 470, side: 110, size: 108 }], ["google-play", android, { w: 1080, h: 1920, head: 330, side: 130, size: 74 }]]) {
  if (!from) continue;
  SLIDES.filter((s) => !s[3] || s[3] === dir).forEach(([shot, text, color], i) => {
    const image = join(from, `${shot}.png`);
    if (!existsSync(image)) { console.log(`brak ${image}`); return; }
    add(dir, `${i + 1}-${shot.replace(/^sklep-\d-/, "")}.png`, size.w, size.h, slide({ ...size, text, image, color }));
  });
}
add("google-play", "grafika-glowna.png", 1024, 500, feature());
for (const [d, from] of [["app-store", ios], ["google-play", android]]) { // poprzednie obrazy „1-….png”
  if (from && existsSync(join(shop, d))) for (const f of readdirSync(join(shop, d))) if (/^\d-.*\.png$/.test(f)) rmSync(join(shop, d, f));
}
const c = await chrome();
try {
  await Promise.all(jobs.map(async ({ file, w, h, html }) => {
    mkdirSync(dirname(file), { recursive: true });
    const p = await c.page({ width: w, height: h });
    await p.html(html);
    await p.shot(file, { optimizeForSpeed: false });
    await p.close();
  }));
} finally { await c.close(); }
// sklepy nie przyjmują zrzutów z przezroczystością; paleta 256 kolorów psuje cienie, więc zwykły RGB
const py = process.platform === "win32" ? join(root, "..", ".venv", "Scripts", "python.exe") : "python3";
console.log(execFileSync(py, ["-c", "import os,sys\nfrom PIL import Image\nfor f in sys.argv[1:]:\n    im=Image.open(f).convert('RGB'); im.save(f, optimize=True); print(os.path.basename(f), im.size, os.path.getsize(f)//1024, 'kB')", ...jobs.map((j) => j.file)], { encoding: "utf8" }));
