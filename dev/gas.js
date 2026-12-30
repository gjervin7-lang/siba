// Simulación mínima de Google Apps Script para probar el servidor sin subirlo a Google.
// Carga los archivos .gs de apps-script/ en un mismo contexto global, igual que Apps Script.
// Solo para desarrollo y pruebas: implementa lo que usa SIBA (Sheets, Drive, Utilities, caché, propiedades, bloqueo).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const firmados = buf => [...buf].map(b => (b > 127 ? b - 256 : b));
const aBuffer = x => (typeof x === 'string' ? Buffer.from(x, 'utf8') : Buffer.from(x.map(b => (b < 0 ? b + 256 : b))));

function crear({ archivo, dirGs } = {}) {
  // Estado: hojas (texto), propiedades, archivos de Drive. Se puede guardar en un JSON entre reinicios.
  let estado = { hojas: {}, orden: [], props: {}, drive: {} };
  if (archivo && fs.existsSync(archivo)) estado = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  const guardar = () => { if (archivo) fs.writeFileSync(archivo, JSON.stringify(estado)); };
  const cache = new Map();

  class Rango {
    constructor(h, r, c, nr, nc) { Object.assign(this, { h, r, c, nr, nc }); }
    getValues() {
      const d = estado.hojas[this.h], out = [];
      for (let i = 0; i < this.nr; i++) { const fila = d[this.r - 1 + i] || []; out.push(Array.from({ length: this.nc }, (_, j) => fila[this.c - 1 + j] ?? '')); }
      return out;
    }
    setValues(v) {
      if (v.length !== this.nr || v.some(f => f.length !== this.nc)) throw new Error('setValues: tamaño distinto al rango');
      const d = estado.hojas[this.h];
      v.forEach((fila, i) => { const k = this.r - 1 + i; d[k] = d[k] || []; fila.forEach((x, j) => { d[k][this.c - 1 + j] = x === null || x === undefined ? '' : String(x); }); });
      return this;
    }
    clearContent() { const d = estado.hojas[this.h]; for (let i = 0; i < this.nr; i++) { const f = d[this.r - 1 + i]; if (f) for (let j = 0; j < this.nc; j++) f[this.c - 1 + j] = ''; } return this; }
    setNumberFormat() { return this; }
    setFontWeight() { return this; }
  }
  // Como en Sheets: una hoja nueva tiene 1000 filas y no se puede escribir fuera de ellas
  estado.filas = estado.filas || {};
  class Hoja {
    constructor(n) { this.n = n; }
    getName() { return this.n; }
    getMaxRows() { return estado.filas[this.n] || 1000; }
    getLastColumn() { const d = estado.hojas[this.n]; let m = 0; d.forEach(f => { if (f) for (let j = f.length - 1; j >= m; j--) if (f[j] !== '') { m = j + 1; break; } }); return m; }
    getLastRow() { const d = estado.hojas[this.n]; for (let i = d.length - 1; i >= 0; i--) if (d[i] && d[i].some(x => x !== '')) return i + 1; return 0; }
    getRange(r, c, nr = 1, nc = 1) {
      if (r < 1 || nr < 1 || r + nr - 1 > this.getMaxRows()) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
      return new Rango(this.n, r, c, nr, nc);
    }
    insertRowsAfter(despues, n) { estado.filas[this.n] = this.getMaxRows() + n; }
    deleteRow(r) { estado.hojas[this.n].splice(r - 1, 1); estado.filas[this.n] = this.getMaxRows() - 1; }
    setFrozenRows() {}
  }
  const libro = {
    getSheetByName: n => (estado.hojas[n] ? new Hoja(n) : null),
    insertSheet: n => { estado.hojas[n] = []; estado.orden.push(n); return new Hoja(n); },
    getSheets: () => estado.orden.map(n => new Hoja(n)),
    deleteSheet: h => { delete estado.hojas[h.getName()]; estado.orden = estado.orden.filter(n => n !== h.getName()); },
  };

  const blob = (bytes, tipo, nombre) => ({
    getBytes: () => bytes.slice(), getDataAsString: () => aBuffer(bytes).toString('utf8'),
    getContentType: () => tipo, getName: () => nombre,
  });
  const archivoDrive = id => {
    const f = estado.drive[id];
    if (!f) throw new Error('No existe el archivo ' + id);
    return { getId: () => id, getBlob: () => blob(firmados(Buffer.from(f.b64, 'base64')), f.tipo, f.nombre), setTrashed: v => { f.papelera = !!v; } };
  };
  const carpeta = id => ({
    getId: () => id,
    createFile: b => { const fid = 'f' + crypto.randomBytes(6).toString('hex'); estado.drive[fid] = { carpeta: id, nombre: b.getName(), tipo: b.getContentType(), b64: aBuffer(b.getBytes()).toString('base64') }; return archivoDrive(fid); },
  });

  const formato = (d, zona, f) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
      .formatToParts(d).map(x => [x.type, x.value]));
    return f.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute).replace('ss', p.second);
  };

  const ctx = {
    console,
    Logger: { log: (...a) => console.log('[gas]', ...a) },
    SpreadsheetApp: { getActiveSpreadsheet: () => libro, flush: guardar },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => estado.props[k] ?? null, setProperty: (k, v) => { estado.props[k] = String(v); } }) },
    CacheService: { getScriptCache: () => ({
      get: k => { const x = cache.get(k); return x && x.hasta > Date.now() ? x.v : null; },
      put: (k, v, s = 600) => { if (String(v).length > 100000) throw new Error('Valor demasiado grande para la caché'); cache.set(k, { v: String(v), hasta: Date.now() + s * 1000 }); },
      remove: k => cache.delete(k),
    }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (alg, v) => firmados(crypto.createHash(alg).update(aBuffer(v)).digest()),
      computeHmacSha256Signature: (v, k) => firmados(crypto.createHmac('sha256', aBuffer(k)).update(aBuffer(v)).digest()),
      base64Encode: v => aBuffer(v).toString('base64'),
      base64Decode: s => firmados(Buffer.from(s, 'base64')),
      base64EncodeWebSafe: v => aBuffer(v).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64DecodeWebSafe: s => firmados(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
      newBlob: (b, tipo, nombre) => blob(typeof b === 'string' ? firmados(Buffer.from(b)) : b, tipo, nombre),
      formatDate: formato,
    },
    DriveApp: {
      createFolder: () => carpeta('c' + crypto.randomBytes(4).toString('hex')),
      getFolderById: id => carpeta(id),
      getFileById: id => archivoDrive(id),
    },
    ContentService: { MimeType: { JSON: 'json', TEXT: 'text' }, createTextOutput: s => ({ setMimeType() { return this; }, getContent: () => s }) },
  };
  vm.createContext(ctx);
  const dir = dirGs || path.join(__dirname, '..', 'apps-script');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.gs')).sort()) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });

  return {
    ctx, estado, guardar,
    // Igual que una llamada POST a la aplicación web publicada
    post(cuerpo) { const r = JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(cuerpo) } }).getContent()); guardar(); return r; },
    instalar(clave) { const m = ctx.instalar(clave); guardar(); return m; },
  };
}

module.exports = { crear };
