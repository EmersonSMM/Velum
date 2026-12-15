# Inventario de Licencias de Terceros y Tipografía — **Velum**

Este documento lista todas las dependencias directas de ejecución y desarrollo declaradas en [`app/package.json`](../app/package.json), así como las familias tipográficas abiertas utilizadas por **Velum**. Todas las licencias son permisivas y compatibles con distribución comercial y de código abierto.

---

## 1. Dependencias de Ejecución (*Runtime Dependencies*)

| Paquete | Rango en `package.json` | Licencia (SPDX) | Uso en Velum |
|---|---|---|---|
| `react` | `^19.1.0` | **MIT** | Biblioteca de interfaz reactiva |
| `react-dom` | `^19.1.0` | **MIT** | Renderizado DOM de React |
| `idb` | `^8.0.3` | **ISC** | Envoltorio tipado basado en promesas para IndexedDB local (`velum-local-db`) |
| `fflate` | `^0.8.2` | **MIT** | Empaquetado `.zip` 100 % cliente para exportaciones por lotes |
| `exifr` | `^7.1.3` | **MIT** | Lectura local de metadatos EXIF (orientación y fecha de captura) |

---

## 2. Dependencias de Desarrollo y Compilación (*Dev Dependencies*)

| Paquete | Rango en `package.json` | Licencia (SPDX) | Uso en Velum |
|---|---|---|---|
| `vite` | `^6.3.2` | **MIT** | Servidor de desarrollo y empaquetador de producción |
| `@vitejs/plugin-react` | `^4.4.1` | **MIT** | Integración de React y Fast Refresh en Vite |
| `vite-plugin-pwa` | `^1.0.0` | **MIT** | Generación de Service Worker (Workbox) y manifest PWA offline |
| `tailwindcss` | `^4.1.4` | **MIT** | Sistema de utilidades CSS sobre tokens editoriales propios |
| `@tailwindcss/vite` | `^4.1.4` | **MIT** | Plugin nativo de Tailwind CSS v4 para Vite |
| `typescript` | `^5.8.3` | **Apache-2.0** | Compilación y verificación estática de tipos |
| `vitest` | `^3.1.2` | **MIT** | Motor de pruebas unitarias y de integración |
| `@testing-library/react` | `^16.3.0` | **MIT** | Utilidades de pruebas centradas en el usuario para componentes React |
| `jsdom` | `^26.1.0` | **MIT** | Entorno DOM ligero para pruebas en Node |
| `@types/react` | `^19.1.2` | **MIT** | Definiciones de tipos TypeScript para React |
| `@types/react-dom` | `^19.1.2` | **MIT** | Definiciones de tipos TypeScript para React DOM |

---

## 3. Tipografía Abierta (*Open Typography*)

Las fuentes editoriales de Velum se utilizan bajo la licencia **SIL Open Font License 1.1 (`OFL-1.1`)**:

| Familia | Licencia (SPDX) | Rol en el sistema de diseño |
|---|---|---|
| **Instrument Serif** | **OFL-1.1** (SIL Open Font License 1.1) | Titulares editoriales y acentos de galería |
| **Inter** | **OFL-1.1** (SIL Open Font License 1.1) | Interfaz principal, controles y microcopy bilingüe |
| **DM Mono** | **OFL-1.1** (SIL Open Font License 1.1) | Lecturas numéricas, valores de sliders y sello de fecha |

---

## 4. Activos y Código Propios de Velum

- **Identidad visual:** Wordmark (`design/brand/velum-wordmark.svg`), ícono (`design/brand/velum-icon.svg`, `app/public/icon.svg`, `app/public/favicon.svg`) y sistema de tokens (`design/tokens.json`, `app/src/styles/tokens.css`) creados desde cero para **Velum**.
- **Motor de imagen, filtros y texturas:** Parser `.cube` (`app/src/core/lut/cubeParser.ts`), catálogo de 30 LUTs propios (`app/src/core/filters/catalog.ts`), 20 recetas curadas (`app/src/core/filters/curatedLooks.ts`), 20 texturas raster WebP de alta resolución (`app/public/textures/*.webp`, sintetizadas localmente mediante `scripts/generate-textures.py` con `Pillow` y `NumPy`), modelo paramétrico (`app/src/core/types/edit.ts`), utilidades de diff/recetas (`app/src/core/utils/editDiff.ts`) y pipeline gráfico escritos 100 % en *clean-room* sin incorporar shaders, LUTs ni texturas propietarias de terceros.
- **Script de auditoría:** [`scripts/brand-audit.mjs`](../scripts/brand-audit.mjs) no tiene dependencias externas (usa exclusivamente módulos estándar de Node.js).
