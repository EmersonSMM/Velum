# Lista de Verificación Clean-Room — **Velum**

Este documento mapea las **6 reglas de cumplimiento *clean-room*** del proyecto a evidencias concretas y verificables dentro del repositorio.

---

## Matriz de Cumplimiento (6 Reglas Clean-Room)

| # | Regla Clean-Room | Estado | Evidencia Verificable en el Repositorio |
|---|---|---|---|
| **1** | **Aislamiento estricto de artefactos de referencia:** Ningún binario `.ipa`, descompresión, captura de referencia ni blocklist en texto plano entra al control de versiones ni a los builds web. | **Cumplida** | - [`.gitignore`](../.gitignore): excluye `/analysis-private/`, `analysis-private/`, `*.ipa` y `*.mobileprovision`.<br>- [`docs/decisions.md`](decisions.md) (**ADR-001** y **ADR-007**): formalizan la frontera clean-room y el almacenamiento privado de la blocklist.<br>- [`app/vite.config.ts`](../app/vite.config.ts): empaqueta exclusivamente activos dentro de `app/`. |
| **2** | **Análisis exclusivamente funcional y abstracto:** La especificación documenta flujos, pantallas y pipeline en abstracto, sin código descompilado, shaders, LUTs, textos ni activos del original. | **Cumplida** | - [`analysis/functional-spec.md`](../analysis/functional-spec.md): redactada 100 % en abstracto con taxonomía curada para Velum.<br>- [`docs/decisions.md`](decisions.md) (**ADR-006**): confirma la suficiencia del análisis estático sin descompilación profunda de fórmulas o shaders. |
| **3** | **Implementación 100 % original desde cero:** El esquema de edición, parser `.cube`, motor de renderizado, persistencia y pruebas se escriben desde cero sin portar código ni assets propietarios. | **Cumplida** | - [`app/src/core/types/edit.ts`](../app/src/core/types/edit.ts): esquema original `VelumEditDocument` v1 y `VelumRecipeFile`.<br>- [`app/src/core/lut/cubeParser.ts`](../app/src/core/lut/cubeParser.ts) + [`cubeParser.test.ts`](../app/src/core/lut/cubeParser.test.ts): parser `.cube` y muestreador trilineal propio.<br>- [`app/src/core/utils/editDiff.ts`](../app/src/core/utils/editDiff.ts) + [`editDiff.test.ts`](../app/src/core/utils/editDiff.test.ts): validación de recetas e historial.<br>- [`app/src/core/storage/db.ts`](../app/src/core/storage/db.ts): base IndexedDB local `velum-local-db`. |
| **4** | **Identidad visual, tipografía y copy propios:** Marca, wordmark, ícono, paleta, diseño de pantallas y textos bilingües (ES/EN) originales y claramente diferenciados. | **Cumplida** | - [`design/brand/velum-wordmark.svg`](../design/brand/velum-wordmark.svg) y [`design/brand/velum-icon.svg`](../design/brand/velum-icon.svg).<br>- [`app/public/icon.svg`](../app/public/icon.svg) y [`app/public/favicon.svg`](../app/public/favicon.svg).<br>- [`design/tokens.json`](../design/tokens.json) y [`design/styleguide/index.html`](../design/styleguide/index.html).<br>- [`app/src/i18n/messages.ts`](../app/src/i18n/messages.ts): microcopy original bilingüe ES/EN.<br>- [`docs/decisions.md`](decisions.md) (**ADR-003**, **ADR-005**, **ADR-008**, **ADR-009**). |
| **5** | **Cero rastros de marca o identificadores heredados (CI):** Auditoría automatizada que verifica código, assets, manifest, `package.json`, build/sourcemaps, comentarios, rutas e historial Git. | **Cumplida** | - [`scripts/brand-audit.mjs`](../scripts/brand-audit.mjs): auditor Node ESM sin dependencias; almacena la blocklist CI únicamente codificada en Base64 (decodificada en memoria) y fusiona opcionalmente `/analysis-private/brand-blocklist.json` en local; devuelve código de salida `1` ante cualquier hallazgo.<br>- [`docs/brand-clean-report.md`](brand-clean-report.md): reporte verificable de la última ejecución (`PASS (0 findings)`). |
| **6** | **Privacidad 100 % local, sin evasión DRM y licencias abiertas auditadas:** Sin subida de fotos a servidores externos, sin rastreadores, sin elusión de licencias/DRM y con dependencias permisivas documentadas. | **Cumplida** | - [`docs/architecture.md`](architecture.md): arquitectura 100 % cliente (IndexedDB + WebGL2/Canvas2D + Web Worker + PWA offline).<br>- [`docs/decisions.md`](decisions.md) (**ADR-004**, **ADR-010**): sin servidor externo ni monetización intrusiva.<br>- [`docs/licenses.md`](licenses.md): inventario completo de dependencias (`MIT`, `ISC`, `Apache-2.0`) y fuentes (`OFL-1.1`). |

---

## Procedimiento de Verificación Continua

Ejecuta los siguientes comandos antes de cada publicación o PR:

```bash
# 1. Auditoría automatizada de limpieza de marca (debe salir con código 0)
node scripts/brand-audit.mjs

# 2. Verificación de tipos y pruebas unitarias
cd app && npm run typecheck && npm test

# 3. Compilación de producción y re-auditoría incluyendo app/dist
cd app && npm run build
cd .. && node scripts/brand-audit.mjs --write-report
```
