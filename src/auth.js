const crypto = require('crypto');
const { db } = require('./db');

// El caporal trabaja en campo, a veces sin señal: su sesión dura 30 días en el teléfono
const horasSesion = rol => (rol === 'caporal' ? 30 * 24 : 12);

function hash(secret) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(secret), salt, 32);
  return 'scrypt$' + salt.toString('hex') + '$' + key.toString('hex');
}
function verify(secret, stored) {
  if (!stored) return false;
  const [, s, k] = stored.split('$');
  const key = crypto.scryptSync(String(secret), Buffer.from(s, 'hex'), 32);
  return crypto.timingSafeEqual(key, Buffer.from(k, 'hex'));
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function crearSesion(res, usuarioId, secure, rol) {
  const token = crypto.randomBytes(32).toString('hex'), hrs = horasSesion(rol);
  db.prepare('INSERT INTO sesiones(token,usuario_id,expira) VALUES(?,?,?)').run(token, usuarioId, Date.now() + hrs * 3600e3);
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${hrs * 3600}${secure ? '; Secure' : ''}`);
}
function cerrarSesion(req, res) {
  const t = parseCookies(req).sid;
  if (t) db.prepare('DELETE FROM sesiones WHERE token=?').run(t);
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
}

// Middleware: carga req.user si la sesión es válida
function cargarUsuario(req, res, next) {
  const t = parseCookies(req).sid;
  if (t) {
    const u = db.prepare(`SELECT u.id,u.usuario,u.nombre,u.rol,u.persona_id FROM sesiones s JOIN usuarios u ON u.id=s.usuario_id
                          WHERE s.token=? AND s.expira>? AND u.activo=1`).get(t, Date.now());
    if (u) req.user = u;
  }
  next();
}
const requiere = (...roles) => (req, res, next) => {
  if (!req.user) return req.path.startsWith('/api/') ? res.status(401).json({ ok: false, msg: 'Sesión vencida' }) : res.redirect('/login');
  if (roles.length && !roles.includes(req.user.rol)) return res.status(403).send('No tiene permiso para esta acción.');
  next();
};

// Protección básica CSRF: los POST deben venir del mismo sitio
function mismoOrigen(req, res, next) {
  if (req.method !== 'POST') return next();
  const o = req.headers.origin;
  if (o && new URL(o).host !== req.headers.host) return res.status(403).send('Origen no permitido');
  next();
}

// Límite simple de intentos fallidos (login y PIN)
const intentos = new Map();
function bloqueado(clave) {
  const r = intentos.get(clave);
  return r && r.n >= 5 && Date.now() - r.t < 10 * 60e3;
}
function fallo(clave) {
  const r = intentos.get(clave) || { n: 0, t: Date.now() };
  r.n++; r.t = Date.now(); intentos.set(clave, r);
}
const exito = clave => intentos.delete(clave);

module.exports = { hash, verify, crearSesion, cerrarSesion, cargarUsuario, requiere, mismoOrigen, bloqueado, fallo, exito };
