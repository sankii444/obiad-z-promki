// Składa mobile/www z plików strony (../app) i części natywnej (src): to wchodzi do aplikacji na iPhone'a i Androida.
// node skrypty/zbuduj_www.mjs          — do sklepów
// node skrypty/zbuduj_www.mjs --test   — z testem, który sam przechodzi przez aplikację (testy/e2e.js, tylko GitHub Actions)
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const app = join(root, "..", "app");
const www = join(root, "www");
const test = process.argv.includes("--test");
const fail = (msg) => { console.error(`BŁĄD: ${msg}`); process.exit(1); };
const read = (f) => readFileSync(f, "utf8").replaceAll("\r\n", "\n");

rmSync(www, { recursive: true, force: true });
mkdirSync(join(www, "vendor"), { recursive: true });
mkdirSync(join(www, "icons"));
for (const f of ["app.js", "engine.js", "planner.js", "styles.css", "data"]) cpSync(join(app, f), join(www, f), { recursive: true });
cpSync(join(app, "icons", "icon.svg"), join(www, "icons", "icon.svg"));
for (const f of readdirSync(join(root, "src"))) cpSync(join(root, "src", f), join(www, f)); // platform.js zastępuje wersję dla strony
cpSync(join(root, "node_modules", "@capacitor", "core", "dist", "index.js"), join(www, "vendor", "capacitor-core.js"));

// index.html: bez instalacji ze strony (manifest, ikona na ekran początkowy), z klasą i stylami aplikacji
let html = read(join(app, "index.html"));
const cut = (rx, to) => { if (!rx.test(html)) fail(`index.html: nie ma ${rx}`); html = html.replace(rx, to); };
cut(/ *<link rel="manifest"[^>]*>\n/, "");
cut(/ *<link rel="apple-touch-icon"[^>]*>\n/, "");
for (let i = 0; i < 4; i++) cut(/ *<meta name="(apple-mobile|mobile)-web-app-[^>]*>\n/, "");
cut(/<link rel="stylesheet" href="styles.css">/, '<link rel="stylesheet" href="styles.css">\n  <link rel="stylesheet" href="native.css">');
cut(/<body data-v="(\d+)">/, '<body data-v="$1" class="native">');
if (test) {
  cpSync(join(root, "testy", "e2e.js"), join(www, "e2e.js"));
  cut(/<\/body>/, '  <script type="module" src="e2e.js"></script>\n</body>');
}
writeFileSync(join(www, "index.html"), html);

// ta sama wersja we wszystkich plikach: niezgodność zatrzymałaby aplikację na telefonie, więc nie pozwalamy jej zbudować
const api = (f, rx) => Number(read(join(www, f)).match(rx)?.[1]);
const want = api("app.js", /const API = (\d+);/);
for (const [f, rx] of [["engine.js", /export const API = (\d+);/], ["planner.js", /export const API = (\d+);/], ["platform.js", /export const API = (\d+);/],
  ["index.html", /<body data-v="(\d+)"/], ["styles.css", /--api: (\d+);/]]) if (api(f, rx) !== want) fail(`${f} ma inną wersję niż app.js (${want})`);
const data = (f) => JSON.parse(readFileSync(join(www, "data", f), "utf8"));
if (data("recipes.json").version !== api("app.js", /RECIPES_VERSION = (\d+);/)) fail("recipes.json ma inną wersję niż app.js");
if (data("ingredients.json").version !== api("app.js", /INGREDIENTS_VERSION = (\d+);/)) fail("ingredients.json ma inną wersję niż app.js");
const platform = read(join(www, "platform.js"));
const web = read(join(app, "platform.js"));
for (const [, name] of web.matchAll(/^export (?:const|async function|function) (\w+)/gm))
  if (!new RegExp(`^export (?:const|async function|function) ${name}\\b`, "m").test(platform)) fail(`mobile/src/platform.js nie ma ${name}`);

const size = (d) => readdirSync(d).reduce((s, f) => { const p = join(d, f), st = statSync(p); return s + (st.isDirectory() ? size(p) : st.size); }, 0);
console.log(`www gotowe${test ? " (z testem)" : ""}: wersja plików ${want}, oferty z ${data("offers.json").generated_at}, ${Math.round(size(www) / 1024)} kB`);
