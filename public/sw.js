/*
 * Lets ESB Brand open without a connection. It keeps the screens and their code; it never keeps
 * data: /api always goes to the network (the app stores its own encrypted copy, src/store/offline.js).
 */
const CACHE = 'esb-app-v1';
const PAGES = ['/', '/brand', '/calendar', '/catalog', '/clients', '/commissions', '/dental', '/derma', '/front-desk', '/inbox', '/institute', '/inventory', '/kitchen', '/marketing', '/memberships', '/orders', '/people', '/procedures', '/progress', '/reports', '/rooms', '/sales', '/settings', '/staff', '/tasks'];

async function keepPage(cache, path) {
  const res = await fetch(path, { cache: 'reload' });
  if (!res.ok) return [];
  const html = await res.clone().text();
  await cache.put(path, res);
  return [...html.matchAll(/\/_next\/static\/[^"'\\\s)]+/g)].map((m) => m[0]);
}

async function keepAll() {
  const cache = await caches.open(CACHE);
  const found = await Promise.all(PAGES.map((p) => keepPage(cache, p).catch(() => [])));
  const files = new Set([...found.flat(), '/favicon.svg', '/manifest.webmanifest']);
  await Promise.all([...files].map(async (f) => { if (!(await cache.match(f))) await cache.add(f).catch(() => {}); }));
  // Fonts are named inside the stylesheets.
  for (const f of [...files].filter((x) => x.includes('.css'))) {
    const css = await (await cache.match(f))?.text();
    for (const m of (css || '').matchAll(/url\(["']?([^"')]+\.woff2)/g)) {
      const url = new URL(m[1], new URL(f, location.origin)).pathname;
      if (!(await cache.match(url))) await cache.add(url).catch(() => {});
    }
  }
  // Drop code from older versions.
  if (found.every((x) => x.length)) for (const r of await cache.keys()) { const p = new URL(r.url).pathname; if (p.startsWith('/_next/static/') && !files.has(p) && !p.endsWith('.woff2')) await cache.delete(r); }
}

self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(keepAll()); });
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
/** Download everything again only when a new version is out, or a screen is missing. */
async function keepIfNew() {
  const cache = await caches.open(CACHE);
  const code = (html) => [...html.matchAll(/\/_next\/static\/[^"'\\\s)]+/g)].map((m) => m[0]).sort().join();
  const saved = await Promise.all(PAGES.map((p) => cache.match(p)));
  const res = await fetch('/', { cache: 'reload' });
  if (!res.ok) return;
  if (saved.every(Boolean) && code(await saved[0].text()) === code(await res.text())) return;
  await keepAll();
}
self.addEventListener('message', (e) => { if (e.data === 'refresh') e.waitUntil(keepIfNew().catch(() => {})); });

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        return await fetch(e.request, { signal: AbortSignal.timeout(5000) });
      } catch {
        const path = url.pathname.replace(/(.)\/$/, '$1');
        return (await cache.match(path)) || (await cache.match('/')) || Response.error();
      }
    })());
    return;
  }
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/') || url.pathname === '/favicon.svg') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(url.pathname);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok) cache.put(url.pathname, res.clone());
      return res;
    })());
  }
});
