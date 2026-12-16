const express = require('express');
const crypto = require('crypto');
const multer = require('multer');
const path = require('path');
const { db, cfg, tx, log, TIPOS, autoVincular, nuevoQr, huellaQr } = require('./db');
const QRCode = require('qrcode');
const A = require('./auth');
const { importarBitacora } = require('./importar');
const { paginaImpresion, cargarOrden, bombasDe } = require('./imprimir');
const { h, fdate, layout } = require('./vistas');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '1h' }));
app.use(express.urlencoded({ extended: true, limit: '200kb' }));
app.use(express.json({ limit: '3mb' }));
app.use(A.cargarUsuario);
app.use(A.mismoOrigen);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

const ADMIN = A.requiere('admin');
const LOGUEADO = A.requiere();
const pad = n => String(n).padStart(2, '0');
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const ahora = () => { const d = new Date(); return `${hoy()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const volver = (res, url, k, m) => res.redirect(url + (url.includes('?') ? '&' : '?') + k + '=' + encodeURIComponent(m));
const personasActivas = () => db.prepare('SELECT id,nombre,puesto FROM personas WHERE activo=1 ORDER BY nombre').all();
const opts = (list, sel, vacio) => (vacio ? `<option value="">${h(vacio)}</option>` : '') + list.map(p => `<option value="${p.id}"${p.id == sel ? ' selected' : ''}>${h(p.nombre)}</option>`).join('');

// ---------- Sesión ----------
app.get('/login', (req, res) => {
  res.send(layout(req, 'Ingresar', `<form method="post" action="/login" class="card angosta">
   <label>Usuario<input name="usuario" id="usuario" autocomplete="username" required autofocus></label>
   <label>Contraseña<input name="clave" id="clave" type="password" autocomplete="current-password" required></label>
   <button class="btn acc">Ingresar</button></form>`));
});
app.post('/login', (req, res) => {
  const clave = 'login:' + (req.body.usuario || '').toLowerCase();
  if (A.bloqueado(clave)) return volver(res, '/login', 'err', 'Demasiados intentos. Espere 10 minutos.');
  const u = db.prepare('SELECT * FROM usuarios WHERE usuario=? AND activo=1').get(String(req.body.usuario || ''));
  if (!u || !A.verify(req.body.clave || '', u.pass_hash)) { A.fallo(clave); return volver(res, '/login', 'err', 'Usuario o contraseña incorrectos.'); }
  A.exito(clave);
  A.crearSesion(res, u.id, req.secure, u.rol);
  log(u.id, 'login');
  res.redirect('/');
});
app.post('/logout', (req, res) => { A.cerrarSesion(req, res); res.redirect('/login'); });

// ---------- Inicio ----------
app.get('/', LOGUEADO, (req, res) => {
  if (req.user.rol === 'admin') return res.redirect('/ordenes');
  if (!req.query.clasico) return res.redirect('/campo');
  const cs = db.prepare(`SELECT c.*, (SELECT count(*) FROM miembros m WHERE m.cuadrilla_id=c.id) n,
     (SELECT count(*) FROM miembros m WHERE m.cuadrilla_id=c.id AND m.confirmado_en IS NOT NULL) f
     FROM cuadrillas c WHERE c.creado_por=? AND c.fecha>=date('now','localtime','-7 days') ORDER BY c.fecha DESC, c.id DESC`).all(req.user.id);
  const deHoy = db.prepare(`SELECT c.id, c.tipo, (SELECT count(*) FROM miembros m WHERE m.cuadrilla_id=c.id) n,
     (SELECT count(*) FROM miembros m WHERE m.cuadrilla_id=c.id AND m.confirmado_en IS NOT NULL) f FROM cuadrillas c WHERE c.fecha=? AND c.creado_por=?`).all(hoy(), req.user.id);
  const apps = db.prepare('SELECT tipo, count(*) n FROM ordenes WHERE fecha=? GROUP BY tipo').all(hoy());
  const botones = Object.entries(TIPOS).map(([k, t]) => {
    const ya = deHoy.find(c => c.tipo === k), n = apps.find(a => a.tipo === k)?.n;
    const plan = n ? `<small>${n} aplicación(es) programada(s) hoy</small>` : '';
    if (ya) return `<a class="tipo-hoy hecho" href="/cuadrillas/${ya.id}/confirmar-rapido"><b>${h(t)}</b><span class="pill ${ya.f === ya.n ? 'p-ok' : 'p-w'}">${ya.f} de ${ya.n} confirmados</span>${plan}</a>`;
    const base = ultimaCuadrilla(k, req.user.id);
    return `<a class="tipo-hoy" href="/cuadrillas/nueva?tipo=${k}"><b>${h(t)}</b><span>${base ? `Igual que el ${fdate(base.fecha)} · ${base.n} personas` : 'Registrar por primera vez'}</span>${plan}</a>`;
  }).join('');
  res.send(layout(req, 'Buenos días', `
   <section class="card"><h2>Cuadrillas de hoy</h2><p class="nota">Toque el tipo de equipo. La cuadrilla aparece como la última vez: solo quite a quien falte o cambie una bomba, y guarde.
   Esa misma cuadrilla firma todas las aplicaciones del día con ese equipo.</p><div class="tipos-hoy">${botones}</div></section>
   <section class="card"><h2>Mis cuadrillas recientes</h2>${listaCuadrillas(cs)}</section>`,
   { sub: 'Un registro por la mañana, y las firmas aparecen en todas las boletas del día.' }));
});

function ultimaCuadrilla(tipo, usuarioId) {
  return db.prepare(`SELECT c.id, c.fecha, (SELECT count(*) FROM miembros m WHERE m.cuadrilla_id=c.id) n FROM cuadrillas c
    WHERE c.tipo=? ORDER BY (c.creado_por=?) DESC, c.fecha DESC, c.id DESC LIMIT 1`).get(tipo, usuarioId);
}

function listaCuadrillas(cs) {
  if (!cs.length) return '<p class="nota">Todavía no hay cuadrillas registradas.</p>';
  return `<div class="tbl"><table class="stack"><thead><tr><th>Fecha</th><th>Tipo</th><th>Personas</th><th>Confirmadas</th><th></th></tr></thead><tbody>
  ${cs.map(c => `<tr><td>${fdate(c.fecha)}</td><td>${h(TIPOS[c.tipo])}</td><td>${c.n}</td>
   <td><span class="pill ${c.f === c.n ? 'p-ok' : 'p-w'}">${c.f} de ${c.n}</span></td><td><a href="/cuadrillas/${c.id}">Abrir</a></td></tr>`).join('')}</tbody></table></div>`;
}

// ---------- Cuadrillas ----------
function formCuadrilla(req, c, miembros) {
  const ps = personasActivas();
  const cap = miembros.find(m => m.puesto === 'Caporal'), mez = miembros.find(m => m.puesto === 'Mezclador');
  const apl = miembros.filter(m => m.puesto === 'Aplicador');
  if (!apl.length) apl.push({ bomba: '', persona_id: '' });
  const defCap = cap?.persona_id ?? req.user.persona_id;
  return `<form method="post" action="${c.id ? `/cuadrillas/${c.id}` : '/cuadrillas'}" id="fc" class="card">
  <div class="fields">
   <label>Fecha de aplicación<input type="date" name="fecha" id="fecha" value="${h(c.fecha || hoy())}" required></label>
  </div>
  <fieldset class="tipos"><legend>Tipo de equipo</legend>
   ${Object.entries(TIPOS).map(([k, t]) => `<label class="tipo"><input type="radio" name="tipo" value="${k}" ${c.tipo === k ? 'checked' : ''} required><span>${h(t)}</span></label>`).join('')}
  </fieldset>
  <div class="fields">
   <label>Caporal<select name="caporal" id="caporal" required>${opts(ps, defCap, 'Elegir…')}</select></label>
   <label class="sin-manual">Mezclador<select name="mezclador" id="mezclador">${opts(ps, mez?.persona_id, 'Elegir…')}</select></label>
  </div>
  <h3>Aplicadores</h3>
  <p class="nota sin-manual">Escriba el número de bomba que usará cada persona.</p>
  <div id="filas">${apl.map(m => filaAplicador(ps, m)).join('')}</div>
  <template id="tpl">${filaAplicador(ps, { bomba: '', persona_id: '' })}</template>
  <div class="row"><button type="button" class="btn sec" id="add">Agregar aplicador</button></div>
  <label>Nota (opcional)<input name="nota" id="nota" value="${h(c.nota)}" maxlength="200"></label>
  <div class="row"><button class="btn acc">${c.id ? 'Guardar cambios' : 'Guardar cuadrilla'}</button></div>
  ${c.id ? '<p class="nota">Si cambia la persona o la bomba de una fila, esa persona tendrá que confirmar de nuevo.</p>' : '<p class="nota">Después de guardar, la cuadrilla ya no se puede modificar desde un usuario de caporal. Revise antes de guardar.</p>'}
 </form>`;
}
function filaAplicador(ps, m) {
  return `<div class="fila"><label class="sin-manual">Bomba N°<input name="bomba[]" inputmode="numeric" maxlength="6" value="${h(m.bomba)}"></label>
   <label>Nombre<select name="persona[]">${opts(ps, m.persona_id, 'Elegir…')}</select></label>
   <button type="button" class="icon quitar" aria-label="Quitar fila">×</button></div>`;
}

function leerCuadrilla(body) {
  const tipo = body.tipo, fecha = body.fecha;
  if (!TIPOS[tipo]) throw new Error('Elija el tipo de equipo.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) throw new Error('Fecha inválida.');
  const arr = v => (Array.isArray(v) ? v : v == null ? [] : [v]);
  const bombas = arr(body.bomba), personas = arr(body.persona);
  const activos = new Set(personasActivas().map(p => p.id));
  const ms = [];
  const capId = +body.caporal;
  if (!activos.has(capId)) throw new Error('Elija al caporal.');
  ms.push({ puesto: 'Caporal', bomba: null, persona_id: capId });
  if (tipo !== 'manual' && body.mezclador) {
    if (!activos.has(+body.mezclador)) throw new Error('Mezclador inválido.');
    ms.push({ puesto: 'Mezclador', bomba: null, persona_id: +body.mezclador });
  }
  personas.forEach((p, i) => {
    if (!p) return;
    if (!activos.has(+p)) throw new Error('Persona inválida en la fila ' + (i + 1) + '.');
    const b = tipo === 'manual' ? null : String(bombas[i] || '').trim();
    if (tipo !== 'manual' && !b) throw new Error('Falta el número de bomba en la fila ' + (i + 1) + '.');
    ms.push({ puesto: 'Aplicador', bomba: b, persona_id: +p });
  });
  if (!ms.some(m => m.puesto === 'Aplicador')) throw new Error('Agregue al menos un aplicador.');
  const ids = ms.map(m => m.persona_id);
  if (new Set(ids).size !== ids.length) throw new Error('Una persona aparece dos veces en la cuadrilla.');
  const bs = ms.filter(m => m.bomba).map(m => m.bomba);
  if (new Set(bs).size !== bs.length) throw new Error('Hay un número de bomba repetido.');
  return { fecha, tipo, nota: String(body.nota || '').slice(0, 200) || null, ms };
}

app.get('/cuadrillas/nueva', LOGUEADO, (req, res) => {
  const tipo = TIPOS[req.query.tipo] ? req.query.tipo : null;
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(req.query.fecha || '') ? req.query.fecha : hoy();
  if (tipo && req.user.rol !== 'admin') {
    const ya = db.prepare('SELECT id FROM cuadrillas WHERE fecha=? AND tipo=? AND creado_por=?').get(fecha, tipo, req.user.id);
    if (ya) return volver(res, `/cuadrillas/${ya.id}/confirmar-rapido`, 'ok', 'La cuadrilla de hoy ya estaba registrada.');
  }
  const base = tipo && ultimaCuadrilla(tipo, req.user.id);
  const ps = new Set(personasActivas().map(p => p.id));
  const ms = base ? db.prepare('SELECT puesto, bomba, persona_id FROM miembros WHERE cuadrilla_id=? ORDER BY pos').all(base.id).filter(m => ps.has(m.persona_id)) : [];
  res.send(layout(req, 'Registrar cuadrilla', (base ? `<div class="msg ok">Precargada con la cuadrilla del ${fdate(base.fecha)}. Quite a quien no vino y guarde.</div>` : '') +
    formCuadrilla(req, { tipo, fecha }, ms), { sub: 'Puestos, bombas y personas que aplican hoy.', scripts: ['/cuadrilla.js'] }));
});
app.post('/cuadrillas', LOGUEADO, (req, res) => {
  let d;
  try { d = leerCuadrilla(req.body); } catch (e) { return volver(res, '/cuadrillas/nueva', 'err', e.message); }
  const id = tx(() => {
    const id = Number(db.prepare('INSERT INTO cuadrillas(fecha,tipo,nota,creado_por,cliente_uid) VALUES(?,?,?,?,?)').run(d.fecha, d.tipo, d.nota, req.user.id, crypto.randomUUID()).lastInsertRowid);
    const ins = db.prepare('INSERT INTO miembros(cuadrilla_id,pos,puesto,bomba,persona_id) VALUES(?,?,?,?,?)');
    d.ms.forEach((m, i) => ins.run(id, i + 1, m.puesto, m.bomba, m.persona_id));
    autoVincular();
    return id;
  });
  log(req.user.id, 'crear cuadrilla', `${id} ${d.fecha} ${d.tipo}`);
  res.redirect(`/cuadrillas/${id}/confirmar-rapido`);
});

function puedeVer(req, c) { return c && (req.user.rol === 'admin' || c.creado_por === req.user.id); }

app.get('/cuadrillas', LOGUEADO, (req, res) => {
  if (req.user.rol !== 'admin') return res.redirect('/');
  const desde = req.query.desde || db.prepare("SELECT date('now','localtime','-14 days') d").get().d;
  const cs = db.prepare(`SELECT c.*, u.nombre creador, (SELECT count(*) FROM miembros m WHERE m.cuadrilla_id=c.id) n,
     (SELECT count(*) FROM miembros m WHERE m.cuadrilla_id=c.id AND m.confirmado_en IS NOT NULL) f,
     (SELECT group_concat(numero, ', ') FROM ordenes o WHERE o.cuadrilla_id=c.id) ords
     FROM cuadrillas c LEFT JOIN usuarios u ON u.id=c.creado_por WHERE c.fecha>=? ORDER BY c.fecha DESC, c.id DESC`).all(desde);
  res.send(layout(req, 'Cuadrillas', `<div class="row izq"><a class="btn acc" href="/cuadrillas/nueva">Registrar cuadrilla</a>
   <form class="filtro"><label>Desde<input type="date" name="desde" id="desde" value="${h(desde)}"></label><button class="btn sec">Filtrar</button></form></div>
   <section class="card"><div class="tbl"><table class="stack"><thead><tr><th>Fecha</th><th>Tipo</th><th>Registró</th><th>Confirmadas</th><th>Órdenes vinculadas</th><th></th></tr></thead><tbody>
   ${cs.map(c => `<tr><td>${fdate(c.fecha)}</td><td>${h(TIPOS[c.tipo])}</td><td>${h(c.creador)}</td><td><span class="pill ${c.f === c.n ? 'p-ok' : 'p-w'}">${c.f} de ${c.n}</span></td>
    <td>${c.ords ? h(c.ords) : '<span class="pill p-w">Sin orden</span>'}</td><td><a href="/cuadrillas/${c.id}">Abrir</a></td></tr>`).join('') || '<tr><td colspan="6">No hay cuadrillas en este periodo.</td></tr>'}
   </tbody></table></div></section>`));
});

app.get('/cuadrillas/:id', LOGUEADO, (req, res) => {
  const c = db.prepare('SELECT c.*, u.nombre creador FROM cuadrillas c LEFT JOIN usuarios u ON u.id=c.creado_por WHERE c.id=?').get(+req.params.id);
  if (!puedeVer(req, c)) return res.status(404).send('No encontrada');
  const ms = db.prepare(`SELECT m.*, p.nombre, p.pin_hash IS NOT NULL tiene_pin, (SELECT count(*) FROM firmas f WHERE f.persona_id=p.id) nf
     FROM miembros m JOIN personas p ON p.id=m.persona_id WHERE m.cuadrilla_id=? ORDER BY m.pos`).all(c.id);
  const ords = db.prepare('SELECT id, numero, pante FROM ordenes WHERE cuadrilla_id=? ORDER BY numero').all(c.id);
  const admin = req.user.rol === 'admin';
  res.send(layout(req, `Cuadrilla del ${fdate(c.fecha)}`, `
  <section class="card">
   <p class="meta">${h(TIPOS[c.tipo])} · registró ${h(c.creador)} · ${h(c.creado_en)}${c.nota ? ' · ' + h(c.nota) : ''}</p>
   ${admin ? `<p class="meta">Órdenes vinculadas: ${ords.length ? ords.map(o => `<a href="/ordenes/${o.id}">N° ${o.numero} (pante ${h(o.pante)})</a>`).join(', ') : 'ninguna todavía. Se vinculará sola al cargar la bitácora de ese día.'}</p>` : ''}
   <div class="miembros">${ms.map(m => `<div class="miembro">
     <div><b>${m.puesto === 'Aplicador' ? (m.bomba ? 'Bomba ' + h(m.bomba) : 'Aplicador') : h(m.puesto)}</b><div>${h(m.nombre)}</div></div>
     ${m.confirmado_en ? `<div class="conf">${m.firma_id ? `<img src="/firmas/${m.firma_id}.png" alt="Firma de ${h(m.nombre)}">` : ''}<span class="pill p-ok">Confirmó ${h(m.confirmado_en.slice(11, 16))}</span></div>`
       : !m.tiene_pin ? `<span class="pill p-w">Sin PIN registrado</span>`
       : `<form method="post" action="/cuadrillas/${c.id}/confirmar" class="pin"><input type="hidden" name="miembro" value="${m.id}">
          <input name="pin" id="pin-${m.id}" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="PIN" aria-label="PIN de ${h(m.nombre)}" required autocomplete="off">
          <button class="btn">Confirmar</button></form>`}
     ${!m.nf && m.tiene_pin ? '<small class="nota">Sin firma registrada: se imprimirá el espacio vacío.</small>' : ''}</div>`).join('')}</div>
   <p class="nota">Cada persona escribe su PIN de 4 dígitos para confirmar que participa en la aplicación. Solo entonces su firma registrada aparece en la boleta. Si alguien no confirma, su espacio se imprime vacío para firmar a mano.</p>
  </section>
  ${admin ? `<div class="row izq"><a class="btn sec" href="/cuadrillas/${c.id}/editar">Modificar cuadrilla</a>
   <form method="post" action="/cuadrillas/${c.id}/eliminar" onsubmit="return confirm('¿Eliminar esta cuadrilla?')"><button class="btn sec peligro">Eliminar</button></form></div>` : ''}`,
   { sub: 'Confirmación de participantes' }));
});

// Devuelve { ok, msg }
// Confirma a una persona con su PIN o con su carné QR. `extra`: otros días pendientes de la misma persona
// que se le mostraron en pantalla ([{uid,pos}]) y que quedan confirmados con el mismo PIN o carné.
// Devuelve { ok, msg, dias }
function confirmar(req, c, miembroId, cred, en = null, extra = []) {
  if (typeof cred !== 'object' || cred === null) cred = { pin: cred };
  const m = db.prepare('SELECT m.*, p.pin_hash, p.qr_token, p.nombre FROM miembros m JOIN personas p ON p.id=m.persona_id WHERE m.id=? AND m.cuadrilla_id=?').get(+miembroId, c.id);
  if (!m) return { ok: false, msg: 'Persona no encontrada.' };
  const k = 'pin:' + m.persona_id;
  if (A.bloqueado(k)) return { ok: false, msg: `${m.nombre} está bloqueado por 10 minutos tras varios intentos fallidos.` };
  let metodo;
  if (cred.qr) {
    if (!m.qr_token || String(cred.qr).replace(/^SIBA:/, '') !== m.qr_token) { A.fallo(k); return { ok: false, msg: `El carné no corresponde a ${m.nombre}, o es un carné anterior que ya no vale.` }; }
    metodo = 'carné QR';
  } else {
    if (!m.pin_hash) return { ok: false, msg: `${m.nombre} no tiene PIN registrado. Use su carné o pida al administrador que registre el PIN.` };
    if (!A.verify(String(cred.pin || ''), m.pin_hash)) { A.fallo(k); return { ok: false, msg: `PIN incorrecto para ${m.nombre}.` }; }
    metodo = 'PIN';
  }
  A.exito(k);
  const f = db.prepare('SELECT id FROM firmas WHERE persona_id=? ORDER BY principal DESC, id DESC LIMIT 1').get(m.persona_id);
  const set = db.prepare('UPDATE miembros SET confirmado_en=?, firma_id=?, recibido_en=? WHERE id=? AND confirmado_en IS NULL');
  const objetivo = [m.id];
  for (const x of (Array.isArray(extra) ? extra.slice(0, 62) : [])) {
    const c2 = db.prepare('SELECT * FROM cuadrillas WHERE cliente_uid=?').get(String(x.uid));
    if (!puedeVer(req, c2)) continue;
    const m2 = db.prepare('SELECT id FROM miembros WHERE cuadrilla_id=? AND pos=? AND persona_id=?').get(c2.id, +x.pos, m.persona_id);
    if (m2) objetivo.push(m2.id);
  }
  let dias = 0;
  tx(() => { for (const id of objetivo) dias += Number(set.run(en || ahora(), f?.id ?? null, en ? ahora() : null, id).changes); });
  log(req.user.id, 'confirmación ' + metodo, `cuadrilla ${c.id} persona ${m.persona_id} (${dias} día/s)`);
  if (!dias) return { ok: true, msg: `${m.nombre} ya había confirmado.`, dias };
  return { ok: true, msg: `${m.nombre} confirmó${dias > 1 ? ` ${dias} días` : ''}.`, dias };
}
app.post('/cuadrillas/:id/confirmar', LOGUEADO, (req, res) => {
  const c = db.prepare('SELECT * FROM cuadrillas WHERE id=?').get(+req.params.id);
  if (!puedeVer(req, c)) return res.status(404).send('No encontrada');
  const r = confirmar(req, c, req.body.miembro, req.body.pin);
  volver(res, `/cuadrillas/${c.id}`, r.ok ? 'ok' : 'err', r.msg);
});
app.post('/api/cuadrillas/:id/confirmar', LOGUEADO, (req, res) => {
  const c = db.prepare('SELECT * FROM cuadrillas WHERE id=?').get(+req.params.id);
  if (!puedeVer(req, c)) return res.status(404).json({ ok: false, msg: 'No encontrada' });
  res.json(confirmar(req, c, req.body.miembro, req.body.pin));
});
// Pantalla para pasar el celular de mano en mano: nombre grande y teclado numérico
app.get('/cuadrillas/:id/confirmar-rapido', LOGUEADO, (req, res) => {
  const c = db.prepare('SELECT * FROM cuadrillas WHERE id=?').get(+req.params.id);
  if (!puedeVer(req, c)) return res.status(404).send('No encontrada');
  const ms = db.prepare(`SELECT m.id, m.puesto, m.bomba, p.nombre, m.confirmado_en IS NOT NULL c, p.pin_hash IS NOT NULL tp
     FROM miembros m JOIN personas p ON p.id=m.persona_id WHERE m.cuadrilla_id=? ORDER BY m.pos`).all(c.id)
    .map(m => ({ id: m.id, nombre: m.nombre, rol: m.puesto === 'Aplicador' ? (m.bomba ? 'Bomba ' + m.bomba : 'Aplicador') : m.puesto, c: !!m.c, tp: !!m.tp }));
  res.send(layout(req, 'Confirmar participantes', `
  <section class="card rapido" id="rapido" data-c="${c.id}">
   <div class="prog"><i id="barra"></i></div><p class="nota" id="cuenta"></p>
   <div id="turno"><p class="rol" id="rol"></p><p class="quien" id="quien"></p>
    <div class="puntos" id="puntos" aria-live="polite"><i></i><i></i><i></i><i></i></div><p class="aviso" id="aviso" role="alert"></p>
    <div class="teclado" id="teclado">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" data-n="${n}">${n}</button>`).join('')}
     <button type="button" data-x="borrar" aria-label="Borrar">⌫</button><button type="button" data-n="0">0</button><button type="button" data-x="saltar">Saltar</button></div></div>
   <div id="fin" hidden><p class="quien">Listo</p><p class="nota">Las firmas confirmadas aparecerán en todas las boletas de hoy con este equipo. Quien no confirmó queda en blanco para firmar a mano.</p></div>
   <ol class="lista-conf" id="lista"></ol>
  </section>
  <script type="application/json" id="miembros">${JSON.stringify(ms).replace(/</g, '\\u003c')}</script>`,
  { sub: `${h(TIPOS[c.tipo])} · ${fdate(c.fecha)}. Pase el celular a cada persona para que escriba su PIN.`, scripts: ['/confirmar.js'] }));
});

app.get('/cuadrillas/:id/editar', ADMIN, (req, res) => {
  const c = db.prepare('SELECT * FROM cuadrillas WHERE id=?').get(+req.params.id);
  if (!c) return res.status(404).send('No encontrada');
  const ms = db.prepare('SELECT * FROM miembros WHERE cuadrilla_id=? ORDER BY pos').all(c.id);
  res.send(layout(req, 'Modificar cuadrilla', formCuadrilla(req, c, ms), { scripts: ['/cuadrilla.js'] }));
});
app.post('/cuadrillas/:id', ADMIN, (req, res) => {
  const c = db.prepare('SELECT * FROM cuadrillas WHERE id=?').get(+req.params.id);
  if (!c) return res.status(404).send('No encontrada');
  let d;
  try { d = leerCuadrilla(req.body); } catch (e) { return volver(res, `/cuadrillas/${c.id}/editar`, 'err', e.message); }
  tx(() => {
    const prev = db.prepare('SELECT * FROM miembros WHERE cuadrilla_id=?').all(c.id);
    const key = m => `${m.puesto}|${m.bomba ?? ''}|${m.persona_id}`;
    const conf = new Map(prev.filter(m => m.confirmado_en).map(m => [key(m), m]));
    db.prepare('UPDATE cuadrillas SET fecha=?, tipo=?, nota=? WHERE id=?').run(d.fecha, d.tipo, d.nota, c.id);
    db.prepare('DELETE FROM miembros WHERE cuadrilla_id=?').run(c.id);
    const ins = db.prepare('INSERT INTO miembros(cuadrilla_id,pos,puesto,bomba,persona_id,confirmado_en,firma_id) VALUES(?,?,?,?,?,?,?)');
    d.ms.forEach((m, i) => { const p = conf.get(key(m)); ins.run(c.id, i + 1, m.puesto, m.bomba, m.persona_id, p?.confirmado_en ?? null, p?.firma_id ?? null); });
    if (c.fecha !== d.fecha || c.tipo !== d.tipo) db.prepare('UPDATE ordenes SET cuadrilla_id=NULL WHERE cuadrilla_id=? AND vinculo_manual=0').run(c.id);
    autoVincular();
  });
  log(req.user.id, 'modificar cuadrilla', String(c.id));
  volver(res, `/cuadrillas/${c.id}`, 'ok', 'Cambios guardados.');
});
app.post('/cuadrillas/:id/eliminar', ADMIN, (req, res) => {
  db.prepare('DELETE FROM cuadrillas WHERE id=?').run(+req.params.id);
  log(req.user.id, 'eliminar cuadrilla', req.params.id);
  volver(res, '/cuadrillas', 'ok', 'Cuadrilla eliminada.');
});

// ---------- Campo: app del caporal que funciona sin señal ----------
// El teléfono guarda personal y cuadrillas, registra sin conexión y envía todo al recuperar la señal.
app.get('/campo', LOGUEADO, (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(__dirname, '..', 'public', 'campo.html'));
});

function datosCampo(user) {
  const cs = db.prepare(`SELECT id, cliente_uid uid, fecha, tipo, nota FROM cuadrillas
     WHERE (creado_por=? OR ?='admin') AND fecha>=date('now','localtime','-90 days') ORDER BY fecha DESC, id DESC`).all(user.id, user.rol);
  const mq = db.prepare('SELECT pos, puesto, bomba, persona_id, confirmado_en IS NOT NULL c FROM miembros WHERE cuadrilla_id=? ORDER BY pos');
  return {
    usuario: { id: user.id, nombre: user.nombre, rol: user.rol, persona_id: user.persona_id },
    hoy: hoy(), tipos: TIPOS,
    personas: db.prepare('SELECT id, nombre, puesto, pin_hash IS NOT NULL tp, qr_token FROM personas WHERE activo=1 ORDER BY nombre').all()
      .map(({ qr_token, ...p }) => ({ ...p, tp: !!p.tp, qr: huellaQr(qr_token) })),
    cuadrillas: cs.map(c => ({ uid: c.uid, fecha: c.fecha, tipo: c.tipo, nota: c.nota, miembros: mq.all(c.id).map(m => ({ ...m, c: !!m.c })) })),
  };
}
app.get('/api/campo/datos', LOGUEADO, (req, res) => res.json(datosCampo(req.user)));

// Recibe la cola de operaciones del teléfono. Cada operación es idempotente (se puede reenviar sin duplicar).
app.post('/api/campo/sincronizar', LOGUEADO, (req, res) => {
  const ops = Array.isArray(req.body.ops) ? req.body.ops.slice(0, 500) : [];
  const resultados = [];
  for (const op of ops) {
    try {
      if (op.tipo === 'cuadrilla') {
        const ya = db.prepare('SELECT id FROM cuadrillas WHERE cliente_uid=?').get(String(op.uid));
        if (ya) { resultados.push({ id: op.id, ok: true }); continue; }
        if (op.fecha > hoy()) throw new Error('No se pueden registrar fechas futuras.');
        const d = leerCuadrilla({ fecha: op.fecha, tipo: op.equipo, nota: op.nota, caporal: op.caporal, mezclador: op.mezclador,
          bomba: (op.aplicadores || []).map(a => a.bomba), persona: (op.aplicadores || []).map(a => a.persona_id) });
        tx(() => {
          const id = Number(db.prepare('INSERT INTO cuadrillas(fecha,tipo,nota,creado_por,cliente_uid) VALUES(?,?,?,?,?)').run(d.fecha, d.tipo, d.nota, req.user.id, String(op.uid)).lastInsertRowid);
          const ins = db.prepare('INSERT INTO miembros(cuadrilla_id,pos,puesto,bomba,persona_id) VALUES(?,?,?,?,?)');
          d.ms.forEach((m, i) => ins.run(id, i + 1, m.puesto, m.bomba, m.persona_id));
          autoVincular();
          log(req.user.id, 'crear cuadrilla (campo)', `${id} ${d.fecha} ${d.tipo}`);
        });
        resultados.push({ id: op.id, ok: true });
      } else if (op.tipo === 'confirmar') {
        const c = db.prepare('SELECT * FROM cuadrillas WHERE cliente_uid=?').get(String(op.uid));
        if (!puedeVer(req, c)) throw new Error('La cuadrilla ya no existe.');
        const m = db.prepare('SELECT id FROM miembros WHERE cuadrilla_id=? AND pos=?').get(c.id, +op.pos);
        if (!m) throw new Error('La persona ya no está en la cuadrilla.');
        // Hora real de la confirmación (la del teléfono si se hizo sin señal), nunca en el futuro
        const en = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(op.en || '') && op.en <= ahora() ? op.en : ahora();
        const r = confirmar(req, c, m.id, op.qr ? { qr: op.qr } : { pin: op.pin }, en, op.extra);
        resultados.push({ id: op.id, ok: r.ok, msg: r.msg, dias: r.dias });
      } else resultados.push({ id: op.id, ok: false, msg: 'Operación desconocida' });
    } catch (e) { resultados.push({ id: op.id, ok: false, msg: e.message }); }
  }
  res.json({ resultados, datos: datosCampo(req.user) });
});

// ---------- Órdenes (de la bitácora) ----------
app.get('/ordenes', ADMIN, (req, res) => {
  const ult = db.prepare('SELECT max(fecha) f FROM ordenes').get().f;
  const desde = req.query.desde || (ult ? db.prepare("SELECT date(?, '-14 days') d").get(ult).d : hoy());
  const hasta = req.query.hasta || ult || hoy();
  const q = String(req.query.q || '').trim();
  const os = db.prepare(`SELECT o.*, (SELECT count(*) FROM orden_items i WHERE i.orden_id=o.id) np,
      (SELECT count(*) FROM miembros m WHERE m.cuadrilla_id=o.cuadrilla_id) n,
      (SELECT count(*) FROM miembros m WHERE m.cuadrilla_id=o.cuadrilla_id AND m.confirmado_en IS NOT NULL) f
      FROM ordenes o WHERE o.fecha BETWEEN ? AND ?
      AND (?='' OR o.pante LIKE ? OR o.responsable LIKE ? OR CAST(o.numero AS TEXT)=? OR EXISTS(SELECT 1 FROM orden_items i WHERE i.orden_id=o.id AND i.insumo LIKE ?))
      ORDER BY o.fecha DESC, o.numero DESC LIMIT 300`).all(desde, hasta, q, `%${q}%`, `%${q}%`, q, `%${q}%`);
  const total = db.prepare('SELECT count(*) n FROM ordenes').get().n;
  const sin = os.filter(o => !o.cuadrilla_id).length;
  res.send(layout(req, 'Órdenes de aplicación', `
  <div class="kpis"><div class="kpi"><b>${total}</b><span>órdenes en el sistema</span></div>
   <div class="kpi"><b>${os.length}</b><span>en el periodo elegido</span></div>
   <div class="kpi"><b class="${sin ? 'warn' : ''}">${sin}</b><span>sin cuadrilla vinculada</span></div></div>
  <form class="filtro card">
   <label>Desde<input type="date" name="desde" id="f-desde" value="${h(desde)}"></label>
   <label>Hasta<input type="date" name="hasta" id="f-hasta" value="${h(hasta)}"></label>
   <label class="crece">Buscar<input name="q" id="f-q" value="${h(q)}" placeholder="N°, pante, insumo o responsable"></label>
   <button class="btn sec">Filtrar</button></form>
  <form method="get" action="/imprimir" class="card" id="fimp">
   <div class="row izq"><b>Imprimir selección:</b>
    <select name="doc" id="doc"><option value="ambos">Orden + boleta de aplicadores</option><option value="orden">Solo orden de aplicación</option><option value="aplicadores">Solo boleta de aplicadores</option></select>
    <button class="btn acc">Imprimir</button><label class="chk"><input type="checkbox" id="todos"> Seleccionar todas</label></div>
   <div class="tbl"><table class="stack"><thead><tr><th></th><th>N°</th><th>Fecha</th><th>Pante</th><th>Trabajo / equipo</th><th>Productos</th><th>Cuadrilla</th><th></th></tr></thead><tbody>
   ${os.map(o => `<tr><td><input type="checkbox" name="ids" value="${o.id}" aria-label="Seleccionar orden ${o.numero}"></td><td><b>${o.numero}</b></td><td>${fdate(o.fecha)}</td><td>${h(o.pante)}</td>
    <td>${h(o.trabajo)}<div class="ia">${h(o.equipo)}</div></td><td>${o.np}</td>
    <td>${o.cuadrilla_id ? `<span class="pill ${o.f === o.n ? 'p-ok' : 'p-w'}">${o.f} de ${o.n} firmas</span>` : '<span class="pill p-a">Sin cuadrilla</span>'}</td>
    <td><a href="/ordenes/${o.id}">Ver</a></td></tr>`).join('') || '<tr><td colspan="8">No hay órdenes en este periodo. Cargue la bitácora en «Cargar bitácora».</td></tr>'}
   </tbody></table></div></form>
  <script>document.getElementById('todos').onchange=e=>document.querySelectorAll('#fimp [name=ids]').forEach(c=>c.checked=e.target.checked)</script>`,
  { sub: 'Salen de la bitácora cargada. Cada una se imprime junto con su boleta de aplicadores.' }));
});

app.get('/ordenes/:id', ADMIN, (req, res) => {
  const o = cargarOrden(+req.params.id);
  if (!o) return res.status(404).send('No encontrada');
  const cs = db.prepare(`SELECT c.*, (SELECT count(*) FROM miembros m WHERE m.cuadrilla_id=c.id) n FROM cuadrillas c
                         WHERE c.fecha BETWEEN date(?, '-3 days') AND date(?, '+3 days') ORDER BY c.fecha, c.id`).all(o.fecha, o.fecha);
  const pc = Math.max(0, ...o.items.map(i => i.dias_cosecha || 0)), re = Math.max(0, ...o.items.map(i => i.reingreso || 0));
  res.send(layout(req, `Orden N° ${o.numero}`, `
  <section class="card"><p class="meta">${fdate(o.fecha)} · Pante ${h(o.pante)}${o.area != null ? ' (' + o.area + ' mz)' : ''} · ${h(o.trabajo)} · ${h(o.equipo)} · Responsable: ${h(o.responsable)}</p>
   <p class="meta">Fin de aplicación: ${h(o.fin_hora || '—')} · Clima: ${h(o.clima || '—')} · Bombas: ${h(bombasDe(o) || '—')} · Reingreso: ${re} h · Días a cosecha: ${pc}</p>
   <div class="tbl"><table class="stack"><thead><tr><th>Producto</th><th>Tipo</th><th>Dosis</th><th>Toneles</th><th>Total</th><th>Cosecha</th><th>Reingreso</th></tr></thead><tbody>
   ${o.items.map(i => `<tr><td><b>${h(i.insumo)}</b><div class="ia">${h(i.ia)}</div></td><td>${h(i.tipo_insumo)}</td><td>${i.dosis ?? ''} ${h(i.ud_dosis)}</td><td>${i.toneles ?? ''}</td><td>${i.total ?? ''} ${h(i.ud_total)}</td><td>${i.dias_cosecha ?? 0} d</td><td>${i.reingreso ?? 0} h</td></tr>`).join('')}
   </tbody></table></div></section>
  <section class="card"><h2>Cuadrilla</h2>
   ${o.cuadrilla_id ? `<p>${o.miembros.map(m => `${h(m.puesto === 'Aplicador' ? 'Bomba ' + (m.bomba || '-') : m.puesto)}: ${h(m.nombre)} ${m.confirmado_en ? '✓' : ''}`).join(' · ')}</p><p><a href="/cuadrillas/${o.cuadrilla_id}">Abrir cuadrilla</a></p>` : '<p class="nota">No hay cuadrilla vinculada. Elija una abajo o espere a que el caporal la registre.</p>'}
   <form method="post" action="/ordenes/${o.id}/vincular" class="filtro"><label class="crece">Vincular con
    <select name="cuadrilla" id="cuadrilla"><option value="">Ninguna (volver a automático)</option>
    ${cs.map(c => `<option value="${c.id}"${c.id === o.cuadrilla_id ? ' selected' : ''}>${fdate(c.fecha)} · ${h(TIPOS[c.tipo])} · ${c.n} personas</option>`).join('')}</select></label>
    <button class="btn sec">Guardar vínculo</button></form>
  </section>
  <div class="row izq"><a class="btn acc" href="/imprimir?ids=${o.id}&doc=ambos">Imprimir orden y boleta</a>
   <a class="btn sec" href="/imprimir?ids=${o.id}&doc=orden">Solo orden</a><a class="btn sec" href="/imprimir?ids=${o.id}&doc=aplicadores">Solo aplicadores</a></div>`));
});
app.post('/ordenes/:id/vincular', ADMIN, (req, res) => {
  const id = +req.params.id, c = req.body.cuadrilla ? +req.body.cuadrilla : null;
  if (c) db.prepare('UPDATE ordenes SET cuadrilla_id=?, vinculo_manual=1 WHERE id=?').run(c, id);
  else { db.prepare('UPDATE ordenes SET cuadrilla_id=NULL, vinculo_manual=0 WHERE id=?').run(id); autoVincular(); }
  log(req.user.id, 'vincular orden', `${id} -> ${c}`);
  volver(res, `/ordenes/${id}`, 'ok', 'Vínculo actualizado.');
});

app.get('/imprimir', ADMIN, (req, res) => {
  const ids = [].concat(req.query.ids || []).flatMap(s => String(s).split(',')).map(Number).filter(Boolean);
  const doc = ['orden', 'aplicadores'].includes(req.query.doc) ? req.query.doc : 'ambos';
  log(req.user.id, 'imprimir', ids.join(',') + ' ' + doc);
  res.send(paginaImpresion(ids, doc));
});

// ---------- Cargar bitácora ----------
app.get('/importar', ADMIN, (req, res) => {
  res.send(layout(req, 'Cargar bitácora', `<form method="post" action="/importar" enctype="multipart/form-data" class="card">
   <p>Suba el archivo de Excel de la bitácora (.xlsx o .xlsm). El sistema busca la hoja <b>BD_Bitacora</b> o cualquier hoja con los encabezados
   «No. Boleta», «Fecha», «Pante», «Insumo»… Cada número de boleta se convierte en una orden de aplicación, y se vincula sola con la cuadrilla del mismo día y tipo de equipo.</p>
   <label>Archivo<input type="file" name="archivo" id="archivo" accept=".xlsx,.xlsm" required></label>
   <label class="chk"><input type="checkbox" name="reemplazar" value="1" id="reemplazar"> Actualizar las boletas que ya existen (si no, solo se agregan las nuevas)</label>
   <div class="row izq"><button class="btn acc">Cargar</button></div></form>`, { sub: 'De aquí salen la orden de aplicación y la boleta de aplicadores.' }));
});
app.post('/importar', ADMIN, upload.single('archivo'), async (req, res) => {
  if (!req.file) return volver(res, '/importar', 'err', 'Elija un archivo.');
  try {
    const r = await importarBitacora(req.file.buffer, { reemplazar: !!req.body.reemplazar });
    log(req.user.id, 'importar bitácora', JSON.stringify({ ...r, avisos: r.avisos.length }));
    res.send(layout(req, 'Bitácora cargada', `<section class="card">
     <div class="kpis"><div class="kpi"><b>${r.nuevas}</b><span>órdenes nuevas</span></div><div class="kpi"><b>${r.actualizadas}</b><span>actualizadas</span></div>
     <div class="kpi"><b>${r.omitidas}</b><span>ya existían (sin cambios)</span></div><div class="kpi"><b>${r.vinculadas}</b><span>vinculadas a una cuadrilla</span></div></div>
     <p class="meta">Hoja leída: ${h(r.hoja)}</p>
     ${r.avisos.length ? `<details><summary>${r.avisos.length} aviso(s)</summary><ul>${r.avisos.slice(0, 200).map(a => `<li>${h(a)}</li>`).join('')}</ul></details>` : ''}
     <div class="row izq"><a class="btn acc" href="/ordenes">Ver órdenes</a></div></section>`));
  } catch (e) {
    volver(res, '/importar', 'err', 'No se pudo leer el archivo: ' + e.message);
  }
});

// ---------- Personal y firmas ----------
app.get('/personal', ADMIN, (req, res) => {
  const ps = db.prepare(`SELECT p.*, (SELECT count(*) FROM firmas f WHERE f.persona_id=p.id) nf FROM personas p ORDER BY p.activo DESC, p.nombre`).all();
  res.send(layout(req, 'Personal y firmas', `
  <div class="row izq"><a class="btn sec" href="/personal/firmas-lote">Subir varias firmas a la vez</a><a class="btn sec" href="/personal/carnes">Imprimir carnés QR</a></div>
  <form method="post" action="/personal" class="card filtro"><label class="crece">Nombre completo<input name="nombre" id="p-nombre" required maxlength="80"></label>
   <label>Puesto habitual<select name="puesto" id="p-puesto"><option>Aplicador</option><option>Mezclador</option><option>Caporal</option></select></label>
   <button class="btn acc">Agregar persona</button></form>
  <section class="card"><div class="tbl"><table class="stack"><thead><tr><th>Nombre</th><th>Puesto</th><th>PIN</th><th>Firmas</th><th>Estado</th><th></th></tr></thead><tbody>
  ${ps.map(p => `<tr><td><b>${h(p.nombre)}</b></td><td>${h(p.puesto)}</td><td>${p.pin_hash ? '<span class="pill p-ok">Registrado</span>' : '<span class="pill p-w">Falta</span>'}</td>
   <td>${p.nf ? `<span class="pill p-ok">${p.nf}</span>` : '<span class="pill p-w">Ninguna</span>'}</td><td>${p.activo ? 'Activo' : 'Inactivo'}</td><td><a href="/personal/${p.id}">Editar</a></td></tr>`).join('')}
  </tbody></table></div></section>`, { sub: 'Personas que pueden aparecer en una cuadrilla, su PIN y sus firmas registradas.' }));
});
app.post('/personal', ADMIN, (req, res) => {
  const nombre = String(req.body.nombre || '').trim().replace(/\s+/g, ' ');
  const puesto = ['Aplicador', 'Mezclador', 'Caporal'].includes(req.body.puesto) ? req.body.puesto : 'Aplicador';
  if (!nombre) return volver(res, '/personal', 'err', 'Escriba el nombre.');
  try { const r = db.prepare('INSERT INTO personas(nombre,puesto,qr_token) VALUES(?,?,?)').run(nombre, puesto, nuevoQr()); res.redirect('/personal/' + r.lastInsertRowid); }
  catch { volver(res, '/personal', 'err', 'Ya existe una persona con ese nombre.'); }
});
app.get('/personal/firmas-lote', ADMIN, (req, res) => {
  res.send(layout(req, 'Subir firmas en lote', `<section class="card">
   <p>Seleccione todas las imágenes de una vez. Cada archivo debe llamarse con el <b>nombre completo</b> de la persona, tal como aparece en «Personal», seguido de un número: por ejemplo <code>Juan Pérez 1.jpg</code> y <code>Juan Pérez 2.jpg</code>.</p>
   <label>Imágenes<input type="file" id="lote" accept="image/*" multiple></label>
   <div id="res" class="lote"></div></section>`, { scripts: ['/firma.js'] }));
});
// Carnés QR para imprimir (tamaño tarjeta, 8 por hoja carta)
app.get('/personal/carnes', ADMIN, async (req, res) => {
  const ids = [].concat(req.query.ids || []).flatMap(s => String(s).split(',')).map(Number).filter(Boolean);
  const ps = db.prepare('SELECT id, nombre, puesto, qr_token FROM personas WHERE activo=1 ORDER BY nombre').all().filter(p => !ids.length || ids.includes(p.id));
  const c = cfg();
  const carnes = await Promise.all(ps.map(async p => `<div class="carne"><div class="cab"><img src="/img/logo.jpeg" alt=""><span>${h(c.empresa_boleta)}</span></div>
    <div class="cuerpo"><div class="qr">${await QRCode.toString('SIBA:' + p.qr_token, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' })}</div>
    <div><b>${h(p.nombre)}</b><span>${h(p.puesto)}</span><small>Carné de aplicador. Personal e intransferible: preséntelo al caporal al inicio de labores.</small></div></div></div>`));
  log(req.user.id, 'imprimir carnés', ps.map(p => p.id).join(','));
  res.send(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Carnés QR</title><link rel="stylesheet" href="/carnes.css"></head><body>
  <div class="barra"><button onclick="print()">Imprimir</button><a href="/personal">Volver</a><span>${ps.length} carné(s). Imprima en cartulina y plastifique.</span></div>
  <div class="hoja">${carnes.join('')}</div></body></html>`);
});
app.post('/personal/:id/qr', ADMIN, (req, res) => {
  db.prepare('UPDATE personas SET qr_token=? WHERE id=?').run(nuevoQr(), +req.params.id);
  log(req.user.id, 'reemplazar carné QR', req.params.id);
  volver(res, `/personal/${+req.params.id}`, 'ok', 'Se generó un carné nuevo. El carné anterior ya no sirve: imprima el nuevo.');
});
app.get('/personal/:id', ADMIN, (req, res) => {
  const p = db.prepare('SELECT * FROM personas WHERE id=?').get(+req.params.id);
  if (!p) return res.status(404).send('No encontrada');
  const fs = db.prepare('SELECT id, principal, creado FROM firmas WHERE persona_id=? ORDER BY id').all(p.id);
  res.send(layout(req, p.nombre, `
  <form method="post" action="/personal/${p.id}" class="card"><div class="fields">
   <label>Nombre completo<input name="nombre" id="e-nombre" value="${h(p.nombre)}" required maxlength="80"></label>
   <label>Puesto habitual<select name="puesto" id="e-puesto">${['Aplicador', 'Mezclador', 'Caporal'].map(x => `<option${x === p.puesto ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
   <label>Nuevo PIN (4 dígitos)<input name="pin" id="e-pin" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" placeholder="${p.pin_hash ? 'Dejar vacío para no cambiar' : 'Sin PIN'}"></label>
   <label>Estado<select name="activo" id="e-activo"><option value="1"${p.activo ? ' selected' : ''}>Activo</option><option value="0"${p.activo ? '' : ' selected'}>Inactivo</option></select></label>
  </div><p class="nota">La persona debe elegir su PIN en privado. Con él confirma cada mañana que participa en la aplicación.</p>
  <div class="row izq"><button class="btn acc">Guardar</button></div></form>
  <section class="card"><h2>Carné QR</h2>
   <p class="nota">El caporal escanea este carné con la cámara del teléfono para confirmar a la persona. Si se pierde, genere uno nuevo: el anterior deja de funcionar.</p>
   <div class="row izq"><a class="btn sec" href="/personal/carnes?ids=${p.id}">Imprimir carné</a>
    <form method="post" action="/personal/${p.id}/qr" onsubmit="return confirm('¿Reemplazar el carné? El actual dejará de funcionar.')"><button class="btn sec peligro">Carné perdido: generar uno nuevo</button></form></div>
  </section>
  <section class="card"><h2>Firmas registradas</h2>
   <div class="firmas">${fs.map(f => `<div class="firma-c"><img src="/firmas/${f.id}.png" alt="Firma">
    <div class="row izq">${f.principal ? '<span class="pill p-ok">Se usa en las boletas</span>' : `<form method="post" action="/firmas/${f.id}/principal"><button class="btn sec">Usar esta</button></form>`}
    <form method="post" action="/firmas/${f.id}/eliminar" onsubmit="return confirm('¿Eliminar esta firma?')"><button class="btn sec peligro">Eliminar</button></form></div></div>`).join('') || '<p class="nota">Sin firmas todavía.</p>'}</div>
   <h3>Agregar firma</h3>
   <p class="nota">Suba la foto o el escaneo de la firma. El sistema quita el fondo y recorta el espacio sobrante; revise la vista previa antes de guardar.</p>
   <input type="file" id="archivo-firma" accept="image/*" data-persona="${p.id}">
   <div id="previa" class="previa" hidden><canvas id="cv-previa"></canvas>
    <label>Sensibilidad<input type="range" id="umbral" min="80" max="220" value="170"></label>
    <div class="row izq"><button type="button" class="btn acc" id="guardar-firma">Guardar firma</button></div></div>
  </section>`, { scripts: ['/firma.js'] }));
});
app.post('/personal/:id', ADMIN, (req, res) => {
  const id = +req.params.id;
  const nombre = String(req.body.nombre || '').trim().replace(/\s+/g, ' ');
  const puesto = ['Aplicador', 'Mezclador', 'Caporal'].includes(req.body.puesto) ? req.body.puesto : 'Aplicador';
  const pin = String(req.body.pin || '');
  if (pin && !/^\d{4}$/.test(pin)) return volver(res, `/personal/${id}`, 'err', 'El PIN debe tener 4 dígitos.');
  try {
    db.prepare('UPDATE personas SET nombre=?, puesto=?, activo=? WHERE id=?').run(nombre, puesto, req.body.activo === '0' ? 0 : 1, id);
    if (pin) db.prepare('UPDATE personas SET pin_hash=? WHERE id=?').run(A.hash(pin), id);
  } catch { return volver(res, `/personal/${id}`, 'err', 'Ya existe otra persona con ese nombre.'); }
  log(req.user.id, 'editar persona', String(id) + (pin ? ' (PIN cambiado)' : ''));
  volver(res, `/personal/${id}`, 'ok', 'Datos guardados.');
});

function pngDe(dataUrl) {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('Imagen inválida');
  const b = Buffer.from(m[1], 'base64');
  if (b.length > 1.5 * 1024 * 1024 || b.readUInt32BE(0) !== 0x89504e47) throw new Error('Imagen inválida');
  return b;
}
function guardarFirma(personaId, png) {
  const tiene = db.prepare('SELECT count(*) n FROM firmas WHERE persona_id=?').get(personaId).n;
  return Number(db.prepare('INSERT INTO firmas(persona_id,png,principal) VALUES(?,?,?)').run(personaId, png, tiene ? 0 : 1).lastInsertRowid);
}
app.post('/api/personas/:id/firmas', ADMIN, (req, res) => {
  try {
    const p = db.prepare('SELECT id FROM personas WHERE id=?').get(+req.params.id);
    if (!p) throw new Error('Persona no encontrada');
    const id = guardarFirma(p.id, pngDe(req.body.png));
    log(req.user.id, 'subir firma', `persona ${p.id}`);
    res.json({ ok: true, id });
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/api/firmas/lote', ADMIN, (req, res) => {
  try {
    const { norm } = require('./importar');
    const base = norm(String(req.body.nombre || '').replace(/\.[a-z0-9]+$/i, '').replace(/[\s_-]*\(?\d+\)?$/, '').replace(/[_-]+/g, ' '));
    const p = db.prepare('SELECT id, nombre FROM personas').all().find(x => norm(x.nombre) === base);
    if (!p) return res.status(404).json({ ok: false, error: 'No hay una persona con ese nombre' });
    guardarFirma(p.id, pngDe(req.body.png));
    log(req.user.id, 'subir firma', `persona ${p.id} (lote)`);
    res.json({ ok: true, persona: p.nombre });
  } catch (e) { res.status(400).json({ ok: false, error: e.message }); }
});
app.post('/firmas/:id/principal', ADMIN, (req, res) => {
  const f = db.prepare('SELECT persona_id FROM firmas WHERE id=?').get(+req.params.id);
  if (!f) return res.status(404).send('No encontrada');
  db.prepare('UPDATE firmas SET principal=(id=?) WHERE persona_id=?').run(+req.params.id, f.persona_id);
  volver(res, `/personal/${f.persona_id}`, 'ok', 'Firma elegida.');
});
app.post('/firmas/:id/eliminar', ADMIN, (req, res) => {
  const f = db.prepare('SELECT persona_id, principal FROM firmas WHERE id=?').get(+req.params.id);
  if (!f) return res.status(404).send('No encontrada');
  const usada = db.prepare('SELECT count(*) n FROM miembros WHERE firma_id=?').get(+req.params.id).n;
  if (usada) return volver(res, `/personal/${f.persona_id}`, 'err', 'Esta firma ya aparece en boletas confirmadas; no se puede eliminar.');
  db.prepare('DELETE FROM firmas WHERE id=?').run(+req.params.id);
  if (f.principal) db.prepare('UPDATE firmas SET principal=1 WHERE id=(SELECT min(id) FROM firmas WHERE persona_id=?)').run(f.persona_id);
  volver(res, `/personal/${f.persona_id}`, 'ok', 'Firma eliminada.');
});
app.get('/firmas/:id.png', LOGUEADO, (req, res) => {
  const f = db.prepare('SELECT png FROM firmas WHERE id=?').get(+req.params.id);
  if (!f) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.type('png').send(Buffer.from(f.png));
});

// ---------- Usuarios ----------
app.get('/usuarios', ADMIN, (req, res) => {
  const us = db.prepare('SELECT u.*, p.nombre persona FROM usuarios u LEFT JOIN personas p ON p.id=u.persona_id ORDER BY u.activo DESC, u.rol, u.usuario').all();
  const ps = personasActivas();
  res.send(layout(req, 'Usuarios', `
  <form method="post" action="/usuarios" class="card"><h2>Nuevo usuario</h2><div class="fields">
   <label>Usuario<input name="usuario" id="u-usuario" required pattern="[A-Za-z0-9._-]{3,30}" autocomplete="off"></label>
   <label>Nombre<input name="nombre" id="u-nombre" required maxlength="80"></label>
   <label>Rol<select name="rol" id="u-rol"><option value="caporal">Caporal (solo ingreso de cuadrillas)</option><option value="admin">Administrador</option></select></label>
   <label>Persona (para caporales)<select name="persona" id="u-persona">${opts(ps, null, 'Ninguna')}</select></label>
   <label>Contraseña<input name="clave" id="u-clave" type="password" minlength="8" required autocomplete="new-password"></label>
  </div><div class="row izq"><button class="btn acc">Crear usuario</button></div></form>
  <section class="card"><div class="tbl"><table class="stack"><thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Estado</th><th>Cambiar contraseña</th></tr></thead><tbody>
  ${us.map(u => `<tr><td><b>${h(u.usuario)}</b></td><td>${h(u.nombre)}${u.persona ? `<div class="ia">${h(u.persona)}</div>` : ''}</td><td>${u.rol === 'admin' ? 'Administrador' : 'Caporal'}</td>
   <td><form method="post" action="/usuarios/${u.id}"><input type="hidden" name="activo" value="${u.activo ? 0 : 1}"><button class="btn sec">${u.activo ? 'Desactivar' : 'Activar'}</button></form></td>
   <td><form method="post" action="/usuarios/${u.id}" class="pin"><input name="clave" id="clave-${u.id}" type="password" minlength="8" placeholder="Nueva" aria-label="Nueva contraseña de ${h(u.usuario)}" autocomplete="new-password"><button class="btn sec">Cambiar</button></form></td></tr>`).join('')}
  </tbody></table></div></section>`));
});
app.post('/usuarios', ADMIN, (req, res) => {
  const { usuario, nombre, rol, clave } = req.body;
  if (!/^[A-Za-z0-9._-]{3,30}$/.test(usuario || '') || !nombre || !['admin', 'caporal'].includes(rol) || String(clave || '').length < 8)
    return volver(res, '/usuarios', 'err', 'Revise los datos: usuario de 3 a 30 letras y contraseña de al menos 8 caracteres.');
  try { db.prepare('INSERT INTO usuarios(usuario,nombre,rol,pass_hash,persona_id) VALUES(?,?,?,?,?)').run(usuario, nombre, rol, A.hash(clave), req.body.persona ? +req.body.persona : null); }
  catch { return volver(res, '/usuarios', 'err', 'Ese usuario ya existe.'); }
  log(req.user.id, 'crear usuario', usuario);
  volver(res, '/usuarios', 'ok', 'Usuario creado.');
});
app.post('/usuarios/:id', ADMIN, (req, res) => {
  const id = +req.params.id;
  if (req.body.activo != null) {
    if (id === req.user.id) return volver(res, '/usuarios', 'err', 'No puede desactivar su propio usuario.');
    db.prepare('UPDATE usuarios SET activo=? WHERE id=?').run(req.body.activo === '1' ? 1 : 0, id);
    db.prepare('DELETE FROM sesiones WHERE usuario_id=?').run(id);
  }
  if (req.body.clave) {
    if (String(req.body.clave).length < 8) return volver(res, '/usuarios', 'err', 'La contraseña debe tener al menos 8 caracteres.');
    db.prepare('UPDATE usuarios SET pass_hash=? WHERE id=?').run(A.hash(req.body.clave), id);
  }
  log(req.user.id, 'editar usuario', String(id));
  volver(res, '/usuarios', 'ok', 'Usuario actualizado.');
});

// ---------- Ajustes ----------
const CAMPOS = [['empresa_orden', 'Empresa / ubicación (orden de aplicación)'], ['empresa_boleta', 'Empresa (boleta de aplicadores)'], ['cultivo', 'Cultivo a tratar'], ['frecuencia', 'Frecuencia'], ['version_orden', 'Versión del formato BPA-14']];
app.get('/config', ADMIN, (req, res) => {
  const c = cfg();
  res.send(layout(req, 'Ajustes', `<form method="post" action="/config" class="card"><div class="fields">
   ${CAMPOS.map(([k, t]) => `<label>${t}<input name="${k}" id="c-${k}" value="${h(c[k])}" maxlength="120"></label>`).join('')}
  </div><div class="row izq"><button class="btn acc">Guardar</button></div></form>`, { sub: 'Textos fijos que aparecen en las hojas impresas.' }));
});
app.post('/config', ADMIN, (req, res) => {
  for (const [k] of CAMPOS) if (req.body[k] != null) db.prepare('UPDATE config SET v=? WHERE k=?').run(String(req.body[k]).slice(0, 120), k);
  volver(res, '/config', 'ok', 'Ajustes guardados.');
});

app.use((err, req, res, next) => { console.error(err); res.status(500).send('Ocurrió un error. Intente de nuevo.'); });

const PORT = +process.env.PORT || 3000;
if (require.main === module) app.listen(PORT, () => console.log(`SIBA en http://localhost:${PORT}`));
module.exports = app;
