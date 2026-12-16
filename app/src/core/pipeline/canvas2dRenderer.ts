import { sampleLut3D, type ParsedLut3D } from '../lut/cubeParser';
import { perfMonitor } from '../perf/perfMonitor';
import type { ExportOptions, GrainSize, RgbShift, VelumEditDocument } from '../types/edit';
import {
  createDefaultCanvas,
  encodeCanvasToBlob,
  getContext2D,
  renderGeometryStage,
  type CanvasFactory,
  type SurfaceCanvas,
} from './geometry';
import { applyStage5And6, hasStage5Or6 } from './stageFinish';
import {
  REFERENCE_LONG_EDGE_PX,
  type ImagePipelineRenderer,
  type LutPayload,
  type RenderBlobOutput,
  type RenderInput,
  type RenderOutput,
  type RendererCapabilities,
} from './types';

export interface TilePixelContext {
  fullWidth: number;
  fullHeight: number;
  offsetX: number;
  offsetY: number;
}

export interface ProcessPixelsOptions {
  lut?: LutPayload | null;
  grainSeed?: string;
  bypassEdits?: boolean;
  tileContext?: TilePixelContext;
}

const LUMA_R = 0.2126;
const LUMA_G = 0.7152;
const LUMA_B = 0.0722;

const DISK_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.70710678, 0.70710678],
  [-0.70710678, 0.70710678],
  [0.70710678, -0.70710678],
  [-0.70710678, -0.70710678],
];

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function clampByte(value: number): number {
  if (value <= 0) return 0;
  if (value >= 255) return 255;
  return Math.round(value);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function fract(x: number): number {
  return x - Math.floor(x);
}

function hash12(px: number, py: number): number {
  let x = fract(px * 0.1031);
  let y = fract(py * 0.1031);
  let z = fract(px * 0.1031);
  const dotVal = x * (y + 33.33) + y * (z + 33.33) + z * (x + 33.33);
  x += dotVal;
  y += dotVal;
  z += dotVal;
  return fract((x + y) * z);
}

function gaussianNoise(cx: number, cy: number, seedOffset: number): number {
  const px = cx + seedOffset * 17.31;
  const py = cy + seedOffset * 41.17;
  const n1 = hash12(px, py);
  const n2 = hash12(px + 127.1, py + 311.7);
  const n3 = hash12(px + 269.5, py + 183.3);
  return ((n1 + n2 + n3) / 3 - 0.5) * 2;
}

function hashSeedString(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 100.0;
}

function grainSizeToBaseTexels(size: GrainSize): number {
  switch (size) {
    case 'fine':
      return 1.05;
    case 'coarse':
      return 3.0;
    case 'medium':
    default:
      return 1.85;
  }
}

function hasActiveColorBalance(edit: VelumEditDocument): boolean {
  const cb = edit.adjust.extensions?.colorBalance;
  if (!cb) return false;
  const check = (s?: RgbShift): boolean =>
    Boolean(s && (Math.abs(s.r) > 0.001 || Math.abs(s.g) > 0.001 || Math.abs(s.b) > 0.001));
  return check(cb.shadows) || check(cb.midtones) || check(cb.highlights);
}

function hasStage2To4Edits(edit: VelumEditDocument, lut?: LutPayload | null): boolean {
  const hasLut = Boolean(lut && edit.filter.id !== null && edit.filter.intensity > 0.0001);
  if (hasLut) return true;

  const adj = edit.adjust;
  if (
    Math.abs(adj.exposure) > 0.001 ||
    Math.abs(adj.contrast) > 0.001 ||
    Math.abs(adj.highlights) > 0.001 ||
    Math.abs(adj.shadows) > 0.001 ||
    Math.abs(adj.temperature) > 0.001 ||
    Math.abs(adj.tint) > 0.001 ||
    Math.abs(adj.saturation) > 0.001 ||
    adj.sharpen > 0.001 ||
    Math.abs(adj.vignette) > 0.001 ||
    hasActiveColorBalance(edit)
  ) {
    return true;
  }

  const fx = edit.effects;
  return (
    fx.blur > 0.001 ||
    fx.aberration > 0.001 ||
    fx.halation.amount > 0.001 ||
    (fx.mist ?? 0) > 0.001 ||
    (fx.fade ?? 0) > 0.001 ||
    fx.grain.amount > 0.001
  );
}

function sampleChannelBilinear(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  channel: number,
): number {
  const cx = x <= 0 ? 0 : x >= width - 1 ? width - 1 : x;
  const cy = y <= 0 ? 0 : y >= height - 1 ? height - 1 : y;
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = x0 + 1 < width ? x0 + 1 : x0;
  const y1 = y0 + 1 < height ? y0 + 1 : y0;
  const fx = cx - x0;
  const fy = cy - y0;

  const i00 = (y0 * width + x0) * 4 + channel;
  const i10 = (y0 * width + x1) * 4 + channel;
  const i01 = (y1 * width + x0) * 4 + channel;
  const i11 = (y1 * width + x1) * 4 + channel;

  const top = src[i00] * (1 - fx) + src[i10] * fx;
  const bot = src[i01] * (1 - fx) + src[i11] * fx;
  return (top * (1 - fy) + bot * fy) / 255;
}

function sampleRgbBilinear(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  out: [number, number, number],
): void {
  const cx = x <= 0 ? 0 : x >= width - 1 ? width - 1 : x;
  const cy = y <= 0 ? 0 : y >= height - 1 ? height - 1 : y;
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = x0 + 1 < width ? x0 + 1 : x0;
  const y1 = y0 + 1 < height ? y0 + 1 : y0;
  const fx = cx - x0;
  const fy = cy - y0;
  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  const i00 = (y0 * width + x0) * 4;
  const i10 = (y0 * width + x1) * 4;
  const i01 = (y1 * width + x0) * 4;
  const i11 = (y1 * width + x1) * 4;

  out[0] = (src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11) / 255;
  out[1] =
    (src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11) / 255;
  out[2] =
    (src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11) / 255;
}

/** Fast O(W*H) separable horizontal + vertical box blur on a scalar float buffer. */
function boxBlurScalar(
  input: Float32Array,
  width: number,
  height: number,
  radius: number,
): Float32Array {
  const r = Math.max(1, Math.round(radius));
  const temp = new Float32Array(width * height);
  const output = new Float32Array(width * height);
  const invWindow = 1 / (2 * r + 1);

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    let sum = 0;
    for (let k = -r; k <= r; k++) {
      const sx = k < 0 ? 0 : k >= width ? width - 1 : k;
      sum += input[rowOffset + sx];
    }
    for (let x = 0; x < width; x++) {
      temp[rowOffset + x] = sum * invWindow;
      const removeX = x - r < 0 ? 0 : x - r;
      const addX = x + r + 1 >= width ? width - 1 : x + r + 1;
      sum += input[rowOffset + addX] - input[rowOffset + removeX];
    }
  }

  // Vertical pass
  for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) {
      const sy = k < 0 ? 0 : k >= height ? height - 1 : k;
      sum += temp[sy * width + x];
    }
    for (let y = 0; y < height; y++) {
      output[y * width + x] = sum * invWindow;
      const removeY = y - r < 0 ? 0 : y - r;
      const addY = y + r + 1 >= height ? height - 1 : y + r + 1;
      sum += temp[addY * width + x] - temp[removeY * width + x];
    }
  }

  return output;
}

/**
 * Pure deterministic CPU pixel processor implementing Stages 2–4 of the Velum pipeline
 * with mathematical parity to the WebGL2 shader.
 *
 * Exported directly so unit tests can validate color, LUT, vignette, grain, and bypass
 * behavior in `jsdom` without native canvas bindings.
 */
export function processPixels(
  sourceRgba: Uint8ClampedArray,
  width: number,
  height: number,
  edit: VelumEditDocument,
  options: ProcessPixelsOptions = {},
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(sourceRgba.length);
  if (options.bypassEdits || !hasStage2To4Edits(edit, options.lut)) {
    out.set(sourceRgba);
    return out;
  }

  const pixelCount = width * height;
  const fullW = options.tileContext?.fullWidth ?? width;
  const fullH = options.tileContext?.fullHeight ?? height;
  const offsetX = options.tileContext?.offsetX ?? 0;
  const offsetY = options.tileContext?.offsetY ?? 0;
  const scaleFactor = Math.max(fullW, fullH) / REFERENCE_LONG_EDGE_PX;
  const adj = edit.adjust;
  const fx = edit.effects;

  const lutActive = Boolean(
    options.lut && edit.filter.id !== null && edit.filter.intensity > 0.0001,
  );
  const parsedLut: ParsedLut3D | null =
    lutActive && options.lut
      ? {
          title: options.lut.id,
          size: options.lut.size,
          domainMin: options.lut.domainMin,
          domainMax: options.lut.domainMax,
          data: options.lut.data,
        }
      : null;
  const filterIntensity = clamp01(edit.filter.intensity);

  const hasExposure = Math.abs(adj.exposure) > 0.001;
  const exposureMult = hasExposure ? Math.pow(2, (adj.exposure / 100) * 2.4) : 1;

  const hasContrast = Math.abs(adj.contrast) > 0.001;
  const contrastNorm = adj.contrast / 100;
  const contrastFactor = contrastNorm >= 0 ? 1 + contrastNorm * 1.35 : 1 + contrastNorm * 0.75;

  const hasToneMask = Math.abs(adj.highlights) > 0.001 || Math.abs(adj.shadows) > 0.001;
  const shadowsScaled = (adj.shadows / 100) * 0.68;
  const highlightsScaled = (adj.highlights / 100) * 0.68;

  const hasTempTint = Math.abs(adj.temperature) > 0.001 || Math.abs(adj.tint) > 0.001;
  const temp = adj.temperature / 100;
  const tnt = adj.tint / 100;
  const tempTintR = temp * 0.26 + tnt * 0.14;
  const tempTintG = temp * 0.03 - tnt * 0.2;
  const tempTintB = -temp * 0.28 + tnt * 0.14;

  const hasSat = Math.abs(adj.saturation) > 0.001;
  const satNorm = adj.saturation / 100;
  const satMult = satNorm >= 0 ? 1 + satNorm * 1.25 : Math.max(0, 1 + satNorm);

  const cbActive = hasActiveColorBalance(edit);
  const cb = adj.extensions?.colorBalance;
  const cbShadR = (cb?.shadows?.r ?? 0) / 100;
  const cbShadG = (cb?.shadows?.g ?? 0) / 100;
  const cbShadB = (cb?.shadows?.b ?? 0) / 100;
  const cbMidR = (cb?.midtones?.r ?? 0) / 100;
  const cbMidG = (cb?.midtones?.g ?? 0) / 100;
  const cbMidB = (cb?.midtones?.b ?? 0) / 100;
  const cbHighR = (cb?.highlights?.r ?? 0) / 100;
  const cbHighG = (cb?.highlights?.g ?? 0) / 100;
  const cbHighB = (cb?.highlights?.b ?? 0) / 100;

  const hasSharpen = adj.sharpen > 0.001;
  const sharpenStep = 1.25 * scaleFactor;
  const sharpenStrength = (adj.sharpen / 100) * 1.9;

  const hasBlur = fx.blur > 0.001;
  const blurRadiusPx = (fx.blur / 100) * 15.0 * scaleFactor;

  const hasAberration = fx.aberration > 0.001;
  const aberrationScale = (fx.aberration / 100) * 18.0 * scaleFactor;

  const hasVignette = Math.abs(adj.vignette) > 0.001;
  const vigNorm = adj.vignette / 100;

  const hasGrain = fx.grain.amount > 0.001;
  const grainPx = Math.max(0.5, grainSizeToBaseTexels(fx.grain.size) * scaleFactor);
  const grainAmpBase = (fx.grain.amount / 100) * 0.44;
  const grainColor = fx.grain.color;
  const grainSeedVal = hashSeedString(options.grainSeed ?? 'velum');

  // Pre-compute warm halation / Pro-Mist scatter energy map if active (2-pass separable tent blur)
  const hasHalation = fx.halation.amount > 0.001;
  const mistVal = fx.mist ?? 0;
  const hasMist = mistVal > 0.001;
  const fadeVal = fx.fade ?? 0;
  const hasFade = fadeVal > 0.001;
  let halationEnergy: Float32Array | null = null;
  if (hasHalation || hasMist) {
    const highlightMask = new Float32Array(pixelCount);
    for (let i = 0; i < pixelCount; i++) {
      const idx = i * 4;
      const r = clamp01((sourceRgba[idx] / 255) * exposureMult);
      const g = clamp01((sourceRgba[idx + 1] / 255) * exposureMult);
      const b = clamp01((sourceRgba[idx + 2] / 255) * exposureMult);
      const luminance = r * LUMA_R + g * LUMA_G + b * LUMA_B;
      highlightMask[i] = smoothstep(0.5, 0.92, luminance);
    }
    const scatterRadius01 = hasHalation ? clamp01(fx.halation.radius) : 0.55;
    const haloRadiusPx = Math.max(
      1,
      Math.round((6 + scatterRadius01 * 36) * scaleFactor),
    );
    const pass1 = boxBlurScalar(highlightMask, width, height, haloRadiusPx);
    halationEnergy = boxBlurScalar(pass1, width, height, Math.max(1, Math.round(haloRadiusPx * 0.6)));
  }
  const halationAmount = clamp01(fx.halation.amount / 100) * 1.45;
  const mistStrength = clamp01(mistVal / 100);
  const fadeToe = clamp01(fadeVal / 100) * 0.22;

  const tmpRgb: [number, number, number] = [0, 0, 0];
  const invW = fullW > 0 ? 1 / fullW : 1;
  const invH = fullH > 0 ? 1 / fullH : 1;

  const sampleAberratedAt = (px: number, py: number, target: [number, number, number]): void => {
    if (!hasAberration) {
      sampleRgbBilinear(sourceRgba, width, height, px, py, target);
      return;
    }
    const uvX = (px + offsetX + 0.5) * invW - 0.5;
    const uvY = (py + offsetY + 0.5) * invH - 0.5;
    const dist = Math.hypot(uvX, uvY);
    if (dist <= 1e-5) {
      sampleRgbBilinear(sourceRgba, width, height, px, py, target);
      return;
    }
    const shiftPx = aberrationScale * dist;
    const dx = (uvX / dist) * shiftPx;
    const dy = (uvY / dist) * shiftPx;

    target[0] = sampleChannelBilinear(sourceRgba, width, height, px + dx, py + dy, 0);
    target[1] = sampleChannelBilinear(sourceRgba, width, height, px, py, 1);
    target[2] = sampleChannelBilinear(sourceRgba, width, height, px - dx, py - dy, 2);
  };

  for (let y = 0; y < height; y++) {
    const vNorm = (y + offsetY + 0.5) * invH;
    const dyVig = (vNorm - 0.5) * 2;
    const rowOffset = y * width;

    for (let x = 0; x < width; x++) {
      const idx = (rowOffset + x) * 4;
      let r: number;
      let g: number;
      let b: number;

      // Stage 4 pre-sampling: Optical blur & chromatic aberration (17-tap dual ring)
      if (hasBlur) {
        sampleAberratedAt(x, y, tmpRgb);
        let ar = tmpRgb[0] * 0.16;
        let ag = tmpRgb[1] * 0.16;
        let ab = tmpRgb[2] * 0.16;
        const innerW = 0.44 / 8;
        const outerW = 0.4 / 8;

        for (let k = 0; k < DISK_OFFSETS.length; k++) {
          const [ox, oy] = DISK_OFFSETS[k];
          sampleAberratedAt(x + ox * blurRadiusPx * 0.5, y + oy * blurRadiusPx * 0.5, tmpRgb);
          ar += tmpRgb[0] * innerW;
          ag += tmpRgb[1] * innerW;
          ab += tmpRgb[2] * innerW;

          sampleAberratedAt(x + ox * blurRadiusPx, y + oy * blurRadiusPx, tmpRgb);
          ar += tmpRgb[0] * outerW;
          ag += tmpRgb[1] * outerW;
          ab += tmpRgb[2] * outerW;
        }
        r = ar;
        g = ag;
        b = ab;
      } else if (hasAberration) {
        sampleAberratedAt(x, y, tmpRgb);
        r = tmpRgb[0];
        g = tmpRgb[1];
        b = tmpRgb[2];
      } else {
        r = sourceRgba[idx] / 255;
        g = sourceRgba[idx + 1] / 255;
        b = sourceRgba[idx + 2] / 255;
      }

      // Stage 3g: 5-tap unsharp mask sharpening
      if (hasSharpen) {
        let nr: number;
        let ng: number;
        let nb: number;
        sampleRgbBilinear(sourceRgba, width, height, x, y - sharpenStep, tmpRgb);
        nr = tmpRgb[0];
        ng = tmpRgb[1];
        nb = tmpRgb[2];
        sampleRgbBilinear(sourceRgba, width, height, x, y + sharpenStep, tmpRgb);
        nr += tmpRgb[0];
        ng += tmpRgb[1];
        nb += tmpRgb[2];
        sampleRgbBilinear(sourceRgba, width, height, x + sharpenStep, y, tmpRgb);
        nr += tmpRgb[0];
        ng += tmpRgb[1];
        nb += tmpRgb[2];
        sampleRgbBilinear(sourceRgba, width, height, x - sharpenStep, y, tmpRgb);
        nr = (nr + tmpRgb[0]) * 0.25;
        ng = (ng + tmpRgb[1]) * 0.25;
        nb = (nb + tmpRgb[2]) * 0.25;

        r = clamp01(r + (r - nr) * sharpenStrength);
        g = clamp01(g + (g - ng) * sharpenStrength);
        b = clamp01(b + (b - nb) * sharpenStrength);
      }

      // Stage 2: 3D LUT with linear intensity blend
      if (parsedLut) {
        const [lr, lg, lb] = sampleLut3D(parsedLut, r, g, b);
        r = r + (lr - r) * filterIntensity;
        g = g + (lg - g) * filterIntensity;
        b = b + (lb - b) * filterIntensity;
      }

      // Stage 3a: Exposure
      if (hasExposure) {
        r = clamp01(r * exposureMult);
        g = clamp01(g * exposureMult);
        b = clamp01(b * exposureMult);
      }

      // Stage 3b: Contrast
      if (hasContrast) {
        r = clamp01((r - 0.5) * contrastFactor + 0.5);
        g = clamp01((g - 0.5) * contrastFactor + 0.5);
        b = clamp01((b - 0.5) * contrastFactor + 0.5);
      }

      // Stage 3c: Highlights & Shadows
      if (hasToneMask) {
        const lum = clamp01(r * LUMA_R + g * LUMA_G + b * LUMA_B);
        const shadowMask = Math.pow(1 - lum, 1.85);
        const highlightMask = Math.pow(lum, 1.85);
        const delta = shadowsScaled * shadowMask + highlightsScaled * highlightMask;
        r = clamp01(r + delta);
        g = clamp01(g + delta);
        b = clamp01(b + delta);
      }

      // Stage 3d: Temperature & Tint
      if (hasTempTint) {
        r = clamp01(r + tempTintR);
        g = clamp01(g + tempTintG);
        b = clamp01(b + tempTintB);
      }

      // Stage 3e: Saturation
      if (hasSat) {
        const lum = r * LUMA_R + g * LUMA_G + b * LUMA_B;
        r = clamp01(lum + (r - lum) * satMult);
        g = clamp01(lum + (g - lum) * satMult);
        b = clamp01(lum + (b - lum) * satMult);
      }

      // Stage 3f: Optional Color Balance
      if (cbActive) {
        const lum = clamp01(r * LUMA_R + g * LUMA_G + b * LUMA_B);
        const wShad = 1 - smoothstep(0, 0.55, lum);
        const wHigh = smoothstep(0.45, 1.0, lum);
        const wMid = clamp01(1 - Math.abs(lum - 0.5) * 2);
        r = clamp01(r + (cbShadR * wShad + cbMidR * wMid + cbHighR * wHigh) * 0.25);
        g = clamp01(g + (cbShadG * wShad + cbMidG * wMid + cbHighG * wHigh) * 0.25);
        b = clamp01(b + (cbShadB * wShad + cbMidB * wMid + cbHighB * wHigh) * 0.25);
      }

      // Stage 4: Warm film halation
      if (hasHalation && halationEnergy) {
        const energy = halationEnergy[rowOffset + x] * halationAmount;
        if (energy > 1e-4) {
          r = clamp01(r + energy * 1.0 * (1 - r * 0.28));
          g = clamp01(g + energy * 0.24 * (1 - g * 0.28));
          b = clamp01(b + energy * 0.05 * (1 - b * 0.28));
        }
      }

      // Stage 4b: Pro-Mist neutral optical highlight diffusion
      if (hasMist && halationEnergy) {
        const mEnergy = halationEnergy[rowOffset + x] * mistStrength * 0.72;
        if (mEnergy > 1e-4) {
          r = clamp01(r + mEnergy * 1.0 * (1 - r * 0.42));
          g = clamp01(g + mEnergy * 0.985 * (1 - g * 0.42));
          b = clamp01(b + mEnergy * 0.955 * (1 - b * 0.42));
        }
        const veil = mistStrength * 0.28;
        r = clamp01(r + (r * 0.96 + 0.025 - r) * veil);
        g = clamp01(g + (g * 0.96 + 0.025 - g) * veil);
        b = clamp01(b + (b * 0.96 + 0.025 - b) * veil);
      }

      // Stage 4c: Analog print matte black-point fade
      if (hasFade) {
        r = clamp01(r * (1 - fadeToe) + fadeToe);
        g = clamp01(g * (1 - fadeToe) + fadeToe);
        b = clamp01(b * (1 - fadeToe) + fadeToe);
      }

      // Stage 3h: Radial vignette
      if (hasVignette) {
        const uNorm = (x + offsetX + 0.5) * invW;
        const dxVig = (uNorm - 0.5) * 2;
        const r2 = dxVig * dxVig + dyVig * dyVig;
        const falloff = smoothstep(0.28, 1.85, r2);
        if (vigNorm < 0) {
          const mult = 1 - -vigNorm * 0.92 * falloff;
          r *= mult;
          g *= mult;
          b *= mult;
        } else {
          const lift = vigNorm * 0.78 * falloff;
          r = r + (1 - r) * lift;
          g = g + (1 - g) * lift;
          b = b + (1 - b) * lift;
        }
      }

      // Stage 4: Deterministic procedural film grain
      if (hasGrain) {
        const gx = Math.floor((x + offsetX + 0.5) / grainPx);
        const gy = Math.floor((y + offsetY + 0.5) / grainPx);
        const lum = clamp01(r * LUMA_R + g * LUMA_G + b * LUMA_B);
        const midWeight = 0.45 + 0.55 * (1 - Math.abs(2 * lum - 1));
        const amp = grainAmpBase * midWeight;
        const gBase = gaussianNoise(gx, gy, grainSeedVal);

        if (grainColor) {
          const gR = gaussianNoise(gx + 37, gy + 11, grainSeedVal + 1.13);
          const gG = gaussianNoise(gx + 73, gy + 29, grainSeedVal + 2.27);
          const gB = gaussianNoise(gx + 19, gy + 83, grainSeedVal + 3.41);
          r = clamp01(r + (gBase * 0.7 + gR * 0.3) * amp);
          g = clamp01(g + (gBase * 0.7 + gG * 0.3) * amp);
          b = clamp01(b + (gBase * 0.7 + gB * 0.3) * amp);
        } else {
          const delta = gBase * amp;
          r = clamp01(r + delta);
          g = clamp01(g + delta);
          b = clamp01(b + delta);
        }
      }

      out[idx] = clampByte(r * 255);
      out[idx + 1] = clampByte(g * 255);
      out[idx + 2] = clampByte(b * 255);
      out[idx + 3] = sourceRgba[idx + 3];
    }
  }

  return out;
}

/**
 * Pure Canvas2D + CPU pixel fallback renderer implementing the complete Velum pipeline.
 * Runs cleanly on browsers without WebGL2, after WebGL2 context loss, and in Node/jsdom tests.
 */
export class Canvas2DPipelineRenderer implements ImagePipelineRenderer {
  readonly backend = 'canvas2d' as const;
  readonly capabilities: RendererCapabilities;

  private readonly outputCanvas?: SurfaceCanvas;
  private readonly createCanvas: CanvasFactory;

  constructor(outputCanvas?: SurfaceCanvas, createCanvas: CanvasFactory = createDefaultCanvas) {
    this.outputCanvas = outputCanvas;
    this.createCanvas = createCanvas;
    this.capabilities = {
      backend: 'canvas2d',
      maxTextureSize: 16384,
      supportsTexture3D: false,
      supportsOffscreenCanvas: typeof OffscreenCanvas !== 'undefined',
    };
  }

  private executePipeline(input: RenderInput): {
    canvas: SurfaceCanvas;
    width: number;
    height: number;
  } {
    input.onProgress?.({ stage: 'geometry', progress: 0.1 });

    const geo = renderGeometryStage(
      input.source,
      input.sourceWidth,
      input.sourceHeight,
      input.edit.geometry,
      input.maxDimension,
      this.createCanvas,
    );

    const { width, height } = geo.layout;

    if (input.bypassEdits) {
      return { canvas: geo.canvas, width, height };
    }

    if (hasStage2To4Edits(input.edit, input.lut)) {
      input.onProgress?.({ stage: 'adjust', progress: 0.45 });

      const ctx = getContext2D(geo.canvas, { willReadFrequently: true });
      const imageData = ctx.getImageData(0, 0, width, height);
      const processed = processPixels(imageData.data, width, height, input.edit, {
        lut: input.lut,
        grainSeed: input.grainSeed,
        bypassEdits: false,
      });

      imageData.data.set(processed);
      ctx.putImageData(imageData, 0, 0);
    }

    if (hasStage5Or6(input.edit.effects, input.edit.finish)) {
      input.onProgress?.({ stage: 'overlays', progress: 0.78 });
      const finished = applyStage5And6(
        geo.canvas,
        width,
        height,
        input.edit.effects,
        input.edit.finish,
        {
          capturedAt: input.capturedAt,
          grainSeed: input.grainSeed,
          createCanvas: this.createCanvas,
        },
      );
      input.onProgress?.({ stage: 'finish', progress: 0.9 });
      return finished;
    }

    return { canvas: geo.canvas, width, height };
  }

  async render(input: RenderInput): Promise<RenderOutput> {
    const start = performance.now();
    const result = this.executePipeline(input);
    const isPreview = input.mode === 'preview';
    const estMemMB = (result.width * result.height * 4 * 2) / (1024 * 1024);

    if (this.outputCanvas) {
      if (this.outputCanvas.width !== result.width || this.outputCanvas.height !== result.height) {
        this.outputCanvas.width = result.width;
        this.outputCanvas.height = result.height;
      }
      const outCtx = getContext2D(this.outputCanvas);
      outCtx.clearRect(0, 0, result.width, result.height);
      outCtx.drawImage(result.canvas as CanvasImageSource, 0, 0, result.width, result.height);

      const durationMs = performance.now() - start;
      if (isPreview) {
        perfMonitor.recordFrame({
          durationMs,
          width: result.width,
          height: result.height,
          backend: this.backend,
          passesPerFrame: 2,
          estimatedGpuMemoryMB: estMemMB,
        });
      }

      return {
        width: result.width,
        height: result.height,
        backend: this.backend,
        durationMs,
      };
    }

    let bitmap: ImageBitmap | undefined;
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(result.canvas as ImageBitmapSource);
    }

    const durationMs = performance.now() - start;
    if (isPreview) {
      perfMonitor.recordFrame({
        durationMs,
        width: result.width,
        height: result.height,
        backend: this.backend,
        passesPerFrame: 2,
        estimatedGpuMemoryMB: estMemMB,
      });
    }

    return {
      width: result.width,
      height: result.height,
      backend: this.backend,
      durationMs,
      bitmap,
    };
  }

  async renderToBlob(input: RenderInput, options: ExportOptions): Promise<RenderBlobOutput> {
    const start = performance.now();
    const result = this.executePipeline(input);

    input.onProgress?.({ stage: 'encode', progress: 0.94 });
    const blob = await encodeCanvasToBlob(result.canvas, options);
    input.onProgress?.({ stage: 'encode', progress: 1 });

    return {
      blob,
      width: result.width,
      height: result.height,
      backend: this.backend,
      durationMs: performance.now() - start,
    };
  }

  dispose(): void {
    // No GPU allocations held by Canvas2D backend.
  }
}
