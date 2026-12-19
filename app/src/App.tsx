import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PerfDebugOverlay } from './components/debug/PerfDebugOverlay';
import { Button } from './components/ui';
import { BUILTIN_FILTERS, resolveFilterLut } from './core/filters/catalog';
import {
  decodeRecipeShareHash,
  type SharedRecipePayload,
} from './core/filters/curatedLooks';
import { importPhotoFiles } from './core/import/photoImport';
import { preloadEditTextures } from './core/overlays/textureLoader';
import { isPerfDebugEnabled, perfMonitor } from './core/perf/perfMonitor';
import { generateTestPhotoFile } from './core/perf/stressBenchmark';
import { createPipelineRenderer } from './core/pipeline/createRenderer';
import {
  buildLibraryThumbSignature,
  resolveCachedOrPersistedLibraryThumb,
  selectLibraryBaseBlob,
  shouldRunLibraryThumbWorker,
} from './core/thumbnails/libraryThumbPolicy';
import { evictPhotoThumbnails } from './core/thumbnails/presetThumbnailService';
import {
  batchUpdatePhotoEdits,
  deleteCustomLut,
  deletePhotos,
  deletePreset,
  duplicatePhoto,
  getKv,
  listCustomLuts,
  listPhotos,
  listPresets,
  putCustomLut,
  putPreset,
  setKv,
  updatePhotoEdit,
  updatePhotoLibraryThumb,
} from './core/storage/db';
import type {
  VelumCustomLutRecord,
  VelumEditDocument,
  VelumPhotoRecord,
  VelumPresetRecord,
} from './core/types/edit';
import { cloneEdit, isEditModified } from './core/utils/editDiff';
import { LibraryView } from './features/library/LibraryView';
import { useI18n } from './i18n/I18nContext';

// Cargados bajo demanda: la galería abre más rápido y se usa menos memoria.
const EditorView = lazy(() =>
  import('./features/editor/EditorView').then((m) => ({ default: m.EditorView })),
);
const ExportDialog = lazy(() =>
  import('./features/export/ExportDialog').then((m) => ({ default: m.ExportDialog })),
);
const StyleguidePage = lazy(() =>
  import('./pages/StyleguidePage').then((m) => ({ default: m.StyleguidePage })),
);

type Route = 'studio' | 'styleguide';

const KV_FAVORITE_FILTERS = 'favoriteFilterIds';
const KV_COPIED_EDIT = 'copiedEdit';
const LIBRARY_THUMB_MAX_DIM = 380;

function resolveRoute(): Route {
  if (typeof window === 'undefined') {
    return 'studio';
  }
  const hash = window.location.hash.replace(/^#/, '').toLowerCase();
  const pathname = window.location.pathname.toLowerCase();
  if (hash === '/styleguide' || hash === 'styleguide' || pathname === '/styleguide') {
    return 'styleguide';
  }
  return 'studio';
}

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

interface CachedThumbnail {
  signature: string;
  url: string;
}

export function App() {
  const { locale, t } = useI18n();
  const [route, setRoute] = useState<Route>(resolveRoute);
  const [loading, setLoading] = useState(true);
  const [photos, setPhotos] = useState<VelumPhotoRecord[]>([]);
  const [presets, setPresets] = useState<VelumPresetRecord[]>([]);
  const [customLuts, setCustomLuts] = useState<VelumCustomLutRecord[]>([]);
  const [favoriteFilterIds, setFavoriteFilterIds] = useState<string[]>([]);
  const [copiedEdit, setCopiedEdit] = useState<VelumEditDocument | null>(null);
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);
  const [exportPhotoIds, setExportPhotoIds] = useState<string[] | null>(null);
  const [pendingSharedRecipe, setPendingSharedRecipe] = useState<SharedRecipePayload | null>(() =>
    typeof window !== 'undefined' ? decodeRecipeShareHash(window.location.hash) : null,
  );

  // Cache rendered library thumbnails for modified photos by `${id}:${updatedAt}` signature.
  const thumbCacheRef = useRef<Map<string, CachedThumbnail>>(new Map());
  const [renderedThumbnails, setRenderedThumbnails] = useState<Record<string, string>>({});

  useEffect(() => {
    const syncRoute = () => {
      setRoute(resolveRoute());
      const shared = decodeRecipeShareHash(window.location.hash);
      if (shared) {
        setPendingSharedRecipe(shared);
      }
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  // Load persisted IndexedDB state on initial mount.
  useEffect(() => {
    let cancelled = false;
    const loadAll = async () => {
      try {
        const [loadedPhotos, loadedPresets, loadedLuts, savedFavs, savedCopy] =
          await Promise.all([
            listPhotos(),
            listPresets(),
            listCustomLuts(),
            getKv<string[]>(KV_FAVORITE_FILTERS),
            getKv<VelumEditDocument | null>(KV_COPIED_EDIT),
          ]);
        if (cancelled) {
          return;
        }
        setPhotos(loadedPhotos);
        setPresets(loadedPresets);
        setCustomLuts(loadedLuts);
        setFavoriteFilterIds(Array.isArray(savedFavs) ? savedFavs : []);
        setCopiedEdit(savedCopy ?? null);
      } catch {
        // Gracefully tolerate unavailable IndexedDB in restricted contexts.
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadAll();
    return () => {
      cancelled = true;
    };
  }, []);

  // Clean up all generated thumbnail URLs on unmount.
  useEffect(() => {
    const cache = thumbCacheRef.current;
    return () => {
      for (const entry of cache.values()) {
        URL.revokeObjectURL(entry.url);
      }
      cache.clear();
    };
  }, []);

  // Lazily render edited library thumbnails only when Library is visible (`editingPhotoId === null`).
  useEffect(() => {
    if (!shouldRunLibraryThumbWorker({ editingPhotoId, route })) {
      return;
    }

    let cancelled = false;
    const cache = thumbCacheRef.current;
    const activeIds = new Set(photos.map((photo) => photo.id));

    // Evict deleted or reverted photos from cache.
    for (const [id, entry] of cache.entries()) {
      const current = photos.find((p) => p.id === id);
      if (!current || !isEditModified(current.edit)) {
        URL.revokeObjectURL(entry.url);
        cache.delete(id);
      }
    }

    const toRender: VelumPhotoRecord[] = [];
    for (const photo of photos) {
      const status = resolveCachedOrPersistedLibraryThumb(photo, cache.get(photo.id));
      if (status === 'persisted-hit' && photo.renderedLibraryThumbBlob) {
        cache.set(photo.id, {
          signature: buildLibraryThumbSignature(photo),
          url: URL.createObjectURL(photo.renderedLibraryThumbBlob),
        });
      } else if (status === 'needs-render') {
        toRender.push(photo);
      }
    }

    const syncStateFromCache = () => {
      const next: Record<string, string> = {};
      for (const id of activeIds) {
        const cached = cache.get(id);
        if (cached) {
          next[id] = cached.url;
        }
      }
      setRenderedThumbnails(next);
    };

    syncStateFromCache();

    if (toRender.length === 0 || typeof document === 'undefined') {
      return;
    }

    const nextYield = (): Promise<void> =>
      typeof requestAnimationFrame === 'function'
        ? new Promise((resolve) => requestAnimationFrame(() => resolve()))
        : Promise.resolve();

    const runRender = async () => {
      const renderer = createPipelineRenderer();
      try {
        for (const photo of toRender) {
          if (cancelled) {
            return;
          }
          const sig = buildLibraryThumbSignature(photo);
          const baseBlob = selectLibraryBaseBlob(photo);
          let bitmap: ImageBitmap | null = null;
          let fallbackUrl: string | null = null;

          try {
            let source: ImageBitmap | HTMLImageElement;
            let width: number;
            let height: number;

            if (typeof createImageBitmap === 'function') {
              bitmap = await createImageBitmap(baseBlob);
              source = bitmap;
              width = bitmap.width;
              height = bitmap.height;
            } else {
              fallbackUrl = URL.createObjectURL(baseBlob);
              const img = await new Promise<HTMLImageElement>((resolve, reject) => {
                const el = new Image();
                el.onload = () => resolve(el);
                el.onerror = () => reject(new Error('Thumbnail decode failed'));
                el.src = fallbackUrl!;
              });
              source = img;
              width = img.naturalWidth || img.width;
              height = img.naturalHeight || img.height;
            }

            await preloadEditTextures(photo.edit);
            const lut = resolveFilterLut(photo.edit.filter.id, customLuts);
            perfMonitor.recordLibraryThumbRender();
            const result = await renderer.renderToBlob(
              {
                source,
                sourceWidth: width,
                sourceHeight: height,
                edit: photo.edit,
                mode: 'thumbnail',
                maxDimension: LIBRARY_THUMB_MAX_DIM,
                lut,
                capturedAt: photo.capturedAt,
                grainSeed: photo.id,
              },
              {
                format: 'image/jpeg',
                quality: 0.84,
                resolution: 'original',
              },
            );

            if (cancelled) {
              return;
            }

            const prev = cache.get(photo.id);
            if (prev) {
              URL.revokeObjectURL(prev.url);
            }
            const nextUrl = URL.createObjectURL(result.blob);
            cache.set(photo.id, { signature: sig, url: nextUrl });
            syncStateFromCache();
            void updatePhotoLibraryThumb(photo.id, result.blob, sig).catch(() => {});
          } catch {
            // Skip failed thumbnail gracefully; Library falls back to compact base blob.
          } finally {
            bitmap?.close();
            if (fallbackUrl) {
              URL.revokeObjectURL(fallbackUrl);
            }
          }

          await nextYield();
        }
      } finally {
        renderer.dispose();
      }
    };

    void runRender();
    return () => {
      cancelled = true;
    };
  }, [photos, customLuts, editingPhotoId, route]);

  const navigate = useCallback((next: Route) => {
    if (typeof window !== 'undefined') {
      if (next === 'styleguide') {
        window.location.hash = '#/styleguide';
      } else {
        if (window.location.pathname === '/styleguide') {
          window.history.pushState(null, '', '/');
        }
        window.location.hash = '';
      }
    }
    setRoute(next);
  }, []);

  const filterLabelById = useMemo<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const item of BUILTIN_FILTERS) {
      map[item.id] = locale === 'es' ? item.labelEs : item.labelEn;
    }
    for (const lut of customLuts) {
      map[lut.id] = lut.title;
    }
    return map;
  }, [locale, customLuts]);

  const handleImportFiles = useCallback(async (files: FileList | File[]) => {
    const imported = await importPhotoFiles(files);
    if (imported.length > 0) {
      setPhotos((prev) => [...imported.reverse(), ...prev]);
    }
  }, []);

  const handleSaveEdit = useCallback(async (photoId: string, edit: VelumEditDocument) => {
    const updated = await updatePhotoEdit(photoId, edit);
    if (updated) {
      setPhotos((prev) => prev.map((p) => (p.id === photoId ? updated : p)));
    } else {
      setPhotos((prev) =>
        prev.map((p) =>
          p.id === photoId
            ? { ...p, edit: cloneEdit(edit), updatedAt: new Date().toISOString() }
            : p,
        ),
      );
    }
  }, []);

  const handleCopyEdit = useCallback(
    (photoId: string) => {
      const target = photos.find((p) => p.id === photoId);
      if (!target) {
        return;
      }
      const cloned = cloneEdit(target.edit);
      setCopiedEdit(cloned);
      void setKv(KV_COPIED_EDIT, cloned);
    },
    [photos],
  );

  const handlePasteEdit = useCallback(
    async (photoIds: string[]) => {
      if (!copiedEdit || photoIds.length === 0) {
        return;
      }
      await batchUpdatePhotoEdits(photoIds, copiedEdit);
      const now = new Date().toISOString();
      const targetSet = new Set(photoIds);
      setPhotos((prev) =>
        prev.map((p) =>
          targetSet.has(p.id)
            ? { ...p, edit: cloneEdit(copiedEdit), updatedAt: now }
            : p,
        ),
      );
    },
    [copiedEdit],
  );

  const handleDuplicatePhotos = useCallback(async (photoIds: string[]) => {
    if (photoIds.length === 0) {
      return;
    }
    const created: VelumPhotoRecord[] = [];
    for (const id of photoIds) {
      const copy = await duplicatePhoto(id, createId('photo'));
      if (copy) {
        created.push(copy);
      }
    }
    if (created.length > 0) {
      setPhotos((prev) => [...created.reverse(), ...prev]);
    }
  }, []);

  const handleDeletePhotos = useCallback(async (photoIds: string[]) => {
    if (photoIds.length === 0) {
      return;
    }
    await deletePhotos(photoIds);
    void evictPhotoThumbnails(photoIds);
    const idSet = new Set(photoIds);
    setPhotos((prev) => prev.filter((p) => !idSet.has(p.id)));
    setEditingPhotoId((curr) => (curr && idSet.has(curr) ? null : curr));
  }, []);

  const handleToggleFavoriteFilter = useCallback((filterId: string) => {
    setFavoriteFilterIds((prev) => {
      const exists = prev.includes(filterId);
      const next = exists ? prev.filter((id) => id !== filterId) : [...prev, filterId];
      void setKv(KV_FAVORITE_FILTERS, next);
      return next;
    });
  }, []);

  const handleImportCubeFile = useCallback(
    async (parsed: {
      title: string;
      size: number;
      domainMin: [number, number, number];
      domainMax: [number, number, number];
      data: Float32Array;
    }): Promise<VelumCustomLutRecord> => {
      const buffer = new ArrayBuffer(parsed.data.byteLength);
      new Float32Array(buffer).set(parsed.data);
      const record: VelumCustomLutRecord = {
        id: createId('lut'),
        title: parsed.title,
        size: parsed.size,
        domainMin: parsed.domainMin,
        domainMax: parsed.domainMax,
        data: buffer,
        favorite: false,
        createdAt: new Date().toISOString(),
      };
      await putCustomLut(record);
      setCustomLuts((prev) => [record, ...prev]);
      return record;
    },
    [],
  );

  const handleSavePreset = useCallback(async (name: string, edit: VelumEditDocument) => {
    const now = new Date().toISOString();
    const record: VelumPresetRecord = {
      id: createId('preset'),
      name,
      favorite: false,
      createdAt: now,
      updatedAt: now,
      edit: cloneEdit(edit),
    };
    await putPreset(record);
    setPresets((prev) => [record, ...prev]);
  }, []);

  const handleDuplicatePreset = useCallback(async (preset: VelumPresetRecord) => {
    const now = new Date().toISOString();
    const record: VelumPresetRecord = {
      id: createId('preset'),
      name: `${preset.name} (2)`,
      favorite: preset.favorite,
      createdAt: now,
      updatedAt: now,
      edit: cloneEdit(preset.edit),
    };
    await putPreset(record);
    setPresets((prev) => [record, ...prev]);
  }, []);

  const handleDeletePreset = useCallback(async (id: string) => {
    await deletePreset(id);
    setPresets((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const handleDeleteCustomLut = useCallback(async (id: string) => {
    await deleteCustomLut(id);
    setCustomLuts((prev) => prev.filter((l) => l.id !== id));
  }, []);

  const activePhoto = useMemo(
    () => (editingPhotoId ? photos.find((p) => p.id === editingPhotoId) ?? null : null),
    [editingPhotoId, photos],
  );

  const exportPhotos = useMemo(() => {
    if (!exportPhotoIds || exportPhotoIds.length === 0) {
      return [];
    }
    const idSet = new Set(exportPhotoIds);
    return photos.filter((p) => idSet.has(p.id));
  }, [exportPhotoIds, photos]);

  if (route === 'styleguide') {
    return (
      <Suspense fallback={null}>
        <StyleguidePage onNavigateStudio={() => navigate('studio')} />
      </Suspense>
    );
  }

  return (
    <>
      {activePhoto ? (
        <Suspense fallback={<div className="h-[100dvh] bg-[#FAFAF8]" />}>
        <EditorView
          photo={activePhoto}
          customLuts={customLuts}
          presets={presets}
          favoriteFilterIds={favoriteFilterIds}
          onSaveEdit={handleSaveEdit}
          onClose={() => setEditingPhotoId(null)}
          onExportPhoto={(photo) => {
            setPhotos((prev) => prev.map((p) => (p.id === photo.id ? photo : p)));
            setExportPhotoIds([photo.id]);
          }}
          onToggleFavoriteFilter={handleToggleFavoriteFilter}
          onImportCubeFile={handleImportCubeFile}
          onImportRecipeFile={handleSavePreset}
          onSavePreset={handleSavePreset}
          onDuplicatePreset={handleDuplicatePreset}
          onDeletePreset={handleDeletePreset}
          onDeleteCustomLut={handleDeleteCustomLut}
        />
        </Suspense>
      ) : (
        <LibraryView
          photos={photos}
          loading={loading}
          renderedThumbnails={renderedThumbnails}
          filterLabelById={filterLabelById}
          hasCopiedEdit={copiedEdit !== null}
          onImportFiles={handleImportFiles}
          onOpenPhoto={(id) => setEditingPhotoId(id)}
          onCopyEdit={handleCopyEdit}
          onPasteEdit={handlePasteEdit}
          onDuplicatePhotos={handleDuplicatePhotos}
          onDeletePhotos={handleDeletePhotos}
          onExportPhotos={(ids) => setExportPhotoIds(ids)}
          onOpenStyleguide={isPerfDebugEnabled() ? () => navigate('styleguide') : undefined}
        />
      )}

      {exportPhotos.length > 0 ? (
        <Suspense fallback={null}>
          <ExportDialog
            open
            photos={exportPhotos}
            customLuts={customLuts}
            onClose={() => setExportPhotoIds(null)}
          />
        </Suspense>
      ) : null}

      {isPerfDebugEnabled() ? (
        <PerfDebugOverlay
          inEditor={Boolean(activePhoto)}
          onImportTestPhoto={async (mp) => {
            const file = await generateTestPhotoFile(mp);
            await handleImportFiles([file]);
          }}
          onReturnLibrary={activePhoto ? () => setEditingPhotoId(null) : undefined}
        />
      ) : null}

      {pendingSharedRecipe ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111111]/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('filter.sharedTitle')}
        >
          <div className="w-full max-w-xs bg-[#FFFFFF] border border-[#111111] p-5 space-y-4">
            <div className="space-y-1">
              <p
                className="text-velum-10 uppercase tracking-[0.06em] text-[#595959]"
                style={{ fontFamily: "var(--velum-font-mono, 'DM Mono', monospace)" }}
              >
                {t('filter.sharedTitle')}
              </p>
              <h2 className="text-base font-medium text-[#111111] truncate">
                {pendingSharedRecipe.name}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="md"
                className="flex-1"
                onClick={() => {
                  setPendingSharedRecipe(null);
                  window.location.hash = '';
                }}
              >
                {t('editor.cancel')}
              </Button>
              <Button
                variant="accent"
                size="md"
                className="flex-1"
                onClick={() => {
                  const payload = pendingSharedRecipe;
                  setPendingSharedRecipe(null);
                  window.location.hash = '';
                  void handleSavePreset(payload.name, payload.edit);
                }}
              >
                {t('filter.installStyle')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

export default App;
