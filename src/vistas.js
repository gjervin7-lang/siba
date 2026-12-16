// Plantillas HTML de las pantallas de trabajo
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fdate = s => { if (!s) return ''; const [y, m, d] = s.split('-').map(Number); return `${d} ${MES[m - 1]} ${y}`; };

function layout(req, titulo, cuerpo, { sub = '', scripts = [] } = {}) {
  const u = req.user;
  const nav = !u ? [] : u.rol === 'admin'
    ? [['/ordenes', 'Órdenes'], ['/cuadrillas', 'Cuadrillas'], ['/importar', 'Cargar bitácora'], ['/personal', 'Personal y firmas'], ['/usuarios', 'Usuarios'], ['/config', 'Ajustes']]
    : [['/', 'Inicio'], ['/cuadrillas/nueva', 'Registrar cuadrilla']];
  const actual = req.path;
  const msg = req.query.ok ? `<div class="msg ok" role="status">${h(req.query.ok)}</div>` : req.query.err ? `<div class="msg err" role="alert">${h(req.query.err)}</div>` : '';
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${h(titulo)} · SIBA</title><link rel="stylesheet" href="/app.css"></head><body>
<header><div class="top"><a class="logo" href="/">SIBA <small>Boletas de aplicación</small></a>
${u ? `<nav>${nav.map(([href, t]) => `<a href="${href}"${actual === href || (href !== '/' && actual.startsWith(href)) ? ' aria-current="page"' : ''}>${t}</a>`).join('')}</nav>
<form method="post" action="/logout" class="salir"><span>${h(u.nombre)} · ${u.rol === 'admin' ? 'Administrador' : 'Caporal'}</span><button>Salir</button></form>` : ''}</div>
<div class="hero"><h1>${h(titulo)}</h1>${sub ? `<p>${sub}</p>` : ''}</div></header>
<main>${msg}${cuerpo}</main>
<script src="/etiquetas.js"></script>
${scripts.map(s => `<script src="${s}"></script>`).join('')}
</body></html>`;
}

module.exports = { h, fdate, layout };
