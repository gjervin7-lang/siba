// Servidor de desarrollo: sirve las páginas de docs/ y responde en /api como lo haría Apps Script.
//   node dev/servidor.js [--puerto 8080] [--datos dev/datos.json] [--clave admin12345]
// Con --clave instala la base (hojas y usuario admin) si está vacía.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { crear } = require('./gas');

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const PUERTO = +arg('puerto', 8080);
const RAIZ = path.join(__dirname, '..', 'docs');
const gas = crear({ archivo: arg('datos', path.join(__dirname, 'datos.json')) });
if (arg('clave') && !gas.estado.hojas.Usuarios) console.log(gas.instalar(arg('clave')));

const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png',
  '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api' && req.method === 'POST') {
    let cuerpo = '';
    req.on('data', c => { cuerpo += c; });
    req.on('end', () => {
      let r;
      try { r = JSON.parse(gas.ctx.doPost({ postData: { contents: cuerpo } }).getContent()); gas.guardar(); }
      catch (e) { console.error(e); r = { ok: false, error: e.message }; }
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(r));
    });
    return;
  }
  // En desarrollo, config.js apunta a este mismo servidor
  if (url.pathname.endsWith('/config.js')) { res.writeHead(200, { 'Content-Type': TIPOS['.js'], 'Cache-Control': 'no-cache' }); return res.end("window.SIBA_CONFIG = { api: '/api' };"); }
  let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p.endsWith('/')) p += 'index.html';
  const archivo = path.join(RAIZ, p);
  if (!archivo.startsWith(RAIZ) || !fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) { res.writeHead(404); return res.end('No encontrado'); }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(archivo).pipe(res);
}).listen(PUERTO, () => console.log(`SIBA (desarrollo) en http://localhost:${PUERTO}`));
