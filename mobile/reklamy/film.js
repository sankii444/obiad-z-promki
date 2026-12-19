// Silnik filmów reklamowych: prawdziwa aplikacja (mobile/www) w ramce telefonu i oś czasu.
// Klatka zależy tylko od czasu, więc film jest płynny niezależnie od szybkości komputera. Scenariusze: filmy.js.
import { FILMS } from "./filmy.js";

export const $ = (s, el = document) => el.querySelector(s);
const clamp = (x) => Math.min(1, Math.max(0, x));
const out = (x) => 1 - (1 - clamp(x)) ** 3;
const inOut = (x) => { const c = clamp(x); return c < 0.5 ? 4 * c ** 3 : 1 - (-2 * c + 2) ** 3 / 2; };
const back = (x) => { const c = clamp(x) - 1; return 1 + 2.4 * c ** 3 + 1.4 * c ** 2; }; // lekkie odbicie na końcu
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const frame = $("#app");
const app = () => frame.contentWindow;
const q = (s) => app().document.querySelector(s);
const qa = (s) => [...app().document.querySelectorAll(s)];
async function until(fn, what, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) { const v = fn(); if (v) return v; }
  throw new Error(`nie doczekano się: ${what}`);
}

/** Wczytuje aplikację z podanymi ustawieniami i zapisanym planem; marginesy ekranu jak w telefonie z wyspą. */
async function open({ prefs = {}, plan = null } = {}) {
  localStorage.clear();
  localStorage.setItem("ozp-prefs-v1", JSON.stringify(prefs));
  localStorage.setItem("ozp-plan-v1", JSON.stringify(plan));
  localStorage.setItem("ozp-fav-v1", "[]");
  frame.src = `/app/index.html?${Math.random()}`;
  await new Promise((r) => frame.addEventListener("load", r, { once: true }));
  const css = await (await fetch("/app/styles.css")).text();
  const st = app().document.createElement("style");
  st.textContent = `${css.replaceAll("env(safe-area-inset-top)", "50px").replaceAll("env(safe-area-inset-bottom)", "18px")}
    *, *::before, *::after { transition: none !important; animation: none !important; } :focus { outline: none !important; } .toast { display: none !important; }`;
  app().document.head.append(st);
  await until(() => qa("#planDays .meal-row").length, "plan");
  app().scrollTo(0, 0);
}

// ------------------------------------------------------------------ oś czasu
let film, scenes, events, anims, taps, total = 0, done = 0;
const COLORS = {
  green: ["var(--green)", "var(--green-2)", "#fff"], cream: ["var(--cream-2)", "var(--cream)", "var(--ink)"],
  yellow: ["var(--yellow)", "#f8d46f", "#1e2416"],
};

/** „Plan z *dzisiejszych gazetek*” → słowa do animacji; fragment w gwiazdkach dostaje żółte tło. */
const words = (text) => text.split("\n").map((line) => (line.match(/\*[^*]+\*|\S+/g) || [])
  .map((w) => (w.startsWith("*") ? `<span class="m">${w.slice(1, -1)}</span>` : `<span>${w}</span>`)).join(" ")).join("<br>");

/** Pomocnik sceny: czasy względem jej początku. */
function helper(sc) {
  const T = (t) => sc.t0 + t;
  const anim = (a, b, fn, ease = inOut) => anims.push({ a: T(a), b: T(b), fn, ease });
  return {
    dur: sc.dur, data: film.data, q, qa, $,
    at: (t, fn) => events.push({ t: T(t), fn }),
    anim,
    /** Dotknięcie elementu aplikacji w chwili t. */
    tap(sel, t, { quiet = false } = {}) {
      taps.push({ t: T(t), sel, quiet });
      events.push({ t: T(t), fn: () => { const el = typeof sel === "function" ? sel() : q(sel); if (!el) throw new Error(`brak elementu: ${sel}`); el.click(); app().document.activeElement?.blur(); } });
    },
    /** Przewijanie strony (albo okna listy) od bieżącego miejsca do „to”: liczba albo funkcja. */
    scroll(a, b, to, sheet = false) {
      const box = () => (sheet ? q("#sheet") : app().document.scrollingElement);
      let from = null, goal = 0;
      anim(a, b, (p) => {
        if (from === null) { from = box().scrollTop; goal = typeof to === "function" ? to() : to; }
        box().scrollTop = from + (goal - from) * p;
      });
    },
    /** Kamera: powiększenie telefonu i przesunięcie w górę (piksele sceny). */
    cam: (a, b, z) => anims.push({ a: T(a), b: T(b), cam: z, ease: inOut }),
  };
}

async function start(name, durations, data) {
  film = { ...FILMS[name], data };
  scenes = []; events = []; anims = []; taps = []; total = 0;
  $("#end .mark").innerHTML = await (await fetch("/app/icons/icon.svg")).text();
  film.scenes.forEach((s, i) => { scenes.push({ ...s, t0: total, dur: durations[i] }); total += durations[i]; });
  // warstwy tła: jedna na scenę, kolejna wjeżdża kołem
  $("#bg").innerHTML = scenes.map((s) => `<div class="layer" style="background:${COLORS[s.bg][0]}"><div class="blob" style="background:${COLORS[s.bg][1]}"></div></div>`).join("");
  $("#titles").innerHTML = scenes.map((s) => {
    return `<div class="layer" style="color:${COLORS[s.bg][2]}"><div class="title ${s.bg}" ${s.size ? `style="font-size:${s.size}px"` : ""}>${words(s.title || "")}</div></div>`;
  }).join("");
  await open(film.app?.(data) || {});
  await film.before?.({ q, qa, until, sleep });
  for (const s of scenes) s.run?.(helper(s));
  events.sort((a, b) => a.t - b.t);
  done = 0;
  await document.fonts.ready;
  return { total, taps: taps.filter((x) => !x.quiet).map((x) => x.t), cuts: scenes.map((s) => s.t0) };
}

/** Rysuje chwilę t (kolejne wywołania z rosnącym czasem). */
async function draw(t) {
  while (done < events.length && events[done].t <= t) { await events[done].fn(); done++; }
  const now = Math.max(0, scenes.findLastIndex((s) => t >= s.t0));
  // tło
  scenes.forEach((s, i) => {
    const el = $("#bg").children[i], p = i === 0 ? 1 : out((t - s.t0 + 0.12) / 0.5);
    el.style.visibility = i <= now + 1 && p > 0 && i >= now - 1 ? "visible" : "hidden";
    el.style.clipPath = p >= 1 ? "none" : `circle(${p * 2300}px at 540px 1500px)`;
  });
  // napisy: słowa wskakują po kolei, poprzednie znikają w górę
  scenes.forEach((s, i) => {
    const box = $("#titles").children[i], local = t - s.t0, left = s.t0 + s.dur - t;
    const on = local > -0.05 && left > -0.02;
    box.style.display = on ? "" : "none";
    if (!on) return;
    const bye = i < scenes.length - 1 ? clamp(1 - left / 0.16) : 0;
    box.style.opacity = 1 - bye;
    box.style.transform = `translateY(${-46 * bye}px)`;
    box.querySelectorAll(".title span").forEach((w, k) => {
      const p = i === 0 ? (local - k * 0.05 + 0.2) / 0.28 : (local - 0.06 - k * 0.055) / 0.3; // pierwsza klatka filmu ma już tekst
      w.style.opacity = clamp(p * 1.6);
      w.style.transform = `translateY(${(1 - back(p)) * 52}px) scale(${0.9 + 0.1 * out(p)})`;
    });
  });
  // telefon: wjazd, kamera, wyjazd przed planszą końcową
  const first = scenes.findIndex((s) => s.phone), last = scenes.findLastIndex((s) => s.phone);
  const phone = $("#phone");
  if (first < 0 || t < scenes[first].t0 - 0.05 || t > scenes[last].t0 + scenes[last].dur + 0.3) phone.style.visibility = "hidden";
  else {
    const come = first === 0 ? 1 : back((t - scenes[first].t0) / 0.62);
    const go = last < scenes.length - 1 ? inOut((t - (scenes[last].t0 + scenes[last].dur - 0.18)) / 0.42) : 0;
    const cam = { z: 1, x: 0, y: 0, r: 0 };
    for (const a of anims) if (a.cam && t >= a.a) { const p = a.ease((t - a.a) / (a.b - a.a)); for (const k in a.cam) cam[k] += (a.cam[k] - cam[k]) * p; }
    phone.style.visibility = "visible";
    phone.style.transform = `translate(${cam.x}px, ${cam.y + (1 - come) * 1300 + go * 1700}px) rotate(${cam.r + (1 - come) * 5}deg) scale(${cam.z})`;
  }
  for (const a of anims) if (a.fn && t >= a.a && !a.end) { const p = (t - a.a) / (a.b - a.a); a.fn(a.ease(p)); if (p >= 1) a.end = true; }
  // palec: pojawia się przed dotknięciem, potem rozchodzi się koło
  const tp = taps.find((x) => t >= x.t - 0.34 && t <= x.t + 0.34);
  const tap = $("#tap"), rip = $("#ripple");
  tap.style.opacity = rip.style.opacity = 0;
  if (tp) {
    if (t <= tp.t || !tp.pos) {
      const el = typeof tp.sel === "function" ? tp.sel() : q(tp.sel);
      if (el) { const r = el.getBoundingClientRect(); tp.pos = [r.left + Math.min(r.width / 2, 170), r.top + r.height / 2]; }
    }
    if (tp.pos) {
      for (const el of [tap, rip]) { el.style.left = `${tp.pos[0]}px`; el.style.top = `${tp.pos[1]}px`; }
      const d = t - tp.t;
      tap.style.opacity = d < 0 ? out((d + 0.34) / 0.2) : 1 - out(d / 0.24);
      tap.style.transform = `scale(${d < 0 ? 1.5 - 0.6 * out((d + 0.34) / 0.34) : 0.9})`;
      if (d >= 0) { rip.style.opacity = 1 - out(d / 0.34); rip.style.transform = `scale(${0.9 + 1.1 * out(d / 0.34)})`; }
    }
  }
  // plansza końcowa
  const sc = scenes[now], end = $("#end");
  end.style.display = sc.end ? "block" : "none";
  if (sc.end) {
    const l = t - sc.t0, pop = (el, d, dy = 60) => { const p = (l - d) / 0.42; el.style.opacity = clamp(p * 1.8); el.style.translate = `0 ${(1 - back(p)) * dy}px`; };
    $("#end p").innerHTML = sc.end.text; $("#end .cta").textContent = sc.end.cta; $("#end .url").textContent = sc.end.url;
    const m = $("#end .mark"), p = (l - 0.12) / 0.5;
    m.style.opacity = clamp(p * 2); m.style.transform = `scale(${0.6 + 0.4 * back(p)}) rotate(${(1 - out(p)) * -14}deg)`;
    pop($("#end h1"), 0.26); pop($("#end p"), 0.42); pop($("#end .cta"), 0.62); pop($("#end .url"), 0.78);
    $("#end .cta").style.scale = 1 + 0.02 * Math.sin(Math.max(0, l - 1.2) * 5);
  }
  $("#big").style.visibility = sc.big ? "visible" : "hidden";
  $("#big").style.color = COLORS[sc.bg][2];
  return t;
}

/** Nieruchoma grafika z bieżącej chwili filmu: pasek z nazwą na wysokości y, opcjonalnie inny tytuł sceny. */
async function still(y, scene, title, bigTop) {
  document.body.classList.add("still");
  $("#brand .mark").innerHTML = await (await fetch("/app/icons/icon.svg")).text();
  $("#brand").style.top = `${y}px`;
  if (title) $("#titles").children[scene].querySelector(".title").innerHTML = words(title);
  if (bigTop) $("#big").style.top = bigTop;
}

window.film = { start, frame: draw, still, open, q, qa, until, sleep, ease: { out, inOut, back, clamp } };
window.gotowe = true;
