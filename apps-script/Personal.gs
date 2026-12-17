// Personal, firmas (imágenes en una carpeta privada de Drive), carnés QR y usuarios.

function listarPersonal() {
  var nf = {};
  leer('Firmas').forEach(function (f) { nf[f.persona_id] = (nf[f.persona_id] || 0) + 1; });
  var ps = leer('Personas').map(function (p) {
    return { id: p.id, nombre: p.nombre, puesto: p.puesto, activo: p.activo, tiene_pin: !!p.pin_hash, firmas: nf[p.id] || 0 };
  }).sort(function (a, b) { return (b.activo - a.activo) || a.nombre.localeCompare(b.nombre, 'es'); });
  var firmas = leer('Firmas').map(function (f) { return { id: f.id, persona_id: f.persona_id, principal: f.principal, creado: f.creado }; });
  return { personas: ps, firmas: firmas };
}

function normalizar(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function guardarPersona(u, p) {
  var nombre = String(p.nombre || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  var puesto = PUESTOS.indexOf(p.puesto) >= 0 ? p.puesto : 'Aplicador';
  var pin = String(p.pin || '');
  if (!nombre) throw new Error('Escriba el nombre.');
  if (pin && !/^\d{4}$/.test(pin)) throw new Error('El PIN debe tener 4 dígitos.');
  var repetido = leer('Personas').some(function (x) { return normalizar(x.nombre) === normalizar(nombre) && x.id !== Number(p.id); });
  if (repetido) throw new Error('Ya existe otra persona con ese nombre.');
  var per;
  if (p.id) {
    per = buscar('Personas', 'id', Number(p.id));
    if (!per) throw new Error('Persona no encontrada.');
    per.nombre = nombre; per.puesto = puesto; per.activo = p.activo === 0 || p.activo === '0' ? 0 : 1;
    if (pin) per.pin_hash = hashPin(pin);
    actualizar('Personas', per);
  } else {
    per = { id: siguienteId('Personas'), nombre: nombre, puesto: puesto, pin_hash: pin ? hashPin(pin) : '', qr_token: nuevoQr(), activo: 1 };
    insertar('Personas', [per]);
  }
  registrar(u, p.id ? 'editar persona' : 'agregar persona', per.id + (pin ? ' (PIN cambiado)' : ''));
  return { id: per.id };
}

function qrNuevo(u, p) {
  var per = buscar('Personas', 'id', Number(p.id));
  if (!per) throw new Error('Persona no encontrada.');
  per.qr_token = nuevoQr();
  actualizar('Personas', per);
  registrar(u, 'reemplazar carné QR', String(per.id));
  return {};
}

// El código va en el carné impreso. Solo el administrador lo pide, para imprimir.
function datosCarnes(u, p) {
  var ids = (p.ids || []).map(Number);
  var ps = leer('Personas').filter(function (x) { return x.activo && (!ids.length || ids.indexOf(x.id) >= 0); })
    .sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
  ps.forEach(function (x) { if (!x.qr_token) { x.qr_token = nuevoQr(); actualizar('Personas', x); } });
  registrar(u, 'imprimir carnés', ps.map(function (x) { return x.id; }).join(','));
  return { config: config(), carnes: ps.map(function (x) { return { id: x.id, nombre: x.nombre, puesto: x.puesto, qr: 'SIBA:' + x.qr_token }; }) };
}

// Catálogos de SIBA v4 leídos en el navegador: pantes y nombres del personal
function importarCatalogos(u, p) {
  var res = { pantes: 0, personas: 0 }, pantes = leer('Pantes');
  (p.pantes || []).forEach(function (x) {
    var cod = String(x.codigo || '').trim();
    if (!cod) return;
    var ya = null;
    pantes.forEach(function (q) { if (q.codigo === cod) ya = q; });
    if (ya) { ya.area = x.area; ya.empresa = x.empresa || ''; actualizar('Pantes', ya); }
    else insertar('Pantes', [{ codigo: cod, area: x.area, empresa: x.empresa || '' }]);
    res.pantes++;
  });
  var existentes = {};
  leer('Personas').forEach(function (x) { existentes[normalizar(x.nombre)] = true; });
  var nuevas = [], id = siguienteId('Personas');
  (p.personas || []).forEach(function (x) {
    var n = String(x.nombre || '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!n || existentes[normalizar(n)]) return;
    existentes[normalizar(n)] = true;
    nuevas.push({ id: id++, nombre: n, puesto: PUESTOS.indexOf(x.puesto) >= 0 ? x.puesto : 'Aplicador', pin_hash: '', qr_token: nuevoQr(), activo: 1 });
  });
  insertar('Personas', nuevas);
  res.personas = nuevas.length;
  registrar(u, 'cargar catálogos', JSON.stringify(res));
  return res;
}

// ---------- Pantes ----------
function listarPantes() {
  var usados = {};
  leer('Ordenes').forEach(function (o) { usados[o.pante] = (usados[o.pante] || 0) + 1; });
  return { pantes: leer('Pantes').map(function (x) { return { codigo: x.codigo, area: x.area, empresa: x.empresa, ordenes: usados[x.codigo] || 0 }; })
    .sort(function (a, b) { return a.codigo.localeCompare(b.codigo, 'es', { numeric: true }); }) };
}

// p.original: código anterior (si se está corrigiendo un pante que ya existe)
function guardarPante(u, p) {
  var codigo = String(p.codigo || '').trim().slice(0, 20), area = p.area === '' || p.area === null || p.area === undefined ? null : Number(p.area);
  if (!codigo) throw new Error('Escriba el código del pante.');
  if (area !== null && (isNaN(area) || area < 0)) throw new Error('El área debe ser un número (manzanas).');
  var original = p.original ? buscar('Pantes', 'codigo', String(p.original)) : null, otro = buscar('Pantes', 'codigo', codigo);
  if (otro && otro !== original) throw new Error('Ya existe el pante ' + codigo + '.');
  var datos = { codigo: codigo, area: area, empresa: String(p.empresa || '').trim().slice(0, 80) };
  if (original) { original.codigo = datos.codigo; original.area = datos.area; original.empresa = datos.empresa; actualizar('Pantes', original); }
  else insertar('Pantes', [datos]);
  registrar(u, original ? 'editar pante' : 'agregar pante', codigo);
  return {};
}

function eliminarPante(u, p) {
  var x = buscar('Pantes', 'codigo', String(p.codigo));
  if (!x) throw new Error('Pante no encontrado.');
  borrar('Pantes', x);
  registrar(u, 'eliminar pante', x.codigo);
  return {};
}

// ---------- Firmas ----------
function carpetaFirmas_() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('CARPETA_FIRMAS');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* se borró: se crea otra */ } }
  var f = DriveApp.createFolder('SIBA Firmas (privado)');
  props.setProperty('CARPETA_FIRMAS', f.getId());
  return f;
}

function firmaPrincipalDe_(personaId) {
  var mejor = null;
  leer('Firmas').forEach(function (f) {
    if (f.persona_id !== personaId) return;
    if (!mejor || (f.principal && !mejor.principal) || (f.principal === mejor.principal && f.id > mejor.id)) mejor = f;
  });
  return mejor;
}

function pngDe_(dataUrl) {
  var m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('Imagen inválida.');
  var b = Utilities.base64Decode(m[1]);
  if (b.length > 1.5 * 1024 * 1024 || b[0] !== -119 || b[1] !== 80 || b[2] !== 78 || b[3] !== 71) throw new Error('Imagen inválida.');
  return b;
}

// p.persona_id, o p.archivo con el nombre del archivo ("Nombre Apellido 1.jpg") para subir en lote
function subirFirma(u, p) {
  var per = null;
  if (p.persona_id) per = buscar('Personas', 'id', Number(p.persona_id));
  else if (p.archivo) {
    var base = normalizar(String(p.archivo).replace(/\.[a-z0-9]+$/i, '').replace(/[\s_-]*\(?\d+\)?$/, '').replace(/[_-]+/g, ' '));
    leer('Personas').forEach(function (x) { if (normalizar(x.nombre) === base) per = x; });
    if (!per) throw new Error('No hay una persona con ese nombre.');
  }
  if (!per) throw new Error('Persona no encontrada.');
  var bytes = pngDe_(p.png), id = siguienteId('Firmas');
  var archivo = carpetaFirmas_().createFile(Utilities.newBlob(bytes, 'image/png', 'firma-' + per.id + '-' + id + '.png'));
  var tiene = leer('Firmas').some(function (f) { return f.persona_id === per.id; });
  insertar('Firmas', [{ id: id, persona_id: per.id, archivo_id: archivo.getId(), principal: tiene ? 0 : 1, creado: ahora() }]);
  registrar(u, 'subir firma', 'persona ' + per.id + (p.archivo ? ' (lote)' : ''));
  return { id: id, persona: per.nombre };
}

function firmaPrincipal(u, p) {
  var f = buscar('Firmas', 'id', Number(p.id));
  if (!f) throw new Error('Firma no encontrada.');
  leer('Firmas').forEach(function (x) {
    if (x.persona_id !== f.persona_id) return;
    var v = x.id === f.id ? 1 : 0;
    if (x.principal !== v) { x.principal = v; actualizar('Firmas', x); }
  });
  return {};
}

function eliminarFirma(u, p) {
  var f = buscar('Firmas', 'id', Number(p.id));
  if (!f) throw new Error('Firma no encontrada.');
  var usada = leer('Cuadrillas').some(function (c) { return c.miembros.some(function (m) { return m.firma_id === f.id && m.confirmado_en; }); });
  if (usada) throw new Error('Esta firma ya aparece en boletas confirmadas; no se puede eliminar.');
  try { DriveApp.getFileById(f.archivo_id).setTrashed(true); } catch (e) { /* ya no estaba */ }
  var persona = f.persona_id, eraPrincipal = f.principal;
  borrar('Firmas', f);
  if (eraPrincipal) { var otra = firmaPrincipalDe_(persona); if (otra) { otra.principal = 1; actualizar('Firmas', otra); } }
  registrar(u, 'eliminar firma', String(p.id));
  return {};
}

// Imágenes en base64 (data URL). Se guardan 6 horas en la caché del script para no leer Drive cada vez.
function imagenesFirmas_(ids) {
  var cache = CacheService.getScriptCache(), out = {};
  ids.forEach(function (id) {
    var k = 'firma:' + id, v = cache.get(k);
    if (!v) {
      var f = buscar('Firmas', 'id', id);
      if (!f) return;
      try { v = 'data:image/png;base64,' + Utilities.base64Encode(DriveApp.getFileById(f.archivo_id).getBlob().getBytes()); }
      catch (e) { return; }
      if (v.length < 95000) cache.put(k, v, 21600);
    }
    out[id] = v;
  });
  return out;
}
function verFirmas(u, p) { return { firmas: imagenesFirmas_((p.ids || []).slice(0, 200).map(Number)) }; }

// ---------- Usuarios ----------
var ROLES = { admin: 'Administrador', caporal: 'Caporal (solo ingreso de cuadrillas)', visor: 'Visor (solo consulta)' };

function listarUsuarios() {
  var ps = nombresPersonas_();
  return {
    roles: ROLES,
    personas: personasActivas_().map(function (p) { return { id: p.id, nombre: p.nombre }; }),
    usuarios: leer('Usuarios').map(function (x) {
      return { id: x.id, usuario: x.usuario, nombre: x.nombre, rol: x.rol, activo: x.activo, persona_id: x.persona_id, persona: x.persona_id && ps[x.persona_id] ? ps[x.persona_id].nombre : '' };
    })
  };
}

function guardarUsuario(u, p) {
  var clave = String(p.clave || '');
  if (clave && clave.length < 8) throw new Error('La contraseña debe tener al menos 8 caracteres.');
  if (p.id) {
    var x = buscar('Usuarios', 'id', Number(p.id));
    if (!x) throw new Error('Usuario no encontrado.');
    if (p.activo !== undefined) {
      if (x.id === u.id && !Number(p.activo)) throw new Error('No puede desactivar su propio usuario.');
      x.activo = Number(p.activo) ? 1 : 0;
    }
    if (clave) x.pass_hash = hashClave(clave);
    if (p.persona_id !== undefined) x.persona_id = p.persona_id ? Number(p.persona_id) : null;
    x.version = (x.version || 0) + 1; // cierra las sesiones abiertas de ese usuario
    actualizar('Usuarios', x);
    registrar(u, 'editar usuario', String(x.id));
    return { id: x.id };
  }
  var usuario = String(p.usuario || '').trim();
  if (!/^[A-Za-z0-9._-]{3,30}$/.test(usuario) || !p.nombre || !ROLES[p.rol] || !clave)
    throw new Error('Revise los datos: usuario de 3 a 30 letras o números, y contraseña de al menos 8 caracteres.');
  if (leer('Usuarios').some(function (y) { return String(y.usuario).toLowerCase() === usuario.toLowerCase(); })) throw new Error('Ese usuario ya existe.');
  var n = { id: siguienteId('Usuarios'), usuario: usuario, nombre: String(p.nombre).slice(0, 80), rol: p.rol, pass_hash: hashClave(clave),
    persona_id: p.persona_id ? Number(p.persona_id) : null, activo: 1, version: 0 };
  insertar('Usuarios', [n]);
  registrar(u, 'crear usuario', usuario);
  return { id: n.id };
}
