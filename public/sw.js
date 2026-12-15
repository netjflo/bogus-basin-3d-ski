// Bogus Basin 3D service worker: network-first for pages, stale-while-revalidate for app assets + data,
// plus a bounded runtime cache for terrain/imagery/glyph tiles so recently viewed areas work with weak signal.
const APP = 'bb3d-app-v941';
const TILES = 'bb3d-tiles-v94';
const MAX_TILES = 3000;
let puts = 0;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (![APP, TILES].includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));
async function trim() {
  const c = await caches.open(TILES); const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url);
  const same = u.origin === self.location.origin;
  const tile = /elevation-tiles-prod|arcgisonline\.com|nationalmap\.gov|openfreemap\.org/.test(u.href);
  if (!same && !tile) return; // Google tiles etc. go straight to network
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => { caches.open(APP).then((c) => c.put(req, r.clone())); return r; }).catch(async () => (await caches.match(req)) || Response.error()));
    return;
  }
  if (same && /status\.json$|firebase-config\.json$/.test(u.pathname)) {
    // live data: always try the network, fall back to the last copy offline
    const key = u.origin + u.pathname;
    e.respondWith(fetch(req).then((r) => { if (r.ok) caches.open(APP).then((c) => c.put(key, r.clone())); return r; }).catch(async () => (await caches.match(key)) || Response.error()));
    return;
  }
  e.respondWith((async () => {
    const cache = await caches.open(tile ? TILES : APP);
    const hit = await cache.match(req);
    const net = fetch(req).then((r) => {
      if (r.ok) { cache.put(req, r.clone()); if (tile && ++puts % 100 === 0) trim(); }
      return r;
    }).catch(() => hit || Response.error());
    return hit || net;
  })());
});
