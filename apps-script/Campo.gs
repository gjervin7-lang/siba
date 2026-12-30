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
