/* Macht die App ohne Netz startbar und merkt sich Kacheln, die man schon gesehen hat */
const SHELL = 'faehrte-app-7';
const TILES = 'faehrte-kacheln';
const API = 'faehrte-antworten';
const TOURS = 'faehrte-touren';
// Feste Obergrenze, damit das Gerät nicht vollläuft: gemessen sind es je nach Gegend 58 bis 80 KB je Kachel, also rund 40 MB auf
// dem Telefon und 85 MB am Rechner. Was am längsten daliegt, geht zuerst. Gespeicherte Touren zählen nicht dazu
const SMALL = /Mobi|Android|iPhone|iPad/.test(navigator.userAgent);
const MAX = { [TILES]: SMALL ? 500 : 1100, [API]: SMALL ? 90 : 160 };
const STEP = { [TILES]: 40, [API]: 12 };

const TILE_HOSTS = ['tiles.openfreemap.org', 'tiles.mapterhorn.com', 'tiles.maps.eox.at', 'tile.waymarkedtrails.org'];
const API_HOSTS = ['api.open-meteo.com', 'api.brightsky.dev', 'api.weather.gov', 'api.inaturalist.org', 'de.wikipedia.org', 'en.wikipedia.org', 'www.wikidata.org', 'hiking.waymarkedtrails.org', 'photon.komoot.io', 'services.swpc.noaa.gov'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(['./', './manifest.webmanifest', './icon.svg', './icon-192.png'])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((l) => Promise.all(l.filter((k) => k.startsWith('faehrte-app-') && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Eine Unwetterwarnung angetippt: die laufende Wanderung nach vorn holen
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => (l[0] ? l[0].focus() : self.clients.openWindow('./'))));
});

const puts = {};
async function store(name, req, res) {
  // Undurchsichtige Antworten blähen den Speicher auf und lassen sich nicht prüfen
  if (!res.ok || res.type === 'opaque') return;
  const c = await caches.open(name);
  await c.put(req, res);
  puts[name] = (puts[name] ?? STEP[name] - 1) + 1;
  if (MAX[name] && puts[name] % STEP[name] === 0) {
    const keys = await c.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX[name]))) await c.delete(k);
  }
}
const kept = (req) => caches.match(req, { ignoreVary: true });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (req.mode === 'navigate') {
      e.respondWith(
        fetch(req)
          .then((res) => {
            const copy = res.clone();
            if (res.ok) e.waitUntil(caches.open(SHELL).then((c) => c.put('./', copy)));
            return res;
          })
          .catch(() => kept('./')),
      );
      return;
    }
    // Gebaute Dateien tragen ihren Inhalt im Namen und ändern sich nie
    if (url.pathname.includes('/assets/')) {
      e.respondWith(kept(req).then((hit) => hit || fetch(req).then((res) => (e.waitUntil(store(SHELL, req, res.clone())), res))));
      return;
    }
    e.respondWith(fetch(req).then((res) => (e.waitUntil(store(SHELL, req, res.clone())), res)).catch(async () => (await kept(req)) || Response.error()));
    return;
  }
  if (TILE_HOSTS.includes(url.hostname)) {
    e.respondWith(kept(req).then((hit) => hit || fetch(req).then((res) => (e.waitUntil(store(TILES, req, res.clone())), res))));
    return;
  }
  if (API_HOSTS.includes(url.hostname) && req.mode === 'cors') {
    e.respondWith(fetch(req).then((res) => (e.waitUntil(store(API, req, res.clone())), res)).catch(async () => (await kept(req)) || Response.error()));
  }
});
