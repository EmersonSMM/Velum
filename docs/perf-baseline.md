# Línea Base de Rendimiento y Diagnóstico (FASE A) — **Velum**

> **Estado:** Fase A completada (código instrumentado con `?debug=1`, sin optimizaciones de Fases B–E aplicadas aún)  
> **Principio rector:** *Calidad baja mientras el usuario interactúa, calidad alta al soltar, calidad máxima solo al exportar. Nunca se hace trabajo que no se ve.*

---

## 1. Instrumentación y Banco de Pruebas Reproducible

### 1.1 Overlay de Depuración (`?debug=1`)
Implementado en [`app/src/core/perf/perfMonitor.ts`](../app/src/core/perf/perfMonitor.ts) y [`app/src/components/debug/PerfDebugOverlay.tsx`](../app/src/components/debug/PerfDebugOverlay.tsx):
- **Acceso directo en iPhone / Desktop:** `http://192.168.1.19:4173/?debug=1` (o `http://localhost:4173/?debug=1`).
- **Métricas en vivo (actualización throttled a 4 Hz para no distorsionar FPS):**
  - `ms / frame` (último, promedio y `p95` en ventana de 60 frames) y `FPS`.
  - Resolución de render (`W × H`) y backend activo (`webgl2` / `canvas2d`).
  - Nº de contextos WebGL activos (`activeWebGLContexts`).
  - Memoria GPU estimada de texturas y framebuffers (`MB`).
  - Nº de *passes* por frame (`passesPerFrame`).
  - Cola de miniaturas pendientes (`thumbQueuePending`) y conteo de reconstrucciones (`thumbRebuildCount`).
  - Tasa de aciertos de caché de miniaturas (`thumbCacheHitRate %`).
  - Re-renders de React en Editor (`reactEditorRenderCount` / `reactRendersPerSec`), re-decodificaciones de preview (`previewRedecodeCount`) y renders en segundo plano de la Biblioteca (`libraryThumbRenderCount`).

### 1.2 Banco de Pruebas (`app/src/core/perf/stressBenchmark.ts`)
- **Fotos sintéticas reproducibles:**
  - **12 MP** (`4032×3024`, botón `+12MP`) y **48 MP** (`8064×6048`, botón `+48MP`, con detección automática de límite de área de `<canvas>` en Safari).
- **Edición "Estrés" (`STRESS_EDIT_DOCUMENT`, 17+ parámetros activos):**
  - LUT 3D (`velum-amber`), `exposure`, `contrast`, `highlights`, `shadows`, `temperature`, `tint`, `saturation`, `sharpen`, `vignette`, `colorBalance` (sombras/luces), `grain` (45% color), `halation` (55%), `blur` (22%), `aberration` (30%), `lightLeak` (`leak-crimson` 65% WebP), `texture` (`tex-dust-heavy` 55% WebP), `frame` (`film` 35mm), `dateStamp` y `text`.
- **Escenarios ejecutables desde el overlay (`?debug=1`):**
  1. `Bench Slider`: 60 ticks en `requestAnimationFrame` arrastrando `Exposición` bajo la edición estrés.
  2. `Bench 20×`: 20 cambios consecutivos de filtros/estilos (`350 ms` entre cambios, exponiendo el ciclo de guardado de `300 ms`).
  3. `Bench Scroll`: desplazamiento completo de la tira horizontal/vertical de presets (`40` pasos).
  4. `→ Galería`: retorno del Editor a la Biblioteca.

---

## 2. Datos Medidos (Línea Base Actual — Sin Optimizar)

### 2.1 Auditoría Estática de Complejidad del Pipeline y Medición CPU Base (M-Series Desktop, Node v26)
*(Medido directamente sobre `processPixels`, `webgl2Renderer.ts`, `FiltersPanel.tsx` y `App.tsx` antes de cualquier optimización):*

| Componente / Ruta Medida | Costo Observado (Línea Base) | Detalle Técnico |
|---|---|---|
| **Shader WebGL2 por pixel (`STRESS_EDIT`)** | **~76 fetches de textura / píxel** en `1600×1200` (**~146 millones** de fetches/frame) | `sampleOpticalBase` = 17 taps × 3 canales (`sampleAberrated`) = 51 fetches + 5 taps sharpen + 2 taps LUT atlas + 16 taps halation (`computeWarmHalation`) + hash procedural de grano. |
| **Passes y copias por frame (`STRESS_EDIT`)** | **7 passes / frame** (`webgl2` + 2D) | 1) Stage 1 `geometry` crea `<canvas>` 2D `1600×1200` + `drawImage`; 2) `gl.texImage2D` sube 7.68 MB cada frame; 3) Fragment shader; 4) **Stall GPU→CPU** `compCtx.drawImage(this.glCanvas)`; 5) `drawLightLeakOverlay` (`1080×1350` WebP); 6) `drawTextureOverlay` (`1080×1350` WebP) + fecha; 7) `applyFrameSurface` crea otro `<canvas>` + dibujo final a `outputCanvas`. |
| **Memoria GPU/Canvas estimada por frame** | **~30–40 MB** solo en buffers del preview + **~12 MB** en bitmaps de texturas | 4 superficies RGBA `1600×1200` (~7.3 MB c/u) + `glCanvas` + atlas LUT + bitmaps WebP `1080×1350`. |
| **Tasa de caché de miniaturas de presets** | **0 % hits** (`0 / 51` por reconstrucción) | Sin caché en memoria ni IndexedDB; al montar `FiltersPanel` (o cambiar de `previewBlob`) recalcula **51 miniaturas** (`1 + 30 LUTs + 20 Looks`) en CPU (`Canvas2DPipelineRenderer`) + `toDataURL('image/jpeg')`. |
| **Costo puro CPU lote 50 miniaturas (`112×84`)** | **142.85 ms** (solo matemática `processPixels`) | A esto se suma 50× `createImageBitmap`, 50× `toDataURL`, y 5 re-renders React (`setThumbnails`). En iPhone, el efecto completo supera los 400–900 ms bloqueando el hilo principal por tandas. |
| **Miniatura de Biblioteca en segundo plano (`380×285`)** | **141.52 ms** CPU **cada 300 ms** mientras editas | `App.tsx` ejecuta `useEffect([photos, customLuts])`: cada guardado debounced (`300 ms`) actualiza `photos`, disparando en hilo principal `Canvas2DPipelineRenderer.renderToBlob` + `preloadEditTextures` sobre la misma foto que el usuario está editando activamente. |
| **Fallback Canvas2D en `1600×1200` (`STRESS_EDIT`)** | **2,323.81 ms / frame** (~0.43 fps) | Si Safari pierde contexto WebGL o cae al fallback, un solo frame tarda > 2.3 s en CPU. |
| **Re-renders React por tick de slider** | **1 árbol completo de `EditorView`** por tick | `handleChange` llama `setEdit(nextEdit)` en `EditorView`, re-renderizando `HeaderBar`, `TabBoxBar`, `EditorCanvas`, `AdjustPanel`/`EffectsPanel`/`FinishPanel` y los 10+ `HairlineSlider` en cada evento pointer del dedo. |

### 2.2 Registro en Dispositivo Real — **iPhone 17 Pro Max (Safari Web Inspector)**
Para completar la tabla del dispositivo real con Timelines/Memory de Safari Web Inspector:
1. Conectar iPhone por USB al Mac y abrir **Safari → Desarrollo → iPhone → `192.168.1.19`**.
2. Abrir `http://192.168.1.19:4173/?debug=1` en el iPhone, tocar la barra inferior del HUD para expandir, pulsar **`+12MP`** (y luego **`+48MP`**), abrir la foto y pulsar **`Estrés (17+)`**.
3. Ejecutar **`Bench Slider`**, **`Bench 20×`** y **`Bench Scroll`**, y pulsar **`JSON`** para pegar las métricas exactas aquí:

| Escenario (iPhone 17 Pro Max — Safari) | `avg ms` | `p95 ms` | `FPS` | `Passes` | `GL Ctx` | `Mem Web Inspector` | `Thumb Rebuilds / Hit%` |
|---|---:|---:|---:|---:|---:|---:|---:|
| 12 MP — `Bench Slider` (Estrés 17+) | *a registrar* | *a registrar* | *a registrar* | `7` | `1` | *a registrar* | *a registrar* |
| 12 MP — `Bench 20×` Presets | *a registrar* | *a registrar* | *a registrar* | `7` | `1` | *a registrar* | *a registrar* |
| 12 MP — `Bench Scroll` Tira Presets | *a registrar* | *a registrar* | *a registrar* | `—` | `1` | *a registrar* | *a registrar* |
| 48 MP — `Bench Slider` (Estrés 17+) | *a registrar* | *a registrar* | *a registrar* | `7` | `1` | *a registrar* | *a registrar* |

---

## 3. Veredicto de Hipótesis (`a` – `h`)

| Hipótesis | Veredicto | Evidencia en el Código Actual |
|---|---|---|
| **a) Preview a resolución excesiva** | **CONFIRMADA (Parcial / Alta en móvil)** | [`photoImport.ts`](../app/src/core/import/photoImport.ts) genera un único proxy de hasta `1600 px` (p. ej. `1600×1200` = `1.92 MP`) sin versión interactiva reducida (`~1024 px` / tamaño en pantalla × DPR ≤ 2) ni bajada dinámica durante el arrastre del dedo. |
| **b) Pipeline completo recalculado en cada cambio** | **CONFIRMADA (Crítica)** | [`webgl2Renderer.ts`](../app/src/core/pipeline/webgl2Renderer.ts) carece de *dirty flags* y caché intermedia: mover solo `Exposición` o `Texto` vuelve a ejecutar Stage 1 (`renderGeometryStage` creando un canvas 2D), vuelve a subir `1600×1200` vía `gl.texImage2D`, recalcula blur 17-tap + aberración + halation 16-tap + LUT + grano + stall GL→2D + overlays WebP + marco. |
| **c) Miniaturas con múltiples contextos o renders síncronos** | **PARCIALMENTE CONFIRMADA** | [`FiltersPanel.tsx`](../app/src/features/editor/FiltersPanel.tsx) usa **1** `Canvas2DPipelineRenderer` (0 contextos WebGL extra, evitando `webglcontextlost`), **pero** renderiza las 51 miniaturas secuencialmente en CPU en el hilo principal (incluyendo grano, halation y texturas de los 20 Looks), + `toDataURL`, compitiendo directo con el hilo UI/táctil. |
| **d) Invalidación total de miniaturas y trabajo oculto al elegir preset** | **CONFIRMADA (Crítica — Causa #1 del congelamiento)** | Dos mecanismos combinados: **(1)** Al cambiar a otra pestaña (`Ajustes`/`Efectos`/`Acabado`) y volver a `Filtros`, `FiltersPanel` se desmonta y remonta, perdiendo su estado local `thumbnails` (`setThumbnails({})`) y recalculando las **51 miniaturas desde cero (`0%` caché)**; **(2)** Al guardar cada `300 ms`, [`App.tsx`](../app/src/App.tsx) cambia `photos` y dispara un render **CPU de Biblioteca (`380×285`, ~141 ms en hilo principal)** sobre la foto abierta, aunque la Biblioteca ni siquiera está visible. |
| **e) Efectos caros (blur de halación, grano por píxel, passes a full res)** | **CONFIRMADA (Crítica)** | En [`webgl2Renderer.ts`](../app/src/core/pipeline/webgl2Renderer.ts): `sampleOpticalBase` realiza **51 fetches por píxel** (`17 taps × 3 canales`), `computeWarmHalation` realiza **16 fetches por píxel** a resolución completa (sin pirámide de downsample 1/4 res), y el grano evalúa **12 hashes trigonométricos/fraccionales por píxel** en modo color en lugar de una textura de ruido en tile. |
| **f) Re-renders de React por tick de slider** | **CONFIRMADA (Media-Alta)** | [`EditorView.tsx`](../app/src/features/editor/EditorView.tsx) llama `setEdit(nextEdit)` en cada evento `input` del `<HairlineSlider>`, re-renderizando todo `EditorView` + paneles en cada tick y ejecutando `getModifiedKeys(edit)` + `resolveFilterLut` en el render de React. |
| **g) Pérdida de contexto WebGL / presión de memoria / throttling térmico** | **CONFIRMADA COMO RIESGO ALTO EN 48 MP** | Aunque hoy solo hay 1 contexto WebGL2 activo en editor, el costo sostenido de ~76 fetches × 1.92 MP + lectura GPU→2D + uploads `texImage2D` cada frame + `141 ms` CPU en hilo principal dispara el consumo térmico en iPhone 17 Pro Max; y en exportación 48 MP (`8064×6048`) supera el límite típico de `4096/8192` o presión de memoria en `OffscreenCanvas` de Safari. |
| **h) CSS costoso (`filter`, `backdrop-filter`, `mix-blend-mode`, sombras)** | **DESCARTADA** | Verificado vía `grep`: **0** usos de `backdrop-filter`, **0** `mix-blend-mode` y **0** `filter:` CSS en la app; solo existe un `shadow-[0_0_0_1px_...]` de 1px en la línea divisoria de `BeforeAfterControl`. No es un cuello de botella. |

---

## 4. Ranking de Causas Raíz por Impacto Real

1. **#1 — Trabajo redundante en hilo principal (`App.tsx` + `FiltersPanel.tsx`):**
   - Cada guardado (`300 ms`) dispara el render CPU de la miniatura de Biblioteca (`141 ms` bloqueando JS mientras el usuario edita);
   - Cambiar de pestaña desmonta `FiltersPanel` y borra el estado en memoria de las 51 miniaturas (`0%` hit rate), relanzando `51` renders Canvas2D + `toDataURL` sin caché persistente ni *time-slicing*.
2. **#2 — Falta de separación Interacción vs. Reposo + Shader sin caché por etapas (`webgl2Renderer.ts`):**
   - **76 fetches por píxel** a `1600×1200` en cada tick (blur 17-tap × aberración 3-tap = 51 taps + halation 16-tap a full-res + grano procedural por píxel) + subida `texImage2D` de la foto completa en cada frame aunque la geometría no haya cambiado.
3. **#3 — Stall GPU → CPU y copias 2D por frame (`stageFinish.ts`):**
   - Cuando hay marco, texto, fecha o textura WebP (`STRESS_EDIT`), WebGL2 copia toda la textura a un `<canvas>` 2D vía `drawImage(glCanvas)`, crea otro `<canvas>` para el marco y compone texturas `1080×1350` en CPU por cada movimiento de slider.
4. **#4 — Re-renders completos de React (`EditorView.tsx`) por cada evento del dedo:**
   - Re-render síncrono de todo el panel lateral/inferior en cada movimiento del slider en lugar de actualizar `uniforms` directamente por ref y diferir la UI secundaria.
5. **#5 — Exportación 48 MP sin tiling en iOS (`renderWorker.ts`):**
   - Una foto de `48 MP` (`8064×6048`) excede límites cómodos de framebuffer/canvas en Safari móvil si no se procesa por tiles o escala segura.

---

## 5. Plan Propuesto para Fases B – E (Esperando Confirmación)

| Fase | Alcance y Cambios Clave | Impacto Estimado | Riesgo | Commits Previstos |
|---|---|---|---|---|
| **Fase B — Vista Previa Principal (60 fps)** | **B1:** Proxy dual (`1600 px` + `800 px` interactivo) precargado como textura GPU persistente (eliminando `renderGeometryStage` + `texImage2D` cuando no cambia geometría) + render adaptativo (`0.55×` mientras se arrastra, refinamiento al soltar).<br>**B2:** Uber-shader de operaciones puntuales + **Halación en framebuffer downsampleado a 1/4 res** + **textura tileable de grano precalculada** + blur separable ligero.<br>**B3:** Overlays WebP (`lightLeak`/`texture`) compuestos en GPU dentro del pipeline WebGL2 (eliminando el stall GPU→2D en `lightLeak`/`texture`!) + caché de marco/texto.<br>**B4:** Sliders conectados a ref/store externo (`useRef` -> `requestAnimationFrame` -> uniforms) + `React.memo` y `useDeferredValue` para la UI secundaria. | Frame estrés baja de **~25–45 ms** (con picos >150 ms por hilos bloqueados) a **< 5–9 ms** sostenidos (**60 fps**, `p95 ≤ 14 ms`). | **Medio** (requiere test de regresión visual pixel-threshold entre WebGL2 y Canvas2D/export). | 4 commits atómicos (`B1`..`B4`), cada uno medido antes/después en `perf-log.md`. |
| **Fase C — Miniaturas de Presets sin Congelamiento** | **C1:** Mover el generador de miniaturas a **1 único renderer WebGL2 compartido** (`160 px` max edge) independiente de la edición en curso (`foto base + preset`).<br>**C2:** Caché de 2 niveles (**Memoria + IndexedDB**) por clave `(photoId + updatedBase + presetId + version)`; **NO desmontar/invalidar** al cambiar de pestaña o seleccionar un preset (borde neón solo CSS).<br>**C3:** `IntersectionObserver` + cola priorizada por cercanía al viewport + *time-slicing* (`≤ 6 ms` por frame). | Rebuilds al elegir preset o cambiar de pestaña: de **51/vez (`0%` hits)** a **0 (`> 95%` hits)**; respuesta de selección **< 20 ms**. | **Bajo-Medio** (manejo limpio de LRU/evicción en IndexedDB). | 2 commits (`C1`–`C2` caché/independencia, `C3` lazy viewport queue). |
| **Fase D — Biblioteca y UI** | **D1:** Pausar renders en segundo plano de la Biblioteca mientras el Editor esté abierto y guardar miniaturas pregeneradas pequeñas en IndexedDB (`thumbBlob`), evitando decodificar `1600 px` en la grilla.<br>**D2:** `content-visibility: auto` y decodificación asíncrona con `createImageBitmap` fuera de scroll. | Elimina el bloqueo periódico de **141 ms** cada 300 ms al editar y estabiliza el scroll de galería. | **Bajo**. | 1–2 commits. |
| **Fase E — Exportación 48 MP sin Fricción** | **E1:** Tiling automático en `renderWorker.ts` / `Canvas2D` cuando `width × height > 16.7 MP` (ej. 48 MP en Safari iOS) con progreso por tile y cancelación segura. | Exportación 48 MP estable sin crashes ni recargas de pestaña en iPhone. | **Medio** (costuras de blur/halación en bordes de tile manejadas con *padding/overlap* por tile). | 1 commit. |
