# Reporte de Auditoría Clean-Room y Marca — **Velum**

> **Estado más reciente:** `PASS (0 findings)`  
> **Última ejecución (UTC):** `2026-12-15T23:05:39.703Z`  
> **Script ejecutor:** [`scripts/brand-audit.mjs`](../scripts/brand-audit.mjs) (`node scripts/brand-audit.mjs --write-report`)

---

## 1. Resumen de la Última Ejecución

> **Resultado:** `PASS (0 findings)` — Cero coincidencias en rutas, código fuente, assets, manifest PWA, `package.json`, comentarios, build/sourcemaps, documentación e historial Git.

| Métrica | Valor |
|---|---|
| **Estado CI** | `PASS (0 findings)` |
| **Archivos escaneados (rutas + contenido)** | 163 (83 de texto/código/SVG/JSON/sourcemaps, 80 binarios verificados por ruta) |
| **Objetivos presentes auditados** | `.gitignore`, `README.md`, `analysis`, `app/dist`, `app/index.html`, `app/package.json`, `app/public`, `app/src`, `app/vite.config.ts`, `design`, `docs`, `scripts` |
| **Objetivos opcionales ausentes** | Ninguno (todos los objetivos están presentes) |
| **Commits Git inspeccionados** | 0 commits yet (repository initialized, no commits) |
| **Reglas activas (decodificadas en memoria)** | 50 reglas totales (tokens de marca: 14, IDs de paquete/equipo: 5, dominios/esquemas: 15, cadenas EXIF: 1, nombres de packs de referencia: 15) |
| **Blocklist privada local (`/analysis-private/`)** | Detectada y fusionada en tiempo de ejecución (no versionada) |

---

## 2. Alcance y Verificaciones Ejecutadas

El auditor automatizado (sin dependencias externas, compatible con CI) valida que ningún rastro de la app de referencia entre en el repositorio versionado ni en los artefactos de compilación:

| Categoría verificada | Alcance concreto | Método de verificación |
|---|---|---|
| **Código fuente y comentarios** | `app/src/**` (TypeScript, React, WebGL2/Canvas2D, Web Worker, i18n, tests) | Subcadena insensible a mayúsculas + límites de palabra (`\b...\b`) para nombres cortos de packs |
| **Assets e identidad visual** | `app/public/**`, `design/brand/**`, `design/styleguide/**`, `design/tokens.json` | Inspección de SVG, HTML, JSON y nombres de archivo |
| **Manifest PWA y HTML** | `app/index.html`, `app/vite.config.ts`, `app/dist/manifest.webmanifest` | Verificación de `name`, `short_name`, descripciones, íconos y meta tags |
| **Metadatos de paquete** | `app/package.json` | Verificación de `name`, `description`, scripts y dependencias |
| **Nombres de archivo y rutas** | Todos los objetivos auditados (incluyendo archivos binarios) | Evaluación de cada ruta relativa completa contra todas las reglas |
| **Build de producción y sourcemaps** | `app/dist/**` (JS empaquetado, CSS, Service Worker, Workbox, `*.map`) | Escaneo íntegro del artefacto compilado cuando existe |
| **Historial de commits Git** | `git log --all --format=%s%n%b` | Escaneo de asuntos y cuerpos de todos los commits (tolerante a repos con 0 commits) |
| **Cadenas EXIF y exportación** | Código de lectura/exportación EXIF y metadatos de salida | Verificación de ausencia de firmas de software de referencia en código y salida |
| **Estilos, recetas y filtros** | Catálogo de filtros, presets `.velum.json`, parser `.cube`, documentación | Validación de nomenclatura 100% original de **Velum** |

**Exclusiones estrictas del escaneo:** `node_modules/`, `.git/`, `/analysis-private/` y `*.ipa` (aislados permanentemente por `.gitignore` según ADR-001 y ADR-007).

---

## 3. Lista de Diferenciación Visual (Clean-Room)

La diferenciación visual respecto a cualquier aplicación de referencia se verifica antes de cada entrega. Las capturas comparativas lado a lado residen **exclusivamente** en `/analysis-private/` (excluido de Git y de cualquier compilación):

- [x] **Wordmark original:** Tipografía editorial propia **Velum** diseñada desde cero en [`design/brand/velum-wordmark.svg`](../design/brand/velum-wordmark.svg), sin similitud estructural, ligaduras ni proporciones heredadas.
- [x] **Ícono y favicon originales:** Monograma geométrico propio de apertura/velo en [`design/brand/velum-icon.svg`](../design/brand/velum-icon.svg), [`app/public/icon.svg`](../app/public/icon.svg) y [`app/public/favicon.svg`](../app/public/favicon.svg).
- [x] **Copy y microcopy bilingüe (ES/EN):** Redacción original e idiomática en [`app/src/i18n/messages.ts`](../app/src/i18n/messages.ts), sin reutilizar eslóganes, pantallas promocionales ni cadenas de la referencia.
- [x] **Composición de pantallas y ergonomía web:** Arquitectura minimalista propia de **4 pestañas excluyentes** (`Filtros · Ajustes · Efectos · Acabado`), **9 ajustes esenciales**, paleta editorial propia (`#FAFAF8`, `#111111`, acento funcional `#D8FF1F` con doble contorno accesible) y diseño adaptable móvil/escritorio documentado en [`design/styleguide/index.html`](../design/styleguide/index.html).
- [x] **Catálogo y pipeline 100% propios:** Nombres de filtros originales de Velum, LUTs generados proceduralmente e importación estándar de archivos `.cube` y recetas `.velum.json`.

---

## 4. Reproducción Local y en CI

```bash
# Verificar limpieza de marca (falla con código de salida 1 si encuentra cualquier rastro)
node scripts/brand-audit.mjs

# Verificar y regenerar este reporte con marca de tiempo actualizada
node scripts/brand-audit.mjs --write-report
```
