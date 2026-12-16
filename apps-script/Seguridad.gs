// Contraseñas, PIN, tokens de sesión y bloqueo por intentos fallidos.
// Los secretos viven en las Propiedades del script (no en la planilla): si alguien ve la planilla,
// no puede deducir contraseñas ni PIN, ni fabricar tokens.

var ZONA = 'America/Guatemala';
var HORAS_SESION = { caporal: 60 * 24, visor: 30 * 24, admin: 12 };

function secreto_(nombre) {
  var p = PropertiesService.getScriptProperties(), v = p.getProperty(nombre);
  if (!v) { v = Utilities.getUuid() + Utilities.getUuid(); p.setProperty(nombre, v); }
  return v;
}

function hex_(bytes) {
  return bytes.map(function (b) { var x = (b < 0 ? b + 256 : b).toString(16); return x.length < 2 ? '0' + x : x; }).join('');
}
function hmac_(texto, clave) { return hex_(Utilities.computeHmacSha256Signature(texto, clave)); }
function sha256_(texto) { return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texto, Utilities.Charset.UTF_8)); }
function aleatorio_() { return Utilities.getUuid().replace(/-/g, ''); }

// hash = sal$hmac repetido. Con el secreto del script, una copia de la planilla no sirve para adivinar.
function hashClave(texto, vueltas) {
  vueltas = vueltas || 200;
  var sal = aleatorio_().slice(0, 16), h = sal + texto, s = secreto_('SECRETO_CLAVES');
  for (var i = 0; i < vueltas; i++) h = hmac_(h + texto, s);
  return vueltas + '$' + sal + '$' + h;
}
function verificarClave(texto, guardado) {
  if (!guardado) return false;
  var p = String(guardado).split('$');
  if (p.length !== 3) return false;
  var vueltas = Number(p[0]), h = p[1] + texto, s = secreto_('SECRETO_CLAVES');
  for (var i = 0; i < vueltas; i++) h = hmac_(h + texto, s);
  return iguales_(h, p[2]);
}
function iguales_(a, b) {
  if (a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
var hashPin = function (pin) { return hashClave(pin, 20); };

// Token = datos.firma (base64 web). Datos: id de usuario, versión (cambia al desactivar o cambiar contraseña) y vencimiento.
function crearToken(u) {
  var horas = HORAS_SESION[u.rol] || 12;
  var datos = Utilities.base64EncodeWebSafe(JSON.stringify({ u: u.id, v: u.version || 0, e: Date.now() + horas * 3600e3 }));
  return datos + '.' + hmac_(datos, secreto_('SECRETO_TOKENS'));
}
function usuarioDeToken(token) {
  var p = String(token || '').split('.');
  if (p.length !== 2 || !iguales_(hmac_(p[0], secreto_('SECRETO_TOKENS')), p[1])) return null;
  var d;
  try { d = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(p[0])).getDataAsString()); } catch (e) { return null; }
  if (!d || d.e < Date.now()) return null;
  var u = buscar('Usuarios', 'id', d.u);
  if (!u || !u.activo || (u.version || 0) !== d.v) return null;
  return u;
}

// Bloqueo: 5 intentos fallidos en 10 minutos
function bloqueado(clave) { return Number(CacheService.getScriptCache().get('f:' + clave) || 0) >= 5; }
function fallo(clave) {
  var c = CacheService.getScriptCache(), n = Number(c.get('f:' + clave) || 0) + 1;
  c.put('f:' + clave, String(n), 600);
}
function exito(clave) { CacheService.getScriptCache().remove('f:' + clave); }

// Fechas en hora de Guatemala
function hoy() { return Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd'); }
function ahora() { return Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd HH:mm:ss'); }
function sumarDias(f, n) {
  var p = f.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
  return Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd');
}

function nuevoQr() { return aleatorio_(); }
function huellaQr(t) { return t ? sha256_('SIBA:' + t) : null; }

function registrar(usuario, accion, detalle) {
  try { insertar('Registro', [{ en: ahora(), usuario_id: usuario ? usuario.id : null, accion: accion, detalle: detalle || '' }]); } catch (e) { /* el registro nunca debe frenar la operación */ }
}
