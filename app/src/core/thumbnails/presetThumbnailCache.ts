import type { VelumPhotoRecord } from '../types/edit';

export const THUMB_PIPELINE_VERSION = 1;
export const THUMB_TARGET_LONG_EDGE = 160;

/**
 * Derive an edit-invariant photo version key so selecting presets or editing
 * never invalidates cached preset thumbnails for the same base photo.
 */
export function buildPhotoBaseKey(
  photo: Pick<VelumPhotoRecord, 'id' | 'previewWidth' | 'previewHeight' | 'previewBlob'>,
): string {
  return `${photo.id}|${photo.previewWidth}x${photo.previewHeight}|${photo.previewBlob.size}`;
}

export function buildPresetThumbCacheKey(
  photoBaseKey: string,
  presetId: string,
  presetVersion: string,
): string {
  return `v${THUMB_PIPELINE_VERSION}|${photoBaseKey}|${presetId}|${presetVersion}`;
}

interface LruEntry {
  url: string;
  photoId: string;
}

/** Bounded in-memory LRU cache of `blob:` thumbnail URLs with URL revocation on eviction. */
export class MemoryThumbLruCache {
  private readonly maxEntries: number;
  private readonly revokeUrl: (url: string) => void;
  private readonly entries = new Map<string, LruEntry>();

  constructor(
    maxEntries = 320,
    revokeUrl: (url: string) => void = (url) => {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    },
  ) {
    this.maxEntries = Math.max(8, Math.round(maxEntries));
    this.revokeUrl = revokeUrl;
  }

  get size(): number {
    return this.entries.size;
  }

  get(cacheKey: string): string | undefined {
    const existing = this.entries.get(cacheKey);
    if (!existing) {
      return undefined;
    }
    this.entries.delete(cacheKey);
    this.entries.set(cacheKey, existing);
    return existing.url;
  }

  set(cacheKey: string, photoId: string, url: string): void {
    const prev = this.entries.get(cacheKey);
    if (prev) {
      this.entries.delete(cacheKey);
      if (prev.url !== url) {
        this.revokeUrl(prev.url);
      }
    }
    this.entries.set(cacheKey, { url, photoId });

    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldest) {
        this.revokeUrl(oldest.url);
      }
    }
  }

  evictByPhotoIds(photoIds: readonly string[]): void {
    if (photoIds.length === 0) return;
    const targetSet = new Set(photoIds);
    for (const [key, entry] of this.entries.entries()) {
      if (targetSet.has(entry.photoId)) {
        this.entries.delete(key);
        this.revokeUrl(entry.url);
      }
    }
  }

  clear(): void {
    for (const entry of this.entries.values()) {
      this.revokeUrl(entry.url);
    }
    this.entries.clear();
  }
}

interface QueueRecord<TJob> {
  job: TJob;
  priority: number;
}

/**
 * Viewport-distance priority queue supporting O(1) deduplication/re-prioritization
 * and cancellation when scrolled offscreen or switching photos.
 */
export class PrioritizedThumbQueue<TJob extends { cacheKey: string; photoBaseKey: string }> {
  private readonly pending = new Map<string, QueueRecord<TJob>>();

  get size(): number {
    return this.pending.size;
  }

  has(cacheKey: string): boolean {
    return this.pending.has(cacheKey);
  }

  enqueue(job: TJob, priority: number): void {
    const existing = this.pending.get(job.cacheKey);
    if (existing) {
      existing.priority = Math.min(existing.priority, priority);
      existing.job = job;
      return;
    }
    this.pending.set(job.cacheKey, { job, priority });
  }

  cancel(cacheKey: string): boolean {
    return this.pending.delete(cacheKey);
  }

  cancelOtherPhotos(activePhotoBaseKey: string): number {
    let removed = 0;
    for (const [key, record] of this.pending.entries()) {
      if (record.job.photoBaseKey !== activePhotoBaseKey) {
        this.pending.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  dequeueBest(): TJob | null {
    let bestKey: string | null = null;
    let bestPriority = Infinity;
    for (const [key, record] of this.pending.entries()) {
      if (record.priority < bestPriority) {
        bestPriority = record.priority;
        bestKey = key;
      }
    }
    if (bestKey === null) {
      return null;
    }
    const entry = this.pending.get(bestKey);
    this.pending.delete(bestKey);
    return entry ? entry.job : null;
  }
}
