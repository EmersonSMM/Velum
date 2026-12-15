# Especificación Funcional Clean-Room — **Velum**

> **Estado:** Fase 1 completada · **Producto:** Velum (Web / PWA, bilingüe ES/EN)  
> **Cumplimiento Clean-Room:** Este documento describe únicamente comportamiento funcional en abstracto, modelos de datos, flujos de usuario, pipeline de procesamiento y reglas de diseño derivadas del análisis de la app de referencia. No contiene código descompilado, shaders, LUTs, activos, copy, nombres comerciales ni identificadores del artefacto analizado.

---

## 1. Resumen Ejecutivo del Análisis

El análisis estático (bundle, esquema de persistencia, catálogo de recursos, binario y capturas de referencia) reveló cinco hallazgos clave que guían la arquitectura de **Velum**:

1. **Edición 100% no destructiva (excepto geometría persistida aparte):** Cada foto almacena un documento paramétrico estructurado (filtro + intensidad, ajustes tonales, color selectivo, efectos ópticos, grano procedural, capas de textura/marco y capas de texto) completamente separado de la imagen original. Esto habilita de forma natural copiar/pegar edición, duplicar, lotes, deshacer/rehacer y presets reutilizables.
2. **Filtros y "recetas descargables":**
   - Los filtros base combinan tablas de color 3D (`512×512`, formato HaldCLUT de `64×64×64` en grilla `8×8`) y/o curvas tonales paramétricas, controlados por un único deslizador de intensidad.
   - Las recetas compartidas/descargables desde web **no** transfieren archivos binarios propietarios: son recetas paramétricas ligeras serializadas en texto/URL que referencian estilos locales + parámetros.
   - **Mejora en Velum:** Soportar tanto **recetas JSON/enlace propias** (100% cliente, sin servidor) como **importación estándar de archivos `.cube` 3D LUT** creados por el usuario.
3. **Grano procedural, no rasterizado:** El grano de película se sintetiza dinámicamente (cantidad, tamaño y modo monocromo/color), mientras que las capas orgánicas (polvo, fugas de luz, papel, acabado digital y marcos) se aplican como superposiciones con intensidad/margen y rotación discreta de 90°.
4. **Soporte de vídeo en la referencia:** En la versión analizada (`v2.60`), el módulo de vídeo es un esqueleto incompleto sin reproductor ni exportación real. Esto valida abordar **Velum** primero como editor fotográfico completo (H1–H5) y planificar vídeo en fase dedicada (H7 con WebCodecs).
5. **Licencias, cifrado y DRM:** El binario analizado presentaba `cryptid = 0` (sin cifrado FairPlay activo) y evidencia de firma *ad-hoc* con librerías de monetización basadas en suscripción nativa + marca de agua en modo gratuito. **Velum** no reproduce ni evade ningún esquema DRM/SDK de terceros (sin rastreadores, sin analítica intrusiva, sin dependencias de nube obligatorias).

---

## 2. Inventario Funcional y Curación Minimalista para Velum

En cumplimiento de **ADR-005** (*"Evita opciones innecesarias, botones que sobren, tecnicismos, textos irrelevantes, conserva una estructura minimalista"*), se documenta el inventario completo detectado y se propone su **curación para Velum** en 4 categorías limpias (vs. 5+ pestañas y 26 herramientas solapadas en la referencia).

### 2.1 Biblioteca (Gestión y Lotes)
| Capacidad | Referencia | Alcance en Velum | Notas |
|---|---|---|---|
| Grilla mosaico (*masonry*) sobre fondo claro | Confirmada (desc.) / *a confirmar visualmente* | **Incluida (H1)** | Respeta relación de aspecto original; sin metadatos ruidosos en reposo. |
| Importación de fotos locales (JPG, PNG, WebP) | Sí (+ RAW nativo iOS) | **Incluida (H1)** | Drag & drop + selector de archivos; soporte múltiples archivos. |
| Selección múltiple con borde lima neón + badge | Hasta 25 fotos | **Incluida (H1)** | Sin límite artificial bajo; doble contorno lima + carbón (WCAG AA). |
| Copiar edición / Pegar edición en lote | Sí | **Incluida (H1)** | Copia receta JSON y la aplica a N fotos seleccionadas. |
| Duplicar / Eliminar / Exportar en lote | Sí | **Incluida (H1/H5)** | Barra compacta contextual que solo aparece cuando hay selección activa. |
| Deseleccionar todo `(N)` | Botón negro full-width | **Incluida (H1)** | Botón carbón limpio en móvil; barra compacta en escritorio. |
| Presets / Recetas guardadas | "Mis recetas" + "Recetas de enlace" | **Incluida (H4)** | Unificadas en "Mis estilos" (guardar, duplicar, importar/exportar JSON y `.cube`). |
| Cámara integrada / Share Extension iOS / Tracking | Sí (nativo iOS + SDKs sociales) | **Omitida** | Innecesaria en web minimalista; cero SDKs de rastreo. |

### 2.2 Editor — Pestañas y Herramientas Curadas

Para eliminar el solapamiento entre pestañas (`Edits`, `Filters`, `Tools`, `Effects`, `Textures`, `Text`) y evitar botones sobrantes:
- Se elimina la pestaña redundante "Ediciones": cada herramienta modificada muestra un **punto indicador lima con borde carbón (`6px`)**, y existen **Deshacer / Rehacer** + **Restablecer** discretos.
- Se omiten banners promocionales dentro del lienzo y controles duplicados.

#### Pestaña 1 — **Filtros** (`Filters`)
- **Catálogo original de Velum** (nombres 100% propios, sin marcas registradas de película):
  - Categorías concisas: *Todos / All*, *Favoritos / Favorites*, *Color*, *B&N / B&W*, *Cálido / Warm*, *Frío / Cool*, *Importados / Custom*.
- **Control único:** Deslizador **Intensidad / Intensity** (`0–100%`) al tocar un filtro activo.
- **Acciones:** Marcar favorito (estrella minimalista), importar `.cube` o receta `.json` (H4).
- **Miniaturas en vivo:** Generadas dinámicamente sobre una versión reducida de la foto actual (sin etiquetas verticales rotadas).

#### Pestaña 2 — **Ajustes** (`Adjust`)
| Herramienta (ES / EN) | En referencia | En Velum (H2/H3) | Parámetros y rango abstracto |
|---|---|---|---|
| **Exposición / Exposure** | Brillo | **Core** | 1 slider bipolar (`-100` a `+100`) |
| **Contraste / Contrast** | Contraste | **Core** | 1 slider bipolar (`-100` a `+100`) |
| **Luces / Highlights** | Altas luces | **Core** | 1 slider bipolar (`-100` a `+100`) |
| **Sombras / Shadows** | Sombras | **Core** | 1 slider bipolar (`-100` a `+100`) |
| **Calidez / Warmth** | Temperatura + Tinte | **Core** | 2 sliders: Temperatura (`-100..+100`) y Tinte (`-100..+100`) |
| **Saturación / Saturation** | Saturación + Vibrance | **Core** *(consolidado)* | 1 slider bipolar; omite duplicar *Vibrance* en UI base |
| **Nitidez / Sharpen** | Sharpen | **Core** | 1 slider (`0..100`) |
| **Viñeta / Vignette** | Vignette (oscura/clara) | **Core** | 1 slider bipolar (`-100` oscura a `+100` clara) |
| **Recorte / Crop** | Crop + Rotate + Flip + Straighten | **Core** | Proporciones (Libre, Original, 1:1, 4:5, 3:2, 16:9), girar 90°, voltear, enderezar (`-45°..+45°`) |
| **Curvas / Curves** | Solo interno en filtros | **Opcional avanzado (H3)** | Curva tonal simple (Maestro / R / G / B) sin recargar la barra principal |
| **Color selectivo (HSL) / Tono de piel / Tono de color** | 24 sliders HSL + SkinTone + ColorTone | **Diferido / simplificado** | Evita 24 sliders en MVP; opcionalmente reemplazado por *Balance de color* (Sombras/Luces) en H3 |

#### Pestaña 3 — **Efectos** (`Effects`)
| Efecto (ES / EN) | En referencia | En Velum (H3) | Controles esenciales |
|---|---|---|---|
| **Grano / Grain** | Cantidad + Tamaño + Color | **Core (procedural)** | Intensidad (`0..100`), Tamaño (`Fino / Medio / Grueso`), Tipo (`Mono / Color`) |
| **Halo / Halation** | Vintage Glow (*Smear*) / Hazy | **Core** | Intensidad (`0..100`) + Radio (`0..100`) con tinte cálido en altas luces |
| **Desenfoque / Blur** | Film Blur + No Focus + Motion Blur (+ pincel) | **Core (simplificado)** | Suavizado óptico analógico (`0..100`); *Motion Blur con pincel manual* diferido para evitar complejidad de UI |
| **Aberración / Aberration** | Chromatic Aberration | **Core** | Desplazamiento cromático radial (`0..100`) |
| **Fuga de luz / Light Leak** | 8 overlays raster + rotación | **Core (procedural/propio)** | Selector de estilo original + Intensidad (`0..100`) + Rotar 90° |
| **Textura / Texture** | Polvo (6) + Papel (9) + Digital (7) | **Core (unificado)** | Selector limpio por subgrupo (*Polvo / Papel*), Intensidad (`0..100`) + Rotar 90° |
| **Pixelado / Lo-Res** | Lo-Res | **Omitido en MVP** | Prescindible según principio minimalista |

#### Pestaña 4 — **Acabado** (`Finish` — Marcos y Fecha/Texto)
Consolida *Bordes/Marcos* y *Texto/Fecha* en un último paso editorial coherente (o se pueden separar en 2 pestañas si el usuario prefiere; ver Preguntas Abiertas):
- **Marcos / Frames:** Tira segmentada continua con bordes de `1px` (ej. `Ninguno / None`, `Limpio / Clean`, `Película / Film`, `Instante / Instant`, `Redondeado / Rounded`) + slider **Margen / Margin** (`0..100%`) y **Rotar 90°** (si aplica). *Sin jerga técnica como "Overscan" o "Inset".*
- **Fecha y Texto / Date & Text:**
  - **Sello de fecha:** Toggle rápido que toma la **fecha EXIF de captura** (si existe) o la **fecha actual**, en formato clásico (`'26 12 15` / `2026.12.15`), con opción de brillo sutil analógico.
  - **Texto libre minimalista:** Texto corto, máximo 4–5 tipografías libres cuidadosamente curadas (serif editorial, sans neutra, mono máquina/fecha, condensada), alineación, color (blanco/negro/ámbar) y arrastre directo sobre el lienzo. *(Sin 21 tipografías ni paneles complejos de capas en MVP).*

---

## 3. Flujos de Usuario y Matriz de Pantallas

### 3.1 Matriz de Pantallas
| Pantalla | Objetivo | Móvil (`~390 px`) | Escritorio (`≥ 1024 px`) |
|---|---|---|---|
| **1. Biblioteca** | Importar, organizar, seleccionar y actuar por lote | Header mínimo (`Velum` + idioma `ES/EN` + `+ Importar`). Grilla masonry 2 col. Barra de acciones en lote + botón negro `Deseleccionar (N)` solo si `seleccion > 0`. | Header continuo `48px` (`Velum`, `+ Importar`, acciones en lote cuando hay selección, `ES/EN`). Grilla masonry 4–6 col. Dropzone en toda la ventana. |
| **2. Editor** | Editar una foto en tiempo real con foco absoluto en la imagen | Header `CERRAR · Velum · EXPORTAR`. Lienzo grande con margen galería + 1 toggle `Original` en esquina. 4 pestañas rectangulares abajo + tira horizontal de controles. Al elegir parámetro: hoja limpia con slider + `× / Título / ✓`. | Header `← Biblioteca · Velum · Deshacer/Rehacer · Original · Exportar`. Lienzo ~72% centrado con atajos (`Espacio` = original, `⌘/Ctrl+Z`). Panel derecho fijo (`320px`) con las 4 pestañas y edición en vivo sin `×/✓` modales. |
| **3. Exportar** | Descargar 1 o N fotos a resolución original | Hoja inferior limpia: Formato (`JPG` / `PNG`), Calidad (`80–100%`), Resolución (`Original` / `Web 2048px`), botón negro full-width `Descargar`. | Diálogo compacto minimalista sobre el lienzo con las mismas 3 opciones + barra de progreso en lotes. |
| **4. Gestor de Estilos** *(subvista en Filtros)* | Guardar receta actual, importar `.cube` / `.json`, exportar receta | Modal limpio con lista en filetes `1px`, botón `Importar (.cube / .json)` y `Guardar actual`. | Integrado en la pestaña *Filtros* del panel derecho. |
| **5. Premium (H6 — Opcional)** | Solo si el usuario confirma monetización | Titular serif, 3 beneficios con filetes `1px`, selector de planes minimalista. | Modal centrado editorial. **Desactivada por defecto** hasta confirmación en H6. |

### 3.2 Flujos Principales
1. **Importar → Editar → Exportar:** Arrastrar o elegir foto(s) → se almacenan localmente en IndexedDB (original intacto + miniatura de trabajo) → clic en foto abre Editor → aplicar filtro/ajustes/efectos/acabado → mantener pulsado (o botón/Espacio) para ver Antes/Después → `Exportar` procesa a resolución completa en Web Worker y descarga el archivo localmente.
2. **Edición por lotes:** Activar selección (clic en check o pulsación larga) sobre Foto A → `Copiar edición` → seleccionar Fotos B, C, D → `Pegar edición` → `Exportar` (genera descarga individual o ZIP si son varias).
3. **Recetas y LUTs propios:** En Editor → `Guardar estilo` (persiste JSON en IndexedDB) o `Importar` un `.cube` / `.json` → aparece inmediatamente en categoría *Importados* con miniatura en vivo.

---

## 4. Pipeline de Renderizado (Orden Abstracto)

Todo el procesamiento ocurre **100% en el navegador** (WebGL2 con fallback Canvas 2D). En edición interactiva se procesa sobre una copia de previsualización (máx. ~1600 px lado mayor) para fluidez a 60 fps; al exportar se ejecuta exactamente el mismo grafo a **resolución original** (incluidas fotos > 20 MP) dentro de un **Web Worker** (`OffscreenCanvas` cuando está disponible).

```text
[0] Imagen Original (inmutable en IndexedDB)
      │
      ▼
[1] Geometría no destructiva
      • Rotación 90° · Volteo H/V · Enderezado · Recorte (proporción/rectángulo normalizado)
      │
      ▼
[2] Filtro de Color / 3D LUT (si activo)
      • Evaluación de LUT 3D (generado internamente o importado vía .cube)
      • Mezcla lineal con la entrada según `filter.intensity` (0..1)
      │
      ▼
[3] Ajustes Tonales y de Color
      • Exposición · Contraste · Luces y Sombras · Calidez (Temperatura/Tinte)
      • Saturación · Balance de color / Curvas (si activo) · Nitidez
      │
      ▼
[4] Efectos Ópticos y Analógicos (radios escalados proporcionalmente al lado mayor)
      • Suavizado óptico (Film Blur)
      • Halación / Halo cálido sobre altas luces
      • Aberración cromática radial
      • Viñeta (oscura o clara)
      • Grano procedural (cantidad, tamaño, monocromo/color; semilla determinista)
      │
      ▼
[5] Superposiciones Orgánicas (assets originales / procedurales)
      • Fuga de luz (Light Leak: modo Screen, intensidad, rotación 90°)
      • Textura (Polvo / Papel: modos Screen/SoftLight/Overlay, intensidad, rotación 90°)
      │
      ▼
[6] Acabado Final (Marco + Sello de Fecha / Texto)
      • Marco editorial / borde analógico + margen proporcional
      • Texto y sello de fecha (renderizado vectorial nítido + glow sutil opcional)
      │
      ▼
[7] Salida
      • Vista previa en pantalla  Ó  Codificación JPG/PNG en alta resolución (+ metadatos limpios, sin marca ajena)
```

> **Invariancia de resolución:** Todos los radios (grano, halación, desenfoque, aberración, nitidez, tamaño de texto y grosor de marco) se normalizan respecto a la dimensión de referencia de la imagen para que la vista previa y la exportación a > 20 MP sean visualmente idénticas.

---

## 5. Formato Abstracto de Edición y Filtros

### 5.1 Documento de Edición No Destructiva (`VelumEditDocument v1`)
```json
{
  "schemaVersion": 1,
  "geometry": {
    "crop": { "x": 0, "y": 0, "w": 1, "h": 1 },
    "rotation90": 0,
    "straighten": 0,
    "flipH": false,
    "flipV": false
  },
  "filter": {
    "id": "velum-warm-01",
    "intensity": 0.75
  },
  "adjust": {
    "exposure": 0,
    "contrast": 0,
    "highlights": 0,
    "shadows": 0,
    "temperature": 0,
    "tint": 0,
    "saturation": 0,
    "sharpen": 0,
    "vignette": 0
  },
  "effects": {
    "grain": { "amount": 0, "size": "medium", "color": false },
    "halation": { "amount": 0, "radius": 0.4 },
    "blur": 0,
    "aberration": 0,
    "lightLeak": { "id": null, "intensity": 0, "rotation90": 0 },
    "texture": { "id": null, "intensity": 0, "rotation90": 0 }
  },
  "finish": {
    "frame": { "id": null, "margin": 0, "rotation90": 0 },
    "dateStamp": { "enabled": false, "source": "exif", "format": "yy-mm-dd", "glow": true },
    "text": null
  }
}
```

### 5.2 Formatos Abiertos de Filtros/Estilos Soportados
1. **`.cube` (Adobe/Iridas 3D LUT estándar):** Parser propio en TypeScript que lee `TITLE`, `LUT_3D_SIZE` (17, 32, 33, 64), `DOMAIN_MIN`/`DOMAIN_MAX` y construye directamente una textura 3D WebGL2 (o atlas 2D Hald para Canvas 2D), persistida en IndexedDB del usuario.
2. **Receta Velum (`.velum.json`):** Archivo JSON liviano y versionado que contiene `{ name, createdAt, edit: VelumEditDocument }` (opcionalmente referenciando un filtro integrado o embebiendo un LUT pequeño). Permite exportar, respaldar y compartir estilos entre usuarios sin servidor.

---

## 6. Sistema Visual y Reglas de Accesibilidad (Resumen)

- **Paleta editorial de galería:** Fondo papel cálido sutil `#FAFAF8`, superficies `#FFFFFF`, tinta primaria `#111111`, tinta secundaria `#595959`, divisores `#E4E4E0`, acento único **lima neón `#D8FF1F`** (≤ 5% del área visual).
- **WCAG AA obligatorio sobre el acento lima:**
  - **Prohibido** usar texto o iconos lima sobre fondo blanco (`~1.14:1`).
  - **Obligatorio** usar tinta `#111111` sobre relleno lima (`~17.3:1`, AAA) y añadir siempre un **borde `1px solid #111111`** en pestañas activas, chips, puntos indicadores y marcos de selección sobre fondo claro.
  - Foco de teclado visible en carbón `#111111` (`2px`, offset `2px`).
- **Tipografía libre:** Serif editorial para wordmark y titulares (*Instrument Serif*), sans neutra para UI (*Inter*), mono/mayúsculas tabulares para valores y micro-etiquetas (*DM Mono* / *Inter* tabular).
- **Wordmark propio de Velum:** Serif en redonda (*upright*) limpia + símbolo geométrico de dos láminas minimalistas con esquina lima (estructuralmente distinto del original).

---

## 7. Puntos "A Confirmar" y Preguntas Abiertas antes de FASE 2

### Puntos marcados "A confirmar" del análisis
1. **Pantalla Biblioteca en capturas:** No aparece en las 3 capturas adjuntas; el diseño de la grilla masonry, bordes de selección y barra de acciones en lote se diseñará desde cero para Velum siguiendo tu descripción inicial y el sistema visual editorial.
2. **Interacción del botón Antes/Después:** En las capturas se ve el botón flotante en la esquina inferior derecha; para Velum proponemos **mantener pulsado sobre la foto (o barra espaciadora en escritorio) + clic en el único botón `Original`** (sin cortina dividida compleja).
3. **Constantes numéricas exactas de la referencia** (rangos internos de sliders, límite diario de exportaciones, calidad JPEG por defecto): no se descompilan por cumplimiento clean-room; Velum definirá curvas perceptuales propias calibradas visualmente.

### 3 decisiones breves para confirmar antes de pasar a FASE 2 (Arquitectura + Sistema de Diseño)
1. **Estructura de pestañas del Editor:** ¿Prefieres **4 pestañas** (`Filtros`, `Ajustes`, `Efectos`, `Acabado` — donde *Acabado* une Marcos + Fecha/Texto) o **5 pestañas** separando `Marcos` y `Texto`? *(Recomendación minimalista: 4 pestañas).*
2. **Curvas y Balance de color (H3):** ¿Incluimos un control sencillo de **Balance de color (Sombras/Luces)** o **Curvas** en Ajustes, o dejamos solo los 9 ajustes esenciales (Exposición, Contraste, Luces, Sombras, Calidez, Saturación, Nitidez, Viñeta, Recorte)? *(Recomendación minimalista: los 9 ajustes esenciales primero; Balance de color/Curvas solo si ves que te hace falta).*
3. **Exportación por lotes:** Al exportar varias fotos seleccionadas a la vez, ¿prefieres descargar un único **`.zip`** automáticamente o descargas individuales secuenciales? *(Recomendación: `.zip` cuando sean 2+ fotos, archivo directo cuando sea 1).*
