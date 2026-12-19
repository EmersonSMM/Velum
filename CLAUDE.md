# Velum — guía para agentes

Editor fotográfico analógico para la web, 100 % local (React, TypeScript, Vite, WebGL2 con
respaldo Canvas2D, IndexedDB, PWA). La app vive en `app/`. Arquitectura en
`docs/architecture.md`, decisiones en `docs/decisions.md`.

## Comandos (desde `app/`)

```bash
npm install
npm run dev
npm run typecheck && npm test
npm run build
npm run audit:brand
```

## Reglas del proyecto

- **Clean-room** (`docs/clean-room-checklist.md`): nada de binarios, código, assets ni nombres
  de la app de referencia en el código, la documentación o los mensajes de commit.
  `analysis-private/` y `*.ipa` nunca se versionan.
- El repositorio es **público**: no subir claves, tokens ni datos personales.
- Las fotos del usuario no salen del dispositivo.

## Trabajo entre varios agentes o equipos

- `git pull` antes de empezar y `git push` al terminar.
- Para trabajar a la vez, cada uno en su propia rama.

## Pendientes (revisión de código del 2026-12-16)

Detectados leyendo el código, sin mediciones. Verificar antes de cambiar.

Rendimiento:
1. (Hecho) La exportación grande ya procesa cada mosaico en la GPU (`core/export/tiledExport.ts`,
   `tileContext` en el shader). Medido: ~34× más rápida que la CPU y coincide con el render completo.
   Pendiente: probar con fotos reales de 24-48 MP en un iPhone.
2. Cada guardado reescribe el registro completo de la foto, incluido el original
   (`core/storage/db.ts`). Separar binarios y documento de edición.
3. (Hecho) El ZIP por lotes se arma en streaming (`core/export/zipBuilder.ts`): cada foto pasa al
   archivo y se libera antes de la siguiente. Pendiente: medir pico de memoria con 20+ fotos grandes en iPhone.
4. Menores: JavaScript sin dividir, texturas decodificadas que no se liberan, los 50 LUT se
   generan al abrir Filtros, `sampleLut3D` asigna memoria en cada píxel.

Exportación en móvil: en pantallas táctiles con Web Share (`core/export/shareFiles.ts`) el diálogo ofrece
"Guardar en Fotos" (hoja de compartir) en vez de descargar; el enlace a la guía de estilos solo sale con `?debug=1`.
Pendiente: probar en un iPhone y un Android reales.

Interfaz móvil: el recorte es interactivo (`features/editor/CropOverlay.tsx`; la foto se muestra completa con un
marco que se arrastra, y los ratios 1:1, 4:5, 3:2, 16:9 o Libre). El zoom de la página está desactivado
(`index.html`, `index.css`, `main.tsx`). Botón "Instalar app" en `features/install/` (PWA: Chrome usa el diálogo
nativo; iPhone muestra instrucciones). Si la exportación falla, abrir la web con `?debug=1` muestra la causa real.

Tamaño de letra: usar `text-velum-8/9/10/11`, `text-xs`, `text-sm` (escalan según pantalla y el botón "Aa",
definido en `index.css`); no escribir `text-[11px]` fijo.

Privacidad y robustez:
- `app/index.html` carga fuentes de Google; alojarlas en el proyecto.
- Falta Content-Security-Policy.
- La importación de `.cube` no limita el tamaño del archivo.
- Un ajuste se puede perder si se cierra la pestaña antes del guardado diferido.
- Con `?debug=1`, React avisa de una actualización de `PerfDebugOverlay` durante el render de
  `EditorView`.
- `npm audit`: avisos solo en dependencias de desarrollo; los críticos exigen subir `vitest`
  de versión mayor.
