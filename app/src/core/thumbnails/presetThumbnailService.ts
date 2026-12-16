import { preloadEditTextures } from '../overlays/textureLoader';
import { perfMonitor } from '../perf/perfMonitor';
import { createPipelineRenderer } from '../pipeline/createRenderer';
import { encodeCanvasToBlob } from '../pipeline/geometry';
import type { ImagePipelineRenderer, LutPayload } from '../pipeline/types';
import {
  deletePresetThumbsForPhotos,
  getPresetThumb,
  putPresetThumb,
} from '../storage/db';
import type { VelumEditDocument, VelumPhotoRecord } from '../types/edit';
import {
  MemoryThumbLruCache,
  PrioritizedThumbQueue,
  THUMB_TARGET_LONG_EDGE,
} from './presetThumbnailCache';

export interface ThumbnailRenderJob {
  itemKey: string;
  cacheKey: string;
  photoBaseKey: string;
  photo: VelumPhotoRecord;
  thumbEdit: VelumEditDocument;
  lut: LutPayload | null;
  bypass?: boolean;
}

interface TinyBaseSurface {
  photoBaseKey: string;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

type ReadyCallback = (itemKey: string, url: string) => void;

const TIME_SLICE_BUDGET_MS = 6;
const THUMB_JPEG_QUALITY = 0.78;

const l1Cache = new MemoryThumbLruCache(320);
const jobQueue = new PrioritizedThumbQueue<ThumbnailRenderJob>();
const inFlightL2 = new Map<string, Promise<void>>();
const jobWaiters = new Map<string, Set<ReadyCallback>>();
const recordedBaseRebuilds = new Set<string>();

let sharedRenderer: ImagePipelineRenderer | null = null;
let sharedOutputCanvas: HTMLCanvasElement | null = null;
let cachedBaseSurface: TinyBaseSurface | null = null;
let baseSurfacePromise: Promise<TinyBaseSurface | null> | null = null;
let baseSurfaceKeyPending: string | null = null;
let workerLoopActive = false;
let rafScheduled = false;

function getSharedRenderer(): {
  renderer: ImagePipelineRenderer;
  outputCanvas: HTMLCanvasElement;
} | null {
  if (typeof document === 'undefined') {
    return null;
  }
  if (!sharedOutputCanvas) {
    sharedOutputCanvas = document.createElement('canvas');
    sharedOutputCanvas.width = THUMB_TARGET_LONG_EDGE;
    sharedOutputCanvas.height = THUMB_TARGET_LONG_EDGE;
  }
  if (!sharedRenderer) {
    sharedRenderer = createPipelineRenderer(sharedOutputCanvas);
  }
  return { renderer: sharedRenderer, outputCanvas: sharedOutputCanvas };
}

async function decodeToTinyBaseSurface(
  photo: VelumPhotoRecord,
  photoBaseKey: string,
): Promise<TinyBaseSurface | null> {
  if (typeof document === 'undefined') {
    return null;
  }

  const sourceBlob = photo.interactivePreviewBlob ?? photo.previewBlob;
  let bitmap: ImageBitmap | null = null;
  let fallbackUrl: string | null = null;

  try {
    let drawSource: CanvasImageSource;
    let srcW: number;
    let srcH: number;

    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(sourceBlob);
      drawSource = bitmap;
      srcW = bitmap.width;
      srcH = bitmap.height;
    } else {
      fallbackUrl = URL.createObjectURL(sourceBlob);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Thumbnail base decode failed'));
        el.src = fallbackUrl!;
      });
      drawSource = img;
      srcW = img.naturalWidth || img.width;
      srcH = img.naturalHeight || img.height;
    }

    if (srcW <= 0 || srcH <= 0) {
      return null;
    }

    const scale = Math.min(1, THUMB_TARGET_LONG_EDGE / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(drawSource, 0, 0, width, height);

    if (cachedBaseSurface && cachedBaseSurface.photoBaseKey !== photoBaseKey) {
      cachedBaseSurface.canvas.width = 1;
      cachedBaseSurface.canvas.height = 1;
    }
    const result: TinyBaseSurface = { photoBaseKey, canvas, width, height };
    cachedBaseSurface = result;
    return result;
  } catch {
    return null;
  } finally {
    bitmap?.close();
    if (fallbackUrl) {
      URL.revokeObjectURL(fallbackUrl);
    }
  }
}

async function ensureTinyBaseSurface(
  photo: VelumPhotoRecord,
  photoBaseKey: string,
): Promise<TinyBaseSurface | null> {
  if (cachedBaseSurface && cachedBaseSurface.photoBaseKey === photoBaseKey) {
    return cachedBaseSurface;
  }
  if (baseSurfacePromise && baseSurfaceKeyPending === photoBaseKey) {
    return baseSurfacePromise;
  }
  baseSurfaceKeyPending = photoBaseKey;
  baseSurfacePromise = decodeToTinyBaseSurface(photo, photoBaseKey).finally(() => {
    if (baseSurfaceKeyPending === photoBaseKey) {
      baseSurfaceKeyPending = null;
      baseSurfacePromise = null;
    }
  });
  return baseSurfacePromise;
}

function notifyWaiters(cacheKey: string, itemKey: string, url: string): void {
  const waiters = jobWaiters.get(cacheKey);
  if (!waiters) return;
  jobWaiters.delete(cacheKey);
  for (const cb of waiters) {
    cb(itemKey, url);
  }
}

function scheduleNextSlice(): void {
  if (workerLoopActive || rafScheduled || jobQueue.size === 0) {
    return;
  }
  if (typeof requestAnimationFrame === 'function') {
    rafScheduled = true;
    requestAnimationFrame(() => {
      rafScheduled = false;
      void runTimeSlicedWorker();
    });
  } else {
    void runTimeSlicedWorker();
  }
}

async function renderOneJob(job: ThumbnailRenderJob): Promise<void> {
  const alreadyCached = l1Cache.get(job.cacheKey);
  if (alreadyCached) {
    perfMonitor.recordThumbCacheAccess(true);
    notifyWaiters(job.cacheKey, job.itemKey, alreadyCached);
    return;
  }

  const shared = getSharedRenderer();
  if (!shared) {
    jobWaiters.delete(job.cacheKey);
    return;
  }

  const base = await ensureTinyBaseSurface(job.photo, job.photoBaseKey);
  if (!base) {
    jobWaiters.delete(job.cacheKey);
    return;
  }

  if (!recordedBaseRebuilds.has(job.photoBaseKey)) {
    recordedBaseRebuilds.add(job.photoBaseKey);
    perfMonitor.recordThumbRebuild();
  }

  const hasOverlays =
    (job.thumbEdit.effects.lightLeak.id !== null &&
      job.thumbEdit.effects.lightLeak.intensity > 0) ||
    (job.thumbEdit.effects.texture.id !== null && job.thumbEdit.effects.texture.intensity > 0);
  if (hasOverlays) {
    await preloadEditTextures(job.thumbEdit);
  }

  await shared.renderer.render({
    source: base.canvas,
    sourceWidth: base.width,
    sourceHeight: base.height,
    edit: job.thumbEdit,
    mode: 'thumbnail',
    maxDimension: THUMB_TARGET_LONG_EDGE,
    lut: job.lut,
    grainSeed: job.photo.id,
    bypassEdits: job.bypass,
  });

  const blob = await encodeCanvasToBlob(shared.outputCanvas, {
    format: 'image/jpeg',
    quality: THUMB_JPEG_QUALITY,
    resolution: 'original',
  });

  const url = URL.createObjectURL(blob);
  l1Cache.set(job.cacheKey, job.photo.id, url);
  perfMonitor.recordThumbCacheAccess(false);
  notifyWaiters(job.cacheKey, job.itemKey, url);

  // Persist to L2 IndexedDB asynchronously without blocking the render slice.
  void putPresetThumb({
    cacheKey: job.cacheKey,
    photoId: job.photo.id,
    blob,
    accessedAt: Date.now(),
  }).catch(() => {});
}

async function runTimeSlicedWorker(): Promise<void> {
  if (workerLoopActive || jobQueue.size === 0) {
    return;
  }
  workerLoopActive = true;
  try {
    const sliceStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let processedInSlice = 0;

    while (jobQueue.size > 0) {
      const elapsed =
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - sliceStart;
      if (processedInSlice > 0 && elapsed >= TIME_SLICE_BUDGET_MS) {
        break;
      }
      const nextJob = jobQueue.dequeueBest();
      if (!nextJob) {
        break;
      }
      try {
        await renderOneJob(nextJob);
      } catch {
        jobWaiters.delete(nextJob.cacheKey);
      }
      processedInSlice += 1;
      perfMonitor.recordThumbQueue(jobQueue.size);
    }
  } finally {
    workerLoopActive = false;
    perfMonitor.recordThumbQueue(jobQueue.size);
    if (jobQueue.size > 0) {
      scheduleNextSlice();
    }
  }
}

/** Synchronous L1 lookup for zero-flash paint when mounting or switching tabs. */
export function getMemoryCachedThumbnailUrl(cacheKey: string): string | undefined {
  return l1Cache.get(cacheKey);
}

/**
 * Resolve a preset thumbnail via L1 Memory -> L2 IndexedDB -> Prioritized
 * time-sliced WebGL2 queue on a `<= 160 px` base surface.
 */
export function requestPresetThumbnail(
  job: ThumbnailRenderJob,
  priority: number,
  onReady: ReadyCallback,
): void {
  const memUrl = l1Cache.get(job.cacheKey);
  if (memUrl) {
    perfMonitor.recordThumbCacheAccess(true);
    onReady(job.itemKey, memUrl);
    return;
  }

  let waiters = jobWaiters.get(job.cacheKey);
  if (!waiters) {
    waiters = new Set();
    jobWaiters.set(job.cacheKey, waiters);
  }
  waiters.add(onReady);

  if (jobQueue.has(job.cacheKey)) {
    jobQueue.enqueue(job, priority);
    return;
  }

  if (inFlightL2.has(job.cacheKey)) {
    return;
  }

  const l2Lookup = getPresetThumb(job.cacheKey)
    .then((record) => {
      if (record) {
        let url = l1Cache.get(job.cacheKey);
        if (!url) {
          url = URL.createObjectURL(record.blob);
          l1Cache.set(job.cacheKey, job.photo.id, url);
        }
        perfMonitor.recordThumbCacheAccess(true);
        notifyWaiters(job.cacheKey, job.itemKey, url);
        return;
      }

      if ((jobWaiters.get(job.cacheKey)?.size ?? 0) === 0) {
        return;
      }
      jobQueue.enqueue(job, priority);
      perfMonitor.recordThumbQueue(jobQueue.size);
      scheduleNextSlice();
    })
    .catch(() => {
      if ((jobWaiters.get(job.cacheKey)?.size ?? 0) === 0) {
        return;
      }
      jobQueue.enqueue(job, priority);
      perfMonitor.recordThumbQueue(jobQueue.size);
      scheduleNextSlice();
    })
    .finally(() => {
      inFlightL2.delete(job.cacheKey);
    });

  inFlightL2.set(job.cacheKey, l2Lookup);
}

/** Cancel a pending offscreen thumbnail task when scrolled out of the viewport margin. */
export function cancelPendingThumbnail(cacheKey: string): void {
  jobWaiters.delete(cacheKey);
  if (jobQueue.cancel(cacheKey)) {
    perfMonitor.recordThumbQueue(jobQueue.size);
  }
}

/** Cancel queued jobs belonging to previously viewed photos when switching active photo. */
export function cancelStalePhotoThumbnails(activePhotoBaseKey: string): void {
  for (const key of jobWaiters.keys()) {
    if (!key.includes(`|${activePhotoBaseKey}|`)) {
      jobWaiters.delete(key);
    }
  }
  jobQueue.cancelOtherPhotos(activePhotoBaseKey);
  perfMonitor.recordThumbQueue(jobQueue.size);
}

/** Remove all cached thumbnails (L1 + L2 IndexedDB) when photos are deleted. */
export async function evictPhotoThumbnails(photoIds: readonly string[]): Promise<void> {
  if (photoIds.length === 0) return;
  l1Cache.evictByPhotoIds(photoIds);
  for (const id of photoIds) {
    for (const baseKey of recordedBaseRebuilds) {
      if (baseKey.startsWith(`${id}|`)) {
        recordedBaseRebuilds.delete(baseKey);
      }
    }
    if (cachedBaseSurface && cachedBaseSurface.photoBaseKey.startsWith(`${id}|`)) {
      cachedBaseSurface.canvas.width = 1;
      cachedBaseSurface.canvas.height = 1;
      cachedBaseSurface = null;
    }
  }
  try {
    await deletePresetThumbsForPhotos(photoIds);
  } catch {
    // Ignore IndexedDB eviction failure when unavailable.
  }
}
