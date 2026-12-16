import type { LutPayload } from '../pipeline/types';
import type { VelumCustomLutRecord } from '../types/edit';

/** Built-in filter taxonomy plus collection/custom views for the filter strip. */
export type FilterCategory =
  | 'all'
  | 'looks'
  | 'favorites'
  | 'film'
  | 'bw'
  | 'vintage'
  | 'moody'
  | 'warm'
  | 'cool'
  | 'custom';

/** Category subset assigned to Velum's built-in filmic filters. */
export type BuiltInFilterCategory = 'film' | 'bw' | 'vintage' | 'moody' | 'warm' | 'cool';

/** Metadata and lazy 3D LUT generator for a built-in Velum filter. */
export interface BuiltInFilterDefinition {
  id: string;
  labelEs: string;
  labelEn: string;
  category: BuiltInFilterCategory;
  getLut: () => LutPayload;
}

/** Lattice dimension N for all built-in procedural 3D LUTs (17^3 = 4,913 entries). */
export const BUILTIN_LUT_SIZE = 17;

type RgbTriple = [number, number, number];

interface HueSculpt {
  /** Target hue center in degrees [0, 360). */
  centerDeg: number;
  /** Half-width of Gaussian bell in degrees. */
  widthDeg: number;
  /** Hue rotation in degrees. */
  hueShiftDeg?: number;
  /** Saturation multiplier around 1.0. */
  satScale?: number;
  /** Additive luminance shift in [-0.15, 0.15]. */
  lumaShift?: number;
}

interface ColorFilmRecipe {
  kind: 'color';
  /** Exposure bias in stops (-0.25..+0.25). */
  exposureBias: number;
  /** S-curve contrast strength (-0.4..+0.6). */
  contrast: number;
  /** Midtone gamma curve (<1 lifts mids, >1 deepens mids). */
  midGamma: number;
  /** Matte black toe lift in [0, 0.08]. */
  toeLift: number;
  /** Soft highlight shoulder rolloff strength in [0, 0.35]. */
  shoulder: number;
  /** Upper paper-white ceiling in [0.92, 1.0]. */
  whiteCeiling: number;
  /** Global chroma scale. */
  saturation: number;
  /** Vibrance adjustment boosting low-chroma hues while protecting saturated colors. */
  vibrance: number;
  /** Subtle row-normalized 3x3 dye cross-talk matrix (rows: R, G, B). */
  matrix: [RgbTriple, RgbTriple, RgbTriple];
  /** Shadow split-tone tint (subtle RGB deltas). */
  shadowTint: RgbTriple;
  /** Midtone split-tone tint (subtle RGB deltas). */
  midtoneTint: RgbTriple;
  /** Highlight split-tone tint (subtle RGB deltas). */
  highlightTint: RgbTriple;
  /** Selective per-hue sculpting passes. */
  hueSculpts: readonly HueSculpt[];
}

interface MonochromeFilmRecipe {
  kind: 'bw';
  /** Spectral luminance weights [wR, wG, wB], summing to 1.0. */
  channelWeights: RgbTriple;
  /** Exposure bias in stops. */
  exposureBias: number;
  /** S-curve contrast strength. */
  contrast: number;
  /** Midtone gamma curve. */
  midGamma: number;
  /** Matte toe lift in [0, 0.08]. */
  toeLift: number;
  /** Deep shadow compression before toe lift. */
  shadowCompress: number;
  /** Highlight shoulder rolloff. */
  shoulder: number;
  /** Upper paper-white ceiling. */
  whiteCeiling: number;
  /** Subtle archival toner tint in shadows (kept near-neutral). */
  shadowTone: RgbTriple;
  /** Subtle archival toner tint in highlights (kept near-neutral). */
  highlightTone: RgbTriple;
}

type FilmRecipe = ColorFilmRecipe | MonochromeFilmRecipe;

const IDENTITY_MATRIX: [RgbTriple, RgbTriple, RgbTriple] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

const lutCache = new Map<string, LutPayload>();

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function rec709Luma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Smooth filmic tonal curve combining exposure bias, midtone gamma, S-curve contrast,
 * soft highlight shoulder rolloff, and matte toe lift. Strictly monotonic on [0, 1].
 */
function applyFilmicScalarCurve(
  x: number,
  exposureBias: number,
  contrast: number,
  midGamma: number,
  toeLift: number,
  shoulder: number,
  whiteCeiling: number,
  shadowCompress = 0,
): number {
  // 1. Subtle exposure multiplier with smooth upper highlight compression
  const expGain = Math.pow(2, exposureBias);
  let v = x * expGain;

  // Soft filmic shoulder rolloff before hard clipping
  if (shoulder > 0) {
    const knee = 0.68;
    if (v > knee) {
      const over = v - knee;
      const span = 1 - knee;
      // Hyperbolic rolloff preserves continuity and smooth slope at knee
      const k = 1 + shoulder * 2.2;
      v = knee + (span * over) / (span + over * (k - 1) + 0.0001);
    }
  }
  v = clamp01(v);

  // 2. Optional deep-shadow compression (useful for velvety graphite blacks)
  if (shadowCompress > 0) {
    const shadowMask = Math.pow(1 - v, 2.4);
    v = clamp01(v * (1 - shadowCompress * shadowMask));
  }

  // 3. Midtone gamma shaping
  if (midGamma !== 1) {
    v = Math.pow(v, midGamma);
  }

  // 4. Smooth S-curve contrast centered at photographic mid-gray (0.48)
  if (contrast !== 0) {
    const pivot = 0.48;
    const s = v < pivot
      ? pivot * Math.pow(v / pivot, 1 + contrast)
      : 1 - (1 - pivot) * Math.pow((1 - v) / (1 - pivot), 1 + contrast);
    v = clamp01(s);
  }

  // 5. Matte black toe lift & paper white ceiling
  const range = Math.max(0.05, whiteCeiling - toeLift);
  const lifted = toeLift + v * range;
  return clamp01(lifted);
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  const d = max - min;

  if (d < 1e-6) {
    return [0, 0, l];
  }

  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) {
    h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  } else if (max === g) {
    h = ((b - r) / d + 2) * 60;
  } else {
    h = ((r - g) / d + 4) * 60;
  }

  return [h, s, l];
}

function hueToChannel(p: number, q: number, tInput: number): number {
  let t = tInput;
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

function hslToRgb(hDeg: number, s: number, l: number): RgbTriple {
  const sn = clamp01(s);
  const ln = clamp01(l);
  if (sn < 1e-6) {
    return [ln, ln, ln];
  }
  const h = (((hDeg % 360) + 360) % 360) / 360;
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  return [
    clamp01(hueToChannel(p, q, h + 1 / 3)),
    clamp01(hueToChannel(p, q, h)),
    clamp01(hueToChannel(p, q, h - 1 / 3)),
  ];
}

function circularHueDistance(aDeg: number, bDeg: number): number {
  const diff = Math.abs((((aDeg - bDeg) % 360) + 360) % 360);
  return diff > 180 ? 360 - diff : diff;
}

function evaluateColorRecipe(rIn: number, gIn: number, bIn: number, recipe: ColorFilmRecipe): RgbTriple {
  // 1. Subtle dye cross-talk matrix (row-normalized so neutral gray stays anchored)
  const [mR, mG, mB] = recipe.matrix;
  let r = clamp01(rIn * mR[0] + gIn * mR[1] + bIn * mR[2]);
  let g = clamp01(rIn * mG[0] + gIn * mG[1] + bIn * mG[2]);
  let b = clamp01(rIn * mB[0] + gIn * mB[1] + bIn * mB[2]);

  // 2. Filmic luminance-preserving + per-channel blended tonal curve
  // Blending 65% channel curve + 35% luminance-ratio curve gives authentic analog chroma rolloff
  const baseLuma = rec709Luma(r, g, b);
  const mappedLuma = applyFilmicScalarCurve(
    baseLuma,
    recipe.exposureBias,
    recipe.contrast,
    recipe.midGamma,
    recipe.toeLift,
    recipe.shoulder,
    recipe.whiteCeiling,
  );

  const cr = applyFilmicScalarCurve(
    r,
    recipe.exposureBias,
    recipe.contrast,
    recipe.midGamma,
    recipe.toeLift,
    recipe.shoulder,
    recipe.whiteCeiling,
  );
  const cg = applyFilmicScalarCurve(
    g,
    recipe.exposureBias,
    recipe.contrast,
    recipe.midGamma,
    recipe.toeLift,
    recipe.shoulder,
    recipe.whiteCeiling,
  );
  const cb = applyFilmicScalarCurve(
    b,
    recipe.exposureBias,
    recipe.contrast,
    recipe.midGamma,
    recipe.toeLift,
    recipe.shoulder,
    recipe.whiteCeiling,
  );

  const lumaRatio = baseLuma > 1e-4 ? mappedLuma / baseLuma : 1;
  const lr = clamp01(r * lumaRatio);
  const lg = clamp01(g * lumaRatio);
  const lb = clamp01(b * lumaRatio);

  r = cr * 0.65 + lr * 0.35;
  g = cg * 0.65 + lg * 0.35;
  b = cb * 0.65 + lb * 0.35;

  // 3. Selective HSL hue/saturation/luminance sculpting (attenuated for neutrals)
  if (recipe.hueSculpts.length > 0 || recipe.vibrance !== 0 || recipe.saturation !== 1) {
    let [h, s, l] = rgbToHsl(r, g, b);
    const chromaMask = smoothstep(0.03, 0.16, s);

    if (chromaMask > 0 && recipe.hueSculpts.length > 0) {
      let deltaH = 0;
      let satMult = 1;
      let deltaL = 0;

      for (let i = 0; i < recipe.hueSculpts.length; i++) {
        const sculpt = recipe.hueSculpts[i];
        const dist = circularHueDistance(h, sculpt.centerDeg);
        const weight = Math.exp(-(dist * dist) / (2 * sculpt.widthDeg * sculpt.widthDeg)) * chromaMask;
        if (weight > 1e-4) {
          if (sculpt.hueShiftDeg !== undefined) {
            deltaH += sculpt.hueShiftDeg * weight;
          }
          if (sculpt.satScale !== undefined) {
            satMult *= 1 + (sculpt.satScale - 1) * weight;
          }
          if (sculpt.lumaShift !== undefined) {
            deltaL += sculpt.lumaShift * weight;
          }
        }
      }

      h = (((h + deltaH) % 360) + 360) % 360;
      s = clamp01(s * satMult);
      l = clamp01(l + deltaL * (1 - Math.abs(2 * l - 1)));
    }

    // Vibrance lifts subtle tones without oversaturating already vivid hues
    if (recipe.vibrance !== 0) {
      const vibFactor = 1 + recipe.vibrance * (1 - s) * (1 - s * 0.5);
      s = clamp01(s * vibFactor);
    }

    // Global saturation
    s = clamp01(s * recipe.saturation);
    [r, g, b] = hslToRgb(h, s, l);
  }

  // 4. Three-zone editorial split-toning (shadows / midtones / highlights)
  const y = rec709Luma(r, g, b);
  const wShadow = Math.pow(1 - y, 2.2);
  const wMid = 4 * y * (1 - y);
  const wHigh = Math.pow(y, 1.8) * (1 - 0.35 * Math.pow(y, 6));

  r = clamp01(
    r +
      recipe.shadowTint[0] * wShadow +
      recipe.midtoneTint[0] * wMid +
      recipe.highlightTint[0] * wHigh,
  );
  g = clamp01(
    g +
      recipe.shadowTint[1] * wShadow +
      recipe.midtoneTint[1] * wMid +
      recipe.highlightTint[1] * wHigh,
  );
  b = clamp01(
    b +
      recipe.shadowTint[2] * wShadow +
      recipe.midtoneTint[2] * wMid +
      recipe.highlightTint[2] * wHigh,
  );

  return [r, g, b];
}

function evaluateMonochromeRecipe(
  rIn: number,
  gIn: number,
  bIn: number,
  recipe: MonochromeFilmRecipe,
): RgbTriple {
  const [wR, wG, wB] = recipe.channelWeights;
  const rawMono = clamp01(rIn * wR + gIn * wG + bIn * wB);

  const y = applyFilmicScalarCurve(
    rawMono,
    recipe.exposureBias,
    recipe.contrast,
    recipe.midGamma,
    recipe.toeLift,
    recipe.shoulder,
    recipe.whiteCeiling,
    recipe.shadowCompress,
  );

  // Taper subtle archival paper/toner tint cleanly at pure black and pure white
  const wShadow = Math.pow(1 - y, 1.9) * smoothstep(0, 0.12, y);
  const wHigh = Math.pow(y, 1.7) * (1 - 0.4 * Math.pow(y, 5));

  const r = clamp01(y + recipe.shadowTone[0] * wShadow + recipe.highlightTone[0] * wHigh);
  const g = clamp01(y + recipe.shadowTone[1] * wShadow + recipe.highlightTone[1] * wHigh);
  const b = clamp01(y + recipe.shadowTone[2] * wShadow + recipe.highlightTone[2] * wHigh);
  return [r, g, b];
}

function buildLutPayload(id: string, recipe: FilmRecipe): LutPayload {
  const size = BUILTIN_LUT_SIZE;
  const data = new Float32Array(size * size * size * 3);
  const denom = size - 1;

  let offset = 0;
  for (let bIdx = 0; bIdx < size; bIdx++) {
    const bn = bIdx / denom;
    for (let gIdx = 0; gIdx < size; gIdx++) {
      const gn = gIdx / denom;
      for (let rIdx = 0; rIdx < size; rIdx++) {
        const rn = rIdx / denom;
        const [or, og, ob] =
          recipe.kind === 'bw'
            ? evaluateMonochromeRecipe(rn, gn, bn, recipe)
            : evaluateColorRecipe(rn, gn, bn, recipe);

        data[offset] = clamp01(or);
        data[offset + 1] = clamp01(og);
        data[offset + 2] = clamp01(ob);
        offset += 3;
      }
    }
  }

  return {
    id,
    size,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    data,
  };
}

interface BuiltInFilterSpec {
  id: string;
  labelEs: string;
  labelEn: string;
  category: BuiltInFilterCategory;
  recipe: FilmRecipe;
}

const BUILTIN_FILTER_SPECS: readonly BuiltInFilterSpec[] = [
  // ── FILM (6 bold editorial color negative & cinema stocks) ────────────────
  {
    id: 'velum-amber',
    labelEs: 'Ámbar',
    labelEn: 'Amber',
    category: 'film',
    recipe: {
      kind: 'color',
      exposureBias: 0.06,
      contrast: 0.28,
      midGamma: 0.96,
      toeLift: 0.024,
      shoulder: 0.26,
      whiteCeiling: 0.985,
      saturation: 1.02,
      vibrance: 0.14,
      matrix: [
        [1.06, -0.02, -0.04],
        [0.02, 1.0, -0.02],
        [-0.03, 0.04, 0.99],
      ],
      shadowTint: [-0.014, 0.008, 0.016],
      midtoneTint: [0.026, 0.008, -0.024],
      highlightTint: [0.042, 0.022, -0.026],
      hueSculpts: [
        { centerDeg: 18, widthDeg: 30, hueShiftDeg: 4, satScale: 1.1, lumaShift: 0.015 },
        { centerDeg: 115, widthDeg: 36, hueShiftDeg: -10, satScale: 0.78, lumaShift: -0.02 },
        { centerDeg: 215, widthDeg: 36, hueShiftDeg: -6, satScale: 0.92 },
      ],
    },
  },
  {
    id: 'velum-ochre',
    labelEs: 'Ocre',
    labelEn: 'Ochre',
    category: 'film',
    recipe: {
      kind: 'color',
      exposureBias: 0.0,
      contrast: 0.24,
      midGamma: 1.03,
      toeLift: 0.036,
      shoulder: 0.28,
      whiteCeiling: 0.97,
      saturation: 0.92,
      vibrance: 0.06,
      matrix: [
        [1.07, -0.03, -0.04],
        [0.03, 0.99, -0.02],
        [-0.02, 0.06, 0.96],
      ],
      shadowTint: [-0.012, 0.014, 0.004],
      midtoneTint: [0.032, 0.014, -0.032],
      highlightTint: [0.028, 0.018, -0.02],
      hueSculpts: [
        { centerDeg: 45, widthDeg: 28, hueShiftDeg: -6, satScale: 1.16, lumaShift: -0.015 },
        { centerDeg: 120, widthDeg: 36, hueShiftDeg: 18, satScale: 0.72, lumaShift: -0.03 },
        { centerDeg: 220, widthDeg: 38, hueShiftDeg: -10, satScale: 0.8 },
      ],
    },
  },
  {
    id: 'velum-sol',
    labelEs: 'Sol',
    labelEn: 'Sun',
    category: 'film',
    recipe: {
      kind: 'color',
      exposureBias: 0.14,
      contrast: 0.16,
      midGamma: 0.91,
      toeLift: 0.028,
      shoulder: 0.22,
      whiteCeiling: 1.0,
      saturation: 1.12,
      vibrance: 0.16,
      matrix: [
        [1.04, 0.0, -0.04],
        [0.0, 1.02, -0.02],
        [-0.02, 0.02, 1.0],
      ],
      shadowTint: [0.008, 0.01, 0.022],
      midtoneTint: [0.024, 0.012, -0.014],
      highlightTint: [0.038, 0.026, -0.014],
      hueSculpts: [
        { centerDeg: 8, widthDeg: 26, hueShiftDeg: 6, satScale: 1.12, lumaShift: 0.016 },
        { centerDeg: 105, widthDeg: 34, hueShiftDeg: -10, satScale: 0.92, lumaShift: 0.012 },
        { centerDeg: 205, widthDeg: 36, hueShiftDeg: -8, satScale: 1.16, lumaShift: 0.01 },
      ],
    },
  },
  {
    id: 'velum-terra',
    labelEs: 'Terra',
    labelEn: 'Terra',
    category: 'film',
    recipe: {
      kind: 'color',
      exposureBias: -0.04,
      contrast: 0.34,
      midGamma: 1.04,
      toeLift: 0.016,
      shoulder: 0.28,
      whiteCeiling: 0.975,
      saturation: 0.94,
      vibrance: 0.08,
      matrix: [
        [1.08, -0.03, -0.05],
        [0.02, 0.97, 0.01],
        [-0.03, 0.05, 0.98],
      ],
      shadowTint: [-0.02, -0.004, 0.024],
      midtoneTint: [0.024, 0.0, -0.022],
      highlightTint: [0.022, 0.012, -0.016],
      hueSculpts: [
        { centerDeg: 16, widthDeg: 28, hueShiftDeg: -4, satScale: 1.18, lumaShift: -0.018 },
        { centerDeg: 118, widthDeg: 34, hueShiftDeg: -14, satScale: 0.68, lumaShift: -0.035 },
        { centerDeg: 225, widthDeg: 34, hueShiftDeg: 6, satScale: 0.84, lumaShift: -0.02 },
      ],
    },
  },
  {
    id: 'velum-velvet',
    labelEs: 'Terciopelo',
    labelEn: 'Velvet',
    category: 'film',
    recipe: {
      kind: 'color',
      exposureBias: 0.02,
      contrast: 0.26,
      midGamma: 0.99,
      toeLift: 0.032,
      shoulder: 0.25,
      whiteCeiling: 0.97,
      saturation: 1.04,
      vibrance: 0.14,
      matrix: [
        [1.04, -0.02, -0.02],
        [-0.02, 1.02, 0.0],
        [0.01, -0.01, 1.0],
      ],
      shadowTint: [0.014, -0.016, 0.022],
      midtoneTint: [0.016, -0.006, 0.008],
      highlightTint: [0.024, 0.012, 0.006],
      hueSculpts: [
        { centerDeg: 345, widthDeg: 34, hueShiftDeg: -6, satScale: 1.18, lumaShift: 0.01 },
        { centerDeg: 140, widthDeg: 38, hueShiftDeg: 14, satScale: 0.78, lumaShift: -0.02 },
        { centerDeg: 220, widthDeg: 36, hueShiftDeg: 8, satScale: 1.06 },
      ],
    },
  },
  {
    id: 'velum-kino',
    labelEs: 'Kino',
    labelEn: 'Kino',
    category: 'film',
    recipe: {
      kind: 'color',
      exposureBias: -0.02,
      contrast: 0.36,
      midGamma: 1.02,
      toeLift: 0.02,
      shoulder: 0.24,
      whiteCeiling: 0.985,
      saturation: 0.96,
      vibrance: 0.1,
      matrix: [
        [1.06, -0.04, -0.02],
        [-0.01, 1.01, 0.0],
        [-0.03, 0.05, 0.98],
      ],
      shadowTint: [-0.032, 0.012, 0.038],
      midtoneTint: [0.01, 0.004, -0.014],
      highlightTint: [0.036, 0.018, -0.028],
      hueSculpts: [
        { centerDeg: 22, widthDeg: 26, hueShiftDeg: 4, satScale: 1.15 },
        { centerDeg: 195, widthDeg: 36, hueShiftDeg: -10, satScale: 1.14, lumaShift: -0.015 },
      ],
    },
  },

  // ── B&W (6 distinct monochrome stocks) ────────────────────────────────────
  {
    id: 'velum-plata',
    labelEs: 'Plata',
    labelEn: 'Silver',
    category: 'bw',
    recipe: {
      kind: 'bw',
      channelWeights: [0.28, 0.59, 0.13],
      exposureBias: 0.02,
      contrast: 0.34,
      midGamma: 0.98,
      toeLift: 0.008,
      shadowCompress: 0.08,
      shoulder: 0.2,
      whiteCeiling: 0.995,
      shadowTone: [0, 0, 0],
      highlightTone: [0, 0, 0],
    },
  },
  {
    id: 'velum-noir',
    labelEs: 'Noir',
    labelEn: 'Noir',
    category: 'bw',
    recipe: {
      kind: 'bw',
      channelWeights: [0.44, 0.48, 0.08],
      exposureBias: -0.08,
      contrast: 0.64,
      midGamma: 1.08,
      toeLift: 0.004,
      shadowCompress: 0.34,
      shoulder: 0.16,
      whiteCeiling: 1.0,
      shadowTone: [0, 0, 0],
      highlightTone: [0, 0, 0],
    },
  },
  {
    id: 'velum-grafito',
    labelEs: 'Grafito',
    labelEn: 'Graphite',
    category: 'bw',
    recipe: {
      kind: 'bw',
      channelWeights: [0.38, 0.52, 0.1],
      exposureBias: -0.05,
      contrast: 0.48,
      midGamma: 1.06,
      toeLift: 0.054,
      shadowCompress: 0.24,
      shoulder: 0.22,
      whiteCeiling: 0.975,
      shadowTone: [-0.004, -0.002, 0.006],
      highlightTone: [0.0, 0.0, 0.002],
    },
  },
  {
    id: 'velum-ceniza',
    labelEs: 'Ceniza',
    labelEn: 'Ash',
    category: 'bw',
    recipe: {
      kind: 'bw',
      channelWeights: [0.24, 0.6, 0.16],
      exposureBias: 0.05,
      contrast: -0.08,
      midGamma: 0.94,
      toeLift: 0.062,
      shadowCompress: 0.0,
      shoulder: 0.3,
      whiteCeiling: 0.95,
      shadowTone: [0.012, 0.003, 0.008],
      highlightTone: [0.01, 0.007, -0.004],
    },
  },
  {
    id: 'velum-cromo',
    labelEs: 'Cromo',
    labelEn: 'Chrome B&W',
    category: 'bw',
    recipe: {
      kind: 'bw',
      channelWeights: [0.62, 0.34, 0.04],
      exposureBias: 0.04,
      contrast: 0.42,
      midGamma: 0.95,
      toeLift: 0.014,
      shadowCompress: 0.18,
      shoulder: 0.22,
      whiteCeiling: 0.99,
      shadowTone: [-0.004, 0.002, 0.008],
      highlightTone: [0.006, 0.005, 0.0],
    },
  },
  {
    id: 'velum-velo',
    labelEs: 'Velo',
    labelEn: 'Veil B&W',
    category: 'bw',
    recipe: {
      kind: 'bw',
      channelWeights: [0.2, 0.56, 0.24],
      exposureBias: 0.16,
      contrast: 0.08,
      midGamma: 0.86,
      toeLift: 0.044,
      shadowCompress: 0.0,
      shoulder: 0.28,
      whiteCeiling: 0.99,
      shadowTone: [0.005, 0.003, 0.008],
      highlightTone: [0.008, 0.006, 0.0],
    },
  },

  // ── VINTAGE & SEPIA (6 rich nostalgic & archival stocks) ──────────────────
  {
    id: 'velum-sepia',
    labelEs: 'Sepia',
    labelEn: 'Sepia',
    category: 'vintage',
    recipe: {
      kind: 'color',
      exposureBias: 0.02,
      contrast: 0.22,
      midGamma: 1.01,
      toeLift: 0.042,
      shoulder: 0.28,
      whiteCeiling: 0.95,
      saturation: 0.18,
      vibrance: 0.0,
      matrix: [
        [0.98, 0.04, -0.02],
        [0.03, 0.96, 0.01],
        [-0.02, 0.04, 0.98],
      ],
      shadowTint: [0.042, 0.01, -0.036],
      midtoneTint: [0.082, 0.032, -0.078],
      highlightTint: [0.058, 0.036, -0.046],
      hueSculpts: [],
    },
  },
  {
    id: 'velum-antiguo',
    labelEs: 'Antiguo',
    labelEn: 'Antique',
    category: 'vintage',
    recipe: {
      kind: 'color',
      exposureBias: -0.06,
      contrast: 0.34,
      midGamma: 1.07,
      toeLift: 0.056,
      shoulder: 0.3,
      whiteCeiling: 0.925,
      saturation: 0.12,
      vibrance: 0.0,
      matrix: IDENTITY_MATRIX,
      shadowTint: [0.052, 0.018, -0.032],
      midtoneTint: [0.068, 0.022, -0.064],
      highlightTint: [0.048, 0.026, -0.042],
      hueSculpts: [],
    },
  },
  {
    id: 'velum-setenta',
    labelEs: '70s',
    labelEn: '70s Print',
    category: 'vintage',
    recipe: {
      kind: 'color',
      exposureBias: 0.04,
      contrast: 0.12,
      midGamma: 0.97,
      toeLift: 0.058,
      shoulder: 0.3,
      whiteCeiling: 0.955,
      saturation: 0.84,
      vibrance: 0.06,
      matrix: [
        [1.06, -0.02, -0.04],
        [0.04, 0.97, -0.01],
        [-0.02, 0.05, 0.97],
      ],
      shadowTint: [0.028, 0.01, -0.014],
      midtoneTint: [0.042, 0.02, -0.038],
      highlightTint: [0.048, 0.034, -0.028],
      hueSculpts: [
        { centerDeg: 40, widthDeg: 34, hueShiftDeg: -8, satScale: 1.18 },
        { centerDeg: 130, widthDeg: 38, hueShiftDeg: -16, satScale: 0.68 },
        { centerDeg: 215, widthDeg: 40, hueShiftDeg: -14, satScale: 0.66 },
      ],
    },
  },
  {
    id: 'velum-postal',
    labelEs: 'Postal',
    labelEn: 'Postcard',
    category: 'vintage',
    recipe: {
      kind: 'color',
      exposureBias: 0.1,
      contrast: 0.04,
      midGamma: 0.92,
      toeLift: 0.064,
      shoulder: 0.32,
      whiteCeiling: 0.95,
      saturation: 0.72,
      vibrance: -0.04,
      matrix: [
        [1.03, 0.01, -0.04],
        [0.02, 1.0, -0.02],
        [0.0, 0.03, 0.97],
      ],
      shadowTint: [0.012, 0.018, 0.018],
      midtoneTint: [0.028, 0.016, -0.022],
      highlightTint: [0.046, 0.03, -0.016],
      hueSculpts: [
        { centerDeg: 195, widthDeg: 40, hueShiftDeg: -14, satScale: 0.82 },
        { centerDeg: 18, widthDeg: 30, hueShiftDeg: 5, satScale: 1.08 },
      ],
    },
  },
  {
    id: 'velum-archivo',
    labelEs: 'Archivo',
    labelEn: 'Archive',
    category: 'vintage',
    recipe: {
      kind: 'color',
      exposureBias: -0.02,
      contrast: 0.18,
      midGamma: 1.0,
      toeLift: 0.05,
      shoulder: 0.28,
      whiteCeiling: 0.945,
      saturation: 0.62,
      vibrance: -0.06,
      matrix: IDENTITY_MATRIX,
      shadowTint: [0.018, 0.018, -0.008],
      midtoneTint: [0.024, 0.012, -0.028],
      highlightTint: [0.034, 0.024, -0.02],
      hueSculpts: [
        { centerDeg: 120, widthDeg: 40, hueShiftDeg: -12, satScale: 0.62 },
        { centerDeg: 220, widthDeg: 42, hueShiftDeg: -8, satScale: 0.64 },
      ],
    },
  },
  {
    id: 'velum-otono',
    labelEs: 'Otoño',
    labelEn: 'Autumn',
    category: 'vintage',
    recipe: {
      kind: 'color',
      exposureBias: -0.03,
      contrast: 0.26,
      midGamma: 1.03,
      toeLift: 0.032,
      shoulder: 0.26,
      whiteCeiling: 0.965,
      saturation: 0.94,
      vibrance: 0.08,
      matrix: [
        [1.08, -0.03, -0.05],
        [0.03, 0.97, 0.0],
        [-0.04, 0.06, 0.98],
      ],
      shadowTint: [0.016, -0.006, -0.018],
      midtoneTint: [0.044, 0.008, -0.042],
      highlightTint: [0.042, 0.02, -0.03],
      hueSculpts: [
        { centerDeg: 28, widthDeg: 32, hueShiftDeg: -8, satScale: 1.24, lumaShift: -0.01 },
        { centerDeg: 105, widthDeg: 38, hueShiftDeg: -26, satScale: 0.78, lumaShift: -0.02 },
        { centerDeg: 215, widthDeg: 42, hueShiftDeg: -10, satScale: 0.56 },
      ],
    },
  },

  // ── MOODY (6 deep atmospheric darkroom stocks) ────────────────────────────
  {
    id: 'velum-noche',
    labelEs: 'Noche',
    labelEn: 'Night',
    category: 'moody',
    recipe: {
      kind: 'color',
      exposureBias: -0.1,
      contrast: 0.34,
      midGamma: 1.06,
      toeLift: 0.014,
      shoulder: 0.24,
      whiteCeiling: 0.97,
      saturation: 0.88,
      vibrance: 0.1,
      matrix: [
        [0.97, 0.02, 0.01],
        [-0.02, 1.02, 0.0],
        [-0.03, 0.04, 0.99],
      ],
      shadowTint: [-0.036, 0.014, 0.044],
      midtoneTint: [-0.018, 0.008, 0.022],
      highlightTint: [0.038, 0.018, -0.022],
      hueSculpts: [
        { centerDeg: 195, widthDeg: 38, hueShiftDeg: -8, satScale: 1.22 },
        { centerDeg: 32, widthDeg: 28, hueShiftDeg: -4, satScale: 1.15 },
        { centerDeg: 115, widthDeg: 34, hueShiftDeg: 16, satScale: 0.65 },
      ],
    },
  },
  {
    id: 'velum-sombra',
    labelEs: 'Sombra',
    labelEn: 'Shadow',
    category: 'moody',
    recipe: {
      kind: 'color',
      exposureBias: -0.14,
      contrast: 0.42,
      midGamma: 1.12,
      toeLift: 0.022,
      shoulder: 0.22,
      whiteCeiling: 0.95,
      saturation: 0.68,
      vibrance: -0.04,
      matrix: IDENTITY_MATRIX,
      shadowTint: [-0.016, -0.006, 0.024],
      midtoneTint: [-0.008, -0.004, 0.012],
      highlightTint: [0.014, 0.008, -0.006],
      hueSculpts: [
        { centerDeg: 115, widthDeg: 38, hueShiftDeg: 12, satScale: 0.54 },
        { centerDeg: 225, widthDeg: 38, hueShiftDeg: 0, satScale: 0.78 },
      ],
    },
  },
  {
    id: 'velum-onix',
    labelEs: 'Ónix',
    labelEn: 'Onyx',
    category: 'moody',
    recipe: {
      kind: 'color',
      exposureBias: -0.08,
      contrast: 0.38,
      midGamma: 1.07,
      toeLift: 0.028,
      shoulder: 0.26,
      whiteCeiling: 0.96,
      saturation: 0.76,
      vibrance: 0.04,
      matrix: [
        [0.98, 0.01, 0.01],
        [0.0, 1.02, -0.02],
        [-0.02, 0.04, 0.98],
      ],
      shadowTint: [-0.024, 0.018, 0.014],
      midtoneTint: [-0.016, 0.01, 0.006],
      highlightTint: [0.018, 0.014, -0.01],
      hueSculpts: [
        { centerDeg: 145, widthDeg: 38, hueShiftDeg: 10, satScale: 0.92 },
        { centerDeg: 20, widthDeg: 28, hueShiftDeg: 2, satScale: 1.08 },
      ],
    },
  },
  {
    id: 'velum-carbon',
    labelEs: 'Carbón',
    labelEn: 'Charcoal',
    category: 'moody',
    recipe: {
      kind: 'color',
      exposureBias: -0.06,
      contrast: 0.32,
      midGamma: 1.05,
      toeLift: 0.036,
      shoulder: 0.26,
      whiteCeiling: 0.95,
      saturation: 0.46,
      vibrance: -0.08,
      matrix: IDENTITY_MATRIX,
      shadowTint: [-0.01, -0.006, 0.018],
      midtoneTint: [0.004, 0.0, -0.004],
      highlightTint: [0.016, 0.012, -0.004],
      hueSculpts: [
        { centerDeg: 215, widthDeg: 40, hueShiftDeg: -6, satScale: 0.75 },
      ],
    },
  },
  {
    id: 'velum-tormenta',
    labelEs: 'Tormenta',
    labelEn: 'Storm',
    category: 'moody',
    recipe: {
      kind: 'color',
      exposureBias: -0.09,
      contrast: 0.36,
      midGamma: 1.04,
      toeLift: 0.02,
      shoulder: 0.24,
      whiteCeiling: 0.97,
      saturation: 0.82,
      vibrance: 0.06,
      matrix: [
        [0.96, 0.02, 0.02],
        [-0.01, 0.99, 0.02],
        [-0.02, 0.02, 1.0],
      ],
      shadowTint: [-0.032, -0.006, 0.048],
      midtoneTint: [-0.022, -0.002, 0.032],
      highlightTint: [-0.008, 0.006, 0.022],
      hueSculpts: [
        { centerDeg: 220, widthDeg: 40, hueShiftDeg: -4, satScale: 1.24, lumaShift: -0.018 },
        { centerDeg: 115, widthDeg: 34, hueShiftDeg: 14, satScale: 0.64 },
      ],
    },
  },
  {
    id: 'velum-brasa',
    labelEs: 'Brasa',
    labelEn: 'Ember',
    category: 'moody',
    recipe: {
      kind: 'color',
      exposureBias: -0.08,
      contrast: 0.36,
      midGamma: 1.05,
      toeLift: 0.024,
      shoulder: 0.26,
      whiteCeiling: 0.965,
      saturation: 0.92,
      vibrance: 0.08,
      matrix: [
        [1.07, -0.02, -0.05],
        [0.01, 0.98, 0.01],
        [-0.03, 0.04, 0.99],
      ],
      shadowTint: [0.028, -0.012, -0.016],
      midtoneTint: [0.036, 0.004, -0.032],
      highlightTint: [0.04, 0.016, -0.024],
      hueSculpts: [
        { centerDeg: 10, widthDeg: 28, hueShiftDeg: 4, satScale: 1.24 },
        { centerDeg: 215, widthDeg: 42, hueShiftDeg: -8, satScale: 0.6 },
      ],
    },
  },

  // ── WARM (3 luminous warm stocks) ─────────────────────────────────────────
  {
    id: 'velum-siena',
    labelEs: 'Siena',
    labelEn: 'Sienna',
    category: 'warm',
    recipe: {
      kind: 'color',
      exposureBias: 0.0,
      contrast: 0.24,
      midGamma: 1.0,
      toeLift: 0.028,
      shoulder: 0.26,
      whiteCeiling: 0.97,
      saturation: 0.96,
      vibrance: 0.08,
      matrix: [
        [1.07, -0.02, -0.05],
        [0.02, 0.98, 0.0],
        [-0.03, 0.04, 0.99],
      ],
      shadowTint: [0.022, -0.006, -0.018],
      midtoneTint: [0.046, 0.01, -0.042],
      highlightTint: [0.048, 0.022, -0.03],
      hueSculpts: [
        { centerDeg: 12, widthDeg: 30, hueShiftDeg: 5, satScale: 1.18, lumaShift: -0.01 },
        { centerDeg: 110, widthDeg: 36, hueShiftDeg: -18, satScale: 0.7, lumaShift: -0.02 },
        { centerDeg: 215, widthDeg: 42, hueShiftDeg: -12, satScale: 0.7 },
      ],
    },
  },
  {
    id: 'velum-miel',
    labelEs: 'Miel',
    labelEn: 'Honey',
    category: 'warm',
    recipe: {
      kind: 'color',
      exposureBias: 0.08,
      contrast: 0.12,
      midGamma: 0.93,
      toeLift: 0.04,
      shoulder: 0.28,
      whiteCeiling: 0.975,
      saturation: 0.94,
      vibrance: 0.06,
      matrix: [
        [1.05, 0.0, -0.05],
        [0.03, 1.0, -0.03],
        [-0.01, 0.04, 0.97],
      ],
      shadowTint: [0.02, 0.01, -0.016],
      midtoneTint: [0.042, 0.022, -0.04],
      highlightTint: [0.056, 0.036, -0.034],
      hueSculpts: [
        { centerDeg: 42, widthDeg: 34, hueShiftDeg: -6, satScale: 1.16, lumaShift: 0.01 },
        { centerDeg: 125, widthDeg: 36, hueShiftDeg: -16, satScale: 0.74 },
        { centerDeg: 210, widthDeg: 40, hueShiftDeg: -14, satScale: 0.74 },
      ],
    },
  },
  {
    id: 'velum-arena',
    labelEs: 'Arena',
    labelEn: 'Sand',
    category: 'warm',
    recipe: {
      kind: 'color',
      exposureBias: 0.1,
      contrast: 0.08,
      midGamma: 0.91,
      toeLift: 0.046,
      shoulder: 0.3,
      whiteCeiling: 0.975,
      saturation: 0.82,
      vibrance: 0.04,
      matrix: IDENTITY_MATRIX,
      shadowTint: [0.024, 0.012, -0.014],
      midtoneTint: [0.038, 0.022, -0.03],
      highlightTint: [0.048, 0.034, -0.02],
      hueSculpts: [
        { centerDeg: 40, widthDeg: 36, hueShiftDeg: -4, satScale: 1.12 },
        { centerDeg: 210, widthDeg: 42, hueShiftDeg: -10, satScale: 0.78 },
      ],
    },
  },

  // ── COOL (3 crisp cool atmospheric stocks) ────────────────────────────────
  {
    id: 'velum-bruma',
    labelEs: 'Bruma',
    labelEn: 'Mist',
    category: 'cool',
    recipe: {
      kind: 'color',
      exposureBias: 0.04,
      contrast: 0.06,
      midGamma: 0.96,
      toeLift: 0.052,
      shoulder: 0.26,
      whiteCeiling: 0.965,
      saturation: 0.74,
      vibrance: -0.04,
      matrix: [
        [0.98, 0.01, 0.01],
        [0.0, 1.0, 0.0],
        [0.01, 0.01, 0.98],
      ],
      shadowTint: [-0.028, 0.008, 0.036],
      midtoneTint: [-0.022, 0.008, 0.028],
      highlightTint: [-0.008, 0.01, 0.024],
      hueSculpts: [
        { centerDeg: 115, widthDeg: 35, hueShiftDeg: 12, satScale: 0.72 },
        { centerDeg: 215, widthDeg: 38, hueShiftDeg: -6, satScale: 0.94 },
      ],
    },
  },
  {
    id: 'velum-cobalto',
    labelEs: 'Cobalto',
    labelEn: 'Cobalt',
    category: 'cool',
    recipe: {
      kind: 'color',
      exposureBias: -0.04,
      contrast: 0.3,
      midGamma: 1.03,
      toeLift: 0.016,
      shoulder: 0.22,
      whiteCeiling: 0.99,
      saturation: 1.02,
      vibrance: 0.12,
      matrix: [
        [0.97, 0.01, 0.02],
        [-0.01, 0.99, 0.02],
        [-0.02, 0.02, 1.0],
      ],
      shadowTint: [-0.032, -0.006, 0.052],
      midtoneTint: [-0.022, -0.004, 0.034],
      highlightTint: [-0.008, 0.006, 0.026],
      hueSculpts: [
        { centerDeg: 225, widthDeg: 38, hueShiftDeg: -5, satScale: 1.24, lumaShift: -0.016 },
        { centerDeg: 32, widthDeg: 28, hueShiftDeg: -4, satScale: 1.08, lumaShift: 0.008 },
        { centerDeg: 120, widthDeg: 32, hueShiftDeg: 16, satScale: 0.78 },
      ],
    },
  },
  {
    id: 'velum-mar',
    labelEs: 'Mar',
    labelEn: 'Sea',
    category: 'cool',
    recipe: {
      kind: 'color',
      exposureBias: 0.03,
      contrast: 0.18,
      midGamma: 0.98,
      toeLift: 0.028,
      shoulder: 0.24,
      whiteCeiling: 0.985,
      saturation: 0.98,
      vibrance: 0.1,
      matrix: [
        [0.96, 0.03, 0.01],
        [0.0, 1.01, -0.01],
        [-0.02, 0.04, 0.98],
      ],
      shadowTint: [-0.03, 0.022, 0.032],
      midtoneTint: [-0.024, 0.018, 0.022],
      highlightTint: [0.012, 0.018, 0.01],
      hueSculpts: [
        { centerDeg: 190, widthDeg: 38, hueShiftDeg: -12, satScale: 1.2, lumaShift: -0.01 },
        { centerDeg: 125, widthDeg: 34, hueShiftDeg: 20, satScale: 0.88 },
        { centerDeg: 24, widthDeg: 26, hueShiftDeg: 4, satScale: 0.98, lumaShift: 0.008 },
      ],
    },
  },
  // --- Open-source-inspired Spectral & Darkroom Film Expansion (+20 → 50 total) ---
  {
    id: 'velum-tungsteno',
    labelEs: 'Tungsteno',
    labelEn: 'Tungsten 800',
    category: 'film',
    recipe: {
      kind: 'color',
      exposureBias: 0.02,
      contrast: 0.22,
      midGamma: 0.97,
      toeLift: 0.02,
      shoulder: 0.25,
      whiteCeiling: 0.985,
      saturation: 1.04,
      vibrance: 0.14,
      matrix: [
        [0.95, 0.03, 0.02],
        [-0.01, 1.0, 0.01],
        [0.02, 0.05, 0.93],
      ],
      shadowTint: [-0.036, 0.012, 0.044],
      midtoneTint: [-0.024, 0.004, 0.028],
      highlightTint: [0.028, 0.01, -0.022],
      hueSculpts: [
        { centerDeg: 215, widthDeg: 40, hueShiftDeg: -10, satScale: 1.22, lumaShift: -0.015 },
        { centerDeg: 20, widthDeg: 28, hueShiftDeg: -8, satScale: 1.18, lumaShift: 0.012 },
        { centerDeg: 130, widthDeg: 34, hueShiftDeg: 18, satScale: 0.84 },
      ],
    },
  },
  {
    id: 'velum-diapositiva',
    labelEs: 'Diapo',
    labelEn: 'Slide 100',
    category: 'film',
    recipe: {
      kind: 'color',
      exposureBias: 0.01,
      contrast: 0.34,
      midGamma: 1.03,
      toeLift: 0.006,
      shoulder: 0.14,
      whiteCeiling: 0.995,
      saturation: 1.24,
      vibrance: 0.18,
      matrix: [
        [1.04, -0.03, -0.01],
        [-0.01, 1.02, -0.01],
        [-0.02, -0.02, 1.04],
      ],
      shadowTint: [-0.012, -0.006, 0.022],
      midtoneTint: [0.008, 0.0, -0.004],
      highlightTint: [0.012, 0.006, -0.01],
      hueSculpts: [
        { centerDeg: 5, widthDeg: 28, hueShiftDeg: 4, satScale: 1.24, lumaShift: -0.01 },
        { centerDeg: 212, widthDeg: 35, hueShiftDeg: 5, satScale: 1.26, lumaShift: -0.018 },
        { centerDeg: 115, widthDeg: 30, hueShiftDeg: 12, satScale: 1.12 },
      ],
    },
  },
  {
    id: 'velum-cruzado',
    labelEs: 'Cruzado',
    labelEn: 'Cross Lab',
    category: 'film',
    recipe: {
      kind: 'color',
      exposureBias: 0.03,
      contrast: 0.28,
      midGamma: 0.96,
      toeLift: 0.024,
      shoulder: 0.2,
      whiteCeiling: 0.97,
      saturation: 1.12,
      vibrance: 0.12,
      matrix: [
        [0.98, 0.04, -0.02],
        [-0.03, 1.05, -0.02],
        [0.01, 0.06, 0.93],
      ],
      shadowTint: [-0.032, 0.028, 0.038],
      midtoneTint: [-0.01, 0.024, -0.018],
      highlightTint: [0.034, 0.028, -0.042],
      hueSculpts: [
        { centerDeg: 120, widthDeg: 38, hueShiftDeg: -14, satScale: 1.2 },
        { centerDeg: 210, widthDeg: 38, hueShiftDeg: -18, satScale: 1.15 },
        { centerDeg: 48, widthDeg: 30, hueShiftDeg: 6, satScale: 1.18, lumaShift: 0.015 },
      ],
    },
  },
  {
    id: 'velum-instantanea',
    labelEs: 'Instantánea',
    labelEn: 'Instant 600',
    category: 'film',
    recipe: {
      kind: 'color',
      exposureBias: 0.04,
      contrast: 0.08,
      midGamma: 0.91,
      toeLift: 0.046,
      shoulder: 0.28,
      whiteCeiling: 0.95,
      saturation: 0.92,
      vibrance: 0.08,
      matrix: [
        [0.98, 0.04, -0.02],
        [0.01, 0.99, 0.0],
        [0.02, 0.03, 0.95],
      ],
      shadowTint: [0.012, 0.024, 0.018],
      midtoneTint: [0.018, 0.012, -0.008],
      highlightTint: [0.024, 0.016, -0.02],
      hueSculpts: [
        { centerDeg: 135, widthDeg: 35, hueShiftDeg: -16, satScale: 0.86 },
        { centerDeg: 220, widthDeg: 36, hueShiftDeg: -12, satScale: 0.84, lumaShift: 0.012 },
        { centerDeg: 28, widthDeg: 28, hueShiftDeg: 5, satScale: 1.08, lumaShift: 0.01 },
      ],
    },
  },
  {
    id: 'velum-infrarrojo',
    labelEs: 'Infrarrojo',
    labelEn: 'Infrared',
    category: 'bw',
    recipe: {
      kind: 'bw',
      channelWeights: [0.74, 0.2, 0.06],
      exposureBias: 0.06,
      contrast: 0.42,
      midGamma: 0.92,
      toeLift: 0.012,
      shadowCompress: 0.14,
      shoulder: 0.16,
      whiteCeiling: 0.99,
      shadowTone: [0, 0, 0],
      highlightTone: [0, 0, 0],
    },
  },
  {
    id: 'velum-orto',
    labelEs: 'Orto',
    labelEn: 'Ortho 80',
    category: 'bw',
    recipe: {
      kind: 'bw',
      channelWeights: [0.08, 0.56, 0.36],
      exposureBias: -0.02,
      contrast: 0.34,
      midGamma: 1.04,
      toeLift: 0.01,
      shadowCompress: 0.1,
      shoulder: 0.18,
      whiteCeiling: 0.985,
      shadowTone: [0, 0, 0],
      highlightTone: [0, 0, 0],
    },
  },
  {
    id: 'velum-selenio',
    labelEs: 'Selenio',
    labelEn: 'Selenium',
    category: 'bw',
    recipe: {
      kind: 'bw',
      channelWeights: [0.29, 0.58, 0.13],
      exposureBias: 0.0,
      contrast: 0.28,
      midGamma: 1.0,
      toeLift: 0.014,
      shadowCompress: 0.08,
      shoulder: 0.2,
      whiteCeiling: 0.98,
      shadowTone: [0.008, -0.003, 0.014],
      highlightTone: [0.006, 0.004, 0.0],
    },
  },
  {
    id: 'velum-alto',
    labelEs: 'Alto Contraste',
    labelEn: 'High Key',
    category: 'bw',
    recipe: {
      kind: 'bw',
      channelWeights: [0.36, 0.52, 0.12],
      exposureBias: 0.14,
      contrast: 0.44,
      midGamma: 0.88,
      toeLift: 0.004,
      shadowCompress: 0.06,
      shoulder: 0.12,
      whiteCeiling: 0.995,
      shadowTone: [0, 0, 0],
      highlightTone: [0, 0, 0],
    },
  },
  {
    id: 'velum-cianotipia',
    labelEs: 'Cianotipia',
    labelEn: 'Cyanotype',
    category: 'vintage',
    recipe: {
      kind: 'color',
      exposureBias: 0.02,
      contrast: 0.26,
      midGamma: 0.96,
      toeLift: 0.028,
      shoulder: 0.18,
      whiteCeiling: 0.97,
      saturation: 0.42,
      vibrance: -0.1,
      matrix: [
        [0.22, 0.58, 0.2],
        [0.2, 0.54, 0.26],
        [0.14, 0.42, 0.44],
      ],
      shadowTint: [-0.075, -0.018, 0.095],
      midtoneTint: [-0.06, 0.016, 0.082],
      highlightTint: [-0.012, 0.012, 0.032],
      hueSculpts: [
        { centerDeg: 210, widthDeg: 180, hueShiftDeg: 0, satScale: 1.15 },
      ],
    },
  },
  {
    id: 'velum-plomo',
    labelEs: 'Lavado',
    labelEn: 'Bleach Bypass',
    category: 'vintage',
    recipe: {
      kind: 'color',
      exposureBias: -0.02,
      contrast: 0.46,
      midGamma: 1.05,
      toeLift: 0.014,
      shoulder: 0.22,
      whiteCeiling: 0.975,
      saturation: 0.44,
      vibrance: -0.12,
      matrix: [
        [0.64, 0.28, 0.08],
        [0.18, 0.68, 0.14],
        [0.12, 0.26, 0.62],
      ],
      shadowTint: [-0.014, 0.004, 0.016],
      midtoneTint: [-0.004, 0.006, 0.004],
      highlightTint: [0.016, 0.012, -0.008],
      hueSculpts: [],
    },
  },
  {
    id: 'velum-albumina',
    labelEs: 'Albúmina',
    labelEn: 'Albumen',
    category: 'vintage',
    recipe: {
      kind: 'color',
      exposureBias: 0.04,
      contrast: 0.18,
      midGamma: 0.94,
      toeLift: 0.048,
      shoulder: 0.26,
      whiteCeiling: 0.935,
      saturation: 0.34,
      vibrance: -0.08,
      matrix: [
        [0.44, 0.46, 0.1],
        [0.32, 0.56, 0.12],
        [0.24, 0.48, 0.28],
      ],
      shadowTint: [0.042, 0.014, -0.028],
      midtoneTint: [0.048, 0.022, -0.036],
      highlightTint: [0.032, 0.018, -0.032],
      hueSculpts: [],
    },
  },
  {
    id: 'velum-ochenta',
    labelEs: 'Flash 80s',
    labelEn: '80s Flash',
    category: 'vintage',
    recipe: {
      kind: 'color',
      exposureBias: 0.06,
      contrast: 0.24,
      midGamma: 0.93,
      toeLift: 0.03,
      shoulder: 0.16,
      whiteCeiling: 0.985,
      saturation: 1.18,
      vibrance: 0.14,
      matrix: [
        [1.03, -0.01, -0.02],
        [0.01, 1.0, -0.01],
        [0.02, -0.02, 1.0],
      ],
      shadowTint: [-0.016, 0.018, -0.008],
      midtoneTint: [0.012, 0.004, -0.01],
      highlightTint: [0.022, 0.01, -0.018],
      hueSculpts: [
        { centerDeg: 355, widthDeg: 30, hueShiftDeg: 6, satScale: 1.22 },
        { centerDeg: 185, widthDeg: 34, hueShiftDeg: -10, satScale: 1.18 },
        { centerDeg: 52, widthDeg: 28, hueShiftDeg: -6, satScale: 1.16, lumaShift: 0.015 },
      ],
    },
  },
  {
    id: 'velum-esmeralda',
    labelEs: 'Esmeralda',
    labelEn: 'Emerald',
    category: 'moody',
    recipe: {
      kind: 'color',
      exposureBias: -0.06,
      contrast: 0.26,
      midGamma: 1.06,
      toeLift: 0.02,
      shoulder: 0.24,
      whiteCeiling: 0.96,
      saturation: 0.94,
      vibrance: 0.08,
      matrix: [
        [0.92, 0.06, 0.02],
        [-0.02, 1.03, -0.01],
        [-0.01, 0.05, 0.96],
      ],
      shadowTint: [-0.038, 0.036, 0.022],
      midtoneTint: [-0.022, 0.02, 0.008],
      highlightTint: [0.018, 0.016, -0.014],
      hueSculpts: [
        { centerDeg: 150, widthDeg: 40, hueShiftDeg: 12, satScale: 1.24, lumaShift: -0.012 },
        { centerDeg: 205, widthDeg: 36, hueShiftDeg: -16, satScale: 1.12 },
        { centerDeg: 18, widthDeg: 28, hueShiftDeg: 8, satScale: 0.94 },
      ],
    },
  },
  {
    id: 'velum-magenta',
    labelEs: 'Aero Rojo',
    labelEn: 'Aero Crimson',
    category: 'moody',
    recipe: {
      kind: 'color',
      exposureBias: -0.03,
      contrast: 0.24,
      midGamma: 0.98,
      toeLift: 0.016,
      shoulder: 0.22,
      whiteCeiling: 0.975,
      saturation: 1.12,
      vibrance: 0.14,
      matrix: [
        [1.02, 0.06, -0.08],
        [-0.02, 0.96, 0.06],
        [-0.02, 0.02, 1.0],
      ],
      shadowTint: [0.016, -0.014, 0.024],
      midtoneTint: [0.022, -0.008, 0.012],
      highlightTint: [0.028, 0.008, -0.008],
      hueSculpts: [
        { centerDeg: 115, widthDeg: 45, hueShiftDeg: -105, satScale: 1.28, lumaShift: -0.01 },
        { centerDeg: 215, widthDeg: 38, hueShiftDeg: 10, satScale: 1.12, lumaShift: -0.02 },
      ],
    },
  },
  {
    id: 'velum-pizarra',
    labelEs: 'Pizarra',
    labelEn: 'Slate',
    category: 'moody',
    recipe: {
      kind: 'color',
      exposureBias: -0.08,
      contrast: 0.22,
      midGamma: 1.07,
      toeLift: 0.032,
      shoulder: 0.28,
      whiteCeiling: 0.945,
      saturation: 0.72,
      vibrance: 0.02,
      matrix: [
        [0.94, 0.04, 0.02],
        [0.01, 0.98, 0.01],
        [0.01, 0.04, 0.95],
      ],
      shadowTint: [-0.02, -0.004, 0.028],
      midtoneTint: [-0.012, 0.0, 0.018],
      highlightTint: [0.008, 0.006, 0.012],
      hueSculpts: [
        { centerDeg: 110, widthDeg: 40, hueShiftDeg: 18, satScale: 0.65 },
        { centerDeg: 215, widthDeg: 38, hueShiftDeg: -6, satScale: 0.92 },
      ],
    },
  },
  {
    id: 'velum-terciopelo',
    labelEs: 'Burdeos',
    labelEn: 'Burgundy',
    category: 'moody',
    recipe: {
      kind: 'color',
      exposureBias: -0.05,
      contrast: 0.28,
      midGamma: 1.05,
      toeLift: 0.022,
      shoulder: 0.22,
      whiteCeiling: 0.96,
      saturation: 0.96,
      vibrance: 0.06,
      matrix: [
        [1.04, -0.02, -0.02],
        [-0.01, 0.97, 0.04],
        [0.02, -0.02, 1.0],
      ],
      shadowTint: [0.034, -0.018, 0.012],
      midtoneTint: [0.022, -0.006, 0.004],
      highlightTint: [0.018, 0.008, -0.016],
      hueSculpts: [
        { centerDeg: 350, widthDeg: 32, hueShiftDeg: -8, satScale: 1.24, lumaShift: -0.015 },
        { centerDeg: 120, widthDeg: 34, hueShiftDeg: 16, satScale: 0.72 },
      ],
    },
  },
  {
    id: 'velum-desierto',
    labelEs: 'Desierto',
    labelEn: 'Desert',
    category: 'warm',
    recipe: {
      kind: 'color',
      exposureBias: 0.05,
      contrast: 0.14,
      midGamma: 0.94,
      toeLift: 0.038,
      shoulder: 0.26,
      whiteCeiling: 0.965,
      saturation: 1.04,
      vibrance: 0.1,
      matrix: [
        [1.05, -0.02, -0.03],
        [0.02, 0.99, -0.01],
        [-0.02, 0.04, 0.98],
      ],
      shadowTint: [0.028, 0.01, -0.024],
      midtoneTint: [0.034, 0.014, -0.03],
      highlightTint: [0.038, 0.02, -0.034],
      hueSculpts: [
        { centerDeg: 32, widthDeg: 32, hueShiftDeg: -6, satScale: 1.18, lumaShift: 0.01 },
        { centerDeg: 205, widthDeg: 34, hueShiftDeg: -14, satScale: 0.86 },
      ],
    },
  },
  {
    id: 'velum-durazno',
    labelEs: 'Durazno',
    labelEn: 'Peach',
    category: 'warm',
    recipe: {
      kind: 'color',
      exposureBias: 0.07,
      contrast: 0.06,
      midGamma: 0.91,
      toeLift: 0.028,
      shoulder: 0.28,
      whiteCeiling: 0.98,
      saturation: 1.02,
      vibrance: 0.16,
      matrix: [
        [1.03, 0.0, -0.03],
        [0.02, 0.99, -0.01],
        [0.0, 0.02, 0.98],
      ],
      shadowTint: [0.024, 0.008, -0.004],
      midtoneTint: [0.03, 0.012, -0.016],
      highlightTint: [0.032, 0.018, -0.022],
      hueSculpts: [
        { centerDeg: 18, widthDeg: 30, hueShiftDeg: 6, satScale: 1.12, lumaShift: 0.016 },
        { centerDeg: 120, widthDeg: 34, hueShiftDeg: -10, satScale: 0.9 },
      ],
    },
  },
  {
    id: 'velum-glaciar',
    labelEs: 'Glaciar',
    labelEn: 'Glacier',
    category: 'cool',
    recipe: {
      kind: 'color',
      exposureBias: 0.04,
      contrast: 0.2,
      midGamma: 0.97,
      toeLift: 0.018,
      shoulder: 0.2,
      whiteCeiling: 0.99,
      saturation: 0.92,
      vibrance: 0.12,
      matrix: [
        [0.95, 0.02, 0.03],
        [0.0, 0.99, 0.01],
        [-0.02, 0.02, 1.0],
      ],
      shadowTint: [-0.032, 0.008, 0.042],
      midtoneTint: [-0.024, 0.01, 0.034],
      highlightTint: [-0.01, 0.012, 0.028],
      hueSculpts: [
        { centerDeg: 200, widthDeg: 40, hueShiftDeg: -6, satScale: 1.24 },
        { centerDeg: 40, widthDeg: 30, hueShiftDeg: 4, satScale: 0.8 },
      ],
    },
  },
  {
    id: 'velum-niebla',
    labelEs: 'Niebla',
    labelEn: 'Mist Blue',
    category: 'cool',
    recipe: {
      kind: 'color',
      exposureBias: 0.02,
      contrast: 0.04,
      midGamma: 0.93,
      toeLift: 0.042,
      shoulder: 0.28,
      whiteCeiling: 0.955,
      saturation: 0.78,
      vibrance: 0.06,
      matrix: [
        [0.96, 0.02, 0.02],
        [0.01, 0.99, 0.0],
        [-0.01, 0.03, 0.98],
      ],
      shadowTint: [-0.02, 0.006, 0.032],
      midtoneTint: [-0.016, 0.008, 0.024],
      highlightTint: [0.006, 0.01, 0.016],
      hueSculpts: [
        { centerDeg: 215, widthDeg: 42, hueShiftDeg: -10, satScale: 0.92 },
        { centerDeg: 115, widthDeg: 36, hueShiftDeg: 14, satScale: 0.75 },
      ],
    },
  },
];

function createBuiltInFilterDefinition(spec: BuiltInFilterSpec): BuiltInFilterDefinition {
  return {
    id: spec.id,
    labelEs: spec.labelEs,
    labelEn: spec.labelEn,
    category: spec.category,
    getLut: (): LutPayload => {
      const cached = lutCache.get(spec.id);
      if (cached !== undefined) {
        return cached;
      }
      const generated = buildLutPayload(spec.id, spec.recipe);
      lutCache.set(spec.id, generated);
      return generated;
    },
  };
}

/** Curated catalog of Velum's 50 original built-in filmic 3D LUT filters. */
export const BUILTIN_FILTERS: readonly BuiltInFilterDefinition[] = Object.freeze(
  BUILTIN_FILTER_SPECS.map(createBuiltInFilterDefinition),
);

const builtInById = new Map<string, BuiltInFilterDefinition>(
  BUILTIN_FILTERS.map((filter) => [filter.id, filter]),
);

/** Look up a built-in filter definition by ID. */
export function getBuiltInFilterById(id: string): BuiltInFilterDefinition | undefined {
  return builtInById.get(id);
}

/** Accepted custom LUT collection entries (either IndexedDB record or pre-resolved LutPayload). */
export type ResolvableCustomLut = VelumCustomLutRecord | LutPayload;

// Renderers detect an already-uploaded LUT by the identity of `data`, so each
// entry must always resolve to the same payload.
const customPayloadCache = new WeakMap<ResolvableCustomLut, LutPayload>();

function toLutPayload(entry: ResolvableCustomLut): LutPayload {
  const cached = customPayloadCache.get(entry);
  if (cached !== undefined) {
    return cached;
  }
  const data =
    entry.data instanceof Float32Array ? entry.data : new Float32Array(entry.data);
  const payload: LutPayload = {
    id: entry.id,
    size: entry.size,
    domainMin: [entry.domainMin[0], entry.domainMin[1], entry.domainMin[2]],
    domainMax: [entry.domainMax[0], entry.domainMax[1], entry.domainMax[2]],
    data,
  };
  customPayloadCache.set(entry, payload);
  return payload;
}

/**
 * Resolve an active filter ID to its 3D `LutPayload`, checking Velum's built-in catalog
 * first and falling back to user-imported custom `.cube` LUTs.
 */
export function resolveFilterLut(
  filterId: string | null | undefined,
  customLuts: readonly ResolvableCustomLut[] = [],
): LutPayload | null {
  if (!filterId) {
    return null;
  }

  const builtIn = builtInById.get(filterId);
  if (builtIn !== undefined) {
    return builtIn.getLut();
  }

  const custom = customLuts.find((entry) => entry.id === filterId);
  if (custom !== undefined) {
    return toLutPayload(custom);
  }

  return null;
}
