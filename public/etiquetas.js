// En pantallas angostas, cada celda de una tabla .stack muestra el nombre de su columna
for (const c of document.querySelectorAll('.stack td')) {
  let i = 0, p = c;
  while ((p = p.previousElementSibling)) i += p.colSpan;
  c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || '';
}
