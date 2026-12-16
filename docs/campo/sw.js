// Guarda la app de campo en el teléfono la primera vez que se abre, para que abra y funcione sin señal.
// Los datos no pasan por aquí: viajan al servidor de Apps Script y se guardan en el teléfono (localStorage).
const CACHE = 'siba-campo-v3';
const ARCHIVOS = ['./', 'index.html', 'campo.js', 'manifest.webmanifest', '../app.css', '../api.js', '../config.js', '../img/icono.png', '../vendor/jsQR.js']
  .map(f => new URL(f, self.location).href);
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('siba-campo') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url); url.search = ''; url.hash = '';
  if (!ARCHIVOS.includes(url.href)) return;
  // Primero la red (versión más nueva). Sin señal, o con señal tan débil que tarda más de 3.5 s, la copia guardada.
  e.respondWith((async () => {
    const guardada = await caches.match(url.href);
    const red = fetch(e.request).then(r => {
      if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(url.href, copia)); }
      return r;
    });
    if (!guardada) return red;
    return Promise.race([red, new Promise(ok => setTimeout(() => ok(guardada), 3500))]).catch(() => guardada);
  })());
});
