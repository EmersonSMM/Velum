import { REFERENCE_LONG_EDGE_PX } from '../pipeline/types';
import {
  drawRasterCover,
  getCachedTextureAsset,
  getTextureBlendMode,
} from './textureLoader';
import type {
  DateStampFinish,
  FrameFinish,
  FrameStyleId,
  Rotation90,
  TextColorId,
  TextFontId,
  TextOverlayFinish,
} from '../types/edit';

/** Canvas 2D context compatible with both main thread and Web Worker OffscreenCanvas. */
export type Canvas2DContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Canvas surface compatible with both DOM HTMLCanvasElement and Worker OffscreenCanvas. */
export type CanvasSurface = HTMLCanvasElement | OffscreenCanvas;

/** Optional factory for allocating target canvases in headless or Worker contexts. */
export type CanvasFactory = (width: number, height: number) => CanvasSurface;

/** Bilingual metadata descriptor for procedural overlays and editorial frames. */
export interface OverlayStyleMeta<TId extends string = string> {
  readonly id: TId;
  readonly labelEs: string;
  readonly labelEn: string;
}

export type LightLeakStyleId =
  | 'leak-amber'
  | 'leak-crimson'
  | 'leak-sunset'
  | 'leak-prism'
  | 'leak-halo'
  | 'leak-anamorphic'
  | 'leak-burn'
  | 'leak-gold'
  | 'leak-emerald'
  | 'leak-rose'
  | 'leak-edge';
export type TextureGroupId = 'dust' | 'paper' | 'digital' | 'optical';
export type TextureStyleId =
  | 'tex-dust'
  | 'tex-dust-heavy'
  | 'tex-scratches'
  | 'tex-patina'
  | 'tex-speckle'
  | 'tex-emulsion'
  | 'tex-cotton'
  | 'tex-archival'
  | 'tex-newsprint'
  | 'tex-crease'
  | 'tex-linen'
  | 'tex-risograph'
  | 'tex-vhs'
  | 'tex-crt'
  | 'tex-chroma'
  | 'tex-halftone'
  | 'tex-ccd'
  | 'tex-glitch'
  | 'tex-bokeh'
  | 'tex-rain'
  | 'tex-prism-glass'
  | 'tex-wetplate'
  | 'tex-frost';
export type BuiltInFrameStyleId =
  | 'clean'
  | 'film'
  | 'film-8mm'
  | 'medium-6x7'
  | 'slide'
  | 'overscan'
  | 'instant'
  | 'rounded'
  | 'contact';

export interface GroupedTextureStyleMeta extends OverlayStyleMeta<TextureStyleId> {
  readonly group: TextureGroupId;
}

/** Original high-resolution & procedural light-leak styles. */
export const LIGHT_LEAK_STYLES: readonly OverlayStyleMeta<LightLeakStyleId>[] = Object.freeze([
  Object.freeze({ id: 'leak-amber', labelEs: 'Ámbar', labelEn: 'Amber' }),
  Object.freeze({ id: 'leak-crimson', labelEs: 'Carmín', labelEn: 'Crimson' }),
  Object.freeze({ id: 'leak-sunset', labelEs: 'Ocaso', labelEn: 'Sunset' }),
  Object.freeze({ id: 'leak-prism', labelEs: 'Prisma', labelEn: 'Prism' }),
  Object.freeze({ id: 'leak-halo', labelEs: 'Halo', labelEn: 'Flare' }),
  Object.freeze({ id: 'leak-anamorphic', labelEs: 'Anamórfica', labelEn: 'Anamorphic' }),
  Object.freeze({ id: 'leak-burn', labelEs: 'Quemada', labelEn: 'Film Burn' }),
  Object.freeze({ id: 'leak-gold', labelEs: 'Dorada', labelEn: 'Gold Flare' }),
  Object.freeze({ id: 'leak-emerald', labelEs: 'Esmeralda', labelEn: 'Emerald' }),
  Object.freeze({ id: 'leak-rose', labelEs: 'Rosa', labelEn: 'Twilight' }),
]);

/** Original high-resolution & procedural analog surface texture styles grouped by material. */
export const TEXTURE_STYLES: readonly GroupedTextureStyleMeta[] = Object.freeze([
  // Dust & Scratches
  Object.freeze({ id: 'tex-dust', group: 'dust', labelEs: 'Polvo', labelEn: 'Dust' }),
  Object.freeze({ id: 'tex-dust-heavy', group: 'dust', labelEs: 'Polvo+', labelEn: 'Heavy Dust' }),
  Object.freeze({ id: 'tex-scratches', group: 'dust', labelEs: 'Rayas', labelEn: 'Scratches' }),
  Object.freeze({ id: 'tex-patina', group: 'dust', labelEs: 'Pátina', labelEn: 'Patina' }),
  Object.freeze({ id: 'tex-speckle', group: 'dust', labelEs: 'Moteado', labelEn: 'Speckle' }),
  Object.freeze({ id: 'tex-emulsion', group: 'dust', labelEs: 'Emulsión', labelEn: 'Emulsion' }),
  // Paper & Tactile
  Object.freeze({ id: 'tex-cotton', group: 'paper', labelEs: 'Algodón', labelEn: 'Cotton' }),
  Object.freeze({ id: 'tex-archival', group: 'paper', labelEs: 'Papel', labelEn: 'Paper' }),
  Object.freeze({ id: 'tex-newsprint', group: 'paper', labelEs: 'Prensa', labelEn: 'Newsprint' }),
  Object.freeze({ id: 'tex-crease', group: 'paper', labelEs: 'Pliegue', labelEn: 'Crease' }),
  Object.freeze({ id: 'tex-linen', group: 'paper', labelEs: 'Lino', labelEn: 'Linen' }),
  Object.freeze({ id: 'tex-risograph', group: 'paper', labelEs: 'Riso', labelEn: 'Risograph' }),
  // Digital / Retro
  Object.freeze({ id: 'tex-vhs', group: 'digital', labelEs: 'VHS', labelEn: 'VHS' }),
  Object.freeze({ id: 'tex-crt', group: 'digital', labelEs: 'CRT', labelEn: 'CRT' }),
  Object.freeze({ id: 'tex-chroma', group: 'digital', labelEs: 'Croma', labelEn: 'Chroma' }),
  Object.freeze({ id: 'tex-halftone', group: 'digital', labelEs: 'Trama', labelEn: 'Halftone' }),
  Object.freeze({ id: 'tex-ccd', group: 'digital', labelEs: 'CCD', labelEn: 'CCD' }),
  Object.freeze({ id: 'tex-glitch', group: 'digital', labelEs: 'Señal', labelEn: 'Sync' }),
  // Optical & Chemical
  Object.freeze({ id: 'tex-bokeh', group: 'optical', labelEs: 'Bokeh', labelEn: 'Bokeh' }),
  Object.freeze({ id: 'tex-rain', group: 'optical', labelEs: 'Lluvia', labelEn: 'Rain' }),
  Object.freeze({ id: 'tex-prism-glass', group: 'optical', labelEs: 'Prisma', labelEn: 'Prism' }),
  Object.freeze({ id: 'tex-wetplate', group: 'optical', labelEs: 'Colodión', labelEn: 'Wet Plate' }),
  Object.freeze({ id: 'tex-frost', group: 'optical', labelEs: 'Esmeril', labelEn: 'Frosted' }),
]);

/** Original editorial gallery & analog frame styles. */
export const FRAME_STYLES: readonly OverlayStyleMeta<BuiltInFrameStyleId>[] = Object.freeze([
  Object.freeze({ id: 'clean', labelEs: 'Limpio', labelEn: 'Clean' }),
  Object.freeze({ id: 'film', labelEs: '35mm', labelEn: '35mm' }),
  Object.freeze({ id: 'film-8mm', labelEs: '8mm', labelEn: '8mm' }),
  Object.freeze({ id: 'medium-6x7', labelEs: '120', labelEn: '120' }),
  Object.freeze({ id: 'slide', labelEs: 'Diapo', labelEn: 'Slide' }),
  Object.freeze({ id: 'overscan', labelEs: 'Negativo', labelEn: 'Overscan' }),
  Object.freeze({ id: 'instant', labelEs: 'Instante', labelEn: 'Instant' }),
  Object.freeze({ id: 'rounded', labelEs: 'Suave', labelEn: 'Rounded' }),
  Object.freeze({ id: 'contact', labelEs: 'Contacto', labelEn: 'Contact' }),
]);

/** Computed pixel geometry of an editorial frame around a source image. */
export interface FrameLayout {
  width: number;
  height: number;
  imageRect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  padding: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
  cornerRadius: number;
}

/** Result returned by `applyFrameFinish`. */
export interface FramedCanvasResult {
  canvas: CanvasSurface;
  width: number;
  height: number;
  imageRect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

function clamp(value: number, min: number, max: number): number {
  if (value <= min) return min;
  if (value >= max) return max;
  return value;
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

/** Deterministic FNV-1a 32-bit string hash for reproducible procedural textures. */
function hashStringToUint32(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Fast deterministic Mulberry32 PRNG returning values in [0, 1). */
function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Execute a drawing callback inside a clockwise 90-degree rotated coordinate space,
 * returning the logical `(w, h)` dimensions so overlays rotate cleanly across aspect ratios.
 */
function withRotation90(
  ctx: Canvas2DContext,
  width: number,
  height: number,
  rotation90: Rotation90,
  draw: (w: number, h: number) => void,
): void {
  ctx.save();
  switch (rotation90) {
    case 90:
      ctx.translate(width, 0);
      ctx.rotate(Math.PI / 2);
      draw(height, width);
      break;
    case 180:
      ctx.translate(width, height);
      ctx.rotate(Math.PI);
      draw(width, height);
      break;
    case 270:
      ctx.translate(0, height);
      ctx.rotate(-Math.PI / 2);
      draw(height, width);
      break;
    case 0:
    default:
      draw(width, height);
      break;
  }
  ctx.restore();
}

function traceRoundedRectPath(
  ctx: Canvas2DContext,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width * 0.5, height * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.arcTo(x + width, y, x + width, y + r, r);
  ctx.lineTo(x + width, y + height - r);
  ctx.arcTo(x + width, y + height, x + width - r, y + height, r);
  ctx.lineTo(x + r, y + height);
  ctx.arcTo(x, y + height, x, y + height - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function createDefaultCanvas(sourceCanvas: CanvasSurface, width: number, height: number): CanvasSurface {
  if (typeof OffscreenCanvas !== 'undefined' && sourceCanvas instanceof OffscreenCanvas) {
    return new OffscreenCanvas(width, height);
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  throw new Error('No canvas constructor available in the current runtime.');
}

function get2DContext(canvas: CanvasSurface): Canvas2DContext {
  if (typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to acquire OffscreenCanvasRenderingContext2D.');
    }
    return ctx;
  }
  const ctx = (canvas as HTMLCanvasElement).getContext('2d');
  if (!ctx) {
    throw new Error('Unable to acquire CanvasRenderingContext2D.');
  }
  return ctx;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. PROCEDURAL LIGHT LEAKS
// ─────────────────────────────────────────────────────────────────────────────

function paintRadialGlow(
  ctx: Canvas2DContext,
  cx: number,
  cy: number,
  radius: number,
  stops: readonly [number, string][],
  w: number,
  h: number,
): void {
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, radius));
  for (let i = 0; i < stops.length; i++) {
    grad.addColorStop(stops[i][0], stops[i][1]);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Draw a deterministic, resolution-independent organic light leak using `screen` blending.
 * Works identically on `CanvasRenderingContext2D` and `OffscreenCanvasRenderingContext2D`.
 */
export function drawLightLeakOverlay(
  ctx: Canvas2DContext,
  width: number,
  height: number,
  styleId: string | null | undefined,
  intensity01: number,
  rotation90: Rotation90 = 0,
): void {
  const alpha = clamp01(intensity01);
  if (!styleId || alpha <= 0 || width <= 0 || height <= 0) {
    return;
  }

  withRotation90(ctx, width, height, rotation90, (w, h) => {
    const raster = getCachedTextureAsset(styleId);
    if (raster) {
      drawRasterCover(ctx, raster, w, h, getTextureBlendMode(styleId), alpha);
      return;
    }

    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = alpha;
    const diag = Math.hypot(w, h);

    switch (styleId) {
      case 'leak-amber': {
        // Broad warm golden spill from upper-right edge
        paintRadialGlow(
          ctx,
          w * 0.94,
          h * 0.24,
          diag * 0.62,
          [
            [0.0, 'rgba(255, 224, 146, 0.72)'],
            [0.24, 'rgba(255, 168, 56, 0.56)'],
            [0.56, 'rgba(230, 102, 28, 0.22)'],
            [1.0, 'rgba(230, 102, 28, 0)'],
          ],
          w,
          h,
        );
        // Secondary lower-right amber reflection
        paintRadialGlow(
          ctx,
          w * 0.78,
          h * 0.72,
          diag * 0.42,
          [
            [0.0, 'rgba(255, 184, 78, 0.34)'],
            [0.45, 'rgba(222, 114, 34, 0.14)'],
            [1.0, 'rgba(222, 114, 34, 0)'],
          ],
          w,
          h,
        );
        // Soft linear warm edge wash
        const edgeGrad = ctx.createLinearGradient(w, 0, w * 0.52, h * 0.2);
        edgeGrad.addColorStop(0, 'rgba(255, 196, 98, 0.38)');
        edgeGrad.addColorStop(0.5, 'rgba(245, 134, 44, 0.12)');
        edgeGrad.addColorStop(1, 'rgba(245, 134, 44, 0)');
        ctx.fillStyle = edgeGrad;
        ctx.fillRect(0, 0, w, h);
        break;
      }

      case 'leak-crimson': {
        // Vertical carmine-orange film-back bleed from left margin
        const band = ctx.createLinearGradient(0, h * 0.15, w * 0.48, h * 0.3);
        band.addColorStop(0.0, 'rgba(232, 46, 34, 0.78)');
        band.addColorStop(0.28, 'rgba(255, 86, 40, 0.52)');
        band.addColorStop(0.62, 'rgba(210, 36, 48, 0.18)');
        band.addColorStop(1.0, 'rgba(210, 36, 48, 0)');
        ctx.fillStyle = band;
        ctx.fillRect(0, 0, w, h);

        // Hot tangerine core near left-center
        paintRadialGlow(
          ctx,
          w * 0.08,
          h * 0.46,
          diag * 0.44,
          [
            [0.0, 'rgba(255, 142, 68, 0.68)'],
            [0.32, 'rgba(238, 52, 36, 0.42)'],
            [0.68, 'rgba(176, 18, 38, 0.12)'],
            [1.0, 'rgba(176, 18, 38, 0)'],
          ],
          w,
          h,
        );

        // Subtle ember bloom toward bottom-left corner
        paintRadialGlow(
          ctx,
          w * 0.24,
          h * 0.92,
          diag * 0.32,
          [
            [0.0, 'rgba(255, 108, 44, 0.36)'],
            [0.55, 'rgba(196, 30, 36, 0.12)'],
            [1.0, 'rgba(196, 30, 36, 0)'],
          ],
          w,
          h,
        );
        break;
      }

      case 'leak-edge': {
        // Subtle light-seal edge burn hugging the left border
        const leftSeal = ctx.createLinearGradient(0, 0, w * 0.34, 0);
        leftSeal.addColorStop(0.0, 'rgba(255, 212, 134, 0.72)');
        leftSeal.addColorStop(0.16, 'rgba(255, 136, 52, 0.56)');
        leftSeal.addColorStop(0.48, 'rgba(218, 66, 34, 0.22)');
        leftSeal.addColorStop(1.0, 'rgba(218, 66, 34, 0)');
        ctx.fillStyle = leftSeal;
        ctx.fillRect(0, 0, w, h);

        // Soft upper-left corner flare
        paintRadialGlow(
          ctx,
          w * 0.04,
          h * 0.14,
          diag * 0.36,
          [
            [0.0, 'rgba(255, 232, 168, 0.54)'],
            [0.4, 'rgba(255, 148, 62, 0.24)'],
            [1.0, 'rgba(255, 148, 62, 0)'],
          ],
          w,
          h,
        );

        // Whisper of warm edge leak along opposite top rim
        const topRim = ctx.createLinearGradient(0, 0, 0, h * 0.18);
        topRim.addColorStop(0.0, 'rgba(255, 162, 74, 0.32)');
        topRim.addColorStop(1.0, 'rgba(255, 162, 74, 0)');
        ctx.fillStyle = topRim;
        ctx.fillRect(0, 0, w, h);
        break;
      }

      case 'leak-prism': {
        // Diagonal optical dispersion ribbon across upper-left
        const ribbon = ctx.createLinearGradient(0, 0, w * 0.68, h * 0.58);
        ribbon.addColorStop(0.0, 'rgba(255, 136, 128, 0.52)');
        ribbon.addColorStop(0.24, 'rgba(255, 214, 128, 0.44)');
        ribbon.addColorStop(0.48, 'rgba(132, 206, 255, 0.36)');
        ribbon.addColorStop(0.72, 'rgba(174, 130, 255, 0.26)');
        ribbon.addColorStop(1.0, 'rgba(174, 130, 255, 0)');
        ctx.fillStyle = ribbon;
        ctx.fillRect(0, 0, w, h);

        // Soft champagne-rose caustics glow
        paintRadialGlow(
          ctx,
          w * 0.18,
          h * 0.22,
          diag * 0.38,
          [
            [0.0, 'rgba(255, 224, 164, 0.52)'],
            [0.42, 'rgba(255, 144, 158, 0.24)'],
            [1.0, 'rgba(255, 144, 158, 0)'],
          ],
          w,
          h,
        );

        // Delicate cool-violet counter-reflection on bottom-right
        paintRadialGlow(
          ctx,
          w * 0.86,
          h * 0.78,
          diag * 0.36,
          [
            [0.0, 'rgba(128, 186, 255, 0.38)'],
            [0.45, 'rgba(172, 132, 255, 0.18)'],
            [1.0, 'rgba(172, 132, 255, 0)'],
          ],
          w,
          h,
        );
        break;
      }

      default:
        break;
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. PROCEDURAL ANALOG TEXTURES (DUST, SCRATCHES, COTTON, ARCHIVAL PAPER)
// ─────────────────────────────────────────────────────────────────────────────

function drawDustTexture(
  ctx: Canvas2DContext,
  w: number,
  h: number,
  alpha: number,
  scale: number,
  rand: () => number,
): void {
  // Bright negative dust specks & tiny curved lint fibers
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  const speckCount = 115;
  for (let i = 0; i < speckCount; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const radius = (0.45 + Math.pow(rand(), 2.6) * 2.1) * scale;
    const opacity = (0.18 + rand() * 0.56) * alpha;
    ctx.fillStyle = `rgba(252, 249, 240, ${opacity.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.4, radius), 0, Math.PI * 2);
    ctx.fill();
  }

  // Organic curved lint hairs (few, delicate, mostly near frame edges)
  const hairCount = 14;
  ctx.lineCap = 'round';
  for (let i = 0; i < hairCount; i++) {
    const edgeBias = rand() < 0.65;
    const x0 = edgeBias
      ? (rand() < 0.5 ? rand() * 0.25 : 0.75 + rand() * 0.25) * w
      : rand() * w;
    const y0 = rand() * h;
    const len = (10 + rand() * 28) * scale;
    const angle = rand() * Math.PI * 2;
    const bend = (rand() - 0.5) * len * 0.65;

    const x2 = x0 + Math.cos(angle) * len;
    const y2 = y0 + Math.sin(angle) * len;
    const cx = (x0 + x2) * 0.5 - Math.sin(angle) * bend;
    const cy = (y0 + y2) * 0.5 + Math.cos(angle) * bend;

    const opacity = (0.22 + rand() * 0.42) * alpha;
    ctx.strokeStyle = `rgba(250, 246, 236, ${opacity.toFixed(3)})`;
    ctx.lineWidth = Math.max(0.5, (0.55 + rand() * 0.75) * scale);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x2, y2);
    ctx.stroke();
  }
  ctx.restore();

  // Subtle dark positive emulsion specks
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  const darkCount = 32;
  for (let i = 0; i < darkCount; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const radius = (0.4 + Math.pow(rand(), 2.2) * 1.4) * scale;
    const opacity = (0.12 + rand() * 0.24) * alpha;
    ctx.fillStyle = `rgba(26, 24, 20, ${opacity.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.35, radius), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawScratchesTexture(
  ctx: Canvas2DContext,
  w: number,
  h: number,
  alpha: number,
  scale: number,
  rand: () => number,
): void {
  ctx.save();
  ctx.lineCap = 'round';

  // Fine longitudinal film-transport hairlines (screen)
  ctx.globalCompositeOperation = 'screen';
  const brightTracks = 18;
  for (let i = 0; i < brightTracks; i++) {
    const xBase = rand() * w;
    const yStart = rand() * h * 0.45;
    const span = (0.28 + rand() * 0.72) * h;
    const yEnd = Math.min(h, yStart + span);
    const drift = (rand() - 0.5) * 4.5 * scale;
    const opacity = (0.1 + rand() * 0.34) * alpha;

    ctx.strokeStyle = `rgba(248, 245, 236, ${opacity.toFixed(3)})`;
    ctx.lineWidth = Math.max(0.45, (0.4 + rand() * 0.85) * scale);
    ctx.beginPath();
    ctx.moveTo(xBase, yStart);
    ctx.quadraticCurveTo(xBase + drift, (yStart + yEnd) * 0.5, xBase + drift * 0.4, yEnd);
    ctx.stroke();
  }

  // Short intermittent transport micro-nicks
  const nickCount = 46;
  for (let i = 0; i < nickCount; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = (5 + rand() * 24) * scale;
    const tilt = (rand() - 0.5) * 1.6 * scale;
    const opacity = (0.14 + rand() * 0.36) * alpha;
    ctx.strokeStyle = `rgba(255, 252, 244, ${opacity.toFixed(3)})`;
    ctx.lineWidth = Math.max(0.4, (0.35 + rand() * 0.65) * scale);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + tilt, y + len);
    ctx.stroke();
  }

  // Subtle dark emulsion scratches (multiply)
  ctx.globalCompositeOperation = 'multiply';
  const darkTracks = 9;
  for (let i = 0; i < darkTracks; i++) {
    const xBase = rand() * w;
    const yStart = rand() * h * 0.3;
    const yEnd = Math.min(h, yStart + (0.35 + rand() * 0.65) * h);
    const drift = (rand() - 0.5) * 3.5 * scale;
    const opacity = (0.08 + rand() * 0.18) * alpha;
    ctx.strokeStyle = `rgba(28, 26, 22, ${opacity.toFixed(3)})`;
    ctx.lineWidth = Math.max(0.4, (0.4 + rand() * 0.65) * scale);
    ctx.beginPath();
    ctx.moveTo(xBase, yStart);
    ctx.quadraticCurveTo(xBase + drift, (yStart + yEnd) * 0.5, xBase, yEnd);
    ctx.stroke();
  }
  ctx.restore();
}

function drawCottonTexture(
  ctx: Canvas2DContext,
  w: number,
  h: number,
  alpha: number,
  scale: number,
  rand: () => number,
): void {
  // Subtle organic paper clouding (matte rag variation)
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  const cloudCount = 16;
  const diag = Math.hypot(w, h);
  for (let i = 0; i < cloudCount; i++) {
    const cx = rand() * w;
    const cy = rand() * h;
    const radius = (0.14 + rand() * 0.24) * diag;
    const op = (0.025 + rand() * 0.04) * alpha;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
    grad.addColorStop(0, `rgba(198, 188, 170, ${op.toFixed(3)})`);
    grad.addColorStop(1, 'rgba(198, 188, 170, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();

  // Tactile cotton-rag micro-fibers (light + shadowed fibers)
  ctx.save();
  ctx.lineCap = 'round';
  ctx.globalCompositeOperation = 'screen';
  const lightFibers = 260;
  for (let i = 0; i < lightFibers; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = (6 + rand() * 20) * scale;
    const angle = rand() * Math.PI * 2;
    const bend = (rand() - 0.5) * len * 0.45;
    const x2 = x + Math.cos(angle) * len;
    const y2 = y + Math.sin(angle) * len;
    const op = (0.05 + rand() * 0.12) * alpha;

    ctx.strokeStyle = `rgba(250, 246, 236, ${op.toFixed(3)})`;
    ctx.lineWidth = Math.max(0.45, (0.45 + rand() * 0.65) * scale);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      (x + x2) * 0.5 - Math.sin(angle) * bend,
      (y + y2) * 0.5 + Math.cos(angle) * bend,
      x2,
      y2,
    );
    ctx.stroke();
  }

  ctx.globalCompositeOperation = 'multiply';
  const darkFibers = 180;
  for (let i = 0; i < darkFibers; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = (5 + rand() * 16) * scale;
    const angle = rand() * Math.PI * 2;
    const x2 = x + Math.cos(angle) * len;
    const y2 = y + Math.sin(angle) * len;
    const op = (0.04 + rand() * 0.1) * alpha;

    ctx.strokeStyle = `rgba(92, 82, 68, ${op.toFixed(3)})`;
    ctx.lineWidth = Math.max(0.4, (0.4 + rand() * 0.55) * scale);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawArchivalTexture(
  ctx: Canvas2DContext,
  w: number,
  h: number,
  alpha: number,
  scale: number,
  rand: () => number,
): void {
  // Subtle warm archival paper patina & delicate aged perimeter
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  const cx = w * 0.5;
  const cy = h * 0.5;
  const outerR = Math.hypot(cx, cy);
  const patina = ctx.createRadialGradient(cx, cy, outerR * 0.35, cx, cy, outerR);
  patina.addColorStop(0, `rgba(244, 236, 220, ${(0.08 * alpha).toFixed(3)})`);
  patina.addColorStop(0.75, `rgba(222, 208, 184, ${(0.18 * alpha).toFixed(3)})`);
  patina.addColorStop(1, `rgba(182, 164, 138, ${(0.32 * alpha).toFixed(3)})`);
  ctx.fillStyle = patina;
  ctx.fillRect(0, 0, w, h);

  // Subtle laid-paper horizontal ribs
  const ribSpacing = Math.max(4, 10 * scale);
  ctx.strokeStyle = `rgba(110, 96, 78, ${(0.045 * alpha).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.5, 0.7 * scale);
  ctx.beginPath();
  for (let y = ribSpacing * 0.5; y < h; y += ribSpacing) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();

  // Microscopic pulp inclusions
  const pulpCount = 190;
  for (let i = 0; i < pulpCount; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = (0.35 + Math.pow(rand(), 2) * 1.25) * scale;
    const op = (0.06 + rand() * 0.16) * alpha;
    ctx.fillStyle = `rgba(88, 72, 54, ${op.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.35, r), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Soft ivory paper tooth highlights
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const toothCount = 120;
  for (let i = 0; i < toothCount; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = (0.5 + rand() * 1.4) * scale;
    const op = (0.04 + rand() * 0.1) * alpha;
    ctx.fillStyle = `rgba(252, 246, 232, ${op.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.4, r), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draw a deterministic, resolution-independent analog surface texture overlay.
 * Works identically on `CanvasRenderingContext2D` and `OffscreenCanvasRenderingContext2D`.
 */
export function drawTextureOverlay(
  ctx: Canvas2DContext,
  width: number,
  height: number,
  styleId: string | null | undefined,
  intensity01: number,
  rotation90: Rotation90 = 0,
  seed = 'velum',
): void {
  const alpha = clamp01(intensity01);
  if (!styleId || alpha <= 0 || width <= 0 || height <= 0) {
    return;
  }

  const rand = createPrng(hashStringToUint32(`${seed}:${styleId}`));

  withRotation90(ctx, width, height, rotation90, (w, h) => {
    const raster = getCachedTextureAsset(styleId);
    if (raster) {
      drawRasterCover(ctx, raster, w, h, getTextureBlendMode(styleId), alpha);
      return;
    }

    const scale = Math.max(w, h) / REFERENCE_LONG_EDGE_PX;
    switch (styleId) {
      case 'tex-dust':
        drawDustTexture(ctx, w, h, alpha, scale, rand);
        break;
      case 'tex-scratches':
        drawScratchesTexture(ctx, w, h, alpha, scale, rand);
        break;
      case 'tex-cotton':
        drawCottonTexture(ctx, w, h, alpha, scale, rand);
        break;
      case 'tex-archival':
        drawArchivalTexture(ctx, w, h, alpha, scale, rand);
        break;
      default:
        break;
    }
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. EDITORIAL & ANALOG FRAME FINISHES
// ─────────────────────────────────────────────────────────────────────────────

function isRecognizedFrameStyle(id: FrameStyleId | null): id is BuiltInFrameStyleId {
  return (
    id === 'clean' ||
    id === 'film' ||
    id === 'film-8mm' ||
    id === 'medium-6x7' ||
    id === 'slide' ||
    id === 'overscan' ||
    id === 'instant' ||
    id === 'rounded' ||
    id === 'contact'
  );
}

/**
 * Compute exact output dimensions and image placement for an editorial frame.
 * Scales proportionally to `frame.margin` (0..100) and source short edge.
 */
export function computeFrameLayout(
  sourceWidth: number,
  sourceHeight: number,
  frame: FrameFinish,
): FrameLayout {
  const srcW = Math.max(1, Math.round(sourceWidth));
  const srcH = Math.max(1, Math.round(sourceHeight));

  if (!isRecognizedFrameStyle(frame.id)) {
    return {
      width: srcW,
      height: srcH,
      imageRect: { x: 0, y: 0, width: srcW, height: srcH },
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      cornerRadius: 0,
    };
  }

  const m = clamp(frame.margin, 0, 100) / 100;
  const shortEdge = Math.min(srcW, srcH);

  let top = 0;
  let right = 0;
  let bottom = 0;
  let left = 0;
  let cornerRadius = 0;

  switch (frame.id) {
    case 'clean': {
      const pad = Math.max(2, Math.round(shortEdge * (0.025 + m * 0.145)));
      top = pad;
      right = pad;
      bottom = pad;
      left = pad;
      break;
    }

    case 'film':
    case 'film-8mm':
    case 'medium-6x7': {
      const railPad = Math.max(4, Math.round(shortEdge * (0.062 + m * 0.105)));
      const sidePad = Math.max(2, Math.round(shortEdge * (0.026 + m * 0.055)));
      const verticalRails = frame.rotation90 === 90 || frame.rotation90 === 270;
      if (verticalRails) {
        top = sidePad;
        bottom = sidePad;
        left = railPad;
        right = railPad;
      } else {
        top = railPad;
        bottom = railPad;
        left = sidePad;
        right = sidePad;
      }
      if (frame.id === 'film-8mm') {
        cornerRadius = Math.max(6, Math.round(shortEdge * (0.032 + 0.018 * m)));
      }
      break;
    }

    case 'slide': {
      const pad = Math.max(6, Math.round(shortEdge * (0.055 + m * 0.135)));
      top = pad;
      right = pad;
      bottom = pad;
      left = pad;
      cornerRadius = Math.max(4, Math.round(shortEdge * 0.022));
      break;
    }

    case 'overscan': {
      const pad = Math.max(6, Math.round(shortEdge * (0.045 + m * 0.135)));
      top = pad;
      right = pad;
      bottom = pad;
      left = pad;
      break;
    }

    case 'contact': {
      const pad = Math.max(6, Math.round(shortEdge * (0.045 + m * 0.135)));
      top = pad;
      right = pad;
      bottom = pad;
      left = pad;
      break;
    }

    case 'instant': {
      const sidePad = Math.max(3, Math.round(shortEdge * (0.036 + m * 0.08)));
      const chinPad = Math.max(
        sidePad * 2,
        Math.round(sidePad * 2.55 + shortEdge * (0.048 + m * 0.06)),
      );
      top = sidePad;
      right = sidePad;
      bottom = sidePad;
      left = sidePad;
      switch (frame.rotation90) {
        case 90:
          left = chinPad;
          break;
        case 180:
          top = chinPad;
          break;
        case 270:
          right = chinPad;
          break;
        case 0:
        default:
          bottom = chinPad;
          break;
      }
      break;
    }

    case 'rounded': {
      const pad = Math.max(3, Math.round(shortEdge * (0.03 + m * 0.135)));
      top = pad;
      right = pad;
      bottom = pad;
      left = pad;
      cornerRadius = Math.max(4, Math.round(shortEdge * (0.024 + m * 0.044)));
      break;
    }
  }

  return {
    width: srcW + left + right,
    height: srcH + top + bottom,
    imageRect: {
      x: left,
      y: top,
      width: srcW,
      height: srcH,
    },
    padding: { top, right, bottom, left },
    cornerRadius,
  };
}

function drawFilmRebateDetails(
  ctx: Canvas2DContext,
  layout: FrameLayout,
  rotation90: Rotation90,
): void {
  const { width, height, imageRect, padding } = layout;
  const verticalRails = rotation90 === 90 || rotation90 === 270;
  const railThickness = verticalRails ? padding.left : padding.top;

  // Subtle matte sheen across dark film rebate
  const sheen = ctx.createLinearGradient(0, 0, width, height);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.035)');
  sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, width, height);

  // Subtle frame-gate hairline around the exposed image area
  const hairline = Math.max(1, Math.min(width, height) * 0.0012);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.lineWidth = hairline;
  ctx.strokeRect(
    imageRect.x - hairline * 0.5,
    imageRect.y - hairline * 0.5,
    imageRect.width + hairline,
    imageRect.height + hairline,
  );

  // Skip fine sprockets & edge codes on tiny thumbnails where rail is too narrow
  if (railThickness < 14) {
    return;
  }

  const holeAlong = railThickness * 0.44;
  const holeAcross = railThickness * 0.34;
  const holeRadius = holeAcross * 0.24;
  const pitch = railThickness * 0.96;

  ctx.save();
  if (!verticalRails) {
    // Horizontal rails along top and bottom
    const count = Math.max(3, Math.floor((width - railThickness * 0.5) / pitch));
    const totalSpan = (count - 1) * pitch + holeAlong;
    const startX = (width - totalSpan) * 0.5;
    const topY = (padding.top - holeAcross) * 0.5;
    const bottomY = height - padding.bottom + (padding.bottom - holeAcross) * 0.5;

    for (let i = 0; i < count; i++) {
      const hx = startX + i * pitch;
      // Top sprocket cutout
      traceRoundedRectPath(ctx, hx, topY, holeAlong, holeAcross, holeRadius);
      ctx.fillStyle = '#F2F1EC';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.lineWidth = Math.max(0.75, hairline);
      ctx.stroke();

      // Bottom sprocket cutout
      traceRoundedRectPath(ctx, hx, bottomY, holeAlong, holeAcross, holeRadius);
      ctx.fillStyle = '#F2F1EC';
      ctx.fill();
      ctx.stroke();
    }

    // Minimal original Velum rebate edge-code markings
    const labelSize = Math.max(7, Math.round(railThickness * 0.19));
    ctx.font = `500 ${labelSize}px 'DM Mono', ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = 'rgba(232, 166, 78, 0.72)';
    ctx.textBaseline = 'middle';

    const topTextY = padding.top * 0.86;
    const bottomTextY = height - padding.bottom * 0.84;
    ctx.textAlign = 'left';
    ctx.fillText('VLM 400', imageRect.x + railThickness * 0.15, topTextY);
    ctx.textAlign = 'right';
    ctx.fillText('12A', imageRect.x + imageRect.width - railThickness * 0.15, bottomTextY);
  } else {
    // Vertical rails along left and right
    const count = Math.max(3, Math.floor((height - railThickness * 0.5) / pitch));
    const totalSpan = (count - 1) * pitch + holeAlong;
    const startY = (height - totalSpan) * 0.5;
    const leftX = (padding.left - holeAcross) * 0.5;
    const rightX = width - padding.right + (padding.right - holeAcross) * 0.5;

    for (let i = 0; i < count; i++) {
      const hy = startY + i * pitch;
      traceRoundedRectPath(ctx, leftX, hy, holeAcross, holeAlong, holeRadius);
      ctx.fillStyle = '#F2F1EC';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.lineWidth = Math.max(0.75, hairline);
      ctx.stroke();

      traceRoundedRectPath(ctx, rightX, hy, holeAcross, holeAlong, holeRadius);
      ctx.fillStyle = '#F2F1EC';
      ctx.fill();
      ctx.stroke();
    }

    const labelSize = Math.max(7, Math.round(railThickness * 0.19));
    ctx.font = `500 ${labelSize}px 'DM Mono', ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = 'rgba(232, 166, 78, 0.72)';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    ctx.save();
    ctx.translate(padding.left * 0.85, imageRect.y + railThickness * 0.15);
    ctx.rotate(Math.PI / 2);
    ctx.fillText('VLM 400', 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(width - padding.right * 0.84, imageRect.y + imageRect.height - railThickness * 0.15);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('12A', 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Wrap `sourceCanvas` in an editorial gallery or analog film frame.
 * Scales border dimensions proportionally to `frame.margin` (0..100) and image size.
 * Works seamlessly on main thread (`HTMLCanvasElement`) and Web Workers (`OffscreenCanvas`).
 */
export function applyFrameFinish(
  sourceCanvas: CanvasSurface,
  frame: FrameFinish,
  targetCanvasFactory?: CanvasFactory,
): FramedCanvasResult {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;

  if (!isRecognizedFrameStyle(frame.id) || srcW <= 0 || srcH <= 0) {
    return {
      canvas: sourceCanvas,
      width: srcW,
      height: srcH,
      imageRect: { x: 0, y: 0, width: srcW, height: srcH },
    };
  }

  const layout = computeFrameLayout(srcW, srcH, frame);
  const targetCanvas = targetCanvasFactory
    ? targetCanvasFactory(layout.width, layout.height)
    : createDefaultCanvas(sourceCanvas, layout.width, layout.height);

  const ctx = get2DContext(targetCanvas);
  const { imageRect } = layout;
  const hairline = Math.max(1, Math.min(layout.width, layout.height) * 0.0011);

  switch (frame.id) {
    case 'clean': {
      ctx.fillStyle = '#FAFAF8';
      ctx.fillRect(0, 0, layout.width, layout.height);
      ctx.drawImage(sourceCanvas, imageRect.x, imageRect.y, imageRect.width, imageRect.height);

      ctx.strokeStyle = 'rgba(17, 17, 17, 0.06)';
      ctx.lineWidth = hairline;
      ctx.strokeRect(
        imageRect.x + hairline * 0.5,
        imageRect.y + hairline * 0.5,
        imageRect.width - hairline,
        imageRect.height - hairline,
      );
      break;
    }

    case 'film': {
      ctx.fillStyle = '#141412';
      ctx.fillRect(0, 0, layout.width, layout.height);
      ctx.drawImage(sourceCanvas, imageRect.x, imageRect.y, imageRect.width, imageRect.height);
      drawFilmRebateDetails(ctx, layout, frame.rotation90);
      break;
    }

    case 'instant': {
      ctx.fillStyle = '#F7F6F1';
      ctx.fillRect(0, 0, layout.width, layout.height);

      // Subtle paper grain tone shift toward bottom edge
      const paperTone = ctx.createLinearGradient(0, 0, 0, layout.height);
      paperTone.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
      paperTone.addColorStop(1, 'rgba(17, 17, 17, 0.03)');
      ctx.fillStyle = paperTone;
      ctx.fillRect(0, 0, layout.width, layout.height);

      ctx.drawImage(sourceCanvas, imageRect.x, imageRect.y, imageRect.width, imageRect.height);

      // Recessed inner matte edge
      ctx.strokeStyle = 'rgba(17, 17, 17, 0.08)';
      ctx.lineWidth = hairline;
      ctx.strokeRect(
        imageRect.x - hairline * 0.5,
        imageRect.y - hairline * 0.5,
        imageRect.width + hairline,
        imageRect.height + hairline,
      );
      break;
    }

    case 'rounded': {
      ctx.fillStyle = '#F8F7F3';
      ctx.fillRect(0, 0, layout.width, layout.height);

      ctx.save();
      traceRoundedRectPath(
        ctx,
        imageRect.x,
        imageRect.y,
        imageRect.width,
        imageRect.height,
        layout.cornerRadius,
      );
      ctx.clip();
      ctx.drawImage(sourceCanvas, imageRect.x, imageRect.y, imageRect.width, imageRect.height);
      ctx.restore();

      traceRoundedRectPath(
        ctx,
        imageRect.x + hairline * 0.5,
        imageRect.y + hairline * 0.5,
        imageRect.width - hairline,
        imageRect.height - hairline,
        Math.max(0, layout.cornerRadius - hairline * 0.5),
      );
      ctx.strokeStyle = 'rgba(17, 17, 17, 0.07)';
      ctx.lineWidth = hairline;
      ctx.stroke();
      break;
    }
  }

  return {
    canvas: targetCanvas,
    width: layout.width,
    height: layout.height,
    imageRect: layout.imageRect,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. QUARTZ DATE STAMP
// ─────────────────────────────────────────────────────────────────────────────

interface DateParts {
  year: number;
  month: number;
  day: number;
}

function parseDateParts(raw: string | null | undefined): DateParts | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})[-:./](\d{1,2})[-:./](\d{1,2})/.exec(trimmed);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (
      Number.isInteger(year) &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31
    ) {
      return { year, month, day };
    }
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return {
      year: parsed.getFullYear(),
      month: parsed.getMonth() + 1,
      day: parsed.getDate(),
    };
  }
  return null;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Format the quartz camera date stamp string from `dateStamp` configuration and optional EXIF `capturedAt`.
 * Supports `yy-mm-dd` (`'26 12 15`), `yyyy.mm.dd` (`2026.12.15`), and `dd.mm.yy` (`15.12.26`).
 */
export function formatDateStampText(
  dateStamp: DateStampFinish,
  capturedAt?: string | null,
  fallbackNow: Date = new Date(),
): string {
  let parts: DateParts | null = null;

  if (dateStamp.source === 'custom') {
    parts = parseDateParts(dateStamp.customDate);
  } else if (dateStamp.source === 'exif') {
    parts = parseDateParts(capturedAt);
  }

  if (parts === null) {
    parts = {
      year: fallbackNow.getFullYear(),
      month: fallbackNow.getMonth() + 1,
      day: fallbackNow.getDate(),
    };
  }

  const yyyy = String(parts.year).padStart(4, '0');
  const yy = pad2(parts.year % 100);
  const mm = pad2(parts.month);
  const dd = pad2(parts.day);

  switch (dateStamp.format) {
    case 'yyyy.mm.dd':
      return `${yyyy}.${mm}.${dd}`;
    case 'dd.mm.yy':
      return `${dd}.${mm}.${yy}`;
    case 'yy-mm-dd':
    default:
      return `'${yy} ${mm} ${dd}`;
  }
}

function drawTrackedTextRightAligned(
  ctx: Canvas2DContext,
  text: string,
  rightX: number,
  baselineY: number,
  trackingPx: number,
): void {
  const chars = Array.from(text);
  let cursorX = rightX;

  ctx.textAlign = 'right';
  for (let i = chars.length - 1; i >= 0; i--) {
    const ch = chars[i];
    ctx.fillText(ch, cursorX, baselineY);
    const advance = ctx.measureText(ch).width;
    cursorX -= advance + trackingPx;
  }
}

/**
 * Render an amber-orange quartz camera date stamp in the lower-right corner
 * with optional optical glow scaled consistently against `REFERENCE_LONG_EDGE_PX`.
 */
export function drawDateStamp(
  ctx: Canvas2DContext,
  width: number,
  height: number,
  dateStamp: DateStampFinish,
  capturedAt?: string | null,
): void {
  if (!dateStamp.enabled || width <= 0 || height <= 0) {
    return;
  }

  const text = formatDateStampText(dateStamp, capturedAt);
  const longEdge = Math.max(width, height);
  const scale = longEdge / REFERENCE_LONG_EDGE_PX;
  const fontSize = Math.max(10, Math.round(36 * scale));
  const trackingPx = fontSize * 0.08;

  const anchorX = width - Math.max(10, width * 0.048);
  const anchorY = height - Math.max(10, height * 0.046);

  ctx.save();
  ctx.font = `500 ${fontSize}px 'DM Mono', ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textBaseline = 'bottom';
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;

  if (dateStamp.glow) {
    // Pass 1: broad warm amber-red optical halation
    ctx.shadowColor = 'rgba(255, 84, 18, 0.72)';
    ctx.shadowBlur = 14 * scale;
    ctx.fillStyle = 'rgba(255, 114, 34, 0.85)';
    drawTrackedTextRightAligned(ctx, text, anchorX, anchorY, trackingPx);

    // Pass 2: tight quartz-LED core glow
    ctx.shadowColor = 'rgba(255, 152, 52, 0.86)';
    ctx.shadowBlur = 4.5 * scale;
    ctx.fillStyle = '#FF7E26';
    drawTrackedTextRightAligned(ctx, text, anchorX, anchorY, trackingPx);

    // Pass 3: crisp luminous inner filament
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 212, 144, 0.74)';
    drawTrackedTextRightAligned(ctx, text, anchorX, anchorY, trackingPx);
  } else {
    // Crisp unblurred amber-orange numerals with minimal contrast shadow
    ctx.shadowColor = 'rgba(18, 8, 0, 0.28)';
    ctx.shadowBlur = 2 * scale;
    ctx.fillStyle = '#FF7A24';
    drawTrackedTextRightAligned(ctx, text, anchorX, anchorY, trackingPx);
  }

  ctx.restore();
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. MINIMAL EDITORIAL TEXT OVERLAY
// ─────────────────────────────────────────────────────────────────────────────

function resolveTextFont(font: TextFontId, fontSizePx: number): string {
  switch (font) {
    case 'editorial-serif':
      return `400 ${fontSizePx}px 'Instrument Serif', Georgia, 'Times New Roman', serif`;
    case 'typewriter-mono':
      return `400 ${fontSizePx}px 'DM Mono', ui-monospace, SFMono-Regular, Menlo, monospace`;
    case 'condensed':
      return `600 ${fontSizePx}px 'Arial Narrow', 'Roboto Condensed', 'Helvetica Neue', 'Inter', sans-serif`;
    case 'neutral-sans':
    default:
      return `500 ${fontSizePx}px 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
  }
}

function resolveTextColors(color: TextColorId): { fill: string; shadow: string } {
  switch (color) {
    case 'charcoal':
      return {
        fill: '#111111',
        shadow: 'rgba(250, 250, 248, 0.16)',
      };
    case 'amber':
      return {
        fill: '#E8922A',
        shadow: 'rgba(17, 17, 17, 0.24)',
      };
    case 'white':
    default:
      return {
        fill: '#FAFAF8',
        shadow: 'rgba(17, 17, 17, 0.28)',
      };
  }
}

/**
 * Render minimal editorial free text in one of Velum's 4 curated typefaces,
 * scaled proportionally to the image short edge and positioned in normalized `[0, 1]` coordinates.
 */
export function drawTextOverlay(
  ctx: Canvas2DContext,
  width: number,
  height: number,
  textOverlay: TextOverlayFinish | null | undefined,
): void {
  if (!textOverlay || textOverlay.content.trim().length === 0 || width <= 0 || height <= 0) {
    return;
  }

  const lines = textOverlay.content.split(/\r?\n/);
  const shortEdge = Math.min(width, height);
  const longEdge = Math.max(width, height);
  const scale = longEdge / REFERENCE_LONG_EDGE_PX;

  const normalizedSize = clamp(textOverlay.size, 0.02, 0.15);
  const fontSize = Math.max(8, Math.round(shortEdge * normalizedSize));
  const lineHeight = fontSize * 1.24;

  const anchorX = clamp01(textOverlay.x) * width;
  const anchorY = clamp01(textOverlay.y) * height;
  const totalHeight = lineHeight * lines.length;
  const firstLineY = anchorY - totalHeight * 0.5 + lineHeight * 0.5;

  const { fill, shadow } = resolveTextColors(textOverlay.color);
  const isCondensed = textOverlay.font === 'condensed';

  ctx.save();
  ctx.font = resolveTextFont(textOverlay.font, fontSize);
  ctx.fillStyle = fill;
  ctx.textAlign = textOverlay.align;
  ctx.textBaseline = 'middle';
  ctx.shadowColor = shadow;
  ctx.shadowBlur = 3 * scale;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 1 * scale;

  for (let i = 0; i < lines.length; i++) {
    const lineY = firstLineY + i * lineHeight;
    if (isCondensed) {
      ctx.save();
      ctx.translate(anchorX, lineY);
      ctx.scale(0.86, 1);
      ctx.fillText(lines[i], 0, 0);
      ctx.restore();
    } else {
      ctx.fillText(lines[i], anchorX, lineY);
    }
  }

  ctx.restore();
}
