// Bogus Basin 3D service worker: stale-while-revalidate for the app + bundled data,
// plus a bounded runtime cache for terrain/imagery tiles so recently viewed areas work with weak signal.
const APP = 'bb3d-app-v1';
const TILES = 'bb3d-tiles-v1';
const MAX_TILES = 2500;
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
  const tile = /elevation-tiles-prod|arcgisonline\.com/.test(u.href);
  if (!same && !tile) return; // Google tiles etc. go straight to network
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
