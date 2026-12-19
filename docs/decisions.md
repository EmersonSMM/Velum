# Registro de Decisiones de Arquitectura y Producto (ADR)

Este documento registra las decisiones técnicas, de diseño y de cumplimiento *clean-room* tomadas en cada fase del proyecto.

---

## ADR-001 — Frontera Clean-Room y Separación de Artefactos
- **Fecha:** 2026-12-15
- **Fase:** Fase 0 – Entorno
- **Estado:** Aprobada
- **Decisión:**
  - Todo material derivado de la app de referencia (copia del `.IPA`, descompresión temporal, capturas visuales de referencia, volcados de inspección) reside exclusivamente dentro de `/analysis-private/`, listado en `.gitignore` y excluido de cualquier build o empaquetado.
  - `/analysis/functional-spec.md` documentará únicamente comportamiento funcional en abstracto, flujos de usuario, formato de filtros en abstracto y matriz de pantallas, sin código descompilado, shaders, LUTs, textos ni assets del original.
  - Desde el inicio del repositorio no se introduce el nombre comercial de la app de referencia en código, documentación ni mensajes de commit.

## ADR-002 — Herramienta de Análisis Estático (REA)
- **Fecha:** 2026-12-15
- **Fase:** Fase 0 – Entorno
- **Estado:** Aprobada
- **Decisión:**
  - Confirmado **REA** (*Reverse Engineer Anything*, CLI `rea` v6.10.1 + servidor MCP `rea`).
  - Se comienza el análisis con las herramientas nativas de REA (bundle/plist/Mach-O/ObjC/Swift/recursos) y utilidades macOS (`unzip`, `plutil`, `otool`, `nm`, `objdump`).
  - Si el binario requiere descompilación más profunda para confirmar el pipeline, se instalará un backend compatible (p. ej. `rizin` o `ghidra`) previa evaluación.

## ADR-003 — Identidad de Marca Propia: Velum
- **Fecha:** 2026-12-15
- **Fase:** Fase 0 – Entorno
- **Estado:** Aprobada
- **Decisión:**
  - Nombre oficial del producto: **Velum**.
  - Idioma de la interfaz: **Bilingüe (ES / EN)** con detección inicial y conmutador minimalista.
  - Wordmark SVG e ícono originales se diseñarán desde cero en `/design/` (sin similitud estructural con la marca de referencia).

## ADR-004 — Stack Técnico Web
- **Fecha:** 2026-12-15
- **Fase:** Fase 0 – Entorno
- **Estado:** Aprobada
- **Decisión:**
  - **TypeScript + React + Vite + Tailwind CSS** (`npm`, Node v26.14.0).
  - Motor gráfico: **WebGL2** con fallback **Canvas 2D** y **Web Workers** para procesamiento de alta resolución.
  - Persistencia 100% local en navegador mediante **IndexedDB** + **PWA** instalable/offline.
  - Cero subida de fotos a servidores externos.

## ADR-005 — Principio Rector de UX Minimalista
- **Fecha:** 2026-12-15
- **Fase:** Fase 0 – Entorno
- **Estado:** Aprobada
- **Decisión:**
  - Evitar opciones innecesarias, botones que sobren, tecnicismos en la UI y textos irrelevantes.
  - Conservar una estructura editorial limpia, enfocada en la imagen y en controles esenciales y directos.

## ADR-006 — Suficiencia del Análisis Estático sin Descompilación Profunda
- **Fecha:** 2026-12-15
- **Fase:** Fase 1 – Análisis Funcional
- **Estado:** Adoptada
- **Contexto:** La inspección del bundle, `Info.plist`, modelo de persistencia (`*.momd` v23), catálogo de recursos (`Assets.car`), encabezados/secciones Mach-O y capturas visuales entregó >92% de visibilidad funcional completa.
- **Decisión:** No instalar `rizin` ni `ghidra`. Descompilar fórmulas numéricas internas o shaders no aporta valor funcional adicional y aumentaría el riesgo de contaminación *clean-room*.
- **Consecuencias:** Velum implementará curvas perceptuales, shaders WebGL2, LUTs y texturas 100% originales calibrados desde cero.

## ADR-007 — Almacenamiento Privado de la Blocklist de Marca
- **Fecha:** 2026-12-15
- **Fase:** Fase 1 – Análisis Funcional
- **Estado:** Adoptada
- **Decisión:** Todos los identificadores, dominios, esquemas y nombres comerciales extraídos de la app de referencia para la auditoría automatizada de Fase 4 se guardan únicamente en `/analysis-private/brand-blocklist.json` (excluido por `.gitignore`), manteniendo `/analysis/functional-spec.md` y todo archivo versionado completamente libre de rastros de marca.

## ADR-008 — Taxonomía de 4 Pestañas del Editor
- **Fecha:** 2026-12-15
- **Fase:** Fase 2 – Arquitectura y Diseño
- **Estado:** Aprobada
- **Decisión:** El editor se organiza en exactamente **4 pestañas** excluyentes: **Filtros**, **Ajustes**, **Efectos** y **Acabado** (Marcos + Fecha/Texto). Se omite una pestaña separada de historial; cada control modificado muestra un punto indicador lavanda (`6px` con borde `#111111`) y el editor provee Deshacer/Rehacer + Restablecer.

## ADR-009 — Ajustes Esenciales en MVP
- **Fecha:** 2026-12-15
- **Fase:** Fase 2 – Arquitectura y Diseño
- **Estado:** Aprobada
- **Decisión:** La barra de Ajustes expone los **9 controles esenciales**: Exposición, Contraste, Luces, Sombras, Calidez (Temperatura/Tinte), Saturación, Nitidez, Viñeta y Recorte. El esquema interno de `VelumEditDocument` y el motor WebGL2 reservan ranuras modulares para extensiones futuras (p. ej. Curvas/Balance de color) sin añadir ruido visual en el MVP.

## ADR-010 — Exportación por Lotes (.zip) y Sin Monetización Inicial
- **Fecha:** 2026-12-15
- **Fase:** Fase 2 – Arquitectura y Diseño
- **Estado:** Aprobada
- **Decisión:**
  - Exportar 1 foto descarga el archivo directamente (JPG/PNG a resolución original); exportar 2 o más fotos empaqueta automáticamente un `.zip` local en cliente (`fflate`).
  - H6 (monetización / paywall / marca de agua) queda desactivada por completo hasta nueva confirmación del usuario.


