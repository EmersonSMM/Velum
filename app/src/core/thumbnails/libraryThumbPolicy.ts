import type { VelumPhotoRecord } from '../types/edit';
import { isEditModified } from '../utils/editDiff';

export function buildLibraryThumbSignature(
  photo: Pick<VelumPhotoRecord, 'updatedAt' | 'edit'>,
): string {
  return `${photo.updatedAt}|${photo.edit.filter.id ?? ''}`;
}

/**
 * Choose the smallest pre-generated unedited proxy available for Library grid
 * tiles and thumbnail generation so full-res originals are never decoded.
 */
export function selectLibraryBaseBlob(
  photo: Pick<VelumPhotoRecord, 'libraryThumbBlob' | 'interactivePreviewBlob' | 'previewBlob'>,
): Blob {
  return photo.libraryThumbBlob ?? photo.interactivePreviewBlob ?? photo.previewBlob;
}

/**
 * Only allow background Library thumbnail work when the user is viewing the
 * Library itself (`editingPhotoId === null && route === 'studio'`).
 */
export function shouldRunLibraryThumbWorker(state: {
  editingPhotoId: string | null;
  route: string;
}): boolean {
  return state.editingPhotoId === null && state.route === 'studio';
}

export type LibraryThumbCacheStatus = 'unedited' | 'memory-hit' | 'persisted-hit' | 'needs-render';

export function resolveCachedOrPersistedLibraryThumb(
  photo: Pick<
    VelumPhotoRecord,
    'updatedAt' | 'edit' | 'renderedLibraryThumbBlob' | 'renderedLibraryThumbSig'
  >,
  memoryEntry: { signature: string } | undefined,
): LibraryThumbCacheStatus {
  if (!isEditModified(photo.edit)) {
    return 'unedited';
  }
  const sig = buildLibraryThumbSignature(photo);
  if (memoryEntry && memoryEntry.signature === sig) {
    return 'memory-hit';
  }
  if (photo.renderedLibraryThumbBlob && photo.renderedLibraryThumbSig === sig) {
    return 'persisted-hit';
  }
  return 'needs-render';
}
