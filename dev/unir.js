// Une los .gs de apps-script/ en un solo archivo para pegar de una vez en el editor de Apps Script.
//   node dev/unir.js          escribe instalar/SIBA-servidor.gs
//   node dev/unir.js --revisar falla si el archivo unido no está al día (lo usa npm test)
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'apps-script'), salida = path.join(__dirname, '..', 'instalar', 'SIBA-servidor.gs');
const orden = ['Codigo.gs', 'Tablas.gs', 'Seguridad.gs', 'Campo.gs', 'Ordenes.gs', 'Personal.gs'];
const faltan = fs.readdirSync(dir).filter(f => f.endsWith('.gs') && !orden.includes(f));
if (faltan.length) throw new Error('Agregue a dev/unir.js: ' + faltan.join(', '));
const texto = '// SIBA · servidor completo en un solo archivo. Copie TODO este texto y péguelo en el editor de Apps Script.\n' +
  '// Generado desde la carpeta apps-script/ con: node dev/unir.js (no lo edite a mano).\n\n' +
  orden.map(f => `// ===================== ${f} =====================\n` + fs.readFileSync(path.join(dir, f), 'utf8').trim() + '\n').join('\n');
if (process.argv.includes('--revisar')) {
  if (!fs.existsSync(salida) || fs.readFileSync(salida, 'utf8') !== texto) { console.error('instalar/SIBA-servidor.gs está desactualizado: ejecute node dev/unir.js'); process.exit(1); }
  console.log('✓ instalar/SIBA-servidor.gs al día');
} else { fs.writeFileSync(salida, texto); console.log('Escrito', path.relative(process.cwd(), salida), `(${texto.split('\n').length} líneas)`); }
