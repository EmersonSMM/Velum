import type { CropRect, ExportOptions, GeometryEdit, Rotation90 } from '../types/edit';
import type { RenderSource } from './types';

export type SurfaceCanvas = HTMLCanvasElement | OffscreenCanvas;
export type SurfaceContext2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type CanvasFactory = (width: number, height: number) => SurfaceCanvas;

export interface CropPixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GeometryLayout {
  sourceWidth: number;
  sourceHeight: number;
  /** Dimensions after discrete 90-degree rotation, before crop and output scaling. */
  rotatedWidth: number;
  rotatedHeight: number;
  /** Clamped straighten angle in radians (-45..+45 degrees). */
  straightenRadians: number;
  /** Auto-inscribed uniform scale factor preventing empty corner triangles during straighten. */
  straightenScale: number;
  /** Sanitized normalized crop rectangle within [0, 1]. */
  cropRect: CropRect;
  /** Crop rectangle in rotated-image pixel coordinates. */
  cropPixels: CropPixelRect;
  /** Scale factor mapping cropped pixels to final output dimensions (<= 1). */
  scaleToOutput: number;
  /** Final output canvas width in integer pixels (>= 1). */
  width: number;
  /** Final output canvas height in integer pixels (>= 1). */
  height: number;
}

export interface GeometryStageResult {
  canvas: SurfaceCanvas;
  layout: GeometryLayout;
}

const MIN_CROP_SPAN = 1e-4;
const MAX_STRAIGHTEN_DEG = 45;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/** Normalize an arbitrary degree value to a valid right-angle `Rotation90`. */
export function normalizeRotation90(rotation: number): Rotation90 {
  const normalized = (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
  if (normalized === 90 || normalized === 180 || normalized === 270) {
    return normalized;
  }
  return 0;
}

/** Sanitize a normalized crop rectangle so x, y, w, h stay inside [0, 1] with non-zero area. */
export function sanitizeCropRect(crop: CropRect): CropRect {
  const x = clamp(crop.x, 0, 1 - MIN_CROP_SPAN);
  const y = clamp(crop.y, 0, 1 - MIN_CROP_SPAN);
  const w = clamp(crop.w, MIN_CROP_SPAN, 1 - x);
  const h = clamp(crop.h, MIN_CROP_SPAN, 1 - y);
  return { x, y, w, h };
}

/**
 * Compute the exact auto-inscribed scale factor required so rotating a `(width, height)`
 * rectangle by `radians` around its center covers the entire axis-aligned rectangle
 * with zero empty corner triangles.
 */
export function computeInscribedStraightenScale(
  width: number,
  height: number,
  radians: number,
): number {
  if (radians === 0 || width <= 0 || height <= 0) {
    return 1;
  }
  const absCos = Math.abs(Math.cos(radians));
  const absSin = Math.abs(Math.sin(radians));
  const aspectMax = Math.max(width / height, height / width);
  return absCos + aspectMax * absSin;
}

/**
 * Compute rotated dimensions, straighten auto-inscribed scale, crop pixel bounds,
 * and final output resolution for Stage 1 geometry.
 */
export function computeGeometryLayout(
  sourceWidth: number,
  sourceHeight: number,
  geometry: GeometryEdit,
  maxDimension?: number,
): GeometryLayout {
  const safeSrcW = Math.max(1, Math.round(sourceWidth));
  const safeSrcH = Math.max(1, Math.round(sourceHeight));

  const rotation90 = normalizeRotation90(geometry.rotation90);
  const swapsAxes = rotation90 === 90 || rotation90 === 270;
  const rotatedWidth = swapsAxes ? safeSrcH : safeSrcW;
  const rotatedHeight = swapsAxes ? safeSrcW : safeSrcH;

  const straightenDeg = clamp(geometry.straighten, -MAX_STRAIGHTEN_DEG, MAX_STRAIGHTEN_DEG);
  const straightenRadians = (straightenDeg * Math.PI) / 180;
  const straightenScale = computeInscribedStraightenScale(
    rotatedWidth,
    rotatedHeight,
    straightenRadians,
  );

  const cropRect = sanitizeCropRect(geometry.crop);
  const cropX = cropRect.x * rotatedWidth;
  const cropY = cropRect.y * rotatedHeight;
  const cropW = Math.max(1, cropRect.w * rotatedWidth);
  const cropH = Math.max(1, cropRect.h * rotatedHeight);

  let scaleToOutput = 1;
  if (maxDimension !== undefined && Number.isFinite(maxDimension) && maxDimension > 0) {
    const longEdge = Math.max(cropW, cropH);
    if (longEdge > maxDimension) {
      scaleToOutput = maxDimension / longEdge;
    }
  }

  const width = Math.max(1, Math.round(cropW * scaleToOutput));
  const height = Math.max(1, Math.round(cropH * scaleToOutput));

  return {
    sourceWidth: safeSrcW,
    sourceHeight: safeSrcH,
    rotatedWidth,
    rotatedHeight,
    straightenRadians,
    straightenScale,
    cropRect,
    cropPixels: {
      x: cropX,
      y: cropY,
      width: cropW,
      height: cropH,
    },
    scaleToOutput,
    width,
    height,
  };
}

/** Returns true when geometry contains no crop, rotation, straighten, or flip. */
export function isIdentityGeometry(geometry: GeometryEdit): boolean {
  const rot = normalizeRotation90(geometry.rotation90);
  const epsilon = 1e-6;
  return (
    rot === 0 &&
    Math.abs(geometry.straighten) < epsilon &&
    !geometry.flipH &&
    !geometry.flipV &&
    Math.abs(geometry.crop.x) < epsilon &&
    Math.abs(geometry.crop.y) < epsilon &&
    Math.abs(geometry.crop.w - 1) < epsilon &&
    Math.abs(geometry.crop.h - 1) < epsilon
  );
}

/** Create a 2D-capable canvas surface compatible with both main thread and Web Workers. */
export function createDefaultCanvas(width: number, height: number): SurfaceCanvas {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));

  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = safeW;
    canvas.height = safeH;
    return canvas;
  }

  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(safeW, safeH);
  }

  throw new Error('No canvas implementation available in this runtime.');
}

/** Retrieve a 2D rendering context from either an `HTMLCanvasElement` or an `OffscreenCanvas`. */
export function getContext2D(
  canvas: SurfaceCanvas,
  options?: { willReadFrequently?: boolean },
): SurfaceContext2D {
  const ctx = canvas.getContext('2d', options) as SurfaceContext2D | null;
  if (!ctx) {
    throw new Error('Failed to acquire 2D rendering context.');
  }
  return ctx;
}

/** Encode an `HTMLCanvasElement` or `OffscreenCanvas` to a JPEG or PNG Blob. */
export async function encodeCanvasToBlob(
  canvas: SurfaceCanvas,
  options: ExportOptions,
): Promise<Blob> {
  const quality =
    options.format === 'image/jpeg' ? clamp(options.quality, 0.8, 1.0) : undefined;

  if ('convertToBlob' in canvas && typeof canvas.convertToBlob === 'function') {
    return canvas.convertToBlob({
      type: options.format,
      quality,
    });
  }

  const htmlCanvas = canvas as HTMLCanvasElement;
  return new Promise<Blob>((resolve, reject) => {
    htmlCanvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(`Failed to encode canvas as ${options.format}.`));
          return;
        }
        resolve(blob);
      },
      options.format,
      quality,
    );
  });
}

function applyGeometryAndDraw(
  ctx: SurfaceContext2D,
  source: RenderSource,
  layout: GeometryLayout,
  geometry: GeometryEdit,
  offsetX = 0,
  offsetY = 0,
): void {
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) {
    ctx.imageSmoothingQuality = 'high';
  }

  if (offsetX !== 0 || offsetY !== 0) {
    ctx.translate(-offsetX, -offsetY);
  }

  const scaleX = layout.width / layout.cropPixels.width;
  const scaleY = layout.height / layout.cropPixels.height;

  // Map rotated-image coordinates into cropped output canvas coordinates.
  ctx.scale(scaleX, scaleY);
  ctx.translate(-layout.cropPixels.x, -layout.cropPixels.y);

  // Pivot around the center of the rotated frame.
  ctx.translate(layout.rotatedWidth / 2, layout.rotatedHeight / 2);

  // Flip in visual space so flips mirror the straightened composition naturally.
  if (geometry.flipH || geometry.flipV) {
    ctx.scale(geometry.flipH ? -1 : 1, geometry.flipV ? -1 : 1);
  }

  // Fine straighten with auto-inscribed zoom so corners never show empty triangles.
  if (layout.straightenRadians !== 0) {
    ctx.rotate(layout.straightenRadians);
    ctx.scale(layout.straightenScale, layout.straightenScale);
  }

  // Discrete clockwise 90-degree increments.
  const rotation90 = normalizeRotation90(geometry.rotation90);
  if (rotation90 !== 0) {
    ctx.rotate((rotation90 * Math.PI) / 180);
  }

  ctx.drawImage(
    source as CanvasImageSource,
    -layout.sourceWidth / 2,
    -layout.sourceHeight / 2,
    layout.sourceWidth,
    layout.sourceHeight,
  );
  ctx.restore();
}

/**
 * Execute Stage 1 (Geometry): crop, 90-degree rotation, horizon straighten with
 * auto-inscribed scale, horizontal/vertical flips, and optional long-edge capping
 * in a single high-quality Canvas2D resampling pass.
 */
export function renderGeometryStage(
  source: RenderSource,
  sourceWidth: number,
  sourceHeight: number,
  geometry: GeometryEdit,
  maxDimension?: number,
  createCanvas: CanvasFactory = createDefaultCanvas,
): GeometryStageResult {
  const layout = computeGeometryLayout(sourceWidth, sourceHeight, geometry, maxDimension);
  const canvas = createCanvas(layout.width, layout.height);
  const ctx = getContext2D(canvas, { willReadFrequently: true });
  applyGeometryAndDraw(ctx, source, layout, geometry, 0, 0);
  return { canvas, layout };
}

/**
 * Render a single padded Stage 1 output tile into a reused `targetCanvas` so
 * 48 MP+ exports never allocate a full-resolution intermediate geometry buffer.
 */
export function renderGeometryTile(
  source: RenderSource,
  layout: GeometryLayout,
  geometry: GeometryEdit,
  tileX: number,
  tileY: number,
  tileWidth: number,
  tileHeight: number,
  targetCanvas: SurfaceCanvas,
): void {
  const safeW = Math.max(1, Math.round(tileWidth));
  const safeH = Math.max(1, Math.round(tileHeight));
  if (targetCanvas.width !== safeW || targetCanvas.height !== safeH) {
    targetCanvas.width = safeW;
    targetCanvas.height = safeH;
  }
  const ctx = getContext2D(targetCanvas, { willReadFrequently: true });
  ctx.clearRect(0, 0, safeW, safeH);
  applyGeometryAndDraw(ctx, source, layout, geometry, tileX, tileY);
}
