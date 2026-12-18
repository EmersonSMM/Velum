import { preloadEditTextures } from '../overlays/textureLoader';
import { createPipelineRenderer } from '../pipeline/createRenderer';
import { computeGeometryLayout } from '../pipeline/geometry';
import type {
  ImagePipelineRenderer,
  LutPayload,
  RenderBackend,
  RenderBlobOutput,
  RenderInput,
  RenderSource,
  RenderStage,
  RenderWorkerRequest,
  RenderWorkerResponse,
  WorkerLutMessage,
} from '../pipeline/types';
import { PipelineRenderError } from '../pipeline/webgl2Renderer';
import type { ExportFormat, ExportOptions, VelumPhotoRecord } from '../types/edit';
import { executeTiledExport, shouldUseTiledExport } from './tiledExport';
import type { ExportedFile } from './shareFiles';
import { StreamingZipBuilder } from './zipBuilder';

export interface ExportProgressEvent {
  photoId: string;
  photoIndex: number;
  totalPhotos: number;
  stage: RenderStage;
  /** Completion ratio for the current photo in [0, 1]. */
  photoProgress: number;
  /** Aggregate completion ratio across the entire batch in [0, 1]. */
  overallProgress: number;
}

export interface SingleExportResult {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
  backend: RenderBackend;
  durationMs: number;
}

export interface BatchExportResult {
  blob: Blob;
  filename: string;
  count: number;
  isZip: boolean;
  durationMs: number;
  /** Individual exported images, in order (always present; the zip is built from the same files). */
  files?: ExportedFile[];
}

export type LutResolver = (
  filterId: string | null,
) => Promise<LutPayload | null> | LutPayload | null;

let requestSequence = 0;

function nextRequestId(): string {
  requestSequence += 1;
  return `velum-export-${Date.now()}-${requestSequence}`;
}

/** Returns true if the current browser supports OffscreenCanvas-backed Web Worker export. */
export function canUseExportWorker(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap === 'function'
  );
}

/** Build a clean download filename preserving photo stem and matching the chosen format. */
export function buildExportFilename(
  photoName: string,
  format: ExportFormat,
  customBase?: string,
): string {
  const ext = format === 'image/png' ? 'png' : 'jpg';
  const rawStem = (customBase ?? photoName).trim().replace(/\.[^/.]+$/, '');
  const sanitized = rawStem
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  const base = sanitized.length > 0 ? sanitized : 'velum-photo';
  return `${base}.${ext}`;
}

/** Build the batch archive filename (`velum-export-YYYYMMDD.zip`). */
export function buildBatchZipFilename(date: Date = new Date()): string {
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `velum-export-${yyyy}${mm}${dd}.zip`;
}

/** Trigger an immediate browser file download for a Blob. */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

function serializeLutForWorker(
  lut?: LutPayload | null,
): { message: WorkerLutMessage | null; transfer: Transferable[] } {
  if (!lut) {
    return { message: null, transfer: [] };
  }
  const clonedData = lut.data.slice();
  return {
    message: {
      id: lut.id,
      size: lut.size,
      domainMin: [lut.domainMin[0], lut.domainMin[1], lut.domainMin[2]],
      domainMax: [lut.domainMax[0], lut.domainMax[1], lut.domainMax[2]],
      data: clonedData.buffer,
    },
    transfer: [clonedData.buffer],
  };
}

async function decodeBlobOnMainThread(blob: Blob): Promise<{
  source: RenderSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => bitmap.close(),
    };
  }

  const url = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to decode source image.'));
      img.src = url;
    });

    return {
      source: image,
      width: image.naturalWidth || image.width,
      height: image.naturalHeight || image.height,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function createExportWorker(): Worker {
  return new Worker(new URL('./renderWorker.ts', import.meta.url), {
    type: 'module',
  });
}

function runWorkerExport(
  worker: Worker,
  photo: VelumPhotoRecord,
  options: ExportOptions,
  lut: LutPayload | null | undefined,
  photoIndex: number,
  totalPhotos: number,
  onProgress?: (event: ExportProgressEvent) => void,
  signal?: AbortSignal,
): Promise<SingleExportResult> {
  return new Promise<SingleExportResult>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Export cancelled.', 'AbortError'));
      return;
    }

    const requestId = nextRequestId();
    const filename = buildExportFilename(
      photo.name,
      options.format,
      totalPhotos === 1 ? options.filenameBase : undefined,
    );

    let abortFallbackTimer: number | null = null;

    const cleanupListeners = (): void => {
      if (abortFallbackTimer !== null) {
        clearTimeout(abortFallbackTimer);
        abortFallbackTimer = null;
      }
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      signal?.removeEventListener('abort', handleAbort);
    };

    const handleAbort = (): void => {
      const cancelMsg: RenderWorkerRequest = {
        id: nextRequestId(),
        type: 'cancel',
        targetRequestId: requestId,
      };
      worker.postMessage(cancelMsg);
      if (abortFallbackTimer === null) {
        abortFallbackTimer = setTimeout(() => {
          cleanupListeners();
          reject(new DOMException('Export cancelled.', 'AbortError'));
        }, 300) as unknown as number;
      }
    };

    const handleMessage = (event: MessageEvent<RenderWorkerResponse>): void => {
      const msg = event.data;
      if (msg.id !== requestId) return;

      switch (msg.type) {
        case 'progress': {
          onProgress?.({
            photoId: photo.id,
            photoIndex,
            totalPhotos,
            stage: msg.stage,
            photoProgress: msg.progress,
            overallProgress: (photoIndex + msg.progress) / totalPhotos,
          });
          break;
        }
        case 'export-complete': {
          cleanupListeners();
          resolve({
            blob: msg.blob,
            filename,
            width: msg.width,
            height: msg.height,
            backend: msg.backend,
            durationMs: msg.durationMs,
          });
          break;
        }
        case 'cancelled': {
          cleanupListeners();
          reject(new DOMException('Export cancelled.', 'AbortError'));
          break;
        }
        case 'error': {
          cleanupListeners();
          reject(new Error(`[${msg.code}] ${msg.message}`));
          break;
        }
      }
    };

    const handleError = (event: ErrorEvent): void => {
      cleanupListeners();
      reject(new Error(event.message || 'Render worker crashed during export.'));
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);
    signal?.addEventListener('abort', handleAbort, { once: true });

    const { message: lutMessage, transfer } = serializeLutForWorker(lut);
    const request: RenderWorkerRequest = {
      id: requestId,
      type: 'export-photo',
      sourceBlob: photo.originalBlob,
      edit: photo.edit,
      exportOptions: options,
      lut: lutMessage,
      capturedAt: photo.capturedAt,
      grainSeed: photo.id,
    };

    worker.postMessage(request, transfer);
  });
}

async function runMainThreadExport(
  renderer: ImagePipelineRenderer,
  photo: VelumPhotoRecord,
  options: ExportOptions,
  lut: LutPayload | null | undefined,
  photoIndex: number,
  totalPhotos: number,
  onProgress?: (event: ExportProgressEvent) => void,
  signal?: AbortSignal,
): Promise<SingleExportResult> {
  if (signal?.aborted) {
    throw new DOMException('Export cancelled.', 'AbortError');
  }

  onProgress?.({
    photoId: photo.id,
    photoIndex,
    totalPhotos,
    stage: 'decode',
    photoProgress: 0.05,
    overallProgress: (photoIndex + 0.05) / totalPhotos,
  });

  const decoded = await decodeBlobOnMainThread(photo.originalBlob);
  try {
    if (signal?.aborted) {
      throw new DOMException('Export cancelled.', 'AbortError');
    }

    await preloadEditTextures(photo.edit);
    const maxDimension = options.resolution === 'web-2048' ? 2048 : undefined;
    const renderInput: RenderInput = {
      source: decoded.source,
      sourceWidth: decoded.width,
      sourceHeight: decoded.height,
      edit: photo.edit,
      mode: 'export',
      maxDimension,
      lut,
      capturedAt: photo.capturedAt,
      grainSeed: photo.id,
      onProgress: (event) => {
        onProgress?.({
          photoId: photo.id,
          photoIndex,
          totalPhotos,
          stage: event.stage,
          photoProgress: event.progress,
          overallProgress: (photoIndex + event.progress) / totalPhotos,
        });
      },
    };

    const layout = computeGeometryLayout(
      decoded.width,
      decoded.height,
      photo.edit.geometry,
      maxDimension,
    );

    let output: RenderBlobOutput;
    try {
      if (shouldUseTiledExport(layout.width, layout.height, renderer.capabilities.maxTextureSize)) {
        output = await executeTiledExport(renderInput, options, {
          isCancelled: () => Boolean(signal?.aborted),
          gpuRenderer: renderer.backend === 'webgl2' ? renderer : null,
        });
      } else {
        try {
          output = await renderer.renderToBlob(renderInput, options);
        } catch (error) {
          if (
            error instanceof PipelineRenderError &&
            (error.code === 'CONTEXT_LOST' ||
              error.code === 'TEXTURE_LIMIT_EXCEEDED' ||
              error.code === 'OUT_OF_MEMORY')
          ) {
            output = await executeTiledExport(renderInput, options, {
              isCancelled: () => Boolean(signal?.aborted),
              gpuRenderer:
                error.code !== 'CONTEXT_LOST' && renderer.backend === 'webgl2' ? renderer : null,
            });
          } else {
            throw error;
          }
        }
      }
    } catch (error) {
      if (error instanceof PipelineRenderError && error.code === 'CANCELLED') {
        throw new DOMException('Export cancelled.', 'AbortError');
      }
      throw error;
    }

    return {
      blob: output.blob,
      filename: buildExportFilename(
        photo.name,
        options.format,
        totalPhotos === 1 ? options.filenameBase : undefined,
      ),
      width: output.width,
      height: output.height,
      backend: output.backend,
      durationMs: output.durationMs,
    };
  } finally {
    decoded.cleanup();
  }
}

function deduplicateFilename(filename: string, usedNames: Set<string>): string {
  const lower = filename.toLowerCase();
  if (!usedNames.has(lower)) {
    usedNames.add(lower);
    return filename;
  }

  const dotIdx = filename.lastIndexOf('.');
  const stem = dotIdx >= 0 ? filename.slice(0, dotIdx) : filename;
  const ext = dotIdx >= 0 ? filename.slice(dotIdx) : '';

  let suffix = 2;
  while (usedNames.has(`${stem}-${suffix}${ext}`.toLowerCase())) {
    suffix += 1;
  }
  const unique = `${stem}-${suffix}${ext}`;
  usedNames.add(unique.toLowerCase());
  return unique;
}

/**
 * Export a single photo at full native resolution or web-2048 using the dedicated
 * Web Worker (`OffscreenCanvas`) when supported, or gracefully falling back to
 * main-thread rendering.
 */
export async function exportSinglePhoto(
  photo: VelumPhotoRecord,
  options: ExportOptions,
  lut?: LutPayload | null,
  onProgress?: (event: ExportProgressEvent) => void,
  signal?: AbortSignal,
): Promise<SingleExportResult> {
  if (canUseExportWorker()) {
    let worker: Worker | null = null;
    try {
      worker = createExportWorker();
      return await runWorkerExport(worker, photo, options, lut, 0, 1, onProgress, signal);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      // Fall back to main-thread export if Worker instantiation/execution fails.
    } finally {
      if (worker) {
        const disposeMsg: RenderWorkerRequest = { id: nextRequestId(), type: 'dispose' };
        worker.postMessage(disposeMsg);
        worker.terminate();
      }
    }
  }

  const renderer = createPipelineRenderer();
  try {
    return await runMainThreadExport(renderer, photo, options, lut, 0, 1, onProgress, signal);
  } finally {
    renderer.dispose();
  }
}

/**
 * Export one or more photos sequentially with per-photo progress reporting.
 * Packages 2+ exported photos into `velum-export-YYYYMMDD.zip`, streaming each photo into the
 * archive so memory stays flat regardless of how many photos are exported.
 */
export async function exportBatchPhotos(
  photos: readonly VelumPhotoRecord[],
  options: ExportOptions,
  resolveLut: LutResolver,
  onProgress?: (event: ExportProgressEvent) => void,
  signal?: AbortSignal,
  /** 'files' keeps the images separate (for the phone share sheet); 'zip' packs them in one archive. */
  packaging: 'zip' | 'files' = 'zip',
): Promise<BatchExportResult> {
  if (photos.length === 0) {
    throw new Error('At least one photo is required for export.');
  }

  const batchStart = performance.now();

  if (photos.length === 1) {
    const photo = photos[0];
    const lut = await resolveLut(photo.edit.filter.id);
    const single = await exportSinglePhoto(photo, options, lut, onProgress, signal);
    return {
      blob: single.blob,
      filename: single.filename,
      count: 1,
      isZip: false,
      durationMs: performance.now() - batchStart,
      files: [{ blob: single.blob, filename: single.filename }],
    };
  }

  let worker: Worker | null = null;
  let mainRenderer: ImagePipelineRenderer | null = null;

  if (canUseExportWorker()) {
    try {
      worker = createExportWorker();
    } catch {
      worker = null;
    }
  }

  const zipBuilder = new StreamingZipBuilder();
  const collected: ExportedFile[] = [];
  const usedNames = new Set<string>();

  try {
    for (let i = 0; i < photos.length; i++) {
      if (signal?.aborted) {
        throw new DOMException('Export cancelled.', 'AbortError');
      }

      const photo = photos[i];
      const lut = await resolveLut(photo.edit.filter.id);

      let result: SingleExportResult;
      if (worker) {
        try {
          result = await runWorkerExport(
            worker,
            photo,
            options,
            lut,
            i,
            photos.length,
            onProgress,
            signal,
          );
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') {
            throw error;
          }
          worker.terminate();
          worker = null;
          if (!mainRenderer) {
            mainRenderer = createPipelineRenderer();
          }
          result = await runMainThreadExport(
            mainRenderer,
            photo,
            options,
            lut,
            i,
            photos.length,
            onProgress,
            signal,
          );
        }
      } else {
        if (!mainRenderer) {
          mainRenderer = createPipelineRenderer();
        }
        result = await runMainThreadExport(
          mainRenderer,
          photo,
          options,
          lut,
          i,
          photos.length,
          onProgress,
          signal,
        );
      }

      const uniqueName = deduplicateFilename(result.filename, usedNames);
      if (packaging === 'files') {
        collected.push({ blob: result.blob, filename: uniqueName });
      } else {
        // Each photo goes straight into the archive and is released before the next one starts.
        await zipBuilder.addBlob(uniqueName, result.blob);
      }
    }
  } catch (error) {
    zipBuilder.discard();
    throw error;
  } finally {
    if (worker) {
      const disposeMsg: RenderWorkerRequest = { id: nextRequestId(), type: 'dispose' };
      worker.postMessage(disposeMsg);
      worker.terminate();
    }
    mainRenderer?.dispose();
  }

  if (packaging === 'files') {
    return {
      blob: collected[0].blob,
      filename: collected[0].filename,
      count: photos.length,
      isZip: false,
      durationMs: performance.now() - batchStart,
      files: collected,
    };
  }

  const zipBlob = zipBuilder.finish();

  return {
    blob: zipBlob,
    filename: buildBatchZipFilename(),
    count: photos.length,
    isZip: true,
    durationMs: performance.now() - batchStart,
  };
}
