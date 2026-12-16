# Crear e Importar Filtros y Recetas — **Velum**

Velum permite ampliar tu laboratorio de color con dos formatos abiertos y portables, procesados **100 % en local** en tu navegador (IndexedDB, sin subir archivos a ningún servidor):

1. **Archivos `.cube` (3D LUT)** — tablas de color estándar compatibles con DaVinci Resolve, Photoshop, Lightroom y herramientas de colorimetría.
2. **Archivos `.velum.json` (Recetas / *Recipes*)** — presets paramétricos completos que combinan filtro, ajustes tonales, grano, efectos ópticos y acabado editorial.

---

## 1. Archivos `.cube` (3D LUT)

### Especificación compatible (*Adobe / Iridas `.cube`*)

El parser nativo de Velum ([`app/src/core/lut/cubeParser.ts`](../app/src/core/lut/cubeParser.ts)) valida y evalúa archivos `.cube` 3D con interpolación trilineal exacta en GPU (WebGL2 `TEXTURE_3D` / atlas 2D) y en el respaldo CPU (Canvas 2D).

| Directiva | Requerida | Descripción |
|---|---|---|
| `TITLE "Nombre"` | Opcional | Nombre visible del filtro en Velum (si se omite, se usa el nombre del archivo). |
| `LUT_3D_SIZE N` | **Sí** | Dimensión cúbica del retículo (`N` entero entre `2` y `65`). Debe contener exactamente $N^3$ filas RGB. |
| `DOMAIN_MIN r g b` | Opcional | Límite inferior de entrada por canal. Por defecto: `0.0 0.0 0.0`. |
| `DOMAIN_MAX r g b` | Opcional | Límite superior de entrada por canal. Por defecto: `1.0 1.0 1.0`. |
| `LUT_3D_INPUT_RANGE min max` | Opcional | Atajo uniforme para definir dominio mínimo y máximo igual en los tres canales. |
| `# comentario` | Opcional | Líneas o fragmentos iniciados por `#` se ignoran automáticamente. |

> **Notas importantes:**
> - **Orden de canales RGB (*RGB order*):** El canal **rojo (R)** varía más rápido, el **verde (G)** es intermedio y el **azul (B)** varía más lento (orden estándar `.cube`).
> - **Tamaños probados (*Tested sizes*):** `17` (ligero), **`33` (recomendado por equilibrio entre precisión y tamaño)** y `65` (máxima precisión para gradaciones sutiles).
> - **Solo 3D LUT:** Los archivos 1D (`LUT_1D_SIZE`) no se admiten; exporta siempre como **3D LUT**.

### Ejemplo mínimo válido (`.cube` identidad 2×2×2)

```text
# Ejemplo mínimo de 3D LUT identidad (2x2x2 = 8 filas)
TITLE "Velum Neutral 2x2"
LUT_3D_SIZE 2
DOMAIN_MIN 0.0 0.0 0.0
DOMAIN_MAX 1.0 1.0 1.0

0.000000 0.000000 0.000000
1.000000 0.000000 0.000000
0.000000 1.000000 0.000000
1.000000 1.000000 0.000000
0.000000 0.000000 1.000000
1.000000 0.000000 1.000000
0.000000 1.000000 1.000000
1.000000 1.000000 1.000000
```

### Cómo exportar un `.cube` desde editores externos
- **DaVinci Resolve:** Clic derecho sobre el clip en la página *Color* → *Generate LUT* → **33 Point Cube** (`.cube`).
- **Adobe Photoshop:** *Archivo* → *Exportar* → *Tablas de consulta de colores...* → marcar **CUBE** con puntos de cuadrícula `33` (o `65`).
- **Importación en Velum:** Abre la pestaña **Filtros** (*Filters*) → **Importar** (*Import*) y selecciona el archivo `.cube`. Aparecerá de inmediato en la categoría **Importados** (*Custom*) con control de **Intensidad** (*Intensity*, `0–100 %`).

---

## 2. Recetas Paramétricas `.velum.json` (Schema v1)

Una receta `.velum.json` guarda un documento no destructivo completo (`VelumRecipeFile`, validado estrictamente por [`parseVelumRecipe`](../app/src/core/utils/editDiff.ts)). Es ideal para compartir estilos ligeros (< 2 KB) sin adjuntar binarios.

### Ejemplo listo para copiar y pegar (`warm-gallery.velum.json`)

```json
{
  "format": "velum-recipe",
  "schemaVersion": 1,
  "name": "Galería Cálida 400",
  "createdAt": "2026-12-15T12:00:00.000Z",
  "edit": {
    "schemaVersion": 1,
    "geometry": {
      "crop": { "x": 0, "y": 0, "w": 1, "h": 1 },
      "rotation90": 0,
      "straighten": 0,
      "flipH": false,
      "flipV": false
    },
    "filter": {
      "id": null,
      "intensity": 0.85
    },
    "adjust": {
      "exposure": 6,
      "contrast": 14,
      "highlights": -18,
      "shadows": 12,
      "temperature": 16,
      "tint": 4,
      "saturation": -8,
      "sharpen": 15,
      "vignette": -14
    },
    "effects": {
      "grain": {
        "amount": 28,
        "size": "medium",
        "color": false
      },
      "halation": {
        "amount": 22,
        "radius": 0.45
      },
      "blur": 0,
      "aberration": 8,
      "lightLeak": {
        "id": null,
        "intensity": 0,
        "rotation90": 0
      },
      "texture": {
        "id": null,
        "intensity": 0,
        "rotation90": 0
      }
    },
    "finish": {
      "frame": {
        "id": "clean",
        "margin": 24,
        "rotation90": 0
      },
      "dateStamp": {
        "enabled": true,
        "source": "exif",
        "format": "yy-mm-dd",
        "glow": true
      },
      "text": null
    }
  }
}
```

### Rangos de referencia rápida (`schemaVersion: 1`)

| Sección | Campos principales | Rango / Valores válidos |
|---|---|---|
| `filter` | `id`, `intensity` | `string \| null`, `0..1` |
| `adjust` | `exposure`, `contrast`, `highlights`, `shadows`, `temperature`, `tint`, `saturation`, `vignette` | `-100..+100` |
| `adjust` | `sharpen` | `0..100` |
| `geometry` | `crop` (`x, y, w, h`), `rotation90`, `straighten`, `flipH`, `flipV` | `[0, 1]`, `0 \| 90 \| 180 \| 270`, `-45..+45`, `boolean` |
| `effects.grain` | `amount`, `size`, `color` | `0..100`, `"fine" \| "medium" \| "coarse"`, `boolean` |
| `effects.halation` | `amount`, `radius` | `0..100`, `0..1` |
| `effects` | `mist`, `fade`, `blur`, `aberration` | `0..100` |
| `finish.frame` | `id`, `margin`, `rotation90` | `null \| "clean" \| "film" \| "film-8mm" \| "medium-6x7" \| "slide" \| "overscan" \| "instant" \| "rounded" \| "contact"`, `0..100`, `0 \| 90 \| 180 \| 270` |
| `finish.dateStamp` | `enabled`, `source`, `format`, `glow` | `boolean`, `"exif" \| "today" \| "custom"`, `"yy-mm-dd" \| "yyyy.mm.dd" \| "dd.mm.yy"`, `boolean` |

### Guardar, exportar e importar recetas
- **Desde el Editor:** Ajusta tu foto y pulsa **Guardar estilo** (*Save Style*) para almacenarlo en IndexedDB o exportarlo como `.velum.json`.
- **Importar:** Selecciona cualquier `.velum.json` desde el gestor de estilos; Velum valida automáticamente el esquema antes de aplicarlo o guardarlo.
- **Packs `.cube` open source:** Puedes descargar LUTs bajo licencia MIT desde repositorios abiertos como [`YahiaAngelo/Film-Luts`](https://github.com/YahiaAngelo/Film-Luts) o generar los tuyos con [`JanLohse/spectral_film_lut`](https://github.com/JanLohse/spectral_film_lut) e importarlos directamente en **Filtros → Propios → Importar (.cube / .json)**.
- **Privacidad:** Tanto los `.cube` como las recetas `.velum.json` permanecen exclusivamente en el almacenamiento local de tu navegador.
