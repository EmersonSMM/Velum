# Velum

**Estudio fotográfico analógico editorial para la web.**  
Minimalista, no destructivo, bilingüe (**ES / EN**) y **100 % local** en tu navegador.

---

## Privacidad 100 % Local

Velum está diseñado bajo un principio estricto de privacidad: **tus fotografías nunca salen de tu dispositivo**.

- Todas las imágenes originales, vistas previas, estilos guardados y LUTs `.cube` se almacenan localmente en **IndexedDB** (`velum-local-db`).
- Todo el procesamiento de imagen (edición interactiva y exportación a resolución completa > 20 MP) ocurre en el cliente mediante **WebGL2**, respaldo **Canvas 2D** y **Web Workers**.
- **PWA instalable y 100 % offline:** funciona sin conexión tras la primera carga, sin cuentas obligatorias, sin subidas a la nube y sin rastreadores.

---

## Capacidades Principales

- **Edición no destructiva:** Cada fotografía conserva su binario original inmutable separado de su documento paramétrico (`VelumEditDocument` v1), con Deshacer / Rehacer y Restablecer por sección.
- **Editor minimalista de 4 pestañas:**
  1. **Filtros (*Filters*):** Catálogo original con control de intensidad (`0–100 %`), favoritos e importación de archivos estándar `.cube` (3D LUT) y recetas `.velum.json`.
  2. **Ajustes (*Adjust*):** Los 9 controles esenciales — Exposición, Contraste, Luces, Sombras, Calidez (Temperatura/Tinte), Saturación, Nitidez, Viñeta y Recorte/Geometría.
  3. **Efectos (*Effects*):** Grano procedural invariante a la resolución, halación cálida, desenfoque óptico, aberración cromática, fugas de luz y texturas orgánicas.
  4. **Acabado (*Finish*):** Marcos editoriales con margen proporcional, sello de fecha EXIF/personalizado y texto minimalista.
- **Flujo por lotes:** Selección múltiple en biblioteca, copiar/pegar edición entre fotografías y exportación directa (archivo individual o empaquetado `.zip` local con `fflate` al exportar 2 o más fotos).
- **Invariancia de resolución:** Paridad visual entre la vista previa interactiva (`1600 px`) y la exportación final en JPG o PNG a resolución original.

---

## Inicio Rápido

Requiere **Node.js ≥ 20** y `npm`.

```bash
cd app
npm install
npm run dev
```

Compilación de producción y vista previa local:

```bash
cd app
npm run build
npm run preview
```

---

## Pruebas y Auditoría de Marca

```bash
# Pruebas unitarias (Vitest)
cd app && npm test

# Verificación de tipos TypeScript
cd app && npm run typecheck

# Auditoría automatizada clean-room / marca (sale con código 0 si está limpio, 1 en CI si hay hallazgos)
node scripts/brand-audit.mjs

# Ejecutar auditoría y regenerar docs/brand-clean-report.md
node scripts/brand-audit.mjs --write-report
```

---

## Documentación y Diseño

- [Arquitectura técnica (`docs/architecture.md`)](docs/architecture.md)
- [Crear e importar filtros `.cube` y recetas `.velum.json` (`docs/creating-filters.md`)](docs/creating-filters.md)
- [Decisiones de arquitectura y producto (`docs/decisions.md`)](docs/decisions.md)
- [Lista de verificación clean-room (`docs/clean-room-checklist.md`)](docs/clean-room-checklist.md)
- [Reporte de auditoría de marca (`docs/brand-clean-report.md`)](docs/brand-clean-report.md)
- [Inventario de licencias y tipografía (`docs/licenses.md`)](docs/licenses.md)
- [Guía de estilo interactiva (`design/styleguide/index.html`)](design/styleguide/index.html)
