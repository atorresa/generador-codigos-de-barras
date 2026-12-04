# Generador de códigos de barras

Aplicación web para crear códigos de barras y códigos 2D muy personalizables. Funciona en el navegador, sin servidor: los códigos nunca salen de tu equipo.

**Pruébala en línea:** https://atorresa.github.io/generador-codigos-de-barras/

Cada `push` a `main` vuelve a publicar la app automáticamente en GitHub Pages (`.github/workflows/deploy.yml`).

## Uso

```bash
npm install
npm run dev       # abre la app en el navegador
npm run build     # genera la versión estática en dist/
```

## Funciones

- **Más de 100 simbologías** gracias a [bwip-js](https://github.com/metafloor/bwip-js): Code 128, EAN-13/8, UPC-A/E, Code 39/93, ITF-14, GS1-128, Codabar, QR, Micro QR, DataMatrix, PDF417, Aztec, MaxiCode, DotCode, postales…
- **Tamaño**: escala horizontal/vertical del módulo, altura de barras en mm, ink spread y módulos en forma de puntos (2D).
- **Colores**: barras sólidas o en degradado con ángulo, fondo de color o transparente, combinaciones rápidas.
- **Texto**: nativo (formato estándar EAN/UPC) o personalizado con fuente, tamaño, grosor, cursiva, espaciado, posición y alineación; además, un título superior de varias líneas.
- **Marco**: margen, borde, color y esquinas redondeadas. Rotación de 0/90/180/270°.
- **Logo central** (ideal para QR con corrección H).
- **Exportación**: PNG, JPEG, WebP (de 1× a 8×) o SVG vectorial; copiar al portapapeles; imprimir.
- **Lote**: lista de valores o secuencia (prefijo, inicio, paso, ceros, sufijo), títulos por elemento (`valor | título`), descarga en ZIP e impresión en hoja con columnas.
- **Estilos**: estilos predefinidos, guardar los tuyos en el navegador y exportar o importar la configuración en JSON.
- Tema claro/oscuro. La última configuración se guarda automáticamente.

Las **opciones avanzadas BWIPP** aceptan cualquier opción del motor, por ejemplo `version=5 mask=2` (QR) o `columns=4` (PDF417). Consulta la [referencia de BWIPP](https://github.com/bwipp/postscriptbarcode/wiki).

## Estructura

- `index.html`: interfaz
- `src/render.js`: motor que compone el SVG final (código, textos, marco, logo, rotación) y lo rasteriza
- `src/main.js`: lógica de la interfaz, exportación, lotes y estilos
- `src/style.css`: estilos
