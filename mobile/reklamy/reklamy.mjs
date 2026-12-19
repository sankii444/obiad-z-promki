// Reklamy z prawdziwej aplikacji i dzisiejszych promocji. Najpierw: node skrypty/zbuduj_www.mjs, potem:
//   node reklamy/reklamy.mjs dane                       — liczby do reklam (robocze/dane.json) z działającej aplikacji
//   node reklamy/reklamy.mjs dane kuchnia               — te same liczby, tylko nowe losowanie do filmu „kuchnia”
//   node reklamy/reklamy.mjs film [plan kuchnia piatka] — filmy 1080×1920 z lektorem i muzyką (gotowe/)
//   node reklamy/reklamy.mjs klatki plan 0.5,3,8        — podgląd wybranych chwil (robocze/)
//   node reklamy/reklamy.mjs grafiki                    — posty 1080×1350 i relacje 1080×1920 (gotowe/)
// Lektor: pakiet edge-tts i ffmpeg (u mnie z MoneyPrinterTurbo/.venv; inne miejsce: zmienne PY_GLOS i FFMPEG).
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chrome } from "../skrypty/chrome.mjs";
import { FILMS, sayOf } from "./filmy.js";

const here = dirname(fileURLToPath(import.meta.url));
const www = join(here, "..", "www");
const work = join(here, "robocze"), ready = join(here, "gotowe");
mkdirSync(work, { recursive: true });
mkdirSync(ready, { recursive: true });
const FPS = 30, LEAD = 0.18, TAIL = 0.34; // cisza przed i po zdaniu lektora
const SITE = "https://sankii444.github.io/*"; // reklama pokazuje dane z paczki (www), nie to, co akurat jest na stronie
const mpt = join(here, "..", "..", "..", "MoneyPrinterTurbo", ".venv");
const PY = process.env.PY_GLOS || join(mpt, "Scripts", "python.exe");
const ffDir = join(mpt, "Lib", "site-packages", "imageio_ffmpeg", "binaries");
const FFMPEG = process.env.FFMPEG || (existsSync(ffDir) ? join(ffDir, readdirSync(ffDir).find((f) => f.startsWith("ffmpeg"))) : "ffmpeg");

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };
/** Serwer na wolnym porcie: /app/ = aplikacja, reszta = ten folder. Osobny port na film, żeby ustawienia aplikacji się nie mieszały. */
async function serve() {
  const srv = http.createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const file = path.startsWith("/app/") ? join(www, path.slice(5)) : join(here, path);
    if (path.includes("..") || !existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": TYPES[extname(file)] || "application/octet-stream", "cache-control": "no-store" });
    res.end(readFileSync(file));
  }).listen(0, "127.0.0.1");
  await once(srv, "listening");
  return { url: `http://127.0.0.1:${srv.address().port}`, close: () => srv.close() };
}

// ------------------------------------------------------------------ liczby z aplikacji
async function numbers(c, old) {
  const srv = await serve();
  const p = await c.page({ width: 402, height: 874, mobile: true });
  await p.block(SITE);
  const openApp = async (prefs, plan = null) => {
    await p.goto(`${srv.url}/app/icons/icon.svg`);
    await p.evaluate(`localStorage.clear(); localStorage.setItem("ozp-prefs-v1", ${JSON.stringify(JSON.stringify(prefs))}); localStorage.setItem("ozp-plan-v1", ${JSON.stringify(JSON.stringify(plan))}); localStorage.setItem("ozp-fav-v1", "[]"); 1`);
    await p.goto(`${srv.url}/app/index.html`);
    await p.waitFor("document.querySelectorAll('#planDays .meal-row').length > 0", 20000);
  };
  const prefs = { days: 5, servings: 2 };
  // Film „kuchnia” mówi „Nie masz piekarnika?”, więc w jego planie nie może wypaść nic z „zapiekane” w nazwie, choćby
  // dało się to zrobić w mikrofalówce. Te same dotknięcia co w filmie, aż trafi się właściwe losowanie.
  const kitchen = async (saved) => {
    for (let seed = 1; seed <= 25; seed++) {
      await openApp(prefs, { ...saved, seed });
      const dishes = await p.evaluate(`(async () => {
        const tap = async (el) => { el.click(); await new Promise((r) => setTimeout(r, 150)); };
        const chip = (name) => [...document.querySelectorAll("#homeChips .chip")].find((b) => b.textContent.trim() === name);
        await tap(document.querySelector("#filtersBtn"));
        await tap(document.querySelector('#dietSeg [data-v="wege"]'));
        await tap(document.querySelector('#equipChips [data-eq="piekarnik"]'));
        await tap(chip("Ryż")); await tap(chip("Jajka"));
        await tap(document.querySelector("#filtersDone"));
        return [...document.querySelectorAll("#planDays .mn")].map((x) => x.textContent);
      })()`);
      if (!dishes.some((n) => /zapiek|pieczon|piekarnik/i.test(n))) return { seed, dishes };
    }
    throw new Error("film „kuchnia”: w 25 losowaniach zawsze trafiało się coś zapiekanego");
  };
  const save = (data) => {
    writeFileSync(join(work, "dane.json"), JSON.stringify(data, null, 1));
    console.log(`film „kuchnia”, losowanie ${data.kitchen.seed}: ${data.kitchen.dishes.join(", ")}`);
    srv.close();
    return data;
  };
  if (old) return save({ ...old, kitchen: await kitchen(old.plan.saved) });
  await openApp(prefs);
  // 15 losowań; do reklamy idzie plan ze środka stawki, nie najtańszy
  const plans = await p.evaluate(`(async () => {
    const num = (s) => parseFloat(s.replace(/[^0-9,]/g, "").replace(",", "."));
    const out = [];
    for (let i = 0; i < 15; i++) {
      document.querySelector("#newPlan").click();
      await new Promise((r) => setTimeout(r, 20));
      const h = document.querySelector(".plan-hero"), m = h.querySelector(".price-line.tight .muted").textContent;
      out.push({ till: num(h.querySelector(".price-big").firstChild.textContent), savedPln: num(h.querySelector(".pill.save")?.textContent || "0"),
        meals: parseInt(m.replace(/^[^0-9]+/, ""), 10), perServing: num(m.split("·")[1]), range: h.querySelector(".kicker").textContent.split("·")[1].trim(),
        stores: [...h.querySelectorAll(".pill.store")].map((x) => x.textContent.trim()), dishes: [...document.querySelectorAll("#planDays .mn")].map((x) => x.textContent),
        saved: JSON.parse(localStorage.getItem("ozp-plan-v1")) });
    }
    return out;
  })()`);
  plans.sort((a, b) => a.till - b.till);
  const plan = { prefs, ...plans[7], do: Math.ceil(plans[7].till / 5) * 5, all: plans.map((x) => x.till) };
  await openApp({ days: 3, servings: 2, meals: ["obiad"] });
  const rows = await p.evaluate(`(async () => {
    document.querySelector("[data-tab=recipes]").click();
    document.querySelector("#more")?.click();
    return [...document.querySelectorAll("#list .meal")].map((m) => ({ name: m.querySelector(".mn").textContent, time: parseInt(m.querySelector(".mm").textContent, 10),
      promo: (m.querySelector(".mm").textContent.match(/(\\d+) promocj/) || [])[1] | 0, cost: parseFloat(m.querySelector(".cost").firstChild.textContent.replace(/[^0-9,]/g, "").replace(",", ".")) }));
  })()`);
  const cheap = rows.filter((r) => r.cost < 5);
  // dania, które każdy zna i lektor dobrze czyta; gdy dziś są droższe, kolejne z rankingu
  const WANT = ["Spaghetti bolognese", "Risotto z pieczarkami", "Racuchy z jabłkami", "Naleśniki z twarogiem", "Ziemniaki z gzikiem", "Pierogi ze sklepu podsmażane z cebulką i boczkiem", "Chili con carne z ryżem", "Schabowy z ziemniakami i surówką"];
  const pick = [...WANT.map((n) => cheap.find((r) => r.name === n)).filter(Boolean), ...cheap.filter((r) => r.name.length < 34 && r.promo >= 2)];
  const list = [...new Set(pick)].slice(0, 5);
  const iso = new Date(), date = `${iso.getDate()}.${String(iso.getMonth() + 1).padStart(2, "0")}.${iso.getFullYear()}`;
  console.log(`plan: ${plan.till} zł (15 losowań: ${plans[0].till}–${plans[14].till}), ${plan.meals} posiłków, ${plan.stores.join(" + ")}; obiady < 5 zł: ${cheap.length} z ${rows.length}`);
  console.log(list.map((x) => `  ${x.name} ${x.cost} zł, ${x.time} min`).join("\n"));
  return save({ date, plan, lunches: { n: cheap.length, all: rows.length, list }, kitchen: await kitchen(plan.saved) });
}

// ------------------------------------------------------------------ lektor
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
/** Nagrania scen (z pamięci po treści): plik wav bez ciszy na brzegach i jego długość. */
function voices(texts) {
  const of = (t) => join(work, `glos-${createHash("sha1").update(`zofia9|${t}`).digest("hex").slice(0, 12)}`);
  const todo = [...new Set(texts)].filter((t) => !existsSync(`${of(t)}.wav`));
  if (todo.length) {
    const jobs = join(work, `lektor-${process.pid}.json`); // osobny plik: dwa programy mogą działać naraz
    writeFileSync(jobs, JSON.stringify(todo.map((t) => ({ text: t, out: `${of(t)}.mp3` }))));
    console.log(run(PY, [join(here, "glos.py"), jobs]).toString().trim());
    const cut = "silenceremove=start_periods=1:start_threshold=-45dB";
    for (const t of todo) run(FFMPEG, ["-y", "-loglevel", "error", "-i", `${of(t)}.mp3`, "-af", `${cut},areverse,${cut},areverse`, "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", `${of(t)}.wav`]);
  }
  return texts.map((t) => { const wav = `${of(t)}.wav`; return { wav, dur: (readFileSync(wav).length - 44) / 2 / 48000 }; });
}

// ------------------------------------------------------------------ film
async function openFilm(c, name, data) {
  const film = FILMS[name];
  const say = voices(film.scenes.map((s) => sayOf(s, data)));
  const durations = film.scenes.map((s, i) => Math.max(s.min || 0, Math.ceil((say[i].dur + LEAD + TAIL) * FPS) / FPS));
  const srv = await serve();
  const p = await c.page({ width: 1080, height: 1920 });
  await p.block(SITE);
  await p.goto(`${srv.url}/film.html`);
  await p.waitFor("window.gotowe");
  const info = await p.evaluate(`film.start(${JSON.stringify(name)}, ${JSON.stringify(durations)}, ${JSON.stringify(data)})`);
  return { p, srv, info, say };
}

async function render(c, name, data) {
  const t0 = Date.now();
  const { p, srv, info, say } = await openFilm(c, name, data);
  const frames = Math.round(info.total * FPS);
  const sound = join(work, `${name}.wav`), spec = join(work, `${name}-dzwiek.json`), raw = join(work, `${name}-obraz.mp4`);
  writeFileSync(spec, JSON.stringify({ dur: info.total, seed: name.length * 7, taps: info.taps, cuts: info.cuts, voice: say.map((v, i) => ({ wav: v.wav, t: info.cuts[i] + LEAD })) }));
  const audio = run(PY, [join(here, "dzwiek.py"), spec, sound]).toString().trim();
  const ff = spawn(FFMPEG, ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
    "-vf", "scale=in_color_matrix=bt601:in_range=full:out_color_matrix=bt709:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "17",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", raw], { stdio: ["pipe", "inherit", "inherit"] });
  for (let i = 0; i < frames; i++) {
    await p.evaluate(`film.frame(${i / FPS})`);
    const jpg = await p.shot(null, { format: "jpeg", quality: 95 });
    if (!ff.stdin.write(jpg)) await once(ff.stdin, "drain");
  }
  ff.stdin.end();
  const [code] = await once(ff, "exit");
  if (code) throw new Error(`ffmpeg: kod ${code}`);
  const out = join(ready, `film-${name}.mp4`);
  run(FFMPEG, ["-y", "-loglevel", "error", "-i", raw, "-i", sound, "-c:v", "copy", "-af", "loudnorm=I=-14:TP=-1.5:LRA=9", "-ar", "48000", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-shortest", out]);
  const bad = p.errors.filter((e) => !/not implemented on web|Failed to load/.test(e));
  await p.close();
  srv.close();
  console.log(`${name}: ${info.total.toFixed(1)} s, ${frames} klatek w ${Math.round((Date.now() - t0) / 1000)} s, ${(readFileSync(out).length / 1e6).toFixed(1)} MB; ${audio}${bad.length ? `; błędy: ${bad.join(" | ").slice(0, 400)}` : ""}`);
}

async function stills(c, name, times, data) {
  const { p, srv, info } = await openFilm(c, name, data);
  let at = 0;
  for (const t of times) {
    for (; at < t; at += 1 / 10) await p.evaluate(`film.frame(${at})`); // po kolei, żeby wykonały się dotknięcia
    at = t;
    await p.evaluate(`film.frame(${t})`);
    await p.shot(join(work, `klatka-${name}-${t}.png`));
  }
  console.log(`${name}: ${info.total.toFixed(1)} s, sceny od ${info.cuts.map((x) => x.toFixed(1)).join(", ")}; błędy: ${p.errors.filter((e) => !/not implemented on web/.test(e)).join(" | ") || "brak"}`);
  srv.close();
}

// ------------------------------------------------------------------ grafiki: chwile z filmów z paskiem „Obiad z Promki”
// [film, scena, chwila w scenie (ujemna = od końca), nazwa pliku, inny tytuł, miejsce liczb]
const POSTS = [
  ["plan", 0, -0.5, "1-plan-5-dni"],
  ["piatka", 1, -0.5, "2-obiad-ponizej-5-zl", "Obiad za mniej\nniż *5 zł* za porcję", "478px"],
  ["kuchnia", 1, -0.6, "3-co-zostalo-w-domu", "Masz ryż i jajka?\n*Plan je zużyje*"],
  ["plan", 2, 2.4, "4-lista-zakupow"],
];
async function posts(c, data) {
  await Promise.all(POSTS.map(async ([name, scene, at, file, title, top]) => {
    const { p, srv, info } = await openFilm(c, name, data);
    const end = info.cuts[scene + 1] ?? info.total, t = at < 0 ? end + at : info.cuts[scene] + at;
    for (let x = 0; x < t; x += 0.1) await p.evaluate(`film.frame(${x})`);
    await p.evaluate(`film.still(1560, ${scene}, ${JSON.stringify(title || "")}, ${JSON.stringify(top || "")})`);
    await p.evaluate(`film.frame(${t})`);
    await p.shot(join(ready, `relacja-${file}.png`)); // 1080×1920: relacje i okładki filmów
    await p.evaluate("film.still(1322, 0)");
    await p.shot(join(ready, `post-${file}.png`), { clip: { x: 0, y: 178, width: 1080, height: 1350, scale: 1 } }); // 4:5: posty i karuzela
    srv.close();
  }));
  console.log(`grafiki: ${POSTS.length} posty 1080×1350 i ${POSTS.length} relacje 1080×1920 w ${ready}`);
}

// ------------------------------------------------------------------ start
const [what, ...rest] = process.argv.slice(2);
if (!existsSync(join(www, "index.html"))) { console.error("Najpierw: node skrypty/zbuduj_www.mjs"); process.exit(1); }
const load = () => JSON.parse(readFileSync(join(work, "dane.json"), "utf8"));
const c = await chrome();
try {
  if (what === "dane") await numbers(c, rest[0] === "kuchnia" && load());
  else if (what === "klatki") await stills(c, rest[0], rest[1].split(",").map(Number), load());
  else if (what === "film") {
    const names = rest.length ? rest : Object.keys(FILMS);
    voices(names.flatMap((n) => FILMS[n].scenes.map((s) => sayOf(s, load())))); // jedno zapytanie do lektora na wszystkie filmy
    await Promise.all(names.map((n) => render(c, n, load())));
  } else if (what === "grafiki") await posts(c, load());
  else console.log("Użycie: node reklamy/reklamy.mjs dane | film [nazwy] | klatki <film> <czasy> | grafiki");
} finally { await c.close(); }
