import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  VelumCustomLutRecord,
  VelumEditDocument,
  VelumPhotoRecord,
  VelumPresetRecord,
} from '../types/edit';
import { cloneEdit } from '../utils/editDiff';

export const VELUM_DB_NAME = 'velum-local-db';
export const VELUM_DB_VERSION = 2;

export interface VelumPresetThumbRecord {
  cacheKey: string;
  photoId: string;
  blob: Blob;
  accessedAt: number;
}

export interface VelumKvRecord<T = unknown> {
  key: string;
  value: T;
  updatedAt: string;
}

export interface VelumDBSchema extends DBSchema {
  photos: {
    key: string;
    value: VelumPhotoRecord;
    indexes: {
      'by-createdAt': string;
      'by-updatedAt': string;
    };
  };
  presets: {
    key: string;
    value: VelumPresetRecord;
    indexes: {
      'by-createdAt': string;
    };
  };
  customLuts: {
    key: string;
    value: VelumCustomLutRecord;
    indexes: {
      'by-createdAt': string;
      'by-title': string;
    };
  };
  kv: {
    key: string;
    value: VelumKvRecord;
  };
  presetThumbs: {
    key: string;
    value: VelumPresetThumbRecord;
    indexes: {
      'by-photoId': string;
      'by-accessedAt': number;
    };
  };
}

export type VelumDatabase = IDBPDatabase<VelumDBSchema>;

let dbPromise: Promise<VelumDatabase> | null = null;
let activeDbName = VELUM_DB_NAME;

/** Open (or reuse) the local Velum IndexedDB instance. */
export function getVelumDB(dbName = VELUM_DB_NAME): Promise<VelumDatabase> {
  if (dbPromise && activeDbName === dbName) {
    return dbPromise;
  }

  activeDbName = dbName;
  dbPromise = openDB<VelumDBSchema>(dbName, VELUM_DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('photos')) {
        const photosStore = db.createObjectStore('photos', { keyPath: 'id' });
        photosStore.createIndex('by-createdAt', 'createdAt');
        photosStore.createIndex('by-updatedAt', 'updatedAt');
      }

      if (!db.objectStoreNames.contains('presets')) {
        const presetsStore = db.createObjectStore('presets', { keyPath: 'id' });
        presetsStore.createIndex('by-createdAt', 'createdAt');
      }

      if (!db.objectStoreNames.contains('customLuts')) {
        const lutsStore = db.createObjectStore('customLuts', { keyPath: 'id' });
        lutsStore.createIndex('by-createdAt', 'createdAt');
        lutsStore.createIndex('by-title', 'title');
      }

      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv', { keyPath: 'key' });
      }

      if (!db.objectStoreNames.contains('presetThumbs')) {
        const thumbsStore = db.createObjectStore('presetThumbs', { keyPath: 'cacheKey' });
        thumbsStore.createIndex('by-photoId', 'photoId');
        thumbsStore.createIndex('by-accessedAt', 'accessedAt');
      }
    },
    terminated() {
      dbPromise = null;
    },
  });

  return dbPromise;
}

/** Close the cached database connection cleanly. */
export async function closeVelumDB(): Promise<void> {
  if (!dbPromise) return;
  const db = await dbPromise;
  db.close();
  dbPromise = null;
}

/** Delete the local database (primarily for tests or user-initiated local data wipe). */
export async function clearVelumDB(dbName = activeDbName): Promise<void> {
  await closeVelumDB();
  await deleteDB(dbName);
}

// --- Photos CRUD ---

/** Return all photos ordered newest-first by import timestamp (`createdAt`). */
export async function listPhotos(): Promise<VelumPhotoRecord[]> {
  const db = await getVelumDB();
  const records = await db.getAllFromIndex('photos', 'by-createdAt');
  return records.reverse();
}

export async function getPhoto(id: string): Promise<VelumPhotoRecord | undefined> {
  const db = await getVelumDB();
  return db.get('photos', id);
}

export async function putPhoto(record: VelumPhotoRecord): Promise<void> {
  const db = await getVelumDB();
  await db.put('photos', {
    ...record,
    edit: cloneEdit(record.edit),
  });
}

/** Persist an updated non-destructive edit document for a single photo. */
export async function updatePhotoEdit(
  id: string,
  edit: Readonly<VelumEditDocument>,
): Promise<VelumPhotoRecord | undefined> {
  const db = await getVelumDB();
  const tx = db.transaction('photos', 'readwrite');
  const existing = await tx.store.get(id);
  if (!existing) {
    await tx.done;
    return undefined;
  }

  const updated: VelumPhotoRecord = {
    ...existing,
    edit: cloneEdit(edit),
    updatedAt: new Date().toISOString(),
  };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

/**
 * Persist a rendered edited Library thumbnail Blob without altering `updatedAt`
 * so thumbnail signatures stay stable across reloads.
 */
export async function updatePhotoLibraryThumb(
  id: string,
  blob: Blob,
  signature: string,
): Promise<void> {
  const db = await getVelumDB();
  const tx = db.transaction('photos', 'readwrite');
  const existing = await tx.store.get(id);
  if (existing) {
    await tx.store.put({
      ...existing,
      renderedLibraryThumbBlob: blob,
      renderedLibraryThumbSig: signature,
    });
  }
  await tx.done;
}

/** Atomically paste an edit document across multiple selected photos. */
export async function batchUpdatePhotoEdits(
  ids: readonly string[],
  edit: Readonly<VelumEditDocument>,
): Promise<number> {
  if (ids.length === 0) return 0;
  const db = await getVelumDB();
  const tx = db.transaction('photos', 'readwrite');
  const now = new Date().toISOString();
  let updatedCount = 0;

  for (const id of ids) {
    const existing = await tx.store.get(id);
    if (!existing) continue;
    await tx.store.put({
      ...existing,
      edit: cloneEdit(edit),
      updatedAt: now,
    });
    updatedCount += 1;
  }

  await tx.done;
  return updatedCount;
}

/** Duplicate an existing photo (including its blobs and current edit) under a new ID. */
export async function duplicatePhoto(
  sourceId: string,
  newId: string,
): Promise<VelumPhotoRecord | undefined> {
  const db = await getVelumDB();
  const tx = db.transaction('photos', 'readwrite');
  const existing = await tx.store.get(sourceId);
  if (!existing) {
    await tx.done;
    return undefined;
  }

  const now = new Date().toISOString();
  const copy: VelumPhotoRecord = {
    ...existing,
    id: newId,
    createdAt: now,
    updatedAt: now,
    edit: cloneEdit(existing.edit),
  };
  await tx.store.put(copy);
  await tx.done;
  return copy;
}

/** Delete one or more photos atomically from local storage. */
export async function deletePhotos(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getVelumDB();
  const tx = db.transaction('photos', 'readwrite');
  for (const id of ids) {
    await tx.store.delete(id);
  }
  await tx.done;
}

// --- Presets CRUD ---

/** Return all saved user style presets ordered newest-first. */
export async function listPresets(): Promise<VelumPresetRecord[]> {
  const db = await getVelumDB();
  const records = await db.getAllFromIndex('presets', 'by-createdAt');
  return records.reverse();
}

export async function getPreset(id: string): Promise<VelumPresetRecord | undefined> {
  const db = await getVelumDB();
  return db.get('presets', id);
}

export async function putPreset(preset: VelumPresetRecord): Promise<void> {
  const db = await getVelumDB();
  await db.put('presets', {
    ...preset,
    edit: cloneEdit(preset.edit),
  });
}

export async function deletePreset(id: string): Promise<void> {
  const db = await getVelumDB();
  await db.delete('presets', id);
}

// --- Custom LUTs CRUD ---

/** Return all user-imported `.cube` 3D LUTs ordered newest-first. */
export async function listCustomLuts(): Promise<VelumCustomLutRecord[]> {
  const db = await getVelumDB();
  const records = await db.getAllFromIndex('customLuts', 'by-createdAt');
  return records.reverse();
}

export async function getCustomLut(id: string): Promise<VelumCustomLutRecord | undefined> {
  const db = await getVelumDB();
  return db.get('customLuts', id);
}

export async function putCustomLut(lut: VelumCustomLutRecord): Promise<void> {
  const db = await getVelumDB();
  await db.put('customLuts', lut);
}

export async function deleteCustomLut(id: string): Promise<void> {
  const db = await getVelumDB();
  await db.delete('customLuts', id);
}

// --- Key-Value Preferences CRUD ---

export async function getKv<T = unknown>(key: string): Promise<T | undefined> {
  const db = await getVelumDB();
  const entry = await db.get('kv', key);
  return entry ? (entry.value as T) : undefined;
}

export async function setKv<T = unknown>(key: string, value: T): Promise<void> {
  const db = await getVelumDB();
  await db.put('kv', {
    key,
    value,
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteKv(key: string): Promise<void> {
  const db = await getVelumDB();
  await db.delete('kv', key);
}

// --- Cached Preset Thumbnails (L2 IndexedDB LRU) ---

export async function getPresetThumb(
  cacheKey: string,
): Promise<VelumPresetThumbRecord | undefined> {
  const db = await getVelumDB();
  return db.get('presetThumbs', cacheKey);
}

export async function putPresetThumb(
  record: VelumPresetThumbRecord,
  maxEntries = 600,
): Promise<void> {
  const db = await getVelumDB();
  const tx = db.transaction('presetThumbs', 'readwrite');
  await tx.store.put(record);
  const total = await tx.store.count();
  if (total > maxEntries) {
    let toRemove = total - maxEntries;
    const idx = tx.store.index('by-accessedAt');
    let cursor = await idx.openCursor();
    while (cursor && toRemove > 0) {
      await cursor.delete();
      toRemove -= 1;
      cursor = await cursor.continue();
    }
  }
  await tx.done;
}

export async function deletePresetThumbsForPhotos(photoIds: readonly string[]): Promise<void> {
  if (photoIds.length === 0) return;
  const db = await getVelumDB();
  const tx = db.transaction('presetThumbs', 'readwrite');
  const idx = tx.store.index('by-photoId');
  for (const photoId of photoIds) {
    let cursor = await idx.openCursor(IDBKeyRange.only(photoId));
    while (cursor) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
  }
  await tx.done;
}

// --- Storage Quota Diagnostics ---

export interface StorageEstimateInfo {
  usageBytes: number;
  quotaBytes: number;
}

/** Query browser local storage usage/quota when supported by `navigator.storage`. */
export async function estimateStorageUsage(): Promise<StorageEstimateInfo | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return null;
  }
  const { usage, quota } = await navigator.storage.estimate();
  if (typeof usage !== 'number' || typeof quota !== 'number') {
    return null;
  }
  return { usageBytes: usage, quotaBytes: quota };
}
