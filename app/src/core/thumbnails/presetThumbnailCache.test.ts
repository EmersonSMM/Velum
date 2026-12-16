import { describe, expect, it } from 'vitest';
import {
  MemoryThumbLruCache,
  PrioritizedThumbQueue,
  buildPhotoBaseKey,
  buildPresetThumbCacheKey,
} from './presetThumbnailCache';

describe('presetThumbnailCache', () => {
  it('builds edit-invariant cache keys per photo base and preset version', () => {
    const baseKeyA = buildPhotoBaseKey({
      id: 'photo-1',
      previewWidth: 1600,
      previewHeight: 1200,
      previewBlob: new Blob(['abc'], { type: 'image/jpeg' }),
    });
    const baseKeyB = buildPhotoBaseKey({
      id: 'photo-1',
      previewWidth: 1600,
      previewHeight: 1200,
      previewBlob: new Blob(['abc'], { type: 'image/jpeg' }),
    });
    const baseKeyResized = buildPhotoBaseKey({
      id: 'photo-1',
      previewWidth: 1200,
      previewHeight: 900,
      previewBlob: new Blob(['abcd'], { type: 'image/jpeg' }),
    });

    expect(baseKeyA).toBe(baseKeyB);
    expect(baseKeyResized).not.toBe(baseKeyA);

    const k1 = buildPresetThumbCacheKey(baseKeyA, 'velum-amber', 'builtin-v1');
    const k2 = buildPresetThumbCacheKey(baseKeyA, 'velum-amber', 'builtin-v2');
    expect(k1).not.toBe(k2);
  });

  it('evicts least-recently-used URLs with revocation and supports per-photo eviction', () => {
    const revoked: string[] = [];
    const lru = new MemoryThumbLruCache(8, (url) => revoked.push(url));

    for (let i = 0; i < 8; i++) {
      lru.set(`k${i}`, i < 4 ? 'p1' : 'p2', `blob:${i}`);
    }
    expect(lru.size).toBe(8);

    // Promote k0 so k1 becomes oldest.
    expect(lru.get('k0')).toBe('blob:0');

    lru.set('k8', 'p2', 'blob:8');
    expect(lru.size).toBe(8);
    expect(lru.get('k0')).toBe('blob:0');
    expect(lru.get('k1')).toBeUndefined();
    expect(revoked).toEqual(['blob:1']);

    lru.evictByPhotoIds(['p1']);
    expect(lru.get('k0')).toBeUndefined();
    expect(lru.get('k2')).toBeUndefined();
    expect(lru.get('k3')).toBeUndefined();
    expect(lru.get('k8')).toBe('blob:8');
    expect(revoked).toContain('blob:0');
    expect(revoked).toContain('blob:2');
    expect(revoked).toContain('blob:3');
  });

  it('orders prioritized queue by viewport distance, upgrades priority, and cancels stale jobs', () => {
    interface MockJob {
      cacheKey: string;
      photoBaseKey: string;
    }

    const queue = new PrioritizedThumbQueue<MockJob>();
    queue.enqueue({ cacheKey: 'a', photoBaseKey: 'p1' }, 420);
    queue.enqueue({ cacheKey: 'b', photoBaseKey: 'p1' }, 120);
    queue.enqueue({ cacheKey: 'c', photoBaseKey: 'p2' }, 10);

    // Re-enqueue 'a' closer to viewport center.
    queue.enqueue({ cacheKey: 'a', photoBaseKey: 'p1' }, 5);
    expect(queue.dequeueBest()?.cacheKey).toBe('a');

    // Cancel stale photo p2.
    expect(queue.cancelOtherPhotos('p1')).toBe(1);
    expect(queue.size).toBe(1);

    expect(queue.cancel('b')).toBe(true);
    expect(queue.size).toBe(0);
    expect(queue.dequeueBest()).toBeNull();
  });
});
