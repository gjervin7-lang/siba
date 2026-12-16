// Importa la bitácora de aplicaciones (formato de la hoja BD_Bitacora) y los catálogos de SIBA v4.
const ExcelJS = require('exceljs');
const { db, tx, tipoDeEquipo, autoVincular, nuevoQr } = require('./db');

const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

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
  if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 864e5)); return fecha(d); }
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

async function leerLibro(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  return wb;
}

// Devuelve { nuevas, actualizadas, omitidas, vinculadas, avisos[] }
async function importarBitacora(buffer, { reemplazar = false } = {}) {
  const wb = await leerLibro(buffer);
  const hojas = [wb.getWorksheet('BD_Bitacora'), ...wb.worksheets].filter(Boolean);
  let ws = null, enc = null;
  for (const h of hojas) { enc = buscarEncabezado(h); if (enc) { ws = h; break; } }
  if (!ws) throw new Error('No encontré una hoja con los encabezados de la bitácora ("Fecha", "Pante", "Insumo"…).');

  // Si la bitácora no trae "No. Boleta", cada aplicación (misma fecha, pante y equipo) recibe su número automáticamente.
  const m = enc.map, ordenes = new Map(), avisos = [];
  const porClave = db.prepare('SELECT numero FROM ordenes WHERE fecha=? AND pante IS ? AND equipo IS ?');
  let siguiente = (db.prepare('SELECT max(numero) n FROM ordenes').get().n || 0) + 1, prev = null;
  for (let r = enc.fila + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r), g = k => (m[k] ? valor(row.getCell(m[k])) : null);
    const insumo = txt(g('insumo'));
    if (!insumo) continue;
    let numero = num(g('numero')), auto = null;
    if (!numero) {
      const f = fecha(g('fecha')), p = txt(g('pante'));
      let eq = txt(g('equipo'));
      if (!f) continue;
      if (!eq && prev && prev.f === f && prev.p === p) eq = prev.eq; // filas de productos de la misma aplicación
      const clave = `${f}|${p}|${eq}`;
      if (prev && prev.clave === clave) numero = prev.numero;
      else {
        const ya = [...ordenes.values()].find(o => o.clave === clave);
        numero = ya ? ya.numero : porClave.get(f, p, eq)?.numero || siguiente++;
      }
      prev = auto = { f, p, eq, clave, numero };
    }
    let o = ordenes.get(numero);
    if (!o) { o = { numero, items: [], clave: auto?.clave }; ordenes.set(numero, o); }
    if (auto?.eq && !o.equipo) o.equipo = auto.eq;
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

  const res = { nuevas: 0, actualizadas: 0, omitidas: 0, vinculadas: 0, avisos, hoja: ws.name };
  const existe = db.prepare('SELECT id FROM ordenes WHERE numero=?');
  const ins = db.prepare(`INSERT INTO ordenes(numero,fecha,pante,trabajo,bombas_texto,equipo,tipo,responsable,fin_hora,clima)
                          VALUES(?,?,?,?,?,?,?,?,?,?)`);
  const upd = db.prepare(`UPDATE ordenes SET fecha=?,pante=?,trabajo=?,bombas_texto=?,equipo=?,tipo=?,responsable=?,fin_hora=?,clima=?,
                          importado_en=datetime('now','localtime') WHERE id=?`);
  const delItems = db.prepare('DELETE FROM orden_items WHERE orden_id=?');
  const insItem = db.prepare(`INSERT INTO orden_items(orden_id,pos,tipo_insumo,insumo,ia,dosis,ud_dosis,toneles,total,ud_total,proposito,dias_cosecha,reingreso,marca)
                              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  tx(() => {
    for (const o of ordenes.values()) {
      if (!o.fecha) { avisos.push(`Boleta ${o.numero}: sin fecha, no se importó.`); continue; }
      const tipo = tipoDeEquipo(o.equipo);
      const vals = [o.fecha, o.pante, o.trabajo, o.bombas, o.equipo, tipo, o.responsable, o.fin, o.clima].map(v => v ?? null);
      const e = existe.get(o.numero);
      let id;
      if (e) {
        if (!reemplazar) { res.omitidas++; continue; }
        upd.run(...vals, e.id); delItems.run(e.id); id = e.id; res.actualizadas++;
      } else {
        id = Number(ins.run(o.numero, ...vals).lastInsertRowid); res.nuevas++;
      }
      o.items.forEach((it, i) => insItem.run(id, i + 1, it.tipo_insumo, it.insumo, it.ia, it.dosis, it.ud_dosis, it.toneles, it.total, it.ud_total, it.proposito, it.dias_cosecha, it.reingreso, it.marca));
      if (!tipo) avisos.push(`Boleta ${o.numero}: no reconocí el equipo "${o.equipo ?? ''}"; vincule la cuadrilla a mano.`);
    }
    res.vinculadas = autoVincular();
  });
  return res;
}

// Catálogos de SIBA v4: pantes (hoja BD) y personal (BD, Formulario y Base de Datos)
async function importarCatalogos(buffer) {
  const wb = await leerLibro(buffer);
  const res = { pantes: 0, personas: 0 };
  const insP = db.prepare('INSERT INTO pantes(codigo,area,empresa) VALUES(?,?,?) ON CONFLICT(codigo) DO UPDATE SET area=excluded.area, empresa=excluded.empresa');
  const insPer = db.prepare('INSERT OR IGNORE INTO personas(nombre,puesto,qr_token) VALUES(?,?,?)');
  const personas = new Map();
  const add = (n, puesto) => { n = txt(n); if (n && isNaN(+n) && !/^(caporal|mezclador|ayudante caporal|nombre)/i.test(n) && !personas.has(norm(n))) personas.set(norm(n), [n.replace(/\s+/g, ' '), puesto]); };
  tx(() => {
    const bd = wb.getWorksheet('BD');
    if (bd) for (let r = 4; r <= bd.rowCount; r++) {
      const row = bd.getRow(r);
      const cod = txt(valor(row.getCell(4))), area = num(valor(row.getCell(5)));
      if (cod) { insP.run(String(cod), area, txt(valor(row.getCell(2)))); res.pantes++; }
      add(valor(row.getCell(8)), 'Caporal'); add(valor(row.getCell(9)), 'Mezclador'); add(valor(row.getCell(7)), 'Aplicador');
    }
    const base = wb.getWorksheet('Base de Datos');
    if (base) for (let r = 6; r <= base.rowCount; r++) {
      const row = base.getRow(r), b = valor(row.getCell(10));
      add(valor(row.getCell(11)), b === 'Caporal' ? 'Caporal' : b === 'Mezclador' ? 'Mezclador' : 'Aplicador');
    }
    for (const [nombre, puesto] of personas.values()) if (insPer.run(nombre, puesto, nuevoQr()).changes) res.personas++;
  });
  return res;
}

module.exports = { importarBitacora, importarCatalogos, norm };
