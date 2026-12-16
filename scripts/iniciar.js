// Prepara la base de datos: crea el administrador y, si se indica, importa SIBA v4.
//   node scripts/iniciar.js --admin admin --clave "unaClaveSegura" [--excel ruta/SIBA_v4.xlsm] [--con-boletas]
// Con --excel se cargan solo pantes y personal. Las boletas anteriores no se migran salvo que se agregue --con-boletas.
const fs = require('fs');
const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map(s => { const [k, ...v] = s.trim().split(' '); return [k, v.join(' ').replace(/^"|"$/g, '')]; }));
const { db } = require('../src/db');
const { hash } = require('../src/auth');
const { importarBitacora, importarCatalogos } = require('../src/importar');
(async () => {
  if (args.admin) {
    if (!args.clave || args.clave.length < 8) throw new Error('Use --clave con al menos 8 caracteres');
    db.prepare(`INSERT INTO usuarios(usuario,nombre,rol,pass_hash) VALUES(?,?,'admin',?)
                ON CONFLICT(usuario) DO UPDATE SET pass_hash=excluded.pass_hash, activo=1`).run(args.admin, 'Administrador', hash(args.clave));
    console.log('Administrador listo:', args.admin);
  }
  if (args.excel) {
    const buf = fs.readFileSync(args.excel);
    console.log('Catálogos:', await importarCatalogos(buf));
    if ('con-boletas' in args) {
      const r = await importarBitacora(buf, { reemplazar: true });
      console.log('Bitácora:', { ...r, avisos: r.avisos.length });
      r.avisos.slice(0, 10).forEach(a => console.log('  -', a));
    }
  }
})().catch(e => { console.error(e.message); process.exit(1); });
