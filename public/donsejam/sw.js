// 돈세잼 service worker: app-shell cache so a repeat open does not wait on the network for HTML/JS/CSS.
//  - install: precache the shell (./, index.html, manifest, icons) bypassing the HTTP cache.
//  - navigations: network-first (deploys show up on the next open), cache fallback when offline/slow.
//  - same-origin static GETs (hashed Vite /assets/*, ./*.js, ./*.css, icons): stale-while-revalidate.
//  - anything cross-origin (Supabase, Google), /api/*, or carrying Authorization: untouched, never cached.
//  - a new build = new BUILD stamp (tools/sync_to_fromlilo.sh) → new cache name; activate drops old caches,
//    app.js shows the '새 버전이 있어요' toast while this worker waits and posts SKIP_WAITING on click.
const BUILD = '20261203070959';
const CACHE = 'donsejam-' + BUILD;
const SHELL = ['./', './index.html', './manifest.webmanifest?v=3', './icon.svg?v=3', './favicon.png?v=3', './apple-touch-icon.png?v=3', './icon-192.png?v=3', './icon-512.png?v=3'];
const NAV_TIMEOUT = 4000, MAX_RUNTIME = 60;
const scopePath = new URL(self.registration.scope).pathname;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('donsejam-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('message', e => { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });

function cacheable(req) {
  if (req.method !== 'GET') return false;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return false;
  if (req.headers.has('Authorization') || req.headers.has('authorization')) return false;
  if (url.pathname.startsWith('/api/')) return false;
  // Only the app's own files: everything under the scope plus the site-level hashed bundle dir.
  return url.pathname.startsWith(scopePath) || url.pathname.startsWith('/assets/');
}

const ok = res => res && (res.ok || res.type === 'opaqueredirect');

async function put(req, res) {
  if (!ok(res) || res.type !== 'basic') return;
  const c = await caches.open(CACHE);
  await c.put(req, res.clone());
  // Hashed bundles pile up across deploys; keep the runtime set bounded (FIFO over insertion order).
  if (new URL(req.url).pathname.startsWith('/assets/')) {
    const keys = (await c.keys()).filter(k => new URL(k.url).pathname.startsWith('/assets/'));
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_RUNTIME))) await c.delete(k);
  }
}

async function navigate(req) {
  const c = await caches.open(CACHE);
  const net = fetch(req).then(res => { if (ok(res)) put(req, res.clone()); return res; });
  try {
    const res = await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(Error('timeout')), NAV_TIMEOUT))]);
    if (ok(res)) return res;
    throw Error('bad status');
  } catch {
    net.catch(() => {});
    return (await c.match(req, { ignoreSearch: true })) || (await c.match('./index.html')) || (await c.match('./')) || net;
  }
}

async function swr(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req);
  const net = fetch(req).then(res => { put(req, res.clone()); return res; }).catch(() => undefined);
  if (hit) { net.catch(() => {}); return hit; }
  const res = await net;
  if (res) return res;
  return Response.error();
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.mode === 'navigate') {
    if (new URL(req.url).origin === self.location.origin) e.respondWith(navigate(req));
    return;
  }
  if (!cacheable(req)) return;
  e.respondWith(swr(req));
});
