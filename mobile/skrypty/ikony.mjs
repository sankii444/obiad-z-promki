// Ikony i ekran startowy z app/icons/icon.svg: node skrypty/ikony.mjs (wyniki są w repozytorium; uruchom po zmianie znaku).
// Android ma ikonę wektorową (android/app/src/main/res/drawable), więc nie potrzebuje plików PNG.
import { mkdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome } from "./chrome.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const svg = readFileSync(join(root, "..", "app", "icons", "icon.svg"), "utf8");
const assets = join(root, "ios", "App", "App", "Assets.xcassets");
const square = svg.replace(/rx="112"/, 'rx="0"'); // sklepy i iPhone same zaokrąglają rogi
const bare = svg.replace(/<rect width="512" height="512"[^>]*>/, ""); // sam znak, bez tła
const gray = bare.replaceAll("#CFE3D7", "#8C8C8C").replaceAll("#F5C542", "#FFFFFF");
const full = (s) => `<body style="margin:0">${s.replace("<svg", '<svg style="display:block;width:100vw;height:100vh"')}</body>`;
const splash = (bg) => `<body style="margin:0;background:${bg};display:grid;place-items:center;height:100vh">${svg.replace("<svg", '<svg style="width:380px;height:380px"')}</body>`;

const jobs = [
  [join(assets, "AppIcon.appiconset", "ikona.png"), 1024, full(square), false],
  [join(assets, "AppIcon.appiconset", "ikona-ciemna.png"), 1024, full(bare), true],
  [join(assets, "AppIcon.appiconset", "ikona-barwiona.png"), 1024, full(gray), true],
  [join(assets, "Splash.imageset", "splash.png"), 2732, splash("#F3F0E8"), false],
  [join(assets, "Splash.imageset", "splash-ciemny.png"), 2732, splash("#0E1411"), false],
  [join(root, "sklep", "google-play", "ikona-512.png"), 512, full(square), true],
];
const c = await chrome();
try {
  await Promise.all(jobs.map(async ([file, size, html, transparent]) => {
    mkdirSync(dirname(file), { recursive: true });
    const p = await c.page({ width: size, height: size, transparent });
    await p.html(html);
    await p.shot(file, { optimizeForSpeed: false });
  }));
} finally { await c.close(); }
// App Store odrzuca ikonę z kanałem przezroczystości: zwykłą ikonę i ekran startowy zapisujemy jako RGB
const py = process.platform === "win32" ? join(root, "..", ".venv", "Scripts", "python.exe") : "python3";
execFileSync(py, ["-c", "import sys\nfrom PIL import Image\nfor f in sys.argv[1:]: Image.open(f).convert('RGB').save(f, optimize=True)", ...jobs.filter((j) => !j[3]).map((j) => j[0])]);
execFileSync(py, ["-c", "import sys\nfrom PIL import Image\nImage.open(sys.argv[1]).convert('RGBA').save(sys.argv[1], optimize=True)", jobs[5][0]]); // Google Play chce PNG 32-bitowy
console.log(`${jobs.length} plików gotowych`);
