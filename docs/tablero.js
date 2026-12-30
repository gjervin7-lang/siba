// Tablero de la oficina: administrador (todo) y visor (solo consulta). Los caporales van a la app de campo.
(() => {
  const { api, h, fdate, etiquetar, hoyLocal, uid } = SIBA;
  const $ = id => document.getElementById(id);
  const main = $('main');
  let usuario = null, flash = null;
  const PUESTOS = ['Aplicador', 'Mezclador', 'Caporal'];
  const rolDe = m => (m.puesto === 'Aplicador' ? (m.bomba ? 'Bomba ' + m.bomba : 'Aplicador') : m.puesto);

  // ---------- Página y mensajes ----------
  function pagina(titulo, sub, html) {
    $('titulo').textContent = titulo; $('subtitulo').textContent = sub || '';
    document.title = titulo + ' · SIBA';
    main.innerHTML = (flash ? `<div class="msg ${flash.tipo}" role="${flash.tipo === 'ok' ? 'status' : 'alert'}">${h(flash.msg)}</div>` : '') + html;
    flash = null; etiquetar(main); scrollTo({ top: 0 });
  }
  const aviso = (tipo, msg) => { flash = { tipo, msg }; };
  const ir = hash => { if (location.hash === hash) router(); else location.hash = hash; };
  const recargar = () => router();
  // Envía un formulario sin recargar: deshabilita el botón mientras espera y muestra el error si lo hay
  async function enviar(boton, fn) {
    const b = boton, t = b.textContent;
    b.disabled = true; b.textContent = 'Guardando…';
    try { await fn(); }
    catch (e) { if (e instanceof SIBA.ErrorSesion) return sesionVencida(e); aviso('err', e.message); recargar(); }
    finally { b.disabled = false; b.textContent = t; }
  }
  function sesionVencida(e) { SIBA.salir(); aviso('err', e.message); vLogin(); }
  const opciones = (lista, sel, vacio) => (vacio ? `<option value="">${h(vacio)}</option>` : '') +
    lista.map(p => `<option value="${p.id}"${String(p.id) === String(sel ?? '') ? ' selected' : ''}>${h(p.nombre)}</option>`).join('');
  const cargarScript = src => new Promise((ok, mal) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => mal(new Error('No se pudo cargar ' + src)); document.head.append(s);
  });

  // Filas pegadas desde Excel (columnas separadas por tabulador) o escritas a mano con «;»
  const filasPegadas = (texto, encabezados) => texto.split(/\r?\n/).map(l => l.split(/\t|;/).map(x => x.trim())).filter(c => c[0])
    .filter((c, i) => !(i === 0 && encabezados.includes(Bitacora.norm(c[0]))));
  const puestoDe = t => PUESTOS.find(x => Bitacora.norm(x) === Bitacora.norm(t)) || 'Aplicador';

  function nav() {
    const items = usuario.rol === 'admin'
      ? [['#/ordenes', 'Órdenes'], ['#/cuadrillas', 'Grupos'], ['#/importar', 'Cargar bitácora'], ['#/personal', 'Personal y firmas'], ['#/pantes', 'Pantes'], ['#/usuarios', 'Usuarios'], ['#/ajustes', 'Ajustes'], ['campo/', 'App de campo']]
      : [['#/ordenes', 'Órdenes'], ['#/cuadrillas', 'Grupos']];
    const actual = location.hash.split('?')[0];
    const base = { '#/orden': '#/ordenes', '#/cuadrilla': '#/cuadrillas', '#/persona': '#/personal', '#/firmas-lote': '#/personal' };
    const raiz = Object.keys(base).find(k => actual.startsWith(k + '/')) ? base[Object.keys(base).find(k => actual.startsWith(k + '/'))] : actual;
    $('nav').innerHTML = items.map(([href, t]) => `<a href="${href}"${raiz === href ? ' aria-current="page"' : ''}>${t}</a>`).join('');
    $('quien-soy').textContent = `${usuario.nombre} · ${{ admin: 'Administrador', visor: 'Visor' }[usuario.rol] || usuario.rol}`;
    $('caja-salir').hidden = false;
  }
  $('salir').onclick = () => { SIBA.salir(); location.hash = ''; vLogin(); };

  // ---------- Ingreso ----------
  function vLogin() {
    $('nav').innerHTML = ''; $('caja-salir').hidden = true;
    pagina('Ingresar', '', `<form class="card angosta" id="f-login">
      <label>Usuario<input id="usuario" autocomplete="username" required autofocus></label>
      <label>Contraseña<input id="clave" type="password" autocomplete="current-password" required></label>
      <button class="btn acc">Ingresar</button></form>`);
    $('f-login').onsubmit = async e => {
      e.preventDefault();
      const b = e.target.querySelector('button'); b.disabled = true;
      try {
        const u = await SIBA.ingresar($('usuario').value.trim(), $('clave').value);
        if (u.rol === 'caporal') { location.href = 'campo/'; return; }
        ir(location.hash && location.hash !== '#/' ? location.hash : '#/ordenes');
      } catch (err) { aviso('err', err.message); vLogin(); }
    };
  }

  // ---------- Órdenes ----------
  async function vOrdenes(_, q) {
    const r = await api('ordenes.listar', { desde: q.get('desde'), hasta: q.get('hasta'), q: q.get('q') });
    pagina('Órdenes de aplicación', 'Salen de la bitácora cargada. Cada una se imprime junto con su boleta de aplicadores.', `
    <div class="kpis"><div class="kpi"><b>${r.total}</b><span>órdenes en el sistema</span></div>
     <div class="kpi"><b>${r.ordenes.length}</b><span>en el periodo elegido</span></div>
     <div class="kpi"><b class="${r.sin_cuadrilla ? 'warn' : ''}">${r.sin_cuadrilla}</b><span>sin grupo vinculado</span></div></div>
    <form class="filtro card" id="f-filtro">
     <label>Desde<input type="date" id="f-desde" value="${h(r.desde)}"></label>
     <label>Hasta<input type="date" id="f-hasta" value="${h(r.hasta)}"></label>
     <label class="crece">Buscar<input id="f-q" value="${h(q.get('q') || '')}" placeholder="N°, pante, insumo o responsable"></label>
     <button class="btn sec">Filtrar</button></form>
    <section class="card">
     <div class="row izq"><b>Imprimir selección:</b>
      <select id="doc" aria-label="Documento"><option value="ambos">Orden + boleta de aplicadores</option><option value="orden">Solo orden de aplicación</option><option value="aplicadores">Solo boleta de aplicadores</option></select>
      <button type="button" class="btn acc" id="imprimir">Imprimir</button><label class="chk"><input type="checkbox" id="todos"> Seleccionar todas</label></div>
     <div class="tbl"><table class="stack"><thead><tr><th></th><th>N°</th><th>Fecha</th><th>Pante</th><th>Trabajo / equipo</th><th>Productos</th><th>Grupo</th><th></th></tr></thead><tbody>
     ${r.ordenes.map(o => `<tr><td><input type="checkbox" class="sel" value="${o.numero}" aria-label="Seleccionar orden ${o.numero}"></td><td><b>${o.numero}</b></td><td>${fdate(o.fecha)}</td><td>${h(o.pante)}</td>
      <td>${h(o.trabajo)}<div class="ia">${h(o.equipo)}</div></td><td>${o.np}</td>
      <td>${o.cuadrilla_uid ? `<span class="pill ${o.f === o.n ? 'p-ok' : 'p-w'}">${o.f} de ${o.n} firmas</span>` : '<span class="pill p-a">Sin grupo</span>'}</td>
      <td><a href="#/orden/${o.numero}">Ver</a></td></tr>`).join('') || '<tr><td colspan="8">No hay órdenes en este periodo. Cargue la bitácora en «Cargar bitácora».</td></tr>'}
     </tbody></table></div></section>`);
    $('f-filtro').onsubmit = e => { e.preventDefault(); ir(`#/ordenes?desde=${$('f-desde').value}&hasta=${$('f-hasta').value}&q=${encodeURIComponent($('f-q').value)}`); };
    $('todos').onchange = e => main.querySelectorAll('.sel').forEach(c => { c.checked = e.target.checked; });
    $('imprimir').onclick = () => {
      const ns = [...main.querySelectorAll('.sel:checked')].map(c => c.value);
      if (!ns.length) return alert('Seleccione al menos una orden.');
      open(`imprimir.html?n=${ns.join(',')}&doc=${$('doc').value}`, '_blank');
    };
  }

  // Modalidades de las mochilas Matabi (igual que en el servidor)
  const MODALIDADES = { fumigacion: 'Fumigación', inyectada: 'Inyectada', tronqueada: 'Tronqueada' };
  const nombreTipo = (tipos, tipo, mod) => (tipos[tipo] || '') + (tipo === 'matabi' && MODALIDADES[mod] ? ' · ' + MODALIDADES[mod] : '');

  async function vOrden([, numero]) {
    const { orden: o, cuadrillas, tipos } = await api('ordenes.detalle', { numero });
    const pc = Math.max(0, ...o.items.map(i => i.dias_cosecha || 0)), re = Math.max(0, ...o.items.map(i => i.reingreso || 0));
    const bombas = o.miembros.filter(m => m.puesto === 'Aplicador' && m.bomba).map(m => m.bomba).join(',') || o.bombas_texto;
    const admin = usuario.rol === 'admin';
    pagina(`Orden N° ${o.numero}`, '', `
    <section class="card"><p class="meta">${fdate(o.fecha)} · Pante ${h(o.pante)}${o.area != null ? ' (' + o.area + ' mz)' : ''} · ${h(o.trabajo)} · ${h(o.equipo)} · Responsable: ${h(o.responsable)}</p>
     <p class="meta">Fin de aplicación: ${h(o.fin_hora || '—')} · Clima: ${h(o.clima || '—')} · Bombas: ${h(bombas || '—')} · Reingreso: ${re} h · Días a cosecha: ${pc}</p>
     <div class="tbl"><table class="stack"><thead><tr><th>Producto</th><th>Tipo</th><th>Dosis</th><th>Toneles</th><th>Total</th><th>Cosecha</th><th>Reingreso</th></tr></thead><tbody>
     ${o.items.map(i => `<tr><td><b>${h(i.insumo)}</b><div class="ia">${h(i.ia)}</div></td><td>${h(i.tipo_insumo)}</td><td>${i.dosis ?? ''} ${h(i.ud_dosis)}</td><td>${i.toneles ?? ''}</td><td>${i.total ?? ''} ${h(i.ud_total)}</td><td>${i.dias_cosecha ?? 0} d</td><td>${i.reingreso ?? 0} h</td></tr>`).join('')}
     </tbody></table></div></section>
    <section class="card"><h2>Grupo</h2>
     ${o.modalidad ? `<p class="meta">Modalidad de la orden (según «Trabajo»): <b>${h(MODALIDADES[o.modalidad])}</b></p>` : ''}
     ${o.cuadrilla_uid && o.modalidad && o.grupo_modalidad && o.grupo_modalidad !== o.modalidad ? `<div class="msg err">El grupo vinculado es de modalidad ${h(MODALIDADES[o.grupo_modalidad])}, pero la orden es ${h(MODALIDADES[o.modalidad])}. Revise el vínculo.</div>` : ''}
     ${o.cuadrilla_uid ? `<p>${o.miembros.map(m => `${h(rolDe(m))}: ${h(m.nombre)} ${m.confirmado_en ? '✓' : ''}`).join(' · ')}</p><p><a href="#/cuadrilla/${o.cuadrilla_uid}">Abrir grupo</a></p>`
       : '<p class="nota">No hay grupo vinculado. Se vincula solo con el grupo del mismo día y tipo de equipo (en Matabi, también de la misma modalidad), o elija uno abajo.</p>'}
     ${admin ? `<form class="filtro" id="f-vinc"><label class="crece">Vincular con
      <select id="cuadrilla"><option value="">Ninguno (volver a automático)</option>
      ${cuadrillas.map(c => `<option value="${h(c.uid)}"${c.uid === o.cuadrilla_uid ? ' selected' : ''}>${fdate(c.fecha)} · ${h(nombreTipo(tipos, c.tipo, c.modalidad))} · ${c.n} personas</option>`).join('')}</select></label>
      <button class="btn sec">Guardar vínculo</button></form>` : ''}
    </section>
    <div class="row izq"><a class="btn acc" target="_blank" href="imprimir.html?n=${o.numero}&doc=ambos">Imprimir orden y boleta</a>
     <a class="btn sec" target="_blank" href="imprimir.html?n=${o.numero}&doc=orden">Solo orden</a><a class="btn sec" target="_blank" href="imprimir.html?n=${o.numero}&doc=aplicadores">Solo aplicadores</a></div>`);
    if (admin) $('f-vinc').onsubmit = e => {
      e.preventDefault();
      enviar(e.submitter || e.target.querySelector('button'), async () => { await api('ordenes.vincular', { numero: o.numero, uid: $('cuadrilla').value || null }); aviso('ok', 'Vínculo actualizado.'); recargar(); });
    };
  }

  // ---------- Cuadrillas ----------
  async function vCuadrillas(_, q) {
    const r = await api('cuadrillas.listar', { desde: q.get('desde') });
    pagina('Grupos', 'Lo que registran los caporales cada mañana, con sus confirmaciones.', `
    <div class="row izq">${usuario.rol === 'admin' ? '<a class="btn acc" href="#/cuadrilla-editar/nueva">Registrar grupo</a>' : ''}
     <form class="filtro" id="f-desde"><label>Desde<input type="date" id="desde" value="${h(r.desde)}"></label><button class="btn sec">Filtrar</button></form></div>
    <section class="card"><div class="tbl"><table class="stack"><thead><tr><th>Fecha</th><th>Tipo</th><th>Registró</th><th>Confirmadas</th><th>Órdenes vinculadas</th><th></th></tr></thead><tbody>
    ${r.cuadrillas.map(c => `<tr><td>${fdate(c.fecha)}</td><td>${h(nombreTipo(r.tipos, c.tipo, c.modalidad))}</td><td>${h(c.creador)}</td><td><span class="pill ${c.f === c.n ? 'p-ok' : 'p-w'}">${c.f} de ${c.n}</span></td>
     <td>${c.ordenes.length ? h(c.ordenes.join(', ')) : '<span class="pill p-w">Sin orden</span>'}</td><td><a href="#/cuadrilla/${h(c.uid)}">Abrir</a></td></tr>`).join('') || '<tr><td colspan="6">No hay grupos en este periodo.</td></tr>'}
    </tbody></table></div></section>`);
    $('f-desde').onsubmit = e => { e.preventDefault(); ir('#/cuadrillas?desde=' + $('desde').value); };
  }

  async function vCuadrilla([, cuid]) {
    const { cuadrilla: c } = await api('cuadrillas.detalle', { uid: cuid });
    const admin = usuario.rol === 'admin';
    const ids = c.miembros.filter(m => m.confirmado_en && m.firma_id).map(m => m.firma_id);
    const firmas = ids.length ? (await api('firmas.ver', { ids })).firmas : {};
    pagina(`Grupo del ${fdate(c.fecha)}`, 'Confirmación de participantes', `
    <section class="card">
     <p class="meta">${h(nombreTipo(c.tipos, c.tipo, c.modalidad))} · registró ${h(c.creador)} · ${h(c.creado_en)}${c.nota ? ' · ' + h(c.nota) : ''}</p>
     <p class="meta">Órdenes vinculadas: ${c.ordenes.length ? c.ordenes.map(n => `<a href="#/orden/${n}">N° ${n}</a>`).join(', ') : 'ninguna todavía. Se vinculará sola al cargar la bitácora de ese día.'}</p>
     <div class="miembros">${c.miembros.map(m => `<div class="miembro">
       <div><b>${h(rolDe(m))}</b><div>${h(m.nombre)}</div></div>
       ${m.confirmado_en ? `<div class="conf">${firmas[m.firma_id] ? `<img src="${firmas[m.firma_id]}" alt="Firma de ${h(m.nombre)}">` : ''}<span class="pill p-ok">Confirmó ${h(fdate(m.confirmado_en))} ${h(m.confirmado_en.slice(11, 16))} · ${h(m.metodo || '')}</span></div>`
         : !m.tiene_pin ? '<span class="pill p-w">Sin PIN registrado</span>'
         : admin ? `<form class="pin" data-pos="${m.pos}"><input id="pin-${m.pos}" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="PIN" aria-label="PIN de ${h(m.nombre)}" required autocomplete="off"><button class="btn">Confirmar</button></form>`
         : '<span class="pill p-w">Pendiente</span>'}
       ${!m.tiene_firma && m.tiene_pin ? '<small class="nota">Sin firma registrada: se imprimirá el espacio vacío.</small>' : ''}</div>`).join('')}</div>
     <p class="nota">Cada persona confirma con su PIN o su carné QR que participa en la aplicación. Solo entonces su firma registrada aparece en la boleta. Si alguien no confirma, su espacio se imprime vacío para firmar a mano.</p>
    </section>
    ${admin ? `<div class="row izq"><a class="btn sec" href="#/cuadrilla-editar/${h(c.uid)}">Modificar grupo</a><button type="button" class="btn sec peligro" id="eliminar">Eliminar</button></div>` : ''}`);
    if (!admin) return;
    main.querySelectorAll('form.pin').forEach(f => { f.onsubmit = e => {
      e.preventDefault();
      enviar(f.querySelector('button'), async () => {
        const r = await api('campo.sincronizar', { ops: [{ id: uid(), tipo: 'confirmar', uid: c.uid, pos: +f.dataset.pos, pin: f.querySelector('input').value }] });
        const x = r.resultados[0]; aviso(x.ok ? 'ok' : 'err', x.msg); recargar();
      });
    }; });
    $('eliminar').onclick = e => {
      if (!confirm('¿Eliminar este grupo? Sus confirmaciones se pierden y las órdenes quedan sin vincular.')) return;
      enviar(e.target, async () => { await api('cuadrillas.eliminar', { uid: c.uid }); aviso('ok', 'Grupo eliminado.'); ir('#/cuadrillas'); });
    };
  }

  // Registro o cambio de cuadrilla desde la oficina (emergencias)
  async function vCuadrillaEditar([, cuid]) {
    const nueva = cuid === 'nueva';
    const [det, per] = await Promise.all([nueva ? null : api('cuadrillas.detalle', { uid: cuid }), api('personal.listar')]);
    const c = nueva ? { fecha: hoyLocal(), tipo: '', modalidad: '', miembros: [], nota: '' } : det.cuadrilla;
    const ps = per.personas.filter(p => p.activo), tipos = { motor: 'Bombas de motor / Maruyama', matabi: 'Mochilas Matabi', manual: 'Fertilización manual' };
    const cap = c.miembros.find(m => m.puesto === 'Caporal'), mez = c.miembros.find(m => m.puesto === 'Mezclador');
    const apl = c.miembros.filter(m => m.puesto === 'Aplicador');
    const fila = m => `<div class="fila"><label class="sin-manual">Bomba N°<input name="bomba" inputmode="numeric" maxlength="6" value="${h(m.bomba || '')}"></label>
      <label>Nombre<select name="persona">${opciones(ps, m.persona_id, 'Elegir…')}</select></label>
      <button type="button" class="icon quitar" aria-label="Quitar fila">×</button></div>`;
    pagina(nueva ? 'Registrar grupo' : 'Modificar grupo', 'Puestos, bombas y personas que aplican ese día.', `
    <form class="card${c.tipo === 'manual' ? ' manual' : ''}${c.tipo === 'matabi' ? ' matabi' : ''}" id="fc" novalidate>
     <div class="fields"><label>Fecha de aplicación<input type="date" id="fecha" value="${h(c.fecha)}" max="${hoyLocal()}" required></label></div>
     <fieldset class="tipos"><legend>Tipo de equipo</legend>
      ${Object.entries(tipos).map(([k, t]) => `<label class="tipo"><input type="radio" name="tipo" value="${k}" ${c.tipo === k ? 'checked' : ''} required><span>${h(t)}</span></label>`).join('')}</fieldset>
     <fieldset class="tipos solo-matabi"><legend>Modalidad (mochilas Matabi)</legend>
      ${Object.entries(MODALIDADES).map(([k, t]) => `<label class="tipo"><input type="radio" name="modalidad" value="${k}" ${c.modalidad === k ? 'checked' : ''}><span>${h(t)}</span></label>`).join('')}</fieldset>
     <div class="fields"><label>Caporal<select id="caporal">${opciones(ps, cap && cap.persona_id, 'Elegir…')}</select></label>
      <label class="sin-manual">Mezclador<select id="mezclador">${opciones(ps, mez && mez.persona_id, 'Elegir…')}</select></label></div>
     <h3>Aplicadores</h3><p class="nota sin-manual">Escriba el número de bomba que usará cada persona.</p>
     <div id="filas">${(apl.length ? apl : [{}]).map(fila).join('')}</div>
     <div class="row"><button type="button" class="btn sec" id="add">Agregar aplicador</button></div>
     <label>Nota (opcional)<input id="nota" value="${h(c.nota || '')}" maxlength="200"></label>
     <div class="row"><button class="btn acc">${nueva ? 'Guardar grupo' : 'Guardar cambios'}</button></div>
     ${nueva ? '' : '<p class="nota">Si cambia la persona o la bomba de una fila, esa persona tendrá que confirmar de nuevo.</p>'}</form>`);
    const fc = $('fc'), filas = $('filas');
    const quitar = () => filas.querySelectorAll('.quitar').forEach(b => { b.onclick = () => { if (filas.children.length > 1) b.closest('.fila').remove(); }; });
    quitar();
    $('add').onclick = () => { filas.insertAdjacentHTML('beforeend', fila({})); quitar(); };
    fc.querySelectorAll('[name=tipo]').forEach(r => { r.onchange = () => { if (!r.checked) return; fc.classList.toggle('manual', r.value === 'manual'); fc.classList.toggle('matabi', r.value === 'matabi'); }; });
    fc.onsubmit = e => {
      e.preventDefault();
      const tipo = (fc.querySelector('[name=tipo]:checked') || {}).value;
      const modalidad = tipo === 'matabi' ? (fc.querySelector('[name=modalidad]:checked') || {}).value || '' : '';
      const datos = { uid: nueva ? uid() : c.uid, fecha: $('fecha').value, tipo, modalidad, caporal: $('caporal').value, mezclador: tipo === 'manual' ? null : $('mezclador').value,
        nota: $('nota').value, aplicadores: [...filas.children].map(f => ({ bomba: f.querySelector('[name=bomba]').value, persona_id: f.querySelector('[name=persona]').value })) };
      enviar(fc.querySelector('.btn.acc'), async () => { const r = await api('cuadrillas.guardar', datos); aviso('ok', 'Grupo guardado.'); ir('#/cuadrilla/' + r.uid); });
    };
  }

  // ---------- Cargar bitácora ----------
  function vImportar() {
    pagina('Cargar bitácora', 'De aquí salen la orden de aplicación y la boleta de aplicadores.', `
    <section class="card"><h2>Bitácora de aplicaciones</h2>
     <p>Elija el archivo de Excel de la bitácora (.xlsx o .xlsm). Se lee en esta computadora; al servidor solo se envían los datos.
     El sistema busca la hoja <b>BD_Bitacora</b> o cualquier hoja con los encabezados «No. Boleta», «Fecha», «Pante», «Insumo»…
     Si no hay «No. Boleta», cada aplicación (misma fecha, pante y equipo) recibe su número sola. Cada orden se vincula con la cuadrilla del mismo día y tipo de equipo.</p>
     <label>Archivo<input type="file" id="archivo" accept=".xlsx,.xlsm"></label>
     <label class="chk"><input type="checkbox" id="reemplazar"> Actualizar las boletas que ya existen (si no, solo se agregan las nuevas)</label>
     <div class="row izq"><button type="button" class="btn acc" id="cargar">Cargar</button></div><div id="res"></div></section>
    <section class="card"><h2>Catálogos de SIBA v4 (opcional)</h2>
     <p class="nota">Atajo para empezar: toma los pantes (con su área) y los nombres del personal del Excel anterior. No carga boletas. Se puede repetir sin duplicar.
     Si prefiere datos nuevos, no lo use: agregue el personal en <a href="#/personal">Personal y firmas</a> y los pantes en <a href="#/pantes">Pantes</a>.</p>
     <label>Archivo SIBA v4<input type="file" id="archivo-cat" accept=".xlsx,.xlsm"></label>
     <div class="row izq"><button type="button" class="btn sec" id="cargar-cat">Cargar catálogos</button></div><div id="res-cat"></div></section>`);
    const leerArchivo = async id => {
      const f = $(id).files[0];
      if (!f) throw new Error('Elija un archivo.');
      await cargarScript('vendor/exceljs.min.js');
      return f.arrayBuffer();
    };
    $('cargar').onclick = async e => {
      const b = e.target, res = $('res'); b.disabled = true; res.innerHTML = '<p class="nota">Leyendo el archivo…</p>';
      try {
        const { hoja, ordenes } = await Bitacora.leerBitacora(await leerArchivo('archivo'));
        const t = { nuevas: 0, actualizadas: 0, omitidas: 0, vinculadas: 0, avisos: [] };
        for (let i = 0; i < ordenes.length; i += 250) {
          res.innerHTML = `<p class="nota">Enviando ${Math.min(i + 250, ordenes.length)} de ${ordenes.length} órdenes…</p>`;
          const r = await api('ordenes.importar', { ordenes: ordenes.slice(i, i + 250), reemplazar: $('reemplazar').checked });
          for (const k of ['nuevas', 'actualizadas', 'omitidas', 'vinculadas']) t[k] += r[k];
          t.avisos.push(...r.avisos);
        }
        res.innerHTML = `<div class="kpis"><div class="kpi"><b>${t.nuevas}</b><span>órdenes nuevas</span></div><div class="kpi"><b>${t.actualizadas}</b><span>actualizadas</span></div>
         <div class="kpi"><b>${t.omitidas}</b><span>ya existían (sin cambios)</span></div><div class="kpi"><b>${t.vinculadas}</b><span>vinculadas a un grupo</span></div></div>
         <p class="meta">Hoja leída: ${h(hoja)}</p>
         ${t.avisos.length ? `<details><summary>${t.avisos.length} aviso(s)</summary><ul>${t.avisos.slice(0, 200).map(a => `<li>${h(a)}</li>`).join('')}</ul></details>` : ''}
         <div class="row izq"><a class="btn acc" href="#/ordenes">Ver órdenes</a></div>`;
      } catch (err) {
        if (err instanceof SIBA.ErrorSesion) return sesionVencida(err);
        res.innerHTML = `<div class="msg err">No se pudo cargar: ${h(err.message)}</div>`;
      } finally { b.disabled = false; }
    };
    $('cargar-cat').onclick = async e => {
      const b = e.target, res = $('res-cat'); b.disabled = true; res.innerHTML = '<p class="nota">Leyendo el archivo…</p>';
      try {
        const cat = await Bitacora.leerCatalogos(await leerArchivo('archivo-cat'));
        const r = await api('catalogos.importar', cat);
        res.innerHTML = `<div class="msg ok">Listo: ${r.pantes} pantes y ${r.personas} personas nuevas. Ahora asigne PIN y suba las firmas en «Personal y firmas».</div>`;
      } catch (err) {
        if (err instanceof SIBA.ErrorSesion) return sesionVencida(err);
        res.innerHTML = `<div class="msg err">No se pudo cargar: ${h(err.message)}</div>`;
      } finally { b.disabled = false; }
    };
  }

  // ---------- Personal y firmas ----------
  async function vPersonal() {
    const r = await api('personal.listar');
    pagina('Personal y firmas', 'Personas que pueden aparecer en un grupo, su PIN, su carné y sus firmas registradas.', `
    <div class="row izq"><a class="btn sec" href="#/firmas-lote">Subir varias firmas a la vez</a><a class="btn sec" href="carnes.html" target="_blank">Imprimir carnés QR</a></div>
    <form class="card filtro" id="f-nueva"><label class="crece">Nombre completo<input id="p-nombre" required maxlength="80"></label>
     <label>Puesto habitual<select id="p-puesto">${PUESTOS.map(x => `<option>${x}</option>`).join('')}</select></label>
     <button class="btn acc">Agregar persona</button></form>
    <details class="card"><summary><b>Agregar varias personas a la vez</b></summary>
     <p class="nota">Una persona por renglón: nombre completo y, si quiere, el puesto (Aplicador, Mezclador o Caporal) separado por «;».
     También puede copiar dos columnas de Excel (nombre y puesto) y pegarlas aquí. Si no pone puesto, queda como Aplicador. Los nombres repetidos se ignoran.</p>
     <label>Personas<textarea id="p-varias" rows="7" placeholder="Juan Pérez; Caporal&#10;María López; Mezclador&#10;Pedro Gómez"></textarea></label>
     <div class="row izq"><button type="button" class="btn sec" id="p-varias-btn">Agregar todas</button></div></details>
    <section class="card"><div class="tbl"><table class="stack"><thead><tr><th>Nombre</th><th>Puesto</th><th>PIN</th><th>Firmas</th><th>Estado</th><th></th></tr></thead><tbody>
    ${r.personas.map(p => `<tr><td><b>${h(p.nombre)}</b></td><td>${h(p.puesto)}</td><td>${p.tiene_pin ? '<span class="pill p-ok">Registrado</span>' : '<span class="pill p-w">Falta</span>'}</td>
     <td>${p.firmas ? `<span class="pill p-ok">${p.firmas}</span>` : '<span class="pill p-w">Ninguna</span>'}</td><td>${p.activo ? 'Activo' : 'Inactivo'}</td><td><a href="#/persona/${p.id}">Editar</a></td></tr>`).join('') || '<tr><td colspan="6">Todavía no hay personal. Agréguelo aquí o cargue los catálogos de SIBA v4 en «Cargar bitácora».</td></tr>'}
    </tbody></table></div></section>`);
    $('f-nueva').onsubmit = e => {
      e.preventDefault();
      enviar(e.target.querySelector('button'), async () => { const x = await api('personal.guardar', { nombre: $('p-nombre').value, puesto: $('p-puesto').value }); aviso('ok', 'Persona agregada. Asigne su PIN.'); ir('#/persona/' + x.id); });
    };
    $('p-varias-btn').onclick = e => {
      const personas = filasPegadas($('p-varias').value, ['nombre', 'nombre completo']).map(c => ({ nombre: c[0], puesto: puestoDe(c[1]) }));
      if (!personas.length) return alert('Escriba al menos un nombre.');
      enviar(e.target, async () => { const r = await api('catalogos.importar', { personas }); aviso('ok', `${r.personas} persona(s) agregada(s). Asigne a cada una su PIN.`); recargar(); });
    };
  }

  async function vPersona([, id]) {
    const r = await api('personal.listar'), p = r.personas.find(x => String(x.id) === id);
    if (!p) throw new Error('Persona no encontrada.');
    const fs = r.firmas.filter(f => f.persona_id === p.id);
    const imgs = fs.length ? (await api('firmas.ver', { ids: fs.map(f => f.id) })).firmas : {};
    pagina(p.nombre, '', `
    <form class="card" id="f-persona"><div class="fields">
     <label>Nombre completo<input id="e-nombre" value="${h(p.nombre)}" required maxlength="80"></label>
     <label>Puesto habitual<select id="e-puesto">${PUESTOS.map(x => `<option${x === p.puesto ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
     <label>Nuevo PIN (4 dígitos)<input id="e-pin" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" placeholder="${p.tiene_pin ? 'Dejar vacío para no cambiar' : 'Sin PIN'}"></label>
     <label>Estado<select id="e-activo"><option value="1"${p.activo ? ' selected' : ''}>Activo</option><option value="0"${p.activo ? '' : ' selected'}>Inactivo</option></select></label>
    </div><p class="nota">La persona debe elegir su PIN en privado. Con él confirma cada mañana que participa en la aplicación.</p>
    <div class="row izq"><button class="btn acc">Guardar</button></div></form>
    <section class="card"><h2>Carné QR</h2>
     <p class="nota">El caporal escanea este carné con la cámara del teléfono para confirmar a la persona. Si se pierde, genere uno nuevo: el anterior deja de funcionar.</p>
     <div class="row izq"><a class="btn sec" target="_blank" href="carnes.html?ids=${p.id}">Imprimir carné</a><button type="button" class="btn sec peligro" id="qr-nuevo">Carné perdido: generar uno nuevo</button></div></section>
    <section class="card"><h2>Firmas registradas</h2>
     <div class="firmas">${fs.map(f => `<div class="firma-c">${imgs[f.id] ? `<img src="${imgs[f.id]}" alt="Firma">` : '<p class="nota">(no se pudo cargar la imagen)</p>'}
      <div class="row izq">${f.principal ? '<span class="pill p-ok">Se usa en las boletas</span>' : `<button type="button" class="btn sec" data-principal="${f.id}">Usar esta</button>`}
      <button type="button" class="btn sec peligro" data-eliminar="${f.id}">Eliminar</button></div></div>`).join('') || '<p class="nota">Sin firmas todavía.</p>'}</div>
     <h3>Agregar firma</h3>
     <p class="nota">Suba la foto o el escaneo de la firma. El sistema quita el fondo y recorta el espacio sobrante; revise la vista previa antes de guardar.</p>
     <input type="file" id="archivo-firma" accept="image/*" aria-label="Imagen de la firma">
     <div id="previa" class="previa" hidden><canvas id="cv-previa"></canvas>
      <label>Sensibilidad<input type="range" id="umbral" min="80" max="220" value="170"></label>
      <div class="row izq"><button type="button" class="btn acc" id="guardar-firma">Guardar firma</button></div></div></section>`);
    $('f-persona').onsubmit = e => {
      e.preventDefault();
      enviar(e.target.querySelector('button'), async () => {
        await api('personal.guardar', { id: p.id, nombre: $('e-nombre').value, puesto: $('e-puesto').value, pin: $('e-pin').value, activo: +$('e-activo').value });
        aviso('ok', 'Datos guardados.'); recargar();
      });
    };
    $('qr-nuevo').onclick = e => {
      if (!confirm('¿Reemplazar el carné? El actual dejará de funcionar.')) return;
      enviar(e.target, async () => { await api('personal.qrNuevo', { id: p.id }); aviso('ok', 'Se generó un carné nuevo. El carné anterior ya no sirve: imprima el nuevo.'); recargar(); });
    };
    main.querySelectorAll('[data-principal]').forEach(b => { b.onclick = () => enviar(b, async () => { await api('firmas.principal', { id: +b.dataset.principal }); aviso('ok', 'Firma elegida.'); recargar(); }); });
    main.querySelectorAll('[data-eliminar]').forEach(b => { b.onclick = () => {
      if (!confirm('¿Eliminar esta firma?')) return;
      enviar(b, async () => { await api('firmas.eliminar', { id: +b.dataset.eliminar }); aviso('ok', 'Firma eliminada.'); recargar(); });
    }; });
    let img = null, out = null;
    const cv = $('cv-previa'), um = $('umbral');
    const pintar = () => {
      try { out = Firma.limpiar(img, +um.value); cv.width = out.width; cv.height = out.height; cv.getContext('2d').drawImage(out, 0, 0); }
      catch (err) { out = null; alert(err.message); }
    };
    $('archivo-firma').onchange = async e => { if (!e.target.files[0]) return; img = await Firma.leer(e.target.files[0]); $('previa').hidden = false; pintar(); };
    um.oninput = () => img && pintar();
    $('guardar-firma').onclick = e => {
      if (!out) return;
      enviar(e.target, async () => { await api('firmas.subir', { persona_id: p.id, png: out.toDataURL('image/png') }); aviso('ok', 'Firma guardada.'); recargar(); });
    };
  }

  function vFirmasLote() {
    pagina('Subir firmas en lote', '', `<section class="card">
     <p>Seleccione todas las imágenes de una vez. Cada archivo debe llamarse con el <b>nombre completo</b> de la persona, tal como aparece en «Personal», seguido de un número: por ejemplo <code>Juan Pérez 1.jpg</code> y <code>Juan Pérez 2.jpg</code>.</p>
     <label>Imágenes<input type="file" id="lote" accept="image/*" multiple></label>
     <div id="res" class="lote"></div><div class="row izq"><a class="btn sec" href="#/personal">Volver a Personal</a></div></section>`);
    $('lote').onchange = async e => {
      const res = $('res'); res.innerHTML = '';
      for (const f of e.target.files) {
        const fila = SIBA.el('div', { className: 'lote-f' }, SIBA.el('b', { textContent: f.name })), est = SIBA.el('span');
        fila.append(est); res.append(fila);
        try {
          const o = Firma.limpiar(await Firma.leer(f)), png = o.toDataURL('image/png');
          fila.prepend(SIBA.el('img', { src: png, alt: '' }));
          est.textContent = 'Enviando…';
          const r = await api('firmas.subir', { archivo: f.name, png });
          est.textContent = 'Guardada para ' + r.persona; est.className = 'pill p-ok';
        } catch (err) {
          if (err instanceof SIBA.ErrorSesion) return sesionVencida(err);
          est.textContent = err.message; est.className = 'pill p-a';
        }
      }
    };
  }

  // ---------- Pantes ----------
  async function vPantes() {
    const { pantes } = await api('pantes.listar');
    pagina('Pantes', 'Código y área de cada pante. El área aparece en la orden de aplicación (Pante / Extensión).', `
    <form class="card filtro" id="f-pante"><label>Código<input id="pa-codigo" required maxlength="20" placeholder="33B"></label>
     <label>Área (manzanas)<input id="pa-area" inputmode="decimal" placeholder="1.57"></label>
     <label class="crece">Empresa (opcional)<input id="pa-empresa" maxlength="80"></label>
     <button class="btn acc">Agregar pante</button></form>
    <details class="card"><summary><b>Agregar varios pantes a la vez</b></summary>
     <p class="nota">Un pante por renglón: código y área separados por «;». También puede copiar dos o tres columnas de Excel (código, área y empresa) y pegarlas aquí.
     Si el pante ya existe, se actualiza su área.</p>
     <label>Pantes<textarea id="pa-varios" rows="7" placeholder="1; 2.5&#10;2; 1.75&#10;33B; 0.8"></textarea></label>
     <div class="row izq"><button type="button" class="btn sec" id="pa-varios-btn">Agregar todos</button></div></details>
    <section class="card"><div class="tbl"><table class="stack"><thead><tr><th>Código</th><th>Área (mz)</th><th>Empresa</th><th>Órdenes</th><th></th></tr></thead><tbody>
    ${pantes.map(x => `<tr><td><b>${h(x.codigo)}</b></td><td>${x.area ?? ''}</td><td>${h(x.empresa)}</td><td>${x.ordenes}</td>
     <td><button type="button" class="btn sec" data-editar="${h(x.codigo)}">Editar</button> <button type="button" class="btn sec peligro" data-borrar="${h(x.codigo)}">Eliminar</button></td></tr>`).join('')
     || '<tr><td colspan="5">Todavía no hay pantes. Agréguelos arriba, uno por uno o varios a la vez.</td></tr>'}
    </tbody></table></div></section>`);
    const area = v => (String(v || '').trim() === '' ? null : String(v).trim().replace(',', '.'));
    let editando = null;
    $('f-pante').onsubmit = e => {
      e.preventDefault();
      enviar(e.target.querySelector('button'), async () => {
        await api('pantes.guardar', { original: editando, codigo: $('pa-codigo').value, area: area($('pa-area').value), empresa: $('pa-empresa').value });
        aviso('ok', editando ? 'Pante actualizado.' : 'Pante agregado.'); recargar();
      });
    };
    main.querySelectorAll('[data-editar]').forEach(b => { b.onclick = () => {
      const x = pantes.find(y => y.codigo === b.dataset.editar);
      editando = x.codigo; $('pa-codigo').value = x.codigo; $('pa-area').value = x.area ?? ''; $('pa-empresa').value = x.empresa || '';
      $('f-pante').querySelector('button').textContent = 'Guardar cambios'; $('pa-codigo').focus(); scrollTo({ top: 0, behavior: 'smooth' });
    }; });
    main.querySelectorAll('[data-borrar]').forEach(b => { b.onclick = () => {
      if (!confirm(`¿Eliminar el pante ${b.dataset.borrar}? Las órdenes que lo usan se conservan, pero ya no mostrarán su área.`)) return;
      enviar(b, async () => { await api('pantes.eliminar', { codigo: b.dataset.borrar }); aviso('ok', 'Pante eliminado.'); recargar(); });
    }; });
    $('pa-varios-btn').onclick = e => {
      const lista = filasPegadas($('pa-varios').value, ['pante', 'codigo', 'código']).map(c => ({ codigo: c[0], area: area(c[1]) === null ? null : +area(c[1]), empresa: c[2] || '' }));
      if (!lista.length) return alert('Escriba al menos un pante.');
      if (lista.some(x => Number.isNaN(x.area))) return alert('Revise el área: debe ser un número, por ejemplo 1.57');
      enviar(e.target, async () => { const r = await api('catalogos.importar', { pantes: lista }); aviso('ok', `${r.pantes} pante(s) guardado(s).`); recargar(); });
    };
  }

  // ---------- Usuarios ----------
  async function vUsuarios() {
    const r = await api('usuarios.listar');
    pagina('Usuarios', 'Quién entra al sistema y qué puede hacer.', `
    <form class="card" id="f-usuario"><h2>Nuevo usuario</h2><div class="fields">
     <label>Usuario<input id="u-usuario" required pattern="[A-Za-z0-9._-]{3,30}" autocomplete="off"></label>
     <label>Nombre<input id="u-nombre" required maxlength="80"></label>
     <label>Rol<select id="u-rol">${Object.entries(r.roles).map(([k, t]) => `<option value="${k}"${k === 'caporal' ? ' selected' : ''}>${h(t)}</option>`).join('')}</select></label>
     <label>Persona (para caporales)<select id="u-persona">${opciones(r.personas, null, 'Ninguna')}</select></label>
     <label>Contraseña<input id="u-clave" type="password" minlength="8" required autocomplete="new-password"></label>
    </div><div class="row izq"><button class="btn acc">Crear usuario</button></div></form>
    <section class="card"><div class="tbl"><table class="stack"><thead><tr><th>Usuario</th><th>Nombre</th><th>Rol</th><th>Estado</th><th>Cambiar contraseña</th></tr></thead><tbody>
    ${r.usuarios.map(u => `<tr><td><b>${h(u.usuario)}</b></td><td>${h(u.nombre)}${u.persona ? `<div class="ia">${h(u.persona)}</div>` : ''}</td><td>${h((r.roles[u.rol] || u.rol).split(' (')[0])}</td>
     <td><button type="button" class="btn sec" data-activo="${u.id}" data-v="${u.activo ? 0 : 1}">${u.activo ? 'Desactivar' : 'Activar'}</button></td>
     <td><form class="pin" data-id="${u.id}"><input id="clave-${u.id}" type="password" minlength="8" placeholder="Nueva" aria-label="Nueva contraseña de ${h(u.usuario)}" autocomplete="new-password"><button class="btn sec">Cambiar</button></form></td></tr>`).join('')}
    </tbody></table></div><p class="nota">Desactivar un usuario o cambiar su contraseña cierra sus sesiones abiertas en todos los teléfonos.</p></section>`);
    $('f-usuario').onsubmit = e => {
      e.preventDefault();
      enviar(e.target.querySelector('button'), async () => {
        await api('usuarios.guardar', { usuario: $('u-usuario').value, nombre: $('u-nombre').value, rol: $('u-rol').value, persona_id: $('u-persona').value || null, clave: $('u-clave').value });
        aviso('ok', 'Usuario creado.'); recargar();
      });
    };
    main.querySelectorAll('[data-activo]').forEach(b => { b.onclick = () => enviar(b, async () => { await api('usuarios.guardar', { id: +b.dataset.activo, activo: +b.dataset.v }); aviso('ok', 'Usuario actualizado.'); recargar(); }); });
    main.querySelectorAll('form.pin').forEach(f => { f.onsubmit = e => {
      e.preventDefault();
      enviar(f.querySelector('button'), async () => { await api('usuarios.guardar', { id: +f.dataset.id, clave: f.querySelector('input').value }); aviso('ok', 'Contraseña cambiada.'); recargar(); });
    }; });
  }

  // ---------- Ajustes ----------
  const CAMPOS = [['empresa_orden', 'Empresa / ubicación (orden de aplicación)'], ['empresa_boleta', 'Empresa (boleta de aplicadores)'], ['cultivo', 'Cultivo a tratar'], ['frecuencia', 'Frecuencia'], ['version_orden', 'Versión del formato BPA-14']];
  async function vAjustes() {
    const { config: c } = await api('config.leer');
    pagina('Ajustes', 'Textos fijos que aparecen en las hojas impresas.', `<form class="card" id="f-config"><div class="fields">
     ${CAMPOS.map(([k, t]) => `<label>${t}<input id="c-${k}" value="${h(c[k])}" maxlength="120"></label>`).join('')}
    </div><div class="row izq"><button class="btn acc">Guardar</button></div></form>`);
    $('f-config').onsubmit = e => {
      e.preventDefault();
      enviar(e.target.querySelector('button'), async () => { await api('config.guardar', { config: Object.fromEntries(CAMPOS.map(([k]) => [k, $('c-' + k).value])) }); aviso('ok', 'Ajustes guardados.'); recargar(); });
    };
  }

  // ---------- Rutas ----------
  const RUTAS = [
    [/^#\/ordenes$/, vOrdenes], [/^#\/orden\/(\d+)$/, vOrden],
    [/^#\/cuadrillas$/, vCuadrillas], [/^#\/cuadrilla\/([\w-]+)$/, vCuadrilla], [/^#\/cuadrilla-editar\/([\w-]+)$/, vCuadrillaEditar, 'admin'],
    [/^#\/importar$/, vImportar, 'admin'], [/^#\/personal$/, vPersonal, 'admin'], [/^#\/persona\/(\d+)$/, vPersona, 'admin'], [/^#\/firmas-lote$/, vFirmasLote, 'admin'], [/^#\/pantes$/, vPantes, 'admin'],
    [/^#\/usuarios$/, vUsuarios, 'admin'], [/^#\/ajustes$/, vAjustes, 'admin'],
  ];
  async function router() {
    usuario = SIBA.usuario();
    if (!SIBA.hayToken() || !usuario) return vLogin();
    if (usuario.rol === 'caporal') { location.href = 'campo/'; return; }
    const [ruta, qs] = location.hash.split('?');
    const r = RUTAS.find(([re, , rol]) => re.test(ruta) && (!rol || rol === usuario.rol));
    if (!r) { location.replace('#/ordenes'); return; }
    nav();
    try { await r[1](ruta.match(r[0]), new URLSearchParams(qs || '')); }
    catch (e) {
      if (e instanceof SIBA.ErrorSesion) return sesionVencida(e);
      pagina('No se pudo cargar', '', `<div class="msg err">${h(e.message)}</div><div class="row izq"><button type="button" class="btn sec" onclick="location.reload()">Reintentar</button></div>`);
    }
  }
  addEventListener('hashchange', router);
  router();
})();
