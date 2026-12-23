/* MS LearnSpace service worker (generated at build time; do not edit dist/sw.js)
 *
 * Caching policy
 * --------------
 *  - API, uploads, backend static files, anything cross-origin, anything that
 *    is not a GET, and anything carrying an Authorization header are NEVER
 *    handled here: they always go straight to the network and are never
 *    stored. No authenticated or business data can be served stale.
 *  - Page navigations are network-first. If the network is unreachable the
 *    user gets the offline page, which states clearly that nothing was saved.
 *  - Content-hashed build assets (/assets/*) are immutable, so they are served
 *    cache-first. A new build has new file names, and the previous version's
 *    cache is deleted when the new worker activates.
 */
const VERSION = '__SW_VERSION__';
const PRECACHE = 'learnspace-precache-' + VERSION;
const CACHE_PREFIX = 'learnspace-';
const OFFLINE_URL = '/offline.html';
const PRECACHE_URLS = __PRECACHE_URLS__;
const NEVER_CACHE = ['/api/', '/uploads/', '/static/', '/sw.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(PRECACHE).then(async (cache) => {
      // The offline page must be available; everything else is best effort.
      await cache.add(new Request(OFFLINE_URL, { cache: 'reload' }));
      await Promise.allSettled(
        PRECACHE_URLS.filter((url) => url !== OFFLINE_URL).map((url) => cache.add(new Request(url, { cache: 'reload' })))
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== PRECACHE).map((name) => caches.delete(name))
      );
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.disable().catch(() => undefined);
      }
      await self.clients.claim();
    })()
  );
});

// The page asks the waiting worker to take over once the user accepts the update.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

const isCacheable = (response) => response && response.ok && response.type === 'basic';

const cacheFirst = async (request) => {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (isCacheable(response)) {
    const cache = await caches.open(PRECACHE);
    cache.put(request, response.clone()).catch(() => undefined);
  }
  return response;
};

const staleWhileRevalidate = async (request) => {
  const cache = await caches.open(PRECACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (isCacheable(response)) cache.put(request, response.clone()).catch(() => undefined);
      return response;
    })
    .catch(() => undefined);
  return cached || (await network) || Response.error();
};

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER_CACHE.some((prefix) => url.pathname.startsWith(prefix))) return;
  if (request.headers.has('Authorization') || request.headers.has('Range')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const offline = await caches.match(OFFLINE_URL);
        return offline || new Response('You are offline.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
      })
    );
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (url.pathname.startsWith('/icons/') || url.pathname === '/favicon.png' || url.pathname === '/manifest.webmanifest') {
    event.respondWith(staleWhileRevalidate(request));
  }
});
