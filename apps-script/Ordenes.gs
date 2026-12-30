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
