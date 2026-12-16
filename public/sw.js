// Guarda la app de campo en el teléfono para abrirla sin señal. Los datos viajan por /api y no se guardan aquí.
const CACHE = 'siba-campo-v2';
const ARCHIVOS = ['/campo', '/campo.js', '/app.css', '/manifest.webmanifest', '/img/icono.png', '/vendor/jsQR.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !ARCHIVOS.includes(url.pathname)) return;
  // Primero la red (versión más nueva); si no hay señal, la copia guardada
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && !r.redirected) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(url.pathname, copia)); }
    return r;
  }).catch(() => caches.match(url.pathname)));
});
