# SIBA · Sistema de boletas de aplicación fitosanitaria

Aplicación web que reemplaza el libro de Excel SIBA v4. Con una sola carga de la bitácora salen, por cada número de boleta,
la **Orden de aplicación de insumos y fertilizantes (BPA-14)** y el **Listado de firmas de aplicadores**, con el mismo diseño del Excel.

## Cómo funciona

1. **El caporal registra la cuadrilla una sola vez por la mañana** (usuario *Caporal*: solo ingresa datos, no modifica).
   En su pantalla de inicio toca el tipo de equipo (*Bombas de motor / Maruyama*, *Mochilas Matabi* o *Fertilización manual*)
   y la cuadrilla aparece **igual que la última vez**, con las mismas personas y bombas. Solo quita a quien faltó o cambia una bomba, y guarda.
   La primera vez se llena completa. En fertilización manual se omiten el mezclador y las bombas.
   El administrador también puede registrar o corregir una cuadrilla en cualquier momento.
2. **Cada persona confirma con su PIN** en una pantalla con teclado grande: el celular pasa de mano en mano y avanza solo a la siguiente persona.
   Esa confirmación vale para **todas las aplicaciones del día con ese equipo**: su firma registrada aparece en cada boleta, sin volver a digitar nada.
   Si alguien no confirma, su espacio se imprime en blanco para firmar a mano.
3. **El administrador carga la bitácora** (archivo de Excel con la hoja `BD_Bitacora` o con los mismos encabezados).
   Si la bitácora no trae «No. Boleta», el sistema numera cada aplicación (misma fecha, pante y equipo) de forma consecutiva.
   Volver a subir el mismo archivo no duplica órdenes. Cada orden se vincula sola con la cuadrilla del **mismo día y tipo de equipo**.
   Si hay dos cuadrillas iguales ese día, o el equipo no se reconoce, se vincula a mano desde la orden.
4. **Imprimir**: en «Órdenes» se marcan una o varias y se imprime la orden, la boleta de aplicadores o ambas.
   Para PDF, elija «Guardar como PDF» en el diálogo de impresión.

## Campo sin señal

El caporal usa la página **/campo** (es su pantalla de inicio). Se puede agregar a la pantalla del teléfono como una app
(menú del navegador → «Agregar a pantalla de inicio»).

- Después de abrirla **una vez con conexión**, funciona sin señal: el personal y las cuadrillas quedan guardados en el teléfono.
- Lo que se registra o confirma sin señal queda **pendiente en el teléfono** (arriba se ve «Sin señal · N pendientes»)
  y se envía solo cuando vuelve la conexión. Enviarlo dos veces no duplica nada.
- Los PIN escritos sin señal se verifican en el servidor al enviarse. Si alguno estaba mal, el caporal ve un aviso y
  esa persona queda sin confirmar, para que lo intente de nuevo.
- La sesión del caporal dura 30 días en su teléfono, para que no tenga que ingresar en campo.
- Requiere HTTPS en el servidor (el modo sin señal de los navegadores solo funciona con HTTPS o en `localhost`).

## Días anteriores (registros que estaban en papel)

- En la pantalla de campo, el campo **«Día de la aplicación»** permite elegir cualquier fecha pasada; no hay botones extra.
- La oficina sube las bitácoras de esos días en «Cargar bitácora», con sus fechas reales.
- **Hora de la firma:** si la persona confirma el mismo día de la aplicación, la boleta muestra solo la firma, sin hora.
  Si confirma otro día (por ejemplo, al pasar al sistema un registro que estaba en papel), junto a la firma se imprime
  «conf. dd/mm/aaaa» con la fecha real. Así la boleta no aparenta haberse firmado un día en que no se firmó.
  Las boletas de papel originales, ya firmadas, son el respaldo de esos días: guárdelas.

## Instalación

Requiere **Node.js 22.13 o más reciente** (la base de datos SQLite viene incluida en Node).

```bash
npm install
```

```bash
npm run iniciar -- --admin admin --clave "UnaClaveSegura" --excel "ruta/SIBA_v4.xlsm"
```

```bash
npm start
```

Abra `http://localhost:3000`. El primer comando crea el administrador e importa los pantes y el personal del Excel.
Las boletas anteriores **no** se migran: el sistema empieza desde cero (si algún día las necesita, agregue `--con-boletas`).
La base de datos queda en `data/siba.db`: respáldela con frecuencia (es un solo archivo).

Variables opcionales: `PORT` (puerto, por defecto 3000) y `SIBA_DB` (ruta de la base de datos).

Para que los caporales entren desde el celular, el sistema debe estar en un servidor con dirección pública y **HTTPS**
(por ejemplo, un VPS pequeño o Railway/Render con disco persistente).

## Primeros pasos después de instalar

1. **Personal y firmas**: revise la lista de personas, agregue las que falten y asigne a cada una su PIN (que lo elija en privado).
2. **Firmas**: suba las firmas (ver la guía abajo). Si una persona tiene dos, elija con «Usar esta» la que aparecerá en las boletas.
3. **Usuarios**: cree un usuario *Caporal* para cada caporal y vincúlelo con su persona.
4. **Ajustes**: revise los textos de empresa, cultivo y versión del formato.

## Guía para digitalizar las firmas con buena calidad

- Firma en **hoja blanca lisa** (sin rayas), con **bolígrafo negro o azul de punta media** o un marcador fino. Nada de lápiz.
- Firma de tamaño normal, dejando margen alrededor. Varias personas pueden firmar en una misma hoja, separadas, y luego recortar.
- **Escáner**: 300 ppp, en color o escala de grises, guardar como PNG o JPG.
- **Celular**: con buena luz natural y sin sombra de la mano o del teléfono, cámara paralela a la hoja, la firma llenando
  la mayor parte de la foto. Las apps de escaneo (Microsoft Lens, Adobe Scan, el escáner de Notas en iPhone) dan muy buen resultado.
- El sistema **quita el fondo, recorta el sobrante y deja la tinta nítida**. En la ficha de cada persona hay una vista previa
  con un control de «Sensibilidad» para ajustar si la firma sale muy gruesa o muy débil.
- **En lote**: en «Personal y firmas → Subir varias firmas a la vez», nombre cada archivo con el nombre completo tal como está
  en el sistema y un número, por ejemplo `Juan Pérez 1.jpg` y `Juan Pérez 2.jpg`.

## Seguridad

- Contraseñas y PIN guardados con *scrypt*; sesiones de 12 horas; bloqueo de 10 minutos tras 5 intentos fallidos.
- El caporal solo ve sus cuadrillas de los últimos 7 días y no puede modificarlas.
- Cada acción importante (cargas, confirmaciones, impresiones, cambios) queda en la tabla `registro`.

## Estructura

```
src/server.js    pantallas y permisos
src/db.js        esquema de la base de datos y vínculo automático orden ↔ cuadrilla
src/importar.js  lectura de la bitácora y catálogos de Excel
src/imprimir.js  hojas de impresión (BPA-14 y listado de firmas)
public/          estilos, imágenes del formato, limpieza de firmas
scripts/iniciar.js  crear administrador e importar SIBA v4
```
