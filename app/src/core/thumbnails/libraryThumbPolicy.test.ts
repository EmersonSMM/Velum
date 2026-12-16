import { describe, expect, it } from 'vitest';
import { DEFAULT_EDIT } from '../types/edit';
import { cloneEdit } from '../utils/editDiff';
import {
  buildLibraryThumbSignature,
  resolveCachedOrPersistedLibraryThumb,
  selectLibraryBaseBlob,
  shouldRunLibraryThumbWorker,
} from './libraryThumbPolicy';

describe('libraryThumbPolicy', () => {
  it('pauses background library thumbnail rendering whenever Editor is open or outside studio', () => {
    expect(shouldRunLibraryThumbWorker({ editingPhotoId: null, route: 'studio' })).toBe(true);
    expect(shouldRunLibraryThumbWorker({ editingPhotoId: 'photo-1', route: 'studio' })).toBe(false);
    expect(shouldRunLibraryThumbWorker({ editingPhotoId: null, route: 'styleguide' })).toBe(false);
  });

  it('prefers compact libraryThumbBlob over interactivePreviewBlob over previewBlob', () => {
    const lib = new Blob(['lib']);
    const inter = new Blob(['inter']);
    const prev = new Blob(['prev']);

    expect(
      selectLibraryBaseBlob({
        libraryThumbBlob: lib,
        interactivePreviewBlob: inter,
        previewBlob: prev,
      }),
    ).toBe(lib);

    expect(
      selectLibraryBaseBlob({
        interactivePreviewBlob: inter,
        previewBlob: prev,
      }),
    ).toBe(inter);

    expect(
      selectLibraryBaseBlob({
        previewBlob: prev,
      }),
    ).toBe(prev);
  });

  it('hydrates from memory or persisted IDB blob before requesting GPU render', () => {
    const unedited = cloneEdit(DEFAULT_EDIT);
    expect(
      resolveCachedOrPersistedLibraryThumb(
        { updatedAt: 't1', edit: unedited },
        undefined,
      ),
    ).toBe('unedited');

    const edited = cloneEdit(DEFAULT_EDIT);
    edited.adjust.exposure = 20;
    edited.filter = { id: 'velum-mono', intensity: 1 };
    const sig = buildLibraryThumbSignature({ updatedAt: 't2', edit: edited });
    const persistedBlob = new Blob(['rendered']);

    expect(
      resolveCachedOrPersistedLibraryThumb(
        {
          updatedAt: 't2',
          edit: edited,
          renderedLibraryThumbBlob: persistedBlob,
          renderedLibraryThumbSig: sig,
        },
        { signature: sig },
      ),
    ).toBe('memory-hit');

    expect(
      resolveCachedOrPersistedLibraryThumb(
        {
          updatedAt: 't2',
          edit: edited,
          renderedLibraryThumbBlob: persistedBlob,
          renderedLibraryThumbSig: sig,
        },
        undefined,
      ),
    ).toBe('persisted-hit');

    expect(
      resolveCachedOrPersistedLibraryThumb(
        {
          updatedAt: 't3',
          edit: edited,
          renderedLibraryThumbBlob: persistedBlob,
          renderedLibraryThumbSig: sig,
        },
        { signature: sig },
      ),
    ).toBe('needs-render');
  });
});
