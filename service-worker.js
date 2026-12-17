/* A small network-first cache for the single-page personal profile. */
const CACHE = 'arad-profile-v22';
const CORE = [
  '/',
  '/offline.html',
  '/dist/output.css',
  '/assets/css/ux.css',
  '/assets/css/motion.css?v=20261111-story-scroll-v3',
  '/assets/css/interaction-hub.css?v=20261011-dotlight-v6',
  '/assets/css/page-extras.css?v=20261110-unobstructed-mobile-v2',
  '/assets/css/neuro-focus.css?v=20261111-lenses-v4',
  '/animations.js?v=20261111-story-scroll-v3',
  '/assets/js/theme-init.js',
  '/assets/js/site-ui.js',
  '/assets/js/interaction-hub.js?v=20261011-theme-v6'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))),
    self.clients.claim()
  ]));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== 'GET') return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then(cache => cache.put(request, copy)));
      }
      return response;
    }).catch(async () => {
      const cached = await caches.match(request, {ignoreSearch: true});
      if (cached) return cached;
      const offline = await caches.match('/offline.html');
      if (!offline) return Response.error();
      return new Response(await offline.text(), {
        status: 503, statusText: 'Service Unavailable',
        headers: {'Content-Type': 'text/html; charset=utf-8'}
      });
    }));
    return;
  }

  if (CORE.includes(url.pathname) || CORE.some(path => path.startsWith(url.pathname + '?'))) {
    event.respondWith(fetch(request).catch(() => caches.match(request)));
  }
});
