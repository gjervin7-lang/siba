// Copia de seguridad de la base de datos (incluye personal, firmas, cuadrillas y órdenes).
//   node scripts/respaldo.js --destino "C:\Users\Oficina\Google Drive\SIBA respaldos" [--dias 60]
// Usa VACUUM INTO: la copia es consistente aunque el sistema esté en uso.
// Conserva los últimos N días de respaldos (por defecto 60) y borra los más antiguos de esa carpeta.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const arg = n => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };
const origen = process.env.SIBA_DB || path.join(__dirname, '..', 'data', 'siba.db');
const destino = arg('destino') || process.env.SIBA_RESPALDOS || path.join(__dirname, '..', 'respaldos');
const dias = Math.max(1, +(arg('dias') || 60));

if (!fs.existsSync(origen)) { console.error('No existe la base de datos:', origen); process.exit(1); }
fs.mkdirSync(destino, { recursive: true });

const sello = new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', '-');
const archivo = path.join(destino, `siba_${sello}.db`);
if (fs.existsSync(archivo)) fs.unlinkSync(archivo);

const db = new DatabaseSync(origen);
db.exec(`VACUUM INTO '${archivo.replace(/'/g, "''")}'`);
db.close();

const limite = Date.now() - dias * 864e5;
let borrados = 0;
for (const f of fs.readdirSync(destino)) {
  if (!/^siba_\d{4}-\d{2}-\d{2}_\d{2}-\d{2}\.db$/.test(f)) continue;
  const p = path.join(destino, f);
  if (fs.statSync(p).mtimeMs < limite) { fs.unlinkSync(p); borrados++; }
}
console.log(`Respaldo listo: ${archivo} (${(fs.statSync(archivo).size / 1024).toFixed(0)} KB)` + (borrados ? ` · ${borrados} antiguos borrados` : ''));
