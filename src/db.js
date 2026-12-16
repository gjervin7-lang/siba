// Base de datos SQLite (módulo nativo de Node 22+). Un solo archivo: data/siba.db
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.SIBA_DB || path.join(__dirname, '..', 'data', 'siba.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS config (k TEXT PRIMARY KEY, v TEXT);

CREATE TABLE IF NOT EXISTS personas (
  id INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
  puesto TEXT NOT NULL DEFAULT 'Aplicador',          -- puesto habitual: Caporal, Mezclador, Aplicador
  pin_hash TEXT,                                      -- PIN de 4 dígitos para confirmar su firma
  activo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY,
  usuario TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('admin','caporal')),
  pass_hash TEXT NOT NULL,
  persona_id INTEGER REFERENCES personas(id),
  activo INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sesiones (
  token TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  expira INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS firmas (
  id INTEGER PRIMARY KEY,
  persona_id INTEGER NOT NULL REFERENCES personas(id) ON DELETE CASCADE,
  png BLOB NOT NULL,
  principal INTEGER NOT NULL DEFAULT 0,
  creado TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS pantes (
  codigo TEXT PRIMARY KEY,
  area REAL,
  empresa TEXT
);

-- Cuadrilla: lo que el caporal registra temprano (puestos, bombas y personas)
CREATE TABLE IF NOT EXISTS cuadrillas (
  id INTEGER PRIMARY KEY,
  fecha TEXT NOT NULL,                                -- YYYY-MM-DD
  tipo TEXT NOT NULL CHECK (tipo IN ('motor','matabi','manual')),
  nota TEXT,
  creado_por INTEGER REFERENCES usuarios(id),
  creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS miembros (
  id INTEGER PRIMARY KEY,
  cuadrilla_id INTEGER NOT NULL REFERENCES cuadrillas(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL,
  puesto TEXT NOT NULL CHECK (puesto IN ('Caporal','Mezclador','Aplicador')),
  bomba TEXT,
  persona_id INTEGER NOT NULL REFERENCES personas(id),
  confirmado_en TEXT,                                 -- cuándo confirmó con su PIN
  firma_id INTEGER REFERENCES firmas(id) ON DELETE SET NULL
);

-- Orden de aplicación: sale de la bitácora
CREATE TABLE IF NOT EXISTS ordenes (
  id INTEGER PRIMARY KEY,
  numero INTEGER NOT NULL UNIQUE,
  fecha TEXT NOT NULL,
  pante TEXT,
  trabajo TEXT,
  bombas_texto TEXT,
  equipo TEXT,
  tipo TEXT,                                          -- motor / matabi / manual (derivado del equipo)
  responsable TEXT,
  fin_hora TEXT,
  clima TEXT,
  cuadrilla_id INTEGER REFERENCES cuadrillas(id) ON DELETE SET NULL,
  vinculo_manual INTEGER NOT NULL DEFAULT 0,
  importado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS orden_items (
  id INTEGER PRIMARY KEY,
  orden_id INTEGER NOT NULL REFERENCES ordenes(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL,
  tipo_insumo TEXT, insumo TEXT, ia TEXT,
  dosis REAL, ud_dosis TEXT, toneles REAL, total REAL, ud_total TEXT,
  proposito TEXT, dias_cosecha REAL, reingreso REAL, marca TEXT
);

CREATE TABLE IF NOT EXISTS registro (
  id INTEGER PRIMARY KEY,
  en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  usuario_id INTEGER, accion TEXT, detalle TEXT
);

CREATE INDEX IF NOT EXISTS ix_ordenes_fecha ON ordenes(fecha);
CREATE INDEX IF NOT EXISTS ix_cuadrillas_fecha ON cuadrillas(fecha, tipo);
`);

// Columnas agregadas después de la primera versión
for (const sql of [
  'ALTER TABLE cuadrillas ADD COLUMN cliente_uid TEXT',          // id generado en el teléfono (sincronización sin señal)
  'ALTER TABLE miembros ADD COLUMN recibido_en TEXT',            // cuándo llegó al servidor una confirmación hecha sin señal
  'ALTER TABLE personas ADD COLUMN qr_token TEXT',               // código secreto impreso en el carné QR
]) { try { db.exec(sql); } catch { /* ya existe */ } }
// Cada persona tiene su código de carné; el teléfono solo conoce su huella (sha256), nunca el código
const nuevoQr = () => require('crypto').randomBytes(16).toString('hex');
const huellaQr = t => (t ? require('crypto').createHash('sha256').update('SIBA:' + t).digest('hex') : null);
for (const p of db.prepare('SELECT id FROM personas WHERE qr_token IS NULL').all()) db.prepare('UPDATE personas SET qr_token=? WHERE id=?').run(nuevoQr(), p.id);
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_cuadrillas_uid ON cuadrillas(cliente_uid)');

const DEFAULTS = {
  empresa_orden: 'Sociedad Productiva, S.A. / Barberena Santa Rosa',
  empresa_boleta: 'Berry Natural S.A',
  cultivo: 'Mora Tupi',
  frecuencia: 'Diaria',
  version_orden: '03',
};
for (const [k, v] of Object.entries(DEFAULTS)) db.prepare('INSERT OR IGNORE INTO config(k,v) VALUES(?,?)').run(k, v);

const cfg = () => Object.fromEntries(db.prepare('SELECT k,v FROM config').all().map(r => [r.k, r.v]));

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

function log(usuarioId, accion, detalle) {
  db.prepare('INSERT INTO registro(usuario_id,accion,detalle) VALUES(?,?,?)').run(usuarioId ?? null, accion, detalle ?? null);
}

const TIPOS = { motor: 'Bombas de motor / Maruyama', matabi: 'Mochilas Matabi', manual: 'Fertilización manual' };

// Clasifica el texto "Equipo Utilizado" de la bitácora
function tipoDeEquipo(equipo) {
  const e = String(equipo || '').toLowerCase();
  if (/matabi|mochila/.test(e)) return 'matabi';
  if (/motor|maruyama/.test(e)) return 'motor';
  if (/manual/.test(e)) return 'manual';
  return null;
}

// Vincula órdenes sin cuadrilla con la cuadrilla del mismo día y tipo (si hay exactamente una)
function autoVincular() {
  const pend = db.prepare('SELECT id, fecha, tipo FROM ordenes WHERE cuadrilla_id IS NULL AND vinculo_manual=0 AND tipo IS NOT NULL').all();
  const find = db.prepare('SELECT id FROM cuadrillas WHERE fecha=? AND tipo=?');
  const set = db.prepare('UPDATE ordenes SET cuadrilla_id=? WHERE id=?');
  let n = 0;
  for (const o of pend) {
    const c = find.all(o.fecha, o.tipo);
    if (c.length === 1) { set.run(c[0].id, o.id); n++; }
  }
  return n;
}

module.exports = { db, cfg, tx, log, TIPOS, tipoDeEquipo, autoVincular, nuevoQr, huellaQr };
