// Service worker: zawsze najpierw sieć (świeże promocje i poprawki aplikacji),
// a kopia z pamięci tylko bez internetu albo gdy sieć nie odpowie w 4 sekundy.
const VERSION = "ozp-v13";
const SHELL = [
  "./", "index.html", "styles.css", "app.js", "engine.js", "planner.js", "platform.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png",
  "data/recipes.json", "data/ingredients.json", "data/offers.json",
];

self.addEventListener("install", (e) => {
  // cache: "reload" = prosto z serwera, z pominięciem pamięci przeglądarki (inaczej do nowej wersji mógłby trafić stary plik)
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  // "no-cache" = zapytaj serwer, czy plik się zmienił (przy braku zmian odpowiedź 304 jest malutka)
  const net = fetch(req.mode === "navigate" ? req : new Request(req, { cache: "no-cache" })).then((res) => {
    if (res.ok) cache.put(req, res.clone());
    return res;
  });
  net.catch(() => {});
  const hit = cache.match(req, { ignoreSearch: true });
  const slow = new Promise((r) => setTimeout(r, 4000)).then(() => hit.then((h) => h || net));
  try {
    return await Promise.race([net, slow]);
  } catch {
    return (await hit) || Response.error();
  }
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(networkFirst(e.request));
});
