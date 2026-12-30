# SIBA · Sistema de boletas de aplicación fitosanitaria

Reemplaza el libro de Excel SIBA v4. Con una sola carga de la bitácora salen, por cada número de boleta,
la **Orden de aplicación de insumos y fertilizantes (BPA-14)** y el **Listado de firmas de aplicadores**, con el mismo diseño del Excel.

Funciona **sin costo** con herramientas que la empresa ya tiene:

| Parte | Qué es | Dónde vive |
|---|---|---|
| **App de campo** | Página instalable en el teléfono del caporal. Funciona sin señal. | GitHub Pages (`docs/campo/`) |
| **Tablero** | Oficina: órdenes, grupos, bitácora, personal, firmas, impresión. | GitHub Pages (`docs/`) |
| **Servidor** | Google Apps Script pegado a una hoja de Google Sheets que hace de base de datos. Las firmas van a una carpeta privada de Drive. | Google Workspace (`apps-script/`) |

## Cómo funciona

1. **El caporal registra el grupo una sola vez por la mañana** (usuario *Caporal*: solo ingresa datos, no modifica).
   Toca el tipo de equipo (*Bombas de motor / Maruyama*, *Mochilas Matabi* o *Fertilización manual*)
   y el grupo aparece **igual que la última vez**, con las mismas personas y bombas. Solo quita a quien faltó o cambia una bomba, y guarda.
   En mochilas Matabi el caporal toca la modalidad: **Fumigación, Inyectada o Tronqueada** (cada una es un grupo aparte).
   En fertilización manual se omiten el mezclador y las bombas. El administrador también puede registrar o corregir un grupo.
2. **Cada persona confirma con su PIN o su carné QR.** Esa confirmación vale para **todas las aplicaciones del día con ese equipo**:
   su firma registrada aparece en cada boleta. Si alguien no confirma, su espacio se imprime en blanco para firmar a mano.
3. **La oficina carga la bitácora** (Excel con la hoja `BD_Bitacora` o con los mismos encabezados). El archivo se lee en la computadora;
   al servidor solo viajan los datos. Si no trae «No. Boleta», cada aplicación (misma fecha, pante y equipo) recibe su número.
   Volver a subir el mismo archivo no duplica. Cada orden se vincula sola con el grupo del **mismo día y tipo de equipo**; en Matabi también de la **misma modalidad**, que se lee de la columna *Trabajo* («Aplicación Inyectada», «Aplicación Tronqueada»; lo demás cuenta como fumigación).
4. **Imprimir**: en «Órdenes» se marcan una o varias y se imprime la orden, la boleta de aplicadores o ambas (o «Guardar como PDF»).

Roles: **Administrador** (todo), **Caporal** (solo la app de campo) y **Visor** (consulta órdenes y grupos, e imprime; no cambia nada).

## Campo sin señal

- La app guarda una copia de sí misma en el teléfono la primera vez que se abre con conexión (*service worker*).
  Después abre y funciona sin internet. Si la señal es tan débil que tarda más de 3.5 segundos, abre la copia guardada.
- **Regla clave: todo se guarda primero en el teléfono y después se intenta enviar.** El caporal nunca espera a la red.
- Cada registro tiene un **ID único creado en el teléfono**. Lo pendiente se envía al abrir la app, al volver la señal
  y cada 2 minutos. El servidor reconoce el ID: **reenviar nunca duplica**.
- Los PIN y carnés usados sin señal se verifican en el servidor al enviarse. Si alguno estaba mal, el caporal ve un aviso
  y esa persona queda sin confirmar, para que lo intente de nuevo.
- La sesión del caporal dura 60 días, para que no tenga que ingresar en campo.
- Para instalarla: abra el enlace de campo en el teléfono → menú del navegador → «Agregar a pantalla de inicio».

## Formas de confirmar a los aplicadores

- **PIN de 4 dígitos** en el teclado grande: el teléfono pasa de mano en mano y avanza solo a la siguiente persona.
- **Carné QR**: «Escanear carnés QR» abre la cámara y se escanean los carnés uno tras otro, en cualquier orden.
  Se imprimen en «Personal y firmas → Imprimir carnés QR» (8 por hoja carta, tamaño tarjeta; cartulina y plastificado).
  Si un carné se pierde, en la ficha de la persona use «Carné perdido: generar uno nuevo»: el anterior deja de funcionar.
  Sin señal, el teléfono reconoce el carné por una huella del código (no guarda el código) y el servidor lo verifica al enviarse.
- **Días pendientes**: al confirmar, la persona ve «También confirma: …» con los días anteriores (hasta 31) en que aparece sin confirmar.
  Todos quedan confirmados con un solo PIN o una sola lectura del carné.

## Días anteriores (registros que estaban en papel)

- En la app de campo, **«Día de la aplicación»** permite elegir cualquier fecha pasada; no hay botones extra.
- La oficina sube las bitácoras de esos días con sus fechas reales.
- En la boleta se imprime **solo la firma** de quien confirmó, sin fecha ni hora. El sistema guarda cuándo y cómo confirmó
  (PIN o carné), visible al abrir el grupo, por si un auditor lo solicita. Guarde las boletas de papel originales.

## Instalación (una sola vez, unos 20 minutos)

### 1. La planilla y el servidor (Google)

1. Con la cuenta de Google Workspace de la empresa, cree una hoja de cálculo nueva llamada **SIBA**.
2. En la hoja: **Extensiones → Apps Script**. Se abre el editor, ya unido a esa hoja.
3. Borre todo el texto del archivo `Código.gs` que trae el editor y pegue **todo** el contenido de
   [`instalar/SIBA-servidor.gs`](instalar/SIBA-servidor.gs) (el servidor completo en un solo archivo).
4. En **Configuración del proyecto** (engranaje), elija la zona horaria **(GMT-06:00) Hora de Centroamérica / Guatemala**.
5. Guarde, vuelva a la hoja y recárguela. Aparece el menú **SIBA → 1. Instalar / crear administrador**.
   Google pide autorizar el script (Sheets y Drive) la primera vez. Escriba la contraseña del usuario `admin`.
   Se crean las hojas (Usuarios, Personas, Firmas, Cuadrillas, Ordenes, Items…) y la carpeta privada «SIBA Firmas» en su Drive.
6. En el editor: **Implementar → Nueva implementación → Aplicación web**.
   *Ejecutar como*: **Yo**. *Quién tiene acceso*: **Cualquier persona**. Implementar y **copie la URL** (termina en `/exec`).
   «Cualquier persona» solo permite *llamar* al servidor: todo, salvo el ingreso, exige un usuario y contraseña de SIBA.

### 2. Las páginas (GitHub Pages)

1. En el repositorio, edite `docs/config.js` y pegue la URL del paso anterior en `api`.
2. En GitHub: **Settings → Pages → Build and deployment**: *Deploy from a branch*, rama `main`, carpeta **`/docs`**. Guardar.
3. En uno o dos minutos el sistema queda en `https://<usuario>.github.io/siba/` (tablero) y `.../siba/campo/` (app de campo).

> GitHub Pages es gratis en repositorios **públicos**. En uno privado necesita un plan de pago de GitHub.
> El código no contiene datos: el personal, las firmas, las boletas y las contraseñas viven solo en su Google Sheets y Drive.

### 3. Primeros pasos

1. Ingrese al tablero con `admin`.
2. **Pantes**: agregue cada pante con su área en manzanas, uno por uno o pegando varios a la vez desde Excel (código y área).
   **Personal y firmas → Agregar varias personas**: pegue los nombres (y el puesto si quiere), uno por renglón.
   *(Atajo opcional: «Cargar bitácora → Catálogos de SIBA v4» trae los pantes y el personal del Excel anterior.)*
3. **Personal y firmas**: asigne a cada persona su PIN (que lo elija en privado), suba las firmas e imprima los carnés.
4. **Usuarios**: cree un usuario *Caporal* para cada caporal, vinculado con su persona, y si quiere usuarios *Visor* para consulta.
5. **Ajustes**: revise los textos de empresa, cultivo y versión del formato.
6. En el teléfono de cada caporal: abra `.../siba/campo/`, ingrese una vez con señal y agréguela a la pantalla de inicio.

## Actualizar a una versión nueva

- **Páginas**: basta con subir los cambios a GitHub; los teléfonos toman la versión nueva la próxima vez que abren la app con señal.
- **Servidor**: reemplace el texto del editor con el nuevo `instalar/SIBA-servidor.gs` y vaya a **Implementar → Gestionar implementaciones → Editar (lápiz) →
  Versión: Nueva versión → Implementar**. Así la URL no cambia y no hay que tocar `config.js`.

## Respaldos

- La planilla guarda su propio historial: **Archivo → Historial de versiones**. Las firmas están en la carpeta «SIBA Firmas» de Drive.
- Para una copia fija (por ejemplo, cada mes): **Archivo → Hacer una copia**, o **Descargar → Microsoft Excel**.
- No edite la planilla a mano mientras se usa el sistema; si lo hace, no cambie los encabezados ni el orden de las columnas.

## Guía para digitalizar las firmas con buena calidad

- Firma en **hoja blanca lisa** (sin rayas), con **bolígrafo negro o azul de punta media** o un marcador fino. Nada de lápiz.
- Firma de tamaño normal, dejando margen alrededor. Varias personas pueden firmar en una misma hoja, separadas, y luego recortar.
- **Escáner**: 300 ppp, en color o escala de grises, guardar como PNG o JPG.
- **Celular**: con buena luz natural y sin sombra, cámara paralela a la hoja, la firma llenando la mayor parte de la foto.
  Las apps de escaneo (Microsoft Lens, Adobe Scan, el escáner de Notas en iPhone) dan muy buen resultado.
- El sistema **quita el fondo, recorta el sobrante y deja la tinta nítida**. En la ficha de cada persona hay una vista previa
  con un control de «Sensibilidad» para ajustar si la firma sale muy gruesa o muy débil.
- **En lote**: en «Personal y firmas → Subir varias firmas a la vez», nombre cada archivo con el nombre completo tal como está
  en el sistema y un número, por ejemplo `Juan Pérez 1.jpg` y `Juan Pérez 2.jpg`.

## Seguridad

- Contraseñas y PIN guardados como *hash* con un secreto que vive en las propiedades del script, no en la planilla:
  ver la planilla no permite deducirlos. Bloqueo de 10 minutos tras 5 intentos fallidos.
- Sesión con token firmado: 12 horas para administradores, 30 días para visores y 60 días para caporales.
  Desactivar un usuario o cambiar su contraseña cierra sus sesiones en todos los teléfonos.
- Cada acción revisa el rol. El caporal solo ve sus grupos y no puede modificarlas.
- La carpeta de firmas es privada: las imágenes solo salen por el servidor, a usuarios con sesión.
- Un bloqueo (`LockService`) evita que dos envíos simultáneos se pisen. Cada acción importante queda en la hoja `Registro`.

## Desarrollo y pruebas

Con Node.js 18 o más reciente, sin instalar nada más:

```bash
npm run dev
```

Abre el sistema en `http://localhost:8080` con una **simulación local de Apps Script** (`dev/gas.js`) que ejecuta los mismos `.gs`.
Usuario `admin`, contraseña `admin12345`. Los datos de prueba quedan en `dev/datos.json` (no se sube a GitHub).

```bash
npm test
```

Prueba el servidor: reenvíos sin duplicar, PIN y carnés, días pendientes, bitácora, límites de la hoja y sesiones.

## Estructura

```
instalar/SIBA-servidor.gs  servidor completo en un solo archivo, para pegar (npm run unir)
apps-script/   servidor por partes (se edita aquí)
  Codigo.gs      acciones, permisos por rol, ajustes e instalación
  Tablas.gs      hojas de la planilla como tablas
  Seguridad.gs   contraseñas, PIN, tokens, bloqueo por intentos
  Campo.gs       grupos de trabajo, envío desde el teléfono y confirmaciones
  Ordenes.gs     órdenes, carga de la bitácora y datos para imprimir
  Personal.gs    personal, firmas en Drive, carnés QR y usuarios
docs/          páginas (GitHub Pages)
  index.html, tablero.js   tablero de la oficina
  campo/                   app de campo (funciona sin señal)
  imprimir.html, hojas.js  hojas BPA-14 y listado de firmas
  carnes.html              carnés QR
  bitacora.js              lectura del Excel en el navegador
  config.js                URL del servidor
dev/           simulación local de Apps Script y pruebas
```
