// Scenariusze filmów. Liczby (data) bierze z działającej aplikacji skrypt reklamy.mjs, więc po odświeżeniu promocji
// wystarczy wyrenderować filmy jeszcze raz. *gwiazdki* w tytule = żółte tło. say = tekst lektora.

const ONES = ["", "jeden", "dwa", "trzy", "cztery", "pięć", "sześć", "siedem", "osiem", "dziewięć", "dziesięć", "jedenaście", "dwanaście", "trzynaście",
  "czternaście", "piętnaście", "szesnaście", "siedemnaście", "osiemnaście", "dziewiętnaście"];
const TENS = ["", "", "dwadzieścia", "trzydzieści", "czterdzieści", "pięćdziesiąt", "sześćdziesiąt", "siedemdziesiąt", "osiemdziesiąt", "dziewięćdziesiąt"];
const HUNDREDS = ["", "sto", "dwieście", "trzysta", "czterysta", "pięćset", "sześćset", "siedemset", "osiemset", "dziewięćset"];
/** Liczba słowami (1–999): lektor czyta cyfry różnie. */
export const slownie = (n) => [HUNDREDS[Math.floor(n / 100)], n % 100 < 20 ? ONES[n % 100] : `${TENS[Math.floor((n % 100) / 10)]} ${ONES[n % 10]}`].join(" ").replace(/\s+/g, " ").trim();
const zl = (x) => x.toFixed(2).replace(".", ",");
const lower = (s) => s[0].toLowerCase() + s.slice(1);

/** Skąd wzięła się cena obiadu: drobny tekst pod liczbami. */
const COST = (d) => `<div class="note">Koszt zużytych składników na porcję (gotując 2), ceny z gazetek z ${d.date}, bez rzeczy z szafki (np. olej, mąka, przyprawy).</div>`;

const END = {
  bg: "green", phone: true, say: "Obiad z Promki. Za darmo i bez zakładania konta.", min: 3.4,
  run(s) { s.cam(-0.1, 0.5, { y: 740 }); s.scroll(0, 0.7, 0); }, // telefon zjeżdża pod napisy, aplikacja wraca na górę
  end: { text: "Plan posiłków i lista zakupów<br>z gazetek sklepów", cta: "Za darmo, bez konta", url: "sankii444.github.io/obiad-z-promki" },
};

export const FILMS = {
  // 1. Ile to kosztuje: plan na 5 dni dla dwóch osób
  plan: {
    app: (d) => ({ prefs: d.plan.prefs, plan: d.plan.saved }),
    scenes: [
      {
        bg: "yellow", big: true, phone: true, size: 98, title: "Jedzenie na 5 dni\ndla dwóch osób",
        say: (d) => `Jedzenie na pięć dni, dla dwóch osób. Niecałe ${slownie(d.plan.do)} złotych.`,
        run(s) {
          const d = s.data.plan;
          s.$("#big").style.top = "496px";
          s.$("#big").innerHTML = `<div class="num"><span></span> <small>zł</small></div><div class="pills"><span>śniadania</span><span>obiady</span><span>kolacje</span></div>
            <div class="note">Plan z aplikacji na ${d.range}: ${d.meals} posiłków po 2 porcje. Ceny z gazetek z ${s.data.date}, bez rzeczy z szafki (np. olej, mąka, przyprawy).</div>`;
          s.cam(-1, -0.5, { y: 900 }); // telefon wygląda zza dolnej krawędzi i czeka na następną scenę
          s.cam(0, 0.7, { y: 560 });
          s.cam(1.2, s.dur - 0.2, { y: 470 }); // powolny najazd, żeby plansza nie stała w miejscu
          const n = s.$("#big .num span");
          n.textContent = zl(d.till * 0.4);
          s.anim(0, 1.1, (p) => { n.textContent = zl(d.till * (0.4 + 0.6 * p)); });
          [...document.querySelectorAll("#big .pills span")].forEach((el, i) => {
            el.style.opacity = 0;
            s.anim(0.75 + i * 0.16, 1.1 + i * 0.16, (p) => { el.style.opacity = p; el.style.transform = `translateY(${(1 - p) * 36}px)`; });
          });
        },
      },
      {
        bg: "green", phone: true, title: "Plan z\n*dzisiejszych gazetek*",
        say: "Taki plan aplikacja układa sama. Z promocji, które trwają dzisiaj.",
        run(s) {
          s.cam(-0.12, 0.5, { y: 0 });
          s.scroll(1.5, s.dur - 0.15, () => Math.min(1500, s.q("#planDays").scrollHeight - 500));
        },
      },
      {
        bg: "cream", phone: true, title: "Lista zakupów\n*od razu gotowa*",
        say: "Do tego lista zakupów, podzielona na sklepy i na dni.",
        run(s) {
          const w = () => s.q("#openList").ownerDocument.defaultView;
          s.at(0, () => w().scrollTo(0, w().scrollY + s.q("#openList").getBoundingClientRect().top - 250)); // przycisk w widocznej części ekranu
          s.tap("#openList", 0.55);
          s.scroll(1.0, 1.7, 365, true);
          const box = (i) => () => s.qa("#sheet [data-line]")[i];
          s.tap(box(0), 2.05); s.tap(box(1), 2.5); s.tap(box(2), 2.95);
        },
      },
      {
        bg: "yellow", phone: true, title: "Proste przepisy\ndo 60 minut",
        say: "I proste przepisy. Każdy najwyżej godzina.",
        run(s) {
          s.at(0, () => { const w = s.q("#sheet").ownerDocument.defaultView; s.q("#sheet").close(); w.scrollTo(0, s.qa("#planDays .meal-row")[1].getBoundingClientRect().top + w.scrollY - 130); });
          s.tap(() => s.qa("#planDays .meal-row")[1], 0.5);
          s.scroll(1.15, s.dur - 0.25, () => { const w = s.q("#sheet").ownerDocument.defaultView; const ol = s.q("#planDays ol, #planDays .steps"); return ol ? ol.getBoundingClientRect().top + w.scrollY - 190 : w.scrollY + 700; });
        },
      },
      END,
    ],
  },

  // 2. Ustawienia pod siebie: dieta, sprzęt, zapasy
  kuchnia: {
    app: (d) => ({ prefs: { days: 5, servings: 2 }, plan: { ...d.plan.saved, seed: d.kitchen.seed } }),
    async before({ q }) { q("#filtersBtn").click(); q("#filters").ownerDocument.defaultView.scrollTo(0, 0); },
    scenes: [
      {
        bg: "cream", phone: true, title: "Nie jesz mięsa?\nNie masz *piekarnika?*",
        say: "Nie jesz mięsa? Nie masz piekarnika?",
        run(s) {
          const w = () => s.q("#filters").ownerDocument.defaultView;
          s.at(0, () => w().scrollTo(0, 110));
          s.tap('#dietSeg [data-v="wege"]', 0.85);
          s.scroll(1.1, 1.75, () => s.q("#equipChips").getBoundingClientRect().top + w().scrollY - 330);
          s.tap('#equipChips [data-eq="piekarnik"]', 2.15);
        },
      },
      {
        bg: "yellow", phone: true, title: "W domu został\nryż i jajka?",
        say: "W domu został ryż i jajka? Zaznacz, a plan zużyje je najpierw.",
        run(s) {
          const w = () => s.q("#filters").ownerDocument.defaultView;
          s.scroll(0, 0.55, () => s.q("#homeChips").getBoundingClientRect().top + w().scrollY - 250);
          const chip = (name) => () => s.qa("#homeChips .chip").find((b) => b.textContent.trim() === name);
          s.tap(chip("Ryż"), 2.1); s.tap(chip("Jajka"), 2.75); // „Zaznacz…”
        },
      },
      {
        bg: "green", phone: true, title: "Plan układa się\n*pod Ciebie*",
        say: "I masz plan pod siebie. Z tego, co jest dziś w promocji.",
        run(s) {
          const w = () => s.q("#filters").ownerDocument.defaultView;
          s.at(0, () => { s.q("#filtersDone").click(); w().scrollTo(0, 0); });
          s.scroll(1.5, s.dur - 0.15, () => 1100);
        },
      },
      END,
    ],
  },

  // 3. Obiady poniżej 5 zł za porcję
  piatka: {
    app: () => ({ prefs: { days: 3, servings: 2, meals: ["obiad"] } }),
    async before({ q }) { q("[data-tab=recipes]").click(); q("#list").ownerDocument.defaultView.scrollTo(0, 0); },
    scenes: [
      {
        bg: "yellow", big: true, phone: true, size: 112, title: "Obiad za mniej\nniż 5 zł?",
        say: (d) => `Obiad za mniej niż pięć złotych? Dziś jest ich ${slownie(d.lunches.n)}.`,
        run(s) {
          s.$("#big").style.top = "506px";
          s.$("#big").innerHTML = `<div class="num" style="font-size:340px"><span></span></div><div class="sub">takich obiadów znajdziesz dziś<br>w aplikacji</div>${COST(s.data)}`;
          s.cam(-1, -0.5, { y: 1100 });
          s.cam(0, 0.7, { y: 790 });
          s.cam(1.4, s.dur - 0.3, { y: 700 });
          const n = s.$("#big .num span"), sub = s.$("#big .sub"), note = s.$("#big .note");
          n.textContent = "0"; n.style.opacity = sub.style.opacity = note.style.opacity = 0;
          s.anim(0.8, 1.9, (p) => { n.style.opacity = Math.min(1, p * 4); n.textContent = Math.round(s.data.lunches.n * p); });
          s.anim(1.2, 1.6, (p) => { sub.style.opacity = p; note.style.opacity = 0.84 * p; });
        },
      },
      {
        bg: "green", big: true, title: "Na przykład te",
        say: (d) => `Na przykład: ${lower(d.lunches.list[0].name)}, ${lower(d.lunches.list[1].name)} albo ${lower(d.lunches.list[2].name)}.`,
        run(s) {
          s.cam(-0.1, 0.5, { y: 800 });
          s.at(0, () => {
            s.$("#big").style.top = "392px";
            s.$("#big").innerHTML = s.data.lunches.list.slice(0, 4).map((x) => `<div class="dish" style="opacity:0"><span><b>${x.name}</b><small>${x.time} min</small></span><i>${zl(x.cost)} zł</i></div>`).join("") + COST(s.data);
            [...document.querySelectorAll("#big .dish")].forEach((el, i) => s.anim(0.2 + i * 0.5, 0.55 + i * 0.5, (p) => { el.style.opacity = p; el.style.transform = `translateX(${(1 - p) * 160}px)`; }));
          });
        },
      },
      {
        bg: "cream", phone: true, title: "Składniki, ceny\n*i prosty przepis*",
        say: "Każdy ma listę składników, cenę i przepis krok po kroku.",
        run(s) {
          const w = () => s.q("#list").ownerDocument.defaultView;
          s.cam(-0.12, 0.5, { y: 0 });
          s.at(0, () => w().scrollTo(0, w().scrollY + s.qa("#list .meal-row")[0].getBoundingClientRect().top - 240));
          s.tap(() => s.qa("#list .meal-row")[0], 0.85);
          s.scroll(1.4, s.dur - 0.2, () => { const ol = s.q("#list ol, #list .steps"); return ol ? ol.getBoundingClientRect().top + w().scrollY - 190 : w().scrollY + 700; });
        },
      },
      END,
    ],
  },
};

export const sayOf = (scene, data) => (typeof scene.say === "function" ? scene.say(data) : scene.say);
