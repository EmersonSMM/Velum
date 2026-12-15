# Registro de Optimizaciones y Mediciones Antes/Después (`perf-log.md`) — **Velum**

Cada optimización de las Fases B–E se registra en su propio commit con su medición comparativa antes/después. Si una optimización no mejora o introduce regresión visual, se revierte.

---

| Commit / Fase | Cambio Aplicado | `avg ms` (Antes → Después) | `p95 ms` (Antes → Después) | `FPS` (Antes → Después) | `Thumb Rebuilds` / `Hit%` | Resultado / Decisión |
|---|---|---|---|---|---|---|
| **Fase A (Baseline)** | Instrumentación `?debug=1` + banco 12 MP / 48 MP + medición CPU base | CPU lote 50 thumbs: `142.85 ms`<br>CPU miniatura Lib: `141.52 ms`<br>CPU fallback 1600px: `2,323.81 ms`<br>Shader: `76 fetches/px`, `7 passes/frame` | *Pendiente medición en iPhone real vía `?debug=1`* | *Pendiente iPhone* | `1` rebuild completo (`51` thumbs) por montaje / `0%` hits | **Línea base registrada** (ver [`perf-baseline.md`](./perf-baseline.md)). |
| **B1 (Dual Proxy + Stage 1 Cache)** | Proxy dual (`1600 px` + `≤1024 px` interactivo), escala adaptativa al viewport (`dpr ≤ 2`, bajada dinámica >12 ms y refinamiento `140 ms` al soltar) y caché de Stage 1 (`renderGeometryStage` + `texImage2D` saltados si no cambia geometría) | `Stage 1` en slider no geométrico: `1` alloc + `7.68 MB` `texImage2D` → **`0` alloc / `0 MB` upload**<br>Passes en estrés (`webgl2`): `7` → **`6`** (o `2` sin overlays)<br>Área de píxeles en drag: `1.92 MP` → **~`0.35–0.85 MP`** adaptativo | *Pendiente confirmación en iPhone vía `?debug=1`* | *A verificar* | Sin cambios (Fase C) | **Conservado** (`typecheck`, `35/35` tests, `vite build` en verde). |
