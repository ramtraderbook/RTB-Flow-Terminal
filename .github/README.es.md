# RTB Flow Terminal

[English](README.md) | Español

**Un terminal gratuito y de código abierto para leer libros de órdenes y flujo de órdenes de cripto. Corre en tu propio equipo, sin cuenta, sin claves de exchange y sin enviar órdenes.**

![RTB Flow Terminal en un gráfico de BTC/USDT perpetuo de 1 hora: mapa de calor de liquidez con velas, bandas de VWAP y barras de volumen, niveles de liquidación, la cinta (Tape) a la izquierda y la columna Profile (libro de órdenes por precio) a la derecha, con Data: Server en la barra inferior](../docs/rtb/images/workbench.png)

*Gráfico de BTC/USDT perpetuo de 1 hora en la vista en vivo: mapa de calor de liquidez con velas, bandas de VWAP y barras de volumen (Volume · 1h); a la derecha, la columna de niveles de liquidación y la columna Profile (el libro de órdenes por precio); a la izquierda, la cinta (Tape, "Each order"); y la barra inferior con **Data: Server** y 11 de 11 mercados en vivo.*

## Qué es

Es una página de navegador que se alimenta de datos públicos de los exchanges. Mientras está encendido, un pequeño servidor local te graba Bitcoin; las demás monedas las lee directamente el navegador.

- Un **mapa de calor (heatmap)** es un mapa de colores de órdenes pendientes en el libro: cada fila de precio se colorea según cuánta liquidez de compra y venta hay ahí, a lo largo del tiempo.
- Un **footprint** muestra, para cada vela, cuánto se vendió y se compró en cada fila de precio dentro de esa vela.

Es un fork de [LiquidityMapperFast](https://github.com/Karlheinzniebuhr/LiquidityMapperFast) de Karl (MIT). Todo lo de la página original sigue aquí: mapa de calor, libro de órdenes, columna de flujo y cinta, VWAP, perfil de volumen, TPO, niveles clave, repetición (replay), scripts, avisos y la vista Macro. Las mejoras y correcciones del original se revisan e integran de vez en cuando. El [README completo](../README.md) describe cada función.

## Qué agrega esta versión

**Leer el footprint**

- **Modo footprint (`FP*`)**: con una pulsación ajusta velas legibles, deja el mapa de calor tenue detrás y muestra Bar stats debajo ([modo](../docs/rtb/footprint-mode.md)).
- **Niveles de vela**: cada vela marca su **POC** y su área de valor (**VAH**, **VAL**); apagados fuera del modo, encendidos dentro ([niveles](../docs/rtb/footprint.md)).
- **Agrupación fija de filas**: filas de 1–64× el paso de precio grabado, con vuelta a Auto si son muy bajas o muchas ([agrupación](../docs/rtb/footprint-grouping.md)).
- **Señales de footprint**: agotamiento en extremos, celdas inusuales, órdenes grandes y la línea del POC, con avisos opcionales de sonido o Notify ([señales](../docs/rtb/footprint-signals.md), [avisos](../docs/rtb/footprint-signals-ui.md)).
- **Color de los números**: neutros, o por lado: ventas en el color de bajada y compras en el de subida ([estilos](../docs/rtb/footprint-styles.md)).

**Conservar tu historial**

- **Copia nocturna verificada**: instantánea SQLite con la base en marcha, comprobada por tamaño, SHA-256 y `quick_check`, tres guardadas; requiere `.\rtb install-backup` ([guía](../docs/rtb/operations-windows.md#daily-backup)).
- **Archivos de historial largo**: días UTC cerrados de tu copia llenan dos archivos ([mapa de calor](../docs/rtb/depth-archive.md), [flujo de órdenes](../docs/rtb/orderflow-archive.md)); requiere `.\rtb install-backup`.
- **Comprobación nocturna de integridad**: comparación de solo lectura de los días de flujo de órdenes publicados con sus datos exactos; requiere `.\rtb install-backup` ([comprobación](../docs/rtb/orderflow-archive.md#read-only-completeness-check)).

**Ejecutarlo en Windows y con IA**

- **Comandos y vigilante en Windows**: `.\rtb start`, `.\rtb stop`, `.\rtb status`, copia y restauración, una tarea de arranque y un vigilante cada minuto ([guía](../docs/rtb/operations-windows.md)).
- **Herramientas de IA y exportación CSV**: tres herramientas MCP locales de solo lectura, una que escribe CSV y `rtb export` para CSV ([herramientas](../docs/rtb/mcp-tools.md), [exportación](../docs/rtb/csv-exports.md)).

![Modo footprint en un gráfico de BTC/USDT perpetuo de 15 minutos: números de footprint por fila de precio, el botón FP* encendido en las herramientas del mapa y Bar stats bajo el gráfico con las filas delta, CVD y volumen](../docs/rtb/images/footprint-mode.png)

*Modo footprint en BTC/USDT perpetuo de 15 minutos (`FP*` encendido en las herramientas del mapa): números de footprint por fila de precio y, bajo el gráfico, Bar stats con delta, CVD y volumen sobre 11 mercados.*

## Instalación

Necesitas [Git](https://git-scm.com/downloads), [Node.js](https://nodejs.org/en/download) 22.13 o posterior en la línea 22, o 23.4 o posterior (mejor usa el LTS actual), unos 2 GB de disco para una semana de historial de Bitcoin y unos minutos para la primera compilación. Pon la carpeta donde OneDrive, iCloud o Dropbox no la sincronicen.

### Prueba rápida (cualquier sistema, con npm)

```bash
git clone https://github.com/ramtraderbook/RTB-Flow-Terminal.git
cd RTB-Flow-Terminal
npm ci --include=dev
npm run build
npm run live
```

Abre <http://127.0.0.1:8787/?coin=BTC>. La barra inferior dice **Data: Server** cuando la página lee tu grabador, y los mercados van apareciendo durante el primer medio minuto. Deja esa ventana abierta: si la cierras, se detiene la grabación. Ctrl+C lo detiene de forma limpia. (`npm run dev` compila y arranca el servidor en un solo comando.)

Si PowerShell en Windows dice que la ejecución de scripts está deshabilitada, escribe `npm.cmd` en lugar de `npm`.

### Uso permanente en Windows (con `rtb`)

En la carpeta del repositorio, después del mismo clon:

```powershell
npm ci --include=dev
npm run build
.\rtb start
.\rtb status
```

Abre <http://127.0.0.1:8787/?coin=BTC>; `.\rtb status` muestra si el servidor corre, su salud y los mercados en vivo. En `cmd.exe`, escribe `rtb ...`; en PowerShell, escribe `.\rtb ...`. El `npm run live` original sigue funcionando.

- Para que arranque al iniciar Windows y se reinicie tras un cierre anormal, abre **PowerShell como administrador** y ejecuta `.\rtb install`: registra la tarea de arranque y el vigilante de cada minuto. Antes de instalar, lee en la [guía de operación](../docs/rtb/operations-windows.md#startup-task-rtb-install) la nota breve sobre limitar quién puede escribir en la carpeta.
- Para la copia verificada y los archivos históricos nocturnos, en **PowerShell como administrador**, ejecuta `.\rtb install-backup` (todos los días a las 03:30, hora del servidor).
- Los ajustes opcionales (puerto, nombres de host extra, rutas de archivos) van en un archivo `rtb.env` junto al repositorio; mira `rtb.env.example`.

## Uso diario en Windows

Ejecuta estos comandos desde la carpeta del repositorio. Deja que un comando termine antes de dar otro; copia, restaurar y archivar usan bloqueos y pueden tardar.

| Comando | Qué hace |
| --- | --- |
| `.\rtb start` | Arranca el servidor oculto en segundo plano y espera a que el puerto responda. |
| `.\rtb stop` | Lo detiene de forma limpia. Úsalo antes de reiniciar Windows o actualizar. |
| `.\rtb restart` | Lo detiene y lo vuelve a arrancar. |
| `.\rtb status` | Muestra si corre, el puerto, la salud, los mercados en vivo, el disco, las últimas líneas del log, las tareas y la última copia. |
| `.\rtb logs` | Muestra las últimas 100 líneas del log de hoy; `.\rtb logs -Follow` sigue mirando en vivo. |
| `.\rtb backup` | Hace y verifica una copia ahora, publica los archivos históricos y corre la comprobación de integridad (`-NoArchive` omite la parte de archivo). |
| `.\rtb backups` | Lista las copias diarias. |
| `.\rtb restore latest` | Detiene el servidor, aparta los datos actuales y restaura una copia; pide volver a escribir el nombre (`-Yes` lo omite). |
| `.\rtb archive -Check` | Comprobación de solo lectura de los días publicados de flujo de órdenes contra sus datos exactos; una línea por día incompleto. |

Usa `.\rtb stop` en lugar de cerrar la ventana del servidor o apagar Windows de golpe: una parada limpia cierra bien las bases SQLite.

## Desde el teléfono u otro equipo

Por defecto el servidor solo responde a este equipo (`127.0.0.1`). Para abrir la página desde un teléfono u otro equipo, ponlo detrás de un proxy inverso local o de una red privada y anota ese nombre de host en `HLM_ALLOWED_HOSTS` dentro de `rtb.env`: mira [Configuración](../docs/rtb/operations-windows.md#configuration-rtbenv) en la guía de operación. Lee las [notas de despliegue](../docs/deployment.md) antes de exponerlo a internet.

## Límites

- **La grabación empieza cuando lo enciendes.** No se rellena hacia atrás, los huecos quedan como huecos y el equipo tiene que estar encendido y en línea para grabar.
- **El grabador en vivo guarda 7 días móviles de historial de Bitcoin** en SQLite (unos 2 GB); el día más viejo sale a medida que entra uno nuevo. Las demás monedas las lee tu navegador, que guarda 24 horas por moneda en su propio almacenamiento y solo graba mientras hay una pestaña abierta.
- **Los archivos guardan lo que grabó tu propio equipo**, más lo que importes tú mismo con los comandos de importación opcionales de la guía de operación. No descargan el servicio de historial alojado.
- **La web liquiditymapper.com y el servicio Plus alojado opcional (se paga por Patreon) son de Karl** y no forman parte de este proyecto. El código de aquí es MIT. Los datos que sirven esos servicios no están cubiertos por MIT y llevan sus propias condiciones de atribución (Data: liquiditymapper.com). La página puede leer de ese servicio los niveles de liquidación y el historial alojados, solo para leer; la grabación local no necesita cuenta ni pase.
- **No es asesoramiento financiero.** Ninguna cifra ni marca es una predicción, y la aplicación no envía órdenes.
- **La copia diaria está en el mismo disco** que los datos: no protege de perder el disco ni el servidor.

## Ayuda y crédito

- Esta versión se ofrece tal cual y por ahora no tiene gestor de incidencias.
- Un problema que también está en el original va en el [repositorio de Karl](https://github.com/Karlheinzniebuhr/LiquidityMapperFast/issues); los problemas de esta versión no deben reportarse ahí.
- RTB Flow Terminal por ramtraderbook, basado en LiquidityMapperFast de Karl, licencia MIT. Código: [MIT](../LICENSE).

Más: [README completo](../README.md) · [índice de documentos RTB](../docs/rtb/README.md) · [guía de operación en Windows](../docs/rtb/operations-windows.md) · la Guía dentro de la página y la hoja de atajos (tecla `?`).
