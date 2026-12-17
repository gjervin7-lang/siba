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
