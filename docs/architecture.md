# Arquitectura Técnica — **Velum**

> **Estado:** Fase 2 · **Producto:** Velum (Web / PWA, bilingüe ES/EN, 100% cliente)  
> **Decisiones alineadas:** ADR-001 a ADR-010 (`/docs/decisions.md`)

---

## 1. Principios de Arquitectura

1. **100% local y privado:** Todas las fotografías, recetas, LUTs `.cube` y preferencias viven exclusivamente en el navegador mediante IndexedDB. Nunca se suben imágenes a servidores externos (ADR-004).
2. **Edición no destructiva por documento:** Cada foto conserva su binario original inmutable (`originalBlob`) junto con un documento paramétrico versionado (`VelumEditDocument` v1). Esto habilita copiar/pegar en lote, duplicado instantáneo, deshacer/rehacer acotado (50 pasos) y presets exportables (`.velum.json`).
3. **Motor gráfico desacoplado e invariante a la resolución:** El mismo grafo de procesamiento se ejecuta en **WebGL2** para edición interactiva a 60 fps (~1600 px) y en un **Web Worker** a resolución completa (> 20 MP) durante la exportación, con **fallback automático a Canvas 2D** si WebGL2 no está disponible o pierde contexto.
4. **Minimalismo estructural (ADR-005, ADR-008, ADR-009):** Cuatro pestañas exclusivas en el editor (`Filtros · Ajustes · Efectos · Acabado`), nueve ajustes esenciales en el MVP y ranuras modulares opcionales (`adjust.extensions`) para futuras extensiones sin romper compatibilidad.

---

## 2. Vista General del Sistema

```mermaid
flowchart LR
  UI["React UI (Biblioteca + Editor 4 Pestañas)"]
  State["Estado y Diff (editDiff + HistoryStack 50)"]
  DB["IndexedDB Local (idb: photos, presets, customLuts, kv)"]
  LUT["Parser .cube + Catálogo LUT"]
  Preview["Motor Interactivo (WebGL2 / Canvas2D Fallback)"]
  Worker["Render Web Worker (OffscreenCanvas >20 MP)"]
  Export["Exportador (Archivo directo ó .zip fflate)"]

  UI --> State
  State --> DB
  LUT --> DB
  State --> Preview
  LUT --> Preview
  UI --> Worker
  DB --> Worker
  LUT --> Worker
  Worker --> Export
```

---

## 3. Estructura de Módulos (`/app/src`)

```text
app/src/
├── core/
│   ├── types/
│   │   └── edit.ts            # VelumEditDocument v1, registros IDB, ExportOptions, EditorTab
│   ├── utils/
│   │   ├── editDiff.ts        # cloneEdit, getModifiedKeys (puntos 6px), resetSection, recetas, HistoryStack
│   │   └── editDiff.test.ts   # Pruebas unitarias Vitest
│   ├── lut/
│   │   ├── cubeParser.ts      # Parser .cube (2..65), sampleLut3D trilineal, packLutTo2DAtlas
│   │   ├── cubeParser.test.ts # Pruebas unitarias Vitest
│   │   └── catalog.ts         # Filtros originales de Velum (generación procedural de 3D LUTs)
│   ├── pipeline/
│   │   ├── types.ts           # ImagePipelineRenderer, RenderBackend, RenderWorkerRequest/Response
│   │   ├── webgl2Renderer.ts  # Motor principal GPU (multi-pass FBO, TEXTURE_3D / atlas 2D)
│   │   ├── canvas2dRenderer.ts# Fallback CPU determinista (misma matemática perceptual)
│   │   └── render.worker.ts   # Worker dedicado para exportación >20 MP con reportes de progreso
│   └── storage/
│       └── db.ts              # Esquema tipado idb (photos, presets, customLuts, kv)
├── features/
│   ├── library/               # Grilla masonry, importación drag&drop, selección y acciones en lote
│   ├── editor/                # Lienzo interactivo, 4 pestañas, controles, puntos indicadores 6px
│   ├── styles/                # Gestor de recetas .velum.json e importación .cube
│   └── export/                # Modal/hoja de exportación (JPG/PNG, Original/2048px, ZIP lotes)
├── i18n/                      # Diccionarios ES / EN y conmutador de idioma
└── design/                    # Tokens CSS editoriales, tipografía local y wordmark Velum
```

---

## 4. Pipeline de Renderizado y Estrategia WebGL2 / Canvas2D

### 4.1 Orden Canónico de Etapas

```mermaid
flowchart TD
  S0["0. Fuente Original / Preview (ImageBitmap)"]
  S1["1. Geometría (Rotación 90°, Volteo, Enderezado, Recorte)"]
  S2["2. Filtro / 3D LUT (Intensidad 0..1)"]
  S3["3. Ajustes Tonales y Color (9 controles + slot H3)"]
  S4["4. Efectos Ópticos y Grano Procedural (Blur, Halación, Aberración, Viñeta, Grano)"]
  S5["5. Superposiciones Orgánicas (Fuga de luz, Polvo/Papel, Rotación 90°)"]
  S6["6. Acabado Editorial (Marco + Margen + Sello de Fecha / Texto)"]
  S7["7. Salida (Canvas en pantalla ó Blob JPG/PNG)"]

  S0 --> S1 --> S2 --> S3 --> S4 --> S5 --> S6 --> S7
```

### 4.2 Jerarquía de Fallbacks

| Nivel | Backend | Estrategia de LUT 3D | Condición de activación |
|---|---|---|---|
| **1 (Óptimo)** | `webgl2` | `gl.TEXTURE_3D` (`RGB32F` / `RGBA8` con filtrado trilineal hardware) | WebGL2 disponible y `maxTextureSize >= 4096` |
| **2 (Compat GPU)** | `webgl2` | Atlas 2D empaquetado (`packLutTo2DAtlas`, `<= 585×520 px` incluso para $65^3$) | WebGL2 sin `TEXTURE_3D` eficiente o driver restringido |
| **3 (Fallback CPU)** | `canvas2d` | `sampleLut3D` trilineal sobre `ImageData` por filas/bloques | WebGL2 no soportado, `webglcontextlost` irrecuperable o imagen que excede `MAX_TEXTURE_SIZE` |

### 4.3 Exportación de Alta Resolución (> 20 MP) en Web Worker

1. El hilo principal envía `export-photo` (`RenderWorkerRequest`) con `sourceBlob`, `edit`, `exportOptions`, `lut` y `capturedAt`.
2. El Worker decodifica con `createImageBitmap(sourceBlob)` respetando la orientación EXIF, verifica si `max(width, height) <= maxTextureSize`:
   - Si cabe en GPU (`OffscreenCanvas` + WebGL2), procesa en GPU y codifica con `OffscreenCanvas.convertToBlob()`.
   - Si excede el límite de textura GPU o `OffscreenCanvas` WebGL2 no está disponible, utiliza automáticamente el motor `canvas2d` (o procesado por mosaicos con margen de halo) sin congelar la interfaz.
3. Emite mensajes tipados `progress` (`decode -> geometry -> lut -> adjust -> effects -> overlays -> finish -> encode`) y soporta cancelación cooperativa (`cancel`).
4. Para 1 foto, el archivo se descarga directamente; para 2 o más fotos, los blobs exportados se empaquetan en cliente en un único `.zip` mediante `fflate` (ADR-010).

---

## 5. Matemática de Invariancia de Resolución

Para garantizar paridad visual entre la vista previa interactiva y la exportación a > 20 MP, todos los parámetros espaciales se normalizan respecto a la dimensión de referencia $L_{\text{ref}} = 1600\text{ px}$ (`REFERENCE_LONG_EDGE_PX` en `core/pipeline/types.ts`).

Sea $L = \max(W_{\text{out}}, H_{\text{out}})$ el lado mayor efectivo tras aplicar geometría/recorte, y $S = \min(W_{\text{out}}, H_{\text{out}})$ el lado menor. El factor de escala lineal es:

$$s = \frac{L}{L_{\text{ref}}}$$

| Etapa / Efecto | Parámetro en `VelumEditDocument` | Escalado invariante a resolución |
|---|---|---|
| **Desenfoque óptico (`blur`)** | `0..100` | Radio gaussiano en píxeles: $r_{\text{px}} = r_{\text{ref}}(\text{blur}) \cdot s$ |
| **Halación (`halation`)** | `amount: 0..100`, `radius: 0..1` | Radio de bloom cálido: $r_{\text{px}} = (6 + 42 \cdot \text{radius}) \cdot s$ |
| **Aberración cromática** | `0..100` | Desplazamiento radial máximo en borde: $\Delta_{\text{uv}} = 0.008 \cdot (\text{aberration} / 100)$ (en UV normalizadas, independiente de píxeles) |
| **Nitidez (`sharpen`)** | `0..100` | Radio unsharp mask: $r_{\text{px}} = 1.25 \cdot s$ |
| **Grano procedural (`grain`)** | `amount`, `size` (`fine`/`medium`/`coarse`), `color` | Muestreo de ruido en coordenadas normalizadas al espacio $L_{\text{ref}}$ con semilla determinista `grainSeed = photo.id`, evitando que el grano se encoja en fotos de 24–48 MP |
| **Marco (`finish.frame`)** | `margin: 0..100` | Grosor proporcional a $S$: $m_{\text{px}} = S \cdot (0.14 \cdot \text{margin} / 100)$ |
| **Texto y Sello de Fecha** | `text.size` (`0.02..0.15`), `x`, `y` | Altura tipográfica en píxeles: $h_{\text{px}} = S \cdot \text{size}$; posición anclada en UV `(x * W, y * H)` |

---

## 6. Esquema de Persistencia Local (IndexedDB)

Base de datos: `velum-local-db` (versión `1`), gestionada mediante `idb` en `/app/src/core/storage/db.ts`.

| Object Store | Clave primaria | Índices | Contenido y propósito |
|---|---|---|---|
| `photos` | `id` (`string`) | `by-createdAt`, `by-updatedAt` | `originalBlob` (inmutable), `previewBlob` (<= 1600 px), dimensiones originales y de vista previa, `capturedAt` (EXIF), `edit` (`VelumEditDocument` v1). |
| `presets` | `id` (`string`) | `by-createdAt` | Estilos guardados por el usuario (`name`, `favorite`, `edit`) reutilizables y exportables como `.velum.json`. |
| `customLuts` | `id` (`string`) | `by-createdAt`, `by-title` | LUTs `.cube` importados por el usuario (`title`, `size`, `domainMin`, `domainMax`, `data: ArrayBuffer` Float32 RGB). |
| `kv` | `key` (`string`) | — | Preferencias ligeras: idioma (`es`/`en`), filtros favoritos integrados, portapapeles de receta para copiar/pegar en lote. |

**Políticas de integridad:**
- Nunca se indexan campos `boolean` en IndexedDB (evitando incompatibilidades en Safari/WebKit).
- Las operaciones por lote (`batchUpdatePhotoEdits`, `deletePhotos`) se ejecutan en transacciones `readwrite` atómicas.
- `estimateStorageUsage()` permite advertir proactivamente al usuario si la cuota local del navegador se acerca al límite al importar lotes grandes de fotos > 20 MP.

---

## 7. Política PWA y Operación Offline

- **Instalable y 100% funcional sin conexión:** Configurada mediante `vite-plugin-pwa` (Workbox `generateSW`).
- **Precaché estático:** App shell (`index.html`, JS/CSS empaquetados, Web Worker de renderizado, fuentes editoriales empaquetadas localmente, íconos y manifest de Velum).
- **Cero dependencias de red en tiempo de edición/exportación:** Una vez instalada o visitada una vez, importar fotos, aplicar filtros/LUTs, guardar presets y exportar archivos individuales o `.zip` funciona completamente offline.
- **Actualización limpia:** Estrategia de recarga controlada que nunca interrumpe una exportación activa ni borra IndexedDB.

---

## 8. Frontera de Extensión Futura: Vídeo con WebCodecs (H7)

En cumplimiento del alcance por hitos (H1–H5 foto completa primero; H7 vídeo en fase dedicada), la arquitectura mantiene una frontera explícita para incorporar vídeo sin reescribir el motor de color:

```mermaid
flowchart LR
  Demux["Demuxer MP4/WebM (H7)"]
  VDec["WebCodecs VideoDecoder -> VideoFrame"]
  Pipe["ImagePipelineRenderer (WebGL2 existente)"]
  VEnc["WebCodecs VideoEncoder"]
  Mux["Muxer cliente + Audio passthrough"]

  Demux --> VDec --> Pipe --> VEnc --> Mux
```

- `ImagePipelineRenderer` acepta entradas raster estándar (`ImageBitmap` / GPU texture) y un `VelumEditDocument` puro, por lo que en H7 bastará un adaptador que entregue cada `VideoFrame` al mismo motor WebGL2 (con `grainSeed` derivado de `photoId + frameIndex` o fijo para grano estático/dinámico).
- Ningún paquete de vídeo ni UI de línea de tiempo se incluye en el bundle del MVP fotográfico, preservando tamaño mínimo y simplicidad (ADR-005).
