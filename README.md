# Mis Finanzas — PWA de control financiero personal

Aplicación web instalable (PWA) para saber cuánto dinero **realmente** puedes gastar:

> **Dinero disponible = Saldo bancario − Deuda de tarjeta de crédito**

Funciona en iPhone (Safari), Samsung/Android (Chrome) y computadores. Sin cuentas, sin servidores, sin conexión a bancos: todo se guarda solo en el dispositivo.

---

## 1. Archivos del proyecto

```
index.html            Página principal
manifest.json         Configuración de instalación (nombre, iconos, colores)
service-worker.js     Funcionamiento sin conexión
.nojekyll             Indica a GitHub Pages que publique los archivos tal cual
css/styles.css        Diseño (modo claro y oscuro)
js/boot.js            Aplica el tema antes de pintar la página
js/finance.js         Lógica financiera (cálculos, validaciones)
js/storage.js         Guardado local, respaldos e importación
js/app.js             Interfaz
icons/                Iconos de la app (Android, iPhone, navegador)
tests/                Pruebas automáticas de los cálculos (opcional)
```

## 2. Cómo funciona la lógica financiera

| Operación            | Saldo bancario | Deuda tarjeta | Dinero disponible |
|----------------------|:--------------:|:-------------:|:-----------------:|
| Compra con débito    | − importe      | sin cambio    | − importe         |
| Compra con crédito   | sin cambio     | + importe     | − importe         |
| Pagar tarjeta        | − importe      | − importe     | sin cambio        |
| Ingreso              | + importe      | sin cambio    | + importe         |
| Devolución (débito)  | + importe      | sin cambio    | + importe         |
| Devolución (crédito) | sin cambio     | − importe     | + importe         |

Detalles importantes:

- **Los saldos nunca se guardan**: siempre se recalculan desde los saldos iniciales del mes + la lista de movimientos. Por eso editar o borrar cualquier movimiento deja todo cuadrado automáticamente.
- **Sin errores de redondeo**: los importes se guardan como números enteros en céntimos (1/100). En pesos chilenos solo se permiten pesos enteros.
- **Pagos de tarjeta**: no pueden superar la deuda pendiente. Tampoco se permite ninguna edición o borrado que deje la deuda en negativo.
- **Devoluciones**: se pueden vincular a la compra original (heredan su método y categoría; no se puede devolver más de lo comprado) o registrar sin vincular si la compra fue de un mes anterior.
- **Cambiar de moneda** no convierte nada: los valores se conservan y solo cambia el formato (€1.250,50 ↔ $1.250.500). Se pide confirmación.

## 3. Probarla en tu computador (opcional)

Los Service Workers necesitan un servidor (no funcionan abriendo el archivo con doble clic). Con Python instalado, en la carpeta del proyecto:

```
python3 -m http.server 8000
```

y abre `http://localhost:8000`.

Pruebas de cálculo (requiere Node.js): `node --test tests/finance.test.js`

## 4. Publicarla gratis en GitHub Pages

1. Entra en <https://github.com> con tu cuenta.
2. Arriba a la derecha: **+** → **New repository**.
   - *Repository name*: por ejemplo `finanzas` (aparecerá en el enlace).
   - Marca **Public** (GitHub Pages gratis requiere repositorio público; **tus datos financieros NO se suben**, solo el código de la app).
   - Pulsa **Create repository**.
3. En la página del repositorio, pulsa **uploading an existing file** (o **Add file → Upload files**).
4. Descomprime el .zip en tu computador y **arrastra el contenido de la carpeta** (index.html, manifest.json, service-worker.js, .nojekyll y las carpetas css, js, icons, tests). Importante: que `index.html` quede en la raíz del repositorio, no dentro de otra carpeta.
   - El archivo `.nojekyll` puede estar oculto en tu explorador; si no se sube, la app funciona igual.
5. Pulsa **Commit changes**.
6. Ve a **Settings → Pages**. En *Build and deployment* → *Source*: **Deploy from a branch**; *Branch*: **main** y carpeta **/ (root)** → **Save**.
7. Espera 1–2 minutos y recarga la página de ajustes: aparecerá el enlace, del tipo
   `https://TU-USUARIO.github.io/finanzas/` (siempre con HTTPS).

### Publicar una actualización
Si modificas archivos, abre `service-worker.js` y sube el número de `CACHE_VERSION` (por ejemplo `v1.0.1`). Al abrir la app, aparecerá el aviso **"Hay una versión nueva — Actualizar"**. Tus datos no se tocan.

## 5. Instalarla en el teléfono

**iPhone (Safari)**
1. Abre el enlace en **Safari** (no en Chrome ni dentro de WhatsApp/Instagram).
2. Toca **Compartir** (cuadrado con flecha hacia arriba) → **Agregar a inicio** → **Agregar**.
3. Abre la app **desde el icono** de la pantalla de inicio y configúrala ahí.

**Samsung / Android (Chrome)**
1. Abre el enlace en **Chrome**.
2. Toca **Instalar** en el aviso de la app, o menú **⋮** → **Instalar aplicación** / **Agregar a pantalla principal**.
   (En *Samsung Internet*: menú → **Añadir página a** → **Pantalla de inicio**.)

**Computador**: en Chrome o Edge, icono de instalar en la barra de direcciones.

## 6. Compartirla con familiares

Envíales el enlace (`https://TU-USUARIO.github.io/finanzas/`) y estas instrucciones de instalación. Cada persona tiene **sus propios datos en su propio teléfono**: nadie ve los saldos de nadie y no hay nada que configurar en GitHub.

## 7. Respaldos (¡importante!)

Como los datos solo existen en tu teléfono, si borras los datos del navegador, desinstalas la app o cambias de teléfono, se pierden. Haz respaldos periódicos (la app te lo recuerda cada dos semanas):

- **Exportar**: *Ajustes → Exportar respaldo (JSON)*. En iPhone se abre el menú de compartir → **Guardar en Archivos** (o iCloud Drive, correo, WhatsApp a ti mismo). En Android se guarda en *Descargas* o se comparte a Drive.
- **Restaurar**: *Ajustes → Importar respaldo* y elige el archivo .json. La app comprueba que el archivo sea válido antes de cargarlo y pide confirmación antes de reemplazar los datos actuales.
- **CSV para Excel**: *Ajustes → CSV mes actual / CSV todo*. Usa `;` como separador y coma decimal (formato español), listo para abrir con Excel.
- **Cambiar de teléfono**: exporta el respaldo en el antiguo, instala la app en el nuevo e importa el archivo (también desde la pantalla de bienvenida: *Restaurar desde un respaldo*).

## 8. Cierre mensual

*Mes → Cierre mensual / Nuevo mes*:
1. Muestra el resumen (ingresos, débito, crédito, pagos, deuda y saldo finales) con botones para exportar respaldo y CSV.
2. Pide el saldo bancario y la deuda con que empieza el nuevo mes (rellenados con los valores finales; ajústalos según tu banco). La deuda nueva **reemplaza** a la anterior, no se suma.
3. Tras confirmar, el mes se archiva en *Períodos anteriores* (consultable y exportable) y el nuevo empieza vacío.

Si te equivocaste al poner los saldos iniciales, usa *Mes → Saldos iniciales*.

## 9. Limitaciones de iOS y Android y cómo se resuelven

| Limitación | Solución aplicada |
|---|---|
| En iPhone, los datos de Safari y los de la app instalada son **independientes**. | La app avisa en la bienvenida: instálala primero y configúrala desde el icono. Si ya tienes datos en Safari, pásalos con un respaldo. |
| Safari puede borrar los datos de una **web** que no se visita en 7 días. | No afecta a la app instalada en la pantalla de inicio. Además, respaldos con recordatorio. |
| Android puede liberar espacio de sitios web. | La app solicita *almacenamiento persistente* (se ve en *Ajustes → Almacenamiento*). |
| En iOS no hay botón "Instalar" automático. | Instrucciones dentro de la app (aviso + Ajustes → Instalación). |
| Las descargas dentro de una app instalada en iOS son limitadas. | En móviles, los respaldos usan el menú **Compartir** del sistema (Guardar en Archivos, Drive, correo…). |
| El nombre bajo el icono lo fija `manifest.json`. | El nombre configurable en Ajustes cambia el título dentro de la app; para cambiar el del icono, edita `name`/`short_name` en `manifest.json` (y `apple-mobile-web-app-title` en `index.html`) y reinstala. |
| Los datos no se sincronizan entre dispositivos. | Es intencionado (privacidad). Para moverlos, usa exportar/importar. |

## 10. Privacidad

- Sin cuentas, contraseñas, publicidad ni rastreadores.
- No usa servicios externos ni APIs: la página tiene una política de seguridad (CSP) que **bloquea cualquier conexión a otros servidores**.
- El Service Worker solo guarda en caché los archivos de la app, nunca tus datos.
