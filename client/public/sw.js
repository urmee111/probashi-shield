// Keeps the last opened version of the app's own files, so the guide and its safety card open without internet.
// Only the page and its files are kept. API answers and anything about a person are never stored.
const CACHE = 'shottikina-shell-v1';

async function save(response) {
  const html = await response.text();
  if (!html.includes('id="root"')) return;
  const cache = await caches.open(CACHE);
  const held = await cache.match('/');
  if (held && await held.text() === html) return;
  const files = [...new Set(html.match(/\/assets\/[\w.-]+/g)), '/favicon.svg'];
  await Promise.all(files.map(async (file) => {
    if (await cache.match(file)) return;
    const copy = await fetch(file);
    // The host answers a missing file with the page itself; keeping that as a script would break the app offline.
    if (!copy.ok || copy.headers.get('content-type')?.includes('text/html')) throw new Error(`Missing ${file}`);
    await cache.put(file, copy);
  }));
  // The page goes in last: until every file is here, the previous complete version stays in use.
  await cache.put('/', new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
  for (const { url } of await cache.keys()) {
    const { pathname } = new URL(url);
    if (pathname !== '/' && !files.includes(pathname)) await cache.delete(url);
  }
}

self.addEventListener('install', event => event.waitUntil(fetch('/').then(save).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok && response.headers.get('content-type')?.includes('text/html')) event.waitUntil(save(response.clone()).catch(() => {}));
      return response;
    }).catch(async () => (await caches.match('/')) ?? Response.error()));
  } else if (url.pathname.startsWith('/assets/') || url.pathname === '/favicon.svg') {
    // ignoreVary: some hosts send "Vary: Origin", which would hide a kept file from the page that asks for it.
    event.respondWith(caches.match(request, { ignoreVary: true }).then(held => held ?? fetch(request)));
  }
});
