// Cliente del servidor (Google Apps Script) y utilidades comunes de todas las páginas.
(() => {
  const K_TOKEN = 'siba.token', K_USUARIO = 'siba.usuario';
  const leer = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const guardar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* almacenamiento lleno o bloqueado */ } };

  class ErrorSesion extends Error {}
  class ErrorRed extends Error {}

  // Todo pedido es POST con cuerpo text/plain: Apps Script lo recibe sin verificación previa del navegador (CORS)
  async function api(accion, datos = {}) {
    const url = (window.SIBA_CONFIG || {}).api;
    if (!url || /PEGUE/.test(url)) throw new Error('Falta configurar la dirección del servidor en config.js.');
    let r;
    try {
      r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ accion, token: leer(K_TOKEN, ''), ...datos }) });
    } catch { throw new ErrorRed('Sin conexión con el servidor.'); }
    if (!r.ok) throw new ErrorRed('El servidor no respondió (' + r.status + ').');
    let j;
    try { j = await r.json(); } catch { throw new ErrorRed('Respuesta inválida del servidor.'); }
    if (j.sesion) throw new ErrorSesion(j.error || 'Sesión vencida.');
    if (!j.ok) throw new Error(j.error || 'Ocurrió un error.');
    return j;
  }

  async function ingresar(usuario, clave) {
    const r = await api('login', { usuario, clave });
    guardar(K_TOKEN, r.token); guardar(K_USUARIO, r.usuario);
    return r.usuario;
  }
  function salir() { localStorage.removeItem(K_TOKEN); localStorage.removeItem(K_USUARIO); }

  const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const fdate = s => { if (!s) return ''; const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return `${d} ${MES[m - 1]} ${y}`; };
  const pad = n => String(n).padStart(2, '0');
  const hoyLocal = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const ahoraLocal = () => { const d = new Date(); return `${hoyLocal()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));
  const el = (tag, props = {}, ...hijos) => { const e = Object.assign(document.createElement(tag), props); e.append(...hijos); return e; };
  // En pantallas angostas, cada celda de una tabla .stack muestra el nombre de su columna
  const etiquetar = raiz => {
    for (const c of (raiz || document).querySelectorAll('.stack td')) {
      let i = 0, p = c;
      while ((p = p.previousElementSibling)) i += p.colSpan;
      c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || '';
    }
  };

  window.SIBA = { api, ingresar, salir, usuario: () => leer(K_USUARIO, null), hayToken: () => !!leer(K_TOKEN, ''), ErrorSesion, ErrorRed,
    leer, guardar, h, fdate, pad, hoyLocal, ahoraLocal, uid, el, etiquetar };
})();
