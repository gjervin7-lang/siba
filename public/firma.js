// Limpia una foto o escaneo de firma: quita el fondo, deja la tinta y recorta el espacio sobrante.
(() => {
  const leer = file => new Promise((ok, mal) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => mal(new Error('No se pudo abrir la imagen'));
    img.src = URL.createObjectURL(file);
  });

  function limpiar(img, umbral = 170) {
    const max = 1800, k = Math.min(1, max / Math.max(img.width, img.height));
    const w = Math.round(img.width * k), hgt = Math.round(img.height * k);
    const c = document.createElement('canvas'); c.width = w; c.height = hgt;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0, w, hgt);
    const d = x.getImageData(0, 0, w, hgt), p = d.data;
    const filas = new Uint32Array(hgt), cols = new Uint32Array(w);
    for (let i = 0; i < w * hgt; i++) {
      const r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2];
      const L = 0.299 * r + 0.587 * g + 0.114 * b;
      let a = L < umbral ? Math.min(1, (umbral - L) / (umbral * 0.45)) : 0;
      // tinta oscura uniforme (negro azulado si la tinta es azul)
      const azul = b > r + 25 && b > g + 10;
      p[i * 4] = azul ? 20 : 15; p[i * 4 + 1] = azul ? 35 : 15; p[i * 4 + 2] = azul ? 110 : 20;
      p[i * 4 + 3] = Math.round(a * 255);
      if (a > 0.35) { filas[(i / w) | 0]++; cols[i % w]++; }
    }
    x.putImageData(d, 0, 0);
    // recorte: ignora filas o columnas con muy pocos puntos (manchas o polvo)
    const minF = Math.max(2, w * 0.002), minC = Math.max(2, hgt * 0.004);
    let t = 0, bo = hgt - 1, l = 0, ri = w - 1;
    while (t < hgt && filas[t] < minF) t++;
    while (bo > t && filas[bo] < minF) bo--;
    while (l < w && cols[l] < minC) l++;
    while (ri > l && cols[ri] < minC) ri--;
    if (t >= bo || l >= ri) throw new Error('No se encontró la firma. Pruebe con otra sensibilidad.');
    const m = 12; t = Math.max(0, t - m); l = Math.max(0, l - m); bo = Math.min(hgt - 1, bo + m); ri = Math.min(w - 1, ri + m);
    const cw = ri - l + 1, ch = bo - t + 1, s = Math.min(1, 900 / cw, 300 / ch);
    const o = document.createElement('canvas'); o.width = Math.round(cw * s); o.height = Math.round(ch * s);
    const ox = o.getContext('2d'); ox.imageSmoothingQuality = 'high';
    ox.drawImage(c, l, t, cw, ch, 0, 0, o.width, o.height);
    return o;
  }

  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());

  // Una firma, con vista previa
  const inp = document.getElementById('archivo-firma');
  if (inp) {
    let img = null, out = null;
    const cv = document.getElementById('cv-previa'), um = document.getElementById('umbral');
    const pintar = () => {
      try {
        out = limpiar(img, +um.value);
        cv.width = out.width; cv.height = out.height; cv.getContext('2d').drawImage(out, 0, 0);
      } catch (e) { out = null; alert(e.message); }
    };
    inp.onchange = async () => { if (!inp.files[0]) return; img = await leer(inp.files[0]); document.getElementById('previa').hidden = false; pintar(); };
    um.oninput = () => img && pintar();
    document.getElementById('guardar-firma').onclick = async () => {
      if (!out) return;
      const r = await post(`/api/personas/${inp.dataset.persona}/firmas`, { png: out.toDataURL('image/png') });
      if (r.ok) location.href = location.pathname + '?ok=' + encodeURIComponent('Firma guardada.');
      else alert(r.error);
    };
  }

  // Varias firmas: el nombre del archivo indica la persona
  const lote = document.getElementById('lote');
  if (lote) lote.onchange = async () => {
    const res = document.getElementById('res'); res.innerHTML = '';
    for (const f of lote.files) {
      const fila = document.createElement('div'); fila.className = 'lote-f'; res.append(fila);
      const nombre = document.createElement('b'); nombre.textContent = f.name; fila.append(nombre);
      const est = document.createElement('span'); fila.append(est);
      try {
        const o = limpiar(await leer(f));
        const im = new Image(); im.src = o.toDataURL('image/png'); fila.prepend(im);
        const r = await post('/api/firmas/lote', { nombre: f.name, png: im.src });
        est.textContent = r.ok ? 'Guardada para ' + r.persona : r.error;
        est.className = 'pill ' + (r.ok ? 'p-ok' : 'p-a');
      } catch (e) { est.textContent = e.message; est.className = 'pill p-a'; }
    }
  };
})();
