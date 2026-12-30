// Pruebas del servidor de Apps Script con la simulación (datos inventados).  npm test
const assert = require('assert');
const { crear } = require('./gas');

// Con --unido prueba el archivo único de instalar/ (el que se pega en el editor)
const g = crear(process.argv.includes('--unido') ? { dirGs: require('path').join(__dirname, '..', 'instalar') } : {});
g.instalar('admin12345');
const post = d => g.post(d);
const ok = (d, msg) => { const r = post(d); assert.ok(r.ok, (msg || d.accion) + ': ' + r.error); return r; };
let n = 0;
const prueba = (nombre, fn) => { fn(); n++; console.log('✓', nombre); };

const A = ok({ accion: 'login', usuario: 'admin', clave: 'admin12345' }).token;
const hoy = g.ctx.hoy(), ayer = g.ctx.sumarDias(hoy, -1);

prueba('ingreso y contraseña incorrecta', () => {
  assert.strictEqual(post({ accion: 'login', usuario: 'admin', clave: 'mala' }).ok, false);
  assert.strictEqual(post({ accion: 'yo', token: A }).usuario.rol, 'admin');
  const falso = A.slice(0, -1) + (A.slice(-1) === 'a' ? 'b' : 'a'); // siempre distinto del verdadero
  assert.strictEqual(post({ accion: 'yo', token: falso }).sesion, true);
});

const ids = ['Ana Caporal', 'Beto Mezclador', 'Ciro Aplicador', 'Dina Aplicadora'].map((nombre, i) =>
  ok({ accion: 'personal.guardar', token: A, nombre, puesto: ['Caporal', 'Mezclador', 'Aplicador', 'Aplicador'][i], pin: '123' + i }).id);
ok({ accion: 'usuarios.guardar', token: A, usuario: 'ana', nombre: 'Ana Caporal', rol: 'caporal', persona_id: ids[0], clave: 'caporal123' });
const C = ok({ accion: 'login', usuario: 'ana', clave: 'caporal123' }).token;
const cuadrilla = (uid, fecha) => ({ id: 'op-' + uid, tipo: 'cuadrilla', uid, fecha, equipo: 'motor', caporal: ids[0], mezclador: ids[1],
  aplicadores: [{ bomba: '5', persona_id: ids[2] }, { bomba: '7', persona_id: ids[3] }] });

prueba('roles: el caporal no entra al tablero', () => {
  assert.match(post({ accion: 'personal.listar', token: C }).error, /permiso/);
});

prueba('nombre repetido (sin importar acentos ni mayúsculas)', () => {
  assert.match(post({ accion: 'personal.guardar', token: A, nombre: 'ana CAPORAL' }).error, /Ya existe/);
});

prueba('reenviar la misma cuadrilla no la duplica', () => {
  const r = ok({ accion: 'campo.sincronizar', token: C, ops: [cuadrilla('uid-ayer-00001', ayer), cuadrilla('uid-hoy-000001', hoy), cuadrilla('uid-hoy-000001', hoy)] });
  assert.ok(r.resultados.every(x => x.ok));
  assert.strictEqual(r.datos.cuadrillas.length, 2);
});

prueba('no acepta fechas futuras', () => {
  const r = ok({ accion: 'campo.sincronizar', token: C, ops: [cuadrilla('uid-futuro-0001', g.ctx.sumarDias(hoy, 2))] });
  assert.match(r.resultados[0].msg, /futuras/);
});

prueba('PIN incorrecto, y un PIN confirma también los días pendientes', () => {
  const r = ok({ accion: 'campo.sincronizar', token: C, ops: [
    { id: 'c1', tipo: 'confirmar', uid: 'uid-hoy-000001', pos: 3, pin: '9999' },
    { id: 'c2', tipo: 'confirmar', uid: 'uid-hoy-000001', pos: 3, pin: '1232', en: hoy + ' 06:10:00', extra: [{ uid: 'uid-ayer-00001', pos: 3 }] },
    { id: 'c3', tipo: 'confirmar', uid: 'uid-hoy-000001', pos: 3, pin: '1232' }] }).resultados;
  assert.strictEqual(r[0].ok, false);
  assert.strictEqual(r[1].dias, 2);
  assert.strictEqual(r[2].dias, 0);
});

prueba('carné QR: vale el vigente, no el reemplazado', () => {
  const qr = ok({ accion: 'personal.carnes', token: A, ids: [ids[3]] }).carnes[0].qr;
  ok({ accion: 'personal.qrNuevo', token: A, id: ids[3] });
  let r = ok({ accion: 'campo.sincronizar', token: C, ops: [{ id: 'q1', tipo: 'confirmar', uid: 'uid-hoy-000001', pos: 4, qr }] }).resultados[0];
  assert.strictEqual(r.ok, false);
  const nuevo = ok({ accion: 'personal.carnes', token: A, ids: [ids[3]] }).carnes[0].qr;
  r = ok({ accion: 'campo.sincronizar', token: C, ops: [{ id: 'q2', tipo: 'confirmar', uid: 'uid-hoy-000001', pos: 4, qr: nuevo }] }).resultados[0];
  assert.ok(r.ok, r.msg);
  // El teléfono reconoce el carné por su huella, nunca recibe el código
  const datos = ok({ accion: 'campo.datos', token: C });
  assert.ok(!JSON.stringify(datos).includes(nuevo.slice(5)));
});

prueba('bitácora: numera, vincula con la cuadrilla y no duplica al recargar', () => {
  const orden = (fecha, pante) => ({ numero: null, fecha, pante, trabajo: 'Fumigación', equipo: 'Bombas de Motor M', items: [{ insumo: 'Producto A', dosis: 100, toneles: 2, total: 200 }] });
  let r = ok({ accion: 'ordenes.importar', token: A, ordenes: [orden(ayer, '1'), orden(hoy, '2')] });
  assert.deepStrictEqual([r.nuevas, r.vinculadas], [2, 2]);
  r = ok({ accion: 'ordenes.importar', token: A, ordenes: [orden(ayer, '1'), orden(hoy, '2')] });
  assert.deepStrictEqual([r.nuevas, r.omitidas], [0, 2]);
  const im = ok({ accion: 'imprimir.datos', token: A, numeros: [2] }).ordenes[0];
  assert.strictEqual(im.miembros.filter(m => m.confirmado_en).length, 2);
});

prueba('mochilas Matabi: inyectada y tronqueada el mismo día se vinculan cada una con su orden', () => {
  const dia = g.ctx.sumarDias(hoy, -5), dia2 = g.ctx.sumarDias(hoy, -6);
  // Hoja Cuadrillas de una versión anterior, sin la columna «modalidad»: el servidor agrega el encabezado
  const hoja = g.estado.hojas.Cuadrillas;
  hoja[0] = hoja[0].slice(0, 8); hoja.slice(1).forEach(f => { f.length = Math.min(f.length, 8); });
  g.ctx.olvidarTablas(); g.ctx._encabezadoListo = {};
  const mochila = (uid, fecha, modalidad, bombas) => ({ id: 'op-' + uid, tipo: 'cuadrilla', uid, fecha, equipo: 'matabi', modalidad, caporal: ids[0],
    aplicadores: [{ bomba: bombas[0], persona_id: ids[2] }] });
  let r = ok({ accion: 'campo.sincronizar', token: C, ops: [mochila('uid-iny-000001', dia, 'inyectada', ['11']), mochila('uid-tro-000001', dia, 'tronqueada', ['12']),
    mochila('uid-viejo-0001', dia2, undefined, ['13'])] });
  assert.ok(r.resultados.every(x => x.ok), JSON.stringify(r.resultados));
  assert.strictEqual(g.estado.hojas.Cuadrillas[0][8], 'modalidad');
  assert.strictEqual(r.datos.cuadrillas.find(c => c.uid === 'uid-tro-000001').modalidad, 'tronqueada');
  assert.match(post({ accion: 'campo.sincronizar', token: C, ops: [mochila('uid-mal-000001', dia, 'otra', ['14'])] }).resultados[0].msg || '', /Modalidad/);
  const orden = (fecha, pante, trabajo) => ({ numero: null, fecha, pante, trabajo, equipo: 'Bombas Matabi', items: [{ insumo: 'Producto B', dosis: 5, toneles: 1, total: 5 }] });
  r = ok({ accion: 'ordenes.importar', token: A, ordenes: [orden(dia, '7', 'Aplicación Inyectada'), orden(dia, '8', 'Aplicación Tronqueada'), orden(dia, '9', 'Fumigación'),
    orden(dia2, '7', 'Aplicación Inyectada')] });
  const os = ok({ accion: 'ordenes.listar', token: A, desde: dia2, hasta: dia }).ordenes;
  const de = p => os.find(o => o.pante === p && o.fecha === dia);
  assert.strictEqual(de('7').cuadrilla_uid, 'uid-iny-000001');
  assert.strictEqual(de('8').cuadrilla_uid, 'uid-tro-000001');
  assert.strictEqual(de('9').cuadrilla_uid, '', 'fumigación sin grupo de fumigación queda sin vincular');
  assert.strictEqual(os.find(o => o.fecha === dia2).cuadrilla_uid, 'uid-viejo-0001', 'grupo antiguo sin modalidad sigue sirviendo');
  const det = ok({ accion: 'ordenes.detalle', token: A, numero: de('8').numero }).orden;
  assert.deepStrictEqual([det.modalidad, det.grupo_modalidad], ['tronqueada', 'tronqueada']);
  // Desde la oficina la modalidad es obligatoria en Matabi
  assert.match(post({ accion: 'cuadrillas.guardar', token: A, fecha: dia, tipo: 'matabi', caporal: ids[0], aplicadores: [{ bomba: '20', persona_id: ids[3] }] }).error, /fumigación, inyectada o tronqueada/);
});

prueba('una carga grande pasa el límite de 1000 filas de una hoja nueva', () => {
  const muchas = Array.from({ length: 300 }, (_, i) => ({ numero: 1000 + i, fecha: ayer, pante: 'P' + i, equipo: 'Bombas Matabi',
    items: [1, 2, 3, 4].map(k => ({ insumo: 'Insumo ' + k })) }));
  const r = ok({ accion: 'ordenes.importar', token: A, ordenes: muchas });
  assert.strictEqual(r.nuevas, 300);
  assert.ok(g.estado.hojas.Items.length > 1000);
});

prueba('pantes: agregar, corregir, no repetir y eliminar', () => {
  ok({ accion: 'pantes.guardar', token: A, codigo: '33B', area: 0.8 });
  assert.match(post({ accion: 'pantes.guardar', token: A, codigo: '33B' }).error, /Ya existe/);
  assert.match(post({ accion: 'pantes.guardar', token: A, codigo: 'X', area: 'mucho' }).error, /número/);
  ok({ accion: 'pantes.guardar', token: A, original: '33B', codigo: '33-B', area: 1.25 });
  ok({ accion: 'catalogos.importar', token: A, pantes: [{ codigo: '7', area: 2 }, { codigo: '33-B', area: 1.5 }] });
  let ps = ok({ accion: 'pantes.listar', token: A }).pantes;
  assert.deepStrictEqual(ps.map(x => [x.codigo, x.area]), [['7', 2], ['33-B', 1.5]]);
  ok({ accion: 'pantes.eliminar', token: A, codigo: '7' });
  assert.strictEqual(ok({ accion: 'pantes.listar', token: A }).pantes.length, 1);
});

prueba('cambiar la contraseña cierra las sesiones abiertas', () => {
  ok({ accion: 'usuarios.guardar', token: A, id: 2, clave: 'otraclave99' });
  assert.strictEqual(post({ accion: 'yo', token: C }).sesion, true);
});

prueba('la planilla no guarda PIN ni contraseñas legibles', () => {
  const texto = JSON.stringify([g.estado.hojas.Personas, g.estado.hojas.Usuarios]);
  assert.ok(!texto.includes('admin12345') && !texto.includes('caporal123') && !texto.includes('"1232"'));
});

console.log(`\n${n} pruebas correctas.`);
