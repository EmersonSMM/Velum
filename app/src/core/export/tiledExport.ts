import { processPixels } from '../pipeline/canvas2dRenderer';
import { DEFAULT_EDIT, type VelumEditDocument as EditDoc } from '../types/edit';
import {
  computeGeometryLayout,
  createDefaultCanvas,
  encodeCanvasToBlob,
  getContext2D,
  renderGeometryTile,
  type CanvasFactory,
  type GeometryLayout,
  type SurfaceCanvas,
} from '../pipeline/geometry';
import { applyStage5And6, hasStage5Or6 } from '../pipeline/stageFinish';
import {
  REFERENCE_LONG_EDGE_PX,
  type ImagePipelineRenderer,
  type RenderBlobOutput,
  type RenderInput,
} from '../pipeline/types';
import { PipelineRenderError } from '../pipeline/webgl2Renderer';
import type { ExportOptions, VelumEditDocument } from '../types/edit';

export const TILED_EXPORT_PIXEL_THRESHOLD = 16_000_000;
export const TILED_EXPORT_MAX_EDGE = 4096;
export const DEFAULT_EXPORT_TILE_SIZE = 1536;
export const SAFARI_SAFE_FALLBACK_PIXELS = 16_000_000;

export interface ExportTileRect {
  x: number;
  y: number;
  width: number;
  height: number;
  paddedX: number;
  paddedY: number;
  paddedWidth: number;
  paddedHeight: number;
  cropOffsetX: number;
  cropOffsetY: number;
}

export interface TiledExportControl {
  isCancelled?: () => boolean;
  createCanvas?: CanvasFactory;
  tileSize?: number;
  /**
   * WebGL2 renderer used to process each tile on the GPU. When omitted, or if a GPU tile fails,
   * tiles are processed on the CPU instead.
   */
  gpuRenderer?: ImagePipelineRenderer | null;
}

/**
 * Edit applied to each tile on the GPU: geometry is already baked into the tile pixels, and
 * Stage 5-6 overlays (light leak, texture, frame, date, text) are composed once on the full output.
 */
function buildGpuTileEdit(edit: EditDoc): EditDoc {
  return {
    ...edit,
    geometry: DEFAULT_EDIT.geometry,
    effects: {
      ...edit.effects,
      lightLeak: { ...edit.effects.lightLeak, id: null, intensity: 0 },
      texture: { ...edit.effects.texture, id: null, intensity: 0 },
    },
    finish: DEFAULT_EDIT.finish,
  };
}

export function shouldUseTiledExport(
  width: number,
  height: number,
  maxTextureSize = 4096,
): boolean {
  const safeMaxEdge = Math.min(TILED_EXPORT_MAX_EDGE, Math.max(1, maxTextureSize));
  return width * height > TILED_EXPORT_PIXEL_THRESHOLD || width > safeMaxEdge || height > safeMaxEdge;
}

/**
 * Compute padded spatial halo (in pixels) needed so blur, aberration, sharpen,
 * and 2-pass halation match full-frame rendering seamlessly across tile borders.
 */
export function computeTilePadding(
  edit: VelumEditDocument,
  fullWidth: number,
  fullHeight: number,
): number {
  const scaleFactor = Math.max(1, Math.max(fullWidth, fullHeight)) / REFERENCE_LONG_EDGE_PX;
  const fx = edit.effects;
  const adj = edit.adjust;

  let pad = 0;
  if (fx.blur > 0.001) {
    pad = Math.max(pad, Math.ceil((fx.blur / 100) * 15 * scaleFactor) + 2);
  }
  if (fx.aberration > 0.001) {
    const abMax = Math.ceil((fx.aberration / 100) * 18 * scaleFactor * 0.72) + 2;
    pad = Math.max(
      pad,
      fx.blur > 0.001 ? Math.ceil((fx.blur / 100) * 15 * scaleFactor) + abMax : abMax,
    );
  }
  if (adj.sharpen > 0.001) {
    pad = Math.max(pad, Math.ceil(1.25 * scaleFactor) + 2);
  }
  if (fx.halation.amount > 0.001 || (fx.mist ?? 0) > 0.001) {
    const radius01 =
      fx.halation.amount > 0.001 ? Math.max(0, Math.min(1, fx.halation.radius)) : 0.55;
    const haloRadiusPx = Math.max(1, Math.round((6 + radius01 * 36) * scaleFactor));
    const twoPassRadius = haloRadiusPx + Math.max(1, Math.round(haloRadiusPx * 0.6)) + 2;
    pad = Math.max(pad, twoPassRadius);
  }

  return Math.max(0, Math.min(256, pad));
}

export function buildTileGrid(
  fullWidth: number,
  fullHeight: number,
  tileSize = DEFAULT_EXPORT_TILE_SIZE,
  padPx = 0,
): ExportTileRect[] {
  const safeW = Math.max(1, Math.round(fullWidth));
  const safeH = Math.max(1, Math.round(fullHeight));
  const step = Math.max(32, Math.round(tileSize));
  const pad = Math.max(0, Math.round(padPx));

  const tiles: ExportTileRect[] = [];
  for (let y = 0; y < safeH; y += step) {
    const h = Math.min(step, safeH - y);
    const paddedY = Math.max(0, y - pad);
    const paddedBottom = Math.min(safeH, y + h + pad);
    const paddedH = paddedBottom - paddedY;
    const cropOffsetY = y - paddedY;

    for (let x = 0; x < safeW; x += step) {
      const w = Math.min(step, safeW - x);
      const paddedX = Math.max(0, x - pad);
      const paddedRight = Math.min(safeW, x + w + pad);
      const paddedW = paddedRight - paddedX;
      const cropOffsetX = x - paddedX;

      tiles.push({
        x,
        y,
        width: w,
        height: h,
        paddedX,
        paddedY,
        paddedWidth: paddedW,
        paddedHeight: paddedH,
        cropOffsetX,
        cropOffsetY,
      });
    }
  }
  return tiles;
}

function yieldTick(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function tryAllocateOutputSurface(
  createCanvas: CanvasFactory,
  layout: GeometryLayout,
  input: RenderInput,
): { canvas: SurfaceCanvas; layout: GeometryLayout } {
  try {
    const canvas = createCanvas(layout.width, layout.height);
    const ctx = getContext2D(canvas);
    ctx.clearRect(0, 0, layout.width, layout.height);
    return { canvas, layout };
  } catch {
    // Safari canvas backing-store area limit fallback (~16 MP) preserving aspect ratio.
    const area = Math.max(1, layout.width * layout.height);
    const shrink = Math.sqrt(SAFARI_SAFE_FALLBACK_PIXELS / area);
    const cappedLongEdge = Math.max(1024, Math.floor(Math.max(layout.width, layout.height) * shrink));
    const safeMax =
      input.maxDimension !== undefined ? Math.min(input.maxDimension, cappedLongEdge) : cappedLongEdge;
    const safeLayout = computeGeometryLayout(
      input.sourceWidth,
      input.sourceHeight,
      input.edit.geometry,
      safeMax,
    );
    const safeCanvas = createCanvas(safeLayout.width, safeLayout.height);
    getContext2D(safeCanvas).clearRect(0, 0, safeLayout.width, safeLayout.height);
    return { canvas: safeCanvas, layout: safeLayout };
  }
}

/**
 * Tile-based high-resolution export engine for 20 MP–48 MP+ images on iOS/mobile.
 * Reuses one compact tile buffer with overlap padding, keeps progress responsive,
 * supports mid-export cancellation, and automatically falls back if Safari caps
 * total backing-store canvas area.
 */
export async function executeTiledExport(
  input: RenderInput,
  options: ExportOptions,
  control: TiledExportControl = {},
): Promise<RenderBlobOutput> {
  if (!control.gpuRenderer) {
    return runTiledExport(input, options, control);
  }
  try {
    return await runTiledExport(input, options, control);
  } catch (error) {
    if (error instanceof PipelineRenderError && error.code === 'CANCELLED') {
      throw error;
    }
    // Anything unexpected on the GPU path: redo the whole export on the CPU, as before.
    return runTiledExport(input, options, { ...control, gpuRenderer: null });
  }
}

async function runTiledExport(
  input: RenderInput,
  options: ExportOptions,
  control: TiledExportControl,
): Promise<RenderBlobOutput> {
  const start = performance.now();
  const createCanvas = control.createCanvas ?? createDefaultCanvas;
  const tileSize = control.tileSize ?? DEFAULT_EXPORT_TILE_SIZE;

  const checkCancelled = () => {
    if (control.isCancelled?.()) {
      throw new PipelineRenderError('CANCELLED', 'Export cancelled by user.');
    }
  };

  checkCancelled();
  input.onProgress?.({ stage: 'geometry', progress: 0.08 });

  const requestedLayout = computeGeometryLayout(
    input.sourceWidth,
    input.sourceHeight,
    input.edit.geometry,
    input.maxDimension,
  );
  const { canvas: outputCanvas, layout } = tryAllocateOutputSurface(
    createCanvas,
    requestedLayout,
    input,
  );
  const tileCanvas = createCanvas(
    Math.min(tileSize + 256, layout.width),
    Math.min(tileSize + 256, layout.height),
  );
  let framedCanvasToClean: SurfaceCanvas | null = null;

  try {
    const padPx = input.bypassEdits ? 0 : computeTilePadding(input.edit, layout.width, layout.height);
    const tiles = buildTileGrid(layout.width, layout.height, tileSize, padPx);
    const outCtx = getContext2D(outputCanvas);
    let gpu: ImagePipelineRenderer | null = !input.bypassEdits ? (control.gpuRenderer ?? null) : null;
    const gpuTileEdit = gpu ? buildGpuTileEdit(input.edit) : null;

    for (let i = 0; i < tiles.length; i++) {
      checkCancelled();
      const tile = tiles[i];

      renderGeometryTile(
        input.source,
        layout,
        input.edit.geometry,
        tile.paddedX,
        tile.paddedY,
        tile.paddedWidth,
        tile.paddedHeight,
        tileCanvas,
      );

      let processedOnGpu = false;
      if (!input.bypassEdits && gpu) {
        try {
          const rendered = await gpu.render({
            source: tileCanvas as RenderInput['source'],
            sourceWidth: tile.paddedWidth,
            sourceHeight: tile.paddedHeight,
            edit: gpuTileEdit!,
            mode: 'export',
            lut: input.lut,
            grainSeed: input.grainSeed,
            tileContext: {
              fullWidth: layout.width,
              fullHeight: layout.height,
              offsetX: tile.paddedX,
              offsetY: tile.paddedY,
            },
          });
          if (rendered.bitmap) {
            const tileCtx2 = getContext2D(tileCanvas);
            tileCtx2.clearRect(0, 0, tile.paddedWidth, tile.paddedHeight);
            tileCtx2.drawImage(rendered.bitmap, 0, 0);
            rendered.bitmap.close();
            processedOnGpu = true;
          } else {
            gpu = null;
          }
        } catch (error) {
          if (error instanceof PipelineRenderError && error.code === 'CANCELLED') {
            throw error;
          }
          // GPU unavailable or out of memory: finish the remaining tiles on the CPU.
          gpu = null;
        }
      }

      if (!input.bypassEdits && !processedOnGpu) {
        const tileCtx = getContext2D(tileCanvas, { willReadFrequently: true });
        const imgData = tileCtx.getImageData(0, 0, tile.paddedWidth, tile.paddedHeight);
        const processed = processPixels(
          imgData.data,
          tile.paddedWidth,
          tile.paddedHeight,
          input.edit,
          {
            lut: input.lut,
            grainSeed: input.grainSeed,
            bypassEdits: input.bypassEdits,
            tileContext: {
              fullWidth: layout.width,
              fullHeight: layout.height,
              offsetX: tile.paddedX,
              offsetY: tile.paddedY,
            },
          },
        );
        imgData.data.set(processed);
        tileCtx.putImageData(imgData, 0, 0);
      }

      outCtx.drawImage(
        tileCanvas as CanvasImageSource,
        tile.cropOffsetX,
        tile.cropOffsetY,
        tile.width,
        tile.height,
        tile.x,
        tile.y,
        tile.width,
        tile.height,
      );

      input.onProgress?.({
        stage: 'effects',
        progress: 0.12 + 0.72 * ((i + 1) / tiles.length),
      });

      await yieldTick();
    }

    // Reclaim scratch tile buffer before Stage 5–6 overlays/frames or final encode.
    tileCanvas.width = 1;
    tileCanvas.height = 1;

    checkCancelled();

    let finalCanvas = outputCanvas;
    let finalWidth = layout.width;
    let finalHeight = layout.height;

    if (!input.bypassEdits && hasStage5Or6(input.edit.effects, input.edit.finish)) {
      input.onProgress?.({ stage: 'finish', progress: 0.88 });
      const finished = applyStage5And6(
        outputCanvas,
        layout.width,
        layout.height,
        input.edit.effects,
        input.edit.finish,
        {
          capturedAt: input.capturedAt,
          grainSeed: input.grainSeed,
          createCanvas,
        },
      );
      finalCanvas = finished.canvas;
      finalWidth = finished.width;
      finalHeight = finished.height;
      if (finalCanvas !== outputCanvas) {
        framedCanvasToClean = finalCanvas;
      }
    }

    checkCancelled();
    input.onProgress?.({ stage: 'encode', progress: 0.94 });

    let blob: Blob;
    try {
      blob = await encodeCanvasToBlob(finalCanvas, options);
    } catch (error) {
      throw new PipelineRenderError(
        'ENCODE_FAILED',
        error instanceof Error ? error.message : 'Failed to encode exported image.',
      );
    }

    input.onProgress?.({ stage: 'encode', progress: 1 });
    return {
      blob,
      width: finalWidth,
      height: finalHeight,
      backend: 'canvas2d',
      durationMs: performance.now() - start,
    };
  } finally {
    tileCanvas.width = 1;
    tileCanvas.height = 1;
    outputCanvas.width = 1;
    outputCanvas.height = 1;
    if (framedCanvasToClean) {
      framedCanvasToClean.width = 1;
      framedCanvasToClean.height = 1;
    }
  }
}
