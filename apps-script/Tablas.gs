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
