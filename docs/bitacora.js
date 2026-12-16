// Lee la bitácora de aplicaciones (Excel) y los catálogos de SIBA v4 en el navegador, con ExcelJS.
// Al servidor solo viajan los datos ya leídos, no el archivo.
(() => {
  const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

  function valor(cell) {
    let v = cell && cell.value;
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('result' in v) v = v.result;
      else if ('richText' in v) v = v.richText.map(t => t.text).join('');
      else if ('text' in v) v = v.text;
      else if ('error' in v) v = null;
    }
    if (typeof v === 'string') { v = v.trim(); if (v === '' || /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!)$/.test(v)) v = null; }
    return v ?? null;
  }
  const pad = n => String(n).padStart(2, '0');
  function fecha(v) {
    if (v instanceof Date) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
    if (typeof v === 'number') return fecha(new Date(Math.round((v - 25569) * 864e5)));
    const m = typeof v === 'string' && v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
    return null;
  }
  function hora(v) {
    if (v instanceof Date) return `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}`;
    if (typeof v === 'number' && v < 1) { const m = Math.round(v * 1440); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; }
    if (typeof v === 'string' && /^\d{1,2}:\d{2}/.test(v)) return v.slice(0, 5).padStart(5, '0');
    return null;
  }
  const num = v => (v === null || v === '' || isNaN(+v) ? null : +v);
  const txt = v => (v === null ? null : String(v).trim() || null);

  // Columnas que se buscan por su encabezado (sin importar acentos ni mayúsculas)
  const COLS = {
    numero: 'no. boleta', fecha: 'fecha', pante: 'pante', trabajo: 'trabajo', bombas: 'no. de bombas utilizadas',
    equipo: 'equipo utilizado', tipo_insumo: 'tipo de insumo', insumo: 'insumo', ia: 'ingrediente activo',
    dosis: 'dosis tonel/planta', toneles: '# toneles', total: 'total unidades /pante', proposito: 'proposito de aplicacion',
    dias_cosecha: 'dias a cosecha', reingreso: 'reingreso (hrs)', fin: 'fin de aplicacion (hr)', marca: 'marca',
    responsable: 'responsable de la aplicacion', clima: 'condicion climatica',
  };

  function buscarEncabezado(ws) {
    let mejor = null;
    const max = Math.min(ws.rowCount, 120);
    for (let r = 1; r <= max; r++) {
      const row = ws.getRow(r), map = {};
      row.eachCell({ includeEmpty: false }, (c, col) => {
        const n = norm(valor(c));
        for (const [k, h] of Object.entries(COLS)) if (n === h && !map[k]) map[k] = col;
      });
      if (map.insumo && map.fecha && (map.numero || map.pante)) {
        // encabezados en dos filas combinadas: completa con la fila anterior
        if (mejor && mejor.fila === r - 1) for (const k in mejor.map) if (!map[k]) map[k] = mejor.map[k];
        mejor = { fila: r, map }; // se queda con el último encabezado válido
      }
    }
    return mejor;
  }

  async function libro(buffer) { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buffer); return wb; }

  // Devuelve { hoja, ordenes: [{numero|null, fecha, pante, ..., items: [...]}] }.
  // Si la bitácora no trae "No. Boleta", cada aplicación (misma fecha, pante y equipo) va sin número y el servidor se lo asigna.
  async function leerBitacora(buffer) {
    const wb = await libro(buffer);
    const hojas = [wb.getWorksheet('BD_Bitacora'), ...wb.worksheets].filter(Boolean);
    let ws = null, enc = null;
    for (const h of hojas) { enc = buscarEncabezado(h); if (enc) { ws = h; break; } }
    if (!ws) throw new Error('No encontré una hoja con los encabezados de la bitácora ("Fecha", "Pante", "Insumo"…).');
    const m = enc.map, ordenes = new Map();
    let prev = null;
    for (let r = enc.fila + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r), g = k => (m[k] ? valor(row.getCell(m[k])) : null);
      const insumo = txt(g('insumo'));
      if (!insumo) continue;
      const numero = num(g('numero'));
      let clave, eqAuto = null;
      if (numero) clave = 'n' + numero;
      else {
        const f = fecha(g('fecha')), p = txt(g('pante'));
        let eq = txt(g('equipo'));
        if (!f) continue;
        if (!eq && prev && prev.f === f && prev.p === p) eq = prev.eq; // filas de productos de la misma aplicación
        clave = `${f}|${p ?? ''}|${eq ?? ''}`; eqAuto = eq;
        prev = { f, p, eq };
      }
      let o = ordenes.get(clave);
      if (!o) { o = { numero: numero || null, items: [] }; ordenes.set(clave, o); }
      if (eqAuto && !o.equipo) o.equipo = eqAuto;
      const set = (k, v) => { if (o[k] == null && v != null) o[k] = v; };
      set('fecha', fecha(g('fecha'))); set('pante', txt(g('pante'))); set('trabajo', txt(g('trabajo')));
      set('bombas', txt(g('bombas'))); set('equipo', txt(g('equipo'))); set('responsable', txt(g('responsable')));
      set('fin', hora(g('fin'))); set('clima', txt(g('clima')));
      o.items.push({
        tipo_insumo: txt(g('tipo_insumo')), insumo, ia: txt(g('ia')),
        dosis: num(g('dosis')), ud_dosis: m.dosis ? txt(valor(row.getCell(m.dosis + 1))) : null,
        toneles: num(g('toneles')), total: num(g('total')), ud_total: m.total ? txt(valor(row.getCell(m.total + 1))) : null,
        proposito: txt(g('proposito')), dias_cosecha: num(g('dias_cosecha')), reingreso: num(g('reingreso')), marca: txt(g('marca')),
      });
    }
    // Pantes como texto ("33B", "C,H"): el número de pante 9 no se convierte en 9.0
    for (const o of ordenes.values()) if (o.pante != null) o.pante = String(o.pante);
    return { hoja: ws.name, ordenes: [...ordenes.values()] };
  }

  // Catálogos de SIBA v4: pantes (hoja BD) y personal (BD, y Base de Datos)
  async function leerCatalogos(buffer) {
    const wb = await libro(buffer), pantes = [], personas = new Map();
    const add = (n, puesto) => {
      n = txt(n);
      if (n && isNaN(+n) && !/^(caporal|mezclador|ayudante caporal|nombre)/i.test(n) && !personas.has(norm(n))) personas.set(norm(n), { nombre: n.replace(/\s+/g, ' '), puesto });
    };
    const bd = wb.getWorksheet('BD');
    if (bd) for (let r = 4; r <= bd.rowCount; r++) {
      const row = bd.getRow(r), cod = txt(valor(row.getCell(4)));
      if (cod) pantes.push({ codigo: String(cod), area: num(valor(row.getCell(5))), empresa: txt(valor(row.getCell(2))) });
      add(valor(row.getCell(8)), 'Caporal'); add(valor(row.getCell(9)), 'Mezclador'); add(valor(row.getCell(7)), 'Aplicador');
    }
    const base = wb.getWorksheet('Base de Datos');
    if (base) for (let r = 6; r <= base.rowCount; r++) {
      const row = base.getRow(r), b = valor(row.getCell(10));
      add(valor(row.getCell(11)), b === 'Caporal' ? 'Caporal' : b === 'Mezclador' ? 'Mezclador' : 'Aplicador');
    }
    return { pantes, personas: [...personas.values()] };
  }

  window.Bitacora = { leerBitacora, leerCatalogos, norm };
})();
