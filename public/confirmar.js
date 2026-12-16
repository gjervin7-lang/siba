// Confirmación rápida: cada persona escribe su PIN y pasa el celular a la siguiente
(() => {
  const raiz = document.getElementById('rapido');
  if (!raiz) return;
  const $ = id => document.getElementById(id);
  const ms = JSON.parse($('miembros').textContent);
  let pin = '', actual = null, ocupado = false;
  const saltados = new Set();

  function pintar() {
    const hechos = ms.filter(m => m.c).length;
    $('barra').style.width = (ms.length ? (hechos / ms.length) * 100 : 0) + '%';
    $('cuenta').textContent = `${hechos} de ${ms.length} confirmados`;
    $('lista').innerHTML = '';
    for (const m of ms) {
      const li = document.createElement('li');
      li.className = m.c ? 'si' : saltados.has(m.id) ? 'salto' : '';
      li.textContent = `${m.rol} · ${m.nombre}`;
      if (!m.c) { li.tabIndex = 0; li.onclick = () => { saltados.delete(m.id); siguiente(m); }; }
      $('lista').append(li);
    }
  }
  function siguiente(forzar) {
    actual = forzar || ms.find(m => !m.c && !saltados.has(m.id) && m.tp) || null;
    pin = ''; puntos(); $('aviso').textContent = '';
    $('turno').hidden = !actual; $('fin').hidden = !!actual;
    if (actual) { $('rol').textContent = actual.rol; $('quien').textContent = actual.nombre; if (!actual.tp) $('aviso').textContent = 'Esta persona no tiene PIN registrado.'; }
    pintar();
  }
  const puntos = () => $('puntos').querySelectorAll('i').forEach((p, i) => p.classList.toggle('lleno', i < pin.length));

  async function enviar() {
    ocupado = true;
    try {
      const r = await fetch(`/api/cuadrillas/${raiz.dataset.c}/confirmar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ miembro: actual.id, pin }) }).then(r => r.json());
      if (r.ok) { actual.c = true; siguiente(); }
      else { pin = ''; puntos(); $('aviso').textContent = r.msg; }
    } catch { pin = ''; puntos(); $('aviso').textContent = 'Sin conexión. Intente de nuevo.'; }
    ocupado = false;
  }
  function tecla(v) {
    if (!actual || ocupado) return;
    if (v === 'borrar') { pin = pin.slice(0, -1); puntos(); return; }
    if (v === 'saltar') { saltados.add(actual.id); siguiente(); return; }
    if (pin.length < 4) { pin += v; puntos(); $('aviso').textContent = ''; if (pin.length === 4) enviar(); }
  }
  $('teclado').onclick = e => { const b = e.target.closest('button'); if (b) tecla(b.dataset.n ?? b.dataset.x); };
  addEventListener('keydown', e => { if (/^\d$/.test(e.key)) tecla(e.key); else if (e.key === 'Backspace') tecla('borrar'); });
  siguiente();
})();
