// Service worker: zawsze najpierw sieć (świeże promocje i poprawki aplikacji),
// a kopia z pamięci tylko bez internetu albo gdy sieć nie odpowie w 4 sekundy.
const VERSION = "ozp-v7";
const SHELL = [
  "./", "index.html", "styles.css", "app.js", "engine.js", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png",
  "data/recipes.json", "data/ingredients.json", "data/offers.json", "data/photos.json",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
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

// Zdjęcia dań się nie zmieniają (nowe zdjęcia = nowy VERSION), więc najpierw pamięć, a sieć tylko za pierwszym razem.
// Nie ma ich w SHELL: każde pobiera się dopiero wtedy, gdy danie pojawi się na ekranie.
async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(url.pathname.includes("/img/dania/") ? cacheFirst(e.request) : networkFirst(e.request));
});
