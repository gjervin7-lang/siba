// Formulario de cuadrilla: filas de aplicadores y modo "fertilización manual" (sin mezclador ni bombas)
(() => {
  const f = document.getElementById('fc');
  if (!f) return;
  const filas = document.getElementById('filas'), tpl = document.getElementById('tpl');
  const modo = () => {
    const manual = f.querySelector('[name=tipo]:checked')?.value === 'manual';
    f.classList.toggle('manual', manual);
    f.querySelectorAll('.sin-manual input, .sin-manual select').forEach(e => (e.disabled = manual));
  };
  f.addEventListener('change', e => {
    if (e.target.name !== 'tipo') return;
    // Cuadrilla nueva: al elegir el equipo se precarga la última cuadrilla de ese tipo
    if (f.getAttribute('action') === '/cuadrillas' && !f.dataset.tocado) {
      location.href = '/cuadrillas/nueva?tipo=' + e.target.value + '&fecha=' + document.getElementById('fecha').value;
      return;
    }
    modo();
  });
  f.addEventListener('input', e => { if (e.target.name !== 'tipo' && e.target.id !== 'fecha') f.dataset.tocado = '1'; });
  document.getElementById('add').onclick = () => {
    filas.append(tpl.content.cloneNode(true));
    modo();
    const ult = filas.lastElementChild;
    (ult.querySelector('input:not([disabled])') || ult.querySelector('select')).focus();
  };
  filas.addEventListener('click', e => {
    const b = e.target.closest('.quitar');
    if (!b) return;
    if (filas.children.length > 1) b.closest('.fila').remove();
    else b.closest('.fila').querySelectorAll('input,select').forEach(x => (x.value = ''));
  });
  // Sugiere el siguiente número de bomba
  filas.addEventListener('focusin', e => {
    if (e.target.name !== 'bomba[]' || e.target.value) return;
    const usados = [...filas.querySelectorAll('[name="bomba[]"]')].map(i => +i.value).filter(Boolean);
    e.target.placeholder = String(usados.length ? Math.max(...usados) + 1 : 1);
  });
  modo();
})();
