const CACHE = 'tacit-v9';
const SCOPE = new URL(self.registration.scope);
const PAGE = SCOPE.href;
const PAGE_PATHS = [SCOPE.pathname, SCOPE.pathname + 'index.html', SCOPE.pathname + 'index'];
const ASSETS = [
  './', 'manifest.webmanifest',
  'icons/tacit.svg', 'icons/tacit-maskable.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-512-maskable.png',
  'icons/apple-touch-icon.png', 'icons/favicon.ico', 'icons/favicon-32.png',
  'fonts/readex-latin.woff2', 'fonts/readex-arabic.woff2',
  'css/tacit.css', 'css/panel.css',
  'js/boot.js', 'js/normalize.js', 'js/links.js', 'js/providers.js', 'js/fihrist.js', 'js/catalog.js', 'js/engine.js', 'js/calc.js',
  'js/sensitive.js', 'js/store.js', 'js/search.js', 'js/search-worker.js', 'js/i18n.js', 'js/clipaccess.js', 'js/color.js', 'js/sky.js',
  'js/timers.js', 'js/tools.js', 'js/gen.js', 'js/compose.js', 'js/importers.js', 'js/backup.js', 'js/ui.js', 'js/lazy.js', 'js/panel.js',
  'js/app.js', 'js/start.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(ASSETS.map(asset => new Request(asset, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('tacit-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function respond(request, page) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(page ? PAGE : request);
  return hit || fetch(request);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  const page = request.mode === 'navigate';
  if (page && !PAGE_PATHS.includes(url.pathname)) return;
  event.respondWith(respond(request, page));
});
