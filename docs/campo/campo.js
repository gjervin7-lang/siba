// App de campo del caporal. Funciona sin señal: guarda todo en el teléfono y lo envía al servidor cuando vuelve la conexión.
(() => {
  const $ = id => document.getElementById(id);
  const { api, leer, guardar, pad, hoyLocal, fdate, uid, el } = SIBA, ahora = SIBA.ahoraLocal;
  // Regla clave: todo se guarda primero en el teléfono y después se intenta enviar. Nadie espera a la red.
  const K = { datos: 'siba.campo.datos', cola: 'siba.campo.cola', avisos: 'siba.campo.avisos' };

  let datos = leer(K.datos, null);          // última copia recibida del servidor
  let cola = leer(K.cola, []);              // operaciones pendientes de enviar
  let avisos = leer(K.avisos, []);          // problemas detectados al sincronizar
  let estadoRed = navigator.onLine ? 'ok' : 'sin';
  let enviando = null, ultimoError = '';

  // ---------- Estado visible = datos del servidor + lo pendiente en el teléfono ----------
  const miCola = () => cola.filter(o => o.usuario === datos?.usuario.id);
  function cuadrillas() {
    const cs = (datos?.cuadrillas || []).map(c => ({ ...c, miembros: c.miembros.map(m => ({ ...m })) }));
    for (const op of miCola()) {
      if (op.tipo === 'cuadrilla' && !cs.some(c => c.uid === op.uid)) cs.unshift({ uid: op.uid, fecha: op.fecha, tipo: op.equipo, modalidad: op.modalidad || '', pend: true, miembros: miembrosDe(op) });
      if (op.tipo === 'confirmar') for (const x of [{ uid: op.uid, pos: op.pos }, ...(op.extra || [])]) {
        const m = cs.find(c => c.uid === x.uid)?.miembros.find(m => m.pos === x.pos);
        if (m && !m.c) m.c = 'pend';
      }
    }
    return cs.sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : 0));
  }
  // Mismo orden que usa el servidor: caporal, mezclador, aplicadores
  function miembrosDe(op) {
    const ms = [{ puesto: 'Caporal', bomba: null, persona_id: +op.caporal }];
    if (op.equipo !== 'manual' && op.mezclador) ms.push({ puesto: 'Mezclador', bomba: null, persona_id: +op.mezclador });
    for (const a of op.aplicadores) ms.push({ puesto: 'Aplicador', bomba: op.equipo === 'manual' ? null : a.bomba, persona_id: +a.persona_id });
    return ms.map((m, i) => ({ ...m, pos: i + 1, c: false }));
  }
  const persona = id => datos.personas.find(p => p.id === id) || { nombre: 'Persona ' + id, tp: false };
  const rolDe = m => (m.puesto === 'Aplicador' ? (m.bomba ? 'Bomba ' + m.bomba : 'Aplicador') : m.puesto);
  const restarDias = (f, n) => { const [y, m, d] = f.split('-').map(Number); const x = new Date(y, m - 1, d - n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
  // Otros días (hasta 31 hacia atrás) en que la misma persona aparece sin confirmar: se confirman con el mismo PIN o carné
  function pendientesDe(personaId, c) {
    const desde = restarDias(c.fecha, 31), out = [];
    for (const o of cuadrillas()) {
      if (o.uid === c.uid || o.fecha > c.fecha || o.fecha < desde) continue;
      const m = o.miembros.find(m => m.persona_id === personaId && !m.c);
      if (m) out.push({ uid: o.uid, pos: m.pos, fecha: o.fecha, rol: rolDe(m) });
    }
    return out;
  }

  // ---------- Red y sincronización ----------
  function pintarRed() {
    const n = miCola().length, r = $('red');
    r.className = 'pill ' + (estadoRed === 'ok' && !n ? 'p-ok' : estadoRed === 'sesion' || estadoRed === 'error' ? 'p-a' : 'p-w');
    r.textContent = estadoRed === 'sesion' ? 'Sesión vencida: ingrese de nuevo' : enviando ? 'Enviando…'
      : estadoRed === 'error' ? `Error del servidor${n ? ' · ' + n + ' pendiente(s)' : ''}`
      : estadoRed === 'sin' ? `Sin señal${n ? ' · ' + n + ' pendiente(s)' : ''}` : n ? `${n} pendiente(s)` : 'En línea · todo enviado';
  }
  async function pedir(accion, datosEnvio) {
    try { const r = await api(accion, datosEnvio); estadoRed = 'ok'; return r; }
    catch (e) {
      if (e instanceof SIBA.ErrorSesion || !SIBA.hayToken()) { estadoRed = 'sesion'; throw new Error('sesion'); }
      throw e;
    }
  }
  function recibir(d) { datos = d; guardar(K.datos, d); }

  // Envía la cola. Devuelve los resultados por id de operación ({} si no hubo conexión).
  function sincronizar() {
    if (enviando) return enviando;
    enviando = (async () => {
      const res = {};
      try {
        // Primero confirma quién tiene la sesión: solo se envía lo que registró ese mismo usuario
        recibir(await pedir('campo.datos'));
        const ops = miCola();
        if (!ops.length) return res;
        pintarRed();
        const r = await pedir('campo.sincronizar', { ops });
        for (const x of r.resultados) {
          res[x.id] = x;
          if (!x.ok) {
            const op = ops.find(o => o.id === x.id);
            avisos.push({ en: ahora(), msg: `${op?.fecha ? fdate(op.fecha) + ': ' : ''}${x.msg}` });
          }
        }
        const hechas = new Set(r.resultados.map(x => x.id));
        cola = cola.filter(o => !hechas.has(o.id));
        guardar(K.cola, cola); guardar(K.avisos, avisos);
        recibir(r.datos);
      } catch (e) {
        if (e.message !== 'sesion') estadoRed = e instanceof SIBA.ErrorRed ? 'sin' : 'error';
        if (estadoRed === 'error') ultimoError = e.message;
      } finally { enviando = null; pintarRed(); }
      return res;
    })();
    return enviando;
  }
  function encolar(op) { op.id = uid(); op.usuario = datos.usuario.id; cola.push(op); guardar(K.cola, cola); pintarRed(); return op; }

  // ---------- Vistas ----------
  function ver(v) {
    for (const x of ['login', 'inicio', 'form', 'conf']) $('v-' + x).hidden = x !== v;
    scrollTo({ top: 0 });
  }
  function pintarAvisos() {
    const box = $('avisos'); box.innerHTML = '';
    if (estadoRed === 'sesion' && datos) box.append(el('div', { className: 'msg err' }, 'Su sesión venció. ', el('a', { href: '#', textContent: 'Ingrese de nuevo', onclick: e => { e.preventDefault(); login(); } }), ': lo registrado está guardado en el teléfono y se enviará después.'));
    if (estadoRed === 'error' && ultimoError) box.append(el('div', { className: 'msg err', textContent: 'El servidor respondió con un error: ' + ultimoError + '. Lo registrado sigue guardado en el teléfono.' }));
    if (!avisos.length) return;
    const d = el('div', { className: 'msg err' }, el('b', { textContent: 'Revise: ' }));
    avisos.slice(-5).forEach(a => d.append(el('div', { textContent: a.msg })));
    d.append(el('button', { type: 'button', className: 'btn sec', textContent: 'Entendido', onclick: () => { avisos = []; guardar(K.avisos, avisos); pintarAvisos(); } }));
    box.append(d);
  }

  // Nombre del equipo con la modalidad en mochilas Matabi (p. ej. «Mochilas Matabi · Inyectada»)
  const nombreTipo = (tipo, mod) => datos.tipos[tipo] + (mod && datos.modalidades?.[mod] ? ' · ' + datos.modalidades[mod] : '');
  // Opciones de la pantalla de inicio: una por equipo y, en Matabi, una por modalidad (un toque, sin escribir)
  function opcionesInicio() {
    const r = [];
    for (const k of Object.keys(datos.tipos)) {
      if (k === 'matabi' && datos.modalidades) for (const m of Object.keys(datos.modalidades)) r.push([k, m]);
      else r.push([k, '']);
    }
    return r;
  }

  function inicio() {
    $('titulo').textContent = 'Grupos';
    const dia = $('dia'); if (!dia.value) dia.value = hoyLocal(); dia.max = hoyLocal();
    const f = dia.value, cs = cuadrillas();
    $('dia-nota').textContent = f === hoyLocal() ? 'Hoy. Toque el tipo de equipo.'
      : `Registrando un día anterior (${fdate(f)}). Si las personas confirman hoy, la boleta indicará la fecha real de la confirmación.`;
    const tipos = $('tipos'); tipos.innerHTML = '';
    for (const [k, mod] of opcionesInicio()) {
      const ya = cs.find(c => c.fecha === f && c.tipo === k && (c.modalidad || '') === mod);
      const a = el('a', { href: '#', className: 'tipo-hoy' + (ya ? ' hecho' : '') }, el('b', { textContent: nombreTipo(k, mod) }));
      if (ya) {
        const n = ya.miembros.length, ok = ya.miembros.filter(m => m.c).length;
        a.append(el('span', { className: 'pill ' + (ok === n ? 'p-ok' : 'p-w'), textContent: `${ok} de ${n} confirmados` }));
        a.onclick = e => { e.preventDefault(); confirmarVista(ya.uid); };
      } else {
        // Precarga: último grupo de la misma modalidad; si no hay, el último del mismo equipo
        const delTipo = cs.filter(c => c.tipo === k), mismos = delTipo.filter(c => (c.modalidad || '') === mod);
        const elegir = l => l.find(c => c.fecha <= f) || l[0];
        const base = elegir(mismos) || elegir(delTipo);
        a.append(el('span', { textContent: base ? `Igual que el ${fdate(base.fecha)} · ${base.miembros.length} personas` : 'Registrar por primera vez' }));
        a.onclick = e => { e.preventDefault(); formulario(k, f, base, mod); };
      }
      tipos.append(a);
    }
    const rec = $('recientes'); rec.innerHTML = '';
    const lista = cs.slice(0, 15);
    if (!lista.length) rec.append(el('p', { className: 'nota', textContent: 'Todavía no hay grupos registrados.' }));
    for (const c of lista) {
      const n = c.miembros.length, ok = c.miembros.filter(m => m.c).length, pend = c.pend || c.miembros.some(m => m.c === 'pend');
      const fila = el('a', { href: '#', className: 'reciente' }, el('span', { textContent: `${fdate(c.fecha)} · ${nombreTipo(c.tipo, c.modalidad)}` }),
        el('span', { className: 'pill ' + (pend ? 'p-w' : ok === n ? 'p-ok' : 'p-w'), textContent: pend ? 'Pendiente de enviar' : `${ok} de ${n}` }));
      fila.onclick = e => { e.preventDefault(); confirmarVista(c.uid); };
      rec.append(fila);
    }
    pintarAvisos(); ver('inicio');
  }

  // Formulario precargado con la última cuadrilla del mismo tipo
  let form = null;
  function opciones(sel, valor, vacio) {
    sel.innerHTML = '';
    if (vacio) sel.append(el('option', { value: '', textContent: vacio }));
    for (const p of datos.personas) sel.append(el('option', { value: p.id, textContent: p.nombre, selected: p.id === +valor }));
  }
  function fila(m = {}) {
    const b = el('input', { name: 'bomba', inputMode: 'numeric', maxLength: 6, value: m.bomba || '', ariaLabel: 'Número de bomba' });
    const s = el('select', { name: 'persona', ariaLabel: 'Nombre' }); opciones(s, m.persona_id, 'Elegir…');
    const q = el('button', { type: 'button', className: 'icon', ariaLabel: 'Quitar fila', textContent: '×' });
    const f = el('div', { className: 'fila' }, el('label', { className: 'sin-manual' }, 'Bomba N°', b), el('label', {}, 'Nombre', s), q);
    q.onclick = () => { if ($('filas').children.length > 1) f.remove(); else { b.value = ''; s.value = ''; } };
    return f;
  }
  function formulario(tipo, fecha, base, modalidad = '') {
    form = { tipo, fecha, modalidad };
    const activos = new Set(datos.personas.map(p => p.id));
    const ms = base ? base.miembros.filter(m => activos.has(m.persona_id)) : [];
    $('titulo').textContent = 'Registrar grupo';
    $('form-meta').textContent = `${nombreTipo(tipo, modalidad)} · ${fdate(fecha)}`;
    $('precarga').hidden = !base; $('precarga').textContent = base ? `Precargado con el grupo del ${fdate(base.fecha)}. Quite a quien no vino y guarde.` : '';
    opciones($('caporal'), ms.find(m => m.puesto === 'Caporal')?.persona_id ?? datos.usuario.persona_id, 'Elegir…');
    opciones($('mezclador'), ms.find(m => m.puesto === 'Mezclador')?.persona_id, 'Elegir…');
    const apl = ms.filter(m => m.puesto === 'Aplicador');
    $('filas').innerHTML = ''; (apl.length ? apl : [{}]).forEach(m => $('filas').append(fila(m)));
    $('v-form').classList.toggle('manual', tipo === 'manual');
    $('form-error').textContent = '';
    ver('form');
  }
  $('add').onclick = () => { const f = fila(); $('filas').append(f); f.querySelector(form.tipo === 'manual' ? 'select' : 'input').focus(); };
  $('cancelar').onclick = inicio;
  $('v-form').onsubmit = e => {
    e.preventDefault();
    const manual = form.tipo === 'manual', err = t => { $('form-error').textContent = t; };
    const aplicadores = [...$('filas').children].map(f => ({ bomba: f.querySelector('[name=bomba]').value.trim(), persona_id: f.querySelector('[name=persona]').value }))
      .filter(a => a.persona_id).map(a => ({ bomba: manual ? null : a.bomba, persona_id: +a.persona_id }));
    const caporal = +$('caporal').value, mezclador = manual ? null : +$('mezclador').value || null;
    if (!caporal) return err('Elija al caporal.');
    if (!aplicadores.length) return err('Agregue al menos un aplicador.');
    if (!manual && aplicadores.some(a => !a.bomba)) return err('Falta el número de bomba de algún aplicador.');
    const ids = [caporal, mezclador, ...aplicadores.map(a => a.persona_id)].filter(Boolean);
    if (new Set(ids).size !== ids.length) return err('Una persona aparece dos veces.');
    const bs = aplicadores.map(a => a.bomba).filter(Boolean);
    if (new Set(bs).size !== bs.length) return err('Hay un número de bomba repetido.');
    const op = encolar({ tipo: 'cuadrilla', uid: uid(), fecha: form.fecha, equipo: form.tipo, modalidad: form.modalidad || '', caporal, mezclador, aplicadores });
    sincronizar();
    confirmarVista(op.uid);
  };

  // Confirmación con PIN, pasando el teléfono de mano en mano
  let conf = null;
  const teclado = $('teclado');
  [1, 2, 3, 4, 5, 6, 7, 8, 9].forEach(n => teclado.append(el('button', { type: 'button', textContent: n, value: n })));
  teclado.append(el('button', { type: 'button', textContent: '⌫', value: 'borrar', ariaLabel: 'Borrar' }), el('button', { type: 'button', textContent: '0', value: '0' }),
    el('button', { type: 'button', textContent: 'Saltar', value: 'saltar', className: 'x' }));

  function confirmarVista(cuid) {
    conf = { uid: cuid, pin: '', saltados: new Set(), actual: null, ocupado: false };
    $('titulo').textContent = 'Confirmar participantes';
    siguiente(); ver('conf');
  }
  const cuadrilla = () => cuadrillas().find(c => c.uid === conf.uid);
  function siguiente(forzar) {
    const c = cuadrilla();
    if (!c) return inicio();
    conf.actual = forzar || c.miembros.find(m => !m.c && !conf.saltados.has(m.pos) && persona(m.persona_id).tp) || null;
    conf.pin = ''; puntos(); $('aviso').textContent = '';
    $('turno').hidden = !conf.actual; $('fin').hidden = !!conf.actual;
    $('subtitulo').textContent = `${nombreTipo(c.tipo, c.modalidad)} · ${fdate(c.fecha)}. Pase el teléfono a cada persona para que escriba su PIN.`;
    conf.extra = conf.actual ? pendientesDe(conf.actual.persona_id, c) : [];
    $('extra').hidden = !conf.extra.length;
    $('extra').textContent = conf.extra.length ? 'También confirma: ' + conf.extra.map(x => `${fdate(x.fecha)} (${x.rol})`).join(', ') : '';
    if (conf.actual) { $('rol').textContent = rolDe(conf.actual); $('quien').textContent = persona(conf.actual.persona_id).nombre; }
    const pend = c.miembros.filter(m => m.c === 'pend').length;
    $('fin-nota').textContent = (pend ? `${pend} confirmación(es) guardada(s) en el teléfono; se verificarán y enviarán al tener señal. ` : '') +
      'Las firmas confirmadas aparecen en todas las boletas de ese día con este equipo. Quien no confirmó queda en blanco para firmar a mano.';
    const n = c.miembros.length, ok = c.miembros.filter(m => m.c).length;
    $('barra').style.width = (n ? (ok / n) * 100 : 0) + '%';
    $('cuenta').textContent = `${ok} de ${n} confirmados`;
    const lista = $('lista'); lista.innerHTML = '';
    for (const m of c.miembros) {
      const p = persona(m.persona_id);
      const li = el('li', { textContent: `${rolDe(m)} · ${p.nombre}${m.c === 'pend' ? ' (en el teléfono)' : ''}${!p.tp && !m.c ? ' (sin PIN registrado)' : ''}` });
      li.className = m.c ? 'si' : conf.saltados.has(m.pos) ? 'salto' : '';
      if (!m.c && p.tp) { li.tabIndex = 0; li.onclick = () => { conf.saltados.delete(m.pos); siguiente(m); }; }
      lista.append(li);
    }
  }
  const puntos = () => $('puntos').querySelectorAll('i').forEach((p, i) => p.classList.toggle('lleno', i < conf.pin.length));
  async function enviarPin() {
    conf.ocupado = true;
    const c = cuadrilla(), m = conf.actual;
    const op = encolar({ tipo: 'confirmar', uid: c.uid, pos: m.pos, pin: conf.pin, en: ahora(), fecha: c.fecha, extra: conf.extra.map(({ uid, pos }) => ({ uid, pos })) });
    const res = await sincronizar();
    conf.ocupado = false;
    const r = res[op.id];
    if (r && !r.ok) {
      avisos.pop(); guardar(K.avisos, avisos); // se muestra aquí mismo
      conf.pin = ''; puntos(); $('aviso').textContent = r.msg; return;
    }
    siguiente();
  }
  function tecla(v) {
    if (!conf?.actual || conf.ocupado || $('v-conf').hidden || !$('lector').hidden) return;
    if (v === 'borrar') { conf.pin = conf.pin.slice(0, -1); puntos(); return; }
    if (v === 'saltar') { conf.saltados.add(conf.actual.pos); siguiente(); return; }
    if (conf.pin.length < 4) { conf.pin += v; puntos(); $('aviso').textContent = ''; if (conf.pin.length === 4) enviarPin(); }
  }
  teclado.onclick = e => { const b = e.target.closest('button'); if (b) tecla(b.value); };
  addEventListener('keydown', e => { if (/^\d$/.test(e.key)) tecla(e.key); else if (e.key === 'Backspace') tecla('borrar'); });
  // ---------- Lector de carnés QR ----------
  const huella = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
  let lector = null;
  async function abrirLector() {
    const msg = $('lector-msg');
    $('lector').hidden = false; msg.textContent = 'Apunte la cámara al código del carné'; $('lector-cuenta').textContent = '';
    if (!crypto.subtle || !navigator.mediaDevices?.getUserMedia) { msg.textContent = 'Este teléfono o navegador no permite usar la cámara aquí. Use el PIN.'; return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      const v = $('video'); v.srcObject = stream; await v.play();
      lector = { stream, cv: document.createElement('canvas'), ultimo: '', hasta: 0, n: 0, timer: null };
      lector.timer = setInterval(leerCuadro, 180);
    } catch { msg.textContent = 'No se pudo abrir la cámara. Revise el permiso de cámara del navegador, o use el PIN.'; }
  }
  function cerrarLector() {
    if (lector) { clearInterval(lector.timer); lector.stream.getTracks().forEach(t => t.stop()); lector = null; }
    $('lector').hidden = true; siguiente();
  }
  async function leerCuadro() {
    const v = $('video');
    if (!lector || lector.ocupado || v.readyState < 2) return;
    const w = 480, hgt = Math.round((v.videoHeight / v.videoWidth) * w) || 360, cv = lector.cv;
    cv.width = w; cv.height = hgt;
    const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(v, 0, 0, w, hgt);
    const r = jsQR(x.getImageData(0, 0, w, hgt).data, w, hgt, { inversionAttempts: 'dontInvert' });
    if (!r || !r.data) return;
    if (r.data === lector.ultimo && Date.now() < lector.hasta) return; // el mismo carné sigue frente a la cámara
    lector.ultimo = r.data; lector.hasta = Date.now() + 3000;
    lector.ocupado = true;
    try { await codigoLeido(r.data); } finally { if (lector) lector.ocupado = false; }
  }
  async function codigoLeido(texto) {
    const msg = $('lector-msg'), c = cuadrilla();
    if (!/^SIBA:[0-9a-f]{32}$/.test(texto)) { msg.textContent = 'Ese código no es un carné de SIBA.'; return; }
    const h = await huella(texto), p = datos.personas.find(p => p.qr === h);
    if (!p) { msg.textContent = 'Carné no reconocido. Puede ser un carné reemplazado.'; return; }
    const m = c.miembros.find(m => m.persona_id === p.id);
    if (!m) { msg.textContent = `${p.nombre} no está en este grupo.`; return; }
    const extra = pendientesDe(p.id, c);
    if (m.c && !extra.length) { msg.textContent = `${p.nombre} ya estaba confirmado.`; return; }
    const op = encolar({ tipo: 'confirmar', uid: c.uid, pos: m.pos, qr: texto, en: ahora(), fecha: c.fecha, extra: extra.map(({ uid, pos }) => ({ uid, pos })) });
    if (navigator.vibrate) navigator.vibrate(80);
    const res = await sincronizar(), r = res[op.id];
    if (r && !r.ok) { avisos.pop(); guardar(K.avisos, avisos); msg.textContent = r.msg; return; }
    lector.n++;
    msg.textContent = `✓ ${p.nombre}${extra.length ? ` · ${extra.length + 1} días` : ''}${r ? '' : ' (guardado en el teléfono)'}`;
    const n = c.miembros.length, ok = cuadrilla().miembros.filter(m => m.c).length;
    $('lector-cuenta').textContent = `${ok} de ${n} confirmados en este grupo`;
  }
  $('escanear').onclick = abrirLector;
  $('lector-fin').onclick = cerrarLector;

  $('volver').onclick = () => { $('subtitulo').textContent = 'Registre a la gente una vez por la mañana. Sus firmas aparecen en todas las aplicaciones de ese día.'; inicio(); };
  $('dia').onchange = inicio;
  $('salir').onclick = () => {
    if (miCola().length && !confirm('Hay registros sin enviar. Si sale, quedan guardados en este teléfono y se enviarán cuando vuelva a ingresar con el mismo usuario. ¿Salir?')) return;
    SIBA.salir(); datos = null; guardar(K.datos, null); $('caja-salir').hidden = true; login();
  };

  // Ingreso dentro de la misma app (la primera vez, o si venció la sesión)
  function login() {
    $('titulo').textContent = 'Ingresar'; $('l-error').textContent = ''; $('avisos').innerHTML = '';
    ver('login'); $('l-usuario').focus();
  }
  $('v-login').onsubmit = async e => {
    e.preventDefault();
    $('l-error').textContent = '';
    try {
      const u = await SIBA.ingresar($('l-usuario').value.trim(), $('l-clave').value);
      if (datos && datos.usuario.id !== u.id) datos = null; // otro usuario en este teléfono
      $('l-clave').value = ''; estadoRed = 'ok';
      await sincronizar();
      if (!datos) { $('l-error').textContent = 'No se pudieron cargar los datos. Revise la señal e intente de nuevo.'; return; }
      arrancado();
    } catch (err) { $('l-error').textContent = err.message; }
  };

  // ---------- Arranque ----------
  addEventListener('online', () => { estadoRed = 'ok'; sincronizar().then(refrescar); });
  addEventListener('offline', () => { estadoRed = 'sin'; pintarRed(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar().then(refrescar); });
  // Cada 2 minutos, si queda algo pendiente
  setInterval(() => { if (miCola().length && datos) sincronizar().then(refrescar); }, 120e3);
  function refrescar() { if (!$('v-inicio').hidden) inicio(); pintarAvisos(); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  function arrancado() {
    $('quien-soy').textContent = datos.usuario.nombre; $('caja-salir').hidden = false;
    if ($('v-conf').hidden && $('v-form').hidden) inicio();
  }
  (async () => {
    if (!SIBA.hayToken() && !datos) { estadoRed = 'sin'; pintarRed(); return login(); }
    if (datos) arrancado();
    await sincronizar();
    if (!datos) { pintarRed(); return estadoRed === 'sesion' ? login() : $('avisos').append(el('div', { className: 'msg err', textContent: 'Para usar el modo sin señal, abra esta página una vez con conexión.' })); }
    arrancado();
    if (miCola().length) await sincronizar();
  })();
})();
