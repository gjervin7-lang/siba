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
  f.addEventListener('change', e => { if (e.target.name === 'tipo') modo(); });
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
