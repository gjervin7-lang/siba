// SIBA · servidor completo en un solo archivo. Copie TODO este texto y péguelo en el editor de Apps Script.
// Generado desde la carpeta apps-script/ con: node dev/unir.js (no lo edite a mano).

// ===================== Codigo.gs =====================
// SIBA · servidor en Google Apps Script.
// Se publica como aplicación web. Cada pedido llega por POST con {accion, token, ...datos} y responde JSON.
// Las páginas (GitHub Pages) envían el cuerpo como text/plain para evitar la verificación previa del navegador (CORS).

// accion: [roles permitidos, función, ¿escribe?]
// Se arma dentro de una función: Apps Script ejecuta cada archivo en orden y las funciones de otros archivos
// podrían no existir todavía al cargar este.
function acciones_() {
  return {
  'login': [null, accionLogin, false],
  'yo': ['admin,visor,caporal', function (u) { return { usuario: publicoUsuario(u) }; }, false],

  'campo.datos': ['admin,caporal', function (u) { return datosCampo(u); }, false],
  'campo.sincronizar': ['admin,caporal', sincronizarCampo, true],

  'ordenes.listar': ['admin,visor', listarOrdenes, false],
  'ordenes.detalle': ['admin,visor', detalleOrden, false],
  'ordenes.vincular': ['admin', vincularOrden, true],
  'ordenes.importar': ['admin', importarOrdenes, true],
  'imprimir.datos': ['admin,visor', datosImpresion, false],

  'cuadrillas.listar': ['admin,visor', listarCuadrillas, false],
  'cuadrillas.detalle': ['admin,visor', detalleCuadrilla, false],
  'cuadrillas.guardar': ['admin', guardarCuadrillaAdmin, true],
  'cuadrillas.eliminar': ['admin', eliminarCuadrilla, true],

  'personal.listar': ['admin', listarPersonal, false],
  'personal.guardar': ['admin', guardarPersona, true],
  'personal.qrNuevo': ['admin', qrNuevo, true],
  'personal.carnes': ['admin', datosCarnes, false],
  'catalogos.importar': ['admin', importarCatalogos, true],
  'pantes.listar': ['admin', listarPantes, false],
  'pantes.guardar': ['admin', guardarPante, true],
  'pantes.eliminar': ['admin', eliminarPante, true],

  'firmas.subir': ['admin', subirFirma, true],
  'firmas.principal': ['admin', firmaPrincipal, true],
  'firmas.eliminar': ['admin', eliminarFirma, true],
  'firmas.ver': ['admin,visor', verFirmas, false],

  'usuarios.listar': ['admin', listarUsuarios, false],
  'usuarios.guardar': ['admin', guardarUsuario, true],
  'config.leer': ['admin,visor', function () { return { config: config() }; }, false],
  'config.guardar': ['admin', guardarConfig, true]
  };
}

function doGet() {
  return ContentService.createTextOutput('SIBA: servidor en funcionamiento.').setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  var r, p;
  try { p = JSON.parse(e.postData.contents); }
  catch (err) { p = null; }
  if (!p) r = { ok: false, error: 'Pedido inválido.' };
  else {
    try { r = atender(p); }
    catch (err) {
      var m = err && err.message ? err.message : String(err);
      r = { ok: false, error: 'Error del servidor: ' + m + (/is not defined|no está definid/i.test(m) ? ' — Falta código: pegue el archivo completo instalar/SIBA-servidor.gs.' : '') };
    }
  }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}

function atender(p) {
  olvidarTablas();
  var a = acciones_()[p && p.accion];
  if (!a) return { ok: false, error: 'Acción desconocida.' };
  var u = null;
  if (a[0]) {
    u = usuarioDeToken(p.token);
    if (!u) return { ok: false, sesion: true, error: 'Su sesión venció. Ingrese de nuevo.' };
    if (a[0].split(',').indexOf(u.rol) < 0) return { ok: false, error: 'Su usuario no tiene permiso para esto.' };
  }
  var lock = null;
  if (a[2]) {
    lock = LockService.getScriptLock();
    if (!lock.tryLock(25000)) return { ok: false, error: 'El servidor está ocupado. Intente de nuevo en un momento.' };
    olvidarTablas(); // relee todo dentro del bloqueo
  }
  try {
    var res = a[1](u, p) || {};
    res.ok = res.ok !== false;
    return res;
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  } finally {
    if (lock) { SpreadsheetApp.flush(); lock.releaseLock(); }
  }
}

function publicoUsuario(u) { return { id: u.id, usuario: u.usuario, nombre: u.nombre, rol: u.rol, persona_id: u.persona_id }; }

function accionLogin(_, p) {
  var usuario = String(p.usuario || '').trim().toLowerCase(), clave = 'login:' + usuario;
  if (bloqueado(clave)) return { ok: false, error: 'Demasiados intentos. Espere 10 minutos.' };
  var u = null;
  leer('Usuarios').forEach(function (x) { if (String(x.usuario).toLowerCase() === usuario && x.activo) u = x; });
  if (!u || !verificarClave(String(p.clave || ''), u.pass_hash)) { fallo(clave); return { ok: false, error: 'Usuario o contraseña incorrectos.' }; }
  exito(clave);
  registrar(u, 'login');
  return { token: crearToken(u), usuario: publicoUsuario(u) };
}

// ---------- Ajustes ----------
var CONFIG_INICIAL = {
  empresa_orden: 'Sociedad Productiva, S.A. / Barberena Santa Rosa',
  empresa_boleta: 'Berry Natural S.A',
  cultivo: 'Mora Tupi',
  frecuencia: 'Diaria',
  version_orden: '03'
};
function config() {
  var c = {};
  for (var k in CONFIG_INICIAL) c[k] = CONFIG_INICIAL[k];
  leer('Config').forEach(function (r) { c[r.clave] = r.valor; });
  return c;
}
function guardarConfig(u, p) {
  var filas = leer('Config');
  for (var k in CONFIG_INICIAL) {
    if (p.config[k] === undefined) continue;
    var v = String(p.config[k]).slice(0, 120), f = null;
    filas.forEach(function (r) { if (r.clave === k) f = r; });
    if (f) { f.valor = v; actualizar('Config', f); } else insertar('Config', [{ clave: k, valor: v }]);
  }
  registrar(u, 'ajustes');
  return { config: config() };
}

// ---------- Instalación (se ejecuta una vez desde el menú SIBA de la planilla) ----------
function onOpen() {
  SpreadsheetApp.getUi().createMenu('SIBA')
    .addItem('1. Instalar / crear administrador', 'instalarDesdeMenu')
    .addToUi();
}
function instalarDesdeMenu() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('SIBA', 'Contraseña para el usuario "admin" (al menos 8 caracteres):', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var m = instalar(r.getResponseText());
  ui.alert('SIBA', m, ui.ButtonSet.OK);
}
function instalar(claveAdmin) {
  if (String(claveAdmin || '').length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
  Object.keys(ESQUEMA).forEach(hoja_);
  var vacia = libro_().getSheetByName('Hoja 1') || libro_().getSheetByName('Sheet1');
  if (vacia && libro_().getSheets().length > 1) libro_().deleteSheet(vacia);
  carpetaFirmas_();
  secreto_('SECRETO_CLAVES'); secreto_('SECRETO_TOKENS');
  olvidarTablas();
  var a = buscar('Usuarios', 'usuario', 'admin');
  if (a) { a.pass_hash = hashClave(claveAdmin); a.activo = 1; a.version = (a.version || 0) + 1; actualizar('Usuarios', a); }
  else insertar('Usuarios', [{ id: siguienteId('Usuarios'), usuario: 'admin', nombre: 'Administrador', rol: 'admin', pass_hash: hashClave(claveAdmin), activo: 1, version: 0 }]);
  return 'Listo. Hojas creadas y usuario "admin" preparado. Ahora publique el script como aplicación web (Implementar → Nueva implementación).';
}

// ===================== Tablas.gs =====================
// Tablas sobre Google Sheets: cada hoja es una tabla con encabezados en la fila 1.
// Todo se guarda como texto (formato "@") para que Sheets no convierta fechas, PIN ni números de bomba.
// Columnas con ":n" se leen como número; con ":j" se guardan como JSON.

var ESQUEMA = {
  Config: ['clave', 'valor'],
  Usuarios: ['id:n', 'usuario', 'nombre', 'rol', 'pass_hash', 'persona_id:n', 'activo:n', 'version:n'],
  Personas: ['id:n', 'nombre', 'puesto', 'pin_hash', 'qr_token', 'activo:n'],
  Firmas: ['id:n', 'persona_id:n', 'archivo_id', 'principal:n', 'creado'],
  Pantes: ['codigo', 'area:n', 'empresa'],
  // Una fila por cuadrilla; los miembros (puesto, bomba, persona y su confirmación) van juntos en JSON
  // modalidad (solo mochilas Matabi): fumigacion, inyectada o tronqueada. Va al final para no mover columnas existentes.
  Cuadrillas: ['uid', 'fecha', 'tipo', 'nota', 'creado_por:n', 'creado_en', 'actualizado_en', 'miembros:j', 'modalidad'],
  Ordenes: ['numero:n', 'fecha', 'pante', 'trabajo', 'bombas_texto', 'equipo', 'tipo', 'responsable', 'fin_hora', 'clima',
    'cuadrilla_uid', 'vinculo_manual:n', 'importado_en'],
  Items: ['numero:n', 'pos:n', 'tipo_insumo', 'insumo', 'ia', 'dosis:n', 'ud_dosis', 'toneles:n', 'total:n', 'ud_total',
    'proposito', 'dias_cosecha:n', 'reingreso:n', 'marca'],
  Registro: ['en', 'usuario_id:n', 'accion', 'detalle']
};

var _cacheTablas = {}, _encabezadoListo = {};

function libro_() { return SpreadsheetApp.getActiveSpreadsheet(); }

function columnas_(nombre) {
  return ESQUEMA[nombre].map(function (c) { var p = c.split(':'); return { k: p[0], t: p[1] || '' }; });
}

function hoja_(nombre) {
  var ss = libro_(), sh = ss.getSheetByName(nombre);
  if (!sh) {
    var cols = columnas_(nombre);
    sh = ss.insertSheet(nombre);
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, cols.length).setValues([cols.map(function (c) { return c.k; })]).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else if (!_encabezadoListo[nombre]) {
    // Columnas agregadas en una versión nueva: se escribe su encabezado en la hoja que ya existía
    var cs = columnas_(nombre), ancho = Math.max(sh.getLastColumn(), 1);
    if (ancho < cs.length) {
      sh.getRange(1, ancho + 1, sh.getMaxRows(), cs.length - ancho).setNumberFormat('@');
      sh.getRange(1, ancho + 1, 1, cs.length - ancho).setValues([cs.slice(ancho).map(function (c) { return c.k; })]).setFontWeight('bold');
    }
  }
  _encabezadoListo[nombre] = true;
  return sh;
}

function aCelda_(v, t) {
  if (v === null || v === undefined) return '';
  if (t === 'j') return JSON.stringify(v);
  return String(v);
}
function deCelda_(v, t) {
  if (v === '' || v === null || v === undefined) return t === 'j' ? [] : null;
  if (t === 'n') { var n = Number(v); return isNaN(n) ? null : n; }
  if (t === 'j') { try { return JSON.parse(v); } catch (e) { return []; } }
  return String(v);
}

// Lee toda la tabla como lista de objetos. Cada objeto recuerda su fila en la hoja (_fila).
function leer(nombre) {
  if (_cacheTablas[nombre]) return _cacheTablas[nombre];
  var sh = hoja_(nombre), cols = columnas_(nombre), n = sh.getLastRow() - 1, filas = [];
  if (n > 0) {
    var vals = sh.getRange(2, 1, n, cols.length).getValues();
    for (var i = 0; i < vals.length; i++) {
      var o = { _fila: i + 2 }, vacia = true;
      for (var j = 0; j < cols.length; j++) {
        o[cols[j].k] = deCelda_(vals[i][j], cols[j].t);
        if (vals[i][j] !== '') vacia = false;
      }
      if (!vacia) filas.push(o);
    }
  }
  _cacheTablas[nombre] = filas;
  return filas;
}

// Sheets no escribe fuera del tamaño de la hoja (una hoja nueva tiene 1000 filas): agrega filas cuando hace falta
function asegurarFilas_(sh, ultima) {
  var max = sh.getMaxRows();
  if (ultima > max) sh.insertRowsAfter(max, Math.max(ultima - max, 500));
}

function fila_(nombre, o) { return columnas_(nombre).map(function (c) { return aCelda_(o[c.k], c.t); }); }

function insertar(nombre, objs) {
  if (!objs.length) return;
  var sh = hoja_(nombre), cols = columnas_(nombre), desde = sh.getLastRow() + 1;
  asegurarFilas_(sh, desde + objs.length - 1);
  var rango = sh.getRange(desde, 1, objs.length, cols.length);
  rango.setNumberFormat('@');
  rango.setValues(objs.map(function (o) { return fila_(nombre, o); }));
  var t = _cacheTablas[nombre];
  objs.forEach(function (o, i) { o._fila = desde + i; if (t) t.push(o); });
}

// Sobrescribe la fila de un objeto leído antes (mismo ID = mismo registro)
function actualizar(nombre, o) {
  if (!o._fila) throw new Error('Registro sin fila');
  var cols = columnas_(nombre);
  hoja_(nombre).getRange(o._fila, 1, 1, cols.length).setValues([fila_(nombre, o)]);
}

// Reemplaza todo el contenido de la tabla (para cargas masivas: más rápido que borrar fila por fila)
function reescribir(nombre, objs) {
  var sh = hoja_(nombre), cols = columnas_(nombre), n = sh.getLastRow() - 1;
  if (n > 0) sh.getRange(2, 1, n, cols.length).clearContent();
  if (objs.length) {
    asegurarFilas_(sh, objs.length + 1);
    var r = sh.getRange(2, 1, objs.length, cols.length);
    r.setNumberFormat('@');
    r.setValues(objs.map(function (o) { return fila_(nombre, o); }));
  }
  objs.forEach(function (o, i) { o._fila = i + 2; });
  _cacheTablas[nombre] = objs.slice();
}

function borrar(nombre, o) {
  var sh = hoja_(nombre);
  // Sheets no permite borrar la última fila libre de una hoja: en ese caso solo se vacía
  if (sh.getMaxRows() <= 2) sh.getRange(o._fila, 1, 1, columnas_(nombre).length).clearContent();
  else sh.deleteRow(o._fila);
  delete _cacheTablas[nombre];
}

function siguienteId(nombre) {
  var max = 0;
  leer(nombre).forEach(function (o) { if (o.id > max) max = o.id; });
  return max + 1;
}

function buscar(nombre, campo, valor) {
  var t = leer(nombre);
  for (var i = 0; i < t.length; i++) if (t[i][campo] === valor) return t[i];
  return null;
}

function olvidarTablas() { _cacheTablas = {}; }

// ===================== Seguridad.gs =====================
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

// ===================== Campo.gs =====================
// Cuadrillas y confirmaciones: lo que usa la app de campo del caporal.
// Regla de envío: cada registro trae un ID creado en el teléfono. Reenviar el mismo ID nunca duplica.

var TIPOS = { motor: 'Bombas de motor / Maruyama', matabi: 'Mochilas Matabi', manual: 'Fertilización manual' };
var PUESTOS = ['Caporal', 'Mezclador', 'Aplicador'];
// Forma de aplicar con mochila Matabi. En la orden se reconoce por el texto de la columna Trabajo.
var MODALIDADES = { fumigacion: 'Fumigación', inyectada: 'Inyectada', tronqueada: 'Tronqueada' };

function modalidadDeTrabajo(trabajo) {
  var t = String(trabajo || '').toLowerCase();
  if (/inyect/.test(t)) return 'inyectada';
  if (/tronque/.test(t)) return 'tronqueada';
  return 'fumigacion';
}
// Clave para vincular: día + equipo, y en Matabi también la modalidad
function claveVinculo_(fecha, tipo, modalidad) { return fecha + '|' + tipo + '|' + (tipo === 'matabi' ? (modalidad || '') : ''); }

function tipoDeEquipo(equipo) {
  var e = String(equipo || '').toLowerCase();
  if (/matabi|mochila/.test(e)) return 'matabi';
  if (/motor|maruyama/.test(e)) return 'motor';
  if (/manual/.test(e)) return 'manual';
  return null;
}

function puedeVer(u, c) { return !!c && (u.rol === 'admin' || u.rol === 'visor' || c.creado_por === u.id); }
function personasActivas_() { return leer('Personas').filter(function (p) { return p.activo; }); }

// Convierte lo que envía el formulario en la lista de miembros, validando todo
function leerCuadrilla(d) {
  if (!TIPOS[d.tipo]) throw new Error('Elija el tipo de equipo.');
  var modalidad = d.tipo === 'matabi' ? String(d.modalidad || '') : '';
  if (modalidad && !MODALIDADES[modalidad]) throw new Error('Modalidad inválida.');
  if (d.tipo === 'matabi' && !modalidad && d.exigirModalidad) throw new Error('Elija si fue fumigación, inyectada o tronqueada.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha || '')) throw new Error('Fecha inválida.');
  if (d.fecha > hoy()) throw new Error('No se pueden registrar fechas futuras.');
  var activos = {};
  personasActivas_().forEach(function (p) { activos[p.id] = true; });
  var ms = [], cap = Number(d.caporal);
  if (!activos[cap]) throw new Error('Elija al caporal.');
  ms.push({ puesto: 'Caporal', bomba: null, persona_id: cap });
  if (d.tipo !== 'manual' && d.mezclador) {
    if (!activos[Number(d.mezclador)]) throw new Error('Mezclador inválido.');
    ms.push({ puesto: 'Mezclador', bomba: null, persona_id: Number(d.mezclador) });
  }
  (d.aplicadores || []).forEach(function (a, i) {
    if (!a || !a.persona_id) return;
    if (!activos[Number(a.persona_id)]) throw new Error('Persona inválida en la fila ' + (i + 1) + '.');
    var b = d.tipo === 'manual' ? null : String(a.bomba || '').trim().slice(0, 6);
    if (d.tipo !== 'manual' && !b) throw new Error('Falta el número de bomba en la fila ' + (i + 1) + '.');
    ms.push({ puesto: 'Aplicador', bomba: b, persona_id: Number(a.persona_id) });
  });
  if (!ms.some(function (m) { return m.puesto === 'Aplicador'; })) throw new Error('Agregue al menos un aplicador.');
  var ids = ms.map(function (m) { return m.persona_id; });
  if (unicos_(ids) !== ids.length) throw new Error('Una persona aparece dos veces en el grupo.');
  var bs = ms.filter(function (m) { return m.bomba; }).map(function (m) { return m.bomba; });
  if (unicos_(bs) !== bs.length) throw new Error('Hay un número de bomba repetido.');
  return {
    fecha: d.fecha, tipo: d.tipo, modalidad: modalidad, nota: String(d.nota || '').slice(0, 200),
    miembros: ms.map(function (m, i) { return { pos: i + 1, puesto: m.puesto, bomba: m.bomba, persona_id: m.persona_id, confirmado_en: null, firma_id: null, recibido_en: null, metodo: null }; })
  };
}
function unicos_(a) { var s = {}; a.forEach(function (x) { s[x] = 1; }); return Object.keys(s).length; }

// Vincula órdenes sin grupo con el grupo del mismo día y equipo (y modalidad en Matabi), si hay exactamente uno.
// Un grupo Matabi sin modalidad (registrado antes de este cambio) sirve solo si no hay otro con la modalidad exacta.
function autoVincular() {
  var porClave = {};
  leer('Cuadrillas').forEach(function (c) { var k = claveVinculo_(c.fecha, c.tipo, c.modalidad); (porClave[k] = porClave[k] || []).push(c.uid); });
  var n = 0;
  leer('Ordenes').forEach(function (o) {
    if (o.cuadrilla_uid || o.vinculo_manual || !o.tipo) return;
    var cs = porClave[claveVinculo_(o.fecha, o.tipo, modalidadDeTrabajo(o.trabajo))];
    if (!cs && o.tipo === 'matabi') cs = porClave[claveVinculo_(o.fecha, o.tipo, '')];
    if (cs && cs.length === 1) { o.cuadrilla_uid = cs[0]; actualizar('Ordenes', o); n++; }
  });
  return n;
}

function datosCampo(u) {
  var desde = sumarDias(hoy(), -90);
  var cs = leer('Cuadrillas').filter(function (c) { return (u.rol === 'admin' || c.creado_por === u.id) && c.fecha >= desde; });
  cs.sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0; });
  return {
    usuario: publicoUsuario(u), hoy: hoy(), tipos: TIPOS, modalidades: MODALIDADES,
    personas: personasActivas_().map(function (p) { return { id: p.id, nombre: p.nombre, puesto: p.puesto, tp: !!p.pin_hash, qr: huellaQr(p.qr_token) }; })
      .sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }),
    cuadrillas: cs.map(function (c) {
      return { uid: c.uid, fecha: c.fecha, tipo: c.tipo, modalidad: c.modalidad || '', nota: c.nota,
        miembros: c.miembros.map(function (m) { return { pos: m.pos, puesto: m.puesto, bomba: m.bomba, persona_id: m.persona_id, c: !!m.confirmado_en }; }) };
    })
  };
}

// Recibe la cola de operaciones del teléfono
function sincronizarCampo(u, p) {
  var ops = (p.ops || []).slice(0, 300), resultados = [];
  ops.forEach(function (op) {
    try {
      if (op.tipo === 'cuadrilla') {
        if (!/^[\w-]{8,64}$/.test(String(op.uid))) throw new Error('Registro inválido.');
        // Ya recibida: el caporal no modifica cuadrillas, así que reenviar no cambia nada
        if (!buscar('Cuadrillas', 'uid', String(op.uid))) {
          var d = leerCuadrilla({ fecha: op.fecha, tipo: op.equipo, modalidad: op.modalidad, nota: op.nota, caporal: op.caporal, mezclador: op.mezclador, aplicadores: op.aplicadores });
          insertar('Cuadrillas', [{ uid: String(op.uid), fecha: d.fecha, tipo: d.tipo, modalidad: d.modalidad, nota: d.nota, creado_por: u.id, creado_en: ahora(), actualizado_en: ahora(), miembros: d.miembros }]);
          autoVincular();
          registrar(u, 'crear grupo (campo)', op.uid + ' ' + d.fecha + ' ' + d.tipo + (d.modalidad ? ' ' + d.modalidad : ''));
        }
        resultados.push({ id: op.id, ok: true });
      } else if (op.tipo === 'confirmar') {
        var c = buscar('Cuadrillas', 'uid', String(op.uid));
        if (!puedeVer(u, c) || u.rol === 'visor') throw new Error('El grupo ya no existe.');
        // Hora real de la confirmación (la del teléfono si se hizo sin señal), nunca en el futuro
        var en = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(op.en || '') && op.en <= ahora() ? op.en : ahora();
        var r = confirmar(u, c, Number(op.pos), op.qr ? { qr: op.qr } : { pin: op.pin }, en, op.extra);
        resultados.push({ id: op.id, ok: r.ok, msg: r.msg, dias: r.dias });
      } else resultados.push({ id: op.id, ok: false, msg: 'Operación desconocida.' });
    } catch (e) { resultados.push({ id: op.id, ok: false, msg: e.message }); }
  });
  return { resultados: resultados, datos: datosCampo(u) };
}

// Confirma a una persona con su PIN o con su carné QR. `extra`: otros días pendientes de la misma persona
// que se le mostraron en pantalla ([{uid,pos}]) y que quedan confirmados con el mismo PIN o carné.
function confirmar(u, c, pos, cred, en, extra) {
  var m = null;
  c.miembros.forEach(function (x) { if (x.pos === pos) m = x; });
  if (!m) return { ok: false, msg: 'La persona ya no está en el grupo.' };
  var p = buscar('Personas', 'id', m.persona_id);
  if (!p) return { ok: false, msg: 'Persona no encontrada.' };
  var k = 'pin:' + p.id, metodo;
  if (bloqueado(k)) return { ok: false, msg: p.nombre + ' está bloqueado por 10 minutos tras varios intentos fallidos.' };
  if (cred.qr) {
    if (!p.qr_token || String(cred.qr).replace(/^SIBA:/, '') !== p.qr_token) { fallo(k); return { ok: false, msg: 'El carné no corresponde a ' + p.nombre + ', o es un carné anterior que ya no vale.' }; }
    metodo = 'carné QR';
  } else {
    if (!p.pin_hash) return { ok: false, msg: p.nombre + ' no tiene PIN registrado. Use su carné o pida al administrador que registre el PIN.' };
    if (!verificarClave(String(cred.pin || ''), p.pin_hash)) { fallo(k); return { ok: false, msg: 'PIN incorrecto para ' + p.nombre + '.' }; }
    metodo = 'PIN';
  }
  exito(k);
  var firma = firmaPrincipalDe_(p.id), recibido = ahora(); // cuándo llegó al servidor (puede ser días después si no había señal)
  var objetivo = [{ c: c, m: m }];
  (Array.isArray(extra) ? extra.slice(0, 62) : []).forEach(function (x) {
    var c2 = buscar('Cuadrillas', 'uid', String(x.uid));
    if (!puedeVer(u, c2) || c2 === c) return;
    c2.miembros.forEach(function (m2) { if (m2.pos === Number(x.pos) && m2.persona_id === p.id) objetivo.push({ c: c2, m: m2 }); });
  });
  var dias = 0;
  objetivo.forEach(function (t) {
    if (t.m.confirmado_en) return;
    t.m.confirmado_en = en; t.m.firma_id = firma ? firma.id : null; t.m.recibido_en = recibido; t.m.metodo = metodo;
    t.c.actualizado_en = ahora();
    actualizar('Cuadrillas', t.c);
    dias++;
  });
  registrar(u, 'confirmación ' + metodo, 'grupo ' + c.uid + ' persona ' + p.id + ' (' + dias + ' día/s)');
  if (!dias) return { ok: true, msg: p.nombre + ' ya había confirmado.', dias: 0 };
  return { ok: true, msg: p.nombre + ' confirmó' + (dias > 1 ? ' ' + dias + ' días' : '') + '.', dias: dias };
}

// ---------- Cuadrillas en el tablero ----------
function resumenCuadrilla_(c, usuarios, ordenesPorUid) {
  var n = c.miembros.length, f = c.miembros.filter(function (m) { return m.confirmado_en; }).length;
  return { uid: c.uid, fecha: c.fecha, tipo: c.tipo, modalidad: c.modalidad || '', nota: c.nota, creador: usuarios[c.creado_por] || '', n: n, f: f, ordenes: ordenesPorUid[c.uid] || [] };
}
function mapaUsuarios_() { var m = {}; leer('Usuarios').forEach(function (x) { m[x.id] = x.nombre; }); return m; }
function ordenesPorCuadrilla_() {
  var m = {};
  leer('Ordenes').forEach(function (o) { if (o.cuadrilla_uid) (m[o.cuadrilla_uid] = m[o.cuadrilla_uid] || []).push(o.numero); });
  return m;
}

function listarCuadrillas(u, p) {
  var desde = /^\d{4}-\d{2}-\d{2}$/.test(p.desde || '') ? p.desde : sumarDias(hoy(), -14);
  var us = mapaUsuarios_(), os = ordenesPorCuadrilla_();
  var cs = leer('Cuadrillas').filter(function (c) { return c.fecha >= desde; })
    .sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0; });
  return { desde: desde, tipos: TIPOS, modalidades: MODALIDADES, cuadrillas: cs.map(function (c) { return resumenCuadrilla_(c, us, os); }) };
}

function nombresPersonas_() { var m = {}; leer('Personas').forEach(function (p) { m[p.id] = p; }); return m; }

function detalleCuadrilla(u, p) {
  var c = buscar('Cuadrillas', 'uid', String(p.uid));
  if (!c) throw new Error('Grupo no encontrado.');
  var ps = nombresPersonas_(), conFirma = {};
  leer('Firmas').forEach(function (f) { conFirma[f.persona_id] = true; });
  var r = resumenCuadrilla_(c, mapaUsuarios_(), ordenesPorCuadrilla_());
  r.creado_en = c.creado_en;
  r.miembros = c.miembros.map(function (m) {
    var per = ps[m.persona_id] || {};
    return { pos: m.pos, puesto: m.puesto, bomba: m.bomba, persona_id: m.persona_id, nombre: per.nombre || '(persona eliminada)',
      confirmado_en: m.confirmado_en, metodo: m.metodo, firma_id: m.firma_id, tiene_pin: !!per.pin_hash, tiene_firma: !!conFirma[m.persona_id] };
  });
  r.tipos = TIPOS; r.modalidades = MODALIDADES;
  r.personas = u.rol === 'admin' ? personasActivas_().map(function (x) { return { id: x.id, nombre: x.nombre }; }) : [];
  return { cuadrilla: r };
}

// El administrador crea o modifica una cuadrilla (sobrescribe por uid). Las confirmaciones se conservan
// para quien sigue en el mismo puesto y bomba.
function guardarCuadrillaAdmin(u, p) {
  p.exigirModalidad = true;
  var d = leerCuadrilla(p), uid = String(p.uid || '') || Utilities.getUuid(), c = buscar('Cuadrillas', 'uid', uid);
  if (c) {
    var clave = function (m) { return m.puesto + '|' + (m.bomba || '') + '|' + m.persona_id; }, previas = {};
    c.miembros.forEach(function (m) { if (m.confirmado_en) previas[clave(m)] = m; });
    d.miembros.forEach(function (m) {
      var x = previas[clave(m)];
      if (x) { m.confirmado_en = x.confirmado_en; m.firma_id = x.firma_id; m.recibido_en = x.recibido_en; m.metodo = x.metodo; }
    });
    var cambioDia = c.fecha !== d.fecha || c.tipo !== d.tipo || (c.modalidad || '') !== d.modalidad;
    c.fecha = d.fecha; c.tipo = d.tipo; c.modalidad = d.modalidad; c.nota = d.nota; c.miembros = d.miembros; c.actualizado_en = ahora();
    actualizar('Cuadrillas', c);
    if (cambioDia) leer('Ordenes').forEach(function (o) { if (o.cuadrilla_uid === uid && !o.vinculo_manual) { o.cuadrilla_uid = ''; actualizar('Ordenes', o); } });
    registrar(u, 'modificar grupo', uid);
  } else {
    insertar('Cuadrillas', [{ uid: uid, fecha: d.fecha, tipo: d.tipo, modalidad: d.modalidad, nota: d.nota, creado_por: u.id, creado_en: ahora(), actualizado_en: ahora(), miembros: d.miembros }]);
    registrar(u, 'crear grupo', uid);
  }
  autoVincular();
  return { uid: uid };
}

function eliminarCuadrilla(u, p) {
  var c = buscar('Cuadrillas', 'uid', String(p.uid));
  if (!c) throw new Error('Grupo no encontrado.');
  leer('Ordenes').forEach(function (o) { if (o.cuadrilla_uid === c.uid) { o.cuadrilla_uid = ''; o.vinculo_manual = 0; actualizar('Ordenes', o); } });
  borrar('Cuadrillas', c);
  autoVincular();
  registrar(u, 'eliminar grupo', c.uid);
  return {};
}

// ===================== Ordenes.gs =====================
// Órdenes de aplicación: salen de la bitácora. El número de boleta es su ID.

function itemsPorNumero_() {
  var m = {};
  leer('Items').forEach(function (i) { (m[i.numero] = m[i.numero] || []).push(i); });
  for (var k in m) m[k].sort(function (a, b) { return a.pos - b.pos; });
  return m;
}
function areaDe_(pante) { var p = buscar('Pantes', 'codigo', String(pante || '')); return p ? p.area : null; }
function limpio_(o) { var r = {}; for (var k in o) if (k !== '_fila') r[k] = o[k]; return r; }

function listarOrdenes(u, p) {
  var os = leer('Ordenes'), ult = '';
  os.forEach(function (o) { if (o.fecha > ult) ult = o.fecha; });
  var hasta = /^\d{4}-\d{2}-\d{2}$/.test(p.hasta || '') ? p.hasta : (ult || hoy());
  var desde = /^\d{4}-\d{2}-\d{2}$/.test(p.desde || '') ? p.desde : sumarDias(hasta, -14);
  var q = String(p.q || '').trim().toLowerCase(), its = itemsPorNumero_(), cs = {};
  leer('Cuadrillas').forEach(function (c) { cs[c.uid] = c; });
  var lista = os.filter(function (o) {
    if (o.fecha < desde || o.fecha > hasta) return false;
    if (!q) return true;
    if (String(o.numero) === q || String(o.pante || '').toLowerCase().indexOf(q) >= 0 || String(o.responsable || '').toLowerCase().indexOf(q) >= 0) return true;
    return (its[o.numero] || []).some(function (i) { return String(i.insumo || '').toLowerCase().indexOf(q) >= 0; });
  }).sort(function (a, b) { return a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.numero - a.numero; }).slice(0, 400);
  var sin = 0;
  return {
    desde: desde, hasta: hasta, total: os.length,
    ordenes: lista.map(function (o) {
      var c = cs[o.cuadrilla_uid], r = limpio_(o);
      r.np = (its[o.numero] || []).length;
      if (c) { r.n = c.miembros.length; r.f = c.miembros.filter(function (m) { return m.confirmado_en; }).length; } else { r.cuadrilla_uid = ''; sin++; }
      return r;
    }),
    sin_cuadrilla: sin
  };
}

function miembrosConNombre_(uid) {
  var c = uid ? buscar('Cuadrillas', 'uid', uid) : null;
  if (!c) return [];
  var ps = nombresPersonas_();
  return c.miembros.map(function (m) {
    return { pos: m.pos, puesto: m.puesto, bomba: m.bomba, nombre: (ps[m.persona_id] || {}).nombre || '', confirmado_en: m.confirmado_en, firma_id: m.firma_id };
  });
}

function ordenCompleta_(o, its) {
  var r = limpio_(o);
  r.items = (its[o.numero] || []).map(limpio_);
  r.area = areaDe_(o.pante);
  r.modalidad = o.tipo === 'matabi' ? modalidadDeTrabajo(o.trabajo) : '';
  r.miembros = miembrosConNombre_(o.cuadrilla_uid);
  if (!r.miembros.length) r.cuadrilla_uid = '';
  var c = o.cuadrilla_uid ? buscar('Cuadrillas', 'uid', o.cuadrilla_uid) : null;
  r.grupo_modalidad = c ? (c.modalidad || '') : '';
  return r;
}

function detalleOrden(u, p) {
  var o = buscar('Ordenes', 'numero', Number(p.numero));
  if (!o) throw new Error('Orden no encontrada.');
  var r = ordenCompleta_(o, itemsPorNumero_()), d1 = sumarDias(o.fecha, -3), d2 = sumarDias(o.fecha, 3);
  var cercanas = leer('Cuadrillas').filter(function (c) { return c.fecha >= d1 && c.fecha <= d2; })
    .sort(function (a, b) { return a.fecha < b.fecha ? -1 : 1; })
    .map(function (c) { return { uid: c.uid, fecha: c.fecha, tipo: c.tipo, modalidad: c.modalidad || '', n: c.miembros.length }; });
  return { orden: r, cuadrillas: cercanas, tipos: TIPOS, modalidades: MODALIDADES };
}

function vincularOrden(u, p) {
  var o = buscar('Ordenes', 'numero', Number(p.numero));
  if (!o) throw new Error('Orden no encontrada.');
  if (p.uid) {
    if (!buscar('Cuadrillas', 'uid', String(p.uid))) throw new Error('Grupo no encontrado.');
    o.cuadrilla_uid = String(p.uid); o.vinculo_manual = 1;
  } else { o.cuadrilla_uid = ''; o.vinculo_manual = 0; }
  actualizar('Ordenes', o);
  if (!p.uid) autoVincular();
  registrar(u, 'vincular orden', o.numero + ' -> ' + (p.uid || 'automático'));
  return {};
}

// Recibe la bitácora ya leída en el navegador (en partes de hasta 300 órdenes).
// Las filas sin "No. Boleta" llegan agrupadas por fecha|pante|equipo y reciben número aquí:
// el mismo que ya tenía esa aplicación, o el siguiente libre.
function importarOrdenes(u, p) {
  var entrada = (p.ordenes || []).slice(0, 300), reemplazar = !!p.reemplazar;
  var os = leer('Ordenes').slice(), its = leer('Items').slice(), porNumero = {}, porClave = {}, max = 0;
  os.forEach(function (o) {
    porNumero[o.numero] = o;
    porClave[o.fecha + '|' + (o.pante || '') + '|' + (o.equipo || '')] = o.numero;
    if (o.numero > max) max = o.numero;
  });
  var res = { nuevas: 0, actualizadas: 0, omitidas: 0, vinculadas: 0, avisos: [] }, cambiados = {};
  entrada.forEach(function (e) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha || '')) { res.avisos.push('Boleta ' + (e.numero || '(sin número)') + ': sin fecha, no se cargó.'); return; }
    var numero = Number(e.numero) || porClave[e.fecha + '|' + (e.pante || '') + '|' + (e.equipo || '')] || ++max;
    if (numero > max) max = numero;
    var o = porNumero[numero], tipo = tipoDeEquipo(e.equipo);
    var datos = { numero: numero, fecha: e.fecha, pante: e.pante || '', trabajo: e.trabajo || '', bombas_texto: e.bombas || '', equipo: e.equipo || '',
      tipo: tipo || '', responsable: e.responsable || '', fin_hora: e.fin || '', clima: e.clima || '', importado_en: ahora() };
    if (o) {
      if (!reemplazar || cambiados[numero]) { if (!cambiados[numero]) res.omitidas++; return; }
      for (var k in datos) o[k] = datos[k];
      res.actualizadas++;
    } else {
      o = datos; o.cuadrilla_uid = ''; o.vinculo_manual = 0;
      os.push(o); porNumero[numero] = o; res.nuevas++;
    }
    porClave[e.fecha + '|' + (e.pante || '') + '|' + (e.equipo || '')] = numero;
    cambiados[numero] = (e.items || []).map(function (i, n) {
      return { numero: numero, pos: n + 1, tipo_insumo: i.tipo_insumo, insumo: i.insumo, ia: i.ia, dosis: i.dosis, ud_dosis: i.ud_dosis, toneles: i.toneles,
        total: i.total, ud_total: i.ud_total, proposito: i.proposito, dias_cosecha: i.dias_cosecha, reingreso: i.reingreso, marca: i.marca };
    });
    if (!tipo) res.avisos.push('Boleta ' + numero + ': no reconocí el equipo "' + (e.equipo || '') + '"; vincule el grupo a mano.');
  });
  if (res.nuevas || res.actualizadas) {
    its = its.filter(function (i) { return !cambiados[i.numero]; });
    for (var n in cambiados) its = its.concat(cambiados[n]);
    os.sort(function (a, b) { return a.numero - b.numero; });
    its.sort(function (a, b) { return a.numero - b.numero || a.pos - b.pos; });
    reescribir('Ordenes', os);
    reescribir('Items', its);
    res.vinculadas = autoVincular();
  }
  registrar(u, 'cargar bitácora', JSON.stringify({ nuevas: res.nuevas, actualizadas: res.actualizadas, omitidas: res.omitidas }));
  return res;
}

// Todo lo necesario para dibujar las hojas en el navegador, con las firmas incluidas
function datosImpresion(u, p) {
  var nums = (p.numeros || []).slice(0, 150).map(Number), its = itemsPorNumero_(), ordenes = [], ids = {};
  nums.forEach(function (n) {
    var o = buscar('Ordenes', 'numero', n);
    if (!o) return;
    var r = ordenCompleta_(o, its);
    r.miembros.forEach(function (m) { if (m.confirmado_en && m.firma_id) ids[m.firma_id] = true; });
    ordenes.push(r);
  });
  registrar(u, 'imprimir', nums.join(','));
  return { config: config(), ordenes: ordenes, firmas: imagenesFirmas_(Object.keys(ids).map(Number)) };
}

// ===================== Personal.gs =====================
// Personal, firmas (imágenes en una carpeta privada de Drive), carnés QR y usuarios.

function listarPersonal() {
  var nf = {};
  leer('Firmas').forEach(function (f) { nf[f.persona_id] = (nf[f.persona_id] || 0) + 1; });
  var ps = leer('Personas').map(function (p) {
    return { id: p.id, nombre: p.nombre, puesto: p.puesto, activo: p.activo, tiene_pin: !!p.pin_hash, firmas: nf[p.id] || 0 };
  }).sort(function (a, b) { return (b.activo - a.activo) || a.nombre.localeCompare(b.nombre, 'es'); });
  var firmas = leer('Firmas').map(function (f) { return { id: f.id, persona_id: f.persona_id, principal: f.principal, creado: f.creado }; });
  return { personas: ps, firmas: firmas };
}

function normalizar(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function guardarPersona(u, p) {
  var nombre = String(p.nombre || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  var puesto = PUESTOS.indexOf(p.puesto) >= 0 ? p.puesto : 'Aplicador';
  var pin = String(p.pin || '');
  if (!nombre) throw new Error('Escriba el nombre.');
  if (pin && !/^\d{4}$/.test(pin)) throw new Error('El PIN debe tener 4 dígitos.');
  var repetido = leer('Personas').some(function (x) { return normalizar(x.nombre) === normalizar(nombre) && x.id !== Number(p.id); });
  if (repetido) throw new Error('Ya existe otra persona con ese nombre.');
  var per;
  if (p.id) {
    per = buscar('Personas', 'id', Number(p.id));
    if (!per) throw new Error('Persona no encontrada.');
    per.nombre = nombre; per.puesto = puesto; per.activo = p.activo === 0 || p.activo === '0' ? 0 : 1;
    if (pin) per.pin_hash = hashPin(pin);
    actualizar('Personas', per);
  } else {
    per = { id: siguienteId('Personas'), nombre: nombre, puesto: puesto, pin_hash: pin ? hashPin(pin) : '', qr_token: nuevoQr(), activo: 1 };
    insertar('Personas', [per]);
  }
  registrar(u, p.id ? 'editar persona' : 'agregar persona', per.id + (pin ? ' (PIN cambiado)' : ''));
  return { id: per.id };
}

function qrNuevo(u, p) {
  var per = buscar('Personas', 'id', Number(p.id));
  if (!per) throw new Error('Persona no encontrada.');
  per.qr_token = nuevoQr();
  actualizar('Personas', per);
  registrar(u, 'reemplazar carné QR', String(per.id));
  return {};
}

// El código va en el carné impreso. Solo el administrador lo pide, para imprimir.
function datosCarnes(u, p) {
  var ids = (p.ids || []).map(Number);
  var ps = leer('Personas').filter(function (x) { return x.activo && (!ids.length || ids.indexOf(x.id) >= 0); })
    .sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
  ps.forEach(function (x) { if (!x.qr_token) { x.qr_token = nuevoQr(); actualizar('Personas', x); } });
  registrar(u, 'imprimir carnés', ps.map(function (x) { return x.id; }).join(','));
  return { config: config(), carnes: ps.map(function (x) { return { id: x.id, nombre: x.nombre, puesto: x.puesto, qr: 'SIBA:' + x.qr_token }; }) };
}

// Catálogos de SIBA v4 leídos en el navegador: pantes y nombres del personal
function importarCatalogos(u, p) {
  var res = { pantes: 0, personas: 0 }, pantes = leer('Pantes');
  (p.pantes || []).forEach(function (x) {
    var cod = String(x.codigo || '').trim();
    if (!cod) return;
    var ya = null;
    pantes.forEach(function (q) { if (q.codigo === cod) ya = q; });
    if (ya) { ya.area = x.area; ya.empresa = x.empresa || ''; actualizar('Pantes', ya); }
    else insertar('Pantes', [{ codigo: cod, area: x.area, empresa: x.empresa || '' }]);
    res.pantes++;
  });
  var existentes = {};
  leer('Personas').forEach(function (x) { existentes[normalizar(x.nombre)] = true; });
  var nuevas = [], id = siguienteId('Personas');
  (p.personas || []).forEach(function (x) {
    var n = String(x.nombre || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!n || existentes[normalizar(n)]) return;
    existentes[normalizar(n)] = true;
    nuevas.push({ id: id++, nombre: n, puesto: PUESTOS.indexOf(x.puesto) >= 0 ? x.puesto : 'Aplicador', pin_hash: '', qr_token: nuevoQr(), activo: 1 });
  });
  insertar('Personas', nuevas);
  res.personas = nuevas.length;
  registrar(u, 'cargar catálogos', JSON.stringify(res));
  return res;
}

// ---------- Pantes ----------
function listarPantes() {
  var usados = {};
  leer('Ordenes').forEach(function (o) { usados[o.pante] = (usados[o.pante] || 0) + 1; });
  return { pantes: leer('Pantes').map(function (x) { return { codigo: x.codigo, area: x.area, empresa: x.empresa, ordenes: usados[x.codigo] || 0 }; })
    .sort(function (a, b) { return a.codigo.localeCompare(b.codigo, 'es', { numeric: true }); }) };
}

// p.original: código anterior (si se está corrigiendo un pante que ya existe)
function guardarPante(u, p) {
  var codigo = String(p.codigo || '').trim().slice(0, 20), area = p.area === '' || p.area === null || p.area === undefined ? null : Number(p.area);
  if (!codigo) throw new Error('Escriba el código del pante.');
  if (area !== null && (isNaN(area) || area < 0)) throw new Error('El área debe ser un número (manzanas).');
  var original = p.original ? buscar('Pantes', 'codigo', String(p.original)) : null, otro = buscar('Pantes', 'codigo', codigo);
  if (otro && otro !== original) throw new Error('Ya existe el pante ' + codigo + '.');
  var datos = { codigo: codigo, area: area, empresa: String(p.empresa || '').trim().slice(0, 80) };
  if (original) { original.codigo = datos.codigo; original.area = datos.area; original.empresa = datos.empresa; actualizar('Pantes', original); }
  else insertar('Pantes', [datos]);
  registrar(u, original ? 'editar pante' : 'agregar pante', codigo);
  return {};
}

function eliminarPante(u, p) {
  var x = buscar('Pantes', 'codigo', String(p.codigo));
  if (!x) throw new Error('Pante no encontrado.');
  borrar('Pantes', x);
  registrar(u, 'eliminar pante', x.codigo);
  return {};
}

// ---------- Firmas ----------
function carpetaFirmas_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('CARPETA_FIRMAS');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* se borró: se crea otra */ } }
  var f = DriveApp.createFolder('SIBA Firmas (privado)');
  props.setProperty('CARPETA_FIRMAS', f.getId());
  return f;
}

function firmaPrincipalDe_(personaId) {
  var mejor = null;
  leer('Firmas').forEach(function (f) {
    if (f.persona_id !== personaId) return;
    if (!mejor || (f.principal && !mejor.principal) || (f.principal === mejor.principal && f.id > mejor.id)) mejor = f;
  });
  return mejor;
}

function pngDe_(dataUrl) {
  var m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('Imagen inválida.');
  var b = Utilities.base64Decode(m[1]);
  if (b.length > 1.5 * 1024 * 1024 || b[0] !== -119 || b[1] !== 80 || b[2] !== 78 || b[3] !== 71) throw new Error('Imagen inválida.');
  return b;
}

// p.persona_id, o p.archivo con el nombre del archivo ("Nombre Apellido 1.jpg") para subir en lote
function subirFirma(u, p) {
  var per = null;
  if (p.persona_id) per = buscar('Personas', 'id', Number(p.persona_id));
  else if (p.archivo) {
    var base = normalizar(String(p.archivo).replace(/\.[a-z0-9]+$/i, '').replace(/[\s_-]*\(?\d+\)?$/, '').replace(/[_-]+/g, ' '));
    leer('Personas').forEach(function (x) { if (normalizar(x.nombre) === base) per = x; });
    if (!per) throw new Error('No hay una persona con ese nombre.');
  }
  if (!per) throw new Error('Persona no encontrada.');
  var bytes = pngDe_(p.png), id = siguienteId('Firmas');
  var archivo = carpetaFirmas_().createFile(Utilities.newBlob(bytes, 'image/png', 'firma-' + per.id + '-' + id + '.png'));
  var tiene = leer('Firmas').some(function (f) { return f.persona_id === per.id; });
  insertar('Firmas', [{ id: id, persona_id: per.id, archivo_id: archivo.getId(), principal: tiene ? 0 : 1, creado: ahora() }]);
  registrar(u, 'subir firma', 'persona ' + per.id + (p.archivo ? ' (lote)' : ''));
  return { id: id, persona: per.nombre };
}

function firmaPrincipal(u, p) {
  var f = buscar('Firmas', 'id', Number(p.id));
  if (!f) throw new Error('Firma no encontrada.');
  leer('Firmas').forEach(function (x) {
    if (x.persona_id !== f.persona_id) return;
    var v = x.id === f.id ? 1 : 0;
    if (x.principal !== v) { x.principal = v; actualizar('Firmas', x); }
  });
  return {};
}

function eliminarFirma(u, p) {
  var f = buscar('Firmas', 'id', Number(p.id));
  if (!f) throw new Error('Firma no encontrada.');
  var usada = leer('Cuadrillas').some(function (c) { return c.miembros.some(function (m) { return m.firma_id === f.id && m.confirmado_en; }); });
  if (usada) throw new Error('Esta firma ya aparece en boletas confirmadas; no se puede eliminar.');
  try { DriveApp.getFileById(f.archivo_id).setTrashed(true); } catch (e) { /* ya no estaba */ }
  var persona = f.persona_id, eraPrincipal = f.principal;
  borrar('Firmas', f);
  if (eraPrincipal) { var otra = firmaPrincipalDe_(persona); if (otra) { otra.principal = 1; actualizar('Firmas', otra); } }
  registrar(u, 'eliminar firma', String(p.id));
  return {};
}

// Imágenes en base64 (data URL). Se guardan 6 horas en la caché del script para no leer Drive cada vez.
function imagenesFirmas_(ids) {
  var cache = CacheService.getScriptCache(), out = {};
  ids.forEach(function (id) {
    var k = 'firma:' + id, v = cache.get(k);
    if (!v) {
      var f = buscar('Firmas', 'id', id);
      if (!f) return;
      try { v = 'data:image/png;base64,' + Utilities.base64Encode(DriveApp.getFileById(f.archivo_id).getBlob().getBytes()); }
      catch (e) { return; }
      if (v.length < 95000) cache.put(k, v, 21600);
    }
    out[id] = v;
  });
  return out;
}
function verFirmas(u, p) { return { firmas: imagenesFirmas_((p.ids || []).slice(0, 200).map(Number)) }; }

// ---------- Usuarios ----------
var ROLES = { admin: 'Administrador', caporal: 'Caporal (solo ingreso de grupos)', visor: 'Visor (solo consulta)' };

function listarUsuarios() {
  var ps = nombresPersonas_();
  return {
    roles: ROLES,
    personas: personasActivas_().map(function (p) { return { id: p.id, nombre: p.nombre }; }),
    usuarios: leer('Usuarios').map(function (x) {
      return { id: x.id, usuario: x.usuario, nombre: x.nombre, rol: x.rol, activo: x.activo, persona_id: x.persona_id, persona: x.persona_id && ps[x.persona_id] ? ps[x.persona_id].nombre : '' };
    })
  };
}

function guardarUsuario(u, p) {
  var clave = String(p.clave || '');
  if (clave && clave.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
  if (p.id) {
    var x = buscar('Usuarios', 'id', Number(p.id));
    if (!x) throw new Error('Usuario no encontrado.');
    if (p.activo !== undefined) {
      if (x.id === u.id && !Number(p.activo)) throw new Error('No puede desactivar su propio usuario.');
      x.activo = Number(p.activo) ? 1 : 0;
    }
    if (clave) x.pass_hash = hashClave(clave);
    if (p.persona_id !== undefined) x.persona_id = p.persona_id ? Number(p.persona_id) : null;
    x.version = (x.version || 0) + 1; // cierra las sesiones abiertas de ese usuario
    actualizar('Usuarios', x);
    registrar(u, 'editar usuario', String(x.id));
    return { id: x.id };
  }
  var usuario = String(p.usuario || '').trim();
  if (!/^[A-Za-z0-9._-]{3,30}$/.test(usuario) || !p.nombre || !ROLES[p.rol] || !clave)
    throw new Error('Revise los datos: usuario de 3 a 30 letras o números, y contraseña de al menos 8 caracteres.');
  if (leer('Usuarios').some(function (y) { return String(y.usuario).toLowerCase() === usuario.toLowerCase(); })) throw new Error('Ese usuario ya existe.');
  var n = { id: siguienteId('Usuarios'), usuario: usuario, nombre: String(p.nombre).slice(0, 80), rol: p.rol, pass_hash: hashClave(clave),
    persona_id: p.persona_id ? Number(p.persona_id) : null, activo: 1, version: 0 };
  insertar('Usuarios', [n]);
  registrar(u, 'crear usuario', usuario);
  return { id: n.id };
}
