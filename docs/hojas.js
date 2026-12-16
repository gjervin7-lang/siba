// Hojas de impresión con el mismo diseño del Excel SIBA v4:
//  - Orden de aplicación de insumos y fertilizantes (BPA-14), carta horizontal
//  - Listado de firmas de aplicadores, carta vertical
// Solo se imprime la firma registrada de quien confirmó; la fecha y hora de confirmación quedan en el sistema, no en la hoja.
(async () => {
  const { h } = SIBA;
  const n = v => (v == null ? '' : (+v).toLocaleString('es-GT', { maximumFractionDigits: 2 }));
  const fdate = s => { if (!s) return ''; const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };

  function marcas(o) {
    const t = `${o.trabajo || ''} ${o.equipo || ''}`.toLowerCase();
    const its = o.items;
    return {
      FOLIAR: /fumig|foliar/.test(t) || (o.tipo !== 'manual' && !/tronque|inyect/.test(t) && o.tipo != null),
      MANUAL: o.tipo === 'manual',
      TRONQUEADA: /tronque/.test(t),
      INYECTADA: /inyect/.test(t),
      SUELO: o.tipo === 'manual' || its.some(i => /suelo/i.test(i.proposito || '')),
      MALEZA: its.some(i => /herbicida/i.test(i.tipo_insumo || '')),
    };
  }

  function bombasDe(o) {
    const b = o.miembros.filter(m => m.puesto === 'Aplicador' && m.bomba).map(m => m.bomba);
    return b.length ? b.join(',') : (o.bombas_texto || '');
  }

  function hojaOrden(o, c) {
    const filas = [...o.items];
    while (filas.length < 6) filas.push(null);
    const caporal = o.miembros.find(m => m.puesto === 'Caporal');
    return `<section class="hoja orden">
    <table class="enc"><tr>
      <td class="logo"><img src="img/logo.jpeg" alt="Berry Natural"></td>
      <td class="titulo">ORDEN DE APLICACIÓN DE INSUMOS Y FERTILIZANTES</td>
      <td class="reg az">REGISTRO</td><td class="reg">BPA-14</td></tr></table>
    <div class="dos">
     <table class="datos">
      <tr><th>Empresa / Ubicación:</th><td colspan="2">${h(c.empresa_orden)}</td></tr>
      <tr><th>Cultivo a tratar:</th><td colspan="2">${h(c.cultivo)}</td></tr>
      <tr><th>Pante / Extension:</th><td>Pante ${h(o.pante)}</td><td>${o.area != null ? n(o.area) + ' mz' : ''}</td></tr>
      <tr><th>Descripcion del trabajo:</th><td colspan="2">${h(o.trabajo)}</td></tr>
     </table>
     <table class="datos der">
      <tr><th>Autorizado por:</th><td></td></tr>
      <tr><th>Responsable de orden:</th><td>${h(o.responsable)}</td></tr>
      <tr><th>Método de Aplicación:</th><td>${h(o.equipo)}</td></tr>
      <tr><th>No. De Bombas Utilizadas:</th><td>${h(bombasDe(o))}</td></tr>
     </table>
    </div>
    <table class="prod">
     <thead><tr><th>Producto a aplicar</th><th>Tipo de producto</th><th>Ingrediente activo</th><th>Propósito de Aplicación</th>
     <th colspan="2">Dosis/Tonel o planta</th><th>cantidad a aplicar (Toneles)</th><th colspan="2">Aplicación total</th><th>Días a cosecha</th><th>Plazo de reentrada</th></tr></thead>
     <tbody>${filas.map(i => i ? `<tr><td>${h(i.insumo)}</td><td>${h(i.tipo_insumo)}</td><td class="ia">${h(i.ia)}</td><td class="ia">${h(i.proposito)}</td>
       <td class="c">${n(i.dosis)}</td><td class="c">${h(i.ud_dosis)}</td><td class="c">${n(i.toneles)}</td><td class="c">${n(i.total)}</td><td class="c">${h(i.ud_total)}</td>
       <td class="c">${n(i.dias_cosecha ?? 0)}</td><td class="c">${n(i.reingreso ?? 0)}</td></tr>`
       : '<tr><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>').join('')}</tbody>
    </table>
    <div class="pie">
     <img class="picto" src="img/pictogramas.png" alt="Pictogramas de seguridad">
     <div class="lineas">
      <p><b>Nombre del responsable de la aplicación:</b><span class="ln">${h(o.responsable || caporal?.nombre)}</span></p>
      <p><b>Fecha de la aplicación:</b><span class="ln c">${fdate(o.fecha)}</span><b>Hora Fin:</b><span class="ln c">${h(o.fin_hora)}</span></p>
      <p><b>Se tenía presente el kit de derrames: Si &nbsp; &nbsp; No</b><b class="sep">Se utilizo: Si &nbsp; &nbsp; No</b></p>
      <p><b>Condiciones climaticas:</b><span class="ln">${h(o.clima)}</span></p>
      <p><b>Se lavó el equipo: Si &nbsp; &nbsp; No</b><b class="sep">Se gestionó el caldo sobrante en la cama biológica: Si &nbsp; &nbsp; No</b></p>
      <p><b>Firma del trabajo terminado:</b><span class="ln"></span></p>
      <p><b>Nota: Esta órden queda sujeta a cambios.</b></p>
     </div>
    </div>
    <div class="ver">Boleta N° ${h(o.numero)} · Versión: ${h(c.version_orden)}</div>
   </section>`;
  }

  function hojaAplicadores(o, c, firmas) {
    const mk = marcas(o);
    const cap = o.miembros.find(m => m.puesto === 'Caporal'), mez = o.miembros.find(m => m.puesto === 'Mezclador');
    const filas = o.miembros.map(m => ({ bomba: m.puesto === 'Aplicador' ? (m.bomba || '') : m.puesto, nombre: m.nombre, m }));
    while (filas.length < 16) filas.push(null);
    const x = k => `<span class="box">${mk[k] ? 'X' : ''}</span>`;
    // Solo la firma registrada de quien confirmó; la fecha y hora de confirmación quedan en el sistema, no en la hoja
    const firma = m => (m.confirmado_en && m.firma_id && firmas[m.firma_id] ? `<img src="${firmas[m.firma_id]}" alt="Firma">` : '');
    return `<section class="hoja apl">
    <h1>LISTADO DE FIRMAS DE APLICADORES DE INSUMOS Y FERTILIZANTES</h1>
    <div class="logo2"><img src="img/logo.jpeg" alt="Berry Natural"></div>
    <table class="hd">
     <tr><td colspan="3" class="nob"></td><th>FECHA:</th><td colspan="2" class="c">${fdate(o.fecha)}</td></tr>
     <tr><th>EMPRESA:</th><td colspan="2" class="c">${h(c.empresa_boleta)}</td><th>FRECUENCIA:</th><td colspan="2" class="c">${h(c.frecuencia)}</td></tr>
     <tr><th>GRUPO:</th><td class="c">${h(o.trabajo)}</td><th colspan="2">ENCARGADO</th><td colspan="2" class="c">${h(cap?.nombre)}</td></tr>
     <tr><th>PANTE:</th><td class="c"><b>${h(o.pante)}</b></td><th colspan="2">APUNTADOR:</th><td colspan="2" class="c">${h(mez?.nombre)}</td></tr>
     <tr><th>Tipo de Aplicación:</th><td colspan="5" class="nob"></td></tr>
    </table>
    <div class="tipos"><span>FOLIAR ${x('FOLIAR')}</span><span>MANUAL ${x('MANUAL')}</span><span>TRONQUEADA ${x('TRONQUEADA')}</span>
     <span>INYECTADA ${x('INYECTADA')}</span><span>SUELO ${x('SUELO')}</span><span>MALEZA ${x('MALEZA')}</span></div>
    <p class="epp-n">Marque con un "√" si cumple utilizando el EPP, y con una "X" si no cumple.</p>
    <table class="lista">
     <thead><tr><th style="width:11%">No.</th><th style="width:12%">No. De bomba</th><th>NOMBRE</th><th style="width:24%">FIRMA O HUELLA</th><th style="width:12%">UTILIZÓ SU EPP</th></tr></thead>
     <tbody>${filas.map((f, i) => `<tr><td class="c">${i + 1}</td><td class="c">${f ? h(f.bomba) : ''}</td><td>${f ? h(f.nombre) : ''}</td><td class="firma">${f ? firma(f.m) : ''}</td><td></td></tr>`).join('')}</tbody>
    </table>
    <div class="eppt">EQUIPO DE PROTECCIÓN UTILIZADO EN LA APLICACIÓN</div>
    <div class="epp">${[1, 2, 3, 4, 5, 6].map(i => `<img src="img/epp${i}.png" alt="">`).join('')}</div>
    <div class="obs">Observaciones:</div><div class="obs"></div><div class="obs"></div>
    <div class="ver">Boleta N° ${h(o.numero)}</div>
   </section>`;
  }

  const q = new URLSearchParams(location.search);
  const numeros = (q.get('n') || '').split(',').map(Number).filter(Boolean);
  const doc = ['orden', 'aplicadores'].includes(q.get('doc')) ? q.get('doc') : 'ambos';
  const info = document.getElementById('info'), hojas = document.getElementById('hojas');
  if (!numeros.length) { info.textContent = 'No hay boletas seleccionadas.'; return; }
  try {
    let c = null; const ordenes = [], firmas = {};
    for (let i = 0; i < numeros.length; i += 100) {
      info.textContent = `Cargando ${Math.min(i + 100, numeros.length)} de ${numeros.length}…`;
      const r = await SIBA.api('imprimir.datos', { numeros: numeros.slice(i, i + 100) });
      c = r.config; ordenes.push(...r.ordenes); Object.assign(firmas, r.firmas);
    }
    const html = [];
    for (const o of ordenes) {
      if (doc !== 'aplicadores') html.push(hojaOrden(o, c));
      if (doc !== 'orden') html.push(hojaAplicadores(o, c, firmas));
    }
    hojas.innerHTML = html.join('\n') || '<p style="padding:20px">No se encontraron esas boletas.</p>';
    info.textContent = `${html.length} hoja(s). Para PDF, elija «Guardar como PDF» en el diálogo de impresión.`;
    document.title = ordenes.length === 1 ? `Boleta ${ordenes[0].numero}` : `Boletas (${ordenes.length})`;
    await Promise.all([...hojas.querySelectorAll('img')].map(im => im.complete ? 0 : new Promise(ok => { im.onload = im.onerror = ok; })));
    document.body.dataset.listo = '1';
  } catch (e) {
    info.textContent = e instanceof SIBA.ErrorSesion ? 'Su sesión venció. Vuelva al tablero e ingrese de nuevo.' : e.message;
  }
})();
